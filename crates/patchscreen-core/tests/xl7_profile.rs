use std::collections::{BTreeMap, BTreeSet};
use std::path::{Path, PathBuf};

use patchscreen_core::{
    BinaryEncoding, ControllerMapSpec, ControllerSpec, GoldenDirection, HardwareOverlay,
    LayerScope, PanelSpec, ParamDefault, Profile, ProfileError, ProfileReadiness, RxContext,
    ValueType, run_golden_tests, run_storage_golden_tests, validate_controller,
    validate_controller_and_map, validate_panel,
};

fn xl7_yaml_path() -> PathBuf {
    PathBuf::from(env!("CARGO_MANIFEST_DIR"))
        .join("../../profiles/emu_xl7.synth.yaml")
}

fn proteus2000_yaml_path() -> PathBuf {
    PathBuf::from(env!("CARGO_MANIFEST_DIR"))
        .join("../../profiles/emu_proteus2000.synth.yaml")
}

#[test]
fn loads_xl7_profile_and_passes_all_golden_vectors() {
    let profile = Profile::load_from_path(&xl7_yaml_path()).expect("XL-7 profile must load & pass");
    assert_eq!(profile.meta.id, "emu.xl7_command_station");
    assert!(profile.schema_hash.starts_with("sha256:"));
    assert_eq!(profile.schema_hash.len(), 7 + 64);

    let report = run_golden_tests(&profile).unwrap();
    assert!(report.is_ok(), "failures: {:?}", report.failures);
    assert!(report.total >= 12);
    assert_eq!(report.passed, report.total);

    // Ensure both encode and decode golden tests exist
    assert!(profile.golden_tests.iter().any(|t| t.direction == GoldenDirection::Encode));
    assert!(profile.golden_tests.iter().any(|t| t.direction == GoldenDirection::Decode));

    // Verify all 4 layers exist with shared wire IDs (1538/1539) and distinct indices/contexts
    let expected_indices = [10u16, 12, 14, 16];
    for (i, &idx) in expected_indices.iter().enumerate() {
        let p = profile
            .param_by_id(&format!("layer{}.filter.cutoff", i + 1))
            .expect("layer filter cutoff must exist");
        assert_eq!(p.index, idx);
        assert_eq!(p.layer_context, Some(i as i8));
        assert_eq!(p.param_id_wire.as_deref(), Some(&[0x02, 0x0C][..]));
        assert_eq!(p.range, [0, 255]);
        assert_eq!(p.fast_path_cc, None, "Layer SysEx must NOT carry Quick-Edit CC");
        assert_eq!(p.binary_encoding(), BinaryEncoding::U16Le);
    }

    // Quick-Edit Knobs A-P strictly separated with 7-bit CCs
    let qe_a = profile.param_by_id("quick_edit.knob_a").unwrap();
    let qe_b = profile.param_by_id("quick_edit.knob_b").unwrap();
    assert_eq!(qe_a.fast_path_cc, Some(74));
    assert_eq!(qe_b.fast_path_cc, Some(71));
    assert_eq!(qe_a.range, [0, 127]);
    assert_eq!(qe_b.range, [0, 127]);

    // Arp note wire 1..19 & preset select signed i16_le
    let arp_note = profile.param_by_id("arp.note").unwrap();
    assert_eq!(arp_note.index, 2);
    assert_eq!(arp_note.range, [1, 19]);
    let preset_sel = profile.param_by_id("edit.preset_select").unwrap();
    assert_eq!(preset_sel.binary_encoding(), BinaryEncoding::I16Le);

    // Unlock footer preserves device ID & ROM ID param 0A 01
    let dump = &profile.dumps["preset_edit_buffer"];
    assert_eq!(dump.upload_inter_packet_pause_ms, Some(150));
    let footer = dump.unlock_footer.as_ref().unwrap();
    assert_eq!(footer.param_id_wire, vec![0x0A, 0x01]);
    assert!(footer.restore_channel_rom_id);
    assert!(footer.use_profile_device_id);
    assert_eq!(profile.capabilities.packet_delay_ms.dump_upload_min_ms, Some(150));

    // All 4 layers have 24 PatchCords, 3 envelopes, 2 LFOs, and 51 filter types
    for l in 1..=4 {
        let ft = profile.param_by_id(&format!("layer{l}.filter.type")).unwrap();
        assert_eq!(ft.enum_values.len(), 51);
        assert!(profile.param_by_id(&format!("layer{l}.cord24.amount")).is_some());
        assert!(profile.param_by_id(&format!("layer{l}.lfo2.sync")).is_some());
        assert!(profile.param_by_id(&format!("layer{l}.aux_env.repeat")).is_some());
    }
}

#[test]
fn compiled_schema_strips_sysex_internals() {
    let profile = Profile::load_from_path(&xl7_yaml_path()).unwrap();
    let compiled = profile.to_compiled_schema();
    let val = serde_json::to_value(&compiled).unwrap();
    let obj = val.as_object().unwrap();

    for forbidden in ["codecs", "dumps", "addressing", "golden_tests", "param_table_csv"] {
        assert!(!obj.contains_key(forbidden), "compiled schema must strip '{forbidden}'");
    }
    for param in obj["parameters"].as_array().unwrap() {
        let p = param.as_object().unwrap();
        assert!(!p.contains_key("param_id_wire"));
        assert!(!p.contains_key("param_id_ref"));
        assert!(!p.contains_key("codec_ref"));
        assert!(!p.contains_key("addr_4b"));
    }
    assert_eq!(compiled.schema_hash, profile.schema_hash);

    // Deterministic across reloads
    let profile2 = Profile::load_from_path(&xl7_yaml_path()).unwrap();
    assert_eq!(profile.schema_hash, profile2.schema_hash);
}

#[test]
fn refuses_broadcast_device_id_7f() {
    let profile = Profile::load_from_path(&xl7_yaml_path()).unwrap();
    let res = profile.encode_param_edit("param_edit", 0x7F, &[(vec![0x04, 0x08], 5)]);
    assert!(matches!(res, Err(ProfileError::BroadcastIdRefused)));
    let res2 = profile.encode_param_request("param_request", 0x7F, &[vec![0x02, 0x07]]);
    assert!(matches!(res2, Err(ProfileError::BroadcastIdRefused)));
}

#[test]
fn unknown_context_fails_safe_and_layer_all_fans_out() {
    let profile = Profile::load_from_path(&xl7_yaml_path()).unwrap();

    // Layer-scoped cutoff (02 0C) with all-null context must NOT guess channel 1 or layer 1
    let mut ctx = RxContext::default();
    let frame = [0xF0, 0x18, 0x0F, 0x00, 0x55, 0x01, 0x02, 0x02, 0x0C, 0x54, 0x00, 0xF7];
    let report = profile.decode_sysex_frame(&frame, &mut ctx).unwrap();
    assert!(report.values.is_empty());
    assert!(!report.warnings.is_empty());

    // Channel-scoped enable (07 01) with active_channel=None must NOT guess
    let frame_ch = [0xF0, 0x18, 0x0F, 0x00, 0x55, 0x01, 0x02, 0x07, 0x01, 0x00, 0x00, 0xF7];
    let report_ch = profile.decode_sysex_frame(&frame_ch, &mut ctx).unwrap();
    assert!(report_ch.values.is_empty());
    assert!(!report_ch.warnings.is_empty());

    // active_layer = -1 broadcasts to all 4 layers with LayerScope::All
    let mut ctx_all = RxContext {
        active_channel: Some(0),
        active_preset: Some(-1),
        active_layer: Some(-1),
        last_ctx_ts_ms: 0,
    };
    let report_all = profile.decode_sysex_frame(&frame, &mut ctx_all).unwrap();
    assert_eq!(report_all.values.len(), 4);
    for (i, v) in report_all.values.iter().enumerate() {
        assert_eq!(v.param_id, format!("layer{}.filter.cutoff", i + 1));
        assert_eq!(v.part, 1);
        assert_eq!(v.layer_scope, LayerScope::All);
        assert_eq!(v.value, 84);
    }
}

#[test]
fn rejects_csv_path_traversal_in_profile_yaml() {
    let yaml = r#"
schema: patchscreen.profile/v0.1
meta:
  id: test.bad
  manufacturer: Test
  model: Bad
  family: test
  profile_version: 0.1.0
  license: MIT
param_table_csv: ../escape.csv
capabilities:
  two_way: false
  multitimbral_parts: 1
  edit_buffer_mode: live_ram
  sysex_device_id: { min: 0, max: 126, default: 0 }
  batch_edit: { enabled: false, max_pairs_playing: 1, max_pairs_idle: 1, spec_hard_max_pairs: 1 }
  packet_delay_ms: { min: 0, max: 100, default: 0, safe_fallback: 10 }
addressing:
  strategy: single_part
codecs:
  cc_fast: { kind: midi_cc }
semantic_blocks:
  - { id: b, type: knob_bank, label: "Knobs" }
parameters: []
golden_tests: []
"#;
    let res = Profile::load_from_str(yaml, Some("param_id_ref,param_id_dec,param_id_wire_hex,spec_name,min,max,default,signed,scope,layer_context\n"));
    assert!(matches!(res, Err(ProfileError::InvalidCsvPath { .. })));
}

#[test]
fn roland_jv1080_portability_golden_vector() {
    let yaml = r#"
schema: patchscreen.profile/v0.1
meta:
  id: roland.jv1080
  manufacturer: Roland
  model: JV-1080
  family: jv_xp_super
  profile_version: 0.1.0
  license: MIT OR Apache-2.0
capabilities:
  two_way: true
  multitimbral_parts: 16
  edit_buffer_mode: temp_memory_area
  sysex_device_id: { min: 0x10, max: 0x1F, default: 0x10 }
  batch_edit: { enabled: false, max_pairs_playing: 1, max_pairs_idle: 1, spec_hard_max_pairs: 1 }
  packet_delay_ms: { min: 0, max: 500, default: 20, safe_fallback: 40 }
addressing:
  strategy: hierarchical_4byte_addr
codecs:
  dt1_write:
    kind: sysex
    frame: [0xF0, 0x41, "$device_id", 0x6A, 0x12, "$addr_4b", "$data", "$checksum", 0xF7]
    checksum: { hook: roland_mod128_checksum, range: ["$addr_4b", "$data"] }
semantic_blocks:
  - { id: parts, type: track_strip, label: "Parts" }
parameters:
  - id: part1.name
    index: 0
    block: parts
    label: "Name"
    value_type: str
    range: [0, 12]
    default: "Init"
    codec_ref: dt1_write
    automatable_priority: 0
golden_tests:
  - name: "DT1: Performance Part 1 Rx Switch = Off"
    direction: encode
    inputs: { codec: dt1_write, device_id: 0x10, addr_4b: [0x01, 0x00, 0x10, 0x00], data: [0x00] }
    expected_hex: "F0 41 10 6A 12 01 00 10 00 00 6F F7"
"#;
    let profile = Profile::load_from_str(yaml, None).expect("Roland DT1 golden must pass");
    let name_param = profile.param_by_id("part1.name").unwrap();
    assert_eq!(name_param.value_type, ValueType::Str);
    assert_eq!(name_param.default, ParamDefault::Str("Init".into()));
    assert_eq!(name_param.binary_encoding(), BinaryEncoding::JsonOnly);
}

#[test]
fn loads_proteus2000_full_736_param_parity_and_32_part_decode() {
    let xl7 = Profile::load_from_path(&xl7_yaml_path()).expect("XL-7 profile must load");
    let p2k = Profile::load_from_path(&proteus2000_yaml_path())
        .expect("Proteus 2000 profile must load & pass");

    assert_eq!(p2k.meta.id, "emu.proteus_2000");
    assert_eq!(p2k.meta.model, "Proteus 2000");
    assert_eq!(p2k.readiness(), ProfileReadiness::Full);
    assert_eq!(p2k.parameters.len(), 736);
    assert_eq!(p2k.parameters.len(), xl7.parameters.len());

    // 32-part dual-DIN rack capabilities and channel selector range 0..31
    assert_eq!(p2k.capabilities.multitimbral_parts, 32);
    assert_eq!(p2k.capabilities.midi_inputs, 2);
    let ch_sel = p2k.param_by_id("multitimbral.channel_select").unwrap();
    assert_eq!(ch_sel.range, [0, 31]);

    // Stock Proteus 2000 Composer ROM ID 4 default
    let rom_param = p2k.param_by_id("multitimbral.preset_rom_id").unwrap();
    assert_eq!(rom_param.default, ParamDefault::Int(4));

    // Every parameter ID and index matches XL-7 1-for-1 across all 736 parameters
    for (xp, pp) in xl7.parameters.iter().zip(p2k.parameters.iter()) {
        assert_eq!(pp.id, xp.id);
        assert_eq!(pp.index, xp.index);
        assert_eq!(pp.layer_context, xp.layer_context);
        assert_eq!(pp.param_id_wire, xp.param_id_wire);
    }

    // Golden and storage golden tests pass
    let golden = run_golden_tests(&p2k).unwrap();
    assert!(golden.is_ok(), "golden failures: {:?}", golden.failures);
    assert!(golden.total >= 12);
    let storage_golden = run_storage_golden_tests(&p2k).unwrap();
    assert!(
        storage_golden.is_ok(),
        "storage golden failures: {:?}",
        storage_golden.failures
    );
    assert_eq!(storage_golden.total, 1);

    // Stateful decode of Port B Channel 1 (wire channel 16 -> 1-based part 17)
    let mut ctx = RxContext::default();
    let frame_port_b = [
        0xF0, 0x18, 0x0F, 0x00, 0x55, 0x01, 0x04, 0x01, 0x01, 0x10, 0x00, 0x07, 0x01, 0x01, 0x00,
        0xF7,
    ];
    let report = p2k.decode_sysex_frame(&frame_port_b, &mut ctx).unwrap();
    assert_eq!(ctx.active_channel, Some(16));
    assert_eq!(report.values.len(), 2);
    assert_eq!(report.values[1].param_id, "multitimbral.channel_enable");
    assert_eq!(report.values[1].part, 17);
    assert_eq!(report.values[1].value, 1);
}

fn collect_yaml_files(dir: &Path, suffix: &str) -> Vec<PathBuf> {
    let mut files: Vec<PathBuf> = std::fs::read_dir(dir)
        .unwrap_or_else(|e| panic!("read_dir {}: {e}", dir.display()))
        .filter_map(|e| e.ok().map(|e| e.path()))
        .filter(|p| {
            p.file_name()
                .and_then(|n| n.to_str())
                .is_some_and(|n| n.ends_with(suffix))
        })
        .collect();
    files.sort();
    files
}

#[test]
fn validates_all_shipped_profiles_templates_overlays_panels_and_controllers() {
    let repo_root = PathBuf::from(env!("CARGO_MANIFEST_DIR")).join("../..");
    let profiles_dir = repo_root.join("profiles");
    let templates_dir = profiles_dir.join("templates");
    let overlays_dir = profiles_dir.join("overlays");
    let panels_dir = repo_root.join("panels");
    let controllers_dir = repo_root.join("controllers");

    let mut profiles_by_id = BTreeMap::new();
    let mut profile_paths = collect_yaml_files(&profiles_dir, ".synth.yaml");
    profile_paths.extend(collect_yaml_files(&templates_dir, ".synth.yaml"));
    assert!(
        profile_paths.len() >= 14,
        "expected >=14 profiles+templates, got {}",
        profile_paths.len()
    );

    for path in &profile_paths {
        let profile = Profile::load_from_path(path)
            .unwrap_or_else(|e| panic!("profile {} failed to load: {e}", path.display()));
        let g = run_golden_tests(&profile).unwrap();
        assert!(
            g.is_ok(),
            "golden failures in {}: {:?}",
            path.display(),
            g.failures
        );
        let sg = run_storage_golden_tests(&profile).unwrap();
        assert!(
            sg.is_ok(),
            "storage golden failures in {}: {:?}",
            path.display(),
            sg.failures
        );
        if path.parent() == Some(profiles_dir.as_path()) {
            profiles_by_id.insert(profile.meta.id.clone(), profile);
        }
    }

    // Matrix-1000: all 12 live-edit parameters must have unique wire IDs (zero 0x06 collision).
    let m1k = &profiles_by_id["oberheim.matrix_1000"];
    assert_eq!(m1k.parameters.len(), 12);
    let m1k_wires: BTreeSet<Vec<u8>> = m1k
        .parameters
        .iter()
        .filter_map(|p| p.param_id_wire.clone())
        .collect();
    assert_eq!(m1k_wires.len(), 12);

    // Roland JV-1080: 5-block RQ1 request frames and non-zero slot/bank address offsets.
    let jv = &profiles_by_id["roland.jv_1080"];
    let jv_storage = jv.storage.as_ref().unwrap();
    let preset_b = jv_storage.bank_by_id("preset_b").unwrap();
    let rq1_frames = jv_storage.render_request_frames(0x10, preset_b, 5).unwrap();
    assert_eq!(rq1_frames.len(), 5);
    assert_eq!(&rq1_frames[0][5..9], &[0x13, 0x05, 0x00, 0x00]);
    assert_eq!(&rq1_frames[1][5..9], &[0x13, 0x05, 0x10, 0x00]);
    assert_eq!(&rq1_frames[4][5..9], &[0x13, 0x05, 0x16, 0x00]);

    // Overlays
    let overlays = HardwareOverlay::load_dir(&overlays_dir).unwrap();
    assert!(overlays.len() >= 3);
    let overlay_ids: BTreeSet<&str> = overlays.iter().map(|o| o.id.as_str()).collect();
    for expected_ov in [
        "emu.rom.composer",
        "roland.sr_jv80.vintage",
        "oberheim.matrix1000.v120",
    ] {
        assert!(
            overlay_ids.contains(expected_ov),
            "missing starter overlay '{expected_ov}'"
        );
    }

    // Panels + display.title JSON preservation across shipped faceplates
    let panel_paths = collect_yaml_files(&panels_dir, ".panel.yaml");
    assert!(panel_paths.len() >= 4);
    let mut panel_ids = BTreeSet::new();
    let mut display_titles_found = 0usize;
    for path in &panel_paths {
        let panel = PanelSpec::load_from_path(path).unwrap();
        let target_profile = profiles_by_id
            .get(&panel.profile_id)
            .unwrap_or_else(|| panic!("missing profile '{}' for {}", panel.profile_id, path.display()));
        let rep = validate_panel(&panel, Some(target_profile));
        assert!(
            rep.ok,
            "panel {} validation errors: {:?}",
            path.display(),
            rep.errors
        );
        let json = serde_json::to_string(&panel).unwrap();
        if json.contains("\"title\":") {
            display_titles_found += 1;
        }
        panel_ids.insert(panel.id);
    }
    for expected_panel in [
        "official.emu_xl7.hardware",
        "official.emu_proteus2000.hardware",
        "official.korg_ms2000.hardware",
        "official.emu_xl7.twister_companion",
    ] {
        assert!(
            panel_ids.contains(expected_panel),
            "missing flagship/companion panel '{expected_panel}'"
        );
    }
    assert!(display_titles_found >= 4);

    // Controllers & Maps
    let mut controllers_by_id = BTreeMap::new();
    for path in collect_yaml_files(&controllers_dir, ".controller.yaml") {
        let ctrl = ControllerSpec::load_from_path(&path).unwrap();
        let rep = validate_controller(&ctrl);
        assert!(rep.is_ok(), "controller errors in {}: {:?}", path.display(), rep.errors);
        controllers_by_id.insert(ctrl.id.clone(), ctrl);
    }
    for path in collect_yaml_files(&controllers_dir, ".map.yaml") {
        let map = ControllerMapSpec::load_from_path(&path).unwrap();
        let ctrl = &controllers_by_id[&map.controller_id];
        let prof = &profiles_by_id[&map.profile_id];
        let rep = validate_controller_and_map(ctrl, &map, prof);
        assert!(rep.is_ok(), "map errors in {}: {:?}", path.display(), rep.errors);
    }
}
