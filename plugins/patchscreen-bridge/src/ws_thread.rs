//! Dedicated single-thread synchronous `tungstenite` WebSocket client (zero `tokio`!).
//!
//! Reads `~/.patchscreen/hub.token`, connects to `ws://127.0.0.1:48100/v1/ws` with clean exponential
//! reconnect backoff, completes `hello` -> `welcome` -> `part_claim` -> `automation_map_update`
//! -> `recall_snapshot`, and bridges lock-free `rtrb v0.4` queues with 12-byte `0x53` binary frames.

use std::collections::BTreeMap;
use std::ffi::OsString;
use std::io::{self, ErrorKind, Read, Write};
use std::net::{IpAddr, Ipv6Addr, Shutdown, SocketAddr, TcpStream, ToSocketAddrs};
use std::path::{Path, PathBuf};
use std::sync::atomic::{AtomicBool, Ordering};
use std::sync::{Arc, Mutex};
use std::thread::{self, JoinHandle};
use std::time::{Duration, Instant};

use rtrb::{Consumer, Producer};
use patchscreen_core::profile::{BinaryEncoding, CompiledSchema};
use patchscreen_core::wire::{
    AutomationSlot, BinaryFrame, BinaryFrameType, ClientKind, InstrumentSummary, RecallPartState,
    SubscribeParts, TransportSource, WireEnvelope, WireMessage,
};
use tungstenite::protocol::{WebSocket, WebSocketConfig};
use tungstenite::Message;

use crate::params::{FIXED_MACROS, SLOT_COUNT};
use crate::rt_queue::{
    raw_to_normalized, sanitize_unit_f32, AudioToWsEvent, SlotMappingTable, SlotTarget,
    WsToAudioEvent,
};
use crate::state::{
    automation_map_from_schema, is_default_xl7_automation_map, BridgeChunkField, PluginChunkV1,
    MAX_CHUNK_PARTS, MAX_CHUNK_PART_VALUES,
};

pub const DEFAULT_WS_URL: &str = "ws://127.0.0.1:48100/v1/ws";
/// Maximum compiled schema HTTP response size accepted from a Hub (4 MiB).
pub const MAX_SCHEMA_BYTES: usize = 4 * 1024 * 1024;
/// Maximum token file size accepted by `read_hub_token` (4 KiB).
pub const MAX_TOKEN_FILE_BYTES: u64 = 4096;
/// Minimum/maximum length of a Hub pairing token read from disk.
pub const MIN_TOKEN_LEN: usize = 32;
pub const MAX_TOKEN_LEN: usize = 256;

/// Configuration for the background synchronous WS thread.
#[derive(Debug, Clone)]
pub struct BridgeWsConfig {
    pub ws_url: String,
    pub token_path: Option<PathBuf>,
    pub explicit_token: Option<String>,
    pub client_name: String,
    pub reconnect_initial: Duration,
    pub reconnect_max: Duration,
    pub io_poll_timeout: Duration,
    pub preloaded_schemas: BTreeMap<String, CompiledSchema>,
}

impl Default for BridgeWsConfig {
    fn default() -> Self {
        Self {
            ws_url: DEFAULT_WS_URL.to_string(),
            token_path: default_hub_token_path(),
            explicit_token: None,
            client_name: "PatchScreen Bridge".to_string(),
            reconnect_initial: Duration::from_millis(250),
            reconnect_max: Duration::from_secs(5),
            io_poll_timeout: Duration::from_millis(15),
            preloaded_schemas: BTreeMap::new(),
        }
    }
}

/// Resolves the target Hub WebSocket URL: custom `chunk.hub_url` (e.g. LAN Hub) overrides the
/// default localhost URL while allowing explicit test `config.ws_url` overrides when `chunk.hub_url`
/// is left at default.
pub fn resolve_ws_url(config: &BridgeWsConfig, chunk: &PluginChunkV1) -> String {
    if let Some(url) = chunk
        .hub_url
        .as_deref()
        .map(str::trim)
        .filter(|s| !s.is_empty())
        && url != DEFAULT_WS_URL
    {
        return url.to_string();
    }
    if !config.ws_url.trim().is_empty() {
        return config.ws_url.trim().to_string();
    }
    DEFAULT_WS_URL.to_string()
}

/// Resolves the user's home directory across macOS/Linux (`HOME`) and Windows
/// (`USERPROFILE` or `HOMEDRIVE` + `HOMEPATH`) without extra crates.
pub fn resolve_home_from_vars(
    home: Option<OsString>,
    user_profile: Option<OsString>,
    home_drive: Option<OsString>,
    home_path: Option<OsString>,
) -> Option<PathBuf> {
    if let Some(h) = home.filter(|s| !s.is_empty()) {
        return Some(PathBuf::from(h));
    }
    if let Some(up) = user_profile.filter(|s| !s.is_empty()) {
        return Some(PathBuf::from(up));
    }
    if let (Some(mut drive), Some(path)) = (
        home_drive.filter(|s| !s.is_empty()),
        home_path.filter(|s| !s.is_empty()),
    ) {
        drive.push(path);
        return Some(PathBuf::from(drive));
    }
    None
}

/// Resolves `~/.patchscreen/hub.token` (or `%USERPROFILE%\.patchscreen\hub.token` on Windows).
pub fn default_hub_token_path() -> Option<PathBuf> {
    resolve_home_from_vars(
        std::env::var_os("HOME"),
        std::env::var_os("USERPROFILE"),
        std::env::var_os("HOMEDRIVE"),
        std::env::var_os("HOMEPATH"),
    )
    .map(|home| home.join(".patchscreen").join("hub.token"))
}

/// Returns `true` when `host` (as parsed by [`parse_ws_host_port`]) names this machine.
pub fn is_loopback_host(host: &str) -> bool {
    let h = host.trim().trim_start_matches('[').trim_end_matches(']');
    h.eq_ignore_ascii_case("localhost") || h.parse::<IpAddr>().is_ok_and(|ip| ip.is_loopback())
}

/// Token file holding the pairing token for a *remote* Hub: `hubs/<host>.token` next to the
/// local `hub.token` (e.g. `~/.patchscreen/hubs/192.168.1.50.token`). The host is reduced to
/// `[a-z0-9.-]` (anything else becomes `_`) so it can never name another directory.
pub fn remote_hub_token_path(local_token_path: &Path, host: &str) -> Option<PathBuf> {
    let safe: String = host
        .trim()
        .trim_start_matches('[')
        .trim_end_matches(']')
        .chars()
        .map(|c| match c.to_ascii_lowercase() {
            c @ ('a'..='z' | '0'..='9' | '.' | '-') => c,
            _ => '_',
        })
        .collect();
    if safe.is_empty() || safe.chars().all(|c| c == '.') {
        return None;
    }
    Some(
        local_token_path
            .parent()?
            .join("hubs")
            .join(format!("{safe}.token")),
    )
}

/// Picks the token file whose secret may be sent to `ws_url`.
///
/// `ws_url` can come from the plugin state saved inside a DAW project (`chunk.hub_url`), i.e.
/// from a file somebody else may have authored. The local Hub's token (`hub.token`) is therefore
/// only ever sent to a loopback Hub. A Hub on another machine gets the token the user stored for
/// that host under `hubs/<host>.token`; without that file the bridge stays disconnected rather
/// than hand this machine's token to an address named by a project file.
pub fn token_path_for_hub_url(local_token_path: &Path, ws_url: &str) -> Option<PathBuf> {
    let (host, _port) = parse_ws_host_port(ws_url).ok()?;
    if is_loopback_host(&host) {
        Some(local_token_path.to_path_buf())
    } else {
        remote_hub_token_path(local_token_path, &host)
    }
}

#[cfg(unix)]
const fn unix_o_nofollow() -> i32 {
    #[cfg(any(
        target_os = "macos",
        target_os = "ios",
        target_os = "freebsd",
        target_os = "openbsd",
        target_os = "netbsd",
        target_os = "dragonfly"
    ))]
    {
        0x0100
    }
    #[cfg(all(
        target_os = "linux",
        any(
            target_arch = "aarch64",
            target_arch = "arm",
            target_arch = "powerpc",
            target_arch = "powerpc64"
        )
    ))]
    {
        0x8000
    }
    #[cfg(all(
        target_os = "linux",
        not(any(
            target_arch = "aarch64",
            target_arch = "arm",
            target_arch = "powerpc",
            target_arch = "powerpc64"
        ))
    ))]
    {
        0x20000
    }
    #[cfg(not(any(
        target_os = "macos",
        target_os = "ios",
        target_os = "freebsd",
        target_os = "openbsd",
        target_os = "netbsd",
        target_os = "dragonfly",
        target_os = "linux"
    )))]
    {
        0
    }
}

/// Validates a Hub instrument ID before interpolating it into an HTTP request path.
pub fn is_valid_inst_id(inst_id: &str) -> bool {
    (1..=64).contains(&inst_id.len())
        && !inst_id.contains("..")
        && inst_id
            .bytes()
            .all(|b| b.is_ascii_alphanumeric() || matches!(b, b'.' | b'_' | b'-'))
}

/// Validates a Hub pairing token string before sending it in HTTP headers or WS auth.
fn is_valid_token_chars(token: &str) -> bool {
    !token.is_empty() && token.bytes().all(|b| (0x21..=0x7E).contains(&b))
}

/// Reads and trims the hub token file if present, rejecting symlinks, non-regular files,
/// group/world-accessible Unix modes, oversized files, and malformed/control-character tokens.
pub fn read_hub_token(path: &Path) -> Option<String> {
    let sym_meta = std::fs::symlink_metadata(path).ok()?;
    if sym_meta.file_type().is_symlink() || !sym_meta.file_type().is_file() {
        return None;
    }

    let mut opts = std::fs::OpenOptions::new();
    opts.read(true);
    #[cfg(unix)]
    {
        use std::os::unix::fs::OpenOptionsExt;
        let flag = unix_o_nofollow();
        if flag != 0 {
            opts.custom_flags(flag);
        }
    }

    let file = opts.open(path).ok()?;
    let meta = file.metadata().ok()?;
    if !meta.is_file() || meta.len() > MAX_TOKEN_FILE_BYTES {
        return None;
    }

    #[cfg(unix)]
    {
        use std::os::unix::fs::{MetadataExt, PermissionsExt};
        if meta.dev() != sym_meta.dev() || meta.ino() != sym_meta.ino() {
            return None;
        }
        let mode = meta.permissions().mode() & 0o777;
        if (mode & 0o077) != 0 {
            return None;
        }
    }

    let mut raw = String::new();
    file.take(MAX_TOKEN_FILE_BYTES + 1)
        .read_to_string(&mut raw)
        .ok()?;
    if raw.len() as u64 > MAX_TOKEN_FILE_BYTES {
        return None;
    }
    let trimmed = raw.trim();
    if !(MIN_TOKEN_LEN..=MAX_TOKEN_LEN).contains(&trimmed.len()) || !is_valid_token_chars(trimmed) {
        return None;
    }
    Some(trimmed.to_string())
}

/// Owning handle for the single background WS `std::thread`. Signals shutdown and aborts any
/// active socket read/write so `Drop` returns promptly without stalling the DAW UI thread.
pub struct WsThreadHandle {
    shutdown: Arc<AtomicBool>,
    active_stream: Arc<Mutex<Option<TcpStream>>>,
    join: Option<JoinHandle<()>>,
}

impl WsThreadHandle {
    pub fn spawn(
        config: BridgeWsConfig,
        chunk: Arc<BridgeChunkField>,
        mappings: Arc<SlotMappingTable>,
        audio_rx: Consumer<AudioToWsEvent>,
        ws_tx: Producer<WsToAudioEvent>,
    ) -> Self {
        let shutdown = Arc::new(AtomicBool::new(false));
        let active_stream = Arc::new(Mutex::new(None));
        let shutdown_flag = Arc::clone(&shutdown);
        let stream_slot = Arc::clone(&active_stream);
        let join = thread::Builder::new()
            .name("patchscreen-bridge-ws".to_string())
            .spawn(move || {
                run_ws_loop(
                    config,
                    chunk,
                    mappings,
                    audio_rx,
                    ws_tx,
                    shutdown_flag,
                    stream_slot,
                );
            })
            .ok();
        Self {
            shutdown,
            active_stream,
            join,
        }
    }

    pub fn stop(&mut self) {
        self.shutdown.store(true, Ordering::Release);
        if let Some(stream) = self
            .active_stream
            .lock()
            .unwrap_or_else(|e| e.into_inner())
            .take()
        {
            let _ = stream.shutdown(Shutdown::Both);
        }
        if let Some(handle) = self.join.take() {
            let _ = handle.join();
        }
    }
}

impl Drop for WsThreadHandle {
    fn drop(&mut self) {
        self.stop();
    }
}

pub fn parse_ws_host_port(url: &str) -> Result<(String, u16), io::Error> {
    let trimmed = url.trim();
    if trimmed.is_empty() || trimmed.bytes().any(|b| b <= 0x20 || b == 0x7F) {
        return Err(io::Error::new(
            ErrorKind::InvalidInput,
            "ws_url must not be empty or contain whitespace/control characters",
        ));
    }
    if trimmed.len() >= 6 && trimmed[..6].eq_ignore_ascii_case("wss://") {
        return Err(io::Error::new(
            ErrorKind::Unsupported,
            "wss:// TLS URLs are not supported by patchscreen-bridge; use ws:// on localhost/LAN",
        ));
    }
    if trimmed.len() < 5 || !trimmed[..5].eq_ignore_ascii_case("ws://") {
        return Err(io::Error::new(
            ErrorKind::InvalidInput,
            "ws_url must start with ws://",
        ));
    }
    let rest = &trimmed[5..];
    if rest.contains('@') || rest.contains('?') || rest.contains('#') || rest.contains('\\') {
        return Err(io::Error::new(
            ErrorKind::InvalidInput,
            "ws_url must not contain userinfo, query, fragment, or backslash",
        ));
    }
    let (host_port, path_rest) = rest
        .split_once('/')
        .ok_or_else(|| io::Error::new(ErrorKind::InvalidInput, "ws_url must end with /v1/ws"))?;
    if path_rest != "v1/ws" {
        return Err(io::Error::new(
            ErrorKind::InvalidInput,
            "ws_url path must be exactly /v1/ws",
        ));
    }
    if host_port.is_empty() {
        return Err(io::Error::new(
            ErrorKind::InvalidInput,
            "missing host in ws_url",
        ));
    }
    if host_port.starts_with('[') {
        let bracket_end = host_port
            .find(']')
            .ok_or_else(|| io::Error::new(ErrorKind::InvalidInput, "unclosed IPv6 bracket in ws_url"))?;
        let host_slice = &host_port[1..bracket_end];
        if host_slice.is_empty() || host_slice.parse::<Ipv6Addr>().is_err() {
            return Err(io::Error::new(
                ErrorKind::InvalidInput,
                "invalid IPv6 literal in ws_url",
            ));
        }
        let after = &host_port[bracket_end + 1..];
        let port = if after.is_empty() {
            80
        } else if let Some(p_str) = after.strip_prefix(':') {
            if p_str.is_empty() || !p_str.bytes().all(|b| b.is_ascii_digit()) {
                return Err(io::Error::new(
                    ErrorKind::InvalidInput,
                    "invalid port in ws_url",
                ));
            }
            let port = p_str
                .parse::<u16>()
                .map_err(|_| io::Error::new(ErrorKind::InvalidInput, "invalid port in ws_url"))?;
            if port == 0 {
                return Err(io::Error::new(
                    ErrorKind::InvalidInput,
                    "port must be non-zero in ws_url",
                ));
            }
            port
        } else {
            return Err(io::Error::new(
                ErrorKind::InvalidInput,
                "unexpected characters after IPv6 host in ws_url",
            ));
        };
        return Ok((host_slice.to_string(), port));
    }
    if host_port.contains('[') || host_port.contains(']') {
        return Err(io::Error::new(
            ErrorKind::InvalidInput,
            "unexpected bracket in ws_url host",
        ));
    }
    let (host_slice, port) = if let Some((h, p)) = host_port.rsplit_once(':') {
        if h.is_empty() || h.contains(':') {
            return Err(io::Error::new(
                ErrorKind::InvalidInput,
                "invalid host in ws_url",
            ));
        }
        if p.is_empty() || !p.bytes().all(|b| b.is_ascii_digit()) {
            return Err(io::Error::new(
                ErrorKind::InvalidInput,
                "invalid port in ws_url",
            ));
        }
        let port = p
            .parse::<u16>()
            .map_err(|_| io::Error::new(ErrorKind::InvalidInput, "invalid port in ws_url"))?;
        if port == 0 {
            return Err(io::Error::new(
                ErrorKind::InvalidInput,
                "port must be non-zero in ws_url",
            ));
        }
        (h, port)
    } else {
        (host_port, 80)
    };
    if !host_slice
        .bytes()
        .all(|b| b.is_ascii_alphanumeric() || matches!(b, b'.' | b'-'))
    {
        return Err(io::Error::new(
            ErrorKind::InvalidInput,
            "invalid host characters in ws_url",
        ));
    }
    Ok((host_slice.to_string(), port))
}

fn format_host_header(host: &str, port: u16) -> String {
    if host.contains(':') {
        format!("[{host}]:{port}")
    } else {
        format!("{host}:{port}")
    }
}

fn resolve_socket_addr_fast(host: &str, port: u16, shutdown: &AtomicBool) -> io::Result<SocketAddr> {
    if shutdown.load(Ordering::Acquire) {
        return Err(io::Error::new(ErrorKind::Interrupted, "bridge shutting down"));
    }
    if let Ok(ip) = host.parse::<IpAddr>() {
        return Ok(SocketAddr::new(ip, port));
    }
    let require_loopback = is_loopback_host(host);
    let mut addrs = (host, port).to_socket_addrs()?;
    if require_loopback {
        addrs
            .find(|a| a.ip().is_loopback())
            .ok_or_else(|| {
                io::Error::new(
                    ErrorKind::PermissionDenied,
                    "loopback hostname did not resolve to a loopback IP",
                )
            })
    } else {
        addrs
            .next()
            .ok_or_else(|| io::Error::new(ErrorKind::NotFound, "could not resolve host"))
    }
}

fn connect_ws_at_addr(
    host: &str,
    port: u16,
    addr: SocketAddr,
    io_poll_timeout: Duration,
    shutdown: &AtomicBool,
    active_stream: &Mutex<Option<TcpStream>>,
) -> io::Result<WebSocket<TcpStream>> {
    if shutdown.load(Ordering::Acquire) {
        return Err(io::Error::new(ErrorKind::Interrupted, "bridge shutting down"));
    }
    let stream = TcpStream::connect_timeout(&addr, Duration::from_millis(200))?;
    stream.set_nodelay(true)?;
    stream.set_read_timeout(Some(io_poll_timeout))?;
    stream.set_write_timeout(Some(Duration::from_millis(200)))?;
    *active_stream.lock().unwrap_or_else(|e| e.into_inner()) = stream.try_clone().ok();
    let canonical_url = format!("ws://{}/v1/ws", format_host_header(host, port));
    let mut ws_cfg = WebSocketConfig::default();
    ws_cfg.max_message_size = Some(MAX_SCHEMA_BYTES);
    ws_cfg.max_frame_size = Some(2 * 1024 * 1024);
    let (ws, _resp) =
        tungstenite::client::client_with_config(canonical_url, stream, Some(ws_cfg)).map_err(
            |e| {
                *active_stream.lock().unwrap_or_else(|err| err.into_inner()) = None;
                io::Error::other(e.to_string())
            },
        )?;
    Ok(ws)
}

fn verify_hub_proof_at_addr(
    host: &str,
    port: u16,
    addr: SocketAddr,
    token: &str,
    shutdown: &AtomicBool,
) -> bool {
    use patchscreen_core::hub_proof::{
        extract_proof_from_json, proof_nonce_from_bytes, verify_hub_proof, HUB_PROOF_PATH,
    };
    if shutdown.load(Ordering::Acquire) || !is_valid_token_chars(token) {
        return false;
    }
    let Ok(mut stream) = TcpStream::connect_timeout(&addr, Duration::from_millis(200)) else {
        return false;
    };
    let _ = stream.set_read_timeout(Some(Duration::from_millis(500)));
    let _ = stream.set_write_timeout(Some(Duration::from_millis(500)));
    let host_hdr = format_host_header(host, port);
    let nonce = proof_nonce_from_bytes(&rand::random::<[u8; 16]>());
    let req = format!(
        "GET {HUB_PROOF_PATH}?nonce={nonce} HTTP/1.1\r\nHost: {host_hdr}\r\nConnection: close\r\n\r\n"
    );
    if stream.write_all(req.as_bytes()).is_err() {
        return false;
    }
    // The genuine answer is a few hundred bytes; never buffer more from an unknown listener.
    let mut buf = Vec::new();
    let _ = stream.take(16 * 1024).read_to_end(&mut buf);
    let raw = String::from_utf8_lossy(&buf);
    let Some((head, body)) = raw.split_once("\r\n\r\n") else {
        return false;
    };
    if !head.starts_with("HTTP/1.1 200") && !head.starts_with("HTTP/1.0 200") {
        return false;
    }
    extract_proof_from_json(body).is_some_and(|proof| verify_hub_proof(token, &nonce, proof))
}

/// Challenges the listener behind `ws_url` to prove it holds `token` before the bridge sends that
/// token in `hello` (see `patchscreen_core::hub_proof`). Any program can bind the Hub port while
/// the Hub is not running; one that cannot answer the challenge never sees the token. `false`
/// on any failure: closed port, timeout, missing endpoint (older Hub) or wrong proof.
pub fn verify_hub_proof_sync(ws_url: &str, token: &str, shutdown: &AtomicBool) -> bool {
    if shutdown.load(Ordering::Acquire) {
        return false;
    }
    let Ok((host, port)) = parse_ws_host_port(ws_url) else {
        return false;
    };
    let Ok(addr) = resolve_socket_addr_fast(&host, port, shutdown) else {
        return false;
    };
    verify_hub_proof_at_addr(&host, port, addr, token, shutdown)
}

fn fetch_compiled_schema_at_addr(
    host: &str,
    port: u16,
    addr: SocketAddr,
    inst_id: &str,
    token: &str,
    shutdown: &AtomicBool,
) -> Option<CompiledSchema> {
    if shutdown.load(Ordering::Acquire)
        || !is_valid_inst_id(inst_id)
        || !is_valid_token_chars(token)
    {
        return None;
    }
    let mut stream = TcpStream::connect_timeout(&addr, Duration::from_millis(500)).ok()?;
    let _ = stream.set_read_timeout(Some(Duration::from_millis(500)));
    let _ = stream.set_write_timeout(Some(Duration::from_millis(500)));
    let host_hdr = format_host_header(host, port);
    let req = format!(
        "GET /v1/instruments/{inst_id}/schema HTTP/1.1\r\nHost: {host_hdr}\r\nAuthorization: Bearer {token}\r\nConnection: close\r\n\r\n"
    );
    stream.write_all(req.as_bytes()).ok()?;
    let mut buf = Vec::new();
    stream
        .take((MAX_SCHEMA_BYTES + 1) as u64)
        .read_to_end(&mut buf)
        .ok()?;
    if buf.len() > MAX_SCHEMA_BYTES {
        return None;
    }
    let raw = std::str::from_utf8(&buf).ok()?;
    let (head, body) = raw.split_once("\r\n\r\n")?;
    if !head.starts_with("HTTP/1.1 200") && !head.starts_with("HTTP/1.0 200") {
        return None;
    }
    serde_json::from_str::<CompiledSchema>(body).ok()
}

fn resolve_slot_param_id(chunk: &BridgeChunkField, slot: u16) -> Option<String> {
    let from_chunk = chunk.snapshot().automation_map.into_iter().find_map(|s| {
        if s.slot == slot && !s.param_id.is_empty() {
            Some(s.param_id)
        } else {
            None
        }
    });
    if from_chunk.is_some() {
        return from_chunk;
    }
    FIXED_MACROS
        .get(slot as usize)
        .map(|m| m.param_id.to_string())
        .filter(|s| !s.is_empty())
}

fn find_slot_by_param_id(
    chunk: &BridgeChunkField,
    mappings: &SlotMappingTable,
    part: u8,
    param_id: &str,
) -> Option<(u16, SlotTarget)> {
    let snap = chunk.snapshot();
    for s in &snap.automation_map {
        let idx = s.slot as usize;
        if idx >= SLOT_COUNT {
            continue;
        }
        if s.param_id == param_id {
            let t = mappings.get(idx);
            if t.mapped && t.part == part {
                return Some((s.slot, t));
            }
        }
    }
    for (idx, m) in FIXED_MACROS.iter().enumerate() {
        if m.param_id == param_id {
            let t = mappings.get(idx);
            if t.mapped && t.part == part {
                return Some((idx as u16, t));
            }
        }
    }
    None
}

#[allow(clippy::too_many_arguments)]
fn hydrate_macros_for_instrument(
    config: &BridgeWsConfig,
    host: &str,
    port: u16,
    pinned_addr: SocketAddr,
    token: &str,
    inst: &InstrumentSummary,
    chunk: &BridgeChunkField,
    mappings: &SlotMappingTable,
    schema_cache: &mut BTreeMap<String, CompiledSchema>,
    shutdown: &AtomicBool,
) {
    let preloaded = config
        .preloaded_schemas
        .get(&inst.profile_id)
        .or_else(|| config.preloaded_schemas.get(&inst.inst_id))
        .cloned();

    // Always resolve & cache CompiledSchema (including for `emu.xl7_command_station`) so all 96
    // `User Macro` slots (`32..127`) map cleanly on `AutomationMapUpdate` and chunk reload.
    let schema_opt = if let Some(s) = preloaded {
        Some(s)
    } else if let Some(cached) = schema_cache.get(&inst.profile_id).cloned() {
        Some(cached)
    } else {
        fetch_compiled_schema_at_addr(host, port, pinned_addr, &inst.inst_id, token, shutdown)
    };

    let snap = chunk.snapshot();
    let default_part = snap.part.unwrap_or(1).max(1);

    let Some(schema) = schema_opt else {
        sync_fixed_xl7_fallback(&snap.automation_map, inst.inst_slot, mappings);
        chunk.refresh_slot_labels();
        return;
    };
    schema_cache.insert(inst.profile_id.clone(), schema.clone());

    let should_replace_map = inst.profile_id != "emu.xl7_command_station"
        && is_default_xl7_automation_map(&snap.automation_map);

    if should_replace_map || snap.automation_map.is_empty() {
        let (slots, targets) = automation_map_from_schema(&schema, inst.inst_slot, default_part);
        for (idx, target) in targets.into_iter().enumerate() {
            mappings.set(idx, target);
        }
        chunk.set_automation_map(slots);
    } else {
        sync_mappings_from_slots(&snap.automation_map, &schema, inst.inst_slot, mappings);
        chunk.refresh_slot_labels();
    }
}

fn sync_fixed_xl7_fallback(
    slots: &[AutomationSlot],
    inst_slot: u8,
    mappings: &SlotMappingTable,
) {
    for s in slots {
        let idx = s.slot as usize;
        if s.param_id.is_empty() {
            mappings.set(
                idx,
                SlotTarget {
                    mapped: false,
                    signed: false,
                    inst_slot,
                    part: s.target_part.max(1),
                    param_index: 0,
                    min: 0,
                    max: 127,
                },
            );
        } else if let Some(m) = FIXED_MACROS.iter().find(|m| m.param_id == s.param_id) {
            mappings.set(
                idx,
                SlotTarget {
                    mapped: true,
                    signed: m.min < 0,
                    inst_slot,
                    part: s.target_part.max(1),
                    param_index: m.param_index,
                    min: m.min,
                    max: m.max,
                },
            );
        }
    }
}

fn sync_mappings_from_slots(
    slots: &[AutomationSlot],
    schema: &CompiledSchema,
    inst_slot: u8,
    mappings: &SlotMappingTable,
) {
    for s in slots {
        let idx = s.slot as usize;
        if s.param_id.is_empty() {
            mappings.set(
                idx,
                SlotTarget {
                    mapped: false,
                    signed: false,
                    inst_slot,
                    part: s.target_part.max(1),
                    param_index: 0,
                    min: 0,
                    max: 127,
                },
            );
        } else if let Some(p) = schema.parameters.iter().find(|p| p.id == s.param_id) {
            mappings.set(
                idx,
                SlotTarget {
                    mapped: p.binary_encoding != BinaryEncoding::JsonOnly,
                    signed: p.binary_encoding == BinaryEncoding::I16Le || p.range[0] < 0,
                    inst_slot,
                    part: s.target_part.max(1),
                    param_index: p.index,
                    min: p.range[0],
                    max: p.range[1],
                },
            );
        }
    }
}

fn send_json(ws: &mut WebSocket<TcpStream>, seq: &mut u64, msg: WireMessage) -> Result<(), tungstenite::Error> {
    *seq = seq.wrapping_add(1);
    let env = WireEnvelope::new(Some(*seq), msg);
    let json = serde_json::to_string(&env).map_err(|e| tungstenite::Error::Io(io::Error::other(e)))?;
    ws.send(Message::Text(json.into()))
}

fn send_handshake_sequence(
    ws: &mut WebSocket<TcpStream>,
    seq: &mut u64,
    chunk: &BridgeChunkField,
    active_inst_id: &str,
    last_transport: (bool, Option<f64>),
) -> Result<(), tungstenite::Error> {
    let snap = chunk.snapshot();
    send_json(
        ws,
        seq,
        WireMessage::PartClaim {
            inst_id: active_inst_id.to_string(),
            mode: snap.mode,
            part: snap.part,
            project_key: snap.project_key.clone(),
            bridge_label: snap.bridge_label.clone(),
            force: false,
        },
    )?;
    if !snap.automation_map.is_empty() {
        send_json(
            ws,
            seq,
            WireMessage::AutomationMapUpdate {
                inst_id: active_inst_id.to_string(),
                project_key: snap.project_key.clone(),
                mode: snap.mode,
                part: snap.part,
                slots: snap.automation_map.clone(),
            },
        )?;
    }
    send_json(
        ws,
        seq,
        WireMessage::RecallSnapshot {
            inst_id: active_inst_id.to_string(),
            project_key: snap.project_key,
            tier: snap.tier,
            parts: snap.parts,
            focused_edit_part: snap.focused_edit_part,
            allow_flash_writes: snap.allow_flash_writes,
        },
    )?;
    send_json(
        ws,
        seq,
        WireMessage::TransportState {
            inst_id: active_inst_id.to_string(),
            playing: last_transport.0,
            bpm: last_transport.1,
            source: TransportSource::DawBridge,
        },
    )?;
    send_json(
        ws,
        seq,
        WireMessage::Subscribe {
            inst_id: active_inst_id.to_string(),
            parts: SubscribeParts::All("all".to_string()),
            follow_hw_touch: false,
        },
    )?;
    Ok(())
}

pub fn select_welcome_instrument<'a>(
    instruments: &'a [patchscreen_core::wire::InstrumentSummary],
    wanted_inst_id: &str,
    wanted_profile_id: Option<&str>,
    is_fresh_default: bool,
) -> Option<&'a patchscreen_core::wire::InstrumentSummary> {
    if is_fresh_default {
        return instruments
            .iter()
            .find(|i| i.inst_slot == 0 && i.online)
            .or_else(|| instruments.iter().find(|i| i.inst_slot == 0))
            .or_else(|| instruments.first());
    }

    if let Some(pid) = wanted_profile_id {
        if !wanted_inst_id.is_empty()
            && let Some(exact) = instruments
                .iter()
                .find(|i| i.inst_id == wanted_inst_id && i.profile_id == pid)
        {
            return Some(exact);
        }
        if let Some(by_profile) = instruments.iter().find(|i| i.profile_id == pid) {
            return Some(by_profile);
        }
    }

    if !wanted_inst_id.is_empty() {
        if let Some(exact) = instruments.iter().find(|i| i.inst_id == wanted_inst_id) {
            return Some(exact);
        }
        let lower = wanted_inst_id.to_ascii_lowercase();
        if lower.starts_with("xl7") {
            if let Some(xl7) = instruments
                .iter()
                .find(|i| i.profile_id == "emu.xl7_command_station")
            {
                return Some(xl7);
            }
        } else if let Some(prefix_match) = instruments.iter().find(|i| {
            let iid = i.inst_id.to_ascii_lowercase();
            lower.starts_with(&iid)
                || iid.starts_with(&lower)
                || i.profile_id
                    .rsplit('.')
                    .next()
                    .is_some_and(|s| lower.starts_with(&s.replace('_', "-")))
        }) {
            return Some(prefix_match);
        }
    }

    instruments
        .iter()
        .find(|i| i.inst_slot == 0 && i.online)
        .or_else(|| instruments.first())
}

fn is_timeout_err(err: &tungstenite::Error) -> bool {
    matches!(
        err,
        tungstenite::Error::Io(io_err)
            if matches!(io_err.kind(), ErrorKind::WouldBlock | ErrorKind::TimedOut)
    )
}

fn sleep_interruptible(duration: Duration, shutdown: &AtomicBool) {
    let start = Instant::now();
    let step = Duration::from_millis(50);
    while start.elapsed() < duration && !shutdown.load(Ordering::Acquire) {
        let remaining = duration.saturating_sub(start.elapsed());
        thread::sleep(remaining.min(step));
    }
}

fn run_ws_loop(
    config: BridgeWsConfig,
    chunk: Arc<BridgeChunkField>,
    mappings: Arc<SlotMappingTable>,
    mut audio_rx: Consumer<AudioToWsEvent>,
    mut ws_tx: Producer<WsToAudioEvent>,
    shutdown: Arc<AtomicBool>,
    active_stream: Arc<Mutex<Option<TcpStream>>>,
) {
    let mut backoff = config.reconnect_initial;
    let mut last_transport: (bool, Option<f64>) = (false, None);
    let mut schema_cache: BTreeMap<String, CompiledSchema> = config.preloaded_schemas.clone();

    while !shutdown.load(Ordering::Acquire) {
        // Resolve & parse the target once per attempt so proof, WS connect, and schema fetch
        // all talk to the exact same pinned SocketAddr (no DNS-rebinding TOCTOU).
        let active_ws_url = resolve_ws_url(&config, &chunk.snapshot());
        let Ok((active_host, active_port)) = parse_ws_host_port(&active_ws_url) else {
            mappings.set_connected(false);
            let _ = ws_tx.push(WsToAudioEvent::ConnectionState { connected: false });
            sleep_interruptible(backoff, &shutdown);
            backoff = (backoff * 2).min(config.reconnect_max);
            continue;
        };

        let token_from_file = config.explicit_token.is_none();
        let using_local_hub_token = token_from_file && is_loopback_host(&active_host);
        let token = config.explicit_token.clone().or_else(|| {
            config
                .token_path
                .as_deref()
                .and_then(|local| token_path_for_hub_url(local, &active_ws_url))
                .as_deref()
                .and_then(read_hub_token)
        });

        let Some(token) = token else {
            mappings.set_connected(false);
            let _ = ws_tx.push(WsToAudioEvent::ConnectionState { connected: false });
            sleep_interruptible(backoff, &shutdown);
            backoff = (backoff * 2).min(config.reconnect_max);
            continue;
        };

        let Ok(pinned_addr) = resolve_socket_addr_fast(&active_host, active_port, &shutdown) else {
            mappings.set_connected(false);
            let _ = ws_tx.push(WsToAudioEvent::ConnectionState { connected: false });
            sleep_interruptible(backoff, &shutdown);
            backoff = (backoff * 2).min(config.reconnect_max);
            continue;
        };

        // Never send the local `hub.token` unless the resolved peer IP is actually loopback.
        if using_local_hub_token && !pinned_addr.ip().is_loopback() {
            mappings.set_connected(false);
            let _ = ws_tx.push(WsToAudioEvent::ConnectionState { connected: false });
            sleep_interruptible(backoff, &shutdown);
            backoff = (backoff * 2).min(config.reconnect_max);
            continue;
        }

        // A token read from disk is the user's real Hub secret: only present it to a listener
        // that has just proved it already knows it. (`explicit_token` is the in-process test
        // hook and is never a real secret.)
        if token_from_file
            && !verify_hub_proof_at_addr(&active_host, active_port, pinned_addr, &token, &shutdown)
        {
            mappings.set_connected(false);
            let _ = ws_tx.push(WsToAudioEvent::ConnectionState { connected: false });
            sleep_interruptible(backoff, &shutdown);
            backoff = (backoff * 2).min(config.reconnect_max);
            continue;
        }

        let mut ws = match connect_ws_at_addr(
            &active_host,
            active_port,
            pinned_addr,
            config.io_poll_timeout,
            &shutdown,
            &active_stream,
        ) {
            Ok(ws) => ws,
            Err(_) => {
                mappings.set_connected(false);
                sleep_interruptible(backoff, &shutdown);
                backoff = (backoff * 2).min(config.reconnect_max);
                continue;
            }
        };

        // Reset backoff on TCP/WS connect.
        backoff = config.reconnect_initial;
        let mut seq: u64 = 0;
        let session_token = token.clone();

        if send_json(
            &mut ws,
            &mut seq,
            WireMessage::Hello {
                client_kind: ClientKind::DawBridge,
                client_name: config.client_name.clone(),
                token,
            },
        )
        .is_err()
        {
            sleep_interruptible(backoff, &shutdown);
            continue;
        }

        let mut handshake_sent = false;
        let boot_snap = chunk.snapshot();
        let mut active_inst_id = boot_snap.inst_id;
        let mut active_profile_id = boot_snap.profile_id.unwrap_or_default();
        let mut active_inst_slot: u8 = 0;
        let mut known_instruments: Vec<patchscreen_core::wire::InstrumentSummary> = Vec::new();

        mappings.set_connected(true);
        let _ = ws_tx.push(WsToAudioEvent::ConnectionState { connected: true });

        while !shutdown.load(Ordering::Acquire) {
            // 1. Drain outbound events from the RT audio thread.
            let mut write_failed = false;
            let mut reconnect_for_new_url = false;
            while let Ok(evt) = audio_rx.pop() {
                match evt {
                    AudioToWsEvent::ParamChange {
                        slot,
                        normalized,
                        inst_slot,
                        part,
                        param_index,
                        raw_value,
                        signed,
                        mapped,
                    } => {
                        if !mapped {
                            continue;
                        }
                        chunk.record_live_param(
                            part,
                            &param_index.to_string(),
                            raw_value,
                            Some((slot, normalized)),
                        );
                        let encoding = if signed {
                            BinaryEncoding::I16Le
                        } else {
                            BinaryEncoding::U16Le
                        };
                        let frame = BinaryFrame {
                            frame_type: BinaryFrameType::ParamSet,
                            inst_slot,
                            part,
                            param_index,
                            raw_value,
                            rev: 0,
                        };
                        if let Ok(bytes) = frame.encode(encoding)
                            && ws.send(Message::Binary(bytes.to_vec().into())).is_err()
                        {
                            write_failed = true;
                            break;
                        }
                    }
                    AudioToWsEvent::GestureBegin { slot, part } => {
                        if let Some(param_id) = resolve_slot_param_id(&chunk, slot)
                            && send_json(
                                &mut ws,
                                &mut seq,
                                WireMessage::GestureBegin {
                                    inst_id: active_inst_id.clone(),
                                    part,
                                    param_id,
                                },
                            )
                            .is_err()
                        {
                            write_failed = true;
                            break;
                        }
                    }
                    AudioToWsEvent::GestureEnd {
                        slot,
                        normalized,
                        part,
                        raw_value,
                    } => {
                        if let Some(param_id) = resolve_slot_param_id(&chunk, slot) {
                            let target = mappings.get(slot as usize);
                            if target.mapped {
                                chunk.record_live_param(
                                    part,
                                    &target.param_index.to_string(),
                                    raw_value,
                                    Some((slot, normalized)),
                                );
                            }
                            if send_json(
                                &mut ws,
                                &mut seq,
                                WireMessage::GestureEnd {
                                    inst_id: active_inst_id.clone(),
                                    part,
                                    param_id,
                                    final_value: serde_json::json!(raw_value),
                                },
                            )
                            .is_err()
                            {
                                write_failed = true;
                                break;
                            }
                        }
                    }
                    AudioToWsEvent::Transport {
                        playing,
                        bpm_bits,
                        has_bpm,
                    } => {
                        let bpm = if has_bpm {
                            Some(f64::from_bits(bpm_bits))
                        } else {
                            None
                        };
                        last_transport = (playing, bpm);
                        if send_json(
                            &mut ws,
                            &mut seq,
                            WireMessage::TransportState {
                                inst_id: active_inst_id.clone(),
                                playing,
                                bpm,
                                source: TransportSource::DawBridge,
                            },
                        )
                        .is_err()
                        {
                            write_failed = true;
                            break;
                        }
                    }
                    AudioToWsEvent::ChunkReloaded { .. } => {
                        let snap = chunk.snapshot();
                        let desired_url = resolve_ws_url(&config, &snap);
                        if desired_url != active_ws_url {
                            reconnect_for_new_url = true;
                            break;
                        }
                        let wanted_profile = snap
                            .profile_id
                            .as_deref()
                            .map(str::trim)
                            .filter(|s| !s.is_empty());
                        if let Some(matched) = select_welcome_instrument(
                            &known_instruments,
                            &snap.inst_id,
                            wanted_profile,
                            snap.parts.is_empty()
                                && crate::state::is_default_xl7_automation_map(&snap.automation_map),
                        ) {
                            active_inst_id = matched.inst_id.clone();
                            active_profile_id = matched.profile_id.clone();
                            active_inst_slot = matched.inst_slot;
                            chunk.update(|c| {
                                c.inst_id = matched.inst_id.clone();
                                c.profile_id = Some(matched.profile_id.clone());
                            });
                            mappings.set_inst_slot_all(matched.inst_slot);
                            hydrate_macros_for_instrument(
                                &config,
                                &active_host,
                                active_port,
                                pinned_addr,
                                &session_token,
                                matched,
                                &chunk,
                                &mappings,
                                &mut schema_cache,
                                &shutdown,
                            );
                        } else {
                            active_inst_id = snap.inst_id;
                            if let Some(pid) = wanted_profile {
                                active_profile_id = pid.to_string();
                            }
                        }
                        if send_handshake_sequence(
                            &mut ws,
                            &mut seq,
                            &chunk,
                            &active_inst_id,
                            last_transport,
                        )
                        .is_err()
                        {
                            write_failed = true;
                            break;
                        }
                        handshake_sent = true;
                    }
                }
            }
            if write_failed || reconnect_for_new_url {
                break;
            }

            // 2. Poll inbound WS messages (times out quickly via socket read timeout).
            match ws.read() {
                Ok(Message::Text(text)) => {
                    if let Ok(env) = serde_json::from_str::<WireEnvelope>(&text) {
                        match env.message {
                            WireMessage::Welcome { instruments, .. } => {
                                known_instruments = instruments.clone();
                                let snap = chunk.snapshot();
                                let saved_profile = snap
                                    .profile_id
                                    .as_deref()
                                    .map(str::trim)
                                    .filter(|s| !s.is_empty());
                                let is_fresh_default = saved_profile.is_none()
                                    && active_inst_id == "xl7"
                                    && snap.parts.is_empty()
                                    && crate::state::is_default_xl7_automation_map(
                                        &snap.automation_map,
                                    );
                                if let Some(inst) = select_welcome_instrument(
                                    &instruments,
                                    &active_inst_id,
                                    saved_profile,
                                    is_fresh_default,
                                ) {
                                    active_inst_id = inst.inst_id.clone();
                                    active_profile_id = inst.profile_id.clone();
                                    active_inst_slot = inst.inst_slot;
                                    chunk.update(|c| {
                                        c.inst_id = inst.inst_id.clone();
                                        c.profile_id = Some(inst.profile_id.clone());
                                    });
                                    mappings.set_inst_slot_all(inst.inst_slot);
                                    hydrate_macros_for_instrument(
                                        &config,
                                        &active_host,
                                        active_port,
                                        pinned_addr,
                                        &session_token,
                                        inst,
                                        &chunk,
                                        &mappings,
                                        &mut schema_cache,
                                        &shutdown,
                                    );
                                }
                                if !handshake_sent {
                                    if send_handshake_sequence(
                                        &mut ws,
                                        &mut seq,
                                        &chunk,
                                        &active_inst_id,
                                        last_transport,
                                    )
                                    .is_err()
                                    {
                                        break;
                                    }
                                    handshake_sent = true;
                                }
                            }
                            WireMessage::StateSnapshot {
                                inst_slot,
                                values,
                                ..
                            } => {
                                chunk.update(|c| {
                                    for (part_str, params) in values {
                                        let Ok(part) = part_str.parse::<u8>() else {
                                            continue;
                                        };
                                        let ps = if let Some(existing) =
                                            c.parts.iter_mut().find(|p| p.part == part)
                                        {
                                            existing
                                        } else if c.parts.len() < MAX_CHUNK_PARTS {
                                            c.parts.push(RecallPartState {
                                                part,
                                                bank_cc0: None,
                                                bank_cc32: None,
                                                program: None,
                                                values: BTreeMap::new(),
                                                deep_blob_sha256: None,
                                            });
                                            c.parts.last_mut().expect("just pushed RecallPartState")
                                        } else {
                                            continue;
                                        };
                                        for (param_key, val) in params {
                                            if ps.values.contains_key(&param_key)
                                                || ps.values.len() < MAX_CHUNK_PART_VALUES
                                            {
                                                ps.values.insert(param_key.clone(), val.clone());
                                            }
                                            if let (Ok(param_index), Some(raw_i64)) =
                                                (param_key.parse::<u16>(), val.as_i64())
                                                && let Ok(raw) = i32::try_from(raw_i64)
                                                && let Some((slot, target)) = mappings
                                                    .find_slot_by_target(
                                                        inst_slot,
                                                        part,
                                                        param_index,
                                                    )
                                            {
                                                let normalized = sanitize_unit_f32(
                                                    raw_to_normalized(
                                                        raw,
                                                        target.min,
                                                        target.max,
                                                    ),
                                                );
                                                mappings.set_remote_norm(slot, normalized);
                                                c.slot_values.insert(slot as u16, normalized);
                                                let _ = ws_tx.push(
                                                    WsToAudioEvent::RemoteParamValue {
                                                        slot: slot as u16,
                                                        normalized,
                                                        inst_slot,
                                                        part,
                                                        param_index,
                                                        raw_value: raw,
                                                    },
                                                );
                                            }
                                        }
                                    }
                                });
                            }
                            WireMessage::AutomationMapUpdate { mut slots, .. } => {
                                slots.retain(|s| (s.slot as usize) < SLOT_COUNT);
                                if slots.len() > SLOT_COUNT {
                                    slots.truncate(SLOT_COUNT);
                                }
                                if !active_profile_id.is_empty()
                                    && !schema_cache.contains_key(&active_profile_id)
                                    && !active_inst_id.is_empty()
                                    && let Some(fetched) = fetch_compiled_schema_at_addr(
                                        &active_host,
                                        active_port,
                                        pinned_addr,
                                        &active_inst_id,
                                        &session_token,
                                        &shutdown,
                                    )
                                {
                                    schema_cache.insert(active_profile_id.clone(), fetched);
                                }
                                if let Some(schema) = schema_cache.get(&active_profile_id) {
                                    sync_mappings_from_slots(
                                        &slots,
                                        schema,
                                        active_inst_slot,
                                        &mappings,
                                    );
                                } else if active_profile_id.is_empty()
                                    || active_profile_id == "emu.xl7_command_station"
                                    || active_profile_id == "emu.proteus_2000"
                                {
                                    sync_fixed_xl7_fallback(&slots, active_inst_slot, &mappings);
                                }
                                chunk.set_automation_map(slots);
                            }
                            WireMessage::GestureBegin { part, param_id, .. } => {
                                if let Some((slot, _)) =
                                    find_slot_by_param_id(&chunk, &mappings, part, &param_id)
                                {
                                    let _ = ws_tx.push(WsToAudioEvent::GestureBegin { slot });
                                }
                            }
                            WireMessage::GestureEnd {
                                part,
                                param_id,
                                final_value,
                                ..
                            } => {
                                if let Some((slot, target)) =
                                    find_slot_by_param_id(&chunk, &mappings, part, &param_id)
                                    && let Some(raw_i64) = final_value.as_i64()
                                    && let Ok(raw) = i32::try_from(raw_i64)
                                {
                                    let normalized =
                                        raw_to_normalized(raw, target.min, target.max);
                                    let _ = ws_tx.push(WsToAudioEvent::GestureEnd {
                                        slot,
                                        normalized,
                                    });
                                }
                            }
                            WireMessage::PartClaimAck { .. }
                            | WireMessage::RecallProgress { .. }
                            | WireMessage::RecallResult { .. }
                            | WireMessage::Error { .. } => {}
                            _ => {}
                        }
                    }
                }
                Ok(Message::Binary(data)) => {
                    if let Ok((ftype, inst_slot, part, param_index, _rev)) =
                        BinaryFrame::peek_header(&data)
                        && matches!(
                            ftype,
                            BinaryFrameType::ParamDelta
                                | BinaryFrameType::HwKnobGhost
                                | BinaryFrameType::ParamUnconfirmed
                        )
                        && let Some((slot, target)) =
                            mappings.find_slot_by_target(inst_slot, part, param_index)
                    {
                        let enc = if target.signed {
                            BinaryEncoding::I16Le
                        } else {
                            BinaryEncoding::U16Le
                        };
                        if let Ok(frame) = BinaryFrame::decode(&data, enc) {
                            let normalized =
                                raw_to_normalized(frame.raw_value, target.min, target.max);
                            mappings.set_remote_norm(slot, normalized);
                            if ftype == BinaryFrameType::ParamDelta {
                                chunk.record_live_param(
                                    part,
                                    &param_index.to_string(),
                                    frame.raw_value,
                                    Some((slot as u16, normalized)),
                                );
                            }
                            let _ = ws_tx.push(WsToAudioEvent::RemoteParamValue {
                                slot: slot as u16,
                                normalized,
                                inst_slot,
                                part,
                                param_index,
                                raw_value: frame.raw_value,
                            });
                        }
                    }
                }
                Ok(Message::Ping(payload)) => {
                    if ws.send(Message::Pong(payload)).is_err() {
                        break;
                    }
                }
                Ok(Message::Close(_)) => break,
                Ok(_) => {}
                Err(err) if is_timeout_err(&err) => {}
                Err(_) => break,
            }
        }

        let _ = ws.close(None);
        *active_stream.lock().unwrap_or_else(|e| e.into_inner()) = None;
        mappings.set_connected(false);
        let _ = ws_tx.push(WsToAudioEvent::ConnectionState { connected: false });

        if !shutdown.load(Ordering::Acquire) {
            sleep_interruptible(backoff, &shutdown);
            backoff = (backoff * 2).min(config.reconnect_max);
        }
    }
}
