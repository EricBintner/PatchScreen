//! Shared `patchscreen.wire/v0.1` 12-byte `0x53` binary frame codec, JSON control & `daw_bridge`
//! messages, canonical error codes, and `patchscreen.chunk/v1` plugin state chunk.

use std::collections::BTreeMap;

use serde::{Deserialize, Serialize};
use thiserror::Error;

use crate::profile::{BinaryEncoding, ProfileReadiness};
use crate::storage::StorageMedium;

pub const WIRE_VERSION: &str = "0.1";
pub const WIRE_MAGIC: u8 = 0x53; // 'S'
pub const BINARY_FRAME_LEN: usize = 12;

/// Errors returned by the 12-byte binary wire frame codec.
#[derive(Debug, Error, Clone, PartialEq, Eq)]
pub enum WireError {
    #[error("invalid binary frame length: expected {BINARY_FRAME_LEN}, got {0}")]
    InvalidFrameLength(usize),
    #[error("invalid binary frame magic: expected 0x53, got 0x{0:02X}")]
    InvalidMagic(u8),
    #[error("unknown binary frame type: 0x{0:02X}")]
    UnknownFrameType(u8),
    #[error("parameter does not support 12-byte binary encoding (must use JSON param_set)")]
    BinaryUnsupportedType,
    #[error("value {value} out of range for binary encoding {encoding:?}")]
    ValueOutOfRange {
        value: i32,
        encoding: BinaryEncoding,
    },
}

impl WireError {
    pub fn error_code(&self) -> ErrorCode {
        match self {
            WireError::BinaryUnsupportedType => ErrorCode::BinaryUnsupportedType,
            WireError::ValueOutOfRange { .. } => ErrorCode::ValueOutOfRange,
            _ => ErrorCode::InvalidSchema,
        }
    }
}

/// Binary WebSocket frame type byte (offset 1).
#[derive(Debug, Clone, Copy, PartialEq, Eq, Hash, Serialize, Deserialize)]
#[repr(u8)]
pub enum BinaryFrameType {
    /// Client -> Hub parameter write.
    ParamSet = 0x01,
    /// Hub -> Client authoritative parameter delta.
    ParamDelta = 0x02,
    /// Hub -> Client non-motorized physical knob pickup arc.
    HwKnobGhost = 0x03,
    /// Hub -> Client unconfirmed write-only (1-way synth) value.
    ParamUnconfirmed = 0x04,
}

impl TryFrom<u8> for BinaryFrameType {
    type Error = WireError;

    fn try_from(value: u8) -> Result<Self, Self::Error> {
        match value {
            0x01 => Ok(Self::ParamSet),
            0x02 => Ok(Self::ParamDelta),
            0x03 => Ok(Self::HwKnobGhost),
            0x04 => Ok(Self::ParamUnconfirmed),
            other => Err(WireError::UnknownFrameType(other)),
        }
    }
}

/// Decoded 12-byte little-endian `0x53` binary parameter frame (`docs/SPEC.md` §3.4).
#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub struct BinaryFrame {
    pub frame_type: BinaryFrameType,
    pub inst_slot: u8,
    pub part: u8,
    pub param_index: u16,
    pub raw_value: i32,
    pub rev: u32,
}

impl BinaryFrame {
    /// Peeks the fixed header fields (`frame_type`, `inst_slot`, `part`, `param_index`, `rev`)
    /// so receivers can look up schema signedness before decoding bytes `6..8`.
    pub fn peek_header(bytes: &[u8]) -> Result<(BinaryFrameType, u8, u8, u16, u32), WireError> {
        if bytes.len() != BINARY_FRAME_LEN {
            return Err(WireError::InvalidFrameLength(bytes.len()));
        }
        if bytes[0] != WIRE_MAGIC {
            return Err(WireError::InvalidMagic(bytes[0]));
        }
        let frame_type = BinaryFrameType::try_from(bytes[1])?;
        let inst_slot = bytes[2];
        let part = bytes[3];
        let param_index = u16::from_le_bytes([bytes[4], bytes[5]]);
        let rev = u32::from_le_bytes([bytes[8], bytes[9], bytes[10], bytes[11]]);
        Ok((frame_type, inst_slot, part, param_index, rev))
    }

    /// Encodes this frame using the parameter's normative `BinaryEncoding`.
    pub fn encode(&self, encoding: BinaryEncoding) -> Result<[u8; BINARY_FRAME_LEN], WireError> {
        let val_bytes = match encoding {
            BinaryEncoding::JsonOnly => return Err(WireError::BinaryUnsupportedType),
            BinaryEncoding::I16Le => {
                let v = i16::try_from(self.raw_value).map_err(|_| WireError::ValueOutOfRange {
                    value: self.raw_value,
                    encoding,
                })?;
                v.to_le_bytes()
            }
            BinaryEncoding::U16Le => {
                let v = u16::try_from(self.raw_value).map_err(|_| WireError::ValueOutOfRange {
                    value: self.raw_value,
                    encoding,
                })?;
                v.to_le_bytes()
            }
        };

        let idx_bytes = self.param_index.to_le_bytes();
        let rev_bytes = self.rev.to_le_bytes();
        Ok([
            WIRE_MAGIC,
            self.frame_type as u8,
            self.inst_slot,
            self.part,
            idx_bytes[0],
            idx_bytes[1],
            val_bytes[0],
            val_bytes[1],
            rev_bytes[0],
            rev_bytes[1],
            rev_bytes[2],
            rev_bytes[3],
        ])
    }

    /// Decodes a 12-byte frame using the parameter's normative `BinaryEncoding`.
    pub fn decode(bytes: &[u8], encoding: BinaryEncoding) -> Result<Self, WireError> {
        let (frame_type, inst_slot, part, param_index, rev) = Self::peek_header(bytes)?;
        let raw_value = match encoding {
            BinaryEncoding::JsonOnly => return Err(WireError::BinaryUnsupportedType),
            BinaryEncoding::I16Le => i16::from_le_bytes([bytes[6], bytes[7]]) as i32,
            BinaryEncoding::U16Le => u16::from_le_bytes([bytes[6], bytes[7]]) as i32,
        };
        Ok(Self {
            frame_type,
            inst_slot,
            part,
            param_index,
            raw_value,
            rev,
        })
    }
}

// ---------------------------------------------------------------------------
// Canonical Error Codes (18 total, docs/SPEC.md §3.3)
// ---------------------------------------------------------------------------

#[derive(Debug, Clone, Copy, PartialEq, Eq, Hash, Serialize, Deserialize)]
#[serde(rename_all = "SCREAMING_SNAKE_CASE")]
pub enum ErrorCode {
    Unauthorized,
    ForbiddenOrigin,
    InvalidHost,
    InvalidSchema,
    UnknownInstrument,
    UnknownParam,
    ValueOutOfRange,
    BinaryUnsupportedType,
    OwnershipConflict,
    GestureLocked,
    BroadcastIdRefused,
    FlashWriteDenied,
    RecallPartial,
    RecallFailed,
    HardwareOffline,
    QueueSaturated,
    DumpTimeout,
    InternalError,
    SlotReadOnly,
    HardwareWriteDisabled,
    StorageUnsupported,
}

// ---------------------------------------------------------------------------
// Supporting Types
// ---------------------------------------------------------------------------

#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "snake_case")]
pub enum ClientKind {
    Screen,
    DawBridge,
    Cli,
}

#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
pub struct InstrumentSummary {
    pub inst_id: String,
    pub inst_slot: u8,
    pub profile_id: String,
    pub schema_hash: String,
    pub display_name: String,
    pub two_way: bool,
    pub online: bool,
    #[serde(default)]
    pub readiness: ProfileReadiness,
    #[serde(default)]
    pub parameter_count: usize,
}

#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
pub struct ActivePresetInfo {
    pub name: String,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub category: Option<String>,
}

#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
pub struct DawOwnerInfo {
    pub client_id: String,
    pub label: String,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub project_key: Option<String>,
}

#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
pub struct ConflictOwnerInfo {
    pub client_id: String,
    pub label: String,
    pub project_key: String,
    pub mode: ClaimMode,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub part: Option<u8>,
}

#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
pub struct PresetHit {
    pub preset_id: String,
    pub name: String,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub category: Option<String>,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub source_bank: Option<String>,
    #[serde(default, skip_serializing_if = "Vec::is_empty")]
    pub tags: Vec<String>,
}

#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "snake_case")]
pub enum HwActivityKind {
    Knob,
    Key,
    Program,
}

#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "snake_case")]
pub enum ClaimMode {
    Multi,
    Part,
}

#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "snake_case")]
pub enum RecallTier {
    #[serde(rename = "tier1_multi_macro")]
    Tier1MultiMacro,
    #[serde(rename = "tier2a_edit_buffer")]
    Tier2aEditBuffer,
    #[serde(rename = "tier2b_scratch_slots")]
    Tier2bScratchSlots,
}

#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
pub struct RecallPartState {
    pub part: u8,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub bank_cc0: Option<u8>,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub bank_cc32: Option<u8>,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub program: Option<u8>,
    #[serde(default)]
    pub values: BTreeMap<String, serde_json::Value>,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub deep_blob_sha256: Option<String>,
}

#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "snake_case")]
pub enum RecallStatus {
    Ok,
    Partial,
    Canceled,
    Failed,
}

#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "snake_case")]
pub enum TransportSource {
    DawBridge,
    HardwareMidi,
}

#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
pub struct AutomationSlot {
    pub slot: u16,
    pub host_label: String,
    pub target_part: u8,
    pub param_id: String,
    pub fixed: bool,
}

/// Subscription target parts: `"all"` or explicit 1-based part list.
#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
#[serde(untagged)]
pub enum SubscribeParts {
    All(String),
    List(Vec<u8>),
}

impl Default for SubscribeParts {
    fn default() -> Self {
        Self::All("all".into())
    }
}

// ---------------------------------------------------------------------------
// JSON Control Envelope & Messages (docs/SPEC.md §3.3)
// ---------------------------------------------------------------------------

#[derive(Debug, Clone, PartialEq, Serialize, Deserialize)]
pub struct WireEnvelope {
    pub v: String,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub seq: Option<u64>,
    #[serde(flatten)]
    pub message: WireMessage,
}

impl WireEnvelope {
    pub fn new(seq: Option<u64>, message: WireMessage) -> Self {
        Self {
            v: WIRE_VERSION.to_string(),
            seq,
            message,
        }
    }
}

#[derive(Clone, PartialEq, Serialize, Deserialize)]
#[serde(tag = "type", rename_all = "snake_case")]
pub enum WireMessage {
    Hello {
        client_kind: ClientKind,
        client_name: String,
        token: String,
    },
    Welcome {
        hub_id: String,
        client_id: String,
        ui_bundle_hash: String,
        instruments: Vec<InstrumentSummary>,
    },
    Subscribe {
        inst_id: String,
        #[serde(default)]
        parts: SubscribeParts,
        #[serde(default)]
        follow_hw_touch: bool,
    },
    StateSnapshot {
        inst_id: String,
        inst_slot: u8,
        schema_hash: String,
        rev: u32,
        confirmed: bool,
        transport_playing: bool,
        #[serde(default)]
        active_presets: BTreeMap<String, ActivePresetInfo>,
        #[serde(default)]
        daw_ownership: BTreeMap<String, DawOwnerInfo>,
        #[serde(default)]
        values: BTreeMap<String, BTreeMap<String, serde_json::Value>>,
        #[serde(default)]
        hw_ghost_values: BTreeMap<String, BTreeMap<String, serde_json::Value>>,
    },
    GestureBegin {
        inst_id: String,
        part: u8,
        param_id: String,
    },
    GestureEnd {
        inst_id: String,
        part: u8,
        param_id: String,
        final_value: serde_json::Value,
    },
    ParamSet {
        inst_id: String,
        part: u8,
        changes: BTreeMap<String, serde_json::Value>,
    },
    PresetSearch {
        inst_id: String,
        query: String,
        #[serde(default, skip_serializing_if = "Option::is_none")]
        category: Option<String>,
        #[serde(default, skip_serializing_if = "Option::is_none")]
        limit: Option<u32>,
    },
    PresetResults {
        hits: Vec<PresetHit>,
    },
    PresetAudition {
        inst_id: String,
        part: u8,
        preset_id: String,
    },
    SnapshotPush {
        inst_id: String,
        #[serde(default, skip_serializing_if = "Option::is_none")]
        part: Option<u8>,
    },
    HwActivity {
        inst_id: String,
        inst_slot: u8,
        part: u8,
        kind: HwActivityKind,
        #[serde(default, skip_serializing_if = "Option::is_none")]
        param_id: Option<String>,
        ts_ms: u64,
    },
    ControlRename {
        inst_id: String,
        #[serde(default, skip_serializing_if = "Option::is_none")]
        part: Option<u8>,
        param_id: String,
        label: String,
    },
    PartClaim {
        inst_id: String,
        mode: ClaimMode,
        #[serde(default, skip_serializing_if = "Option::is_none")]
        part: Option<u8>,
        project_key: String,
        bridge_label: String,
        #[serde(default)]
        force: bool,
    },
    PartClaimAck {
        inst_id: String,
        accepted: bool,
        mode: ClaimMode,
        #[serde(default, skip_serializing_if = "Option::is_none")]
        part: Option<u8>,
        project_key: String,
        #[serde(default, skip_serializing_if = "Option::is_none")]
        active_owner: Option<DawOwnerInfo>,
        #[serde(default, skip_serializing_if = "Option::is_none")]
        conflict_owner: Option<ConflictOwnerInfo>,
    },
    RecallSnapshot {
        inst_id: String,
        project_key: String,
        tier: RecallTier,
        parts: Vec<RecallPartState>,
        #[serde(default, skip_serializing_if = "Option::is_none")]
        focused_edit_part: Option<u8>,
        #[serde(default)]
        allow_flash_writes: bool,
    },
    RecallProgress {
        inst_id: String,
        tier: RecallTier,
        parts_done: u32,
        parts_total: u32,
        bytes_sent: u64,
        eta_ms: u64,
        cancelable: bool,
    },
    RecallCancel {
        inst_id: String,
        target_seq: u64,
    },
    RecallResult {
        inst_id: String,
        project_key: String,
        tier: RecallTier,
        status: RecallStatus,
        bytes_sent: u64,
        elapsed_ms: u64,
        flash_writes_count: u32,
        cache_hits: u32,
        #[serde(default)]
        skipped_parts: Vec<u8>,
        #[serde(default)]
        warnings: Vec<String>,
    },
    TransportState {
        inst_id: String,
        playing: bool,
        #[serde(default, skip_serializing_if = "Option::is_none")]
        bpm: Option<f64>,
        source: TransportSource,
    },
    AutomationMapUpdate {
        inst_id: String,
        project_key: String,
        mode: ClaimMode,
        #[serde(default, skip_serializing_if = "Option::is_none")]
        part: Option<u8>,
        slots: Vec<AutomationSlot>,
    },
    Error {
        code: ErrorCode,
        message: String,
        recoverable: bool,
    },
}

impl std::fmt::Debug for WireMessage {
    fn fmt(&self, f: &mut std::fmt::Formatter<'_>) -> std::fmt::Result {
        match self {
            Self::Hello {
                client_kind,
                client_name,
                token: _,
            } => f
                .debug_struct("Hello")
                .field("client_kind", client_kind)
                .field("client_name", client_name)
                .field("token", &"[REDACTED]")
                .finish(),
            Self::Welcome {
                hub_id,
                client_id,
                ui_bundle_hash,
                instruments,
            } => f
                .debug_struct("Welcome")
                .field("hub_id", hub_id)
                .field("client_id", client_id)
                .field("ui_bundle_hash", ui_bundle_hash)
                .field("instruments", instruments)
                .finish(),
            Self::Subscribe {
                inst_id,
                parts,
                follow_hw_touch,
            } => f
                .debug_struct("Subscribe")
                .field("inst_id", inst_id)
                .field("parts", parts)
                .field("follow_hw_touch", follow_hw_touch)
                .finish(),
            Self::StateSnapshot {
                inst_id,
                inst_slot,
                schema_hash,
                rev,
                confirmed,
                transport_playing,
                active_presets,
                daw_ownership,
                values,
                hw_ghost_values,
            } => f
                .debug_struct("StateSnapshot")
                .field("inst_id", inst_id)
                .field("inst_slot", inst_slot)
                .field("schema_hash", schema_hash)
                .field("rev", rev)
                .field("confirmed", confirmed)
                .field("transport_playing", transport_playing)
                .field("active_presets", active_presets)
                .field("daw_ownership", daw_ownership)
                .field("values", values)
                .field("hw_ghost_values", hw_ghost_values)
                .finish(),
            Self::GestureBegin {
                inst_id,
                part,
                param_id,
            } => f
                .debug_struct("GestureBegin")
                .field("inst_id", inst_id)
                .field("part", part)
                .field("param_id", param_id)
                .finish(),
            Self::GestureEnd {
                inst_id,
                part,
                param_id,
                final_value,
            } => f
                .debug_struct("GestureEnd")
                .field("inst_id", inst_id)
                .field("part", part)
                .field("param_id", param_id)
                .field("final_value", final_value)
                .finish(),
            Self::ParamSet {
                inst_id,
                part,
                changes,
            } => f
                .debug_struct("ParamSet")
                .field("inst_id", inst_id)
                .field("part", part)
                .field("changes", changes)
                .finish(),
            Self::PresetSearch {
                inst_id,
                query,
                category,
                limit,
            } => f
                .debug_struct("PresetSearch")
                .field("inst_id", inst_id)
                .field("query", query)
                .field("category", category)
                .field("limit", limit)
                .finish(),
            Self::PresetResults { hits } => f
                .debug_struct("PresetResults")
                .field("hits", hits)
                .finish(),
            Self::PresetAudition {
                inst_id,
                part,
                preset_id,
            } => f
                .debug_struct("PresetAudition")
                .field("inst_id", inst_id)
                .field("part", part)
                .field("preset_id", preset_id)
                .finish(),
            Self::SnapshotPush { inst_id, part } => f
                .debug_struct("SnapshotPush")
                .field("inst_id", inst_id)
                .field("part", part)
                .finish(),
            Self::HwActivity {
                inst_id,
                inst_slot,
                part,
                kind,
                param_id,
                ts_ms,
            } => f
                .debug_struct("HwActivity")
                .field("inst_id", inst_id)
                .field("inst_slot", inst_slot)
                .field("part", part)
                .field("kind", kind)
                .field("param_id", param_id)
                .field("ts_ms", ts_ms)
                .finish(),
            Self::ControlRename {
                inst_id,
                part,
                param_id,
                label,
            } => f
                .debug_struct("ControlRename")
                .field("inst_id", inst_id)
                .field("part", part)
                .field("param_id", param_id)
                .field("label", label)
                .finish(),
            Self::PartClaim {
                inst_id,
                mode,
                part,
                project_key,
                bridge_label,
                force,
            } => f
                .debug_struct("PartClaim")
                .field("inst_id", inst_id)
                .field("mode", mode)
                .field("part", part)
                .field("project_key", project_key)
                .field("bridge_label", bridge_label)
                .field("force", force)
                .finish(),
            Self::PartClaimAck {
                inst_id,
                accepted,
                mode,
                part,
                project_key,
                active_owner,
                conflict_owner,
            } => f
                .debug_struct("PartClaimAck")
                .field("inst_id", inst_id)
                .field("accepted", accepted)
                .field("mode", mode)
                .field("part", part)
                .field("project_key", project_key)
                .field("active_owner", active_owner)
                .field("conflict_owner", conflict_owner)
                .finish(),
            Self::RecallSnapshot {
                inst_id,
                project_key,
                tier,
                parts,
                focused_edit_part,
                allow_flash_writes,
            } => f
                .debug_struct("RecallSnapshot")
                .field("inst_id", inst_id)
                .field("project_key", project_key)
                .field("tier", tier)
                .field("parts", parts)
                .field("focused_edit_part", focused_edit_part)
                .field("allow_flash_writes", allow_flash_writes)
                .finish(),
            Self::RecallProgress {
                inst_id,
                tier,
                parts_done,
                parts_total,
                bytes_sent,
                eta_ms,
                cancelable,
            } => f
                .debug_struct("RecallProgress")
                .field("inst_id", inst_id)
                .field("tier", tier)
                .field("parts_done", parts_done)
                .field("parts_total", parts_total)
                .field("bytes_sent", bytes_sent)
                .field("eta_ms", eta_ms)
                .field("cancelable", cancelable)
                .finish(),
            Self::RecallCancel {
                inst_id,
                target_seq,
            } => f
                .debug_struct("RecallCancel")
                .field("inst_id", inst_id)
                .field("target_seq", target_seq)
                .finish(),
            Self::RecallResult {
                inst_id,
                project_key,
                tier,
                status,
                bytes_sent,
                elapsed_ms,
                flash_writes_count,
                cache_hits,
                skipped_parts,
                warnings,
            } => f
                .debug_struct("RecallResult")
                .field("inst_id", inst_id)
                .field("project_key", project_key)
                .field("tier", tier)
                .field("status", status)
                .field("bytes_sent", bytes_sent)
                .field("elapsed_ms", elapsed_ms)
                .field("flash_writes_count", flash_writes_count)
                .field("cache_hits", cache_hits)
                .field("skipped_parts", skipped_parts)
                .field("warnings", warnings)
                .finish(),
            Self::TransportState {
                inst_id,
                playing,
                bpm,
                source,
            } => f
                .debug_struct("TransportState")
                .field("inst_id", inst_id)
                .field("playing", playing)
                .field("bpm", bpm)
                .field("source", source)
                .finish(),
            Self::AutomationMapUpdate {
                inst_id,
                project_key,
                mode,
                part,
                slots,
            } => f
                .debug_struct("AutomationMapUpdate")
                .field("inst_id", inst_id)
                .field("project_key", project_key)
                .field("mode", mode)
                .field("part", part)
                .field("slots", slots)
                .finish(),
            Self::Error {
                code,
                message,
                recoverable,
            } => f
                .debug_struct("Error")
                .field("code", code)
                .field("message", message)
                .field("recoverable", recoverable)
                .finish(),
        }
    }
}

// ---------------------------------------------------------------------------
// Software Library, Settings & Experimental Hardware Storage DTOs (v0.2)
// ---------------------------------------------------------------------------

#[derive(Debug, Clone, Copy, Default, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "snake_case")]
pub enum HwSyncState {
    Synced,
    LocalAhead,
    HwOnly,
    #[default]
    Unlinked,
}

#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
pub struct HwLinkDto {
    pub bank_id: String,
    pub slot: u16,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub rom_id: Option<u16>,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub hw_name: Option<String>,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub last_synced_at: Option<String>,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub raw_sha256: Option<String>,
    #[serde(default)]
    pub sync_state: HwSyncState,
}

#[derive(Debug, Clone, PartialEq, Serialize, Deserialize)]
pub struct PatchDto {
    pub preset_id: String,
    pub inst_id: String,
    pub name: String,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub category: Option<String>,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub source_bank: Option<String>,
    #[serde(default)]
    pub tags: Vec<String>,
    #[serde(default)]
    pub params: BTreeMap<String, serde_json::Value>,
    #[serde(default)]
    pub custom_labels: BTreeMap<String, String>,
    #[serde(default)]
    pub is_favorite: bool,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub hw_link: Option<HwLinkDto>,
    #[serde(default)]
    pub updated_at: String,
}

#[derive(Debug, Clone, Default, PartialEq, Serialize, Deserialize)]
pub struct SettingsDto {
    pub inst_id: String,
    #[serde(default)]
    pub display_name: String,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub midi_in_port: Option<String>,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub midi_out_port: Option<String>,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub midi_out_port_b: Option<String>,
    #[serde(default)]
    pub sysex_device_id: u8,
    #[serde(default)]
    pub packet_delay_ms: u32,
    #[serde(default = "default_soft_thru")]
    pub soft_thru: String,
    #[serde(default)]
    pub tier2b_enabled: bool,
    #[serde(default)]
    pub experimental_hw_write: bool,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub default_view_id: Option<String>,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub theme_id: Option<String>,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub layout_id: Option<String>,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub complexity: Option<String>,
    #[serde(default)]
    pub midi_learn_bindings: serde_json::Value,
    #[serde(default)]
    pub custom_labels: BTreeMap<String, String>,
    #[serde(default)]
    pub checklist_ack: bool,
    #[serde(default)]
    pub updated_at: String,
}

fn default_soft_thru() -> String {
    "auto".to_string()
}

#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
pub struct HwSlotDto {
    pub bank_id: String,
    pub slot: u16,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub name: Option<String>,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub category: Option<String>,
    pub writable: bool,
    pub reserved: bool,
    pub medium: StorageMedium,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub linked_preset_id: Option<String>,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub last_scanned_at: Option<String>,
}

#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
pub struct DryRunWriteResult {
    pub dry_run: bool,
    pub bank_id: String,
    pub slot: u16,
    pub target_name: String,
    pub packet_count: usize,
    pub bytes_to_send: usize,
    pub checksum_hook: String,
    pub preserve_unknown_bytes: bool,
    #[serde(default)]
    pub changed_params: BTreeMap<String, i32>,
    #[serde(default)]
    pub warnings: Vec<String>,
}

#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
pub struct LiveWriteResult {
    pub written: bool,
    pub backup_id: String,
    pub bank_id: String,
    pub slot: u16,
    pub hw_name: String,
    pub bytes_sent: usize,
    pub elapsed_ms: u64,
    pub verified: bool,
    #[serde(default)]
    pub warnings: Vec<String>,
}

// ---------------------------------------------------------------------------
// DAW Bridge Plugin State Chunk (`patchscreen.chunk/v1`)
// ---------------------------------------------------------------------------

pub const PLUGIN_CHUNK_SCHEMA: &str = "patchscreen.chunk/v1";

/// Sparse plugin state chunk saved inside Logic Pro / Reason project files.
#[derive(Debug, Clone, PartialEq, Serialize, Deserialize)]
pub struct PluginChunkV1 {
    pub schema: String,
    pub project_key: String,
    pub inst_id: String,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub profile_id: Option<String>,
    pub mode: ClaimMode,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub part: Option<u8>,
    pub bridge_label: String,
    pub tier: RecallTier,
    #[serde(default)]
    pub allow_flash_writes: bool,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub focused_edit_part: Option<u8>,
    #[serde(default)]
    pub parts: Vec<RecallPartState>,
    #[serde(default)]
    pub automation_map: Vec<AutomationSlot>,
    #[serde(default)]
    pub slot_values: BTreeMap<u16, f32>,
}

impl Default for PluginChunkV1 {
    fn default() -> Self {
        Self {
            schema: PLUGIN_CHUNK_SCHEMA.to_string(),
            project_key: String::new(),
            inst_id: String::new(),
            profile_id: None,
            mode: ClaimMode::Multi,
            part: None,
            bridge_label: "PatchScreen Bridge".to_string(),
            tier: RecallTier::Tier1MultiMacro,
            allow_flash_writes: false,
            focused_edit_part: None,
            parts: Vec::new(),
            automation_map: Vec::new(),
            slot_values: BTreeMap::new(),
        }
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn binary_frame_signed_and_unsigned_round_trip() {
        let neg = BinaryFrame {
            frame_type: BinaryFrameType::ParamSet,
            inst_slot: 0,
            part: 1,
            param_index: 4,
            raw_value: -1,
            rev: 0,
        };
        let buf = neg.encode(BinaryEncoding::I16Le).unwrap();
        assert_eq!(buf[0], 0x53);
        assert_eq!([buf[6], buf[7]], [0xFF, 0xFF]);
        let dec = BinaryFrame::decode(&buf, BinaryEncoding::I16Le).unwrap();
        assert_eq!(dec, neg);

        let big = BinaryFrame {
            frame_type: BinaryFrameType::ParamDelta,
            inst_slot: 2,
            part: 10,
            param_index: 512,
            raw_value: 50_000,
            rev: 482,
        };
        let buf = big.encode(BinaryEncoding::U16Le).unwrap();
        let dec = BinaryFrame::decode(&buf, BinaryEncoding::U16Le).unwrap();
        assert_eq!(dec, big);

        // JsonOnly rejected
        assert_eq!(
            neg.encode(BinaryEncoding::JsonOnly),
            Err(WireError::BinaryUnsupportedType)
        );
        assert_eq!(
            BinaryFrame::decode(&buf, BinaryEncoding::JsonOnly),
            Err(WireError::BinaryUnsupportedType)
        );

        // Out of range rejected
        let oor = BinaryFrame {
            raw_value: -1,
            ..big
        };
        assert!(matches!(
            oor.encode(BinaryEncoding::U16Le),
            Err(WireError::ValueOutOfRange { .. })
        ));
    }

    #[test]
    fn wire_envelope_json_round_trip() {
        let env = WireEnvelope::new(
            Some(19),
            WireMessage::RecallSnapshot {
                inst_id: "xl7-main".into(),
                project_key: "proj-8f2c".into(),
                tier: RecallTier::Tier1MultiMacro,
                parts: vec![RecallPartState {
                    part: 1,
                    bank_cc0: Some(0),
                    bank_cc32: Some(0),
                    program: Some(14),
                    values: BTreeMap::from([("10".into(), serde_json::json!(84))]),
                    deep_blob_sha256: None,
                }],
                focused_edit_part: None,
                allow_flash_writes: false,
            },
        );
        let json = serde_json::to_string(&env).unwrap();
        let back: WireEnvelope = serde_json::from_str(&json).unwrap();
        assert_eq!(back, env);
    }

    #[test]
    fn error_code_serde_names() {
        let s = serde_json::to_string(&ErrorCode::BinaryUnsupportedType).unwrap();
        assert_eq!(s, "\"BINARY_UNSUPPORTED_TYPE\"");
        let s2 = serde_json::to_string(&ErrorCode::OwnershipConflict).unwrap();
        assert_eq!(s2, "\"OWNERSHIP_CONFLICT\"");
        assert_eq!(serde_json::to_string(&ErrorCode::SlotReadOnly).unwrap(), "\"SLOT_READ_ONLY\"");
        assert_eq!(
            serde_json::to_string(&ErrorCode::HardwareWriteDisabled).unwrap(),
            "\"HARDWARE_WRITE_DISABLED\""
        );
        assert_eq!(
            serde_json::to_string(&ErrorCode::StorageUnsupported).unwrap(),
            "\"STORAGE_UNSUPPORTED\""
        );
    }

    #[test]
    fn v02_storage_dtos_json_round_trip() {
        let patch = PatchDto {
            preset_id: "p-1".into(),
            inst_id: "xl7".into(),
            name: "Warm Pad".into(),
            category: Some("PAD".into()),
            source_bank: Some("user0".into()),
            tags: vec!["pad".into()],
            params: BTreeMap::from([("cutoff".into(), serde_json::json!(64))]),
            custom_labels: BTreeMap::new(),
            is_favorite: true,
            hw_link: Some(HwLinkDto {
                bank_id: "user0".into(),
                slot: 14,
                rom_id: Some(14),
                hw_name: Some("PAD:Warm Pad".into()),
                last_synced_at: Some("2026-12-22T00:00:00Z".into()),
                raw_sha256: Some("abc".into()),
                sync_state: HwSyncState::Synced,
            }),
            updated_at: "2026-12-22T00:00:00Z".into(),
        };
        let back: PatchDto = serde_json::from_str(&serde_json::to_string(&patch).unwrap()).unwrap();
        assert_eq!(back, patch);

        let settings = SettingsDto {
            inst_id: "xl7".into(),
            display_name: "XL-7".into(),
            midi_in_port: None,
            midi_out_port: None,
            midi_out_port_b: Some("Proteus Port B".into()),
            sysex_device_id: 0,
            packet_delay_ms: 15,
            soft_thru: "auto".into(),
            tier2b_enabled: false,
            experimental_hw_write: false,
            default_view_id: None,
            theme_id: Some("phosphor".into()),
            layout_id: Some("standard".into()),
            complexity: Some("studio".into()),
            midi_learn_bindings: serde_json::json!({}),
            custom_labels: BTreeMap::new(),
            checklist_ack: true,
            updated_at: "2026-12-22T00:00:00Z".into(),
        };
        let sback: SettingsDto =
            serde_json::from_str(&serde_json::to_string(&settings).unwrap()).unwrap();
        assert_eq!(sback, settings);
    }
}
