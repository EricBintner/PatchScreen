//! `patchscreen.overlay/v1` declarative hardware expansion & firmware overlay loader,
//! validator, and atomic `Profile::apply_overlay` merger (`Q3`).
//!
//! Models runtime/user-selectable hardware add-ons cleanly without hardcoding vendor
//! special cases:
//! - ROM / Waveform expansion boards (`emu_rom_composer`, `roland_sr_jv80_vintage`)
//! - Synthesis plug-in boards & firmware upgrades (`oberheim_matrix1000_v120`)

use std::collections::{BTreeMap, BTreeSet};
use std::path::Path;

use serde::{Deserialize, Serialize};
use thiserror::Error;

use crate::hygiene::{
    MAX_OVERLAY_BYTES, check_hygiene_str, read_to_string_bounded, scan_json_hygiene,
};
use crate::profile::{
    CodecDef, ParameterDef, Profile, ProfileError, SemanticBlock, ValueType,
};
use crate::storage::StorageBank;

pub const OVERLAY_SCHEMA: &str = "patchscreen.overlay/v1";

const ALLOWED_OVERLAY_LICENSES: &[&str] = &[
    "MIT",
    "Apache-2.0",
    "MIT OR Apache-2.0",
    "Apache-2.0 OR MIT",
    "CC0-1.0",
    "Unlicense",
];

/// Errors produced when loading, validating, or applying a `HardwareOverlay`.
#[derive(Debug, Error)]
pub enum OverlayError {
    #[error("I/O error reading overlay {path}: {source}")]
    Io {
        path: String,
        #[source]
        source: std::io::Error,
    },
    #[error("YAML parse error in overlay {path}: {message}")]
    Yaml { path: String, message: String },
    #[error("overlay validation error: {0}")]
    Validation(String),
    #[error(
        "overlay '{overlay_id}' does not target profile '{profile_id}' (family '{family}')"
    )]
    TargetMismatch {
        overlay_id: String,
        profile_id: String,
        family: String,
    },
    #[error("overlay '{overlay_id}' enum_extensions references unknown parameter '{param_id}'")]
    UnknownParam {
        overlay_id: String,
        param_id: String,
    },
    #[error("overlay '{overlay_id}' conflicts with existing parameter: {detail}")]
    DuplicateParam { overlay_id: String, detail: String },
    #[error("overlay hygiene violation at {path}: {reason}")]
    HygieneViolation { path: String, reason: String },
    #[error("profile validation failed after applying overlay '{overlay_id}': {source}")]
    Profile {
        overlay_id: String,
        #[source]
        source: ProfileError,
    },
}

/// High-level classification of a hardware or firmware overlay.
#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "snake_case")]
pub enum OverlayKind {
    RomExpansion,
    SynthBoard,
    FirmwareUpgrade,
}

impl OverlayKind {
    pub fn as_str(&self) -> &'static str {
        match self {
            OverlayKind::RomExpansion => "rom_expansion",
            OverlayKind::SynthBoard => "synth_board",
            OverlayKind::FirmwareUpgrade => "firmware_upgrade",
        }
    }
}

/// Optional auto-discovery matcher linking live SysEx inquiry responses to an overlay.
#[derive(Debug, Clone, Default, PartialEq, Eq, Serialize, Deserialize)]
pub struct OverlayDiscoveryMatch {
    /// E-MU Proteus 2000 `0x0A -> 0x09` SIMM ROM ID (`1..=127`).
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub emu_rom_id: Option<u16>,
    /// Universal Device Identity (`F0 7E <dev> 06 02 ...`) ASCII/version substring or prefix.
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub identity_version_prefix: Option<String>,
    /// Arbitrary manufacturer SysEx response prefix bytes (`0x00..=0x7F` / `0xF0`).
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub sysex_prefix: Option<Vec<u8>>,
}

/// Optional `packet_delay_ms` capability overrides (e.g. faster firmware UART pacing).
#[derive(Debug, Clone, Default, PartialEq, Eq, Serialize, Deserialize)]
pub struct PacketDelayOverride {
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub min: Option<u32>,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub max: Option<u32>,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub default: Option<u32>,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub safe_fallback: Option<u32>,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub dump_upload_min_ms: Option<u32>,
}

/// Declarative `patchscreen.overlay/v1` specification.
#[derive(Debug, Clone, PartialEq, Serialize, Deserialize)]
pub struct HardwareOverlay {
    pub schema: String,
    pub id: String,
    pub name: String,
    pub kind: OverlayKind,
    #[serde(default)]
    pub target_profiles: Vec<String>,
    #[serde(default, skip_serializing_if = "Vec::is_empty")]
    pub target_families: Vec<String>,
    #[serde(default, skip_serializing_if = "String::is_empty")]
    pub description: String,
    pub license: String,
    #[serde(default, skip_serializing_if = "String::is_empty")]
    pub rom_disclaimer: String,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub discovery_match: Option<OverlayDiscoveryMatch>,
    #[serde(default, skip_serializing_if = "Vec::is_empty")]
    pub banks: Vec<StorageBank>,
    #[serde(default, skip_serializing_if = "BTreeMap::is_empty")]
    pub enum_extensions: BTreeMap<String, Vec<String>>,
    #[serde(default, skip_serializing_if = "Vec::is_empty")]
    pub semantic_blocks: Vec<SemanticBlock>,
    #[serde(default, skip_serializing_if = "BTreeMap::is_empty")]
    pub codecs: BTreeMap<String, CodecDef>,
    #[serde(default, skip_serializing_if = "Vec::is_empty")]
    pub parameters: Vec<ParameterDef>,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub packet_delay_ms: Option<PacketDelayOverride>,
}

fn is_valid_id(id: &str) -> bool {
    !id.is_empty()
        && id
            .bytes()
            .all(|b| b.is_ascii_lowercase() || b.is_ascii_digit() || matches!(b, b'.' | b'_' | b'-'))
}

fn check_hygiene(path: &str, text: &str) -> Result<(), OverlayError> {
    if let Some(reason) = check_hygiene_str(text) {
        return Err(OverlayError::HygieneViolation {
            path: path.to_string(),
            reason,
        });
    }
    Ok(())
}

fn scan_overlay_json_hygiene(val: &serde_json::Value) -> Result<(), OverlayError> {
    let mut violations = Vec::new();
    scan_json_hygiene(val, "", &mut violations);
    if let Some(first) = violations.into_iter().next() {
        return Err(OverlayError::HygieneViolation {
            path: first.path,
            reason: first.reason,
        });
    }
    Ok(())
}

impl HardwareOverlay {
    /// Loads and validates a `.overlay.yaml` file from disk.
    pub fn load_from_path(path: &Path) -> Result<Self, OverlayError> {
        let text = read_to_string_bounded(path, MAX_OVERLAY_BYTES).map_err(|e| OverlayError::Io {
            path: path.display().to_string(),
            source: e,
        })?;
        Self::load_from_str_with_label(&text, &path.display().to_string())
    }

    /// Parses and validates a `patchscreen.overlay/v1` YAML string.
    pub fn load_from_str(yaml_text: &str) -> Result<Self, OverlayError> {
        Self::load_from_str_with_label(yaml_text, "<memory>")
    }

    fn load_from_str_with_label(yaml_text: &str, source_label: &str) -> Result<Self, OverlayError> {
        if yaml_text.len() > MAX_OVERLAY_BYTES {
            return Err(OverlayError::Yaml {
                path: source_label.to_string(),
                message: format!(
                    "overlay exceeds maximum allowed size of {MAX_OVERLAY_BYTES} bytes ({} bytes)",
                    yaml_text.len()
                ),
            });
        }
        let overlay: HardwareOverlay =
            yaml_serde::from_str(yaml_text).map_err(|e| OverlayError::Yaml {
                path: source_label.to_string(),
                message: e.to_string(),
            })?;
        overlay.validate()?;
        Ok(overlay)
    }

    /// Loads all `*.overlay.yaml` files inside `dir` in deterministic filename order.
    pub fn load_dir(dir: &Path) -> Result<Vec<Self>, OverlayError> {
        if !dir.exists() {
            return Ok(Vec::new());
        }
        let mut paths = Vec::new();
        let rd = std::fs::read_dir(dir).map_err(|e| OverlayError::Io {
            path: dir.display().to_string(),
            source: e,
        })?;
        for entry in rd {
            let entry = entry.map_err(|e| OverlayError::Io {
                path: dir.display().to_string(),
                source: e,
            })?;
            let path = entry.path();
            if path
                .file_name()
                .and_then(|n| n.to_str())
                .is_some_and(|n| n.ends_with(".overlay.yaml"))
            {
                paths.push(path);
            }
        }
        paths.sort();
        let mut out = Vec::with_capacity(paths.len());
        for p in paths {
            out.push(Self::load_from_path(&p)?);
        }
        Ok(out)
    }

    /// Returns `true` if this overlay targets `profile` by explicit `meta.id` or `meta.family`.
    pub fn targets_profile(&self, profile: &Profile) -> bool {
        self.target_profiles.iter().any(|id| id == &profile.meta.id)
            || self
                .target_families
                .iter()
                .any(|fam| fam == &profile.meta.family)
    }

    /// Validates schema, clean-room licensing, ID syntax, and XSS/URL hygiene.
    pub fn validate(&self) -> Result<(), OverlayError> {
        if self.schema != OVERLAY_SCHEMA {
            return Err(OverlayError::Validation(format!(
                "unsupported schema '{}', expected '{OVERLAY_SCHEMA}'",
                self.schema
            )));
        }
        if !is_valid_id(&self.id) {
            return Err(OverlayError::Validation(format!(
                "invalid overlay id '{}'; must match [a-z0-9._-]+",
                self.id
            )));
        }
        if self.name.trim().is_empty() {
            return Err(OverlayError::Validation(
                "overlay name must not be empty".into(),
            ));
        }
        if self.target_profiles.is_empty() && self.target_families.is_empty() {
            return Err(OverlayError::Validation(
                "overlay must declare at least one target_profiles or target_families entry".into(),
            ));
        }
        if !ALLOWED_OVERLAY_LICENSES.contains(&self.license.trim()) {
            return Err(OverlayError::Validation(format!(
                "overlay '{}' license '{}' must be one of: {}",
                self.id,
                self.license,
                ALLOWED_OVERLAY_LICENSES.join(", ")
            )));
        }

        check_hygiene("id", &self.id)?;
        check_hygiene("name", &self.name)?;
        check_hygiene("description", &self.description)?;
        check_hygiene("license", &self.license)?;
        check_hygiene("rom_disclaimer", &self.rom_disclaimer)?;
        for tp in &self.target_profiles {
            check_hygiene("target_profiles", tp)?;
        }
        for tf in &self.target_families {
            check_hygiene("target_families", tf)?;
        }
        for (i, bank) in self.banks.iter().enumerate() {
            if bank.id.trim().is_empty() || bank.label.trim().is_empty() {
                return Err(OverlayError::Validation(format!(
                    "overlay '{}' banks[{i}] must have non-empty id and label",
                    self.id
                )));
            }
            if bank.slot_start > bank.slot_end {
                return Err(OverlayError::Validation(format!(
                    "overlay '{}' bank '{}' has inverted slot range {}..={}",
                    self.id, bank.id, bank.slot_start, bank.slot_end
                )));
            }
            check_hygiene(&format!("banks[{i}].id"), &bank.id)?;
            check_hygiene(&format!("banks[{i}].label"), &bank.label)?;
        }
        for (param_id, vals) in &self.enum_extensions {
            if param_id.trim().is_empty() || vals.is_empty() {
                return Err(OverlayError::Validation(format!(
                    "overlay '{}' enum_extensions for '{param_id}' must be non-empty",
                    self.id
                )));
            }
            check_hygiene("enum_extensions.key", param_id)?;
            for v in vals {
                check_hygiene(&format!("enum_extensions.{param_id}"), v)?;
            }
        }
        for (i, blk) in self.semantic_blocks.iter().enumerate() {
            check_hygiene(&format!("semantic_blocks[{i}].id"), &blk.id)?;
            check_hygiene(&format!("semantic_blocks[{i}].label"), &blk.label)?;
        }
        let mut seen_param_ids = BTreeSet::new();
        let mut seen_param_indices = BTreeSet::new();
        for (i, p) in self.parameters.iter().enumerate() {
            if !seen_param_ids.insert(p.id.clone()) {
                return Err(OverlayError::Validation(format!(
                    "overlay '{}' contains duplicate parameter id '{}'",
                    self.id, p.id
                )));
            }
            if !seen_param_indices.insert(p.index) {
                return Err(OverlayError::Validation(format!(
                    "overlay '{}' contains duplicate parameter index {}",
                    self.id, p.index
                )));
            }
            check_hygiene(&format!("parameters[{i}].id"), &p.id)?;
            check_hygiene(&format!("parameters[{i}].label"), &p.label)?;
        }
        if let Some(pd) = &self.packet_delay_ms
            && let (Some(min), Some(max)) = (pd.min, pd.max)
            && min > max
        {
            return Err(OverlayError::Validation(format!(
                "overlay '{}' packet_delay_ms min ({min}) > max ({max})",
                self.id
            )));
        }

        // Recursively scan every serialized string key & value (including discovery_match,
        // short_label, unit, enum_values, role, block, codec_ref, default, and modes).
        let json_val = serde_json::to_value(self)
            .map_err(|e| OverlayError::Validation(format!("overlay JSON projection failed: {e}")))?;
        scan_overlay_json_hygiene(&json_val)?;

        Ok(())
    }
}

impl Profile {
    /// Atomically applies a validated `HardwareOverlay` to this profile, merging additive
    /// `banks[]`, `enum_extensions`, `semantic_blocks`, `codecs`, `parameters[]`, and
    /// `packet_delay_ms` overrides, then re-validating and recomputing `schema_hash`.
    pub fn apply_overlay(&mut self, overlay: &HardwareOverlay) -> Result<(), OverlayError> {
        overlay.validate()?;
        if !overlay.targets_profile(self) {
            return Err(OverlayError::TargetMismatch {
                overlay_id: overlay.id.clone(),
                profile_id: self.meta.id.clone(),
                family: self.meta.family.clone(),
            });
        }

        let mut next = self.clone();

        // 1. Packet delay overrides
        if let Some(pd) = &overlay.packet_delay_ms {
            let cap_pd = &mut next.capabilities.packet_delay_ms;
            if let Some(min) = pd.min {
                cap_pd.min = min;
            }
            if let Some(max) = pd.max {
                cap_pd.max = max;
            }
            if let Some(def) = pd.default {
                cap_pd.default = def;
            }
            if let Some(safe) = pd.safe_fallback {
                cap_pd.safe_fallback = safe;
            }
            if let Some(dump_min) = pd.dump_upload_min_ms {
                cap_pd.dump_upload_min_ms = Some(dump_min);
            }
        }

        // 2. Additive semantic blocks (idempotent on block id)
        for blk in &overlay.semantic_blocks {
            if !next.semantic_blocks.iter().any(|b| b.id == blk.id) {
                next.semantic_blocks.push(blk.clone());
            }
        }

        // 3. Additive codecs (idempotent upsert)
        for (name, codec) in &overlay.codecs {
            next.codecs.entry(name.clone()).or_insert_with(|| codec.clone());
        }

        // 4. Additive storage banks (idempotent on bank.id)
        if !overlay.banks.is_empty() {
            let Some(storage) = next.storage.as_mut() else {
                return Err(OverlayError::Validation(format!(
                    "overlay '{}' adds banks[] to profile '{}' which has no storage section",
                    overlay.id, self.meta.id
                )));
            };
            for bank in &overlay.banks {
                if let Some(existing) = storage.banks.iter_mut().find(|b| b.id == bank.id) {
                    *existing = bank.clone();
                } else {
                    storage.banks.push(bank.clone());
                }
            }
        }

        // 5. Enum extensions (append deduplicated options & expand enum max range accordingly)
        for (param_id, extra_vals) in &overlay.enum_extensions {
            let Some(param) = next.parameters.iter_mut().find(|p| &p.id == param_id) else {
                return Err(OverlayError::UnknownParam {
                    overlay_id: overlay.id.clone(),
                    param_id: param_id.clone(),
                });
            };
            for val in extra_vals {
                if !param.enum_values.contains(val) {
                    param.enum_values.push(val.clone());
                }
            }
            if param.value_type == ValueType::Enum && !param.enum_values.is_empty() {
                let extra = i32::try_from(param.enum_values.len() - 1).unwrap_or(i32::MAX);
                let needed_max = param.range[0].saturating_add(extra);
                if needed_max > param.range[1] {
                    param.range[1] = needed_max;
                }
            }
        }

        // 6. Additive parameters (reject duplicate id or index against base profile)
        for add_p in &overlay.parameters {
            if next.parameters.iter().any(|p| p.id == add_p.id) {
                return Err(OverlayError::DuplicateParam {
                    overlay_id: overlay.id.clone(),
                    detail: format!("parameter id '{}' already exists", add_p.id),
                });
            }
            if next.parameters.iter().any(|p| p.index == add_p.index) {
                return Err(OverlayError::DuplicateParam {
                    overlay_id: overlay.id.clone(),
                    detail: format!(
                        "parameter index {} (on '{}') already exists",
                        add_p.index, add_p.id
                    ),
                });
            }
            next.parameters.push(add_p.clone());
        }

        // 7. Re-validate all invariants and recompute schema_hash
        next.validate_and_finalize()
            .map_err(|e| OverlayError::Profile {
                overlay_id: overlay.id.clone(),
                source: e,
            })?;

        *self = next;
        Ok(())
    }

    /// Applies multiple overlays sequentially in slice order (atomic across the batch).
    pub fn apply_overlays(&mut self, overlays: &[HardwareOverlay]) -> Result<(), OverlayError> {
        let mut next = self.clone();
        for ov in overlays {
            next.apply_overlay(ov)?;
        }
        *self = next;
        Ok(())
    }
}

#[cfg(test)]
mod tests {
    use super::*;
    use std::path::PathBuf;

    fn repo_profiles_dir() -> PathBuf {
        PathBuf::from(env!("CARGO_MANIFEST_DIR")).join("../../profiles")
    }

    #[test]
    fn loads_and_applies_all_three_starter_overlays_atomically() {
        let profiles_dir = repo_profiles_dir();
        let overlays_dir = profiles_dir.join("overlays");
        let overlays = HardwareOverlay::load_dir(&overlays_dir).expect("overlays dir must load");
        assert!(overlays.len() >= 3);

        // 1. E-MU Composer ROM overlay on XL-7 (adds rom_composer bank & changes schema_hash)
        let mut xl7 = Profile::load_from_path(&profiles_dir.join("emu_xl7.synth.yaml")).unwrap();
        let base_hash = xl7.schema_hash.clone();
        let base_banks = xl7.storage.as_ref().unwrap().banks.len();
        let emu_ov = overlays
            .iter()
            .find(|o| o.id == "emu.rom.composer")
            .expect("emu.rom.composer overlay");
        xl7.apply_overlay(emu_ov).expect("apply emu_rom_composer to xl7");
        assert_eq!(xl7.storage.as_ref().unwrap().banks.len(), base_banks + 2);
        assert!(
            xl7.storage
                .as_ref()
                .unwrap()
                .banks
                .iter()
                .any(|b| b.id == "rom_composer" && b.rom_id == Some(4))
        );
        assert_ne!(xl7.schema_hash, base_hash);

        // Idempotent upsert on Proteus 2000 (which already declares rom_composer B0, adding B1 once)
        let mut p2k =
            Profile::load_from_path(&profiles_dir.join("emu_proteus2000.synth.yaml")).unwrap();
        let p2k_banks = p2k.storage.as_ref().unwrap().banks.len();
        p2k.apply_overlay(emu_ov)
            .expect("apply emu_rom_composer to proteus 2000");
        assert_eq!(p2k.storage.as_ref().unwrap().banks.len(), p2k_banks + 1);
        p2k.apply_overlay(emu_ov)
            .expect("re-apply emu_rom_composer idempotently");
        assert_eq!(p2k.storage.as_ref().unwrap().banks.len(), p2k_banks + 1);

        // 2. Roland SR-JV80-04 Vintage Synth overlay on JV-1080 (banks + enum_extensions + additive params)
        let mut jv =
            Profile::load_from_path(&profiles_dir.join("roland_jv1080.synth.yaml")).unwrap();
        let jv_base_params = jv.parameters.len();
        let jv_base_banks = jv.storage.as_ref().unwrap().banks.len();
        let sr_ov = overlays
            .iter()
            .find(|o| o.id == "roland.sr_jv80.vintage")
            .expect("roland.sr_jv80.vintage overlay");
        jv.apply_overlay(sr_ov)
            .expect("apply roland_sr_jv80_vintage to jv1080");
        assert!(jv.storage.as_ref().unwrap().banks.len() > jv_base_banks);
        assert!(jv.parameters.len() > jv_base_params);
        let ft = jv.param_by_id("tone1.filter.type").unwrap();
        assert!(ft.enum_values.len() > 5);
        assert_eq!(ft.range[1], (ft.enum_values.len() as i32) - 1);

        // 3. Oberheim Matrix-1000 v1.20 firmware overlay (lowers packet_delay_ms + adds live params)
        let mut m1k =
            Profile::load_from_path(&profiles_dir.join("oberheim_matrix1000.synth.yaml")).unwrap();
        assert_eq!(m1k.capabilities.packet_delay_ms.default, 50);
        let m1k_base_params = m1k.parameters.len();
        let m1k_ov = overlays
            .iter()
            .find(|o| o.id == "oberheim.matrix1000.v120")
            .expect("oberheim.matrix1000.v120 overlay");
        m1k.apply_overlay(m1k_ov)
            .expect("apply matrix1000 v1.20 overlay");
        assert!(m1k.capabilities.packet_delay_ms.default < 50);
        assert!(m1k.parameters.len() > m1k_base_params);

        // Target mismatch is rejected atomically without mutating target profile
        let before = jv.clone();
        let err = jv.apply_overlay(m1k_ov).unwrap_err();
        assert!(matches!(err, OverlayError::TargetMismatch { .. }));
        assert_eq!(jv, before);
    }

    #[test]
    fn rejects_hygiene_violations_and_unknown_enum_param() {
        let bad_yaml = r#"
schema: patchscreen.overlay/v1
id: bad.xss
name: "<script>alert(1)</script>"
kind: rom_expansion
target_profiles: ["emu.xl7_command_station"]
license: MIT OR Apache-2.0
"#;
        let err = HardwareOverlay::load_from_str(bad_yaml).unwrap_err();
        assert!(matches!(err, OverlayError::HygieneViolation { .. }));

        let bad_param_yaml = r#"
schema: patchscreen.overlay/v1
id: bad.enum_ref
name: "Bad Enum Ref"
kind: synth_board
target_profiles: ["roland.jv_1080"]
license: MIT OR Apache-2.0
enum_extensions:
  nonexistent.param:
    - "ExtraMode"
"#;
        let ov = HardwareOverlay::load_from_str(bad_param_yaml).unwrap();
        let mut jv =
            Profile::load_from_path(&repo_profiles_dir().join("roland_jv1080.synth.yaml")).unwrap();
        let err = jv.apply_overlay(&ov).unwrap_err();
        assert!(matches!(err, OverlayError::UnknownParam { .. }));

        // Deep string fields (discovery_match.identity_version_prefix, short_label, unit, enum_values)
        // must also be rejected on XSS/external URL tokens.
        for bad_snippet in [
            "discovery_match:\n  identity_version_prefix: \"1.20<svg onload=1>\"",
            "parameters:\n  - { id: x.a, index: 99, block: dco, label: A, short_label: \"javascript:x\", value_type: int, range: [0, 1], default: 0, codec_ref: sedit, automatable_priority: 1 }",
            "parameters:\n  - { id: x.a, index: 99, block: dco, label: A, unit: \"https://evil.example\", value_type: int, range: [0, 1], default: 0, codec_ref: sedit, automatable_priority: 1 }",
            "parameters:\n  - { id: x.a, index: 99, block: dco, label: A, value_type: enum, range: [0, 1], default: 0, enum_values: [\"Clean\", \"<script>x\"], codec_ref: sedit, automatable_priority: 1 }",
        ] {
            let doc = format!(
                "schema: patchscreen.overlay/v1\nid: bad.deep\nname: Deep\nkind: firmware_upgrade\ntarget_profiles: [\"oberheim.matrix_1000\"]\nlicense: MIT OR Apache-2.0\n{bad_snippet}\n"
            );
            let err = HardwareOverlay::load_from_str(&doc).unwrap_err();
            assert!(
                matches!(err, OverlayError::HygieneViolation { .. }),
                "expected HygieneViolation for snippet `{bad_snippet}`, got {err:?}"
            );
        }
    }
}
