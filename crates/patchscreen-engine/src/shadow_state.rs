//! Bidirectional Shadow State, separate TX/RX contexts, echo suppression,
//! multi-client contention precedence, and E-MU `0x1C` Current Setup Dump parser.
//!
//! `0x1C` Current Setup Dump layout adapted from adamjansch/Proteusific (`dd86cc6`), MIT —
//! Modified by PatchScreen. Uses CORRECT LSB-first `u14_le` decoding (does NOT copy
//! Proteusific's swapped `MIDIWord+Utilities.swift:40-57`!).

use std::collections::BTreeMap;

use serde::{Deserialize, Serialize};
use patchscreen_core::hooks::decode_u14_le;
use patchscreen_core::profile::{Profile, RxContext};
use patchscreen_core::wire::{
    ActivePresetInfo, ClaimMode, ClientKind, ConflictOwnerInfo, DawOwnerInfo, ErrorCode,
    WireMessage,
};

use crate::error::EngineError;
use crate::q2_serializer::decode_live_edit_sysex;
use crate::sysex_asm::validate_sysex_device_id;

pub const DEFAULT_HW_ECHO_WINDOW_MS: u64 = 200;
pub const DEFAULT_GESTURE_TTL_MS: u64 = 2_000;
/// Active `DawBridge` automation lane window (`SPEC.md` §3.5 Priority 2): unlocked discrete
/// `Screen`/`Cli` writes on a DAW-owned part are suppressed while automation is actively streaming.
pub const DEFAULT_DAW_AUTO_ACTIVE_MS: u64 = 250;

#[derive(Debug, Clone, PartialEq, Eq)]
struct GestureLock {
    client_id: String,
    expires_at_ms: u64,
}

#[derive(Debug, Clone, PartialEq, Eq)]
struct EchoEntry {
    part: u8,
    param_index: u16,
    value: i32,
    ts_ms: u64,
}

/// Outcome of a client (`screen` / `daw_bridge` / `cli`) parameter write.
#[derive(Debug, Clone, PartialEq, Eq)]
pub struct WriteOutcome {
    pub changed: bool,
    pub value: i32,
    pub rev: u32,
    /// `true` if a `daw_bridge` playback write was suppressed while a `gesture_begin` lock is held.
    pub suppressed_by_lock: bool,
}

/// Outcome of applying an incoming hardware parameter update (`origin: "synth_hw"`).
#[derive(Debug, Clone, PartialEq, Eq)]
pub enum HwUpdateOutcome {
    /// Matched a recent Hub TX within `hw_echo_window_ms`; suppressed silently (`NO hw_activity`).
    EchoSuppressed { part: u8, param_index: u16 },
    /// Active drag lock or DAW automation owns this parameter; stored as `0x03` pickup ghost.
    GhostUpdated {
        part: u8,
        param_index: u16,
        param_id: String,
        value: i32,
        rev: u32,
    },
    /// Updated authoritative Shadow State (`0x02` delta + genuine `hw_activity`).
    ValueUpdated {
        part: u8,
        param_index: u16,
        param_id: String,
        value: i32,
        rev: u32,
        emit_hw_activity: bool,
    },
}

/// Authoritative Shadow State for a single managed instrument.
#[derive(Debug, Clone)]
pub struct ShadowState {
    pub values: BTreeMap<(u8, u16), i32>,
    pub string_values: BTreeMap<(u8, u16), String>,
    pub hw_ghost_values: BTreeMap<(u8, u16), i32>,
    /// Last observed physical value per `(part, param_index)` while ghosted, for crossed-interval pickup.
    hw_last_ghost_phys: BTreeMap<(u8, u16), i32>,
    /// Authoritative value established by physical pot pickup, allowing continuous post-pickup
    /// sweeps while DAW part ownership remains active until an external write or drag lock intervenes.
    hw_picked_up_at: BTreeMap<(u8, u16), i32>,
    pub confirmed: bool,
    pub rev: u32,
    pub active_presets: BTreeMap<u8, ActivePresetInfo>,
    pub part_rom_ids: BTreeMap<u8, u16>,
    pub daw_ownership: BTreeMap<u8, DawOwnerInfo>,
    pub multi_owner: Option<ConflictOwnerInfo>,
    /// Separate per-`device_id` RX contexts (initialized to `null` fail-safe on boot/reconnect).
    rx_contexts: BTreeMap<u8, RxContext>,
    gesture_locks: BTreeMap<(u8, u16), GestureLock>,
    /// Last timestamp (`now_ms`) at which `DawBridge` wrote to `(part, param_index)`.
    last_daw_auto_ts: BTreeMap<(u8, u16), u64>,
    echo_window: Vec<EchoEntry>,
    pub hw_echo_window_ms: u64,
    pub gesture_ttl_ms: u64,
    pub daw_auto_active_window_ms: u64,
    /// Optional bank/program state tracked per part for diff-on-recall.
    pub part_bank_program: BTreeMap<u8, PartBankProgram>,
    /// Custom user labels broadcast via `control_rename`.
    pub custom_labels: BTreeMap<(u8, u16), String>,
}

/// `(bank_msb, bank_lsb, program)` state tracked per MIDI part.
pub type PartBankProgram = (Option<u8>, Option<u8>, Option<u8>);

impl ShadowState {
    pub fn new(two_way: bool) -> Self {
        Self {
            values: BTreeMap::new(),
            string_values: BTreeMap::new(),
            hw_ghost_values: BTreeMap::new(),
            hw_last_ghost_phys: BTreeMap::new(),
            hw_picked_up_at: BTreeMap::new(),
            confirmed: two_way,
            rev: 0,
            active_presets: BTreeMap::new(),
            part_rom_ids: BTreeMap::new(),
            daw_ownership: BTreeMap::new(),
            multi_owner: None,
            rx_contexts: BTreeMap::new(),
            gesture_locks: BTreeMap::new(),
            last_daw_auto_ts: BTreeMap::new(),
            echo_window: Vec::new(),
            hw_echo_window_ms: DEFAULT_HW_ECHO_WINDOW_MS,
            gesture_ttl_ms: DEFAULT_GESTURE_TTL_MS,
            daw_auto_active_window_ms: DEFAULT_DAW_AUTO_ACTIVE_MS,
            part_bank_program: BTreeMap::new(),
            custom_labels: BTreeMap::new(),
        }
    }

    /// Returns the RX decode context for `device_id` (`null` fail-safe by default).
    pub fn rx_context(&self, device_id: u8) -> RxContext {
        self.rx_contexts.get(&device_id).cloned().unwrap_or_default()
    }

    /// Pre-seeds an RX context (used by tests).
    pub fn set_rx_context(&mut self, device_id: u8, ctx: RxContext) {
        self.rx_contexts.insert(device_id, ctx);
    }

    /// Resets all RX contexts to `null` (boot, reconnect, or device reset) and clears confirmation
    /// for 1-way instruments.
    pub fn reset_contexts_on_reconnect(&mut self, two_way: bool) {
        self.rx_contexts.clear();
        self.echo_window.clear();
        self.hw_last_ghost_phys.clear();
        self.hw_picked_up_at.clear();
        self.last_daw_auto_ts.clear();
        if !two_way {
            self.confirmed = false;
        }
    }

    /// Seeds default parameter values for any `(part, param.index)` missing from `self.values`
    /// (e.g. when newly enabled hardware expansion overlays introduce additive parameters, `#45 P1-14`).
    pub fn seed_missing_defaults(&mut self, profile: &Profile, part: u8) -> usize {
        let mut seeded = 0usize;
        for p in &profile.parameters {
            let key = (part, p.index);
            if let std::collections::btree_map::Entry::Vacant(e) = self.values.entry(key)
                && let Some(def_i32) = p.default.as_i32()
            {
                e.insert(def_i32);
                seeded += 1;
            }
        }
        if seeded > 0 {
            self.rev = self.rev.wrapping_add(1);
        }
        seeded
    }

    /// Returns the `client_id` currently holding an unexpired `gesture_begin` lock on
    /// `(part, param_index)`, if any.
    pub fn gesture_owner(&self, part: u8, param_index: u16, now_ms: u64) -> Option<&str> {
        self.gesture_locks
            .get(&(part, param_index))
            .filter(|l| l.expires_at_ms > now_ms)
            .map(|l| l.client_id.as_str())
    }

    /// Expires stale `gesture_begin` drag locks past `gesture_ttl_ms`.
    pub fn expire_stale_gestures(&mut self, now_ms: u64) {
        self.gesture_locks
            .retain(|_, lock| lock.expires_at_ms > now_ms);
    }

    /// Records a Hub-transmitted write for echo suppression within `hw_echo_window_ms`.
    pub fn record_hub_tx(&mut self, part: u8, param_index: u16, value: i32, now_ms: u64) {
        self.prune_echo_window(now_ms);
        self.echo_window.push(EchoEntry {
            part,
            param_index,
            value,
            ts_ms: now_ms,
        });
    }

    fn prune_echo_window(&mut self, now_ms: u64) {
        let win = self.hw_echo_window_ms;
        self.echo_window
            .retain(|e| now_ms.saturating_sub(e.ts_ms) <= win);
    }

    fn matches_recent_echo(&mut self, part: u8, param_index: u16, value: i32, now_ms: u64) -> bool {
        self.prune_echo_window(now_ms);
        self.echo_window
            .iter()
            .any(|e| e.part == part && e.param_index == param_index && e.value == value)
    }

    /// Acquires or refreshes an exclusive `gesture_begin` drag lock (`2000 ms` default TTL).
    pub fn begin_gesture(
        &mut self,
        client_id: &str,
        part: u8,
        param_index: u16,
        now_ms: u64,
    ) -> Result<(), ErrorCode> {
        let ttl = self.gesture_ttl_ms;
        self.begin_gesture_with_ttl(client_id, part, param_index, now_ms, ttl)
    }

    /// Acquires or refreshes an exclusive `gesture_begin` lock with a caller-specified `ttl_ms`
    /// (e.g. `250 ms` rolling lease for hardware `ctrl:<id>` turns vs `2000 ms` for touch drags).
    pub fn begin_gesture_with_ttl(
        &mut self,
        client_id: &str,
        part: u8,
        param_index: u16,
        now_ms: u64,
        ttl_ms: u64,
    ) -> Result<(), ErrorCode> {
        self.expire_stale_gestures(now_ms);
        let key = (part, param_index);
        if let Some(existing) = self.gesture_locks.get(&key)
            && existing.client_id != client_id
        {
            return Err(ErrorCode::GestureLocked);
        }
        self.hw_picked_up_at.remove(&key);
        self.gesture_locks.insert(
            key,
            GestureLock {
                client_id: client_id.to_string(),
                expires_at_ms: now_ms.saturating_add(ttl_ms),
            },
        );
        Ok(())
    }

    /// Releases a `gesture_begin` lock, updates authoritative state, and records an echo entry.
    pub fn end_gesture(
        &mut self,
        client_id: &str,
        part: u8,
        param_index: u16,
        final_value: i32,
        now_ms: u64,
    ) -> Result<WriteOutcome, ErrorCode> {
        self.expire_stale_gestures(now_ms);
        let key = (part, param_index);
        if let Some(existing) = self.gesture_locks.get(&key)
            && existing.client_id != client_id
        {
            return Err(ErrorCode::GestureLocked);
        }
        self.gesture_locks.remove(&key);
        self.hw_picked_up_at.remove(&key);
        if !self.hw_ghost_values.contains_key(&key) {
            self.hw_last_ghost_phys.remove(&key);
        }

        let prev = self.values.insert(key, final_value);
        let changed = prev != Some(final_value);
        if changed {
            self.rev = self.rev.wrapping_add(1);
        }
        self.record_hub_tx(part, param_index, final_value, now_ms);
        Ok(WriteOutcome {
            changed,
            value: final_value,
            rev: self.rev,
            suppressed_by_lock: false,
        })
    }

    /// Applies a write from a client respecting multi-client contention precedence:
    /// `gesture_begin` lock (1) > `daw_bridge` automation (2) > idle screen/cli (3).
    pub fn apply_client_write(
        &mut self,
        client_id: &str,
        client_kind: ClientKind,
        part: u8,
        param_index: u16,
        value: i32,
        now_ms: u64,
    ) -> Result<WriteOutcome, ErrorCode> {
        self.apply_client_write_with_ttl(
            client_id,
            client_kind,
            part,
            param_index,
            value,
            now_ms,
            None,
        )
    }

    /// Applies a client write, optionally refreshing an owned gesture lock with a custom `ttl_ms`.
    #[allow(clippy::too_many_arguments)]
    pub fn apply_client_write_with_ttl(
        &mut self,
        client_id: &str,
        client_kind: ClientKind,
        part: u8,
        param_index: u16,
        value: i32,
        now_ms: u64,
        ttl_override_ms: Option<u64>,
    ) -> Result<WriteOutcome, ErrorCode> {
        self.expire_stale_gestures(now_ms);
        let key = (part, param_index);
        let ttl = ttl_override_ms.unwrap_or(self.gesture_ttl_ms);

        if let Some(lock) = self.gesture_locks.get_mut(&key) {
            if lock.client_id == client_id {
                lock.expires_at_ms = now_ms.saturating_add(ttl);
            } else if client_kind == ClientKind::DawBridge {
                // Temporarily suppress playback automation during active touch drag / controller turn.
                let cur = self.values.get(&key).copied().unwrap_or(value);
                return Ok(WriteOutcome {
                    changed: false,
                    value: cur,
                    rev: self.rev,
                    suppressed_by_lock: true,
                });
            } else {
                return Err(ErrorCode::GestureLocked);
            }
        } else if client_kind != ClientKind::DawBridge
            && self.is_part_daw_owned(part)
            && self
                .last_daw_auto_ts
                .get(&key)
                .is_some_and(|&ts| now_ms.saturating_sub(ts) <= self.daw_auto_active_window_ms)
        {
            // SPEC.md §3.5 Priority 2: unlocked discrete Screen/Cli writes yield to an actively
            // streaming DAW automation lane on DAW-owned parts (gesture_begin locks supersede!).
            let cur = self.values.get(&key).copied().unwrap_or(value);
            return Ok(WriteOutcome {
                changed: false,
                value: cur,
                rev: self.rev,
                suppressed_by_lock: true,
            });
        }

        if client_kind == ClientKind::DawBridge {
            self.last_daw_auto_ts.insert(key, now_ms);
        }

        self.hw_picked_up_at.remove(&key);
        if !self.hw_ghost_values.contains_key(&key) {
            self.hw_last_ghost_phys.remove(&key);
        }
        let prev = self.values.insert(key, value);
        let changed = prev != Some(value);
        if changed {
            self.rev = self.rev.wrapping_add(1);
        }
        self.record_hub_tx(part, param_index, value, now_ms);
        Ok(WriteOutcome {
            changed,
            value,
            rev: self.rev,
            suppressed_by_lock: false,
        })
    }

    /// Returns `true` if a `daw_bridge` currently claims `part` (directly or via `multi`).
    pub fn is_part_daw_owned(&self, part: u8) -> bool {
        self.daw_ownership.contains_key(&part) || self.multi_owner.is_some()
    }

    /// Applies an incoming hardware parameter update (`origin: "synth_hw"`).
    ///
    /// - Suppresses echoes matching a recent Hub TX inside `hw_echo_window_ms` (`NO hw_activity`).
    /// - Updates `hw_ghost_values` (`0x03`) instead of fighting active drag locks or DAW ownership.
    /// - Otherwise updates authoritative `values`, increments `rev`, and signals `hw_activity`.
    pub fn apply_hw_param(
        &mut self,
        param_id: &str,
        part: u8,
        param_index: u16,
        value: i32,
        now_ms: u64,
    ) -> HwUpdateOutcome {
        self.expire_stale_gestures(now_ms);
        if self.matches_recent_echo(part, param_index, value, now_ms) {
            return HwUpdateOutcome::EchoSuppressed { part, param_index };
        }

        let key = (part, param_index);
        let contended = self.gesture_locks.contains_key(&key) || self.is_part_daw_owned(part);
        if contended {
            let target_opt = self.values.get(&key).copied();
            let already_picked_up = !self.gesture_locks.contains_key(&key)
                && !self.hw_ghost_values.contains_key(&key)
                && target_opt.is_some()
                && self.hw_picked_up_at.get(&key).copied() == target_opt;

            if already_picked_up {
                self.hw_picked_up_at.insert(key, value);
            } else {
                self.hw_picked_up_at.remove(&key);
                let prev_opt = self
                    .hw_last_ghost_phys
                    .get(&key)
                    .or_else(|| self.hw_ghost_values.get(&key))
                    .copied();
                // Crossed-interval pickup: promote when turning across target in either direction,
                // or on exact match on first physical observation.
                let crossed = match (target_opt, prev_opt) {
                    (Some(target), Some(prev)) => {
                        (prev <= target && value >= target) || (prev >= target && value <= target)
                    }
                    (Some(target), None) => value == target,
                    (None, _) => false,
                };
                if crossed {
                    self.hw_ghost_values.remove(&key);
                    self.hw_last_ghost_phys.remove(&key);
                    self.hw_picked_up_at.insert(key, value);
                } else {
                    self.hw_ghost_values.insert(key, value);
                    self.hw_last_ghost_phys.insert(key, value);
                    return HwUpdateOutcome::GhostUpdated {
                        part,
                        param_index,
                        param_id: param_id.to_string(),
                        value,
                        rev: self.rev,
                    };
                }
            }
        } else {
            self.hw_picked_up_at.remove(&key);
        }

        self.hw_ghost_values.remove(&key);
        self.hw_last_ghost_phys.remove(&key);
        self.values.insert(key, value);
        self.rev = self.rev.wrapping_add(1);
        self.confirmed = true;
        HwUpdateOutcome::ValueUpdated {
            part,
            param_index,
            param_id: param_id.to_string(),
            value,
            rev: self.rev,
            emit_hw_activity: true,
        }
    }

    /// Decodes an incoming SysEx live-edit frame (E-MU stateful `param_edit`, Roland `DT1`,
    /// Oberheim Matrix-1000 `0x06`, Yamaha TX81Z `VCED`/`ACED`, or generic single-param SysEx)
    /// using the device's separate `rx_context` and applies every decoded parameter through
    /// [`ShadowState::apply_hw_param`].
    pub fn apply_hw_sysex(
        &mut self,
        profile: &Profile,
        device_id: u8,
        frame: &[u8],
        now_ms: u64,
    ) -> Result<(Vec<HwUpdateOutcome>, Vec<String>), EngineError> {
        validate_sysex_device_id(frame)?;
        let mut ctx = self.rx_context(device_id);
        let report = decode_live_edit_sysex(profile, Some(device_id), frame, &mut ctx)?;
        ctx.last_ctx_ts_ms = now_ms;
        self.rx_contexts.insert(device_id, ctx);

        let mut outcomes = Vec::with_capacity(report.values.len());
        for dv in report.values {
            if dv.param_id == "multitimbral.preset_rom_id" {
                self.part_rom_ids
                    .insert(dv.part, dv.value.clamp(0, u16::MAX as i32) as u16);
            }
            outcomes.push(self.apply_hw_param(
                &dv.param_id,
                dv.part,
                dv.param_index,
                dv.value,
                now_ms,
            ));
        }
        Ok((outcomes, report.warnings))
    }

    /// Claims ownership for a `daw_bridge` (`mode: "multi"` or single `part`).
    pub fn claim_part(
        &mut self,
        client_id: &str,
        mode: ClaimMode,
        part: Option<u8>,
        project_key: &str,
        bridge_label: &str,
        force: bool,
    ) -> Result<DawOwnerInfo, ConflictOwnerInfo> {
        let info = DawOwnerInfo {
            client_id: client_id.to_string(),
            label: bridge_label.to_string(),
            project_key: Some(project_key.to_string()),
        };

        match mode {
            ClaimMode::Multi => {
                if !force {
                    if let Some(existing) = &self.multi_owner
                        && existing.client_id != client_id
                    {
                        return Err(existing.clone());
                    }
                    if let Some((&p, owner)) = self
                        .daw_ownership
                        .iter()
                        .find(|(_, o)| o.client_id != client_id)
                    {
                        return Err(ConflictOwnerInfo {
                            client_id: owner.client_id.clone(),
                            label: owner.label.clone(),
                            project_key: owner.project_key.clone().unwrap_or_default(),
                            mode: ClaimMode::Part,
                            part: Some(p),
                        });
                    }
                } else {
                    self.daw_ownership.clear();
                }
                self.multi_owner = Some(ConflictOwnerInfo {
                    client_id: client_id.to_string(),
                    label: bridge_label.to_string(),
                    project_key: project_key.to_string(),
                    mode: ClaimMode::Multi,
                    part: None,
                });
                Ok(info)
            }
            ClaimMode::Part => {
                let target_part = part.unwrap_or(1);
                if !force {
                    if let Some(existing) = &self.multi_owner
                        && existing.client_id != client_id
                    {
                        return Err(existing.clone());
                    }
                    if let Some(owner) = self.daw_ownership.get(&target_part)
                        && owner.client_id != client_id
                    {
                        return Err(ConflictOwnerInfo {
                            client_id: owner.client_id.clone(),
                            label: owner.label.clone(),
                            project_key: owner.project_key.clone().unwrap_or_default(),
                            mode: ClaimMode::Part,
                            part: Some(target_part),
                        });
                    }
                }
                self.daw_ownership.insert(target_part, info.clone());
                Ok(info)
            }
        }
    }

    /// Releases all gesture locks and DAW ownership held by a disconnected client.
    pub fn release_client(&mut self, client_id: &str) {
        self.gesture_locks.retain(|_, l| l.client_id != client_id);
        self.daw_ownership.retain(|_, o| o.client_id != client_id);
        if self
            .multi_owner
            .as_ref()
            .is_some_and(|m| m.client_id == client_id)
        {
            self.multi_owner = None;
        }
        if self.daw_ownership.is_empty() && self.multi_owner.is_none() {
            self.last_daw_auto_ts.clear();
        } else {
            let multi_active = self.multi_owner.is_some();
            let owned_parts: Vec<u8> = self.daw_ownership.keys().copied().collect();
            if !multi_active {
                self.last_daw_auto_ts
                    .retain(|(part, _), _| owned_parts.contains(part));
            }
        }
    }

    /// Updates Shadow State from a decoded `0x1C` Current Setup Dump.
    pub fn apply_current_setup_dump(&mut self, dump: &CurrentSetupDump) {
        for ch in &dump.channels {
            let part = ch.midi_channel.saturating_add(1);
            self.part_rom_ids.insert(part, ch.rom_id);
            self.active_presets.entry(part).or_insert_with(|| ActivePresetInfo {
                name: format!("Preset {}", ch.preset_id),
                category: None,
            });
        }
        self.confirmed = true;
        self.rev = self.rev.wrapping_add(1);
    }

    /// Builds a `patchscreen.wire/v0.1` `state_snapshot` JSON message.
    pub fn to_state_snapshot(
        &self,
        inst_id: &str,
        inst_slot: u8,
        schema_hash: &str,
        transport_playing: bool,
    ) -> WireMessage {
        let mut values_map: BTreeMap<String, BTreeMap<String, serde_json::Value>> = BTreeMap::new();
        for (&(part, idx), &val) in &self.values {
            values_map
                .entry(part.to_string())
                .or_default()
                .insert(idx.to_string(), serde_json::json!(val));
        }
        for (&(part, idx), s) in &self.string_values {
            values_map
                .entry(part.to_string())
                .or_default()
                .insert(idx.to_string(), serde_json::json!(s));
        }

        let mut ghosts_map: BTreeMap<String, BTreeMap<String, serde_json::Value>> = BTreeMap::new();
        for (&(part, idx), &val) in &self.hw_ghost_values {
            ghosts_map
                .entry(part.to_string())
                .or_default()
                .insert(idx.to_string(), serde_json::json!(val));
        }

        let active_presets = self
            .active_presets
            .iter()
            .map(|(p, info)| (p.to_string(), info.clone()))
            .collect();

        let mut daw_ownership: BTreeMap<String, DawOwnerInfo> = self
            .daw_ownership
            .iter()
            .map(|(p, info)| (p.to_string(), info.clone()))
            .collect();
        if let Some(m) = &self.multi_owner {
            daw_ownership.insert(
                "0".to_string(),
                DawOwnerInfo {
                    client_id: m.client_id.clone(),
                    label: m.label.clone(),
                    project_key: Some(m.project_key.clone()),
                },
            );
        }

        WireMessage::StateSnapshot {
            inst_id: inst_id.to_string(),
            inst_slot,
            schema_hash: schema_hash.to_string(),
            rev: self.rev,
            confirmed: self.confirmed,
            transport_playing,
            active_presets,
            daw_ownership,
            values: values_map,
            hw_ghost_values: ghosts_map,
        }
    }
}

// ---------------------------------------------------------------------------
// E-MU `0x1C` Current Setup Dump Parser (adapted from Proteusific, MIT)
// ---------------------------------------------------------------------------

#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
pub struct SetupChannelParams {
    pub midi_channel: u8,
    pub preset_id: u16,
    pub volume: u16,
    pub pan: u16,
    pub mix_output: u16,
    pub channel_enable: bool,
    pub receive_program_change: bool,
    pub rom_id: u16,
}

#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
pub struct CurrentSetupDump {
    pub device_id: u8,
    pub title: String,
    pub master_general: Vec<u16>,
    pub master_midi: Vec<u16>,
    pub master_effects: Vec<u16>,
    pub non_channel: Vec<u16>,
    pub channels: Vec<SetupChannelParams>,
}

impl CurrentSetupDump {
    /// Parses an E-MU Proteus 2000 / XL-7 `0x1C` Current Setup Dump response frame.
    ///
    /// Uses proper LSB-first `u14_le` word decoding (`(hi << 7) | lo`).
    pub fn parse(data: &[u8]) -> Result<Self, EngineError> {
        if data.len() < 37
            || data[0] != 0xF0
            || data[1] != 0x18
            || data[2] != 0x0F
            || data[4] != 0x55
            || data[5] != 0x1C
            || *data.last().unwrap_or(&0) != 0xF7
        {
            return Err(EngineError::InvalidDump(
                "not a valid E-MU 0x1C Current Setup Dump frame".into(),
            ));
        }
        let device_id = data[3];
        if device_id > 0x7F {
            return Err(EngineError::InvalidDump(format!(
                "invalid 0x1C device_id byte 0x{device_id:02X} (> 0x7F)"
            )));
        }
        let body_end = data.len() - 1;
        let mut off = 6;

        let read_word = |off: &mut usize| -> Result<u16, EngineError> {
            if *off + 2 > body_end {
                return Err(EngineError::InvalidDump(format!(
                    "truncated 0x1C dump at byte {off}"
                )));
            }
            let val = decode_u14_le(&data[*off..*off + 2])
                .map_err(|e| EngineError::InvalidDump(e.to_string()))?;
            *off += 2;
            Ok(val as u16)
        };

        let read_words = |off: &mut usize, count: u16| -> Result<Vec<u16>, EngineError> {
            let needed = (count as usize).saturating_mul(2);
            if (*off).checked_add(needed).is_none_or(|end| end > body_end) {
                return Err(EngineError::InvalidDump(format!(
                    "truncated 0x1C dump: count {count} exceeds remaining bytes at offset {off}"
                )));
            }
            let mut out = Vec::with_capacity(count as usize);
            for _ in 0..count {
                out.push(read_word(off)?);
            }
            Ok(out)
        };

        let n_master_gen = read_word(&mut off)?;
        let n_master_midi = read_word(&mut off)?;
        let n_master_fx = read_word(&mut off)?;
        let n_reserved = read_word(&mut off)?;
        let n_non_channel = read_word(&mut off)?;
        let n_channels = read_word(&mut off)?;
        let n_per_channel = read_word(&mut off)?;

        if n_channels > 32 {
            return Err(EngineError::InvalidDump(format!(
                "0x1C dump n_channels {n_channels} exceeds max 32"
            )));
        }
        if n_per_channel > 64 {
            return Err(EngineError::InvalidDump(format!(
                "0x1C dump n_per_channel {n_per_channel} exceeds max 64"
            )));
        }
        if n_channels > 0 && n_per_channel == 0 {
            return Err(EngineError::InvalidDump(
                "0x1C dump declares channels with n_per_channel == 0".into(),
            ));
        }

        if off + 16 > body_end {
            return Err(EngineError::InvalidDump(
                "truncated 0x1C setup name".into(),
            ));
        }
        let title_bytes = &data[off..off + 16];
        if let Some(&bad) = title_bytes.iter().find(|&&b| b > 0x7F) {
            return Err(EngineError::InvalidDump(format!(
                "invalid non-7-bit byte 0x{bad:02X} in 0x1C setup name"
            )));
        }
        let title: String = title_bytes
            .iter()
            .map(|&b| {
                if (0x20..=0x7E).contains(&b) {
                    b as char
                } else {
                    ' '
                }
            })
            .collect::<String>()
            .trim()
            .to_string();
        off += 16;

        let master_general = read_words(&mut off, n_master_gen)?;
        let master_midi = read_words(&mut off, n_master_midi)?;
        let master_effects = read_words(&mut off, n_master_fx)?;
        let _reserved = read_words(&mut off, n_reserved)?;
        let non_channel = read_words(&mut off, n_non_channel)?;

        let mut channels = Vec::with_capacity(n_channels as usize);
        for ch in 0..n_channels {
            let midi_channel = u8::try_from(ch).map_err(|_| {
                EngineError::InvalidDump(format!("0x1C channel index {ch} exceeds u8"))
            })?;
            let words = read_words(&mut off, n_per_channel)?;
            let get = |i: usize| words.get(i).copied().unwrap_or(0);
            channels.push(SetupChannelParams {
                midi_channel,
                preset_id: get(0),
                volume: get(1),
                pan: get(2),
                mix_output: get(3),
                // word 4 reserved
                channel_enable: get(5) != 0,
                // word 6 reserved
                receive_program_change: get(7) != 0,
                rom_id: get(8),
            });
        }

        Ok(Self {
            device_id,
            title,
            master_general,
            master_midi,
            master_effects,
            non_channel,
            channels,
        })
    }

    /// Returns the `MULTIMODE` SysEx Packet Delay (`master_midi[16]`) if present.
    pub fn sysex_packet_delay_ms(&self) -> Option<u16> {
        self.master_midi.get(16).copied()
    }
}
