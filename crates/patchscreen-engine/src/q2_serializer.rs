//! Atomic context-prefixed `Q2` wire serializer (`docs/SPEC.md` §2.3).
//!
//! `tx_context` lives exclusively INSIDE `Q2`. When serializing a parameter edit, the
//! serializer atomically prepends only the changed context pair(s) (`01 01` channel,
//! `01 07` preset, `02 07` layer) into the exact same `param_edit` SysEx packet:
//! - Steady-state (context matches):       `K=1` (`12 B = 3.84 ms`)
//! - Layer switch only:                    `K=2` (`16 B = 5.12 ms`)
//! - Preset + Layer switch:                `K=3` (`20 B = 6.40 ms`)
//! - Full Channel + Preset + Layer switch: `K=4` (`24 B = 7.68 ms`)

use std::collections::BTreeMap;

use patchscreen_core::csv_table::ParamScope;
use patchscreen_core::hooks::{
    compute_checksum, decode_i7_offset64, decode_u7, decode_u14_be, decode_value, encode_u14_be,
    encode_value, verify_checksum,
};
use patchscreen_core::profile::{
    AddressingStrategy, ChecksumSpec, CodecDef, CodecKind, DecodeReport, DecodedParamValue,
    FrameToken, LayerScope, ParameterDef, Profile, RxContext,
};

use crate::error::EngineError;
use crate::sysex_asm::{is_sysex_frame, validate_sysex_device_id, validate_unicast_device_id};

/// Tracked outbound hardware context per `(device_id)`.
#[derive(Debug, Clone, Default, PartialEq, Eq)]
pub struct TxContext {
    pub active_channel: Option<i32>,
    pub active_preset: Option<i32>,
    pub active_layer: Option<i32>,
}

impl TxContext {
    pub fn reset(&mut self) {
        self.active_channel = None;
        self.active_preset = None;
        self.active_layer = None;
    }
}

/// Coalesced parameter edit item sitting in the `Q2` dirty map.
#[derive(Debug, Clone, PartialEq, Eq)]
pub struct Q2EditItem {
    pub device_id: u8,
    /// Canonical 1-based part (`1..=32`) for channel-scoped params, or `0` for global.
    pub part: u8,
    pub param_index: u16,
    pub value: i32,
    /// Optional explicit preset context override (defaults to profile's `edit_buffer_preset_value`).
    pub preset_context: Option<i32>,
}

/// Result of serializing one or more `Q2` edits into wire-ready MIDI bytes.
#[derive(Debug, Clone, PartialEq, Eq)]
pub struct SerializedFrame {
    pub bytes: Vec<u8>,
    /// Number of `(id, value)` pairs packed in this frame (`0` for MIDI CC).
    pub pair_count: usize,
    /// Edits covered by this frame (for echo suppression bookkeeping).
    pub edits: Vec<Q2EditItem>,
}

/// Owns outbound `tx_context` per `device_id` and atomically prefixes changed context pairs.
#[derive(Debug, Default)]
pub struct Q2Serializer {
    contexts: BTreeMap<u8, TxContext>,
    /// Tracks explicit `edit.layer_select == -1` (`ALL` layers) engagement per `device_id`
    /// (`Some(part)`), preventing individual layer-0 knob turns from clobbering `02 07` back to `0`.
    all_layers_engaged: BTreeMap<u8, Option<u8>>,
}

/// Encodes a parameter value into a 7-bit MIDI CC wire byte (`0..=127`) using the parameter's
/// declarative `cc_value_table` or `cc_wire_mode` (falling back to `+64` for signed `[-64..63]`
/// and `Direct` otherwise).
pub fn encode_cc_wire_value(param: &ParameterDef, raw_value: i32) -> u8 {
    param.encode_cc_wire(raw_value)
}

/// Decodes an inbound 7-bit MIDI CC wire byte (`0..=127`) back into the parameter's logical
/// `[min, max]` domain symmetrically with [`encode_cc_wire_value`].
pub fn decode_cc_wire_value(param: &ParameterDef, wire_u7: u8) -> i32 {
    param.decode_cc_wire(wire_u7)
}

/// Resolves the 0-based MIDI wire channel (`0..=15`) for `part` according to the profile's
/// `AddressingStrategy` and `multitimbral_parts` bounds.
pub fn resolve_wire_channel(profile: &Profile, part: u8) -> u8 {
    let max_parts = profile.capabilities.multitimbral_parts.max(1);
    if profile.addressing.strategy == AddressingStrategy::SinglePart && max_parts <= 1 {
        0
    } else {
        let clamped_part = if part == 0 {
            profile.addressing.part_base_offset.max(1)
        } else {
            part.clamp(1, max_parts)
        };
        clamped_part.saturating_sub(profile.addressing.part_base_offset) & 0x0F
    }
}

/// Returns the 14-bit NRPN parameter address (`0..=16383`) if `param` uses `CodecKind::MidiNrpn`
/// and declares an explicit `fast_path_nrpn` or `param_id_wire`.
pub fn nrpn_addr_for_param(param: &ParameterDef) -> Option<u16> {
    Q2Serializer::resolve_nrpn_addr(param).ok()
}

impl Q2Serializer {
    pub fn new() -> Self {
        Self::default()
    }

    /// Resets `tx_context` for one device or all devices (boot, reconnect, or device reset).
    pub fn reset_context(&mut self, device_id: Option<u8>) {
        match device_id {
            Some(id) => {
                self.contexts.remove(&id);
                self.all_layers_engaged.remove(&id);
            }
            None => {
                self.contexts.clear();
                self.all_layers_engaged.clear();
            }
        }
    }

    /// Returns a snapshot of the current `tx_context` for `device_id`.
    pub fn context_for(&self, device_id: u8) -> TxContext {
        self.contexts.get(&device_id).cloned().unwrap_or_default()
    }

    /// Pre-seeds `tx_context` (used by deterministic tests verifying steady-state `K=1` vs switch `K=2..4`).
    pub fn set_context(&mut self, device_id: u8, ctx: TxContext) {
        self.contexts.insert(device_id, ctx);
    }

    /// Computes the `(wire_id, value)` pairs needed for `item`, including changed context prefixes,
    /// without mutating `self.contexts` yet (call with mutable copies when committing).
    fn compute_pairs(
        profile: &Profile,
        param: &ParameterDef,
        item: &Q2EditItem,
        ctx: &mut TxContext,
        all_layers_part: &mut Option<Option<u8>>,
    ) -> Result<Vec<(Vec<u8>, i32)>, EngineError> {
        let param_wire = param
            .param_id_wire
            .clone()
            .ok_or_else(|| EngineError::InvalidMessage(format!(
                "parameter '{}' has no param_id_wire for SysEx serialization",
                param.id
            )))?;

        if profile.addressing.strategy != AddressingStrategy::StatefulContextSelect {
            return Ok(vec![(param_wire, item.value)]);
        }

        let ch_sel = profile.addressing.channel_select_param_id_wire.as_deref();
        let preset_sel = profile.addressing.preset_select_param_id_wire.as_deref();
        let layer_sel = profile.addressing.layer_select_param_id_wire.as_deref();

        // Direct writes to context selector parameters update tx_context immediately.
        if ch_sel == Some(param_wire.as_slice()) {
            ctx.active_channel = Some(item.value);
            return Ok(vec![(param_wire, item.value)]);
        }
        if preset_sel == Some(param_wire.as_slice()) {
            let mut pairs = Vec::with_capacity(2);
            if item.part >= profile.addressing.part_base_offset
                && let Some(wire) = ch_sel
            {
                let wire_ch = item.part as i32 - profile.addressing.part_base_offset as i32;
                if ctx.active_channel != Some(wire_ch) {
                    pairs.push((wire.to_vec(), wire_ch));
                    ctx.active_channel = Some(wire_ch);
                }
            }
            ctx.active_preset = Some(item.value);
            pairs.push((param_wire, item.value));
            return Ok(pairs);
        }
        if layer_sel == Some(param_wire.as_slice()) {
            let mut pairs = Vec::with_capacity(3);
            if item.part >= profile.addressing.part_base_offset
                && let Some(wire) = ch_sel
            {
                let wire_ch = item.part as i32 - profile.addressing.part_base_offset as i32;
                if ctx.active_channel != Some(wire_ch) {
                    pairs.push((wire.to_vec(), wire_ch));
                    ctx.active_channel = Some(wire_ch);
                }
            }
            if let Some(wire) = preset_sel {
                let target_preset = item
                    .preset_context
                    .or(profile.addressing.edit_buffer_preset_value);
                if let Some(preset_val) = target_preset
                    && ctx.active_preset != Some(preset_val)
                {
                    pairs.push((wire.to_vec(), preset_val));
                    ctx.active_preset = Some(preset_val);
                }
            }
            ctx.active_layer = Some(item.value);
            if item.value == -1 {
                *all_layers_part = Some(Some(item.part));
            } else {
                *all_layers_part = None;
            }
            pairs.push((param_wire, item.value));
            return Ok(pairs);
        }

        let mut pairs = Vec::with_capacity(4);
        let lc = param.layer_context.unwrap_or(-1);
        let is_layer = lc >= 0 || param.scope == Some(ParamScope::Layer);
        let is_multi = param.scope == Some(ParamScope::Multi)
            || (param.scope.is_none()
                && param.block == "tracks"
                && param.role.as_deref() != Some("preset_context"));

        let wants_channel = (is_multi || is_layer) && item.part >= profile.addressing.part_base_offset;
        if wants_channel
            && let Some(wire) = ch_sel
        {
            let wire_ch = item.part as i32 - profile.addressing.part_base_offset as i32;
            if ctx.active_channel != Some(wire_ch) {
                pairs.push((wire.to_vec(), wire_ch));
                ctx.active_channel = Some(wire_ch);
            }
        }

        let wants_preset = is_layer || param.scope == Some(ParamScope::PresetCommon);
        if wants_preset
            && let Some(wire) = preset_sel
        {
            let target_preset = item
                .preset_context
                .or(profile.addressing.edit_buffer_preset_value);
            if let Some(preset_val) = target_preset
                && ctx.active_preset != Some(preset_val)
            {
                pairs.push((wire.to_vec(), preset_val));
                ctx.active_preset = Some(preset_val);
            }
        }

        if lc >= 0
            && let Some(wire) = layer_sel
        {
            let all_active_for_part = matches!(all_layers_part, Some(Some(p)) if *p == item.part || *p == 0);
            let target_layer = if all_active_for_part && lc == 0 {
                -1
            } else {
                lc as i32
            };
            if ctx.active_layer != Some(target_layer) {
                pairs.push((wire.to_vec(), target_layer));
                ctx.active_layer = Some(target_layer);
            }
        }

        pairs.push((param_wire, item.value));
        Ok(pairs)
    }

    /// Returns `true` when `codec` / `param` represents an addressed SysEx write (e.g. Roland `dt1_write` `$addr_4b`).
    fn is_addressed_sysex(codec: &CodecDef, param: &ParameterDef) -> bool {
        codec.kind == CodecKind::Sysex
            && (param.addr_4b.is_some()
                || codec
                    .frame
                    .iter()
                    .any(|t| matches!(t, FrameToken::Var(v) if v == "$addr_4b")))
    }

    /// Returns `true` when `codec` is a single-parameter SysEx template (e.g. Oberheim Matrix-1000
    /// `F0 10 06 06 $param_id $value F7` or Yamaha TX81Z `F0 43 $yamaha_dev 12 $param_id $value F7`).
    pub(crate) fn is_single_param_sysex(codec: &CodecDef) -> bool {
        if codec.kind != CodecKind::Sysex {
            return false;
        }
        let has_pairs_or_addr = codec.frame.iter().any(|t| {
            matches!(
                t,
                FrameToken::Var(v) if matches!(v.as_str(), "$pairs" | "$addr_4b" | "$ids")
            )
        });
        if has_pairs_or_addr {
            return false;
        }
        codec.frame.iter().any(|t| {
            matches!(
                t,
                FrameToken::Var(v)
                    if matches!(
                        v.as_str(),
                        "$param_id"
                            | "$param_num"
                            | "$param"
                            | "$id"
                            | "$value"
                            | "$val_7bit"
                            | "$data"
                    )
            )
        })
    }

    /// Resolves the wire parameter ID bytes for a single-parameter SysEx codec.
    pub(crate) fn resolve_single_param_id_bytes_for_codec(
        codec_name: &str,
        codec: &CodecDef,
        param: &ParameterDef,
    ) -> Result<Vec<u8>, EngineError> {
        if let Some(wire) = param.param_id_wire.as_deref()
            && !wire.is_empty()
        {
            return Ok(wire.iter().map(|b| b & 0x7F).collect());
        }
        if let Some(addr) = param.addr_4b.as_deref()
            && !addr.is_empty()
        {
            return Ok(addr.iter().map(|b| b & 0x7F).collect());
        }
        if let Some(nrpn) = param.fast_path_nrpn {
            return match codec.id_encoding.as_deref() {
                Some("u14_be") => Ok(vec![((nrpn >> 7) & 0x7F) as u8, (nrpn & 0x7F) as u8]),
                Some("u14_le") => Ok(vec![(nrpn & 0x7F) as u8, ((nrpn >> 7) & 0x7F) as u8]),
                _ => Ok(vec![(nrpn & 0x7F) as u8]),
            };
        }
        if param.codec_ref == codec_name
            && let Some(cc) = param.fast_path_cc
        {
            return Ok(vec![cc & 0x7F]);
        }
        Err(EngineError::InvalidMessage(format!(
            "single-param SysEx parameter '{}' has no verified wire address (param_id_wire / addr_4b / fast_path_nrpn / fast_path_cc)",
            param.id
        )))
    }

    pub(crate) fn encode_single_param_value_bytes(
        codec: &CodecDef,
        param: &ParameterDef,
        raw_value: i32,
    ) -> Result<Vec<u8>, EngineError> {
        let clamped = raw_value.clamp(param.range[0], param.range[1]);
        if let Some(val_enc) = codec.val_encoding.as_deref() {
            if val_enc == "i7_twos_comp" {
                return Ok(vec![(clamped & 0x7F) as u8]);
            }
            return encode_value(val_enc, clamped).map_err(|e| {
                EngineError::InvalidMessage(format!(
                    "failed to encode '{}' with {val_enc}: {e}",
                    param.id
                ))
            });
        }
        if param.range[0] >= 0 && param.range[1] <= 127 {
            Ok(vec![(clamped & 0x7F) as u8])
        } else if param.range[0] < 0 && param.range[0] >= -64 && param.range[1] <= 63 {
            Ok(vec![((clamped + 64) & 0x7F) as u8])
        } else {
            encode_u14_be(clamped.clamp(0, 16_383))
                .map(|b| b.to_vec())
                .map_err(|e| EngineError::InvalidMessage(e.to_string()))
        }
    }

    fn encode_single_param_sysex(
        profile: &Profile,
        codec: &CodecDef,
        param: &ParameterDef,
        item: &Q2EditItem,
    ) -> Result<Vec<u8>, EngineError> {
        let param_bytes =
            Self::resolve_single_param_id_bytes_for_codec(&param.codec_ref, codec, param)?;
        let val_bytes = Self::encode_single_param_value_bytes(codec, param, item.value)?;
        let wire_ch = resolve_wire_channel(profile, item.part);

        let mut cksum_payload = Vec::new();
        if let Some(ChecksumSpec::Config { range, .. }) = &codec.checksum
            && !range.is_empty()
        {
            for r in range {
                match r.as_str() {
                    "$param_id" | "$param_num" | "$param" | "$id" => {
                        cksum_payload.extend_from_slice(&param_bytes);
                    }
                    "$value" | "$val_7bit" | "$data" => {
                        cksum_payload.extend_from_slice(&val_bytes);
                    }
                    _ => {}
                }
            }
        } else {
            cksum_payload.extend_from_slice(&param_bytes);
            cksum_payload.extend_from_slice(&val_bytes);
        }

        let mut out = Vec::with_capacity(codec.frame.len() + param_bytes.len() + val_bytes.len());
        for tok in &codec.frame {
            match tok {
                FrameToken::Byte(b) => out.push(*b),
                FrameToken::Var(name) => match name.as_str() {
                    "$device_id" => out.push(item.device_id & 0x7F),
                    "$korg_3n" => out.push(0x30 | (item.device_id & 0x0F)),
                    "$yamaha_2n" => out.push(0x20 | (item.device_id & 0x0F)),
                    "$yamaha_dev" | "$yamaha_1n" | "$dev_1n" => {
                        out.push(0x10 | (item.device_id & 0x0F));
                    }
                    "$yamaha_0n" => out.push(item.device_id & 0x0F),
                    "$channel" | "$wire_ch" => out.push(wire_ch),
                    "$virus_part" | "$virus_single_or_part" => {
                        let vp = if item.part <= 1
                            && (profile.addressing.strategy == AddressingStrategy::SinglePart
                                || profile.capabilities.multitimbral_parts <= 1)
                        {
                            0x40
                        } else {
                            wire_ch
                        };
                        out.push(vp);
                    }
                    "$param_id" | "$param_num" | "$param" | "$id" => {
                        out.extend_from_slice(&param_bytes);
                    }
                    "$value" | "$val_7bit" | "$data" => {
                        out.extend_from_slice(&val_bytes);
                    }
                    "$checksum" => {
                        let hook = codec
                            .checksum
                            .as_ref()
                            .ok_or_else(|| {
                                EngineError::InvalidMessage(
                                    "$checksum token used without codec.checksum".into(),
                                )
                            })?
                            .hook_name();
                        let ck = compute_checksum(hook, &cksum_payload)
                            .map_err(|e| EngineError::InvalidMessage(e.to_string()))?;
                        out.push(ck);
                    }
                    other => {
                        return Err(EngineError::InvalidMessage(format!(
                            "unexpected frame template var '{other}' in single-param SysEx codec"
                        )));
                    }
                },
            }
        }
        Ok(out)
    }

    /// Resolves the 14-bit NRPN parameter number (`0..=16383`) for a `CodecKind::MidiNrpn` parameter.
    ///
    /// Never fabricates `param.index` when both `fast_path_nrpn` and `param_id_wire` are unmapped
    /// (`AGENTS.md` Rule #3: never fabricate `# UNVERIFIED` wire addresses).
    fn resolve_nrpn_addr(param: &ParameterDef) -> Result<u16, EngineError> {
        let addr = if let Some(nrpn) = param.fast_path_nrpn {
            nrpn
        } else if let Some(wire) = param.param_id_wire.as_deref() {
            match wire {
                [b] => (*b & 0x7F) as u16,
                [msb, lsb, ..] => (((*msb & 0x7F) as u16) << 7) | ((*lsb & 0x7F) as u16),
                [] => {
                    return Err(EngineError::InvalidMessage(format!(
                        "NRPN parameter '{}' has empty param_id_wire",
                        param.id
                    )));
                }
            }
        } else {
            return Err(EngineError::InvalidMessage(format!(
                "NRPN parameter '{}' has no verified wire address (fast_path_nrpn / param_id_wire)",
                param.id
            )));
        };
        if addr > 0x3FFF {
            return Err(EngineError::InvalidMessage(format!(
                "NRPN address {addr} exceeds 14-bit range on parameter '{}'",
                param.id
            )));
        }
        Ok(addr)
    }

    /// Serializes a single `Q2EditItem` into one atomic MIDI frame:
    /// - `CodecKind::MidiCc`: 3-byte MIDI CC (`cc_fast`)
    /// - `CodecKind::MidiNrpn`: 9-byte 7-bit NRPN (`CC 99`, `CC 98`, `CC 6`) or 12-byte 14-bit NRPN (`+ CC 38`)
    /// - Addressed `CodecKind::Sysex` (`$addr_4b` / `dt1_write`): `profile.encode_addressed_sysex(...)`
    /// - Stateful `CodecKind::Sysex` (`$pairs` / `param_edit`): `K=1..4` atomic context-prefixed SysEx
    pub fn serialize_single(
        &mut self,
        profile: &Profile,
        item: &Q2EditItem,
    ) -> Result<SerializedFrame, EngineError> {
        validate_unicast_device_id(item.device_id)?;
        let param = profile
            .param_by_index(item.param_index)
            .ok_or(EngineError::UnknownParamIndex(item.param_index))?;

        let codec = profile
            .codecs
            .get(&param.codec_ref)
            .ok_or_else(|| EngineError::InvalidMessage(format!(
                "unknown codec '{}' on parameter '{}'",
                param.codec_ref, param.id
            )))?;

        match codec.kind {
            CodecKind::MidiCc => {
                let cc = param.fast_path_cc.ok_or_else(|| {
                    EngineError::InvalidMessage(format!(
                        "MIDI CC parameter '{}' missing fast_path_cc",
                        param.id
                    ))
                })?;
                let wire_ch = resolve_wire_channel(profile, item.part);
                let val = encode_cc_wire_value(param, item.value);
                return Ok(SerializedFrame {
                    bytes: vec![0xB0 | wire_ch, cc & 0x7F, val],
                    pair_count: 0,
                    edits: vec![item.clone()],
                });
            }
            CodecKind::MidiNrpn => {
                let wire_ch = resolve_wire_channel(profile, item.part);
                let status = 0xB0 | wire_ch;
                let clamped = item.value.clamp(param.range[0], param.range[1]);

                // If a profile marks a parameter `midi_nrpn` without an NRPN address or wire ID
                // but provides `fast_path_cc` (e.g. Prophet Rev2 `osc.sub` CC 8), emit the CC fast path
                // rather than colliding `param.index` with another parameter's NRPN address.
                if param.fast_path_nrpn.is_none()
                    && param.param_id_wire.is_none()
                    && let Some(cc) = param.fast_path_cc
                {
                    let val = encode_cc_wire_value(param, item.value);
                    return Ok(SerializedFrame {
                        bytes: vec![status, cc & 0x7F, val],
                        pair_count: 0,
                        edits: vec![item.clone()],
                    });
                }

                let nrpn_addr = Self::resolve_nrpn_addr(param)?;
                let nrpn_msb = ((nrpn_addr >> 7) & 0x7F) as u8;
                let nrpn_lsb = (nrpn_addr & 0x7F) as u8;

                let needs_14bit = profile.param_uses_14bit_nrpn(param);

                let bytes = if needs_14bit {
                    let is_signed_14 = param.range[0] < 0
                        || codec.val_encoding.as_deref() == Some("i14_offset8192");
                    let raw_14 = if is_signed_14 {
                        clamped.saturating_add(8_192).clamp(0, 16_383) as u16
                    } else {
                        clamped.clamp(0, 16_383) as u16
                    };
                    let data_msb = ((raw_14 >> 7) & 0x7F) as u8;
                    let data_lsb = (raw_14 & 0x7F) as u8;
                    vec![
                        status, 99, nrpn_msb,
                        status, 98, nrpn_lsb,
                        status, 6, data_msb,
                        status, 38, data_lsb,
                    ]
                } else {
                    let data_msb = encode_cc_wire_value(param, clamped);
                    vec![
                        status, 99, nrpn_msb,
                        status, 98, nrpn_lsb,
                        status, 6, data_msb,
                    ]
                };

                return Ok(SerializedFrame {
                    bytes,
                    pair_count: 0,
                    edits: vec![item.clone()],
                });
            }
            CodecKind::Sysex if Self::is_addressed_sysex(codec, param) => {
                let addr_4b = param.addr_4b.as_deref().ok_or_else(|| {
                    EngineError::InvalidMessage(format!(
                        "addressed SysEx parameter '{}' missing addr_4b",
                        param.id
                    ))
                })?;
                let clamped = item.value.clamp(param.range[0], param.range[1]);
                let data = if let Some(val_enc) = codec.val_encoding.as_deref() {
                    encode_value(val_enc, clamped).map_err(|e| {
                        EngineError::InvalidMessage(format!(
                            "failed to encode '{}' with {val_enc}: {e}",
                            param.id
                        ))
                    })?
                } else if param.range[0] >= 0 && param.range[1] <= 127 {
                    vec![(clamped & 0x7F) as u8]
                } else if param.range[0] < 0 && param.range[0] >= -64 && param.range[1] <= 63 {
                    vec![((clamped + 64) & 0x7F) as u8]
                } else {
                    encode_u14_be(clamped.clamp(0, 16_383))
                        .map(|b| b.to_vec())
                        .map_err(|e| EngineError::InvalidMessage(e.to_string()))?
                };

                let bytes = profile.encode_addressed_sysex(
                    &param.codec_ref,
                    item.device_id,
                    addr_4b,
                    &data,
                )?;
                return Ok(SerializedFrame {
                    bytes,
                    pair_count: 1,
                    edits: vec![item.clone()],
                });
            }
            CodecKind::Sysex if Self::is_single_param_sysex(codec) => {
                let bytes = Self::encode_single_param_sysex(profile, codec, param, item)?;
                return Ok(SerializedFrame {
                    bytes,
                    pair_count: 1,
                    edits: vec![item.clone()],
                });
            }
            CodecKind::Sysex => {}
        }

        let mut next_ctx = self.context_for(item.device_id);
        let mut next_all_layers = self.all_layers_engaged.get(&item.device_id).copied();
        let pairs = Self::compute_pairs(profile, param, item, &mut next_ctx, &mut next_all_layers)?;
        let pair_count = pairs.len();
        let bytes = profile.encode_param_edit(&param.codec_ref, item.device_id, &pairs)?;
        self.contexts.insert(item.device_id, next_ctx);
        match next_all_layers {
            Some(part_opt) => {
                self.all_layers_engaged.insert(item.device_id, part_opt);
            }
            None => {
                self.all_layers_engaged.remove(&item.device_id);
            }
        }

        Ok(SerializedFrame {
            bytes,
            pair_count,
            edits: vec![item.clone()],
        })
    }

    /// Serializes ONLY the first wire frame (`Frame 1`) from `items` (packing up to `max_pairs`
    /// `(id, value)` pairs) and returns `Some((first_frame, consumed_item_count))`.
    ///
    /// **Critical `tx_context` invariant (`#45 P0-1`):** `self.contexts` is mutated strictly
    /// through `items[..consumed_item_count]` and NEVER through spilled items `items[consumed_item_count..]`.
    /// On error, `self.contexts` is restored unchanged.
    pub fn serialize_first_batch_frame(
        &mut self,
        profile: &Profile,
        items: &[Q2EditItem],
        max_pairs: usize,
    ) -> Result<Option<(SerializedFrame, usize)>, EngineError> {
        if items.is_empty() {
            return Ok(None);
        }
        let hard_max = (profile.capabilities.batch_edit.spec_hard_max_pairs as usize).max(1);
        let limit = max_pairs.clamp(1, hard_max);

        let saved_contexts = self.contexts.clone();
        let saved_all_layers = self.all_layers_engaged.clone();

        let mut cur_device: Option<u8> = None;
        let mut cur_codec: Option<String> = None;
        let mut cur_pairs: Vec<(Vec<u8>, i32)> = Vec::new();
        let mut cur_edits: Vec<Q2EditItem> = Vec::new();

        for (idx, item) in items.iter().enumerate() {
            if let Err(err) = validate_unicast_device_id(item.device_id) {
                if !cur_pairs.is_empty() {
                    break;
                }
                self.contexts = saved_contexts;
                self.all_layers_engaged = saved_all_layers;
                return Err(err);
            }
            let Some(param) = profile.param_by_index(item.param_index) else {
                if !cur_pairs.is_empty() {
                    break;
                }
                self.contexts = saved_contexts;
                self.all_layers_engaged = saved_all_layers;
                return Err(EngineError::UnknownParamIndex(item.param_index));
            };
            let Some(codec) = profile.codecs.get(&param.codec_ref) else {
                if !cur_pairs.is_empty() {
                    break;
                }
                self.contexts = saved_contexts;
                self.all_layers_engaged = saved_all_layers;
                return Err(EngineError::InvalidMessage(format!(
                    "unknown codec '{}' on parameter '{}'",
                    param.codec_ref, param.id
                )));
            };

            let non_batchable = codec.kind != CodecKind::Sysex
                || Self::is_addressed_sysex(codec, param)
                || Self::is_single_param_sysex(codec)
                || !profile.capabilities.batch_edit.enabled;
            if non_batchable {
                if cur_pairs.is_empty() {
                    match self.serialize_single(profile, item) {
                        Ok(frame) => return Ok(Some((frame, 1))),
                        Err(err) => {
                            self.contexts = saved_contexts;
                            self.all_layers_engaged = saved_all_layers;
                            return Err(err);
                        }
                    }
                }
                break;
            }

            if (cur_device.is_some() && cur_device != Some(item.device_id))
                || (cur_codec.is_some() && cur_codec.as_deref() != Some(param.codec_ref.as_str()))
            {
                break;
            }

            let mut trial_ctx = self.context_for(item.device_id);
            let mut trial_all_layers = self.all_layers_engaged.get(&item.device_id).copied();
            let pairs = match Self::compute_pairs(
                profile,
                param,
                item,
                &mut trial_ctx,
                &mut trial_all_layers,
            ) {
                Ok(p) => p,
                Err(err) => {
                    if !cur_pairs.is_empty() {
                        break;
                    }
                    self.contexts = saved_contexts;
                    self.all_layers_engaged = saved_all_layers;
                    return Err(err);
                }
            };

            if !cur_pairs.is_empty() && cur_pairs.len() + pairs.len() > limit {
                // Stop BEFORE committing trial_ctx so tx_context reflects only Frame 1!
                break;
            }

            self.contexts.insert(item.device_id, trial_ctx);
            match trial_all_layers {
                Some(part_opt) => {
                    self.all_layers_engaged.insert(item.device_id, part_opt);
                }
                None => {
                    self.all_layers_engaged.remove(&item.device_id);
                }
            }
            cur_device = Some(item.device_id);
            cur_codec = Some(param.codec_ref.clone());
            cur_pairs.extend(pairs);
            cur_edits.push(item.clone());
            let _ = idx;
        }

        let (Some(dev), Some(codec_name)) = (cur_device, cur_codec) else {
            self.contexts = saved_contexts;
            self.all_layers_engaged = saved_all_layers;
            return Ok(None);
        };
        let bytes = match profile.encode_param_edit(&codec_name, dev, &cur_pairs) {
            Ok(b) => b,
            Err(err) => {
                self.contexts = saved_contexts;
                self.all_layers_engaged = saved_all_layers;
                return Err(err.into());
            }
        };
        let consumed = cur_edits.len();
        Ok(Some((
            SerializedFrame {
                bytes,
                pair_count: cur_pairs.len(),
                edits: cur_edits,
            },
            consumed,
        )))
    }

    /// Serializes a slice of edits using batched `param_edit` frames up to `max_pairs` per frame
    /// (typically `K=8` when stopped & `Q1` idle `>150 ms`). Returns frames in emission order.
    pub fn serialize_batch(
        &mut self,
        profile: &Profile,
        items: &[Q2EditItem],
        max_pairs: usize,
    ) -> Result<Vec<SerializedFrame>, EngineError> {
        let saved_contexts = self.contexts.clone();
        let saved_all_layers = self.all_layers_engaged.clone();
        let mut frames = Vec::new();
        let mut offset = 0usize;
        while offset < items.len() {
            match self.serialize_first_batch_frame(profile, &items[offset..], max_pairs) {
                Ok(Some((frame, consumed))) => {
                    offset += consumed.max(1);
                    frames.push(frame);
                }
                Ok(None) => break,
                Err(err) => {
                    self.contexts = saved_contexts;
                    self.all_layers_engaged = saved_all_layers;
                    return Err(err);
                }
            }
        }
        Ok(frames)
    }
}

/// Multi-vendor inbound SysEx live-edit decoder (`Q6`):
/// - Delegates E-MU `param_edit` frames to [`Profile::decode_sysex_frame`] (preserving stateful `RxContext`).
/// - Decodes addressed SysEx frames (`$addr_4b`, e.g. Roland JV-1080 `DT1` with `roland_mod128_checksum`).
/// - Decodes single-parameter SysEx frames (`$param_id` / `$param_num` + `$value` / `$val_7bit`,
///   e.g. Oberheim Matrix-1000 `F0 10 06 06 <p> <v> F7` and Yamaha TX81Z `F0 43 <1n> <12|13> <p> <v> F7`).
pub fn decode_live_edit_sysex(
    profile: &Profile,
    expected_device_id: Option<u8>,
    frame: &[u8],
    ctx: &mut RxContext,
) -> Result<DecodeReport, EngineError> {
    validate_sysex_device_id(frame)?;
    if !is_sysex_frame(frame) {
        return Err(EngineError::InvalidMessage(
            "frame must start with F0 and end with F7".into(),
        ));
    }

    if profile.codecs.contains_key("param_edit") {
        return Ok(profile.decode_sysex_frame(frame, ctx)?);
    }

    let mut checksum_err: Option<EngineError> = None;

    for (codec_name, codec) in &profile.codecs {
        if codec.kind != CodecKind::Sysex || codec.frame.is_empty() {
            continue;
        }

        // 1. Addressed SysEx (`$addr_4b`, e.g. Roland DT1)
        if codec
            .frame
            .iter()
            .any(|t| matches!(t, FrameToken::Var(v) if v == "$addr_4b"))
        {
            match try_decode_addressed_frame(
                profile,
                codec_name,
                codec,
                expected_device_id,
                frame,
                ctx,
            ) {
                Ok(Some(rep)) => return Ok(rep),
                Ok(None) => {}
                Err(e) => checksum_err = Some(e),
            }
            continue;
        }

        // 2. Template single-param SysEx (`$param_id`/`$param_num` + `$value`/`$val_7bit`)
        if Q2Serializer::is_single_param_sysex(codec) {
            match try_decode_single_param_template(
                profile,
                codec_name,
                codec,
                expected_device_id,
                frame,
                ctx,
            ) {
                Ok(Some(rep)) => return Ok(rep),
                Ok(None) => {}
                Err(e) => checksum_err = Some(e),
            }
        }
    }

    if let Some(err) = checksum_err {
        return Err(err);
    }

    // 3. Canonical vintage single-param fallbacks when a profile has not declared a SysEx codec yet.
    if let Some(rep) = try_decode_vintage_fallback(profile, expected_device_id, frame, ctx)? {
        return Ok(rep);
    }

    Err(EngineError::InvalidMessage(
        "unrecognized SysEx live-edit frame for profile".into(),
    ))
}

fn decode_raw_param_value(
    codec: Option<&CodecDef>,
    param: &ParameterDef,
    val_bytes: &[u8],
) -> Result<i32, EngineError> {
    if let Some(val_enc) = codec.and_then(|c| c.val_encoding.as_deref()) {
        if val_enc == "i7_twos_comp" {
            if val_bytes.len() != 1 || val_bytes[0] > 0x7F {
                return Err(EngineError::InvalidMessage(
                    "invalid i7_twos_comp byte".into(),
                ));
            }
            let raw = val_bytes[0] as i32;
            return Ok(if raw >= 64 { raw - 128 } else { raw });
        }
        return decode_value(val_enc, val_bytes)
            .map_err(|e| EngineError::InvalidMessage(e.to_string()));
    }
    if val_bytes.len() == 1 {
        if param.range[0] < 0 && param.range[0] >= -64 && param.range[1] <= 63 {
            decode_i7_offset64(val_bytes).map_err(|e| EngineError::InvalidMessage(e.to_string()))
        } else {
            decode_u7(val_bytes).map_err(|e| EngineError::InvalidMessage(e.to_string()))
        }
    } else if val_bytes.len() == 2 {
        decode_u14_be(val_bytes).map_err(|e| EngineError::InvalidMessage(e.to_string()))
    } else {
        Err(EngineError::InvalidMessage(format!(
            "unsupported SysEx value width {}",
            val_bytes.len()
        )))
    }
}

fn try_decode_addressed_frame(
    profile: &Profile,
    codec_name: &str,
    codec: &CodecDef,
    expected_device_id: Option<u8>,
    frame: &[u8],
    ctx: &RxContext,
) -> Result<Option<DecodeReport>, EngineError> {
    let Some(addr_pos) = codec
        .frame
        .iter()
        .position(|t| matches!(t, FrameToken::Var(v) if v == "$addr_4b"))
    else {
        return Ok(None);
    };
    let has_cksum = codec
        .frame
        .iter()
        .any(|t| matches!(t, FrameToken::Var(v) if v == "$checksum"));
    let trailer_len = 1 + usize::from(has_cksum); // [$checksum], 0xF7
    if frame.len() < addr_pos + 4 + 1 + trailer_len {
        return Ok(None);
    }

    for (i, tok) in codec.frame[..addr_pos].iter().enumerate() {
        match tok {
            FrameToken::Byte(b) if frame[i] != *b => return Ok(None),
            FrameToken::Byte(_) => {}
            FrameToken::Var(v) if v == "$device_id" => {
                let dev = frame[i];
                if dev >= 0x7F {
                    return Err(EngineError::BroadcastIdRefused);
                }
                if let Some(exp) = expected_device_id
                    && dev != (exp & 0x7F)
                {
                    return Ok(None);
                }
            }
            FrameToken::Var(_) => {}
        }
    }

    let addr_4b = &frame[addr_pos..addr_pos + 4];
    let data_end = frame.len() - trailer_len;
    let data = &frame[addr_pos + 4..data_end];
    if data.is_empty() || addr_4b.iter().chain(data.iter()).any(|&b| b > 0x7F) {
        return Ok(None);
    }

    if has_cksum {
        let rx_ck = frame[frame.len() - 2];
        let hook = codec
            .checksum
            .as_ref()
            .map(|c| c.hook_name())
            .unwrap_or("none");
        let mut cksum_payload = Vec::with_capacity(4 + data.len());
        if let Some(ChecksumSpec::Config { range, .. }) = &codec.checksum
            && !range.is_empty()
        {
            for r in range {
                match r.as_str() {
                    "$addr_4b" => cksum_payload.extend_from_slice(addr_4b),
                    "$data" => cksum_payload.extend_from_slice(data),
                    _ => {}
                }
            }
        } else {
            cksum_payload.extend_from_slice(addr_4b);
            cksum_payload.extend_from_slice(data);
        }
        let ok = verify_checksum(hook, &cksum_payload, rx_ck)
            .map_err(|e| EngineError::InvalidMessage(e.to_string()))?;
        if !ok {
            return Err(EngineError::InvalidMessage(format!(
                "addressed SysEx checksum mismatch (rx 0x{rx_ck:02X})"
            )));
        }
    }

    let base_part = profile.addressing.part_base_offset.max(1);
    let mut matched: Option<(&ParameterDef, u8)> = profile
        .parameters
        .iter()
        .find(|p| p.codec_ref == codec_name && p.addr_4b.as_deref() == Some(addr_4b))
        .map(|p| (p, base_part));

    // Support Roland Performance Temp Patch per-part addresses (`0x02 <part_idx> a2 a3` -> `0x03 0x00 a2 a3`).
    if matched.is_none() && addr_4b[0] == 0x02 && addr_4b[1] < 16 {
        let part = addr_4b[1].saturating_add(base_part);
        matched = profile
            .parameters
            .iter()
            .find(|p| {
                p.codec_ref == codec_name
                    && p.addr_4b.as_deref().is_some_and(|pa| {
                        pa.len() == 4 && pa[0] == 0x03 && pa[1] == 0x00 && pa[2..4] == addr_4b[2..4]
                    })
            })
            .map(|p| (p, part));
    }

    let mut report = DecodeReport {
        context: ctx.clone(),
        ..Default::default()
    };
    if let Some((param, part)) = matched {
        let value = decode_raw_param_value(Some(codec), param, data)?;
        let lc = param.layer_context.unwrap_or(-1);
        let layer_scope = if (0..=3).contains(&lc) {
            LayerScope::Single(lc as u8)
        } else {
            LayerScope::None
        };
        report.values.push(DecodedParamValue {
            param_id: param.id.clone(),
            param_index: param.index,
            part,
            layer_scope,
            value,
        });
    } else {
        report.warnings.push(format!(
            "unknown addressed SysEx addr {:02X} {:02X} {:02X} {:02X}",
            addr_4b[0], addr_4b[1], addr_4b[2], addr_4b[3]
        ));
    }
    Ok(Some(report))
}

fn try_decode_single_param_template(
    profile: &Profile,
    codec_name: &str,
    codec: &CodecDef,
    expected_device_id: Option<u8>,
    frame: &[u8],
    ctx: &RxContext,
) -> Result<Option<DecodeReport>, EngineError> {
    let has_cksum = codec
        .frame
        .iter()
        .any(|t| matches!(t, FrameToken::Var(v) if v == "$checksum"));
    let id_width = match codec.id_encoding.as_deref() {
        Some("u14_le" | "u14_be" | "nibblize_le" | "nibblize_be") => 2usize,
        Some("u28_le") => 4usize,
        _ => profile
            .parameters
            .iter()
            .filter(|p| p.codec_ref == codec_name)
            .filter_map(|p| p.param_id_wire.as_ref().map(|w| w.len()))
            .next()
            .unwrap_or(1)
            .max(1),
    };
    let val_width = match codec.val_encoding.as_deref() {
        Some("u14_le" | "u14_be" | "i14_twos_comp_le" | "nibblize_le" | "nibblize_be") => 2usize,
        Some("u28_le") => 4usize,
        _ => 1usize,
    };

    let mut pos = 0usize;
    let mut rx_part = profile.addressing.part_base_offset.max(1);
    let mut param_bytes: Option<&[u8]> = None;
    let mut val_bytes: Option<&[u8]> = None;
    let mut rx_ck: Option<u8> = None;

    for tok in &codec.frame {
        match tok {
            FrameToken::Byte(b) => {
                if pos >= frame.len() || frame[pos] != *b {
                    return Ok(None);
                }
                pos += 1;
            }
            FrameToken::Var(name) => match name.as_str() {
                "$device_id" => {
                    if pos >= frame.len() {
                        return Ok(None);
                    }
                    let dev = frame[pos];
                    if dev >= 0x7F {
                        return Err(EngineError::BroadcastIdRefused);
                    }
                    if let Some(exp) = expected_device_id
                        && dev != (exp & 0x7F)
                    {
                        return Ok(None);
                    }
                    pos += 1;
                }
                "$korg_3n" => {
                    if pos >= frame.len() || (frame[pos] & 0xF0) != 0x30 {
                        return Ok(None);
                    }
                    if let Some(exp) = expected_device_id
                        && (frame[pos] & 0x0F) != (exp & 0x0F)
                    {
                        return Ok(None);
                    }
                    pos += 1;
                }
                "$yamaha_2n" => {
                    if pos >= frame.len() || (frame[pos] & 0xF0) != 0x20 {
                        return Ok(None);
                    }
                    if let Some(exp) = expected_device_id
                        && (frame[pos] & 0x0F) != (exp & 0x0F)
                    {
                        return Ok(None);
                    }
                    pos += 1;
                }
                "$yamaha_dev" | "$yamaha_1n" | "$dev_1n" => {
                    if pos >= frame.len() || (frame[pos] & 0xF0) != 0x10 {
                        return Ok(None);
                    }
                    if let Some(exp) = expected_device_id
                        && (frame[pos] & 0x0F) != (exp & 0x0F)
                    {
                        return Ok(None);
                    }
                    pos += 1;
                }
                "$yamaha_0n" => {
                    if pos >= frame.len() || (frame[pos] & 0xF0) != 0x00 {
                        return Ok(None);
                    }
                    if let Some(exp) = expected_device_id
                        && (frame[pos] & 0x0F) != (exp & 0x0F)
                    {
                        return Ok(None);
                    }
                    pos += 1;
                }
                "$channel" | "$wire_ch" => {
                    if pos >= frame.len() || frame[pos] > 0x0F {
                        return Ok(None);
                    }
                    let max_parts = profile.capabilities.multitimbral_parts.max(1);
                    if profile.addressing.strategy == AddressingStrategy::SinglePart
                        && max_parts <= 1
                    {
                        rx_part = profile.addressing.part_base_offset.max(1);
                    } else {
                        rx_part = frame[pos]
                            .saturating_add(profile.addressing.part_base_offset)
                            .clamp(1, max_parts);
                    }
                    pos += 1;
                }
                "$virus_part" | "$virus_single_or_part" => {
                    if pos >= frame.len() {
                        return Ok(None);
                    }
                    let b = frame[pos];
                    let max_parts = profile.capabilities.multitimbral_parts.max(1);
                    if b == 0x40 {
                        rx_part = profile.addressing.part_base_offset.max(1);
                    } else if b <= 0x0F {
                        rx_part = b
                            .saturating_add(profile.addressing.part_base_offset)
                            .clamp(1, max_parts);
                    } else {
                        return Ok(None);
                    }
                    pos += 1;
                }
                "$param_id" | "$param_num" | "$param" | "$id" => {
                    if pos + id_width > frame.len() {
                        return Ok(None);
                    }
                    let slice = &frame[pos..pos + id_width];
                    if slice.iter().any(|&b| b > 0x7F) {
                        return Ok(None);
                    }
                    param_bytes = Some(slice);
                    pos += id_width;
                }
                "$value" | "$val_7bit" | "$data" => {
                    if pos + val_width > frame.len() {
                        return Ok(None);
                    }
                    let slice = &frame[pos..pos + val_width];
                    if slice.iter().any(|&b| b > 0x7F) {
                        return Ok(None);
                    }
                    val_bytes = Some(slice);
                    pos += val_width;
                }
                "$checksum" => {
                    if pos >= frame.len() || frame[pos] > 0x7F {
                        return Ok(None);
                    }
                    rx_ck = Some(frame[pos]);
                    pos += 1;
                }
                _ => return Ok(None),
            },
        }
    }

    if pos != frame.len() {
        return Ok(None);
    }
    let (Some(p_bytes), Some(v_bytes)) = (param_bytes, val_bytes) else {
        return Ok(None);
    };

    if has_cksum && let Some(ck) = rx_ck {
        let hook = codec
            .checksum
            .as_ref()
            .map(|c| c.hook_name())
            .unwrap_or("none");
        let mut payload = Vec::with_capacity(p_bytes.len() + v_bytes.len());
        if let Some(ChecksumSpec::Config { range, .. }) = &codec.checksum
            && !range.is_empty()
        {
            for r in range {
                match r.as_str() {
                    "$param_id" | "$param_num" | "$param" | "$id" => {
                        payload.extend_from_slice(p_bytes);
                    }
                    "$value" | "$val_7bit" | "$data" => {
                        payload.extend_from_slice(v_bytes);
                    }
                    _ => {}
                }
            }
        } else {
            payload.extend_from_slice(p_bytes);
            payload.extend_from_slice(v_bytes);
        }
        let ok = verify_checksum(hook, &payload, ck)
            .map_err(|e| EngineError::InvalidMessage(e.to_string()))?;
        if !ok {
            return Err(EngineError::InvalidMessage(format!(
                "single-param SysEx checksum mismatch (rx 0x{ck:02X})"
            )));
        }
    }

    let matched = profile
        .parameters
        .iter()
        .find(|p| {
            p.codec_ref == codec_name
                && Q2Serializer::resolve_single_param_id_bytes_for_codec(codec_name, codec, p)
                    .is_ok_and(|b| b.as_slice() == p_bytes)
        })
        .or_else(|| {
            // Access Virus Page A (`0x70`) SysEx parameter numbers map 1:1 with Page A MIDI CCs (`cc_fast`).
            if codec_name == "page_a_sysex" && p_bytes.len() == 1 {
                profile
                    .parameters
                    .iter()
                    .find(|p| p.codec_ref == "cc_fast" && p.fast_path_cc == Some(p_bytes[0]))
            } else {
                None
            }
        });

    let mut report = DecodeReport {
        context: ctx.clone(),
        ..Default::default()
    };
    if let Some(param) = matched {
        let value = decode_raw_param_value(Some(codec), param, v_bytes)?;
        report.values.push(DecodedParamValue {
            param_id: param.id.clone(),
            param_index: param.index,
            part: rx_part,
            layer_scope: LayerScope::None,
            value,
        });
    } else {
        report.warnings.push(format!(
            "unknown single-param wire id {:02X?}",
            p_bytes
        ));
    }
    Ok(Some(report))
}

fn try_decode_vintage_fallback(
    profile: &Profile,
    expected_device_id: Option<u8>,
    frame: &[u8],
    ctx: &RxContext,
) -> Result<Option<DecodeReport>, EngineError> {
    let base_part = profile.addressing.part_base_offset.max(1);

    // Oberheim Matrix-1000 / Matrix-6: F0 10 06 06 <param> <value> F7 (7 B)
    if frame.len() == 7
        && frame[0] == 0xF0
        && frame[1] == 0x10
        && frame[2] == 0x06
        && frame[3] == 0x06
        && frame[6] == 0xF7
        && frame[4] <= 0x7F
        && frame[5] <= 0x7F
    {
        let pid = frame[4];
        let v_byte = &frame[5..6];
        let matched = profile
            .parameters
            .iter()
            .find(|p| p.param_id_wire.as_deref() == Some(&[pid]));
        let mut report = DecodeReport {
            context: ctx.clone(),
            ..Default::default()
        };
        if let Some(param) = matched {
            let value = decode_raw_param_value(None, param, v_byte)?;
            report.values.push(DecodedParamValue {
                param_id: param.id.clone(),
                param_index: param.index,
                part: base_part,
                layer_scope: LayerScope::None,
                value,
            });
        } else {
            report
                .warnings
                .push(format!("unknown Matrix-1000 param 0x{pid:02X}"));
        }
        return Ok(Some(report));
    }

    // Yamaha TX81Z / 4-Op FM VCED (0x12) & ACED (0x13): F0 43 <0x1n> <0x12|0x13> <param> <value> F7 (7 B)
    if frame.len() == 7
        && frame[0] == 0xF0
        && frame[1] == 0x43
        && (frame[2] & 0xF0) == 0x10
        && (frame[3] == 0x12 || frame[3] == 0x13)
        && frame[6] == 0xF7
        && frame[4] <= 0x7F
        && frame[5] <= 0x7F
    {
        if let Some(exp) = expected_device_id
            && (frame[2] & 0x0F) != (exp & 0x0F)
        {
            return Ok(None);
        }
        let grp = frame[3];
        let pid = frame[4];
        let v_byte = &frame[5..6];
        let matched = profile.parameters.iter().find(|p| {
            p.param_id_wire.as_deref() == Some(&[grp, pid])
                || (grp == 0x12 && p.param_id_wire.as_deref() == Some(&[pid]))
        });
        let mut report = DecodeReport {
            context: ctx.clone(),
            ..Default::default()
        };
        if let Some(param) = matched {
            let value = decode_raw_param_value(None, param, v_byte)?;
            report.values.push(DecodedParamValue {
                param_id: param.id.clone(),
                param_index: param.index,
                part: base_part,
                layer_scope: LayerScope::None,
                value,
            });
        } else {
            report
                .warnings
                .push(format!("unknown Yamaha 4-Op param 0x{grp:02X} 0x{pid:02X}"));
        }
        return Ok(Some(report));
    }

    Ok(None)
}
