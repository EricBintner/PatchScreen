//! Lock-free `rtrb v0.4` SPSC ring buffers and atomic slot mapping table shared between the
//! real-time audio thread (`process()`) and the dedicated synchronous WebSocket thread.
//!
//! Zero heap allocations, zero mutexes, zero syscalls on the audio thread.

use std::sync::atomic::{AtomicBool, AtomicI32, AtomicU64, Ordering};
use std::sync::Mutex;

use atomic_float::AtomicF32;
use rtrb::{Consumer, Producer, RingBuffer};

use crate::params::{FIXED_MACROS, SLOT_COUNT};

/// Sanitizes an arbitrary float to a finite normalized value in `[0.0, 1.0]`.
/// Unlike bare `f32::clamp`, `NaN` is mapped safely to `0.0`.
#[inline]
pub fn sanitize_unit_f32(v: f32) -> f32 {
    if v.is_finite() {
        v.clamp(0.0, 1.0)
    } else {
        0.0
    }
}

/// Default capacity for audio -> WS and WS -> audio SPSC ring buffers.
pub const RT_QUEUE_CAPACITY: usize = 1024;

/// Copy-only event pushed from `process()` to the WS background thread.
#[derive(Debug, Clone, Copy, PartialEq)]
pub enum AudioToWsEvent {
    ParamChange {
        slot: u16,
        normalized: f32,
        inst_slot: u8,
        part: u8,
        param_index: u16,
        raw_value: i32,
        signed: bool,
        mapped: bool,
    },
    GestureBegin {
        slot: u16,
        part: u8,
    },
    GestureEnd {
        slot: u16,
        normalized: f32,
        part: u8,
        raw_value: i32,
    },
    Transport {
        playing: bool,
        bpm_bits: u64,
        has_bpm: bool,
    },
    ChunkReloaded {
        generation: u64,
    },
}

/// Copy-only event pushed from `process()` to the CLAP/AUv2/VST3 host output event stream
/// so inbound hardware/Web parameter edits update `FloatParam` and record DAW `Touch`/`Latch` automation.
#[derive(Debug, Clone, Copy, PartialEq)]
pub enum HostOutParamEvent {
    BeginGesture { slot: u16 },
    SetValue { slot: u16, normalized: f32 },
    EndGesture { slot: u16 },
}

/// Copy-only event pushed from the WS background thread to `process()`.
#[derive(Debug, Clone, Copy, PartialEq)]
pub enum WsToAudioEvent {
    RemoteParamValue {
        slot: u16,
        normalized: f32,
        inst_slot: u8,
        part: u8,
        param_index: u16,
        raw_value: i32,
    },
    GestureBegin {
        slot: u16,
    },
    GestureEnd {
        slot: u16,
        normalized: f32,
    },
    ConnectionState {
        connected: bool,
    },
}

/// Unpacked slot mapping metadata stored inside `SlotMappingTable`.
#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub struct SlotTarget {
    pub mapped: bool,
    pub signed: bool,
    pub inst_slot: u8,
    pub part: u8,
    pub param_index: u16,
    pub min: i32,
    pub max: i32,
}

impl SlotTarget {
    #[inline]
    fn pack_meta(self) -> u64 {
        ((self.mapped as u64) << 33)
            | ((self.signed as u64) << 32)
            | ((self.inst_slot as u64) << 24)
            | ((self.part as u64) << 16)
            | (self.param_index as u64)
    }

    #[inline]
    fn unpack(meta: u64, min: i32, max: i32) -> Self {
        Self {
            mapped: ((meta >> 33) & 1) != 0,
            signed: ((meta >> 32) & 1) != 0,
            inst_slot: ((meta >> 24) & 0xFF) as u8,
            part: ((meta >> 16) & 0xFF) as u8,
            param_index: (meta & 0xFFFF) as u16,
            min,
            max,
        }
    }
}

/// Wait-free atomic lookup table for all 128 static automation slots.
///
/// Writers (WS thread) update mappings under a per-table seqlock writer mutex; the audio thread
/// (`process()`) reads lock-free via bounded seqlock retries and never allocates or blocks.
pub struct SlotMappingTable {
    seq: [AtomicU64; SLOT_COUNT],
    meta: [AtomicU64; SLOT_COUNT],
    min: [AtomicI32; SLOT_COUNT],
    max: [AtomicI32; SLOT_COUNT],
    write_lock: Mutex<()>,
    remote_norm: [AtomicF32; SLOT_COUNT],
    remote_gesture: [AtomicBool; SLOT_COUNT],
    connected: AtomicBool,
}

impl Default for SlotMappingTable {
    fn default() -> Self {
        Self::new()
    }
}

impl SlotMappingTable {
    pub fn new() -> Self {
        let seq = std::array::from_fn(|_| AtomicU64::new(0));
        let meta = std::array::from_fn(|i| {
            if let Some(m) = FIXED_MACROS.get(i) {
                let target = SlotTarget {
                    mapped: true,
                    signed: m.min < 0,
                    inst_slot: 0,
                    part: 1,
                    param_index: m.param_index,
                    min: m.min,
                    max: m.max,
                };
                AtomicU64::new(target.pack_meta())
            } else {
                AtomicU64::new(0)
            }
        });
        let min = std::array::from_fn(|i| {
            AtomicI32::new(FIXED_MACROS.get(i).map(|m| m.min).unwrap_or(0))
        });
        let max = std::array::from_fn(|i| {
            AtomicI32::new(FIXED_MACROS.get(i).map(|m| m.max).unwrap_or(127))
        });
        let remote_norm = std::array::from_fn(|_| AtomicF32::new(0.0));
        let remote_gesture = std::array::from_fn(|_| AtomicBool::new(false));
        Self {
            seq,
            meta,
            min,
            max,
            write_lock: Mutex::new(()),
            remote_norm,
            remote_gesture,
            connected: AtomicBool::new(false),
        }
    }

    #[inline]
    const fn unmapped_default() -> SlotTarget {
        SlotTarget {
            mapped: false,
            signed: false,
            inst_slot: 0,
            part: 1,
            param_index: 0,
            min: 0,
            max: 127,
        }
    }

    /// Reads slot target metadata without locking or allocating, using a bounded seqlock check
    /// to prevent torn `(meta, min, max)` tuples during concurrent macro remapping.
    #[inline]
    pub fn get(&self, slot: usize) -> SlotTarget {
        if slot >= SLOT_COUNT {
            return Self::unmapped_default();
        }
        for _ in 0..8 {
            let s1 = self.seq[slot].load(Ordering::Acquire);
            if (s1 & 1) != 0 {
                std::hint::spin_loop();
                continue;
            }
            let m = self.meta[slot].load(Ordering::Acquire);
            let lo = self.min[slot].load(Ordering::Acquire);
            let hi = self.max[slot].load(Ordering::Acquire);
            std::sync::atomic::fence(Ordering::Acquire);
            let s2 = self.seq[slot].load(Ordering::Acquire);
            if s1 == s2 {
                return SlotTarget::unpack(m, lo, hi);
            }
            std::hint::spin_loop();
        }
        Self::unmapped_default()
    }

    /// Updates a slot target from the WS background thread.
    pub fn set(&self, slot: usize, target: SlotTarget) {
        if slot >= SLOT_COUNT {
            return;
        }
        let _guard = self.write_lock.lock().unwrap_or_else(|e| e.into_inner());
        let s = self.seq[slot].load(Ordering::Relaxed);
        self.seq[slot].store(s.wrapping_add(1), Ordering::Release);
        std::sync::atomic::fence(Ordering::Release);
        self.min[slot].store(target.min, Ordering::Release);
        self.max[slot].store(target.max, Ordering::Release);
        self.meta[slot].store(target.pack_meta(), Ordering::Release);
        self.seq[slot].store(s.wrapping_add(2), Ordering::Release);
    }

    /// Updates `inst_slot` on all mapped slots (after receiving `welcome` from the Hub).
    pub fn set_inst_slot_all(&self, inst_slot: u8) {
        let _guard = self.write_lock.lock().unwrap_or_else(|e| e.into_inner());
        for slot in 0..SLOT_COUNT {
            let m = self.meta[slot].load(Ordering::Relaxed);
            let lo = self.min[slot].load(Ordering::Relaxed);
            let hi = self.max[slot].load(Ordering::Relaxed);
            let mut target = SlotTarget::unpack(m, lo, hi);
            if target.mapped {
                target.inst_slot = inst_slot;
                let s = self.seq[slot].load(Ordering::Relaxed);
                self.seq[slot].store(s.wrapping_add(1), Ordering::Release);
                std::sync::atomic::fence(Ordering::Release);
                self.meta[slot].store(target.pack_meta(), Ordering::Release);
                self.seq[slot].store(s.wrapping_add(2), Ordering::Release);
            }
        }
    }

    /// Finds the first slot matching `(part, param_index)` (used by WS thread for incoming `0x53`).
    pub fn find_slot_by_target(&self, inst_slot: u8, part: u8, param_index: u16) -> Option<(usize, SlotTarget)> {
        for slot in 0..SLOT_COUNT {
            let t = self.get(slot);
            if t.mapped && t.inst_slot == inst_slot && t.part == part && t.param_index == param_index {
                return Some((slot, t));
            }
        }
        None
    }

    #[inline]
    pub fn is_connected(&self) -> bool {
        self.connected.load(Ordering::Acquire)
    }

    #[inline]
    pub fn set_connected(&self, connected: bool) {
        self.connected.store(connected, Ordering::Release);
    }

    #[inline]
    pub fn set_remote_norm(&self, slot: usize, norm: f32) {
        if slot < SLOT_COUNT {
            self.remote_norm[slot].store(sanitize_unit_f32(norm), Ordering::Release);
        }
    }

    #[inline]
    pub fn remote_norm(&self, slot: usize) -> f32 {
        if slot < SLOT_COUNT {
            self.remote_norm[slot].load(Ordering::Acquire)
        } else {
            0.0
        }
    }

    #[inline]
    pub fn set_remote_gesture(&self, slot: usize, active: bool) {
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
}

/// Converts a normalized `[0.0, 1.0]` automation value to an integer raw hardware value.
#[inline]
pub fn normalized_to_raw(normalized: f32, min: i32, max: i32) -> i32 {
    if max <= min {
        return min;
    }
    let clamped = sanitize_unit_f32(normalized);
    let span = (max - min) as f32;
    (min as f32 + clamped * span).round().clamp(min as f32, max as f32) as i32
}

/// Converts a raw integer hardware value to normalized `[0.0, 1.0]`.
#[inline]
pub fn raw_to_normalized(raw: i32, min: i32, max: i32) -> f32 {
    if max <= min {
        return 0.0;
    }
    let clamped = raw.clamp(min, max);
    (clamped - min) as f32 / (max - min) as f32
}

/// Convenience pair of wait-free `rtrb` ring buffers for the bridge.
pub struct RtQueuePair {
    pub audio_tx: Producer<AudioToWsEvent>,
    pub audio_rx: Consumer<AudioToWsEvent>,
    pub ws_tx: Producer<WsToAudioEvent>,
    pub ws_rx: Consumer<WsToAudioEvent>,
}

impl RtQueuePair {
    pub fn new(capacity: usize) -> Self {
        let (audio_tx, audio_rx) = RingBuffer::new(capacity);
        let (ws_tx, ws_rx) = RingBuffer::new(capacity);
        Self {
            audio_tx,
            audio_rx,
            ws_tx,
            ws_rx,
        }
    }
}
