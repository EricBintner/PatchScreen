use std::collections::BTreeMap;
use std::path::Path;
use std::time::Instant;

use synthmod_core::hooks::{encode_u14_le, format_hex_bytes};
use synthmod_core::profile::{Profile, RxContext};
use synthmod_core::wire::{
    ClaimMode, ClientKind, ErrorCode, RecallPartState, RecallTier, WireMessage,
};
use synthmod_engine::{
    AssembledEvent, BulkDumpJob, CurrentSetupDump, EngineClock, EngineDb, EngineError,
    HwUpdateOutcome, MIDI_ACTIVE_SENSING, MIDI_CLOCK, MIDI_START, MIDI_STOP, ManualClock,
    PresetRecord, PriorityMux, Q2EditItem, Q2Serializer, RecallEngine, RecallRequest,
    SavedConfigRecord, ShadowState, SoftThruMode, SoftThruRouter, SysexAssembler, TxContext,
    TxPriority, build_unlock_footer, chunk_sysex_for_usb_midi, round_usb_midi_chunk, sha256_hex,
    validate_sysex_device_id,
};

fn load_xl7_profile() -> Profile {
    let manifest_dir = Path::new(env!("CARGO_MANIFEST_DIR"));
    let profile_path = manifest_dir.join("../../profiles/emu_xl7.synth.yaml");
    Profile::load_from_path(&profile_path).expect("emu_xl7.synth.yaml must load cleanly")
}

#[test]
fn sysex_assembler_passes_realtime_and_aborts_on_bad_status() {
    let mut asm = SysexAssembler::new();
    let mut events = Vec::new();
    // Chunk 1: start of SysEx with interleaved 0xF8 Clock
    asm.feed_with_realtime(&[0xF0, 0x18, 0xF8, 0x0F, 0x00], |ev| events.push(ev));
    assert!(asm.is_active());
    // Chunk 2: Active Sensing 0xFE mid-frame, then EOX
    asm.feed_with_realtime(&[0x55, 0xFE, 0x01, 0x02, 0x04, 0x08, 0x05, 0x00, 0xF7], |ev| {
        events.push(ev)
    });
    assert!(!asm.is_active());
    assert_eq!(
        events,
        vec![
            AssembledEvent::Realtime(MIDI_CLOCK),
            AssembledEvent::Realtime(MIDI_ACTIVE_SENSING),
            AssembledEvent::Sysex(vec![
                0xF0, 0x18, 0x0F, 0x00, 0x55, 0x01, 0x02, 0x04, 0x08, 0x05, 0x00, 0xF7
            ]),
        ]
    );

    // Unexpected 0x90 (Note On) aborts in-progress SysEx without emitting garbage.
    let mut emitted_sysex = Vec::new();
    asm.feed(&[0xF0, 0x18, 0x0F, 0x90, 0x3C, 0x7F, 0xF7], |m| {
        emitted_sysex.push(m)
    });
    assert!(emitted_sysex.is_empty());
    assert!(!asm.is_active());
    assert_eq!(asm.aborted_count(), 1);

    // Unexpected 0xF6 (Tune Request) also aborts.
    asm.feed(&[0xF0, 0x18, 0xF6, 0xF7], |m| emitted_sysex.push(m));
    assert!(emitted_sysex.is_empty());
    assert_eq!(asm.aborted_count(), 2);

    // 0x7F unicast refusal: allows ONLY Universal Identity Inquiry.
    assert!(validate_sysex_device_id(&[0xF0, 0x7E, 0x7F, 0x06, 0x01, 0xF7]).is_ok());
    assert!(matches!(
        validate_sysex_device_id(&[0xF0, 0x18, 0x0F, 0x7F, 0x55, 0x01, 0x02, 0x04, 0x08, 0x05, 0x00, 0xF7]),
        Err(EngineError::BroadcastIdRefused)
    ));
}

#[test]
fn q2_atomic_context_prefix_k1_to_k4_and_k8_batch() {
    let profile = load_xl7_profile();
    let mut ser = Q2Serializer::new();

    // Full context switch from null -> Ch=0, Preset=-1, Layer=1 (L2 Cutoff=84): K=4, 24 B
    let f4 = ser
        .serialize_single(
            &profile,
            &Q2EditItem {
                device_id: 0,
                part: 1,
                param_index: 12, // layer2.filter.cutoff (wire 02 0C, layer_context 1)
                value: 84,
                preset_context: None,
            },
        )
        .unwrap();
    assert_eq!(f4.pair_count, 4);
    assert_eq!(f4.bytes.len(), 24);
    assert_eq!(
        format_hex_bytes(&f4.bytes),
        "F0 18 0F 00 55 01 08 01 01 00 00 01 07 7F 7F 02 07 01 00 02 0C 54 00 F7"
    );

    // Steady-state same context (L2 Cutoff=90): K=1, 12 B
    let f1 = ser
        .serialize_single(
            &profile,
            &Q2EditItem {
                device_id: 0,
                part: 1,
                param_index: 12,
                value: 90,
                preset_context: None,
            },
        )
        .unwrap();
    assert_eq!(f1.pair_count, 1);
    assert_eq!(f1.bytes.len(), 12);
    assert_eq!(
        format_hex_bytes(&f1.bytes),
        "F0 18 0F 00 55 01 02 02 0C 5A 00 F7"
    );

    // Layer switch only (L1 -> L2, Filter Freq=84): K=2, 16 B exact SPEC.md §2.6 vector
    ser.set_context(
        0,
        TxContext {
            active_channel: Some(0),
            active_preset: Some(-1),
            active_layer: Some(0),
        },
    );
    let f2 = ser
        .serialize_single(
            &profile,
            &Q2EditItem {
                device_id: 0,
                part: 1,
                param_index: 12,
                value: 84,
                preset_context: None,
            },
        )
        .unwrap();
    assert_eq!(f2.pair_count, 2);
    assert_eq!(f2.bytes.len(), 16);
    assert_eq!(
        format_hex_bytes(&f2.bytes),
        "F0 18 0F 00 55 01 04 02 07 01 00 02 0C 54 00 F7"
    );

    // Preset + Layer switch (Ch already 0): K=3, 20 B exact SPEC.md §2.6 vector
    ser.set_context(
        0,
        TxContext {
            active_channel: Some(0),
            active_preset: Some(12),
            active_layer: Some(0),
        },
    );
    let f3 = ser
        .serialize_single(
            &profile,
            &Q2EditItem {
                device_id: 0,
                part: 1,
                param_index: 12,
                value: 84,
                preset_context: None,
            },
        )
        .unwrap();
    assert_eq!(f3.pair_count, 3);
    assert_eq!(f3.bytes.len(), 20);
    assert_eq!(
        format_hex_bytes(&f3.bytes),
        "F0 18 0F 00 55 01 06 01 07 7F 7F 02 07 01 00 02 0C 54 00 F7"
    );

    // Stopped & idle K=8 batching: pack 8 edits on same context into 1 frame (8 + 4*8 = 40 B)
    ser.set_context(
        0,
        TxContext {
            active_channel: Some(0),
            active_preset: Some(-1),
            active_layer: Some(0),
        },
    );
    let batch: Vec<Q2EditItem> = (0..8)
        .map(|i| Q2EditItem {
            device_id: 0,
            part: 1,
            param_index: if i % 2 == 0 { 10 } else { 11 }, // L1 Cutoff / Q
            value: 10 + i as i32,
            preset_context: None,
        })
        .collect();
    let frames = ser.serialize_batch(&profile, &batch, 8).unwrap();
    assert_eq!(frames.len(), 1);
    assert_eq!(frames[0].pair_count, 8);
    assert_eq!(frames[0].bytes.len(), 40);
}

#[test]
fn mux_four_knob_60fps_with_120bpm_clock_and_transport_precedence() {
    let profile = load_xl7_profile();
    let clock = ManualClock::new(0);
    let mut mux = PriorityMux::new(true);

    // Pre-seed context so steady-state knobs emit K=1 (12 B).
    mux.set_tx_context(
        0,
        TxContext {
            active_channel: Some(0),
            active_preset: Some(-1),
            active_layer: Some(0),
        },
    );
    // Start via DAW transport
    mux.set_daw_transport(true, Some(120.0));
    assert!(mux.transport_playing());

    // MIDI Stop 0xFC must NOT override DAW transport_state=true!
    mux.enqueue_q0(MIDI_STOP, clock.now_ms());
    assert!(mux.transport_playing());

    // Enqueue a Q3 dump — must stay paused while transport_playing == true!
    let job_id = mux
        .enqueue_q3_dump(
            BulkDumpJob {
                job_id: 0,
                device_id: 0,
                target_rom_id: 14,
                target_slot: Some(496),
                is_user_slot: true,
                packets: vec![vec![0xF0, 0x18, 0x0F, 0x00, 0x55, 0x10, 0x03, 0xF7]],
                next_packet_idx: 0,
                inter_packet_pause_ms: 0,
                next_send_at_ms: 0,
                canceled: false,
                append_unlock_footer: true,
            },
            150,
            0,
            clock.now_ms(),
        )
        .unwrap();
    assert!(job_id > 0);

    // Simulate 2,000 ms (2 seconds) of 120 BPM MIDI clock (~21 ms) + 4-knob 60 fps (~17 ms) + occasional Q1 notes.
    let mut q0_emitted = 0u64;
    let mut q1_emitted = 0u64;
    let mut q2_bytes_second_sec = 0u64;
    let mut q3_during_play = 0u64;

    for t in 0..=2_000u64 {
        clock.set_ms(t);
        let now = clock.now_ms();
        if t % 21 == 0 {
            mux.enqueue_q0(MIDI_CLOCK, now);
        }
        if t % 17 == 0 {
            // 4 knobs updated simultaneously (coalesced per (dev, part, param_index))
            for idx in [10u16, 11u16, 2u16, 3u16] {
                mux.enqueue_q2(
                    Q2EditItem {
                        device_id: 0,
                        part: 1,
                        param_index: idx,
                        value: ((t / 17) as i32) % 127,
                        preset_context: None,
                    },
                    now,
                )
                .unwrap();
            }
        }
        if t % 250 == 0 {
            mux.enqueue_q1(vec![0x90, 60, 100], now);
            mux.enqueue_q1(vec![0x90, 64, 100], now); // Running status eligible!
        }

        while let Some(out) = mux.poll_tx(&profile, now) {
            match out.priority {
                TxPriority::Q0Realtime => q0_emitted += 1,
                TxPriority::Q1Performance => q1_emitted += 1,
                TxPriority::Q2ParamEdit => {
                    if t >= 1_000 {
                        q2_bytes_second_sec += out.bytes.len() as u64;
                    }
                    assert_eq!(
                        out.q2_pair_count, 1,
                        "playing mode with seeded context must emit steady-state K=1"
                    );
                }
                TxPriority::Q3BulkDump => q3_during_play += 1,
            }
        }
    }

    assert!(q0_emitted >= 95, "no Q0 clock bytes dropped: {q0_emitted}");
    assert_eq!(q1_emitted, 18, "all Q1 notes drained");
    assert_eq!(q3_during_play, 0, "Q3 must remain paused while playing");
    assert!(
        q2_bytes_second_sec <= 625,
        "steady-state Q2 rate must stay <= 625 B/s, got {q2_bytes_second_sec} B/s"
    );
    assert!(
        mux.stats(&profile, clock.now_ms())
            .running_status_bytes_saved
            > 0,
        "Running Status must save bytes on consecutive Note Ons"
    );

    // Stop via DAW transport -> Q2 drains strictly before Q3, then Q3 waits >= 150 ms before unlock footer.
    mux.set_daw_transport(false, Some(120.0));
    let mut t_cur = clock.advance_ms(10);
    let mut q2_after_stop = 0u64;
    let p0 = loop {
        if let Some(out) = mux.poll_tx(&profile, t_cur) {
            if out.priority == TxPriority::Q3BulkDump {
                break out;
            }
            if out.priority == TxPriority::Q2ParamEdit {
                q2_after_stop += 1;
            }
        } else {
            t_cur = clock.advance_ms(5);
        }
    };
    let _ = q2_after_stop;
    assert_eq!(p0.priority, TxPriority::Q3BulkDump);
    // 100 ms later: still paused (empirical 150 ms floor!)
    assert!(mux.poll_tx(&profile, clock.advance_ms(100)).is_none());
    // 55 ms later (total 155 ms): unlock footer emits preserving dev=0, rom_id=14 (0E 00)!
    let p1 = mux
        .poll_tx(&profile, clock.advance_ms(55))
        .expect("Q3 unlock footer should emit");
    assert_eq!(p1.priority, TxPriority::Q3BulkDump);
    assert_eq!(
        format_hex_bytes(&p1.bytes),
        "F0 18 0F 00 55 01 02 0A 01 0E 00 F7"
    );
}

#[test]
fn bare_f8_and_fe_never_flip_playing_or_reset_idle() {
    let profile = load_xl7_profile();
    let mut mux = PriorityMux::new(true);

    // Establish Q1 timestamp at t=0.
    mux.enqueue_q1(vec![0x90, 60, 100], 0);
    let _ = mux.poll_tx(&profile, 0);

    // Flood bare 0xF8 Clock and 0xFE Active Sensing up to t=200 ms.
    for t in (10..=200).step_by(10) {
        mux.enqueue_q0(MIDI_CLOCK, t);
        mux.enqueue_q0(MIDI_ACTIVE_SENSING, t);
        let _ = mux.poll_tx(&profile, t);
    }

    assert!(!mux.transport_playing(), "0xF8/0xFE must never flip playing=true");
    assert_eq!(mux.q1_idle_ms(200), 200, "0xF8/0xFE must never reset Q1 idle timer");
    assert_eq!(
        mux.q2_budget_bps(&profile, 200),
        1_250,
        "Q2 budget should boost to 1,250 B/s when stopped & Q1 idle >100 ms"
    );
    assert!(
        mux.q2_batch_allowed(&profile, 200),
        "Q2 K=8 batching should be allowed when stopped & Q1 idle >150 ms"
    );

    // Real 0xFA Start DOES flip hw_transport_playing=true when no DAW override is set.
    mux.enqueue_q0(MIDI_START, 210);
    assert!(mux.transport_playing());
    assert_eq!(mux.q2_budget_bps(&profile, 210), 625);
    assert!(!mux.q2_batch_allowed(&profile, 210));
}

#[test]
fn q3_cancel_chunk_rounding_and_flash_guard() {
    assert_eq!(round_usb_midi_chunk(254), 252);
    assert_eq!(round_usb_midi_chunk(255), 255);
    assert_eq!(round_usb_midi_chunk(244), 243);
    let chunks = chunk_sysex_for_usb_midi(&vec![0x01; 500], 254);
    assert_eq!(chunks[0].len(), 252);
    assert_eq!(chunks[0].len() % 3, 0);
    assert_eq!(chunks[1].len(), 248);

    // ROM-ID-preserving unlock footer
    let f = build_unlock_footer(0x03, 14).unwrap();
    assert_eq!(format_hex_bytes(&f), "F0 18 0F 03 55 01 02 0A 01 0E 00 F7");
    assert!(matches!(
        build_unlock_footer(0x7F, 0),
        Err(EngineError::BroadcastIdRefused)
    ));

    let profile = load_xl7_profile();
    let mut mux = PriorityMux::new(true);

    // Non-user slot write refused by Flash safety guard!
    let err = mux.enqueue_q3_dump(
        BulkDumpJob {
            job_id: 0,
            device_id: 0,
            target_rom_id: 14,
            target_slot: Some(5),
            is_user_slot: false,
            packets: vec![vec![0xF0, 0x18, 0x0F, 0x00, 0x55, 0x10, 0x03, 0xF7]],
            next_packet_idx: 0,
            inter_packet_pause_ms: 0,
            next_send_at_ms: 0,
            canceled: false,
            append_unlock_footer: false,
        },
        150,
        0,
        0,
    );
    assert!(matches!(err, Err(EngineError::NonUserSlotRefused)));

    // Cancelable mid-dump between packets.
    let job_id = mux
        .enqueue_q3_dump(
            BulkDumpJob {
                job_id: 0,
                device_id: 0,
                target_rom_id: 0,
                target_slot: Some(496),
                is_user_slot: true,
                packets: vec![
                    vec![0xF0, 0x18, 0x0F, 0x00, 0x55, 0x10, 0x03, 0x01, 0xF7],
                    vec![0xF0, 0x18, 0x0F, 0x00, 0x55, 0x10, 0x04, 0x02, 0xF7],
                    vec![0xF0, 0x18, 0x0F, 0x00, 0x55, 0x10, 0x04, 0x03, 0xF7],
                ],
                next_packet_idx: 0,
                inter_packet_pause_ms: 150,
                next_send_at_ms: 0,
                canceled: false,
                append_unlock_footer: false,
            },
            150,
            0,
            0,
        )
        .unwrap();
    assert!(mux.poll_tx(&profile, 0).is_some());
    assert!(mux.cancel_q3_dump(Some(job_id)));
    assert_eq!(mux.q3_packets_remaining(), 0);
    assert!(mux.poll_tx(&profile, 1_000).is_none());
}

#[test]
fn soft_thru_auto_and_emu_sysex_strip() {
    let mut router = SoftThruRouter::new(SoftThruMode::Auto);

    // No DAW active -> Auto echoes notes to Q1 and forwards to Virtual MIDI Out.
    let r1 = router.route_din_message(&[0x90, 60, 100], 100);
    assert_eq!(r1.to_daw_virtual_out, Some(vec![0x90, 60, 100]));
    assert_eq!(r1.to_q1_soft_thru, Some(vec![0x90, 60, 100]));
    assert!(!r1.stripped_emu_sysex);

    // E-MU SysEx MUST be stripped from Virtual MIDI Out and NEVER echoed.
    let emu = vec![0xF0, 0x18, 0x0F, 0x00, 0x55, 0x01, 0x02, 0x04, 0x08, 0x05, 0x00, 0xF7];
    let r2 = router.route_din_message(&emu, 110);
    assert_eq!(r2.to_daw_virtual_out, None);
    assert_eq!(r2.to_q1_soft_thru, None);
    assert!(r2.stripped_emu_sysex);
    assert_eq!(router.emu_sysex_stripped_count, 1);

    // DAW Bridge connected -> Auto suppresses local echo to prevent double notes.
    router.set_daw_bridge_connected(true);
    let r3 = router.route_din_message(&[0x90, 62, 100], 120);
    assert_eq!(r3.to_daw_virtual_out, Some(vec![0x90, 62, 100]));
    assert_eq!(r3.to_q1_soft_thru, None);

    // Mode On always echoes; Mode Off never echoes.
    router.set_mode(SoftThruMode::On);
    assert_eq!(
        router.route_din_message(&[0x90, 64, 100], 130).to_q1_soft_thru,
        Some(vec![0x90, 64, 100])
    );
    router.set_daw_bridge_connected(false);
    router.set_mode(SoftThruMode::Off);
    assert_eq!(
        router.route_din_message(&[0x90, 64, 100], 10_000).to_q1_soft_thru,
        None
    );
}

#[test]
fn shadow_state_echo_suppression_contention_and_0x1c_parser() {
    let profile = load_xl7_profile();
    let mut shadow = ShadowState::new(true);

    // Separate RX context starts null; layer param without context yields warning (never guesses).
    let (outcomes, warnings) = shadow
        .apply_hw_sysex(
            &profile,
            0,
            &[0xF0, 0x18, 0x0F, 0x00, 0x55, 0x01, 0x02, 0x02, 0x0C, 0x54, 0x00, 0xF7],
            100,
        )
        .unwrap();
    assert!(outcomes.is_empty());
    assert!(!warnings.is_empty());

    // Client writes Cutoff=84 -> echoed HW write within 200 ms MUST suppress hw_activity.
    let w = shadow
        .apply_client_write("screen-1", ClientKind::Screen, 1, 12, 84, 1_000)
        .unwrap();
    assert!(w.changed);
    let echo = shadow.apply_hw_param("layer2.filter.cutoff", 1, 12, 84, 1_150);
    assert_eq!(echo, HwUpdateOutcome::EchoSuppressed { part: 1, param_index: 12 });

    // Genuine physical move after echo window emits hw_activity.
    let real_move = shadow.apply_hw_param("layer2.filter.cutoff", 1, 12, 99, 1_300);
    assert!(matches!(
        real_move,
        HwUpdateOutcome::ValueUpdated {
            value: 99,
            emit_hw_activity: true,
            ..
        }
    ));

    // Contention: gesture_begin lock wins over competing screen & suppresses daw_bridge;
    // physical knob updates 0x03 ghost arc instead of fighting the drag.
    shadow.begin_gesture("screen-1", 1, 12, 2_000).unwrap();
    assert_eq!(
        shadow.apply_client_write("screen-2", ClientKind::Screen, 1, 12, 40, 2_100),
        Err(ErrorCode::GestureLocked)
    );
    let daw = shadow
        .apply_client_write("daw-1", ClientKind::DawBridge, 1, 12, 50, 2_100)
        .unwrap();
    assert!(daw.suppressed_by_lock);
    let ghost = shadow.apply_hw_param("layer2.filter.cutoff", 1, 12, 64, 2_150);
    assert!(matches!(ghost, HwUpdateOutcome::GhostUpdated { value: 64, .. }));

    // Ownership conflict when force=false.
    shadow
        .claim_part("daw-1", ClaimMode::Part, Some(1), "proj-a", "Logic Track 1", false)
        .unwrap();
    assert!(
        shadow
            .claim_part("daw-2", ClaimMode::Part, Some(1), "proj-b", "Reason", false)
            .is_err()
    );

    // Build a valid synthetic 0x1C Current Setup Dump with 1 channel (ROM ID 14, Preset 42, Vol 118).
    let mut dump = vec![0xF0, 0x18, 0x0F, 0x00, 0x55, 0x1C];
    for count in [11i32, 17, 16, 0, 3, 1, 9] {
        dump.extend_from_slice(&encode_u14_le(count).unwrap());
    }
    dump.extend_from_slice(b"XL-7 Studio Set "); // 16 ASCII bytes
    for _ in 0..11 {
        dump.extend_from_slice(&encode_u14_le(0).unwrap());
    }
    for i in 0..17 {
        let v = if i == 16 { 20 } else { 0 }; // sysex packet delay = 20 ms
        dump.extend_from_slice(&encode_u14_le(v).unwrap());
    }
    for _ in 0..(16 + 3) {
        dump.extend_from_slice(&encode_u14_le(0).unwrap());
    }
    // Channel 0: preset=42, vol=118, pan=64, mix=0, rsv=0, enable=1, rsv=0, rx_pc=1, rom_id=14
    for v in [42i32, 118, 64, 0, 0, 1, 0, 1, 14] {
        dump.extend_from_slice(&encode_u14_le(v).unwrap());
    }
    dump.push(0xF7);

    let parsed = CurrentSetupDump::parse(&dump).unwrap();
    assert_eq!(parsed.title, "XL-7 Studio Set");
    assert_eq!(parsed.sysex_packet_delay_ms(), Some(20));
    assert_eq!(parsed.channels.len(), 1);
    assert_eq!(parsed.channels[0].preset_id, 42);
    assert_eq!(parsed.channels[0].volume, 118);
    assert_eq!(parsed.channels[0].rom_id, 14);

    shadow.apply_current_setup_dump(&parsed);
    assert_eq!(shadow.part_rom_ids.get(&1), Some(&14));
    assert_eq!(shadow.rx_context(0), RxContext { active_channel: None, active_preset: None, active_layer: None, last_ctx_ts_ms: 100 });
}

#[test]
fn recall_diff_zero_bytes_tier2a_and_tier2b_slot_leases() {
    let profile = load_xl7_profile();
    let db = EngineDb::open_in_memory().unwrap();
    let mut shadow = ShadowState::new(true);
    shadow.part_bank_program.insert(1, (Some(0), Some(0), Some(14)));
    shadow.values.insert((1, 10), 84);

    // Unchanged Tier 1 recall MUST emit 0 B and 0 Flash writes.
    let mut vals = BTreeMap::new();
    vals.insert("10".to_string(), serde_json::json!(84));
    let plan0 = RecallEngine::plan_recall(
        &profile,
        &mut shadow,
        &db,
        &RecallRequest {
            seq: Some(1),
            inst_id: "xl7-main".into(),
            device_id: 0,
            project_key: "proj-1".into(),
            tier: RecallTier::Tier1MultiMacro,
            parts: vec![RecallPartState {
                part: 1,
                bank_cc0: Some(0),
                bank_cc32: Some(0),
                program: Some(14),
                values: vals,
                deep_blob_sha256: None,
            }],
            focused_edit_part: None,
            allow_flash_writes: false,
            pkt_delay_ms: 0,
            dump_blobs: BTreeMap::new(),
        },
        100,
    )
    .unwrap();
    assert_eq!(plan0.bytes_planned, 0);
    assert_eq!(plan0.flash_writes_count, 0);

    // Tier 2A focused deep edit uses PRESET_SELECT=-1 and 0 Flash writes.
    let mut vals2 = BTreeMap::new();
    vals2.insert("10".to_string(), serde_json::json!(120));
    let plan2a = RecallEngine::plan_recall(
        &profile,
        &mut shadow,
        &db,
        &RecallRequest {
            seq: Some(2),
            inst_id: "xl7-main".into(),
            device_id: 0,
            project_key: "proj-1".into(),
            tier: RecallTier::Tier2aEditBuffer,
            parts: vec![RecallPartState {
                part: 1,
                bank_cc0: Some(0),
                bank_cc32: Some(0),
                program: Some(14),
                values: vals2,
                deep_blob_sha256: None,
            }],
            focused_edit_part: Some(1),
            allow_flash_writes: false,
            pkt_delay_ms: 0,
            dump_blobs: BTreeMap::new(),
        },
        200,
    )
    .unwrap();
    assert_eq!(plan2a.flash_writes_count, 0);
    assert_eq!(plan2a.q2_edits.len(), 1);
    assert_eq!(plan2a.q2_edits[0].preset_context, Some(-1));

    // Tier 2B cold miss with allow_flash_writes=false MUST fail with FlashWriteDenied.
    let raw_blob = vec![0xF0, 0x18, 0x0F, 0x00, 0x55, 0x10, 0x03, 0x00, 0x00, 0xF7];
    let sha = sha256_hex(&raw_blob);
    let mut blobs = BTreeMap::new();
    blobs.insert(sha.clone(), raw_blob);

    let req2b = RecallRequest {
        seq: Some(3),
        inst_id: "xl7-main".into(),
        device_id: 0,
        project_key: "proj-1".into(),
        tier: RecallTier::Tier2bScratchSlots,
        parts: vec![RecallPartState {
            part: 1,
            bank_cc0: Some(0),
            bank_cc32: Some(3),
            program: Some(112),
            values: BTreeMap::new(),
            deep_blob_sha256: Some(sha.clone()),
        }],
        focused_edit_part: None,
        allow_flash_writes: false,
        pkt_delay_ms: 0,
        dump_blobs: blobs.clone(),
    };
    assert!(matches!(
        RecallEngine::plan_recall(&profile, &mut shadow, &db, &req2b, 300),
        Err(EngineError::FlashWriteDenied)
    ));

    // With allow_flash_writes=true: writes User 496 (slot 112), appends 0A 01 footer, emits progress.
    let mut req2b_ok = req2b.clone();
    req2b_ok.allow_flash_writes = true;
    let plan2b = RecallEngine::plan_recall(&profile, &mut shadow, &db, &req2b_ok, 300).unwrap();
    assert_eq!(plan2b.flash_writes_count, 1);
    assert_eq!(plan2b.cache_hits, 0);
    assert_eq!(plan2b.q3_jobs.len(), 1);
    assert_eq!(plan2b.q3_jobs[0].target_slot, Some(496));
    assert_eq!(plan2b.q3_jobs[0].inter_packet_pause_ms, 150);
    assert!(matches!(
        plan2b.progress_events.first(),
        Some(WireMessage::RecallProgress {
            cancelable: true,
            ..
        })
    ));

    // Second recall with same SHA-256 (even with allow_flash_writes=false!) is a cache HIT (0 Flash writes).
    let plan2b_hit = RecallEngine::plan_recall(&profile, &mut shadow, &db, &req2b, 400).unwrap();
    assert_eq!(plan2b_hit.flash_writes_count, 0);
    assert_eq!(plan2b_hit.cache_hits, 1);
    assert!(plan2b_hit.q3_jobs.is_empty());
}

#[test]
fn db_six_table_ddl_checks_and_fts5_under_5ms_on_1000_presets() {
    let db = EngineDb::open_in_memory().unwrap();

    // Verify all 6 canonical tables exist.
    let tables: Vec<String> = db
        .conn()
        .prepare("SELECT name FROM sqlite_master WHERE type='table' AND name IN ('presets','presets_fts','instrument_prefs','saved_configs','slot_leases','ui_views') ORDER BY name")
        .unwrap()
        .query_map([], |r| r.get(0))
        .unwrap()
        .collect::<Result<_, _>>()
        .unwrap();
    assert_eq!(
        tables,
        vec![
            "instrument_prefs",
            "presets",
            "presets_fts",
            "saved_configs",
            "slot_leases",
            "ui_views"
        ]
    );

    // CHECK forbids sysex_device_id = 127 (0x7F).
    let bad_dev = db.conn().execute(
        "INSERT INTO instrument_prefs (inst_id, inst_profile_id, display_name, sysex_device_id, updated_at)
         VALUES ('x', 'emu.xl7', 'XL-7', 127, 1)",
        [],
    );
    assert!(bad_dev.is_err(), "sysex_device_id=127 must be rejected by CHECK");

    // CHECK forbids mutable or ownerless daw_recall rows.
    let bad_cfg1 = db.save_config(&SavedConfigRecord {
        config_id: "c1".into(),
        name: "Bad 1".into(),
        kind: "daw_recall".into(),
        owner_project_key: None,
        readonly: true,
        inst_id: "xl7-main".into(),
        part_scope: "all".into(),
        view_id: None,
        state_json: "{}".into(),
        notes: String::new(),
        updated_at: 1,
    });
    assert!(bad_cfg1.is_err());

    let bad_cfg2 = db.save_config(&SavedConfigRecord {
        config_id: "c2".into(),
        name: "Bad 2".into(),
        kind: "daw_recall".into(),
        owner_project_key: Some("proj-1".into()),
        readonly: false,
        inst_id: "xl7-main".into(),
        part_scope: "all".into(),
        view_id: None,
        state_json: "{}".into(),
        notes: String::new(),
        updated_at: 1,
    });
    assert!(bad_cfg2.is_err());

    // Valid readonly daw_recall inserts cleanly, and refuses delete/overwrite.
    db.save_config(&SavedConfigRecord {
        config_id: "c-ok".into(),
        name: "Logic Song".into(),
        kind: "daw_recall".into(),
        owner_project_key: Some("proj-1".into()),
        readonly: true,
        inst_id: "xl7-main".into(),
        part_scope: "all".into(),
        view_id: None,
        state_json: "{}".into(),
        notes: String::new(),
        updated_at: 1,
    })
    .unwrap();
    assert!(matches!(
        db.delete_config("c-ok"),
        Err(EngineError::ReadonlyConfig(_))
    ));

    // Insert 1,000 synthetic presets and verify FTS5 search latency < 5 ms.
    db.conn().execute_batch("BEGIN").unwrap();
    for i in 0..1_000usize {
        let cat = match i % 4 {
            0 => "Bass",
            1 => "Pad",
            2 => "Lead",
            _ => "Arp",
        };
        let blob = i.to_le_bytes().to_vec();
        let name = if i == 776 {
            "Quantum Acid Bass 776".to_string()
        } else {
            format!("Synth Patch {i:04} {cat}")
        };
        db.insert_preset(&PresetRecord {
            preset_id: format!("p-{i:04}"),
            inst_profile_id: "emu.xl7_command_station".into(),
            name,
            category: cat.into(),
            source_bank: "user".into(),
            tags: if i == 776 { "acid resonant warm".into() } else { "studio".into() },
            rom_id: Some(0),
            sha256: sha256_hex(&blob),
            raw_blob: blob,
            is_favorite: i % 10 == 0,
            created_at: i as i64,
            updated_at: i as i64,
        })
        .unwrap();
    }
    db.conn().execute_batch("COMMIT").unwrap();

    let t0 = Instant::now();
    let hits = db
        .search_presets("emu.xl7_command_station", "quantum acid", Some("Bass"), 20)
        .unwrap();
    let elapsed = t0.elapsed();
    assert_eq!(hits.len(), 1);
    assert_eq!(hits[0].preset_id, "p-0776");
    assert!(
        elapsed.as_millis() < 5,
        "FTS5 search took {:?}, expected <5 ms",
        elapsed
    );

    // Update trigger syncs FTS5 index immediately.
    db.conn()
        .execute(
            "UPDATE presets SET name = 'Nebula Acid Bass 776' WHERE preset_id = 'p-0776'",
            [],
        )
        .unwrap();
    assert!(
        db.search_presets("emu.xl7_command_station", "quantum", None, 20)
            .unwrap()
            .is_empty()
    );
    assert_eq!(
        db.search_presets("emu.xl7_command_station", "nebula", Some("Bass"), 20)
            .unwrap()
            .len(),
        1
    );

    // Delete trigger cleans up FTS5 index immediately.
    assert!(db.delete_preset("p-0776").unwrap());
    let after_del = db
        .search_presets("emu.xl7_command_station", "nebula", None, 20)
        .unwrap();
    assert!(after_del.is_empty());
}
