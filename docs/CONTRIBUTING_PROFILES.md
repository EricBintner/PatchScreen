# Contributing Synth Profiles (`patchscreen.profile/v0.1` & `v0.2`)

Thank you for helping grow PatchScreen's open hardware catalog! Profiles are **pure declarative YAML** (plus optional CSV parameter tables and byte-exact golden tests) — no Java, Lua, C++, or UI code required.

> **Companion Docs:** [SPEC.md](SPEC.md) · [patch-storage-and-beta-roster.md](research/patch-storage-and-beta-roster.md) · Starter templates in [`profiles/templates/`](../profiles/templates/) · Expansion overlays in [`profiles/overlays/`](../profiles/overlays/)

---

## 1. Progressive Enhancement Workflow

You do **not** have to reverse-engineer an entire bulk-dump format to ship a useful profile. Build in two clean stages:

### Level 1 — Live Editing (`patchscreen.profile/v0.1`, Software Library Only)
Start from [`profiles/templates/s0_cc_only.synth.yaml`](../profiles/templates/s0_cc_only.synth.yaml).
1. Fill in `meta`, `capabilities`, `addressing`, `codecs`, `semantic_blocks`, and `parameters`.
2. Add at least one `golden_tests[]` encode test per SysEx codec (and a decode test if `strategy: stateful_context_select`).
3. Leave `storage:` omitted or `tier: none`. Users immediately get a working touch screen, DAW automation bridge, and full SQLite Software Library (save, tag, favorite, JSON export/import).

### Level 2 — Hardware Patch Storage (`storage:` + `storage_golden_tests[]`, Additive `v0.2`)
Copy the template closest to your synth's SysEx dump protocol:

| If your synth uses… | Copy Template |
| :--- | :--- |
| CC/NRPN only (no SysEx storage) | [`s0_cc_only.synth.yaml`](../profiles/templates/s0_cc_only.synth.yaml) |
| One SysEx packet per slot, 7-bit data bytes | [`s2_single_packet_7bit.synth.yaml`](../profiles/templates/s2_single_packet_7bit.synth.yaml) |
| Sequential/DSI 7→8 MS-bit packing | [`s2_packed_7to8.synth.yaml`](../profiles/templates/s2_packed_7to8.synth.yaml) |
| Whole-bank dump only (e.g., Yamaha `VMEM`) | [`s2_bank_container.synth.yaml`](../profiles/templates/s2_bank_container.synth.yaml) |
| Roland 4-byte `RQ1`/`DT1` + fast name scan | [`s3_roland_4byte_dt1.synth.yaml`](../profiles/templates/s3_roland_4byte_dt1.synth.yaml) |

Always keep **`preserve_unknown_bytes: true`** (the default). When mutating parameters inside a pulled dump, PatchScreen copies the entire unpacked byte array and modifies **only** the offsets declared in `field_map[]` and `name_format`, leaving every unmapped byte untouched.

### Level 3 — Hardware Expansion ROMs, Plug-In Boards & Firmware Overlays (`patchscreen.overlay/v1`)
When a synth supports optional SIMM ROMs, wave/PCM expansion boards, synthesis plug-in cards, or third-party firmware upgrades, **do NOT fork the base `.synth.yaml`**. Author a declarative overlay in `profiles/overlays/<mfr>_<expansion>.overlay.yaml` (`schema: patchscreen.overlay/v1`, normative spec in [SPEC.md §2.9](SPEC.md)):

- **Reference overlays on disk:**
  - SIMM ROM banks (`kind: rom_expansion`): [`emu_rom_composer.overlay.yaml`](../profiles/overlays/emu_rom_composer.overlay.yaml)
  - Wave/Synth expansion board (`kind: synth_board`): [`roland_sr_jv80_vintage.overlay.yaml`](../profiles/overlays/roland_sr_jv80_vintage.overlay.yaml)
  - Firmware upgrade pacing + extra live params (`kind: firmware_upgrade`): [`oberheim_matrix1000_v120.overlay.yaml`](../profiles/overlays/oberheim_matrix1000_v120.overlay.yaml)
- **Key rules:**
  1. Target base profile(s) via `target_profiles: [<meta.id>]` and/or `target_families: [<meta.family>]`.
  2. Use `banks[]` to add expansion preset banks (`select_cc0`/`select_cc32`/`rom_id`), `enum_extensions` to append new waveforms/filters to existing `param` IDs (automatically expanding enum `range[1]`), `parameters[]` (with non-colliding `id` and `index`) for board/firmware-specific parameters, and `packet_delay_ms` when upgraded firmware relaxes vintage UART timing.
  3. Include `license: MIT OR Apache-2.0`, `rom_disclaimer`, and zero HTML/SVG/URL tokens in string fields.

---

## 2. Clean-Room `.syx` Round-Trip Golden Tests

Every Level 2 profile **MUST** include `storage_golden_tests[]` verifying deterministic unpack → decode → mutate → re-encode round-trips:

1. **Create a clean-room Init patch** on your synth (or build a minimal synthetic byte array from the MIDI Implementation Chart). Name it something neutral like `INIT PATCH` or `TEST 01`.
2. **Capture the `.syx` dump** (or synthesize the exact frame bytes with header, payload, checksum, and `F7`). **Never commit factory presets or commercial patch banks.**
3. **Add a `storage_golden_tests[]` entry:**
   ```yaml
   storage_golden_tests:
     - name: "Clean-room synthetic init patch round-trip"
       bank_id: user_a
       slot: 0
       dump_hex: "F0 ... F7"          # string or string[] for multi-packet/multi-block dumps
       expected_name: "INIT PATCH"
       expected_params:
         filter.cutoff: 64
       mutate_params:
         filter.cutoff: 100
       expected_mutated_hex: "F0 ... F7"
   ```
4. Verify that mutating one mapped field updates **only** that byte (plus any recomputed checksum) and leaves every other byte identical (`preserve_unknown_bytes: true`).

---

## 3. CLI Validation & Offline Simulation

Before opening a PR, run the profile validator and simulator locally:

```bash
# Validate YAML schema, param_table_csv references, golden_tests[], storage_golden_tests[],
# and all expansion overlays under profiles/overlays/*.overlay.yaml
cargo run -p patchscreen-hub -- profile test --all

# Run an offline simulated hardware session (scan, pull, dry-run, write, restore-backup)
cargo run -p patchscreen-hub -- profile sim profiles/<manufacturer>_<model>.synth.yaml

# Validate declarative front-panel blueprints (panels/*.panel.yaml) & controller packs (controllers/*.yaml)
cargo run -p patchscreen-hub -- panel test --all
cargo run -p patchscreen-hub -- controller test --all
```

> **Note:** Check exact installed CLI flags with `patchscreen profile --help`. Zero physical hardware is required to pass CI — all golden tests and simulator checks are pure and deterministic.

---

## 4. Verification Badge Ladder

Every profile declares `storage.verification` reflecting the highest level of evidence recorded in its PR:

| Badge | Meaning | Requirements |
| :--- | :--- | :--- |
| **`draft`** | Work in progress | Parses cleanly; may have partial `field_map[]` or unconfirmed quirks. |
| **`community_beta`** | Community-contributed, CI-verified | Passes `patchscreen profile test` & `patchscreen profile sim` with clean-room `storage_golden_tests[]`; maintainer hasn't tested on physical hardware yet. |
| **`official_beta`** | Core roster profile | Maintained in the Official Beta roster; passes full unit/golden/sim suites; flagged experimental until hardware sign-off completes. |
| **`hardware_verified`** | Confirmed on physical unit | Verified round-trip pull → edit → Backup-Before-Write → power-cycle recall → restore-backup on actual hardware (model + firmware version logged in PR). |

---

## 5. AI-Assisted PDF-to-YAML Authoring Prompt

You can paste the prompt below alongside pages from a synth's public MIDI Implementation Chart into your favorite AI assistant, then validate the output with `patchscreen profile test`:

````text
You are drafting a clean-room PatchScreen profile (`patchscreen.profile/v0.1` + optional `storage:` extension) from the attached MIDI Implementation Chart.

Strict rules:
1. Pure declarative YAML only. Do NOT include any Lua/JS/Rust code, UI coordinates, CSS, ROM data, or factory preset dumps.
2. Output filename convention: `<manufacturer>_<model>.synth.yaml`.
3. Include `schema: patchscreen.profile/v0.1`, `meta`, `capabilities`, `addressing`, `codecs`, `semantic_blocks`, `parameters`, and `golden_tests[]` with hand-verified byte math.
4. For `storage:` (if patch dump/write exists in the spec):
   - Set `verification: draft` and `preserve_unknown_bytes: true`.
   - Use ONLY these enum values:
     - `tier`: none | edit_buffer_only | slot_read_write | slot_read_write_with_names | bank_container
     - `medium`: ram | flash | eeprom | rom
     - `transfer.kind`: single_packet | multi_packet_chunked | multi_block_addressed | bank_container
     - `packing.codec`: raw_7bit | word_14bit_le | word_14bit_be | nibblize_le | nibblize_be | packed_7to8_lsb | packed_7to8_msb
     - `checksum.hook`: none | emu_ones_comp_7f_skip | roland_mod128_checksum | yamaha_twos_comp_7bit | sum_mod128
     - `checksum.over`: wire | unpacked | unpacked_to_wire
     - `field_map[].encoding`: u7 | i7_offset64 | u8 | i8 | u14_le | i14_twos_comp_le | u14_be | bitfield
     - `quirks.post_write_action`: none | emu_unlock_footer | request_edit_buffer
   - Do NOT fabricate unknown offsets. Leave uncertain bytes unmapped and note them in YAML comments.
5. Add one synthetic, clean-room `storage_golden_tests[]` round-trip test and show your checksum arithmetic in comments.
6. Set `rom_disclaimer: "No factory ROM waveforms, firmware, or copyrighted banks bundled."`
````

---

## 6. Strict Legal Hygiene

Every PR touching `profiles/` **MUST** comply with [SPEC.md §1.3](SPEC.md):
- **Allowed:** Clean-room parameter tables, protocol opcodes, timing/checksum metadata, CC/NRPN maps, and synthetic/user-authored Init patch golden tests.
- **Forbidden:** Factory ROM waveforms/samples, firmware binaries (`.dli`, `.bin`, `.syx` OS updates), copyrighted factory preset banks, or copied third-party commercial preset data.
- **Licensing:** Profiles contributed to this repository are dual-licensed under **`MIT OR Apache-2.0`**. If you adapted facts from an open-source reference (e.g., Edisyn, `midi.guide`), cite the upstream source in a header comment.
