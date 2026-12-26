//! Localhost/LAN security controls (`docs/SPEC.md` §3.1):
//! - `~/.patchscreen/hub.token` (32-byte CSPRNG hex, strict POSIX `0600` mode).
//! - Constant-time token comparison (`subtle::ConstantTimeEq`).
//! - Strict `Host` allowlist (`127.0.0.1`, `[::1]`, `localhost`, `patchscreen.local`, configured LAN hosts/IPs).
//! - WebSocket `Origin` allowlist (rejects `Origin: null` and foreign origins).
//! - Rejects `?token=` query authentication (`400 Bad Request`).
//! - Security response headers (`Referrer-Policy: no-referrer`, `X-Content-Type-Options: nosniff`).

use std::collections::BTreeSet;
use std::ffi::OsString;
use std::fs;
use std::io::Write;
use std::path::{Path, PathBuf};

use rand::RngCore;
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
    #[error("empty or invalid token in {path}")]
    InvalidToken { path: PathBuf },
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
pub fn constant_time_eq_token(presented: &str, expected: &str) -> bool {
    if presented.is_empty() || expected.is_empty() {
        return false;
    }
    bool::from(presented.as_bytes().ct_eq(expected.as_bytes()))
}

/// Loads an existing token file (refusing insecure Unix group/world permissions)
/// or creates a new `0600` token file with a 32-byte CSPRNG hex secret.
pub fn load_or_create_token(path: &Path) -> Result<String, AuthError> {
    if path.exists() {
        #[cfg(unix)]
        {
            use std::os::unix::fs::PermissionsExt;
            let meta = fs::metadata(path).map_err(|source| AuthError::Io {
                path: path.to_path_buf(),
                source,
            })?;
            let mode = meta.permissions().mode() & 0o777;
            if (mode & 0o077) != 0 {
                return Err(AuthError::InsecurePermissions {
                    path: path.to_path_buf(),
                    mode,
                });
            }
        }
        let raw = fs::read_to_string(path).map_err(|source| AuthError::Io {
            path: path.to_path_buf(),
            source,
        })?;
        let trimmed = raw.trim().to_string();
        if trimmed.len() < 32 {
            return Err(AuthError::InvalidToken {
                path: path.to_path_buf(),
            });
        }
        return Ok(trimmed);
    }

    if let Some(parent) = path.parent()
        && !parent.as_os_str().is_empty()
    {
        fs::create_dir_all(parent).map_err(|source| AuthError::Io {
            path: parent.to_path_buf(),
            source,
        })?;
        #[cfg(unix)]
        {
            use std::os::unix::fs::PermissionsExt;
            let _ = fs::set_permissions(parent, fs::Permissions::from_mode(0o700));
        }
    }

    let token = generate_token_hex();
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
    Ok(token)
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
    // Explicitly enforce 0600 regardless of process umask.
    let _ = fs::set_permissions(path, fs::Permissions::from_mode(0o600));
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
        for h in ["127.0.0.1", "[::1]", "::1", "localhost", "patchscreen.local"] {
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

    /// Validates an HTTP `Host` header value (case-insensitive hostname, exact port match
    /// when a port is present).
    pub fn is_valid_host(&self, host_header: &str) -> bool {
        let h = host_header.trim().to_ascii_lowercase();
        if h.is_empty() {
            return false;
        }
        if let Some((name, port_str)) = split_host_and_port(&h) {
            if let Some(p) = port_str
                && p != self.port.to_string()
            {
                return false;
            }
            self.bare_hosts.contains(name)
        } else {
            false
        }
    }

    /// Validates an HTTP `Origin` header on WebSocket upgrades.
    ///
    /// - Rejects `Origin: null` unconditionally.
    /// - Requires `http://` or `https://` scheme with an allowlisted host (and matching port).
    pub fn is_valid_origin(&self, origin_header: &str) -> bool {
        let o = origin_header.trim().to_ascii_lowercase();
        if o.is_empty() || o == "null" {
            return false;
        }
        let rest = if let Some(r) = o.strip_prefix("http://") {
            r
        } else if let Some(r) = o.strip_prefix("https://") {
            r
        } else {
            return false;
        };
        // Origin must NOT carry a path, query, or userinfo.
        if rest.contains('/') || rest.contains('?') || rest.contains('#') || rest.contains('@') {
            return false;
        }
        self.is_valid_host(rest)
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

/// Returns `true` if a raw URL query string attempts forbidden `?token=` authentication.
pub fn has_forbidden_token_query(query: Option<&str>) -> bool {
    let Some(q) = query else {
        return false;
    };
    q.split('&').any(|pair| {
        let key = pair.split('=').next().unwrap_or("");
        key.eq_ignore_ascii_case("token")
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
        let allow = HostAllowlist::new(48100, vec!["192.168.1.42".into()]);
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
        assert!(!allow.is_valid_origin("null"));
        assert!(!allow.is_valid_origin("http://evil.example"));
        assert!(!allow.is_valid_origin("http://127.0.0.1:48100/evil"));
    }

    #[test]
    fn query_token_and_bearer_parsing() {
        assert!(has_forbidden_token_query(Some("token=abc")));
        assert!(has_forbidden_token_query(Some("ui=xl7&token=abc")));
        assert!(!has_forbidden_token_query(Some("ui=xl7&demo=1")));
        assert!(!has_forbidden_token_query(None));

        assert_eq!(extract_bearer_token("Bearer secret123"), Some("secret123"));
        assert_eq!(extract_bearer_token("bearer  xyz "), Some("xyz"));
        assert_eq!(extract_bearer_token("Basic abc"), None);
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
}
