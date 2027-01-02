//! Deterministic in-memory virtual hardware synthesizer simulator (`VirtualSynthSim`).
//!
//! Simulates wire-level SysEx responses for all 4 declarative transfer shapes with zero
//! physical MIDI hardware:
//! - `single_packet` (e.g., Matrix-1000 `nibblize_le`, Blofeld `raw_7bit`, Prophet Rev2 `packed_7to8_lsb`)
//! - `multi_packet_chunked` (e.g., E-MU XL-7 / Proteus 2000 `0x0A`/`0x0C`/`0x11 0x04`/`0x10` + closed-loop ACK/NAK)
//! - `multi_block_addressed` (e.g., Roland JV-1080 `RQ1`/`DT1` 4-byte 7-bit addressing)
//! - `bank_container` (e.g., Yamaha TX81Z 32-voice `VMEM` whole-bank pull/splice/write)
//!
//! Uses only clean-room synthetic placeholder patches — zero copyrighted factory banks or ROMs.

use std::collections::BTreeMap;

use patchscreen_core::hooks::compute_checksum;
use patchscreen_core::profile::{FrameToken, Profile};
use patchscreen_core::storage::{
    BankContainerDef, ChecksumOver, MAX_STORAGE_NAME_LEN, MAX_STORAGE_UNPACKED_BYTES, PackingCodec,
    PostWriteAction, StorageBank, StorageSpec, TransferKind,
};

use crate::error::EngineError;
use crate::mux::build_channel_unlock_footer;
use crate::sysex_asm::validate_unicast_device_id;

/// Renders all SysEx dump request frames required to pull `(bank, slot)`:
/// - Emits one `RQ1` per block for `TransferKind::MultiBlockAddressed` (`#45 P0-4`, e.g. 5 frames
///   for Roland JV-1080 Common + Tone 1..4).
/// - Emits the single `render_request_frame` for `SinglePacket`, `MultiPacketChunked`, and
///   `BankContainer`.
pub fn render_all_request_frames(
    storage: &StorageSpec,
    device_id: u8,
    bank: &StorageBank,
    slot: u16,
) -> Result<Vec<Vec<u8>>, EngineError> {
    validate_unicast_device_id(device_id)?;
    if storage.transfer.request_frame.is_empty() {
        return Ok(Vec::new());
    }
    Ok(storage.render_request_frames(device_id, bank, slot)?)
}

/// Abstraction over a hardware SysEx transport used by [`crate::librarian::LibrarianEngine`].
pub trait HwTransport {
    fn send_discovery(
        &mut self,
        _profile: &Profile,
        _device_id: u8,
    ) -> Result<Option<Vec<u8>>, EngineError> {
        Ok(None)
    }

    /// Emits `bank.select_sysex` (e.g. Oberheim Matrix-1000 `F0 10 06 0A <bank> F7`) prior to
    /// slot queries, dump requests, or slot writes (`#45 P1-10`).
    fn select_bank(
        &mut self,
        _profile: &Profile,
        device_id: u8,
        bank: &StorageBank,
    ) -> Result<(), EngineError> {
        validate_unicast_device_id(device_id)?;
        let _ = bank;
        Ok(())
    }

    fn query_name(
        &mut self,
        profile: &Profile,
        device_id: u8,
        bank: &StorageBank,
        slot: u16,
    ) -> Result<String, EngineError>;

    fn request_dump(
        &mut self,
        profile: &Profile,
        device_id: u8,
        bank: &StorageBank,
        slot: u16,
    ) -> Result<Vec<Vec<u8>>, EngineError>;

    fn write_dump(
        &mut self,
        profile: &Profile,
        device_id: u8,
        bank: &StorageBank,
        slot: u16,
        frames: &[Vec<u8>],
    ) -> Result<Vec<u8>, EngineError>;

    fn post_write(
        &mut self,
        profile: &Profile,
        device_id: u8,
        bank: &StorageBank,
        slot: u16,
        action: PostWriteAction,
    ) -> Result<(), EngineError>;

    /// Executes post-write actions scoped to an explicit 1-based multitimbral `part` (`1..=32`)
    /// when known (`#45 P1-8`).
    fn post_write_for_part(
        &mut self,
        profile: &Profile,
        device_id: u8,
        bank: &StorageBank,
        slot: u16,
        part: Option<u8>,
        action: PostWriteAction,
    ) -> Result<(), EngineError> {
        let _ = part;
        self.post_write(profile, device_id, bank, slot, action)
    }
}

/// Deterministic in-memory virtual synth responding to declarative `Profile.storage` wire frames.
#[derive(Debug, Clone)]
pub struct VirtualSynthSim {
    pub profile_id: String,
    pub device_id: u8,
    /// Per-(bank_id, slot) unpacked patch buffers (for non-bank-container profiles).
    slot_buffers: BTreeMap<(String, u16), Vec<u8>>,
    /// Per-bank_id unpacked whole-bank buffers (for `bank_container` profiles).
    bank_buffers: BTreeMap<String, Vec<u8>>,
    /// Pending multi-packet chunked write accumulator.
    pending_chunks: Vec<Vec<u8>>,
    /// Log of every outbound wire frame received by the simulator.
    pub rx_log: Vec<Vec<u8>>,
    /// Count of `emu_unlock_footer` (`0x0A 0x01`) frames received.
    pub unlock_footer_count: u32,
    /// Count of `request_edit_buffer` post-write triggers received.
    pub edit_buffer_refresh_count: u32,
    /// Count of discovery inquiries received.
    pub discovery_count: u32,
    /// When set, the next closed-loop write packet returns `NAK` once and clears this flag.
    pub nak_next_packet: bool,
    /// Recorded bytes received over `write_dump`.
    pub total_bytes_written: usize,
    /// Recorded bytes sent over `request_dump`.
    pub total_bytes_sent: usize,
    /// Last active bank selected via `bank.select_sysex` (`#45 P1-10`).
    pub active_selected_bank: Option<String>,
}

impl VirtualSynthSim {
    /// Builds a clean-room simulator initialized from `profile.storage` and any synthetic
    /// `storage_golden_tests[]` vectors declared on the profile.
    pub fn from_profile(profile: &Profile) -> Self {
        let mut sim = Self {
            profile_id: profile.meta.id.clone(),
            device_id: profile.capabilities.sysex_device_id.default.min(126),
            slot_buffers: BTreeMap::new(),
            bank_buffers: BTreeMap::new(),
            pending_chunks: Vec::new(),
            rx_log: Vec::new(),
            unlock_footer_count: 0,
            edit_buffer_refresh_count: 0,
            discovery_count: 0,
            nak_next_packet: false,
            total_bytes_written: 0,
            total_bytes_sent: 0,
            active_selected_bank: None,
        };
        sim.sync_profile(profile);
        sim
    }

    /// Synchronizes simulator banks after live hardware overlays are toggled, preserving all
    /// existing slot/bank buffers while seeding newly added expansion banks (`#45 P1-14`).
    pub fn sync_profile(&mut self, profile: &Profile) {
        self.profile_id = profile.meta.id.clone();
        let Some(storage) = &profile.storage else {
            return;
        };

        if storage.transfer.kind == TransferKind::BankContainer
            && let Some(bc) = &storage.transfer.bank_container
        {
            for bank in &storage.banks {
                self.bank_buffers
                    .entry(bank.id.clone())
                    .or_insert_with(|| synthesize_bank_buffer(profile, storage, bank, bc));
            }
        }

        for gt in &profile.storage_golden_tests {
            if let Ok(msgs) = gt.dump_hex.parse_messages()
                && let Ok(unpacked) = storage.unpack_dump(&msgs)
            {
                if storage.transfer.kind == TransferKind::BankContainer {
                    self.bank_buffers
                        .entry(gt.bank_id.clone())
                        .or_insert(unpacked);
                } else {
                    self.slot_buffers
                        .entry((gt.bank_id.clone(), gt.slot))
                        .or_insert(unpacked);
                }
            }
        }
    }

    /// Returns the unpacked slot bytes for `(bank_id, slot)`, synthesizing a deterministic
    /// clean-room patch on first access.
    pub fn slot_unpacked(
        &mut self,
        profile: &Profile,
        bank: &StorageBank,
        slot: u16,
    ) -> Result<Vec<u8>, EngineError> {
        let storage = profile
            .storage
            .as_ref()
            .ok_or_else(|| EngineError::StorageUnsupported(profile.meta.id.clone()))?;

        if storage.transfer.kind == TransferKind::BankContainer
            && let Some(bc) = &storage.transfer.bank_container
        {
            let bank_buf = self
                .bank_buffers
                .entry(bank.id.clone())
                .or_insert_with(|| synthesize_bank_buffer(profile, storage, bank, bc));
            return extract_container_slot(storage, bc, bank_buf, slot);
        }

        let key = (bank.id.clone(), slot);
        if let Some(existing) = self.slot_buffers.get(&key) {
            return Ok(existing.clone());
        }
        let synth = synthesize_slot_buffer(profile, storage, bank, slot);
        self.slot_buffers.insert(key, synth.clone());
        Ok(synth)
    }

    /// Returns the raw unpacked bank container buffer for `bank_id`.
    pub fn bank_unpacked(
        &mut self,
        profile: &Profile,
        bank: &StorageBank,
    ) -> Result<Vec<u8>, EngineError> {
        let storage = profile
            .storage
            .as_ref()
            .ok_or_else(|| EngineError::StorageUnsupported(profile.meta.id.clone()))?;
        let bc = storage
            .transfer
            .bank_container
            .as_ref()
            .ok_or_else(|| EngineError::StorageUnsupported("not a bank_container".into()))?;
        let buf = self
            .bank_buffers
            .entry(bank.id.clone())
            .or_insert_with(|| synthesize_bank_buffer(profile, storage, bank, bc));
        Ok(buf.clone())
    }

    /// Stores unpacked bytes for `(bank_id, slot)` directly (for test setup).
    pub fn set_slot_unpacked(&mut self, bank_id: &str, slot: u16, data: Vec<u8>) {
        self.slot_buffers
            .insert((bank_id.to_string(), slot), data);
    }

    /// Processes a raw SysEx frame (e.g., E-MU `0x0A` discovery, `0x0C` name query, `0x0A 0x01`
    /// unlock footer, or chunked `0x10` packet) and returns deterministic wire reply frame(s).
    pub fn handle_raw_sysex(
        &mut self,
        profile: &Profile,
        frame: &[u8],
    ) -> Result<Vec<Vec<u8>>, EngineError> {
        self.rx_log.push(frame.to_vec());
        let Some(storage) = &profile.storage else {
            return Ok(Vec::new());
        };

        // 1. E-MU unlock footer:
        //    - K=1 (12 B): F0 18 0F <dev> 55 01 02 0A 01 <rom_lo> <rom_hi> F7
        //    - K=2 (16 B): F0 18 0F <dev> 55 01 04 01 01 <ch> 00 0A 01 <rom_lo> <rom_hi> F7
        let is_k1_unlock = frame.len() == 12
            && frame[0] == 0xF0
            && frame[1] == 0x18
            && frame[2] == 0x0F
            && frame[4] == 0x55
            && frame[5] == 0x01
            && frame[6] == 0x02
            && frame[7] == 0x0A
            && frame[8] == 0x01
            && frame[11] == 0xF7;
        let is_k2_unlock = frame.len() == 16
            && frame[0] == 0xF0
            && frame[1] == 0x18
            && frame[2] == 0x0F
            && frame[4] == 0x55
            && frame[5] == 0x01
            && frame[6] == 0x04
            && frame[7] == 0x01
            && frame[8] == 0x01
            && frame[11] == 0x0A
            && frame[12] == 0x01
            && frame[15] == 0xF7;
        if is_k1_unlock || is_k2_unlock {
            self.unlock_footer_count += 1;
            return Ok(Vec::new());
        }

        // 1b. Bank-select SysEx frame (`bank.select_sysex`, e.g. Matrix-1000 `F0 10 06 0A <bank> F7`).
        if let Some(matched_bank) = storage
            .banks
            .iter()
            .find(|b| b.select_sysex.as_deref() == Some(frame))
        {
            self.active_selected_bank = Some(matched_bank.id.clone());
            return Ok(Vec::new());
        }

        // 2. Discovery inquiry
        if let Some(disc) = &storage.discovery
            && !disc.request.is_empty()
            && frame.starts_with(&disc.request[..disc.request.len().min(frame.len()).saturating_sub(1).max(1)])
            && frame.len() == disc.request.len()
            && matches_masked_bytes(frame, &disc.request)
        {
            self.discovery_count += 1;
            let mut reply = disc.response_match.clone();
            if reply.is_empty() {
                reply = vec![0xF0, 0x7D, self.device_id, 0x09, 0xF7];
            } else {
                if !reply.starts_with(&[0xF0]) {
                    reply.insert(0, 0xF0);
                }
                if !reply.ends_with(&[0xF7]) {
                    reply.push(0xF7);
                }
            }
            return Ok(vec![reply]);
        }

        // 3. Fast name query
        if let Some(nq) = &storage.name_query
            && !nq.request_frame.is_empty()
            && let Some(first_bank) = storage.banks.first()
        {
            // Try matching against bank/slot combinations when small, or decode directly.
            if let Ok(req_0) = storage.render_name_query_frame(self.device_id, first_bank, 0)
                && frame.len() == req_0.len()
                && frame.len() >= 5
                && frame[..4] == req_0[..4]
            {
                let name = self.decode_slot_name(profile, first_bank, 0)?;
                let reply = build_name_query_reply(storage, self.device_id, &name);
                return Ok(vec![reply]);
            }
        }

        // 4. Closed-loop packet ACK/NAK reply if frame matches write_frame prefix.
        if let Some(cl) = storage.transfer.closed_loop {
            if self.nak_next_packet {
                self.nak_next_packet = false;
                return Ok(vec![vec![0xF0, 0x18, 0x0F, self.device_id, 0x55, cl.nak, 0xF7]]);
            }
            self.pending_chunks.push(frame.to_vec());
            return Ok(vec![vec![0xF0, 0x18, 0x0F, self.device_id, 0x55, cl.ack, 0xF7]]);
        }

        Ok(Vec::new())
    }

    /// Reads the decoded name of `(bank, slot)` using `storage.name_format` and `category_separator`.
    fn decode_slot_name(
        &mut self,
        profile: &Profile,
        bank: &StorageBank,
        slot: u16,
    ) -> Result<String, EngineError> {
        let storage = profile
            .storage
            .as_ref()
            .ok_or_else(|| EngineError::StorageUnsupported(profile.meta.id.clone()))?;
        let unpacked = self.slot_unpacked(profile, bank, slot)?;
        if storage.name_format.length == 0 {
            return Ok(format!("{} {:03}", bank.label, slot));
        }
        let end = storage
            .name_format
            .offset
            .saturating_add(storage.name_format.length);
        if end > unpacked.len() {
            return Ok(format!("{} {:03}", bank.label, slot));
        }
        let raw_name = storage
            .name_format
            .parse_name(&unpacked[storage.name_format.offset..end]);
        Ok(raw_name)
    }

    /// Formats a clean-room synthetic dump using `storage.encode_dump`.
    fn encode_slot_or_bank(
        &mut self,
        profile: &Profile,
        device_id: u8,
        bank: &StorageBank,
        slot: u16,
    ) -> Result<Vec<Vec<u8>>, EngineError> {
        let storage = profile
            .storage
            .as_ref()
            .ok_or_else(|| EngineError::StorageUnsupported(profile.meta.id.clone()))?;
        let payload = if storage.transfer.kind == TransferKind::BankContainer {
            self.bank_unpacked(profile, bank)?
        } else {
            self.slot_unpacked(profile, bank, slot)?
        };
        let frames = storage.encode_dump(device_id, bank, slot, &payload)?;
        Ok(frames)
    }
}

impl HwTransport for VirtualSynthSim {
    fn send_discovery(
        &mut self,
        profile: &Profile,
        device_id: u8,
    ) -> Result<Option<Vec<u8>>, EngineError> {
        let Some(storage) = &profile.storage else {
            return Ok(None);
        };
        let Some(disc) = &storage.discovery else {
            return Ok(None);
        };
        self.discovery_count += 1;
        let mut req = disc.request.clone();
        if !req.is_empty() {
            // Substitute device_id byte in E-MU 0x0A inquiry if present.
            if req.len() >= 4 && req[0] == 0xF0 && req[1] == 0x18 && req[2] == 0x0F {
                req[3] = device_id & 0x7F;
            }
            self.rx_log.push(req);
        }
        let mut resp = disc.response_match.clone();
        if !resp.is_empty() {
            if !resp.ends_with(&[0xF7]) {
                resp.push(0xF7);
            }
            return Ok(Some(resp));
        }
        Ok(None)
    }

    fn select_bank(
        &mut self,
        _profile: &Profile,
        device_id: u8,
        bank: &StorageBank,
    ) -> Result<(), EngineError> {
        validate_unicast_device_id(device_id)?;
        if let Some(sel) = &bank.select_sysex
            && !sel.is_empty()
            && self.active_selected_bank.as_deref() != Some(bank.id.as_str())
        {
            self.rx_log.push(sel.clone());
            self.active_selected_bank = Some(bank.id.clone());
        }
        Ok(())
    }

    fn query_name(
        &mut self,
        profile: &Profile,
        device_id: u8,
        bank: &StorageBank,
        slot: u16,
    ) -> Result<String, EngineError> {
        let storage = profile
            .storage
            .as_ref()
            .ok_or_else(|| EngineError::StorageUnsupported(profile.meta.id.clone()))?;
        self.select_bank(profile, device_id, bank)?;
        if let Ok(req) = storage.render_name_query_frame(device_id, bank, slot) {
            self.rx_log.push(req);
        }
        self.decode_slot_name(profile, bank, slot)
    }

    fn request_dump(
        &mut self,
        profile: &Profile,
        device_id: u8,
        bank: &StorageBank,
        slot: u16,
    ) -> Result<Vec<Vec<u8>>, EngineError> {
        let storage = profile
            .storage
            .as_ref()
            .ok_or_else(|| EngineError::StorageUnsupported(profile.meta.id.clone()))?;
        self.select_bank(profile, device_id, bank)?;
        for req in render_all_request_frames(storage, device_id, bank, slot)? {
            self.rx_log.push(req);
        }
        let frames = self.encode_slot_or_bank(profile, device_id, bank, slot)?;
        self.total_bytes_sent += frames.iter().map(|f| f.len()).sum::<usize>();
        Ok(frames)
    }

    fn write_dump(
        &mut self,
        profile: &Profile,
        device_id: u8,
        bank: &StorageBank,
        slot: u16,
        frames: &[Vec<u8>],
    ) -> Result<Vec<u8>, EngineError> {
        let storage = profile
            .storage
            .as_ref()
            .ok_or_else(|| EngineError::StorageUnsupported(profile.meta.id.clone()))?;
        // Check slot writability on the simulated hardware side too.
        storage.check_slot_writable(&bank.id, slot)?;
        self.select_bank(profile, device_id, bank)?;

        let mut acks = Vec::new();
        for (idx, frame) in frames.iter().enumerate() {
            self.rx_log.push(frame.clone());
            self.total_bytes_written += frame.len();
            if let Some(cl) = storage.transfer.closed_loop {
                if self.nak_next_packet && idx == 0 {
                    self.nak_next_packet = false;
                    acks.push(cl.nak);
                    return Err(EngineError::TransferFailed(format!(
                        "simulated hardware NAK (0x{:02X}) on packet {idx}",
                        cl.nak
                    )));
                }
                acks.push(cl.ack);
            }
        }

        // Verify checksums and unpack exactly like real hardware.
        let unpacked = storage.unpack_dump(frames)?;
        if storage.transfer.kind == TransferKind::BankContainer {
            self.bank_buffers.insert(bank.id.clone(), unpacked);
        } else {
            self.slot_buffers
                .insert((bank.id.clone(), slot), unpacked);
        }
        Ok(acks)
    }

    fn post_write(
        &mut self,
        profile: &Profile,
        device_id: u8,
        bank: &StorageBank,
        slot: u16,
        action: PostWriteAction,
    ) -> Result<(), EngineError> {
        self.post_write_for_part(profile, device_id, bank, slot, Some(1), action)
    }

    fn post_write_for_part(
        &mut self,
        profile: &Profile,
        device_id: u8,
        bank: &StorageBank,
        _slot: u16,
        part: Option<u8>,
        action: PostWriteAction,
    ) -> Result<(), EngineError> {
        match action {
            PostWriteAction::None => {}
            PostWriteAction::EmuUnlockFooter => {
                let rom_id = bank.rom_id.unwrap_or(0);
                let footer = build_channel_unlock_footer(device_id, part, rom_id)?;
                self.rx_log.push(footer);
                self.unlock_footer_count += 1;
            }
            PostWriteAction::RequestEditBuffer => {
                let _ = profile;
                self.edit_buffer_refresh_count += 1;
            }
        }
        Ok(())
    }
}

/// Extracts a slot buffer from an unpacked `bank_container`, supporting BOTH conventions:
/// - `bank_unpacked.len() == slots_per_bank * slot_stride_bytes` (headers already stripped by `unpack_dump`)
/// - `bank_unpacked.len() >= header_bytes + slots_per_bank * slot_stride_bytes` (headers retained inside buffer)
pub fn extract_container_slot(
    storage: &StorageSpec,
    bc: &BankContainerDef,
    bank_unpacked: &[u8],
    slot: u16,
) -> Result<Vec<u8>, EngineError> {
    let payload_only_len = bc
        .slots_per_bank
        .checked_mul(bc.slot_stride_bytes)
        .ok_or_else(|| EngineError::InvalidDump("bank_container byte size overflow".into()))?;
    if bank_unpacked.len() == payload_only_len {
        let idx = slot as usize;
        if idx >= bc.slots_per_bank {
            return Err(EngineError::Storage(
                patchscreen_core::storage::StorageError::SlotOutOfRange {
                    bank_id: "bank_container".into(),
                    slot,
                },
            ));
        }
        let start = idx
            .checked_mul(bc.slot_stride_bytes)
            .ok_or_else(|| EngineError::InvalidDump("bank_container slot offset overflow".into()))?;
        let end = start
            .checked_add(bc.slot_stride_bytes)
            .ok_or_else(|| EngineError::InvalidDump("bank_container slot end overflow".into()))?;
        if end > bank_unpacked.len() {
            return Err(EngineError::InvalidDump(format!(
                "bank_container slot {slot} range {start}..{end} exceeds buffer len {}",
                bank_unpacked.len()
            )));
        }
        return Ok(bank_unpacked[start..end].to_vec());
    }
    Ok(storage.extract_bank_slot(bank_unpacked, slot)?)
}

/// Splices a slot buffer into an unpacked `bank_container`, supporting BOTH conventions
/// (headers already stripped vs retained inside buffer).
pub fn splice_container_slot(
    storage: &StorageSpec,
    bc: &BankContainerDef,
    bank_unpacked: &[u8],
    slot: u16,
    slot_unpacked: &[u8],
) -> Result<Vec<u8>, EngineError> {
    let payload_only_len = bc
        .slots_per_bank
        .checked_mul(bc.slot_stride_bytes)
        .ok_or_else(|| EngineError::InvalidDump("bank_container byte size overflow".into()))?;
    if bank_unpacked.len() == payload_only_len {
        let idx = slot as usize;
        if idx >= bc.slots_per_bank {
            return Err(EngineError::Storage(
                patchscreen_core::storage::StorageError::SlotOutOfRange {
                    bank_id: "bank_container".into(),
                    slot,
                },
            ));
        }
        if slot_unpacked.len() != bc.slot_stride_bytes {
            return Err(EngineError::InvalidDump(format!(
                "slot buffer length {} != slot_stride_bytes {}",
                slot_unpacked.len(),
                bc.slot_stride_bytes
            )));
        }
        let start = idx
            .checked_mul(bc.slot_stride_bytes)
            .ok_or_else(|| EngineError::InvalidDump("bank_container slot offset overflow".into()))?;
        let end = start
            .checked_add(bc.slot_stride_bytes)
            .ok_or_else(|| EngineError::InvalidDump("bank_container slot end overflow".into()))?;
        if end > bank_unpacked.len() {
            return Err(EngineError::InvalidDump(format!(
                "bank_container slot {slot} range {start}..{end} exceeds buffer len {}",
                bank_unpacked.len()
            )));
        }
        let mut out = bank_unpacked.to_vec();
        out[start..end].copy_from_slice(slot_unpacked);
        return Ok(out);
    }
    Ok(storage.splice_bank_container(bank_unpacked, slot, slot_unpacked)?)
}

fn synthesize_slot_buffer(
    profile: &Profile,
    storage: &StorageSpec,
    bank: &StorageBank,
    slot: u16,
) -> Vec<u8> {
    let len = if storage.packing.unpacked_len > 0 {
        storage.packing.unpacked_len
    } else if storage.transfer.kind == TransferKind::BankContainer {
        storage
            .transfer
            .bank_container
            .as_ref()
            .map(|b| b.slot_stride_bytes)
            .unwrap_or(64)
    } else {
        64
    };

    // Use 7-bit-safe fill bytes for raw_7bit/word_14bit codecs, and include deterministic
    // high-bit markers for packed/nibblized codecs to exercise preserve_unknown_bytes.
    let fill_base = match storage.packing.codec {
        PackingCodec::Raw7bit | PackingCodec::Word14bitLe | PackingCodec::Word14bitBe => 0x21u8,
        PackingCodec::Packed7to8Lsb
        | PackingCodec::Packed7to8Msb
        | PackingCodec::NibblizeLe
        | PackingCodec::NibblizeBe => 0xA1u8,
    };
    let mut buf: Vec<u8> = (0..len)
        .map(|i| {
            let v = fill_base.wrapping_add(((i + slot as usize) % 24) as u8);
            if matches!(
                storage.packing.codec,
                PackingCodec::Raw7bit | PackingCodec::Word14bitLe | PackingCodec::Word14bitBe
            ) {
                v & 0x7F
            } else {
                v
            }
        })
        .collect();

    // Synthesize a clean-room patch name using the profile's category/name format.
    let cats = ["PAD", "BAS", "LED", "KEY", "ARP", "SYN", "FX ", "DRM"];
    let cat = cats[(slot as usize) % cats.len()];
    let tag = if bank.writable { "SIM" } else { "ROM" };
    let raw_label = if storage.name_format.fixed_chars.contains_key(&3) {
        format!("{cat}:{tag}{slot:03}")
    } else {
        format!("{cat} {tag} {slot:03}")
    };

    // Collect valid mapped parameter defaults clamped to field encodings.
    let mut defaults = BTreeMap::new();
    for field in &storage.field_map {
        if let Some(p) = profile.parameters.iter().find(|p| p.id == field.param_id) {
            if let Some(d) = p.default.as_i32() {
                defaults.insert(field.param_id.clone(), d);
            } else if let Some(table) = &field.value_table
                && let Some(&first) = table.first()
            {
                defaults.insert(field.param_id.clone(), first);
            }
        }
    }

    if let Ok(applied) = storage.apply_params_to_base(&buf, Some(&raw_label), &defaults) {
        buf = applied;
    }

    // Populate unpacked checksum byte if configured over `unpacked`.
    if storage.checksum.hook != "none" && storage.checksum.over == ChecksumOver::Unpacked {
        let end_off = if storage.checksum.end_offset_from_end > 0 {
            storage.checksum.end_offset_from_end
        } else {
            1
        };
        if storage
            .checksum
            .start_offset
            .checked_add(end_off)
            .is_some_and(|need| buf.len() > need)
        {
            let ck_idx = buf.len() - end_off;
            if let Ok(ck) = compute_checksum(
                &storage.checksum.hook,
                &buf[storage.checksum.start_offset..ck_idx],
            ) {
                buf[ck_idx] = ck;
            }
        }
    }

    buf
}

fn synthesize_bank_buffer(
    profile: &Profile,
    storage: &StorageSpec,
    bank: &StorageBank,
    bc: &BankContainerDef,
) -> Vec<u8> {
    let payload_len = bc
        .slots_per_bank
        .saturating_mul(bc.slot_stride_bytes)
        .min(MAX_STORAGE_UNPACKED_BYTES);
    let total_with_hdr = bc
        .header_bytes
        .saturating_add(payload_len)
        .saturating_add(bc.footer_bytes);
    let include_headers = storage.packing.unpacked_len >= total_with_hdr && bc.header_bytes > 0;
    let mut out = Vec::with_capacity(
        if include_headers {
            total_with_hdr
        } else {
            payload_len
        }
        .min(MAX_STORAGE_UNPACKED_BYTES),
    );
    if include_headers {
        out.extend(std::iter::repeat_n(0x00, bc.header_bytes));
    }
    for s in 0..bc.slots_per_bank {
        if out.len() >= MAX_STORAGE_UNPACKED_BYTES {
            break;
        }
        let mut slot_buf = synthesize_slot_buffer(profile, storage, bank, s as u16);
        slot_buf.resize(bc.slot_stride_bytes.min(MAX_STORAGE_UNPACKED_BYTES), 0x20);
        out.extend_from_slice(&slot_buf);
    }
    if include_headers && bc.footer_bytes > 0 {
        out.extend(std::iter::repeat_n(0x00, bc.footer_bytes));
    }
    out
}

fn build_name_query_reply(storage: &StorageSpec, device_id: u8, name: &str) -> Vec<u8> {
    let Some(nq) = &storage.name_query else {
        return vec![0xF0, 0x7D, device_id, 0x0B, 0xF7];
    };
    let mut frame = Vec::new();
    for tok in &nq.response_match {
        match tok {
            FrameToken::Byte(b) => frame.push(*b),
            FrameToken::Var(v) if v == "$device_id" => frame.push(device_id & 0x7F),
            _ => frame.push(0x00),
        }
    }
    let capped_offset = nq.name_offset.min(4096);
    while frame.len() < capped_offset {
        frame.push(0x00);
    }
    let capped_len = nq.name_len.min(MAX_STORAGE_NAME_LEN);
    let name_bytes = if capped_len > 0 {
        let mut nb = vec![b' '; capped_len];
        for (i, ch) in name.bytes().take(capped_len).enumerate() {
            nb[i] = ch & 0x7F;
        }
        nb
    } else {
        name.bytes().take(MAX_STORAGE_NAME_LEN).map(|b| b & 0x7F).collect()
    };
    frame.extend_from_slice(&name_bytes);
    frame.push(0xF7);
    frame
}

fn matches_masked_bytes(frame: &[u8], pattern: &[u8]) -> bool {
    if frame.len() != pattern.len() {
        return false;
    }
    frame.iter().zip(pattern.iter()).enumerate().all(|(i, (&a, &b))| {
        // Treat index 3 (device_id position) as wildcard when pattern uses 0x00.
        if i == 3 && b == 0x00 {
            a <= 0x7F
        } else {
            a == b
        }
    })
}
