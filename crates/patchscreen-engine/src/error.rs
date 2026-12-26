//! Unified error type for `patchscreen-engine`.

use patchscreen_core::profile::ProfileError;
use patchscreen_core::storage::StorageError;
use patchscreen_core::wire::ErrorCode;
use thiserror::Error;

#[derive(Debug, Error)]
pub enum EngineError {
    #[error("profile error: {0}")]
    Profile(#[from] ProfileError),

    #[error("storage error: {0}")]
    Storage(#[from] StorageError),

    #[error("SQLite database error: {0}")]
    Db(#[from] rusqlite::Error),

    #[error("JSON serialization error: {0}")]
    Json(#[from] serde_json::Error),

    #[error("broadcast device ID 0x7F is refused for writes and dump requests")]
    BroadcastIdRefused,

    #[error("non-user bank/slot write refused by Flash safety guard")]
    NonUserSlotRefused,

    #[error("Flash write denied: allow_flash_writes must be true for cold Tier 2B writes")]
    FlashWriteDenied,

    #[error("hardware write disabled: enable experimental_hw_write and pass allow_hw_write=true")]
    HardwareWriteDisabled,

    #[error("hardware storage is unsupported for this instrument profile")]
    StorageUnsupported(String),

    #[error("bank '{bank_id}' slot {slot} is read-only")]
    SlotReadOnly { bank_id: String, slot: u16 },

    #[error("bank '{bank_id}' slot {slot} is reserved (Tier 2B scratch)")]
    SlotReserved { bank_id: String, slot: u16 },

    #[error("instrument profile has no scratch_user_slots configured for Tier 2B recall")]
    ScratchSlotsUnavailable,

    #[error("saved config '{0}' is readonly (daw_recall) and cannot be modified or deleted")]
    ReadonlyConfig(String),

    #[error("unknown parameter index {0}")]
    UnknownParamIndex(u16),

    #[error("unknown parameter id '{0}'")]
    UnknownParamId(String),

    #[error("unknown hardware bank '{0}'")]
    UnknownBank(String),

    #[error("not found: {0}")]
    NotFound(String),

    #[error("validation error: {0}")]
    Validation(String),

    #[error("invalid SysEx/MIDI message: {0}")]
    InvalidMessage(String),

    #[error("gesture locked by another client")]
    GestureLocked,

    #[error("ownership conflict")]
    OwnershipConflict,

    #[error("value {value} out of range [{min}, {max}] for param '{param_id}'")]
    ValueOutOfRange {
        param_id: String,
        value: i32,
        min: i32,
        max: i32,
    },

    #[error("invalid dump payload: {0}")]
    InvalidDump(String),

    #[error("hardware transfer failed: {0}")]
    TransferFailed(String),
}

impl EngineError {
    pub fn error_code(&self) -> ErrorCode {
        match self {
            EngineError::Profile(ProfileError::BroadcastIdRefused)
            | EngineError::Storage(StorageError::BroadcastIdRefused)
            | EngineError::BroadcastIdRefused => ErrorCode::BroadcastIdRefused,
            EngineError::HardwareWriteDisabled => ErrorCode::HardwareWriteDisabled,
            EngineError::SlotReadOnly { .. }
            | EngineError::SlotReserved { .. }
            | EngineError::Storage(StorageError::SlotReadOnly { .. })
            | EngineError::Storage(StorageError::SlotReserved { .. }) => ErrorCode::SlotReadOnly,
            EngineError::StorageUnsupported(_)
            | EngineError::Storage(StorageError::Unsupported(_)) => ErrorCode::StorageUnsupported,
            EngineError::FlashWriteDenied | EngineError::NonUserSlotRefused => {
                ErrorCode::FlashWriteDenied
            }
            EngineError::UnknownParamIndex(_) | EngineError::UnknownParamId(_) => {
                ErrorCode::UnknownParam
            }
            EngineError::ValueOutOfRange { .. } | EngineError::Validation(_) => {
                ErrorCode::ValueOutOfRange
            }
            EngineError::GestureLocked => ErrorCode::GestureLocked,
            EngineError::OwnershipConflict => ErrorCode::OwnershipConflict,
            EngineError::TransferFailed(_) => ErrorCode::DumpTimeout,
            EngineError::ScratchSlotsUnavailable
            | EngineError::ReadonlyConfig(_)
            | EngineError::InvalidDump(_) => ErrorCode::RecallFailed,
            EngineError::InvalidMessage(_)
            | EngineError::UnknownBank(_)
            | EngineError::NotFound(_)
            | EngineError::Profile(_)
            | EngineError::Storage(_) => ErrorCode::InvalidSchema,
            EngineError::Db(_) | EngineError::Json(_) => ErrorCode::InternalError,
        }
    }
}
