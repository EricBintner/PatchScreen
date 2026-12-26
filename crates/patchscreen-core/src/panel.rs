//! `patchscreen.panel/v1` declarative hardware faceplate spec model, parser, and validator.
//!
//! Pure, dependency-light validation enforcing Contract A:
//! - Schema identifier & chassis/grid bounds (`1..=24`)
//! - Strict Design System control type / style / mode / size / role / iconSet / ledColor whitelist
//! - 100% `param` / `display.params.*` referential integrity against `Profile::to_compiled_schema()`
//! - 2D grid bounds & rectangle overlap collision detection (with clean auto-placement)
//! - Clean-room / XSS hygiene across all string fields
//! - Parameter coverage summary

use std::collections::{BTreeMap, BTreeSet};
use std::path::Path;

use serde::{Deserialize, Serialize};
use thiserror::Error;

use crate::profile::Profile;

pub const PANEL_SCHEMA: &str = "patchscreen.panel/v1";
pub const MAX_GRID_DIM: u8 = 24;

pub const RESERVED_META_PARAMS: &[&str] = &[
    "meta.patch_name",
    "meta.active_param_readout",
    "meta.mod_routes",
];

pub const ALLOWED_ICON_IDS: &[&str] = &[
    "wave_saw",
    "wave_sqr",
    "wave_tri",
    "wave_sin",
    "wave_vox",
    "wave_dwgs",
    "wave_noise",
    "wave_sh",
    "wave_ext",
    "flt_lpf24",
    "flt_lpf12",
    "flt_lpf",
    "flt_bpf",
    "flt_hpf",
];

pub const ALLOWED_ROLES: &[&str] = &["tone", "mod", "space", "neutral"];
pub const ALLOWED_FIDELITIES: &[&str] = &["ai_draft", "visual_verified", "hardware_matched"];
pub const ALLOWED_SKINS: &[&str] = &["hardware", "metal", "vector"];
pub const ALLOWED_PART_STRIP_MODES: &[&str] = &["compact", "tracks"];
pub const ALLOWED_LED_COLORS: &[&str] = &["accent", "green", "amber", "red"];
pub const ALLOWED_BIND_STATUSES: &[&str] = &[
    "online",
    "two_way",
    "one_way",
    "dirty",
    "midi_activity",
];
pub const ALLOWED_DIRECTIONS: &[&str] = &["right", "left", "down", "up"];
pub const ALLOWED_ORIENTATIONS: &[&str] = &["vertical", "horizontal"];
pub const ALLOWED_CAP_STYLES: &[&str] = &["bar", "led_slit"];

pub const KNOB_STYLES: &[&str] = &["skirted", "pointer", "miniknob", "encoder"];
pub const KNOB_MODES: &[&str] = &["unipolar", "bipolar", "stepped"];
pub const KNOB_SIZES: &[&str] = &["sm", "md", "lg"];

pub const FADER_STYLES: &[&str] = &["vertical", "horizontal", "compact_bank"];
pub const FADER_MODES: &[&str] = &["unipolar", "bipolar"];

pub const SELECTOR_STYLES: &[&str] = &["rotary_detent", "segmented", "led_cycle"];
pub const TOGGLE_STYLES: &[&str] = &["bat_vertical", "rocker", "slide_switch"];
pub const BUTTON_STYLES: &[&str] = &["latching", "momentary", "step_key"];
pub const DISPLAY_STYLES: &[&str] = &[
    "lcd_2line",
    "seven_seg",
    "curve_filter",
    "curve_env",
    "fm_algo",
    "mod_matrix",
];
pub const DIVIDER_STYLES: &[&str] = &["hairline", "groove"];
pub const SPACER_STYLES: &[&str] = &["empty"];
pub const SILKSCREEN_STYLES: &[&str] = &["plain", "badge", "header"];
pub const SIGNAL_ARROW_STYLES: &[&str] = &["inline"];
pub const LED_INDICATOR_STYLES: &[&str] = &["jewel"];
pub const WHEEL_STYLES: &[&str] = &["pitch_wheel", "mod_wheel", "xy_pad", "joystick"];
pub const WHEEL_MODES: &[&str] = &["unipolar", "bipolar"];
pub const PATCH_BAY_STYLES: &[&str] = &["jack_grid", "virtual_cords"];
pub const JACK_KINDS: &[&str] = &["in", "out"];

const FORBIDDEN_SUBSTRINGS: &[&str] = &[
    "<script",
    "<svg",
    "onerror=",
    "javascript:",
    "http://",
    "https://",
    "data:image/",
];

#[derive(Debug, Error)]
pub enum PanelError {
    #[error("I/O error reading {path}: {source}")]
    Io {
        path: String,
        #[source]
        source: std::io::Error,
    },
    #[error("panel parse error in {path}: {message}")]
    Parse { path: String, message: String },
}

// ---------------------------------------------------------------------------
// Schema Structs (`patchscreen.panel/v1`)
// ---------------------------------------------------------------------------

#[derive(Debug, Clone, PartialEq, Serialize, Deserialize)]
pub struct PanelSpec {
    pub schema: String,
    pub id: String,
    pub profile_id: String,
    pub name: String,
    #[serde(default)]
    pub description: String,
    #[serde(default)]
    pub author: String,
    #[serde(default)]
    pub verification: PanelVerification,
    #[serde(default)]
    pub chassis: PanelChassis,
    #[serde(default)]
    pub sections: Vec<SectionOrTabGroup>,
}

#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
pub struct PanelVerification {
    #[serde(default = "default_ai_draft")]
    pub panel_fidelity: String,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub notes: Option<String>,
}

impl Default for PanelVerification {
    fn default() -> Self {
        Self {
            panel_fidelity: default_ai_draft(),
            notes: None,
        }
    }
}

#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
pub struct PanelChassis {
    #[serde(default = "default_chassis_columns")]
    pub columns: u8,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub default_skin: Option<String>,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub show_part_strip: Option<bool>,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub part_strip_mode: Option<String>,
}

impl Default for PanelChassis {
    fn default() -> Self {
        Self {
            columns: default_chassis_columns(),
            default_skin: None,
            show_part_strip: None,
            part_strip_mode: None,
        }
    }
}

#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
pub struct GridSpec {
    pub cols: u8,
    pub rows: u8,
}

#[derive(Debug, Clone, PartialEq, Serialize, Deserialize)]
pub struct SectionOrTabGroup {
    pub id: String,
    pub title: String,
    #[serde(rename = "type", default = "default_section_type")]
    pub section_type: String,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub col: Option<u8>,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub row: Option<u8>,
    #[serde(rename = "colSpan", default = "default_section_col_span")]
    pub col_span: u8,
    #[serde(rename = "rowSpan", default = "default_one_u8")]
    pub row_span: u8,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub accent: Option<String>,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub collapsible: Option<bool>,
    #[serde(rename = "visibleByDefault", default = "default_true")]
    pub visible_by_default: bool,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub grid: Option<GridSpec>,
    #[serde(default, skip_serializing_if = "Vec::is_empty")]
    pub controls: Vec<ControlSpec>,
    #[serde(default, skip_serializing_if = "Vec::is_empty")]
    pub tabs: Vec<TabSpec>,
}

#[derive(Debug, Clone, PartialEq, Serialize, Deserialize)]
pub struct TabSpec {
    pub id: String,
    pub label: String,
    #[serde(rename = "bindContext", default, skip_serializing_if = "Option::is_none")]
    pub bind_context: Option<serde_json::Value>,
    #[serde(default)]
    pub sections: Vec<SectionOrTabGroup>,
}

#[derive(Debug, Clone, PartialEq, Serialize, Deserialize)]
pub struct ControlSpec {
    #[serde(rename = "type")]
    pub control_type: String,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub id: Option<String>,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub param: Option<String>,
    #[serde(default, skip_serializing_if = "BTreeMap::is_empty")]
    pub params: BTreeMap<String, String>,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub style: Option<String>,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub mode: Option<String>,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub size: Option<String>,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub label: Option<String>,
    #[serde(rename = "subLabel", default, skip_serializing_if = "Option::is_none")]
    pub sub_label: Option<String>,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub role: Option<String>,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub col: Option<u8>,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub row: Option<u8>,
    #[serde(rename = "colSpan", default = "default_one_u8")]
    pub col_span: u8,
    #[serde(rename = "rowSpan", default = "default_one_u8")]
    pub row_span: u8,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub unit: Option<String>,
    #[serde(rename = "showValue", default, skip_serializing_if = "Option::is_none")]
    pub show_value: Option<bool>,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub ticks: Option<serde_json::Value>,
    #[serde(rename = "stopLabels", default, skip_serializing_if = "Vec::is_empty")]
    pub stop_labels: Vec<String>,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub orientation: Option<String>,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub lines: Option<u8>,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub digits: Option<u8>,
    // display
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub title: Option<String>,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub variant: Option<String>,
    // fader
    #[serde(rename = "capStyle", default, skip_serializing_if = "Option::is_none")]
    pub cap_style: Option<String>,
    // selector
    #[serde(default, skip_serializing_if = "Vec::is_empty")]
    pub options: Vec<String>,
    #[serde(rename = "iconSet", default, skip_serializing_if = "Vec::is_empty")]
    pub icon_set: Vec<String>,
    // toggle
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub positions: Option<u8>,
    #[serde(rename = "positionLabels", default, skip_serializing_if = "Vec::is_empty")]
    pub position_labels: Vec<String>,
    // button / led_indicator
    #[serde(rename = "ledColor", default, skip_serializing_if = "Option::is_none")]
    pub led_color: Option<String>,
    #[serde(rename = "activeValue", default, skip_serializing_if = "Option::is_none")]
    pub active_value: Option<serde_json::Value>,
    #[serde(rename = "inactiveValue", default, skip_serializing_if = "Option::is_none")]
    pub inactive_value: Option<serde_json::Value>,
    // framing
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub text: Option<String>,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub muted: Option<bool>,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub direction: Option<String>,
    #[serde(rename = "bindStatus", default, skip_serializing_if = "Option::is_none")]
    pub bind_status: Option<String>,
    // v1.5 wheel & patch_bay
    #[serde(rename = "springReturn", default, skip_serializing_if = "Option::is_none")]
    pub spring_return: Option<bool>,
    #[serde(rename = "paramY", default, skip_serializing_if = "Option::is_none")]
    pub param_y: Option<String>,
    #[serde(default, skip_serializing_if = "Vec::is_empty")]
    pub jacks: Vec<JackSpec>,
}

#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
pub struct JackSpec {
    pub id: String,
    pub label: String,
    pub kind: String,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub role: Option<String>,
}

fn default_ai_draft() -> String {
    "ai_draft".into()
}
fn default_chassis_columns() -> u8 {
    12
}
fn default_section_type() -> String {
    "section".into()
}
fn default_section_col_span() -> u8 {
    4
}
fn default_one_u8() -> u8 {
    1
}
fn default_true() -> bool {
    true
}

impl PanelSpec {
    /// Loads a `.panel.yaml` (or `.json`) file from disk.
    pub fn load_from_path(path: &Path) -> Result<Self, PanelError> {
        let text = std::fs::read_to_string(path).map_err(|source| PanelError::Io {
            path: path.display().to_string(),
            source,
        })?;
        Self::load_from_str(&text, &path.display().to_string())
    }

    /// Parses a panel spec from YAML or JSON text.
    pub fn load_from_str(text: &str, source_label: &str) -> Result<Self, PanelError> {
        let trimmed = text.trim_start();
        if trimmed.starts_with('{') {
            serde_json::from_str(text).map_err(|e| PanelError::Parse {
                path: source_label.to_string(),
                message: e.to_string(),
            })
        } else {
            yaml_serde::from_str(text).map_err(|e| PanelError::Parse {
                path: source_label.to_string(),
                message: e.to_string(),
            })
        }
    }

    /// Parses a panel spec directly from a YAML string.
    pub fn from_yaml_str(text: &str) -> Result<Self, PanelError> {
        Self::load_from_str(text, "<yaml>")
    }

    /// Serializes this panel spec to deterministic, key-ordered canonical YAML
    /// (inherently omitting internal `_source` / `_validation` metadata keys).
    pub fn to_canonical_yaml(&self) -> Result<String, PanelError> {
        yaml_serde::to_string(self).map_err(|e| PanelError::Parse {
            path: self.id.clone(),
            message: e.to_string(),
        })
    }
}

// ---------------------------------------------------------------------------
// Validation Report & Pure Validator
// ---------------------------------------------------------------------------

#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
pub struct PanelValidationIssue {
    pub code: String,
    pub path: String,
    pub message: String,
}

#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
pub struct PanelValidationReport {
    pub ok: bool,
    pub panel_id: String,
    pub profile_id: String,
    pub mapped_params: usize,
    pub total_params: usize,
    pub coverage_pct: u32,
    pub errors: Vec<PanelValidationIssue>,
    pub warnings: Vec<PanelValidationIssue>,
}

impl PanelValidationReport {
    fn error(&mut self, code: &str, path: impl Into<String>, message: impl Into<String>) {
        self.errors.push(PanelValidationIssue {
            code: code.to_string(),
            path: path.into(),
            message: message.into(),
        });
    }

    fn warn(&mut self, code: &str, path: impl Into<String>, message: impl Into<String>) {
        self.warnings.push(PanelValidationIssue {
            code: code.to_string(),
            path: path.into(),
            message: message.into(),
        });
    }
}

/// Pure validator for `patchscreen.panel/v1` specs against Contract A and an optional `Profile`.
pub fn validate_panel(panel: &PanelSpec, profile: Option<&Profile>) -> PanelValidationReport {
    let mut report = PanelValidationReport {
        ok: true,
        panel_id: panel.id.clone(),
        profile_id: panel.profile_id.clone(),
        mapped_params: 0,
        total_params: 0,
        coverage_pct: 0,
        errors: Vec::new(),
        warnings: Vec::new(),
    };

    // (a) Schema, top-level ID, verification, and chassis invariants.
    if panel.schema != PANEL_SCHEMA {
        report.error(
            "INVALID_SCHEMA",
            "schema",
            format!("expected schema '{PANEL_SCHEMA}', got '{}'", panel.schema),
        );
    }
    if !is_valid_panel_id(&panel.id) {
        report.error(
            "INVALID_ID",
            "id",
            format!(
                "invalid panel id '{}'; must be non-empty and match [a-z0-9._-]+",
                panel.id
            ),
        );
    }
    if panel.profile_id.trim().is_empty() {
        report.error("INVALID_ID", "profile_id", "profile_id must not be empty");
    }
    if panel.name.trim().is_empty() {
        report.error("MISSING_FIELD", "name", "panel name must not be empty");
    }
    if !ALLOWED_FIDELITIES.contains(&panel.verification.panel_fidelity.as_str()) {
        report.error(
            "UNKNOWN_STYLE",
            "verification.panel_fidelity",
            format!(
                "invalid panel_fidelity '{}'; allowed: {}",
                panel.verification.panel_fidelity,
                ALLOWED_FIDELITIES.join(", ")
            ),
        );
    }
    if !(1..=MAX_GRID_DIM).contains(&panel.chassis.columns) {
        report.error(
            "INVALID_GRID",
            "chassis.columns",
            format!(
                "chassis.columns {} must be within 1..={MAX_GRID_DIM}",
                panel.chassis.columns
            ),
        );
    }
    if let Some(skin) = &panel.chassis.default_skin
        && !ALLOWED_SKINS.contains(&skin.as_str())
    {
        report.error(
            "UNKNOWN_STYLE",
            "chassis.default_skin",
            format!(
                "invalid default_skin '{skin}'; allowed: {}",
                ALLOWED_SKINS.join(", ")
            ),
        );
    }
    if let Some(mode) = &panel.chassis.part_strip_mode
        && !ALLOWED_PART_STRIP_MODES.contains(&mode.as_str())
    {
        report.error(
            "UNKNOWN_STYLE",
            "chassis.part_strip_mode",
            format!(
                "invalid part_strip_mode '{mode}'; allowed: {}",
                ALLOWED_PART_STRIP_MODES.join(", ")
            ),
        );
    }
    if panel.sections.is_empty() {
        report.warn("EMPTY_PANEL", "sections", "panel defines no sections");
    }

    // (e) XSS / clean-room hygiene across ALL serialized string values.
    if let Ok(json_val) = serde_json::to_value(panel) {
        scan_hygiene(&json_val, "", &mut report);
    }

    // Prepare compiled profile parameter index for (c) referential integrity & (f) coverage.
    let valid_params: Option<BTreeSet<String>> = profile.map(|p| {
        if p.meta.id != panel.profile_id {
            report.error(
                "PROFILE_ID_MISMATCH",
                "profile_id",
                format!(
                    "panel targets profile_id '{}' but was validated against '{}'",
                    panel.profile_id, p.meta.id
                ),
            );
        }
        let compiled = p.to_compiled_schema();
        compiled.parameters.into_iter().map(|cp| cp.id).collect()
    });
    if let Some(ref set) = valid_params {
        report.total_params = set.len();
    } else {
        report.warn(
            "NO_PROFILE",
            "profile",
            "no profile provided; skipping parameter referential integrity check",
        );
    }

    let mut mapped_params = BTreeSet::new();
    let mut seen_section_ids = BTreeSet::new();

    // (d) Chassis-level section placement & collision check (for explicit col/row).
    check_sibling_section_collisions(&panel.sections, panel.chassis.columns, "sections", &mut report);

    for (sec_idx, sec) in panel.sections.iter().enumerate() {
        let sec_path = format!("sections[{sec_idx}]");
        if sec.id.trim().is_empty() {
            report.error("MISSING_FIELD", format!("{sec_path}.id"), "section id must not be empty");
        } else if !seen_section_ids.insert(sec.id.clone()) {
            report.error(
                "DUPLICATE_ID",
                format!("{sec_path}.id"),
                format!("duplicate section id '{}'", sec.id),
            );
        }
        if let Some(accent) = &sec.accent
            && !ALLOWED_ROLES.contains(&accent.as_str())
        {
            report.error(
                "UNKNOWN_STYLE",
                format!("{sec_path}.accent"),
                format!(
                    "invalid accent '{accent}'; allowed: {}",
                    ALLOWED_ROLES.join(", ")
                ),
            );
        }

        match sec.section_type.as_str() {
            "section" => {
                validate_section(
                    sec,
                    &sec_path,
                    valid_params.as_ref(),
                    &mut mapped_params,
                    &mut report,
                );
            }
            "tab_group" => {
                if sec.tabs.is_empty() {
                    report.error(
                        "MISSING_FIELD",
                        format!("{sec_path}.tabs"),
                        "tab_group must define at least one tab",
                    );
                }
                let mut seen_tab_ids = BTreeSet::new();
                for (tab_idx, tab) in sec.tabs.iter().enumerate() {
                    let tab_path = format!("{sec_path}.tabs[{tab_idx}]");
                    if tab.id.trim().is_empty() {
                        report.error(
                            "MISSING_FIELD",
                            format!("{tab_path}.id"),
                            "tab id must not be empty",
                        );
                    } else if !seen_tab_ids.insert(tab.id.clone()) {
                        report.error(
                            "DUPLICATE_ID",
                            format!("{tab_path}.id"),
                            format!("duplicate tab id '{}'", tab.id),
                        );
                    }
                    if tab.label.trim().is_empty() {
                        report.error(
                            "MISSING_FIELD",
                            format!("{tab_path}.label"),
                            "tab label must not be empty",
                        );
                    }
                    let tab_cols = panel.chassis.columns;
                    check_sibling_section_collisions(
                        &tab.sections,
                        tab_cols,
                        &format!("{tab_path}.sections"),
                        &mut report,
                    );
                    for (inner_idx, inner) in tab.sections.iter().enumerate() {
                        let inner_path = format!("{tab_path}.sections[{inner_idx}]");
                        if inner.section_type != "section" {
                            report.error(
                                "UNKNOWN_TYPE",
                                format!("{inner_path}.type"),
                                format!(
                                    "nested section inside tab must be type 'section', got '{}'",
                                    inner.section_type
                                ),
                            );
                            continue;
                        }
                        if inner.id.trim().is_empty() {
                            report.error(
                                "MISSING_FIELD",
                                format!("{inner_path}.id"),
                                "section id must not be empty",
                            );
                        } else if !seen_section_ids.insert(inner.id.clone()) {
                            report.error(
                                "DUPLICATE_ID",
                                format!("{inner_path}.id"),
                                format!("duplicate section id '{}'", inner.id),
                            );
                        }
                        if let Some(accent) = &inner.accent
                            && !ALLOWED_ROLES.contains(&accent.as_str())
                        {
                            report.error(
                                "UNKNOWN_STYLE",
                                format!("{inner_path}.accent"),
                                format!(
                                    "invalid accent '{accent}'; allowed: {}",
                                    ALLOWED_ROLES.join(", ")
                                ),
                            );
                        }
                        validate_section(
                            inner,
                            &inner_path,
                            valid_params.as_ref(),
                            &mut mapped_params,
                            &mut report,
                        );
                    }
                }
            }
            other => {
                report.error(
                    "UNKNOWN_TYPE",
                    format!("{sec_path}.type"),
                    format!("unknown section type '{other}'; allowed: section, tab_group"),
                );
            }
        }
    }

    report.mapped_params = mapped_params.len();
    if report.total_params > 0 {
        report.coverage_pct = ((report.mapped_params as u64 * 100) / report.total_params as u64) as u32;
        if report.mapped_params < report.total_params {
            report.warn(
                "PARTIAL_COVERAGE",
                "sections",
                format!(
                    "panel maps {}/{} profile parameters ({}%)",
                    report.mapped_params, report.total_params, report.coverage_pct
                ),
            );
        }
    }
    report.ok = report.errors.is_empty();
    report
}

fn is_valid_panel_id(id: &str) -> bool {
    !id.is_empty()
        && id
            .bytes()
            .all(|b| b.is_ascii_lowercase() || b.is_ascii_digit() || matches!(b, b'.' | b'_' | b'-'))
}

fn scan_hygiene(val: &serde_json::Value, path: &str, report: &mut PanelValidationReport) {
    match val {
        serde_json::Value::String(s) => {
            let lower = s.to_ascii_lowercase();
            for pat in FORBIDDEN_SUBSTRINGS {
                if lower.contains(pat) {
                    report.error(
                        "HYGIENE_VIOLATION",
                        if path.is_empty() { "$" } else { path },
                        format!("forbidden substring '{pat}' found in string value"),
                    );
                }
            }
        }
        serde_json::Value::Array(arr) => {
            for (i, item) in arr.iter().enumerate() {
                let next = format!("{path}[{i}]");
                scan_hygiene(item, &next, report);
            }
        }
        serde_json::Value::Object(map) => {
            for (k, v) in map {
                let lower_k = k.to_ascii_lowercase();
                for pat in FORBIDDEN_SUBSTRINGS {
                    if lower_k.contains(pat) {
                        report.error(
                            "HYGIENE_VIOLATION",
                            if path.is_empty() {
                                k.clone()
                            } else {
                                format!("{path}.{k}")
                            },
                            format!("forbidden substring '{pat}' found in object key"),
                        );
                    }
                }
                let next = if path.is_empty() {
                    k.clone()
                } else {
                    format!("{path}.{k}")
                };
                scan_hygiene(v, &next, report);
            }
        }
        _ => {}
    }
}

fn check_sibling_section_collisions(
    sections: &[SectionOrTabGroup],
    container_cols: u8,
    base_path: &str,
    report: &mut PanelValidationReport,
) {
    struct PlacedSection {
        label: String,
        x0: u16,
        y0: u16,
        x1: u16, // exclusive
        y1: u16, // exclusive
    }
    let mut placed: Vec<PlacedSection> = Vec::new();
    let cols = container_cols.max(1) as u16;

    for (idx, sec) in sections.iter().enumerate() {
        let spath = format!("{base_path}[{idx}]");
        if sec.col_span < 1 || sec.col_span > container_cols.max(1) {
            report.error(
                "INVALID_GRID",
                format!("{spath}.colSpan"),
                format!(
                    "section '{}' colSpan {} must be within 1..={}",
                    sec.id, sec.col_span, container_cols
                ),
            );
        }
        if sec.row_span < 1 {
            report.error(
                "INVALID_GRID",
                format!("{spath}.rowSpan"),
                format!("section '{}' rowSpan must be >= 1", sec.id),
            );
        }
        if let Some(c) = sec.col
            && (c < 1 || (c as u16 - 1 + sec.col_span as u16) > cols)
        {
            report.error(
                "GRID_OUT_OF_BOUNDS",
                format!("{spath}.col"),
                format!(
                    "section '{}' (col={c}, colSpan={}) exceeds chassis columns {cols}",
                    sec.id, sec.col_span
                ),
            );
            continue;
        }
        if let Some(r) = sec.row
            && r < 1
        {
            report.error(
                "GRID_OUT_OF_BOUNDS",
                format!("{spath}.row"),
                format!("section '{}' row must be >= 1", sec.id),
            );
            continue;
        }
        if let (Some(c), Some(r)) = (sec.col, sec.row) {
            let x0 = (c - 1) as u16;
            let y0 = (r - 1) as u16;
            let x1 = x0 + sec.col_span.max(1) as u16;
            let y1 = y0 + sec.row_span.max(1) as u16;
            for prev in &placed {
                let overlaps = x0 < prev.x1 && x1 > prev.x0 && y0 < prev.y1 && y1 > prev.y0;
                if overlaps {
                    report.error(
                        "GRID_OVERLAP",
                        format!("{spath}.col"),
                        format!(
                            "section '{}' overlaps section '{}' at chassis col={c} row={r}",
                            sec.id, prev.label
                        ),
                    );
                }
            }
            placed.push(PlacedSection {
                label: sec.id.clone(),
                x0,
                y0,
                x1,
                y1,
            });
        }
    }
}

fn validate_section(
    sec: &SectionOrTabGroup,
    sec_path: &str,
    valid_params: Option<&BTreeSet<String>>,
    mapped_params: &mut BTreeSet<String>,
    report: &mut PanelValidationReport,
) {
    let grid = match &sec.grid {
        Some(g) => g,
        None => {
            report.error(
                "MISSING_FIELD",
                format!("{sec_path}.grid"),
                format!("section '{}' must specify grid {{ cols, rows }}", sec.id),
            );
            return;
        }
    };
    if !(1..=MAX_GRID_DIM).contains(&grid.cols) || !(1..=MAX_GRID_DIM).contains(&grid.rows) {
        report.error(
            "INVALID_GRID",
            format!("{sec_path}.grid"),
            format!(
                "section '{}' grid {}x{} dimensions must be within 1..={MAX_GRID_DIM}",
                sec.id, grid.cols, grid.rows
            ),
        );
        return;
    }

    // Validate control whitelists & param referential integrity first.
    for (ctrl_idx, ctrl) in sec.controls.iter().enumerate() {
        let cpath = format!("{sec_path}.controls[{ctrl_idx}]");
        validate_control(ctrl, &cpath, valid_params, mapped_params, report);
    }

    // 2D grid bounds & collision detection with auto-placement for controls missing col/row.
    let cols = grid.cols as usize;
    let rows = grid.rows as usize;
    let mut occupied: Vec<Vec<Option<String>>> = vec![vec![None; cols]; rows];

    // Pass 1: explicit col AND row controls.
    for (ctrl_idx, ctrl) in sec.controls.iter().enumerate() {
        let cpath = format!("{sec_path}.controls[{ctrl_idx}]");
        let label = ctrl_display_name(ctrl, ctrl_idx);
        if ctrl.col_span < 1 || ctrl.row_span < 1 {
            report.error(
                "INVALID_GRID",
                format!("{cpath}.colSpan"),
                format!(
                    "control '{label}' span {}x{} must be >= 1x1",
                    ctrl.col_span, ctrl.row_span
                ),
            );
            continue;
        }
        let (Some(c), Some(r)) = (ctrl.col, ctrl.row) else {
            continue;
        };
        if c < 1 || r < 1 {
            report.error(
                "GRID_OUT_OF_BOUNDS",
                &cpath,
                format!("control '{label}' col={c} row={r} must be >= 1"),
            );
            continue;
        }
        let x0 = (c - 1) as usize;
        let y0 = (r - 1) as usize;
        let w = ctrl.col_span as usize;
        let h = ctrl.row_span as usize;
        if x0 + w > cols || y0 + h > rows {
            report.error(
                "GRID_OUT_OF_BOUNDS",
                &cpath,
                format!(
                    "control '{label}' at col={c}, row={r}, span={w}x{h} exceeds section '{}' grid {cols}x{rows}",
                    sec.id
                ),
            );
            continue;
        }
        let mut collided_with: Option<String> = None;
        for row_cells in &occupied[y0..y0 + h] {
            if let Some(existing) = row_cells[x0..x0 + w].iter().flatten().next() {
                collided_with = Some(existing.clone());
                break;
            }
        }
        if let Some(other) = collided_with {
            report.error(
                "GRID_OVERLAP",
                &cpath,
                format!(
                    "control '{label}' at col={c}, row={r}, span={w}x{h} overlaps '{other}' in section '{}'",
                    sec.id
                ),
            );
        } else {
            for row_cells in &mut occupied[y0..y0 + h] {
                for cell in &mut row_cells[x0..x0 + w] {
                    *cell = Some(label.clone());
                }
            }
        }
    }

    // Pass 2: auto-place controls missing col and/or row into first free slot.
    for (ctrl_idx, ctrl) in sec.controls.iter().enumerate() {
        if ctrl.col.is_some() && ctrl.row.is_some() {
            continue;
        }
        let cpath = format!("{sec_path}.controls[{ctrl_idx}]");
        let label = ctrl_display_name(ctrl, ctrl_idx);
        let w = ctrl.col_span.max(1) as usize;
        let h = ctrl.row_span.max(1) as usize;
        if w > cols || h > rows {
            report.error(
                "GRID_OUT_OF_BOUNDS",
                &cpath,
                format!(
                    "control '{label}' span={w}x{h} exceeds section '{}' grid {cols}x{rows}",
                    sec.id
                ),
            );
            continue;
        }

        // Honor partially specified col or row if present.
        if let Some(c) = ctrl.col
            && (c < 1 || (c - 1) as usize + w > cols)
        {
            report.error(
                "GRID_OUT_OF_BOUNDS",
                &cpath,
                format!(
                    "control '{label}' col={c} with colSpan={w} exceeds section '{}' width {cols}",
                    sec.id
                ),
            );
            continue;
        }
        if let Some(r) = ctrl.row
            && (r < 1 || (r - 1) as usize + h > rows)
        {
            report.error(
                "GRID_OUT_OF_BOUNDS",
                &cpath,
                format!(
                    "control '{label}' row={r} with rowSpan={h} exceeds section '{}' height {rows}",
                    sec.id
                ),
            );
            continue;
        }

        let r_start = ctrl.row.map(|r| (r - 1) as usize).unwrap_or(0);
        let r_end = ctrl
            .row
            .map(|r| (r - 1) as usize)
            .unwrap_or(rows - h);
        let c_start = ctrl.col.map(|c| (c - 1) as usize).unwrap_or(0);
        let c_end = ctrl
            .col
            .map(|c| (c - 1) as usize)
            .unwrap_or(cols - w);

        let mut placed = false;
        'scan: for y0 in r_start..=r_end {
            for x0 in c_start..=c_end {
                let free = occupied[y0..y0 + h]
                    .iter()
                    .all(|row_cells| row_cells[x0..x0 + w].iter().all(Option::is_none));
                if free {
                    for row_cells in &mut occupied[y0..y0 + h] {
                        for cell in &mut row_cells[x0..x0 + w] {
                            *cell = Some(label.clone());
                        }
                    }
                    placed = true;
                    break 'scan;
                }
            }
        }
        if !placed {
            report.error(
                "GRID_OUT_OF_BOUNDS",
                &cpath,
                format!(
                    "no free {w}x{h} slot for auto-placed control '{label}' in section '{}' ({cols}x{rows})",
                    sec.id
                ),
            );
        }
    }
}

fn ctrl_display_name(ctrl: &ControlSpec, idx: usize) -> String {
    if let Some(id) = &ctrl.id
        && !id.is_empty()
    {
        return id.clone();
    }
    if let Some(p) = &ctrl.param
        && !p.is_empty()
    {
        return p.clone();
    }
    if let Some(lbl) = &ctrl.label
        && !lbl.is_empty()
    {
        return lbl.clone();
    }
    format!("{}#{idx}", ctrl.control_type)
}

fn check_whitelist(
    value: Option<&str>,
    allowed: &[&str],
    field_path: String,
    report: &mut PanelValidationReport,
) {
    if let Some(v) = value
        && !allowed.contains(&v)
    {
        report.error(
            "UNKNOWN_STYLE",
            field_path,
            format!("invalid value '{v}'; allowed: {}", allowed.join(", ")),
        );
    }
}

fn check_param_ref(
    param_id: &str,
    field_path: &str,
    allow_meta: bool,
    valid_params: Option<&BTreeSet<String>>,
    mapped_params: &mut BTreeSet<String>,
    report: &mut PanelValidationReport,
) {
    if param_id.trim().is_empty() {
        report.error("PARAM_NOT_FOUND", field_path, "param must not be empty");
        return;
    }
    if allow_meta && RESERVED_META_PARAMS.contains(&param_id) {
        return;
    }
    if let Some(set) = valid_params {
        if set.contains(param_id) {
            mapped_params.insert(param_id.to_string());
        } else {
            report.error(
                "PARAM_NOT_FOUND",
                field_path,
                format!(
                    "parameter '{param_id}' does not exist in profile '{}'",
                    report.profile_id
                ),
            );
        }
    } else {
        mapped_params.insert(param_id.to_string());
    }
}

fn validate_control(
    ctrl: &ControlSpec,
    cpath: &str,
    valid_params: Option<&BTreeSet<String>>,
    mapped_params: &mut BTreeSet<String>,
    report: &mut PanelValidationReport,
) {
    // Shared optional field whitelists
    check_whitelist(
        ctrl.role.as_deref(),
        ALLOWED_ROLES,
        format!("{cpath}.role"),
        report,
    );
    check_whitelist(
        ctrl.orientation.as_deref(),
        ALLOWED_ORIENTATIONS,
        format!("{cpath}.orientation"),
        report,
    );
    check_whitelist(
        ctrl.led_color.as_deref(),
        ALLOWED_LED_COLORS,
        format!("{cpath}.ledColor"),
        report,
    );
    check_whitelist(
        ctrl.cap_style.as_deref(),
        ALLOWED_CAP_STYLES,
        format!("{cpath}.capStyle"),
        report,
    );
    check_whitelist(
        ctrl.bind_status.as_deref(),
        ALLOWED_BIND_STATUSES,
        format!("{cpath}.bindStatus"),
        report,
    );
    check_whitelist(
        ctrl.direction.as_deref(),
        ALLOWED_DIRECTIONS,
        format!("{cpath}.direction"),
        report,
    );

    let require_param = |report: &mut PanelValidationReport, mapped: &mut BTreeSet<String>| {
        match ctrl.param.as_deref() {
            Some(p) => check_param_ref(
                p,
                &format!("{cpath}.param"),
                false,
                valid_params,
                mapped,
                report,
            ),
            None => report.error(
                "MISSING_FIELD",
                format!("{cpath}.param"),
                format!("control type '{}' requires 'param'", ctrl.control_type),
            ),
        }
    };

    match ctrl.control_type.as_str() {
        "knob" => {
            check_whitelist(
                ctrl.style.as_deref(),
                KNOB_STYLES,
                format!("{cpath}.style"),
                report,
            );
            check_whitelist(
                ctrl.mode.as_deref(),
                KNOB_MODES,
                format!("{cpath}.mode"),
                report,
            );
            check_whitelist(
                ctrl.size.as_deref(),
                KNOB_SIZES,
                format!("{cpath}.size"),
                report,
            );
            require_param(report, mapped_params);
        }
        "fader" => {
            check_whitelist(
                ctrl.style.as_deref(),
                FADER_STYLES,
                format!("{cpath}.style"),
                report,
            );
            check_whitelist(
                ctrl.mode.as_deref(),
                FADER_MODES,
                format!("{cpath}.mode"),
                report,
            );
            require_param(report, mapped_params);
        }
        "selector" => {
            check_whitelist(
                ctrl.style.as_deref(),
                SELECTOR_STYLES,
                format!("{cpath}.style"),
                report,
            );
            for (i, icon) in ctrl.icon_set.iter().enumerate() {
                if !ALLOWED_ICON_IDS.contains(&icon.as_str()) {
                    report.error(
                        "UNKNOWN_STYLE",
                        format!("{cpath}.iconSet[{i}]"),
                        format!(
                            "unknown icon id '{icon}'; allowed: {}",
                            ALLOWED_ICON_IDS.join(", ")
                        ),
                    );
                }
            }
            require_param(report, mapped_params);
        }
        "toggle" => {
            check_whitelist(
                ctrl.style.as_deref(),
                TOGGLE_STYLES,
                format!("{cpath}.style"),
                report,
            );
            if let Some(pos) = ctrl.positions
                && pos != 2
                && pos != 3
            {
                report.error(
                    "UNKNOWN_STYLE",
                    format!("{cpath}.positions"),
                    format!("toggle positions must be 2 or 3, got {pos}"),
                );
            }
            require_param(report, mapped_params);
        }
        "button" => {
            check_whitelist(
                ctrl.style.as_deref(),
                BUTTON_STYLES,
                format!("{cpath}.style"),
                report,
            );
            require_param(report, mapped_params);
        }
        "display" => {
            check_whitelist(
                ctrl.style.as_deref(),
                DISPLAY_STYLES,
                format!("{cpath}.style"),
                report,
            );
            if let Some(p) = ctrl.param.as_deref() {
                check_param_ref(
                    p,
                    &format!("{cpath}.param"),
                    true,
                    valid_params,
                    mapped_params,
                    report,
                );
            }
            for (role_key, param_id) in &ctrl.params {
                check_param_ref(
                    param_id,
                    &format!("{cpath}.params.{role_key}"),
                    true,
                    valid_params,
                    mapped_params,
                    report,
                );
            }
        }
        "divider" => {
            check_whitelist(
                ctrl.style.as_deref(),
                DIVIDER_STYLES,
                format!("{cpath}.style"),
                report,
            );
        }
        "spacer" => {
            check_whitelist(
                ctrl.style.as_deref(),
                SPACER_STYLES,
                format!("{cpath}.style"),
                report,
            );
        }
        "silkscreen_label" => {
            check_whitelist(
                ctrl.style.as_deref(),
                SILKSCREEN_STYLES,
                format!("{cpath}.style"),
                report,
            );
        }
        "signal_arrow" => {
            check_whitelist(
                ctrl.style.as_deref(),
                SIGNAL_ARROW_STYLES,
                format!("{cpath}.style"),
                report,
            );
        }
        "led_indicator" => {
            check_whitelist(
                ctrl.style.as_deref(),
                LED_INDICATOR_STYLES,
                format!("{cpath}.style"),
                report,
            );
        }
        "wheel" => {
            let style = ctrl.style.as_deref().unwrap_or("pitch_wheel");
            check_whitelist(
                ctrl.style.as_deref(),
                WHEEL_STYLES,
                format!("{cpath}.style"),
                report,
            );
            check_whitelist(
                ctrl.mode.as_deref(),
                WHEEL_MODES,
                format!("{cpath}.mode"),
                report,
            );
            if style == "xy_pad" || style == "joystick" {
                let has_param = ctrl.param.as_deref().is_some_and(|p| !p.trim().is_empty());
                let has_params_map = !ctrl.params.is_empty();
                if !has_param && !has_params_map {
                    report.error(
                        "MISSING_FIELD",
                        format!("{cpath}.param"),
                        format!(
                            "wheel style '{style}' requires either 'param' (+ optional 'paramY') or non-empty 'params' map"
                        ),
                    );
                }
                if let Some(p) = ctrl.param.as_deref() {
                    check_param_ref(
                        p,
                        &format!("{cpath}.param"),
                        false,
                        valid_params,
                        mapped_params,
                        report,
                    );
                }
                if let Some(py) = ctrl.param_y.as_deref() {
                    check_param_ref(
                        py,
                        &format!("{cpath}.paramY"),
                        false,
                        valid_params,
                        mapped_params,
                        report,
                    );
                }
                for (role_key, param_id) in &ctrl.params {
                    check_param_ref(
                        param_id,
                        &format!("{cpath}.params.{role_key}"),
                        false,
                        valid_params,
                        mapped_params,
                        report,
                    );
                }
            } else {
                require_param(report, mapped_params);
                if let Some(py) = ctrl.param_y.as_deref() {
                    check_param_ref(
                        py,
                        &format!("{cpath}.paramY"),
                        false,
                        valid_params,
                        mapped_params,
                        report,
                    );
                }
                for (role_key, param_id) in &ctrl.params {
                    check_param_ref(
                        param_id,
                        &format!("{cpath}.params.{role_key}"),
                        false,
                        valid_params,
                        mapped_params,
                        report,
                    );
                }
            }
        }
        "patch_bay" => {
            check_whitelist(
                ctrl.style.as_deref(),
                PATCH_BAY_STYLES,
                format!("{cpath}.style"),
                report,
            );
            if let Some(p) = ctrl.param.as_deref() {
                check_param_ref(
                    p,
                    &format!("{cpath}.param"),
                    false,
                    valid_params,
                    mapped_params,
                    report,
                );
            }
            for (role_key, param_id) in &ctrl.params {
                check_param_ref(
                    param_id,
                    &format!("{cpath}.params.{role_key}"),
                    false,
                    valid_params,
                    mapped_params,
                    report,
                );
            }
            for (j_idx, jack) in ctrl.jacks.iter().enumerate() {
                let jpath = format!("{cpath}.jacks[{j_idx}]");
                if jack.id.trim().is_empty() {
                    report.error(
                        "MISSING_FIELD",
                        format!("{jpath}.id"),
                        "jack id must not be empty",
                    );
                }
                if jack.label.trim().is_empty() {
                    report.error(
                        "MISSING_FIELD",
                        format!("{jpath}.label"),
                        "jack label must not be empty",
                    );
                }
                if !JACK_KINDS.contains(&jack.kind.as_str()) {
                    report.error(
                        "UNKNOWN_STYLE",
                        format!("{jpath}.kind"),
                        format!(
                            "invalid jack kind '{}'; allowed: {}",
                            jack.kind,
                            JACK_KINDS.join(", ")
                        ),
                    );
                }
                check_whitelist(
                    jack.role.as_deref(),
                    ALLOWED_ROLES,
                    format!("{jpath}.role"),
                    report,
                );
            }
        }
        other => {
            report.error(
                "UNKNOWN_TYPE",
                format!("{cpath}.type"),
                format!(
                    "unknown control type '{other}'; allowed: knob, fader, selector, toggle, button, display, wheel, patch_bay, divider, spacer, silkscreen_label, signal_arrow, led_indicator"
                ),
            );
        }
    }
}

// ---------------------------------------------------------------------------
// Unit Tests
// ---------------------------------------------------------------------------

#[cfg(test)]
mod tests {
    use super::*;

    fn test_profile() -> Profile {
        let yaml = r#"
schema: patchscreen.profile/v0.1
meta:
  id: test.mini
  manufacturer: Test
  model: Mini
  family: va
  profile_version: 0.1.0
  license: MIT OR Apache-2.0
  rom_disclaimer: "test fixture"
capabilities:
  two_way: false
  multitimbral_parts: 1
  edit_buffer_mode: live_ram
  sysex_device_id: { min: 0, max: 126, default: 0 }
  batch_edit: { enabled: false, max_pairs_playing: 1, max_pairs_idle: 1, spec_hard_max_pairs: 1 }
  packet_delay_ms: { min: 0, max: 500, default: 0, safe_fallback: 20 }
addressing:
  strategy: single_part
  part_base_offset: 1
codecs:
  cc_edit:
    kind: midi_cc
    frame: [0xB0, "$cc", "$val"]
semantic_blocks:
  - { id: osc, type: osc, label: "Osc" }
  - { id: filter, type: filter, label: "Filter" }
  - { id: env, type: env, label: "Env" }
parameters:
  - { id: osc1.wave, index: 0, block: osc, label: "Wave", value_type: enum, range: [0, 3], default: 0, enum_values: [Saw, Sqr, Tri, Sin], codec_ref: cc_edit, fast_path_cc: 77, automatable_priority: 1 }
  - { id: filter.cutoff, index: 1, block: filter, label: "Cutoff", value_type: int, range: [0, 127], default: 80, codec_ref: cc_edit, fast_path_cc: 74, automatable_priority: 1 }
  - { id: filter.res, index: 2, block: filter, label: "Res", value_type: int, range: [0, 127], default: 20, codec_ref: cc_edit, fast_path_cc: 71, automatable_priority: 1 }
  - { id: env.attack, index: 3, block: env, label: "Attack", value_type: int, range: [0, 127], default: 5, codec_ref: cc_edit, fast_path_cc: 73, automatable_priority: 1 }
  - { id: fx.bypass, index: 4, block: filter, label: "Bypass", value_type: bool, range: [0, 1], default: false, codec_ref: cc_edit, fast_path_cc: 91, automatable_priority: 0 }
golden_tests: []
"#;
        Profile::load_from_str(yaml, None).expect("test profile must load")
    }

    fn valid_panel_yaml() -> &'static str {
        r#"
schema: patchscreen.panel/v1
id: official.test_mini.hardware
profile_id: test.mini
name: Test Mini Panel
description: Clean-room panel fixture
author: patchscreen
verification:
  panel_fidelity: visual_verified
  notes: "Unit test fixture"
chassis:
  columns: 12
  default_skin: hardware
  show_part_strip: true
  part_strip_mode: compact
sections:
  - id: osc_filter
    title: Osc & Filter
    col: 1
    row: 1
    colSpan: 6
    rowSpan: 1
    accent: tone
    grid: { cols: 4, rows: 2 }
    controls:
      - type: selector
        style: led_cycle
        param: osc1.wave
        iconSet: [wave_saw, wave_sqr, wave_tri, wave_sin]
        col: 1
        row: 1
      - type: knob
        style: pointer
        mode: unipolar
        size: lg
        param: filter.cutoff
        role: tone
        col: 2
        row: 1
      - type: knob
        style: miniknob
        mode: bipolar
        size: sm
        param: filter.res
        col: 3
        row: 1
      - type: toggle
        style: bat_vertical
        positions: 2
        param: fx.bypass
        col: 4
        row: 1
      - type: silkscreen_label
        style: header
        text: "SIGNAL"
        muted: true
      - type: signal_arrow
        style: inline
        direction: right
      - type: led_indicator
        style: jewel
        label: "LIVE"
        ledColor: green
        bindStatus: online
      - type: fader
        style: vertical
        capStyle: led_slit
        param: env.attack
  - id: oled_tabs
    title: OLED
    type: tab_group
    col: 7
    row: 1
    colSpan: 6
    rowSpan: 1
    tabs:
      - id: main
        label: Main
        bindContext: "layer:1"
        sections:
          - id: oled_main
            title: Display
            grid: { cols: 2, rows: 2 }
            controls:
              - type: display
                style: lcd_2line
                colSpan: 2
                params:
                  title: meta.patch_name
                  readout: meta.active_param_readout
              - type: display
                style: curve_filter
                params:
                  cutoff: filter.cutoff
                  res: filter.res
              - type: display
                style: mod_matrix
                params:
                  routes: meta.mod_routes
"#
    }

    #[test]
    fn valid_panel_passes_and_reports_full_coverage() {
        let profile = test_profile();
        let panel = PanelSpec::load_from_str(valid_panel_yaml(), "test.panel.yaml").unwrap();
        let report = validate_panel(&panel, Some(&profile));
        assert!(report.ok, "unexpected errors: {:?}", report.errors);
        assert_eq!(report.mapped_params, 5);
        assert_eq!(report.total_params, 5);
        assert_eq!(report.coverage_pct, 100);
        // JSON round-trip preserves exact Contract A field names
        let json = serde_json::to_string(&panel).unwrap();
        assert!(json.contains("\"colSpan\""));
        assert!(json.contains("\"iconSet\""));
        assert!(json.contains("\"bindStatus\""));
        let back: PanelSpec = serde_json::from_str(&json).unwrap();
        assert_eq!(back, panel);
    }

    #[test]
    fn rejects_bad_schema_and_chassis_dims() {
        let profile = test_profile();
        let mut panel = PanelSpec::load_from_str(valid_panel_yaml(), "test.panel.yaml").unwrap();
        panel.schema = "patchscreen.panel/v99".into();
        panel.chassis.columns = 25;
        let report = validate_panel(&panel, Some(&profile));
        assert!(!report.ok);
        assert!(report.errors.iter().any(|e| e.code == "INVALID_SCHEMA"));
        assert!(report.errors.iter().any(|e| e.code == "INVALID_GRID"));
    }

    #[test]
    fn rejects_unknown_style_type_and_icon_id() {
        let profile = test_profile();
        let mut panel = PanelSpec::load_from_str(valid_panel_yaml(), "test.panel.yaml").unwrap();
        panel.sections[0].controls[0].icon_set.push("wave_bad".into());
        panel.sections[0].controls[1].style = Some("neon_wobble".into());
        panel.sections[0].controls[2].control_type = "thermometer".into();
        let report = validate_panel(&panel, Some(&profile));
        assert!(!report.ok);
        assert!(report.errors.iter().any(|e| e.code == "UNKNOWN_STYLE" && e.message.contains("wave_bad")));
        assert!(report.errors.iter().any(|e| e.code == "UNKNOWN_STYLE" && e.message.contains("neon_wobble")));
        assert!(report.errors.iter().any(|e| e.code == "UNKNOWN_TYPE" && e.message.contains("thermometer")));
    }

    #[test]
    fn rejects_missing_param_in_control_and_display() {
        let profile = test_profile();
        let mut panel = PanelSpec::load_from_str(valid_panel_yaml(), "test.panel.yaml").unwrap();
        panel.sections[0].controls[1].param = Some("filter.nonexistent".into());
        panel.sections[1].tabs[0].sections[0].controls[0]
            .params
            .insert("bad".into(), "meta.evil".into());
        let report = validate_panel(&panel, Some(&profile));
        assert!(!report.ok);
        assert!(report.errors.iter().any(|e| e.code == "PARAM_NOT_FOUND" && e.message.contains("filter.nonexistent")));
        assert!(report.errors.iter().any(|e| e.code == "PARAM_NOT_FOUND" && e.message.contains("meta.evil")));
    }

    #[test]
    fn detects_control_grid_overlap_and_out_of_bounds() {
        let profile = test_profile();
        let mut panel = PanelSpec::load_from_str(valid_panel_yaml(), "test.panel.yaml").unwrap();
        // Overlap cutoff (col 2, row 1) with selector (col 1..=2, row 1)
        panel.sections[0].controls[0].col_span = 2;
        // Out of bounds toggle (col 4, row 1, colSpan 2 > 4)
        panel.sections[0].controls[3].col_span = 2;
        let report = validate_panel(&panel, Some(&profile));
        assert!(!report.ok);
        assert!(report.errors.iter().any(|e| e.code == "GRID_OVERLAP"));
        assert!(report.errors.iter().any(|e| e.code == "GRID_OUT_OF_BOUNDS"));
    }

    #[test]
    fn detects_chassis_section_overlap() {
        let profile = test_profile();
        let mut panel = PanelSpec::load_from_str(valid_panel_yaml(), "test.panel.yaml").unwrap();
        panel.sections[1].col = Some(6); // overlaps section 0 (col 1..=6)
        let report = validate_panel(&panel, Some(&profile));
        assert!(!report.ok);
        assert!(report.errors.iter().any(|e| e.code == "GRID_OVERLAP" && e.path.starts_with("sections[1]")));
    }

    #[test]
    fn rejects_xss_and_external_urls() {
        let profile = test_profile();
        let mut panel = PanelSpec::load_from_str(valid_panel_yaml(), "test.panel.yaml").unwrap();
        panel.description = "Evil <script>alert(1)</script>".into();
        panel.sections[0].controls[4].text = Some("https://example.com/bg.png".into());
        panel.sections[0].title = "<svg onload=alert(1)>".into();
        let report = validate_panel(&panel, Some(&profile));
        assert!(!report.ok);
        let hygiene_count = report
            .errors
            .iter()
            .filter(|e| e.code == "HYGIENE_VIOLATION")
            .count();
        assert!(hygiene_count >= 3, "expected >=3 hygiene errors, got {:?}", report.errors);
    }

    #[test]
    fn rejects_icon_count_and_enforces_exact_14_icons() {
        assert_eq!(ALLOWED_ICON_IDS.len(), 14);
        assert!(ALLOWED_ICON_IDS.contains(&"wave_saw"));
        assert!(ALLOWED_ICON_IDS.contains(&"flt_hpf"));
    }

    #[test]
    fn validates_v15_wheel_and_patch_bay_controls() {
        let profile = test_profile();
        let yaml = r#"
schema: patchscreen.panel/v1
id: test.v15_controls
profile_id: test.mini
name: V1.5 Wheel & Patch Bay
verification:
  panel_fidelity: ai_draft
chassis:
  columns: 12
sections:
  - id: perf
    title: Performance
    col: 1
    row: 1
    colSpan: 12
    grid: { cols: 4, rows: 2 }
    controls:
      - type: wheel
        style: pitch_wheel
        mode: bipolar
        springReturn: true
        param: filter.cutoff
      - type: wheel
        style: mod_wheel
        mode: unipolar
        springReturn: false
        param: filter.res
      - type: wheel
        style: xy_pad
        param: filter.cutoff
        paramY: filter.res
      - type: wheel
        style: joystick
        params:
          x: filter.cutoff
          y: env.attack
      - type: patch_bay
        style: jack_grid
        colSpan: 2
        params:
          mod_in: filter.res
        jacks:
          - { id: cv_in, label: "CV IN", kind: in, role: mod }
          - { id: audio_out, label: "OUT", kind: out, role: tone }
      - type: patch_bay
        style: virtual_cords
        colSpan: 2
"#;
        let panel = PanelSpec::from_yaml_str(yaml).expect("v1.5 YAML parses");
        let report = validate_panel(&panel, Some(&profile));
        assert!(report.ok, "unexpected errors: {:?}", report.errors);

        // Canonical YAML round-trip produces identical PanelSpec and stays valid.
        let canon1 = panel.to_canonical_yaml().unwrap();
        let reparsed = PanelSpec::from_yaml_str(&canon1).unwrap();
        assert_eq!(reparsed, panel);
        assert_eq!(reparsed.to_canonical_yaml().unwrap(), canon1);
        assert!(validate_panel(&reparsed, Some(&profile)).ok);

        // Negative cases: missing param on mod_wheel, empty xy_pad, invalid jack kind, XSS in jack label, bad paramY.
        let mut bad = panel.clone();
        bad.sections[0].controls[1].param = None;
        bad.sections[0].controls[2].param = None;
        bad.sections[0].controls[2].param_y = None;
        bad.sections[0].controls[3]
            .params
            .insert("y".into(), "env.missing".into());
        bad.sections[0].controls[4].jacks[0].kind = "bi".into();
        bad.sections[0].controls[4].jacks[1].label = "<script>x</script>".into();
        bad.sections[0].controls[4].jacks[1].role = Some("neon".into());
        let bad_report = validate_panel(&bad, Some(&profile));
        assert!(!bad_report.ok);
        assert!(bad_report.errors.iter().any(|e| e.code == "MISSING_FIELD" && e.path.contains("controls[1]")));
        assert!(bad_report.errors.iter().any(|e| e.code == "MISSING_FIELD" && e.path.contains("controls[2]")));
        assert!(bad_report.errors.iter().any(|e| e.code == "PARAM_NOT_FOUND" && e.message.contains("env.missing")));
        assert!(bad_report.errors.iter().any(|e| e.code == "UNKNOWN_STYLE" && e.path.contains("jacks[0].kind")));
        assert!(bad_report.errors.iter().any(|e| e.code == "UNKNOWN_STYLE" && e.path.contains("jacks[1].role")));
        assert!(bad_report.errors.iter().any(|e| e.code == "HYGIENE_VIOLATION" && e.path.contains("jacks[1].label")));
    }

    #[test]
    fn preserves_display_title_and_variant_and_restricts_meta_params_to_display() {
        let profile = test_profile();
        let yaml = r#"
schema: patchscreen.panel/v1
id: test.display_title_and_meta_scope
profile_id: test.mini
name: Display Title & Meta Scope
description: Regression test for display.title/variant and meta.* restriction
author: patchscreen
verification:
  panel_fidelity: ai_draft
chassis:
  columns: 12
sections:
  - id: lcd_sec
    title: Readout
    grid: { cols: 4, rows: 1 }
    controls:
      - type: display
        style: lcd_2line
        colSpan: 2
        title: "PATCHSCREEN · MINI"
        variant: "amber_backlight"
        params:
          line1: meta.patch_name
          line2: meta.active_param_readout
      - type: wheel
        style: mod_wheel
        param: filter.cutoff
      - type: patch_bay
        style: jack_grid
        param: filter.res
"#;
        let panel = PanelSpec::from_yaml_str(yaml).unwrap();
        assert_eq!(
            panel.sections[0].controls[0].title.as_deref(),
            Some("PATCHSCREEN · MINI")
        );
        assert_eq!(
            panel.sections[0].controls[0].variant.as_deref(),
            Some("amber_backlight")
        );
        let report = validate_panel(&panel, Some(&profile));
        assert!(report.ok, "unexpected errors: {:?}", report.errors);

        // Both JSON (Hub API) and canonical YAML (Editor export) preserve title and variant.
        let json = serde_json::to_string(&panel).unwrap();
        assert!(json.contains("\"title\":\"PATCHSCREEN · MINI\""));
        assert!(json.contains("\"variant\":\"amber_backlight\""));
        let canon = panel.to_canonical_yaml().unwrap();
        assert!(canon.contains("PATCHSCREEN · MINI"));
        assert!(canon.contains("amber_backlight"));

        // XSS in display.title or display.variant is caught by scan_hygiene.
        let mut xss = panel.clone();
        xss.sections[0].controls[0].title = Some("<script>evil()</script>".into());
        xss.sections[0].controls[0].variant = Some("https://evil.example/x".into());
        let xss_rep = validate_panel(&xss, Some(&profile));
        assert!(!xss_rep.ok);
        assert!(
            xss_rep
                .errors
                .iter()
                .filter(|e| e.code == "HYGIENE_VIOLATION")
                .count()
                >= 2
        );

        // Reserved `meta.*` keys are rejected on wheel and patch_bay (display-only).
        let mut bad_meta = panel.clone();
        bad_meta.sections[0].controls[1].param = Some("meta.patch_name".into());
        bad_meta.sections[0].controls[2].param = Some("meta.mod_routes".into());
        let meta_rep = validate_panel(&bad_meta, Some(&profile));
        assert!(!meta_rep.ok);
        assert!(
            meta_rep
                .errors
                .iter()
                .any(|e| e.code == "PARAM_NOT_FOUND" && e.path.contains("controls[1].param"))
        );
        assert!(
            meta_rep
                .errors
                .iter()
                .any(|e| e.code == "PARAM_NOT_FOUND" && e.path.contains("controls[2].param"))
        );
    }
}
