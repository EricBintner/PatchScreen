use std::collections::BTreeMap;
use std::path::Path;
use std::time::Instant;

use patchscreen_core::hooks::{encode_u14_le, format_hex_bytes};
use patchscreen_core::profile::{Profile, RxContext};
use patchscreen_core::wire::{
    ClaimMode, ClientKind, ErrorCode, RecallPartState, RecallTier, WireMessage,
};
use patchscreen_engine::{
    AssembledEvent, BulkDumpJob, CurrentSetupDump, EngineClock, EngineDb, EngineError,
    HwUpdateOutcome, MIDI_ACTIVE_SENSING, MIDI_CLOCK, MIDI_START, MIDI_STOP, ManualClock,
    PresetRecord, PriorityMux, Q2EditItem, Q2Serializer, RecallEngine, RecallRequest,
    RunningStatusEncoder, SavedConfigRecord, ShadowState, SoftThruMode, SoftThruRouter,
    SysexAssembler, TxContext, TxPriority, build_channel_unlock_footer, build_unlock_footer,
    chunk_sysex_for_usb_midi, is_emu_sysex, is_sysex_frame, round_usb_midi_chunk, sha256_hex,
    split_sysex_frames, validate_sysex_device_id,
};

fn load_named_profile(filename: &str) -> Profile {
    let manifest_dir = Path::new(env!("CARGO_MANIFEST_DIR"));
    let profile_path = manifest_dir.join("../../profiles").join(filename);
    Profile::load_from_path(&profile_path)
        .unwrap_or_else(|e| panic!("{filename} must load cleanly: {e}"))
}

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
            value: 10 + i,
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

    // With allow_flash_writes=true: writes User 496 (slot 112), appends 0A 01 footer + trailing Bank/PC
    // on the Q3 BulkDumpJob (NEVER emitting Bank/PC ahead of Q3 in q1_messages!).
    let mut req2b_ok = req2b.clone();
    req2b_ok.allow_flash_writes = true;
    let plan2b = RecallEngine::plan_recall(&profile, &mut shadow, &db, &req2b_ok, 300).unwrap();
    assert_eq!(plan2b.flash_writes_count, 1);
    assert_eq!(plan2b.cache_hits, 0);
    assert!(
        plan2b.q1_messages.is_empty(),
        "cold Tier 2B recall must NOT emit Bank/PC into q1_messages ahead of Q3 upload"
    );
    assert_eq!(plan2b.q3_jobs.len(), 1);
    assert_eq!(plan2b.q3_jobs[0].target_slot, Some(496));
    assert_eq!(plan2b.q3_jobs[0].inter_packet_pause_ms, 150);
    assert_eq!(plan2b.q3_jobs[0].packets.len(), 5);
    assert_eq!(
        format_hex_bytes(&plan2b.q3_jobs[0].packets[1]),
        "F0 18 0F 00 55 01 04 01 01 00 00 0A 01 00 00 F7"
    );
    assert_eq!(plan2b.q3_jobs[0].packets[2], vec![0xB0, 0, 0]);
    assert_eq!(plan2b.q3_jobs[0].packets[3], vec![0xB0, 32, 3]);
    assert_eq!(plan2b.q3_jobs[0].packets[4], vec![0xC0, 112]);
    assert!(matches!(
        plan2b.progress_events.first(),
        Some(WireMessage::RecallProgress {
            cancelable: true,
            ..
        })
    ));

    // Second recall with same SHA-256 (even with allow_flash_writes=false!) is a cache HIT (0 Flash writes)
    // and emits Bank/PC immediately in q1_messages.
    let plan2b_hit = RecallEngine::plan_recall(&profile, &mut shadow, &db, &req2b, 400).unwrap();
    assert_eq!(plan2b_hit.flash_writes_count, 0);
    assert_eq!(plan2b_hit.cache_hits, 1);
    assert!(plan2b_hit.q3_jobs.is_empty());
    assert_eq!(
        plan2b_hit.q1_messages,
        vec![vec![0xB0, 0, 0], vec![0xB0, 32, 3], vec![0xC0, 112]]
    );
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

#[test]
fn mux_q2_enforces_packet_delay_ms_floor_for_vintage_uart_safety() {
    let profile = load_xl7_profile();
    let clock = ManualClock::new(0);
    let mut mux = PriorityMux::new(true);
    assert_eq!(mux.q2_packet_delay_ms(), 0);

    // Seed context so steady-state K=1 emits a 12-byte SysEx frame (wire_ms = 3.84 ms).
    mux.set_tx_context(
        0,
        TxContext {
            active_channel: Some(0),
            active_preset: Some(-1),
            active_layer: Some(0),
        },
    );
    // Keep playing=true so K=8 batching is disabled and each Q2 edit emits individually (12 B).
    // At 625 B/s playing budget, byte-rate GCRA alone would be 19.2 ms, whereas wire_ms + 50 ms = 53.84 ms!
    mux.set_daw_transport(true, Some(120.0));
    mux.set_q2_packet_delay_ms(50);
    assert_eq!(mux.q2_packet_delay_ms(), 50);

    mux.enqueue_q2(
        Q2EditItem {
            device_id: 0,
            part: 1,
            param_index: 10, // layer1.filter.cutoff
            value: 60,
            preset_context: None,
        },
        clock.now_ms(),
    )
    .unwrap();
    mux.enqueue_q2(
        Q2EditItem {
            device_id: 0,
            part: 1,
            param_index: 11, // layer1.filter.resonance
            value: 40,
            preset_context: None,
        },
        clock.now_ms(),
    )
    .unwrap();

    // First Q2 packet emits immediately at t = 0 ms (12 B -> next allowed at 53.84 ms).
    let p1 = mux
        .poll_tx(&profile, clock.now_ms())
        .expect("first Q2 packet must emit at t=0");
    assert_eq!(p1.priority, TxPriority::Q2ParamEdit);
    assert_eq!(p1.bytes.len(), 12);

    // At t = 20 ms (past 19.2 ms GCRA!) and t = 53 ms (just shy of 53.84 ms), Q2 MUST stay gated!
    clock.set_ms(20);
    assert!(mux.poll_tx(&profile, clock.now_ms()).is_none());
    clock.set_ms(53);
    assert!(mux.poll_tx(&profile, clock.now_ms()).is_none());

    // Q0 and Q1 still preempt immediately while Q2 is waiting on its UART guard delay.
    mux.enqueue_q0(MIDI_CLOCK, clock.now_ms());
    mux.enqueue_q1(vec![0x90, 60, 100], clock.now_ms());
    assert_eq!(
        mux.poll_tx(&profile, clock.now_ms()).unwrap().priority,
        TxPriority::Q0Realtime
    );
    assert_eq!(
        mux.poll_tx(&profile, clock.now_ms()).unwrap().priority,
        TxPriority::Q1Performance
    );
    assert!(mux.poll_tx(&profile, clock.now_ms()).is_none());

    // At t = 54 ms (>= 53.84 ms), the second Q2 packet drains cleanly.
    clock.set_ms(54);
    let p2 = mux
        .poll_tx(&profile, clock.now_ms())
        .expect("second Q2 packet must emit at t=54 ms");
    assert_eq!(p2.priority, TxPriority::Q2ParamEdit);
    assert_eq!(p2.bytes.len(), 12);
}

#[test]
fn soft_thru_strips_all_vendor_sysex_frames() {
    let vendor_frames: Vec<(&str, Vec<u8>)> = vec![
        ("Roland", vec![0xF0, 0x41, 0x10, 0x6A, 0x12, 0x03, 0x00, 0x10, 0x3A, 0x58, 0x5B, 0xF7]),
        ("Yamaha", vec![0xF0, 0x43, 0x10, 0x12, 0x00, 0x01, 0xF7]),
        ("Oberheim", vec![0xF0, 0x10, 0x06, 0x06, 0x1A, 0x40, 0xF7]),
        ("Korg", vec![0xF0, 0x42, 0x30, 0x58, 0x40, 0xF7]),
        ("Universal Non-RT", vec![0xF0, 0x7E, 0x00, 0x06, 0x02, 0xF7]),
        ("Universal RT", vec![0xF0, 0x7F, 0x7F, 0x04, 0x01, 0x7F, 0x7F, 0xF7]),
        ("E-MU", vec![0xF0, 0x18, 0x0F, 0x00, 0x55, 0x01, 0x02, 0x04, 0x08, 0x05, 0x00, 0xF7]),
    ];

    let mut router = SoftThruRouter::new(SoftThruMode::Auto);
    for (i, (vendor, frame)) in vendor_frames.iter().enumerate() {
        assert!(is_sysex_frame(frame), "{vendor} frame must be recognized as SysEx");
        assert_eq!(is_emu_sysex(frame), *vendor == "E-MU");

        let routed = router.route_din_message(frame, 100 + i as u64);
        assert_eq!(
            routed.to_daw_virtual_out, None,
            "{vendor} SysEx must never leak to DAW Virtual Out"
        );
        assert_eq!(
            routed.to_q1_soft_thru, None,
            "{vendor} SysEx must never echo via soft_thru"
        );
        assert!(routed.stripped_sysex());
        assert!(routed.stripped_emu_sysex);
    }
    assert_eq!(router.sysex_stripped_count(), vendor_frames.len() as u64);

    // Non-SysEx messages are not classified as SysEx and still route to DAW Virtual Out.
    assert!(!is_sysex_frame(&[]));
    assert!(!is_sysex_frame(&[0x90, 60, 100]));
    assert!(!is_sysex_frame(&[0xF8]));
    let note = router.route_din_message(&[0x90, 60, 100], 500);
    assert_eq!(note.to_daw_virtual_out, Some(vec![0x90, 60, 100]));
    assert_eq!(note.to_q1_soft_thru, Some(vec![0x90, 60, 100]));
    assert!(!note.stripped_sysex());
}

#[test]
fn shadow_state_crossed_interval_physical_knob_pickup() {
    let mut shadow = ShadowState::new(true);
    shadow
        .claim_part("daw-1", ClaimMode::Part, Some(1), "proj-pickup", "Logic Track 1", false)
        .unwrap();

    // 1. Non-crossing movement below target=64 stays ghosted without jumping target.
    shadow
        .apply_client_write("daw-1", ClientKind::DawBridge, 1, 12, 64, 100)
        .unwrap();
    for (t, v) in [(400u64, 20), (420, 48), (440, 35), (460, 60)] {
        let out = shadow.apply_hw_param("layer2.filter.cutoff", 1, 12, v, t);
        assert!(
            matches!(out, HwUpdateOutcome::GhostUpdated { value, .. } if value == v),
            "expected GhostUpdated({v}), got {out:?}"
        );
        assert_eq!(shadow.values.get(&(1, 12)), Some(&64));
        assert_eq!(shadow.hw_ghost_values.get(&(1, 12)), Some(&v));
    }

    // 2. Upward crossing fast sweep (60 -> 78 across target 64, skipping exact 64) achieves pickup!
    let up = shadow.apply_hw_param("layer2.filter.cutoff", 1, 12, 78, 480);
    assert!(matches!(
        up,
        HwUpdateOutcome::ValueUpdated {
            value: 78,
            emit_hw_activity: true,
            ..
        }
    ));
    assert_eq!(shadow.values.get(&(1, 12)), Some(&78));
    assert!(!shadow.hw_ghost_values.contains_key(&(1, 12)));

    // Smooth continued pot motion post-pickup keeps tracking 1:1 while DAW owns part.
    let cont = shadow.apply_hw_param("layer2.filter.cutoff", 1, 12, 85, 500);
    assert!(matches!(cont, HwUpdateOutcome::ValueUpdated { value: 85, .. }));
    assert_eq!(shadow.values.get(&(1, 12)), Some(&85));

    // 3. DAW writes new target=50 -> pot starts above at 90, moves down without crossing (70),
    //    then sweeps downward across 50 to 42 (skipping exact 50) -> achieves pickup!
    shadow
        .apply_client_write("daw-1", ClientKind::DawBridge, 1, 12, 50, 1_000)
        .unwrap();
    let g1 = shadow.apply_hw_param("layer2.filter.cutoff", 1, 12, 90, 1_300);
    assert!(matches!(g1, HwUpdateOutcome::GhostUpdated { value: 90, .. }));
    let g2 = shadow.apply_hw_param("layer2.filter.cutoff", 1, 12, 70, 1_320);
    assert!(matches!(g2, HwUpdateOutcome::GhostUpdated { value: 70, .. }));
    let down = shadow.apply_hw_param("layer2.filter.cutoff", 1, 12, 42, 1_340);
    assert!(matches!(
        down,
        HwUpdateOutcome::ValueUpdated {
            value: 42,
            emit_hw_activity: true,
            ..
        }
    ));
    assert_eq!(shadow.values.get(&(1, 12)), Some(&42));
    assert!(!shadow.hw_ghost_values.contains_key(&(1, 12)));

    // 4. Exact target match on very first physical observation also picks up immediately.
    shadow
        .apply_client_write("daw-1", ClientKind::DawBridge, 1, 12, 100, 2_000)
        .unwrap();
    let exact = shadow.apply_hw_param("layer2.filter.cutoff", 1, 12, 100, 2_300);
    assert!(matches!(exact, HwUpdateOutcome::ValueUpdated { value: 100, .. }));
    assert!(!shadow.hw_ghost_values.contains_key(&(1, 12)));
}

#[test]
fn tier2b_mixed_parts_selects_scratch_slot_strictly_after_q3_upload() {
    let profile = load_xl7_profile();
    let db = EngineDb::open_in_memory().unwrap();
    let mut shadow = ShadowState::new(true);

    let raw_blob = vec![0xF0, 0x18, 0x0F, 0x00, 0x55, 0x10, 0x03, 0x01, 0x02, 0xF7];
    let sha = sha256_hex(&raw_blob);
    let mut blobs = BTreeMap::new();
    blobs.insert(sha.clone(), raw_blob.clone());

    // Part 1: cold Tier 2B scratch-slot upload; Part 2: Tier 1 macro-only part (no Q3 upload).
    let plan = RecallEngine::plan_recall(
        &profile,
        &mut shadow,
        &db,
        &RecallRequest {
            seq: Some(10),
            inst_id: "xl7-main".into(),
            device_id: 0,
            project_key: "proj-seq".into(),
            tier: RecallTier::Tier2bScratchSlots,
            parts: vec![
                RecallPartState {
                    part: 1,
                    bank_cc0: Some(0),
                    bank_cc32: Some(3),
                    program: Some(112),
                    values: BTreeMap::new(),
                    deep_blob_sha256: Some(sha),
                },
                RecallPartState {
                    part: 2,
                    bank_cc0: Some(0),
                    bank_cc32: Some(1),
                    program: Some(25),
                    values: BTreeMap::new(),
                    deep_blob_sha256: None,
                },
            ],
            focused_edit_part: None,
            allow_flash_writes: true,
            pkt_delay_ms: 0,
            dump_blobs: blobs,
        },
        0,
    )
    .unwrap();

    // Only Part 2 (ch 1 -> 0xB1/0xC1) appears in immediate q1_messages!
    assert_eq!(
        plan.q1_messages,
        vec![vec![0xB1, 0, 0], vec![0xB1, 32, 1], vec![0xC1, 25]]
    );
    assert_eq!(plan.q3_jobs.len(), 1);

    // Drain through PriorityMux and verify exact wire ordering:
    // Part 2 immediate Q1 -> Part 1 Q3 SysEx dump -> Part 1 0A 01 unlock footer -> Part 1 Bank/PC!
    let mut mux = PriorityMux::new(false);
    for m in plan.q1_messages {
        mux.enqueue_q1(m, 0);
    }
    for j in plan.q3_jobs {
        mux.enqueue_q3_dump(j, 150, 0, 0).unwrap();
    }

    let mut wire = Vec::new();
    let mut t = 0u64;
    while wire.len() < 8 && t <= 2_000 {
        while let Some(out) = mux.poll_tx(&profile, t) {
            wire.push((out.priority, out.bytes));
        }
        t += 150;
    }

    assert_eq!(wire.len(), 8);
    // Part 2 Q1 immediate
    assert_eq!(wire[0], (TxPriority::Q1Performance, vec![0xB1, 0, 0]));
    assert_eq!(wire[1], (TxPriority::Q1Performance, vec![0xB1, 32, 1]));
    assert_eq!(wire[2], (TxPriority::Q1Performance, vec![0xC1, 25]));
    // Part 1 Q3 dump -> channel-targeted K=2 unlock footer -> Bank CC0 -> Bank CC32 -> Program Change!
    assert_eq!(wire[3], (TxPriority::Q3BulkDump, raw_blob));
    assert_eq!(
        format_hex_bytes(&wire[4].1),
        "F0 18 0F 00 55 01 04 01 01 00 00 0A 01 00 00 F7"
    );
    assert_eq!(wire[5], (TxPriority::Q3BulkDump, vec![0xB0, 0, 0]));
    assert_eq!(wire[6], (TxPriority::Q3BulkDump, vec![0xB0, 32, 3]));
    assert_eq!(wire[7], (TxPriority::Q3BulkDump, vec![0xC0, 112]));
}

#[test]
fn q2_serializer_korg_ms2000_nrpn_and_roland_jv1080_dt1_write() {
    // 1. Korg MS2000: all live parameters serialize cleanly (`cc_fast` -> 3 B MIDI CC,
    //    `0x58` `nrpn_fast` -> 9 B NRPN, 0 unaddressed 0-byte drops)!
    let ms2000 = load_named_profile("korg_ms2000.synth.yaml");
    assert!(ms2000.parameters.len() >= 55);
    let mut ser = Q2Serializer::new();

    let mut nrpn_count = 0usize;
    let mut cc_count = 0usize;
    for p in &ms2000.parameters {
        let default_val = p.default.as_i32().unwrap_or(p.range[0]);
        let frame = ser
            .serialize_single(
                &ms2000,
                &Q2EditItem {
                    device_id: 0,
                    part: 1,
                    param_index: p.index,
                    value: default_val,
                    preset_context: None,
                },
            )
            .unwrap_or_else(|e| panic!("MS2000 param '{}' (idx {}) failed: {e}", p.id, p.index));
        if p.codec_ref == "nrpn_fast" {
            nrpn_count += 1;
            assert_eq!(frame.bytes.len(), 9);
        } else {
            cc_count += 1;
            assert_eq!(frame.bytes.len(), 3);
        }
    }
    assert!(nrpn_count >= 13);
    assert!(cc_count >= 42);
    assert_eq!(nrpn_count + cc_count, ms2000.parameters.len());

    // Verified explicit `fast_path_nrpn` & `param_id_wire` NRPN parameters (7-bit unsigned,
    // 7-bit bipolar offset-64, and 14-bit wide-range) serialize accurately without relying on `param.index`.
    let nrpn_verified_yaml = r#"
schema: patchscreen.profile/v0.2
meta:
  id: test.verified_nrpn
  manufacturer: Test
  model: VerifiedNRPN
  family: test
  profile_version: 0.2.0
  license: MIT OR Apache-2.0
  rom_disclaimer: "No factory ROM waveforms, firmware, or copyrighted banks bundled."
capabilities:
  two_way: false
  multitimbral_parts: 16
  edit_buffer_mode: live_ram
  sysex_device_id: { min: 0, max: 126, default: 0, allow_broadcast_writes: false, allow_broadcast_dump_requests: false, identity_inquiry_only: true }
  batch_edit: { enabled: false, max_pairs_playing: 1, max_pairs_idle: 1, spec_hard_max_pairs: 1 }
  packet_delay_ms: { min: 0, max: 500, default: 0, safe_fallback: 20 }
addressing:
  strategy: channel_indexed
  part_base_offset: 1
codecs:
  nrpn_fast:
    kind: midi_nrpn
semantic_blocks:
  - { id: main, type: global, label: "Main" }
parameters:
  - { id: porta.on,   index: 100, block: main, label: "Porta", value_type: bool, range: [0, 1],    default: 0,   codec_ref: nrpn_fast, fast_path_nrpn: 3,  automatable_priority: 2 }
  - { id: vp1.int,    index: 200, block: main, label: "VP1",   value_type: int,  range: [-63, 63], default: 0,   codec_ref: nrpn_fast, param_id_wire: [0x00, 0x34], automatable_priority: 1 }
  - { id: arp.tempo,  index: 300, block: main, label: "Tempo", value_type: int,  range: [20, 300], default: 120, codec_ref: nrpn_fast, fast_path_nrpn: 6,  automatable_priority: 2 }
  - { id: unmapped.n, index: 400, block: main, label: "Unmapped", value_type: int, range: [0, 127], default: 0,  codec_ref: nrpn_fast, automatable_priority: 1 }
golden_tests: []
"#;
    let nrpn_prof = Profile::load_from_str(nrpn_verified_yaml, None).unwrap();
    assert!(matches!(
        ser.serialize_single(
            &nrpn_prof,
            &Q2EditItem {
                device_id: 0,
                part: 1,
                param_index: 400,
                value: 0,
                preset_context: None,
            },
        ),
        Err(EngineError::InvalidMessage(_))
    ));

    let porta = ser
        .serialize_single(
            &nrpn_prof,
            &Q2EditItem {
                device_id: 0,
                part: 1,
                param_index: 100,
                value: 1,
                preset_context: None,
            },
        )
        .unwrap();
    assert_eq!(
        format_hex_bytes(&porta.bytes),
        "B0 63 00 B0 62 03 B0 06 01"
    );

    let vp1_int = ser
        .serialize_single(
            &nrpn_prof,
            &Q2EditItem {
                device_id: 0,
                part: 1,
                param_index: 200,
                value: -20,
                preset_context: None,
            },
        )
        .unwrap();
    assert_eq!(
        format_hex_bytes(&vp1_int.bytes),
        "B0 63 00 B0 62 34 B0 06 2C"
    );

    let tempo = ser
        .serialize_single(
            &nrpn_prof,
            &Q2EditItem {
                device_id: 0,
                part: 1,
                param_index: 300,
                value: 300,
                preset_context: None,
            },
        )
        .unwrap();
    assert_eq!(
        format_hex_bytes(&tempo.bytes),
        "B0 63 00 B0 62 06 B0 06 02 B0 26 2C"
    );

    // Also verify explicit fast_path_nrpn + fast_path_cc fallback across all 17 Sequential Prophet Rev2 params
    let rev2 = load_named_profile("sequential_prophet_rev2.synth.yaml");
    for p in &rev2.parameters {
        let default_val = p.default.as_i32().unwrap_or(p.range[0]);
        let frame = ser
            .serialize_single(
                &rev2,
                &Q2EditItem {
                    device_id: 0,
                    part: 1,
                    param_index: p.index,
                    value: default_val,
                    preset_context: None,
                },
            )
            .unwrap();
        if p.fast_path_nrpn.is_none() && p.fast_path_cc.is_some() {
            assert_eq!(frame.bytes.len(), 3, "osc.sub should use fast_path_cc fallback");
        } else {
            assert!(frame.bytes.len() == 9 || frame.bytes.len() == 12);
        }
    }
    let rev2_cut = ser
        .serialize_single(
            &rev2,
            &Q2EditItem {
                device_id: 0,
                part: 1,
                param_index: 8,
                value: 164, // (1 << 7) | 36
                preset_context: None,
            },
        )
        .unwrap();
    assert_eq!(
        format_hex_bytes(&rev2_cut.bytes),
        "B0 63 00 B0 62 0F B0 06 01 B0 26 24"
    );

    // 2. Roland JV-1080: all dt1_write addressed SysEx parameters encode with Roland mod-128 checksum!
    let jv1080 = load_named_profile("roland_jv1080.synth.yaml");
    for p in &jv1080.parameters {
        let default_val = p.default.as_i32().unwrap_or(p.range[0]);
        let frame = ser
            .serialize_single(
                &jv1080,
                &Q2EditItem {
                    device_id: 0x10,
                    part: 1,
                    param_index: p.index,
                    value: default_val,
                    preset_context: None,
                },
            )
            .unwrap_or_else(|e| panic!("JV-1080 param '{}' failed: {e}", p.id));
        assert_eq!(frame.pair_count, 1);
        assert_eq!(frame.bytes.len(), 12);
        assert!(is_sysex_frame(&frame.bytes));
    }

    // Exact JV-1080 golden vector: Tone 1 TVF Cutoff (index 3, addr 03 00 10 3A) = 88 (0x58) -> ck 0x5B
    let jv_cutoff = ser
        .serialize_single(
            &jv1080,
            &Q2EditItem {
                device_id: 0x10,
                part: 1,
                param_index: 3,
                value: 88,
                preset_context: None,
            },
        )
        .unwrap();
    assert_eq!(
        format_hex_bytes(&jv_cutoff.bytes),
        "F0 41 10 6A 12 03 00 10 3A 58 5B F7"
    );

    // Batch serialization also handles non-batchable NRPN and dt1_write frames cleanly.
    let batch_jv = ser
        .serialize_batch(
            &jv1080,
            &[
                Q2EditItem {
                    device_id: 0x10,
                    part: 1,
                    param_index: 3,
                    value: 88,
                    preset_context: None,
                },
                Q2EditItem {
                    device_id: 0x10,
                    part: 1,
                    param_index: 4,
                    value: 32,
                    preset_context: None,
                },
            ],
            8,
        )
        .unwrap();
    assert_eq!(batch_jv.len(), 2);
    assert_eq!(
        format_hex_bytes(&batch_jv[0].bytes),
        "F0 41 10 6A 12 03 00 10 3A 58 5B F7"
    );
}

#[test]
fn wave_a_spilled_k8_batch_never_poisons_tx_context_and_respects_all_layers_mode() {
    let profile = load_xl7_profile();
    let mut mux = PriorityMux::new(true);

    // Pre-seed context to Part 1 (ch 0), Edit Buffer (-1), Layer 1 (0).
    mux.set_tx_context(
        0,
        TxContext {
            active_channel: Some(0),
            active_preset: Some(-1),
            active_layer: Some(0),
        },
    );

    // Queue 5 multi-channel / multi-layer edits while stopped & Q1 idle (> 150 ms) so K=8 batching triggers:
    // - Edit 1: Part 1, L1 Cutoff (idx 10) -> K=1 (total 1)
    // - Edit 2: Part 2, L2 Cutoff (idx 12) -> ch=1 + layer=1 + val -> K=3 (total 4)
    // - Edit 3: Part 3, L1 Cutoff (idx 10) -> ch=2 + layer=0 + val -> K=3 (total 7 <= 8) -> fits in Frame 1!
    // - Edit 4: Part 4, L2 Cutoff (idx 12) -> ch=3 + layer=1 + val -> K=3 (7 + 3 = 10 > 8) -> SPILLS!
    // - Edit 5: Part 4, L2 Reso   (idx 13? use idx 11 L1 Reso on Part 4 -> ch=3 already if poisoned!)
    //   Wait: if Frame 2 poisoned `tx_context` to Part 4 / Layer 1 (from Edit 4 + Edit 5), then when
    //   Edit 4 actually drains next, `tx_context` would falsely believe `active_channel == Some(3)` and
    //   `active_layer == Some(1)`, OMITTING `01 01 03 00` and `02 07 01 00` and writing Edit 4 into Part 3 / Layer 0!
    let edits = [
        (1u8, 10u16, 70i32), // Part 1, L1 Cutoff
        (2u8, 12u16, 80i32), // Part 2, L2 Cutoff
        (3u8, 10u16, 90i32), // Part 3, L1 Cutoff
        (4u8, 12u16, 100i32), // Part 4, L2 Cutoff (spills to Frame 2!)
        (4u8, 10u16, 110i32), // Part 4, L1 Cutoff (spills to Frame 2!)
    ];
    for (part, param_index, value) in edits {
        mux.enqueue_q2(
            Q2EditItem {
                device_id: 0,
                part,
                param_index,
                value,
                preset_context: None,
            },
            0,
        )
        .unwrap();
    }

    // Drain Frame 1 at t = 0 ms:
    let frame1 = mux.poll_tx(&profile, 0).expect("Frame 1 must emit");
    assert_eq!(frame1.priority, TxPriority::Q2ParamEdit);
    assert_eq!(frame1.q2_edits.len(), 3);
    assert_eq!(frame1.q2_pair_count, 7);
    // CRITICAL INVARIANT (#45 P0-1): tx_context after Frame 1 MUST equal Part 3 (ch=2), Layer 0 —
    // NOT Part 4 (ch=3) from the spilled items!
    assert_eq!(
        mux.tx_context(0),
        TxContext {
            active_channel: Some(2),
            active_preset: Some(-1),
            active_layer: Some(0),
        }
    );

    // Advance clock past GCRA interval and drain Frame 2:
    let frame2 = mux.poll_tx(&profile, 100).expect("Frame 2 must emit");
    assert_eq!(frame2.q2_edits.len(), 2);
    // Frame 2 MUST begin with `01 01 03 00` (Channel 3 = Part 4) and `02 07 01 00` (Layer 2)!
    assert_eq!(
        format_hex_bytes(&frame2.bytes),
        "F0 18 0F 00 55 01 0A 01 01 03 00 02 07 01 00 02 0C 64 00 02 07 00 00 01 0C 6E 00 F7"
            .replace("01 0C", &format_hex_bytes(profile.param_by_index(10).unwrap().param_id_wire.as_ref().unwrap()))
    );
    assert_eq!(
        mux.tx_context(0),
        TxContext {
            active_channel: Some(3),
            active_preset: Some(-1),
            active_layer: Some(0),
        }
    );

    // Verify `#45 P2-18`: explicit `edit.layer_select = -1 (ALL)` (index 5) stays at `-1` across
    // primary `layer1` (`lc = 0`) knob sweeps until an explicit layer `0..=3` is chosen!
    let mut ser = Q2Serializer::new();
    let sel_all = ser
        .serialize_single(
            &profile,
            &Q2EditItem {
                device_id: 0,
                part: 1,
                param_index: 5, // edit.layer_select
                value: -1,
                preset_context: None,
            },
        )
        .unwrap();
    assert_eq!(
        format_hex_bytes(&sel_all.bytes),
        "F0 18 0F 00 55 01 06 01 01 00 00 01 07 7F 7F 02 07 7F 7F F7"
    );
    let sweep_all = ser
        .serialize_single(
            &profile,
            &Q2EditItem {
                device_id: 0,
                part: 1,
                param_index: 10, // layer1.filter.cutoff (lc = 0)
                value: 88,
                preset_context: None,
            },
        )
        .unwrap();
    // Steady-state K=1 (`12 B`) with active_layer STILL Some(-1) — did NOT emit `02 07 00 00`!
    assert_eq!(sweep_all.pair_count, 1);
    assert_eq!(sweep_all.bytes.len(), 12);
    assert_eq!(ser.context_for(0).active_layer, Some(-1));
}

#[test]
fn wave_a_q3_sysex_frame_boundaries_no_mid_sysex_interleaving_and_running_status_guards() {
    let profile = load_xl7_profile();

    // 1. Multi-frame SysEx stream (e.g. 5 concatenated Roland DT1 frames) splits strictly on
    //    complete `0xF0..0xF7` boundaries — NEVER mid-frame at 243 B!
    let dt1 = vec![0xF0, 0x41, 0x10, 0x6A, 0x12, 0x11, 0x00, 0x00, 0x00, 0x40, 0x2F, 0xF7];
    let mut five_frames = Vec::new();
    for _ in 0..5 {
        five_frames.extend_from_slice(&dt1);
    }
    let split = chunk_sysex_for_usb_midi(&five_frames, 18);
    assert_eq!(split.len(), 5);
    for pkt in &split {
        assert_eq!(pkt.first(), Some(&0xF0));
        assert_eq!(pkt.last(), Some(&0xF7));
        assert_eq!(pkt, &dt1);
    }
    // Single 600-byte complete `0xF0..0xF7` frame stays intact as 1 atomic SysEx frame!
    let mut big_sysex = vec![0xF0, 0x18, 0x0F, 0x00, 0x55];
    big_sysex.extend(std::iter::repeat_n(0x2A, 594));
    big_sysex.push(0xF7);
    let single_split = split_sysex_frames(&big_sysex);
    assert_eq!(single_split.len(), 1);
    assert_eq!(single_split[0].len(), 600);

    // 2. Even if a caller manually feeds partial `0xF0...` + `...0xF7` chunks into `BulkDumpJob`,
    //    `PriorityMux` MUST suppress `Q1`/`Q2` preemption and `150 ms` pauses until `0xF7` closes
    //    the SysEx frame (while still allowing `Q0` `0xF8` MIDI Clock per MIDI 1.0!).
    let mut mux = PriorityMux::new(true);
    mux.enqueue_q3_dump(
        BulkDumpJob {
            job_id: 0,
            device_id: 0,
            target_rom_id: 0,
            target_slot: Some(496),
            is_user_slot: true,
            packets: vec![
                vec![0xF0, 0x18, 0x0F, 0x00, 0x55, 0x10], // open 0xF0 (no 0xF7 yet!)
                vec![0x04, 0x00, 0x00, 0x2A, 0x7F, 0xF7], // closes with 0xF7!
                vec![0xF0, 0x18, 0x0F, 0x00, 0x55, 0x01, 0x02, 0x0A, 0x01, 0x00, 0x00, 0xF7],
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

    // Pop partial chunk 0 (`F0 ...` open on wire!)
    let c0 = mux.poll_tx(&profile, 0).unwrap();
    assert_eq!(c0.priority, TxPriority::Q3BulkDump);
    assert_eq!(c0.bytes.first(), Some(&0xF0));
    assert_ne!(c0.bytes.last(), Some(&0xF7));

    // Enqueue `Q0` Clock + `Q1` Note On while `0xF0` is open on the wire at t = 1 ms!
    mux.enqueue_q0(MIDI_CLOCK, 1);
    mux.enqueue_q1(vec![0x90, 60, 100], 1);

    // `Q0` Realtime (`0xF8`) drains legally mid-SysEx...
    let rt = mux.poll_tx(&profile, 1).unwrap();
    assert_eq!(rt.priority, TxPriority::Q0Realtime);
    assert_eq!(rt.bytes, vec![MIDI_CLOCK]);

    // ...Next MUST be `Q3` continuation chunk 1 closing `0xF7` (NOT `Q1` `0x90` Note On, and NO 150 ms wait!)
    let c1 = mux.poll_tx(&profile, 1).unwrap();
    assert_eq!(c1.priority, TxPriority::Q3BulkDump);
    assert_eq!(c1.bytes.last(), Some(&0xF7));

    // NOW that `0xF7` closed the SysEx frame, `Q1` Note On drains cleanly!
    let note = mux.poll_tx(&profile, 1).unwrap();
    assert_eq!(note.priority, TxPriority::Q1Performance);
    assert_eq!(note.bytes, vec![0x90, 60, 100]);

    // 3. `reset_running_status()` and multi-message `RunningStatusEncoder::encode` guards (`#45 P1-12`):
    mux.enqueue_q1(vec![0x90, 64, 100], 2);
    assert_eq!(
        mux.poll_tx(&profile, 2).unwrap().bytes,
        vec![64, 100],
        "consecutive single 3-byte Note On compresses via Running Status"
    );
    // Out-of-band SysEx sent via LiveDinTransport -> reset_running_status() ensures next Note On keeps 0x90!
    mux.reset_running_status();
    mux.enqueue_q1(vec![0x90, 67, 100], 3);
    assert_eq!(
        mux.poll_tx(&profile, 3).unwrap().bytes,
        vec![0x90, 67, 100],
        "after reset_running_status, status byte 0x90 must not be stripped"
    );

    let mut enc = RunningStatusEncoder::new();
    assert_eq!(enc.encode(&[0xB0, 7, 100]), vec![0xB0, 7, 100]);
    // 9-byte concatenated NRPN or multi-status payload (`len > 3`) MUST NOT strip leading 0xB0 or leave stale status!
    let multi = vec![0xB0, 99, 0, 0xB0, 98, 1, 0x90, 60, 100];
    assert_eq!(enc.encode(&multi), multi);
    assert_eq!(
        enc.encode(&[0xB0, 7, 90]),
        vec![0xB0, 7, 90],
        "post-multi-message single CC must emit explicit status byte"
    );
}

#[test]
fn wave_a_recall_bipolar_cc_deferred_leases_multi_part_slots_and_channel_unlock_footer() {
    // 1. `#45 P0-5`: RecallEngine::diff_part_values encodes signed/bipolar CCs with `+ 64` wire offset!
    let ms2000 = load_named_profile("korg_ms2000.synth.yaml");
    let db = EngineDb::open_in_memory().unwrap();
    let mut shadow_ms = ShadowState::new(false);
    let mut vals = BTreeMap::new();
    // timbre1.osc2.semitone (CC 18, range [-24, 24]): 0 -> 0x40 (64), -24 -> 0x28 (40)
    vals.insert("timbre1.osc2.semitone".into(), serde_json::json!(-24));
    // timbre1.filter.kbd_track (CC 85, range [-63, 63]): 0 -> 0x40 (64)
    vals.insert("timbre1.filter.kbd_track".into(), serde_json::json!(0));

    let plan_ms = RecallEngine::plan_recall(
        &ms2000,
        &mut shadow_ms,
        &db,
        &RecallRequest {
            seq: Some(1),
            inst_id: "ms2000".into(),
            device_id: 0,
            project_key: "proj-bip".into(),
            tier: RecallTier::Tier1MultiMacro,
            parts: vec![RecallPartState {
                part: 1,
                bank_cc0: None,
                bank_cc32: None,
                program: None,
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
    assert!(
        plan_ms.q1_messages.contains(&vec![0xB0, 85, 0x40]),
        "bipolar CC at 0 must transmit 0x40 (64), got {:?}",
        plan_ms.q1_messages
    );
    assert!(
        plan_ms.q1_messages.contains(&vec![0xB0, 18, 0x00]),
        "linear_127 [-24, 24] CC at -24 must transmit 0x00, got {:?}",
        plan_ms.q1_messages
    );

    // 2. `#42 P0-4`, `#45 P1-7`, `#45 P1-8`: Deferred Tier 2B recall across 2 distinct parts:
    //    - Allocates distinct scratch slots (`112` for Part 1, `113` for Part 2) without colliding!
    //    - Does NOT write to SQLite `slot_leases` until `commit_pending_leases` is called (so a
    //      canceled Q3 transfer leaves 0 poisoned rows!).
    //    - Emits channel-targeted K=2 unlock footers (`01 01 00 00 0A 01 ...` for Part 1,
    //      `01 01 01 00 0A 01 ...` for Part 2; and verifies Part 20 -> `01 01 13 00` for 32-ch Proteus 2000).
    assert_eq!(
        format_hex_bytes(&build_channel_unlock_footer(0x02, Some(20), 14).unwrap()),
        "F0 18 0F 02 55 01 04 01 01 13 00 0A 01 0E 00 F7"
    );

    let xl7 = load_xl7_profile();
    let mut shadow_xl = ShadowState::new(true);
    let blob_p1 = vec![0xF0, 0x18, 0x0F, 0x00, 0x55, 0x10, 0x04, 0x00, 0x00, 0x11, 0xF7];
    let blob_p2 = vec![0xF0, 0x18, 0x0F, 0x00, 0x55, 0x10, 0x04, 0x00, 0x00, 0x22, 0xF7];
    let sha1 = sha256_hex(&blob_p1);
    let sha2 = sha256_hex(&blob_p2);
    let mut blobs = BTreeMap::new();
    blobs.insert(sha1.clone(), blob_p1);
    blobs.insert(sha2.clone(), blob_p2);

    let req_def = RecallRequest {
        seq: Some(77),
        inst_id: "xl7".into(),
        device_id: 0,
        project_key: "proj-def".into(),
        tier: RecallTier::Tier2bScratchSlots,
        parts: vec![
            RecallPartState {
                part: 1,
                bank_cc0: None,
                bank_cc32: None,
                program: None,
                values: BTreeMap::new(),
                deep_blob_sha256: Some(sha1.clone()),
            },
            RecallPartState {
                part: 2,
                bank_cc0: None,
                bank_cc32: None,
                program: None,
                values: BTreeMap::new(),
                deep_blob_sha256: Some(sha2.clone()),
            },
        ],
        focused_edit_part: None,
        allow_flash_writes: true,
        pkt_delay_ms: 0,
        dump_blobs: blobs,
    };

    let deferred_plan =
        RecallEngine::plan_tier2b_deferred(&xl7, &mut shadow_xl, &db, &req_def, 500).unwrap();
    assert_eq!(deferred_plan.q3_jobs.len(), 2);
    assert_eq!(deferred_plan.pending_leases.len(), 2);
    assert_eq!(deferred_plan.pending_leases[0].slot_num, 112);
    assert_eq!(deferred_plan.pending_leases[1].slot_num, 113);
    // Part 2's Q3 job selects PC 113 (0xC1, 113) and uses channel-2 unlock (`01 01 01 00`)!
    assert_eq!(
        format_hex_bytes(&deferred_plan.q3_jobs[1].packets[1]),
        "F0 18 0F 00 55 01 04 01 01 01 00 0A 01 00 00 F7"
    );
    assert_eq!(
        deferred_plan.q3_jobs[1].packets.last().unwrap(),
        &vec![0xC1, 113]
    );

    // Simulate RecallCancel BEFORE Q3 completes: SQLite `slot_leases` MUST still be 100% empty!
    assert!(
        db.list_slot_leases("xl7").unwrap().is_empty(),
        "deferred recall must not commit slot_leases before Q3 completes"
    );

    // Simulate Q3 completion -> commit_pending_leases persists both leases so next recall hits cache!
    RecallEngine::commit_pending_leases(&db, &mut shadow_xl, &deferred_plan.pending_leases)
        .unwrap();
    assert_eq!(db.list_slot_leases("xl7").unwrap().len(), 2);
    let hit_plan =
        RecallEngine::plan_tier2b_deferred(&xl7, &mut shadow_xl, &db, &req_def, 900).unwrap();
    assert_eq!(hit_plan.cache_hits, 2);
    assert_eq!(hit_plan.flash_writes_count, 0);
    assert!(hit_plan.q3_jobs.is_empty());
}
