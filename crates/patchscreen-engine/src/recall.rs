//! Two-Tier XL-7 Total Recall planner (`docs/SPEC.md` §3.3, `M1B.2`).
//!
//! - **Diff-on-recall:** Emits **`0 B`** for unchanged parameters / bank / program.
//! - **Tier 1 (`tier1_multi_macro`):** Setup/Bank (`CC0`/`CC32`) + PC + Quick-Edit A–P CCs /
//!   macros (`0` Flash writes, `<0.5 s` SLA).
//! - **Tier 2A (`tier2a_edit_buffer`):** 1 focused channel deep edit via `PRESET_SELECT = -1`
//!   with `K=8` batching (`0` Flash writes, `<0.5 s` SLA).
//! - **Tier 2B (`tier2b_scratch_slots`):** Opt-in multi-part deep edits into `User Bank 3`
//!   (`User 496..511`) backed by `slot_leases` SHA-256 cache (`0` Flash writes on hit;
//!   requires `allow_flash_writes: true` on cold miss; `max(150, pkt_delay_ms)` pause +
//!   ROM-ID-preserving `0A 01` unlock footer + cancelable `recall_progress` events).

use std::collections::BTreeMap;

use patchscreen_core::profile::{CodecKind, Profile};
use patchscreen_core::wire::{RecallPartState, RecallTier, WireMessage};

use crate::db::{EngineDb, SlotLeaseRecord, sha256_hex};
use crate::error::EngineError;
use crate::mux::{
    BulkDumpJob, DEFAULT_DUMP_UPLOAD_MIN_MS, build_channel_unlock_footer, split_sysex_frames,
};
use crate::q2_serializer::{Q2EditItem, encode_cc_wire_value, resolve_wire_channel};
use crate::shadow_state::ShadowState;
use crate::sysex_asm::{validate_sysex_frame_bytes, validate_unicast_device_id};

/// Inputs to [`RecallEngine::plan_recall`].
#[derive(Debug, Clone)]
pub struct RecallRequest {
    pub seq: Option<u64>,
    pub inst_id: String,
    pub device_id: u8,
    pub project_key: String,
    pub tier: RecallTier,
    pub parts: Vec<RecallPartState>,
    pub focused_edit_part: Option<u8>,
    pub allow_flash_writes: bool,
    pub pkt_delay_ms: u32,
    /// Optional raw dump payloads keyed by `blob_sha256` for cold Tier 2B uploads.
    pub dump_blobs: BTreeMap<String, Vec<u8>>,
}

/// Complete planned recall operations ready to feed into [`crate::mux::PriorityMux`].
#[derive(Debug, Clone, Default)]
pub struct RecallPlan {
    pub q1_messages: Vec<Vec<u8>>,
    pub q2_edits: Vec<Q2EditItem>,
    pub q3_jobs: Vec<BulkDumpJob>,
    /// Scratch-slot SHA-256 lease rows planned for cold `Q3` uploads.
    /// Under [`RecallEngine::plan_recall_deferred`] / [`RecallEngine::plan_tier2b_deferred`],
    /// these are NOT yet committed to SQLite so a canceled `Q3` transfer never poisons
    /// `slot_leases`; call [`RecallEngine::commit_pending_leases`] once `Q3` finishes draining.
    pub pending_leases: Vec<SlotLeaseRecord>,
    pub bytes_planned: usize,
    pub flash_writes_count: u32,
    pub cache_hits: u32,
    pub skipped_parts: Vec<u8>,
    pub warnings: Vec<String>,
    pub progress_events: Vec<WireMessage>,
}

/// Stateless planner producing deterministic `RecallPlan` outputs.
pub struct RecallEngine;

impl RecallEngine {
    pub fn plan_recall(
        profile: &Profile,
        shadow: &mut ShadowState,
        db: &EngineDb,
        req: &RecallRequest,
        now_ms: u64,
    ) -> Result<RecallPlan, EngineError> {
        Self::plan_recall_with_mode(profile, shadow, db, req, now_ms, true)
    }

    /// Plans recall identically to [`Self::plan_recall`], except Tier 2B cold-miss `slot_leases`
    /// are recorded in [`RecallPlan::pending_leases`] WITHOUT writing to SQLite until the caller
    /// invokes [`Self::commit_pending_leases`] after `Q3` completes on the wire (`#42 P0-4`).
    pub fn plan_recall_deferred(
        profile: &Profile,
        shadow: &mut ShadowState,
        db: &EngineDb,
        req: &RecallRequest,
        now_ms: u64,
    ) -> Result<RecallPlan, EngineError> {
        Self::plan_recall_with_mode(profile, shadow, db, req, now_ms, false)
    }

    /// Convenience alias for deferred Tier 2B recall planning (`#42 P0-4`).
    pub fn plan_tier2b_deferred(
        profile: &Profile,
        shadow: &mut ShadowState,
        db: &EngineDb,
        req: &RecallRequest,
        now_ms: u64,
    ) -> Result<RecallPlan, EngineError> {
        validate_unicast_device_id(req.device_id)?;
        let mut plan = RecallPlan::default();
        Self::plan_tier2b(profile, shadow, db, req, now_ms, false, &mut plan)?;
        Ok(plan)
    }

    /// Commits deferred Tier 2B `pending_leases` into SQLite `slot_leases` and updates
    /// `ShadowState::part_rom_ids` after all `Q3` dump packets have finished transmitting.
    pub fn commit_pending_leases(
        db: &EngineDb,
        shadow: &mut ShadowState,
        leases: &[SlotLeaseRecord],
    ) -> Result<(), EngineError> {
        for lease in leases {
            db.upsert_slot_lease(lease)?;
            if let Some(p) = lease.part {
                shadow.part_rom_ids.insert(p, lease.rom_id);
            }
        }
        Ok(())
    }

    fn plan_recall_with_mode(
        profile: &Profile,
        shadow: &mut ShadowState,
        db: &EngineDb,
        req: &RecallRequest,
        now_ms: u64,
        commit_leases_immediately: bool,
    ) -> Result<RecallPlan, EngineError> {
        validate_unicast_device_id(req.device_id)?;
        let mut plan = RecallPlan::default();

        match req.tier {
            RecallTier::Tier1MultiMacro => {
                Self::plan_tier1(profile, shadow, req, &mut plan)?;
            }
            RecallTier::Tier2aEditBuffer => {
                Self::plan_tier2a(profile, shadow, req, &mut plan)?;
            }
            RecallTier::Tier2bScratchSlots => {
                Self::plan_tier2b(
                    profile,
                    shadow,
                    db,
                    req,
                    now_ms,
                    commit_leases_immediately,
                    &mut plan,
                )?;
            }
        }

        Ok(plan)
    }

    fn plan_tier1(
        profile: &Profile,
        shadow: &ShadowState,
        req: &RecallRequest,
        plan: &mut RecallPlan,
    ) -> Result<(), EngineError> {
        for ps in &req.parts {
            let wire_ch = resolve_wire_channel(profile, ps.part);

            // Diff Bank/Program changes (0 B when identical to Shadow State).
            let current_bp = shadow.part_bank_program.get(&ps.part).copied().unwrap_or((None, None, None));
            let desired_bp = (ps.bank_cc0, ps.bank_cc32, ps.program);
            if current_bp != desired_bp
                && (ps.bank_cc0.is_some() || ps.bank_cc32.is_some() || ps.program.is_some())
            {
                if let Some(cc0) = ps.bank_cc0
                    && current_bp.0 != Some(cc0)
                {
                    let msg = vec![0xB0 | wire_ch, 0, cc0 & 0x7F];
                    plan.bytes_planned += msg.len();
                    plan.q1_messages.push(msg);
                }
                if let Some(cc32) = ps.bank_cc32
                    && current_bp.1 != Some(cc32)
                {
                    let msg = vec![0xB0 | wire_ch, 32, cc32 & 0x7F];
                    plan.bytes_planned += msg.len();
                    plan.q1_messages.push(msg);
                }
                if let Some(prog) = ps.program
                    && current_bp.2 != Some(prog)
                {
                    let msg = vec![0xC0 | wire_ch, prog & 0x7F];
                    plan.bytes_planned += msg.len();
                    plan.q1_messages.push(msg);
                }
            }

            Self::diff_part_values(profile, shadow, req.device_id, ps, None, plan)?;
        }
        Ok(())
    }

    fn plan_tier2a(
        profile: &Profile,
        shadow: &ShadowState,
        req: &RecallRequest,
        plan: &mut RecallPlan,
    ) -> Result<(), EngineError> {
        let focused = req
            .focused_edit_part
            .or_else(|| req.parts.first().map(|p| p.part));
        let preset_val = profile.addressing.edit_buffer_preset_value.or(Some(-1));

        for ps in &req.parts {
            let is_focused = Some(ps.part) == focused;
            if is_focused {
                let raw_blob_opt = ps
                    .deep_blob_sha256
                    .as_ref()
                    .and_then(|sha| req.dump_blobs.get(sha))
                    .map(Vec::as_slice);
                let mut desired_by_id = BTreeMap::new();
                for (key, val_json) in &ps.values {
                    let param = if let Ok(idx) = key.parse::<u16>() {
                        profile.param_by_index(idx)
                    } else {
                        profile.param_by_id(key)
                    };
                    if let Some(p) = param
                        && let Some(v) = val_json
                            .as_i64()
                            .and_then(|n| i32::try_from(n).ok())
                            .or_else(|| val_json.as_bool().map(|b| if b { 1 } else { 0 }))
                    {
                        desired_by_id.insert(p.id.clone(), v.clamp(p.range[0], p.range[1]));
                    }
                }

                let mut emitted_edit_buffer = false;
                let mut covered_ids = std::collections::BTreeSet::new();
                if (raw_blob_opt.is_some() || !desired_by_id.is_empty())
                    && let Some(storage) = &profile.storage
                    && let Ok(Some((eb_frames, covered))) = storage.encode_edit_buffer_dump(
                        profile,
                        req.device_id,
                        ps.part,
                        None,
                        &desired_by_id,
                        raw_blob_opt,
                    )
                    && !eb_frames.is_empty()
                {
                    for f in eb_frames {
                        plan.bytes_planned += f.len();
                        plan.q1_messages.push(f);
                    }
                    covered_ids = covered;
                    emitted_edit_buffer = true;
                }

                if emitted_edit_buffer {
                    if !covered_ids.is_empty() {
                        let mut uncovered = ps.clone();
                        uncovered.values.retain(|key, _| {
                            let p = if let Ok(idx) = key.parse::<u16>() {
                                profile.param_by_index(idx)
                            } else {
                                profile.param_by_id(key)
                            };
                            p.is_none_or(|param| !covered_ids.contains(&param.id))
                        });
                        if !uncovered.values.is_empty() {
                            Self::diff_part_values(
                                profile,
                                shadow,
                                req.device_id,
                                &uncovered,
                                preset_val,
                                plan,
                            )?;
                        }
                    }
                } else {
                    Self::diff_part_values(profile, shadow, req.device_id, ps, preset_val, plan)?;
                }
            } else {
                // Non-focused parts still recall Tier 1 macros/program with 0 Flash writes.
                let mut tier1_only = req.clone();
                tier1_only.parts = vec![ps.clone()];
                Self::plan_tier1(profile, shadow, &tier1_only, plan)?;
                if ps.deep_blob_sha256.is_some() {
                    plan.skipped_parts.push(ps.part);
                    plan.warnings.push(format!(
                        "part {} deep blob skipped under tier2a_edit_buffer (single shared Edit Buffer)",
                        ps.part
                    ));
                }
            }
        }
        Ok(())
    }

    fn plan_tier2b(
        profile: &Profile,
        shadow: &mut ShadowState,
        db: &EngineDb,
        req: &RecallRequest,
        now_ms: u64,
        commit_leases_immediately: bool,
        plan: &mut RecallPlan,
    ) -> Result<(), EngineError> {
        let scratch = profile
            .capabilities
            .scratch_user_slots
            .as_ref()
            .ok_or(EngineError::ScratchSlotsUnavailable)?;

        let dump_min_ms = profile
            .capabilities
            .packet_delay_ms
            .dump_upload_min_ms
            .unwrap_or(DEFAULT_DUMP_UPLOAD_MIN_MS);
        let pause_ms = dump_min_ms.max(req.pkt_delay_ms);

        let total_parts = req.parts.len() as u32;
        // Map of `blob_sha256 -> (q3_job_idx, bank_cc0, bank_cc32, slot_num)` for cold uploads
        // already queued in THIS plan so two parts sharing the same blob upload once and both
        // switch to the scratch slot strictly AFTER Q3 completes!
        let mut in_plan_jobs: BTreeMap<String, (usize, u8, u8, u16)> = BTreeMap::new();

        for (i, ps) in req.parts.iter().enumerate() {
            let wire_ch = resolve_wire_channel(profile, ps.part);

            if let Some(sha) = &ps.deep_blob_sha256 {
                // 1a. Intra-plan deduplication: if an earlier part in this recall already queued
                // a cold Q3 upload for the same SHA-256, append this part's Bank/PC onto that job!
                if let Some(&(job_idx, bank_cc0, bank_cc32, slot_num)) = in_plan_jobs.get(sha) {
                    plan.cache_hits += 1;
                    let trailing = [
                        vec![0xB0 | wire_ch, 0, bank_cc0 & 0x7F],
                        vec![0xB0 | wire_ch, 32, bank_cc32 & 0x7F],
                        vec![0xC0 | wire_ch, (slot_num as u8) & 0x7F],
                    ];
                    for msg in trailing {
                        plan.bytes_planned += msg.len();
                        plan.q3_jobs[job_idx].packets.push(msg);
                    }
                    if commit_leases_immediately {
                        shadow.part_rom_ids.insert(ps.part, 0);
                    }
                    continue;
                }

                // 1b. Check committed SQLite SHA-256 scratch slot lease cache.
                if let Some(lease) = db.find_slot_lease_by_sha256(&req.inst_id, sha)? {
                    db.touch_slot_lease(&req.inst_id, lease.slot_index, now_ms as i64)?;
                    plan.cache_hits += 1;
                    let target_bp = (Some(lease.bank_cc0), Some(lease.bank_cc32), Some(lease.slot_num as u8));
                    let current_bp = shadow
                        .part_bank_program
                        .get(&ps.part)
                        .copied()
                        .unwrap_or((None, None, None));
                    if current_bp != target_bp {
                        for msg in [
                            vec![0xB0 | wire_ch, 0, lease.bank_cc0 & 0x7F],
                            vec![0xB0 | wire_ch, 32, lease.bank_cc32 & 0x7F],
                            vec![0xC0 | wire_ch, (lease.slot_num as u8) & 0x7F],
                        ] {
                            plan.bytes_planned += msg.len();
                            plan.q1_messages.push(msg);
                        }
                    }
                    shadow.part_rom_ids.insert(ps.part, lease.rom_id);
                } else {
                    // 2. Cold miss — strictly guard Flash writes!
                    if !req.allow_flash_writes {
                        return Err(EngineError::FlashWriteDenied);
                    }
                    let raw_blob = req.dump_blobs.get(sha).ok_or_else(|| {
                        EngineError::InvalidDump(format!(
                            "missing dump payload for SHA-256 {sha} on part {}",
                            ps.part
                        ))
                    })?;
                    let actual_sha = sha256_hex(raw_blob);
                    if !actual_sha.eq_ignore_ascii_case(sha) {
                        return Err(EngineError::InvalidDump(format!(
                            "dump payload SHA-256 mismatch on part {}: expected {sha}, got {actual_sha}",
                            ps.part
                        )));
                    }

                    let reserved_in_plan: Vec<u16> =
                        plan.pending_leases.iter().map(|l| l.slot_index).collect();
                    let (slot_index, slot_num, global_index) =
                        Self::allocate_scratch_slot_excluding(db, &req.inst_id, scratch, &reserved_in_plan)?;
                    let is_user_slot = slot_num >= scratch.slot_start && slot_num <= scratch.slot_end;
                    if !is_user_slot {
                        return Err(EngineError::NonUserSlotRefused);
                    }

                    // Build complete 0xF0..0xF7 SysEx frames for `slot_num` (`#42 P0-2`, `#45 P1-7`):
                    // - If `raw_blob` is an unpacked preset payload (not starting with `0xF0`),
                    //   encode it via `profile.storage` targeting the exact allocated `slot_num`!
                    // - If `raw_blob` is already wire SysEx, split strictly on `0xF0..0xF7` frame boundaries.
                    let mut packets = Self::encode_or_split_recall_dump(
                        profile,
                        req.device_id,
                        scratch.bank_cc32,
                        slot_num,
                        raw_blob,
                    )?;

                    // Channel-targeted ROM-ID-preserving `01 01 <ch> 00 0A 01 00 00` unlock footer (`#45 P1-8`).
                    let unlock_footer = build_channel_unlock_footer(req.device_id, Some(ps.part), 0)?;
                    packets.push(unlock_footer);

                    // Select the newly written scratch slot AFTER the Q3 bulk dump + unlock footer
                    // complete on the wire (never enqueue into Q1 ahead of Q3!).
                    let bank_cc0 = scratch.bank_cc0.unwrap_or(0);
                    let bank_cc32 = scratch.bank_cc32.unwrap_or(3);
                    packets.push(vec![0xB0 | wire_ch, 0, bank_cc0 & 0x7F]);
                    packets.push(vec![0xB0 | wire_ch, 32, bank_cc32 & 0x7F]);
                    packets.push(vec![0xC0 | wire_ch, (slot_num as u8) & 0x7F]);

                    let pkt_count = packets.len();
                    let job_bytes: usize = packets.iter().map(|p| p.len()).sum();
                    plan.bytes_planned += job_bytes;
                    plan.flash_writes_count += 1;

                    let job = BulkDumpJob {
                        job_id: 0,
                        device_id: req.device_id,
                        target_rom_id: 0,
                        target_slot: Some(global_index),
                        is_user_slot: true,
                        packets,
                        next_packet_idx: 0,
                        inter_packet_pause_ms: pause_ms,
                        next_send_at_ms: now_ms,
                        canceled: false,
                        append_unlock_footer: false, // already appended above
                    };
                    let job_idx = plan.q3_jobs.len();
                    plan.q3_jobs.push(job);
                    in_plan_jobs.insert(sha.clone(), (job_idx, bank_cc0, bank_cc32, slot_num));

                    let lease_record = SlotLeaseRecord {
                        inst_id: req.inst_id.clone(),
                        slot_index,
                        global_index,
                        bank_cc0,
                        bank_cc32,
                        slot_num,
                        blob_sha256: sha.clone(),
                        owner_project_key: Some(req.project_key.clone()),
                        part: Some(ps.part),
                        rom_id: 0,
                        write_count: 1,
                        written_at: now_ms as i64,
                        last_used_at: now_ms as i64,
                    };
                    if commit_leases_immediately {
                        db.upsert_slot_lease(&lease_record)?;
                        shadow.part_rom_ids.insert(ps.part, 0);
                    }
                    plan.pending_leases.push(lease_record);

                    let remaining = (total_parts as usize).saturating_sub(i + 1) as u64;
                    let per_ch_est_ms = (job_bytes as u64 * 1000) / 3_125
                        + (pkt_count.saturating_sub(1) as u64 * pause_ms as u64);
                    plan.progress_events.push(WireMessage::RecallProgress {
                        inst_id: req.inst_id.clone(),
                        tier: RecallTier::Tier2bScratchSlots,
                        parts_done: (i + 1) as u32,
                        parts_total: total_parts,
                        bytes_sent: plan.bytes_planned as u64,
                        eta_ms: remaining * per_ch_est_ms,
                        cancelable: true,
                    });
                }
            } else {
                // No deep blob on this part: diff standard Tier 1 state.
                let mut single_req = req.clone();
                single_req.parts = vec![ps.clone()];
                Self::plan_tier1(profile, shadow, &single_req, plan)?;
            }
        }
        Ok(())
    }

    fn allocate_scratch_slot_excluding(
        db: &EngineDb,
        inst_id: &str,
        scratch: &patchscreen_core::profile::ScratchUserSlots,
        excluded_indices: &[u16],
    ) -> Result<(u16, u16, u16), EngineError> {
        if excluded_indices.is_empty() {
            return db.allocate_lru_scratch_slot(inst_id, scratch);
        }
        if scratch.slot_end < scratch.slot_start {
            return Err(EngineError::ScratchSlotsUnavailable);
        }
        let capacity = (scratch.slot_end as u32) - (scratch.slot_start as u32) + 1;
        let leases = db.list_slot_leases(inst_id)?;
        let valid_leases: Vec<&SlotLeaseRecord> = leases
            .iter()
            .filter(|l| (l.slot_index as u32) < capacity)
            .collect();
        for idx_u32 in 0..capacity {
            let Ok(idx) = u16::try_from(idx_u32) else {
                break;
            };
            if !excluded_indices.contains(&idx) && !valid_leases.iter().any(|l| l.slot_index == idx)
            {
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
            .filter(|l| !excluded_indices.contains(&l.slot_index))
            .min_by_key(|l| (l.last_used_at, l.slot_index))
            .map(|l| l.slot_index)
            .or_else(|| {
                (0..capacity)
                    .filter_map(|i| u16::try_from(i).ok())
                    .find(|idx| !excluded_indices.contains(idx))
            })
            .ok_or(EngineError::ScratchSlotsUnavailable)?;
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

    fn encode_or_split_recall_dump(
        profile: &Profile,
        device_id: u8,
        scratch_cc32: Option<u8>,
        slot_num: u16,
        raw_blob: &[u8],
    ) -> Result<Vec<Vec<u8>>, EngineError> {
        if raw_blob.is_empty() {
            return Err(EngineError::InvalidDump("empty recall dump payload".into()));
        }
        if raw_blob[0] != 0xF0
            && let Some(storage) = &profile.storage
        {
            let bank_opt = storage
                .banks
                .iter()
                .find(|b| {
                    b.writable
                        && b.is_slot_in_range(slot_num)
                        && (scratch_cc32.is_none() || b.select_cc32 == scratch_cc32)
                })
                .or_else(|| {
                    storage
                        .banks
                        .iter()
                        .find(|b| b.writable && b.is_slot_in_range(slot_num))
                });
            if let Some(bank) = bank_opt {
                let mut frames = Vec::new();
                if let Some(sel) = &bank.select_sysex
                    && !sel.is_empty()
                {
                    validate_sysex_frame_bytes(sel)?;
                    frames.push(sel.clone());
                }
                frames.extend(storage.encode_dump(device_id, bank, slot_num, raw_blob)?);
                return Ok(frames);
            }
        }
        let frames = split_sysex_frames(raw_blob);
        for f in &frames {
            if f.first() == Some(&0xF0) {
                validate_sysex_frame_bytes(f)?;
            }
        }
        Ok(frames)
    }

    fn diff_part_values(
        profile: &Profile,
        shadow: &ShadowState,
        device_id: u8,
        ps: &RecallPartState,
        preset_context: Option<i32>,
        plan: &mut RecallPlan,
    ) -> Result<(), EngineError> {
        for (key, val_json) in &ps.values {
            let param = if let Ok(idx) = key.parse::<u16>() {
                profile.param_by_index(idx)
            } else {
                profile.param_by_id(key)
            };
            let Some(param) = param else {
                plan.warnings
                    .push(format!("unknown recall param '{key}' on part {}", ps.part));
                continue;
            };
            let Some(raw_target) = val_json
                .as_i64()
                .and_then(|v| i32::try_from(v).ok())
                .or_else(|| val_json.as_bool().map(|b| if b { 1 } else { 0 }))
            else {
                continue;
            };
            let target_val = raw_target.clamp(param.range[0], param.range[1]);

            // Diff-on-recall: unchanged values emit 0 B.
            if shadow.values.get(&(ps.part, param.index)) == Some(&target_val) {
                continue;
            }

            let is_cc = profile
                .codecs
                .get(&param.codec_ref)
                .is_some_and(|c| c.kind == CodecKind::MidiCc);
            if is_cc && let Some(cc) = param.fast_path_cc {
                let wire_ch = resolve_wire_channel(profile, ps.part);
                let wire_val = encode_cc_wire_value(param, target_val);
                let msg = vec![0xB0 | wire_ch, cc & 0x7F, wire_val];
                plan.bytes_planned += msg.len();
                plan.q1_messages.push(msg);
            } else {
                plan.bytes_planned += 12; // baseline K=1 estimate (actual may be 16–24 B on switch)
                plan.q2_edits.push(Q2EditItem {
                    device_id,
                    part: ps.part,
                    param_index: param.index,
                    value: target_val,
                    preset_context,
                });
            }
        }
        Ok(())
    }
}
