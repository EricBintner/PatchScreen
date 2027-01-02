//! Pure declarative `LibrarianEngine` driven 100% by `Profile.storage`.
//!
//! Safety guarantees:
//! - Hardware writes require BOTH `allow_hw_write == true` AND `experimental_hw_write == true`
//!   (otherwise returns [`EngineError::HardwareWriteDisabled`]).
//! - Read-only ROM banks and reserved Tier 2B scratch slots are unconditionally refused
//!   ([`EngineError::SlotReadOnly`] / [`EngineError::SlotReserved`]).
//! - Broadcast device ID `0x7F` is refused by `StorageSpec`.
//! - Every live write and backup restore captures an untouched pre-overwrite backup into
//!   `hw_slot_backups` before transmitting any bytes.
//! - `dry_run_write` transmits ZERO bytes and returns a preview of changes and frame counts.
//! - Supports `preserve_unknown_bytes` patching across all 4 transfer shapes including
//!   `bank_container` splice-and-write.

use std::collections::BTreeMap;
use std::time::{Instant, SystemTime, UNIX_EPOCH};

use serde::{Deserialize, Serialize};
use patchscreen_core::profile::Profile;
use patchscreen_core::storage::{MAX_STORAGE_UNPACKED_BYTES, StorageBank, StorageSpec, TransferKind};
use patchscreen_core::wire::{
    DryRunWriteResult, HwLinkDto, HwSlotDto, HwSyncState, LiveWriteResult, PatchDto,
};

use crate::db::{EngineDb, HwSlotBackupRecord, HwSlotRecord, UpsertPatchInput, sha256_hex};
use crate::error::EngineError;
use crate::mux::build_channel_unlock_footer;
use crate::storage_sim::{
    HwTransport, extract_container_slot, render_all_request_frames, splice_container_slot,
};
use crate::sysex_asm::validate_sysex_frame_bytes;

fn now_iso() -> String {
    let ms = SystemTime::now()
        .duration_since(UNIX_EPOCH)
        .map(|d| d.as_millis())
        .unwrap_or(0);
    format!("{}.{:03}Z", ms / 1000, ms % 1000)
}

fn next_backup_id(inst_id: &str, bank_id: &str, slot: u16) -> String {
    use std::sync::atomic::{AtomicU64, Ordering};
    static SEQ: AtomicU64 = AtomicU64::new(1);
    let ms = SystemTime::now()
        .duration_since(UNIX_EPOCH)
        .map(|d| d.as_millis())
        .unwrap_or(0);
    format!(
        "bak-{inst_id}-{bank_id}-{slot}-{ms}-{}",
        SEQ.fetch_add(1, Ordering::Relaxed)
    )
}

fn split_name_category(raw_name: &str, separator: Option<&str>) -> (String, Option<String>) {
    let trimmed = raw_name.trim().to_string();
    if let Some(sep) = separator
        && !sep.is_empty()
        && let Some((prefix, _rest)) = trimmed.split_once(sep)
    {
        let cat = prefix.trim();
        if !cat.is_empty() {
            return (trimmed.clone(), Some(cat.to_string()));
        }
    }
    (trimmed, None)
}

/// Request options for [`LibrarianEngine::dry_run_write`] and [`LibrarianEngine::live_write`].
#[derive(Debug, Clone)]
pub struct HwWriteRequest {
    pub inst_id: String,
    pub preset_id: String,
    pub bank_id: String,
    pub slot: u16,
    pub device_id: u8,
    pub allow_hw_write: bool,
    pub experimental_hw_write: bool,
    /// Optional explicit parameter overrides (otherwise read from SQLite patch row).
    pub params_override: Option<BTreeMap<String, i32>>,
    /// Optional explicit name override.
    pub name_override: Option<String>,
}

/// Result of [`LibrarianEngine::scan_bank`].
#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct ScanBankResult {
    pub scanned: usize,
    pub bank_id: String,
    pub elapsed_ms: u64,
    pub slots: Vec<HwSlotDto>,
}

/// Result of [`LibrarianEngine::pull_slot`].
#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct PullSlotResult {
    pub patch: PatchDto,
    pub backup_id: String,
    pub bytes_received: usize,
}

/// Result of [`LibrarianEngine::restore_backup`].
#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct RestoreBackupResult {
    pub restored: bool,
    pub backup_id: String,
    pub bank_id: String,
    pub slot: u16,
    pub bytes_sent: usize,
    pub elapsed_ms: u64,
}

/// Declarative hardware patch librarian engine driven entirely by `Profile.storage`.
pub struct LibrarianEngine;

impl LibrarianEngine {
    fn require_storage(profile: &Profile) -> Result<&StorageSpec, EngineError> {
        let storage = profile
            .storage
            .as_ref()
            .ok_or_else(|| EngineError::StorageUnsupported(profile.meta.id.clone()))?;
        if storage.tier == patchscreen_core::storage::StorageTier::None {
            return Err(EngineError::StorageUnsupported(profile.meta.id.clone()));
        }
        Ok(storage)
    }

    fn require_bank<'a>(
        storage: &'a StorageSpec,
        bank_id: &str,
    ) -> Result<&'a StorageBank, EngineError> {
        storage
            .bank_by_id(bank_id)
            .ok_or_else(|| EngineError::UnknownBank(bank_id.to_string()))
    }

    /// Builds the full sequence of wire request frames for `(bank, slot)`, prepending
    /// `bank.select_sysex` (`#45 P1-10`) and emitting all multi-block `RQ1` frames (`#45 P0-4`).
    pub fn build_bank_slot_request_frames(
        profile: &Profile,
        device_id: u8,
        bank: &StorageBank,
        slot: u16,
    ) -> Result<Vec<Vec<u8>>, EngineError> {
        let storage = Self::require_storage(profile)?;
        let mut out = Vec::new();
        if let Some(sel) = &bank.select_sysex
            && !sel.is_empty()
        {
            validate_sysex_frame_bytes(sel)?;
            out.push(sel.clone());
        }
        out.extend(render_all_request_frames(storage, device_id, bank, slot)?);
        Ok(out)
    }

    /// Builds the full sequence of wire write frames for `(bank, slot)`, prepending
    /// `bank.select_sysex` (`#45 P1-10`) ahead of `storage.encode_dump`.
    pub fn build_bank_slot_write_frames(
        profile: &Profile,
        device_id: u8,
        bank: &StorageBank,
        slot: u16,
        payload: &[u8],
    ) -> Result<Vec<Vec<u8>>, EngineError> {
        let storage = Self::require_storage(profile)?;
        let mut out = Vec::new();
        if let Some(sel) = &bank.select_sysex
            && !sel.is_empty()
        {
            validate_sysex_frame_bytes(sel)?;
            out.push(sel.clone());
        }
        out.extend(storage.encode_dump(device_id, bank, slot, payload)?);
        Ok(out)
    }

    /// Builds a channel-targeted ROM-ID-preserving E-MU post-write unlock footer (`#45 P1-8`).
    pub fn build_post_write_unlock_footer(
        device_id: u8,
        part: Option<u8>,
        bank: &StorageBank,
    ) -> Result<Vec<u8>, EngineError> {
        build_channel_unlock_footer(device_id, part, bank.rom_id.unwrap_or(0))
    }

    /// Scans a hardware bank (using fast `name_query` when available and `mode == "names"`,
    /// otherwise requesting full dumps) and caches results in `hw_slots`.
    #[allow(clippy::too_many_arguments)]
    pub fn scan_bank<T: HwTransport>(
        profile: &Profile,
        db: &EngineDb,
        transport: &mut T,
        inst_id: &str,
        device_id: u8,
        bank_id: Option<&str>,
        mode: &str,
        max_slots: Option<u16>,
    ) -> Result<ScanBankResult, EngineError> {
        let start = Instant::now();
        let storage = Self::require_storage(profile)?;
        let bank = match bank_id.filter(|s| !s.is_empty()) {
            Some(bid) => Self::require_bank(storage, bid)?,
            None => storage
                .banks
                .first()
                .ok_or_else(|| EngineError::UnknownBank("none".into()))?,
        };

        let use_fast_names = mode != "full"
            && storage
                .name_query
                .as_ref()
                .is_some_and(|nq| !nq.request_frame.is_empty());
        let sep = storage
            .name_query
            .as_ref()
            .and_then(|nq| nq.category_separator.as_deref());
        let scanned_at = now_iso();

        let cap_end = match max_slots {
            Some(n) if n > 0 => bank.slot_start.saturating_add(n - 1).min(bank.slot_end),
            _ => bank.slot_end,
        };

        // Emit `bank.select_sysex` once before scanning slots of `bank` (`#45 P1-10`).
        transport.select_bank(profile, device_id, bank)?;

        // For full bank_container scans, pull the container ONCE.
        let container_unpacked = if !use_fast_names
            && storage.transfer.kind == TransferKind::BankContainer
        {
            let frames = transport.request_dump(profile, device_id, bank, bank.slot_start)?;
            Some(storage.unpack_dump(&frames)?)
        } else {
            None
        };

        let mut out_dtos = Vec::new();
        for slot in bank.slot_start..=cap_end {
            let (name, category, raw_blob, sha256) = if use_fast_names {
                let raw_name = transport.query_name(profile, device_id, bank, slot)?;
                let (n, c) = split_name_category(&raw_name, sep);
                (Some(n), c, None, None)
            } else if let Some(ref bank_buf) = container_unpacked {
                let bc = storage.transfer.bank_container.as_ref().ok_or_else(|| {
                    EngineError::StorageUnsupported("missing bank_container".into())
                })?;
                let slot_bytes = extract_container_slot(storage, bc, bank_buf, slot)?;
                let (raw_name, _) = storage.decode_params(&slot_bytes)?;
                let (n, c) = split_name_category(&raw_name, sep);
                let sha = sha256_hex(&slot_bytes);
                (Some(n), c, Some(slot_bytes), Some(sha))
            } else {
                transport.select_bank(profile, device_id, bank)?;
        let frames = transport.request_dump(profile, device_id, bank, slot)?;
                let unpacked = storage.unpack_dump(&frames)?;
                let (raw_name, _) = storage.decode_params(&unpacked)?;
                let (n, c) = split_name_category(&raw_name, sep);
                let sha = sha256_hex(&unpacked);
                (Some(n), c, Some(unpacked), Some(sha))
            };

            let reserved = bank.is_slot_reserved(slot);
            let writable = bank.is_slot_writable(slot);

            db.upsert_hw_slot(&HwSlotRecord {
                inst_id: inst_id.to_string(),
                bank_id: bank.id.clone(),
                slot,
                rom_id: bank.rom_id,
                name: name.clone(),
                category: category.clone(),
                writable,
                reserved,
                raw_blob,
                sha256,
                scanned_at: scanned_at.clone(),
            })?;

            out_dtos.push(HwSlotDto {
                bank_id: bank.id.clone(),
                slot,
                name,
                category,
                writable,
                reserved,
                medium: bank.medium,
                linked_preset_id: None,
                last_scanned_at: Some(scanned_at.clone()),
            });
        }

        Ok(ScanBankResult {
            scanned: out_dtos.len(),
            bank_id: bank.id.clone(),
            elapsed_ms: start.elapsed().as_millis() as u64,
            slots: out_dtos,
        })
    }

    /// Pulls a single hardware slot, saves an untouched backup in `hw_slot_backups`,
    /// updates `hw_slots`, and optionally saves/links it in the SQLite software library.
    #[allow(clippy::too_many_arguments)]
    pub fn pull_slot<T: HwTransport>(
        profile: &Profile,
        db: &EngineDb,
        transport: &mut T,
        inst_id: &str,
        device_id: u8,
        bank_id: &str,
        slot: u16,
        save_to_library: bool,
    ) -> Result<PullSlotResult, EngineError> {
        let storage = Self::require_storage(profile)?;
        let bank = Self::require_bank(storage, bank_id)?;
        if !bank.is_slot_in_range(slot) {
            return Err(EngineError::Storage(
                patchscreen_core::storage::StorageError::SlotOutOfRange {
                    bank_id: bank.id.clone(),
                    slot,
                },
            ));
        }

        transport.select_bank(profile, device_id, bank)?;
        let frames = transport.request_dump(profile, device_id, bank, slot)?;
        let bytes_received: usize = frames.iter().map(|f| f.len()).sum();
        let full_unpacked = storage.unpack_dump(&frames)?;

        let slot_unpacked = if storage.transfer.kind == TransferKind::BankContainer {
            let bc = storage
                .transfer
                .bank_container
                .as_ref()
                .ok_or_else(|| EngineError::StorageUnsupported("missing bank_container".into()))?;
            extract_container_slot(storage, bc, &full_unpacked, slot)?
        } else {
            full_unpacked.clone()
        };

        let (raw_name, params_i32) = storage.decode_params(&slot_unpacked)?;
        let sep = storage
            .name_query
            .as_ref()
            .and_then(|nq| nq.category_separator.as_deref());
        let (clean_name, category) = split_name_category(&raw_name, sep);
        let patch_name = if clean_name.is_empty() {
            format!("{} {:03}", bank.label, slot)
        } else {
            clean_name
        };

        let sha = sha256_hex(&full_unpacked);
        let backup_id = next_backup_id(inst_id, bank_id, slot);
        let now = now_iso();

        // Always persist an untouched backup on pull.
        db.insert_hw_backup(&HwSlotBackupRecord {
            backup_id: backup_id.clone(),
            inst_id: inst_id.to_string(),
            bank_id: bank.id.clone(),
            slot,
            rom_id: bank.rom_id,
            name: Some(patch_name.clone()),
            raw_blob: full_unpacked.clone(),
            sha256: sha.clone(),
            reason: "pull".into(),
            created_at: now.clone(),
        })?;

        db.upsert_hw_slot(&HwSlotRecord {
            inst_id: inst_id.to_string(),
            bank_id: bank.id.clone(),
            slot,
            rom_id: bank.rom_id,
            name: Some(patch_name.clone()),
            category: category.clone(),
            writable: bank.is_slot_writable(slot),
            reserved: bank.is_slot_reserved(slot),
            raw_blob: Some(slot_unpacked.clone()),
            sha256: Some(sha256_hex(&slot_unpacked)),
            scanned_at: now.clone(),
        })?;

        let params_json: BTreeMap<String, serde_json::Value> = params_i32
            .into_iter()
            .map(|(k, v)| (k, serde_json::json!(v)))
            .collect();

        let hw_link = HwLinkDto {
            bank_id: bank.id.clone(),
            slot,
            rom_id: bank.rom_id,
            hw_name: Some(patch_name.clone()),
            last_synced_at: Some(now.clone()),
            raw_sha256: Some(sha256_hex(&slot_unpacked)),
            sync_state: HwSyncState::Synced,
        };

        let patch = if save_to_library {
            db.upsert_patch(
                inst_id,
                &profile.meta.id,
                &UpsertPatchInput {
                    preset_id: None,
                    name: patch_name,
                    category,
                    source_bank: Some(bank.id.clone()),
                    tags: vec!["hardware-pull".into()],
                    params: params_json,
                    custom_labels: BTreeMap::new(),
                    is_favorite: false,
                    as_copy: false,
                    hw_link: Some(hw_link),
                    raw_blob: Some(slot_unpacked),
                },
            )?
        } else {
            PatchDto {
                preset_id: String::new(),
                inst_id: inst_id.to_string(),
                name: patch_name,
                category,
                source_bank: Some(bank.id.clone()),
                tags: Vec::new(),
                params: params_json,
                custom_labels: BTreeMap::new(),
                is_favorite: false,
                hw_link: Some(hw_link),
                updated_at: now,
            }
        };

        Ok(PullSlotResult {
            patch,
            backup_id,
            bytes_received,
        })
    }

    /// Computes a dry-run hardware write preview without transmitting ANY bytes.
    pub fn dry_run_write(
        profile: &Profile,
        db: &EngineDb,
        req: &HwWriteRequest,
    ) -> Result<DryRunWriteResult, EngineError> {
        let storage = Self::require_storage(profile)?;
        let bank = storage.check_slot_writable(&req.bank_id, req.slot)?;

        let patch = db
            .get_patch_for_profile(&req.inst_id, &profile.meta.id, &req.preset_id)?
            .ok_or_else(|| EngineError::NotFound(format!("patch '{}'", req.preset_id)))?;
        let base_slot =
            Self::load_base_slot_bytes(profile, storage, db, &req.inst_id, bank, req.slot, &patch)?;
        let (_, base_params) = storage
            .decode_params(&base_slot)
            .unwrap_or_else(|_| (String::new(), BTreeMap::new()));

        let desired_params = Self::extract_mapped_params(storage, &patch, req.params_override.as_ref());
        let mut changed_params = BTreeMap::new();
        for (k, &v) in &desired_params {
            if base_params.get(k).copied() != Some(v) {
                changed_params.insert(k.clone(), v);
            }
        }

        let target_name = req.name_override.as_deref().unwrap_or(&patch.name);
        let patched_slot = storage.apply_params_to_base(&base_slot, Some(target_name), &desired_params)?;

        let payload_to_encode = if storage.transfer.kind == TransferKind::BankContainer {
            let bc = storage
                .transfer
                .bank_container
                .as_ref()
                .ok_or_else(|| EngineError::StorageUnsupported("missing bank_container".into()))?;
            let bank_buf =
                Self::load_base_bank_bytes(profile, storage, db, &req.inst_id, bank, bc)?;
            splice_container_slot(storage, bc, &bank_buf, req.slot, &patched_slot)?
        } else {
            patched_slot
        };

        let frames = Self::build_bank_slot_write_frames(
            profile,
            req.device_id,
            bank,
            req.slot,
            &payload_to_encode,
        )?;
        let bytes_to_send: usize = frames.iter().map(|f| f.len()).sum();

        let mut warnings = Vec::new();
        if storage.quirks.requires_memory_protect_off {
            warnings.push("Disable Memory Protect on the synthesizer before writing.".into());
        }
        if !req.experimental_hw_write {
            warnings.push(
                "Experimental Hardware Writes are disabled in Settings (dry-run only).".into(),
            );
        }
        if storage.transfer.kind == TransferKind::BankContainer {
            warnings.push(
                "Whole-bank container write: all sibling slots are preserved via splice-write."
                    .into(),
            );
        }

        Ok(DryRunWriteResult {
            dry_run: true,
            bank_id: bank.id.clone(),
            slot: req.slot,
            target_name: target_name.to_string(),
            packet_count: frames.len(),
            bytes_to_send,
            checksum_hook: storage.checksum.hook.clone(),
            preserve_unknown_bytes: storage.preserve_unknown_bytes,
            changed_params,
            warnings,
        })
    }

    /// Performs a guarded live write to a writable hardware slot:
    /// 1. Enforces `allow_hw_write && experimental_hw_write`.
    /// 2. Enforces writable & non-reserved slot.
    /// 3. Pulls the destination slot and records a pre-overwrite backup in `hw_slot_backups`.
    /// 4. Applies mapped params with `preserve_unknown_bytes` (and bank splice for `bank_container`).
    /// 5. Encodes and sends frames + executes `post_write_action`.
    /// 6. Updates `hw_slots` and the software patch's `hw_link` (`synced`).
    pub fn live_write<T: HwTransport>(
        profile: &Profile,
        db: &EngineDb,
        transport: &mut T,
        req: &HwWriteRequest,
    ) -> Result<LiveWriteResult, EngineError> {
        let start = Instant::now();
        if !req.allow_hw_write || !req.experimental_hw_write {
            return Err(EngineError::HardwareWriteDisabled);
        }

        let storage = Self::require_storage(profile)?;
        let bank = storage.check_slot_writable(&req.bank_id, req.slot)?;
        if req.device_id == 0x7F {
            return Err(EngineError::BroadcastIdRefused);
        }

        let patch = db
            .get_patch_for_profile(&req.inst_id, &profile.meta.id, &req.preset_id)?
            .ok_or_else(|| EngineError::NotFound(format!("patch '{}'", req.preset_id)))?;

        // Select target bank (`bank.select_sysex`) and pull destination slot FIRST to capture
        // untouched pre-overwrite backup.
        transport.select_bank(profile, req.device_id, bank)?;
        let orig_frames = transport.request_dump(profile, req.device_id, bank, req.slot)?;
        let orig_full_unpacked = storage.unpack_dump(&orig_frames)?;
        let (orig_slot_unpacked, bank_container_base) =
            if storage.transfer.kind == TransferKind::BankContainer {
                let bc = storage.transfer.bank_container.as_ref().ok_or_else(|| {
                    EngineError::StorageUnsupported("missing bank_container".into())
                })?;
                let slot_bytes = extract_container_slot(storage, bc, &orig_full_unpacked, req.slot)?;
                (slot_bytes, Some(orig_full_unpacked.clone()))
            } else {
                (orig_full_unpacked.clone(), None)
            };

        let (orig_name, _) = storage
            .decode_params(&orig_slot_unpacked)
            .unwrap_or_else(|_| (String::new(), BTreeMap::new()));
        let backup_id = next_backup_id(&req.inst_id, &bank.id, req.slot);
        let now = now_iso();
        db.insert_hw_backup(&HwSlotBackupRecord {
            backup_id: backup_id.clone(),
            inst_id: req.inst_id.clone(),
            bank_id: bank.id.clone(),
            slot: req.slot,
            rom_id: bank.rom_id,
            name: if orig_name.is_empty() {
                None
            } else {
                Some(orig_name)
            },
            raw_blob: orig_full_unpacked.clone(),
            sha256: sha256_hex(&orig_full_unpacked),
            reason: format!("pre-write {}", patch.preset_id),
            created_at: now.clone(),
        })?;

        // Patch mapped fields while preserving every unknown byte.
        let desired_params = Self::extract_mapped_params(storage, &patch, req.params_override.as_ref());
        let target_name = req.name_override.as_deref().unwrap_or(&patch.name);
        let patched_slot =
            storage.apply_params_to_base(&orig_slot_unpacked, Some(target_name), &desired_params)?;

        let payload_to_send = if let Some(ref bank_base) = bank_container_base {
            let bc = storage
                .transfer
                .bank_container
                .as_ref()
                .ok_or_else(|| EngineError::StorageUnsupported("missing bank_container".into()))?;
            splice_container_slot(storage, bc, bank_base, req.slot, &patched_slot)?
        } else {
            patched_slot.clone()
        };

        let wire_frames = storage.encode_dump(req.device_id, bank, req.slot, &payload_to_send)?;
        let bytes_sent: usize = wire_frames.iter().map(|f| f.len()).sum();

        let _acks = transport.write_dump(profile, req.device_id, bank, req.slot, &wire_frames)?;
        transport.post_write_for_part(
            profile,
            req.device_id,
            bank,
            req.slot,
            Some(1),
            storage.quirks.post_write_action,
        )?;

        let (hw_name, _) = storage
            .decode_params(&patched_slot)
            .unwrap_or_else(|_| (target_name.to_string(), BTreeMap::new()));
        let new_sha = sha256_hex(&patched_slot);

        db.upsert_hw_slot(&HwSlotRecord {
            inst_id: req.inst_id.clone(),
            bank_id: bank.id.clone(),
            slot: req.slot,
            rom_id: bank.rom_id,
            name: Some(hw_name.clone()),
            category: patch.category.clone(),
            writable: true,
            reserved: false,
            raw_blob: Some(patched_slot.clone()),
            sha256: Some(new_sha.clone()),
            scanned_at: now.clone(),
        })?;

        let link = HwLinkDto {
            bank_id: bank.id.clone(),
            slot: req.slot,
            rom_id: bank.rom_id,
            hw_name: Some(hw_name.clone()),
            last_synced_at: Some(now),
            raw_sha256: Some(new_sha),
            sync_state: HwSyncState::Synced,
        };
        db.update_patch_hw_link(&patch.preset_id, &link, Some(&patched_slot))?;

        let mut warnings = Vec::new();
        if storage.quirks.requires_memory_protect_off {
            warnings.push("Ensure Memory Protect remains Off while verifying on hardware.".into());
        }

        Ok(LiveWriteResult {
            written: true,
            backup_id,
            bank_id: bank.id.clone(),
            slot: req.slot,
            hw_name,
            bytes_sent,
            elapsed_ms: start.elapsed().as_millis() as u64,
            verified: false,
            warnings,
        })
    }

    /// Restores a previously saved pre-overwrite backup blob back to hardware.
    #[allow(clippy::too_many_arguments)]
    pub fn restore_backup<T: HwTransport>(
        profile: &Profile,
        db: &EngineDb,
        transport: &mut T,
        inst_id: &str,
        device_id: u8,
        backup_id: &str,
        allow_hw_write: bool,
        experimental_hw_write: bool,
    ) -> Result<RestoreBackupResult, EngineError> {
        let start = Instant::now();
        if !allow_hw_write || !experimental_hw_write {
            return Err(EngineError::HardwareWriteDisabled);
        }
        let storage = Self::require_storage(profile)?;
        let backup = db
            .get_hw_backup(backup_id)?
            .ok_or_else(|| EngineError::NotFound(format!("backup '{backup_id}'")))?;
        if backup.inst_id != inst_id {
            return Err(EngineError::NotFound(format!(
                "backup '{backup_id}' does not belong to instrument '{inst_id}'"
            )));
        }
        let actual_sha = sha256_hex(&backup.raw_blob);
        if !actual_sha.eq_ignore_ascii_case(&backup.sha256) {
            return Err(EngineError::InvalidDump(format!(
                "backup '{}' SHA-256 integrity mismatch: expected {}, got {actual_sha}",
                backup.backup_id, backup.sha256
            )));
        }
        let bank = storage.check_slot_writable(&backup.bank_id, backup.slot)?;

        // Capture a pre-restore safety backup of the current hardware slot before overwriting.
        transport.select_bank(profile, device_id, bank)?;
        let cur_frames = transport.request_dump(profile, device_id, bank, backup.slot)?;
        let cur_full_unpacked = storage.unpack_dump(&cur_frames)?;
        let cur_slot_unpacked = if storage.transfer.kind == TransferKind::BankContainer {
            let bc = storage
                .transfer
                .bank_container
                .as_ref()
                .ok_or_else(|| EngineError::StorageUnsupported("missing bank_container".into()))?;
            extract_container_slot(storage, bc, &cur_full_unpacked, backup.slot)?
        } else {
            cur_full_unpacked.clone()
        };
        let (cur_name, _) = storage
            .decode_params(&cur_slot_unpacked)
            .unwrap_or_else(|_| (String::new(), BTreeMap::new()));
        let now = now_iso();
        db.insert_hw_backup(&HwSlotBackupRecord {
            backup_id: next_backup_id(inst_id, &bank.id, backup.slot),
            inst_id: inst_id.to_string(),
            bank_id: bank.id.clone(),
            slot: backup.slot,
            rom_id: bank.rom_id,
            name: if cur_name.is_empty() {
                None
            } else {
                Some(cur_name)
            },
            raw_blob: cur_full_unpacked.clone(),
            sha256: sha256_hex(&cur_full_unpacked),
            reason: format!("pre-restore {}", backup.backup_id),
            created_at: now.clone(),
        })?;

        let frames = storage.encode_dump(device_id, bank, backup.slot, &backup.raw_blob)?;
        let bytes_sent: usize = frames.iter().map(|f| f.len()).sum();
        transport.write_dump(profile, device_id, bank, backup.slot, &frames)?;
        transport.post_write_for_part(
            profile,
            device_id,
            bank,
            backup.slot,
            Some(1),
            storage.quirks.post_write_action,
        )?;

        let restored_slot_unpacked = if storage.transfer.kind == TransferKind::BankContainer {
            let bc = storage
                .transfer
                .bank_container
                .as_ref()
                .ok_or_else(|| EngineError::StorageUnsupported("missing bank_container".into()))?;
            extract_container_slot(storage, bc, &backup.raw_blob, backup.slot)?
        } else {
            backup.raw_blob.clone()
        };
        let (restored_raw_name, _) = storage
            .decode_params(&restored_slot_unpacked)
            .unwrap_or_else(|_| (backup.name.clone().unwrap_or_default(), BTreeMap::new()));
        let sep = storage
            .name_query
            .as_ref()
            .and_then(|nq| nq.category_separator.as_deref());
        let (clean_name, category) = split_name_category(&restored_raw_name, sep);
        db.upsert_hw_slot(&HwSlotRecord {
            inst_id: inst_id.to_string(),
            bank_id: bank.id.clone(),
            slot: backup.slot,
            rom_id: bank.rom_id,
            name: if clean_name.is_empty() {
                backup.name.clone()
            } else {
                Some(clean_name)
            },
            category,
            writable: bank.is_slot_writable(backup.slot),
            reserved: bank.is_slot_reserved(backup.slot),
            raw_blob: Some(restored_slot_unpacked.clone()),
            sha256: Some(sha256_hex(&restored_slot_unpacked)),
            scanned_at: now,
        })?;

        Ok(RestoreBackupResult {
            restored: true,
            backup_id: backup.backup_id,
            bank_id: backup.bank_id,
            slot: backup.slot,
            bytes_sent,
            elapsed_ms: start.elapsed().as_millis() as u64,
        })
    }

    fn extract_mapped_params(
        storage: &StorageSpec,
        patch: &PatchDto,
        override_params: Option<&BTreeMap<String, i32>>,
    ) -> BTreeMap<String, i32> {
        let mut out = BTreeMap::new();
        for field in &storage.field_map {
            if let Some(ov) = override_params
                && let Some(&v) = ov.get(&field.param_id)
            {
                out.insert(field.param_id.clone(), v);
                continue;
            }
            if let Some(jv) = patch.params.get(&field.param_id) {
                if let Some(n) = jv.as_i64().and_then(|n| i32::try_from(n).ok()) {
                    out.insert(field.param_id.clone(), n);
                } else if let Some(b) = jv.as_bool() {
                    out.insert(field.param_id.clone(), if b { 1 } else { 0 });
                }
            }
        }
        out
    }

    fn load_base_slot_bytes(
        profile: &Profile,
        storage: &StorageSpec,
        db: &EngineDb,
        inst_id: &str,
        bank: &StorageBank,
        slot: u16,
        patch: &PatchDto,
    ) -> Result<Vec<u8>, EngineError> {
        if let Some(cached) = db.get_hw_slot(inst_id, &bank.id, slot)?
            && let Some(blob) = cached.raw_blob
            && !blob.is_empty()
        {
            return Ok(blob);
        }
        if let Some(rec) = db.get_preset(&patch.preset_id)?
            && !rec.raw_blob.is_empty()
        {
            return Ok(rec.raw_blob);
        }
        Ok(storage.build_default_unpacked_slot(profile))
    }

    fn load_base_bank_bytes(
        profile: &Profile,
        storage: &StorageSpec,
        db: &EngineDb,
        inst_id: &str,
        bank: &StorageBank,
        bc: &patchscreen_core::storage::BankContainerDef,
    ) -> Result<Vec<u8>, EngineError> {
        if let Some(bak) = db.list_hw_backups(inst_id, Some(&bank.id), None)?.into_iter().next() {
            return Ok(bak.raw_blob);
        }
        let payload_len = bc
            .slots_per_bank
            .checked_mul(bc.slot_stride_bytes)
            .ok_or_else(|| EngineError::InvalidDump("bank_container byte size overflow".into()))?;
        let len = if storage.packing.unpacked_len > 0 {
            storage.packing.unpacked_len
        } else {
            payload_len
        };
        if len > MAX_STORAGE_UNPACKED_BYTES {
            return Err(EngineError::InvalidDump(format!(
                "bank_container size {len} exceeds max {MAX_STORAGE_UNPACKED_BYTES}"
            )));
        }
        let mut bank_buf = vec![0u8; len];
        let default_slot = storage.build_default_unpacked_slot(profile);
        if default_slot.len() == bc.slot_stride_bytes {
            for slot_idx in 0..bc.slots_per_bank {
                if let Ok(spliced) =
                    splice_container_slot(storage, bc, &bank_buf, slot_idx as u16, &default_slot)
                {
                    bank_buf = spliced;
                }
            }
        }
        Ok(bank_buf)
    }
}
