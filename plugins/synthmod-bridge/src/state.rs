//! Persistent `synthmod.chunk/v1` state and `nih_plug` `PersistentField` bridge.

use std::collections::BTreeMap;
use std::collections::hash_map::RandomState;
use std::hash::{BuildHasher, Hasher};
use std::sync::atomic::{AtomicBool, AtomicU64, Ordering};
use std::sync::Mutex;
use std::time::{SystemTime, UNIX_EPOCH};

use nih_plug::params::persist::PersistentField;
use serde::{Deserialize, Serialize};
use synthmod_core::wire::{
    AutomationSlot, ClaimMode, PLUGIN_CHUNK_SCHEMA, PluginChunkV1, RecallPartState, RecallTier,
};

use crate::params::{FIXED_MACROS, SLOT_COUNT, USER_MACRO_COUNT};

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
        mode: ClaimMode::Multi,
        part: None,
        bridge_label: "SynthMod Bridge".to_string(),
        tier: RecallTier::Tier1MultiMacro,
        allow_flash_writes: false,
        focused_edit_part: None,
        parts: Vec::new(),
        automation_map: default_automation_map(),
        slot_values: Default::default(),
    }
}

/// Thread-safe persistent chunk holder shared between `nih_plug` state callbacks and the WS thread.
///
/// The audio thread (`process()`) NEVER locks the inner `Mutex`; it only reads the lock-free
/// `chunk_generation: AtomicU64` to detect when the host restored a chunk.
pub struct BridgeChunkField {
    inner: Mutex<PluginChunkV1>,
    generation: AtomicU64,
    rescan_needed: AtomicBool,
}

impl Default for BridgeChunkField {
    fn default() -> Self {
        Self::new(new_default_chunk())
    }
}

impl BridgeChunkField {
    pub fn new(chunk: PluginChunkV1) -> Self {
        Self {
            inner: Mutex::new(chunk),
            generation: AtomicU64::new(0),
            rescan_needed: AtomicBool::new(false),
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
            existing
        } else {
            guard.parts.push(RecallPartState {
                part,
                bank_cc0: None,
                bank_cc32: None,
                program: None,
                values: BTreeMap::new(),
                deep_blob_sha256: None,
            });
            guard.parts.last_mut().expect("just pushed RecallPartState")
        };
        ps.values
            .insert(param_key.to_string(), serde_json::json!(raw_value));
        if let Some((slot, norm)) = slot_norm {
            guard.slot_values.insert(slot, norm.clamp(0.0, 1.0));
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
        {
            let mut guard = self.inner.lock().unwrap_or_else(|e| e.into_inner());
            *guard = new_value;
        }
        self.rescan_needed.store(true, Ordering::Release);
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

/// Helper struct used to verify exact `synthmod.chunk/v1` JSON round-trips.
#[derive(Debug, Clone, PartialEq, Serialize, Deserialize)]
pub struct ChunkEnvelope(pub PluginChunkV1);
