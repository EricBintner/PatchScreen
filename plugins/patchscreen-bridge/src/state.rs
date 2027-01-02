//! Persistent `patchscreen.chunk/v1` state and `nih_plug` `PersistentField` bridge.

use std::collections::BTreeMap;
use std::collections::hash_map::RandomState;
use std::hash::{BuildHasher, Hasher};
use std::sync::atomic::{AtomicBool, AtomicU64, Ordering};
use std::sync::{Arc, Mutex, RwLock};
use std::time::{SystemTime, UNIX_EPOCH};

use nih_plug::params::persist::PersistentField;
use serde::{Deserialize, Serialize};
use patchscreen_core::profile::{BinaryEncoding, CompiledParameter, CompiledSchema};
use patchscreen_core::wire::{
    AutomationSlot, ClaimMode, PLUGIN_CHUNK_SCHEMA, PluginChunkV1 as CorePluginChunkV1,
    RecallPartState, RecallTier,
};

use crate::params::{FIXED_MACRO_COUNT, FIXED_MACROS, SLOT_COUNT, USER_MACRO_COUNT};
use crate::rt_queue::{sanitize_unit_f32, SlotTarget};
use crate::ws_thread::DEFAULT_WS_URL;

/// Maximum persisted `patchscreen-chunk` JSON payload accepted on state load (2 MiB).
pub const MAX_CHUNK_JSON_BYTES: usize = 2 * 1024 * 1024;
/// Maximum number of recall parts retained in a single `PluginChunkV1`.
pub const MAX_CHUNK_PARTS: usize = 64;
/// Maximum number of parameter entries retained per `RecallPartState`.
pub const MAX_CHUNK_PART_VALUES: usize = 4096;
/// Maximum length of individual metadata strings inside `PluginChunkV1`.
pub const MAX_CHUNK_STRING_LEN: usize = 512;

fn truncate_str_in_place(s: &mut String, max_bytes: usize) {
    if s.len() <= max_bytes {
        return;
    }
    let mut end = max_bytes;
    while end > 0 && !s.is_char_boundary(end) {
        end -= 1;
    }
    s.truncate(end);
}

/// Bounds collections, filters out-of-range slot indices, and sanitizes non-finite floats on
/// deserialized or externally constructed `PluginChunkV1` values.
pub fn sanitize_chunk(chunk: &mut PluginChunkV1) {
    truncate_str_in_place(&mut chunk.schema, MAX_CHUNK_STRING_LEN);
    truncate_str_in_place(&mut chunk.project_key, MAX_CHUNK_STRING_LEN);
    truncate_str_in_place(&mut chunk.inst_id, MAX_CHUNK_STRING_LEN);
    if let Some(ref mut pid) = chunk.profile_id {
        truncate_str_in_place(pid, MAX_CHUNK_STRING_LEN);
    }
    truncate_str_in_place(&mut chunk.bridge_label, MAX_CHUNK_STRING_LEN);
    if let Some(ref mut url) = chunk.hub_url {
        truncate_str_in_place(url, MAX_CHUNK_STRING_LEN);
    }

    if chunk.parts.len() > MAX_CHUNK_PARTS {
        chunk.parts.truncate(MAX_CHUNK_PARTS);
    }
    for ps in &mut chunk.parts {
        if ps.values.len() > MAX_CHUNK_PART_VALUES {
            let excess: Vec<String> = ps
                .values
                .keys()
                .skip(MAX_CHUNK_PART_VALUES)
                .cloned()
                .collect();
            for k in excess {
                ps.values.remove(&k);
            }
        }
    }

    chunk
        .automation_map
        .retain(|s| (s.slot as usize) < SLOT_COUNT);
    if chunk.automation_map.len() > SLOT_COUNT {
        chunk.automation_map.truncate(SLOT_COUNT);
    }
    for s in &mut chunk.automation_map {
        truncate_str_in_place(&mut s.host_label, MAX_CHUNK_STRING_LEN);
        truncate_str_in_place(&mut s.param_id, MAX_CHUNK_STRING_LEN);
    }

    let mut clean_slots = BTreeMap::new();
    for (&slot, &val) in &chunk.slot_values {
        if (slot as usize) < SLOT_COUNT {
            clean_slots.insert(slot, sanitize_unit_f32(val));
        }
    }
    chunk.slot_values = clean_slots;
}

/// Sparse plugin state chunk saved inside Logic Pro / Reason project files (`patchscreen.chunk/v1`),
/// extended backward-compatibly with optional `hub_url` for LAN Hub recall.
#[derive(Debug, Clone, PartialEq, Serialize, Deserialize)]
pub struct PluginChunkV1 {
    pub schema: String,
    pub project_key: String,
    pub inst_id: String,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub profile_id: Option<String>,
    pub mode: ClaimMode,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub part: Option<u8>,
    pub bridge_label: String,
    pub tier: RecallTier,
    #[serde(default)]
    pub allow_flash_writes: bool,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub focused_edit_part: Option<u8>,
    #[serde(default)]
    pub parts: Vec<RecallPartState>,
    #[serde(default)]
    pub automation_map: Vec<AutomationSlot>,
    #[serde(default)]
    pub slot_values: BTreeMap<u16, f32>,
    #[serde(default)]
    pub hub_url: Option<String>,
}

impl Default for PluginChunkV1 {
    fn default() -> Self {
        Self {
            schema: PLUGIN_CHUNK_SCHEMA.to_string(),
            project_key: String::new(),
            inst_id: String::new(),
            profile_id: None,
            mode: ClaimMode::Multi,
            part: None,
            bridge_label: "PatchScreen Bridge".to_string(),
            tier: RecallTier::Tier1MultiMacro,
            allow_flash_writes: false,
            focused_edit_part: None,
            parts: Vec::new(),
            automation_map: Vec::new(),
            slot_values: BTreeMap::new(),
            hub_url: Some(DEFAULT_WS_URL.to_string()),
        }
    }
}

impl PluginChunkV1 {
    /// Returns the configured LAN/local Hub WebSocket URL, defaulting to `ws://127.0.0.1:48100/v1/ws`.
    pub fn effective_hub_url(&self) -> &str {
        self.hub_url
            .as_deref()
            .map(str::trim)
            .filter(|s| !s.is_empty())
            .unwrap_or(DEFAULT_WS_URL)
    }
}

impl From<CorePluginChunkV1> for PluginChunkV1 {
    fn from(c: CorePluginChunkV1) -> Self {
        Self {
            schema: c.schema,
            project_key: c.project_key,
            inst_id: c.inst_id,
            profile_id: c.profile_id,
            mode: c.mode,
            part: c.part,
            bridge_label: c.bridge_label,
            tier: c.tier,
            allow_flash_writes: c.allow_flash_writes,
            focused_edit_part: c.focused_edit_part,
            parts: c.parts,
            automation_map: c.automation_map,
            slot_values: c.slot_values,
            hub_url: Some(DEFAULT_WS_URL.to_string()),
        }
    }
}

impl From<PluginChunkV1> for CorePluginChunkV1 {
    fn from(c: PluginChunkV1) -> Self {
        Self {
            schema: c.schema,
            project_key: c.project_key,
            inst_id: c.inst_id,
            profile_id: c.profile_id,
            mode: c.mode,
            part: c.part,
            bridge_label: c.bridge_label,
            tier: c.tier,
            allow_flash_writes: c.allow_flash_writes,
            focused_edit_part: c.focused_edit_part,
            parts: c.parts,
            automation_map: c.automation_map,
            slot_values: c.slot_values,
        }
    }
}

static PROJECT_KEY_SEQ: AtomicU64 = AtomicU64::new(1);

/// Generates a stable random project identifier (`proj-<16 hex>`).
pub fn generate_project_key() -> String {
    let seq = PROJECT_KEY_SEQ.fetch_add(1, Ordering::Relaxed);
    let nanos = SystemTime::now()
        .duration_since(UNIX_EPOCH)
        .map(|d| d.as_nanos())
        .unwrap_or(0);
    let mut hasher = RandomState::new().build_hasher();
    hasher.write_u64(std::process::id() as u64);
    hasher.write_u64(seq);
    hasher.write_u128(nanos);
    format!("proj-{:016x}", hasher.finish())
}

/// Builds the default 128-slot automation map: 32 fixed XL-7 macros + 96 `User Macro 1..96`.
pub fn default_automation_map() -> Vec<AutomationSlot> {
    let mut slots = Vec::with_capacity(SLOT_COUNT);
    for (i, m) in FIXED_MACROS.iter().enumerate() {
        slots.push(AutomationSlot {
            slot: i as u16,
            host_label: m.label.to_string(),
            target_part: 1,
            param_id: m.param_id.to_string(),
            fixed: true,
        });
    }
    for i in 0..USER_MACRO_COUNT {
        let slot_idx = FIXED_MACROS.len() + i;
        slots.push(AutomationSlot {
            slot: slot_idx as u16,
            host_label: format!("User Macro {}", i + 1),
            target_part: 1,
            param_id: String::new(),
            fixed: false,
        });
    }
    slots
}

/// Builds a fresh default `PluginChunkV1` with a unique `project_key` and 128 automation slots.
pub fn new_default_chunk() -> PluginChunkV1 {
    PluginChunkV1 {
        schema: PLUGIN_CHUNK_SCHEMA.to_string(),
        project_key: generate_project_key(),
        inst_id: "xl7".to_string(),
        profile_id: None,
        mode: ClaimMode::Multi,
        part: None,
        bridge_label: "PatchScreen Bridge".to_string(),
        tier: RecallTier::Tier1MultiMacro,
        allow_flash_writes: false,
        focused_edit_part: None,
        parts: Vec::new(),
        automation_map: default_automation_map(),
        slot_values: Default::default(),
        hub_url: Some(DEFAULT_WS_URL.to_string()),
    }
}

/// Checks whether `slots` still carry the unmodified default XL-7 fixed macro assignments.
pub fn is_default_xl7_automation_map(slots: &[AutomationSlot]) -> bool {
    if slots.is_empty() {
        return true;
    }
    slots
        .first()
        .is_some_and(|s| s.param_id == FIXED_MACROS[0].param_id && s.fixed)
}

/// Builds a profile-driven 128-slot automation map and atomic `SlotTarget` table from `CompiledSchema`,
/// ranking automatable parameters by `(automatable_priority, index)`.
pub fn automation_map_from_schema(
    schema: &CompiledSchema,
    inst_slot: u8,
    default_part: u8,
) -> (Vec<AutomationSlot>, Vec<SlotTarget>) {
    let mut slots = Vec::with_capacity(SLOT_COUNT);
    let mut targets = Vec::with_capacity(SLOT_COUNT);

    if schema.meta.id == "emu.xl7_command_station" || schema.meta.id == "emu.proteus_2000" {
        for (i, m) in FIXED_MACROS.iter().enumerate() {
            let matched = schema.parameters.iter().find(|p| p.id == m.param_id);
            let (param_index, min, max, signed, label) = match matched {
                Some(p) => (
                    p.index,
                    p.range[0],
                    p.range[1],
                    p.binary_encoding == BinaryEncoding::I16Le || p.range[0] < 0,
                    m.label.to_string(),
                ),
                None => (m.param_index, m.min, m.max, m.min < 0, m.label.to_string()),
            };
            slots.push(AutomationSlot {
                slot: i as u16,
                host_label: label,
                target_part: default_part,
                param_id: m.param_id.to_string(),
                fixed: true,
            });
            targets.push(SlotTarget {
                mapped: true,
                signed,
                inst_slot,
                part: default_part,
                param_index,
                min,
                max,
            });
        }
    } else {
        let mut candidates: Vec<&CompiledParameter> = schema
            .parameters
            .iter()
            .filter(|p| p.binary_encoding != BinaryEncoding::JsonOnly && p.automatable_priority > 0)
            .collect();
        if candidates.len() < FIXED_MACRO_COUNT {
            for p in &schema.parameters {
                if p.binary_encoding != BinaryEncoding::JsonOnly
                    && p.automatable_priority == 0
                    && !candidates.iter().any(|c| c.index == p.index)
                {
                    candidates.push(p);
                }
            }
        }
        candidates.sort_by_key(|p| {
            let prio = if p.automatable_priority == 0 {
                u8::MAX
            } else {
                p.automatable_priority
            };
            (prio, p.index)
        });

        for i in 0..FIXED_MACRO_COUNT {
            if let Some(p) = candidates.get(i) {
                slots.push(AutomationSlot {
                    slot: i as u16,
                    host_label: p.label.clone(),
                    target_part: default_part,
                    param_id: p.id.clone(),
                    fixed: true,
                });
                targets.push(SlotTarget {
                    mapped: true,
                    signed: p.binary_encoding == BinaryEncoding::I16Le || p.range[0] < 0,
                    inst_slot,
                    part: default_part,
                    param_index: p.index,
                    min: p.range[0],
                    max: p.range[1],
                });
            } else {
                slots.push(AutomationSlot {
                    slot: i as u16,
                    host_label: format!("Macro {}", i + 1),
                    target_part: default_part,
                    param_id: String::new(),
                    fixed: true,
                });
                targets.push(SlotTarget {
                    mapped: false,
                    signed: false,
                    inst_slot,
                    part: default_part,
                    param_index: 0,
                    min: 0,
                    max: 127,
                });
            }
        }
    }

    for i in 0..USER_MACRO_COUNT {
        let slot_idx = FIXED_MACRO_COUNT + i;
        slots.push(AutomationSlot {
            slot: slot_idx as u16,
            host_label: format!("User Macro {}", i + 1),
            target_part: default_part,
            param_id: String::new(),
            fixed: false,
        });
        targets.push(SlotTarget {
            mapped: false,
            signed: false,
            inst_slot,
            part: default_part,
            param_index: 0,
            min: 0,
            max: 127,
        });
    }

    (slots, targets)
}

fn build_slot_labels(slots: &[AutomationSlot]) -> Box<[String; SLOT_COUNT]> {
    let mut labels: Box<[String; SLOT_COUNT]> = Box::new(std::array::from_fn(|i| {
        if let Some(m) = FIXED_MACROS.get(i) {
            m.label.to_string()
        } else {
            format!("User Macro {}", i - FIXED_MACRO_COUNT + 1)
        }
    }));
    for s in slots {
        let idx = s.slot as usize;
        if idx < SLOT_COUNT && !s.host_label.trim().is_empty() {
            labels[idx] = s.host_label.trim().to_string();
        }
    }
    labels
}

type HostWaker = Arc<dyn Fn() + Send + Sync>;

/// Thread-safe persistent chunk holder shared between `nih_plug` state callbacks and the WS thread.
///
/// The audio thread (`process()`) NEVER locks the inner `Mutex`; it only reads lock-free atomics
/// (`chunk_generation`, `state_sync_needed`) to detect when the host restored a chunk.
pub struct BridgeChunkField {
    inner: Mutex<PluginChunkV1>,
    slot_labels: Mutex<Box<[String; SLOT_COUNT]>>,
    host_waker: RwLock<Option<HostWaker>>,
    generation: AtomicU64,
    rescan_needed: AtomicBool,
    info_rescan_needed: AtomicBool,
    state_sync_needed: AtomicBool,
}

impl Default for BridgeChunkField {
    fn default() -> Self {
        Self::new(new_default_chunk())
    }
}

impl BridgeChunkField {
    pub fn new(mut chunk: PluginChunkV1) -> Self {
        sanitize_chunk(&mut chunk);
        let labels = build_slot_labels(&chunk.automation_map);
        Self {
            inner: Mutex::new(chunk),
            slot_labels: Mutex::new(labels),
            host_waker: RwLock::new(None),
            generation: AtomicU64::new(0),
            rescan_needed: AtomicBool::new(false),
            info_rescan_needed: AtomicBool::new(false),
            state_sync_needed: AtomicBool::new(false),
        }
    }

    /// Registers a thread-safe callback (`clap_host.request_callback`) invoked when background
    /// macro hydration updates parameter metadata requiring `CLAP_PARAM_RESCAN_INFO`.
    ///
    /// Acquires the write lock so clearing to `None` on teardown waits for any in-flight
    /// `wake_host_main_thread()` invocation to finish before returning.
    pub fn set_host_waker(&self, waker: Option<HostWaker>) {
        let mut guard = self.host_waker.write().unwrap_or_else(|e| e.into_inner());
        *guard = waker;
    }

    /// Requests a main-thread callback on the CLAP host if registered.
    pub fn wake_host_main_thread(&self) {
        let guard = self.host_waker.read().unwrap_or_else(|e| e.into_inner());
        if let Some(w) = guard.as_ref() {
            w();
        }
    }

    /// Clones the current `PluginChunkV1` snapshot. Safe on non-RT threads only.
    pub fn snapshot(&self) -> PluginChunkV1 {
        self.inner
            .lock()
            .unwrap_or_else(|e| e.into_inner())
            .clone()
    }

    /// Updates the stored chunk from non-RT code (e.g. Hub `automation_map_update` or tests).
    pub fn update<F: FnOnce(&mut PluginChunkV1)>(&self, f: F) {
        let mut guard = self.inner.lock().unwrap_or_else(|e| e.into_inner());
        f(&mut guard);
    }

    /// Replaces `automation_map`, refreshes dynamic host parameter labels, marks
    /// `CLAP_PARAM_RESCAN_INFO` pending, and wakes the DAW main thread.
    pub fn set_automation_map(&self, mut slots: Vec<AutomationSlot>) {
        slots.retain(|s| (s.slot as usize) < SLOT_COUNT);
        if slots.len() > SLOT_COUNT {
            slots.truncate(SLOT_COUNT);
        }
        for s in &mut slots {
            truncate_str_in_place(&mut s.host_label, MAX_CHUNK_STRING_LEN);
            truncate_str_in_place(&mut s.param_id, MAX_CHUNK_STRING_LEN);
        }
        let new_labels = build_slot_labels(&slots);
        {
            let mut guard = self.inner.lock().unwrap_or_else(|e| e.into_inner());
            guard.automation_map = slots;
        }
        let changed = {
            let mut labels_guard = self.slot_labels.lock().unwrap_or_else(|e| e.into_inner());
            if **labels_guard != *new_labels {
                *labels_guard = new_labels;
                true
            } else {
                false
            }
        };
        if changed {
            self.info_rescan_needed.store(true, Ordering::Release);
            self.wake_host_main_thread();
        }
    }

    /// Refreshes cached host parameter labels from the current `automation_map` and requests
    /// `CLAP_PARAM_RESCAN_INFO` if any label changed.
    pub fn refresh_slot_labels(&self) {
        let new_labels = {
            let guard = self.inner.lock().unwrap_or_else(|e| e.into_inner());
            build_slot_labels(&guard.automation_map)
        };
        let changed = {
            let mut labels_guard = self.slot_labels.lock().unwrap_or_else(|e| e.into_inner());
            if **labels_guard != *new_labels {
                *labels_guard = new_labels;
                true
            } else {
                false
            }
        };
        if changed {
            self.info_rescan_needed.store(true, Ordering::Release);
            self.wake_host_main_thread();
        }
    }

    /// Returns the current host display label for `slot` (`[main-thread]` safe).
    pub fn slot_label(&self, slot: usize) -> Option<String> {
        if slot >= SLOT_COUNT {
            return None;
        }
        let guard = self.slot_labels.lock().unwrap_or_else(|e| e.into_inner());
        Some(guard[slot].clone())
    }

    /// Upserts a live parameter edit into `chunk.parts` (and optionally `chunk.slot_values`)
    /// so DAW project saves (`Cmd+S`) persist live hardware and automation changes.
    pub fn record_live_param(
        &self,
        part: u8,
        param_key: &str,
        raw_value: i32,
        slot_norm: Option<(u16, f32)>,
    ) {
        let mut guard = self.inner.lock().unwrap_or_else(|e| e.into_inner());
        let ps = if let Some(existing) = guard.parts.iter_mut().find(|p| p.part == part) {
            Some(existing)
        } else if guard.parts.len() < MAX_CHUNK_PARTS {
            guard.parts.push(RecallPartState {
                part,
                bank_cc0: None,
                bank_cc32: None,
                program: None,
                values: BTreeMap::new(),
                deep_blob_sha256: None,
            });
            guard.parts.last_mut()
        } else {
            None
        };
        if let Some(ps) = ps
            && (ps.values.contains_key(param_key) || ps.values.len() < MAX_CHUNK_PART_VALUES)
        {
            ps.values
                .insert(param_key.to_string(), serde_json::json!(raw_value));
        }
        if let Some((slot, norm)) = slot_norm
            && (slot as usize) < SLOT_COUNT
        {
            guard.slot_values.insert(slot, sanitize_unit_f32(norm));
        }
    }

    /// Wait-free read of how many times state has been restored via `PersistentField::set`.
    #[inline]
    pub fn generation(&self) -> u64 {
        self.generation.load(Ordering::Acquire)
    }

    /// Returns `true` if a state load occurred since the last `take_rescan_needed()` call.
    #[inline]
    pub fn take_rescan_needed(&self) -> bool {
        self.rescan_needed.swap(false, Ordering::AcqRel)
    }

    /// Returns `true` if a `CLAP_PARAM_RESCAN_INFO` rescan is pending without clearing it.
    #[inline]
    pub fn has_info_rescan_needed(&self) -> bool {
        self.info_rescan_needed.load(Ordering::Acquire)
    }

    /// Explicitly marks `CLAP_PARAM_RESCAN_INFO` pending.
    #[inline]
    pub fn mark_info_rescan_needed(&self) {
        self.info_rescan_needed.store(true, Ordering::Release);
    }

    /// Returns `true` if parameter info (macro labels) changed since the last `take_info_rescan_needed()`.
    #[inline]
    pub fn take_info_rescan_needed(&self) -> bool {
        self.info_rescan_needed.swap(false, Ordering::AcqRel)
    }

    /// Marks that `wrapped_state_load` synchronized host `FloatParam`s from a loaded chunk so the
    /// next RT `process()` cycle updates its baseline without emitting spurious outbound edits.
    #[inline]
    pub fn mark_state_sync_needed(&self) {
        self.state_sync_needed.store(true, Ordering::Release);
    }

    #[inline]
    pub fn take_state_sync_needed(&self) -> bool {
        self.state_sync_needed.swap(false, Ordering::AcqRel)
    }
}

impl<'a> PersistentField<'a, PluginChunkV1> for BridgeChunkField {
    fn set(&self, mut new_value: PluginChunkV1) {
        if new_value.schema.is_empty() {
            new_value.schema = PLUGIN_CHUNK_SCHEMA.to_string();
        }
        if new_value.project_key.is_empty() {
            new_value.project_key = generate_project_key();
        }
        if new_value.inst_id.is_empty() {
            new_value.inst_id = "xl7".to_string();
        }
        if new_value.automation_map.is_empty() {
            new_value.automation_map = default_automation_map();
        }
        if new_value
            .hub_url
            .as_deref()
            .is_none_or(|s| s.trim().is_empty())
        {
            new_value.hub_url = Some(DEFAULT_WS_URL.to_string());
        }
        sanitize_chunk(&mut new_value);
        let new_labels = build_slot_labels(&new_value.automation_map);
        {
            let mut guard = self.inner.lock().unwrap_or_else(|e| e.into_inner());
            *guard = new_value;
        }
        {
            let mut labels_guard = self.slot_labels.lock().unwrap_or_else(|e| e.into_inner());
            *labels_guard = new_labels;
        }
        self.rescan_needed.store(true, Ordering::Release);
        self.info_rescan_needed.store(true, Ordering::Release);
        self.generation.fetch_add(1, Ordering::Release);
    }

    fn map<F, R>(&self, f: F) -> R
    where
        F: Fn(&PluginChunkV1) -> R,
    {
        let guard = self.inner.lock().unwrap_or_else(|e| e.into_inner());
        f(&guard)
    }
}

/// Helper struct used to verify exact `patchscreen.chunk/v1` JSON round-trips.
#[derive(Debug, Clone, PartialEq, Serialize, Deserialize)]
pub struct ChunkEnvelope(pub PluginChunkV1);
