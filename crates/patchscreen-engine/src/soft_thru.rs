//! `soft_thru` router (`Auto | On | Off`) and multi-vendor `F0 ... F7` SysEx strip filter
//! for the DAW-facing Virtual MIDI Out port (`docs/SPEC.md` §3.3).

use serde::{Deserialize, Serialize};

use crate::sysex_asm::{SYSEX_START, is_sysex_frame};

/// Configurable local Soft Thru policy for physical DIN In -> Q1 loopback.
#[derive(Debug, Clone, Copy, Default, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "snake_case")]
pub enum SoftThruMode {
    /// Echoes physical DIN In channel-voice messages to `Q1` ONLY when no active `daw_bridge`
    /// or recent DAW MIDI activity is present.
    #[default]
    Auto,
    /// Always echoes physical DIN In channel-voice messages to `Q1` (standalone jam mode).
    On,
    /// Never echoes locally (DAW exclusively owns MIDI thru/monitoring).
    Off,
}

/// Routing decision for a single message arriving from physical DIN In.
#[derive(Debug, Clone, PartialEq, Eq)]
pub struct DinRouteResult {
    /// Forward to DAW-facing Virtual MIDI Out (e.g., `"PatchScreen XL-7"`), if allowed.
    pub to_daw_virtual_out: Option<Vec<u8>>,
    /// Echo back into `Q1` for hardware playback when `Local Control = Off`.
    pub to_q1_soft_thru: Option<Vec<u8>>,
    /// `true` if a SysEx frame (`F0 ... F7`) was stripped from Virtual MIDI Out.
    /// (Field name retained for backward compatibility across all synth vendors.)
    pub stripped_emu_sysex: bool,
}

impl DinRouteResult {
    /// Vendor-neutral alias returning `true` when a SysEx frame was stripped from Virtual MIDI Out.
    pub fn stripped_sysex(&self) -> bool {
        self.stripped_emu_sysex
    }
}

/// Manages `soft_thru` state and strips all SysEx frames from DAW Virtual MIDI Out.
#[derive(Debug, Clone)]
pub struct SoftThruRouter {
    pub mode: SoftThruMode,
    daw_bridge_connected: bool,
    last_daw_midi_ms: Option<u64>,
    pub daw_activity_window_ms: u64,
    pub emu_sysex_stripped_count: u64,
    pub soft_thru_echoed_count: u64,
}

impl Default for SoftThruRouter {
    fn default() -> Self {
        Self::new(SoftThruMode::Auto)
    }
}

impl SoftThruRouter {
    pub fn new(mode: SoftThruMode) -> Self {
        Self {
            mode,
            daw_bridge_connected: false,
            last_daw_midi_ms: None,
            daw_activity_window_ms: 5_000,
            emu_sysex_stripped_count: 0,
            soft_thru_echoed_count: 0,
        }
    }

    pub fn set_mode(&mut self, mode: SoftThruMode) {
        self.mode = mode;
    }

    pub fn set_daw_bridge_connected(&mut self, connected: bool) {
        self.daw_bridge_connected = connected;
    }

    pub fn record_daw_midi_activity(&mut self, now_ms: u64) {
        self.last_daw_midi_ms = Some(now_ms);
    }

    pub fn is_daw_monitoring_active(&self, now_ms: u64) -> bool {
        if self.daw_bridge_connected {
            return true;
        }
        if let Some(last) = self.last_daw_midi_ms {
            return now_ms.saturating_sub(last) <= self.daw_activity_window_ms;
        }
        false
    }

    /// Returns whether physical DIN In channel-voice messages should currently echo to `Q1`.
    pub fn should_echo_local(&self, now_ms: u64) -> bool {
        match self.mode {
            SoftThruMode::On => true,
            SoftThruMode::Off => false,
            SoftThruMode::Auto => !self.is_daw_monitoring_active(now_ms),
        }
    }

    /// Vendor-neutral count of SysEx frames stripped from DAW Virtual MIDI Out.
    pub fn sysex_stripped_count(&self) -> u64 {
        self.emu_sysex_stripped_count
    }

    /// Filters and routes a complete MIDI message arriving from physical DIN In.
    ///
    /// - ALL SysEx frames (`F0 ... F7`, regardless of manufacturer ID: Roland `F0 41`,
    ///   Yamaha `F0 43`, Oberheim `F0 10`, Korg `F0 42`, Universal `F0 7E`/`7F`, E-MU `F0 18`, etc.)
    ///   are ALWAYS stripped from `to_daw_virtual_out` and NEVER echoed via `soft_thru`.
    /// - Channel-voice messages (`0x80..=0xEF`) are always forwarded to `to_daw_virtual_out`,
    ///   and echoed to `to_q1_soft_thru` when `should_echo_local(now_ms)` is `true`.
    /// - System Common / Realtime bytes are forwarded to `to_daw_virtual_out` only.
    pub fn route_din_message(&mut self, msg: &[u8], now_ms: u64) -> DinRouteResult {
        if msg.is_empty() {
            return DinRouteResult {
                to_daw_virtual_out: None,
                to_q1_soft_thru: None,
                stripped_emu_sysex: false,
            };
        }

        let status = msg[0];
        if is_sysex_frame(msg) || status == SYSEX_START {
            self.emu_sysex_stripped_count += 1;
            return DinRouteResult {
                to_daw_virtual_out: None,
                to_q1_soft_thru: None,
                stripped_emu_sysex: true,
            };
        }

        // Channel voice messages (Note Off/On, Poly AT, CC, PC, Channel AT, Pitch Bend)
        if (0x80..=0xEF).contains(&status) {
            let echo = if self.should_echo_local(now_ms) {
                self.soft_thru_echoed_count += 1;
                Some(msg.to_vec())
            } else {
                None
            };
            return DinRouteResult {
                to_daw_virtual_out: Some(msg.to_vec()),
                to_q1_soft_thru: echo,
                stripped_emu_sysex: false,
            };
        }

        // System Common / Realtime: never echo via soft_thru
        DinRouteResult {
            to_daw_virtual_out: Some(msg.to_vec()),
            to_q1_soft_thru: None,
            stripped_emu_sysex: false,
        }
    }
}
