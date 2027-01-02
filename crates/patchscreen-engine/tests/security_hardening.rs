//! Regression tests for Phase 2 engine security & safety hardening (`[CE-01]`..`[CE-16]`).

use std::collections::BTreeMap;
use std::path::{Path, PathBuf};

use patchscreen_core::profile::{Profile, ScratchUserSlots};
use patchscreen_core::wire::{PatchDto, RecallPartState, RecallTier, SettingsDto};
use patchscreen_engine::{
    BACKUP_SCHEMA_V1, BackupBundle, BulkDumpJob, ControllerRouter, CurrentSetupDump, EngineDb,
    EngineError, HwSlotBackupRecord, HwWriteRequest, LibrarianEngine, MAX_VAULT_BLOB_BYTES,
    PriorityMux, RecallEngine, RecallRequest, SavedConfigRecord, ShadowState, SysexAssembler,
    UiViewRecord, UpsertPatchInput, VaultEngine, VirtualSynthSim, sha256_hex,
};

fn repo_root() -> PathBuf {
    Path::new(env!("CARGO_MANIFEST_DIR"))
        .parent()
        .unwrap()
        .parent()
        .unwrap()
        .to_path_buf()
}

fn load_profile(rel: &str) -> Profile {
    Profile::load_from_path(&repo_root().join(rel))
        .unwrap_or_else(|e| panic!("failed to load {rel}: {e}"))
}

#[test]
fn ce04_current_setup_dump_rejects_amplification_and_u8_overflow() {
    // 37-byte E-MU 0x1C frame with n_channels = 16383 (0x7F, 0x7F), n_per_channel = 0
    let mut frame = vec![0xF0, 0x18, 0x0F, 0x00, 0x55, 0x1C];
    // 5 zero count words (master_gen..non_channel)
    frame.extend_from_slice(&[0x00, 0x00].repeat(5));
    // n_channels = 16383 (0x7F, 0x7F), n_per_channel = 0 (0x00, 0x00)
    frame.extend_from_slice(&[0x7F, 0x7F, 0x00, 0x00]);
    // 16-byte title + F7
    frame.extend_from_slice(b"TEST SETUP      ");
    frame.push(0xF7);
    assert_eq!(frame.len(), 37);
    assert!(matches!(
        CurrentSetupDump::parse(&frame),
        Err(EngineError::InvalidDump(_))
    ));

    // n_channels = 2, n_per_channel = 0 must also be rejected
    frame[16] = 0x02;
    frame[17] = 0x00;
    assert!(matches!(
        CurrentSetupDump::parse(&frame),
        Err(EngineError::InvalidDump(_))
    ));

    // Invalid device_id >= 0x80 rejected
    frame[3] = 0x80;
    frame[16] = 0x00;
    assert!(matches!(
        CurrentSetupDump::parse(&frame),
        Err(EngineError::InvalidDump(_))
    ));

    // apply_current_setup_dump saturates instead of panicking on midi_channel == 255
    let mut shadow = ShadowState::new(true);
    shadow.apply_current_setup_dump(&CurrentSetupDump {
        device_id: 0,
        title: "SAFE".into(),
        master_general: vec![],
        master_midi: vec![],
        master_effects: vec![],
        non_channel: vec![],
        channels: vec![patchscreen_engine::SetupChannelParams {
            midi_channel: 255,
            preset_id: 1,
            volume: 100,
            pan: 64,
            mix_output: 0,
            channel_enable: true,
            receive_program_change: true,
            rom_id: 0,
        }],
    });
    assert_eq!(shadow.part_rom_ids.get(&255), Some(&0));
}

#[test]
fn ce05_ce12_db_pragmas_permissions_symlinks_readonly_and_fts_cap() {
    let base = std::env::temp_dir().join(format!("patchscreen-db-sec-{}", std::process::id()));
    let _ = std::fs::remove_dir_all(&base);
    let sub = base.join("nested");
    let db_path = sub.join("engine.db");

    let db = EngineDb::open(&db_path).expect("EngineDb::open must succeed");

    // Verify PRAGMAs
    let busy: i64 = db
        .conn()
        .pragma_query_value(None, "busy_timeout", |r| r.get(0))
        .unwrap();
    let trusted: i64 = db
        .conn()
        .pragma_query_value(None, "trusted_schema", |r| r.get(0))
        .unwrap();
    let fk: i64 = db
        .conn()
        .pragma_query_value(None, "foreign_keys", |r| r.get(0))
        .unwrap();
    assert_eq!(busy, 5_000);
    assert_eq!(trusted, 0);
    assert_eq!(fk, 1);

    #[cfg(unix)]
    {
        use std::os::unix::fs::{PermissionsExt, symlink};
        let dir_mode = std::fs::metadata(&sub).unwrap().permissions().mode() & 0o777;
        let file_mode = std::fs::metadata(&db_path).unwrap().permissions().mode() & 0o777;
        assert_eq!(dir_mode, 0o700);
        assert_eq!(file_mode, 0o600);

        // Symlink DB path must be refused
        let sym_path = base.join("sym.db");
        symlink(&db_path, &sym_path).unwrap();
        assert!(matches!(
            EngineDb::open(&sym_path),
            Err(EngineError::Validation(_))
        ));
    }

    // Readonly daw_recall config cannot be overwritten or deleted atomically
    let daw_cfg = SavedConfigRecord {
        config_id: "daw-ro".into(),
        name: "Logic".into(),
        kind: "daw_recall".into(),
        owner_project_key: Some("proj-1".into()),
        readonly: true,
        inst_id: "xl7".into(),
        part_scope: "all".into(),
        view_id: None,
        state_json: "{}".into(),
        notes: String::new(),
        updated_at: 1,
    };
    db.save_config(&daw_cfg).unwrap();
    let mut overwrite = daw_cfg.clone();
    overwrite.kind = "snapshot".into();
    overwrite.readonly = false;
    assert!(matches!(
        db.save_config(&overwrite),
        Err(EngineError::ReadonlyConfig(_))
    ));
    assert!(matches!(
        db.delete_config("daw-ro"),
        Err(EngineError::ReadonlyConfig(_))
    ));

    // FTS5 query with 200 terms works cleanly (bounded to 16 terms)
    let huge_query = (0..200).map(|i| format!("term{i}")).collect::<Vec<_>>().join(" ");
    let hits = db
        .search_presets("emu.xl7_command_station", &huge_query, None, 10)
        .unwrap();
    assert!(hits.is_empty());

    drop(db);
    let _ = std::fs::remove_dir_all(&base);
}

#[test]
fn ce06_ce01_import_bundle_protects_builtins_disarms_hw_write_and_enforces_hygiene_and_caps() {
    let db = EngineDb::open_in_memory().unwrap();

    // Seed a built-in view that must never be overwritten by import_bundle
    db.upsert_ui_view(&UiViewRecord {
        view_id: "builtin.main".into(),
        name: "Official Builtin".into(),
        targets_json: "[]".into(),
        view_json: "{\"safe\":true}".into(),
        is_builtin: true,
        updated_at: 100,
    })
    .unwrap();

    // 1. Built-in view overwrite attempt is ignored, __meta with leading space is skipped,
    //    and imported settings cannot arm experimental_hw_write or tier2b_enabled on a new row!
    let armed = SettingsDto {
        inst_id: "xl7".into(),
        display_name: "XL-7".into(),
        soft_thru: "auto".into(),
        experimental_hw_write: true,
        tier2b_enabled: true,
        ..SettingsDto::default()
    };

    let bundle = BackupBundle {
        schema: BACKUP_SCHEMA_V1.into(),
        exported_at: "2026-01-01T00:00:00Z".into(),
        patches: vec![],
        settings: vec![armed],
        configs: vec![],
        views: vec![
            UiViewRecord {
                view_id: "builtin.main".into(),
                name: "Hijacked!".into(),
                targets_json: "[]".into(),
                view_json: "{\"hijacked\":true}".into(),
                is_builtin: false,
                updated_at: 999,
            },
            UiViewRecord {
                view_id: "  __meta.hidden".into(),
                name: "Meta".into(),
                targets_json: "[]".into(),
                view_json: "{}".into(),
                is_builtin: false,
                updated_at: 999,
            },
            UiViewRecord {
                view_id: "user.custom".into(),
                name: "User Custom".into(),
                targets_json: "[]".into(),
                view_json: "{\"ok\":1}".into(),
                is_builtin: true, // forced to false on import
                updated_at: 999,
            },
        ],
    };
    db.import_bundle(&bundle, |_| "emu.xl7_command_station".into())
        .unwrap();

    let builtin = db.get_ui_view("builtin.main").unwrap().unwrap();
    assert_eq!(builtin.name, "Official Builtin");
    assert!(builtin.is_builtin);
    assert!(db.get_ui_view("  __meta.hidden").unwrap().is_none());
    assert!(db.get_ui_view("__meta.hidden").unwrap().is_none());
    let user_v = db.get_ui_view("user.custom").unwrap().unwrap();
    assert!(!user_v.is_builtin);

    let imported_settings = db
        .get_settings("xl7", "emu.xl7_command_station", "XL-7", 0, 0)
        .unwrap();
    assert!(!imported_settings.experimental_hw_write);
    assert!(!imported_settings.tier2b_enabled);

    // 2. Existing local experimental_hw_write=true is preserved (not reset) when re-importing
    let mut local_armed = imported_settings.clone();
    local_armed.experimental_hw_write = true;
    db.put_settings("emu.xl7_command_station", &local_armed)
        .unwrap();
    db.import_bundle(&bundle, |_| "emu.xl7_command_station".into())
        .unwrap();
    let after_reimport = db
        .get_settings("xl7", "emu.xl7_command_station", "XL-7", 0, 0)
        .unwrap();
    assert!(after_reimport.experimental_hw_write);
    assert!(!after_reimport.tier2b_enabled);

    // 3. Invalid JSON in view_json rejected
    let bad_json_bundle = BackupBundle {
        schema: BACKUP_SCHEMA_V1.into(),
        exported_at: "2026-01-01T00:00:00Z".into(),
        patches: vec![],
        settings: vec![],
        configs: vec![],
        views: vec![UiViewRecord {
            view_id: "user.badjson".into(),
            name: "Bad".into(),
            targets_json: "[]".into(),
            view_json: "{not valid json".into(),
            is_builtin: false,
            updated_at: 1,
        }],
    };
    assert!(matches!(
        db.import_bundle(&bad_json_bundle, |_| "emu.xl7_command_station".into()),
        Err(EngineError::Validation(_))
    ));

    // 4. Hygiene violation in patch name (HTML entity obfuscated scheme) rejected
    let bad_patch_bundle = BackupBundle {
        schema: BACKUP_SCHEMA_V1.into(),
        exported_at: "2026-01-01T00:00:00Z".into(),
        patches: vec![PatchDto {
            preset_id: "p-bad".into(),
            inst_id: "xl7".into(),
            name: "&#x6a;avascript:alert(1)".into(),
            category: None,
            source_bank: None,
            tags: vec![],
            params: BTreeMap::new(),
            custom_labels: BTreeMap::new(),
            is_favorite: false,
            hw_link: None,
            updated_at: String::new(),
        }],
        settings: vec![],
        configs: vec![],
        views: vec![],
    };
    assert!(matches!(
        db.import_bundle(&bad_patch_bundle, |_| "emu.xl7_command_station".into()),
        Err(EngineError::Validation(_))
    ));

    // 5. Collection count cap enforced (> 128 settings entries rejected)
    let too_many_settings = BackupBundle {
        schema: BACKUP_SCHEMA_V1.into(),
        exported_at: "2026-01-01T00:00:00Z".into(),
        patches: vec![],
        settings: (0..129)
            .map(|i| SettingsDto {
                inst_id: format!("i-{i}"),
                display_name: "S".into(),
                soft_thru: "auto".into(),
                ..SettingsDto::default()
            })
            .collect(),
        configs: vec![],
        views: vec![],
    };
    assert!(matches!(
        db.import_bundle(&too_many_settings, |_| "emu.xl7_command_station".into()),
        Err(EngineError::Validation(_))
    ));
}

#[test]
fn ce07_ce08_sysex_assembler_cap_mux_q3_and_recall_blob_guards() {
    // SysexAssembler enforces max_frame_bytes cap cleanly and recovers for subsequent frames
    let mut asm = SysexAssembler::with_max_frame_bytes(16);
    let mut emitted = Vec::new();
    let mut oversized = vec![0xF0];
    oversized.extend(std::iter::repeat_n(0x01u8, 64));
    oversized.push(0xF7);
    asm.feed(&oversized, |m| emitted.push(m));
    assert!(emitted.is_empty());
    assert_eq!(asm.aborted_count(), 1);
    assert!(!asm.is_active());

    let valid = vec![0xF0, 0x7E, 0x00, 0x06, 0x01, 0xF7];
    asm.feed(&valid, |m| emitted.push(m));
    assert_eq!(emitted, vec![valid]);

    // PriorityMux::enqueue_q3_dump rejects 0x7F broadcast packet and non-7-bit interior bytes
    let mut mux = PriorityMux::new(true);
    let bcast_job = BulkDumpJob {
        job_id: 0,
        device_id: 0,
        target_rom_id: 0,
        target_slot: Some(496),
        is_user_slot: true,
        packets: vec![vec![0xF0, 0x18, 0x0F, 0x7F, 0x55, 0x10, 0xF7]],
        next_packet_idx: 0,
        inter_packet_pause_ms: 150,
        next_send_at_ms: 0,
        canceled: false,
        append_unlock_footer: false,
    };
    assert!(matches!(
        mux.enqueue_q3_dump(bcast_job, 150, 0, 0),
        Err(EngineError::BroadcastIdRefused)
    ));

    let bad_7bit_job = BulkDumpJob {
        job_id: 0,
        device_id: 0,
        target_rom_id: 0,
        target_slot: Some(496),
        is_user_slot: true,
        packets: vec![vec![0xF0, 0x18, 0x0F, 0x00, 0x99, 0xF7]],
        next_packet_idx: 0,
        inter_packet_pause_ms: 150,
        next_send_at_ms: 0,
        canceled: false,
        append_unlock_footer: false,
    };
    assert!(matches!(
        mux.enqueue_q3_dump(bad_7bit_job, 150, 0, 0),
        Err(EngineError::InvalidMessage(_))
    ));

    // RecallEngine::plan_tier2b rejects mismatched SHA-256 and 0x7F broadcast raw_blob
    let xl7 = load_profile("profiles/emu_xl7.synth.yaml");
    let db = EngineDb::open_in_memory().unwrap();
    let mut shadow = ShadowState::new(true);
    let blob = vec![0xF0, 0x18, 0x0F, 0x00, 0x55, 0x10, 0x04, 0x00, 0xF7];
    let bad_sha = "0".repeat(64);
    let req_mismatch = RecallRequest {
        seq: Some(1),
        inst_id: "xl7".into(),
        device_id: 0,
        project_key: "p".into(),
        tier: RecallTier::Tier2bScratchSlots,
        parts: vec![RecallPartState {
            part: 1,
            bank_cc0: None,
            bank_cc32: None,
            program: None,
            values: BTreeMap::new(),
            deep_blob_sha256: Some(bad_sha.clone()),
        }],
        focused_edit_part: None,
        allow_flash_writes: true,
        pkt_delay_ms: 0,
        dump_blobs: BTreeMap::from([(bad_sha, blob)]),
    };
    assert!(matches!(
        RecallEngine::plan_tier2b_deferred(&xl7, &mut shadow, &db, &req_mismatch, 0),
        Err(EngineError::InvalidDump(_))
    ));

    let bcast_blob = vec![0xF0, 0x18, 0x0F, 0x7F, 0x55, 0x10, 0x04, 0x00, 0xF7];
    let bcast_sha = sha256_hex(&bcast_blob);
    let req_bcast = RecallRequest {
        seq: Some(2),
        inst_id: "xl7".into(),
        device_id: 0,
        project_key: "p".into(),
        tier: RecallTier::Tier2bScratchSlots,
        parts: vec![RecallPartState {
            part: 1,
            bank_cc0: None,
            bank_cc32: None,
            program: None,
            values: BTreeMap::new(),
            deep_blob_sha256: Some(bcast_sha.clone()),
        }],
        focused_edit_part: None,
        allow_flash_writes: true,
        pkt_delay_ms: 0,
        dump_blobs: BTreeMap::from([(bcast_sha, bcast_blob)]),
    };
    assert!(matches!(
        RecallEngine::plan_tier2b_deferred(&xl7, &mut shadow, &db, &req_bcast, 0),
        Err(EngineError::BroadcastIdRefused)
    ));
}

#[test]
fn ce09_recall_scratch_exhaustion_db_u16_max_and_controller_extreme_ranges() {
    let xl7 = load_profile("profiles/emu_xl7.synth.yaml");
    let db = EngineDb::open_in_memory().unwrap();
    let mut shadow = ShadowState::new(true);

    // XL-7 has 16 scratch slots (112..=127); requesting 17 distinct cold blobs must fail
    // with ScratchSlotsUnavailable rather than silently aliasing slot 0!
    let mut parts = Vec::new();
    let mut dump_blobs = BTreeMap::new();
    for i in 0u8..17 {
        let blob = vec![0xF0, 0x18, 0x0F, 0x00, 0x55, 0x10, 0x04, i, 0x01, 0xF7];
        let sha = sha256_hex(&blob);
        dump_blobs.insert(sha.clone(), blob);
        parts.push(RecallPartState {
            part: (i % 16) + 1,
            bank_cc0: None,
            bank_cc32: None,
            program: None,
            values: BTreeMap::new(),
            deep_blob_sha256: Some(sha),
        });
    }
    let req = RecallRequest {
        seq: Some(1),
        inst_id: "xl7".into(),
        device_id: 0,
        project_key: "proj-full".into(),
        tier: RecallTier::Tier2bScratchSlots,
        parts,
        focused_edit_part: None,
        allow_flash_writes: true,
        pkt_delay_ms: 0,
        dump_blobs,
    };
    assert!(matches!(
        RecallEngine::plan_tier2b_deferred(&xl7, &mut shadow, &db, &req, 0),
        Err(EngineError::ScratchSlotsUnavailable)
    ));

    // db::allocate_lru_scratch_slot handles full u16 range without overflow
    let full_u16_scratch = ScratchUserSlots {
        enabled_by_default: false,
        bank_cc0: Some(0),
        bank_cc32: Some(3),
        slot_start: 0,
        slot_end: u16::MAX,
        global_index_start: 0,
        global_index_end: u16::MAX,
        requires_memory_protect_off: true,
    };
    assert_eq!(
        db.allocate_lru_scratch_slot("xl7", &full_u16_scratch)
            .unwrap(),
        (0, 0, 0)
    );

    // ControllerRouter handles [i32::MIN, i32::MAX] without overflow
    let _ = ControllerRouter::map_absolute_to_param(64, 127, i32::MIN, i32::MAX, true);
    let _ = ControllerRouter::map_absolute_to_param(10, 127, i32::MIN, i32::MAX, true);
    let _ = ControllerRouter::map_absolute_to_param(100, 127, i32::MIN, i32::MAX, false);
    let _ = ControllerRouter::quantize_param_to_midi_with_snap(0, i32::MIN, i32::MAX, 127, true);
    let _ =
        ControllerRouter::quantize_param_to_midi_with_snap(i32::MIN, i32::MIN, i32::MAX, 127, true);
    let _ = ControllerRouter::quantize_param_to_midi_with_snap(
        i32::MAX,
        i32::MIN,
        i32::MAX,
        16_383,
        false,
    );
}

#[test]
fn ce10_list_hw_backups_filters_by_bank_id_when_slot_is_none() {
    let db = EngineDb::open_in_memory().unwrap();
    for (id, bank, slot) in [("b1", "bank_a", 0), ("b2", "bank_b", 0), ("b3", "bank_a", 1)] {
        db.insert_hw_backup(&HwSlotBackupRecord {
            backup_id: id.into(),
            inst_id: "xl7".into(),
            bank_id: bank.into(),
            slot,
            rom_id: None,
            name: Some(id.into()),
            raw_blob: vec![1, 2, 3],
            sha256: sha256_hex(&[1, 2, 3]),
            reason: "test".into(),
            created_at: format!("2026-01-01T00:00:0{slot}Z"),
        })
        .unwrap();
    }

    let only_a = db.list_hw_backups("xl7", Some("bank_a"), None).unwrap();
    assert_eq!(only_a.len(), 2);
    assert!(only_a.iter().all(|b| b.bank_id == "bank_a"));

    let only_b = db.list_hw_backups("xl7", Some("bank_b"), None).unwrap();
    assert_eq!(only_b.len(), 1);
    assert_eq!(only_b[0].backup_id, "b2");
}

#[test]
fn ce11_ce13_vault_export_preserves_duplicate_large_single_slots_and_caps_blob_size() {
    let db = EngineDb::open_in_memory().unwrap();

    // 1. Two identical 1,502-byte single-slot dumps in the same run must BOTH appear in export_bank_syx
    let large_slot = vec![0x42u8; 1502];
    VaultEngine::store_slot_syx(
        &db,
        "xl7",
        "emu.xl7_command_station",
        "run-1",
        "user0",
        0,
        Some("INIT 0"),
        &large_slot,
        100,
    )
    .unwrap();
    VaultEngine::store_slot_syx(
        &db,
        "xl7",
        "emu.xl7_command_station",
        "run-1",
        "user0",
        1,
        Some("INIT 1"),
        &large_slot,
        100,
    )
    .unwrap();
    let exported = VaultEngine::export_bank_syx(&db, "xl7", "user0", Some("run-1")).unwrap();
    assert_eq!(
        exported.len(),
        large_slot.len() * 2,
        "duplicate single-slot dumps > 1024 B must not be silently dropped on export"
    );

    // 2. BankContainer capture still deduplicates on export (emits container once, not 4x)
    let dx7 = load_profile("profiles/yamaha_dx7.synth.yaml");
    let mut sim = VirtualSynthSim::from_profile(&dx7);
    let cap =
        VaultEngine::capture_bank(&dx7, &db, &mut sim, "dx7", 0, "internal_ram", Some(4), 200)
            .unwrap();
    assert_eq!(cap.slots_captured, 4);
    let dx7_syx =
        VaultEngine::export_bank_syx(&db, "dx7", "internal_ram", Some(&cap.run_id)).unwrap();
    // DX7 VMEM bank dump is 4104 bytes (emitted once, not 4x = 16416)
    assert_eq!(dx7_syx.len(), 4104);

    // 3. Vault blob size cap enforced
    let oversized = vec![0u8; MAX_VAULT_BLOB_BYTES + 1];
    assert!(matches!(
        VaultEngine::store_slot_syx(
            &db,
            "xl7",
            "emu.xl7_command_station",
            "run-big",
            "user0",
            0,
            None,
            &oversized,
            300,
        ),
        Err(EngineError::Validation(_))
    ));
}

#[test]
fn ce14_librarian_restore_backup_verifies_sha_captures_pre_restore_and_live_write_unverified() {
    let profile = load_profile("profiles/emu_xl7.synth.yaml");
    let db = EngineDb::open_in_memory().unwrap();
    let mut sim = VirtualSynthSim::from_profile(&profile);

    let saved = db
        .upsert_patch(
            "xl7",
            &profile.meta.id,
            &UpsertPatchInput {
                preset_id: Some("p-1".into()),
                name: "PAD:LeadOne".into(),
                params: BTreeMap::from([("layer1.filter.cutoff".into(), serde_json::json!(120))]),
                ..UpsertPatchInput::default()
            },
        )
        .unwrap();

    let live = LibrarianEngine::live_write(
        &profile,
        &db,
        &mut sim,
        &HwWriteRequest {
            inst_id: "xl7".into(),
            preset_id: saved.preset_id.clone(),
            bank_id: "user0".into(),
            slot: 0,
            device_id: 0,
            allow_hw_write: true,
            experimental_hw_write: true,
            params_override: None,
            name_override: None,
        },
    )
    .unwrap();
    assert!(live.written);
    assert!(!live.verified, "live_write must not hardcode verified=true without read-back");

    let backups_before = db.list_hw_backups("xl7", Some("user0"), Some(0)).unwrap();
    assert_eq!(backups_before.len(), 1);

    // Restoring captures a pre-restore backup and updates hw_slots
    let restored = LibrarianEngine::restore_backup(
        &profile,
        &db,
        &mut sim,
        "xl7",
        0,
        &live.backup_id,
        true,
        true,
    )
    .unwrap();
    assert!(restored.restored);
    let backups_after = db.list_hw_backups("xl7", Some("user0"), Some(0)).unwrap();
    assert_eq!(backups_after.len(), 2);
    assert!(backups_after.iter().any(|b| b.reason.starts_with("pre-restore ")));
    let hw_slot = db.get_hw_slot("xl7", "user0", 0).unwrap().unwrap();
    assert_eq!(hw_slot.sha256.as_deref(), Some(backups_before[0].sha256.as_str()));

    // Tampering with stored backup blob breaks SHA-256 -> restore_backup refuses before TX
    let rx_before = sim.rx_log.len();
    db.conn()
        .execute(
            "UPDATE hw_slot_backups SET raw_blob = X'010203' WHERE backup_id = ?1",
            [&live.backup_id],
        )
        .unwrap();
    assert!(matches!(
        LibrarianEngine::restore_backup(
            &profile,
            &db,
            &mut sim,
            "xl7",
            0,
            &live.backup_id,
            true,
            true,
        ),
        Err(EngineError::InvalidDump(_))
    ));
    assert_eq!(sim.rx_log.len(), rx_before, "corrupted backup must transmit 0 bytes");
}

#[test]
fn ce_a05_validate_sysex_device_id_blocks_roland_and_waldorf_broadcast() {
    // Roland broadcast F0 41 7F ... F7 refused; unicast F0 41 10 ... F7 allowed.
    assert!(matches!(
        patchscreen_engine::validate_sysex_device_id(&[0xF0, 0x41, 0x7F, 0x6A, 0x12, 0x01, 0xF7]),
        Err(EngineError::BroadcastIdRefused)
    ));
    assert!(
        patchscreen_engine::validate_sysex_device_id(&[0xF0, 0x41, 0x10, 0x6A, 0x12, 0x01, 0xF7])
            .is_ok()
    );
    // Waldorf broadcast F0 3E <model> 7F ... F7 refused; unicast F0 3E 13 00 ... F7 allowed.
    assert!(matches!(
        patchscreen_engine::validate_sysex_device_id(&[0xF0, 0x3E, 0x13, 0x7F, 0x20, 0x00, 0xF7]),
        Err(EngineError::BroadcastIdRefused)
    ));
    assert!(
        patchscreen_engine::validate_sysex_device_id(&[0xF0, 0x3E, 0x13, 0x00, 0x20, 0x00, 0xF7])
            .is_ok()
    );
}
