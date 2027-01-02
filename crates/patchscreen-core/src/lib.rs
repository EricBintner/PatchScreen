//! `patchscreen-core`: pure, dependency-light foundation for PatchScreen.
//!
//! Zero async runtime, HTTP server, SQLite, or MIDI I/O dependencies.

pub mod controller;
pub mod csv_table;
pub mod golden;
pub mod hooks;
pub mod hub_proof;
pub mod hygiene;
pub mod overlay;
pub mod panel;
pub mod profile;
pub mod storage;
pub mod wire;

pub use hygiene::{
    HygieneViolation, MAX_CONTROLLER_BYTES, MAX_CSV_BYTES, MAX_OVERLAY_BYTES, MAX_PANEL_BYTES,
    MAX_PROFILE_BYTES, check_hygiene_str, read_to_string_bounded, scan_json_hygiene,
};

pub use controller::{
    AccelCurve, BankButtonAction, BankButtonSpec, CONTROLLER_MAP_SCHEMA, CONTROLLER_SCHEMA,
    ControlBindingSpec, ControlEncoding, ControlFeedback, ControllerControlKind,
    ControllerControlSpec, ControllerError, ControllerMapSpec, ControllerPageSpec, ControllerSpec,
    ControllerValidationIssue, ControllerValidationReport, FeedbackKind, PartTarget, TakeoverMode,
    UsbPortMatch, normalize_os_port_name, validate_controller, validate_controller_and_map,
};
pub use csv_table::{CsvParamRow, ParamScope, load_param_table_csv, validate_relative_csv_path};
pub use golden::{
    GoldenChecksumCase, GoldenContext, GoldenDirection, GoldenExpectedValue, GoldenFailure,
    GoldenPairInput, GoldenReport, GoldenTest, run_golden_tests,
};
pub use hooks::{
    HookError, compute_checksum, decode_id, decode_value, emu_ones_comp_7f_skip, encode_id,
    encode_value, format_hex_bytes, pack_7to8_lsb, pack_7to8_msb, pack_nibbles_be, pack_nibbles_le,
    parse_hex_bytes, read_bitfield, roland_mod128_checksum, sum_mod128, unpack_7to8_lsb,
    unpack_7to8_msb, unpack_nibbles_be, unpack_nibbles_le, verify_checksum,
    verify_emu_ones_comp_7f_skip, verify_roland_mod128_checksum, verify_sum_mod128,
    verify_yamaha_twos_comp_7bit, write_bitfield, yamaha_twos_comp_7bit,
};
pub use overlay::{
    HardwareOverlay, OVERLAY_SCHEMA, OverlayDiscoveryMatch, OverlayError, OverlayKind,
    PacketDelayOverride,
};
pub use panel::{
    ALLOWED_ICON_IDS, ControlSpec, GridSpec, PANEL_SCHEMA, PanelChassis, PanelError, PanelSpec,
    PanelValidationIssue, PanelValidationReport, PanelVerification, RESERVED_META_PARAMS,
    SectionOrTabGroup, TabSpec, validate_panel,
};
pub use profile::{
    Addressing, AddressingStrategy, BatchEdit, BinaryEncoding, Capabilities, CcWireMode,
    ChecksumSpec, CodecDef, CodecKind, CompiledCapabilities, CompiledParameter, CompiledSchema,
    DecodeReport, DecodedParamValue, DumpDef, DumpHeaderField, DumpMode, FrameToken, LayerScope,
    PROFILE_SCHEMA, PROFILE_SCHEMA_V02, PacketDelayMs, ParamDefault, ParameterDef, Profile,
    ProfileError, ProfileMeta, ProfileReadiness, RxContext, ScratchUserSlots, SemanticBlock,
    SetupChecklistItem, SysexDeviceId, UnlockFooter, ValueType,
};
pub use storage::{
    AddressBlockDef, BankContainerDef, ChecksumOver, ClosedLoopBytes, CompiledStorageBank,
    CompiledStorageSummary, FieldEncoding, NameFormatSpec, NameQuerySpec, OneOrManyHex,
    PackingCodec, PostWriteAction, StorageBank, StorageChecksum, StorageDiscovery,
    StorageEditBuffer, StorageError, StorageFieldMap, StorageGoldenTest, StorageMedium,
    StoragePacking, StorageQuirks, StorageSpec, StorageTier, StorageTransfer, TransferKind,
    VerificationTier, run_storage_golden_tests,
};
pub use wire::{
    ActivePresetInfo, AutomationSlot, BINARY_FRAME_LEN, BinaryFrame, BinaryFrameType, ClaimMode,
    ClientKind, ConflictOwnerInfo, DawOwnerInfo, DryRunWriteResult, ErrorCode, HwActivityKind,
    HwLinkDto, HwSlotDto, HwSyncState, InstrumentSummary, LiveWriteResult, PatchDto, PluginChunkV1,
    PresetHit, RecallPartState, RecallStatus, RecallTier, SettingsDto, TransportSource, WIRE_MAGIC,
    WIRE_VERSION, WireEnvelope, WireError, WireMessage,
};
