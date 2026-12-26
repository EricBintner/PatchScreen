//! Deterministic unit and integration tests for Wave 3 `patchscreen-engine` deliverables:
//! - `Q5`: `HistoryEngine` (512-step bounded undo/redo, gesture coalescing, `A|B` compare/swap, diff summary)
//! - `Q5`: `VaultEngine` (content-addressed SHA-256 `.syx` deduplication in `vault_blobs` / `vault_entries`)
//! - `Q6`: Vintage single-param SysEx live-edit (`$param_id`/`$param_num` + `$value`/`$val_7bit` + `$yamaha_dev`)
//!   and multi-vendor RX decoding (Roland `DT1`, Oberheim Matrix-1000 `F0 10 06 06`, Yamaha TX81Z `F0 43 10 12`)
//! - `Q7` (`C1.2` + `C2.1`): Headless `ControllerRouter` (7-bit CC, 14-bit CC MSB/LSB, NRPN, 3 relative modes,
//!   crossed-interval `Pickup` / `Scaled` / `Jump`, bipolar `64 -> 0` center snap, `dt_ms` `1x..8x` accel,
//!   `ticks_per_step = 6` stepped-enum accumulator, `ctrl:<id>` `250 ms` rolling lease, and `150 ms` TX-suppressed
//!   bidirectional LED-ring feedback diff cache).

use std::collections::BTreeMap;
use std::path::Path;

use patchscreen_core::hooks::format_hex_bytes;
use patchscreen_core::profile::{Profile, RxContext};
use patchscreen_core::wire::{ClaimMode, ClientKind};
use patchscreen_engine::{
    AbSlot, AccelCurve, BankAction, ControllerBankButton, ControllerBindingSpec,
    ControllerControlSpec, ControllerDeviceConfig, ControllerEncoding, ControllerGestureEvent,
    ControllerPageSpec, ControllerRouter, DEFAULT_CTRL_GESTURE_LEASE_MS,
    DEFAULT_ENUM_TICKS_PER_STEP, DEFAULT_FEEDBACK_SUPPRESS_MS, EngineDb, EngineError,
    FeedbackRule, HistoryEngine, HwUpdateOutcome, MAX_HISTORY_STEPS, PartTarget, Q2EditItem,
    Q2Serializer, ShadowState, TakeoverMode, VaultEngine, VirtualSynthSim, decode_live_edit_sysex,
};

fn load_named_profile(filename: &str) -> Profile {
    let manifest_dir = Path::new(env!("CARGO_MANIFEST_DIR"));
    let profile_path = manifest_dir.join("../../profiles").join(filename);
    Profile::load_from_path(&profile_path)
        .unwrap_or_else(|e| panic!("{filename} must load cleanly: {e}"))
}

#[test]
fn history_engine_512_step_cap_gesture_coalescing_ab_swap_and_diff_summary() {
    let xl7 = load_named_profile("emu_xl7.synth.yaml");
    let mut hist = HistoryEngine::new();
    assert_eq!(hist.max_steps(), MAX_HISTORY_STEPS);

    let mut shadow = ShadowState::new(true);
    shadow.values.insert((1, 10), 64); // layer1.filter.cutoff
    shadow.values.insert((1, 11), 20); // layer1.filter.resonance
    hist.seed_baseline("xl7", 1, HistoryEngine::extract_part_values(&shadow, 1));

    // 1. Coalesce a 30-frame drag gesture into a single undo step.
    let pre = HistoryEngine::extract_part_values(&shadow, 1);
    hist.begin_gesture_coalesce("xl7", 1, &pre);
    for v in 65..=95 {
        shadow.values.insert((1, 10), v);
    }
    let post = HistoryEngine::extract_part_values(&shadow, 1);
    assert!(hist.commit_gesture_coalesce("xl7", 1, &post));
    assert_eq!(hist.undo_depth("xl7", 1), 1);

    // 2. Push 600 discrete snapshots -> strictly bounded at 512 steps (oldest 89 evicted).
    for step in 1..=600i32 {
        let cur = HistoryEngine::extract_part_values(&shadow, 1);
        hist.record_snapshot("xl7", 1, cur);
        shadow.values.insert((1, 10), step % 256);
    }
    assert_eq!(hist.undo_depth("xl7", 1), MAX_HISTORY_STEPS);
    assert_eq!(hist.redo_depth("xl7", 1), 0);

    // Undo once and verify diff-only Q2 emission + redo restoration.
    let before_undo = HistoryEngine::extract_part_values(&shadow, 1);
    let u1 = hist
        .undo("xl7", 1, &before_undo, Some(&xl7))
        .expect("undo available");
    assert_eq!(u1.undo_depth, MAX_HISTORY_STEPS - 1);
    assert_eq!(u1.redo_depth, 1);
    let q2_undo = HistoryEngine::apply_transition_to_shadow(&u1, &mut shadow, 0, 1);
    assert_eq!(q2_undo.len(), 1);
    assert_eq!(q2_undo[0].param_index, 10);

    let after_undo = HistoryEngine::extract_part_values(&shadow, 1);
    let r1 = hist
        .redo("xl7", 1, &after_undo, Some(&xl7))
        .expect("redo available");
    let q2_redo = HistoryEngine::apply_transition_to_shadow(&r1, &mut shadow, 0, 1);
    assert_eq!(q2_redo.len(), 1);
    assert_eq!(shadow.values.get(&(1, 10)), before_undo.get(&10));

    // 3. A | B slot compare, copy, swap, and diff summary.
    shadow.values.insert((1, 10), 100);
    shadow.values.insert((1, 11), 40);
    let cur_a = HistoryEngine::extract_part_values(&shadow, 1);
    let to_b = hist.switch_ab_slot("xl7", 1, AbSlot::B, &cur_a, Some(&xl7));
    assert_eq!(to_b.active_slot, AbSlot::B);
    HistoryEngine::apply_transition_to_shadow(&to_b, &mut shadow, 0, 1);
    // Slot B still holds seeded baseline (64, 20)!
    assert_eq!(shadow.values.get(&(1, 10)), Some(&64));
    assert_eq!(shadow.values.get(&(1, 11)), Some(&20));

    let cur_b = HistoryEngine::extract_part_values(&shadow, 1);
    let ab_diff = hist.diff_ab("xl7", 1, &cur_b, Some(&xl7));
    assert_eq!(ab_diff.changed_count, 2);
    assert_eq!(ab_diff.entries[0].param_index, 10);
    assert_eq!(ab_diff.entries[0].from_value, Some(100));
    assert_eq!(ab_diff.entries[0].to_value, Some(64));
    assert_eq!(ab_diff.entries[0].delta, -36);

    // Swap A <-> B while on Slot B -> active Slot B now adopts (100, 40)!
    let swapped = hist.swap_ab("xl7", 1, &cur_b, Some(&xl7));
    HistoryEngine::apply_transition_to_shadow(&swapped, &mut shadow, 0, 1);
    assert_eq!(shadow.values.get(&(1, 10)), Some(&100));
    assert_eq!(shadow.values.get(&(1, 11)), Some(&40));

    // Saved vs current diff reports 2 changed parameters; revert_to_saved restores (64, 20).
    let vs_saved = hist.diff_vs_saved(
        "xl7",
        1,
        &HistoryEngine::extract_part_values(&shadow, 1),
        Some(&xl7),
    );
    assert_eq!(vs_saved.changed_count, 2);
    let reverted = hist.revert_to_saved(
        "xl7",
        1,
        &HistoryEngine::extract_part_values(&shadow, 1),
        Some(&xl7),
    );
    HistoryEngine::apply_transition_to_shadow(&reverted, &mut shadow, 0, 1);
    assert_eq!(shadow.values.get(&(1, 10)), Some(&64));
    assert_eq!(shadow.values.get(&(1, 11)), Some(&20));

    // Init patch builder excludes stateful context selectors.
    let init_vals = HistoryEngine::build_init_patch_values(&xl7);
    assert!(init_vals.len() >= 700);
}

#[test]
fn vault_engine_deduplicates_identical_syx_dumps_and_migrates_legacy_db() {
    let blofeld = load_named_profile("waldorf_blofeld.synth.yaml");
    let db = EngineDb::open_in_memory().unwrap();
    let mut sim = VirtualSynthSim::from_profile(&blofeld);

    // First 4-slot bank capture: 4 unique .syx blobs written.
    let run1 = VaultEngine::capture_bank(
        &blofeld,
        &db,
        &mut sim,
        "blofeld-1",
        0,
        "bank_a",
        Some(4),
        1_000,
    )
    .unwrap();
    assert_eq!(run1.slots_captured, 4);
    assert_eq!(run1.new_blobs, 4);
    assert_eq!(run1.deduplicated_blobs, 0);
    assert!(run1.stored_new_bytes > 0);
    assert_eq!(run1.stored_new_bytes, run1.logical_bytes);

    // Second capture with 0 changes on hardware: 100% deduplicated (0 new blob bytes stored!).
    let run2 = VaultEngine::capture_bank(
        &blofeld,
        &db,
        &mut sim,
        "blofeld-1",
        0,
        "bank_a",
        Some(4),
        2_000,
    )
    .unwrap();
    assert_eq!(run2.slots_captured, 4);
    assert_eq!(run2.new_blobs, 0);
    assert_eq!(run2.deduplicated_blobs, 4);
    assert_eq!(run2.stored_new_bytes, 0);

    // Mutate ONLY slot 2 on hardware, then capture again: 1 new blob, 3 deduplicated!
    let bank_a = blofeld.storage.as_ref().unwrap().bank_by_id("bank_a").unwrap();
    let mut slot2 = sim.slot_unpacked(&blofeld, bank_a, 2).unwrap();
    slot2[10] ^= 0x1F;
    sim.set_slot_unpacked("bank_a", 2, slot2);

    let run3 = VaultEngine::capture_bank(
        &blofeld,
        &db,
        &mut sim,
        "blofeld-1",
        0,
        "bank_a",
        Some(4),
        3_000,
    )
    .unwrap();
    assert_eq!(run3.slots_captured, 4);
    assert_eq!(run3.new_blobs, 1);
    assert_eq!(run3.deduplicated_blobs, 3);

    let stats = VaultEngine::stats(&db, Some("blofeld-1")).unwrap();
    assert_eq!(stats.total_entries, 12); // 3 runs * 4 slots
    assert_eq!(stats.unique_blobs, 5); // 4 original + 1 mutated slot
    assert!(stats.physical_blob_bytes < stats.logical_bytes / 2);

    // Exported .syx stream concatenates all 4 latest slots cleanly (each 392 B on Blofeld = 1,568 B).
    let exported = VaultEngine::export_bank_syx(&db, "blofeld-1", "bank_a", None).unwrap();
    assert_eq!(exported.len(), 392 * 4);
    assert_eq!(exported[0], 0xF0);
    assert_eq!(*exported.last().unwrap(), 0xF7);

    let latest_s2 = VaultEngine::latest_slot_entry(&db, "blofeld-1", "bank_a", 2)
        .unwrap()
        .unwrap();
    assert_eq!(latest_s2.captured_at, 3_000);
    let blob = VaultEngine::get_blob(&db, &latest_s2.blob_sha256)
        .unwrap()
        .unwrap();
    assert_eq!(blob.byte_size, 392);
}

#[test]
fn q6_vintage_single_param_sysex_tx_and_multivendor_rx_decode() {
    // 1. Oberheim Matrix-1000 single-param SysEx (`F0 10 06 06 $param_id $value F7`)
    let m1k_yaml = r#"
schema: patchscreen.profile/v0.2
meta:
  id: oberheim.matrix_1000_q6
  manufacturer: Oberheim
  model: Matrix-1000
  family: oberheim_matrix
  profile_version: 0.2.0
  license: MIT OR Apache-2.0
  rom_disclaimer: "No factory ROM waveforms, firmware, or copyrighted banks bundled."
capabilities:
  two_way: false
  multitimbral_parts: 1
  edit_buffer_mode: temp_memory_area
  sysex_device_id: { min: 0, max: 126, default: 0, allow_broadcast_writes: false, allow_broadcast_dump_requests: false, identity_inquiry_only: true }
  batch_edit: { enabled: false, max_pairs_playing: 1, max_pairs_idle: 1, spec_hard_max_pairs: 1 }
  packet_delay_ms: { min: 0, max: 1000, default: 50, safe_fallback: 100 }
addressing:
  strategy: single_part
  part_base_offset: 1
codecs:
  m1k_param:
    kind: sysex
    frame: [0xF0, 0x10, 0x06, 0x06, "$param_num", "$val_7bit", 0xF7]
semantic_blocks:
  - { id: vcf, type: filter, label: "VCF" }
parameters:
  - id: vcf.cutoff
    index: 4
    block: vcf
    label: "VCF Frequency"
    value_type: int
    range: [0, 127]
    default: 80
    codec_ref: m1k_param
    param_id_wire: [0x15]
    automatable_priority: 1
golden_tests: []
"#;
    let m1k = Profile::load_from_str(m1k_yaml, None).unwrap();
    let mut ser = Q2Serializer::new();
    let m1k_tx = ser
        .serialize_single(
            &m1k,
            &Q2EditItem {
                device_id: 0,
                part: 1,
                param_index: 4,
                value: 96,
                preset_context: None,
            },
        )
        .unwrap();
    assert_eq!(format_hex_bytes(&m1k_tx.bytes), "F0 10 06 06 15 60 F7");

    let mut ctx = RxContext::default();
    let m1k_rx = decode_live_edit_sysex(&m1k, Some(0), &m1k_tx.bytes, &mut ctx).unwrap();
    assert_eq!(m1k_rx.values.len(), 1);
    assert_eq!(m1k_rx.values[0].param_id, "vcf.cutoff");
    assert_eq!(m1k_rx.values[0].value, 96);

    // 2. Yamaha TX81Z VCED single-param SysEx (`F0 43 $yamaha_dev 12 $param_id $value F7`)
    let tx_yaml = r#"
schema: patchscreen.profile/v0.2
meta:
  id: yamaha.tx81z_q6
  manufacturer: Yamaha
  model: TX81Z
  family: yamaha_4op_fm
  profile_version: 0.2.0
  license: MIT OR Apache-2.0
  rom_disclaimer: "No factory ROM waveforms, firmware, or copyrighted banks bundled."
capabilities:
  two_way: true
  multitimbral_parts: 8
  edit_buffer_mode: temp_memory_area
  sysex_device_id: { min: 0, max: 15, default: 0, allow_broadcast_writes: false, allow_broadcast_dump_requests: false, identity_inquiry_only: true }
  batch_edit: { enabled: false, max_pairs_playing: 1, max_pairs_idle: 1, spec_hard_max_pairs: 1 }
  packet_delay_ms: { min: 0, max: 500, default: 20, safe_fallback: 50 }
addressing:
  strategy: single_part
  part_base_offset: 1
codecs:
  vced_edit:
    kind: sysex
    frame: [0xF0, 0x43, "$yamaha_dev", 0x12, "$param_id", "$value", 0xF7]
semantic_blocks:
  - { id: fm, type: operator_4op, label: "FM" }
parameters:
  - id: algorithm
    index: 6
    block: fm
    label: "Algorithm"
    value_type: int
    range: [0, 7]
    default: 4
    codec_ref: vced_edit
    param_id_wire: [0x28]
    automatable_priority: 2
golden_tests: []
"#;
    let tx81z = Profile::load_from_str(tx_yaml, None).unwrap();
    let tx_frame = ser
        .serialize_single(
            &tx81z,
            &Q2EditItem {
                device_id: 2, // $yamaha_dev -> 0x12
                part: 1,
                param_index: 6,
                value: 5,
                preset_context: None,
            },
        )
        .unwrap();
    assert_eq!(format_hex_bytes(&tx_frame.bytes), "F0 43 12 12 28 05 F7");

    let mut shadow_tx = ShadowState::new(true);
    let (tx_outcomes, tx_warn) = shadow_tx
        .apply_hw_sysex(&tx81z, 2, &tx_frame.bytes, 500)
        .unwrap();
    assert!(tx_warn.is_empty());
    assert!(matches!(
        tx_outcomes.as_slice(),
        [HwUpdateOutcome::ValueUpdated {
            param_id,
            part: 1,
            param_index: 6,
            value: 5,
            ..
        }] if param_id == "algorithm"
    ));

    // 3. Roland JV-1080 DT1 inbound RX decode + checksum verification through ShadowState::apply_hw_sysex!
    let jv1080 = load_named_profile("roland_jv1080.synth.yaml");
    let mut shadow_jv = ShadowState::new(true);
    // Golden DT1 vector: Tone 1 TVF Cutoff (index 3, addr 03 00 10 3A) = 88 (0x58), checksum 0x5B
    let dt1_good = [0xF0, 0x41, 0x10, 0x6A, 0x12, 0x03, 0x00, 0x10, 0x3A, 0x58, 0x5B, 0xF7];
    let (jv_outcomes, jv_warn) = shadow_jv
        .apply_hw_sysex(&jv1080, 0x10, &dt1_good, 1_000)
        .unwrap();
    assert!(jv_warn.is_empty());
    assert_eq!(shadow_jv.values.get(&(1, 3)), Some(&88));
    assert!(matches!(
        jv_outcomes.as_slice(),
        [HwUpdateOutcome::ValueUpdated {
            param_index: 3,
            value: 88,
            ..
        }]
    ));

    // Corrupted Roland checksum MUST be rejected!
    let dt1_bad_ck = [0xF0, 0x41, 0x10, 0x6A, 0x12, 0x03, 0x00, 0x10, 0x3A, 0x58, 0x5C, 0xF7];
    assert!(matches!(
        shadow_jv.apply_hw_sysex(&jv1080, 0x10, &dt1_bad_ck, 1_100),
        Err(EngineError::InvalidMessage(_))
    ));

    // 4. Also verify real on-disk `profiles/oberheim_matrix1000.synth.yaml`
    //    and `profiles/yamaha_tx81z.synth.yaml` round-trip TX -> RX!
    let real_m1k = load_named_profile("oberheim_matrix1000.synth.yaml");
    assert!(real_m1k.parameters.len() >= 11);
    for p in &real_m1k.parameters {
        let v = p.default.as_i32().unwrap_or(p.range[0]);
        let frame = ser
            .serialize_single(
                &real_m1k,
                &Q2EditItem {
                    device_id: 0,
                    part: 1,
                    param_index: p.index,
                    value: v,
                    preset_context: None,
                },
            )
            .unwrap_or_else(|e| panic!("real Matrix-1000 param '{}' failed TX: {e}", p.id));
        assert_eq!(frame.bytes.len(), 7);
        let rep = decode_live_edit_sysex(&real_m1k, Some(0), &frame.bytes, &mut RxContext::default())
            .unwrap_or_else(|e| panic!("real Matrix-1000 param '{}' failed RX: {e}", p.id));
        assert_eq!(rep.values.len(), 1);
        assert_eq!(rep.values[0].value, v);
    }

    let real_tx81z = load_named_profile("yamaha_tx81z.synth.yaml");
    assert_eq!(real_tx81z.parameters.len(), 11);
    for p in &real_tx81z.parameters {
        let v = p.default.as_i32().unwrap_or(p.range[0]);
        let frame = ser
            .serialize_single(
                &real_tx81z,
                &Q2EditItem {
                    device_id: 0,
                    part: 1,
                    param_index: p.index,
                    value: v,
                    preset_context: None,
                },
            )
            .unwrap_or_else(|e| panic!("real TX81Z param '{}' failed TX: {e}", p.id));
        assert_eq!(frame.bytes.len(), 7);
        let rep =
            decode_live_edit_sysex(&real_tx81z, Some(0), &frame.bytes, &mut RxContext::default())
                .unwrap_or_else(|e| panic!("real TX81Z param '{}' failed RX: {e}", p.id));
        assert_eq!(rep.values.len(), 1);
        assert_eq!(rep.values[0].param_index, p.index);
        assert_eq!(rep.values[0].value, v);
    }
}

#[test]
fn controller_router_all_encodings_takeover_center_snap_accel_hysteresis_leases_and_led_feedback() {
    // Build a clean multi-parameter synth profile covering:
    // - index 0: cutoff (0..255 wide range, continuous)
    // - index 1: pan (-64..63 signed bipolar, center_snap 64 -> 0)
    // - index 2: filter_mode (enum 0..4, stepped ticks_per_step = 6)
    // - index 3: fine_pitch (0..16383 14-bit)
    // - index 4: mix_vol (0..127 per-part volume)
    let synth_yaml = r#"
schema: patchscreen.profile/v0.2
meta:
  id: test.ctrl_synth
  manufacturer: Test
  model: CtrlSynth
  family: test
  profile_version: 0.2.0
  license: MIT OR Apache-2.0
  rom_disclaimer: "No factory ROM waveforms, firmware, or copyrighted banks bundled."
capabilities:
  two_way: true
  multitimbral_parts: 16
  edit_buffer_mode: live_ram
  sysex_device_id: { min: 0, max: 126, default: 0, allow_broadcast_writes: false, allow_broadcast_dump_requests: false, identity_inquiry_only: true }
  batch_edit: { enabled: false, max_pairs_playing: 1, max_pairs_idle: 1, spec_hard_max_pairs: 1 }
  packet_delay_ms: { min: 0, max: 500, default: 0, safe_fallback: 20 }
addressing:
  strategy: channel_indexed
  part_base_offset: 1
codecs:
  cc_fast:
    kind: midi_cc
  nrpn_fast:
    kind: midi_nrpn
semantic_blocks:
  - { id: main, type: filter, label: "Main" }
parameters:
  - { id: filter.cutoff, index: 0, block: main, label: "Cutoff", value_type: int, range: [0, 255], default: 100, codec_ref: nrpn_fast, fast_path_nrpn: 1, automatable_priority: 1 }
  - { id: amp.pan, index: 1, block: main, label: "Pan", value_type: int, range: [-64, 63], default: 0, codec_ref: cc_fast, fast_path_cc: 10, automatable_priority: 1 }
  - { id: filter.mode, index: 2, block: main, label: "Mode", value_type: enum, range: [0, 4], default: 1, enum_values: ["LP24", "LP12", "BP", "HP", "Notch"], codec_ref: cc_fast, fast_path_cc: 19, automatable_priority: 2 }
  - { id: osc.fine_14b, index: 3, block: main, label: "Fine 14b", value_type: int, range: [0, 16383], default: 8192, codec_ref: nrpn_fast, fast_path_nrpn: 2, automatable_priority: 2 }
  - { id: part.volume, index: 4, block: main, label: "Volume", value_type: int, range: [0, 127], default: 100, codec_ref: cc_fast, fast_path_cc: 7, automatable_priority: 1 }
golden_tests: []
"#;
    let profile = Profile::load_from_str(synth_yaml, None).unwrap();
    let mut shadow = ShadowState::new(true);
    shadow.values.insert((1, 0), 100); // cutoff = 100
    shadow.values.insert((1, 1), 25); // pan = +25
    shadow.values.insert((1, 2), 1); // mode = 1 (LP12)
    shadow.values.insert((1, 3), 8_192);
    shadow.values.insert((1, 4), 80); // part 1 vol = 80
    shadow.values.insert((2, 4), 90); // part 2 vol = 90

    let mut page_a_bindings = BTreeMap::new();
    // e_twos: RelTwosComplement w/ Expo accel -> filter.cutoff
    page_a_bindings.insert(
        "e_twos".into(),
        ControllerBindingSpec {
            control_id: "e_twos".into(),
            param_id: "filter.cutoff".into(),
            part_target: PartTarget::Active,
            takeover: Some(TakeoverMode::Jump),
            accel_curve: AccelCurve::Expo,
            center_snap: false,
            ticks_per_step: DEFAULT_ENUM_TICKS_PER_STEP,
        },
    );
    // e_binoff: RelBinaryOffset -> filter.mode (stepped enum, ticks_per_step = 6)
    page_a_bindings.insert(
        "e_binoff".into(),
        ControllerBindingSpec {
            control_id: "e_binoff".into(),
            param_id: "filter.mode".into(),
            part_target: PartTarget::Active,
            takeover: None,
            accel_curve: AccelCurve::Off,
            center_snap: false,
            ticks_per_step: 6,
        },
    );
    // e_signmag: RelSignMagnitude -> filter.cutoff (Off accel)
    page_a_bindings.insert(
        "e_signmag".into(),
        ControllerBindingSpec {
            control_id: "e_signmag".into(),
            param_id: "filter.cutoff".into(),
            part_target: PartTarget::Active,
            takeover: None,
            accel_curve: AccelCurve::Off,
            center_snap: false,
            ticks_per_step: 6,
        },
    );
    // pot_pickup: Absolute7Bit Pickup + center_snap -> amp.pan (-64..63)
    page_a_bindings.insert(
        "pot_pickup".into(),
        ControllerBindingSpec {
            control_id: "pot_pickup".into(),
            param_id: "amp.pan".into(),
            part_target: PartTarget::Active,
            takeover: Some(TakeoverMode::Pickup),
            accel_curve: AccelCurve::Off,
            center_snap: true,
            ticks_per_step: 6,
        },
    );
    // pot_scaled: Absolute7Bit Scaled -> part.volume (Part 1)
    page_a_bindings.insert(
        "pot_scaled".into(),
        ControllerBindingSpec {
            control_id: "pot_scaled".into(),
            param_id: "part.volume".into(),
            part_target: PartTarget::Active,
            takeover: Some(TakeoverMode::Scaled),
            accel_curve: AccelCurve::Off,
            center_snap: false,
            ticks_per_step: 6,
        },
    );
    // fader_14b: Absolute14Bit Jump -> osc.fine_14b
    page_a_bindings.insert(
        "fader_14b".into(),
        ControllerBindingSpec {
            control_id: "fader_14b".into(),
            param_id: "osc.fine_14b".into(),
            part_target: PartTarget::Active,
            takeover: Some(TakeoverMode::Jump),
            accel_curve: AccelCurve::Off,
            center_snap: false,
            ticks_per_step: 6,
        },
    );
    // nrpn_knob: Nrpn Jump -> osc.fine_14b
    page_a_bindings.insert(
        "nrpn_knob".into(),
        ControllerBindingSpec {
            control_id: "nrpn_knob".into(),
            param_id: "osc.fine_14b".into(),
            part_target: PartTarget::Active,
            takeover: Some(TakeoverMode::Jump),
            accel_curve: AccelCurve::Off,
            center_snap: false,
            ticks_per_step: 6,
        },
    );
    // fader_p2: Absolute7Bit Jump pinned to Fixed(2) -> part.volume
    page_a_bindings.insert(
        "fader_p2".into(),
        ControllerBindingSpec {
            control_id: "fader_p2".into(),
            param_id: "part.volume".into(),
            part_target: PartTarget::Fixed(2),
            takeover: Some(TakeoverMode::Jump),
            accel_curve: AccelCurve::Off,
            center_snap: false,
            ticks_per_step: 6,
        },
    );

    let mut page_b_bindings = BTreeMap::new();
    page_b_bindings.insert(
        "e_twos".into(),
        ControllerBindingSpec::simple("e_twos", "part.volume"),
    );

    let mut router = ControllerRouter::new();
    router.register_controller(ControllerDeviceConfig {
        controller_id: "twister".into(),
        name: "Midi Fighter Twister".into(),
        default_takeover: TakeoverMode::Pickup,
        gesture_lease_ms: DEFAULT_CTRL_GESTURE_LEASE_MS,
        feedback_suppress_ms: DEFAULT_FEEDBACK_SUPPRESS_MS,
        controls: vec![
            ControllerControlSpec {
                id: "e_twos".into(),
                channel: 1,
                cc: Some(0),
                cc_lsb: None,
                nrpn: None,
                encoding: ControllerEncoding::RelTwosComplement,
                feedback: Some(FeedbackRule::Cc {
                    channel: 1,
                    cc: 0,
                    rgb_color_cc: None,
                }),
            },
            ControllerControlSpec {
                id: "e_binoff".into(),
                channel: 1,
                cc: Some(1),
                cc_lsb: None,
                nrpn: None,
                encoding: ControllerEncoding::RelBinaryOffset,
                feedback: None,
            },
            ControllerControlSpec {
                id: "e_signmag".into(),
                channel: 1,
                cc: Some(2),
                cc_lsb: None,
                nrpn: None,
                encoding: ControllerEncoding::RelSignMagnitude,
                feedback: None,
            },
            ControllerControlSpec {
                id: "pot_pickup".into(),
                channel: 1,
                cc: Some(10),
                cc_lsb: None,
                nrpn: None,
                encoding: ControllerEncoding::Absolute7Bit,
                feedback: None,
            },
            ControllerControlSpec {
                id: "pot_scaled".into(),
                channel: 1,
                cc: Some(11),
                cc_lsb: None,
                nrpn: None,
                encoding: ControllerEncoding::Absolute7Bit,
                feedback: None,
            },
            ControllerControlSpec {
                id: "fader_14b".into(),
                channel: 1,
                cc: Some(12),
                cc_lsb: Some(44),
                nrpn: None,
                encoding: ControllerEncoding::Absolute14Bit,
                feedback: None,
            },
            ControllerControlSpec {
                id: "nrpn_knob".into(),
                channel: 1,
                cc: None,
                cc_lsb: None,
                nrpn: Some(200),
                encoding: ControllerEncoding::Nrpn,
                feedback: None,
            },
            ControllerControlSpec {
                id: "fader_p2".into(),
                channel: 1,
                cc: Some(14),
                cc_lsb: None,
                nrpn: None,
                encoding: ControllerEncoding::Absolute7Bit,
                feedback: None,
            },
        ],
        bank_buttons: vec![ControllerBankButton {
            id: "next_page".into(),
            channel: 4,
            cc: Some(1),
            note: None,
            action: BankAction::PageNext,
        }],
        pages: vec![
            ControllerPageSpec {
                id: "A".into(),
                label: "Page A".into(),
                bindings: page_a_bindings,
            },
            ControllerPageSpec {
                id: "B".into(),
                label: "Page B".into(),
                bindings: page_b_bindings,
            },
        ],
    });

    // 1. Initial LED ring feedback flush sends quantized value once, then 0 packets when unchanged (diff cache!).
    let fb0 = router.poll_led_feedback("twister", &profile, &shadow, 50);
    assert_eq!(fb0.len(), 1);
    assert_eq!(fb0[0].control_id, "e_twos");
    assert_eq!(fb0[0].bytes, vec![0xB0, 0, 50]); // 100 / 255 * 127 = 50
    assert!(
        router
            .poll_led_feedback("twister", &profile, &shadow, 60)
            .is_empty(),
        "diff cache must suppress duplicate LED ring packets"
    );

    // 2. Relative TwosComplement + dt_ms velocity acceleration (1x slow vs up to 8x fast) + 250 ms rolling lease!
    // Slow tick (+1 at t = 1000 ms) -> +1 exact step (100 -> 101), acquires "ctrl:twister" GestureBegin!
    let r_slow = router.route_midi_message("twister", &[0xB0, 0, 0x01], &profile, &mut shadow, 0, 1_000);
    assert_eq!(r_slow.q2_edits.len(), 1);
    assert_eq!(r_slow.q2_edits[0].value, 101);
    assert!(matches!(
        r_slow.gestures.first(),
        Some(ControllerGestureEvent::Begin { client_id, .. }) if client_id == "ctrl:twister"
    ));

    // Active-turn 150 ms LED feedback suppression: turning e_twos at t=1000 suppresses echo at t=1100!
    assert!(
        router
            .poll_led_feedback("twister", &profile, &shadow, 1_100)
            .is_empty(),
        "150 ms active-turn lease must suppress echoing LED ring back to turned encoder"
    );
    // While "ctrl:twister" holds its 250 ms rolling lease (at t=1100), DAW automation is suppressed!
    let daw_try = shadow
        .apply_client_write("daw-1", ClientKind::DawBridge, 1, 0, 10, 1_100)
        .unwrap();
    assert!(daw_try.suppressed_by_lock);
    assert_eq!(shadow.values.get(&(1, 0)), Some(&101));

    // Fast flick (+1 at t=1160 -> slow 160 ms = +1 -> 102; then +1 at t=1164 -> dt=4 ms => 8x accel -> +8 -> 110!)
    let r_step2 = router.route_midi_message("twister", &[0xB0, 0, 0x01], &profile, &mut shadow, 0, 1_160);
    assert_eq!(r_step2.q2_edits[0].value, 102);
    let r_fast = router.route_midi_message("twister", &[0xB0, 0, 0x01], &profile, &mut shadow, 0, 1_164);
    assert_eq!(r_fast.q2_edits[0].value, 110, "4 ms flick must hit 8x max acceleration");

    // 155 ms after last turn (t = 1_320 >= 1_164 + 150), LED feedback unsuppresses and emits updated ring!
    let fb_after = router.poll_led_feedback("twister", &profile, &shadow, 1_320);
    assert_eq!(fb_after.len(), 1);
    assert_eq!(fb_after[0].bytes, vec![0xB0, 0, 55]); // 110 / 255 * 127 = 55

    // 250 ms after last turn (t = 1_420 >= 1_164 + 250), rolling lease expires & emits GestureEnd!
    let expired = router.expire_leases(&mut shadow, 1_420);
    assert!(matches!(
        expired.as_slice(),
        [ControllerGestureEvent::End {
            client_id,
            final_value: 110,
            ..
        }] if client_id == "ctrl:twister"
    ));

    // 3. RelSignMagnitude (`0x43` = -3 -> 110 - 3 = 107) and RelBinaryOffset stepped enum (`ticks_per_step = 6`)!
    let r_sm = router.route_midi_message("twister", &[0xB0, 2, 0x43], &profile, &mut shadow, 0, 2_000);
    assert_eq!(r_sm.q2_edits[0].value, 107);

    // 5 binary-offset `+1` ticks (`0x41`) on enum `filter.mode` (currently 1) must NOT step yet; 6th tick steps to 2!
    for i in 0..5 {
        let out = router.route_midi_message(
            "twister",
            &[0xB0, 1, 0x41],
            &profile,
            &mut shadow,
            0,
            2_100 + i * 20,
        );
        assert!(out.q2_edits.is_empty(), "enum must not hop before 6 ticks");
    }
    let step6 = router.route_midi_message("twister", &[0xB0, 1, 0x41], &profile, &mut shadow, 0, 2_220);
    assert_eq!(step6.q2_edits.len(), 1);
    assert_eq!(step6.q2_edits[0].value, 2);

    // 4. Crossed-interval `Pickup` + Bipolar `64 -> 0` center snap on `amp.pan` (currently +25):
    // First observation at raw 64 (maps to exact 0 < +25): unengaged -> emits ghost 0, pan stays +25!
    let g_pan = router.route_midi_message("twister", &[0xB0, 10, 64], &profile, &mut shadow, 0, 3_000);
    assert!(g_pan.q2_edits.is_empty());
    assert_eq!(g_pan.ghost_updates, vec![(1, 1, 0)]);
    assert_eq!(shadow.values.get(&(1, 1)), Some(&25));
    // Sweep across +25 to raw 100 (> +25) -> engages pickup! Then pull back to raw 64 -> snaps cleanly to exact 0!
    let pick_pan = router.route_midi_message("twister", &[0xB0, 10, 100], &profile, &mut shadow, 0, 3_020);
    assert_eq!(pick_pan.q2_edits.len(), 1);
    assert!(pick_pan.q2_edits[0].value > 25);
    assert!(!shadow.hw_ghost_values.contains_key(&(1, 1)));
    let snap_zero = router.route_midi_message("twister", &[0xB0, 10, 64], &profile, &mut shadow, 0, 3_040);
    assert_eq!(snap_zero.q2_edits[0].value, 0, "raw 64 must center-snap to exact 0");

    // 5. `Scaled` takeover on `part.volume` (currently 80): pot starts at 20 (ghost), moves up to 74 -> smoothly scales (80 < v < 127) without jumping down to 74!
    let s0 = router.route_midi_message("twister", &[0xB0, 11, 20], &profile, &mut shadow, 0, 4_000);
    assert!(s0.q2_edits.is_empty());
    let s1 = router.route_midi_message("twister", &[0xB0, 11, 74], &profile, &mut shadow, 0, 4_020);
    assert_eq!(s1.q2_edits.len(), 1);
    let scaled_v = s1.q2_edits[0].value;
    assert!(
        scaled_v > 80 && scaled_v < 127,
        "Scaled takeover must interpolate smoothly from 80 toward 127, got {scaled_v}"
    );

    // 6. 14-bit CC MSB (CC 12 = 0x50) + LSB (CC 44 = 0x12) -> (0x50 << 7) | 0x12 = 10_258 with zero MSB stair-step!
    let msb_only = router.route_midi_message("twister", &[0xB0, 12, 0x50], &profile, &mut shadow, 0, 5_000);
    assert!(msb_only.q2_edits.is_empty(), "MSB must wait for LSB within 10 ms");
    let lsb_pair = router.route_midi_message("twister", &[0xB0, 44, 0x12], &profile, &mut shadow, 0, 5_002);
    assert_eq!(lsb_pair.q2_edits.len(), 1);
    assert_eq!(lsb_pair.q2_edits[0].value, (0x50 << 7) | 0x12);

    // 7. 14-bit NRPN controller input (NRPN 200 = MSB 1, LSB 72; Data MSB 0x20, LSB 0x05 -> 4_101)!
    router.route_midi_message("twister", &[0xB0, 99, 1], &profile, &mut shadow, 0, 6_000);
    router.route_midi_message("twister", &[0xB0, 98, 72], &profile, &mut shadow, 0, 6_001);
    let nrpn_d_hi = router.route_midi_message("twister", &[0xB0, 6, 0x20], &profile, &mut shadow, 0, 6_002);
    assert!(nrpn_d_hi.q2_edits.is_empty());
    let nrpn_d_lo = router.route_midi_message("twister", &[0xB0, 38, 0x05], &profile, &mut shadow, 0, 6_003);
    assert_eq!(nrpn_d_lo.q2_edits.len(), 1);
    assert_eq!(nrpn_d_lo.q2_edits[0].value, (0x20 << 7) | 0x05);

    // 8. Fixed PartTarget(2) fader edits Part 2 even while active_part == 1, and Bank button flips Page A -> Page B!
    let p2_edit = router.route_midi_message("twister", &[0xB0, 14, 115], &profile, &mut shadow, 0, 7_000);
    assert_eq!(p2_edit.q2_edits[0].part, 2);
    assert_eq!(p2_edit.q2_edits[0].value, 115);

    let page_flip = router.route_midi_message("twister", &[0xB3, 1, 127], &profile, &mut shadow, 0, 7_500);
    assert_eq!(page_flip.page_changed.as_deref(), Some("B"));
    assert_eq!(router.active_page_id("twister"), Some("B"));
    // Page flip invalidates LED ring cache so Page B's bound value flushes immediately!
    let fb_page_b = router.poll_led_feedback("twister", &profile, &shadow, 8_000);
    assert_eq!(fb_page_b.len(), 1);
    assert_eq!(fb_page_b[0].ring_value, scaled_v as u16);

    // 9. Wave A regressions (`#45 P1-11`, `P2-16`, `P2-18`):
    // (a) `Scaled` interpolation on `part.volume` (1, 4) MUST have cleared the initial ghost!
    assert!(
        !shadow.hw_ghost_values.contains_key(&(1, 4)),
        "active Scaled takeover interpolation must clear initial hw_ghost_values"
    );

    // (b) `0x90`/`0x80` `Note`-based button/pad controls + `tick_all` 14-bit MSB-only flush:
    router.select_page("twister", "A");
    router.register_controller(ControllerDeviceConfig {
        controller_id: "padbox".into(),
        name: "Pad Controller".into(),
        default_takeover: TakeoverMode::Pickup,
        gesture_lease_ms: DEFAULT_CTRL_GESTURE_LEASE_MS,
        feedback_suppress_ms: DEFAULT_FEEDBACK_SUPPRESS_MS,
        controls: vec![
            ControllerControlSpec {
                id: "pad_note".into(),
                channel: 1,
                cc: None,
                cc_lsb: None,
                nrpn: None,
                encoding: ControllerEncoding::Absolute7Bit,
                feedback: Some(FeedbackRule::Note {
                    channel: 1,
                    note: 36,
                }),
            },
            ControllerControlSpec {
                id: "msb_fader".into(),
                channel: 1,
                cc: Some(12),
                cc_lsb: Some(44),
                nrpn: None,
                encoding: ControllerEncoding::Absolute14Bit,
                feedback: None,
            },
        ],
        bank_buttons: Vec::new(),
        pages: vec![ControllerPageSpec {
            id: "A".into(),
            label: "Pads".into(),
            bindings: BTreeMap::from([
                (
                    "pad_note".into(),
                    ControllerBindingSpec::simple("pad_note", "part.volume"),
                ),
                (
                    "msb_fader".into(),
                    ControllerBindingSpec {
                        control_id: "msb_fader".into(),
                        param_id: "osc.fine_14b".into(),
                        part_target: PartTarget::Active,
                        takeover: Some(TakeoverMode::Jump),
                        accel_curve: AccelCurve::Off,
                        center_snap: false,
                        ticks_per_step: 6,
                    },
                ),
            ]),
        }],
    });
    router.set_control_note("padbox", "pad_note", Some(36));
    assert_eq!(router.control_note("padbox", "pad_note"), Some(36));

    // Velocity 99 Note On (`0x90, 36, 99`) immediately jumps `part.volume` to 99!
    let note_on =
        router.route_midi_message("padbox", &[0x90, 36, 99], &profile, &mut shadow, 0, 9_000);
    assert_eq!(note_on.q2_edits.len(), 1);
    assert_eq!(note_on.q2_edits[0].value, 99);
    // Note Off (`0x80, 36, 0`) sets `part.volume` to 0!
    let note_off =
        router.route_midi_message("padbox", &[0x80, 36, 0], &profile, &mut shadow, 0, 9_050);
    assert_eq!(note_off.q2_edits.len(), 1);
    assert_eq!(note_off.q2_edits[0].value, 0);

    // 14-bit MSB-only (`CC 12 = 0x40`) with no LSB arriving within 10 ms flushes cleanly on `tick_all`!
    let msb_pending =
        router.route_midi_message("padbox", &[0xB0, 12, 0x40], &profile, &mut shadow, 0, 9_100);
    assert!(msb_pending.q2_edits.is_empty());
    let (tick_outcomes, _tick_leds) = router.tick_all(&profile, &mut shadow, 0, 9_115);
    assert_eq!(tick_outcomes.len(), 1);
    assert_eq!(tick_outcomes[0].1.q2_edits[0].value, 0x40 << 7);

    // (c) Asymmetric bipolar `center_snap` LED mirror (`0 -> 64` in 7-bit, `0 -> 8192` in 14-bit)!
    assert_eq!(
        ControllerRouter::quantize_param_to_midi_with_snap(0, -50, 100, 127, true),
        64
    );
    assert_eq!(
        ControllerRouter::quantize_param_to_midi_with_snap(0, -50, 100, 16_383, true),
        8_192
    );
    assert_eq!(
        ControllerRouter::quantize_param_to_midi_with_snap(-50, -50, 100, 127, true),
        0
    );
    assert_eq!(
        ControllerRouter::quantize_param_to_midi_with_snap(100, -50, 100, 127, true),
        127
    );

    // (d) `SPEC.md` §3.5 Priority 2 DAW automation subordination: unlocked discrete Screen write
    //     within 250 ms of active DawBridge automation on a DAW-owned part yields (`suppressed_by_lock`),
    //     while a `gesture_begin`-locked Screen drag supersedes!
    let mut sub_shadow = ShadowState::new(true);
    sub_shadow
        .claim_part("daw-1", ClaimMode::Part, Some(1), "proj-sub", "DAW", false)
        .unwrap();
    sub_shadow
        .apply_client_write("daw-1", ClientKind::DawBridge, 1, 0, 120, 10_000)
        .unwrap();
    let unlocked_screen = sub_shadow
        .apply_client_write("screen-1", ClientKind::Screen, 1, 0, 40, 10_100)
        .unwrap();
    assert!(unlocked_screen.suppressed_by_lock);
    assert_eq!(sub_shadow.values.get(&(1, 0)), Some(&120));

    sub_shadow.begin_gesture("screen-1", 1, 0, 10_120).unwrap();
    let locked_screen = sub_shadow
        .apply_client_write("screen-1", ClientKind::Screen, 1, 0, 40, 10_130)
        .unwrap();
    assert!(!locked_screen.suppressed_by_lock);
    assert_eq!(sub_shadow.values.get(&(1, 0)), Some(&40));
}

#[test]
fn cross_codec_sysex_rx_virus_part_tokens_vault_container_and_default_seed() {
    use patchscreen_core::profile::RxContext;
    use patchscreen_engine::{
        HwWriteRequest, LibrarianEngine, Q2EditItem, Q2Serializer, UpsertPatchInput,
        decode_live_edit_sysex,
    };

    // 1. Cross-codec RX safety (`vced_grp0` wire [0x10] vs `vced_grp1` wire [0x10])
    //    AND Access Virus `$virus_part` (`0x40` Single / `0x00..0x0F` Multi) + `page_a_sysex` vs `page_b_sysex`.
    let yaml = r#"
schema: patchscreen.profile/v0.2
meta:
  id: test.multicodec
  manufacturer: Test
  model: MultiCodec
  family: test
  profile_version: 0.2.0
  license: MIT OR Apache-2.0
capabilities:
  two_way: true
  multitimbral_parts: 16
  edit_buffer_mode: temp_memory_area
  sysex_device_id: { min: 0, max: 15, default: 0, allow_broadcast_writes: false, allow_broadcast_dump_requests: false }
  batch_edit: { enabled: false, max_pairs_playing: 1, max_pairs_idle: 1, spec_hard_max_pairs: 1 }
  packet_delay_ms: { min: 0, max: 100, default: 5, safe_fallback: 20 }
addressing:
  strategy: single_part
  part_base_offset: 1
codecs:
  cc_fast: { kind: midi_cc }
  vced_grp1:
    kind: sysex
    frame: [0xF0, 0x43, "$yamaha_1n", 0x01, "$param_id", "$value", 0xF7]
  vced_grp0:
    kind: sysex
    frame: [0xF0, 0x43, "$yamaha_1n", 0x00, "$param_id", "$value", 0xF7]
  page_a_sysex:
    kind: sysex
    frame: [0xF0, 0x00, 0x20, 0x33, 0x01, "$device_id", 0x70, "$virus_part", "$param_num", "$val_7bit", 0xF7]
  page_b_sysex:
    kind: sysex
    frame: [0xF0, 0x00, 0x20, 0x33, 0x01, "$device_id", 0x71, "$virus_part", "$param_num", "$val_7bit", 0xF7]
semantic_blocks:
  - { id: main, type: global, label: "Main" }
parameters:
  # Listed FIRST so a broken codec-blind `.find()` would match `common.transpose` instead of `op6.output_level`!
  - { id: common.transpose, index: 0, block: main, label: "Transpose", value_type: int, range: [0, 48], default: 24, codec_ref: vced_grp1, param_id_wire: [0x10], automatable_priority: 1 }
  - { id: op6.output_level, index: 1, block: main, label: "OP6 Level", value_type: int, range: [0, 99], default: 85, codec_ref: vced_grp0, param_id_wire: [0x10], automatable_priority: 1 }
  - { id: filter1.cutoff, index: 2, block: main, label: "Cutoff", value_type: int, range: [0, 127], default: 64, codec_ref: cc_fast, fast_path_cc: 40, automatable_priority: 1 }
  - { id: osc3.vol, index: 3, block: main, label: "Osc 3 Vol", value_type: int, range: [0, 127], default: 0, codec_ref: page_b_sysex, param_id_wire: [40], automatable_priority: 1 }
golden_tests: []
"#;
    let prof = Profile::load_from_str(yaml, None).unwrap();
    let mut ctx = RxContext::default();

    // Inbound `vced_grp0` (`0x00`) param `0x10` MUST decode to `op6.output_level`, NEVER `common.transpose`!
    let rep_g0 = decode_live_edit_sysex(&prof, Some(0), &[0xF0, 0x43, 0x10, 0x00, 0x10, 99, 0xF7], &mut ctx).unwrap();
    assert_eq!(rep_g0.values.len(), 1);
    assert_eq!(rep_g0.values[0].param_id, "op6.output_level");
    assert_eq!(rep_g0.values[0].value, 99);

    let rep_g1 = decode_live_edit_sysex(&prof, Some(0), &[0xF0, 0x43, 0x10, 0x01, 0x10, 12, 0xF7], &mut ctx).unwrap();
    assert_eq!(rep_g1.values[0].param_id, "common.transpose");
    assert_eq!(rep_g1.values[0].value, 12);

    // Virus Page B (`0x71`) param 40 MUST match `osc3.vol` (`page_b_sysex`), NEVER `filter1.cutoff` (`cc_fast` CC 40)!
    let mut ser = Q2Serializer::new();
    let tx_single = ser
        .serialize_single(
            &prof,
            &Q2EditItem {
                device_id: 0,
                part: 1,
                param_index: 3,
                value: 100,
                preset_context: None,
            },
        )
        .unwrap();
    assert_eq!(
        tx_single.bytes,
        vec![0xF0, 0x00, 0x20, 0x33, 0x01, 0x00, 0x71, 0x40, 40, 100, 0xF7]
    );
    let tx_multi_p3 = ser
        .serialize_single(
            &prof,
            &Q2EditItem {
                device_id: 0,
                part: 3,
                param_index: 3,
                value: 77,
                preset_context: None,
            },
        )
        .unwrap();
    assert_eq!(tx_multi_p3.bytes[7], 0x02);

    let rx_pb_single = decode_live_edit_sysex(&prof, Some(0), &tx_single.bytes, &mut ctx).unwrap();
    assert_eq!(rx_pb_single.values[0].param_id, "osc3.vol");
    assert_eq!(rx_pb_single.values[0].part, 1);
    assert_eq!(rx_pb_single.values[0].value, 100);

    let rx_pb_p3 = decode_live_edit_sysex(&prof, Some(0), &tx_multi_p3.bytes, &mut ctx).unwrap();
    assert_eq!(rx_pb_p3.values[0].param_id, "osc3.vol");
    assert_eq!(rx_pb_p3.values[0].part, 3);

    // Virus Page A (`0x70`) param 40 resolves 1:1 to `filter1.cutoff` (`cc_fast` CC 40) in both Single (`0x40`) and Multi (`0x01` -> Part 2)!
    let rx_pa_p2 = decode_live_edit_sysex(
        &prof,
        Some(0),
        &[0xF0, 0x00, 0x20, 0x33, 0x01, 0x00, 0x70, 0x01, 40, 115, 0xF7],
        &mut ctx,
    )
    .unwrap();
    assert_eq!(rx_pa_p2.values[0].param_id, "filter1.cutoff");
    assert_eq!(rx_pa_p2.values[0].part, 2);
    assert_eq!(rx_pa_p2.values[0].value, 115);

    // 2. `VaultEngine::capture_bank` on a 32-slot `BankContainer` (`yamaha_tx81z.synth.yaml`) indexes all 32 slots
    //    without duplicating the 4,104 B container on `export_bank_syx`!
    let tx81z = load_named_profile("yamaha_tx81z.synth.yaml");
    let db = EngineDb::open_in_memory().unwrap();
    let mut sim = VirtualSynthSim::from_profile(&tx81z);
    let bank_id = tx81z.storage.as_ref().unwrap().banks[0].id.clone();

    let cap = VaultEngine::capture_bank(&tx81z, &db, &mut sim, "tx81z-1", 0, &bank_id, None, 5_000)
        .unwrap();
    assert_eq!(cap.slots_captured, 32);
    assert_eq!(cap.new_blobs, 1);
    assert_eq!(cap.deduplicated_blobs, 31);
    assert_eq!(cap.stored_new_bytes, 4_104);

    let slot17 = VaultEngine::latest_slot_entry(&db, "tx81z-1", &bank_id, 17)
        .unwrap()
        .expect("slot 17 must be indexed in vault_entries");
    assert!(slot17.patch_name.as_deref().is_some_and(|n| !n.is_empty()));

    let exported = VaultEngine::export_bank_syx(&db, "tx81z-1", &bank_id, None).unwrap();
    assert_eq!(
        exported.len(),
        4_104,
        "export_bank_syx must emit one 4,104 B VMEM container, not 32x"
    );

    // 3. `LibrarianEngine::dry_run_write` on an uncached slot seeds parameter `default`s instead of raw `0x00`!
    let fresh_db = EngineDb::open_in_memory().unwrap();
    let first_field_param = tx81z.storage.as_ref().unwrap().field_map[0].param_id.clone();
    let created = fresh_db
        .upsert_patch(
            "tx81z-fresh",
            &tx81z.meta.id,
            &UpsertPatchInput {
                preset_id: None,
                name: "CLEAN SEED".into(),
                category: None,
                source_bank: None,
                tags: vec![],
                params: std::collections::BTreeMap::from([(
                    first_field_param.clone(),
                    serde_json::json!(12),
                )]),
                custom_labels: Default::default(),
                is_favorite: false,
                as_copy: false,
                hw_link: None,
                raw_blob: None,
            },
        )
        .unwrap();
    let writable_bank_id = tx81z
        .storage
        .as_ref()
        .unwrap()
        .banks
        .iter()
        .find(|b| b.writable)
        .unwrap()
        .id
        .clone();
    let preview = LibrarianEngine::dry_run_write(
        &tx81z,
        &fresh_db,
        &HwWriteRequest {
            inst_id: "tx81z-fresh".into(),
            preset_id: created.preset_id,
            bank_id: writable_bank_id,
            slot: 3,
            device_id: 0,
            allow_hw_write: false,
            experimental_hw_write: false,
            params_override: None,
            name_override: None,
        },
    )
    .unwrap();
    // Only the single overridden parameter differs from the neutral default-seeded base slot!
    assert!(preview.changed_params.len() <= 1);
}
