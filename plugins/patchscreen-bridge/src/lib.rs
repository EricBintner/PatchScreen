//! PatchScreen DAW Bridge plugin (CLAP -> AUv2 `aumf` + VST3).
//!
//! Architecture invariants:
//! - Stereo (2-ch) 0-latency pass-through (`ProcessStatus::KeepAlive` so hosts never silence-sleep);
//!   NO `Vst3Plugin` impl (`nih_plug` `default-features = false`).
//! - Zero heap allocations, zero blocking mutex locks, zero syscalls in `process()`.
//! - 128 static automation slots (32 canonical XL-7 macros + 96 `User Macro 1..96`) with dynamic
//!   CLAP `clap_param_info.name` hydration (`CLAP_PARAM_RESCAN_INFO`) and real host automation
//!   write-back (`FloatParam` sync + `CLAP_EVENT_PARAM_{GESTURE_BEGIN,VALUE,GESTURE_END}`).
//! - Persistent `patchscreen.chunk/v1` JSON state triggering `CLAP_PARAM_RESCAN_VALUES` +
//!   `CLAP_PARAM_RESCAN_INFO` on load so Logic Pro's pre-init `RestoreState` refreshes AU caches.
//! - Lock-free `rtrb v0.4` SPSC queues + 1 dedicated synchronous `tungstenite` `std::thread`
//!   (NO `tokio` runtime inside Logic Pro `AUHostingService` or Reason).

pub mod params;
pub mod rt_queue;
pub mod state;
pub mod ws_thread;

use std::cell::{Cell, RefCell};
use std::ffi::{c_char, c_void, CStr};
use std::mem;
use std::panic::{self, AssertUnwindSafe};
use std::sync::atomic::{AtomicBool, AtomicPtr, Ordering};
use std::sync::{Arc, Mutex, OnceLock};

use atomic_float::AtomicF32;
use nih_plug::prelude::*;
use nih_plug::wrapper::clap::{
    clap_host, clap_plugin, clap_plugin_descriptor, clap_plugin_entry, clap_plugin_factory,
    PluginDescriptor, Wrapper, CLAP_PLUGIN_FACTORY_ID, CLAP_VERSION,
};

use crate::params::{slot_clap_id, PatchScreenParams, SLOT_COUNT};
use crate::rt_queue::{
    normalized_to_raw, sanitize_unit_f32, AudioToWsEvent, HostOutParamEvent, RtQueuePair,
    SlotMappingTable, WsToAudioEvent, RT_QUEUE_CAPACITY,
};
use crate::state::{new_default_chunk, BridgeChunkField, PluginChunkV1};
use crate::ws_thread::{BridgeWsConfig, WsThreadHandle};

/// Maximum serialized CLAP state payload accepted by `clap.state.load` (4 MiB).
pub const MAX_CLAP_STATE_BYTES: u64 = 4 * 1024 * 1024;

/// Number of unchanged audio blocks before an auto-started parameter gesture releases its Hub lease.
pub const GESTURE_RELEASE_BLOCKS: u16 = 8;

/// Shared lock-free/try-lock state bridging `PatchScreenBridge` to the outer CLAP ABI hooks.
pub struct BridgeHostShared {
    pub params: Arc<PatchScreenParams>,
    host_out_rx: Mutex<rtrb::Consumer<HostOutParamEvent>>,
    pending_state_sync_mask: Box<[AtomicBool; SLOT_COUNT]>,
    pending_state_sync_val: Box<[AtomicF32; SLOT_COUNT]>,
}

#[inline]
fn ffi_guard<T>(fallback: T, f: impl FnOnce() -> T) -> T {
    panic::catch_unwind(AssertUnwindSafe(f)).unwrap_or(fallback)
}

thread_local! {
    static CAPTURING_CLAP_CREATE: Cell<bool> = const { Cell::new(false) };
    static CAPTURED_HOST_SHARED: RefCell<Option<Arc<BridgeHostShared>>> = const { RefCell::new(None) };
    static DEFAULT_EXPLICIT_TOKEN_OVERRIDE: RefCell<Option<String>> = const { RefCell::new(None) };
}

/// Runs `f` with `PatchScreenBridge::default()` using an explicit token (no filesystem
/// `~/.patchscreen/hub.token` lookup) on the current thread. Intended for deterministic tests.
pub fn with_default_explicit_token<R>(token: impl Into<String>, f: impl FnOnce() -> R) -> R {
    struct ResetGuard(Option<String>);
    impl Drop for ResetGuard {
        fn drop(&mut self) {
            DEFAULT_EXPLICIT_TOKEN_OVERRIDE.with(|slot| {
                *slot.borrow_mut() = self.0.take();
            });
        }
    }
    let prev = DEFAULT_EXPLICIT_TOKEN_OVERRIDE
        .with(|slot| slot.borrow_mut().replace(token.into()));
    let _guard = ResetGuard(prev);
    f()
}

pub struct PatchScreenBridge {
    params: Arc<PatchScreenParams>,
    mappings: Arc<SlotMappingTable>,
    audio_tx: rtrb::Producer<AudioToWsEvent>,
    ws_rx: rtrb::Consumer<WsToAudioEvent>,
    host_out_tx: rtrb::Producer<HostOutParamEvent>,
    _host_shared: Arc<BridgeHostShared>,
    _ws_thread: WsThreadHandle,
    last_host_norm: [f32; SLOT_COUNT],
    last_sent_norm: [f32; SLOT_COUNT],
    active_gestures: [bool; SLOT_COUNT],
    remote_host_gesture_open: [bool; SLOT_COUNT],
    gesture_idle_blocks: [u16; SLOT_COUNT],
    inbound_events_processed: u64,
    last_transport_playing: bool,
    last_transport_bpm_bits: u64,
    last_transport_has_bpm: bool,
    last_chunk_generation: u64,
}

impl Default for PatchScreenBridge {
    fn default() -> Self {
        let mut config = BridgeWsConfig::default();
        if let Some(tok) = DEFAULT_EXPLICIT_TOKEN_OVERRIDE.with(|s| s.borrow().clone()) {
            config.token_path = None;
            config.explicit_token = Some(tok);
        }
        Self::with_ws_config(config, new_default_chunk())
    }
}

impl PatchScreenBridge {
    /// Constructs a bridge instance with explicit WS config and initial chunk state.
    pub fn with_ws_config(config: BridgeWsConfig, initial_chunk: PluginChunkV1) -> Self {
        let chunk = Arc::new(BridgeChunkField::new(initial_chunk));
        let params = Arc::new(PatchScreenParams::new(Arc::clone(&chunk)));
        let mappings = Arc::new(SlotMappingTable::new());
        let queues = RtQueuePair::new(RT_QUEUE_CAPACITY);
        let (host_out_tx, host_out_rx) = rtrb::RingBuffer::new(RT_QUEUE_CAPACITY);
        let host_shared = Arc::new(BridgeHostShared {
            params: Arc::clone(&params),
            host_out_rx: Mutex::new(host_out_rx),
            pending_state_sync_mask: Box::new(std::array::from_fn(|_| AtomicBool::new(false))),
            pending_state_sync_val: Box::new(std::array::from_fn(|_| AtomicF32::new(0.0))),
        });
        CAPTURING_CLAP_CREATE.with(|capturing| {
            if capturing.get() {
                CAPTURED_HOST_SHARED.with(|slot| {
                    *slot.borrow_mut() = Some(Arc::clone(&host_shared));
                });
            }
        });

        let ws_thread = WsThreadHandle::spawn(
            config,
            Arc::clone(&chunk),
            Arc::clone(&mappings),
            queues.audio_rx,
            queues.ws_tx,
        );
        let last_host_norm = std::array::from_fn(|i| params.host_slot_normalized(i));
        let last_sent_norm = std::array::from_fn(|i| params.slot_normalized(i));
        let last_chunk_generation = chunk.generation();

        Self {
            params,
            mappings,
            audio_tx: queues.audio_tx,
            ws_rx: queues.ws_rx,
            host_out_tx,
            _host_shared: host_shared,
            _ws_thread: ws_thread,
            last_host_norm,
            last_sent_norm,
            active_gestures: [false; SLOT_COUNT],
            remote_host_gesture_open: [false; SLOT_COUNT],
            gesture_idle_blocks: [0; SLOT_COUNT],
            inbound_events_processed: 0,
            last_transport_playing: false,
            last_transport_bpm_bits: 0,
            last_transport_has_bpm: false,
            last_chunk_generation,
        }
    }

    #[inline]
    pub fn synth_params(&self) -> &Arc<PatchScreenParams> {
        &self.params
    }

    #[inline]
    pub fn slot_mappings(&self) -> &Arc<SlotMappingTable> {
        &self.mappings
    }

    #[inline]
    pub fn inbound_events_processed(&self) -> u64 {
        self.inbound_events_processed
    }

    /// Wait-free explicit parameter gesture start from the DAW audio/control thread.
    #[inline]
    pub fn begin_gesture(&mut self, slot: usize) {
        if slot >= SLOT_COUNT {
            return;
        }
        if !self.active_gestures[slot] {
            let target = self.mappings.get(slot);
            if target.mapped
                && self
                    .audio_tx
                    .push(AudioToWsEvent::GestureBegin {
                        slot: slot as u16,
                        part: target.part,
                    })
                    .is_err()
            {
                return;
            }
            self.active_gestures[slot] = true;
            self.gesture_idle_blocks[slot] = 0;
        }
    }

    /// Wait-free explicit parameter gesture end from the DAW audio/control thread.
    #[inline]
    pub fn end_gesture(&mut self, slot: usize) {
        if slot >= SLOT_COUNT {
            return;
        }
        if self.active_gestures[slot] {
            let norm = self.params.slot_normalized(slot);
            let target = self.mappings.get(slot);
            if target.mapped {
                let raw_value = normalized_to_raw(norm, target.min, target.max);
                if self
                    .audio_tx
                    .push(AudioToWsEvent::GestureEnd {
                        slot: slot as u16,
                        normalized: norm,
                        part: target.part,
                        raw_value,
                    })
                    .is_err()
                {
                    return;
                }
            }
            self.active_gestures[slot] = false;
            self.gesture_idle_blocks[slot] = 0;
        }
    }

    /// Runs one pass-through cycle over a slice of stereo samples (exposed for unit tests).
    #[inline]
    pub fn process_stereo_passthrough_samples(&mut self, left: &mut [f32], right: &mut [f32]) {
        let _ = (left, right);
        self.sync_rt_queues(false, None);
    }

    #[inline]
    fn sync_rt_queues(&mut self, playing: bool, tempo: Option<f64>) {
        // 0. If a host state load just synchronized `FloatParam`s + `live_norm`, adopt the restored
        //    baselines so reload does not synthesize 128 false outbound `ParamChange` events.
        if self.params.chunk.take_state_sync_needed() {
            for slot in 0..SLOT_COUNT {
                let _ = self.params.take_host_param_synced(slot);
                let host_norm = self.params.host_slot_normalized(slot);
                let live = self.params.slot_normalized(slot);
                self.last_host_norm[slot] = host_norm;
                self.last_sent_norm[slot] = live;
                self.active_gestures[slot] = false;
                self.gesture_idle_blocks[slot] = 0;
            }
        }

        // 1. Poll host `FloatParam` automation changes BEFORE draining inbound `ws_rx` so genuine
        //    DAW moves update `live_norm`, while our own flushed write-backs are absorbed cleanly.
        for slot in 0..SLOT_COUNT {
            if let Some(synced) = self.params.take_host_param_synced(slot) {
                self.last_host_norm[slot] = synced;
            }
            let host_norm = self.params.host_slot_normalized(slot);
            if (host_norm - self.last_host_norm[slot]).abs() > 1e-6 {
                self.last_host_norm[slot] = host_norm;
                if !self.params.is_remote_gesture_active(slot) {
                    self.params.set_slot_normalized_atomic(slot, host_norm);
                }
            }
        }

        // 2. Drain inbound WS events (bounded per audio block, wait-free, zero allocations, zero locks).
        for _ in 0..RT_QUEUE_CAPACITY {
            let Ok(ev) = self.ws_rx.pop() else {
                break;
            };
            self.inbound_events_processed = self.inbound_events_processed.wrapping_add(1);
            match ev {
                WsToAudioEvent::RemoteParamValue {
                    slot, normalized, ..
                } => {
                    let idx = slot as usize;
                    if idx < SLOT_COUNT {
                        let clamped = sanitize_unit_f32(normalized);
                        self.mappings.set_remote_norm(idx, clamped);
                        // Prevent echo & DAW-lease clobbering during active DAW gesture / 8-block tail.
                        if self.active_gestures[idx] && !self.params.is_remote_gesture_active(idx) {
                            continue;
                        }
                        self.params.set_slot_normalized_atomic(idx, clamped);
                        self.last_sent_norm[idx] = clamped;
                        if self.remote_host_gesture_open[idx] {
                            let _ = self.host_out_tx.push(HostOutParamEvent::SetValue {
                                slot: idx as u16,
                                normalized: clamped,
                            });
                        } else {
                            let _ = self
                                .host_out_tx
                                .push(HostOutParamEvent::BeginGesture { slot: idx as u16 });
                            let _ = self.host_out_tx.push(HostOutParamEvent::SetValue {
                                slot: idx as u16,
                                normalized: clamped,
                            });
                            let _ = self
                                .host_out_tx
                                .push(HostOutParamEvent::EndGesture { slot: idx as u16 });
                        }
                    }
                }
                WsToAudioEvent::GestureBegin { slot } => {
                    let idx = slot as usize;
                    if idx < SLOT_COUNT {
                        self.active_gestures[idx] = false;
                        self.gesture_idle_blocks[idx] = 0;
                        self.params.set_remote_gesture_atomic(idx, true);
                        self.mappings.set_remote_gesture(idx, true);
                        if !self.remote_host_gesture_open[idx] {
                            self.remote_host_gesture_open[idx] = true;
                            let _ = self
                                .host_out_tx
                                .push(HostOutParamEvent::BeginGesture { slot: idx as u16 });
                        }
                    }
                }
                WsToAudioEvent::GestureEnd { slot, normalized } => {
                    let idx = slot as usize;
                    if idx < SLOT_COUNT {
                        let clamped = sanitize_unit_f32(normalized);
                        self.params.set_remote_gesture_atomic(idx, false);
                        self.mappings.set_remote_gesture(idx, false);
                        self.mappings.set_remote_norm(idx, clamped);
                        if !self.active_gestures[idx] {
                            self.params.set_slot_normalized_atomic(idx, clamped);
                            self.last_sent_norm[idx] = clamped;
                            if !self.remote_host_gesture_open[idx] {
                                let _ = self
                                    .host_out_tx
                                    .push(HostOutParamEvent::BeginGesture { slot: idx as u16 });
                                let _ = self.host_out_tx.push(HostOutParamEvent::SetValue {
                                    slot: idx as u16,
                                    normalized: clamped,
                                });
                                let _ = self
                                    .host_out_tx
                                    .push(HostOutParamEvent::EndGesture { slot: idx as u16 });
                            } else {
                                let _ = self.host_out_tx.push(HostOutParamEvent::SetValue {
                                    slot: idx as u16,
                                    normalized: clamped,
                                });
                            }
                        }
                        if self.remote_host_gesture_open[idx] {
                            self.remote_host_gesture_open[idx] = false;
                            let _ = self
                                .host_out_tx
                                .push(HostOutParamEvent::EndGesture { slot: idx as u16 });
                        }
                    }
                }
                WsToAudioEvent::ConnectionState { connected } => {
                    self.mappings.set_connected(connected);
                }
            }
        }

        // 3. Detect chunk reloads (atomic Acquire load only; advance cursor only if enqueue succeeds).
        let chunk_gen = self.params.chunk.generation();
        if chunk_gen != self.last_chunk_generation
            && self
                .audio_tx
                .push(AudioToWsEvent::ChunkReloaded {
                    generation: chunk_gen,
                })
                .is_ok()
        {
            self.last_chunk_generation = chunk_gen;
        }

        // 4. Forward transport state changes (commit cursor only if enqueue succeeds).
        let has_bpm = tempo.is_some();
        let bpm_bits = tempo.unwrap_or(0.0).to_bits();
        if (playing != self.last_transport_playing
            || has_bpm != self.last_transport_has_bpm
            || bpm_bits != self.last_transport_bpm_bits)
            && self
                .audio_tx
                .push(AudioToWsEvent::Transport {
                    playing,
                    bpm_bits,
                    has_bpm,
                })
                .is_ok()
        {
            self.last_transport_playing = playing;
            self.last_transport_has_bpm = has_bpm;
            self.last_transport_bpm_bits = bpm_bits;
        }

        // 5. Forward changed DAW automation slots with GestureBegin/GestureEnd leases.
        for slot in 0..SLOT_COUNT {
            let norm = self.params.slot_normalized(slot);
            if (norm - self.last_sent_norm[slot]).abs() > 1e-5 {
                let target = self.mappings.get(slot);
                if !self.active_gestures[slot] {
                    if target.mapped
                        && self
                            .audio_tx
                            .push(AudioToWsEvent::GestureBegin {
                                slot: slot as u16,
                                part: target.part,
                            })
                            .is_err()
                    {
                        continue;
                    }
                    self.active_gestures[slot] = true;
                }
                let raw_value = normalized_to_raw(norm, target.min, target.max);
                if self
                    .audio_tx
                    .push(AudioToWsEvent::ParamChange {
                        slot: slot as u16,
                        normalized: norm,
                        inst_slot: target.inst_slot,
                        part: target.part,
                        param_index: target.param_index,
                        raw_value,
                        signed: target.signed,
                        mapped: target.mapped,
                    })
                    .is_ok()
                {
                    self.gesture_idle_blocks[slot] = 0;
                    self.last_sent_norm[slot] = norm;
                }
            } else if self.active_gestures[slot] {
                self.gesture_idle_blocks[slot] = self.gesture_idle_blocks[slot].saturating_add(1);
                if self.gesture_idle_blocks[slot] >= GESTURE_RELEASE_BLOCKS {
                    let target = self.mappings.get(slot);
                    if target.mapped {
                        let raw_value = normalized_to_raw(norm, target.min, target.max);
                        if self
                            .audio_tx
                            .push(AudioToWsEvent::GestureEnd {
                                slot: slot as u16,
                                normalized: norm,
                                part: target.part,
                                raw_value,
                            })
                            .is_err()
                        {
                            self.gesture_idle_blocks[slot] = GESTURE_RELEASE_BLOCKS;
                            continue;
                        }
                    }
                    self.active_gestures[slot] = false;
                    self.gesture_idle_blocks[slot] = 0;
                }
            }
        }
    }
}

impl Plugin for PatchScreenBridge {
    const NAME: &'static str = "PatchScreen Bridge";
    const VENDOR: &'static str = "PatchScreen";
    const URL: &'static str = "https://github.com/EricBintner/PatchScreen";
    const EMAIL: &'static str = "support@patchscreen.local";
    const VERSION: &'static str = env!("CARGO_PKG_VERSION");

    // Stereo (2-ch) ONLY to avoid mono-output `auval` failures.
    const AUDIO_IO_LAYOUTS: &'static [AudioIOLayout] = &[AudioIOLayout {
        main_input_channels: NonZeroU32::new(2),
        main_output_channels: NonZeroU32::new(2),
        ..AudioIOLayout::const_default()
    }];

    const MIDI_INPUT: MidiConfig = MidiConfig::None;
    const MIDI_OUTPUT: MidiConfig = MidiConfig::None;
    const SAMPLE_ACCURATE_AUTOMATION: bool = false;

    type SysExMessage = ();
    type BackgroundTask = ();

    fn params(&self) -> Arc<dyn Params> {
        self.params.clone()
    }

    fn initialize(
        &mut self,
        _audio_io_layout: &AudioIOLayout,
        _buffer_config: &BufferConfig,
        context: &mut impl InitContext<Self>,
    ) -> bool {
        context.set_latency_samples(0);
        true
    }

    fn process(
        &mut self,
        _buffer: &mut Buffer,
        _aux: &mut AuxiliaryBuffers,
        context: &mut impl ProcessContext<Self>,
    ) -> ProcessStatus {
        let transport = context.transport();
        self.sync_rt_queues(transport.playing, transport.tempo);
        // Stereo 0-latency pass-through: keep processing (`CLAP_PROCESS_CONTINUE`) even on silent
        // input buffers so hardware/Web parameter and recall sync never stalls while idle.
        ProcessStatus::KeepAlive
    }
}

impl ClapPlugin for PatchScreenBridge {
    const CLAP_ID: &'static str = "com.patchscreen.bridge";
    const CLAP_DESCRIPTION: Option<&'static str> =
        Some("Zero-latency DAW total-recall bridge for hardware synthesizers");
    const CLAP_MANUAL_URL: Option<&'static str> = Some(Self::URL);
    const CLAP_SUPPORT_URL: Option<&'static str> = None;
    const CLAP_FEATURES: &'static [ClapFeature] = &[
        ClapFeature::AudioEffect,
        ClapFeature::Stereo,
        ClapFeature::Utility,
    ];
}

// ---------------------------------------------------------------------------
// Lock-Free CLAP Entrypoint with:
//   1. RT-safe Host Automation Write-Back (`FloatParam` + `CLAP_EVENT_PARAM_*` `out_events`)
//   2. Dynamic Profile-Driven Macro Labels (`clap.params.get_info` + `CLAP_PARAM_RESCAN_INFO`)
//   3. Pre-Init & Post-Init `CLAP_PARAM_RESCAN_VALUES` + `slot_values` Sync on State Load
// ---------------------------------------------------------------------------

const CLAP_EXT_STATE_C: &CStr = c"clap.state";
const CLAP_EXT_PARAMS_C: &CStr = c"clap.params";

pub const CLAP_NAME_SIZE: usize = 256;
pub const CLAP_PATH_SIZE: usize = 1024;
pub const CLAP_PARAM_RESCAN_VALUES: u32 = 1 << 0;
pub const CLAP_PARAM_RESCAN_INFO: u32 = 1 << 2;

pub const CLAP_CORE_EVENT_SPACE_ID: u16 = 0;
pub const CLAP_EVENT_IS_LIVE: u32 = 1 << 0;
pub const CLAP_EVENT_PARAM_VALUE: u16 = 5;
pub const CLAP_EVENT_PARAM_GESTURE_BEGIN: u16 = 7;
pub const CLAP_EVENT_PARAM_GESTURE_END: u16 = 8;
pub const CLAP_PROCESS_ERROR: i32 = 0;

#[repr(C)]
#[derive(Clone, Copy)]
pub struct RawClapEventHeader {
    pub size: u32,
    pub time: u32,
    pub space_id: u16,
    pub type_: u16,
    pub flags: u32,
}

#[repr(C)]
#[derive(Clone, Copy)]
pub struct RawClapEventParamValue {
    pub header: RawClapEventHeader,
    pub param_id: u32,
    pub cookie: *mut c_void,
    pub note_id: i32,
    pub port_index: i16,
    pub channel: i16,
    pub key: i16,
    pub value: f64,
}

#[repr(C)]
#[derive(Clone, Copy)]
pub struct RawClapEventParamGesture {
    pub header: RawClapEventHeader,
    pub param_id: u32,
}

#[repr(C)]
pub struct RawClapInputEvents {
    pub ctx: *mut c_void,
    pub size: Option<unsafe extern "C" fn(*const RawClapInputEvents) -> u32>,
    pub get:
        Option<unsafe extern "C" fn(*const RawClapInputEvents, u32) -> *const RawClapEventHeader>,
}

#[repr(C)]
pub struct RawClapOutputEvents {
    pub ctx: *mut c_void,
    pub try_push:
        Option<unsafe extern "C" fn(*const RawClapOutputEvents, *const RawClapEventHeader) -> bool>,
}

#[repr(C)]
pub struct RawClapProcess {
    pub steady_time: i64,
    pub frames_count: u32,
    pub transport: *const c_void,
    pub audio_inputs: *const c_void,
    pub audio_outputs: *mut c_void,
    pub audio_inputs_count: u32,
    pub audio_outputs_count: u32,
    pub in_events: *const RawClapInputEvents,
    pub out_events: *const RawClapOutputEvents,
}

#[repr(C)]
pub struct RawClapParamInfo {
    pub id: u32,
    pub flags: u32,
    pub cookie: *mut c_void,
    pub name: [c_char; CLAP_NAME_SIZE],
    pub module: [c_char; CLAP_PATH_SIZE],
    pub min_value: f64,
    pub max_value: f64,
    pub default_value: f64,
}

#[repr(C)]
#[derive(Clone, Copy)]
pub struct RawClapPluginParams {
    pub count: Option<unsafe extern "C" fn(*const clap_plugin) -> u32>,
    pub get_info:
        Option<unsafe extern "C" fn(*const clap_plugin, u32, *mut RawClapParamInfo) -> bool>,
    pub get_value: Option<unsafe extern "C" fn(*const clap_plugin, u32, *mut f64) -> bool>,
    pub value_to_text:
        Option<unsafe extern "C" fn(*const clap_plugin, u32, f64, *mut c_char, u32) -> bool>,
    pub text_to_value:
        Option<unsafe extern "C" fn(*const clap_plugin, u32, *const c_char, *mut f64) -> bool>,
    pub flush: Option<
        unsafe extern "C" fn(
            *const clap_plugin,
            *const RawClapInputEvents,
            *const RawClapOutputEvents,
        ),
    >,
}

#[repr(C)]
#[derive(Clone, Copy)]
struct RawClapIStream {
    ctx: *mut c_void,
    read: Option<unsafe extern "C" fn(*const RawClapIStream, *mut c_void, u64) -> i64>,
}

struct BoundedIStreamCtx {
    inner: *const RawClapIStream,
    header: [u8; 8],
    header_pos: usize,
    payload_remaining: u64,
}

unsafe extern "C" fn bounded_istream_read(
    stream: *const RawClapIStream,
    buf: *mut c_void,
    size: u64,
) -> i64 {
    ffi_guard(-1, || {
        if stream.is_null() || buf.is_null() {
            return -1;
        }
        if size == 0 {
            return 0;
        }
        let ctx = unsafe { &mut *((*stream).ctx as *mut BoundedIStreamCtx) };
        if ctx.header_pos < ctx.header.len() {
            let avail = ctx.header.len() - ctx.header_pos;
            let to_copy = avail.min(size as usize);
            unsafe {
                std::ptr::copy_nonoverlapping(
                    ctx.header.as_ptr().add(ctx.header_pos),
                    buf as *mut u8,
                    to_copy,
                );
            }
            ctx.header_pos += to_copy;
            return to_copy as i64;
        }
        if ctx.payload_remaining == 0 {
            return 0;
        }
        let allowed = size.min(ctx.payload_remaining);
        let Some(inner_read) = (unsafe { (*ctx.inner).read }) else {
            return -1;
        };
        let n = unsafe { inner_read(ctx.inner, buf, allowed) };
        if n <= 0 {
            return n;
        }
        let got = (n as u64).min(allowed);
        ctx.payload_remaining = ctx.payload_remaining.saturating_sub(got);
        got as i64
    })
}

unsafe fn read_exact_clap_istream(stream: *const RawClapIStream, out: &mut [u8]) -> bool {
    if stream.is_null() {
        return false;
    }
    let Some(read_fn) = (unsafe { (*stream).read }) else {
        return false;
    };
    let mut pos = 0usize;
    while pos < out.len() {
        let remaining = (out.len() - pos) as u64;
        let n = unsafe { read_fn(stream, out.as_mut_ptr().add(pos) as *mut c_void, remaining) };
        if n <= 0 {
            return false;
        }
        let got = (n as usize).min(out.len() - pos);
        pos += got;
    }
    true
}

#[repr(C)]
#[derive(Clone, Copy)]
struct RawClapPluginState {
    save: Option<unsafe extern "C" fn(*const clap_plugin, *const c_void) -> bool>,
    load: Option<unsafe extern "C" fn(*const clap_plugin, *const c_void) -> bool>,
}

#[repr(C)]
struct RawClapHostParams {
    rescan: Option<unsafe extern "C" fn(*const clap_host, u32)>,
    clear: Option<unsafe extern "C" fn(*const clap_host, u32, u32)>,
    request_flush: Option<unsafe extern "C" fn(*const clap_host)>,
}

/// Outer CLAP instance struct with `clap_plugin` at offset 0 (`#[repr(C)]`) so every wrapped
/// CLAP callback resolves its instance state in O(1) with ZERO mutexes and ZERO heap allocations.
#[repr(C)]
struct BridgeClapInstance {
    plugin: clap_plugin,
    inner_plugin: *const clap_plugin,
    host: *const clap_host,
    inner_state: AtomicPtr<RawClapPluginState>,
    inner_params: AtomicPtr<RawClapPluginParams>,
    state_vtable: RawClapPluginState,
    params_vtable: RawClapPluginParams,
    initialized: AtomicBool,
    active: AtomicBool,
    values_rescan_pending: AtomicBool,
    shared: Option<Arc<BridgeHostShared>>,
}

#[derive(Clone, Copy)]
struct SendClapHost(*const clap_host);
// SAFETY: `clap_host.request_callback(host)` is guaranteed `[thread-safe]` by the CLAP C spec.
unsafe impl Send for SendClapHost {}
unsafe impl Sync for SendClapHost {}

impl SendClapHost {
    unsafe fn request_callback(self) {
        let h = self.0;
        if !h.is_null()
            && let Some(req_cb) = unsafe { (*h).request_callback }
        {
            unsafe { req_cb(h) };
        }
    }
}

/// Copies `src` into a fixed-size CLAP UTF-8 C-string buffer, stripping embedded NULs and
/// truncating cleanly on a UTF-8 scalar boundary with guaranteed trailing NUL termination.
pub fn copy_str_to_clap_name(dest: &mut [c_char; CLAP_NAME_SIZE], src: &str) {
    let max_bytes = dest.len() - 1;
    let mut written = 0usize;
    for ch in src.chars() {
        if ch == '\0' {
            continue;
        }
        let mut buf = [0u8; 4];
        let encoded = ch.encode_utf8(&mut buf).as_bytes();
        if written + encoded.len() > max_bytes {
            break;
        }
        for &b in encoded {
            dest[written] = b as c_char;
            written += 1;
        }
    }
    dest[written] = 0;
}

unsafe extern "C" fn single_event_size(_list: *const RawClapInputEvents) -> u32 {
    1
}

unsafe extern "C" fn single_event_get(
    list: *const RawClapInputEvents,
    index: u32,
) -> *const RawClapEventHeader {
    ffi_guard(std::ptr::null(), || {
        if list.is_null() || index != 0 {
            std::ptr::null()
        } else {
            unsafe { (*list).ctx as *const RawClapEventHeader }
        }
    })
}

/// Flushes a single normalized `[0.0, 1.0]` parameter value into `nih_plug`'s `FloatParam` via
/// its native RT-safe `clap.params.flush` entrypoint (zero locks, zero allocations).
///
/// SAFETY: Must only be called on the audio thread while active, or on the main thread when
/// deactivated (per the CLAP `clap_plugin_params::flush` threading contract).
unsafe fn sync_inner_float_param(inst: &BridgeClapInstance, slot: usize, normalized: f32) {
    if slot >= SLOT_COUNT {
        return;
    }
    let params_ptr = inst.inner_params.load(Ordering::Acquire);
    if params_ptr.is_null() {
        return;
    }
    let Some(flush_fn) = (unsafe { (*params_ptr).flush }) else {
        return;
    };
    let clamped = sanitize_unit_f32(normalized);
    let mut ev = RawClapEventParamValue {
        header: RawClapEventHeader {
            size: mem::size_of::<RawClapEventParamValue>() as u32,
            time: 0,
            space_id: CLAP_CORE_EVENT_SPACE_ID,
            type_: CLAP_EVENT_PARAM_VALUE,
            flags: 0,
        },
        param_id: slot_clap_id(slot),
        cookie: std::ptr::null_mut(),
        note_id: -1,
        port_index: -1,
        channel: -1,
        key: -1,
        value: clamped as f64,
    };
    let in_list = RawClapInputEvents {
        ctx: &mut ev as *mut RawClapEventParamValue as *mut c_void,
        size: Some(single_event_size),
        get: Some(single_event_get),
    };
    unsafe {
        flush_fn(inst.inner_plugin, &in_list, std::ptr::null());
    }
    if let Some(shared) = &inst.shared {
        let actual = shared.params.host_slot_normalized(slot);
        shared.params.record_host_param_synced(slot, actual);
    }
}

/// Drains deferred state-load `FloatParam` syncs and queued `HostOutParamEvent`s, updating
/// `nih_plug`'s `FloatParam` and pushing live gesture/value events onto the host's
/// `clap_output_events` stream for DAW `Touch`/`Latch` recording.
unsafe fn drain_host_out_events(inst: &BridgeClapInstance, out_events: *const RawClapOutputEvents) {
    let Some(shared) = &inst.shared else {
        return;
    };
    for slot in 0..SLOT_COUNT {
        if shared.pending_state_sync_mask[slot].swap(false, Ordering::AcqRel) {
            let val = sanitize_unit_f32(shared.pending_state_sync_val[slot].load(Ordering::Acquire));
            unsafe {
                sync_inner_float_param(inst, slot, val);
            }
        }
    }
    let Ok(mut rx) = shared.host_out_rx.try_lock() else {
        return;
    };
    let try_push = if out_events.is_null() {
        None
    } else {
        unsafe { (*out_events).try_push }
    };

    for _ in 0..RT_QUEUE_CAPACITY {
        let Ok(ev) = rx.pop() else {
            break;
        };
        match ev {
            HostOutParamEvent::BeginGesture { slot } => {
                let idx = slot as usize;
                if idx < SLOT_COUNT
                    && let Some(push) = try_push
                {
                    let raw = RawClapEventParamGesture {
                        header: RawClapEventHeader {
                            size: mem::size_of::<RawClapEventParamGesture>() as u32,
                            time: 0,
                            space_id: CLAP_CORE_EVENT_SPACE_ID,
                            type_: CLAP_EVENT_PARAM_GESTURE_BEGIN,
                            flags: CLAP_EVENT_IS_LIVE,
                        },
                        param_id: slot_clap_id(idx),
                    };
                    unsafe {
                        let _ = push(out_events, &raw.header);
                    }
                }
            }
            HostOutParamEvent::SetValue { slot, normalized } => {
                let idx = slot as usize;
                if idx < SLOT_COUNT {
                    let clamped = sanitize_unit_f32(normalized);
                    unsafe {
                        sync_inner_float_param(inst, idx, clamped);
                    }
                    if let Some(push) = try_push {
                        let raw = RawClapEventParamValue {
                            header: RawClapEventHeader {
                                size: mem::size_of::<RawClapEventParamValue>() as u32,
                                time: 0,
                                space_id: CLAP_CORE_EVENT_SPACE_ID,
                                type_: CLAP_EVENT_PARAM_VALUE,
                                flags: CLAP_EVENT_IS_LIVE,
                            },
                            param_id: slot_clap_id(idx),
                            cookie: std::ptr::null_mut(),
                            note_id: -1,
                            port_index: -1,
                            channel: -1,
                            key: -1,
                            value: clamped as f64,
                        };
                        unsafe {
                            let _ = push(out_events, &raw.header);
                        }
                    }
                }
            }
            HostOutParamEvent::EndGesture { slot } => {
                let idx = slot as usize;
                if idx < SLOT_COUNT
                    && let Some(push) = try_push
                {
                    let raw = RawClapEventParamGesture {
                        header: RawClapEventHeader {
                            size: mem::size_of::<RawClapEventParamGesture>() as u32,
                            time: 0,
                            space_id: CLAP_CORE_EVENT_SPACE_ID,
                            type_: CLAP_EVENT_PARAM_GESTURE_END,
                            flags: CLAP_EVENT_IS_LIVE,
                        },
                        param_id: slot_clap_id(idx),
                    };
                    unsafe {
                        let _ = push(out_events, &raw.header);
                    }
                }
            }
        }
    }
}

unsafe fn trigger_host_param_rescan(host: *const clap_host, flags: u32) {
    if host.is_null() || flags == 0 {
        return;
    }
    unsafe {
        if let Some(get_ext) = (*host).get_extension {
            let params_ptr =
                get_ext(host, CLAP_EXT_PARAMS_C.as_ptr()) as *const RawClapHostParams;
            if !params_ptr.is_null()
                && let Some(rescan) = (*params_ptr).rescan
            {
                rescan(host, flags);
            }
        }
    }
}

#[inline]
unsafe fn instance_ref<'a>(plugin: *const clap_plugin) -> Option<&'a BridgeClapInstance> {
    if plugin.is_null() {
        None
    } else {
        Some(unsafe { &*(plugin as *const BridgeClapInstance) })
    }
}

unsafe extern "C" fn wrapped_state_save(plugin: *const clap_plugin, stream: *const c_void) -> bool {
    ffi_guard(false, || {
        let Some(inst) = (unsafe { instance_ref(plugin) }) else {
            return false;
        };
        if stream.is_null() {
            return false;
        }
        let state_ptr = inst.inner_state.load(Ordering::Acquire);
        if state_ptr.is_null() {
            return false;
        }
        unsafe {
            match (*state_ptr).save {
                Some(save) => save(inst.inner_plugin, stream),
                None => false,
            }
        }
    })
}

unsafe extern "C" fn wrapped_state_load(plugin: *const clap_plugin, stream: *const c_void) -> bool {
    ffi_guard(false, || {
        let Some(inst) = (unsafe { instance_ref(plugin) }) else {
            return false;
        };
        if stream.is_null() {
            return false;
        }
        let state_ptr = inst.inner_state.load(Ordering::Acquire);
        if state_ptr.is_null() {
            return false;
        }
        let Some(load) = (unsafe { (*state_ptr).load }) else {
            return false;
        };

        // Pre-validate the 8-byte little-endian length prefix before `nih_plug` allocates
        // `Vec::with_capacity(length)`, capping total state bytes at `MAX_CLAP_STATE_BYTES`.
        let raw_stream = stream as *const RawClapIStream;
        let mut header = [0u8; 8];
        if !unsafe { read_exact_clap_istream(raw_stream, &mut header) } {
            return false;
        }
        let declared_len = u64::from_le_bytes(header);
        if declared_len > MAX_CLAP_STATE_BYTES {
            return false;
        }
        let mut ctx = BoundedIStreamCtx {
            inner: raw_stream,
            header,
            header_pos: 0,
            payload_remaining: declared_len,
        };
        let bounded = RawClapIStream {
            ctx: &mut ctx as *mut BoundedIStreamCtx as *mut c_void,
            read: Some(bounded_istream_read),
        };
        let ok = unsafe { load(inst.inner_plugin, &bounded as *const RawClapIStream as *const c_void) };
        if ok {
            // Synchronize persisted `chunk.slot_values` <-> `FloatParam` + `live_norm` so project
            // recall never diverges between DAW automation lanes and hardware snapshot state.
            // Never call `inner_params.flush` on `[main-thread]` while active (CLAP contract +
            // avoids colliding with `nih_plug::Wrapper::process`'s `input_events.borrow_mut()`).
            if let Some(shared) = &inst.shared {
                let snap = shared.params.chunk.snapshot();
                let is_active = inst.active.load(Ordering::Acquire);
                for slot in 0..SLOT_COUNT {
                    if let Some(&saved_norm) = snap.slot_values.get(&(slot as u16)) {
                        let clamped = sanitize_unit_f32(saved_norm);
                        shared.params.set_slot_normalized_atomic(slot, clamped);
                        if is_active {
                            shared.pending_state_sync_val[slot].store(clamped, Ordering::Release);
                            shared.pending_state_sync_mask[slot].store(true, Ordering::Release);
                        } else {
                            unsafe {
                                sync_inner_float_param(inst, slot, clamped);
                            }
                        }
                    } else {
                        let host_norm = shared.params.host_slot_normalized(slot);
                        shared.params.set_slot_normalized_atomic(slot, host_norm);
                        shared.params.record_host_param_synced(slot, host_norm);
                    }
                }
                shared.params.chunk.mark_state_sync_needed();
            }

            if inst.initialized.load(Ordering::Acquire) {
                let mut flags = CLAP_PARAM_RESCAN_VALUES;
                if let Some(shared) = &inst.shared
                    && shared.params.chunk.take_info_rescan_needed()
                {
                    flags |= CLAP_PARAM_RESCAN_INFO;
                }
                unsafe { trigger_host_param_rescan(inst.host, flags) };
            } else {
                // Keep `info_rescan_needed` intact (do NOT consume it) until post-init `on_main_thread`.
                inst.values_rescan_pending.store(true, Ordering::Release);
                unsafe {
                    if !inst.host.is_null()
                        && let Some(req_cb) = (*inst.host).request_callback
                    {
                        req_cb(inst.host);
                    }
                }
            }
        }
        ok
    })
}

unsafe extern "C" fn wrapped_params_count(plugin: *const clap_plugin) -> u32 {
    ffi_guard(0, || {
        let Some(inst) = (unsafe { instance_ref(plugin) }) else {
            return 0;
        };
        let params_ptr = inst.inner_params.load(Ordering::Acquire);
        if params_ptr.is_null() {
            return 0;
        }
        unsafe {
            match (*params_ptr).count {
                Some(f) => f(inst.inner_plugin),
                None => 0,
            }
        }
    })
}

unsafe extern "C" fn wrapped_params_get_info(
    plugin: *const clap_plugin,
    param_index: u32,
    param_info: *mut RawClapParamInfo,
) -> bool {
    ffi_guard(false, || {
        let Some(inst) = (unsafe { instance_ref(plugin) }) else {
            return false;
        };
        if param_info.is_null() || (param_index as usize) >= SLOT_COUNT {
            return false;
        }
        let params_ptr = inst.inner_params.load(Ordering::Acquire);
        if params_ptr.is_null() {
            return false;
        }
        let ok = unsafe {
            match (*params_ptr).get_info {
                Some(f) => f(inst.inner_plugin, param_index, param_info),
                None => false,
            }
        };
        if ok
            && let Some(shared) = &inst.shared
            && let Some(label) = shared.params.chunk.slot_label(param_index as usize)
            && !label.is_empty()
        {
            unsafe {
                copy_str_to_clap_name(&mut (*param_info).name, &label);
            }
        }
        ok
    })
}

unsafe extern "C" fn wrapped_params_get_value(
    plugin: *const clap_plugin,
    param_id: u32,
    out_value: *mut f64,
) -> bool {
    ffi_guard(false, || {
        let Some(inst) = (unsafe { instance_ref(plugin) }) else {
            return false;
        };
        if out_value.is_null() {
            return false;
        }
        let params_ptr = inst.inner_params.load(Ordering::Acquire);
        if params_ptr.is_null() {
            return false;
        }
        unsafe {
            match (*params_ptr).get_value {
                Some(f) => f(inst.inner_plugin, param_id, out_value),
                None => false,
            }
        }
    })
}

unsafe extern "C" fn wrapped_params_value_to_text(
    plugin: *const clap_plugin,
    param_id: u32,
    value: f64,
    out_buf: *mut c_char,
    out_cap: u32,
) -> bool {
    ffi_guard(false, || {
        let Some(inst) = (unsafe { instance_ref(plugin) }) else {
            return false;
        };
        if out_buf.is_null() || out_cap == 0 {
            return false;
        }
        let params_ptr = inst.inner_params.load(Ordering::Acquire);
        if params_ptr.is_null() {
            return false;
        }
        unsafe {
            match (*params_ptr).value_to_text {
                Some(f) => f(inst.inner_plugin, param_id, value, out_buf, out_cap),
                None => false,
            }
        }
    })
}

unsafe extern "C" fn wrapped_params_text_to_value(
    plugin: *const clap_plugin,
    param_id: u32,
    text: *const c_char,
    out_value: *mut f64,
) -> bool {
    ffi_guard(false, || {
        let Some(inst) = (unsafe { instance_ref(plugin) }) else {
            return false;
        };
        if text.is_null() || out_value.is_null() {
            return false;
        }
        let params_ptr = inst.inner_params.load(Ordering::Acquire);
        if params_ptr.is_null() {
            return false;
        }
        unsafe {
            match (*params_ptr).text_to_value {
                Some(f) => f(inst.inner_plugin, param_id, text, out_value),
                None => false,
            }
        }
    })
}

unsafe extern "C" fn wrapped_params_flush(
    plugin: *const clap_plugin,
    in_events: *const RawClapInputEvents,
    out_events: *const RawClapOutputEvents,
) {
    ffi_guard((), || {
        let Some(inst) = (unsafe { instance_ref(plugin) }) else {
            return;
        };
        let params_ptr = inst.inner_params.load(Ordering::Acquire);
        if !params_ptr.is_null()
            && let Some(flush) = unsafe { (*params_ptr).flush }
        {
            unsafe {
                flush(inst.inner_plugin, in_events, out_events);
            }
        }
        unsafe {
            drain_host_out_events(inst, out_events);
        }
    });
}

unsafe extern "C" fn wrapped_activate(
    plugin: *const clap_plugin,
    sample_rate: f64,
    min_frames_count: u32,
    max_frames_count: u32,
) -> bool {
    ffi_guard(false, || {
        let Some(inst) = (unsafe { instance_ref(plugin) }) else {
            return false;
        };
        let ok = unsafe {
            match (*inst.inner_plugin).activate {
                Some(f) => f(inst.inner_plugin, sample_rate, min_frames_count, max_frames_count),
                None => false,
            }
        };
        if ok {
            inst.active.store(true, Ordering::Release);
        }
        ok
    })
}

unsafe extern "C" fn wrapped_deactivate(plugin: *const clap_plugin) {
    ffi_guard((), || {
        let Some(inst) = (unsafe { instance_ref(plugin) }) else {
            return;
        };
        inst.active.store(false, Ordering::Release);
        unsafe {
            if let Some(f) = (*inst.inner_plugin).deactivate {
                f(inst.inner_plugin);
            }
        }
    });
}

unsafe extern "C" fn wrapped_process<Proc>(
    plugin: *const clap_plugin,
    process: *const Proc,
) -> i32 {
    ffi_guard(CLAP_PROCESS_ERROR, || {
        let Some(inst) = (unsafe { instance_ref(plugin) }) else {
            return CLAP_PROCESS_ERROR;
        };
        if process.is_null() {
            return CLAP_PROCESS_ERROR;
        }
        let status = match unsafe { (*inst.inner_plugin).process } {
            Some(proc_fn) => unsafe { proc_fn(inst.inner_plugin, process as *const _) },
            None => return CLAP_PROCESS_ERROR,
        };
        let raw_proc = process as *const RawClapProcess;
        unsafe {
            drain_host_out_events(inst, (*raw_proc).out_events);
        }
        status
    })
}

unsafe extern "C" fn wrapped_init(plugin: *const clap_plugin) -> bool {
    ffi_guard(false, || {
        let Some(inst) = (unsafe { instance_ref(plugin) }) else {
            return false;
        };
        let ok = unsafe {
            match (*inst.inner_plugin).init {
                Some(f) => f(inst.inner_plugin),
                None => false,
            }
        };
        if ok {
            inst.initialized.store(true, Ordering::Release);
            let need_cb = inst.values_rescan_pending.load(Ordering::Acquire)
                || inst
                    .shared
                    .as_ref()
                    .is_some_and(|s| s.params.chunk.has_info_rescan_needed());
            if need_cb {
                unsafe {
                    if !inst.host.is_null()
                        && let Some(req_cb) = (*inst.host).request_callback
                    {
                        req_cb(inst.host);
                    }
                }
            }
        }
        ok
    })
}

unsafe extern "C" fn wrapped_destroy(plugin: *const clap_plugin) {
    ffi_guard((), || {
        if plugin.is_null() {
            return;
        }
        unsafe {
            let inst = Box::from_raw(plugin as *mut BridgeClapInstance);
            inst.active.store(false, Ordering::Release);
            if let Some(shared) = &inst.shared {
                shared.params.chunk.set_host_waker(None);
            }
            if !inst.inner_plugin.is_null()
                && let Some(destroy) = (*inst.inner_plugin).destroy
            {
                // `nih_plug`'s `Wrapper::destroy` reclaims the single `Arc` from `Arc::into_raw`.
                destroy(inst.inner_plugin);
            }
        }
    });
}

unsafe extern "C" fn wrapped_get_extension(
    plugin: *const clap_plugin,
    id: *const c_char,
) -> *const c_void {
    ffi_guard(std::ptr::null(), || {
        let Some(inst) = (unsafe { instance_ref(plugin) }) else {
            return std::ptr::null();
        };
        if id.is_null() {
            return std::ptr::null();
        }
        unsafe {
            let inner_get = match (*inst.inner_plugin).get_extension {
                Some(f) => f,
                None => return std::ptr::null(),
            };
            let ext = inner_get(inst.inner_plugin, id);
            if ext.is_null() {
                return std::ptr::null();
            }
            let ext_id = CStr::from_ptr(id);
            if ext_id == CLAP_EXT_STATE_C {
                inst.inner_state
                    .store(ext as *mut RawClapPluginState, Ordering::Release);
                return &inst.state_vtable as *const RawClapPluginState as *const c_void;
            }
            if ext_id == CLAP_EXT_PARAMS_C {
                inst.inner_params
                    .store(ext as *mut RawClapPluginParams, Ordering::Release);
                return &inst.params_vtable as *const RawClapPluginParams as *const c_void;
            }
            ext
        }
    })
}

unsafe extern "C" fn wrapped_on_main_thread(plugin: *const clap_plugin) {
    ffi_guard((), || {
        let Some(inst) = (unsafe { instance_ref(plugin) }) else {
            return;
        };
        unsafe {
            if let Some(f) = (*inst.inner_plugin).on_main_thread {
                f(inst.inner_plugin);
            }
        }
        if !inst.initialized.load(Ordering::Acquire) {
            return;
        }
        let mut flags = 0u32;
        if inst.values_rescan_pending.swap(false, Ordering::AcqRel) {
            flags |= CLAP_PARAM_RESCAN_VALUES;
        }
        if let Some(shared) = &inst.shared
            && shared.params.chunk.take_info_rescan_needed()
        {
            flags |= CLAP_PARAM_RESCAN_INFO;
        }
        if flags != 0 {
            unsafe { trigger_host_param_rescan(inst.host, flags) };
        }
    });
}

mod clap_export {
    use super::*;

    const CLAP_PLUGIN_FACTORY: clap_plugin_factory = clap_plugin_factory {
        get_plugin_count: Some(get_plugin_count),
        get_plugin_descriptor: Some(get_plugin_descriptor),
        create_plugin: Some(create_plugin),
    };

    static DESCRIPTOR: OnceLock<PluginDescriptor> = OnceLock::new();

    fn descriptor() -> &'static PluginDescriptor {
        DESCRIPTOR.get_or_init(PluginDescriptor::for_plugin::<PatchScreenBridge>)
    }

    struct CaptureClapCreateGuard;
    impl CaptureClapCreateGuard {
        fn enter() -> Self {
            CAPTURING_CLAP_CREATE.with(|c| c.set(true));
            Self
        }
    }
    impl Drop for CaptureClapCreateGuard {
        fn drop(&mut self) {
            CAPTURING_CLAP_CREATE.with(|c| c.set(false));
        }
    }

    unsafe extern "C" fn get_plugin_count(_factory: *const clap_plugin_factory) -> u32 {
        ffi_guard(0, || 1)
    }

    unsafe extern "C" fn get_plugin_descriptor(
        _factory: *const clap_plugin_factory,
        index: u32,
    ) -> *const clap_plugin_descriptor {
        ffi_guard(std::ptr::null(), || {
            if index == 0 {
                descriptor().clap_plugin_descriptor()
            } else {
                std::ptr::null()
            }
        })
    }

    unsafe extern "C" fn create_plugin(
        _factory: *const clap_plugin_factory,
        host: *const clap_host,
        plugin_id: *const c_char,
    ) -> *const clap_plugin {
        ffi_guard(std::ptr::null(), || {
            if plugin_id.is_null() || host.is_null() {
                return std::ptr::null();
            }
            unsafe {
                if CStr::from_ptr(plugin_id) != descriptor().clap_id() {
                    return std::ptr::null();
                }

                let inner_plugin = {
                    let _capture_guard = CaptureClapCreateGuard::enter();
                    // SAFETY: Transfer the single `Arc` ownership to `inner_plugin.destroy()`.
                    (*Arc::into_raw(Wrapper::<PatchScreenBridge>::new(host)))
                        .clap_plugin
                        .as_ptr() as *const clap_plugin
                };
                let shared = CAPTURED_HOST_SHARED.with(|slot| slot.borrow_mut().take());

                let (pre_state, pre_params) = match (*inner_plugin).get_extension {
                    Some(get_ext) => (
                        get_ext(inner_plugin, CLAP_EXT_STATE_C.as_ptr()) as *mut RawClapPluginState,
                        get_ext(inner_plugin, CLAP_EXT_PARAMS_C.as_ptr()) as *mut RawClapPluginParams,
                    ),
                    None => (std::ptr::null_mut(), std::ptr::null_mut()),
                };

                if let Some(ref s) = shared {
                    let send_host = SendClapHost(host);
                    s.params.chunk.set_host_waker(Some(Arc::new(move || {
                        send_host.request_callback();
                    })));
                }

                let mut public = *inner_plugin;
                public.init = Some(wrapped_init);
                public.destroy = Some(wrapped_destroy);
                public.activate = Some(wrapped_activate);
                public.deactivate = Some(wrapped_deactivate);
                public.process = Some(wrapped_process);
                public.get_extension = Some(wrapped_get_extension);
                public.on_main_thread = Some(wrapped_on_main_thread);

                let instance = Box::new(BridgeClapInstance {
                    plugin: public,
                    inner_plugin,
                    host,
                    inner_state: AtomicPtr::new(pre_state),
                    inner_params: AtomicPtr::new(pre_params),
                    state_vtable: RawClapPluginState {
                        save: Some(wrapped_state_save),
                        load: Some(wrapped_state_load),
                    },
                    params_vtable: RawClapPluginParams {
                        count: Some(wrapped_params_count),
                        get_info: Some(wrapped_params_get_info),
                        get_value: Some(wrapped_params_get_value),
                        value_to_text: Some(wrapped_params_value_to_text),
                        text_to_value: Some(wrapped_params_text_to_value),
                        flush: Some(wrapped_params_flush),
                    },
                    initialized: AtomicBool::new(false),
                    active: AtomicBool::new(false),
                    values_rescan_pending: AtomicBool::new(false),
                    shared,
                });

                // `plugin` is field 0 of `#[repr(C)] BridgeClapInstance`.
                Box::into_raw(instance) as *const clap_plugin
            }
        })
    }

    pub extern "C" fn init(_plugin_path: *const c_char) -> bool {
        ffi_guard(false, || true)
    }

    pub extern "C" fn deinit() {
        ffi_guard((), || {});
    }

    pub extern "C" fn get_factory(factory_id: *const c_char) -> *const c_void {
        ffi_guard(std::ptr::null(), || {
            if !factory_id.is_null()
                && unsafe { CStr::from_ptr(factory_id) } == CLAP_PLUGIN_FACTORY_ID
            {
                &CLAP_PLUGIN_FACTORY as *const _ as *const c_void
            } else {
                std::ptr::null()
            }
        })
    }
}

/// The CLAP plugin's entry point.
#[unsafe(no_mangle)]
#[used]
pub static clap_entry: clap_plugin_entry = clap_plugin_entry {
    clap_version: CLAP_VERSION,
    init: Some(clap_export::init),
    deinit: Some(clap_export::deinit),
    get_factory: Some(clap_export::get_factory),
};

clap_wrapper::export_vst3!();
clap_wrapper::export_auv2!();
