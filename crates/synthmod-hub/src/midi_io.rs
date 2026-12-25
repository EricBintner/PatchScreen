//! `midir` v0.11.2 hardware DIN & `"SynthMod XL-7"` virtual CoreMIDI/ALSA port bridge.
//!
//! - Always calls `input.ignore(Ignore::None)` so SysEx & clock bytes are never dropped.
//! - Creates the bidirectional `"SynthMod XL-7"` virtual port pair on Unix (`midir::ext`).
//! - Strips E-MU `F0 18 0F ... F7` SysEx before forwarding to the DAW-facing Virtual MIDI Out
//!   via `synthmod_engine::SoftThruRouter`.
//! - Gracefully runs in mock-DIN mode if no physical MIDI interface is attached or `--no-midi`
//!   is passed.

use std::sync::{Arc, Mutex, mpsc as std_mpsc};
use std::time::{Duration, Instant};

use midir::{Ignore, MidiInput, MidiInputConnection, MidiOutput, MidiOutputConnection};
use synthmod_core::profile::{FrameToken, Profile};
use synthmod_core::storage::{PostWriteAction, StorageBank, TransferKind};
use synthmod_engine::{
    AssembledEvent, DinRouteResult, EngineError, HwTransport, SoftThruMode, SoftThruRouter,
    SysexAssembler, build_unlock_footer,
};
use tokio::sync::mpsc;

pub const DEFAULT_VIRTUAL_PORT_NAME: &str = "SynthMod XL-7";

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
    if let Ok(midi_in) = MidiInput::new("SynthMod Port Scan In") {
        for p in midi_in.ports() {
            let name = midi_in.port_name(&p).unwrap_or_default();
            if exclude_virtual.is_empty() || !name.contains(exclude_virtual) {
                inputs.push(name);
            }
        }
    }
    let mut outputs = Vec::new();
    if let Ok(midi_out) = MidiOutput::new("SynthMod Port Scan Out") {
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

    // 1. Optional physical DIN In (Ignore::None so SysEx is never dropped!)
    if let Ok(mut midi_in) = MidiInput::new("SynthMod Hub DIN In") {
        midi_in.ignore(Ignore::None);
        let ports = midi_in.ports();
        let names: Vec<String> = ports
            .iter()
            .map(|p| midi_in.port_name(p).unwrap_or_default())
            .collect();
        if let Some(idx) = select_port_index(&names, virtual_port_name, preferred_in) {
            let port = &ports[idx];
            let name = names[idx].clone();
            let tx = rx_tx.clone();
            if let Ok(conn) = midi_in.connect(
                port,
                "synthmod-din-in",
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
    if let Ok(midi_out) = MidiOutput::new("SynthMod Hub DIN Out") {
        let ports = midi_out.ports();
        let names: Vec<String> = ports
            .iter()
            .map(|p| midi_out.port_name(p).unwrap_or_default())
            .collect();
        if let Some(idx) = select_port_index(&names, virtual_port_name, preferred_out) {
            let port = &ports[idx];
            let name = names[idx].clone();
            if let Ok(conn) = midi_out.connect(port, "synthmod-din-out") {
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
    /// Captured outbound packets (used in mock-DIN mode and diagnostics).
    mock_din_out_log: Vec<Vec<u8>>,
    mock_daw_out_log: Vec<Vec<u8>>,
    /// Subscribers receiving every complete incoming physical DIN SysEx (`0xF0..0xF7`) frame.
    sysex_taps: Vec<std_mpsc::Sender<Vec<u8>>>,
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
                mock_din_out_log: Vec::new(),
                mock_daw_out_log: Vec::new(),
                sysex_taps: Vec::new(),
            })),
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
                hardware_in_port: Some(in_port.into()),
                hardware_out_port: Some(out_port.into()),
                mock_din_out_log: Vec::new(),
                mock_daw_out_log: Vec::new(),
                sysex_taps: Vec::new(),
            })),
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
                mock_din_out_log: Vec::new(),
                mock_daw_out_log: Vec::new(),
                sysex_taps: Vec::new(),
            })),
            virtual_port_name: virtual_port_name.into(),
        }
    }

    /// Initializes `midir` virtual port pair and optional physical DIN In/Out ports.
    /// Falls back gracefully to mock-DIN mode if OS MIDI subsystem is unavailable.
    pub fn open_or_mock(
        virtual_port_name: &str,
        preferred_in: Option<&str>,
        preferred_out: Option<&str>,
        rx_tx: mpsc::UnboundedSender<MidiRxEvent>,
    ) -> Self {
        let mut virt_in_conn = None;
        let mut virt_out_conn = None;

        // 1. Optional physical DIN In/Out
        let (hw_in_name, hw_in_conn, hw_out_name, hw_out_conn) =
            open_hardware_connections(virtual_port_name, preferred_in, preferred_out, &rx_tx);

        // 2. Bidirectional virtual port pair on Unix (CoreMIDI / ALSA)
        #[cfg(unix)]
        {
            use midir::ext::{VirtualInput, VirtualOutput};

            if let Ok(mut virt_in) = MidiInput::new("SynthMod Virtual In") {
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

            if let Ok(virt_out) = MidiOutput::new("SynthMod Virtual Out")
                && let Ok(conn) = virt_out.create_virtual(virtual_port_name)
            {
                virt_out_conn = Some(conn);
            }
        }

        let mock_mode = hw_out_conn.is_none();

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
                mock_mode,
                hardware_in_port: hw_in_name,
                hardware_out_port: hw_out_name,
                mock_din_out_log: Vec::new(),
                mock_daw_out_log: Vec::new(),
                sysex_taps: Vec::new(),
            })),
            virtual_port_name: virtual_port_name.to_string(),
        }
    }

    pub fn is_mock_mode(&self) -> bool {
        self.inner.lock().map(|g| g.mock_mode).unwrap_or(true)
    }

    pub fn is_hw_access_enabled(&self) -> bool {
        self.inner.lock().map(|g| g.allow_hw_open).unwrap_or(false)
    }

    /// Returns `true` when live (non-mock) mode is active AND both physical DIN In and Out ports are bound.
    pub fn has_bidirectional_din(&self) -> bool {
        self.inner
            .lock()
            .map(|g| !g.mock_mode && g.hardware_in_port.is_some() && g.hardware_out_port.is_some())
            .unwrap_or(false)
    }

    /// Subscribes a synchronous channel tap receiving every assembled physical DIN SysEx (`0xF0..0xF7`) frame.
    pub fn subscribe_sysex_tap(&self) -> std_mpsc::Receiver<Vec<u8>> {
        let (tx, rx) = std_mpsc::channel();
        if let Ok(mut inner) = self.inner.lock() {
            inner.sysex_taps.push(tx);
        }
        rx
    }

    pub fn hardware_in_port(&self) -> Option<String> {
        self.inner
            .lock()
            .ok()
            .and_then(|g| g.hardware_in_port.clone())
    }

    pub fn hardware_out_port(&self) -> Option<String> {
        self.inner
            .lock()
            .ok()
            .and_then(|g| g.hardware_out_port.clone())
    }

    /// Lists available hardware MIDI `(inputs, outputs)` when hardware access is enabled.
    /// Returns empty vectors in mock mode so headless tests never touch OS MIDI subsystems.
    pub fn list_available_ports(&self) -> (Vec<String>, Vec<String>) {
        let allow = self
            .inner
            .lock()
            .map(|g| g.allow_hw_open)
            .unwrap_or(false);
        if !allow {
            return (Vec::new(), Vec::new());
        }
        list_hardware_ports(&self.virtual_port_name)
    }

    /// Hot-rebinds the physical DIN In/Out ports at runtime without restarting the Hub.
    /// Returns `(active_in, active_out, mock_mode)`.
    pub fn rebind_hardware_ports(
        &self,
        preferred_in: Option<&str>,
        preferred_out: Option<&str>,
    ) -> (Option<String>, Option<String>, bool) {
        let Ok(mut inner) = self.inner.lock() else {
            return (None, None, true);
        };
        if !inner.allow_hw_open {
            return (
                inner.hardware_in_port.clone(),
                inner.hardware_out_port.clone(),
                inner.mock_mode,
            );
        }
        let Some(tx) = inner.rx_tx.clone() else {
            return (
                inner.hardware_in_port.clone(),
                inner.hardware_out_port.clone(),
                inner.mock_mode,
            );
        };

        // Drop old OS connections before opening replacements.
        inner.hw_in_conn = None;
        inner.hw_out_conn = None;

        let (hw_in_name, hw_in_conn, hw_out_name, hw_out_conn) =
            open_hardware_connections(&self.virtual_port_name, preferred_in, preferred_out, &tx);

        inner.mock_mode = hw_out_conn.is_none();
        inner.hardware_in_port = hw_in_name;
        inner.hardware_out_port = hw_out_name;
        inner.hw_in_conn = hw_in_conn;
        inner.hw_out_conn = hw_out_conn;

        (
            inner.hardware_in_port.clone(),
            inner.hardware_out_port.clone(),
            inner.mock_mode,
        )
    }

    /// Sends raw wire bytes to the physical DIN Out (or records them in mock log).
    pub fn send_din_out(&self, bytes: &[u8]) {
        if bytes.is_empty() {
            return;
        }
        if let Ok(mut inner) = self.inner.lock() {
            if let Some(conn) = inner.hw_out_conn.as_mut() {
                let _ = conn.send(bytes);
            } else {
                if inner.mock_din_out_log.len() >= 1024 {
                    inner.mock_din_out_log.remove(0);
                }
                inner.mock_din_out_log.push(bytes.to_vec());
            }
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
        let Ok(mut inner) = self.inner.lock() else {
            return results;
        };
        let msgs_to_route = inner.din_parser.feed(raw_bytes);

        for msg in msgs_to_route {
            if msg.first() == Some(&0xF0) && !inner.sysex_taps.is_empty() {
                inner
                    .sysex_taps
                    .retain(|tx| tx.send(msg.clone()).is_ok());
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
        let Ok(mut inner) = self.inner.lock() else {
            return Vec::new();
        };
        if !raw_bytes.is_empty() {
            inner.soft_thru.record_daw_midi_activity(now_ms);
        }
        inner.daw_parser.feed(raw_bytes)
    }

    pub fn set_soft_thru_mode(&self, mode: SoftThruMode) {
        if let Ok(mut inner) = self.inner.lock() {
            inner.soft_thru.set_mode(mode);
        }
    }

    pub fn soft_thru_mode(&self) -> SoftThruMode {
        self.inner
            .lock()
            .map(|i| i.soft_thru.mode)
            .unwrap_or(SoftThruMode::Auto)
    }

    pub fn set_daw_bridge_connected(&self, connected: bool) {
        if let Ok(mut inner) = self.inner.lock() {
            inner.soft_thru.set_daw_bridge_connected(connected);
        }
    }

    pub fn record_daw_midi_activity(&self, now_ms: u64) {
        if let Ok(mut inner) = self.inner.lock() {
            inner.soft_thru.record_daw_midi_activity(now_ms);
        }
    }

    pub fn emu_sysex_stripped_count(&self) -> u64 {
        self.inner
            .lock()
            .map(|i| i.soft_thru.emu_sysex_stripped_count)
            .unwrap_or(0)
    }

    pub fn mock_din_out_log(&self) -> Vec<Vec<u8>> {
        self.inner
            .lock()
            .map(|i| i.mock_din_out_log.clone())
            .unwrap_or_default()
    }

    pub fn mock_daw_out_log(&self) -> Vec<Vec<u8>> {
        self.inner
            .lock()
            .map(|i| i.mock_daw_out_log.clone())
            .unwrap_or_default()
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

/// Single-in-flight physical 5-pin DIN SysEx transport implementing [`HwTransport`].
///
/// Backed by [`MidiBridge`] physical DIN TX and an `mpsc` RX SysEx tap fed by incoming DIN bytes:
/// - Drains stale RX SysEx frames before each request.
/// - Enforces per-frame timeout + `1x` retry (configurable for deterministic unit tests).
/// - Supports Universal Device Inquiry (`F0 7E <dev> 06 01 F7`), fast name queries, single-packet,
///   bank-container, multi-block addressed (`RQ1`/`DT1`), and closed-loop multi-packet chunked transfers.
pub struct LiveDinTransport {
    midi: MidiBridge,
    rx: std_mpsc::Receiver<Vec<u8>>,
    timeout: Duration,
    retries: usize,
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
        let rx = midi.subscribe_sysex_tap();
        Self {
            midi,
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

fn matches_token_prefix(frame: &[u8], pattern: &[FrameToken], device_id: u8) -> bool {
    if frame.len() < pattern.len() {
        return false;
    }
    for (idx, tok) in pattern.iter().enumerate() {
        match tok {
            FrameToken::Byte(b) if frame[idx] != *b => return false,
            FrameToken::Var(v) if v == "$device_id" && frame[idx] != (device_id & 0x7F) => {
                return false;
            }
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
        let req = storage.render_request_frame(device_id, bank, slot)?;

        for _attempt in 0..=self.retries {
            self.drain_stale_rx();
            self.midi.send_din_out(&req);

            match storage.transfer.kind {
                TransferKind::SinglePacket | TransferKind::BankContainer => {
                    let deadline = Instant::now() + self.timeout;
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
                TransferKind::MultiPacketChunked | TransferKind::MultiBlockAddressed => {
                    let mut frames: Vec<Vec<u8>> = Vec::new();
                    let mut aborted = false;
                    loop {
                        let deadline = Instant::now() + self.timeout;
                        let rem = deadline.saturating_duration_since(Instant::now());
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
                                let ack = [0xF0, frame[1], frame[2], device_id & 0x7F, frame[4], cl.ack, 0xF7];
                                self.midi.send_din_out(&ack);
                                break;
                            }
                            if cmd == cl.wait {
                                continue;
                            }
                            if cmd == cl.cancel || cmd == cl.nak {
                                aborted = true;
                                break;
                            }
                        }

                        if frame.len() <= storage.packing.payload_offset + 1 {
                            continue;
                        }
                        if let Some(cl) = storage.transfer.closed_loop
                            && frame.len() >= 6
                        {
                            let ack = [0xF0, frame[1], frame[2], device_id & 0x7F, frame[4], cl.ack, 0xF7];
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
                    let mut deadline = Instant::now() + self.timeout;
                    while Instant::now() < deadline {
                        let rem = deadline.saturating_duration_since(Instant::now());
                        let Ok(resp) = self.rx.recv_timeout(rem) else {
                            break;
                        };
                        if resp.len() >= 7 && resp[0] == 0xF0 && resp.last() == Some(&0xF7) {
                            let code = resp[5];
                            if code == cl.wait {
                                deadline = Instant::now() + self.timeout;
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
        _slot: u16,
        action: PostWriteAction,
    ) -> Result<(), EngineError> {
        match action {
            PostWriteAction::None => {}
            PostWriteAction::EmuUnlockFooter => {
                let rom_id = bank.rom_id.unwrap_or(0);
                let footer = build_unlock_footer(device_id, rom_id)?;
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
                            FrameToken::Var(v) if v == "$device_id" => req.push(device_id & 0x7F),
                            _ => {}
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
            "SynthMod XL-7".to_string(),
            "IAC Driver Bus 1".to_string(),
            "Midi Through Port-0".to_string(),
            "UM-ONE".to_string(),
        ];
        assert_eq!(select_port_index(&ports, "SynthMod XL-7", None), Some(3));
        assert_eq!(select_port_index(&ports, "SynthMod XL-7", Some("iac")), Some(1));

        let loopback_only = vec!["IAC Driver Bus 1".to_string()];
        assert_eq!(select_port_index(&loopback_only, "SynthMod XL-7", None), Some(0));
    }

    #[test]
    fn live_din_transport_drains_stale_frames_and_retries_device_inquiry() {
        let bridge = MidiBridge::live_loopback_for_test("SynthMod XL-7", "Mock DIN In", "Mock DIN Out");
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
}
