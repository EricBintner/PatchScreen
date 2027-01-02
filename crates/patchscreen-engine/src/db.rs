//! Canonical 6-table SQLite+FTS5 database (`docs/ui-architecture-and-concepts-plan.md` §7.2).
//!
//! Zero copyrighted factory banks are bundled. Enforces:
//! - `PRAGMA journal_mode = WAL; PRAGMA foreign_keys = ON;`
//! - `CHECK (sysex_device_id BETWEEN 0 AND 126)` (forbids `0x7F` broadcast)
//! - `CHECK (kind != 'daw_recall' OR (owner_project_key IS NOT NULL AND readonly = 1))`
//! - External-content `presets_fts` FTS5 index kept synced via triggers.

use std::collections::BTreeMap;
use std::ffi::OsString;
use std::path::{Path, PathBuf};
use std::time::{SystemTime, UNIX_EPOCH};

use rusqlite::{Connection, OptionalExtension, params};
use serde::{Deserialize, Serialize};
use sha2::{Digest, Sha256};
use patchscreen_core::hygiene::{check_hygiene_str, scan_json_hygiene};
use patchscreen_core::profile::ScratchUserSlots;
use patchscreen_core::wire::{HwLinkDto, HwSyncState, PatchDto, PresetHit, SettingsDto};

use crate::error::EngineError;

const MAX_IMPORT_PATCHES: usize = 10_000;
const MAX_IMPORT_CONFIGS: usize = 2_000;
const MAX_IMPORT_VIEWS: usize = 500;
const MAX_IMPORT_SETTINGS: usize = 128;
const MAX_IMPORT_ITEM_BYTES: usize = 256 * 1024;
const MAX_FTS_QUERY_TOKENS: usize = 16;
const MAX_FTS_TOKEN_CHARS: usize = 64;

const SCHEMA_SQL: &str = r#"
PRAGMA foreign_keys = ON;

CREATE TABLE IF NOT EXISTS presets (
    preset_id       TEXT PRIMARY KEY,
    inst_profile_id TEXT NOT NULL,
    name            TEXT NOT NULL,
    category        TEXT NOT NULL DEFAULT '',
    source_bank     TEXT NOT NULL DEFAULT 'user',
    tags            TEXT NOT NULL DEFAULT '',
    rom_id          INTEGER,
    raw_blob        BLOB NOT NULL,
    sha256          TEXT NOT NULL,
    is_favorite     INTEGER NOT NULL DEFAULT 0 CHECK (is_favorite IN (0, 1)),
    created_at      INTEGER NOT NULL,
    updated_at      INTEGER NOT NULL,
    UNIQUE (inst_profile_id, sha256)
);
CREATE INDEX IF NOT EXISTS idx_presets_profile_cat ON presets (inst_profile_id, category);

CREATE VIRTUAL TABLE IF NOT EXISTS presets_fts USING fts5(
    name,
    category,
    source_bank,
    tags,
    content='presets',
    content_rowid='rowid'
);
CREATE TRIGGER IF NOT EXISTS trg_presets_ai AFTER INSERT ON presets BEGIN
    INSERT INTO presets_fts(rowid, name, category, source_bank, tags)
    VALUES (new.rowid, new.name, new.category, new.source_bank, new.tags);
END;
CREATE TRIGGER IF NOT EXISTS trg_presets_ad AFTER DELETE ON presets BEGIN
    INSERT INTO presets_fts(presets_fts, rowid, name, category, source_bank, tags)
    VALUES ('delete', old.rowid, old.name, old.category, old.source_bank, old.tags);
END;
CREATE TRIGGER IF NOT EXISTS trg_presets_au AFTER UPDATE ON presets BEGIN
    INSERT INTO presets_fts(presets_fts, rowid, name, category, source_bank, tags)
    VALUES ('delete', old.rowid, old.name, old.category, old.source_bank, old.tags);
    INSERT INTO presets_fts(rowid, name, category, source_bank, tags)
    VALUES (new.rowid, new.name, new.category, new.source_bank, new.tags);
END;

CREATE TABLE IF NOT EXISTS instrument_prefs (
    inst_id            TEXT PRIMARY KEY,
    inst_profile_id    TEXT NOT NULL,
    display_name       TEXT NOT NULL,
    midi_in_port       TEXT,
    midi_out_port      TEXT,
    midi_out_port_b    TEXT,
    sysex_device_id    INTEGER NOT NULL DEFAULT 0
                       CHECK (sysex_device_id BETWEEN 0 AND 126),
    packet_delay_ms    INTEGER NOT NULL DEFAULT 0 CHECK (packet_delay_ms >= 0),
    soft_thru          TEXT NOT NULL DEFAULT 'auto'
                       CHECK (soft_thru IN ('auto', 'on', 'off')),
    tier2b_enabled     INTEGER NOT NULL DEFAULT 0 CHECK (tier2b_enabled IN (0, 1)),
    default_view_id    TEXT,
    checklist_ack_json TEXT NOT NULL DEFAULT '{}',
    updated_at         INTEGER NOT NULL
);

CREATE TABLE IF NOT EXISTS saved_configs (
    config_id         TEXT PRIMARY KEY,
    name              TEXT NOT NULL,
    kind              TEXT NOT NULL CHECK (kind IN ('daw_recall', 'snapshot', 'rig_config')),
    owner_project_key TEXT,
    readonly          INTEGER NOT NULL DEFAULT 0 CHECK (readonly IN (0, 1)),
    inst_id           TEXT NOT NULL,
    part_scope        TEXT NOT NULL DEFAULT 'all',
    view_id           TEXT,
    state_json        TEXT NOT NULL,
    notes             TEXT NOT NULL DEFAULT '',
    updated_at        INTEGER NOT NULL,
    CHECK (kind != 'daw_recall' OR (owner_project_key IS NOT NULL AND readonly = 1))
);
CREATE INDEX IF NOT EXISTS idx_saved_configs_inst_kind ON saved_configs (inst_id, kind);
CREATE INDEX IF NOT EXISTS idx_saved_configs_project   ON saved_configs (owner_project_key);

CREATE TABLE IF NOT EXISTS slot_leases (
    inst_id           TEXT NOT NULL,
    slot_index        INTEGER NOT NULL,
    global_index      INTEGER NOT NULL,
    bank_cc0          INTEGER NOT NULL DEFAULT 0,
    bank_cc32         INTEGER NOT NULL DEFAULT 3,
    slot_num          INTEGER NOT NULL,
    blob_sha256       TEXT NOT NULL,
    owner_project_key TEXT,
    part              INTEGER,
    rom_id            INTEGER NOT NULL DEFAULT 0,
    write_count       INTEGER NOT NULL DEFAULT 0,
    written_at        INTEGER NOT NULL,
    last_used_at      INTEGER NOT NULL,
    PRIMARY KEY (inst_id, slot_index)
);
CREATE INDEX IF NOT EXISTS idx_slot_leases_sha256 ON slot_leases (inst_id, blob_sha256);

CREATE TABLE IF NOT EXISTS ui_views (
    view_id      TEXT PRIMARY KEY,
    name         TEXT NOT NULL,
    targets_json TEXT NOT NULL,
    view_json    TEXT NOT NULL,
    is_builtin   INTEGER NOT NULL DEFAULT 0 CHECK (is_builtin IN (0, 1)),
    updated_at   INTEGER NOT NULL
);

CREATE TABLE IF NOT EXISTS hw_slots (
    inst_id    TEXT NOT NULL,
    bank_id    TEXT NOT NULL,
    slot       INTEGER NOT NULL,
    rom_id     INTEGER,
    name       TEXT,
    category   TEXT,
    writable   INTEGER NOT NULL DEFAULT 0 CHECK (writable IN (0, 1)),
    reserved   INTEGER NOT NULL DEFAULT 0 CHECK (reserved IN (0, 1)),
    raw_blob   BLOB,
    sha256     TEXT,
    scanned_at TEXT NOT NULL,
    PRIMARY KEY (inst_id, bank_id, slot)
);

CREATE TABLE IF NOT EXISTS hw_slot_backups (
    backup_id  TEXT PRIMARY KEY,
    inst_id    TEXT NOT NULL,
    bank_id    TEXT NOT NULL,
    slot       INTEGER NOT NULL,
    rom_id     INTEGER,
    name       TEXT,
    raw_blob   BLOB NOT NULL,
    sha256     TEXT NOT NULL,
    reason     TEXT NOT NULL DEFAULT '',
    created_at TEXT NOT NULL
);
CREATE INDEX IF NOT EXISTS idx_hw_slot_backups_inst_slot
    ON hw_slot_backups (inst_id, bank_id, slot, created_at);

CREATE TABLE IF NOT EXISTS vault_blobs (
    sha256     TEXT PRIMARY KEY,
    raw_syx    BLOB NOT NULL,
    byte_size  INTEGER NOT NULL CHECK (byte_size >= 0),
    created_at INTEGER NOT NULL
);

CREATE TABLE IF NOT EXISTS vault_entries (
    entry_id        TEXT PRIMARY KEY,
    run_id          TEXT NOT NULL DEFAULT '',
    inst_id         TEXT NOT NULL,
    inst_profile_id TEXT NOT NULL DEFAULT '',
    bank_id         TEXT NOT NULL,
    slot            INTEGER NOT NULL,
    patch_name      TEXT,
    blob_sha256     TEXT NOT NULL REFERENCES vault_blobs(sha256),
    byte_size       INTEGER NOT NULL CHECK (byte_size >= 0),
    captured_at     INTEGER NOT NULL,
    is_container    INTEGER NOT NULL DEFAULT 0 CHECK (is_container IN (0, 1))
);
CREATE INDEX IF NOT EXISTS idx_vault_entries_inst_bank_slot
    ON vault_entries (inst_id, bank_id, slot, captured_at DESC);
CREATE INDEX IF NOT EXISTS idx_vault_entries_run
    ON vault_entries (run_id, bank_id, slot);
"#;

pub const BACKUP_SCHEMA_V1: &str = "patchscreen.backup/v1";

fn now_unix_ms() -> i64 {
    SystemTime::now()
        .duration_since(UNIX_EPOCH)
        .map(|d| d.as_millis() as i64)
        .unwrap_or(0)
}

fn now_rfc3339_approx() -> String {
    let ms = now_unix_ms();
    let secs = ms / 1000;
    let rem_ms = ms % 1000;
    format!("{secs}.{rem_ms:03}Z")
}

fn column_exists(conn: &Connection, table: &str, column: &str) -> Result<bool, rusqlite::Error> {
    let sql = format!("PRAGMA table_info({table})");
    let mut stmt = conn.prepare(&sql)?;
    let names = stmt.query_map([], |row| row.get::<_, String>(1))?;
    for name in names {
        if name? == column {
            return Ok(true);
        }
    }
    Ok(false)
}

fn add_column_if_missing(
    conn: &Connection,
    table: &str,
    column: &str,
    col_def: &str,
) -> Result<(), rusqlite::Error> {
    if !column_exists(conn, table, column)? {
        let sql = format!("ALTER TABLE {table} ADD COLUMN {column} {col_def}");
        conn.execute(&sql, [])?;
    }
    Ok(())
}

fn run_migrations(conn: &Connection) -> Result<(), rusqlite::Error> {
    // presets v0.2 columns
    add_column_if_missing(conn, "presets", "params_json", "TEXT NOT NULL DEFAULT '{}'")?;
    add_column_if_missing(conn, "presets", "custom_labels_json", "TEXT NOT NULL DEFAULT '{}'")?;
    add_column_if_missing(conn, "presets", "hw_bank_id", "TEXT")?;
    add_column_if_missing(conn, "presets", "hw_slot", "INTEGER")?;
    add_column_if_missing(conn, "presets", "hw_rom_id", "INTEGER")?;
    add_column_if_missing(conn, "presets", "hw_synced_sha256", "TEXT")?;
    add_column_if_missing(
        conn,
        "presets",
        "hw_sync_state",
        "TEXT NOT NULL DEFAULT 'unlinked'",
    )?;

    // instrument_prefs v0.2 columns
    add_column_if_missing(
        conn,
        "instrument_prefs",
        "experimental_hw_write",
        "INTEGER NOT NULL DEFAULT 0 CHECK (experimental_hw_write IN (0, 1))",
    )?;
    add_column_if_missing(
        conn,
        "instrument_prefs",
        "ui_prefs_json",
        "TEXT NOT NULL DEFAULT '{}'",
    )?;
    add_column_if_missing(
        conn,
        "instrument_prefs",
        "midi_learn_json",
        "TEXT NOT NULL DEFAULT '{}'",
    )?;
    add_column_if_missing(
        conn,
        "instrument_prefs",
        "custom_labels_json",
        "TEXT NOT NULL DEFAULT '{}'",
    )?;
    add_column_if_missing(conn, "instrument_prefs", "midi_out_port_b", "TEXT")?;

    // Idempotent Q5 SHA-256 .syx Vault tables for any pre-existing database file
    conn.execute_batch(
        r#"
        CREATE TABLE IF NOT EXISTS vault_blobs (
            sha256     TEXT PRIMARY KEY,
            raw_syx    BLOB NOT NULL,
            byte_size  INTEGER NOT NULL CHECK (byte_size >= 0),
            created_at INTEGER NOT NULL
        );
        CREATE TABLE IF NOT EXISTS vault_entries (
            entry_id        TEXT PRIMARY KEY,
            run_id          TEXT NOT NULL DEFAULT '',
            inst_id         TEXT NOT NULL,
            inst_profile_id TEXT NOT NULL DEFAULT '',
            bank_id         TEXT NOT NULL,
            slot            INTEGER NOT NULL,
            patch_name      TEXT,
            blob_sha256     TEXT NOT NULL REFERENCES vault_blobs(sha256),
            byte_size       INTEGER NOT NULL CHECK (byte_size >= 0),
            captured_at     INTEGER NOT NULL
        );
        CREATE INDEX IF NOT EXISTS idx_vault_entries_inst_bank_slot
            ON vault_entries (inst_id, bank_id, slot, captured_at DESC);
        CREATE INDEX IF NOT EXISTS idx_vault_entries_run
            ON vault_entries (run_id, bank_id, slot);
        "#,
    )?;
    add_column_if_missing(
        conn,
        "vault_entries",
        "is_container",
        "INTEGER NOT NULL DEFAULT 0 CHECK (is_container IN (0, 1))",
    )?;

    Ok(())
}

fn sync_state_to_str(state: HwSyncState) -> &'static str {
    match state {
        HwSyncState::Synced => "synced",
        HwSyncState::LocalAhead => "local_ahead",
        HwSyncState::HwOnly => "hw_only",
        HwSyncState::Unlinked => "unlinked",
    }
}

fn parse_sync_state(s: &str) -> HwSyncState {
    match s {
        "synced" => HwSyncState::Synced,
        "local_ahead" => HwSyncState::LocalAhead,
        "hw_only" => HwSyncState::HwOnly,
        _ => HwSyncState::Unlinked,
    }
}

/// Computes lowercase hex SHA-256 of arbitrary bytes.
pub fn sha256_hex(bytes: &[u8]) -> String {
    let digest = Sha256::digest(bytes);
    let mut s = String::with_capacity(digest.len() * 2);
    for b in digest {
        s.push_str(&format!("{b:02x}"));
    }
    s
}

#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
pub struct PresetRecord {
    pub preset_id: String,
    pub inst_profile_id: String,
    pub name: String,
    pub category: String,
    pub source_bank: String,
    pub tags: String,
    pub rom_id: Option<i64>,
    pub raw_blob: Vec<u8>,
    pub sha256: String,
    pub is_favorite: bool,
    pub created_at: i64,
    pub updated_at: i64,
}

#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
pub struct InstrumentPrefsRecord {
    pub inst_id: String,
    pub inst_profile_id: String,
    pub display_name: String,
    pub midi_in_port: Option<String>,
    pub midi_out_port: Option<String>,
    pub sysex_device_id: u8,
    pub packet_delay_ms: u32,
    pub soft_thru: String,
    pub tier2b_enabled: bool,
    pub default_view_id: Option<String>,
    pub checklist_ack_json: String,
    pub updated_at: i64,
}

#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
pub struct SavedConfigRecord {
    pub config_id: String,
    pub name: String,
    pub kind: String,
    pub owner_project_key: Option<String>,
    pub readonly: bool,
    pub inst_id: String,
    pub part_scope: String,
    pub view_id: Option<String>,
    pub state_json: String,
    pub notes: String,
    pub updated_at: i64,
}

#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
pub struct SlotLeaseRecord {
    pub inst_id: String,
    pub slot_index: u16,
    pub global_index: u16,
    pub bank_cc0: u8,
    pub bank_cc32: u8,
    pub slot_num: u16,
    pub blob_sha256: String,
    pub owner_project_key: Option<String>,
    pub part: Option<u8>,
    pub rom_id: u16,
    pub write_count: u64,
    pub written_at: i64,
    pub last_used_at: i64,
}

#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
pub struct UiViewRecord {
    pub view_id: String,
    pub name: String,
    pub targets_json: String,
    pub view_json: String,
    pub is_builtin: bool,
    pub updated_at: i64,
}

#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
pub struct HwSlotRecord {
    pub inst_id: String,
    pub bank_id: String,
    pub slot: u16,
    pub rom_id: Option<u16>,
    pub name: Option<String>,
    pub category: Option<String>,
    pub writable: bool,
    pub reserved: bool,
    pub raw_blob: Option<Vec<u8>>,
    pub sha256: Option<String>,
    pub scanned_at: String,
}

#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
pub struct HwSlotBackupRecord {
    pub backup_id: String,
    pub inst_id: String,
    pub bank_id: String,
    pub slot: u16,
    pub rom_id: Option<u16>,
    pub name: Option<String>,
    pub raw_blob: Vec<u8>,
    pub sha256: String,
    pub reason: String,
    pub created_at: String,
}

#[derive(Debug, Clone, Default, PartialEq, Serialize, Deserialize)]
pub struct UpsertPatchInput {
    #[serde(default)]
    pub preset_id: Option<String>,
    pub name: String,
    #[serde(default)]
    pub category: Option<String>,
    #[serde(default)]
    pub source_bank: Option<String>,
    #[serde(default)]
    pub tags: Vec<String>,
    #[serde(default)]
    pub params: BTreeMap<String, serde_json::Value>,
    #[serde(default)]
    pub custom_labels: BTreeMap<String, String>,
    #[serde(default)]
    pub is_favorite: bool,
    #[serde(default)]
    pub as_copy: bool,
    #[serde(default)]
    pub hw_link: Option<HwLinkDto>,
    #[serde(default)]
    pub raw_blob: Option<Vec<u8>>,
}

#[derive(Debug, Clone, PartialEq, Serialize, Deserialize)]
pub struct BackupBundle {
    pub schema: String,
    pub exported_at: String,
    #[serde(default)]
    pub patches: Vec<PatchDto>,
    #[serde(default)]
    pub settings: Vec<SettingsDto>,
    #[serde(default)]
    pub configs: Vec<SavedConfigRecord>,
    #[serde(default)]
    pub views: Vec<UiViewRecord>,
}

#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
pub struct ImportBundleResult {
    pub imported_patches: usize,
    pub imported_settings: usize,
    pub imported_configs: usize,
}

#[derive(Debug, Clone, Default, Serialize, Deserialize)]
struct UiPrefsBlob {
    #[serde(default, skip_serializing_if = "Option::is_none")]
    theme_id: Option<String>,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    layout_id: Option<String>,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    complexity: Option<String>,
}

/// Thread-safe handle wrapper around the canonical SQLite+FTS5 database.
pub struct EngineDb {
    conn: Connection,
}

fn sidecar_path(path: &Path, suffix: &str) -> PathBuf {
    let mut os = OsString::from(path.as_os_str());
    os.push(suffix);
    PathBuf::from(os)
}

#[cfg(unix)]
fn set_unix_mode_if_regular(path: &Path, mode: u32) -> Result<(), EngineError> {
    use std::os::unix::fs::PermissionsExt;
    match std::fs::symlink_metadata(path) {
        Ok(meta) => {
            if meta.file_type().is_symlink() {
                return Err(EngineError::Validation(format!(
                    "refusing to chmod symlinked path '{}'",
                    path.display()
                )));
            }
            std::fs::set_permissions(path, std::fs::Permissions::from_mode(mode)).map_err(
                |e| {
                    EngineError::Validation(format!(
                        "failed to set permissions 0o{mode:o} on '{}': {e}",
                        path.display()
                    ))
                },
            )?;
            Ok(())
        }
        Err(e) if e.kind() == std::io::ErrorKind::NotFound => Ok(()),
        Err(e) => Err(EngineError::Validation(format!(
            "failed to inspect '{}': {e}",
            path.display()
        ))),
    }
}

impl EngineDb {
    pub fn open(path: &Path) -> Result<Self, EngineError> {
        if let Some(parent) = path.parent()
            && !parent.as_os_str().is_empty()
        {
            let parent_existed = parent.exists();
            std::fs::create_dir_all(parent).map_err(|e| {
                EngineError::Validation(format!(
                    "failed to create database directory '{}': {e}",
                    parent.display()
                ))
            })?;
            #[cfg(unix)]
            if !parent_existed {
                set_unix_mode_if_regular(parent, 0o700)?;
            }
            #[cfg(not(unix))]
            let _ = parent_existed;
        }
        if let Ok(meta) = std::fs::symlink_metadata(path)
            && meta.file_type().is_symlink()
        {
            return Err(EngineError::Validation(format!(
                "refusing to open symlinked database file '{}'",
                path.display()
            )));
        }
        for suffix in ["-wal", "-shm"] {
            let sc = sidecar_path(path, suffix);
            if let Ok(meta) = std::fs::symlink_metadata(&sc)
                && meta.file_type().is_symlink()
            {
                return Err(EngineError::Validation(format!(
                    "refusing to open database with symlinked sidecar '{}'",
                    sc.display()
                )));
            }
        }
        let conn = Connection::open(path)?;
        conn.pragma_update(None, "busy_timeout", 5_000)?;
        conn.pragma_update(None, "trusted_schema", "OFF")?;
        conn.pragma_update(None, "journal_mode", "WAL")?;
        conn.execute_batch(SCHEMA_SQL)?;
        run_migrations(&conn)?;
        #[cfg(unix)]
        {
            set_unix_mode_if_regular(path, 0o600)?;
            set_unix_mode_if_regular(&sidecar_path(path, "-wal"), 0o600)?;
            set_unix_mode_if_regular(&sidecar_path(path, "-shm"), 0o600)?;
        }
        Ok(Self { conn })
    }

    pub fn open_in_memory() -> Result<Self, EngineError> {
        let conn = Connection::open_in_memory()?;
        conn.pragma_update(None, "busy_timeout", 5_000)?;
        conn.pragma_update(None, "trusted_schema", "OFF")?;
        conn.execute_batch(SCHEMA_SQL)?;
        run_migrations(&conn)?;
        Ok(Self { conn })
    }

    /// Exposes the underlying connection for advanced queries or constraint verification in tests.
    pub fn conn(&self) -> &Connection {
        &self.conn
    }

    /// Runs `f` inside an explicit atomic SQLite write transaction (`BEGIN IMMEDIATE ... COMMIT`
    /// when in autocommit mode, or a nested `SAVEPOINT` when already inside an outer transaction),
    /// rolling back automatically on `Err` or panic (`#45 P1-13`).
    pub fn with_immediate_tx<T>(
        &self,
        f: impl FnOnce() -> Result<T, EngineError>,
    ) -> Result<T, EngineError> {
        struct TxGuard<'a> {
            conn: &'a Connection,
            savepoint: Option<String>,
            committed: bool,
        }
        impl Drop for TxGuard<'_> {
            fn drop(&mut self) {
                if !self.committed {
                    if let Some(ref sp) = self.savepoint {
                        let _ = self
                            .conn
                            .execute_batch(&format!("ROLLBACK TO SAVEPOINT {sp}; RELEASE SAVEPOINT {sp}"));
                    } else {
                        let _ = self.conn.execute_batch("ROLLBACK");
                    }
                }
            }
        }

        let savepoint = if self.conn.is_autocommit() {
            self.conn.execute_batch("BEGIN IMMEDIATE")?;
            None
        } else {
            let sp = format!("sp_patchscreen_{}", next_local_nonce());
            self.conn.execute_batch(&format!("SAVEPOINT {sp}"))?;
            Some(sp)
        };
        let mut guard = TxGuard {
            conn: &self.conn,
            savepoint,
            committed: false,
        };
        let result = f()?;
        if let Some(ref sp) = guard.savepoint {
            self.conn
                .execute_batch(&format!("RELEASE SAVEPOINT {sp}"))?;
        } else {
            self.conn.execute_batch("COMMIT")?;
        }
        guard.committed = true;
        Ok(result)
    }

    // ---- presets + presets_fts ----

    pub fn insert_preset(&self, rec: &PresetRecord) -> Result<(), EngineError> {
        let sha = if rec.sha256.is_empty() {
            sha256_hex(&rec.raw_blob)
        } else {
            rec.sha256.clone()
        };
        self.conn.execute(
            "INSERT INTO presets (
                preset_id, inst_profile_id, name, category, source_bank, tags,
                rom_id, raw_blob, sha256, is_favorite, created_at, updated_at
             ) VALUES (?1, ?2, ?3, ?4, ?5, ?6, ?7, ?8, ?9, ?10, ?11, ?12)",
            params![
                rec.preset_id,
                rec.inst_profile_id,
                rec.name,
                rec.category,
                rec.source_bank,
                rec.tags,
                rec.rom_id,
                rec.raw_blob,
                sha,
                rec.is_favorite as i64,
                rec.created_at,
                rec.updated_at,
            ],
        )?;
        Ok(())
    }

    pub fn get_preset(&self, preset_id: &str) -> Result<Option<PresetRecord>, EngineError> {
        self.conn
            .query_row(
                "SELECT preset_id, inst_profile_id, name, category, source_bank, tags,
                        rom_id, raw_blob, sha256, is_favorite, created_at, updated_at
                 FROM presets WHERE preset_id = ?1",
                params![preset_id],
                |row| {
                    Ok(PresetRecord {
                        preset_id: row.get(0)?,
                        inst_profile_id: row.get(1)?,
                        name: row.get(2)?,
                        category: row.get(3)?,
                        source_bank: row.get(4)?,
                        tags: row.get(5)?,
                        rom_id: row.get(6)?,
                        raw_blob: row.get(7)?,
                        sha256: row.get(8)?,
                        is_favorite: row.get::<_, i64>(9)? != 0,
                        created_at: row.get(10)?,
                        updated_at: row.get(11)?,
                    })
                },
            )
            .optional()
            .map_err(Into::into)
    }

    pub fn delete_preset(&self, preset_id: &str) -> Result<bool, EngineError> {
        let rows = self
            .conn
            .execute("DELETE FROM presets WHERE preset_id = ?1", params![preset_id])?;
        Ok(rows > 0)
    }

    pub fn preset_count(&self, inst_profile_id: Option<&str>) -> Result<i64, EngineError> {
        let count = match inst_profile_id {
            Some(pid) => self.conn.query_row(
                "SELECT COUNT(*) FROM presets WHERE inst_profile_id = ?1",
                params![pid],
                |r| r.get(0),
            )?,
            None => self
                .conn
                .query_row("SELECT COUNT(*) FROM presets", [], |r| r.get(0))?,
        };
        Ok(count)
    }

    /// Full-text searches `presets_fts` with safe token quoting (`<5 ms` on 1,000+ presets).
    pub fn search_presets(
        &self,
        inst_profile_id: &str,
        query: &str,
        category: Option<&str>,
        limit: u32,
    ) -> Result<Vec<PresetHit>, EngineError> {
        let limit = limit.clamp(1, 500) as i64;
        let fts_query = sanitize_fts_query(query);
        let cat = category.filter(|c| !c.trim().is_empty());

        let mut hits = Vec::new();
        if fts_query.is_empty() {
            let mut stmt = if cat.is_some() {
                self.conn.prepare(
                    "SELECT preset_id, name, category, source_bank, tags
                     FROM presets
                     WHERE inst_profile_id = ?1 AND category = ?2
                     ORDER BY name ASC LIMIT ?3",
                )?
            } else {
                self.conn.prepare(
                    "SELECT preset_id, name, category, source_bank, tags
                     FROM presets
                     WHERE inst_profile_id = ?1
                     ORDER BY name ASC LIMIT ?2",
                )?
            };
            let rows = if let Some(c) = cat {
                stmt.query_map(params![inst_profile_id, c, limit], map_preset_hit)?
            } else {
                stmt.query_map(params![inst_profile_id, limit], map_preset_hit)?
            };
            for r in rows {
                hits.push(r?);
            }
        } else {
            let mut stmt = if cat.is_some() {
                self.conn.prepare(
                    "SELECT p.preset_id, p.name, p.category, p.source_bank, p.tags
                     FROM presets_fts f
                     JOIN presets p ON p.rowid = f.rowid
                     WHERE presets_fts MATCH ?1 AND p.inst_profile_id = ?2 AND p.category = ?3
                     ORDER BY rank LIMIT ?4",
                )?
            } else {
                self.conn.prepare(
                    "SELECT p.preset_id, p.name, p.category, p.source_bank, p.tags
                     FROM presets_fts f
                     JOIN presets p ON p.rowid = f.rowid
                     WHERE presets_fts MATCH ?1 AND p.inst_profile_id = ?2
                     ORDER BY rank LIMIT ?3",
                )?
            };
            let rows = if let Some(c) = cat {
                stmt.query_map(params![fts_query, inst_profile_id, c, limit], map_preset_hit)?
            } else {
                stmt.query_map(params![fts_query, inst_profile_id, limit], map_preset_hit)?
            };
            for r in rows {
                hits.push(r?);
            }
        }
        Ok(hits)
    }

    // ---- instrument_prefs ----

    pub fn upsert_instrument_prefs(&self, rec: &InstrumentPrefsRecord) -> Result<(), EngineError> {
        self.conn.execute(
            "INSERT INTO instrument_prefs (
                inst_id, inst_profile_id, display_name, midi_in_port, midi_out_port,
                sysex_device_id, packet_delay_ms, soft_thru, tier2b_enabled,
                default_view_id, checklist_ack_json, updated_at
             ) VALUES (?1, ?2, ?3, ?4, ?5, ?6, ?7, ?8, ?9, ?10, ?11, ?12)
             ON CONFLICT(inst_id) DO UPDATE SET
                inst_profile_id = excluded.inst_profile_id,
                display_name = excluded.display_name,
                midi_in_port = excluded.midi_in_port,
                midi_out_port = excluded.midi_out_port,
                sysex_device_id = excluded.sysex_device_id,
                packet_delay_ms = excluded.packet_delay_ms,
                soft_thru = excluded.soft_thru,
                tier2b_enabled = excluded.tier2b_enabled,
                default_view_id = excluded.default_view_id,
                checklist_ack_json = excluded.checklist_ack_json,
                updated_at = excluded.updated_at",
            params![
                rec.inst_id,
                rec.inst_profile_id,
                rec.display_name,
                rec.midi_in_port,
                rec.midi_out_port,
                rec.sysex_device_id as i64,
                rec.packet_delay_ms as i64,
                rec.soft_thru,
                rec.tier2b_enabled as i64,
                rec.default_view_id,
                rec.checklist_ack_json,
                rec.updated_at,
            ],
        )?;
        Ok(())
    }

    pub fn get_instrument_prefs(
        &self,
        inst_id: &str,
    ) -> Result<Option<InstrumentPrefsRecord>, EngineError> {
        self.conn
            .query_row(
                "SELECT inst_id, inst_profile_id, display_name, midi_in_port, midi_out_port,
                        sysex_device_id, packet_delay_ms, soft_thru, tier2b_enabled,
                        default_view_id, checklist_ack_json, updated_at
                 FROM instrument_prefs WHERE inst_id = ?1",
                params![inst_id],
                |r| {
                    Ok(InstrumentPrefsRecord {
                        inst_id: r.get(0)?,
                        inst_profile_id: r.get(1)?,
                        display_name: r.get(2)?,
                        midi_in_port: r.get(3)?,
                        midi_out_port: r.get(4)?,
                        sysex_device_id: r.get::<_, i64>(5)? as u8,
                        packet_delay_ms: r.get::<_, i64>(6)? as u32,
                        soft_thru: r.get(7)?,
                        tier2b_enabled: r.get::<_, i64>(8)? != 0,
                        default_view_id: r.get(9)?,
                        checklist_ack_json: r.get(10)?,
                        updated_at: r.get(11)?,
                    })
                },
            )
            .optional()
            .map_err(Into::into)
    }

    // ---- saved_configs ----

    pub fn save_config(&self, rec: &SavedConfigRecord) -> Result<(), EngineError> {
        // Enforce readonly protection atomically inside SQL (no TOCTOU window).
        let rows = self.conn.execute(
            "INSERT INTO saved_configs (
                config_id, name, kind, owner_project_key, readonly, inst_id,
                part_scope, view_id, state_json, notes, updated_at
             ) VALUES (?1, ?2, ?3, ?4, ?5, ?6, ?7, ?8, ?9, ?10, ?11)
             ON CONFLICT(config_id) DO UPDATE SET
                name = excluded.name,
                kind = excluded.kind,
                owner_project_key = excluded.owner_project_key,
                readonly = excluded.readonly,
                inst_id = excluded.inst_id,
                part_scope = excluded.part_scope,
                view_id = excluded.view_id,
                state_json = excluded.state_json,
                notes = excluded.notes,
                updated_at = excluded.updated_at
             WHERE saved_configs.readonly = 0",
            params![
                rec.config_id,
                rec.name,
                rec.kind,
                rec.owner_project_key,
                rec.readonly as i64,
                rec.inst_id,
                rec.part_scope,
                rec.view_id,
                rec.state_json,
                rec.notes,
                rec.updated_at,
            ],
        )?;
        if rows == 0 {
            return Err(EngineError::ReadonlyConfig(rec.config_id.clone()));
        }
        Ok(())
    }

    pub fn get_config(&self, config_id: &str) -> Result<Option<SavedConfigRecord>, EngineError> {
        self.conn
            .query_row(
                "SELECT config_id, name, kind, owner_project_key, readonly, inst_id,
                        part_scope, view_id, state_json, notes, updated_at
                 FROM saved_configs WHERE config_id = ?1",
                params![config_id],
                |r| {
                    Ok(SavedConfigRecord {
                        config_id: r.get(0)?,
                        name: r.get(1)?,
                        kind: r.get(2)?,
                        owner_project_key: r.get(3)?,
                        readonly: r.get::<_, i64>(4)? != 0,
                        inst_id: r.get(5)?,
                        part_scope: r.get(6)?,
                        view_id: r.get(7)?,
                        state_json: r.get(8)?,
                        notes: r.get(9)?,
                        updated_at: r.get(10)?,
                    })
                },
            )
            .optional()
            .map_err(Into::into)
    }

    pub fn delete_config(&self, config_id: &str) -> Result<bool, EngineError> {
        self.with_immediate_tx(|| {
            let rows = self.conn.execute(
                "DELETE FROM saved_configs WHERE config_id = ?1 AND readonly = 0",
                params![config_id],
            )?;
            if rows > 0 {
                return Ok(true);
            }
            if let Some(existing) = self.get_config(config_id)?
                && existing.readonly
            {
                return Err(EngineError::ReadonlyConfig(config_id.to_string()));
            }
            Ok(false)
        })
    }

    // ---- slot_leases (Tier 2B SHA-256 scratch Flash ledger) ----

    pub fn find_slot_lease_by_sha256(
        &self,
        inst_id: &str,
        blob_sha256: &str,
    ) -> Result<Option<SlotLeaseRecord>, EngineError> {
        self.conn
            .query_row(
                "SELECT inst_id, slot_index, global_index, bank_cc0, bank_cc32, slot_num,
                        blob_sha256, owner_project_key, part, rom_id, write_count,
                        written_at, last_used_at
                 FROM slot_leases
                 WHERE inst_id = ?1 AND blob_sha256 = ?2
                 ORDER BY last_used_at DESC LIMIT 1",
                params![inst_id, blob_sha256],
                map_slot_lease,
            )
            .optional()
            .map_err(Into::into)
    }

    pub fn touch_slot_lease(
        &self,
        inst_id: &str,
        slot_index: u16,
        now_ms: i64,
    ) -> Result<(), EngineError> {
        self.conn.execute(
            "UPDATE slot_leases SET last_used_at = ?3 WHERE inst_id = ?1 AND slot_index = ?2",
            params![inst_id, slot_index as i64, now_ms],
        )?;
        Ok(())
    }

    pub fn upsert_slot_lease(&self, rec: &SlotLeaseRecord) -> Result<(), EngineError> {
        self.conn.execute(
            "INSERT INTO slot_leases (
                inst_id, slot_index, global_index, bank_cc0, bank_cc32, slot_num,
                blob_sha256, owner_project_key, part, rom_id, write_count,
                written_at, last_used_at
             ) VALUES (?1, ?2, ?3, ?4, ?5, ?6, ?7, ?8, ?9, ?10, ?11, ?12, ?13)
             ON CONFLICT(inst_id, slot_index) DO UPDATE SET
                global_index = excluded.global_index,
                bank_cc0 = excluded.bank_cc0,
                bank_cc32 = excluded.bank_cc32,
                slot_num = excluded.slot_num,
                blob_sha256 = excluded.blob_sha256,
                owner_project_key = excluded.owner_project_key,
                part = excluded.part,
                rom_id = excluded.rom_id,
                write_count = slot_leases.write_count + 1,
                written_at = excluded.written_at,
                last_used_at = excluded.last_used_at",
            params![
                rec.inst_id,
                rec.slot_index as i64,
                rec.global_index as i64,
                rec.bank_cc0 as i64,
                rec.bank_cc32 as i64,
                rec.slot_num as i64,
                rec.blob_sha256,
                rec.owner_project_key,
                rec.part.map(|p| p as i64),
                rec.rom_id as i64,
                rec.write_count.max(1) as i64,
                rec.written_at,
                rec.last_used_at,
            ],
        )?;
        Ok(())
    }

    pub fn list_slot_leases(&self, inst_id: &str) -> Result<Vec<SlotLeaseRecord>, EngineError> {
        let mut stmt = self.conn.prepare(
            "SELECT inst_id, slot_index, global_index, bank_cc0, bank_cc32, slot_num,
                    blob_sha256, owner_project_key, part, rom_id, write_count,
                    written_at, last_used_at
             FROM slot_leases WHERE inst_id = ?1 ORDER BY slot_index ASC",
        )?;
        let rows = stmt.query_map(params![inst_id], map_slot_lease)?;
        let mut out = Vec::new();
        for r in rows {
            out.push(r?);
        }
        Ok(out)
    }

    /// Picks the first unused scratch slot, or evicts the least-recently-used (`last_used_at`).
    pub fn allocate_lru_scratch_slot(
        &self,
        inst_id: &str,
        scratch: &ScratchUserSlots,
    ) -> Result<(u16, u16, u16), EngineError> {
        if scratch.slot_end < scratch.slot_start {
            return Err(EngineError::ScratchSlotsUnavailable);
        }
        let capacity = (scratch.slot_end as u32) - (scratch.slot_start as u32) + 1;
        let leases = self.list_slot_leases(inst_id)?;
        let valid_leases: Vec<&SlotLeaseRecord> = leases
            .iter()
            .filter(|l| (l.slot_index as u32) < capacity)
            .collect();
        for idx_u32 in 0..capacity {
            let Ok(idx) = u16::try_from(idx_u32) else {
                break;
            };
            if !valid_leases.iter().any(|l| l.slot_index == idx) {
                let slot_num = scratch
                    .slot_start
                    .checked_add(idx)
                    .ok_or(EngineError::ScratchSlotsUnavailable)?;
                let global_idx = scratch
                    .global_index_start
                    .checked_add(idx)
                    .ok_or(EngineError::ScratchSlotsUnavailable)?;
                return Ok((idx, slot_num, global_idx));
            }
        }
        let lru = valid_leases
            .iter()
            .min_by_key(|l| (l.last_used_at, l.slot_index))
            .map(|l| l.slot_index)
            .unwrap_or(0);
        let slot_num = scratch
            .slot_start
            .checked_add(lru)
            .ok_or(EngineError::ScratchSlotsUnavailable)?;
        let global_idx = scratch
            .global_index_start
            .checked_add(lru)
            .ok_or(EngineError::ScratchSlotsUnavailable)?;
        Ok((lru, slot_num, global_idx))
    }

    // ---- ui_views ----

    pub fn upsert_ui_view(&self, rec: &UiViewRecord) -> Result<(), EngineError> {
        self.conn.execute(
            "INSERT INTO ui_views (view_id, name, targets_json, view_json, is_builtin, updated_at)
             VALUES (?1, ?2, ?3, ?4, ?5, ?6)
             ON CONFLICT(view_id) DO UPDATE SET
                name = excluded.name,
                targets_json = excluded.targets_json,
                view_json = excluded.view_json,
                is_builtin = excluded.is_builtin,
                updated_at = excluded.updated_at",
            params![
                rec.view_id,
                rec.name,
                rec.targets_json,
                rec.view_json,
                rec.is_builtin as i64,
                rec.updated_at,
            ],
        )?;
        Ok(())
    }

    pub fn list_ui_views(&self) -> Result<Vec<UiViewRecord>, EngineError> {
        let mut stmt = self.conn.prepare(
            "SELECT view_id, name, targets_json, view_json, is_builtin, updated_at
             FROM ui_views ORDER BY is_builtin DESC, name ASC",
        )?;
        let rows = stmt.query_map([], |r| {
            Ok(UiViewRecord {
                view_id: r.get(0)?,
                name: r.get(1)?,
                targets_json: r.get(2)?,
                view_json: r.get(3)?,
                is_builtin: r.get::<_, i64>(4)? != 0,
                updated_at: r.get(5)?,
            })
        })?;
        let mut out = Vec::new();
        for r in rows {
            out.push(r?);
        }
        Ok(out)
    }

    pub fn get_ui_view(&self, view_id: &str) -> Result<Option<UiViewRecord>, EngineError> {
        let mut stmt = self.conn.prepare(
            "SELECT view_id, name, targets_json, view_json, is_builtin, updated_at
             FROM ui_views WHERE view_id = ?1",
        )?;
        let mut rows = stmt.query_map([view_id], |r| {
            Ok(UiViewRecord {
                view_id: r.get(0)?,
                name: r.get(1)?,
                targets_json: r.get(2)?,
                view_json: r.get(3)?,
                is_builtin: r.get::<_, i64>(4)? != 0,
                updated_at: r.get(5)?,
            })
        })?;
        match rows.next() {
            Some(row) => Ok(Some(row?)),
            None => Ok(None),
        }
    }

    /// Deletes a non-builtin `ui_views` row (`is_builtin = 0`), returning `true` if deleted.
    pub fn delete_ui_view(&self, view_id: &str) -> Result<bool, EngineError> {
        let deleted = self.conn.execute(
            "DELETE FROM ui_views WHERE view_id = ?1 AND is_builtin = 0",
            [view_id],
        )?;
        Ok(deleted > 0)
    }

    // ---- v0.2 Software-First Patch CRUD (PatchDto) ----

    /// Lists or searches patches for `inst_profile_id`, returning `PatchDto` tagged with `inst_id`.
    pub fn list_patches(
        &self,
        inst_id: &str,
        inst_profile_id: &str,
        query: Option<&str>,
        tag: Option<&str>,
    ) -> Result<Vec<PatchDto>, EngineError> {
        let q = query.map(str::trim).filter(|s| !s.is_empty());
        let tag_filter = tag.map(|s| s.trim().to_ascii_lowercase()).filter(|s| !s.is_empty());
        let fts_query = q.map(sanitize_fts_query).unwrap_or_default();

        let mut patches = Vec::new();
        if fts_query.is_empty() {
            let mut stmt = self.conn.prepare(
                "SELECT preset_id, inst_profile_id, name, category, source_bank, tags,
                        rom_id, is_favorite, updated_at,
                        params_json, custom_labels_json, hw_bank_id, hw_slot,
                        hw_rom_id, hw_synced_sha256, hw_sync_state
                 FROM presets
                 WHERE inst_profile_id = ?1
                 ORDER BY updated_at DESC, name ASC",
            )?;
            let rows = stmt.query_map(params![inst_profile_id], |row| {
                map_patch_dto(row, inst_id)
            })?;
            for r in rows {
                patches.push(r?);
            }
        } else {
            let mut stmt = self.conn.prepare(
                "SELECT p.preset_id, p.inst_profile_id, p.name, p.category, p.source_bank, p.tags,
                        p.rom_id, p.is_favorite, p.updated_at,
                        p.params_json, p.custom_labels_json, p.hw_bank_id, p.hw_slot,
                        p.hw_rom_id, p.hw_synced_sha256, p.hw_sync_state
                 FROM presets_fts f
                 JOIN presets p ON p.rowid = f.rowid
                 WHERE presets_fts MATCH ?1 AND p.inst_profile_id = ?2
                 ORDER BY rank, p.updated_at DESC",
            )?;
            let rows = stmt.query_map(params![fts_query, inst_profile_id], |row| {
                map_patch_dto(row, inst_id)
            })?;
            for r in rows {
                patches.push(r?);
            }
        }

        if let Some(t) = tag_filter {
            patches.retain(|p| p.tags.iter().any(|x| x.to_ascii_lowercase() == t));
        }

        Ok(patches)
    }

    pub fn get_patch(
        &self,
        inst_id: &str,
        preset_id: &str,
    ) -> Result<Option<PatchDto>, EngineError> {
        self.conn
            .query_row(
                "SELECT preset_id, inst_profile_id, name, category, source_bank, tags,
                        rom_id, is_favorite, updated_at,
                        params_json, custom_labels_json, hw_bank_id, hw_slot,
                        hw_rom_id, hw_synced_sha256, hw_sync_state
                 FROM presets WHERE preset_id = ?1",
                params![preset_id],
                |row| map_patch_dto(row, inst_id),
            )
            .optional()
            .map_err(Into::into)
    }

    /// Profile-scoped patch lookup preventing cross-instrument patch reads (`#45 P1-13`).
    pub fn get_patch_for_profile(
        &self,
        inst_id: &str,
        inst_profile_id: &str,
        preset_id: &str,
    ) -> Result<Option<PatchDto>, EngineError> {
        self.conn
            .query_row(
                "SELECT preset_id, inst_profile_id, name, category, source_bank, tags,
                        rom_id, is_favorite, updated_at,
                        params_json, custom_labels_json, hw_bank_id, hw_slot,
                        hw_rom_id, hw_synced_sha256, hw_sync_state
                 FROM presets WHERE preset_id = ?1 AND inst_profile_id = ?2",
                params![preset_id, inst_profile_id],
                |row| map_patch_dto(row, inst_id),
            )
            .optional()
            .map_err(Into::into)
    }

    /// Profile-scoped patch deletion preventing cross-instrument patch deletes (`#45 P1-13`).
    pub fn delete_patch_for_profile(
        &self,
        inst_profile_id: &str,
        preset_id: &str,
    ) -> Result<bool, EngineError> {
        let rows = self.conn.execute(
            "DELETE FROM presets WHERE preset_id = ?1 AND inst_profile_id = ?2",
            params![preset_id, inst_profile_id],
        )?;
        Ok(rows > 0)
    }

    /// Inserts or updates a software patch. When `input.as_copy` is true, always mints a new ID.
    pub fn upsert_patch(
        &self,
        inst_id: &str,
        inst_profile_id: &str,
        input: &UpsertPatchInput,
    ) -> Result<PatchDto, EngineError> {
        let name = input.name.trim();
        if name.is_empty() {
            return Err(EngineError::Validation("patch name must not be empty".into()));
        }
        let now_ms = now_unix_ms();
        let preset_id = if input.as_copy {
            format!("patch-{inst_id}-{now_ms}-{}", next_local_nonce())
        } else {
            match input.preset_id.as_deref().map(str::trim).filter(|s| !s.is_empty()) {
                Some(id) => id.to_string(),
                None => format!("patch-{inst_id}-{now_ms}-{}", next_local_nonce()),
            }
        };

        let existing = self.get_preset(&preset_id)?;
        if let Some(ref ex) = existing
            && ex.inst_profile_id != inst_profile_id
        {
            return Err(EngineError::Validation(format!(
                "patch '{preset_id}' belongs to profile '{}', cannot overwrite from '{inst_profile_id}'",
                ex.inst_profile_id
            )));
        }
        let raw_blob = input
            .raw_blob
            .clone()
            .or_else(|| existing.as_ref().map(|e| e.raw_blob.clone()))
            .unwrap_or_default();

        let params_json = serde_json::to_string(&input.params)?;
        let labels_json = serde_json::to_string(&input.custom_labels)?;
        let tags_str = input
            .tags
            .iter()
            .map(|s| s.trim())
            .filter(|s| !s.is_empty())
            .collect::<Vec<_>>()
            .join(",");
        let category = input.category.clone().unwrap_or_default();
        let source_bank = input
            .source_bank
            .clone()
            .unwrap_or_else(|| "software".into());

        // Compute unique sha256 while preserving the table's UNIQUE (inst_profile_id, sha256) constraint.
        let base_sha = if !raw_blob.is_empty() {
            sha256_hex(&raw_blob)
        } else {
            sha256_hex(format!("sw:{preset_id}:{params_json}").as_bytes())
        };
        let collision: Option<String> = self
            .conn
            .query_row(
                "SELECT preset_id FROM presets WHERE inst_profile_id = ?1 AND sha256 = ?2",
                params![inst_profile_id, &base_sha],
                |r| r.get(0),
            )
            .optional()?;
        let row_sha = match collision {
            Some(owner) if owner != preset_id => {
                sha256_hex(format!("sw-copy:{preset_id}:{base_sha}:{now_ms}").as_bytes())
            }
            _ => base_sha,
        };

        let (hw_bank_id, hw_slot, hw_rom_id, hw_synced_sha256, hw_sync_state) = match &input.hw_link {
            Some(link) => (
                Some(link.bank_id.clone()),
                Some(link.slot as i64),
                link.rom_id.map(|r| r as i64),
                link.raw_sha256.clone(),
                sync_state_to_str(link.sync_state).to_string(),
            ),
            None => (None, None, None, None, "unlinked".to_string()),
        };

        let rom_id = hw_rom_id.or_else(|| existing.as_ref().and_then(|e| e.rom_id));
        let created_at = existing.as_ref().map(|e| e.created_at).unwrap_or(now_ms);

        self.conn.execute(
            "INSERT INTO presets (
                preset_id, inst_profile_id, name, category, source_bank, tags,
                rom_id, raw_blob, sha256, is_favorite, created_at, updated_at,
                params_json, custom_labels_json, hw_bank_id, hw_slot,
                hw_rom_id, hw_synced_sha256, hw_sync_state
             ) VALUES (?1, ?2, ?3, ?4, ?5, ?6, ?7, ?8, ?9, ?10, ?11, ?12, ?13, ?14, ?15, ?16, ?17, ?18, ?19)
             ON CONFLICT(preset_id) DO UPDATE SET
                inst_profile_id = excluded.inst_profile_id,
                name = excluded.name,
                category = excluded.category,
                source_bank = excluded.source_bank,
                tags = excluded.tags,
                rom_id = excluded.rom_id,
                raw_blob = excluded.raw_blob,
                sha256 = excluded.sha256,
                is_favorite = excluded.is_favorite,
                updated_at = excluded.updated_at,
                params_json = excluded.params_json,
                custom_labels_json = excluded.custom_labels_json,
                hw_bank_id = excluded.hw_bank_id,
                hw_slot = excluded.hw_slot,
                hw_rom_id = excluded.hw_rom_id,
                hw_synced_sha256 = excluded.hw_synced_sha256,
                hw_sync_state = excluded.hw_sync_state",
            params![
                preset_id,
                inst_profile_id,
                name,
                category,
                source_bank,
                tags_str,
                rom_id,
                raw_blob,
                row_sha,
                input.is_favorite as i64,
                created_at,
                now_ms,
                params_json,
                labels_json,
                hw_bank_id,
                hw_slot,
                hw_rom_id,
                hw_synced_sha256,
                hw_sync_state,
            ],
        )?;

        self.get_patch(inst_id, &preset_id)?
            .ok_or_else(|| EngineError::NotFound(format!("patch '{preset_id}'")))
    }

    pub fn update_patch_hw_link(
        &self,
        preset_id: &str,
        link: &HwLinkDto,
        raw_blob: Option<&[u8]>,
    ) -> Result<(), EngineError> {
        let now_ms = now_unix_ms();
        if let Some(blob) = raw_blob {
            self.conn.execute(
                "UPDATE presets
                 SET hw_bank_id = ?2, hw_slot = ?3, hw_rom_id = ?4,
                     hw_synced_sha256 = ?5, hw_sync_state = ?6,
                     raw_blob = ?7, updated_at = ?8
                 WHERE preset_id = ?1",
                params![
                    preset_id,
                    link.bank_id,
                    link.slot as i64,
                    link.rom_id.map(|r| r as i64),
                    link.raw_sha256,
                    sync_state_to_str(link.sync_state),
                    blob,
                    now_ms,
                ],
            )?;
        } else {
            self.conn.execute(
                "UPDATE presets
                 SET hw_bank_id = ?2, hw_slot = ?3, hw_rom_id = ?4,
                     hw_synced_sha256 = ?5, hw_sync_state = ?6, updated_at = ?7
                 WHERE preset_id = ?1",
                params![
                    preset_id,
                    link.bank_id,
                    link.slot as i64,
                    link.rom_id.map(|r| r as i64),
                    link.raw_sha256,
                    sync_state_to_str(link.sync_state),
                    now_ms,
                ],
            )?;
        }
        Ok(())
    }

    // ---- v0.2 Instrument Settings (SettingsDto) ----

    /// Returns the persisted secondary 5-pin DIN output port (`Port B`, Parts 17..32) for `inst_id`.
    pub fn get_midi_out_port_b(&self, inst_id: &str) -> Result<Option<String>, EngineError> {
        let row: Option<Option<String>> = self
            .conn
            .query_row(
                "SELECT midi_out_port_b FROM instrument_prefs WHERE inst_id = ?1",
                params![inst_id],
                |r| r.get(0),
            )
            .optional()?;
        Ok(row.flatten())
    }

    pub fn get_settings(
        &self,
        inst_id: &str,
        inst_profile_id: &str,
        default_display_name: &str,
        default_device_id: u8,
        default_packet_delay_ms: u32,
    ) -> Result<SettingsDto, EngineError> {
        let row_json = self
            .conn
            .query_row(
                "SELECT inst_id, display_name, midi_in_port, midi_out_port, midi_out_port_b,
                        sysex_device_id, packet_delay_ms, soft_thru, tier2b_enabled,
                        experimental_hw_write, default_view_id, ui_prefs_json,
                        midi_learn_json, custom_labels_json, checklist_ack_json, updated_at
                 FROM instrument_prefs WHERE inst_id = ?1",
                params![inst_id],
                |r| {
                    let ui_prefs_raw: String = r.get(11)?;
                    let ui_prefs: UiPrefsBlob =
                        serde_json::from_str(&ui_prefs_raw).unwrap_or_default();
                    let midi_learn_raw: String = r.get(12)?;
                    let midi_learn_bindings: serde_json::Value =
                        serde_json::from_str(&midi_learn_raw)
                            .unwrap_or_else(|_| serde_json::json!({}));
                    let labels_raw: String = r.get(13)?;
                    let custom_labels: BTreeMap<String, String> =
                        serde_json::from_str(&labels_raw).unwrap_or_default();
                    let ack_raw: String = r.get(14)?;
                    let checklist_ack = ack_raw.contains("\"acked\":true")
                        || ack_raw.contains("\"acknowledged\":true")
                        || ack_raw == "true";
                    let updated_ms: i64 = r.get(15)?;
                    Ok(serde_json::json!({
                        "inst_id": r.get::<_, String>(0)?,
                        "display_name": r.get::<_, String>(1)?,
                        "midi_in_port": r.get::<_, Option<String>>(2)?,
                        "midi_out_port": r.get::<_, Option<String>>(3)?,
                        "midi_out_port_b": r.get::<_, Option<String>>(4)?,
                        "sysex_device_id": r.get::<_, i64>(5)? as u8,
                        "packet_delay_ms": r.get::<_, i64>(6)? as u32,
                        "soft_thru": r.get::<_, String>(7)?,
                        "tier2b_enabled": r.get::<_, i64>(8)? != 0,
                        "experimental_hw_write": r.get::<_, i64>(9)? != 0,
                        "default_view_id": r.get::<_, Option<String>>(10)?,
                        "theme_id": ui_prefs.theme_id,
                        "layout_id": ui_prefs.layout_id,
                        "complexity": ui_prefs.complexity,
                        "midi_learn_bindings": midi_learn_bindings,
                        "custom_labels": custom_labels,
                        "checklist_ack": checklist_ack,
                        "updated_at": format!("{}.{:03}Z", updated_ms / 1000, updated_ms % 1000),
                    }))
                },
            )
            .optional()?;

        let val = row_json.unwrap_or_else(|| {
            let disp = if default_display_name.is_empty() {
                inst_profile_id.to_string()
            } else {
                default_display_name.to_string()
            };
            serde_json::json!({
                "inst_id": inst_id,
                "display_name": disp,
                "midi_in_port": serde_json::Value::Null,
                "midi_out_port": serde_json::Value::Null,
                "midi_out_port_b": serde_json::Value::Null,
                "sysex_device_id": default_device_id.min(126),
                "packet_delay_ms": default_packet_delay_ms,
                "soft_thru": "auto",
                "tier2b_enabled": false,
                "experimental_hw_write": false,
                "default_view_id": serde_json::Value::Null,
                "theme_id": serde_json::Value::Null,
                "layout_id": serde_json::Value::Null,
                "complexity": serde_json::Value::Null,
                "midi_learn_bindings": {},
                "custom_labels": {},
                "checklist_ack": false,
                "updated_at": "",
            })
        });
        Ok(serde_json::from_value(val)?)
    }

    pub fn put_settings(
        &self,
        inst_profile_id: &str,
        settings: &SettingsDto,
    ) -> Result<SettingsDto, EngineError> {
        if settings.sysex_device_id > 126 {
            return Err(EngineError::Validation(format!(
                "sysex_device_id {} must be in 0..=126 (0x7F broadcast refused)",
                settings.sysex_device_id
            )));
        }
        if !matches!(settings.soft_thru.as_str(), "auto" | "on" | "off") {
            return Err(EngineError::Validation(format!(
                "invalid soft_thru '{}'; expected 'auto', 'on', or 'off'",
                settings.soft_thru
            )));
        }
        let settings_val = serde_json::to_value(settings)?;
        let midi_out_port_b: Option<String> = settings_val
            .get("midi_out_port_b")
            .and_then(|v| v.as_str())
            .map(str::to_string);
        let ui_prefs_json = serde_json::to_string(&UiPrefsBlob {
            theme_id: settings.theme_id.clone(),
            layout_id: settings.layout_id.clone(),
            complexity: settings.complexity.clone(),
        })?;
        let midi_learn_json = serde_json::to_string(&settings.midi_learn_bindings)?;
        let custom_labels_json = serde_json::to_string(&settings.custom_labels)?;
        let checklist_ack_json = if settings.checklist_ack {
            "{\"acked\":true}".to_string()
        } else {
            "{}".to_string()
        };
        let now_ms = now_unix_ms();

        self.conn.execute(
            "INSERT INTO instrument_prefs (
                inst_id, inst_profile_id, display_name, midi_in_port, midi_out_port, midi_out_port_b,
                sysex_device_id, packet_delay_ms, soft_thru, tier2b_enabled,
                experimental_hw_write, default_view_id, ui_prefs_json,
                midi_learn_json, custom_labels_json, checklist_ack_json, updated_at
             ) VALUES (?1, ?2, ?3, ?4, ?5, ?6, ?7, ?8, ?9, ?10, ?11, ?12, ?13, ?14, ?15, ?16, ?17)
             ON CONFLICT(inst_id) DO UPDATE SET
                inst_profile_id = excluded.inst_profile_id,
                display_name = excluded.display_name,
                midi_in_port = excluded.midi_in_port,
                midi_out_port = excluded.midi_out_port,
                midi_out_port_b = excluded.midi_out_port_b,
                sysex_device_id = excluded.sysex_device_id,
                packet_delay_ms = excluded.packet_delay_ms,
                soft_thru = excluded.soft_thru,
                tier2b_enabled = excluded.tier2b_enabled,
                experimental_hw_write = excluded.experimental_hw_write,
                default_view_id = excluded.default_view_id,
                ui_prefs_json = excluded.ui_prefs_json,
                midi_learn_json = excluded.midi_learn_json,
                custom_labels_json = excluded.custom_labels_json,
                checklist_ack_json = excluded.checklist_ack_json,
                updated_at = excluded.updated_at",
            params![
                settings.inst_id,
                inst_profile_id,
                settings.display_name,
                settings.midi_in_port,
                settings.midi_out_port,
                midi_out_port_b,
                settings.sysex_device_id as i64,
                settings.packet_delay_ms as i64,
                settings.soft_thru,
                settings.tier2b_enabled as i64,
                settings.experimental_hw_write as i64,
                settings.default_view_id,
                ui_prefs_json,
                midi_learn_json,
                custom_labels_json,
                checklist_ack_json,
                now_ms,
            ],
        )?;

        self.get_settings(
            &settings.inst_id,
            inst_profile_id,
            &settings.display_name,
            settings.sysex_device_id,
            settings.packet_delay_ms,
        )
    }

    pub fn list_configs(
        &self,
        inst_id: Option<&str>,
    ) -> Result<Vec<SavedConfigRecord>, EngineError> {
        let mut out = Vec::new();
        if let Some(id) = inst_id {
            let mut stmt = self.conn.prepare(
                "SELECT config_id, name, kind, owner_project_key, readonly, inst_id,
                        part_scope, view_id, state_json, notes, updated_at
                 FROM saved_configs WHERE inst_id = ?1 ORDER BY updated_at DESC, name ASC",
            )?;
            let rows = stmt.query_map(params![id], map_saved_config)?;
            for r in rows {
                out.push(r?);
            }
        } else {
            let mut stmt = self.conn.prepare(
                "SELECT config_id, name, kind, owner_project_key, readonly, inst_id,
                        part_scope, view_id, state_json, notes, updated_at
                 FROM saved_configs ORDER BY updated_at DESC, name ASC",
            )?;
            let rows = stmt.query_map([], map_saved_config)?;
            for r in rows {
                out.push(r?);
            }
        }
        Ok(out)
    }

    pub fn list_all_settings(&self) -> Result<Vec<SettingsDto>, EngineError> {
        let mut stmt = self
            .conn
            .prepare("SELECT inst_id, inst_profile_id, display_name, sysex_device_id, packet_delay_ms FROM instrument_prefs ORDER BY inst_id ASC")?;
        let keys: Vec<(String, String, String, u8, u32)> = stmt
            .query_map([], |r| {
                Ok((
                    r.get(0)?,
                    r.get(1)?,
                    r.get(2)?,
                    r.get::<_, i64>(3)? as u8,
                    r.get::<_, i64>(4)? as u32,
                ))
            })?
            .collect::<Result<Vec<_>, _>>()?;
        let mut out = Vec::with_capacity(keys.len());
        for (inst_id, prof_id, name, dev_id, delay) in keys {
            out.push(self.get_settings(&inst_id, &prof_id, &name, dev_id, delay)?);
        }
        Ok(out)
    }

    // ---- hw_slots (hardware slot cache) ----

    pub fn upsert_hw_slot(&self, rec: &HwSlotRecord) -> Result<(), EngineError> {
        let sha = rec
            .sha256
            .clone()
            .or_else(|| rec.raw_blob.as_deref().map(sha256_hex));
        self.conn.execute(
            "INSERT INTO hw_slots (
                inst_id, bank_id, slot, rom_id, name, category,
                writable, reserved, raw_blob, sha256, scanned_at
             ) VALUES (?1, ?2, ?3, ?4, ?5, ?6, ?7, ?8, ?9, ?10, ?11)
             ON CONFLICT(inst_id, bank_id, slot) DO UPDATE SET
                rom_id = excluded.rom_id,
                name = excluded.name,
                category = excluded.category,
                writable = excluded.writable,
                reserved = excluded.reserved,
                raw_blob = COALESCE(excluded.raw_blob, hw_slots.raw_blob),
                sha256 = COALESCE(excluded.sha256, hw_slots.sha256),
                scanned_at = excluded.scanned_at",
            params![
                rec.inst_id,
                rec.bank_id,
                rec.slot as i64,
                rec.rom_id.map(|r| r as i64),
                rec.name,
                rec.category,
                rec.writable as i64,
                rec.reserved as i64,
                rec.raw_blob,
                sha,
                rec.scanned_at,
            ],
        )?;
        Ok(())
    }

    pub fn get_hw_slot(
        &self,
        inst_id: &str,
        bank_id: &str,
        slot: u16,
    ) -> Result<Option<HwSlotRecord>, EngineError> {
        self.conn
            .query_row(
                "SELECT inst_id, bank_id, slot, rom_id, name, category,
                        writable, reserved, raw_blob, sha256, scanned_at
                 FROM hw_slots WHERE inst_id = ?1 AND bank_id = ?2 AND slot = ?3",
                params![inst_id, bank_id, slot as i64],
                map_hw_slot,
            )
            .optional()
            .map_err(Into::into)
    }

    pub fn list_hw_slots(
        &self,
        inst_id: &str,
        bank_id: Option<&str>,
    ) -> Result<Vec<HwSlotRecord>, EngineError> {
        let mut out = Vec::new();
        if let Some(b) = bank_id {
            let mut stmt = self.conn.prepare(
                "SELECT inst_id, bank_id, slot, rom_id, name, category,
                        writable, reserved, raw_blob, sha256, scanned_at
                 FROM hw_slots
                 WHERE inst_id = ?1 AND bank_id = ?2
                 ORDER BY slot ASC",
            )?;
            let rows = stmt.query_map(params![inst_id, b], map_hw_slot)?;
            for r in rows {
                out.push(r?);
            }
        } else {
            let mut stmt = self.conn.prepare(
                "SELECT inst_id, bank_id, slot, rom_id, name, category,
                        writable, reserved, raw_blob, sha256, scanned_at
                 FROM hw_slots
                 WHERE inst_id = ?1
                 ORDER BY bank_id ASC, slot ASC",
            )?;
            let rows = stmt.query_map(params![inst_id], map_hw_slot)?;
            for r in rows {
                out.push(r?);
            }
        }
        Ok(out)
    }

    // ---- hw_slot_backups (pre-overwrite safety net) ----

    pub fn insert_hw_backup(&self, rec: &HwSlotBackupRecord) -> Result<(), EngineError> {
        let sha = if rec.sha256.is_empty() {
            sha256_hex(&rec.raw_blob)
        } else {
            rec.sha256.clone()
        };
        self.conn.execute(
            "INSERT INTO hw_slot_backups (
                backup_id, inst_id, bank_id, slot, rom_id, name, raw_blob, sha256, reason, created_at
             ) VALUES (?1, ?2, ?3, ?4, ?5, ?6, ?7, ?8, ?9, ?10)",
            params![
                rec.backup_id,
                rec.inst_id,
                rec.bank_id,
                rec.slot as i64,
                rec.rom_id.map(|r| r as i64),
                rec.name,
                rec.raw_blob,
                sha,
                rec.reason,
                rec.created_at,
            ],
        )?;
        Ok(())
    }

    pub fn get_hw_backup(&self, backup_id: &str) -> Result<Option<HwSlotBackupRecord>, EngineError> {
        self.conn
            .query_row(
                "SELECT backup_id, inst_id, bank_id, slot, rom_id, name, raw_blob, sha256, reason, created_at
                 FROM hw_slot_backups WHERE backup_id = ?1",
                params![backup_id],
                map_hw_backup,
            )
            .optional()
            .map_err(Into::into)
    }

    pub fn list_hw_backups(
        &self,
        inst_id: &str,
        bank_id: Option<&str>,
        slot: Option<u16>,
    ) -> Result<Vec<HwSlotBackupRecord>, EngineError> {
        let mut out = Vec::new();
        match (bank_id, slot) {
            (Some(b), Some(s)) => {
                let mut stmt = self.conn.prepare(
                    "SELECT backup_id, inst_id, bank_id, slot, rom_id, name, raw_blob, sha256, reason, created_at
                     FROM hw_slot_backups WHERE inst_id = ?1 AND bank_id = ?2 AND slot = ?3
                     ORDER BY created_at DESC",
                )?;
                let rows = stmt.query_map(params![inst_id, b, s as i64], map_hw_backup)?;
                for r in rows {
                    out.push(r?);
                }
            }
            (Some(b), None) => {
                let mut stmt = self.conn.prepare(
                    "SELECT backup_id, inst_id, bank_id, slot, rom_id, name, raw_blob, sha256, reason, created_at
                     FROM hw_slot_backups WHERE inst_id = ?1 AND bank_id = ?2
                     ORDER BY created_at DESC",
                )?;
                let rows = stmt.query_map(params![inst_id, b], map_hw_backup)?;
                for r in rows {
                    out.push(r?);
                }
            }
            _ => {
                let mut stmt = self.conn.prepare(
                    "SELECT backup_id, inst_id, bank_id, slot, rom_id, name, raw_blob, sha256, reason, created_at
                     FROM hw_slot_backups WHERE inst_id = ?1
                     ORDER BY created_at DESC",
                )?;
                let rows = stmt.query_map(params![inst_id], map_hw_backup)?;
                for r in rows {
                    out.push(r?);
                }
            }
        }
        Ok(out)
    }

    // ---- Portable Export / Import Bundle (patchscreen.backup/v1) ----

    /// Exports software patches, settings, configs, and views. Never touches hardware.
    pub fn export_bundle(
        &self,
        inst_id: Option<&str>,
        inst_profile_id: Option<&str>,
    ) -> Result<BackupBundle, EngineError> {
        let patches = match (inst_id, inst_profile_id) {
            (Some(iid), Some(pid)) => self.list_patches(iid, pid, None, None)?,
            _ => {
                let mut stmt = self.conn.prepare(
                    "SELECT preset_id, inst_profile_id, name, category, source_bank, tags,
                            rom_id, is_favorite, updated_at,
                            params_json, custom_labels_json, hw_bank_id, hw_slot,
                            hw_rom_id, hw_synced_sha256, hw_sync_state
                     FROM presets ORDER BY updated_at DESC, name ASC",
                )?;
                let rows = stmt.query_map([], |row| {
                    let pid: String = row.get(1)?;
                    map_patch_dto(row, &pid)
                })?;
                let mut out = Vec::new();
                for r in rows {
                    out.push(r?);
                }
                out
            }
        };

        let settings = match inst_id {
            Some(iid) => self
                .list_all_settings()?
                .into_iter()
                .filter(|s| s.inst_id == iid)
                .collect(),
            None => self.list_all_settings()?,
        };

        let configs = self.list_configs(inst_id)?;
        let views = self
            .list_ui_views()?
            .into_iter()
            .filter(|v| !v.view_id.starts_with("__meta."))
            .collect();

        Ok(BackupBundle {
            schema: BACKUP_SCHEMA_V1.to_string(),
            exported_at: now_rfc3339_approx(),
            patches,
            settings,
            configs,
            views,
        })
    }

    /// Imports a portable `patchscreen.backup/v1` bundle atomically inside an explicit SQLite
    /// transaction (`#45 P1-13`).
    /// NEVER overwrites readonly `daw_recall` configs, NEVER writes `__meta.*` or overwrites
    /// `is_builtin = 1` views, NEVER enables `experimental_hw_write` / `tier2b_enabled`,
    /// enforces row/size caps and XSS/URL hygiene across all imported records, and NEVER writes
    /// to hardware.
    pub fn import_bundle(
        &self,
        bundle: &BackupBundle,
        profile_lookup: impl Fn(&str) -> String,
    ) -> Result<ImportBundleResult, EngineError> {
        if bundle.schema != BACKUP_SCHEMA_V1 {
            return Err(EngineError::Validation(format!(
                "unsupported backup schema '{}', expected '{BACKUP_SCHEMA_V1}'",
                bundle.schema
            )));
        }
        if bundle.patches.len() > MAX_IMPORT_PATCHES {
            return Err(EngineError::Validation(format!(
                "backup bundle contains {} patches (max {MAX_IMPORT_PATCHES})",
                bundle.patches.len()
            )));
        }
        if bundle.settings.len() > MAX_IMPORT_SETTINGS {
            return Err(EngineError::Validation(format!(
                "backup bundle contains {} settings entries (max {MAX_IMPORT_SETTINGS})",
                bundle.settings.len()
            )));
        }
        if bundle.configs.len() > MAX_IMPORT_CONFIGS {
            return Err(EngineError::Validation(format!(
                "backup bundle contains {} configs (max {MAX_IMPORT_CONFIGS})",
                bundle.configs.len()
            )));
        }
        if bundle.views.len() > MAX_IMPORT_VIEWS {
            return Err(EngineError::Validation(format!(
                "backup bundle contains {} views (max {MAX_IMPORT_VIEWS})",
                bundle.views.len()
            )));
        }

        let check_item_hygiene = |label: &str, json_val: &serde_json::Value| -> Result<(), EngineError> {
            let mut violations = Vec::new();
            scan_json_hygiene(json_val, label, &mut violations);
            if let Some(first) = violations.into_iter().next() {
                return Err(EngineError::Validation(format!(
                    "hygiene violation in imported {label} at {}: {}",
                    first.path, first.reason
                )));
            }
            Ok(())
        };

        self.with_immediate_tx(|| {
            let mut imported_patches = 0usize;
            for (idx, p) in bundle.patches.iter().enumerate() {
                let serialized = serde_json::to_vec(p)?;
                if serialized.len() > MAX_IMPORT_ITEM_BYTES {
                    return Err(EngineError::Validation(format!(
                        "imported patch[{idx}] '{}' exceeds max size {MAX_IMPORT_ITEM_BYTES} bytes",
                        p.preset_id
                    )));
                }
                let p_val = serde_json::to_value(p)?;
                check_item_hygiene(&format!("patch[{idx}]"), &p_val)?;

                let prof_id = profile_lookup(&p.inst_id);
                let input = UpsertPatchInput {
                    preset_id: Some(p.preset_id.clone()),
                    name: p.name.clone(),
                    category: p.category.clone(),
                    source_bank: p.source_bank.clone(),
                    tags: p.tags.clone(),
                    params: p.params.clone(),
                    custom_labels: p.custom_labels.clone(),
                    is_favorite: p.is_favorite,
                    as_copy: false,
                    hw_link: p.hw_link.clone(),
                    raw_blob: None,
                };
                self.upsert_patch(&p.inst_id, &prof_id, &input)?;
                imported_patches += 1;
            }

            let mut imported_settings = 0usize;
            for (idx, s) in bundle.settings.iter().enumerate() {
                let serialized = serde_json::to_vec(s)?;
                if serialized.len() > MAX_IMPORT_ITEM_BYTES {
                    return Err(EngineError::Validation(format!(
                        "imported settings[{idx}] '{}' exceeds max size {MAX_IMPORT_ITEM_BYTES} bytes",
                        s.inst_id
                    )));
                }
                let s_val = serde_json::to_value(s)?;
                check_item_hygiene(&format!("settings[{idx}]"), &s_val)?;

                // Never allow imported backups to arm hardware Flash write flags: preserve local
                // values when an instrument_prefs row already exists, otherwise default to false.
                let existing_flags: Option<(bool, bool)> = self
                    .conn
                    .query_row(
                        "SELECT experimental_hw_write, tier2b_enabled
                         FROM instrument_prefs WHERE inst_id = ?1",
                        params![&s.inst_id],
                        |r| Ok((r.get::<_, i64>(0)? != 0, r.get::<_, i64>(1)? != 0)),
                    )
                    .optional()?;
                let (local_hw_write, local_tier2b) = existing_flags.unwrap_or((false, false));
                let mut sanitized_settings = s.clone();
                sanitized_settings.experimental_hw_write = local_hw_write;
                sanitized_settings.tier2b_enabled = local_tier2b;

                let prof_id = profile_lookup(&sanitized_settings.inst_id);
                self.put_settings(&prof_id, &sanitized_settings)?;
                imported_settings += 1;
            }

            let mut imported_configs = 0usize;
            for (idx, c) in bundle.configs.iter().enumerate() {
                // Never overwrite or import-clobber daw_recall configs.
                if c.kind == "daw_recall" || c.readonly {
                    continue;
                }
                let serialized = serde_json::to_vec(c)?;
                if serialized.len() > MAX_IMPORT_ITEM_BYTES {
                    return Err(EngineError::Validation(format!(
                        "imported config[{idx}] '{}' exceeds max size {MAX_IMPORT_ITEM_BYTES} bytes",
                        c.config_id
                    )));
                }
                let c_val = serde_json::to_value(c)?;
                check_item_hygiene(&format!("config[{idx}]"), &c_val)?;
                if let Ok(parsed_state) = serde_json::from_str::<serde_json::Value>(&c.state_json) {
                    check_item_hygiene(&format!("config[{idx}].state_json"), &parsed_state)?;
                }

                if let Some(existing) = self.get_config(&c.config_id)?
                    && (existing.readonly || existing.kind == "daw_recall")
                {
                    continue;
                }
                self.save_config(c)?;
                imported_configs += 1;
            }

            for (idx, v) in bundle.views.iter().enumerate() {
                let trimmed_id = v.view_id.trim();
                if trimmed_id.is_empty() {
                    return Err(EngineError::Validation(format!(
                        "imported ui_view[{idx}] has empty view_id"
                    )));
                }
                if trimmed_id.starts_with("__meta.") {
                    continue;
                }
                if v.targets_json.len() > MAX_IMPORT_ITEM_BYTES
                    || v.view_json.len() > MAX_IMPORT_ITEM_BYTES
                {
                    return Err(EngineError::Validation(format!(
                        "imported ui_view '{}' exceeds max size {MAX_IMPORT_ITEM_BYTES} bytes",
                        v.view_id
                    )));
                }
                for (field, text) in [
                    ("view_id", v.view_id.as_str()),
                    ("name", v.name.as_str()),
                    ("targets_json", v.targets_json.as_str()),
                    ("view_json", v.view_json.as_str()),
                ] {
                    if let Some(reason) = check_hygiene_str(text) {
                        return Err(EngineError::Validation(format!(
                            "hygiene violation in imported ui_view '{}' ({field}: {reason})",
                            v.view_id
                        )));
                    }
                }
                let targets_val: serde_json::Value = serde_json::from_str(&v.targets_json)
                    .map_err(|e| {
                        EngineError::Validation(format!(
                            "imported ui_view '{}' has invalid targets_json: {e}",
                            v.view_id
                        ))
                    })?;
                let view_val: serde_json::Value = serde_json::from_str(&v.view_json).map_err(
                    |e| {
                        EngineError::Validation(format!(
                            "imported ui_view '{}' has invalid view_json: {e}",
                            v.view_id
                        ))
                    },
                )?;
                check_item_hygiene(&format!("ui_view[{idx}].targets_json"), &targets_val)?;
                check_item_hygiene(&format!("ui_view[{idx}].view_json"), &view_val)?;

                // Never overwrite an existing built-in view (`is_builtin = 1`).
                self.conn.execute(
                    "INSERT INTO ui_views (view_id, name, targets_json, view_json, is_builtin, updated_at)
                     VALUES (?1, ?2, ?3, ?4, 0, ?5)
                     ON CONFLICT(view_id) DO UPDATE SET
                        name = excluded.name,
                        targets_json = excluded.targets_json,
                        view_json = excluded.view_json,
                        updated_at = excluded.updated_at
                     WHERE ui_views.is_builtin = 0",
                    params![
                        trimmed_id,
                        v.name,
                        v.targets_json,
                        v.view_json,
                        v.updated_at,
                    ],
                )?;
            }

            Ok(ImportBundleResult {
                imported_patches,
                imported_settings,
                imported_configs,
            })
        })
    }
}

fn next_local_nonce() -> u64 {
    use std::sync::atomic::{AtomicU64, Ordering};
    static COUNTER: AtomicU64 = AtomicU64::new(1);
    COUNTER.fetch_add(1, Ordering::Relaxed)
}

fn map_patch_dto(row: &rusqlite::Row<'_>, inst_id: &str) -> rusqlite::Result<PatchDto> {
    let category: String = row.get(3)?;
    let source_bank: String = row.get(4)?;
    let tags_raw: String = row.get(5)?;
    let tags = tags_raw
        .split(|c: char| c == ',' || c.is_whitespace())
        .filter(|s| !s.is_empty())
        .map(str::to_string)
        .collect();
    let is_favorite = row.get::<_, i64>(7)? != 0;
    let updated_ms: i64 = row.get(8)?;
    let params_raw: String = row.get(9)?;
    let labels_raw: String = row.get(10)?;
    let params: BTreeMap<String, serde_json::Value> =
        serde_json::from_str(&params_raw).unwrap_or_default();
    let custom_labels: BTreeMap<String, String> =
        serde_json::from_str(&labels_raw).unwrap_or_default();

    let hw_bank_id: Option<String> = row.get(11)?;
    let hw_slot: Option<i64> = row.get(12)?;
    let hw_rom_id: Option<i64> = row.get(13)?;
    let hw_synced_sha256: Option<String> = row.get(14)?;
    let hw_sync_state: String = row.get(15)?;
    let hw_link = match (hw_bank_id, hw_slot) {
        (Some(bank_id), Some(slot)) => Some(HwLinkDto {
            bank_id,
            slot: slot as u16,
            rom_id: hw_rom_id.map(|r| r as u16),
            hw_name: None,
            last_synced_at: Some(format!("{}.{:03}Z", updated_ms / 1000, updated_ms % 1000)),
            raw_sha256: hw_synced_sha256,
            sync_state: parse_sync_state(&hw_sync_state),
        }),
        _ => None,
    };

    Ok(PatchDto {
        preset_id: row.get(0)?,
        inst_id: inst_id.to_string(),
        name: row.get(2)?,
        category: if category.is_empty() {
            None
        } else {
            Some(category)
        },
        source_bank: if source_bank.is_empty() {
            None
        } else {
            Some(source_bank)
        },
        tags,
        params,
        custom_labels,
        is_favorite,
        hw_link,
        updated_at: format!("{}.{:03}Z", updated_ms / 1000, updated_ms % 1000),
    })
}

fn map_saved_config(r: &rusqlite::Row<'_>) -> rusqlite::Result<SavedConfigRecord> {
    Ok(SavedConfigRecord {
        config_id: r.get(0)?,
        name: r.get(1)?,
        kind: r.get(2)?,
        owner_project_key: r.get(3)?,
        readonly: r.get::<_, i64>(4)? != 0,
        inst_id: r.get(5)?,
        part_scope: r.get(6)?,
        view_id: r.get(7)?,
        state_json: r.get(8)?,
        notes: r.get(9)?,
        updated_at: r.get(10)?,
    })
}

fn map_hw_slot(r: &rusqlite::Row<'_>) -> rusqlite::Result<HwSlotRecord> {
    Ok(HwSlotRecord {
        inst_id: r.get(0)?,
        bank_id: r.get(1)?,
        slot: r.get::<_, i64>(2)? as u16,
        rom_id: r.get::<_, Option<i64>>(3)?.map(|v| v as u16),
        name: r.get(4)?,
        category: r.get(5)?,
        writable: r.get::<_, i64>(6)? != 0,
        reserved: r.get::<_, i64>(7)? != 0,
        raw_blob: r.get(8)?,
        sha256: r.get(9)?,
        scanned_at: r.get(10)?,
    })
}

fn map_hw_backup(r: &rusqlite::Row<'_>) -> rusqlite::Result<HwSlotBackupRecord> {
    Ok(HwSlotBackupRecord {
        backup_id: r.get(0)?,
        inst_id: r.get(1)?,
        bank_id: r.get(2)?,
        slot: r.get::<_, i64>(3)? as u16,
        rom_id: r.get::<_, Option<i64>>(4)?.map(|v| v as u16),
        name: r.get(5)?,
        raw_blob: r.get(6)?,
        sha256: r.get(7)?,
        reason: r.get(8)?,
        created_at: r.get(9)?,
    })
}

fn map_preset_hit(row: &rusqlite::Row<'_>) -> rusqlite::Result<PresetHit> {
    let category: String = row.get(2)?;
    let source_bank: String = row.get(3)?;
    let tags_raw: String = row.get(4)?;
    let tags = tags_raw
        .split(|c: char| c == ',' || c.is_whitespace())
        .filter(|s| !s.is_empty())
        .map(str::to_string)
        .collect();
    Ok(PresetHit {
        preset_id: row.get(0)?,
        name: row.get(1)?,
        category: if category.is_empty() {
            None
        } else {
            Some(category)
        },
        source_bank: if source_bank.is_empty() {
            None
        } else {
            Some(source_bank)
        },
        tags,
    })
}

fn map_slot_lease(row: &rusqlite::Row<'_>) -> rusqlite::Result<SlotLeaseRecord> {
    Ok(SlotLeaseRecord {
        inst_id: row.get(0)?,
        slot_index: row.get::<_, i64>(1)? as u16,
        global_index: row.get::<_, i64>(2)? as u16,
        bank_cc0: row.get::<_, i64>(3)? as u8,
        bank_cc32: row.get::<_, i64>(4)? as u8,
        slot_num: row.get::<_, i64>(5)? as u16,
        blob_sha256: row.get(6)?,
        owner_project_key: row.get(7)?,
        part: row.get::<_, Option<i64>>(8)?.map(|p| p as u8),
        rom_id: row.get::<_, i64>(9)? as u16,
        write_count: row.get::<_, i64>(10)? as u64,
        written_at: row.get(11)?,
        last_used_at: row.get(12)?,
    })
}

/// Converts arbitrary user search input into safe quoted FTS5 prefix terms (bounded).
fn sanitize_fts_query(raw: &str) -> String {
    raw.split_whitespace()
        .filter_map(|tok| {
            let cleaned: String = tok
                .chars()
                .filter(|c| c.is_alphanumeric() || *c == '_' || *c == '-')
                .take(MAX_FTS_TOKEN_CHARS)
                .collect();
            if cleaned.is_empty() {
                None
            } else {
                Some(format!("\"{cleaned}\"*"))
            }
        })
        .take(MAX_FTS_QUERY_TOKENS)
        .collect::<Vec<_>>()
        .join(" AND ")
}
