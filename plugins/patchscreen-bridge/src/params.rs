//! 128 static DAW automation slots (32 canonical XL-7 macros + 96 `User Macro 1..96`) and the
//! persistent `#[persist = "patchscreen-chunk"]` (`patchscreen.chunk/v1`) field.

use std::collections::BTreeMap;
use std::sync::atomic::{AtomicBool, Ordering};
use std::sync::Arc;

use atomic_float::AtomicF32;
use nih_plug::params::internals::ParamPtr;
use nih_plug::params::persist::PersistentField;
use nih_plug::prelude::*;

use crate::rt_queue::sanitize_unit_f32;
use crate::state::{BridgeChunkField, PluginChunkV1, MAX_CHUNK_JSON_BYTES};

pub const FIXED_MACRO_COUNT: usize = 32;
pub const USER_MACRO_COUNT: usize = 96;
pub const SLOT_COUNT: usize = FIXED_MACRO_COUNT + USER_MACRO_COUNT; // 128

/// Static metadata for the 32 canonical XL-7 macro automation lanes.
#[derive(Debug, Clone, Copy)]
pub struct FixedMacroDef {
    pub label: &'static str,
    pub param_id: &'static str,
    pub param_index: u16,
    pub min: i32,
    pub max: i32,
    pub default_raw: i32,
}

/// 32 canonical XL-7 macro definitions mapped directly to `profiles/emu_xl7.synth.yaml` indices.
pub const FIXED_MACROS: [FixedMacroDef; FIXED_MACRO_COUNT] = [
    FixedMacroDef { label: "Filter Cutoff",    param_id: "layer1.filter.cutoff",       param_index: 10,  min: 0,    max: 255, default_raw: 255 },
    FixedMacroDef { label: "Filter Reso",      param_id: "layer1.filter.resonance",    param_index: 11,  min: 0,    max: 127, default_raw: 0 },
    FixedMacroDef { label: "Quick Edit A",     param_id: "quick_edit.knob_a",          param_index: 18,  min: 0,    max: 127, default_raw: 64 },
    FixedMacroDef { label: "Quick Edit B",     param_id: "quick_edit.knob_b",          param_index: 19,  min: 0,    max: 127, default_raw: 64 },
    FixedMacroDef { label: "Quick Edit C",     param_id: "quick_edit.knob_c",          param_index: 20,  min: 0,    max: 127, default_raw: 64 },
    FixedMacroDef { label: "Quick Edit D",     param_id: "quick_edit.knob_d",          param_index: 21,  min: 0,    max: 127, default_raw: 64 },
    FixedMacroDef { label: "Quick Edit E",     param_id: "quick_edit.knob_e",          param_index: 22,  min: 0,    max: 127, default_raw: 64 },
    FixedMacroDef { label: "Quick Edit F",     param_id: "quick_edit.knob_f",          param_index: 23,  min: 0,    max: 127, default_raw: 64 },
    FixedMacroDef { label: "Quick Edit G",     param_id: "quick_edit.knob_g",          param_index: 24,  min: 0,    max: 127, default_raw: 64 },
    FixedMacroDef { label: "Quick Edit H",     param_id: "quick_edit.knob_h",          param_index: 25,  min: 0,    max: 127, default_raw: 64 },
    FixedMacroDef { label: "Quick Edit I",     param_id: "quick_edit.knob_i",          param_index: 26,  min: 0,    max: 127, default_raw: 64 },
    FixedMacroDef { label: "Quick Edit J",     param_id: "quick_edit.knob_j",          param_index: 27,  min: 0,    max: 127, default_raw: 64 },
    FixedMacroDef { label: "Quick Edit K",     param_id: "quick_edit.knob_k",          param_index: 28,  min: 0,    max: 127, default_raw: 64 },
    FixedMacroDef { label: "Quick Edit L",     param_id: "quick_edit.knob_l",          param_index: 29,  min: 0,    max: 127, default_raw: 64 },
    FixedMacroDef { label: "Quick Edit M",     param_id: "quick_edit.knob_m",          param_index: 30,  min: 0,    max: 127, default_raw: 64 },
    FixedMacroDef { label: "Quick Edit N",     param_id: "quick_edit.knob_n",          param_index: 31,  min: 0,    max: 127, default_raw: 64 },
    FixedMacroDef { label: "Quick Edit O",     param_id: "quick_edit.knob_o",          param_index: 32,  min: 0,    max: 127, default_raw: 64 },
    FixedMacroDef { label: "Quick Edit P",     param_id: "quick_edit.knob_p",          param_index: 33,  min: 0,    max: 127, default_raw: 64 },
    FixedMacroDef { label: "Volume",           param_id: "layer1.amp.volume",          param_index: 121, min: -96,  max: 10,  default_raw: 0 },
    FixedMacroDef { label: "Pan",              param_id: "layer1.amp.pan",             param_index: 122, min: -64,  max: 63,  default_raw: 0 },
    FixedMacroDef { label: "FX A Decay",       param_id: "fx.a.decay",                 param_index: 68,  min: 0,    max: 90,  default_raw: 40 },
    FixedMacroDef { label: "FX B Feedback",    param_id: "fx.b.feedback",              param_index: 76,  min: 0,    max: 127, default_raw: 32 },
    FixedMacroDef { label: "Amp Attack",       param_id: "layer1.vol_env.atk1_rate",   param_index: 162, min: 0,    max: 127, default_raw: 0 },
    FixedMacroDef { label: "Amp Decay",        param_id: "layer1.vol_env.dcy1_rate",   param_index: 164, min: 0,    max: 127, default_raw: 40 },
    FixedMacroDef { label: "Amp Sustain",      param_id: "layer1.vol_env.dcy1_level",  param_index: 165, min: 0,    max: 100, default_raw: 80 },
    FixedMacroDef { label: "Amp Release",      param_id: "layer1.vol_env.rls1_rate",   param_index: 166, min: 0,    max: 127, default_raw: 30 },
    FixedMacroDef { label: "Filter Attack",    param_id: "layer1.filter_env.atk1_rate",  param_index: 175, min: 0,  max: 127, default_raw: 0 },
    FixedMacroDef { label: "Filter Decay",     param_id: "layer1.filter_env.dcy1_rate",  param_index: 177, min: 0,  max: 127, default_raw: 40 },
    FixedMacroDef { label: "Filter Sustain",   param_id: "layer1.filter_env.dcy1_level", param_index: 178, min: -100, max: 100, default_raw: 80 },
    FixedMacroDef { label: "Filter Release",   param_id: "layer1.filter_env.rls1_rate",  param_index: 179, min: 0,  max: 127, default_raw: 30 },
    FixedMacroDef { label: "LFO 1 Rate",       param_id: "layer1.lfo1.rate",           param_index: 151, min: -25,  max: 127, default_raw: 40 },
    FixedMacroDef { label: "LFO 2 Rate",       param_id: "layer1.lfo2.rate",           param_index: 156, min: -25,  max: 127, default_raw: 40 },
];

pub const PERSIST_CHUNK_KEY: &str = "patchscreen-chunk";

/// Computes `nih_plug`'s exact deterministic CLAP/VST3 `clap_id` Rabin fingerprint hash for
/// stable parameter ID `"s000".."s127"` with zero heap allocations.
#[inline]
pub const fn slot_clap_id(slot: usize) -> u32 {
    let bytes = [
        b's',
        b'0' + ((slot / 100) % 10) as u8,
        b'0' + ((slot / 10) % 10) as u8,
        b'0' + (slot % 10) as u8,
    ];
    let mut hash: u32 = 0;
    let mut i = 0;
    while i < 4 {
        hash = hash.wrapping_mul(31).wrapping_add(bytes[i] as u32);
        i += 1;
    }
    hash & !(1 << 31)
}

/// Plugin parameters: persistent `patchscreen-chunk` plus 128 static heap-pinned `FloatParam` slots
/// and wait-free atomic mirrors for RT-safe inbound `WsToAudioEvent` write-back.
pub struct PatchScreenParams {
    pub chunk: Arc<BridgeChunkField>,
    pub slots: Box<[FloatParam; SLOT_COUNT]>,
    live_norm: Box<[AtomicF32; SLOT_COUNT]>,
    remote_gesture: Box<[AtomicBool; SLOT_COUNT]>,
    host_synced_norm: Box<[AtomicF32; SLOT_COUNT]>,
    host_synced_flag: Box<[AtomicBool; SLOT_COUNT]>,
}

impl Default for PatchScreenParams {
    fn default() -> Self {
        Self::new(Arc::new(BridgeChunkField::default()))
    }
}

impl PatchScreenParams {
    pub fn new(chunk: Arc<BridgeChunkField>) -> Self {
        let slots: Box<[FloatParam; SLOT_COUNT]> = Box::new(std::array::from_fn(|i| {
            if let Some(m) = FIXED_MACROS.get(i) {
                let default_norm = crate::rt_queue::raw_to_normalized(m.default_raw, m.min, m.max);
                FloatParam::new(m.label, default_norm, FloatRange::Linear { min: 0.0, max: 1.0 })
                    .with_value_to_string(formatters::v2s_f32_percentage(0))
            } else {
                let user_num = i - FIXED_MACRO_COUNT + 1;
                let name = format!("User Macro {}", user_num);
                FloatParam::new(name, 0.0, FloatRange::Linear { min: 0.0, max: 1.0 })
                    .with_value_to_string(formatters::v2s_f32_percentage(0))
            }
        }));
        let live_norm = Box::new(std::array::from_fn(|i| {
            AtomicF32::new(slots[i].unmodulated_normalized_value())
        }));
        let remote_gesture = Box::new(std::array::from_fn(|_| AtomicBool::new(false)));
        let host_synced_norm = Box::new(std::array::from_fn(|i| {
            AtomicF32::new(slots[i].unmodulated_normalized_value())
        }));
        let host_synced_flag = Box::new(std::array::from_fn(|_| AtomicBool::new(false)));
        Self {
            chunk,
            slots,
            live_norm,
            remote_gesture,
            host_synced_norm,
            host_synced_flag,
        }
    }

    /// Reads the host-side `FloatParam` unmodulated normalized value (`[0.0, 1.0]`).
    #[inline]
    pub fn host_slot_normalized(&self, slot: usize) -> f32 {
        if slot < SLOT_COUNT {
            sanitize_unit_f32(self.slots[slot].unmodulated_normalized_value())
        } else {
            0.0
        }
    }

    /// Reads the authoritative wait-free normalized value (`[0.0, 1.0]`) for `slot`,
    /// reflecting both DAW host automation and inbound HW/Web `WsToAudioEvent` write-backs.
    #[inline]
    pub fn slot_normalized(&self, slot: usize) -> f32 {
        if slot < SLOT_COUNT {
            sanitize_unit_f32(self.live_norm[slot].load(Ordering::Acquire))
        } else {
            0.0
        }
    }

    /// Wait-free, zero-alloc atomic slot write used by `process()` for inbound `WsToAudioEvent`
    /// write-backs and programmatic DAW automation tests.
    #[inline]
    pub fn set_slot_normalized_atomic(&self, slot: usize, normalized: f32) {
        if slot < SLOT_COUNT {
            self.live_norm[slot].store(sanitize_unit_f32(normalized), Ordering::Release);
        }
    }

    #[inline]
    pub fn set_remote_gesture_atomic(&self, slot: usize, active: bool) {
        if slot < SLOT_COUNT {
            self.remote_gesture[slot].store(active, Ordering::Release);
        }
    }

    #[inline]
    pub fn is_remote_gesture_active(&self, slot: usize) -> bool {
        if slot < SLOT_COUNT {
            self.remote_gesture[slot].load(Ordering::Acquire)
        } else {
            false
        }
    }

    /// Records that the CLAP/AUv2/VST3 wrapper flushed `normalized` into `FloatParam[slot]` on
    /// behalf of an inbound hardware/Web write-back or chunk load, preventing `sync_rt_queues()`
    /// from mistaking that `FloatParam` change for a new DAW host automation edit.
    #[inline]
    pub fn record_host_param_synced(&self, slot: usize, normalized: f32) {
        if slot < SLOT_COUNT {
            self.host_synced_norm[slot].store(sanitize_unit_f32(normalized), Ordering::Release);
            self.host_synced_flag[slot].store(true, Ordering::Release);
        }
    }

    /// Takes a pending host-synced `FloatParam` baseline if one was flushed since the last cycle.
    #[inline]
    pub fn take_host_param_synced(&self, slot: usize) -> Option<f32> {
        if slot < SLOT_COUNT && self.host_synced_flag[slot].swap(false, Ordering::AcqRel) {
            Some(self.host_synced_norm[slot].load(Ordering::Acquire))
        } else {
            None
        }
    }
}

// SAFETY: `self.slots` is heap-allocated inside a `Box<[FloatParam; 128]>` that lives as long as
// `Arc<PatchScreenParams>` is retained by the host wrapper, so every `ParamPtr` remains valid.
unsafe impl Params for PatchScreenParams {
    fn param_map(&self) -> Vec<(String, ParamPtr, String)> {
        let mut map = Vec::with_capacity(SLOT_COUNT);
        for (i, param) in self.slots.iter().enumerate() {
            let stable_id = format!("s{:03}", i);
            let group = if i < FIXED_MACRO_COUNT {
                "Fixed Macros".to_string()
            } else {
                "User Macros".to_string()
            };
            map.push((stable_id, param.as_ptr(), group));
        }
        map
    }

    fn serialize_fields(&self) -> BTreeMap<String, String> {
        let mut map = BTreeMap::new();
        let json = self.chunk.map(|chunk| {
            serde_json::to_string(chunk).unwrap_or_else(|_| "{}".to_string())
        });
        map.insert(PERSIST_CHUNK_KEY.to_string(), json);
        map
    }

    fn deserialize_fields(&self, serialized: &BTreeMap<String, String>) {
        if let Some(json) = serialized.get(PERSIST_CHUNK_KEY)
            && json.len() <= MAX_CHUNK_JSON_BYTES
            && let Ok(chunk) = serde_json::from_str::<PluginChunkV1>(json)
        {
            self.chunk.set(chunk);
        }
    }
}
