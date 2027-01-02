//! Regression tests for Phase 2 core security & safety hardening (`[CE-01]`..`[CE-16]`).

use std::collections::{BTreeMap, BTreeSet};
use std::path::{Path, PathBuf};

use patchscreen_core::controller::{
    ControllerMapSpec, ControllerSpec, validate_controller, validate_controller_and_map,
};
use patchscreen_core::csv_table::{load_param_table_csv, parse_param_table_csv};
use patchscreen_core::hooks::{HookError, parse_hex_bytes};
use patchscreen_core::hygiene::{
    MAX_CONTROLLER_BYTES, MAX_CSV_BYTES, MAX_OVERLAY_BYTES, MAX_PANEL_BYTES, MAX_PROFILE_BYTES,
    check_hygiene_str,
};
use patchscreen_core::overlay::{HardwareOverlay, OverlayError};
use patchscreen_core::panel::{PanelSpec, validate_panel};
use patchscreen_core::profile::{Profile, ProfileError, RxContext};
use patchscreen_core::storage::{
    BankContainerDef, ChecksumOver, FieldEncoding, MAX_STORAGE_UNPACKED_BYTES, NameFormatSpec,
    PackingCodec, StorageBank, StorageChecksum, StorageError, StorageFieldMap, StorageMedium,
    StoragePacking, StorageQuirks, StorageSpec, StorageTier, StorageTransfer, TransferKind,
    VerificationTier,
};
use patchscreen_core::wire::{ClientKind, WireMessage};

fn repo_root() -> PathBuf {
    Path::new(env!("CARGO_MANIFEST_DIR"))
        .parent()
        .unwrap()
        .parent()
        .unwrap()
        .to_path_buf()
}

#[test]
fn all_shipped_profiles_overlays_panels_and_controllers_pass_hardened_validation() {
    let root = repo_root();

    // 1. Load every shipped synth profile (`profiles/*.synth.yaml` and `profiles/templates/*.synth.yaml`).
    let mut profiles_by_id: BTreeMap<String, Profile> = BTreeMap::new();
    for dir in [root.join("profiles"), root.join("profiles/templates")] {
        let mut entries: Vec<PathBuf> = std::fs::read_dir(&dir)
            .unwrap()
            .filter_map(|e| e.ok().map(|e| e.path()))
            .filter(|p| {
                p.file_name()
                    .and_then(|n| n.to_str())
                    .is_some_and(|n| n.ends_with(".synth.yaml"))
            })
            .collect();
        entries.sort();
        assert!(!entries.is_empty(), "expected profiles in {}", dir.display());
        for path in entries {
            let prof = Profile::load_from_path(&path)
                .unwrap_or_else(|e| panic!("shipped profile {} failed: {e}", path.display()));
            profiles_by_id.insert(prof.meta.id.clone(), prof);
        }
    }

    // 2. Load & validate every shipped overlay (`profiles/overlays/*.overlay.yaml`).
    let overlays = HardwareOverlay::load_dir(&root.join("profiles/overlays"))
        .expect("all shipped overlays must load cleanly");
    assert!(overlays.len() >= 4);

    // 3. Load & validate every shipped panel (`panels/*.panel.yaml`) against its target profile.
    let mut panel_paths: Vec<PathBuf> = std::fs::read_dir(root.join("panels"))
        .unwrap()
        .filter_map(|e| e.ok().map(|e| e.path()))
        .filter(|p| {
            p.file_name()
                .and_then(|n| n.to_str())
                .is_some_and(|n| n.ends_with(".panel.yaml"))
        })
        .collect();
    panel_paths.sort();
    assert!(!panel_paths.is_empty());
    for path in panel_paths {
        let panel = PanelSpec::load_from_path(&path)
            .unwrap_or_else(|e| panic!("shipped panel {} failed parse: {e}", path.display()));
        let profile = profiles_by_id.get(&panel.profile_id);
        let report = validate_panel(&panel, profile);
        assert!(
            report.ok,
            "shipped panel {} failed validation: {:?}",
            path.display(),
            report.errors
        );
    }

    // 4. Load & validate every shipped controller and map (`controllers/*.yaml`).
    let ctrl_dir = root.join("controllers");
    let mut ctrls_by_id: BTreeMap<String, ControllerSpec> = BTreeMap::new();
    for entry in std::fs::read_dir(&ctrl_dir).unwrap() {
        let path = entry.unwrap().path();
        let name = path.file_name().unwrap().to_str().unwrap();
        if name.ends_with(".controller.yaml") {
            let ctrl = ControllerSpec::load_from_path(&path)
                .unwrap_or_else(|e| panic!("shipped controller {name} failed parse: {e}"));
            let rep = validate_controller(&ctrl);
            assert!(rep.is_ok(), "shipped controller {name} failed: {:?}", rep.errors);
            ctrls_by_id.insert(ctrl.id.clone(), ctrl);
        }
    }
    for entry in std::fs::read_dir(&ctrl_dir).unwrap() {
        let path = entry.unwrap().path();
        let name = path.file_name().unwrap().to_str().unwrap();
        if name.ends_with(".map.yaml") {
            let map = ControllerMapSpec::load_from_path(&path)
                .unwrap_or_else(|e| panic!("shipped map {name} failed parse: {e}"));
            let ctrl = ctrls_by_id.get(&map.controller_id).unwrap();
            let prof = profiles_by_id.get(&map.profile_id).unwrap();
            let rep = validate_controller_and_map(ctrl, &map, prof);
            assert!(rep.is_ok(), "shipped map {name} failed: {:?}", rep.errors);
        }
    }
}

#[test]
fn ce01_hygiene_blocks_bypasses_across_profile_csv_panel_overlay_and_controller() {
    let bypasses = [
        "java\tscript:alert(1)",
        "java\u{200B}script:alert(1)",
        "&#x6a;avascript:alert(1)",
        "vbscript:x",
        "data:text/html,hi",
        "//evil.example/a.js",
        "<iframe src=x>",
        "<img src=x>",
        "<style>body{}</style>",
        "onload=alert(1)",
        "onfocus = alert(1)",
        "srcdoc=1",
        "expression(1)",
        "url(x)",
        "@import 'x'",
        "bad\u{202E}bidi",
    ];
    for p in bypasses {
        assert!(check_hygiene_str(p).is_some(), "expected hygiene reject for {p:?}");
    }

    // Profile hygiene (including untyped display_map)
    let bad_profile = r#"
schema: patchscreen.profile/v0.2
meta:
  id: test.hygiene
  manufacturer: Test
  model: Bad
  family: test
  profile_version: 0.1.0
  license: MIT OR Apache-2.0
capabilities:
  two_way: false
  multitimbral_parts: 1
  edit_buffer_mode: live_ram
  sysex_device_id: { min: 0, max: 126, default: 0 }
  batch_edit: { enabled: false, max_pairs_playing: 1, max_pairs_idle: 1, spec_hard_max_pairs: 1 }
  packet_delay_ms: { min: 0, max: 100, default: 0, safe_fallback: 10 }
addressing: { strategy: single_part, part_base_offset: 1 }
codecs: { cc: { kind: midi_cc } }
semantic_blocks: [ { id: main, type: global, label: Main } ]
parameters:
  - id: p.one
    index: 0
    block: main
    label: Clean
    value_type: int
    range: [0, 127]
    default: 0
    display_map: { note: "&#x6a;avascript:alert(1)" }
    codec_ref: cc
    fast_path_cc: 74
    automatable_priority: 1
golden_tests: []
"#;
    let err = Profile::load_from_str(bad_profile, None).unwrap_err();
    assert!(matches!(err, ProfileError::Validation(msg) if msg.contains("hygiene")));

    // CSV hygiene
    let bad_csv = "\
param_id_ref,param_id_dec,param_id_wire_hex,spec_name,min,max,default,signed,scope,layer_context,notes
P1,1,01,OK_NAME,0,127,0,false,global,-1,<img src=x onerror=1>
";
    assert!(matches!(
        parse_param_table_csv(bad_csv, "bad.csv"),
        Err(ProfileError::Csv { .. })
    ));

    // Overlay hygiene
    let bad_overlay = r#"
schema: patchscreen.overlay/v1
id: bad.ov
name: "java\u200Bscript:alert(1)"
kind: rom_expansion
target_profiles: [emu.xl7_command_station]
license: MIT
"#;
    assert!(matches!(
        HardwareOverlay::load_from_str(bad_overlay),
        Err(OverlayError::HygieneViolation { .. })
    ));
}

#[test]
fn ce02_parse_hex_bytes_rejects_multibyte_utf8_without_panicking() {
    for bad in ["aéa", "🎉", "€a", "0x🎉", "01 aéa 02"] {
        assert!(
            matches!(parse_hex_bytes(bad), Err(HookError::InvalidHex { .. })),
            "expected InvalidHex for {bad:?}"
        );
    }
    assert_eq!(parse_hex_bytes("F0 0x7E 7F F7").unwrap(), vec![0xF0, 0x7E, 0x7F, 0xF7]);
}

#[test]
fn ce03_ce07_storage_checked_math_bounds_and_raw_blob_guards() {
    let mut spec = StorageSpec {
        tier: StorageTier::SlotReadWrite,
        verification: VerificationTier::Draft,
        preserve_unknown_bytes: true,
        edit_buffer: None,
        banks: vec![StorageBank {
            id: "ram".into(),
            label: "RAM".into(),
            wire_id: 0,
            rom_id: None,
            slot_start: 0,
            slot_end: 3,
            writable: true,
            medium: StorageMedium::Ram,
            reserved_slots: vec![],
            select_cc0: None,
            select_cc32: None,
            select_sysex: Some(vec![0xF0, 0x18, 0x0F, 0x7F, 0x55, 0xF7]), // broadcast 0x7F!
        }],
        discovery: None,
        transfer: StorageTransfer {
            kind: TransferKind::BankContainer,
            bank_container: Some(BankContainerDef {
                slots_per_bank: usize::MAX,
                slot_stride_bytes: 2,
                header_bytes: usize::MAX,
                footer_bytes: 1,
            }),
            ..StorageTransfer::default()
        },
        packing: StoragePacking {
            codec: PackingCodec::Raw7bit,
            payload_offset: usize::MAX,
            unpacked_len: 16,
        },
        checksum: StorageChecksum {
            hook: "sum_mod128".into(),
            accept_7f_wildcard: false,
            over: ChecksumOver::Wire,
            start_offset: usize::MAX,
            end_offset_from_end: usize::MAX,
        },
        name_query: None,
        name_format: NameFormatSpec {
            offset: usize::MAX,
            length: 8,
            ..NameFormatSpec::default()
        },
        field_map: vec![StorageFieldMap {
            param_id: "p0".into(),
            offset: usize::MAX,
            encoding: FieldEncoding::U7,
            bit_offset: 0,
            bit_width: 0,
            signed: false,
            value_table: None,
            value_offset: i32::MAX,
        }],
        quirks: StorageQuirks::default(),
    };

    // Validation catches broadcast select_sysex
    let known = BTreeSet::from(["p0".to_string()]);
    assert!(matches!(
        spec.validate(&known),
        Err(StorageError::BroadcastIdRefused)
    ));

    // Operations with huge/overflowing offsets return Err without panicking!
    assert!(spec.unpack_dump(&[vec![0xF0, 0x01, 0x02, 0xF7]]).is_err());
    assert!(spec.extract_bank_slot(&[0u8; 32], 1).is_err());
    assert!(spec.splice_bank_container(&[0u8; 32], 1, &[0u8; 2]).is_err());
    assert!(spec.decode_params(&[0u8; 32]).is_err());
    assert!(
        spec.apply_params_to_base(&[0u8; 32], None, &BTreeMap::from([("p0".into(), 10)]))
            .is_err()
    );

    // Value offset overflow caught cleanly (not panicking)
    spec.name_format.length = 0;
    spec.field_map[0].offset = 0;
    assert!(spec.decode_params(&[5u8; 4]).is_err());
    spec.field_map[0].value_offset = i32::MIN;
    assert!(
        spec.apply_params_to_base(&[0u8; 4], None, &BTreeMap::from([("p0".into(), 10)]))
            .is_err()
    );

    // Oversized unpacked_len rejected by validate()
    spec.banks[0].select_sysex = None;
    spec.packing.payload_offset = 0;
    spec.packing.unpacked_len = MAX_STORAGE_UNPACKED_BYTES + 1;
    spec.checksum.start_offset = 0;
    spec.checksum.end_offset_from_end = 2;
    spec.transfer.kind = TransferKind::SinglePacket;
    spec.transfer.bank_container = None;
    assert!(matches!(
        spec.validate(&known),
        Err(StorageError::Validation(_))
    ));

    // encode_edit_buffer_dump rejects raw_blob with non-7-bit interior byte or broadcast 0x7F
    let prof = Profile::load_from_path(&repo_root().join("profiles/generic_cc_synth.synth.yaml"))
        .unwrap();
    spec.packing.unpacked_len = 16;
    let bad_7bit = vec![0xF0, 0x18, 0x0F, 0x00, 0x80, 0xF7];
    assert!(matches!(
        spec.encode_edit_buffer_dump(&prof, 0, 1, None, &BTreeMap::new(), Some(&bad_7bit)),
        Err(StorageError::InvalidDataByte { byte: 0x80, .. })
    ));
    let bad_bcast = vec![0xF0, 0x18, 0x0F, 0x7F, 0x55, 0xF7];
    assert!(matches!(
        spec.encode_edit_buffer_dump(&prof, 0, 1, None, &BTreeMap::new(), Some(&bad_bcast)),
        Err(StorageError::BroadcastIdRefused)
    ));
}

#[cfg(unix)]
#[test]
fn ce05_csv_loader_rejects_symlinks() {
    use std::os::unix::fs::symlink;

    let base = std::env::temp_dir().join(format!("patchscreen-csv-sym-{}", std::process::id()));
    let _ = std::fs::remove_dir_all(&base);
    let profile_dir = base.join("profiles");
    std::fs::create_dir_all(&profile_dir).unwrap();
    let secret = base.join("outside.csv");
    std::fs::write(&secret, "param_id_ref,param_id_dec,param_id_wire_hex,spec_name,min,max,default,signed,scope,layer_context\n").unwrap();
    let link = profile_dir.join("evil.csv");
    symlink(&secret, &link).unwrap();

    let err = load_param_table_csv(&profile_dir, "evil.csv").unwrap_err();
    assert!(matches!(err, ProfileError::InvalidCsvPath { .. }));
    let _ = std::fs::remove_dir_all(&base);
}

#[test]
fn ce09_profile_narrowing_overflow_and_request_count_guards() {
    let xl7 = Profile::load_from_path(&repo_root().join("profiles/emu_xl7.synth.yaml")).unwrap();

    // active_layer = 256 must NOT truncate `as i8` to 0 and match Layer 1!
    let mut ctx = RxContext {
        active_channel: Some(0),
        active_preset: Some(-1),
        active_layer: Some(256),
        last_ctx_ts_ms: 0,
    };
    // Wire frame for layer filter cutoff (`02 0C` = 1538, value 100 = `64 00`)
    let frame = vec![0xF0, 0x18, 0x0F, 0x00, 0x55, 0x01, 0x02, 0x02, 0x0C, 0x64, 0x00, 0xF7];
    let rep = xl7.decode_sysex_frame(&frame, &mut ctx).unwrap();
    assert!(
        rep.values.is_empty(),
        "active_layer=256 must not wrap to layer 0, got {:?}",
        rep.values
    );

    // active_channel = 256 must NOT wrap to part 1!
    let mut ctx_ch = RxContext {
        active_channel: Some(256),
        active_preset: Some(-1),
        active_layer: Some(0),
        last_ctx_ts_ms: 0,
    };
    let rep_ch = xl7.decode_sysex_frame(&frame, &mut ctx_ch).unwrap();
    assert!(rep_ch.values.is_empty());

    // encode_param_request with 128 IDs must fail rather than truncating count to 0
    let ids: Vec<Vec<u8>> = (0..128).map(|_| vec![0x02, 0x0C]).collect();
    assert!(xl7.encode_param_request("param_request", 0, &ids).is_err());

    // Extreme i32 range never panics in param_uses_14bit_nrpn or encode_cc_wire
    let mut p = xl7.parameters[0].clone();
    p.range = [i32::MIN, i32::MAX];
    p.cc_value_table = vec![0, 64, 127];
    assert!(xl7.param_uses_14bit_nrpn(&p));
    let _ = p.encode_cc_wire(i32::MAX);
    let _ = p.decode_cc_wire(64);
}

#[test]
fn ce13_ce15_ce16_size_caps_redacted_debug_spdx_and_validator_edges() {
    // Size caps reject oversized inputs immediately
    let big_panel = " ".repeat(MAX_PANEL_BYTES + 1);
    assert!(PanelSpec::load_from_str(&big_panel, "big.panel.yaml").is_err());
    let big_ov = " ".repeat(MAX_OVERLAY_BYTES + 1);
    assert!(HardwareOverlay::load_from_str(&big_ov).is_err());
    let big_ctrl = " ".repeat(MAX_CONTROLLER_BYTES + 1);
    assert!(ControllerSpec::load_from_str(&big_ctrl, "big.controller.yaml").is_err());
    assert!(ControllerMapSpec::load_from_str(&big_ctrl, "big.map.yaml").is_err());
    let big_prof = " ".repeat(MAX_PROFILE_BYTES + 1);
    assert!(Profile::load_from_str(&big_prof, None).is_err());
    let big_csv = "a".repeat(MAX_CSV_BYTES + 1);
    assert!(parse_param_table_csv(&big_csv, "big.csv").is_err());

    // WireMessage::Hello redacts token in Debug output
    let msg = WireMessage::Hello {
        client_kind: ClientKind::Screen,
        client_name: "iPad".into(),
        token: "secret-pairing-token-9999".into(),
    };
    let dbg = format!("{msg:?}");
    assert!(dbg.contains("[REDACTED]"));
    assert!(!dbg.contains("secret-pairing-token-9999"));

    // Overlay SPDX allowlist rejects non-allowlisted strings containing "MIT"
    let bad_lic = r#"
schema: patchscreen.overlay/v1
id: bad.license
name: Bad License
kind: rom_expansion
target_profiles: [emu.xl7_command_station]
license: GPL-3.0-NOT-MIT
"#;
    assert!(matches!(
        HardwareOverlay::load_from_str(bad_lic),
        Err(OverlayError::Validation(_))
    ));

    // Controller rejects dual cc + note on a single control & invalid companion_panel_id
    let dual_ctrl = r#"
schema: patchscreen.controller/v1
id: test.dual
name: Dual
manufacturer: Test
usb_port_match: ["Test"]
controls:
  - { id: pad1, kind: pad, channel: 1, cc: 10, note: 60, encoding: absolute_7bit }
"#;
    let ctrl = ControllerSpec::from_yaml_str(dual_ctrl).unwrap();
    let crep = validate_controller(&ctrl);
    assert!(!crep.is_ok());
    assert!(crep.errors.iter().any(|e| e.code == "INVALID_ENCODING_ADDR"));

    // ControllerMap rejects invalid companion_panel_id slug
    let twister = ControllerSpec::load_from_path(
        &repo_root().join("controllers/djtechtools_midi_fighter_twister.controller.yaml"),
    )
    .unwrap();
    let xl7 = Profile::load_from_path(&repo_root().join("profiles/emu_xl7.synth.yaml")).unwrap();
    let bad_map = ControllerMapSpec::from_yaml_str(
        r#"
schema: patchscreen.controller_map/v1
id: test.bad_comp
controller_id: djtechtools.midi_fighter_twister
profile_id: emu.xl7_command_station
companion_panel_id: "BAD/PANEL ID"
pages:
  - id: A
    label: Main
    bindings:
      - { control: enc_01, param: quick_edit.knob_a }
"#,
    )
    .unwrap();
    let mrep = validate_controller_and_map(&twister, &bad_map, &xl7);
    assert!(!mrep.is_ok());
    assert!(
        mrep.errors
            .iter()
            .any(|e| e.code == "INVALID_ID" && e.path == "map.companion_panel_id")
    );

    // Panel rejects stray tabs on a `section`
    let stray_tabs_panel = r#"
schema: patchscreen.panel/v1
id: test.stray
profile_id: generic.cc_synth
name: Stray Tabs
sections:
  - id: s1
    title: S1
    type: section
    grid: { cols: 2, rows: 1 }
    controls: []
    tabs:
      - id: t1
        label: T1
        sections: []
"#;
    let panel = PanelSpec::from_yaml_str(stray_tabs_panel).unwrap();
    let prep = validate_panel(&panel, None);
    assert!(!prep.ok);
    assert!(prep.errors.iter().any(|e| e.code == "INVALID_STRUCTURE"));
}
