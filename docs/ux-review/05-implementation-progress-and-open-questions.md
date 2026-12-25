# PatchScreen — UX Implementation Progress Log & Open Design Questions

> **Status:** Active Progress Log (Dec 23–25 Waves 1–4 Implemented — UX Lock-In, 5-Essentials, Live 32-Part Mixer, Overlays/Bridge UI, & `C1–C3` Controller Map Builder Shipped)  
> **Scope:** `ui/` live zero-Node `ES2017` codebase (`shell/`, `components/`, `stages/`, `showcase/`)  
> **Date:** December 2026  
> **Companion Docs:** [README.md](README.md) · [01-linguistics-and-terminology-audit.md](01-linguistics-and-terminology-audit.md) · [02-ui-declutter-and-consolidation.md](02-ui-declutter-and-consolidation.md) · [03-missing-workflows-and-bugs.md](03-missing-workflows-and-bugs.md) · [04-ui-layout-types-evaluation.md](04-ui-layout-types-evaluation.md) · [ADVERSARIAL-REVIEW.md](../ADVERSARIAL-REVIEW.md) · [feature-roadmap-and-ux-curation.md](../feature-roadmap-and-ux-curation.md) · [DEDICATED-CONTROLLER-PROGRAMMER-INVESTIGATION.md](../DEDICATED-CONTROLLER-PROGRAMMER-INVESTIGATION.md)

---

## §1. Implementation Progress Ledger

All unblocked `P0`/`P1` client-side UX, safety, declutter, copy, and affordance improvements from audits `01`–`04` have landed across `ui/shell/`, `ui/components/`, and `ui/stages/` with **zero changes** to `ui/shell/index.html`, `crates/`, `plugins/`, `profiles/`, or normative specs. *(Smoke-test alignment in `ui/tests/smoke-jsc.js` runs in the adjacent verification step.)*

### 1.1 Safety & Correctness Bugs (`B-01`..`B-09`)

| ID | Severity | Status | Files Touched | What Changed |
| :-: | :---: | :---: | :--- | :--- |
| **`B-01`** | Critical | **Implemented** | `ui/components/utility-tabs.js`, `ui/components/components.css` | Mandatory 2-step confirmation for **Write to Slot** (`data-sm-hw-push` opens preview + `Confirm Write` `data-sm-hw-confirm-write` / `Cancel`; only confirm calls `writeHwSlot` with `{ dry_run: false, allow_hw_write: true }`) and 2-step inline **Delete** → `Confirm Delete` (`data-sm-util-delete-confirm`) / `Cancel` for user patches. |
| **`B-02`** | High | **Implemented (Client Persistence + Live `Port A+B` Wire Emit)** | `ui/shell/store.js`, `ui/stages/multi-mixer.js`, `crates/synthmod-hub/src/server.rs` | Persisted per-synth `mixerVolumes`/`mixerPans`/`mixerMutes` scaling across `1..=partCount` (`1..32` on Proteus 2000) **plus** live `POST /v1/instruments/{id}/mixer` (`CC 07`, `CC 10`, `CC 00`/`CC 32`/`PC` across `Port A` `1..16` and `Port B` `17..32` with `25 ms` drag coalescing & immediate release flush). |
| **`B-03`** | High | **Implemented** | `ui/shell/store.js` | Async Hub `savePatch()` sets `'Saved locally (syncing…)'` first, then transitions to `'Saved & Synced'` on success or `'Saved locally — Hub sync failed'` + warning toast on HTTP/network failure. Offline Demo mode remains synchronous. |
| **`B-04`** | High | **Implemented** | `ui/shell/store.js` | `selectPatch(patchId)` now uses strict `findPatchById` instead of silently falling back to `st.patches[0]`: hydrates matching Hub `hubPresetResults` hits, or returns `false` with `'Patch not found'` without wiping `A`/`B`. |
| **`B-05`** | High | **Implemented** | `ui/shell/app.js`, `ui/components/utility-tabs.js` | Added `data-sm-keep-focus="1"` to all `<input>` and `<textarea>` elements in `utility-tabs.js`; `app.js` `syncAll()` preserves focus on any text/search/number/password/url/email or `data-sm-keep-focus` element inside `stageRoot` while on the same screen, tab, and theme. |
| **`B-06`** | Medium | **Mitigated (Honest Tooltip)** | `ui/components/part-strip.js`, `ui/stages/xl7-hardware-map.js` | Added honest tooltip on `L1..L4` (`Patch-level Quick Edit active — per-layer parameter isolation pending`) so the UI never implies isolated per-layer state before backend scoping lands (`S-05`). |
| **`B-07`** | Medium | **Implemented** | `ui/shell/store.js`, `ui/shell/app.js` | `setLayout('hardware_map')` and `selectSynth()` now strictly require `def.hasHardwareMap === true` (removed `hasBindingsFor` override). `Hardware` button renders with `aria-disabled="true"` + `.is-disabled` (not native `disabled`) so click/hover works and displays an explanatory toast on knobless racks. |
| **`B-08`** | Low | **Implemented** | `ui/shell/synths.js`, `ui/stages/custom-grid.js`, `ui/stages/xl7-hardware-map.js` | Replaced stale `'braun'` theme fallbacks with `'hardware'`. Set `hasFilter: false` **only** on `tx81z` (preserving `hasHardwareMap: false` on all 6 knobless synths) and added an honest **`4-Op FM Mod & Feedback`** SVG bar preview (`renderFmModPreviewSvg`, zero fake `Hz` readout) updated live inside `onDragValue`. |
| **`B-09`** | Low | **Implemented** | `ui/shell/shell.css`, `ui/components/patch-bar.js` | Fixed `.sm-patch-bar` to a 1-row flex container (`display: flex; align-items: center; justify-content: space-between; flex-wrap: wrap; padding: 6px 12px;` with `margin-right` spacing and zero flexbox `gap`). Added `-webkit-appearance: none; -moz-appearance: none; appearance: none;` on `.sm-select` to remove double dropdown arrows. |

### 1.2 Declutter & Vertical Pixel Relief (`C-01`..`C-11`, `D-01`..`D-12`)

| Items | Status | Files Touched | What Changed |
| :--- | :---: | :--- | :--- |
| **`C-01`**, **`D-07`** | **Implemented** | `ui/shell/shell.css`, `ui/components/patch-bar.js` | Collapsed Patch Bar to 1 tight row; removed duplicate `.sm-synth-badge`; hid `Software Only` sync pill when `hwSyncState === 'unlinked'`. |
| **`C-02`**, **`D-08` (footer)** | **Implemented** | `ui/components/broadcast-bar.js`, `ui/components/components.css` | `broadcast-bar.js` now returns `''` (**zero height**) when idle (`!last`), dismissed (`data-sm-bc-dismiss`), or `!store.isBroadcastEnabled()`. When active, renders a sleek dismissible 1-line `Label Sync` confirmation strip. |
| **`C-03`**, **`D-12`** | **Implemented** | `ui/stages/custom-grid.js`, `ui/components/part-strip.js`, `ui/components/components.css` | Deleted redundant `.sm-cg-foot` (`synth.note` + duplicate patch tags) and separate `.sm-cg-toolbar` card; merged `Essential (8) | All (16)` + `MIDI Learn` cleanly into `part-strip` via `opts.rightHtml` (`.sm-part-strip-right`), keeping listeners bound after every render/update. |
| **`C-04`**, **`D-01`..`D-06`** | **Implemented (Deduplicated; Tab Merge Pending `S-01`)** | `ui/components/utility-tabs.js` | Removed duplicate `Synth Settings` card from `Settings` (single authoritative copy in `Synths & MIDI`). Moved `Desktop Hub Connection` and `Label Sync` toggle into `Settings`. Removed duplicate `renderHubStatusPillsHtml` and duplicate `Recall` banner from `Diagnostics`; removed duplicate `Follow` button from `Synths & MIDI`; suppressed redundant `MIDI Thru`/`Control Source` per-instrument pills unless overriding Hub defaults. Relocated `Simulate CC` into `Diagnostics` as `Test CC Input` (`data-sm-diag-sim-cc`). |
| **`C-06`**, **`D-08`–`D-10`** | **Implemented** | `ui/stages/xl7-hardware-map.js`, `ui/components/mod-matrix.js`, `ui/components/part-strip.js` | Removed redundant `Layer` stat tile and raw `0–127` stat tiles from Filter/Envelope OLED tabs; added `opts.hideTitle === true` on `mod-matrix.js` to kill double `PatchCords Matrix` title; fixed `CH XX \| Channel XX Volume` → `Part XX \| Volume`; removed duplicate `Active:` text in `part-strip.js`. |
| **`C-07`**, **`D-11`** | **Implemented** | `ui/stages/xl7-hardware-map.js` | Removed `.sm-xl7-hw-badge` text row injected above Knob A, restoring uniform `4×4` matrix height while keeping the SVG ghost arc and plain-English OLED takeover line. |
| **`C-08`** | **Implemented** | `ui/components/part-strip.js` | Compacted verbose 1-way single-part banner to `1-Part · Send-Only` + `Send Sound` (+ optional `opts.rightHtml`). |
| **`C-09`** | **Implemented** | `ui/shell/app.js`, `ui/stages/custom-grid.js` | Removed `(Ctrl)` suffix from synth `<option>` items and removed duplicate `N CC bound` badge on `Standard` toolbar; header `N Mapped` badge is now a clickable `<button>` opening `Synths & MIDI`. |
| **`C-10`** | **Implemented** | `ui/stages/custom-grid.js`, `ui/stages/xl7-hardware-map.js` | Stripped raw `0–127` numeric echoes from Filter & Envelope curve headers, keeping only derived `fmtHz(cutoff)` on real filter curves (and zero fake `Hz` on `tx81z`). |
| **`C-11`** | **Implemented** | `ui/shell/app.js`, `ui/components/utility-tabs.js` | Resolved typing-focus guard attribute mismatch via `data-sm-keep-focus="1"` (see **`B-05`**). |

### 1.3 Linguistics, Plain-English Copy & Brand Hygiene (`L-01`..`L-42`, `T-01`..`T-12`)

| Area | Status | Files Touched | What Changed |
| :--- | :---: | :--- | :--- |
| **Internal spec/gate/ticket leaks** (`tier2b_scratch_slots`, `S3/S2-Bank`, `U2 Live Binding`, `Q2 Wire Rate`) | **Implemented** | `ui/components/patch-bar.js`, `ui/components/utility-tabs.js` | Replaced with plain musician copy: `Restoring synth parts…`, `aria-label="Session recall progress"`, `Reserved for session recall (locked)`, `Full Bank + Names` / `Bank Read & Write` / `Full-Bank Backup Write` / `Live Sound Only` / `App Library Only`, `Control Bandwidth (Q2)` in Diagnostics, `Desktop Hub Connection` in Settings. |
| **Raw keys & build internals** (`soft_thru`/`softThru`, `daw_ownership`, `experimental_hw_write`, `SQLite`, `0x53`) | **Implemented** | `ui/shell/app.js`, `ui/components/utility-tabs.js` | Replaced with `MIDI Thru: Auto`, `Control Source: This Screen`, `Synth Memory Writes: Off (Safe Mode)`, `Internal Link Self-Test (0x53)`, `UI Version`, `Update ready — click to reload`, and `This view couldn't load. Switch to Standard view or reload.` |
| **Protocol dumps on synth & knob cards** (`DT1/RQ1`, `Packed 7-to-8`, `VMEM`, `PP 21`, `VCED 1`) | **Implemented** | `ui/shell/synths.js` | Rewrote `badge` and `note` strings across all 7 synths into calm musical descriptions; changed `m1000` & `tx81z` control `addr` strings to `Param xx`; updated `vector` skin description. |
| **DevOps / test-harness phrasing** (`Dry-Run`, `Pull & Edit`, `Push Local`, `Audition (RAM)`, `Simulate CC`) | **Implemented** | `ui/components/patch-bar.js`, `ui/components/utility-tabs.js`, `ui/components/midi-learn.js`, `ui/components/broadcast-bar.js` | Replaced with `Preview Write` / `Ready to write` (omitting raw `B` byte count), `Load from Synth` / `Write to Slot`, `Preview on Synth`, `Refresh Names`, `Read Full Bank`, `Keeps hidden synth settings intact. Always creates a backup first.`, `Follows the synth you touch — ignores DAW playback and won't jump while you drag.`, `Beta` / `Community Profile`, `Not paired — paste the pairing code from your desktop app, or open its pairing link.` Moved `Simulate CC` out of musician UI to `Diagnostics` (`Test CC Input`). |
| **Term conflict normalization (`T-01`..`T-12`)** | **Implemented** | Across `shell/`, `components/`, `stages/` | Locked `Standard` / `Hardware` view labels, `Essential (8)` / `All (16)` (removed `"8 Macros"`), `Part` (`Parts (1–16)`), `Mod Matrix` (`No modulation routes in this patch.`), `Lock View \| Auto-Follow`, `+ Manage Synths…`, `aria-label="Active Synth"`, `In Switcher ✓`, `External Controller Mapping` (removed `"2nd Box"`), `Quick Map 8 Knobs (CC 16–23)`, plain-English physical knob takeover copy (`Matched to physical knob (<val>)` / `Physical knob is at <val> — turn past <val> to take over`). |
| **Brand hygiene (`PatchScreen` vs. internal `synthmod`)** | **Implemented** | `ui/shell/app.js`, `ui/components/utility-tabs.js`, `ui/components/patch-bar.js` | Removed user-facing `"SynthMod"` / `"SYNTHMOD"` prose from rendered UI (e.g., backup prompt reads `Choose a PatchScreen backup (.json) or paste backup data below.`). **Intentionally preserved** internal compatibility identifiers: `window.SynthMod`, `synthmod.*` `localStorage` keys, and JSON backup schema value `"synthmod.backup/v1"`. |

### 1.4 Discoverable Affordances (`A-01`..`A-09`)

| ID | Status | Files Touched | What Changed |
| :-: | :---: | :--- | :--- |
| **`A-01`** | **Implemented** | `ui/components/knob.js`, `ui/components/components.css` | Added visible `✎` cue on editable labels (`title="Click to rename · Blank resets to <default>"`, hidden in Learn Mode) plus inline `"Blank = default"` placeholder and reset button (`data-sm-rename-reset`). |
| **`A-02`** | **Implemented** | `ui/components/knob.js` | Added double-click revert tooltip (`Double-click to revert to saved value`) and faint saved-value tick dot (`opts.savedVal`) on the track when tweaked away from saved. |
| **`A-03`** | **Implemented** | `ui/components/knob.js`, `ui/components/components.css` | Added live compact `FINE` pill (`data-sm-fine-pill`) visible while `Shift` or `>40 px` horizontal fine-drag latch is active. |
| **`A-04`** | **Implemented** | `ui/components/knob.js` | Added `aria-keyshortcuts="ArrowUp ArrowDown Shift+ArrowUp Shift+ArrowDown Home End"` on `.sm-knob-dial`. |
| **`A-05`** | **Implemented** | `ui/shell/app.js`, `ui/shell/shell.css` | Replaced native `disabled` on `Hardware` button with `aria-disabled="true"` + `.is-disabled`, restoring tooltip hover and firing a clear toast on click explaining to use `Standard` + `MIDI Learn`. |
| **`A-06`** | **Implemented** | `ui/components/knob.js`, `ui/components/components.css` | Added explicit `Tap to map` / `Turn knob…` Learn-mode ring/state cue while suppressing the `✎` rename affordance during Learn Mode. |
| **`A-07`** | **Implemented** | `ui/components/knob.js` | Enabled subtle modulation-range arc across **all 3 skins** (`hardware`, `metal`, `vector`) with `title="Modulation range"`. |
| **`A-08`** | **Implemented** | `ui/components/patch-bar.js` | Added visible `Enter to save · Esc to cancel` hint inside the Save popover. |
| **`A-09`** | **Implemented** | `ui/components/knob.js` | Replaced silent `aria-hidden` hover-only renamed dot with accessible SR-only renamed indicator text. |

### 1.5 Unblocked Studio Workflows (`W-01`, `W-02`, `W-04`, `W-05`, `W-08`, `W-10`)

| ID | Status | Files Touched | What Changed |
| :-: | :---: | :--- | :--- |
| **`W-01`** | **Implemented** | `ui/shell/app.js`, `ui/shell/shell.css` | Persistent compact `.sm-status-pill` beside `[data-sm-synth-select]`: `● Live`, `● 1-Way`, `Reconnecting…`, clickable `Pair Hub` → `Settings`, clickable `Demo` → `Settings`. |
| **`W-02`** | **Implemented (Patch Bar Triggers)** | `ui/shell/store.js`, `ui/components/patch-bar.js` | Added `store.stepPatch(-1 \| +1)`, `<` / `>` steppers (`data-sm-patch-prev`/`data-sm-patch-next`), and `Browse…` (`data-sm-patch-browse` → `store.openUtility('patches')`). *Presentation decision (drawer vs. full view) tracked in `S-02`.* |
| **`W-04`** | **Implemented** | `ui/shell/store.js`, `ui/components/patch-bar.js` | Added `store.revertPatch()`, `store.initPatch()`, and `store.copyAB(fromSlot, toSlot)` wired into compact `[A \| B \| ▾]` menu (`Copy A → B`, `Copy B → A`, `Revert to Saved`, `Init Patch`). |
| **`W-05`** | **Implemented** | `ui/shell/store.js`, `ui/shell/app.js`, `ui/components/patch-bar.js` | Upgraded Undo snapshots to full patch context (`patchId`, `patchName`, `patchCategory`, `patchTags`, `valuesA`, `valuesB`, `savedValues`, `labels`, `savedLabels`, `dirty`, `activeAB`, `hwLink`, `hwSyncState`). Added `redoStack` / `canRedo()` / `redo()`, inline `[Redo]` button inside `.sm-toast`, `Redo` item in `[A\|B\|▾]` menu, and global `Cmd/Ctrl+Z` / `Cmd/Ctrl+Shift+Z` shortcuts. |
| **`W-08`** | **Implemented (Live OS Dropdowns)** | `ui/components/utility-tabs.js`, `crates/synthmod-hub/src/` | Upgraded from manual text inputs to live OS MIDI port dropdowns via `GET /v1/midi/ports` with runtime hot-rebind on `PUT /v1/instruments/{id}/settings` (Dec 23 wave). |
| **`W-10`** | **Implemented** | `ui/shell/store.js`, `ui/components/patch-bar.js`, `ui/components/broadcast-bar.js`, `ui/components/utility-tabs.js` | Added live `HW Name: X/max` counter (`data-sm-save-name-counter`) with truncation preview inside Save popover using `name_max_len`. Added persisted `isBroadcastEnabled()` / `setBroadcastEnabled(bool)` `Label Sync` toggle in `Settings` (skips outward `sendControlRename` and broadcast log when `false`). |

### 1.6 Post-Dec 22 Waves, UX Lock-In & 5-Essentials Pass (Dec 23–25)

| Wave | Status | Key Files / Capabilities Shipped |
| :--- | :---: | :--- |
| **Live MIDI Port Discovery & LAN Pairing (Dec 23)** | **Implemented** | `GET /v1/midi/ports`, runtime hot-rebind (`PUT /v1/instruments/{id}/settings`), `GET /v1/hub/pairing`, `This Computer (Hub)` / `Screen Client (Remote)` role badge, `Pair iPad / Second Screen` card, `My Rig (On This Hub)` vs. `All Supported Synths`, and guided `No MIDI Interface Detected` empty state (`W-08` upgraded to live OS dropdowns). |
| **Hardware Control Design System & `synthmod.panel/v1` (`P1–P5`, Dec 24)** | **Implemented** | `schemas/synthmod.panel.v1.schema.json`, `crates/synthmod-core/src/panel.rs`, `ui/components/controls-basic.js`, `ui/components/controls-display.js`, `ui/stages/panel-renderer.js`, `ui/stages/panel-editor.js` (`SM.PanelEditor` + deterministic YAML export), `panels/emu_xl7.panel.yaml`, 81-control **Korg MS2000** (`profiles/korg_ms2000.synth.yaml` + `panels/korg_ms2000.panel.yaml` incl. Virtual Patch 1–4 & 16-step Mod Seq), uncapped dynamic schema lookup in `ui/shell/store.js`, Two-Axis `Protocol × Panel Fidelity` status-pill tooltips in `ui/shell/app.js`, `/showcase/` Panel Sandbox, and `20`-script `ui/shell/index.html`. |
| **UX Lock-In Wave (Dec 24)** | **Implemented** | **`S-01`:** Gear collapsed to **2 tabs (`Setup` \| `Diagnostics`)**; `Patches` removed from Gear tablist.<br>**`S-02`:** Minimal **slide-out Patch Drawer** over full-screen editors (`460 px` on `≥768 px`, full-width on `<768 px`).<br>**`S-03`/`S-03b`/`S-03c`:** Minimal **flat console view tabs** (text + `2 px` active underline, zero pill boxes) beside Gear, auto-hiding unavailable views (`XL-7` / `MS2000`: `Standard · Hardware · Mixer`; `Proteus 2000`: `Standard · Mixer`; `Matrix-1000`: hidden completely since `Standard` is the only view), plus full-screen `ui/stages/multi-mixer.js` (`Part`, `Patch`, `Vol`, `Pan`, `Mute`, `Edit`).<br>**`S-07`:** **`PatchScreen`** user-facing brand (zero `"SYNTHMOD"` / `"SynthMod"`, incl. `index.html` header `aria-label="PatchScreen Navigation"`), calm single `Label Sync` toggle, auto-hidden unavailable view tabs. |
| **Hardening, 5-Essentials & 32-Part Parity Wave (Dec 25 Waves 1–2)** | **Implemented** | **Inline Pairing QR:** Pure-JS `ES2017` ISO/IEC 18004 V1–V8 ECC-L SVG encoder (`ui/components/qr-code.js`, verified via macOS CoreImage `CIDetectorTypeQRCode`) in `Setup → Pair iPad / Second Screen`.<br>**`Test MIDI Link`:** `POST /v1/instruments/{id}/ping` (`data-sm-ping-midi`) in `Synth Settings`.<br>**5 Essentials (`2B`, `3A`, `5`/`S-04`, `2A`):** Read-Only Visual Patch Diff (`Current vs Saved` \| `A vs B` via `Compare Changes…`), Scoped Smart Mutate (`subtle`/`bold` + volume/pan/tuning/routing/attack/release safety blocklist + 1-step Undo), collapsible 1-row MIDI-only `Q1` Audition & Panic strip (`Note · Maj · Min · m7 · Hold · Panic` via `POST /v1/instruments/{id}/audition`, zero WebAudio), and 1-click `Download Vault Backup` (`synthmod.backup/v1`).<br>**32-Part & Schema Alignment:** Lifted `1..16` Multi Mixer channel clamp to `1..=partCount` (`1..32` on 736-param Proteus 2000) and aligned `ui/shell/synths.js` bank IDs (`user0..user3`, `rom14`, `rom_composer`, `internal_ram`) & `ms2000` `wireIndex` (`0..96`) + `storage_stub` readiness. |
| **Bridge/Overlay Config, Live 32-Part `/mixer` & `C1–C3` Controller Map Builder (Dec 25 Waves 3–4)** | **Implemented** | **DAW Total-Recall Bridge Card (`Setup`):** `GET/PUT /v1/instruments/{id}/bridge-config` (`tier1\|tier2a\|tier2b`, `allow_flash_writes`, `hub_url`, profile `macro_params`).<br>**Hardware Expansions & Firmware Overlays Card (`Synth Settings`):** `GET/PUT /v1/instruments/{id}/overlays` (`emu.rom.composer`, `roland.sr_jv80.vintage`, `oberheim.matrix1000.v120`) triggering live `/schema` expansion.<br>**Live 32-Part Multi Mixer Wire Emit & P2K 1U Panel:** `POST /v1/instruments/{id}/mixer` (`Port A` `1..16`, `Port B` `17..32` badges) + `panels/emu_proteus2000.panel.yaml` (`53/736` params).<br>**Controller Map Builder (`C1–C3`):** `controller_activity` WS 1-sec physical Learn, Twister/BeatStep/LCXL templates (`Pages A–D`, `pickup\|scaled\|jump`), `Learn Knob` in `panel-editor.js`, and deterministic **`Export Controller Map (.map.yaml)`** (`3 CSS + 21 JS` scripts, `1,735+` `smoke-jsc.js` assertions). |

---

## §2. Decision & Deferral Status (`S-01`..`S-08`)

6 decisions are now **locked & implemented** (`S-01`, `S-02`, `S-03`, `S-04`, `S-06`, `S-07`); the remaining 2 are cleanly **deferred** to post-MVP (`S-05`, `S-08`).

### `S-01` — Utility Tab Consolidation *(LOCKED & IMPLEMENTED — Dec 24)*
- **Decision:** Collapsed Gear to **2 tabs: `Setup` \| `Diagnostics`** (`Patches` removed from Gear tablist and promoted to the slide-out Patch Drawer via `Browse…`).
- **Implementation:** `Setup` merges `Visual Skin`, `Desktop Hub Connection` + pairing card, `Label Sync`, concise routing summary, `My Rig`, single authoritative `Synth Settings` (live `MIDI In`/`Out` dropdowns), `All Supported Synths`, and `External Controller Mapping`. `Diagnostics` stays focused on telemetry, `Test CC Input`, `Internal Link Self-Test (0x53)`, and `Label Sync Event Log`.
- [x] **Locked (`S-01`):** `2-Tab Gear (Setup | Diagnostics)` — implemented.

### `S-02` — Patch Browser Presentation *(LOCKED & IMPLEMENTED — Dec 24)*
- **Decision:** Minimal **slide-out Patch Drawer** mounted over full-screen visual editors (`460 px` right slide-over on `≥768 px`, full-width on `<768 px`) via `Browse…` in the Patch Bar — keeping editors mounted underneath.
- **Implementation:** `renderPatchDrawerHtml` / `bindPatchDrawer` (`ui/components/utility-tabs.js`) + `isPatchDrawerOpen` / `openPatchDrawer` / `closePatchDrawer` / `togglePatchDrawer` (`ui/shell/store.js`). Clicking `Load` or `×` closes the drawer; `Preview on Synth`, search, tag filtering, and sub-tab switches keep it open.
- [x] **Locked (`S-02`):** `Slide-Out Patch Drawer (460 px / full-width mobile)` — implemented.

### `S-03` — Multitimbral `Multi / Mixer` View & Flat Console Tabs *(LOCKED & IMPLEMENTED — Dec 24)*
- **Decision (`S-03` / `S-03b` / `S-03c`):** Minimal **flat console view tabs** (plain text + `2 px` active underline, zero pill boxes) beside Gear, **auto-hiding unavailable views**:
  - `XL-7` / `Proteus 2000` / `MS2000`: `Standard · Hardware · Mixer` *(Proteus 2000 1U rack faceplate `panels/emu_proteus2000.panel.yaml` shipped in Wave 3)*
  - `Matrix-1000`: view tabs **hidden completely** (`Standard` is the only view)
- **Implementation:** `ui/stages/multi-mixer.js` (`Part`, `Patch`, `Vol`, `Pan`, `Mute`, `Edit`, `Port A`/`Port B` badges) backed by persisted per-synth channel state scaling across `1..=partCount` (`1..32` on Proteus 2000) **and** live Hub `POST /v1/instruments/{id}/mixer` (`CC 07`, `CC 10`, `CC 00`/`CC 32`/`PC`) wire emission.
- [x] **Locked (`S-03`):** `Flat Console Tabs + Live 1..=partCount Multi Mixer Stage` — implemented.

### `S-04` — Hands-Free `Q1` Note / Chord Audition & 3-Layer MIDI Panic *(LOCKED & IMPLEMENTED — Dec 25)*
- **Decision:** **MIDI-only** `Q1` Audition (`Note · Maj · Min · m7` + `Hold` + 3-Layer `Panic`) — honest real hardware audio, **zero fake WebAudio tone** in Demo mode.
- **Implementation:** Hub `POST /v1/instruments/{id}/audition` (`note_on`, `chord`, `note_off`, and 3-layer `panic` `CC 64=0, 120=0, 123=0` enqueued into `PriorityMux` `Q1`, never echoed to DAW Virtual Out) + compact `Audition` toggle (`data-sm-audition-toggle`) in `ui/components/patch-bar.js` & `store.triggerAudition(...)`.
- [x] **Locked (`S-04`):** `MIDI-only Q1 Audition & 3-Layer Panic Strip` — implemented.

### `S-05` — `Standard` Parameter Remapping (`W-06`) & Per-Layer `L1..L4` Scoping *(DEFERRED OUT OF MVP)*
- **Status:** Deferred out of MVP into post-MVP **`DEDICATED-CONTROLLER-PROGRAMMER-INVESTIGATION.md`** (and deep `layer1..4.*` schema-driven editing in Gate `R3`), keeping the v0.1 MVP lean while preserving the honest `L1..L4` tooltip today.
- [ ] **Deferred (`S-05`):** See [DEDICATED-CONTROLLER-PROGRAMMER-INVESTIGATION.md](../DEDICATED-CONTROLLER-PROGRAMMER-INVESTIGATION.md) & Gate `R3`.

### `S-06` — End-to-End Physical External Controller Routing (`W-09` / `C1 → C3`) *(IMPLEMENTED — Dec 25 Waves 3–4)*
- **Status:** **Implemented** across `synthmod-core` (`controller.rs` + JSON Schemas), `synthmod-engine` (`ControllerRouter` 7/14-bit CC/NRPN/3 relative modes, `Pickup`/`Scaled`/`Jump` takeover, `150 ms` TX-suppressed LED-ring feedback), `synthmod-hub` (`MidiPortPool` `ControllerPort`, live translation, `controller_activity` WS Learn, `synthmod controller test` CLI), `controllers/*.yaml`, `panels/emu_xl7_twister_companion.panel.yaml`, and `ui/` (`midi-learn.js` Controller Map Builder + `panel-editor.js` `Learn Knob` & `.map.yaml` export).
- [x] **Implemented (`S-06`):** `C1 → C3` Dedicated Controller Programmer Mode — see [DEDICATED-CONTROLLER-PROGRAMMER-INVESTIGATION.md](../DEDICATED-CONTROLLER-PROGRAMMER-INVESTIGATION.md).

### `S-07` — Brand Name, `Label Sync` Toggle & Auto-Hidden Tabs *(LOCKED & IMPLEMENTED — Dec 24)*
- **Decision:**
  - User-facing product brand locked to **`PatchScreen`** (zero `"SYNTHMOD"` / `"SynthMod"` in rendered UI, including `ui/shell/index.html:13` `aria-label="PatchScreen Navigation"`).
  - Calm single **`Label Sync`** toggle in `Setup` (no per-protocol checkbox clutter).
  - Auto-hidden unavailable view tabs (replacing `aria-disabled` `Hardware` button clutter on knobless racks).
- [x] **Locked (`S-07`):** `PatchScreen` brand + single `Label Sync` toggle + auto-hidden unavailable tabs — implemented.

### `S-08` — `Focus / Perform` Tablet Mode & Writable `Mod Matrix` *(DEFERRED → Post-`R3`/`R4`)*
- **Status:** Deferred post-`R3`/`R4`. Note that **Korg MS2000 Virtual Patch 1–4** already renders cleanly inside the universal `panel_renderer` (`panels/korg_ms2000.panel.yaml`); generic writable `Mod Matrix` cord editing awaits Gate `R4+` cord-write SysEx codecs, and `Focus / Perform` tablet sizing awaits `S-04` Audition in Gate `R3`.
- [ ] **Deferred (`S-08`):** Tracked for post-`R3`/`R4+`.

---

## §3. Hard Invariants Preserved

Every change in §1 strictly respected all repository and runtime invariants:

- **Asset Count (`ui/shell/index.html`):** Strictly **3 CSS** (`tokens.css`, `shell.css`, `components.css`) + **21 classic JS** scripts (incl. `controls-basic.js`, `controls-display.js`, `qr-code.js`, `panel-editor.js`, `panel-renderer.js`, and `multi-mixer.js`; within `e2e_server.rs` `15..=22` invariant).
- **Safari 12 / `ES2017` Zero-Node Compatibility:** Pure `var`/`function` IIFEs; zero `import`/`export`, `?.`, `??`, `ResizeObserver`, `#private` fields, external URLs, `:where()`, or `gap:` inside any `display: flex` block.
- **Wire & Persistence Compatibility:** `window.SynthMod`, `synthmod.*` storage keys, and internal `"synthmod.backup/v1"` JSON backup schema value remain unchanged.
- **Top-Bar Labels & Brand Hygiene:** Flat console view tabs (`Standard` / `Hardware` / `Mixer`, auto-hidden when unavailable, zero `"Panel"` reintroduced) + standalone Gear (`Setup` \| `Diagnostics`); zero user-facing `"SYNTHMOD"` / `"SynthMod"` strings emitted.
- **Strict Scope:** Zero unintended edits to `crates/`, `plugins/`, `profiles/`, `panels/`, `schemas/`, `docs/SPEC.md`, `docs/IMPLEMENTATION-PLAN.md`, `docs/PLAN.md`, `docs/ADVERSARIAL-REVIEW.md`, or `docs/feature-roadmap-and-ux-curation.md`.
