//! RFC 4180 `param_table_csv` loader and validator for `patchscreen.profile/v0.1`.

use std::collections::BTreeMap;
use std::path::{Component, Path, PathBuf};

use serde::{Deserialize, Serialize};

use crate::hooks::parse_hex_bytes;
use crate::hygiene::{MAX_CSV_BYTES, check_hygiene_str, read_to_string_bounded};
use crate::profile::ProfileError;

/// Hardware parameter scope matching `docs/SPEC.md` §2.1.
#[derive(Debug, Clone, Copy, PartialEq, Eq, Hash, Serialize, Deserialize)]
#[serde(rename_all = "snake_case")]
pub enum ParamScope {
    Global,
    Multi,
    PresetCommon,
    Layer,
}

/// Validated row from a profile's adjacent `param_table_csv` file.
#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
pub struct CsvParamRow {
    pub param_id_ref: String,
    pub param_id_dec: u32,
    pub param_id_wire_hex: String,
    pub param_id_wire: Vec<u8>,
    pub spec_name: String,
    pub min: i32,
    pub max: i32,
    pub default: i32,
    pub signed: bool,
    pub scope: ParamScope,
    pub layer_context: i8,
    pub notes: Option<String>,
}

const REQUIRED_HEADERS: &[&str] = &[
    "param_id_ref",
    "param_id_dec",
    "param_id_wire_hex",
    "spec_name",
    "min",
    "max",
    "default",
    "signed",
    "scope",
    "layer_context",
];

/// Validates that `rel_path` is a safe relative filename inside the profile directory.
/// Rejects empty paths, absolute paths, `..` traversal, prefixes, and subdirectories.
pub fn validate_relative_csv_path(rel_path: &str) -> Result<PathBuf, ProfileError> {
    if rel_path.is_empty() {
        return Err(ProfileError::InvalidCsvPath {
            path: rel_path.to_string(),
            reason: "empty path".into(),
        });
    }
    if rel_path.contains('\\') {
        return Err(ProfileError::InvalidCsvPath {
            path: rel_path.to_string(),
            reason: "backslash not allowed in param_table_csv".into(),
        });
    }
    let p = Path::new(rel_path);
    if p.is_absolute() {
        return Err(ProfileError::InvalidCsvPath {
            path: rel_path.to_string(),
            reason: "absolute path rejected".into(),
        });
    }
    let mut components = p.components();
    match (components.next(), components.next()) {
        (Some(Component::Normal(_)), None) => Ok(p.to_path_buf()),
        _ => Err(ProfileError::InvalidCsvPath {
            path: rel_path.to_string(),
            reason: "must be a single filename in the profile directory (no '..' or subdirs)"
                .into(),
        }),
    }
}

/// Loads and validates an adjacent RFC 4180 `param_table_csv` file.
pub fn load_param_table_csv(
    profile_dir: &Path,
    rel_path: &str,
) -> Result<BTreeMap<String, CsvParamRow>, ProfileError> {
    let safe_rel = validate_relative_csv_path(rel_path)?;
    let full_path = profile_dir.join(&safe_rel);
    let symlink_meta = std::fs::symlink_metadata(&full_path).map_err(|e| ProfileError::Io {
        path: full_path.display().to_string(),
        source: e,
    })?;
    if symlink_meta.file_type().is_symlink() {
        return Err(ProfileError::InvalidCsvPath {
            path: rel_path.to_string(),
            reason: "symlink not allowed for param_table_csv".into(),
        });
    }
    let canon_dir = std::fs::canonicalize(profile_dir).map_err(|e| ProfileError::Io {
        path: profile_dir.display().to_string(),
        source: e,
    })?;
    let canon_file = std::fs::canonicalize(&full_path).map_err(|e| ProfileError::Io {
        path: full_path.display().to_string(),
        source: e,
    })?;
    if !canon_file.starts_with(&canon_dir) {
        return Err(ProfileError::InvalidCsvPath {
            path: rel_path.to_string(),
            reason: "resolved param_table_csv path escapes profile directory".into(),
        });
    }
    let content = read_to_string_bounded(&canon_file, MAX_CSV_BYTES).map_err(|e| ProfileError::Io {
        path: full_path.display().to_string(),
        source: e,
    })?;
    parse_param_table_csv(&content, rel_path)
}

/// Parses and validates `param_table_csv` contents directly (useful for unit tests).
pub fn parse_param_table_csv(
    content: &str,
    source_name: &str,
) -> Result<BTreeMap<String, CsvParamRow>, ProfileError> {
    if content.len() > MAX_CSV_BYTES {
        return Err(ProfileError::Csv {
            path: source_name.to_string(),
            message: format!(
                "CSV exceeds maximum allowed size of {MAX_CSV_BYTES} bytes ({} bytes)",
                content.len()
            ),
        });
    }
    let mut rdr = csv::ReaderBuilder::new()
        .has_headers(true)
        .flexible(false)
        .trim(csv::Trim::Headers)
        .from_reader(content.as_bytes());

    let headers = rdr
        .headers()
        .map_err(|e| ProfileError::Csv {
            path: source_name.to_string(),
            message: e.to_string(),
        })?
        .clone();

    let mut col_idx: BTreeMap<String, usize> = BTreeMap::new();
    for (i, h) in headers.iter().enumerate() {
        col_idx.insert(h.trim().to_string(), i);
    }

    for &req in REQUIRED_HEADERS {
        if !col_idx.contains_key(req) {
            return Err(ProfileError::Csv {
                path: source_name.to_string(),
                message: format!("missing required column '{req}'"),
            });
        }
    }

    let get_req = |rec: &csv::StringRecord, name: &str, line: usize| -> Result<String, ProfileError> {
        let idx = col_idx[name];
        let val = rec.get(idx).unwrap_or("").trim().to_string();
        if val.is_empty() {
            return Err(ProfileError::Csv {
                path: source_name.to_string(),
                message: format!("row {line}: empty required column '{name}'"),
            });
        }
        Ok(val)
    };

    let notes_idx = col_idx.get("notes").copied();
    let mut rows = BTreeMap::new();

    for (row_num, rec_res) in rdr.records().enumerate() {
        let line = row_num + 2; // 1-indexed including header
        let rec = rec_res.map_err(|e| ProfileError::Csv {
            path: source_name.to_string(),
            message: format!("row {line}: {e}"),
        })?;

        let param_id_ref = get_req(&rec, "param_id_ref", line)?;
        if let Some(reason) = check_hygiene_str(&param_id_ref) {
            return Err(ProfileError::Csv {
                path: source_name.to_string(),
                message: format!("row {line}: param_id_ref hygiene violation: {reason}"),
            });
        }
        if rows.contains_key(&param_id_ref) {
            return Err(ProfileError::Csv {
                path: source_name.to_string(),
                message: format!("row {line}: duplicate param_id_ref '{param_id_ref}'"),
            });
        }

        let dec_str = get_req(&rec, "param_id_dec", line)?;
        let param_id_dec: u32 = dec_str.parse().map_err(|_| ProfileError::Csv {
            path: source_name.to_string(),
            message: format!("row {line}: invalid param_id_dec '{dec_str}'"),
        })?;

        let wire_hex = get_req(&rec, "param_id_wire_hex", line)?;
        let wire_bytes = parse_hex_bytes(&wire_hex).map_err(|e| ProfileError::Csv {
            path: source_name.to_string(),
            message: format!("row {line}: invalid param_id_wire_hex '{wire_hex}': {e}"),
        })?;
        for &b in &wire_bytes {
            if b > 0x7F {
                return Err(ProfileError::Csv {
                    path: source_name.to_string(),
                    message: format!("row {line}: param_id_wire_hex byte 0x{b:02X} > 0x7F"),
                });
            }
        }

        let spec_name = get_req(&rec, "spec_name", line)?;
        if let Some(reason) = check_hygiene_str(&spec_name) {
            return Err(ProfileError::Csv {
                path: source_name.to_string(),
                message: format!("row {line} ({param_id_ref}): spec_name hygiene violation: {reason}"),
            });
        }

        let min: i32 = get_req(&rec, "min", line)?
            .parse()
            .map_err(|_| ProfileError::Csv {
                path: source_name.to_string(),
                message: format!("row {line}: invalid min"),
            })?;
        let max: i32 = get_req(&rec, "max", line)?
            .parse()
            .map_err(|_| ProfileError::Csv {
                path: source_name.to_string(),
                message: format!("row {line}: invalid max"),
            })?;
        let default: i32 = get_req(&rec, "default", line)?
            .parse()
            .map_err(|_| ProfileError::Csv {
                path: source_name.to_string(),
                message: format!("row {line}: invalid default"),
            })?;
        if min > max || default < min || default > max {
            return Err(ProfileError::Csv {
                path: source_name.to_string(),
                message: format!(
                    "row {line} ({param_id_ref}): expected min ({min}) <= default ({default}) <= max ({max})"
                ),
            });
        }

        let signed_str = get_req(&rec, "signed", line)?;
        let signed = match signed_str.as_str() {
            "true" => true,
            "false" => false,
            _ => {
                return Err(ProfileError::Csv {
                    path: source_name.to_string(),
                    message: format!("row {line}: invalid signed '{signed_str}' (expected true|false)"),
                });
            }
        };
        if min < 0 && !signed {
            return Err(ProfileError::Csv {
                path: source_name.to_string(),
                message: format!("row {line} ({param_id_ref}): min < 0 requires signed=true"),
            });
        }

        let scope_str = get_req(&rec, "scope", line)?;
        let scope = match scope_str.as_str() {
            "global" => ParamScope::Global,
            "multi" => ParamScope::Multi,
            "preset_common" => ParamScope::PresetCommon,
            "layer" => ParamScope::Layer,
            _ => {
                return Err(ProfileError::Csv {
                    path: source_name.to_string(),
                    message: format!("row {line}: invalid scope '{scope_str}'"),
                });
            }
        };

        let lc_str = get_req(&rec, "layer_context", line)?;
        let layer_context: i8 = lc_str.parse().map_err(|_| ProfileError::Csv {
            path: source_name.to_string(),
            message: format!("row {line}: invalid layer_context '{lc_str}'"),
        })?;
        if !(-1..=3).contains(&layer_context) {
            return Err(ProfileError::Csv {
                path: source_name.to_string(),
                message: format!(
                    "row {line} ({param_id_ref}): layer_context must be -1 or 0..3, got {layer_context}"
                ),
            });
        }
        if scope == ParamScope::Layer && layer_context == -1 {
            return Err(ProfileError::Csv {
                path: source_name.to_string(),
                message: format!(
                    "row {line} ({param_id_ref}): scope=layer requires layer_context in 0..3"
                ),
            });
        }
        if scope != ParamScope::Layer && layer_context != -1 {
            return Err(ProfileError::Csv {
                path: source_name.to_string(),
                message: format!(
                    "row {line} ({param_id_ref}): non-layer scope requires layer_context=-1"
                ),
            });
        }

        let notes = notes_idx
            .and_then(|i| rec.get(i))
            .map(|s| s.trim().to_string())
            .filter(|s| !s.is_empty());
        if let Some(ref n) = notes
            && let Some(reason) = check_hygiene_str(n)
        {
            return Err(ProfileError::Csv {
                path: source_name.to_string(),
                message: format!("row {line} ({param_id_ref}): notes hygiene violation: {reason}"),
            });
        }

        rows.insert(
            param_id_ref.clone(),
            CsvParamRow {
                param_id_ref,
                param_id_dec,
                param_id_wire_hex: wire_hex,
                param_id_wire: wire_bytes,
                spec_name,
                min,
                max,
                default,
                signed,
                scope,
                layer_context,
                notes,
            },
        );
    }

    Ok(rows)
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn rejects_path_traversal() {
        assert!(validate_relative_csv_path("../secret.csv").is_err());
        assert!(validate_relative_csv_path("sub/../secret.csv").is_err());
        assert!(validate_relative_csv_path("/etc/passwd").is_err());
        assert!(validate_relative_csv_path("sub/file.csv").is_err());
        assert!(validate_relative_csv_path("a\\b.csv").is_err());
        assert!(validate_relative_csv_path("").is_err());
        assert!(validate_relative_csv_path("emu_xl7_params.csv").is_ok());
    }

    #[test]
    fn validates_layer_context_and_extra_columns() {
        let csv_ok = "\
param_id_ref,param_id_dec,param_id_wire_hex,spec_name,min,max,default,signed,scope,layer_context,notes,future_col
P2K_L1_CUTOFF,1538,02 0C,LAYER_FILTER_FREQ,0,255,255,false,layer,0,ok,ignored
P2K_ARP_NOTE,1028,04 08,PRESET_ARP_NOTE,1,19,1,false,preset_common,-1,ok,ignored
";
        let map = parse_param_table_csv(csv_ok, "test.csv").unwrap();
        assert_eq!(map.len(), 2);
        assert_eq!(map["P2K_L1_CUTOFF"].param_id_wire, vec![0x02, 0x0C]);

        let csv_bad_lc = "\
param_id_ref,param_id_dec,param_id_wire_hex,spec_name,min,max,default,signed,scope,layer_context
P2K_L1_CUTOFF,1538,02 0C,LAYER_FILTER_FREQ,0,255,255,false,layer,-1
";
        assert!(parse_param_table_csv(csv_bad_lc, "test.csv").is_err());

        let csv_bad_signed = "\
param_id_ref,param_id_dec,param_id_wire_hex,spec_name,min,max,default,signed,scope,layer_context
P2K_PRESET_SEL,897,01 07,PRESET_SELECT,-1,255,-1,false,multi,-1
";
        assert!(parse_param_table_csv(csv_bad_signed, "test.csv").is_err());
    }
}
