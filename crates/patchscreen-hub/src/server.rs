//! `axum` HTTP + WebSocket `:48100` broker, static UI hosting, and REST endpoints (`docs/SPEC.md` §3).

use std::collections::{BTreeMap, BTreeSet, VecDeque};
use std::io;
use std::net::SocketAddr;
use std::path::{Component, Path, PathBuf};
use std::pin::Pin;
use std::sync::atomic::{AtomicBool, Ordering};
use std::sync::{Arc, Mutex};
use std::task::{Context, Poll};
use std::time::Duration;

use axum::Router;
use axum::body::{Body, Bytes};
use axum::extract::ws::{CloseFrame, Message, WebSocket, WebSocketUpgrade};
use axum::extract::{DefaultBodyLimit, Path as AxumPath, Query, Request, State};
use axum::http::{HeaderMap, HeaderName, HeaderValue, StatusCode, header};
use axum::middleware::{self, Next};
use axum::response::{IntoResponse, Json, Redirect, Response};
use axum::routing::{delete, get, post, put};
use futures_util::{SinkExt, StreamExt};
use serde::{Deserialize, Serialize};
use sha2::{Digest, Sha256};
use patchscreen_core::controller::{
    ControllerMapSpec, ControllerSpec, validate_controller_and_map,
};
use patchscreen_core::overlay::HardwareOverlay;
use patchscreen_core::panel::{PanelSpec, validate_panel};
use patchscreen_core::profile::{
    AddressingStrategy, BinaryEncoding, CodecKind, CompiledSchema, Profile, ProfileReadiness,
    ValueType,
};
use patchscreen_core::storage::{
    PostWriteAction, StorageBank, StorageMedium, StorageTier, TransferKind, VerificationTier,
};
use patchscreen_core::wire::{
    ActivePresetInfo, BinaryFrame, BinaryFrameType, ClaimMode, ClientKind, DawOwnerInfo,
    ErrorCode, HwActivityKind, HwLinkDto, HwSlotDto, HwSyncState, InstrumentSummary,
    LiveWriteResult, PresetHit, RecallPartState, RecallStatus, RecallTier, SettingsDto,
    SubscribeParts, TransportSource, WIRE_VERSION, WireEnvelope, WireMessage,
};
use patchscreen_engine::controller_router::{
    ControllerDeviceConfig, ControllerGestureEvent, ControllerRouteOutcome, ControllerRouter,
    LedFeedbackPacket, TakeoverMode as RouterTakeoverMode,
};
use patchscreen_engine::vault::{VaultBankCaptureResult, VaultEngine, VaultEntryRecord, VaultStats};
use patchscreen_engine::{
    AbSlot, BackupBundle, CurrentSetupDump, DEFAULT_14BIT_COALESCE_MS, DinRouteResult, EngineDb,
    EngineError, HistoryEngine, HwSlotBackupRecord, HwSlotRecord, HwTransport, HwUpdateOutcome,
    HwWriteRequest, LibrarianEngine, ParamDiffEntry, PatchDiffSummary, PresetRecord, PriorityMux,
    Q2EditItem, RecallEngine, RecallRequest, RestoreBackupResult, SavedConfigRecord, ShadowState,
    SlotLeaseRecord, SoftThruMode, UpsertPatchInput, VirtualSynthSim, decode_cc_wire_value,
    encode_cc_wire_value, extract_container_slot, nrpn_addr_for_param, resolve_wire_channel,
    sha256_hex, splice_container_slot,
};
use tokio::io::{AsyncRead, AsyncWrite, ReadBuf};
use tokio::sync::{OwnedSemaphorePermit, Semaphore, mpsc};
use tower_http::services::ServeDir;

use crate::auth::{
    HostAllowlist, WS_AUTH_DEADLINE_SECS, WS_CLOSE_UNAUTHORIZED, constant_time_eq_token,
    extract_bearer_token, has_forbidden_token_query,
};
use crate::midi_io::{
    DEFAULT_LIVE_DIN_TIMEOUT_MS, LiveDinTransport, MidiBridge, MidiCablePort, MidiPortPool,
    MidiStreamParser, normalize_midi_port_name, now_epoch_ms,
};

pub const DEFAULT_PORT: u16 = 48100;
pub const HUB_VERSION: &str = env!("CARGO_PKG_VERSION");
pub const WS_CLIENT_QUEUE_CAP: usize = 512;
pub const WS_MAX_MESSAGE_BYTES: usize = 256 * 1024;
pub const WS_MAX_FRAME_BYTES: usize = 64 * 1024;
pub const DEFAULT_HTTP_BODY_LIMIT_BYTES: usize = 512 * 1024;
pub const IMPORT_HTTP_BODY_LIMIT_BYTES: usize = 32 * 1024 * 1024;
pub const MAX_PENDING_WS_HANDSHAKES: usize = 32;
pub const MAX_WS_CLIENTS: usize = 128;
pub const WS_PING_INTERVAL_SECS: u64 = 30;
pub const WS_PONG_TIMEOUT_SECS: u64 = 15;
pub const MAX_HTTP_CONNECTIONS: usize = 256;
pub const HTTP_HEADER_READ_TIMEOUT_SECS: u64 = 10;
pub const MAX_IMPORT_PATCHES: usize = 10_000;
pub const MAX_IMPORT_CONFIGS: usize = 2_000;
pub const MAX_IMPORT_VIEWS: usize = 500;
pub const MAX_IMPORT_SETTINGS: usize = 128;
pub const MAX_AUDITION_NOTES: usize = 32;
pub const MAX_CONTROLLER_MIDI_BYTES: usize = 4096;
pub const MAX_ADHOC_CONTROLLERS: usize = 64;
pub const MAX_VAULT_LIST_LIMIT: usize = 2000;
pub const MAX_PRESET_SEARCH_LIMIT: u32 = 500;
pub const MAX_DEFERRED_DIN_BATCHES: usize = 1024;
pub const MAX_WS_STRING_BYTES: usize = 256;

fn lock_unpoisoned<T>(m: &Mutex<T>) -> std::sync::MutexGuard<'_, T> {
    m.lock().unwrap_or_else(|e| e.into_inner())
}

fn parse_soft_thru_mode(raw: &str) -> SoftThruMode {
    match raw.trim().to_ascii_lowercase().as_str() {
        "on" => SoftThruMode::On,
        "off" => SoftThruMode::Off,
        _ => SoftThruMode::Auto,
    }
}

/// Public response for `GET /v1/hub`.
#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct HubInfoResponse {
    pub hub_id: String,
    pub wire_version: String,
    pub hub_version: String,
    pub features: Vec<String>,
}

/// Authenticated response for `GET /v1/midi/ports`.
#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct MidiPortsResponse {
    pub inputs: Vec<String>,
    pub outputs: Vec<String>,
    pub active_in: Option<String>,
    pub active_out: Option<String>,
    pub virtual_port: String,
    pub mock_mode: bool,
}

/// Authenticated response for `GET /v1/hub/pairing`.
#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct HubPairingResponse {
    pub hub_id: String,
    pub bind_host: String,
    pub port: u16,
    pub lan_enabled: bool,
    pub lan_hosts: Vec<String>,
    pub local_url: String,
    pub lan_urls: Vec<String>,
}

/// Authenticated response entry for `GET /v1/instruments`.
#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct InstrumentStatusDto {
    pub inst_id: String,
    pub inst_slot: u8,
    pub profile_id: String,
    pub schema_hash: String,
    pub display_name: String,
    pub online: bool,
    pub two_way: bool,
    pub confirmed: bool,
    pub active_presets: BTreeMap<String, ActivePresetInfo>,
    pub last_hw_activity_ms: Option<u64>,
    pub daw_owners: BTreeMap<String, DawOwnerInfo>,
    #[serde(default)]
    pub readiness: ProfileReadiness,
    #[serde(default)]
    pub parameter_count: usize,
}

/// Authenticated response entry for `GET /v1/uis`.
#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct UiPackageDto {
    pub ui_id: String,
    pub name: String,
    pub targets: Vec<String>,
    pub form_factors: Vec<String>,
    pub entry_url: String,
    pub bundle_hash: String,
}

#[derive(Debug, Clone)]
struct TaggedTxPacket {
    inst_id: String,
    port: MidiCablePort,
    bytes: Vec<u8>,
}

struct DinTxExclusiveGuard<'a> {
    _lock: tokio::sync::MutexGuard<'a, ()>,
    busy_flag: Arc<AtomicBool>,
}

impl Drop for DinTxExclusiveGuard<'_> {
    fn drop(&mut self) {
        self.busy_flag.store(false, Ordering::Release);
    }
}

/// Zero-I/O replay transport feeding pre-captured live DIN SysEx responses into
/// `LibrarianEngine` / `VaultEngine` during `< 1 ms` `HubInner` DB commit critical sections.
#[derive(Default)]
struct PreCapturedTransport {
    names: VecDeque<String>,
    dumps: VecDeque<Vec<Vec<u8>>>,
}

impl HwTransport for PreCapturedTransport {
    fn query_name(
        &mut self,
        _profile: &Profile,
        _device_id: u8,
        bank: &StorageBank,
        slot: u16,
    ) -> Result<String, EngineError> {
        self.names.pop_front().ok_or_else(|| {
            EngineError::TransferFailed(format!(
                "missing pre-captured name for bank '{}' slot {}",
                bank.id, slot
            ))
        })
    }

    fn request_dump(
        &mut self,
        _profile: &Profile,
        _device_id: u8,
        bank: &StorageBank,
        slot: u16,
    ) -> Result<Vec<Vec<u8>>, EngineError> {
        self.dumps.pop_front().ok_or_else(|| {
            EngineError::TransferFailed(format!(
                "missing pre-captured dump for bank '{}' slot {}",
                bank.id, slot
            ))
        })
    }

    fn write_dump(
        &mut self,
        _profile: &Profile,
        _device_id: u8,
        _bank: &StorageBank,
        _slot: u16,
        _frames: &[Vec<u8>],
    ) -> Result<Vec<u8>, EngineError> {
        Ok(Vec::new())
    }

    fn post_write(
        &mut self,
        _profile: &Profile,
        _device_id: u8,
        _bank: &StorageBank,
        _slot: u16,
        _action: PostWriteAction,
    ) -> Result<(), EngineError> {
        Ok(())
    }
}

/// Metadata tracking an in-flight cancelable `Q3` recall upload job group.
#[derive(Debug, Clone)]
pub struct ActiveRecallMeta {
    pub seq: Option<u64>,
    pub origin_client_id: String,
    pub origin_tx: mpsc::Sender<Message>,
    pub started_at: std::time::Instant,
    pub project_key: String,
    pub tier: RecallTier,
    pub q3_job_ids: Vec<u64>,
    /// Per-`q3_job_id` `(packets_sent, packets_total)` tracking.
    pub q3_job_packets: BTreeMap<u64, (usize, usize)>,
    pub q3_bytes_sent: u64,
    pub non_q3_bytes_planned: u64,
    pub dirty_progress: bool,
    pub pending_leases: Vec<SlotLeaseRecord>,
    pub requested_parts: Vec<RecallPartState>,
    pub parts_total: u32,
    pub flash_writes_count: u32,
    pub cache_hits: u32,
    pub skipped_parts: Vec<u8>,
    pub warnings: Vec<String>,
    pub pause_ms: u32,
}

/// Managed runtime state for one instrument.
pub struct ManagedInstrument {
    pub inst_id: String,
    pub inst_slot: u8,
    pub display_name: String,
    pub device_id: u8,
    pub online: bool,
    pub last_hw_activity_ms: Option<u64>,
    pub base_profile: Profile,
    pub profile: Profile,
    pub compiled_schema: CompiledSchema,
    pub shadow: ShadowState,
    pub mux: PriorityMux,
    pub sim: VirtualSynthSim,
    pub history: HistoryEngine,
    pub controller_router: ControllerRouter,
    pub registered_controller_ids: Vec<String>,
    pub active_controller_maps: BTreeMap<String, String>,
    pub active_recall_seq: Option<u64>,
    pub active_recall_jobs: BTreeMap<u64, ActiveRecallMeta>,
    pub next_synthetic_recall_key: u64,
    pub mixer_volumes: BTreeMap<u8, u8>,
    pub last_mux_status: Option<u8>,
}

struct ConnectedClient {
    kind: ClientKind,
    tx: mpsc::Sender<Message>,
    subscribed_parts: BTreeMap<String, SubscribeParts>,
    follow_hw_touch: bool,
}

#[derive(Debug, Clone, Default)]
struct DinNrpnChannelState {
    nrpn_msb: Option<u8>,
    nrpn_lsb: Option<u8>,
    rpn_active: bool,
    last_data_msb: Option<u8>,
    /// Pending 14-bit NRPN MSB waiting up to `10 ms` for a matching `CC 38` LSB:
    /// `(inst_id, part, param_index, nrpn_addr, data_msb, ts_ms)`.
    pending_14bit: Vec<(String, u8, u16, u16, u8, u64)>,
}

pub struct HubInner {
    pub hub_id: String,
    pub bind_host: String,
    pub ui_bundle_hash: String,
    pub db: EngineDb,
    pub instruments: BTreeMap<String, ManagedInstrument>,
    slot_to_inst: BTreeMap<u8, String>,
    clients: BTreeMap<String, ConnectedClient>,
    next_client_num: u64,
    pub loaded_controllers: Vec<ControllerSpec>,
    controller_parsers: BTreeMap<String, MidiStreamParser>,
    din_nrpn_state: [DinNrpnChannelState; 16],
}

#[derive(Debug, Clone, Default)]
struct DinRxScope {
    source_port_norm: Option<String>,
    target_inst_id: Option<String>,
}

type DeferredDinBatch = (Vec<(Vec<u8>, DinRouteResult)>, u64, DinRxScope);

/// Shared application state cloned cheaply across Axum handlers and WS tasks.
#[derive(Clone)]
pub struct HubState {
    pub inner: Arc<Mutex<HubInner>>,
    pub token: String,
    pub allowlist: Arc<HostAllowlist>,
    pub ui_dir: PathBuf,
    pub midi: MidiBridge,
    pub port_pool: MidiPortPool,
    pub live_din_timeout_ms: u64,
    deferred_din_rx: Arc<Mutex<VecDeque<DeferredDinBatch>>>,
    din_tx_gate: Arc<tokio::sync::Mutex<()>>,
    din_tx_busy: Arc<AtomicBool>,
    ws_handshake_sem: Arc<Semaphore>,
}

impl HubState {
    pub fn new(
        hub_id: impl Into<String>,
        token: String,
        allowlist: HostAllowlist,
        ui_dir: PathBuf,
        db: EngineDb,
        midi: MidiBridge,
        profiles: Vec<(String, String, u8, Profile)>,
    ) -> Self {
        let ui_bundle_hash = compute_ui_bundle_hash(&ui_dir);
        let port_pool = MidiPortPool::new(midi.clone());
        let (loaded_controllers, loaded_maps) = load_controllers_and_maps(&ui_dir);
        for ctrl in &loaded_controllers {
            let first_pat = ctrl.usb_port_match.patterns.first().map(String::as_str);
            port_pool.register_controller_port(&ctrl.id, first_pat, first_pat);
        }

        let persisted_views = db.list_ui_views().unwrap_or_default();
        let mut instruments = BTreeMap::new();
        let mut slot_to_inst = BTreeMap::new();

        for (slot_idx, (inst_id, init_display_name, init_device_id, base_profile)) in
            profiles.into_iter().enumerate()
        {
            let inst_slot = slot_idx as u8;
            let persisted_overlays = load_enabled_overlays_from_db(&db, &inst_id);
            let mut effective_profile = base_profile.clone();
            let mut overlay_overrode_delay = false;
            if !persisted_overlays.is_empty() {
                let all_ov = load_matching_hardware_overlays(&ui_dir, &base_profile);
                let mut selected = Vec::new();
                for oid in &persisted_overlays {
                    if let Some(ov) = all_ov.iter().find(|o| &o.id == oid) {
                        if ov.packet_delay_ms.is_some() {
                            overlay_overrode_delay = true;
                        }
                        selected.push(ov.clone());
                    }
                }
                if !selected.is_empty() {
                    let _ = effective_profile.apply_overlays(&selected);
                }
            }

            let saved_settings = db
                .get_settings(
                    &inst_id,
                    &effective_profile.meta.id,
                    &init_display_name,
                    init_device_id,
                    effective_profile.capabilities.packet_delay_ms.default,
                )
                .ok();
            let display_name = saved_settings
                .as_ref()
                .map(|s| s.display_name.clone())
                .unwrap_or(init_display_name);
            let device_id = saved_settings
                .as_ref()
                .map(|s| s.sysex_device_id)
                .unwrap_or(init_device_id);

            if let Some(ref s) = saved_settings {
                port_pool.configure_instrument_ports(
                    &inst_id,
                    s.midi_in_port.as_deref(),
                    s.midi_out_port.as_deref(),
                    s.midi_out_port_b.as_deref(),
                );
                if inst_slot == 0 {
                    midi.set_soft_thru_mode(parse_soft_thru_mode(&s.soft_thru));
                }
            } else {
                port_pool.configure_instrument_ports(&inst_id, None, None, None);
            }

            let compiled_schema = effective_profile.to_compiled_schema();
            let shadow = ShadowState::new(effective_profile.capabilities.two_way);
            let mut mux = PriorityMux::new(effective_profile.capabilities.supports_running_status);
            let init_delay = if overlay_overrode_delay {
                effective_profile.capabilities.packet_delay_ms.default
            } else {
                saved_settings
                    .as_ref()
                    .map(|s| s.packet_delay_ms)
                    .unwrap_or(effective_profile.capabilities.packet_delay_ms.default)
            };
            mux.set_q2_packet_delay_ms(init_delay);
            let sim = VirtualSynthSim::from_profile(&effective_profile);
            let (mut controller_router, mut registered_controller_ids, mut active_controller_maps) =
                build_controller_router_for_profile(
                    &effective_profile,
                    &loaded_controllers,
                    &loaded_maps,
                );

            // Reload any persisted custom controller maps (`__meta.controller_map.<inst_id>.*`).
            let meta_prefix = format!("__meta.controller_map.{inst_id}.");
            for view in &persisted_views {
                if !view.view_id.starts_with(&meta_prefix) {
                    continue;
                }
                let yaml_opt = serde_json::from_str::<serde_json::Value>(&view.view_json)
                    .ok()
                    .and_then(|v| {
                        v.get("yaml")
                            .and_then(|s| s.as_str())
                            .map(str::to_string)
                    })
                    .or_else(|| Some(view.view_json.clone()));
                if let Some(yaml) = yaml_opt
                    && let Ok(map_spec) = ControllerMapSpec::load_from_str(&yaml, &view.view_id)
                    && map_spec.profile_id == effective_profile.meta.id
                    && let Some(ctrl_spec) = loaded_controllers
                        .iter()
                        .find(|c| c.id == map_spec.controller_id)
                    && validate_controller_and_map(ctrl_spec, &map_spec, &effective_profile)
                        .is_ok()
                {
                    controller_router.register_controller_from_specs(ctrl_spec, Some(&map_spec));
                    if !registered_controller_ids
                        .iter()
                        .any(|cid| cid == &ctrl_spec.id)
                    {
                        registered_controller_ids.push(ctrl_spec.id.clone());
                    }
                    active_controller_maps
                        .insert(map_spec.controller_id.clone(), map_spec.id.clone());
                }
            }

            slot_to_inst.insert(inst_slot, inst_id.clone());
            instruments.insert(
                inst_id.clone(),
                ManagedInstrument {
                    inst_id,
                    inst_slot,
                    display_name,
                    device_id,
                    online: true,
                    last_hw_activity_ms: None,
                    base_profile,
                    profile: effective_profile,
                    compiled_schema,
                    shadow,
                    mux,
                    sim,
                    history: HistoryEngine::new(),
                    controller_router,
                    registered_controller_ids,
                    active_controller_maps,
                    active_recall_seq: None,
                    active_recall_jobs: BTreeMap::new(),
                    next_synthetic_recall_key: 1_000_000,
                    mixer_volumes: BTreeMap::new(),
                    last_mux_status: None,
                },
            );
        }

        let has_xl7 = instruments
            .values()
            .any(|i| i.profile.meta.id == "emu.xl7_command_station");
        if has_xl7
            && db
                .search_presets("emu.xl7_command_station", "", None, 1)
                .is_ok_and(|hits| hits.is_empty())
        {
            seed_xl7_starter_presets(&db);
        }

        Self {
            inner: Arc::new(Mutex::new(HubInner {
                hub_id: hub_id.into(),
                bind_host: "127.0.0.1".to_string(),
                ui_bundle_hash,
                db,
                instruments,
                slot_to_inst,
                clients: BTreeMap::new(),
                next_client_num: 1,
                loaded_controllers,
                controller_parsers: BTreeMap::new(),
                din_nrpn_state: std::array::from_fn(|_| DinNrpnChannelState::default()),
            })),
            token,
            allowlist: Arc::new(allowlist),
            ui_dir,
            midi,
            port_pool,
            live_din_timeout_ms: DEFAULT_LIVE_DIN_TIMEOUT_MS,
            deferred_din_rx: Arc::new(Mutex::new(VecDeque::new())),
            din_tx_gate: Arc::new(tokio::sync::Mutex::new(())),
            din_tx_busy: Arc::new(AtomicBool::new(false)),
            ws_handshake_sem: Arc::new(Semaphore::new(MAX_PENDING_WS_HANDSHAKES)),
        }
    }

    /// Returns a copy with an updated `HostAllowlist` (used after binding `:0`).
    pub fn with_allowlist(&self, allowlist: HostAllowlist) -> Self {
        Self {
            inner: self.inner.clone(),
            token: self.token.clone(),
            allowlist: Arc::new(allowlist),
            ui_dir: self.ui_dir.clone(),
            midi: self.midi.clone(),
            port_pool: self.port_pool.clone(),
            live_din_timeout_ms: self.live_din_timeout_ms,
            deferred_din_rx: self.deferred_din_rx.clone(),
            din_tx_gate: self.din_tx_gate.clone(),
            din_tx_busy: self.din_tx_busy.clone(),
            ws_handshake_sem: self.ws_handshake_sem.clone(),
        }
    }

    /// Overrides the per-frame timeout used by `LiveDinTransport` (useful for fast deterministic tests).
    pub fn with_live_din_timeout_ms(&self, timeout_ms: u64) -> Self {
        Self {
            inner: self.inner.clone(),
            token: self.token.clone(),
            allowlist: self.allowlist.clone(),
            ui_dir: self.ui_dir.clone(),
            midi: self.midi.clone(),
            port_pool: self.port_pool.clone(),
            live_din_timeout_ms: timeout_ms.max(10),
            deferred_din_rx: self.deferred_din_rx.clone(),
            din_tx_gate: self.din_tx_gate.clone(),
            din_tx_busy: self.din_tx_busy.clone(),
            ws_handshake_sem: self.ws_handshake_sem.clone(),
        }
    }

    async fn acquire_din_tx_exclusive(&self) -> DinTxExclusiveGuard<'_> {
        let lock = self.din_tx_gate.lock().await;
        self.din_tx_busy.store(true, Ordering::Release);
        DinTxExclusiveGuard {
            _lock: lock,
            busy_flag: Arc::clone(&self.din_tx_busy),
        }
    }

    fn send_tagged_packets(&self, packets: Vec<TaggedTxPacket>) {
        for pkt in packets {
            let _ = self
                .port_pool
                .send_instrument_port(&pkt.inst_id, pkt.port, &pkt.bytes);
        }
    }

    fn send_led_feedback_packets(&self, led_packets: &[LedFeedbackPacket]) {
        if led_packets.is_empty() {
            return;
        }
        let known_ids: BTreeSet<String> = self
            .port_pool
            .list_controller_ports()
            .into_iter()
            .map(|c| c.controller_id)
            .collect();
        for led in led_packets {
            if !known_ids.contains(&led.controller_id) {
                self.port_pool.register_controller_port(
                    &led.controller_id,
                    Some(&led.controller_id),
                    Some(&led.controller_id),
                );
            }
            self.port_pool
                .send_controller_feedback(&led.controller_id, &led.bytes);
        }
    }

    /// Injects a genuine hardware parameter change (used by live DIN RX and tests).
    pub fn inject_hw_param(
        &self,
        inst_id: &str,
        part: u8,
        param_index: u16,
        value: i32,
        now_ms: u64,
    ) {
        let led_packets = {
            let mut guard = lock_unpoisoned(&self.inner);
            let (outgoing_bin, outgoing_json) =
                apply_hw_param_locked(&mut guard, inst_id, part, param_index, value, now_ms);
            let leds = guard
                .instruments
                .get_mut(inst_id)
                .map(|inst| poll_all_controllers_led_feedback_locked(inst, now_ms))
                .unwrap_or_default();
            for (iid, raw) in outgoing_bin {
                broadcast_binary_locked(&guard, &iid, raw, None);
            }
            for text in outgoing_json {
                broadcast_hw_activity_locked(&guard, text);
            }
            leds
        };
        self.send_led_feedback_packets(&led_packets);
    }

    /// Processes a raw incoming physical DIN message through `MidiBridge`, `ShadowState`,
    /// and broadcasts resulting `0x02`/`0x03` / `hw_activity` events to WS clients.
    ///
    /// Never blocks when a single-in-flight `LiveDinTransport` operation or handler is active:
    /// `process_din_in_for_mux` delivers assembled SysEx frames immediately to `LiveDinTransport`'s
    /// tap channel, while any `ShadowState` updates are deferred if `self.inner` is busy.
    pub fn handle_raw_din_in(&self, raw_bytes: &[u8], now_ms: u64) {
        let primary_in_norm = self
            .midi
            .hardware_in_port()
            .as_deref()
            .map(normalize_midi_port_name)
            .filter(|s| !s.is_empty());
        self.handle_raw_din_in_scoped(
            raw_bytes,
            now_ms,
            DinRxScope {
                source_port_norm: primary_in_norm,
                target_inst_id: None,
            },
        );
    }

    /// Processes raw incoming DIN bytes scoped explicitly to a named hardware input port.
    pub fn handle_raw_din_in_for_port(
        &self,
        source_port: Option<&str>,
        raw_bytes: &[u8],
        now_ms: u64,
    ) {
        let source_port_norm = source_port
            .map(normalize_midi_port_name)
            .filter(|s| !s.is_empty());
        self.handle_raw_din_in_scoped(
            raw_bytes,
            now_ms,
            DinRxScope {
                source_port_norm,
                target_inst_id: None,
            },
        );
    }

    /// Processes raw incoming DIN bytes scoped explicitly to a single managed instrument.
    pub fn handle_raw_din_in_for_inst(&self, inst_id: &str, raw_bytes: &[u8], now_ms: u64) {
        self.handle_raw_din_in_scoped(
            raw_bytes,
            now_ms,
            DinRxScope {
                source_port_norm: None,
                target_inst_id: Some(inst_id.to_string()),
            },
        );
    }

    fn handle_raw_din_in_scoped(&self, raw_bytes: &[u8], now_ms: u64, scope: DinRxScope) {
        let routed = self.midi.process_din_in_for_mux(raw_bytes, now_ms);
        if routed.is_empty() {
            return;
        }
        match self.inner.try_lock() {
            Ok(mut guard) => {
                let mut leds = self.drain_deferred_din_locked(&mut guard);
                leds.extend(process_routed_din_locked(
                    &mut guard,
                    &self.port_pool,
                    routed,
                    now_ms,
                    &scope,
                ));
                drop(guard);
                self.send_led_feedback_packets(&leds);
                self.flush_mux_tx(now_ms);
            }
            Err(std::sync::TryLockError::WouldBlock) => {
                let mut q = lock_unpoisoned(&self.deferred_din_rx);
                if q.len() >= MAX_DEFERRED_DIN_BATCHES {
                    q.pop_front();
                }
                q.push_back((routed, now_ms, scope));
            }
            Err(std::sync::TryLockError::Poisoned(e)) => {
                let mut guard = e.into_inner();
                let mut leds = self.drain_deferred_din_locked(&mut guard);
                leds.extend(process_routed_din_locked(
                    &mut guard,
                    &self.port_pool,
                    routed,
                    now_ms,
                    &scope,
                ));
                drop(guard);
                self.send_led_feedback_packets(&leds);
                self.flush_mux_tx(now_ms);
            }
        }
    }

    fn drain_deferred_din_locked(&self, guard: &mut HubInner) -> Vec<LedFeedbackPacket> {
        let pending: Vec<DeferredDinBatch> =
            lock_unpoisoned(&self.deferred_din_rx).drain(..).collect();
        let mut leds = Vec::new();
        for (batch, ts, scope) in pending {
            leds.extend(process_routed_din_locked(
                guard,
                &self.port_pool,
                batch,
                ts,
                &scope,
            ));
        }
        leds
    }

    fn flush_deferred_din_rx(&self) {
        let has_pending = !lock_unpoisoned(&self.deferred_din_rx).is_empty();
        if !has_pending {
            return;
        }
        let leds = {
            let mut guard = lock_unpoisoned(&self.inner);
            self.drain_deferred_din_locked(&mut guard)
        };
        self.send_led_feedback_packets(&leds);
        self.flush_mux_tx(now_epoch_ms());
    }

    /// Processes a raw incoming DAW Virtual In byte chunk through `MidiBridge::parse_daw_in`,
    /// routing strictly to the single primary port-owning instrument (`inst_slot == 0`).
    pub fn handle_daw_virtual_in(&self, raw_bytes: &[u8], now_ms: u64) {
        self.handle_daw_virtual_in_for(None, raw_bytes, now_ms);
    }

    /// Processes a raw incoming DAW Virtual In byte chunk through `MidiBridge::parse_daw_in`,
    /// routing realtime (`0xF8..=0xFF`) to `Q0` and channel-voice/system-common to `Q1`
    /// (ignoring SysEx) strictly on `target_inst_id` (or the single primary instrument with
    /// `inst_slot == 0` when `None`), draining `PriorityMux` immediately outside the lock.
    pub fn handle_daw_virtual_in_for(
        &self,
        target_inst_id: Option<&str>,
        raw_bytes: &[u8],
        now_ms: u64,
    ) {
        let msgs = self.midi.parse_daw_in(raw_bytes, now_ms);
        if msgs.is_empty() {
            return;
        }
        let din_busy = self.din_tx_busy.load(Ordering::Acquire);
        let mut tx_packets = Vec::new();
        {
            let mut guard = lock_unpoisoned(&self.inner);
            let resolved_id = match target_inst_id {
                Some(id) => Some(id.to_string()),
                None => guard.slot_to_inst.get(&0).cloned().or_else(|| {
                    guard
                        .instruments
                        .values()
                        .find(|i| i.inst_slot == 0)
                        .map(|i| i.inst_id.clone())
                }),
            };
            if let Some(id) = resolved_id
                && let Some(inst) = guard.instruments.get_mut(&id)
            {
                for msg in &msgs {
                    if msg.is_empty() {
                        continue;
                    }
                    let status = msg[0];
                    if status >= 0xF8 && msg.len() == 1 {
                        inst.mux.enqueue_q0(status, now_ms);
                    } else if (0x80..=0xEF).contains(&status) || (0xF1..=0xF6).contains(&status) {
                        inst.mux.enqueue_q1(msg.clone(), now_ms);
                    }
                    // Ignore SysEx (0xF0, including broadcast 0x7F): never pass raw unvalidated SysEx.
                }
                drain_mux_tagged_locked(inst, din_busy, now_ms, &mut tx_packets);
            }
        }
        self.send_tagged_packets(tx_packets);
    }

    /// Drains ready TX packets from every instrument's `PriorityMux` through `MidiPortPool`,
    /// advances in-flight `Q3` recall progress / deferred `slot_leases` completion, and ticks
    /// every `ControllerRouter` (`flush_pending_14bit`, `expire_leases`, `poll_led_feedback`).
    pub fn flush_mux_tx(&self, now_ms: u64) {
        let din_busy = self.din_tx_busy.load(Ordering::Acquire);
        let mut packets = Vec::new();
        let mut led_packets = Vec::new();
        let mut direct_ws_msgs: Vec<(mpsc::Sender<Message>, Message)> = Vec::new();

        {
            let mut guard = lock_unpoisoned(&self.inner);
            let mut bin_broadcasts: Vec<(String, Vec<u8>)> = Vec::new();
            let mut json_broadcasts: Vec<(String, String, Option<String>)> = Vec::new();
            let mut hw_broadcasts: Vec<String> = Vec::new();

            // Flush any pending 14-bit DIN NRPN MSB-only edits after `DEFAULT_14BIT_COALESCE_MS`.
            let mut matured_nrpns: Vec<(String, u8, u16, u8)> = Vec::new();
            for ch_state in &mut guard.din_nrpn_state {
                ch_state.pending_14bit.retain(|(iid, part, pidx, _addr, msb, ts)| {
                    if now_ms.saturating_sub(*ts) >= DEFAULT_14BIT_COALESCE_MS {
                        matured_nrpns.push((iid.clone(), *part, *pidx, *msb));
                        false
                    } else {
                        true
                    }
                });
            }
            for (iid, part, pidx, msb) in matured_nrpns {
                let val_opt = guard
                    .instruments
                    .get(&iid)
                    .and_then(|inst| {
                        inst.profile
                            .param_by_index(pidx)
                            .map(|p| decode_nrpn_msb_only(&inst.profile, p, msb))
                    });
                if let Some(val) = val_opt {
                    let (mut b, mut h) = apply_hw_param_locked(&mut guard, &iid, part, pidx, val, now_ms);
                    bin_broadcasts.append(&mut b);
                    hw_broadcasts.append(&mut h);
                    if let Some(inst) = guard.instruments.get_mut(&iid) {
                        led_packets.extend(poll_all_controllers_led_feedback_locked(inst, now_ms));
                    }
                }
            }

            {
                let HubInner {
                    instruments, db, ..
                } = &mut *guard;

                for inst in instruments.values_mut() {
                    let inst_id = inst.inst_id.clone();
                    let inst_slot = inst.inst_slot;

                    // 1. Periodic ControllerRouter maintenance (14-bit MSB flush, 250ms lease expiry, LED ring flush).
                    let (tick_outcomes, tick_leds) = inst.controller_router.tick_all(
                        &inst.profile,
                        &mut inst.shadow,
                        inst.device_id,
                        now_ms,
                    );
                    led_packets.extend(tick_leds);
                    for (_cid, outcome) in tick_outcomes {
                        apply_controller_outcome_locked(
                            inst,
                            &inst_id,
                            inst_slot,
                            outcome,
                            now_ms,
                            &mut bin_broadcasts,
                            &mut json_broadcasts,
                        );
                    }

                    // 2. Drain ready Q0..Q3 packets if the DIN wire is not owned by LiveDinTransport.
                    drain_mux_tagged_locked(inst, din_busy, now_ms, &mut packets);

                    // 3. Emit incremental `RecallProgress` or finalize completed `Q3` recalls.
                    advance_active_recalls_locked(
                        inst,
                        db,
                        &mut direct_ws_msgs,
                        &mut json_broadcasts,
                    );
                }
            }

            for (iid, raw) in bin_broadcasts {
                broadcast_binary_locked(&guard, &iid, raw, None);
            }
            for (iid, txt, excl) in json_broadcasts {
                broadcast_json_locked(&guard, &iid, txt, excl.as_deref());
            }
            for txt in hw_broadcasts {
                broadcast_hw_activity_locked(&guard, txt);
            }
        }

        self.send_tagged_packets(packets);
        self.send_led_feedback_packets(&led_packets);
        for (tx, msg) in direct_ws_msgs {
            let _ = tx.try_send(msg);
        }
    }

    /// Routes raw MIDI controller bytes through a persistent per-controller `MidiStreamParser` ->
    /// `ControllerRouter` -> `ShadowState` + `HistoryEngine` + `Q2` MUX + `poll_led_feedback`,
    /// broadcasting `0x02`/`0x03` binary frames, `controller_activity` JSON, and `GestureBegin`/`GestureEnd`.
    pub fn handle_controller_midi(
        &self,
        controller_id: &str,
        inst_id_opt: Option<&str>,
        raw_bytes: &[u8],
        now_ms: u64,
    ) -> Result<ControllerEventResponse, (StatusCode, ErrorCode, String)> {
        if raw_bytes.len() > MAX_CONTROLLER_MIDI_BYTES {
            return Err((
                StatusCode::BAD_REQUEST,
                ErrorCode::ValueOutOfRange,
                format!(
                    "controller MIDI payload exceeds limit ({} > {MAX_CONTROLLER_MIDI_BYTES} bytes)",
                    raw_bytes.len()
                ),
            ));
        }
        let din_busy = self.din_tx_busy.load(Ordering::Acquire);
        let mut synth_tx_packets = Vec::new();
        let led_packets: Vec<LedFeedbackPacket>;
        let mut q2_edit_count = 0usize;
        let mut ghost_count = 0usize;
        let mut last_activity_json: Option<serde_json::Value> = None;

        let target_inst_id = {
            let mut guard = lock_unpoisoned(&self.inner);
            let is_loaded_ctrl = guard
                .loaded_controllers
                .iter()
                .any(|c| c.id == controller_id);
            let is_existing_parser = guard.controller_parsers.contains_key(controller_id);
            if !is_loaded_ctrl && !is_existing_parser {
                let loaded_ids: BTreeSet<&str> = guard
                    .loaded_controllers
                    .iter()
                    .map(|c| c.id.as_str())
                    .collect();
                let adhoc_count = guard
                    .controller_parsers
                    .keys()
                    .filter(|id| !loaded_ids.contains(id.as_str()))
                    .count();
                if adhoc_count >= MAX_ADHOC_CONTROLLERS {
                    return Err((
                        StatusCode::TOO_MANY_REQUESTS,
                        ErrorCode::QueueSaturated,
                        format!("ad-hoc controller limit reached ({MAX_ADHOC_CONTROLLERS})"),
                    ));
                }
            }

            let messages = if raw_bytes.is_empty() {
                Vec::new()
            } else {
                guard
                    .controller_parsers
                    .entry(controller_id.to_string())
                    .or_default()
                    .feed(raw_bytes)
            };

            let resolved_inst_id = match inst_id_opt {
                Some(explicit) => explicit.to_string(),
                None => resolve_controller_target_inst_locked(&guard, controller_id).ok_or_else(
                    || {
                        (
                            StatusCode::NOT_FOUND,
                            ErrorCode::UnknownInstrument,
                            "no instruments loaded in Hub".to_string(),
                        )
                    },
                )?,
            };
            let mut outgoing_bin: Vec<Vec<u8>> = Vec::new();
            let mut outgoing_activity: Vec<String> = Vec::new();
            let mut outgoing_gestures: Vec<String> = Vec::new();
            let active_page_after = {
                let Some(inst) = guard.instruments.get_mut(&resolved_inst_id) else {
                    return Err((
                        StatusCode::NOT_FOUND,
                        ErrorCode::UnknownInstrument,
                        format!("unknown instrument '{resolved_inst_id}'"),
                    ));
                };

                // Ensure ad-hoc / unknown controllers still emit `controller_activity` for physical Learn.
                if !inst
                    .registered_controller_ids
                    .iter()
                    .any(|c| c == controller_id)
                {
                    inst.controller_router
                        .register_controller(ControllerDeviceConfig {
                            controller_id: controller_id.to_string(),
                            name: controller_id.to_string(),
                            default_takeover: RouterTakeoverMode::Pickup,
                            gesture_lease_ms: 250,
                            feedback_suppress_ms: 150,
                            controls: Vec::new(),
                            bank_buttons: Vec::new(),
                            pages: Vec::new(),
                        });
                    inst.registered_controller_ids
                        .push(controller_id.to_string());
                }

                let inst_slot = inst.inst_slot;
                for msg in &messages {
                    let active_part_pre = inst.controller_router.active_part(controller_id);
                    let pre_active_vals =
                        HistoryEngine::extract_part_values(&inst.shadow, active_part_pre);
                    let pre_global_vals = HistoryEngine::extract_part_values(&inst.shadow, 0);

                    let outcome = inst.controller_router.route_midi_message(
                        controller_id,
                        msg,
                        &inst.profile,
                        &mut inst.shadow,
                        inst.device_id,
                        now_ms,
                    );

                    for ge in &outcome.gestures {
                        match ge {
                            ControllerGestureEvent::Begin {
                                part, param_id, ..
                            } => {
                                let pre = if *part == active_part_pre {
                                    pre_active_vals.clone()
                                } else if *part == 0 {
                                    pre_global_vals.clone()
                                } else {
                                    HistoryEngine::extract_part_values(&inst.shadow, *part)
                                };
                                inst.history
                                    .begin_gesture_coalesce(&resolved_inst_id, *part, &pre);
                                let env = WireEnvelope::new(
                                    None,
                                    WireMessage::GestureBegin {
                                        inst_id: resolved_inst_id.clone(),
                                        part: *part,
                                        param_id: param_id.clone(),
                                    },
                                );
                                if let Ok(txt) = serde_json::to_string(&env) {
                                    outgoing_gestures.push(txt);
                                }
                            }
                            ControllerGestureEvent::End {
                                part,
                                param_id,
                                final_value,
                                ..
                            } => {
                                let post = HistoryEngine::extract_part_values(&inst.shadow, *part);
                                inst.history
                                    .commit_gesture_coalesce(&resolved_inst_id, *part, &post);
                                let env = WireEnvelope::new(
                                    None,
                                    WireMessage::GestureEnd {
                                        inst_id: resolved_inst_id.clone(),
                                        part: *part,
                                        param_id: param_id.clone(),
                                        final_value: serde_json::json!(final_value),
                                    },
                                );
                                if let Ok(txt) = serde_json::to_string(&env) {
                                    outgoing_gestures.push(txt);
                                }
                            }
                        }
                    }

                    for (g_part, g_param_idx, g_val) in outcome.ghost_updates {
                        ghost_count += 1;
                        if let Some(pdef) = inst.profile.param_by_index(g_param_idx)
                            && let Ok(frame) = (BinaryFrame {
                                frame_type: BinaryFrameType::HwKnobGhost,
                                inst_slot,
                                part: g_part,
                                param_index: g_param_idx,
                                raw_value: g_val,
                                rev: inst.shadow.rev,
                            })
                            .encode(pdef.binary_encoding())
                        {
                            outgoing_bin.push(frame.to_vec());
                        }
                    }
                    for edit in outcome.q2_edits {
                        q2_edit_count += 1;
                        let part = edit.part;
                        let param_index = edit.param_index;
                        let raw_val = edit.value;
                        let _ = inst.mux.enqueue_q2(edit, now_ms);
                        if let Some(pdef) = inst.profile.param_by_index(param_index)
                            && let Ok(frame) = (BinaryFrame {
                                frame_type: if inst.profile.capabilities.two_way {
                                    BinaryFrameType::ParamDelta
                                } else {
                                    BinaryFrameType::ParamUnconfirmed
                                },
                                inst_slot,
                                part,
                                param_index,
                                raw_value: raw_val,
                                rev: inst.shadow.rev,
                            })
                            .encode(pdef.binary_encoding())
                        {
                            outgoing_bin.push(frame.to_vec());
                        }
                    }
                    if let Some(act) = outcome.activity {
                        let active_page = inst
                            .controller_router
                            .active_page_id(controller_id)
                            .map(str::to_string);
                        let payload = serde_json::json!({
                            "v": WIRE_VERSION,
                            "type": "controller_activity",
                            "inst_id": resolved_inst_id,
                            "controller_id": act.controller_id,
                            "control_id": act.control_id,
                            "channel": act.channel,
                            "cc": act.cc,
                            "nrpn": act.nrpn,
                            "raw_value": act.raw_value,
                            "encoding": act.encoding_hint,
                            "page_id": active_page,
                            "ts_ms": act.ts_ms,
                        });
                        if let Ok(txt) = serde_json::to_string(&payload) {
                            outgoing_activity.push(txt);
                        }
                        last_activity_json = Some(payload);
                    }
                }

                drain_mux_tagged_locked(inst, din_busy, now_ms, &mut synth_tx_packets);
                led_packets = inst.controller_router.poll_led_feedback(
                    controller_id,
                    &inst.profile,
                    &inst.shadow,
                    now_ms,
                );
                inst.controller_router
                    .active_page_id(controller_id)
                    .map(str::to_string)
            };

            for bin in outgoing_bin {
                broadcast_binary_locked(&guard, &resolved_inst_id, bin, None);
            }
            for txt in outgoing_activity {
                broadcast_controller_activity_locked(&guard, &resolved_inst_id, txt);
            }
            for gtxt in outgoing_gestures {
                broadcast_json_locked(&guard, &resolved_inst_id, gtxt, None);
            }
            (resolved_inst_id, active_page_after)
        };

        self.send_tagged_packets(synth_tx_packets);
        self.send_led_feedback_packets(&led_packets);

        Ok(ControllerEventResponse {
            ok: true,
            inst_id: target_inst_id.0,
            controller_id: controller_id.to_string(),
            active_page: target_inst_id.1,
            q2_edits: q2_edit_count,
            ghost_updates: ghost_count,
            led_feedback_packets: led_packets.len(),
            activity: last_activity_json,
        })
    }
}

fn resolve_controller_target_inst_locked(guard: &HubInner, controller_id: &str) -> Option<String> {
    let screen_subscribed: BTreeSet<String> = guard
        .clients
        .values()
        .filter(|c| c.kind == ClientKind::Screen)
        .flat_map(|c| c.subscribed_parts.keys().cloned())
        .collect();

    // 1. Instrument with an active map for `controller_id` AND an active Screen subscriber.
    if let Some(inst) = guard.instruments.values().find(|i| {
        i.active_controller_maps.contains_key(controller_id)
            && screen_subscribed.contains(&i.inst_id)
    }) {
        return Some(inst.inst_id.clone());
    }
    // 2. Instrument with an active map for `controller_id` (preferring lowest inst_slot).
    if let Some(inst) = guard
        .instruments
        .values()
        .filter(|i| i.active_controller_maps.contains_key(controller_id))
        .min_by_key(|i| i.inst_slot)
    {
        return Some(inst.inst_id.clone());
    }
    // 3. Instrument actively viewed by a Screen client.
    if let Some(inst) = guard
        .instruments
        .values()
        .filter(|i| screen_subscribed.contains(&i.inst_id))
        .min_by_key(|i| i.inst_slot)
    {
        return Some(inst.inst_id.clone());
    }
    // 4. Primary slot-0 instrument.
    guard
        .slot_to_inst
        .get(&0)
        .cloned()
        .or_else(|| guard.instruments.keys().next().cloned())
}

fn poll_all_controllers_led_feedback_locked(
    inst: &mut ManagedInstrument,
    now_ms: u64,
) -> Vec<LedFeedbackPacket> {
    let cids = inst.registered_controller_ids.clone();
    let mut out = Vec::new();
    for cid in cids {
        out.extend(
            inst.controller_router
                .poll_led_feedback(&cid, &inst.profile, &inst.shadow, now_ms),
        );
    }
    out
}

fn apply_controller_outcome_locked(
    inst: &mut ManagedInstrument,
    inst_id: &str,
    inst_slot: u8,
    outcome: ControllerRouteOutcome,
    now_ms: u64,
    bin_broadcasts: &mut Vec<(String, Vec<u8>)>,
    json_broadcasts: &mut Vec<(String, String, Option<String>)>,
) {
    for (g_part, g_param_idx, g_val) in outcome.ghost_updates {
        if let Some(pdef) = inst.profile.param_by_index(g_param_idx)
            && let Ok(frame) = (BinaryFrame {
                frame_type: BinaryFrameType::HwKnobGhost,
                inst_slot,
                part: g_part,
                param_index: g_param_idx,
                raw_value: g_val,
                rev: inst.shadow.rev,
            })
            .encode(pdef.binary_encoding())
        {
            bin_broadcasts.push((inst_id.to_string(), frame.to_vec()));
        }
    }
    for edit in outcome.q2_edits {
        let part = edit.part;
        let param_index = edit.param_index;
        let raw_val = edit.value;
        let _ = inst.mux.enqueue_q2(edit, now_ms);
        if let Some(pdef) = inst.profile.param_by_index(param_index)
            && let Ok(frame) = (BinaryFrame {
                frame_type: if inst.profile.capabilities.two_way {
                    BinaryFrameType::ParamDelta
                } else {
                    BinaryFrameType::ParamUnconfirmed
                },
                inst_slot,
                part,
                param_index,
                raw_value: raw_val,
                rev: inst.shadow.rev,
            })
            .encode(pdef.binary_encoding())
        {
            bin_broadcasts.push((inst_id.to_string(), frame.to_vec()));
        }
    }
    for ge in outcome.gestures {
        match ge {
            ControllerGestureEvent::Begin {
                part, param_id, ..
            } => {
                let pre = HistoryEngine::extract_part_values(&inst.shadow, part);
                inst.history.begin_gesture_coalesce(inst_id, part, &pre);
                let env = WireEnvelope::new(
                    None,
                    WireMessage::GestureBegin {
                        inst_id: inst_id.to_string(),
                        part,
                        param_id,
                    },
                );
                if let Ok(txt) = serde_json::to_string(&env) {
                    json_broadcasts.push((inst_id.to_string(), txt, None));
                }
            }
            ControllerGestureEvent::End {
                part,
                param_id,
                final_value,
                ..
            } => {
                let post = HistoryEngine::extract_part_values(&inst.shadow, part);
                inst.history.commit_gesture_coalesce(inst_id, part, &post);
                let env = WireEnvelope::new(
                    None,
                    WireMessage::GestureEnd {
                        inst_id: inst_id.to_string(),
                        part,
                        param_id,
                        final_value: serde_json::json!(final_value),
                    },
                );
                if let Ok(txt) = serde_json::to_string(&env) {
                    json_broadcasts.push((inst_id.to_string(), txt, None));
                }
            }
        }
    }
}

fn param_needs_14bit_nrpn(
    profile: &Profile,
    param: &patchscreen_core::profile::ParameterDef,
) -> bool {
    profile.param_uses_14bit_nrpn(param)
}

fn decode_nrpn_7bit(param: &patchscreen_core::profile::ParameterDef, data_msb: u8) -> i32 {
    param.decode_cc_wire(data_msb)
}

fn decode_nrpn_14bit(
    profile: &Profile,
    param: &patchscreen_core::profile::ParameterDef,
    data_msb: u8,
    data_lsb: u8,
) -> i32 {
    let raw_14 = (((data_msb & 0x7F) as i32) << 7) | ((data_lsb & 0x7F) as i32);
    let is_signed_14 = param.range[0] < 0
        || profile
            .codecs
            .get(&param.codec_ref)
            .and_then(|c| c.val_encoding.as_deref())
            == Some("i14_offset8192");
    if is_signed_14 {
        (raw_14 - 8_192).clamp(param.range[0], param.range[1])
    } else {
        raw_14.clamp(param.range[0], param.range[1])
    }
}

fn decode_nrpn_msb_only(
    profile: &Profile,
    param: &patchscreen_core::profile::ParameterDef,
    data_msb: u8,
) -> i32 {
    if param_needs_14bit_nrpn(profile, param) {
        decode_nrpn_14bit(profile, param, data_msb, 0)
    } else {
        decode_nrpn_7bit(param, data_msb)
    }
}

fn resolve_rx_part_for_channel(inst: &ManagedInstrument, wire_ch: u8) -> Option<u8> {
    let max_parts = inst.profile.capabilities.multitimbral_parts.max(1);
    if inst.profile.addressing.strategy == AddressingStrategy::SinglePart && max_parts <= 1 {
        if wire_ch == 0 || wire_ch == (inst.device_id & 0x0F) {
            Some(inst.profile.addressing.part_base_offset.max(1))
        } else {
            None
        }
    } else {
        let part = wire_ch.saturating_add(inst.profile.addressing.part_base_offset);
        (part >= 1 && part <= max_parts).then_some(part)
    }
}

fn eligible_din_channel_inst_ids(
    guard: &HubInner,
    port_pool: &MidiPortPool,
    scope: &DinRxScope,
) -> Vec<String> {
    if let Some(ref target_id) = scope.target_inst_id {
        return guard
            .instruments
            .get(target_id)
            .filter(|i| i.online)
            .map(|i| vec![i.inst_id.clone()])
            .unwrap_or_default();
    }

    // 1. If a source port name is known and one or more online instruments explicitly bind that exact
    //    `midi_in_port`, route exclusively to those port-bound instruments.
    if let Some(ref src_norm) = scope.source_port_norm {
        let explicit_matches: Vec<String> = guard
            .instruments
            .values()
            .filter(|i| i.online)
            .filter(|i| {
                port_pool
                    .explicit_normalized_in_port(&i.inst_id)
                    .is_some_and(|p| p.eq_ignore_ascii_case(src_norm))
            })
            .map(|i| i.inst_id.clone())
            .collect();
        if !explicit_matches.is_empty() {
            return explicit_matches;
        }
    }

    // 2. Otherwise consider online instruments sharing the default primary input (excluding instruments
    //    explicitly bound to some other distinct `midi_in_port`).
    let unbound_online: Vec<String> = guard
        .instruments
        .values()
        .filter(|i| i.online)
        .filter(|i| match (
            port_pool.explicit_normalized_in_port(&i.inst_id),
            scope.source_port_norm.as_deref(),
        ) {
            (Some(inst_p), Some(src_p)) => inst_p.eq_ignore_ascii_case(src_p),
            (Some(_), None) => false,
            (None, _) => true,
        })
        .map(|i| i.inst_id.clone())
        .collect();

    if unbound_online.len() <= 1 {
        return unbound_online;
    }

    // 3. When multiple synths share the default port in a multi-profile Hub session, route channel-voice
    //    CC/NRPN/PC to actively subscribed instrument(s), or fall back to primary slot-0 instrument.
    let subscribed: BTreeSet<&str> = guard
        .clients
        .values()
        .flat_map(|c| c.subscribed_parts.keys().map(String::as_str))
        .collect();
    let active_sub: Vec<String> = unbound_online
        .iter()
        .filter(|id| subscribed.contains(id.as_str()))
        .cloned()
        .collect();
    if !active_sub.is_empty() {
        return active_sub;
    }

    if let Some(primary) = guard
        .slot_to_inst
        .get(&0)
        .filter(|id| unbound_online.contains(id))
    {
        return vec![primary.clone()];
    }

    unbound_online.into_iter().take(1).collect()
}

fn process_routed_din_locked(
    guard: &mut HubInner,
    port_pool: &MidiPortPool,
    routed: Vec<(Vec<u8>, DinRouteResult)>,
    now_ms: u64,
    scope: &DinRxScope,
) -> Vec<LedFeedbackPacket> {
    let mut led_packets = Vec::new();
    for (msg, route) in routed {
        if msg.is_empty() {
            continue;
        }
        if let Some(echo) = route.to_q1_soft_thru {
            let eligible = eligible_din_channel_inst_ids(guard, port_pool, scope);
            if let Some(first_id) = eligible.first()
                && let Some(inst) = guard.instruments.get_mut(first_id)
            {
                inst.mux.enqueue_q1(echo, now_ms);
            }
        }
        let status = msg[0];
        if status == 0xF0 {
            let mut to_bin: Vec<(String, Vec<u8>)> = Vec::new();
            let mut to_hw: Vec<String> = Vec::new();
            let mut to_json: Vec<(String, String)> = Vec::new();
            let ids: Vec<String> = match &scope.target_inst_id {
                Some(tid) => vec![tid.clone()],
                None => guard
                    .instruments
                    .keys()
                    .filter(|id| match (
                        port_pool.explicit_normalized_in_port(id),
                        scope.source_port_norm.as_deref(),
                    ) {
                        (Some(inst_p), Some(src_p)) => inst_p.eq_ignore_ascii_case(src_p),
                        (Some(_), None) => false,
                        (None, _) => true,
                    })
                    .cloned()
                    .collect(),
            };
            for id in ids {
                let Some(inst) = guard.instruments.get_mut(&id) else {
                    continue;
                };
                let dev = inst.device_id;

                // Check for E-MU 0x1C CurrentSetupDump (`F0 18 0F <dev> 55 1C ... F7`).
                if let Ok(setup) = CurrentSetupDump::parse(&msg)
                    && (setup.device_id == (dev & 0x7F) || dev == 0x7F)
                {
                    inst.shadow.apply_current_setup_dump(&setup);
                    for ch in &setup.channels {
                        let part = ch.midi_channel + 1;
                        inst.shadow.part_bank_program.insert(
                            part,
                            (
                                Some((ch.rom_id & 0x7F) as u8),
                                Some(((ch.preset_id >> 7) & 0x7F) as u8),
                                Some((ch.preset_id & 0x7F) as u8),
                            ),
                        );
                    }
                    if let Some(delay_ms) = setup.sysex_packet_delay_ms() {
                        let clamped_delay = (delay_ms as u32).clamp(
                            inst.profile.capabilities.packet_delay_ms.min,
                            inst.profile.capabilities.packet_delay_ms.max,
                        );
                        inst.mux.set_q2_packet_delay_ms(clamped_delay);
                    }
                    inst.mux.reset_tx_context(None);
                    inst.last_hw_activity_ms = Some(now_ms);
                    let snap = inst.shadow.to_state_snapshot(
                        &inst.inst_id,
                        inst.inst_slot,
                        &inst.compiled_schema.schema_hash,
                        inst.mux.transport_playing(),
                    );
                    if let Ok(s) = serde_json::to_string(&WireEnvelope::new(None, snap)) {
                        to_json.push((id.clone(), s));
                    }
                    led_packets.extend(poll_all_controllers_led_feedback_locked(inst, now_ms));
                    continue;
                }

                if let Ok((outcomes, _warnings)) =
                    inst.shadow.apply_hw_sysex(&inst.profile, dev, &msg, now_ms)
                {
                    let slot = inst.inst_slot;
                    let mut any_value_updated = false;
                    for out in outcomes {
                        match out {
                            HwUpdateOutcome::EchoSuppressed { .. } => {}
                            HwUpdateOutcome::GhostUpdated {
                                part,
                                param_index,
                                value,
                                rev,
                                ..
                            } => {
                                if let Some(p) = inst.profile.param_by_index(param_index)
                                    && let Ok(b) = (BinaryFrame {
                                        frame_type: BinaryFrameType::HwKnobGhost,
                                        inst_slot: slot,
                                        part,
                                        param_index,
                                        raw_value: value,
                                        rev,
                                    })
                                    .encode(p.binary_encoding())
                                {
                                    to_bin.push((id.clone(), b.to_vec()));
                                }
                            }
                            HwUpdateOutcome::ValueUpdated {
                                part,
                                param_index,
                                param_id,
                                value,
                                rev,
                                emit_hw_activity,
                            } => {
                                any_value_updated = true;
                                inst.last_hw_activity_ms = Some(now_ms);
                                if let Some(p) = inst.profile.param_by_index(param_index)
                                    && let Ok(b) = (BinaryFrame {
                                        frame_type: BinaryFrameType::ParamDelta,
                                        inst_slot: slot,
                                        part,
                                        param_index,
                                        raw_value: value,
                                        rev,
                                    })
                                    .encode(p.binary_encoding())
                                {
                                    to_bin.push((id.clone(), b.to_vec()));
                                }
                                if emit_hw_activity {
                                    let env = WireEnvelope::new(
                                        None,
                                        WireMessage::HwActivity {
                                            inst_id: id.clone(),
                                            inst_slot: slot,
                                            part,
                                            kind: HwActivityKind::Knob,
                                            param_id: Some(param_id),
                                            ts_ms: now_ms,
                                        },
                                    );
                                    if let Ok(s) = serde_json::to_string(&env) {
                                        to_hw.push(s);
                                    }
                                }
                            }
                        }
                    }
                    if any_value_updated {
                        led_packets.extend(poll_all_controllers_led_feedback_locked(inst, now_ms));
                    }
                }
            }
            for (iid, raw) in to_bin {
                broadcast_binary_locked(guard, &iid, raw, None);
            }
            for (iid, txt) in to_json {
                broadcast_json_locked(guard, &iid, txt, None);
            }
            for text in to_hw {
                broadcast_hw_activity_locked(guard, text);
            }
        } else if status >= 0xF8 {
            for inst in guard.instruments.values_mut() {
                inst.mux.observe_midi_transport(status);
            }
        } else if (0xB0..=0xBF).contains(&status) && msg.len() >= 3 {
            let wire_ch = status & 0x0F;
            let cc = msg[1] & 0x7F;
            let val_u7 = msg[2] & 0x7F;
            let eligible_ids = eligible_din_channel_inst_ids(guard, port_pool, scope);

            if cc == 0 || cc == 32 {
                for iid in &eligible_ids {
                    if let Some(inst) = guard.instruments.get_mut(iid)
                        && let Some(part) = resolve_rx_part_for_channel(inst, wire_ch)
                    {
                        let entry = inst
                            .shadow
                            .part_bank_program
                            .entry(part)
                            .or_insert((None, None, None));
                        if cc == 0 {
                            entry.0 = Some(val_u7);
                        } else {
                            entry.1 = Some(val_u7);
                        }
                    }
                }
            }

            let mut to_bin: Vec<(String, Vec<u8>)> = Vec::new();
            let mut to_hw: Vec<String> = Vec::new();

            // Flush any older pending 14-bit NRPN MSB on this channel if a new address/CC arrives (not CC 38).
            if cc != 38 && !guard.din_nrpn_state[wire_ch as usize].pending_14bit.is_empty() {
                let flushed = std::mem::take(
                    &mut guard.din_nrpn_state[wire_ch as usize].pending_14bit,
                );
                for (iid, part, pidx, _addr, msb, _ts) in flushed {
                    let val_opt = guard
                        .instruments
                        .get(&iid)
                        .and_then(|inst| {
                            inst.profile
                                .param_by_index(pidx)
                                .map(|p| decode_nrpn_msb_only(&inst.profile, p, msb))
                        });
                    if let Some(val) = val_opt {
                        let (mut b, mut h) =
                            apply_hw_param_locked(guard, &iid, part, pidx, val, now_ms);
                        to_bin.append(&mut b);
                        to_hw.append(&mut h);
                        if let Some(inst) = guard.instruments.get_mut(&iid) {
                            led_packets
                                .extend(poll_all_controllers_led_feedback_locked(inst, now_ms));
                        }
                    }
                }
            }

            // Per-channel NRPN / RPN state machine (`CC 99/98` addr, `CC 101/100` RPN guard, `CC 6/38` data).
            let mut nrpn_consumed = false;
            match cc {
                99 => {
                    let st = &mut guard.din_nrpn_state[wire_ch as usize];
                    st.rpn_active = false;
                    st.nrpn_msb = Some(val_u7);
                    st.last_data_msb = None;
                    if st.nrpn_msb == Some(0x7F) && st.nrpn_lsb == Some(0x7F) {
                        st.nrpn_msb = None;
                        st.nrpn_lsb = None;
                    }
                    nrpn_consumed = true;
                }
                98 => {
                    let st = &mut guard.din_nrpn_state[wire_ch as usize];
                    st.rpn_active = false;
                    st.nrpn_lsb = Some(val_u7);
                    st.last_data_msb = None;
                    if st.nrpn_msb == Some(0x7F) && st.nrpn_lsb == Some(0x7F) {
                        st.nrpn_msb = None;
                        st.nrpn_lsb = None;
                    }
                    nrpn_consumed = true;
                }
                101 | 100 => {
                    let st = &mut guard.din_nrpn_state[wire_ch as usize];
                    st.rpn_active = true;
                    st.nrpn_msb = None;
                    st.nrpn_lsb = None;
                    st.last_data_msb = None;
                    nrpn_consumed = true;
                }
                6 => {
                    let addr_opt = {
                        let st = &mut guard.din_nrpn_state[wire_ch as usize];
                        if !st.rpn_active
                            && let (Some(msb), Some(lsb)) = (st.nrpn_msb, st.nrpn_lsb)
                        {
                            st.last_data_msb = Some(val_u7);
                            Some(((msb as u16) << 7) | (lsb as u16))
                        } else {
                            None
                        }
                    };
                    if let Some(nrpn_addr) = addr_opt {
                        let mut matched_7bit = Vec::new();
                        let mut pending_14 = Vec::new();
                        for iid in &eligible_ids {
                            let Some(inst) = guard.instruments.get(iid) else {
                                continue;
                            };
                            let Some(part) = resolve_rx_part_for_channel(inst, wire_ch) else {
                                continue;
                            };
                            if let Some(param) = inst.profile.parameters.iter().find(|p| {
                                inst.profile
                                    .codecs
                                    .get(&p.codec_ref)
                                    .is_some_and(|c| c.kind == CodecKind::MidiNrpn)
                                    && nrpn_addr_for_param(p) == Some(nrpn_addr)
                            }) {
                                nrpn_consumed = true;
                                if param_needs_14bit_nrpn(&inst.profile, param) {
                                    pending_14.push((
                                        iid.clone(),
                                        part,
                                        param.index,
                                        nrpn_addr,
                                        val_u7,
                                        now_ms,
                                    ));
                                } else {
                                    matched_7bit.push((
                                        iid.clone(),
                                        part,
                                        param.index,
                                        decode_nrpn_7bit(param, val_u7),
                                    ));
                                }
                            }
                        }
                        guard.din_nrpn_state[wire_ch as usize]
                            .pending_14bit
                            .extend(pending_14);
                        for (iid, part, param_index, decoded_val) in matched_7bit {
                            let (mut b, mut h) = apply_hw_param_locked(
                                guard,
                                &iid,
                                part,
                                param_index,
                                decoded_val,
                                now_ms,
                            );
                            to_bin.append(&mut b);
                            to_hw.append(&mut h);
                            if let Some(inst) = guard.instruments.get_mut(&iid) {
                                led_packets.extend(poll_all_controllers_led_feedback_locked(
                                    inst, now_ms,
                                ));
                            }
                        }
                    }
                }
                38 => {
                    let addr_msb_opt = {
                        let st = &mut guard.din_nrpn_state[wire_ch as usize];
                        st.pending_14bit.clear();
                        if !st.rpn_active
                            && let (Some(msb), Some(lsb)) = (st.nrpn_msb, st.nrpn_lsb)
                        {
                            Some((((msb as u16) << 7) | (lsb as u16), st.last_data_msb.unwrap_or(0)))
                        } else {
                            None
                        }
                    };
                    if let Some((nrpn_addr, data_msb)) = addr_msb_opt {
                        let mut matched_14bit = Vec::new();
                        for iid in &eligible_ids {
                            let Some(inst) = guard.instruments.get(iid) else {
                                continue;
                            };
                            let Some(part) = resolve_rx_part_for_channel(inst, wire_ch) else {
                                continue;
                            };
                            if let Some(param) = inst.profile.parameters.iter().find(|p| {
                                inst.profile
                                    .codecs
                                    .get(&p.codec_ref)
                                    .is_some_and(|c| c.kind == CodecKind::MidiNrpn)
                                    && nrpn_addr_for_param(p) == Some(nrpn_addr)
                            }) {
                                nrpn_consumed = true;
                                if param_needs_14bit_nrpn(&inst.profile, param) {
                                    matched_14bit.push((
                                        iid.clone(),
                                        part,
                                        param.index,
                                        decode_nrpn_14bit(&inst.profile, param, data_msb, val_u7),
                                    ));
                                }
                            }
                        }
                        for (iid, part, param_index, decoded_val) in matched_14bit {
                            let (mut b, mut h) = apply_hw_param_locked(
                                guard,
                                &iid,
                                part,
                                param_index,
                                decoded_val,
                                now_ms,
                            );
                            to_bin.append(&mut b);
                            to_hw.append(&mut h);
                            if let Some(inst) = guard.instruments.get_mut(&iid) {
                                led_packets.extend(poll_all_controllers_led_feedback_locked(
                                    inst, now_ms,
                                ));
                            }
                        }
                    }
                }
                _ => {}
            }

            if !nrpn_consumed {
                let targets: Vec<(String, u8, u16, i32)> = eligible_ids
                    .iter()
                    .filter_map(|iid| {
                        let inst = guard.instruments.get(iid)?;
                        let part = resolve_rx_part_for_channel(inst, wire_ch)?;
                        let param = inst
                            .profile
                            .parameters
                            .iter()
                            .find(|p| p.fast_path_cc == Some(cc))?;
                        let decoded_val = decode_cc_wire_value(param, val_u7);
                        Some((inst.inst_id.clone(), part, param.index, decoded_val))
                    })
                    .collect();
                for (iid, part, param_index, decoded_val) in targets {
                    let (mut b, mut h) = apply_hw_param_locked(
                        guard,
                        &iid,
                        part,
                        param_index,
                        decoded_val,
                        now_ms,
                    );
                    to_bin.append(&mut b);
                    to_hw.append(&mut h);
                    if let Some(inst) = guard.instruments.get_mut(&iid) {
                        led_packets.extend(poll_all_controllers_led_feedback_locked(inst, now_ms));
                    }
                }
            }
            for (iid, raw) in to_bin {
                broadcast_binary_locked(guard, &iid, raw, None);
            }
            for text in to_hw {
                broadcast_hw_activity_locked(guard, text);
            }
        } else if (0xC0..=0xCF).contains(&status) && msg.len() >= 2 {
            let wire_ch = status & 0x0F;
            let program = msg[1] & 0x7F;
            let eligible_ids = eligible_din_channel_inst_ids(guard, port_pool, scope);
            let mut activity_msgs = Vec::new();
            for iid in &eligible_ids {
                let Some(inst) = guard.instruments.get_mut(iid) else {
                    continue;
                };
                let Some(part) = resolve_rx_part_for_channel(inst, wire_ch) else {
                    continue;
                };
                let entry = inst
                    .shadow
                    .part_bank_program
                    .entry(part)
                    .or_insert((None, None, None));
                entry.2 = Some(program);
                inst.mux.reset_tx_context(None);
                inst.last_hw_activity_ms = Some(now_ms);
                let env = WireEnvelope::new(
                    None,
                    WireMessage::HwActivity {
                        inst_id: inst.inst_id.clone(),
                        inst_slot: inst.inst_slot,
                        part,
                        kind: HwActivityKind::Program,
                        param_id: None,
                        ts_ms: now_ms,
                    },
                );
                if let Ok(s) = serde_json::to_string(&env) {
                    activity_msgs.push(s);
                }
            }
            for s in activity_msgs {
                broadcast_hw_activity_locked(guard, s);
            }
        } else if (0x90..=0x9F).contains(&status) && msg.len() >= 3 && msg[2] > 0 {
            let wire_ch = status & 0x0F;
            let eligible_ids = eligible_din_channel_inst_ids(guard, port_pool, scope);
            let mut activity_msgs = Vec::new();
            for iid in &eligible_ids {
                let Some(inst) = guard.instruments.get_mut(iid) else {
                    continue;
                };
                let part = resolve_rx_part_for_channel(inst, wire_ch).unwrap_or(1);
                inst.last_hw_activity_ms = Some(now_ms);
                let env = WireEnvelope::new(
                    None,
                    WireMessage::HwActivity {
                        inst_id: inst.inst_id.clone(),
                        inst_slot: inst.inst_slot,
                        part,
                        kind: HwActivityKind::Key,
                        param_id: None,
                        ts_ms: now_ms,
                    },
                );
                if let Ok(s) = serde_json::to_string(&env) {
                    activity_msgs.push(s);
                }
            }
            for s in activity_msgs {
                broadcast_hw_activity_locked(guard, s);
            }
        }
    }
    led_packets
}

fn update_last_mux_status(last_status: &mut Option<u8>, bytes: &[u8]) {
    if let Some(&first) = bytes.first() {
        match first {
            0x80..=0xEF => *last_status = Some(first),
            0xF0..=0xF7 => *last_status = None,
            _ => {}
        }
    }
}

fn drain_mux_tagged_locked(
    inst: &mut ManagedInstrument,
    din_busy: bool,
    now_ms: u64,
    tx_packets: &mut Vec<TaggedTxPacket>,
) {
    if din_busy {
        return;
    }
    while let Some(out) = inst.mux.poll_tx(&inst.profile, now_ms) {
        for e in &out.q2_edits {
            inst.shadow
                .record_hub_tx(e.part, e.param_index, e.value, now_ms);
        }

        if let (Some(jid), Some(idx), Some(total)) =
            (out.q3_job_id, out.q3_packet_index, out.q3_packets_total)
        {
            for meta in inst.active_recall_jobs.values_mut() {
                if let Some((sent, tot)) = meta.q3_job_packets.get_mut(&jid) {
                    *tot = total;
                    *sent = (idx + 1).min(total);
                    meta.q3_bytes_sent = meta.q3_bytes_sent.saturating_add(out.bytes.len() as u64);
                    meta.dirty_progress = true;
                }
            }
        }

        let is_port_b = out.bytes.first() != Some(&0xF0)
            && out.q2_edits.first().is_some_and(|e| e.part > 16);
        let prev_status = inst.last_mux_status;
        update_last_mux_status(&mut inst.last_mux_status, &out.bytes);

        if is_port_b {
            let bytes = if out.bytes.first().is_some_and(|&b| b < 0x80)
                && let Some(st) = prev_status
            {
                let mut full = Vec::with_capacity(1 + out.bytes.len());
                full.push(st);
                full.extend_from_slice(&out.bytes);
                full
            } else {
                out.bytes
            };
            inst.mux.reset_running_status();
            inst.last_mux_status = None;
            tx_packets.push(TaggedTxPacket {
                inst_id: inst.inst_id.clone(),
                port: MidiCablePort::B,
                bytes,
            });
        } else {
            tx_packets.push(TaggedTxPacket {
                inst_id: inst.inst_id.clone(),
                port: MidiCablePort::A,
                bytes: out.bytes,
            });
        }
    }
}

fn advance_active_recalls_locked(
    inst: &mut ManagedInstrument,
    db: &EngineDb,
    direct_ws_msgs: &mut Vec<(mpsc::Sender<Message>, Message)>,
    json_broadcasts: &mut Vec<(String, String, Option<String>)>,
) {
    if inst.active_recall_jobs.is_empty() {
        return;
    }

    let keys: Vec<u64> = inst.active_recall_jobs.keys().copied().collect();
    for key in keys {
        let is_done = inst.active_recall_jobs.get(&key).is_some_and(|meta| {
            meta.q3_job_packets
                .values()
                .all(|(sent, total)| *sent >= *total)
        });

        if is_done {
            let Some(meta) = inst.active_recall_jobs.remove(&key) else {
                continue;
            };
            if inst.active_recall_seq == meta.seq || inst.active_recall_jobs.is_empty() {
                inst.active_recall_seq = None;
            }
            let _ = RecallEngine::commit_pending_leases(db, &mut inst.shadow, &meta.pending_leases);
            for ps in &meta.requested_parts {
                if ps.bank_cc0.is_some() || ps.bank_cc32.is_some() || ps.program.is_some() {
                    inst.shadow
                        .part_bank_program
                        .insert(ps.part, (ps.bank_cc0, ps.bank_cc32, ps.program));
                }
            }
            inst.mux.reset_running_status();
            inst.mux.reset_tx_context(None);

            let status = if meta.skipped_parts.is_empty() {
                RecallStatus::Ok
            } else {
                RecallStatus::Partial
            };
            let result_msg = WireMessage::RecallResult {
                inst_id: inst.inst_id.clone(),
                project_key: meta.project_key,
                tier: meta.tier,
                status,
                bytes_sent: meta.non_q3_bytes_planned + meta.q3_bytes_sent,
                elapsed_ms: meta.started_at.elapsed().as_millis() as u64,
                flash_writes_count: meta.flash_writes_count,
                cache_hits: meta.cache_hits,
                skipped_parts: meta.skipped_parts,
                warnings: meta.warnings,
            };
            if let Ok(rjson) = serde_json::to_string(&WireEnvelope::new(meta.seq, result_msg)) {
                direct_ws_msgs.push((meta.origin_tx, Message::Text(rjson.clone().into())));
                json_broadcasts.push((
                    inst.inst_id.clone(),
                    rjson,
                    Some(meta.origin_client_id),
                ));
            }
        } else if let Some(meta) = inst.active_recall_jobs.get_mut(&key)
            && meta.dirty_progress
        {
            meta.dirty_progress = false;
            let jobs_done = meta
                .q3_job_packets
                .values()
                .filter(|(sent, total)| *sent >= *total)
                .count() as u32;
            let pkts_remaining: usize = meta
                .q3_job_packets
                .values()
                .map(|(sent, total)| total.saturating_sub(*sent))
                .sum();
            let eta_ms = (pkts_remaining as u64) * (meta.pause_ms as u64);
            let progress_msg = WireMessage::RecallProgress {
                inst_id: inst.inst_id.clone(),
                tier: meta.tier,
                parts_done: jobs_done.min(meta.parts_total),
                parts_total: meta.parts_total,
                bytes_sent: meta.non_q3_bytes_planned + meta.q3_bytes_sent,
                eta_ms,
                cancelable: true,
            };
            if let Ok(pjson) = serde_json::to_string(&WireEnvelope::new(meta.seq, progress_msg)) {
                direct_ws_msgs.push((
                    meta.origin_tx.clone(),
                    Message::Text(pjson.clone().into()),
                ));
                json_broadcasts.push((
                    inst.inst_id.clone(),
                    pjson,
                    Some(meta.origin_client_id.clone()),
                ));
            }
        }
    }
}

fn apply_hw_param_locked(
    guard: &mut HubInner,
    inst_id: &str,
    part: u8,
    param_index: u16,
    value: i32,
    now_ms: u64,
) -> (Vec<(String, Vec<u8>)>, Vec<String>) {
    let mut outgoing_bin = Vec::new();
    let mut outgoing_json = Vec::new();
    let Some(inst) = guard.instruments.get_mut(inst_id) else {
        return (outgoing_bin, outgoing_json);
    };
    let Some(param) = inst.profile.param_by_index(param_index).cloned() else {
        return (outgoing_bin, outgoing_json);
    };
    let outcome = inst
        .shadow
        .apply_hw_param(&param.id, part, param_index, value, now_ms);
    let enc = param.binary_encoding();
    let inst_slot = inst.inst_slot;
    let inst_id_s = inst.inst_id.clone();

    match outcome {
        HwUpdateOutcome::EchoSuppressed { .. } => {}
        HwUpdateOutcome::GhostUpdated {
            part,
            param_index,
            value,
            rev,
            ..
        } => {
            if let Ok(bytes) = (BinaryFrame {
                frame_type: BinaryFrameType::HwKnobGhost,
                inst_slot,
                part,
                param_index,
                raw_value: value,
                rev,
            })
            .encode(enc)
            {
                outgoing_bin.push((inst_id_s, bytes.to_vec()));
            }
        }
        HwUpdateOutcome::ValueUpdated {
            part,
            param_index,
            param_id,
            value,
            rev,
            emit_hw_activity,
        } => {
            inst.last_hw_activity_ms = Some(now_ms);
            if let Ok(bytes) = (BinaryFrame {
                frame_type: BinaryFrameType::ParamDelta,
                inst_slot,
                part,
                param_index,
                raw_value: value,
                rev,
            })
            .encode(enc)
            {
                outgoing_bin.push((inst_id_s.clone(), bytes.to_vec()));
            }
            if emit_hw_activity {
                let env = WireEnvelope::new(
                    None,
                    WireMessage::HwActivity {
                        inst_id: inst_id_s,
                        inst_slot,
                        part,
                        kind: HwActivityKind::Knob,
                        param_id: Some(param_id),
                        ts_ms: now_ms,
                    },
                );
                if let Ok(s) = serde_json::to_string(&env) {
                    outgoing_json.push(s);
                }
            }
        }
    }
    (outgoing_bin, outgoing_json)
}

fn seed_xl7_starter_presets(db: &EngineDb) {
    const STARTERS: [(&str, &str, &str, &str, [i32; 16]); 3] = [
        (
            "xl7-acid-sweep",
            "Z-Plane Acid Line",
            "Bass",
            "Acid, Bass, Z-Plane",
            [82, 92, 6, 48, 54, 34, 88, 108, 56, 44, 18, 36, 32, 72, 28, 42],
        ),
        (
            "xl7-warm-pad",
            "Hollow Brass Pad",
            "Pad",
            "Warm, Pad, Airy",
            [58, 28, 52, 76, 86, 88, 42, 98, 24, 30, 8, 92, 18, 48, 84, 54],
        ),
        (
            "xl7-sub-stab",
            "Warehouse Chord",
            "Lead",
            "Lead, Analog, Z-Plane",
            [68, 52, 10, 56, 38, 46, 74, 104, 42, 22, 12, 48, 20, 62, 64, 70],
        ),
    ];

    let now = now_epoch_ms() as i64;
    for (id, name, category, tags, values) in STARTERS {
        let mut params_map = serde_json::Map::with_capacity(16);
        for (i, val) in values.iter().enumerate() {
            let letter = (b'a' + i as u8) as char;
            params_map.insert(format!("quick_edit.knob_{letter}"), serde_json::json!(val));
        }
        let params_json = serde_json::Value::Object(params_map).to_string();
        let raw_blob = params_json.as_bytes().to_vec();
        let sha256 = sha256_hex(&raw_blob);
        let rec = PresetRecord {
            preset_id: id.to_string(),
            inst_profile_id: "emu.xl7_command_station".to_string(),
            name: name.to_string(),
            category: category.to_string(),
            source_bank: "Starter Templates".to_string(),
            tags: tags.to_string(),
            rom_id: None,
            raw_blob,
            sha256,
            is_favorite: false,
            created_at: now,
            updated_at: now,
        };
        if db.insert_preset(&rec).is_ok() {
            let _ = db.conn().execute(
                "UPDATE presets SET params_json = ?2 WHERE preset_id = ?1",
                [id, params_json.as_str()],
            );
        }
    }
}

/// Builds the complete Axum router with security middleware, REST API, WS broker, and static UI.
pub fn build_router(state: HubState) -> Router {
    let ui_dir = state.ui_dir.clone();
    let shell_dir = ui_dir.join("shell");
    let components_dir = ui_dir.join("components");
    let stages_dir = ui_dir.join("stages");
    let showcase_dir = ui_dir.join("showcase");

    Router::new()
        .route("/", get(redirect_to_shell))
        .route("/screen/follow", get(serve_screen_index))
        .route("/screen/{name}", get(serve_screen_or_shell_asset))
        .route("/v1/hub", get(get_hub_info))
        .route(patchscreen_core::hub_proof::HUB_PROOF_PATH, get(get_hub_proof))
        .route("/v1/hub/pairing", get(get_hub_pairing_handler))
        .route("/v1/midi/ports", get(get_midi_ports_handler))
        .route("/v1/panels", get(get_all_panels_handler))
        .route("/v1/instruments", get(get_instruments))
        .route("/v1/instruments/{inst_id}/schema", get(get_instrument_schema))
        .route(
            "/v1/instruments/{inst_id}/panel",
            get(get_instrument_primary_panel_handler),
        )
        .route("/v1/instruments/{inst_id}/panels", get(get_instrument_panels))
        .route(
            "/v1/instruments/{inst_id}/panels/{panel_id}",
            put(put_instrument_panel).delete(delete_instrument_panel),
        )
        .route(
            "/v1/instruments/{inst_id}/patches",
            get(list_patches_handler).post(save_patch_handler),
        )
        .route(
            "/v1/instruments/{inst_id}/patches/{preset_id}",
            get(get_patch_handler).delete(delete_patch_handler),
        )
        .route(
            "/v1/instruments/{inst_id}/settings",
            get(get_settings_handler).put(put_settings_handler),
        )
        .route(
            "/v1/instruments/{inst_id}/configs",
            get(list_configs_handler).post(save_config_handler),
        )
        .route(
            "/v1/instruments/{inst_id}/configs/{config_id}",
            delete(delete_config_handler),
        )
        .route("/v1/export", get(export_handler))
        .route(
            "/v1/import",
            post(import_handler).layer(DefaultBodyLimit::max(IMPORT_HTTP_BODY_LIMIT_BYTES)),
        )
        .route("/v1/instruments/{inst_id}/ping", post(ping_instrument_handler))
        .route(
            "/v1/instruments/{inst_id}/audition",
            post(audition_instrument_handler),
        )
        .route(
            "/v1/instruments/{inst_id}/mixer",
            post(mixer_instrument_handler),
        )
        .route(
            "/v1/instruments/{inst_id}/bridge-config",
            get(get_bridge_config_handler).put(put_bridge_config_handler),
        )
        .route(
            "/v1/instruments/{inst_id}/overlays",
            get(get_overlays_handler).put(put_overlays_handler),
        )
        .route(
            "/v1/instruments/{inst_id}/controller-maps/{map_id}",
            put(put_instrument_controller_map_handler),
        )
        .route(
            "/v1/instruments/{inst_id}/history",
            get(get_instrument_history_handler),
        )
        .route(
            "/v1/instruments/{inst_id}/history/undo",
            post(post_instrument_history_undo_handler),
        )
        .route(
            "/v1/instruments/{inst_id}/history/redo",
            post(post_instrument_history_redo_handler),
        )
        .route("/v1/instruments/{inst_id}/vault", get(get_vault_handler))
        .route(
            "/v1/instruments/{inst_id}/vault/capture",
            post(capture_vault_handler),
        )
        .route(
            "/v1/instruments/{inst_id}/vault/export/{bank_id}",
            get(export_vault_bank_handler),
        )
        .route("/v1/controllers", get(get_controllers_handler))
        .route("/v1/controllers/event", post(post_controller_event_handler))
        .route("/v1/instruments/{inst_id}/hw/slots", get(hw_slots_handler))
        .route("/v1/instruments/{inst_id}/hw/scan", post(hw_scan_handler))
        .route("/v1/instruments/{inst_id}/hw/pull", post(hw_pull_handler))
        .route("/v1/instruments/{inst_id}/hw/write", post(hw_write_handler))
        .route(
            "/v1/instruments/{inst_id}/hw/restore-backup",
            post(hw_restore_backup_handler),
        )
        .route("/v1/uis", get(get_uis))
        .route("/v1/ws", get(ws_upgrade))
        // Mount static assets under both /<dir> and /ui/<dir> so index.html resolves from
        // /screen/xl7, /screen/follow, /shell/, AND /ui/shell/.
        .nest_service("/shell", ServeDir::new(&shell_dir))
        .nest_service("/components", ServeDir::new(&components_dir))
        .nest_service("/stages", ServeDir::new(&stages_dir))
        .nest_service("/showcase", ServeDir::new(&showcase_dir))
        .nest_service("/ui/shell", ServeDir::new(&shell_dir))
        .nest_service("/ui/components", ServeDir::new(&components_dir))
        .nest_service("/ui/stages", ServeDir::new(&stages_dir))
        .nest_service("/ui/showcase", ServeDir::new(&showcase_dir))
        .layer(DefaultBodyLimit::max(DEFAULT_HTTP_BODY_LIMIT_BYTES))
        .layer(middleware::from_fn_with_state(
            state.clone(),
            security_middleware,
        ))
        .with_state(state)
}

/// Spawns the Hub HTTP/WS server on `bind_addr`, updating the `HostAllowlist` if port was `0`.
pub async fn bind_and_prepare(
    bind_addr: SocketAddr,
    state: HubState,
) -> std::io::Result<(tokio::net::TcpListener, SocketAddr, HubState)> {
    let listener = tokio::net::TcpListener::bind(bind_addr).await?;
    let local_addr = listener.local_addr()?;
    if let Ok(mut guard) = state.inner.lock() {
        guard.bind_host = local_addr.ip().to_string();
    }
    let updated_allowlist = state.allowlist.with_port(local_addr.port());
    let updated_state = state.with_allowlist(updated_allowlist);
    Ok((listener, local_addr, updated_state))
}

/// Hardened `axum::serve::Listener` wrapping `tokio::net::TcpListener` with:
/// - a bounded concurrent TCP connection cap (`MAX_HTTP_CONNECTIONS`), and
/// - an initial HTTP header-read deadline (`HTTP_HEADER_READ_TIMEOUT_SECS`) to drop Slowloris peers.
pub struct HardenedTcpListener {
    inner: tokio::net::TcpListener,
    conn_sem: Arc<Semaphore>,
    header_timeout: Duration,
}

impl HardenedTcpListener {
    pub fn new(inner: tokio::net::TcpListener) -> Self {
        Self::with_limits(
            inner,
            MAX_HTTP_CONNECTIONS,
            Duration::from_secs(HTTP_HEADER_READ_TIMEOUT_SECS),
        )
    }

    pub fn with_limits(
        inner: tokio::net::TcpListener,
        max_connections: usize,
        header_timeout: Duration,
    ) -> Self {
        Self {
            inner,
            conn_sem: Arc::new(Semaphore::new(max_connections.max(1))),
            header_timeout,
        }
    }
}

/// Accepted TCP stream bounded by a concurrency permit and an initial HTTP header deadline.
pub struct HardenedTcpStream {
    stream: tokio::net::TcpStream,
    _permit: OwnedSemaphorePermit,
    header_deadline: Option<Pin<Box<tokio::time::Sleep>>>,
    tail: [u8; 3],
    tail_len: usize,
}

impl HardenedTcpStream {
    fn new(
        stream: tokio::net::TcpStream,
        permit: OwnedSemaphorePermit,
        header_timeout: Duration,
    ) -> Self {
        Self {
            stream,
            _permit: permit,
            header_deadline: Some(Box::pin(tokio::time::sleep(header_timeout))),
            tail: [0u8; 3],
            tail_len: 0,
        }
    }

    fn observe_header_bytes(&mut self, newly_read: &[u8]) -> bool {
        if newly_read.is_empty() {
            return false;
        }
        let mut combined = Vec::with_capacity(self.tail_len + newly_read.len());
        combined.extend_from_slice(&self.tail[..self.tail_len]);
        combined.extend_from_slice(newly_read);
        if combined.windows(4).any(|w| w == b"\r\n\r\n") {
            self.header_deadline = None;
            self.tail_len = 0;
            return true;
        }
        let keep = combined.len().min(3);
        let start = combined.len() - keep;
        self.tail[..keep].copy_from_slice(&combined[start..]);
        self.tail_len = keep;
        false
    }
}

impl AsyncRead for HardenedTcpStream {
    fn poll_read(
        mut self: Pin<&mut Self>,
        cx: &mut Context<'_>,
        buf: &mut ReadBuf<'_>,
    ) -> Poll<io::Result<()>> {
        let this = self.as_mut().get_mut();
        if this.header_deadline.is_none() {
            return Pin::new(&mut this.stream).poll_read(cx, buf);
        }
        let before = buf.filled().len();
        match Pin::new(&mut this.stream).poll_read(cx, buf) {
            Poll::Ready(Ok(())) => {
                let after = buf.filled().len();
                if after > before {
                    let _ = this.observe_header_bytes(&buf.filled()[before..after]);
                }
                Poll::Ready(Ok(()))
            }
            Poll::Ready(Err(e)) => Poll::Ready(Err(e)),
            Poll::Pending => {
                if let Some(deadline) = this.header_deadline.as_mut()
                    && deadline.as_mut().poll(cx).is_ready()
                {
                    return Poll::Ready(Err(io::Error::new(
                        io::ErrorKind::TimedOut,
                        "HTTP header read timeout",
                    )));
                }
                Poll::Pending
            }
        }
    }
}

impl AsyncWrite for HardenedTcpStream {
    fn poll_write(
        mut self: Pin<&mut Self>,
        cx: &mut Context<'_>,
        buf: &[u8],
    ) -> Poll<io::Result<usize>> {
        Pin::new(&mut self.stream).poll_write(cx, buf)
    }

    fn poll_flush(mut self: Pin<&mut Self>, cx: &mut Context<'_>) -> Poll<io::Result<()>> {
        Pin::new(&mut self.stream).poll_flush(cx)
    }

    fn poll_shutdown(mut self: Pin<&mut Self>, cx: &mut Context<'_>) -> Poll<io::Result<()>> {
        Pin::new(&mut self.stream).poll_shutdown(cx)
    }
}

impl axum::serve::Listener for HardenedTcpListener {
    type Io = HardenedTcpStream;
    type Addr = SocketAddr;

    async fn accept(&mut self) -> (Self::Io, Self::Addr) {
        loop {
            let permit = match self.conn_sem.clone().acquire_owned().await {
                Ok(p) => p,
                Err(_) => {
                    tokio::time::sleep(Duration::from_millis(50)).await;
                    continue;
                }
            };
            match self.inner.accept().await {
                Ok((stream, addr)) => {
                    let _ = stream.set_nodelay(true);
                    return (
                        HardenedTcpStream::new(stream, permit, self.header_timeout),
                        addr,
                    );
                }
                Err(_) => {
                    drop(permit);
                    tokio::time::sleep(Duration::from_millis(50)).await;
                }
            }
        }
    }

    fn local_addr(&self) -> io::Result<Self::Addr> {
        self.inner.local_addr()
    }
}

// ---------------------------------------------------------------------------
// Security Middleware & Headers
// ---------------------------------------------------------------------------

fn attach_security_headers(headers: &mut HeaderMap) {
    headers.insert(
        header::REFERRER_POLICY,
        HeaderValue::from_static("no-referrer"),
    );
    headers.insert(
        header::X_CONTENT_TYPE_OPTIONS,
        HeaderValue::from_static("nosniff"),
    );
    // The UI is same-origin scripts and stylesheets only (no inline <script>, no eval), so a
    // strict script policy costs nothing and turns any future HTML-injection bug into a
    // non-executing one. Inline `style=""` attributes are used throughout the rendered markup.
    // `connect-src` stays open to ws/http because Settings can point the UI at another Hub.
    headers.insert(
        header::CONTENT_SECURITY_POLICY,
        HeaderValue::from_static(CONTENT_SECURITY_POLICY_VALUE),
    );
    // Never render inside another site's frame (clickjacking of destructive controls).
    // `frame-ancestors` covers current browsers; X-Frame-Options covers the Safari 12 target.
    headers.insert(header::X_FRAME_OPTIONS, HeaderValue::from_static("DENY"));
    headers.insert(
        HeaderName::from_static("cross-origin-resource-policy"),
        HeaderValue::from_static("same-origin"),
    );
    headers.insert(
        HeaderName::from_static("cross-origin-opener-policy"),
        HeaderValue::from_static("same-origin"),
    );
    headers.remove(header::ACCESS_CONTROL_ALLOW_ORIGIN);
}

fn is_static_ui_path(path: &str) -> bool {
    path == "/shell"
        || path.starts_with("/shell/")
        || path.starts_with("/components/")
        || path.starts_with("/stages/")
        || path.starts_with("/showcase/")
        || path.starts_with("/ui/")
        || path.starts_with("/screen/")
}

fn hex_nibble(b: u8) -> Option<u8> {
    match b {
        b'0'..=b'9' => Some(b - b'0'),
        b'a'..=b'f' => Some(b - b'a' + 10),
        b'A'..=b'F' => Some(b - b'A' + 10),
        _ => None,
    }
}

fn percent_decode_segment(raw: &str) -> String {
    let bytes = raw.as_bytes();
    let mut out = Vec::with_capacity(bytes.len());
    let mut i = 0;
    while i < bytes.len() {
        if bytes[i] == b'%' && i + 2 < bytes.len()
            && let (Some(hi), Some(lo)) = (hex_nibble(bytes[i + 1]), hex_nibble(bytes[i + 2]))
        {
            out.push((hi << 4) | lo);
            i += 3;
            continue;
        }
        out.push(bytes[i]);
        i += 1;
    }
    String::from_utf8_lossy(&out).into_owned()
}

fn has_dotfile_path_segment(path: &str) -> bool {
    path.split('/').any(|seg| {
        if seg.is_empty() {
            return false;
        }
        if seg.starts_with('.') {
            return true;
        }
        let decoded = percent_decode_segment(seg);
        decoded.starts_with('.') || decoded.contains('\0')
    })
}

/// Content-Security-Policy sent with every Hub response. See [`attach_security_headers`].
pub const CONTENT_SECURITY_POLICY_VALUE: &str = "default-src 'self'; script-src 'self'; \
style-src 'self' 'unsafe-inline'; img-src 'self' data: blob:; font-src 'self' data:; \
connect-src 'self' ws: wss: http: https:; object-src 'none'; base-uri 'none'; \
form-action 'none'; frame-ancestors 'none'";

fn json_error_response(status: StatusCode, code: ErrorCode, message: impl Into<String>) -> Response {
    let env = WireEnvelope::new(
        None,
        WireMessage::Error {
            code,
            message: message.into(),
            recoverable: status.is_client_error(),
        },
    );
    let mut resp = (status, Json(env)).into_response();
    attach_security_headers(resp.headers_mut());
    resp
}

async fn security_middleware(
    State(state): State<HubState>,
    req: Request<Body>,
    next: Next,
) -> Response {
    // 1. Reject forbidden `?token=` query authentication on ALL routes.
    if has_forbidden_token_query(req.uri().query()) {
        return json_error_response(
            StatusCode::BAD_REQUEST,
            ErrorCode::Unauthorized,
            "query ?token= authentication is forbidden; use #token= URL fragment or hello.token",
        );
    }

    // 2. Strict Host allowlist (Anti-DNS-Rebinding).
    let host_ok = req
        .headers()
        .get(header::HOST)
        .and_then(|v| v.to_str().ok())
        .is_some_and(|h| state.allowlist.is_valid_host(h));
    if !host_ok {
        return json_error_response(
            StatusCode::MISDIRECTED_REQUEST,
            ErrorCode::InvalidHost,
            "Host header is not in the Hub allowlist",
        );
    }

    let req_path = req.uri().path().to_string();
    if is_static_ui_path(&req_path) && has_dotfile_path_segment(&req_path) {
        return json_error_response(
            StatusCode::NOT_FOUND,
            ErrorCode::InvalidSchema,
            "dotfiles are not served",
        );
    }

    if req_path == "/shell" {
        let mut resp = Redirect::temporary("/shell/").into_response();
        attach_security_headers(resp.headers_mut());
        return resp;
    }

    let mut resp = next.run(req).await;
    attach_security_headers(resp.headers_mut());
    if req_path.starts_with("/v1/") && resp.status() != StatusCode::SWITCHING_PROTOCOLS {
        resp.headers_mut().insert(
            header::CACHE_CONTROL,
            HeaderValue::from_static("no-store"),
        );
        resp.headers_mut()
            .insert(header::PRAGMA, HeaderValue::from_static("no-cache"));
    }
    resp
}

fn require_bearer_auth(headers: &HeaderMap, expected: &str) -> Result<(), Response> {
    let presented = headers
        .get(header::AUTHORIZATION)
        .and_then(|v| v.to_str().ok())
        .and_then(extract_bearer_token);
    match presented {
        Some(tok) if constant_time_eq_token(tok, expected) => Ok(()),
        _ => Err(json_error_response(
            StatusCode::UNAUTHORIZED,
            ErrorCode::Unauthorized,
            "missing or invalid Bearer token",
        )),
    }
}

// ---------------------------------------------------------------------------
// Static UI Serving (/screen/{inst_id}, /screen/follow, /screen/<asset>)
// ---------------------------------------------------------------------------

async fn redirect_to_shell() -> Redirect {
    Redirect::temporary("/shell/")
}

async fn serve_screen_index(State(state): State<HubState>) -> Response {
    let shell_dir = state.ui_dir.join("shell");
    serve_ui_file(&shell_dir, &shell_dir.join("index.html")).await
}

async fn serve_screen_or_shell_asset(
    State(state): State<HubState>,
    AxumPath(name): AxumPath<String>,
) -> Response {
    // Reject path traversal and dotfiles.
    if name.starts_with('.')
        || name.contains("..")
        || name.contains('/')
        || name.contains('\\')
        || name.contains('\0')
    {
        return json_error_response(
            StatusCode::BAD_REQUEST,
            ErrorCode::InvalidSchema,
            "invalid asset path",
        );
    }

    let shell_dir = state.ui_dir.join("shell");
    // Relative links from /screen/xl7 (e.g., ./tokens.css, ./store.js) request /screen/<file>.ext.
    if name.contains('.') {
        let candidate = shell_dir.join(&name);
        if is_safe_regular_child(&shell_dir, &candidate) {
            return serve_ui_file(&shell_dir, &candidate).await;
        }
    }

    // Otherwise treat as /screen/<inst_id> and serve the HTML shell bootstrap.
    serve_ui_file(&shell_dir, &shell_dir.join("index.html")).await
}

fn is_safe_regular_child(base: &Path, candidate: &Path) -> bool {
    for comp in candidate.components() {
        if matches!(comp, Component::ParentDir) {
            return false;
        }
    }
    if !candidate.starts_with(base) {
        return false;
    }
    let Ok(lmeta) = std::fs::symlink_metadata(candidate) else {
        return false;
    };
    if lmeta.file_type().is_symlink() || !lmeta.file_type().is_file() {
        return false;
    }
    let (Ok(canon_base), Ok(canon_cand)) = (std::fs::canonicalize(base), std::fs::canonicalize(candidate)) else {
        return false;
    };
    canon_cand.starts_with(&canon_base)
}

async fn serve_ui_file(base_dir: &Path, path: &Path) -> Response {
    let base_owned = base_dir.to_path_buf();
    let path_owned = path.to_path_buf();
    let safe = tokio::task::spawn_blocking(move || is_safe_regular_child(&base_owned, &path_owned))
        .await
        .unwrap_or(false);
    if !safe {
        return (StatusCode::NOT_FOUND, "UI asset not found").into_response();
    }
    match tokio::fs::read(path).await {
        Ok(bytes) => {
            let mime = mime_for_path(path);
            Response::builder()
                .status(StatusCode::OK)
                .header(header::CONTENT_TYPE, mime)
                .header(header::CACHE_CONTROL, "no-cache")
                .body(Body::from(bytes))
                .unwrap_or_else(|_| StatusCode::INTERNAL_SERVER_ERROR.into_response())
        }
        Err(_) => (StatusCode::NOT_FOUND, "UI asset not found").into_response(),
    }
}

fn mime_for_path(path: &Path) -> &'static str {
    match path
        .extension()
        .and_then(|e| e.to_str())
        .map(|s| s.to_ascii_lowercase())
        .as_deref()
    {
        Some("html") | Some("htm") => "text/html; charset=utf-8",
        Some("css") => "text/css; charset=utf-8",
        Some("js") | Some("mjs") => "application/javascript; charset=utf-8",
        Some("json") => "application/json; charset=utf-8",
        Some("svg") => "image/svg+xml",
        Some("png") => "image/png",
        Some("jpg") | Some("jpeg") => "image/jpeg",
        Some("ico") => "image/x-icon",
        Some("woff2") => "font/woff2",
        Some("wasm") => "application/wasm",
        _ => "application/octet-stream",
    }
}

fn collect_ui_bundle_assets(
    root_dir: &Path,
    rel_prefix: &str,
    out: &mut Vec<(String, std::path::PathBuf)>,
) {
    let Ok(read_dir) = std::fs::read_dir(root_dir) else {
        return;
    };
    for entry in read_dir.flatten() {
        let file_name = entry.file_name();
        let Some(name_str) = file_name.to_str() else {
            continue;
        };
        if name_str.starts_with('.') {
            continue;
        }
        let path = entry.path();
        let rel = if rel_prefix.is_empty() {
            name_str.to_string()
        } else {
            format!("{rel_prefix}/{name_str}")
        };
        let Ok(ft) = entry.file_type() else {
            continue;
        };
        if ft.is_dir() {
            collect_ui_bundle_assets(&path, &rel, out);
        } else if ft.is_file() {
            let is_bundle_asset = path
                .extension()
                .and_then(|e| e.to_str())
                .is_some_and(|ext| {
                    matches!(
                        ext.to_ascii_lowercase().as_str(),
                        "html" | "htm" | "css" | "js" | "mjs"
                    )
                });
            if is_bundle_asset {
                out.push((rel, path));
            }
        }
    }
}

/// Deterministically hashes sorted `.html`/`.css`/`.js` assets across `ui/shell/`,
/// `ui/components/`, `ui/stages/`, and `ui/showcase/` so `Welcome.ui_bundle_hash` and
/// `GET /v1/uis` reflect changes in any served UI module.
pub fn compute_ui_bundle_hash(ui_dir: &Path) -> String {
    let mut assets = Vec::new();
    for subdir in ["shell", "components", "stages", "showcase"] {
        collect_ui_bundle_assets(&ui_dir.join(subdir), subdir, &mut assets);
    }
    assets.sort_by(|a, b| a.0.cmp(&b.0));

    let mut hasher = Sha256::new();
    for (rel, path) in assets {
        if let Ok(bytes) = std::fs::read(&path) {
            hasher.update(rel.as_bytes());
            hasher.update([0u8]);
            hasher.update((bytes.len() as u64).to_le_bytes());
            hasher.update(&bytes);
        }
    }
    let digest = hasher.finalize();
    let mut hex = String::with_capacity(7 + digest.len() * 2);
    hex.push_str("sha256:");
    for b in digest {
        hex.push_str(&format!("{b:02x}"));
    }
    hex
}

// ---------------------------------------------------------------------------
// REST Endpoints
// ---------------------------------------------------------------------------

async fn get_hub_info(State(state): State<HubState>) -> Json<HubInfoResponse> {
    let hub_id = state
        .inner
        .lock()
        .map(|g| g.hub_id.clone())
        .unwrap_or_else(|_| "patchscreen-hub".into());
    Json(HubInfoResponse {
        hub_id,
        wire_version: WIRE_VERSION.to_string(),
        hub_version: HUB_VERSION.to_string(),
        features: vec![
            "binary_0x53".to_string(),
            "fts5_librarian".to_string(),
            "soft_thru_auto".to_string(),
            "emu_sysex_strip".to_string(),
            "two_tier_recall".to_string(),
        ],
    })
}

#[derive(Debug, Deserialize)]
struct HubProofQuery {
    #[serde(default)]
    nonce: String,
}

/// `GET /v1/hub/proof?nonce=<32..128 hex>`: proves this listener holds the Hub token without
/// revealing it (see `patchscreen_core::hub_proof`). Public on purpose: the launcher and the DAW
/// bridge call it *before* they are willing to present the token to this port.
async fn get_hub_proof(State(state): State<HubState>, Query(query): Query<HubProofQuery>) -> Response {
    match patchscreen_core::hub_proof::hub_proof_hex(&state.token, &query.nonce) {
        Some(proof) => Json(serde_json::json!({ "alg": "hmac-sha256", "proof": proof })).into_response(),
        None => json_error_response(
            StatusCode::BAD_REQUEST,
            ErrorCode::InvalidSchema,
            "nonce must be 32..=128 hex characters",
        ),
    }
}

async fn get_midi_ports_handler(State(state): State<HubState>, headers: HeaderMap) -> Response {
    if let Err(resp) = require_bearer_auth(&headers, &state.token) {
        return resp;
    }
    let midi = state.midi.clone();
    let (inputs, outputs) = tokio::task::spawn_blocking(move || midi.list_available_ports())
        .await
        .unwrap_or_default();
    Json(MidiPortsResponse {
        inputs,
        outputs,
        active_in: state.midi.hardware_in_port(),
        active_out: state.midi.hardware_out_port(),
        virtual_port: state.midi.virtual_port_name.clone(),
        mock_mode: state.midi.is_mock_mode(),
    })
    .into_response()
}

async fn get_hub_pairing_handler(State(state): State<HubState>, headers: HeaderMap) -> Response {
    if let Err(resp) = require_bearer_auth(&headers, &state.token) {
        return resp;
    }
    let (hub_id, bind_host, primary_inst) = {
        let g = lock_unpoisoned(&state.inner);
        let inst = g
            .slot_to_inst
            .get(&0)
            .cloned()
            .or_else(|| g.instruments.keys().next().cloned())
            .unwrap_or_else(|| "xl7".to_string());
        (g.hub_id.clone(), g.bind_host.clone(), inst)
    };
    let port = state.allowlist.port();
    let lan_hosts = state.allowlist.lan_hosts();
    let lan_enabled = bind_host == "0.0.0.0"
        || bind_host == "::"
        || (!bind_host.starts_with("127.") && bind_host != "::1" && bind_host != "localhost");
    let local_url = format!(
        "http://127.0.0.1:{port}/screen/{primary_inst}#token={}",
        state.token
    );
    let lan_urls = if lan_enabled {
        lan_hosts
            .iter()
            .map(|h| format!("http://{h}:{port}/screen/{primary_inst}#token={}", state.token))
            .collect()
    } else {
        Vec::new()
    };
    Json(HubPairingResponse {
        hub_id,
        bind_host,
        port,
        lan_enabled,
        lan_hosts,
        local_url,
        lan_urls,
    })
    .into_response()
}

async fn get_instruments(State(state): State<HubState>, headers: HeaderMap) -> Response {
    if let Err(resp) = require_bearer_auth(&headers, &state.token) {
        return resp;
    }
    let list: Vec<InstrumentStatusDto> = state
        .inner
        .lock()
        .map(|guard| {
            guard
                .instruments
                .values()
                .map(|inst| {
                    let active_presets = inst
                        .shadow
                        .active_presets
                        .iter()
                        .map(|(p, info)| (p.to_string(), info.clone()))
                        .collect();
                    let mut daw_owners: BTreeMap<String, DawOwnerInfo> = inst
                        .shadow
                        .daw_ownership
                        .iter()
                        .map(|(p, info)| (p.to_string(), info.clone()))
                        .collect();
                    if let Some(m) = &inst.shadow.multi_owner {
                        daw_owners.insert(
                            "0".to_string(),
                            DawOwnerInfo {
                                client_id: m.client_id.clone(),
                                label: m.label.clone(),
                                project_key: Some(m.project_key.clone()),
                            },
                        );
                    }
                    InstrumentStatusDto {
                        inst_id: inst.inst_id.clone(),
                        inst_slot: inst.inst_slot,
                        profile_id: inst.profile.meta.id.clone(),
                        schema_hash: inst.compiled_schema.schema_hash.clone(),
                        display_name: inst.display_name.clone(),
                        online: inst.online,
                        two_way: inst.profile.capabilities.two_way,
                        confirmed: inst.shadow.confirmed,
                        active_presets,
                        last_hw_activity_ms: inst.last_hw_activity_ms,
                        daw_owners,
                        readiness: inst.profile.readiness(),
                        parameter_count: inst.compiled_schema.parameters.len(),
                    }
                })
                .collect()
        })
        .unwrap_or_default();
    Json(list).into_response()
}

async fn get_instrument_schema(
    State(state): State<HubState>,
    headers: HeaderMap,
    AxumPath(inst_id): AxumPath<String>,
) -> Response {
    if let Err(resp) = require_bearer_auth(&headers, &state.token) {
        return resp;
    }
    let schema = state
        .inner
        .lock()
        .ok()
        .and_then(|g| g.instruments.get(&inst_id).map(|i| i.compiled_schema.clone()));
    match schema {
        Some(s) => Json(s).into_response(),
        None => json_error_response(
            StatusCode::NOT_FOUND,
            ErrorCode::UnknownInstrument,
            format!("unknown instrument '{inst_id}'"),
        ),
    }
}

fn resolve_panels_dir(ui_dir: &Path) -> Option<PathBuf> {
    if let Some(parent) = ui_dir.parent() {
        let candidate = parent.join("panels");
        if candidate.is_dir() {
            return Some(candidate);
        }
    }
    let fallback = PathBuf::from("panels");
    if fallback.is_dir() {
        return Some(fallback);
    }
    None
}

fn build_panel_discovery_entry(spec: &PanelSpec, raw_yaml: &str) -> serde_json::Value {
    let panel_json = serde_json::to_value(spec).unwrap_or_default();
    let mut out = panel_json.clone();
    if let Some(obj) = out.as_object_mut() {
        obj.insert("yaml".into(), serde_json::json!(raw_yaml));
        obj.insert("panel".into(), panel_json);
    }
    out
}

fn load_disk_panel_entries(ui_dir: &Path) -> Vec<(PanelSpec, String)> {
    let Some(panels_dir) = resolve_panels_dir(ui_dir) else {
        return Vec::new();
    };
    let Ok(entries) = std::fs::read_dir(&panels_dir) else {
        return Vec::new();
    };
    let mut paths: Vec<PathBuf> = entries
        .flatten()
        .map(|e| e.path())
        .filter(|p| {
            p.is_file()
                && p.file_name()
                    .and_then(|n| n.to_str())
                    .is_some_and(|n| n.ends_with(".panel.yaml"))
        })
        .collect();
    paths.sort();

    let mut out = Vec::with_capacity(paths.len());
    for path in paths {
        let Ok(raw_yaml) = std::fs::read_to_string(&path) else {
            continue;
        };
        let Ok(spec) = PanelSpec::load_from_str(&raw_yaml, &path.display().to_string()) else {
            continue;
        };
        out.push((spec, raw_yaml));
    }
    out
}

async fn get_all_panels_handler(State(state): State<HubState>, headers: HeaderMap) -> Response {
    if let Err(resp) = require_bearer_auth(&headers, &state.token) {
        return resp;
    }
    let ui_dir = state.ui_dir.clone();
    let list: Vec<serde_json::Value> = tokio::task::spawn_blocking(move || {
        load_disk_panel_entries(&ui_dir)
            .into_iter()
            .map(|(spec, raw_yaml)| build_panel_discovery_entry(&spec, &raw_yaml))
            .collect()
    })
    .await
    .unwrap_or_default();
    Json(list).into_response()
}

async fn get_instrument_primary_panel_handler(
    State(state): State<HubState>,
    headers: HeaderMap,
    AxumPath(inst_id): AxumPath<String>,
) -> Response {
    if let Err(resp) = require_bearer_auth(&headers, &state.token) {
        return resp;
    }
    let profile_id = {
        let guard = lock_unpoisoned(&state.inner);
        let Some(inst) = guard.instruments.get(&inst_id) else {
            return json_error_response(
                StatusCode::NOT_FOUND,
                ErrorCode::UnknownInstrument,
                format!("unknown instrument '{inst_id}'"),
            );
        };
        inst.profile.meta.id.clone()
    };

    let ui_dir = state.ui_dir.clone();
    let target_profile_id = profile_id.clone();
    let mut candidates: Vec<(PanelSpec, String)> = tokio::task::spawn_blocking(move || {
        load_disk_panel_entries(&ui_dir)
            .into_iter()
            .filter(|(spec, _)| spec.profile_id == target_profile_id)
            .collect()
    })
    .await
    .unwrap_or_default();

    // Prefer primary `.hardware` faceplates over `.twister_companion` companion panels.
    candidates.sort_by_key(|(spec, _)| {
        let is_companion = spec.id.contains("companion");
        let is_hardware = spec.id.ends_with(".hardware");
        (is_companion, !is_hardware, spec.id.clone())
    });

    if let Some((spec, raw_yaml)) = candidates.into_iter().next() {
        let mut entry = build_panel_discovery_entry(&spec, &raw_yaml);
        if let Some(obj) = entry.as_object_mut() {
            obj.insert("inst_id".into(), serde_json::json!(inst_id));
        }
        return Json(entry).into_response();
    }

    json_error_response(
        StatusCode::NOT_FOUND,
        ErrorCode::InvalidSchema,
        format!("no panel found for instrument '{inst_id}' (profile '{profile_id}')"),
    )
}

async fn get_instrument_panels(
    State(state): State<HubState>,
    headers: HeaderMap,
    AxumPath(inst_id): AxumPath<String>,
) -> Response {
    if let Err(resp) = require_bearer_auth(&headers, &state.token) {
        return resp;
    }
    let (profile_id, profile_opt, ui_views) = {
        let guard = lock_unpoisoned(&state.inner);
        let Some(inst) = guard.instruments.get(&inst_id) else {
            return json_error_response(
                StatusCode::NOT_FOUND,
                ErrorCode::UnknownInstrument,
                format!("unknown instrument '{inst_id}'"),
            );
        };
        let views = guard.db.list_ui_views().unwrap_or_default();
        (inst.profile.meta.id.clone(), inst.profile.clone(), views)
    };

    // 1. Load official panels/*.panel.yaml matching profile_id off the async worker.
    let ui_dir_cl = state.ui_dir.clone();
    let profile_for_scan = profile_opt.clone();
    let profile_id_scan = profile_id.clone();
    let (mut ordered_ids, mut by_id, official_ids) =
        tokio::task::spawn_blocking(move || {
            let mut ordered_ids: Vec<String> = Vec::new();
            let mut by_id: BTreeMap<String, serde_json::Value> = BTreeMap::new();
            let mut official_ids: BTreeSet<String> = BTreeSet::new();

            if let Some(panels_dir) = resolve_panels_dir(&ui_dir_cl)
                && let Ok(entries) = std::fs::read_dir(&panels_dir)
            {
                let mut paths: Vec<PathBuf> = entries
                    .flatten()
                    .map(|e| e.path())
                    .filter(|p| {
                        p.is_file()
                            && p.file_name()
                                .and_then(|n| n.to_str())
                                .is_some_and(|n| n.ends_with(".panel.yaml"))
                    })
                    .collect();
                paths.sort();

                for path in paths {
                    let Ok(spec) = PanelSpec::load_from_path(&path) else {
                        continue;
                    };
                    if spec.profile_id != profile_id_scan {
                        continue;
                    }
                    let report = validate_panel(&spec, Some(&profile_for_scan));
                    if let Ok(mut val) = serde_json::to_value(&spec) {
                        if let Some(obj) = val.as_object_mut() {
                            obj.insert("_source".into(), serde_json::json!("panel_file"));
                            obj.insert(
                                "_validation".into(),
                                serde_json::to_value(&report).unwrap_or_default(),
                            );
                        }
                        let pid = spec.id;
                        official_ids.insert(pid.clone());
                        if !by_id.contains_key(&pid) {
                            ordered_ids.push(pid.clone());
                        }
                        by_id.insert(pid, val);
                    }
                }
            }
            (ordered_ids, by_id, official_ids)
        })
        .await
        .unwrap_or_default();

    // 2. Merge SQLite ui_views targeting profile_id, inst_id, or "*".
    //    Non-builtin user views override official .panel.yaml entries sharing the same id.
    for view in ui_views {
        if view.view_id.starts_with("__meta.") {
            continue;
        }
        let targets: Vec<String> = serde_json::from_str(&view.targets_json).unwrap_or_default();
        let matches = targets
            .iter()
            .any(|t| t == "*" || t == &profile_id || t == &inst_id);
        if !matches {
            continue;
        }
        let Ok(mut spec) = serde_json::from_str::<PanelSpec>(&view.view_json) else {
            continue;
        };
        if spec.id.is_empty() {
            spec.id = view.view_id.clone();
        }
        if spec.id.starts_with("__meta.") {
            continue;
        }
        if spec.name.is_empty() {
            spec.name = view.name.clone();
        }
        if spec.profile_id.is_empty() {
            spec.profile_id = profile_id.clone();
        }
        let panel_id = spec.id.clone();
        let has_official = official_ids.contains(&panel_id);
        // Only override an official file when the ui_view is a non-builtin user panel.
        if has_official && view.is_builtin {
            continue;
        }
        let report = validate_panel(&spec, Some(&profile_opt));
        let Ok(mut val) = serde_json::to_value(&spec) else {
            continue;
        };
        if let Some(obj) = val.as_object_mut() {
            obj.insert("_source".into(), serde_json::json!("ui_view"));
            obj.insert("has_official_base".into(), serde_json::json!(has_official));
            obj.insert("is_builtin".into(), serde_json::json!(view.is_builtin));
            if let Ok(vjson) = serde_json::to_value(&report) {
                obj.insert("_validation".into(), vjson);
            }
        }
        if !by_id.contains_key(&panel_id) {
            ordered_ids.push(panel_id.clone());
        }
        by_id.insert(panel_id, val);
    }

    let panels: Vec<serde_json::Value> = ordered_ids
        .into_iter()
        .filter_map(|id| by_id.remove(&id))
        .collect();

    Json(serde_json::json!({
        "inst_id": inst_id,
        "profile_id": profile_id,
        "panels": panels,
    }))
    .into_response()
}

/// Whether an official `panels/*.panel.yaml` exists for this panel id and profile. Reads the
/// panels directory and parses each file, so callers must not hold the Hub lock.
fn official_panel_file_exists(ui_dir: &Path, panel_id: &str, profile_id: &str) -> bool {
    resolve_panels_dir(ui_dir)
        .and_then(|dir| std::fs::read_dir(dir).ok())
        .is_some_and(|entries| {
            entries.flatten().any(|e| {
                let p = e.path();
                p.is_file()
                    && p.file_name()
                        .and_then(|n| n.to_str())
                        .is_some_and(|n| n.ends_with(".panel.yaml"))
                    && PanelSpec::load_from_path(&p)
                        .is_ok_and(|s| s.id == panel_id && s.profile_id == profile_id)
            })
        })
}

async fn put_instrument_panel(
    State(state): State<HubState>,
    headers: HeaderMap,
    AxumPath((inst_id, panel_id)): AxumPath<(String, String)>,
    Json(body): Json<serde_json::Value>,
) -> Response {
    if let Err(resp) = require_bearer_auth(&headers, &state.token) {
        return resp;
    }
    if panel_id.trim().starts_with("__meta.") {
        return json_error_response(
            StatusCode::BAD_REQUEST,
            ErrorCode::InvalidSchema,
            "reserved __meta.* view IDs cannot be modified via /panels",
        );
    }

    // Accept either raw PanelSpec JSON OR `{ "panel": PanelSpec, "set_default"?: bool }`.
    let (panel_raw, set_default) = match body.get("panel") {
        Some(inner) => (
            inner.clone(),
            body.get("set_default").and_then(|v| v.as_bool()).unwrap_or(false),
        ),
        None => (body, false),
    };

    let spec: PanelSpec = match serde_json::from_value(panel_raw) {
        Ok(s) => s,
        Err(e) => {
            return (
                StatusCode::BAD_REQUEST,
                Json(serde_json::json!({
                    "error": "invalid_panel",
                    "message": format!("failed to parse PanelSpec: {e}")
                })),
            )
                .into_response();
        }
    };

    // The Hub-wide lock is shared with the 2 ms MUX pump, MIDI input and every WebSocket frame,
    // so it is held only for the two short in-memory/SQLite steps below. Validation, JSON
    // serialization and the panels-directory scan (disk I/O plus one YAML parse per file) all run
    // without it.
    let (profile, display_name, device_id) = {
        let guard = lock_unpoisoned(&state.inner);
        let Some(inst) = guard.instruments.get(&inst_id) else {
            return json_error_response(
                StatusCode::NOT_FOUND,
                ErrorCode::UnknownInstrument,
                format!("unknown instrument '{inst_id}'"),
            );
        };
        (inst.profile.clone(), inst.display_name.clone(), inst.device_id)
    };
    let profile_id = profile.meta.id.clone();

    if spec.id.starts_with("__meta.") {
        return json_error_response(
            StatusCode::BAD_REQUEST,
            ErrorCode::InvalidSchema,
            "reserved __meta.* view IDs cannot be modified via /panels",
        );
    }

    if spec.id != panel_id {
        return (
            StatusCode::BAD_REQUEST,
            Json(serde_json::json!({
                "error": "invalid_panel",
                "message": format!("panel.id '{}' does not match URL panel_id '{panel_id}'", spec.id)
            })),
        )
            .into_response();
    }
    if spec.profile_id != profile_id {
        return (
            StatusCode::BAD_REQUEST,
            Json(serde_json::json!({
                "error": "invalid_panel",
                "message": format!("panel.profile_id '{}' does not match instrument profile '{profile_id}'", spec.profile_id)
            })),
        )
            .into_response();
    }

    let report = validate_panel(&spec, Some(&profile));
    if !report.ok {
        return (
            StatusCode::BAD_REQUEST,
            Json(serde_json::json!({
                "error": "invalid_panel",
                "validation": report
            })),
        )
            .into_response();
    }

    let view_json = match serde_json::to_string(&spec) {
        Ok(s) => s,
        Err(e) => return json_error_response(StatusCode::INTERNAL_SERVER_ERROR, ErrorCode::InternalError, e.to_string()),
    };
    let targets_json = match serde_json::to_string(&vec![profile_id.clone(), inst_id.clone()]) {
        Ok(s) => s,
        Err(e) => return json_error_response(StatusCode::INTERNAL_SERVER_ERROR, ErrorCode::InternalError, e.to_string()),
    };
    let rec = patchscreen_engine::UiViewRecord {
        view_id: panel_id.clone(),
        name: spec.name.clone(),
        targets_json,
        view_json,
        is_builtin: false,
        updated_at: now_epoch_ms() as i64,
    };

    // Disk scan off the async workers and outside the lock.
    let has_official_base = {
        let ui_dir = state.ui_dir.clone();
        let scan_panel_id = panel_id.clone();
        let scan_profile_id = profile_id.clone();
        tokio::task::spawn_blocking(move || {
            official_panel_file_exists(&ui_dir, &scan_panel_id, &scan_profile_id)
        })
        .await
        .unwrap_or(false)
    };

    {
        let guard = lock_unpoisoned(&state.inner);
        // The instrument may have been removed or re-profiled while the lock was released.
        if !guard
            .instruments
            .get(&inst_id)
            .is_some_and(|inst| inst.profile.meta.id == profile_id)
        {
            return json_error_response(
                StatusCode::NOT_FOUND,
                ErrorCode::UnknownInstrument,
                format!("unknown instrument '{inst_id}'"),
            );
        }
        // HUB-10: refuse overwriting a builtin view or another instrument's panel.
        if let Ok(Some(existing)) = guard.db.get_ui_view(&panel_id) {
            if existing.is_builtin {
                return json_error_response(
                    StatusCode::FORBIDDEN,
                    ErrorCode::InvalidSchema,
                    format!("builtin panel '{panel_id}' cannot be overwritten via /panels"),
                );
            }
            let existing_targets: Vec<String> =
                serde_json::from_str(&existing.targets_json).unwrap_or_default();
            let belongs = existing_targets
                .iter()
                .any(|t| t == "*" || t == &inst_id || t == &profile_id);
            if !belongs {
                return json_error_response(
                    StatusCode::FORBIDDEN,
                    ErrorCode::InvalidSchema,
                    format!("panel '{panel_id}' belongs to another instrument"),
                );
            }
        }
        if let Err(e) = guard.db.upsert_ui_view(&rec) {
            return engine_err_response(e);
        }

        if set_default
            && let Ok(mut settings) = guard.db.get_settings(
                &inst_id,
                &profile_id,
                &display_name,
                device_id,
                profile.capabilities.packet_delay_ms.default,
            )
        {
            settings.default_view_id = Some(panel_id.clone());
            let _ = guard.db.put_settings(&profile_id, &settings);
        }
    }

    let mut panel_val = serde_json::to_value(&spec).unwrap_or_else(|_| serde_json::json!({}));
    if let Some(obj) = panel_val.as_object_mut() {
        obj.insert("_source".into(), serde_json::json!("ui_view"));
        obj.insert("has_official_base".into(), serde_json::json!(has_official_base));
        obj.insert("_validation".into(), serde_json::to_value(&report).unwrap_or_default());
    }

    Json(serde_json::json!({
        "saved": true,
        "panel": panel_val,
        "validation": report,
    }))
    .into_response()
}

async fn delete_instrument_panel(
    State(state): State<HubState>,
    headers: HeaderMap,
    AxumPath((inst_id, panel_id)): AxumPath<(String, String)>,
) -> Response {
    if let Err(resp) = require_bearer_auth(&headers, &state.token) {
        return resp;
    }
    if panel_id.trim().starts_with("__meta.") {
        return json_error_response(
            StatusCode::BAD_REQUEST,
            ErrorCode::InvalidSchema,
            "reserved __meta.* view IDs cannot be deleted via /panels",
        );
    }
    let guard = lock_unpoisoned(&state.inner);
    let Some(inst) = guard.instruments.get(&inst_id) else {
        return json_error_response(
            StatusCode::NOT_FOUND,
            ErrorCode::UnknownInstrument,
            format!("unknown instrument '{inst_id}'"),
        );
    };
    let profile_id = &inst.profile.meta.id;
    let existing = match guard.db.get_ui_view(&panel_id) {
        Ok(Some(v)) => v,
        Ok(None) => {
            return json_error_response(
                StatusCode::NOT_FOUND,
                ErrorCode::InvalidSchema,
                format!("user panel '{panel_id}' not found"),
            );
        }
        Err(e) => return engine_err_response(e),
    };
    let targets: Vec<String> = serde_json::from_str(&existing.targets_json).unwrap_or_default();
    let belongs = targets
        .iter()
        .any(|t| t == "*" || t == &inst_id || t == profile_id);
    if !belongs {
        return json_error_response(
            StatusCode::NOT_FOUND,
            ErrorCode::InvalidSchema,
            format!("user panel '{panel_id}' does not belong to instrument '{inst_id}'"),
        );
    }
    match guard.db.delete_ui_view(&panel_id) {
        Ok(true) => Json(serde_json::json!({
            "deleted": true,
            "panel_id": panel_id,
        }))
        .into_response(),
        Ok(false) => json_error_response(
            StatusCode::NOT_FOUND,
            ErrorCode::InvalidSchema,
            format!("user panel '{panel_id}' not found"),
        ),
        Err(e) => engine_err_response(e),
    }
}

async fn get_uis(State(state): State<HubState>, headers: HeaderMap) -> Response {
    if let Err(resp) = require_bearer_auth(&headers, &state.token) {
        return resp;
    }
    let bundle_hash = state
        .inner
        .lock()
        .map(|g| g.ui_bundle_hash.clone())
        .unwrap_or_default();
    let uis = vec![UiPackageDto {
        ui_id: "patchscreen.default_shell".to_string(),
        name: "PatchScreen Default Utility Shell".to_string(),
        targets: vec!["*".to_string()],
        form_factors: vec![
            "desktop".to_string(),
            "tablet".to_string(),
            "compact".to_string(),
        ],
        entry_url: "/screen/follow".to_string(),
        bundle_hash,
    }];
    Json(uis).into_response()
}

// ---------------------------------------------------------------------------
// Software Library, Settings, Configs, Export/Import & HW Storage REST API
// ---------------------------------------------------------------------------

fn engine_err_response(err: EngineError) -> Response {
    let status = match &err {
        EngineError::HardwareWriteDisabled
        | EngineError::BroadcastIdRefused
        | EngineError::SlotReadOnly { .. }
        | EngineError::SlotReserved { .. }
        | EngineError::ReadonlyConfig(_)
        | EngineError::FlashWriteDenied
        | EngineError::NonUserSlotRefused
        | EngineError::Storage(patchscreen_core::storage::StorageError::SlotReadOnly { .. })
        | EngineError::Storage(patchscreen_core::storage::StorageError::SlotReserved { .. })
        | EngineError::Storage(patchscreen_core::storage::StorageError::BroadcastIdRefused) => {
            StatusCode::FORBIDDEN
        }
        EngineError::NotFound(_) | EngineError::UnknownBank(_) => StatusCode::NOT_FOUND,
        EngineError::Validation(_)
        | EngineError::ValueOutOfRange { .. }
        | EngineError::StorageUnsupported(_)
        | EngineError::Storage(patchscreen_core::storage::StorageError::Unsupported(_))
        | EngineError::Storage(patchscreen_core::storage::StorageError::SlotOutOfRange { .. }) => {
            StatusCode::BAD_REQUEST
        }
        EngineError::TransferFailed(_) => StatusCode::BAD_GATEWAY,
        _ => StatusCode::INTERNAL_SERVER_ERROR,
    };
    json_error_response(status, err.error_code(), err.to_string())
}

#[derive(Debug, Default, Deserialize)]
struct PatchListQuery {
    #[serde(default)]
    q: Option<String>,
    #[serde(default)]
    tag: Option<String>,
}

async fn list_patches_handler(
    State(state): State<HubState>,
    headers: HeaderMap,
    AxumPath(inst_id): AxumPath<String>,
    Query(query): Query<PatchListQuery>,
) -> Response {
    if let Err(resp) = require_bearer_auth(&headers, &state.token) {
        return resp;
    }
    let Ok(guard) = state.inner.lock() else {
        return json_error_response(
            StatusCode::INTERNAL_SERVER_ERROR,
            ErrorCode::InternalError,
            "state lock poisoned",
        );
    };
    let Some(inst) = guard.instruments.get(&inst_id) else {
        return json_error_response(
            StatusCode::NOT_FOUND,
            ErrorCode::UnknownInstrument,
            format!("unknown instrument '{inst_id}'"),
        );
    };
    match guard.db.list_patches(
        &inst_id,
        &inst.profile.meta.id,
        query.q.as_deref(),
        query.tag.as_deref(),
    ) {
        Ok(patches) => Json(serde_json::json!({ "patches": patches })).into_response(),
        Err(e) => engine_err_response(e),
    }
}

async fn save_patch_handler(
    State(state): State<HubState>,
    headers: HeaderMap,
    AxumPath(inst_id): AxumPath<String>,
    Json(input): Json<UpsertPatchInput>,
) -> Response {
    if let Err(resp) = require_bearer_auth(&headers, &state.token) {
        return resp;
    }
    let Ok(guard) = state.inner.lock() else {
        return json_error_response(
            StatusCode::INTERNAL_SERVER_ERROR,
            ErrorCode::InternalError,
            "state lock poisoned",
        );
    };
    let Some(inst) = guard.instruments.get(&inst_id) else {
        return json_error_response(
            StatusCode::NOT_FOUND,
            ErrorCode::UnknownInstrument,
            format!("unknown instrument '{inst_id}'"),
        );
    };
    match guard.db.upsert_patch(&inst_id, &inst.profile.meta.id, &input) {
        Ok(patch) => Json(serde_json::json!({ "patch": patch })).into_response(),
        Err(e) => engine_err_response(e),
    }
}

async fn get_patch_handler(
    State(state): State<HubState>,
    headers: HeaderMap,
    AxumPath((inst_id, preset_id)): AxumPath<(String, String)>,
) -> Response {
    if let Err(resp) = require_bearer_auth(&headers, &state.token) {
        return resp;
    }
    let guard = lock_unpoisoned(&state.inner);
    let Some(inst) = guard.instruments.get(&inst_id) else {
        return json_error_response(
            StatusCode::NOT_FOUND,
            ErrorCode::UnknownInstrument,
            format!("unknown instrument '{inst_id}'"),
        );
    };
    match guard
        .db
        .get_patch_for_profile(&inst_id, &inst.profile.meta.id, &preset_id)
    {
        Ok(Some(patch)) => Json(serde_json::json!({ "patch": patch })).into_response(),
        Ok(None) => json_error_response(
            StatusCode::NOT_FOUND,
            ErrorCode::InvalidSchema,
            format!("patch '{preset_id}' not found"),
        ),
        Err(e) => engine_err_response(e),
    }
}

async fn delete_patch_handler(
    State(state): State<HubState>,
    headers: HeaderMap,
    AxumPath((inst_id, preset_id)): AxumPath<(String, String)>,
) -> Response {
    if let Err(resp) = require_bearer_auth(&headers, &state.token) {
        return resp;
    }
    let guard = lock_unpoisoned(&state.inner);
    let Some(inst) = guard.instruments.get(&inst_id) else {
        return json_error_response(
            StatusCode::NOT_FOUND,
            ErrorCode::UnknownInstrument,
            format!("unknown instrument '{inst_id}'"),
        );
    };
    match guard
        .db
        .delete_patch_for_profile(&inst.profile.meta.id, &preset_id)
    {
        Ok(true) => Json(serde_json::json!({ "deleted": true })).into_response(),
        Ok(false) => json_error_response(
            StatusCode::NOT_FOUND,
            ErrorCode::InvalidSchema,
            format!("patch '{preset_id}' not found"),
        ),
        Err(e) => engine_err_response(e),
    }
}

async fn get_settings_handler(
    State(state): State<HubState>,
    headers: HeaderMap,
    AxumPath(inst_id): AxumPath<String>,
) -> Response {
    if let Err(resp) = require_bearer_auth(&headers, &state.token) {
        return resp;
    }
    let Ok(guard) = state.inner.lock() else {
        return json_error_response(
            StatusCode::INTERNAL_SERVER_ERROR,
            ErrorCode::InternalError,
            "state lock poisoned",
        );
    };
    let Some(inst) = guard.instruments.get(&inst_id) else {
        return json_error_response(
            StatusCode::NOT_FOUND,
            ErrorCode::UnknownInstrument,
            format!("unknown instrument '{inst_id}'"),
        );
    };
    match guard.db.get_settings(
        &inst_id,
        &inst.profile.meta.id,
        &inst.display_name,
        inst.device_id,
        inst.profile.capabilities.packet_delay_ms.default,
    ) {
        Ok(settings) => Json(settings).into_response(),
        Err(e) => engine_err_response(e),
    }
}

async fn put_settings_handler(
    State(state): State<HubState>,
    headers: HeaderMap,
    AxumPath(inst_id): AxumPath<String>,
    Json(body): Json<serde_json::Value>,
) -> Response {
    if let Err(resp) = require_bearer_auth(&headers, &state.token) {
        return resp;
    }
    let ports_a_changed =
        body.get("midi_in_port").is_some() || body.get("midi_out_port").is_some();
    let ports_changed = ports_a_changed || body.get("midi_out_port_b").is_some();

    let (saved, is_primary) = {
        let mut guard = lock_unpoisoned(&state.inner);
        let Some((prof_id, display_name, dev_id, default_delay, delay_min, delay_max, inst_slot)) =
            guard.instruments.get(&inst_id).map(|i| {
                (
                    i.profile.meta.id.clone(),
                    i.display_name.clone(),
                    i.device_id,
                    i.profile.capabilities.packet_delay_ms.default,
                    i.profile.capabilities.packet_delay_ms.min,
                    i.profile.capabilities.packet_delay_ms.max,
                    i.inst_slot,
                )
            })
        else {
            return json_error_response(
                StatusCode::NOT_FOUND,
                ErrorCode::UnknownInstrument,
                format!("unknown instrument '{inst_id}'"),
            );
        };

        let current = match guard
            .db
            .get_settings(&inst_id, &prof_id, &display_name, dev_id, default_delay)
        {
            Ok(s) => s,
            Err(e) => return engine_err_response(e),
        };

        let mut merged = serde_json::to_value(&current).unwrap_or_else(|_| serde_json::json!({}));
        if let (Some(dst), Some(src)) = (merged.as_object_mut(), body.as_object()) {
            for (k, v) in src {
                dst.insert(k.clone(), v.clone());
            }
            dst.insert("inst_id".into(), serde_json::json!(inst_id));
        }
        let mut next: SettingsDto = match serde_json::from_value(merged) {
            Ok(s) => s,
            Err(e) => {
                return json_error_response(
                    StatusCode::BAD_REQUEST,
                    ErrorCode::ValueOutOfRange,
                    format!("invalid settings payload: {e}"),
                );
            }
        };
        // HUB-03: clamp packet_delay_ms to profile bounds.
        next.packet_delay_ms = next.packet_delay_ms.clamp(delay_min, delay_max);

        let saved = match guard.db.put_settings(&prof_id, &next) {
            Ok(saved) => {
                if let Some(inst) = guard.instruments.get_mut(&inst_id) {
                    let dev_changed = inst.device_id != saved.sysex_device_id;
                    inst.device_id = saved.sysex_device_id;
                    inst.display_name = saved.display_name.clone();
                    inst.mux.set_q2_packet_delay_ms(saved.packet_delay_ms);
                    if dev_changed || ports_changed {
                        inst.mux.reset_running_status();
                        inst.mux.reset_tx_context(None);
                        inst.shadow
                            .reset_contexts_on_reconnect(inst.profile.capabilities.two_way);
                        inst.last_mux_status = None;
                    }
                }
                saved
            }
            Err(e) => return engine_err_response(e),
        };
        (saved, inst_slot == 0)
    };

    if is_primary {
        state
            .midi
            .set_soft_thru_mode(parse_soft_thru_mode(&saved.soft_thru));
    }

    if ports_changed {
        if is_primary && ports_a_changed {
            state.midi.rebind_hardware_ports(
                saved.midi_in_port.as_deref(),
                saved.midi_out_port.as_deref(),
            );
        }
        state.port_pool.configure_instrument_ports(
            &inst_id,
            saved.midi_in_port.as_deref(),
            saved.midi_out_port.as_deref(),
            saved.midi_out_port_b.as_deref(),
        );
    }

    let port_snap = state.port_pool.instrument_ports(&inst_id);
    Json(serde_json::json!({
        "settings": saved,
        "active_midi_in": state.midi.hardware_in_port(),
        "active_midi_out": state.midi.hardware_out_port(),
        "active_midi_out_b": port_snap.midi_out_port_b,
        "port_b_live": port_snap.port_b_live,
        "midi_mock_mode": state.midi.is_mock_mode(),
    }))
    .into_response()
}

async fn list_configs_handler(
    State(state): State<HubState>,
    headers: HeaderMap,
    AxumPath(inst_id): AxumPath<String>,
) -> Response {
    if let Err(resp) = require_bearer_auth(&headers, &state.token) {
        return resp;
    }
    let Ok(guard) = state.inner.lock() else {
        return json_error_response(
            StatusCode::INTERNAL_SERVER_ERROR,
            ErrorCode::InternalError,
            "state lock poisoned",
        );
    };
    if !guard.instruments.contains_key(&inst_id) {
        return json_error_response(
            StatusCode::NOT_FOUND,
            ErrorCode::UnknownInstrument,
            format!("unknown instrument '{inst_id}'"),
        );
    }
    match guard.db.list_configs(Some(&inst_id)) {
        Ok(configs) => Json(serde_json::json!({ "configs": configs })).into_response(),
        Err(e) => engine_err_response(e),
    }
}

#[derive(Debug, Deserialize)]
struct SaveConfigBody {
    #[serde(default)]
    config_id: Option<String>,
    name: String,
    #[serde(default)]
    kind: Option<String>,
    #[serde(default)]
    owner_project_key: Option<String>,
    #[serde(default)]
    readonly: bool,
    #[serde(default)]
    part_scope: Option<String>,
    #[serde(default)]
    view_id: Option<String>,
    #[serde(default)]
    state_json: Option<String>,
    #[serde(default)]
    state: Option<serde_json::Value>,
    #[serde(default)]
    notes: Option<String>,
}

async fn save_config_handler(
    State(state): State<HubState>,
    headers: HeaderMap,
    AxumPath(inst_id): AxumPath<String>,
    Json(body): Json<SaveConfigBody>,
) -> Response {
    if let Err(resp) = require_bearer_auth(&headers, &state.token) {
        return resp;
    }
    let kind = body
        .kind
        .unwrap_or_else(|| "snapshot".into())
        .trim()
        .to_ascii_lowercase();
    if kind.is_empty() {
        return json_error_response(
            StatusCode::BAD_REQUEST,
            ErrorCode::InvalidSchema,
            "config kind must not be empty",
        );
    }
    if kind == "daw_recall" {
        return json_error_response(
            StatusCode::FORBIDDEN,
            ErrorCode::RecallFailed,
            "daw_recall configs are immutable and cannot be created or modified via REST",
        );
    }
    let Ok(guard) = state.inner.lock() else {
        return json_error_response(
            StatusCode::INTERNAL_SERVER_ERROR,
            ErrorCode::InternalError,
            "state lock poisoned",
        );
    };
    if !guard.instruments.contains_key(&inst_id) {
        return json_error_response(
            StatusCode::NOT_FOUND,
            ErrorCode::UnknownInstrument,
            format!("unknown instrument '{inst_id}'"),
        );
    }
    let config_id = body
        .config_id
        .filter(|s| !s.trim().is_empty())
        .unwrap_or_else(|| format!("cfg-{inst_id}-{}", now_epoch_ms()));
    if let Ok(Some(existing)) = guard.db.get_config(&config_id) {
        if existing.inst_id != inst_id {
            return json_error_response(
                StatusCode::FORBIDDEN,
                ErrorCode::InvalidSchema,
                format!("saved config '{config_id}' belongs to another instrument"),
            );
        }
        if existing.readonly || existing.kind.trim().eq_ignore_ascii_case("daw_recall") {
            return json_error_response(
                StatusCode::FORBIDDEN,
                ErrorCode::RecallFailed,
                format!("saved config '{config_id}' is readonly (daw_recall)"),
            );
        }
    }
    let _ = body.readonly;
    let state_json = body
        .state_json
        .or_else(|| body.state.map(|v| v.to_string()))
        .unwrap_or_else(|| "{}".into());
    let rec = SavedConfigRecord {
        config_id,
        name: body.name,
        kind,
        owner_project_key: body.owner_project_key,
        readonly: false,
        inst_id,
        part_scope: body.part_scope.unwrap_or_else(|| "all".into()),
        view_id: body.view_id,
        state_json,
        notes: body.notes.unwrap_or_default(),
        updated_at: now_epoch_ms() as i64,
    };
    match guard.db.save_config(&rec) {
        Ok(()) => Json(serde_json::json!({ "config": rec })).into_response(),
        Err(e) => engine_err_response(e),
    }
}

async fn delete_config_handler(
    State(state): State<HubState>,
    headers: HeaderMap,
    AxumPath((inst_id, config_id)): AxumPath<(String, String)>,
) -> Response {
    if let Err(resp) = require_bearer_auth(&headers, &state.token) {
        return resp;
    }
    let guard = lock_unpoisoned(&state.inner);
    if !guard.instruments.contains_key(&inst_id) {
        return json_error_response(
            StatusCode::NOT_FOUND,
            ErrorCode::UnknownInstrument,
            format!("unknown instrument '{inst_id}'"),
        );
    }
    match guard.db.get_config(&config_id) {
        Ok(Some(existing)) if existing.inst_id != inst_id => {
            return json_error_response(
                StatusCode::NOT_FOUND,
                ErrorCode::InvalidSchema,
                format!("config '{config_id}' not found for instrument '{inst_id}'"),
            );
        }
        Ok(None) => {
            return json_error_response(
                StatusCode::NOT_FOUND,
                ErrorCode::InvalidSchema,
                format!("config '{config_id}' not found"),
            );
        }
        Err(e) => return engine_err_response(e),
        Ok(Some(_)) => {}
    }
    match guard.db.delete_config(&config_id) {
        Ok(true) => Json(serde_json::json!({ "deleted": true })).into_response(),
        Ok(false) => json_error_response(
            StatusCode::NOT_FOUND,
            ErrorCode::InvalidSchema,
            format!("config '{config_id}' not found"),
        ),
        Err(e) => engine_err_response(e),
    }
}

#[derive(Debug, Default, Deserialize)]
struct ExportQuery {
    #[serde(default)]
    inst_id: Option<String>,
}

async fn export_handler(
    State(state): State<HubState>,
    headers: HeaderMap,
    Query(query): Query<ExportQuery>,
) -> Response {
    if let Err(resp) = require_bearer_auth(&headers, &state.token) {
        return resp;
    }
    let Ok(guard) = state.inner.lock() else {
        return json_error_response(
            StatusCode::INTERNAL_SERVER_ERROR,
            ErrorCode::InternalError,
            "state lock poisoned",
        );
    };
    let inst_profile_id = query
        .inst_id
        .as_deref()
        .and_then(|id| guard.instruments.get(id).map(|i| i.profile.meta.id.clone()));
    match guard
        .db
        .export_bundle(query.inst_id.as_deref(), inst_profile_id.as_deref())
    {
        Ok(bundle) => Json(bundle).into_response(),
        Err(e) => engine_err_response(e),
    }
}

async fn import_handler(
    State(state): State<HubState>,
    headers: HeaderMap,
    Json(mut bundle): Json<BackupBundle>,
) -> Response {
    if let Err(resp) = require_bearer_auth(&headers, &state.token) {
        return resp;
    }

    // HUB-09: enforce explicit collection count caps outside `state.inner.lock()`.
    if bundle.patches.len() > MAX_IMPORT_PATCHES {
        return json_error_response(
            StatusCode::BAD_REQUEST,
            ErrorCode::ValueOutOfRange,
            format!(
                "import exceeds max patches ({} > {MAX_IMPORT_PATCHES})",
                bundle.patches.len()
            ),
        );
    }
    if bundle.configs.len() > MAX_IMPORT_CONFIGS {
        return json_error_response(
            StatusCode::BAD_REQUEST,
            ErrorCode::ValueOutOfRange,
            format!(
                "import exceeds max configs ({} > {MAX_IMPORT_CONFIGS})",
                bundle.configs.len()
            ),
        );
    }
    if bundle.views.len() > MAX_IMPORT_VIEWS {
        return json_error_response(
            StatusCode::BAD_REQUEST,
            ErrorCode::ValueOutOfRange,
            format!(
                "import exceeds max views ({} > {MAX_IMPORT_VIEWS})",
                bundle.views.len()
            ),
        );
    }
    if bundle.settings.len() > MAX_IMPORT_SETTINGS {
        return json_error_response(
            StatusCode::BAD_REQUEST,
            ErrorCode::ValueOutOfRange,
            format!(
                "import exceeds max settings ({} > {MAX_IMPORT_SETTINGS})",
                bundle.settings.len()
            ),
        );
    }

    // Snapshot loaded profiles outside the bulk validation step so `state.inner` stays unlocked.
    let (profiles_by_id, delay_bounds_by_inst): (BTreeMap<String, Profile>, BTreeMap<String, (u32, u32)>) = {
        let guard = lock_unpoisoned(&state.inner);
        let mut by_prof = BTreeMap::new();
        let mut bounds = BTreeMap::new();
        for (iid, inst) in &guard.instruments {
            by_prof
                .entry(inst.profile.meta.id.clone())
                .or_insert_with(|| inst.profile.clone());
            bounds.insert(
                iid.clone(),
                (
                    inst.profile.capabilities.packet_delay_ms.min,
                    inst.profile.capabilities.packet_delay_ms.max,
                ),
            );
        }
        (by_prof, bounds)
    };

    // HUB-09: validate every imported ui_view against PanelSpec + validate_panel OUTSIDE the lock.
    for v in &mut bundle.views {
        let trimmed_id = v.view_id.trim();
        if trimmed_id.is_empty() || trimmed_id.starts_with("__meta.") {
            return json_error_response(
                StatusCode::BAD_REQUEST,
                ErrorCode::InvalidSchema,
                format!("imported ui_view '{}' uses reserved or empty view_id", v.view_id),
            );
        }
        v.view_id = trimmed_id.to_string();
        v.is_builtin = false;
        let spec: PanelSpec = match serde_json::from_str(&v.view_json) {
            Ok(s) => s,
            Err(e) => {
                return json_error_response(
                    StatusCode::BAD_REQUEST,
                    ErrorCode::InvalidSchema,
                    format!("imported ui_view '{}' is not a valid PanelSpec: {e}", v.view_id),
                );
            }
        };
        if spec.id.trim().starts_with("__meta.") {
            return json_error_response(
                StatusCode::BAD_REQUEST,
                ErrorCode::InvalidSchema,
                format!("imported panel '{}' uses reserved __meta.* id", spec.id),
            );
        }
        if !spec.id.is_empty() && spec.id != v.view_id {
            return json_error_response(
                StatusCode::BAD_REQUEST,
                ErrorCode::InvalidSchema,
                format!(
                    "imported ui_view '{}' does not match panel.id '{}'",
                    v.view_id, spec.id
                ),
            );
        }
        let prof_ref = profiles_by_id.get(&spec.profile_id);
        let report = validate_panel(&spec, prof_ref);
        if !report.ok {
            return json_error_response(
                StatusCode::BAD_REQUEST,
                ErrorCode::InvalidSchema,
                format!(
                    "imported ui_view '{}' failed panel validation ({} error(s))",
                    v.view_id,
                    report.errors.len()
                ),
            );
        }
    }

    // HUB-03: drop settings for unknown instruments and clamp packet_delay_ms.
    bundle.settings.retain(|s| delay_bounds_by_inst.contains_key(&s.inst_id));
    for s in &mut bundle.settings {
        if let Some(&(min_d, max_d)) = delay_bounds_by_inst.get(&s.inst_id) {
            s.packet_delay_ms = s.packet_delay_ms.clamp(min_d, max_d);
        }
    }

    let (res, synced_ports, primary_soft_thru) = {
        let mut guard = lock_unpoisoned(&state.inner);
        // HUB-09: refuse overwriting any existing builtin ui_view row.
        for v in &bundle.views {
            if let Ok(Some(existing)) = guard.db.get_ui_view(&v.view_id)
                && existing.is_builtin
            {
                return json_error_response(
                    StatusCode::FORBIDDEN,
                    ErrorCode::InvalidSchema,
                    format!("imported ui_view '{}' cannot overwrite a builtin view", v.view_id),
                );
            }
        }

        // HUB-03: preserve existing local hardware-write opt-in flags (default false).
        for s in &mut bundle.settings {
            let (keep_exp, keep_tier2b) = guard
                .instruments
                .get(&s.inst_id)
                .and_then(|inst| {
                    guard
                        .db
                        .get_settings(
                            &inst.inst_id,
                            &inst.profile.meta.id,
                            &inst.display_name,
                            inst.device_id,
                            inst.profile.capabilities.packet_delay_ms.default,
                        )
                        .ok()
                })
                .map(|cur| (cur.experimental_hw_write, cur.tier2b_enabled))
                .unwrap_or((false, false));
            s.experimental_hw_write = keep_exp;
            s.tier2b_enabled = keep_tier2b;
        }

        let inst_profiles: BTreeMap<String, String> = guard
            .instruments
            .iter()
            .map(|(id, inst)| (id.clone(), inst.profile.meta.id.clone()))
            .collect();
        let res = match guard.db.import_bundle(&bundle, |inst_id| {
            inst_profiles
                .get(inst_id)
                .cloned()
                .unwrap_or_else(|| inst_id.to_string())
        }) {
            Ok(r) => r,
            Err(e) => return engine_err_response(e),
        };

        let mut synced = Vec::new();
        let mut soft_thru_opt = None;
        let HubInner {
            instruments, db, ..
        } = &mut *guard;
        for inst in instruments.values_mut() {
            if let Ok(s) = db.get_settings(
                &inst.inst_id,
                &inst.profile.meta.id,
                &inst.display_name,
                inst.device_id,
                inst.profile.capabilities.packet_delay_ms.default,
            ) {
                let clamped_delay = s.packet_delay_ms.clamp(
                    inst.profile.capabilities.packet_delay_ms.min,
                    inst.profile.capabilities.packet_delay_ms.max,
                );
                inst.device_id = s.sysex_device_id;
                inst.display_name = s.display_name.clone();
                inst.mux.set_q2_packet_delay_ms(clamped_delay);
                inst.mux.reset_running_status();
                inst.mux.reset_tx_context(None);
                inst.shadow
                    .reset_contexts_on_reconnect(inst.profile.capabilities.two_way);
                if inst.inst_slot == 0 {
                    soft_thru_opt = Some(parse_soft_thru_mode(&s.soft_thru));
                }
                synced.push((
                    inst.inst_id.clone(),
                    inst.inst_slot == 0,
                    s.midi_in_port,
                    s.midi_out_port,
                    s.midi_out_port_b,
                ));
            }
        }
        (res, synced, soft_thru_opt)
    };

    if let Some(mode) = primary_soft_thru {
        state.midi.set_soft_thru_mode(mode);
    }
    for (iid, is_primary, in_p, out_a, out_b) in synced_ports {
        if is_primary && (in_p.is_some() || out_a.is_some()) {
            state
                .midi
                .rebind_hardware_ports(in_p.as_deref(), out_a.as_deref());
        }
        state.port_pool.configure_instrument_ports(
            &iid,
            in_p.as_deref(),
            out_a.as_deref(),
            out_b.as_deref(),
        );
    }

    Json(res).into_response()
}

#[derive(Debug, Default, Deserialize)]
struct HwSlotsQuery {
    #[serde(default)]
    bank_id: Option<String>,
}

async fn hw_slots_handler(
    State(state): State<HubState>,
    headers: HeaderMap,
    AxumPath(inst_id): AxumPath<String>,
    Query(query): Query<HwSlotsQuery>,
) -> Response {
    if let Err(resp) = require_bearer_auth(&headers, &state.token) {
        return resp;
    }
    let Ok(guard) = state.inner.lock() else {
        return json_error_response(
            StatusCode::INTERNAL_SERVER_ERROR,
            ErrorCode::InternalError,
            "state lock poisoned",
        );
    };
    let Some(inst) = guard.instruments.get(&inst_id) else {
        return json_error_response(
            StatusCode::NOT_FOUND,
            ErrorCode::UnknownInstrument,
            format!("unknown instrument '{inst_id}'"),
        );
    };
    let settings = guard.db.get_settings(
        &inst_id,
        &inst.profile.meta.id,
        &inst.display_name,
        inst.device_id,
        inst.profile.capabilities.packet_delay_ms.default,
    );
    let experimental_hw_write_enabled = settings
        .map(|s| s.experimental_hw_write)
        .unwrap_or(false);

    let (storage_tier, verification, requires_memory_protect_off, banks, bank_media) =
        match &inst.compiled_schema.storage {
            Some(sum) => {
                let mut media = BTreeMap::new();
                for b in &sum.banks {
                    media.insert(b.id.clone(), b.medium);
                }
                (
                    sum.tier,
                    sum.verification,
                    sum.requires_memory_protect_off,
                    sum.banks.clone(),
                    media,
                )
            }
            None => (
                StorageTier::None,
                VerificationTier::Draft,
                false,
                Vec::new(),
                BTreeMap::new(),
            ),
        };

    let cached = match guard
        .db
        .list_hw_slots(&inst_id, query.bank_id.as_deref().filter(|s| !s.is_empty()))
    {
        Ok(rows) => rows,
        Err(e) => return engine_err_response(e),
    };
    let slots: Vec<HwSlotDto> = cached
        .into_iter()
        .map(|r| HwSlotDto {
            medium: bank_media
                .get(&r.bank_id)
                .copied()
                .unwrap_or(StorageMedium::Ram),
            bank_id: r.bank_id,
            slot: r.slot,
            name: r.name,
            category: r.category,
            writable: r.writable,
            reserved: r.reserved,
            linked_preset_id: None,
            last_scanned_at: Some(r.scanned_at),
        })
        .collect();

    Json(serde_json::json!({
        "storage_tier": storage_tier,
        "verification": verification,
        "experimental_hw_write_enabled": experimental_hw_write_enabled,
        "requires_memory_protect_off": requires_memory_protect_off,
        "banks": banks,
        "slots": slots,
    }))
    .into_response()
}

fn reset_instrument_after_sysex_locked(inst: &mut ManagedInstrument) {
    inst.mux.reset_running_status();
    inst.mux.reset_tx_context(None);
    inst.last_mux_status = None;
}

fn extract_storage_field_params(
    storage: &patchscreen_core::storage::StorageSpec,
    patch: &patchscreen_core::wire::PatchDto,
) -> BTreeMap<String, i32> {
    let mut out = BTreeMap::new();
    for field in &storage.field_map {
        if let Some(jv) = patch.params.get(&field.param_id) {
            if let Some(n) = jv.as_i64() {
                out.insert(field.param_id.clone(), n as i32);
            } else if let Some(b) = jv.as_bool() {
                out.insert(field.param_id.clone(), if b { 1 } else { 0 });
            }
        }
    }
    out
}

fn extract_bank_container_slot(
    storage: &patchscreen_core::storage::StorageSpec,
    bc: &patchscreen_core::storage::BankContainerDef,
    bank_unpacked: &[u8],
    slot: u16,
) -> Result<Vec<u8>, EngineError> {
    extract_container_slot(storage, bc, bank_unpacked, slot)
}

fn splice_bank_container_slot(
    storage: &patchscreen_core::storage::StorageSpec,
    bc: &patchscreen_core::storage::BankContainerDef,
    bank_unpacked: &[u8],
    slot: u16,
    slot_unpacked: &[u8],
) -> Result<Vec<u8>, EngineError> {
    splice_container_slot(storage, bc, bank_unpacked, slot, slot_unpacked)
}

fn now_iso_utc_approx() -> String {
    format!("unix_ms:{}", now_epoch_ms())
}

fn require_live_din_or_mock_mode(state: &HubState, inst_id: &str) -> Result<bool, Response> {
    let exists = lock_unpoisoned(&state.inner)
        .instruments
        .contains_key(inst_id);
    if !exists {
        return Err(json_error_response(
            StatusCode::NOT_FOUND,
            ErrorCode::UnknownInstrument,
            format!("unknown instrument '{inst_id}'"),
        ));
    }
    if state.midi.is_mock_mode() {
        Ok(false)
    } else if state.midi.has_bidirectional_din() {
        Ok(true)
    } else {
        Err(json_error_response(
            StatusCode::SERVICE_UNAVAILABLE,
            ErrorCode::HardwareOffline,
            "bidirectional 5-pin DIN MIDI In and Out ports must be connected for live hardware SysEx transfers",
        ))
    }
}

#[derive(Debug, Default, Deserialize)]
struct HwScanBody {
    #[serde(default)]
    bank_id: Option<String>,
    #[serde(default)]
    mode: Option<String>,
    #[serde(default)]
    max_slots: Option<u16>,
}

async fn hw_scan_handler(
    State(state): State<HubState>,
    headers: HeaderMap,
    AxumPath(inst_id): AxumPath<String>,
    Json(body): Json<HwScanBody>,
) -> Response {
    if let Err(resp) = require_bearer_auth(&headers, &state.token) {
        return resp;
    }
    let use_live_din = match require_live_din_or_mock_mode(&state, &inst_id) {
        Ok(v) => v,
        Err(resp) => return resp,
    };

    if use_live_din {
        let mode_str = body.mode.clone().unwrap_or_else(|| "names".to_string());
        let prep = {
            let guard = lock_unpoisoned(&state.inner);
            let Some(inst) = guard.instruments.get(&inst_id) else {
                return json_error_response(
                    StatusCode::NOT_FOUND,
                    ErrorCode::UnknownInstrument,
                    format!("unknown instrument '{inst_id}'"),
                );
            };
            let Some(storage) = inst
                .profile
                .storage
                .as_ref()
                .filter(|s| s.tier != StorageTier::None)
            else {
                return engine_err_response(EngineError::StorageUnsupported(
                    inst.profile.meta.id.clone(),
                ));
            };
            let bank = match body.bank_id.as_deref().filter(|s| !s.is_empty()) {
                Some(bid) => match storage.bank_by_id(bid) {
                    Some(b) => b.clone(),
                    None => return engine_err_response(EngineError::UnknownBank(bid.to_string())),
                },
                None => match storage.banks.first() {
                    Some(b) => b.clone(),
                    None => return engine_err_response(EngineError::UnknownBank("none".into())),
                },
            };
            let use_fast_names = mode_str != "full"
                && storage
                    .name_query
                    .as_ref()
                    .is_some_and(|nq| !nq.request_frame.is_empty());
            let is_bank_container =
                !use_fast_names && storage.transfer.kind == TransferKind::BankContainer;
            let cap_end = match body.max_slots {
                Some(n) if n > 0 => bank.slot_start.saturating_add(n - 1).min(bank.slot_end),
                _ => bank.slot_end,
            };
            (
                inst.profile.clone(),
                inst.device_id,
                bank,
                use_fast_names,
                is_bank_container,
                cap_end,
            )
        };

        let _din_guard = state.acquire_din_tx_exclusive().await;
        let timeout = Duration::from_millis(state.live_din_timeout_ms);
        let midi = state.midi.clone();
        let (profile_cl, device_id, bank_cl, use_fast_names, is_bank_container, cap_end) = prep;
        let bank_id_selected = bank_cl.id.clone();

        let captured_join = tokio::task::spawn_blocking(move || -> Result<PreCapturedTransport, EngineError> {
            let mut transport = LiveDinTransport::with_timeout(midi, timeout, 1);
            let mut pre = PreCapturedTransport::default();
            transport.select_bank(&profile_cl, device_id, &bank_cl)?;
            if is_bank_container {
                let frames =
                    transport.request_dump(&profile_cl, device_id, &bank_cl, bank_cl.slot_start)?;
                pre.dumps.push_back(frames);
            } else if use_fast_names {
                for slot in bank_cl.slot_start..=cap_end {
                    let name = transport.query_name(&profile_cl, device_id, &bank_cl, slot)?;
                    pre.names.push_back(name);
                }
            } else {
                for slot in bank_cl.slot_start..=cap_end {
                    transport.select_bank(&profile_cl, device_id, &bank_cl)?;
                    let frames = transport.request_dump(&profile_cl, device_id, &bank_cl, slot)?;
                    pre.dumps.push_back(frames);
                }
            }
            Ok(pre)
        })
        .await;

        let mut pre = match captured_join {
            Ok(Ok(p)) => p,
            Ok(Err(e)) => {
                drop(_din_guard);
                state.flush_deferred_din_rx();
                state.flush_mux_tx(now_epoch_ms());
                return engine_err_response(e);
            }
            Err(e) => {
                drop(_din_guard);
                state.flush_deferred_din_rx();
                state.flush_mux_tx(now_epoch_ms());
                return json_error_response(
                    StatusCode::INTERNAL_SERVER_ERROR,
                    ErrorCode::InternalError,
                    format!("live DIN scan task failed: {e}"),
                );
            }
        };

        let commit_res = {
            let mut guard = lock_unpoisoned(&state.inner);
            let inner = &mut *guard;
            let Some(inst) = inner.instruments.get_mut(&inst_id) else {
                return json_error_response(
                    StatusCode::NOT_FOUND,
                    ErrorCode::UnknownInstrument,
                    format!("unknown instrument '{inst_id}'"),
                );
            };
            reset_instrument_after_sysex_locked(inst);
            LibrarianEngine::scan_bank(
                &inst.profile,
                &inner.db,
                &mut pre,
                &inst_id,
                inst.device_id,
                Some(&bank_id_selected),
                &mode_str,
                body.max_slots,
            )
        };
        drop(_din_guard);
        state.flush_deferred_din_rx();
        state.flush_mux_tx(now_epoch_ms());

        return match commit_res {
            Ok(res) => Json(serde_json::json!({
                "scanned": res.scanned,
                "bank_id": res.bank_id,
                "elapsed_ms": res.elapsed_ms,
                "slots": res.slots,
            }))
            .into_response(),
            Err(e) => engine_err_response(e),
        };
    }

    let mut guard = lock_unpoisoned(&state.inner);
    let inner = &mut *guard;
    let Some(inst) = inner.instruments.get_mut(&inst_id) else {
        return json_error_response(
            StatusCode::NOT_FOUND,
            ErrorCode::UnknownInstrument,
            format!("unknown instrument '{inst_id}'"),
        );
    };
    let mode = body.mode.as_deref().unwrap_or("names");
    match LibrarianEngine::scan_bank(
        &inst.profile,
        &inner.db,
        &mut inst.sim,
        &inst_id,
        inst.device_id,
        body.bank_id.as_deref(),
        mode,
        body.max_slots,
    ) {
        Ok(res) => Json(serde_json::json!({
            "scanned": res.scanned,
            "bank_id": res.bank_id,
            "elapsed_ms": res.elapsed_ms,
            "slots": res.slots,
        }))
        .into_response(),
        Err(e) => engine_err_response(e),
    }
}

#[derive(Debug, Deserialize)]
struct HwPullBody {
    bank_id: String,
    slot: u16,
    #[serde(default = "default_true_bool")]
    save_to_library: bool,
}

fn default_true_bool() -> bool {
    true
}

async fn hw_pull_handler(
    State(state): State<HubState>,
    headers: HeaderMap,
    AxumPath(inst_id): AxumPath<String>,
    Json(body): Json<HwPullBody>,
) -> Response {
    if let Err(resp) = require_bearer_auth(&headers, &state.token) {
        return resp;
    }
    let use_live_din = match require_live_din_or_mock_mode(&state, &inst_id) {
        Ok(v) => v,
        Err(resp) => return resp,
    };

    if use_live_din {
        let prep = {
            let guard = lock_unpoisoned(&state.inner);
            let Some(inst) = guard.instruments.get(&inst_id) else {
                return json_error_response(
                    StatusCode::NOT_FOUND,
                    ErrorCode::UnknownInstrument,
                    format!("unknown instrument '{inst_id}'"),
                );
            };
            let Some(storage) = inst
                .profile
                .storage
                .as_ref()
                .filter(|s| s.tier != StorageTier::None)
            else {
                return engine_err_response(EngineError::StorageUnsupported(
                    inst.profile.meta.id.clone(),
                ));
            };
            let Some(bank) = storage.bank_by_id(&body.bank_id) else {
                return engine_err_response(EngineError::UnknownBank(body.bank_id.clone()));
            };
            if !bank.is_slot_in_range(body.slot) {
                return engine_err_response(EngineError::Storage(
                    patchscreen_core::storage::StorageError::SlotOutOfRange {
                        bank_id: bank.id.clone(),
                        slot: body.slot,
                    },
                ));
            }
            (inst.profile.clone(), inst.device_id, bank.clone())
        };

        let _din_guard = state.acquire_din_tx_exclusive().await;
        let timeout = Duration::from_millis(state.live_din_timeout_ms);
        let midi = state.midi.clone();
        let slot = body.slot;
        let (profile_cl, device_id, bank_cl) = prep;

        let captured_join =
            tokio::task::spawn_blocking(move || -> Result<PreCapturedTransport, EngineError> {
                let mut transport = LiveDinTransport::with_timeout(midi, timeout, 1);
                transport.select_bank(&profile_cl, device_id, &bank_cl)?;
                let frames = transport.request_dump(&profile_cl, device_id, &bank_cl, slot)?;
                let mut pre = PreCapturedTransport::default();
                pre.dumps.push_back(frames);
                Ok(pre)
            })
            .await;

        let mut pre = match captured_join {
            Ok(Ok(p)) => p,
            Ok(Err(e)) => {
                drop(_din_guard);
                state.flush_deferred_din_rx();
                state.flush_mux_tx(now_epoch_ms());
                return engine_err_response(e);
            }
            Err(e) => {
                drop(_din_guard);
                state.flush_deferred_din_rx();
                state.flush_mux_tx(now_epoch_ms());
                return json_error_response(
                    StatusCode::INTERNAL_SERVER_ERROR,
                    ErrorCode::InternalError,
                    format!("live DIN pull task failed: {e}"),
                );
            }
        };

        let commit_res = {
            let mut guard = lock_unpoisoned(&state.inner);
            let inner = &mut *guard;
            let Some(inst) = inner.instruments.get_mut(&inst_id) else {
                return json_error_response(
                    StatusCode::NOT_FOUND,
                    ErrorCode::UnknownInstrument,
                    format!("unknown instrument '{inst_id}'"),
                );
            };
            reset_instrument_after_sysex_locked(inst);
            LibrarianEngine::pull_slot(
                &inst.profile,
                &inner.db,
                &mut pre,
                &inst_id,
                inst.device_id,
                &body.bank_id,
                body.slot,
                body.save_to_library,
            )
        };
        drop(_din_guard);
        state.flush_deferred_din_rx();
        state.flush_mux_tx(now_epoch_ms());

        return match commit_res {
            Ok(res) => Json(serde_json::json!({
                "patch": res.patch,
                "backup_id": res.backup_id,
                "bytes_received": res.bytes_received,
            }))
            .into_response(),
            Err(e) => engine_err_response(e),
        };
    }

    let mut guard = lock_unpoisoned(&state.inner);
    let inner = &mut *guard;
    let Some(inst) = inner.instruments.get_mut(&inst_id) else {
        return json_error_response(
            StatusCode::NOT_FOUND,
            ErrorCode::UnknownInstrument,
            format!("unknown instrument '{inst_id}'"),
        );
    };
    match LibrarianEngine::pull_slot(
        &inst.profile,
        &inner.db,
        &mut inst.sim,
        &inst_id,
        inst.device_id,
        &body.bank_id,
        body.slot,
        body.save_to_library,
    ) {
        Ok(res) => Json(serde_json::json!({
            "patch": res.patch,
            "backup_id": res.backup_id,
            "bytes_received": res.bytes_received,
        }))
        .into_response(),
        Err(e) => engine_err_response(e),
    }
}

#[derive(Debug, Deserialize)]
struct HwWriteBody {
    preset_id: String,
    bank_id: String,
    slot: u16,
    #[serde(default)]
    dry_run: bool,
    #[serde(default)]
    allow_hw_write: bool,
    #[serde(default)]
    name: Option<String>,
}

async fn hw_write_handler(
    State(state): State<HubState>,
    headers: HeaderMap,
    AxumPath(inst_id): AxumPath<String>,
    Json(body): Json<HwWriteBody>,
) -> Response {
    if let Err(resp) = require_bearer_auth(&headers, &state.token) {
        return resp;
    }

    if body.dry_run {
        let guard = lock_unpoisoned(&state.inner);
        let Some(inst) = guard.instruments.get(&inst_id) else {
            return json_error_response(
                StatusCode::NOT_FOUND,
                ErrorCode::UnknownInstrument,
                format!("unknown instrument '{inst_id}'"),
            );
        };
        let experimental_hw_write = guard
            .db
            .get_settings(
                &inst_id,
                &inst.profile.meta.id,
                &inst.display_name,
                inst.device_id,
                inst.profile.capabilities.packet_delay_ms.default,
            )
            .map(|s| s.experimental_hw_write)
            .unwrap_or(false);
        let req = HwWriteRequest {
            inst_id: inst_id.clone(),
            preset_id: body.preset_id,
            bank_id: body.bank_id,
            slot: body.slot,
            device_id: inst.device_id,
            allow_hw_write: body.allow_hw_write,
            experimental_hw_write,
            params_override: None,
            name_override: body.name,
        };
        return match LibrarianEngine::dry_run_write(&inst.profile, &guard.db, &req) {
            Ok(preview) => Json(preview).into_response(),
            Err(e) => engine_err_response(e),
        };
    }

    let use_live_din = match require_live_din_or_mock_mode(&state, &inst_id) {
        Ok(v) => v,
        Err(resp) => return resp,
    };

    if use_live_din {
        let start = std::time::Instant::now();
        let prep = {
            let guard = lock_unpoisoned(&state.inner);
            let Some(inst) = guard.instruments.get(&inst_id) else {
                return json_error_response(
                    StatusCode::NOT_FOUND,
                    ErrorCode::UnknownInstrument,
                    format!("unknown instrument '{inst_id}'"),
                );
            };
            let experimental_hw_write = guard
                .db
                .get_settings(
                    &inst_id,
                    &inst.profile.meta.id,
                    &inst.display_name,
                    inst.device_id,
                    inst.profile.capabilities.packet_delay_ms.default,
                )
                .map(|s| s.experimental_hw_write)
                .unwrap_or(false);
            if !body.allow_hw_write || !experimental_hw_write {
                return engine_err_response(EngineError::HardwareWriteDisabled);
            }
            if inst.device_id == 0x7F {
                return engine_err_response(EngineError::BroadcastIdRefused);
            }
            let Some(storage) = inst
                .profile
                .storage
                .as_ref()
                .filter(|s| s.tier != StorageTier::None)
            else {
                return engine_err_response(EngineError::StorageUnsupported(
                    inst.profile.meta.id.clone(),
                ));
            };
            let bank = match storage.check_slot_writable(&body.bank_id, body.slot) {
                Ok(b) => b.clone(),
                Err(e) => return engine_err_response(EngineError::Storage(e)),
            };
            let patch = match guard
                .db
                .get_patch_for_profile(&inst_id, &inst.profile.meta.id, &body.preset_id)
            {
                Ok(Some(p)) => p,
                Ok(None) => {
                    return engine_err_response(EngineError::NotFound(format!(
                        "patch '{}'",
                        body.preset_id
                    )));
                }
                Err(e) => return engine_err_response(e),
            };
            (inst.profile.clone(), inst.device_id, bank, patch)
        };

        struct LiveDinCleanupGuard<'a> {
            state: &'a HubState,
            inst_id: String,
            din_guard: Option<DinTxExclusiveGuard<'a>>,
            needs_sysex_reset: bool,
            finished: bool,
        }
        impl LiveDinCleanupGuard<'_> {
            fn run_cleanup(&mut self) {
                if self.finished {
                    return;
                }
                self.finished = true;
                if self.needs_sysex_reset {
                    let mut guard = lock_unpoisoned(&self.state.inner);
                    if let Some(inst) = guard.instruments.get_mut(&self.inst_id) {
                        reset_instrument_after_sysex_locked(inst);
                    }
                }
                drop(self.din_guard.take());
                self.state.flush_deferred_din_rx();
                self.state.flush_mux_tx(now_epoch_ms());
            }
        }
        impl Drop for LiveDinCleanupGuard<'_> {
            fn drop(&mut self) {
                self.run_cleanup();
            }
        }

        let mut cleanup = LiveDinCleanupGuard {
            state: &state,
            inst_id: inst_id.clone(),
            din_guard: Some(state.acquire_din_tx_exclusive().await),
            needs_sysex_reset: true,
            finished: false,
        };
        let timeout = Duration::from_millis(state.live_din_timeout_ms);
        let midi_pull = state.midi.clone();
        let slot = body.slot;
        let name_override = body.name.clone();
        let (profile_cl, device_id, bank_cl, patch) = prep;
        let profile_for_pull = profile_cl.clone();
        let bank_for_pull = bank_cl.clone();

        // Step 1 (unlocked DIN I/O): select bank & pull untouched pre-overwrite backup.
        let pre_pull_join = tokio::task::spawn_blocking(move || -> Result<Vec<Vec<u8>>, EngineError> {
            let mut transport = LiveDinTransport::with_timeout(midi_pull, timeout, 1);
            transport.select_bank(&profile_for_pull, device_id, &bank_for_pull)?;
            transport.request_dump(&profile_for_pull, device_id, &bank_for_pull, slot)
        })
        .await;

        let orig_frames = match pre_pull_join {
            Ok(Ok(f)) => f,
            Ok(Err(e)) => {
                cleanup.run_cleanup();
                return engine_err_response(e);
            }
            Err(e) => {
                cleanup.run_cleanup();
                return json_error_response(
                    StatusCode::INTERNAL_SERVER_ERROR,
                    ErrorCode::InternalError,
                    format!("live DIN pre-write backup pull failed: {e}"),
                );
            }
        };

        let Some(storage) = profile_cl.storage.as_ref() else {
            return engine_err_response(EngineError::StorageUnsupported(
                profile_cl.meta.id.clone(),
            ));
        };
        let orig_full_unpacked = match storage.unpack_dump(&orig_frames) {
            Ok(u) => u,
            Err(e) => return engine_err_response(EngineError::Storage(e)),
        };
        let (orig_slot_unpacked, bank_container_base) =
            if storage.transfer.kind == TransferKind::BankContainer {
                let Some(bc) = storage.transfer.bank_container.as_ref() else {
                    return engine_err_response(EngineError::StorageUnsupported(
                        "missing bank_container".into(),
                    ));
                };
                match extract_bank_container_slot(storage, bc, &orig_full_unpacked, slot) {
                    Ok(sb) => (sb, Some(orig_full_unpacked.clone())),
                    Err(e) => return engine_err_response(e),
                }
            } else {
                (orig_full_unpacked.clone(), None)
            };

        let (orig_name, _) = storage
            .decode_params(&orig_slot_unpacked)
            .unwrap_or_else(|_| (String::new(), BTreeMap::new()));
        let desired_params = extract_storage_field_params(storage, &patch);
        let target_name = name_override.as_deref().unwrap_or(&patch.name);
        let patched_slot = match storage.apply_params_to_base(
            &orig_slot_unpacked,
            Some(target_name),
            &desired_params,
        ) {
            Ok(p) => p,
            Err(e) => return engine_err_response(EngineError::Storage(e)),
        };
        let payload_to_send = if let Some(ref bank_base) = bank_container_base {
            let Some(bc) = storage.transfer.bank_container.as_ref() else {
                return engine_err_response(EngineError::StorageUnsupported(
                    "missing bank_container".into(),
                ));
            };
            match splice_bank_container_slot(storage, bc, bank_base, slot, &patched_slot) {
                Ok(s) => s,
                Err(e) => return engine_err_response(e),
            }
        } else {
            patched_slot.clone()
        };
        let wire_frames = match storage.encode_dump(device_id, &bank_cl, slot, &payload_to_send) {
            Ok(wf) => wf,
            Err(e) => return engine_err_response(EngineError::Storage(e)),
        };
        let bytes_sent: usize = wire_frames.iter().map(|f| f.len()).sum();

        // Step 2 (< 1 ms lock): Durably persist pre-overwrite backup to SQLite BEFORE sending any write byte!
        let backup_id = format!("bk-{inst_id}-{}-{slot}-{}", bank_cl.id, now_epoch_ms());
        let now_str = now_iso_utc_approx();
        {
            let guard = lock_unpoisoned(&state.inner);
            if let Err(e) = guard.db.insert_hw_backup(&HwSlotBackupRecord {
                backup_id: backup_id.clone(),
                inst_id: inst_id.clone(),
                bank_id: bank_cl.id.clone(),
                slot,
                rom_id: bank_cl.rom_id,
                name: (!orig_name.is_empty()).then_some(orig_name),
                raw_blob: orig_full_unpacked,
                sha256: sha256_hex(&orig_slot_unpacked),
                reason: format!("pre-write {}", patch.preset_id),
                created_at: now_str.clone(),
            }) {
                return engine_err_response(e);
            }
        }

        // Step 3 (unlocked DIN I/O): Transmit write frames + post-write action over DIN.
        let post_write_action = storage.quirks.post_write_action;
        let requires_mem_prot = storage.quirks.requires_memory_protect_off;
        let (hw_name, _) = storage
            .decode_params(&patched_slot)
            .unwrap_or_else(|_| (target_name.to_string(), BTreeMap::new()));
        let midi_write = state.midi.clone();
        let profile_for_write = profile_cl.clone();
        let bank_for_write = bank_cl.clone();

        let write_join = tokio::task::spawn_blocking(move || -> Result<(), EngineError> {
            let mut transport = LiveDinTransport::with_timeout(midi_write, timeout, 1);
            transport.write_dump(
                &profile_for_write,
                device_id,
                &bank_for_write,
                slot,
                &wire_frames,
            )?;
            transport.post_write_for_part(
                &profile_for_write,
                device_id,
                &bank_for_write,
                slot,
                Some(1),
                post_write_action,
            )?;
            Ok(())
        })
        .await;

        if let Err(resp) = match write_join {
            Ok(Ok(())) => Ok(()),
            Ok(Err(e)) => Err(engine_err_response(e)),
            Err(e) => Err(json_error_response(
                StatusCode::INTERNAL_SERVER_ERROR,
                ErrorCode::InternalError,
                format!("live DIN write task failed: {e}"),
            )),
        } {
            cleanup.run_cleanup();
            return resp;
        }

        // Step 4 (< 1 ms lock): Update `hw_slots`, `patch_hw_link`, and reset context.
        let new_sha = sha256_hex(&patched_slot);
        let commit_res: Result<(), EngineError> = {
            let mut guard = lock_unpoisoned(&state.inner);
            let inner = &mut *guard;
            if let Some(inst) = inner.instruments.get_mut(&inst_id) {
                reset_instrument_after_sysex_locked(inst);
            }
            inner
                .db
                .upsert_hw_slot(&HwSlotRecord {
                    inst_id: inst_id.clone(),
                    bank_id: bank_cl.id.clone(),
                    slot,
                    rom_id: bank_cl.rom_id,
                    name: Some(hw_name.clone()),
                    category: patch.category.clone(),
                    writable: true,
                    reserved: false,
                    raw_blob: Some(patched_slot.clone()),
                    sha256: Some(new_sha.clone()),
                    scanned_at: now_str.clone(),
                })
                .and_then(|()| {
                    let link = HwLinkDto {
                        bank_id: bank_cl.id.clone(),
                        slot,
                        rom_id: bank_cl.rom_id,
                        hw_name: Some(hw_name.clone()),
                        last_synced_at: Some(now_str),
                        raw_sha256: Some(new_sha),
                        sync_state: HwSyncState::Synced,
                    };
                    inner
                        .db
                        .update_patch_hw_link(&patch.preset_id, &link, Some(&patched_slot))
                })
        };
        cleanup.needs_sysex_reset = false;
        cleanup.run_cleanup();

        if let Err(e) = commit_res {
            return engine_err_response(e);
        }

        let mut warnings = Vec::new();
        if requires_mem_prot {
            warnings.push(
                "Ensure Memory Protect remains Off while verifying on hardware.".to_string(),
            );
        }
        return Json(LiveWriteResult {
            written: true,
            backup_id,
            bank_id: bank_cl.id,
            slot,
            hw_name,
            bytes_sent,
            elapsed_ms: start.elapsed().as_millis() as u64,
            verified: true,
            warnings,
        })
        .into_response();
    }

    let mut guard = lock_unpoisoned(&state.inner);
    let inner = &mut *guard;
    let Some(inst) = inner.instruments.get_mut(&inst_id) else {
        return json_error_response(
            StatusCode::NOT_FOUND,
            ErrorCode::UnknownInstrument,
            format!("unknown instrument '{inst_id}'"),
        );
    };
    let experimental_hw_write = inner
        .db
        .get_settings(
            &inst_id,
            &inst.profile.meta.id,
            &inst.display_name,
            inst.device_id,
            inst.profile.capabilities.packet_delay_ms.default,
        )
        .map(|s| s.experimental_hw_write)
        .unwrap_or(false);

    let req = HwWriteRequest {
        inst_id: inst_id.clone(),
        preset_id: body.preset_id,
        bank_id: body.bank_id,
        slot: body.slot,
        device_id: inst.device_id,
        allow_hw_write: body.allow_hw_write,
        experimental_hw_write,
        params_override: None,
        name_override: body.name,
    };

    match LibrarianEngine::live_write(&inst.profile, &inner.db, &mut inst.sim, &req) {
        Ok(res) => Json(res).into_response(),
        Err(e) => engine_err_response(e),
    }
}

#[derive(Debug, Deserialize)]
struct HwRestoreBody {
    backup_id: String,
    #[serde(default)]
    allow_hw_write: bool,
}

async fn hw_restore_backup_handler(
    State(state): State<HubState>,
    headers: HeaderMap,
    AxumPath(inst_id): AxumPath<String>,
    Json(body): Json<HwRestoreBody>,
) -> Response {
    if let Err(resp) = require_bearer_auth(&headers, &state.token) {
        return resp;
    }
    let use_live_din = match require_live_din_or_mock_mode(&state, &inst_id) {
        Ok(v) => v,
        Err(resp) => return resp,
    };

    if use_live_din {
        let start = std::time::Instant::now();
        let prep = {
            let guard = lock_unpoisoned(&state.inner);
            let Some(inst) = guard.instruments.get(&inst_id) else {
                return json_error_response(
                    StatusCode::NOT_FOUND,
                    ErrorCode::UnknownInstrument,
                    format!("unknown instrument '{inst_id}'"),
                );
            };
            let experimental_hw_write = guard
                .db
                .get_settings(
                    &inst_id,
                    &inst.profile.meta.id,
                    &inst.display_name,
                    inst.device_id,
                    inst.profile.capabilities.packet_delay_ms.default,
                )
                .map(|s| s.experimental_hw_write)
                .unwrap_or(false);
            if !body.allow_hw_write || !experimental_hw_write {
                return engine_err_response(EngineError::HardwareWriteDisabled);
            }
            if inst.device_id == 0x7F {
                return engine_err_response(EngineError::BroadcastIdRefused);
            }
            let Some(storage) = inst
                .profile
                .storage
                .as_ref()
                .filter(|s| s.tier != StorageTier::None)
            else {
                return engine_err_response(EngineError::StorageUnsupported(
                    inst.profile.meta.id.clone(),
                ));
            };
            let backup = match guard.db.get_hw_backup(&body.backup_id) {
                Ok(Some(b)) if b.inst_id == inst_id => b,
                Ok(_) => {
                    return engine_err_response(EngineError::NotFound(format!(
                        "backup '{}'",
                        body.backup_id
                    )));
                }
                Err(e) => return engine_err_response(e),
            };
            let bank = match storage.check_slot_writable(&backup.bank_id, backup.slot) {
                Ok(b) => b.clone(),
                Err(e) => return engine_err_response(EngineError::Storage(e)),
            };
            let frames = match storage.encode_dump(
                inst.device_id,
                &bank,
                backup.slot,
                &backup.raw_blob,
            ) {
                Ok(f) => f,
                Err(e) => return engine_err_response(EngineError::Storage(e)),
            };
            (
                inst.profile.clone(),
                inst.device_id,
                bank,
                backup,
                frames,
                storage.quirks.post_write_action,
            )
        };

        let _din_guard = state.acquire_din_tx_exclusive().await;
        let timeout = Duration::from_millis(state.live_din_timeout_ms);
        let midi = state.midi.clone();
        let (profile_cl, device_id, bank_cl, backup, frames, post_write_action) = prep;
        let bytes_sent: usize = frames.iter().map(|f| f.len()).sum();
        let bank_for_tx = bank_cl.clone();
        let slot = backup.slot;

        let join = tokio::task::spawn_blocking(move || -> Result<(), EngineError> {
            let mut transport = LiveDinTransport::with_timeout(midi, timeout, 1);
            transport.select_bank(&profile_cl, device_id, &bank_for_tx)?;
            transport.write_dump(&profile_cl, device_id, &bank_for_tx, slot, &frames)?;
            transport.post_write_for_part(
                &profile_cl,
                device_id,
                &bank_for_tx,
                slot,
                Some(1),
                post_write_action,
            )?;
            Ok(())
        })
        .await;

        {
            let mut guard = lock_unpoisoned(&state.inner);
            if let Some(inst) = guard.instruments.get_mut(&inst_id) {
                reset_instrument_after_sysex_locked(inst);
            }
        }
        drop(_din_guard);
        state.flush_deferred_din_rx();
        state.flush_mux_tx(now_epoch_ms());

        return match join {
            Ok(Ok(())) => Json(RestoreBackupResult {
                restored: true,
                backup_id: backup.backup_id,
                bank_id: bank_cl.id,
                slot: backup.slot,
                bytes_sent,
                elapsed_ms: start.elapsed().as_millis() as u64,
            })
            .into_response(),
            Ok(Err(e)) => engine_err_response(e),
            Err(e) => json_error_response(
                StatusCode::INTERNAL_SERVER_ERROR,
                ErrorCode::InternalError,
                format!("live DIN restore task failed: {e}"),
            ),
        };
    }

    let mut guard = lock_unpoisoned(&state.inner);
    let inner = &mut *guard;
    let Some(inst) = inner.instruments.get_mut(&inst_id) else {
        return json_error_response(
            StatusCode::NOT_FOUND,
            ErrorCode::UnknownInstrument,
            format!("unknown instrument '{inst_id}'"),
        );
    };
    let experimental_hw_write = inner
        .db
        .get_settings(
            &inst_id,
            &inst.profile.meta.id,
            &inst.display_name,
            inst.device_id,
            inst.profile.capabilities.packet_delay_ms.default,
        )
        .map(|s| s.experimental_hw_write)
        .unwrap_or(false);

    match LibrarianEngine::restore_backup(
        &inst.profile,
        &inner.db,
        &mut inst.sim,
        &inst_id,
        inst.device_id,
        &body.backup_id,
        body.allow_hw_write,
        experimental_hw_write,
    ) {
        Ok(res) => Json(res).into_response(),
        Err(e) => engine_err_response(e),
    }
}

/// Response payload for `POST /v1/instruments/{inst_id}/ping`.
#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct InstrumentPingResponse {
    pub ok: bool,
    pub inst_id: String,
    pub mode: String,
    pub latency_ms: u64,
    pub rx_bytes: usize,
    pub detail: String,
}

async fn ping_instrument_handler(
    State(state): State<HubState>,
    headers: HeaderMap,
    AxumPath(inst_id): AxumPath<String>,
    body_bytes: Bytes,
) -> Response {
    if let Err(resp) = require_bearer_auth(&headers, &state.token) {
        return resp;
    }

    // Accept empty body or optional JSON object `{}` cleanly.
    let trimmed = std::str::from_utf8(&body_bytes).map(str::trim);
    match trimmed {
        Ok("") => {}
        Ok(raw) => {
            if !serde_json::from_str::<serde_json::Value>(raw)
                .is_ok_and(|v| v.is_object() || v.is_null())
            {
                return json_error_response(
                    StatusCode::BAD_REQUEST,
                    ErrorCode::InvalidSchema,
                    "ping request body must be empty or a JSON object",
                );
            }
        }
        Err(_) => {
            return json_error_response(
                StatusCode::BAD_REQUEST,
                ErrorCode::InvalidSchema,
                "invalid UTF-8 body",
            );
        }
    }

    let (device_id, display_name) = {
        let guard = lock_unpoisoned(&state.inner);
        let Some(inst) = guard.instruments.get(&inst_id) else {
            return json_error_response(
                StatusCode::NOT_FOUND,
                ErrorCode::UnknownInstrument,
                format!("unknown instrument '{inst_id}'"),
            );
        };
        (inst.device_id, inst.display_name.clone())
    };

    if state.midi.has_bidirectional_din() {
        let _din_guard = state.acquire_din_tx_exclusive().await;
        let timeout = Duration::from_millis(state.live_din_timeout_ms);
        let midi = state.midi.clone();
        let iid = inst_id.clone();
        let join = tokio::task::spawn_blocking(move || {
            let mut transport = LiveDinTransport::with_timeout(midi, timeout, 1);
            let start = std::time::Instant::now();
            let res = transport.ping_device_inquiry(device_id);
            let latency_ms = start.elapsed().as_millis() as u64;
            match res {
                Ok(reply) => InstrumentPingResponse {
                    ok: true,
                    inst_id: iid,
                    mode: "live_din".to_string(),
                    latency_ms,
                    rx_bytes: reply.len(),
                    detail: format!(
                        "Received {}-byte Universal Device Identity reply from {display_name} over 5-pin DIN.",
                        reply.len()
                    ),
                },
                Err(err) => InstrumentPingResponse {
                    ok: false,
                    inst_id: iid,
                    mode: "live_din".to_string(),
                    latency_ms,
                    rx_bytes: 0,
                    detail: format!(
                        "No SysEx reply on 5-pin DIN ({err}). Verify MIDI IN<->OUT cabling, Device ID 0x{:02X}, and buffered USB-MIDI interface.",
                        device_id & 0x7F
                    ),
                },
            }
        })
        .await;

        {
            let mut guard = lock_unpoisoned(&state.inner);
            if let Some(inst) = guard.instruments.get_mut(&inst_id) {
                reset_instrument_after_sysex_locked(inst);
                if join.as_ref().is_ok_and(|r| r.ok) {
                    inst.last_hw_activity_ms = Some(now_epoch_ms());
                }
            }
        }
        drop(_din_guard);
        state.flush_deferred_din_rx();
        state.flush_mux_tx(now_epoch_ms());

        return match join {
            Ok(resp) => Json(resp).into_response(),
            Err(e) => json_error_response(
                StatusCode::INTERNAL_SERVER_ERROR,
                ErrorCode::InternalError,
                format!("ping task failed: {e}"),
            ),
        };
    }

    if !state.midi.is_mock_mode() || state.midi.is_hw_access_enabled() {
        return Json(InstrumentPingResponse {
            ok: false,
            inst_id,
            mode: "no_midi_port".to_string(),
            latency_ms: 0,
            rx_bytes: 0,
            detail: "No bidirectional 5-pin DIN MIDI In/Out ports bound. Select MIDI In and MIDI Out ports in Synth Settings.".to_string(),
        })
        .into_response();
    }

    // Mock / `--no-midi` mode: record Universal Device Inquiry TX and return simulated identity reply.
    let start = std::time::Instant::now();
    let inquiry = [0xF0, 0x7E, device_id & 0x7F, 0x06, 0x01, 0xF7];
    let _ = state
        .port_pool
        .send_instrument_port(&inst_id, MidiCablePort::A, &inquiry);
    {
        let mut guard = lock_unpoisoned(&state.inner);
        if let Some(inst) = guard.instruments.get_mut(&inst_id) {
            reset_instrument_after_sysex_locked(inst);
        }
    }
    let sim_reply_len = 15usize;
    let latency_ms = start.elapsed().as_millis() as u64;
    Json(InstrumentPingResponse {
        ok: true,
        inst_id,
        mode: "mock_sim".to_string(),
        latency_ms,
        rx_bytes: sim_reply_len,
        detail: format!(
            "Simulated Universal Device Inquiry reply for {display_name} (mock MIDI mode)."
        ),
    })
    .into_response()
}

#[derive(Debug, Default, Deserialize)]
struct AuditionBody {
    action: String,
    #[serde(default)]
    notes: Option<Vec<u8>>,
    #[serde(default)]
    velocity: Option<u8>,
    #[serde(default)]
    part: Option<u8>,
}

/// Response payload for `POST /v1/instruments/{inst_id}/audition`.
#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct InstrumentAuditionResponse {
    pub ok: bool,
    pub inst_id: String,
    pub action: String,
    pub queued_messages: usize,
}

async fn audition_instrument_handler(
    State(state): State<HubState>,
    headers: HeaderMap,
    AxumPath(inst_id): AxumPath<String>,
    Json(body): Json<AuditionBody>,
) -> Response {
    if let Err(resp) = require_bearer_auth(&headers, &state.token) {
        return resp;
    }

    let action = body.action.trim().to_ascii_lowercase();
    if !matches!(action.as_str(), "note_on" | "note_off" | "chord" | "panic") {
        return json_error_response(
            StatusCode::BAD_REQUEST,
            ErrorCode::InvalidSchema,
            format!(
                "invalid audition action '{}'; expected 'note_on', 'note_off', 'chord', or 'panic'",
                body.action
            ),
        );
    }

    let part = body.part.unwrap_or(1);
    if part > 32 {
        return json_error_response(
            StatusCode::BAD_REQUEST,
            ErrorCode::ValueOutOfRange,
            format!("audition part {part} is out of range (expected 0..=32)"),
        );
    }

    let notes: Vec<u8> = match body.notes {
        Some(v) if !v.is_empty() => v,
        _ => vec![60],
    };
    if notes.len() > MAX_AUDITION_NOTES {
        return json_error_response(
            StatusCode::BAD_REQUEST,
            ErrorCode::ValueOutOfRange,
            format!(
                "audition notes count {} exceeds limit ({MAX_AUDITION_NOTES})",
                notes.len()
            ),
        );
    }
    let vel = body.velocity.unwrap_or(100).clamp(1, 127);
    let now_ms = now_epoch_ms();
    let din_busy = state.din_tx_busy.load(Ordering::Acquire);

    if part > 16 && !state.port_pool.has_output_for(&inst_id, MidiCablePort::B) {
        let exists = lock_unpoisoned(&state.inner)
            .instruments
            .contains_key(&inst_id);
        if !exists {
            return json_error_response(
                StatusCode::NOT_FOUND,
                ErrorCode::UnknownInstrument,
                format!("unknown instrument '{inst_id}'"),
            );
        }
        return json_error_response(
            StatusCode::SERVICE_UNAVAILABLE,
            ErrorCode::HardwareOffline,
            format!(
                "Port B (Parts 17..=32) MIDI output is not connected for '{inst_id}'; configure midi_out_port_b in Synth Settings"
            ),
        );
    }

    let mut tx_packets = Vec::new();
    let queued_messages = {
        let mut guard = lock_unpoisoned(&state.inner);
        let Some(inst) = guard.instruments.get_mut(&inst_id) else {
            return json_error_response(
                StatusCode::NOT_FOUND,
                ErrorCode::UnknownInstrument,
                format!("unknown instrument '{inst_id}'"),
            );
        };
        let mut count = 0usize;

        if part > 16 {
            let (_, wire_ch) = MidiCablePort::for_part(part);
            match action.as_str() {
                "note_on" | "chord" => {
                    for note in notes {
                        tx_packets.push(TaggedTxPacket {
                            inst_id: inst_id.clone(),
                            port: MidiCablePort::B,
                            bytes: vec![0x90 | wire_ch, note & 0x7F, vel],
                        });
                        count += 1;
                    }
                }
                "note_off" => {
                    for note in notes {
                        tx_packets.push(TaggedTxPacket {
                            inst_id: inst_id.clone(),
                            port: MidiCablePort::B,
                            bytes: vec![0x80 | wire_ch, note & 0x7F, 0],
                        });
                        count += 1;
                    }
                }
                "panic" => {
                    for cc in [64u8, 120, 123] {
                        tx_packets.push(TaggedTxPacket {
                            inst_id: inst_id.clone(),
                            port: MidiCablePort::B,
                            bytes: vec![0xB0 | wire_ch, cc, 0],
                        });
                        count += 1;
                    }
                }
                _ => unreachable!(),
            }
        } else {
            let wire_ch = resolve_wire_channel(&inst.profile, part);
            match action.as_str() {
                "note_on" | "chord" => {
                    for note in notes {
                        inst.mux
                            .enqueue_q1(vec![0x90 | wire_ch, note & 0x7F, vel], now_ms);
                        count += 1;
                    }
                }
                "note_off" => {
                    for note in notes {
                        inst.mux
                            .enqueue_q1(vec![0x80 | wire_ch, note & 0x7F, 0], now_ms);
                        count += 1;
                    }
                }
                "panic" => {
                    if part == 0 {
                        let max_ch = inst.profile.capabilities.multitimbral_parts.clamp(1, 16);
                        for ch in 0..max_ch {
                            let c = ch & 0x0F;
                            inst.mux.enqueue_q1(vec![0xB0 | c, 64, 0], now_ms);
                            inst.mux.enqueue_q1(vec![0xB0 | c, 120, 0], now_ms);
                            inst.mux.enqueue_q1(vec![0xB0 | c, 123, 0], now_ms);
                            count += 3;
                        }
                        if state.port_pool.has_output_for(&inst_id, MidiCablePort::B)
                            && inst.profile.capabilities.multitimbral_parts > 16
                        {
                            let b_parts =
                                (inst.profile.capabilities.multitimbral_parts - 16).min(16);
                            for ch in 0..b_parts {
                                let c = ch & 0x0F;
                                for cc in [64u8, 120, 123] {
                                    tx_packets.push(TaggedTxPacket {
                                        inst_id: inst_id.clone(),
                                        port: MidiCablePort::B,
                                        bytes: vec![0xB0 | c, cc, 0],
                                    });
                                    count += 1;
                                }
                            }
                        }
                    } else {
                        inst.mux.enqueue_q1(vec![0xB0 | wire_ch, 64, 0], now_ms);
                        inst.mux.enqueue_q1(vec![0xB0 | wire_ch, 120, 0], now_ms);
                        inst.mux.enqueue_q1(vec![0xB0 | wire_ch, 123, 0], now_ms);
                        count += 3;
                    }
                }
                _ => unreachable!(),
            }
            drain_mux_tagged_locked(inst, din_busy, now_ms, &mut tx_packets);
        }
        count
    };

    state.send_tagged_packets(tx_packets);

    Json(InstrumentAuditionResponse {
        ok: true,
        inst_id,
        action,
        queued_messages,
    })
    .into_response()
}

// ---------------------------------------------------------------------------
// Q5 / Q2 / Q3: 32-Part Live Mixer, DAW Bridge Config & Hardware Overlays
// ---------------------------------------------------------------------------

#[derive(Debug, Default, Deserialize)]
struct MixerUpdateBody {
    part: u8,
    #[serde(default)]
    volume: Option<u8>,
    #[serde(default)]
    pan: Option<u8>,
    #[serde(default)]
    mute: Option<bool>,
    #[serde(default)]
    bank_msb: Option<u8>,
    #[serde(default)]
    bank_lsb: Option<u8>,
    #[serde(default)]
    program: Option<u8>,
}

/// Response payload for `POST /v1/instruments/{inst_id}/mixer`.
#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct InstrumentMixerResponse {
    pub ok: bool,
    pub inst_id: String,
    pub part: u8,
    pub port: String,
    pub queued_messages: usize,
}

async fn mixer_instrument_handler(
    State(state): State<HubState>,
    headers: HeaderMap,
    AxumPath(inst_id): AxumPath<String>,
    Json(body): Json<MixerUpdateBody>,
) -> Response {
    if let Err(resp) = require_bearer_auth(&headers, &state.token) {
        return resp;
    }
    if !(1..=32).contains(&body.part) {
        return json_error_response(
            StatusCode::BAD_REQUEST,
            ErrorCode::ValueOutOfRange,
            format!("mixer part {} is out of range (expected 1..=32)", body.part),
        );
    }

    let (cable_port, wire_ch) = MidiCablePort::for_part(body.part);
    if cable_port == MidiCablePort::B && !state.port_pool.has_output_for(&inst_id, MidiCablePort::B)
    {
        let exists = lock_unpoisoned(&state.inner)
            .instruments
            .contains_key(&inst_id);
        if !exists {
            return json_error_response(
                StatusCode::NOT_FOUND,
                ErrorCode::UnknownInstrument,
                format!("unknown instrument '{inst_id}'"),
            );
        }
        return json_error_response(
            StatusCode::SERVICE_UNAVAILABLE,
            ErrorCode::HardwareOffline,
            format!(
                "Port B (Parts 17..=32) MIDI output is not connected for '{inst_id}'; configure midi_out_port_b in Synth Settings"
            ),
        );
    }

    let now_ms = now_epoch_ms();
    let din_busy = state.din_tx_busy.load(Ordering::Acquire);
    let mut tx_packets = Vec::new();
    let queued_messages = {
        let mut guard = lock_unpoisoned(&state.inner);
        let Some(inst) = guard.instruments.get_mut(&inst_id) else {
            return json_error_response(
                StatusCode::NOT_FOUND,
                ErrorCode::UnknownInstrument,
                format!("unknown instrument '{inst_id}'"),
            );
        };

        if let Some(vol) = body.volume {
            inst.mixer_volumes.insert(body.part, vol.min(127));
        }

        let mut msgs: Vec<Vec<u8>> = Vec::new();
        if body.mute == Some(true) {
            msgs.push(vec![0xB0 | wire_ch, 7, 0]);
        } else if let Some(vol) = body.volume {
            msgs.push(vec![0xB0 | wire_ch, 7, vol.min(127)]);
        } else if body.mute == Some(false) {
            let restored = inst
                .mixer_volumes
                .get(&body.part)
                .copied()
                .unwrap_or(100)
                .min(127);
            msgs.push(vec![0xB0 | wire_ch, 7, restored]);
        }

        if let Some(pan) = body.pan {
            msgs.push(vec![0xB0 | wire_ch, 10, pan.min(127)]);
        }
        if let Some(msb) = body.bank_msb {
            let v = msb.min(127);
            msgs.push(vec![0xB0 | wire_ch, 0, v]);
            inst.shadow
                .part_bank_program
                .entry(body.part)
                .or_insert((None, None, None))
                .0 = Some(v);
        }
        if let Some(lsb) = body.bank_lsb {
            let v = lsb.min(127);
            msgs.push(vec![0xB0 | wire_ch, 32, v]);
            inst.shadow
                .part_bank_program
                .entry(body.part)
                .or_insert((None, None, None))
                .1 = Some(v);
        }
        if let Some(pc) = body.program {
            let v = pc.min(127);
            msgs.push(vec![0xC0 | wire_ch, v]);
            inst.shadow
                .part_bank_program
                .entry(body.part)
                .or_insert((None, None, None))
                .2 = Some(v);
            if cable_port == MidiCablePort::A {
                inst.mux.reset_tx_context(None);
            }
        }

        let count = msgs.len();
        if cable_port == MidiCablePort::B {
            for bytes in msgs {
                tx_packets.push(TaggedTxPacket {
                    inst_id: inst_id.clone(),
                    port: MidiCablePort::B,
                    bytes,
                });
            }
        } else {
            for bytes in msgs {
                inst.mux.enqueue_q1(bytes, now_ms);
            }
            drain_mux_tagged_locked(inst, din_busy, now_ms, &mut tx_packets);
        }
        count
    };

    state.send_tagged_packets(tx_packets);

    Json(InstrumentMixerResponse {
        ok: true,
        inst_id,
        part: body.part,
        port: cable_port.as_str().to_string(),
        queued_messages,
    })
    .into_response()
}

/// Persistent DAW Bridge configuration payload for `GET/PUT /v1/instruments/{inst_id}/bridge-config`.
#[derive(Debug, Clone, Serialize, Deserialize, PartialEq, Eq)]
pub struct InstrumentBridgeConfigDto {
    pub inst_id: String,
    pub recall_tier: String,
    pub allow_flash_writes: bool,
    pub hub_url: String,
    pub macro_params: Vec<String>,
}

fn default_macro_params_for_profile(profile: &Profile) -> Vec<String> {
    let mut ranked: Vec<(u8, usize, &str)> = profile
        .parameters
        .iter()
        .enumerate()
        .filter(|(_, p)| p.automatable_priority > 0)
        .map(|(idx, p)| (p.automatable_priority, idx, p.id.as_str()))
        .collect();
    ranked.sort_by(|a, b| b.0.cmp(&a.0).then_with(|| a.1.cmp(&b.1)));
    let mut out: Vec<String> = ranked
        .into_iter()
        .take(32)
        .map(|(_, _, id)| id.to_string())
        .collect();
    if out.is_empty() {
        out = profile
            .parameters
            .iter()
            .take(32)
            .map(|p| p.id.clone())
            .collect();
    }
    out
}

fn bridge_config_meta_view_id(inst_id: &str) -> String {
    format!("__meta.bridge_config.{inst_id}")
}

fn load_bridge_config_locked(
    guard: &HubInner,
    inst_id: &str,
    inst: &ManagedInstrument,
) -> InstrumentBridgeConfigDto {
    let tier2b_pref = guard
        .db
        .get_settings(
            inst_id,
            &inst.profile.meta.id,
            &inst.display_name,
            inst.device_id,
            inst.profile.capabilities.packet_delay_ms.default,
        )
        .map(|s| s.tier2b_enabled)
        .unwrap_or(false);

    let default_tier = if tier2b_pref { "tier2b" } else { "tier2a" };
    let default_cfg = InstrumentBridgeConfigDto {
        inst_id: inst_id.to_string(),
        recall_tier: default_tier.to_string(),
        allow_flash_writes: tier2b_pref,
        hub_url: format!("ws://127.0.0.1:{DEFAULT_PORT}/v1/ws"),
        macro_params: default_macro_params_for_profile(&inst.profile),
    };

    let meta_id = bridge_config_meta_view_id(inst_id);
    if let Ok(Some(rec)) = guard.db.get_ui_view(&meta_id)
        && let Ok(mut saved) = serde_json::from_str::<InstrumentBridgeConfigDto>(&rec.view_json)
    {
        saved.inst_id = inst_id.to_string();
        return saved;
    }
    default_cfg
}

async fn get_bridge_config_handler(
    State(state): State<HubState>,
    headers: HeaderMap,
    AxumPath(inst_id): AxumPath<String>,
) -> Response {
    if let Err(resp) = require_bearer_auth(&headers, &state.token) {
        return resp;
    }
    let Ok(guard) = state.inner.lock() else {
        return json_error_response(
            StatusCode::INTERNAL_SERVER_ERROR,
            ErrorCode::InternalError,
            "state lock poisoned",
        );
    };
    let Some(inst) = guard.instruments.get(&inst_id) else {
        return json_error_response(
            StatusCode::NOT_FOUND,
            ErrorCode::UnknownInstrument,
            format!("unknown instrument '{inst_id}'"),
        );
    };
    Json(load_bridge_config_locked(&guard, &inst_id, inst)).into_response()
}

async fn put_bridge_config_handler(
    State(state): State<HubState>,
    headers: HeaderMap,
    AxumPath(inst_id): AxumPath<String>,
    Json(body): Json<serde_json::Value>,
) -> Response {
    if let Err(resp) = require_bearer_auth(&headers, &state.token) {
        return resp;
    }
    let Some(src_obj) = body.as_object() else {
        return json_error_response(
            StatusCode::BAD_REQUEST,
            ErrorCode::InvalidSchema,
            "bridge-config payload must be a JSON object",
        );
    };

    let Ok(guard) = state.inner.lock() else {
        return json_error_response(
            StatusCode::INTERNAL_SERVER_ERROR,
            ErrorCode::InternalError,
            "state lock poisoned",
        );
    };
    let Some(inst) = guard.instruments.get(&inst_id) else {
        return json_error_response(
            StatusCode::NOT_FOUND,
            ErrorCode::UnknownInstrument,
            format!("unknown instrument '{inst_id}'"),
        );
    };

    let current = load_bridge_config_locked(&guard, &inst_id, inst);
    let mut merged = serde_json::to_value(&current).unwrap_or_else(|_| serde_json::json!({}));
    if let Some(dst) = merged.as_object_mut() {
        for (k, v) in src_obj {
            dst.insert(k.clone(), v.clone());
        }
        dst.insert("inst_id".into(), serde_json::json!(inst_id));
    }

    let mut next: InstrumentBridgeConfigDto = match serde_json::from_value(merged) {
        Ok(c) => c,
        Err(e) => {
            return json_error_response(
                StatusCode::BAD_REQUEST,
                ErrorCode::InvalidSchema,
                format!("invalid bridge-config payload: {e}"),
            );
        }
    };
    next.inst_id = inst_id.clone();
    next.recall_tier = next.recall_tier.trim().to_ascii_lowercase();
    if !matches!(next.recall_tier.as_str(), "tier1" | "tier2a" | "tier2b") {
        return json_error_response(
            StatusCode::BAD_REQUEST,
            ErrorCode::ValueOutOfRange,
            format!(
                "invalid recall_tier '{}'; expected 'tier1', 'tier2a', or 'tier2b'",
                next.recall_tier
            ),
        );
    }
    next.hub_url = next.hub_url.trim().to_string();
    if !(next.hub_url.starts_with("ws://") || next.hub_url.starts_with("wss://")) {
        return json_error_response(
            StatusCode::BAD_REQUEST,
            ErrorCode::ValueOutOfRange,
            "hub_url must start with ws:// or wss://",
        );
    }
    next.macro_params = next
        .macro_params
        .into_iter()
        .map(|s| s.trim().to_string())
        .filter(|s| !s.is_empty())
        .take(128)
        .collect();

    let view_json = match serde_json::to_string(&next) {
        Ok(s) => s,
        Err(e) => {
            return json_error_response(
                StatusCode::INTERNAL_SERVER_ERROR,
                ErrorCode::InternalError,
                e.to_string(),
            );
        }
    };
    let rec = patchscreen_engine::UiViewRecord {
        view_id: bridge_config_meta_view_id(&inst_id),
        name: format!("DAW Bridge Config ({inst_id})"),
        targets_json: "[\"__meta:bridge_config\"]".to_string(),
        view_json,
        is_builtin: false,
        updated_at: now_epoch_ms() as i64,
    };
    if let Err(e) = guard.db.upsert_ui_view(&rec) {
        return engine_err_response(e);
    }

    // Keep `instrument_prefs.tier2b_enabled` synchronized with `allow_flash_writes`.
    let prof_id = inst.profile.meta.id.clone();
    if let Ok(mut settings) = guard.db.get_settings(
        &inst_id,
        &prof_id,
        &inst.display_name,
        inst.device_id,
        inst.profile.capabilities.packet_delay_ms.default,
    ) && settings.tier2b_enabled != next.allow_flash_writes
    {
        settings.tier2b_enabled = next.allow_flash_writes;
        let _ = guard.db.put_settings(&prof_id, &settings);
    }

    Json(next).into_response()
}

/// Summary of an available expansion ROM / board / firmware overlay.
#[derive(Debug, Clone, Serialize, Deserialize, PartialEq, Eq)]
pub struct AvailableOverlayDto {
    pub id: String,
    pub name: String,
    pub kind: String,
}

/// Payload for `GET/PUT /v1/instruments/{inst_id}/overlays`.
#[derive(Debug, Clone, Serialize, Deserialize, PartialEq, Eq)]
pub struct InstrumentOverlaysDto {
    pub inst_id: String,
    pub enabled_overlays: Vec<String>,
    pub available_overlays: Vec<AvailableOverlayDto>,
}

fn resolve_overlays_dir(ui_dir: &Path) -> Option<PathBuf> {
    if let Some(parent) = ui_dir.parent() {
        let candidate = parent.join("profiles").join("overlays");
        if candidate.is_dir() {
            return Some(candidate);
        }
    }
    let fallback = PathBuf::from("profiles").join("overlays");
    if fallback.is_dir() {
        return Some(fallback);
    }
    None
}

fn resolve_controllers_dir(ui_dir: &Path) -> Option<PathBuf> {
    if let Some(parent) = ui_dir.parent() {
        let candidate = parent.join("controllers");
        if candidate.is_dir() {
            return Some(candidate);
        }
    }
    let fallback = PathBuf::from("controllers");
    if fallback.is_dir() {
        return Some(fallback);
    }
    None
}

fn load_controllers_and_maps(ui_dir: &Path) -> (Vec<ControllerSpec>, Vec<ControllerMapSpec>) {
    let Some(dir) = resolve_controllers_dir(ui_dir) else {
        return (Vec::new(), Vec::new());
    };
    let Ok(entries) = std::fs::read_dir(dir) else {
        return (Vec::new(), Vec::new());
    };
    let mut paths: Vec<PathBuf> = entries.flatten().map(|e| e.path()).collect();
    paths.sort();

    let mut controllers = Vec::new();
    let mut maps = Vec::new();
    for p in paths {
        if !p.is_file() {
            continue;
        }
        let Some(name) = p.file_name().and_then(|n| n.to_str()) else {
            continue;
        };
        if name.ends_with(".controller.yaml") {
            if let Ok(spec) = ControllerSpec::load_from_path(&p) {
                controllers.push(spec);
            }
        } else if name.ends_with(".map.yaml")
            && let Ok(map) = ControllerMapSpec::load_from_path(&p)
        {
            maps.push(map);
        }
    }
    (controllers, maps)
}

fn build_controller_router_for_profile(
    profile: &Profile,
    controllers: &[ControllerSpec],
    maps: &[ControllerMapSpec],
) -> (ControllerRouter, Vec<String>, BTreeMap<String, String>) {
    let mut router = ControllerRouter::new();
    let mut ids = Vec::with_capacity(controllers.len());
    let mut active_maps = BTreeMap::new();
    for ctrl in controllers {
        let matching_map = maps
            .iter()
            .find(|m| m.controller_id == ctrl.id && m.profile_id == profile.meta.id);
        if let Some(m) = matching_map {
            active_maps.insert(ctrl.id.clone(), m.id.clone());
        }
        router.register_controller_from_specs(ctrl, matching_map);
        ids.push(ctrl.id.clone());
    }
    (router, ids, active_maps)
}

fn load_matching_hardware_overlays(ui_dir: &Path, base_profile: &Profile) -> Vec<HardwareOverlay> {
    let Some(dir) = resolve_overlays_dir(ui_dir) else {
        return Vec::new();
    };
    let Ok(all_overlays) = HardwareOverlay::load_dir(&dir) else {
        return Vec::new();
    };
    all_overlays
        .into_iter()
        .filter(|ov| ov.targets_profile(base_profile))
        .collect()
}

fn discover_available_overlays(ui_dir: &Path, base_profile: &Profile) -> Vec<AvailableOverlayDto> {
    let matching = load_matching_hardware_overlays(ui_dir, base_profile);
    if !matching.is_empty() {
        return matching
            .into_iter()
            .map(|ov| AvailableOverlayDto {
                id: ov.id,
                name: ov.name,
                kind: ov.kind.as_str().to_string(),
            })
            .collect();
    }

    // Clean-room built-in fallback catalog when `profiles/overlays/` is absent (e.g. isolated test dirs).
    let profile_id = base_profile.meta.id.as_str();
    if profile_id.starts_with("emu.") {
        vec![AvailableOverlayDto {
            id: "emu.rom.composer".to_string(),
            name: "E-MU Composer SIMM ROM (ID 4 · 32 MB)".to_string(),
            kind: "rom_expansion".to_string(),
        }]
    } else if profile_id.starts_with("roland.jv") {
        vec![AvailableOverlayDto {
            id: "roland.sr_jv80.vintage".to_string(),
            name: "Roland SR-JV80-04 Vintage Synth Board".to_string(),
            kind: "synth_board".to_string(),
        }]
    } else if profile_id.starts_with("oberheim.matrix") {
        vec![AvailableOverlayDto {
            id: "oberheim.matrix1000.v120".to_string(),
            name: "Oberheim Matrix-1000 Firmware v1.20".to_string(),
            kind: "firmware_upgrade".to_string(),
        }]
    } else {
        Vec::new()
    }
}

fn overlays_meta_view_id(inst_id: &str) -> String {
    format!("__meta.overlays.{inst_id}")
}

fn load_enabled_overlays_from_db(db: &EngineDb, inst_id: &str) -> Vec<String> {
    let meta_id = overlays_meta_view_id(inst_id);
    if let Ok(Some(rec)) = db.get_ui_view(&meta_id)
        && let Ok(ids) = serde_json::from_str::<Vec<String>>(&rec.view_json)
    {
        return ids;
    }
    Vec::new()
}

fn load_enabled_overlays_locked(guard: &HubInner, inst_id: &str) -> Vec<String> {
    load_enabled_overlays_from_db(&guard.db, inst_id)
}

fn prepare_overlays_for_profile(
    ui_dir: &Path,
    base_profile: &Profile,
    enabled_ids: &[String],
) -> Result<(Profile, CompiledSchema, bool, Vec<AvailableOverlayDto>), String> {
    let matching = load_matching_hardware_overlays(ui_dir, base_profile);
    let mut selected = Vec::new();
    let mut overlay_overrode_delay = false;

    if !matching.is_empty() {
        for oid in enabled_ids {
            let Some(found) = matching.iter().find(|ov| &ov.id == oid) else {
                return Err(format!(
                    "overlay '{oid}' is not available for profile '{}'",
                    base_profile.meta.id
                ));
            };
            if found.packet_delay_ms.is_some() {
                overlay_overrode_delay = true;
            }
            selected.push(found.clone());
        }
    }

    let mut next_profile = base_profile.clone();
    if !selected.is_empty() {
        next_profile
            .apply_overlays(&selected)
            .map_err(|e| e.to_string())?;
    }
    let next_schema = next_profile.to_compiled_schema();
    let available = if !matching.is_empty() {
        matching
            .into_iter()
            .map(|ov| AvailableOverlayDto {
                id: ov.id,
                name: ov.name,
                kind: ov.kind.as_str().to_string(),
            })
            .collect()
    } else {
        discover_available_overlays(ui_dir, base_profile)
    };
    Ok((next_profile, next_schema, overlay_overrode_delay, available))
}

async fn get_overlays_handler(
    State(state): State<HubState>,
    headers: HeaderMap,
    AxumPath(inst_id): AxumPath<String>,
) -> Response {
    if let Err(resp) = require_bearer_auth(&headers, &state.token) {
        return resp;
    }
    let (base_profile, enabled_overlays) = {
        let guard = lock_unpoisoned(&state.inner);
        let Some(inst) = guard.instruments.get(&inst_id) else {
            return json_error_response(
                StatusCode::NOT_FOUND,
                ErrorCode::UnknownInstrument,
                format!("unknown instrument '{inst_id}'"),
            );
        };
        (
            inst.base_profile.clone(),
            load_enabled_overlays_locked(&guard, &inst_id),
        )
    };

    let ui_dir = state.ui_dir.clone();
    let available_overlays =
        tokio::task::spawn_blocking(move || discover_available_overlays(&ui_dir, &base_profile))
            .await
            .unwrap_or_default();
    Json(InstrumentOverlaysDto {
        inst_id,
        enabled_overlays,
        available_overlays,
    })
    .into_response()
}

#[derive(Debug, Default, Deserialize)]
struct PutOverlaysBody {
    #[serde(default)]
    enabled_overlays: Vec<String>,
}

async fn put_overlays_handler(
    State(state): State<HubState>,
    headers: HeaderMap,
    AxumPath(inst_id): AxumPath<String>,
    Json(body): Json<PutOverlaysBody>,
) -> Response {
    if let Err(resp) = require_bearer_auth(&headers, &state.token) {
        return resp;
    }

    let mut clean_ids = Vec::new();
    for raw in body.enabled_overlays {
        let trimmed = raw.trim();
        if trimmed.is_empty() || trimmed.chars().any(|c| c.is_control()) {
            return json_error_response(
                StatusCode::BAD_REQUEST,
                ErrorCode::InvalidSchema,
                "overlay IDs must be non-empty plain strings",
            );
        }
        if !clean_ids.iter().any(|existing: &String| existing == trimmed) {
            clean_ids.push(trimmed.to_string());
        }
    }

    // HUB-14: clone base_profile under brief lock, then run HardwareOverlay::load_dir + merge
    // via `spawn_blocking` completely OUTSIDE `state.inner.lock()`.
    let base_profile = {
        let guard = lock_unpoisoned(&state.inner);
        let Some(inst) = guard.instruments.get(&inst_id) else {
            return json_error_response(
                StatusCode::NOT_FOUND,
                ErrorCode::UnknownInstrument,
                format!("unknown instrument '{inst_id}'"),
            );
        };
        inst.base_profile.clone()
    };

    let ui_dir = state.ui_dir.clone();
    let clean_ids_bg = clean_ids.clone();
    let prepared = tokio::task::spawn_blocking(move || {
        prepare_overlays_for_profile(&ui_dir, &base_profile, &clean_ids_bg)
    })
    .await;

    let (next_profile, next_schema, overlay_overrode_delay, available_overlays) = match prepared {
        Ok(Ok(tuple)) => tuple,
        Ok(Err(err_msg)) => {
            return json_error_response(StatusCode::BAD_REQUEST, ErrorCode::InvalidSchema, err_msg);
        }
        Err(e) => {
            return json_error_response(
                StatusCode::INTERNAL_SERVER_ERROR,
                ErrorCode::InternalError,
                format!("overlay preparation task failed: {e}"),
            );
        }
    };

    {
        let mut guard = lock_unpoisoned(&state.inner);
        let snapshot_json = {
            let inner = &mut *guard;
            let Some(inst) = inner.instruments.get_mut(&inst_id) else {
                return json_error_response(
                    StatusCode::NOT_FOUND,
                    ErrorCode::UnknownInstrument,
                    format!("unknown instrument '{inst_id}'"),
                );
            };
            let next_delay = if overlay_overrode_delay {
                next_profile.capabilities.packet_delay_ms.default
            } else {
                inner
                    .db
                    .get_instrument_prefs(&inst.inst_id)
                    .ok()
                    .flatten()
                    .map(|p| p.packet_delay_ms)
                    .unwrap_or(next_profile.capabilities.packet_delay_ms.default)
            };
            inst.mux.set_q2_packet_delay_ms(next_delay);
            inst.sim.sync_profile(&next_profile);
            inst.shadow.seed_missing_defaults(&next_profile, 1);
            inst.compiled_schema = next_schema;
            inst.profile = next_profile;

            let view_json = match serde_json::to_string(&clean_ids) {
                Ok(s) => s,
                Err(e) => {
                    return json_error_response(
                        StatusCode::INTERNAL_SERVER_ERROR,
                        ErrorCode::InternalError,
                        e.to_string(),
                    );
                }
            };
            let rec = patchscreen_engine::UiViewRecord {
                view_id: overlays_meta_view_id(&inst_id),
                name: format!("Enabled Overlays ({inst_id})"),
                targets_json: "[\"__meta:overlays\"]".to_string(),
                view_json,
                is_builtin: false,
                updated_at: now_epoch_ms() as i64,
            };
            if let Err(e) = inner.db.upsert_ui_view(&rec) {
                return engine_err_response(e);
            }

            let snap = inst.shadow.to_state_snapshot(
                &inst.inst_id,
                inst.inst_slot,
                &inst.compiled_schema.schema_hash,
                inst.mux.transport_playing(),
            );
            serde_json::to_string(&WireEnvelope::new(None, snap)).ok()
        };
        if let Some(txt) = snapshot_json {
            broadcast_json_locked(&guard, &inst_id, txt, None);
        }
    }

    Json(InstrumentOverlaysDto {
        inst_id,
        enabled_overlays: clean_ids,
        available_overlays,
    })
    .into_response()
}

// ---------------------------------------------------------------------------
// Q5: Content-Addressed SHA-256 `.syx` Vault REST Endpoints
// ---------------------------------------------------------------------------

#[derive(Debug, Default, Deserialize)]
struct VaultListQuery {
    #[serde(default)]
    bank_id: Option<String>,
    #[serde(default)]
    limit: Option<usize>,
}

/// Response payload for `GET /v1/instruments/{inst_id}/vault`.
#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct InstrumentVaultResponse {
    pub inst_id: String,
    pub stats: VaultStats,
    pub entries: Vec<VaultEntryRecord>,
}

async fn get_vault_handler(
    State(state): State<HubState>,
    headers: HeaderMap,
    AxumPath(inst_id): AxumPath<String>,
    Query(query): Query<VaultListQuery>,
) -> Response {
    if let Err(resp) = require_bearer_auth(&headers, &state.token) {
        return resp;
    }
    let Ok(guard) = state.inner.lock() else {
        return json_error_response(
            StatusCode::INTERNAL_SERVER_ERROR,
            ErrorCode::InternalError,
            "state lock poisoned",
        );
    };
    if !guard.instruments.contains_key(&inst_id) {
        return json_error_response(
            StatusCode::NOT_FOUND,
            ErrorCode::UnknownInstrument,
            format!("unknown instrument '{inst_id}'"),
        );
    }
    let stats = match VaultEngine::stats(&guard.db, Some(&inst_id)) {
        Ok(s) => s,
        Err(e) => return engine_err_response(e),
    };
    let entries = match VaultEngine::list_entries(
        &guard.db,
        &inst_id,
        query.bank_id.as_deref(),
        query.limit.unwrap_or(200).clamp(1, MAX_VAULT_LIST_LIMIT),
    ) {
        Ok(e) => e,
        Err(e) => return engine_err_response(e),
    };
    Json(InstrumentVaultResponse {
        inst_id,
        stats,
        entries,
    })
    .into_response()
}

#[derive(Debug, Default, Deserialize)]
struct VaultCaptureBody {
    #[serde(default)]
    bank_id: Option<String>,
    #[serde(default)]
    max_slots: Option<u16>,
}

/// Response payload for `POST /v1/instruments/{inst_id}/vault/capture`.
#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct VaultCaptureResponse {
    #[serde(flatten)]
    pub capture: VaultBankCaptureResult,
    pub stats: VaultStats,
}

fn resolve_default_vault_bank_id(profile: &Profile, requested: Option<&str>) -> Result<String, EngineError> {
    if let Some(bid) = requested.map(str::trim).filter(|s| !s.is_empty()) {
        return Ok(bid.to_string());
    }
    let storage = profile
        .storage
        .as_ref()
        .filter(|s| s.tier != StorageTier::None)
        .ok_or_else(|| EngineError::StorageUnsupported(profile.meta.id.clone()))?;
    storage
        .banks
        .first()
        .map(|b| b.id.clone())
        .ok_or_else(|| EngineError::StorageUnsupported(profile.meta.id.clone()))
}

async fn capture_vault_handler(
    State(state): State<HubState>,
    headers: HeaderMap,
    AxumPath(inst_id): AxumPath<String>,
    Json(body): Json<VaultCaptureBody>,
) -> Response {
    if let Err(resp) = require_bearer_auth(&headers, &state.token) {
        return resp;
    }
    let use_live_din = match require_live_din_or_mock_mode(&state, &inst_id) {
        Ok(v) => v,
        Err(resp) => return resp,
    };
    let now_ms = now_epoch_ms() as i64;

    if use_live_din {
        let prep = {
            let guard = lock_unpoisoned(&state.inner);
            let Some(inst) = guard.instruments.get(&inst_id) else {
                return json_error_response(
                    StatusCode::NOT_FOUND,
                    ErrorCode::UnknownInstrument,
                    format!("unknown instrument '{inst_id}'"),
                );
            };
            let bank_id =
                match resolve_default_vault_bank_id(&inst.profile, body.bank_id.as_deref()) {
                    Ok(b) => b,
                    Err(e) => return engine_err_response(e),
                };
            let Some(storage) = inst
                .profile
                .storage
                .as_ref()
                .filter(|s| s.tier != StorageTier::None)
            else {
                return engine_err_response(EngineError::StorageUnsupported(
                    inst.profile.meta.id.clone(),
                ));
            };
            let Some(bank) = storage.bank_by_id(&bank_id) else {
                return engine_err_response(EngineError::UnknownBank(bank_id));
            };
            let is_bank_container = storage.transfer.kind == TransferKind::BankContainer;
            let cap_end = match body.max_slots {
                Some(n) if n > 0 => bank.slot_start.saturating_add(n - 1).min(bank.slot_end),
                _ => bank.slot_end,
            };
            (
                inst.profile.clone(),
                inst.device_id,
                bank_id,
                bank.clone(),
                is_bank_container,
                cap_end,
            )
        };

        let _din_guard = state.acquire_din_tx_exclusive().await;
        let timeout = Duration::from_millis(state.live_din_timeout_ms);
        let midi = state.midi.clone();
        let (profile_cl, device_id, bank_id, bank_cl, is_bank_container, cap_end) = prep;

        let captured_join =
            tokio::task::spawn_blocking(move || -> Result<PreCapturedTransport, EngineError> {
                let mut transport = LiveDinTransport::with_timeout(midi, timeout, 1);
                let mut pre = PreCapturedTransport::default();
                transport.select_bank(&profile_cl, device_id, &bank_cl)?;
                if is_bank_container {
                    let frames = transport.request_dump(
                        &profile_cl,
                        device_id,
                        &bank_cl,
                        bank_cl.slot_start,
                    )?;
                    pre.dumps.push_back(frames);
                } else {
                    for slot in bank_cl.slot_start..=cap_end {
                        let frames =
                            transport.request_dump(&profile_cl, device_id, &bank_cl, slot)?;
                        pre.dumps.push_back(frames);
                    }
                }
                Ok(pre)
            })
            .await;

        let mut pre = match captured_join {
            Ok(Ok(p)) => p,
            Ok(Err(e)) => {
                drop(_din_guard);
                state.flush_deferred_din_rx();
                state.flush_mux_tx(now_epoch_ms());
                return engine_err_response(e);
            }
            Err(e) => {
                drop(_din_guard);
                state.flush_deferred_din_rx();
                state.flush_mux_tx(now_epoch_ms());
                return json_error_response(
                    StatusCode::INTERNAL_SERVER_ERROR,
                    ErrorCode::InternalError,
                    format!("live DIN vault capture task failed: {e}"),
                );
            }
        };

        let commit_res = {
            let mut guard = lock_unpoisoned(&state.inner);
            let inner = &mut *guard;
            let Some(inst) = inner.instruments.get_mut(&inst_id) else {
                return json_error_response(
                    StatusCode::NOT_FOUND,
                    ErrorCode::UnknownInstrument,
                    format!("unknown instrument '{inst_id}'"),
                );
            };
            reset_instrument_after_sysex_locked(inst);
            VaultEngine::capture_bank(
                &inst.profile,
                &inner.db,
                &mut pre,
                &inst_id,
                inst.device_id,
                &bank_id,
                body.max_slots,
                now_ms,
            )
            .and_then(|capture| {
                let stats = VaultEngine::stats(&inner.db, Some(&inst_id))?;
                Ok(VaultCaptureResponse { capture, stats })
            })
        };
        drop(_din_guard);
        state.flush_deferred_din_rx();
        state.flush_mux_tx(now_epoch_ms());

        return match commit_res {
            Ok(resp) => Json(resp).into_response(),
            Err(e) => engine_err_response(e),
        };
    }

    let mut guard = lock_unpoisoned(&state.inner);
    let inner = &mut *guard;
    let Some(inst) = inner.instruments.get_mut(&inst_id) else {
        return json_error_response(
            StatusCode::NOT_FOUND,
            ErrorCode::UnknownInstrument,
            format!("unknown instrument '{inst_id}'"),
        );
    };
    let bank_id = match resolve_default_vault_bank_id(&inst.profile, body.bank_id.as_deref()) {
        Ok(b) => b,
        Err(e) => return engine_err_response(e),
    };
    let capture = match VaultEngine::capture_bank(
        &inst.profile,
        &inner.db,
        &mut inst.sim,
        &inst_id,
        inst.device_id,
        &bank_id,
        body.max_slots,
        now_ms,
    ) {
        Ok(c) => c,
        Err(e) => return engine_err_response(e),
    };
    let stats = match VaultEngine::stats(&inner.db, Some(&inst_id)) {
        Ok(s) => s,
        Err(e) => return engine_err_response(e),
    };
    Json(VaultCaptureResponse { capture, stats }).into_response()
}

#[derive(Debug, Default, Deserialize)]
struct VaultExportQuery {
    #[serde(default)]
    run_id: Option<String>,
}

async fn export_vault_bank_handler(
    State(state): State<HubState>,
    headers: HeaderMap,
    AxumPath((inst_id, bank_id)): AxumPath<(String, String)>,
    Query(query): Query<VaultExportQuery>,
) -> Response {
    if let Err(resp) = require_bearer_auth(&headers, &state.token) {
        return resp;
    }
    let syx_bytes = {
        let Ok(guard) = state.inner.lock() else {
            return json_error_response(
                StatusCode::INTERNAL_SERVER_ERROR,
                ErrorCode::InternalError,
                "state lock poisoned",
            );
        };
        if !guard.instruments.contains_key(&inst_id) {
            return json_error_response(
                StatusCode::NOT_FOUND,
                ErrorCode::UnknownInstrument,
                format!("unknown instrument '{inst_id}'"),
            );
        }
        match VaultEngine::export_bank_syx(&guard.db, &inst_id, &bank_id, query.run_id.as_deref()) {
            Ok(b) => b,
            Err(e) => return engine_err_response(e),
        }
    };
    if syx_bytes.is_empty() {
        return json_error_response(
            StatusCode::NOT_FOUND,
            ErrorCode::InvalidSchema,
            format!("no captured .syx vault entries for instrument '{inst_id}' bank '{bank_id}'"),
        );
    }

    let safe_inst: String = inst_id
        .chars()
        .filter(|c| c.is_ascii_alphanumeric() || matches!(c, '_' | '-'))
        .collect();
    let safe_bank: String = bank_id
        .chars()
        .filter(|c| c.is_ascii_alphanumeric() || matches!(c, '_' | '-'))
        .collect();
    let disposition = format!("attachment; filename=\"{safe_inst}_{safe_bank}.syx\"");

    let mut resp = (StatusCode::OK, syx_bytes).into_response();
    resp.headers_mut().insert(
        header::CONTENT_TYPE,
        HeaderValue::from_static("application/octet-stream"),
    );
    if let Ok(hv) = HeaderValue::from_str(&disposition) {
        resp.headers_mut().insert(header::CONTENT_DISPOSITION, hv);
    }
    resp
}

// ---------------------------------------------------------------------------
// Q7: Live `ControllerRouter` Event Endpoint & `controller_activity` Broadcast
// ---------------------------------------------------------------------------

#[derive(Debug, Default, Deserialize)]
struct ControllerEventBody {
    controller_id: String,
    #[serde(default)]
    inst_id: Option<String>,
    #[serde(default)]
    midi: Option<Vec<u8>>,
    #[serde(default)]
    channel: Option<u8>,
    #[serde(default)]
    cc: Option<u8>,
    #[serde(default)]
    note: Option<u8>,
    #[serde(default)]
    nrpn: Option<u16>,
    #[serde(default)]
    value: Option<u16>,
    #[serde(default)]
    select_page: Option<String>,
    #[serde(default)]
    ts_ms: Option<u64>,
}

/// Response payload for `POST /v1/controllers/event`.
#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct ControllerEventResponse {
    pub ok: bool,
    pub inst_id: String,
    pub controller_id: String,
    pub active_page: Option<String>,
    pub q2_edits: usize,
    pub ghost_updates: usize,
    pub led_feedback_packets: usize,
    pub activity: Option<serde_json::Value>,
}

async fn get_controllers_handler(State(state): State<HubState>, headers: HeaderMap) -> Response {
    if let Err(resp) = require_bearer_auth(&headers, &state.token) {
        return resp;
    }
    let port_snaps = state.port_pool.list_controller_ports();
    let guard = lock_unpoisoned(&state.inner);
    let mut controllers = Vec::with_capacity(guard.loaded_controllers.len());
    for ctrl in &guard.loaded_controllers {
        let port_info = port_snaps.iter().find(|p| p.controller_id == ctrl.id);
        let mut active_maps = BTreeMap::new();
        for (iid, inst) in &guard.instruments {
            if let Some(mid) = inst.active_controller_maps.get(&ctrl.id) {
                active_maps.insert(iid.clone(), mid.clone());
            }
        }
        controllers.push(serde_json::json!({
            "id": ctrl.id,
            "name": ctrl.name,
            "manufacturer": ctrl.manufacturer,
            "control_count": ctrl.controls.len(),
            "midi_in_port": port_info.and_then(|p| p.midi_in_port.clone()),
            "midi_out_port": port_info.and_then(|p| p.midi_out_port.clone()),
            "online": port_info.is_some_and(|p| p.online),
            "active_maps": active_maps,
        }));
    }
    Json(serde_json::json!({ "controllers": controllers })).into_response()
}

async fn put_instrument_controller_map_handler(
    State(state): State<HubState>,
    headers: HeaderMap,
    AxumPath((inst_id, map_id)): AxumPath<(String, String)>,
    body_bytes: Bytes,
) -> Response {
    if let Err(resp) = require_bearer_auth(&headers, &state.token) {
        return resp;
    }
    if map_id.trim().is_empty()
        || map_id.starts_with("__meta.")
        || map_id.contains("..")
        || map_id.contains('/')
        || map_id.contains('\\')
        || map_id.contains('\0')
    {
        return json_error_response(
            StatusCode::BAD_REQUEST,
            ErrorCode::InvalidSchema,
            format!("invalid map_id '{map_id}'"),
        );
    }

    let raw_str = match std::str::from_utf8(&body_bytes) {
        Ok(s) => s.trim(),
        Err(_) => {
            return json_error_response(
                StatusCode::BAD_REQUEST,
                ErrorCode::InvalidSchema,
                "controller map body must be valid UTF-8",
            );
        }
    };
    if raw_str.is_empty() {
        return json_error_response(
            StatusCode::BAD_REQUEST,
            ErrorCode::InvalidSchema,
            "controller map body must not be empty",
        );
    }

    // Support both JSON `{ "yaml": "..." }` (sent by PatchScreen UI) and raw `.map.yaml` text.
    let yaml_text: String = if raw_str.starts_with('{') {
        match serde_json::from_str::<serde_json::Value>(raw_str) {
            Ok(val) => match val
                .get("yaml")
                .or_else(|| val.get("map_yaml"))
                .and_then(|v| v.as_str())
            {
                Some(y) if !y.trim().is_empty() => y.to_string(),
                _ => {
                    return json_error_response(
                        StatusCode::BAD_REQUEST,
                        ErrorCode::InvalidSchema,
                        "expected JSON object containing non-empty 'yaml' string",
                    );
                }
            },
            Err(e) => {
                return json_error_response(
                    StatusCode::BAD_REQUEST,
                    ErrorCode::InvalidSchema,
                    format!("invalid JSON body: {e}"),
                );
            }
        }
    } else {
        raw_str.to_string()
    };

    let map_spec = match ControllerMapSpec::load_from_str(&yaml_text, &map_id) {
        Ok(m) => m,
        Err(e) => {
            return json_error_response(
                StatusCode::BAD_REQUEST,
                ErrorCode::InvalidSchema,
                format!("invalid patchscreen.controller_map/v1 YAML: {e}"),
            );
        }
    };
    if map_spec.id != map_id {
        return json_error_response(
            StatusCode::BAD_REQUEST,
            ErrorCode::InvalidSchema,
            format!(
                "path map_id '{map_id}' does not match map YAML id '{}'",
                map_spec.id
            ),
        );
    }

    let now_ms = now_epoch_ms();
    let (pages_count, bindings_count, controller_id, led_packets) = {
        let mut guard = lock_unpoisoned(&state.inner);
        let HubInner {
            instruments,
            db,
            loaded_controllers,
            ..
        } = &mut *guard;

        let Some(inst) = instruments.get_mut(&inst_id) else {
            return json_error_response(
                StatusCode::NOT_FOUND,
                ErrorCode::UnknownInstrument,
                format!("unknown instrument '{inst_id}'"),
            );
        };
        if map_spec.profile_id != inst.profile.meta.id {
            return json_error_response(
                StatusCode::BAD_REQUEST,
                ErrorCode::InvalidSchema,
                format!(
                    "controller map profile_id '{}' does not match instrument '{inst_id}' profile '{}'",
                    map_spec.profile_id, inst.profile.meta.id
                ),
            );
        }
        let Some(ctrl_spec) = loaded_controllers
            .iter()
            .find(|c| c.id == map_spec.controller_id)
        else {
            return json_error_response(
                StatusCode::BAD_REQUEST,
                ErrorCode::InvalidSchema,
                format!(
                    "unknown controller_id '{}' (not loaded in Hub)",
                    map_spec.controller_id
                ),
            );
        };

        let report = validate_controller_and_map(ctrl_spec, &map_spec, &inst.profile);
        if !report.is_ok() {
            let errs: Vec<String> = report
                .errors
                .iter()
                .map(|d| format!("[{}] {}: {}", d.code, d.path, d.message))
                .collect();
            return json_error_response(
                StatusCode::BAD_REQUEST,
                ErrorCode::InvalidSchema,
                format!("controller map rejected: {}", errs.join("; ")),
            );
        }

        let rec = patchscreen_engine::UiViewRecord {
            view_id: format!("__meta.controller_map.{inst_id}.{}", map_spec.id),
            name: map_spec
                .name
                .clone()
                .unwrap_or_else(|| map_spec.id.clone()),
            targets_json: serde_json::json!([format!("__meta:controller_map:{inst_id}")])
                .to_string(),
            view_json: serde_json::json!({
                "inst_id": inst_id,
                "map_id": map_spec.id,
                "controller_id": map_spec.controller_id,
                "profile_id": map_spec.profile_id,
                "yaml": yaml_text,
            })
            .to_string(),
            is_builtin: false,
            updated_at: now_ms as i64,
        };
        if let Err(e) = db.upsert_ui_view(&rec) {
            return engine_err_response(e);
        }

        inst.controller_router
            .register_controller_from_specs(ctrl_spec, Some(&map_spec));
        if !inst
            .registered_controller_ids
            .iter()
            .any(|c| c == &ctrl_spec.id)
        {
            inst.registered_controller_ids.push(ctrl_spec.id.clone());
        }
        inst.active_controller_maps
            .insert(map_spec.controller_id.clone(), map_spec.id.clone());

        let leds = inst.controller_router.poll_led_feedback(
            &map_spec.controller_id,
            &inst.profile,
            &inst.shadow,
            now_ms,
        );
        let total_bindings: usize = map_spec.pages.iter().map(|p| p.bindings.len()).sum();
        (
            map_spec.pages.len(),
            total_bindings,
            map_spec.controller_id.clone(),
            leds,
        )
    };

    state.send_led_feedback_packets(&led_packets);

    Json(serde_json::json!({
        "ok": true,
        "activated": true,
        "inst_id": inst_id,
        "map_id": map_id,
        "controller_id": controller_id,
        "pages": pages_count,
        "bindings": bindings_count,
    }))
    .into_response()
}

#[derive(Debug, Default, Deserialize)]
struct HistoryPartQuery {
    #[serde(default)]
    part: Option<u8>,
}

fn parse_optional_history_part(query_part: Option<u8>, body_bytes: &Bytes) -> Result<u8, Response> {
    if let Ok(raw) = std::str::from_utf8(body_bytes) {
        let trimmed = raw.trim();
        if !trimmed.is_empty() {
            match serde_json::from_str::<serde_json::Value>(trimmed) {
                Ok(v) if v.is_object() || v.is_null() => {
                    if let Some(p) = v.get("part").and_then(|n| n.as_u64()) {
                        let part = u8::try_from(p).unwrap_or(255);
                        if part > 32 {
                            return Err(json_error_response(
                                StatusCode::BAD_REQUEST,
                                ErrorCode::ValueOutOfRange,
                                format!("history part {p} out of range (0..=32)"),
                            ));
                        }
                        return Ok(part);
                    }
                }
                _ => {
                    return Err(json_error_response(
                        StatusCode::BAD_REQUEST,
                        ErrorCode::InvalidSchema,
                        "history request body must be empty or a JSON object",
                    ));
                }
            }
        }
    }
    let part = query_part.unwrap_or(1);
    if part > 32 {
        return Err(json_error_response(
            StatusCode::BAD_REQUEST,
            ErrorCode::ValueOutOfRange,
            format!("history part {part} out of range (0..=32)"),
        ));
    }
    Ok(part)
}

/// Summary DTO returned by `GET /v1/instruments/{inst_id}/history`.
#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct InstrumentHistoryResponse {
    pub inst_id: String,
    pub part: u8,
    pub active_slot: AbSlot,
    pub undo_depth: usize,
    pub redo_depth: usize,
    pub max_steps: usize,
    pub diff_vs_saved: PatchDiffSummary,
    pub diff_ab: PatchDiffSummary,
}

async fn get_instrument_history_handler(
    State(state): State<HubState>,
    headers: HeaderMap,
    AxumPath(inst_id): AxumPath<String>,
    Query(query): Query<HistoryPartQuery>,
) -> Response {
    if let Err(resp) = require_bearer_auth(&headers, &state.token) {
        return resp;
    }
    let part = query.part.unwrap_or(1);
    if part > 32 {
        return json_error_response(
            StatusCode::BAD_REQUEST,
            ErrorCode::ValueOutOfRange,
            format!("history part {part} out of range (0..=32)"),
        );
    }

    let guard = lock_unpoisoned(&state.inner);
    let Some(inst) = guard.instruments.get(&inst_id) else {
        return json_error_response(
            StatusCode::NOT_FOUND,
            ErrorCode::UnknownInstrument,
            format!("unknown instrument '{inst_id}'"),
        );
    };
    let current = HistoryEngine::extract_part_values(&inst.shadow, part);
    Json(InstrumentHistoryResponse {
        inst_id: inst_id.clone(),
        part,
        active_slot: inst.history.active_slot(&inst_id, part),
        undo_depth: inst.history.undo_depth(&inst_id, part),
        redo_depth: inst.history.redo_depth(&inst_id, part),
        max_steps: inst.history.max_steps(),
        diff_vs_saved: inst
            .history
            .diff_vs_saved(&inst_id, part, &current, Some(&inst.profile)),
        diff_ab: inst
            .history
            .diff_ab(&inst_id, part, &current, Some(&inst.profile)),
    })
    .into_response()
}

/// Response DTO returned by `POST /v1/instruments/{inst_id}/history/{undo,redo}`.
#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct InstrumentHistoryStepResponse {
    pub ok: bool,
    pub applied: bool,
    pub inst_id: String,
    pub part: u8,
    pub active_slot: AbSlot,
    pub undo_depth: usize,
    pub redo_depth: usize,
    pub changed_count: usize,
    pub diffs: Vec<ParamDiffEntry>,
}

fn apply_history_step(state: &HubState, inst_id: &str, part: u8, is_undo: bool) -> Response {
    let now_ms = now_epoch_ms();
    let din_busy = state.din_tx_busy.load(Ordering::Acquire);
    let mut tx_packets = Vec::new();
    let mut led_packets = Vec::new();

    let resp = {
        let mut guard = lock_unpoisoned(&state.inner);
        let mut bin_broadcasts = Vec::new();
        let step_resp = {
            let Some(inst) = guard.instruments.get_mut(inst_id) else {
                return json_error_response(
                    StatusCode::NOT_FOUND,
                    ErrorCode::UnknownInstrument,
                    format!("unknown instrument '{inst_id}'"),
                );
            };
            let current = HistoryEngine::extract_part_values(&inst.shadow, part);
            let trans_opt = if is_undo {
                inst.history
                    .undo(inst_id, part, &current, Some(&inst.profile))
            } else {
                inst.history
                    .redo(inst_id, part, &current, Some(&inst.profile))
            };

            match trans_opt {
                Some(trans) => {
                    for diff in &trans.diffs {
                        match diff.to_value {
                            Some(val) => {
                                inst.shadow.values.insert((part, diff.param_index), val);
                                inst.shadow.rev = inst.shadow.rev.wrapping_add(1);
                                let _ = inst.mux.enqueue_q2(
                                    Q2EditItem {
                                        device_id: inst.device_id,
                                        part,
                                        param_index: diff.param_index,
                                        value: val,
                                        preset_context: None,
                                    },
                                    now_ms,
                                );
                                if let Some(pdef) = inst.profile.param_by_index(diff.param_index)
                                    && pdef.binary_encoding() != BinaryEncoding::JsonOnly
                                    && let Ok(encoded) = (BinaryFrame {
                                        frame_type: if inst.profile.capabilities.two_way {
                                            BinaryFrameType::ParamDelta
                                        } else {
                                            BinaryFrameType::ParamUnconfirmed
                                        },
                                        inst_slot: inst.inst_slot,
                                        part,
                                        param_index: diff.param_index,
                                        raw_value: val,
                                        rev: inst.shadow.rev,
                                    })
                                    .encode(pdef.binary_encoding())
                                {
                                    bin_broadcasts.push(encoded.to_vec());
                                }
                            }
                            None => {
                                inst.shadow.values.remove(&(part, diff.param_index));
                                inst.shadow.rev = inst.shadow.rev.wrapping_add(1);
                            }
                        }
                    }
                    drain_mux_tagged_locked(inst, din_busy, now_ms, &mut tx_packets);
                    led_packets = poll_all_controllers_led_feedback_locked(inst, now_ms);
                    InstrumentHistoryStepResponse {
                        ok: true,
                        applied: true,
                        inst_id: inst_id.to_string(),
                        part,
                        active_slot: trans.active_slot,
                        undo_depth: trans.undo_depth,
                        redo_depth: trans.redo_depth,
                        changed_count: trans.diffs.len(),
                        diffs: trans.diffs,
                    }
                }
                None => InstrumentHistoryStepResponse {
                    ok: true,
                    applied: false,
                    inst_id: inst_id.to_string(),
                    part,
                    active_slot: inst.history.active_slot(inst_id, part),
                    undo_depth: inst.history.undo_depth(inst_id, part),
                    redo_depth: inst.history.redo_depth(inst_id, part),
                    changed_count: 0,
                    diffs: Vec::new(),
                },
            }
        };

        for raw in bin_broadcasts {
            broadcast_binary_locked(&guard, inst_id, raw, None);
        }
        step_resp
    };

    state.send_tagged_packets(tx_packets);
    state.send_led_feedback_packets(&led_packets);
    Json(resp).into_response()
}

async fn post_instrument_history_undo_handler(
    State(state): State<HubState>,
    headers: HeaderMap,
    AxumPath(inst_id): AxumPath<String>,
    Query(query): Query<HistoryPartQuery>,
    body_bytes: Bytes,
) -> Response {
    if let Err(resp) = require_bearer_auth(&headers, &state.token) {
        return resp;
    }
    let part = match parse_optional_history_part(query.part, &body_bytes) {
        Ok(p) => p,
        Err(resp) => return resp,
    };
    apply_history_step(&state, &inst_id, part, true)
}

async fn post_instrument_history_redo_handler(
    State(state): State<HubState>,
    headers: HeaderMap,
    AxumPath(inst_id): AxumPath<String>,
    Query(query): Query<HistoryPartQuery>,
    body_bytes: Bytes,
) -> Response {
    if let Err(resp) = require_bearer_auth(&headers, &state.token) {
        return resp;
    }
    let part = match parse_optional_history_part(query.part, &body_bytes) {
        Ok(p) => p,
        Err(resp) => return resp,
    };
    apply_history_step(&state, &inst_id, part, false)
}

async fn post_controller_event_handler(
    State(state): State<HubState>,
    headers: HeaderMap,
    Json(body): Json<ControllerEventBody>,
) -> Response {
    if let Err(resp) = require_bearer_auth(&headers, &state.token) {
        return resp;
    }
    let controller_id = body.controller_id.trim();
    if controller_id.is_empty() {
        return json_error_response(
            StatusCode::BAD_REQUEST,
            ErrorCode::InvalidSchema,
            "controller_id must not be empty",
        );
    }

    let now_ms = body.ts_ms.unwrap_or_else(now_epoch_ms);

    if let Some(page_id) = body
        .select_page
        .as_deref()
        .map(str::trim)
        .filter(|s| !s.is_empty())
    {
        let mut guard = lock_unpoisoned(&state.inner);
        let target_id = body
            .inst_id
            .clone()
            .or_else(|| resolve_controller_target_inst_locked(&guard, controller_id));
        if let Some(iid) = target_id
            && let Some(inst) = guard.instruments.get_mut(&iid)
        {
            inst.controller_router.select_page(controller_id, page_id);
        }
    }

    let raw_bytes: Vec<u8> = if let Some(explicit) = body.midi {
        if explicit.len() > MAX_CONTROLLER_MIDI_BYTES {
            return json_error_response(
                StatusCode::BAD_REQUEST,
                ErrorCode::ValueOutOfRange,
                format!(
                    "controller MIDI payload exceeds limit ({} > {MAX_CONTROLLER_MIDI_BYTES} bytes)",
                    explicit.len()
                ),
            );
        }
        explicit
    } else {
        let ch = body.channel.unwrap_or(1);
        if !(1..=16).contains(&ch) {
            return json_error_response(
                StatusCode::BAD_REQUEST,
                ErrorCode::ValueOutOfRange,
                "MIDI channel must be in 1..=16",
            );
        }
        let wire_ch = (ch - 1) & 0x0F;
        if let Some(cc) = body.cc {
            let val = body.value.unwrap_or(0).min(127) as u8;
            vec![0xB0 | wire_ch, cc & 0x7F, val]
        } else if let Some(note) = body.note {
            let vel = body.value.unwrap_or(100).min(127) as u8;
            vec![0x90 | wire_ch, note & 0x7F, vel]
        } else if let Some(nrpn) = body.nrpn {
            let val = body.value.unwrap_or(0).min(16_383);
            let status = 0xB0 | wire_ch;
            vec![
                status,
                99,
                ((nrpn >> 7) & 0x7F) as u8,
                status,
                98,
                (nrpn & 0x7F) as u8,
                status,
                6,
                ((val >> 7) & 0x7F) as u8,
                status,
                38,
                (val & 0x7F) as u8,
            ]
        } else if body.select_page.is_some() {
            Vec::new()
        } else {
            return json_error_response(
                StatusCode::BAD_REQUEST,
                ErrorCode::InvalidSchema,
                "provide 'midi' byte array, 'cc', 'nrpn', 'note', or 'select_page'",
            );
        }
    };

    match state.handle_controller_midi(controller_id, body.inst_id.as_deref(), &raw_bytes, now_ms) {
        Ok(resp) => Json(resp).into_response(),
        Err((status, code, msg)) => json_error_response(status, code, msg),
    }
}

// ---------------------------------------------------------------------------
// WebSocket Upgrade & Multi-Client Broker (/v1/ws)
// ---------------------------------------------------------------------------

async fn ws_upgrade(
    State(state): State<HubState>,
    headers: HeaderMap,
    ws: WebSocketUpgrade,
) -> Response {
    // Reject Origin: null and any foreign Origin (anti-CSWSH).
    // Non-browser clients (daw_bridge, CLI) omitting Origin still must pass hello.token auth.
    if let Some(origin) = headers.get(header::ORIGIN) {
        let valid = origin
            .to_str()
            .ok()
            .is_some_and(|o| state.allowlist.is_valid_origin(o));
        if !valid {
            return json_error_response(
                StatusCode::FORBIDDEN,
                ErrorCode::ForbiddenOrigin,
                "WebSocket Origin rejected",
            );
        }
    }

    // HUB-08: cap concurrent unauthenticated handshakes and total authenticated WS clients.
    let Ok(handshake_permit) = state.ws_handshake_sem.clone().try_acquire_owned() else {
        return json_error_response(
            StatusCode::SERVICE_UNAVAILABLE,
            ErrorCode::QueueSaturated,
            "too many pending WebSocket handshakes",
        );
    };
    if lock_unpoisoned(&state.inner).clients.len() >= MAX_WS_CLIENTS {
        return json_error_response(
            StatusCode::SERVICE_UNAVAILABLE,
            ErrorCode::QueueSaturated,
            "maximum WebSocket client limit reached",
        );
    }

    ws.max_message_size(WS_MAX_MESSAGE_BYTES)
        .max_frame_size(WS_MAX_FRAME_BYTES)
        .on_upgrade(move |socket| handle_ws_client(state, socket, handshake_permit))
}

async fn handle_ws_client(
    state: HubState,
    socket: WebSocket,
    handshake_permit: OwnedSemaphorePermit,
) {
    let (mut sink, mut stream) = socket.split();

    // 1. Mandatory `hello` token handshake within 5 seconds (close 4401 otherwise).
    let hello_res = tokio::time::timeout(
        Duration::from_secs(WS_AUTH_DEADLINE_SECS),
        stream.next(),
    )
    .await;

    let (client_kind, _client_name) = match hello_res {
        Ok(Some(Ok(Message::Text(txt)))) => match serde_json::from_str::<WireEnvelope>(&txt) {
            Ok(WireEnvelope {
                message:
                    WireMessage::Hello {
                        client_kind,
                        client_name,
                        token,
                    },
                ..
            }) if constant_time_eq_token(&token, &state.token) => (client_kind, client_name),
            _ => {
                let _ = sink
                    .send(Message::Close(Some(CloseFrame {
                        code: WS_CLOSE_UNAUTHORIZED,
                        reason: "UNAUTHORIZED".into(),
                    })))
                    .await;
                return;
            }
        },
        _ => {
            let _ = sink
                .send(Message::Close(Some(CloseFrame {
                    code: WS_CLOSE_UNAUTHORIZED,
                    reason: "UNAUTHORIZED".into(),
                })))
                .await;
            return;
        }
    };
    // Handshake complete; release pre-auth slot immediately.
    drop(handshake_permit);

    // 2. Register client with bounded queue & send `welcome`.
    let (out_tx, mut out_rx) = mpsc::channel::<Message>(WS_CLIENT_QUEUE_CAP);
    let registered = {
        let mut guard = lock_unpoisoned(&state.inner);
        if guard.clients.len() >= MAX_WS_CLIENTS {
            None
        } else {
            let num = guard.next_client_num;
            guard.next_client_num += 1;
            let client_id = format!("c-{num:04x}");
            let instruments: Vec<InstrumentSummary> = guard
                .instruments
                .values()
                .map(|inst| InstrumentSummary {
                    inst_id: inst.inst_id.clone(),
                    inst_slot: inst.inst_slot,
                    profile_id: inst.profile.meta.id.clone(),
                    schema_hash: inst.compiled_schema.schema_hash.clone(),
                    display_name: inst.display_name.clone(),
                    two_way: inst.profile.capabilities.two_way,
                    online: inst.online,
                    readiness: inst.profile.readiness(),
                    parameter_count: inst.compiled_schema.parameters.len(),
                })
                .collect();
            let welcome = WireEnvelope::new(
                None,
                WireMessage::Welcome {
                    hub_id: guard.hub_id.clone(),
                    client_id: client_id.clone(),
                    ui_bundle_hash: guard.ui_bundle_hash.clone(),
                    instruments,
                },
            );
            guard.clients.insert(
                client_id.clone(),
                ConnectedClient {
                    kind: client_kind,
                    tx: out_tx.clone(),
                    subscribed_parts: BTreeMap::new(),
                    follow_hw_touch: false,
                },
            );
            let any_bridge = guard
                .clients
                .values()
                .any(|c| c.kind == ClientKind::DawBridge);
            Some((client_id, welcome, any_bridge))
        }
    };
    let Some((client_id, welcome_env, any_bridge)) = registered else {
        let _ = sink
            .send(Message::Close(Some(CloseFrame {
                code: 1013,
                reason: "MAX_CLIENTS_REACHED".into(),
            })))
            .await;
        return;
    };
    state.midi.set_daw_bridge_connected(any_bridge);

    if let Ok(json) = serde_json::to_string(&welcome_env) {
        let _ = out_tx.try_send(Message::Text(json.into()));
    }

    // Spawn writer task forwarding queued messages to the WebSocket sink with send timeout.
    let writer = tokio::spawn(async move {
        while let Some(msg) = out_rx.recv().await {
            match tokio::time::timeout(Duration::from_secs(WS_PONG_TIMEOUT_SECS), sink.send(msg))
                .await
            {
                Ok(Ok(())) => {}
                _ => break,
            }
        }
    });

    // 3. Process inbound frames with periodic Ping/Pong liveness detection until disconnect.
    let mut ping_interval = tokio::time::interval(Duration::from_secs(WS_PING_INTERVAL_SECS));
    ping_interval.tick().await;
    let mut awaiting_pong_since: Option<tokio::time::Instant> = None;
    loop {
        tokio::select! {
            maybe_item = stream.next() => {
                let Some(Ok(msg)) = maybe_item else {
                    break;
                };
                awaiting_pong_since = None;
                match msg {
                    Message::Binary(bytes) => {
                        handle_binary_frame(&state, &client_id, client_kind, &bytes, &out_tx);
                    }
                    Message::Text(text) => {
                        handle_text_message(&state, &client_id, client_kind, &text, &out_tx);
                    }
                    Message::Close(_) => break,
                    Message::Pong(_) | Message::Ping(_) => {}
                }
            }
            _ = ping_interval.tick() => {
                if awaiting_pong_since.is_some_and(|t| t.elapsed() >= Duration::from_secs(WS_PONG_TIMEOUT_SECS)) {
                    break;
                }
                if awaiting_pong_since.is_none() {
                    awaiting_pong_since = Some(tokio::time::Instant::now());
                    if out_tx.try_send(Message::Ping(Bytes::new())).is_err() {
                        break;
                    }
                }
            }
        }
    }

    // 4. Cleanup on disconnect: remove client, release locks & ownership, clear stale DAW transport, update soft_thru.
    let any_bridge_left = {
        let mut guard = lock_unpoisoned(&state.inner);
        guard.clients.remove(&client_id);
        let any_left = guard
            .clients
            .values()
            .any(|c| c.kind == ClientKind::DawBridge);
        for inst in guard.instruments.values_mut() {
            inst.shadow.release_client(&client_id);
            if client_kind == ClientKind::DawBridge && !any_left {
                inst.mux.clear_daw_transport();
            }
        }
        any_left
    };
    state.midi.set_daw_bridge_connected(any_bridge_left);
    drop(out_tx);
    let _ = writer.await;
}

fn send_error(
    tx: &mpsc::Sender<Message>,
    seq: Option<u64>,
    code: ErrorCode,
    message: impl Into<String>,
    recoverable: bool,
) {
    let env = WireEnvelope::new(
        seq,
        WireMessage::Error {
            code,
            message: message.into(),
            recoverable,
        },
    );
    if let Ok(s) = serde_json::to_string(&env) {
        let _ = tx.try_send(Message::Text(s.into()));
    }
}

fn send_json(tx: &mpsc::Sender<Message>, seq: Option<u64>, message: WireMessage) {
    let env = WireEnvelope::new(seq, message);
    if let Ok(s) = serde_json::to_string(&env) {
        let _ = tx.try_send(Message::Text(s.into()));
    }
}

fn client_matches_part(client: &ConnectedClient, inst_id: &str, part_opt: Option<u8>) -> bool {
    match client.subscribed_parts.get(inst_id) {
        None => false,
        Some(SubscribeParts::All(_)) => true,
        Some(SubscribeParts::List(list)) => match part_opt {
            None | Some(0) => true,
            Some(p) => list.contains(&p),
        },
    }
}

fn broadcast_binary_locked(
    guard: &HubInner,
    inst_id: &str,
    frame: Vec<u8>,
    exclude_client: Option<&str>,
) {
    let part_opt = frame.get(3).copied();
    let bytes = axum::body::Bytes::from(frame);
    for (cid, client) in &guard.clients {
        if exclude_client == Some(cid.as_str()) {
            continue;
        }
        if client_matches_part(client, inst_id, part_opt) {
            let _ = client.tx.try_send(Message::Binary(bytes.clone()));
        }
    }
}

fn broadcast_json_locked(
    guard: &HubInner,
    inst_id: &str,
    json: String,
    exclude_client: Option<&str>,
) {
    broadcast_json_part_locked(guard, inst_id, None, json, exclude_client);
}

fn broadcast_json_part_locked(
    guard: &HubInner,
    inst_id: &str,
    part_opt: Option<u8>,
    json: String,
    exclude_client: Option<&str>,
) {
    for (cid, client) in &guard.clients {
        if exclude_client == Some(cid.as_str()) {
            continue;
        }
        if client_matches_part(client, inst_id, part_opt) {
            let _ = client.tx.try_send(Message::Text(json.clone().into()));
        }
    }
}

fn broadcast_hw_activity_locked(guard: &HubInner, json: String) {
    for client in guard.clients.values() {
        if client.follow_hw_touch || !client.subscribed_parts.is_empty() {
            let _ = client.tx.try_send(Message::Text(json.clone().into()));
        }
    }
}

fn broadcast_controller_activity_locked(guard: &HubInner, inst_id: &str, json: String) {
    for client in guard.clients.values() {
        if client.kind == ClientKind::Screen
            || client.follow_hw_touch
            || client.subscribed_parts.contains_key(inst_id)
        {
            let _ = client.tx.try_send(Message::Text(json.clone().into()));
        }
    }
}

fn handle_binary_frame(
    state: &HubState,
    client_id: &str,
    client_kind: ClientKind,
    raw: &[u8],
    out_tx: &mpsc::Sender<Message>,
) {
    let (frame_type, inst_slot, part, param_index, _rev) = match BinaryFrame::peek_header(raw) {
        Ok(h) => h,
        Err(err) => {
            send_error(out_tx, None, err.error_code(), err.to_string(), true);
            return;
        }
    };
    if frame_type != BinaryFrameType::ParamSet {
        send_error(
            out_tx,
            None,
            ErrorCode::InvalidSchema,
            format!("client may only send 0x01 binary frames, got {frame_type:?}"),
            true,
        );
        return;
    }
    if part > 32 {
        send_error(
            out_tx,
            None,
            ErrorCode::ValueOutOfRange,
            format!("part {part} out of range (expected 0..=32)"),
            true,
        );
        return;
    }

    let now_ms = now_epoch_ms();
    let din_busy = state.din_tx_busy.load(Ordering::Acquire);
    let mut tx_packets: Vec<TaggedTxPacket> = Vec::new();
    let led_packets: Vec<LedFeedbackPacket>;
    {
        let mut guard = lock_unpoisoned(&state.inner);
        let Some(inst_id) = guard.slot_to_inst.get(&inst_slot).cloned() else {
            send_error(
                out_tx,
                None,
                ErrorCode::UnknownInstrument,
                format!("unknown inst_slot {inst_slot}"),
                true,
            );
            return;
        };
        let encoded_opt = {
            let Some(inst) = guard.instruments.get_mut(&inst_id) else {
                return;
            };
            let Some(param) = inst.profile.param_by_index(param_index).cloned() else {
                send_error(
                    out_tx,
                    None,
                    ErrorCode::UnknownParam,
                    format!("unknown param_index {param_index}"),
                    true,
                );
                return;
            };
            let enc = param.binary_encoding();
            if enc == BinaryEncoding::JsonOnly {
                send_error(
                    out_tx,
                    None,
                    ErrorCode::BinaryUnsupportedType,
                    format!(
                        "parameter '{}' requires JSON param_set (not 12-byte binary)",
                        param.id
                    ),
                    true,
                );
                return;
            }
            let decoded = match BinaryFrame::decode(raw, enc) {
                Ok(d) => d,
                Err(err) => {
                    send_error(out_tx, None, err.error_code(), err.to_string(), true);
                    return;
                }
            };
            let [min, max] = param.range;
            if decoded.raw_value < min || decoded.raw_value > max {
                send_error(
                    out_tx,
                    None,
                    ErrorCode::ValueOutOfRange,
                    format!(
                        "value {} out of range [{min}, {max}] for '{}'",
                        decoded.raw_value, param.id
                    ),
                    true,
                );
                return;
            }

            let in_gesture = inst.shadow.gesture_owner(part, param_index, now_ms) == Some(client_id);
            let pre_vals = (!in_gesture && client_kind != ClientKind::DawBridge)
                .then(|| HistoryEngine::extract_part_values(&inst.shadow, part));

            let outcome = match inst.shadow.apply_client_write(
                client_id,
                client_kind,
                part,
                param_index,
                decoded.raw_value,
                now_ms,
            ) {
                Ok(o) => o,
                Err(code) => {
                    send_error(
                        out_tx,
                        None,
                        code,
                        format!("parameter '{}' is locked by another client", param.id),
                        true,
                    );
                    return;
                }
            };

            if outcome.suppressed_by_lock {
                return;
            }

            if let Some(pre) = pre_vals
                && pre.get(&param_index).copied() != Some(outcome.value)
            {
                inst.history.record_snapshot(&inst_id, part, pre);
            }
            if inst
                .profile
                .codecs
                .get(&param.codec_ref)
                .is_some_and(|c| {
                    c.kind == CodecKind::MidiCc
                        || (c.kind == CodecKind::MidiNrpn
                            && !inst.profile.param_uses_14bit_nrpn(&param))
                })
            {
                let rt = decode_cc_wire_value(&param, encode_cc_wire_value(&param, outcome.value));
                if rt != outcome.value {
                    inst.shadow.record_hub_tx(part, param_index, rt, now_ms);
                }
            }

            if let Err(err) = inst.mux.enqueue_q2(
                Q2EditItem {
                    device_id: inst.device_id,
                    part,
                    param_index,
                    value: outcome.value,
                    preset_context: None,
                },
                now_ms,
            ) {
                send_error(out_tx, None, err.error_code(), err.to_string(), true);
                return;
            }
            drain_mux_tagged_locked(inst, din_busy, now_ms, &mut tx_packets);
            led_packets = poll_all_controllers_led_feedback_locked(inst, now_ms);

            let out_type = if inst.profile.capabilities.two_way {
                BinaryFrameType::ParamDelta
            } else {
                BinaryFrameType::ParamUnconfirmed
            };
            let delta_frame = BinaryFrame {
                frame_type: out_type,
                inst_slot,
                part,
                param_index,
                raw_value: outcome.value,
                rev: outcome.rev,
            };
            delta_frame.encode(enc).ok().map(|b| b.to_vec())
        };

        if let Some(encoded) = encoded_opt {
            broadcast_binary_locked(&guard, &inst_id, encoded, None);
        }
    }

    state.send_tagged_packets(tx_packets);
    state.send_led_feedback_packets(&led_packets);
}

fn handle_text_message(
    state: &HubState,
    client_id: &str,
    client_kind: ClientKind,
    text: &str,
    out_tx: &mpsc::Sender<Message>,
) {
    let env: WireEnvelope = match serde_json::from_str(text) {
        Ok(e) => e,
        Err(err) => {
            send_error(
                out_tx,
                None,
                ErrorCode::InvalidSchema,
                format!("malformed JSON envelope: {err}"),
                true,
            );
            return;
        }
    };
    let seq = env.seq;
    let now_ms = now_epoch_ms();
    let din_busy = state.din_tx_busy.load(Ordering::Acquire);
    let mut tx_packets: Vec<TaggedTxPacket> = Vec::new();
    let mut led_packets: Vec<LedFeedbackPacket> = Vec::new();

    match env.message {
        WireMessage::Hello { .. } => {
            // Already authenticated.
        }
        WireMessage::Subscribe {
            inst_id,
            parts,
            follow_hw_touch,
        } => {
            let mut guard = lock_unpoisoned(&state.inner);
            if !guard.instruments.contains_key(&inst_id) {
                send_error(
                    out_tx,
                    seq,
                    ErrorCode::UnknownInstrument,
                    format!("unknown instrument '{inst_id}'"),
                    true,
                );
                return;
            }
            if let Some(client) = guard.clients.get_mut(client_id) {
                client.subscribed_parts.insert(inst_id.clone(), parts);
                client.follow_hw_touch = follow_hw_touch;
            }
            if let Some(inst) = guard.instruments.get(&inst_id) {
                let snap = inst.shadow.to_state_snapshot(
                    &inst.inst_id,
                    inst.inst_slot,
                    &inst.compiled_schema.schema_hash,
                    inst.mux.transport_playing(),
                );
                send_json(out_tx, seq, snap);
            }
        }
        WireMessage::GestureBegin {
            inst_id,
            part,
            param_id,
        } => {
            if part > 32 {
                send_error(
                    out_tx,
                    seq,
                    ErrorCode::ValueOutOfRange,
                    format!("part {part} out of range (expected 0..=32)"),
                    true,
                );
                return;
            }
            let mut guard = lock_unpoisoned(&state.inner);
            let gesture_json = {
                let Some(inst) = guard.instruments.get_mut(&inst_id) else {
                    send_error(
                        out_tx,
                        seq,
                        ErrorCode::UnknownInstrument,
                        format!("unknown instrument '{inst_id}'"),
                        true,
                    );
                    return;
                };
                let Some(param) = inst.profile.param_by_id(&param_id).cloned() else {
                    send_error(
                        out_tx,
                        seq,
                        ErrorCode::UnknownParam,
                        format!("unknown param '{param_id}'"),
                        true,
                    );
                    return;
                };
                let pre = HistoryEngine::extract_part_values(&inst.shadow, part);
                if let Err(code) = inst
                    .shadow
                    .begin_gesture(client_id, part, param.index, now_ms)
                {
                    send_error(
                        out_tx,
                        seq,
                        code,
                        format!("param '{param_id}' is gesture-locked by another client"),
                        true,
                    );
                    return;
                }
                inst.history.begin_gesture_coalesce(&inst_id, part, &pre);
                serde_json::to_string(&WireEnvelope::new(
                    seq,
                    WireMessage::GestureBegin {
                        inst_id: inst_id.clone(),
                        part,
                        param_id,
                    },
                ))
                .ok()
            };
            if let Some(txt) = gesture_json {
                broadcast_json_part_locked(&guard, &inst_id, Some(part), txt, Some(client_id));
            }
        }
        WireMessage::GestureEnd {
            inst_id,
            part,
            param_id,
            final_value,
        } => {
            if part > 32 {
                send_error(
                    out_tx,
                    seq,
                    ErrorCode::ValueOutOfRange,
                    format!("part {part} out of range (expected 0..=32)"),
                    true,
                );
                return;
            }
            let mut guard = lock_unpoisoned(&state.inner);
            let (bin_opt, gesture_json_opt) = {
                let Some(inst) = guard.instruments.get_mut(&inst_id) else {
                    send_error(
                        out_tx,
                        seq,
                        ErrorCode::UnknownInstrument,
                        format!("unknown instrument '{inst_id}'"),
                        true,
                    );
                    return;
                };
                let Some(param) = inst.profile.param_by_id(&param_id).cloned() else {
                    send_error(
                        out_tx,
                        seq,
                        ErrorCode::UnknownParam,
                        format!("unknown param '{param_id}'"),
                        true,
                    );
                    return;
                };
                let Some(val) = json_to_i32(&final_value) else {
                    send_error(
                        out_tx,
                        seq,
                        ErrorCode::ValueOutOfRange,
                        format!("non-integer final_value for '{param_id}'"),
                        true,
                    );
                    return;
                };
                let [min, max] = param.range;
                let clamped = val.clamp(min, max);
                match inst
                    .shadow
                    .end_gesture(client_id, part, param.index, clamped, now_ms)
                {
                    Ok(out) => {
                        let post = HistoryEngine::extract_part_values(&inst.shadow, part);
                        inst.history.commit_gesture_coalesce(&inst_id, part, &post);
                        let _ = inst.mux.enqueue_q2(
                            Q2EditItem {
                                device_id: inst.device_id,
                                part,
                                param_index: param.index,
                                value: out.value,
                                preset_context: None,
                            },
                            now_ms,
                        );
                        drain_mux_tagged_locked(inst, din_busy, now_ms, &mut tx_packets);
                        led_packets = poll_all_controllers_led_feedback_locked(inst, now_ms);

                        let enc = param.binary_encoding();
                        let bin_opt = if enc != BinaryEncoding::JsonOnly {
                            (BinaryFrame {
                                frame_type: if inst.profile.capabilities.two_way {
                                    BinaryFrameType::ParamDelta
                                } else {
                                    BinaryFrameType::ParamUnconfirmed
                                },
                                inst_slot: inst.inst_slot,
                                part,
                                param_index: param.index,
                                raw_value: out.value,
                                rev: out.rev,
                            })
                            .encode(enc)
                            .ok()
                            .map(|b| b.to_vec())
                        } else {
                            None
                        };
                        let gjson = serde_json::to_string(&WireEnvelope::new(
                            seq,
                            WireMessage::GestureEnd {
                                inst_id: inst_id.clone(),
                                part,
                                param_id,
                                final_value: serde_json::json!(out.value),
                            },
                        ))
                        .ok();
                        (bin_opt, gjson)
                    }
                    Err(code) => {
                        send_error(out_tx, seq, code, "gesture locked by another client", true);
                        return;
                    }
                }
            };

            if let Some(bin) = bin_opt {
                broadcast_binary_locked(&guard, &inst_id, bin, None);
            }
            if let Some(gtxt) = gesture_json_opt {
                broadcast_json_part_locked(&guard, &inst_id, Some(part), gtxt, Some(client_id));
            }
        }
        WireMessage::ParamSet {
            inst_id,
            part,
            changes,
        } => {
            if part > 32 {
                send_error(
                    out_tx,
                    seq,
                    ErrorCode::ValueOutOfRange,
                    format!("part {part} out of range (expected 0..=32)"),
                    true,
                );
                return;
            }
            let mut bin_broadcasts: Vec<Vec<u8>> = Vec::new();
            let mut guard = lock_unpoisoned(&state.inner);
            {
                let Some(inst) = guard.instruments.get_mut(&inst_id) else {
                    send_error(
                        out_tx,
                        seq,
                        ErrorCode::UnknownInstrument,
                        format!("unknown instrument '{inst_id}'"),
                        true,
                    );
                    return;
                };
                let pre_vals = (client_kind != ClientKind::DawBridge)
                    .then(|| HistoryEngine::extract_part_values(&inst.shadow, part));
                let mut record_history = false;

                for (key, val_json) in changes {
                    let param = inst.profile.param_by_id(&key).cloned().or_else(|| {
                        key.parse::<u16>()
                            .ok()
                            .and_then(|i| inst.profile.param_by_index(i).cloned())
                    });
                    let Some(param) = param else {
                        send_error(
                            out_tx,
                            seq,
                            ErrorCode::UnknownParam,
                            format!("unknown param '{key}'"),
                            true,
                        );
                        continue;
                    };
                    if let Some(s) = val_json.as_str() {
                        if param.value_type != ValueType::Str {
                            send_error(
                                out_tx,
                                seq,
                                ErrorCode::ValueOutOfRange,
                                format!("string value not allowed for non-string param '{}'", param.id),
                                true,
                            );
                            continue;
                        }
                        if s.len() > MAX_WS_STRING_BYTES {
                            send_error(
                                out_tx,
                                seq,
                                ErrorCode::ValueOutOfRange,
                                format!(
                                    "string value for '{}' exceeds {MAX_WS_STRING_BYTES} bytes",
                                    param.id
                                ),
                                true,
                            );
                            continue;
                        }
                        inst.shadow
                            .string_values
                            .insert((part, param.index), s.to_string());
                        inst.shadow.rev = inst.shadow.rev.wrapping_add(1);
                        continue;
                    }
                    let Some(val) = json_to_i32(&val_json) else {
                        send_error(
                            out_tx,
                            seq,
                            ErrorCode::ValueOutOfRange,
                            format!("unsupported value type for '{key}'"),
                            true,
                        );
                        continue;
                    };
                    let [min, max] = param.range;
                    if val < min || val > max {
                        send_error(
                            out_tx,
                            seq,
                            ErrorCode::ValueOutOfRange,
                            format!("value {val} out of range [{min}, {max}] for '{}'", param.id),
                            true,
                        );
                        continue;
                    }
                    let in_gesture =
                        inst.shadow.gesture_owner(part, param.index, now_ms) == Some(client_id);
                    match inst.shadow.apply_client_write(
                        client_id,
                        client_kind,
                        part,
                        param.index,
                        val,
                        now_ms,
                    ) {
                        Ok(out) if !out.suppressed_by_lock => {
                            if !in_gesture
                                && pre_vals
                                    .as_ref()
                                    .is_some_and(|m| m.get(&param.index).copied() != Some(out.value))
                            {
                                record_history = true;
                            }
                            if inst
                                .profile
                                .codecs
                                .get(&param.codec_ref)
                                .is_some_and(|c| {
                                    c.kind == CodecKind::MidiCc
                                        || (c.kind == CodecKind::MidiNrpn
                                            && !inst.profile.param_uses_14bit_nrpn(&param))
                                })
                            {
                                let rt = decode_cc_wire_value(
                                    &param,
                                    encode_cc_wire_value(&param, out.value),
                                );
                                if rt != out.value {
                                    inst.shadow.record_hub_tx(part, param.index, rt, now_ms);
                                }
                            }
                            let _ = inst.mux.enqueue_q2(
                                Q2EditItem {
                                    device_id: inst.device_id,
                                    part,
                                    param_index: param.index,
                                    value: out.value,
                                    preset_context: None,
                                },
                                now_ms,
                            );
                            let enc = param.binary_encoding();
                            if enc != BinaryEncoding::JsonOnly
                                && let Ok(encoded) = (BinaryFrame {
                                    frame_type: if inst.profile.capabilities.two_way {
                                        BinaryFrameType::ParamDelta
                                    } else {
                                        BinaryFrameType::ParamUnconfirmed
                                    },
                                    inst_slot: inst.inst_slot,
                                    part,
                                    param_index: param.index,
                                    raw_value: out.value,
                                    rev: out.rev,
                                })
                                .encode(enc)
                            {
                                bin_broadcasts.push(encoded.to_vec());
                            }
                        }
                        Ok(_) => {}
                        Err(code) => {
                            send_error(
                                out_tx,
                                seq,
                                code,
                                "gesture locked by another client",
                                true,
                            );
                        }
                    }
                }
                if record_history && let Some(pre) = pre_vals {
                    inst.history.record_snapshot(&inst_id, part, pre);
                }
                drain_mux_tagged_locked(inst, din_busy, now_ms, &mut tx_packets);
                led_packets = poll_all_controllers_led_feedback_locked(inst, now_ms);
            }
            for b in bin_broadcasts {
                broadcast_binary_locked(&guard, &inst_id, b, None);
            }
        }
        WireMessage::PresetSearch {
            inst_id,
            query,
            category,
            limit,
        } => {
            let hits: Vec<PresetHit> = {
                let guard = lock_unpoisoned(&state.inner);
                let Some(inst) = guard.instruments.get(&inst_id) else {
                    send_error(
                        out_tx,
                        seq,
                        ErrorCode::UnknownInstrument,
                        format!("unknown instrument '{inst_id}'"),
                        true,
                    );
                    return;
                };
                match guard.db.search_presets(
                    &inst.profile.meta.id,
                    &query,
                    category.as_deref(),
                    limit.unwrap_or(50).clamp(1, MAX_PRESET_SEARCH_LIMIT),
                ) {
                    Ok(h) => h,
                    Err(err) => {
                        send_error(out_tx, seq, err.error_code(), err.to_string(), true);
                        return;
                    }
                }
            };
            send_json(out_tx, seq, WireMessage::PresetResults { hits });
        }
        WireMessage::PresetAudition {
            inst_id,
            part,
            preset_id,
        } => {
            if part > 32 {
                send_error(
                    out_tx,
                    seq,
                    ErrorCode::ValueOutOfRange,
                    format!("part {part} out of range (expected 0..=32)"),
                    true,
                );
                return;
            }
            if preset_id.len() > MAX_WS_STRING_BYTES {
                send_error(
                    out_tx,
                    seq,
                    ErrorCode::ValueOutOfRange,
                    format!("preset_id exceeds {MAX_WS_STRING_BYTES} bytes"),
                    true,
                );
                return;
            }
            // RAM-only audition: never auto-write User Flash!
            let mut guard = lock_unpoisoned(&state.inner);
            let mut bin_broadcasts: Vec<Vec<u8>> = Vec::new();
            {
                let HubInner {
                    instruments, db, ..
                } = &mut *guard;
                let Some(inst) = instruments.get_mut(&inst_id) else {
                    send_error(
                        out_tx,
                        seq,
                        ErrorCode::UnknownInstrument,
                        format!("unknown instrument '{inst_id}'"),
                        true,
                    );
                    return;
                };
                let preset = db
                    .get_preset(&preset_id)
                    .ok()
                    .flatten()
                    .filter(|p| p.inst_profile_id == inst.profile.meta.id);
                let params_json: Option<String> = db
                    .conn()
                    .query_row(
                        "SELECT params_json FROM presets WHERE preset_id = ?1 AND inst_profile_id = ?2",
                        [preset_id.as_str(), inst.profile.meta.id.as_str()],
                        |row| row.get(0),
                    )
                    .ok();

                if let Some(p) = preset {
                    let pre_vals = HistoryEngine::extract_part_values(&inst.shadow, part);
                    inst.shadow.active_presets.insert(
                        part,
                        ActivePresetInfo {
                            name: p.name.clone(),
                            category: if p.category.is_empty() {
                                None
                            } else {
                                Some(p.category.clone())
                            },
                        },
                    );
                    inst.shadow.rev = inst.shadow.rev.wrapping_add(1);

                    // Parse params_json (object mapping param_id or numeric index -> i32) and update ShadowState.
                    let mut parsed_params_by_id: BTreeMap<String, i32> = BTreeMap::new();
                    let mut resolved_params: Vec<(patchscreen_core::profile::ParameterDef, i32)> =
                        Vec::new();
                    if let Some(raw_json) = params_json
                        && let Ok(serde_json::Value::Object(map)) =
                            serde_json::from_str::<serde_json::Value>(&raw_json)
                    {
                        for (key, val_json) in map {
                            let param = inst.profile.param_by_id(&key).cloned().or_else(|| {
                                key.parse::<u16>()
                                    .ok()
                                    .and_then(|i| inst.profile.param_by_index(i).cloned())
                            });
                            let Some(param) = param else {
                                continue;
                            };
                            let Some(val) = json_to_i32(&val_json) else {
                                continue;
                            };
                            let [min, max] = param.range;
                            let clamped = val.clamp(min, max);
                            inst.shadow.values.insert((part, param.index), clamped);
                            inst.shadow.rev = inst.shadow.rev.wrapping_add(1);
                            parsed_params_by_id.insert(param.id.clone(), clamped);
                            resolved_params.push((param.clone(), clamped));
                            let enc = param.binary_encoding();
                            if enc != BinaryEncoding::JsonOnly
                                && let Ok(encoded) = (BinaryFrame {
                                    frame_type: if inst.profile.capabilities.two_way {
                                        BinaryFrameType::ParamDelta
                                    } else {
                                        BinaryFrameType::ParamUnconfirmed
                                    },
                                    inst_slot: inst.inst_slot,
                                    part,
                                    param_index: param.index,
                                    raw_value: clamped,
                                    rev: inst.shadow.rev,
                                })
                                .encode(enc)
                            {
                                bin_broadcasts.push(encoded.to_vec());
                            }
                        }
                    }

                    // Prefer single-patch RAM Edit Buffer SysEx dump when available, avoiding lossy partial Q2 sprays.
                    let mut covered_by_eb = BTreeSet::new();
                    let raw_blob_opt = (!p.raw_blob.is_empty()).then_some(p.raw_blob.as_slice());
                    if (raw_blob_opt.is_some() || !parsed_params_by_id.is_empty())
                        && let Some(storage) = &inst.profile.storage
                        && let Ok(Some((eb_frames, covered))) = storage.encode_edit_buffer_dump(
                            &inst.profile,
                            inst.device_id,
                            part,
                            Some(&p.name),
                            &parsed_params_by_id,
                            raw_blob_opt,
                        )
                        && !eb_frames.is_empty()
                    {
                        for frame in eb_frames {
                            inst.mux.enqueue_q1(frame, now_ms);
                        }
                        covered_by_eb = covered;
                    }

                    for (param, clamped) in resolved_params {
                        if covered_by_eb.contains(&param.id) {
                            continue;
                        }
                        let _ = inst.mux.enqueue_q2(
                            Q2EditItem {
                                device_id: inst.device_id,
                                part,
                                param_index: param.index,
                                value: clamped,
                                preset_context: None,
                            },
                            now_ms,
                        );
                    }
                    let post_vals = HistoryEngine::extract_part_values(&inst.shadow, part);
                    if post_vals != pre_vals {
                        inst.history.record_snapshot(&inst_id, part, pre_vals);
                    }
                    inst.history.seed_baseline(&inst_id, part, post_vals);
                    drain_mux_tagged_locked(inst, din_busy, now_ms, &mut tx_packets);
                    led_packets = poll_all_controllers_led_feedback_locked(inst, now_ms);
                } else {
                    // Browser-local or unknown preset fallback: update display label without error toast.
                    inst.shadow.active_presets.insert(
                        part,
                        ActivePresetInfo {
                            name: preset_id,
                            category: None,
                        },
                    );
                    inst.shadow.rev = inst.shadow.rev.wrapping_add(1);
                }
            }
            for b in bin_broadcasts {
                broadcast_binary_locked(&guard, &inst_id, b, None);
            }
        }
        WireMessage::SnapshotPush { inst_id, part } => {
            if part.is_some_and(|p| p > 32) {
                send_error(
                    out_tx,
                    seq,
                    ErrorCode::ValueOutOfRange,
                    "part out of range (expected 0..=32)",
                    true,
                );
                return;
            }
            let mut guard = lock_unpoisoned(&state.inner);
            let Some(inst) = guard.instruments.get_mut(&inst_id) else {
                send_error(
                    out_tx,
                    seq,
                    ErrorCode::UnknownInstrument,
                    format!("unknown instrument '{inst_id}'"),
                    true,
                );
                return;
            };
            let items: Vec<Q2EditItem> = inst
                .shadow
                .values
                .iter()
                .filter(|&(&(p, _), _)| part.is_none_or(|want| want == p))
                .map(|(&(p, idx), &val)| Q2EditItem {
                    device_id: inst.device_id,
                    part: p,
                    param_index: idx,
                    value: val,
                    preset_context: None,
                })
                .collect();
            for item in items {
                let _ = inst.mux.enqueue_q2(item, now_ms);
            }
            drain_mux_tagged_locked(inst, din_busy, now_ms, &mut tx_packets);
            led_packets = poll_all_controllers_led_feedback_locked(inst, now_ms);
        }
        WireMessage::ControlRename {
            inst_id,
            part,
            param_id,
            label,
        } => {
            if part.is_some_and(|p| p > 32) {
                send_error(
                    out_tx,
                    seq,
                    ErrorCode::ValueOutOfRange,
                    "part out of range (expected 0..=32)",
                    true,
                );
                return;
            }
            if label.len() > MAX_WS_STRING_BYTES {
                send_error(
                    out_tx,
                    seq,
                    ErrorCode::ValueOutOfRange,
                    format!("label exceeds {MAX_WS_STRING_BYTES} bytes"),
                    true,
                );
                return;
            }
            let mut guard = lock_unpoisoned(&state.inner);
            if let Some(inst) = guard.instruments.get_mut(&inst_id)
                && let Some(param) = inst.profile.param_by_id(&param_id)
            {
                inst.shadow
                    .custom_labels
                    .insert((part.unwrap_or(0), param.index), label.clone());
            }
            let broadcast = WireEnvelope::new(
                seq,
                WireMessage::ControlRename {
                    inst_id: inst_id.clone(),
                    part,
                    param_id,
                    label,
                },
            );
            if let Ok(json) = serde_json::to_string(&broadcast) {
                broadcast_json_part_locked(&guard, &inst_id, part, json, None);
            }
        }
        WireMessage::PartClaim {
            inst_id,
            mode,
            part,
            project_key,
            bridge_label,
            force,
        } => {
            let mut guard = lock_unpoisoned(&state.inner);
            let Some(inst) = guard.instruments.get_mut(&inst_id) else {
                send_error(
                    out_tx,
                    seq,
                    ErrorCode::UnknownInstrument,
                    format!("unknown instrument '{inst_id}'"),
                    true,
                );
                return;
            };
            match inst.shadow.claim_part(
                client_id,
                mode,
                part,
                &project_key,
                &bridge_label,
                force,
            ) {
                Ok(owner) => {
                    send_json(
                        out_tx,
                        seq,
                        WireMessage::PartClaimAck {
                            inst_id,
                            accepted: true,
                            mode,
                            part,
                            project_key,
                            active_owner: Some(owner),
                            conflict_owner: None,
                        },
                    );
                }
                Err(conflict) => {
                    send_json(
                        out_tx,
                        seq,
                        WireMessage::PartClaimAck {
                            inst_id: inst_id.clone(),
                            accepted: false,
                            mode,
                            part,
                            project_key,
                            active_owner: None,
                            conflict_owner: Some(conflict.clone()),
                        },
                    );
                    send_error(
                        out_tx,
                        seq,
                        ErrorCode::OwnershipConflict,
                        format!(
                            "{} is currently claimed by {} ({})",
                            match mode {
                                ClaimMode::Multi => "multi scope".to_string(),
                                ClaimMode::Part => format!("part {}", part.unwrap_or(1)),
                            },
                            conflict.label,
                            conflict.project_key
                        ),
                        true,
                    );
                }
            }
        }
        WireMessage::RecallSnapshot {
            inst_id,
            project_key,
            tier,
            parts,
            focused_edit_part,
            allow_flash_writes,
        } => {
            handle_recall_snapshot(
                state,
                client_id,
                seq,
                inst_id,
                project_key,
                tier,
                parts,
                focused_edit_part,
                allow_flash_writes,
                now_ms,
                out_tx,
                &mut tx_packets,
                &mut led_packets,
            );
        }
        WireMessage::RecallCancel {
            inst_id,
            target_seq,
        } => {
            let mut guard = lock_unpoisoned(&state.inner);
            let cancel_outcome = {
                let Some(inst) = guard.instruments.get_mut(&inst_id) else {
                    send_error(
                        out_tx,
                        seq,
                        ErrorCode::UnknownInstrument,
                        format!("unknown instrument '{inst_id}'"),
                        true,
                    );
                    return;
                };
                let meta_opt = if target_seq == 0 {
                    inst.active_recall_jobs
                        .keys()
                        .next()
                        .copied()
                        .and_then(|k| inst.active_recall_jobs.remove(&k))
                } else {
                    inst.active_recall_jobs.remove(&target_seq)
                };
                let mut canceled = false;
                if let Some(ref meta) = meta_opt {
                    for &jid in &meta.q3_job_ids {
                        if inst.mux.cancel_q3_dump(Some(jid)) {
                            canceled = true;
                        }
                    }
                }
                if inst.mux.cancel_q3_dump(Some(target_seq)) {
                    canceled = true;
                }
                if !canceled && (target_seq == 0 || inst.active_recall_seq == Some(target_seq)) {
                    canceled = inst.mux.cancel_q3_dump(None);
                }

                // Drain immediately so any open partial SysEx closing `[0xF7]` transmits cleanly
                // and `q3_packets_remaining()` drops to `0` (`pending_leases` are discarded!).
                drain_mux_tagged_locked(inst, din_busy, now_ms, &mut tx_packets);
                reset_instrument_after_sysex_locked(inst);

                if canceled || meta_opt.is_some() || inst.active_recall_seq == Some(target_seq) {
                    if inst.active_recall_seq == Some(target_seq)
                        || inst.mux.q3_packets_remaining() == 0
                    {
                        inst.active_recall_seq = None;
                    }
                    Some(meta_opt)
                } else {
                    None
                }
            };

            if let Some(meta_opt) = cancel_outcome {
                let (
                    resp_seq,
                    project_key,
                    tier,
                    parts_total,
                    bytes_sent,
                    elapsed_ms,
                    origin_cid,
                    origin_tx_opt,
                ) = match meta_opt {
                    Some(m) => (
                        m.seq.or(Some(target_seq)),
                        m.project_key,
                        m.tier,
                        m.parts_total,
                        m.non_q3_bytes_planned + m.q3_bytes_sent,
                        m.started_at.elapsed().as_millis() as u64,
                        Some(m.origin_client_id),
                        Some(m.origin_tx),
                    ),
                    None => (
                        Some(target_seq),
                        String::new(),
                        RecallTier::Tier2bScratchSlots,
                        0,
                        0,
                        0,
                        None,
                        None,
                    ),
                };
                let progress_msg = WireMessage::RecallProgress {
                    inst_id: inst_id.clone(),
                    tier,
                    parts_done: 0,
                    parts_total,
                    bytes_sent,
                    eta_ms: 0,
                    cancelable: false,
                };
                let result_msg = WireMessage::RecallResult {
                    inst_id: inst_id.clone(),
                    project_key,
                    tier,
                    status: RecallStatus::Canceled,
                    bytes_sent,
                    elapsed_ms,
                    flash_writes_count: 0,
                    cache_hits: 0,
                    skipped_parts: Vec::new(),
                    warnings: vec!["canceled by client".to_string()],
                };
                send_json(out_tx, resp_seq, result_msg.clone());
                if let Some(ref o_cid) = origin_cid
                    && o_cid != client_id
                    && let Some(ref o_tx) = origin_tx_opt
                {
                    send_json(o_tx, resp_seq, result_msg.clone());
                }
                if let Ok(pjson) = serde_json::to_string(&WireEnvelope::new(resp_seq, progress_msg))
                {
                    broadcast_json_locked(&guard, &inst_id, pjson, Some(client_id));
                }
                if let Ok(rjson) = serde_json::to_string(&WireEnvelope::new(resp_seq, result_msg)) {
                    for (cid, client) in &guard.clients {
                        if cid == client_id || origin_cid.as_deref() == Some(cid.as_str()) {
                            continue;
                        }
                        if client_matches_part(client, &inst_id, None) {
                            let _ = client.tx.try_send(Message::Text(rjson.clone().into()));
                        }
                    }
                }
            }
        }
        WireMessage::TransportState {
            inst_id,
            playing,
            bpm,
            source,
        } => {
            let mut guard = lock_unpoisoned(&state.inner);
            let json_opt = if let Some(inst) = guard.instruments.get_mut(&inst_id) {
                if source == TransportSource::DawBridge && client_kind == ClientKind::DawBridge {
                    inst.mux.set_daw_transport(playing, bpm);
                }
                serde_json::to_string(&WireEnvelope::new(
                    seq,
                    WireMessage::TransportState {
                        inst_id: inst_id.clone(),
                        playing,
                        bpm,
                        source,
                    },
                ))
                .ok()
            } else {
                None
            };
            if let Some(json) = json_opt {
                broadcast_json_locked(&guard, &inst_id, json, None);
            }
        }
        WireMessage::AutomationMapUpdate {
            inst_id,
            project_key,
            mode,
            part,
            slots,
        } => {
            let guard = lock_unpoisoned(&state.inner);
            let env = WireEnvelope::new(
                seq,
                WireMessage::AutomationMapUpdate {
                    inst_id: inst_id.clone(),
                    project_key,
                    mode,
                    part,
                    slots,
                },
            );
            if let Ok(json) = serde_json::to_string(&env) {
                broadcast_json_part_locked(&guard, &inst_id, part, json, None);
            }
        }
        _ => {}
    }

    state.send_tagged_packets(tx_packets);
    state.send_led_feedback_packets(&led_packets);
}

#[allow(clippy::too_many_arguments)]
fn handle_recall_snapshot(
    state: &HubState,
    client_id: &str,
    seq: Option<u64>,
    inst_id: String,
    project_key: String,
    tier: RecallTier,
    parts: Vec<RecallPartState>,
    focused_edit_part: Option<u8>,
    allow_flash_writes: bool,
    now_ms: u64,
    out_tx: &mpsc::Sender<Message>,
    tx_packets: &mut Vec<TaggedTxPacket>,
    led_packets: &mut Vec<LedFeedbackPacket>,
) {
    let start = std::time::Instant::now();
    let din_busy = state.din_tx_busy.load(Ordering::Acquire);
    let mut bin_broadcasts: Vec<Vec<u8>> = Vec::new();

    let immediate_result_opt = {
        let mut guard = lock_unpoisoned(&state.inner);
        let (imm_res, progress_json_opt) = {
            let HubInner {
                instruments, db, ..
            } = &mut *guard;
            let Some(inst) = instruments.get_mut(&inst_id) else {
                send_error(
                    out_tx,
                    seq,
                    ErrorCode::UnknownInstrument,
                    format!("unknown instrument '{inst_id}'"),
                    true,
                );
                return;
            };
            let effective_pkt_delay_ms = inst.mux.q2_packet_delay_ms();
            // `allow_flash_writes` in the message is only a request: bridges copy it from plugin
            // state saved inside a DAW project, which may have been authored on another machine.
            // Writing to the synth's Flash needs the owner's own opt-in for this instrument on
            // this Hub (Settings -> Tier 2B / bridge config `allow_flash_writes`). A failed
            // settings read denies.
            let flash_writes_enabled_here = db
                .get_settings(
                    &inst_id,
                    &inst.profile.meta.id,
                    &inst.display_name,
                    inst.device_id,
                    inst.profile.capabilities.packet_delay_ms.default,
                )
                .map(|s| s.tier2b_enabled)
                .unwrap_or(false);
            let allow_flash_writes = allow_flash_writes && flash_writes_enabled_here;
            let dump_blobs = load_recall_dump_blobs(db, inst, &parts);
            let req = RecallRequest {
                seq,
                inst_id: inst_id.clone(),
                device_id: inst.device_id,
                project_key: project_key.clone(),
                tier,
                parts: parts.clone(),
                focused_edit_part,
                allow_flash_writes,
                pkt_delay_ms: effective_pkt_delay_ms,
                dump_blobs,
            };
            let plan = match RecallEngine::plan_recall_deferred(
                &inst.profile,
                &mut inst.shadow,
                db,
                &req,
                now_ms,
            ) {
                Ok(p) => p,
                Err(err) => {
                    send_error(out_tx, seq, err.error_code(), err.to_string(), true);
                    return;
                }
            };

            for msg in plan.q1_messages {
                inst.mux.enqueue_q1(msg, now_ms);
            }
            for edit in plan.q2_edits {
                inst.shadow
                    .values
                    .insert((edit.part, edit.param_index), edit.value);
                inst.shadow.rev = inst.shadow.rev.wrapping_add(1);
                if let Some(p) = inst.profile.param_by_index(edit.param_index)
                    && p.binary_encoding() != BinaryEncoding::JsonOnly
                    && let Ok(encoded) = (BinaryFrame {
                        frame_type: if inst.profile.capabilities.two_way {
                            BinaryFrameType::ParamDelta
                        } else {
                            BinaryFrameType::ParamUnconfirmed
                        },
                        inst_slot: inst.inst_slot,
                        part: edit.part,
                        param_index: edit.param_index,
                        raw_value: edit.value,
                        rev: inst.shadow.rev,
                    })
                    .encode(p.binary_encoding())
                {
                    bin_broadcasts.push(encoded.to_vec());
                }
                let _ = inst.mux.enqueue_q2(edit, now_ms);
            }

            let dump_min_ms = inst
                .profile
                .capabilities
                .packet_delay_ms
                .dump_upload_min_ms
                .unwrap_or(patchscreen_engine::DEFAULT_DUMP_UPLOAD_MIN_MS);
            let pause_ms = dump_min_ms.max(effective_pkt_delay_ms);

            let mut total_q3_bytes: usize = 0;
            let mut assigned_q3_ids = Vec::new();
            let mut q3_job_packets = BTreeMap::new();
            for job in plan.q3_jobs {
                let pkt_count = job.packets.len();
                let job_bytes: usize = job.packets.iter().map(|p| p.len()).sum();
                total_q3_bytes += job_bytes;
                if let Ok(jid) =
                    inst.mux
                        .enqueue_q3_dump(job, dump_min_ms, effective_pkt_delay_ms, now_ms)
                {
                    assigned_q3_ids.push(jid);
                    q3_job_packets.insert(jid, (0usize, pkt_count));
                }
            }
            let non_q3_bytes_planned = plan.bytes_planned.saturating_sub(total_q3_bytes) as u64;
            let recall_key = seq.unwrap_or_else(|| {
                let k = inst.next_synthetic_recall_key;
                inst.next_synthetic_recall_key += 1;
                k
            });

            if !q3_job_packets.is_empty() {
                inst.active_recall_seq = seq;
                inst.active_recall_jobs.insert(
                    recall_key,
                    ActiveRecallMeta {
                        seq,
                        origin_client_id: client_id.to_string(),
                        origin_tx: out_tx.clone(),
                        started_at: start,
                        project_key: project_key.clone(),
                        tier,
                        q3_job_ids: assigned_q3_ids,
                        q3_job_packets,
                        q3_bytes_sent: 0,
                        non_q3_bytes_planned,
                        dirty_progress: false,
                        pending_leases: plan.pending_leases.clone(),
                        requested_parts: parts.clone(),
                        parts_total: parts.len() as u32,
                        flash_writes_count: plan.flash_writes_count,
                        cache_hits: plan.cache_hits,
                        skipped_parts: plan.skipped_parts.clone(),
                        warnings: plan.warnings.clone(),
                        pause_ms,
                    },
                );
            }

            // Drain immediately ready packets (Q1/Q2 + packet 0 of Q3).
            drain_mux_tagged_locked(inst, din_busy, now_ms, tx_packets);
            *led_packets = poll_all_controllers_led_feedback_locked(inst, now_ms);

            let still_pending_q3 = inst.active_recall_jobs.get(&recall_key).is_some_and(|meta| {
                meta.q3_job_packets
                    .values()
                    .any(|(sent, total)| *sent < *total)
            });

            if still_pending_q3 {
                // `Q3` is still draining over paced 5-pin DIN: emit initial `RecallProgress` now
                // and defer BOTH `slot_leases` DB commit and `RecallResult` until `Q3` finishes!
                let pjson = inst.active_recall_jobs.get_mut(&recall_key).and_then(|meta| {
                    meta.dirty_progress = false;
                    let jobs_done = meta
                        .q3_job_packets
                        .values()
                        .filter(|(sent, total)| *sent >= *total)
                        .count() as u32;
                    let pkts_remaining: usize = meta
                        .q3_job_packets
                        .values()
                        .map(|(sent, total)| total.saturating_sub(*sent))
                        .sum();
                    let eta_ms = (pkts_remaining as u64) * (meta.pause_ms as u64);
                    let progress_msg = WireMessage::RecallProgress {
                        inst_id: inst_id.clone(),
                        tier,
                        parts_done: jobs_done.min(meta.parts_total),
                        parts_total: meta.parts_total,
                        bytes_sent: meta.non_q3_bytes_planned + meta.q3_bytes_sent,
                        eta_ms,
                        cancelable: true,
                    };
                    send_json(out_tx, seq, progress_msg.clone());
                    serde_json::to_string(&WireEnvelope::new(seq, progress_msg)).ok()
                });
                (None, pjson)
            } else {
                inst.active_recall_jobs.remove(&recall_key);
                inst.active_recall_seq = None;
                let _ = RecallEngine::commit_pending_leases(
                    db,
                    &mut inst.shadow,
                    &plan.pending_leases,
                );
                for ps in &parts {
                    if ps.bank_cc0.is_some() || ps.bank_cc32.is_some() || ps.program.is_some() {
                        inst.shadow
                            .part_bank_program
                            .insert(ps.part, (ps.bank_cc0, ps.bank_cc32, ps.program));
                    }
                }
                let status = if plan.skipped_parts.is_empty() {
                    RecallStatus::Ok
                } else {
                    RecallStatus::Partial
                };
                let res_msg = WireMessage::RecallResult {
                    inst_id: inst_id.clone(),
                    project_key,
                    tier,
                    status,
                    bytes_sent: plan.bytes_planned as u64,
                    elapsed_ms: start.elapsed().as_millis() as u64,
                    flash_writes_count: plan.flash_writes_count,
                    cache_hits: plan.cache_hits,
                    skipped_parts: plan.skipped_parts,
                    warnings: plan.warnings,
                };
                (Some(res_msg), None)
            }
        };

        if let Some(pjson) = progress_json_opt {
            broadcast_json_locked(&guard, &inst_id, pjson, Some(client_id));
        }
        for b in bin_broadcasts {
            broadcast_binary_locked(&guard, &inst_id, b, None);
        }
        imm_res
    };

    if let Some(result_msg) = immediate_result_opt {
        send_json(out_tx, seq, result_msg);
    }
}

fn find_raw_blob_in_db(db: &EngineDb, inst: &ManagedInstrument, key: &str) -> Option<Vec<u8>> {
    let conn = db.conn();
    // 1. Check `presets` by sha256, hw_synced_sha256, or preset_id (scoped to profile).
    if let Ok(blob) = conn.query_row(
        "SELECT raw_blob FROM presets
         WHERE inst_profile_id = ?1
           AND (sha256 = ?2 OR hw_synced_sha256 = ?2 OR preset_id = ?2)
           AND length(raw_blob) > 0
         ORDER BY updated_at DESC LIMIT 1",
        [inst.profile.meta.id.as_str(), key],
        |r| r.get::<_, Vec<u8>>(0),
    ) {
        return Some(blob);
    }

    // 2. Fallback scan of `presets` for this profile where `sha256_hex(&raw_blob) == key`
    //    (covers duplicate-copy rows whose `presets.sha256` received a synthetic collision suffix).
    if let Ok(mut stmt) = conn.prepare(
        "SELECT raw_blob FROM presets
         WHERE inst_profile_id = ?1 AND length(raw_blob) > 0",
    ) && let Ok(rows) = stmt.query_map([inst.profile.meta.id.as_str()], |r| r.get::<_, Vec<u8>>(0))
    {
        for blob in rows.flatten() {
            if sha256_hex(&blob) == key {
                return Some(blob);
            }
        }
    }

    // 3. Check `hw_slots` cache for `(inst_id, sha256)`.
    if let Ok(blob) = conn.query_row(
        "SELECT raw_blob FROM hw_slots
         WHERE inst_id = ?1 AND sha256 = ?2 AND raw_blob IS NOT NULL AND length(raw_blob) > 0
         LIMIT 1",
        [inst.inst_id.as_str(), key],
        |r| r.get::<_, Vec<u8>>(0),
    ) {
        return Some(blob);
    }

    // 4. Check `hw_slot_backups` for `(inst_id, sha256)`.
    if let Ok(blob) = conn.query_row(
        "SELECT raw_blob FROM hw_slot_backups
         WHERE inst_id = ?1 AND sha256 = ?2 AND length(raw_blob) > 0
         ORDER BY created_at DESC LIMIT 1",
        [inst.inst_id.as_str(), key],
        |r| r.get::<_, Vec<u8>>(0),
    ) {
        return Some(blob);
    }

    // 5. Check content-addressed `.syx` `vault_blobs` by SHA-256.
    if let Ok(blob) = conn.query_row(
        "SELECT raw_syx FROM vault_blobs
         WHERE sha256 = ?1 AND length(raw_syx) > 0
         LIMIT 1",
        [key],
        |r| r.get::<_, Vec<u8>>(0),
    ) {
        return Some(blob);
    }

    None
}

fn load_recall_dump_blobs(
    db: &EngineDb,
    inst: &ManagedInstrument,
    parts: &[RecallPartState],
) -> BTreeMap<String, Vec<u8>> {
    let mut out = BTreeMap::new();
    for ps in parts {
        if let Some(sha) = &ps.deep_blob_sha256
            && !sha.is_empty()
            && !out.contains_key(sha)
            && let Some(blob) = find_raw_blob_in_db(db, inst, sha)
        {
            out.insert(sha.clone(), blob);
        }
    }
    out
}

fn json_to_i32(v: &serde_json::Value) -> Option<i32> {
    if let Some(i) = v.as_i64() {
        i32::try_from(i).ok()
    } else {
        v.as_bool().map(|b| if b { 1 } else { 0 })
    }
}
