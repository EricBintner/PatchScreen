//! Shared clean-room & XSS/injection hygiene scanner and bounded file-read helpers
//! used across all declarative YAML/JSON/CSV validators (`panel`, `overlay`, `controller`,
//! `profile`, `csv_table`) and SQLite backup imports (`db::import_bundle`).

use std::fs::File;
use std::io::Read;
use std::path::Path;

/// Maximum input byte size for `.synth.yaml` synth profiles (`4 MiB`).
pub const MAX_PROFILE_BYTES: usize = 4 * 1024 * 1024;
/// Maximum input byte size for adjacent `param_table_csv` files (`4 MiB`).
pub const MAX_CSV_BYTES: usize = 4 * 1024 * 1024;
/// Maximum input byte size for `.panel.yaml` / `.panel.json` files (`1 MiB`).
pub const MAX_PANEL_BYTES: usize = 1024 * 1024;
/// Maximum input byte size for `.overlay.yaml` files (`1 MiB`).
pub const MAX_OVERLAY_BYTES: usize = 1024 * 1024;
/// Maximum input byte size for `.controller.yaml` / `.map.yaml` files (`1 MiB`).
pub const MAX_CONTROLLER_BYTES: usize = 1024 * 1024;
/// Maximum recursion depth for `scan_json_hygiene`.
pub const MAX_HYGIENE_DEPTH: usize = 128;

const DANGEROUS_SCHEMES: &[&str] = &[
    "javascript:",
    "vbscript:",
    "livescript:",
    "data:",
    "http://",
    "https://",
    "file://",
    "blob:",
    "ftp://",
];

/// A single hygiene violation located at a JSON/field path.
#[derive(Debug, Clone, PartialEq, Eq)]
pub struct HygieneViolation {
    pub path: String,
    pub reason: String,
}

/// Reads UTF-8 text from `path` enforcing a hard byte cap (`max_bytes`) without loading
/// arbitrarily large files into memory first.
pub fn read_to_string_bounded(path: &Path, max_bytes: usize) -> Result<String, std::io::Error> {
    let file = File::open(path)?;
    if let Ok(meta) = file.metadata()
        && meta.is_file()
        && meta.len() > max_bytes as u64
    {
        return Err(std::io::Error::new(
            std::io::ErrorKind::InvalidData,
            format!(
                "file exceeds maximum allowed size of {max_bytes} bytes ({} bytes)",
                meta.len()
            ),
        ));
    }
    let mut buf = Vec::new();
    let limit = (max_bytes as u64).saturating_add(1);
    file.take(limit).read_to_end(&mut buf)?;
    if buf.len() > max_bytes {
        return Err(std::io::Error::new(
            std::io::ErrorKind::InvalidData,
            format!("file exceeds maximum allowed size of {max_bytes} bytes"),
        ));
    }
    String::from_utf8(buf).map_err(|e| std::io::Error::new(std::io::ErrorKind::InvalidData, e))
}

fn is_disallowed_control_or_format(c: char) -> bool {
    let code = c as u32;
    code <= 0x1F
        || code == 0x7F
        || (0x0080..=0x009F).contains(&code)
        || code == 0x00AD
        || (0x200B..=0x200F).contains(&code)
        || (0x2028..=0x202F).contains(&code)
        || (0x2060..=0x206F).contains(&code)
        || code == 0xFEFF
}

/// Decodes HTML numeric (`&#NNN;`, `&#xHHH;`, semicolon-optional) and security-relevant named
/// entities (one pass). Returns `(decoded, produced_disallowed_char)`.
fn decode_html_entities_once(input: &str) -> (String, bool) {
    let bytes = input.as_bytes();
    let mut out = String::with_capacity(input.len());
    let mut i = 0usize;
    let mut saw_disallowed = false;

    while i < bytes.len() {
        if bytes[i] == b'&' {
            if i + 2 < bytes.len() && bytes[i + 1] == b'#' {
                let is_hex = matches!(bytes[i + 2], b'x' | b'X');
                let digits_start = if is_hex { i + 3 } else { i + 2 };
                let mut j = digits_start;
                while j < bytes.len()
                    && j - digits_start < 8
                    && if is_hex {
                        bytes[j].is_ascii_hexdigit()
                    } else {
                        bytes[j].is_ascii_digit()
                    }
                {
                    j += 1;
                }
                if j > digits_start {
                    let digits = &input[digits_start..j];
                    let radix = if is_hex { 16 } else { 10 };
                    if let Ok(cp) = u32::from_str_radix(digits, radix)
                        && let Some(ch) = char::from_u32(cp)
                    {
                        if is_disallowed_control_or_format(ch) {
                            saw_disallowed = true;
                        } else {
                            out.push(ch);
                        }
                        i = if j < bytes.len() && bytes[j] == b';' {
                            j + 1
                        } else {
                            j
                        };
                        continue;
                    }
                }
            } else {
                // Named entities: scan up to 12 ASCII letters ending in ';'.
                let mut j = i + 1;
                while j < bytes.len() && j - (i + 1) <= 12 && bytes[j].is_ascii_alphabetic() {
                    j += 1;
                }
                if j > i + 1 && j < bytes.len() && bytes[j] == b';' {
                    let name = input[i + 1..j].to_ascii_lowercase();
                    let decoded = match name.as_str() {
                        "lt" => Some('<'),
                        "gt" => Some('>'),
                        "amp" => Some('&'),
                        "quot" => Some('"'),
                        "apos" => Some('\''),
                        "colon" => Some(':'),
                        "sol" => Some('/'),
                        "bsol" => Some('\\'),
                        "lpar" => Some('('),
                        "rpar" => Some(')'),
                        "equals" => Some('='),
                        "num" => Some('#'),
                        "excl" => Some('!'),
                        "commat" => Some('@'),
                        "nbsp" => Some(' '),
                        "tab" => Some('\t'),
                        "newline" => Some('\n'),
                        _ => None,
                    };
                    if let Some(ch) = decoded {
                        if is_disallowed_control_or_format(ch) {
                            saw_disallowed = true;
                        } else {
                            out.push(ch);
                        }
                        i = j + 1;
                        continue;
                    }
                }
            }
        }
        // Advance by one full UTF-8 character.
        let ch = input[i..].chars().next().unwrap_or('\0');
        out.push(ch);
        i += ch.len_utf8();
    }

    (out, saw_disallowed)
}

fn is_word_boundary_before(bytes: &[u8], idx: usize) -> bool {
    idx == 0 || !bytes[idx - 1].is_ascii_alphanumeric()
}

fn has_html_tag_open(lower: &str) -> bool {
    let bytes = lower.as_bytes();
    for i in 0..bytes.len() {
        if bytes[i] == b'<'
            && let Some(&next) = bytes.get(i + 1)
            && (next.is_ascii_alphabetic() || matches!(next, b'!' | b'/' | b'?'))
        {
            return true;
        }
    }
    false
}

fn has_event_handler_or_srcdoc(lower: &str) -> Option<&'static str> {
    let bytes = lower.as_bytes();
    let mut i = 0usize;
    while i < bytes.len() {
        if is_word_boundary_before(bytes, i) {
            if bytes[i..].starts_with(b"srcdoc") {
                let mut j = i + 6;
                while j < bytes.len() && bytes[j].is_ascii_whitespace() {
                    j += 1;
                }
                if j < bytes.len() && bytes[j] == b'=' {
                    return Some("srcdoc=");
                }
            }
            if bytes[i..].starts_with(b"on") {
                let mut j = i + 2;
                while j < bytes.len() && bytes[j].is_ascii_alphabetic() {
                    j += 1;
                }
                // HTML event attributes have >= 2 letters after "on" (e.g. oncut=, onload=, onerror=).
                if j - (i + 2) >= 2 {
                    let mut k = j;
                    while k < bytes.len() && bytes[k].is_ascii_whitespace() {
                        k += 1;
                    }
                    if k < bytes.len() && bytes[k] == b'=' {
                        return Some("on*=");
                    }
                }
            }
        }
        i += 1;
    }
    None
}

fn has_css_sink(lower: &str) -> Option<&'static str> {
    let bytes = lower.as_bytes();
    for i in 0..bytes.len() {
        if bytes[i] == b'@' && bytes[i + 1..].starts_with(b"import") {
            let end = i + 7;
            if end == bytes.len() || !bytes[end].is_ascii_alphanumeric() {
                return Some("@import");
            }
        }
        if is_word_boundary_before(bytes, i) {
            for (kw, label) in [("expression", "expression("), ("url", "url(")] {
                let kw_bytes = kw.as_bytes();
                if bytes[i..].starts_with(kw_bytes) {
                    let mut j = i + kw_bytes.len();
                    while j < bytes.len() && bytes[j].is_ascii_whitespace() {
                        j += 1;
                    }
                    if j < bytes.len() && bytes[j] == b'(' {
                        return Some(label);
                    }
                }
            }
        }
    }
    None
}

/// Inspects a single string value or key for clean-room / XSS / URL / CSS injection hygiene.
/// Returns `Some(reason)` when the string violates policy, or `None` when clean.
pub fn check_hygiene_str(text: &str) -> Option<String> {
    // 1. Reject raw ASCII control chars (<= 0x1F, 0x7F) and invisible/bidi format characters.
    for c in text.chars() {
        if is_disallowed_control_or_format(c) {
            return Some(format!(
                "contains disallowed control or invisible format character U+{:04X}",
                c as u32
            ));
        }
    }

    // 2. Decode HTML entities (up to 2 passes to catch double-encoding) and reject encoded controls.
    let (pass1, bad1) = decode_html_entities_once(text);
    let (decoded, bad2) = decode_html_entities_once(&pass1);
    if bad1 || bad2 {
        return Some("contains HTML-encoded control or invisible format character".into());
    }

    let lower = decoded.to_ascii_lowercase();
    let compact: String = lower.chars().filter(|c| !c.is_whitespace()).collect();

    // 3. Dangerous URI schemes (checked on whitespace-collapsed form to defeat `java script:`).
    for scheme in DANGEROUS_SCHEMES {
        if compact.contains(scheme) {
            return Some(format!("contains forbidden scheme or URL token '{scheme}'"));
        }
    }

    // 4. Protocol-relative URLs (`//`).
    if lower.contains("//") || compact.contains("//") {
        return Some("contains forbidden protocol-relative URL token '//'".into());
    }

    // 5. HTML tags (`<script`, `<svg`, `<iframe`, `<img`, `<object`, `<style`, `<!--`, etc.).
    if has_html_tag_open(&lower) {
        return Some("contains forbidden HTML tag syntax '<...'".into());
    }

    // 6. HTML event handler attributes (`onload=`, `onerror=`, `onfocus=`, etc.) and `srcdoc=`.
    if let Some(attr) = has_event_handler_or_srcdoc(&lower) {
        return Some(format!("contains forbidden HTML attribute '{attr}'"));
    }

    // 7. CSS injection sinks (`expression(`, `url(`, `@import`).
    if let Some(sink) = has_css_sink(&lower) {
        return Some(format!("contains forbidden CSS token '{sink}'"));
    }

    None
}

/// Recursively scans every string key and value inside a JSON tree for hygiene violations,
/// enforcing a hard depth bound (`MAX_HYGIENE_DEPTH`) to prevent stack overflow.
pub fn scan_json_hygiene(val: &serde_json::Value, path: &str, out: &mut Vec<HygieneViolation>) {
    scan_json_hygiene_inner(val, path, 0, out);
}

fn scan_json_hygiene_inner(
    val: &serde_json::Value,
    path: &str,
    depth: usize,
    out: &mut Vec<HygieneViolation>,
) {
    if depth > MAX_HYGIENE_DEPTH {
        out.push(HygieneViolation {
            path: if path.is_empty() {
                "$".into()
            } else {
                path.to_string()
            },
            reason: format!("nesting depth exceeds maximum allowed ({MAX_HYGIENE_DEPTH})"),
        });
        return;
    }
    match val {
        serde_json::Value::String(s) => {
            if let Some(reason) = check_hygiene_str(s) {
                out.push(HygieneViolation {
                    path: if path.is_empty() {
                        "$".into()
                    } else {
                        path.to_string()
                    },
                    reason,
                });
            }
        }
        serde_json::Value::Array(arr) => {
            for (i, item) in arr.iter().enumerate() {
                let next = format!("{path}[{i}]");
                scan_json_hygiene_inner(item, &next, depth + 1, out);
            }
        }
        serde_json::Value::Object(map) => {
            for (k, v) in map {
                let next = if path.is_empty() {
                    k.clone()
                } else {
                    format!("{path}.{k}")
                };
                if let Some(reason) = check_hygiene_str(k) {
                    out.push(HygieneViolation {
                        path: next.clone(),
                        reason: format!("object key {reason}"),
                    });
                }
                scan_json_hygiene_inner(v, &next, depth + 1, out);
            }
        }
        _ => {}
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn allows_clean_synth_labels_and_punctuation() {
        for ok in [
            "Filter Cutoff (Hz)",
            "Osc 1 & 2 Mix",
            "L1/L2 Crossfade",
            "Cutoff < 50%",
            "Note = C4",
            "Button = On",
            "Section = A",
            "Modulation = 50%",
            "PAD:Warm Strings 01",
            "MIT OR Apache-2.0",
            "No factory ROM waveforms, firmware, or copyrighted banks bundled.",
            "Quick Edit Knobs (A - P)",
            "Ratio 1:2.5",
        ] {
            assert_eq!(
                check_hygiene_str(ok),
                None,
                "unexpected hygiene rejection on clean string: {ok:?}"
            );
        }
    }

    #[test]
    fn blocks_xss_scheme_entity_control_css_and_protocol_relative_bypasses() {
        let payloads = [
            // Raw control & zero-width / bidi characters
            "java\tscript:alert(1)",
            "java\nscript:alert(1)",
            "java\0script:alert(1)",
            "java\u{200B}script:alert(1)",
            "clean\u{202E}bidi",
            "line1\x7fline2",
            // HTML entity obfuscation & double encoding
            "&#x6a;avascript:alert(1)",
            "&#106;avascript:alert(1)",
            "&#x6a&#x61vascript:alert(1)",
            "&amp;#x6a;avascript:alert(1)",
            "&lt;script&gt;alert(1)&lt;/script&gt;",
            "java&#x09;script:alert(1)",
            "java&tab;script:alert(1)",
            // Schemes & protocol-relative
            "vbscript:msgbox(1)",
            "data:text/html,hi",
            "data:image/svg+xml,abc",
            "file:///etc/passwd",
            "blob:https://example.com/1",
            "http://example.com/a.png",
            "https://example.com/a.png",
            "//evil.example/x.js",
            // HTML tags
            "<script>x</script>",
            "<svg onload=1>",
            "<iframe src=x>",
            "<img src=x>",
            "<object data=x>",
            "<style>body{}</style>",
            "<!-- comment -->",
            // Event handlers & srcdoc
            "onload=alert(1)",
            "onfocus = alert(1)",
            "onerror=alert(1)",
            "onmouseover=x",
            "srcdoc=test",
            "srcdoc = test",
            // CSS sinks
            "expression(alert(1))",
            "expression (alert(1))",
            "url(x)",
            "url (x)",
            "@import 'a.css'",
        ];

        for bad in payloads {
            assert!(
                check_hygiene_str(bad).is_some(),
                "hygiene scanner failed to reject payload: {bad:?}"
            );
        }
    }
}
