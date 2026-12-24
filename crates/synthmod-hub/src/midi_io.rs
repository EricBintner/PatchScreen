//! `midir` v0.11.2 hardware DIN & `"SynthMod XL-7"` virtual CoreMIDI/ALSA port bridge.
//!
//! - Always calls `input.ignore(Ignore::None)` so SysEx & clock bytes are never dropped.
//! - Creates the bidirectional `"SynthMod XL-7"` virtual port pair on Unix (`midir::ext`).
//! - Strips E-MU `F0 18 0F ... F7` SysEx before forwarding to the DAW-facing Virtual MIDI Out
//!   via `synthmod_engine::SoftThruRouter`.
//! - Gracefully runs in mock-DIN mode if no physical MIDI interface is attached or `--no-midi`
//!   is passed.

use std::sync::{Arc, Mutex};

use midir::{Ignore, MidiInput, MidiInputConnection, MidiOutput, MidiOutputConnection};
use synthmod_engine::{
    AssembledEvent, DinRouteResult, SoftThruMode, SoftThruRouter, SysexAssembler,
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
            })),
            virtual_port_name: virtual_port_name.to_string(),
        }
    }

    pub fn is_mock_mode(&self) -> bool {
        self.inner.lock().map(|g| g.mock_mode).unwrap_or(true)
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
}
