//! Localhost/LAN security controls (`docs/SPEC.md` §3.1):
//! - `~/.patchscreen/hub.token` (32-byte CSPRNG hex, strict POSIX `0600` mode).
//! - Constant-time token comparison (`subtle::ConstantTimeEq`).
//! - Strict `Host` allowlist (`127.0.0.1`, `[::1]`, `localhost`, `patchscreen.local`, configured LAN hosts/IPs).
//! - WebSocket `Origin` allowlist (rejects `Origin: null` and foreign origins).
//! - Rejects `?token=` query authentication (`400 Bad Request`).
//! - Security response headers (`Referrer-Policy: no-referrer`, `X-Content-Type-Options: nosniff`).

use std::collections::BTreeSet;
use std::ffi::{OsStr, OsString};
use std::fs;
use std::io::{Read, Write};
use std::path::{Path, PathBuf};

use rand::RngCore;
use sha2::{Digest, Sha256};
use subtle::ConstantTimeEq;
use thiserror::Error;

pub const DEFAULT_TOKEN_REL_PATH: &str = ".patchscreen/hub.token";
pub const WS_AUTH_DEADLINE_SECS: u64 = 5;
pub const WS_CLOSE_UNAUTHORIZED: u16 = 4401;

#[derive(Debug, Error)]
pub enum AuthError {
    #[error("token file I/O error at {path}: {source}")]
    Io {
        path: PathBuf,
        source: std::io::Error,
    },
    #[error("insecure permissions 0{mode:o} on token file {path} (expected 0600 owner read/write only)")]
    InsecurePermissions { path: PathBuf, mode: u32 },
    #[error("refusing symlink or non-regular file at {path}")]
    UnsafeFileType { path: PathBuf },
    #[error("empty or invalid token in {path}")]
    InvalidToken { path: PathBuf },
}

const MAX_TOKEN_FILE_BYTES: u64 = 4096;

fn is_valid_token_format(token: &str) -> bool {
    (32..=256).contains(&token.len())
        && !token
            .chars()
            .any(|c| c.is_whitespace() || c.is_control())
}

/// Ensures `dir` exists as a non-symlink directory and enforces POSIX `0700` when newly created
/// or when `dir` is a `.patchscreen` state directory.
pub fn ensure_private_state_dir(dir: &Path) -> Result<(), AuthError> {
    if dir.as_os_str().is_empty() {
        return Ok(());
    }
    match fs::symlink_metadata(dir) {
        Ok(meta) => {
            if meta.file_type().is_symlink() || !meta.file_type().is_dir() {
                return Err(AuthError::UnsafeFileType {
                    path: dir.to_path_buf(),
                });
            }
            #[cfg(unix)]
            if dir.file_name() == Some(OsStr::new(".patchscreen")) {
                use std::os::unix::fs::PermissionsExt;
                fs::set_permissions(dir, fs::Permissions::from_mode(0o700)).map_err(|source| {
                    AuthError::Io {
                        path: dir.to_path_buf(),
                        source,
                    }
                })?;
            }
            Ok(())
        }
        Err(e) if e.kind() == std::io::ErrorKind::NotFound => {
            fs::create_dir_all(dir).map_err(|source| AuthError::Io {
                path: dir.to_path_buf(),
                source,
            })?;
            let meta = fs::symlink_metadata(dir).map_err(|source| AuthError::Io {
                path: dir.to_path_buf(),
                source,
            })?;
            if meta.file_type().is_symlink() || !meta.file_type().is_dir() {
                return Err(AuthError::UnsafeFileType {
                    path: dir.to_path_buf(),
                });
            }
            #[cfg(unix)]
            {
                use std::os::unix::fs::PermissionsExt;
                fs::set_permissions(dir, fs::Permissions::from_mode(0o700)).map_err(|source| {
                    AuthError::Io {
                        path: dir.to_path_buf(),
                        source,
                    }
                })?;
            }
            Ok(())
        }
        Err(source) => Err(AuthError::Io {
            path: dir.to_path_buf(),
            source,
        }),
    }
}

/// Resolves the user's home directory across Unix and Windows environments
/// (`HOME` -> `USERPROFILE` -> `HOMEDRIVE` + `HOMEPATH`).
pub fn resolve_home_from_vars(
    home: Option<OsString>,
    user_profile: Option<OsString>,
    home_drive: Option<OsString>,
    home_path: Option<OsString>,
) -> Option<PathBuf> {
    if let Some(h) = home.filter(|v| !v.is_empty()) {
        return Some(PathBuf::from(h));
    }
    if let Some(up) = user_profile.filter(|v| !v.is_empty()) {
        return Some(PathBuf::from(up));
    }
    if let (Some(drive), Some(path)) = (
        home_drive.filter(|v| !v.is_empty()),
        home_path.filter(|v| !v.is_empty()),
    ) {
        let mut combined = drive;
        combined.push(path);
        return Some(PathBuf::from(combined));
    }
    None
}

/// Resolves the default token path (`~/.patchscreen/hub.token`).
pub fn default_token_path() -> PathBuf {
    if let Some(home) = resolve_home_from_vars(
        std::env::var_os("HOME"),
        std::env::var_os("USERPROFILE"),
        std::env::var_os("HOMEDRIVE"),
        std::env::var_os("HOMEPATH"),
    ) {
        return home.join(DEFAULT_TOKEN_REL_PATH);
    }
    PathBuf::from(DEFAULT_TOKEN_REL_PATH)
}

/// Generates a 32-byte (256-bit) CSPRNG hex secret (64 lowercase hex chars).
pub fn generate_token_hex() -> String {
    let mut bytes = [0u8; 32];
    rand::rng().fill_bytes(&mut bytes);
    let mut s = String::with_capacity(bytes.len() * 2);
    for b in bytes {
        s.push_str(&format!("{b:02x}"));
    }
    s
}

/// Constant-time comparison between a presented token and the expected Hub secret.
/// Both values are SHA-256 digested before `ct_eq` so comparison time does not depend on length.
pub fn constant_time_eq_token(presented: &str, expected: &str) -> bool {
    if presented.is_empty() || expected.is_empty() {
        return false;
    }
    let presented_digest = Sha256::digest(presented.as_bytes());
    let expected_digest = Sha256::digest(expected.as_bytes());
    bool::from(presented_digest.as_slice().ct_eq(expected_digest.as_slice()))
}

/// Loads an existing token file (refusing symlinks, non-regular files, and insecure Unix
/// group/world permissions) or creates a new `0600` token file with a 32-byte CSPRNG hex secret.
pub fn load_or_create_token(path: &Path) -> Result<String, AuthError> {
    match fs::symlink_metadata(path) {
        Ok(lmeta) => {
            if lmeta.file_type().is_symlink() || !lmeta.file_type().is_file() {
                return Err(AuthError::UnsafeFileType {
                    path: path.to_path_buf(),
                });
            }
            if let Some(parent) = path.parent()
                && parent.file_name() == Some(OsStr::new(".patchscreen"))
            {
                ensure_private_state_dir(parent)?;
            }
            return read_existing_token(path, &lmeta);
        }
        Err(e) if e.kind() == std::io::ErrorKind::NotFound => {}
        Err(source) => {
            return Err(AuthError::Io {
                path: path.to_path_buf(),
                source,
            });
        }
    }

    if let Some(parent) = path.parent()
        && !parent.as_os_str().is_empty()
    {
        ensure_private_state_dir(parent)?;
    }

    let token = generate_token_hex();
    write_new_token_file(path, &token)?;
    Ok(token)
}

/// Atomically rotates the Hub token at `path` by writing a new `0600` sibling temp file and
/// renaming it into place (refusing symlinks).
pub fn rotate_token(path: &Path) -> Result<String, AuthError> {
    match fs::symlink_metadata(path) {
        Ok(lmeta) => {
            if lmeta.file_type().is_symlink() || !lmeta.file_type().is_file() {
                return Err(AuthError::UnsafeFileType {
                    path: path.to_path_buf(),
                });
            }
        }
        Err(e) if e.kind() == std::io::ErrorKind::NotFound => {}
        Err(source) => {
            return Err(AuthError::Io {
                path: path.to_path_buf(),
                source,
            });
        }
    }

    let parent = path
        .parent()
        .filter(|p| !p.as_os_str().is_empty())
        .unwrap_or_else(|| Path::new("."));
    if path.parent().is_some_and(|p| !p.as_os_str().is_empty()) {
        ensure_private_state_dir(parent)?;
    }

    let token = generate_token_hex();
    let mut nonce = [0u8; 8];
    rand::rng().fill_bytes(&mut nonce);
    let nonce_hex: String = nonce.iter().map(|b| format!("{b:02x}")).collect();
    let base_name = path
        .file_name()
        .and_then(|n| n.to_str())
        .unwrap_or("hub.token");
    let tmp_path = parent.join(format!(".{base_name}.rotate.{}.{nonce_hex}", std::process::id()));

    if let Err(err) = write_new_token_file(&tmp_path, &token) {
        let _ = fs::remove_file(&tmp_path);
        return Err(err);
    }
    if let Err(source) = fs::rename(&tmp_path, path) {
        let _ = fs::remove_file(&tmp_path);
        return Err(AuthError::Io {
            path: path.to_path_buf(),
            source,
        });
    }
    Ok(token)
}

fn read_existing_token(path: &Path, lmeta: &fs::Metadata) -> Result<String, AuthError> {
    let file = fs::OpenOptions::new()
        .read(true)
        .open(path)
        .map_err(|source| AuthError::Io {
            path: path.to_path_buf(),
            source,
        })?;
    let fmeta = file.metadata().map_err(|source| AuthError::Io {
        path: path.to_path_buf(),
        source,
    })?;
    if !fmeta.file_type().is_file() {
        return Err(AuthError::UnsafeFileType {
            path: path.to_path_buf(),
        });
    }
    #[cfg(unix)]
    {
        use std::os::unix::fs::{MetadataExt, PermissionsExt};
        if fmeta.dev() != lmeta.dev() || fmeta.ino() != lmeta.ino() {
            return Err(AuthError::UnsafeFileType {
                path: path.to_path_buf(),
            });
        }
        let mode = fmeta.permissions().mode() & 0o777;
        if (mode & 0o077) != 0 {
            return Err(AuthError::InsecurePermissions {
                path: path.to_path_buf(),
                mode,
            });
        }
    }
    #[cfg(not(unix))]
    let _ = lmeta;

    let mut buf = Vec::new();
    file.take(MAX_TOKEN_FILE_BYTES)
        .read_to_end(&mut buf)
        .map_err(|source| AuthError::Io {
            path: path.to_path_buf(),
            source,
        })?;
    let raw = String::from_utf8(buf).map_err(|_| AuthError::InvalidToken {
        path: path.to_path_buf(),
    })?;
    let trimmed = raw.trim().to_string();
    if !is_valid_token_format(&trimmed) {
        return Err(AuthError::InvalidToken {
            path: path.to_path_buf(),
        });
    }
    Ok(trimmed)
}

fn write_new_token_file(path: &Path, token: &str) -> Result<(), AuthError> {
    let mut file = open_secret_file(path)?;
    file.write_all(token.as_bytes()).map_err(|source| AuthError::Io {
        path: path.to_path_buf(),
        source,
    })?;
    file.write_all(b"\n").map_err(|source| AuthError::Io {
        path: path.to_path_buf(),
        source,
    })?;
    file.flush().map_err(|source| AuthError::Io {
        path: path.to_path_buf(),
        source,
    })?;
    let _ = file.sync_all();
    Ok(())
}

#[cfg(unix)]
fn open_secret_file(path: &Path) -> Result<fs::File, AuthError> {
    use std::os::unix::fs::{OpenOptionsExt, PermissionsExt};
    let file = fs::OpenOptions::new()
        .write(true)
        .create_new(true)
        .mode(0o600)
        .open(path)
        .map_err(|source| AuthError::Io {
            path: path.to_path_buf(),
            source,
        })?;
    // Enforce 0600 on the open fd itself (fchmod, zero TOCTOU) regardless of process umask.
    file.set_permissions(fs::Permissions::from_mode(0o600))
        .map_err(|source| AuthError::Io {
            path: path.to_path_buf(),
            source,
        })?;
    Ok(file)
}

#[cfg(not(unix))]
fn open_secret_file(path: &Path) -> Result<fs::File, AuthError> {
    fs::OpenOptions::new()
        .write(true)
        .create_new(true)
        .open(path)
        .map_err(|source| AuthError::Io {
            path: path.to_path_buf(),
            source,
        })
}

/// Validates HTTP `Host` and WebSocket `Origin` headers against an explicit allowlist.
#[derive(Debug, Clone)]
pub struct HostAllowlist {
    port: u16,
    bare_hosts: BTreeSet<String>,
}

impl HostAllowlist {
    pub fn new(port: u16, extra_hosts: impl IntoIterator<Item = String>) -> Self {
        let mut bare_hosts = BTreeSet::new();
        for h in ["127.0.0.1", "[::1]", "::1", "localhost"] {
            bare_hosts.insert(h.to_string());
        }
        for raw in extra_hosts {
            let trimmed = raw.trim().to_ascii_lowercase();
            if trimmed.is_empty() {
                continue;
            }
            if trimmed == "0.0.0.0" || trimmed == "::" || trimmed == "[::]" {
                continue;
            }
            // Strip brackets for IPv6 bare storage and also store bracketed form.
            if trimmed.contains(':') && !trimmed.starts_with('[') {
                bare_hosts.insert(format!("[{trimmed}]"));
            }
            bare_hosts.insert(trimmed);
        }
        Self { port, bare_hosts }
    }

    pub fn port(&self) -> u16 {
        self.port
    }

    /// Returns sorted LAN-reachable hostnames/IPs allowed by this allowlist (excluding loopback).
    pub fn lan_hosts(&self) -> Vec<String> {
        self.bare_hosts
            .iter()
            .filter(|h| {
                let s = h.as_str();
                if matches!(s, "127.0.0.1" | "::1" | "[::1]" | "localhost") {
                    return false;
                }
                // Keep bracketed IPv6 form `[addr]` for URL safety; skip unbracketed raw IPv6.
                if s.contains(':') && !s.starts_with('[') {
                    return false;
                }
                true
            })
            .cloned()
            .collect()
    }

    /// Returns a copy with an updated bound port (used when binding `:0` in tests).
    pub fn with_port(&self, port: u16) -> Self {
        Self {
            port,
            bare_hosts: self.bare_hosts.clone(),
        }
    }

    /// Validates an HTTP `Host` header value (case-insensitive hostname, exact port match;
    /// an omitted port is only permitted when listening on HTTP default port `80`).
    pub fn is_valid_host(&self, host_header: &str) -> bool {
        let h = host_header.trim().to_ascii_lowercase();
        if h.is_empty() {
            return false;
        }
        if let Some((name, port_str)) = split_host_and_port(&h) {
            let port_ok = match port_str {
                Some(p) => p == self.port.to_string(),
                None => self.port == 80,
            };
            port_ok && self.bare_hosts.contains(name)
        } else {
            false
        }
    }

    /// Validates an HTTP `Origin` header on WebSocket upgrades.
    ///
    /// - Rejects `Origin: null` unconditionally.
    /// - Requires `http://` or `https://` scheme with an allowlisted host and exact port match
    ///   (an omitted port is only permitted when the scheme's default port `80`/`443` equals `self.port`).
    pub fn is_valid_origin(&self, origin_header: &str) -> bool {
        let o = origin_header.trim().to_ascii_lowercase();
        if o.is_empty() || o == "null" {
            return false;
        }
        let (rest, default_port) = if let Some(r) = o.strip_prefix("http://") {
            (r, 80u16)
        } else if let Some(r) = o.strip_prefix("https://") {
            (r, 443u16)
        } else {
            return false;
        };
        // Origin must NOT carry a path, query, or userinfo.
        if rest.contains('/') || rest.contains('?') || rest.contains('#') || rest.contains('@') {
            return false;
        }
        if let Some((name, port_str)) = split_host_and_port(rest) {
            let port_ok = match port_str {
                Some(p) => p == self.port.to_string(),
                None => self.port == default_port,
            };
            port_ok && self.bare_hosts.contains(name)
        } else {
            false
        }
    }
}

fn split_host_and_port(value: &str) -> Option<(&str, Option<&str>)> {
    if value.starts_with('[') {
        let end = value.find(']')?;
        let host = &value[..=end];
        let tail = &value[end + 1..];
        if tail.is_empty() {
            Some((host, None))
        } else if let Some(port) = tail.strip_prefix(':') {
            if !port.is_empty() && port.bytes().all(|b| b.is_ascii_digit()) {
                Some((host, Some(port)))
            } else {
                None
            }
        } else {
            None
        }
    } else if let Some(colon) = value.rfind(':') {
        // Ensure no second colon (raw IPv6 without brackets is invalid in Host header).
        if value[..colon].contains(':') {
            return None;
        }
        let host = &value[..colon];
        let port = &value[colon + 1..];
        if !host.is_empty() && !port.is_empty() && port.bytes().all(|b| b.is_ascii_digit()) {
            Some((host, Some(port)))
        } else {
            None
        }
    } else {
        Some((value, None))
    }
}

fn hex_nibble(b: u8) -> Option<u8> {
    match b {
        b'0'..=b'9' => Some(b - b'0'),
        b'a'..=b'f' => Some(b - b'a' + 10),
        b'A'..=b'F' => Some(b - b'A' + 10),
        _ => None,
    }
}

fn percent_decode_query_key(raw: &str) -> String {
    let bytes = raw.as_bytes();
    let mut out = Vec::with_capacity(bytes.len());
    let mut i = 0;
    while i < bytes.len() {
        match bytes[i] {
            b'+' => {
                out.push(b' ');
                i += 1;
            }
            b'%' if i + 2 < bytes.len() => {
                if let (Some(hi), Some(lo)) = (hex_nibble(bytes[i + 1]), hex_nibble(bytes[i + 2])) {
                    out.push((hi << 4) | lo);
                    i += 3;
                } else {
                    out.push(b'%');
                    i += 1;
                }
            }
            b => {
                out.push(b);
                i += 1;
            }
        }
    }
    String::from_utf8_lossy(&out).into_owned()
}

/// Returns `true` if a raw URL query string attempts forbidden `?token=` authentication
/// (including percent-encoded keys like `%74oken` or `;`-delimited parameters).
pub fn has_forbidden_token_query(query: Option<&str>) -> bool {
    let Some(q) = query else {
        return false;
    };
    q.split(['&', ';']).any(|pair| {
        let raw_key = pair.split('=').next().unwrap_or("");
        let decoded = percent_decode_query_key(raw_key);
        decoded.trim().eq_ignore_ascii_case("token")
    })
}

/// Extracts a Bearer token from an `Authorization` header value.
pub fn extract_bearer_token(header_val: &str) -> Option<&str> {
    let trimmed = header_val.trim();
    let (scheme, token) = trimmed.split_once(' ')?;
    if scheme.eq_ignore_ascii_case("bearer") {
        let tok = token.trim();
        if !tok.is_empty() {
            return Some(tok);
        }
    }
    None
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn host_and_origin_validation() {
        let loopback_only = HostAllowlist::new(48100, vec![]);
        assert!(loopback_only.is_valid_host("127.0.0.1:48100"));
        assert!(loopback_only.is_valid_host("localhost:48100"));
        assert!(loopback_only.is_valid_host("[::1]:48100"));
        // HUB-02: patchscreen.local must NOT be allowlisted on loopback-only binds.
        assert!(!loopback_only.is_valid_host("patchscreen.local:48100"));
        assert!(!loopback_only.is_valid_origin("http://patchscreen.local:48100"));
        assert!(loopback_only.lan_hosts().is_empty());

        // HUB-01: omitted port must be rejected when listening on non-default port 48100.
        assert!(!loopback_only.is_valid_host("localhost"));
        assert!(!loopback_only.is_valid_host("127.0.0.1"));
        assert!(!loopback_only.is_valid_origin("http://localhost"));
        assert!(!loopback_only.is_valid_origin("https://localhost"));
        assert!(!loopback_only.is_valid_origin("http://127.0.0.1"));
        assert!(!loopback_only.is_valid_origin("https://127.0.0.1"));

        // Scheme default ports work ONLY when self.port matches the scheme default.
        let port80 = HostAllowlist::new(80, vec![]);
        assert!(port80.is_valid_host("localhost"));
        assert!(port80.is_valid_origin("http://localhost"));
        assert!(!port80.is_valid_origin("https://localhost"));

        let port443 = HostAllowlist::new(443, vec![]);
        assert!(!port443.is_valid_host("localhost"));
        assert!(!port443.is_valid_origin("http://localhost"));
        assert!(port443.is_valid_origin("https://localhost"));

        let allow = HostAllowlist::new(
            48100,
            vec!["192.168.1.42".into(), "patchscreen.local".into()],
        );
        assert!(allow.is_valid_host("127.0.0.1:48100"));
        assert!(allow.is_valid_host("localhost:48100"));
        assert!(allow.is_valid_host("[::1]:48100"));
        assert!(allow.is_valid_host("patchscreen.local:48100"));
        assert!(allow.is_valid_host("192.168.1.42:48100"));
        assert!(!allow.is_valid_host("evil.example:48100"));
        assert!(!allow.is_valid_host("127.0.0.1:9999"));
        assert!(!allow.is_valid_host(""));

        assert!(allow.is_valid_origin("http://127.0.0.1:48100"));
        assert!(allow.is_valid_origin("http://patchscreen.local:48100"));
        assert!(allow.is_valid_origin("http://[::1]:48100"));
        assert!(!allow.is_valid_origin("http://patchscreen.local"));
        assert!(!allow.is_valid_origin("null"));
        assert!(!allow.is_valid_origin("http://evil.example"));
        assert!(!allow.is_valid_origin("http://127.0.0.1:48100/evil"));
    }

    #[test]
    fn query_token_and_bearer_parsing() {
        assert!(has_forbidden_token_query(Some("token=abc")));
        assert!(has_forbidden_token_query(Some("ui=xl7&token=abc")));
        assert!(has_forbidden_token_query(Some("%74oken=abc")));
        assert!(has_forbidden_token_query(Some("ui=xl7&%54%4f%4b%45%4e=abc")));
        assert!(has_forbidden_token_query(Some("ui=xl7;token=abc")));
        assert!(has_forbidden_token_query(Some("%20token%20=abc")));
        assert!(has_forbidden_token_query(Some("+token=abc")));
        assert!(!has_forbidden_token_query(Some("ui=xl7&demo=1")));
        assert!(!has_forbidden_token_query(None));

        assert_eq!(extract_bearer_token("Bearer secret123"), Some("secret123"));
        assert_eq!(extract_bearer_token("bearer  xyz "), Some("xyz"));
        assert_eq!(extract_bearer_token("Basic abc"), None);
    }

    #[test]
    fn load_and_rotate_token_reject_symlinks_and_control_chars() {
        let dir = std::env::temp_dir().join(format!("patchscreen-auth-unit-{}", std::process::id()));
        let _ = fs::remove_dir_all(&dir);
        let tok_path = dir.join("hub.token");
        let t1 = load_or_create_token(&tok_path).expect("create token");
        assert_eq!(t1.len(), 64);

        let t2 = rotate_token(&tok_path).expect("rotate token");
        assert_eq!(t2.len(), 64);
        assert_ne!(t1, t2);
        assert_eq!(load_or_create_token(&tok_path).expect("reload rotated"), t2);

        // Reject token containing embedded whitespace / control characters.
        fs::write(&tok_path, "0123456789abcdef\r\n0123456789abcdef\n").unwrap();
        assert!(matches!(
            load_or_create_token(&tok_path),
            Err(AuthError::InvalidToken { .. })
        ));

        #[cfg(unix)]
        {
            use std::os::unix::fs::symlink;
            let real = dir.join("real.token");
            let _ = load_or_create_token(&real).expect("create real token");
            let link = dir.join("link.token");
            symlink(&real, &link).unwrap();
            assert!(matches!(
                load_or_create_token(&link),
                Err(AuthError::UnsafeFileType { .. })
            ));
            assert!(matches!(
                rotate_token(&link),
                Err(AuthError::UnsafeFileType { .. })
            ));
        }

        let _ = fs::remove_dir_all(&dir);
    }

    #[test]
    fn constant_time_compare() {
        let tok = generate_token_hex();
        assert_eq!(tok.len(), 64);
        assert!(constant_time_eq_token(&tok, &tok));
        assert!(!constant_time_eq_token("wrong", &tok));
        assert!(!constant_time_eq_token("", &tok));
    }

    #[test]
    fn lan_hosts_excludes_loopback_and_unbracketed_ipv6() {
        let allow = HostAllowlist::new(
            48100,
            vec![
                "127.0.0.1".into(),
                "0.0.0.0".into(),
                "192.168.1.42".into(),
                "fd00::1".into(),
                "imac.local".into(),
                "patchscreen.local".into(),
            ],
        );
        let hosts = allow.lan_hosts();
        assert!(hosts.contains(&"192.168.1.42".to_string()));
        assert!(hosts.contains(&"imac.local".to_string()));
        assert!(hosts.contains(&"patchscreen.local".to_string()));
        assert!(hosts.contains(&"[fd00::1]".to_string()));
        assert!(!hosts.contains(&"127.0.0.1".to_string()));
        assert!(!hosts.contains(&"localhost".to_string()));
        assert!(!hosts.contains(&"::1".to_string()));
        assert!(!hosts.contains(&"[::1]".to_string()));
        assert!(!hosts.contains(&"fd00::1".to_string()));
    }

    #[test]
    fn resolve_home_supports_unix_and_windows_fallbacks() {
        assert_eq!(
            resolve_home_from_vars(
                Some(OsString::from("/Users/studio")),
                Some(OsString::from("C:\\Users\\studio")),
                None,
                None,
            ),
            Some(PathBuf::from("/Users/studio"))
        );
        assert_eq!(
            resolve_home_from_vars(
                Some(OsString::new()),
                Some(OsString::from("C:\\Users\\studio")),
                None,
                None,
            ),
            Some(PathBuf::from("C:\\Users\\studio"))
        );
        assert_eq!(
            resolve_home_from_vars(
                None,
                None,
                Some(OsString::from("D:")),
                Some(OsString::from("\\Users\\music")),
            ),
            Some(PathBuf::from("D:\\Users\\music"))
        );
        assert_eq!(resolve_home_from_vars(None, None, None, None), None);
    }

    #[test]
    fn constant_time_token_compare_handles_mismatched_lengths() {
        let tok = generate_token_hex();
        assert!(constant_time_eq_token(&tok, &tok));
        assert!(!constant_time_eq_token(&tok[..tok.len() - 1], &tok));
        assert!(!constant_time_eq_token(&format!("{tok}x"), &tok));
        assert!(!constant_time_eq_token("short", &tok));
        assert!(!constant_time_eq_token("", &tok));
        assert!(!constant_time_eq_token(&tok, ""));
    }
}
