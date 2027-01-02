//! Integration tests for `patchscreen-bridge`:
//! - 128 static automation slots (32 canonical XL-7 macros + 96 `User Macro 1..96`)
//! - `patchscreen.chunk/v1` JSON persistence round-trip & generation bump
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
use patchscreen_bridge::params::{FIXED_MACROS, FIXED_MACRO_COUNT, PERSIST_CHUNK_KEY, SLOT_COUNT, PatchScreenParams, USER_MACRO_COUNT};
use patchscreen_bridge::rt_queue::{
    normalized_to_raw, raw_to_normalized, AudioToWsEvent, RtQueuePair, SlotMappingTable,
    WsToAudioEvent, RT_QUEUE_CAPACITY,
};
use patchscreen_bridge::state::{new_default_chunk, BridgeChunkField, PluginChunkV1};
use patchscreen_bridge::ws_thread::{BridgeWsConfig, WsThreadHandle, DEFAULT_WS_URL};
use patchscreen_bridge::{PatchScreenBridge, GESTURE_RELEASE_BLOCKS};
use patchscreen_core::profile::{BinaryEncoding, Profile};
use patchscreen_core::wire::{
    BinaryFrame, BinaryFrameType, ClaimMode, ClientKind, InstrumentSummary,
    RecallPartState, RecallTier, SubscribeParts, WireEnvelope, WireMessage, PLUGIN_CHUNK_SCHEMA,
};
use tungstenite::Message;

#[test]
fn params_expose_128_static_slots_with_xl7_names() {
    let params = PatchScreenParams::default();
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
    let params = PatchScreenParams::new(Arc::clone(&field));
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

    let params2 = PatchScreenParams::new(Arc::new(BridgeChunkField::default()));
    params2.deserialize_fields(&serialized);
    assert_eq!(params2.chunk.generation(), 1);
    assert!(params2.chunk.take_rescan_needed());
    assert_eq!(params2.chunk.snapshot().project_key, "proj-test-1234");
}

#[test]
fn stereo_passthrough_preserves_samples_exactly() {
    let mut bridge = PatchScreenBridge::default();
    let orig_l: [f32; 8] = [0.0, 0.25, -0.5, 0.75, -1.0, 0.123, -0.456, 0.999];
    let orig_r: [f32; 8] = [-0.1, 0.2, -0.3, 0.4, -0.5, 0.6, -0.7, 0.8];
    let mut l = orig_l;
    let mut r = orig_r;

    for _ in 0..1000 {
        bridge.process_stereo_passthrough_samples(&mut l, &mut r);
    }

    assert_eq!(l, orig_l);
    assert_eq!(r, orig_r);
    assert_eq!(PatchScreenBridge::AUDIO_IO_LAYOUTS.len(), 1);
    assert_eq!(
        PatchScreenBridge::AUDIO_IO_LAYOUTS[0]
            .main_input_channels
            .unwrap()
            .get(),
        2
    );
    assert_eq!(
        PatchScreenBridge::AUDIO_IO_LAYOUTS[0]
            .main_output_channels
            .unwrap()
            .get(),
        2
    );
}

#[test]
fn rtrb_and_mock_sync_ws_handshake_and_binary_roundtrip() {
    // Bind ephemeral localhost TCP listener acting as a mock PatchScreen Hub.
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
    use patchscreen_bridge::{clap_entry, CLAP_PARAM_RESCAN_VALUES};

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
        let plugin = patchscreen_bridge::with_default_explicit_token(
            "clap-writeback-test-token",
            || ((*factory).create_plugin.unwrap())(factory, &host, (*desc).id),
        );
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
fn local_hub_token_is_only_offered_to_loopback_hubs() {
    use patchscreen_bridge::ws_thread::{
        is_loopback_host, remote_hub_token_path, token_path_for_hub_url,
    };
    use std::path::{Path, PathBuf};

    let local = Path::new("/home/studio/.patchscreen/hub.token");

    // Loopback Hubs (any port) get the local Hub token file.
    for url in [
        DEFAULT_WS_URL,
        "ws://localhost:48100/v1/ws",
        "ws://LOCALHOST:9/v1/ws",
        "ws://127.0.0.2:48100/v1/ws",
        "ws://[::1]:48100/v1/ws",
    ] {
        assert_eq!(
            token_path_for_hub_url(local, url).as_deref(),
            Some(local),
            "loopback url {url} must use hub.token"
        );
    }

    // A Hub named by a project file on another machine never gets hub.token: it gets the
    // per-host file the user created for it, or nothing.
    assert_eq!(
        token_path_for_hub_url(local, "ws://192.168.1.50:48100/v1/ws"),
        Some(PathBuf::from("/home/studio/.patchscreen/hubs/192.168.1.50.token"))
    );
    assert_eq!(
        token_path_for_hub_url(local, "ws://Studio-Mac.local:48100/v1/ws"),
        Some(PathBuf::from("/home/studio/.patchscreen/hubs/studio-mac.local.token"))
    );
    assert_eq!(
        token_path_for_hub_url(local, "ws://[fd00::1]:48100/v1/ws"),
        Some(PathBuf::from("/home/studio/.patchscreen/hubs/fd00__1.token"))
    );
    for url in [
        "ws://203.0.113.9/v1/ws",
        "ws://127.0.0.1.attacker.example:48100/v1/ws",
        "ws://localhost.attacker.example/v1/ws",
    ] {
        let chosen = token_path_for_hub_url(local, url).expect("remote host maps to a hubs/ file");
        assert_ne!(chosen.as_path(), local, "{url} must not receive hub.token");
        assert!(chosen.starts_with("/home/studio/.patchscreen/hubs"));
    }

    // Hosts can never escape the hubs/ directory, and unusable hosts map to no file at all.
    assert_eq!(
        remote_hub_token_path(local, "a/../../etc"),
        Some(PathBuf::from("/home/studio/.patchscreen/hubs/a_.._.._etc.token"))
    );
    assert_eq!(remote_hub_token_path(local, ".."), None);
    assert_eq!(remote_hub_token_path(local, ""), None);
    assert_eq!(token_path_for_hub_url(local, "wss://192.168.1.50/v1/ws"), None);
    assert_eq!(token_path_for_hub_url(local, "http://127.0.0.1:48100"), None);

    assert!(is_loopback_host("127.0.0.1") && is_loopback_host("::1") && is_loopback_host("localhost"));
    assert!(!is_loopback_host("0.0.0.0") && !is_loopback_host("192.168.1.50"));
}

/// Mock listener for the file-token tests: answers `GET /v1/hub/proof` with `proof_for(nonce)`
/// and reports what else arrives. Returns the `hello.token` it received, if any, within `window`.
fn run_proof_mock_hub(
    listener: TcpListener,
    window: Duration,
    proof_for: impl Fn(&str) -> String,
) -> Option<String> {
    use std::io::{Read, Write};
    listener.set_nonblocking(true).unwrap();
    let deadline = std::time::Instant::now() + window;
    while std::time::Instant::now() < deadline {
        let (mut stream, _) = match listener.accept() {
            Ok(conn) => conn,
            Err(_) => {
                thread::sleep(Duration::from_millis(5));
                continue;
            }
        };
        stream.set_nonblocking(false).unwrap();
        stream.set_read_timeout(Some(Duration::from_secs(2))).unwrap();
        let mut peek = [0u8; 20];
        let n = stream.peek(&mut peek).unwrap_or(0);
        if peek[..n].starts_with(b"GET /v1/hub/proof") {
            let mut req = Vec::new();
            let mut byte = [0u8; 1];
            while !req.ends_with(b"\r\n\r\n") && stream.read(&mut byte).unwrap_or(0) == 1 {
                req.push(byte[0]);
            }
            let req = String::from_utf8_lossy(&req).to_string();
            let nonce = req
                .split_once("nonce=")
                .map(|(_, rest)| rest.split([' ', '&']).next().unwrap_or("").to_string())
                .unwrap_or_default();
            let body = format!("{{\"alg\":\"hmac-sha256\",\"proof\":\"{}\"}}", proof_for(&nonce));
            let resp = format!(
                "HTTP/1.1 200 OK\r\nContent-Type: application/json\r\nContent-Length: {}\r\nConnection: close\r\n\r\n{body}",
                body.len()
            );
            let _ = stream.write_all(resp.as_bytes());
            continue;
        }
        // Anything else is the WebSocket upgrade carrying `hello`.
        let mut ws = tungstenite::accept(stream).expect("ws handshake");
        if let Ok(Message::Text(t)) = ws.read() {
            let env: WireEnvelope = serde_json::from_str(&t).unwrap();
            if let WireMessage::Hello { token, .. } = env.message {
                return Some(token);
            }
        }
        return None;
    }
    None
}

#[test]
fn file_token_is_sent_only_after_the_listener_proves_it_is_the_hub() {
    use patchscreen_core::hub_proof::hub_proof_hex;

    let dir = std::env::temp_dir().join(format!(
        "patchscreen-bridge-proof-{}-{:?}",
        std::process::id(),
        thread::current().id()
    ));
    std::fs::create_dir_all(&dir).unwrap();
    let token_path = dir.join("hub.token");
    let real_token = "5ec2e7".repeat(10);
    std::fs::write(&token_path, format!("{real_token}\n")).unwrap();
    #[cfg(unix)]
    {
        use std::os::unix::fs::PermissionsExt;
        std::fs::set_permissions(&token_path, std::fs::Permissions::from_mode(0o600)).unwrap();
    }

    let start_bridge = |ws_url: String| {
        let queues = RtQueuePair::new(RT_QUEUE_CAPACITY);
        let handle = WsThreadHandle::spawn(
            BridgeWsConfig {
                ws_url,
                token_path: Some(token_path.clone()),
                explicit_token: None,
                client_name: "Proof Bridge".to_string(),
                reconnect_initial: Duration::from_millis(20),
                reconnect_max: Duration::from_millis(60),
                io_poll_timeout: Duration::from_millis(10),
                ..BridgeWsConfig::default()
            },
            Arc::new(BridgeChunkField::default()),
            Arc::new(SlotMappingTable::default()),
            queues.audio_rx,
            queues.ws_tx,
        );
        (handle, queues.audio_tx, queues.ws_rx)
    };

    // 1. A program squatting the Hub port answers the challenge without knowing the token:
    //    the bridge keeps challenging but never opens the WebSocket, so `hello.token` never leaves.
    let squatter = TcpListener::bind("127.0.0.1:0").unwrap();
    let squat_url = format!("ws://127.0.0.1:{}/v1/ws", squatter.local_addr().unwrap().port());
    let bridge = start_bridge(squat_url);
    let leaked = run_proof_mock_hub(squatter, Duration::from_millis(700), |nonce| {
        hub_proof_hex(&"0".repeat(64), nonce).unwrap_or_else(|| "0".repeat(64))
    });
    drop(bridge);
    assert_eq!(leaked, None, "token must not be sent to a listener that failed the proof");

    // 2. The genuine Hub (knows the token) passes, and only then receives `hello` with it.
    let hub = TcpListener::bind("127.0.0.1:0").unwrap();
    let hub_url = format!("ws://127.0.0.1:{}/v1/ws", hub.local_addr().unwrap().port());
    let bridge = start_bridge(hub_url);
    let token_for_hub = real_token.clone();
    let received = run_proof_mock_hub(hub, Duration::from_secs(5), move |nonce| {
        hub_proof_hex(&token_for_hub, nonce).expect("bridge sends a well-formed nonce")
    });
    drop(bridge);
    assert_eq!(received.as_deref(), Some(real_token.as_str()));

    let _ = std::fs::remove_dir_all(&dir);
}

#[test]
fn hub_url_persists_backward_compatibly_and_drives_lan_connection() {
    // 1. Default chunk initializes hub_url to ws://127.0.0.1:48100/v1/ws.
    let def = new_default_chunk();
    assert_eq!(def.hub_url.as_deref(), Some(DEFAULT_WS_URL));
    assert_eq!(def.effective_hub_url(), DEFAULT_WS_URL);

    // 2. Legacy chunk JSON without `hub_url` deserializes cleanly and falls back to DEFAULT_WS_URL.
    let legacy_json = r#"{
        "schema": "patchscreen.chunk/v1",
        "project_key": "proj-legacy-no-url",
        "inst_id": "xl7",
        "mode": "multi",
        "bridge_label": "PatchScreen Bridge",
        "tier": "tier1_multi_macro"
    }"#;
    let decoded_legacy: PluginChunkV1 =
        serde_json::from_str(legacy_json).expect("legacy chunk without hub_url must deserialize");
    assert_eq!(decoded_legacy.hub_url, None);
    assert_eq!(decoded_legacy.effective_hub_url(), DEFAULT_WS_URL);

    let field = Arc::new(BridgeChunkField::default());
    let params = PatchScreenParams::new(Arc::clone(&field));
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
    let params2 = PatchScreenParams::new(Arc::new(BridgeChunkField::default()));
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
    let mut bridge = PatchScreenBridge::with_ws_config(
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
    let mut bridge = PatchScreenBridge::with_ws_config(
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

#[test]
fn windows_token_path_fallback_wss_rejection_and_fast_shutdown() {
    use std::ffi::OsString;
    use std::io::ErrorKind;
    use std::time::Instant;
    use patchscreen_bridge::ws_thread::{parse_ws_host_port, resolve_home_from_vars};

    // 1. Windows USERPROFILE fallback when HOME is unset/empty (#43 P0-2).
    let win_profile = resolve_home_from_vars(
        None,
        Some(OsString::from(r"C:\Users\StudioArtist")),
        Some(OsString::from("C:")),
        Some(OsString::from(r"\Users\Fallback")),
    );
    assert_eq!(
        win_profile.as_deref().and_then(|p| p.to_str()),
        Some(r"C:\Users\StudioArtist")
    );

    // 2. Windows HOMEDRIVE + HOMEPATH fallback when both HOME and USERPROFILE are empty.
    let win_drive_path = resolve_home_from_vars(
        Some(OsString::new()),
        None,
        Some(OsString::from("D:")),
        Some(OsString::from(r"\StudioHome")),
    );
    assert_eq!(
        win_drive_path.as_deref().and_then(|p| p.to_str()),
        Some(r"D:\StudioHome")
    );

    // 3. wss:// is explicitly rejected instead of silently downgrading to plaintext TCP (#43 P2-4).
    let wss_err = parse_ws_host_port("wss://192.168.1.50:48100/v1/ws")
        .expect_err("wss:// must be rejected explicitly");
    assert_eq!(wss_err.kind(), ErrorKind::Unsupported);
    assert_eq!(
        parse_ws_host_port("ws://[fd00::1]:48100/v1/ws").unwrap(),
        ("fd00::1".to_string(), 48100)
    );

    // 4. Active connected WS thread shuts down in < 250 ms even when io_poll_timeout = 2 s (#43 P2-4).
    let listener = TcpListener::bind("127.0.0.1:0").expect("bind mock hub");
    let port = listener.local_addr().unwrap().port();
    let ws_url = format!("ws://127.0.0.1:{port}/v1/ws");

    let server_thread = thread::spawn(move || {
        let (stream, _) = listener.accept().expect("accept bridge");
        stream.set_read_timeout(Some(Duration::from_secs(3))).unwrap();
        let mut ws = tungstenite::accept(stream).expect("ws handshake");
        let _ = ws.read().expect("read hello");
        // Hold connection open idle while client blocks in ws.read() with 2s timeout.
        let _ = ws.read();
    });

    let chunk_field = Arc::new(BridgeChunkField::default());
    let mappings = Arc::new(SlotMappingTable::new());
    let queues = RtQueuePair::new(RT_QUEUE_CAPACITY);
    let mut handle = WsThreadHandle::spawn(
        BridgeWsConfig {
            ws_url,
            token_path: None,
            explicit_token: Some("fast-stop-token".to_string()),
            io_poll_timeout: Duration::from_secs(2),
            ..BridgeWsConfig::default()
        },
        chunk_field,
        Arc::clone(&mappings),
        queues.audio_rx,
        queues.ws_tx,
    );

    for _ in 0..100 {
        if mappings.is_connected() {
            break;
        }
        thread::sleep(Duration::from_millis(10));
    }
    assert!(mappings.is_connected(), "bridge must be connected before stop()");

    let t0 = Instant::now();
    handle.stop();
    let elapsed = t0.elapsed();
    assert!(
        elapsed < Duration::from_millis(300),
        "WsThreadHandle::stop() stalled for {elapsed:?} (expected < 300ms via socket Shutdown::Both)"
    );
    let _ = server_thread.join();
}

#[test]
fn no_false_echo_when_inbound_ws_arrives_during_8_block_gesture_release_window() {
    let mut chunk = new_default_chunk();
    // Offline config (no token) so we control `ws_tx` / `audio_rx` deterministically?
    // Even simpler: use PatchScreenBridge with an ephemeral mock Hub!
    let listener = TcpListener::bind("127.0.0.1:0").expect("bind mock hub");
    let port = listener.local_addr().unwrap().port();
    let ws_url = format!("ws://127.0.0.1:{port}/v1/ws");
    chunk.hub_url = Some(ws_url.clone());

    let server_thread = thread::spawn(move || {
        let (stream, _) = listener.accept().expect("accept bridge");
        stream.set_read_timeout(Some(Duration::from_secs(3))).unwrap();
        let mut ws = tungstenite::accept(stream).expect("ws handshake");
        let _ = ws.read().expect("read hello");
        let welcome = WireEnvelope::new(
            None,
            WireMessage::Welcome {
                hub_id: "mock-hub".to_string(),
                client_id: "c-tail-echo".to_string(),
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
        for _ in 0..5 {
            let _ = ws.read().expect("read handshake");
        }

        // Wait for DAW GestureBegin + 0x53 ParamSet (200) on slot 0 (param_index 10).
        let mut saw_daw_200 = false;
        for _ in 0..6 {
            if let Message::Binary(b) = ws.read().expect("read daw set") {
                let frame = BinaryFrame::decode(&b, BinaryEncoding::U16Le).unwrap();
                if frame.frame_type == BinaryFrameType::ParamSet
                    && frame.param_index == 10
                    && frame.raw_value == 200
                {
                    saw_daw_200 = true;
                    break;
                }
            }
        }
        assert!(saw_daw_200, "expected initial DAW ParamSet=200");

        // Immediately inject a stale inbound ParamDelta(param_index=10, raw_value=64) while DAW's
        // 8-block GESTURE_RELEASE_BLOCKS lease is still active! Bridge must NOT echo 64 back!
        let stale_delta = BinaryFrame {
            frame_type: BinaryFrameType::ParamDelta,
            inst_slot: 1,
            part: 1,
            param_index: 10,
            raw_value: 64,
            rev: 9,
        };
        ws.send(Message::Binary(
            stale_delta.encode(BinaryEncoding::U16Le).unwrap().to_vec().into(),
        ))
        .unwrap();

        // Read until GestureEnd: NO Binary ParamSet(64) may arrive!
        let mut saw_gesture_end = false;
        for _ in 0..8 {
            match ws.read().expect("read until gesture end") {
                Message::Binary(b) => {
                    let frame = BinaryFrame::decode(&b, BinaryEncoding::U16Le).unwrap();
                    panic!(
                        "false feedback echo detected during 8-block release window: {frame:?}"
                    );
                }
                Message::Text(t) => {
                    let env: WireEnvelope = serde_json::from_str(&t).unwrap();
                    if let WireMessage::GestureEnd { final_value, .. } = env.message {
                        assert_eq!(final_value, serde_json::json!(200));
                        saw_gesture_end = true;
                        break;
                    }
                }
                _ => {}
            }
        }
        assert!(saw_gesture_end, "expected clean GestureEnd(200) with zero echo");
        let _ = ws.close(None);
    });

    let mut bridge = PatchScreenBridge::with_ws_config(
        BridgeWsConfig {
            ws_url,
            token_path: None,
            explicit_token: Some("tail-token".to_string()),
            reconnect_initial: Duration::from_millis(30),
            reconnect_max: Duration::from_millis(100),
            io_poll_timeout: Duration::from_millis(10),
            ..BridgeWsConfig::default()
        },
        chunk,
    );
    let mut l = [0.0f32; 16];
    let mut r = [0.0f32; 16];
    for _ in 0..100 {
        bridge.process_stereo_passthrough_samples(&mut l, &mut r);
        if bridge.slot_mappings().get(0).inst_slot == 1 {
            break;
        }
        thread::sleep(Duration::from_millis(10));
    }
    assert_eq!(bridge.slot_mappings().get(0).inst_slot, 1);

    // Trigger DAW automation on slot 0 -> 200 (starts active_gestures[0] = true).
    bridge
        .synth_params()
        .set_slot_normalized_atomic(0, raw_to_normalized(200, 0, 255));
    bridge.process_stereo_passthrough_samples(&mut l, &mut r);

    // Give mock Hub 40 ms to send back stale ParamDelta(64) right inside the 8-block release tail!
    thread::sleep(Duration::from_millis(40));
    for _ in 0..(GESTURE_RELEASE_BLOCKS + 3) {
        bridge.process_stereo_passthrough_samples(&mut l, &mut r);
    }

    server_thread.join().expect("mock hub confirmed zero echo during 8-block release window");
}

#[test]
fn clap_inbound_ws_writeback_updates_float_param_emits_live_events_and_hydrates_xl7_user_macros() {
    use std::ffi::{c_char, c_void, CStr};
    use std::io::{Read, Write};
    use std::sync::atomic::{AtomicU32, Ordering};
    use std::sync::Mutex;
    use nih_plug::wrapper::clap::{
        clap_host, clap_plugin, clap_plugin_factory, CLAP_PLUGIN_FACTORY_ID, CLAP_VERSION,
    };
    use patchscreen_bridge::params::slot_clap_id;
    use patchscreen_bridge::{
        clap_entry, RawClapEventHeader, RawClapEventParamGesture, RawClapEventParamValue,
        RawClapInputEvents, RawClapOutputEvents, RawClapParamInfo, RawClapPluginParams,
        RawClapProcess, CLAP_CORE_EVENT_SPACE_ID, CLAP_EVENT_IS_LIVE,
        CLAP_EVENT_PARAM_GESTURE_BEGIN, CLAP_EVENT_PARAM_GESTURE_END, CLAP_EVENT_PARAM_VALUE,
        CLAP_PARAM_RESCAN_INFO,
    };
    use patchscreen_core::wire::AutomationSlot;

    let repo_root = std::path::Path::new(env!("CARGO_MANIFEST_DIR"))
        .parent()
        .unwrap()
        .parent()
        .unwrap();
    let xl7 = Profile::load_from_path(&repo_root.join("profiles/emu_xl7.synth.yaml"))
        .expect("emu_xl7.synth.yaml must load");
    let xl7_schema = xl7.to_compiled_schema();
    let xl7_schema_json = serde_json::to_string(&xl7_schema).unwrap();

    // Mock Hub serving BOTH HTTP `GET /v1/instruments/xl7/schema` AND WebSocket `/v1/ws`!
    let listener = TcpListener::bind("127.0.0.1:0").expect("bind mock hub");
    let port = listener.local_addr().unwrap().port();
    let ws_url = format!("ws://127.0.0.1:{port}/v1/ws");

    let server_thread = thread::spawn(move || {
        // Connection 1: WebSocket handshake from bridge.
        let (ws_stream, _) = listener.accept().expect("accept ws");
        ws_stream.set_read_timeout(Some(Duration::from_secs(4))).unwrap();
        let mut ws = tungstenite::accept(ws_stream).expect("ws handshake");
        let _ = ws.read().expect("read hello");

        let welcome = WireEnvelope::new(
            None,
            WireMessage::Welcome {
                hub_id: "mock-hub-clap".to_string(),
                client_id: "c-clap-e2e".to_string(),
                ui_bundle_hash: "sha256:test".to_string(),
                instruments: vec![InstrumentSummary {
                    inst_id: "xl7".to_string(),
                    inst_slot: 1,
                    profile_id: "emu.xl7_command_station".to_string(),
                    schema_hash: xl7_schema.schema_hash.clone(),
                    display_name: "E-MU XL-7".to_string(),
                    two_way: true,
                    online: true,
                    readiness: Default::default(),
                    parameter_count: xl7_schema.parameters.len(),
                }],
            },
        );
        ws.send(Message::Text(serde_json::to_string(&welcome).unwrap().into()))
            .unwrap();

        // Connection 2: Synchronous HTTP GET /v1/instruments/xl7/schema from hydrate_macros_for_instrument!
        let (mut http_stream, _) = listener.accept().expect("accept schema http GET");
        http_stream
            .set_read_timeout(Some(Duration::from_secs(2)))
            .unwrap();
        let mut req_buf = [0u8; 1024];
        let _ = http_stream.read(&mut req_buf).unwrap();
        let resp = format!(
            "HTTP/1.1 200 OK\r\nContent-Type: application/json\r\nContent-Length: {}\r\nConnection: close\r\n\r\n{}",
            xl7_schema_json.len(),
            xl7_schema_json
        );
        http_stream.write_all(resp.as_bytes()).unwrap();
        drop(http_stream);

        // Drain initial 5 handshake frames.
        for _ in 0..5 {
            let _ = ws.read().expect("read handshake");
        }

        // Send AutomationMapUpdate assigning User Macro 1 (`slot 32`) -> `layer1.lfo1.rate` (index 151)
        // with custom label "XL7 User LFO1 Rate" (#43 P1-2 & P1-3).
        let mut custom_slots = patchscreen_bridge::state::default_automation_map();
        custom_slots[32] = AutomationSlot {
            slot: 32,
            host_label: "XL7 User LFO1 Rate".to_string(),
            target_part: 1,
            param_id: "layer1.lfo1.rate".to_string(),
            fixed: false,
        };
        let map_msg = WireEnvelope::new(
            None,
            WireMessage::AutomationMapUpdate {
                inst_id: "xl7".to_string(),
                project_key: "proj-clap-writeback".to_string(),
                mode: ClaimMode::Multi,
                part: None,
                slots: custom_slots,
            },
        );
        ws.send(Message::Text(serde_json::to_string(&map_msg).unwrap().into()))
            .unwrap();

        // Send inbound hardware GestureBegin + 0x53 ParamDelta(slot 1, index 11 = 96) + GestureEnd (#43 P0-1).
        ws.send(
            Message::Text(
                serde_json::to_string(&WireEnvelope::new(
                    None,
                    WireMessage::GestureBegin {
                        inst_id: "xl7".to_string(),
                        part: 1,
                        param_id: "layer1.filter.resonance".to_string(),
                    },
                ))
                .unwrap()
                .into(),
            ),
        )
        .unwrap();
        let delta = BinaryFrame {
            frame_type: BinaryFrameType::ParamDelta,
            inst_slot: 1,
            part: 1,
            param_index: 11,
            raw_value: 96,
            rev: 4,
        };
        ws.send(Message::Binary(
            delta.encode(BinaryEncoding::U16Le).unwrap().to_vec().into(),
        ))
        .unwrap();
        ws.send(
            Message::Text(
                serde_json::to_string(&WireEnvelope::new(
                    None,
                    WireMessage::GestureEnd {
                        inst_id: "xl7".to_string(),
                        part: 1,
                        param_id: "layer1.filter.resonance".to_string(),
                        final_value: serde_json::json!(96),
                    },
                ))
                .unwrap()
                .into(),
            ),
        )
        .unwrap();

        // Expect outbound 0x53 ParamSet ONLY for slot 32 (User Macro 1 -> param_index 151), NEVER an echo on index 11!
        let mut saw_user_macro_set = false;
        for _ in 0..8 {
            match ws.read().expect("read user macro edit") {
                Message::Binary(b) => {
                    let frame = BinaryFrame::decode(&b, BinaryEncoding::I16Le).unwrap();
                    assert_ne!(frame.param_index, 11, "host write-back on slot 1 must NEVER echo!");
                    if frame.frame_type == BinaryFrameType::ParamSet && frame.param_index == 151 {
                        assert_eq!(frame.raw_value, 101);
                        saw_user_macro_set = true;
                        break;
                    }
                }
                Message::Text(_) => {}
                _ => {}
            }
        }
        assert!(saw_user_macro_set, "XL-7 User Macro 1 (slot 32) did not emit 0x53 ParamSet!");
        let _ = ws.close(None);
    });

    #[repr(C)]
    struct MockHostParams {
        rescan: Option<unsafe extern "C" fn(*const clap_host, u32)>,
        clear: Option<unsafe extern "C" fn(*const clap_host, u32, u32)>,
        request_flush: Option<unsafe extern "C" fn(*const clap_host)>,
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
    #[repr(C)]
    struct RawClapAudioBuffer {
        data32: *mut *mut f32,
        data64: *mut *mut f64,
        channel_count: u32,
        latency: u32,
        constant_mask: u64,
    }

    unsafe extern "C" fn vec_write(stream: *const VecOStream, buf: *const c_void, size: u64) -> i64 {
        unsafe {
            let v = &mut *((*stream).ctx as *mut Vec<u8>);
            v.extend_from_slice(std::slice::from_raw_parts(buf as *const u8, size as usize));
            size as i64
        }
    }
    struct Cursor<'a> {
        data: &'a [u8],
        pos: usize,
    }
    unsafe extern "C" fn slice_read(stream: *const SliceIStream, buf: *mut c_void, size: u64) -> i64 {
        unsafe {
            let cur = &mut *((*stream).ctx as *mut Cursor<'_>);
            let n = cur.data.len().saturating_sub(cur.pos).min(size as usize);
            if n > 0 {
                std::ptr::copy_nonoverlapping(cur.data.as_ptr().add(cur.pos), buf as *mut u8, n);
                cur.pos += n;
            }
            n as i64
        }
    }

    static RESCAN_MASK: AtomicU32 = AtomicU32::new(0);
    unsafe extern "C" fn mock_rescan(_host: *const clap_host, flags: u32) {
        RESCAN_MASK.fetch_or(flags, Ordering::SeqCst);
    }
    unsafe extern "C" fn mock_get_ext(_host: *const clap_host, id: *const c_char) -> *const c_void {
        static HP: MockHostParams = MockHostParams {
            rescan: Some(mock_rescan),
            clear: None,
            request_flush: None,
        };
        if !id.is_null() && unsafe { CStr::from_ptr(id) } == c"clap.params" {
            &HP as *const MockHostParams as *const c_void
        } else {
            std::ptr::null()
        }
    }
    unsafe extern "C" fn mock_req_cb(_host: *const clap_host) {}

    #[derive(Debug, Clone, Copy)]
    enum RecordedEvent {
        Begin(u32, u32),
        Value(u32, f64, u32),
        End(u32, u32),
    }

    unsafe extern "C" fn record_out_push(
        list: *const RawClapOutputEvents,
        hdr: *const RawClapEventHeader,
    ) -> bool {
        unsafe {
            let vec = &*((*list).ctx as *const Mutex<Vec<RecordedEvent>>);
            let h = *hdr;
            let mut guard = vec.lock().unwrap();
            match h.type_ {
                CLAP_EVENT_PARAM_GESTURE_BEGIN => {
                    let g = *(hdr as *const RawClapEventParamGesture);
                    guard.push(RecordedEvent::Begin(g.param_id, h.flags));
                }
                CLAP_EVENT_PARAM_VALUE => {
                    let v = *(hdr as *const RawClapEventParamValue);
                    guard.push(RecordedEvent::Value(v.param_id, v.value, h.flags));
                }
                CLAP_EVENT_PARAM_GESTURE_END => {
                    let g = *(hdr as *const RawClapEventParamGesture);
                    guard.push(RecordedEvent::End(g.param_id, h.flags));
                }
                _ => {}
            }
            true
        }
    }

    unsafe extern "C" fn empty_in_size(_list: *const RawClapInputEvents) -> u32 {
        0
    }
    unsafe extern "C" fn empty_in_get(
        _list: *const RawClapInputEvents,
        _index: u32,
    ) -> *const RawClapEventHeader {
        std::ptr::null()
    }
    unsafe extern "C" fn one_in_size(_list: *const RawClapInputEvents) -> u32 {
        1
    }
    unsafe extern "C" fn one_in_get(
        list: *const RawClapInputEvents,
        index: u32,
    ) -> *const RawClapEventHeader {
        if index == 0 {
            unsafe { (*list).ctx as *const RawClapEventHeader }
        } else {
            std::ptr::null()
        }
    }

    let host = clap_host {
        clap_version: CLAP_VERSION,
        host_data: std::ptr::null_mut(),
        name: c"Mock Logic Pro AUv2".as_ptr(),
        vendor: c"Test".as_ptr(),
        url: c"".as_ptr(),
        version: c"1.0".as_ptr(),
        get_extension: Some(mock_get_ext),
        request_restart: None,
        request_process: None,
        request_callback: Some(mock_req_cb),
    };

    RESCAN_MASK.store(0, Ordering::SeqCst);

    unsafe {
        assert!((clap_entry.init.unwrap())(std::ptr::null()));
        let factory = (clap_entry.get_factory.unwrap())(CLAP_PLUGIN_FACTORY_ID.as_ptr())
            as *const clap_plugin_factory;
        let desc = ((*factory).get_plugin_descriptor.unwrap())(factory, 0);
        let plugin = patchscreen_bridge::with_default_explicit_token(
            "clap-writeback-test-token",
            || ((*factory).create_plugin.unwrap())(factory, &host, (*desc).id),
        );
        assert!(!plugin.is_null());
        assert!(((*plugin).init.unwrap())(plugin));

        let params_ext = ((*plugin).get_extension.unwrap())(plugin, c"clap.params".as_ptr())
            as *const RawClapPluginParams;
        let state_ext = ((*plugin).get_extension.unwrap())(plugin, c"clap.state".as_ptr())
            as *const MockPluginState;
        assert!(!params_ext.is_null() && !state_ext.is_null());

        // Verify deterministic `slot_clap_id` matches `nih_plug`'s `clap_param_info.id` for all 128 slots.
        for i in 0..SLOT_COUNT {
            let mut info: RawClapParamInfo = std::mem::zeroed();
            assert!(((*params_ext).get_info.unwrap())(plugin, i as u32, &mut info));
            assert_eq!(info.id, slot_clap_id(i), "slot_clap_id mismatch at slot {i}");
        }

        // Save initial state, rewrite `hub_url` inside `patchscreen-chunk` to point to our mock Hub, and load!
        let mut blob: Vec<u8> = Vec::new();
        let ostream = VecOStream {
            ctx: &mut blob as *mut Vec<u8> as *mut c_void,
            write: Some(vec_write),
        };
        assert!(((*state_ext).save.unwrap())(plugin, &ostream as *const _ as *const c_void));
        let json_len = u64::from_le_bytes(blob[..8].try_into().unwrap()) as usize;
        let mut state_val: serde_json::Value = serde_json::from_slice(&blob[8..8 + json_len]).unwrap();
        let chunk_str = state_val["fields"][PERSIST_CHUNK_KEY].as_str().unwrap();
        let mut chunk_obj: PluginChunkV1 = serde_json::from_str(chunk_str).unwrap();
        chunk_obj.project_key = "proj-clap-writeback".to_string();
        chunk_obj.hub_url = Some(ws_url.clone());
        state_val["fields"][PERSIST_CHUNK_KEY] =
            serde_json::Value::String(serde_json::to_string(&chunk_obj).unwrap());
        let patched_json = serde_json::to_vec(&state_val).unwrap();
        let mut patched_blob = (patched_json.len() as u64).to_le_bytes().to_vec();
        patched_blob.extend_from_slice(&patched_json);

        let mut cur = Cursor {
            data: &patched_blob,
            pos: 0,
        };
        let istream = SliceIStream {
            ctx: &mut cur as *mut Cursor<'_> as *mut c_void,
            read: Some(slice_read),
        };
        assert!(((*state_ext).load.unwrap())(plugin, &istream as *const _ as *const c_void));

        assert!(((*plugin).activate.unwrap())(plugin, 48_000.0, 1, 64));
        assert!(((*plugin).start_processing.unwrap())(plugin));

        let mut in_l = [0.0f32; 16];
        let mut in_r = [0.0f32; 16];
        let mut out_l = [0.0f32; 16];
        let mut out_r = [0.0f32; 16];
        let mut in_ptrs = [in_l.as_mut_ptr(), in_r.as_mut_ptr()];
        let mut out_ptrs = [out_l.as_mut_ptr(), out_r.as_mut_ptr()];
        let in_buf = RawClapAudioBuffer {
            data32: in_ptrs.as_mut_ptr(),
            data64: std::ptr::null_mut(),
            channel_count: 2,
            latency: 0,
            constant_mask: 0,
        };
        let mut out_buf = RawClapAudioBuffer {
            data32: out_ptrs.as_mut_ptr(),
            data64: std::ptr::null_mut(),
            channel_count: 2,
            latency: 0,
            constant_mask: 0,
        };
        let empty_in = RawClapInputEvents {
            ctx: std::ptr::null_mut(),
            size: Some(empty_in_size),
            get: Some(empty_in_get),
        };
        let recorded = Mutex::new(Vec::<RecordedEvent>::new());
        let out_events = RawClapOutputEvents {
            ctx: &recorded as *const Mutex<Vec<RecordedEvent>> as *mut c_void,
            try_push: Some(record_out_push),
        };
        let proc_data = RawClapProcess {
            steady_time: 0,
            frames_count: 16,
            transport: std::ptr::null(),
            audio_inputs: &in_buf as *const _ as *const c_void,
            audio_outputs: &mut out_buf as *mut _ as *mut c_void,
            audio_inputs_count: 1,
            audio_outputs_count: 1,
            in_events: &empty_in,
            out_events: &out_events,
        };

        let expected_slot1 = raw_to_normalized(96, 0, 127) as f64;
        let mut got_writeback = false;
        let mut got_label_rescan = false;

        for _ in 0..150 {
            let status = ((*plugin).process.unwrap())(
                plugin,
                &proc_data as *const RawClapProcess as *const _,
            );
            // Must return CLAP_PROCESS_CONTINUE (1 == KeepAlive), NOT CONTINUE_IF_NOT_QUIET (2) (#43 P1-4)!
            assert_eq!(status, 1, "process() must return CLAP_PROCESS_CONTINUE (KeepAlive)");

            ((*plugin).on_main_thread.unwrap())(plugin);

            let mut val: f64 = 0.0;
            assert!(((*params_ext).get_value.unwrap())(plugin, slot_clap_id(1), &mut val));
            if (val - expected_slot1).abs() < 1e-5 {
                got_writeback = true;
            }
            if (RESCAN_MASK.load(Ordering::SeqCst) & CLAP_PARAM_RESCAN_INFO) != 0 {
                let mut info32: RawClapParamInfo = std::mem::zeroed();
                assert!(((*params_ext).get_info.unwrap())(plugin, 32, &mut info32));
                let name32 = CStr::from_ptr(info32.name.as_ptr()).to_str().unwrap();
                if name32 == "XL7 User LFO1 Rate" {
                    got_label_rescan = true;
                }
            }
            if got_writeback && got_label_rescan {
                break;
            }
            thread::sleep(Duration::from_millis(10));
        }

        assert!(got_writeback, "FloatParam[1] did not update from inbound WsToAudioEvent!");
        assert!(got_label_rescan, "CLAP_PARAM_RESCAN_INFO + dynamic get_info label did not update!");

        let evs = recorded.lock().unwrap().clone();
        let slot1_id = slot_clap_id(1);
        assert!(
            evs.iter()
                .any(|e| matches!(e, RecordedEvent::Begin(id, f) if *id == slot1_id && (*f & CLAP_EVENT_IS_LIVE) != 0)),
            "missing live CLAP_EVENT_PARAM_GESTURE_BEGIN in out_events: {evs:?}"
        );
        assert!(
            evs.iter()
                .any(|e| matches!(e, RecordedEvent::Value(id, v, f) if *id == slot1_id && (*v - expected_slot1).abs() < 1e-5 && (*f & CLAP_EVENT_IS_LIVE) != 0)),
            "missing live CLAP_EVENT_PARAM_VALUE in out_events: {evs:?}"
        );
        assert!(
            evs.iter()
                .any(|e| matches!(e, RecordedEvent::End(id, f) if *id == slot1_id && (*f & CLAP_EVENT_IS_LIVE) != 0)),
            "missing live CLAP_EVENT_PARAM_GESTURE_END in out_events: {evs:?}"
        );

        // Simulate host echoing slot 1's value back via `in_events`, AND automate User Macro 1 (slot 32)
        // to raw 101 on `layer1.lfo1.rate` (-25..127)!
        let mut echo_ev = RawClapEventParamValue {
            header: RawClapEventHeader {
                size: std::mem::size_of::<RawClapEventParamValue>() as u32,
                time: 0,
                space_id: CLAP_CORE_EVENT_SPACE_ID,
                type_: CLAP_EVENT_PARAM_VALUE,
                flags: 0,
            },
            param_id: slot1_id,
            cookie: std::ptr::null_mut(),
            note_id: -1,
            port_index: -1,
            channel: -1,
            key: -1,
            value: expected_slot1,
        };
        let echo_in = RawClapInputEvents {
            ctx: &mut echo_ev as *mut RawClapEventParamValue as *mut c_void,
            size: Some(one_in_size),
            get: Some(one_in_get),
        };
        let proc_echo = RawClapProcess {
            in_events: &echo_in,
            ..proc_data
        };
        let _ = ((*plugin).process.unwrap())(
            plugin,
            &proc_echo as *const RawClapProcess as *const _,
        );

        // Now drive User Macro 1 (slot 32, -25..127 -> raw 101) from host automation!
        let mut user_macro_ev = RawClapEventParamValue {
            header: RawClapEventHeader {
                size: std::mem::size_of::<RawClapEventParamValue>() as u32,
                time: 0,
                space_id: CLAP_CORE_EVENT_SPACE_ID,
                type_: CLAP_EVENT_PARAM_VALUE,
                flags: 0,
            },
            param_id: slot_clap_id(32),
            cookie: std::ptr::null_mut(),
            note_id: -1,
            port_index: -1,
            channel: -1,
            key: -1,
            value: raw_to_normalized(101, -25, 127) as f64,
        };
        let user_in = RawClapInputEvents {
            ctx: &mut user_macro_ev as *mut RawClapEventParamValue as *mut c_void,
            size: Some(one_in_size),
            get: Some(one_in_get),
        };
        let proc_user = RawClapProcess {
            in_events: &user_in,
            ..proc_data
        };
        let _ = ((*plugin).process.unwrap())(
            plugin,
            &proc_user as *const RawClapProcess as *const _,
        );

        server_thread
            .join()
            .expect("mock hub verified XL-7 User Macro 1 ParamSet and zero slot 1 echo");

        ((*plugin).stop_processing.unwrap())(plugin);
        ((*plugin).deactivate.unwrap())(plugin);
        ((*plugin).destroy.unwrap())(plugin);
    }
}

#[test]
fn welcome_instrument_selection_persists_non_xl7_profile_and_adopts_primary_slot() {
    use patchscreen_bridge::ws_thread::select_welcome_instrument;
    use patchscreen_core::profile::ProfileReadiness;

    let summary = |inst_id: &str, slot: u8, profile_id: &str| InstrumentSummary {
        inst_id: inst_id.to_string(),
        inst_slot: slot,
        profile_id: profile_id.to_string(),
        schema_hash: "sha256:test".to_string(),
        display_name: inst_id.to_string(),
        two_way: true,
        online: true,
        readiness: ProfileReadiness::Full,
        parameter_count: 145,
    };

    // Multi-synth Hub where Yamaha DX7 is primary (`inst_slot = 0`) and XL-7 is secondary (`inst_slot = 1`).
    let roster = vec![
        summary("dx7", 0, "yamaha.dx7"),
        summary("xl7", 1, "emu.xl7_command_station"),
        summary("virus", 2, "access.virus"),
        summary("nord-lead-2x", 3, "clavia.nord_lead_2x"),
    ];

    // 1. Fresh unbound default Bridge instance adopts primary `inst_slot == 0` (`dx7`), NOT `xl7`!
    let fresh = select_welcome_instrument(&roster, "xl7", None, true).unwrap();
    assert_eq!(fresh.inst_id, "dx7");
    assert_eq!(fresh.profile_id, "yamaha.dx7");

    // 2. Saved project with `profile_id = Some("access.virus")` and renamed old `inst_id = "virus-rack"`
    //    reconnects to `"virus"` (`access.virus`) instead of falling back to `"xl7"`!
    let rebound =
        select_welcome_instrument(&roster, "virus-rack", Some("access.virus"), false).unwrap();
    assert_eq!(rebound.inst_id, "virus");
    assert_eq!(rebound.profile_id, "access.virus");

    // 3. Saved project explicitly bound to XL-7 (`is_fresh_default = false`) keeps `xl7` even when `xl7` is slot 1.
    let explicit_xl7 = select_welcome_instrument(
        &roster,
        "xl7",
        Some("emu.xl7_command_station"),
        false,
    )
    .unwrap();
    assert_eq!(explicit_xl7.inst_id, "xl7");
}

#[test]
fn ws_url_parser_rejects_authority_differential_userinfo_and_non_ws_paths() {
    use std::io::ErrorKind;
    use patchscreen_bridge::ws_thread::{is_valid_inst_id, parse_ws_host_port};

    // Valid URLs (case-insensitive ws://, exact /v1/ws path, valid IPv6 / hostname / port).
    assert_eq!(
        parse_ws_host_port("WS://127.0.0.1:48100/v1/ws").unwrap(),
        ("127.0.0.1".to_string(), 48100)
    );
    assert_eq!(
        parse_ws_host_port("ws://[::1]:48100/v1/ws").unwrap(),
        ("::1".to_string(), 48100)
    );
    assert_eq!(
        parse_ws_host_port("ws://[::1]/v1/ws").unwrap(),
        ("::1".to_string(), 80)
    );

    // Case-insensitive wss:// rejection.
    assert_eq!(
        parse_ws_host_port("WSS://127.0.0.1:48100/v1/ws")
            .unwrap_err()
            .kind(),
        ErrorKind::Unsupported
    );

    // Authority differential, userinfo, trailing junk after ']', bad paths, query/fragment, CRLF, port 0.
    for bad in [
        "ws://[::1]@attacker.example:48100/v1/ws",
        "ws://[::1]garbage/v1/ws",
        "ws://user@127.0.0.1:48100/v1/ws",
        "ws://127.0.0.1:48100/other",
        "ws://127.0.0.1:48100",
        "ws://127.0.0.1:48100/v1/ws?foo=bar",
        "ws://127.0.0.1:48100/v1/ws#frag",
        "ws://127.0.0.1:0/v1/ws",
        "ws://127.0.0.1:48100/v1/ws\r\nX-Test: 1",
        "ws://127.0.0.1\\@evil/v1/ws",
        "ws://[not-ipv6]:48100/v1/ws",
    ] {
        assert!(
            parse_ws_host_port(bad).is_err(),
            "malformed ws_url {bad:?} must be rejected"
        );
    }

    // Instrument ID validation blocks HTTP/path injection.
    assert!(is_valid_inst_id("xl7"));
    assert!(is_valid_inst_id("korg_ms2000-1.0"));
    for bad_id in [
        "",
        "../presets",
        "xl7/schema",
        "xl7 HTTP/1.1\r\nHost: evil",
        "xl7?x=1",
        "xl7#frag",
        &"a".repeat(65),
    ] {
        assert!(
            !is_valid_inst_id(bad_id),
            "malicious inst_id {bad_id:?} must be rejected"
        );
    }
}

#[test]
fn read_hub_token_rejects_symlinks_insecure_mode_oversized_and_malformed_tokens() {
    use patchscreen_bridge::ws_thread::read_hub_token;

    let dir = std::env::temp_dir().join(format!(
        "patchscreen-bridge-token-hardening-{}-{:?}",
        std::process::id(),
        thread::current().id()
    ));
    std::fs::create_dir_all(&dir).unwrap();

    let valid_token = "a1b2c3d4".repeat(8); // 64 hex chars
    let valid_path = dir.join("valid.token");
    std::fs::write(&valid_path, format!("{valid_token}\n")).unwrap();
    #[cfg(unix)]
    {
        use std::os::unix::fs::PermissionsExt;
        std::fs::set_permissions(&valid_path, std::fs::Permissions::from_mode(0o600)).unwrap();
    }
    assert_eq!(read_hub_token(&valid_path).as_deref(), Some(valid_token.as_str()));

    // Symlink to a valid 0600 file must be rejected.
    #[cfg(unix)]
    {
        use std::os::unix::fs::PermissionsExt;
        let link_path = dir.join("link.token");
        std::os::unix::fs::symlink(&valid_path, &link_path).unwrap();
        assert_eq!(read_hub_token(&link_path), None, "symlink token file must be rejected");

        // Group/world-readable permissions must be rejected.
        let loose_path = dir.join("loose.token");
        std::fs::write(&loose_path, format!("{valid_token}\n")).unwrap();
        std::fs::set_permissions(&loose_path, std::fs::Permissions::from_mode(0o644)).unwrap();
        assert_eq!(read_hub_token(&loose_path), None, "0644 token file must be rejected");
        std::fs::set_permissions(&loose_path, std::fs::Permissions::from_mode(0o640)).unwrap();
        assert_eq!(read_hub_token(&loose_path), None, "0640 token file must be rejected");
    }

    // Too-short, whitespace/CRLF-bearing, and oversized files must be rejected.
    for (name, content) in [
        ("short.token", "too-short-token\n".to_string()),
        ("crlf.token", format!("{}bad\r\nX-Injected: 1\n", "a".repeat(32))),
        ("space.token", format!("{} with space\n", "a".repeat(32))),
        ("huge.token", "a".repeat(5000)),
    ] {
        let p = dir.join(name);
        std::fs::write(&p, content).unwrap();
        #[cfg(unix)]
        {
            use std::os::unix::fs::PermissionsExt;
            std::fs::set_permissions(&p, std::fs::Permissions::from_mode(0o600)).unwrap();
        }
        assert_eq!(read_hub_token(&p), None, "malformed token file {name} must be rejected");
    }

    let _ = std::fs::remove_dir_all(&dir);
}

#[test]
fn clap_ffi_bounds_null_utf8_oversized_state_and_active_load_safety() {
    use std::ffi::{c_char, c_void, CStr};
    use std::sync::atomic::{AtomicU32, Ordering};
    use nih_plug::wrapper::clap::{
        clap_host, clap_plugin, clap_plugin_factory, CLAP_PLUGIN_FACTORY_ID, CLAP_VERSION,
    };
    use patchscreen_bridge::params::slot_clap_id;
    use patchscreen_bridge::state::MAX_CHUNK_PARTS;
    use patchscreen_bridge::{
        clap_entry, copy_str_to_clap_name, RawClapEventHeader, RawClapInputEvents,
        RawClapOutputEvents, RawClapParamInfo, RawClapPluginParams, RawClapProcess,
        CLAP_NAME_SIZE, CLAP_PARAM_RESCAN_INFO, CLAP_PARAM_RESCAN_VALUES, MAX_CLAP_STATE_BYTES,
    };

    // 1. UTF-8 boundary truncation & interior NUL stripping in `copy_str_to_clap_name`.
    let mut name_buf = [0 as c_char; CLAP_NAME_SIZE];
    let payload = format!("{}\0{}—trailing", "a".repeat(250), "b".repeat(4));
    copy_str_to_clap_name(&mut name_buf, &payload);
    let copied = unsafe { CStr::from_ptr(name_buf.as_ptr()) }
        .to_str()
        .expect("clap param name must always be valid UTF-8");
    assert_eq!(copied.len(), 254, "3-byte em-dash must not be split at byte 255");
    assert!(!copied.contains('\0'));

    // 2. Chunk sanitization: caps parts, drops slot >= 128, maps NaN/Inf to 0.0.
    let mut dirty = new_default_chunk();
    for p in 0..(MAX_CHUNK_PARTS + 20) {
        dirty.parts.push(RecallPartState {
            part: (p % 16) as u8,
            bank_cc0: None,
            bank_cc32: None,
            program: None,
            values: BTreeMap::new(),
            deep_blob_sha256: None,
        });
    }
    dirty.slot_values.insert(0, f32::NAN);
    dirty.slot_values.insert(1, f32::INFINITY);
    dirty.slot_values.insert(200, 0.5);
    let field = BridgeChunkField::new(dirty);
    let clean = field.snapshot();
    assert_eq!(clean.parts.len(), MAX_CHUNK_PARTS);
    assert_eq!(clean.slot_values[&0], 0.0);
    assert_eq!(clean.slot_values[&1], 0.0);
    assert!(!clean.slot_values.contains_key(&200));

    // 3. CLAP FFI null/bounds/zero-cap, oversized state.load, pre-init RESCAN_INFO, and active state.load.
    #[repr(C)]
    struct MockHostParams {
        rescan: Option<unsafe extern "C" fn(*const clap_host, u32)>,
        clear: Option<unsafe extern "C" fn(*const clap_host, u32, u32)>,
        request_flush: Option<unsafe extern "C" fn(*const clap_host)>,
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
    #[repr(C)]
    struct RawClapAudioBuffer {
        data32: *mut *mut f32,
        data64: *mut *mut f64,
        channel_count: u32,
        latency: u32,
        constant_mask: u64,
    }
    unsafe extern "C" fn vec_write(stream: *const VecOStream, buf: *const c_void, size: u64) -> i64 {
        unsafe {
            let v = &mut *((*stream).ctx as *mut Vec<u8>);
            v.extend_from_slice(std::slice::from_raw_parts(buf as *const u8, size as usize));
            size as i64
        }
    }
    struct Cursor<'a> {
        data: &'a [u8],
        pos: usize,
    }
    unsafe extern "C" fn slice_read(stream: *const SliceIStream, buf: *mut c_void, size: u64) -> i64 {
        unsafe {
            let cur = &mut *((*stream).ctx as *mut Cursor<'_>);
            let n = cur.data.len().saturating_sub(cur.pos).min(size as usize);
            if n > 0 {
                std::ptr::copy_nonoverlapping(cur.data.as_ptr().add(cur.pos), buf as *mut u8, n);
                cur.pos += n;
            }
            n as i64
        }
    }
    unsafe extern "C" fn empty_in_size(_list: *const RawClapInputEvents) -> u32 { 0 }
    unsafe extern "C" fn empty_in_get(_list: *const RawClapInputEvents, _idx: u32) -> *const RawClapEventHeader {
        std::ptr::null()
    }
    unsafe extern "C" fn noop_out_push(_list: *const RawClapOutputEvents, _hdr: *const RawClapEventHeader) -> bool {
        true
    }

    static RESCAN_FLAGS_BP: AtomicU32 = AtomicU32::new(0);
    unsafe extern "C" fn mock_rescan(_host: *const clap_host, flags: u32) {
        RESCAN_FLAGS_BP.fetch_or(flags, Ordering::SeqCst);
    }
    unsafe extern "C" fn mock_get_ext(_host: *const clap_host, id: *const c_char) -> *const c_void {
        static HP: MockHostParams = MockHostParams {
            rescan: Some(mock_rescan),
            clear: None,
            request_flush: None,
        };
        if !id.is_null() && unsafe { CStr::from_ptr(id) } == c"clap.params" {
            &HP as *const MockHostParams as *const c_void
        } else {
            std::ptr::null()
        }
    }
    unsafe extern "C" fn mock_req_cb(_host: *const clap_host) {}

    let host = clap_host {
        clap_version: CLAP_VERSION,
        host_data: std::ptr::null_mut(),
        name: c"Mock Hardening Host".as_ptr(),
        vendor: c"Test".as_ptr(),
        url: c"".as_ptr(),
        version: c"1.0".as_ptr(),
        get_extension: Some(mock_get_ext),
        request_restart: None,
        request_process: None,
        request_callback: Some(mock_req_cb),
    };

    RESCAN_FLAGS_BP.store(0, Ordering::SeqCst);

    unsafe {
        let factory = (clap_entry.get_factory.unwrap())(CLAP_PLUGIN_FACTORY_ID.as_ptr())
            as *const clap_plugin_factory;
        let desc = ((*factory).get_plugin_descriptor.unwrap())(factory, 0);
        let plugin = patchscreen_bridge::with_default_explicit_token(
            "clap-hardening-test-token-0123456789",
            || ((*factory).create_plugin.unwrap())(factory, &host, (*desc).id),
        );
        assert!(!plugin.is_null());

        let params_ext = ((*plugin).get_extension.unwrap())(plugin, c"clap.params".as_ptr())
            as *const RawClapPluginParams;
        let state_ext = ((*plugin).get_extension.unwrap())(plugin, c"clap.state".as_ptr())
            as *const MockPluginState;

        // Bounds & null/zero-cap checks.
        let mut info: RawClapParamInfo = std::mem::zeroed();
        assert!(!((*params_ext).get_info.unwrap())(plugin, SLOT_COUNT as u32, &mut info));
        assert!(!((*params_ext).get_info.unwrap())(plugin, 0, std::ptr::null_mut()));
        assert!(!((*params_ext).get_value.unwrap())(plugin, slot_clap_id(0), std::ptr::null_mut()));
        let mut txt = [0 as c_char; 8];
        assert!(!((*params_ext).value_to_text.unwrap())(plugin, slot_clap_id(0), 0.5, txt.as_mut_ptr(), 0));
        assert!(!((*params_ext).value_to_text.unwrap())(plugin, slot_clap_id(0), 0.5, std::ptr::null_mut(), 8));
        let mut out_val = 0.0f64;
        assert!(!((*params_ext).text_to_value.unwrap())(plugin, slot_clap_id(0), std::ptr::null(), &mut out_val));
        assert!(!((*params_ext).text_to_value.unwrap())(plugin, slot_clap_id(0), c"50%".as_ptr(), std::ptr::null_mut()));

        // Oversized state.load length prefix (> MAX_CLAP_STATE_BYTES) must fail closed without OOM.
        let huge_prefix = (MAX_CLAP_STATE_BYTES + 1).to_le_bytes();
        let mut huge_cur = Cursor { data: &huge_prefix, pos: 0 };
        let huge_istream = SliceIStream {
            ctx: &mut huge_cur as *mut Cursor<'_> as *mut c_void,
            read: Some(slice_read),
        };
        assert!(!((*state_ext).load.unwrap())(plugin, &huge_istream as *const _ as *const c_void));

        // Save state, set custom slot 0 label & slot_values[0] = 0.75, load BEFORE init(),
        // and verify BOTH RESCAN_VALUES and RESCAN_INFO fire on post-init on_main_thread!
        let mut blob: Vec<u8> = Vec::new();
        let ostream = VecOStream {
            ctx: &mut blob as *mut Vec<u8> as *mut c_void,
            write: Some(vec_write),
        };
        assert!(((*state_ext).save.unwrap())(plugin, &ostream as *const _ as *const c_void));
        let json_len = u64::from_le_bytes(blob[..8].try_into().unwrap()) as usize;
        let mut state_val: serde_json::Value = serde_json::from_slice(&blob[8..8 + json_len]).unwrap();
        let chunk_str = state_val["fields"][PERSIST_CHUNK_KEY].as_str().unwrap();
        let mut chunk_obj: PluginChunkV1 = serde_json::from_str(chunk_str).unwrap();
        chunk_obj.automation_map[0].host_label = "Custom PreInit Cutoff".to_string();
        chunk_obj.slot_values.insert(0, 0.25);
        state_val["fields"][PERSIST_CHUNK_KEY] =
            serde_json::Value::String(serde_json::to_string(&chunk_obj).unwrap());
        let patched_json = serde_json::to_vec(&state_val).unwrap();
        let mut pre_blob = (patched_json.len() as u64).to_le_bytes().to_vec();
        pre_blob.extend_from_slice(&patched_json);

        let mut pre_cur = Cursor { data: &pre_blob, pos: 0 };
        let pre_istream = SliceIStream {
            ctx: &mut pre_cur as *mut Cursor<'_> as *mut c_void,
            read: Some(slice_read),
        };
        assert!(((*state_ext).load.unwrap())(plugin, &pre_istream as *const _ as *const c_void));
        assert!(((*plugin).init.unwrap())(plugin));
        ((*plugin).on_main_thread.unwrap())(plugin);
        let mask = RESCAN_FLAGS_BP.load(Ordering::SeqCst);
        assert_eq!(mask & CLAP_PARAM_RESCAN_VALUES, CLAP_PARAM_RESCAN_VALUES);
        assert_eq!(
            mask & CLAP_PARAM_RESCAN_INFO,
            CLAP_PARAM_RESCAN_INFO,
            "pre-init state load must preserve CLAP_PARAM_RESCAN_INFO until post-init on_main_thread"
        );

        // Activate plugin, then load new slot_values[0] = 0.75 while active: must defer FloatParam sync
        // to the audio thread (`process`) instead of calling `inner_params.flush` on `[main-thread]`.
        assert!(((*plugin).activate.unwrap())(plugin, 48_000.0, 1, 64));
        assert!(((*plugin).start_processing.unwrap())(plugin));

        chunk_obj.slot_values.insert(0, 0.75);
        state_val["fields"][PERSIST_CHUNK_KEY] =
            serde_json::Value::String(serde_json::to_string(&chunk_obj).unwrap());
        let active_json = serde_json::to_vec(&state_val).unwrap();
        let mut active_blob = (active_json.len() as u64).to_le_bytes().to_vec();
        active_blob.extend_from_slice(&active_json);

        let mut active_cur = Cursor { data: &active_blob, pos: 0 };
        let active_istream = SliceIStream {
            ctx: &mut active_cur as *mut Cursor<'_> as *mut c_void,
            read: Some(slice_read),
        };
        assert!(((*state_ext).load.unwrap())(plugin, &active_istream as *const _ as *const c_void));

        // Run one audio block so deferred sync flushes cleanly on the audio thread.
        let mut in_l = [0.0f32; 8];
        let mut in_r = [0.0f32; 8];
        let mut out_l = [0.0f32; 8];
        let mut out_r = [0.0f32; 8];
        let mut in_ptrs = [in_l.as_mut_ptr(), in_r.as_mut_ptr()];
        let mut out_ptrs = [out_l.as_mut_ptr(), out_r.as_mut_ptr()];
        let in_buf = RawClapAudioBuffer {
            data32: in_ptrs.as_mut_ptr(),
            data64: std::ptr::null_mut(),
            channel_count: 2,
            latency: 0,
            constant_mask: 0,
        };
        let mut out_buf = RawClapAudioBuffer {
            data32: out_ptrs.as_mut_ptr(),
            data64: std::ptr::null_mut(),
            channel_count: 2,
            latency: 0,
            constant_mask: 0,
        };
        let empty_in = RawClapInputEvents {
            ctx: std::ptr::null_mut(),
            size: Some(empty_in_size),
            get: Some(empty_in_get),
        };
        let out_events = RawClapOutputEvents {
            ctx: std::ptr::null_mut(),
            try_push: Some(noop_out_push),
        };
        let proc_data = RawClapProcess {
            steady_time: 0,
            frames_count: 8,
            transport: std::ptr::null(),
            audio_inputs: &in_buf as *const _ as *const c_void,
            audio_outputs: &mut out_buf as *mut _ as *mut c_void,
            audio_inputs_count: 1,
            audio_outputs_count: 1,
            in_events: &empty_in,
            out_events: &out_events,
        };
        assert_eq!(
            ((*plugin).process.unwrap())(plugin, &proc_data as *const RawClapProcess as *const _),
            1
        );
        let mut synced_val = 0.0f64;
        assert!(((*params_ext).get_value.unwrap())(plugin, slot_clap_id(0), &mut synced_val));
        assert!(
            (synced_val - 0.75).abs() < 1e-5,
            "deferred active state load should sync FloatParam on audio thread, got {synced_val}"
        );

        ((*plugin).stop_processing.unwrap())(plugin);
        ((*plugin).deactivate.unwrap())(plugin);
        ((*plugin).destroy.unwrap())(plugin);
    }
}

#[test]
fn slot_mapping_table_bounds_and_concurrent_seqlock_no_torn_reads() {
    use patchscreen_bridge::rt_queue::SlotTarget;

    let table = Arc::new(SlotMappingTable::new());
    let params = PatchScreenParams::default();

    // Out-of-bounds getters return safe defaults instead of panicking.
    assert!(!table.get(SLOT_COUNT).mapped);
    assert!(!table.get(9999).mapped);
    assert_eq!(params.host_slot_normalized(SLOT_COUNT), 0.0);
    assert_eq!(params.slot_normalized(SLOT_COUNT), 0.0);

    let a = SlotTarget {
        mapped: true,
        signed: false,
        inst_slot: 1,
        part: 1,
        param_index: 10,
        min: 0,
        max: 255,
    };
    let b = SlotTarget {
        mapped: true,
        signed: true,
        inst_slot: 2,
        part: 3,
        param_index: 122,
        min: -64,
        max: 63,
    };
    table.set(0, a);

    let writer_table = Arc::clone(&table);
    let stop = Arc::new(std::sync::atomic::AtomicBool::new(false));
    let writer_stop = Arc::clone(&stop);
    let writer = thread::spawn(move || {
        let mut flip = false;
        while !writer_stop.load(std::sync::atomic::Ordering::Acquire) {
            writer_table.set(0, if flip { b } else { a });
            flip = !flip;
        }
    });

    for _ in 0..50_000 {
        let got = table.get(0);
        assert!(
            got == a || got == b || !got.mapped,
            "torn SlotTarget observed under concurrent remap: {got:?}"
        );
    }
    stop.store(true, std::sync::atomic::Ordering::Release);
    writer.join().unwrap();
}
