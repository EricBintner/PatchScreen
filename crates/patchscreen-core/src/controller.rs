//! `patchscreen.controller/v1` and `patchscreen.controller_map/v1` declarative hardware
//! MIDI controller & synth mapping models, parsers, OS port-matcher normalizers,
//! and pure clean-room validators (`Q7` / `C1.1` + `C2.2`).
//!
//! Enforces strict 3-file separation:
//! 1. `controllers/*.controller.yaml` (`patchscreen.controller/v1`) — physical knob/fader/encoder truth
//! 2. `controllers/*.map.yaml` (`patchscreen.controller_map/v1`) — paged `control -> param` bindings
//! 3. `panels/*.panel.yaml` (`patchscreen.panel/v1`) — optional pure companion scribble-strip layout

use std::collections::{BTreeMap, BTreeSet};
use std::path::Path;

use serde::de::{self, Deserializer, MapAccess, SeqAccess, Visitor};
use serde::{Deserialize, Serialize, Serializer};
use thiserror::Error;

use crate::hygiene::{MAX_CONTROLLER_BYTES, check_hygiene_str, read_to_string_bounded, scan_json_hygiene};
use crate::panel::ALLOWED_ROLES;
use crate::profile::{CodecKind, Profile};

pub const CONTROLLER_SCHEMA: &str = "patchscreen.controller/v1";
pub const CONTROLLER_MAP_SCHEMA: &str = "patchscreen.controller_map/v1";

#[derive(Debug, Error)]
pub enum ControllerError {
    #[error("I/O error reading {path}: {source}")]
    Io {
        path: String,
        #[source]
        source: std::io::Error,
    },
    #[error("YAML parse error in {path}: {message}")]
    Parse { path: String, message: String },
}

// ---------------------------------------------------------------------------
// `patchscreen.controller/v1` Schema Structs
// ---------------------------------------------------------------------------

#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "snake_case")]
pub enum ControllerControlKind {
    Encoder,
    Knob,
    Fader,
    Button,
    Pad,
}

#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "snake_case")]
pub enum ControlEncoding {
    #[serde(rename = "absolute_7bit")]
    Absolute7Bit,
    #[serde(rename = "absolute_14bit")]
    Absolute14Bit,
    Nrpn,
    RelTwosComplement,
    RelBinaryOffset,
    RelSignMagnitude,
}

impl ControlEncoding {
    pub fn is_relative(&self) -> bool {
        matches!(
            self,
            ControlEncoding::RelTwosComplement
                | ControlEncoding::RelBinaryOffset
                | ControlEncoding::RelSignMagnitude
        )
    }
}

#[derive(Debug, Clone, Copy, Default, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "snake_case")]
pub enum FeedbackKind {
    #[default]
    None,
    Cc,
    LedRing,
    Motorized,
    RgbCc,
}

fn default_suppress_ms() -> u32 {
    150
}

fn default_channel_one() -> u8 {
    1
}

fn default_true() -> bool {
    true
}

#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
pub struct ControlFeedback {
    #[serde(default)]
    pub kind: FeedbackKind,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub channel: Option<u8>,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub cc: Option<u8>,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub rgb_channel: Option<u8>,
    #[serde(default = "default_suppress_ms")]
    pub suppress_ms: u32,
}

#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "snake_case")]
pub enum BankButtonAction {
    PagePrev,
    PageNext,
    PageSelect,
    PartPrev,
    PartNext,
}

#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
pub struct BankButtonSpec {
    pub id: String,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub label: Option<String>,
    #[serde(default = "default_channel_one")]
    pub channel: u8,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub cc: Option<u8>,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub note: Option<u8>,
    pub action: BankButtonAction,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub target_page: Option<String>,
}

/// Cross-platform USB MIDI port matcher with ALSA `client:port` and WinMM `MIDIIN2 (...)` stripping.
#[derive(Debug, Clone, PartialEq, Eq)]
pub struct UsbPortMatch {
    pub patterns: Vec<String>,
    pub strip_alsa_suffix: bool,
    pub strip_win_prefix: bool,
}

impl Default for UsbPortMatch {
    fn default() -> Self {
        Self {
            patterns: Vec::new(),
            strip_alsa_suffix: true,
            strip_win_prefix: true,
        }
    }
}

impl Serialize for UsbPortMatch {
    fn serialize<S: Serializer>(&self, serializer: S) -> Result<S::Ok, S::Error> {
        if self.strip_alsa_suffix && self.strip_win_prefix {
            self.patterns.serialize(serializer)
        } else {
            #[derive(Serialize)]
            struct Full<'a> {
                patterns: &'a [String],
                strip_alsa_suffix: bool,
                strip_win_prefix: bool,
            }
            Full {
                patterns: &self.patterns,
                strip_alsa_suffix: self.strip_alsa_suffix,
                strip_win_prefix: self.strip_win_prefix,
            }
            .serialize(serializer)
        }
    }
}

impl<'de> Deserialize<'de> for UsbPortMatch {
    fn deserialize<D: Deserializer<'de>>(deserializer: D) -> Result<Self, D::Error> {
        #[derive(Deserialize)]
        #[serde(untagged)]
        enum Repr {
            Single(String),
            List(Vec<String>),
            Object {
                #[serde(alias = "port_patterns")]
                patterns: Vec<String>,
                #[serde(default = "default_true")]
                strip_alsa_suffix: bool,
                #[serde(default = "default_true")]
                strip_win_prefix: bool,
            },
        }
        match Repr::deserialize(deserializer)? {
            Repr::Single(s) => Ok(UsbPortMatch {
                patterns: vec![s],
                strip_alsa_suffix: true,
                strip_win_prefix: true,
            }),
            Repr::List(patterns) => Ok(UsbPortMatch {
                patterns,
                strip_alsa_suffix: true,
                strip_win_prefix: true,
            }),
            Repr::Object {
                patterns,
                strip_alsa_suffix,
                strip_win_prefix,
            } => Ok(UsbPortMatch {
                patterns,
                strip_alsa_suffix,
                strip_win_prefix,
            }),
        }
    }
}

/// Normalizes OS-reported MIDI port strings by stripping Linux ALSA `client:port` suffixes
/// (e.g. `"Midi Fighter Twister MIDI 1 24:0"`) and Windows WinMM `MIDIIN2 (...)` / `MIDIOUT2 (...)` wrappers.
pub fn normalize_os_port_name(raw: &str, strip_alsa: bool, strip_win: bool) -> String {
    let mut s = raw.trim().to_string();
    if strip_win {
        let upper = s.to_ascii_uppercase();
        for prefix in ["MIDIIN", "MIDIOUT"] {
            if let Some(rest) = upper.strip_prefix(prefix) {
                let digits_len = rest.bytes().take_while(|b| b.is_ascii_digit()).count();
                let after_digits = s[prefix.len() + digits_len..].trim_start();
                if let Some(inner) = after_digits
                    .strip_prefix('(')
                    .and_then(|t| t.strip_suffix(')'))
                {
                    s = inner.trim().to_string();
                    break;
                }
            }
        }
    }
    if strip_alsa
        && let Some((head, tail)) = s.rsplit_once(' ')
        && let Some((c, p)) = tail.split_once(':')
        && !c.is_empty()
        && !p.is_empty()
        && c.bytes().all(|b| b.is_ascii_digit())
        && p.bytes().all(|b| b.is_ascii_digit())
    {
        s = head.trim_end().to_string();
    }
    s
}

impl UsbPortMatch {
    /// Case-insensitive substring match against a normalized OS MIDI port name.
    pub fn matches_port_name(&self, raw_os_port: &str) -> bool {
        let norm = normalize_os_port_name(
            raw_os_port,
            self.strip_alsa_suffix,
            self.strip_win_prefix,
        )
        .to_ascii_lowercase();
        self.patterns.iter().any(|pat| {
            let p = pat.trim().to_ascii_lowercase();
            !p.is_empty() && norm.contains(&p)
        })
    }
}

#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
pub struct ControllerControlSpec {
    pub id: String,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub label: Option<String>,
    pub kind: ControllerControlKind,
    #[serde(default = "default_channel_one")]
    pub channel: u8,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub cc: Option<u8>,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub cc_lsb: Option<u8>,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub nrpn: Option<u16>,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub note: Option<u8>,
    pub encoding: ControlEncoding,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub feedback: Option<ControlFeedback>,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub row: Option<u8>,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub col: Option<u8>,
}

#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
pub struct ControllerSpec {
    pub schema: String,
    pub id: String,
    pub name: String,
    pub manufacturer: String,
    #[serde(default, skip_serializing_if = "String::is_empty")]
    pub description: String,
    #[serde(default, skip_serializing_if = "String::is_empty")]
    pub license: String,
    pub usb_port_match: UsbPortMatch,
    pub controls: Vec<ControllerControlSpec>,
    #[serde(default, skip_serializing_if = "Vec::is_empty")]
    pub bank_buttons: Vec<BankButtonSpec>,
}

impl ControllerSpec {
    pub fn load_from_path(path: &Path) -> Result<Self, ControllerError> {
        let text =
            read_to_string_bounded(path, MAX_CONTROLLER_BYTES).map_err(|e| ControllerError::Io {
                path: path.display().to_string(),
                source: e,
            })?;
        Self::load_from_str(&text, &path.display().to_string())
    }

    pub fn load_from_str(text: &str, source_name: &str) -> Result<Self, ControllerError> {
        if text.len() > MAX_CONTROLLER_BYTES {
            return Err(ControllerError::Parse {
                path: source_name.to_string(),
                message: format!(
                    "controller spec exceeds maximum allowed size of {MAX_CONTROLLER_BYTES} bytes ({} bytes)",
                    text.len()
                ),
            });
        }
        yaml_serde::from_str(text).map_err(|e| ControllerError::Parse {
            path: source_name.to_string(),
            message: e.to_string(),
        })
    }

    pub fn from_yaml_str(text: &str) -> Result<Self, ControllerError> {
        Self::load_from_str(text, "<yaml>")
    }

    pub fn to_canonical_yaml(&self) -> Result<String, ControllerError> {
        yaml_serde::to_string(self).map_err(|e| ControllerError::Parse {
            path: self.id.clone(),
            message: e.to_string(),
        })
    }

    pub fn control_by_id(&self, id: &str) -> Option<&ControllerControlSpec> {
        self.controls.iter().find(|c| c.id == id)
    }
}

// ---------------------------------------------------------------------------
// `patchscreen.controller_map/v1` Schema Structs
// ---------------------------------------------------------------------------

#[derive(Debug, Clone, Copy, Default, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "snake_case")]
pub enum TakeoverMode {
    #[default]
    Pickup,
    Scaled,
    Jump,
}

#[derive(Debug, Clone, Copy, Default, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "snake_case")]
pub enum AccelCurve {
    Off,
    Linear,
    #[default]
    Expo,
}

/// Target multitimbral part for a controller binding:
/// - `Active` (`"active"`): follows the currently selected part
/// - `Global` (`"global"` or `0`): targets global/common parameters
/// - `Fixed(1..=255)` (`1..=255`): pins the control to a specific 1-based part
#[derive(Debug, Clone, Copy, Default, PartialEq, Eq)]
pub enum PartTarget {
    #[default]
    Active,
    Global,
    Fixed(u8),
}

impl Serialize for PartTarget {
    fn serialize<S: Serializer>(&self, serializer: S) -> Result<S::Ok, S::Error> {
        match self {
            PartTarget::Active => serializer.serialize_str("active"),
            PartTarget::Global => serializer.serialize_u8(0),
            PartTarget::Fixed(p) => serializer.serialize_u8(*p),
        }
    }
}

impl<'de> Deserialize<'de> for PartTarget {
    fn deserialize<D: Deserializer<'de>>(deserializer: D) -> Result<Self, D::Error> {
        struct PartTargetVisitor;

        impl Visitor<'_> for PartTargetVisitor {
            type Value = PartTarget;

            fn expecting(&self, f: &mut std::fmt::Formatter) -> std::fmt::Result {
                f.write_str("'active', 'global', or part number 0..=255")
            }

            fn visit_u64<E: de::Error>(self, v: u64) -> Result<Self::Value, E> {
                if v == 0 {
                    Ok(PartTarget::Global)
                } else if v <= 255 {
                    Ok(PartTarget::Fixed(v as u8))
                } else {
                    Err(E::custom(format!("part_target {v} exceeds 255")))
                }
            }

            fn visit_i64<E: de::Error>(self, v: i64) -> Result<Self::Value, E> {
                if !(0..=255).contains(&v) {
                    Err(E::custom(format!("part_target {v} out of range 0..=255")))
                } else {
                    self.visit_u64(v as u64)
                }
            }

            fn visit_str<E: de::Error>(self, v: &str) -> Result<Self::Value, E> {
                match v.trim().to_ascii_lowercase().as_str() {
                    "active" => Ok(PartTarget::Active),
                    "global" | "0" => Ok(PartTarget::Global),
                    other => {
                        if let Ok(n) = other.parse::<u8>() {
                            if n == 0 {
                                Ok(PartTarget::Global)
                            } else {
                                Ok(PartTarget::Fixed(n))
                            }
                        } else {
                            Err(E::custom(format!(
                                "invalid part_target '{v}'; expected 'active', 'global', or 0..=255"
                            )))
                        }
                    }
                }
            }
        }

        deserializer.deserialize_any(PartTargetVisitor)
    }
}

#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
pub struct ControlBindingSpec {
    #[serde(alias = "control_id")]
    pub control: String,
    #[serde(alias = "param_id")]
    pub param: String,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub part_target: Option<PartTarget>,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub takeover: Option<TakeoverMode>,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub center_snap: Option<bool>,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub accel_curve: Option<AccelCurve>,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub ticks_per_step: Option<u8>,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub role: Option<String>,
}

/// Supports deserializing `pages[].bindings` from either:
/// - Canonical sequence: `[{ control: enc_01, param: layer1.filter.cutoff, ... }]`
/// - Keyed map shorthand: `{ enc_01: { param: layer1.filter.cutoff, ... } }`
fn deserialize_bindings<'de, D>(deserializer: D) -> Result<Vec<ControlBindingSpec>, D::Error>
where
    D: Deserializer<'de>,
{
    #[derive(Deserialize)]
    struct MapEntry {
        #[serde(alias = "param_id")]
        param: String,
        #[serde(default)]
        part_target: Option<PartTarget>,
        #[serde(default)]
        takeover: Option<TakeoverMode>,
        #[serde(default)]
        center_snap: Option<bool>,
        #[serde(default)]
        accel_curve: Option<AccelCurve>,
        #[serde(default)]
        ticks_per_step: Option<u8>,
        #[serde(default)]
        role: Option<String>,
    }

    struct BindingsVisitor;

    impl<'de> Visitor<'de> for BindingsVisitor {
        type Value = Vec<ControlBindingSpec>;

        fn expecting(&self, f: &mut std::fmt::Formatter) -> std::fmt::Result {
            f.write_str("a sequence of control bindings or a map keyed by control id")
        }

        fn visit_seq<A: SeqAccess<'de>>(self, mut seq: A) -> Result<Self::Value, A::Error> {
            let mut out = Vec::new();
            while let Some(item) = seq.next_element::<ControlBindingSpec>()? {
                out.push(item);
            }
            Ok(out)
        }

        fn visit_map<M: MapAccess<'de>>(self, mut map: M) -> Result<Self::Value, M::Error> {
            let mut out = Vec::new();
            while let Some((control, entry)) = map.next_entry::<String, MapEntry>()? {
                out.push(ControlBindingSpec {
                    control,
                    param: entry.param,
                    part_target: entry.part_target,
                    takeover: entry.takeover,
                    center_snap: entry.center_snap,
                    accel_curve: entry.accel_curve,
                    ticks_per_step: entry.ticks_per_step,
                    role: entry.role,
                });
            }
            Ok(out)
        }
    }

    deserializer.deserialize_any(BindingsVisitor)
}

#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
pub struct ControllerPageSpec {
    pub id: String,
    pub label: String,
    #[serde(default, alias = "mappings", deserialize_with = "deserialize_bindings")]
    pub bindings: Vec<ControlBindingSpec>,
}

#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
pub struct ControllerMapSpec {
    pub schema: String,
    pub id: String,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub name: Option<String>,
    #[serde(default, skip_serializing_if = "String::is_empty")]
    pub description: String,
    #[serde(default, skip_serializing_if = "String::is_empty")]
    pub license: String,
    pub controller_id: String,
    pub profile_id: String,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub companion_panel_id: Option<String>,
    #[serde(default)]
    pub default_takeover: TakeoverMode,
    #[serde(default)]
    pub default_part_target: PartTarget,
    pub pages: Vec<ControllerPageSpec>,
}

impl ControllerMapSpec {
    pub fn load_from_path(path: &Path) -> Result<Self, ControllerError> {
        let text =
            read_to_string_bounded(path, MAX_CONTROLLER_BYTES).map_err(|e| ControllerError::Io {
                path: path.display().to_string(),
                source: e,
            })?;
        Self::load_from_str(&text, &path.display().to_string())
    }

    pub fn load_from_str(text: &str, source_name: &str) -> Result<Self, ControllerError> {
        if text.len() > MAX_CONTROLLER_BYTES {
            return Err(ControllerError::Parse {
                path: source_name.to_string(),
                message: format!(
                    "controller map exceeds maximum allowed size of {MAX_CONTROLLER_BYTES} bytes ({} bytes)",
                    text.len()
                ),
            });
        }
        yaml_serde::from_str(text).map_err(|e| ControllerError::Parse {
            path: source_name.to_string(),
            message: e.to_string(),
        })
    }

    pub fn from_yaml_str(text: &str) -> Result<Self, ControllerError> {
        Self::load_from_str(text, "<yaml>")
    }

    pub fn to_canonical_yaml(&self) -> Result<String, ControllerError> {
        yaml_serde::to_string(self).map_err(|e| ControllerError::Parse {
            path: self.id.clone(),
            message: e.to_string(),
        })
    }
}

// ---------------------------------------------------------------------------
// Pure Clean-Room Validators (`validate_controller`, `validate_controller_and_map`)
// ---------------------------------------------------------------------------

#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
pub struct ControllerValidationIssue {
    pub code: String,
    pub path: String,
    pub message: String,
}

#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
pub struct ControllerValidationReport {
    pub ok: bool,
    pub controller_id: String,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub map_id: Option<String>,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub profile_id: Option<String>,
    pub bound_controls: usize,
    pub mapped_params: usize,
    pub errors: Vec<ControllerValidationIssue>,
    pub warnings: Vec<ControllerValidationIssue>,
}

impl ControllerValidationReport {
    pub fn is_ok(&self) -> bool {
        self.ok && self.errors.is_empty()
    }

    fn error(&mut self, code: &str, path: impl Into<String>, message: impl Into<String>) {
        self.errors.push(ControllerValidationIssue {
            code: code.to_string(),
            path: path.into(),
            message: message.into(),
        });
    }

    fn warn(&mut self, code: &str, path: impl Into<String>, message: impl Into<String>) {
        self.warnings.push(ControllerValidationIssue {
            code: code.to_string(),
            path: path.into(),
            message: message.into(),
        });
    }
}

fn is_valid_slug_id(id: &str) -> bool {
    !id.is_empty()
        && id
            .bytes()
            .all(|b| b.is_ascii_lowercase() || b.is_ascii_digit() || matches!(b, b'.' | b'_' | b'-'))
}

fn is_valid_page_id(id: &str) -> bool {
    !id.is_empty()
        && id
            .bytes()
            .all(|b| b.is_ascii_alphanumeric() || matches!(b, b'.' | b'_' | b'-'))
}

fn check_str_hygiene(report: &mut ControllerValidationReport, path: &str, value: &str) {
    if let Some(reason) = check_hygiene_str(value) {
        report.error("HYGIENE_VIOLATION", path, reason);
    }
}

fn scan_struct_hygiene<T: Serialize>(
    report: &mut ControllerValidationReport,
    prefix: &str,
    value: &T,
) {
    match serde_json::to_value(value) {
        Ok(json_val) => {
            let mut violations = Vec::new();
            scan_json_hygiene(&json_val, prefix, &mut violations);
            for v in violations {
                report.error("HYGIENE_VIOLATION", v.path, v.reason);
            }
        }
        Err(e) => {
            report.error(
                "HYGIENE_VIOLATION",
                prefix,
                format!("JSON projection failed during hygiene scan: {e}"),
            );
        }
    }
}

/// Validates a `patchscreen.controller/v1` physical controller blueprint in isolation.
pub fn validate_controller(ctrl: &ControllerSpec) -> ControllerValidationReport {
    let mut report = ControllerValidationReport {
        ok: true,
        controller_id: ctrl.id.clone(),
        map_id: None,
        profile_id: None,
        bound_controls: 0,
        mapped_params: 0,
        errors: Vec::new(),
        warnings: Vec::new(),
    };

    validate_controller_into(ctrl, &mut report);
    report.ok = report.errors.is_empty();
    report
}

fn validate_controller_into(ctrl: &ControllerSpec, report: &mut ControllerValidationReport) {
    if ctrl.schema != CONTROLLER_SCHEMA {
        report.error(
            "INVALID_SCHEMA",
            "controller.schema",
            format!("expected '{CONTROLLER_SCHEMA}', got '{}'", ctrl.schema),
        );
    }
    if !is_valid_slug_id(&ctrl.id) {
        report.error(
            "INVALID_ID",
            "controller.id",
            format!("invalid controller id '{}'; must match [a-z0-9._-]+", ctrl.id),
        );
    }
    if ctrl.name.trim().is_empty() {
        report.error("MISSING_FIELD", "controller.name", "name must not be empty");
    }
    if ctrl.manufacturer.trim().is_empty() {
        report.error(
            "MISSING_FIELD",
            "controller.manufacturer",
            "manufacturer must not be empty",
        );
    }
    if ctrl.usb_port_match.patterns.is_empty()
        || ctrl
            .usb_port_match
            .patterns
            .iter()
            .all(|p| p.trim().is_empty())
    {
        report.error(
            "MISSING_FIELD",
            "controller.usb_port_match",
            "usb_port_match must declare at least one non-empty port pattern",
        );
    }
    if ctrl.controls.is_empty() {
        report.error(
            "MISSING_FIELD",
            "controller.controls",
            "controller must declare at least one control",
        );
    }

    scan_struct_hygiene(report, "controller", ctrl);

    let mut seen_ids = BTreeSet::new();
    let mut used_cc: BTreeMap<(u8, u8), String> = BTreeMap::new();
    let mut used_nrpn: BTreeMap<(u8, u16), String> = BTreeMap::new();
    let mut used_note: BTreeMap<(u8, u8), String> = BTreeMap::new();

    for (i, c) in ctrl.controls.iter().enumerate() {
        let cpath = format!("controller.controls[{i}]");
        if !is_valid_slug_id(&c.id) {
            report.error(
                "INVALID_ID",
                format!("{cpath}.id"),
                format!("invalid control id '{}'; must match [a-z0-9._-]+", c.id),
            );
        } else if !seen_ids.insert(c.id.clone()) {
            report.error(
                "DUPLICATE_ID",
                format!("{cpath}.id"),
                format!("duplicate control id '{}'", c.id),
            );
        }
        check_str_hygiene(report, &format!("{cpath}.id"), &c.id);
        if let Some(lbl) = &c.label {
            check_str_hygiene(report, &format!("{cpath}.label"), lbl);
        }
        if !(1..=16).contains(&c.channel) {
            report.error(
                "CHANNEL_OUT_OF_RANGE",
                format!("{cpath}.channel"),
                format!("MIDI channel {} must be in 1..=16", c.channel),
            );
        }

        match c.encoding {
            ControlEncoding::Absolute14Bit => {
                match (c.cc, c.cc_lsb) {
                    (Some(msb), Some(lsb)) => {
                        if msb > 127 || lsb > 127 || msb == lsb {
                            report.error(
                                "INVALID_ENCODING_ADDR",
                                &cpath,
                                format!(
                                    "absolute_14bit control '{}' requires distinct 7-bit cc ({msb}) and cc_lsb ({lsb})",
                                    c.id
                                ),
                            );
                        } else {
                            for num in [msb, lsb] {
                                if let Some(prev) = used_cc.insert((c.channel, num), c.id.clone()) {
                                    report.error(
                                        "WIRE_COLLISION",
                                        &cpath,
                                        format!(
                                            "control '{}' collides with '{prev}' on channel {} CC {num}",
                                            c.id, c.channel
                                        ),
                                    );
                                }
                            }
                        }
                    }
                    _ => report.error(
                        "INVALID_ENCODING_ADDR",
                        &cpath,
                        format!(
                            "absolute_14bit control '{}' must specify both cc and cc_lsb",
                            c.id
                        ),
                    ),
                }
            }
            ControlEncoding::Nrpn => {
                if let Some(nrpn) = c.nrpn {
                    if nrpn > 16_383 {
                        report.error(
                            "INVALID_ENCODING_ADDR",
                            format!("{cpath}.nrpn"),
                            format!("NRPN {nrpn} exceeds 14-bit max 16383"),
                        );
                    } else if let Some(prev) = used_nrpn.insert((c.channel, nrpn), c.id.clone()) {
                        report.error(
                            "WIRE_COLLISION",
                            &cpath,
                            format!(
                                "control '{}' collides with '{prev}' on channel {} NRPN {nrpn}",
                                c.id, c.channel
                            ),
                        );
                    }
                } else {
                    report.error(
                        "INVALID_ENCODING_ADDR",
                        &cpath,
                        format!("nrpn control '{}' must specify nrpn (0..=16383)", c.id),
                    );
                }
            }
            ControlEncoding::Absolute7Bit
            | ControlEncoding::RelTwosComplement
            | ControlEncoding::RelBinaryOffset
            | ControlEncoding::RelSignMagnitude => {
                if c.cc.is_some() && c.note.is_some() {
                    report.error(
                        "INVALID_ENCODING_ADDR",
                        &cpath,
                        format!("control '{}' must specify either cc or note, not both", c.id),
                    );
                }
                if let Some(cc) = c.cc {
                    if cc > 127 {
                        report.error(
                            "INVALID_ENCODING_ADDR",
                            format!("{cpath}.cc"),
                            format!("CC {cc} exceeds 127"),
                        );
                    } else if let Some(prev) = used_cc.insert((c.channel, cc), c.id.clone()) {
                        report.error(
                            "WIRE_COLLISION",
                            &cpath,
                            format!(
                                "control '{}' collides with '{prev}' on channel {} CC {cc}",
                                c.id, c.channel
                            ),
                        );
                    }
                }
                if let Some(note) = c.note {
                    if note > 127 {
                        report.error(
                            "INVALID_ENCODING_ADDR",
                            format!("{cpath}.note"),
                            format!("note {note} exceeds 127"),
                        );
                    } else if let Some(prev) = used_note.insert((c.channel, note), c.id.clone()) {
                        report.error(
                            "WIRE_COLLISION",
                            &cpath,
                            format!(
                                "control '{}' collides with '{prev}' on channel {} note {note}",
                                c.id, c.channel
                            ),
                        );
                    }
                }
                if c.cc.is_none() && c.note.is_none() {
                    report.error(
                        "INVALID_ENCODING_ADDR",
                        &cpath,
                        format!("control '{}' must specify cc or note", c.id),
                    );
                }
            }
        }

        if let Some(fb) = &c.feedback {
            if let Some(ch) = fb.channel
                && !(1..=16).contains(&ch)
            {
                report.error(
                    "CHANNEL_OUT_OF_RANGE",
                    format!("{cpath}.feedback.channel"),
                    format!("feedback channel {ch} must be in 1..=16"),
                );
            }
            if let Some(rgb_ch) = fb.rgb_channel
                && !(1..=16).contains(&rgb_ch)
            {
                report.error(
                    "CHANNEL_OUT_OF_RANGE",
                    format!("{cpath}.feedback.rgb_channel"),
                    format!("feedback rgb_channel {rgb_ch} must be in 1..=16"),
                );
            }
            if let Some(cc) = fb.cc
                && cc > 127
            {
                report.error(
                    "INVALID_ENCODING_ADDR",
                    format!("{cpath}.feedback.cc"),
                    format!("feedback CC {cc} exceeds 127"),
                );
            }
        }
    }

    let mut seen_btn_ids = BTreeSet::new();
    for (i, b) in ctrl.bank_buttons.iter().enumerate() {
        let bpath = format!("controller.bank_buttons[{i}]");
        if !is_valid_slug_id(&b.id) {
            report.error(
                "INVALID_ID",
                format!("{bpath}.id"),
                format!("invalid bank button id '{}'; must match [a-z0-9._-]+", b.id),
            );
        } else if !seen_btn_ids.insert(b.id.clone()) || seen_ids.contains(&b.id) {
            report.error(
                "DUPLICATE_ID",
                format!("{bpath}.id"),
                format!("duplicate bank button id '{}'", b.id),
            );
        }
        check_str_hygiene(report, &format!("{bpath}.id"), &b.id);
        if let Some(lbl) = &b.label {
            check_str_hygiene(report, &format!("{bpath}.label"), lbl);
        }
        if let Some(tp) = &b.target_page {
            check_str_hygiene(report, &format!("{bpath}.target_page"), tp);
        }
        if !(1..=16).contains(&b.channel) {
            report.error(
                "CHANNEL_OUT_OF_RANGE",
                format!("{bpath}.channel"),
                format!("MIDI channel {} must be in 1..=16", b.channel),
            );
        }
        if b.action == BankButtonAction::PageSelect
            && b.target_page
                .as_deref()
                .is_none_or(|s| s.trim().is_empty())
        {
            report.error(
                "MISSING_FIELD",
                format!("{bpath}.target_page"),
                "page_select bank button requires target_page",
            );
        }
        if b.cc.is_some() && b.note.is_some() {
            report.error(
                "INVALID_ENCODING_ADDR",
                &bpath,
                format!("bank button '{}' must specify either cc or note, not both", b.id),
            );
        }
        if let Some(cc) = b.cc {
            if cc > 127 {
                report.error(
                    "INVALID_ENCODING_ADDR",
                    format!("{bpath}.cc"),
                    format!("CC {cc} exceeds 127"),
                );
            } else if let Some(prev) = used_cc.insert((b.channel, cc), b.id.clone()) {
                report.error(
                    "WIRE_COLLISION",
                    &bpath,
                    format!(
                        "bank button '{}' collides with '{prev}' on channel {} CC {cc}",
                        b.id, b.channel
                    ),
                );
            }
        }
        if let Some(note) = b.note {
            if note > 127 {
                report.error(
                    "INVALID_ENCODING_ADDR",
                    format!("{bpath}.note"),
                    format!("note {note} exceeds 127"),
                );
            } else if let Some(prev) = used_note.insert((b.channel, note), b.id.clone()) {
                report.error(
                    "WIRE_COLLISION",
                    &bpath,
                    format!(
                        "bank button '{}' collides with '{prev}' on channel {} note {note}",
                        b.id, b.channel
                    ),
                );
            }
        }
        if b.cc.is_none() && b.note.is_none() {
            report.error(
                "INVALID_ENCODING_ADDR",
                &bpath,
                format!("bank button '{}' must specify cc or note", b.id),
            );
        }
    }
}

/// Validates a `patchscreen.controller/v1` blueprint and a `patchscreen.controller_map/v1` binding
/// table against a target `Profile`, enforcing referential integrity, wire serializability,
/// part bounds, and clean-room XSS/URL hygiene.
pub fn validate_controller_and_map(
    ctrl: &ControllerSpec,
    map: &ControllerMapSpec,
    profile: &Profile,
) -> ControllerValidationReport {
    let mut report = ControllerValidationReport {
        ok: true,
        controller_id: ctrl.id.clone(),
        map_id: Some(map.id.clone()),
        profile_id: Some(profile.meta.id.clone()),
        bound_controls: 0,
        mapped_params: 0,
        errors: Vec::new(),
        warnings: Vec::new(),
    };

    validate_controller_into(ctrl, &mut report);

    if map.schema != CONTROLLER_MAP_SCHEMA {
        report.error(
            "INVALID_SCHEMA",
            "map.schema",
            format!("expected '{CONTROLLER_MAP_SCHEMA}', got '{}'", map.schema),
        );
    }
    if !is_valid_slug_id(&map.id) {
        report.error(
            "INVALID_ID",
            "map.id",
            format!("invalid map id '{}'; must match [a-z0-9._-]+", map.id),
        );
    }
    if map.controller_id != ctrl.id {
        report.error(
            "CONTROLLER_MISMATCH",
            "map.controller_id",
            format!(
                "map targets controller '{}', expected '{}'",
                map.controller_id, ctrl.id
            ),
        );
    }
    if map.profile_id != profile.meta.id {
        report.error(
            "PROFILE_MISMATCH",
            "map.profile_id",
            format!(
                "map targets profile '{}', expected '{}'",
                map.profile_id, profile.meta.id
            ),
        );
    }
    if map.pages.is_empty() {
        report.error(
            "MISSING_FIELD",
            "map.pages",
            "controller map must declare at least one page",
        );
    }

    scan_struct_hygiene(&mut report, "map", map);
    if let Some(panel_id) = &map.companion_panel_id
        && !is_valid_slug_id(panel_id)
    {
        report.error(
            "INVALID_ID",
            "map.companion_panel_id",
            format!("invalid companion_panel_id '{panel_id}'; must match [a-z0-9._-]+"),
        );
    }

    let max_parts = profile.capabilities.multitimbral_parts.max(1);
    if let PartTarget::Fixed(p) = map.default_part_target
        && (p == 0 || p > max_parts)
    {
        report.error(
            "PART_OUT_OF_RANGE",
            "map.default_part_target",
            format!(
                "default_part_target {p} exceeds profile multitimbral_parts ({max_parts})"
            ),
        );
    }

    let control_ids: BTreeSet<&str> = ctrl.controls.iter().map(|c| c.id.as_str()).collect();
    let mut seen_pages = BTreeSet::new();
    let mut unique_params = BTreeSet::new();
    let mut total_bindings = 0usize;

    for (pi, page) in map.pages.iter().enumerate() {
        let ppath = format!("map.pages[{pi}]");
        if !is_valid_page_id(&page.id) {
            report.error(
                "INVALID_ID",
                format!("{ppath}.id"),
                format!("invalid page id '{}'; must match [A-Za-z0-9._-]+", page.id),
            );
        } else if !seen_pages.insert(page.id.clone()) {
            report.error(
                "DUPLICATE_ID",
                format!("{ppath}.id"),
                format!("duplicate page id '{}'", page.id),
            );
        }
        if page.label.trim().is_empty() {
            report.error(
                "MISSING_FIELD",
                format!("{ppath}.label"),
                "page label must not be empty",
            );
        }
        check_str_hygiene(&mut report, &format!("{ppath}.id"), &page.id);
        check_str_hygiene(&mut report, &format!("{ppath}.label"), &page.label);

        let mut page_controls = BTreeSet::new();
        for (bi, binding) in page.bindings.iter().enumerate() {
            let bpath = format!("{ppath}.bindings[{bi}]");
            check_str_hygiene(&mut report, &format!("{bpath}.control"), &binding.control);
            check_str_hygiene(&mut report, &format!("{bpath}.param"), &binding.param);

            if !page_controls.insert(binding.control.clone()) {
                report.error(
                    "DUPLICATE_CONTROL_ON_PAGE",
                    format!("{bpath}.control"),
                    format!(
                        "control '{}' is bound multiple times on page '{}'",
                        binding.control, page.id
                    ),
                );
            }
            if !control_ids.contains(binding.control.as_str()) {
                report.error(
                    "CONTROL_NOT_FOUND",
                    format!("{bpath}.control"),
                    format!(
                        "control '{}' does not exist in controller '{}'",
                        binding.control, ctrl.id
                    ),
                );
            }

            if let Some(role) = &binding.role {
                check_str_hygiene(&mut report, &format!("{bpath}.role"), role);
                if !ALLOWED_ROLES.contains(&role.as_str()) {
                    report.error(
                        "UNKNOWN_ROLE",
                        format!("{bpath}.role"),
                        format!(
                            "unknown role '{role}'; allowed: {}",
                            ALLOWED_ROLES.join(", ")
                        ),
                    );
                }
            }

            if let Some(PartTarget::Fixed(p)) = binding.part_target
                && (p == 0 || p > max_parts)
            {
                report.error(
                    "PART_OUT_OF_RANGE",
                    format!("{bpath}.part_target"),
                    format!(
                        "part_target {p} exceeds profile '{}' multitimbral_parts ({max_parts})",
                        profile.meta.id
                    ),
                );
            }

            if let Some(ticks) = binding.ticks_per_step
                && ticks == 0
            {
                report.error(
                    "INVALID_TICKS_PER_STEP",
                    format!("{bpath}.ticks_per_step"),
                    "ticks_per_step must be >= 1",
                );
            }

            match profile.param_by_id(&binding.param) {
                None => {
                    report.error(
                        "PARAM_NOT_FOUND",
                        format!("{bpath}.param"),
                        format!(
                            "parameter '{}' does not exist in profile '{}'",
                            binding.param, profile.meta.id
                        ),
                    );
                }
                Some(param) => {
                    unique_params.insert(param.id.clone());
                    if let Some(codec) = profile.codecs.get(&param.codec_ref) {
                        match codec.kind {
                            CodecKind::MidiCc if param.fast_path_cc.is_none() => {
                                report.error(
                                    "PARAM_NOT_SERIALIZABLE",
                                    format!("{bpath}.param"),
                                    format!(
                                        "parameter '{}' uses midi_cc codec '{}' without fast_path_cc",
                                        param.id, param.codec_ref
                                    ),
                                );
                            }
                            CodecKind::MidiNrpn
                                if param.fast_path_nrpn.is_none()
                                    && param.param_id_wire.is_none()
                                    && param.fast_path_cc.is_none() =>
                            {
                                report.warn(
                                    "UNVERIFIED_NRPN",
                                    format!("{bpath}.param"),
                                    format!(
                                        "parameter '{}' uses NRPN codec '{}' without explicit fast_path_nrpn or param_id_wire (hardware TX suppressed until verified)",
                                        param.id, param.codec_ref
                                    ),
                                );
                            }
                            CodecKind::Sysex
                                if param.param_id_wire.is_none() && param.addr_4b.is_none() =>
                            {
                                report.error(
                                    "PARAM_NOT_SERIALIZABLE",
                                    format!("{bpath}.param"),
                                    format!(
                                        "parameter '{}' uses sysex codec '{}' without param_id_wire or addr_4b",
                                        param.id, param.codec_ref
                                    ),
                                );
                            }
                            _ => {}
                        }
                    }
                }
            }
            total_bindings += 1;
        }
    }

    // Verify any PageSelect bank button target_page exists in map.pages
    for (i, b) in ctrl.bank_buttons.iter().enumerate() {
        if b.action == BankButtonAction::PageSelect
            && let Some(tp) = &b.target_page
            && !seen_pages.contains(tp)
        {
            report.warn(
                "PAGE_TARGET_NOT_IN_MAP",
                format!("controller.bank_buttons[{i}].target_page"),
                format!("bank button '{}' targets page '{tp}' not defined in map '{}'", b.id, map.id),
            );
        }
    }

    report.bound_controls = total_bindings;
    report.mapped_params = unique_params.len();
    report.ok = report.errors.is_empty();
    report
}

#[cfg(test)]
mod tests {
    use super::*;
    use std::path::PathBuf;

    fn repo_root() -> PathBuf {
        PathBuf::from(env!("CARGO_MANIFEST_DIR")).join("../..")
    }

    #[test]
    fn normalizes_alsa_and_winmm_port_names() {
        let matcher = UsbPortMatch::from_patterns(&["Midi Fighter Twister"]);
        assert!(matcher.matches_port_name("Midi Fighter Twister"));
        assert!(matcher.matches_port_name("Midi Fighter Twister:Midi Fighter Twister MIDI 1 28:0"));
        assert!(matcher.matches_port_name("MIDIIN2 (Midi Fighter Twister)"));
        assert!(matcher.matches_port_name("MIDIOUT12 (Midi Fighter Twister)"));
        assert!(!matcher.matches_port_name("Arturia BeatStep"));
    }

    impl UsbPortMatch {
        fn from_patterns(pats: &[&str]) -> Self {
            Self {
                patterns: pats.iter().map(|s| (*s).to_string()).collect(),
                strip_alsa_suffix: true,
                strip_win_prefix: true,
            }
        }
    }

    #[test]
    fn validates_all_shipped_controllers_and_maps() {
        let root = repo_root();
        let ctrl_dir = root.join("controllers");
        let prof_dir = root.join("profiles");

        for file in [
            "djtechtools_midi_fighter_twister.controller.yaml",
            "arturia_beatstep.controller.yaml",
            "novation_launch_control_xl.controller.yaml",
        ] {
            let ctrl = ControllerSpec::load_from_path(&ctrl_dir.join(file))
                .unwrap_or_else(|e| panic!("{file} must parse: {e}"));
            let rep = validate_controller(&ctrl);
            assert!(
                rep.is_ok(),
                "{file} failed controller validation: {:?}",
                rep.errors
            );
        }

        let twister = ControllerSpec::load_from_path(
            &ctrl_dir.join("djtechtools_midi_fighter_twister.controller.yaml"),
        )
        .unwrap();
        let xl7 = Profile::load_from_path(&prof_dir.join("emu_xl7.synth.yaml")).unwrap();
        let ms2000 = Profile::load_from_path(&prof_dir.join("korg_ms2000.synth.yaml")).unwrap();

        let xl7_map =
            ControllerMapSpec::load_from_path(&ctrl_dir.join("twister_emu_xl7.map.yaml")).unwrap();
        let xl7_rep = validate_controller_and_map(&twister, &xl7_map, &xl7);
        assert!(
            xl7_rep.is_ok(),
            "twister_emu_xl7.map.yaml errors: {:?}",
            xl7_rep.errors
        );
        assert!(xl7_rep.bound_controls >= 16);

        let ms_map =
            ControllerMapSpec::load_from_path(&ctrl_dir.join("twister_korg_ms2000.map.yaml"))
                .unwrap();
        let ms_rep = validate_controller_and_map(&twister, &ms_map, &ms2000);
        assert!(
            ms_rep.is_ok(),
            "twister_korg_ms2000.map.yaml errors: {:?}",
            ms_rep.errors
        );
        assert!(ms_rep.bound_controls >= 16);
    }

    #[test]
    fn detects_missing_params_collisions_and_xss_hygiene() {
        let root = repo_root();
        let twister = ControllerSpec::load_from_path(
            &root.join("controllers/djtechtools_midi_fighter_twister.controller.yaml"),
        )
        .unwrap();
        let xl7 = Profile::load_from_path(&root.join("profiles/emu_xl7.synth.yaml")).unwrap();

        // Supports keyed-map shorthand AND catches unknown param + XSS + out-of-range part
        let bad_map_yaml = r#"
schema: patchscreen.controller_map/v1
id: bad.map
controller_id: djtechtools.midi_fighter_twister
profile_id: emu.xl7_command_station
default_takeover: pickup
pages:
  - id: A
    label: "https://evil.example/payload"
    bindings:
      enc_01: { param: "does.not.exist", part_target: 99 }
      ghost_knob: { param: "layer1.filter.cutoff" }
"#;
        let bad_map = ControllerMapSpec::from_yaml_str(bad_map_yaml).unwrap();
        let rep = validate_controller_and_map(&twister, &bad_map, &xl7);
        assert!(!rep.is_ok());
        let codes: BTreeSet<&str> = rep.errors.iter().map(|e| e.code.as_str()).collect();
        assert!(codes.contains("HYGIENE_VIOLATION"));
        assert!(codes.contains("PARAM_NOT_FOUND"));
        assert!(codes.contains("PART_OUT_OF_RANGE"));
        assert!(codes.contains("CONTROL_NOT_FOUND"));
    }
}
