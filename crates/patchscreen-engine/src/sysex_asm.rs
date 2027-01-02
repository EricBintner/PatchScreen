//! Chunked SysEx reassembly preserving interleaved MIDI System Realtime bytes (`0xF8..=0xFF`).
//!
//! Adapted from QutritLogic/P12-Librarian (`19a13cb`), MIT — Modified by PatchScreen.

use crate::error::EngineError;

pub const SYSEX_START: u8 = 0xF0;
pub const SYSEX_END: u8 = 0xF7;
/// Default maximum SysEx frame length (`1 MiB`) before aborting an unbounded stream.
pub const DEFAULT_MAX_SYSEX_FRAME_BYTES: usize = 1_048_576;

/// Event emitted by [`SysexAssembler::feed_with_realtime`].
#[derive(Debug, Clone, PartialEq, Eq)]
pub enum AssembledEvent {
    /// Complete SysEx message starting with `0xF0` and ending with `0xF7`.
    Sysex(Vec<u8>),
    /// Interleaved MIDI System Realtime byte (`0xF8..=0xFF`).
    Realtime(u8),
}

/// Reassembles complete SysEx messages across arbitrary byte chunks while passing
/// interleaved MIDI System Realtime bytes (`0xF8..=0xFF`) straight through without
/// breaking an in-progress SysEx frame. Any unexpected status byte (`0x80..=0xF6`)
/// aborts the in-progress SysEx message.
#[derive(Debug)]
pub struct SysexAssembler {
    buffer: Vec<u8>,
    active: bool,
    aborted_count: u64,
    max_frame_bytes: usize,
}

impl Default for SysexAssembler {
    fn default() -> Self {
        Self::new()
    }
}

impl SysexAssembler {
    pub fn new() -> Self {
        Self::with_max_frame_bytes(DEFAULT_MAX_SYSEX_FRAME_BYTES)
    }

    pub fn with_max_frame_bytes(max_frame_bytes: usize) -> Self {
        Self {
            buffer: Vec::new(),
            active: false,
            aborted_count: 0,
            max_frame_bytes: max_frame_bytes.max(2),
        }
    }

    pub fn max_frame_bytes(&self) -> usize {
        self.max_frame_bytes
    }

    pub fn is_active(&self) -> bool {
        self.active
    }

    pub fn aborted_count(&self) -> u64 {
        self.aborted_count
    }

    pub fn reset(&mut self) {
        self.buffer.clear();
        self.active = false;
    }

    /// Feeds raw bytes and invokes `emit` for each complete SysEx message (realtime bytes ignored).
    pub fn feed(&mut self, bytes: &[u8], mut emit: impl FnMut(Vec<u8>)) {
        self.feed_with_realtime(bytes, |ev| {
            if let AssembledEvent::Sysex(msg) = ev {
                emit(msg);
            }
        });
    }

    /// Feeds raw bytes and emits both complete SysEx frames and interleaved `0xF8..=0xFF` bytes.
    pub fn feed_with_realtime(&mut self, bytes: &[u8], mut emit: impl FnMut(AssembledEvent)) {
        for &b in bytes {
            match b {
                SYSEX_START => {
                    if self.active {
                        self.aborted_count += 1;
                    }
                    self.buffer.clear();
                    self.buffer.push(b);
                    self.active = true;
                }
                SYSEX_END if self.active => {
                    if self.buffer.len() >= self.max_frame_bytes {
                        self.aborted_count += 1;
                        self.buffer.clear();
                        self.active = false;
                    } else {
                        self.buffer.push(b);
                        self.active = false;
                        emit(AssembledEvent::Sysex(std::mem::take(&mut self.buffer)));
                    }
                }
                0xF8..=0xFF => {
                    // System Realtime bytes may appear anywhere, including mid-SysEx.
                    emit(AssembledEvent::Realtime(b));
                }
                0x80..=0xF7 => {
                    // Any unexpected non-realtime status byte aborts an in-progress SysEx.
                    if self.active {
                        self.aborted_count += 1;
                    }
                    self.buffer.clear();
                    self.active = false;
                }
                _ if self.active => {
                    if self.buffer.len() + 1 >= self.max_frame_bytes {
                        // +1 reserves space for closing 0xF7; abort oversized frame cleanly.
                        self.aborted_count += 1;
                        self.buffer.clear();
                        self.active = false;
                    } else {
                        self.buffer.push(b);
                    }
                }
                _ => {}
            }
        }
    }
}

/// Returns `true` if `msg` is any complete SysEx frame (`F0 ... F7`, regardless of manufacturer ID).
pub fn is_sysex_frame(msg: &[u8]) -> bool {
    msg.len() >= 2 && msg[0] == SYSEX_START && msg[msg.len() - 1] == SYSEX_END
}

/// Returns `true` if `msg` is an E-MU Proteus 2000 / XL-7 SysEx frame (`F0 18 0F ... F7`).
pub fn is_emu_sysex(msg: &[u8]) -> bool {
    is_sysex_frame(msg) && msg.len() >= 4 && msg[1] == 0x18 && msg[2] == 0x0F
}

/// Returns `true` if `msg` is the exact Universal Device Inquiry broadcast (`F0 7E 7F 06 01 F7`).
pub fn is_universal_identity_inquiry(msg: &[u8]) -> bool {
    msg == [SYSEX_START, 0x7E, 0x7F, 0x06, 0x01, SYSEX_END]
}

/// Enforces `docs/SPEC.md` §2.3 rule 7: Device ID `0x7F` broadcast is refused for all writes
/// and dump requests; permitted ONLY for Universal Device Inquiry (`F0 7E 7F 06 01 F7`).
pub fn validate_sysex_device_id(msg: &[u8]) -> Result<(), EngineError> {
    if is_universal_identity_inquiry(msg) {
        return Ok(());
    }
    if is_emu_sysex(msg) && msg[3] == 0x7F {
        return Err(EngineError::BroadcastIdRefused);
    }
    if msg.len() >= 4
        && msg[0] == SYSEX_START
        && matches!(msg[1], 0x7E | 0x7F)
        && msg[2] == 0x7F
        && msg[msg.len() - 1] == SYSEX_END
    {
        return Err(EngineError::BroadcastIdRefused);
    }
    // Roland broadcast Device ID (F0 41 7F ... F7)
    if msg.len() >= 4
        && msg[0] == SYSEX_START
        && msg[1] == 0x41
        && msg[2] == 0x7F
        && msg[msg.len() - 1] == SYSEX_END
    {
        return Err(EngineError::BroadcastIdRefused);
    }
    // Waldorf broadcast Device ID (F0 3E <model> 7F ... F7)
    if msg.len() >= 5
        && msg[0] == SYSEX_START
        && msg[1] == 0x3E
        && msg[3] == 0x7F
        && msg[msg.len() - 1] == SYSEX_END
    {
        return Err(EngineError::BroadcastIdRefused);
    }
    Ok(())
}

/// Validates a complete SysEx frame (`0xF0 ... 0xF7`) for unicast device-ID compliance and
/// strictly 7-bit interior data bytes (`0x00..=0x7F`).
pub fn validate_sysex_frame_bytes(msg: &[u8]) -> Result<(), EngineError> {
    validate_sysex_device_id(msg)?;
    if is_sysex_frame(msg)
        && let Some(&bad) = msg[1..msg.len() - 1].iter().find(|&&b| b > 0x7F)
    {
        return Err(EngineError::InvalidMessage(format!(
            "invalid non-7-bit byte 0x{bad:02X} inside SysEx frame"
        )));
    }
    Ok(())
}

/// Validates that a raw `device_id` byte is unicast (`0x00..=0x7E`).
pub fn validate_unicast_device_id(device_id: u8) -> Result<(), EngineError> {
    if device_id >= 0x7F {
        return Err(EngineError::BroadcastIdRefused);
    }
    Ok(())
}
