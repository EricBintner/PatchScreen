# Hardware Patch Storage Architecture & Official Beta Synth Roster

> **Date:** December 2026 | **Status:** Design Research & Architecture Rationale  
> **Companion Docs:** [SPEC.md](../SPEC.md) · [PLAN.md](../PLAN.md) · [CONTRIBUTING_PROFILES.md](../CONTRIBUTING_PROFILES.md) · [competitor-research.md](competitor-research.md)

---

## 1. Executive Summary

PatchScreen adopts a **software-first, hardware-optional** patch persistence model backed by a **community-templatized declarative `storage:` specification** (`patchscreen.profile/v0.2` additive extension in [SPEC.md](../SPEC.md)).

1. **Software-First Default:** Every patch save, rename, tag, favorite, and synth setting persists immediately to the Hub's local **SQLite** database (`0` Flash wear, works identically for synths with no SysEx storage at all). Full library JSON export/import (`patchscreen.backup/v1`) keeps user work portable and backed up.
2. **Hardware Storage Is Opt-In & Experimental:** Writing back to physical synth memory (`RAM`, `Flash`, or `EEPROM`) requires explicit opt-in (`experimental_hw_write` + per-write confirmation), always runs **Backup-Before-Write** (capturing the target slot's raw `.syx` dump before overwriting), enforces **`preserve_unknown_bytes: true`** by default, and hard-blocks read-only `ROM` and reserved Tier 2B scratch slots.
3. **One Declarative Template Engine, Not Per-Synth Drivers:** Across an empirical **78-synth audit of Edisyn**, vintage MIDI patch storage collapses into **5 storage tiers** (`S0`, `S1`, `S2`, `S3`, `S2-Bank`) expressed through **6 pure declarative primitives** — zero imperative Java/Lua/C++ driver code per synthesizer.

---

## 2. E-MU Proteus 2000 / XL-7 Verified Hardware Capabilities

Based on the *E-MU Proteus 2000 Family MIDI SysEx Specification v2.2* and clean-room audits of `eclab/edisyn` (`EmuProteus2000.java`) and `adamjansch/Proteusific`:

### 2.1 Verified Opcodes & Frame Structure (`F0 18 0F <dev> 55 ... F7`)

| Opcode | Direction | Capability | Key Wire & Hardware Notes |
| :---: | :---: | :--- | :--- |
| `0x0A` / `0x09` | Req / Resp | **Hardware Config Inquiry** | `F0 18 0F <dev> 55 0A F7` returns `0x09` listing installed SIMM/ROM IDs (e.g., XL-7 internal ROM ID `14` = `0E 00`), user bank sizes, and firmware metadata. |
| `0x0C` / `0x0B` | Req / Resp | **Fast Generic Name Scan** | `0x0C <type> <lsb> <msb> <rom_lo> <rom_hi>` queries a single preset/bank/instrument name (`0x0B` response, fixed 16-char ASCII space-padded `0x20`, **not** null-terminated). Lets a 128-slot bank scan finish in seconds instead of transferring `128 × ~1.6 KB` full dumps. |
| `0x11 0x04` / `0x10` | Req / Resp | **ROM-ID-Aware Preset Dump** | `0x11 0x04 <nn_lo> <nn_hi> <rom_lo> <rom_hi>` requests a specific bank/slot (with `7F 7F 00 00` targeting the live Edit Buffer). Returns a `36 B` `0x10 0x03` (open-loop) or `0x10 0x01` (closed-loop) header carrying `total_data_bytes` (`u28_le`), section counts, and `rom_id` (`u14_le`), followed by chunked `0x10 0x04`/`0x10 0x02` data packets (`≤244` payload bytes). |
| `0x01` | Bidir | **Live RAM Parameter Editing** | `0x01 <2K> [<id_L> <id_H> <val_L> <val_H>]...` edits the live Edit Buffer directly (`PRESET_SELECT = -1` / `7F 7F`, `LAYER_SELECT = -1` or `0..3`), `K=1` (`12 B = 3.84 ms`) steady-state or `K=1..4` with atomic context prefix. |
| `0x7F` / `0x7E` / `0x7C` / `0x7D` / `0x7B` | Handshake | **Closed-Loop Flow Control** | `ACK` (`0x7F`), `NAK` (`0x7E`), `WAIT` (`0x7C`), `CANCEL` (`0x7D`), and `EOF` (`0x7B`) govern closed-loop packetized transfers (`0x10 0x01`/`0x10 0x02`), allowing explicit retry on checksum mismatch and clean abort between packets. |
| `0x20` | Utility | **Copy Utility Command** | Spec-level copy command (`0x20`) exists for on-device copying between presets/layers/banks — noted for completeness; Hub-side software editing and pull/write use `0x11`/`0x10` so every write is deterministically backed up and verified. |
| `0A 01` | Post-Write | **Edit Unlock Footer** | Parameter ID `138` (`MULTIMODE_PRESET_ROM_ID`, wire `0A 01`) **MUST** be sent after uploading a preset dump to re-enable live editing, using the profile's pinned `$device_id` and restoring the target channel's **true ROM/User ID** (never hardcoding `dev=0x00` or `rom_id=00 00`). |

### 2.2 Naming, Flash Compaction & Memory Protect Quirks
- **`CAT:` 16-Character Naming Convention:** Proteus 2000 / XL-7 preset names are 16-character fixed-width ASCII (`0x20` padded), conventionally structured with a 3-letter category prefix separated by `:` (e.g., `bas:Acid Sub 04 ` / `CAT:Name`, parsed via `category_separator: ":"`).
- **Flash Memory & Compaction Pauses:** Unlike SRAM-backed synths, XL-7 User presets (`User Bank 0..3`, 512 slots total, `CC0=0, CC32=0..3`) live in **non-volatile Flash** (~100K write cycles). Repeated writes trigger front-panel ***"Compact Flash ROM"*** stalls. Live parameter tweaks and auditions **MUST NEVER** write to User Flash.
- **Upload Inter-Packet Pause:** Empirical Edisyn findings (`L2925`) show `100 ms` overflows hardware receive buffers even when front-panel `MIDI SysEx Pkt Delay = 0 ms`; `150 ms` is the minimum safe inter-packet pause for cold uploads.
- **Memory Protect:** User Flash writes require front-panel `Memory Protect = Off`. The Hub surfaces a clear checklist warning whenever `requires_memory_protect_off: true`.
- **Contrast with Earlier E-MU Generations (Proteus 1/2/3, Orbit, Morpheus):** Earlier E-MU modules lack the P2K family's decoupled **Edit Buffer** (`PRESET_SELECT = -1`), fast `0x0C`/`0x0B` name-query table, and ROM-ID-addressed `0x11 0x04` dumps — edits often target a patch slot directly, mapping them to simpler `S2` or `S1`/slot-overwrite behavior rather than `S3`.

---

## 3. Empirical 78-Synth Audit & Storage Tier Taxonomy

An audit of **78 synth implementations** in Edisyn (`eclab/edisyn`, representing the broadest open-source SysEx editor corpus available; the local mirror under `reference-repos/emu-profiles/edisyn/edisyn/synth/` contains 51 synth family directories) reveals clear structural convergence across 40+ years of MIDI hardware:

| Empirical Finding | Share of Audited Synths | Architectural Implication |
| :--- | :---: | :--- |
| Explicit single-slot patch write message | **61 / 78 (~78%)** | Declarative `write_frame` covers ~4 out of 5 synths cleanly. |
| Explicit single-slot dump request message | **62 / 78 (~79%)** | Automatic Backup-Before-Write and Pull & Edit are feasible on the vast majority of synths. |
| Bank-container-only write (no single-slot write) | **6–8 / 78 (~8–10%)** | Requires a first-class **`bank_container` splice-write** primitive (pull full bank → splice 1 slot → recompute checksum → write bank back). |
| No single-slot write (edit-buffer-only or CC/manual) | **~15–17 / 78 (~19–22%)** | Software-first persistence (`S0`/`S1`) guarantees every synth remains 100% usable without pretending hardware memory writes exist. |

### Storage Tier Taxonomy

| Tier Code | `storage.tier` Enum | Hardware Capability | Hub & UI Behavior |
| :---: | :--- | :--- | :--- |
| **`S0`** | `none` | CC/NRPN-only or unmapped SysEx storage. | Software Library only; Synth Memory tab auto-hidden. |
| **`S1`** | `edit_buffer_only` | Live RAM / temp Edit Buffer dump/write, no direct slot addressing. | Software Library + Pull/Push current Edit Buffer; no slot grid. |
| **`S2`** | `slot_read_write` | Direct single-slot read & write (no fast name-query opcode). | Full slot grid; full-dump scan (slower) + Pull & Edit + opt-in Backup-Before-Write. |
| **`S3`** | `slot_read_write_with_names` | Direct single-slot read & write **plus** dedicated fast name-query opcode. | Full slot grid + instant `Scan Names` + `CAT:` parsing + Pull & Edit + opt-in Backup-Before-Write. |
| **`S2-Bank`** | `bank_container` | Reads/writes an entire bank block (e.g., 32-voice `VMEM`). | Slot grid backed by **splice-write**: pull whole bank → backup → splice 1 slot → recompute checksum → write bank. |

---

## 4. The 6 Declarative Template Primitives & Safety Rules

Every storage tier is modeled with **zero executable script code** using six orthogonal YAML sections inside `storage:`:

1. **`tier` & `banks[]`** — Declares storage tier (`S0`–`S3` / `S2-Bank`), `verification` badge, and bank topology (`id`, `label`, `wire_id`, optional `rom_id`, `slot_start..slot_end`, `writable`, `medium: ram|flash|eeprom|rom`, `reserved_slots`, and optional `select_cc0`/`select_cc32`/`select_sysex`).
2. **`transfer`** — Wire framing strategy (`single_packet`, `multi_packet_chunked`, `multi_block_addressed`, or `bank_container`), `request_frame` / `write_frame` templates using `$device_id`, `$bank`, `$slot`, `$rom_id`, `$data`, `$checksum` tokens, optional `closed_loop` handshake bytes, Roland `blocks[]`, and `bank_container` stride geometry.
3. **`packing`** — Deterministic 7-bit-safe codec (`raw_7bit`, `word_14bit_le`, `word_14bit_be`, `nibblize_le`, `nibblize_be`, `packed_7to8_lsb`, `packed_7to8_msb`) with `payload_offset` and `unpacked_len`.
4. **`checksum`** — Pure checksum hook (`none`, `emu_ones_comp_7f_skip`, `roland_mod128_checksum`, `yamaha_twos_comp_7bit`, `sum_mod128`), `accept_7f_wildcard`, scope (`over: wire | unpacked`), and byte slice bounds (`start_offset`, `end_offset_from_end`).
5. **`name_query`** *(optional, enables `S3`)* — Fast name-only request/match frame (`request_frame`, `response_match`, `name_offset`, `name_len`, optional `category_separator` such as `":"`).
6. **`quirks` & `name_format`** — Hardware timing and post-write rituals (`pause_after_write_ms`, `inter_packet_pause_ms`, `post_write_action: none | emu_unlock_footer | request_edit_buffer`, `requires_memory_protect_off`) plus fixed-width ASCII patch naming (`offset`, `length`, `encoding: ascii_fixed`, `uppercase`, `fixed_chars`, `ascii_offset`).

### Non-Negotiable Safety Rules
- **`preserve_unknown_bytes: true` (Default ON):** When mutating parameters inside a pulled hardware dump, the engine copies the full unpacked byte array from the original slot/bank dump and **patches only offsets declared in `field_map[]` and `name_format`**. Unmapped, undocumented, reserved, or future-firmware bytes are preserved bit-for-bit, preventing silent corruption of parameters a profile hasn't mapped yet.
- **Automatic Backup-Before-Write:** Before executing any non-dry-run `POST /v1/instruments/{inst_id}/hw/write`, the Hub **MUST** request the target slot's (or bank container's) current raw SysEx bytes, store them in SQLite with a `backup_id`, and return that `backup_id` so the user can trigger `POST /v1/instruments/{inst_id}/hw/restore-backup` in one click.
- **Write Guards:** Read-only banks (`writable: false`, e.g., factory ROM) and `reserved_slots` (e.g., Tier 2B scratch slots `User Bank 3 [112..127]`) are rejected with `SLOT_READ_ONLY`. Writes while `experimental_hw_write` is disabled (or missing `allow_hw_write: true`) are rejected with `HARDWARE_WRITE_DISABLED`.

---

## 5. Official Beta Core Synth Roster & Rationale

The Official Beta roster intentionally spans **every storage tier, packing codec, checksum family, and hardware quirk** while prioritizing **emulation-resistant, menu-diving hardware** where a dedicated modern screen + DAW total recall delivers the highest real-world payoff:

| Synth | Storage Tier | Codec & Checksum | Key Protocol / Quirk Covered | Strategic Rationale |
| :--- | :---: | :--- | :--- | :--- |
| **E-MU XL-7 Command Station** | **`S3`** (`slot_read_write_with_names`) | `word_14bit_le` + `emu_ones_comp_7f_skip` | `multi_packet_chunked`, `0x0C`/`0x0B` fast scan, `0x0A`/`0x09` discovery, `150 ms` pause, `0A 01` unlock footer, Flash compaction, `CAT:` names | Reference Synth #1. Proprietary G-chip ASIC + 16-track physical workflow; low emulation risk. |
| **E-MU Proteus 2000** | **`S3`** (`slot_read_write_with_names`) | `word_14bit_le` + `emu_ones_comp_7f_skip` | Same P2K engine as XL-7, with **2× MIDI IN (`A/B`, 32 channels)** and rack ROM SIMM discovery | Immediate family multiplier validating multi-port/32-part profile reuse. |
| **Roland JV-1080** | **`S3`** (`slot_read_write_with_names`) | `raw_7bit` + `roland_mod128_checksum` | `multi_block_addressed` 4-byte `RQ1`/`DT1` across Common + Tone blocks | Engineering validation for Roland's ubiquitous 4-byte checksummed architecture across JV/XP/XV/D-50/MKS lines. |
| **Oberheim Matrix-1000** | **`S2`** (`slot_read_write`) | `nibblize_le` + `sum_mod128` | Slow legacy DIN pacing, 1-way/minimal-panel analog rack (`two_way: false` workflow fallback) | Real analog polysynth with notorious numeric-keypad editing pain; low emulation risk. |
| **Waldorf Blofeld** | **`S2`** (`slot_read_write`) | `raw_7bit` + `sum_mod128` (optional `0x7F` wildcard) | `single_packet` dump, post-write LCD/buffer pause & `request_edit_buffer` quirk | Modern deep wavetable desktop synth with compact screen and strong community demand. |
| **Sequential / DSI Prophet Rev2** | **`S2`** (`slot_read_write`) | `packed_7to8_lsb` + `none` (optional) | MS-bit-stripped 7→8 packing (matching `P12-Librarian` `pack.rs`) + NRPN live editing | Validates 7-to-8 bit-packing used across modern Sequential/DSI analog-hybrid polysynths. |
| **Yamaha TX81Z** | **`S2-Bank`** (`bank_container`) | `raw_7bit` + `yamaha_twos_comp_7bit` | 32-voice `VMEM` bank container **splice-write** + bitfield operator packing | Proves `bank_container` works cleanly for classic FM racks without dedicated single-slot writes; low–medium emulation risk. |
| **Generic CC Synth** | **`S0`** (`none`) | `raw_7bit` + `none` | Software-only library, CC-only live editing, no hardware dump/write | Zero-friction starter template for modern or vintage CC-only gear and community contributors. |

### Why DSP56300-Emulated Synths Are Deprioritized for Core Effort
As documented in [competitor-research.md §2.7](competitor-research.md), cycle-accurate open-source emulators (*The Usual Suspects / gearmulator*: **Osirus** / **OsTIrus** for Access Virus, **Vavra** for Waldorf microQ, **Xenia** for Microwave II/XT, **Nodal Red 2x** for Nord Lead 2X, and **JE8086** for Roland JP-8000/8080) already offer free, bit-exact VST3/AU/CLAP substitutes that cannibalize hardware-editor demand for those models. Official core engineering stays focused on **emulation-resistant hardware** (custom ASIC ROMplers, real analog racks, complex FM modules), while the declarative YAML format and starter templates let community PRs add Virus, microQ, or JP-80x0 profiles effortlessly.
