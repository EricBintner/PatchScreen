//! Headless Dedicated Hardware MIDI Controller Router (`Q7` / `C1.2` + `C2.1`).
//!
//! Translates physical knob/fader/encoder MIDI events into [`Q2EditItem`] writes against
//! [`ShadowState`] and computes `150 ms` turn-suppressed, diff-cached LED-ring / motorized
//! fader feedback packets:
//! - Per-`(controller_id, control_id)` physical state (`last_raw_value` preserved across page flips!)
//! - 7-bit CC, 14-bit CC (`MSB + LSB`), NRPN (`CC 99/98/6/38`), and 3 relative encoder modes
//!   (`RelTwosComplement`, `RelBinaryOffset`, `RelSignMagnitude`)
//! - Crossed-interval `Pickup` (projecting `0x03` ghosts onto `ShadowState::hw_ghost_values`),
//!   `Scaled` (smooth convergence without jumps), and `Jump` takeover modes
//! - Bipolar `64 -> 0` center snap (`8192 -> 0` in 14-bit)
//! - `dt_ms` velocity acceleration (`1x..8x`) + `ticks_per_step = 6` stepped-enum hysteresis
//! - Deterministic `client_id = "ctrl:<id>"` `250 ms` rolling gesture lease in `ShadowState`
//! - `150 ms` active-turn TX-suppressed bidirectional LED-ring feedback diff cache (`poll_led_feedback`)

use std::collections::BTreeMap;

use serde::{Deserialize, Serialize};
use patchscreen_core::profile::{ParameterDef, Profile, ValueType};
use patchscreen_core::wire::ClientKind;

use crate::q2_serializer::Q2EditItem;
use crate::shadow_state::ShadowState;

pub const DEFAULT_CTRL_GESTURE_LEASE_MS: u64 = 250;
pub const DEFAULT_FEEDBACK_SUPPRESS_MS: u64 = 150;
pub const DEFAULT_ENUM_TICKS_PER_STEP: u8 = 6;
pub const DEFAULT_14BIT_COALESCE_MS: u64 = 10;

/// Wire encoding of an inbound physical control on a hardware MIDI controller.
#[derive(Debug, Clone, Copy, Default, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "snake_case")]
pub enum ControllerEncoding {
    #[default]
    Absolute7Bit,
    Absolute14Bit,
    Nrpn,
    RelTwosComplement,
    RelBinaryOffset,
    RelSignMagnitude,
}

impl ControllerEncoding {
    pub fn is_relative(self) -> bool {
        matches!(
            self,
            ControllerEncoding::RelTwosComplement
                | ControllerEncoding::RelBinaryOffset
                | ControllerEncoding::RelSignMagnitude
        )
    }
}

/// Physical pot/fader takeover behavior when misaligned with authoritative [`ShadowState`].
#[derive(Debug, Clone, Copy, Default, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "snake_case")]
pub enum TakeoverMode {
    #[default]
    Pickup,
    Scaled,
    Jump,
}

/// Relative encoder `dt_ms` velocity acceleration curve (`1x..=8x`).
#[derive(Debug, Clone, Copy, Default, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "snake_case")]
pub enum AccelCurve {
    Off,
    Linear,
    #[default]
    Expo,
}

/// Multitimbral part routing target for a mapped control (`Trap 8`).
#[derive(Debug, Clone, Copy, Default, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "snake_case")]
pub enum PartTarget {
    /// Tracks the controller/UI active part (`1..=32`), resetting pickup on part change.
    #[default]
    Active,
    /// Global/common parameter (`part = 0`).
    Global,
    /// Pinned permanently to a specific multitimbral part (`1..=32`, e.g., mixer faders).
    Fixed(u8),
}

impl PartTarget {
    pub fn resolve(self, active_part: u8) -> u8 {
        match self {
            PartTarget::Active => active_part.max(1),
            PartTarget::Global => 0,
            PartTarget::Fixed(p) => p,
        }
    }
}

/// Outbound LED-ring or motorized-fader feedback rule for a physical control (`1-based` MIDI channel `1..=16`).
#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "snake_case")]
pub enum FeedbackRule {
    Cc {
        channel: u8,
        cc: u8,
        /// Optional secondary CC `(channel, cc, color_val)` for RGB ring color (e.g. Midi Fighter Twister Ch 2).
        #[serde(default, skip_serializing_if = "Option::is_none")]
        rgb_color_cc: Option<(u8, u8, u8)>,
    },
    Nrpn {
        channel: u8,
        nrpn: u16,
        is_14bit: bool,
    },
    Note {
        channel: u8,
        note: u8,
    },
}

/// Bank/page or active-part navigation button action.
#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "snake_case")]
pub enum BankAction {
    PagePrev,
    PageNext,
    SelectPage(String),
    PartPrev,
    PartNext,
}

/// Physical bank/page button definition (`1-based` MIDI channel `1..=16`).
#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
pub struct ControllerBankButton {
    pub id: String,
    pub channel: u8,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub cc: Option<u8>,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub note: Option<u8>,
    pub action: BankAction,
}

/// Physical knob/encoder/fader/button control definition (`1-based` MIDI channel `1..=16`).
#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
pub struct ControllerControlSpec {
    pub id: String,
    pub channel: u8,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub cc: Option<u8>,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub cc_lsb: Option<u8>,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub nrpn: Option<u16>,
    #[serde(default)]
    pub encoding: ControllerEncoding,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub feedback: Option<FeedbackRule>,
}

/// Binding of one physical control on a page to a canonical synth parameter ID.
#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
pub struct ControllerBindingSpec {
    pub control_id: String,
    pub param_id: String,
    #[serde(default)]
    pub part_target: PartTarget,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub takeover: Option<TakeoverMode>,
    #[serde(default)]
    pub accel_curve: AccelCurve,
    #[serde(default)]
    pub center_snap: bool,
    #[serde(default = "default_ticks_per_step")]
    pub ticks_per_step: u8,
}

fn default_ticks_per_step() -> u8 {
    DEFAULT_ENUM_TICKS_PER_STEP
}

impl ControllerBindingSpec {
    pub fn simple(control_id: impl Into<String>, param_id: impl Into<String>) -> Self {
        Self {
            control_id: control_id.into(),
            param_id: param_id.into(),
            part_target: PartTarget::Active,
            takeover: None,
            accel_curve: AccelCurve::Expo,
            center_snap: false,
            ticks_per_step: DEFAULT_ENUM_TICKS_PER_STEP,
        }
    }
}

/// Named bank page (`A..D`) mapping physical controls to synth parameters.
#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
pub struct ControllerPageSpec {
    pub id: String,
    pub label: String,
    pub bindings: BTreeMap<String, ControllerBindingSpec>,
}

/// Complete runtime configuration for one attached controller + active synth map.
#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
pub struct ControllerDeviceConfig {
    pub controller_id: String,
    pub name: String,
    #[serde(default)]
    pub default_takeover: TakeoverMode,
    #[serde(default = "default_lease_ms")]
    pub gesture_lease_ms: u64,
    #[serde(default = "default_suppress_ms")]
    pub feedback_suppress_ms: u64,
    pub controls: Vec<ControllerControlSpec>,
    #[serde(default)]
    pub bank_buttons: Vec<ControllerBankButton>,
    pub pages: Vec<ControllerPageSpec>,
}

fn default_lease_ms() -> u64 {
    DEFAULT_CTRL_GESTURE_LEASE_MS
}
fn default_suppress_ms() -> u64 {
    DEFAULT_FEEDBACK_SUPPRESS_MS
}

/// Physical controller motion event emitted for 1-second physical MIDI Learn (`controller_activity`).
#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
pub struct ControllerActivityEvent {
    pub controller_id: String,
    pub control_id: Option<String>,
    pub channel: u8,
    pub cc: Option<u8>,
    pub nrpn: Option<u16>,
    pub raw_value: i32,
    pub encoding_hint: ControllerEncoding,
    pub ts_ms: u64,
}

/// Gesture lifecycle events generated by `ctrl:<id>` `250 ms` rolling leases.
#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "snake_case")]
pub enum ControllerGestureEvent {
    Begin {
        client_id: String,
        part: u8,
        param_index: u16,
        param_id: String,
        ts_ms: u64,
    },
    End {
        client_id: String,
        part: u8,
        param_index: u16,
        param_id: String,
        final_value: i32,
        ts_ms: u64,
    },
}

/// Result of routing an inbound MIDI message from a hardware controller.
#[derive(Debug, Clone, Default, PartialEq, Eq)]
pub struct ControllerRouteOutcome {
    pub activity: Option<ControllerActivityEvent>,
    pub page_changed: Option<String>,
    pub active_part_changed: Option<u8>,
    pub q2_edits: Vec<Q2EditItem>,
    /// `(part, param_index, ghost_param_value)` updates written into `ShadowState::hw_ghost_values`.
    pub ghost_updates: Vec<(u8, u16, i32)>,
    pub gestures: Vec<ControllerGestureEvent>,
    pub suppressed_by_lock: bool,
}

/// Wire-ready outbound LED-ring / motorized-fader MIDI feedback packet.
#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
pub struct LedFeedbackPacket {
    pub controller_id: String,
    pub control_id: String,
    pub bytes: Vec<u8>,
    pub ring_value: u16,
}

#[derive(Debug, Clone, Default)]
struct PhysicalControlState {
    /// Last physical raw MIDI value (`0..127` or `0..16383`) — preserved across page/patch flips!
    last_raw_value: Option<i32>,
    /// Last mapped parameter-domain value observed on the current `(page_id, part, param_index)`.
    last_page_mapped: Option<i32>,
    latched_page_id: Option<String>,
    latched_part: Option<u8>,
    latched_param_index: Option<u16>,
    last_committed_value: Option<i32>,
    engaged: bool,
    rel_accum: f64,
    last_turn_ms: Option<u64>,
    /// Cached MSB + timestamp for `Absolute14Bit` CC pairs.
    msb_14bit: Option<(u8, u64)>,
    pending_14bit_emit: bool,
    /// Diff cache of last transmitted LED ring / motor position (`0..127` or `0..16383`).
    last_sent_ring_val: Option<u16>,
    rgb_color_sent_page: Option<String>,
}

#[derive(Debug, Clone, Default)]
struct ChannelNrpnAssembler {
    nrpn_msb: Option<u8>,
    nrpn_lsb: Option<u8>,
    data_msb: Option<u8>,
}

#[derive(Debug, Clone)]
struct ActiveControllerLease {
    client_id: String,
    part: u8,
    param_index: u16,
    param_id: String,
    last_value: i32,
    expires_at_ms: u64,
}

#[derive(Debug, Clone)]
struct ManagedController {
    config: ControllerDeviceConfig,
    /// Optional per-control MIDI Note numbers (`0..=127`) for `button`/`pad` `controls[]` (`#45 P1-11`).
    /// Stored sidecar-style so existing `ControllerControlSpec` struct literals compile unchanged.
    control_notes: BTreeMap<String, u8>,
    /// Optional per-control active-turn LED suppression window (`ms`), falling back to
    /// `config.feedback_suppress_ms`.
    control_suppress_ms: BTreeMap<String, u64>,
    active_page_idx: usize,
    active_part: u8,
    online: bool,
    nrpn_by_ch: [ChannelNrpnAssembler; 16],
}

/// Stateful headless router arbitrating physical MIDI controllers against [`ShadowState`].
#[derive(Debug, Default)]
pub struct ControllerRouter {
    devices: BTreeMap<String, ManagedController>,
    /// Keyed strictly by `(controller_id, control_id)`.
    control_states: BTreeMap<(String, String), PhysicalControlState>,
    /// Active `250 ms` rolling gesture leases keyed by `(controller_id, part, param_index)`.
    leases: BTreeMap<(String, u8, u16), ActiveControllerLease>,
}

impl ControllerRouter {
    pub fn new() -> Self {
        Self::default()
    }

    /// Canonical `ShadowState` client ID for a hardware controller (`"ctrl:<controller_id>"`).
    pub fn client_id_for(controller_id: &str) -> String {
        format!("ctrl:{controller_id}")
    }

    /// Registers or replaces a controller + map configuration, preserving physical `last_raw_value`
    /// while invalidating LED caches so rings refresh immediately.
    pub fn register_controller(&mut self, config: ControllerDeviceConfig) {
        let cid = config.controller_id.clone();
        for ((c, _), st) in &mut self.control_states {
            if c == &cid {
                st.engaged = false;
                st.last_page_mapped = None;
                st.last_sent_ring_val = None;
                st.rgb_color_sent_page = None;
            }
        }
        self.devices.insert(
            cid,
            ManagedController {
                config,
                control_notes: BTreeMap::new(),
                control_suppress_ms: BTreeMap::new(),
                active_page_idx: 0,
                active_part: 1,
                online: true,
                nrpn_by_ch: std::array::from_fn(|_| ChannelNrpnAssembler::default()),
            },
        );
    }

    /// Associates (or clears) a 7-bit MIDI `note` (`0x90` / `0x80`) with `control_id` on
    /// `controller_id` (`#45 P1-11`), enabling `Note`-based `button`/`pad` `controls[]`.
    pub fn set_control_note(
        &mut self,
        controller_id: &str,
        control_id: &str,
        note: Option<u8>,
    ) {
        if let Some(dev) = self.devices.get_mut(controller_id) {
            match note {
                Some(n) => {
                    dev.control_notes.insert(control_id.to_string(), n & 0x7F);
                }
                None => {
                    dev.control_notes.remove(control_id);
                }
            }
        }
    }

    /// Returns the MIDI `note` configured for `(controller_id, control_id)`, if any.
    pub fn control_note(&self, controller_id: &str, control_id: &str) -> Option<u8> {
        self.devices
            .get(controller_id)
            .and_then(|d| d.control_notes.get(control_id).copied())
    }

    /// Overrides the active-turn LED feedback suppression window (`ms`) for a specific control.
    pub fn set_control_feedback_suppress_ms(
        &mut self,
        controller_id: &str,
        control_id: &str,
        suppress_ms: u64,
    ) {
        if let Some(dev) = self.devices.get_mut(controller_id) {
            dev.control_suppress_ms
                .insert(control_id.to_string(), suppress_ms);
        }
    }

    /// Registers a controller directly from `patchscreen-core` [`patchscreen_core::controller::ControllerSpec`]
    /// and optional [`patchscreen_core::controller::ControllerMapSpec`], preserving every `c.note`,
    /// per-control `fb.suppress_ms`, `rgb_channel`, `bank_buttons`, and `pages` (`#45 P1-11`).
    pub fn register_controller_from_specs(
        &mut self,
        ctrl: &patchscreen_core::controller::ControllerSpec,
        map_opt: Option<&patchscreen_core::controller::ControllerMapSpec>,
    ) {
        use patchscreen_core::controller::{
            AccelCurve as CoreAccel, BankButtonAction as CoreBankAction,
            ControlEncoding as CoreEnc, FeedbackKind as CoreFbKind, PartTarget as CorePt,
            TakeoverMode as CoreTakeover,
        };

        let mut notes = BTreeMap::new();
        let mut per_ctrl_suppress = BTreeMap::new();
        let controls: Vec<ControllerControlSpec> = ctrl
            .controls
            .iter()
            .map(|c| {
                if let Some(n) = c.note {
                    notes.insert(c.id.clone(), n & 0x7F);
                }
                let enc = match c.encoding {
                    CoreEnc::Absolute7Bit => ControllerEncoding::Absolute7Bit,
                    CoreEnc::Absolute14Bit => ControllerEncoding::Absolute14Bit,
                    CoreEnc::Nrpn => ControllerEncoding::Nrpn,
                    CoreEnc::RelTwosComplement => ControllerEncoding::RelTwosComplement,
                    CoreEnc::RelBinaryOffset => ControllerEncoding::RelBinaryOffset,
                    CoreEnc::RelSignMagnitude => ControllerEncoding::RelSignMagnitude,
                };
                let feedback = c.feedback.as_ref().and_then(|fb| {
                    per_ctrl_suppress.insert(c.id.clone(), fb.suppress_ms as u64);
                    match fb.kind {
                        CoreFbKind::None => None,
                        CoreFbKind::Cc
                        | CoreFbKind::LedRing
                        | CoreFbKind::Motorized
                        | CoreFbKind::RgbCc => {
                            if c.encoding == CoreEnc::Nrpn
                                && let Some(nrpn) = c.nrpn
                            {
                                Some(FeedbackRule::Nrpn {
                                    channel: fb.channel.unwrap_or(c.channel),
                                    nrpn,
                                    is_14bit: true,
                                })
                            } else if let Some(cc_num) = fb.cc.or(c.cc) {
                                Some(FeedbackRule::Cc {
                                    channel: fb.channel.unwrap_or(c.channel),
                                    cc: cc_num,
                                    rgb_color_cc: fb.rgb_channel.map(|rch| (rch, cc_num, 65)),
                                })
                            } else {
                                c.note.map(|n| FeedbackRule::Note {
                                    channel: fb.channel.unwrap_or(c.channel),
                                    note: n,
                                })
                            }
                        }
                    }
                });
                ControllerControlSpec {
                    id: c.id.clone(),
                    channel: c.channel,
                    cc: c.cc,
                    cc_lsb: c.cc_lsb,
                    nrpn: c.nrpn,
                    encoding: enc,
                    feedback,
                }
            })
            .collect();

        let bank_buttons: Vec<ControllerBankButton> = ctrl
            .bank_buttons
            .iter()
            .filter_map(|b| {
                let action = match b.action {
                    CoreBankAction::PagePrev => BankAction::PagePrev,
                    CoreBankAction::PageNext => BankAction::PageNext,
                    CoreBankAction::PageSelect => BankAction::SelectPage(b.target_page.clone()?),
                    CoreBankAction::PartPrev => BankAction::PartPrev,
                    CoreBankAction::PartNext => BankAction::PartNext,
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

        let map_pt = |pt: CorePt| match pt {
            CorePt::Active => PartTarget::Active,
            CorePt::Global => PartTarget::Global,
            CorePt::Fixed(p) => PartTarget::Fixed(p),
        };
        let map_to = |m: CoreTakeover| match m {
            CoreTakeover::Pickup => TakeoverMode::Pickup,
            CoreTakeover::Scaled => TakeoverMode::Scaled,
            CoreTakeover::Jump => TakeoverMode::Jump,
        };
        let map_ac = |a: CoreAccel| match a {
            CoreAccel::Off => AccelCurve::Off,
            CoreAccel::Linear => AccelCurve::Linear,
            CoreAccel::Expo => AccelCurve::Expo,
        };

        let (default_takeover, pages) = match map_opt {
            Some(m) => {
                let def_pt = map_pt(m.default_part_target);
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
                                    part_target: b.part_target.map(map_pt).unwrap_or(def_pt),
                                    takeover: b.takeover.map(map_to),
                                    accel_curve: b
                                        .accel_curve
                                        .map(map_ac)
                                        .unwrap_or(AccelCurve::Expo),
                                    center_snap: b.center_snap.unwrap_or(false),
                                    ticks_per_step: b
                                        .ticks_per_step
                                        .unwrap_or(DEFAULT_ENUM_TICKS_PER_STEP),
                                },
                            );
                        }
                        ControllerPageSpec {
                            id: page.id.clone(),
                            label: page.label.clone(),
                            bindings,
                        }
                    })
                    .collect();
                (map_to(m.default_takeover), mapped_pages)
            }
            None => (TakeoverMode::Pickup, Vec::new()),
        };

        let cid = ctrl.id.clone();
        self.register_controller(ControllerDeviceConfig {
            controller_id: cid.clone(),
            name: ctrl.name.clone(),
            default_takeover,
            gesture_lease_ms: DEFAULT_CTRL_GESTURE_LEASE_MS,
            feedback_suppress_ms: DEFAULT_FEEDBACK_SUPPRESS_MS,
            controls,
            bank_buttons,
            pages,
        });
        if let Some(dev) = self.devices.get_mut(&cid) {
            dev.control_notes = notes;
            dev.control_suppress_ms = per_ctrl_suppress;
        }
    }

    /// Marks a controller offline on hot-unplug and immediately releases all of its `ctrl:<id>` locks.
    pub fn set_controller_online(
        &mut self,
        controller_id: &str,
        online: bool,
        shadow: &mut ShadowState,
        now_ms: u64,
    ) -> Vec<ControllerGestureEvent> {
        let mut ended = Vec::new();
        if let Some(dev) = self.devices.get_mut(controller_id) {
            dev.online = online;
        }
        if !online {
            let client_id = Self::client_id_for(controller_id);
            shadow.release_client(&client_id);
            let keys: Vec<(String, u8, u16)> = self
                .leases
                .keys()
                .filter(|(c, _, _)| c == controller_id)
                .cloned()
                .collect();
            for k in keys {
                if let Some(lease) = self.leases.remove(&k) {
                    ended.push(ControllerGestureEvent::End {
                        client_id: lease.client_id,
                        part: lease.part,
                        param_index: lease.param_index,
                        param_id: lease.param_id,
                        final_value: lease.last_value,
                        ts_ms: now_ms,
                    });
                }
            }
        } else {
            self.invalidate_led_cache(controller_id);
        }
        ended
    }

    pub fn is_controller_online(&self, controller_id: &str) -> bool {
        self.devices
            .get(controller_id)
            .is_some_and(|d| d.online)
    }

    pub fn active_page_id(&self, controller_id: &str) -> Option<&str> {
        let dev = self.devices.get(controller_id)?;
        dev.config
            .pages
            .get(dev.active_page_idx)
            .map(|p| p.id.as_str())
    }

    pub fn active_part(&self, controller_id: &str) -> u8 {
        self.devices
            .get(controller_id)
            .map(|d| d.active_part)
            .unwrap_or(1)
    }

    /// Switches the active bank page (`A..D`), resetting pickup engagement and LED ring diff cache
    /// while preserving every physical pot's `last_raw_value`.
    pub fn select_page(&mut self, controller_id: &str, page_id: &str) -> bool {
        let Some(dev) = self.devices.get_mut(controller_id) else {
            return false;
        };
        let Some(idx) = dev.config.pages.iter().position(|p| p.id == page_id) else {
            return false;
        };
        dev.active_page_idx = idx;
        for ((cid, _), st) in &mut self.control_states {
            if cid == controller_id {
                st.engaged = false;
                st.last_page_mapped = None;
                st.rel_accum = 0.0;
                st.last_sent_ring_val = None;
                st.rgb_color_sent_page = None;
            }
        }
        true
    }

    /// Updates the active multitimbral part (`1..=max_parts`) for `PartTarget::Active` controls,
    /// resetting their pickup engagement while leaving `PartTarget::Fixed` faders engaged!
    pub fn set_active_part(&mut self, controller_id: &str, part: u8, max_parts: u8) {
        let clamped = part.clamp(1, max_parts.max(1));
        let Some(dev) = self.devices.get_mut(controller_id) else {
            return;
        };
        if dev.active_part == clamped {
            return;
        }
        dev.active_part = clamped;
        let active_bindings = dev
            .config
            .pages
            .get(dev.active_page_idx)
            .map(|p| p.bindings.clone())
            .unwrap_or_default();
        for ((cid, ctrl_id), st) in &mut self.control_states {
            if cid == controller_id {
                let is_active_target = active_bindings
                    .get(ctrl_id)
                    .is_none_or(|b| b.part_target == PartTarget::Active);
                if is_active_target {
                    st.engaged = false;
                    st.last_page_mapped = None;
                    st.rel_accum = 0.0;
                    st.last_sent_ring_val = None;
                }
            }
        }
    }

    /// Clears cached LED feedback values for `controller_id` (e.g. on patch load or reconnect).
    pub fn invalidate_led_cache(&mut self, controller_id: &str) {
        for ((cid, _), st) in &mut self.control_states {
            if cid == controller_id {
                st.last_sent_ring_val = None;
                st.rgb_color_sent_page = None;
            }
        }
    }

    /// Decodes a 7-bit relative encoder data byte into signed ticks (`±1..±63`).
    pub fn decode_relative_delta(encoding: ControllerEncoding, raw_7bit: u8) -> i32 {
        let raw = raw_7bit & 0x7F;
        match encoding {
            ControllerEncoding::RelTwosComplement => {
                if raw == 0 || raw == 64 {
                    0
                } else if raw < 64 {
                    raw as i32
                } else {
                    (raw as i32) - 128
                }
            }
            ControllerEncoding::RelBinaryOffset => (raw as i32) - 64,
            ControllerEncoding::RelSignMagnitude => {
                let mag = (raw & 0x3F) as i32;
                if (raw & 0x40) != 0 { -mag } else { mag }
            }
            _ => 0,
        }
    }

    /// Computes velocity acceleration multiplier (`1.0x ..= 8.0x`) from inter-tick `dt_ms`.
    pub fn compute_accel_multiplier(curve: AccelCurve, dt_ms: Option<u64>) -> f64 {
        let Some(dt) = dt_ms else {
            return 1.0;
        };
        if dt >= 160 {
            return 1.0;
        }
        match curve {
            AccelCurve::Off => 1.0,
            AccelCurve::Linear => {
                if dt >= 80 {
                    1.0
                } else {
                    (1.0 + (80.0 - dt as f64) * (7.0 / 76.0)).clamp(1.0, 8.0)
                }
            }
            AccelCurve::Expo => {
                let clamped_dt = dt.max(4) as f64;
                (1.0 + (24.0 / clamped_dt).powf(1.25)).clamp(1.0, 8.0)
            }
        }
    }

    /// Maps an absolute raw MIDI value (`0..=max_raw`, where `max_raw` is `127` or `16383`)
    /// onto `[min_val, max_val]`, applying piecewise bipolar `64 -> 0` (`8192 -> 0`) center snap
    /// when `center_snap` is enabled and `min_val < 0 < max_val`.
    pub fn map_absolute_to_param(
        raw: i32,
        max_raw: i32,
        min_val: i32,
        max_val: i32,
        center_snap: bool,
    ) -> i32 {
        if min_val >= max_val || max_raw <= 0 {
            return min_val;
        }
        let r = raw.clamp(0, max_raw);
        if center_snap && min_val < 0 && max_val > 0 {
            let (center, deadband) = if max_raw <= 127 {
                (64, 1) // [63..=65] -> exact 0 (64 -> 0)
            } else {
                (8_192, 128) // [8064..=8320] -> exact 0 (8192 -> 0)
            };
            let lo_end = center - deadband - 1;
            let hi_start = center + deadband + 1;
            if (center - deadband..=center + deadband).contains(&r) {
                return 0;
            }
            if r <= lo_end {
                if lo_end <= 0 {
                    return min_val;
                }
                // Map [0..=lo_end] -> [min_val..=-1]
                let span = -1i64 - min_val as i64;
                let v = min_val as i64 + (r as i64 * span + (lo_end as i64 / 2)) / (lo_end as i64);
                return v.clamp(min_val as i64, -1) as i32;
            }
            let hi_span_raw = (max_raw as i64 - hi_start as i64).max(1);
            let hi_pos = r as i64 - hi_start as i64;
            let span = max_val as i64 - 1;
            let v = 1 + (hi_pos * span + (hi_span_raw / 2)) / hi_span_raw;
            return v.clamp(1, max_val as i64) as i32;
        }

        let span = max_val as i64 - min_val as i64;
        let v = min_val as i64 + (r as i64 * span + (max_raw as i64 / 2)) / (max_raw as i64);
        v.clamp(min_val as i64, max_val as i64) as i32
    }

    /// Quantizes an authoritative parameter value `[min_val, max_val]` back into `0..=max_out`
    /// (`127` for 7-bit CC LED rings, `16383` for 14-bit NRPN feedback).
    pub fn quantize_param_to_midi(val: i32, min_val: i32, max_val: i32, max_out: u16) -> u16 {
        Self::quantize_param_to_midi_with_snap(val, min_val, max_val, max_out, false)
    }

    /// Quantizes an authoritative parameter value `[min_val, max_val]` into `0..=max_out`,
    /// mirroring piecewise bipolar `center_snap` (`0 -> 64` for 7-bit, `0 -> 8192` for 14-bit)
    /// even across asymmetric bipolar ranges (`#45 P2-18`).
    pub fn quantize_param_to_midi_with_snap(
        val: i32,
        min_val: i32,
        max_val: i32,
        max_out: u16,
        center_snap: bool,
    ) -> u16 {
        if max_val <= min_val || max_out == 0 {
            return 0;
        }
        let clamped = val.clamp(min_val, max_val);
        if center_snap && min_val < 0 && max_val > 0 {
            let center: i64 = if max_out <= 127 {
                64
            } else {
                ((max_out as i64) + 1) / 2
            };
            if clamped == 0 {
                return (center.min(max_out as i64)) as u16;
            }
            if clamped < 0 {
                let max_lo = (center - 1).max(0);
                if min_val >= -1 {
                    return 0;
                }
                let neg_span = -1i64 - min_val as i64;
                let pos = clamped as i64 - min_val as i64;
                let v = (pos * max_lo + (neg_span / 2)) / neg_span;
                return (v.clamp(0, max_lo)) as u16;
            }
            let min_hi = (center + 1).min(max_out as i64);
            if max_val <= 1 {
                return max_out;
            }
            let pos_span = max_val as i64 - 1;
            let hi_out_span = (max_out as i64 - min_hi).max(0);
            let v = min_hi + ((clamped as i64 - 1) * hi_out_span + (pos_span / 2)) / pos_span;
            return (v.clamp(min_hi, max_out as i64)) as u16;
        }
        let num = (clamped as i64 - min_val as i64) * (max_out as i64);
        let den = max_val as i64 - min_val as i64;
        (((num + den / 2) / den).clamp(0, max_out as i64)) as u16
    }

    /// Periodic background maintenance tick across all online controllers: flushes pending
    /// `Absolute14Bit` MSB-only changes past `10 ms`, expires idle `250 ms` `ctrl:<id>` gesture
    /// leases, and drains newly unsuppressed/dirty LED-ring feedback packets (`#45 P1-11`).
    pub fn tick_all(
        &mut self,
        profile: &Profile,
        shadow: &mut ShadowState,
        device_id: u8,
        now_ms: u64,
    ) -> (Vec<(String, ControllerRouteOutcome)>, Vec<LedFeedbackPacket>) {
        let controller_ids: Vec<String> = self
            .devices
            .iter()
            .filter_map(|(cid, d)| d.online.then_some(cid.clone()))
            .collect();
        let mut outcomes = Vec::new();
        let mut led_packets = Vec::new();
        if controller_ids.is_empty() {
            let _ = self.expire_leases(shadow, now_ms);
            return (outcomes, led_packets);
        }
        for cid in controller_ids {
            let out = self.flush_pending_14bit(&cid, profile, shadow, device_id, now_ms);
            if !out.q2_edits.is_empty() || !out.gestures.is_empty() || !out.ghost_updates.is_empty()
            {
                outcomes.push((cid.clone(), out));
            }
            led_packets.extend(self.poll_led_feedback(&cid, profile, shadow, now_ms));
        }
        (outcomes, led_packets)
    }

    /// Expires any `ctrl:<id>` rolling `250 ms` gesture leases idle past their deadline,
    /// releasing locks in [`ShadowState`] and emitting [`ControllerGestureEvent::End`].
    pub fn expire_leases(
        &mut self,
        shadow: &mut ShadowState,
        now_ms: u64,
    ) -> Vec<ControllerGestureEvent> {
        shadow.expire_stale_gestures(now_ms);
        let expired_keys: Vec<(String, u8, u16)> = self
            .leases
            .iter()
            .filter_map(|(k, l)| (now_ms >= l.expires_at_ms).then_some(k.clone()))
            .collect();

        let mut events = Vec::with_capacity(expired_keys.len());
        for k in expired_keys {
            if let Some(lease) = self.leases.remove(&k) {
                let _ = shadow.end_gesture(
                    &lease.client_id,
                    lease.part,
                    lease.param_index,
                    lease.last_value,
                    now_ms,
                );
                events.push(ControllerGestureEvent::End {
                    client_id: lease.client_id,
                    part: lease.part,
                    param_index: lease.param_index,
                    param_id: lease.param_id,
                    final_value: lease.last_value,
                    ts_ms: now_ms,
                });
            }
        }
        events
    }

    /// Flushes any `Absolute14Bit` MSB-only changes whose LSB did not arrive within `10 ms`.
    #[allow(clippy::too_many_arguments)]
    pub fn flush_pending_14bit(
        &mut self,
        controller_id: &str,
        profile: &Profile,
        shadow: &mut ShadowState,
        device_id: u8,
        now_ms: u64,
    ) -> ControllerRouteOutcome {
        let mut outcome = ControllerRouteOutcome {
            gestures: self.expire_leases(shadow, now_ms),
            ..Default::default()
        };
        let ready_controls: Vec<(String, i32)> = self
            .control_states
            .iter_mut()
            .filter_map(|((cid, ctrl_id), st)| {
                if cid == controller_id
                    && st.pending_14bit_emit
                    && let Some((msb, ts)) = st.msb_14bit
                    && now_ms.saturating_sub(ts) >= DEFAULT_14BIT_COALESCE_MS
                {
                    st.pending_14bit_emit = false;
                    Some((ctrl_id.clone(), (msb as i32) << 7))
                } else {
                    None
                }
            })
            .collect();

        for (ctrl_id, raw14) in ready_controls {
            self.apply_resolved_control_event(
                controller_id,
                &ctrl_id,
                ControllerEncoding::Absolute14Bit,
                raw14,
                16_383,
                profile,
                shadow,
                device_id,
                now_ms,
                &mut outcome,
            );
        }
        outcome
    }

    /// Routes one complete MIDI message (`CC` or `Note On`) arriving from `controller_id`.
    pub fn route_midi_message(
        &mut self,
        controller_id: &str,
        msg: &[u8],
        profile: &Profile,
        shadow: &mut ShadowState,
        device_id: u8,
        now_ms: u64,
    ) -> ControllerRouteOutcome {
        let mut outcome = ControllerRouteOutcome {
            gestures: self.expire_leases(shadow, now_ms),
            ..Default::default()
        };
        if msg.len() < 3 {
            return outcome;
        }
        let status = msg[0] & 0xF0;
        let wire_ch = msg[0] & 0x0F;
        let ch_1based = wire_ch + 1;
        let d1 = msg[1] & 0x7F;
        let d2 = msg[2] & 0x7F;

        let Some(dev_online) = self.devices.get(controller_id).map(|d| d.online) else {
            return outcome;
        };
        if !dev_online {
            return outcome;
        }

        // 1. Check bank/page/part navigation buttons first (`CC` with d2 >= 64 or `Note On` with vel > 0).
        if (status == 0xB0 && d2 >= 64) || (status == 0x90 && d2 > 0) {
            let bank_action = self.devices.get(controller_id).and_then(|dev| {
                dev.config
                    .bank_buttons
                    .iter()
                    .find(|b| {
                        b.channel == ch_1based
                            && ((status == 0xB0 && b.cc == Some(d1))
                                || (status == 0x90 && b.note == Some(d1)))
                    })
                    .map(|b| b.action.clone())
            });
            if let Some(action) = bank_action {
                self.apply_bank_action(
                    controller_id,
                    action,
                    profile.capabilities.multitimbral_parts.max(1),
                    &mut outcome,
                );
                return outcome;
            }
        }

        // 1b. Check `Note On` (`0x90`) / `Note Off` (`0x80` or `0x90` vel=0) button/pad controls (`#45 P1-11`).
        if status == 0x90 || status == 0x80 {
            let is_note_on = status == 0x90 && d2 > 0;
            let matched_note_ctrl = self.devices.get(controller_id).and_then(|dev| {
                dev.config
                    .controls
                    .iter()
                    .find(|c| {
                        c.channel == ch_1based && dev.control_notes.get(&c.id) == Some(&d1)
                    })
                    .cloned()
            });
            let raw_activity = if is_note_on { d2 as i32 } else { 0 };
            let Some(ctrl) = matched_note_ctrl else {
                outcome.activity = Some(ControllerActivityEvent {
                    controller_id: controller_id.to_string(),
                    control_id: None,
                    channel: ch_1based,
                    cc: None,
                    nrpn: None,
                    raw_value: raw_activity,
                    encoding_hint: ControllerEncoding::Absolute7Bit,
                    ts_ms: now_ms,
                });
                return outcome;
            };
            outcome.activity = Some(ControllerActivityEvent {
                controller_id: controller_id.to_string(),
                control_id: Some(ctrl.id.clone()),
                channel: ch_1based,
                cc: None,
                nrpn: None,
                raw_value: raw_activity,
                encoding_hint: ControllerEncoding::Absolute7Bit,
                ts_ms: now_ms,
            });
            let is_binary_param = self
                .bound_param_for(controller_id, &ctrl.id, profile)
                .is_none_or(|p| {
                    p.value_type == ValueType::Bool || (p.range[1] as i64 - p.range[0] as i64) <= 1
                });
            let note_raw = if is_note_on {
                if is_binary_param { 127 } else { d2 as i32 }
            } else {
                0
            };
            self.apply_resolved_control_event_with_force_jump(
                controller_id,
                &ctrl.id,
                ControllerEncoding::Absolute7Bit,
                note_raw,
                127,
                true,
                profile,
                shadow,
                device_id,
                now_ms,
                &mut outcome,
            );
            return outcome;
        }

        if status != 0xB0 {
            return outcome;
        }

        // 2. Check NRPN assembly (`CC 99`, `CC 98`, `CC 6`, `CC 38`, `CC 101/100` reset) if any NRPN controls exist.
        let has_nrpn_controls = self
            .devices
            .get(controller_id)
            .is_some_and(|d| {
                d.config
                    .controls
                    .iter()
                    .any(|c| c.channel == ch_1based && c.encoding == ControllerEncoding::Nrpn)
            });
        if has_nrpn_controls && matches!(d1, 99 | 98 | 6 | 38 | 101 | 100) {
            let nrpn_hit = {
                let Some(dev) = self.devices.get_mut(controller_id) else {
                    return outcome;
                };
                let asm = &mut dev.nrpn_by_ch[wire_ch as usize];
                match d1 {
                    99 => {
                        asm.nrpn_msb = Some(d2);
                        None
                    }
                    98 => {
                        asm.nrpn_lsb = Some(d2);
                        None
                    }
                    101 | 100 if d2 == 0x7F => {
                        *asm = ChannelNrpnAssembler::default();
                        None
                    }
                    6 => {
                        asm.data_msb = Some(d2);
                        if let (Some(hi), Some(lo)) = (asm.nrpn_msb, asm.nrpn_lsb) {
                            let addr = ((hi as u16) << 7) | (lo as u16);
                            let ctrl = dev
                                .config
                                .controls
                                .iter()
                                .find(|c| {
                                    c.channel == ch_1based
                                        && c.encoding == ControllerEncoding::Nrpn
                                        && c.nrpn == Some(addr)
                                })
                                .map(|c| c.id.clone());
                            Some((addr, ctrl, d2 as i32, false))
                        } else {
                            None
                        }
                    }
                    38 => {
                        if let (Some(hi), Some(lo), Some(d_hi)) =
                            (asm.nrpn_msb, asm.nrpn_lsb, asm.data_msb)
                        {
                            let addr = ((hi as u16) << 7) | (lo as u16);
                            let ctrl = dev
                                .config
                                .controls
                                .iter()
                                .find(|c| {
                                    c.channel == ch_1based
                                        && c.encoding == ControllerEncoding::Nrpn
                                        && c.nrpn == Some(addr)
                                })
                                .map(|c| c.id.clone());
                            let raw14 = ((d_hi as i32) << 7) | (d2 as i32);
                            Some((addr, ctrl, raw14, true))
                        } else {
                            None
                        }
                    }
                    _ => None,
                }
            };

            if let Some((addr, ctrl_opt, val, is_14bit)) = nrpn_hit {
                outcome.activity = Some(ControllerActivityEvent {
                    controller_id: controller_id.to_string(),
                    control_id: ctrl_opt.clone(),
                    channel: ch_1based,
                    cc: None,
                    nrpn: Some(addr),
                    raw_value: val,
                    encoding_hint: ControllerEncoding::Nrpn,
                    ts_ms: now_ms,
                });
                if let Some(ctrl_id) = ctrl_opt {
                    // Determine whether bound parameter uses 14-bit range (> 127): if 14-bit and this
                    // is only CC 6 MSB, wait for CC 38 LSB; if 7-bit range, apply immediately on CC 6!
                    let param_needs_14bit = self.bound_param_for(controller_id, &ctrl_id, profile)
                        .is_some_and(|p| p.range[1] > 127 || p.range[0] < -64 || (p.range[1] as i64 - p.range[0] as i64) > 127);
                    if is_14bit {
                        self.apply_resolved_control_event(
                            controller_id,
                            &ctrl_id,
                            ControllerEncoding::Nrpn,
                            val,
                            16_383,
                            profile,
                            shadow,
                            device_id,
                            now_ms,
                            &mut outcome,
                        );
                    } else if !param_needs_14bit {
                        self.apply_resolved_control_event(
                            controller_id,
                            &ctrl_id,
                            ControllerEncoding::Nrpn,
                            val,
                            127,
                            profile,
                            shadow,
                            device_id,
                            now_ms,
                            &mut outcome,
                        );
                    }
                }
            }
            return outcome;
        }

        // 3. Look up matching CC control (7-bit, relative, or 14-bit MSB / LSB).
        let matched_ctrl = self.devices.get(controller_id).and_then(|dev| {
            dev.config
                .controls
                .iter()
                .find(|c| {
                    c.channel == ch_1based
                        && (c.cc == Some(d1)
                            || (c.encoding == ControllerEncoding::Absolute14Bit
                                && c.cc_lsb == Some(d1)))
                })
                .cloned()
        });

        let Some(ctrl) = matched_ctrl else {
            // Unmapped physical CC: still emit `controller_activity` for 1-second MIDI Learn!
            outcome.activity = Some(ControllerActivityEvent {
                controller_id: controller_id.to_string(),
                control_id: None,
                channel: ch_1based,
                cc: Some(d1),
                nrpn: None,
                raw_value: d2 as i32,
                encoding_hint: ControllerEncoding::Absolute7Bit,
                ts_ms: now_ms,
            });
            return outcome;
        };

        if ctrl.encoding == ControllerEncoding::Absolute14Bit {
            let key = (controller_id.to_string(), ctrl.id.clone());
            let st = self.control_states.entry(key).or_default();
            if ctrl.cc == Some(d1) {
                // MSB arrived: cache and wait up to 10 ms for LSB so no stair-step jump occurs.
                st.msb_14bit = Some((d2, now_ms));
                st.pending_14bit_emit = ctrl.cc_lsb.is_some();
                outcome.activity = Some(ControllerActivityEvent {
                    controller_id: controller_id.to_string(),
                    control_id: Some(ctrl.id.clone()),
                    channel: ch_1based,
                    cc: Some(d1),
                    nrpn: None,
                    raw_value: (d2 as i32) << 7,
                    encoding_hint: ControllerEncoding::Absolute14Bit,
                    ts_ms: now_ms,
                });
                if ctrl.cc_lsb.is_none() {
                    self.apply_resolved_control_event(
                        controller_id,
                        &ctrl.id,
                        ControllerEncoding::Absolute14Bit,
                        (d2 as i32) << 7,
                        16_383,
                        profile,
                        shadow,
                        device_id,
                        now_ms,
                        &mut outcome,
                    );
                }
                return outcome;
            }
            if ctrl.cc_lsb == Some(d1) {
                let msb = st.msb_14bit.map(|(m, _)| m).unwrap_or(0);
                st.pending_14bit_emit = false;
                let raw14 = ((msb as i32) << 7) | (d2 as i32);
                outcome.activity = Some(ControllerActivityEvent {
                    controller_id: controller_id.to_string(),
                    control_id: Some(ctrl.id.clone()),
                    channel: ch_1based,
                    cc: ctrl.cc,
                    nrpn: None,
                    raw_value: raw14,
                    encoding_hint: ControllerEncoding::Absolute14Bit,
                    ts_ms: now_ms,
                });
                self.apply_resolved_control_event(
                    controller_id,
                    &ctrl.id,
                    ControllerEncoding::Absolute14Bit,
                    raw14,
                    16_383,
                    profile,
                    shadow,
                    device_id,
                    now_ms,
                    &mut outcome,
                );
                return outcome;
            }
        }

        // 7-bit absolute or relative encoder CC.
        outcome.activity = Some(ControllerActivityEvent {
            controller_id: controller_id.to_string(),
            control_id: Some(ctrl.id.clone()),
            channel: ch_1based,
            cc: Some(d1),
            nrpn: None,
            raw_value: d2 as i32,
            encoding_hint: ctrl.encoding,
            ts_ms: now_ms,
        });
        self.apply_resolved_control_event(
            controller_id,
            &ctrl.id,
            ctrl.encoding,
            d2 as i32,
            127,
            profile,
            shadow,
            device_id,
            now_ms,
            &mut outcome,
        );
        outcome
    }

    fn apply_bank_action(
        &mut self,
        controller_id: &str,
        action: BankAction,
        max_parts: u8,
        outcome: &mut ControllerRouteOutcome,
    ) {
        match action {
            BankAction::PagePrev => {
                if let Some(dev) = self.devices.get(controller_id)
                    && !dev.config.pages.is_empty()
                {
                    let len = dev.config.pages.len();
                    let prev_idx = (dev.active_page_idx + len - 1) % len;
                    let pid = dev.config.pages[prev_idx].id.clone();
                    self.select_page(controller_id, &pid);
                    outcome.page_changed = Some(pid);
                }
            }
            BankAction::PageNext => {
                if let Some(dev) = self.devices.get(controller_id)
                    && !dev.config.pages.is_empty()
                {
                    let len = dev.config.pages.len();
                    let next_idx = (dev.active_page_idx + 1) % len;
                    let pid = dev.config.pages[next_idx].id.clone();
                    self.select_page(controller_id, &pid);
                    outcome.page_changed = Some(pid);
                }
            }
            BankAction::SelectPage(pid) => {
                if self.select_page(controller_id, &pid) {
                    outcome.page_changed = Some(pid);
                }
            }
            BankAction::PartPrev => {
                let cur = self.active_part(controller_id);
                let next = if cur <= 1 { max_parts } else { cur - 1 };
                self.set_active_part(controller_id, next, max_parts);
                outcome.active_part_changed = Some(next);
            }
            BankAction::PartNext => {
                let cur = self.active_part(controller_id);
                let next = if cur >= max_parts { 1 } else { cur + 1 };
                self.set_active_part(controller_id, next, max_parts);
                outcome.active_part_changed = Some(next);
            }
        }
    }

    fn bound_param_for<'a>(
        &self,
        controller_id: &str,
        control_id: &str,
        profile: &'a Profile,
    ) -> Option<&'a ParameterDef> {
        let dev = self.devices.get(controller_id)?;
        let page = dev.config.pages.get(dev.active_page_idx)?;
        let binding = page.bindings.get(control_id)?;
        profile.param_by_id(&binding.param_id)
    }

    #[allow(clippy::too_many_arguments)]
    fn apply_resolved_control_event(
        &mut self,
        controller_id: &str,
        control_id: &str,
        encoding: ControllerEncoding,
        raw_val: i32,
        max_raw: i32,
        profile: &Profile,
        shadow: &mut ShadowState,
        device_id: u8,
        now_ms: u64,
        outcome: &mut ControllerRouteOutcome,
    ) {
        self.apply_resolved_control_event_with_force_jump(
            controller_id,
            control_id,
            encoding,
            raw_val,
            max_raw,
            false,
            profile,
            shadow,
            device_id,
            now_ms,
            outcome,
        );
    }

    #[allow(clippy::too_many_arguments)]
    fn apply_resolved_control_event_with_force_jump(
        &mut self,
        controller_id: &str,
        control_id: &str,
        encoding: ControllerEncoding,
        raw_val: i32,
        max_raw: i32,
        force_jump: bool,
        profile: &Profile,
        shadow: &mut ShadowState,
        device_id: u8,
        now_ms: u64,
        outcome: &mut ControllerRouteOutcome,
    ) {
        let Some((page_id, binding, default_takeover, lease_ms, active_part)) =
            self.devices.get(controller_id).and_then(|dev| {
                let page = dev.config.pages.get(dev.active_page_idx)?;
                let b = page.bindings.get(control_id)?.clone();
                Some((
                    page.id.clone(),
                    b,
                    dev.config.default_takeover,
                    dev.config.gesture_lease_ms.max(1),
                    dev.active_part,
                ))
            })
        else {
            return;
        };

        let Some(param) = profile.param_by_id(&binding.param_id) else {
            return;
        };

        let part = binding.part_target.resolve(active_part);
        let [min_val, max_val] = param.range;
        let current_target = shadow
            .values
            .get(&(part, param.index))
            .copied()
            .unwrap_or_else(|| param.default.as_i32().unwrap_or(min_val))
            .clamp(min_val, max_val);

        let state_key = (controller_id.to_string(), control_id.to_string());
        let st = self.control_states.entry(state_key).or_default();
        let prev_turn_ms = st.last_turn_ms;
        st.last_turn_ms = Some(now_ms);

        // Detect context or external target changes so absolute `Pickup`/`Scaled` pots re-engage cleanly.
        let lease_active_for_this = self
            .leases
            .contains_key(&(controller_id.to_string(), part, param.index));
        if st.latched_page_id.as_deref() != Some(page_id.as_str())
            || st.latched_part != Some(part)
            || st.latched_param_index != Some(param.index)
        {
            st.engaged = false;
            st.last_page_mapped = None;
            st.rel_accum = 0.0;
            st.latched_page_id = Some(page_id.clone());
            st.latched_part = Some(part);
            st.latched_param_index = Some(param.index);
        } else if !encoding.is_relative()
            && !lease_active_for_this
            && st.last_committed_value.is_some_and(|v| v != current_target)
        {
            st.engaged = false;
        }

        let desired_val: Option<i32> = if encoding.is_relative() {
            let delta = Self::decode_relative_delta(encoding, raw_val as u8);
            if delta == 0 {
                return;
            }
            st.engaged = true;
            let is_stepped = param.value_type == ValueType::Enum
                || param.value_type == ValueType::Bool
                || !param.enum_values.is_empty();

            if is_stepped {
                // Zero-backlash direction reversal + `ticks_per_step` (default 6) hysteresis.
                if (delta > 0 && st.rel_accum < 0.0) || (delta < 0 && st.rel_accum > 0.0) {
                    st.rel_accum = 0.0;
                }
                st.rel_accum += delta as f64;
                let thresh = binding.ticks_per_step.max(1) as f64;
                let mut next = current_target;
                while st.rel_accum.abs() >= thresh {
                    let step = if st.rel_accum > 0.0 { 1 } else { -1 };
                    st.rel_accum -= (step as f64) * thresh;
                    next = next.saturating_add(step).clamp(min_val, max_val);
                }
                if next != current_target {
                    Some(next)
                } else {
                    None
                }
            } else {
                let dt_ms = prev_turn_ms.map(|prev| now_ms.saturating_sub(prev));
                let mult = Self::compute_accel_multiplier(binding.accel_curve, dt_ms);
                if (delta > 0 && st.rel_accum < 0.0) || (delta < 0 && st.rel_accum > 0.0) {
                    st.rel_accum = 0.0;
                }
                st.rel_accum += (delta as f64) * mult;
                let whole = st.rel_accum.trunc() as i32;
                if whole != 0 {
                    st.rel_accum -= whole as f64;
                    Some(current_target.saturating_add(whole).clamp(min_val, max_val))
                } else {
                    None
                }
            }
        } else {
            // Absolute control (`Absolute7Bit`, `Absolute14Bit`, `Nrpn`):
            let prev_raw_mapped = st
                .last_page_mapped
                .or_else(|| {
                    st.last_raw_value.map(|r| {
                        Self::map_absolute_to_param(
                            r,
                            max_raw,
                            min_val,
                            max_val,
                            binding.center_snap,
                        )
                    })
                });
            st.last_raw_value = Some(raw_val);
            let mapped = Self::map_absolute_to_param(
                raw_val,
                max_raw,
                min_val,
                max_val,
                binding.center_snap,
            );
            st.last_page_mapped = Some(mapped);

            let takeover = if force_jump {
                TakeoverMode::Jump
            } else {
                binding.takeover.unwrap_or(default_takeover)
            };
            match takeover {
                TakeoverMode::Jump => {
                    st.engaged = true;
                    shadow.hw_ghost_values.remove(&(part, param.index));
                    Some(mapped)
                }
                TakeoverMode::Pickup => {
                    if st.engaged {
                        Some(mapped)
                    } else {
                        let crossed = match prev_raw_mapped {
                            Some(prev) => {
                                (prev <= current_target && mapped >= current_target)
                                    || (prev >= current_target && mapped <= current_target)
                            }
                            None => mapped == current_target,
                        };
                        if crossed {
                            st.engaged = true;
                            shadow.hw_ghost_values.remove(&(part, param.index));
                            Some(mapped)
                        } else {
                            shadow.hw_ghost_values.insert((part, param.index), mapped);
                            outcome.ghost_updates.push((part, param.index, mapped));
                            None
                        }
                    }
                }
                TakeoverMode::Scaled => {
                    if st.engaged {
                        shadow.hw_ghost_values.remove(&(part, param.index));
                        Some(mapped)
                    } else if let Some(prev) = prev_raw_mapped {
                        let crossed_or_rail = (prev <= current_target && mapped >= current_target)
                            || (prev >= current_target && mapped <= current_target)
                            || mapped == min_val
                            || mapped == max_val;
                        if crossed_or_rail {
                            st.engaged = true;
                            shadow.hw_ghost_values.remove(&(part, param.index));
                            Some(mapped)
                        } else if mapped > prev && prev < max_val {
                            // Clear initial touch ghost during active Scaled interpolation (`#45 P1-11`).
                            shadow.hw_ghost_values.remove(&(part, param.index));
                            let frac = (mapped as f64 - prev as f64) / (max_val as f64 - prev as f64);
                            let scaled = (current_target as f64
                                + frac * (max_val as f64 - current_target as f64))
                                .round() as i64;
                            Some(scaled.clamp(min_val as i64, max_val as i64) as i32)
                        } else if mapped < prev && prev > min_val {
                            shadow.hw_ghost_values.remove(&(part, param.index));
                            let frac = (prev as f64 - mapped as f64) / (prev as f64 - min_val as f64);
                            let scaled = (current_target as f64
                                - frac * (current_target as f64 - min_val as f64))
                                .round() as i64;
                            Some(scaled.clamp(min_val as i64, max_val as i64) as i32)
                        } else {
                            None
                        }
                    } else if mapped == current_target {
                        st.engaged = true;
                        shadow.hw_ghost_values.remove(&(part, param.index));
                        Some(mapped)
                    } else {
                        shadow.hw_ghost_values.insert((part, param.index), mapped);
                        outcome.ghost_updates.push((part, param.index, mapped));
                        None
                    }
                }
            }
        };

        let Some(next_val) = desired_val else {
            return;
        };

        let client_id = Self::client_id_for(controller_id);
        // Acquire or refresh rolling `250 ms` controller gesture lease in ShadowState!
        if shadow
            .begin_gesture_with_ttl(&client_id, part, param.index, now_ms, lease_ms)
            .is_err()
        {
            outcome.suppressed_by_lock = true;
            return;
        }

        let lease_key = (controller_id.to_string(), part, param.index);
        if !self.leases.contains_key(&lease_key) {
            outcome.gestures.push(ControllerGestureEvent::Begin {
                client_id: client_id.clone(),
                part,
                param_index: param.index,
                param_id: param.id.clone(),
                ts_ms: now_ms,
            });
        }
        self.leases.insert(
            lease_key,
            ActiveControllerLease {
                client_id: client_id.clone(),
                part,
                param_index: param.index,
                param_id: param.id.clone(),
                last_value: next_val,
                expires_at_ms: now_ms.saturating_add(lease_ms),
            },
        );

        match shadow.apply_client_write_with_ttl(
            &client_id,
            ClientKind::Screen,
            part,
            param.index,
            next_val,
            now_ms,
            Some(lease_ms),
        ) {
            Ok(write_out) => {
                if let Some(st) = self
                    .control_states
                    .get_mut(&(controller_id.to_string(), control_id.to_string()))
                {
                    st.last_committed_value = Some(write_out.value);
                }
                if write_out.changed {
                    outcome.q2_edits.push(Q2EditItem {
                        device_id,
                        part,
                        param_index: param.index,
                        value: write_out.value,
                        preset_context: None,
                    });
                }
            }
            Err(_) => {
                outcome.suppressed_by_lock = true;
            }
        }
    }

    /// Computes diff-cached outbound LED-ring / motorized-fader MIDI packets for `controller_id`,
    /// suppressing echo to any control turned within its `150 ms` `feedback_suppress_ms` window.
    pub fn poll_led_feedback(
        &mut self,
        controller_id: &str,
        profile: &Profile,
        shadow: &ShadowState,
        now_ms: u64,
    ) -> Vec<LedFeedbackPacket> {
        let Some(dev) = self.devices.get(controller_id) else {
            return Vec::new();
        };
        if !dev.online {
            return Vec::new();
        }
        let Some(page) = dev.config.pages.get(dev.active_page_idx) else {
            return Vec::new();
        };

        let default_suppress_ms = dev.config.feedback_suppress_ms;
        let per_ctrl_suppress = dev.control_suppress_ms.clone();
        let active_part = dev.active_part;
        let page_id = page.id.clone();
        let controls = dev.config.controls.clone();
        let bindings = page.bindings.clone();

        let mut packets = Vec::new();
        for ctrl in &controls {
            let Some(rule) = &ctrl.feedback else {
                continue;
            };
            let Some(binding) = bindings.get(&ctrl.id) else {
                continue;
            };
            let Some(param) = profile.param_by_id(&binding.param_id) else {
                continue;
            };

            let state_key = (controller_id.to_string(), ctrl.id.clone());
            let st = self.control_states.entry(state_key).or_default();

            // Trap 3: `150 ms` active-turn TX suppression lease per `(controller_id, control_id)`.
            let suppress_ms = per_ctrl_suppress
                .get(&ctrl.id)
                .copied()
                .unwrap_or(default_suppress_ms);
            if let Some(last_turn) = st.last_turn_ms
                && now_ms.saturating_sub(last_turn) < suppress_ms
            {
                continue;
            }

            let part = binding.part_target.resolve(active_part);
            let cur_val = shadow
                .values
                .get(&(part, param.index))
                .copied()
                .unwrap_or_else(|| param.default.as_i32().unwrap_or(param.range[0]));

            match rule {
                FeedbackRule::Cc {
                    channel,
                    cc,
                    rgb_color_cc,
                } => {
                    let ring_val = Self::quantize_param_to_midi_with_snap(
                        cur_val,
                        param.range[0],
                        param.range[1],
                        127,
                        binding.center_snap,
                    );
                    if let Some((rgb_ch, rgb_cc, rgb_val)) = *rgb_color_cc
                        && st.rgb_color_sent_page.as_deref() != Some(page_id.as_str())
                    {
                        st.rgb_color_sent_page = Some(page_id.clone());
                        let wch = rgb_ch.saturating_sub(1) & 0x0F;
                        packets.push(LedFeedbackPacket {
                            controller_id: controller_id.to_string(),
                            control_id: ctrl.id.clone(),
                            bytes: vec![0xB0 | wch, rgb_cc & 0x7F, rgb_val & 0x7F],
                            ring_value: rgb_val as u16,
                        });
                    }
                    if st.last_sent_ring_val == Some(ring_val) {
                        continue;
                    }
                    st.last_sent_ring_val = Some(ring_val);
                    let wch = channel.saturating_sub(1) & 0x0F;
                    packets.push(LedFeedbackPacket {
                        controller_id: controller_id.to_string(),
                        control_id: ctrl.id.clone(),
                        bytes: vec![0xB0 | wch, cc & 0x7F, (ring_val as u8) & 0x7F],
                        ring_value: ring_val,
                    });
                }
                FeedbackRule::Nrpn {
                    channel,
                    nrpn,
                    is_14bit,
                } => {
                    let max_out = if *is_14bit { 16_383 } else { 127 };
                    let ring_val = Self::quantize_param_to_midi_with_snap(
                        cur_val,
                        param.range[0],
                        param.range[1],
                        max_out,
                        binding.center_snap,
                    );
                    if st.last_sent_ring_val == Some(ring_val) {
                        continue;
                    }
                    st.last_sent_ring_val = Some(ring_val);
                    let status = 0xB0 | (channel.saturating_sub(1) & 0x0F);
                    let n_msb = ((nrpn >> 7) & 0x7F) as u8;
                    let n_lsb = (nrpn & 0x7F) as u8;
                    let bytes = if *is_14bit {
                        vec![
                            status,
                            99,
                            n_msb,
                            status,
                            98,
                            n_lsb,
                            status,
                            6,
                            ((ring_val >> 7) & 0x7F) as u8,
                            status,
                            38,
                            (ring_val & 0x7F) as u8,
                        ]
                    } else {
                        vec![status, 99, n_msb, status, 98, n_lsb, status, 6, (ring_val & 0x7F) as u8]
                    };
                    packets.push(LedFeedbackPacket {
                        controller_id: controller_id.to_string(),
                        control_id: ctrl.id.clone(),
                        bytes,
                        ring_value: ring_val,
                    });
                }
                FeedbackRule::Note { channel, note } => {
                    let ring_val = Self::quantize_param_to_midi_with_snap(
                        cur_val,
                        param.range[0],
                        param.range[1],
                        127,
                        binding.center_snap,
                    );
                    if st.last_sent_ring_val == Some(ring_val) {
                        continue;
                    }
                    st.last_sent_ring_val = Some(ring_val);
                    let wch = channel.saturating_sub(1) & 0x0F;
                    packets.push(LedFeedbackPacket {
                        controller_id: controller_id.to_string(),
                        control_id: ctrl.id.clone(),
                        bytes: vec![0x90 | wch, note & 0x7F, (ring_val as u8) & 0x7F],
                        ring_value: ring_val,
                    });
                }
            }
        }

        packets
    }
}
