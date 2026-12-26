//! Integration tests for SQLite v0.2 migrations, software-first patch/settings CRUD,
//! portable export/import, `LibrarianEngine`, and `VirtualSynthSim` across all 4 transfer shapes.

use std::collections::BTreeMap;
use std::path::{Path, PathBuf};

use patchscreen_core::profile::Profile;
use patchscreen_core::wire::{HwSyncState, SettingsDto};
use patchscreen_engine::{
    BACKUP_SCHEMA_V1, EngineDb, EngineError, HwTransport, HwWriteRequest, LibrarianEngine,
    SavedConfigRecord, UiViewRecord, UpsertPatchInput, VaultEngine, VirtualSynthSim,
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
fn legacy_six_table_db_migrates_cleanly_without_losing_data() {
    let tmp = std::env::temp_dir().join(format!("patchscreen-mig-{}.db", std::process::id()));
    let _ = std::fs::remove_file(&tmp);

    // Create a legacy v0.1 database (original 6 tables only, no v0.2 columns).
    {
        let conn = rusqlite::Connection::open(&tmp).unwrap();
        conn.execute_batch(
            r#"
            CREATE TABLE presets (
                preset_id TEXT PRIMARY KEY, inst_profile_id TEXT NOT NULL, name TEXT NOT NULL,
                category TEXT NOT NULL DEFAULT '', source_bank TEXT NOT NULL DEFAULT 'user',
                tags TEXT NOT NULL DEFAULT '', rom_id INTEGER, raw_blob BLOB NOT NULL,
                sha256 TEXT NOT NULL, is_favorite INTEGER NOT NULL DEFAULT 0 CHECK (is_favorite IN (0, 1)),
                created_at INTEGER NOT NULL, updated_at INTEGER NOT NULL,
                UNIQUE (inst_profile_id, sha256)
            );
            CREATE TABLE instrument_prefs (
                inst_id TEXT PRIMARY KEY, inst_profile_id TEXT NOT NULL, display_name TEXT NOT NULL,
                midi_in_port TEXT, midi_out_port TEXT,
                sysex_device_id INTEGER NOT NULL DEFAULT 0 CHECK (sysex_device_id BETWEEN 0 AND 126),
                packet_delay_ms INTEGER NOT NULL DEFAULT 0 CHECK (packet_delay_ms >= 0),
                soft_thru TEXT NOT NULL DEFAULT 'auto' CHECK (soft_thru IN ('auto', 'on', 'off')),
                tier2b_enabled INTEGER NOT NULL DEFAULT 0 CHECK (tier2b_enabled IN (0, 1)),
                default_view_id TEXT, checklist_ack_json TEXT NOT NULL DEFAULT '{}',
                updated_at INTEGER NOT NULL
            );
            INSERT INTO presets VALUES ('leg-1','emu.xl7_command_station','Legacy Pad','Pad','user','warm',14,X'F0F7','abc123',1,100,100);
            INSERT INTO instrument_prefs VALUES ('xl7','emu.xl7_command_station','XL-7',NULL,NULL,3,15,'auto',0,NULL,'{}',100);
            "#,
        )
        .unwrap();
    }

    // Reopen through EngineDb -> migrations run idempotently.
    let db = EngineDb::open(&tmp).unwrap();
    let patch = db.get_patch("xl7", "leg-1").unwrap().expect("legacy patch preserved");
    assert_eq!(patch.name, "Legacy Pad");
    assert!(patch.is_favorite);
    assert!(patch.hw_link.is_none());

    let settings = db
        .get_settings("xl7", "emu.xl7_command_station", "XL-7", 0, 0)
        .unwrap();
    assert_eq!(settings.sysex_device_id, 3);
    assert_eq!(settings.packet_delay_ms, 15);
    assert!(!settings.experimental_hw_write);
    assert_eq!(db.get_midi_out_port_b("xl7").unwrap(), None);

    // Ensure new tables exist and accept writes.
    assert!(db.list_hw_slots("xl7", None).unwrap().is_empty());
    assert!(db.list_hw_backups("xl7", None, None).unwrap().is_empty());

    let _ = std::fs::remove_file(&tmp);
}

#[test]
fn patch_crud_settings_validation_and_backup_round_trip() {
    let db = EngineDb::open_in_memory().unwrap();

    // 1. Patch CRUD + as_copy + tag/FTS5 search.
    let p1 = db
        .upsert_patch(
            "xl7",
            "emu.xl7_command_station",
            &UpsertPatchInput {
                preset_id: Some("sw-1".into()),
                name: "Neon Pluck".into(),
                category: Some("Lead".into()),
                source_bank: Some("software".into()),
                tags: vec!["bright".into(), "arp".into()],
                params: BTreeMap::from([("filter.cutoff".into(), serde_json::json!(92))]),
                custom_labels: BTreeMap::from([("filter.cutoff".into(), "Tone".into())]),
                is_favorite: true,
                as_copy: false,
                hw_link: None,
                raw_blob: None,
            },
        )
        .unwrap();
    assert_eq!(p1.preset_id, "sw-1");
    assert_eq!(p1.params["filter.cutoff"], 92);

    let p2 = db
        .upsert_patch(
            "xl7",
            "emu.xl7_command_station",
            &UpsertPatchInput {
                preset_id: Some("sw-1".into()),
                name: "Neon Pluck Copy".into(),
                category: Some("Lead".into()),
                source_bank: Some("software".into()),
                tags: vec!["bright".into()],
                params: p1.params.clone(),
                custom_labels: BTreeMap::new(),
                is_favorite: false,
                as_copy: true,
                hw_link: None,
                raw_blob: None,
            },
        )
        .unwrap();
    assert_ne!(p2.preset_id, "sw-1");

    let q_hits = db
        .list_patches("xl7", "emu.xl7_command_station", Some("Neon"), Some("arp"))
        .unwrap();
    assert_eq!(q_hits.len(), 1);
    assert_eq!(q_hits[0].preset_id, "sw-1");

    // 2. Settings validation (device ID 127 & invalid soft_thru rejected) + midi_out_port_b persistence.
    let mut bad_id: SettingsDto = serde_json::from_value(serde_json::json!({
        "inst_id": "xl7",
        "display_name": "XL-7",
        "midi_in_port": null,
        "midi_out_port": "MOTU Port A",
        "midi_out_port_b": "MOTU Port B",
        "sysex_device_id": 127,
        "packet_delay_ms": 20,
        "soft_thru": "auto",
        "tier2b_enabled": false,
        "experimental_hw_write": true,
        "default_view_id": null,
        "theme_id": "amber",
        "layout_id": "rack",
        "complexity": "full",
        "midi_learn_bindings": { "cc74": "filter.cutoff" },
        "custom_labels": {},
        "checklist_ack": true,
        "updated_at": ""
    }))
    .unwrap();
    assert!(matches!(
        db.put_settings("emu.xl7_command_station", &bad_id),
        Err(EngineError::Validation(_))
    ));
    bad_id.sysex_device_id = 4;
    bad_id.soft_thru = "invalid".into();
    assert!(matches!(
        db.put_settings("emu.xl7_command_station", &bad_id),
        Err(EngineError::Validation(_))
    ));
    bad_id.soft_thru = "off".into();
    let saved_settings = db.put_settings("emu.xl7_command_station", &bad_id).unwrap();
    assert_eq!(saved_settings.sysex_device_id, 4);
    assert!(saved_settings.experimental_hw_write);
    assert_eq!(saved_settings.theme_id.as_deref(), Some("amber"));
    assert_eq!(
        saved_settings.midi_out_port_b.as_deref(),
        Some("MOTU Port B")
    );
    assert_eq!(
        db.get_midi_out_port_b("xl7").unwrap().as_deref(),
        Some("MOTU Port B")
    );
    assert!(saved_settings.checklist_ack);

    // 3. Protected daw_recall config + normal snapshot config.
    let daw_cfg = SavedConfigRecord {
        config_id: "daw-1".into(),
        name: "Logic Song".into(),
        kind: "daw_recall".into(),
        owner_project_key: Some("proj-abc".into()),
        readonly: true,
        inst_id: "xl7".into(),
        part_scope: "all".into(),
        view_id: None,
        state_json: "{\"safe\":true}".into(),
        notes: String::new(),
        updated_at: 10,
    };
    db.save_config(&daw_cfg).unwrap();
    let snap_cfg = SavedConfigRecord {
        config_id: "snap-1".into(),
        name: "Live Set".into(),
        kind: "snapshot".into(),
        owner_project_key: None,
        readonly: false,
        inst_id: "xl7".into(),
        part_scope: "all".into(),
        view_id: None,
        state_json: "{\"bpm\":120}".into(),
        notes: "ok".into(),
        updated_at: 11,
    };
    db.save_config(&snap_cfg).unwrap();
    assert!(matches!(
        db.delete_config("daw-1"),
        Err(EngineError::ReadonlyConfig(_))
    ));

    // 4. Export / Import into a fresh DB (pre-seeded with a protected daw_recall config).
    let bundle = db
        .export_bundle(Some("xl7"), Some("emu.xl7_command_station"))
        .unwrap();
    assert_eq!(bundle.schema, BACKUP_SCHEMA_V1);
    assert_eq!(bundle.patches.len(), 2);
    assert_eq!(bundle.settings.len(), 1);
    assert_eq!(bundle.configs.len(), 2);

    let db2 = EngineDb::open_in_memory().unwrap();
    let existing_daw = SavedConfigRecord {
        state_json: "{\"untouched\":true}".into(),
        ..daw_cfg.clone()
    };
    db2.save_config(&existing_daw).unwrap();
    let imported = db2
        .import_bundle(&bundle, |_| "emu.xl7_command_station".into())
        .unwrap();
    assert_eq!(imported.imported_patches, 2);
    assert_eq!(imported.imported_settings, 1);
    // daw_recall was skipped!
    assert_eq!(imported.imported_configs, 1);
    assert_eq!(
        db2.get_config("daw-1").unwrap().unwrap().state_json,
        "{\"untouched\":true}"
    );
    assert!(db2.delete_preset("sw-1").unwrap());
}

#[test]
fn librarian_emu_xl7_chunked_closed_loop_guards_and_restore() {
    let profile = load_profile("profiles/emu_xl7.synth.yaml");
    let storage = profile.storage.as_ref().unwrap();
    let db = EngineDb::open_in_memory().unwrap();
    let mut sim = VirtualSynthSim::from_profile(&profile);

    // Discovery inquiry works.
    let disc = sim.send_discovery(&profile, 0).unwrap();
    assert!(disc.is_some());
    assert_eq!(sim.discovery_count, 1);

    // Fast name scan caches slots.
    let scan = LibrarianEngine::scan_bank(
        &profile,
        &db,
        &mut sim,
        "xl7",
        0,
        Some("user0"),
        "names",
        Some(4),
    )
    .unwrap();
    assert_eq!(scan.scanned, 4);

    // Pull slot 0 & remember original bytes (incl. unmapped bytes).
    let pulled = LibrarianEngine::pull_slot(&profile, &db, &mut sim, "xl7", 0, "user0", 0, true)
        .unwrap();
    assert_eq!(
        pulled.patch.hw_link.as_ref().unwrap().sync_state,
        HwSyncState::Synced
    );
    let user0 = storage.bank_by_id("user0").unwrap();
    let orig_bytes = sim.slot_unpacked(&profile, user0, 0).unwrap();

    // Closed-loop NAK handling.
    sim.nak_next_packet = true;
    let first_field = &storage.field_map[0].param_id;
    let cur = pulled.patch.params[first_field].as_i64().unwrap() as i32;
    let next_val = if cur < 120 { cur + 5 } else { cur - 5 };
    let live_req = HwWriteRequest {
        inst_id: "xl7".into(),
        preset_id: pulled.patch.preset_id.clone(),
        bank_id: "user0".into(),
        slot: 0,
        device_id: 0,
        allow_hw_write: true,
        experimental_hw_write: true,
        params_override: Some(BTreeMap::from([(first_field.clone(), next_val)])),
        name_override: Some("MOD:TEST".into()),
    };
    assert!(matches!(
        LibrarianEngine::live_write(&profile, &db, &mut sim, &live_req),
        Err(EngineError::TransferFailed(_))
    ));

    // Read-only ROM and reserved Tier 2B scratch slot guards.
    let rom_bank = storage.banks.iter().find(|b| !b.writable).unwrap();
    assert!(matches!(
        LibrarianEngine::live_write(
            &profile,
            &db,
            &mut sim,
            &HwWriteRequest {
                bank_id: rom_bank.id.clone(),
                slot: rom_bank.slot_start,
                ..live_req.clone()
            }
        ),
        Err(EngineError::Storage(_))
    ));
    if let Some(res_bank) = storage.banks.iter().find(|b| !b.reserved_slots.is_empty()) {
        let r_slot = res_bank.reserved_slots[0][0];
        assert!(matches!(
            LibrarianEngine::live_write(
                &profile,
                &db,
                &mut sim,
                &HwWriteRequest {
                    bank_id: res_bank.id.clone(),
                    slot: r_slot,
                    ..live_req.clone()
                }
            ),
            Err(EngineError::Storage(_))
        ));
    }

    // Live write succeeds, sends E-MU unlock footer, and preserves unknown bytes.
    let unlock_before = sim.unlock_footer_count;
    let live = LibrarianEngine::live_write(&profile, &db, &mut sim, &live_req).unwrap();
    assert!(live.written);
    assert_eq!(sim.unlock_footer_count, unlock_before + 1);

    // Restore backup recovers original bytes identically.
    LibrarianEngine::restore_backup(&profile, &db, &mut sim, "xl7", 0, &live.backup_id, true, true)
        .unwrap();
    let restored_bytes = sim.slot_unpacked(&profile, user0, 0).unwrap();
    assert_eq!(restored_bytes, orig_bytes);
}

#[test]
fn librarian_all_four_transfer_shapes_preserve_siblings_and_unknown_bytes() {
    // single_packet (nibblize_le, packed_7to8_lsb, raw_7bit), multi_block_addressed, bank_container
    for rel in [
        "profiles/oberheim_matrix1000.synth.yaml",
        "profiles/waldorf_blofeld.synth.yaml",
        "profiles/sequential_prophet_rev2.synth.yaml",
        "profiles/roland_jv1080.synth.yaml",
        "profiles/yamaha_tx81z.synth.yaml",
    ] {
        let profile = load_profile(rel);
        let storage = profile.storage.as_ref().unwrap();
        let db = EngineDb::open_in_memory().unwrap();
        let mut sim = VirtualSynthSim::from_profile(&profile);
        let dev_id = profile.capabilities.sysex_device_id.default.min(126);
        let bank = storage.banks.iter().find(|b| b.writable).unwrap();

        let pulled = LibrarianEngine::pull_slot(
            &profile,
            &db,
            &mut sim,
            &profile.meta.id,
            dev_id,
            &bank.id,
            bank.slot_start,
            true,
        )
        .unwrap();

        // Capture sibling slot bytes for bank_container verification.
        let sibling_before = if bank.slot_end > bank.slot_start {
            Some(sim.slot_unpacked(&profile, bank, bank.slot_start + 1).unwrap())
        } else {
            None
        };
        let orig_slot = sim.slot_unpacked(&profile, bank, bank.slot_start).unwrap();

        let req = HwWriteRequest {
            inst_id: profile.meta.id.clone(),
            preset_id: pulled.patch.preset_id.clone(),
            bank_id: bank.id.clone(),
            slot: bank.slot_start,
            device_id: dev_id,
            allow_hw_write: false,
            experimental_hw_write: false,
            params_override: None,
            name_override: Some("EDITED".into()),
        };

        let tx_before_dry = sim.total_bytes_written;
        let dry = LibrarianEngine::dry_run_write(&profile, &db, &req).unwrap();
        assert!(dry.dry_run);
        assert!(dry.bytes_to_send > 0);
        assert_eq!(sim.total_bytes_written, tx_before_dry);

        let live = LibrarianEngine::live_write(
            &profile,
            &db,
            &mut sim,
            &HwWriteRequest {
                allow_hw_write: true,
                experimental_hw_write: true,
                ..req
            },
        )
        .unwrap();
        assert!(live.written);

        // Sibling slot MUST remain byte-for-byte untouched!
        if let Some(sib_before) = sibling_before {
            let sib_after = sim.slot_unpacked(&profile, bank, bank.slot_start + 1).unwrap();
            assert_eq!(sib_after, sib_before, "sibling slot modified for {rel}");
        }

        // Restore recovers original slot byte-for-byte.
        LibrarianEngine::restore_backup(
            &profile,
            &db,
            &mut sim,
            &profile.meta.id,
            dev_id,
            &live.backup_id,
            true,
            true,
        )
        .unwrap();
        assert_eq!(
            sim.slot_unpacked(&profile, bank, bank.slot_start).unwrap(),
            orig_slot,
            "restore mismatch for {rel}"
        );
    }
}

#[test]
fn wave_a_bank_select_sysex_multiblock_rq1_profile_scoped_patches_and_atomic_db_transactions() {
    // 1. `#45 P1-10`: Oberheim Matrix-1000 emits `bank.select_sysex` (`F0 10 06 0A <bank> F7`)
    //    before `LibrarianEngine` / `VaultEngine` slot pulls and writes!
    let m1k = load_profile("profiles/oberheim_matrix1000.synth.yaml");
    let db = EngineDb::open_in_memory().unwrap();
    let mut sim_m1k = VirtualSynthSim::from_profile(&m1k);

    let _ = LibrarianEngine::pull_slot(&m1k, &db, &mut sim_m1k, "m1k", 0, "user_1", 5, true)
        .unwrap();
    assert_eq!(sim_m1k.active_selected_bank.as_deref(), Some("user_1"));
    assert!(
        sim_m1k
            .rx_log
            .contains(&vec![0xF0, 0x10, 0x06, 0x0A, 0x01, 0xF7]),
        "Matrix-1000 pull on user_1 must emit F0 10 06 0A 01 F7 bank select first"
    );

    let _ = VaultEngine::capture_bank(&m1k, &db, &mut sim_m1k, "m1k", 0, "rom_3", Some(2), 1_000)
        .unwrap();
    assert_eq!(sim_m1k.active_selected_bank.as_deref(), Some("rom_3"));
    assert!(
        sim_m1k
            .rx_log
            .contains(&vec![0xF0, 0x10, 0x06, 0x0A, 0x03, 0xF7]),
        "Matrix-1000 Vault capture on rom_3 must emit F0 10 06 0A 03 F7 bank select first"
    );

    // 2. `#45 P0-4`: Roland JV-1080 `MultiBlockAddressed` emits all 5 `RQ1` block requests!
    let jv1080 = load_profile("profiles/roland_jv1080.synth.yaml");
    let mut sim_jv = VirtualSynthSim::from_profile(&jv1080);
    let jv_user = jv1080.storage.as_ref().unwrap().bank_by_id("user").unwrap();
    let req_frames =
        LibrarianEngine::build_bank_slot_request_frames(&jv1080, 0x10, jv_user, 2).unwrap();
    assert_eq!(
        req_frames.len(),
        5,
        "JV-1080 must render 5 RQ1 request frames (Common + Tone 1..4)"
    );
    sim_jv.rx_log.clear();
    let _ = LibrarianEngine::pull_slot(&jv1080, &db, &mut sim_jv, "jv", 0x10, "user", 2, true)
        .unwrap();
    assert_eq!(
        sim_jv.rx_log.len(),
        5,
        "VirtualSynthSim must log all 5 RQ1 request frames on JV-1080 pull"
    );

    // 3. `#45 P1-13`: Profile-scoped `get_patch_for_profile`, `delete_patch_for_profile`,
    //    `upsert_patch` cross-profile hijack guard, and `LibrarianEngine::dry_run_write` guard!
    let xl7_patch = db
        .upsert_patch(
            "xl7",
            "emu.xl7_command_station",
            &UpsertPatchInput {
                preset_id: Some("xl7-secret".into()),
                name: "XL-7 Secret Bass".into(),
                ..Default::default()
            },
        )
        .unwrap();
    assert_eq!(xl7_patch.preset_id, "xl7-secret");
    // Querying or deleting under another instrument's profile MUST see None / false!
    assert!(
        db.get_patch_for_profile("jv", "roland.jv_1080", "xl7-secret")
            .unwrap()
            .is_none()
    );
    assert!(
        !db.delete_patch_for_profile("roland.jv_1080", "xl7-secret")
            .unwrap()
    );
    // Attempting to overwrite `xl7-secret` under `roland.jv_1080` MUST fail validation!
    assert!(matches!(
        db.upsert_patch(
            "jv",
            "roland.jv_1080",
            &UpsertPatchInput {
                preset_id: Some("xl7-secret".into()),
                name: "Hijacked".into(),
                ..Default::default()
            },
        ),
        Err(EngineError::Validation(_))
    ));
    // LibrarianEngine::dry_run_write on JV-1080 referencing `xl7-secret` MUST return NotFound!
    assert!(matches!(
        LibrarianEngine::dry_run_write(
            &jv1080,
            &db,
            &HwWriteRequest {
                inst_id: "jv".into(),
                preset_id: "xl7-secret".into(),
                bank_id: "user".into(),
                slot: 0,
                device_id: 0x10,
                allow_hw_write: false,
                experimental_hw_write: false,
                params_override: None,
                name_override: None,
            },
        ),
        Err(EngineError::NotFound(_))
    ));
    // Scoped lookup and delete under the true owning profile succeeds!
    assert!(
        db.get_patch_for_profile("xl7", "emu.xl7_command_station", "xl7-secret")
            .unwrap()
            .is_some()
    );
    assert!(
        db.delete_patch_for_profile("emu.xl7_command_station", "xl7-secret")
            .unwrap()
    );

    // 4. `#45 P1-13` & `#42 P1-6`: `import_bundle` wraps all writes in an atomic SQLite
    //    transaction and rejects XSS/URL hygiene violations in `ui_views` with full ROLLBACK!
    let db_atomic = EngineDb::open_in_memory().unwrap();
    let mut bundle = db.export_bundle(None, None).unwrap();
    assert!(!bundle.patches.is_empty());
    bundle.views.push(UiViewRecord {
        view_id: "community.evil.panel".into(),
        name: "Evil <script>alert(1)</script>".into(),
        targets_json: "[\"emu.xl7_command_station\"]".into(),
        view_json: "{}".into(),
        is_builtin: true,
        updated_at: 1,
    });
    assert!(matches!(
        db_atomic.import_bundle(&bundle, |id| id.to_string()),
        Err(EngineError::Validation(_))
    ));
    // Because `import_bundle` ran inside `BEGIN IMMEDIATE ... ROLLBACK`, ZERO patches were left behind!
    assert_eq!(
        db_atomic.preset_count(None).unwrap(),
        0,
        "failed import_bundle must atomically roll back earlier patches in the batch"
    );
}
