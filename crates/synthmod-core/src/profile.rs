//! `synthmod.profile/v0.1` YAML parser, validator, compiled `/schema` serializer,
//! atomic SysEx encoder, and stateful left-to-right SysEx decoder.

use std::collections::{BTreeMap, BTreeSet};
use std::path::Path;

use serde::{Deserialize, Serialize};
use sha2::{Digest, Sha256};
use thiserror::Error;

use crate::csv_table::{CsvParamRow, ParamScope, load_param_table_csv, parse_param_table_csv};
use crate::golden::{GoldenTest, run_golden_tests};
use crate::hooks::{HookError, compute_checksum, decode_id, decode_value, encode_id, encode_value};
use crate::storage::{
    CompiledStorageSummary, StorageGoldenTest, StorageSpec, StorageTier, VerificationTier,
    run_storage_golden_tests,
};

pub const PROFILE_SCHEMA: &str = "synthmod.profile/v0.1";
pub const PROFILE_SCHEMA_V02: &str = "synthmod.profile/v0.2";

/// Errors produced when loading, validating, encoding, or decoding a synth profile.
#[derive(Debug, Error)]
pub enum ProfileError {
    #[error("I/O error reading {path}: {source}")]
    Io {
        path: String,
        #[source]
        source: std::io::Error,
    },
    #[error("YAML parse error in {path}: {message}")]
    Yaml { path: String, message: String },
    #[error("CSV error in {path}: {message}")]
    Csv { path: String, message: String },
    #[error("invalid param_table_csv path '{path}': {reason}")]
    InvalidCsvPath { path: String, reason: String },
    #[error("schema validation error: {0}")]
    Validation(String),
    #[error("unknown codec '{0}'")]
    UnknownCodec(String),
    #[error("broadcast device ID 0x7F is refused for writes and dump requests")]
    BroadcastIdRefused,
    #[error("codec hook error: {0}")]
    Hook(#[from] HookError),
    #[error("invalid SysEx frame: {0}")]
    InvalidFrame(String),
    #[error("golden tests failed: {0}")]
    GoldenFailed(String),
}

// ---------------------------------------------------------------------------
// Profile Schema Structs (`synthmod.profile/v0.1`)
// ---------------------------------------------------------------------------

#[derive(Debug, Clone, PartialEq, Serialize, Deserialize)]
pub struct Profile {
    pub schema: String,
    pub meta: ProfileMeta,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub param_table_csv: Option<String>,
    pub capabilities: Capabilities,
    #[serde(default)]
    pub setup_checklist: Vec<SetupChecklistItem>,
    pub addressing: Addressing,
    pub codecs: BTreeMap<String, CodecDef>,
    #[serde(default)]
    pub dumps: BTreeMap<String, DumpDef>,
    pub semantic_blocks: Vec<SemanticBlock>,
    pub parameters: Vec<ParameterDef>,
    pub golden_tests: Vec<GoldenTest>,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub storage: Option<StorageSpec>,
    #[serde(default, skip_serializing_if = "Vec::is_empty")]
    pub storage_golden_tests: Vec<StorageGoldenTest>,

    /// Computed SHA-256 of the compiled `/schema` JSON (`"sha256:<hex>"`).
    #[serde(skip)]
    pub schema_hash: String,
    /// Loaded CSV rows keyed by `param_id_ref`.
    #[serde(skip)]
    pub csv_rows: BTreeMap<String, CsvParamRow>,
}

#[derive(Debug, Clone, Copy, Default, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "snake_case")]
pub enum ProfileReadiness {
    Full,
    StorageStub,
    #[default]
    Draft,
}

#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
pub struct ProfileMeta {
    pub id: String,
    pub manufacturer: String,
    pub model: String,
    pub family: String,
    pub profile_version: String,
    pub license: String,
    #[serde(default)]
    pub rom_disclaimer: String,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub readiness: Option<ProfileReadiness>,
}

#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
pub struct Capabilities {
    pub two_way: bool,
    pub multitimbral_parts: u8,
    #[serde(default = "default_one_u8")]
    pub midi_inputs: u8,
    #[serde(default = "default_one_u8")]
    pub midi_outputs: u8,
    pub edit_buffer_mode: String,
    #[serde(default = "default_edit_buffer_scope")]
    pub edit_buffer_scope: String,
    #[serde(default = "default_user_storage_type")]
    pub user_storage_type: String,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub scratch_user_slots: Option<ScratchUserSlots>,
    pub sysex_device_id: SysexDeviceId,
    pub batch_edit: BatchEdit,
    pub packet_delay_ms: PacketDelayMs,
    #[serde(default = "default_bps_playing")]
    pub max_sysex_bps_playing: u32,
    #[serde(default = "default_bps_idle")]
    pub max_sysex_bps_idle: u32,
    #[serde(default)]
    pub supports_running_status: bool,
}

fn default_one_u8() -> u8 {
    1
}
fn default_edit_buffer_scope() -> String {
    "single_shared".into()
}
fn default_user_storage_type() -> String {
    "ram".into()
}
fn default_bps_playing() -> u32 {
    625
}
fn default_bps_idle() -> u32 {
    1250
}

#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
pub struct ScratchUserSlots {
    pub enabled_by_default: bool,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub bank_cc0: Option<u8>,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub bank_cc32: Option<u8>,
    pub slot_start: u16,
    pub slot_end: u16,
    pub global_index_start: u16,
    pub global_index_end: u16,
    #[serde(default)]
    pub requires_memory_protect_off: bool,
}

#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
pub struct SysexDeviceId {
    pub min: u8,
    pub max: u8,
    pub default: u8,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub broadcast: Option<u8>,
    #[serde(default)]
    pub allow_broadcast_writes: bool,
    #[serde(default)]
    pub allow_broadcast_dump_requests: bool,
    #[serde(default = "default_true")]
    pub identity_inquiry_only: bool,
}

fn default_true() -> bool {
    true
}

#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
pub struct BatchEdit {
    pub enabled: bool,
    pub max_pairs_playing: u8,
    pub max_pairs_idle: u8,
    pub spec_hard_max_pairs: u8,
}

#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
pub struct PacketDelayMs {
    pub min: u32,
    pub max: u32,
    pub default: u32,
    pub safe_fallback: u32,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub dump_upload_min_ms: Option<u32>,
}

#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
pub struct SetupChecklistItem {
    pub id: String,
    pub label: String,
    pub required: String,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub why: Option<String>,
}

#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "snake_case")]
pub enum AddressingStrategy {
    StatefulContextSelect,
    #[serde(rename = "hierarchical_4byte_addr")]
    Hierarchical4ByteAddr,
    ChannelIndexed,
    SinglePart,
}

#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
pub struct Addressing {
    pub strategy: AddressingStrategy,
    #[serde(default = "default_one_u8")]
    pub part_base_offset: u8,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub channel_select_param_id_wire: Option<Vec<u8>>,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub preset_select_param_id_wire: Option<Vec<u8>>,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub layer_select_param_id_wire: Option<Vec<u8>>,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub edit_buffer_preset_value: Option<i32>,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub all_layers_value: Option<i32>,
}

#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "snake_case")]
pub enum CodecKind {
    Sysex,
    MidiCc,
    MidiNrpn,
}

/// Template token inside a codec `frame[]` array (either a literal byte or `"$placeholder"`).
#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
#[serde(untagged)]
pub enum FrameToken {
    Byte(u8),
    Var(String),
}

#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
#[serde(untagged)]
pub enum ChecksumSpec {
    Hook(String),
    Config {
        hook: String,
        #[serde(default)]
        range: Vec<String>,
    },
}

impl ChecksumSpec {
    pub fn hook_name(&self) -> &str {
        match self {
            ChecksumSpec::Hook(s) => s.as_str(),
            ChecksumSpec::Config { hook, .. } => hook.as_str(),
        }
    }
}

#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
pub struct CodecDef {
    pub kind: CodecKind,
    #[serde(default)]
    pub frame: Vec<FrameToken>,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub id_encoding: Option<String>,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub val_encoding: Option<String>,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub checksum: Option<ChecksumSpec>,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub batch_group_by: Option<String>,
}

#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "snake_case")]
pub enum DumpMode {
    OpenLoop,
    ClosedLoopAck,
    ManualReceiveOnly,
}

#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
pub struct UnlockFooter {
    pub param_id_wire: Vec<u8>,
    #[serde(default = "default_true")]
    pub restore_channel_rom_id: bool,
    #[serde(default = "default_true")]
    pub use_profile_device_id: bool,
}

#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
pub struct DumpHeaderField {
    pub name: String,
    pub enc: String,
}

#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
pub struct DumpDef {
    pub mode: DumpMode,
    #[serde(default)]
    pub request: Vec<FrameToken>,
    #[serde(default)]
    pub header_match: Vec<FrameToken>,
    #[serde(default)]
    pub max_packet_bytes: u16,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub upload_inter_packet_pause_ms: Option<u32>,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub unlock_footer: Option<UnlockFooter>,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub checksum: Option<String>,
    #[serde(default)]
    pub timeout_ms: u32,
    #[serde(default)]
    pub header_fields: Vec<DumpHeaderField>,
}

#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
pub struct SemanticBlock {
    pub id: String,
    #[serde(rename = "type")]
    pub block_type: String,
    pub label: String,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub count: Option<u32>,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub slots: Option<u32>,
    #[serde(default, skip_serializing_if = "Vec::is_empty")]
    pub modes: Vec<String>,
}

#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "snake_case")]
pub enum ValueType {
    Int,
    Enum,
    Bool,
    Str,
}

#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
#[serde(untagged)]
pub enum ParamDefault {
    Int(i32),
    Bool(bool),
    Str(String),
}

impl ParamDefault {
    pub fn as_i32(&self) -> Option<i32> {
        match self {
            ParamDefault::Int(v) => Some(*v),
            ParamDefault::Bool(b) => Some(if *b { 1 } else { 0 }),
            ParamDefault::Str(_) => None,
        }
    }
}

/// Normative 12-byte binary frame encoding derived strictly from the parameter's schema.
#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "snake_case")]
pub enum BinaryEncoding {
    #[serde(rename = "u16_le")]
    U16Le,
    #[serde(rename = "i16_le")]
    I16Le,
    JsonOnly,
}

#[derive(Debug, Clone, PartialEq, Serialize, Deserialize)]
pub struct ParameterDef {
    pub id: String,
    pub index: u16,
    pub block: String,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub role: Option<String>,
    pub label: String,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub short_label: Option<String>,
    pub value_type: ValueType,
    pub range: [i32; 2],
    pub default: ParamDefault,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub unit: Option<String>,
    #[serde(default, skip_serializing_if = "Vec::is_empty")]
    pub enum_values: Vec<String>,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub display_map: Option<serde_json::Value>,
    pub codec_ref: String,
    /// Mandatory for layer expansion: `-1` for global/common/all-layers, `0..=3` for Layer 1–4.
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub layer_context: Option<i8>,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub param_id_ref: Option<String>,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub param_id_wire: Option<Vec<u8>>,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub addr_4b: Option<Vec<u8>>,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub fast_path_cc: Option<u8>,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub fast_path_nrpn: Option<u16>,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub scope: Option<ParamScope>,
    pub automatable_priority: u8,
}

impl ParameterDef {
    /// Computes the normative binary wire encoding (`docs/SPEC.md` §3.4).
    pub fn binary_encoding(&self) -> BinaryEncoding {
        if self.value_type == ValueType::Str
            || self.range[0] < i16::MIN as i32
            || self.range[1] > u16::MAX as i32
        {
            BinaryEncoding::JsonOnly
        } else if self.range[0] < 0 {
            BinaryEncoding::I16Le
        } else {
            BinaryEncoding::U16Le
        }
    }
}

// ---------------------------------------------------------------------------
// Compiled `/v1/instruments/{inst_id}/schema` Output (NO Raw SysEx Internals)
// ---------------------------------------------------------------------------

#[derive(Debug, Clone, PartialEq, Serialize, Deserialize)]
pub struct CompiledCapabilities {
    pub two_way: bool,
    pub multitimbral_parts: u8,
    pub midi_inputs: u8,
    pub midi_outputs: u8,
    pub edit_buffer_mode: String,
    pub edit_buffer_scope: String,
    pub user_storage_type: String,
    pub has_scratch_user_slots: bool,
}

#[derive(Debug, Clone, PartialEq, Serialize, Deserialize)]
pub struct CompiledParameter {
    pub id: String,
    pub index: u16,
    pub block: String,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub role: Option<String>,
    pub label: String,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub short_label: Option<String>,
    pub value_type: ValueType,
    pub range: [i32; 2],
    pub default: ParamDefault,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub unit: Option<String>,
    #[serde(skip_serializing_if = "Vec::is_empty")]
    pub enum_values: Vec<String>,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub display_map: Option<serde_json::Value>,
    pub layer_context: i8,
    pub binary_encoding: BinaryEncoding,
    pub automatable_priority: u8,
}

#[derive(Debug, Clone, PartialEq, Serialize, Deserialize)]
pub struct CompiledSchema {
    pub meta: ProfileMeta,
    pub schema_hash: String,
    pub capabilities: CompiledCapabilities,
    pub setup_checklist: Vec<SetupChecklistItem>,
    pub semantic_blocks: Vec<SemanticBlock>,
    pub parameters: Vec<CompiledParameter>,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub storage: Option<CompiledStorageSummary>,
}

// ---------------------------------------------------------------------------
// Stateful RX Context & Decode Results
// ---------------------------------------------------------------------------

#[derive(Debug, Clone, Default, PartialEq, Eq, Serialize, Deserialize)]
pub struct RxContext {
    pub active_channel: Option<i32>,
    pub active_preset: Option<i32>,
    pub active_layer: Option<i32>,
    #[serde(default)]
    pub last_ctx_ts_ms: u64,
}

#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "snake_case")]
pub enum LayerScope {
    None,
    Single(u8),
    All,
}

#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
pub struct DecodedParamValue {
    pub param_id: String,
    pub param_index: u16,
    pub part: u8,
    pub layer_scope: LayerScope,
    pub value: i32,
}

#[derive(Debug, Clone, Default, PartialEq, Eq)]
pub struct DecodeReport {
    pub values: Vec<DecodedParamValue>,
    pub warnings: Vec<String>,
    pub context: RxContext,
}

// ---------------------------------------------------------------------------
// Loading, Validation, Encoding & Decoding
// ---------------------------------------------------------------------------

impl Profile {
    /// Loads a `.synth.yaml` file (plus adjacent `param_table_csv` if declared),
    /// validates every invariant, computes `schema_hash`, and runs all `golden_tests[]`.
    pub fn load_from_path(path: &Path) -> Result<Self, ProfileError> {
        let yaml_text = std::fs::read_to_string(path).map_err(|e| ProfileError::Io {
            path: path.display().to_string(),
            source: e,
        })?;
        let profile_dir = path.parent().unwrap_or_else(|| Path::new("."));
        let mut profile: Profile =
            yaml_serde::from_str(&yaml_text).map_err(|e| ProfileError::Yaml {
                path: path.display().to_string(),
                message: e.to_string(),
            })?;

        if let Some(csv_rel) = profile.param_table_csv.clone() {
            let rows = load_param_table_csv(profile_dir, &csv_rel)?;
            profile.csv_rows = rows;
        }

        profile.validate_and_finalize()?;
        let report = run_golden_tests(&profile)?;
        if !report.is_ok() {
            let summary = report
                .failures
                .iter()
                .map(|f| format!("{}: {}", f.name, f.reason))
                .collect::<Vec<_>>()
                .join("; ");
            return Err(ProfileError::GoldenFailed(summary));
        }
        let storage_report = run_storage_golden_tests(&profile)?;
        if !storage_report.is_ok() {
            let summary = storage_report
                .failures
                .iter()
                .map(|f| format!("{}: {}", f.name, f.reason))
                .collect::<Vec<_>>()
                .join("; ");
            return Err(ProfileError::GoldenFailed(summary));
        }
        Ok(profile)
    }

    /// Loads a profile directly from YAML and optional CSV strings (for tests).
    pub fn load_from_str(yaml_text: &str, csv_text: Option<&str>) -> Result<Self, ProfileError> {
        let mut profile: Profile =
            yaml_serde::from_str(yaml_text).map_err(|e| ProfileError::Yaml {
                path: "<memory>".into(),
                message: e.to_string(),
            })?;
        if let Some(rel) = profile.param_table_csv.clone() {
            crate::csv_table::validate_relative_csv_path(&rel)?;
            let text = csv_text.ok_or_else(|| {
                ProfileError::Validation(format!(
                    "profile declares param_table_csv '{rel}' but no CSV text was provided"
                ))
            })?;
            profile.csv_rows = parse_param_table_csv(text, &rel)?;
        }
        profile.validate_and_finalize()?;
        let report = run_golden_tests(&profile)?;
        if !report.is_ok() {
            let summary = report
                .failures
                .iter()
                .map(|f| format!("{}: {}", f.name, f.reason))
                .collect::<Vec<_>>()
                .join("; ");
            return Err(ProfileError::GoldenFailed(summary));
        }
        let storage_report = run_storage_golden_tests(&profile)?;
        if !storage_report.is_ok() {
            let summary = storage_report
                .failures
                .iter()
                .map(|f| format!("{}: {}", f.name, f.reason))
                .collect::<Vec<_>>()
                .join("; ");
            return Err(ProfileError::GoldenFailed(summary));
        }
        Ok(profile)
    }

    /// Resolves `param_id_ref` entries from CSV, checks invariants, and computes `schema_hash`.
    pub fn validate_and_finalize(&mut self) -> Result<(), ProfileError> {
        if self.schema != PROFILE_SCHEMA && self.schema != PROFILE_SCHEMA_V02 {
            return Err(ProfileError::Validation(format!(
                "unsupported schema '{}', expected '{PROFILE_SCHEMA}' or '{PROFILE_SCHEMA_V02}'",
                self.schema
            )));
        }
        if self.capabilities.sysex_device_id.allow_broadcast_writes {
            return Err(ProfileError::Validation(
                "allow_broadcast_writes must be false".into(),
            ));
        }
        if self
            .capabilities
            .sysex_device_id
            .allow_broadcast_dump_requests
        {
            return Err(ProfileError::Validation(
                "allow_broadcast_dump_requests must be false".into(),
            ));
        }

        let block_ids: BTreeSet<&str> = self
            .semantic_blocks
            .iter()
            .map(|b| b.id.as_str())
            .collect();
        let mut seen_ids = BTreeSet::new();
        let mut seen_indices = BTreeSet::new();

        for param in &mut self.parameters {
            if !seen_ids.insert(param.id.clone()) {
                return Err(ProfileError::Validation(format!(
                    "duplicate parameter id '{}'",
                    param.id
                )));
            }
            if !seen_indices.insert(param.index) {
                return Err(ProfileError::Validation(format!(
                    "duplicate parameter index {} on '{}'",
                    param.index, param.id
                )));
            }
            if !block_ids.contains(param.block.as_str()) {
                return Err(ProfileError::Validation(format!(
                    "parameter '{}' references unknown block '{}'",
                    param.id, param.block
                )));
            }
            let codec = self.codecs.get(&param.codec_ref).ok_or_else(|| {
                ProfileError::Validation(format!(
                    "parameter '{}' references unknown codec '{}'",
                    param.id, param.codec_ref
                ))
            })?;

            // Resolve param_id_ref from adjacent CSV
            if let Some(ref_key) = param.param_id_ref.clone() {
                let row = self.csv_rows.get(&ref_key).ok_or_else(|| {
                    ProfileError::Validation(format!(
                        "parameter '{}' references missing param_id_ref '{ref_key}'",
                        param.id
                    ))
                })?;

                // Verify param_id_dec <-> param_id_wire_hex matches codec id_encoding
                if let Some(id_enc) = &codec.id_encoding {
                    let expected_wire = encode_id(id_enc, row.param_id_dec).map_err(|e| {
                        ProfileError::Validation(format!(
                            "CSV row '{ref_key}': param_id_dec {} incompatible with {id_enc}: {e}",
                            row.param_id_dec
                        ))
                    })?;
                    if expected_wire != row.param_id_wire {
                        return Err(ProfileError::Validation(format!(
                            "CSV row '{ref_key}': param_id_dec {} encodes to {:02X?}, but param_id_wire_hex is {:02X?}",
                            row.param_id_dec, expected_wire, row.param_id_wire
                        )));
                    }
                }

                if let Some(existing_lc) = param.layer_context {
                    if existing_lc != row.layer_context {
                        return Err(ProfileError::Validation(format!(
                            "parameter '{}' layer_context ({existing_lc}) disagrees with CSV row '{ref_key}' ({})",
                            param.id, row.layer_context
                        )));
                    }
                } else {
                    param.layer_context = Some(row.layer_context);
                }

                if let Some(existing_wire) = &param.param_id_wire {
                    if existing_wire != &row.param_id_wire {
                        return Err(ProfileError::Validation(format!(
                            "parameter '{}' param_id_wire disagrees with CSV row '{ref_key}'",
                            param.id
                        )));
                    }
                } else {
                    param.param_id_wire = Some(row.param_id_wire.clone());
                }

                if param.scope.is_none() {
                    param.scope = Some(row.scope);
                }
            }

            // Mandatory layer_context check (-1 or 0..=3)
            let lc = param.layer_context.unwrap_or(-1);
            if !(-1..=3).contains(&lc) {
                return Err(ProfileError::Validation(format!(
                    "parameter '{}' has invalid layer_context {lc} (must be -1 or 0..3)",
                    param.id
                )));
            }
            param.layer_context = Some(lc);

            // Validate range & default
            if param.range[0] > param.range[1] {
                return Err(ProfileError::Validation(format!(
                    "parameter '{}' has inverted range {:?}",
                    param.id, param.range
                )));
            }
            if let Some(d) = param.default.as_i32()
                && (d < param.range[0] || d > param.range[1])
            {
                return Err(ProfileError::Validation(format!(
                    "parameter '{}' default {d} outside range {:?}",
                    param.id, param.range
                )));
            }
            if param.automatable_priority > 3 {
                return Err(ProfileError::Validation(format!(
                    "parameter '{}' automatable_priority {} must be 0..3",
                    param.id, param.automatable_priority
                )));
            }
        }

        if let Some(storage) = &self.storage {
            storage
                .validate(&seen_ids)
                .map_err(|e| ProfileError::Validation(e.to_string()))?;
        }

        // Compute deterministic schema_hash from compiled schema (excluding hash itself)
        self.schema_hash = String::new();
        let compiled_without_hash = self.to_compiled_schema();
        let canonical = serde_json::to_vec(&compiled_without_hash)
            .map_err(|e| ProfileError::Validation(e.to_string()))?;
        let digest = Sha256::digest(&canonical);
        self.schema_hash = format!("sha256:{}", hex_lower(&digest));
        Ok(())
    }

    /// Returns the safe JSON `/v1/instruments/{inst_id}/schema` projection with all
    /// raw SysEx codec internals stripped.
    pub fn to_compiled_schema(&self) -> CompiledSchema {
        let parameters = self
            .parameters
            .iter()
            .map(|p| CompiledParameter {
                id: p.id.clone(),
                index: p.index,
                block: p.block.clone(),
                role: p.role.clone(),
                label: p.label.clone(),
                short_label: p.short_label.clone(),
                value_type: p.value_type,
                range: p.range,
                default: p.default.clone(),
                unit: p.unit.clone(),
                enum_values: p.enum_values.clone(),
                display_map: p.display_map.clone(),
                layer_context: p.layer_context.unwrap_or(-1),
                binary_encoding: p.binary_encoding(),
                automatable_priority: p.automatable_priority,
            })
            .collect();

        CompiledSchema {
            meta: self.meta.clone(),
            schema_hash: self.schema_hash.clone(),
            capabilities: CompiledCapabilities {
                two_way: self.capabilities.two_way,
                multitimbral_parts: self.capabilities.multitimbral_parts,
                midi_inputs: self.capabilities.midi_inputs,
                midi_outputs: self.capabilities.midi_outputs,
                edit_buffer_mode: self.capabilities.edit_buffer_mode.clone(),
                edit_buffer_scope: self.capabilities.edit_buffer_scope.clone(),
                user_storage_type: self.capabilities.user_storage_type.clone(),
                has_scratch_user_slots: self.capabilities.scratch_user_slots.is_some(),
            },
            setup_checklist: self.setup_checklist.clone(),
            semantic_blocks: self.semantic_blocks.clone(),
            parameters,
            storage: self.storage.as_ref().map(StorageSpec::to_compiled_summary),
        }
    }

    /// Returns the explicit `meta.readiness` override, or derives readiness from parameter count
    /// and declared storage tier/verification:
    /// - `Full`: `>= 25` parameters AND `storage` with `tier != None` and `verification != Draft`
    /// - `StorageStub`: `storage` with `tier != None`, OR `>= 25` parameters without verified storage
    /// - `Draft`: `< 25` parameters and no non-`None` storage tier
    pub fn readiness(&self) -> ProfileReadiness {
        if let Some(explicit) = self.meta.readiness {
            return explicit;
        }
        let has_storage = self
            .storage
            .as_ref()
            .is_some_and(|s| s.tier != StorageTier::None);
        let has_verified_storage = self.storage.as_ref().is_some_and(|s| {
            s.tier != StorageTier::None && s.verification != VerificationTier::Draft
        });
        if self.parameters.len() >= 25 && has_verified_storage {
            ProfileReadiness::Full
        } else if has_storage || self.parameters.len() >= 25 {
            ProfileReadiness::StorageStub
        } else {
            ProfileReadiness::Draft
        }
    }

    /// Finds a parameter definition by canonical string `id`.
    pub fn param_by_id(&self, id: &str) -> Option<&ParameterDef> {
        self.parameters.iter().find(|p| p.id == id)
    }

    /// Finds a parameter definition by compact wire `index`.
    pub fn param_by_index(&self, index: u16) -> Option<&ParameterDef> {
        self.parameters.iter().find(|p| p.index == index)
    }

    fn check_unicast_device_id(&self, device_id: u8) -> Result<(), ProfileError> {
        if device_id == 0x7F
            || self.capabilities.sysex_device_id.broadcast == Some(device_id)
        {
            return Err(ProfileError::BroadcastIdRefused);
        }
        Ok(())
    }

    /// Encodes a `param_edit` SysEx frame (`K` pairs of `(param_id_wire, value)`),
    /// or a single-parameter SysEx frame (`$param_id`/`$param_num` + `$value`/`$val_7bit`,
    /// e.g. Oberheim Matrix-1000 `F0 10 06 06 <p> <v> F7` and Yamaha TX81Z `F0 43 1n 12 <p> <v> F7`).
    pub fn encode_param_edit(
        &self,
        codec_name: &str,
        device_id: u8,
        pairs: &[(Vec<u8>, i32)],
    ) -> Result<Vec<u8>, ProfileError> {
        self.check_unicast_device_id(device_id)?;
        let codec = self
            .codecs
            .get(codec_name)
            .ok_or_else(|| ProfileError::UnknownCodec(codec_name.to_string()))?;
        let is_single_param = codec.frame.iter().any(|t| {
            matches!(
                t,
                FrameToken::Var(v)
                    if matches!(v.as_str(), "$param_id" | "$param_num" | "$value" | "$val_7bit")
            )
        });
        let val_enc = codec
            .val_encoding
            .as_deref()
            .unwrap_or(if is_single_param {
                "u7"
            } else {
                "i14_twos_comp_le"
            });

        let mut out = Vec::with_capacity(8 + pairs.len() * 4);
        for tok in &codec.frame {
            match tok {
                FrameToken::Byte(b) => out.push(*b),
                FrameToken::Var(name) => match name.as_str() {
                    "$device_id" => out.push(device_id & 0x7F),
                    "$yamaha_dev" => out.push(0x10 | (device_id & 0x0F)),
                    "$pair_count_2xK" => {
                        let count = pairs.len() * 2;
                        if count > 0x7F {
                            return Err(ProfileError::InvalidFrame(format!(
                                "too many pairs ({}) for 7-bit word-pair count",
                                pairs.len()
                            )));
                        }
                        out.push(count as u8);
                    }
                    "$pairs" => {
                        for (id_wire, val) in pairs {
                            out.extend_from_slice(id_wire);
                            out.extend_from_slice(&encode_value(val_enc, *val)?);
                        }
                    }
                    "$param_id" | "$param_num" => {
                        if pairs.len() != 1 {
                            return Err(ProfileError::InvalidFrame(format!(
                                "single-param SysEx codec '{codec_name}' requires 1 pair, got {}",
                                pairs.len()
                            )));
                        }
                        out.extend_from_slice(&pairs[0].0);
                    }
                    "$value" | "$val_7bit" => {
                        if pairs.len() != 1 {
                            return Err(ProfileError::InvalidFrame(format!(
                                "single-param SysEx codec '{codec_name}' requires 1 pair, got {}",
                                pairs.len()
                            )));
                        }
                        if name == "$val_7bit" && codec.val_encoding.is_none() {
                            out.push((pairs[0].1 & 0x7F) as u8);
                        } else {
                            out.extend_from_slice(&encode_value(val_enc, pairs[0].1)?);
                        }
                    }
                    other => {
                        return Err(ProfileError::InvalidFrame(format!(
                            "unexpected frame template var '{other}' in encode_param_edit"
                        )));
                    }
                },
            }
        }
        Ok(out)
    }

    /// Convenience helper encoding a single `(param_id_wire, value)` SysEx edit frame.
    pub fn encode_single_param_sysex(
        &self,
        codec_name: &str,
        device_id: u8,
        param_id_wire: &[u8],
        value: i32,
    ) -> Result<Vec<u8>, ProfileError> {
        self.encode_param_edit(codec_name, device_id, &[(param_id_wire.to_vec(), value)])
    }

    /// Encodes a `param_request` SysEx frame (`K` parameter wire IDs).
    pub fn encode_param_request(
        &self,
        codec_name: &str,
        device_id: u8,
        ids: &[Vec<u8>],
    ) -> Result<Vec<u8>, ProfileError> {
        self.check_unicast_device_id(device_id)?;
        let codec = self
            .codecs
            .get(codec_name)
            .ok_or_else(|| ProfileError::UnknownCodec(codec_name.to_string()))?;

        let mut out = Vec::with_capacity(8 + ids.len() * 2);
        for tok in &codec.frame {
            match tok {
                FrameToken::Byte(b) => out.push(*b),
                FrameToken::Var(name) => match name.as_str() {
                    "$device_id" => out.push(device_id & 0x7F),
                    "$id_count" => out.push((ids.len() & 0x7F) as u8),
                    "$ids" => {
                        for id_wire in ids {
                            out.extend_from_slice(id_wire);
                        }
                    }
                    other => {
                        return Err(ProfileError::InvalidFrame(format!(
                            "unexpected frame template var '{other}' in encode_param_request"
                        )));
                    }
                },
            }
        }
        Ok(out)
    }

    /// Encodes a generic addressed SysEx frame (e.g. Roland `dt1_write`).
    pub fn encode_addressed_sysex(
        &self,
        codec_name: &str,
        device_id: u8,
        addr_4b: &[u8],
        data: &[u8],
    ) -> Result<Vec<u8>, ProfileError> {
        self.check_unicast_device_id(device_id)?;
        let codec = self
            .codecs
            .get(codec_name)
            .ok_or_else(|| ProfileError::UnknownCodec(codec_name.to_string()))?;

        let mut cksum_payload = Vec::new();
        if let Some(ChecksumSpec::Config { range, .. }) = &codec.checksum {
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

        let mut out = Vec::new();
        for tok in &codec.frame {
            match tok {
                FrameToken::Byte(b) => out.push(*b),
                FrameToken::Var(name) => match name.as_str() {
                    "$device_id" => out.push(device_id & 0x7F),
                    "$addr_4b" => out.extend_from_slice(addr_4b),
                    "$data" => out.extend_from_slice(data),
                    "$checksum" => {
                        let hook = codec
                            .checksum
                            .as_ref()
                            .ok_or_else(|| {
                                ProfileError::InvalidFrame(
                                    "$checksum token used without codec.checksum".into(),
                                )
                            })?
                            .hook_name();
                        out.push(compute_checksum(hook, &cksum_payload)?);
                    }
                    other => {
                        return Err(ProfileError::InvalidFrame(format!(
                            "unexpected frame template var '{other}' in encode_addressed_sysex"
                        )));
                    }
                },
            }
        }
        Ok(out)
    }

    /// Stateful left-to-right SysEx `param_edit` decoder for `stateful_context_select` profiles.
    ///
    /// - Updates `ctx` immediately on context-select pairs before decoding subsequent pairs.
    /// - Refuses to guess channel/layer when required context is `None` (logs warning instead).
    /// - Fans out layer-scoped params to layers `0..=3` with `LayerScope::All` when `active_layer == Some(-1)`.
    pub fn decode_sysex_frame(
        &self,
        frame: &[u8],
        ctx: &mut RxContext,
    ) -> Result<DecodeReport, ProfileError> {
        let codec = self
            .codecs
            .get("param_edit")
            .ok_or_else(|| ProfileError::UnknownCodec("param_edit".into()))?;
        if frame.len() < 8 || frame[0] != 0xF0 || *frame.last().unwrap_or(&0) != 0xF7 {
            return Err(ProfileError::InvalidFrame(
                "frame must start with F0, end with F7, and be >= 8 bytes".into(),
            ));
        }
        // Validate fixed prefix bytes up to $device_id and opcode bytes
        let pairs_pos = codec
            .frame
            .iter()
            .position(|t| matches!(t, FrameToken::Var(v) if v == "$pairs"))
            .ok_or_else(|| ProfileError::InvalidFrame("param_edit codec missing $pairs".into()))?;
        if frame.len() < pairs_pos + 1 {
            return Err(ProfileError::InvalidFrame("frame truncated before pairs".into()));
        }
        for (i, tok) in codec.frame[..pairs_pos].iter().enumerate() {
            match tok {
                FrameToken::Byte(expected) => {
                    if frame[i] != *expected {
                        return Err(ProfileError::InvalidFrame(format!(
                            "header mismatch at byte {i}: expected 0x{expected:02X}, got 0x{:02X}",
                            frame[i]
                        )));
                    }
                }
                FrameToken::Var(v) if v == "$pair_count_2xK" => {
                    let word_pairs = frame[i] as usize;
                    let expected_len = pairs_pos + word_pairs * 2 + 1;
                    if !word_pairs.is_multiple_of(2) || frame.len() != expected_len {
                        return Err(ProfileError::InvalidFrame(format!(
                            "pair_count {word_pairs} disagrees with frame length {} (expected {expected_len})",
                            frame.len()
                        )));
                    }
                }
                FrameToken::Var(_) => {}
            }
        }

        let id_enc = codec.id_encoding.as_deref().unwrap_or("u14_le");
        let val_enc = codec.val_encoding.as_deref().unwrap_or("i14_twos_comp_le");
        let body = &frame[pairs_pos..frame.len() - 1];
        if !body.len().is_multiple_of(4) {
            return Err(ProfileError::InvalidFrame(format!(
                "param_edit body length {} is not a multiple of 4",
                body.len()
            )));
        }

        let mut report = DecodeReport::default();
        let ch_sel_wire = self.addressing.channel_select_param_id_wire.as_deref();
        let preset_sel_wire = self.addressing.preset_select_param_id_wire.as_deref();
        let layer_sel_wire = self.addressing.layer_select_param_id_wire.as_deref();

        for chunk in body.as_chunks::<4>().0 {
            let id_bytes = &chunk[0..2];
            let val_bytes = &chunk[2..4];
            let _id_dec = decode_id(id_enc, id_bytes)?;
            let value = decode_value(val_enc, val_bytes)?;

            // Context selectors update rx_context immediately (left-to-right).
            if ch_sel_wire == Some(id_bytes) {
                ctx.active_channel = Some(value);
                if let Some(p) = self.find_param_by_wire_and_layer(id_bytes, -1) {
                    report.values.push(DecodedParamValue {
                        param_id: p.id.clone(),
                        param_index: p.index,
                        part: 0,
                        layer_scope: LayerScope::None,
                        value,
                    });
                }
                continue;
            }
            if preset_sel_wire == Some(id_bytes) {
                ctx.active_preset = Some(value);
                if let Some(p) = self.find_param_by_wire_and_layer(id_bytes, -1) {
                    report.values.push(DecodedParamValue {
                        param_id: p.id.clone(),
                        param_index: p.index,
                        part: 0,
                        layer_scope: LayerScope::None,
                        value,
                    });
                }
                continue;
            }
            if layer_sel_wire == Some(id_bytes) {
                ctx.active_layer = Some(value);
                if let Some(p) = self.find_param_by_wire_and_layer(id_bytes, -1) {
                    report.values.push(DecodedParamValue {
                        param_id: p.id.clone(),
                        param_index: p.index,
                        part: 0,
                        layer_scope: LayerScope::None,
                        value,
                    });
                }
                continue;
            }

            // Look up non-context parameter matching this wire ID.
            let matching: Vec<&ParameterDef> = self
                .parameters
                .iter()
                .filter(|p| p.param_id_wire.as_deref() == Some(id_bytes))
                .collect();
            if matching.is_empty() {
                report.warnings.push(format!(
                    "unknown wire param id {:02X} {:02X} (value {value})",
                    id_bytes[0], id_bytes[1]
                ));
                continue;
            }

            // Check if this wire ID expands across layers (layer_context 0..=3).
            let is_layer_param = matching
                .iter()
                .any(|p| p.layer_context.unwrap_or(-1) >= 0);

            if is_layer_param {
                let Some(active_layer) = ctx.active_layer else {
                    report.warnings.push(format!(
                        "layer-scoped param {:02X} {:02X} arrived with active_layer=null; skipping",
                        id_bytes[0], id_bytes[1]
                    ));
                    continue;
                };
                if ctx.active_preset.is_none() {
                    report.warnings.push(format!(
                        "layer-scoped param {:02X} {:02X} arrived with active_preset=null; skipping",
                        id_bytes[0], id_bytes[1]
                    ));
                    continue;
                }
                let part = match ctx.active_channel {
                    Some(ch) => (ch + self.addressing.part_base_offset as i32).max(0) as u8,
                    None => 0,
                };
                if active_layer == self.addressing.all_layers_value.unwrap_or(-1) {
                    for p in &matching {
                        let lc = p.layer_context.unwrap_or(-1);
                        if (0..=3).contains(&lc) {
                            report.values.push(DecodedParamValue {
                                param_id: p.id.clone(),
                                param_index: p.index,
                                part,
                                layer_scope: LayerScope::All,
                                value,
                            });
                        }
                    }
                } else if let Some(p) = matching
                    .iter()
                    .find(|p| p.layer_context == Some(active_layer as i8))
                {
                    report.values.push(DecodedParamValue {
                        param_id: p.id.clone(),
                        param_index: p.index,
                        part,
                        layer_scope: LayerScope::Single(active_layer as u8),
                        value,
                    });
                } else {
                    report.warnings.push(format!(
                        "no layer {active_layer} expansion for wire id {:02X} {:02X}",
                        id_bytes[0], id_bytes[1]
                    ));
                }
            } else {
                let p = matching[0];
                // Determine scope (explicit or inferred from block role for multimode params).
                let is_multi = p.scope == Some(ParamScope::Multi)
                    || (p.scope.is_none() && p.block == "tracks" && p.role.as_deref() != Some("preset_context"));
                if is_multi {
                    let Some(ch) = ctx.active_channel else {
                        report.warnings.push(format!(
                            "channel-scoped param '{}' arrived with active_channel=null; skipping",
                            p.id
                        ));
                        continue;
                    };
                    let part = (ch + self.addressing.part_base_offset as i32).max(0) as u8;
                    report.values.push(DecodedParamValue {
                        param_id: p.id.clone(),
                        param_index: p.index,
                        part,
                        layer_scope: LayerScope::None,
                        value,
                    });
                } else {
                    report.values.push(DecodedParamValue {
                        param_id: p.id.clone(),
                        param_index: p.index,
                        part: 0,
                        layer_scope: LayerScope::None,
                        value,
                    });
                }
            }
        }

        report.context = ctx.clone();
        Ok(report)
    }

    fn find_param_by_wire_and_layer(&self, wire: &[u8], lc: i8) -> Option<&ParameterDef> {
        self.parameters
            .iter()
            .find(|p| p.param_id_wire.as_deref() == Some(wire) && p.layer_context == Some(lc))
            .or_else(|| {
                self.parameters
                    .iter()
                    .find(|p| p.param_id_wire.as_deref() == Some(wire))
            })
    }
}

fn hex_lower(bytes: &[u8]) -> String {
    let mut s = String::with_capacity(bytes.len() * 2);
    for b in bytes {
        s.push_str(&format!("{b:02x}"));
    }
    s
}

#[cfg(test)]
mod tests {
    use super::*;

    fn stub_profile(
        param_count: usize,
        storage_cfg: Option<(StorageTier, VerificationTier)>,
        override_r: Option<ProfileReadiness>,
    ) -> Profile {
        let mut params = Vec::new();
        for i in 0..param_count {
            params.push(ParameterDef {
                id: format!("p.{i}"),
                index: i as u16,
                block: "main".into(),
                role: None,
                label: format!("P{i}"),
                short_label: None,
                value_type: ValueType::Int,
                range: [0, 127],
                default: ParamDefault::Int(0),
                unit: None,
                enum_values: Vec::new(),
                display_map: None,
                codec_ref: "cc".into(),
                layer_context: Some(-1),
                param_id_ref: None,
                param_id_wire: None,
                addr_4b: None,
                fast_path_cc: Some((i % 120) as u8),
                fast_path_nrpn: None,
                scope: None,
                automatable_priority: 1,
            });
        }
        let storage = storage_cfg.map(|(tier, verification)| StorageSpec {
            tier,
            verification,
            preserve_unknown_bytes: true,
            edit_buffer: None,
            banks: Vec::new(),
            discovery: None,
            transfer: crate::storage::StorageTransfer::default(),
            packing: crate::storage::StoragePacking {
                codec: crate::storage::PackingCodec::NibblizeLe,
                payload_offset: 0,
                unpacked_len: 0,
            },
            checksum: crate::storage::StorageChecksum {
                hook: "sum_mod128".into(),
                accept_7f_wildcard: false,
                over: crate::storage::ChecksumOver::Wire,
                start_offset: 0,
                end_offset_from_end: 0,
            },
            name_query: None,
            name_format: crate::storage::NameFormatSpec::default(),
            field_map: Vec::new(),
            quirks: crate::storage::StorageQuirks::default(),
        });
        Profile {
            schema: PROFILE_SCHEMA.into(),
            meta: ProfileMeta {
                id: "test.readiness".into(),
                manufacturer: "Test".into(),
                model: "R".into(),
                family: "test".into(),
                profile_version: "0.1.0".into(),
                license: "MIT".into(),
                rom_disclaimer: String::new(),
                readiness: override_r,
            },
            param_table_csv: None,
            capabilities: Capabilities {
                two_way: false,
                multitimbral_parts: 1,
                midi_inputs: 1,
                midi_outputs: 1,
                edit_buffer_mode: "live_ram".into(),
                edit_buffer_scope: "single_shared".into(),
                user_storage_type: "ram".into(),
                scratch_user_slots: None,
                sysex_device_id: SysexDeviceId {
                    min: 0,
                    max: 126,
                    default: 0,
                    broadcast: None,
                    allow_broadcast_writes: false,
                    allow_broadcast_dump_requests: false,
                    identity_inquiry_only: true,
                },
                batch_edit: BatchEdit {
                    enabled: false,
                    max_pairs_playing: 1,
                    max_pairs_idle: 1,
                    spec_hard_max_pairs: 1,
                },
                packet_delay_ms: PacketDelayMs {
                    min: 0,
                    max: 500,
                    default: 0,
                    safe_fallback: 20,
                    dump_upload_min_ms: None,
                },
                max_sysex_bps_playing: 625,
                max_sysex_bps_idle: 1250,
                supports_running_status: false,
            },
            setup_checklist: Vec::new(),
            addressing: Addressing {
                strategy: AddressingStrategy::SinglePart,
                part_base_offset: 1,
                channel_select_param_id_wire: None,
                preset_select_param_id_wire: None,
                layer_select_param_id_wire: None,
                edit_buffer_preset_value: None,
                all_layers_value: None,
            },
            codecs: BTreeMap::new(),
            dumps: BTreeMap::new(),
            semantic_blocks: Vec::new(),
            parameters: params,
            golden_tests: Vec::new(),
            storage,
            storage_golden_tests: Vec::new(),
            schema_hash: String::new(),
            csv_rows: BTreeMap::new(),
        }
    }

    #[test]
    fn readiness_derivation_and_override() {
        // >= 25 params + verified non-None storage -> Full
        assert_eq!(
            stub_profile(
                25,
                Some((StorageTier::SlotReadWrite, VerificationTier::OfficialBeta)),
                None
            )
            .readiness(),
            ProfileReadiness::Full
        );
        assert_eq!(
            stub_profile(
                25,
                Some((StorageTier::BankContainer, VerificationTier::CommunityBeta)),
                None
            )
            .readiness(),
            ProfileReadiness::Full
        );
        assert_eq!(
            stub_profile(
                25,
                Some((
                    StorageTier::SlotReadWriteWithNames,
                    VerificationTier::HardwareVerified
                )),
                None
            )
            .readiness(),
            ProfileReadiness::Full
        );

        // >= 25 params WITHOUT verified storage -> StorageStub (never false Full!)
        assert_eq!(
            stub_profile(25, None, None).readiness(),
            ProfileReadiness::StorageStub
        );
        assert_eq!(
            stub_profile(
                81,
                Some((StorageTier::None, VerificationTier::Draft)),
                None
            )
            .readiness(),
            ProfileReadiness::StorageStub
        );
        assert_eq!(
            stub_profile(
                81,
                Some((StorageTier::None, VerificationTier::OfficialBeta)),
                None
            )
            .readiness(),
            ProfileReadiness::StorageStub
        );
        assert_eq!(
            stub_profile(
                40,
                Some((StorageTier::SlotReadWrite, VerificationTier::Draft)),
                None
            )
            .readiness(),
            ProfileReadiness::StorageStub
        );

        // < 25 params + non-None storage -> StorageStub
        assert_eq!(
            stub_profile(
                10,
                Some((StorageTier::SlotReadWrite, VerificationTier::OfficialBeta)),
                None
            )
            .readiness(),
            ProfileReadiness::StorageStub
        );
        assert_eq!(
            stub_profile(
                10,
                Some((StorageTier::SlotReadWrite, VerificationTier::Draft)),
                None
            )
            .readiness(),
            ProfileReadiness::StorageStub
        );

        // < 25 params + None storage -> Draft
        assert_eq!(
            stub_profile(
                10,
                Some((StorageTier::None, VerificationTier::OfficialBeta)),
                None
            )
            .readiness(),
            ProfileReadiness::Draft
        );
        assert_eq!(
            stub_profile(10, None, None).readiness(),
            ProfileReadiness::Draft
        );

        // Explicit meta.readiness override always takes precedence
        assert_eq!(
            stub_profile(2, None, Some(ProfileReadiness::Full)).readiness(),
            ProfileReadiness::Full
        );
        assert_eq!(
            stub_profile(
                100,
                Some((StorageTier::SlotReadWrite, VerificationTier::OfficialBeta)),
                Some(ProfileReadiness::Draft)
            )
            .readiness(),
            ProfileReadiness::Draft
        );
    }

    #[test]
    fn real_profiles_readiness_honesty() {
        let profiles_dir = std::path::PathBuf::from(env!("CARGO_MANIFEST_DIR")).join("../../profiles");

        let xl7 = Profile::load_from_path(&profiles_dir.join("emu_xl7.synth.yaml"))
            .expect("emu_xl7.synth.yaml must load");
        assert_eq!(xl7.readiness(), ProfileReadiness::Full);

        let p2k = Profile::load_from_path(&profiles_dir.join("emu_proteus2000.synth.yaml"))
            .expect("emu_proteus2000.synth.yaml must load");
        assert_eq!(p2k.readiness(), ProfileReadiness::Full);

        let ms2000 = Profile::load_from_path(&profiles_dir.join("korg_ms2000.synth.yaml"))
            .expect("korg_ms2000.synth.yaml must load");
        assert!(ms2000.parameters.len() >= 25);
        assert_eq!(ms2000.readiness(), ProfileReadiness::StorageStub);

        let generic = Profile::load_from_path(&profiles_dir.join("generic_cc_synth.synth.yaml"))
            .expect("generic_cc_synth.synth.yaml must load");
        assert_eq!(generic.readiness(), ProfileReadiness::Draft);
    }
}
