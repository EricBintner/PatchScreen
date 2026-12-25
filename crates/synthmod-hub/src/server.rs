//! `axum` HTTP + WebSocket `:48100` broker, static UI hosting, and REST endpoints (`docs/SPEC.md` §3).

use std::collections::{BTreeMap, BTreeSet, VecDeque};
use std::net::SocketAddr;
use std::path::{Component, Path, PathBuf};
use std::sync::{Arc, Mutex};
use std::time::Duration;

use axum::Router;
use axum::body::{Body, Bytes};
use axum::extract::ws::{CloseFrame, Message, WebSocket, WebSocketUpgrade};
use axum::extract::{Path as AxumPath, Query, Request, State};
use axum::http::{HeaderMap, HeaderValue, StatusCode, header};
use axum::middleware::{self, Next};
use axum::response::{IntoResponse, Json, Redirect, Response};
use axum::routing::{delete, get, post, put};
use futures_util::{SinkExt, StreamExt};
use serde::{Deserialize, Serialize};
use sha2::{Digest, Sha256};
use synthmod_core::controller::{
    AccelCurve as CoreAccelCurve, BankButtonAction as CoreBankButtonAction,
    ControlEncoding as CoreControlEncoding, ControllerMapSpec, ControllerSpec,
    FeedbackKind as CoreFeedbackKind, PartTarget as CorePartTarget,
    TakeoverMode as CoreTakeoverMode,
};
use synthmod_core::overlay::HardwareOverlay;
use synthmod_core::panel::{PanelSpec, validate_panel};
use synthmod_core::profile::{BinaryEncoding, CompiledSchema, Profile, ProfileReadiness};
use synthmod_core::storage::{StorageMedium, StorageTier, VerificationTier};
use synthmod_core::wire::{
    ActivePresetInfo, BinaryFrame, BinaryFrameType, ClaimMode, ClientKind, DawOwnerInfo,
    ErrorCode, HwActivityKind, HwSlotDto, InstrumentSummary, PresetHit, RecallPartState,
    RecallStatus, RecallTier, SettingsDto, TransportSource, WIRE_VERSION, WireEnvelope,
    WireMessage,
};
use synthmod_engine::controller_router::{
    AccelCurve as RouterAccelCurve, BankAction as RouterBankAction, ControllerBankButton,
    ControllerBindingSpec, ControllerControlSpec as RouterControlSpec, ControllerDeviceConfig,
    ControllerEncoding as RouterEncoding, ControllerPageSpec as RouterPageSpec, ControllerRouter,
    FeedbackRule as RouterFeedbackRule, LedFeedbackPacket, PartTarget as RouterPartTarget,
    TakeoverMode as RouterTakeoverMode,
};
use synthmod_engine::vault::{VaultBankCaptureResult, VaultEngine, VaultEntryRecord, VaultStats};
use synthmod_engine::{
    BackupBundle, DinRouteResult, EngineDb, EngineError, HwUpdateOutcome, HwWriteRequest,
    LibrarianEngine, PresetRecord, PriorityMux, Q2EditItem, RecallEngine, RecallRequest,
    SavedConfigRecord, ShadowState, UpsertPatchInput, VirtualSynthSim, sha256_hex,
};
use tokio::sync::mpsc;
use tower_http::services::ServeDir;

use crate::auth::{
    HostAllowlist, WS_AUTH_DEADLINE_SECS, WS_CLOSE_UNAUTHORIZED, constant_time_eq_token,
    extract_bearer_token, has_forbidden_token_query,
};
use crate::midi_io::{
    DEFAULT_LIVE_DIN_TIMEOUT_MS, LiveDinTransport, MidiBridge, MidiCablePort, MidiPortPool,
    MidiStreamParser, now_epoch_ms,
};

pub const DEFAULT_PORT: u16 = 48100;
pub const HUB_VERSION: &str = env!("CARGO_PKG_VERSION");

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

/// Metadata tracking an in-flight cancelable `Q3` recall upload job group.
#[derive(Debug, Clone)]
pub struct ActiveRecallMeta {
    pub project_key: String,
    pub tier: RecallTier,
    pub q3_job_ids: Vec<u64>,
    pub parts_total: u32,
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
    pub controller_router: ControllerRouter,
    pub registered_controller_ids: Vec<String>,
    pub active_recall_seq: Option<u64>,
    pub active_recall_jobs: BTreeMap<u64, ActiveRecallMeta>,
    pub mixer_volumes: BTreeMap<u8, u8>,
    pub last_mux_status: Option<u8>,
}

struct ConnectedClient {
    kind: ClientKind,
    tx: mpsc::UnboundedSender<Message>,
    subscribed_insts: BTreeSet<String>,
    follow_hw_touch: bool,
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
}

type DeferredDinBatch = (Vec<(Vec<u8>, DinRouteResult)>, u64);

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

        let mut instruments = BTreeMap::new();
        let mut slot_to_inst = BTreeMap::new();

        for (slot_idx, (inst_id, display_name, device_id, base_profile)) in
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

            let compiled_schema = effective_profile.to_compiled_schema();
            let shadow = ShadowState::new(effective_profile.capabilities.two_way);
            let mut mux = PriorityMux::new(effective_profile.capabilities.supports_running_status);
            let init_delay = if overlay_overrode_delay {
                effective_profile.capabilities.packet_delay_ms.default
            } else {
                db.get_instrument_prefs(&inst_id)
                    .ok()
                    .flatten()
                    .map(|p| p.packet_delay_ms)
                    .unwrap_or(effective_profile.capabilities.packet_delay_ms.default)
            };
            mux.set_q2_packet_delay_ms(init_delay);
            let sim = VirtualSynthSim::from_profile(&effective_profile);
            let (controller_router, registered_controller_ids) =
                build_controller_router_for_profile(&effective_profile, &loaded_controllers, &loaded_maps);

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
                    controller_router,
                    registered_controller_ids,
                    active_recall_seq: None,
                    active_recall_jobs: BTreeMap::new(),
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
            })),
            token,
            allowlist: Arc::new(allowlist),
            ui_dir,
            midi,
            port_pool,
            live_din_timeout_ms: DEFAULT_LIVE_DIN_TIMEOUT_MS,
            deferred_din_rx: Arc::new(Mutex::new(VecDeque::new())),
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
        if let Ok(mut guard) = self.inner.lock() {
            let (outgoing_bin, outgoing_json) =
                apply_hw_param_locked(&mut guard, inst_id, part, param_index, value, now_ms);
            for (iid, raw) in outgoing_bin {
                broadcast_binary_locked(&guard, &iid, raw, None);
            }
            for text in outgoing_json {
                broadcast_hw_activity_locked(&guard, text);
            }
        }
    }

    /// Processes a raw incoming physical DIN message through `MidiBridge`, `ShadowState`,
    /// and broadcasts resulting `0x02`/`0x03` / `hw_activity` events to WS clients.
    ///
    /// Never blocks when a single-in-flight `LiveDinTransport` operation is holding `self.inner`:
    /// `process_din_in_for_mux` delivers assembled SysEx frames immediately to `LiveDinTransport`'s
    /// tap channel, while any `ShadowState` updates are deferred and drained as soon as the
    /// blocking transport operation completes.
    pub fn handle_raw_din_in(&self, raw_bytes: &[u8], now_ms: u64) {
        let routed = self.midi.process_din_in_for_mux(raw_bytes, now_ms);
        if routed.is_empty() {
            return;
        }
        match self.inner.try_lock() {
            Ok(mut guard) => {
                self.drain_deferred_din_locked(&mut guard);
                process_routed_din_locked(&mut guard, routed, now_ms);
                drop(guard);
                self.flush_mux_tx(now_ms);
            }
            Err(std::sync::TryLockError::WouldBlock) => {
                if let Ok(mut q) = self.deferred_din_rx.lock() {
                    q.push_back((routed, now_ms));
                }
            }
            Err(std::sync::TryLockError::Poisoned(_)) => {}
        }
    }

    fn drain_deferred_din_locked(&self, guard: &mut HubInner) {
        let pending: Vec<DeferredDinBatch> = self
            .deferred_din_rx
            .lock()
            .map(|mut q| q.drain(..).collect())
            .unwrap_or_default();
        for (batch, ts) in pending {
            process_routed_din_locked(guard, batch, ts);
        }
    }

    fn flush_deferred_din_rx(&self) {
        let has_pending = self
            .deferred_din_rx
            .lock()
            .map(|q| !q.is_empty())
            .unwrap_or(false);
        if !has_pending {
            return;
        }
        if let Ok(mut guard) = self.inner.lock() {
            self.drain_deferred_din_locked(&mut guard);
        }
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
        let mut tx_packets = Vec::new();
        if let Ok(mut guard) = self.inner.lock() {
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
                drain_mux_locked(inst, now_ms, &mut tx_packets);
            }
        }
        for pkt in tx_packets {
            self.midi.send_din_out(&pkt);
        }
    }

    /// Drains ready TX packets from every instrument's `PriorityMux` to `MidiBridge`.
    pub fn flush_mux_tx(&self, now_ms: u64) {
        let mut packets = Vec::new();
        if let Ok(mut guard) = self.inner.lock() {
            for inst in guard.instruments.values_mut() {
                drain_mux_locked(inst, now_ms, &mut packets);
            }
        }
        for pkt in packets {
            self.midi.send_din_out(&pkt);
        }
    }

    /// Routes raw MIDI controller bytes through `ControllerRouter` -> `ShadowState` + `Q2` MUX +
    /// `poll_led_feedback`, broadcasting `0x02`/`0x03` binary frames and `controller_activity` JSON
    /// over WebSocket for 1-second physical MIDI Learn.
    pub fn handle_controller_midi(
        &self,
        controller_id: &str,
        inst_id_opt: Option<&str>,
        raw_bytes: &[u8],
        now_ms: u64,
    ) -> Result<ControllerEventResponse, (StatusCode, ErrorCode, String)> {
        let mut parser = MidiStreamParser::new();
        let messages = parser.feed(raw_bytes);

        let mut synth_tx_packets = Vec::new();
        let led_packets: Vec<LedFeedbackPacket>;
        let mut q2_edit_count = 0usize;
        let mut ghost_count = 0usize;
        let mut last_activity_json: Option<serde_json::Value> = None;

        let target_inst_id = {
            let Ok(mut guard) = self.inner.lock() else {
                return Err((
                    StatusCode::INTERNAL_SERVER_ERROR,
                    ErrorCode::InternalError,
                    "state lock poisoned".to_string(),
                ));
            };
            let resolved_inst_id = match inst_id_opt {
                Some(explicit) => explicit.to_string(),
                None => guard
                    .slot_to_inst
                    .get(&0)
                    .cloned()
                    .or_else(|| guard.instruments.keys().next().cloned())
                    .ok_or_else(|| {
                        (
                            StatusCode::NOT_FOUND,
                            ErrorCode::UnknownInstrument,
                            "no instruments loaded in Hub".to_string(),
                        )
                    })?,
            };
            let mut outgoing_bin: Vec<Vec<u8>> = Vec::new();
            let mut outgoing_activity: Vec<String> = Vec::new();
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
                    let outcome = inst.controller_router.route_midi_message(
                        controller_id,
                        msg,
                        &inst.profile,
                        &mut inst.shadow,
                        inst.device_id,
                        now_ms,
                    );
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
                                frame_type: BinaryFrameType::ParamDelta,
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

                drain_mux_locked(inst, now_ms, &mut synth_tx_packets);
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
            (resolved_inst_id, active_page_after)
        };

        for pkt in synth_tx_packets {
            self.midi.send_din_out(&pkt);
        }

        if !led_packets.is_empty() {
            let known = self
                .port_pool
                .list_controller_ports()
                .iter()
                .any(|c| c.controller_id == controller_id);
            if !known {
                self.port_pool
                    .register_controller_port(controller_id, Some(controller_id), Some(controller_id));
            }
            for led in &led_packets {
                self.port_pool
                    .send_controller_feedback(&led.controller_id, &led.bytes);
            }
        }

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

fn process_routed_din_locked(
    guard: &mut HubInner,
    routed: Vec<(Vec<u8>, DinRouteResult)>,
    now_ms: u64,
) {
    for (msg, route) in routed {
        if msg.is_empty() {
            continue;
        }
        if let Some(echo) = route.to_q1_soft_thru
            && let Some(inst) = guard.instruments.values_mut().find(|i| i.online)
        {
            inst.mux.enqueue_q1(echo, now_ms);
        }
        let status = msg[0];
        if status == 0xF0 {
            let mut to_bin: Vec<(String, Vec<u8>)> = Vec::new();
            let mut to_hw: Vec<String> = Vec::new();
            let ids: Vec<String> = guard.instruments.keys().cloned().collect();
            for id in ids {
                let Some(inst) = guard.instruments.get_mut(&id) else {
                    continue;
                };
                let dev = inst.device_id;
                if let Ok((outcomes, _warnings)) =
                    inst.shadow.apply_hw_sysex(&inst.profile, dev, &msg, now_ms)
                {
                    let slot = inst.inst_slot;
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
                }
            }
            for (iid, raw) in to_bin {
                broadcast_binary_locked(guard, &iid, raw, None);
            }
            for text in to_hw {
                broadcast_hw_activity_locked(guard, text);
            }
        } else if status >= 0xF8 {
            for inst in guard.instruments.values_mut() {
                inst.mux.observe_midi_transport(status);
            }
        } else if (0xB0..=0xBF).contains(&status) && msg.len() >= 3 {
            let cc = msg[1] & 0x7F;
            let val = (msg[2] & 0x7F) as i32;
            let mut to_bin: Vec<(String, Vec<u8>)> = Vec::new();
            let mut to_hw: Vec<String> = Vec::new();
            let targets: Vec<(String, u8, u16)> = guard
                .instruments
                .values()
                .filter(|inst| inst.online)
                .filter_map(|inst| {
                    let part = (status & 0x0F) + inst.profile.addressing.part_base_offset;
                    let param = inst
                        .profile
                        .parameters
                        .iter()
                        .find(|p| p.fast_path_cc == Some(cc))?;
                    Some((inst.inst_id.clone(), part, param.index))
                })
                .collect();
            for (iid, part, param_index) in targets {
                let (mut b, mut h) =
                    apply_hw_param_locked(guard, &iid, part, param_index, val, now_ms);
                to_bin.append(&mut b);
                to_hw.append(&mut h);
            }
            for (iid, raw) in to_bin {
                broadcast_binary_locked(guard, &iid, raw, None);
            }
            for text in to_hw {
                broadcast_hw_activity_locked(guard, text);
            }
        } else if (0xC0..=0xCF).contains(&status) && msg.len() >= 2 {
            let program = msg[1] & 0x7F;
            let mut activity_msgs = Vec::new();
            for inst in guard.instruments.values_mut().filter(|i| i.online) {
                let part = (status & 0x0F) + inst.profile.addressing.part_base_offset;
                let entry = inst
                    .shadow
                    .part_bank_program
                    .entry(part)
                    .or_insert((None, None, None));
                entry.2 = Some(program);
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
            let part = (status & 0x0F) + 1;
            let mut activity_msgs = Vec::new();
            for inst in guard.instruments.values_mut() {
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

fn drain_mux_locked(inst: &mut ManagedInstrument, now_ms: u64, tx_packets: &mut Vec<Vec<u8>>) {
    while let Some(out) = inst.mux.poll_tx(&inst.profile, now_ms) {
        for e in &out.q2_edits {
            inst.shadow
                .record_hub_tx(e.part, e.param_index, e.value, now_ms);
        }
        update_last_mux_status(&mut inst.last_mux_status, &out.bytes);
        tx_packets.push(out.bytes);
    }
    if inst.mux.q3_packets_remaining() == 0 {
        inst.active_recall_seq = None;
        inst.active_recall_jobs.clear();
    }
}

fn drain_mux_full_status_locked(
    inst: &mut ManagedInstrument,
    now_ms: u64,
    tx_packets: &mut Vec<Vec<u8>>,
) {
    while let Some(out) = inst.mux.poll_tx(&inst.profile, now_ms) {
        for e in &out.q2_edits {
            inst.shadow
                .record_hub_tx(e.part, e.param_index, e.value, now_ms);
        }
        update_last_mux_status(&mut inst.last_mux_status, &out.bytes);
        if out.bytes.first().is_some_and(|&b| b < 0x80)
            && let Some(st) = inst.last_mux_status
        {
            let mut full = Vec::with_capacity(1 + out.bytes.len());
            full.push(st);
            full.extend_from_slice(&out.bytes);
            tx_packets.push(full);
        } else {
            tx_packets.push(out.bytes);
        }
    }
    if inst.mux.q3_packets_remaining() == 0 {
        inst.active_recall_seq = None;
        inst.active_recall_jobs.clear();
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
        .route("/v1/hub/pairing", get(get_hub_pairing_handler))
        .route("/v1/midi/ports", get(get_midi_ports_handler))
        .route("/v1/instruments", get(get_instruments))
        .route("/v1/instruments/{inst_id}/schema", get(get_instrument_schema))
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
        .route("/v1/import", post(import_handler))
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
        .route("/v1/instruments/{inst_id}/vault", get(get_vault_handler))
        .route(
            "/v1/instruments/{inst_id}/vault/capture",
            post(capture_vault_handler),
        )
        .route(
            "/v1/instruments/{inst_id}/vault/export/{bank_id}",
            get(export_vault_bank_handler),
        )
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
    headers.remove(header::ACCESS_CONTROL_ALLOW_ORIGIN);
}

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

    if req.uri().path() == "/shell" {
        let mut resp = Redirect::temporary("/shell/").into_response();
        attach_security_headers(resp.headers_mut());
        return resp;
    }

    let mut resp = next.run(req).await;
    attach_security_headers(resp.headers_mut());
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
    serve_ui_file(&state.ui_dir.join("shell").join("index.html"))
}

async fn serve_screen_or_shell_asset(
    State(state): State<HubState>,
    AxumPath(name): AxumPath<String>,
) -> Response {
    // Reject path traversal attempts.
    if name.contains("..") || name.contains('/') || name.contains('\\') || name.contains('\0') {
        return json_error_response(
            StatusCode::BAD_REQUEST,
            ErrorCode::InvalidSchema,
            "invalid asset path",
        );
    }

    // Relative links from /screen/xl7 (e.g., ./tokens.css, ./store.js) request /screen/<file>.ext.
    if name.contains('.') {
        let candidate = state.ui_dir.join("shell").join(&name);
        if is_safe_child(&state.ui_dir, &candidate) && candidate.is_file() {
            return serve_ui_file(&candidate);
        }
    }

    // Otherwise treat as /screen/<inst_id> and serve the HTML shell bootstrap.
    serve_ui_file(&state.ui_dir.join("shell").join("index.html"))
}

fn is_safe_child(base: &Path, candidate: &Path) -> bool {
    for comp in candidate.components() {
        if matches!(comp, Component::ParentDir) {
            return false;
        }
    }
    candidate.starts_with(base)
}

fn serve_ui_file(path: &Path) -> Response {
    match std::fs::read(path) {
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
        .unwrap_or_else(|_| "synthmod-hub".into());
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

async fn get_midi_ports_handler(State(state): State<HubState>, headers: HeaderMap) -> Response {
    if let Err(resp) = require_bearer_auth(&headers, &state.token) {
        return resp;
    }
    let (inputs, outputs) = state.midi.list_available_ports();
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
    let (hub_id, bind_host, primary_inst) = state
        .inner
        .lock()
        .map(|g| {
            let inst = g
                .instruments
                .keys()
                .next()
                .cloned()
                .unwrap_or_else(|| "xl7".to_string());
            (g.hub_id.clone(), g.bind_host.clone(), inst)
        })
        .unwrap_or_else(|_| ("synthmod-hub".to_string(), "127.0.0.1".to_string(), "xl7".to_string()));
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

async fn get_instrument_panels(
    State(state): State<HubState>,
    headers: HeaderMap,
    AxumPath(inst_id): AxumPath<String>,
) -> Response {
    if let Err(resp) = require_bearer_auth(&headers, &state.token) {
        return resp;
    }
    let (profile_id, profile_opt, ui_views) = match state.inner.lock() {
        Ok(guard) => {
            let Some(inst) = guard.instruments.get(&inst_id) else {
                return json_error_response(
                    StatusCode::NOT_FOUND,
                    ErrorCode::UnknownInstrument,
                    format!("unknown instrument '{inst_id}'"),
                );
            };
            let views = guard.db.list_ui_views().unwrap_or_default();
            (inst.profile.meta.id.clone(), inst.profile.clone(), views)
        }
        Err(_) => {
            return json_error_response(
                StatusCode::INTERNAL_SERVER_ERROR,
                ErrorCode::InternalError,
                "state lock poisoned",
            );
        }
    };

    let mut ordered_ids: Vec<String> = Vec::new();
    let mut by_id: BTreeMap<String, serde_json::Value> = BTreeMap::new();
    let mut official_ids: BTreeSet<String> = BTreeSet::new();

    // 1. Load official panels/*.panel.yaml matching profile_id.
    if let Some(panels_dir) = resolve_panels_dir(&state.ui_dir)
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
            if spec.profile_id != profile_id {
                continue;
            }
            let report = validate_panel(&spec, Some(&profile_opt));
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
        let Ok(mut val) = serde_json::from_str::<serde_json::Value>(&view.view_json) else {
            continue;
        };
        let panel_id = val
            .get("id")
            .and_then(|v| v.as_str())
            .unwrap_or(&view.view_id)
            .to_string();
        let has_official = official_ids.contains(&panel_id);
        // Only override an official file when the ui_view is a non-builtin user panel.
        if has_official && view.is_builtin {
            continue;
        }
        let validation_json = serde_json::from_value::<PanelSpec>(val.clone())
            .ok()
            .map(|spec| validate_panel(&spec, Some(&profile_opt)))
            .and_then(|rep| serde_json::to_value(&rep).ok());
        if let Some(obj) = val.as_object_mut() {
            obj.entry("id".to_string())
                .or_insert_with(|| serde_json::json!(view.view_id));
            obj.entry("name".to_string())
                .or_insert_with(|| serde_json::json!(view.name));
            obj.entry("profile_id".to_string())
                .or_insert_with(|| serde_json::json!(profile_id));
            obj.insert("_source".into(), serde_json::json!("ui_view"));
            obj.insert("has_official_base".into(), serde_json::json!(has_official));
            obj.insert("is_builtin".into(), serde_json::json!(view.is_builtin));
            if let Some(vjson) = validation_json {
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

async fn put_instrument_panel(
    State(state): State<HubState>,
    headers: HeaderMap,
    AxumPath((inst_id, panel_id)): AxumPath<(String, String)>,
    Json(body): Json<serde_json::Value>,
) -> Response {
    if let Err(resp) = require_bearer_auth(&headers, &state.token) {
        return resp;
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
    let profile_id = inst.profile.meta.id.clone();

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

    let report = validate_panel(&spec, Some(&inst.profile));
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
    let rec = synthmod_engine::UiViewRecord {
        view_id: panel_id.clone(),
        name: spec.name.clone(),
        targets_json,
        view_json,
        is_builtin: false,
        updated_at: now_epoch_ms() as i64,
    };
    if let Err(e) = guard.db.upsert_ui_view(&rec) {
        return engine_err_response(e);
    }

    if set_default
        && let Ok(mut settings) = guard.db.get_settings(
            &inst_id,
            &profile_id,
            &inst.display_name,
            inst.device_id,
            inst.profile.capabilities.packet_delay_ms.default,
        )
    {
        settings.default_view_id = Some(panel_id.clone());
        let _ = guard.db.put_settings(&profile_id, &settings);
    }

    let has_official_base = resolve_panels_dir(&state.ui_dir)
        .and_then(|dir| std::fs::read_dir(dir).ok())
        .is_some_and(|entries| {
            entries.flatten().any(|e| {
                let p = e.path();
                p.is_file()
                    && p.file_name()
                        .and_then(|n| n.to_str())
                        .is_some_and(|n| n.ends_with(".panel.yaml"))
                    && PanelSpec::load_from_path(&p).is_ok_and(|s| s.id == panel_id && s.profile_id == profile_id)
            })
        });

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
        ui_id: "synthmod.default_shell".to_string(),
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
        | EngineError::Storage(synthmod_core::storage::StorageError::SlotReadOnly { .. })
        | EngineError::Storage(synthmod_core::storage::StorageError::SlotReserved { .. })
        | EngineError::Storage(synthmod_core::storage::StorageError::BroadcastIdRefused) => {
            StatusCode::FORBIDDEN
        }
        EngineError::NotFound(_) | EngineError::UnknownBank(_) => StatusCode::NOT_FOUND,
        EngineError::Validation(_)
        | EngineError::ValueOutOfRange { .. }
        | EngineError::StorageUnsupported(_)
        | EngineError::Storage(synthmod_core::storage::StorageError::Unsupported(_))
        | EngineError::Storage(synthmod_core::storage::StorageError::SlotOutOfRange { .. }) => {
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
    match guard.db.get_patch(&inst_id, &preset_id) {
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
    match guard.db.delete_preset(&preset_id) {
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
    let Ok(mut guard) = state.inner.lock() else {
        return json_error_response(
            StatusCode::INTERNAL_SERVER_ERROR,
            ErrorCode::InternalError,
            "state lock poisoned",
        );
    };
    let Some((prof_id, display_name, dev_id, default_delay)) = guard.instruments.get(&inst_id).map(|i| {
        (
            i.profile.meta.id.clone(),
            i.display_name.clone(),
            i.device_id,
            i.profile.capabilities.packet_delay_ms.default,
        )
    }) else {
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
    let next: SettingsDto = match serde_json::from_value(merged) {
        Ok(s) => s,
        Err(e) => {
            return json_error_response(
                StatusCode::BAD_REQUEST,
                ErrorCode::ValueOutOfRange,
                format!("invalid settings payload: {e}"),
            );
        }
    };

    let saved = match guard.db.put_settings(&prof_id, &next) {
        Ok(saved) => {
            if let Some(inst) = guard.instruments.get_mut(&inst_id) {
                inst.device_id = saved.sysex_device_id;
                inst.display_name = saved.display_name.clone();
                inst.mux.set_q2_packet_delay_ms(saved.packet_delay_ms);
            }
            saved
        }
        Err(e) => return engine_err_response(e),
    };
    drop(guard);

    let ports_changed = body.get("midi_in_port").is_some() || body.get("midi_out_port").is_some();
    if ports_changed {
        let pref_in = saved
            .midi_in_port
            .as_deref()
            .map(str::trim)
            .filter(|s| !s.is_empty());
        let pref_out = saved
            .midi_out_port
            .as_deref()
            .map(str::trim)
            .filter(|s| !s.is_empty());
        state.midi.rebind_hardware_ports(pref_in, pref_out);
    }

    Json(serde_json::json!({
        "settings": saved,
        "active_midi_in": state.midi.hardware_in_port(),
        "active_midi_out": state.midi.hardware_out_port(),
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
    let kind = body.kind.unwrap_or_else(|| "snapshot".into());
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
    if let Ok(Some(existing)) = guard.db.get_config(&config_id)
        && (existing.readonly || existing.kind == "daw_recall")
    {
        return json_error_response(
            StatusCode::FORBIDDEN,
            ErrorCode::RecallFailed,
            format!("saved config '{config_id}' is readonly (daw_recall)"),
        );
    }
    let state_json = body
        .state_json
        .or_else(|| body.state.map(|v| v.to_string()))
        .unwrap_or_else(|| "{}".into());
    let rec = SavedConfigRecord {
        config_id,
        name: body.name,
        kind,
        owner_project_key: body.owner_project_key,
        readonly: body.readonly,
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
    Json(bundle): Json<BackupBundle>,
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
    let inst_profiles: BTreeMap<String, String> = guard
        .instruments
        .iter()
        .map(|(id, inst)| (id.clone(), inst.profile.meta.id.clone()))
        .collect();
    match guard.db.import_bundle(&bundle, |inst_id| {
        inst_profiles
            .get(inst_id)
            .cloned()
            .unwrap_or_else(|| inst_id.to_string())
    }) {
        Ok(res) => Json(res).into_response(),
        Err(e) => engine_err_response(e),
    }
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

fn require_live_din_or_mock_mode(state: &HubState, inst_id: &str) -> Result<bool, Response> {
    let exists = state
        .inner
        .lock()
        .map(|g| g.instruments.contains_key(inst_id))
        .unwrap_or(false);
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
        let timeout = Duration::from_millis(state.live_din_timeout_ms);
        let st = state.clone();
        let join = tokio::task::spawn_blocking(move || {
            let mut transport = LiveDinTransport::with_timeout(st.midi.clone(), timeout, 1);
            let res = {
                let Ok(mut guard) = st.inner.lock() else {
                    return Err(EngineError::InvalidMessage("state lock poisoned".into()));
                };
                let inner = &mut *guard;
                let Some(inst) = inner.instruments.get_mut(&inst_id) else {
                    return Err(EngineError::NotFound(format!("instrument '{inst_id}'")));
                };
                let mode = body.mode.as_deref().unwrap_or("names");
                LibrarianEngine::scan_bank(
                    &inst.profile,
                    &inner.db,
                    &mut transport,
                    &inst_id,
                    inst.device_id,
                    body.bank_id.as_deref(),
                    mode,
                    body.max_slots,
                )
            };
            st.flush_deferred_din_rx();
            res
        })
        .await;
        return match join {
            Ok(Ok(res)) => Json(serde_json::json!({
                "scanned": res.scanned,
                "bank_id": res.bank_id,
                "elapsed_ms": res.elapsed_ms,
                "slots": res.slots,
            }))
            .into_response(),
            Ok(Err(e)) => engine_err_response(e),
            Err(e) => json_error_response(
                StatusCode::INTERNAL_SERVER_ERROR,
                ErrorCode::InternalError,
                format!("live DIN scan task failed: {e}"),
            ),
        };
    }

    let Ok(mut guard) = state.inner.lock() else {
        return json_error_response(
            StatusCode::INTERNAL_SERVER_ERROR,
            ErrorCode::InternalError,
            "state lock poisoned",
        );
    };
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
        let timeout = Duration::from_millis(state.live_din_timeout_ms);
        let st = state.clone();
        let join = tokio::task::spawn_blocking(move || {
            let mut transport = LiveDinTransport::with_timeout(st.midi.clone(), timeout, 1);
            let res = {
                let Ok(mut guard) = st.inner.lock() else {
                    return Err(EngineError::InvalidMessage("state lock poisoned".into()));
                };
                let inner = &mut *guard;
                let Some(inst) = inner.instruments.get_mut(&inst_id) else {
                    return Err(EngineError::NotFound(format!("instrument '{inst_id}'")));
                };
                LibrarianEngine::pull_slot(
                    &inst.profile,
                    &inner.db,
                    &mut transport,
                    &inst_id,
                    inst.device_id,
                    &body.bank_id,
                    body.slot,
                    body.save_to_library,
                )
            };
            st.flush_deferred_din_rx();
            res
        })
        .await;
        return match join {
            Ok(Ok(res)) => Json(serde_json::json!({
                "patch": res.patch,
                "backup_id": res.backup_id,
                "bytes_received": res.bytes_received,
            }))
            .into_response(),
            Ok(Err(e)) => engine_err_response(e),
            Err(e) => json_error_response(
                StatusCode::INTERNAL_SERVER_ERROR,
                ErrorCode::InternalError,
                format!("live DIN pull task failed: {e}"),
            ),
        };
    }

    let Ok(mut guard) = state.inner.lock() else {
        return json_error_response(
            StatusCode::INTERNAL_SERVER_ERROR,
            ErrorCode::InternalError,
            "state lock poisoned",
        );
    };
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
        let timeout = Duration::from_millis(state.live_din_timeout_ms);
        let st = state.clone();
        let join = tokio::task::spawn_blocking(move || {
            let mut transport = LiveDinTransport::with_timeout(st.midi.clone(), timeout, 1);
            let res = {
                let Ok(mut guard) = st.inner.lock() else {
                    return Err(EngineError::InvalidMessage("state lock poisoned".into()));
                };
                let inner = &mut *guard;
                let Some(inst) = inner.instruments.get_mut(&inst_id) else {
                    return Err(EngineError::NotFound(format!("instrument '{inst_id}'")));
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
                LibrarianEngine::live_write(&inst.profile, &inner.db, &mut transport, &req)
            };
            st.flush_deferred_din_rx();
            res
        })
        .await;
        return match join {
            Ok(Ok(res)) => Json(res).into_response(),
            Ok(Err(e)) => engine_err_response(e),
            Err(e) => json_error_response(
                StatusCode::INTERNAL_SERVER_ERROR,
                ErrorCode::InternalError,
                format!("live DIN write task failed: {e}"),
            ),
        };
    }

    let Ok(mut guard) = state.inner.lock() else {
        return json_error_response(
            StatusCode::INTERNAL_SERVER_ERROR,
            ErrorCode::InternalError,
            "state lock poisoned",
        );
    };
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
        let timeout = Duration::from_millis(state.live_din_timeout_ms);
        let st = state.clone();
        let join = tokio::task::spawn_blocking(move || {
            let mut transport = LiveDinTransport::with_timeout(st.midi.clone(), timeout, 1);
            let res = {
                let Ok(mut guard) = st.inner.lock() else {
                    return Err(EngineError::InvalidMessage("state lock poisoned".into()));
                };
                let inner = &mut *guard;
                let Some(inst) = inner.instruments.get_mut(&inst_id) else {
                    return Err(EngineError::NotFound(format!("instrument '{inst_id}'")));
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
                LibrarianEngine::restore_backup(
                    &inst.profile,
                    &inner.db,
                    &mut transport,
                    &inst_id,
                    inst.device_id,
                    &body.backup_id,
                    body.allow_hw_write,
                    experimental_hw_write,
                )
            };
            st.flush_deferred_din_rx();
            res
        })
        .await;
        return match join {
            Ok(Ok(res)) => Json(res).into_response(),
            Ok(Err(e)) => engine_err_response(e),
            Err(e) => json_error_response(
                StatusCode::INTERNAL_SERVER_ERROR,
                ErrorCode::InternalError,
                format!("live DIN restore task failed: {e}"),
            ),
        };
    }

    let Ok(mut guard) = state.inner.lock() else {
        return json_error_response(
            StatusCode::INTERNAL_SERVER_ERROR,
            ErrorCode::InternalError,
            "state lock poisoned",
        );
    };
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

    let (device_id, display_name) = match state.inner.lock() {
        Ok(guard) => {
            let Some(inst) = guard.instruments.get(&inst_id) else {
                return json_error_response(
                    StatusCode::NOT_FOUND,
                    ErrorCode::UnknownInstrument,
                    format!("unknown instrument '{inst_id}'"),
                );
            };
            (inst.device_id, inst.display_name.clone())
        }
        Err(_) => {
            return json_error_response(
                StatusCode::INTERNAL_SERVER_ERROR,
                ErrorCode::InternalError,
                "state lock poisoned",
            );
        }
    };

    if state.midi.has_bidirectional_din() {
        let timeout = Duration::from_millis(state.live_din_timeout_ms);
        let st = state.clone();
        let iid = inst_id.clone();
        let join = tokio::task::spawn_blocking(move || {
            let mut transport = LiveDinTransport::with_timeout(st.midi.clone(), timeout, 1);
            let start = std::time::Instant::now();
            let res = transport.ping_device_inquiry(device_id);
            let latency_ms = start.elapsed().as_millis() as u64;
            st.flush_deferred_din_rx();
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
    state.midi.send_din_out(&inquiry);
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

    let notes: Vec<u8> = match body.notes {
        Some(v) if !v.is_empty() => v,
        _ => vec![60],
    };
    let vel = body.velocity.unwrap_or(100).clamp(1, 127);
    let part = body.part.unwrap_or(1);
    let now_ms = now_epoch_ms();

    let mut tx_packets = Vec::new();
    let queued_messages = {
        let Ok(mut guard) = state.inner.lock() else {
            return json_error_response(
                StatusCode::INTERNAL_SERVER_ERROR,
                ErrorCode::InternalError,
                "state lock poisoned",
            );
        };
        let Some(inst) = guard.instruments.get_mut(&inst_id) else {
            return json_error_response(
                StatusCode::NOT_FOUND,
                ErrorCode::UnknownInstrument,
                format!("unknown instrument '{inst_id}'"),
            );
        };
        let wire_ch = part
            .saturating_sub(inst.profile.addressing.part_base_offset)
            & 0x0F;
        let mut count = 0usize;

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
                } else {
                    inst.mux.enqueue_q1(vec![0xB0 | wire_ch, 64, 0], now_ms);
                    inst.mux.enqueue_q1(vec![0xB0 | wire_ch, 120, 0], now_ms);
                    inst.mux.enqueue_q1(vec![0xB0 | wire_ch, 123, 0], now_ms);
                    count += 3;
                }
            }
            _ => unreachable!(),
        }

        drain_mux_locked(inst, now_ms, &mut tx_packets);
        count
    };

    for pkt in tx_packets {
        state.midi.send_din_out(&pkt);
    }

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
    let now_ms = now_epoch_ms();

    let mut pre_tx_packets = Vec::new();
    let mut mixer_tx_packets = Vec::new();
    let queued_messages = {
        let Ok(mut guard) = state.inner.lock() else {
            return json_error_response(
                StatusCode::INTERNAL_SERVER_ERROR,
                ErrorCode::InternalError,
                "state lock poisoned",
            );
        };
        let Some(inst) = guard.instruments.get_mut(&inst_id) else {
            return json_error_response(
                StatusCode::NOT_FOUND,
                ErrorCode::UnknownInstrument,
                format!("unknown instrument '{inst_id}'"),
            );
        };

        drain_mux_locked(inst, now_ms, &mut pre_tx_packets);

        let mut count = 0usize;
        if let Some(vol) = body.volume {
            inst.mixer_volumes.insert(body.part, vol.min(127));
        }

        if body.mute == Some(true) {
            inst.mux.enqueue_q1(vec![0xB0 | wire_ch, 7, 0], now_ms);
            count += 1;
        } else if let Some(vol) = body.volume {
            inst.mux
                .enqueue_q1(vec![0xB0 | wire_ch, 7, vol.min(127)], now_ms);
            count += 1;
        } else if body.mute == Some(false) {
            let restored = inst
                .mixer_volumes
                .get(&body.part)
                .copied()
                .unwrap_or(100)
                .min(127);
            inst.mux
                .enqueue_q1(vec![0xB0 | wire_ch, 7, restored], now_ms);
            count += 1;
        }

        if let Some(pan) = body.pan {
            inst.mux
                .enqueue_q1(vec![0xB0 | wire_ch, 10, pan.min(127)], now_ms);
            count += 1;
        }
        if let Some(msb) = body.bank_msb {
            inst.mux
                .enqueue_q1(vec![0xB0 | wire_ch, 0, msb.min(127)], now_ms);
            count += 1;
        }
        if let Some(lsb) = body.bank_lsb {
            inst.mux
                .enqueue_q1(vec![0xB0 | wire_ch, 32, lsb.min(127)], now_ms);
            count += 1;
        }
        if let Some(pc) = body.program {
            inst.mux
                .enqueue_q1(vec![0xC0 | wire_ch, pc.min(127)], now_ms);
            count += 1;
        }

        drain_mux_full_status_locked(inst, now_ms, &mut mixer_tx_packets);
        count
    };

    for pkt in pre_tx_packets {
        state
            .port_pool
            .send_instrument_port(&inst_id, MidiCablePort::A, &pkt);
    }
    for pkt in mixer_tx_packets {
        state
            .port_pool
            .send_instrument_port(&inst_id, cable_port, &pkt);
    }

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
    let rec = synthmod_engine::UiViewRecord {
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

fn map_core_encoding(enc: CoreControlEncoding) -> RouterEncoding {
    match enc {
        CoreControlEncoding::Absolute7Bit => RouterEncoding::Absolute7Bit,
        CoreControlEncoding::Absolute14Bit => RouterEncoding::Absolute14Bit,
        CoreControlEncoding::Nrpn => RouterEncoding::Nrpn,
        CoreControlEncoding::RelTwosComplement => RouterEncoding::RelTwosComplement,
        CoreControlEncoding::RelBinaryOffset => RouterEncoding::RelBinaryOffset,
        CoreControlEncoding::RelSignMagnitude => RouterEncoding::RelSignMagnitude,
    }
}

fn map_core_takeover(mode: CoreTakeoverMode) -> RouterTakeoverMode {
    match mode {
        CoreTakeoverMode::Pickup => RouterTakeoverMode::Pickup,
        CoreTakeoverMode::Scaled => RouterTakeoverMode::Scaled,
        CoreTakeoverMode::Jump => RouterTakeoverMode::Jump,
    }
}

fn map_core_accel(curve: CoreAccelCurve) -> RouterAccelCurve {
    match curve {
        CoreAccelCurve::Off => RouterAccelCurve::Off,
        CoreAccelCurve::Linear => RouterAccelCurve::Linear,
        CoreAccelCurve::Expo => RouterAccelCurve::Expo,
    }
}

fn map_core_part_target(pt: CorePartTarget) -> RouterPartTarget {
    match pt {
        CorePartTarget::Active => RouterPartTarget::Active,
        CorePartTarget::Global => RouterPartTarget::Global,
        CorePartTarget::Fixed(p) => RouterPartTarget::Fixed(p),
    }
}

fn build_controller_device_config(
    ctrl: &ControllerSpec,
    map_opt: Option<&ControllerMapSpec>,
) -> ControllerDeviceConfig {
    let mut suppress_ms = 150u64;
    let controls: Vec<RouterControlSpec> = ctrl
        .controls
        .iter()
        .map(|c| {
            let feedback = c.feedback.as_ref().and_then(|fb| {
                suppress_ms = fb.suppress_ms as u64;
                match fb.kind {
                    CoreFeedbackKind::None => None,
                    CoreFeedbackKind::Cc
                    | CoreFeedbackKind::LedRing
                    | CoreFeedbackKind::Motorized
                    | CoreFeedbackKind::RgbCc => {
                        if c.encoding == CoreControlEncoding::Nrpn
                            && let Some(nrpn) = c.nrpn
                        {
                            Some(RouterFeedbackRule::Nrpn {
                                channel: fb.channel.unwrap_or(c.channel),
                                nrpn,
                                is_14bit: true,
                            })
                        } else {
                            fb.cc.or(c.cc).map(|cc_num| RouterFeedbackRule::Cc {
                                channel: fb.channel.unwrap_or(c.channel),
                                cc: cc_num,
                                rgb_color_cc: fb.rgb_channel.map(|rch| (rch, cc_num, 65)),
                            })
                        }
                    }
                }
            });
            RouterControlSpec {
                id: c.id.clone(),
                channel: c.channel,
                cc: c.cc,
                cc_lsb: c.cc_lsb,
                nrpn: c.nrpn,
                encoding: map_core_encoding(c.encoding),
                feedback,
            }
        })
        .collect();

    let bank_buttons: Vec<ControllerBankButton> = ctrl
        .bank_buttons
        .iter()
        .filter_map(|b| {
            let action = match b.action {
                CoreBankButtonAction::PagePrev => RouterBankAction::PagePrev,
                CoreBankButtonAction::PageNext => RouterBankAction::PageNext,
                CoreBankButtonAction::PageSelect => {
                    RouterBankAction::SelectPage(b.target_page.clone()?)
                }
                CoreBankButtonAction::PartPrev => RouterBankAction::PartPrev,
                CoreBankButtonAction::PartNext => RouterBankAction::PartNext,
            };
            Some(ControllerBankButton {
                id: b.id.clone(),
                channel: b.channel,
                cc: b.cc,
                note: b.note,
                action,
            })
        })
        .collect();

    let (default_takeover, pages) = match map_opt {
        Some(m) => {
            let default_pt = map_core_part_target(m.default_part_target);
            let mapped_pages = m
                .pages
                .iter()
                .map(|page| {
                    let mut bindings = BTreeMap::new();
                    for b in &page.bindings {
                        bindings.insert(
                            b.control.clone(),
                            ControllerBindingSpec {
                                control_id: b.control.clone(),
                                param_id: b.param.clone(),
                                part_target: b
                                    .part_target
                                    .map(map_core_part_target)
                                    .unwrap_or(default_pt),
                                takeover: b.takeover.map(map_core_takeover),
                                accel_curve: b
                                    .accel_curve
                                    .map(map_core_accel)
                                    .unwrap_or(RouterAccelCurve::Expo),
                                center_snap: b.center_snap.unwrap_or(false),
                                ticks_per_step: b.ticks_per_step.unwrap_or(6),
                            },
                        );
                    }
                    RouterPageSpec {
                        id: page.id.clone(),
                        label: page.label.clone(),
                        bindings,
                    }
                })
                .collect();
            (map_core_takeover(m.default_takeover), mapped_pages)
        }
        None => (RouterTakeoverMode::Pickup, Vec::new()),
    };

    ControllerDeviceConfig {
        controller_id: ctrl.id.clone(),
        name: ctrl.name.clone(),
        default_takeover,
        gesture_lease_ms: 250,
        feedback_suppress_ms: suppress_ms,
        controls,
        bank_buttons,
        pages,
    }
}

fn build_controller_router_for_profile(
    profile: &Profile,
    controllers: &[ControllerSpec],
    maps: &[ControllerMapSpec],
) -> (ControllerRouter, Vec<String>) {
    let mut router = ControllerRouter::new();
    let mut ids = Vec::with_capacity(controllers.len());
    for ctrl in controllers {
        let matching_map = maps
            .iter()
            .find(|m| m.controller_id == ctrl.id && m.profile_id == profile.meta.id);
        router.register_controller(build_controller_device_config(ctrl, matching_map));
        ids.push(ctrl.id.clone());
    }
    (router, ids)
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

fn reapply_instrument_overlays_locked(
    ui_dir: &Path,
    db: &EngineDb,
    inst: &mut ManagedInstrument,
    enabled_ids: &[String],
) -> Result<(), String> {
    let matching = load_matching_hardware_overlays(ui_dir, &inst.base_profile);
    let mut selected = Vec::new();
    let mut overlay_overrode_delay = false;

    if !matching.is_empty() {
        for oid in enabled_ids {
            let Some(found) = matching.iter().find(|ov| &ov.id == oid) else {
                return Err(format!(
                    "overlay '{oid}' is not available for profile '{}'",
                    inst.base_profile.meta.id
                ));
            };
            if found.packet_delay_ms.is_some() {
                overlay_overrode_delay = true;
            }
            selected.push(found.clone());
        }
    }

    let mut next_profile = inst.base_profile.clone();
    if !selected.is_empty() {
        next_profile
            .apply_overlays(&selected)
            .map_err(|e| e.to_string())?;
    }

    let next_schema = next_profile.to_compiled_schema();
    let next_delay = if overlay_overrode_delay {
        next_profile.capabilities.packet_delay_ms.default
    } else {
        db.get_instrument_prefs(&inst.inst_id)
            .ok()
            .flatten()
            .map(|p| p.packet_delay_ms)
            .unwrap_or(next_profile.capabilities.packet_delay_ms.default)
    };
    inst.mux.set_q2_packet_delay_ms(next_delay);
    inst.compiled_schema = next_schema;
    inst.profile = next_profile;
    Ok(())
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
        (
            inst.base_profile.clone(),
            load_enabled_overlays_locked(&guard, &inst_id),
        )
    };

    let available_overlays = discover_available_overlays(&state.ui_dir, &base_profile);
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

    let base_profile = {
        let Ok(mut guard) = state.inner.lock() else {
            return json_error_response(
                StatusCode::INTERNAL_SERVER_ERROR,
                ErrorCode::InternalError,
                "state lock poisoned",
            );
        };
        let inner = &mut *guard;
        let Some(inst) = inner.instruments.get_mut(&inst_id) else {
            return json_error_response(
                StatusCode::NOT_FOUND,
                ErrorCode::UnknownInstrument,
                format!("unknown instrument '{inst_id}'"),
            );
        };
        if let Err(err_msg) =
            reapply_instrument_overlays_locked(&state.ui_dir, &inner.db, inst, &clean_ids)
        {
            return json_error_response(StatusCode::BAD_REQUEST, ErrorCode::InvalidSchema, err_msg);
        }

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
        let rec = synthmod_engine::UiViewRecord {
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
        inst.base_profile.clone()
    };

    let available_overlays = discover_available_overlays(&state.ui_dir, &base_profile);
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
        query.limit.unwrap_or(200),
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
        let timeout = Duration::from_millis(state.live_din_timeout_ms);
        let st = state.clone();
        let join = tokio::task::spawn_blocking(move || {
            let mut transport = LiveDinTransport::with_timeout(st.midi.clone(), timeout, 1);
            let res = {
                let Ok(mut guard) = st.inner.lock() else {
                    return Err(EngineError::InvalidMessage("state lock poisoned".into()));
                };
                let inner = &mut *guard;
                let Some(inst) = inner.instruments.get_mut(&inst_id) else {
                    return Err(EngineError::NotFound(format!("instrument '{inst_id}'")));
                };
                let bank_id = resolve_default_vault_bank_id(&inst.profile, body.bank_id.as_deref())?;
                let capture = VaultEngine::capture_bank(
                    &inst.profile,
                    &inner.db,
                    &mut transport,
                    &inst_id,
                    inst.device_id,
                    &bank_id,
                    body.max_slots,
                    now_ms,
                )?;
                let stats = VaultEngine::stats(&inner.db, Some(&inst_id))?;
                Ok(VaultCaptureResponse { capture, stats })
            };
            st.flush_deferred_din_rx();
            res
        })
        .await;
        return match join {
            Ok(Ok(resp)) => Json(resp).into_response(),
            Ok(Err(e)) => engine_err_response(e),
            Err(e) => json_error_response(
                StatusCode::INTERNAL_SERVER_ERROR,
                ErrorCode::InternalError,
                format!("live DIN vault capture task failed: {e}"),
            ),
        };
    }

    let Ok(mut guard) = state.inner.lock() else {
        return json_error_response(
            StatusCode::INTERNAL_SERVER_ERROR,
            ErrorCode::InternalError,
            "state lock poisoned",
        );
    };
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
        && let Ok(mut guard) = state.inner.lock()
    {
        let target_id = body
            .inst_id
            .clone()
            .or_else(|| guard.slot_to_inst.get(&0).cloned());
        if let Some(iid) = target_id
            && let Some(inst) = guard.instruments.get_mut(&iid)
        {
            inst.controller_router.select_page(controller_id, page_id);
        }
    }

    let raw_bytes: Vec<u8> = if let Some(explicit) = body.midi {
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

    ws.on_upgrade(move |socket| handle_ws_client(state, socket))
}

async fn handle_ws_client(state: HubState, socket: WebSocket) {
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

    // 2. Register client & send `welcome`.
    let (out_tx, mut out_rx) = mpsc::unbounded_channel::<Message>();
    let (client_id, welcome_env, any_bridge) = {
        let Ok(mut guard) = state.inner.lock() else {
            return;
        };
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
                subscribed_insts: BTreeSet::new(),
                follow_hw_touch: false,
            },
        );
        let any_bridge = guard.clients.values().any(|c| c.kind == ClientKind::DawBridge);
        (client_id, welcome, any_bridge)
    };
    state.midi.set_daw_bridge_connected(any_bridge);

    if let Ok(json) = serde_json::to_string(&welcome_env) {
        let _ = out_tx.send(Message::Text(json.into()));
    }

    // Spawn writer task forwarding queued messages to the WebSocket sink.
    let writer = tokio::spawn(async move {
        while let Some(msg) = out_rx.recv().await {
            if sink.send(msg).await.is_err() {
                break;
            }
        }
    });

    // 3. Process inbound frames until disconnect.
    while let Some(Ok(msg)) = stream.next().await {
        match msg {
            Message::Binary(bytes) => {
                handle_binary_frame(&state, &client_id, client_kind, &bytes, &out_tx);
            }
            Message::Text(text) => {
                handle_text_message(&state, &client_id, client_kind, &text, &out_tx);
            }
            Message::Close(_) => break,
            _ => {}
        }
    }

    // 4. Cleanup on disconnect: remove client, release locks & ownership, update soft_thru.
    let any_bridge_left = if let Ok(mut guard) = state.inner.lock() {
        guard.clients.remove(&client_id);
        for inst in guard.instruments.values_mut() {
            inst.shadow.release_client(&client_id);
        }
        guard.clients.values().any(|c| c.kind == ClientKind::DawBridge)
    } else {
        false
    };
    state.midi.set_daw_bridge_connected(any_bridge_left);
    drop(out_tx);
    let _ = writer.await;
}

fn send_error(
    tx: &mpsc::UnboundedSender<Message>,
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
        let _ = tx.send(Message::Text(s.into()));
    }
}

fn send_json(tx: &mpsc::UnboundedSender<Message>, seq: Option<u64>, message: WireMessage) {
    let env = WireEnvelope::new(seq, message);
    if let Ok(s) = serde_json::to_string(&env) {
        let _ = tx.send(Message::Text(s.into()));
    }
}

fn broadcast_binary_locked(
    guard: &HubInner,
    inst_id: &str,
    frame: Vec<u8>,
    exclude_client: Option<&str>,
) {
    let bytes = axum::body::Bytes::from(frame);
    for (cid, client) in &guard.clients {
        if exclude_client == Some(cid.as_str()) {
            continue;
        }
        if client.subscribed_insts.contains(inst_id) {
            let _ = client.tx.send(Message::Binary(bytes.clone()));
        }
    }
}

fn broadcast_json_locked(
    guard: &HubInner,
    inst_id: &str,
    json: String,
    exclude_client: Option<&str>,
) {
    for (cid, client) in &guard.clients {
        if exclude_client == Some(cid.as_str()) {
            continue;
        }
        if client.subscribed_insts.contains(inst_id) {
            let _ = client.tx.send(Message::Text(json.clone().into()));
        }
    }
}

fn broadcast_hw_activity_locked(guard: &HubInner, json: String) {
    for client in guard.clients.values() {
        if client.follow_hw_touch || !client.subscribed_insts.is_empty() {
            let _ = client.tx.send(Message::Text(json.clone().into()));
        }
    }
}

fn broadcast_controller_activity_locked(guard: &HubInner, inst_id: &str, json: String) {
    for client in guard.clients.values() {
        if client.kind == ClientKind::Screen
            || client.follow_hw_touch
            || client.subscribed_insts.contains(inst_id)
        {
            let _ = client.tx.send(Message::Text(json.clone().into()));
        }
    }
}

fn handle_binary_frame(
    state: &HubState,
    client_id: &str,
    client_kind: ClientKind,
    raw: &[u8],
    out_tx: &mpsc::UnboundedSender<Message>,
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

    let now_ms = now_epoch_ms();
    let mut tx_packets: Vec<Vec<u8>> = Vec::new();
    {
        let Ok(mut guard) = state.inner.lock() else {
            return;
        };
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
        drain_mux_locked(inst, now_ms, &mut tx_packets);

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
        if let Ok(encoded) = delta_frame.encode(enc) {
            broadcast_binary_locked(&guard, &inst_id, encoded.to_vec(), None);
        }
    }

    for pkt in tx_packets {
        state.midi.send_din_out(&pkt);
    }
}

fn handle_text_message(
    state: &HubState,
    client_id: &str,
    client_kind: ClientKind,
    text: &str,
    out_tx: &mpsc::UnboundedSender<Message>,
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
    let mut tx_packets: Vec<Vec<u8>> = Vec::new();

    match env.message {
        WireMessage::Hello { .. } => {
            // Already authenticated.
        }
        WireMessage::Subscribe {
            inst_id,
            follow_hw_touch,
            ..
        } => {
            let Ok(mut guard) = state.inner.lock() else {
                return;
            };
            if let Some(client) = guard.clients.get_mut(client_id) {
                client.subscribed_insts.insert(inst_id.clone());
                client.follow_hw_touch = follow_hw_touch;
            }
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
            let snap = inst.shadow.to_state_snapshot(
                &inst.inst_id,
                inst.inst_slot,
                &inst.compiled_schema.schema_hash,
                inst.mux.transport_playing(),
            );
            send_json(out_tx, seq, snap);
        }
        WireMessage::GestureBegin {
            inst_id,
            part,
            param_id,
        } => {
            let Ok(mut guard) = state.inner.lock() else {
                return;
            };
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
            if let Err(code) = inst.shadow.begin_gesture(client_id, part, param.index, now_ms) {
                send_error(
                    out_tx,
                    seq,
                    code,
                    format!("param '{param_id}' is gesture-locked by another client"),
                    true,
                );
            }
        }
        WireMessage::GestureEnd {
            inst_id,
            part,
            param_id,
            final_value,
        } => {
            let Ok(mut guard) = state.inner.lock() else {
                return;
            };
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
                    drain_mux_locked(inst, now_ms, &mut tx_packets);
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
                        broadcast_binary_locked(&guard, &inst_id, encoded.to_vec(), None);
                    }
                }
                Err(code) => {
                    send_error(out_tx, seq, code, "gesture locked by another client", true);
                }
            }
        }
        WireMessage::ParamSet {
            inst_id,
            part,
            changes,
        } => {
            let mut bin_broadcasts: Vec<Vec<u8>> = Vec::new();
            let Ok(mut guard) = state.inner.lock() else {
                return;
            };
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
            for (key, val_json) in changes {
                let param = inst
                    .profile
                    .param_by_id(&key)
                    .cloned()
                    .or_else(|| key.parse::<u16>().ok().and_then(|i| inst.profile.param_by_index(i).cloned()));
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
                match inst.shadow.apply_client_write(
                    client_id,
                    client_kind,
                    part,
                    param.index,
                    val,
                    now_ms,
                ) {
                    Ok(out) if !out.suppressed_by_lock => {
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
                        send_error(out_tx, seq, code, "gesture locked by another client", true);
                    }
                }
            }
            drain_mux_locked(inst, now_ms, &mut tx_packets);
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
            let hits: Vec<PresetHit> = match state.inner.lock() {
                Ok(guard) => {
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
                        limit.unwrap_or(50),
                    ) {
                        Ok(h) => h,
                        Err(err) => {
                            send_error(out_tx, seq, err.error_code(), err.to_string(), true);
                            return;
                        }
                    }
                }
                Err(_) => return,
            };
            send_json(out_tx, seq, WireMessage::PresetResults { hits });
        }
        WireMessage::PresetAudition {
            inst_id,
            part,
            preset_id,
        } => {
            // RAM-only audition: never auto-write User Flash!
            let Ok(mut guard) = state.inner.lock() else {
                return;
            };
            let preset = guard.db.get_preset(&preset_id).ok().flatten();
            let params_json: Option<String> = guard
                .db
                .conn()
                .query_row(
                    "SELECT params_json FROM presets WHERE preset_id = ?1",
                    [preset_id.as_str()],
                    |row| row.get(0),
                )
                .ok();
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
            let mut bin_broadcasts: Vec<Vec<u8>> = Vec::new();
            if let Some(p) = preset {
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

                // Parse params_json (object mapping param_id or numeric index -> i32) and enqueue Q2 RAM edits.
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
                drain_mux_locked(inst, now_ms, &mut tx_packets);
                for b in bin_broadcasts {
                    broadcast_binary_locked(&guard, &inst_id, b, None);
                }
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
        WireMessage::SnapshotPush { inst_id, part } => {
            let Ok(mut guard) = state.inner.lock() else {
                return;
            };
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
            drain_mux_locked(inst, now_ms, &mut tx_packets);
        }
        WireMessage::ControlRename {
            inst_id,
            part,
            param_id,
            label,
        } => {
            let Ok(mut guard) = state.inner.lock() else {
                return;
            };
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
                broadcast_json_locked(&guard, &inst_id, json, None);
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
            let Ok(mut guard) = state.inner.lock() else {
                return;
            };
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
            );
        }
        WireMessage::RecallCancel {
            inst_id,
            target_seq,
        } => {
            let Ok(mut guard) = state.inner.lock() else {
                return;
            };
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
            let meta_opt = inst.active_recall_jobs.remove(&target_seq);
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
            if canceled || meta_opt.is_some() || inst.active_recall_seq == Some(target_seq) {
                if inst.active_recall_seq == Some(target_seq)
                    || inst.mux.q3_packets_remaining() == 0
                {
                    inst.active_recall_seq = None;
                }
                let (project_key, tier, parts_total) = match meta_opt {
                    Some(m) => (m.project_key, m.tier, m.parts_total),
                    None => (String::new(), RecallTier::Tier2bScratchSlots, 0),
                };
                let progress_msg = WireMessage::RecallProgress {
                    inst_id: inst_id.clone(),
                    tier,
                    parts_done: 0,
                    parts_total,
                    bytes_sent: 0,
                    eta_ms: 0,
                    cancelable: false,
                };
                let result_msg = WireMessage::RecallResult {
                    inst_id: inst_id.clone(),
                    project_key,
                    tier,
                    status: RecallStatus::Canceled,
                    bytes_sent: 0,
                    elapsed_ms: 0,
                    flash_writes_count: 0,
                    cache_hits: 0,
                    skipped_parts: Vec::new(),
                    warnings: vec!["canceled by client".to_string()],
                };
                send_json(out_tx, Some(target_seq), result_msg.clone());
                if let Ok(pjson) =
                    serde_json::to_string(&WireEnvelope::new(Some(target_seq), progress_msg))
                {
                    broadcast_json_locked(&guard, &inst_id, pjson, Some(client_id));
                }
                if let Ok(rjson) =
                    serde_json::to_string(&WireEnvelope::new(Some(target_seq), result_msg))
                {
                    broadcast_json_locked(&guard, &inst_id, rjson, Some(client_id));
                }
            }
        }
        WireMessage::TransportState {
            inst_id,
            playing,
            bpm,
            source,
        } => {
            let Ok(mut guard) = state.inner.lock() else {
                return;
            };
            if let Some(inst) = guard.instruments.get_mut(&inst_id) {
                if source == TransportSource::DawBridge {
                    inst.mux.set_daw_transport(playing, bpm);
                }
                let env = WireEnvelope::new(
                    seq,
                    WireMessage::TransportState {
                        inst_id: inst_id.clone(),
                        playing,
                        bpm,
                        source,
                    },
                );
                if let Ok(json) = serde_json::to_string(&env) {
                    broadcast_json_locked(&guard, &inst_id, json, None);
                }
            }
        }
        WireMessage::AutomationMapUpdate {
            inst_id,
            project_key,
            mode,
            part,
            slots,
        } => {
            let Ok(guard) = state.inner.lock() else {
                return;
            };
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
                broadcast_json_locked(&guard, &inst_id, json, None);
            }
        }
        _ => {}
    }

    for pkt in tx_packets {
        state.midi.send_din_out(&pkt);
    }
}

#[allow(clippy::too_many_arguments)]
fn handle_recall_snapshot(
    state: &HubState,
    seq: Option<u64>,
    inst_id: String,
    project_key: String,
    tier: RecallTier,
    parts: Vec<RecallPartState>,
    focused_edit_part: Option<u8>,
    allow_flash_writes: bool,
    now_ms: u64,
    out_tx: &mpsc::UnboundedSender<Message>,
    tx_packets: &mut Vec<Vec<u8>>,
) {
    let start = std::time::Instant::now();
    let mut bin_broadcasts: Vec<Vec<u8>> = Vec::new();
    let mut progress_jsons: Vec<String> = Vec::new();

    let result_msg = {
        let Ok(mut guard) = state.inner.lock() else {
            return;
        };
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
        let plan = match RecallEngine::plan_recall(&inst.profile, &mut inst.shadow, db, &req, now_ms)
        {
            Ok(p) => p,
            Err(err) => {
                send_error(out_tx, seq, err.error_code(), err.to_string(), true);
                return;
            }
        };

        inst.active_recall_seq = seq;
        for msg in plan.q1_messages {
            inst.mux.enqueue_q1(msg, now_ms);
        }
        for edit in plan.q2_edits {
            // Update authoritative Shadow State and broadcast 0x02 deltas to subscribed screens.
            inst.shadow.values.insert((edit.part, edit.param_index), edit.value);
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
        for ps in &parts {
            if ps.bank_cc0.is_some() || ps.bank_cc32.is_some() || ps.program.is_some() {
                inst.shadow
                    .part_bank_program
                    .insert(ps.part, (ps.bank_cc0, ps.bank_cc32, ps.program));
            }
        }
        let dump_min_ms = inst
            .profile
            .capabilities
            .packet_delay_ms
            .dump_upload_min_ms
            .unwrap_or(synthmod_engine::DEFAULT_DUMP_UPLOAD_MIN_MS);
        let pkt_delay_ms = effective_pkt_delay_ms;
        let mut assigned_q3_ids = Vec::new();
        for job in plan.q3_jobs {
            if let Ok(jid) = inst.mux.enqueue_q3_dump(job, dump_min_ms, pkt_delay_ms, now_ms) {
                assigned_q3_ids.push(jid);
            }
        }
        for ev in plan.progress_events {
            let env = WireEnvelope::new(seq, ev);
            if let Ok(json) = serde_json::to_string(&env) {
                progress_jsons.push(json);
            }
        }
        drain_mux_locked(inst, now_ms, tx_packets);
        if inst.mux.q3_packets_remaining() > 0 {
            inst.active_recall_seq = seq;
            if let Some(s) = seq {
                inst.active_recall_jobs.insert(
                    s,
                    ActiveRecallMeta {
                        project_key: project_key.clone(),
                        tier,
                        q3_job_ids: assigned_q3_ids,
                        parts_total: parts.len() as u32,
                    },
                );
            }
        } else {
            inst.active_recall_seq = None;
        }

        for pjson in progress_jsons {
            broadcast_json_locked(&guard, &inst_id, pjson, None);
        }
        for b in bin_broadcasts {
            broadcast_binary_locked(&guard, &inst_id, b, None);
        }

        let status = if plan.skipped_parts.is_empty() {
            RecallStatus::Ok
        } else {
            RecallStatus::Partial
        };
        WireMessage::RecallResult {
            inst_id,
            project_key,
            tier,
            status,
            bytes_sent: plan.bytes_planned as u64,
            elapsed_ms: start.elapsed().as_millis() as u64,
            flash_writes_count: plan.flash_writes_count,
            cache_hits: plan.cache_hits,
            skipped_parts: plan.skipped_parts,
            warnings: plan.warnings,
        }
    };

    send_json(out_tx, seq, result_msg);
}

fn normalize_recall_dump_blob(inst: &ManagedInstrument, raw_blob: Vec<u8>) -> Vec<u8> {
    if raw_blob.is_empty() || raw_blob.first() == Some(&0xF0) {
        return raw_blob;
    }
    if let Some(storage) = &inst.profile.storage {
        let scratch_cc32 = inst
            .profile
            .capabilities
            .scratch_user_slots
            .as_ref()
            .and_then(|s| s.bank_cc32);
        let bank_opt = storage
            .banks
            .iter()
            .find(|b| b.writable && (scratch_cc32.is_none() || b.select_cc32 == scratch_cc32))
            .or_else(|| storage.banks.iter().find(|b| b.writable))
            .or_else(|| storage.banks.first());
        if let Some(bank) = bank_opt {
            let slot = inst
                .profile
                .capabilities
                .scratch_user_slots
                .as_ref()
                .map(|s| s.slot_start)
                .unwrap_or(bank.slot_start);
            if let Ok(frames) = storage.encode_dump(inst.device_id, bank, slot, &raw_blob) {
                let flat: Vec<u8> = frames.into_iter().flatten().collect();
                if !flat.is_empty() {
                    return flat;
                }
            }
        }
    }
    raw_blob
}

fn find_raw_blob_in_db(db: &EngineDb, inst: &ManagedInstrument, key: &str) -> Option<Vec<u8>> {
    let conn = db.conn();
    // 1. Check `presets` by sha256, hw_synced_sha256, or preset_id.
    if let Ok(blob) = conn.query_row(
        "SELECT raw_blob FROM presets
         WHERE (sha256 = ?1 OR hw_synced_sha256 = ?1 OR preset_id = ?1)
           AND length(raw_blob) > 0
         ORDER BY updated_at DESC LIMIT 1",
        [key],
        |r| r.get::<_, Vec<u8>>(0),
    ) {
        return Some(normalize_recall_dump_blob(inst, blob));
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
                return Some(normalize_recall_dump_blob(inst, blob));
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
        return Some(normalize_recall_dump_blob(inst, blob));
    }

    // 4. Check `hw_slot_backups` for `(inst_id, sha256)`.
    if let Ok(blob) = conn.query_row(
        "SELECT raw_blob FROM hw_slot_backups
         WHERE inst_id = ?1 AND sha256 = ?2 AND length(raw_blob) > 0
         ORDER BY created_at DESC LIMIT 1",
        [inst.inst_id.as_str(), key],
        |r| r.get::<_, Vec<u8>>(0),
    ) {
        return Some(normalize_recall_dump_blob(inst, blob));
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
