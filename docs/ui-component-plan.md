# Synth Modernizer — UI Component Plan & Zero-Node `ES2017` Scaffold Contract

> **Status:** Locked Blue-Sky UI Component Blueprint (Zero-Node `ES2017` / Safari 12)  
> **Date:** December 2026  
> **Companion Docs:** [ui-architecture-and-concepts-plan.md](ui-architecture-and-concepts-plan.md) · [IMPLEMENTATION-PLAN.md](IMPLEMENTATION-PLAN.md) · [SPEC.md](SPEC.md) · [PLAN.md](PLAN.md)  
> **Preserved Normative Contracts:** `ui-architecture-and-concepts-plan.md` **§6** (`StageHost`, §6.1 per-layer bindings, §6.2 Quick-Edit CC vs. Layer SysEx separation) and **§7.2** (canonical 6-table SQLite DDL) remain unchanged and authoritative.

---

## 1. Architectural Principles & Explicit Boundaries

This document maps the locked blue-sky UI decisions directly onto the zero-Node `ui/` scaffold so every shell file, reusable component, and pluggable stage shares one exact `window.SynthMod.*` contract.

- **2-Layout Model per Synth:**
  - **Layout 1 — `Custom Grid` (`'custom_grid'`):** Available on *every* synth. `Simple (8)` / `Deep (16)` toggle + live Filter/Envelope SVG curves + sparse active Mod Matrix (Deep) + optional **MIDI-Learn** pairing for a 2nd physical knob/fader controller.
  - **Layout 2 — `1:1 Hardware Map` (`'xl7_hardware_map'`):** Opt-in **only** when `hasHardwareMap === true` (e.g., E-MU XL-7 `4×4` knobs `A–P` + Expanded Vector Display + `16-Track` strip). Gracefully hidden on knobless 1U racks (`p2000`, `m1000`) unless paired with a physical knob box via MIDI-Learn.
- **Explicit DAW Boundary:** Notes, drum pads, and sequencing stay in the **DAW**. Knobs, faders, custom naming, modulation inspection, and patch recall live **here**.
- **First-Class Custom Control Naming & Outward Broadcast:** Inline click-to-rename on any control label persists per patch/view and broadcasts outward live to **DAW automation slots**, **MIDI-CI PE `AllCtrlList` / OSC paths**, **external controller OLEDs**, and **secondary screens**.
- **Main-Screen Patch Safety Bar:** `Save Patch` / `Save Copy` (with mood tags), `A | B` Compare, 30-step `Undo`, and bounded `Mutate ±15%` live directly on the main instrument surface.
- **Calm Musical Surface + Diagnostics Isolation:** 4 zero-glow CSS custom-property visual worlds (`Braun Studio`, `Swiss Blueprint`, `Console Scribble-Strip`, `Fluid Play Canvas`). Raw hex, `0x03`/`0x04` codes, `Q2 B/s`, and `Rev #` telemetry move into **`Utility → Diagnostics`**.
- **3-Synth Reference Triad:** **E-MU XL-7** (`xl7`), **E-MU Proteus 2000** (`p2000`), and **Oberheim Matrix-1000** (`m1000`).

---

## 2. Component Tree, File Map & Script Load Order

### 2.1 File Map (`ui/`)

```text
ui/
├── .gitkeep                       # Untouched repo placeholder
├── README.md                      # Local preview command & architecture summary
├── shell/
│   ├── tokens.css                 # 4 visual themes via [data-theme="..."] CSS custom properties
│   ├── shell.css                  # 1-line 44px header, responsive .sm-* styles, theme-specific surfaces
│   ├── synths.js                  # window.SynthMod.THEMES + clean-room SYNTHS (xl7, p2000, m1000)
│   ├── store.js                   # StageHost + Int32Array/Uint16Array LUT + 0x53 codec + Stages registry
│   ├── index.html                 # Entry HTML (loads CSS + classic ES2017 scripts in fixed order)
│   └── app.js                     # Permanent Shell chrome + mounts active stage in #sm-stage-root
├── components/
│   ├── curves.js                  # Role colors + live Filter & Envelope SVG renderers
│   ├── knob.js                    # Rotary knob SVG, card HTML (incl. OLED/rename/learn), dual-input binder
│   ├── patch-bar.js               # Main-screen Patch Safety Bar + Save popover + Live Broadcast footer
│   └── utility-tabs.js            # 3-tab Utility screen: Patches, Synths (+ MIDI-Learn), Diagnostics
└── stages/
    ├── custom-grid.js             # Layout 1: Universal Custom Grid (Simple 8 / Deep 16 + Curves + Mod Matrix)
    └── xl7-hardware-map.js        # Layout 2: 1:1 E-MU XL-7 (4×4 A-P + Expanded Display + 16-Track Strip)
```

### 2.2 Classic Script Load Order (`ui/shell/index.html`)

Because zero-Node Safari 12 forbids ES modules, scripts execute in strict deterministic order using classic IIFEs attaching to `window.SynthMod`:

1. `./synths.js` — defines `window.SynthMod.THEMES` and `window.SynthMod.SYNTHS`
2. `./store.js` — defines `window.SynthMod.createStore` and `window.SynthMod.Stages` (`register` / `get`)
3. `../components/curves.js` — registers `getRoleColor`, `renderFilterCurveSvg`, `renderEnvSvg` on `window.SynthMod.Components`
4. `../components/knob.js` — registers `renderKnobSvg`, `renderKnobCardHtml`, `bindKnobCards`
5. `../components/patch-bar.js` — registers `renderPatchBarHtml`, `bindPatchBar`, `renderBroadcastBarHtml`
6. `../components/utility-tabs.js` — registers `renderUtilityHtml`, `bindUtility`
7. `../stages/custom-grid.js` — registers `'custom_grid'` via `window.SynthMod.Stages.register`
8. `../stages/xl7-hardware-map.js` — registers `'xl7_hardware_map'` via `window.SynthMod.Stages.register`
9. `./app.js` — boots store, attaches Shell header/navigation listeners, mounts active stage into `<main id="sm-stage-root">`

### 2.3 Runtime Data Flow

```mermaid
flowchart LR
    SHELL["shell/app.js<br/>1-Line 44px Header<br/>Synth · Layout · Theme · Main/Utility"]
    STORE["shell/store.js<br/>StageHost · Int32Array / Uint16Array LUT<br/>0x53 Codec · Undo · A/B · Broadcast · MIDI-Learn"]
    UTIL["components/utility-tabs.js<br/>Patches · Synths (2nd-Ctrl CC) · Diagnostics"]
    GRID["stages/custom-grid.js<br/>Layout 1 (Every Synth)"]
    XL7["stages/xl7-hardware-map.js<br/>Layout 2 (XL-7 Only)"]
    COMP["components/<br/>curves.js · knob.js · patch-bar.js"]
    HUB["synthmod-hub (:48100)<br/>Offline Demo Mode in U1<br/>Live WS in U2"]

    SHELL --> STORE
    STORE <-->|"0x53 12B + JSON (U2)"| HUB
    SHELL --> UTIL
    SHELL --> GRID
    SHELL --> XL7
    GRID --> COMP
    XL7 --> COMP
    COMP --> STORE
```

---

## 3. Exact `window.SynthMod.*` State & Component Contracts

All files initialize the shared namespace safely with `window.SynthMod = window.SynthMod || {};`.

### 3.1 `window.SynthMod.THEMES` & `window.SynthMod.SYNTHS` (`ui/shell/synths.js`)

```js
window.SynthMod.THEMES = [
  { id: 'braun',   name: 'Braun Studio' },
  { id: 'swiss',   name: 'Swiss Blueprint' },
  { id: 'console', name: 'Console Scribble-Strip' },
  { id: 'fluid',   name: 'Fluid Play Canvas' }
];
```

Each entry in `window.SynthMod.SYNTHS` (`'xl7'`, `'p2000'`, `'m1000'`) provides clean-room metadata:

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

### 3.2 `window.SynthMod.createStore()` (`ui/shell/store.js`)

Preserves the exact **`StageHost`** contract from [ui-architecture-and-concepts-plan.md](ui-architecture-and-concepts-plan.md) §6 and extends it cleanly with calm-UI state methods:

| Category | Properties & Methods | Contract / Behavior |
| :--- | :--- | :--- |
| **`StageHost` Core (§6)** | `instId`, `instSlot`, `activePart`, `activeLayer`, `confirmed`, `dawOwnership`, `values` (`Int32Array`), `ghosts` (`Int32Array`), `unconfirmed` (`Uint8Array`), `indexToSlot` (`Uint16Array`), `beginGesture(part, paramIndex)`, `setParam(part, paramIndex, rawValue)`, `endGesture(part, paramIndex, finalValue)`, `setPart(part)`, `setLayer(layer)`, `pushSnapshot()`, `openUtility(tab)` | Identical typed-array and gesture semantics as `SPEC.md` & architecture §6. Zero-copy dense slot math (`part * denseParamCount + indexToSlot[paramIndex]`). Local `activeLayer` switching sends zero WS traffic. |
| **Shell Navigation & Mode** | `getSynth()`, `selectSynth(instId)`, `getTheme()`, `setTheme(themeId)`, `getLayout()`, `setLayout(layoutId)`, `getComplexity()`, `setComplexity('simple' \| 'deep')`, `getScreen()`, `setScreen('main' \| 'utility')`, `getUtilityTab()`, `setUtilityTab('patches' \| 'synths' \| 'diagnostics')` | `setLayout` accepts `'custom_grid' \| 'hardware_map'`; **auto-falls back to `'custom_grid'`** when switching to a synth with `hasHardwareMap === false` and no active controller map. |
| **Parameter Access** | `getParamValue(paramIndex)`, `getSavedParamValue(paramIndex)` | `getSavedParamValue` powers double-click reset to the currently saved patch baseline. |
| **Custom Control Naming & Broadcast** | `getControlName(paramIndex)`, `renameControl(paramIndex, newName)`, `getLastBroadcast()`, `getBroadcastLog()` | `renameControl` pushes an Undo snapshot, updates persisted label state, and appends a live broadcast entry: `{ synthId, paramIndex, label, addr, slot, oscPath, dawTarget, ts }`. |
| **2nd-Controller MIDI-Learn** | `getControllerBindings()`, `bindControllerCC(paramIndex, ccNum)`, `clearControllerBinding(paramIndex)`, `isLearnMode()`, `setLearnMode(bool)`, `getLearnTargetIndex()`, `setLearnTargetIndex(idx)` | Maps external physical CCs (`0..127`) onto any control slot for knobless racks (`p2000`, `m1000`) or custom views. |
| **Patch Safety Bar (Undo / A-B / Mutate / Save)** | `getPatchState()` → `{ patchId, patchName, patchBank, patchTags, patches, dirty, activeAB, canUndo, syncStatus }`, `selectPatch(patchId)`, `undo()`, `switchAB('A' \| 'B')`, `mutatePatch()`, `savePatch({ name, tags, asCopy })` | 30-step Undo stack; independent `A` & `B` buffers; bounded `mutatePatch()` (±15%, **skips attack, release, and level**); `savePatch` stores tags, clears `dirty`, and supports `asCopy: true`. |
| **Diagnostics & Notifications** | `getDiagnostics()` → `{ mode, wsUrl, wsStatus, q2BytesPerSec, txCount, rxCount, echoWindowMs }`, `getToast()`, `clearToast()`, `subscribe(fn)` → `unsubscribe` | Offline Demo mode by default (`U1`); optional `?ws=` hook connects live `:48100` (`U2`). `localStorage` persistence always wrapped in `try/catch`. |
| **`0x53` Binary Codec (`SPEC.md` §3.4)** | `encodeFrame0x53(instSlot, part, paramIndex, value)` → `ArrayBuffer` (`12 bytes`, little-endian) | Byte layout: `[0]=0x53` magic · `[1]=0x01` `param_set` · `[2]=instSlot` · `[3]=part` · `[4..5]=paramIndex (u16_le)` · `[6..7]=raw_value (u16_le / i16_le per schema range.min)` · `[8..11]=rev (u32_le, 0 on client writes)`. |

> **Compatibility with §7.2 Canonical 6-Table SQLite DDL:** `U1` stores custom names, saved patches, theme, and MIDI-Learn bindings in `localStorage` (demo/offline only). In `U2–U4`, Hub persistence uses the **unchanged 6-table DDL** (`presets`, `presets_fts`, `instrument_prefs`, `saved_configs`, `slot_leases`, `ui_views`)—user patches map to `presets`/`saved_configs`, named view overrides and per-view control labels ride inside `ui_views.view_json` / `saved_configs.state_json`, and preferred view/controller metadata extends `instrument_prefs` JSON fields without altering the canonical 6-table structure.

### 3.3 `window.SynthMod.Components` (`ui/components/*.js`)

| Module | Exports | Responsibilities |
| :--- | :--- | :--- |
| **`curves.js`** | `getRoleColor(themeId, role)`<br>`renderFilterCurveSvg(cutoff, reso, themeId, compact)`<br>`renderEnvSvg(attack, decay, sustain, release, themeId, compact)` | Pure inline SVG generators for lowpass resonant filter curve and ADSR envelope polyline; cheap enough for direct 60 fps updates inside `onDragValue`. |
| **`knob.js`** | `renderKnobSvg(val, opts)`<br>`renderKnobCardHtml(opts)`<br>`bindKnobCards(containerEl, store, opts)` | Rotary SVG dial (optional mod range arc on `fluid`/`console` + pickup ghost dot when `ghostVal >= 0 && Math.abs(ghostVal - val) > 2`), Console OLED well above knob, inline click-to-rename input/trigger, MIDI-Learn ring & `CC <n>` badge, ARIA `role="slider"`, mouse+touch vertical drag (`Shift` / `>40 px` horizontal = `4×` fine detent), `{ passive: false }` `touchmove`, mandatory `touchcancel` cleanup, double-click reset, Arrow key nudging, and HTML escaping. |
| **`patch-bar.js`** | `renderPatchBarHtml(store, uiState)`<br>`bindPatchBar(containerEl, store, uiState, rerender)`<br>`renderBroadcastBarHtml(store)` | Main-screen Patch Safety Bar (synth badge, patch dropdown, dirty indicator, `Undo`, `A \| B`, `Mutate`, `Save Patch`), inline Save popover with mood tag chips (`Acid, Warm, Bass, Pad, Lead, Analog, Airy, Z-Plane`), and compact **Live Name Broadcast** footer (`DAW Slot`, `MIDI-CI / OSC`, `Controller OLED`). |
| **`utility-tabs.js`** | `renderUtilityHtml(store, uiState)`<br>`bindUtility(containerEl, store, uiState, rerender)` | 3-tab Utility screen: **`patches`** (instant search + mood chips + 1-click Load), **`synths`** (3-synth switcher + explicit DAW boundary note + interactive **2nd MIDI Knob-Controller Binding** table + `"Bind 8-Knob Box (CC 16–23)"` helper), **`diagnostics`** (Demo/Live mode, `:48100` WS status, 12B `0x53` hex self-check, `Q2 B/s`, echo window, TX/RX counts, broadcast event log). |

### 3.4 `window.SynthMod.Stages` (`ui/stages/*.js`)

`window.SynthMod.Stages` exposes `register(id, factory)` and `get(id)`. Every factory returns:

```js
{
  mount(container, store) { /* initial render + bind */ },
  update(store)           { /* re-sync on store notification */ },
  unmount()               { /* release timers/listeners + clear container */ }
}
```

- **`'custom_grid'` (`ui/stages/custom-grid.js`):** Patch Bar → Context bar (multitimbral `Part` / `Layer` selectors vs. auto-collapsed `Send to Hardware` bar on `m1000`) → `Simple (8) | Deep (16)` + `MIDI Learn` toolbar → Filter & Envelope curves (live-updated in `onDragValue` without full re-render) → `2-col` mobile / `4-col` desktop knob grid → sparse active Mod Matrix (Deep mode) → Broadcast Bar.
- **`'xl7_hardware_map'` (`ui/stages/xl7-hardware-map.js`):** Patch Bar → Two-column spatial mirror (sequencer/pads hidden): **Left** `4×4` Physical Knob Matrix (`A–P`, explicit `[ Quick Edit | Mixer Vol ]` mode toggle, `HW 64` pickup marker on Knob A, inline click-to-rename) + **Right** Expanded Vector Display (`[ Z-Plane Filter | Envelope | PatchCords ]`, `[L1–L4]`, big SVG graphic, active-knob readout + gentle pickup hint) → Bottom **16-Track Multi Channel Strip (`01–16`)** calling `store.setPart(ch)` → Broadcast Bar. Shows a clean fallback message + return button if mounted on a synth with `hasHardwareMap === false`.

---

## 4. Design Token System (`ui/shell/tokens.css`)

All 4 themes are expressed strictly as CSS custom properties under `[data-theme="braun" | "swiss" | "console" | "fluid"]` with **zero neon glow** and **zero purple gradients**.

| Token | **Braun Studio** (`braun`) | **Swiss Blueprint** (`swiss`) | **Console Scribble-Strip** (`console`) | **Fluid Play Canvas** (`fluid`) | Purpose |
| :--- | :---: | :---: | :---: | :---: | :--- |
| `--sm-bg` | `#F3F1EC` | `#111214` | `#16191D` | `#141316` | Page background canvas |
| `--sm-deck` | `#EAE6DE` | `#181A1E` | `#1F242B` | `#1D1C21` | Card / stage panel surface |
| `--sm-well` | `#E2DDD3` | `#131519` | `#0D1014` | `#16151A` | Recessed display / OLED / input well |
| `--sm-line` | `#D6D0C5` | `#2A2D34` | `#2D343E` | `#2C2A32` | Hairline border |
| `--sm-ink` | `#1C1B18` | `#F4F3EF` | `#E8EDF2` | `#FAF8F5` | Primary readable text |
| `--sm-muted` | `#5F5950` | `#939AA7` | `#94A0B0` | `#A29DAA` | Secondary labels & hints |
| `--sm-accent` | `#D94E28` | `#F0A500` | `#4E9AF1` | `#E86F51` | Primary active control / tone role |
| `--sm-sync` | `#2F6F5E` | `#52C48A` | `#4CC38A` | `#70C1B3` | Saved / synced / healthy state |
| `--sm-mod` | `#3D6B82` | `#F0A500` | `#4E9AF1` | `#4EA8DE` | Modulation role accent |
| `--sm-space` | `#2F6F5E` | `#B5C0CF` | `#5FB3A1` | `#70C1B3` | Space / FX role accent |
| `--sm-ghost` | `#8C6D46` | `#C98B4A` | `#E05A47` | `#F2B84B` | Non-motorized hardware pickup dot |
| `--sm-oled` | *(derived)* | *(derived)* | `#F2B84B` | *(derived)* | Console scribble-strip OLED text |

*Additional derived tokens exposed for components:* `--sm-line-strong`, `--sm-accent-soft`, `--sm-sync-soft`, `--sm-radius`, `--sm-radius-lg`.

**Theme Surface Cues:**
- `braun`: Warm matte tactile plates, disciplined spacing, crisp high-contrast legibility.
- `swiss`: Stark `1 px` drafting hairlines, tabular precision grid, high-contrast amber index marks.
- `console`: Recessed OLED scribble-strip well rendered **above** each knob displaying live renamed labels.
- `fluid`: Soft rounded surfaces with live modulation range arcs drawn around active rotary dials.

---

## 5. Safari 12 / `ES2017` Zero-Node Rules (Hard Gate)

Every file under `ui/` **must** pass these rules with zero exceptions:

- **Zero build step:** Plain hand-authored JS/CSS/HTML served straight by `synthmod-hub` or `python3 -m http.server --directory ui 8080`.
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
| **`U1` — Zero-Node Scaffold & Mock Mode** | `M1A.4` (Days 1–3) | - [ ] Ship `ui/shell/{tokens.css,shell.css,synths.js,store.js,index.html,app.js}`, `ui/components/{curves.js,knob.js,patch-bar.js,utility-tabs.js}`, `ui/stages/{custom-grid.js,xl7-hardware-map.js}`, `ui/README.md`<br>- [ ] All 4 themes switch live with zero flicker or WS drop<br>- [ ] 3-synth triad (`xl7`, `p2000`, `m1000`) loads cleanly; `xl7_hardware_map` auto-hides on `p2000`/`m1000`<br>- [ ] Patch Safety Bar (`Undo`, `A\|B`, `Mutate ±15%`, `Save` + tags), inline rename + broadcast bar, MIDI-Learn table, and `Utility → Diagnostics` (`0x53` 12B check) pass `jsc` headless smoke test + HTTP 200 asset check |
| **`U2` — Hub `:48100` Live Binding** | `M1A.4` → `M1B` | - [ ] Connect `store.js` WS transport to `ws://<host>:48100/v1/ws` using `#token=` fragment pairing (never `?token=`)<br>- [ ] Decode inbound `0x02` (`param_delta`), `0x03` (`hw_knob_ghost`), and `0x04` (`param_unconfirmed`) 12-byte frames directly into `values` / `ghosts` / `unconfirmed`<br>- [ ] Enable `150–250 ms` per-parameter echo suppression + soft ease-out reconciliation<br>- [ ] Hydrate `Patches` / `Synths` / `Diagnostics` from Hub SQLite (`presets_fts`, `instrument_prefs`, `saved_configs`, `slot_leases`) and add live `soft_thru` / `daw_ownership` pills |
| **`U3` — DAW / MIDI-CI / OSC Name Broadcast** | `M1B` → `M2` / `M3` | - [ ] Forward `renameControl()` events over `:48100` WS to `synthmod-bridge` (updating DAW automation slot labels), MIDI-CI PE `AllCtrlList` (`zmidi-ci-pe` in M3), OSC (`rosc`), and secondary browser screens<br>- [ ] Persist per-view / per-patch custom label maps inside `ui_views.view_json` & `saved_configs.state_json` (canonical 6-table DDL unchanged)<br>- [ ] Enforce read-only / clone-only UX on `saved_configs` rows where `kind = 'daw_recall'` (`readonly = 1`) |
| **`U4` — 2nd-Controller MIDI-Learn & Community Hardware Maps** | `M2.3` → `M2.4` → `M3` | - [ ] Wire Hub DIN/USB MIDI CC input to live MIDI-Learn capture (auto-bind first turned knob on desk box when Learn mode is armed) and persist bindings per synth/view<br>- [ ] Promote Layout 2 (`Controller Map`) badge automatically when a knobless rack has active physical CC bindings<br>- [ ] Add `synthmod.view/v0.1` declarative wireframe engine (7 frozen primitives), `Configs & Views` tab + 4-field picker, and `synthmod.ui/v0.2` `"mode": "stage"` loader for community hardware maps (e.g., JV-1080, TX81Z, Virus) |

---

## 7. Quick Local Verification Checklist

1. **Static Safari 12 Audit:** Confirm zero `?.`, `??`, `#private`, `import`/`export`, `ResizeObserver`, Flexbox `gap`, `:where(`, or external CDN URLs in `ui/`.
2. **JavaScriptCore Syntax + Headless Smoke Test:** Execute every script via `/System/Library/Frameworks/JavaScriptCore.framework/Versions/Current/Helpers/jsc` in `index.html` load order; exercise `selectSynth`, `setLayout` fallback, `encodeFrame0x53`, `renameControl`/`undo`, `switchAB`, `mutatePatch`, `savePatch`, `bindControllerCC`, and all render functions across 4 themes × 3 synths.
3. **Zero-Node HTTP Preview:** Run `python3 -m http.server --directory ui 8080` and open `http://localhost:8080/shell/` — verify all referenced assets return HTTP `200`.
