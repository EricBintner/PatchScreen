# PatchScreen Open Standard Specification — v0.1 & Additive v0.2 Extensions

> **Status:** Draft v0.1 + Additive v0.2 (`storage:` & `patchscreen.overlay/v1`) | **Date:** December 2026  
> **Licenses:** Specification & schemas **`CC0-1.0`** (Public Domain Dedication) · Reference implementations & community profiles **`MIT OR Apache-2.0`**  
> **Companion Docs:** [PLAN.md](PLAN.md) · [patchscreen-research-and-architecture.md](research/patchscreen-research-and-architecture.md) · [xl7-original-question-and-guide.md](research/xl7-original-question-and-guide.md)

---

## 1. Purpose, Philosophy & Open Licensing

### 1.1 Mission
**PatchScreen** defines a minimal, open standard for turning **vintage 5-pin DIN MIDI synthesizers** into modern, tactile studio instruments using **repurposed idle screens** (old Intel iMacs, laptops, 10-year-old iPads/tablets, Raspberry Pis) alongside modern DAWs—starting with the **E-MU XL-7 Command Station** as Reference Synth #1.

### 1.2 The Strict Decoupling Rule
Legacy open-source editors (e.g., *Ctrlr*, *Edisyn*) coupled **raw SysEx byte logic** directly to **UI widget code**, forcing UI designers to learn manufacturer byte packing and checksums. This specification enforces a hard boundary between three independent contracts:

| Standard Layer | Schema ID | Responsibility | Explicitly Forbidden |
| :--- | :--- | :--- | :--- |
| **1. Synth Profile** | `patchscreen.profile/v0.1` | Hardware truth: MIDI/SysEx codecs, addressing, dump state machines, semantic parameter blocks, golden byte tests. | Pixel coordinates, CSS, fonts, visual skinning, ROM/firmware blobs. |
| **2. Wire Protocol** | `patchscreen.wire/v0.1` | Transport between a single-owner **Hub** and any **UI Screen**, **DAW Bridge**, or **CLI** over HTTP + WebSockets (+ compact 12-byte binary frames). | Exposing raw 5-pin DIN MIDI ports to UI clients or DAW plugins. |
| **3. UI Package** | `patchscreen.ui/v0.1` | Drop-in static web frontends (Default Auto-UI or bespoke community faceplates) plus portable single-instrument screen behavior. | Client-side WebMIDI/WebUSB, SysEx framing, bit-packing, checksum math. |

Because **all MIDI I/O terminates at the Hub**, anyone can build:
- A **new synth profile** (YAML + golden byte tests) and immediately receive a working, touch-friendly screen.
- A **new UI skin** (HTML/CSS/Canvas/SVG, Svelte/React, native SwiftUI, or TouchOSC adapter) against `patchscreen.wire/v0.1` without touching MIDI or SysEx.

### 1.3 Licensing & Legal Hygiene
- This specification (`SPEC.md`) and its future JSON Schema files are dedicated to the public domain under **`CC0-1.0`** so anyone may implement Hubs, Profiles, DAW Bridges, or UIs—open-source or commercial—without friction.
- Reference implementations and official profiles use **`MIT OR Apache-2.0`**.
- **Strict Legal Hygiene Rule:** Profiles, UI packages, and Hub distributions **MUST NOT** bundle or redistribute copyrighted factory ROM waveforms, firmware binaries (e.g., `.dli` files), or proprietary factory SysEx patch banks. Profiles contain only clean-room parameter metadata, protocol mappings, and UI block semantics; users import or dump their own patch data.

### 1.4 Terminology
The keywords **MUST**, **MUST NOT**, **SHOULD**, **SHOULD NOT**, and **MAY** carry normative meaning as in RFC 2119.

---

## 2. Part 1: Open Synth Profile Standard (`patchscreen.profile/v0.1`)

### 2.1 File Naming, CSV Parameter Tables & Validation
- Profile files **MUST** use UTF-8 YAML with the filename convention `<manufacturer>_<model>.synth.yaml` (e.g., `emu_xl7.synth.yaml`, `roland_jv1080.synth.yaml`).
- Large parameter tables **MAY** reside in an adjacent CSV file declared via top-level **`param_table_csv`** (relative filename within the same directory as the YAML profile; absolute paths and `..` path-traversal segments **MUST** be rejected) and referenced by parameters via `param_id_ref`.
- **Normative `param_table_csv` Format:** UTF-8, RFC 4180 CSV with LF or CRLF line endings and a mandatory header row. Additional optional columns **MAY** be present and **MUST** be ignored by older Hubs:

  | Column | Required | Type / Format | Normative Semantics |
  | :--- | :---: | :--- | :--- |
  | `param_id_ref` | Yes | `string` | Unique lookup key referenced by `parameters[].param_id_ref` (e.g., `P2K_SPEC_LAYER_FILTER_FREQ`). |
  | `param_id_dec` | Yes | `int` | Canonical decimal hardware parameter ID (e.g., `1028`). |
  | `param_id_wire_hex` | Yes | `hex bytes` | Space-separated uppercase/lowercase 7-bit hex bytes matching the profile codec's `id_encoding` (e.g., `04 08`). |
  | `spec_name` | Yes | `string` | Manufacturer specification symbol (e.g., `PRESET_ARP_NOTE`). |
  | `min` | Yes | `int` | Inclusive raw hardware minimum. |
  | `max` | Yes | `int` | Inclusive raw hardware maximum. |
  | `default` | Yes | `int` | Safe default value (`min <= default <= max`). |
  | `signed` | Yes | `bool` | `true` \| `false` (must agree with `min < 0` when value encoding is signed). |
  | `scope` | Yes | `enum` | `global` \| `multi` \| `preset_common` \| `layer` (determines which `addressing` context tuple is required). |
  | `layer_context` | Yes | `int` | `-1` for global/common/all-layers parameters, or `0..3` for Layer 1–4 parameters (`scope == "layer"`). |
  | `notes` | No | `string` | Human-readable spec notes, citations, or unit hints. |

- **Shared-ID Layer Expansion Rule:** On synths whose layers share identical hardware wire IDs gated by a context selector (e.g., E-MU Proteus 2000/XL-7 `1538` Filter Freq across Layers 1–4, gated by `LAYER_SELECT` `898`), `param_table_csv` **MUST** expand each layer into its own row with a unique `param_id_ref` (e.g., `P2K_SPEC_L1_FILTER_FREQ`..`P2K_SPEC_L4_FILTER_FREQ`) and explicit `layer_context` (`0..3`). Each row maps to a distinct `parameters[]` entry (`layer1.*`..`layer4.*`) with a unique `index: u16`, so the compact 12-byte `0x53` binary wire frame needs **zero extra `layer` byte**.
- A conformant Hub **MUST** validate profiles against the schema, verify every `param_id_ref` exists and matches its `id_encoding` byte representation (`param_id_dec` ↔ `param_id_wire_hex`), validate `layer_context` (`-1` or `0..3` matching `scope`), confirm `min <= default <= max`, and run all `golden_tests[]` (both `"encode"` and `"decode"`) before activating the profile. Failing profiles **MUST** be rejected without affecting healthy profiles.

### 2.2 Top-Level Schema Structure

| Section | Required | Key Fields & Normative Semantics |
| :--- | :---: | :--- |
| **`schema`** | Yes | Literal string `"patchscreen.profile/v0.1"`. |
| **`meta`** | Yes | `id` (unique reverse-dot / `vendor.model`), `manufacturer`, `model`, `family`, `profile_version` (SemVer), `license` (SPDX), `rom_disclaimer`. |
| **`param_table_csv`** | No | Relative UTF-8 filename of the adjacent RFC 4180 CSV parameter table resolved by `param_id_ref` (see §2.1). |
| **`capabilities`** | Yes | `two_way` (`bool`), `multitimbral_parts` (`1..32`), `midi_inputs` (`u8`, e.g., `1` on XL-7 vs `2` on P2K rack), `midi_outputs` (`u8`), `edit_buffer_mode` (`live_ram` \| `temp_memory_area` \| `patch_slot_overwrite`), **`edit_buffer_scope`** (`"single_shared"` \| `"per_part"` \| `"single_part"`), **`user_storage_type`** (`"ram"` \| `"flash"` \| `"eeprom"` \| `"none"`), **`scratch_user_slots`** (optional `{ enabled_by_default, bank_cc0?, bank_cc32?, slot_start, slot_end, global_index_start, global_index_end, requires_memory_protect_off }`), `sysex_device_id` (`{ min, max, default, broadcast?, allow_broadcast_writes: false, allow_broadcast_dump_requests: false, identity_inquiry_only: true }`), `batch_edit` (`{ enabled, max_pairs_playing, max_pairs_idle, spec_hard_max_pairs }`), `packet_delay_ms` (`{ min, max, default, safe_fallback, dump_upload_min_ms? }`), `max_sysex_bps_playing` (default `625` = 20% of `3,125 B/s`), `max_sysex_bps_idle` (default `1250` = 40%), `supports_running_status` (`bool`). |
| **`setup_checklist`** | No | Array of `{ id, label, required, why? }` rendered on first connection to verify front-panel settings (e.g., `Multi`, `Rechannelize = Never`, `Local Control = Off`, optional `Memory Protect = Off` for Tier 2B scratch slots). |
| **`addressing`** | Yes | `strategy`: `stateful_context_select` (e.g., E-MU channel/preset/layer select) \| `hierarchical_4byte_addr` (e.g., Roland DT1/RQ1) \| `channel_indexed` \| `single_part`, plus strategy-specific fields (`channel_select_param_id_wire`, `preset_select_param_id_wire`, `layer_select_param_id_wire`, `part_base_offset`: `1` so `wire_ch = part - 1`, `edit_buffer_preset_value`, `all_layers_value`). |
| **`codecs`** | Yes | Named MIDI/SysEx/CC/NRPN encoding templates defining `kind`, byte `frame[]` templates, `id_encoding`, `val_encoding`, and optional `checksum` hook. |
| **`dumps`** | No | Named dump state machines: `mode` (`open_loop` \| `closed_loop_ack` \| `manual_receive_only`), `request[]`, `header_match[]`, `max_packet_bytes`, `checksum`, `timeout_ms`, `header_fields[]`. |
| **`semantic_blocks`** | Yes | Ordered array of device-agnostic UI block descriptors (see §2.4). Contains **zero** pixel coordinates or styling. |
| **`parameters`** | Yes | Canonical parameter list (see §2.5). Each parameter carries a stable `u16` `index` (`0..65535`) for compact binary wire frames. |
| **`golden_tests`** | Yes | Byte-exact encode/decode assertions (`name`, `direction`: `"encode"` \| `"decode"`, `inputs` / `input_hex`, `initial_context?`, `expected_hex` or `expected_values` + `expected_context?`). Minimum 1 `"encode"` test per SysEx codec used and at least 1 `"decode"` test per `stateful_context_select` profile. |

### 2.3 Built-In Pure Transform & Checksum Hooks
To keep profiles portable across macOS, Linux, Windows, and WASM without executing arbitrary native code, conformant Hubs **MUST** implement these pure deterministic hooks (validating every MIDI data byte `b <= 0x7F` on decode):

| Hook Name | Category | Normative Encode & Decode Behavior |
| :--- | :--- | :--- |
| `u7` | Value | Enc: `[val & 0x7F]` (`0..127`). Dec: `b0`. |
| `i7_offset64` | Value | Enc: `[(val + 64) & 0x7F]` (`-64..+63`). Dec: `b0 - 64`. |
| `u14_le` / `u14_be` | Value | 14-bit unsigned (`0..16383`). LE Enc: `[val & 0x7F, (val >> 7) & 0x7F]`; LE Dec: `(b1 << 7) \| b0`. BE swaps byte order. |
| `i14_twos_comp_le` | Value | E-MU 14-bit signed 2's complement (`-8192..+8191`), LSB-first. Enc: `u = val & 0x3FFF; [u & 0x7F, (u >> 7) & 0x7F]` (e.g., `-1` → `[0x7F, 0x7F]`, `-36` → `[0x5C, 0x7F]`). Dec: `raw = (b1 << 7) \| b0; raw >= 8192 ? raw - 16384 : raw`. |
| `u28_le` | Value | 28-bit unsigned (`0..268435455`), four 7-bit bytes LSB-first. Dec: `(b3 << 21) \| (b2 << 14) \| (b1 << 7) \| b0`. |
| `nibblize_le` / `nibblize_be` | Value | 8-bit byte (`0..255`) split into two 4-bit MIDI-safe nibbles (`0x00..0x0F`). LE Enc: `[val & 0x0F, (val >> 4) & 0x0F]`; LE Dec: `(b1 << 4) \| b0`. BE swaps nibble order. |
| `ascii_fixed` | Value | Fixed-length 7-bit ASCII string (space-padded `0x20` on encode; trailing spaces trimmed on decode). |
| `emu_ones_comp_7f_skip` | Checksum | 1's complement of the **7-bit arithmetic sum** (**NOT XOR!**) over data payload bytes only (dump headers like `10 03` carry no checksum; on `10 04`/`10 02` packets, checksum covers `packet[9..len-2]`). Enc: `(~(sum(bytes) & 0x7F)) & 0x7F` (equiv. `0x7F - (sum(bytes) & 0x7F)`). Dec valid iff `(rx <= 0x7F) && ((rx == 0x7F) \|\| (rx == ((~(sum(bytes) & 0x7F)) & 0x7F)))`. Edge cases: `(sum & 0x7F) == 0x00` yields `0x7F` (overlaps P2K "ignore checksum" sentinel); `(sum & 0x7F) == 0x7F` wraps to `0x00` (checked strictly, **not** a wildcard). |
| `roland_mod128_checksum` | Checksum | Enc: `(128 - (sum(bytes) % 128)) & 0x7F` (evaluates to `0x00` when remainder is `0`). Dec valid iff `((sum(bytes) + rx) % 128) == 0`. |
| `yamaha_twos_comp_7bit` | Checksum | Enc: `(-sum(bytes)) & 0x7F` (DX/TX family). Dec valid iff `((sum(bytes) + rx) & 0x7F) == 0`. |

*Reserved extension:* Exotic vintage bit-packing formats **MAY** reference an optional sandboxed **`wasm_hook`** module in a future revision (`v0.2+`). Hubs **MUST NOT** execute un-sandboxed scripts from profile files.

#### Deterministic Stateful SysEx Decode & Atomic TX Rules (`strategy: stateful_context_select`)
Because E-MU Proteus/XL-7 parameter edit frames omit the target channel, preset, and layer inside individual `(id, val)` pairs, a conformant Hub **MUST** decode incoming SysEx and serialize outbound `Q2` frames deterministically:
1. **Separate TX & RX Contexts:** Maintain an independent `rx_context` per `(port, device_id)` (`{ active_channel: int|null, active_preset: int|null, active_layer: int|null, last_ctx_ts_ms: u64 }`), completely separate from the Hub's outbound `tx_context`. Both initialize to `null` (unknown) on Hub start, port reconnect, or device reset. *(Per E-MU spec, remote `PRESET_SELECT` / `LAYER_SELECT` track independently of the hardware front panel.)*
2. **Atomic Context-Prefixed `Q2` TX Framing:** `tx_context` **MUST** live **inside the `Q2` wire serializer** (never emitted as separate racing SysEx messages ahead of a parameter edit). When serializing a dequeued parameter edit, the serializer **atomically prepends only the changed context pair(s)** (`01 01` channel, `01 07` preset, `02 07` layer — sourced from the expanded parameter's `layer_context`) inside the **same** `param_edit` SysEx packet:
   - Steady-state (context matches `tx_context`): **`K = 1`** (`12 B = 3.84 ms` max HOL)
   - Layer change only: **`K = 2`** (`16 B = 5.12 ms`)
   - Preset + Layer change: **`K = 3`** (`20 B = 6.40 ms`)
   - Full Ch + Preset + Layer change: **`K = 4`** (`24 B = 7.68 ms` max HOL on context switch)
   - This prevents any round-robin race across channels or layers.
3. **Strict Left-to-Right Evaluation (RX):** Decode `(id, val)` pairs inside batched frames (`K > 1`) sequentially from index `0` to `K - 1`. If pair `i` decodes as a context-select parameter (`channel_select`, `preset_select`, or `layer_select`), update `rx_context` **immediately** before decoding pair `i + 1` in the same frame.
4. **Zero-Based Wire → 1-Based Part Mapping:** Map `wire_ch` (`0..15` on XL-7) to canonical `part = wire_ch + 1` (`1..16`). Global/common parameters use `part = 0`.
5. **Broadcast Layer Semantics:** When `active_layer == -1` (all layers), a decoded layer-scoped parameter fans out across all layers (`0..3`) in Shadow State and records `layer_scope: "all"`.
6. **Unknown Context Fail-Safe:** If a context-dependent parameter arrives while its required context field (`active_channel`, `active_preset`, or `active_layer`) is `null`, the Hub **MUST NOT** guess channel `1` or layer `1`. It **MUST** log a diagnostic warning, leave Shadow State uncorrupted, and (if `two_way: true`) MAY queue a targeted `param_request` to resolve the active context.
7. **Device ID `0x7F` Refusal:** Hubs **MUST** pin a unicast `device_id` (`0x00..0x7E`) for all parameter writes, parameter requests, and dump requests. Broadcast `0x7F` is permitted **only** for Universal Device Inquiry (`F0 7E 7F 06 01 F7`).

### 2.4 Canonical `semantic_blocks` Vocabulary
A profile groups its parameters into semantic blocks so any universal UI knows how to lay out the instrument without custom per-synth code:

| Block Type | Purpose | Typical Child Roles |
| :--- | :--- | :--- |
| `track_strip` | Multitimbral channel/part selector (e.g., 16 MIDI channels) | `part_select`, `part_enable`, `part_level`, `part_pan`, `program` |
| `knob_bank` | Mirrors physical real-time knobs (e.g., XL-7's 16 knobs in Quick Edit / Mixer modes) | `slot_0..slot_N` |
| `filter` | Filter response curve & controls (supports Z-Plane / TVF / analog LPF) | `type`, `cutoff`, `resonance`, `env_amount`, `key_track` |
| `envelope_dahdsr` | 6-stage DAHDSR graphic envelope | `delay`, `attack`, `hold`, `decay`, `sustain`, `release` |
| `envelope_adsr` | 4-stage ADSR graphic envelope | `attack`, `decay`, `sustain`, `release` |
| `lfo` | Low-frequency oscillator | `shape`, `rate`, `sync`, `delay`, `variation` |
| `mod_matrix` | Patch-cord / modulation routing table | `source`, `destination`, `amount` |
| `arpeggiator` | Arp settings | `pattern`, `velocity`, `duration`, `gate`, `mode` |
| `effects` | Global/insert FX processors | `fx_type`, `send_a`, `send_b`, `param_1..N` |
| `mixer` | Multi-channel volume/pan/aux overview | `volume`, `pan`, `aux_send` |
| `patch_browser` | Librarian search, tags, RAM audition trigger | *(backed by Hub SQLite + FTS5)* |

### 2.5 Parameter Entry Fields (`parameters[]`)

| Field | Type | Required | Description |
| :--- | :--- | :---: | :--- |
| `id` | `string` | Yes | Canonical dot-path identifier (e.g., `layer1.filter.cutoff`). Stable across patch versions. |
| `index` | `u16` | Yes | Stable integer index (`0..65535`) scoped to this profile version for 12-byte binary wire frames (`patchscreen.wire/v0.1`). |
| `block` | `string` | Yes | `id` of a declared entry in `semantic_blocks[]`. |
| `role` | `string` | No | Semantic role inside the block (e.g., `cutoff`, `resonance`, `attack`). |
| `label` | `string` | Yes | Full human-readable name (e.g., `"Filter Freq"`). |
| `short_label` | `string` | No | Compact label for tight/mobile knobs (e.g., `"Cutoff"`). |
| `value_type` | `enum` | Yes | `"int"` \| `"enum"` \| `"bool"` \| `"str"`. |
| `range` | `[int, int]` | Yes | Inclusive raw hardware value bounds (e.g., `[0, 127]` or `[-64, 63]`). |
| `default` | `int\|bool\|str` | Yes | Safe default value. |
| `unit` | `string` | No | Display unit (`"Hz"`, `"dB"`, `"%"`, `"ms"`, `"st"`, etc.). |
| `enum_values` | `string[]` | If `enum` | Ordered display labels mapped to raw integer values. |
| `display_map` | `object` | No | Optional non-linear display formatting metadata (e.g., log Hz curve) — purely presentational. |
| `codec_ref` | `string` | Yes | References an entry in `codecs`. |
| `layer_context` | `int` | Yes | `-1` for global/common/all-layers params, or `0..3` for Layer 1–4 params (populated from CSV `layer_context` when `param_id_ref` is used). |
| `param_id_wire` / `addr_4b` | `byte[]` | Per codec | Strategy-specific hardware parameter ID or memory address (or `param_id_ref` into CSV). |
| `fast_path_cc` | `u8` | No | Optional MIDI CC (`0..119`) enabling 3-byte `0.96 ms` dispatch (4× cheaper than 12-byte SysEx) when 7-bit suffices. |
| `fast_path_nrpn` | `u16` | No | Optional NRPN address if supported. |
| `automatable_priority` | `0..3` | Yes | `0` = non-automatable utility, `1` = default DAW automation slot (first 128), `2` = secondary, `3` = deep/rare. |

### 2.6 Normative Reference Profile #1 — E-MU XL-7 (`emu_xl7.synth.yaml`)

Based on the verified *E-MU Proteus 2000 Family MIDI SysEx Specification v2.2* and Edisyn `EmuProteus2000.java` / `Proteusific` source audit (`F0 18 0F <dd> 55`, LSB-first 14-bit word pairs, 12-byte single edit = `3.84 ms`, batched `8 + 4K` bytes, `01 01` `MULTIMODE_CHANNEL_SELECT` ID `129`, `07 01` `MULTIMODE_CHANNEL_ENABLE` ID `135`, `0A 01` `MULTIMODE_PRESET_ROM_ID` ID `138`, `01 07` `PRESET_SELECT` ID `897` where `-1` = Edit Buffer, `02 07` `LAYER_SELECT` ID `898` where `-1` = All / `0..3` = Layers 1–4, `04 08` `PRESET_ARP_NOTE` ID `1028`, `05 08` `PRESET_ARP_VEL` ID `1029`, `02 0C` Layer Filter Freq ID `1538` [`0..255`], `03 0C` Layer Filter Q ID `1539` [`0..127`], `10 03` Open-Loop Preset Dump Header).

> **Hardware Physics Note:** Unlike the Proteus 2000 rack (dual `MIDI IN A/B`, 32 incoming channels), the **XL-7 Command Station has 1× physical `MIDI IN` (16 incoming channels)** and 2× `MIDI OUT A/B`. It exposes **one single shared Preset Edit Buffer** (not 16) and stores its 512 User presets (`User Bank 0..3`, `CC0=0, CC32=0..3`) in **non-volatile Flash** (~100K write cycles, triggers *"Compact Flash ROM"* pauses — **never** auto-write Flash during live tweaks or auditions).

```yaml
schema: patchscreen.profile/v0.1
meta:
  id: emu.xl7_command_station
  manufacturer: E-MU Systems
  model: XL-7 Command Station
  family: proteus_2000
  profile_version: 0.1.0
  license: MIT OR Apache-2.0
  rom_disclaimer: "No factory ROM waveforms, firmware, or copyrighted banks bundled."

param_table_csv: emu_xl7_params.csv   # RFC 4180 table resolved by param_id_ref (§2.1)

capabilities:
  two_way: true
  multitimbral_parts: 16           # XL-7 has 1x physical MIDI IN (P2K rack has In A/B = 32)
  midi_inputs: 1
  midi_outputs: 2                  # Out A / Out B
  edit_buffer_mode: live_ram
  edit_buffer_scope: single_shared # ONE shared 4-layer Preset Edit Buffer across all parts
  user_storage_type: flash         # Non-volatile Flash (no battery); never auto-write on live tweak
  scratch_user_slots:              # Opt-in Tier 2B multi-part deep-edit recall cache
    enabled_by_default: false
    bank_cc0: 0
    bank_cc32: 3                   # User Bank 3 (slots 112..127 -> global User 496..511)
    slot_start: 112
    slot_end: 127
    global_index_start: 496
    global_index_end: 511
    requires_memory_protect_off: true
  sysex_device_id:
    min: 0x00
    max: 0x7E
    default: 0x00
    broadcast: 0x7F
    allow_broadcast_writes: false
    allow_broadcast_dump_requests: false
    identity_inquiry_only: true    # 0x7F permitted ONLY for F0 7E 7F 06 01 F7
  batch_edit:
    enabled: true
    max_pairs_playing: 1           # 1 param edit steady-state (12 B = 3.84 ms); atomic ctx prefix allows K=1..4 (12–24 B = 3.84–7.68 ms) on switch
    max_pairs_idle: 8              # K=8 (40 B = 1.60 ms/param) when stopped & idle >150 ms
    spec_hard_max_pairs: 41        # 41 pairs = 164 pair bytes / 172 B framed (244 B is bulk-dump payload cap)
  packet_delay_ms: { min: 0, max: 8000, default: 0, safe_fallback: 50, dump_upload_min_ms: 150 } # Edisyn L2925 empirical: 150 ms ok, 100 ms overflows even @ Pkt Delay = 0 ms
  max_sysex_bps_playing: 625       # 20% of 3,125 B/s wire (~52 single edits/s)
  max_sysex_bps_idle: 1250         # 40% when Q1 idle >100 ms
  supports_running_status: true

setup_checklist:
  - { id: midi_mode,    label: "MIDI Mode",            required: "Multi", why: "Independent 16-part multitimbral control." }
  - { id: rechannelize, label: "Rechannelize MIDI In", required: "Never", why: "Prevents forcing all channels onto one track." }
  - { id: local_ctrl,   label: "Local Control",        required: "Off",   why: "Prevents doubled notes when MIDI Out is looped back." }
  - { id: pkt_delay,    label: "MIDI SysEx Pkt Delay", required: "0 ms",  why: "Raise to 20–50 ms if bulk dumps drop packets." }
  - { id: mem_protect,  label: "Memory Protect",       required: "On (Off only for Tier 2B scratch slots)", why: "Protects User Flash unless explicitly opting into Tier 2B deep recall." }

addressing:
  strategy: stateful_context_select
  part_base_offset: 1                          # Canonical part 1..16 <-> wire_ch 0..15 (wire_ch = part - 1)
  channel_select_param_id_wire: [0x01, 0x01]   # ID 129: MULTIMODE_CHANNEL_SELECT (0..15 on XL-7)
  preset_select_param_id_wire: [0x01, 0x07]    # ID 897: PRESET_SELECT (-1..255; -1 = Edit Buffer)
  layer_select_param_id_wire: [0x02, 0x07]     # ID 898: LAYER_SELECT (-1..3; -1 = All, 0..3 = Layers 1-4)
  edit_buffer_preset_value: -1
  all_layers_value: -1

codecs:
  param_edit:
    kind: sysex
    # F0 18 0F <dev> 55 01 <word_pair_count=2*K> [<id_L> <id_H> <val_L> <val_H>]... F7
    frame: [0xF0, 0x18, 0x0F, "$device_id", 0x55, 0x01, "$pair_count_2xK", "$pairs", 0xF7]
    id_encoding: u14_le
    val_encoding: i14_twos_comp_le
    batch_group_by: frame
  param_request:
    kind: sysex
    # F0 18 0F <dev> 55 02 <id_count=K> [<id_L> <id_H>]... F7  (0x01 for 1 param ID)
    frame: [0xF0, 0x18, 0x0F, "$device_id", 0x55, 0x02, "$id_count", "$ids", 0xF7]
    id_encoding: u14_le
  cc_fast:
    kind: midi_cc                  # 3 bytes = 0.96 ms (4x faster than 12 B SysEx)

dumps:
  preset_edit_buffer:
    mode: open_loop                # Subcommand 0x03 (Closed-loop ACK = 0x01)
    request: [0xF0, 0x18, 0x0F, "$device_id", 0x55, 0x11, 0x03, "$preset_lo", "$preset_hi", 0xF7]
    header_match: [0xF0, 0x18, 0x0F, "$device_id", 0x55, 0x10, 0x03]
    max_packet_bytes: 255          # <=244 payload bytes (81.6 ms/pkt on wire)
    upload_inter_packet_pause_ms: 150  # Empirical minimum (Edisyn L2925): 100 ms overflows HW even when Pkt Delay = 0 ms
    unlock_footer:                 # Post-upload edit unlock (Edisyn L2915–2918 fix): NEVER hardcode dev=0x00 or ROM ID=00 00!
      param_id_wire: [0x0A, 0x01]  # ID 138: MULTIMODE_PRESET_ROM_ID (channel-scoped; restore target channel's true ROM/User bank ID)
      restore_channel_rom_id: true # e.g., 0E 00 for XL-7 ROM ID 14, 00 00 for User / Tier 2B scratch slots
      use_profile_device_id: true
    checksum: emu_ones_comp_7f_skip
    timeout_ms: 2500
    header_fields:
      - { name: preset_num,        enc: u14_le }
      - { name: total_data_bytes,  enc: u28_le }
      - { name: n_common_general,  enc: u14_le }
      - { name: n_reserved,        enc: u14_le }
      - { name: n_common_fx,       enc: u14_le }
      - { name: n_common_link,     enc: u14_le }
      - { name: n_layers,          enc: u14_le }
      - { name: n_layer_general,   enc: u14_le }
      - { name: n_layer_filter,    enc: u14_le }
      - { name: n_layer_lfo,       enc: u14_le }
      - { name: n_layer_env,       enc: u14_le }
      - { name: n_layer_patchcord, enc: u14_le }
      - { name: rom_id,            enc: u14_le }

semantic_blocks:
  - { id: tracks, type: track_strip,     label: "16 MIDI Channels (Multi Mode)" }
  - { id: knobs,  type: knob_bank,       label: "Quick Edit / Mixer Knobs", modes: ["quick_edit", "mixer"] }
  - { id: zplane, type: filter,          label: "Z-Plane Filter (Layers 1–4)" }
  - { id: envs,   type: envelope_dahdsr, label: "Vol / Filter / Aux Envelopes", count: 3 }
  - { id: lfos,   type: lfo,             label: "LFO 1–2", count: 2 }
  - { id: cords,  type: mod_matrix,      label: "24 PatchCords", slots: 24 }
  - { id: arp,    type: arpeggiator,     label: "Arpeggiator" }
  - { id: lib,    type: patch_browser,   label: "ROM / User / Snapshot Library" }

parameters:
  - id: multitimbral.channel_select
    index: 0
    block: tracks
    role: part_select
    label: "Active Channel"
    value_type: int
    range: [0, 15]                 # XL-7 single DIN In: Ch 1..16 (0..15)
    default: 0
    codec_ref: param_edit
    param_id_wire: [0x01, 0x01]    # P2K verified ID 129 (MULTIMODE_CHANNEL_SELECT)
    automatable_priority: 0

  - id: multitimbral.channel_enable
    index: 1
    block: tracks
    role: part_enable
    label: "Channel Enable"
    value_type: bool
    range: [0, 1]
    default: 1
    codec_ref: param_edit
    param_id_wire: [0x07, 0x01]    # P2K verified ID 135 (MULTIMODE_CHANNEL_ENABLE)
    automatable_priority: 2

  - id: edit.preset_select
    index: 4
    block: tracks
    role: preset_context
    label: "Edit Preset Select"
    value_type: int
    range: [-1, 255]               # -1 = Edit Buffer (i14_twos_comp_le -> 7F 7F)
    default: -1
    codec_ref: param_edit
    param_id_wire: [0x01, 0x07]    # P2K verified ID 897 (PRESET_SELECT)
    automatable_priority: 0

  - id: edit.layer_select
    index: 5
    block: zplane
    role: layer_context
    label: "Edit Layer Select"
    value_type: int
    range: [-1, 3]                 # -1 = All Layers, 0..3 = Layers 1–4
    default: 0
    codec_ref: param_edit
    param_id_wire: [0x02, 0x07]    # P2K verified ID 898 (LAYER_SELECT)
    automatable_priority: 0

  - id: arp.note
    index: 2
    block: arp
    role: note
    label: "Arp Note"
    short_label: "Note"
    value_type: int
    range: [1, 19]                 # Wire 1..19 (Edisyn L2599–2603 shifts 0..18 + 1; P2K spec doc range wrong)
    default: 1
    codec_ref: param_edit
    layer_context: -1
    param_id_wire: [0x04, 0x08]    # P2K verified ID 1028 (PRESET_ARP_NOTE)
    automatable_priority: 2

  - id: arp.velocity
    index: 3
    block: arp
    role: velocity
    label: "Arp Velocity"
    short_label: "Vel"
    value_type: int
    range: [0, 127]
    default: 100
    codec_ref: param_edit
    layer_context: -1
    param_id_wire: [0x05, 0x08]    # P2K verified ID 1029 (PRESET_ARP_VEL)
    automatable_priority: 2

  # Layers 1–4 expand shared wire IDs (1538/1539) into distinct indices with explicit layer_context (0..3).
  # NOTE: Do NOT attach fast_path_cc: 74/71 here — XL-7 Quick-Edit Knobs A–P (CC 74/71) are 7-bit preset-relative
  # macro offsets across all layers, NOT Layer 1 absolute SysEx 1538/1539. Map CC 74/71 on dedicated
  # quick_edit.knob_a..p entries so Hubs never cross-compare or emit wrong-scale CCs.
  - id: layer1.filter.cutoff
    index: 10
    block: zplane
    role: cutoff
    label: "Layer 1 Filter Freq"
    short_label: "Cutoff"
    value_type: int
    range: [0, 255]                # Verified Edisyn L1437 (8-bit resolution in 14-bit word; abs Layer 1 SysEx only)
    default: 255
    codec_ref: param_edit
    layer_context: 0
    param_id_ref: "P2K_SPEC_L1_FILTER_FREQ"   # Shared wire ID 1538 (02 0C)
    automatable_priority: 1

  - id: layer1.filter.resonance
    index: 11
    block: zplane
    role: resonance
    label: "Layer 1 Filter Q"
    short_label: "Reso"
    value_type: int
    range: [0, 127]                # Verified Edisyn L1462 (abs Layer 1 SysEx only)
    default: 0
    codec_ref: param_edit
    layer_context: 0
    param_id_ref: "P2K_SPEC_L1_FILTER_Q"      # Shared wire ID 1539 (03 0C)
    automatable_priority: 1

  - id: layer2.filter.cutoff
    index: 12
    block: zplane
    role: cutoff
    label: "Layer 2 Filter Freq"
    short_label: "Cutoff"
    value_type: int
    range: [0, 255]
    default: 255
    codec_ref: param_edit
    layer_context: 1
    param_id_ref: "P2K_SPEC_L2_FILTER_FREQ"   # Shared wire ID 1538 (02 0C)
    automatable_priority: 2

  - id: layer2.filter.resonance
    index: 13
    block: zplane
    role: resonance
    label: "Layer 2 Filter Q"
    short_label: "Reso"
    value_type: int
    range: [0, 127]
    default: 0
    codec_ref: param_edit
    layer_context: 1
    param_id_ref: "P2K_SPEC_L2_FILTER_Q"      # Shared wire ID 1539 (03 0C)
    automatable_priority: 2
  # ... layer3.* (layer_context: 2) and layer4.* (layer_context: 3) follow identically

golden_tests:
  - name: "Single param edit (K=1, 12 B): PRESET_ARP_NOTE = 5"
    direction: encode
    inputs:
      codec: param_edit
      device_id: 0x00
      pairs:
        - { param_id_wire: [0x04, 0x08], value: 5 }
    expected_hex: "F0 18 0F 00 55 01 02 04 08 05 00 F7"

  - name: "Signed negative edit (K=1, 12 B): PRESET_SELECT = -1 (Edit Buffer)"
    direction: encode
    inputs:
      codec: param_edit
      device_id: 0x00
      pairs:
        - { param_id_wire: [0x01, 0x07], value: -1 }
    expected_hex: "F0 18 0F 00 55 01 02 01 07 7F 7F F7"

  - name: "Batched param edit (K=2, 16 B): Select Ch10 + Enable = Off"
    direction: encode
    inputs:
      codec: param_edit
      device_id: 0x00
      pairs:
        - { param_id_wire: [0x01, 0x01], value: 9 }
        - { param_id_wire: [0x07, 0x01], value: 0 }
    expected_hex: "F0 18 0F 00 55 01 04 01 01 09 00 07 01 00 00 F7"

  - name: "Param value request (K=1, 10 B): LAYER_SELECT"
    direction: encode
    inputs:
      codec: param_request
      device_id: 0x00
      ids: [[0x02, 0x07]]
    expected_hex: "F0 18 0F 00 55 02 01 02 07 F7"

  - name: "Stateful decode (K=2, 16 B): Ch10 select updates context mid-frame"
    direction: decode
    initial_context: { active_channel: null, active_preset: null, active_layer: null }
    input_hex: "F0 18 0F 00 55 01 04 01 01 09 00 07 01 00 00 F7"
    expected_context: { active_channel: 9, active_preset: null, active_layer: null }
    expected_values:
      - { param_id: multitimbral.channel_select, part: 0, value: 9 }
      - { param_id: multitimbral.channel_enable, part: 10, value: 0 }   # part = wire_ch 9 + 1

  - name: "Atomic Q2 layer switch (K=2, 16 B): LAYER_SELECT=1 + Filter Freq(1538)=84"
    direction: encode
    inputs:
      codec: param_edit
      device_id: 0x00
      pairs:
        - { param_id_wire: [0x02, 0x07], value: 1 }
        - { param_id_wire: [0x02, 0x0C], value: 84 }
    expected_hex: "F0 18 0F 00 55 01 04 02 07 01 00 02 0C 54 00 F7"

  - name: "Atomic Q2 preset+layer switch (K=3, 20 B): PRESET_SELECT=-1 + LAYER_SELECT=1 + Filter Freq=84"
    direction: encode
    inputs:
      codec: param_edit
      device_id: 0x00
      pairs:
        - { param_id_wire: [0x01, 0x07], value: -1 }
        - { param_id_wire: [0x02, 0x07], value: 1 }
        - { param_id_wire: [0x02, 0x0C], value: 84 }
    expected_hex: "F0 18 0F 00 55 01 06 01 07 7F 7F 02 07 01 00 02 0C 54 00 F7"

  - name: "Atomic Q2 full context switch (K=4, 24 B): CH=0 + PRESET=-1 + LAYER=1 + Filter Freq=84"
    direction: encode
    inputs:
      codec: param_edit
      device_id: 0x00
      pairs:
        - { param_id_wire: [0x01, 0x01], value: 0 }
        - { param_id_wire: [0x01, 0x07], value: -1 }
        - { param_id_wire: [0x02, 0x07], value: 1 }
        - { param_id_wire: [0x02, 0x0C], value: 84 }
    expected_hex: "F0 18 0F 00 55 01 08 01 01 00 00 01 07 7F 7F 02 07 01 00 02 0C 54 00 F7"

  - name: "Safe unlock footer (K=1, 12 B): ID 138 (0A 01) restoring XL-7 ROM ID 14 (0E 00)"
    direction: encode
    inputs:
      codec: param_edit
      device_id: 0x00
      pairs:
        - { param_id_wire: [0x0A, 0x01], value: 14 }
    expected_hex: "F0 18 0F 00 55 01 02 0A 01 0E 00 F7"

  - name: "Checksum (emu_ones_comp_7f_skip): arithmetic sum [41 42 43 44] -> 0x75 (NOT XOR 0x7B)"
    direction: encode
    inputs:
      checksum: emu_ones_comp_7f_skip
      payload_hex: "41 42 43 44"
    # sum = 0x41+0x42+0x43+0x44 = 266 (0x10A); sum & 0x7F = 0x0A; (~0x0A) & 0x7F = 0x75
    expected_hex: "F0 18 0F 00 55 10 04 01 00 41 42 43 44 75 F7"

  - name: "Checksum edge wrap: [40 40] -> 0x7F; [7F] -> 0x00"
    direction: encode
    inputs:
      checksum: emu_ones_comp_7f_skip
      cases:
        - { payload_hex: "40 40", expected_checksum_hex: "7F" }  # sum=128, 128&0x7F=0, (~0)&0x7F=0x7F
        - { payload_hex: "7F",    expected_checksum_hex: "00" }  # sum=127, 127&0x7F=0x7F, (~0x7F)&0x7F=0x00
    expected_hex: "7F 00"

  - name: "Stateful decode (K=3, 20 B): Negative Edit Buffer + Layer 3 + Arp Vel"
    direction: decode
    initial_context: { active_channel: 0, active_preset: 12, active_layer: 0 }
    input_hex: "F0 18 0F 00 55 01 06 01 07 7F 7F 02 07 02 00 05 08 64 00 F7"
    expected_context: { active_channel: 0, active_preset: -1, active_layer: 2 }
    expected_values:
      - { param_id: edit.preset_select, part: 0, value: -1 }            # 7F 7F -> i14_twos_comp_le = -1
      - { param_id: edit.layer_select,  part: 0, value: 2 }             # Layer 3 (0-based = 2)
      - { param_id: arp.velocity,       part: 0, value: 100 }           # 0x64 = 100
```

### 2.8 Additive Hardware Patch Storage Extension (`patchscreen.profile/v0.2`)

To support **software-first persistence** alongside **community-templatized hardware patch storage** without breaking existing `patchscreen.profile/v0.1` profiles, conformant Hubs **MUST** accept two optional top-level fields on `Profile`: **`storage`** and **`storage_golden_tests`**. Hubs **MUST** accept both `schema: "patchscreen.profile/v0.1"` (with or without `storage:`) and `schema: "patchscreen.profile/v0.2"`.

#### Additional Pure Hooks (`v0.2` Additive)
| Hook Name | Category | Normative Encode & Decode Behavior |
| :--- | :--- | :--- |
| `none` | Checksum | No checksum byte emitted or verified. |
| `sum_mod128` | Checksum | Enc: `sum(bytes) & 0x7F`. Dec valid iff `(rx <= 0x7F) && (rx == (sum(bytes) & 0x7F) \|\| (accept_7f_wildcard && rx == 0x7F))`. |
| `packed_7to8_lsb` | Packing | Sequential/DSI MS-bit-stripped LSB-first: every 7 bytes become 1 high-bit byte (`0 G7 F7 E7 D7 C7 B7 A7`) + 7 masked bytes (`& 0x7F`); partial final group of `n` becomes `n + 1`. |
| `packed_7to8_msb` | Packing | MSB-first variant of `packed_7to8_lsb`. |
| `word_14bit_le` / `word_14bit_be` | Packing | Whole-payload 14-bit word packing matching `u14_le` / `u14_be`. |
| `raw_7bit` | Packing | Identity pass-through validating every byte `<= 0x7F`. |

#### `storage:` Declarative Schema Fields

| Field | Type / Enum | Required | Normative Semantics |
| :--- | :--- | :---: | :--- |
| `tier` | `none` \| `edit_buffer_only` \| `slot_read_write` \| `slot_read_write_with_names` \| `bank_container` | Yes | Storage tier (`S0`, `S1`, `S2`, `S3`, `S2-Bank`). |
| `verification` | `draft` \| `community_beta` \| `official_beta` \| `hardware_verified` | Yes | Verification badge ladder (see [CONTRIBUTING_PROFILES.md](CONTRIBUTING_PROFILES.md)). |
| `preserve_unknown_bytes` | `bool` (default `true`) | No | When `true`, patch mutation copies the base unpacked dump and overwrites **only** offsets declared in `field_map[]` and `name_format`. All other bytes **MUST** remain bit-for-bit identical. |
| `edit_buffer` | `{ bank_wire_id?, slot_wire_id?, rom_id?, request?, write? }` | No | Optional addressing/frame override for live RAM / Edit Buffer dump & write. |
| `banks[]` | `[{ id, label, wire_id, rom_id?, slot_start, slot_end, writable, medium: ram\|flash\|eeprom\|rom, reserved_slots?, select_cc0?, select_cc32?, select_sysex? }]` | Yes | Bank topology. `reserved_slots` is an array of inclusive `[start, end]` ranges blocked from hardware writes (`SLOT_READ_ONLY`). |
| `discovery` | `{ kind, request, response_match }` | No | Optional hardware config inquiry (e.g., E-MU P2K `0x0A`/`0x09` SIMM/ROM ID scan). |
| `transfer` | `{ kind: single_packet\|multi_packet_chunked\|multi_block_addressed\|bank_container, request_frame, write_frame, expected_bytes?, max_packet_payload_bytes?, closed_loop?, blocks?, bank_container? }` | Yes | Wire framing templates using byte literals and `$device_id`, `$bank`, `$slot`, `$rom_id`, `$data`, `$checksum` tokens. `closed_loop` defaults to `{ ack: 0x7F, nak: 0x7E, wait: 0x7C, cancel: 0x7D, eof: 0x7B }`. `blocks[]` holds `{ id, addr_base_4b, size_4b, payload_offset }` (where `payload_offset` is the wire header byte offset for each block frame). `bank_container` holds `{ slots_per_bank, slot_stride_bytes, header_bytes, footer_bytes }`. |
| `packing` | `{ codec: raw_7bit\|word_14bit_le\|word_14bit_be\|nibblize_le\|nibblize_be\|packed_7to8_lsb\|packed_7to8_msb, payload_offset, unpacked_len }` | Yes | Payload byte packing codec and unpacked buffer length. |
| `checksum` | `{ hook: none\|emu_ones_comp_7f_skip\|roland_mod128_checksum\|yamaha_twos_comp_7bit\|sum_mod128, accept_7f_wildcard?, over: wire\|unpacked\|unpacked_to_wire, start_offset?, end_offset_from_end? }` | Yes | Checksum hook, scope (`wire`, `unpacked`, or `unpacked_to_wire` — sums `unpacked[start_offset..]` and reads/writes checksum at wire `frame[len - end_offset_from_end]`, e.g., Oberheim Matrix-1000), and slice offsets. |
| `name_query` | `{ request_frame, response_match, name_offset, name_len, category_separator? }` | No | Fast per-slot name query enabling `S3` (`slot_read_write_with_names`) scanning without full patch dumps. |
| `name_format` | `{ offset, length, encoding: ascii_fixed, uppercase?, fixed_chars?, ascii_offset? }` | Yes | Fixed-width patch name layout inside the unpacked buffer. |
| `field_map[]` | `[{ param_id, offset, encoding?: u7\|i7_offset64\|u8\|i8\|u14_le\|i14_twos_comp_le\|u14_be\|bitfield, bit_offset?, bit_width?, signed?, value_table?, value_offset? }]` | No | Maps canonical `parameters[].id` entries to byte/bit offsets inside the unpacked buffer. |
| `quirks` | `{ pause_after_write_ms?, inter_packet_pause_ms?, post_write_action?: none\|emu_unlock_footer\|request_edit_buffer, requires_memory_protect_off? }` | No | Hardware timing, post-write unlock/refresh actions, and Memory Protect requirement. |

#### `storage_golden_tests[]` Schema
```yaml
storage_golden_tests:
  - name: "Clean-room round-trip"
    bank_id: user_a
    slot: 0
    rom_id: 0                  # optional
    dump_hex: "F0 ... F7"      # string OR string[] (multi-packet / multi-block)
    expected_name: "INIT"
    expected_params:
      filter.cutoff: 64
    mutate_params:             # optional
      filter.cutoff: 100
    expected_mutated_hex: "F0 ... F7"  # optional; string OR string[]
```
Conformant Hubs **MUST** run all `storage_golden_tests[]` during profile validation, verifying checksums, unpacking, name/param decoding, `preserve_unknown_bytes` mutation fidelity, and re-encoded wire bytes.

#### Safe UI Projection: `CompiledSchema.storage`
To uphold the Strict Decoupling Rule (§1.2), `GET /v1/instruments/{inst_id}/schema` **MUST NOT** leak raw SysEx templates, byte offsets, or `field_map[]` internals. When `storage:` is present, it projects **only** this safe summary:
```json
{
  "storage": {
    "tier": "slot_read_write_with_names",
    "verification": "official_beta",
    "preserve_unknown_bytes": true,
    "supports_fast_name_scan": true,
    "requires_memory_protect_off": true,
    "name_max_len": 16,
    "banks": [
      { "id": "user_0", "label": "User Bank 0", "writable": true, "medium": "flash", "slot_start": 0, "slot_end": 127, "reserved_slots": [] }
    ]
  }
}
```

### 2.9 Additive Hardware Expansion & Firmware Overlay Standard (`patchscreen.overlay/v1`, `v0.2`)

Many hardware synthesizers in working studios have **installed SIMM ROMs, PCM/wave expansion boards, synthesis plug-in cards, or third-party/updated OS firmwares** (e.g., E-MU Proteus 2000 SIMM ROMs, Roland `SR-JV80` / `SRX` boards, Oberheim Matrix-1000 `v1.20` EPROM). Rather than forking or duplicating 95% of a base `.synth.yaml`, conformant `v0.2` Hubs support standalone declarative overlay files stored at `profiles/overlays/<name>.overlay.yaml`.

#### Normative `patchscreen.overlay/v1` Fields

| Field | Type / Values | Required | Normative Semantics |
| :--- | :--- | :---: | :--- |
| `schema` | `"patchscreen.overlay/v1"` | Yes | Exact literal schema identifier. |
| `id` | `string` matching `[a-z0-9._-]+` | Yes | Canonical overlay ID (e.g., `emu.rom.composer`, `roland.sr_jv80.vintage`, `oberheim.matrix1000.v120`). |
| `name` | `string` (non-empty) | Yes | Human-readable expansion or firmware title shown in `Setup`. |
| `kind` | `rom_expansion` \| `synth_board` \| `firmware_upgrade` | Yes | High-level classification of the hardware/firmware add-on. |
| `target_profiles` | `string[]` | Cond. | Target `Profile.meta.id` values. At least one entry in `target_profiles` or `target_families` **MUST** be declared. |
| `target_families` | `string[]` | Cond. | Target `Profile.meta.family` values (allows one ROM/board overlay to match an entire rack family). |
| `description` | `string` | No | Concise summary of added banks, waveforms, parameters, or timing overrides. |
| `license` | `string` | Yes | SPDX license expression; official repository overlays **MUST** include `MIT` or `Apache-2.0` (`MIT OR Apache-2.0`). |
| `rom_disclaimer` | `string` | No | Clean-room declaration confirming zero factory ROM waveforms, firmware binaries, or copyrighted preset banks are bundled. |
| `discovery_match` | `{ emu_rom_id?: u16, identity_version_prefix?: string, sysex_prefix?: u8[] }` | No | Optional auto-discovery matcher linking live SysEx inquiry responses (`0x0A → 0x09` SIMM ROM IDs, `F0 7E <dev> 06 02` ASCII version prefixes, or vendor SysEx prefixes) to this overlay. |
| `banks[]` | `StorageBank[]` | No | Additive preset banks merged idempotently by `bank.id` into `Profile.storage.banks` (target profile **MUST** define `storage:`). |
| `enum_extensions` | `{ <param_id>: string[] }` | No | Appends deduplicated enum option labels to existing target `parameters[].id` entries; when `value_type == "enum"`, `range[1]` **MUST** expand automatically to `range[0] + enum_values.len() - 1`. |
| `semantic_blocks[]` | `SemanticBlock[]` | No | Additive UI block descriptors merged idempotently by `block.id`. |
| `codecs` | `{ <codec_name>: CodecDef }` | No | Additive wire codecs inserted if not already defined on the base profile. |
| `parameters[]` | `ParameterDef[]` | No | Additive parameters appended to `Profile.parameters`; duplicate `id` or `index` values against the base profile (or earlier applied overlays) **MUST** be rejected. |
| `packet_delay_ms` | `{ min?: u32, max?: u32, default?: u32, safe_fallback?: u32, dump_upload_min_ms?: u32 }` | No | Overrides `capabilities.packet_delay_ms` (`min <= max` enforced) — e.g., lowering Matrix-1000 `Q2` pacing from `50 ms` (`v1.11`) to `30 ms` (`v1.20`). |

#### Atomic Application, Hygiene & Live Schema Rules
1. **Strict String Hygiene:** Every string field in `patchscreen.overlay/v1` **MUST** reject `<script`, `<svg`, `onerror=`, `javascript:`, `http://`, `https://`, and `data:image/` (case-insensitive).
2. **Atomic Merge (`Profile::apply_overlay`):** Applying an overlay **MUST** operate atomically on a cloned `Profile` — merging `packet_delay_ms`, `semantic_blocks`, `codecs`, `banks`, `enum_extensions`, and `parameters`, re-running full profile invariant validation, and recomputing `schema_hash` before committing. If any step fails, the base profile remains unmodified.
3. **Runtime Hub Sync:** Enabling or disabling overlays via `PUT /v1/instruments/{inst_id}/overlays` reloads the base profile, applies the ordered enabled overlays, updates `PriorityMux` `Q2` `packet_delay_ms` when overridden, and serves the updated `schema_hash`, `banks[]`, and `parameters[]` on `GET /v1/instruments/{inst_id}/schema`.

```yaml
# Example: profiles/overlays/oberheim_matrix1000_v120.overlay.yaml
schema: patchscreen.overlay/v1
id: oberheim.matrix1000.v120
name: "Oberheim Matrix-1000 Firmware v1.20"
kind: firmware_upgrade
target_profiles: [oberheim.matrix_1000]
target_families: [oberheim_matrix]
license: MIT OR Apache-2.0
rom_disclaimer: "No factory ROM waveforms, firmware, or copyrighted banks bundled."
discovery_match:
  identity_version_prefix: "1.20"
packet_delay_ms:
  default: 30
  safe_fallback: 50
  dump_upload_min_ms: 180
parameters:
  - id: dco1.pulse_width
    index: 12
    block: dco
    role: pw
    label: "DCO 1 Pulse Width"
    value_type: int
    range: [0, 63]
    default: 32
    codec_ref: sedit
    layer_context: -1
    param_id_wire: [0x03]
    automatable_priority: 1
```

### 2.7 Portability Proof Excerpts

#### A. Roland JV-1080 (`hierarchical_4byte_addr` + mod-128 checksum)
```yaml
schema: patchscreen.profile/v0.1
meta:
  id: roland.jv1080
  manufacturer: Roland
  model: JV-1080
  family: jv_xp_super
  profile_version: 0.1.0
  license: MIT OR Apache-2.0
capabilities:
  two_way: true
  multitimbral_parts: 16
  edit_buffer_mode: temp_memory_area
  sysex_device_id: { min: 0x10, max: 0x1F, default: 0x10 }
  batch_edit: { enabled: false, max_pairs_playing: 1, max_pairs_idle: 1, spec_hard_max_pairs: 1 }
  packet_delay_ms: { min: 0, max: 500, default: 20, safe_fallback: 40 }
addressing:
  strategy: hierarchical_4byte_addr
codecs:
  dt1_write:
    kind: sysex
    frame: [0xF0, 0x41, "$device_id", 0x6A, 0x12, "$addr_4b", "$data", "$checksum", 0xF7]
    checksum: { hook: roland_mod128_checksum, range: ["$addr_4b", "$data"] }
golden_tests:
  - name: "DT1: Performance Part 1 Rx Switch = Off"
    direction: encode
    inputs: { codec: dt1_write, device_id: 0x10, addr_4b: [0x01, 0x00, 0x10, 0x00], data: [0x00] }
    # (01 + 00 + 10 + 00 + 00) = 0x11 (17); 128 - 17 = 111 = 0x6F
    expected_hex: "F0 41 10 6A 12 01 00 10 00 00 6F F7"
```

#### B. 1-Way Legacy Synth Mode (e.g., Oberheim Matrix-1000 / Yamaha TX81Z)
```yaml
capabilities:
  two_way: false                   # Activates Write-Only Authoritative Shadow State
  edit_buffer_mode: live_ram
  packet_delay_ms: { min: 10, max: 500, default: 40, safe_fallback: 80 }
```
When `two_way: false`, the Hub marks parameters `confirmed: false` after power-on/reconnect, skips automatic dump polling, and UIs display a non-intrusive **"Unverified — Push Snapshot"** action rather than pretending to mirror front-panel edits.

---

## 3. Part 2: Open Instrument State & UI Wire Protocol (`patchscreen.wire/v0.1`)

### 3.1 Transport, Discovery & Mandatory Localhost/LAN Security
- **Base Transport:** HTTP/1.1 + WebSocket (RFC 6455) served by the Hub on default TCP port **`48100`** (`http://patchscreen.local:48100`).
- **Discovery:** Hub **SHOULD** advertise `_patchscreen._tcp.local` via mDNS / Bonjour with TXT record `v=0.1`.
- **Threat Model (Why Unauthenticated Loopback Is Forbidden):**
  - **Cross-Site WebSocket Hijacking (CSWSH):** Because RFC 6455 WebSocket upgrades bypass Same-Origin Policy (SOP) and CORS preflight, any malicious browser tab open on the Workstation could open `ws://127.0.0.1:48100/v1/ws` and spam SysEx or overwrite synth memory if loopback connections are implicitly trusted.
  - **DNS Rebinding:** A malicious domain (`evil.example`) with TTL ≈ 0 rebinding to `127.0.0.1` tricks a browser into treating `http://evil.example:48100` / `ws://evil.example:48100` as same-origin, bypassing naive `Origin == Host` checks.
- **Mandatory Security Controls (ALL Conformant Hubs MUST Enforce):**
  1. **`Host` Header Allowlist (Anti-DNS-Rebinding):** Every HTTP request and WebSocket upgrade **MUST** validate the `Host` header against an exact allowlist: `127.0.0.1:48100`, `[::1]:48100`, `localhost:48100`, plus the Hub's configured LAN IP(s) and mDNS hostname (e.g., `patchscreen.local:48100`; adjusted if user overrides port/hostname). Non-matching `Host` headers **MUST** be rejected with HTTP `403 Forbidden` or `421 Misdirected Request`.
  2. **`Origin` Validation on WebSocket Upgrades (Anti-CSWSH):** When an `Origin` header is present on `/v1/ws` upgrade (always sent by browsers), it **MUST** exactly match an allowed Hub origin (`http://127.0.0.1:48100`, `http://[::1]:48100`, `http://localhost:48100`, or `http://<configured-host>:<port>`). Any other `Origin` — explicitly including `Origin: null` from sandboxed iframes/`data:` URLs — **MUST** be rejected with HTTP `403 Forbidden`. Non-browser clients (`daw_bridge`, CLI) omitting `Origin` still **MUST** pass token auth (step 3).
  3. **Mandatory Local Secret Token File (`~/.patchscreen/hub.token`, `0600`):** On first startup, the Hub **MUST** generate a CSPRNG secret (`≥256 bits` / 32 bytes base64url) and store it at `~/.patchscreen/hub.token` with strict POSIX mode **`0600`** (owner read/write only; Hub warns/refuses insecure group/world-readable modes). Loopback `daw_bridge` plugins (AUv2/VST3/CLAP running inside the host process) and CLI tools read `~/.patchscreen/hub.token` automatically and present it in `hello.token`. **Unauthenticated writes are strictly forbidden — including on loopback (`127.0.0.1` / `::1`).** *(Note: If a future sandboxed AUv3 extension ships, macOS App Sandbox blocks arbitrary `~/.patchscreen/` reads, so it must obtain the token via an App Group container or user pairing flow.)*
  4. **Browser/Kiosk Pairing via URL Fragment ONLY (`#token=`):** LAN and local browser/kiosk clients **MUST** pair using the **`#token=<secret>` URL fragment** (browsers never transmit `#...` in HTTP request lines), e.g., `http://patchscreen.local:48100/screen/xl7-main#token=<secret>` (encoded in QR pairing stickers). Immediately on load, client JS **MUST** read the fragment, store it in `localStorage`/`sessionStorage` (wrapped in `try/catch` for iOS 12 Private Browsing fallback to memory), and strip the fragment using **`history.replaceState(null, "", location.pathname + location.search)`**. Passing tokens via **`?token=` query strings is strictly FORBIDDEN** (prevents leakage into HTTP logs, browser history, proxies, and `Referer` headers).
  5. **HTTP & Auth Hardening:**
     - Compare all presented tokens using **constant-time equality**.
     - Unauthenticated HTTP access is limited to static UI assets (`/screen/*`, JS/CSS/SVG) and minimal liveness `GET /v1/hub`. All state-reading/mutating HTTP endpoints (`/v1/instruments*`, `/v1/uis`, future `PATCH`/`POST` routes) **MUST** require `Authorization: Bearer <token>` (never cookies, preventing CSRF).
     - WebSocket connections **MUST** send valid `hello.token` within **`5 s`** of upgrade before any `subscribe`, read, or mutation is honored; otherwise the Hub closes the socket with code **`4401`** (`UNAUTHORIZED`).
     - Hub HTTP responses **MUST** set `Referrer-Policy: no-referrer`, `X-Content-Type-Options: nosniff`, and **MUST NOT** send `Access-Control-Allow-Origin: *`.
     - **Deployment Boundary:** Plain `http://`/`ws://` is intended strictly for loopback and trusted private studio LANs/VLANs; **MUST NOT** expose `:48100` to untrusted networks or the public internet without TLS (reverse proxy / WireGuard / mTLS).

### 3.2 HTTP Discovery & Static Hosting Endpoints

| Endpoint | Method | Auth | Response Purpose |
| :--- | :---: | :---: | :--- |
| `/v1/hub` | `GET` | Public (minimal) | Hub liveness & metadata: `{ hub_id, wire_version: "0.1", hub_version, features[] }`. |
| `/v1/instruments` | `GET` | Bearer token | Array of managed instruments: `{ inst_id, inst_slot (0..255), profile_id, schema_hash, display_name, online, two_way, confirmed, active_presets, last_hw_activity_ms, daw_owners }`. |
| `/v1/instruments/{inst_id}/schema` | `GET` | Bearer token | Compiled JSON representation of `meta`, `schema_hash`, `capabilities` (safe subset), `setup_checklist`, `semantic_blocks`, and `parameters[]` (with stable `index`, ranges, units, enums, `binary_encoding`: `"u16_le"` \| `"i16_le"` \| `"json_only"`). **Excludes raw SysEx codec internals** so UIs stay protocol-agnostic. |
| `/v1/uis` | `GET` | Bearer token | Installed UI packages: `[{ ui_id, name, targets[], form_factors[], entry_url, bundle_hash }]`. |
| `/screen/{inst_id}` | `GET` | Public HTML bootstrap | Serves the selected (`?ui=<ui_id>`) or best-matching UI package pinned to `inst_id`. *(UI obtains token via `#token=` or prompt before WS auth.)* |
| `/screen/follow` | `GET` | Public HTML bootstrap | Serves the portable multi-instrument screen defaulting to Follow Physical Touch mode. |

#### 3.2.1 Additive Software Library, Settings & Hardware Memory Endpoints (`v0.2` Extension)
All endpoints below **MUST** require `Authorization: Bearer <token>` and enforce the same `Host` allowlist and security headers as §3.1.

| Endpoint | Method | Purpose & Response Shape |
| :--- | :---: | :--- |
| `/v1/instruments/{inst_id}/patches?q=&tag=` | `GET` | Searches local SQLite Software Library. Returns `{ patches: [PatchDto] }`. |
| `/v1/instruments/{inst_id}/patches` | `POST` | Saves or updates a software patch (`{ preset_id?, name, category?, source_bank?, tags?, params, custom_labels?, is_favorite?, as_copy?, hw_link? }`). Returns `{ patch }`. Never writes hardware memory. |
| `/v1/instruments/{inst_id}/patches/{preset_id}` | `GET` | Fetches one saved patch (`{ patch }`). |
| `/v1/instruments/{inst_id}/patches/{preset_id}` | `DELETE` | Deletes a user patch from SQLite (`{ deleted: true }`). |
| `/v1/instruments/{inst_id}/settings` | `GET` / `PUT` | Reads/persists per-instrument settings (`SettingsDto`: `inst_id`, `display_name`, `midi_in_port`, `midi_out_port`, `sysex_device_id`, `packet_delay_ms`, `soft_thru`, `tier2b_enabled`, `experimental_hw_write`, `default_view_id`, `theme_id`, `layout_id`, `complexity`, `midi_learn_bindings`, `custom_labels`, `checklist_ack`, `updated_at`). `PUT` returns `{ settings }`. |
| `/v1/instruments/{inst_id}/configs` | `GET` / `POST` | Lists or saves named instrument rig/setup snapshots in SQLite. |
| `/v1/instruments/{inst_id}/configs/{config_id}` | `DELETE` | Deletes a saved configuration snapshot. |
| `/v1/export?inst_id=...` | `GET` | Exports portable JSON backup `{ schema: "patchscreen.backup/v1", exported_at, patches, settings, configs, views }`. |
| `/v1/import` | `POST` | Imports a `patchscreen.backup/v1` JSON payload. Returns `{ imported_patches, imported_settings, imported_configs }`. |
| `/v1/instruments/{inst_id}/hw/slots?bank_id=` | `GET` | Lists bank topology and cached slot state: `{ storage_tier, verification, experimental_hw_write_enabled, requires_memory_protect_off, banks, slots }`. Returns `STORAGE_UNSUPPORTED` on `S0` profiles. |
| `/v1/instruments/{inst_id}/hw/scan` | `POST` | Body `{ bank_id?, mode?: "names"\|"full" }`. Runs fast `name_query` scan (`S3`) or full dump scan (`S2`/`S2-Bank`). Returns `{ scanned, bank_id, elapsed_ms, slots }`. |
| `/v1/instruments/{inst_id}/hw/pull` | `POST` | Body `{ bank_id, slot, save_to_library? }`. Pulls raw `.syx` dump from hardware, stores raw backup, decodes params, and optionally saves to Software Library. Returns `{ patch, backup_id, bytes_received }`. |
| `/v1/instruments/{inst_id}/hw/write` | `POST` | Body `{ preset_id, bank_id, slot, dry_run?, allow_hw_write? }`. With `dry_run: true`, returns preview without transmitting MIDI. Otherwise requires `experimental_hw_write: true` + `allow_hw_write: true` (else `HARDWARE_WRITE_DISABLED`), rejects read-only/reserved slots (`SLOT_READ_ONLY`), performs **Backup-Before-Write**, preserves unmapped bytes when `preserve_unknown_bytes: true`, and returns `{ written: true, backup_id, hw_name, bytes_sent, elapsed_ms, verified, warnings }`. |
| `/v1/instruments/{inst_id}/hw/restore-backup` | `POST` | Body `{ backup_id, allow_hw_write: true }`. Re-uploads the captured pre-write raw `.syx` backup for `backup_id` back to hardware. |

> **Additive `ErrorCode` Values (`v0.2`):** In addition to the v0.1 canonical codes listed in §3.3, Hubs implementing §3.2.1 emit `SLOT_READ_ONLY`, `HARDWARE_WRITE_DISABLED`, and `STORAGE_UNSUPPORTED`.

### 3.3 WebSocket Control & State Messages (`ws://<host>:48100/v1/ws`)

Control messages use UTF-8 JSON envelopes containing `"v": "0.1"`, `"type": "<msg_type>"`, and optional `"seq"` correlation integer.

#### Session Handshake
```json
// Client -> Hub (token REQUIRED for ALL client_kind values, incl. loopback)
{ "v": "0.1", "type": "hello", "client_kind": "screen", "client_name": "iPad Air 2", "token": "<hub-or-lan-token>" }

// Hub -> Client
{
  "v": "0.1", "type": "welcome", "hub_id": "studio-mac-01",
  "client_id": "c-019f",
  "ui_bundle_hash": "sha256:9c41f...",
  "instruments": [
    { "inst_id": "xl7-main", "inst_slot": 0, "profile_id": "emu.xl7_command_station", "schema_hash": "sha256:4a2e...", "display_name": "E-MU XL-7", "two_way": true, "online": true }
  ]
}
```
`client_kind` is one of `"screen" | "daw_bridge" | "cli"`. Screens compare `ui_bundle_hash` to trigger zero-deploy reload when idle, and compare `schema_hash` to re-fetch `/schema` whenever a profile updates (preventing stale binary `param_index` writes).

#### Subscription & Full State Snapshot
```json
// Client -> Hub
{ "v": "0.1", "type": "subscribe", "inst_id": "xl7-main", "parts": "all", "follow_hw_touch": false }

// Hub -> Client
{
  "v": "0.1", "type": "state_snapshot",
  "inst_id": "xl7-main", "inst_slot": 0, "schema_hash": "sha256:4a2e...", "rev": 482,
  "confirmed": true, "transport_playing": false,
  "active_presets": { "1": { "name": "Acid Bass 04", "category": "Bass" } },
  "daw_ownership": { "1": { "client_id": "c-020a", "label": "logic-track-3", "project_key": "proj-8f2c..." } },
  "values": { "1": { "10": 84, "11": 37, "2": 5 } },
  "hw_ghost_values": { "1": { "10": 64 } }
}
```
Keys inside `values` and `hw_ghost_values` are `part` (`"0"` = global/common, `"1".."32"` = **1-based** multitimbral MIDI channel; profiles with 0-based wire addressing map `wire_ch = part - 1`) → `param_index` string → raw value.

#### Gestures, Discrete Edits & Librarian Commands
| `type` | Direction | Payload Fields | Semantics |
| :--- | :---: | :--- | :--- |
| `gesture_begin` | C → H | `inst_id`, `part`, `param_id` | Acquires interactive drag lock for `(inst_id, part, param_id)` (`2000 ms` TTL refreshed by drag updates); notifies owning `daw_bridge` to call `beginChangeGesture()`. |
| `gesture_end` | C → H | `inst_id`, `part`, `param_id`, `final_value` | Releases drag lock, flushes exact final value into `Q2`, and notifies owning `daw_bridge` to call `endChangeGesture()`. |
| `param_set` | C → H | `inst_id`, `part`, `changes: { "<param_id>": val }` | JSON path for discrete toggles, enums, strings (`value_type == "str"`), wide integers outside `i16`/`u16`, and CLI scripts. |
| `preset_search` | C → H | `inst_id`, `query`, `category?`, `limit?` | Full-text search against Hub SQLite + FTS5 index. |
| `preset_results` | H → C | `seq`, `hits: [{ preset_id, name, category, source_bank, tags }]` | Paginated search hits. |
| `preset_audition` | C → H | `inst_id`, `part`, `preset_id` | Loads preset into synth edit buffer **RAM only** (never writes User Flash/ROM banks). |
| `snapshot_push` | C → H | `inst_id`, `part?` | Re-pushes Hub Shadow State to hardware (used after synth power-cycle or on `two_way: false` synths). |
| `hw_activity` | H → C | `inst_id`, `inst_slot`, `part`, `kind ("knob"\|"key"\|"program")`, `param_id?`, `ts_ms` | **Emitted ONLY on genuine physical hardware input (`origin: "synth_hw"`, after Hub echo suppression). MUST NOT fire on DAW playback or echoed Hub writes.** Powers portable Follow mode. |

#### Variant A `daw_bridge` Wire Contract
All `daw_bridge` messages use the same JSON envelope (`v: "0.1"`, `type`, optional `seq`). A Bridge plugin MUST run all WebSocket I/O on a background thread separated from real-time audio `process()` via lock-free ring buffers (zero allocations, mutexes, or socket calls on the audio thread).

##### 1. Ownership Claim: `part_claim` / `part_claim_ack`
Supports both per-part Bridges and the recommended **1 active Master Multi-Bridge (`mode: "multi"`)** carrying the shared `project_key` so dormant/disabled Logic tracks resolve unambiguously:
```json
// daw_bridge -> Hub
{
  "v": "0.1", "type": "part_claim", "seq": 12,
  "inst_id": "xl7-main",
  "mode": "multi",              // "multi" (all parts) | "part" (single channel)
  "part": null,                 // omitted/null if mode="multi"; required 1..16 (or 1..32) if mode="part"
  "project_key": "proj-8f2c1a", // stable DAW project UUID stored in plugin chunk
  "bridge_label": "Logic: XL-7 Master",
  "force": false                // if true, explicitly preempts conflicting owner
}

// Hub -> daw_bridge (success)
{
  "v": "0.1", "type": "part_claim_ack", "seq": 12,
  "inst_id": "xl7-main", "accepted": true,
  "mode": "multi", "part": null, "project_key": "proj-8f2c1a",
  "active_owner": { "client_id": "c-020a", "label": "Logic: XL-7 Master" }
}
```
If another active `daw_bridge` already owns the requested part (or overlapping `multi` scope) and `force: false`, the Hub **MUST** reply with `part_claim_ack` `{ accepted: false, conflict_owner: { client_id, label, project_key, mode, part } }` **and** emit an `error` envelope (`code: "OWNERSHIP_CONFLICT"`, `recoverable: true`).

##### 2. Total Recall: `recall_snapshot`, `recall_progress`, `recall_cancel`, `recall_result`
Aligned directly with the XL-7's single shared Edit Buffer and Flash wear-protection rules:
```json
// daw_bridge -> Hub
{
  "v": "0.1", "type": "recall_snapshot", "seq": 19,
  "inst_id": "xl7-main",
  "project_key": "proj-8f2c1a",
  "tier": "tier1_multi_macro",  // "tier1_multi_macro" | "tier2a_edit_buffer" | "tier2b_scratch_slots"
  "parts": [
    {
      "part": 1,
      "bank_cc0": 0, "bank_cc32": 0, "program": 14,
      "values": { "10": 84, "11": 37 },
      "deep_blob_sha256": null  // optional for tier2a_edit_buffer / tier2b_scratch_slots
    }
  ],
  "focused_edit_part": null,    // optional 1..16 for tier2a_edit_buffer (PRESET_SELECT=-1)
  "allow_flash_writes": false   // MUST be explicit true for cold tier2b_scratch_slots writes
}

// Hub -> Client (optional periodic progress during cold Tier 2B dumps; ~1.72 s/ch, ~27.5 s for 16 cold ch @ 150 ms upload pause)
{
  "v": "0.1", "type": "recall_progress", "seq": 19,
  "inst_id": "xl7-main", "tier": "tier2b_scratch_slots",
  "parts_done": 3, "parts_total": 16, "bytes_sent": 4881, "eta_ms": 22368, "cancelable": true
}

// Client -> Hub (cancels in-flight Q3/Tier 2B recall cleanly between packets)
{ "v": "0.1", "type": "recall_cancel", "seq": 20, "inst_id": "xl7-main", "target_seq": 19 }

// Hub -> daw_bridge
{
  "v": "0.1", "type": "recall_result", "seq": 19,
  "inst_id": "xl7-main", "project_key": "proj-8f2c1a",
  "tier": "tier1_multi_macro",
  "status": "ok",               // "ok" | "partial" | "canceled" | "failed"
  "bytes_sent": 0,              // 0 B on full diff-on-recall match
  "elapsed_ms": 4,
  "flash_writes_count": 0,      // ALWAYS 0 for tier1_multi_macro & tier2a_edit_buffer
  "cache_hits": 0,              // Tier 2B SHA-256 scratch-slot lease hits
  "skipped_parts": [],
  "warnings": []
}
```
- **Tier Semantics:** `tier1_multi_macro` (default, 0 Flash writes, `<0.5 s` SLA; diff = `0 B`), `tier2a_edit_buffer` (single focused channel deep unsaved edit via `PRESET_SELECT = -1` + sparse `K=8`, 0 Flash writes), `tier2b_scratch_slots` (opt-in 2–16 ch deep edits using `scratch_user_slots` + SHA-256 slot lease cache; cold 16-ch dumps require `allow_flash_writes: true`, send 9 messages [`36 B` header + `7` data pkts + `12 B` ROM-ID-preserving `0A 01` unlock footer = `1,619–1,627 B`] + `8 × 150 ms` empirical upload pauses = **`~1.72 s/ch`, `~27.5 s` / 16 cold ch** @ `Pkt Delay = 0 ms`, and **MUST** emit cancelable `recall_progress` events — never claim `<0.5 s` for cold Tier 2B).

#### Bidirectional Virtual Port Routing, SysEx Filtering & `soft_thru`
With `Local Control = Off` on the hardware synth, the physical input path traverses: `XL-7 DIN Out -> Hub RX (SysexAssembler) -> [filter/router] -> Virtual MIDI Out ("PatchScreen XL-7") -> DAW`.
- **Mandatory SysEx Strip (DAW-Facing Virtual MIDI Out):** The Hub **MUST strip E-MU `F0 18 0F ... F7` SysEx** (parameter echoes, dump packets, ACK/NAK, and name responses) before forwarding to the DAW-facing `"PatchScreen XL-7"` Virtual MIDI Out, preventing junk dumps or echoes from being recorded onto DAW tracks.
- **Configurable `soft_thru` Policy (`"auto" | "on" | "off"`, default `"auto"`):**
  - `"auto"`: Echoes physical DIN In channel-voice messages (Notes, Pitch Bend, CC, Aftertouch — **never** SysEx) back into `Q1` **only** when no active `daw_bridge` / DAW MIDI monitoring or DAW playback activity is detected — preventing silent pads when Logic/Reason is closed or a track is disarmed, **and** preventing double-notes when DAW thru/monitoring is armed.
  - `"on"`: Always echoes physical DIN In channel-voice messages back into `Q1` (standalone hardware-jam mode).
  - `"off"`: Never echoes locally (DAW exclusively owns MIDI thru/monitoring).

##### 3. Transport State: `transport_state`
```json
// daw_bridge -> Hub
{ "v": "0.1", "type": "transport_state", "inst_id": "xl7-main", "playing": true, "bpm": 128.0, "source": "daw_bridge" }
```
- **Normative Transport Precedence:** **`daw_bridge` `transport_state` > hardware MIDI `0xFA` / `0xFB` / `0xFC` (Start / Continue / Stop).** Bare or free-running **`0xF8` MIDI Clock** and **`0xFE` Active Sensing** (`~300 ms` heartbeat) **MUST NEVER** flip `transport_playing = true` or reset the `Q1 idle > 100 ms` timer used for `Q2` pacing.

##### 4. Automation Slot Mapping: `automation_map_update`
Because DAW host automation lane names are static in `nih-plug` / AUv2 / VST3 (e.g., Logic AUv2 and Reason VST3 cache lane labels), the Hub maintains the live mapping table across **128 static slots** (**32 fixed canonical synth macros + 96 `User Macro 1..96`**) rather than relying on dynamic host-lane renaming:
```json
// daw_bridge <-> Hub
{
  "v": "0.1", "type": "automation_map_update", "seq": 27,
  "inst_id": "xl7-main", "project_key": "proj-8f2c1a",
  "mode": "multi", "part": null,
  "slots": [
    { "slot": 0,  "host_label": "Filter Cutoff",  "target_part": 1, "param_id": "layer1.filter.cutoff",    "fixed": true },
    { "slot": 32, "host_label": "User Macro 1",   "target_part": 1, "param_id": "arp.velocity",            "fixed": false }
  ]
}
```

##### 5. Structured `error` Envelope
```json
// Hub -> Client
{
  "v": "0.1", "type": "error", "seq": 19,
  "code": "OWNERSHIP_CONFLICT",
  "message": "Part 1 is currently claimed by Logic: XL-7 Track 1 (proj-8f2c1a).",
  "recoverable": true
}
```
Canonical `code` values: `UNAUTHORIZED`, `FORBIDDEN_ORIGIN`, `INVALID_HOST`, `INVALID_SCHEMA`, `UNKNOWN_INSTRUMENT`, `UNKNOWN_PARAM`, `VALUE_OUT_OF_RANGE`, `BINARY_UNSUPPORTED_TYPE`, `OWNERSHIP_CONFLICT`, `GESTURE_LOCKED`, `BROADCAST_ID_REFUSED`, `FLASH_WRITE_DENIED`, `RECALL_PARTIAL`, `RECALL_FAILED`, `HARDWARE_OFFLINE`, `QUEUE_SATURATED`, `DUMP_TIMEOUT`, `INTERNAL_ERROR`. Additive `v0.2` storage codes: `SLOT_READ_ONLY`, `HARDWARE_WRITE_DISABLED`, `STORAGE_UNSUPPORTED`.

### 3.4 Compact 12-Byte Binary Parameter Frame
For **60/120 fps knob sweeps** and dense incoming updates, clients and Hubs **SHOULD** use this fixed 12-byte little-endian binary WebSocket frame to avoid JSON allocation/GC overhead on older tablets and laptops:

| Byte Offset | Type | Field | Normative Values / Semantics |
| :---: | :---: | :--- | :--- |
| `0` | `u8` | `magic` | Always **`0x53`** (`'S'`). Frames with any other byte **MUST** be ignored/logged. |
| `1` | `u8` | `frame_type` | `0x01` = client `param_set` · `0x02` = hub `param_delta` · `0x03` = hub `hw_knob_ghost` (non-motorized pickup arc) · `0x04` = hub `param_unconfirmed` (1-way / write-only). |
| `2` | `u8` | `inst_slot` | `0..255` short ID assigned in `welcome` / `state_snapshot`. |
| `3` | `u8` | `part` | `0` = global/common · `1..32` = multitimbral channel/part (1-based). |
| `4..5` | `u16_le` | `param_index` | Matches `parameters[i].index` from `/v1/instruments/{inst_id}/schema`. |
| `6..7` | `i16_le` / `u16_le` | `raw_value` | **Normative signedness rule (zero ambiguity):** derived strictly from the parameter's schema entry: **`range.min < 0` → `i16_le`** (`-32768..32767`) · **`range.min >= 0` → `u16_le`** (`0..65535`). `value_type == "bool"` (`[0, 1]`) and integer-backed `enum` follow the same rule. |
| `8..11` | `u32_le` | `rev` | Monotonic instrument revision (`0` on client → hub `0x01` writes). |

**Total frame size: `1 + 1 + 1 + 1 + 2 + 2 + 4 = 12 bytes`.**
- **JSON-Only Exclusion Rule:** Parameters with **`value_type == "str"`**, `range.min < -32768`, or `range.max > 65535` **MUST** use JSON `param_set` and **MUST NEVER** be encoded into a 12-byte binary frame. If a client sends an unsupported/unknown/out-of-range binary frame, the Hub **MUST** drop it and emit a structured `error` frame (`BINARY_UNSUPPORTED_TYPE`, `UNKNOWN_PARAM`, or `VALUE_OUT_OF_RANGE`) without crashing.

### 3.5 Optimistic UI, Echo Suppression & Multi-Client Contention Precedence
Because 5-pin DIN SysEx writes are paced by the Hub's `Q2` queue (default `~19.2 ms` spacing during playback) and hardware echoes arrive asynchronously:
1. **Local-first paint:** Update local control state immediately inside `requestAnimationFrame` (`≤16.67 ms` @ 60 fps / `≤8.33 ms` @ 120 fps).
2. **Throttled wire send:** Emit outbound `0x01` binary frames at `30–60 Hz` while dragging; **always** send `gesture_end` with `final_value` on pointer release.
3. **UI-side echo suppression:** Ignore incoming `0x02` hub deltas for `(inst_slot, part, param_index)` while dragging **and for `150–250 ms` after `gesture_end`** to prevent visual snap-back / rubber-banding.
4. **Hub-side echo suppression:** Track recent Hub-written `(inst_id, part, param_id, value, ts_ms)` entries inside a configurable `hw_echo_window_ms` (default `150–250 ms`). Incoming hardware messages matching a recent Hub write **MUST NOT** emit `hw_activity` (preventing false Follow-switch or DAW touch-write feedback loops).
5. **Soft reconciliation:** After the suppression window expires, if the Hub's authoritative value differs (e.g., hardware clamped or front-panel moved), smoothly animate to the Hub value.

#### Multi-Client Contention Precedence (Per `(inst_id, part, param_id)`)
| Priority | Source | Conflict Behavior |
| :---: | :--- | :--- |
| **1 (Highest)** | **Active `gesture_begin` Drag Lock** *(exclusive to holding `client_id`; auto-expires after `2000 ms` TTL without refresh or immediately on WS disconnect)* | Wins over concurrent `daw_bridge` automation and other screens' edits. Competing `screen`/`cli` writes are rejected with `error { code: "GESTURE_LOCKED", recoverable: true }`. Competing `daw_bridge` playback automation for that param is temporarily suppressed while Hub forwards `gesture_begin`/`gesture_end` so the DAW records touch automation. |
| **2** | **`daw_bridge` Automation** *(when no `gesture_begin` lock is held)* | Authoritative over stale hardware echoes and idle background refreshes. Explicit non-locked user `screen`/`cli` discrete writes supersede only if accompanied by `gesture_begin`/`gesture_end` or when automation lane is idle. |
| **3 (Lowest)** | **Physical Hardware Knob (`origin: "synth_hw"`) & Echoes** | Echoes within `hw_echo_window_ms` are absorbed silently. Genuine physical knob moves while Priority 1 or 2 is active update `hw_ghost_values` (`0x03` pickup arc) instead of fighting the DAW/drag; when unlocked (or once pickup crosses the target value), genuine physical moves update Shadow State and broadcast `0x02` + `hw_activity`. |

---

## 4. Part 3: Custom UI Package & Portable Screen Standard (`patchscreen.ui/v0.1`)

### 4.1 Drop-In UI Package Manifest (`ui.manifest.json`)
Custom UIs live as plain static folders inside `~/.patchscreen/uis/<ui_id>/` (or bundled defaults). The Hub discovers and serves them automatically—zero compilation required to install a community faceplate.

```json
{
  "schema": "patchscreen.ui/v0.1",
  "id": "community.emu_xl7_teal_faceplate",
  "name": "XL-7 Classic Teal Faceplate",
  "version": "0.1.0",
  "license": "MIT",
  "author": "Your Name",
  "entry": "index.html",
  "targets": ["emu.xl7_command_station", "family:proteus_2000"],
  "form_factors": ["desktop", "tablet", "compact"],
  "min_touch_target_px": 44
}
```
- `targets` matches exact `meta.id` values, `family:<name>` globs, or `"*"` for a universal schema-driven Auto-UI.
- The Hub selects the most specific match unless overridden by `?ui=<ui_id>` in the URL.

### 4.2 Portable Single-Instrument Screen UX & Routing Standard
A PatchScreen screen feels like **one dedicated hardware screen sitting in front of one instrument**, yet moves effortlessly across instruments on a laptop or tablet:

- **Dedicated Pinned URL:** `/screen/<inst_id>` (optional `?ui=<ui_id>`)
  - Defaults to **`locked = true` (Pinned)**. Ideal for an old iMac permanently parked behind an XL-7.
  - Pair optional printed **QR code stickers** on each physical synth pointing to `http://patchscreen.local:48100/screen/<inst_id>#token=<secret>` (never `?token=`; see §3.1).
- **Portable Follow URL:** `/screen/follow`
  - Defaults to **`locked = false` (`follow_hw_touch = true`)**. Ideal for carrying a laptop or tablet between synths.
- **Normative Pin / Follow State Machine:**
  - Every screen **SHOULD** expose a discreet top-corner **Pin/Lock toggle** + quick-switcher drawer listing all Hub instruments.
  - When **Pinned (`locked = true`)**: The screen **MUST NOT** switch instruments automatically.
  - When **Unpinned (`follow_hw_touch = true`)**:
    - The screen **MAY** auto-switch **ONLY** upon receiving `hw_activity` (`origin: "synth_hw"`).
    - **DAW sequencer playback (`origin: "daw"`) MUST NEVER trigger an instrument switch.**
    - Apply a **`500 ms` switch debounce** and suspend auto-switching while the user has an active pointer/touch drag on screen.

### 4.3 Legacy Hardware & Browser Baseline ("10-Year-Old Screen Rule")
Reference and community web UIs targeting the `"tablet"` or `"desktop"` form factors **SHOULD** run at 60 fps on older repurposed screens—specifically **iOS 12–15 Safari** (e.g., iPad Air 1/2 PWA / Guided Access), **older Intel iMacs running minimal Linux (`Cage` Wayland + Chromium/WebKit)**, and aging laptops:
- **Allowed baseline:** Author in modern TypeScript/ES, **but compiled runtime output targeting iOS 12–15 Safari MUST target `ES2017`/`ES2018` (`target: safari12`)** — avoiding unpolyfilled ES2019+/ES2020 features missing in iOS 12 Safari (`?.`/`??`, `Object.fromEntries`, `#private` class fields, CSS `:where()`, Flexbox `gap`, and `ResizeObserver`) — with HTML5 Canvas 2D / SVG, CSS GPU-composited `transform` and `opacity`, standard RFC 6455 `WebSocket`, `ArrayBuffer` / `DataView` for 12-byte binary frames, and Touch+Mouse event fallback for `PointerEvent` on iOS 12.
- **Forbidden hard dependencies:** Client-side **WebMIDI**, **WebUSB**, **WebGPU**, or **`SharedArrayBuffer`**.

---

## 5. Conformance & Safety Invariants Summary

Any Hub, Profile, or UI claiming `v0.1` conformance satisfies:

| Layer | Mandatory Invariants |
| :--- | :--- |
| **Hub** | Single physical DIN port owner exposing a **bidirectional virtual MIDI port pair** (e.g., `"PatchScreen XL-7"` via `midir::create_virtual()` on macOS CoreMIDI / Linux ALSA; Windows MIDI Services loopback / `loopMIDI` fallback) so **100% of `Q0+Q1+Q2+Q3`** traverse the MUX (raw physical port disabled in DAW MIDI prefs) · **Strips E-MU `F0 18 0F ... F7` SysEx** from DAW-facing Virtual MIDI Out · Configurable **`soft_thru: "auto" \| "on" \| "off"`** (default `"auto"`: echoes DIN In Notes/CCs to `Q1` only when no active DAW Bridge / DAW MIDI activity is present) · Strict **`Q0 > Q1 > Q2 > Q3`** Priority MUX · `Q0` Clock (`0.32 ms`) & `Q1` Notes (`0.64–0.96 ms`) drain before `Q2`/`Q3` · Transport priority: **`daw_bridge` `transport_state` > `0xFA/0xFB/0xFC`** (bare `0xF8`/`0xFE` never flip `playing=true` or reset idle) · `Q2` dirty-map coalesced, `≤625 B/s` (20% wire), **atomic context-prefixed `Q2` serializer** (`tx_context` prepends changed `01 01`/`01 07`/`02 07` inside the same `param_edit` packet: `K=1` `12 B = 3.84 ms` steady-state, `K=1..4` `12–24 B = 3.84–7.68 ms` max HOL on context switch; optional `K=8` `40 B`, `1.60 ms/param` stopped & idle `>150 ms`) · `Q3` bulk dumps paused during playback, cold upload honors `150 ms` empirical inter-packet pause + **ROM-ID-preserving `0A 01` unlock footer** using `$device_id` · Diff-on-recall emits `0 B` for unchanged parameters · Never auto-write User Flash during live tweaks/auditions · Unicast Device ID `0x00..0x7E` pinned (`0x7F` refused on writes/dumps; Identity Inquiry only) · Separate TX/RX stateful decode contexts (`null` fail-safe) · Strict **`Host` allowlist + `Origin` validation + mandatory `~/.patchscreen/hub.token` (`0600`) on ALL writes (incl. loopback)** + **`#token=` fragment pairing only (no `?token=`)** · Binary frame signedness (`min < 0` → `i16_le`, `min >= 0` → `u16_le`, `str`/wide → JSON-only) · Contention precedence (`gesture_begin` drag lock w/ TTL > `daw_bridge` automation > `hw_knob` echo/ghost rules). |
| **Profile** | Valid `patchscreen.profile/v0.1` YAML + RFC 4180 `param_table_csv` (if `param_id_ref` used, no path traversal, mandatory `layer_context` `-1` or `0..3` expanding shared layer IDs into distinct `layer1.*`..`layer4.*` indices) · Stable `parameters[].index` values · Pure transform & checksum hooks only (`emu_ones_comp_7f_skip` = 1's complement of arithmetic sum, NOT XOR) · `100%` `golden_tests[]` pass (incl. `direction: decode` for stateful profiles) · Accurate hardware `edit_buffer_scope` & `user_storage_type` · **Zero** bundled ROMs, firmware binaries, or copyrighted factory SysEx banks. |
| **UI Client** | Zero raw MIDI/SysEx logic · Strips `#token=` via `history.replaceState` into `localStorage`/`sessionStorage` (never `?token=`) · Re-fetches `/schema` on `schema_hash` change · Optimistic local rendering + `150–250 ms` echo suppression · Respects `gesture_begin`/`gesture_end` contention & Pin/Follow state machine (never hijacked by DAW playback) · Graceful auto-reconnect on WebSocket drop · Renders non-motorized ghost/pickup indicator (`0x03` frames) when present. |
