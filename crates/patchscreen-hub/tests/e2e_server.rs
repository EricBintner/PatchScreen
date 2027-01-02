//! End-to-end integration tests for `patchscreen-hub` (`M1A.3`).

use std::collections::BTreeMap;
use std::net::SocketAddr;
use std::path::{Path, PathBuf};
use std::time::Duration;

use futures_util::{SinkExt, StreamExt};
use patchscreen_core::profile::{BinaryEncoding, Profile};
use patchscreen_core::wire::{
    BinaryFrame, BinaryFrameType, ClaimMode, ClientKind, ErrorCode, RecallPartState, RecallStatus,
    RecallTier, WireEnvelope, WireMessage,
};
use patchscreen_engine::{EngineDb, PresetRecord, sha256_hex};
use patchscreen_hub::auth::{HostAllowlist, load_or_create_token};
use patchscreen_hub::midi_io::{DEFAULT_VIRTUAL_PORT_NAME, MidiBridge, MidiCablePort};
use patchscreen_hub::server::{HubState, bind_and_prepare, build_router, compute_ui_bundle_hash};
use tokio::io::{AsyncReadExt, AsyncWriteExt};
use tokio::net::TcpStream;
use tokio_tungstenite::tungstenite::Message as WsMessage;
use tokio_tungstenite::tungstenite::client::IntoClientRequest;
use tokio_tungstenite::tungstenite::http::HeaderValue;

fn repo_root() -> PathBuf {
    Path::new(env!("CARGO_MANIFEST_DIR"))
        .parent()
        .unwrap()
        .parent()
        .unwrap()
        .to_path_buf()
}

fn load_xl7_profile() -> Profile {
    Profile::load_from_path(&repo_root().join("profiles/emu_xl7.synth.yaml"))
        .expect("emu_xl7.synth.yaml must load cleanly")
}

/// Minimal valid profile containing a signed `i16` (`-1`), unsigned `u16` (`50000`), and `str` param.
fn load_binary_edge_profile() -> Profile {
    let yaml = r#"
schema: patchscreen.profile/v0.1
meta:
  id: test.binary_edge
  manufacturer: Test
  model: BinaryEdge
  family: test
  profile_version: 0.1.0
  license: MIT
  rom_disclaimer: "test fixture"
capabilities:
  two_way: true
  multitimbral_parts: 16
  edit_buffer_mode: live_ram
  sysex_device_id: { min: 0, max: 126, default: 0 }
  batch_edit: { enabled: false, max_pairs_playing: 1, max_pairs_idle: 1, spec_hard_max_pairs: 1 }
  packet_delay_ms: { min: 0, max: 500, default: 0, safe_fallback: 20 }
addressing:
  strategy: stateful_context_select
  part_base_offset: 1
  channel_select_param_id_wire: [0x01, 0x01]
  preset_select_param_id_wire: [0x01, 0x07]
  layer_select_param_id_wire: [0x02, 0x07]
codecs:
  param_edit:
    kind: sysex
    frame: [0xF0, 0x18, 0x0F, "$device_id", 0x55, 0x01, "$pair_count_2xK", "$pairs", 0xF7]
    id_encoding: u14_le
    val_encoding: i14_twos_comp_le
semantic_blocks:
  - { id: main, type: filter, label: "Main" }
parameters:
  - id: test.signed_val
    index: 1
    block: main
    label: "Signed"
    value_type: int
    range: [-100, 100]
    default: 0
    codec_ref: param_edit
    layer_context: -1
    param_id_wire: [0x01, 0x07]
    automatable_priority: 1
  - id: test.unsigned_wide
    index: 2
    block: main
    label: "Unsigned 16"
    value_type: int
    range: [0, 60000]
    default: 0
    codec_ref: param_edit
    layer_context: -1
    param_id_wire: [0x02, 0x0C]
    automatable_priority: 1
  - id: test.patch_name
    index: 3
    block: main
    label: "Patch Name"
    value_type: str
    range: [0, 0]
    default: "Init"
    codec_ref: param_edit
    layer_context: -1
    param_id_wire: [0x03, 0x0C]
    automatable_priority: 0
golden_tests:
  - name: "signed encode"
    direction: encode
    inputs:
      codec: param_edit
      device_id: 0
      pairs:
        - { param_id_wire: [0x01, 0x07], value: -1 }
    expected_hex: "F0 18 0F 00 55 01 02 01 07 7F 7F F7"
  - name: "dummy decode"
    direction: decode
    initial_context: { active_channel: 0, active_preset: -1, active_layer: 0 }
    input_hex: "F0 18 0F 00 55 01 02 01 07 7F 7F F7"
    expected_context: { active_channel: 0, active_preset: -1, active_layer: 0 }
    expected_values:
      - { param_id: test.signed_val, part: 0, value: -1 }
"#;
    Profile::load_from_str(yaml, None).expect("binary edge test profile must load")
}

struct TestServer {
    addr: SocketAddr,
    token: String,
    state: HubState,
    handle: tokio::task::JoinHandle<()>,
}

impl TestServer {
    async fn start(profiles: Vec<(String, String, u8, Profile)>, seed_presets: bool) -> Self {
        let token = patchscreen_hub::auth::generate_token_hex();
        let db = EngineDb::open_in_memory().expect("in-memory sqlite db");
        if seed_presets {
            let blob = vec![0xF0, 0x18, 0x0F, 0x00, 0x55, 0x10, 0x03, 0xF7];
            db.insert_preset(&PresetRecord {
                preset_id: "p-acid-01".into(),
                inst_profile_id: "emu.xl7_command_station".into(),
                name: "Acid Lead ZPlane".into(),
                category: "Lead".into(),
                source_bank: "user".into(),
                tags: "resonant bassline squelch".into(),
                rom_id: Some(14),
                sha256: sha256_hex(&blob),
                raw_blob: blob,
                is_favorite: true,
                created_at: 1,
                updated_at: 1,
            })
            .expect("seed preset 1");
            let blob2 = vec![0xF0, 0x18, 0x0F, 0x00, 0x55, 0x10, 0x03, 0x01, 0xF7];
            db.insert_preset(&PresetRecord {
                preset_id: "p-pad-02".into(),
                inst_profile_id: "emu.xl7_command_station".into(),
                name: "Warm Glass Pad".into(),
                category: "Pad".into(),
                source_bank: "user".into(),
                tags: "ambient lush stereo".into(),
                rom_id: Some(14),
                sha256: sha256_hex(&blob2),
                raw_blob: blob2,
                is_favorite: false,
                created_at: 2,
                updated_at: 2,
            })
            .expect("seed preset 2");
        }

        let ui_dir = repo_root().join("ui");
        let midi = MidiBridge::mock(DEFAULT_VIRTUAL_PORT_NAME);
        let allowlist = HostAllowlist::new(0, vec![]);
        let state = HubState::new("test-hub", token.clone(), allowlist, ui_dir, db, midi, profiles);
        let (listener, addr, state) =
            bind_and_prepare("127.0.0.1:0".parse().unwrap(), state)
                .await
                .expect("bind :0");
        let app = build_router(state.clone());
        let handle = tokio::spawn(async move {
            let _ = axum::serve(listener, app).await;
        });
        Self {
            addr,
            token,
            state,
            handle,
        }
    }

    fn ws_url(&self) -> String {
        format!("ws://{}/v1/ws", self.addr)
    }

    async fn raw_http_get(&self, path: &str, extra_headers: &[(&str, &str)]) -> (u16, String, String) {
        self.raw_http_req("GET", path, extra_headers, None).await
    }

    async fn raw_http_req(
        &self,
        method: &str,
        path: &str,
        extra_headers: &[(&str, &str)],
        body: Option<&str>,
    ) -> (u16, String, String) {
        let mut stream = TcpStream::connect(self.addr).await.unwrap();
        let has_host = extra_headers
            .iter()
            .any(|(k, _)| k.eq_ignore_ascii_case("host"));
        let mut req = format!("{method} {path} HTTP/1.1\r\n");
        if !has_host {
            req.push_str(&format!("Host: {}\r\n", self.addr));
        }
        for (k, v) in extra_headers {
            req.push_str(&format!("{k}: {v}\r\n"));
        }
        if let Some(b) = body {
            req.push_str("Content-Type: application/json\r\n");
            req.push_str(&format!("Content-Length: {}\r\n", b.len()));
        }
        req.push_str("Connection: close\r\n\r\n");
        if let Some(b) = body {
            req.push_str(b);
        }
        stream.write_all(req.as_bytes()).await.unwrap();

        let mut buf = Vec::new();
        stream.read_to_end(&mut buf).await.unwrap();
        let raw = String::from_utf8_lossy(&buf).into_owned();
        let (head, resp_body) = raw.split_once("\r\n\r\n").unwrap_or((&raw, ""));
        let status_line = head.lines().next().unwrap_or("");
        let code: u16 = status_line
            .split_whitespace()
            .nth(1)
            .and_then(|s| s.parse().ok())
            .unwrap_or(0);
        (code, head.to_string(), resp_body.to_string())
    }
}

impl Drop for TestServer {
    fn drop(&mut self) {
        self.handle.abort();
    }
}

fn extract_html_refs(html: &str) -> Vec<String> {
    let mut refs = Vec::new();
    for attr in ["href=\"", "src=\""] {
        let mut rest = html;
        while let Some(pos) = rest.find(attr) {
            let after = &rest[pos + attr.len()..];
            if let Some(end) = after.find('"') {
                refs.push(after[..end].to_string());
                rest = &after[end + 1..];
            } else {
                break;
            }
        }
    }
    refs
}

fn resolve_relative(base_path: &str, rel: &str) -> String {
    if rel.starts_with('/') {
        return rel.to_string();
    }
    let dir = match base_path.rfind('/') {
        Some(idx) => &base_path[..=idx],
        None => "/",
    };
    let mut segs: Vec<&str> = dir.split('/').filter(|s| !s.is_empty()).collect();
    for part in rel.split('/') {
        match part {
            "" | "." => {}
            ".." => {
                segs.pop();
            }
            other => segs.push(other),
        }
    }
    format!("/{}", segs.join("/"))
}

async fn connect_authed_ws(
    url: &str,
    token: &str,
    kind: ClientKind,
    name: &str,
) -> (
    tokio_tungstenite::WebSocketStream<tokio_tungstenite::MaybeTlsStream<TcpStream>>,
    WireEnvelope,
) {
    let (mut ws, _) = tokio_tungstenite::connect_async(url)
        .await
        .expect("ws connect");
    let hello = WireEnvelope::new(
        Some(1),
        WireMessage::Hello {
            client_kind: kind,
            client_name: name.into(),
            token: token.into(),
        },
    );
    ws.send(WsMessage::Text(serde_json::to_string(&hello).unwrap().into()))
        .await
        .unwrap();
    let msg = tokio::time::timeout(Duration::from_secs(2), ws.next())
        .await
        .expect("welcome timeout")
        .expect("welcome stream")
        .expect("welcome frame");
    let txt = msg.into_text().expect("welcome text");
    let env: WireEnvelope = serde_json::from_str(&txt).expect("welcome json");
    assert!(matches!(env.message, WireMessage::Welcome { .. }));
    (ws, env)
}

#[test]
fn token_file_enforces_0600_and_rejects_insecure_mode() {
    let dir = std::env::temp_dir().join(format!("patchscreen-tok-test-{}", std::process::id()));
    let _ = std::fs::remove_dir_all(&dir);
    let path = dir.join("hub.token");
    let tok1 = load_or_create_token(&path).expect("create token");
    assert_eq!(tok1.len(), 64);

    #[cfg(unix)]
    {
        use std::os::unix::fs::PermissionsExt;
        let mode = std::fs::metadata(&path).unwrap().permissions().mode() & 0o777;
        assert_eq!(mode, 0o600);

        // Reload works when 0600.
        let tok2 = load_or_create_token(&path).expect("reload token");
        assert_eq!(tok1, tok2);

        // Group/world readable MUST be rejected.
        std::fs::set_permissions(&path, std::fs::Permissions::from_mode(0o644)).unwrap();
        assert!(load_or_create_token(&path).is_err());
    }
    let _ = std::fs::remove_dir_all(&dir);
}

#[tokio::test]
async fn security_rejects_bad_host_query_token_origin_and_unauth_ws() {
    let srv = TestServer::start(
        vec![("xl7".into(), "E-MU XL-7".into(), 0, load_xl7_profile())],
        false,
    )
    .await;

    // 1. Public /v1/hub works and carries mandatory security headers.
    let (code, headers, body) = srv.raw_http_get("/v1/hub", &[]).await;
    assert_eq!(code, 200);
    let h_lower = headers.to_ascii_lowercase();
    assert!(h_lower.contains("referrer-policy: no-referrer"));
    assert!(h_lower.contains("x-content-type-options: nosniff"));
    assert!(h_lower.contains("x-frame-options: deny"));
    assert!(h_lower.contains("content-security-policy: default-src 'self'; script-src 'self';"));
    assert!(h_lower.contains("frame-ancestors 'none'"));
    assert!(!h_lower.contains("access-control-allow-origin: *"));
    assert!(body.contains("\"wire_version\":\"0.1\""));

    // 2. Bad Host header rejected (421 Misdirected Request).
    let (bad_host_code, _, _) = srv
        .raw_http_get("/v1/hub", &[("Host", "evil.example:48100")])
        .await;
    assert!(bad_host_code == 403 || bad_host_code == 421);

    // 3. ?token= query authentication rejected (400 Bad Request).
    let (qtok_code, _, _) = srv.raw_http_get("/screen/xl7?token=secret", &[]).await;
    assert_eq!(qtok_code, 400);
    let (qtok_ws, _, _) = srv.raw_http_get("/v1/ws?token=secret", &[]).await;
    assert_eq!(qtok_ws, 400);

    // 4. Protected REST endpoints require Bearer token.
    let (unauth_inst, _, _) = srv.raw_http_get("/v1/instruments", &[]).await;
    assert_eq!(unauth_inst, 401);
    let bearer = format!("Bearer {}", srv.token);
    let (auth_inst, _, inst_body) = srv
        .raw_http_get("/v1/instruments", &[("Authorization", &bearer)])
        .await;
    assert_eq!(auth_inst, 200);
    assert!(inst_body.contains("\"inst_id\":\"xl7\""));

    let (auth_schema, _, schema_body) = srv
        .raw_http_get("/v1/instruments/xl7/schema", &[("Authorization", &bearer)])
        .await;
    assert_eq!(auth_schema, 200);
    assert!(!schema_body.contains("codecs"));

    // 5. Origin: null and foreign Origin rejected on /v1/ws upgrade (403).
    let mut null_req = srv.ws_url().into_client_request().unwrap();
    null_req
        .headers_mut()
        .insert("Origin", HeaderValue::from_static("null"));
    let null_err = tokio_tungstenite::connect_async(null_req)
        .await
        .expect_err("Origin: null must be rejected");
    assert!(format!("{null_err}").contains("403"));

    let mut evil_req = srv.ws_url().into_client_request().unwrap();
    evil_req
        .headers_mut()
        .insert("Origin", HeaderValue::from_static("http://evil.example"));
    let evil_err = tokio_tungstenite::connect_async(evil_req)
        .await
        .expect_err("foreign Origin must be rejected");
    assert!(format!("{evil_err}").contains("403"));

    // 6. Unauthenticated loopback WS closed with 4401.
    let (mut ws, _) = tokio_tungstenite::connect_async(srv.ws_url())
        .await
        .expect("loopback ws upgrades before hello deadline");
    let bad_hello = WireEnvelope::new(
        Some(1),
        WireMessage::Hello {
            client_kind: ClientKind::Screen,
            client_name: "Evil Tab".into(),
            token: "wrong-token".into(),
        },
    );
    ws.send(WsMessage::Text(serde_json::to_string(&bad_hello).unwrap().into()))
        .await
        .unwrap();
    let close = tokio::time::timeout(Duration::from_secs(2), ws.next())
        .await
        .expect("close timeout")
        .expect("close item")
        .expect("close frame");
    match close {
        WsMessage::Close(Some(frame)) => {
            assert_eq!(u16::from(frame.code), 4401);
        }
        other => panic!("expected close 4401, got {other:?}"),
    }
}

#[tokio::test]
async fn static_ui_routes_resolve_every_index_html_asset() {
    let srv = TestServer::start(
        vec![("xl7".into(), "E-MU XL-7".into(), 0, load_xl7_profile())],
        false,
    )
    .await;

    for entry in ["/screen/xl7", "/screen/follow", "/shell/", "/ui/shell/"] {
        let (code, headers, html) = srv.raw_http_get(entry, &[]).await;
        assert_eq!(code, 200, "entry route {entry} must return 200");
        assert!(headers.to_ascii_lowercase().contains("text/html"));

        let refs = extract_html_refs(&html);
        assert!(
            refs.len() >= 15,
            "expected all index.html css/js references, got {}",
            refs.len()
        );
        for rel in refs {
            let resolved = resolve_relative(entry, &rel);
            let (acode, ahead, _) = srv.raw_http_get(&resolved, &[]).await;
            assert_eq!(
                acode, 200,
                "asset {rel} resolved from {entry} -> {resolved} returned {acode}"
            );
            let hl = ahead.to_ascii_lowercase();
            if rel.ends_with(".css") {
                assert!(hl.contains("text/css"), "expected text/css for {resolved}");
            } else if rel.ends_with(".js") {
                assert!(
                    hl.contains("javascript"),
                    "expected javascript MIME for {resolved}"
                );
            }
        }
    }

    // Also verify direct /ui/components/dom.js and /ui/stages/custom-grid.js return 200.
    for extra in [
        "/ui/components/dom.js",
        "/ui/stages/custom-grid.js",
        "/components/dom.js",
        "/stages/custom-grid.js",
    ] {
        let (c, _, _) = srv.raw_http_get(extra, &[]).await;
        assert_eq!(c, 200, "{extra} must return 200");
    }
}

#[tokio::test]
async fn binary_0x53_signed_unsigned_and_unsupported_str_error() {
    let srv = TestServer::start(
        vec![("edge".into(), "Edge Test".into(), 0, load_binary_edge_profile())],
        false,
    )
    .await;

    let (mut ws, _) =
        connect_authed_ws(&srv.ws_url(), &srv.token, ClientKind::Screen, "Test Screen").await;

    // Subscribe so deltas come back to us.
    let sub = WireEnvelope::new(
        Some(2),
        WireMessage::Subscribe {
            inst_id: "edge".into(),
            parts: Default::default(),
            follow_hw_touch: false,
        },
    );
    ws.send(WsMessage::Text(serde_json::to_string(&sub).unwrap().into()))
        .await
        .unwrap();
    let snap = ws.next().await.unwrap().unwrap();
    assert!(snap.into_text().unwrap().contains("state_snapshot"));

    // 1. Signed -1 round-trip (index 1, i16_le -> FF FF).
    let neg_frame = BinaryFrame {
        frame_type: BinaryFrameType::ParamSet,
        inst_slot: 0,
        part: 1,
        param_index: 1,
        raw_value: -1,
        rev: 0,
    }
    .encode(BinaryEncoding::I16Le)
    .unwrap();
    ws.send(WsMessage::Binary(neg_frame.to_vec().into()))
        .await
        .unwrap();
    let delta_neg = ws.next().await.unwrap().unwrap().into_data();
    let decoded_neg = BinaryFrame::decode(&delta_neg, BinaryEncoding::I16Le).unwrap();
    assert_eq!(decoded_neg.frame_type, BinaryFrameType::ParamDelta);
    assert_eq!(decoded_neg.raw_value, -1);

    // 2. Unsigned 50000 round-trip (index 2, u16_le).
    let big_frame = BinaryFrame {
        frame_type: BinaryFrameType::ParamSet,
        inst_slot: 0,
        part: 1,
        param_index: 2,
        raw_value: 50_000,
        rev: 0,
    }
    .encode(BinaryEncoding::U16Le)
    .unwrap();
    ws.send(WsMessage::Binary(big_frame.to_vec().into()))
        .await
        .unwrap();
    let delta_big = ws.next().await.unwrap().unwrap().into_data();
    let decoded_big = BinaryFrame::decode(&delta_big, BinaryEncoding::U16Le).unwrap();
    assert_eq!(decoded_big.frame_type, BinaryFrameType::ParamDelta);
    assert_eq!(decoded_big.raw_value, 50_000);

    // 3. String param (index 3, JsonOnly) MUST emit BINARY_UNSUPPORTED_TYPE without crashing.
    let bad_str = [0x53, 0x01, 0x00, 0x01, 0x03, 0x00, 0x00, 0x00, 0x00, 0x00, 0x00, 0x00];
    ws.send(WsMessage::Binary(bad_str.to_vec().into()))
        .await
        .unwrap();
    let err_txt = ws.next().await.unwrap().unwrap().into_text().unwrap();
    let err_env: WireEnvelope = serde_json::from_str(&err_txt).unwrap();
    match err_env.message {
        WireMessage::Error { code, .. } => assert_eq!(code, ErrorCode::BinaryUnsupportedType),
        other => panic!("expected BINARY_UNSUPPORTED_TYPE, got {other:?}"),
    }
}

#[tokio::test]
async fn fts5_search_multi_client_recall_broadcast_rename_and_sysex_strip() {
    let srv = TestServer::start(
        vec![("xl7".into(), "E-MU XL-7".into(), 0, load_xl7_profile())],
        true,
    )
    .await;

    let (mut screen1, _) =
        connect_authed_ws(&srv.ws_url(), &srv.token, ClientKind::Screen, "Screen 1").await;
    let (mut screen2, _) =
        connect_authed_ws(&srv.ws_url(), &srv.token, ClientKind::Screen, "Screen 2").await;
    let (mut bridge1, _) =
        connect_authed_ws(&srv.ws_url(), &srv.token, ClientKind::DawBridge, "Logic Master").await;
    let (mut bridge2, _) =
        connect_authed_ws(&srv.ws_url(), &srv.token, ClientKind::DawBridge, "Other Track").await;

    for ws in [&mut screen1, &mut screen2] {
        let sub = WireEnvelope::new(
            Some(2),
            WireMessage::Subscribe {
                inst_id: "xl7".into(),
                parts: Default::default(),
                follow_hw_touch: true,
            },
        );
        ws.send(WsMessage::Text(serde_json::to_string(&sub).unwrap().into()))
            .await
            .unwrap();
        let _snap = ws.next().await.unwrap().unwrap();
    }

    // 1. FTS5 preset_search returns matching hit.
    let search = WireEnvelope::new(
        Some(10),
        WireMessage::PresetSearch {
            inst_id: "xl7".into(),
            query: "ZPlane".into(),
            category: None,
            limit: Some(10),
        },
    );
    screen1
        .send(WsMessage::Text(serde_json::to_string(&search).unwrap().into()))
        .await
        .unwrap();
    let res_env: WireEnvelope = serde_json::from_str(
        &screen1.next().await.unwrap().unwrap().into_text().unwrap(),
    )
    .unwrap();
    assert_eq!(res_env.seq, Some(10));
    match res_env.message {
        WireMessage::PresetResults { hits } => {
            assert_eq!(hits.len(), 1);
            assert_eq!(hits[0].preset_id, "p-acid-01");
        }
        other => panic!("expected preset_results, got {other:?}"),
    }

    // 2. DAW Bridge ownership claim + conflict check.
    let claim1 = WireEnvelope::new(
        Some(11),
        WireMessage::PartClaim {
            inst_id: "xl7".into(),
            mode: ClaimMode::Multi,
            part: None,
            project_key: "proj-alpha".into(),
            bridge_label: "Logic Master".into(),
            force: false,
        },
    );
    bridge1
        .send(WsMessage::Text(serde_json::to_string(&claim1).unwrap().into()))
        .await
        .unwrap();
    let ack1: WireEnvelope = serde_json::from_str(
        &bridge1.next().await.unwrap().unwrap().into_text().unwrap(),
    )
    .unwrap();
    assert!(matches!(
        ack1.message,
        WireMessage::PartClaimAck { accepted: true, .. }
    ));

    let claim2 = WireEnvelope::new(
        Some(12),
        WireMessage::PartClaim {
            inst_id: "xl7".into(),
            mode: ClaimMode::Part,
            part: Some(1),
            project_key: "proj-beta".into(),
            bridge_label: "Other Track".into(),
            force: false,
        },
    );
    bridge2
        .send(WsMessage::Text(serde_json::to_string(&claim2).unwrap().into()))
        .await
        .unwrap();
    let ack2: WireEnvelope = serde_json::from_str(
        &bridge2.next().await.unwrap().unwrap().into_text().unwrap(),
    )
    .unwrap();
    assert!(matches!(
        ack2.message,
        WireMessage::PartClaimAck { accepted: false, .. }
    ));
    let err2: WireEnvelope = serde_json::from_str(
        &bridge2.next().await.unwrap().unwrap().into_text().unwrap(),
    )
    .unwrap();
    assert!(matches!(
        err2.message,
        WireMessage::Error {
            code: ErrorCode::OwnershipConflict,
            ..
        }
    ));

    // 3. Simultaneous daw_bridge recall_snapshot -> updates screen1 & screen2 via 0x02 delta!
    let recall = WireEnvelope::new(
        Some(19),
        WireMessage::RecallSnapshot {
            inst_id: "xl7".into(),
            project_key: "proj-alpha".into(),
            tier: RecallTier::Tier1MultiMacro,
            parts: vec![RecallPartState {
                part: 1,
                bank_cc0: Some(0),
                bank_cc32: Some(0),
                program: Some(14),
                values: BTreeMap::from([("layer1.filter.cutoff".into(), serde_json::json!(84))]),
                deep_blob_sha256: None,
            }],
            focused_edit_part: None,
            allow_flash_writes: false,
        },
    );
    bridge1
        .send(WsMessage::Text(serde_json::to_string(&recall).unwrap().into()))
        .await
        .unwrap();

    let rr_env: WireEnvelope = serde_json::from_str(
        &bridge1.next().await.unwrap().unwrap().into_text().unwrap(),
    )
    .unwrap();
    match rr_env.message {
        WireMessage::RecallResult {
            status,
            flash_writes_count,
            bytes_sent,
            ..
        } => {
            assert_eq!(status, RecallStatus::Ok);
            assert_eq!(flash_writes_count, 0);
            assert!(bytes_sent > 0);
        }
        other => panic!("expected recall_result, got {other:?}"),
    }

    let s1_delta = tokio::time::timeout(Duration::from_secs(2), screen1.next())
        .await
        .expect("screen1 delta timeout")
        .unwrap()
        .unwrap()
        .into_data();
    let decoded_delta = BinaryFrame::decode(&s1_delta, BinaryEncoding::U16Le).unwrap();
    assert_eq!(decoded_delta.frame_type, BinaryFrameType::ParamDelta);
    assert_eq!(decoded_delta.part, 1);
    assert_eq!(decoded_delta.raw_value, 84);

    // Second identical recall hits diff-on-recall -> 0 B sent!
    bridge1
        .send(WsMessage::Text(serde_json::to_string(&recall).unwrap().into()))
        .await
        .unwrap();
    let rr2_env: WireEnvelope = serde_json::from_str(
        &bridge1.next().await.unwrap().unwrap().into_text().unwrap(),
    )
    .unwrap();
    match rr2_env.message {
        WireMessage::RecallResult { bytes_sent, .. } => assert_eq!(bytes_sent, 0),
        other => panic!("expected recall_result 0 B, got {other:?}"),
    }

    // 4. control_rename broadcast from screen1 -> screen2.
    let rename = WireEnvelope::new(
        Some(20),
        WireMessage::ControlRename {
            inst_id: "xl7".into(),
            part: Some(1),
            param_id: "layer1.filter.cutoff".into(),
            label: "Growl".into(),
        },
    );
    screen1
        .send(WsMessage::Text(serde_json::to_string(&rename).unwrap().into()))
        .await
        .unwrap();
    // Drain screen2's recall delta first, then read rename.
    let _s2_delta = screen2.next().await.unwrap().unwrap();
    let s2_rename: WireEnvelope = serde_json::from_str(
        &screen2.next().await.unwrap().unwrap().into_text().unwrap(),
    )
    .unwrap();
    assert!(matches!(
        s2_rename.message,
        WireMessage::ControlRename { label, .. } if label == "Growl"
    ));

    // 5. E-MU F0 18 0F ... F7 SysEx stripped from DAW-facing Virtual MIDI Out.
    srv.state.handle_raw_din_in(
        &[0xF0, 0x18, 0x0F, 0x00, 0x55, 0x01, 0x02, 0x04, 0x08, 0x05, 0x00, 0xF7],
        999_999,
    );
    assert!(srv.state.midi.mock_daw_out_log().is_empty());
    assert_eq!(srv.state.midi.emu_sysex_stripped_count(), 1);
}

#[tokio::test]
async fn ui_shell_live_wiring_e2e() {
    let srv = TestServer::start(
        vec![("xl7-main".into(), "E-MU XL-7".into(), 0, load_xl7_profile())],
        false,
    )
    .await;

    // 1. Verify GET / redirects to /shell/ and /shell redirects to /shell/.
    let (root_code, root_headers, _) = srv.raw_http_get("/", &[]).await;
    assert_eq!(root_code, 307, "GET / must temporarily redirect to /shell/");
    let root_loc = root_headers
        .lines()
        .find_map(|l| {
            let (k, v) = l.split_once(':')?;
            if k.eq_ignore_ascii_case("location") {
                Some(v.trim().to_string())
            } else {
                None
            }
        })
        .expect("GET / must include Location header");
    assert_eq!(root_loc, "/shell/");

    let (shell_noslash_code, shell_noslash_headers, _) = srv.raw_http_get("/shell", &[]).await;
    assert!(
        (300..400).contains(&shell_noslash_code),
        "GET /shell must redirect cleanly to /shell/, got {shell_noslash_code}"
    );
    let shell_loc = shell_noslash_headers
        .lines()
        .find_map(|l| {
            let (k, v) = l.split_once(':')?;
            if k.eq_ignore_ascii_case("location") {
                Some(v.trim().to_string())
            } else {
                None
            }
        })
        .expect("GET /shell must include Location header");
    assert_eq!(shell_loc, "/shell/");

    // 2. Verify /shell/ and /screen/xl7-main return 200 and ALL 4 CSS + 21 JS assets resolve.
    for entry in ["/shell/", "/screen/xl7-main"] {
        let (code, headers, html) = srv.raw_http_get(entry, &[]).await;
        assert_eq!(code, 200, "entry route {entry} must return 200");
        assert!(headers.to_ascii_lowercase().contains("text/html"));

        let refs = extract_html_refs(&html);
        let css_refs: Vec<&String> = refs.iter().filter(|r| r.ends_with(".css")).collect();
        let js_refs: Vec<&String> = refs.iter().filter(|r| r.ends_with(".js")).collect();
        assert_eq!(
            css_refs.len(),
            4,
            "expected 4 CSS stylesheets referenced by ui/shell/index.html, got {:?}",
            css_refs
        );
        for expected_css in [
            "./tokens.css",
            "../components/chrome.css",
            "./shell.css",
            "../components/components.css",
        ] {
            assert!(
                css_refs.iter().any(|r| r.as_str() == expected_css),
                "expected stylesheet {expected_css} in ui/shell/index.html, got {:?}",
                css_refs
            );
        }
        assert!(
            js_refs.len() >= 15 && js_refs.len() <= 22,
            "expected 15..=22 JS files referenced by ui/shell/index.html, got {} ({:?})",
            js_refs.len(),
            js_refs
        );

        for rel in &refs {
            let resolved = resolve_relative(entry, rel);
            let (acode, ahead, _) = srv.raw_http_get(&resolved, &[]).await;
            assert_eq!(
                acode, 200,
                "asset {rel} resolved from {entry} -> {resolved} returned {acode}"
            );
            let hl = ahead.to_ascii_lowercase();
            if rel.ends_with(".css") {
                assert!(hl.contains("text/css"), "expected text/css for {resolved}");
            } else if rel.ends_with(".js") {
                assert!(
                    hl.contains("javascript"),
                    "expected javascript MIME for {resolved}"
                );
            }
        }
    }

    // 3. Verify GET /v1/instruments/xl7-main/schema returns quick_edit.knob_a..p at indices 18..33.
    let bearer = format!("Bearer {}", srv.token);
    let (schema_code, _, schema_body) = srv
        .raw_http_get(
            "/v1/instruments/xl7-main/schema",
            &[("Authorization", &bearer)],
        )
        .await;
    assert_eq!(schema_code, 200);
    let schema_json: serde_json::Value =
        serde_json::from_str(&schema_body).expect("schema JSON must parse");
    let params = schema_json["parameters"]
        .as_array()
        .expect("schema must contain parameters array");
    for offset in 0..16u16 {
        let letter = (b'a' + offset as u8) as char;
        let expected_id = format!("quick_edit.knob_{letter}");
        let expected_idx = 18 + offset;
        let found = params
            .iter()
            .find(|p| p["id"].as_str() == Some(&expected_id))
            .unwrap_or_else(|| panic!("missing parameter {expected_id} in schema"));
        assert_eq!(
            found["index"].as_u64(),
            Some(expected_idx as u64),
            "expected {expected_id} at index {expected_idx}"
        );
    }

    // 4. Connect two WS screen clients and subscribe both to xl7-main.
    let (mut client1, _) =
        connect_authed_ws(&srv.ws_url(), &srv.token, ClientKind::Screen, "Screen 1").await;
    let (mut client2, _) =
        connect_authed_ws(&srv.ws_url(), &srv.token, ClientKind::Screen, "Screen 2").await;

    for ws in [&mut client1, &mut client2] {
        let sub = WireEnvelope::new(
            Some(2),
            WireMessage::Subscribe {
                inst_id: "xl7-main".into(),
                parts: Default::default(),
                follow_hw_touch: false,
            },
        );
        ws.send(WsMessage::Text(serde_json::to_string(&sub).unwrap().into()))
            .await
            .unwrap();
        let snap = tokio::time::timeout(Duration::from_secs(2), ws.next())
            .await
            .expect("state_snapshot timeout")
            .expect("state_snapshot stream")
            .expect("state_snapshot frame");
        assert!(snap.into_text().unwrap().contains("state_snapshot"));
    }

    // Client 1 sends gesture_begin, 12-byte 0x53 ParamSet (18, 88), gesture_end, control_rename.
    let gbegin = WireEnvelope::new(
        Some(10),
        WireMessage::GestureBegin {
            inst_id: "xl7-main".into(),
            part: 1,
            param_id: "quick_edit.knob_a".into(),
        },
    );
    client1
        .send(WsMessage::Text(serde_json::to_string(&gbegin).unwrap().into()))
        .await
        .unwrap();

    let pset = BinaryFrame {
        frame_type: BinaryFrameType::ParamSet,
        inst_slot: 0,
        part: 1,
        param_index: 18,
        raw_value: 88,
        rev: 0,
    }
    .encode(BinaryEncoding::U16Le)
    .unwrap();
    assert_eq!(pset.len(), 12);
    assert_eq!(pset[0], 0x53);
    client1
        .send(WsMessage::Binary(pset.to_vec().into()))
        .await
        .unwrap();

    let gend = WireEnvelope::new(
        Some(11),
        WireMessage::GestureEnd {
            inst_id: "xl7-main".into(),
            part: 1,
            param_id: "quick_edit.knob_a".into(),
            final_value: serde_json::json!(88),
        },
    );
    client1
        .send(WsMessage::Text(serde_json::to_string(&gend).unwrap().into()))
        .await
        .unwrap();

    let rename = WireEnvelope::new(
        Some(12),
        WireMessage::ControlRename {
            inst_id: "xl7-main".into(),
            part: Some(1),
            param_id: "quick_edit.knob_a".into(),
            label: "Acid Bite".into(),
        },
    );
    client1
        .send(WsMessage::Text(serde_json::to_string(&rename).unwrap().into()))
        .await
        .unwrap();

    // Verify client 2 receives 0x02 ParamDelta (param_index = 18, value = 88) and control_rename broadcast.
    let mut saw_param_delta = false;
    let mut saw_control_rename = false;
    let deadline = tokio::time::Instant::now() + Duration::from_secs(2);
    while !(saw_param_delta && saw_control_rename) {
        let msg = tokio::time::timeout_at(deadline, client2.next())
            .await
            .expect("client2 broadcast timeout")
            .expect("client2 stream ended")
            .expect("client2 frame error");
        match msg {
            WsMessage::Binary(bytes) => {
                let decoded = BinaryFrame::decode(&bytes, BinaryEncoding::U16Le)
                    .expect("valid 0x53 binary frame");
                if decoded.frame_type == BinaryFrameType::ParamDelta
                    && decoded.param_index == 18
                    && decoded.raw_value == 88
                {
                    saw_param_delta = true;
                }
            }
            WsMessage::Text(txt) => {
                let env: WireEnvelope = serde_json::from_str(&txt).expect("valid wire JSON");
                if let WireMessage::ControlRename {
                    param_id, label, ..
                } = env.message
                    && param_id == "quick_edit.knob_a"
                    && label == "Acid Bite"
                {
                    saw_control_rename = true;
                }
            }
            _ => {}
        }
    }
    assert!(saw_param_delta, "client2 must receive 0x02 ParamDelta");
    assert!(
        saw_control_rename,
        "client2 must receive control_rename broadcast"
    );

    // 5. Verify Hub ShadowState stores value 88 at (1, 18) and custom label "Acid Bite" at (1, 18).
    let guard = srv.state.inner.lock().unwrap();
    let inst = guard
        .instruments
        .get("xl7-main")
        .expect("xl7-main instrument");
    assert_eq!(inst.shadow.values.get(&(1, 18)), Some(&88));
    assert_eq!(
        inst.shadow.custom_labels.get(&(1, 18)).map(String::as_str),
        Some("Acid Bite")
    );
}

#[test]
fn daw_virtual_in_routes_through_priority_mux_and_throttles_q2() {
    let db = EngineDb::open_in_memory().expect("in-memory sqlite db");
    let midi = MidiBridge::mock(DEFAULT_VIRTUAL_PORT_NAME);
    let allowlist = HostAllowlist::new(0, vec![]);
    let state = HubState::new(
        "test-hub",
        patchscreen_hub::auth::generate_token_hex(),
        allowlist,
        repo_root().join("ui"),
        db,
        midi.clone(),
        vec![("xl7".into(), "E-MU XL-7".into(), 0, load_xl7_profile())],
    );

    // Feed 0xFA Start + Note On [0x90, 60, 100] via DAW Virtual In.
    state.handle_daw_virtual_in(&[0xFA, 0x90, 60, 100], 1_000);

    let din_log = midi.mock_din_out_log();
    assert!(
        din_log.contains(&vec![0x90, 60, 100]),
        "Note On must drain immediately to DIN out log, got {din_log:?}"
    );
    assert!(
        din_log.contains(&vec![0xFA]),
        "0xFA Start must drain immediately to DIN out log, got {din_log:?}"
    );

    let mut guard = state.inner.lock().unwrap();
    let inst = guard.instruments.get_mut("xl7").unwrap();
    assert!(inst.mux.transport_playing());
    assert!(inst.mux.q1_idle_ms(1_005) < 10);

    // Enqueue 2 Q2 SysEx edits -> must serialize as K=1 (not K=8) while transport playing & Q1 busy.
    inst.mux
        .enqueue_q2(
            patchscreen_engine::Q2EditItem {
                device_id: inst.device_id,
                part: 1,
                param_index: 10,
                value: 80,
                preset_context: None,
            },
            1_005,
        )
        .unwrap();
    inst.mux
        .enqueue_q2(
            patchscreen_engine::Q2EditItem {
                device_id: inst.device_id,
                part: 1,
                param_index: 11,
                value: 45,
                preset_context: None,
            },
            1_005,
        )
        .unwrap();
    // Enqueue 2 Q2 SysEx edits -> must serialize in K=1 single-edit mode (not K=8 batch)
    // while transport playing & Q1 busy. The first frame includes 3 context-prefix pairs
    // from initial null tx_context plus 1 edit pair (q2_edits.len() == 1, q2_depth == 1 left).
    let out = inst
        .mux
        .poll_tx(&inst.profile, 1_005)
        .expect("Q2 edit should drain immediately");
    assert_eq!(out.priority, patchscreen_engine::TxPriority::Q2ParamEdit);
    assert_eq!(
        out.q2_edits.len(),
        1,
        "Q2 must throttle to single-edit mode (not K=8 batch) when DAW is playing/busy"
    );
    assert_eq!(inst.mux.q2_depth(), 1, "second Q2 edit must remain queued");
    assert!(!inst.mux.q2_batch_allowed(&inst.profile, 1_005));

    // Once tx_context is established, the next edit emits strictly 1 wire pair (K=1).
    let out2 = inst
        .mux
        .poll_tx(&inst.profile, 1_100)
        .expect("second Q2 edit should drain after rate-limit interval");
    assert_eq!(out2.priority, patchscreen_engine::TxPriority::Q2ParamEdit);
    assert_eq!(out2.q2_edits.len(), 1);
    assert_eq!(out2.q2_pair_count, 1, "second Q2 edit must serialize as K=1");
}

#[tokio::test]
async fn physical_din_cc_updates_shadow_ui_and_follow_mode() {
    let srv = TestServer::start(
        vec![("xl7".into(), "E-MU XL-7".into(), 0, load_xl7_profile())],
        false,
    )
    .await;

    let (mut ws, _) =
        connect_authed_ws(&srv.ws_url(), &srv.token, ClientKind::Screen, "Screen Follow").await;
    let sub = WireEnvelope::new(
        Some(2),
        WireMessage::Subscribe {
            inst_id: "xl7".into(),
            parts: Default::default(),
            follow_hw_touch: true,
        },
    );
    ws.send(WsMessage::Text(serde_json::to_string(&sub).unwrap().into()))
        .await
        .unwrap();
    let _snap = ws.next().await.unwrap().unwrap();

    // Feed CC74=108 on ch1 + CC71=88 on ch2 with interleaved 0xF8 Clock byte.
    srv.state
        .handle_raw_din_in(&[0xB0, 74, 108, 0xB1, 71, 0xF8, 88], 50_000);

    // Verify 0xF8 forwarded cleanly to Virtual Out alongside both CCs.
    assert_eq!(
        srv.state.midi.mock_daw_out_log(),
        vec![vec![0xB0, 74, 108], vec![0xF8], vec![0xB1, 71, 88]]
    );

    // Verify ShadowState updated (1, 18) = 108 and (2, 19) = 88.
    {
        let guard = srv.state.inner.lock().unwrap();
        let inst = guard.instruments.get("xl7").unwrap();
        assert_eq!(inst.shadow.values.get(&(1, 18)), Some(&108));
        assert_eq!(inst.shadow.values.get(&(2, 19)), Some(&88));
    }

    // Verify subscribed WS screen receives both 0x53 0x02 deltas + hw_activity for knob_b on part 2.
    let mut saw_18 = false;
    let mut saw_19 = false;
    let mut saw_hw_knob_b = false;
    let deadline = tokio::time::Instant::now() + Duration::from_secs(2);
    while !(saw_18 && saw_19 && saw_hw_knob_b) {
        let msg = tokio::time::timeout_at(deadline, ws.next())
            .await
            .expect("WS DIN CC broadcast timeout")
            .unwrap()
            .unwrap();
        match msg {
            WsMessage::Binary(bytes) => {
                let decoded = BinaryFrame::decode(&bytes, BinaryEncoding::U16Le).unwrap();
                if decoded.frame_type == BinaryFrameType::ParamDelta {
                    if decoded.part == 1 && decoded.param_index == 18 && decoded.raw_value == 108 {
                        saw_18 = true;
                    }
                    if decoded.part == 2 && decoded.param_index == 19 && decoded.raw_value == 88 {
                        saw_19 = true;
                    }
                }
            }
            WsMessage::Text(txt) => {
                let env: WireEnvelope = serde_json::from_str(&txt).unwrap();
                if let WireMessage::HwActivity {
                    part: 2,
                    kind: patchscreen_core::wire::HwActivityKind::Knob,
                    param_id: Some(pid),
                    ..
                } = env.message
                    && pid == "quick_edit.knob_b"
                {
                    saw_hw_knob_b = true;
                }
            }
            _ => {}
        }
    }
    assert!(saw_18 && saw_19 && saw_hw_knob_b);

    // E-MU SysEx remains stripped from mock_daw_out_log.
    let before = srv.state.midi.mock_daw_out_log().len();
    srv.state.handle_raw_din_in(
        &[0xF0, 0x18, 0x0F, 0x00, 0x55, 0x01, 0x02, 0x04, 0x08, 0x05, 0x00, 0xF7],
        50_100,
    );
    assert_eq!(srv.state.midi.mock_daw_out_log().len(), before);
    assert_eq!(srv.state.midi.emu_sysex_stripped_count(), 1);
}

#[tokio::test]
async fn starter_presets_search_and_audition_emit_ram_midi_zero_flash() {
    let srv = TestServer::start(
        vec![("xl7".into(), "E-MU XL-7".into(), 0, load_xl7_profile())],
        false,
    )
    .await;

    let (mut ws, _) =
        connect_authed_ws(&srv.ws_url(), &srv.token, ClientKind::Screen, "Screen").await;

    let search = WireEnvelope::new(
        Some(10),
        WireMessage::PresetSearch {
            inst_id: "xl7".into(),
            query: "Acid".into(),
            category: None,
            limit: Some(10),
        },
    );
    ws.send(WsMessage::Text(serde_json::to_string(&search).unwrap().into()))
        .await
        .unwrap();
    let res_env: WireEnvelope = serde_json::from_str(
        &ws.next().await.unwrap().unwrap().into_text().unwrap(),
    )
    .unwrap();
    match res_env.message {
        WireMessage::PresetResults { hits } => {
            assert_eq!(hits.len(), 1);
            assert_eq!(hits[0].preset_id, "xl7-acid-sweep");
            assert_eq!(hits[0].name, "Z-Plane Acid Line");
        }
        other => panic!("expected preset_results, got {other:?}"),
    }

    let audition = WireEnvelope::new(
        Some(11),
        WireMessage::PresetAudition {
            inst_id: "xl7".into(),
            part: 1,
            preset_id: "xl7-acid-sweep".into(),
        },
    );
    ws.send(WsMessage::Text(serde_json::to_string(&audition).unwrap().into()))
        .await
        .unwrap();

    // Wait briefly for server handler to enqueue and drain Q2 CC packet.
    let deadline = tokio::time::Instant::now() + Duration::from_secs(2);
    loop {
        if !srv.state.midi.mock_din_out_log().is_empty() {
            break;
        }
        assert!(
            tokio::time::Instant::now() < deadline,
            "expected Q2 CC bytes emitted on preset_audition"
        );
        tokio::time::sleep(Duration::from_millis(10)).await;
    }

    let tx_log = srv.state.midi.mock_din_out_log();
    assert!(!tx_log.is_empty());
    assert!(
        tx_log.iter().all(|p| !p.starts_with(&[0xF0, 0x18, 0x0F])),
        "starter preset audition must emit RAM-only CC edits with 0 Flash writes, got {tx_log:?}"
    );
    assert_eq!(tx_log[0][0] & 0xF0, 0xB0, "first emitted packet must be MIDI CC");

    let guard = srv.state.inner.lock().unwrap();
    let inst = guard.instruments.get("xl7").unwrap();
    assert_eq!(inst.mux.q3_packets_sent, 0);
    assert_eq!(inst.mux.q3_packets_remaining(), 0);
    assert_eq!(
        inst.shadow.active_presets.get(&1).map(|p| p.name.as_str()),
        Some("Z-Plane Acid Line")
    );
}

#[test]
fn token_cli_url_formatting() {
    use clap::Parser;
    use patchscreen_hub::cli::{Cli, Commands, format_pairing_url};

    let url = format_pairing_url("0.0.0.0", 48100, "xl7", "deadbeef");
    assert_eq!(url, "http://127.0.0.1:48100/screen/xl7#token=deadbeef");
    assert!(url.contains("#token="));
    assert!(!url.contains("?token="));

    let parsed = Cli::try_parse_from([
        "patchscreen", "token", "--url", "--inst", "xl7", "--host", "127.0.0.1", "--port", "48100",
    ])
    .expect("patchscreen token --url should parse");
    match parsed.command {
        Commands::Token(args) => {
            assert!(args.url);
            assert_eq!(args.inst, "xl7");
            assert_eq!(args.host, "127.0.0.1");
            assert_eq!(args.port, 48100);
        }
        other => panic!("expected Commands::Token, got {other:?}"),
    }
}

#[tokio::test]
async fn rest_patches_settings_configs_export_import_e2e() {
    let srv = TestServer::start(
        vec![("xl7".into(), "E-MU XL-7".into(), 0, load_xl7_profile())],
        true,
    )
    .await;
    let bearer = format!("Bearer {}", srv.token);
    let auth = [("Authorization", bearer.as_str())];

    // 1. Auth required (401 without Bearer token).
    let (code, _, _) = srv.raw_http_get("/v1/instruments/xl7/patches", &[]).await;
    assert_eq!(code, 401);
    let (code, _, _) = srv.raw_http_get("/v1/instruments/xl7/settings", &[]).await;
    assert_eq!(code, 401);
    let (code, _, _) = srv.raw_http_get("/v1/export", &[]).await;
    assert_eq!(code, 401);

    // 2. Patch CRUD + FTS5 ?q= and ?tag= + as_copy.
    let save_body = serde_json::json!({
        "preset_id": "sw-test-1",
        "name": "Cyber Brass",
        "category": "Brass",
        "tags": ["synthwave", "punchy"],
        "params": { "layer1.filter.cutoff": 95 },
        "is_favorite": true
    })
    .to_string();
    let (code, _, body) = srv
        .raw_http_req("POST", "/v1/instruments/xl7/patches", &auth, Some(&save_body))
        .await;
    assert_eq!(code, 200, "save patch failed: {body}");
    let saved: serde_json::Value = serde_json::from_str(&body).unwrap();
    assert_eq!(saved["patch"]["preset_id"], "sw-test-1");
    assert_eq!(saved["patch"]["params"]["layer1.filter.cutoff"], 95);

    let (code, _, body) = srv
        .raw_http_req(
            "GET",
            "/v1/instruments/xl7/patches?q=Cyber&tag=punchy",
            &auth,
            None,
        )
        .await;
    assert_eq!(code, 200);
    let list: serde_json::Value = serde_json::from_str(&body).unwrap();
    assert_eq!(list["patches"].as_array().unwrap().len(), 1);

    let (code, _, body) = srv
        .raw_http_req("GET", "/v1/instruments/xl7/patches/sw-test-1", &auth, None)
        .await;
    assert_eq!(code, 200);
    let got: serde_json::Value = serde_json::from_str(&body).unwrap();
    assert_eq!(got["patch"]["name"], "Cyber Brass");

    let (code, _, body) = srv
        .raw_http_req("DELETE", "/v1/instruments/xl7/patches/sw-test-1", &auth, None)
        .await;
    assert_eq!(code, 200);
    assert!(body.contains("\"deleted\":true"));

    // Re-create patch for export/import test.
    let (code, _, _) = srv
        .raw_http_req("POST", "/v1/instruments/xl7/patches", &auth, Some(&save_body))
        .await;
    assert_eq!(code, 200);

    // 3. Settings validation (400 on device ID >126 or invalid soft_thru) and persistence.
    let (code, _, _) = srv
        .raw_http_req(
            "PUT",
            "/v1/instruments/xl7/settings",
            &auth,
            Some("{\"sysex_device_id\":127}"),
        )
        .await;
    assert_eq!(code, 400);
    let (code, _, _) = srv
        .raw_http_req(
            "PUT",
            "/v1/instruments/xl7/settings",
            &auth,
            Some("{\"soft_thru\":\"broken\"}"),
        )
        .await;
    assert_eq!(code, 400);
    let (code, _, body) = srv
        .raw_http_req(
            "PUT",
            "/v1/instruments/xl7/settings",
            &auth,
            Some("{\"sysex_device_id\":5,\"soft_thru\":\"on\",\"experimental_hw_write\":false,\"theme_id\":\"midnight\"}"),
        )
        .await;
    assert_eq!(code, 200, "put settings failed: {body}");
    let (code, _, body) = srv
        .raw_http_req("GET", "/v1/instruments/xl7/settings", &auth, None)
        .await;
    assert_eq!(code, 200);
    let s: serde_json::Value = serde_json::from_str(&body).unwrap();
    assert_eq!(s["sysex_device_id"], 5);
    assert_eq!(s["soft_thru"], "on");
    assert_eq!(s["theme_id"], "midnight");

    // 4. Config immutability (403 on creating/deleting daw_recall).
    let (code, _, _) = srv
        .raw_http_req(
            "POST",
            "/v1/instruments/xl7/configs",
            &auth,
            Some("{\"name\":\"Bad\",\"kind\":\"daw_recall\",\"owner_project_key\":\"p1\",\"readonly\":true}"),
        )
        .await;
    assert_eq!(code, 403);

    {
        let guard = srv.state.inner.lock().unwrap();
        guard
            .db
            .save_config(&patchscreen_engine::SavedConfigRecord {
                config_id: "daw-locked".into(),
                name: "Locked Song".into(),
                kind: "daw_recall".into(),
                owner_project_key: Some("proj-99".into()),
                readonly: true,
                inst_id: "xl7".into(),
                part_scope: "all".into(),
                view_id: None,
                state_json: "{\"v\":1}".into(),
                notes: String::new(),
                updated_at: 1,
            })
            .unwrap();
    }
    let (code, _, _) = srv
        .raw_http_req("DELETE", "/v1/instruments/xl7/configs/daw-locked", &auth, None)
        .await;
    assert_eq!(code, 403);

    let (code, _, body) = srv
        .raw_http_req(
            "POST",
            "/v1/instruments/xl7/configs",
            &auth,
            Some("{\"config_id\":\"snap-1\",\"name\":\"Set A\",\"kind\":\"snapshot\",\"state\":{\"bpm\":124}}"),
        )
        .await;
    assert_eq!(code, 200, "save snapshot config failed: {body}");
    let (code, _, body) = srv
        .raw_http_req("GET", "/v1/instruments/xl7/configs", &auth, None)
        .await;
    assert_eq!(code, 200);
    let cfgs: serde_json::Value = serde_json::from_str(&body).unwrap();
    assert_eq!(cfgs["configs"].as_array().unwrap().len(), 2);

    // 5. Export / Import round-trip.
    let (code, _, export_body) = srv
        .raw_http_req("GET", "/v1/export?inst_id=xl7", &auth, None)
        .await;
    assert_eq!(code, 200);
    let bundle: serde_json::Value = serde_json::from_str(&export_body).unwrap();
    assert_eq!(bundle["schema"], "patchscreen.backup/v1");
    assert!(!bundle["patches"].as_array().unwrap().is_empty());

    let (code, _, import_body) = srv
        .raw_http_req("POST", "/v1/import", &auth, Some(&export_body))
        .await;
    assert_eq!(code, 200, "import failed: {import_body}");
    let imp: serde_json::Value = serde_json::from_str(&import_body).unwrap();
    assert!(imp["imported_patches"].as_u64().unwrap() >= 1);
    assert_eq!(imp["imported_settings"], 1);
    // daw_recall was skipped so only snap-1 imported.
    assert_eq!(imp["imported_configs"], 1);
}

#[tokio::test]
async fn rest_hw_storage_scan_pull_guards_write_and_restore_e2e() {
    let srv = TestServer::start(
        vec![("xl7".into(), "E-MU XL-7".into(), 0, load_xl7_profile())],
        false,
    )
    .await;
    let bearer = format!("Bearer {}", srv.token);
    let auth = [("Authorization", bearer.as_str())];

    // 1. Schema exposes safe storage summary with ZERO raw SysEx frames or byte offsets.
    let (code, _, schema_body) = srv
        .raw_http_req("GET", "/v1/instruments/xl7/schema", &auth, None)
        .await;
    assert_eq!(code, 200);
    assert!(schema_body.contains("\"storage\""));
    assert!(!schema_body.contains("request_frame"));
    assert!(!schema_body.contains("write_frame"));
    assert!(!schema_body.contains("payload_offset"));
    assert!(!schema_body.contains("field_map"));

    // 2. Scan bank (fast names mode).
    let (code, _, body) = srv
        .raw_http_req(
            "POST",
            "/v1/instruments/xl7/hw/scan",
            &auth,
            Some("{\"bank_id\":\"user0\",\"mode\":\"names\",\"max_slots\":4}"),
        )
        .await;
    assert_eq!(code, 200, "hw scan failed: {body}");
    let scan: serde_json::Value = serde_json::from_str(&body).unwrap();
    assert_eq!(scan["scanned"], 4);
    assert_eq!(scan["bank_id"], "user0");

    // 3. List cached slots.
    let (code, _, body) = srv
        .raw_http_req("GET", "/v1/instruments/xl7/hw/slots?bank_id=user0", &auth, None)
        .await;
    assert_eq!(code, 200);
    let slots: serde_json::Value = serde_json::from_str(&body).unwrap();
    assert_eq!(slots["experimental_hw_write_enabled"], false);
    assert_eq!(slots["slots"].as_array().unwrap().len(), 4);

    // 4. Pull slot 0.
    let (code, _, body) = srv
        .raw_http_req(
            "POST",
            "/v1/instruments/xl7/hw/pull",
            &auth,
            Some("{\"bank_id\":\"user0\",\"slot\":0,\"save_to_library\":true}"),
        )
        .await;
    assert_eq!(code, 200, "hw pull failed: {body}");
    let pulled: serde_json::Value = serde_json::from_str(&body).unwrap();
    let preset_id = pulled["patch"]["preset_id"].as_str().unwrap().to_string();
    assert!(pulled["bytes_received"].as_u64().unwrap() > 0);
    assert!(!pulled["backup_id"].as_str().unwrap().is_empty());

    // 5. Dry-run preview returns 200 without writing.
    let dry_body = serde_json::json!({
        "preset_id": preset_id,
        "bank_id": "user0",
        "slot": 0,
        "dry_run": true
    })
    .to_string();
    let (code, _, body) = srv
        .raw_http_req("POST", "/v1/instruments/xl7/hw/write", &auth, Some(&dry_body))
        .await;
    assert_eq!(code, 200, "dry-run failed: {body}");
    let dry: serde_json::Value = serde_json::from_str(&body).unwrap();
    assert_eq!(dry["dry_run"], true);
    assert!(dry["bytes_to_send"].as_u64().unwrap() > 0);

    // 6. Live write refused (403 HARDWARE_WRITE_DISABLED) while experimental_hw_write is false.
    let live_body = serde_json::json!({
        "preset_id": preset_id,
        "bank_id": "user0",
        "slot": 0,
        "allow_hw_write": true
    })
    .to_string();
    let (code, _, body) = srv
        .raw_http_req("POST", "/v1/instruments/xl7/hw/write", &auth, Some(&live_body))
        .await;
    assert_eq!(code, 403, "expected 403 disabled, got {code}: {body}");
    assert!(body.contains("HARDWARE_WRITE_DISABLED"));

    // 7. Enable experimental_hw_write in settings.
    let (code, _, _) = srv
        .raw_http_req(
            "PUT",
            "/v1/instruments/xl7/settings",
            &auth,
            Some("{\"experimental_hw_write\":true}"),
        )
        .await;
    assert_eq!(code, 200);

    // 8. Read-only ROM bank refused (403 SLOT_READ_ONLY).
    let rom_body = serde_json::json!({
        "preset_id": preset_id,
        "bank_id": "rom14",
        "slot": 0,
        "allow_hw_write": true
    })
    .to_string();
    let (code, _, body) = srv
        .raw_http_req("POST", "/v1/instruments/xl7/hw/write", &auth, Some(&rom_body))
        .await;
    assert_eq!(code, 403, "expected 403 ROM, got {code}: {body}");
    assert!(body.contains("SLOT_READ_ONLY"));

    // 9. Reserved Tier 2B scratch slot (user3:112) refused (403 SLOT_READ_ONLY).
    let res_body = serde_json::json!({
        "preset_id": preset_id,
        "bank_id": "user3",
        "slot": 112,
        "allow_hw_write": true
    })
    .to_string();
    let (code, _, body) = srv
        .raw_http_req("POST", "/v1/instruments/xl7/hw/write", &auth, Some(&res_body))
        .await;
    assert_eq!(code, 403, "expected 403 reserved, got {code}: {body}");
    assert!(body.contains("SLOT_READ_ONLY"));

    // 10. Guarded live write succeeds and returns backup_id.
    let write_body = serde_json::json!({
        "preset_id": preset_id,
        "bank_id": "user0",
        "slot": 0,
        "allow_hw_write": true,
        "name": "API:TEST"
    })
    .to_string();
    let (code, _, body) = srv
        .raw_http_req("POST", "/v1/instruments/xl7/hw/write", &auth, Some(&write_body))
        .await;
    assert_eq!(code, 200, "live write failed: {body}");
    let written: serde_json::Value = serde_json::from_str(&body).unwrap();
    assert_eq!(written["written"], true);
    let backup_id = written["backup_id"].as_str().unwrap().to_string();

    // 11. Restore pre-overwrite backup succeeds.
    let restore_body = serde_json::json!({
        "backup_id": backup_id,
        "allow_hw_write": true
    })
    .to_string();
    let (code, _, body) = srv
        .raw_http_req(
            "POST",
            "/v1/instruments/xl7/hw/restore-backup",
            &auth,
            Some(&restore_body),
        )
        .await;
    assert_eq!(code, 200, "restore-backup failed: {body}");
    assert!(body.contains("\"restored\":true"));
}

#[tokio::test]
async fn midi_ports_pairing_info_and_settings_rebind_metadata() {
    let srv = TestServer::start(
        vec![("xl7".into(), "E-MU XL-7".into(), 0, load_xl7_profile())],
        false,
    )
    .await;
    let auth_header = format!("Bearer {}", srv.token);
    let auth = [("Authorization", auth_header.as_str())];

    // 1. Unauthenticated access must be rejected with 401.
    let (code, _, _) = srv.raw_http_req("GET", "/v1/midi/ports", &[], None).await;
    assert_eq!(code, 401);
    let (code, _, _) = srv.raw_http_req("GET", "/v1/hub/pairing", &[], None).await;
    assert_eq!(code, 401);

    // 2. Authenticated /v1/midi/ports returns mock-safe response.
    let (code, _, body) = srv
        .raw_http_req("GET", "/v1/midi/ports", &auth, None)
        .await;
    assert_eq!(code, 200, "midi ports failed: {body}");
    let ports: serde_json::Value = serde_json::from_str(&body).unwrap();
    assert_eq!(ports["mock_mode"], true);
    assert!(ports["inputs"].is_array());
    assert!(ports["outputs"].is_array());
    assert!(ports["virtual_port"].as_str().is_some_and(|s| !s.is_empty()));

    // 3. Authenticated /v1/hub/pairing returns local_url with #token= fragment.
    let (code, _, body) = srv
        .raw_http_req("GET", "/v1/hub/pairing", &auth, None)
        .await;
    assert_eq!(code, 200, "hub pairing failed: {body}");
    let pairing: serde_json::Value = serde_json::from_str(&body).unwrap();
    assert_eq!(pairing["hub_id"], "test-hub");
    assert_eq!(pairing["lan_enabled"], false);
    assert!(pairing["lan_hosts"].is_array());
    let local_url = pairing["local_url"].as_str().unwrap();
    assert!(
        local_url.contains(&format!("/screen/xl7#token={}", srv.token)),
        "unexpected local_url: {local_url}"
    );
    assert_eq!(pairing["lan_urls"].as_array().unwrap().len(), 0);

    // 4. PUT /v1/instruments/xl7/settings persists ports and returns active MIDI state.
    let put_body = serde_json::json!({
        "midi_in_port": "MOTU 828mkII MIDI Port",
        "midi_out_port": "MOTU 828mkII MIDI Port",
        "packet_delay_ms": 25
    })
    .to_string();
    let (code, _, body) = srv
        .raw_http_req(
            "PUT",
            "/v1/instruments/xl7/settings",
            &auth,
            Some(&put_body),
        )
        .await;
    assert_eq!(code, 200, "put settings failed: {body}");
    let saved: serde_json::Value = serde_json::from_str(&body).unwrap();
    assert_eq!(saved["settings"]["midi_in_port"], "MOTU 828mkII MIDI Port");
    assert_eq!(saved["settings"]["midi_out_port"], "MOTU 828mkII MIDI Port");
    assert_eq!(saved["settings"]["packet_delay_ms"], 25);
    assert!(saved.get("active_midi_in").is_some());
    assert!(saved.get("active_midi_out").is_some());
    assert_eq!(saved["midi_mock_mode"], true);
    {
        let guard = srv.state.inner.lock().unwrap();
        assert_eq!(guard.instruments["xl7"].mux.q2_packet_delay_ms(), 25);
    }
}

#[test]
fn daw_virtual_in_routes_only_to_primary_or_target_instrument() {
    let db = EngineDb::open_in_memory().expect("in-memory sqlite db");
    let midi = MidiBridge::mock(DEFAULT_VIRTUAL_PORT_NAME);
    let allowlist = HostAllowlist::new(0, vec![]);
    let state = HubState::new(
        "test-hub",
        patchscreen_hub::auth::generate_token_hex(),
        allowlist,
        repo_root().join("ui"),
        db,
        midi.clone(),
        vec![
            ("xl7".into(), "E-MU XL-7".into(), 0, load_xl7_profile()),
            (
                "edge".into(),
                "Test BinaryEdge".into(),
                0,
                load_binary_edge_profile(),
            ),
        ],
    );

    // Confirm inst_slot order: "edge" < "xl7" alphabetically so slot 0 is "edge", slot 1 is "xl7".
    let (primary_id, secondary_id) = {
        let guard = state.inner.lock().unwrap();
        let primary = guard
            .instruments
            .values()
            .find(|i| i.inst_slot == 0)
            .unwrap()
            .inst_id
            .clone();
        let secondary = guard
            .instruments
            .values()
            .find(|i| i.inst_slot == 1)
            .unwrap()
            .inst_id
            .clone();
        (primary, secondary)
    };
    assert_ne!(primary_id, secondary_id);

    // 1. Default route (None) sends 1 Note On strictly to primary port-owning instrument (slot 0).
    state.handle_daw_virtual_in(&[0x90, 0x3C, 0x64], 1_000);
    let din_log = midi.mock_din_out_log();
    let note_c4_count = din_log
        .iter()
        .filter(|p| p.as_slice() == [0x90, 0x3C, 0x64])
        .count();
    assert_eq!(
        note_c4_count, 1,
        "expected exactly 1 Note On on DIN out (no N× duplication), got {din_log:?}"
    );
    {
        let guard = state.inner.lock().unwrap();
        let primary = guard.instruments.get(&primary_id).unwrap();
        let secondary = guard.instruments.get(&secondary_id).unwrap();
        assert!(
            primary.mux.q1_idle_ms(1_005) < 10,
            "primary instrument should record Q1 activity"
        );
        assert!(
            secondary.mux.q1_idle_ms(1_005) >= 1_000,
            "secondary instrument must NOT receive Q1 traffic"
        );
    }

    // 2. Targeted route sends strictly to the requested secondary instrument.
    state.handle_daw_virtual_in_for(Some(&secondary_id), &[0x90, 0x3E, 0x64], 2_000);
    let din_log2 = midi.mock_din_out_log();
    let note_d4_count = din_log2
        .iter()
        .filter(|p| p.as_slice() == [0x90, 0x3E, 0x64])
        .count();
    assert_eq!(
        note_d4_count, 1,
        "expected exactly 1 targeted Note On on DIN out, got {din_log2:?}"
    );
    {
        let guard = state.inner.lock().unwrap();
        let primary = guard.instruments.get(&primary_id).unwrap();
        let secondary = guard.instruments.get(&secondary_id).unwrap();
        assert!(
            primary.mux.q1_idle_ms(2_005) >= 1_000,
            "primary instrument must NOT receive secondary's targeted Q1 note"
        );
        assert!(
            secondary.mux.q1_idle_ms(2_005) < 10,
            "targeted secondary instrument should record Q1 activity"
        );
    }
}

#[tokio::test]
async fn instruments_readiness_and_panels_endpoint() {
    let srv = TestServer::start(
        vec![
            ("xl7".into(), "E-MU XL-7".into(), 0, load_xl7_profile()),
            (
                "edge".into(),
                "Test BinaryEdge".into(),
                0,
                load_binary_edge_profile(),
            ),
        ],
        false,
    )
    .await;
    let bearer = format!("Bearer {}", srv.token);
    let auth = [("Authorization", bearer.as_str())];

    // Seed a custom ui_view targeting xl7 to verify merge in GET /v1/instruments/xl7/panels.
    {
        let guard = srv.state.inner.lock().unwrap();
        guard
            .db
            .upsert_ui_view(&patchscreen_engine::UiViewRecord {
                view_id: "custom.xl7.live".into(),
                name: "XL-7 Live Perf".into(),
                targets_json: "[\"emu.xl7_command_station\"]".into(),
                view_json: serde_json::json!({
                    "schema": "patchscreen.panel/v1",
                    "id": "custom.xl7.live",
                    "profile_id": "emu.xl7_command_station",
                    "name": "XL-7 Live Perf",
                    "sections": []
                })
                .to_string(),
                is_builtin: false,
                updated_at: 1,
            })
            .unwrap();
    }

    let (code, _, body) = srv
        .raw_http_req("GET", "/v1/instruments", &auth, None)
        .await;
    assert_eq!(code, 200);
    let list: serde_json::Value = serde_json::from_str(&body).unwrap();
    let arr = list.as_array().unwrap();
    let xl7 = arr.iter().find(|i| i["inst_id"] == "xl7").unwrap();
    let edge = arr.iter().find(|i| i["inst_id"] == "edge").unwrap();
    assert_eq!(xl7["readiness"], "full");
    assert!(xl7["parameter_count"].as_u64().unwrap() >= 25);
    assert_eq!(edge["readiness"], "draft");
    assert_eq!(edge["parameter_count"], 3);

    // Unauthenticated /panels must return 401.
    let (code, _, _) = srv
        .raw_http_req("GET", "/v1/instruments/xl7/panels", &[], None)
        .await;
    assert_eq!(code, 401);

    // Authenticated /panels returns merged SQLite ui_view (+ any panels/*.panel.yaml).
    let (code, _, body) = srv
        .raw_http_req("GET", "/v1/instruments/xl7/panels", &auth, None)
        .await;
    assert_eq!(code, 200, "panels endpoint failed: {body}");
    let json: serde_json::Value = serde_json::from_str(&body).unwrap();
    assert_eq!(json["inst_id"], "xl7");
    assert_eq!(json["profile_id"], "emu.xl7_command_station");
    let panels = json["panels"].as_array().unwrap();
    assert!(
        panels.iter().any(|p| p["id"] == "custom.xl7.live"),
        "expected merged SQLite ui_view in panels response: {body}"
    );
}

#[tokio::test]
async fn panels_crud_override_precedence_and_validation_e2e() {
    let srv = TestServer::start(
        vec![("xl7".into(), "E-MU XL-7".into(), 0, load_xl7_profile())],
        false,
    )
    .await;
    let bearer = format!("Bearer {}", srv.token);
    let auth = [("Authorization", bearer.as_str())];

    // 1. Unauthenticated PUT / DELETE must return 401.
    let (code, _, _) = srv
        .raw_http_req("PUT", "/v1/instruments/xl7/panels/x", &[], Some("{}"))
        .await;
    assert_eq!(code, 401);
    let (code, _, _) = srv
        .raw_http_req("DELETE", "/v1/instruments/xl7/panels/x", &[], None)
        .await;
    assert_eq!(code, 401);

    // 2. PUT invalid panel (PARAM_NOT_FOUND) -> 400 invalid_panel.
    let bad_panel = serde_json::json!({
        "schema": "patchscreen.panel/v1",
        "id": "custom.xl7.bad",
        "profile_id": "emu.xl7_command_station",
        "name": "Bad Panel",
        "sections": [{
            "id": "s1",
            "title": "Bad",
            "colSpan": 6,
            "grid": { "cols": 2, "rows": 1 },
            "controls": [{ "type": "knob", "param": "does.not.exist" }]
        }]
    })
    .to_string();
    let (code, _, body) = srv
        .raw_http_req("PUT", "/v1/instruments/xl7/panels/custom.xl7.bad", &auth, Some(&bad_panel))
        .await;
    assert_eq!(code, 400, "expected 400 on invalid panel, got {code}: {body}");
    let err_json: serde_json::Value = serde_json::from_str(&body).unwrap();
    assert_eq!(err_json["error"], "invalid_panel");
    assert!(!err_json["validation"]["errors"].as_array().unwrap().is_empty());

    // 3. PUT mismatched panel.id -> 400.
    let (code, _, _) = srv
        .raw_http_req("PUT", "/v1/instruments/xl7/panels/wrong.id", &auth, Some(&bad_panel))
        .await;
    assert_eq!(code, 400);

    // 4. PUT valid override for official.emu_xl7.hardware.
    let override_panel = serde_json::json!({
        "schema": "patchscreen.panel/v1",
        "id": "official.emu_xl7.hardware",
        "profile_id": "emu.xl7_command_station",
        "name": "XL-7 Custom Override",
        "sections": [{
            "id": "qe",
            "title": "Quick Edit",
            "col": 1,
            "row": 1,
            "colSpan": 6,
            "grid": { "cols": 2, "rows": 1 },
            "controls": [
                { "type": "wheel", "style": "pitch_wheel", "param": "quick_edit.knob_a" },
                { "type": "patch_bay", "style": "jack_grid", "jacks": [{ "id": "j1", "label": "OUT", "kind": "out", "role": "tone" }] }
            ]
        }]
    })
    .to_string();
    let (code, _, body) = srv
        .raw_http_req(
            "PUT",
            "/v1/instruments/xl7/panels/official.emu_xl7.hardware",
            &auth,
            Some(&override_panel),
        )
        .await;
    assert_eq!(code, 200, "override PUT failed: {body}");
    let saved: serde_json::Value = serde_json::from_str(&body).unwrap();
    assert_eq!(saved["saved"], true);
    assert_eq!(saved["validation"]["ok"], true);

    // 5. PUT distinct user panel wrapped in `{ panel, set_default: true }`.
    let custom_wrapped = serde_json::json!({
        "set_default": true,
        "panel": {
            "schema": "patchscreen.panel/v1",
            "id": "custom.xl7.perf",
            "profile_id": "emu.xl7_command_station",
            "name": "XL-7 Perf",
            "sections": [{
                "id": "p1",
                "title": "Perf",
                "colSpan": 6,
                "grid": { "cols": 2, "rows": 1 },
                "controls": [
                    { "type": "wheel", "style": "xy_pad", "param": "quick_edit.knob_a", "paramY": "quick_edit.knob_b" }
                ]
            }]
        }
    })
    .to_string();
    let (code, _, body) = srv
        .raw_http_req(
            "PUT",
            "/v1/instruments/xl7/panels/custom.xl7.perf",
            &auth,
            Some(&custom_wrapped),
        )
        .await;
    assert_eq!(code, 200, "wrapped PUT failed: {body}");

    // 6. GET verifies override precedence + distinct user panel flags.
    let (code, _, body) = srv
        .raw_http_req("GET", "/v1/instruments/xl7/panels", &auth, None)
        .await;
    assert_eq!(code, 200);
    let json: serde_json::Value = serde_json::from_str(&body).unwrap();
    let panels = json["panels"].as_array().unwrap();
    let official_matches: Vec<&serde_json::Value> = panels
        .iter()
        .filter(|p| p["id"] == "official.emu_xl7.hardware")
        .collect();
    assert_eq!(official_matches.len(), 1, "override must replace official entry, not duplicate");
    assert_eq!(official_matches[0]["_source"], "ui_view");
    assert_eq!(official_matches[0]["has_official_base"], true);
    assert_eq!(official_matches[0]["name"], "XL-7 Custom Override");

    let custom = panels.iter().find(|p| p["id"] == "custom.xl7.perf").unwrap();
    assert_eq!(custom["_source"], "ui_view");
    assert_eq!(custom["has_official_base"], false);

    // 7. DELETE override reverts official panel to panel_file; second DELETE returns 404.
    let (code, _, body) = srv
        .raw_http_req(
            "DELETE",
            "/v1/instruments/xl7/panels/official.emu_xl7.hardware",
            &auth,
            None,
        )
        .await;
    assert_eq!(code, 200, "DELETE failed: {body}");
    let del_json: serde_json::Value = serde_json::from_str(&body).unwrap();
    assert_eq!(del_json["deleted"], true);

    let (code, _, body) = srv
        .raw_http_req("GET", "/v1/instruments/xl7/panels", &auth, None)
        .await;
    assert_eq!(code, 200);
    let json2: serde_json::Value = serde_json::from_str(&body).unwrap();
    let reverted = json2["panels"]
        .as_array()
        .unwrap()
        .iter()
        .find(|p| p["id"] == "official.emu_xl7.hardware")
        .unwrap();
    assert_eq!(reverted["_source"], "panel_file");

    let (code, _, _) = srv
        .raw_http_req(
            "DELETE",
            "/v1/instruments/xl7/panels/official.emu_xl7.hardware",
            &auth,
            None,
        )
        .await;
    assert_eq!(code, 404);
}

impl TestServer {
    async fn start_with_midi(
        profiles: Vec<(String, String, u8, Profile)>,
        midi: MidiBridge,
        live_din_timeout_ms: u64,
    ) -> Self {
        let token = patchscreen_hub::auth::generate_token_hex();
        let db = EngineDb::open_in_memory().expect("in-memory sqlite db");
        let ui_dir = repo_root().join("ui");
        let allowlist = HostAllowlist::new(0, vec![]);
        let state = HubState::new("test-hub", token.clone(), allowlist, ui_dir, db, midi, profiles)
            .with_live_din_timeout_ms(live_din_timeout_ms);
        let (listener, addr, state) = bind_and_prepare("127.0.0.1:0".parse().unwrap(), state)
            .await
            .expect("bind :0");
        let app = build_router(state.clone());
        let handle = tokio::spawn(async move {
            let _ = axum::serve(listener, app).await;
        });
        Self {
            addr,
            token,
            state,
            handle,
        }
    }
}

#[tokio::test]
async fn rest_ping_and_audition_contracts_e2e() {
    // 1. Mock mode server (`--no-midi`).
    let srv = TestServer::start(
        vec![("xl7".into(), "E-MU XL-7".into(), 0, load_xl7_profile())],
        false,
    )
    .await;
    let bearer = format!("Bearer {}", srv.token);
    let auth = [("Authorization", bearer.as_str())];

    // Auth required (401) and unknown instrument (404).
    let (c, _, _) = srv.raw_http_req("POST", "/v1/instruments/xl7/ping", &[], None).await;
    assert_eq!(c, 401);
    let (c, _, _) = srv
        .raw_http_req("POST", "/v1/instruments/xl7/audition", &[], Some("{\"action\":\"note_on\"}"))
        .await;
    assert_eq!(c, 401);
    let (c, _, _) = srv
        .raw_http_req("POST", "/v1/instruments/unknown/ping", &auth, None)
        .await;
    assert_eq!(c, 404);

    // Ping accepts empty body AND optional `{}` body in mock_sim mode.
    let (code, _, body) = srv
        .raw_http_req("POST", "/v1/instruments/xl7/ping", &auth, None)
        .await;
    assert_eq!(code, 200, "empty-body ping failed: {body}");
    let p1: serde_json::Value = serde_json::from_str(&body).unwrap();
    assert_eq!(p1["ok"], true);
    assert_eq!(p1["inst_id"], "xl7");
    assert_eq!(p1["mode"], "mock_sim");
    assert!(p1["rx_bytes"].as_u64().unwrap() > 0);
    assert!(p1["latency_ms"].is_u64());
    assert!(p1["detail"].as_str().is_some_and(|s| !s.is_empty()));

    let (code2, _, body2) = srv
        .raw_http_req("POST", "/v1/instruments/xl7/ping", &auth, Some("{}"))
        .await;
    assert_eq!(code2, 200, "json-body ping failed: {body2}");
    assert!(
        srv.state
            .midi
            .mock_din_out_log()
            .contains(&vec![0xF0, 0x7E, 0x00, 0x06, 0x01, 0xF7])
    );

    // Audition: note_on (defaults: notes=[60], velocity=100, part=1), chord, note_off, panic.
    let (code, _, body) = srv
        .raw_http_req(
            "POST",
            "/v1/instruments/xl7/audition",
            &auth,
            Some("{\"action\":\"note_on\"}"),
        )
        .await;
    assert_eq!(code, 200, "audition note_on failed: {body}");
    let a1: serde_json::Value = serde_json::from_str(&body).unwrap();
    assert_eq!(a1["ok"], true);
    assert_eq!(a1["inst_id"], "xl7");
    assert_eq!(a1["action"], "note_on");
    assert_eq!(a1["queued_messages"], 1);
    assert!(
        srv.state
            .midi
            .mock_din_out_log()
            .contains(&vec![0x90, 60, 100])
    );
    assert!(
        srv.state.midi.mock_daw_out_log().is_empty(),
        "audition notes MUST NEVER echo to DAW Virtual Out"
    );

    let (code, _, body) = srv
        .raw_http_req(
            "POST",
            "/v1/instruments/xl7/audition",
            &auth,
            Some("{\"action\":\"chord\",\"notes\":[60,64,67],\"velocity\":95,\"part\":2}"),
        )
        .await;
    assert_eq!(code, 200);
    let a2: serde_json::Value = serde_json::from_str(&body).unwrap();
    assert_eq!(a2["queued_messages"], 3);

    let (code, _, body) = srv
        .raw_http_req(
            "POST",
            "/v1/instruments/xl7/audition",
            &auth,
            Some("{\"action\":\"note_off\",\"notes\":[60,64,67],\"part\":2}"),
        )
        .await;
    assert_eq!(code, 200);
    let a3: serde_json::Value = serde_json::from_str(&body).unwrap();
    assert_eq!(a3["queued_messages"], 3);

    let before_panic_len = srv.state.midi.mock_din_out_log().len();
    let (code, _, body) = srv
        .raw_http_req(
            "POST",
            "/v1/instruments/xl7/audition",
            &auth,
            Some("{\"action\":\"panic\",\"part\":1}"),
        )
        .await;
    assert_eq!(code, 200, "audition panic failed: {body}");
    let a4: serde_json::Value = serde_json::from_str(&body).unwrap();
    assert_eq!(a4["action"], "panic");
    assert_eq!(a4["queued_messages"], 3);
    let panic_slice: Vec<u8> = srv.state.midi.mock_din_out_log()[before_panic_len..]
        .iter()
        .flatten()
        .copied()
        .collect();
    // Contains CC 64=0, CC 120=0, CC 123=0 (with or without Running Status).
    assert!(panic_slice.windows(2).any(|w| w == [64, 0]));
    assert!(panic_slice.windows(2).any(|w| w == [120, 0]));
    assert!(panic_slice.windows(2).any(|w| w == [123, 0]));
    assert!(srv.state.midi.mock_daw_out_log().is_empty());

    // 2. Unbound live mode (`!mock_mode`, no DIN ports connected) -> ping returns `no_midi_port`, hw/scan returns 503.
    let unbound_srv = TestServer::start_with_midi(
        vec![("xl7".into(), "E-MU XL-7".into(), 0, load_xl7_profile())],
        MidiBridge::unbound_live_for_test(DEFAULT_VIRTUAL_PORT_NAME),
        80,
    )
    .await;
    let unbound_bearer = format!("Bearer {}", unbound_srv.token);
    let unbound_auth = [("Authorization", unbound_bearer.as_str())];
    let (pcode, _, pbody) = unbound_srv
        .raw_http_req("POST", "/v1/instruments/xl7/ping", &unbound_auth, None)
        .await;
    assert_eq!(pcode, 200);
    let p_unbound: serde_json::Value = serde_json::from_str(&pbody).unwrap();
    assert_eq!(p_unbound["ok"], false);
    assert_eq!(p_unbound["mode"], "no_midi_port");

    let (scode, _, sbody) = unbound_srv
        .raw_http_req(
            "POST",
            "/v1/instruments/xl7/hw/scan",
            &unbound_auth,
            Some("{\"bank_id\":\"user0\",\"max_slots\":1}"),
        )
        .await;
    assert_eq!(scode, 503, "expected 503 when unbound in !mock_mode, got {scode}: {sbody}");
    assert!(sbody.contains("HARDWARE_OFFLINE"));

    // 3. Live DIN mode (`!mock_mode`, DIN In + Out bound) -> ping exchanges real Universal Device Inquiry!
    let live_midi =
        MidiBridge::live_loopback_for_test(DEFAULT_VIRTUAL_PORT_NAME, "UM-ONE In", "UM-ONE Out");
    let live_srv = TestServer::start_with_midi(
        vec![("xl7".into(), "E-MU XL-7".into(), 0, load_xl7_profile())],
        live_midi.clone(),
        250,
    )
    .await;
    let live_bearer = format!("Bearer {}", live_srv.token);
    let live_auth = [("Authorization", live_bearer.as_str())];

    let responder_state = live_srv.state.clone();
    let responder = tokio::spawn(async move {
        for _ in 0..50 {
            if responder_state
                .midi
                .mock_din_out_log()
                .contains(&vec![0xF0, 0x7E, 0x00, 0x06, 0x01, 0xF7])
            {
                responder_state.handle_raw_din_in(
                    &[
                        0xF0, 0x7E, 0x00, 0x06, 0x02, 0x18, 0x04, 0x00, 0x03, 0x00, 0x32, 0x30,
                        0x30, 0x30, 0xF7,
                    ],
                    1000,
                );
                break;
            }
            tokio::time::sleep(Duration::from_millis(5)).await;
        }
    });

    let (lcode, _, lbody) = live_srv
        .raw_http_req("POST", "/v1/instruments/xl7/ping", &live_auth, Some("{}"))
        .await;
    responder.await.unwrap();
    assert_eq!(lcode, 200, "live ping failed: {lbody}");
    let lp: serde_json::Value = serde_json::from_str(&lbody).unwrap();
    assert_eq!(lp["ok"], true);
    assert_eq!(lp["mode"], "live_din");
    assert_eq!(lp["rx_bytes"], 15);
}

#[tokio::test]
async fn live_din_transport_librarian_scan_and_pull_e2e() {
    let profile = load_xl7_profile();
    let live_midi =
        MidiBridge::live_loopback_for_test(DEFAULT_VIRTUAL_PORT_NAME, "UM-ONE In", "UM-ONE Out");
    let srv = TestServer::start_with_midi(
        vec![("xl7".into(), "E-MU XL-7".into(), 0, profile.clone())],
        live_midi,
        400,
    )
    .await;
    let bearer = format!("Bearer {}", srv.token);
    let auth = [("Authorization", bearer.as_str())];

    // Background simulated hardware synth answering 5-pin DIN SysEx requests over `handle_raw_din_in`.
    let responder_state = srv.state.clone();
    let stop_flag = std::sync::Arc::new(std::sync::atomic::AtomicBool::new(false));
    let stop_clone = stop_flag.clone();
    let responder = tokio::spawn(async move {
        use patchscreen_engine::{HwTransport, VirtualSynthSim};
        let mut hw_unit = VirtualSynthSim::from_profile(&profile);
        let bank = profile.storage.as_ref().unwrap().bank_by_id("user0").unwrap().clone();
        let mut processed = 0usize;
        while !stop_clone.load(std::sync::atomic::Ordering::Acquire) {
            let log = responder_state.midi.mock_din_out_log();
            while processed < log.len() {
                let frame = &log[processed];
                processed += 1;
                // E-MU 0x0C fast name query: F0 18 0F dev 55 0C 01 slot_lo slot_hi rom_lo rom_hi F7
                if frame.len() >= 12
                    && frame.starts_with(&[0xF0, 0x18, 0x0F, 0x00, 0x55, 0x0C])
                {
                    let slot = (frame[7] as u16) | ((frame[8] as u16) << 7);
                    let name = hw_unit.query_name(&profile, 0, &bank, slot).unwrap();
                    let mut reply = vec![0xF0, 0x18, 0x0F, 0x00, 0x55, 0x0B, 0x01, frame[7], frame[8], 0x00, 0x00];
                    let mut nb = vec![b' '; 16];
                    for (i, b) in name.bytes().take(16).enumerate() {
                        nb[i] = b & 0x7F;
                    }
                    reply.extend_from_slice(&nb);
                    reply.push(0xF7);
                    responder_state.handle_raw_din_in(&reply, 2000 + slot as u64);
                }
                // E-MU 0x11 0x04 preset dump request -> feed all 7 chunked 0x10 0x04 SysEx packets!
                else if frame.len() >= 12
                    && frame.starts_with(&[0xF0, 0x18, 0x0F, 0x00, 0x55, 0x11, 0x04])
                {
                    let slot = (frame[7] as u16) | ((frame[8] as u16) << 7);
                    let packets = hw_unit.request_dump(&profile, 0, &bank, slot).unwrap();
                    for (idx, pkt) in packets.into_iter().enumerate() {
                        responder_state.handle_raw_din_in(&pkt, 3000 + idx as u64);
                    }
                }
            }
            tokio::time::sleep(Duration::from_millis(5)).await;
        }
    });

    // 1. Live DIN bank name scan (`max_slots = 2`).
    let (scode, _, sbody) = srv
        .raw_http_req(
            "POST",
            "/v1/instruments/xl7/hw/scan",
            &auth,
            Some("{\"bank_id\":\"user0\",\"mode\":\"names\",\"max_slots\":2}"),
        )
        .await;
    assert_eq!(scode, 200, "live DIN scan failed: {sbody}");
    let scan_json: serde_json::Value = serde_json::from_str(&sbody).unwrap();
    assert_eq!(scan_json["scanned"], 2);

    // 2. Live DIN multi-packet slot pull (`user0:0`, 7 chunked packets -> 1502 unpacked bytes!).
    let (pcode, _, pbody) = srv
        .raw_http_req(
            "POST",
            "/v1/instruments/xl7/hw/pull",
            &auth,
            Some("{\"bank_id\":\"user0\",\"slot\":0,\"save_to_library\":true}"),
        )
        .await;
    stop_flag.store(true, std::sync::atomic::Ordering::Release);
    responder.await.unwrap();

    assert_eq!(pcode, 200, "live DIN pull failed: {pbody}");
    let pull_json: serde_json::Value = serde_json::from_str(&pbody).unwrap();
    assert!(pull_json["bytes_received"].as_u64().unwrap() > 1500);
    assert_eq!(pull_json["patch"]["name"], "bas:Acid Sub 04");
}

#[tokio::test]
async fn tier2b_recall_populates_sqlite_dump_blobs_and_recall_cancel_stops_q3_e2e() {
    let srv = TestServer::start(
        vec![("xl7".into(), "E-MU XL-7".into(), 0, load_xl7_profile())],
        false,
    )
    .await;

    // Seed a multi-packet SysEx preset blob (> 600 B so Q3 splits into multiple 243 B chunks).
    let mut big_blob = vec![0xF0, 0x18, 0x0F, 0x00, 0x55, 0x10, 0x04];
    big_blob.extend(std::iter::repeat_n(0x2A, 620));
    big_blob.push(0xF7);
    let blob_sha = sha256_hex(&big_blob);
    {
        let guard = srv.state.inner.lock().unwrap();
        guard
            .db
            .insert_preset(&PresetRecord {
                preset_id: "p-tier2b-deep".into(),
                inst_profile_id: "emu.xl7_command_station".into(),
                name: "Deep Scratch Patch".into(),
                category: "Lead".into(),
                source_bank: "user".into(),
                tags: "deep tier2b".into(),
                rom_id: Some(0),
                raw_blob: big_blob,
                sha256: blob_sha.clone(),
                is_favorite: false,
                created_at: 10,
                updated_at: 10,
            })
            .expect("insert deep preset");
    }

    let (mut screen, _) =
        connect_authed_ws(&srv.ws_url(), &srv.token, ClientKind::Screen, "Screen").await;
    let sub = WireEnvelope::new(
        Some(2),
        WireMessage::Subscribe {
            inst_id: "xl7".into(),
            parts: Default::default(),
            follow_hw_touch: false,
        },
    );
    screen
        .send(WsMessage::Text(serde_json::to_string(&sub).unwrap().into()))
        .await
        .unwrap();
    let _snap = screen.next().await.unwrap().unwrap();

    let (mut bridge, _) =
        connect_authed_ws(&srv.ws_url(), &srv.token, ClientKind::DawBridge, "Bridge").await;

    // 0. `allow_flash_writes: true` in the message is only a request. Until the owner enables
    //    Tier 2B for this instrument on the Hub, a cold Tier 2B recall is refused outright.
    let recall_not_opted_in = WireEnvelope::new(
        Some(76),
        WireMessage::RecallSnapshot {
            inst_id: "xl7".into(),
            project_key: "proj-tier2b".into(),
            tier: RecallTier::Tier2bScratchSlots,
            parts: vec![RecallPartState {
                part: 1,
                bank_cc0: None,
                bank_cc32: None,
                program: None,
                values: BTreeMap::new(),
                deep_blob_sha256: Some(blob_sha.clone()),
            }],
            focused_edit_part: None,
            allow_flash_writes: true,
        },
    );
    bridge
        .send(WsMessage::Text(
            serde_json::to_string(&recall_not_opted_in).unwrap().into(),
        ))
        .await
        .unwrap();
    let denied_txt = tokio::time::timeout(Duration::from_secs(2), bridge.next())
        .await
        .expect("flash-write denial timeout")
        .unwrap()
        .unwrap()
        .into_text()
        .unwrap();
    let denied_env: WireEnvelope = serde_json::from_str(&denied_txt).unwrap();
    assert_eq!(denied_env.seq, Some(76));
    assert!(
        matches!(
            denied_env.message,
            WireMessage::Error {
                code: ErrorCode::FlashWriteDenied,
                ..
            }
        ),
        "client-supplied allow_flash_writes must not override the Hub setting, got {:?}",
        denied_env.message
    );
    {
        let guard = srv.state.inner.lock().unwrap();
        assert!(
            guard.instruments.get("xl7").unwrap().mux.q3_packets_remaining() == 0,
            "denied recall must not queue any Flash dump packets"
        );
        // The owner opts in on this Hub (what Settings / bridge-config `allow_flash_writes` does).
        let mut settings = guard
            .db
            .get_settings("xl7", "emu.xl7_command_station", "E-MU XL-7", 0, 4)
            .expect("read xl7 settings");
        settings.tier2b_enabled = true;
        guard
            .db
            .put_settings("emu.xl7_command_station", &settings)
            .expect("enable tier2b for xl7");
    }

    // 1. Cold Tier 2B RecallSnapshot referencing SQLite preset SHA-256:
    //    - Hydrates `dump_blobs` from DB
    //    - Emits initial `RecallProgress { cancelable: true }` (NEVER premature `RecallResult`!)
    //    - Holds `pending_leases` in memory (`slot_leases` stays empty while `Q3` is draining!)
    let recall = WireEnvelope::new(
        Some(77),
        WireMessage::RecallSnapshot {
            inst_id: "xl7".into(),
            project_key: "proj-tier2b".into(),
            tier: RecallTier::Tier2bScratchSlots,
            parts: vec![RecallPartState {
                part: 1,
                bank_cc0: None,
                bank_cc32: None,
                program: None,
                values: BTreeMap::new(),
                deep_blob_sha256: Some(blob_sha.clone()),
            }],
            focused_edit_part: None,
            allow_flash_writes: true,
        },
    );
    bridge
        .send(WsMessage::Text(serde_json::to_string(&recall).unwrap().into()))
        .await
        .unwrap();

    let bridge_prog_txt = tokio::time::timeout(Duration::from_secs(2), bridge.next())
        .await
        .expect("bridge recall_progress timeout")
        .unwrap()
        .unwrap()
        .into_text()
        .unwrap();
    let bridge_prog_env: WireEnvelope = serde_json::from_str(&bridge_prog_txt).unwrap();
    assert_eq!(bridge_prog_env.seq, Some(77));
    assert!(
        matches!(
            bridge_prog_env.message,
            WireMessage::RecallProgress {
                cancelable: true,
                ..
            }
        ),
        "expected initial cancelable RecallProgress on bridge, got {:?}",
        bridge_prog_env.message
    );

    // Subscribed screen also receives cancelable RecallProgress, remaining Q3 packets stay queued,
    // and SQLite `slot_leases` is NOT yet populated!
    let prog_txt = tokio::time::timeout(Duration::from_secs(2), screen.next())
        .await
        .expect("recall_progress timeout")
        .unwrap()
        .unwrap()
        .into_text()
        .unwrap();
    let prog_env: WireEnvelope = serde_json::from_str(&prog_txt).unwrap();
    assert!(matches!(
        prog_env.message,
        WireMessage::RecallProgress {
            cancelable: true,
            ..
        }
    ));

    {
        let guard = srv.state.inner.lock().unwrap();
        let inst = guard.instruments.get("xl7").unwrap();
        assert!(
            inst.mux.q3_packets_remaining() >= 2,
            "expected remaining Q3 packets awaiting 150ms pacing, got {}",
            inst.mux.q3_packets_remaining()
        );
        assert!(
            guard
                .db
                .find_slot_lease_by_sha256("xl7", &blob_sha)
                .unwrap()
                .is_none(),
            "slot_leases must NOT be committed before Q3 finishes draining"
        );
    }

    // 2. Send RecallCancel targeting seq 77 -> cancels pending Q3 job, discards pending_leases, and emits Canceled result!
    let cancel = WireEnvelope::new(
        Some(78),
        WireMessage::RecallCancel {
            inst_id: "xl7".into(),
            target_seq: 77,
        },
    );
    bridge
        .send(WsMessage::Text(serde_json::to_string(&cancel).unwrap().into()))
        .await
        .unwrap();

    let cancel_txt = tokio::time::timeout(Duration::from_secs(2), bridge.next())
        .await
        .expect("canceled recall_result timeout")
        .unwrap()
        .unwrap()
        .into_text()
        .unwrap();
    let cancel_env: WireEnvelope = serde_json::from_str(&cancel_txt).unwrap();
    assert_eq!(cancel_env.seq, Some(77));
    match cancel_env.message {
        WireMessage::RecallResult {
            status,
            project_key,
            ..
        } => {
            assert_eq!(status, RecallStatus::Canceled);
            assert_eq!(project_key, "proj-tier2b");
        }
        other => panic!("expected Canceled RecallResult, got {other:?}"),
    }

    // Drain screen's cancel progress + cancel result messages.
    for _ in 0..2 {
        let _ = tokio::time::timeout(Duration::from_secs(2), screen.next())
            .await
            .expect("screen cancel event timeout");
    }

    {
        let guard = srv.state.inner.lock().unwrap();
        let inst = guard.instruments.get("xl7").unwrap();
        assert_eq!(
            inst.mux.q3_packets_remaining(),
            0,
            "RecallCancel must clear all remaining Q3 dump packets immediately"
        );
        assert!(
            guard
                .db
                .find_slot_lease_by_sha256("xl7", &blob_sha)
                .unwrap()
                .is_none(),
            "canceled Tier 2B recall must NOT poison SQLite slot_leases cache"
        );
    }

    // 3. Re-issue cold Tier 2B RecallSnapshot (seq 88) and drain all Q3 packets via `flush_mux_tx`:
    //    `slot_leases` commits and `RecallResult::Ok` emits ONLY after the final Q3 packet leaves MUX!
    let recall_complete = WireEnvelope::new(
        Some(88),
        WireMessage::RecallSnapshot {
            inst_id: "xl7".into(),
            project_key: "proj-tier2b".into(),
            tier: RecallTier::Tier2bScratchSlots,
            parts: vec![RecallPartState {
                part: 1,
                bank_cc0: None,
                bank_cc32: None,
                program: None,
                values: BTreeMap::new(),
                deep_blob_sha256: Some(blob_sha.clone()),
            }],
            focused_edit_part: None,
            allow_flash_writes: true,
        },
    );
    bridge
        .send(WsMessage::Text(
            serde_json::to_string(&recall_complete).unwrap().into(),
        ))
        .await
        .unwrap();

    // First message on bridge is initial RecallProgress(cancelable=true).
    let init_prog: WireEnvelope = serde_json::from_str(
        &tokio::time::timeout(Duration::from_secs(2), bridge.next())
            .await
            .unwrap()
            .unwrap()
            .unwrap()
            .into_text()
            .unwrap(),
    )
    .unwrap();
    assert!(matches!(
        init_prog.message,
        WireMessage::RecallProgress {
            cancelable: true,
            ..
        }
    ));

    // Advance virtual clock across 150ms Q3 pacing intervals until Q3 finishes draining.
    let base_now = patchscreen_hub::midi_io::now_epoch_ms();
    for step in 1..=8u64 {
        srv.state.flush_mux_tx(base_now + step * 200);
    }

    // Drain incremental `RecallProgress` frames on `bridge` until final deferred `RecallResult::Ok` arrives!
    let mut saw_final_ok = false;
    for _ in 0..10 {
        let txt = tokio::time::timeout(Duration::from_secs(2), bridge.next())
            .await
            .expect("deferred recall_result timeout")
            .unwrap()
            .unwrap()
            .into_text()
            .unwrap();
        let env: WireEnvelope = serde_json::from_str(&txt).unwrap();
        assert_eq!(env.seq, Some(88));
        if let WireMessage::RecallResult {
            status,
            flash_writes_count,
            cache_hits,
            bytes_sent,
            ..
        } = env.message
        {
            assert_eq!(status, RecallStatus::Ok);
            assert_eq!(flash_writes_count, 1);
            assert_eq!(cache_hits, 0);
            assert!(bytes_sent > 628);
            saw_final_ok = true;
            break;
        }
    }
    assert!(saw_final_ok, "expected deferred RecallResult::Ok after Q3 finished draining");

    {
        let guard = srv.state.inner.lock().unwrap();
        assert!(
            guard
                .db
                .find_slot_lease_by_sha256("xl7", &blob_sha)
                .unwrap()
                .is_some(),
            "slot_leases must be committed once Q3 completes"
        );
    }

    // 4. Third recall for the same SHA-256 hits warm `slot_leases` cache (0 flash writes, immediate RecallResult)!
    let recall_warm = WireEnvelope::new(
        Some(89),
        WireMessage::RecallSnapshot {
            inst_id: "xl7".into(),
            project_key: "proj-tier2b".into(),
            tier: RecallTier::Tier2bScratchSlots,
            parts: vec![RecallPartState {
                part: 1,
                bank_cc0: None,
                bank_cc32: None,
                program: None,
                values: BTreeMap::new(),
                deep_blob_sha256: Some(blob_sha.clone()),
            }],
            focused_edit_part: None,
            allow_flash_writes: false,
        },
    );
    bridge
        .send(WsMessage::Text(
            serde_json::to_string(&recall_warm).unwrap().into(),
        ))
        .await
        .unwrap();
    let warm_txt = tokio::time::timeout(Duration::from_secs(2), bridge.next())
        .await
        .unwrap()
        .unwrap()
        .unwrap()
        .into_text()
        .unwrap();
    let warm_env: WireEnvelope = serde_json::from_str(&warm_txt).unwrap();
    assert_eq!(warm_env.seq, Some(89));
    match warm_env.message {
        WireMessage::RecallResult {
            status,
            flash_writes_count,
            cache_hits,
            ..
        } => {
            assert_eq!(status, RecallStatus::Ok);
            assert_eq!(flash_writes_count, 0);
            assert_eq!(cache_hits, 1);
        }
        other => panic!("expected immediate warm-cache RecallResult, got {other:?}"),
    }
}

#[test]
fn ui_bundle_hash_tracks_shell_components_stages_and_showcase_deterministically() {
    let nanos = std::time::SystemTime::now()
        .duration_since(std::time::UNIX_EPOCH)
        .unwrap_or_default()
        .as_nanos();
    let tmp_ui = std::env::temp_dir().join(format!(
        "patchscreen_ui_bundle_hash_test_{}_{}",
        std::process::id(),
        nanos
    ));
    for sub in ["shell", "components/nested", "stages", "showcase"] {
        std::fs::create_dir_all(tmp_ui.join(sub)).unwrap();
    }

    std::fs::write(tmp_ui.join("shell/index.html"), b"<!doctype html><title>v1</title>").unwrap();
    std::fs::write(tmp_ui.join("shell/tokens.css"), b":root { --a: 1; }").unwrap();
    std::fs::write(tmp_ui.join("shell/app.js"), b"window.PatchScreen = {};").unwrap();
    std::fs::write(tmp_ui.join("components/qr-code.js"), b"// qr v1").unwrap();
    std::fs::write(tmp_ui.join("components/nested/widget.css"), b".w {}").unwrap();
    std::fs::write(tmp_ui.join("stages/multi-mixer.js"), b"// mixer v1").unwrap();
    std::fs::write(tmp_ui.join("showcase/index.html"), b"<!doctype html>showcase v1").unwrap();
    std::fs::write(tmp_ui.join("components/README.md"), b"ignored non-web asset").unwrap();
    std::fs::write(tmp_ui.join("shell/.DS_Store"), b"ignored dotfile").unwrap();

    let h0 = compute_ui_bundle_hash(&tmp_ui);
    assert!(h0.starts_with("sha256:"), "expected sha256 prefix, got {h0}");
    assert_eq!(h0.len(), 7 + 64);
    assert_eq!(
        compute_ui_bundle_hash(&tmp_ui),
        h0,
        "bundle hash must be deterministic across invocations"
    );

    // Non-web assets and dotfiles must not perturb the UI bundle hash.
    std::fs::write(tmp_ui.join("components/README.md"), b"updated docs").unwrap();
    std::fs::write(tmp_ui.join("shell/.DS_Store"), b"updated dotfile").unwrap();
    assert_eq!(compute_ui_bundle_hash(&tmp_ui), h0);

    // Edits in shell/, components/, nested components/, stages/, and showcase/ must each change the hash.
    std::fs::write(tmp_ui.join("shell/app.js"), b"window.PatchScreen = { v: 2 };").unwrap();
    let h_shell = compute_ui_bundle_hash(&tmp_ui);
    assert_ne!(h_shell, h0, "shell/*.js edit must update ui_bundle_hash");

    std::fs::write(tmp_ui.join("components/qr-code.js"), b"// qr v2").unwrap();
    let h_comp = compute_ui_bundle_hash(&tmp_ui);
    assert_ne!(h_comp, h_shell, "components/*.js edit must update ui_bundle_hash");

    std::fs::write(tmp_ui.join("components/nested/widget.css"), b".w { color: red; }").unwrap();
    let h_nested = compute_ui_bundle_hash(&tmp_ui);
    assert_ne!(
        h_nested, h_comp,
        "nested components/**/*.css edit must update ui_bundle_hash"
    );

    std::fs::write(tmp_ui.join("stages/multi-mixer.js"), b"// mixer v2 (32 parts)").unwrap();
    let h_stage = compute_ui_bundle_hash(&tmp_ui);
    assert_ne!(h_stage, h_nested, "stages/*.js edit must update ui_bundle_hash");

    std::fs::write(tmp_ui.join("showcase/index.html"), b"<!doctype html>showcase v2").unwrap();
    let h_showcase = compute_ui_bundle_hash(&tmp_ui);
    assert_ne!(
        h_showcase, h_stage,
        "showcase/*.html edit must update ui_bundle_hash"
    );

    std::fs::write(tmp_ui.join("stages/new-stage.js"), b"// brand new stage").unwrap();
    let h_added = compute_ui_bundle_hash(&tmp_ui);
    assert_ne!(
        h_added, h_showcase,
        "adding a new .js asset must update ui_bundle_hash"
    );

    let _ = std::fs::remove_dir_all(&tmp_ui);
}

#[tokio::test]
async fn rest_mixer_32_parts_bridge_config_and_overlays_persistence_e2e() {
    let srv = TestServer::start(
        vec![("xl7".into(), "XL-7".into(), 0, load_xl7_profile())],
        false,
    )
    .await;
    let auth = format!("Bearer {}", srv.token);
    let auth_hdr = [("Authorization", auth.as_str())];

    // 1. Live 32-Part Mixer: Part 1 -> Port A (ch 0), Part 17 -> Port B (ch 0), Part 32 -> Port B (ch 15).
    let (st, _, m1) = srv
        .raw_http_req(
            "POST",
            "/v1/instruments/xl7/mixer",
            &auth_hdr,
            Some(r#"{"part":1,"volume":104,"pan":64,"bank_msb":0,"bank_lsb":3,"program":12}"#),
        )
        .await;
    assert_eq!(st, 200);
    let m1_json: serde_json::Value = serde_json::from_str(&m1).unwrap();
    assert_eq!(m1_json["ok"], true);
    assert_eq!(m1_json["inst_id"], "xl7");
    assert_eq!(m1_json["part"], 1);
    assert_eq!(m1_json["port"], "A");
    assert_eq!(m1_json["queued_messages"], 5);

    // Mute Part 1 -> CC 07 = 0 on Port A; Unmute Part 1 -> restores CC 07 = 104 on Port A.
    let (st, _, m_mute) = srv
        .raw_http_req(
            "POST",
            "/v1/instruments/xl7/mixer",
            &auth_hdr,
            Some(r#"{"part":1,"mute":true}"#),
        )
        .await;
    assert_eq!(st, 200);
    let mute_json: serde_json::Value = serde_json::from_str(&m_mute).unwrap();
    assert_eq!(mute_json["queued_messages"], 1);

    let (st, _, m_unmute) = srv
        .raw_http_req(
            "POST",
            "/v1/instruments/xl7/mixer",
            &auth_hdr,
            Some(r#"{"part":1,"mute":false}"#),
        )
        .await;
    assert_eq!(st, 200);
    let unmute_json: serde_json::Value = serde_json::from_str(&m_unmute).unwrap();
    assert_eq!(unmute_json["queued_messages"], 1);

    // Part 17 -> Port B ch 0; Part 32 -> Port B ch 15.
    let (st, _, m17) = srv
        .raw_http_req(
            "POST",
            "/v1/instruments/xl7/mixer",
            &auth_hdr,
            Some(r#"{"part":17,"volume":92,"pan":32}"#),
        )
        .await;
    assert_eq!(st, 200);
    let m17_json: serde_json::Value = serde_json::from_str(&m17).unwrap();
    assert_eq!(m17_json["port"], "B");
    assert_eq!(m17_json["queued_messages"], 2);

    let (st, _, m32) = srv
        .raw_http_req(
            "POST",
            "/v1/instruments/xl7/mixer",
            &auth_hdr,
            Some(r#"{"part":32,"volume":88,"program":5}"#),
        )
        .await;
    assert_eq!(st, 200);
    let m32_json: serde_json::Value = serde_json::from_str(&m32).unwrap();
    assert_eq!(m32_json["port"], "B");
    assert_eq!(m32_json["queued_messages"], 2);

    // Out-of-range parts (0 and 33) must return 400.
    let (st_zero, _, _) = srv
        .raw_http_req(
            "POST",
            "/v1/instruments/xl7/mixer",
            &auth_hdr,
            Some(r#"{"part":0,"volume":100}"#),
        )
        .await;
    assert_eq!(st_zero, 400);
    let (st_over, _, _) = srv
        .raw_http_req(
            "POST",
            "/v1/instruments/xl7/mixer",
            &auth_hdr,
            Some(r#"{"part":33,"volume":100}"#),
        )
        .await;
    assert_eq!(st_over, 400);

    let port_a_log = srv
        .state
        .port_pool
        .mock_instrument_out_log("xl7", MidiCablePort::A);
    let port_b_log = srv
        .state
        .port_pool
        .mock_instrument_out_log("xl7", MidiCablePort::B);
    assert!(
        port_a_log.contains(&vec![0xB0, 7, 104]),
        "expected CC 07 = 104 on Port A ch 1, got {port_a_log:?}"
    );
    assert!(
        port_a_log.contains(&vec![0xB0, 7, 0]),
        "expected mute CC 07 = 0 on Port A ch 1, got {port_a_log:?}"
    );
    assert!(
        port_a_log.contains(&vec![0xC0, 12]),
        "expected PC 12 on Port A ch 1, got {port_a_log:?}"
    );
    assert_eq!(
        port_b_log,
        vec![
            vec![0xB0, 7, 92],
            vec![0xB0, 10, 32],
            vec![0xBF, 7, 88],
            vec![0xCF, 5],
        ],
        "expected Parts 17 & 32 routed to Port B ch 1 & ch 16"
    );

    // 2. GET & PUT /v1/instruments/xl7/bridge-config
    let (st, _, bc_get) = srv
        .raw_http_req("GET", "/v1/instruments/xl7/bridge-config", &auth_hdr, None)
        .await;
    assert_eq!(st, 200);
    let bc_default: serde_json::Value = serde_json::from_str(&bc_get).unwrap();
    assert_eq!(bc_default["inst_id"], "xl7");
    assert_eq!(bc_default["recall_tier"], "tier2a");
    assert_eq!(bc_default["allow_flash_writes"], false);
    assert_eq!(bc_default["hub_url"], "ws://127.0.0.1:48100/v1/ws");
    assert!(
        !bc_default["macro_params"].as_array().unwrap().is_empty(),
        "expected profile-hydrated default macro_params"
    );

    let (st, _, bc_put) = srv
        .raw_http_req(
            "PUT",
            "/v1/instruments/xl7/bridge-config",
            &auth_hdr,
            Some(
                r#"{"recall_tier":"tier2b","allow_flash_writes":true,"hub_url":"ws://192.168.1.50:48100/v1/ws","macro_params":["quick_edit.knob_a","quick_edit.knob_b"]}"#,
            ),
        )
        .await;
    assert_eq!(st, 200);
    let bc_saved: serde_json::Value = serde_json::from_str(&bc_put).unwrap();
    assert_eq!(bc_saved["recall_tier"], "tier2b");
    assert_eq!(bc_saved["allow_flash_writes"], true);
    assert_eq!(bc_saved["hub_url"], "ws://192.168.1.50:48100/v1/ws");

    // Verify GET round-trip & invalid tier rejection.
    let (st, _, bc_get2) = srv
        .raw_http_req("GET", "/v1/instruments/xl7/bridge-config", &auth_hdr, None)
        .await;
    assert_eq!(st, 200);
    assert_eq!(
        serde_json::from_str::<serde_json::Value>(&bc_get2).unwrap(),
        bc_saved
    );

    let (st_bad_bc, _, _) = srv
        .raw_http_req(
            "PUT",
            "/v1/instruments/xl7/bridge-config",
            &auth_hdr,
            Some(r#"{"recall_tier":"tier99"}"#),
        )
        .await;
    assert_eq!(st_bad_bc, 400);

    // 3. GET & PUT /v1/instruments/xl7/overlays
    let (st, _, ov_get) = srv
        .raw_http_req("GET", "/v1/instruments/xl7/overlays", &auth_hdr, None)
        .await;
    assert_eq!(st, 200);
    let ov_default: serde_json::Value = serde_json::from_str(&ov_get).unwrap();
    assert_eq!(ov_default["inst_id"], "xl7");
    assert_eq!(ov_default["enabled_overlays"], serde_json::json!([]));
    assert!(
        !ov_default["available_overlays"]
            .as_array()
            .unwrap()
            .is_empty(),
        "expected available E-MU overlay metadata"
    );

    let first_ov_id = ov_default["available_overlays"][0]["id"]
        .as_str()
        .unwrap()
        .to_string();
    let put_ov_body = serde_json::json!({
        "enabled_overlays": [first_ov_id.clone(), first_ov_id.clone()]
    })
    .to_string();
    let (st, _, ov_put) = srv
        .raw_http_req(
            "PUT",
            "/v1/instruments/xl7/overlays",
            &auth_hdr,
            Some(&put_ov_body),
        )
        .await;
    assert_eq!(st, 200);
    let ov_saved: serde_json::Value = serde_json::from_str(&ov_put).unwrap();
    assert_eq!(
        ov_saved["enabled_overlays"],
        serde_json::json!([first_ov_id])
    );

    let (st, _, ov_get2) = srv
        .raw_http_req("GET", "/v1/instruments/xl7/overlays", &auth_hdr, None)
        .await;
    assert_eq!(st, 200);
    assert_eq!(
        serde_json::from_str::<serde_json::Value>(&ov_get2).unwrap()["enabled_overlays"],
        ov_saved["enabled_overlays"]
    );

    // Ensure internal __meta.* ui_views rows never leak into GET /v1/instruments/xl7/panels.
    let (st_panels, _, panels_body) = srv
        .raw_http_req("GET", "/v1/instruments/xl7/panels", &auth_hdr, None)
        .await;
    assert_eq!(st_panels, 200);
    let panels_json: serde_json::Value = serde_json::from_str(&panels_body).unwrap();
    for p in panels_json["panels"].as_array().unwrap() {
        let pid = p["id"].as_str().unwrap_or("");
        assert!(
            !pid.starts_with("__meta."),
            "internal metadata row leaked into panels list: {pid}"
        );
    }
    srv.handle.abort();
}

#[tokio::test]
async fn wave4_live_overlay_applies_to_schema_and_packet_delay_e2e() {
    let jv_prof = Profile::load_from_path(&repo_root().join("profiles/roland_jv1080.synth.yaml"))
        .expect("roland_jv1080.synth.yaml");
    let m1000_prof =
        Profile::load_from_path(&repo_root().join("profiles/oberheim_matrix1000.synth.yaml"))
            .expect("oberheim_matrix1000.synth.yaml");

    let srv = TestServer::start(
        vec![
            ("jv1080".into(), "Roland JV-1080".into(), 16, jv_prof),
            ("m1000".into(), "Oberheim Matrix-1000".into(), 0, m1000_prof),
        ],
        false,
    )
    .await;
    let auth = format!("Bearer {}", srv.token);
    let auth_hdr = [("Authorization", auth.as_str())];

    // 1. Baseline JV-1080 schema (6 params before SR-JV80-04 Vintage Synth overlay).
    let (st, _, jv_base_raw) = srv
        .raw_http_req("GET", "/v1/instruments/jv1080/schema", &auth_hdr, None)
        .await;
    assert_eq!(st, 200);
    let jv_base: serde_json::Value = serde_json::from_str(&jv_base_raw).unwrap();
    let base_hash = jv_base["schema_hash"].as_str().unwrap().to_string();
    let base_param_len = jv_base["parameters"].as_array().unwrap().len();
    assert_eq!(base_param_len, 6);

    // Enable `roland.sr_jv80.vintage` overlay via PUT /v1/instruments/jv1080/overlays.
    let (st, _, ov_put_raw) = srv
        .raw_http_req(
            "PUT",
            "/v1/instruments/jv1080/overlays",
            &auth_hdr,
            Some(r#"{"enabled_overlays":["roland.sr_jv80.vintage"]}"#),
        )
        .await;
    assert_eq!(st, 200, "overlay PUT failed: {ov_put_raw}");

    // Immediately verify GET /v1/instruments/jv1080/schema reflects additive params, enum extension, and new schema_hash.
    let (st, _, jv_exp_raw) = srv
        .raw_http_req("GET", "/v1/instruments/jv1080/schema", &auth_hdr, None)
        .await;
    assert_eq!(st, 200);
    let jv_exp: serde_json::Value = serde_json::from_str(&jv_exp_raw).unwrap();
    let exp_hash = jv_exp["schema_hash"].as_str().unwrap().to_string();
    assert_ne!(exp_hash, base_hash, "schema_hash must update when overlay is enabled");
    let exp_params = jv_exp["parameters"].as_array().unwrap();
    assert_eq!(exp_params.len(), 8);
    assert!(
        exp_params.iter().any(|p| p["id"] == "tone1.wave_group_id"),
        "expected additive parameter tone1.wave_group_id in expanded schema"
    );

    // Mismatched overlay (`emu.rom.composer` on Roland JV-1080) must be rejected with 400.
    let (st_mismatch, _, _) = srv
        .raw_http_req(
            "PUT",
            "/v1/instruments/jv1080/overlays",
            &auth_hdr,
            Some(r#"{"enabled_overlays":["emu.rom.composer"]}"#),
        )
        .await;
    assert_eq!(st_mismatch, 400);

    // Disabling overlays (`[]`) restores exact baseline schema & hash.
    let (st, _, _) = srv
        .raw_http_req(
            "PUT",
            "/v1/instruments/jv1080/overlays",
            &auth_hdr,
            Some(r#"{"enabled_overlays":[]}"#),
        )
        .await;
    assert_eq!(st, 200);
    let (_, _, jv_restored_raw) = srv
        .raw_http_req("GET", "/v1/instruments/jv1080/schema", &auth_hdr, None)
        .await;
    let jv_restored: serde_json::Value = serde_json::from_str(&jv_restored_raw).unwrap();
    assert_eq!(jv_restored["schema_hash"], base_hash);
    assert_eq!(jv_restored["parameters"].as_array().unwrap().len(), 6);

    // 2. Matrix-1000 `oberheim.matrix1000.v120` firmware overlay updates live Q2 `packet_delay_ms` & params.
    let base_delay = {
        let guard = srv.state.inner.lock().unwrap();
        guard.instruments["m1000"].mux.q2_packet_delay_ms()
    };
    let (st, _, m_put_raw) = srv
        .raw_http_req(
            "PUT",
            "/v1/instruments/m1000/overlays",
            &auth_hdr,
            Some(r#"{"enabled_overlays":["oberheim.matrix1000.v120"]}"#),
        )
        .await;
    assert_eq!(st, 200, "m1000 overlay PUT failed: {m_put_raw}");
    let updated_delay = {
        let guard = srv.state.inner.lock().unwrap();
        guard.instruments["m1000"].mux.q2_packet_delay_ms()
    };
    assert_eq!(updated_delay, 30);
    assert!(
        updated_delay < base_delay,
        "v1.20 firmware overlay must lower Matrix-1000 Q2 packet_delay_ms ({updated_delay} < {base_delay})"
    );

    srv.handle.abort();
}

#[tokio::test]
async fn wave4_syx_vault_capture_deduplication_and_binary_export_e2e() {
    let srv = TestServer::start(
        vec![("xl7".into(), "XL-7".into(), 0, load_xl7_profile())],
        false,
    )
    .await;
    let auth = format!("Bearer {}", srv.token);
    let auth_hdr = [("Authorization", auth.as_str())];

    // 1. Capture 3 slots from `user0` into the content-addressed SHA-256 Vault.
    let (st, _, cap1_raw) = srv
        .raw_http_req(
            "POST",
            "/v1/instruments/xl7/vault/capture",
            &auth_hdr,
            Some(r#"{"bank_id":"user0","max_slots":3}"#),
        )
        .await;
    assert_eq!(st, 200, "vault capture 1 failed: {cap1_raw}");
    let cap1: serde_json::Value = serde_json::from_str(&cap1_raw).unwrap();
    assert_eq!(cap1["slots_captured"], 3);
    assert!(cap1["new_blobs"].as_u64().unwrap() >= 1);
    assert!(cap1["stored_new_bytes"].as_u64().unwrap() > 0);

    // 2. Capture the same 3 untouched slots again -> 100% SHA-256 deduplicated (0 new blobs, 0 new bytes!).
    let (st, _, cap2_raw) = srv
        .raw_http_req(
            "POST",
            "/v1/instruments/xl7/vault/capture",
            &auth_hdr,
            Some(r#"{"bank_id":"user0","max_slots":3}"#),
        )
        .await;
    assert_eq!(st, 200, "vault capture 2 failed: {cap2_raw}");
    let cap2: serde_json::Value = serde_json::from_str(&cap2_raw).unwrap();
    assert_eq!(cap2["slots_captured"], 3);
    assert_eq!(cap2["new_blobs"], 0);
    assert_eq!(cap2["deduplicated_blobs"], 3);
    assert_eq!(cap2["stored_new_bytes"], 0);

    // 3. GET /v1/instruments/xl7/vault verifies 6 total entries backed by <= 3 unique blobs.
    let (st, _, list_raw) = srv
        .raw_http_req("GET", "/v1/instruments/xl7/vault?bank_id=user0", &auth_hdr, None)
        .await;
    assert_eq!(st, 200);
    let list_json: serde_json::Value = serde_json::from_str(&list_raw).unwrap();
    assert_eq!(list_json["stats"]["total_entries"], 6);
    assert!(list_json["stats"]["unique_blobs"].as_u64().unwrap() <= 3);
    assert!(
        list_json["stats"]["physical_blob_bytes"].as_u64().unwrap()
            < list_json["stats"]["logical_bytes"].as_u64().unwrap()
    );
    assert_eq!(list_json["entries"].as_array().unwrap().len(), 6);

    // 4. GET /v1/instruments/xl7/vault/export/user0 streams valid raw .syx SysEx binary bytes.
    let mut stream = TcpStream::connect(srv.addr).await.unwrap();
    let req = format!(
        "GET /v1/instruments/xl7/vault/export/user0 HTTP/1.1\r\nHost: {}\r\nAuthorization: Bearer {}\r\nConnection: close\r\n\r\n",
        srv.addr, srv.token
    );
    stream.write_all(req.as_bytes()).await.unwrap();
    let mut raw_resp = Vec::new();
    stream.read_to_end(&mut raw_resp).await.unwrap();
    let sep = raw_resp
        .windows(4)
        .position(|w| w == b"\r\n\r\n")
        .expect("HTTP header separator");
    let header_txt = String::from_utf8_lossy(&raw_resp[..sep]);
    assert!(header_txt.starts_with("HTTP/1.1 200"));
    assert!(
        header_txt
            .to_ascii_lowercase()
            .contains("content-type: application/octet-stream")
    );
    let syx_body = &raw_resp[sep + 4..];
    assert!(!syx_body.is_empty());
    assert_eq!(syx_body.first(), Some(&0xF0));
    assert_eq!(syx_body.last(), Some(&0xF7));

    srv.handle.abort();
}

#[tokio::test]
async fn wave4_controller_router_live_translation_led_feedback_and_ws_learn_e2e() {
    let srv = TestServer::start(
        vec![("xl7".into(), "XL-7".into(), 0, load_xl7_profile())],
        false,
    )
    .await;
    let auth = format!("Bearer {}", srv.token);
    let auth_hdr = [("Authorization", auth.as_str())];

    // Connect a Screen WS client and subscribe to `xl7`.
    let mut req = srv.ws_url().into_client_request().unwrap();
    req.headers_mut().insert(
        "Origin",
        HeaderValue::from_str(&format!("http://{}", srv.addr)).unwrap(),
    );
    let (mut ws, _) = tokio_tungstenite::connect_async(req).await.unwrap();
    let hello = WireEnvelope::new(
        Some(1),
        WireMessage::Hello {
            client_kind: ClientKind::Screen,
            client_name: "Learn-UI".into(),
            token: srv.token.clone(),
        },
    );
    ws.send(WsMessage::Text(serde_json::to_string(&hello).unwrap().into()))
        .await
        .unwrap();
    let _welcome = ws.next().await.unwrap().unwrap();

    ws.send(WsMessage::Text(
        r#"{"v":"0.1","seq":2,"type":"subscribe","inst_id":"xl7","parts":[1]}"#.into(),
    ))
    .await
    .unwrap();
    let _snapshot = ws.next().await.unwrap().unwrap();

    let before_din_len = srv.state.midi.mock_din_out_log().len();

    // Turn Midi Fighter Twister `enc_01` (Ch 1, CC 0, `rel_binary_offset` value 68 = +4 ticks -> `quick_edit.knob_a` on Page A).
    let (st, _, ev_raw) = srv
        .raw_http_req(
            "POST",
            "/v1/controllers/event",
            &auth_hdr,
            Some(
                r#"{"controller_id":"djtechtools.midi_fighter_twister","inst_id":"xl7","channel":1,"cc":0,"value":68,"ts_ms":10000}"#,
            ),
        )
        .await;
    assert_eq!(st, 200, "controller event failed: {ev_raw}");
    let ev_json: serde_json::Value = serde_json::from_str(&ev_raw).unwrap();
    assert_eq!(ev_json["ok"], true);
    assert_eq!(ev_json["active_page"], "A");
    assert_eq!(ev_json["q2_edits"], 1);
    assert_eq!(ev_json["activity"]["control_id"], "enc_01");
    assert_eq!(ev_json["activity"]["cc"], 0);
    assert_eq!(ev_json["activity"]["raw_value"], 68);

    // Verify WS client receives both binary `0x02` (`ParamDelta`) AND JSON `controller_activity`!
    let mut saw_param_delta = false;
    let mut saw_controller_activity = false;
    for _ in 0..2 {
        let msg = tokio::time::timeout(Duration::from_secs(2), ws.next())
            .await
            .expect("ws frame timeout")
            .unwrap()
            .unwrap();
        match msg {
            WsMessage::Binary(b) => {
                let (frame_type, _islot, part, _pidx, _rev) =
                    BinaryFrame::peek_header(&b).unwrap();
                assert_eq!(frame_type, BinaryFrameType::ParamDelta);
                assert_eq!(part, 1);
                saw_param_delta = true;
            }
            WsMessage::Text(txt) => {
                let v: serde_json::Value = serde_json::from_str(&txt).unwrap();
                if v["type"] == "controller_activity" {
                    assert_eq!(v["controller_id"], "djtechtools.midi_fighter_twister");
                    assert_eq!(v["control_id"], "enc_01");
                    assert_eq!(v["channel"], 1);
                    assert_eq!(v["cc"], 0);
                    assert_eq!(v["raw_value"], 68);
                    saw_controller_activity = true;
                }
            }
            _ => {}
        }
    }
    assert!(saw_param_delta, "expected 0x02 ParamDelta binary WS broadcast");
    assert!(
        saw_controller_activity,
        "expected controller_activity JSON WS broadcast"
    );

    // Verify Q2 MIDI CC packet was emitted to hardware DIN Out!
    assert!(
        srv.state.midi.mock_din_out_log().len() > before_din_len,
        "expected Q2 CC output on physical DIN"
    );

    // Flip to Page B using Side Right Middle bank button (Ch 4, CC 1, value 127) at ts_ms = 10300 (> 150 ms suppress window)
    // and verify active_page switches to "B" and LED ring feedback packets transmit to the controller!
    let (st2, _, ev2_raw) = srv
        .raw_http_req(
            "POST",
            "/v1/controllers/event",
            &auth_hdr,
            Some(
                r#"{"controller_id":"djtechtools.midi_fighter_twister","inst_id":"xl7","channel":4,"cc":1,"value":127,"ts_ms":10300}"#,
            ),
        )
        .await;
    assert_eq!(st2, 200);
    let ev2_json: serde_json::Value = serde_json::from_str(&ev2_raw).unwrap();
    assert_eq!(ev2_json["active_page"], "B");
    assert!(
        !srv.state
            .port_pool
            .mock_controller_out_log("djtechtools.midi_fighter_twister")
            .is_empty(),
        "expected bidirectional LED-ring feedback packets transmitted to Midi Fighter Twister"
    );

    srv.handle.abort();
}

// ===========================================================================
// Wave B Remediation E2E Regression Suite
// ===========================================================================

#[tokio::test]
async fn wave_b_live_din_non_blocking_hub_exclusive_tx_gate_and_pre_write_backup_e2e() {
    let profile = load_xl7_profile();
    let live_midi =
        MidiBridge::live_loopback_for_test(DEFAULT_VIRTUAL_PORT_NAME, "UM-ONE In", "UM-ONE Out");
    let srv = TestServer::start_with_midi(
        vec![("xl7".into(), "E-MU XL-7".into(), 0, profile.clone())],
        live_midi,
        600,
    )
    .await;
    let bearer = format!("Bearer {}", srv.token);
    let auth = [("Authorization", bearer.as_str())];

    // Connect a WS Screen client before starting the slow live DIN SysEx pull.
    let (mut screen, _) =
        connect_authed_ws(&srv.ws_url(), &srv.token, ClientKind::Screen, "Screen-Live").await;
    let sub = WireEnvelope::new(
        Some(1),
        WireMessage::Subscribe {
            inst_id: "xl7".into(),
            parts: Default::default(),
            follow_hw_touch: false,
        },
    );
    screen
        .send(WsMessage::Text(serde_json::to_string(&sub).unwrap().into()))
        .await
        .unwrap();
    let _snap = screen.next().await.unwrap().unwrap();

    // Deterministic gated 5-pin DIN responder: notifies when `0x11 0x04` arrives, then holds DIN I/O
    // open until the test verifies non-blocking REST/WS + zero mid-SysEx Q2 interleaving!
    let responder_state = srv.state.clone();
    let pull_request_seen = std::sync::Arc::new(tokio::sync::Notify::new());
    let pull_seen_cl = pull_request_seen.clone();
    let release_first_pull = std::sync::Arc::new(tokio::sync::Notify::new());
    let release_cl = release_first_pull.clone();
    let ack_writes = std::sync::Arc::new(std::sync::atomic::AtomicBool::new(false));
    let ack_writes_cl = ack_writes.clone();
    let stop_flag = std::sync::Arc::new(std::sync::atomic::AtomicBool::new(false));
    let stop_clone = stop_flag.clone();
    let responder = tokio::spawn(async move {
        use patchscreen_engine::{HwTransport, VirtualSynthSim};
        let mut hw_unit = VirtualSynthSim::from_profile(&profile);
        let bank = profile
            .storage
            .as_ref()
            .unwrap()
            .bank_by_id("user0")
            .unwrap()
            .clone();
        let mut processed = 0usize;
        let mut first_pull_gated = true;
        while !stop_clone.load(std::sync::atomic::Ordering::Acquire) {
            let log = responder_state.midi.mock_din_out_log();
            while processed < log.len() {
                let frame = log[processed].clone();
                processed += 1;
                if frame.len() >= 12 && frame.starts_with(&[0xF0, 0x18, 0x0F, 0x00, 0x55, 0x11, 0x04])
                {
                    if first_pull_gated {
                        first_pull_gated = false;
                        pull_seen_cl.notify_one();
                        release_cl.notified().await;
                    }
                    let slot = (frame[7] as u16) | ((frame[8] as u16) << 7);
                    let packets = hw_unit.request_dump(&profile, 0, &bank, slot).unwrap();
                    for (idx, pkt) in packets.into_iter().enumerate() {
                        responder_state.handle_raw_din_in(&pkt, 5000 + idx as u64);
                    }
                } else if frame.len() >= 9
                    && frame.starts_with(&[0xF0, 0x18, 0x0F, 0x00, 0x55, 0x10])
                    && matches!(frame[6], 0x03 | 0x04)
                    && ack_writes_cl.load(std::sync::atomic::Ordering::Acquire)
                {
                    // Closed-loop E-MU `0x7F` ACK packet for preset dump header (0x03) and data chunks (0x04).
                    let ack = [0xF0, 0x18, 0x0F, 0x00, 0x55, 0x7F, frame[6], frame[7], 0xF7];
                    responder_state.handle_raw_din_in(&ack, 6000);
                }
            }
            tokio::time::sleep(Duration::from_millis(5)).await;
        }
    });

    // Launch slow `POST /hw/pull` concurrently.
    let pull_addr = srv.addr;
    let pull_tok = srv.token.clone();
    let pull_task = tokio::spawn(async move {
        let mut stream = TcpStream::connect(pull_addr).await.unwrap();
        let body = r#"{"bank_id":"user0","slot":0,"save_to_library":true}"#;
        let req = format!(
            "POST /v1/instruments/xl7/hw/pull HTTP/1.1\r\nHost: {pull_addr}\r\nAuthorization: Bearer {pull_tok}\r\nContent-Type: application/json\r\nContent-Length: {}\r\nConnection: close\r\n\r\n{body}",
            body.len()
        );
        stream.write_all(req.as_bytes()).await.unwrap();
        let mut buf = Vec::new();
        stream.read_to_end(&mut buf).await.unwrap();
        String::from_utf8_lossy(&buf).into_owned()
    });

    // Wait until `LiveDinTransport` has sent the `0x11 0x04` request and is blocked awaiting DIN RX.
    tokio::time::timeout(Duration::from_secs(2), pull_request_seen.notified())
        .await
        .expect("pull request should be transmitted");
    let din_len_during_sysex = srv.state.midi.mock_din_out_log().len();

    // 1. Concurrent REST `GET /v1/instruments` MUST respond immediately (< 80 ms) while DIN I/O waits!
    let t0 = std::time::Instant::now();
    let (st_inst, _, _) = srv
        .raw_http_req("GET", "/v1/instruments", &auth, None)
        .await;
    let rest_latency = t0.elapsed();
    assert_eq!(st_inst, 200);
    assert!(
        rest_latency < Duration::from_millis(80),
        "Hub REST froze during live DIN SysEx transfer ({rest_latency:?})"
    );

    // 2. Concurrent WS `0x53` knob edit (`quick_edit.knob_a` = 99) updates ShadowState & WS immediately
    //    WITHOUT interleaving any `Q2` MIDI bytes onto DIN Out while `din_tx_busy` is active!
    let knob_a_idx = load_xl7_profile()
        .param_by_id("quick_edit.knob_a")
        .unwrap()
        .index;
    let knob_frame = BinaryFrame {
        frame_type: BinaryFrameType::ParamSet,
        inst_slot: 0,
        part: 1,
        param_index: knob_a_idx,
        raw_value: 99,
        rev: 1,
    }
    .encode(BinaryEncoding::U16Le)
    .unwrap();
    screen
        .send(WsMessage::Binary(knob_frame.to_vec().into()))
        .await
        .unwrap();
    let ws_echo = tokio::time::timeout(Duration::from_millis(80), screen.next())
        .await
        .expect("WS 0x53 broadcast must not block during live DIN SysEx")
        .unwrap()
        .unwrap()
        .into_data();
    let decoded = BinaryFrame::decode(&ws_echo, BinaryEncoding::U16Le).unwrap();
    assert_eq!(decoded.raw_value, 99);

    // Even if the 2ms `flush_mux_tx` loop ticks mid-SysEx, ZERO Q2 packets may interleave onto DIN Out!
    srv.state.flush_mux_tx(patchscreen_hub::midi_io::now_epoch_ms() + 100);
    assert_eq!(
        srv.state.midi.mock_din_out_log().len(),
        din_len_during_sysex,
        "flush_mux_tx must NOT interleave Q2 packets while LiveDinTransport owns DIN Out"
    );

    // Release the gated responder -> `hw/pull` completes and queued Q2 edit flushes cleanly!
    release_first_pull.notify_one();
    let raw_pull_resp = pull_task.await.unwrap();
    srv.state.flush_mux_tx(patchscreen_hub::midi_io::now_epoch_ms() + 200);
    assert!(raw_pull_resp.starts_with("HTTP/1.1 200"), "{raw_pull_resp}");
    let (_, pull_body) = raw_pull_resp.split_once("\r\n\r\n").unwrap();
    let pull_json: serde_json::Value = serde_json::from_str(pull_body).unwrap();
    let pulled_preset_id = pull_json["patch"]["preset_id"].as_str().unwrap().to_string();
    assert!(
        srv.state.midi.mock_din_out_log().len() > din_len_during_sysex,
        "queued Q2 edit must flush to DIN Out once LiveDinTransport releases din_tx_gate"
    );

    // 3. Enable `experimental_hw_write` and run live DIN `POST /hw/write` + `POST /hw/restore-backup`.
    let (st_set, _, _) = srv
        .raw_http_req(
            "PUT",
            "/v1/instruments/xl7/settings",
            &auth,
            Some(r#"{"experimental_hw_write":true}"#),
        )
        .await;
    assert_eq!(st_set, 200);

    // 3a. First attempt with `ack_writes = false`: `write_dump` times out (502), YET pre-overwrite
    //     backup for `user0` slot 1 MUST already be durably persisted in SQLite `hw_slot_backups`!
    let write_body = serde_json::json!({
        "preset_id": pulled_preset_id,
        "bank_id": "user0",
        "slot": 1,
        "allow_hw_write": true,
        "name": "bas:WaveB Live"
    })
    .to_string();
    let (st_wr_fail, _, _) = srv
        .raw_http_req(
            "POST",
            "/v1/instruments/xl7/hw/write",
            &auth,
            Some(&write_body),
        )
        .await;
    assert_eq!(st_wr_fail, 502);
    {
        let guard = srv.state.inner.lock().unwrap();
        let pre_write_count: i64 = guard
            .db
            .conn()
            .query_row(
                "SELECT COUNT(*) FROM hw_slot_backups WHERE inst_id = 'xl7' AND bank_id = 'user0' AND slot = 1",
                [],
                |r| r.get(0),
            )
            .unwrap();
        assert_eq!(
            pre_write_count, 1,
            "pre-overwrite backup MUST be committed to SQLite BEFORE write_dump transmits frames"
        );
    }

    // 3b. Enable closed-loop `0x7F` ACKs -> `POST /hw/write` and `POST /hw/restore-backup` succeed 200 OK!
    ack_writes.store(true, std::sync::atomic::Ordering::Release);
    let (st_wr, _, wr_raw) = srv
        .raw_http_req(
            "POST",
            "/v1/instruments/xl7/hw/write",
            &auth,
            Some(&write_body),
        )
        .await;
    assert_eq!(st_wr, 200, "live DIN hw/write failed: {wr_raw}");
    let wr_json: serde_json::Value = serde_json::from_str(&wr_raw).unwrap();
    assert_eq!(wr_json["written"], true);
    let backup_id = wr_json["backup_id"].as_str().unwrap().to_string();

    let restore_body = serde_json::json!({
        "backup_id": backup_id,
        "allow_hw_write": true
    })
    .to_string();
    let (st_rs, _, rs_raw) = srv
        .raw_http_req(
            "POST",
            "/v1/instruments/xl7/hw/restore-backup",
            &auth,
            Some(&restore_body),
        )
        .await;
    assert_eq!(st_rs, 200, "live DIN hw/restore-backup failed: {rs_raw}");

    stop_flag.store(true, std::sync::atomic::Ordering::Release);
    responder.await.unwrap();
    srv.handle.abort();
}

#[tokio::test]
async fn wave_b_port_pool_port_b_guard_explicit_unbind_and_soft_thru_sync_e2e() {
    let live_midi = MidiBridge::live_loopback_for_test(
        DEFAULT_VIRTUAL_PORT_NAME,
        "UM-ONE In",
        "UM-ONE Out A",
    );
    live_midi.set_simulated_ports_for_test(
        vec!["UM-ONE In".into()],
        vec!["UM-ONE Out A".into(), "UM-ONE Out B".into()],
    );
    let srv = TestServer::start_with_midi(
        vec![("xl7".into(), "E-MU XL-7".into(), 0, load_xl7_profile())],
        live_midi,
        200,
    )
    .await;
    let bearer = format!("Bearer {}", srv.token);
    let auth = [("Authorization", bearer.as_str())];

    // 1. Live mode with unbound `midi_out_port_b`: Part 17 mixer & audition return 503 and emit 0 bytes on Port A!
    let port_a_before = srv.state.midi.mock_din_out_log().len();
    let (st_m17_off, _, err_m17) = srv
        .raw_http_req(
            "POST",
            "/v1/instruments/xl7/mixer",
            &auth,
            Some(r#"{"part":17,"volume":110}"#),
        )
        .await;
    assert_eq!(st_m17_off, 503, "expected 503 when Port B unbound: {err_m17}");
    let (st_a17_off, _, _) = srv
        .raw_http_req(
            "POST",
            "/v1/instruments/xl7/audition",
            &auth,
            Some(r#"{"action":"note_on","part":17,"notes":[60],"velocity":100}"#),
        )
        .await;
    assert_eq!(st_a17_off, 503);
    assert_eq!(
        srv.state.midi.mock_din_out_log().len(),
        port_a_before,
        "unbound Port B must NEVER leak MIDI bytes onto Port A"
    );

    // 2. Bind `midi_out_port_b` + switch `soft_thru` to `"off"` via `PUT /settings`.
    let (st_set, _, set_raw) = srv
        .raw_http_req(
            "PUT",
            "/v1/instruments/xl7/settings",
            &auth,
            Some(r#"{"midi_out_port_b":"UM-ONE Out B","soft_thru":"off"}"#),
        )
        .await;
    assert_eq!(st_set, 200, "PUT settings failed: {set_raw}");
    let set_json: serde_json::Value = serde_json::from_str(&set_raw).unwrap();
    assert_eq!(set_json["port_b_live"], true);
    assert_eq!(
        srv.state.midi.soft_thru_mode(),
        patchscreen_engine::SoftThruMode::Off,
        "PUT /settings must update live MidiBridge soft_thru_mode"
    );

    // Part 17 mixer now succeeds and routes strictly to `Port B` (0 bytes on `Port A`).
    let (st_m17_on, _, _) = srv
        .raw_http_req(
            "POST",
            "/v1/instruments/xl7/mixer",
            &auth,
            Some(r#"{"part":17,"volume":111}"#),
        )
        .await;
    assert_eq!(st_m17_on, 200);
    assert_eq!(
        srv.state
            .port_pool
            .mock_instrument_out_log("xl7", MidiCablePort::B),
        vec![vec![0xB0, 7, 111]]
    );
    assert_eq!(
        srv.state.midi.mock_din_out_log().len(),
        port_a_before,
        "Port B traffic must stay isolated from Port A"
    );

    // 3. Explicit `""` port unbind on `Port A` must NOT auto-pick port 0 and must NOT flip into mock_mode!
    let (st_unbind, _, unbind_raw) = srv
        .raw_http_req(
            "PUT",
            "/v1/instruments/xl7/settings",
            &auth,
            Some(r#"{"midi_in_port":"","midi_out_port":""}"#),
        )
        .await;
    assert_eq!(st_unbind, 200);
    let unbind_json: serde_json::Value = serde_json::from_str(&unbind_raw).unwrap();
    assert!(unbind_json["active_midi_in"].is_null());
    assert!(unbind_json["active_midi_out"].is_null());
    assert_eq!(unbind_json["midi_mock_mode"], false);

    let (st_scan_offline, _, _) = srv
        .raw_http_req(
            "POST",
            "/v1/instruments/xl7/hw/scan",
            &auth,
            Some(r#"{"bank_id":"user0","max_slots":1}"#),
        )
        .await;
    assert_eq!(
        st_scan_offline, 503,
        "unbound live DIN ports must report honest 503 HARDWARE_OFFLINE (not silently simulate)"
    );

    srv.handle.abort();
}

#[tokio::test]
async fn wave_b_runtime_controller_map_hot_load_web_ui_led_feedback_and_tick_all_e2e() {
    let srv = TestServer::start(
        vec![("xl7".into(), "E-MU XL-7".into(), 0, load_xl7_profile())],
        false,
    )
    .await;
    let bearer = format!("Bearer {}", srv.token);
    let auth = [("Authorization", bearer.as_str())];

    // 1. GET /v1/controllers returns loaded hardware controller specs.
    let (st_list, _, list_raw) = srv
        .raw_http_req("GET", "/v1/controllers", &auth, None)
        .await;
    assert_eq!(st_list, 200);
    let list_json: serde_json::Value = serde_json::from_str(&list_raw).unwrap();
    assert!(
        list_json["controllers"]
            .as_array()
            .unwrap()
            .iter()
            .any(|c| c["id"] == "djtechtools.midi_fighter_twister")
    );

    // 2. Invalid param ID in `.map.yaml` returns 400 BAD_REQUEST.
    let bad_yaml = r#"
schema: "patchscreen.controller_map/v1"
id: "custom.twister.bad"
controller_id: "djtechtools.midi_fighter_twister"
profile_id: "emu.xl7_command_station"
name: "Bad Map"
author: "Test"
license: "MIT OR Apache-2.0"
pages:
  - id: "A"
    label: "Page A"
    bindings:
      - control: "enc_01"
        param: "nonexistent.param.id"
"#;
    let (st_bad, _, _) = srv
        .raw_http_req(
            "PUT",
            "/v1/instruments/xl7/controller-maps/custom.twister.bad",
            &auth,
            Some(&serde_json::json!({ "yaml": bad_yaml }).to_string()),
        )
        .await;
    assert_eq!(st_bad, 400);

    // 3. Hot-load a custom `.map.yaml` binding `enc_01` (Ch 1, CC 0) -> `quick_edit.knob_b` (param index 1).
    let good_yaml = r#"
schema: "patchscreen.controller_map/v1"
id: "custom.twister.xl7"
controller_id: "djtechtools.midi_fighter_twister"
profile_id: "emu.xl7_command_station"
name: "Custom XL-7 Twister Map"
author: "Test"
license: "MIT OR Apache-2.0"
pages:
  - id: "A"
    label: "Custom Filter"
    bindings:
      - control: "enc_01"
        param: "quick_edit.knob_b"
"#;
    let (st_good, _, good_raw) = srv
        .raw_http_req(
            "PUT",
            "/v1/instruments/xl7/controller-maps/custom.twister.xl7",
            &auth,
            Some(&serde_json::json!({ "yaml": good_yaml }).to_string()),
        )
        .await;
    assert_eq!(st_good, 200, "hot-load controller map failed: {good_raw}");
    let good_json: serde_json::Value = serde_json::from_str(&good_raw).unwrap();
    assert_eq!(good_json["ok"], true);
    assert_eq!(good_json["activated"], true);
    assert_eq!(good_json["pages"], 1);
    assert_eq!(good_json["bindings"], 1);

    // Ensure `__meta.controller_map.*` does not leak into `GET /panels`.
    let (_, _, panels_raw) = srv
        .raw_http_req("GET", "/v1/instruments/xl7/panels", &auth, None)
        .await;
    let panels_val: serde_json::Value = serde_json::from_str(&panels_raw).unwrap();
    assert!(
        panels_val["panels"]
            .as_array()
            .unwrap()
            .iter()
            .all(|p| !p["id"].as_str().unwrap_or("").starts_with("__meta."))
    );

    // 4. Web UI `0x53` edit on `quick_edit.knob_b` (param_index = 1, value = 96) MUST immediately
    //    push LED-ring feedback `[0xB0, 0, 96]` to `djtechtools.midi_fighter_twister`!
    let (mut screen, _) =
        connect_authed_ws(&srv.ws_url(), &srv.token, ClientKind::Screen, "UI").await;
    let (mut bridge, _) =
        connect_authed_ws(&srv.ws_url(), &srv.token, ClientKind::DawBridge, "CLAP-Bridge").await;
    let sub = WireEnvelope::new(
        Some(1),
        WireMessage::Subscribe {
            inst_id: "xl7".into(),
            parts: Default::default(),
            follow_hw_touch: false,
        },
    );
    bridge
        .send(WsMessage::Text(serde_json::to_string(&sub).unwrap().into()))
        .await
        .unwrap();
    let _ = bridge.next().await.unwrap().unwrap();

    let led_before = srv
        .state
        .port_pool
        .mock_controller_out_log("djtechtools.midi_fighter_twister")
        .len();
    let knob_b_idx = srv
        .state
        .inner
        .lock()
        .unwrap()
        .instruments["xl7"]
        .profile
        .param_by_id("quick_edit.knob_b")
        .unwrap()
        .index;
    let ui_frame = BinaryFrame {
        frame_type: BinaryFrameType::ParamSet,
        inst_slot: 0,
        part: 1,
        param_index: knob_b_idx,
        raw_value: 96,
        rev: 1,
    }
    .encode(BinaryEncoding::U16Le)
    .unwrap();
    screen
        .send(WsMessage::Binary(ui_frame.to_vec().into()))
        .await
        .unwrap();
    let _ = tokio::time::timeout(Duration::from_secs(2), bridge.next())
        .await
        .unwrap();

    let led_after_ui = srv
        .state
        .port_pool
        .mock_controller_out_log("djtechtools.midi_fighter_twister");
    assert!(
        led_after_ui.len() > led_before && led_after_ui.contains(&vec![0xB0, 0, 96]),
        "Web UI 0x53 knob write must update physical controller LED ring, got {led_after_ui:?}"
    );

    // 5. Turn physical `enc_01` at `ts_ms = 50_000` (without explicit `inst_id`!) -> resolves `xl7`,
    //    emits `GestureBegin` to `DawBridge`, and `flush_mux_tx(50_300)` expires the 250ms lease -> `GestureEnd`!
    let (st_ev, _, ev_raw) = srv
        .raw_http_req(
            "POST",
            "/v1/controllers/event",
            &auth,
            Some(
                r#"{"controller_id":"djtechtools.midi_fighter_twister","channel":1,"cc":0,"value":70,"ts_ms":50000}"#,
            ),
        )
        .await;
    assert_eq!(st_ev, 200, "{ev_raw}");

    let mut saw_ctrl_gesture_begin = false;
    for _ in 0..3 {
        if let Ok(Some(Ok(WsMessage::Text(txt)))) =
            tokio::time::timeout(Duration::from_millis(200), bridge.next()).await
            && let Ok(env) = serde_json::from_str::<WireEnvelope>(&txt)
            && matches!(env.message, WireMessage::GestureBegin { ref param_id, .. } if param_id == "quick_edit.knob_b")
        {
            saw_ctrl_gesture_begin = true;
            break;
        }
    }
    assert!(
        saw_ctrl_gesture_begin,
        "DawBridge must receive GestureBegin when physical controller encoder starts turning"
    );

    // Advance past 250 ms lease + 150 ms feedback suppress window via `flush_mux_tx`.
    srv.state.flush_mux_tx(50_350);
    let mut saw_ctrl_gesture_end = false;
    for _ in 0..3 {
        if let Ok(Some(Ok(WsMessage::Text(txt)))) =
            tokio::time::timeout(Duration::from_millis(200), bridge.next()).await
            && let Ok(env) = serde_json::from_str::<WireEnvelope>(&txt)
            && matches!(env.message, WireMessage::GestureEnd { ref param_id, .. } if param_id == "quick_edit.knob_b")
        {
            saw_ctrl_gesture_end = true;
            break;
        }
    }
    assert!(
        saw_ctrl_gesture_end,
        "flush_mux_tx tick_all must expire 250ms controller lease and emit GestureEnd"
    );

    srv.handle.abort();
}

#[tokio::test]
async fn wave_b_history_undo_redo_and_gesture_coalescing_e2e() {
    let srv = TestServer::start(
        vec![("xl7".into(), "E-MU XL-7".into(), 0, load_xl7_profile())],
        false,
    )
    .await;
    let bearer = format!("Bearer {}", srv.token);
    let auth = [("Authorization", bearer.as_str())];

    let (mut screen, _) =
        connect_authed_ws(&srv.ws_url(), &srv.token, ClientKind::Screen, "Screen").await;
    let (mut bridge, _) =
        connect_authed_ws(&srv.ws_url(), &srv.token, ClientKind::DawBridge, "Bridge").await;
    let sub = WireEnvelope::new(
        Some(1),
        WireMessage::Subscribe {
            inst_id: "xl7".into(),
            parts: Default::default(),
            follow_hw_touch: false,
        },
    );
    bridge
        .send(WsMessage::Text(serde_json::to_string(&sub).unwrap().into()))
        .await
        .unwrap();
    let _ = bridge.next().await.unwrap().unwrap();

    // Seed baseline value `quick_edit.knob_a` = 10 via single non-gesture write (1st undo step).
    let knob_a_idx = load_xl7_profile()
        .param_by_id("quick_edit.knob_a")
        .unwrap()
        .index;
    let init_frame = BinaryFrame {
        frame_type: BinaryFrameType::ParamSet,
        inst_slot: 0,
        part: 1,
        param_index: knob_a_idx,
        raw_value: 10,
        rev: 1,
    }
    .encode(BinaryEncoding::U16Le)
    .unwrap();
    screen
        .send(WsMessage::Binary(init_frame.to_vec().into()))
        .await
        .unwrap();
    let _ = tokio::time::timeout(Duration::from_secs(2), bridge.next())
        .await
        .unwrap()
        .unwrap()
        .unwrap();

    // Perform a 5-point knob drag bracketed by GestureBegin..GestureEnd -> must coalesce into ONE undo step!
    let g_begin = WireEnvelope::new(
        Some(10),
        WireMessage::GestureBegin {
            inst_id: "xl7".into(),
            part: 1,
            param_id: "quick_edit.knob_a".into(),
        },
    );
    screen
        .send(WsMessage::Text(serde_json::to_string(&g_begin).unwrap().into()))
        .await
        .unwrap();

    // Verify DawBridge receives peer `GestureBegin`!
    let b_begin_txt = tokio::time::timeout(Duration::from_secs(2), bridge.next())
        .await
        .unwrap()
        .unwrap()
        .unwrap()
        .into_text()
        .unwrap();
    let b_begin: WireEnvelope = serde_json::from_str(&b_begin_txt).unwrap();
    assert!(matches!(
        b_begin.message,
        WireMessage::GestureBegin { ref param_id, part: 1, .. } if param_id == "quick_edit.knob_a"
    ));

    for v in [25, 45, 65, 85, 105] {
        let f = BinaryFrame {
            frame_type: BinaryFrameType::ParamSet,
            inst_slot: 0,
            part: 1,
            param_index: knob_a_idx,
            raw_value: v,
            rev: 2,
        }
        .encode(BinaryEncoding::U16Le)
        .unwrap();
        screen
            .send(WsMessage::Binary(f.to_vec().into()))
            .await
            .unwrap();
        let _ = tokio::time::timeout(Duration::from_secs(2), bridge.next())
            .await
            .unwrap()
            .unwrap()
            .unwrap();
    }

    let g_end = WireEnvelope::new(
        Some(11),
        WireMessage::GestureEnd {
            inst_id: "xl7".into(),
            part: 1,
            param_id: "quick_edit.knob_a".into(),
            final_value: serde_json::json!(105),
        },
    );
    screen
        .send(WsMessage::Text(serde_json::to_string(&g_end).unwrap().into()))
        .await
        .unwrap();

    // Bridge receives final 0x02 delta + GestureEnd!
    let mut saw_peer_gesture_end = false;
    for _ in 0..2 {
        let msg = tokio::time::timeout(Duration::from_secs(2), bridge.next())
            .await
            .unwrap()
            .unwrap()
            .unwrap();
        if let WsMessage::Text(txt) = msg {
            let env: WireEnvelope = serde_json::from_str(&txt).unwrap();
            if matches!(env.message, WireMessage::GestureEnd { ref param_id, .. } if param_id == "quick_edit.knob_a")
            {
                saw_peer_gesture_end = true;
            }
        }
    }
    assert!(saw_peer_gesture_end, "DawBridge must receive peer GestureEnd");

    // GET /history?part=1 -> undo_depth == 2 (1 initial write + 1 coalesced 5-frame drag, NOT 6!).
    let (st_h, _, h_raw) = srv
        .raw_http_req("GET", "/v1/instruments/xl7/history?part=1", &auth, None)
        .await;
    assert_eq!(st_h, 200);
    let h_json: serde_json::Value = serde_json::from_str(&h_raw).unwrap();
    assert_eq!(h_json["undo_depth"], 2);
    assert_eq!(h_json["redo_depth"], 0);

    // POST /history/undo -> reverts drag from 105 back to 10 in one step, emits Q2 + 0x02 delta!
    let din_before_undo = srv.state.midi.mock_din_out_log().len();
    let (st_u, _, u_raw) = srv
        .raw_http_req("POST", "/v1/instruments/xl7/history/undo", &auth, Some("{}"))
        .await;
    assert_eq!(st_u, 200, "{u_raw}");
    srv.state.flush_mux_tx(patchscreen_hub::midi_io::now_epoch_ms() + 100);
    let u_json: serde_json::Value = serde_json::from_str(&u_raw).unwrap();
    assert_eq!(u_json["applied"], true);
    assert_eq!(u_json["undo_depth"], 1);
    assert_eq!(u_json["redo_depth"], 1);
    assert_eq!(
        srv.state.inner.lock().unwrap().instruments["xl7"]
            .shadow
            .values
            .get(&(1, knob_a_idx))
            .copied(),
        Some(10)
    );
    assert!(srv.state.midi.mock_din_out_log().len() > din_before_undo);
    let undo_delta = tokio::time::timeout(Duration::from_secs(2), bridge.next())
        .await
        .unwrap()
        .unwrap()
        .unwrap()
        .into_data();
    assert_eq!(
        BinaryFrame::decode(&undo_delta, BinaryEncoding::U16Le)
            .unwrap()
            .raw_value,
        10
    );

    // POST /history/redo -> restores 105!
    let (st_r, _, r_raw) = srv
        .raw_http_req("POST", "/v1/instruments/xl7/history/redo", &auth, Some("{}"))
        .await;
    assert_eq!(st_r, 200);
    let r_json: serde_json::Value = serde_json::from_str(&r_raw).unwrap();
    assert_eq!(r_json["applied"], true);
    assert_eq!(r_json["undo_depth"], 2);
    assert_eq!(r_json["redo_depth"], 0);
    assert_eq!(
        srv.state.inner.lock().unwrap().instruments["xl7"]
            .shadow
            .values
            .get(&(1, knob_a_idx))
            .copied(),
        Some(105)
    );

    srv.handle.abort();
}

#[tokio::test]
async fn wave_b_emu_0x1c_setup_rx_subscribe_part_filter_bridge_disconnect_and_isolation_guards_e2e()
{
    // 1. Verify `cli::derive_inst_id` and `cli::order_loaded_profiles` align with UI IDs and slot-0 ordering.
    let xl7 = load_xl7_profile();
    let ms2000 = Profile::load_from_path(&repo_root().join("profiles/korg_ms2000.synth.yaml"))
        .expect("korg_ms2000.synth.yaml");
    let jv1080 = Profile::load_from_path(&repo_root().join("profiles/roland_jv1080.synth.yaml"))
        .expect("roland_jv1080.synth.yaml");
    let m1000 =
        Profile::load_from_path(&repo_root().join("profiles/oberheim_matrix1000.synth.yaml"))
            .expect("oberheim_matrix1000.synth.yaml");
    let ordered = patchscreen_hub::cli::order_loaded_profiles(
        vec![
            (
                "jv1080".into(),
                "Roland JV-1080".into(),
                16,
                jv1080.clone(),
            ),
            (
                "m1000".into(),
                "Oberheim Matrix-1000".into(),
                0,
                m1000.clone(),
            ),
            ("xl7".into(), "E-MU XL-7".into(), 0, xl7.clone()),
            ("ms2000".into(), "Korg MS2000".into(), 0, ms2000.clone()),
        ],
        None,
    );
    assert_eq!(
        ordered[0].0, "xl7",
        "xl7 must be placed at inst_slot == 0 by default in multi-profile mode"
    );

    let srv = TestServer::start(
        vec![
            ("xl7".into(), "E-MU XL-7".into(), 0, xl7),
            ("ms2000".into(), "Korg MS2000".into(), 0, ms2000),
        ],
        false,
    )
    .await;
    let bearer = format!("Bearer {}", srv.token);
    let auth = [("Authorization", bearer.as_str())];

    // 2. Subscribe Client A to `parts: [2]` ONLY on `xl7`, and Client B to `parts: "all"`.
    let (mut client_part2, _) =
        connect_authed_ws(&srv.ws_url(), &srv.token, ClientKind::Screen, "Part2-Only").await;
    client_part2
        .send(WsMessage::Text(
            r#"{"v":"0.1","seq":1,"type":"subscribe","inst_id":"xl7","parts":[2]}"#.into(),
        ))
        .await
        .unwrap();
    let _ = client_part2.next().await.unwrap().unwrap();

    let (mut bridge, _) =
        connect_authed_ws(&srv.ws_url(), &srv.token, ClientKind::DawBridge, "DAW").await;
    bridge
        .send(WsMessage::Text(
            r#"{"v":"0.1","seq":1,"type":"subscribe","inst_id":"xl7","parts":"all"}"#.into(),
        ))
        .await
        .unwrap();
    let _ = bridge.next().await.unwrap().unwrap();

    // Send Part 1 write then Part 2 write -> `client_part2` MUST receive ONLY Part 2!
    let knob_a_idx = load_xl7_profile()
        .param_by_id("quick_edit.knob_a")
        .unwrap()
        .index;
    for (part, val) in [(1u8, 33i32), (2u8, 77i32)] {
        let frame = BinaryFrame {
            frame_type: BinaryFrameType::ParamSet,
            inst_slot: 0,
            part,
            param_index: knob_a_idx,
            raw_value: val,
            rev: 1,
        }
        .encode(BinaryEncoding::U16Le)
        .unwrap();
        bridge
            .send(WsMessage::Binary(frame.to_vec().into()))
            .await
            .unwrap();
    }
    let p2_only_bin = tokio::time::timeout(Duration::from_secs(2), client_part2.next())
        .await
        .unwrap()
        .unwrap()
        .unwrap()
        .into_data();
    let p2_decoded = BinaryFrame::decode(&p2_only_bin, BinaryEncoding::U16Le).unwrap();
    assert_eq!(
        p2_decoded.part, 2,
        "client subscribed to parts=[2] must NOT receive part=1 binary frames"
    );
    assert_eq!(p2_decoded.raw_value, 77);

    // 3. `DawBridge` sets `TransportState { playing: true }` then disconnects -> `clear_daw_transport()` resets playing to false!
    let ts_play = WireEnvelope::new(
        Some(5),
        WireMessage::TransportState {
            inst_id: "xl7".into(),
            playing: true,
            bpm: Some(128.0),
            source: patchscreen_core::wire::TransportSource::DawBridge,
        },
    );
    bridge
        .send(WsMessage::Text(serde_json::to_string(&ts_play).unwrap().into()))
        .await
        .unwrap();
    let _ = tokio::time::timeout(Duration::from_secs(2), client_part2.next())
        .await
        .unwrap();
    assert!(
        srv.state.inner.lock().unwrap().instruments["xl7"]
            .mux
            .transport_playing()
    );
    let _ = bridge.close(None).await;
    drop(bridge);
    for _ in 0..40 {
        if !srv.state.inner.lock().unwrap().instruments["xl7"]
            .mux
            .transport_playing()
        {
            break;
        }
        tokio::time::sleep(Duration::from_millis(10)).await;
    }
    assert!(
        !srv.state.inner.lock().unwrap().instruments["xl7"]
            .mux
            .transport_playing(),
        "last DawBridge disconnect must clear stale DAW transport state on PriorityMux"
    );

    // 4. E-MU `0x1C` CurrentSetupDump DIN RX updates `part_rom_ids`, `part_bank_program`,
    //    `q2_packet_delay_ms`, and broadcasts `StateSnapshot`!
    let mut setup_1c = vec![0xF0, 0x18, 0x0F, 0x00, 0x55, 0x1C];
    // 7 count words: n_master_gen=0, n_master_midi=17, n_master_fx=0, n_reserved=0, n_non_channel=0, n_channels=1, n_per_channel=9
    for word in [0u16, 17, 0, 0, 0, 1, 9] {
        setup_1c.push((word & 0x7F) as u8);
        setup_1c.push(((word >> 7) & 0x7F) as u8);
    }
    // 16-byte ASCII setup title
    setup_1c.extend_from_slice(b"WaveB Multi 01  ");
    // 17 master_midi words where index 16 is sysex_packet_delay_ms = 140
    for i in 0..17u16 {
        let word = if i == 16 { 140 } else { 0 };
        setup_1c.push((word & 0x7F) as u8);
        setup_1c.push(((word >> 7) & 0x7F) as u8);
    }
    // 1 channel entry (9 words): preset_id=25, vol=100, pan=0, mix=0, rsv=0, enable=1, rsv=0, rx_pc=1, rom_id=4
    for word in [25u16, 100, 0, 0, 0, 1, 0, 1, 4] {
        setup_1c.push((word & 0x7F) as u8);
        setup_1c.push(((word >> 7) & 0x7F) as u8);
    }
    setup_1c.push(0xF7);
    srv.state.handle_raw_din_in(&setup_1c, 90_000);

    {
        let guard = srv.state.inner.lock().unwrap();
        let xl7_inst = &guard.instruments["xl7"];
        assert_eq!(xl7_inst.mux.q2_packet_delay_ms(), 140);
        assert_eq!(xl7_inst.shadow.part_rom_ids.get(&1).copied(), Some(4));
        assert_eq!(
            xl7_inst.shadow.part_bank_program.get(&1).copied(),
            Some((Some(4), Some(0), Some(25)))
        );
    }
    let snap_txt = tokio::time::timeout(Duration::from_secs(2), client_part2.next())
        .await
        .expect("0x1C StateSnapshot broadcast timeout")
        .unwrap()
        .unwrap()
        .into_text()
        .unwrap();
    let snap_env: WireEnvelope = serde_json::from_str(&snap_txt).unwrap();
    assert!(matches!(snap_env.message, WireMessage::StateSnapshot { .. }));

    // 5. Security & cross-instrument isolation guards (`__meta.*` panel rejection + patch/config scoping).
    let (st_meta_put, _, _) = srv
        .raw_http_req(
            "PUT",
            "/v1/instruments/xl7/panels/__meta.overlays.xl7",
            &auth,
            Some("{}"),
        )
        .await;
    assert_eq!(st_meta_put, 400);
    let (st_meta_del, _, _) = srv
        .raw_http_req(
            "DELETE",
            "/v1/instruments/xl7/panels/__meta.overlays.xl7",
            &auth,
            None,
        )
        .await;
    assert_eq!(st_meta_del, 400);

    // Save patch + config on `xl7`, then verify `ms2000` CANNOT read or delete them!
    let (st_sp, _, sp_raw) = srv
        .raw_http_req(
            "POST",
            "/v1/instruments/xl7/patches",
            &auth,
            Some(r#"{"name":"XL7 Exclusive","params":{"quick_edit.knob_a":80}}"#),
        )
        .await;
    assert_eq!(st_sp, 200);
    let sp_id = serde_json::from_str::<serde_json::Value>(&sp_raw).unwrap()["patch"]["preset_id"]
        .as_str()
        .unwrap()
        .to_string();

    let (st_cross_get, _, _) = srv
        .raw_http_req(
            "GET",
            &format!("/v1/instruments/ms2000/patches/{sp_id}"),
            &auth,
            None,
        )
        .await;
    assert_eq!(st_cross_get, 404);
    let (st_cross_del, _, _) = srv
        .raw_http_req(
            "DELETE",
            &format!("/v1/instruments/ms2000/patches/{sp_id}"),
            &auth,
            None,
        )
        .await;
    assert_eq!(st_cross_del, 404);

    let (st_sc, _, sc_raw) = srv
        .raw_http_req(
            "POST",
            "/v1/instruments/xl7/configs",
            &auth,
            Some(r#"{"name":"XL7 Studio Setup"}"#),
        )
        .await;
    assert_eq!(st_sc, 200);
    let cfg_id = serde_json::from_str::<serde_json::Value>(&sc_raw).unwrap()["config"]["config_id"]
        .as_str()
        .unwrap()
        .to_string();
    let (st_cross_cfg_del, _, _) = srv
        .raw_http_req(
            "DELETE",
            &format!("/v1/instruments/ms2000/configs/{cfg_id}"),
            &auth,
            None,
        )
        .await;
    assert_eq!(st_cross_cfg_del, 404);

    srv.handle.abort();
}

#[tokio::test]
async fn panel_discovery_endpoints_din_cc_nrpn_symmetry_timeout_scaling_and_edit_buffer_audition() {
    use patchscreen_hub::midi_io::compute_dump_timeout_ms;

    // 1. Dynamic 3,125 B/s DIN timeout scaling (`4,104 B` DX7 VMEM -> `1,313 + 1,500 = 2,813 ms`).
    assert_eq!(compute_dump_timeout_ms(1_500, Some(4_104)), 2_813);
    assert_eq!(compute_dump_timeout_ms(1_500, Some(139)), 1_544);
    assert_eq!(compute_dump_timeout_ms(5_000, Some(267)), 5_000);

    // 2. Synthetic 4-part `channel_indexed` synth with `bool_threshold64`, `offset_64`, `nrpn_fast`, and `edit_buffer.write`.
    let test_synth_yaml = r#"
schema: patchscreen.profile/v0.2
meta:
  id: test.nord_like
  manufacturer: Test
  model: FourSlot
  family: test
  profile_version: 0.2.0
  license: MIT OR Apache-2.0
capabilities:
  two_way: true
  multitimbral_parts: 4
  edit_buffer_mode: live_ram
  edit_buffer_scope: per_part
  sysex_device_id: { min: 0, max: 15, default: 0, allow_broadcast_writes: false, allow_broadcast_dump_requests: false }
  batch_edit: { enabled: false, max_pairs_playing: 1, max_pairs_idle: 1, spec_hard_max_pairs: 1 }
  packet_delay_ms: { min: 0, max: 100, default: 0, safe_fallback: 20 }
addressing:
  strategy: channel_indexed
  part_base_offset: 1
codecs:
  cc_fast: { kind: midi_cc }
  nrpn_fast: { kind: midi_nrpn }
  nrpn_14bit: { kind: midi_nrpn, val_encoding: u14_be }
semantic_blocks:
  - { id: main, type: global, label: "Main" }
parameters:
  - { id: global.unison, index: 0, block: main, label: "Unison", value_type: bool, range: [0, 1], default: 0, codec_ref: cc_fast, fast_path_cc: 16, cc_wire_mode: bool_threshold64, automatable_priority: 1 }
  - { id: osc2.semi, index: 1, block: main, label: "Semi", value_type: int, range: [-64, 63], default: 0, codec_ref: cc_fast, fast_path_cc: 78, cc_wire_mode: offset_64, automatable_priority: 1 }
  - { id: mod.nrpn7, index: 2, block: main, label: "NRPN7", value_type: int, range: [-63, 63], default: 0, codec_ref: nrpn_fast, param_id_wire: [0x00, 0x12], automatable_priority: 1 }
  - { id: mod.nrpn14, index: 3, block: main, label: "NRPN14", value_type: int, range: [0, 500], default: 100, codec_ref: nrpn_fast, fast_path_nrpn: 9, automatable_priority: 1 }
  - { id: mixer.osc1_on, index: 4, block: main, label: "Osc 1 On", value_type: bool, range: [0, 1], default: 0, codec_ref: nrpn_14bit, param_id_wire: [3, 106], automatable_priority: 1 }
  - { id: arp.enabled, index: 5, block: main, label: "Arp On", value_type: bool, range: [0, 1], default: 0, codec_ref: nrpn_fast, param_id_wire: [0x00, 0x02], cc_wire_mode: bool_threshold64, automatable_priority: 1 }
  - { id: vp1.source, index: 6, block: main, label: "VP1 Src", value_type: enum, range: [0, 7], default: 0, codec_ref: nrpn_fast, param_id_wire: [0x04, 0x00], cc_wire_mode: bucket_128, automatable_priority: 1 }
golden_tests:
  - name: moog_14bit_nrpn_bool_switch_encode
    direction: encode
    inputs:
      codec: nrpn_14bit
      pairs:
        - { param_id_wire: [3, 106], value: 1 }
    expected_hex: "B0 63 03 B0 62 6A B0 06 00 B0 26 01"
  - name: korg_7bit_nrpn_bool_and_bucket_encode
    direction: encode
    inputs:
      codec: nrpn_fast
      pairs:
        - { param_id_wire: [0x00, 0x02], value: 1 }
        - { param_id_wire: [0x04, 0x00], value: 5 }
    expected_hex: "B0 63 00 B0 62 02 B0 06 7F B0 63 04 B0 62 00 B0 06 58"
storage:
  tier: slot_read_write
  verification: draft
  preserve_unknown_bytes: true
  edit_buffer:
    bank_wire_id: 0
    write: [0xF0, 0x7D, "$device_id", "$bank", "$slot", "$data", 0xF7]
  banks:
    - { id: ram, label: "RAM", wire_id: 1, slot_start: 0, slot_end: 9, writable: true, medium: ram }
  transfer:
    kind: single_packet
    request_frame: [0xF0, 0x7D, "$device_id", 0x0A, "$slot", 0xF7]
    write_frame: [0xF0, 0x7D, "$device_id", "$bank", "$slot", "$data", 0xF7]
  packing: { codec: raw_7bit, payload_offset: 5, unpacked_len: 16 }
  checksum: { hook: none }
  name_format: { offset: 0, length: 8, encoding: ascii_fixed }
  field_map:
    - { param_id: global.unison, offset: 8, encoding: u7 }
    - { param_id: osc2.semi, offset: 9, encoding: i7_offset64 }
"#;
    let four_slot = Profile::load_from_str(test_synth_yaml, None).unwrap();

    let srv = TestServer::start(
        vec![
            ("xl7".into(), "E-MU XL-7".into(), 0, load_xl7_profile()),
            ("fourslot".into(), "Test FourSlot".into(), 0, four_slot),
        ],
        false,
    )
    .await;
    let bearer = format!("Bearer {}", srv.token);
    let auth = [("Authorization", bearer.as_str())];

    // 3. `GET /v1/panels` and `GET /v1/instruments/xl7/panel` discovery endpoints.
    let (st_panels, _, body_panels) = srv.raw_http_req("GET", "/v1/panels", &auth, None).await;
    assert_eq!(st_panels, 200);
    let panels_arr: serde_json::Value = serde_json::from_str(&body_panels).unwrap();
    let arr = panels_arr.as_array().expect("/v1/panels must return JSON array");
    assert!(arr.len() >= 4);
    assert!(arr.iter().any(|p| {
        p["profile_id"] == "emu.xl7_command_station"
            && p["yaml"].as_str().is_some_and(|y| y.contains("patchscreen.panel/v1"))
    }));

    let (st_xl7_panel, _, body_xl7_panel) = srv
        .raw_http_req("GET", "/v1/instruments/xl7/panel", &auth, None)
        .await;
    assert_eq!(st_xl7_panel, 200);
    let xl7_panel: serde_json::Value = serde_json::from_str(&body_xl7_panel).unwrap();
    assert_eq!(xl7_panel["id"], "official.emu_xl7.hardware");
    assert!(xl7_panel["yaml"].as_str().is_some_and(|y| !y.is_empty()));

    // 4. Subscribe a WS Screen to `fourslot` -> scopes shared DIN RX to `fourslot`!
    let (mut ws, _) =
        connect_authed_ws(&srv.ws_url(), &srv.token, ClientKind::Screen, "Screen").await;
    let sub = WireEnvelope::new(
        Some(1),
        WireMessage::Subscribe {
            inst_id: "fourslot".into(),
            parts: Default::default(),
            follow_hw_touch: true,
        },
    );
    ws.send(WsMessage::Text(serde_json::to_string(&sub).unwrap().into()))
        .await
        .unwrap();
    let _snap = ws.next().await.unwrap().unwrap();

    // Client sets `global.unison = 1` on Slot B (`part = 2`) -> wire TX emits `[0xB1, 16, 127]`,
    // and immediate hardware echo `[0xB1, 16, 127]` is suppressed (`matches_recent_echo`)!
    let pset = WireEnvelope::new(
        Some(2),
        WireMessage::ParamSet {
            inst_id: "fourslot".into(),
            part: 2,
            changes: BTreeMap::from([
                ("global.unison".into(), serde_json::json!(1)),
                ("mixer.osc1_on".into(), serde_json::json!(1)),
                ("arp.enabled".into(), serde_json::json!(1)),
                ("vp1.source".into(), serde_json::json!(5)),
            ]),
        },
    );
    ws.send(WsMessage::Text(serde_json::to_string(&pset).unwrap().into()))
        .await
        .unwrap();
    for _ in 0..4 {
        let _delta = ws.next().await.unwrap().unwrap();
    }
    // Flush GCRA-paced Q2 queue across discrete ticks so all 4 queued frames drain cleanly.
    let base_ts = std::time::SystemTime::now()
        .duration_since(std::time::UNIX_EPOCH)
        .unwrap()
        .as_millis() as u64;
    for step in 1..=4 {
        srv.state.flush_mux_tx(base_ts + step * 25);
    }
    let tx_log_initial = srv
        .state
        .port_pool
        .mock_instrument_out_log("fourslot", patchscreen_hub::midi_io::MidiCablePort::A);
    assert!(tx_log_initial.contains(&vec![0xB1, 16, 127]));
    // Moog-style `nrpn_14bit` (`val_encoding: u14_be`, `range: [0, 1]`, `3:106` on Part 2 -> Ch 2 `0xB1`)
    // MUST emit 12-byte `CC 99=3, CC 98=106, CC 6=0, CC 38=1`!
    assert!(
        tx_log_initial.contains(&vec![0xB1, 99, 3, 0xB1, 98, 106, 0xB1, 6, 0, 0xB1, 38, 1]),
        "expected 12-byte 14-bit NRPN switch TX, got {tx_log_initial:02X?}"
    );
    // Korg MS2000-style 7-bit NRPN `bool_threshold64` (`00:02` -> `CC 6 = 0x7F`) & `bucket_128` (`04:00` `5/8` -> `CC 6 = 0x58`).
    assert!(
        tx_log_initial.contains(&vec![0xB1, 99, 0x00, 0xB1, 98, 0x02, 0xB1, 6, 0x7F]),
        "expected 9-byte 7-bit NRPN bool_threshold64 TX, got {tx_log_initial:02X?}"
    );
    assert!(
        tx_log_initial.contains(&vec![0xB1, 99, 0x04, 0xB1, 98, 0x00, 0xB1, 6, 0x58]),
        "expected 9-byte 7-bit NRPN bucket_128 TX, got {tx_log_initial:02X?}"
    );

    // Hardware sends OFF (`CC 16 = 32` < 64) on Ch 2 (`part 2`), centered bipolar `CC 78 = 64` (`0`),
    // negative bipolar `CC 78 = 40` (`-24`), plus dead Ch 6 (`0xB5`, out of 4-part bounds -> ignored!),
    // 7-bit signed NRPN (`0x00, 0x12`, data `44` -> `-20`), RPN Pitch Bend (`101/100` -> ignored by NRPN),
    // 14-bit NRPN (`9`, MSB `3`, LSB `20` -> `(3<<7)|20 = 404`), 14-bit bool NRPN,
    // and Korg 7-bit NRPN `bool_threshold64` (`CC 6 = 64 -> 1`) + `bucket_128` (`CC 6 = 120 -> 7`)!
    srv.state.handle_raw_din_in(
        &[
            0xB1, 16, 32, // bool_threshold64: 32 < 64 -> 0 (OFF) on Part 2
            0xB1, 78, 40, // offset_64: 40 - 64 -> -24 on Part 2
            0xB5, 16, 127, // Ch 6 > multitimbral_parts (4) -> ignored!
            0xB0, 99, 0x00, 0xB0, 98, 0x12, 0xB0, 6, 44, // 7-bit NRPN -> -20 on Part 1
            0xB0, 101, 0, 0xB0, 100, 0, 0xB0, 6, 2, // RPN Pitch Bend Range -> must NOT corrupt NRPN!
            0xB0, 99, 0x00, 0xB0, 98, 9, 0xB0, 6, 3, 0xB0, 38, 20, // 14-bit NRPN -> 404 on Part 1
            0xB0, 99, 3, 0xB0, 98, 106, 0xB0, 6, 0, 0xB0, 38, 1, // 14-bit bool NRPN `CC 6=0, CC 38=1` -> 1 (ON) on Part 1!
            0xB0, 99, 0x00, 0xB0, 98, 0x02, 0xB0, 6, 64, // 7-bit bool_threshold64 NRPN `CC 6=64` -> 1 on Part 1!
            0xB0, 99, 0x04, 0xB0, 98, 0x00, 0xB0, 6, 120, // 7-bit bucket_128 NRPN `CC 6=120` -> 7 on Part 1!
        ],
        60_000,
    );
    {
        let guard = srv.state.inner.lock().unwrap();
        let inst = guard.instruments.get("fourslot").unwrap();
        assert_eq!(inst.shadow.values.get(&(2, 0)), Some(&0));
        assert_eq!(inst.shadow.values.get(&(2, 1)), Some(&-24));
        assert!(!inst.shadow.values.contains_key(&(6, 0)));
        assert_eq!(inst.shadow.values.get(&(1, 2)), Some(&-20));
        assert_eq!(inst.shadow.values.get(&(1, 3)), Some(&404));
        assert_eq!(inst.shadow.values.get(&(1, 4)), Some(&1));
        assert_eq!(inst.shadow.values.get(&(1, 5)), Some(&1));
        assert_eq!(inst.shadow.values.get(&(1, 6)), Some(&7));
    }

    // 5. Save a software preset & `PresetAudition` on Slot C (`part = 3`) -> emits single-patch RAM Edit Buffer SysEx (`F0 7D 00 00 02 ... F7`)!
    let (st_save, _, save_raw) = srv
        .raw_http_req(
            "POST",
            "/v1/instruments/fourslot/patches",
            &auth,
            Some(r#"{"name":"MORPHLD","params":{"global.unison":1,"osc2.semi":-12}}"#),
        )
        .await;
    assert_eq!(st_save, 200);
    let preset_id = serde_json::from_str::<serde_json::Value>(&save_raw).unwrap()["patch"]["preset_id"]
        .as_str()
        .unwrap()
        .to_string();

    let aud = WireEnvelope::new(
        Some(3),
        WireMessage::PresetAudition {
            inst_id: "fourslot".into(),
            part: 3,
            preset_id,
        },
    );
    ws.send(WsMessage::Text(serde_json::to_string(&aud).unwrap().into()))
        .await
        .unwrap();
    tokio::time::sleep(Duration::from_millis(40)).await;

    let out_log = srv
        .state
        .port_pool
        .mock_instrument_out_log("fourslot", patchscreen_hub::midi_io::MidiCablePort::A);
    assert!(
        out_log.iter().any(|pkt| {
            pkt.len() == 22
                && pkt.starts_with(&[0xF0, 0x7D, 0x00, 0x00, 0x02])
                && pkt[5 + 8] == 1
                && pkt[5 + 9] == (64 - 12) as u8
                && pkt.last() == Some(&0xF7)
        }),
        "expected per-part RAM Edit Buffer SysEx dump on PresetAudition, got {out_log:02X?}"
    );

    srv.handle.abort();
}

#[tokio::test]
async fn hub_phase2_security_headers_host_origin_query_and_dotfiles_e2e() {
    let srv = TestServer::start(
        vec![("xl7".into(), "E-MU XL-7".into(), 0, load_xl7_profile())],
        false,
    )
    .await;
    let bearer = format!("Bearer {}", srv.token);
    let auth = [("Authorization", bearer.as_str())];

    // HUB-05 & HUB-06: security headers on API & static routes.
    let (code, headers, _) = srv.raw_http_req("GET", "/v1/hub/pairing", &auth, None).await;
    assert_eq!(code, 200);
    let hl = headers.to_ascii_lowercase();
    assert!(
        hl.contains("cache-control: no-store"),
        "missing no-store on /v1/hub/pairing: {headers}"
    );
    assert!(hl.contains("pragma: no-cache"), "missing pragma no-cache: {headers}");
    assert!(hl.contains("cross-origin-resource-policy: same-origin"));
    assert!(hl.contains("cross-origin-opener-policy: same-origin"));

    let (code, static_headers, _) = srv.raw_http_get("/shell/", &[]).await;
    assert_eq!(code, 200);
    let shl = static_headers.to_ascii_lowercase();
    assert!(shl.contains("cross-origin-resource-policy: same-origin"));
    assert!(shl.contains("cross-origin-opener-policy: same-origin"));

    // HUB-01: bare Host without port (when port != 80) and Origin without port must be rejected.
    let (code, _, _) = srv.raw_http_get("/v1/hub", &[("Host", "localhost")]).await;
    assert_eq!(code, 421, "bare Host: localhost without port must be rejected on non-80 port");
    let (code, _, _) = srv.raw_http_get("/v1/hub", &[("Host", "127.0.0.1")]).await;
    assert_eq!(code, 421);

    for bad_origin in [
        "http://localhost",
        "https://localhost",
        "http://127.0.0.1",
        "https://127.0.0.1",
        &format!("http://patchscreen.local:{}", srv.addr.port()),
    ] {
        let mut req = srv.ws_url().into_client_request().unwrap();
        req.headers_mut()
            .insert("Origin", HeaderValue::from_str(bad_origin).unwrap());
        let err = tokio_tungstenite::connect_async(req)
            .await
            .expect_err(&format!("Origin '{bad_origin}' must be rejected"));
        assert!(
            format!("{err}").contains("403"),
            "expected 403 for Origin '{bad_origin}', got {err}"
        );
    }

    // HUB-02: patchscreen.local is NOT allowlisted on loopback-only binds.
    let patchscreen_host = format!("patchscreen.local:{}", srv.addr.port());
    let (code, _, _) = srv
        .raw_http_get("/v1/hub", &[("Host", patchscreen_host.as_str())])
        .await;
    assert_eq!(code, 421, "patchscreen.local must be rejected on loopback-only Hub");
    let (_, _, pairing_body) = srv.raw_http_req("GET", "/v1/hub/pairing", &auth, None).await;
    let pairing: serde_json::Value = serde_json::from_str(&pairing_body).unwrap();
    assert_eq!(pairing["lan_hosts"].as_array().unwrap().len(), 0);

    // HUB-16: percent-encoded & semicolon-delimited ?token= bypasses rejected with 400.
    for path in [
        "/screen/xl7?%74oken=secret",
        "/v1/hub?foo=1&%54%4f%4b%45%4e=secret",
        "/v1/hub?foo=1;token=secret",
        "/v1/hub?+token=secret",
    ] {
        let (code, _, _) = srv.raw_http_get(path, &[]).await;
        assert_eq!(code, 400, "path '{path}' must be rejected with 400");
    }

    // HUB-15: dotfiles (raw and percent-encoded) on static mounts rejected.
    for dot_path in [
        "/shell/.DS_Store",
        "/shell/%2eDS_Store",
        "/screen/.env",
        "/components/.hidden",
        "/ui/shell/.git",
    ] {
        let (code, _, _) = srv.raw_http_get(dot_path, &[]).await;
        assert!(
            code == 400 || code == 404,
            "dotfile path '{dot_path}' must not be served (got {code})"
        );
    }

    // HUB-15: symlinks escaping ui/shell must not be served via /screen/<file>.
    #[cfg(unix)]
    {
        use std::os::unix::fs::symlink;
        let tmp_root = std::env::temp_dir().join(format!(
            "patchscreen-ui-symlink-{}",
            std::process::id()
        ));
        let _ = std::fs::remove_dir_all(&tmp_root);
        let ui_dir = tmp_root.join("ui");
        let shell_dir = ui_dir.join("shell");
        std::fs::create_dir_all(&shell_dir).unwrap();
        std::fs::write(shell_dir.join("index.html"), "<html>shell</html>").unwrap();
        let outside = tmp_root.join("secret.txt");
        std::fs::write(&outside, "TOP_SECRET_DATA").unwrap();
        symlink(&outside, shell_dir.join("escape.txt")).unwrap();

        let token = patchscreen_hub::auth::generate_token_hex();
        let db = EngineDb::open_in_memory().unwrap();
        let midi = MidiBridge::mock(DEFAULT_VIRTUAL_PORT_NAME);
        let allowlist = HostAllowlist::new(0, vec![]);
        let state = HubState::new(
            "sym-hub",
            token,
            allowlist,
            ui_dir,
            db,
            midi,
            vec![("xl7".into(), "E-MU XL-7".into(), 0, load_xl7_profile())],
        );
        let (listener, addr, state) =
            bind_and_prepare("127.0.0.1:0".parse().unwrap(), state)
                .await
                .unwrap();
        let app = build_router(state);
        let h = tokio::spawn(async move {
            let _ = axum::serve(listener, app).await;
        });

        let mut stream = TcpStream::connect(addr).await.unwrap();
        stream
            .write_all(
                format!("GET /screen/escape.txt HTTP/1.1\r\nHost: {addr}\r\nConnection: close\r\n\r\n")
                    .as_bytes(),
            )
            .await
            .unwrap();
        let mut resp = Vec::new();
        stream.read_to_end(&mut resp).await.unwrap();
        let resp_str = String::from_utf8_lossy(&resp);
        assert!(
            !resp_str.contains("TOP_SECRET_DATA"),
            "symlink escaping ui/shell must never be served: {resp_str}"
        );
        h.abort();
        let _ = std::fs::remove_dir_all(&tmp_root);
    }
}

#[tokio::test]
async fn hub_phase2_import_settings_configs_panels_isolation_and_caps_e2e() {
    let srv = TestServer::start(
        vec![
            ("xl7".into(), "E-MU XL-7".into(), 0, load_xl7_profile()),
            ("edge".into(), "Test BinaryEdge".into(), 1, load_binary_edge_profile()),
        ],
        false,
    )
    .await;
    let bearer = format!("Bearer {}", srv.token);
    let auth = [("Authorization", bearer.as_str())];

    // HUB-03: PUT /settings clamps packet_delay_ms to profile bounds (XL-7 max = 8000).
    let (code, _, body) = srv
        .raw_http_req(
            "PUT",
            "/v1/instruments/xl7/settings",
            &auth,
            Some(r#"{"packet_delay_ms":999999}"#),
        )
        .await;
    assert_eq!(code, 200, "put settings failed: {body}");
    let saved: serde_json::Value = serde_json::from_str(&body).unwrap();
    assert_eq!(saved["settings"]["packet_delay_ms"], 8000);

    // HUB-03 & HUB-09: POST /v1/import preserves local experimental_hw_write/tier2b_enabled,
    // clamps packet_delay_ms, ignores unknown inst_ids, rejects invalid views & oversized bundles.
    let crafted_import = serde_json::json!({
        "schema": "patchscreen.backup/v1",
        "exported_at": "2027-01-01T00:00:00Z",
        "patches": [],
        "settings": [
            {
                "inst_id": "xl7",
                "display_name": "E-MU XL-7",
                "sysex_device_id": 0,
                "packet_delay_ms": 500000,
                "soft_thru": "auto",
                "tier2b_enabled": true,
                "experimental_hw_write": true,
                "checklist_ack": false
            },
            {
                "inst_id": "unknown-ghost",
                "display_name": "Ghost",
                "sysex_device_id": 0,
                "packet_delay_ms": 0,
                "soft_thru": "auto",
                "tier2b_enabled": true,
                "experimental_hw_write": true,
                "checklist_ack": false
            }
        ],
        "configs": [],
        "views": []
    })
    .to_string();
    let (code, _, body) = srv
        .raw_http_req("POST", "/v1/import", &auth, Some(&crafted_import))
        .await;
    assert_eq!(code, 200, "sanitized import should succeed: {body}");
    let imp: serde_json::Value = serde_json::from_str(&body).unwrap();
    assert_eq!(imp["imported_settings"], 1, "unknown inst_id setting must be ignored");

    let (code, _, sbody) = srv
        .raw_http_req("GET", "/v1/instruments/xl7/settings", &auth, None)
        .await;
    assert_eq!(code, 200);
    let sjson: serde_json::Value = serde_json::from_str(&sbody).unwrap();
    assert_eq!(sjson["experimental_hw_write"], false, "import must not enable experimental_hw_write");
    assert_eq!(sjson["tier2b_enabled"], false, "import must not enable tier2b_enabled");
    assert_eq!(sjson["packet_delay_ms"], 8000, "import must clamp packet_delay_ms");

    // HUB-09: reject trimmed __meta.* view_id, invalid PanelSpec JSON, and >MAX_IMPORT_SETTINGS.
    let bad_meta_view = serde_json::json!({
        "schema": "patchscreen.backup/v1",
        "exported_at": "2027-01-01T00:00:00Z",
        "patches": [],
        "settings": [],
        "configs": [],
        "views": [{
            "view_id": " __meta.bridge_config.xl7",
            "name": "Evil",
            "targets_json": "[\"*\"]",
            "view_json": "{}",
            "is_builtin": false,
            "updated_at": 1
        }]
    })
    .to_string();
    let (code, _, _) = srv
        .raw_http_req("POST", "/v1/import", &auth, Some(&bad_meta_view))
        .await;
    assert_eq!(code, 400);

    let bad_panel_view = serde_json::json!({
        "schema": "patchscreen.backup/v1",
        "exported_at": "2027-01-01T00:00:00Z",
        "patches": [],
        "settings": [],
        "configs": [],
        "views": [{
            "view_id": "custom.evil",
            "name": "Evil",
            "targets_json": "[\"*\"]",
            "view_json": "{\"not_a_panel\":\"<img src=x onload=alert(1)>\"}",
            "is_builtin": false,
            "updated_at": 1
        }]
    })
    .to_string();
    let (code, _, _) = srv
        .raw_http_req("POST", "/v1/import", &auth, Some(&bad_panel_view))
        .await;
    assert_eq!(code, 400);

    let too_many_settings: Vec<serde_json::Value> = (0..=patchscreen_hub::server::MAX_IMPORT_SETTINGS)
        .map(|i| {
            serde_json::json!({
                "inst_id": format!("i-{i}"),
                "display_name": "X",
                "sysex_device_id": 0,
                "packet_delay_ms": 0,
                "soft_thru": "auto",
                "tier2b_enabled": false,
                "experimental_hw_write": false,
                "checklist_ack": false
            })
        })
        .collect();
    let cap_body = serde_json::json!({
        "schema": "patchscreen.backup/v1",
        "exported_at": "2027-01-01T00:00:00Z",
        "patches": [],
        "settings": too_many_settings,
        "configs": [],
        "views": []
    })
    .to_string();
    let (code, _, _) = srv
        .raw_http_req("POST", "/v1/import", &auth, Some(&cap_body))
        .await;
    assert_eq!(code, 400);

    // HUB-10: save_config_handler normalizes kind, forces readonly:false, blocks cross-instrument overwrite.
    let (code, _, _) = srv
        .raw_http_req(
            "POST",
            "/v1/instruments/xl7/configs",
            &auth,
            Some(r#"{"name":"CaseBypass","kind":" DAW_RECALL "}"#),
        )
        .await;
    assert_eq!(code, 403);

    let (code, _, body) = srv
        .raw_http_req(
            "POST",
            "/v1/instruments/xl7/configs",
            &auth,
            Some(r#"{"config_id":"shared-cfg","name":"Mine","kind":"snapshot","readonly":true}"#),
        )
        .await;
    assert_eq!(code, 200, "snapshot config save failed: {body}");
    let saved_cfg: serde_json::Value = serde_json::from_str(&body).unwrap();
    assert_eq!(saved_cfg["config"]["readonly"], false);

    // Another instrument cannot overwrite xl7's config_id.
    let (code, _, _) = srv
        .raw_http_req(
            "POST",
            "/v1/instruments/edge/configs",
            &auth,
            Some(r#"{"config_id":"shared-cfg","name":"Hijack","kind":"snapshot"}"#),
        )
        .await;
    assert_eq!(code, 403);

    // And because readonly was forced false, xl7 can still delete its own config.
    let (code, _, _) = srv
        .raw_http_req("DELETE", "/v1/instruments/xl7/configs/shared-cfg", &auth, None)
        .await;
    assert_eq!(code, 200);

    // HUB-10: put_instrument_panel refuses overwriting builtin view or another instrument's panel.
    let valid_xl7_panel = serde_json::json!({
        "schema": "patchscreen.panel/v1",
        "id": "custom.owned.by.xl7",
        "profile_id": "emu.xl7_command_station",
        "name": "XL-7 Owned",
        "sections": [{
            "id": "s1",
            "title": "Quick",
            "colSpan": 6,
            "grid": { "cols": 2, "rows": 1 },
            "controls": [{ "type": "knob", "param": "quick_edit.knob_a" }]
        }]
    })
    .to_string();
    let (code, _, body) = srv
        .raw_http_req(
            "PUT",
            "/v1/instruments/xl7/panels/custom.owned.by.xl7",
            &auth,
            Some(&valid_xl7_panel),
        )
        .await;
    assert_eq!(code, 200, "xl7 panel save failed: {body}");

    let hijack_edge_panel = serde_json::json!({
        "schema": "patchscreen.panel/v1",
        "id": "custom.owned.by.xl7",
        "profile_id": "test.binary_edge",
        "name": "Edge Hijack",
        "sections": [{
            "id": "s1",
            "title": "Hijack",
            "colSpan": 6,
            "grid": { "cols": 2, "rows": 1 },
            "controls": [{ "type": "knob", "param": "test.signed_val" }]
        }]
    })
    .to_string();
    let (code, _, _) = srv
        .raw_http_req(
            "PUT",
            "/v1/instruments/edge/panels/custom.owned.by.xl7",
            &auth,
            Some(&hijack_edge_panel),
        )
        .await;
    assert_eq!(code, 403, "cross-instrument panel overwrite must be forbidden");

    // Seed a builtin ui_view row and verify PUT /panels refuses overwriting it.
    {
        let guard = srv.state.inner.lock().unwrap();
        guard
            .db
            .upsert_ui_view(&patchscreen_engine::UiViewRecord {
                view_id: "builtin.locked.xl7".into(),
                name: "Locked Builtin".into(),
                targets_json: "[\"emu.xl7_command_station\"]".into(),
                view_json: valid_xl7_panel.clone(),
                is_builtin: true,
                updated_at: 1,
            })
            .unwrap();
    }
    let builtin_overwrite = valid_xl7_panel.replace("custom.owned.by.xl7", "builtin.locked.xl7");
    let (code, _, _) = srv
        .raw_http_req(
            "PUT",
            "/v1/instruments/xl7/panels/builtin.locked.xl7",
            &auth,
            Some(&builtin_overwrite),
        )
        .await;
    assert_eq!(code, 403, "builtin ui_view overwrite must be forbidden");

    // HUB-18: audition.notes cap, controller_event.midi cap, ad-hoc controller cap, WS part/string caps.
    let too_many_notes: Vec<u8> = vec![60; patchscreen_hub::server::MAX_AUDITION_NOTES + 1];
    let aud_body = serde_json::json!({ "action": "chord", "notes": too_many_notes }).to_string();
    let (code, _, _) = srv
        .raw_http_req("POST", "/v1/instruments/xl7/audition", &auth, Some(&aud_body))
        .await;
    assert_eq!(code, 400);

    let big_midi: Vec<u8> = vec![0xB0; patchscreen_hub::server::MAX_CONTROLLER_MIDI_BYTES + 1];
    let ctrl_big = serde_json::json!({ "controller_id": "test-ctrl", "midi": big_midi }).to_string();
    let (code, _, _) = srv
        .raw_http_req("POST", "/v1/controllers/event", &auth, Some(&ctrl_big))
        .await;
    assert_eq!(code, 400);

    for i in 0..patchscreen_hub::server::MAX_ADHOC_CONTROLLERS {
        let ev = serde_json::json!({
            "controller_id": format!("adhoc-{i}"),
            "inst_id": "xl7",
            "cc": 1,
            "value": 64
        })
        .to_string();
        let (code, _, _) = srv
            .raw_http_req("POST", "/v1/controllers/event", &auth, Some(&ev))
            .await;
        assert_eq!(code, 200);
    }
    let overflow_ev = serde_json::json!({
        "controller_id": "adhoc-overflow",
        "inst_id": "xl7",
        "cc": 1,
        "value": 64
    })
    .to_string();
    let (code, _, _) = srv
        .raw_http_req("POST", "/v1/controllers/event", &auth, Some(&overflow_ev))
        .await;
    assert_eq!(code, 429);

    // WS HUB-18 checks: part > 32, string on int param, overly long ControlRename label.
    let (mut ws, _) =
        connect_authed_ws(&srv.ws_url(), &srv.token, ClientKind::Screen, "CapsCheck").await;
    let bad_part_bin = BinaryFrame {
        frame_type: BinaryFrameType::ParamSet,
        inst_slot: 0,
        part: 33,
        param_index: 1,
        raw_value: 10,
        rev: 0,
    }
    .encode(BinaryEncoding::I16Le)
    .unwrap();
    ws.send(WsMessage::Binary(bad_part_bin.to_vec().into()))
        .await
        .unwrap();
    let err_txt = tokio::time::timeout(Duration::from_secs(2), ws.next())
        .await
        .unwrap()
        .unwrap()
        .unwrap()
        .into_text()
        .unwrap();
    let err_env: WireEnvelope = serde_json::from_str(&err_txt).unwrap();
    assert!(matches!(
        err_env.message,
        WireMessage::Error { code: ErrorCode::ValueOutOfRange, .. }
    ));

    let bad_str_param = WireEnvelope::new(
        Some(9),
        WireMessage::ParamSet {
            inst_id: "edge".into(),
            part: 1,
            changes: BTreeMap::from([("test.signed_val".into(), serde_json::json!("not-an-int"))]),
        },
    );
    ws.send(WsMessage::Text(serde_json::to_string(&bad_str_param).unwrap().into()))
        .await
        .unwrap();
    let err_txt2 = tokio::time::timeout(Duration::from_secs(2), ws.next())
        .await
        .unwrap()
        .unwrap()
        .unwrap()
        .into_text()
        .unwrap();
    let err_env2: WireEnvelope = serde_json::from_str(&err_txt2).unwrap();
    assert!(matches!(
        err_env2.message,
        WireMessage::Error { code: ErrorCode::ValueOutOfRange, .. }
    ));

    let long_rename = WireEnvelope::new(
        Some(10),
        WireMessage::ControlRename {
            inst_id: "edge".into(),
            part: Some(1),
            param_id: "test.signed_val".into(),
            label: "x".repeat(patchscreen_hub::server::MAX_WS_STRING_BYTES + 1),
        },
    );
    ws.send(WsMessage::Text(serde_json::to_string(&long_rename).unwrap().into()))
        .await
        .unwrap();
    let err_txt3 = tokio::time::timeout(Duration::from_secs(2), ws.next())
        .await
        .unwrap()
        .unwrap()
        .unwrap()
        .into_text()
        .unwrap();
    let err_env3: WireEnvelope = serde_json::from_str(&err_txt3).unwrap();
    assert!(matches!(
        err_env3.message,
        WireMessage::Error { code: ErrorCode::ValueOutOfRange, .. }
    ));
}

#[tokio::test]
async fn hub_phase2_ws_handshake_semaphore_and_slowloris_timeout_e2e() {
    let token = patchscreen_hub::auth::generate_token_hex();
    let db = EngineDb::open_in_memory().expect("db");
    let ui_dir = repo_root().join("ui");
    let midi = MidiBridge::mock(DEFAULT_VIRTUAL_PORT_NAME);
    let allowlist = HostAllowlist::new(0, vec![]);
    let state = HubState::new(
        "hardened-hub",
        token.clone(),
        allowlist,
        ui_dir,
        db,
        midi,
        vec![("xl7".into(), "E-MU XL-7".into(), 0, load_xl7_profile())],
    );
    let (listener, addr, state) =
        bind_and_prepare("127.0.0.1:0".parse().unwrap(), state)
            .await
            .expect("bind :0");
    let app = build_router(state);
    let hardened = patchscreen_hub::server::HardenedTcpListener::with_limits(
        listener,
        128,
        Duration::from_millis(150),
    );
    let handle = tokio::spawn(async move {
        let _ = axum::serve(hardened, app).await;
    });

    // 1. Slowloris peer sending incomplete HTTP headers must be disconnected after ~150 ms.
    let mut slow = TcpStream::connect(addr).await.unwrap();
    slow.write_all(format!("GET /v1/hub HTTP/1.1\r\nHost: {addr}\r\n").as_bytes())
        .await
        .unwrap();
    let mut buf = [0u8; 64];
    let read_res = tokio::time::timeout(Duration::from_secs(2), slow.read(&mut buf))
        .await
        .expect("Slowloris connection should close promptly");
    assert!(
        matches!(read_res, Ok(0) | Err(_)),
        "expected closed/reset stream for Slowloris peer, got {read_res:?}"
    );

    // 2. HUB-08: filling MAX_PENDING_WS_HANDSHAKES (32) unauthenticated WS handshakes causes 503.
    let ws_url = format!("ws://{addr}/v1/ws");
    let mut pending = Vec::new();
    for _ in 0..patchscreen_hub::server::MAX_PENDING_WS_HANDSHAKES {
        let (ws, _) = tokio_tungstenite::connect_async(&ws_url)
            .await
            .expect("pending ws slot should upgrade");
        pending.push(ws);
    }
    let overflow_err = tokio_tungstenite::connect_async(&ws_url)
        .await
        .expect_err("33rd pending WS handshake must be rejected with 503");
    assert!(
        format!("{overflow_err}").contains("503"),
        "expected 503 when handshake semaphore is saturated, got {overflow_err}"
    );
    drop(pending);
    handle.abort();
}

#[tokio::test]
async fn hub_q6_transport_state_ignores_spoofed_daw_source_from_screen() {
    let srv = TestServer::start(
        vec![("xl7".into(), "E-MU XL-7".into(), 0, load_xl7_profile())],
        false,
    )
    .await;
    let ws_url = srv.ws_url();

    // A Screen client spoofing TransportSource::DawBridge must NOT set mux daw_transport_override.
    let (mut screen, _) =
        connect_authed_ws(&ws_url, &srv.token, ClientKind::Screen, "Screen").await;
    screen
        .send(WsMessage::Text(
            r#"{"v":"0.1","seq":1,"type":"subscribe","inst_id":"xl7","parts":"all"}"#.into(),
        ))
        .await
        .unwrap();
    let _ = tokio::time::timeout(Duration::from_secs(2), screen.next())
        .await
        .expect("screen snapshot timeout");
    let spoof = WireEnvelope::new(
        Some(2),
        WireMessage::TransportState {
            inst_id: "xl7".into(),
            playing: true,
            bpm: Some(140.0),
            source: patchscreen_core::wire::TransportSource::DawBridge,
        },
    );
    screen
        .send(WsMessage::Text(serde_json::to_string(&spoof).unwrap().into()))
        .await
        .unwrap();
    let _ = tokio::time::timeout(Duration::from_secs(2), screen.next())
        .await
        .expect("screen echo timeout");
    {
        let guard = srv.state.inner.lock().unwrap();
        let inst = guard.instruments.get("xl7").unwrap();
        assert_eq!(
            inst.mux.stats(&inst.profile, 0).daw_transport_override,
            None,
            "Screen client must not be able to spoof DAW transport state"
        );
    }

    // A real DawBridge client CAN set mux daw_transport_override.
    let (mut bridge, _) =
        connect_authed_ws(&ws_url, &srv.token, ClientKind::DawBridge, "Bridge").await;
    bridge
        .send(WsMessage::Text(
            r#"{"v":"0.1","seq":1,"type":"subscribe","inst_id":"xl7","parts":"all"}"#.into(),
        ))
        .await
        .unwrap();
    let _ = tokio::time::timeout(Duration::from_secs(2), bridge.next())
        .await
        .expect("bridge snapshot timeout");
    let real_play = WireEnvelope::new(
        Some(3),
        WireMessage::TransportState {
            inst_id: "xl7".into(),
            playing: true,
            bpm: Some(128.0),
            source: patchscreen_core::wire::TransportSource::DawBridge,
        },
    );
    bridge
        .send(WsMessage::Text(serde_json::to_string(&real_play).unwrap().into()))
        .await
        .unwrap();
    let _ = tokio::time::timeout(Duration::from_secs(2), bridge.next())
        .await
        .expect("bridge echo timeout");
    {
        let guard = srv.state.inner.lock().unwrap();
        let inst = guard.instruments.get("xl7").unwrap();
        assert_eq!(
            inst.mux.stats(&inst.profile, 0).daw_transport_override,
            Some(true)
        );
    }

    srv.handle.abort();
}
