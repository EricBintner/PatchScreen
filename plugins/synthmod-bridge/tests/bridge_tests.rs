//! Integration tests for `synthmod-bridge`:
//! - 128 static automation slots (32 canonical XL-7 macros + 96 `User Macro 1..96`)
//! - `synthmod.chunk/v1` JSON persistence round-trip & generation bump
//! - Stereo 0-latency pass-through + lock-free `rtrb v0.4` queues
//! - Mock synchronous `tungstenite` Hub handshake (`hello` -> `welcome` -> `part_claim` ->
//!   `automation_map_update` -> `recall_snapshot` -> `transport_state` + 12B `0x53` binary frames)
//! - CLAP entrypoint smoke test verifying `CLAP_PARAM_RESCAN_VALUES` on state load

use std::collections::BTreeMap;
use std::net::TcpListener;
use std::sync::Arc;
use std::thread;
use std::time::Duration;

use nih_plug::params::persist::PersistentField;
use nih_plug::prelude::{Params, Plugin};
use synthmod_bridge::params::{FIXED_MACROS, FIXED_MACRO_COUNT, PERSIST_CHUNK_KEY, SLOT_COUNT, SynthModParams, USER_MACRO_COUNT};
use synthmod_bridge::rt_queue::{
    normalized_to_raw, raw_to_normalized, AudioToWsEvent, RtQueuePair, SlotMappingTable,
    WsToAudioEvent, RT_QUEUE_CAPACITY,
};
use synthmod_bridge::state::{new_default_chunk, BridgeChunkField, PluginChunkV1};
use synthmod_bridge::ws_thread::{BridgeWsConfig, WsThreadHandle, DEFAULT_WS_URL};
use synthmod_bridge::{SynthModBridge, GESTURE_RELEASE_BLOCKS};
use synthmod_core::profile::{BinaryEncoding, Profile};
use synthmod_core::wire::{
    BinaryFrame, BinaryFrameType, ClaimMode, ClientKind, InstrumentSummary,
    RecallPartState, RecallTier, SubscribeParts, WireEnvelope, WireMessage, PLUGIN_CHUNK_SCHEMA,
};
use tungstenite::Message;

#[test]
fn params_expose_128_static_slots_with_xl7_names() {
    let params = SynthModParams::default();
    let map = params.param_map();
    assert_eq!(map.len(), SLOT_COUNT);
    assert_eq!(SLOT_COUNT, 128);
    assert_eq!(FIXED_MACRO_COUNT, 32);
    assert_eq!(USER_MACRO_COUNT, 96);

    assert_eq!(map[0].0, "s000");
    assert_eq!(map[0].2, "Fixed Macros");
    assert_eq!(FIXED_MACROS[0].label, "Filter Cutoff");
    assert_eq!(FIXED_MACROS[0].param_id, "layer1.filter.cutoff");
    assert_eq!(FIXED_MACROS[0].param_index, 10);

    assert_eq!(map[32].0, "s032");
    assert_eq!(map[32].2, "User Macros");
    assert_eq!(map[127].0, "s127");
}

#[test]
fn chunk_v1_persists_and_bumps_generation() {
    let field = Arc::new(BridgeChunkField::default());
    let params = SynthModParams::new(Arc::clone(&field));
    assert_eq!(field.generation(), 0);
    assert!(!field.take_rescan_needed());

    let mut chunk = new_default_chunk();
    chunk.project_key = "proj-test-1234".to_string();
    chunk.inst_id = "xl7-main".to_string();
    chunk.parts.push(RecallPartState {
        part: 1,
        bank_cc0: Some(0),
        bank_cc32: Some(1),
        program: Some(14),
        values: BTreeMap::from([("10".to_string(), serde_json::json!(84))]),
        deep_blob_sha256: None,
    });
    field.set(chunk.clone());

    let serialized = params.serialize_fields();
    let raw = serialized.get(PERSIST_CHUNK_KEY).expect("chunk key missing");
    let decoded: PluginChunkV1 = serde_json::from_str(raw).expect("valid chunk json");
    assert_eq!(decoded.schema, PLUGIN_CHUNK_SCHEMA);
    assert_eq!(decoded.project_key, "proj-test-1234");
    assert_eq!(decoded.parts.len(), 1);
    assert_eq!(decoded.parts[0].program, Some(14));

    let params2 = SynthModParams::new(Arc::new(BridgeChunkField::default()));
    params2.deserialize_fields(&serialized);
    assert_eq!(params2.chunk.generation(), 1);
    assert!(params2.chunk.take_rescan_needed());
    assert_eq!(params2.chunk.snapshot().project_key, "proj-test-1234");
}

#[test]
fn stereo_passthrough_preserves_samples_exactly() {
    let mut bridge = SynthModBridge::default();
    let orig_l: [f32; 8] = [0.0, 0.25, -0.5, 0.75, -1.0, 0.123, -0.456, 0.999];
    let orig_r: [f32; 8] = [-0.1, 0.2, -0.3, 0.4, -0.5, 0.6, -0.7, 0.8];
    let mut l = orig_l;
    let mut r = orig_r;

    for _ in 0..1000 {
        bridge.process_stereo_passthrough_samples(&mut l, &mut r);
    }

    assert_eq!(l, orig_l);
    assert_eq!(r, orig_r);
    assert_eq!(SynthModBridge::AUDIO_IO_LAYOUTS.len(), 1);
    assert_eq!(
        SynthModBridge::AUDIO_IO_LAYOUTS[0]
            .main_input_channels
            .unwrap()
            .get(),
        2
    );
    assert_eq!(
        SynthModBridge::AUDIO_IO_LAYOUTS[0]
            .main_output_channels
            .unwrap()
            .get(),
        2
    );
}

#[test]
fn rtrb_and_mock_sync_ws_handshake_and_binary_roundtrip() {
    // Bind ephemeral localhost TCP listener acting as a mock SynthMod Hub.
    let listener = TcpListener::bind("127.0.0.1:0").expect("bind mock hub");
    let port = listener.local_addr().unwrap().port();
    let ws_url = format!("ws://127.0.0.1:{}/v1/ws", port);

    let server_thread = thread::spawn(move || {
        let (stream, _) = listener.accept().expect("accept bridge");
        stream.set_read_timeout(Some(Duration::from_secs(3))).unwrap();
        let mut ws = tungstenite::accept(stream).expect("ws handshake");

        // 1. Expect `hello` with client_kind = daw_bridge and matching token.
        let hello_txt = match ws.read().expect("read hello") {
            Message::Text(t) => t.to_string(),
            other => panic!("expected hello text, got {:?}", other),
        };
        let hello: WireEnvelope = serde_json::from_str(&hello_txt).expect("parse hello");
        match hello.message {
            WireMessage::Hello {
                client_kind,
                token,
                ..
            } => {
                assert_eq!(client_kind, ClientKind::DawBridge);
                assert_eq!(token, "test-secret-token");
            }
            other => panic!("expected Hello, got {:?}", other),
        }

        // 2. Reply with `welcome`.
        let welcome = WireEnvelope::new(
            None,
            WireMessage::Welcome {
                hub_id: "mock-hub".to_string(),
                client_id: "c-001".to_string(),
                ui_bundle_hash: "sha256:test".to_string(),
                instruments: vec![InstrumentSummary {
                    inst_id: "xl7-main".to_string(),
                    inst_slot: 3,
                    profile_id: "emu.xl7_command_station".to_string(),
                    schema_hash: "sha256:schema".to_string(),
                    display_name: "E-MU XL-7".to_string(),
                    two_way: true,
                    online: true,
                    readiness: Default::default(),
                    parameter_count: 0,
                }],
            },
        );
        ws.send(Message::Text(serde_json::to_string(&welcome).unwrap().into()))
            .unwrap();

        // 3. Expect part_claim, automation_map_update, recall_snapshot, transport_state.
        let mut saw_claim = false;
        let mut saw_map = false;
        let mut saw_recall = false;
        let mut saw_transport = false;
        let mut saw_binary_set = false;

        for _ in 0..8 {
            match ws.read().expect("read msg") {
                Message::Text(t) => {
                    let env: WireEnvelope = serde_json::from_str(&t).expect("parse json");
                    match env.message {
                        WireMessage::PartClaim {
                            inst_id,
                            mode,
                            project_key,
                            ..
                        } => {
                            assert_eq!(inst_id, "xl7-main");
                            assert_eq!(mode, ClaimMode::Multi);
                            assert_eq!(project_key, "proj-mock-roundtrip");
                            saw_claim = true;
                        }
                        WireMessage::AutomationMapUpdate { slots, .. } => {
                            assert_eq!(slots.len(), 128);
                            saw_map = true;
                        }
                        WireMessage::RecallSnapshot { tier, parts, .. } => {
                            assert_eq!(tier, RecallTier::Tier1MultiMacro);
                            assert_eq!(parts.len(), 1);
                            saw_recall = true;
                        }
                        WireMessage::TransportState { .. } => {
                            saw_transport = true;
                        }
                        _ => {}
                    }
                }
                Message::Binary(b) => {
                    let frame = BinaryFrame::decode(&b, BinaryEncoding::U16Le).expect("decode 0x53");
                    assert_eq!(frame.frame_type, BinaryFrameType::ParamSet);
                    assert_eq!(frame.inst_slot, 3);
                    assert_eq!(frame.part, 1);
                    assert_eq!(frame.param_index, 10);
                    assert_eq!(frame.raw_value, 128);
                    saw_binary_set = true;
                    break;
                }
                _ => {}
            }
        }

        // 4. Send back a signed `0x02` param_delta for slot 19 (`layer1.amp.pan`, `-64..63`).
        let delta = BinaryFrame {
            frame_type: BinaryFrameType::ParamDelta,
            inst_slot: 3,
            part: 1,
            param_index: 122,
            raw_value: -16,
            rev: 7,
        };
        let encoded = delta.encode(BinaryEncoding::I16Le).unwrap();
        ws.send(Message::Binary(encoded.to_vec().into())).unwrap();

        assert!(saw_claim, "missing part_claim");
        assert!(saw_map, "missing automation_map_update");
        assert!(saw_recall, "missing recall_snapshot");
        assert!(saw_transport, "missing transport_state");
        assert!(saw_binary_set, "missing 12B 0x53 ParamSet");

        thread::sleep(Duration::from_millis(80));
        let _ = ws.close(None);
    });

    let mut chunk = new_default_chunk();
    chunk.project_key = "proj-mock-roundtrip".to_string();
    chunk.parts.push(RecallPartState {
        part: 1,
        bank_cc0: Some(0),
        bank_cc32: Some(0),
        program: Some(5),
        values: BTreeMap::new(),
        deep_blob_sha256: None,
    });
    let chunk_field = Arc::new(BridgeChunkField::new(chunk));
    let mappings = Arc::new(SlotMappingTable::new());
    let mut queues = RtQueuePair::new(RT_QUEUE_CAPACITY);

    let mut handle = WsThreadHandle::spawn(
        BridgeWsConfig {
            ws_url,
            token_path: None,
            explicit_token: Some("test-secret-token".to_string()),
            client_name: "Test Bridge".to_string(),
            reconnect_initial: Duration::from_millis(50),
            reconnect_max: Duration::from_millis(200),
            io_poll_timeout: Duration::from_millis(10),
            ..BridgeWsConfig::default()
        },
        Arc::clone(&chunk_field),
        Arc::clone(&mappings),
        queues.audio_rx,
        queues.ws_tx,
    );

    // Wait for `welcome` to propagate inst_slot = 3.
    let mut ready = false;
    for _ in 0..100 {
        if mappings.get(0).inst_slot == 3 {
            ready = true;
            break;
        }
        thread::sleep(Duration::from_millis(10));
    }
    assert!(ready, "bridge did not receive welcome inst_slot=3");

    // Push a `Filter Cutoff` (slot 0, index 10, 0..255) change -> expect raw 128 on the wire.
    queues
        .audio_tx
        .push(AudioToWsEvent::ParamChange {
            slot: 0,
            normalized: raw_to_normalized(128, 0, 255),
            inst_slot: 3,
            part: 1,
            param_index: 10,
            raw_value: normalized_to_raw(raw_to_normalized(128, 0, 255), 0, 255),
            signed: false,
            mapped: true,
        })
        .unwrap();

    // Expect signed `layer1.amp.pan` (-16) back through `ws_rx`.
    let mut saw_pan_delta = false;
    for _ in 0..100 {
        while let Ok(evt) = queues.ws_rx.pop() {
            if let WsToAudioEvent::RemoteParamValue {
                slot,
                param_index,
                raw_value,
                ..
            } = evt
            {
                assert_eq!(slot, 19);
                assert_eq!(param_index, 122);
                assert_eq!(raw_value, -16);
                saw_pan_delta = true;
            }
        }
        if saw_pan_delta {
            break;
        }
        thread::sleep(Duration::from_millis(10));
    }
    assert!(saw_pan_delta, "did not receive signed pan delta from mock hub");

    handle.stop();
    server_thread.join().expect("mock hub exited cleanly");
}

#[test]
fn clap_state_load_triggers_rescan_param_values() {
    use std::ffi::{c_char, c_void, CStr};
    use std::sync::atomic::{AtomicU32, Ordering};
    use nih_plug::wrapper::clap::{clap_host, clap_plugin, clap_plugin_factory, CLAP_PLUGIN_FACTORY_ID, CLAP_VERSION};
    use synthmod_bridge::{clap_entry, CLAP_PARAM_RESCAN_VALUES};

    #[repr(C)]
    struct MockHostParams {
        rescan: Option<unsafe extern "C" fn(*const clap_host, u32)>,
        clear: Option<unsafe extern "C" fn(*const clap_host, u32, u32)>,
        request_flush: Option<unsafe extern "C" fn(*const clap_host)>,
    }

    #[repr(C)]
    struct MockPluginParams {
        count: Option<unsafe extern "C" fn(*const clap_plugin) -> u32>,
    }

    #[repr(C)]
    struct MockPluginState {
        save: Option<unsafe extern "C" fn(*const clap_plugin, *const c_void) -> bool>,
        load: Option<unsafe extern "C" fn(*const clap_plugin, *const c_void) -> bool>,
    }

    #[repr(C)]
    struct VecOStream {
        ctx: *mut c_void,
        write: Option<unsafe extern "C" fn(*const VecOStream, *const c_void, u64) -> i64>,
    }

    #[repr(C)]
    struct SliceIStream {
        ctx: *mut c_void,
        read: Option<unsafe extern "C" fn(*const SliceIStream, *mut c_void, u64) -> i64>,
    }

    unsafe extern "C" fn vec_write(stream: *const VecOStream, buf: *const c_void, size: u64) -> i64 {
        unsafe {
            let v = &mut *((*stream).ctx as *mut Vec<u8>);
            let slice = std::slice::from_raw_parts(buf as *const u8, size as usize);
            v.extend_from_slice(slice);
            size as i64
        }
    }

    struct CursorState<'a> {
        data: &'a [u8],
        pos: usize,
    }

    unsafe extern "C" fn slice_read(stream: *const SliceIStream, buf: *mut c_void, size: u64) -> i64 {
        unsafe {
            let cur = &mut *((*stream).ctx as *mut CursorState<'_>);
            let rem = cur.data.len().saturating_sub(cur.pos);
            let n = rem.min(size as usize);
            if n > 0 {
                std::ptr::copy_nonoverlapping(cur.data.as_ptr().add(cur.pos), buf as *mut u8, n);
                cur.pos += n;
            }
            n as i64
        }
    }

    static RESCAN_FLAGS: AtomicU32 = AtomicU32::new(0);
    static CALLBACK_REQUESTS: AtomicU32 = AtomicU32::new(0);

    unsafe extern "C" fn mock_rescan(_host: *const clap_host, flags: u32) {
        RESCAN_FLAGS.fetch_or(flags, Ordering::SeqCst);
    }

    unsafe extern "C" fn mock_get_ext(_host: *const clap_host, id: *const c_char) -> *const c_void {
        static HOST_PARAMS: MockHostParams = MockHostParams {
            rescan: Some(mock_rescan),
            clear: None,
            request_flush: None,
        };
        if !id.is_null() && unsafe { CStr::from_ptr(id) } == c"clap.params" {
            &HOST_PARAMS as *const MockHostParams as *const c_void
        } else {
            std::ptr::null()
        }
    }

    unsafe extern "C" fn mock_request_callback(_host: *const clap_host) {
        CALLBACK_REQUESTS.fetch_add(1, Ordering::SeqCst);
    }

    let host = clap_host {
        clap_version: CLAP_VERSION,
        host_data: std::ptr::null_mut(),
        name: c"Mock Logic Pro".as_ptr(),
        vendor: c"Test".as_ptr(),
        url: c"".as_ptr(),
        version: c"1.0".as_ptr(),
        get_extension: Some(mock_get_ext),
        request_restart: None,
        request_process: None,
        request_callback: Some(mock_request_callback),
    };

    RESCAN_FLAGS.store(0, Ordering::SeqCst);
    CALLBACK_REQUESTS.store(0, Ordering::SeqCst);

    unsafe {
        assert!((clap_entry.init.unwrap())(std::ptr::null()));
        let factory = (clap_entry.get_factory.unwrap())(CLAP_PLUGIN_FACTORY_ID.as_ptr())
            as *const clap_plugin_factory;
        assert!(!factory.is_null());
        assert_eq!(((*factory).get_plugin_count.unwrap())(factory), 1);

        let desc = ((*factory).get_plugin_descriptor.unwrap())(factory, 0);
        let plugin = ((*factory).create_plugin.unwrap())(factory, &host, (*desc).id);
        assert!(!plugin.is_null());

        // Native `clap.params` works with zero ABI mismatch and reports 128 params.
        let params_ext = ((*plugin).get_extension.unwrap())(plugin, c"clap.params".as_ptr())
            as *const MockPluginParams;
        assert!(!params_ext.is_null());
        assert_eq!(((*params_ext).count.unwrap())(plugin), 128);

        // Save state via `clap.state`.
        let state_ext = ((*plugin).get_extension.unwrap())(plugin, c"clap.state".as_ptr())
            as *const MockPluginState;
        assert!(!state_ext.is_null());

        let mut blob: Vec<u8> = Vec::new();
        let ostream = VecOStream {
            ctx: &mut blob as *mut Vec<u8> as *mut c_void,
            write: Some(vec_write),
        };
        assert!(((*state_ext).save.unwrap())(plugin, &ostream as *const _ as *const c_void));
        assert!(!blob.is_empty());

        // Pre-init RestoreState (Logic Pro path): schedules callback, then rescan fires on_main_thread after init.
        let mut cursor = CursorState { data: &blob, pos: 0 };
        let istream = SliceIStream {
            ctx: &mut cursor as *mut CursorState<'_> as *mut c_void,
            read: Some(slice_read),
        };
        assert!(((*state_ext).load.unwrap())(plugin, &istream as *const _ as *const c_void));
        assert!(CALLBACK_REQUESTS.load(Ordering::SeqCst) >= 1);

        assert!(((*plugin).init.unwrap())(plugin));
        ((*plugin).on_main_thread.unwrap())(plugin);
        assert_eq!(RESCAN_FLAGS.load(Ordering::SeqCst) & CLAP_PARAM_RESCAN_VALUES, CLAP_PARAM_RESCAN_VALUES);

        // Post-init load fires CLAP_PARAM_RESCAN_VALUES immediately.
        RESCAN_FLAGS.store(0, Ordering::SeqCst);
        let mut cursor2 = CursorState { data: &blob, pos: 0 };
        let istream2 = SliceIStream {
            ctx: &mut cursor2 as *mut CursorState<'_> as *mut c_void,
            read: Some(slice_read),
        };
        assert!(((*state_ext).load.unwrap())(plugin, &istream2 as *const _ as *const c_void));
        assert_eq!(RESCAN_FLAGS.load(Ordering::SeqCst) & CLAP_PARAM_RESCAN_VALUES, CLAP_PARAM_RESCAN_VALUES);

        ((*plugin).destroy.unwrap())(plugin);
    }
}

#[test]
fn default_inst_id_is_xl7_and_record_live_param_upserts_chunk() {
    let chunk = new_default_chunk();
    assert_eq!(chunk.inst_id, "xl7");

    let field = BridgeChunkField::default();
    let mut empty_inst = new_default_chunk();
    empty_inst.inst_id.clear();
    field.set(empty_inst);
    assert_eq!(field.snapshot().inst_id, "xl7");

    field.record_live_param(1, "18", 96, Some((2, 96.0 / 127.0)));
    field.record_live_param(1, "10", 128, Some((0, 128.0 / 255.0)));
    field.record_live_param(2, "19", 42, None);

    let snap = field.snapshot();
    assert_eq!(snap.parts.len(), 2);
    let p1 = snap.parts.iter().find(|p| p.part == 1).unwrap();
    assert_eq!(p1.values.get("18"), Some(&serde_json::json!(96)));
    assert_eq!(p1.values.get("10"), Some(&serde_json::json!(128)));
    let p2 = snap.parts.iter().find(|p| p.part == 2).unwrap();
    assert_eq!(p2.values.get("19"), Some(&serde_json::json!(42)));
    assert!((snap.slot_values[&2] - 96.0 / 127.0).abs() < 1e-6);
    assert!((snap.slot_values[&0] - 128.0 / 255.0).abs() < 1e-6);
    assert!(!snap.slot_values.contains_key(&3));
}

#[test]
fn welcome_resolves_legacy_inst_id_hydrates_state_and_replays_on_reload() {
    let listener = TcpListener::bind("127.0.0.1:0").expect("bind mock hub");
    let port = listener.local_addr().unwrap().port();
    let ws_url = format!("ws://127.0.0.1:{}/v1/ws", port);

    let server_thread = thread::spawn(move || {
        let (stream, _) = listener.accept().expect("accept bridge");
        stream.set_read_timeout(Some(Duration::from_secs(3))).unwrap();
        let mut ws = tungstenite::accept(stream).expect("ws handshake");

        // 1. Read Hello.
        match ws.read().expect("read hello") {
            Message::Text(t) => {
                let env: WireEnvelope = serde_json::from_str(&t).expect("parse hello");
                assert!(matches!(env.message, WireMessage::Hello { .. }));
            }
            other => panic!("expected hello text, got {:?}", other),
        }

        // 2. Reply with Welcome advertising inst_id = "xl7" while Bridge starts with "xl7-main".
        let welcome = WireEnvelope::new(
            None,
            WireMessage::Welcome {
                hub_id: "mock-hub".to_string(),
                client_id: "c-002".to_string(),
                ui_bundle_hash: "sha256:test".to_string(),
                instruments: vec![InstrumentSummary {
                    inst_id: "xl7".to_string(),
                    inst_slot: 2,
                    profile_id: "emu.xl7_command_station".to_string(),
                    schema_hash: "sha256:schema".to_string(),
                    display_name: "E-MU XL-7".to_string(),
                    two_way: true,
                    online: true,
                    readiness: Default::default(),
                    parameter_count: 0,
                }],
            },
        );
        ws.send(Message::Text(serde_json::to_string(&welcome).unwrap().into()))
            .unwrap();

        // 3. Assert all handshake messages use resolved inst_id == "xl7".
        let mut saw_claim = false;
        let mut saw_map = false;
        let mut saw_recall = false;
        let mut saw_transport = false;
        let mut saw_subscribe = false;

        for _ in 0..5 {
            match ws.read().expect("read handshake msg") {
                Message::Text(t) => {
                    let env: WireEnvelope = serde_json::from_str(&t).expect("parse json");
                    match env.message {
                        WireMessage::PartClaim { inst_id, .. } => {
                            assert_eq!(inst_id, "xl7");
                            saw_claim = true;
                        }
                        WireMessage::AutomationMapUpdate { inst_id, .. } => {
                            assert_eq!(inst_id, "xl7");
                            saw_map = true;
                        }
                        WireMessage::RecallSnapshot { inst_id, .. } => {
                            assert_eq!(inst_id, "xl7");
                            saw_recall = true;
                        }
                        WireMessage::TransportState { inst_id, .. } => {
                            assert_eq!(inst_id, "xl7");
                            saw_transport = true;
                        }
                        WireMessage::Subscribe {
                            inst_id,
                            parts,
                            follow_hw_touch,
                        } => {
                            assert_eq!(inst_id, "xl7");
                            assert_eq!(parts, SubscribeParts::All("all".to_string()));
                            assert!(!follow_hw_touch);
                            saw_subscribe = true;
                        }
                        other => panic!("unexpected handshake message: {:?}", other),
                    }
                }
                other => panic!("expected text handshake message, got {:?}", other),
            }
        }
        assert!(saw_claim, "missing part_claim");
        assert!(saw_map, "missing automation_map_update");
        assert!(saw_recall, "missing recall_snapshot");
        assert!(saw_transport, "missing transport_state");
        assert!(saw_subscribe, "missing subscribe");

        // 4. Send StateSnapshot (mapped param 10 = 128 + unmapped param 999 = 42).
        let state_snap = WireEnvelope::new(
            None,
            WireMessage::StateSnapshot {
                inst_id: "xl7".to_string(),
                inst_slot: 2,
                schema_hash: "sha256:schema".to_string(),
                rev: 1,
                confirmed: true,
                transport_playing: false,
                active_presets: BTreeMap::new(),
                daw_ownership: BTreeMap::new(),
                values: BTreeMap::from([(
                    "1".to_string(),
                    BTreeMap::from([
                        ("10".to_string(), serde_json::json!(128)),
                        ("999".to_string(), serde_json::json!(42)),
                    ]),
                )]),
                hw_ghost_values: BTreeMap::new(),
            },
        );
        ws.send(Message::Text(serde_json::to_string(&state_snap).unwrap().into()))
            .unwrap();

        // 5. Send 0x53 0x02 ParamDelta on param_index = 18 (Quick Edit A, slot 2, 0..127) = 96.
        let delta = BinaryFrame {
            frame_type: BinaryFrameType::ParamDelta,
            inst_slot: 2,
            part: 1,
            param_index: 18,
            raw_value: 96,
            rev: 2,
        };
        ws.send(Message::Binary(delta.encode(BinaryEncoding::U16Le).unwrap().to_vec().into()))
            .unwrap();

        // 6. Wait for re-sent handshake (triggered by ChunkReloaded) and verify RecallSnapshot
        //    carries param_index = 18 (value 96) and param_index = 10 (value 128).
        let mut saw_replayed_recall = false;
        let mut saw_replayed_subscribe = false;
        for _ in 0..8 {
            match ws.read().expect("read replayed handshake") {
                Message::Text(t) => {
                    let env: WireEnvelope = serde_json::from_str(&t).expect("parse json");
                    match env.message {
                        WireMessage::PartClaim { inst_id, .. }
                        | WireMessage::AutomationMapUpdate { inst_id, .. }
                        | WireMessage::TransportState { inst_id, .. } => {
                            assert_eq!(inst_id, "xl7");
                        }
                        WireMessage::RecallSnapshot { inst_id, parts, .. } => {
                            assert_eq!(inst_id, "xl7");
                            let p1 = parts.iter().find(|p| p.part == 1).expect("part 1 present");
                            assert_eq!(p1.values.get("18"), Some(&serde_json::json!(96)));
                            assert_eq!(p1.values.get("10"), Some(&serde_json::json!(128)));
                            assert_eq!(p1.values.get("999"), Some(&serde_json::json!(42)));
                            saw_replayed_recall = true;
                        }
                        WireMessage::Subscribe { inst_id, .. } => {
                            assert_eq!(inst_id, "xl7");
                            saw_replayed_subscribe = true;
                            break;
                        }
                        _ => {}
                    }
                }
                other => panic!("expected text message during replay, got {:?}", other),
            }
        }
        assert!(saw_replayed_recall, "missing replayed recall_snapshot");
        assert!(saw_replayed_subscribe, "missing replayed subscribe");

        thread::sleep(Duration::from_millis(50));
        let _ = ws.close(None);
    });

    // Legacy chunk with old inst_id = "xl7-main".
    let mut legacy_chunk = new_default_chunk();
    legacy_chunk.project_key = "proj-legacy-migration".to_string();
    legacy_chunk.inst_id = "xl7-main".to_string();
    let chunk_field = Arc::new(BridgeChunkField::new(legacy_chunk));
    let mappings = Arc::new(SlotMappingTable::new());
    let mut queues = RtQueuePair::new(RT_QUEUE_CAPACITY);

    let mut handle = WsThreadHandle::spawn(
        BridgeWsConfig {
            ws_url,
            token_path: None,
            explicit_token: Some("test-secret-token".to_string()),
            client_name: "Test Bridge Legacy".to_string(),
            reconnect_initial: Duration::from_millis(50),
            reconnect_max: Duration::from_millis(200),
            io_poll_timeout: Duration::from_millis(10),
            ..BridgeWsConfig::default()
        },
        Arc::clone(&chunk_field),
        Arc::clone(&mappings),
        queues.audio_rx,
        queues.ws_tx,
    );

    // Wait for StateSnapshot + ParamDelta to hydrate both chunk.parts and mappings.remote_norm.
    let mut hydrated = false;
    for _ in 0..100 {
        let snap = chunk_field.snapshot();
        let p1_has_18 = snap
            .parts
            .iter()
            .find(|p| p.part == 1)
            .and_then(|p| p.values.get("18"))
            == Some(&serde_json::json!(96));
        let p1_has_10 = snap
            .parts
            .iter()
            .find(|p| p.part == 1)
            .and_then(|p| p.values.get("10"))
            == Some(&serde_json::json!(128));
        if snap.inst_id == "xl7" && p1_has_18 && p1_has_10 {
            hydrated = true;
            break;
        }
        thread::sleep(Duration::from_millis(10));
    }
    assert!(hydrated, "chunk did not resolve inst_id=xl7 and hydrate StateSnapshot/ParamDelta");

    let snap = chunk_field.snapshot();
    assert_eq!(snap.inst_id, "xl7");
    let p1 = snap.parts.iter().find(|p| p.part == 1).unwrap();
    assert_eq!(p1.values.get("999"), Some(&serde_json::json!(42)));
    assert!((mappings.remote_norm(0) - raw_to_normalized(128, 0, 255)).abs() < 1e-6);
    assert!((mappings.remote_norm(2) - raw_to_normalized(96, 0, 127)).abs() < 1e-6);
    assert!((snap.slot_values[&2] - raw_to_normalized(96, 0, 127)).abs() < 1e-6);

    // Drain ws_rx just to confirm ParamDelta arrived cleanly on slot 2 / param_index 18.
    let mut saw_knob_a_event = false;
    while let Ok(evt) = queues.ws_rx.pop() {
        if let WsToAudioEvent::RemoteParamValue {
            slot,
            param_index,
            raw_value,
            ..
        } = evt
            && slot == 2
            && param_index == 18
            && raw_value == 96
        {
            saw_knob_a_event = true;
        }
    }
    assert!(saw_knob_a_event, "expected RemoteParamValue for param_index 18");

    // Trigger re-handshake (simulating chunk reload / reconnect).
    queues
        .audio_tx
        .push(AudioToWsEvent::ChunkReloaded { generation: 1 })
        .unwrap();

    server_thread.join().expect("mock hub exited cleanly");
    handle.stop();
}

#[test]
fn hub_url_persists_backward_compatibly_and_drives_lan_connection() {
    // 1. Default chunk initializes hub_url to ws://127.0.0.1:48100/v1/ws.
    let def = new_default_chunk();
    assert_eq!(def.hub_url.as_deref(), Some(DEFAULT_WS_URL));
    assert_eq!(def.effective_hub_url(), DEFAULT_WS_URL);

    // 2. Legacy chunk JSON without `hub_url` deserializes cleanly and falls back to DEFAULT_WS_URL.
    let legacy_json = r#"{
        "schema": "synthmod.chunk/v1",
        "project_key": "proj-legacy-no-url",
        "inst_id": "xl7",
        "mode": "multi",
        "bridge_label": "SynthMod Bridge",
        "tier": "tier1_multi_macro"
    }"#;
    let decoded_legacy: PluginChunkV1 =
        serde_json::from_str(legacy_json).expect("legacy chunk without hub_url must deserialize");
    assert_eq!(decoded_legacy.hub_url, None);
    assert_eq!(decoded_legacy.effective_hub_url(), DEFAULT_WS_URL);

    let field = Arc::new(BridgeChunkField::default());
    let params = SynthModParams::new(Arc::clone(&field));
    field.set(decoded_legacy);
    assert_eq!(field.snapshot().hub_url.as_deref(), Some(DEFAULT_WS_URL));

    // 3. Custom LAN `hub_url` round-trips through serialize_fields/deserialize_fields AND connects!
    let listener = TcpListener::bind("127.0.0.1:0").expect("bind mock LAN hub");
    let lan_port = listener.local_addr().unwrap().port();
    let lan_url = format!("ws://127.0.0.1:{}/v1/ws", lan_port);

    let mut lan_chunk = new_default_chunk();
    lan_chunk.project_key = "proj-lan-hub".to_string();
    lan_chunk.hub_url = Some(lan_url.clone());
    field.set(lan_chunk);

    let serialized = params.serialize_fields();
    let params2 = SynthModParams::new(Arc::new(BridgeChunkField::default()));
    params2.deserialize_fields(&serialized);
    assert_eq!(params2.chunk.snapshot().hub_url.as_deref(), Some(lan_url.as_str()));

    let server_thread = thread::spawn(move || {
        let (stream, _) = listener.accept().expect("accept bridge via chunk.hub_url");
        stream.set_read_timeout(Some(Duration::from_secs(3))).unwrap();
        let mut ws = tungstenite::accept(stream).expect("ws handshake");
        match ws.read().expect("read hello") {
            Message::Text(t) => {
                let env: WireEnvelope = serde_json::from_str(&t).unwrap();
                assert!(matches!(env.message, WireMessage::Hello { .. }));
            }
            other => panic!("expected Hello, got {other:?}"),
        }
        let _ = ws.close(None);
    });

    // Keep BridgeWsConfig.ws_url at DEFAULT_WS_URL (:48100) so connection MUST use chunk.hub_url!
    let mut bridge = SynthModBridge::with_ws_config(
        BridgeWsConfig {
            ws_url: DEFAULT_WS_URL.to_string(),
            token_path: None,
            explicit_token: Some("lan-token".to_string()),
            client_name: "LAN Bridge".to_string(),
            reconnect_initial: Duration::from_millis(40),
            reconnect_max: Duration::from_millis(120),
            io_poll_timeout: Duration::from_millis(10),
            ..BridgeWsConfig::default()
        },
        params2.chunk.snapshot(),
    );
    let mut l = [0.0f32; 4];
    let mut r = [0.0f32; 4];
    bridge.process_stereo_passthrough_samples(&mut l, &mut r);

    server_thread.join().expect("LAN mock hub received connection via chunk.hub_url");
}

#[test]
fn gesture_begin_end_and_inbound_ws_to_audio_writeback_roundtrip() {
    let listener = TcpListener::bind("127.0.0.1:0").expect("bind mock hub");
    let port = listener.local_addr().unwrap().port();
    let ws_url = format!("ws://127.0.0.1:{}/v1/ws", port);

    let server_thread = thread::spawn(move || {
        let (stream, _) = listener.accept().expect("accept bridge");
        stream.set_read_timeout(Some(Duration::from_secs(4))).unwrap();
        let mut ws = tungstenite::accept(stream).expect("ws handshake");

        // 1. Read Hello and reply Welcome (inst_slot = 1).
        let _ = ws.read().expect("read hello");
        let welcome = WireEnvelope::new(
            None,
            WireMessage::Welcome {
                hub_id: "mock-hub".to_string(),
                client_id: "c-gesture".to_string(),
                ui_bundle_hash: "sha256:test".to_string(),
                instruments: vec![InstrumentSummary {
                    inst_id: "xl7".to_string(),
                    inst_slot: 1,
                    profile_id: "emu.xl7_command_station".to_string(),
                    schema_hash: "sha256:schema".to_string(),
                    display_name: "E-MU XL-7".to_string(),
                    two_way: true,
                    online: true,
                    readiness: Default::default(),
                    parameter_count: 736,
                }],
            },
        );
        ws.send(Message::Text(serde_json::to_string(&welcome).unwrap().into()))
            .unwrap();

        // Drain the 5 initial handshake frames.
        for _ in 0..5 {
            let _ = ws.read().expect("read handshake");
        }

        // 2. Push remote GestureBegin + 0x53 ParamDelta (slot 1, Filter Reso index 11 = 96) + GestureEnd
        //    from Hub -> Bridge, verifying process() drains WsToAudioEvent and does NOT echo ParamSet back!
        let remote_begin = WireEnvelope::new(
            None,
            WireMessage::GestureBegin {
                inst_id: "xl7".to_string(),
                part: 1,
                param_id: "layer1.filter.resonance".to_string(),
            },
        );
        ws.send(Message::Text(serde_json::to_string(&remote_begin).unwrap().into()))
            .unwrap();

        let delta = BinaryFrame {
            frame_type: BinaryFrameType::ParamDelta,
            inst_slot: 1,
            part: 1,
            param_index: 11,
            raw_value: 96,
            rev: 3,
        };
        ws.send(Message::Binary(
            delta.encode(BinaryEncoding::U16Le).unwrap().to_vec().into(),
        ))
        .unwrap();

        let remote_end = WireEnvelope::new(
            None,
            WireMessage::GestureEnd {
                inst_id: "xl7".to_string(),
                part: 1,
                param_id: "layer1.filter.resonance".to_string(),
                final_value: serde_json::json!(96),
            },
        );
        ws.send(Message::Text(serde_json::to_string(&remote_end).unwrap().into()))
            .unwrap();

        // 3. Expect GestureBegin -> 0x53 ParamSet -> GestureEnd from Bridge when DAW automates slot 0!
        let mut saw_gbegin = false;
        let mut saw_param_set = false;
        let mut saw_gend = false;

        for _ in 0..16 {
            match ws.read().expect("read gesture sequence") {
                Message::Text(t) => {
                    let env: WireEnvelope = serde_json::from_str(&t).unwrap();
                    match env.message {
                        WireMessage::GestureBegin {
                            inst_id,
                            part,
                            param_id,
                        } => {
                            assert_eq!(inst_id, "xl7");
                            assert_eq!(part, 1);
                            assert_eq!(param_id, "layer1.filter.cutoff");
                            saw_gbegin = true;
                        }
                        WireMessage::GestureEnd {
                            inst_id,
                            part,
                            param_id,
                            final_value,
                        } => {
                            assert_eq!(inst_id, "xl7");
                            assert_eq!(part, 1);
                            assert_eq!(param_id, "layer1.filter.cutoff");
                            assert_eq!(final_value, serde_json::json!(200));
                            saw_gend = true;
                            break;
                        }
                        _ => {}
                    }
                }
                Message::Binary(b) => {
                    let frame = BinaryFrame::decode(&b, BinaryEncoding::U16Le).unwrap();
                    assert_eq!(frame.frame_type, BinaryFrameType::ParamSet);
                    assert_eq!(frame.param_index, 10, "inbound slot 1 write-back must NOT echo!");
                    assert_eq!(frame.raw_value, 200);
                    saw_param_set = true;
                }
                _ => {}
            }
        }

        assert!(saw_gbegin, "expected GestureBegin over WS");
        assert!(saw_param_set, "expected 0x53 ParamSet over WS");
        assert!(saw_gend, "expected GestureEnd over WS");
        let _ = ws.close(None);
    });

    let mut chunk = new_default_chunk();
    chunk.hub_url = Some(ws_url.clone());
    let mut bridge = SynthModBridge::with_ws_config(
        BridgeWsConfig {
            ws_url,
            token_path: None,
            explicit_token: Some("gesture-token".to_string()),
            client_name: "Gesture Bridge".to_string(),
            reconnect_initial: Duration::from_millis(40),
            reconnect_max: Duration::from_millis(120),
            io_poll_timeout: Duration::from_millis(10),
            ..BridgeWsConfig::default()
        },
        chunk,
    );

    let mut l = [0.0f32; 16];
    let mut r = [0.0f32; 16];

    // Wait for Welcome + inbound ParamDelta (slot 1 = 96 / 127) and drain via process()!
    let expected_norm = raw_to_normalized(96, 0, 127);
    let mut applied = false;
    for _ in 0..120 {
        bridge.process_stereo_passthrough_samples(&mut l, &mut r);
        if bridge.slot_mappings().get(0).inst_slot == 1
            && (bridge.synth_params().slot_normalized(1) - expected_norm).abs() < 1e-5
            && !bridge.synth_params().is_remote_gesture_active(1)
        {
            applied = true;
            break;
        }
        thread::sleep(Duration::from_millis(10));
    }
    assert!(
        applied,
        "inbound WsToAudioEvent did not update atomic slot 1 normalized value in process()"
    );
    assert!(bridge.inbound_events_processed() >= 3);

    // Simulate DAW automation sweep on slot 0 (`layer1.filter.cutoff`, 0..255 -> 200),
    // then run `GESTURE_RELEASE_BLOCKS` steady process cycles to auto-release GestureEnd!
    bridge
        .synth_params()
        .set_slot_normalized_atomic(0, raw_to_normalized(200, 0, 255));
    for _ in 0..(GESTURE_RELEASE_BLOCKS + 2) {
        bridge.process_stereo_passthrough_samples(&mut l, &mut r);
    }

    server_thread.join().expect("mock hub verified GestureBegin + ParamSet + GestureEnd");
}

#[test]
fn welcome_hydrates_profile_driven_macros_for_non_xl7_synth() {
    let repo_root = std::path::Path::new(env!("CARGO_MANIFEST_DIR"))
        .parent()
        .unwrap()
        .parent()
        .unwrap();
    let ms2000 = Profile::load_from_path(&repo_root.join("profiles/korg_ms2000.synth.yaml"))
        .expect("korg_ms2000.synth.yaml must load");
    let ms2000_schema = ms2000.to_compiled_schema();

    let listener = TcpListener::bind("127.0.0.1:0").expect("bind mock hub");
    let port = listener.local_addr().unwrap().port();
    let ws_url = format!("ws://127.0.0.1:{}/v1/ws", port);

    let server_thread = thread::spawn(move || {
        let (stream, _) = listener.accept().expect("accept bridge");
        stream.set_read_timeout(Some(Duration::from_secs(3))).unwrap();
        let mut ws = tungstenite::accept(stream).expect("ws handshake");
        let _ = ws.read().expect("read hello");

        let welcome = WireEnvelope::new(
            None,
            WireMessage::Welcome {
                hub_id: "mock-hub".to_string(),
                client_id: "c-ms2000".to_string(),
                ui_bundle_hash: "sha256:test".to_string(),
                instruments: vec![InstrumentSummary {
                    inst_id: "ms2000".to_string(),
                    inst_slot: 0,
                    profile_id: "korg.ms2000".to_string(),
                    schema_hash: ms2000_schema.schema_hash.clone(),
                    display_name: "Korg MS2000".to_string(),
                    two_way: true,
                    online: true,
                    readiness: Default::default(),
                    parameter_count: ms2000_schema.parameters.len(),
                }],
            },
        );
        ws.send(Message::Text(serde_json::to_string(&welcome).unwrap().into()))
            .unwrap();

        let mut saw_hydrated_map = false;
        for _ in 0..5 {
            if let Message::Text(t) = ws.read().expect("read handshake") {
                let env: WireEnvelope = serde_json::from_str(&t).unwrap();
                if let WireMessage::AutomationMapUpdate { inst_id, slots, .. } = env.message {
                    assert_eq!(inst_id, "ms2000");
                    assert_eq!(slots.len(), 128);
                    assert_ne!(
                        slots[0].param_id, "layer1.filter.cutoff",
                        "MS2000 Welcome must replace XL-7 default fixed macro map"
                    );
                    assert!(!slots[0].param_id.is_empty());
                    assert!(!slots[0].host_label.is_empty());
                    saw_hydrated_map = true;
                }
            }
        }
        assert!(saw_hydrated_map, "expected hydrated AutomationMapUpdate for korg.ms2000");
        let _ = ws.close(None);
    });

    let mut preloaded = BTreeMap::new();
    preloaded.insert("korg.ms2000".to_string(), ms2000.to_compiled_schema());

    let mut chunk = new_default_chunk();
    chunk.inst_id = "ms2000".to_string();
    let chunk_field = Arc::new(BridgeChunkField::new(chunk));
    let mappings = Arc::new(SlotMappingTable::new());
    let queues = RtQueuePair::new(RT_QUEUE_CAPACITY);

    let mut handle = WsThreadHandle::spawn(
        BridgeWsConfig {
            ws_url,
            token_path: None,
            explicit_token: Some("ms2000-token".to_string()),
            client_name: "MS2000 Bridge".to_string(),
            reconnect_initial: Duration::from_millis(40),
            reconnect_max: Duration::from_millis(120),
            io_poll_timeout: Duration::from_millis(10),
            preloaded_schemas: preloaded,
        },
        Arc::clone(&chunk_field),
        Arc::clone(&mappings),
        queues.audio_rx,
        queues.ws_tx,
    );

    server_thread.join().expect("mock hub verified MS2000 macro hydration");
    handle.stop();

    let snap = chunk_field.snapshot();
    assert_eq!(snap.inst_id, "ms2000");
    assert_ne!(snap.automation_map[0].param_id, "layer1.filter.cutoff");
    assert!(mappings.get(0).mapped);
}
