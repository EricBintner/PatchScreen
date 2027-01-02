//! `midir` v0.11.2 hardware DIN & `"PatchScreen XL-7"` virtual CoreMIDI/ALSA port bridge.
//!
//! - Always calls `input.ignore(Ignore::None)` so SysEx & clock bytes are never dropped.
//! - Creates the bidirectional `"PatchScreen XL-7"` virtual port pair on Unix (`midir::ext`).
//! - Strips E-MU `F0 18 0F ... F7` SysEx before forwarding to the DAW-facing Virtual MIDI Out
//!   via `patchscreen_engine::SoftThruRouter`.
//! - Gracefully runs in mock-DIN mode if no physical MIDI interface is attached or `--no-midi`
//!   is passed.

use std::collections::BTreeMap;
use std::sync::{Arc, Mutex, mpsc as std_mpsc};
use std::time::{Duration, Instant};

use midir::{Ignore, MidiInput, MidiInputConnection, MidiOutput, MidiOutputConnection};
use serde::{Deserialize, Serialize};
use patchscreen_core::profile::{FrameToken, Profile};
use patchscreen_core::storage::{PackingCodec, PostWriteAction, StorageBank, StorageSpec, TransferKind};
use patchscreen_engine::{
    AssembledEvent, DinRouteResult, EngineError, HwTransport, SoftThruMode, SoftThruRouter,
    SysexAssembler, build_channel_unlock_footer, render_all_request_frames,
    validate_unicast_device_id,
};
use tokio::sync::mpsc;

pub const DEFAULT_VIRTUAL_PORT_NAME: &str = "PatchScreen XL-7";

fn lock_unpoisoned<T>(m: &Mutex<T>) -> std::sync::MutexGuard<'_, T> {
    m.lock().unwrap_or_else(|e| e.into_inner())
}

/// Stateful byte-by-byte MIDI 1.0 stream parser handling Running Status, System Common,
/// interleaved System Realtime (`0xF8..=0xFF`), and chunked SysEx via [`SysexAssembler`].
#[derive(Debug, Default)]
pub struct MidiStreamParser {
    sysex: SysexAssembler,
    running_status: Option<u8>,
    pending_status: Option<u8>,
    data_buf: Vec<u8>,
    expected_data: usize,
}

impl MidiStreamParser {
    pub fn new() -> Self {
        Self::default()
    }

    /// Feeds an arbitrary chunk of raw wire bytes and returns complete MIDI/SysEx messages
    /// in arrival order (with interleaved `0xF8..=0xFF` emitted immediately).
    pub fn feed(&mut self, raw_bytes: &[u8]) -> Vec<Vec<u8>> {
        let mut out = Vec::new();
        for &b in raw_bytes {
            match b {
                // System Realtime: emit immediately without disturbing Running Status,
                // partial channel-voice/common bytes, or in-flight SysEx.
                0xF8..=0xFF => {
                    out.push(vec![b]);
                }
                // SysEx Start: clears channel Running Status and delegates to SysexAssembler.
                0xF0 => {
                    self.running_status = None;
                    self.pending_status = None;
                    self.data_buf.clear();
                    self.expected_data = 0;
                    self.sysex.feed_with_realtime(&[b], |ev| {
                        if let AssembledEvent::Sysex(s) = ev {
                            out.push(s);
                        }
                    });
                }
                // SysEx End: closes active SysEx (or resets stray EOX) and clears Running Status.
                0xF7 => {
                    if self.sysex.is_active() {
                        self.sysex.feed_with_realtime(&[b], |ev| {
                            if let AssembledEvent::Sysex(s) = ev {
                                out.push(s);
                            }
                        });
                    }
                    self.running_status = None;
                    self.pending_status = None;
                    self.data_buf.clear();
                    self.expected_data = 0;
                }
                // System Common: aborts active SysEx and clears channel Running Status.
                0xF1..=0xF6 => {
                    if self.sysex.is_active() {
                        self.sysex.feed_with_realtime(&[b], |_| {});
                    }
                    self.running_status = None;
                    self.data_buf.clear();
                    match b {
                        0xF1 | 0xF3 => {
                            self.pending_status = Some(b);
                            self.expected_data = 1;
                        }
                        0xF2 => {
                            self.pending_status = Some(b);
                            self.expected_data = 2;
                        }
                        0xF6 => {
                            self.pending_status = None;
                            self.expected_data = 0;
                            out.push(vec![0xF6]);
                        }
                        _ => {
                            // 0xF4, 0xF5 undefined System Common.
                            self.pending_status = None;
                            self.expected_data = 0;
                        }
                    }
                }
                // Channel Voice status: aborts active SysEx and updates Running Status.
                0x80..=0xEF => {
                    if self.sysex.is_active() {
                        self.sysex.feed_with_realtime(&[b], |_| {});
                    }
                    self.running_status = Some(b);
                    self.pending_status = Some(b);
                    self.data_buf.clear();
                    self.expected_data = match b & 0xF0 {
                        0xC0 | 0xD0 => 1,
                        _ => 2,
                    };
                }
                // Data byte (0x00..=0x7F).
                _ => {
                    if self.sysex.is_active() {
                        self.sysex.feed_with_realtime(&[b], |_| {});
                    } else {
                        if self.pending_status.is_none()
                            && let Some(rs) = self.running_status
                        {
                            self.pending_status = Some(rs);
                            self.data_buf.clear();
                            self.expected_data = match rs & 0xF0 {
                                0xC0 | 0xD0 => 1,
                                _ => 2,
                            };
                        }
                        if let Some(status) = self.pending_status {
                            self.data_buf.push(b);
                            if self.data_buf.len() >= self.expected_data {
                                let mut msg = Vec::with_capacity(1 + self.data_buf.len());
                                msg.push(status);
                                msg.extend_from_slice(&self.data_buf);
                                out.push(msg);
                                self.data_buf.clear();
                                self.pending_status = None;
                            }
                        }
                    }
                }
            }
        }
        out
    }
}

/// Lists available hardware MIDI `(inputs, outputs)` excluding any port containing `exclude_virtual`.
pub fn list_hardware_ports(exclude_virtual: &str) -> (Vec<String>, Vec<String>) {
    let mut inputs = Vec::new();
    if let Ok(midi_in) = MidiInput::new("PatchScreen Port Scan In") {
        for p in midi_in.ports() {
            let name = midi_in.port_name(&p).unwrap_or_default();
            if exclude_virtual.is_empty() || !name.contains(exclude_virtual) {
                inputs.push(name);
            }
        }
    }
    let mut outputs = Vec::new();
    if let Ok(midi_out) = MidiOutput::new("PatchScreen Port Scan Out") {
        for p in midi_out.ports() {
            let name = midi_out.port_name(&p).unwrap_or_default();
            if exclude_virtual.is_empty() || !name.contains(exclude_virtual) {
                outputs.push(name);
            }
        }
    }
    (inputs, outputs)
}

fn select_port_index(names: &[String], exclude_virtual: &str, preferred: Option<&str>) -> Option<usize> {
    let eligible: Vec<(usize, &String)> = names
        .iter()
        .enumerate()
        .filter(|(_, name)| exclude_virtual.is_empty() || !name.contains(exclude_virtual))
        .collect();
    if let Some(want) = preferred {
        let want_lower = want.to_ascii_lowercase();
        return eligible
            .into_iter()
            .find(|(_, name)| name.to_ascii_lowercase().contains(&want_lower))
            .map(|(idx, _)| idx);
    }
    // Prefer real hardware interfaces over virtual loopback buses (IAC Driver / Midi Through).
    if let Some((idx, _)) = eligible.iter().find(|(_, name)| {
        let lower = name.to_ascii_lowercase();
        !lower.contains("iac driver") && !lower.contains("midi through")
    }) {
        return Some(*idx);
    }
    eligible.first().map(|(idx, _)| *idx)
}

fn open_hardware_connections(
    virtual_port_name: &str,
    preferred_in: Option<&str>,
    preferred_out: Option<&str>,
    auto_pick_when_none: bool,
    rx_tx: &mpsc::UnboundedSender<MidiRxEvent>,
) -> (
    Option<String>,
    Option<MidiInputConnection<()>>,
    Option<String>,
    Option<MidiOutputConnection>,
) {
    let mut hw_in_name = None;
    let mut hw_in_conn = None;
    let mut hw_out_name = None;
    let mut hw_out_conn = None;

    let in_selection: Option<Option<&str>> = match preferred_in {
        Some(raw) => {
            let trimmed = raw.trim();
            if trimmed.is_empty() {
                None
            } else {
                Some(Some(trimmed))
            }
        }
        None if auto_pick_when_none => Some(None),
        None => None,
    };

    let out_selection: Option<Option<&str>> = match preferred_out {
        Some(raw) => {
            let trimmed = raw.trim();
            if trimmed.is_empty() {
                None
            } else {
                Some(Some(trimmed))
            }
        }
        None if auto_pick_when_none => Some(None),
        None => None,
    };

    // 1. Optional physical DIN In (Ignore::None so SysEx is never dropped!)
    if let Some(want_in) = in_selection
        && let Ok(mut midi_in) = MidiInput::new("PatchScreen Hub DIN In")
    {
        midi_in.ignore(Ignore::None);
        let ports = midi_in.ports();
        let names: Vec<String> = ports
            .iter()
            .map(|p| midi_in.port_name(p).unwrap_or_default())
            .collect();
        let chosen_idx = match want_in {
            Some(pref) => select_normalized_port_index(&names, virtual_port_name, pref),
            None => select_port_index(&names, virtual_port_name, None),
        };
        if let Some(idx) = chosen_idx {
            let port = &ports[idx];
            let name = names[idx].clone();
            let tx = rx_tx.clone();
            if let Ok(conn) = midi_in.connect(
                port,
                "patchscreen-din-in",
                move |_, bytes, _| {
                    let _ = tx.send(MidiRxEvent::HardwareDin {
                        bytes: bytes.to_vec(),
                        ts_ms: now_epoch_ms(),
                    });
                },
                (),
            ) {
                hw_in_name = Some(name);
                hw_in_conn = Some(conn);
            }
        }
    }

    // 2. Optional physical DIN Out
    if let Some(want_out) = out_selection
        && let Ok(midi_out) = MidiOutput::new("PatchScreen Hub DIN Out")
    {
        let ports = midi_out.ports();
        let names: Vec<String> = ports
            .iter()
            .map(|p| midi_out.port_name(p).unwrap_or_default())
            .collect();
        let chosen_idx = match want_out {
            Some(pref) => select_normalized_port_index(&names, virtual_port_name, pref),
            None => select_port_index(&names, virtual_port_name, None),
        };
        if let Some(idx) = chosen_idx {
            let port = &ports[idx];
            let name = names[idx].clone();
            if let Ok(conn) = midi_out.connect(port, "patchscreen-din-out") {
                hw_out_name = Some(name);
                hw_out_conn = Some(conn);
            }
        }
    }

    (hw_in_name, hw_in_conn, hw_out_name, hw_out_conn)
}

/// Events emitted by the MIDI I/O layer to the Hub broker.
#[derive(Debug, Clone, PartialEq, Eq)]
pub enum MidiRxEvent {
    /// Complete MIDI/SysEx message arriving from the physical DIN In port.
    HardwareDin { bytes: Vec<u8>, ts_ms: u64 },
    /// Complete MIDI message arriving from a DAW on the virtual input port.
    DawVirtualIn { bytes: Vec<u8>, ts_ms: u64 },
}

/// Thread-safe handle used by the Hub server to send MIDI TX frames and inspect MIDI status.
#[derive(Clone)]
pub struct MidiBridge {
    inner: Arc<Mutex<MidiBridgeInner>>,
    rebind_lock: Arc<Mutex<()>>,
    pub virtual_port_name: String,
}

struct MidiBridgeInner {
    #[allow(dead_code)]
    hw_in_conn: Option<MidiInputConnection<()>>,
    hw_out_conn: Option<MidiOutputConnection>,
    #[allow(dead_code)]
    virt_in_conn: Option<MidiInputConnection<()>>,
    virt_out_conn: Option<MidiOutputConnection>,
    soft_thru: SoftThruRouter,
    din_parser: MidiStreamParser,
    daw_parser: MidiStreamParser,
    allow_hw_open: bool,
    rx_tx: Option<mpsc::UnboundedSender<MidiRxEvent>>,
    mock_mode: bool,
    hardware_in_port: Option<String>,
    hardware_out_port: Option<String>,
    /// Simulated available hardware port names for deterministic non-CoreMIDI live-mode tests.
    simulated_inputs: Vec<String>,
    simulated_outputs: Vec<String>,
    /// Captured outbound packets (used in mock-DIN mode and diagnostics).
    mock_din_out_log: Vec<Vec<u8>>,
    mock_daw_out_log: Vec<Vec<u8>>,
    /// Subscribers receiving every complete incoming physical DIN SysEx (`0xF0..0xF7`) frame.
    sysex_taps: Vec<(u64, std_mpsc::Sender<Vec<u8>>)>,
    next_sysex_tap_id: u64,
}

impl MidiBridge {
    /// Creates a mock-DIN bridge (zero CoreMIDI/ALSA side effects; used by `--no-midi` and tests).
    pub fn mock(virtual_port_name: impl Into<String>) -> Self {
        Self {
            inner: Arc::new(Mutex::new(MidiBridgeInner {
                hw_in_conn: None,
                hw_out_conn: None,
                virt_in_conn: None,
                virt_out_conn: None,
                soft_thru: SoftThruRouter::new(SoftThruMode::Auto),
                din_parser: MidiStreamParser::new(),
                daw_parser: MidiStreamParser::new(),
                allow_hw_open: false,
                rx_tx: None,
                mock_mode: true,
                hardware_in_port: None,
                hardware_out_port: None,
                simulated_inputs: Vec::new(),
                simulated_outputs: Vec::new(),
                mock_din_out_log: Vec::new(),
                mock_daw_out_log: Vec::new(),
                sysex_taps: Vec::new(),
                next_sysex_tap_id: 1,
            })),
            rebind_lock: Arc::new(Mutex::new(())),
            virtual_port_name: virtual_port_name.into(),
        }
    }

    /// Creates a simulated live-DIN bridge (non-mock, with named virtualized IN/OUT ports)
    /// for deterministic unit and integration testing of `LiveDinTransport` without touching OS CoreMIDI.
    pub fn live_loopback_for_test(
        virtual_port_name: impl Into<String>,
        in_port: impl Into<String>,
        out_port: impl Into<String>,
    ) -> Self {
        let in_s = in_port.into();
        let out_s = out_port.into();
        Self {
            inner: Arc::new(Mutex::new(MidiBridgeInner {
                hw_in_conn: None,
                hw_out_conn: None,
                virt_in_conn: None,
                virt_out_conn: None,
                soft_thru: SoftThruRouter::new(SoftThruMode::Auto),
                din_parser: MidiStreamParser::new(),
                daw_parser: MidiStreamParser::new(),
                allow_hw_open: true,
                rx_tx: None,
                mock_mode: false,
                hardware_in_port: Some(in_s.clone()),
                hardware_out_port: Some(out_s.clone()),
                simulated_inputs: vec![in_s],
                simulated_outputs: vec![out_s],
                mock_din_out_log: Vec::new(),
                mock_daw_out_log: Vec::new(),
                sysex_taps: Vec::new(),
                next_sysex_tap_id: 1,
            })),
            rebind_lock: Arc::new(Mutex::new(())),
            virtual_port_name: virtual_port_name.into(),
        }
    }

    /// Creates a non-mock bridge with no hardware DIN ports bound (for testing 503 / `no_midi_port` handling).
    pub fn unbound_live_for_test(virtual_port_name: impl Into<String>) -> Self {
        Self {
            inner: Arc::new(Mutex::new(MidiBridgeInner {
                hw_in_conn: None,
                hw_out_conn: None,
                virt_in_conn: None,
                virt_out_conn: None,
                soft_thru: SoftThruRouter::new(SoftThruMode::Auto),
                din_parser: MidiStreamParser::new(),
                daw_parser: MidiStreamParser::new(),
                allow_hw_open: true,
                rx_tx: None,
                mock_mode: false,
                hardware_in_port: None,
                hardware_out_port: None,
                simulated_inputs: Vec::new(),
                simulated_outputs: Vec::new(),
                mock_din_out_log: Vec::new(),
                mock_daw_out_log: Vec::new(),
                sysex_taps: Vec::new(),
                next_sysex_tap_id: 1,
            })),
            rebind_lock: Arc::new(Mutex::new(())),
            virtual_port_name: virtual_port_name.into(),
        }
    }

    /// Configures simulated hardware input/output port catalogs for headless live-mode tests.
    pub fn set_simulated_ports_for_test(&self, inputs: Vec<String>, outputs: Vec<String>) {
        let mut inner = lock_unpoisoned(&self.inner);
        inner.simulated_inputs = inputs;
        inner.simulated_outputs = outputs;
    }

    /// Initializes `midir` virtual port pair and optional physical DIN In/Out ports.
    /// Keeps `mock_mode = false` (`allow_hw_open = true`) even when no physical DIN cable is
    /// attached so unplugged cables honestly report `503 HARDWARE_OFFLINE` rather than masquerading
    /// as `--no-midi` simulation mode.
    pub fn open_or_mock(
        virtual_port_name: &str,
        preferred_in: Option<&str>,
        preferred_out: Option<&str>,
        rx_tx: mpsc::UnboundedSender<MidiRxEvent>,
    ) -> Self {
        let mut virt_in_conn = None;
        let mut virt_out_conn = None;

        // 1. Optional physical DIN In/Out
        let (hw_in_name, hw_in_conn, hw_out_name, hw_out_conn) = open_hardware_connections(
            virtual_port_name,
            preferred_in,
            preferred_out,
            true,
            &rx_tx,
        );

        // 2. Bidirectional virtual port pair on Unix (CoreMIDI / ALSA)
        #[cfg(unix)]
        {
            use midir::ext::{VirtualInput, VirtualOutput};

            if let Ok(mut virt_in) = MidiInput::new("PatchScreen Virtual In") {
                virt_in.ignore(Ignore::None);
                let tx = rx_tx.clone();
                if let Ok(conn) = virt_in.create_virtual(
                    virtual_port_name,
                    move |_, bytes, _| {
                        let _ = tx.send(MidiRxEvent::DawVirtualIn {
                            bytes: bytes.to_vec(),
                            ts_ms: now_epoch_ms(),
                        });
                    },
                    (),
                ) {
                    virt_in_conn = Some(conn);
                }
            }

            if let Ok(virt_out) = MidiOutput::new("PatchScreen Virtual Out")
                && let Ok(conn) = virt_out.create_virtual(virtual_port_name)
            {
                virt_out_conn = Some(conn);
            }
        }

        Self {
            inner: Arc::new(Mutex::new(MidiBridgeInner {
                hw_in_conn,
                hw_out_conn,
                virt_in_conn,
                virt_out_conn,
                soft_thru: SoftThruRouter::new(SoftThruMode::Auto),
                din_parser: MidiStreamParser::new(),
                daw_parser: MidiStreamParser::new(),
                allow_hw_open: true,
                rx_tx: Some(rx_tx),
                mock_mode: false,
                hardware_in_port: hw_in_name,
                hardware_out_port: hw_out_name,
                simulated_inputs: Vec::new(),
                simulated_outputs: Vec::new(),
                mock_din_out_log: Vec::new(),
                mock_daw_out_log: Vec::new(),
                sysex_taps: Vec::new(),
                next_sysex_tap_id: 1,
            })),
            rebind_lock: Arc::new(Mutex::new(())),
            virtual_port_name: virtual_port_name.to_string(),
        }
    }

    pub fn is_mock_mode(&self) -> bool {
        lock_unpoisoned(&self.inner).mock_mode
    }

    pub fn is_hw_access_enabled(&self) -> bool {
        lock_unpoisoned(&self.inner).allow_hw_open
    }

    pub fn has_os_midi(&self) -> bool {
        let g = lock_unpoisoned(&self.inner);
        g.allow_hw_open && g.rx_tx.is_some()
    }

    /// Returns `true` when live (non-mock) mode is active AND both physical DIN In and Out ports are bound.
    pub fn has_bidirectional_din(&self) -> bool {
        let g = lock_unpoisoned(&self.inner);
        !g.mock_mode && g.hardware_in_port.is_some() && g.hardware_out_port.is_some()
    }

    /// Subscribes a synchronous channel tap receiving every assembled physical DIN SysEx (`0xF0..0xF7`) frame.
    pub fn subscribe_sysex_tap(&self) -> std_mpsc::Receiver<Vec<u8>> {
        self.subscribe_sysex_tap_with_id().1
    }

    /// Subscribes a keyed SysEx tap that can be deterministically removed via [`Self::unsubscribe_sysex_tap`].
    pub fn subscribe_sysex_tap_with_id(&self) -> (u64, std_mpsc::Receiver<Vec<u8>>) {
        let (tx, rx) = std_mpsc::channel();
        let mut guard = lock_unpoisoned(&self.inner);
        let tap_id = guard.next_sysex_tap_id;
        guard.next_sysex_tap_id = guard.next_sysex_tap_id.wrapping_add(1);
        guard.sysex_taps.push((tap_id, tx));
        (tap_id, rx)
    }

    /// Removes a previously subscribed SysEx tap by `tap_id`.
    pub fn unsubscribe_sysex_tap(&self, tap_id: u64) {
        lock_unpoisoned(&self.inner)
            .sysex_taps
            .retain(|(id, _)| *id != tap_id);
    }

    /// Returns the number of active SysEx taps (useful for diagnostics and tests).
    pub fn sysex_tap_count(&self) -> usize {
        lock_unpoisoned(&self.inner).sysex_taps.len()
    }

    pub fn hardware_in_port(&self) -> Option<String> {
        lock_unpoisoned(&self.inner).hardware_in_port.clone()
    }

    pub fn hardware_out_port(&self) -> Option<String> {
        lock_unpoisoned(&self.inner).hardware_out_port.clone()
    }

    /// Lists available hardware MIDI `(inputs, outputs)` when hardware access is enabled.
    /// Returns empty vectors in mock mode so headless tests never touch OS MIDI subsystems.
    pub fn list_available_ports(&self) -> (Vec<String>, Vec<String>) {
        let (allow, has_os, sim_in, sim_out) = {
            let g = lock_unpoisoned(&self.inner);
            (
                g.allow_hw_open,
                g.rx_tx.is_some(),
                g.simulated_inputs.clone(),
                g.simulated_outputs.clone(),
            )
        };
        if !allow {
            return (Vec::new(), Vec::new());
        }
        if !has_os {
            return (sim_in, sim_out);
        }
        list_hardware_ports(&self.virtual_port_name)
    }

    /// Hot-rebinds the physical DIN In/Out ports at runtime without restarting the Hub.
    /// Passing `None` or `Some("")` explicitly unbinds that port rather than auto-picking index 0.
    /// Returns `(active_in, active_out, mock_mode)`.
    pub fn rebind_hardware_ports(
        &self,
        preferred_in: Option<&str>,
        preferred_out: Option<&str>,
    ) -> (Option<String>, Option<String>, bool) {
        let _rebind_guard = lock_unpoisoned(&self.rebind_lock);
        let clean_in = preferred_in.map(str::trim).filter(|s| !s.is_empty());
        let clean_out = preferred_out.map(str::trim).filter(|s| !s.is_empty());

        let (allow_hw, tx_opt, old_in, old_out, sim_in, sim_out) = {
            let mut inner = lock_unpoisoned(&self.inner);
            if !inner.allow_hw_open {
                return (
                    inner.hardware_in_port.clone(),
                    inner.hardware_out_port.clone(),
                    inner.mock_mode,
                );
            }
            (
                inner.allow_hw_open,
                inner.rx_tx.clone(),
                inner.hw_in_conn.take(),
                inner.hw_out_conn.take(),
                inner.simulated_inputs.clone(),
                inner.simulated_outputs.clone(),
            )
        };
        let _ = allow_hw;

        // Drop old OS connections OUTSIDE `self.inner.lock()` to prevent CoreMIDI/ALSA RT callback deadlock.
        drop(old_in);
        drop(old_out);

        let Some(tx) = tx_opt else {
            // Headless simulated live mode (`live_loopback_for_test` / `unbound_live_for_test`):
            // match against simulated port catalog without touching OS CoreMIDI.
            let resolved_in = clean_in.and_then(|pref| {
                select_normalized_port_index(&sim_in, &self.virtual_port_name, pref)
                    .map(|idx| sim_in[idx].clone())
            });
            let resolved_out = clean_out.and_then(|pref| {
                select_normalized_port_index(&sim_out, &self.virtual_port_name, pref)
                    .map(|idx| sim_out[idx].clone())
            });
            let mut inner = lock_unpoisoned(&self.inner);
            inner.mock_mode = false;
            inner.hardware_in_port = resolved_in.clone();
            inner.hardware_out_port = resolved_out.clone();
            return (resolved_in, resolved_out, false);
        };

        let (hw_in_name, hw_in_conn, hw_out_name, hw_out_conn) =
            open_hardware_connections(&self.virtual_port_name, clean_in, clean_out, false, &tx);

        let (displaced_in, displaced_out, result) = {
            let mut inner = lock_unpoisoned(&self.inner);
            inner.mock_mode = false;
            inner.hardware_in_port = hw_in_name;
            inner.hardware_out_port = hw_out_name;
            let prev_in = std::mem::replace(&mut inner.hw_in_conn, hw_in_conn);
            let prev_out = std::mem::replace(&mut inner.hw_out_conn, hw_out_conn);
            let res = (
                inner.hardware_in_port.clone(),
                inner.hardware_out_port.clone(),
                inner.mock_mode,
            );
            (prev_in, prev_out, res)
        };
        // Never drop displaced OS connections while holding `self.inner.lock()`.
        drop(displaced_in);
        drop(displaced_out);
        result
    }

    /// Sends raw wire bytes to the physical DIN Out (or records them in mock log).
    pub fn send_din_out(&self, bytes: &[u8]) {
        if bytes.is_empty() {
            return;
        }
        let mut inner = lock_unpoisoned(&self.inner);
        if let Some(conn) = inner.hw_out_conn.as_mut() {
            let _ = conn.send(bytes);
        } else {
            if inner.mock_din_out_log.len() >= 1024 {
                inner.mock_din_out_log.remove(0);
            }
            inner.mock_din_out_log.push(bytes.to_vec());
        }
    }

    /// Routes a physical DIN In chunk through `MidiStreamParser` + `SoftThruRouter`, stripping
    /// E-MU `F0 18 0F ... F7` SysEx from DAW-facing Virtual MIDI Out and echoing `to_q1_soft_thru`
    /// directly to hardware DIN Out (or mock log).
    pub fn process_din_in(&self, raw_bytes: &[u8], now_ms: u64) -> Vec<(Vec<u8>, DinRouteResult)> {
        self.process_din_in_internal(raw_bytes, now_ms, true)
    }

    /// Routes a physical DIN In chunk through `MidiStreamParser` + `SoftThruRouter`, stripping
    /// E-MU `F0 18 0F ... F7` SysEx from DAW-facing Virtual MIDI Out, WITHOUT echoing
    /// `to_q1_soft_thru` directly to hardware DIN Out (so `HubState::handle_raw_din_in` can
    /// enqueue it through `PriorityMux::enqueue_q1`).
    pub fn process_din_in_for_mux(
        &self,
        raw_bytes: &[u8],
        now_ms: u64,
    ) -> Vec<(Vec<u8>, DinRouteResult)> {
        self.process_din_in_internal(raw_bytes, now_ms, false)
    }

    fn process_din_in_internal(
        &self,
        raw_bytes: &[u8],
        now_ms: u64,
        echo_soft_thru: bool,
    ) -> Vec<(Vec<u8>, DinRouteResult)> {
        let mut results = Vec::new();
        let mut inner = lock_unpoisoned(&self.inner);
        let msgs_to_route = inner.din_parser.feed(raw_bytes);

        for msg in msgs_to_route {
            if msg.first() == Some(&0xF0) && !inner.sysex_taps.is_empty() {
                inner
                    .sysex_taps
                    .retain(|(_, tx)| tx.send(msg.clone()).is_ok());
            }
            let route = inner.soft_thru.route_din_message(&msg, now_ms);
            if let Some(to_daw) = &route.to_daw_virtual_out {
                if let Some(conn) = inner.virt_out_conn.as_mut() {
                    let _ = conn.send(to_daw);
                } else {
                    if inner.mock_daw_out_log.len() >= 1024 {
                        inner.mock_daw_out_log.remove(0);
                    }
                    inner.mock_daw_out_log.push(to_daw.clone());
                }
            }
            if echo_soft_thru && let Some(echo) = &route.to_q1_soft_thru {
                if let Some(conn) = inner.hw_out_conn.as_mut() {
                    let _ = conn.send(echo);
                } else {
                    if inner.mock_din_out_log.len() >= 1024 {
                        inner.mock_din_out_log.remove(0);
                    }
                    inner.mock_din_out_log.push(echo.clone());
                }
            }
            results.push((msg, route));
        }
        results
    }

    /// Parses a DAW Virtual In byte chunk using the dedicated `daw_parser` and records
    /// DAW MIDI activity for `SoftThruMode::Auto`.
    pub fn parse_daw_in(&self, raw_bytes: &[u8], now_ms: u64) -> Vec<Vec<u8>> {
        let mut inner = lock_unpoisoned(&self.inner);
        if !raw_bytes.is_empty() {
            inner.soft_thru.record_daw_midi_activity(now_ms);
        }
        inner.daw_parser.feed(raw_bytes)
    }

    pub fn set_soft_thru_mode(&self, mode: SoftThruMode) {
        lock_unpoisoned(&self.inner).soft_thru.set_mode(mode);
    }

    pub fn soft_thru_mode(&self) -> SoftThruMode {
        lock_unpoisoned(&self.inner).soft_thru.mode
    }

    pub fn set_daw_bridge_connected(&self, connected: bool) {
        lock_unpoisoned(&self.inner)
            .soft_thru
            .set_daw_bridge_connected(connected);
    }

    pub fn record_daw_midi_activity(&self, now_ms: u64) {
        lock_unpoisoned(&self.inner)
            .soft_thru
            .record_daw_midi_activity(now_ms);
    }

    pub fn emu_sysex_stripped_count(&self) -> u64 {
        lock_unpoisoned(&self.inner).soft_thru.emu_sysex_stripped_count
    }

    pub fn mock_din_out_log(&self) -> Vec<Vec<u8>> {
        lock_unpoisoned(&self.inner).mock_din_out_log.clone()
    }

    pub fn mock_daw_out_log(&self) -> Vec<Vec<u8>> {
        lock_unpoisoned(&self.inner).mock_daw_out_log.clone()
    }
}

pub fn now_epoch_ms() -> u64 {
    std::time::SystemTime::now()
        .duration_since(std::time::UNIX_EPOCH)
        .map(|d| d.as_millis() as u64)
        .unwrap_or(0)
}

/// Default per-packet timeout for live 5-pin DIN SysEx requests/ACKs.
pub const DEFAULT_LIVE_DIN_TIMEOUT_MS: u64 = 800;
/// Maximum number of frames accepted during a single chunked SysEx dump transfer.
pub const MAX_CHUNKED_DUMP_FRAMES: usize = 512;
/// Maximum number of closed-loop `WAIT` handshakes accepted per dump/packet transfer.
pub const MAX_CLOSED_LOOP_WAITS: usize = 32;

/// Single-in-flight physical 5-pin DIN SysEx transport implementing [`HwTransport`].
///
/// Backed by [`MidiBridge`] physical DIN TX and an `mpsc` RX SysEx tap fed by incoming DIN bytes:
/// - Drains stale RX SysEx frames before each request.
/// - Enforces per-frame timeout + `1x` retry (configurable for deterministic unit tests).
/// - Supports Universal Device Inquiry (`F0 7E <dev> 06 01 F7`), fast name queries, single-packet,
///   bank-container, multi-block addressed (`RQ1`/`DT1`), and closed-loop multi-packet chunked transfers.
pub struct LiveDinTransport {
    midi: MidiBridge,
    tap_id: u64,
    rx: std_mpsc::Receiver<Vec<u8>>,
    timeout: Duration,
    retries: usize,
}

impl Drop for LiveDinTransport {
    fn drop(&mut self) {
        self.midi.unsubscribe_sysex_tap(self.tap_id);
    }
}

impl LiveDinTransport {
    pub fn new(midi: MidiBridge) -> Self {
        Self::with_timeout(
            midi,
            Duration::from_millis(DEFAULT_LIVE_DIN_TIMEOUT_MS),
            1,
        )
    }

    pub fn with_timeout(midi: MidiBridge, timeout: Duration, retries: usize) -> Self {
        let (tap_id, rx) = midi.subscribe_sysex_tap_with_id();
        Self {
            midi,
            tap_id,
            rx,
            timeout,
            retries,
        }
    }

    /// Discards any stale SysEx frames buffered prior to the next request.
    pub fn drain_stale_rx(&mut self) {
        while self.rx.try_recv().is_ok() {}
    }

    fn recv_until<F>(&mut self, deadline: Instant, mut predicate: F) -> Option<Vec<u8>>
    where
        F: FnMut(&[u8]) -> bool,
    {
        loop {
            let now = Instant::now();
            if now >= deadline {
                return None;
            }
            let rem = deadline.saturating_duration_since(now);
            match self.rx.recv_timeout(rem) {
                Ok(frame) => {
                    if predicate(&frame) {
                        return Some(frame);
                    }
                }
                Err(_) => return None,
            }
        }
    }

    /// Sends Universal Non-Realtime Device Inquiry (`F0 7E <dev_id> 06 01 F7`) and waits for
    /// an Identity Reply (`F0 7E <dev> 06 02 ... F7`) with timeout + retry.
    pub fn ping_device_inquiry(&mut self, device_id: u8) -> Result<Vec<u8>, EngineError> {
        let dev = device_id & 0x7F;
        let req = [0xF0, 0x7E, dev, 0x06, 0x01, 0xF7];
        for _attempt in 0..=self.retries {
            self.drain_stale_rx();
            self.midi.send_din_out(&req);
            let deadline = Instant::now() + self.timeout;
            if let Some(reply) = self.recv_until(deadline, |f| {
                f.len() >= 6
                    && f[0] == 0xF0
                    && f[1] == 0x7E
                    && (dev == 0x7F || f[2] == dev || f[2] == 0x7F)
                    && f[3] == 0x06
                    && f[4] == 0x02
                    && f.last() == Some(&0xF7)
            }) {
                return Ok(reply);
            }
        }
        Err(EngineError::TransferFailed(format!(
            "Universal Device Inquiry (device_id=0x{dev:02X}) timed out after {} attempt(s)",
            self.retries + 1
        )))
    }
}

/// Computes a byte-size-aware 5-pin DIN SysEx transfer timeout at `3,125 B/s` (`31,250 baud / 10 bits`),
/// adding a `1,500 ms` synth processing & OS jitter margin:
/// `max(base_timeout_ms, ((expected_bytes * 1000) / 3125) + 1500)`.
pub fn compute_dump_timeout_ms(base_timeout_ms: u64, expected_bytes: Option<usize>) -> u64 {
    match expected_bytes {
        Some(bytes) if bytes > 0 => {
            let wire_plus_margin_ms = ((bytes as u64).saturating_mul(1000) / 3125)
                .saturating_add(1500);
            base_timeout_ms.max(wire_plus_margin_ms)
        }
        _ => base_timeout_ms,
    }
}

/// Estimates total wire SysEx byte count for a [`StorageSpec`] dump transfer when
/// `transfer.expected_bytes` is not explicitly specified.
pub fn estimate_storage_dump_wire_bytes(storage: &StorageSpec) -> Option<usize> {
    if let Some(exp) = storage.transfer.expected_bytes
        && exp > 0
    {
        return Some(exp);
    }
    if storage.transfer.kind == TransferKind::BankContainer
        && let Some(bc) = &storage.transfer.bank_container
    {
        let raw = bc.header_bytes
            + bc.slots_per_bank.saturating_mul(bc.slot_stride_bytes)
            + bc.footer_bytes;
        if raw > 0 {
            return Some(raw);
        }
    }
    if storage.packing.unpacked_len > 0 {
        let u = storage.packing.unpacked_len;
        let packed = match storage.packing.codec {
            PackingCodec::NibblizeLe | PackingCodec::NibblizeBe => u.saturating_mul(2),
            PackingCodec::Packed7to8Lsb | PackingCodec::Packed7to8Msb => {
                u.saturating_mul(8).div_ceil(7)
            }
            _ => u,
        };
        return Some(storage.packing.payload_offset + packed + 2);
    }
    None
}

fn matches_token_prefix(frame: &[u8], pattern: &[FrameToken], device_id: u8) -> bool {
    if frame.len() < pattern.len() {
        return false;
    }
    for (idx, tok) in pattern.iter().enumerate() {
        match tok {
            FrameToken::Byte(b) if frame[idx] != *b => return false,
            FrameToken::Var(v) => match v.as_str() {
                "$device_id" if frame[idx] != (device_id & 0x7F) => return false,
                "$korg_3n" if frame[idx] != (0x30 | (device_id & 0x0F)) => return false,
                "$yamaha_2n" if frame[idx] != (0x20 | (device_id & 0x0F)) => return false,
                "$yamaha_1n" | "$yamaha_dev" | "$dev_1n"
                    if frame[idx] != (0x10 | (device_id & 0x0F)) =>
                {
                    return false;
                }
                "$yamaha_0n" if frame[idx] != (device_id & 0x0F) => return false,
                _ => {}
            },
            _ => {}
        }
    }
    true
}

fn matches_discovery_prefix(frame: &[u8], expected: &[u8], device_id: u8) -> bool {
    if expected.is_empty() {
        return frame.first() == Some(&0xF0) && frame.last() == Some(&0xF7);
    }
    if frame.len() < expected.len() {
        return false;
    }
    for (idx, &b) in expected.iter().enumerate() {
        if b == 0xF7 {
            break;
        }
        if idx == 3 && b == 0x00 {
            if frame[idx] != (device_id & 0x7F) && frame[idx] != 0x00 {
                return false;
            }
        } else if frame[idx] != b {
            return false;
        }
    }
    frame.last() == Some(&0xF7)
}

impl HwTransport for LiveDinTransport {
    fn send_discovery(
        &mut self,
        profile: &Profile,
        device_id: u8,
    ) -> Result<Option<Vec<u8>>, EngineError> {
        let Some(storage) = &profile.storage else {
            return Ok(None);
        };
        let Some(disc) = &storage.discovery else {
            return Ok(None);
        };
        if disc.request.is_empty() {
            return Ok(None);
        }
        let mut req = disc.request.clone();
        if req.len() >= 4 && req[0] == 0xF0 && req[1] == 0x18 && req[2] == 0x0F {
            req[3] = device_id & 0x7F;
        }
        for _attempt in 0..=self.retries {
            self.drain_stale_rx();
            self.midi.send_din_out(&req);
            let deadline = Instant::now() + self.timeout;
            if let Some(reply) = self.recv_until(deadline, |f| {
                matches_discovery_prefix(f, &disc.response_match, device_id)
            }) {
                return Ok(Some(reply));
            }
        }
        Err(EngineError::TransferFailed(format!(
            "hardware discovery timed out for '{}'",
            profile.meta.id
        )))
    }

    fn select_bank(
        &mut self,
        profile: &Profile,
        device_id: u8,
        bank: &StorageBank,
    ) -> Result<(), EngineError> {
        validate_unicast_device_id(device_id)?;
        if let Some(sel) = &bank.select_sysex
            && !sel.is_empty()
        {
            let mut frame = sel.clone();
            if frame.len() >= 4 && frame[0] == 0xF0 && frame[1] == 0x18 && frame[2] == 0x0F {
                frame[3] = device_id & 0x7F;
            }
            self.midi.send_din_out(&frame);
            let settle_ms = profile.capabilities.packet_delay_ms.default.min(15);
            if settle_ms > 0 && self.midi.has_os_midi() {
                std::thread::sleep(Duration::from_millis(settle_ms as u64));
            }
        }
        Ok(())
    }

    fn query_name(
        &mut self,
        profile: &Profile,
        device_id: u8,
        bank: &StorageBank,
        slot: u16,
    ) -> Result<String, EngineError> {
        let storage = profile
            .storage
            .as_ref()
            .ok_or_else(|| EngineError::StorageUnsupported(profile.meta.id.clone()))?;
        let nq = storage
            .name_query
            .as_ref()
            .ok_or_else(|| EngineError::StorageUnsupported("missing name_query".into()))?;
        let req = storage.render_name_query_frame(device_id, bank, slot)?;

        for _attempt in 0..=self.retries {
            self.drain_stale_rx();
            self.midi.send_din_out(&req);
            let deadline = Instant::now() + self.timeout;
            if let Some(frame) = self.recv_until(deadline, |f| {
                f.last() == Some(&0xF7)
                    && f.len() > nq.name_offset
                    && matches_token_prefix(f, &nq.response_match, device_id)
            }) {
                let end = if nq.name_len > 0 {
                    (nq.name_offset + nq.name_len).min(frame.len().saturating_sub(1))
                } else {
                    frame.len().saturating_sub(1)
                };
                if end < nq.name_offset {
                    continue;
                }
                let raw_slice = &frame[nq.name_offset..end];
                let mut name = String::with_capacity(raw_slice.len());
                for &b in raw_slice {
                    let ch = b & 0x7F;
                    if (0x20..=0x7E).contains(&ch) {
                        name.push(ch as char);
                    } else {
                        name.push(' ');
                    }
                }
                return Ok(name.trim_end().to_string());
            }
        }
        Err(EngineError::TransferFailed(format!(
            "hardware name query timed out for bank '{}' slot {}",
            bank.id, slot
        )))
    }

    fn request_dump(
        &mut self,
        profile: &Profile,
        device_id: u8,
        bank: &StorageBank,
        slot: u16,
    ) -> Result<Vec<Vec<u8>>, EngineError> {
        let storage = profile
            .storage
            .as_ref()
            .ok_or_else(|| EngineError::StorageUnsupported(profile.meta.id.clone()))?;
        let req_frames = render_all_request_frames(storage, device_id, bank, slot)?;
        if req_frames.is_empty() {
            return Err(EngineError::StorageUnsupported(format!(
                "profile '{}' has empty request_frame",
                profile.meta.id
            )));
        }
        let dump_timeout = Duration::from_millis(compute_dump_timeout_ms(
            self.timeout.as_millis() as u64,
            estimate_storage_dump_wire_bytes(storage),
        ));

        for _attempt in 0..=self.retries {
            self.drain_stale_rx();

            match storage.transfer.kind {
                TransferKind::SinglePacket | TransferKind::BankContainer => {
                    self.midi.send_din_out(&req_frames[0]);
                    let deadline = Instant::now() + dump_timeout;
                    let mut candidate: Option<Vec<u8>> = None;
                    while Instant::now() < deadline {
                        let rem = deadline.saturating_duration_since(Instant::now());
                        let Ok(frame) = self.rx.recv_timeout(rem) else {
                            break;
                        };
                        if storage.unpack_dump(std::slice::from_ref(&frame)).is_ok() {
                            candidate = Some(frame);
                            break;
                        }
                    }
                    if let Some(frame) = candidate {
                        return Ok(vec![frame]);
                    }
                }
                TransferKind::MultiBlockAddressed => {
                    let mut frames: Vec<Vec<u8>> = Vec::new();
                    let inter_pause_ms = storage
                        .quirks
                        .inter_packet_pause_ms
                        .max(profile.capabilities.packet_delay_ms.default)
                        .min(25);
                    for (r_idx, req_frame) in req_frames.iter().enumerate() {
                        self.midi.send_din_out(req_frame);
                        let deadline = Instant::now() + dump_timeout;
                        let mut got_block_for_req = false;
                        while Instant::now() < deadline {
                            let rem = deadline.saturating_duration_since(Instant::now());
                            let Ok(frame) = self.rx.recv_timeout(rem) else {
                                break;
                            };
                            if frame.len() <= storage.packing.payload_offset + 1 {
                                continue;
                            }
                            frames.push(frame);
                            got_block_for_req = true;
                            while let Ok(extra) = self.rx.try_recv() {
                                if extra.len() > storage.packing.payload_offset + 1 {
                                    frames.push(extra);
                                }
                            }
                            if storage.unpack_dump(&frames).is_ok() {
                                return Ok(frames);
                            }
                            break;
                        }
                        if !got_block_for_req {
                            break;
                        }
                        if r_idx + 1 < req_frames.len()
                            && inter_pause_ms > 0
                            && self.midi.has_os_midi()
                        {
                            std::thread::sleep(Duration::from_millis(inter_pause_ms as u64));
                        }
                    }
                    if !frames.is_empty() {
                        let deadline = Instant::now() + dump_timeout;
                        while Instant::now() < deadline {
                            if storage.unpack_dump(&frames).is_ok() {
                                return Ok(frames);
                            }
                            let rem = deadline.saturating_duration_since(Instant::now());
                            let Ok(frame) = self.rx.recv_timeout(rem) else {
                                break;
                            };
                            if frame.len() > storage.packing.payload_offset + 1 {
                                frames.push(frame);
                            }
                        }
                        if storage.unpack_dump(&frames).is_ok() {
                            return Ok(frames);
                        }
                    }
                }
                TransferKind::MultiPacketChunked => {
                    self.midi.send_din_out(&req_frames[0]);
                    let mut frames: Vec<Vec<u8>> = Vec::new();
                    let mut aborted = false;
                    let mut wait_count: usize = 0;
                    let mut ignored_frames: usize = 0;
                    let overall_deadline = Instant::now()
                        + dump_timeout
                            .saturating_mul(16)
                            .min(Duration::from_secs(120));
                    loop {
                        let now = Instant::now();
                        if now >= overall_deadline {
                            return Err(EngineError::TransferFailed(format!(
                                "chunked SysEx dump exceeded overall transfer deadline for bank '{}' slot {}",
                                bank.id, slot
                            )));
                        }
                        let rem = (now + dump_timeout)
                            .min(overall_deadline)
                            .saturating_duration_since(now);
                        let Ok(frame) = self.rx.recv_timeout(rem) else {
                            break;
                        };
                        if let Some(cl) = storage.transfer.closed_loop
                            && frame.len() == 7
                            && frame[0] == 0xF0
                            && frame.last() == Some(&0xF7)
                        {
                            let cmd = frame[5];
                            if cmd == cl.eof {
                                let ack = [
                                    0xF0,
                                    frame[1],
                                    frame[2],
                                    device_id & 0x7F,
                                    frame[4],
                                    cl.ack,
                                    0xF7,
                                ];
                                self.midi.send_din_out(&ack);
                                break;
                            }
                            if cmd == cl.wait {
                                wait_count += 1;
                                if wait_count > MAX_CLOSED_LOOP_WAITS {
                                    return Err(EngineError::TransferFailed(format!(
                                        "chunked SysEx dump exceeded max WAIT frames ({MAX_CLOSED_LOOP_WAITS}) for bank '{}' slot {}",
                                        bank.id, slot
                                    )));
                                }
                                continue;
                            }
                            if cmd == cl.cancel || cmd == cl.nak {
                                aborted = true;
                                break;
                            }
                        }

                        if frame.len() <= storage.packing.payload_offset + 1 {
                            ignored_frames += 1;
                            if ignored_frames > MAX_CHUNKED_DUMP_FRAMES {
                                return Err(EngineError::TransferFailed(format!(
                                    "chunked SysEx dump exceeded max ignored frames ({MAX_CHUNKED_DUMP_FRAMES}) for bank '{}' slot {}",
                                    bank.id, slot
                                )));
                            }
                            continue;
                        }
                        if frames.len() >= MAX_CHUNKED_DUMP_FRAMES {
                            return Err(EngineError::TransferFailed(format!(
                                "chunked SysEx dump exceeded max frames ({MAX_CHUNKED_DUMP_FRAMES}) for bank '{}' slot {}",
                                bank.id, slot
                            )));
                        }
                        if let Some(cl) = storage.transfer.closed_loop
                            && frame.len() >= 6
                        {
                            let ack = [
                                0xF0,
                                frame[1],
                                frame[2],
                                device_id & 0x7F,
                                frame[4],
                                cl.ack,
                                0xF7,
                            ];
                            self.midi.send_din_out(&ack);
                        }
                        frames.push(frame);
                        if storage.unpack_dump(&frames).is_ok() {
                            return Ok(frames);
                        }
                    }
                    if !aborted && !frames.is_empty() && storage.unpack_dump(&frames).is_ok() {
                        return Ok(frames);
                    }
                }
            }
        }

        Err(EngineError::TransferFailed(format!(
            "SysEx dump request timed out for bank '{}' slot {}",
            bank.id, slot
        )))
    }

    fn write_dump(
        &mut self,
        profile: &Profile,
        device_id: u8,
        bank: &StorageBank,
        slot: u16,
        frames: &[Vec<u8>],
    ) -> Result<Vec<u8>, EngineError> {
        let storage = profile
            .storage
            .as_ref()
            .ok_or_else(|| EngineError::StorageUnsupported(profile.meta.id.clone()))?;
        storage.check_slot_writable(&bank.id, slot)?;

        let pause_ms = storage
            .quirks
            .inter_packet_pause_ms
            .max(profile.capabilities.packet_delay_ms.default);
        let mut acks = Vec::new();

        for (idx, frame) in frames.iter().enumerate() {
            if let Some(cl) = storage.transfer.closed_loop {
                let mut packet_acked = false;
                for _attempt in 0..=self.retries {
                    self.drain_stale_rx();
                    self.midi.send_din_out(frame);
                    let overall_deadline = Instant::now()
                        + self
                            .timeout
                            .saturating_mul((MAX_CLOSED_LOOP_WAITS as u32) + 1)
                            .min(Duration::from_secs(60));
                    let mut deadline = (Instant::now() + self.timeout).min(overall_deadline);
                    let mut wait_count: usize = 0;
                    while Instant::now() < deadline {
                        let rem = deadline
                            .min(overall_deadline)
                            .saturating_duration_since(Instant::now());
                        let Ok(resp) = self.rx.recv_timeout(rem) else {
                            break;
                        };
                        if resp.len() >= 7 && resp[0] == 0xF0 && resp.last() == Some(&0xF7) {
                            let code = resp[5];
                            if code == cl.wait {
                                wait_count += 1;
                                if wait_count > MAX_CLOSED_LOOP_WAITS
                                    || Instant::now() >= overall_deadline
                                {
                                    return Err(EngineError::TransferFailed(format!(
                                        "closed-loop write packet {idx}/{} exceeded max WAIT frames ({MAX_CLOSED_LOOP_WAITS})",
                                        frames.len()
                                    )));
                                }
                                deadline = (Instant::now() + self.timeout).min(overall_deadline);
                                continue;
                            }
                            if code == cl.ack {
                                acks.push(cl.ack);
                                packet_acked = true;
                                break;
                            }
                            if code == cl.nak || code == cl.cancel {
                                break;
                            }
                        }
                    }
                    if packet_acked {
                        break;
                    }
                }
                if !packet_acked {
                    return Err(EngineError::TransferFailed(format!(
                        "closed-loop write packet {idx}/{} received no ACK (0x{:02X})",
                        frames.len(),
                        cl.ack
                    )));
                }
            } else {
                self.midi.send_din_out(frame);
            }

            if idx + 1 < frames.len() && pause_ms > 0 {
                std::thread::sleep(Duration::from_millis(pause_ms as u64));
            }
        }

        if storage.quirks.pause_after_write_ms > 0 {
            std::thread::sleep(Duration::from_millis(storage.quirks.pause_after_write_ms as u64));
        }

        let _ = device_id;
        Ok(acks)
    }

    fn post_write(
        &mut self,
        profile: &Profile,
        device_id: u8,
        bank: &StorageBank,
        slot: u16,
        action: PostWriteAction,
    ) -> Result<(), EngineError> {
        self.post_write_for_part(profile, device_id, bank, slot, None, action)
    }

    fn post_write_for_part(
        &mut self,
        profile: &Profile,
        device_id: u8,
        bank: &StorageBank,
        _slot: u16,
        part: Option<u8>,
        action: PostWriteAction,
    ) -> Result<(), EngineError> {
        match action {
            PostWriteAction::None => {}
            PostWriteAction::EmuUnlockFooter => {
                let rom_id = bank.rom_id.unwrap_or(0);
                let footer = build_channel_unlock_footer(device_id, part, rom_id)?;
                self.midi.send_din_out(&footer);
            }
            PostWriteAction::RequestEditBuffer => {
                if let Some(tokens) = profile
                    .storage
                    .as_ref()
                    .and_then(|s| s.edit_buffer.as_ref())
                    .and_then(|eb| eb.request.as_ref())
                {
                    let mut req = Vec::with_capacity(tokens.len());
                    for tok in tokens {
                        match tok {
                            FrameToken::Byte(b) => req.push(*b),
                            FrameToken::Var(v) => match v.as_str() {
                                "$device_id" => req.push(device_id & 0x7F),
                                "$korg_3n" => req.push(0x30 | (device_id & 0x0F)),
                                "$yamaha_2n" => req.push(0x20 | (device_id & 0x0F)),
                                "$yamaha_1n" | "$yamaha_dev" | "$dev_1n" => {
                                    req.push(0x10 | (device_id & 0x0F));
                                }
                                "$yamaha_0n" => req.push(device_id & 0x0F),
                                _ => {}
                            },
                        }
                    }
                    if req.first() == Some(&0xF0) && req.last() == Some(&0xF7) {
                        self.midi.send_din_out(&req);
                    }
                }
            }
        }
        Ok(())
    }
}

// ---------------------------------------------------------------------------
// Q5: Multi-Cable `MidiPortPool` (Port A 1..16 / Port B 17..32 + Controllers)
// ---------------------------------------------------------------------------

/// Physical 16-channel MIDI cable target for 16-part (`Port A`) and 32-part (`Port B`) synths.
#[derive(Debug, Clone, Copy, PartialEq, Eq, PartialOrd, Ord, Hash, Serialize, Deserialize)]
pub enum MidiCablePort {
    /// Primary MIDI Out cable (`Parts 1..=16`, MIDI channels `1..=16`).
    A,
    /// Secondary MIDI Out cable (`Parts 17..=32`, MIDI channels `1..=16` on Port B).
    B,
}

impl MidiCablePort {
    pub fn as_str(self) -> &'static str {
        match self {
            Self::A => "A",
            Self::B => "B",
        }
    }

    /// Maps a 1-based multitimbral `part` (`1..=32`) to `(MidiCablePort, wire_channel_0_to_15)`.
    pub fn for_part(part: u8) -> (Self, u8) {
        let zero_based = part.saturating_sub(1);
        let wire_ch = zero_based % 16;
        if part > 16 {
            (Self::B, wire_ch)
        } else {
            (Self::A, wire_ch)
        }
    }
}

fn is_alsa_client_port_token(tok: &str) -> bool {
    let Some((left, right)) = tok.split_once(':') else {
        return false;
    };
    !left.is_empty()
        && !right.is_empty()
        && left.bytes().all(|b| b.is_ascii_digit())
        && right.bytes().all(|b| b.is_ascii_digit())
}

fn parse_winmm_port_wrapper(trimmed: &str) -> Option<String> {
    let upper = trimmed.to_ascii_uppercase();
    let prefix_len = if upper.starts_with("MIDIIN") {
        6
    } else if upper.starts_with("MIDIOUT") {
        7
    } else {
        return None;
    };
    let rest = trimmed[prefix_len..].trim();
    let open_idx = rest.find('(')?;
    if !rest.ends_with(')') || open_idx > rest.len() - 2 {
        return None;
    }
    let digits = rest[..open_idx].trim();
    if !digits.is_empty() && !digits.bytes().all(|b| b.is_ascii_digit()) {
        return None;
    }
    let port_num: u32 = if digits.is_empty() {
        1
    } else {
        digits.parse().ok()?
    };
    let device = rest[open_idx + 1..rest.len() - 1].trim();
    if device.is_empty() {
        return None;
    }
    Some(format!("{device} Port {port_num}"))
}

/// Normalizes OS-specific MIDI port names across CoreMIDI, Linux ALSA (`<client>:<port>` suffix
/// and `<Client>:<Client> ...` duplication), and Windows WinMM (`MIDIIN2 (Device)` / `MIDIOUT2 (Device)`).
pub fn normalize_midi_port_name(raw: &str) -> String {
    let collapsed = raw.split_whitespace().collect::<Vec<_>>().join(" ");
    if collapsed.is_empty() {
        return String::new();
    }

    // 1. Windows WinMM `MIDIIN2 (Device)` / `MIDIOUT2 (Device)` -> `Device Port 2`.
    if let Some(win_norm) = parse_winmm_port_wrapper(&collapsed) {
        return win_norm;
    }

    // 2. Linux ALSA trailing `<client_id>:<port_id>` numeric suffix (e.g. `20:0`, `128:1`).
    let mut base = collapsed.as_str();
    if let Some((before, last_tok)) = base.rsplit_once(' ')
        && is_alsa_client_port_token(last_tok)
    {
        base = before.trim();
    }

    // 3. Linux ALSA duplicated `<client_name>:<client_name> <port_label>` prefix.
    if let Some((prefix, rest)) = base.split_once(':') {
        let p = prefix.trim();
        let r = rest.trim();
        if !p.is_empty() && r.to_ascii_lowercase().starts_with(&p.to_ascii_lowercase()) {
            return r.to_string();
        }
    }

    base.to_string()
}

/// Read-only snapshot of an instrument's multi-cable DIN bindings inside [`MidiPortPool`].
#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
pub struct InstrumentPortSnapshot {
    pub inst_id: String,
    pub midi_in_port: Option<String>,
    pub midi_out_port_a: Option<String>,
    pub midi_out_port_b: Option<String>,
    pub normalized_in_port: Option<String>,
    pub normalized_out_port_a: Option<String>,
    pub normalized_out_port_b: Option<String>,
    pub port_b_live: bool,
}

/// Read-only snapshot of a dedicated hardware MIDI controller port binding inside [`MidiPortPool`].
#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
pub struct ControllerPortSnapshot {
    pub controller_id: String,
    pub midi_in_port: Option<String>,
    pub midi_out_port: Option<String>,
    pub normalized_in_port: Option<String>,
    pub normalized_out_port: Option<String>,
    pub online: bool,
}

struct InstrumentPortEntry {
    midi_in_port: Option<String>,
    midi_out_port_a: Option<String>,
    midi_out_port_b: Option<String>,
    out_a_conn: Option<MidiOutputConnection>,
    out_b_conn: Option<MidiOutputConnection>,
    port_a_simulated_live: bool,
    port_b_simulated_live: bool,
    mock_out_a_log: Vec<Vec<u8>>,
    mock_out_b_log: Vec<Vec<u8>>,
}

struct ControllerPortEntry {
    midi_in_port: Option<String>,
    midi_out_port: Option<String>,
    in_conn: Option<MidiInputConnection<()>>,
    out_conn: Option<MidiOutputConnection>,
    simulated_live: bool,
    mock_tx_log: Vec<Vec<u8>>,
}

struct MidiPortPoolInner {
    instruments: BTreeMap<String, InstrumentPortEntry>,
    controllers: BTreeMap<String, ControllerPortEntry>,
    controller_rx_taps: Vec<std_mpsc::Sender<(String, Vec<u8>, u64)>>,
}

/// Multi-port hardware DIN & dedicated controller pool built atop [`MidiBridge`].
///
/// - Preserves 100% existing [`MidiBridge`] single-port & mock-DIN behavior for `Port A`.
/// - Adds optional secondary `Port B` (`midi_out_port_b`) routing for 32-part instruments
///   (`Parts 1..=16 -> Port A`, `Parts 17..=32 -> Port B`).
/// - Manages dedicated bidirectional `ControllerPort` connections (with ALSA & WinMM port-name
///   normalization) for hardware knob/encoder surfaces and LED-ring feedback.
/// - Uses a lock-free `mpsc::Sender` inside OS MIDI RT callbacks (`0` `Mutex::lock()` calls on
///   CoreMIDI/ALSA RT threads) and drops old connections outside `self.inner.lock()`.
#[derive(Clone)]
pub struct MidiPortPool {
    primary: MidiBridge,
    inner: Arc<Mutex<MidiPortPoolInner>>,
    ctrl_event_tx: std_mpsc::Sender<(String, Vec<u8>, u64)>,
}

fn select_normalized_port_index(
    raw_names: &[String],
    exclude_virtual: &str,
    preferred: &str,
) -> Option<usize> {
    let want_norm = normalize_midi_port_name(preferred).to_ascii_lowercase();
    let want_raw = preferred.trim().to_ascii_lowercase();
    for (idx, raw_name) in raw_names.iter().enumerate() {
        if !exclude_virtual.is_empty() && raw_name.contains(exclude_virtual) {
            continue;
        }
        let norm_lower = normalize_midi_port_name(raw_name).to_ascii_lowercase();
        let raw_lower = raw_name.to_ascii_lowercase();
        if (!want_norm.is_empty() && norm_lower.contains(&want_norm))
            || (!want_raw.is_empty() && raw_lower.contains(&want_raw))
        {
            return Some(idx);
        }
    }
    None
}

fn open_named_midi_output(
    exclude_virtual: &str,
    preferred: &str,
) -> (Option<String>, Option<MidiOutputConnection>) {
    let Ok(midi_out) = MidiOutput::new("PatchScreen Pool Out") else {
        return (None, None);
    };
    let ports = midi_out.ports();
    let names: Vec<String> = ports
        .iter()
        .map(|p| midi_out.port_name(p).unwrap_or_default())
        .collect();
    if let Some(idx) = select_normalized_port_index(&names, exclude_virtual, preferred) {
        let chosen_name = names[idx].clone();
        if let Ok(conn) = midi_out.connect(&ports[idx], "patchscreen-pool-out") {
            return (Some(chosen_name), Some(conn));
        }
    }
    (None, None)
}

fn open_named_midi_input(
    exclude_virtual: &str,
    preferred: &str,
    controller_id: String,
    ctrl_event_tx: std_mpsc::Sender<(String, Vec<u8>, u64)>,
) -> (Option<String>, Option<MidiInputConnection<()>>) {
    let Ok(mut midi_in) = MidiInput::new("PatchScreen Controller In") else {
        return (None, None);
    };
    midi_in.ignore(Ignore::None);
    let ports = midi_in.ports();
    let names: Vec<String> = ports
        .iter()
        .map(|p| midi_in.port_name(p).unwrap_or_default())
        .collect();
    if let Some(idx) = select_normalized_port_index(&names, exclude_virtual, preferred) {
        let chosen_name = names[idx].clone();
        if let Ok(conn) = midi_in.connect(
            &ports[idx],
            "patchscreen-ctrl-in",
            move |_, bytes, _| {
                // Strictly lock-free send on OS CoreMIDI / ALSA RT thread (zero Mutex::lock!).
                let _ = ctrl_event_tx.send((controller_id.clone(), bytes.to_vec(), now_epoch_ms()));
            },
            (),
        ) {
            return (Some(chosen_name), Some(conn));
        }
    }
    (None, None)
}

impl MidiPortPool {
    pub fn new(primary: MidiBridge) -> Self {
        let inner = Arc::new(Mutex::new(MidiPortPoolInner {
            instruments: BTreeMap::new(),
            controllers: BTreeMap::new(),
            controller_rx_taps: Vec::new(),
        }));
        let (ctrl_event_tx, ctrl_event_rx) = std_mpsc::channel::<(String, Vec<u8>, u64)>();
        let inner_for_dispatch = Arc::clone(&inner);
        let _ = std::thread::Builder::new()
            .name("patchscreen-ctrl-rx-fanout".into())
            .spawn(move || {
                while let Ok(ev) = ctrl_event_rx.recv() {
                    let mut guard = lock_unpoisoned(&inner_for_dispatch);
                    guard
                        .controller_rx_taps
                        .retain(|tx| tx.send(ev.clone()).is_ok());
                }
            });
        Self {
            primary,
            inner,
            ctrl_event_tx,
        }
    }

    pub fn mock(virtual_port_name: impl Into<String>) -> Self {
        Self::new(MidiBridge::mock(virtual_port_name))
    }

    pub fn primary_bridge(&self) -> &MidiBridge {
        &self.primary
    }

    /// Configures per-instrument DIN ports including optional secondary `Port B` (`midi_out_port_b`)
    /// for 32-channel instruments (`Parts 17..=32`).
    pub fn configure_instrument_ports(
        &self,
        inst_id: &str,
        midi_in: Option<&str>,
        midi_out_a: Option<&str>,
        midi_out_b: Option<&str>,
    ) -> InstrumentPortSnapshot {
        let clean_in = midi_in
            .map(str::trim)
            .filter(|s| !s.is_empty())
            .map(str::to_string);
        let clean_out_a = midi_out_a
            .map(str::trim)
            .filter(|s| !s.is_empty())
            .map(str::to_string);
        let clean_out_b = midi_out_b
            .map(str::trim)
            .filter(|s| !s.is_empty())
            .map(str::to_string);

        // Extract and drop any previous OS connections OUTSIDE `self.inner.lock()`.
        let (old_a, old_b) = {
            let mut guard = lock_unpoisoned(&self.inner);
            if let Some(entry) = guard.instruments.get_mut(inst_id) {
                (entry.out_a_conn.take(), entry.out_b_conn.take())
            } else {
                (None, None)
            }
        };
        drop(old_a);
        drop(old_b);

        let allow_hw = self.primary.is_hw_access_enabled();
        let has_os = self.primary.has_os_midi();
        let (_, sim_outputs) = if allow_hw && !has_os {
            self.primary.list_available_ports()
        } else {
            (Vec::new(), Vec::new())
        };
        let primary_out_name = self.primary.hardware_out_port();

        let (resolved_a_name, out_a_conn, port_a_sim_live) = match (&clean_out_a, allow_hw, has_os)
        {
            (Some(pref_a), true, true) => {
                // If primary bridge already owns this exact port, reuse primary rather than double-opening.
                let same_as_primary = primary_out_name.as_deref().is_some_and(|p| {
                    normalize_midi_port_name(p)
                        .eq_ignore_ascii_case(&normalize_midi_port_name(pref_a))
                        || p.eq_ignore_ascii_case(pref_a)
                });
                if same_as_primary {
                    (primary_out_name.clone(), None, false)
                } else {
                    let (actual_name, conn) =
                        open_named_midi_output(&self.primary.virtual_port_name, pref_a);
                    (actual_name.or_else(|| Some(pref_a.clone())), conn, false)
                }
            }
            (Some(pref_a), true, false) => {
                let matched = select_normalized_port_index(
                    &sim_outputs,
                    &self.primary.virtual_port_name,
                    pref_a,
                )
                .map(|idx| sim_outputs[idx].clone());
                let sim_live = matched.is_some();
                (matched.or_else(|| Some(pref_a.clone())), None, sim_live)
            }
            (Some(pref_a), false, _) => (Some(pref_a.clone()), None, false),
            (None, _, _) => (None, None, false),
        };

        let (resolved_b_name, out_b_conn, port_b_sim_live) = match (&clean_out_b, allow_hw, has_os)
        {
            (Some(pref_b), true, true) => {
                let (actual_name, conn) =
                    open_named_midi_output(&self.primary.virtual_port_name, pref_b);
                (actual_name.or_else(|| Some(pref_b.clone())), conn, false)
            }
            (Some(pref_b), true, false) => {
                let matched = select_normalized_port_index(
                    &sim_outputs,
                    &self.primary.virtual_port_name,
                    pref_b,
                )
                .map(|idx| sim_outputs[idx].clone());
                let sim_live = matched.is_some();
                (matched.or_else(|| Some(pref_b.clone())), None, sim_live)
            }
            (Some(pref_b), false, _) => (Some(pref_b.clone()), None, false),
            (None, _, _) => (None, None, false),
        };

        let port_b_live = out_b_conn.is_some() || port_b_sim_live;
        let (displaced_a, displaced_b) = {
            let mut guard = lock_unpoisoned(&self.inner);
            let entry = guard
                .instruments
                .entry(inst_id.to_string())
                .or_insert_with(|| InstrumentPortEntry {
                    midi_in_port: None,
                    midi_out_port_a: None,
                    midi_out_port_b: None,
                    out_a_conn: None,
                    out_b_conn: None,
                    port_a_simulated_live: false,
                    port_b_simulated_live: false,
                    mock_out_a_log: Vec::new(),
                    mock_out_b_log: Vec::new(),
                });
            entry.midi_in_port = clean_in.clone();
            entry.midi_out_port_a = resolved_a_name.clone();
            entry.midi_out_port_b = resolved_b_name.clone();
            let prev_a = std::mem::replace(&mut entry.out_a_conn, out_a_conn);
            let prev_b = std::mem::replace(&mut entry.out_b_conn, out_b_conn);
            entry.port_a_simulated_live = port_a_sim_live;
            entry.port_b_simulated_live = port_b_sim_live;
            (prev_a, prev_b)
        };
        // Never drop displaced OS connections while holding `self.inner.lock()`.
        drop(displaced_a);
        drop(displaced_b);

        InstrumentPortSnapshot {
            inst_id: inst_id.to_string(),
            normalized_in_port: clean_in.as_deref().map(normalize_midi_port_name),
            normalized_out_port_a: resolved_a_name.as_deref().map(normalize_midi_port_name),
            normalized_out_port_b: resolved_b_name.as_deref().map(normalize_midi_port_name),
            midi_in_port: clean_in,
            midi_out_port_a: resolved_a_name,
            midi_out_port_b: resolved_b_name,
            port_b_live,
        }
    }

    /// Returns the normalized explicit `midi_in_port` configured specifically for `inst_id`
    /// (`None` when the instrument shares the default primary `MidiBridge` input).
    pub fn explicit_normalized_in_port(&self, inst_id: &str) -> Option<String> {
        let guard = lock_unpoisoned(&self.inner);
        guard
            .instruments
            .get(inst_id)
            .and_then(|e| e.midi_in_port.as_deref())
            .map(normalize_midi_port_name)
            .filter(|s| !s.is_empty())
    }

    pub fn instrument_ports(&self, inst_id: &str) -> InstrumentPortSnapshot {
        let primary_in = self.primary.hardware_in_port();
        let primary_out = self.primary.hardware_out_port();
        let guard = lock_unpoisoned(&self.inner);
        if let Some(entry) = guard.instruments.get(inst_id) {
            let in_p = entry.midi_in_port.clone().or(primary_in);
            let out_a = entry.midi_out_port_a.clone().or(primary_out);
            let out_b = entry.midi_out_port_b.clone();
            return InstrumentPortSnapshot {
                inst_id: inst_id.to_string(),
                normalized_in_port: in_p.as_deref().map(normalize_midi_port_name),
                normalized_out_port_a: out_a.as_deref().map(normalize_midi_port_name),
                normalized_out_port_b: out_b.as_deref().map(normalize_midi_port_name),
                midi_in_port: in_p,
                midi_out_port_a: out_a,
                midi_out_port_b: out_b,
                port_b_live: entry.out_b_conn.is_some() || entry.port_b_simulated_live,
            };
        }
        InstrumentPortSnapshot {
            inst_id: inst_id.to_string(),
            normalized_in_port: primary_in.as_deref().map(normalize_midi_port_name),
            normalized_out_port_a: primary_out.as_deref().map(normalize_midi_port_name),
            normalized_out_port_b: None,
            midi_in_port: primary_in,
            midi_out_port_a: primary_out,
            midi_out_port_b: None,
            port_b_live: false,
        }
    }

    /// Returns whether `port` (`Port A` or `Port B`) is ready to accept outbound MIDI for `inst_id`
    /// (`true` in `--no-midi` mock mode; requires an active hardware/simulated output in live mode).
    pub fn has_output_for(&self, inst_id: &str, port: MidiCablePort) -> bool {
        if !self.primary.is_hw_access_enabled() {
            return true;
        }
        match port {
            MidiCablePort::A => {
                if self.primary.hardware_out_port().is_some() {
                    return true;
                }
                let guard = lock_unpoisoned(&self.inner);
                guard
                    .instruments
                    .get(inst_id)
                    .is_some_and(|e| e.out_a_conn.is_some() || e.port_a_simulated_live)
            }
            MidiCablePort::B => self.instrument_ports(inst_id).port_b_live,
        }
    }

    /// Sends raw MIDI bytes to `Port A` or `Port B` for `inst_id`.
    ///
    /// - `Port A` transmits via per-instrument `out_a_conn` (when distinct) or primary [`MidiBridge`].
    /// - `Port B` transmits strictly via `out_b_conn` (or `mock_out_b_log` in `--no-midi` mock mode),
    ///   NEVER silently falling back to `Port A`! Returns `false` if `Port B` is unbound in live mode.
    pub fn send_instrument_port(&self, inst_id: &str, port: MidiCablePort, bytes: &[u8]) -> bool {
        if bytes.is_empty() {
            return true;
        }
        let allow_hw = self.primary.is_hw_access_enabled();
        let primary_out = self.primary.hardware_out_port();
        let mut forward_to_primary = false;
        let mut delivered = false;

        {
            let mut guard = lock_unpoisoned(&self.inner);
            let entry = guard
                .instruments
                .entry(inst_id.to_string())
                .or_insert_with(|| InstrumentPortEntry {
                    midi_in_port: None,
                    midi_out_port_a: None,
                    midi_out_port_b: None,
                    out_a_conn: None,
                    out_b_conn: None,
                    port_a_simulated_live: false,
                    port_b_simulated_live: false,
                    mock_out_a_log: Vec::new(),
                    mock_out_b_log: Vec::new(),
                });
            match port {
                MidiCablePort::A => {
                    if entry.mock_out_a_log.len() >= 1024 {
                        entry.mock_out_a_log.remove(0);
                    }
                    entry.mock_out_a_log.push(bytes.to_vec());
                    if let Some(conn_a) = entry.out_a_conn.as_mut() {
                        let _ = conn_a.send(bytes);
                        delivered = true;
                    } else if entry.port_a_simulated_live && entry.midi_out_port_a != primary_out {
                        delivered = true;
                    } else if !allow_hw || primary_out.is_some() {
                        forward_to_primary = true;
                        delivered = true;
                    }
                }
                MidiCablePort::B => {
                    if let Some(conn_b) = entry.out_b_conn.as_mut() {
                        if entry.mock_out_b_log.len() >= 1024 {
                            entry.mock_out_b_log.remove(0);
                        }
                        entry.mock_out_b_log.push(bytes.to_vec());
                        let _ = conn_b.send(bytes);
                        delivered = true;
                    } else if entry.port_b_simulated_live || !allow_hw {
                        if entry.mock_out_b_log.len() >= 1024 {
                            entry.mock_out_b_log.remove(0);
                        }
                        entry.mock_out_b_log.push(bytes.to_vec());
                        delivered = true;
                    }
                }
            }
        }

        if forward_to_primary {
            self.primary.send_din_out(bytes);
        }
        delivered
    }

    /// Routes a message for 1-based `part` (`1..=16 -> Port A`, `17..=32 -> Port B`) and returns the cable used.
    pub fn send_instrument_part(&self, inst_id: &str, part: u8, bytes: &[u8]) -> MidiCablePort {
        let (port, _) = MidiCablePort::for_part(part);
        let _ = self.send_instrument_port(inst_id, port, bytes);
        port
    }

    pub fn mock_instrument_out_log(&self, inst_id: &str, port: MidiCablePort) -> Vec<Vec<u8>> {
        let guard = lock_unpoisoned(&self.inner);
        guard
            .instruments
            .get(inst_id)
            .map(|e| match port {
                MidiCablePort::A => e.mock_out_a_log.clone(),
                MidiCablePort::B => e.mock_out_b_log.clone(),
            })
            .unwrap_or_default()
    }

    /// Registers or rebinds a dedicated hardware MIDI controller port pair (`In` + optional LED-ring `Out`).
    pub fn register_controller_port(
        &self,
        controller_id: &str,
        preferred_in: Option<&str>,
        preferred_out: Option<&str>,
    ) -> ControllerPortSnapshot {
        let clean_in = preferred_in
            .map(str::trim)
            .filter(|s| !s.is_empty())
            .map(str::to_string);
        let clean_out = preferred_out
            .map(str::trim)
            .filter(|s| !s.is_empty())
            .map(str::to_string);

        // Extract and drop old OS connections OUTSIDE `self.inner.lock()` to eliminate RT callback deadlock!
        let (old_in, old_out) = {
            let mut guard = lock_unpoisoned(&self.inner);
            if let Some(existing) = guard.controllers.get_mut(controller_id) {
                (existing.in_conn.take(), existing.out_conn.take())
            } else {
                (None, None)
            }
        };
        drop(old_in);
        drop(old_out);

        let allow_hw = self.primary.is_hw_access_enabled();
        let has_os = self.primary.has_os_midi();
        let (sim_inputs, sim_outputs) = if allow_hw && !has_os {
            self.primary.list_available_ports()
        } else {
            (Vec::new(), Vec::new())
        };

        let mut sim_in_live = false;
        let mut sim_out_live = false;
        let (resolved_in, in_conn) = match (&clean_in, allow_hw, has_os) {
            (Some(pref), true, true) => {
                let (actual, conn) = open_named_midi_input(
                    &self.primary.virtual_port_name,
                    pref,
                    controller_id.to_string(),
                    self.ctrl_event_tx.clone(),
                );
                (actual.or_else(|| Some(pref.clone())), conn)
            }
            (Some(pref), true, false) => {
                let matched =
                    select_normalized_port_index(&sim_inputs, &self.primary.virtual_port_name, pref)
                        .map(|idx| sim_inputs[idx].clone());
                sim_in_live = matched.is_some();
                (matched.or_else(|| Some(pref.clone())), None)
            }
            (Some(pref), false, _) => (Some(pref.clone()), None),
            (None, _, _) => (None, None),
        };
        let (resolved_out, out_conn) = match (&clean_out, allow_hw, has_os) {
            (Some(pref), true, true) => {
                let (actual, conn) = open_named_midi_output(&self.primary.virtual_port_name, pref);
                (actual.or_else(|| Some(pref.clone())), conn)
            }
            (Some(pref), true, false) => {
                let matched = select_normalized_port_index(
                    &sim_outputs,
                    &self.primary.virtual_port_name,
                    pref,
                )
                .map(|idx| sim_outputs[idx].clone());
                sim_out_live = matched.is_some();
                (matched.or_else(|| Some(pref.clone())), None)
            }
            (Some(pref), false, _) => (Some(pref.clone()), None),
            (None, _, _) => (None, None),
        };

        let sim_live = sim_in_live || sim_out_live;
        let online = if allow_hw {
            in_conn.is_some() || out_conn.is_some() || sim_live
        } else {
            resolved_in.is_some() || resolved_out.is_some()
        };

        let displaced = {
            let mut guard = lock_unpoisoned(&self.inner);
            guard.controllers.insert(
                controller_id.to_string(),
                ControllerPortEntry {
                    midi_in_port: resolved_in.clone(),
                    midi_out_port: resolved_out.clone(),
                    in_conn,
                    out_conn,
                    simulated_live: sim_live,
                    mock_tx_log: Vec::new(),
                },
            )
        };
        // Never drop displaced OS connections while holding `self.inner.lock()`.
        drop(displaced);

        ControllerPortSnapshot {
            controller_id: controller_id.to_string(),
            normalized_in_port: resolved_in.as_deref().map(normalize_midi_port_name),
            normalized_out_port: resolved_out.as_deref().map(normalize_midi_port_name),
            midi_in_port: resolved_in,
            midi_out_port: resolved_out,
            online,
        }
    }

    pub fn remove_controller_port(&self, controller_id: &str) -> bool {
        let removed = lock_unpoisoned(&self.inner).controllers.remove(controller_id);
        let existed = removed.is_some();
        // Drop OS midir connections outside `self.inner.lock()`.
        drop(removed);
        existed
    }

    pub fn list_controller_ports(&self) -> Vec<ControllerPortSnapshot> {
        let allow_hw = self.primary.is_hw_access_enabled();
        let guard = lock_unpoisoned(&self.inner);
        guard
            .controllers
            .iter()
            .map(|(cid, entry)| {
                let online = if allow_hw {
                    entry.in_conn.is_some() || entry.out_conn.is_some() || entry.simulated_live
                } else {
                    entry.midi_in_port.is_some() || entry.midi_out_port.is_some()
                };
                ControllerPortSnapshot {
                    controller_id: cid.clone(),
                    normalized_in_port: entry.midi_in_port.as_deref().map(normalize_midi_port_name),
                    normalized_out_port: entry.midi_out_port.as_deref().map(normalize_midi_port_name),
                    midi_in_port: entry.midi_in_port.clone(),
                    midi_out_port: entry.midi_out_port.clone(),
                    online,
                }
            })
            .collect()
    }

    /// Subscribes to raw `(controller_id, bytes, ts_ms)` packets arriving on dedicated controller inputs.
    pub fn subscribe_controller_rx(&self) -> std_mpsc::Receiver<(String, Vec<u8>, u64)> {
        let (tx, rx) = std_mpsc::channel();
        lock_unpoisoned(&self.inner).controller_rx_taps.push(tx);
        rx
    }

    /// Sends LED-ring / motorized feedback bytes to a registered controller's MIDI Out port.
    pub fn send_controller_feedback(&self, controller_id: &str, bytes: &[u8]) -> bool {
        if bytes.is_empty() {
            return false;
        }
        let mut guard = lock_unpoisoned(&self.inner);
        let Some(entry) = guard.controllers.get_mut(controller_id) else {
            return false;
        };
        if let Some(conn) = entry.out_conn.as_mut() {
            let _ = conn.send(bytes);
        }
        if entry.mock_tx_log.len() >= 1024 {
            entry.mock_tx_log.remove(0);
        }
        entry.mock_tx_log.push(bytes.to_vec());
        true
    }

    pub fn mock_controller_out_log(&self, controller_id: &str) -> Vec<Vec<u8>> {
        let guard = lock_unpoisoned(&self.inner);
        guard
            .controllers
            .get(controller_id)
            .map(|e| e.mock_tx_log.clone())
            .unwrap_or_default()
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn strips_emu_sysex_from_virtual_out_and_echoes_notes_when_auto() {
        let bridge = MidiBridge::mock(DEFAULT_VIRTUAL_PORT_NAME);
        // 1. E-MU SysEx arrives on DIN In -> MUST be stripped from Virtual MIDI Out & NOT echoed.
        let emu = [0xF0, 0x18, 0x0F, 0x00, 0x55, 0x01, 0x02, 0x04, 0x08, 0x05, 0x00, 0xF7];
        let res = bridge.process_din_in(&emu, 100);
        assert_eq!(res.len(), 1);
        assert!(res[0].1.stripped_emu_sysex);
        assert!(bridge.mock_daw_out_log().is_empty());
        assert!(bridge.mock_din_out_log().is_empty());
        assert_eq!(bridge.emu_sysex_stripped_count(), 1);

        // 2. Note On arrives while no DAW is active -> forwarded to Virtual Out AND echoed via soft_thru.
        let note = [0x90, 60, 100];
        let res2 = bridge.process_din_in(&note, 200);
        assert_eq!(res2.len(), 1);
        assert_eq!(bridge.mock_daw_out_log(), vec![note.to_vec()]);
        assert_eq!(bridge.mock_din_out_log(), vec![note.to_vec()]);

        // 3. Connect DAW bridge -> auto soft_thru suppresses local echo (prevents doubled notes).
        bridge.set_daw_bridge_connected(true);
        let note2 = [0x90, 64, 90];
        bridge.process_din_in(&note2, 300);
        assert_eq!(bridge.mock_daw_out_log().len(), 2);
        assert_eq!(bridge.mock_din_out_log().len(), 1);
    }

    #[test]
    fn stream_parser_handles_running_status_interleaved_realtime_common_and_sysex() {
        let mut parser = MidiStreamParser::new();

        // Interleaved 0xF8 inside a CC + subsequent Running Status pair.
        assert_eq!(
            parser.feed(&[0xB1, 71, 0xF8, 88, 74, 100]),
            vec![vec![0xF8], vec![0xB1, 71, 88], vec![0xB1, 74, 100]]
        );

        // 2-byte Program Change + Running Status.
        assert_eq!(
            parser.feed(&[0xC0, 12, 13]),
            vec![vec![0xC0, 12], vec![0xC0, 13]]
        );

        // System Common clears Running Status.
        assert_eq!(parser.feed(&[0xF2, 1, 2]), vec![vec![0xF2, 1, 2]]);
        assert_eq!(parser.feed(&[14]), Vec::<Vec<u8>>::new()); // orphan after F2
        assert_eq!(parser.feed(&[0xF6]), vec![vec![0xF6]]);

        // Chunked SysEx with interleaved 0xF8 clock.
        assert_eq!(parser.feed(&[0xF0, 0x18, 0xF8, 0x0F]), vec![vec![0xF8]]);
        assert_eq!(
            parser.feed(&[0x00, 0x55, 0xF7]),
            vec![vec![0xF0, 0x18, 0x0F, 0x00, 0x55, 0xF7]]
        );
    }

    #[test]
    fn select_port_prefers_hardware_over_iac_and_midi_through() {
        let ports = vec![
            "PatchScreen XL-7".to_string(),
            "IAC Driver Bus 1".to_string(),
            "Midi Through Port-0".to_string(),
            "UM-ONE".to_string(),
        ];
        assert_eq!(select_port_index(&ports, "PatchScreen XL-7", None), Some(3));
        assert_eq!(select_port_index(&ports, "PatchScreen XL-7", Some("iac")), Some(1));

        let loopback_only = vec!["IAC Driver Bus 1".to_string()];
        assert_eq!(select_port_index(&loopback_only, "PatchScreen XL-7", None), Some(0));
    }

    #[test]
    fn live_din_transport_drains_stale_frames_and_retries_device_inquiry() {
        let bridge = MidiBridge::live_loopback_for_test("PatchScreen XL-7", "Mock DIN In", "Mock DIN Out");
        let mut transport = LiveDinTransport::with_timeout(
            bridge.clone(),
            Duration::from_millis(80),
            1,
        );

        // Inject a stale unrelated SysEx frame before the ping request; it must be drained cleanly.
        bridge.process_din_in(&[0xF0, 0x7D, 0x00, 0x99, 0xF7], 10);

        // Let attempt 0 time out (80 ms), then inject valid Device Inquiry reply during attempt 1 retry.
        let responder = bridge.clone();
        let worker = std::thread::spawn(move || {
            std::thread::sleep(Duration::from_millis(105));
            responder.process_din_in(
                &[0xF0, 0x7E, 0x00, 0x06, 0x02, 0x18, 0x04, 0x00, 0x03, 0x00, 0x31, 0x30, 0x30, 0x30, 0xF7],
                120,
            );
        });

        let reply = transport.ping_device_inquiry(0x00).expect("retry should succeed");
        worker.join().unwrap();
        assert_eq!(reply[0], 0xF0);
        assert_eq!(reply[1], 0x7E);
        assert_eq!(reply[4], 0x02);
        // Attempt 0 + Attempt 1 both transmitted Universal Device Inquiry.
        let sent = bridge.mock_din_out_log();
        assert_eq!(sent.len(), 2);
        assert_eq!(sent[0], vec![0xF0, 0x7E, 0x00, 0x06, 0x01, 0xF7]);
        assert_eq!(sent[1], vec![0xF0, 0x7E, 0x00, 0x06, 0x01, 0xF7]);
    }

    #[test]
    fn midi_port_pool_normalizes_alsa_and_winmm_names_and_routes_32_parts_and_controllers() {
        // ALSA client:port suffix & duplicated client prefix normalization
        assert_eq!(
            normalize_midi_port_name("E-MU XMidi2X2:E-MU XMidi2X2 MIDI 1 20:0"),
            "E-MU XMidi2X2 MIDI 1"
        );
        assert_eq!(
            normalize_midi_port_name("E-MU XMidi2X2:E-MU XMidi2X2 MIDI 2 20:1"),
            "E-MU XMidi2X2 MIDI 2"
        );
        assert_eq!(
            normalize_midi_port_name("Midi Fighter Twister:Midi Fighter Twister MIDI 1 128:0"),
            "Midi Fighter Twister MIDI 1"
        );
        // Windows WinMM MIDIIN2 / MIDIOUT2 normalization
        assert_eq!(
            normalize_midi_port_name("MIDIOUT2 (E-MU XMidi2X2)"),
            "E-MU XMidi2X2 Port 2"
        );
        assert_eq!(
            normalize_midi_port_name("MIDIIN2 (Midi Fighter Twister)"),
            "Midi Fighter Twister Port 2"
        );
        assert_eq!(
            normalize_midi_port_name("MIDIOUT (UM-ONE)"),
            "UM-ONE Port 1"
        );

        // Part -> Cable & channel mapping (Parts 1..16 -> Port A, Parts 17..32 -> Port B)
        assert_eq!(MidiCablePort::for_part(1), (MidiCablePort::A, 0));
        assert_eq!(MidiCablePort::for_part(16), (MidiCablePort::A, 15));
        assert_eq!(MidiCablePort::for_part(17), (MidiCablePort::B, 0));
        assert_eq!(MidiCablePort::for_part(32), (MidiCablePort::B, 15));

        let pool = MidiPortPool::mock(DEFAULT_VIRTUAL_PORT_NAME);
        let snap = pool.configure_instrument_ports(
            "p2000",
            Some("E-MU XMidi2X2:E-MU XMidi2X2 MIDI 1 20:0"),
            Some("E-MU XMidi2X2:E-MU XMidi2X2 MIDI 1 20:0"),
            Some("MIDIOUT2 (E-MU XMidi2X2)"),
        );
        assert_eq!(
            snap.normalized_out_port_a.as_deref(),
            Some("E-MU XMidi2X2 MIDI 1")
        );
        assert_eq!(
            snap.normalized_out_port_b.as_deref(),
            Some("E-MU XMidi2X2 Port 2")
        );

        assert_eq!(
            pool.send_instrument_part("p2000", 1, &[0xB0, 7, 100]),
            MidiCablePort::A
        );
        assert_eq!(
            pool.send_instrument_part("p2000", 17, &[0xB0, 7, 90]),
            MidiCablePort::B
        );
        assert_eq!(
            pool.send_instrument_part("p2000", 32, &[0xBF, 10, 64]),
            MidiCablePort::B
        );

        assert_eq!(
            pool.mock_instrument_out_log("p2000", MidiCablePort::A),
            vec![vec![0xB0, 7, 100]]
        );
        assert_eq!(
            pool.mock_instrument_out_log("p2000", MidiCablePort::B),
            vec![vec![0xB0, 7, 90], vec![0xBF, 10, 64]]
        );

        // Dedicated ControllerPort registration & bidirectional LED-ring feedback
        let ctrl = pool.register_controller_port(
            "mft-main",
            Some("Midi Fighter Twister:Midi Fighter Twister MIDI 1 28:0"),
            Some("MIDIOUT2 (Midi Fighter Twister)"),
        );
        assert!(ctrl.online);
        assert_eq!(
            ctrl.normalized_in_port.as_deref(),
            Some("Midi Fighter Twister MIDI 1")
        );
        assert_eq!(
            ctrl.normalized_out_port.as_deref(),
            Some("Midi Fighter Twister Port 2")
        );
        assert_eq!(pool.list_controller_ports().len(), 1);
        assert!(pool.send_controller_feedback("mft-main", &[0xB0, 0, 64]));
        assert_eq!(
            pool.mock_controller_out_log("mft-main"),
            vec![vec![0xB0, 0, 64]]
        );
        assert!(pool.remove_controller_port("mft-main"));
        assert!(pool.list_controller_ports().is_empty());
    }

    #[test]
    fn live_din_transport_drop_removes_sysex_tap_and_caps_closed_loop_waits() {
        let bridge =
            MidiBridge::live_loopback_for_test("PatchScreen XL-7", "Mock DIN In", "Mock DIN Out");
        assert_eq!(bridge.sysex_tap_count(), 0);
        {
            let _t = LiveDinTransport::with_timeout(bridge.clone(), Duration::from_millis(20), 0);
            assert_eq!(bridge.sysex_tap_count(), 1);
        }
        assert_eq!(
            bridge.sysex_tap_count(),
            0,
            "dropping LiveDinTransport must unsubscribe sysex tap immediately"
        );

        // Verify closed-loop write_dump terminates on WAIT storm instead of looping forever.
        let xl7_path = std::path::Path::new(env!("CARGO_MANIFEST_DIR"))
            .parent()
            .unwrap()
            .parent()
            .unwrap()
            .join("profiles/emu_xl7.synth.yaml");
        let profile = Profile::load_from_path(&xl7_path).expect("xl7 profile");
        let storage = profile.storage.as_ref().expect("xl7 storage");
        let bank = storage
            .banks
            .iter()
            .find(|b| b.writable)
            .expect("writable bank");
        let slot = (bank.slot_start..=bank.slot_end)
            .find(|&s| bank.is_slot_writable(s))
            .expect("writable slot");
        let wait_code = storage
            .transfer
            .closed_loop
            .expect("xl7 closed_loop")
            .wait;

        let mut transport =
            LiveDinTransport::with_timeout(bridge.clone(), Duration::from_millis(80), 0);
        let responder = bridge.clone();
        let worker = std::thread::spawn(move || {
            for i in 0..(MAX_CLOSED_LOOP_WAITS + 5) {
                std::thread::sleep(Duration::from_millis(2));
                responder.process_din_in(
                    &[0xF0, 0x18, 0x0F, 0x00, 0x55, wait_code, 0xF7],
                    100 + i as u64,
                );
            }
        });
        let dummy_frame = vec![0xF0, 0x18, 0x0F, 0x00, 0x55, 0x10, 0x01, 0xF7];
        let err = transport
            .write_dump(&profile, 0, bank, slot, &[dummy_frame])
            .expect_err("WAIT storm must fail instead of looping forever");
        worker.join().unwrap();
        assert!(
            err.to_string().contains("WAIT"),
            "unexpected error for WAIT storm: {err}"
        );
    }
}
