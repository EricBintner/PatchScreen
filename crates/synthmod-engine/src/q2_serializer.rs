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

use synthmod_core::csv_table::ParamScope;
use synthmod_core::hooks::{encode_u14_be, encode_value};
use synthmod_core::profile::{
    AddressingStrategy, CodecDef, CodecKind, FrameToken, ParameterDef, Profile,
};

use crate::error::EngineError;
use crate::sysex_asm::validate_unicast_device_id;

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
            }
            None => self.contexts.clear(),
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
    /// without mutating `tx_context` yet (call with a mutable copy when committing).
    fn compute_pairs(
        profile: &Profile,
        param: &ParameterDef,
        item: &Q2EditItem,
        ctx: &mut TxContext,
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
            ctx.active_preset = Some(item.value);
            return Ok(vec![(param_wire, item.value)]);
        }
        if layer_sel == Some(param_wire.as_slice()) {
            ctx.active_layer = Some(item.value);
            return Ok(vec![(param_wire, item.value)]);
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
            let target_layer = lc as i32;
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

    /// Resolves the 14-bit NRPN parameter number (`0..=16383`) for a `CodecKind::MidiNrpn` parameter.
    fn resolve_nrpn_addr(param: &ParameterDef) -> Result<u16, EngineError> {
        let addr = if let Some(nrpn) = param.fast_path_nrpn {
            nrpn
        } else if let Some(wire) = param.param_id_wire.as_deref() {
            match wire {
                [b] => (*b & 0x7F) as u16,
                [msb, lsb, ..] => (((*msb & 0x7F) as u16) << 7) | ((*lsb & 0x7F) as u16),
                [] => param.index,
            }
        } else {
            param.index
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
                let wire_ch = item.part.saturating_sub(profile.addressing.part_base_offset) & 0x0F;
                let val = if param.range[0] < 0 && param.range[0] >= -64 && param.range[1] <= 63 {
                    (item.value.clamp(param.range[0], param.range[1]) + 64).clamp(0, 127) as u8
                } else {
                    item.value.clamp(0, 127) as u8
                };
                return Ok(SerializedFrame {
                    bytes: vec![0xB0 | wire_ch, cc & 0x7F, val],
                    pair_count: 0,
                    edits: vec![item.clone()],
                });
            }
            CodecKind::MidiNrpn => {
                let wire_ch = item.part.saturating_sub(profile.addressing.part_base_offset) & 0x0F;
                let status = 0xB0 | wire_ch;
                let clamped = item.value.clamp(param.range[0], param.range[1]);

                // If a profile marks a parameter `midi_nrpn` without an NRPN address or wire ID
                // but provides `fast_path_cc` (e.g. Prophet Rev2 `osc.sub` CC 8), emit the CC fast path
                // rather than colliding `param.index` with another parameter's NRPN address.
                if param.fast_path_nrpn.is_none()
                    && param.param_id_wire.is_none()
                    && let Some(cc) = param.fast_path_cc
                {
                    let val = if param.range[0] < 0 && param.range[0] >= -64 && param.range[1] <= 63
                    {
                        (clamped + 64).clamp(0, 127) as u8
                    } else {
                        clamped.clamp(0, 127) as u8
                    };
                    return Ok(SerializedFrame {
                        bytes: vec![status, cc & 0x7F, val],
                        pair_count: 0,
                        edits: vec![item.clone()],
                    });
                }

                let nrpn_addr = Self::resolve_nrpn_addr(param)?;
                let nrpn_msb = ((nrpn_addr >> 7) & 0x7F) as u8;
                let nrpn_lsb = (nrpn_addr & 0x7F) as u8;

                let needs_14bit = param.range[1] > 127
                    || param.range[0] < -64
                    || (param.range[1] - param.range[0]) > 127;

                let bytes = if needs_14bit {
                    let raw_14 = if param.range[0] < 0 {
                        (clamped + 8_192).clamp(0, 16_383) as u16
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
                    let data_msb = if param.range[0] < 0 {
                        (clamped + 64).clamp(0, 127) as u8
                    } else {
                        clamped.clamp(0, 127) as u8
                    };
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
            CodecKind::Sysex => {}
        }

        let mut next_ctx = self.context_for(item.device_id);
        let pairs = Self::compute_pairs(profile, param, item, &mut next_ctx)?;
        let pair_count = pairs.len();
        let bytes = profile.encode_param_edit(&param.codec_ref, item.device_id, &pairs)?;
        self.contexts.insert(item.device_id, next_ctx);

        Ok(SerializedFrame {
            bytes,
            pair_count,
            edits: vec![item.clone()],
        })
    }

    /// Serializes a slice of edits using batched `param_edit` frames up to `max_pairs` per frame
    /// (typically `K=8` when stopped & `Q1` idle `>150 ms`). Returns frames in emission order.
    pub fn serialize_batch(
        &mut self,
        profile: &Profile,
        items: &[Q2EditItem],
        max_pairs: usize,
    ) -> Result<Vec<SerializedFrame>, EngineError> {
        let hard_max = (profile.capabilities.batch_edit.spec_hard_max_pairs as usize).max(1);
        let limit = max_pairs.clamp(1, hard_max);

        let mut frames = Vec::new();
        let mut cur_device: Option<u8> = None;
        let mut cur_codec: Option<String> = None;
        let mut cur_pairs: Vec<(Vec<u8>, i32)> = Vec::new();
        let mut cur_edits: Vec<Q2EditItem> = Vec::new();

        let flush = |frames: &mut Vec<SerializedFrame>,
                     cur_device: &mut Option<u8>,
                     cur_codec: &mut Option<String>,
                     cur_pairs: &mut Vec<(Vec<u8>, i32)>,
                     cur_edits: &mut Vec<Q2EditItem>|
         -> Result<(), EngineError> {
            if cur_pairs.is_empty() {
                return Ok(());
            }
            let dev = cur_device.take().unwrap();
            let codec_name = cur_codec.take().unwrap();
            let bytes = profile.encode_param_edit(&codec_name, dev, cur_pairs)?;
            frames.push(SerializedFrame {
                bytes,
                pair_count: cur_pairs.len(),
                edits: std::mem::take(cur_edits),
            });
            cur_pairs.clear();
            Ok(())
        };

        for item in items {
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

            if codec.kind != CodecKind::Sysex
                || Self::is_addressed_sysex(codec, param)
                || !profile.capabilities.batch_edit.enabled
            {
                flush(
                    &mut frames,
                    &mut cur_device,
                    &mut cur_codec,
                    &mut cur_pairs,
                    &mut cur_edits,
                )?;
                frames.push(self.serialize_single(profile, item)?);
                continue;
            }

            // Flush if device or codec changes.
            if (cur_device.is_some() && cur_device != Some(item.device_id))
                || (cur_codec.is_some() && cur_codec.as_deref() != Some(param.codec_ref.as_str()))
            {
                flush(
                    &mut frames,
                    &mut cur_device,
                    &mut cur_codec,
                    &mut cur_pairs,
                    &mut cur_edits,
                )?;
            }

            // Simulate adding item to current context; flush if it would exceed limit.
            let mut trial_ctx = self.context_for(item.device_id);
            let pairs = Self::compute_pairs(profile, param, item, &mut trial_ctx)?;
            if !cur_pairs.is_empty() && cur_pairs.len() + pairs.len() > limit {
                flush(
                    &mut frames,
                    &mut cur_device,
                    &mut cur_codec,
                    &mut cur_pairs,
                    &mut cur_edits,
                )?;
                // Recompute against fresh committed context (same as trial_ctx since flush didn't change ctx).
                let mut fresh_ctx = self.context_for(item.device_id);
                let fresh_pairs = Self::compute_pairs(profile, param, item, &mut fresh_ctx)?;
                self.contexts.insert(item.device_id, fresh_ctx);
                cur_device = Some(item.device_id);
                cur_codec = Some(param.codec_ref.clone());
                cur_pairs.extend(fresh_pairs);
                cur_edits.push(item.clone());
            } else {
                self.contexts.insert(item.device_id, trial_ctx);
                cur_device = Some(item.device_id);
                cur_codec = Some(param.codec_ref.clone());
                cur_pairs.extend(pairs);
                cur_edits.push(item.clone());
            }
        }

        flush(
            &mut frames,
            &mut cur_device,
            &mut cur_codec,
            &mut cur_pairs,
            &mut cur_edits,
        )?;
        Ok(frames)
    }
}
