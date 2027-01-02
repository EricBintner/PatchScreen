# PatchScreen — UI Component Plan & Zero-Node `ES2017` Scaffold Contract

> **Status:** Locked Blue-Sky UI Component Blueprint (Zero-Node `ES2017` / Safari 12)  
> **Date:** December 2026  
> **Companion Docs:** [ui-architecture-and-concepts-plan.md](ui-architecture-and-concepts-plan.md) · [feature-roadmap-and-ux-curation.md](feature-roadmap-and-ux-curation.md) · [ADVERSARIAL-REVIEW.md](ADVERSARIAL-REVIEW.md) · [IMPLEMENTATION-PLAN.md](IMPLEMENTATION-PLAN.md) · [SPEC.md](SPEC.md) · [PLAN.md](PLAN.md)  
> **Preserved Normative Contracts:** `ui-architecture-and-concepts-plan.md` **§6** (`StageHost`, §6.1 per-layer bindings, §6.2 Quick-Edit CC vs. Layer SysEx separation) and **§7.2** (canonical SQLite DDL, expanded from 6 to **8 tables** in `crates/patchscreen-engine/src/db.rs`) remain authoritative.

> [!WARNING]
> **Reconciliation Status (`dff88c2` — see [ADVERSARIAL-REVIEW.md](ADVERSARIAL-REVIEW.md)):**
> 1. **Smoke Test Sync (Gate `R0`):** The **3 visual skins** (`hardware`, `metal`, `vector`) currently in `ui/shell/synths.js` and `ui/shell/tokens.css` are **DECIDED** (permanently replacing the earlier `braun`, `swiss`, `console`, `fluid` draft, which looked too similar). Only `ui/tests/smoke-jsc.js:237,250` remains to be updated from 4 themes to 3 skins.
> 2. **16-Slot Ceiling (Gate `R3`):** `ui/shell/store.js` currently hardcodes a 16-slot control map (`uiSlotToWireIndex = new Array(16)`). Gate `R3` unlocks all 736 XL-7 parameters via schema-driven rendering over `/v1/instruments/{id}/schema` under the **6 Anti-Clutter Laws** ([feature-roadmap-and-ux-curation.md](feature-roadmap-and-ux-curation.md)).
> 3. **DB Schema:** The Hub database in `crates/patchscreen-engine/src/db.rs` now has **8 tables** (`presets`, `presets_fts`, `instrument_prefs`, `saved_configs`, `slot_leases`, `ui_views`, `hw_slots`, `hw_slot_backups`).

---

## 1. Architectural Principles & Explicit Boundaries

This document maps the locked blue-sky UI decisions directly onto the zero-Node `ui/` scaffold so every shell file, reusable component, and pluggable stage shares one exact `window.PatchScreen.*` contract.

- **2-Layout Model per Synth:**
  - **Layout 1 — `Custom Grid` (`'custom_grid'`):** Available on *every* synth. `Simple (8)` / `Deep (16)` toggle + live Filter/Envelope SVG curves + sparse active Mod Matrix (Deep) + optional **MIDI-Learn** pairing for a 2nd physical knob/fader controller.
  - **Layout 2 — `1:1 Hardware Map` (`'xl7_hardware_map'`):** Opt-in **only** when `hasHardwareMap === true` (e.g., E-MU XL-7 `4×4` knobs `A–P` + Expanded Vector Display + `16-Track` strip). Gracefully hidden on knobless 1U racks (`p2000`, `m1000`) unless paired with a physical knob box via MIDI-Learn.
- **Explicit DAW Boundary:** Notes, drum pads, and sequencing stay in the **DAW**. Knobs, faders, custom naming, modulation inspection, and patch recall live **here**.
- **First-Class Custom Control Naming & Outward Broadcast:** Inline click-to-rename on any control label persists per patch/view and broadcasts outward live to **DAW automation slots**, **MIDI-CI PE `AllCtrlList` / OSC paths**, **external controller OLEDs**, and **secondary screens**.
- **Main-Screen Patch Safety Bar:** `Save Patch` / `Save Copy` (with mood tags), `A | B` Compare, 30-step `Undo`, and bounded `Mutate ±15%` live directly on the main instrument surface.
- **Calm Musical Surface + Diagnostics Isolation:** **3 distinct hardware visual skins** (`Classic Hardware`, `Brushed Metal`, `Retro Vector P31` — zero neon halos, zero purple gradients; replaced the earlier `braun`/`swiss`/`console`/`fluid` draft). Raw hex, `0x03`/`0x04` codes, `Q2 B/s`, and `Rev #` telemetry move into **`Utility → Diagnostics`**.
- **3-Synth Reference Triad:** **E-MU XL-7** (`xl7`), **E-MU Proteus 2000** (`p2000`), and **Oberheim Matrix-1000** (`m1000`).

---

## 2. Component Tree, File Map & Script Load Order

### 2.1 File Map (`ui/`)

```text
ui/
├── .gitkeep                       # Untouched repo placeholder
├── README.md                      # Preview URLs (/shell/, /showcase/), Hub wiring & architecture summary
├── shell/
│   ├── tokens.css                 # 3 visual skins via [data-theme="..."] CSS custom properties
│   ├── shell.css                  # 1-line 44px header, Demo|Hub pill, responsive .sm-* shell styles
│   ├── synths.js                  # window.PatchScreen.THEMES + clean-room SYNTHS (xl7, p2000, m1000)
│   ├── transport.js               # window.PatchScreen.Transport: #token= auth, 0x53 enc/dec, WS/HTTP adapter
│   ├── store.js                   # StageHost + Int32Array/Uint16Array LUT + Transport wiring + Stages registry
│   ├── index.html                 # Entry HTML (4 stylesheets + 15 classic ES2017 scripts in fixed order)
│   └── app.js                     # Permanent Shell chrome (Demo|Hub pill) + mounts active stage in #sm-stage-root
├── components/
│   ├── dom.js                     # window.PatchScreen.Dom shared pure helpers (escapeHtml, clamp, pad2, etc.)
│   ├── components.css             # Unified component & stage CSS (.sm-cg*, .sm-xl7*, .sm-ps*, .sm-mm*, .sm-ml*)
│   ├── curves.js                  # Role colors + live Filter & Envelope SVG renderers
│   ├── knob.js                    # Rotary knob SVG, card HTML (incl. OLED/rename/learn), dual-input binder
│   ├── part-strip.js              # Adaptive Part/Layer strip (compact, 16-track XL-7, 1-way sync bar)
│   ├── mod-matrix.js              # Sparse active Modulation / PatchCord rows (grid & compact variants)
│   ├── midi-learn.js              # Inline Learn banner + 2nd-controller CC binding table & 8-knob preset
│   ├── broadcast-bar.js           # Live Name Broadcast footer (DAW slot, MIDI-CI/OSC, Controller OLED)
│   ├── patch-bar.js               # Main-screen Patch Safety Bar + inline Save popover with mood tags
│   └── utility-tabs.js            # 3-tab Utility screen: Patches, Synths (MIDI-Learn), Diagnostics (0x53 + Hub)
├── stages/
│   ├── custom-grid.js             # Layout 1: Universal Custom Grid (zero runtime CSS injection)
│   └── xl7-hardware-map.js        # Layout 2: 1:1 E-MU XL-7 (4×4 A-P + Expanded Display + 16-Track Strip)
└── showcase/
    ├── index.html                 # Zero-Node Component Workbench entry (http://localhost:8080/showcase/)
    └── showcase.js                # Interactive 3-skin × 3-synth isolated demo harness for all components
```

### 2.2 Stylesheets & Classic Script Load Order (`ui/shell/index.html`)

**Stylesheets (in order):**
1. `./tokens.css` — 3 visual skins via `[data-theme="..."]` CSS custom properties
2. `./shell.css` — Shell chrome, header, Demo|Hub pill, responsive layout containers
3. `../components/components.css` — Extracted reusable component & stage styles (zero runtime `<style>` injection)

**Classic Scripts (15 total, strict ES2017 deterministic order):**

Because zero-Node Safari 12 forbids ES modules, scripts execute in fixed order as classic IIFEs attaching to `window.PatchScreen`:

1. `./synths.js` — defines `window.PatchScreen.THEMES` and `window.PatchScreen.SYNTHS`
2. `./transport.js` — defines `window.PatchScreen.Transport` (`extractFragmentToken`, `encodeFrame0x53`, `decodeFrame0x53`, `createTransport`)
3. `./store.js` — defines `window.PatchScreen.createStore` (wired to `SM.Transport`) and `window.PatchScreen.Stages` (`register` / `get`)
4. `../components/dom.js` — defines `window.PatchScreen.Dom` (`escapeHtml`, `clamp`, `pad2`, `slugify`, `findParamIndex`, `formatHz`)
5. `../components/curves.js` — registers `getRoleColor`, `renderFilterCurveSvg`, `renderEnvSvg` on `window.PatchScreen.Components`
6. `../components/knob.js` — registers `renderKnobSvg`, `renderKnobCardHtml`, `bindKnobCards`
7. `../components/part-strip.js` — registers `renderPartStripHtml`, `bindPartStrip`
8. `../components/mod-matrix.js` — registers `renderModMatrixHtml`
9. `../components/midi-learn.js` — registers `renderMidiLearnBannerHtml`, `bindMidiLearnBanner`, `renderControllerTableHtml`, `bindControllerTable`
10. `../components/broadcast-bar.js` — registers `renderBroadcastBarHtml`
11. `../components/patch-bar.js` — registers `renderPatchBarHtml`, `bindPatchBar`
12. `../components/utility-tabs.js` — registers `renderUtilityHtml`, `bindUtility`
13. `../stages/custom-grid.js` — registers `'custom_grid'` via `window.PatchScreen.Stages.register`
14. `../stages/xl7-hardware-map.js` — registers `'xl7_hardware_map'` via `window.PatchScreen.Stages.register`
15. `./app.js` — boots store, attaches Shell header/navigation listeners + Demo|Hub pill, mounts active stage into `<main id="sm-stage-root">`

### 2.3 Runtime Data Flow

```mermaid
flowchart LR
    SHELL["shell/app.js<br/>1-Line 44px Header + Demo|Hub Pill<br/>Synth · Layout · Theme · Main/Utility"]
    STORE["shell/store.js<br/>StageHost · Int32Array / Uint16Array LUT<br/>Undo · A/B · Broadcast · MIDI-Learn"]
    TRANS["shell/transport.js<br/>#token= Auth · 0x53 Enc/Dec (0x01–0x04)<br/>200ms Echo Suppr. · 30–60 Hz Throttle"]
    UTIL["components/utility-tabs.js<br/>Patches · Synths (midi-learn.js) · Diagnostics"]
    GRID["stages/custom-grid.js<br/>Layout 1 (Every Synth)"]
    XL7["stages/xl7-hardware-map.js<br/>Layout 2 (XL-7 Only)"]
    COMP["components/ + dom.js + components.css<br/>curves · knob · part-strip · mod-matrix<br/>midi-learn · broadcast-bar · patch-bar"]
    SHOW["showcase/<br/>Component Workbench (/showcase/)"]
    HUB["patchscreen-hub (:48100)<br/>Offline Demo Mode (U1)<br/>Live WS + HTTP (U2)"]

    SHELL --> STORE
    STORE --> TRANS
    TRANS <-->|"0x53 12B + JSON (U2)"| HUB
    SHELL --> UTIL
    SHELL --> GRID
    SHELL --> XL7
    GRID --> COMP
    XL7 --> COMP
    SHOW --> COMP
    COMP --> STORE
```

---

## 3. Exact `window.PatchScreen.*` State & Component Contracts

All files initialize the shared namespace safely with `window.PatchScreen = window.PatchScreen || {};`.

### 3.1 `window.PatchScreen.THEMES` & `window.PatchScreen.SYNTHS` (`ui/shell/synths.js`)

```js
window.PatchScreen.THEMES = [
  { id: 'hardware', name: 'Classic Hardware' },
  { id: 'metal',    name: 'Brushed Metal' },
  { id: 'vector',   name: 'Retro Vector P31' }
];
```

Each entry in `window.PatchScreen.SYNTHS` (`'xl7'`, `'p2000'`, `'m1000'`) provides clean-room metadata:

```js
// Shape per synth entry
{
  id, name, shortName, badge,
  multitimbral,       // boolean
  parts,              // [1..16] or [1]
  layers,             // ['L1','L2','L3','L4'] or []
  oneWay,             // optional boolean (true on Matrix-1000)
  hasHardwareMap,     // true ONLY on xl7
  hardwareMapId,      // 'xl7_hardware_map' | null
  filterType, oscSlug, dawName,
  hwGhostIndex,       // 0 on xl7 (Knob A), -1 otherwise
  hwGhostValue,       // 64 on xl7 (neutral CC pickup reference)
  note,               // concise 1-line musical note
  controls:  [{ index, key, defaultLabel, addr, cc, role, modAmt }], // role: 'tone'|'mod'|'space'
  patches:   [{ id, name, bank, tags, values, labels }],
  modRoutes: [{ src, dst, amt }]
}
```

| Synth Key | `hasHardwareMap` | `multitimbral` / `parts` / `layers` | `oneWay` | `hwGhostIndex` | Control / CC Mapping Note |
| :--- | :---: | :---: | :---: | :---: | :--- |
| **`xl7`** | `true` (`'xl7_hardware_map'`) | `true` / `1..16` / `L1..L4` | `false` | `0` (`64`) | 16 Quick-Edit `A–P` CCs: `74, 71, 25, 26, 73, 75, 85, 78, 77, 28, 27, 72, 1, 3, 82, 83` (separate from absolute deep Layer SysEx per §6.2 of the architecture plan) |
| **`p2000`** | `false` (`null`) | `true` / `1..16` / `L1..L4` | `false` | `-1` | 16 virtual macro controls; designed for **2nd-controller MIDI-Learn** (e.g., `CC 16–23` desk knob box) |
| **`m1000`** | `false` (`null`) | `false` / `[1]` / `[]` | `true` | `-1` | 16 analog voice controls; Part/Layer chrome auto-collapses; `Send to Hardware` (`pushSnapshot`) bar shown |

### 3.2 `window.PatchScreen.Dom` (`ui/components/dom.js`)

Shared pure ES2017 DOM/formatting helpers used across all components, stages, shell, and showcase (eliminating duplicated inline helpers):

| Function | Signature / Purpose |
| :--- | :--- |
| **`escapeHtml(str)`** | Safely escapes `&`, `<`, `>`, `"`, `'` for all user-supplied patch names, tags, and custom control labels. |
| **`clamp(num, min, max)`** | Bounds numeric control values safely within `[min, max]`. |
| **`pad2(n)`** | Zero-pads 1–2 digit channel/track/slot numbers (e.g., `1` → `'01'`). |
| **`slugify(str)`** | Converts control labels/names into stable OSC / URI path slugs. |
| **`findParamIndex(synth, keyCandidates, labelPatterns, fallbackIndex)`** | Resolves canonical synth parameter indices without hardcoding across the 3-synth triad. |
| **`formatHz(rawVal)`** | Formats raw `0..127` filter cutoff values into calm musical frequency strings (`Hz` / `kHz`). |

### 3.3 `window.PatchScreen.Transport` (`ui/shell/transport.js`)

Dedicated zero-Node backend adapter matching [SPEC.md](SPEC.md) **§3.1–§3.4**. Keeps `store.js` decoupled from WebSocket/HTTP framing so offline Demo mode and live Hub `:48100` mode share one exact boundary.

| Export | Contract / Behavior |
| :--- | :--- |
| **`extractFragmentToken()`** | Reads `#token=<secret>` from `location.hash`, persists via `try/catch` to `sessionStorage`, and immediately strips the hash via `history.replaceState(null, '', location.pathname + location.search)`. **Strictly rejects/ignores `?token=`** query params per `SPEC.md` §3.1. |
| **`encodeFrame0x53(instSlot, part, paramIndex, value, opts)`** | Encodes a fixed **12-byte little-endian `ArrayBuffer`**: `[0]=0x53` magic · `[1]=frameType` (default `0x01`, supports `0x01–0x04`) · `[2]=instSlot` · `[3]=part` · `[4..5]=paramIndex (u16_le)` · `[6..7]=value (i16_le` when `opts.min < 0` or `opts.signed`, else `u16_le)` · `[8..11]=rev (u32_le, 0 on client writes)`. |
| **`decodeFrame0x53(arrayBuffer, opts)`** | Parses inbound `ArrayBuffer` → `{ magic, frameType, instSlot, part, paramIndex, value, rev }` for frame types `0x01`, `0x02`, `0x03`, `0x04`; returns `null` if length `!== 12` or `magic !== 0x53`. Decodes `i16_le` when `opts.min < 0` or `opts.signed`, else `u16_le`. |
| **`createTransport(callbacks)`** | Accepts `{ onStatus, onWelcome, onSnapshot, onParamDelta, onGhostUpdate, onUnconfirmed, onHwActivity, onPresetResults, onBroadcastRemote }` and returns the adapter below. |

**Adapter methods returned by `createTransport(callbacks)`:**
- Lifecycle & HTTP: `connect(opts)`, `disconnect()`, `fetchInstruments()`, `fetchSchema(instId)`, `getStatus()` (`Authorization: Bearer <token>` on HTTP `/v1/*`; `ws://<host>:48100/v1/ws` with `hello`/`subscribe`, WS close `4401` auth rejection handling, and **graceful fallback to `'demo'` mode** if offline).
- Binary & Echo Control: `sendParam0x53(instSlot, part, paramIndex, value, opts)` (**`30–60 Hz` throttled** outbound `0x01` frames), `isEchoSuppressed(instSlot, part, paramIndex)`, `markLocalWrite(instSlot, part, paramIndex)` (**`200 ms` echo-suppression window**).
- JSON Control Messages: `sendGestureBegin(instId, part, paramId)`, `sendGestureEnd(instId, part, paramId, finalValue)`, `sendParamSetJson(instId, part, changes)`, `sendSnapshotPush(instId, part)`, `sendPresetSearch(instId, query, category)`, `sendPresetAudition(instId, part, presetId)`, `sendControlRename(instId, paramIndex, label, meta)`.

### 3.4 `window.PatchScreen.createStore()` (`ui/shell/store.js`)

Preserves the exact **`StageHost`** contract from [ui-architecture-and-concepts-plan.md](ui-architecture-and-concepts-plan.md) §6, delegates network framing to `SM.Transport.createTransport(...)`, and exposes the unified UI state API:

| Category | Properties & Methods | Contract / Behavior |
| :--- | :--- | :--- |
| **`StageHost` Core (§6)** | `instId`, `instSlot`, `activePart`, `activeLayer`, `confirmed`, `dawOwnership`, `values` (`Int32Array`), `ghosts` (`Int32Array`), `unconfirmed` (`Uint8Array`), `indexToSlot` (`Uint16Array`), `beginGesture(part, paramIndex)`, `setParam(part, paramIndex, rawValue)`, `endGesture(part, paramIndex, finalValue)`, `setPart(part)`, `setLayer(layer)`, `pushSnapshot()`, `openUtility(tab)` | Identical typed-array and gesture semantics as `SPEC.md` & architecture §6. Zero-copy dense slot math (`part * denseParamCount + indexToSlot[paramIndex]`). Local `activeLayer` switching sends zero WS traffic. |
| **Shell Navigation & Mode** | `getSynth()`, `selectSynth(instId)`, `getTheme()`, `setTheme(themeId)`, `getLayout()`, `setLayout(layoutId)`, `getComplexity()`, `setComplexity('simple' \| 'deep')`, `getScreen()`, `setScreen('main' \| 'utility')`, `getUtilityTab()`, `setUtilityTab('patches' \| 'synths' \| 'diagnostics')` | `setLayout` accepts `'custom_grid' \| 'hardware_map'`; **auto-falls back to `'custom_grid'`** when switching to a synth with `hasHardwareMap === false` and no active controller map. |
| **Parameter Access** | `getParamValue(paramIndex)`, `getSavedParamValue(paramIndex)` | `getSavedParamValue` powers double-click reset to the currently saved patch baseline. |
| **Custom Control Naming & Broadcast** | `getControlName(paramIndex)`, `renameControl(paramIndex, newName)`, `getLastBroadcast()`, `getBroadcastLog()` | `renameControl` pushes an Undo snapshot, updates persisted label state, emits a live broadcast entry `{ synthId, paramIndex, label, addr, slot, oscPath, dawTarget, ts }`, and forwards via `transport.sendControlRename(...)`. |
| **2nd-Controller MIDI-Learn** | `getControllerBindings()`, `bindControllerCC(paramIndex, ccNum)`, `clearControllerBinding(paramIndex)`, `isLearnMode()`, `setLearnMode(bool)`, `getLearnTargetIndex()`, `setLearnTargetIndex(idx)` | Maps external physical CCs (`0..127`) onto any control slot for knobless racks (`p2000`, `m1000`) or custom views. |
| **Patch Safety Bar (Undo / A-B / Mutate / Save)** | `getPatchState()` → `{ patchId, patchName, patchBank, patchTags, patches, dirty, activeAB, canUndo, syncStatus }`, `selectPatch(patchId)`, `undo()`, `switchAB('A' \| 'B')`, `mutatePatch()`, `savePatch({ name, tags, asCopy })` | 30-step Undo stack; independent `A` & `B` buffers; bounded `mutatePatch()` (±15%, **skips attack, release, and level**); `savePatch` stores tags, clears `dirty`, and supports `asCopy: true`. |
| **Diagnostics, Hub Connection & Notifications** | `getDiagnostics()` → `{ mode, wsUrl, wsStatus, q2BytesPerSec, txCount, rxCount, echoWindowMs }`, `connectHub(wsUrl, token)`, `disconnectHub()`, `getToast()`, `clearToast()`, `subscribe(fn)` → `unsubscribe` | Offline Demo mode by default (`U1`); `?hub=http://127.0.0.1:48100#token=<secret>` or `connectHub()` transitions to live Hub `:48100` mode with graceful fallback to Demo. `localStorage` persistence always wrapped in `try/catch`. |
| **`0x53` Binary Codec (`SPEC.md` §3.4)** | `encodeFrame0x53(instSlot, part, paramIndex, value, opts)` → `ArrayBuffer` (12 B)<br>`decodeFrame0x53(arrayBuffer, opts)` → frame object \| `null` | Thin pass-throughs to `window.PatchScreen.Transport.encodeFrame0x53` / `decodeFrame0x53` (`0x01–0x04`, signed `i16_le` & unsigned `u16_le`). |

> **Compatibility with Canonical 8-Table SQLite DDL:** `U1` stores custom names, saved patches, theme, and MIDI-Learn bindings in `localStorage` (demo/offline only). In `U2–U4`, Hub persistence uses the **8-table DDL** in `crates/patchscreen-engine/src/db.rs` (`presets`, `presets_fts`, `instrument_prefs`, `saved_configs`, `slot_leases`, `ui_views`, `hw_slots`, `hw_slot_backups`)—user patches map to `presets`/`saved_configs`, named view overrides and per-view control labels ride inside `ui_views.view_json` / `saved_configs.state_json`, hardware slot scans/backups live in `hw_slots`/`hw_slot_backups`, and preferred view/controller metadata extends `instrument_prefs` JSON fields.

### 3.5 `window.PatchScreen.Components` (`ui/components/*.js`)

All styling for these primitives and the two composed stages lives in `ui/components/components.css` (zero runtime `<style>` injection).

| Module | Exports | Responsibilities |
| :--- | :--- | :--- |
| **`dom.js`** | `window.PatchScreen.Dom` (`escapeHtml`, `clamp`, `pad2`, `slugify`, `findParamIndex`, `formatHz`) | Shared pure ES2017 utilities consumed by all components, stages, shell, and showcase. |
| **`curves.js`** | `getRoleColor(themeId, role)`<br>`renderFilterCurveSvg(cutoff, reso, themeId, compact)`<br>`renderEnvSvg(attack, decay, sustain, release, themeId, compact)` | Pure inline SVG generators for lowpass resonant filter curve and ADSR envelope polyline; cheap enough for direct 60 fps updates inside `onDragValue`. |
| **`knob.js`** | `renderKnobSvg(val, opts)`<br>`renderKnobCardHtml(opts)`<br>`bindKnobCards(containerEl, store, opts)` | Rotary SVG dial (optional mod range arc + pickup ghost dot when `ghostVal >= 0 && Math.abs(ghostVal - val) > 2`), optional OLED scribble well above knob, inline click-to-rename input/trigger, MIDI-Learn ring & `CC <n>` badge, ARIA `role="slider"`, mouse+touch vertical drag (`Shift` / `>40 px` horizontal = `4×` fine detent), `{ passive: false }` `touchmove`, mandatory `touchcancel` cleanup, double-click reset, Arrow key nudging, and HTML escaping via `SM.Dom.escapeHtml`. |
| **`part-strip.js`** | `renderPartStripHtml(store, opts)`<br>`bindPartStrip(containerEl, store, onAfterChange)` | Adaptive multitimbral/1-way selector (`.sm-ps*`): `opts.mode = 'compact'` (`Ch 01–04` + `1–16` select + optional `L1–L4`), `opts.mode = 'tracks'` (physical `01–16` XL-7 track strip). Auto-collapses into a calm **`Send to Hardware`** (`store.pushSnapshot()`) bar when `synth.oneWay === true` (`m1000`). |
| **`mod-matrix.js`** | `renderModMatrixHtml(modRoutes, opts)` | Sparse active modulation / PatchCord rows (`.sm-mm*`) with bipolar meter bars and HTML escaping; `opts.variant = 'grid' \| 'compact'`, `opts.title`. Used by `custom-grid.js` (Deep mode) and `xl7-hardware-map.js` (PatchCords tab). |
| **`midi-learn.js`** | `renderMidiLearnBannerHtml(store)`<br>`bindMidiLearnBanner(containerEl, store, onAfterChange)`<br>`renderControllerTableHtml(store)`<br>`bindControllerTable(containerEl, store, onAfterChange)` | Inline MIDI-Learn prompt + simulated CC input/bind control (`.sm-ml*`) and the reusable **2nd MIDI Knob-Controller Binding** table (`"Bind 8-Knob Box (CC 16–23)"` preset, `Clear All`, `Sim CC`). Used in `custom-grid.js` and `utility-tabs.js`. |
| **`broadcast-bar.js`** | `renderBroadcastBarHtml(store)` | Compact **Live Name Broadcast** footer extracted out of `patch-bar.js` showing last renamed label, `DAW Slot`, `MIDI-CI / OSC` path, and `Controller OLED`. |
| **`patch-bar.js`** | `renderPatchBarHtml(store, uiState)`<br>`bindPatchBar(containerEl, store, uiState, rerender)` | Main-screen Patch Safety Bar (synth badge, patch dropdown, dirty indicator, `Undo`, `A \| B`, `Mutate`, `Save Patch`) + inline Save popover with mood tag chips (`Acid, Warm, Bass, Pad, Lead, Analog, Airy, Z-Plane`). *(Broadcast bar now lives in `broadcast-bar.js`.)* |
| **`utility-tabs.js`** | `renderUtilityHtml(store, uiState)`<br>`bindUtility(containerEl, store, uiState, rerender)` | 3-tab Utility screen: **`patches`** (instant search + mood chips + 1-click Load), **`synths`** (3-synth switcher + explicit DAW boundary note + composed `midi-learn.js` controller table), **`diagnostics`** (Demo/Live mode, `:48100` WS status, live **`encodeFrame0x53` / `decodeFrame0x53` round-trip check**, optional Hub URL/token **Connect / Disconnect** test control, `Q2 B/s`, echo window, TX/RX counts, broadcast log). |

### 3.6 `window.PatchScreen.Stages` (`ui/stages/*.js`)

`window.PatchScreen.Stages` exposes `register(id, factory)` and `get(id)`. Both stages have **zero runtime CSS injection** (`injectStyles()` removed) and compose `SM.Dom.*` + `SM.Components.*`:

```js
{
  mount(container, store) { /* initial render + bind */ },
  update(store)           { /* re-sync on store notification */ },
  unmount()               { /* release timers/listeners + clear container */ }
}
```

- **`'custom_grid'` (`ui/stages/custom-grid.js`):** `patch-bar` → `part-strip` (`mode: 'compact'`, `showLayers: true`) → `Simple (8) | Deep (16)` + `MIDI Learn` toolbar → `midi-learn` banner → `curves` (live-updated in `onDragValue` without full re-render) → `2-col` mobile / `4-col` desktop `knob` grid → `mod-matrix` (`variant: 'grid'` in Deep mode) → `broadcast-bar`.
- **`'xl7_hardware_map'` (`ui/stages/xl7-hardware-map.js`):** `patch-bar` → Two-column spatial mirror (sequencer/pads hidden): **Left** `4×4` Physical Knob Matrix (`A–P`, explicit `[ Quick Edit | Mixer Vol ]` mode toggle, `HW 64` pickup marker on Knob A, inline click-to-rename) + **Right** Expanded Vector Display (`[ Z-Plane Filter | Envelope | PatchCords ]`, `[L1–L4]`, big live SVGs / `mod-matrix` `variant: 'compact'`, active-knob readout + gentle pickup hint) → Bottom `part-strip` (`mode: 'tracks'`, `showLayers: false`) → `broadcast-bar`. Shows a clean fallback message + return button if mounted on a synth with `hasHardwareMap === false`.

### 3.7 Component Workbench (`ui/showcase/`)

Zero-Node interactive gallery served at `http://localhost:8080/showcase/` (`ui/showcase/index.html` + `ui/showcase/showcase.js`) loading the shared stylesheets and primitive modules with a live **3-skin switcher** (`Classic Hardware`, `Brushed Metal`, `Retro Vector P31`) and **3-synth selector** (`xl7`, `p2000`, `m1000`). Exercises every component in isolation: Knob states (default, renamed, ghost-pickup, mod-arc, MIDI-Learn), Filter & Envelope Curves, PartStrip (compact, 16-track, 1-way sync), ModMatrix, PatchBar, BroadcastBar, and MidiLearn banner + controller table.

---

## 4. Design Token System (`ui/shell/tokens.css`)

All **3 decided visual skins** are expressed strictly as CSS custom properties under `[data-theme="hardware" | "metal" | "vector"]` with **zero neon halos** and **zero purple gradients** (replacing the earlier 4-theme `braun`/`swiss`/`console`/`fluid` draft).

| Token | **Classic Hardware** (`hardware`) | **Brushed Metal** (`metal`) | **Retro Vector P31** (`vector`) | Purpose |
| :--- | :---: | :---: | :---: | :--- |
| `--sm-bg` | `#15161A` | `#C6CCD4` | `#050806` | Page background canvas |
| `--sm-deck` | `#1E2026` | `#D2D7DE` | `#050806` | Card / stage panel surface |
| `--sm-well` | `#101216` | `#B4BBC5` | `#08100B` | Recessed display / OLED / input well |
| `--sm-line` | `#30333C` | `#9AA2AE` | `#1C6B3A` | Hairline border |
| `--sm-ink` | `#F6F4EE` | `#1E2228` | `#39E575` | Primary readable text |
| `--sm-muted` | `#A2A5B0` | `#464E59` | `#29A656` | Secondary labels & hints |
| `--sm-accent` | `#EAB308` | `#D94E28` | `#39E575` | Primary active control / tone role |
| `--sm-sync` | `#52C48A` | `#1F6E56` | `#8AFFB0` | Saved / synced / healthy state |
| `--sm-mod` | `#4EA8DE` | `#2E6F9E` | `#8AFFB0` | Modulation role accent |
| `--sm-space` | `#52C48A` | `#1F7A61` | `#29A656` | Space / FX role accent |
| `--sm-ghost` | `#F28B3C` | `#B8721E` | `#8AFFB0` | Non-motorized hardware pickup dot |
| `--sm-oled` | `#EAB308` | `#EEF2F6` | `#8AFFB0` | Display / OLED scribble-strip text |

*Additional derived tokens exposed for components:* `--sm-line-strong`, `--sm-accent-soft`, `--sm-sync-soft`, `--sm-radius`, `--sm-radius-lg`, plus hardware chassis tokens (`--sm-chassis`, `--sm-panel`, `--sm-lcd-*`, `--sm-knob-*`, `--sm-key-*`, `--sm-led-off`, `--sm-bevel-*`, `--sm-silk`).

**Skin Surface Cues:**
- `hardware`: Dark studio hardware chassis with amber silkscreen accents and recessed LCD well.
- `metal`: Light brushed-metal panel with dark charcoal legends and crisp orange-red index marks.
- `vector`: Tektronix P31 phosphor-green oscilloscope/vector aesthetic, `1 px` sharp hairlines, zero shadows, monospace readouts.

---

## 5. Safari 12 / `ES2017` Zero-Node Rules (Hard Gate)

Every file under `ui/` **must** pass these rules with zero exceptions:

- **Zero build step:** Plain hand-authored JS/CSS/HTML served straight by `patchscreen-hub` or `python3 -m http.server --directory ui 8080`.
- **Forbidden JS syntax:**
  - ❌ ES module `import` / `export`
  - ❌ Optional chaining (`?.`)
  - ❌ Nullish coalescing (`??`)
  - ❌ Class private fields (`#field`)
  - ❌ `ResizeObserver`
- **Forbidden CSS / Asset patterns:**
  - ❌ Flexbox `gap` (`display: flex` paired with `gap:`) — use margins instead (`grid-gap` only on CSS Grid if needed, or safe borders/padding)
  - ❌ CSS `:where()`
  - ❌ External CDNs or remote fonts (`http://` / `https://`)
- **Mandatory Ergonomics & Safety:**
  - ✅ Touch targets `>= 44 px` on primary interactive controls
  - ✅ Readable labels `>= 12 px`
  - ✅ `font-variant-numeric: tabular-nums` on all numeric readouts
  - ✅ Dual mouse + touch drag handlers with `{ passive: false }` on `touchmove` and mandatory `touchcancel` cleanup
  - ✅ HTML-escape all user-supplied patch names, tags, and custom control labels
  - ✅ Wrap every `localStorage` read/write in `try/catch` (private-mode Safari 12 safety)

---

## 6. Phased UI Implementation Checklist (`U1 → U4`)

Aligned strictly with [IMPLEMENTATION-PLAN.md](IMPLEMENTATION-PLAN.md) (`M1A.4 → M2`) so Phase 1A keeps **zero Node dependency** and **zero throwaway code**:

| Phase | Alignment | Scope & Exit Criteria |
| :--- | :--- | :--- |
| **`U1` — Zero-Node Scaffold, Componentization & Mock Mode** | `M1A.4` (Days 1–3) | - [x] Ship `ui/shell/{tokens.css,shell.css,synths.js,transport.js,store.js,index.html,app.js}`, `ui/components/{dom.js,components.css,curves.js,knob.js,part-strip.js,mod-matrix.js,midi-learn.js,broadcast-bar.js,patch-bar.js,utility-tabs.js}`, `ui/stages/{custom-grid.js,xl7-hardware-map.js}`, `ui/showcase/{index.html,showcase.js}`, `ui/README.md`<br>- [x] Extract all runtime `<style>` injection out of `ui/stages/*` into `ui/components/components.css` and shared helpers into `ui/components/dom.js`<br>- [x] Decouple backend protocol into `ui/shell/transport.js` (`#token=` fragment auth, `0x01–0x04` `encodeFrame0x53`/`decodeFrame0x53`, 200 ms echo suppression, 30–60 Hz throttling, Demo|Hub status pill)<br>- [x] Zero-Node Component Workbench at `http://localhost:8080/showcase/` (3 skins × 3 synths isolated demos)<br>- [ ] Re-verify componentized 15-script shell, `Transport` round-trips, and `/showcase/` HTTP 200 assets via `jsc` + static Safari 12 audit |
| **`U2` — Hub `:48100` Live Binding** | `M1A.4` → `M1B` | - [ ] Connect `store.js` WS transport to `ws://<host>:48100/v1/ws` using `#token=` fragment pairing (never `?token=`)<br>- [ ] Decode inbound `0x02` (`param_delta`), `0x03` (`hw_knob_ghost`), and `0x04` (`param_unconfirmed`) 12-byte frames directly into `values` / `ghosts` / `unconfirmed`<br>- [ ] Enable `150–250 ms` per-parameter echo suppression + soft ease-out reconciliation<br>- [ ] Hydrate `Patches` / `Synths` / `Diagnostics` from Hub SQLite (`presets_fts`, `instrument_prefs`, `saved_configs`, `slot_leases`) and add live `soft_thru` / `daw_ownership` pills |
| **`U3` — DAW / MIDI-CI / OSC Name Broadcast** | `M1B` → `M2` / `M3` | - [ ] Forward `renameControl()` events over `:48100` WS to `patchscreen-bridge` (updating DAW automation slot labels), MIDI-CI PE `AllCtrlList` (`zmidi-ci-pe` in M3), OSC (`rosc`), and secondary browser screens<br>- [ ] Persist per-view / per-patch custom label maps inside `ui_views.view_json` & `saved_configs.state_json` (canonical **8-table DDL** unchanged)<br>- [ ] Enforce read-only / clone-only UX on `saved_configs` rows where `kind = 'daw_recall'` (`readonly = 1`) |
| **`U4` — 2nd-Controller MIDI-Learn & Community Hardware Maps** | `M2.3` → `M2.4` → `M3` | - [ ] Wire Hub DIN/USB MIDI CC input to live MIDI-Learn capture (auto-bind first turned knob on desk box when Learn mode is armed) and persist bindings per synth/view<br>- [ ] Promote Layout 2 (`Controller Map`) badge automatically when a knobless rack has active physical CC bindings<br>- [ ] Add `patchscreen.view/v0.1` declarative wireframe engine (7 frozen primitives), `Configs & Views` tab + 4-field picker, and `patchscreen.ui/v0.2` `"mode": "stage"` loader for community hardware maps (e.g., JV-1080, TX81Z, Virus) |

---

## 7. Quick Local Verification Checklist

1. **Static Safari 12 Audit:** Confirm zero `?.`, `??`, `#private`, `import`/`export`, `ResizeObserver`, `pointer*` events, Flexbox `gap`, `:where(`, external CDN URLs, or runtime `<style>` / `injectStyles` in `ui/`.
2. **JavaScriptCore Syntax + Headless Smoke Test:** Execute every script (`shell`, `components`, `stages`, `showcase`) via `/System/Library/Frameworks/JavaScriptCore.framework/Versions/Current/Helpers/jsc` in exact 15-script `index.html` order; exercise `Transport.extractFragmentToken` (`#token=` vs `?token=`), `encodeFrame0x53`/`decodeFrame0x53` (`0x01–0x04`, negative `i16_le` + `u16_le`), `isEchoSuppressed`, `SM.Dom`, `PartStrip`, `ModMatrix`, `MidiLearn`, `BroadcastBar`, `store.connectHub`/`disconnectHub`, `selectSynth`/`setLayout` fallback, `renameControl`/`undo`, `switchAB`, `mutatePatch`, `savePatch`, both stages, and `showcase.js` across 3 skins × 3 synths.
3. **Zero-Node HTTP Preview:** Run `python3 -m http.server --directory ui 8080` and verify HTTP `200` with non-empty bodies on both:
   - `http://localhost:8080/shell/` (Main App Shell — add `?hub=http://127.0.0.1:48100#token=<secret>` to test live Hub wiring)
   - `http://localhost:8080/showcase/` (Zero-Node Component Workbench)
