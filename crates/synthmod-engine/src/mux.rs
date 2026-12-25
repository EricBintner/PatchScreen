//! Strict `Q0 > Q1 > Q2 > Q3` Priority Multiplexer (`docs/SPEC.md` §2.3, §3.3, §5).
//!
//! - `Q0`: MIDI System Realtime (`0xF8..=0xFF`, `0.32 ms`) — always drains first.
//! - `Q1`: Performance channel-voice messages (Notes/PB/AT/Expressive CCs w/ Running Status).
//! - `Q2`: Per-`(device_id, part, param_index)` dirty-map round-robin coalescer with atomic
//!   context-prefixed serialization (`K=1..4` playing, `K=8` stopped & `Q1` idle `>150 ms`)
//!   and rate limiter (`625 B/s` playing / `1,250 B/s` when `Q1` idle `>100 ms`).
//! - `Q3`: Bulk-dump queue — paused while `transport_playing == true`, 3-byte USB-MIDI chunk
//!   rounding (`size / 3 * 3`), `max(dump_upload_min_ms=150, pkt_delay_ms)` upload pause,
//!   ROM-ID-preserving `0A 01` unlock footer, cancelable between packets, and `is_user()` guard.
//!
//! Transport precedence: `daw_bridge` `transport_state` > `0xFA`/`0xFB`/`0xFC`.
//! Bare `0xF8` (Clock) and `0xFE` (Active Sensing) NEVER flip `playing = true` or reset `Q1` idle.
//!
//! USB-MIDI 3-byte chunk rounding adapted from krevis/MIDIApps (`84d0f99`), BSD-3-Clause —
//! Modified by Synth Modernizer.

use std::collections::{BTreeMap, VecDeque};

use serde::{Deserialize, Serialize};
use synthmod_core::hooks::encode_u14_le;
use synthmod_core::profile::Profile;

use crate::error::EngineError;
use crate::q2_serializer::{Q2EditItem, Q2Serializer, SerializedFrame, TxContext};
use crate::sysex_asm::validate_unicast_device_id;

pub const WIRE_BPS: u32 = 3_125;
pub const DEFAULT_PLAYING_BPS: u32 = 625;
pub const DEFAULT_IDLE_BPS: u32 = 1_250;
pub const Q1_IDLE_FOR_Q2_BOOST_MS: u64 = 100;
pub const Q1_IDLE_FOR_K8_BATCH_MS: u64 = 150;
pub const DEFAULT_DUMP_UPLOAD_MIN_MS: u32 = 150;

pub const MIDI_CLOCK: u8 = 0xF8;
pub const MIDI_START: u8 = 0xFA;
pub const MIDI_CONTINUE: u8 = 0xFB;
pub const MIDI_STOP: u8 = 0xFC;
pub const MIDI_ACTIVE_SENSING: u8 = 0xFE;

/// Strict transmission priority tier.
#[derive(Debug, Clone, Copy, PartialEq, Eq, PartialOrd, Ord, Hash, Serialize, Deserialize)]
#[serde(rename_all = "snake_case")]
pub enum TxPriority {
    Q0Realtime = 0,
    Q1Performance = 1,
    Q2ParamEdit = 2,
    Q3BulkDump = 3,
}

/// Wire-ready packet popped from [`PriorityMux`].
#[derive(Debug, Clone, PartialEq, Eq)]
pub struct MuxOutput {
    pub priority: TxPriority,
    pub bytes: Vec<u8>,
    pub queued_at_ms: u64,
    /// For `Q2` frames, the coalesced parameter edits included in this packet (for echo suppression).
    pub q2_edits: Vec<Q2EditItem>,
    /// For `Q2` frames, the SysEx pair count `K` (`0` for MIDI CC).
    pub q2_pair_count: usize,
    /// For `Q3` frames, job metadata.
    pub q3_job_id: Option<u64>,
    pub q3_packet_index: Option<usize>,
    pub q3_packets_total: Option<usize>,
}

/// Optional MIDI Running Status compressor for channel-voice messages (`0x80..=0xEF`).
#[derive(Debug, Default, Clone)]
pub struct RunningStatusEncoder {
    last_status: Option<u8>,
    pub bytes_saved: u64,
}

impl RunningStatusEncoder {
    pub fn new() -> Self {
        Self::default()
    }

    pub fn reset(&mut self) {
        self.last_status = None;
    }

    /// Encodes `msg` using Running Status when possible. Realtime bytes (`0xF8..=0xFF`)
    /// do not alter Running Status; SysEx / System Common (`0xF0..=0xF7`) clear it.
    pub fn encode(&mut self, msg: &[u8]) -> Vec<u8> {
        if msg.is_empty() {
            return Vec::new();
        }
        let status = msg[0];
        if status >= 0xF8 {
            return msg.to_vec();
        }
        if (0xF0..=0xF7).contains(&status) {
            self.last_status = None;
            return msg.to_vec();
        }
        if (0x80..=0xEF).contains(&status) {
            if self.last_status == Some(status) && msg.len() >= 2 {
                self.bytes_saved += 1;
                return msg[1..].to_vec();
            }
            self.last_status = Some(status);
        }
        msg.to_vec()
    }

    /// Clears running status after sending a non-Q1 frame (SysEx, system common, or channel voice).
    pub fn notify_non_q1_frame(&mut self, bytes: &[u8]) {
        if let Some(&first) = bytes.first()
            && (0x80..=0xF7).contains(&first)
        {
            self.last_status = None;
        }
    }
}

/// Rounds a SysEx chunk size down to a multiple of 3 bytes (`size / 3 * 3`) so buggy
/// USB-MIDI class drivers do not drop trailing 1–2 byte fragments (`SysExSendRequest.swift:82`).
pub fn round_usb_midi_chunk(size: usize) -> usize {
    if size >= 4 {
        size / 3 * 3
    } else {
        size
    }
}

/// Splits a SysEx transfer into USB-MIDI-safe chunks where every non-final chunk has a
/// length divisible by 3 bytes.
pub fn chunk_sysex_for_usb_midi(bytes: &[u8], requested_chunk_size: usize) -> Vec<Vec<u8>> {
    if bytes.is_empty() {
        return Vec::new();
    }
    let chunk = round_usb_midi_chunk(requested_chunk_size);
    if chunk == 0 || bytes.len() <= chunk {
        return vec![bytes.to_vec()];
    }
    bytes.chunks(chunk).map(|c| c.to_vec()).collect()
}

/// Builds the safe ROM-ID-preserving `0A 01` unlock footer (`MULTIMODE_PRESET_ROM_ID`, ID 138).
///
/// Restores both the profile's unicast `$device_id` AND the target channel's true `rom_id`
/// (e.g., `14` -> `0E 00` for XL-7 ROM; `0` -> `00 00` for User / Tier 2B scratch slots).
/// Never hardcodes `dev = 0x00` or `rom_id = 00 00` (`edisyn:2917` fix).
pub fn build_unlock_footer(device_id: u8, rom_id: u16) -> Result<Vec<u8>, EngineError> {
    validate_unicast_device_id(device_id)?;
    let rom_bytes = encode_u14_le(rom_id as i32)
        .map_err(|e| EngineError::InvalidMessage(format!("invalid rom_id {rom_id}: {e}")))?;
    Ok(vec![
        0xF0,
        0x18,
        0x0F,
        device_id & 0x7F,
        0x55,
        0x01,
        0x02,
        0x0A,
        0x01,
        rom_bytes[0],
        rom_bytes[1],
        0xF7,
    ])
}

/// A cancelable `Q3` bulk-dump upload job.
#[derive(Debug, Clone, PartialEq, Eq)]
pub struct BulkDumpJob {
    pub job_id: u64,
    pub device_id: u8,
    pub target_rom_id: u16,
    pub target_slot: Option<u16>,
    /// Mandatory Flash write safety guard: must be `true` to enqueue writes to hardware slots.
    pub is_user_slot: bool,
    pub packets: Vec<Vec<u8>>,
    pub next_packet_idx: usize,
    /// Computed as `max(dump_upload_min_ms, pkt_delay_ms)` (`150 ms` minimum on XL-7).
    pub inter_packet_pause_ms: u32,
    pub next_send_at_ms: u64,
    pub canceled: bool,
    /// Whether to append the ROM-ID-preserving `0A 01` unlock footer packet if not already appended.
    pub append_unlock_footer: bool,
}

impl BulkDumpJob {
    pub fn total_bytes(&self) -> usize {
        self.packets.iter().map(|p| p.len()).sum()
    }

    pub fn remaining_packets(&self) -> usize {
        if self.canceled {
            0
        } else {
            self.packets.len().saturating_sub(self.next_packet_idx)
        }
    }

    pub fn is_finished(&self) -> bool {
        self.canceled || self.next_packet_idx >= self.packets.len()
    }
}

/// Telemetry snapshot of the Priority MUX (surfaced in `Utility → Hub & DAW` / Diagnostics).
#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
pub struct MuxStats {
    pub q0_depth: usize,
    pub q1_depth: usize,
    pub q2_depth: usize,
    pub q3_packets_remaining: usize,
    pub q3_paused: bool,
    pub transport_playing: bool,
    pub daw_transport_override: Option<bool>,
    pub q1_idle_ms: u64,
    pub q2_budget_bps: u32,
    pub q2_k_mode: u8,
    pub q0_sent: u64,
    pub q1_sent: u64,
    pub q2_sent: u64,
    pub q2_bytes_sent: u64,
    pub q3_packets_sent: u64,
    pub q3_bytes_sent: u64,
    pub running_status_bytes_saved: u64,
    pub current_bpm: Option<u32>,
}

#[derive(Debug, Clone)]
struct RealtimeItem {
    byte: u8,
    queued_at_ms: u64,
}

#[derive(Debug, Clone)]
struct PerfItem {
    bytes: Vec<u8>,
    queued_at_ms: u64,
}

type Q2Key = (u8, u8, u16); // (device_id, part, param_index)

/// Strict `Q0 > Q1 > Q2 > Q3` Priority Multiplexer.
#[derive(Debug)]
pub struct PriorityMux {
    q0: VecDeque<RealtimeItem>,
    q1: VecDeque<PerfItem>,
    /// Coalesced dirty map keyed by `(device_id, part, param_index)`.
    q2_dirty: BTreeMap<Q2Key, (Q2EditItem, u64)>,
    /// Round-robin FIFO order for newly dirty `Q2` keys.
    q2_order: VecDeque<Q2Key>,
    q2_serializer: Q2Serializer,
    q3: VecDeque<BulkDumpJob>,
    next_q3_job_id: u64,

    running_status: RunningStatusEncoder,
    pub use_running_status: bool,

    // Transport precedence: daw_transport_playing > hw_transport_playing
    daw_transport_playing: Option<bool>,
    hw_transport_playing: bool,
    current_bpm: Option<f64>,

    // Pacing state (GCRA next allowed TX timestamp in ms + optional UART inter-packet delay)
    last_q1_ts_ms: Option<u64>,
    next_q2_allowed_ms: f64,
    q2_packet_delay_ms: u32,

    // Counters
    pub q0_sent: u64,
    pub q1_sent: u64,
    pub q2_sent: u64,
    pub q2_bytes_sent: u64,
    pub q3_packets_sent: u64,
    pub q3_bytes_sent: u64,
}

impl Default for PriorityMux {
    fn default() -> Self {
        Self::new(true)
    }
}

impl PriorityMux {
    pub fn new(use_running_status: bool) -> Self {
        Self {
            q0: VecDeque::new(),
            q1: VecDeque::new(),
            q2_dirty: BTreeMap::new(),
            q2_order: VecDeque::new(),
            q2_serializer: Q2Serializer::new(),
            q3: VecDeque::new(),
            next_q3_job_id: 1,
            running_status: RunningStatusEncoder::new(),
            use_running_status,
            daw_transport_playing: None,
            hw_transport_playing: false,
            current_bpm: None,
            last_q1_ts_ms: None,
            next_q2_allowed_ms: 0.0,
            q2_packet_delay_ms: 0,
            q0_sent: 0,
            q1_sent: 0,
            q2_sent: 0,
            q2_bytes_sent: 0,
            q3_packets_sent: 0,
            q3_bytes_sent: 0,
        }
    }

    /// Resets `Q2` `tx_context` (on boot, reconnect, or device reset).
    pub fn reset_tx_context(&mut self, device_id: Option<u8>) {
        self.q2_serializer.reset_context(device_id);
        self.running_status.reset();
    }

    /// Inspects the `Q2` serializer's current `tx_context` for `device_id`.
    pub fn tx_context(&self, device_id: u8) -> TxContext {
        self.q2_serializer.context_for(device_id)
    }

    /// Pre-seeds `Q2` `tx_context` (for tests or after confirmed context query).
    pub fn set_tx_context(&mut self, device_id: u8, ctx: TxContext) {
        self.q2_serializer.set_context(device_id, ctx);
    }

    /// Sets the extra inter-packet UART guard delay (`ms`) enforced on `Q2` live-edit emissions.
    pub fn set_q2_packet_delay_ms(&mut self, delay_ms: u32) {
        self.q2_packet_delay_ms = delay_ms;
    }

    /// Returns the configured extra inter-packet UART guard delay (`ms`) on `Q2` live-edit emissions.
    pub fn q2_packet_delay_ms(&self) -> u32 {
        self.q2_packet_delay_ms
    }

    /// Sets authoritative DAW Bridge transport state (highest precedence over MIDI `0xFA`/`0xFB`/`0xFC`).
    pub fn set_daw_transport(&mut self, playing: bool, bpm: Option<f64>) {
        self.daw_transport_playing = Some(playing);
        if bpm.is_some() {
            self.current_bpm = bpm;
        }
    }

    /// Clears the DAW Bridge transport override (e.g. when the Bridge disconnects).
    pub fn clear_daw_transport(&mut self) {
        self.daw_transport_playing = None;
    }

    /// Observes a hardware MIDI transport status byte (`0xFA`/`0xFB`/`0xFC`).
    ///
    /// **Normative rule:** Bare `0xF8` (MIDI Clock) and `0xFE` (Active Sensing) MUST NEVER
    /// flip `transport_playing = true` or reset the `Q1` idle timer.
    pub fn observe_midi_transport(&mut self, status: u8) {
        match status {
            MIDI_START | MIDI_CONTINUE => self.hw_transport_playing = true,
            MIDI_STOP => self.hw_transport_playing = false,
            // Intentionally ignore 0xF8 (Clock), 0xFE (Active Sensing), and all other bytes.
            _ => {}
        }
    }

    /// Effective transport state respecting precedence: `daw_bridge` > `0xFA/0xFB/0xFC`.
    pub fn transport_playing(&self) -> bool {
        self.daw_transport_playing
            .unwrap_or(self.hw_transport_playing)
    }

    /// Enqueues a `Q0` MIDI System Realtime byte (`0xF8..=0xFF`).
    /// Also updates hardware transport state for `0xFA`/`0xFB`/`0xFC` (never `0xF8`/`0xFE`).
    pub fn enqueue_q0(&mut self, byte: u8, now_ms: u64) {
        self.observe_midi_transport(byte);
        self.q0.push_back(RealtimeItem {
            byte,
            queued_at_ms: now_ms,
        });
    }

    /// Enqueues a `Q1` performance message (Note On/Off, Pitch Bend, Aftertouch, Expressive CC).
    /// Updates the `Q1` idle timer used by `Q2` pacing.
    pub fn enqueue_q1(&mut self, bytes: Vec<u8>, now_ms: u64) {
        if bytes.is_empty() {
            return;
        }
        self.last_q1_ts_ms = Some(now_ms);
        self.q1.push_back(PerfItem {
            bytes,
            queued_at_ms: now_ms,
        });
    }

    /// Coalesces a `Q2` parameter edit into the dirty map keyed by `(device_id, part, param_index)`.
    /// Repeated drags to the same parameter overwrite the pending value in-place without growing
    /// the queue or losing round-robin fairness.
    pub fn enqueue_q2(&mut self, item: Q2EditItem, now_ms: u64) -> Result<(), EngineError> {
        validate_unicast_device_id(item.device_id)?;
        let key = (item.device_id, item.part, item.param_index);
        if let Some(entry) = self.q2_dirty.get_mut(&key) {
            entry.0 = item;
        } else {
            self.q2_dirty.insert(key, (item, now_ms));
            self.q2_order.push_back(key);
        }
        Ok(())
    }

    /// Enqueues a `Q3` bulk-dump upload job after enforcing Flash safety guards:
    /// - Rejects broadcast `device_id == 0x7F`.
    /// - Rejects non-user slot writes (`!job.is_user_slot`).
    /// - Enforces `inter_packet_pause_ms = max(dump_upload_min_ms, pkt_delay_ms)`.
    /// - Optionally appends the ROM-ID-preserving `0A 01` unlock footer.
    pub fn enqueue_q3_dump(
        &mut self,
        mut job: BulkDumpJob,
        dump_upload_min_ms: u32,
        pkt_delay_ms: u32,
        now_ms: u64,
    ) -> Result<u64, EngineError> {
        validate_unicast_device_id(job.device_id)?;
        if !job.is_user_slot {
            return Err(EngineError::NonUserSlotRefused);
        }
        let assigned_id = if job.job_id == 0 {
            let id = self.next_q3_job_id;
            self.next_q3_job_id += 1;
            id
        } else {
            job.job_id
        };
        job.job_id = assigned_id;
        let min_pause = dump_upload_min_ms.max(job.inter_packet_pause_ms);
        job.inter_packet_pause_ms = min_pause.max(pkt_delay_ms);
        job.next_send_at_ms = now_ms;
        job.next_packet_idx = 0;
        job.canceled = false;

        if job.append_unlock_footer {
            let footer = build_unlock_footer(job.device_id, job.target_rom_id)?;
            job.packets.push(footer);
            job.append_unlock_footer = false;
        }

        self.q3.push_back(job);
        Ok(assigned_id)
    }

    /// Cancels an in-flight or queued `Q3` dump cleanly between packets.
    /// If `job_id` is `None`, cancels all pending `Q3` jobs.
    pub fn cancel_q3_dump(&mut self, job_id: Option<u64>) -> bool {
        let mut canceled_any = false;
        for job in &mut self.q3 {
            if (job_id.is_none() || job_id == Some(job.job_id))
                && !job.canceled
                && !job.is_finished()
            {
                job.canceled = true;
                canceled_any = true;
            }
        }
        self.q3.retain(|j| !j.is_finished());
        canceled_any
    }

    /// Milliseconds elapsed since the last `Q1` performance message (or `u64::MAX` if never).
    pub fn q1_idle_ms(&self, now_ms: u64) -> u64 {
        match self.last_q1_ts_ms {
            Some(last) => now_ms.saturating_sub(last),
            None => u64::MAX,
        }
    }

    /// Effective `Q2` byte-rate budget (`625 B/s` playing/busy vs `1,250 B/s` stopped & `Q1` idle `>100 ms`).
    pub fn q2_budget_bps(&self, profile: &Profile, now_ms: u64) -> u32 {
        let idle = !self.transport_playing() && self.q1_idle_ms(now_ms) > Q1_IDLE_FOR_Q2_BOOST_MS;
        if idle {
            profile.capabilities.max_sysex_bps_idle.max(1)
        } else {
            profile.capabilities.max_sysex_bps_playing.max(1)
        }
    }

    /// Whether `Q2` may currently batch up to `K=8` edits (`!playing && Q1 idle > 150 ms`).
    pub fn q2_batch_allowed(&self, profile: &Profile, now_ms: u64) -> bool {
        profile.capabilities.batch_edit.enabled
            && !self.transport_playing()
            && self.q1_idle_ms(now_ms) > Q1_IDLE_FOR_K8_BATCH_MS
    }

    /// Polls the highest-priority ready packet strictly in `Q0 > Q1 > Q2 > Q3` order.
    pub fn poll_tx(&mut self, profile: &Profile, now_ms: u64) -> Option<MuxOutput> {
        // Q0: MIDI System Realtime always first.
        if let Some(rt) = self.q0.pop_front() {
            self.q0_sent += 1;
            return Some(MuxOutput {
                priority: TxPriority::Q0Realtime,
                bytes: vec![rt.byte],
                queued_at_ms: rt.queued_at_ms,
                q2_edits: Vec::new(),
                q2_pair_count: 0,
                q3_job_id: None,
                q3_packet_index: None,
                q3_packets_total: None,
            });
        }

        // Q1: Performance messages drain strictly before Q2/Q3.
        if let Some(perf) = self.q1.pop_front() {
            let encoded = if self.use_running_status && profile.capabilities.supports_running_status
            {
                self.running_status.encode(&perf.bytes)
            } else {
                perf.bytes
            };
            self.q1_sent += 1;
            return Some(MuxOutput {
                priority: TxPriority::Q1Performance,
                bytes: encoded,
                queued_at_ms: perf.queued_at_ms,
                q2_edits: Vec::new(),
                q2_pair_count: 0,
                q3_job_id: None,
                q3_packet_index: None,
                q3_packets_total: None,
            });
        }

        // Q2: Rate-limited round-robin dirty-map coalesced parameter edits.
        if !self.q2_order.is_empty() && (now_ms as f64) >= self.next_q2_allowed_ms {
            let bps = self.q2_budget_bps(profile, now_ms) as f64;
            let batch_mode = self.q2_batch_allowed(profile, now_ms);
            let max_pairs = if batch_mode {
                (profile.capabilities.batch_edit.max_pairs_idle as usize).max(1)
            } else {
                1
            };

            let frame_opt = if batch_mode && self.q2_order.len() > 1 {
                self.pop_q2_batch(profile, max_pairs)
            } else {
                self.pop_q2_single(profile)
            };

            if let Some((frame, queued_at_ms)) = frame_opt {
                let len = frame.bytes.len();
                self.running_status.notify_non_q1_frame(&frame.bytes);
                let gcra_ms = (len as f64 * 1000.0) / bps;
                let wire_ms = (len as f64 * 1000.0) / (WIRE_BPS as f64);
                let pkt_delay_ms = self.q2_packet_delay_ms as f64;
                let interval_ms = gcra_ms.max(wire_ms + pkt_delay_ms);
                self.next_q2_allowed_ms =
                    (now_ms as f64).max(self.next_q2_allowed_ms) + interval_ms;
                self.q2_sent += 1;
                self.q2_bytes_sent += len as u64;
                return Some(MuxOutput {
                    priority: TxPriority::Q2ParamEdit,
                    bytes: frame.bytes,
                    queued_at_ms,
                    q2_edits: frame.edits,
                    q2_pair_count: frame.pair_count,
                    q3_job_id: None,
                    q3_packet_index: None,
                    q3_packets_total: None,
                });
            }
        }

        // Q3: Bulk dumps are strictly paused while transport is playing or Q2 edits are pending.
        if !self.transport_playing() && self.q2_order.is_empty() {
            while let Some(front) = self.q3.front() {
                if front.is_finished() {
                    self.q3.pop_front();
                } else {
                    break;
                }
            }
            if let Some(job) = self.q3.front_mut()
                && now_ms >= job.next_send_at_ms
            {
                let idx = job.next_packet_idx;
                let total = job.packets.len();
                let job_id = job.job_id;
                let bytes = job.packets[idx].clone();
                job.next_packet_idx += 1;
                job.next_send_at_ms = now_ms + job.inter_packet_pause_ms as u64;

                self.running_status.notify_non_q1_frame(&bytes);
                self.q3_packets_sent += 1;
                self.q3_bytes_sent += bytes.len() as u64;

                if job.is_finished() {
                    self.q3.pop_front();
                }

                return Some(MuxOutput {
                    priority: TxPriority::Q3BulkDump,
                    bytes,
                    queued_at_ms: now_ms,
                    q2_edits: Vec::new(),
                    q2_pair_count: 0,
                    q3_job_id: Some(job_id),
                    q3_packet_index: Some(idx),
                    q3_packets_total: Some(total),
                });
            }
        }

        None
    }

    fn pop_q2_single(&mut self, profile: &Profile) -> Option<(SerializedFrame, u64)> {
        while let Some(key) = self.q2_order.pop_front() {
            if let Some((item, queued_at_ms)) = self.q2_dirty.remove(&key)
                && let Ok(frame) = self.q2_serializer.serialize_single(profile, &item)
            {
                return Some((frame, queued_at_ms));
            }
        }
        None
    }

    fn pop_q2_batch(&mut self, profile: &Profile, max_pairs: usize) -> Option<(SerializedFrame, u64)> {
        // Peek up to max_pairs items on the same device & codec, serialize into one frame,
        // and re-queue any overflow items that didn't fit in the first frame.
        let mut popped_keys = Vec::new();
        let mut items = Vec::new();
        let mut earliest_ts = u64::MAX;
        let mut target_device: Option<u8> = None;

        while popped_keys.len() < max_pairs {
            let Some(key) = self.q2_order.front().copied() else {
                break;
            };
            if target_device.is_some() && target_device != Some(key.0) {
                break;
            }
            self.q2_order.pop_front();
            if let Some((item, ts)) = self.q2_dirty.remove(&key) {
                target_device = Some(item.device_id);
                earliest_ts = earliest_ts.min(ts);
                popped_keys.push(key);
                items.push(item);
            }
        }

        if items.is_empty() {
            return None;
        }

        let frames = match self.q2_serializer.serialize_batch(profile, &items, max_pairs) {
            Ok(f) => f,
            Err(_) => return None,
        };
        let mut iter = frames.into_iter();
        let first = iter.next()?;

        // Put back any edits that spilled past the first frame (preserving order at front).
        let mut spilled: Vec<Q2EditItem> = Vec::new();
        for extra in iter {
            spilled.extend(extra.edits);
        }
        for item in spilled.into_iter().rev() {
            let key = (item.device_id, item.part, item.param_index);
            self.q2_dirty.insert(key, (item, earliest_ts));
            self.q2_order.push_front(key);
        }

        Some((first, earliest_ts))
    }

    pub fn q3_packets_remaining(&self) -> usize {
        self.q3.iter().map(|j| j.remaining_packets()).sum()
    }

    pub fn q2_depth(&self) -> usize {
        self.q2_dirty.len()
    }

    pub fn stats(&self, profile: &Profile, now_ms: u64) -> MuxStats {
        let playing = self.transport_playing();
        let idle_ms = self.q1_idle_ms(now_ms);
        let q2_k_mode = if self.q2_batch_allowed(profile, now_ms) {
            profile.capabilities.batch_edit.max_pairs_idle
        } else {
            profile.capabilities.batch_edit.max_pairs_playing
        };
        MuxStats {
            q0_depth: self.q0.len(),
            q1_depth: self.q1.len(),
            q2_depth: self.q2_dirty.len(),
            q3_packets_remaining: self.q3_packets_remaining(),
            q3_paused: playing && self.q3_packets_remaining() > 0,
            transport_playing: playing,
            daw_transport_override: self.daw_transport_playing,
            q1_idle_ms: if idle_ms == u64::MAX { 0 } else { idle_ms },
            q2_budget_bps: self.q2_budget_bps(profile, now_ms),
            q2_k_mode,
            q0_sent: self.q0_sent,
            q1_sent: self.q1_sent,
            q2_sent: self.q2_sent,
            q2_bytes_sent: self.q2_bytes_sent,
            q3_packets_sent: self.q3_packets_sent,
            q3_bytes_sent: self.q3_bytes_sent,
            running_status_bytes_saved: self.running_status.bytes_saved,
            current_bpm: self.current_bpm.map(|b| b.round() as u32),
        }
    }
}
