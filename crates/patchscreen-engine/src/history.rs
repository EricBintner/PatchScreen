//! Hub-side 512-step per-`(inst_id, part)` Undo/Redo history, `A | B` compare/swap slots,
//! read-only diff summary, gesture coalescing, and safe Init Patch helper (`Q5` / `1A`).

use std::collections::{BTreeMap, BTreeSet, VecDeque};

use serde::{Deserialize, Serialize};
use patchscreen_core::profile::Profile;

use crate::q2_serializer::Q2EditItem;
use crate::shadow_state::ShadowState;

/// Default maximum undo steps retained per `(inst_id, part)`.
pub const MAX_HISTORY_STEPS: usize = 512;

/// Active `A | B` comparison slot for an `(inst_id, part)`.
#[derive(Debug, Clone, Copy, Default, PartialEq, Eq, Hash, Serialize, Deserialize)]
#[serde(rename_all = "snake_case")]
pub enum AbSlot {
    #[default]
    A,
    B,
}

impl AbSlot {
    pub fn toggled(self) -> Self {
        match self {
            AbSlot::A => AbSlot::B,
            AbSlot::B => AbSlot::A,
        }
    }
}

/// Single changed parameter row inside a [`PatchDiffSummary`] or [`HistoryTransition`].
#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
pub struct ParamDiffEntry {
    pub param_index: u16,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub param_id: Option<String>,
    pub from_value: Option<i32>,
    pub to_value: Option<i32>,
    pub delta: i32,
}

/// Read-only diff summary between two parameter snapshots (`Current vs Saved` or `A vs B`).
#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
pub struct PatchDiffSummary {
    pub inst_id: String,
    pub part: u8,
    pub changed_count: usize,
    pub entries: Vec<ParamDiffEntry>,
}

/// Result of an `undo`, `redo`, `switch_ab_slot`, `swap_ab`, or `revert_to_saved` operation.
#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
pub struct HistoryTransition {
    pub active_slot: AbSlot,
    pub undo_depth: usize,
    pub redo_depth: usize,
    pub restored_values: BTreeMap<u16, i32>,
    pub diffs: Vec<ParamDiffEntry>,
}

#[derive(Debug, Clone, Default)]
struct PartHistory {
    undo_stack: VecDeque<BTreeMap<u16, i32>>,
    redo_stack: Vec<BTreeMap<u16, i32>>,
    slot_a: BTreeMap<u16, i32>,
    slot_b: BTreeMap<u16, i32>,
    slot_b_initialized: bool,
    saved_baseline: BTreeMap<u16, i32>,
    active_slot: AbSlot,
    pending_gesture_pre: Option<BTreeMap<u16, i32>>,
}

impl PartHistory {
    fn sync_active_slot(&mut self, current_values: &BTreeMap<u16, i32>) {
        match self.active_slot {
            AbSlot::A => self.slot_a = current_values.clone(),
            AbSlot::B => {
                self.slot_b = current_values.clone();
                self.slot_b_initialized = true;
            }
        }
    }

    fn push_undo_bounded(&mut self, max_steps: usize, snapshot: BTreeMap<u16, i32>) {
        if self.undo_stack.back() == Some(&snapshot) {
            return;
        }
        while self.undo_stack.len() >= max_steps {
            self.undo_stack.pop_front();
        }
        self.undo_stack.push_back(snapshot);
    }
}

/// Bounded 512-step undo/redo & `A | B` slot manager keyed by `(inst_id, part)`.
#[derive(Debug, Clone)]
pub struct HistoryEngine {
    max_steps: usize,
    parts: BTreeMap<(String, u8), PartHistory>,
}

impl Default for HistoryEngine {
    fn default() -> Self {
        Self::new()
    }
}

impl HistoryEngine {
    pub fn new() -> Self {
        Self::with_capacity(MAX_HISTORY_STEPS)
    }

    pub fn with_capacity(max_steps: usize) -> Self {
        Self {
            max_steps: max_steps.max(1),
            parts: BTreeMap::new(),
        }
    }

    pub fn max_steps(&self) -> usize {
        self.max_steps
    }

    /// Extracts all current parameter values for `part` from [`ShadowState`].
    pub fn extract_part_values(shadow: &ShadowState, part: u8) -> BTreeMap<u16, i32> {
        shadow
            .values
            .iter()
            .filter_map(|(&(p, idx), &val)| if p == part { Some((idx, val)) } else { None })
            .collect()
    }

    /// Seeds the saved baseline (and initializes `A` / `B` slots if empty) without pushing an undo step.
    pub fn seed_baseline(&mut self, inst_id: &str, part: u8, values: BTreeMap<u16, i32>) {
        let entry = self
            .parts
            .entry((inst_id.to_string(), part))
            .or_default();
        entry.saved_baseline = values.clone();
        if entry.slot_a.is_empty() {
            entry.slot_a = values.clone();
        }
        if !entry.slot_b_initialized {
            entry.slot_b = values;
            entry.slot_b_initialized = true;
        }
    }

    /// Records `pre_edit_values` onto the bounded undo stack and clears the redo stack.
    pub fn record_snapshot(&mut self, inst_id: &str, part: u8, pre_edit_values: BTreeMap<u16, i32>) {
        let max_steps = self.max_steps;
        let entry = self
            .parts
            .entry((inst_id.to_string(), part))
            .or_default();
        entry.push_undo_bounded(max_steps, pre_edit_values);
        entry.redo_stack.clear();
    }

    /// Starts coalescing an interactive drag gesture (`gesture_begin` .. `gesture_end`) into 1 undo step.
    pub fn begin_gesture_coalesce(
        &mut self,
        inst_id: &str,
        part: u8,
        pre_gesture_values: &BTreeMap<u16, i32>,
    ) {
        let entry = self
            .parts
            .entry((inst_id.to_string(), part))
            .or_default();
        if entry.pending_gesture_pre.is_none() {
            entry.pending_gesture_pre = Some(pre_gesture_values.clone());
        }
    }

    /// Commits a coalesced drag gesture as at most 1 undo entry if any value actually changed.
    pub fn commit_gesture_coalesce(
        &mut self,
        inst_id: &str,
        part: u8,
        post_gesture_values: &BTreeMap<u16, i32>,
    ) -> bool {
        let max_steps = self.max_steps;
        let entry = self
            .parts
            .entry((inst_id.to_string(), part))
            .or_default();
        if let Some(pre) = entry.pending_gesture_pre.take()
            && &pre != post_gesture_values
        {
            entry.push_undo_bounded(max_steps, pre);
            entry.redo_stack.clear();
            entry.sync_active_slot(post_gesture_values);
            return true;
        }
        false
    }

    pub fn undo_depth(&self, inst_id: &str, part: u8) -> usize {
        self.parts
            .get(&(inst_id.to_string(), part))
            .map(|h| h.undo_stack.len())
            .unwrap_or(0)
    }

    pub fn redo_depth(&self, inst_id: &str, part: u8) -> usize {
        self.parts
            .get(&(inst_id.to_string(), part))
            .map(|h| h.redo_stack.len())
            .unwrap_or(0)
    }

    pub fn active_slot(&self, inst_id: &str, part: u8) -> AbSlot {
        self.parts
            .get(&(inst_id.to_string(), part))
            .map(|h| h.active_slot)
            .unwrap_or(AbSlot::A)
    }

    /// Pops the latest undo snapshot, pushes `current_values` onto `redo_stack`, and returns diffs.
    pub fn undo(
        &mut self,
        inst_id: &str,
        part: u8,
        current_values: &BTreeMap<u16, i32>,
        profile: Option<&Profile>,
    ) -> Option<HistoryTransition> {
        let entry = self.parts.get_mut(&(inst_id.to_string(), part))?;
        let target = entry.undo_stack.pop_back()?;
        entry.redo_stack.push(current_values.clone());
        entry.sync_active_slot(&target);
        let diffs = Self::compute_diff_entries(current_values, &target, profile);
        Some(HistoryTransition {
            active_slot: entry.active_slot,
            undo_depth: entry.undo_stack.len(),
            redo_depth: entry.redo_stack.len(),
            restored_values: target,
            diffs,
        })
    }

    /// Pops the latest redo snapshot, pushes `current_values` back onto `undo_stack`, and returns diffs.
    pub fn redo(
        &mut self,
        inst_id: &str,
        part: u8,
        current_values: &BTreeMap<u16, i32>,
        profile: Option<&Profile>,
    ) -> Option<HistoryTransition> {
        let max_steps = self.max_steps;
        let entry = self.parts.get_mut(&(inst_id.to_string(), part))?;
        let target = entry.redo_stack.pop()?;
        entry.push_undo_bounded(max_steps, current_values.clone());
        entry.sync_active_slot(&target);
        let diffs = Self::compute_diff_entries(current_values, &target, profile);
        Some(HistoryTransition {
            active_slot: entry.active_slot,
            undo_depth: entry.undo_stack.len(),
            redo_depth: entry.redo_stack.len(),
            restored_values: target,
            diffs,
        })
    }

    /// Switches between `A` and `B` comparison slots, saving `current_values` into the outgoing slot.
    pub fn switch_ab_slot(
        &mut self,
        inst_id: &str,
        part: u8,
        target_slot: AbSlot,
        current_values: &BTreeMap<u16, i32>,
        profile: Option<&Profile>,
    ) -> HistoryTransition {
        let entry = self
            .parts
            .entry((inst_id.to_string(), part))
            .or_default();
        entry.sync_active_slot(current_values);
        if !entry.slot_b_initialized {
            entry.slot_b = entry.slot_a.clone();
            entry.slot_b_initialized = true;
        }
        entry.active_slot = target_slot;
        let restored = match target_slot {
            AbSlot::A => entry.slot_a.clone(),
            AbSlot::B => entry.slot_b.clone(),
        };
        let diffs = Self::compute_diff_entries(current_values, &restored, profile);
        HistoryTransition {
            active_slot: entry.active_slot,
            undo_depth: entry.undo_stack.len(),
            redo_depth: entry.redo_stack.len(),
            restored_values: restored,
            diffs,
        }
    }

    /// Swaps the contents of `A` and `B` in-place while staying on the active slot, returning diffs
    /// from `current_values` to the newly swapped active slot state (pushing an undo step if changed).
    pub fn swap_ab(
        &mut self,
        inst_id: &str,
        part: u8,
        current_values: &BTreeMap<u16, i32>,
        profile: Option<&Profile>,
    ) -> HistoryTransition {
        let max_steps = self.max_steps;
        let entry = self
            .parts
            .entry((inst_id.to_string(), part))
            .or_default();
        entry.sync_active_slot(current_values);
        if !entry.slot_b_initialized {
            entry.slot_b = entry.slot_a.clone();
            entry.slot_b_initialized = true;
        }
        std::mem::swap(&mut entry.slot_a, &mut entry.slot_b);
        let restored = match entry.active_slot {
            AbSlot::A => entry.slot_a.clone(),
            AbSlot::B => entry.slot_b.clone(),
        };
        if &restored != current_values {
            entry.push_undo_bounded(max_steps, current_values.clone());
            entry.redo_stack.clear();
        }
        let diffs = Self::compute_diff_entries(current_values, &restored, profile);
        HistoryTransition {
            active_slot: entry.active_slot,
            undo_depth: entry.undo_stack.len(),
            redo_depth: entry.redo_stack.len(),
            restored_values: restored,
            diffs,
        }
    }

    /// Copies `Slot A` into `Slot B` (syncing `current_values` first if `A` is active).
    pub fn copy_a_to_b(&mut self, inst_id: &str, part: u8, current_values: &BTreeMap<u16, i32>) {
        let entry = self
            .parts
            .entry((inst_id.to_string(), part))
            .or_default();
        entry.sync_active_slot(current_values);
        entry.slot_b = entry.slot_a.clone();
        entry.slot_b_initialized = true;
    }

    /// Copies `Slot B` into `Slot A` (syncing `current_values` first if `B` is active).
    pub fn copy_b_to_a(&mut self, inst_id: &str, part: u8, current_values: &BTreeMap<u16, i32>) {
        let entry = self
            .parts
            .entry((inst_id.to_string(), part))
            .or_default();
        entry.sync_active_slot(current_values);
        if !entry.slot_b_initialized {
            entry.slot_b = current_values.clone();
            entry.slot_b_initialized = true;
        }
        entry.slot_a = entry.slot_b.clone();
    }

    /// Reverts the active slot to `saved_baseline` (recording `current_values` onto undo stack first).
    pub fn revert_to_saved(
        &mut self,
        inst_id: &str,
        part: u8,
        current_values: &BTreeMap<u16, i32>,
        profile: Option<&Profile>,
    ) -> HistoryTransition {
        let max_steps = self.max_steps;
        let entry = self
            .parts
            .entry((inst_id.to_string(), part))
            .or_default();
        let restored = entry.saved_baseline.clone();
        if &restored != current_values && !restored.is_empty() {
            entry.push_undo_bounded(max_steps, current_values.clone());
            entry.redo_stack.clear();
            entry.sync_active_slot(&restored);
        }
        let diffs = Self::compute_diff_entries(current_values, &restored, profile);
        HistoryTransition {
            active_slot: entry.active_slot,
            undo_depth: entry.undo_stack.len(),
            redo_depth: entry.redo_stack.len(),
            restored_values: restored,
            diffs,
        }
    }

    /// Computes a read-only diff summary comparing `Slot A` vs `Slot B`.
    pub fn diff_ab(
        &self,
        inst_id: &str,
        part: u8,
        current_values: &BTreeMap<u16, i32>,
        profile: Option<&Profile>,
    ) -> PatchDiffSummary {
        let Some(entry) = self.parts.get(&(inst_id.to_string(), part)) else {
            return PatchDiffSummary {
                inst_id: inst_id.to_string(),
                part,
                changed_count: 0,
                entries: Vec::new(),
            };
        };
        let a = if entry.active_slot == AbSlot::A {
            current_values
        } else {
            &entry.slot_a
        };
        let b = if entry.active_slot == AbSlot::B {
            current_values
        } else if entry.slot_b_initialized {
            &entry.slot_b
        } else {
            a
        };
        Self::diff_maps(inst_id, part, a, b, profile)
    }

    /// Computes a read-only diff summary comparing `saved_baseline` vs `current_values`.
    pub fn diff_vs_saved(
        &self,
        inst_id: &str,
        part: u8,
        current_values: &BTreeMap<u16, i32>,
        profile: Option<&Profile>,
    ) -> PatchDiffSummary {
        let Some(entry) = self.parts.get(&(inst_id.to_string(), part)) else {
            return PatchDiffSummary {
                inst_id: inst_id.to_string(),
                part,
                changed_count: 0,
                entries: Vec::new(),
            };
        };
        Self::diff_maps(inst_id, part, &entry.saved_baseline, current_values, profile)
    }

    /// Pure deterministic map comparator producing sorted [`ParamDiffEntry`] rows (`0 B` MIDI).
    pub fn diff_maps(
        inst_id: &str,
        part: u8,
        from: &BTreeMap<u16, i32>,
        to: &BTreeMap<u16, i32>,
        profile: Option<&Profile>,
    ) -> PatchDiffSummary {
        let entries = Self::compute_diff_entries(from, to, profile);
        PatchDiffSummary {
            inst_id: inst_id.to_string(),
            part,
            changed_count: entries.len(),
            entries,
        }
    }

    fn compute_diff_entries(
        from: &BTreeMap<u16, i32>,
        to: &BTreeMap<u16, i32>,
        profile: Option<&Profile>,
    ) -> Vec<ParamDiffEntry> {
        let keys: BTreeSet<u16> = from.keys().chain(to.keys()).copied().collect();
        let mut out = Vec::new();
        for idx in keys {
            let f = from.get(&idx).copied();
            let t = to.get(&idx).copied();
            if f != t {
                let param_id = profile
                    .and_then(|p| p.param_by_index(idx))
                    .map(|p| p.id.clone());
                let delta = t.unwrap_or(0).saturating_sub(f.unwrap_or(0));
                out.push(ParamDiffEntry {
                    param_index: idx,
                    param_id,
                    from_value: f,
                    to_value: t,
                    delta,
                });
            }
        }
        out
    }

    /// Applies a [`HistoryTransition`]'s diffs into [`ShadowState`] and returns sorted diff-only
    /// [`Q2EditItem`] frames so unchanged parameters transmit `0 B` on the wire.
    pub fn apply_transition_to_shadow(
        transition: &HistoryTransition,
        shadow: &mut ShadowState,
        device_id: u8,
        part: u8,
    ) -> Vec<Q2EditItem> {
        let mut edits = Vec::new();
        let mut any_changed = false;
        for d in &transition.diffs {
            if let Some(target_val) = d.to_value {
                let prev = shadow.values.insert((part, d.param_index), target_val);
                if prev != Some(target_val) {
                    any_changed = true;
                    edits.push(Q2EditItem {
                        device_id,
                        part,
                        param_index: d.param_index,
                        value: target_val,
                        preset_context: None,
                    });
                }
            }
        }
        if any_changed {
            shadow.rev = shadow.rev.wrapping_add(1);
        }
        edits
    }

    /// Builds a clean Init Patch value map from `profile.parameters[].default`, excluding stateful
    /// context selectors (`channel_select`, `preset_select`, `layer_select`) so MIDI routing is preserved.
    pub fn build_init_patch_values(profile: &Profile) -> BTreeMap<u16, i32> {
        let ch_sel = profile.addressing.channel_select_param_id_wire.as_deref();
        let preset_sel = profile.addressing.preset_select_param_id_wire.as_deref();
        let layer_sel = profile.addressing.layer_select_param_id_wire.as_deref();

        let mut out = BTreeMap::new();
        for p in &profile.parameters {
            let wire = p.param_id_wire.as_deref();
            if wire.is_some() && (wire == ch_sel || wire == preset_sel || wire == layer_sel) {
                continue;
            }
            if let Some(def_val) = p.default.as_i32() {
                out.insert(p.index, def_val.clamp(p.range[0], p.range[1]));
            }
        }
        out
    }
}
