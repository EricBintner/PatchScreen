//! PatchScreen / SynthMod DAW Bridge plugin (CLAP -> AUv2 `aufx` + VST3).
//!
//! Architecture invariants:
//! - Stereo (2-ch) 0-latency pass-through; NO `Vst3Plugin` impl (`nih_plug` `default-features = false`).
//! - Zero heap allocations, zero mutex locks, zero syscalls in `process()`.
//! - 128 static automation slots (32 canonical XL-7 macros + 96 `User Macro 1..96`).
//! - Persistent `synthmod.chunk/v1` JSON state triggering CLAP `CLAP_PARAM_RESCAN_VALUES` on load
//!   so Logic Pro's pre-init `RestoreState` refreshes the AU parameter cache.
//! - Lock-free `rtrb v0.4` SPSC queues + 1 dedicated synchronous `tungstenite` `std::thread`
//!   (NO `tokio` runtime inside Logic Pro `AUHostingService` or Reason).

pub mod params;
pub mod rt_queue;
pub mod state;
pub mod ws_thread;

use std::collections::HashMap;
use std::ffi::{c_char, c_void, CStr};
use std::sync::{Arc, Mutex, OnceLock};

use nih_plug::prelude::*;
use nih_plug::wrapper::clap::{
    clap_host, clap_plugin, clap_plugin_descriptor, clap_plugin_entry, clap_plugin_factory,
    PluginDescriptor, Wrapper, CLAP_PLUGIN_FACTORY_ID, CLAP_VERSION,
};

use crate::params::{SynthModParams, SLOT_COUNT};
use crate::rt_queue::{
    normalized_to_raw, AudioToWsEvent, RtQueuePair, SlotMappingTable, WsToAudioEvent,
    RT_QUEUE_CAPACITY,
};
use crate::state::{new_default_chunk, BridgeChunkField, PluginChunkV1};
use crate::ws_thread::{BridgeWsConfig, WsThreadHandle};

/// Number of unchanged audio blocks before an auto-started parameter gesture releases its Hub lease.
pub const GESTURE_RELEASE_BLOCKS: u16 = 8;

pub struct SynthModBridge {
    params: Arc<SynthModParams>,
    mappings: Arc<SlotMappingTable>,
    audio_tx: rtrb::Producer<AudioToWsEvent>,
    ws_rx: rtrb::Consumer<WsToAudioEvent>,
    _ws_thread: WsThreadHandle,
    last_host_norm: [f32; SLOT_COUNT],
    last_sent_norm: [f32; SLOT_COUNT],
    active_gestures: [bool; SLOT_COUNT],
    gesture_idle_blocks: [u16; SLOT_COUNT],
    inbound_events_processed: u64,
    last_transport_playing: bool,
    last_transport_bpm_bits: u64,
    last_transport_has_bpm: bool,
    last_chunk_generation: u64,
}

impl Default for SynthModBridge {
    fn default() -> Self {
        Self::with_ws_config(BridgeWsConfig::default(), new_default_chunk())
    }
}

impl SynthModBridge {
    /// Constructs a bridge instance with explicit WS config and initial chunk state.
    pub fn with_ws_config(config: BridgeWsConfig, initial_chunk: PluginChunkV1) -> Self {
        let chunk = Arc::new(BridgeChunkField::new(initial_chunk));
        let params = Arc::new(SynthModParams::new(Arc::clone(&chunk)));
        let mappings = Arc::new(SlotMappingTable::new());
        let queues = RtQueuePair::new(RT_QUEUE_CAPACITY);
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
            _ws_thread: ws_thread,
            last_host_norm,
            last_sent_norm,
            active_gestures: [false; SLOT_COUNT],
            gesture_idle_blocks: [0; SLOT_COUNT],
            inbound_events_processed: 0,
            last_transport_playing: false,
            last_transport_bpm_bits: 0,
            last_transport_has_bpm: false,
            last_chunk_generation,
        }
    }

    #[inline]
    pub fn synth_params(&self) -> &Arc<SynthModParams> {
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
            self.active_gestures[slot] = true;
            self.gesture_idle_blocks[slot] = 0;
            let target = self.mappings.get(slot);
            if target.mapped {
                let _ = self.audio_tx.push(AudioToWsEvent::GestureBegin {
                    slot: slot as u16,
                    part: target.part,
                });
            }
        }
    }

    /// Wait-free explicit parameter gesture end from the DAW audio/control thread.
    #[inline]
    pub fn end_gesture(&mut self, slot: usize) {
        if slot >= SLOT_COUNT {
            return;
        }
        if self.active_gestures[slot] {
            self.active_gestures[slot] = false;
            self.gesture_idle_blocks[slot] = 0;
            let norm = self.params.slot_normalized(slot);
            let target = self.mappings.get(slot);
            if target.mapped {
                let raw_value = normalized_to_raw(norm, target.min, target.max);
                let _ = self.audio_tx.push(AudioToWsEvent::GestureEnd {
                    slot: slot as u16,
                    normalized: norm,
                    part: target.part,
                    raw_value,
                });
            }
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
        // 1. Drain inbound WS events (wait-free, zero allocations, zero locks).
        while let Ok(ev) = self.ws_rx.pop() {
            self.inbound_events_processed = self.inbound_events_processed.wrapping_add(1);
            match ev {
                WsToAudioEvent::RemoteParamValue {
                    slot, normalized, ..
                } => {
                    let idx = slot as usize;
                    if idx < SLOT_COUNT {
                        let clamped = normalized.clamp(0.0, 1.0);
                        self.params.set_slot_normalized_atomic(idx, clamped);
                        self.mappings.set_remote_norm(idx, clamped);
                        if !self.active_gestures[idx] {
                            self.last_sent_norm[idx] = clamped;
                        }
                    }
                }
                WsToAudioEvent::GestureBegin { slot } => {
                    let idx = slot as usize;
                    if idx < SLOT_COUNT {
                        self.params.set_remote_gesture_atomic(idx, true);
                        self.mappings.set_remote_gesture(idx, true);
                    }
                }
                WsToAudioEvent::GestureEnd { slot, normalized } => {
                    let idx = slot as usize;
                    if idx < SLOT_COUNT {
                        let clamped = normalized.clamp(0.0, 1.0);
                        self.params.set_remote_gesture_atomic(idx, false);
                        self.mappings.set_remote_gesture(idx, false);
                        self.params.set_slot_normalized_atomic(idx, clamped);
                        self.mappings.set_remote_norm(idx, clamped);
                        if !self.active_gestures[idx] {
                            self.last_sent_norm[idx] = clamped;
                        }
                    }
                }
                WsToAudioEvent::ConnectionState { connected } => {
                    self.mappings.set_connected(connected);
                }
            }
        }

        // 2. Detect chunk reloads (atomic Acquire load only, no mutex!).
        let chunk_gen = self.params.chunk.generation();
        if chunk_gen != self.last_chunk_generation {
            self.last_chunk_generation = chunk_gen;
            let _ = self
                .audio_tx
                .push(AudioToWsEvent::ChunkReloaded { generation: chunk_gen });
        }

        // 3. Forward transport state changes only.
        let has_bpm = tempo.is_some();
        let bpm_bits = tempo.unwrap_or(0.0).to_bits();
        if playing != self.last_transport_playing
            || has_bpm != self.last_transport_has_bpm
            || bpm_bits != self.last_transport_bpm_bits
        {
            self.last_transport_playing = playing;
            self.last_transport_has_bpm = has_bpm;
            self.last_transport_bpm_bits = bpm_bits;
            let _ = self.audio_tx.push(AudioToWsEvent::Transport {
                playing,
                bpm_bits,
                has_bpm,
            });
        }

        // 4. Sync host FloatParam automation & forward changed slots with GestureBegin/GestureEnd leases.
        for slot in 0..SLOT_COUNT {
            let host_norm = self.params.host_slot_normalized(slot);
            if (host_norm - self.last_host_norm[slot]).abs() > 1e-6 {
                self.last_host_norm[slot] = host_norm;
                self.params.set_slot_normalized_atomic(slot, host_norm);
            }

            let norm = self.params.slot_normalized(slot);
            if (norm - self.last_sent_norm[slot]).abs() > 1e-5 {
                let target = self.mappings.get(slot);
                if !self.active_gestures[slot] {
                    self.active_gestures[slot] = true;
                    if target.mapped {
                        let _ = self.audio_tx.push(AudioToWsEvent::GestureBegin {
                            slot: slot as u16,
                            part: target.part,
                        });
                    }
                }
                self.gesture_idle_blocks[slot] = 0;
                self.last_sent_norm[slot] = norm;
                let raw_value = normalized_to_raw(norm, target.min, target.max);
                let _ = self.audio_tx.push(AudioToWsEvent::ParamChange {
                    slot: slot as u16,
                    normalized: norm,
                    inst_slot: target.inst_slot,
                    part: target.part,
                    param_index: target.param_index,
                    raw_value,
                    signed: target.signed,
                    mapped: target.mapped,
                });
            } else if self.active_gestures[slot] {
                self.gesture_idle_blocks[slot] = self.gesture_idle_blocks[slot].saturating_add(1);
                if self.gesture_idle_blocks[slot] >= GESTURE_RELEASE_BLOCKS {
                    self.active_gestures[slot] = false;
                    self.gesture_idle_blocks[slot] = 0;
                    let target = self.mappings.get(slot);
                    if target.mapped {
                        let raw_value = normalized_to_raw(norm, target.min, target.max);
                        let _ = self.audio_tx.push(AudioToWsEvent::GestureEnd {
                            slot: slot as u16,
                            normalized: norm,
                            part: target.part,
                            raw_value,
                        });
                    }
                }
            }
        }
    }
}

impl Plugin for SynthModBridge {
    const NAME: &'static str = "SynthMod Bridge";
    const VENDOR: &'static str = "PatchScreen";
    const URL: &'static str = "https://github.com/patchscreen/synthmod";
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
        // Stereo 0-latency pass-through: leave audio samples untouched in place.
        ProcessStatus::Normal
    }
}

impl ClapPlugin for SynthModBridge {
    const CLAP_ID: &'static str = "com.patchscreen.synthmod-bridge";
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
// CLAP Entrypoint with `CLAP_PARAM_RESCAN_VALUES` Hook on State Load
// ---------------------------------------------------------------------------
// `nih_plug`'s `ext_state_load` calls `set_state_inner()` which emits
// `Task::ParameterValuesChanged` (editor-only) instead of `Task::RescanParamValues`
// (`clap_host_params->rescan(CLAP_PARAM_RESCAN_VALUES)`). We preserve `inner_plugin.plugin_data`
// verbatim (so EVERY CLAP extension — `params`, `audio-ports`, `latency`, `tail`, `render`,
// etc. — keeps exact native ABI and zero `process()` overhead!) and track only main-thread
// lifecycle hooks in `STATE_HOOKS` so every state load — including Logic Pro's pre-init
// `RestoreState` — triggers `CLAP_PARAM_RESCAN_VALUES`.

const CLAP_EXT_STATE_C: &CStr = c"clap.state";
const CLAP_EXT_PARAMS_C: &CStr = c"clap.params";
pub const CLAP_PARAM_RESCAN_VALUES: u32 = 1 << 0;

#[repr(C)]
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

#[derive(Clone, Copy)]
struct StateHookEntry {
    inner_plugin: *const clap_plugin,
    host: *const clap_host,
    inner_state: *const RawClapPluginState,
    initialized: bool,
    rescan_pending: bool,
}

// SAFETY: Accessed only on CLAP main thread under `Mutex`.
unsafe impl Send for StateHookEntry {}

static STATE_HOOKS: OnceLock<Mutex<HashMap<usize, StateHookEntry>>> = OnceLock::new();

fn state_hooks() -> &'static Mutex<HashMap<usize, StateHookEntry>> {
    STATE_HOOKS.get_or_init(|| Mutex::new(HashMap::new()))
}

static WRAPPED_STATE_VTABLE: RawClapPluginState = RawClapPluginState {
    save: Some(wrapped_state_save),
    load: Some(wrapped_state_load),
};

unsafe fn trigger_host_param_rescan(host: *const clap_host) {
    if host.is_null() {
        return;
    }
    unsafe {
        if let Some(get_ext) = (*host).get_extension {
            let params_ptr =
                get_ext(host, CLAP_EXT_PARAMS_C.as_ptr()) as *const RawClapHostParams;
            if !params_ptr.is_null()
                && let Some(rescan) = (*params_ptr).rescan
            {
                rescan(host, CLAP_PARAM_RESCAN_VALUES);
            }
        }
    }
}

unsafe fn plugin_key(plugin: *const clap_plugin) -> usize {
    unsafe { (*plugin).plugin_data as usize }
}

unsafe extern "C" fn wrapped_state_save(plugin: *const clap_plugin, stream: *const c_void) -> bool {
    if plugin.is_null() {
        return false;
    }
    let key = unsafe { plugin_key(plugin) };
    let entry = state_hooks().lock().unwrap().get(&key).copied();
    let Some(entry) = entry else {
        return false;
    };
    if entry.inner_state.is_null() {
        return false;
    }
    unsafe {
        match (*entry.inner_state).save {
            Some(save) => save(entry.inner_plugin, stream),
            None => false,
        }
    }
}

unsafe extern "C" fn wrapped_state_load(plugin: *const clap_plugin, stream: *const c_void) -> bool {
    if plugin.is_null() {
        return false;
    }
    let key = unsafe { plugin_key(plugin) };
    let entry = state_hooks().lock().unwrap().get(&key).copied();
    let Some(entry) = entry else {
        return false;
    };
    if entry.inner_state.is_null() {
        return false;
    }
    let ok = unsafe {
        match (*entry.inner_state).load {
            Some(load) => load(entry.inner_plugin, stream),
            None => false,
        }
    };
    if ok {
        if entry.initialized {
            unsafe { trigger_host_param_rescan(entry.host) };
        } else {
            // Pre-init `RestoreState` (Logic Pro): defer rescan until `on_main_thread` after init.
            if let Some(e) = state_hooks().lock().unwrap().get_mut(&key) {
                e.rescan_pending = true;
            }
            unsafe {
                if !entry.host.is_null()
                    && let Some(req_cb) = (*entry.host).request_callback
                {
                    req_cb(entry.host);
                }
            }
        }
    }
    ok
}

unsafe extern "C" fn wrapped_init(plugin: *const clap_plugin) -> bool {
    let key = unsafe { plugin_key(plugin) };
    let entry = state_hooks().lock().unwrap().get(&key).copied();
    let Some(entry) = entry else {
        return false;
    };
    let ok = unsafe {
        match (*entry.inner_plugin).init {
            Some(f) => f(entry.inner_plugin),
            None => false,
        }
    };
    if ok {
        let should_request = {
            let mut map = state_hooks().lock().unwrap();
            if let Some(e) = map.get_mut(&key) {
                e.initialized = true;
                e.rescan_pending
            } else {
                false
            }
        };
        if should_request {
            unsafe {
                if !entry.host.is_null()
                    && let Some(req_cb) = (*entry.host).request_callback
                {
                    req_cb(entry.host);
                }
            }
        }
    }
    ok
}

unsafe extern "C" fn wrapped_destroy(plugin: *const clap_plugin) {
    if plugin.is_null() {
        return;
    }
    let key = unsafe { plugin_key(plugin) };
    let entry = state_hooks().lock().unwrap().remove(&key);
    unsafe {
        if let Some(entry) = entry
            && !entry.inner_plugin.is_null()
            && let Some(destroy) = (*entry.inner_plugin).destroy
        {
            // `nih_plug`'s `Wrapper::destroy` reclaims the single `Arc` from `Arc::into_raw`.
            destroy(entry.inner_plugin);
        }
        drop(Box::from_raw(plugin as *mut clap_plugin));
    }
}

unsafe extern "C" fn wrapped_get_extension(
    plugin: *const clap_plugin,
    id: *const c_char,
) -> *const c_void {
    let key = unsafe { plugin_key(plugin) };
    let inner_plugin = state_hooks()
        .lock()
        .unwrap()
        .get(&key)
        .map(|e| e.inner_plugin);
    let Some(inner_plugin) = inner_plugin else {
        return std::ptr::null();
    };
    unsafe {
        let inner_get = match (*inner_plugin).get_extension {
            Some(f) => f,
            None => return std::ptr::null(),
        };
        let ext = inner_get(inner_plugin, id);
        if !ext.is_null() && !id.is_null() && CStr::from_ptr(id) == CLAP_EXT_STATE_C {
            if let Some(e) = state_hooks().lock().unwrap().get_mut(&key) {
                e.inner_state = ext as *const RawClapPluginState;
            }
            return &WRAPPED_STATE_VTABLE as *const RawClapPluginState as *const c_void;
        }
        ext
    }
}

unsafe extern "C" fn wrapped_on_main_thread(plugin: *const clap_plugin) {
    let key = unsafe { plugin_key(plugin) };
    let entry = state_hooks().lock().unwrap().get(&key).copied();
    let Some(entry) = entry else {
        return;
    };
    unsafe {
        if let Some(f) = (*entry.inner_plugin).on_main_thread {
            f(entry.inner_plugin);
        }
    }
    let do_rescan = {
        let mut map = state_hooks().lock().unwrap();
        if let Some(e) = map.get_mut(&key) {
            let pending = e.rescan_pending;
            e.rescan_pending = false;
            pending
        } else {
            false
        }
    };
    if do_rescan {
        unsafe { trigger_host_param_rescan(entry.host) };
    }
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
        DESCRIPTOR.get_or_init(PluginDescriptor::for_plugin::<SynthModBridge>)
    }

    unsafe extern "C" fn get_plugin_count(_factory: *const clap_plugin_factory) -> u32 {
        1
    }

    unsafe extern "C" fn get_plugin_descriptor(
        _factory: *const clap_plugin_factory,
        index: u32,
    ) -> *const clap_plugin_descriptor {
        if index == 0 {
            descriptor().clap_plugin_descriptor()
        } else {
            std::ptr::null()
        }
    }

    unsafe extern "C" fn create_plugin(
        _factory: *const clap_plugin_factory,
        host: *const clap_host,
        plugin_id: *const c_char,
    ) -> *const clap_plugin {
        if plugin_id.is_null() || host.is_null() {
            return std::ptr::null();
        }
        unsafe {
            if CStr::from_ptr(plugin_id) != descriptor().clap_id() {
                return std::ptr::null();
            }

            // SAFETY: Transfer the single `Arc` ownership to `inner_plugin.destroy()`.
            let inner_plugin = (*Arc::into_raw(Wrapper::<SynthModBridge>::new(host)))
                .clap_plugin
                .as_ptr() as *const clap_plugin;

            let mut public = *inner_plugin;
            public.init = Some(wrapped_init);
            public.destroy = Some(wrapped_destroy);
            public.get_extension = Some(wrapped_get_extension);
            public.on_main_thread = Some(wrapped_on_main_thread);

            let key = public.plugin_data as usize;
            state_hooks().lock().unwrap().insert(
                key,
                StateHookEntry {
                    inner_plugin,
                    host,
                    inner_state: std::ptr::null(),
                    initialized: false,
                    rescan_pending: false,
                },
            );

            Box::into_raw(Box::new(public))
        }
    }

    pub extern "C" fn init(_plugin_path: *const c_char) -> bool {
        true
    }

    pub extern "C" fn deinit() {}

    pub extern "C" fn get_factory(factory_id: *const c_char) -> *const c_void {
        if !factory_id.is_null() && unsafe { CStr::from_ptr(factory_id) } == CLAP_PLUGIN_FACTORY_ID
        {
            &CLAP_PLUGIN_FACTORY as *const _ as *const c_void
        } else {
            std::ptr::null()
        }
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
