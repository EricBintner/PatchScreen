//! Pure declarative hardware patch storage schema (`patchscreen.profile/v0.2` additive extension),
//! dump pack/unpack, field decode/apply with `preserve_unknown_bytes`, bank-container splicing,
//! safe UI summary projection, and `storage_golden_tests[]` runner.

use std::collections::{BTreeMap, BTreeSet};

use serde::{Deserialize, Serialize};
use thiserror::Error;

use crate::golden::{GoldenFailure, GoldenReport};
use crate::hooks::{
    HookError, compute_checksum, decode_i7_offset64, decode_i14_twos_comp_le, decode_u7,
    decode_u14_be, decode_u14_le, emu_ones_comp_7f_skip, encode_i7_offset64,
    encode_i14_twos_comp_le, encode_u7, encode_u14_be, encode_u14_le, encode_u28_le,
    format_hex_bytes, pack_7to8_lsb, pack_7to8_msb, pack_nibbles_be, pack_nibbles_le,
    parse_hex_bytes, read_bitfield, roland_mod128_checksum, unpack_7to8_lsb, unpack_7to8_msb,
    unpack_nibbles_be, unpack_nibbles_le, verify_emu_ones_comp_7f_skip,
    verify_roland_mod128_checksum, verify_sum_mod128, verify_yamaha_twos_comp_7bit,
    write_bitfield, yamaha_twos_comp_7bit,
};
use crate::profile::{FrameToken, Profile, ProfileError};

/// Maximum allowed unpacked storage buffer length (`4 MiB`).
pub const MAX_STORAGE_UNPACKED_BYTES: usize = 4 * 1024 * 1024;
/// Maximum allowed patch name byte length (`256 B`).
pub const MAX_STORAGE_NAME_LEN: usize = 256;
/// Maximum allowed byte offset inside storage frames/buffers (`4 MiB`).
pub const MAX_STORAGE_OFFSET: usize = 4 * 1024 * 1024;

fn is_forbidden_broadcast_sysex(frame: &[u8]) -> bool {
    if frame.len() < 4 || frame[0] != 0xF0 || *frame.last().unwrap_or(&0) != 0xF7 {
        return false;
    }
    if frame == [0xF0, 0x7E, 0x7F, 0x06, 0x01, 0xF7] {
        return false;
    }
    // E-MU broadcast 0x7F or Universal Non-Realtime / Realtime 0x7F broadcast
    (frame[1] == 0x18 && frame[2] == 0x0F && frame[3] == 0x7F)
        || (matches!(frame[1], 0x7E | 0x7F) && frame[2] == 0x7F)
}

/// Errors produced by declarative storage validation, dump packing/unpacking, or field mapping.
#[derive(Debug, Error, Clone, PartialEq, Eq)]
pub enum StorageError {
    #[error("storage validation error: {0}")]
    Validation(String),
    #[error("unknown bank '{0}'")]
    UnknownBank(String),
    #[error("slot {slot} is out of range for bank '{bank_id}'")]
    SlotOutOfRange { bank_id: String, slot: u16 },
    #[error("bank '{bank_id}' slot {slot} is read-only")]
    SlotReadOnly { bank_id: String, slot: u16 },
    #[error("bank '{bank_id}' slot {slot} is reserved")]
    SlotReserved { bank_id: String, slot: u16 },
    #[error("storage checksum mismatch (hook={hook}, expected=0x{expected:02X}, got=0x{actual:02X})")]
    ChecksumMismatch {
        hook: String,
        expected: u8,
        actual: u8,
    },
    #[error("broadcast device ID 0x7F is refused")]
    BroadcastIdRefused,
    #[error("invalid storage dump length: expected {expected}, got {actual} ({context})")]
    InvalidLength {
        context: String,
        expected: usize,
        actual: usize,
    },
    #[error("invalid MIDI data byte 0x{byte:02X} (> 0x7F) in {context}")]
    InvalidDataByte { context: String, byte: u8 },
    #[error("unsupported storage operation: {0}")]
    Unsupported(String),
    #[error("unmapped parameter '{0}' in storage field_map")]
    UnmappedParam(String),
    #[error("value {value} not found in value_table for parameter '{param_id}'")]
    ValueNotInTable { param_id: String, value: i32 },
    #[error("unexpected template token '{0}'")]
    UnexpectedToken(String),
    #[error("codec hook error: {0}")]
    Hook(#[from] HookError),
}

// ---------------------------------------------------------------------------
// Schema Enums & Structs
// ---------------------------------------------------------------------------

#[derive(Debug, Clone, Copy, Default, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "snake_case")]
pub enum StorageTier {
    #[default]
    None,
    EditBufferOnly,
    SlotReadWrite,
    SlotReadWriteWithNames,
    BankContainer,
}

#[derive(Debug, Clone, Copy, Default, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "snake_case")]
pub enum VerificationTier {
    #[default]
    Draft,
    CommunityBeta,
    OfficialBeta,
    HardwareVerified,
}

#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "snake_case")]
pub enum StorageMedium {
    Ram,
    Flash,
    Eeprom,
    Rom,
}

#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
pub struct StorageBank {
    pub id: String,
    pub label: String,
    pub wire_id: u16,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub rom_id: Option<u16>,
    pub slot_start: u16,
    pub slot_end: u16,
    pub writable: bool,
    pub medium: StorageMedium,
    #[serde(default, skip_serializing_if = "Vec::is_empty")]
    pub reserved_slots: Vec<[u16; 2]>,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub select_cc0: Option<u8>,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub select_cc32: Option<u8>,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub select_sysex: Option<Vec<u8>>,
}

impl StorageBank {
    pub fn is_slot_in_range(&self, slot: u16) -> bool {
        slot >= self.slot_start && slot <= self.slot_end
    }

    pub fn is_slot_reserved(&self, slot: u16) -> bool {
        self.reserved_slots
            .iter()
            .any(|&[start, end]| slot >= start && slot <= end)
    }

    pub fn is_slot_writable(&self, slot: u16) -> bool {
        self.writable
            && self.medium != StorageMedium::Rom
            && self.is_slot_in_range(slot)
            && !self.is_slot_reserved(slot)
    }
}

#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
pub struct StorageDiscovery {
    pub kind: String,
    #[serde(default)]
    pub request: Vec<u8>,
    #[serde(default)]
    pub response_match: Vec<u8>,
}

#[derive(Debug, Clone, Copy, Default, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "snake_case")]
pub enum TransferKind {
    #[default]
    SinglePacket,
    MultiPacketChunked,
    MultiBlockAddressed,
    BankContainer,
}

fn default_ack() -> u8 {
    0x7F
}
fn default_nak() -> u8 {
    0x7E
}
fn default_wait() -> u8 {
    0x7C
}
fn default_cancel() -> u8 {
    0x7D
}
fn default_eof() -> u8 {
    0x7B
}

#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize, Deserialize)]
pub struct ClosedLoopBytes {
    #[serde(default = "default_ack")]
    pub ack: u8,
    #[serde(default = "default_nak")]
    pub nak: u8,
    #[serde(default = "default_wait")]
    pub wait: u8,
    #[serde(default = "default_cancel")]
    pub cancel: u8,
    #[serde(default = "default_eof")]
    pub eof: u8,
}

impl Default for ClosedLoopBytes {
    fn default() -> Self {
        Self {
            ack: default_ack(),
            nak: default_nak(),
            wait: default_wait(),
            cancel: default_cancel(),
            eof: default_eof(),
        }
    }
}

#[derive(Debug, Clone, Default, PartialEq, Eq, Serialize, Deserialize)]
pub struct AddressBlockDef {
    pub id: String,
    pub addr_base_4b: [u8; 4],
    pub size_4b: [u8; 4],
    #[serde(default)]
    pub payload_offset: usize,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub slot_addr_byte: Option<u8>,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub bank_addr_byte: Option<u8>,
}

impl AddressBlockDef {
    /// Decodes a 7-bit 4-byte size/offset (Roland style: 28-bit big-endian).
    pub fn size_bytes_7bit(&self) -> usize {
        ((self.size_4b[0] as usize & 0x7F) << 21)
            | ((self.size_4b[1] as usize & 0x7F) << 14)
            | ((self.size_4b[2] as usize & 0x7F) << 7)
            | (self.size_4b[3] as usize & 0x7F)
    }

    fn apply_slot_offset(mut addr: [u8; 4], slot: u16, slot_byte_idx: usize) -> [u8; 4] {
        let mut carry = slot as u32;
        for b in addr[..=slot_byte_idx.min(3)].iter_mut().rev() {
            if carry == 0 {
                break;
            }
            let sum = (*b as u32 & 0x7F) + carry;
            *b = (sum & 0x7F) as u8;
            carry = sum >> 7;
        }
        addr
    }

    /// Computes a slot-offset 4-byte address using 7-bit carry math starting at
    /// `slot_addr_byte` (defaulting to byte `3` when unspecified).
    pub fn addr_for_slot(&self, slot: u16) -> [u8; 4] {
        let base = self.addr_base_4b.map(|b| b & 0x7F);
        let s_idx = self.slot_addr_byte.unwrap_or(3).min(3) as usize;
        Self::apply_slot_offset(base, slot, s_idx)
    }

    /// Computes a bank-and-slot-offset 4-byte address (e.g. Roland `JV-1080` where byte `0`
    /// selects `bank.wire_id` `0x11..0x14` and byte `1` selects patch `slot` `0x00..0x7F`
    /// while leaving block sub-address bytes `2..=3` intact).
    pub fn addr_for_bank_slot(&self, bank: &StorageBank, slot: u16) -> [u8; 4] {
        let mut base = self.addr_base_4b.map(|b| b & 0x7F);
        if let Some(b_idx) = self.bank_addr_byte {
            let idx = (b_idx as usize).min(3);
            base[idx] = (bank.wire_id & 0x7F) as u8;
        }
        let s_idx = self.slot_addr_byte.unwrap_or(3).min(3) as usize;
        Self::apply_slot_offset(base, slot, s_idx)
    }
}

#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
pub struct BankContainerDef {
    pub slots_per_bank: usize,
    pub slot_stride_bytes: usize,
    #[serde(default)]
    pub header_bytes: usize,
    #[serde(default)]
    pub footer_bytes: usize,
}

#[derive(Debug, Clone, Default, PartialEq, Eq, Serialize, Deserialize)]
pub struct StorageTransfer {
    #[serde(default)]
    pub kind: TransferKind,
    #[serde(default)]
    pub request_frame: Vec<FrameToken>,
    #[serde(default, skip_serializing_if = "Vec::is_empty")]
    pub write_header_frame: Vec<FrameToken>,
    #[serde(default)]
    pub write_frame: Vec<FrameToken>,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub expected_bytes: Option<usize>,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub max_packet_payload_bytes: Option<usize>,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub closed_loop: Option<ClosedLoopBytes>,
    #[serde(default, skip_serializing_if = "Vec::is_empty")]
    pub blocks: Vec<AddressBlockDef>,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub bank_container: Option<BankContainerDef>,
}

#[derive(Debug, Clone, Copy, Default, PartialEq, Eq, Serialize, Deserialize)]
pub enum PackingCodec {
    #[default]
    #[serde(rename = "raw_7bit")]
    Raw7bit,
    #[serde(rename = "word_14bit_le")]
    Word14bitLe,
    #[serde(rename = "word_14bit_be")]
    Word14bitBe,
    #[serde(rename = "nibblize_le")]
    NibblizeLe,
    #[serde(rename = "nibblize_be")]
    NibblizeBe,
    #[serde(rename = "packed_7to8_lsb")]
    Packed7to8Lsb,
    #[serde(rename = "packed_7to8_msb")]
    Packed7to8Msb,
}

#[derive(Debug, Clone, Default, PartialEq, Eq, Serialize, Deserialize)]
pub struct StoragePacking {
    #[serde(default)]
    pub codec: PackingCodec,
    #[serde(default)]
    pub payload_offset: usize,
    #[serde(default)]
    pub unpacked_len: usize,
}

#[derive(Debug, Clone, Copy, Default, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "snake_case")]
pub enum ChecksumOver {
    #[default]
    Wire,
    Unpacked,
    UnpackedToWire,
}

fn default_none_hook() -> String {
    "none".to_string()
}

#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
pub struct StorageChecksum {
    #[serde(default = "default_none_hook")]
    pub hook: String,
    #[serde(default)]
    pub accept_7f_wildcard: bool,
    #[serde(default)]
    pub over: ChecksumOver,
    #[serde(default)]
    pub start_offset: usize,
    #[serde(default)]
    pub end_offset_from_end: usize,
}

impl Default for StorageChecksum {
    fn default() -> Self {
        Self {
            hook: default_none_hook(),
            accept_7f_wildcard: false,
            over: ChecksumOver::Wire,
            start_offset: 0,
            end_offset_from_end: 0,
        }
    }
}

impl StorageChecksum {
    fn effective_end_offset(&self) -> usize {
        if self.end_offset_from_end > 0 {
            self.end_offset_from_end
        } else {
            match self.over {
                ChecksumOver::Wire | ChecksumOver::UnpackedToWire => 2,
                ChecksumOver::Unpacked => 1,
            }
        }
    }

    fn verify_slice(&self, slice: &[u8], rx: u8) -> Result<(), StorageError> {
        if self.hook == "none" {
            return Ok(());
        }
        if rx > 0x7F {
            return Err(StorageError::InvalidDataByte {
                context: format!("checksum ({})", self.hook),
                byte: rx,
            });
        }
        if self.accept_7f_wildcard && rx == 0x7F {
            return Ok(());
        }
        let expected = match self.hook.as_str() {
            "emu_ones_comp_7f_skip" => {
                if verify_emu_ones_comp_7f_skip(slice, rx) {
                    return Ok(());
                }
                emu_ones_comp_7f_skip(slice)
            }
            "roland_mod128_checksum" => {
                if verify_roland_mod128_checksum(slice, rx) {
                    return Ok(());
                }
                roland_mod128_checksum(slice)
            }
            "yamaha_twos_comp_7bit" => {
                if verify_yamaha_twos_comp_7bit(slice, rx) {
                    return Ok(());
                }
                yamaha_twos_comp_7bit(slice)
            }
            "sum_mod128" => {
                if verify_sum_mod128(slice, rx, self.accept_7f_wildcard) {
                    return Ok(());
                }
                compute_checksum("sum_mod128", slice)?
            }
            other => {
                return Err(StorageError::Validation(format!(
                    "unknown storage checksum hook '{other}'"
                )));
            }
        };
        if rx != expected {
            return Err(StorageError::ChecksumMismatch {
                hook: self.hook.clone(),
                expected,
                actual: rx,
            });
        }
        Ok(())
    }

    fn compute_slice(&self, slice: &[u8]) -> Result<u8, StorageError> {
        Ok(compute_checksum(&self.hook, slice)?)
    }
}

#[derive(Debug, Clone, Default, PartialEq, Eq, Serialize, Deserialize)]
pub struct NameQuerySpec {
    #[serde(default)]
    pub request_frame: Vec<FrameToken>,
    #[serde(default)]
    pub response_match: Vec<FrameToken>,
    #[serde(default)]
    pub name_offset: usize,
    #[serde(default)]
    pub name_len: usize,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub category_separator: Option<String>,
}

fn default_ascii_fixed() -> String {
    "ascii_fixed".to_string()
}

#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
pub struct NameFormatSpec {
    #[serde(default)]
    pub offset: usize,
    #[serde(default)]
    pub length: usize,
    #[serde(default = "default_ascii_fixed")]
    pub encoding: String,
    #[serde(default)]
    pub uppercase: bool,
    #[serde(default, skip_serializing_if = "BTreeMap::is_empty")]
    pub fixed_chars: BTreeMap<usize, char>,
    #[serde(default)]
    pub ascii_offset: i8,
}

impl Default for NameFormatSpec {
    fn default() -> Self {
        Self {
            offset: 0,
            length: 0,
            encoding: default_ascii_fixed(),
            uppercase: false,
            fixed_chars: BTreeMap::new(),
            ascii_offset: 0,
        }
    }
}

impl NameFormatSpec {
    /// Encodes `name` into a fixed-length byte slice applying `uppercase`, `ascii_offset`,
    /// and `fixed_chars` overrides.
    pub fn format_name(&self, name: &str) -> Vec<u8> {
        let len = self.length.min(MAX_STORAGE_NAME_LEN);
        let space = ((b' ' as i16) + (self.ascii_offset as i16)).clamp(0, 127) as u8;
        let mut out = vec![space; len];
        let src = if self.uppercase {
            name.to_ascii_uppercase()
        } else {
            name.to_string()
        };
        for (i, ch) in src.chars().take(len).enumerate() {
            let base = if ch.is_ascii() && (0x20..=0x7E).contains(&(ch as u8)) {
                ch as u8
            } else {
                b' '
            };
            out[i] = ((base as i16) + (self.ascii_offset as i16)).clamp(0, 127) as u8;
        }
        for (&idx, &ch) in &self.fixed_chars {
            if idx < len {
                let base = if ch.is_ascii() { ch as u8 } else { b' ' };
                out[idx] = ((base as i16) + (self.ascii_offset as i16)).clamp(0, 127) as u8;
            }
        }
        out
    }

    /// Decodes a fixed-length byte slice back to a trimmed ASCII string.
    pub fn parse_name(&self, bytes: &[u8]) -> String {
        let mut s = String::with_capacity(self.length.min(bytes.len()));
        for &b in bytes.iter().take(self.length) {
            let ch_code = (b as i16) - (self.ascii_offset as i16);
            if (0x20..=0x7E).contains(&ch_code) {
                s.push(ch_code as u8 as char);
            } else {
                s.push(' ');
            }
        }
        s.trim_end_matches(' ').to_string()
    }
}

#[derive(Debug, Clone, Copy, Default, PartialEq, Eq, Serialize, Deserialize)]
pub enum FieldEncoding {
    #[default]
    #[serde(rename = "u7")]
    U7,
    #[serde(rename = "i7_offset64")]
    I7Offset64,
    #[serde(rename = "u8")]
    U8,
    #[serde(rename = "i8")]
    I8,
    #[serde(rename = "u14_le")]
    U14Le,
    #[serde(rename = "i14_twos_comp_le")]
    I14TwosCompLe,
    #[serde(rename = "u14_be")]
    U14Be,
    #[serde(rename = "bitfield")]
    Bitfield,
}

#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
pub struct StorageFieldMap {
    pub param_id: String,
    pub offset: usize,
    #[serde(default)]
    pub encoding: FieldEncoding,
    #[serde(default)]
    pub bit_offset: u8,
    #[serde(default)]
    pub bit_width: u8,
    #[serde(default)]
    pub signed: bool,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub value_table: Option<Vec<i32>>,
    #[serde(default)]
    pub value_offset: i32,
}

#[derive(Debug, Clone, Copy, Default, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "snake_case")]
pub enum PostWriteAction {
    #[default]
    None,
    EmuUnlockFooter,
    RequestEditBuffer,
}

#[derive(Debug, Clone, Default, PartialEq, Eq, Serialize, Deserialize)]
pub struct StorageQuirks {
    #[serde(default)]
    pub pause_after_write_ms: u32,
    #[serde(default)]
    pub inter_packet_pause_ms: u32,
    #[serde(default)]
    pub post_write_action: PostWriteAction,
    #[serde(default)]
    pub requires_memory_protect_off: bool,
}

#[derive(Debug, Clone, Default, PartialEq, Eq, Serialize, Deserialize)]
pub struct StorageEditBuffer {
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub bank_wire_id: Option<u16>,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub slot_wire_id: Option<u16>,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub rom_id: Option<u16>,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub request: Option<Vec<FrameToken>>,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub write: Option<Vec<FrameToken>>,
}

fn default_true() -> bool {
    true
}

/// Complete declarative hardware patch storage specification (`storage:`).
#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
pub struct StorageSpec {
    #[serde(default)]
    pub tier: StorageTier,
    #[serde(default)]
    pub verification: VerificationTier,
    #[serde(default = "default_true")]
    pub preserve_unknown_bytes: bool,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub edit_buffer: Option<StorageEditBuffer>,
    #[serde(default)]
    pub banks: Vec<StorageBank>,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub discovery: Option<StorageDiscovery>,
    #[serde(default)]
    pub transfer: StorageTransfer,
    #[serde(default)]
    pub packing: StoragePacking,
    #[serde(default)]
    pub checksum: StorageChecksum,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub name_query: Option<NameQuerySpec>,
    #[serde(default)]
    pub name_format: NameFormatSpec,
    #[serde(default)]
    pub field_map: Vec<StorageFieldMap>,
    #[serde(default)]
    pub quirks: StorageQuirks,
}

// ---------------------------------------------------------------------------
// Safe UI Projection (NO Raw SysEx Frames or Byte Offsets)
// ---------------------------------------------------------------------------

#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
pub struct CompiledStorageBank {
    pub id: String,
    pub label: String,
    pub writable: bool,
    pub medium: StorageMedium,
    pub slot_start: u16,
    pub slot_end: u16,
    #[serde(default)]
    pub reserved_slots: Vec<[u16; 2]>,
}

#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
pub struct CompiledStorageSummary {
    pub tier: StorageTier,
    pub verification: VerificationTier,
    pub preserve_unknown_bytes: bool,
    pub supports_fast_name_scan: bool,
    pub requires_memory_protect_off: bool,
    pub name_max_len: usize,
    pub banks: Vec<CompiledStorageBank>,
}

// ---------------------------------------------------------------------------
// Storage Golden Tests
// ---------------------------------------------------------------------------

#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
#[serde(untagged)]
pub enum OneOrManyHex {
    One(String),
    Many(Vec<String>),
}

impl OneOrManyHex {
    pub fn parse_messages(&self) -> Result<Vec<Vec<u8>>, HookError> {
        match self {
            OneOrManyHex::One(s) => Ok(vec![parse_hex_bytes(s)?]),
            OneOrManyHex::Many(list) => list.iter().map(|s| parse_hex_bytes(s)).collect(),
        }
    }
}

#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
pub struct StorageGoldenTest {
    pub name: String,
    pub bank_id: String,
    pub slot: u16,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub rom_id: Option<u16>,
    pub dump_hex: OneOrManyHex,
    pub expected_name: String,
    #[serde(default)]
    pub expected_params: BTreeMap<String, i32>,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub mutate_params: Option<BTreeMap<String, i32>>,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub expected_mutated_hex: Option<OneOrManyHex>,
}

// ---------------------------------------------------------------------------
// StorageSpec Implementation
// ---------------------------------------------------------------------------

/// `(wire_frames, covered_param_ids)` returned by [`StorageSpec::encode_edit_buffer_dump`].
pub type EditBufferEncodePlan = (Vec<Vec<u8>>, BTreeSet<String>);

impl StorageSpec {
    /// Validates all structural invariants of the storage specification.
    pub fn validate(&self, known_param_ids: &BTreeSet<String>) -> Result<(), StorageError> {
        let mut seen_banks = BTreeSet::new();
        for bank in &self.banks {
            if !seen_banks.insert(bank.id.clone()) {
                return Err(StorageError::Validation(format!(
                    "duplicate storage bank id '{}'",
                    bank.id
                )));
            }
            if bank.slot_start > bank.slot_end {
                return Err(StorageError::Validation(format!(
                    "storage bank '{}' has inverted slot range {}..={}",
                    bank.id, bank.slot_start, bank.slot_end
                )));
            }
            for &[r_start, r_end] in &bank.reserved_slots {
                if r_start > r_end {
                    return Err(StorageError::Validation(format!(
                        "storage bank '{}' has inverted reserved_slots range [{r_start}, {r_end}]",
                        bank.id
                    )));
                }
            }
            if let Some(sel) = &bank.select_sysex
                && !sel.is_empty()
            {
                if sel.len() < 3 || sel[0] != 0xF0 || sel[sel.len() - 1] != 0xF7 {
                    return Err(StorageError::Validation(format!(
                        "storage bank '{}' select_sysex must be a complete F0..F7 SysEx frame",
                        bank.id
                    )));
                }
                ensure_all_7bit(
                    &format!("bank '{}' select_sysex", bank.id),
                    &sel[1..sel.len() - 1],
                )?;
                if is_forbidden_broadcast_sysex(sel) {
                    return Err(StorageError::BroadcastIdRefused);
                }
            }
        }

        if self.packing.unpacked_len > MAX_STORAGE_UNPACKED_BYTES {
            return Err(StorageError::Validation(format!(
                "storage packing.unpacked_len {} exceeds max {MAX_STORAGE_UNPACKED_BYTES}",
                self.packing.unpacked_len
            )));
        }
        if self.packing.payload_offset > MAX_STORAGE_OFFSET {
            return Err(StorageError::Validation(format!(
                "storage packing.payload_offset {} exceeds max {MAX_STORAGE_OFFSET}",
                self.packing.payload_offset
            )));
        }
        if self.checksum.start_offset > MAX_STORAGE_OFFSET
            || self.checksum.end_offset_from_end > MAX_STORAGE_OFFSET
        {
            return Err(StorageError::Validation(format!(
                "storage checksum offsets ({}, {}) exceed max {MAX_STORAGE_OFFSET}",
                self.checksum.start_offset, self.checksum.end_offset_from_end
            )));
        }
        if self.name_format.length > MAX_STORAGE_NAME_LEN
            || self.name_format.offset > MAX_STORAGE_OFFSET
        {
            return Err(StorageError::Validation(format!(
                "storage name_format (offset={}, length={}) exceeds allowed bounds",
                self.name_format.offset, self.name_format.length
            )));
        }
        if let Some(nq) = &self.name_query
            && (nq.name_offset > MAX_STORAGE_OFFSET || nq.name_len > MAX_STORAGE_NAME_LEN)
        {
            return Err(StorageError::Validation(format!(
                "storage name_query (offset={}, len={}) exceeds allowed bounds",
                nq.name_offset, nq.name_len
            )));
        }

        // Validate checksum hook name
        match self.checksum.hook.as_str() {
            "none"
            | "emu_ones_comp_7f_skip"
            | "roland_mod128_checksum"
            | "yamaha_twos_comp_7bit"
            | "sum_mod128" => {}
            other => {
                return Err(StorageError::Validation(format!(
                    "unknown storage checksum hook '{other}'"
                )));
            }
        }

        // Validate field_map param_ids and bitfield specs
        for field in &self.field_map {
            if !known_param_ids.contains(&field.param_id) {
                return Err(StorageError::Validation(format!(
                    "storage field_map references unknown param_id '{}'",
                    field.param_id
                )));
            }
            if field.encoding == FieldEncoding::Bitfield
                && (field.bit_width == 0 || field.bit_width > 31 || field.bit_offset > 7)
            {
                return Err(StorageError::Validation(format!(
                    "storage field_map '{}' has invalid bitfield (bit_offset={}, bit_width={})",
                    field.param_id, field.bit_offset, field.bit_width
                )));
            }
            if self.packing.unpacked_len > 0 {
                let needed = field_byte_len(field);
                if field.offset.saturating_add(needed) > self.packing.unpacked_len {
                    return Err(StorageError::Validation(format!(
                        "storage field_map '{}' offset {} + len {} exceeds unpacked_len {}",
                        field.param_id, field.offset, needed, self.packing.unpacked_len
                    )));
                }
            }
        }

        if self.packing.unpacked_len > 0
            && self.name_format.length > 0
            && self
                .name_format
                .offset
                .saturating_add(self.name_format.length)
                > self.packing.unpacked_len
        {
            return Err(StorageError::Validation(format!(
                "storage name_format offset {} + length {} exceeds unpacked_len {}",
                self.name_format.offset, self.name_format.length, self.packing.unpacked_len
            )));
        }

        for block in &self.transfer.blocks {
            if let Some(s_idx) = block.slot_addr_byte
                && s_idx > 3
            {
                return Err(StorageError::Validation(format!(
                    "storage block '{}' slot_addr_byte {s_idx} exceeds 4-byte address index 0..=3",
                    block.id
                )));
            }
            if let Some(b_idx) = block.bank_addr_byte
                && b_idx > 3
            {
                return Err(StorageError::Validation(format!(
                    "storage block '{}' bank_addr_byte {b_idx} exceeds 4-byte address index 0..=3",
                    block.id
                )));
            }
        }

        if self.transfer.kind == TransferKind::BankContainer {
            let bc = self.transfer.bank_container.as_ref().ok_or_else(|| {
                StorageError::Validation(
                    "transfer.kind=bank_container requires transfer.bank_container config".into(),
                )
            })?;
            if bc.slots_per_bank == 0 || bc.slot_stride_bytes == 0 {
                return Err(StorageError::Validation(
                    "bank_container slots_per_bank and slot_stride_bytes must be > 0".into(),
                ));
            }
            let total_bank_bytes = bc
                .slots_per_bank
                .checked_mul(bc.slot_stride_bytes)
                .and_then(|n| n.checked_add(bc.header_bytes))
                .and_then(|n| n.checked_add(bc.footer_bytes))
                .ok_or_else(|| {
                    StorageError::Validation("bank_container byte dimensions overflow".into())
                })?;
            if total_bank_bytes > MAX_STORAGE_UNPACKED_BYTES {
                return Err(StorageError::Validation(format!(
                    "bank_container total size {total_bank_bytes} exceeds max {MAX_STORAGE_UNPACKED_BYTES}"
                )));
            }
        }

        Ok(())
    }

    pub fn bank_by_id(&self, id: &str) -> Option<&StorageBank> {
        self.banks.iter().find(|b| b.id == id)
    }

    /// Checks that `bank_id` exists, `slot` is in range, bank is writable, and slot is not reserved.
    pub fn check_slot_writable(&self, bank_id: &str, slot: u16) -> Result<&StorageBank, StorageError> {
        let bank = self
            .bank_by_id(bank_id)
            .ok_or_else(|| StorageError::UnknownBank(bank_id.to_string()))?;
        if !bank.is_slot_in_range(slot) {
            return Err(StorageError::SlotOutOfRange {
                bank_id: bank.id.clone(),
                slot,
            });
        }
        if !bank.writable || bank.medium == StorageMedium::Rom {
            return Err(StorageError::SlotReadOnly {
                bank_id: bank.id.clone(),
                slot,
            });
        }
        if bank.is_slot_reserved(slot) {
            return Err(StorageError::SlotReserved {
                bank_id: bank.id.clone(),
                slot,
            });
        }
        Ok(bank)
    }

    /// Returns the safe UI summary projection containing zero raw SysEx frames or byte offsets.
    pub fn to_compiled_summary(&self) -> CompiledStorageSummary {
        let supports_fast_name_scan = self
            .name_query
            .as_ref()
            .is_some_and(|nq| !nq.request_frame.is_empty());
        CompiledStorageSummary {
            tier: self.tier,
            verification: self.verification,
            preserve_unknown_bytes: self.preserve_unknown_bytes,
            supports_fast_name_scan,
            requires_memory_protect_off: self.quirks.requires_memory_protect_off,
            name_max_len: self.name_format.length,
            banks: self
                .banks
                .iter()
                .map(|b| CompiledStorageBank {
                    id: b.id.clone(),
                    label: b.label.clone(),
                    writable: b.writable && b.medium != StorageMedium::Rom,
                    medium: b.medium,
                    slot_start: b.slot_start,
                    slot_end: b.slot_end,
                    reserved_slots: b.reserved_slots.clone(),
                })
                .collect(),
        }
    }

    /// Verifies checksums, strips wire headers/footers across single or multi-packet/block
    /// messages, and unpacks according to `packing.codec`.
    pub fn unpack_dump(&self, messages: &[Vec<u8>]) -> Result<Vec<u8>, StorageError> {
        if messages.is_empty() {
            return Err(StorageError::InvalidLength {
                context: "unpack_dump messages".into(),
                expected: 1,
                actual: 0,
            });
        }

        let wire_cksum = self.checksum.hook != "none" && self.checksum.over == ChecksumOver::Wire;
        let unpacked_to_wire_cksum =
            self.checksum.hook != "none" && self.checksum.over == ChecksumOver::UnpackedToWire;
        let end_off = self.checksum.effective_end_offset();

        // Optional leading header packet (e.g. E-MU 36-byte `0x10 0x03` Closed-Loop Preset Dump Header).
        // Accepted seamlessly when present, and backward-compatible when omitted on legacy data-only vectors.
        let data_messages = if !self.transfer.write_header_frame.is_empty()
            && frame_matches_header_prefix(&messages[0], &self.transfer.write_header_frame)
            && !frame_matches_header_prefix(&messages[0], &self.transfer.write_frame)
        {
            let hdr = &messages[0];
            if hdr.len() >= 2 && hdr[0] == 0xF0 && hdr[hdr.len() - 1] == 0xF7 {
                ensure_all_7bit("write_header_frame", &hdr[1..hdr.len() - 1])?;
            }
            if wire_cksum && frame_has_checksum_token(&self.transfer.write_header_frame) {
                let min_len = self
                    .checksum
                    .start_offset
                    .checked_add(end_off)
                    .and_then(|n| n.checked_add(1))
                    .ok_or_else(|| StorageError::InvalidLength {
                        context: "write_header_frame checksum".into(),
                        expected: usize::MAX,
                        actual: hdr.len(),
                    })?;
                if hdr.len() < min_len {
                    return Err(StorageError::InvalidLength {
                        context: "write_header_frame checksum".into(),
                        expected: min_len,
                        actual: hdr.len(),
                    });
                }
                let ck_idx = hdr.len() - end_off;
                self.checksum
                    .verify_slice(&hdr[self.checksum.start_offset..ck_idx], hdr[ck_idx])?;
            }
            if messages.len() < 2 {
                return Err(StorageError::InvalidLength {
                    context: "unpack_dump data packets after write_header_frame".into(),
                    expected: 2,
                    actual: messages.len(),
                });
            }
            &messages[1..]
        } else {
            messages
        };

        let mut packed = Vec::new();
        let mut unpacked_to_wire_rx: Option<u8> = None;
        for (idx, msg) in data_messages.iter().enumerate() {
            if wire_cksum {
                let min_len = self
                    .checksum
                    .start_offset
                    .checked_add(end_off)
                    .and_then(|n| n.checked_add(1))
                    .ok_or_else(|| StorageError::InvalidLength {
                        context: format!("message[{idx}] checksum frame"),
                        expected: usize::MAX,
                        actual: msg.len(),
                    })?;
                if msg.len() < min_len {
                    return Err(StorageError::InvalidLength {
                        context: format!("message[{idx}] checksum frame"),
                        expected: min_len,
                        actual: msg.len(),
                    });
                }
                let ck_idx = msg.len() - end_off;
                self.checksum
                    .verify_slice(&msg[self.checksum.start_offset..ck_idx], msg[ck_idx])?;
            } else if unpacked_to_wire_cksum {
                if msg.len() <= end_off {
                    return Err(StorageError::InvalidLength {
                        context: format!("message[{idx}] unpacked_to_wire checksum frame"),
                        expected: end_off.saturating_add(1),
                        actual: msg.len(),
                    });
                }
                unpacked_to_wire_rx = Some(msg[msg.len() - end_off]);
            }

            let payload_start = if self.transfer.kind == TransferKind::MultiBlockAddressed
                && !self.transfer.blocks.is_empty()
                && idx < self.transfer.blocks.len()
            {
                self.transfer.blocks[idx].payload_offset
            } else {
                self.packing.payload_offset
            };

            let trailing = if wire_cksum || unpacked_to_wire_cksum {
                end_off
            } else if msg.last() == Some(&0xF7) {
                1
            } else {
                0
            };

            let min_payload_frame = payload_start.checked_add(trailing).ok_or_else(|| {
                StorageError::InvalidLength {
                    context: format!("message[{idx}] payload"),
                    expected: usize::MAX,
                    actual: msg.len(),
                }
            })?;
            if msg.len() < min_payload_frame {
                return Err(StorageError::InvalidLength {
                    context: format!("message[{idx}] payload"),
                    expected: min_payload_frame,
                    actual: msg.len(),
                });
            }

            let chunk = &msg[payload_start..msg.len() - trailing];
            packed.extend_from_slice(chunk);

            if self.transfer.kind == TransferKind::SinglePacket
                || self.transfer.kind == TransferKind::BankContainer
            {
                break;
            }
        }

        let unpacked = match self.packing.codec {
            PackingCodec::Raw7bit => {
                ensure_all_7bit("raw_7bit", &packed)?;
                packed
            }
            PackingCodec::Word14bitLe | PackingCodec::Word14bitBe => {
                if packed.len() % 2 != 0 {
                    return Err(StorageError::InvalidLength {
                        context: "word_14bit".into(),
                        expected: packed.len() + 1,
                        actual: packed.len(),
                    });
                }
                ensure_all_7bit("word_14bit", &packed)?;
                packed
            }
            PackingCodec::NibblizeLe => unpack_nibbles_le(&packed)?,
            PackingCodec::NibblizeBe => unpack_nibbles_be(&packed)?,
            PackingCodec::Packed7to8Lsb => unpack_7to8_lsb(&packed)?,
            PackingCodec::Packed7to8Msb => unpack_7to8_msb(&packed)?,
        };

        if self.checksum.hook != "none" && self.checksum.over == ChecksumOver::Unpacked {
            let ck_end = self.checksum.effective_end_offset();
            let min_len = self
                .checksum
                .start_offset
                .checked_add(ck_end)
                .and_then(|n| n.checked_add(1))
                .ok_or_else(|| StorageError::InvalidLength {
                    context: "unpacked checksum".into(),
                    expected: usize::MAX,
                    actual: unpacked.len(),
                })?;
            if unpacked.len() < min_len {
                return Err(StorageError::InvalidLength {
                    context: "unpacked checksum".into(),
                    expected: min_len,
                    actual: unpacked.len(),
                });
            }
            let ck_idx = unpacked.len() - ck_end;
            self.checksum
                .verify_slice(&unpacked[self.checksum.start_offset..ck_idx], unpacked[ck_idx])?;
        } else if let Some(rx_ck) = unpacked_to_wire_rx {
            if self.checksum.start_offset > unpacked.len() {
                return Err(StorageError::InvalidLength {
                    context: "unpacked_to_wire checksum start_offset".into(),
                    expected: self.checksum.start_offset,
                    actual: unpacked.len(),
                });
            }
            self.checksum
                .verify_slice(&unpacked[self.checksum.start_offset..], rx_ck)?;
        }

        if self.packing.unpacked_len > 0 && unpacked.len() < self.packing.unpacked_len {
            return Err(StorageError::InvalidLength {
                context: "unpacked_len".into(),
                expected: self.packing.unpacked_len,
                actual: unpacked.len(),
            });
        }

        Ok(unpacked)
    }

    /// Decodes patch name and all mapped parameters from an unpacked patch buffer.
    pub fn decode_params(
        &self,
        unpacked: &[u8],
    ) -> Result<(String, BTreeMap<String, i32>), StorageError> {
        let name = if self.name_format.length > 0 {
            let end = self
                .name_format
                .offset
                .checked_add(self.name_format.length)
                .ok_or_else(|| StorageError::InvalidLength {
                    context: "name_format".into(),
                    expected: usize::MAX,
                    actual: unpacked.len(),
                })?;
            if end > unpacked.len() {
                return Err(StorageError::InvalidLength {
                    context: "name_format".into(),
                    expected: end,
                    actual: unpacked.len(),
                });
            }
            self.name_format
                .parse_name(&unpacked[self.name_format.offset..end])
        } else {
            String::new()
        };

        let mut params = BTreeMap::new();
        for field in &self.field_map {
            let raw = read_field_raw(unpacked, field)?;
            let val = if let Some(table) = &field.value_table {
                let idx = usize::try_from(raw).map_err(|_| StorageError::InvalidLength {
                    context: format!("value_table index for '{}'", field.param_id),
                    expected: table.len(),
                    actual: 0,
                })?;
                *table.get(idx).ok_or_else(|| StorageError::InvalidLength {
                    context: format!("value_table index for '{}'", field.param_id),
                    expected: table.len(),
                    actual: idx.saturating_add(1),
                })?
            } else {
                raw.checked_add(field.value_offset).ok_or_else(|| {
                    HookError::ValueOutOfRange {
                        hook: format!("field '{}'", field.param_id),
                        value: raw as i64 + field.value_offset as i64,
                        min: i32::MIN as i64,
                        max: i32::MAX as i64,
                    }
                })?
            };
            params.insert(field.param_id.clone(), val);
        }

        Ok((name, params))
    }

    /// Applies optional patch name and parameter updates to a base unpacked buffer.
    ///
    /// When `preserve_unknown_bytes` is `true`, EVERY unmapped byte (and untouched bit)
    /// from `base_unpacked` is preserved bit-for-bit.
    pub fn apply_params_to_base(
        &self,
        base_unpacked: &[u8],
        name: Option<&str>,
        params: &BTreeMap<String, i32>,
    ) -> Result<Vec<u8>, StorageError> {
        let mut out = if self.preserve_unknown_bytes {
            base_unpacked.to_vec()
        } else {
            vec![0u8; base_unpacked.len()]
        };

        if let Some(new_name) = name
            && self.name_format.length > 0
        {
            let name_len = self.name_format.length.min(MAX_STORAGE_NAME_LEN);
            let end = self
                .name_format
                .offset
                .checked_add(name_len)
                .ok_or_else(|| StorageError::InvalidLength {
                    context: "name_format".into(),
                    expected: usize::MAX,
                    actual: out.len(),
                })?;
            if end > out.len() {
                return Err(StorageError::InvalidLength {
                    context: "name_format".into(),
                    expected: end,
                    actual: out.len(),
                });
            }
            let encoded = self.name_format.format_name(new_name);
            out[self.name_format.offset..end].copy_from_slice(&encoded);
        }

        for (param_id, &val) in params {
            let field = self
                .field_map
                .iter()
                .find(|f| f.param_id == *param_id)
                .ok_or_else(|| StorageError::UnmappedParam(param_id.clone()))?;
            let raw = if let Some(table) = &field.value_table {
                table
                    .iter()
                    .position(|&v| v == val)
                    .ok_or_else(|| StorageError::ValueNotInTable {
                        param_id: param_id.clone(),
                        value: val,
                    })? as i32
            } else {
                val.checked_sub(field.value_offset).ok_or_else(|| {
                    HookError::ValueOutOfRange {
                        hook: format!("field '{param_id}'"),
                        value: val as i64 - field.value_offset as i64,
                        min: i32::MIN as i64,
                        max: i32::MAX as i64,
                    }
                })?
            };
            write_field_raw(&mut out, field, raw)?;
        }

        Ok(out)
    }

    /// Encodes an unpacked patch or bank buffer into one or more SysEx wire messages.
    pub fn encode_dump(
        &self,
        device_id: u8,
        bank: &StorageBank,
        slot: u16,
        unpacked: &[u8],
    ) -> Result<Vec<Vec<u8>>, StorageError> {
        if device_id == 0x7F {
            return Err(StorageError::BroadcastIdRefused);
        }
        if self.transfer.write_frame.is_empty() {
            return Err(StorageError::Unsupported(
                "storage profile defines no transfer.write_frame".into(),
            ));
        }

        let mut buf = unpacked.to_vec();
        let mut unpacked_to_wire_ck: Option<u8> = None;
        if self.checksum.hook != "none" && self.checksum.over == ChecksumOver::Unpacked {
            let ck_end = self.checksum.effective_end_offset();
            let min_len = self
                .checksum
                .start_offset
                .checked_add(ck_end)
                .and_then(|n| n.checked_add(1))
                .ok_or_else(|| StorageError::InvalidLength {
                    context: "unpacked checksum".into(),
                    expected: usize::MAX,
                    actual: buf.len(),
                })?;
            if buf.len() < min_len {
                return Err(StorageError::InvalidLength {
                    context: "unpacked checksum".into(),
                    expected: min_len,
                    actual: buf.len(),
                });
            }
            let ck_idx = buf.len() - ck_end;
            let ck = self
                .checksum
                .compute_slice(&buf[self.checksum.start_offset..ck_idx])?;
            buf[ck_idx] = ck;
        } else if self.checksum.hook != "none"
            && self.checksum.over == ChecksumOver::UnpackedToWire
        {
            if self.checksum.start_offset > buf.len() {
                return Err(StorageError::InvalidLength {
                    context: "unpacked_to_wire checksum start_offset".into(),
                    expected: self.checksum.start_offset,
                    actual: buf.len(),
                });
            }
            unpacked_to_wire_ck = Some(
                self.checksum
                    .compute_slice(&buf[self.checksum.start_offset..])?,
            );
        }

        let packed = match self.packing.codec {
            PackingCodec::Raw7bit => {
                ensure_all_7bit("raw_7bit", &buf)?;
                buf
            }
            PackingCodec::Word14bitLe | PackingCodec::Word14bitBe => {
                if !buf.len().is_multiple_of(2) {
                    return Err(StorageError::InvalidLength {
                        context: "word_14bit".into(),
                        expected: buf.len() + 1,
                        actual: buf.len(),
                    });
                }
                ensure_all_7bit("word_14bit", &buf)?;
                buf
            }
            PackingCodec::NibblizeLe => pack_nibbles_le(&buf),
            PackingCodec::NibblizeBe => pack_nibbles_be(&buf),
            PackingCodec::Packed7to8Lsb => pack_7to8_lsb(&buf),
            PackingCodec::Packed7to8Msb => pack_7to8_msb(&buf),
        };

        let wire_cksum = self.checksum.hook != "none" && self.checksum.over == ChecksumOver::Wire;
        let end_off = self.checksum.effective_end_offset();
        let hdr_has_ck = frame_has_checksum_token(&self.transfer.write_header_frame);
        let data_has_ck = frame_has_checksum_token(&self.transfer.write_frame);

        let frames: Vec<(Vec<u8>, bool)> = match self.transfer.kind {
            TransferKind::SinglePacket | TransferKind::BankContainer => {
                let mut out = Vec::with_capacity(2);
                if !self.transfer.write_header_frame.is_empty() {
                    out.push((
                        render_frame(
                            &self.transfer.write_header_frame,
                            RenderParams {
                                device_id,
                                bank,
                                slot,
                                packet_num: 0,
                                packet_count: 1,
                                addr_4b: None,
                                size_4b: None,
                                payload: &packed,
                            },
                        )?,
                        hdr_has_ck,
                    ));
                }
                out.push((
                    render_frame(
                        &self.transfer.write_frame,
                        RenderParams {
                            device_id,
                            bank,
                            slot,
                            packet_num: 0,
                            packet_count: 1,
                            addr_4b: None,
                            size_4b: None,
                            payload: &packed,
                        },
                    )?,
                    data_has_ck,
                ));
                out
            }
            TransferKind::MultiPacketChunked => {
                let chunk_size = self
                    .transfer
                    .max_packet_payload_bytes
                    .filter(|&n| n > 0)
                    .unwrap_or_else(|| packed.len().max(1));
                let chunks: Vec<&[u8]> = if packed.is_empty() {
                    vec![&[][..]]
                } else {
                    packed.chunks(chunk_size).collect()
                };
                let count = chunks.len();
                let extra_hdr = usize::from(!self.transfer.write_header_frame.is_empty());
                let mut out = Vec::with_capacity(count + extra_hdr);
                if !self.transfer.write_header_frame.is_empty() {
                    out.push((
                        render_frame(
                            &self.transfer.write_header_frame,
                            RenderParams {
                                device_id,
                                bank,
                                slot,
                                packet_num: 0,
                                packet_count: count,
                                addr_4b: None,
                                size_4b: None,
                                payload: &packed,
                            },
                        )?,
                        hdr_has_ck,
                    ));
                }
                for (i, chunk) in chunks.iter().enumerate() {
                    out.push((
                        render_frame(
                            &self.transfer.write_frame,
                            RenderParams {
                                device_id,
                                bank,
                                slot,
                                packet_num: i,
                                packet_count: count,
                                addr_4b: None,
                                size_4b: None,
                                payload: chunk,
                            },
                        )?,
                        data_has_ck,
                    ));
                }
                out
            }
            TransferKind::MultiBlockAddressed => {
                if self.transfer.blocks.is_empty() {
                    let chunk_size = self
                        .transfer
                        .max_packet_payload_bytes
                        .filter(|&n| n > 0)
                        .unwrap_or_else(|| packed.len().max(1));
                    let chunks: Vec<&[u8]> = packed.chunks(chunk_size).collect();
                    let count = chunks.len();
                    let mut out = Vec::with_capacity(count);
                    for (i, chunk) in chunks.iter().enumerate() {
                        out.push((
                            render_frame(
                                &self.transfer.write_frame,
                                RenderParams {
                                    device_id,
                                    bank,
                                    slot,
                                    packet_num: i,
                                    packet_count: count,
                                    addr_4b: None,
                                    size_4b: None,
                                    payload: chunk,
                                },
                            )?,
                            data_has_ck,
                        ));
                    }
                    out
                } else {
                    let mut out = Vec::with_capacity(self.transfer.blocks.len());
                    let mut cursor = 0usize;
                    let last_idx = self.transfer.blocks.len() - 1;
                    for (i, block) in self.transfer.blocks.iter().enumerate() {
                        let sz = block.size_bytes_7bit();
                        let end = if sz > 0 && cursor + sz <= packed.len() {
                            cursor + sz
                        } else if i == last_idx {
                            packed.len()
                        } else {
                            return Err(StorageError::InvalidLength {
                                context: format!("block '{}' payload slice", block.id),
                                expected: cursor + sz,
                                actual: packed.len(),
                            });
                        };
                        let addr = block.addr_for_bank_slot(bank, slot);
                        out.push((
                            render_frame(
                                &self.transfer.write_frame,
                                RenderParams {
                                    device_id,
                                    bank,
                                    slot,
                                    packet_num: i,
                                    packet_count: self.transfer.blocks.len(),
                                    addr_4b: Some(addr),
                                    size_4b: Some(block.size_4b),
                                    payload: &packed[cursor..end],
                                },
                            )?,
                            data_has_ck,
                        ));
                        cursor = end;
                    }
                    out
                }
            }
        };

        let mut finalized = Vec::with_capacity(frames.len());
        for (mut frame, apply_ck) in frames {
            if apply_ck && wire_cksum {
                let min_len = self
                    .checksum
                    .start_offset
                    .checked_add(end_off)
                    .and_then(|n| n.checked_add(1))
                    .ok_or_else(|| StorageError::InvalidLength {
                        context: "encoded frame checksum".into(),
                        expected: usize::MAX,
                        actual: frame.len(),
                    })?;
                if frame.len() < min_len {
                    return Err(StorageError::InvalidLength {
                        context: "encoded frame checksum".into(),
                        expected: min_len,
                        actual: frame.len(),
                    });
                }
                let ck_idx = frame.len() - end_off;
                let ck = self
                    .checksum
                    .compute_slice(&frame[self.checksum.start_offset..ck_idx])?;
                frame[ck_idx] = ck;
            } else if apply_ck && let Some(ck) = unpacked_to_wire_ck {
                if frame.len() <= end_off {
                    return Err(StorageError::InvalidLength {
                        context: "encoded frame unpacked_to_wire checksum".into(),
                        expected: end_off.saturating_add(1),
                        actual: frame.len(),
                    });
                }
                let ck_idx = frame.len() - end_off;
                frame[ck_idx] = ck;
            }
            // Validate interior SysEx bytes are 7-bit MIDI-safe
            if frame.len() >= 2 && frame[0] == 0xF0 && frame[frame.len() - 1] == 0xF7 {
                ensure_all_7bit("encoded_sysex_body", &frame[1..frame.len() - 1])?;
            }
            finalized.push(frame);
        }

        Ok(finalized)
    }

    /// Extracts one slot's unpacked bytes from an unpacked bank container buffer.
    pub fn extract_bank_slot(
        &self,
        bank_unpacked: &[u8],
        slot: u16,
    ) -> Result<Vec<u8>, StorageError> {
        let bc = self.transfer.bank_container.as_ref().ok_or_else(|| {
            StorageError::Unsupported("profile does not declare transfer.bank_container".into())
        })?;
        let slot_idx = slot as usize;
        if slot_idx >= bc.slots_per_bank {
            return Err(StorageError::SlotOutOfRange {
                bank_id: "bank_container".into(),
                slot,
            });
        }
        let start = slot_idx
            .checked_mul(bc.slot_stride_bytes)
            .and_then(|off| bc.header_bytes.checked_add(off))
            .ok_or_else(|| StorageError::InvalidLength {
                context: format!("bank_container extract slot {slot}"),
                expected: usize::MAX,
                actual: bank_unpacked.len(),
            })?;
        let end = start
            .checked_add(bc.slot_stride_bytes)
            .ok_or_else(|| StorageError::InvalidLength {
                context: format!("bank_container extract slot {slot}"),
                expected: usize::MAX,
                actual: bank_unpacked.len(),
            })?;
        if end > bank_unpacked.len() {
            return Err(StorageError::InvalidLength {
                context: format!("bank_container extract slot {slot}"),
                expected: end.saturating_add(bc.footer_bytes),
                actual: bank_unpacked.len(),
            });
        }
        Ok(bank_unpacked[start..end].to_vec())
    }

    /// Replaces one slot inside an unpacked bank container buffer while preserving the
    /// container header, footer, and every other slot untouched.
    pub fn splice_bank_container(
        &self,
        bank_unpacked: &[u8],
        slot: u16,
        slot_unpacked: &[u8],
    ) -> Result<Vec<u8>, StorageError> {
        let bc = self.transfer.bank_container.as_ref().ok_or_else(|| {
            StorageError::Unsupported("profile does not declare transfer.bank_container".into())
        })?;
        let slot_idx = slot as usize;
        if slot_idx >= bc.slots_per_bank {
            return Err(StorageError::SlotOutOfRange {
                bank_id: "bank_container".into(),
                slot,
            });
        }
        if slot_unpacked.len() != bc.slot_stride_bytes {
            return Err(StorageError::InvalidLength {
                context: "bank_container slot_unpacked".into(),
                expected: bc.slot_stride_bytes,
                actual: slot_unpacked.len(),
            });
        }
        let start = slot_idx
            .checked_mul(bc.slot_stride_bytes)
            .and_then(|off| bc.header_bytes.checked_add(off))
            .ok_or_else(|| StorageError::InvalidLength {
                context: format!("bank_container splice slot {slot}"),
                expected: usize::MAX,
                actual: bank_unpacked.len(),
            })?;
        let end = start
            .checked_add(bc.slot_stride_bytes)
            .ok_or_else(|| StorageError::InvalidLength {
                context: format!("bank_container splice slot {slot}"),
                expected: usize::MAX,
                actual: bank_unpacked.len(),
            })?;
        if end > bank_unpacked.len() {
            return Err(StorageError::InvalidLength {
                context: format!("bank_container splice slot {slot}"),
                expected: end.saturating_add(bc.footer_bytes),
                actual: bank_unpacked.len(),
            });
        }
        let mut out = bank_unpacked.to_vec();
        out[start..end].copy_from_slice(slot_unpacked);
        Ok(out)
    }

    /// Renders `transfer.request_frame` for a specific device ID, bank, and slot.
    pub fn render_request_frame(
        &self,
        device_id: u8,
        bank: &StorageBank,
        slot: u16,
    ) -> Result<Vec<u8>, StorageError> {
        if device_id == 0x7F {
            return Err(StorageError::BroadcastIdRefused);
        }
        if self.transfer.request_frame.is_empty() {
            return Err(StorageError::Unsupported(
                "storage profile defines no transfer.request_frame".into(),
            ));
        }
        let addr_4b = self
            .transfer
            .blocks
            .first()
            .map(|b| b.addr_for_bank_slot(bank, slot));
        let size_4b = self.transfer.blocks.first().map(|b| b.size_4b);
        self.render_single_request_frame(device_id, bank, slot, 0, 1, addr_4b, size_4b)
    }

    /// Renders all `transfer.request_frame` messages required to read a complete patch/bank:
    /// one checksummed `RQ1` request frame per block on `MultiBlockAddressed` profiles,
    /// or a single-element `Vec` for all other transfer kinds.
    pub fn render_request_frames(
        &self,
        device_id: u8,
        bank: &StorageBank,
        slot: u16,
    ) -> Result<Vec<Vec<u8>>, StorageError> {
        if device_id == 0x7F {
            return Err(StorageError::BroadcastIdRefused);
        }
        if self.transfer.request_frame.is_empty() {
            return Err(StorageError::Unsupported(
                "storage profile defines no transfer.request_frame".into(),
            ));
        }
        if self.transfer.kind == TransferKind::MultiBlockAddressed
            && !self.transfer.blocks.is_empty()
        {
            let count = self.transfer.blocks.len();
            let mut frames = Vec::with_capacity(count);
            for (i, block) in self.transfer.blocks.iter().enumerate() {
                let addr = block.addr_for_bank_slot(bank, slot);
                frames.push(self.render_single_request_frame(
                    device_id,
                    bank,
                    slot,
                    i,
                    count,
                    Some(addr),
                    Some(block.size_4b),
                )?);
            }
            Ok(frames)
        } else {
            Ok(vec![self.render_request_frame(device_id, bank, slot)?])
        }
    }

    #[allow(clippy::too_many_arguments)]
    fn render_single_request_frame(
        &self,
        device_id: u8,
        bank: &StorageBank,
        slot: u16,
        packet_num: usize,
        packet_count: usize,
        addr_4b: Option<[u8; 4]>,
        size_4b: Option<[u8; 4]>,
    ) -> Result<Vec<u8>, StorageError> {
        let mut frame = render_frame(
            &self.transfer.request_frame,
            RenderParams {
                device_id,
                bank,
                slot,
                packet_num,
                packet_count,
                addr_4b,
                size_4b,
                payload: &[],
            },
        )?;
        if self.checksum.hook != "none"
            && self.checksum.over == ChecksumOver::Wire
            && frame_has_checksum_token(&self.transfer.request_frame)
        {
            let end_off = self.checksum.effective_end_offset();
            if self
                .checksum
                .start_offset
                .checked_add(end_off)
                .is_some_and(|need| frame.len() > need)
            {
                let ck_idx = frame.len() - end_off;
                let ck = self
                    .checksum
                    .compute_slice(&frame[self.checksum.start_offset..ck_idx])?;
                frame[ck_idx] = ck;
            }
        }
        Ok(frame)
    }

    /// Builds a clean-room neutral unpacked slot buffer seeded with every mapped parameter's
    /// declared `default` value (preventing muted operators or extreme pitch offsets when writing
    /// a newly authored software patch without a prior hardware slot pull).
    pub fn build_default_unpacked_slot(&self, profile: &Profile) -> Vec<u8> {
        let len = if self.transfer.kind == TransferKind::BankContainer {
            self.transfer
                .bank_container
                .as_ref()
                .map(|b| b.slot_stride_bytes)
                .unwrap_or(self.packing.unpacked_len.max(64))
        } else if self.packing.unpacked_len > 0 {
            self.packing.unpacked_len
        } else {
            64
        }
        .min(MAX_STORAGE_UNPACKED_BYTES);
        let base = vec![0u8; len];
        let mut defaults = BTreeMap::new();
        for field in &self.field_map {
            if let Some(p) = profile.parameters.iter().find(|p| p.id == field.param_id) {
                if let Some(d) = p.default.as_i32() {
                    defaults.insert(field.param_id.clone(), d);
                } else if let Some(table) = &field.value_table
                    && let Some(&first) = table.first()
                {
                    defaults.insert(field.param_id.clone(), first);
                }
            }
        }
        self.apply_params_to_base(&base, Some("INIT VOICE"), &defaults)
            .unwrap_or(base)
    }

    /// Encodes a non-destructive single-voice RAM Edit Buffer SysEx dump (if the profile declares
    /// `storage.edit_buffer` write capability or `raw_blob` is a complete wire SysEx frame),
    /// returning `(wire_frames, covered_param_ids)`.
    pub fn encode_edit_buffer_dump(
        &self,
        profile: &Profile,
        device_id: u8,
        part: u8,
        patch_name: Option<&str>,
        params: &BTreeMap<String, i32>,
        raw_blob: Option<&[u8]>,
    ) -> Result<Option<EditBufferEncodePlan>, StorageError> {
        if device_id == 0x7F {
            return Err(StorageError::BroadcastIdRefused);
        }

        // 1. If `raw_blob` is already an explicit wire SysEx dump (`0xF0 .. 0xF7`) and no parameter
        //    mutations need re-packing onto a missing `edit_buffer.write`, emit it directly after
        //    verifying 7-bit interior MIDI safety and non-broadcast device ID.
        if let Some(blob) = raw_blob
            && blob.len() >= 6
            && blob.first() == Some(&0xF0)
            && blob.last() == Some(&0xF7)
            && self
                .edit_buffer
                .as_ref()
                .and_then(|eb| eb.write.as_ref())
                .is_none()
        {
            ensure_all_7bit("edit_buffer_raw_blob", &blob[1..blob.len() - 1])?;
            if is_forbidden_broadcast_sysex(blob) {
                return Err(StorageError::BroadcastIdRefused);
            }
            let covered: BTreeSet<String> =
                self.field_map.iter().map(|f| f.param_id.clone()).collect();
            return Ok(Some((vec![blob.to_vec()], covered)));
        }

        let Some(eb) = &self.edit_buffer else {
            return Ok(None);
        };
        let write_tokens = if let Some(w) = &eb.write {
            if w.is_empty() {
                return Ok(None);
            }
            w.as_slice()
        } else if (eb.bank_wire_id.is_some() || eb.slot_wire_id.is_some())
            && !self.transfer.write_frame.is_empty()
            && self.transfer.kind == TransferKind::SinglePacket
        {
            self.transfer.write_frame.as_slice()
        } else {
            return Ok(None);
        };

        let eb_slot = eb.slot_wire_id.unwrap_or_else(|| {
            if profile.capabilities.edit_buffer_scope == "per_part" {
                part.saturating_sub(profile.addressing.part_base_offset) as u16
            } else {
                0
            }
        });
        let eb_bank = StorageBank {
            id: "__edit_buffer".into(),
            label: "Edit Buffer".into(),
            wire_id: eb.bank_wire_id.unwrap_or(0),
            rom_id: eb.rom_id,
            slot_start: eb_slot,
            slot_end: eb_slot,
            writable: true,
            medium: StorageMedium::Ram,
            reserved_slots: Vec::new(),
            select_cc0: None,
            select_cc32: None,
            select_sysex: None,
        };

        // 2. Yamaha 155-byte `VCED` Single Voice Edit Buffer (`F0 43 <0n> 00 01 1B <155 B> <ck> F7` = 163 B)
        //    when `storage.transfer` is a 128-byte packed `VMEM` `BankContainer`.
        let is_yamaha_vced_155 = write_tokens.len() >= 7
            && matches!(write_tokens.first(), Some(FrameToken::Byte(0xF0)))
            && matches!(write_tokens.get(1), Some(FrameToken::Byte(0x43)))
            && matches!(write_tokens.get(3), Some(FrameToken::Byte(0x00)))
            && matches!(write_tokens.get(4), Some(FrameToken::Byte(0x01)))
            && matches!(write_tokens.get(5), Some(FrameToken::Byte(0x1B)));

        if is_yamaha_vced_155 {
            let expected_slot_len = self
                .transfer
                .bank_container
                .as_ref()
                .map(|bc| bc.slot_stride_bytes)
                .unwrap_or(128);
            let mut merged_params = BTreeMap::new();
            for p in &profile.parameters {
                if let Some(d) = p.default.as_i32() {
                    merged_params.insert(p.id.clone(), d);
                }
            }
            let mut effective_name = patch_name.map(str::to_string);
            if let Some(blob) = raw_blob
                && blob.len() == expected_slot_len
                && let Ok((decoded_name, decoded_map)) = self.decode_params(blob)
            {
                if effective_name.as_ref().is_none_or(|s| s.is_empty()) && !decoded_name.is_empty() {
                    effective_name = Some(decoded_name);
                }
                for (k, v) in decoded_map {
                    merged_params.insert(k, v);
                }
            }
            for (k, &v) in params {
                merged_params.insert(k.clone(), v);
            }

            let mut vced = vec![0u8; 155];
            // Seed neutral DX7 VCED baseline for any unmapped bytes (Pitch EG L1..L4 = 50, R1..R4 = 99).
            for b in &mut vced[126..130] {
                *b = 99;
            }
            for b in &mut vced[130..134] {
                *b = 50;
            }
            let mut covered = BTreeSet::new();
            for p in &profile.parameters {
                let Some(&val) = merged_params.get(&p.id) else {
                    continue;
                };
                let Some(wire) = p.param_id_wire.as_deref() else {
                    continue;
                };
                if wire.len() != 1 {
                    continue;
                }
                let vced_off = match p.codec_ref.as_str() {
                    "vced_grp0" => Some(wire[0] as usize),
                    "vced_grp1" => Some(128usize + wire[0] as usize),
                    _ => None,
                };
                if let Some(off) = vced_off
                    && off < 145
                {
                    let clamped = val.clamp(p.range[0], p.range[1]).clamp(0, 127) as u8;
                    vced[off] = clamped;
                    covered.insert(p.id.clone());
                }
            }
            let name_fmt = NameFormatSpec {
                offset: 145,
                length: 10,
                ..self.name_format.clone()
            };
            let name_bytes =
                name_fmt.format_name(effective_name.as_deref().unwrap_or("INIT VOICE"));
            vced[145..155].copy_from_slice(&name_bytes[..10]);

            let mut frame = render_frame(
                write_tokens,
                RenderParams {
                    device_id,
                    bank: &eb_bank,
                    slot: eb_slot,
                    packet_num: 0,
                    packet_count: 1,
                    addr_4b: None,
                    size_4b: None,
                    payload: &vced,
                },
            )?;
            if frame_has_checksum_token(write_tokens) {
                let ck_idx = frame.len().saturating_sub(2);
                let ck = yamaha_twos_comp_7bit(&vced);
                if ck_idx > 0 && ck_idx < frame.len() {
                    frame[ck_idx] = ck;
                }
            }
            ensure_all_7bit("vced_edit_buffer_body", &frame[1..frame.len() - 1])?;
            return Ok(Some((vec![frame], covered)));
        }

        // 3. Standard `S1`/`S2` single-patch unpacked -> packed edit-buffer SysEx frame
        //    (e.g. Korg MS2000 `0x40` 297 B, Access Virus `0x10 0x00 0x40` 267 B, Clavia Nord Lead 2X 139 B).
        let expected_len = if self.packing.unpacked_len > 0 {
            self.packing.unpacked_len
        } else {
            raw_blob.map(|b| b.len()).unwrap_or(0)
        };
        if expected_len == 0 {
            return Ok(None);
        }
        let base_unpacked = match raw_blob {
            Some(b) if b.len() == expected_len => b.to_vec(),
            _ => self.build_default_unpacked_slot(profile),
        };
        let mapped_subset: BTreeMap<String, i32> = self
            .field_map
            .iter()
            .filter_map(|f| params.get(&f.param_id).map(|&v| (f.param_id.clone(), v)))
            .collect();
        let mutated = self.apply_params_to_base(&base_unpacked, patch_name, &mapped_subset)?;

        let mut buf = mutated;
        let mut unpacked_to_wire_ck: Option<u8> = None;
        if self.checksum.hook != "none" && self.checksum.over == ChecksumOver::Unpacked {
            let ck_end = self.checksum.effective_end_offset();
            if self
                .checksum
                .start_offset
                .checked_add(ck_end)
                .is_some_and(|need| buf.len() > need)
            {
                let ck_idx = buf.len() - ck_end;
                buf[ck_idx] = self
                    .checksum
                    .compute_slice(&buf[self.checksum.start_offset..ck_idx])?;
            }
        } else if self.checksum.hook != "none"
            && self.checksum.over == ChecksumOver::UnpackedToWire
            && self.checksum.start_offset <= buf.len()
        {
            unpacked_to_wire_ck = Some(
                self.checksum
                    .compute_slice(&buf[self.checksum.start_offset..])?,
            );
        }

        let packed = match self.packing.codec {
            PackingCodec::Raw7bit => {
                ensure_all_7bit("raw_7bit", &buf)?;
                buf
            }
            PackingCodec::Word14bitLe | PackingCodec::Word14bitBe => {
                ensure_all_7bit("word_14bit", &buf)?;
                buf
            }
            PackingCodec::NibblizeLe => pack_nibbles_le(&buf),
            PackingCodec::NibblizeBe => pack_nibbles_be(&buf),
            PackingCodec::Packed7to8Lsb => pack_7to8_lsb(&buf),
            PackingCodec::Packed7to8Msb => pack_7to8_msb(&buf),
        };

        let mut frame = render_frame(
            write_tokens,
            RenderParams {
                device_id,
                bank: &eb_bank,
                slot: eb_slot,
                packet_num: 0,
                packet_count: 1,
                addr_4b: None,
                size_4b: None,
                payload: &packed,
            },
        )?;
        let end_off = self.checksum.effective_end_offset();
        if frame_has_checksum_token(write_tokens) {
            if self.checksum.hook != "none"
                && self.checksum.over == ChecksumOver::Wire
                && self
                    .checksum
                    .start_offset
                    .checked_add(end_off)
                    .is_some_and(|need| frame.len() > need)
            {
                let ck_idx = frame.len() - end_off;
                frame[ck_idx] = self
                    .checksum
                    .compute_slice(&frame[self.checksum.start_offset..ck_idx])?;
            } else if let Some(ck) = unpacked_to_wire_ck
                && frame.len() > end_off
            {
                let ck_idx = frame.len() - end_off;
                frame[ck_idx] = ck;
            }
        }
        if frame.len() >= 2 && frame[0] == 0xF0 && frame[frame.len() - 1] == 0xF7 {
            ensure_all_7bit("edit_buffer_sysex_body", &frame[1..frame.len() - 1])?;
        }
        let covered: BTreeSet<String> = self.field_map.iter().map(|f| f.param_id.clone()).collect();
        Ok(Some((vec![frame], covered)))
    }

    /// Renders `name_query.request_frame` for fast hardware name scanning.
    pub fn render_name_query_frame(
        &self,
        device_id: u8,
        bank: &StorageBank,
        slot: u16,
    ) -> Result<Vec<u8>, StorageError> {
        if device_id == 0x7F {
            return Err(StorageError::BroadcastIdRefused);
        }
        let nq = self.name_query.as_ref().ok_or_else(|| {
            StorageError::Unsupported("storage profile defines no name_query".into())
        })?;
        if nq.request_frame.is_empty() {
            return Err(StorageError::Unsupported(
                "name_query defines no request_frame".into(),
            ));
        }
        let mut frame = render_frame(
            &nq.request_frame,
            RenderParams {
                device_id,
                bank,
                slot,
                packet_num: 0,
                packet_count: 1,
                addr_4b: None,
                size_4b: None,
                payload: &[],
            },
        )?;
        if self.checksum.hook != "none"
            && self.checksum.over == ChecksumOver::Wire
            && nq
                .request_frame
                .iter()
                .any(|t| matches!(t, FrameToken::Var(v) if v == "$checksum"))
        {
            let end_off = self.checksum.effective_end_offset();
            if self
                .checksum
                .start_offset
                .checked_add(end_off)
                .is_some_and(|need| frame.len() > need)
            {
                let ck_idx = frame.len() - end_off;
                let ck = self
                    .checksum
                    .compute_slice(&frame[self.checksum.start_offset..ck_idx])?;
                frame[ck_idx] = ck;
            }
        }
        Ok(frame)
    }
}

/// Runs all `storage_golden_tests[]` declared in `profile`.
pub fn run_storage_golden_tests(profile: &Profile) -> Result<GoldenReport, ProfileError> {
    let tests = &profile.storage_golden_tests;
    let mut report = GoldenReport {
        total: tests.len(),
        passed: 0,
        failures: Vec::new(),
    };
    if tests.is_empty() {
        return Ok(report);
    }
    let Some(storage) = &profile.storage else {
        for t in tests {
            report.failures.push(GoldenFailure {
                name: t.name.clone(),
                reason: "profile defines storage_golden_tests without storage section".into(),
            });
        }
        return Ok(report);
    };

    let dev_id = profile.capabilities.sysex_device_id.default;
    for test in tests {
        match run_single_storage_golden(storage, dev_id, test) {
            Ok(()) => report.passed += 1,
            Err(reason) => report.failures.push(GoldenFailure {
                name: test.name.clone(),
                reason,
            }),
        }
    }
    Ok(report)
}

fn run_single_storage_golden(
    storage: &StorageSpec,
    device_id: u8,
    test: &StorageGoldenTest,
) -> Result<(), String> {
    let messages = test.dump_hex.parse_messages().map_err(|e| e.to_string())?;
    let unpacked = storage.unpack_dump(&messages).map_err(|e| e.to_string())?;
    let (decoded_name, decoded_params) = storage.decode_params(&unpacked).map_err(|e| e.to_string())?;

    if decoded_name != test.expected_name {
        return Err(format!(
            "name mismatch: expected '{}', got '{}'",
            test.expected_name, decoded_name
        ));
    }
    for (k, &exp_v) in &test.expected_params {
        match decoded_params.get(k) {
            Some(&got_v) if got_v == exp_v => {}
            Some(&got_v) => {
                return Err(format!(
                    "param '{k}' mismatch: expected {exp_v}, got {got_v}"
                ));
            }
            None => {
                return Err(format!("param '{k}' missing from decoded output"));
            }
        }
    }

    if let Some(mutate) = &test.mutate_params {
        let mut bank = storage
            .bank_by_id(&test.bank_id)
            .cloned()
            .ok_or_else(|| format!("unknown bank_id '{}'", test.bank_id))?;
        if let Some(rid) = test.rom_id {
            bank.rom_id = Some(rid);
        }
        let mutated_unpacked = storage
            .apply_params_to_base(&unpacked, None, mutate)
            .map_err(|e| e.to_string())?;
        let emitted = storage
            .encode_dump(device_id, &bank, test.slot, &mutated_unpacked)
            .map_err(|e| e.to_string())?;

        if let Some(exp_hex) = &test.expected_mutated_hex {
            let expected = exp_hex.parse_messages().map_err(|e| e.to_string())?;
            if emitted != expected {
                let got_s: Vec<String> = emitted.iter().map(|m| format_hex_bytes(m)).collect();
                let exp_s: Vec<String> = expected.iter().map(|m| format_hex_bytes(m)).collect();
                return Err(format!(
                    "mutated wire mismatch:\n  expected: {exp_s:?}\n  got:      {got_s:?}"
                ));
            }
        } else {
            let re_unpacked = storage.unpack_dump(&emitted).map_err(|e| e.to_string())?;
            let (_, re_params) = storage
                .decode_params(&re_unpacked)
                .map_err(|e| e.to_string())?;
            for (k, &exp_v) in mutate {
                match re_params.get(k) {
                    Some(&got_v) if got_v == exp_v => {}
                    other => {
                        return Err(format!(
                            "round-trip mutated param '{k}' mismatch: expected {exp_v}, got {other:?}"
                        ));
                    }
                }
            }
        }
    }

    Ok(())
}

// ---------------------------------------------------------------------------
// Internal Helpers
// ---------------------------------------------------------------------------

fn frame_has_checksum_token(tokens: &[FrameToken]) -> bool {
    tokens
        .iter()
        .any(|t| matches!(t, FrameToken::Var(v) if v == "$checksum"))
}

/// Checks whether `msg` matches the leading command prefix of `tokens` (including any `$device_id`
/// 1-byte wildcard up to the first non-device-id variable token) and ends with `0xF7` when the
/// template ends with `0xF7`.
fn frame_matches_header_prefix(msg: &[u8], tokens: &[FrameToken]) -> bool {
    if tokens.is_empty() || msg.is_empty() {
        return false;
    }
    if matches!(tokens.last(), Some(FrameToken::Byte(0xF7))) && msg.last() != Some(&0xF7) {
        return false;
    }
    let mut pos = 0usize;
    let mut matched_literal_after_f0 = false;
    for tok in tokens {
        match tok {
            FrameToken::Byte(expected) => {
                if msg.get(pos) != Some(expected) {
                    return false;
                }
                if pos > 0 {
                    matched_literal_after_f0 = true;
                }
                pos += 1;
            }
            FrameToken::Var(v)
                if matches!(
                    v.as_str(),
                    "$device_id"
                        | "$korg_3n"
                        | "$yamaha_2n"
                        | "$yamaha_1n"
                        | "$yamaha_dev"
                        | "$dev_1n"
                        | "$yamaha_0n"
                ) =>
            {
                let Some(&b) = msg.get(pos) else {
                    return false;
                };
                if b > 0x7F {
                    return false;
                }
                let ok = match v.as_str() {
                    "$korg_3n" => (b & 0xF0) == 0x30,
                    "$yamaha_2n" => (b & 0xF0) == 0x20,
                    "$yamaha_1n" | "$yamaha_dev" | "$dev_1n" => (b & 0xF0) == 0x10,
                    "$yamaha_0n" => (b & 0xF0) == 0x00,
                    _ => true,
                };
                if !ok {
                    return false;
                }
                pos += 1;
            }
            FrameToken::Var(_) => break,
        }
    }
    matched_literal_after_f0
}

fn ensure_all_7bit(context: &str, bytes: &[u8]) -> Result<(), StorageError> {
    for &b in bytes {
        if b > 0x7F {
            return Err(StorageError::InvalidDataByte {
                context: context.to_string(),
                byte: b,
            });
        }
    }
    Ok(())
}

fn field_byte_len(field: &StorageFieldMap) -> usize {
    match field.encoding {
        FieldEncoding::U7 | FieldEncoding::I7Offset64 | FieldEncoding::U8 | FieldEncoding::I8 => 1,
        FieldEncoding::U14Le | FieldEncoding::I14TwosCompLe | FieldEncoding::U14Be => 2,
        FieldEncoding::Bitfield => (field.bit_offset as usize + field.bit_width as usize).div_ceil(8),
    }
}

fn read_field_raw(data: &[u8], field: &StorageFieldMap) -> Result<i32, StorageError> {
    let off = field.offset;
    let need = field_byte_len(field);
    if off.checked_add(need).is_none_or(|end| end > data.len()) {
        return Err(StorageError::InvalidLength {
            context: format!("field '{}'", field.param_id),
            expected: off.saturating_add(need),
            actual: data.len(),
        });
    }
    match field.encoding {
        FieldEncoding::U7 => Ok(decode_u7(&data[off..off + 1])?),
        FieldEncoding::I7Offset64 => Ok(decode_i7_offset64(&data[off..off + 1])?),
        FieldEncoding::U8 => Ok(data[off] as i32),
        FieldEncoding::I8 => Ok((data[off] as i8) as i32),
        FieldEncoding::U14Le => Ok(decode_u14_le(&data[off..off + 2])?),
        FieldEncoding::I14TwosCompLe => Ok(decode_i14_twos_comp_le(&data[off..off + 2])?),
        FieldEncoding::U14Be => Ok(decode_u14_be(&data[off..off + 2])?),
        FieldEncoding::Bitfield => Ok(read_bitfield(
            data,
            off,
            field.bit_offset,
            field.bit_width,
            field.signed,
        )?),
    }
}

fn write_field_raw(data: &mut [u8], field: &StorageFieldMap, raw: i32) -> Result<(), StorageError> {
    let off = field.offset;
    let need = field_byte_len(field);
    if off.checked_add(need).is_none_or(|end| end > data.len()) {
        return Err(StorageError::InvalidLength {
            context: format!("field '{}'", field.param_id),
            expected: off.saturating_add(need),
            actual: data.len(),
        });
    }
    match field.encoding {
        FieldEncoding::U7 => {
            data[off] = encode_u7(raw)?[0];
        }
        FieldEncoding::I7Offset64 => {
            data[off] = encode_i7_offset64(raw)?[0];
        }
        FieldEncoding::U8 => {
            if !(0..=255).contains(&raw) {
                return Err(HookError::ValueOutOfRange {
                    hook: "u8".into(),
                    value: raw as i64,
                    min: 0,
                    max: 255,
                }
                .into());
            }
            data[off] = raw as u8;
        }
        FieldEncoding::I8 => {
            if !(-128..=127).contains(&raw) {
                return Err(HookError::ValueOutOfRange {
                    hook: "i8".into(),
                    value: raw as i64,
                    min: -128,
                    max: 127,
                }
                .into());
            }
            data[off] = raw as i8 as u8;
        }
        FieldEncoding::U14Le => {
            let b = encode_u14_le(raw)?;
            data[off..off + 2].copy_from_slice(&b);
        }
        FieldEncoding::I14TwosCompLe => {
            let b = encode_i14_twos_comp_le(raw)?;
            data[off..off + 2].copy_from_slice(&b);
        }
        FieldEncoding::U14Be => {
            let b = encode_u14_be(raw)?;
            data[off..off + 2].copy_from_slice(&b);
        }
        FieldEncoding::Bitfield => {
            write_bitfield(data, off, field.bit_offset, field.bit_width, raw)?;
        }
    }
    Ok(())
}

struct RenderParams<'a> {
    device_id: u8,
    bank: &'a StorageBank,
    slot: u16,
    packet_num: usize,
    packet_count: usize,
    addr_4b: Option<[u8; 4]>,
    size_4b: Option<[u8; 4]>,
    payload: &'a [u8],
}

fn render_frame(tokens: &[FrameToken], p: RenderParams<'_>) -> Result<Vec<u8>, StorageError> {
    let rom_id = p.bank.rom_id.unwrap_or(0);
    let mut out = Vec::with_capacity(tokens.len() + p.payload.len());
    for tok in tokens {
        match tok {
            FrameToken::Byte(b) => out.push(*b),
            FrameToken::Var(var) => match var.as_str() {
                "$device_id" => out.push(p.device_id & 0x7F),
                "$korg_3n" => out.push(0x30 | (p.device_id & 0x0F)),
                "$yamaha_2n" => out.push(0x20 | (p.device_id & 0x0F)),
                "$yamaha_1n" | "$yamaha_dev" | "$dev_1n" => {
                    out.push(0x10 | (p.device_id & 0x0F));
                }
                "$yamaha_0n" => out.push(p.device_id & 0x0F),
                "$bank" | "$bank_lsb" | "$bank_wire_id" => out.push((p.bank.wire_id & 0x7F) as u8),
                "$bank_msb" => out.push(((p.bank.wire_id >> 7) & 0x7F) as u8),
                "$bank_14le" => out.extend_from_slice(&encode_u14_le(p.bank.wire_id as i32)?),
                "$bank_14be" => out.extend_from_slice(&encode_u14_be(p.bank.wire_id as i32)?),
                "$slot" | "$slot_lsb" => out.push((p.slot & 0x7F) as u8),
                "$slot_msb" => out.push(((p.slot >> 7) & 0x7F) as u8),
                "$slot_14le" => out.extend_from_slice(&encode_u14_le(p.slot as i32)?),
                "$slot_14be" => out.extend_from_slice(&encode_u14_be(p.slot as i32)?),
                "$rom_id" | "$rom_id_lsb" => out.push((rom_id & 0x7F) as u8),
                "$rom_id_msb" => out.push(((rom_id >> 7) & 0x7F) as u8),
                "$rom_id_14le" => out.extend_from_slice(&encode_u14_le(rom_id as i32)?),
                "$rom_id_14be" => out.extend_from_slice(&encode_u14_be(rom_id as i32)?),
                "$packet_num" | "$packet_num_lsb" => out.push((p.packet_num & 0x7F) as u8),
                "$packet_num_14le" => out.extend_from_slice(&encode_u14_le(p.packet_num as i32)?),
                "$packet_count" | "$packet_count_lsb" => out.push((p.packet_count & 0x7F) as u8),
                "$packet_count_14le" => {
                    out.extend_from_slice(&encode_u14_le(p.packet_count as i32)?)
                }
                "$byte_count_lsb" => out.push((p.payload.len() & 0x7F) as u8),
                "$byte_count_msb" => out.push(((p.payload.len() >> 7) & 0x7F) as u8),
                "$byte_count_14le" => {
                    out.extend_from_slice(&encode_u14_le(p.payload.len() as i32)?)
                }
                "$byte_count_14be" => {
                    out.extend_from_slice(&encode_u14_be(p.payload.len() as i32)?)
                }
                "$byte_count_28le" => {
                    out.extend_from_slice(&encode_u28_le(p.payload.len() as u32)?)
                }
                "$addr_4b" => {
                    let addr = p.addr_4b.unwrap_or([0, 0, 0, 0]);
                    out.extend_from_slice(&addr);
                }
                "$size_4b" => {
                    let sz = p.size_4b.unwrap_or([0, 0, 0, 0]);
                    out.extend_from_slice(&sz);
                }
                "$payload" | "$data" => out.extend_from_slice(p.payload),
                // Placeholder byte filled after frame completion using StorageChecksum offsets
                "$checksum" => out.push(0x00),
                other => return Err(StorageError::UnexpectedToken(other.to_string())),
            },
        }
    }
    Ok(out)
}

#[cfg(test)]
mod tests {
    use super::*;
    use crate::profile::{
        Addressing, AddressingStrategy, BatchEdit, Capabilities, CodecDef, CodecKind,
        PacketDelayMs, ParamDefault, ParameterDef, ProfileMeta, SemanticBlock, SysexDeviceId,
        ValueType,
    };

    fn make_test_bank(id: &str, writable: bool, medium: StorageMedium, reserved: Vec<[u16; 2]>) -> StorageBank {
        StorageBank {
            id: id.into(),
            label: id.into(),
            wire_id: 2,
            rom_id: Some(14),
            slot_start: 0,
            slot_end: 127,
            writable,
            medium,
            reserved_slots: reserved,
            select_cc0: Some(0),
            select_cc32: Some(2),
            select_sysex: None,
        }
    }

    #[test]
    fn slot_writability_and_reserved_guard() {
        let rom_bank = make_test_bank("rom0", false, StorageMedium::Rom, vec![]);
        let ram_bank = make_test_bank("user3", true, StorageMedium::Flash, vec![[112, 127]]);
        let spec = StorageSpec {
            tier: StorageTier::SlotReadWriteWithNames,
            verification: VerificationTier::OfficialBeta,
            preserve_unknown_bytes: true,
            edit_buffer: None,
            banks: vec![rom_bank, ram_bank],
            discovery: None,
            transfer: StorageTransfer::default(),
            packing: StoragePacking::default(),
            checksum: StorageChecksum::default(),
            name_query: Some(NameQuerySpec {
                request_frame: vec![FrameToken::Byte(0xF0), FrameToken::Var("$slot".into()), FrameToken::Byte(0xF7)],
                response_match: vec![FrameToken::Byte(0xF0)],
                name_offset: 6,
                name_len: 16,
                category_separator: Some(":".into()),
            }),
            name_format: NameFormatSpec {
                offset: 0,
                length: 16,
                ..NameFormatSpec::default()
            },
            field_map: vec![],
            quirks: StorageQuirks {
                requires_memory_protect_off: true,
                ..StorageQuirks::default()
            },
        };

        assert!(matches!(
            spec.check_slot_writable("rom0", 0),
            Err(StorageError::SlotReadOnly { .. })
        ));
        assert!(matches!(
            spec.check_slot_writable("user3", 112),
            Err(StorageError::SlotReserved { .. })
        ));
        assert!(matches!(
            spec.check_slot_writable("user3", 127),
            Err(StorageError::SlotReserved { .. })
        ));
        assert!(spec.check_slot_writable("user3", 111).is_ok());
        assert!(matches!(
            spec.check_slot_writable("user3", 200),
            Err(StorageError::SlotOutOfRange { .. })
        ));

        let summary = spec.to_compiled_summary();
        let json = serde_json::to_string(&summary).unwrap();
        assert!(summary.supports_fast_name_scan);
        assert!(summary.requires_memory_protect_off);
        assert_eq!(summary.name_max_len, 16);
        assert!(!json.contains("request_frame"));
        assert!(!json.contains("field_map"));
        assert!(!json.contains("payload_offset"));
    }

    #[test]
    fn name_format_uppercase_fixed_chars_and_offset() {
        let mut fixed = BTreeMap::new();
        fixed.insert(3, ':');
        let fmt = NameFormatSpec {
            offset: 0,
            length: 12,
            encoding: "ascii_fixed".into(),
            uppercase: true,
            fixed_chars: fixed,
            ascii_offset: 0,
        };
        let enc = fmt.format_name("padXWarm");
        assert_eq!(&enc, b"PAD:WARM    ");
        assert_eq!(fmt.parse_name(&enc), "PAD:WARM");

        let offset_fmt = NameFormatSpec {
            offset: 0,
            length: 4,
            encoding: "ascii_fixed".into(),
            uppercase: false,
            fixed_chars: BTreeMap::new(),
            ascii_offset: -32,
        };
        let enc2 = offset_fmt.format_name("AB");
        assert_eq!(enc2, [b'A' - 32, b'B' - 32, 0, 0]);
        assert_eq!(offset_fmt.parse_name(&enc2), "AB");
    }

    #[test]
    fn single_packet_packed_7to8_preserves_unknown_bytes() {
        let spec = StorageSpec {
            tier: StorageTier::SlotReadWrite,
            verification: VerificationTier::OfficialBeta,
            preserve_unknown_bytes: true,
            edit_buffer: None,
            banks: vec![make_test_bank("user", true, StorageMedium::Ram, vec![])],
            discovery: None,
            transfer: StorageTransfer {
                kind: TransferKind::SinglePacket,
                request_frame: vec![
                    FrameToken::Byte(0xF0),
                    FrameToken::Byte(0x01),
                    FrameToken::Var("$bank".into()),
                    FrameToken::Var("$slot".into()),
                    FrameToken::Byte(0xF7),
                ],
                write_frame: vec![
                    FrameToken::Byte(0xF0),
                    FrameToken::Byte(0x01),
                    FrameToken::Var("$device_id".into()),
                    FrameToken::Var("$bank".into()),
                    FrameToken::Var("$slot".into()),
                    FrameToken::Var("$payload".into()),
                    FrameToken::Var("$checksum".into()),
                    FrameToken::Byte(0xF7),
                ],
                ..StorageTransfer::default()
            },
            packing: StoragePacking {
                codec: PackingCodec::Packed7to8Lsb,
                payload_offset: 5,
                unpacked_len: 16,
            },
            checksum: StorageChecksum {
                hook: "sum_mod128".into(),
                accept_7f_wildcard: false,
                over: ChecksumOver::Wire,
                start_offset: 5,
                end_offset_from_end: 2,
            },
            name_query: None,
            name_format: NameFormatSpec {
                offset: 0,
                length: 8,
                ..NameFormatSpec::default()
            },
            field_map: vec![
                StorageFieldMap {
                    param_id: "cutoff".into(),
                    offset: 8,
                    encoding: FieldEncoding::U8,
                    bit_offset: 0,
                    bit_width: 0,
                    signed: false,
                    value_table: None,
                    value_offset: 0,
                },
                StorageFieldMap {
                    param_id: "flags".into(),
                    offset: 9,
                    encoding: FieldEncoding::Bitfield,
                    bit_offset: 2,
                    bit_width: 3,
                    signed: false,
                    value_table: None,
                    value_offset: 0,
                },
                StorageFieldMap {
                    param_id: "mode".into(),
                    offset: 10,
                    encoding: FieldEncoding::U8,
                    bit_offset: 0,
                    bit_width: 0,
                    signed: false,
                    value_table: Some(vec![10, 20, 40, 80]),
                    value_offset: 0,
                },
            ],
            quirks: StorageQuirks::default(),
        };

        let mut base = vec![0xDE, 0xAD, 0xBE, 0xEF, 0xCA, 0xFE, 0xBA, 0xBE, 0x40, 0b1100_1001, 0x02, 0xF1, 0xF2, 0xF3, 0xF4, 0xF5];
        base[0..8].copy_from_slice(b"INIT    ");
        let bank = spec.bank_by_id("user").unwrap();
        let req = spec.render_request_frame(0, bank, 5).unwrap();
        assert_eq!(req, [0xF0, 0x01, 0x02, 0x05, 0xF7]);
        assert!(matches!(
            spec.render_request_frame(0x7F, bank, 5),
            Err(StorageError::BroadcastIdRefused)
        ));

        let frames = spec.encode_dump(0, bank, 5, &base).unwrap();
        assert_eq!(frames.len(), 1);
        let unpacked = spec.unpack_dump(&frames).unwrap();
        assert_eq!(unpacked, base);

        let (name, params) = spec.decode_params(&unpacked).unwrap();
        assert_eq!(name, "INIT");
        assert_eq!(params["cutoff"], 0x40);
        assert_eq!(params["flags"], 0b010);
        assert_eq!(params["mode"], 40);

        let updates = BTreeMap::from([
            ("cutoff".into(), 0xC8),
            ("flags".into(), 5),
            ("mode".into(), 80),
        ]);
        let mutated = spec.apply_params_to_base(&unpacked, Some("LEAD"), &updates).unwrap();
        assert_eq!(&mutated[0..8], b"LEAD    ");
        assert_eq!(mutated[8], 0xC8);
        assert_eq!(mutated[9] & 0b1110_0011, 0b1100_0001); // neighboring bits preserved
        assert_eq!(mutated[10], 3);
        assert_eq!(&mutated[11..], &[0xF1, 0xF2, 0xF3, 0xF4, 0xF5]); // unknown bytes untouched

        // Corrupted checksum rejected
        let mut bad = frames[0].clone();
        let len = bad.len();
        bad[len - 2] ^= 0x01;
        assert!(matches!(
            spec.unpack_dump(&[bad]),
            Err(StorageError::ChecksumMismatch { .. })
        ));
    }

    #[test]
    fn multi_packet_chunked_emu_checksum_wildcard_round_trip() {
        let spec = StorageSpec {
            tier: StorageTier::SlotReadWriteWithNames,
            verification: VerificationTier::OfficialBeta,
            preserve_unknown_bytes: true,
            edit_buffer: None,
            banks: vec![make_test_bank("user0", true, StorageMedium::Flash, vec![])],
            discovery: None,
            transfer: StorageTransfer {
                kind: TransferKind::MultiPacketChunked,
                request_frame: vec![],
                write_frame: vec![
                    FrameToken::Byte(0xF0),
                    FrameToken::Byte(0x18),
                    FrameToken::Byte(0x0F),
                    FrameToken::Var("$device_id".into()),
                    FrameToken::Byte(0x55),
                    FrameToken::Byte(0x10),
                    FrameToken::Byte(0x04),
                    FrameToken::Var("$packet_num".into()),
                    FrameToken::Var("$payload".into()),
                    FrameToken::Var("$checksum".into()),
                    FrameToken::Byte(0xF7),
                ],
                max_packet_payload_bytes: Some(8),
                closed_loop: Some(ClosedLoopBytes::default()),
                ..StorageTransfer::default()
            },
            packing: StoragePacking {
                codec: PackingCodec::Raw7bit,
                payload_offset: 8,
                unpacked_len: 20,
            },
            checksum: StorageChecksum {
                hook: "emu_ones_comp_7f_skip".into(),
                accept_7f_wildcard: true,
                over: ChecksumOver::Wire,
                start_offset: 8,
                end_offset_from_end: 2,
            },
            name_query: None,
            name_format: NameFormatSpec::default(),
            field_map: vec![],
            quirks: StorageQuirks::default(),
        };

        let bank = spec.bank_by_id("user0").unwrap();
        let data: Vec<u8> = (0..20u8).collect();
        let mut frames = spec.encode_dump(0, bank, 1, &data).unwrap();
        assert_eq!(frames.len(), 3); // 8 + 8 + 4
        assert_eq!(frames[0][7], 0);
        assert_eq!(frames[1][7], 1);
        assert_eq!(frames[2][7], 2);

        // Replace checksum in packet 1 with E-MU 0x7F skip sentinel
        let p1_len = frames[1].len();
        frames[1][p1_len - 2] = 0x7F;
        let unpacked = spec.unpack_dump(&frames).unwrap();
        assert_eq!(unpacked, data);
    }

    #[test]
    fn multi_block_addressed_roland_round_trip() {
        let spec = StorageSpec {
            tier: StorageTier::SlotReadWriteWithNames,
            verification: VerificationTier::OfficialBeta,
            preserve_unknown_bytes: true,
            edit_buffer: None,
            banks: vec![make_test_bank("user", true, StorageMedium::Ram, vec![])],
            discovery: None,
            transfer: StorageTransfer {
                kind: TransferKind::MultiBlockAddressed,
                request_frame: vec![],
                write_frame: vec![
                    FrameToken::Byte(0xF0),
                    FrameToken::Byte(0x41),
                    FrameToken::Var("$device_id".into()),
                    FrameToken::Byte(0x6A),
                    FrameToken::Byte(0x12),
                    FrameToken::Var("$addr_4b".into()),
                    FrameToken::Var("$payload".into()),
                    FrameToken::Var("$checksum".into()),
                    FrameToken::Byte(0xF7),
                ],
                blocks: vec![
                    AddressBlockDef {
                        id: "common".into(),
                        addr_base_4b: [0x11, 0x00, 0x00, 0x00],
                        size_4b: [0x00, 0x00, 0x00, 0x04],
                        payload_offset: 9,
                        ..AddressBlockDef::default()
                    },
                    AddressBlockDef {
                        id: "tone1".into(),
                        addr_base_4b: [0x11, 0x00, 0x10, 0x00],
                        size_4b: [0x00, 0x00, 0x00, 0x06],
                        payload_offset: 9,
                        ..AddressBlockDef::default()
                    },
                ],
                ..StorageTransfer::default()
            },
            packing: StoragePacking {
                codec: PackingCodec::Raw7bit,
                payload_offset: 9,
                unpacked_len: 10,
            },
            checksum: StorageChecksum {
                hook: "roland_mod128_checksum".into(),
                accept_7f_wildcard: false,
                over: ChecksumOver::Wire,
                start_offset: 5,
                end_offset_from_end: 2,
            },
            name_query: None,
            name_format: NameFormatSpec::default(),
            field_map: vec![],
            quirks: StorageQuirks::default(),
        };

        let bank = spec.bank_by_id("user").unwrap();
        let payload: Vec<u8> = (10..20u8).collect();
        let frames = spec.encode_dump(0x10, bank, 2, &payload).unwrap();
        assert_eq!(frames.len(), 2);
        assert_eq!(&frames[0][5..9], &[0x11, 0x00, 0x00, 0x02]);
        assert_eq!(&frames[1][5..9], &[0x11, 0x00, 0x10, 0x02]);
        let unpacked = spec.unpack_dump(&frames).unwrap();
        assert_eq!(unpacked, payload);
    }

    #[test]
    fn bank_container_extract_and_splice_preserves_siblings() {
        let spec = StorageSpec {
            tier: StorageTier::BankContainer,
            verification: VerificationTier::OfficialBeta,
            preserve_unknown_bytes: true,
            edit_buffer: None,
            banks: vec![make_test_bank("ram", true, StorageMedium::Ram, vec![])],
            discovery: None,
            transfer: StorageTransfer {
                kind: TransferKind::BankContainer,
                bank_container: Some(BankContainerDef {
                    slots_per_bank: 4,
                    slot_stride_bytes: 8,
                    header_bytes: 3,
                    footer_bytes: 2,
                }),
                ..StorageTransfer::default()
            },
            packing: StoragePacking::default(),
            checksum: StorageChecksum::default(),
            name_query: None,
            name_format: NameFormatSpec::default(),
            field_map: vec![],
            quirks: StorageQuirks::default(),
        };

        let mut bank_buf = vec![0xA1, 0xA2, 0xA3]; // header
        for s in 0u8..4 {
            bank_buf.extend_from_slice(&[s * 10; 8]);
        }
        bank_buf.extend_from_slice(&[0xB1, 0xB2]); // footer

        assert_eq!(spec.extract_bank_slot(&bank_buf, 2).unwrap(), vec![20; 8]);
        let new_slot = vec![0x77; 8];
        let spliced = spec.splice_bank_container(&bank_buf, 2, &new_slot).unwrap();
        assert_eq!(&spliced[0..3], &[0xA1, 0xA2, 0xA3]);
        assert_eq!(spec.extract_bank_slot(&spliced, 0).unwrap(), vec![0; 8]);
        assert_eq!(spec.extract_bank_slot(&spliced, 1).unwrap(), vec![10; 8]);
        assert_eq!(spec.extract_bank_slot(&spliced, 2).unwrap(), vec![0x77; 8]);
        assert_eq!(spec.extract_bank_slot(&spliced, 3).unwrap(), vec![30; 8]);
        assert_eq!(&spliced[spliced.len() - 2..], &[0xB1, 0xB2]);
    }

    #[test]
    fn profile_v02_storage_golden_round_trip() {
        let mut profile = Profile {
            schema: crate::profile::PROFILE_SCHEMA_V02.into(),
            meta: ProfileMeta {
                id: "test_synth".into(),
                manufacturer: "Test".into(),
                model: "T1".into(),
                family: "test".into(),
                profile_version: "0.2.0".into(),
                license: "MIT".into(),
                rom_disclaimer: String::new(),
                readiness: None,
            },
            param_table_csv: None,
            capabilities: Capabilities {
                two_way: true,
                multitimbral_parts: 1,
                midi_inputs: 1,
                midi_outputs: 1,
                edit_buffer_mode: "ram".into(),
                edit_buffer_scope: "single_shared".into(),
                user_storage_type: "ram".into(),
                scratch_user_slots: None,
                sysex_device_id: SysexDeviceId {
                    min: 0,
                    max: 126,
                    default: 0,
                    broadcast: Some(0x7F),
                    allow_broadcast_writes: false,
                    allow_broadcast_dump_requests: false,
                    identity_inquiry_only: false,
                },
                batch_edit: BatchEdit {
                    enabled: false,
                    max_pairs_playing: 1,
                    max_pairs_idle: 1,
                    spec_hard_max_pairs: 1,
                },
                packet_delay_ms: PacketDelayMs {
                    min: 1,
                    max: 100,
                    default: 10,
                    safe_fallback: 25,
                    dump_upload_min_ms: None,
                },
                max_sysex_bps_playing: 625,
                max_sysex_bps_idle: 1250,
                supports_running_status: false,
            },
            setup_checklist: vec![],
            addressing: Addressing {
                strategy: AddressingStrategy::SinglePart,
                part_base_offset: 1,
                channel_select_param_id_wire: None,
                preset_select_param_id_wire: None,
                layer_select_param_id_wire: None,
                edit_buffer_preset_value: None,
                all_layers_value: None,
            },
            codecs: BTreeMap::from([(
                "cc".into(),
                CodecDef {
                    kind: CodecKind::MidiCc,
                    frame: vec![],
                    id_encoding: None,
                    val_encoding: None,
                    checksum: None,
                    batch_group_by: None,
                },
            )]),
            dumps: BTreeMap::new(),
            semantic_blocks: vec![SemanticBlock {
                id: "filter".into(),
                block_type: "filter".into(),
                label: "Filter".into(),
                count: None,
                slots: None,
                modes: vec![],
            }],
            parameters: vec![ParameterDef {
                id: "cutoff".into(),
                index: 0,
                block: "filter".into(),
                role: None,
                label: "Cutoff".into(),
                short_label: None,
                value_type: ValueType::Int,
                range: [0, 127],
                default: ParamDefault::Int(64),
                unit: None,
                enum_values: vec![],
                display_map: None,
                codec_ref: "cc".into(),
                layer_context: Some(-1),
                param_id_ref: None,
                param_id_wire: None,
                addr_4b: None,
                fast_path_cc: Some(74),
                fast_path_nrpn: None,
                cc_wire_mode: None,
                cc_value_table: vec![],
                scope: None,
                automatable_priority: 1,
            }],
            golden_tests: vec![],
            storage: Some(StorageSpec {
                tier: StorageTier::SlotReadWrite,
                verification: VerificationTier::Draft,
                preserve_unknown_bytes: true,
                edit_buffer: None,
                banks: vec![make_test_bank("ram", true, StorageMedium::Ram, vec![])],
                discovery: None,
                transfer: StorageTransfer {
                    kind: TransferKind::SinglePacket,
                    write_frame: vec![
                        FrameToken::Byte(0xF0),
                        FrameToken::Byte(0x7D),
                        FrameToken::Var("$slot".into()),
                        FrameToken::Var("$payload".into()),
                        FrameToken::Var("$checksum".into()),
                        FrameToken::Byte(0xF7),
                    ],
                    ..StorageTransfer::default()
                },
                packing: StoragePacking {
                    codec: PackingCodec::NibblizeLe,
                    payload_offset: 3,
                    unpacked_len: 5,
                },
                checksum: StorageChecksum {
                    hook: "yamaha_twos_comp_7bit".into(),
                    accept_7f_wildcard: false,
                    over: ChecksumOver::Wire,
                    start_offset: 3,
                    end_offset_from_end: 2,
                },
                name_query: None,
                name_format: NameFormatSpec {
                    offset: 0,
                    length: 4,
                    ..NameFormatSpec::default()
                },
                field_map: vec![StorageFieldMap {
                    param_id: "cutoff".into(),
                    offset: 4,
                    encoding: FieldEncoding::U7,
                    bit_offset: 0,
                    bit_width: 0,
                    signed: false,
                    value_table: None,
                    value_offset: 0,
                }],
                quirks: StorageQuirks::default(),
            }),
            storage_golden_tests: vec![],
            schema_hash: String::new(),
            csv_rows: BTreeMap::new(),
        };

        let bank = profile.storage.as_ref().unwrap().bank_by_id("ram").unwrap().clone();
        let raw = b"TEST\x40".to_vec();
        let wire = profile.storage.as_ref().unwrap().encode_dump(0, &bank, 3, &raw).unwrap();
        profile.storage_golden_tests.push(StorageGoldenTest {
            name: "init_nibble_dump".into(),
            bank_id: "ram".into(),
            slot: 3,
            rom_id: None,
            dump_hex: OneOrManyHex::One(format_hex_bytes(&wire[0])),
            expected_name: "TEST".into(),
            expected_params: BTreeMap::from([("cutoff".into(), 64)]),
            mutate_params: Some(BTreeMap::from([("cutoff".into(), 100)])),
            expected_mutated_hex: None,
        });

        profile.validate_and_finalize().unwrap();
        let report = run_storage_golden_tests(&profile).unwrap();
        assert!(report.is_ok(), "failures: {:?}", report.failures);
        assert_eq!(report.passed, 1);

        let compiled = profile.to_compiled_schema();
        assert!(compiled.storage.is_some());
    }

    #[test]
    fn unpacked_to_wire_nibblized_matrix1000_round_trip() {
        let spec = StorageSpec {
            tier: StorageTier::SlotReadWrite,
            verification: VerificationTier::OfficialBeta,
            preserve_unknown_bytes: true,
            edit_buffer: None,
            banks: vec![make_test_bank("user", true, StorageMedium::Ram, vec![])],
            discovery: None,
            transfer: StorageTransfer {
                kind: TransferKind::SinglePacket,
                write_frame: vec![
                    FrameToken::Byte(0xF0),
                    FrameToken::Byte(0x10),
                    FrameToken::Byte(0x06),
                    FrameToken::Byte(0x01),
                    FrameToken::Var("$slot".into()),
                    FrameToken::Var("$payload".into()),
                    FrameToken::Var("$checksum".into()),
                    FrameToken::Byte(0xF7),
                ],
                ..StorageTransfer::default()
            },
            packing: StoragePacking {
                codec: PackingCodec::NibblizeLe,
                payload_offset: 5,
                unpacked_len: 134,
            },
            checksum: StorageChecksum {
                hook: "sum_mod128".into(),
                accept_7f_wildcard: false,
                over: ChecksumOver::UnpackedToWire,
                start_offset: 0,
                end_offset_from_end: 2,
            },
            name_query: None,
            name_format: NameFormatSpec {
                offset: 0,
                length: 8,
                ..NameFormatSpec::default()
            },
            field_map: vec![],
            quirks: StorageQuirks::default(),
        };

        let bank = spec.bank_by_id("user").unwrap();
        let mut raw = vec![0x42u8; 134];
        raw[0..8].copy_from_slice(b"MATRIX  ");
        raw[10] = 0xAB; // high bit set to verify unpacked (not nibblized) sum_mod128

        let frames = spec.encode_dump(0, bank, 7, &raw).unwrap();
        assert_eq!(frames.len(), 1);
        assert_eq!(frames[0].len(), 275); // 5 hdr + 268 nibbles + 1 cksum + 1 F7
        let expected_ck: u8 = (raw.iter().map(|&b| b as u32).sum::<u32>() & 0x7F) as u8;
        assert_eq!(frames[0][273], expected_ck);
        assert_eq!(frames[0][274], 0xF7);

        let unpacked = spec.unpack_dump(&frames).unwrap();
        assert_eq!(unpacked, raw);

        // Corrupt wire checksum -> rejected
        let mut bad = frames[0].clone();
        bad[273] ^= 0x01;
        assert!(matches!(
            spec.unpack_dump(&[bad]),
            Err(StorageError::ChecksumMismatch { .. })
        ));
    }

    #[test]
    fn emu_write_header_frame_10_03_and_7f_hook_delegation() {
        let spec = StorageSpec {
            tier: StorageTier::SlotReadWriteWithNames,
            verification: VerificationTier::OfficialBeta,
            preserve_unknown_bytes: true,
            edit_buffer: None,
            banks: vec![make_test_bank("user0", true, StorageMedium::Flash, vec![])],
            discovery: None,
            transfer: StorageTransfer {
                kind: TransferKind::MultiPacketChunked,
                request_frame: vec![],
                write_header_frame: vec![
                    FrameToken::Byte(0xF0),
                    FrameToken::Byte(0x18),
                    FrameToken::Byte(0x0F),
                    FrameToken::Var("$device_id".into()),
                    FrameToken::Byte(0x55),
                    FrameToken::Byte(0x10),
                    FrameToken::Byte(0x03),
                    FrameToken::Var("$slot_lsb".into()),
                    FrameToken::Var("$slot_msb".into()),
                    FrameToken::Var("$byte_count_28le".into()),
                    FrameToken::Byte(0x4D),
                    FrameToken::Byte(0x00),
                    FrameToken::Byte(0x00),
                    FrameToken::Byte(0x00),
                    FrameToken::Byte(0x12),
                    FrameToken::Byte(0x00),
                    FrameToken::Byte(0x1C),
                    FrameToken::Byte(0x00),
                    FrameToken::Byte(0x04),
                    FrameToken::Byte(0x00),
                    FrameToken::Byte(0x22),
                    FrameToken::Byte(0x00),
                    FrameToken::Byte(0x03),
                    FrameToken::Byte(0x00),
                    FrameToken::Byte(0x0A),
                    FrameToken::Byte(0x00),
                    FrameToken::Byte(0x24),
                    FrameToken::Byte(0x00),
                    FrameToken::Byte(0x48),
                    FrameToken::Byte(0x00),
                    FrameToken::Var("$rom_id_lsb".into()),
                    FrameToken::Var("$rom_id_msb".into()),
                    FrameToken::Byte(0xF7),
                ],
                write_frame: vec![
                    FrameToken::Byte(0xF0),
                    FrameToken::Byte(0x18),
                    FrameToken::Byte(0x0F),
                    FrameToken::Var("$device_id".into()),
                    FrameToken::Byte(0x55),
                    FrameToken::Byte(0x10),
                    FrameToken::Byte(0x04),
                    FrameToken::Var("$packet_num_lsb".into()),
                    FrameToken::Byte(0x00),
                    FrameToken::Var("$data".into()),
                    FrameToken::Var("$checksum".into()),
                    FrameToken::Byte(0xF7),
                ],
                max_packet_payload_bytes: Some(244),
                closed_loop: Some(ClosedLoopBytes::default()),
                ..StorageTransfer::default()
            },
            packing: StoragePacking {
                codec: PackingCodec::Raw7bit,
                payload_offset: 9,
                unpacked_len: 1502,
            },
            // Exercise `accept_7f_wildcard: false` to prove `verify_slice` delegates
            // directly to `hooks::verify_emu_ones_comp_7f_skip` (where 0x7F is intrinsic).
            checksum: StorageChecksum {
                hook: "emu_ones_comp_7f_skip".into(),
                accept_7f_wildcard: false,
                over: ChecksumOver::Wire,
                start_offset: 9,
                end_offset_from_end: 2,
            },
            name_query: None,
            name_format: NameFormatSpec::default(),
            field_map: vec![],
            quirks: StorageQuirks::default(),
        };

        let mut bank = spec.bank_by_id("user0").unwrap().clone();
        bank.rom_id = Some(14);
        let payload: Vec<u8> = (0..1502).map(|i| (i % 120) as u8).collect();
        let mut frames = spec.encode_dump(0x02, &bank, 5, &payload).unwrap();

        // 1 header packet (`0x10 0x03`, 36 bytes) + 7 data packets (`0x10 0x04`) = 8 frames.
        assert_eq!(frames.len(), 8);
        assert_eq!(frames[0].len(), 36);
        assert_eq!(&frames[0][0..7], &[0xF0, 0x18, 0x0F, 0x02, 0x55, 0x10, 0x03]);
        assert_eq!(&frames[0][7..9], &[0x05, 0x00]); // slot 5
        assert_eq!(&frames[0][9..13], &[0x5E, 0x0B, 0x00, 0x00]); // 1502 in u28_le
        assert_eq!(&frames[0][33..36], &[0x0E, 0x00, 0xF7]); // rom_id 14 untouched (no checksum overwrite!)

        // Header-only buffer must return InvalidLength so LiveDinTransport keeps reading packets 1..=7.
        assert!(matches!(
            spec.unpack_dump(&frames[0..1]),
            Err(StorageError::InvalidLength { .. })
        ));

        // 0x7F sentinel accepted on data packet even with `accept_7f_wildcard: false`.
        let p2_len = frames[2].len();
        frames[2][p2_len - 2] = 0x7F;

        // Unpacks both 8-frame headered dump AND legacy 7-frame headerless dump identically.
        assert_eq!(spec.unpack_dump(&frames).unwrap(), payload);
        assert_eq!(spec.unpack_dump(&frames[1..]).unwrap(), payload);
    }

    #[test]
    fn roland_jv1080_bank_and_slot_addr_bytes_and_multi_block_requests() {
        let mut preset_b = make_test_bank("preset_b", false, StorageMedium::Rom, vec![]);
        preset_b.wire_id = 0x13;
        let mut user = make_test_bank("user", true, StorageMedium::Ram, vec![]);
        user.wire_id = 0x11;

        let spec = StorageSpec {
            tier: StorageTier::SlotReadWriteWithNames,
            verification: VerificationTier::OfficialBeta,
            preserve_unknown_bytes: true,
            edit_buffer: None,
            banks: vec![user.clone(), preset_b.clone()],
            discovery: None,
            transfer: StorageTransfer {
                kind: TransferKind::MultiBlockAddressed,
                request_frame: vec![
                    FrameToken::Byte(0xF0),
                    FrameToken::Byte(0x41),
                    FrameToken::Var("$device_id".into()),
                    FrameToken::Byte(0x6A),
                    FrameToken::Byte(0x11),
                    FrameToken::Var("$addr_4b".into()),
                    FrameToken::Var("$size_4b".into()),
                    FrameToken::Var("$checksum".into()),
                    FrameToken::Byte(0xF7),
                ],
                write_frame: vec![
                    FrameToken::Byte(0xF0),
                    FrameToken::Byte(0x41),
                    FrameToken::Var("$device_id".into()),
                    FrameToken::Byte(0x6A),
                    FrameToken::Byte(0x12),
                    FrameToken::Var("$addr_4b".into()),
                    FrameToken::Var("$data".into()),
                    FrameToken::Var("$checksum".into()),
                    FrameToken::Byte(0xF7),
                ],
                blocks: vec![
                    AddressBlockDef {
                        id: "common".into(),
                        addr_base_4b: [0x11, 0x00, 0x00, 0x00],
                        size_4b: [0x00, 0x00, 0x00, 0x04],
                        payload_offset: 9,
                        bank_addr_byte: Some(0),
                        slot_addr_byte: Some(1),
                    },
                    AddressBlockDef {
                        id: "tone1".into(),
                        addr_base_4b: [0x11, 0x00, 0x10, 0x00],
                        size_4b: [0x00, 0x00, 0x00, 0x06],
                        payload_offset: 9,
                        bank_addr_byte: Some(0),
                        slot_addr_byte: Some(1),
                    },
                ],
                ..StorageTransfer::default()
            },
            packing: StoragePacking {
                codec: PackingCodec::Raw7bit,
                payload_offset: 9,
                unpacked_len: 10,
            },
            checksum: StorageChecksum {
                hook: "roland_mod128_checksum".into(),
                accept_7f_wildcard: false,
                over: ChecksumOver::Wire,
                start_offset: 5,
                end_offset_from_end: 2,
            },
            name_query: None,
            name_format: NameFormatSpec::default(),
            field_map: vec![],
            quirks: StorageQuirks::default(),
        };

        // User bank (0x11), slot 5 modifies addr[1]=0x05 while preserving addr[2..=3] ([0x00,0x00] / [0x10,0x00]).
        let payload: Vec<u8> = (1..=10u8).collect();
        let dt1 = spec.encode_dump(0x10, &user, 5, &payload).unwrap();
        assert_eq!(dt1.len(), 2);
        assert_eq!(&dt1[0][5..9], &[0x11, 0x05, 0x00, 0x00]);
        assert_eq!(&dt1[1][5..9], &[0x11, 0x05, 0x10, 0x00]);
        assert_eq!(spec.unpack_dump(&dt1).unwrap(), payload);

        // Preset B (0x13), slot 42 (0x2A) renders 2 distinct RQ1 request frames with valid Roland checksums.
        let rq1 = spec.render_request_frames(0x10, &preset_b, 42).unwrap();
        assert_eq!(rq1.len(), 2);
        assert_eq!(&rq1[0][5..9], &[0x13, 0x2A, 0x00, 0x00]);
        assert_eq!(&rq1[1][5..9], &[0x13, 0x2A, 0x10, 0x00]);
        for req in &rq1 {
            let ck_idx = req.len() - 2;
            assert!(verify_roland_mod128_checksum(&req[5..ck_idx], req[ck_idx]));
        }
    }
}
