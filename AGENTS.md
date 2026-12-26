# AGENTS.md — Authoritative Guide for AI Coding Agents

Welcome to **PatchScreen** (`patchscreen`). This file is the single source of truth for **Claude Code, Codex, Cursor, Gemini CLI, and Antigravity**. Follow it verbatim when adding or updating synthesizers, profiles, or hardware faceplates.

> **Companion References:**
> - JSON Schemas: [`schemas/patchscreen.panel.v1.schema.json`](schemas/patchscreen.panel.v1.schema.json) · [`schemas/patchscreen.controller.v1.schema.json`](schemas/patchscreen.controller.v1.schema.json) · [`schemas/patchscreen.controller_map.v1.schema.json`](schemas/patchscreen.controller_map.v1.schema.json)
> - Reference Flagship & Companion Panels: [`panels/emu_xl7.panel.yaml`](panels/emu_xl7.panel.yaml) · [`panels/emu_proteus2000.panel.yaml`](panels/emu_proteus2000.panel.yaml) · [`panels/korg_ms2000.panel.yaml`](panels/korg_ms2000.panel.yaml) · [`panels/emu_xl7_twister_companion.panel.yaml`](panels/emu_xl7_twister_companion.panel.yaml)
> - Expansion Overlays & Controller Packs: [`profiles/overlays/`](profiles/overlays/) (`patchscreen.overlay/v1`) · [`controllers/`](controllers/) (`patchscreen.controller/v1` & `patchscreen.controller_map/v1`)
> - Live Control Catalog & Browser Sandbox: [`ui/showcase/index.html`](ui/showcase/index.html)
> - Profile & Overlay Authoring Guide: [`docs/CONTRIBUTING_PROFILES.md`](docs/CONTRIBUTING_PROFILES.md)
> - Browser-Only (No-CLI) Prompt: [`docs/BUILD-MY-SYNTH-PROMPT.md`](docs/BUILD-MY-SYNTH-PROMPT.md)

---

## 1. Repository Architecture & How PatchScreen Works

PatchScreen separates **hardware protocol truth** from **front-panel visual layout** and renders every synthesizer through one shared, zero-Node `ES2017` engine:

| Layer | Path | Responsibility |
| :--- | :--- | :--- |
| **Protocol Profile** | `profiles/<mfr>_<model>.synth.yaml` *(+ optional CSV)* | MIDI CCs, NRPNs, SysEx codecs, checksums, parameter ranges, `enum_values`, `storage:` dump specs, and byte-exact `golden_tests[]`. **Zero UI/layout fields.** |
| **Expansion Overlay** | `profiles/overlays/<name>.overlay.yaml` | Declarative `patchscreen.overlay/v1` add-ons (SIMM ROMs, wave/synth boards, firmware upgrades) merging additive `banks[]`, `enum_extensions`, `parameters[]`, and `packet_delay_ms`. |
| **Panel Blueprint** | `panels/<mfr>_<model>.panel.yaml` | Declarative `patchscreen.panel/v1` rack-grid layout referencing canonical `param` IDs from the profile. **Zero MIDI bytes, zero SysEx, zero JS/CSS.** |
| **Controller & Map Packs** | `controllers/*.controller.yaml` · `controllers/*.map.yaml` | Clean-room `patchscreen.controller/v1` knob-box hardware definitions & `patchscreen.controller_map/v1` `Pages A–D` synth bindings (3-file separation from `.panel.yaml`). |
| **JSON Schemas** | `schemas/patchscreen.{panel,controller,controller_map}.v1.schema.json` | Closed contracts validating panels, controller definitions, controller maps, hygiene rules, and grid bounds. |
| **Rust Core & Hub** | `crates/patchscreen-core/`, `crates/patchscreen-engine/`, `crates/patchscreen-hub/` | Profile/overlay/panel/controller loaders & CLI validators (`profile test`, `panel test`, `controller test`), `Q0–Q3` MUX, `MidiPortPool`, `ControllerRouter`, `VaultEngine`, HTTP/WS `:48100` Hub. |
| **DAW Bridge & Packaging** | `plugins/patchscreen-bridge/`, `scripts/` | CLAP/AUv2 (`aumf`)/VST3 total-recall bridge (`rtrb` + sync WebSocket; no `tokio`) + `bundle-bridge.sh`, `build-universal-macos.sh`, and `build-macos-app.sh` (`PatchScreen.app`). |
| **Safari-12 UI** | `ui/` | Zero-Node classic `ES2017` IIFEs (`window.PatchScreen.*`, `3 CSS + 21 JS`), 3 skins (`hardware`, `metal`, `vector`), `panel-renderer.js`, `panel-editor.js`, and `/showcase/` sandbox. |

---

## 2. Inviolable Rules (Never Violate)

1. **Synth / Overlay / Controller Contribution File Boundary:**
   For any synth, expansion overlay, panel, or controller-pack PR, **ONLY** create or edit:
   - `profiles/<mfr>_<model>.synth.yaml` *(optional `profiles/<mfr>_<model>_params.csv`, or `profiles/overlays/<name>.overlay.yaml` for ROM/board/firmware overlays)*
   - `panels/<mfr>_<model>.panel.yaml`
   - Optional `controllers/<model>.controller.yaml` and/or `controllers/<ctrl>_<synth>.map.yaml` *(for MIDI controller packs)*
   - Optionally **one row** in `SYNTHS.md`
   
   **NEVER** edit `ui/`, `crates/`, `plugins/`, `schemas/`, or `docs/SPEC.md` in a synth or controller contribution PR. Zero custom JavaScript, zero `<style>` blocks, zero inline `<svg>`, and zero raw HTML are ever allowed in synth PRs.
2. **Strict Clean-Room Legal Hygiene:**
   - **Never** commit copyrighted factory ROM waveforms, firmware binaries (`.rom`, `.bin`, `.dli`, `.syx` OS updates), copyrighted factory preset banks, PDF manuals, or raster faceplate scans (`.png`, `.jpg`, `.jpeg`, `.webp`, `.gif`, `.bmp`, `.tiff`).
   - All contributed profiles and panels are dual-licensed under **`MIT OR Apache-2.0`**. Cite public upstream references (e.g., official MIDI Implementation Chart, Edisyn, `midi.guide`) in a top-of-file YAML comment.
   - Include `rom_disclaimer: "No factory ROM waveforms, firmware, or copyrighted banks bundled."` in every `.synth.yaml`.
3. **Never Fabricate Unknown MIDI / SysEx Facts:**
   - If a CC, NRPN, SysEx byte offset, checksum, or packing rule is **not** verified from a public MIDI Implementation Chart or real hardware capture, **do NOT guess**. Leave it unmapped or clearly marked `# UNVERIFIED`.
   - Set honest badges: `storage.verification: draft` (or omit `storage:` for CC-only `S0` profiles) and `verification.panel_fidelity: ai_draft` until a human visually inspects or hardware-tests the unit.
   - Always keep `preserve_unknown_bytes: true` on `storage:` definitions.
4. **No External URLs or XSS Payloads in Panels:**
   - Panel YAML strings are strictly plain text. The validator rejects `<script`, `<svg`, `onerror=`, `javascript:`, `http://`, `https://`, and `data:image/` in every string field.
5. **No Custom Runtime Assumptions:**
   - The `ui/` runtime targets **Safari 12+ (`ES2017`)** with zero bundler and zero Node. Every control in `patchscreen.panel/v1` is already implemented with `>=44px` touch targets, dual mouse+touch+keyboard physics, `SM.Dom.escapeHtml()`, and 3-skin CSS token support (`hardware`, `metal`, `vector`).

---

## 3. Hardware Control Component Cheat Sheet (`patchscreen.panel/v1`)

Every `.panel.yaml` **must** conform strictly to [`schemas/patchscreen.panel.v1.schema.json`](schemas/patchscreen.panel.v1.schema.json). Do not invent unlisted types, styles, modes, or icon IDs.

### 3.1 Top-Level Fields

| Field | Type / Values | Required | Notes |
| :--- | :--- | :---: | :--- |
| `schema` | `"patchscreen.panel/v1"` | Yes | Exact literal string. |
| `id` | string matching `[a-z0-9._-]+` | Yes | Convention: `official.<mfr>_<model>.hardware` or `community.<mfr>_<model>.<name>`. |
| `profile_id` | string | Yes | Must match `meta.id` in the target `profiles/*.synth.yaml`. |
| `name` | string | Yes | Human-readable panel name (e.g., `"Korg MS2000 Hardware Map"`). |
| `description` | string | Yes | Concise description of the layout scope. |
| `author` | string | Yes | Attribution string (e.g., `"Community (AI-Drafted via AGENTS.md)"`). |
| `verification` | `{ panel_fidelity, notes? }` | Yes | `panel_fidelity`: `ai_draft` \| `visual_verified` \| `hardware_matched`. |
| `chassis` | `{ columns, default_skin?, show_part_strip?, part_strip_mode? }` | Yes | `columns`: integer `1..24` (default `12`). `default_skin`: `hardware` \| `metal` \| `vector`. `show_part_strip`: boolean. `part_strip_mode`: `compact` \| `tracks`. |
| `sections` | array of `section` or `tab_group` | Yes | Ordered front-panel module blocks. |

### 3.2 Structural Containers (`section` & `tab_group`)

Common fields on both `section` and `tab_group`:
- `id` (string, required)
- `title` (string, required)
- `type`: `"section"` *(default)* \| `"tab_group"`
- `col?` (`1..columns`), `row?` (`>= 1`)
- `colSpan` (`1..columns`, default `4`), `rowSpan` (`>= 1`, default `1`)
- `accent?`: `tone` \| `mod` \| `space` \| `neutral`
- `collapsible?`: boolean
- `visibleByDefault?`: boolean *(default `true`)*

Container-specific fields:
- **`section`**: `grid: { cols: 1..24, rows: 1..24 }`, `controls: ControlSpec[]`
- **`tab_group`**: `tabs: [{ id, label, bindContext?, sections: Section[] }]`

### 3.3 Control Primitives (`controls[]`)

#### Shared Optional Fields (all controls)
`id`, `label`, `subLabel`, `role` (`tone` \| `mod` \| `space` \| `neutral`), `col`, `row`, `colSpan` *(default `1`)*, `rowSpan` *(default `1`)*, `unit`, `showValue`, `ticks`, `stopLabels`, `orientation` (`vertical` \| `horizontal`), `lines`, `digits`.

#### Interactive Controls (require `param`, except `display` which uses `params`)

| `type` | Allowed `style` Values | Other Allowed Props & Defaults | Notes |
| :--- | :--- | :--- | :--- |
| **`knob`** | `skirted` *(default)* \| `pointer` \| `miniknob` \| `encoder` | `param` *(req)*, `mode`: `unipolar` *(default)* \| `bipolar` \| `stepped`, `size`: `sm` \| `md` *(default)* \| `lg`, `ticks`, `stopLabels`, `unit`, `showValue` | Use `bipolar` for signed/center-detent controls (`min < 0`). Use `stepped` for discrete stops. |
| **`fader`** | `vertical` *(default)* \| `horizontal` \| `compact_bank` | `param` *(req)*, `mode`: `unipolar` *(default)* \| `bipolar`, `capStyle`: `bar` \| `led_slit`, `orientation`: `vertical` \| `horizontal`, `ticks`, `unit` | Classic ADSR/mixer sliders; `compact_bank` suits tight mixer groups. |
| **`selector`** | `rotary_detent` *(default)* \| `segmented` \| `led_cycle` | `param` *(req)*, `options`: string[], `iconSet`: string[] *(see 14 IDs below)* | `led_cycle` = single tactile button + vertical LED ladder (MS2000 style). |
| **`toggle`** | `bat_vertical` *(default)* \| `rocker` \| `slide_switch` | `param` *(req)*, `positions`: `2` *(default)* \| `3`, `positionLabels`: string[] | Mechanical 2-way (`switch`) or 3-way (`radiogroup`). |
| **`button`** | `latching` *(default)* \| `momentary` \| `step_key` | `param` *(req)*, `ledColor`: `accent` *(default)* \| `green` \| `amber` \| `red`, `activeValue`, `inactiveValue` | `step_key` suits 16-step sequencers or track buttons. |
| **`display`** | `lcd_2line` *(default)* \| `seven_seg` \| `curve_filter` \| `curve_env` \| `fm_algo` \| `mod_matrix` | `params`: `{ <role>: <param_id> }`, `title`, `lines`, `digits` | Live SVG/monospace readouts updated at `60 fps` during drags. See reserved meta keys below. |
| **`wheel`** *(v1.5)* | `pitch_wheel` *(default)* \| `mod_wheel` \| `xy_pad` \| `joystick` | `mode`: `unipolar` \| `bipolar`, `springReturn?` *(bool; default `true` for `pitch_wheel`/`joystick`, `false` for `mod_wheel`/`xy_pad`)*, `param` *(req for `pitch_wheel`/`mod_wheel`)*, `paramY?` or `params: { x, y }` *(for `xy_pad`/`joystick`)* | 1D grooved wheel or 2D vector joystick / XY pad with spring-return release (`pointercancel`/`touchcancel` safe). |
| **`patch_bay`** *(v1.5)* | `jack_grid` *(default)* \| `virtual_cords` | `param?`, `params?`, `jacks?`: `[{ id, label, kind: "in" \| "out", role? }]` | 1/8" jack bay & routing pill matrix for semi-modular synths. All jack strings pass XSS/URL hygiene. |

**Exact 14 allowed `selector.iconSet` IDs:**
`wave_saw`, `wave_sqr`, `wave_tri`, `wave_sin`, `wave_vox`, `wave_dwgs`, `wave_noise`, `wave_sh`, `wave_ext`, `flt_lpf24`, `flt_lpf12`, `flt_lpf`, `flt_bpf`, `flt_hpf`

**Reserved `display.params` meta keys** (allowed without existing in `profiles/*.synth.yaml`):
- `meta.patch_name`
- `meta.active_param_readout`
- `meta.mod_routes`

#### Framing Primitives (no `param` required)

| `type` | Allowed `style` Values | Other Allowed Props | Purpose |
| :--- | :--- | :--- | :--- |
| **`divider`** | `hairline` \| `groove` | `orientation`: `horizontal` \| `vertical`, `colSpan` | Subtle visual rule inside a section. |
| **`spacer`** | `empty` | `col`, `row`, `colSpan`, `rowSpan` | Empty grid cell for authentic spacing. |
| **`silkscreen_label`** | `plain` \| `badge` \| `header` | `text`, `muted` *(bool)*, `colSpan` | Printed front-panel legend or block caption. |
| **`signal_arrow`** | `inline` | `direction`: `right` \| `left` \| `down` \| `up`, `text?` | Signal-flow indicator (e.g., `OSC → FLT → AMP`). |
| **`led_indicator`** | `jewel` | `label`, `ledColor?` (`accent` \| `green` \| `amber` \| `red`), `bindStatus?`: `online` \| `two_way` \| `one_way` \| `dirty` \| `midi_activity` | Read-only status LED driven by live Hub state. |

> Preview every primitive across all 3 skins (`hardware`, `metal`, `vector`) in [`ui/showcase/index.html`](ui/showcase/index.html). Inspect [`panels/emu_xl7.panel.yaml`](panels/emu_xl7.panel.yaml) and [`panels/korg_ms2000.panel.yaml`](panels/korg_ms2000.panel.yaml) for idiomatic full-panel examples.

---

## 4. Deterministic 5-Step Synth + Faceplate Build & PR Recipe

1. **Step 1 — Gather Source Facts**
   Read the user-supplied public MIDI Implementation Chart, parameter list, and/or front-panel block layout. Summarize the hardware sections, parameter count, storage protocol tier (`S0`, `S2`, `S2-Bank`, `S3`), and chosen Design System controls before writing any files.

2. **Step 2 — Author Profile (`profiles/<mfr>_<model>.synth.yaml`)**
   Copy the matching starter template from `profiles/templates/`:
   - CC/NRPN only (`S0`): `s0_cc_only.synth.yaml`
   - Single-packet 7-bit SysEx (`S2`): `s2_single_packet_7bit.synth.yaml`
   - 7→8 MS-bit packed SysEx (`S2`): `s2_packed_7to8.synth.yaml`
   - Whole-bank dump (`S2-Bank`): `s2_bank_container.synth.yaml`
   - Roland 4-byte `RQ1`/`DT1` (`S3`): `s3_roland_4byte_dt1.synth.yaml`
   
   Add hand-checked `golden_tests[]` (and clean-room `storage_golden_tests[]` if `storage:` is present). Validate immediately:
   ```zsh
   cargo run -p patchscreen-hub -- profile test profiles/<mfr>_<model>.synth.yaml
   ```

3. **Step 3 — Author Panel (`panels/<mfr>_<model>.panel.yaml`)**
   Map real physical front-panel modules left-to-right onto `chassis.columns: 12` (using `tab_group` for secondary/deep pages like FX, Virtual Patch, or Step Sequencer). Reference only `param` IDs that exist in your profile (or the 3 reserved `meta.*` keys on `display`). Follow the exact patterns in [`panels/emu_xl7.panel.yaml`](panels/emu_xl7.panel.yaml) and [`panels/korg_ms2000.panel.yaml`](panels/korg_ms2000.panel.yaml).

   *90/10 Visual Polish Loop:* Humans can tweak AI-drafted layouts directly inside PatchScreen's inline **`Edit Layout`** mode (or **`Edit Visually`** inside `/showcase/`): drag or nudge controls with `← ↑ ↓ →`, adjust spans/styles/labels, optionally align against a local volatile Trace Photo overlay (never saved/uploaded), and click **`Export .panel.yaml`** or **`Copy YAML`** to produce deterministic, minimal-diff YAML ready to validate and commit.

4. **Step 4 — Validate Everything Locally**
   Run all three checks and fix every error until every command exits `0`:
   ```zsh
   cargo run -p patchscreen-hub -- profile test profiles/<mfr>_<model>.synth.yaml
   cargo run -p patchscreen-hub -- panel test panels/<mfr>_<model>.panel.yaml --profile profiles/<mfr>_<model>.synth.yaml
   /System/Library/Frameworks/JavaScriptCore.framework/Versions/Current/Helpers/jsc ui/tests/smoke-jsc.js
   ```
   *(Pass `--markdown-summary` to `panel test` to emit a GFM coverage table + ASCII section layout map. If you added an expansion overlay under `profiles/overlays/` or a controller pack under `controllers/`, also run `cargo run -p patchscreen-hub -- profile test --all` and `cargo run -p patchscreen-hub -- controller test --all`. On Linux without `jsc`, run `node --check` on `ui/**/*.js` and rely on GitHub Actions PR CI for full cross-checks. If your profile has `storage:`, also run `cargo run -p patchscreen-hub -- profile sim profiles/<mfr>_<model>.synth.yaml`.)*

5. **Step 5 — Branch, Commit, Push & Open PR**
   - Create branch: `git checkout -b synth/<mfr>-<model>`
   - Verify `git status` shows **only** `profiles/`, `panels/`, and (optionally) `SYNTHS.md`.
   - Open a PR completing the checklist below.

### Mandatory Synth Contribution PR Checklist
- [ ] Only `profiles/`, `panels/`, and optional `SYNTHS.md` row modified (zero `ui/`, `crates/`, `plugins/`, `schemas/` edits).
- [ ] Clean-room hygiene confirmed: no factory ROMs, firmware binaries, copyrighted preset banks, PDF manuals, or raster faceplate scans.
- [ ] Public MIDI Implementation / upstream open-source references cited in YAML header comments.
- [ ] Two-Axis Verification Badges declared honestly (`Protocol Readiness` × `Panel Fidelity`).
- [ ] All unconfirmed CC/SysEx offsets marked `# UNVERIFIED` with `draft` / `ai_draft`.
- [ ] Exact validator output pasted (`profile test`, `panel test`, mapped parameter count `X / Y`).

---

## 5. Self-Healing Validator Error Guide

When `patchscreen panel test` or `patchscreen profile test` fails, fix the root cause directly instead of looping:

| Error Code / Pattern | Meaning | Exact Fix |
| :--- | :--- | :--- |
| **`PARAM_NOT_FOUND`** | A control's `param` or `display.params.<role>` does not exist in `profile.compile_schema()`. | Copy the exact canonical ID from `profiles/<mfr>_<model>.synth.yaml` (or use one of the 3 reserved `meta.*` keys on `display`: `meta.patch_name`, `meta.active_param_readout`, `meta.mod_routes`). |
| **`UNKNOWN_STYLE`** | A control specifies a `type`, `style`, `mode`, `size`, `iconSet`, `ledColor`, `role`, or `bindStatus` outside Contract A. | Replace with an exact value from §3.3 above (e.g., use `pointer` instead of `rotary`, `bat_vertical` instead of `switch`, `wave_sqr` instead of `square`). |
| **`GRID_OVERLAP`** | Two controls in the same `section` (or two `section`s on the chassis grid) occupy overlapping `(col, row, colSpan, rowSpan)` rectangles — or a span exceeds `grid.cols` / `chassis.columns`. | Recalculate `col + colSpan - 1 <= grid.cols` and `row + rowSpan - 1 <= grid.rows`, shift colliding controls to free cells, or omit `col`/`row` to let the engine auto-place controls sequentially. |
| **`HYGIENE_VIOLATION`** | A string in `.panel.yaml` contains `<script`, `<svg`, `onerror=`, `javascript:`, `http://`, `https://`, or `data:image/`. | Remove all HTML/SVG tags, inline event handlers, external URLs, and data URIs. Put external source citations in YAML `#` comments or PR descriptions — never inside panel string fields. |
| **`GOLDEN_MISMATCH`** | A `golden_tests[]` or `storage_golden_tests[]` encode/decode/checksum output differs from the declared expected hex bytes. | Re-verify bit shifts, 7-bit masking (`& 0x7F`), endianness, `packing.codec`, and `checksum.hook` arithmetic against the MIDI Implementation Chart. Show the byte math in a comment above the test and re-run `profile test`. |

---

## 6. Two-Axis Verification Badges

Always report MIDI accuracy and faceplate accuracy separately so musicians are never misled:

| Axis 1: Protocol Readiness (`.synth.yaml`) | Axis 2: Panel Fidelity (`.panel.yaml`) | Meaning |
| :--- | :--- | :--- |
| `draft` | `ai_draft` | AI-generated starting point; passes schema/collision validation, not yet checked on hardware. |
| `community_beta` | `visual_verified` | Golden byte vectors pass CI and a human visually verified the layout against the real synth. |
| `hardware_verified` | `hardware_matched` | Verified end-to-end over real 5-pin DIN MIDI and matched against a physical unit (model + firmware logged in PR). |
