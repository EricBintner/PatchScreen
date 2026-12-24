# PatchScreen — UX Implementation Progress Log & Open Design Questions

> **Status:** Active Progress Log (`P0`/`P1` Unblocked UI Pass Implemented · `ui/tests/smoke-jsc.js` & Gate `R1–R4` Verification Pending)  
> **Scope:** `ui/` live zero-Node `ES2017` codebase (`shell/`, `components/`, `stages/`)  
> **Date:** December 2026  
> **Companion Docs:** [README.md](README.md) · [01-linguistics-and-terminology-audit.md](01-linguistics-and-terminology-audit.md) · [02-ui-declutter-and-consolidation.md](02-ui-declutter-and-consolidation.md) · [03-missing-workflows-and-bugs.md](03-missing-workflows-and-bugs.md) · [04-ui-layout-types-evaluation.md](04-ui-layout-types-evaluation.md) · [ADVERSARIAL-REVIEW.md](../ADVERSARIAL-REVIEW.md) · [feature-roadmap-and-ux-curation.md](../feature-roadmap-and-ux-curation.md)

---

## §1. Implementation Progress Ledger

All unblocked `P0`/`P1` client-side UX, safety, declutter, copy, and affordance improvements from audits `01`–`04` have landed across `ui/shell/`, `ui/components/`, and `ui/stages/` with **zero changes** to `ui/shell/index.html`, `crates/`, `plugins/`, `profiles/`, or normative specs. *(Smoke-test alignment in `ui/tests/smoke-jsc.js` runs in the adjacent verification step.)*

### 1.1 Safety & Correctness Bugs (`B-01`..`B-09`)

| ID | Severity | Status | Files Touched | What Changed |
| :-: | :---: | :---: | :--- | :--- |
| **`B-01`** | Critical | **Implemented** | `ui/components/utility-tabs.js`, `ui/components/components.css` | Mandatory 2-step confirmation for **Write to Slot** (`data-sm-hw-push` opens preview + `Confirm Write` `data-sm-hw-confirm-write` / `Cancel`; only confirm calls `writeHwSlot` with `{ dry_run: false, allow_hw_write: true }`) and 2-step inline **Delete** → `Confirm Delete` (`data-sm-util-delete-confirm`) / `Cancel` for user patches. |
| **`B-02`** | High | **Implemented (Client Persistence)** | `ui/shell/store.js`, `ui/stages/xl7-hardware-map.js` | Deleted local `mixerVolumes`/`DEFAULT_MIXER` state from `xl7-hardware-map.js`; added persisted per-synth `mixerVolumes` in `localStorage` via `store.getChannelVolume(ch)` / `store.setChannelVolume(ch, v)` (default ch 1 = `110`, wired on both `input` and `change`). *Note: live Hub CC 07 wire emission remains part of `S-03` / Gate `R1–R3`.* |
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
| **`W-08`** | **Implemented (UI Fields)** | `ui/components/utility-tabs.js`, `ui/components/components.css` | Exposed `MIDI In Port` and `MIDI Out Port` inputs (`.sm-settings-ports`) in the single authoritative `Synth Settings` card, backed by `store.getSynthSettings()` / `updateSynthSettings()`. *Note: dynamic dropdown population from OS ports awaits Hub `MidiPortPool` in Gate `R4`.* |
| **`W-10`** | **Implemented** | `ui/shell/store.js`, `ui/components/patch-bar.js`, `ui/components/broadcast-bar.js`, `ui/components/utility-tabs.js` | Added live `HW Name: X/max` counter (`data-sm-save-name-counter`) with truncation preview inside Save popover using `name_max_len`. Added persisted `isBroadcastEnabled()` / `setBroadcastEnabled(bool)` `Label Sync` toggle in `Settings` (skips outward `sendControlRename` and broadcast log when `false`). |

---

## §2. Items Paused on Design Planning or Hardware/Backend Gates (`S-01`..`S-08`)

These 8 items were intentionally **not** forced into code during the unblocked pass because they require either a **product design sign-off** or **live backend / hardware gates** (`R1–R4` in [ADVERSARIAL-REVIEW.md](../ADVERSARIAL-REVIEW.md)).

### `S-01` — Utility Tab Consolidation vs. Anti-Clutter Law 2
- **Why paused:** Deduplication is already done (`Synth Settings` lives only in `Synths & MIDI`, `Desktop Hub Connection` moved into `Settings`, `Test CC Input` moved into `Diagnostics`), while **keeping all 4 existing tab IDs stable** (`settings`, `patches`, `synths`, `diagnostics`) to avoid breaking saved expectations or violating Anti-Clutter Law 2 (`feature-roadmap-and-ux-curation.md`) before sign-off.
- **Options:**
  - *(A)* Keep Law 2 strictly (4 Utility tabs, zero new top-bar buttons; `Patches` reached via Patch Bar `Browse…`, `Settings` eventually renamed/aligned to `Configs & Views` / `Hub & DAW` per Law 2).
  - *(B)* Revise Law 2 to **3 destinations** (`Patches` · `Setup` · `Diagnostics`), merging `Settings` + `Synths & MIDI` + `Desktop Hub Connection` into `Setup`.
- **Recommendation:** **Option (B)** for current alpha simplicity, or align explicitly onto Law 2's 4 named tabs once `Configs & Views` exists in Gate `R3`.
- **Dependency / Gate:** User design decision (UI-only rename/merge).
- [ ] **Decision recorded (`S-01`):** `Option A` / `Option B`

### `S-02` — Patch Browser Presentation & Stepper Scope (`W-02`)
- **Why paused:** `Browse…` and `<`/`>` steppers now work, opening `Utility → Patches`. Whether `Browse…` should switch screens or open a slide-over drawer — and whether `<`/`>` steps through the active filtered search set or the current bank — affects daily browsing ergonomics across 640–1,000 patches.
- **Options:**
  - *(A)* **Full view** (`Utility → Patches` with `[Library | Synth Memory (Beta)]` sub-tabs) — maximum scan area on laptops/iPads.
  - *(B)* **Slide-over drawer** — keeps knobs visible beside the list while auditioning.
  - *Stepper scope:* **(i)** Current bank/category list vs. **(ii)** last active search filter result set.
- **Recommendation:** Full view on compact/mobile screens + optional slide-over drawer on wide desktops (`≥1280 px`), with `<`/`>` following the active filter/bank list.
- **Dependency / Gate:** User design decision (enhances smoothly alongside `R3` full-schema UI).
- [ ] **Decision recorded (`S-02`):** `Full View` / `Drawer` · Steppers: `Bank` / `Filtered`

### `S-03` — Multitimbral `Multi / Mixer` View (`W-07` & Wire Backing for `B-02`)
- **Why paused:** `B-02` now persists XL-7 `Mixer Vol` locally via `store.getChannelVolume`/`setChannelVolume`, preventing silent reset on view switch — **but** a true multitimbral overview (16-part Preset + Vol + Pan + Mute + FX Sends) for XL-7 and Proteus 2000 requires a navigation placement decision and live `ShadowState`/CC `07`/`10`/`91`/`93` backend emission.
- **Options:**
  - *(A)* **3rd view pill** in top-right switcher (`Standard | Hardware | Mixer`), hiding `Hardware` on knobless racks and hiding `Mixer` on mono-timbral Matrix-1000.
  - *(B)* **In-stage mode** toggle inside `Standard` / `Part Strip` so top-bar switcher stays strictly 2 pills (`Standard | Hardware`).
- **Recommendation:** **Option (A)** (matches `04-ui-layout-types-evaluation.md` §4 Option A — still max 3 view pills on XL-7, 2 on Proteus 2000, 1 on Matrix-1000). Define mandatory v1 strip controls: `Preset`, `Vol` (CC 7), `Pan` (CC 10), `Mute`, `FX A/B Sends`.
- **Dependency / Gate:** User design decision + Gate **`R1–R3`** (`ShadowState` CC wire emit + `Q2` verification).
- [ ] **Decision recorded (`S-03`):** `Top-Bar Pill` / `In-Stage Mode`

### `S-04` — Hands-Free `Q1` Note / Chord Audition & 3-Layer MIDI Panic (`W-03`)
- **Why paused:** Keyboardless rack owners (Proteus 2000, Matrix-1000, JV-1080, TX81Z) need a 1-tap `[▶ | C3]` test note/chord/riff + Hold + All Notes Off Panic, which requires the Hub `Q1` audition wire handler (`audition.rs`, `feature-roadmap-and-ux-curation.md` item `5`).
- **Options:**
  - *(A)* Live MIDI-only `Q1` Audition (`Note · Maj · Min · m7 · Riff`, disabled/greyed when offline).
  - *(B)* Live MIDI `Q1` when connected + optional simple WebAudio preview tone in Demo mode.
- **Recommendation:** **Option (A)** (keeps the product honest about real synth sound — zero synthetic WebAudio confusion in Demo mode).
- **Dependency / Gate:** Gate **`R3`** (`M2.1` `audition.rs` + `Q1` bypass of DAW Virtual Out / `soft_thru`).
- [ ] **Decision recorded (`S-04`):** `MIDI-Only` / `MIDI + Demo Tone`

### `S-05` — `Standard` Parameter Remapping (`W-06`) & Per-Layer `L1..L4` Scoping (`B-06`)
- **Why paused:** Both require backend schema/persistence design before UI edits: `W-06` lets users remap, reorder, or hide controls beyond the 16 hardcoded Quick-Edit slots (`emu_xl7.synth.yaml` has **736** parameters), and `B-06` isolates `L1..L4` Layer edits instead of patch-level Quick Edit.
- **Options:**
  - *Remap persistence:* **(A)** Per-synth default layout · **(B)** Per-patch layout · **(C)** Named Views (`ui_views` table).
  - *Layer scoping:* Keep `Quick Edit` explicitly labeled patch-level while adding true `L1..L4` isolation inside Gate `R3` schema-driven deep controls (`layer1.*`..`layer4.*`).
- **Recommendation:** Named Views (**C**) for reusable custom layouts + strict separation of patch-level `Quick Edit` CCs from absolute `L1..L4` SysEx (`ui-architecture-and-concepts-plan.md` §6.2).
- **Dependency / Gate:** Gate **`R3`** (schema-driven rendering over `/v1/instruments/{id}/schema`).
- [ ] **Decision recorded (`S-05`):** `Per-Synth` / `Per-Patch` / `Named Views`

### `S-06` — End-to-End External Physical Controller Routing (`W-09`)
- **Why paused:** Today's `bindings[uiSlot] = cc` handles visual mapping & display, and `B-07` removed the `Hardware`-toggle trap — **but** real Safari 12/iPad-compatible incoming CC routing needs Hub-side MIDI input capture (zero WebMIDI in browser!).
- **Options:**
  - *(A)* Hub-side routing via `MidiPortPool` with configurable port, channel, relative encoder mode (`abs`, `rel_2c`, `rel_bin`), and takeover (`pickup` / `jump`).
  - *(B)* Add grid-shape selector (`4×2`, `4×4`, `8×2`) inside `Standard` view so knobless racks mirror any desk box without skinning third-party hardware (`Controller Twin` rejected in `04`).
- **Recommendation:** Both **(A)** + **(B)** in Gate **`R4`** (zero standalone third-party controller skins).
- **Dependency / Gate:** Gate **`R4`** (`MidiPortPool` in `synthmod-hub`).
- [ ] **Decision recorded (`S-06`):** `Approved for R4` / `Adjust scope`

### `S-07` — Label Sync Granularity, Disabled `Hardware` Button & Final Brand Name
- **Why paused:** Small policy/polish choices left flexible during the unblocked pass:
  - *Label Sync:* Single global `Label Sync` toggle (implemented) vs. per-target checkboxes (`DAW`, `MIDI-CI / OSC`, `Controller Screen`).
  - *`Hardware` button on knobless racks:* Keep visible with `aria-disabled="true"` + helpful toast (implemented) vs. auto-hide completely on knobless synths.
  - *Product brand:* Confirm **`PatchScreen`** (already used in root [README.md](../../README.md)) as the final user-facing name vs. an alternate `TBD`. (**Hard rule:** zero `"SYNTHMOD"` in user-facing UI.)
- **Recommendation:** Single `Label Sync` toggle (keep Settings calm), keep `aria-disabled` + toast (teaches discoverability without silent missing buttons), and lock **`PatchScreen`**.
- **Dependency / Gate:** User design decision (UI-only).
- [ ] **Decision recorded (`S-07`):** `Label Sync` · `Hardware Btn` · `Brand: PatchScreen / TBD`

### `S-08` — `Focus / Perform` Tablet Mode & Writable `Mod Matrix`
- **Why paused:** In `04-ui-layout-types-evaluation.md`, `Perform / Macro Strip` was rated **`MERGE`** into `Essential (8)` and `Modulation / Routing` was rated **`MERGE`** into `Deep (16)` / XL-7 OLED `PatchCords` tab once writable. Neither warrants a top-level view today; writable `Mod Matrix` requires a Hub SysEx cord-write contract.
- **Options:**
  - *(A)* Add a compact `Focus` toggle inside `Essential (8)` (oversized touch knobs for 7–10" tablets) after `S-04` Audition lands.
  - *(B)* Upgrade `mod-matrix.js` to editable `Source / Dest / Amt` rows only once `emu_xl7` + non-XL-7 cord-write codecs are live-tested.
- **Recommendation:** Defer both behind Gate **`R3`** (`Focus`) and Gate **`R4+`** (writable `Mod Matrix`).
- **Dependency / Gate:** Gates **`R3`–`R4+`**.
- [ ] **Decision recorded (`S-08`):** `Approved` / `Reprioritize`

---

## §3. Hard Invariants Preserved

Every change in §1 strictly respected all repository and runtime invariants:

- **Asset Count (`ui/shell/index.html`):** Untouched — strictly **3 CSS** (`tokens.css`, `shell.css`, `components.css`) + **15 classic JS** scripts (`e2e_server.rs` invariant intact).
- **Safari 12 / `ES2017` Zero-Node Compatibility:** Pure `var`/`function` IIFEs; zero `import`/`export`, `?.`, `??`, `ResizeObserver`, `#private` fields, external URLs, `:where()`, or `gap:` inside any `display: flex` block.
- **Wire & Persistence Compatibility:** `window.SynthMod`, `synthmod.*` storage keys, and internal `"synthmod.backup/v1"` JSON backup schema value remain unchanged.
- **Top-Bar Labels & Brand Hygiene:** `[ Standard | Hardware | ⚙ ]` labels preserved (no `"Panel"` reintroduced); zero user-facing `"SYNTHMOD"` / `"SynthMod"` strings emitted.
- **Strict Scope:** Zero edits to `crates/`, `plugins/`, `profiles/`, `docs/SPEC.md`, `docs/IMPLEMENTATION-PLAN.md`, `docs/PLAN.md`, `docs/ADVERSARIAL-REVIEW.md`, or `docs/feature-roadmap-and-ux-curation.md`.
