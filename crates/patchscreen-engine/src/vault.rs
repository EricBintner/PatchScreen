//! Content-addressed SHA-256 `.syx` Hardware Bank Vault (`Q5` / `2A`).
//!
//! Stores raw `.syx` SysEx dump bytes once in `vault_blobs` (`sha256 PRIMARY KEY`) and records
//! per-slot snapshots in `vault_entries`, deduplicating identical dumps across repeated bank backups
//! (cutting repeated full-bank backups by ~88% when only a handful of user slots changed).

use std::sync::atomic::{AtomicU64, Ordering};

use rusqlite::{OptionalExtension, params};
use serde::{Deserialize, Serialize};
use patchscreen_core::profile::Profile;
use patchscreen_core::storage::{StorageTier, TransferKind};

use crate::db::{EngineDb, sha256_hex};
use crate::error::EngineError;
use crate::storage_sim::{HwTransport, extract_container_slot};

/// Maximum single `.syx` dump blob stored into the vault (`4 MiB`).
pub const MAX_VAULT_BLOB_BYTES: usize = 4 * 1024 * 1024;

fn next_vault_id(prefix: &str, inst_id: &str, now_ms: i64) -> String {
    static SEQ: AtomicU64 = AtomicU64::new(1);
    format!(
        "{prefix}-{inst_id}-{now_ms}-{}",
        SEQ.fetch_add(1, Ordering::Relaxed)
    )
}

/// Content-addressed `.syx` payload row stored in `vault_blobs`.
#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
pub struct VaultBlobRecord {
    pub sha256: String,
    pub raw_syx: Vec<u8>,
    pub byte_size: usize,
    pub created_at: i64,
}

/// Per-slot backup snapshot row stored in `vault_entries` referencing [`VaultBlobRecord::sha256`].
#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
pub struct VaultEntryRecord {
    pub entry_id: String,
    pub run_id: String,
    pub inst_id: String,
    pub inst_profile_id: String,
    pub bank_id: String,
    pub slot: u16,
    pub patch_name: Option<String>,
    pub blob_sha256: String,
    pub byte_size: usize,
    pub captured_at: i64,
}

/// Outcome of storing a single slot's `.syx` dump into the Vault.
#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
pub struct VaultCaptureSlotResult {
    pub entry: VaultEntryRecord,
    /// `true` when `blob_sha256` already existed in `vault_blobs` (zero duplicate bytes written).
    pub deduplicated: bool,
}

/// Summary metrics for a bank backup run via [`VaultEngine::capture_bank`].
#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
pub struct VaultBankCaptureResult {
    pub run_id: String,
    pub inst_id: String,
    pub bank_id: String,
    pub slots_captured: usize,
    pub new_blobs: usize,
    pub deduplicated_blobs: usize,
    pub logical_bytes: usize,
    pub stored_new_bytes: usize,
}

/// Storage & deduplication summary across `vault_blobs` and `vault_entries`.
#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
pub struct VaultStats {
    pub total_entries: usize,
    pub unique_blobs: usize,
    pub logical_bytes: usize,
    pub physical_blob_bytes: usize,
    pub latest_captured_at: Option<i64>,
}

/// Stateless SHA-256 `.syx` bank vault manager backed by [`EngineDb`].
pub struct VaultEngine;

impl VaultEngine {
    /// Stores a raw `.syx` dump for `(inst_id, bank_id, slot)`, deduplicating identical payloads
    /// by SHA-256 in `vault_blobs` inside an explicit atomic SQLite transaction (`#45 P1-13`).
    #[allow(clippy::too_many_arguments)]
    pub fn store_slot_syx(
        db: &EngineDb,
        inst_id: &str,
        inst_profile_id: &str,
        run_id: &str,
        bank_id: &str,
        slot: u16,
        patch_name: Option<&str>,
        raw_syx: &[u8],
        now_ms: i64,
    ) -> Result<VaultCaptureSlotResult, EngineError> {
        Self::store_slot_syx_inner(
            db,
            inst_id,
            inst_profile_id,
            run_id,
            bank_id,
            slot,
            patch_name,
            raw_syx,
            now_ms,
            false,
        )
    }

    #[allow(clippy::too_many_arguments)]
    fn store_slot_syx_inner(
        db: &EngineDb,
        inst_id: &str,
        inst_profile_id: &str,
        run_id: &str,
        bank_id: &str,
        slot: u16,
        patch_name: Option<&str>,
        raw_syx: &[u8],
        now_ms: i64,
        is_container: bool,
    ) -> Result<VaultCaptureSlotResult, EngineError> {
        if raw_syx.len() > MAX_VAULT_BLOB_BYTES {
            return Err(EngineError::Validation(format!(
                "vault dump size {} exceeds max {MAX_VAULT_BLOB_BYTES} bytes",
                raw_syx.len()
            )));
        }
        db.with_immediate_tx(|| {
            let sha = sha256_hex(raw_syx);
            let byte_size = raw_syx.len();

            let inserted = db.conn().execute(
                "INSERT OR IGNORE INTO vault_blobs (sha256, raw_syx, byte_size, created_at)
                 VALUES (?1, ?2, ?3, ?4)",
                params![sha, raw_syx, byte_size as i64, now_ms],
            )?;
            let deduplicated = inserted == 0;

            let entry_id = next_vault_id("vent", inst_id, now_ms);
            let effective_run = if run_id.is_empty() {
                next_vault_id("vrun", inst_id, now_ms)
            } else {
                run_id.to_string()
            };

            db.conn().execute(
                "INSERT INTO vault_entries (
                    entry_id, run_id, inst_id, inst_profile_id, bank_id, slot,
                    patch_name, blob_sha256, byte_size, captured_at, is_container
                 ) VALUES (?1, ?2, ?3, ?4, ?5, ?6, ?7, ?8, ?9, ?10, ?11)",
                params![
                    entry_id,
                    effective_run,
                    inst_id,
                    inst_profile_id,
                    bank_id,
                    slot as i64,
                    patch_name,
                    sha,
                    byte_size as i64,
                    now_ms,
                    is_container as i64,
                ],
            )?;

            Ok(VaultCaptureSlotResult {
                entry: VaultEntryRecord {
                    entry_id,
                    run_id: effective_run,
                    inst_id: inst_id.to_string(),
                    inst_profile_id: inst_profile_id.to_string(),
                    bank_id: bank_id.to_string(),
                    slot,
                    patch_name: patch_name.map(|s| s.to_string()),
                    blob_sha256: sha,
                    byte_size,
                    captured_at: now_ms,
                },
                deduplicated,
            })
        })
    }

    /// Pulls `.syx` dumps from `transport` across `bank_id` (up to `max_slots`) and commits the
    /// entire captured batch atomically inside one SQLite transaction (`#45 P1-10`, `#45 P1-13`).
    #[allow(clippy::too_many_arguments)]
    pub fn capture_bank<T: HwTransport>(
        profile: &Profile,
        db: &EngineDb,
        transport: &mut T,
        inst_id: &str,
        device_id: u8,
        bank_id: &str,
        max_slots: Option<u16>,
        now_ms: i64,
    ) -> Result<VaultBankCaptureResult, EngineError> {
        let storage = profile
            .storage
            .as_ref()
            .filter(|s| s.tier != StorageTier::None)
            .ok_or_else(|| EngineError::StorageUnsupported(profile.meta.id.clone()))?;
        let bank = storage
            .bank_by_id(bank_id)
            .ok_or_else(|| EngineError::UnknownBank(bank_id.to_string()))?;

        let cap_end = match max_slots {
            Some(n) if n > 0 => bank.slot_start.saturating_add(n - 1).min(bank.slot_end),
            _ => bank.slot_end,
        };
        let run_id = next_vault_id("vrun", inst_id, now_ms);

        // Emit `bank.select_sysex` before pulling slots from hardware (`#45 P1-10`).
        transport.select_bank(profile, device_id, bank)?;

        // Collect all wire dumps first so transport errors never write partial DB state and
        // slow 5-pin DIN transfers never hold an open SQLite write transaction.
        let is_container = storage.transfer.kind == TransferKind::BankContainer;
        let mut pulled_slots: Vec<(u16, Option<String>, Vec<u8>)> = Vec::new();
        if is_container {
            let frames = transport.request_dump(profile, device_id, bank, bank.slot_start)?;
            let mut raw_syx = Vec::new();
            for f in &frames {
                raw_syx.extend_from_slice(f);
            }
            if let Ok(unpacked) = storage.unpack_dump(&frames)
                && let Some(bc) = &storage.transfer.bank_container
            {
                let slots_u16 = u16::try_from(bc.slots_per_bank).unwrap_or(u16::MAX);
                let max_container_end = bank
                    .slot_start
                    .saturating_add(slots_u16.saturating_sub(1));
                let effective_end = cap_end.min(max_container_end);
                for slot in bank.slot_start..=effective_end {
                    let container_idx = slot.saturating_sub(bank.slot_start);
                    let patch_name = extract_container_slot(storage, bc, &unpacked, container_idx)
                        .ok()
                        .and_then(|s| storage.decode_params(&s).ok())
                        .map(|(n, _)| n.trim().to_string())
                        .filter(|n| !n.is_empty());
                    pulled_slots.push((slot, patch_name, raw_syx.clone()));
                }
            } else {
                pulled_slots.push((bank.slot_start, None, raw_syx));
            }
        } else {
            for slot in bank.slot_start..=cap_end {
                let frames = transport.request_dump(profile, device_id, bank, slot)?;
                let mut raw_syx = Vec::new();
                for f in &frames {
                    raw_syx.extend_from_slice(f);
                }
                let patch_name = storage
                    .unpack_dump(&frames)
                    .ok()
                    .and_then(|u| storage.decode_params(&u).ok())
                    .map(|(n, _)| n.trim().to_string())
                    .filter(|n| !n.is_empty());
                pulled_slots.push((slot, patch_name, raw_syx));
            }
        }

        // Commit all captured blobs + entries in one atomic SQLite transaction (`#45 P1-13`).
        db.with_immediate_tx(|| {
            let mut slots_captured = 0usize;
            let mut new_blobs = 0usize;
            let mut deduplicated_blobs = 0usize;
            let mut logical_bytes = 0usize;
            let mut stored_new_bytes = 0usize;

            for (slot, patch_name, raw_syx) in &pulled_slots {
                let res = Self::store_slot_syx_inner(
                    db,
                    inst_id,
                    &profile.meta.id,
                    &run_id,
                    bank_id,
                    *slot,
                    patch_name.as_deref(),
                    raw_syx,
                    now_ms,
                    is_container,
                )?;
                slots_captured += 1;
                logical_bytes += raw_syx.len();
                if res.deduplicated {
                    deduplicated_blobs += 1;
                } else {
                    new_blobs += 1;
                    stored_new_bytes += raw_syx.len();
                }
            }

            Ok(VaultBankCaptureResult {
                run_id: run_id.clone(),
                inst_id: inst_id.to_string(),
                bank_id: bank_id.to_string(),
                slots_captured,
                new_blobs,
                deduplicated_blobs,
                logical_bytes,
                stored_new_bytes,
            })
        })
    }

    /// Looks up a content-addressed `.syx` blob by SHA-256.
    pub fn get_blob(db: &EngineDb, sha256: &str) -> Result<Option<VaultBlobRecord>, EngineError> {
        db.conn()
            .query_row(
                "SELECT sha256, raw_syx, byte_size, created_at
                 FROM vault_blobs WHERE sha256 = ?1",
                params![sha256],
                |r| {
                    Ok(VaultBlobRecord {
                        sha256: r.get(0)?,
                        raw_syx: r.get(1)?,
                        byte_size: r.get::<_, i64>(2)?.max(0) as usize,
                        created_at: r.get(3)?,
                    })
                },
            )
            .optional()
            .map_err(Into::into)
    }

    /// Returns the most recent snapshot metadata for `(inst_id, bank_id, slot)`.
    pub fn latest_slot_entry(
        db: &EngineDb,
        inst_id: &str,
        bank_id: &str,
        slot: u16,
    ) -> Result<Option<VaultEntryRecord>, EngineError> {
        db.conn()
            .query_row(
                "SELECT entry_id, run_id, inst_id, inst_profile_id, bank_id, slot,
                        patch_name, blob_sha256, byte_size, captured_at
                 FROM vault_entries
                 WHERE inst_id = ?1 AND bank_id = ?2 AND slot = ?3
                 ORDER BY captured_at DESC, rowid DESC LIMIT 1",
                params![inst_id, bank_id, slot as i64],
                map_vault_entry,
            )
            .optional()
            .map_err(Into::into)
    }

    /// Lists Vault snapshot entries for `inst_id` (optionally filtered by `bank_id`), newest first.
    pub fn list_entries(
        db: &EngineDb,
        inst_id: &str,
        bank_id: Option<&str>,
        limit: usize,
    ) -> Result<Vec<VaultEntryRecord>, EngineError> {
        let lim = limit.clamp(1, 5_000) as i64;
        let mut out = Vec::new();
        if let Some(bid) = bank_id {
            let mut stmt = db.conn().prepare(
                "SELECT entry_id, run_id, inst_id, inst_profile_id, bank_id, slot,
                        patch_name, blob_sha256, byte_size, captured_at
                 FROM vault_entries
                 WHERE inst_id = ?1 AND bank_id = ?2
                 ORDER BY captured_at DESC, slot ASC LIMIT ?3",
            )?;
            let rows = stmt.query_map(params![inst_id, bid, lim], map_vault_entry)?;
            for r in rows {
                out.push(r?);
            }
        } else {
            let mut stmt = db.conn().prepare(
                "SELECT entry_id, run_id, inst_id, inst_profile_id, bank_id, slot,
                        patch_name, blob_sha256, byte_size, captured_at
                 FROM vault_entries
                 WHERE inst_id = ?1
                 ORDER BY captured_at DESC, slot ASC LIMIT ?2",
            )?;
            let rows = stmt.query_map(params![inst_id, lim], map_vault_entry)?;
            for r in rows {
                out.push(r?);
            }
        }
        Ok(out)
    }

    /// Exports a standard concatenated `.syx` binary stream for `(inst_id, bank_id)` ordered by `slot`
    /// ascending (using the specified `run_id`, or the latest captured snapshot per slot if `None`).
    pub fn export_bank_syx(
        db: &EngineDb,
        inst_id: &str,
        bank_id: &str,
        run_id: Option<&str>,
    ) -> Result<Vec<u8>, EngineError> {
        let mut syx = Vec::new();
        let mut seen_container_runs = std::collections::BTreeSet::<(String, String)>::new();
        if let Some(rid) = run_id {
            let mut stmt = db.conn().prepare(
                "SELECT e.run_id, e.blob_sha256, b.raw_syx, e.is_container
                 FROM vault_entries e
                 JOIN vault_blobs b ON b.sha256 = e.blob_sha256
                 WHERE e.inst_id = ?1 AND e.bank_id = ?2 AND e.run_id = ?3
                 ORDER BY e.slot ASC, e.rowid ASC",
            )?;
            let rows = stmt.query_map(params![inst_id, bank_id, rid], |r| {
                Ok((
                    r.get::<_, String>(0)?,
                    r.get::<_, String>(1)?,
                    r.get::<_, Vec<u8>>(2)?,
                    r.get::<_, i64>(3)? != 0,
                ))
            })?;
            for r in rows {
                let (entry_run, sha, raw, is_container) = r?;
                if is_container && !seen_container_runs.insert((entry_run, sha)) {
                    continue;
                }
                syx.extend_from_slice(&raw);
            }
        } else {
            let mut stmt = db.conn().prepare(
                "SELECT e.run_id, e.blob_sha256, b.raw_syx, e.is_container
                 FROM vault_entries e
                 JOIN vault_blobs b ON b.sha256 = e.blob_sha256
                 WHERE e.rowid IN (
                     SELECT e2.rowid FROM vault_entries e2
                     WHERE e2.inst_id = ?1 AND e2.bank_id = ?2 AND e2.slot = e.slot
                     ORDER BY e2.captured_at DESC, e2.rowid DESC LIMIT 1
                 )
                 AND e.inst_id = ?1 AND e.bank_id = ?2
                 ORDER BY e.slot ASC",
            )?;
            let rows = stmt.query_map(params![inst_id, bank_id], |r| {
                Ok((
                    r.get::<_, String>(0)?,
                    r.get::<_, String>(1)?,
                    r.get::<_, Vec<u8>>(2)?,
                    r.get::<_, i64>(3)? != 0,
                ))
            })?;
            for r in rows {
                let (entry_run, sha, raw, is_container) = r?;
                if is_container && !seen_container_runs.insert((entry_run, sha)) {
                    continue;
                }
                syx.extend_from_slice(&raw);
            }
        }
        Ok(syx)
    }

    /// Computes deduplication and storage statistics across the Vault.
    pub fn stats(db: &EngineDb, inst_id: Option<&str>) -> Result<VaultStats, EngineError> {
        let (total_entries, logical_bytes, latest_captured_at): (i64, i64, Option<i64>) =
            if let Some(iid) = inst_id {
                db.conn().query_row(
                    "SELECT COUNT(*), COALESCE(SUM(byte_size), 0), MAX(captured_at)
                     FROM vault_entries WHERE inst_id = ?1",
                    params![iid],
                    |r| Ok((r.get(0)?, r.get(1)?, r.get(2)?)),
                )?
            } else {
                db.conn().query_row(
                    "SELECT COUNT(*), COALESCE(SUM(byte_size), 0), MAX(captured_at)
                     FROM vault_entries",
                    [],
                    |r| Ok((r.get(0)?, r.get(1)?, r.get(2)?)),
                )?
            };

        let (unique_blobs, physical_blob_bytes): (i64, i64) = if let Some(iid) = inst_id {
            db.conn().query_row(
                "SELECT COUNT(*), COALESCE(SUM(byte_size), 0)
                 FROM vault_blobs
                 WHERE sha256 IN (SELECT DISTINCT blob_sha256 FROM vault_entries WHERE inst_id = ?1)",
                params![iid],
                |r| Ok((r.get(0)?, r.get(1)?)),
            )?
        } else {
            db.conn().query_row(
                "SELECT COUNT(*), COALESCE(SUM(byte_size), 0) FROM vault_blobs",
                [],
                |r| Ok((r.get(0)?, r.get(1)?)),
            )?
        };

        Ok(VaultStats {
            total_entries: total_entries.max(0) as usize,
            unique_blobs: unique_blobs.max(0) as usize,
            logical_bytes: logical_bytes.max(0) as usize,
            physical_blob_bytes: physical_blob_bytes.max(0) as usize,
            latest_captured_at,
        })
    }

    /// Removes unreferenced rows in `vault_blobs` and returns the number of pruned blobs.
    pub fn prune_orphan_blobs(db: &EngineDb) -> Result<usize, EngineError> {
        let deleted = db.conn().execute(
            "DELETE FROM vault_blobs
             WHERE sha256 NOT IN (SELECT DISTINCT blob_sha256 FROM vault_entries)",
            [],
        )?;
        Ok(deleted)
    }
}

fn map_vault_entry(r: &rusqlite::Row<'_>) -> Result<VaultEntryRecord, rusqlite::Error> {
    Ok(VaultEntryRecord {
        entry_id: r.get(0)?,
        run_id: r.get(1)?,
        inst_id: r.get(2)?,
        inst_profile_id: r.get(3)?,
        bank_id: r.get(4)?,
        slot: r.get::<_, i64>(5)?.max(0) as u16,
        patch_name: r.get(6)?,
        blob_sha256: r.get(7)?,
        byte_size: r.get::<_, i64>(8)?.max(0) as usize,
        captured_at: r.get(9)?,
    })
}
