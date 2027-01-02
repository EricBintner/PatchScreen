//! Pure deterministic MIDI/SysEx value codecs and checksum hooks.
//!
//! Adapted in part from `eclab/edisyn` (`d17e899`), Apache-2.0 — Modified by PatchScreen.
//! See `THIRD_PARTY_NOTICES.md`.

use thiserror::Error;

/// Errors returned by value codecs, checksum hooks, and hex parsing.
#[derive(Debug, Error, Clone, PartialEq, Eq)]
pub enum HookError {
    #[error("unknown codec hook: {0}")]
    UnknownHook(String),
    #[error("unknown checksum hook: {0}")]
    UnknownChecksum(String),
    #[error("value {value} out of range [{min}, {max}] for hook {hook}")]
    ValueOutOfRange {
        hook: String,
        value: i64,
        min: i64,
        max: i64,
    },
    #[error("expected {expected} bytes for hook {hook}, got {actual}")]
    InvalidLength {
        hook: String,
        expected: usize,
        actual: usize,
    },
    #[error("invalid MIDI data byte 0x{byte:02X} (> 0x7F) in hook {hook}")]
    InvalidDataByte { hook: String, byte: u8 },
    #[error("invalid nibble byte 0x{byte:02X} (> 0x0F) in hook {hook}")]
    InvalidNibbleByte { hook: String, byte: u8 },
    #[error("invalid ASCII byte 0x{byte:02X} in ascii_fixed")]
    InvalidAsciiByte { byte: u8 },
    #[error("invalid hex byte token '{token}'")]
    InvalidHex { token: String },
    #[error("invalid bitfield spec: byte_offset={byte_offset}, bit_offset={bit_offset}, bit_width={bit_width}, data_len={data_len}")]
    InvalidBitfield {
        byte_offset: usize,
        bit_offset: u8,
        bit_width: u8,
        data_len: usize,
    },
}

fn ensure_7bit(hook: &str, bytes: &[u8]) -> Result<(), HookError> {
    for &b in bytes {
        if b > 0x7F {
            return Err(HookError::InvalidDataByte {
                hook: hook.to_string(),
                byte: b,
            });
        }
    }
    Ok(())
}

fn ensure_len(hook: &str, bytes: &[u8], expected: usize) -> Result<(), HookError> {
    if bytes.len() != expected {
        return Err(HookError::InvalidLength {
            hook: hook.to_string(),
            expected,
            actual: bytes.len(),
        });
    }
    Ok(())
}

// ---------------------------------------------------------------------------
// Value & ID Codecs
// ---------------------------------------------------------------------------

pub fn encode_u7(val: i32) -> Result<[u8; 1], HookError> {
    if !(0..=127).contains(&val) {
        return Err(HookError::ValueOutOfRange {
            hook: "u7".into(),
            value: val as i64,
            min: 0,
            max: 127,
        });
    }
    Ok([(val & 0x7F) as u8])
}

pub fn decode_u7(bytes: &[u8]) -> Result<i32, HookError> {
    ensure_len("u7", bytes, 1)?;
    ensure_7bit("u7", bytes)?;
    Ok(bytes[0] as i32)
}

pub fn encode_i7_offset64(val: i32) -> Result<[u8; 1], HookError> {
    if !(-64..=63).contains(&val) {
        return Err(HookError::ValueOutOfRange {
            hook: "i7_offset64".into(),
            value: val as i64,
            min: -64,
            max: 63,
        });
    }
    Ok([((val + 64) & 0x7F) as u8])
}

pub fn decode_i7_offset64(bytes: &[u8]) -> Result<i32, HookError> {
    ensure_len("i7_offset64", bytes, 1)?;
    ensure_7bit("i7_offset64", bytes)?;
    Ok((bytes[0] as i32) - 64)
}

pub fn encode_u14_le(val: i32) -> Result<[u8; 2], HookError> {
    if !(0..=16_383).contains(&val) {
        return Err(HookError::ValueOutOfRange {
            hook: "u14_le".into(),
            value: val as i64,
            min: 0,
            max: 16_383,
        });
    }
    Ok([(val & 0x7F) as u8, ((val >> 7) & 0x7F) as u8])
}

pub fn decode_u14_le(bytes: &[u8]) -> Result<i32, HookError> {
    ensure_len("u14_le", bytes, 2)?;
    ensure_7bit("u14_le", bytes)?;
    Ok((bytes[0] as i32) | ((bytes[1] as i32) << 7))
}

pub fn encode_u14_be(val: i32) -> Result<[u8; 2], HookError> {
    if !(0..=16_383).contains(&val) {
        return Err(HookError::ValueOutOfRange {
            hook: "u14_be".into(),
            value: val as i64,
            min: 0,
            max: 16_383,
        });
    }
    Ok([((val >> 7) & 0x7F) as u8, (val & 0x7F) as u8])
}

pub fn decode_u14_be(bytes: &[u8]) -> Result<i32, HookError> {
    ensure_len("u14_be", bytes, 2)?;
    ensure_7bit("u14_be", bytes)?;
    Ok(((bytes[0] as i32) << 7) | (bytes[1] as i32))
}

pub fn encode_i14_twos_comp_le(val: i32) -> Result<[u8; 2], HookError> {
    if !(-8_192..=8_191).contains(&val) {
        return Err(HookError::ValueOutOfRange {
            hook: "i14_twos_comp_le".into(),
            value: val as i64,
            min: -8_192,
            max: 8_191,
        });
    }
    let u = val & 0x3FFF;
    Ok([(u & 0x7F) as u8, ((u >> 7) & 0x7F) as u8])
}

pub fn decode_i14_twos_comp_le(bytes: &[u8]) -> Result<i32, HookError> {
    ensure_len("i14_twos_comp_le", bytes, 2)?;
    ensure_7bit("i14_twos_comp_le", bytes)?;
    let raw = (bytes[0] as i32) | ((bytes[1] as i32) << 7);
    if raw >= 8_192 {
        Ok(raw - 16_384)
    } else {
        Ok(raw)
    }
}

pub fn encode_u28_le(val: u32) -> Result<[u8; 4], HookError> {
    if val > 0x0FFF_FFFF {
        return Err(HookError::ValueOutOfRange {
            hook: "u28_le".into(),
            value: val as i64,
            min: 0,
            max: 0x0FFF_FFFF,
        });
    }
    Ok([
        (val & 0x7F) as u8,
        ((val >> 7) & 0x7F) as u8,
        ((val >> 14) & 0x7F) as u8,
        ((val >> 21) & 0x7F) as u8,
    ])
}

pub fn decode_u28_le(bytes: &[u8]) -> Result<u32, HookError> {
    ensure_len("u28_le", bytes, 4)?;
    ensure_7bit("u28_le", bytes)?;
    Ok((bytes[0] as u32)
        | ((bytes[1] as u32) << 7)
        | ((bytes[2] as u32) << 14)
        | ((bytes[3] as u32) << 21))
}

pub fn encode_nibblize_le(val: u8) -> [u8; 2] {
    [val & 0x0F, (val >> 4) & 0x0F]
}

pub fn decode_nibblize_le(bytes: &[u8]) -> Result<u8, HookError> {
    ensure_len("nibblize_le", bytes, 2)?;
    for &b in bytes {
        if b > 0x0F {
            return Err(HookError::InvalidNibbleByte {
                hook: "nibblize_le".into(),
                byte: b,
            });
        }
    }
    Ok(bytes[0] | (bytes[1] << 4))
}

pub fn encode_nibblize_be(val: u8) -> [u8; 2] {
    [(val >> 4) & 0x0F, val & 0x0F]
}

pub fn decode_nibblize_be(bytes: &[u8]) -> Result<u8, HookError> {
    ensure_len("nibblize_be", bytes, 2)?;
    for &b in bytes {
        if b > 0x0F {
            return Err(HookError::InvalidNibbleByte {
                hook: "nibblize_be".into(),
                byte: b,
            });
        }
    }
    Ok((bytes[0] << 4) | bytes[1])
}

pub fn encode_ascii_fixed(text: &str, len: usize) -> Result<Vec<u8>, HookError> {
    let mut out = vec![b' '; len];
    for (i, b) in text.bytes().take(len).enumerate() {
        if b > 0x7F {
            return Err(HookError::InvalidAsciiByte { byte: b });
        }
        out[i] = b;
    }
    Ok(out)
}

pub fn decode_ascii_fixed(bytes: &[u8]) -> Result<String, HookError> {
    for &b in bytes {
        if b > 0x7F {
            return Err(HookError::InvalidAsciiByte { byte: b });
        }
    }
    let s = std::str::from_utf8(bytes)
        .map_err(|_| HookError::InvalidAsciiByte { byte: 0xFF })?
        .trim_end_matches(' ')
        .to_string();
    Ok(s)
}

/// Dispatch value encoding by profile hook name.
pub fn encode_value(hook: &str, value: i32) -> Result<Vec<u8>, HookError> {
    match hook {
        "u7" => Ok(encode_u7(value)?.to_vec()),
        "i7_offset64" => Ok(encode_i7_offset64(value)?.to_vec()),
        "u14_le" => Ok(encode_u14_le(value)?.to_vec()),
        "u14_be" => Ok(encode_u14_be(value)?.to_vec()),
        "i14_twos_comp_le" => Ok(encode_i14_twos_comp_le(value)?.to_vec()),
        "u28_le" => {
            if value < 0 {
                return Err(HookError::ValueOutOfRange {
                    hook: "u28_le".into(),
                    value: value as i64,
                    min: 0,
                    max: 0x0FFF_FFFF,
                });
            }
            Ok(encode_u28_le(value as u32)?.to_vec())
        }
        "nibblize_le" => {
            if !(0..=255).contains(&value) {
                return Err(HookError::ValueOutOfRange {
                    hook: "nibblize_le".into(),
                    value: value as i64,
                    min: 0,
                    max: 255,
                });
            }
            Ok(encode_nibblize_le(value as u8).to_vec())
        }
        "nibblize_be" => {
            if !(0..=255).contains(&value) {
                return Err(HookError::ValueOutOfRange {
                    hook: "nibblize_be".into(),
                    value: value as i64,
                    min: 0,
                    max: 255,
                });
            }
            Ok(encode_nibblize_be(value as u8).to_vec())
        }
        other => Err(HookError::UnknownHook(other.to_string())),
    }
}

/// Dispatch value decoding by profile hook name.
pub fn decode_value(hook: &str, bytes: &[u8]) -> Result<i32, HookError> {
    match hook {
        "u7" => decode_u7(bytes),
        "i7_offset64" => decode_i7_offset64(bytes),
        "u14_le" => decode_u14_le(bytes),
        "u14_be" => decode_u14_be(bytes),
        "i14_twos_comp_le" => decode_i14_twos_comp_le(bytes),
        "u28_le" => {
            let v = decode_u28_le(bytes)?;
            i32::try_from(v).map_err(|_| HookError::ValueOutOfRange {
                hook: "u28_le".into(),
                value: v as i64,
                min: 0,
                max: i32::MAX as i64,
            })
        }
        "nibblize_le" => Ok(decode_nibblize_le(bytes)? as i32),
        "nibblize_be" => Ok(decode_nibblize_be(bytes)? as i32),
        other => Err(HookError::UnknownHook(other.to_string())),
    }
}

/// Dispatch unsigned hardware parameter ID encoding by profile `id_encoding`.
pub fn encode_id(hook: &str, id: u32) -> Result<Vec<u8>, HookError> {
    let as_i32 = |h: &str, max: i64| -> Result<i32, HookError> {
        i32::try_from(id).map_err(|_| HookError::ValueOutOfRange {
            hook: h.into(),
            value: id as i64,
            min: 0,
            max,
        })
    };
    match hook {
        "u7" => encode_u7(as_i32("u7", 127)?).map(|b| b.to_vec()),
        "u14_le" => encode_u14_le(as_i32("u14_le", 16_383)?).map(|b| b.to_vec()),
        "u14_be" => encode_u14_be(as_i32("u14_be", 16_383)?).map(|b| b.to_vec()),
        "u28_le" => encode_u28_le(id).map(|b| b.to_vec()),
        other => Err(HookError::UnknownHook(other.to_string())),
    }
}

/// Dispatch unsigned hardware parameter ID decoding by profile `id_encoding`.
pub fn decode_id(hook: &str, bytes: &[u8]) -> Result<u32, HookError> {
    match hook {
        "u7" => decode_u7(bytes).map(|v| v as u32),
        "u14_le" => decode_u14_le(bytes).map(|v| v as u32),
        "u14_be" => decode_u14_be(bytes).map(|v| v as u32),
        "u28_le" => decode_u28_le(bytes),
        other => Err(HookError::UnknownHook(other.to_string())),
    }
}

// ---------------------------------------------------------------------------
// Packet Encoders / Decoders & Bitfield Helpers
// ---------------------------------------------------------------------------

/// Packs arbitrary 8-bit bytes into 7-bit MIDI-safe bytes using Sequential/DSI
/// MS-bit-stripped LSB-first packing.
///
/// Every 7 data bytes become 8 bytes: a leading high-bit byte
/// `0 G7 F7 E7 D7 C7 B7 A7`, followed by the 7 bytes with their high bit cleared.
/// A trailing partial group of `n` bytes becomes `n + 1` bytes.
pub fn pack_7to8_lsb(data: &[u8]) -> Vec<u8> {
    let rem = data.len() % 7;
    let cap = (data.len() / 7) * 8 + if rem == 0 { 0 } else { rem + 1 };
    let mut out = Vec::with_capacity(cap);
    for group in data.chunks(7) {
        let high_bits = group
            .iter()
            .enumerate()
            .fold(0u8, |acc, (i, &b)| acc | ((b >> 7) << i));
        out.push(high_bits);
        out.extend(group.iter().map(|&b| b & 0x7F));
    }
    out
}

/// Unpacks 7-bit MIDI-safe Sequential/DSI MS-bit-stripped LSB-first packed bytes.
pub fn unpack_7to8_lsb(packed: &[u8]) -> Result<Vec<u8>, HookError> {
    ensure_7bit("packed_7to8_lsb", packed)?;
    let mut out = Vec::with_capacity((packed.len() / 8) * 7 + 7);
    for group in packed.chunks(8) {
        let Some((&high_bits, bytes)) = group.split_first() else {
            continue;
        };
        if bytes.is_empty() {
            return Err(HookError::InvalidLength {
                hook: "packed_7to8_lsb".into(),
                expected: packed.len() + 1,
                actual: packed.len(),
            });
        }
        out.extend(
            bytes
                .iter()
                .enumerate()
                .map(|(i, &b)| b | (((high_bits >> i) & 1) << 7)),
        );
    }
    Ok(out)
}

/// Packs arbitrary 8-bit bytes into 7-bit MIDI-safe bytes using MSB-first packing.
///
/// Every 7 data bytes become 8 bytes: a leading high-bit byte
/// `0 A7 B7 C7 D7 E7 F7 G7`, followed by the 7 bytes with their high bit cleared.
/// A trailing partial group of `n` bytes becomes `n + 1` bytes.
pub fn pack_7to8_msb(data: &[u8]) -> Vec<u8> {
    let rem = data.len() % 7;
    let cap = (data.len() / 7) * 8 + if rem == 0 { 0 } else { rem + 1 };
    let mut out = Vec::with_capacity(cap);
    for group in data.chunks(7) {
        let high_bits = group
            .iter()
            .enumerate()
            .fold(0u8, |acc, (i, &b)| acc | ((b >> 7) << (6 - i)));
        out.push(high_bits);
        out.extend(group.iter().map(|&b| b & 0x7F));
    }
    out
}

/// Unpacks 7-bit MIDI-safe MSB-first packed bytes.
pub fn unpack_7to8_msb(packed: &[u8]) -> Result<Vec<u8>, HookError> {
    ensure_7bit("packed_7to8_msb", packed)?;
    let mut out = Vec::with_capacity((packed.len() / 8) * 7 + 7);
    for group in packed.chunks(8) {
        let Some((&high_bits, bytes)) = group.split_first() else {
            continue;
        };
        if bytes.is_empty() {
            return Err(HookError::InvalidLength {
                hook: "packed_7to8_msb".into(),
                expected: packed.len() + 1,
                actual: packed.len(),
            });
        }
        out.extend(
            bytes
                .iter()
                .enumerate()
                .map(|(i, &b)| b | (((high_bits >> (6 - i)) & 1) << 7)),
        );
    }
    Ok(out)
}

/// Packs 8-bit bytes as pairs of 4-bit nibbles, low nibble first (`[lo, hi]`).
pub fn pack_nibbles_le(data: &[u8]) -> Vec<u8> {
    let mut out = Vec::with_capacity(data.len() * 2);
    for &b in data {
        out.extend_from_slice(&encode_nibblize_le(b));
    }
    out
}

/// Unpacks pairs of 4-bit nibbles, low nibble first (`[lo, hi]`).
pub fn unpack_nibbles_le(packed: &[u8]) -> Result<Vec<u8>, HookError> {
    if !packed.len().is_multiple_of(2) {
        return Err(HookError::InvalidLength {
            hook: "nibblize_le".into(),
            expected: packed.len() + 1,
            actual: packed.len(),
        });
    }
    let mut out = Vec::with_capacity(packed.len() / 2);
    for pair in packed.as_chunks::<2>().0 {
        out.push(decode_nibblize_le(pair)?);
    }
    Ok(out)
}

/// Packs 8-bit bytes as pairs of 4-bit nibbles, high nibble first (`[hi, lo]`).
pub fn pack_nibbles_be(data: &[u8]) -> Vec<u8> {
    let mut out = Vec::with_capacity(data.len() * 2);
    for &b in data {
        out.extend_from_slice(&encode_nibblize_be(b));
    }
    out
}

/// Unpacks pairs of 4-bit nibbles, high nibble first (`[hi, lo]`).
pub fn unpack_nibbles_be(packed: &[u8]) -> Result<Vec<u8>, HookError> {
    if !packed.len().is_multiple_of(2) {
        return Err(HookError::InvalidLength {
            hook: "nibblize_be".into(),
            expected: packed.len() + 1,
            actual: packed.len(),
        });
    }
    let mut out = Vec::with_capacity(packed.len() / 2);
    for pair in packed.as_chunks::<2>().0 {
        out.push(decode_nibblize_be(pair)?);
    }
    Ok(out)
}

/// Reads an arbitrary bitfield starting at `(byte_offset, bit_offset)` with width `1..=31` bits.
///
/// Multi-byte bitfields span consecutive bytes in little-endian bit order.
pub fn read_bitfield(
    data: &[u8],
    byte_offset: usize,
    bit_offset: u8,
    bit_width: u8,
    signed: bool,
) -> Result<i32, HookError> {
    if bit_width == 0 || bit_width > 31 || bit_offset > 7 {
        return Err(HookError::InvalidBitfield {
            byte_offset,
            bit_offset,
            bit_width,
            data_len: data.len(),
        });
    }
    let total_bits = bit_offset as usize + bit_width as usize;
    let bytes_needed = total_bits.div_ceil(8);
    if byte_offset.checked_add(bytes_needed).is_none_or(|end| end > data.len()) {
        return Err(HookError::InvalidBitfield {
            byte_offset,
            bit_offset,
            bit_width,
            data_len: data.len(),
        });
    }
    let mut raw: u64 = 0;
    for i in 0..bytes_needed {
        raw |= (data[byte_offset + i] as u64) << (i * 8);
    }
    let mask = (1u64 << bit_width) - 1;
    let val = (raw >> bit_offset) & mask;
    if signed {
        let sign_bit = 1u64 << (bit_width - 1);
        if (val & sign_bit) != 0 {
            Ok((val as i64 - (1i64 << bit_width)) as i32)
        } else {
            Ok(val as i32)
        }
    } else {
        Ok(val as i32)
    }
}

/// Writes an arbitrary bitfield starting at `(byte_offset, bit_offset)` with width `1..=31` bits.
///
/// Accepts values in signed range `[-(1<<(w-1)), (1<<(w-1))-1]` when negative, or unsigned
/// range `[0, (1<<w)-1]` when non-negative. Preserves all neighboring bits untouched.
pub fn write_bitfield(
    data: &mut [u8],
    byte_offset: usize,
    bit_offset: u8,
    bit_width: u8,
    value: i32,
) -> Result<(), HookError> {
    if bit_width == 0 || bit_width > 31 || bit_offset > 7 {
        return Err(HookError::InvalidBitfield {
            byte_offset,
            bit_offset,
            bit_width,
            data_len: data.len(),
        });
    }
    let min_signed = -(1i64 << (bit_width - 1));
    let max_unsigned = (1i64 << bit_width) - 1;
    let v = value as i64;
    if v < min_signed || v > max_unsigned {
        return Err(HookError::ValueOutOfRange {
            hook: "bitfield".into(),
            value: v,
            min: min_signed,
            max: max_unsigned,
        });
    }
    let total_bits = bit_offset as usize + bit_width as usize;
    let bytes_needed = total_bits.div_ceil(8);
    if byte_offset.checked_add(bytes_needed).is_none_or(|end| end > data.len()) {
        return Err(HookError::InvalidBitfield {
            byte_offset,
            bit_offset,
            bit_width,
            data_len: data.len(),
        });
    }
    let mut raw: u64 = 0;
    for i in 0..bytes_needed {
        raw |= (data[byte_offset + i] as u64) << (i * 8);
    }
    let field_mask = ((1u64 << bit_width) - 1) << bit_offset;
    let encoded = ((v as u64) & ((1u64 << bit_width) - 1)) << bit_offset;
    raw = (raw & !field_mask) | encoded;
    for i in 0..bytes_needed {
        data[byte_offset + i] = ((raw >> (i * 8)) & 0xFF) as u8;
    }
    Ok(())
}

// ---------------------------------------------------------------------------
// Checksum Hooks
// ---------------------------------------------------------------------------

/// E-MU 1's complement of the 7-bit **arithmetic sum** (NOT XOR).
///
/// `(~(sum & 0x7F)) & 0x7F` (equivalent to `0x7F - (sum & 0x7F)`).
/// Edge cases: `(sum & 0x7F) == 0x00` -> `0x7F`; `(sum & 0x7F) == 0x7F` -> `0x00`.
pub fn emu_ones_comp_7f_skip(bytes: &[u8]) -> u8 {
    let sum: u64 = bytes.iter().map(|&b| b as u64).sum();
    (!(sum & 0x7F) & 0x7F) as u8
}

/// RX validator for `emu_ones_comp_7f_skip`.
///
/// Valid iff `(rx <= 0x7F) && (rx == 0x7F || rx == emu_ones_comp_7f_skip(bytes))`.
/// `0x7F` is E-MU's "ignore checksum" sentinel; `0x00` is checked strictly.
pub fn verify_emu_ones_comp_7f_skip(bytes: &[u8], rx: u8) -> bool {
    rx <= 0x7F && (rx == 0x7F || rx == emu_ones_comp_7f_skip(bytes))
}

/// Roland mod-128 checksum: `(128 - (sum % 128)) & 0x7F`.
pub fn roland_mod128_checksum(bytes: &[u8]) -> u8 {
    let sum: u64 = bytes.iter().map(|&b| b as u64).sum();
    ((128 - (sum % 128)) & 0x7F) as u8
}

/// RX validator for `roland_mod128_checksum`.
pub fn verify_roland_mod128_checksum(bytes: &[u8], rx: u8) -> bool {
    if rx > 0x7F {
        return false;
    }
    let sum: u64 = bytes.iter().map(|&b| b as u64).sum();
    (sum + rx as u64).is_multiple_of(128)
}

/// Yamaha 7-bit 2's complement checksum: `(-sum) & 0x7F`.
pub fn yamaha_twos_comp_7bit(bytes: &[u8]) -> u8 {
    let sum: u64 = bytes.iter().map(|&b| b as u64).sum();
    ((128 - (sum & 0x7F)) & 0x7F) as u8
}

/// RX validator for `yamaha_twos_comp_7bit`.
pub fn verify_yamaha_twos_comp_7bit(bytes: &[u8], rx: u8) -> bool {
    if rx > 0x7F {
        return false;
    }
    let sum: u64 = bytes.iter().map(|&b| b as u64).sum();
    (sum + rx as u64) & 0x7F == 0
}

/// Arithmetic sum modulo 128 (`sum & 0x7F`).
pub fn sum_mod128(bytes: &[u8]) -> u8 {
    let sum: u64 = bytes.iter().map(|&b| b as u64).sum();
    (sum & 0x7F) as u8
}

/// RX validator for `sum_mod128`.
pub fn verify_sum_mod128(bytes: &[u8], rx: u8, accept_7f_wildcard: bool) -> bool {
    rx <= 0x7F && ((accept_7f_wildcard && rx == 0x7F) || rx == sum_mod128(bytes))
}

/// Dispatch checksum calculation by profile hook name.
pub fn compute_checksum(hook: &str, bytes: &[u8]) -> Result<u8, HookError> {
    match hook {
        "none" => Ok(0),
        "emu_ones_comp_7f_skip" => Ok(emu_ones_comp_7f_skip(bytes)),
        "roland_mod128_checksum" => Ok(roland_mod128_checksum(bytes)),
        "yamaha_twos_comp_7bit" => Ok(yamaha_twos_comp_7bit(bytes)),
        "sum_mod128" => Ok(sum_mod128(bytes)),
        other => Err(HookError::UnknownChecksum(other.to_string())),
    }
}

/// Dispatch checksum verification by profile hook name.
pub fn verify_checksum(hook: &str, bytes: &[u8], rx: u8) -> Result<bool, HookError> {
    match hook {
        "none" => Ok(true),
        "emu_ones_comp_7f_skip" => Ok(verify_emu_ones_comp_7f_skip(bytes, rx)),
        "roland_mod128_checksum" => Ok(verify_roland_mod128_checksum(bytes, rx)),
        "yamaha_twos_comp_7bit" => Ok(verify_yamaha_twos_comp_7bit(bytes, rx)),
        "sum_mod128" => Ok(verify_sum_mod128(bytes, rx, false)),
        other => Err(HookError::UnknownChecksum(other.to_string())),
    }
}

// ---------------------------------------------------------------------------
// Hex Helpers
// ---------------------------------------------------------------------------

/// Parses whitespace-separated (or contiguous even-length) hex bytes, ignoring optional `0x` prefix.
pub fn parse_hex_bytes(input: &str) -> Result<Vec<u8>, HookError> {
    let trimmed = input.trim();
    if trimmed.is_empty() {
        return Ok(Vec::new());
    }
    let mut out = Vec::new();
    for raw in trimmed.split_whitespace() {
        let tok = raw
            .strip_prefix("0x")
            .or_else(|| raw.strip_prefix("0X"))
            .unwrap_or(raw);
        if tok.is_empty() || !tok.is_ascii() || !tok.len().is_multiple_of(2) {
            return Err(HookError::InvalidHex {
                token: raw.to_string(),
            });
        }
        for i in (0..tok.len()).step_by(2) {
            let b = u8::from_str_radix(&tok[i..i + 2], 16).map_err(|_| HookError::InvalidHex {
                token: raw.to_string(),
            })?;
            out.push(b);
        }
    }
    Ok(out)
}

/// Formats bytes as uppercase space-separated two-digit hex (e.g. `"F0 18 0F F7"`).
pub fn format_hex_bytes(bytes: &[u8]) -> String {
    bytes
        .iter()
        .map(|b| format!("{b:02X}"))
        .collect::<Vec<_>>()
        .join(" ")
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn value_codecs_round_trip() {
        assert_eq!(encode_u7(127).unwrap(), [0x7F]);
        assert_eq!(decode_u7(&[0x7F]).unwrap(), 127);
        assert!(encode_u7(128).is_err());
        assert!(decode_u7(&[0x80]).is_err());

        assert_eq!(encode_i7_offset64(-64).unwrap(), [0]);
        assert_eq!(encode_i7_offset64(0).unwrap(), [64]);
        assert_eq!(encode_i7_offset64(63).unwrap(), [127]);
        assert_eq!(decode_i7_offset64(&[0]).unwrap(), -64);
        assert_eq!(decode_i7_offset64(&[64]).unwrap(), 0);
        assert_eq!(decode_i7_offset64(&[127]).unwrap(), 63);

        assert_eq!(encode_u14_le(1538).unwrap(), [0x02, 0x0C]);
        assert_eq!(decode_u14_le(&[0x02, 0x0C]).unwrap(), 1538);
        assert_eq!(encode_u14_be(1538).unwrap(), [0x0C, 0x02]);
        assert_eq!(decode_u14_be(&[0x0C, 0x02]).unwrap(), 1538);

        assert_eq!(encode_i14_twos_comp_le(-1).unwrap(), [0x7F, 0x7F]);
        assert_eq!(decode_i14_twos_comp_le(&[0x7F, 0x7F]).unwrap(), -1);
        assert_eq!(encode_i14_twos_comp_le(-36).unwrap(), [0x5C, 0x7F]);
        assert_eq!(decode_i14_twos_comp_le(&[0x5C, 0x7F]).unwrap(), -36);
        assert_eq!(encode_i14_twos_comp_le(-8192).unwrap(), [0x00, 0x40]);
        assert_eq!(decode_i14_twos_comp_le(&[0x00, 0x40]).unwrap(), -8192);
        assert_eq!(encode_i14_twos_comp_le(8191).unwrap(), [0x7F, 0x3F]);
        assert_eq!(decode_i14_twos_comp_le(&[0x7F, 0x3F]).unwrap(), 8191);

        assert_eq!(encode_u28_le(0x0123_4567).unwrap(), [0x67, 0x0A, 0x0D, 0x09]);
        assert_eq!(decode_u28_le(&[0x67, 0x0A, 0x0D, 0x09]).unwrap(), 0x0123_4567);

        assert_eq!(encode_nibblize_le(0xAB), [0x0B, 0x0A]);
        assert_eq!(decode_nibblize_le(&[0x0B, 0x0A]).unwrap(), 0xAB);
        assert_eq!(encode_nibblize_be(0xAB), [0x0A, 0x0B]);
        assert_eq!(decode_nibblize_be(&[0x0A, 0x0B]).unwrap(), 0xAB);
        assert!(decode_nibblize_le(&[0x10, 0x00]).is_err());

        let enc = encode_ascii_fixed("XL-7", 8).unwrap();
        assert_eq!(enc, b"XL-7    ");
        assert_eq!(decode_ascii_fixed(&enc).unwrap(), "XL-7");
    }

    #[test]
    fn checksum_golden_vectors() {
        // Arithmetic sum (NOT XOR 0x7B): 0x41+0x42+0x43+0x44 = 0x10A -> ~0x0A & 0x7F = 0x75
        assert_eq!(emu_ones_comp_7f_skip(&[0x41, 0x42, 0x43, 0x44]), 0x75);
        assert!(verify_emu_ones_comp_7f_skip(&[0x41, 0x42, 0x43, 0x44], 0x75));
        assert!(verify_emu_ones_comp_7f_skip(&[0x41, 0x42, 0x43, 0x44], 0x7F)); // skip sentinel
        assert!(!verify_emu_ones_comp_7f_skip(&[0x41, 0x42, 0x43, 0x44], 0x7B)); // XOR wrong
        assert!(!verify_emu_ones_comp_7f_skip(&[0x41, 0x42, 0x43, 0x44], 0x80)); // >0x7F

        // Edge wrap: [40 40] -> 0x7F; [7F] -> 0x00 (strict, NOT wildcard)
        assert_eq!(emu_ones_comp_7f_skip(&[0x40, 0x40]), 0x7F);
        assert_eq!(emu_ones_comp_7f_skip(&[0x7F]), 0x00);
        assert!(verify_emu_ones_comp_7f_skip(&[0x7F], 0x00));
        assert!(!verify_emu_ones_comp_7f_skip(&[0x41], 0x00));

        // Roland mod-128: (01 + 00 + 10 + 00 + 00) = 0x11 -> 0x6F
        assert_eq!(roland_mod128_checksum(&[0x01, 0x00, 0x10, 0x00, 0x00]), 0x6F);
        assert!(verify_roland_mod128_checksum(&[0x01, 0x00, 0x10, 0x00, 0x00], 0x6F));
        assert_eq!(roland_mod128_checksum(&[0x40, 0x40]), 0x00);
        assert!(verify_roland_mod128_checksum(&[0x40, 0x40], 0x00));

        // Yamaha 2's comp 7-bit
        assert_eq!(yamaha_twos_comp_7bit(&[0x01, 0x02, 0x03]), 0x7A);
        assert!(verify_yamaha_twos_comp_7bit(&[0x01, 0x02, 0x03], 0x7A));
        assert_eq!(yamaha_twos_comp_7bit(&[0x40, 0x40]), 0x00);

        // sum_mod128
        assert_eq!(sum_mod128(&[0x41, 0x42, 0x43, 0x44]), 0x0A);
        assert!(verify_sum_mod128(&[0x41, 0x42, 0x43, 0x44], 0x0A, false));
        assert!(!verify_sum_mod128(&[0x41, 0x42, 0x43, 0x44], 0x7F, false));
        assert!(verify_sum_mod128(&[0x41, 0x42, 0x43, 0x44], 0x7F, true));
        assert!(!verify_sum_mod128(&[0x41, 0x42, 0x43, 0x44], 0x80, true));

        // Dispatch recognizes "none" and "sum_mod128"
        assert_eq!(compute_checksum("none", &[0x01, 0x02]).unwrap(), 0x00);
        assert!(verify_checksum("none", &[0x01, 0x02], 0x55).unwrap());
        assert_eq!(compute_checksum("sum_mod128", &[0x41, 0x42, 0x43, 0x44]).unwrap(), 0x0A);
        assert!(verify_checksum("sum_mod128", &[0x41, 0x42, 0x43, 0x44], 0x0A).unwrap());
    }

    #[test]
    fn pack_7to8_lsb_matches_p12_reference() {
        // Exact vector from P12-Librarian p12-core/src/pack.rs
        let input = [0x81, 0x02, 0x03, 0x04, 0x05, 0x06, 0xFF];
        let packed = pack_7to8_lsb(&input);
        assert_eq!(packed[0], 0b0100_0001); // G7 at bit 6, A7 at bit 0
        assert_eq!(&packed[1..], &[0x01, 0x02, 0x03, 0x04, 0x05, 0x06, 0x7F]);
        assert_eq!(unpack_7to8_lsb(&packed).unwrap(), input);

        // 1024 bytes -> 1171 bytes
        let data: Vec<u8> = (0..1024).map(|i| ((i * 37) % 256) as u8).collect();
        let packed = pack_7to8_lsb(&data);
        assert_eq!(packed.len(), 1171);
        assert!(packed.iter().all(|&b| b <= 0x7F));
        assert_eq!(unpack_7to8_lsb(&packed).unwrap(), data);

        // Partial groups 0..=15
        for len in 0..=15 {
            let d: Vec<u8> = (0..len).map(|i| 0x80 | i as u8).collect();
            let p = pack_7to8_lsb(&d);
            assert_eq!(unpack_7to8_lsb(&p).unwrap(), d);
        }

        // Error cases
        assert!(matches!(
            unpack_7to8_lsb(&[0x00, 0x80]),
            Err(HookError::InvalidDataByte { byte: 0x80, .. })
        ));
        assert!(matches!(
            unpack_7to8_lsb(&[0u8; 9]),
            Err(HookError::InvalidLength { .. })
        ));
    }

    #[test]
    fn pack_7to8_msb_round_trips() {
        let input = [0x81, 0x02, 0x03, 0x04, 0x05, 0x06, 0xFF];
        let packed = pack_7to8_msb(&input);
        assert_eq!(packed[0], 0b0100_0001);
        assert_eq!(&packed[1..], &[0x01, 0x02, 0x03, 0x04, 0x05, 0x06, 0x7F]);
        assert_eq!(unpack_7to8_msb(&packed).unwrap(), input);

        let asymmetric = [0x80, 0x00, 0x80, 0x00, 0x00, 0x00, 0x00];
        let p2 = pack_7to8_msb(&asymmetric);
        assert_eq!(p2[0], 0b0101_0000); // A7 at bit 6, C7 at bit 4
        assert_eq!(unpack_7to8_msb(&p2).unwrap(), asymmetric);

        for len in 0..=15 {
            let d: Vec<u8> = (0..len).map(|i| ((i * 53) % 256) as u8).collect();
            let p = pack_7to8_msb(&d);
            assert!(p.iter().all(|&b| b <= 0x7F));
            assert_eq!(unpack_7to8_msb(&p).unwrap(), d);
        }

        assert!(unpack_7to8_msb(&[0x00, 0x81]).is_err());
        assert!(unpack_7to8_msb(&[0u8; 1]).is_err());
    }

    #[test]
    fn pack_nibbles_round_trips() {
        let data = [0x00, 0xAB, 0x7F, 0x80, 0xFF];
        let le = pack_nibbles_le(&data);
        assert_eq!(le, [0x00, 0x00, 0x0B, 0x0A, 0x0F, 0x07, 0x00, 0x08, 0x0F, 0x0F]);
        assert_eq!(unpack_nibbles_le(&le).unwrap(), data);
        assert!(unpack_nibbles_le(&[0x01]).is_err());
        assert!(unpack_nibbles_le(&[0x10, 0x00]).is_err());

        let be = pack_nibbles_be(&data);
        assert_eq!(be, [0x00, 0x00, 0x0A, 0x0B, 0x07, 0x0F, 0x08, 0x00, 0x0F, 0x0F]);
        assert_eq!(unpack_nibbles_be(&be).unwrap(), data);
        assert!(unpack_nibbles_be(&[0x01]).is_err());
        assert!(unpack_nibbles_be(&[0x00, 0x10]).is_err());
    }

    #[test]
    fn bitfield_read_write_preserves_neighbors() {
        let mut buf = [0b1011_0101u8, 0b0110_1100, 0xAA, 0x55];
        // Write 3-bit value 0b101 (5) at byte 0, bit_offset 2
        write_bitfield(&mut buf, 0, 2, 3, 5).unwrap();
        assert_eq!(read_bitfield(&buf, 0, 2, 3, false).unwrap(), 5);
        // Bits 0..2 (01) and bits 5..8 (101) untouched
        assert_eq!(buf[0], 0b1011_0101);

        // Write 3-bit value 2 at byte 0, bit_offset 2 -> changes only bits 2..5
        write_bitfield(&mut buf, 0, 2, 3, 2).unwrap();
        assert_eq!(read_bitfield(&buf, 0, 2, 3, false).unwrap(), 2);
        assert_eq!(buf[0], 0b1010_1001);
        assert_eq!(buf[1..], [0b0110_1100, 0xAA, 0x55]);

        // Cross-byte signed 6-bit value (-17) starting at byte 1, bit 5
        write_bitfield(&mut buf, 1, 5, 6, -17).unwrap();
        assert_eq!(read_bitfield(&buf, 1, 5, 6, true).unwrap(), -17);
        // Low 5 bits of byte 1 preserved (0b0_1100)
        assert_eq!(buf[1] & 0b0001_1111, 0b0_1100);
        // High 5 bits of byte 2 preserved (0xAA & 0xF8)
        assert_eq!(buf[2] & 0xF8, 0xAA & 0xF8);

        // Validation errors
        assert!(read_bitfield(&buf, 0, 0, 0, false).is_err());
        assert!(read_bitfield(&buf, 0, 0, 32, false).is_err());
        assert!(read_bitfield(&buf, 3, 5, 6, false).is_err());
        assert!(write_bitfield(&mut buf, 0, 0, 4, 16).is_err());
        assert!(write_bitfield(&mut buf, 0, 0, 4, -9).is_err());
    }
}
