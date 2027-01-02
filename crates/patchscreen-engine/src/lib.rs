//! Headless, virtual-clock-testable engine for PatchScreen (`M1A.2` + `M1B.2`).
//!
//! Exports:
//! - [`clock`]: [`EngineClock`], [`StdClock`], [`ManualClock`]
//! - [`sysex_asm`]: [`SysexAssembler`], [`AssembledEvent`], E-MU & `0x7F` helpers
//! - [`q2_serializer`]: [`Q2Serializer`], [`Q2EditItem`], [`TxContext`], [`SerializedFrame`]
//! - [`mux`]: [`PriorityMux`], [`MuxOutput`], [`MuxStats`], [`TxPriority`], [`BulkDumpJob`],
//!   [`RunningStatusEncoder`], USB-MIDI 3-byte rounding & `0A 01` unlock footer helpers
//! - [`soft_thru`]: [`SoftThruRouter`], [`SoftThruMode`], [`DinRouteResult`]
//! - [`shadow_state`]: [`ShadowState`], [`WriteOutcome`], [`HwUpdateOutcome`], [`CurrentSetupDump`]
//! - [`recall`]: [`RecallEngine`], [`RecallRequest`], [`RecallPlan`]
//! - [`db`]: [`EngineDb`], canonical SQLite+FTS5 store, migrations, backups & SHA-256 helpers
//! - [`librarian`]: [`LibrarianEngine`], declarative hardware patch librarian
//! - [`storage_sim`]: [`VirtualSynthSim`], [`HwTransport`], deterministic in-memory wire simulator
//! - [`error`][]: [`EngineError`]

pub mod clock;
pub mod controller_router;
pub mod db;
pub mod error;
pub mod history;
pub mod librarian;
pub mod mux;
pub mod q2_serializer;
pub mod recall;
pub mod shadow_state;
pub mod soft_thru;
pub mod storage_sim;
pub mod sysex_asm;
pub mod vault;

pub use clock::{EngineClock, ManualClock, StdClock};
pub use controller_router::{
    AccelCurve, BankAction, ControllerActivityEvent, ControllerBankButton, ControllerBindingSpec,
    ControllerControlSpec, ControllerDeviceConfig, ControllerEncoding, ControllerGestureEvent,
    ControllerPageSpec, ControllerRouteOutcome, ControllerRouter, DEFAULT_14BIT_COALESCE_MS,
    DEFAULT_CTRL_GESTURE_LEASE_MS, DEFAULT_ENUM_TICKS_PER_STEP, DEFAULT_FEEDBACK_SUPPRESS_MS,
    FeedbackRule, LedFeedbackPacket, PartTarget, TakeoverMode,
};
pub use db::{
    BACKUP_SCHEMA_V1, BackupBundle, EngineDb, HwSlotBackupRecord, HwSlotRecord,
    ImportBundleResult, InstrumentPrefsRecord, PresetRecord, SavedConfigRecord, SlotLeaseRecord,
    UiViewRecord, UpsertPatchInput, sha256_hex,
};
pub use error::EngineError;
pub use history::{
    AbSlot, HistoryEngine, HistoryTransition, MAX_HISTORY_STEPS, ParamDiffEntry, PatchDiffSummary,
};
pub use librarian::{
    HwWriteRequest, LibrarianEngine, PullSlotResult, RestoreBackupResult, ScanBankResult,
};
pub use mux::{
    BulkDumpJob, DEFAULT_DUMP_UPLOAD_MIN_MS, DEFAULT_IDLE_BPS, DEFAULT_PLAYING_BPS,
    MIDI_ACTIVE_SENSING, MIDI_CLOCK, MIDI_CONTINUE, MIDI_START, MIDI_STOP, MuxOutput, MuxStats,
    PriorityMux, Q1_IDLE_FOR_K8_BATCH_MS, Q1_IDLE_FOR_Q2_BOOST_MS, RunningStatusEncoder,
    TxPriority, build_channel_unlock_footer, build_unlock_footer, chunk_sysex_for_usb_midi,
    round_usb_midi_chunk, split_sysex_frames,
};
pub use q2_serializer::{
    Q2EditItem, Q2Serializer, SerializedFrame, TxContext, decode_cc_wire_value,
    decode_live_edit_sysex, encode_cc_wire_value, nrpn_addr_for_param, resolve_wire_channel,
};
pub use recall::{RecallEngine, RecallPlan, RecallRequest};
pub use shadow_state::{
    CurrentSetupDump, DEFAULT_DAW_AUTO_ACTIVE_MS, DEFAULT_GESTURE_TTL_MS,
    DEFAULT_HW_ECHO_WINDOW_MS, HwUpdateOutcome, SetupChannelParams, ShadowState, WriteOutcome,
};
pub use soft_thru::{DinRouteResult, SoftThruMode, SoftThruRouter};
pub use storage_sim::{
    HwTransport, VirtualSynthSim, extract_container_slot, render_all_request_frames,
    splice_container_slot,
};
pub use sysex_asm::{
    AssembledEvent, DEFAULT_MAX_SYSEX_FRAME_BYTES, SYSEX_END, SYSEX_START, SysexAssembler,
    is_emu_sysex, is_sysex_frame, is_universal_identity_inquiry, validate_sysex_device_id,
    validate_sysex_frame_bytes, validate_unicast_device_id,
};
pub use vault::{
    MAX_VAULT_BLOB_BYTES, VaultBankCaptureResult, VaultBlobRecord, VaultCaptureSlotResult,
    VaultEngine, VaultEntryRecord, VaultStats,
};
