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

use synthmod_core::profile::{CodecKind, Profile};
use synthmod_core::wire::{RecallPartState, RecallTier, WireMessage};

use crate::db::{EngineDb, SlotLeaseRecord};
use crate::error::EngineError;
use crate::mux::{
    BulkDumpJob, DEFAULT_DUMP_UPLOAD_MIN_MS, build_unlock_footer, chunk_sysex_for_usb_midi,
};
use crate::q2_serializer::Q2EditItem;
use crate::shadow_state::ShadowState;
use crate::sysex_asm::validate_unicast_device_id;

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
                Self::plan_tier2b(profile, shadow, db, req, now_ms, &mut plan)?;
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
            let wire_ch = ps
                .part
                .saturating_sub(profile.addressing.part_base_offset)
                & 0x0F;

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
                Self::diff_part_values(profile, shadow, req.device_id, ps, preset_val, plan)?;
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
        let max_pkt_bytes = profile
            .dumps
            .get("preset_edit_buffer")
            .map(|d| d.max_packet_bytes as usize)
            .filter(|&n| n >= 4)
            .unwrap_or(244);

        let total_parts = req.parts.len() as u32;
        for (i, ps) in req.parts.iter().enumerate() {
            let wire_ch = ps
                .part
                .saturating_sub(profile.addressing.part_base_offset)
                & 0x0F;

            if let Some(sha) = &ps.deep_blob_sha256 {
                // 1. Check SHA-256 scratch slot lease cache.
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

                    let (slot_index, slot_num, global_index) =
                        db.allocate_lru_scratch_slot(&req.inst_id, scratch)?;
                    let is_user_slot = slot_num >= scratch.slot_start && slot_num <= scratch.slot_end;
                    if !is_user_slot {
                        return Err(EngineError::NonUserSlotRefused);
                    }

                    let mut packets = chunk_sysex_for_usb_midi(raw_blob, max_pkt_bytes);
                    // User Flash scratch slots use rom_id = 0 for the 0A 01 unlock footer.
                    let unlock_footer = build_unlock_footer(req.device_id, 0)?;
                    packets.push(unlock_footer);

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
                    plan.q3_jobs.push(job);

                    // Select the newly written scratch slot after upload.
                    let bank_cc0 = scratch.bank_cc0.unwrap_or(0);
                    let bank_cc32 = scratch.bank_cc32.unwrap_or(3);
                    for msg in [
                        vec![0xB0 | wire_ch, 0, bank_cc0 & 0x7F],
                        vec![0xB0 | wire_ch, 32, bank_cc32 & 0x7F],
                        vec![0xC0 | wire_ch, (slot_num as u8) & 0x7F],
                    ] {
                        plan.bytes_planned += msg.len();
                        plan.q1_messages.push(msg);
                    }

                    db.upsert_slot_lease(&SlotLeaseRecord {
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
                    })?;
                    shadow.part_rom_ids.insert(ps.part, 0);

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
            let Some(target_val) = val_json
                .as_i64()
                .map(|v| v as i32)
                .or_else(|| val_json.as_bool().map(|b| if b { 1 } else { 0 }))
            else {
                continue;
            };

            // Diff-on-recall: unchanged values emit 0 B.
            if shadow.values.get(&(ps.part, param.index)) == Some(&target_val) {
                continue;
            }

            let is_cc = profile
                .codecs
                .get(&param.codec_ref)
                .is_some_and(|c| c.kind == CodecKind::MidiCc);
            if is_cc && let Some(cc) = param.fast_path_cc {
                let wire_ch = ps
                    .part
                    .saturating_sub(profile.addressing.part_base_offset)
                    & 0x0F;
                let msg = vec![0xB0 | wire_ch, cc & 0x7F, target_val.clamp(0, 127) as u8];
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
