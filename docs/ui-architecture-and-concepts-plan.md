# PatchScreen — UI Concepts, "Named Views" & Shell-and-Stage Architecture Plan

> **Status:** Locked Blue-Sky UI Direction & Phase 2 Architecture · Zero-Throwaway `ES2017` Shell Scaffold Adopted (`Variant A` Core Priority Preserved)  
> **Date:** December 2026  
> **Companion Docs:** [PLAN.md](PLAN.md) · [SPEC.md](SPEC.md) · [IMPLEMENTATION-PLAN.md](IMPLEMENTATION-PLAN.md) · [ui-component-plan.md](ui-component-plan.md) · [product-variants-and-decision.md](decisions/product-variants-and-decision.md) · [oss-ecosystem-and-universal-screen-research.md](research/oss-ecosystem-and-universal-screen-research.md) · [xl7-original-question-and-guide.md](research/xl7-original-question-and-guide.md)  
> **Normative Constraints:** Zero WebMIDI/WebUSB/SysEx in UI · Zero pixel coordinates in `patchscreen.profile/v0.1` (`*.synth.yaml`) · Zero-Node `ES2017` (`target: safari12`, no ES modules / `?.` / `??` / `#private` / `ResizeObserver` / Flexbox `gap` / `:where()`) · Strict `Variant A` focus on core Hub + DAW Bridge in Phase 1A/1B.

---

## 1. Executive Decision & Core Philosophy

Rather than forcing an artificial either/or choice between a **universal synth shape** and **1:1 hardware mimicry**—or duplicating Patch Finder, Saved Configs, and Hub Diagnostics inside every community faceplate—PatchScreen locks in a **calm, musician-first 2-Layout model** backed by the **Arch 2 + Arch 3 Hybrid** shell-and-stage architecture:

1. **Locked Blue-Sky UI Model (Calm Musical Surface, Zero Protocol Clutter):**
   - **2-Layout Model per Synth:**
     * **Layout 1 — `Custom Grid` (Default on every synth):** `Simple (8)` / `Deep (16)` named controls + live Filter & Envelope SVG curves + sparse active Mod Matrix (Deep mode) + optional **MIDI-Learn binding for a 2nd physical knob/fader controller** so knobless racks (e.g., **E-MU Proteus 2000**, **Oberheim Matrix-1000**) map cleanly onto a desk controller.
     * **Layout 2 — `1:1 Hardware Map` (Opt-in only):** Shown **only** when the hardware has physical controls worth mirroring (e.g., **E-MU XL-7** `4×4` knobs `A–P` + Expanded Vector Display + `16-Track` strip with sequencer/transport/pads intentionally hidden). Gracefully **hidden** on knobless 1U racks unless paired with a physical knob box via MIDI-Learn.
   - **Explicit DAW Boundary:** Notes, drum pads, and sequencing stay in the **DAW**. Knobs, faders, custom naming, and patch recall live **here**.
   - **First-Class Custom Control Naming & Outward Name Broadcasting:** Inline click-to-rename directly on any knob/control label → persisted per patch/view and **broadcast outward live** to DAW automation slots, MIDI-CI PE `AllCtrlList` / OSC paths, external controller OLEDs, and secondary screens.
   - **Main-Screen Patch Safety Bar:** `Save Patch` / `Save Copy` with mood tags, `A | B` Compare, multi-level `Undo`, and bounded `Mutate ±15%` (preserving attack/release/level) are **promoted onto the main instrument surface** rather than buried in a modal or utility tab.
   - **Calm Musical Surface + 4 Themeable Visual Worlds:** CSS custom-property theming (`ui/shell/tokens.css`) supports **`Braun Studio`**, **`Swiss Blueprint`**, **`Console Scribble-Strip`**, and **`Fluid Play Canvas`**—moving raw hex/protocol telemetry (`0x03`, `0x04`, `Q2 B/s`, `Rev #`) out of the performance surface and into the tucked-away **`Utility → Diagnostics`** tab.
   - **3-Synth Reference Triad:** **E-MU XL-7** (knob-rich multitimbral groovebox, 2-way, `hasHardwareMap: true`), **E-MU Proteus 2000** (knobless 1U multitimbral rack, 2-way, `hasHardwareMap: false`), and **Oberheim Matrix-1000** (knobless 1U monotimbral 1-way rack, `hasHardwareMap: false`, `oneWay: true`).
2. **UI Architecture — Arch 2 + Arch 3 Hybrid ("Permanent Utility Shell + Declarative Wireframe Views + Optional JS Stage Escape Hatch"):**
   - **One Permanent Utility Shell (Arch 2 Host):** Owns the 1-line `42–44 px` **"What's What" Identity Header**, the single persistent WebSocket + zero-GC `Int32Array` state store + `150–250 ms` echo suppression, the Pin/Follow state machine (`origin: "synth_hw"` only), and the universal **Utility Screen** (`Patches` · `Synths` · `Diagnostics` in the zero-Node scaffold, expanding cleanly to `Patches` · `Configs & Views` · `Synths` · `Hub & DAW / Diagnostics` in Phase 2).
   - **Declarative Named Views as Default Main Stage (Arch 3):** Keeps `*.synth.yaml` profiles **100% layout-free** (preserving `SPEC.md` §1.2) while placing layout blueprints in a separate, optional **`patchscreen.view/v0.1`** YAML/JSON format rendered by **one ultra-thin wireframe engine** using a closed vocabulary of **7 logical primitives**.
   - **Optional JS Stage Cartridge Escape Hatch (Arch 2 Cartridge):** Both the locked zero-Node stages (`custom_grid`, `xl7_hardware_map`) and community bespoke canvases ship as classic `ES2017` IIFE scripts mounting into `<main id="sm-stage-root">` and inherit the Utility Shell, Layout/View Switcher, and `Int32Array` store for free. *(Full-page `SPEC.md` v0.1 `"mode": "standalone"` remains supported for backward compatibility.)*
3. **Strict Variant A Phase Protection (Zero Throwaway, Zero-Node Scaffold):**
   - **Phase 1A (`M1A.4`, Weeks 1–3, ≤2–3 days frontend cap):** Build **only** the Permanent Utility Shell skeleton as **plain `ES2017` JS/HTML/CSS** (**zero Node, zero npm, zero Homebrew, zero `esbuild` required!**) preserving the exact `window.PatchScreen.*` / `StageHost` / `Int32Array` store seam documented in [ui-component-plan.md](ui-component-plan.md).
   - **Phase 1B (~3–4 Wks Post-1A, `+~120 LOC`):** Add only read-only DAW Bridge, `soft_thru` indicator, and cancelable Tier 2B scratch Flash (`User 496..511`, `~1.72 s/ch` / `~27.5 s` for 16 cold ch @ `150 ms` empirical upload pause w/ ROM-ID-preserving `0A 01` unlock footer) status panels inside existing Utility tabs.
   - **Phase 2 (Post-1B):** Plug the Declarative Wireframe Engine (`patchscreen.view/v0.1`), `Configs & Views` tab + 4-field picker, and optional `esbuild --target=safari12` tooling (only if introducing `preact@^10.26.6` + `@preact/signals` + 3-line `queueMicrotask` polyfill) straight into `<main id="sm-stage-root">`—with **zero rewrite** of the Shell or `StageHost`/`Int32Array` store.

```mermaid
flowchart LR
    HUB["patchscreen-hub (Rust · :48100)<br/>Q0-Q3 MUX · Shadow State · SQLite FTS5<br/>*.synth.yaml (HW Truth) + *.view.yaml (Grids)"]

    subgraph SHELL["Permanent Utility Shell (shell/index.html · ES2017/safari12)"]
        HDR["1-Line 42px Identity Header<br/>Synth + Lock · Named UI · Part/Patch/Cfg · MAIN|UTILITY · Health"]
        STORE["Single Persistent WS Client<br/>12B 0x53 Codec · Int32Array + Uint16Array LUT<br/>150-250 ms Echo Suppression · Pin/Follow"]
        UTIL["Permanent Universal Utility Screen<br/>Patches · Configs & Views · Synths · Hub & DAW"]
        ROOT["Main Stage Mount: #sm-stage-root<br/>(<16 ms switch · zero WS drop)"]
        HDR --- STORE
        STORE --- UTIL
        STORE --- ROOT
    end

    subgraph STAGES["Pluggable Main Stages (Zero Utility Duplication)"]
        WFE["Default: Declarative Wireframe Engine<br/>(patchscreen.view/v0.1 · 7 frozen primitives)<br/>Universal Flow · XL-7 4x4 Twin · Custom Rigs"]
        JSC["Escape Hatch: JS Stage Cartridge<br/>(patchscreen.ui/v0.2 mode: stage · stage.js IIFE)"]
    end

    HUB <-->|"HTTP /v1/* + RFC 6455 WS<br/>(Zero WebMIDI · Zero SysEx)"| STORE
    WFE --> ROOT
    JSC -.->|"Optional"| ROOT
```

---

## 2. The "What's What" Mental Model (4 Orthogonal Nouns & 1-Line Identity Header)

A classic failure in multi-synth editors is **mode blindness**—looking at a screen and not knowing *which synth*, *which MIDI channel*, *which layout*, or *which patch/config* is active. PatchScreen enforces **four strictly orthogonal, plain-English nouns**:

| Noun | Plain-English Meaning | Concrete Example | Where It Lives | Touches Synth Flash? |
| :--- | :--- | :--- | :--- | :---: |
| **1. Synth** *(Instrument)* | Physical hardware box managed by the Hub | `E-MU XL-7` (`xl7-main`) · `Matrix-1000` (`m1k-rack`) | Hub config + `*.synth.yaml` profile | Never |
| **2. UI / View** *(Named View or Stage)* | **How the Main Screen looks & which controls are shown** (layout only—zero sound data!) | `XL-7 4×4 Wireframe Twin` · `Universal Signal Flow` · `Live Acid 8-Knob` | `~/.patchscreen/views/*.view.yaml`, SQLite `ui_views`, or `~/.patchscreen/uis/` JS Stage | **Never** |
| **3. Patch** *(Preset)* | One voice/program loaded onto a channel/part | `Ch 01 · Acid Bass 04` (Bank `ROM 1`, Cat `Bass`) | Hub SQLite + FTS5 (`presets`) | **Never on audition** (RAM edit buffer only) |
| **4. Saved Config** *(Snapshot / Rig Config)* | A named, persisted Hub-side state recall—either a **Synth Snapshot** (parameter/multi state), a **Studio Rig Config** (Synth + Preferred View + Snapshot + prefs), or a read-only **DAW Recall** blob | `Techno Live Set` · `XL-7 Init 16-Ch Multi` · `Reason Song #4 Snapshot` | Hub SQLite (`saved_configs`) | **Opt-in only** (Tier 1/2A = RAM; Tier 2B scratch Flash opt-in) |

### 2.1 The 1-Line `42 px` Identity Header

Pinned across **both** Main Screen and Utility Screen (`42 px` desktop/iPad, `38 px` compact Pi) so a musician standing 3 feet away parses every layer in under one second:

```text
Desktop / iPad Landscape (>=1024 px):
┌──────────────────────────────────────────────────────────────────────────────────────────────────────────────────┐
│ [🔒 SYNTH: XL-7 ▾] │ [UI: XL-7 4×4 Twin ▾] │ Ch 01 · Acid Bass 04 • [Cfg: Techno Live] │ [● MAIN | UTILITY] │ ● │
└──────────────────────────────────────────────────────────────────────────────────────────────────────────────────┘
  (1) Synth + Lock     (2) Active Named UI     (3) Part, Patch, Dirty & Saved Config       (4) 2-Screen Switch  (5)

Compact / Small Tablet (<1024 px — graceful label compression, zero ambiguity):
┌─────────────────────────────────────────────────────────────────────────┐
│ [🔒 XL-7 ▾] │ [UI: 4×4 Twin ▾] │ 01·Acid Bass • │ [MAIN|UTIL] │ ● HUB  │
└─────────────────────────────────────────────────────────────────────────┘

Phase 1A Bare MVP (exact same header skeleton — zero throwaway chrome!):
┌─────────────────────────────────────────────────────────────────────────┐
│ [🔒 XL-7 ▾] │ [UI: Wireframe Debug] │ Ch 01 · Acid Bass 04 │ [MAIN|UTIL]│ ● │
└─────────────────────────────────────────────────────────────────────────┘
```

1. **`[🔒 SYNTH: XL-7 ▾]` (or `[⚡ FOLLOW: XL-7 ▾]`):** Instrument `display_name` + Pin/Follow lock per `SPEC.md` §4.2. Tap opens the quick Synth Switcher popover (all Hub instruments, online dot, 1-tap Pin/Follow toggle).
2. **`[UI: XL-7 4×4 Twin ▾]` (The Named UI Switcher):** Always prints the exact human name of whatever occupies the Main Screen. Clicking opens a compact menu grouped clearly by origin:
   - **Recommended for `E-MU XL-7`:** `★ XL-7 4×4 Wireframe Twin [View]`, `Universal Signal Flow [View]`, `XL-7 16-Ch Mixer [View]`
   - **My Saved Views:** `Live Acid 8-Knob [Custom View]`, `XL-7 Filter & Envs [Custom View]`
   - **Custom JS Stages:** `XL-7 Classic Teal Canvas [JS Stage]` *(only if installed)*
   - Footer link: `Rename / Create View →` (jumps to `Utility → Configs & Views`).
3. **`Ch 01 · Acid Bass 04 • [Cfg: Techno Live]`:** Active part (auto-hidden when `multitimbral_parts == 1`), active patch name + `•` dirty dot, optional Saved Config tag, and `[Unverified · Push]` amber pill when `two_way: false` or `confirmed: false`. Clicking the patch jumps to `Utility → Patches`; clicking the config tag jumps to `Utility → Configs & Views`.
4. **`[● MAIN | UTILITY]` (Keyboard `1` / `2` or `Tab`):** Strict 2-destination top-level navigation. Shows a small amber count badge `(1)` on `UTILITY` **only** when a required `setup_checklist` item or hardware/MIDI warning requires attention.
5. **`●` (Hub + DAW Health Light):** Emerald = WS + `Q0–Q3` healthy (`DAW` tag illuminates when `daw_ownership[part]` is active); Amber = `Q3` paused/reconnecting; Rose = Hub/MIDI offline. Tapping jumps to `Utility → Hub & DAW`.

### 2.2 Bookmarkable Multi-Screen URLs (`SPEC.md` §4.2 Compatible)

- `http://patchscreen.local:48100/screen/xl7-main` → Pinned (`locked = true`) to `xl7-main`; loads its saved `default_view_id` (e.g., `builtin.emu_xl7_4x4_twin`).
- `http://patchscreen.local:48100/screen/xl7-main?view=xl7_mixer` → Park an old iPad on `"XL-7 16-Ch Mixer"` while an Intel iMac simultaneously displays `"XL-7 4×4 Wireframe Twin"` against the exact same Hub state!
- `http://patchscreen.local:48100/screen/xl7-main?ui=community.teal_stage` → Loads a specific JS Stage cartridge inside the permanent Utility Shell.
- `http://patchscreen.local:48100/screen/follow` → Unpinned Follow Physical Touch (`origin: "synth_hw"` only, `500 ms` debounce + active-drag guard; **DAW playback never hijacks**). Automatically loads each touched synth's last-used Named View with `<16 ms` instant switch and zero WebSocket drop.

---

## 3. Visual Concept Strategy: Universal Wireframe vs. 1:1 Hardware Twin

### 3.1 Why Neither Pure Universal Nor Naive 1:1 Works Alone

- **Why Naive 1:1 Fails Catastrophically on Knobless Racks:** Trying to mimic an **Oberheim Matrix-1000** (1U rack: 3-digit LED + 10-key membrane keypad), **Roland JV-1080** (2U rack: 1 dial + `DEC`/`INC` + 40×2 LCD), or **Yamaha TX81Z** (2×16 LCD + 8 tiny buttons) burns a 27" monitor replicating the exact menu-diving torture users want to escape.
- **Why Pure Universal Loses Spatial Joy on Knob-Rich Gear:** On an **E-MU XL-7**, a horizontal `1×8` macro strip breaks direct eye-hand muscle memory with the physical left `4×4` knob block (`A–P`).

### 3.2 The 2-Layout Model & 3-Synth Reference Triad

Every synth presents a **maximum of 2 primary layouts** (avoiding mode bloat while honoring physical muscle memory):

| Layout | Availability | Contents & Ergonomics | Reference Triad Behavior |
| :--- | :--- | :--- | :--- |
| **Layout 1: `Custom Grid`** | **Always available** on every synth (Day-1 default) | `Simple (8)` / `Deep (16)` toggle + live **Filter & Envelope SVG curves** + sparse active **Mod Matrix** (Deep) + **inline click-to-rename** + optional **MIDI-Learn** pairing for a 2nd physical knob/fader controller | **XL-7** (16 Quick-Edit/Macro controls, 16 ch, L1–L4) · **Proteus 2000** (16 virtual macros, 16 ch, L1–L4, MIDI-Learn ready) · **Matrix-1000** (16 analog controls, 1 ch, Part/Layer auto-collapsed, `Send to Hardware` bar) |
| **Layout 2: `1:1 Hardware Map`** | **Opt-in only** when `hasHardwareMap === true` *(gracefully hidden on knobless 1U racks unless paired with a physical knob box)* | Spatial mirror of the physical sound-engine surface (sequencer, drum pads & transport **intentionally hidden** — DAW boundary) + Expanded Vector Display replacing tiny hardware LCDs | **XL-7**: `4×4` knobs (`A–P`, Quick Edit / Mixer Vol toggle) + Expanded Vector Display (`Z-Plane Filter` / `Envelope` / `PatchCords`) + `16-Track` strip. **Proteus 2000 & Matrix-1000**: hidden by default (`hasHardwareMap: false`), optional `Controller Map` indicator when bound to a 2nd knob box |

> **Explicit DAW Boundary:** Notes, drum pads, clip recording, and sequencing stay inside the **DAW**. PatchScreen focuses strictly on **knobs, faders, custom naming, modulation inspection, and patch recall**.

**3-Tier Community Authoring Ladder (underlying the 2-Layout Model):**

| Tier | Hardware Archetype | Examples | Main Screen Strategy | Authoring Cost |
| :--- | :--- | :--- | :--- | :---: |
| **Tier A: Direct Physical Twin** | Knob-rich / fader-rich desktop or keyboard synths | **E-MU XL-7 / MP-7 / PX-7**, Access Virus, JP-8000, JD-800, Nord Lead, MS2000 | **Layout 2: 1:1 Hardware Map** mirroring physical knob/track zones + **Expanded Vector Display** | **~2–6 hrs** *(30–60 line `.view.yaml` or Stage cartridge)* |
| **Tier B: Vintage Programmer Twin** *(Optional)* | Iconic knobless racks with a famous historical programmer or clear engine topology | **Oberheim Matrix-1000** (→ *Matrix Programmer*), **E-MU Proteus 2000** (→ *XL-7/2K macro deck*), **MKS-50/JX-8P**, **TX81Z**, **JV-1080** | Optional programmer map or **2nd-Controller MIDI-Learn Map** (honoring `two_way: false` / unconfirmed shadow state) | **~2–6 hrs** *(optional)* |
| **Tier C: Universal Custom Grid Fallback** *(Always Available)* | Every synth profile on Day 1 (especially knobless 1U/2U racks & new community PRs) | Any `patchscreen.profile/v0.1` YAML with zero view file | **Layout 1: `Custom Grid`** (`Simple 8` / `Deep 16` + Filter/Env curves + active Mod Matrix + MIDI-Learn) | **0 hrs / synth** (`O(1)` scaling) |

**3-Synth Reference Triad (Locked Verification Set):**

| Synth ID | Instrument | Archetype & Poly/Multi | `two_way` | `hasHardwareMap` | Primary Role in UI Design |
| :--- | :--- | :--- | :---: | :---: | :--- |
| **`xl7`** | **E-MU XL-7 Command Station** | Knob-rich desktop · 16 parts · 4 layers | `true` | **`true`** (`xl7_hardware_map`) | Validates Layout 2 (`4×4` A–P + `HW 64` ghost pickup + 16-track strip + Expanded Vector Display) alongside Layout 1 |
| **`p2000`** | **E-MU Proteus 2000** | Knobless 1U rack · 16 parts · 4 layers | `true` | `false` | Validates graceful hiding of Hardware Map + multitimbral Parts/Layers + **2nd-Controller MIDI-Learn** (`CC 16–23` desk knob box) |
| **`m1000`** | **Oberheim Matrix-1000** | Knobless 1U analog rack · 1 part · 0 layers | `false` (`oneWay: true`) | `false` | Validates auto-collapse of Part/Layer clutter, calm `Send to Hardware` (`pushSnapshot`) bar, and 1-way shadow-state UX |

### 3.3 Built-In Phase 2 Named Views (4 Out of the Box)

| Named View | Target | Purpose & Best Form Factor |
| :--- | :--- | :--- |
| **`"Universal Signal Flow"`** | `*` *(All synths)* | Zero-authoring default 5-col desktop (`≥1280 px`) / `3+2` reflow tablet (`≤1024 px`) schematic. Instant UI for Matrix-1000, JV-1080, TX81Z, and any new PR. |
| **`"XL-7 4×4 Wireframe Twin"`** | `emu.xl7_command_station` | 1:1 left `4×4` knob grid (`A–P`) + Expanded Vector LCD (Z-Plane, DAHDSR, PatchCords, Arp) + bottom 16-Track strip. Best on 21–27" iMac / landscape iPad. |
| **`"XL-7 16-Ch Mixer"`** | `emu.xl7_command_station` | 16 vertical wireframe channel strips (Vol/Pan/Mute/FX sends + DAW `°` ownership badges). Great on a secondary iPad parked beside an iMac running the 4×4 Twin. |
| **`"Quick 8 Macros"`** | `*` *(All synths)* | Giant `2×4` wireframe knob grid (`≥64 px` targets, zero schematic chrome). Built for 5–7" Raspberry Pi touchscreens and dark stages. |

### 3.4 Concrete ASCII Wireframes (All Rendered by the Same `1 px` Wireframe Engine)

#### (A) Universal Signal Flow — E-MU XL-7 (`two_way: true`, 16 Parts, 4 Layers)

```text
+------------------------------------------------------------------------------------------+
| [🔒 XL-7 ▾] │ [UI: Universal Signal Flow ▾] │ CH 01 · Acid Bass 04 • [A|B] │[MAIN][UTIL]●|
+------------------------------------------------------------------------------------------+
| PARTS (MULTI): [01*] 02° 03° 04  05  06  07  08  09  10° 11  12  13  14  15  16 │ L:[1]234|
|  *active  °DAW-owned (Logic Ext)  ·  [ARP: ON · Pat 05]                         │  16-CH |
+------------------+------------------+------------------+------------------+--------------+
| 1. SOURCE (L1)   | 2. FILTER  [⤢]   | 3. ENV [FILT▾]   | 4. MOD (ACTIVE)  | 5. FX / OUT  |
| ---------------- | ---------------- | ---------------- | ---------------- | ------------ |
| Wave: 042 TB-Saw | Type: 12-Pole LP |  /\              | LFO1: Tri  2.4Hz | FXA: Delay   |
| Coarse:   0 st   |                  | /  \____         | LFO2: S&H  Sync  | Send A:  28% |
| Fine:    +4 ct   |   /\             |/        \        | ---------------- | FXB: Chorus  |
| KeyRng: C1–C5    |  /  \___         | D  A  H  D  S  R | CORDS (3 of 24): | Send B:  12% |
| VelRng: 0–127    | /       \___     | 0 04 00 48 32 24 | • LFO1▶Cut  +24  |              |
|                  | Freq: 84  Q: 37  | [VOL][FILT][AUX] | • Vel ▶FEnv +40  | Vol:    112  |
| [L1●][L2●][L3 ][L4]                 |                  | • Whl ▶Reso +18  | Pan:    C00  |
|                  | EnvAmt:+52 KTrk  |                  | [+ Add Cord ...] | Main Out: 12 |
+------------------+------------------+------------------+------------------+--------------+
| RAIL: [● QUICK EDIT] [MIXER] [ARP]  ·  (▲ = physical HW 0x03 ghost pickup)   [PG 1/2 ▸]  |
| +--------+ +--------+ +--------+ +--------+ +--------+ +--------+ +--------+ +--------+  |
| |  ╭──╮  | |  ╭──╮  | |  ╭──╮  | |  ╭──╮  | |  ╭──╮  | |  ╭──╮  | |  ╭──╮  | |  ╭──╮  |  |
| | ╰──▲╯  | | ╰─●╯   | | ╰───●╯ | | ╰●──╯  | | ╰──●╯  | | ╰──●╯  | | ╰─●─╯  | | ╰●──╯  |  |
| | CUTOFF | |  RESO  | | F.ATK  | | F.DEC  | | A.ATK  | | A.REL  | | LFO1 RT| | FXA SND|  |
| |   84   | |   37   | |   04   | |   48   | |   02   | |   24   | |   52   | |   28   |  |
| +--------+ +--------+ +--------+ +--------+ +--------+ +--------+ +--------+ +--------+  |
+------------------------------------------------------------------------------------------+
| ● HUB :48100  │ Q2: 140/625 B/s (PLAY K=1) │ DAW: Logic Ch01 Linked │ 0x03 Ghost: Cut=64 |
+------------------------------------------------------------------------------------------+
```

#### (B) Universal Signal Flow — Oberheim Matrix-1000 (`two_way: false`, 1 Part, Auto-Collapsed)

```text
+------------------------------------------------------------------------------------------+
| [🔒 M-1000 ▾] │ [UI: Universal Signal Flow ▾] │ 042 · Brass Pad 88 [A|B] │[MAIN][UTIL] ● |
+------------------------------------------------------------------------------------------+
| ⚠ 1-WAY WRITE-ONLY (UNCONFIRMED SINCE POWER-ON)              [ ↻ PUSH SNAPSHOT TO HW ]   |
+---------------------+---------------------+---------------------+------------------------+
| 1. SOURCE (DCO 1+2) | 2. FILTER (4P LPF)  | 3. ENV [ENV 1 ▾]    | 4. MOD (MATRIX) + OUT  |
| ------------------- | ------------------- | ------------------- | ---------------------- |
| DCO1: Saw+Pul  0st  |   _                 |   /\                | LFO1: Tri   1.8 Hz     |
| PW 1: 48%  Sync:Off |  / \___             |  /  \____           | LFO2: Rand  0.6 Hz     |
|                     | /      \___         | /        \          | ---------------------- |
| DCO2: Saw     -12st |             \__     | A   D   S   R       | ACTIVE ROUTES (2/10):  |
| Detune:  +7         |                     | 18  44  52  36      | • Env1 ▶ Freq   +38    |
| Mix:  50/50  Noise 0| Freq: 62   Reso: 18 | [ENV1][ENV2][ENV3]  | • LFO1 ▶ PW1    +14    |
|                     | FM: 00   KTrk: Full | (VCA = ENV 2)       | [+ Add Route ...]      |
|                     |                     |                     | ---------------------- |
|                     |                     |                     | OUT: VCA 63 · Glide 12 |
+---------------------+---------------------+---------------------+------------------------+
| AUTO-MACROS (from automatable_priority=1)  ·  (┄┄ = 0x04 unconfirmed shadow state)       |
| +--------+ +--------+ +--------+ +--------+ +--------+ +--------+ +--------+ +--------+  |
| |  ╭┄┄╮  | |  ╭┄┄╮  | |  ╭┄┄╮  | |  ╭┄┄╮  | |  ╭┄┄╮  | |  ╭┄┄╮  | |  ╭┄┄╮  | |  ╭┄┄╮  |  |
| | ╰┄┄●╯  | | ╰●┄┄╯  | | ╰┄●┄╯  | | ╰┄┄●╯  | | ╰┄┄●╯  | | ╰┄●┄╯  | | ╰┄●┄╯  | | ╰●┄┄╯  |  |
| | CUTOFF | |  RESO  | | F.ENV  | | DCO MIX| | DETUNE | | A.ATK  | | A.REL  | | LFO1 RT|  |
| |   62   | |   18   | |  +38   | |   50   | |   +7   | |   18   | |   36   | |   22   |  |
| +--------+ +--------+ +--------+ +--------+ +--------+ +--------+ +--------+ +--------+  |
+------------------------------------------------------------------------------------------+
| ● HUB :48100  │ Q2: IDLE (40 ms pkt delay)  │ 1-Way Shadow State     │ Rev #19           |
+------------------------------------------------------------------------------------------+
```

#### (C) 1:1 Hardware Wireframe Twin — E-MU XL-7 (`4×4` Physical Knobs + Expanded Vector LCD + 16 Tracks)

```text
┌───────────────────────────────────────────────────────────────────────────────────────────────────┐
│ [🔒 SYNTH: XL-7 ▾] │ [UI: XL-7 4×4 Twin ▾] │ CH 01 · Acid Bass 04 • [A|B] │ [● MAIN | UTILITY] │●│
├─────────────────────────────────────────┬─────────────────────────────────────────────────────────┤
│ STAGE BAR: [● QUICK EDIT][MIX VOL][PAN] │ EXPANDED VECTOR LCD [● Z-PLANE][DAHDSR][CORDS][ARP]     │
│ * Cyan (===) = Live · Amber (o) = 0x03  │ Layer: [L1*][L2][L3][L4] · Type: 4P Lowpass (01)        │
│ +--------+--------+--------+--------+   ├─────────────────────────────────────────────────────────┤
│ | A  84* | B  37  | C  04  | D  48  |   │  +12 |                 /\  <-- Q: 37 (Knob B)           │
│ |  /==o\ |  /===\ |  /=..\ |  /==.\ |   │    0 |---------------/    \                             │
│ | Cutoff |  Reso  | EnvAtk | EnvDec |   │  -24 |                     \__ Freq: 84 / 1.8 kHz       │
│ | [hw64] |        |        |        |   │      +--------------------------------------------> Hz  │
│ +--------+--------+--------+--------+   │       20Hz       200Hz      1.8kHz             20kHz    │
│ | E  35  | F  62  | G  19  | H  72  |   ├─────────────────────────────────────────────────────────┤
│ |  /==.\ |  /===. |  /=..\ |  /===. |   │  FILTER ENVELOPE (6-Stage DAHDSR · Live Preview)        │
│ | EnvRel | LFO1Rt | LFO2Rt | EnvSus |   │       /\___                                             │
│ +--------+--------+--------+--------+   │      /     \__________                                  │
│ | I  50  | J  28  | K +14  | L  00  |   │  __/                  \___   D:00 A:04 H:12 D:48 S:72   │
│ |  /==.\ |  /=..\ |  /.=|\ |  /...\ |   ├─────────────────────────────────────────────────────────┤
│ | FX-A   | FX-B   | FiltEv | Glide  |   │  ACTIVE: Knob A -> Cutoff 84 | HW Ghost (0x03): 64      │
│ +--------+--------+--------+--------+   │  Pickup: Turn physical Knob A clockwise to catch 84     │
│ | M  05  | N 100  | O  64  | P 118  |   │                                                         │
│ |  /=..\ |  /==== |  /==|  |  /==== |   │  *Mixer Vol/Pan reuses exact same 4x4 knob coordinates  │
│ | ArpPat | ArpVel |  Pan   | Volume |   │   (Row 1=Ch 01-04 ... Row 4=Ch 13-16)                   │
│ +--------+--------+--------+--------+   │                                                         │
├─────────────────────────────────────────┴─────────────────────────────────────────────────────────┤
│ PHYSICAL 16-TRACK STRIP (Multi MIDI Ch 1–16)                                    [PADS: HIDDEN v]  │
│ [*01 DAW][02 ON][03 ON][04 MUT][05 --][06 --][07 --][08 --][09 --][10 DAW][11][12][13][14][15][16]│
└───────────────────────────────────────────────────────────────────────────────────────────────────┘
```

#### (D) Permanent Universal Utility Screen (Consistent Across Every Synth & Every Main View)

```text
┌───────────────────────────────────────────────────────────────────────────────────────────────────────────────┐
│ [🔒 SYNTH: XL-7 ▾] │ [UI: XL-7 4×4 Twin ▾] │ Ch 01 · Acid Bass 04 • [Cfg: Techno Live] │ [MAIN | ● UTILITY] │●│
├───────────────────────────────────────────────────────────────────────────────────────────────────────────────┤
│  [ Patches ]   [● Configs & Views ]   [ Synths (1!) ]   [ Hub & DAW ]                                         │
├───────────────────────────────────────────────────────┬───────────────────────────────────────────────────────┤
│  NAMED UIs / VIEWS (for E-MU XL-7)       [+ New View] │  SAVED CONFIGS & SNAPSHOTS            [+ Save Current]│
│  ───────────────────────────────────────────────────  │  ───────────────────────────────────────────────────  │
│  ● XL-7 4×4 Wireframe Twin     [Built-in] [Default ★] │  ▶ Techno Live Set          (16-ch + View)  [Recall]  │
│    Universal Signal Flow       [Universal] [Use]      │    Acid Bass Clean Init     (Ch 01 RAM)     [Recall]  │
│    XL-7 16-Ch Mixer            [Built-in]  [Use]      │    Reason Song #4 Snapshot  (DAW RO🔒)      [Clone]   │
│    Live Acid 8-Knob            [Custom]    [Edit][Use]│    1-Way Safe Baseline      (All Params)    [Push]    │
│    XL-7 Classic Teal Canvas    [JS Stage]  [Use]      │                                                       │
│                                                       │  Active Config Diff vs Hardware:  0 bytes changed     │
│  Tip: Views only change screen layout — never sound.  │  Flash Protection: ON (Tier 2B Scratch 496..511 Off)  │
└───────────────────────────────────────────────────────┴───────────────────────────────────────────────────────┘
```

### 3.5 Verified Hardware & Responsive Reality Caveats (Must Honor in Phase 2)

1. **XL-7 Front-Panel `Quick Edit` vs `Mixer` Mode Sync:** Over 5-pin DIN, pressing `Mixer` on the physical XL-7 front panel does **not** emit a dedicated SysEx mode-switch event. Screen mode tabs must be **explicit on screen** and **lazy-inferred** when incoming Mixer CCs (CC 7/10 across channels) vs Quick Edit CCs arrive—never promise telepathic LED mirroring.
2. **XL-7 Quick-Edit Knobs (`A–P`) Are Preset-Relative Offsets — Never Conflate With Deep Layer SysEx:** Physical Quick-Edit knobs emit **7-bit Real-Time Controller CCs** (`0..127`, default `A–P`: `74, 71, 25, 26, 73, 75, 85, 72, 78, 77, 27, 28, 1, 3, 82, 83`), acting as preset-relative modulation offsets routed via the preset's PatchCords and `ctrl1..ctrl16` (*Initial MIDI Controller Amounts*, Edisyn IDs `915..922, 924..927, 967..970`, range `-1..127`). By contrast, deep Layer 1–4 edits use **absolute SysEx parameter IDs** (e.g., `1538` Filter Freq `0..255` **8-bit**, `1539` Filter Q `0..127`, shared across Layers 1–4 and gated by `PRESET_SELECT=897` + `LAYER_SELECT=898`). See **§6.2** for the exact binding and `0x03` ghost-pickup separation contract so Twin knobs never lie or jump across incompatible scales.
3. **5-Column Reflow on `≤1024 px` iPads:** Five simultaneous schematic columns leave only `~195 px/col` on a `1024×768` iPad. Render 5 columns at `≥1280 px` (iMac/laptop), and auto-reflow to `3+2` or 2-stage focused swipe on `≤1024 px` tablets to preserve `≥44 px` touch targets (`SPEC.md` §4.1).
4. **Compact 5–7" Raspberry Pi Screens:** Cannot fit a full `4×4` + Vector LCD + 16-Track Strip at `≥44 px`. Automatically collapse to paged `2×4` banks or offer `"Quick 8 Macros"` (`≥64 px` touch targets).
5. **Single 1-Line Header Rule:** Keep the top Shell chrome strictly 1 row (`42 px` / `38 px`); stage-specific mode switches (`[QUICK EDIT | MIXER]`, `[L1–L4]`) live inside `<main id="sm-stage-root">`.

### 3.6 Locked Blue-Sky Interaction Contracts (Main Screen vs. Diagnostics)

1. **First-Class Custom Control Naming & Outward Name Broadcasting:**
   - Every knob/control label on both `Custom Grid` and `1:1 Hardware Map` supports **inline click-to-rename** (`Enter` or `blur` commits; `Escape` cancels; subtle renamed dot marks labels differing from `defaultLabel`).
   - Renaming pushes onto the Undo stack, persists per patch/view, and emits a **live broadcast record** `{ synthId, paramIndex, label, addr, slot, oscPath, dawTarget, ts }`.
   - The compact **Broadcast Bar** surfaces the latest propagation targets in plain English: **DAW Automation Slot**, **MIDI-CI PE `AllCtrlList` / OSC path**, **External Controller OLED**, and **Secondary Screens**.
2. **Main-Screen Patch Safety Bar:**
   - Promoted directly onto the top of both `Custom Grid` and `1:1 Hardware Map` so sound designers never lose a tweak while performing:
     * Patch selector + dirty indicator (`• Edited` / `Saved`)
     * **`Undo`** (multi-level stack covering parameter gestures, renames, and mutations — 30 steps in `U1`)
     * **`A | B` Compare** (instant flip between two independent working snapshots)
     * **`Mutate ±15%`** (bounded musical randomization that intentionally **skips** attack, release, and level parameters so patches stay playable)
     * **`Save Patch` / `Save Copy`** popover with editable name and mood tag chips (`Acid`, `Warm`, `Bass`, `Pad`, `Lead`, `Analog`, `Airy`, `Z-Plane`)
3. **2nd-Controller MIDI-Learn Pairing (Knobless Racks):**
   - In `Custom Grid` (`MIDI Learn` button) and `Utility → Synths` (binding table + `"Bind 8-Knob Box (CC 16–23)"` helper), users bind external hardware CCs `0–127` to any control slot on knobless racks (`p2000`, `m1000`) or custom views. Bound slots display a compact `CC <n>` badge and follow the same custom name broadcast.
4. **Diagnostics Isolation Rule (Calm Musical Surface):**
   - Raw hex bytes, frame opcodes (`0x53`, `0x03`, `0x04`), `Q2 B/s` wire rates, `Rev #` counters, echo-suppression windows, and TX/RX packet counts are **intentionally moved off the Main instrument surface** into **`Utility → Diagnostics`** so the default screen reads like a calm musical instrument.
   - *(Note: The ASCII diagrams in §3.4 illustrate the underlying protocol telemetry preserved inside `Utility → Diagnostics` and the Hub engine—not required on the main performance bar.)*

---

## 4. UI Architecture Trade-Off Comparison

| Dimension | **Arch 1** *(Full-Page Packages, `SPEC.md` v0.1)* | **Arch 2** *(Utility Shell + JS Stage Cartridges)* | **Arch 3** *(Declarative `*.view.yaml` + Wireframe Engine)* | **LOCKED: Arch 2 + Arch 3 Hybrid** *(Utility Shell + Declarative Views Default + JS Stage Escape Hatch)* |
| :--- | :---: | :---: | :---: | :---: |
| **Utility Duplication** *(Patches, Configs, Switcher, Hub)* | **High** (every skin rebuilds or drops Utility) | **Zero** | **Zero** | **Zero** (built & tested once on iOS 12–15 Safari) |
| **Multi-Synth / Follow Switch Latency** | Slow (full reload + WS drop flash) | **`<16 ms`** (persistent WS) | **`<16 ms`** (persistent WS) | **`<16 ms`** (zero flash on old iPads) |
| **Zero-Code User-Named Views** | Impossible | Impossible (needs JS) | **Native** (YAML + 4-field picker) | **Native** (YAML + 4-field picker; **no mini-Figma**) |
| **Exotic Custom Canvases** *(vintage teal skin, custom visualizers)* | Yes (high per-skin cost) | Yes (clean) | No | **Yes** (`"mode": "stage"` JS cartridge inherits Utility) |
| **Profile Purity (`SPEC.md` §1.2)** | Preserved | Preserved | Preserved | **Preserved** (`.synth.yaml` = HW truth; `*.view.yaml` = logical grids) |
| **Phase 1A MVP Alignment (`Variant A`)** | Throwaway diagnostic page | **Zero throwaway** | Needs view schema early | **Zero throwaway** (Phase 1A = bare Shell + flat HTML stub; Phase 2 plugs Engine into `<main>`) |
| **Community Contribution Friction** | High (full web app + Utility) | Medium (small JS Stage) | **Ultra-low** (30-line YAML) | **Ultra-low** for Views; **Medium** for custom JS Stages |

---

## 5. Declarative Named View Standard (`patchscreen.view/v0.1` — Phase 2 Additive Spec)

Strictly separated from `patchscreen.profile/v0.1`: references **only** canonical `parameters[].id` / `semantic_blocks[].id` and **logical grid coordinates** (zero SysEx bytes, zero pixel coordinates).

### 5.1 Frozen 7-Primitive Wireframe Widget Vocabulary

No arbitrary CSS nesting or freeform X/Y pixel coordinates—one thin engine renders every view via **7 vector primitives** (+ `block_tabs` container):

1. **`part_strip`** — 1–32 multitimbral channel selector with mute & DAW ownership `°` dot (auto-collapses if `multitimbral_parts == 1`).
2. **`knob_grid`** — Responsive `cols × rows` rotary matrix (e.g., `4×4` XL-7 mirror or `4×2` 8-knob deck) with `0x03` amber ghost pickup arc & `0x04` dashed unconfirmed state.
3. **`fader_bank`** — Vertical channel/drawbar mixer strips with DAW `°` badge.
4. **`filter_curve`** — 2D Canvas hairline transfer response curve bound to cutoff/resonance/type.
5. **`env_graph`** — Draggable 4-stage ADSR or 6-stage DAHDSR vector polyline.
6. **`mod_list`** — Sparse active-only PatchCord / modulation matrix rows (`amount != 0` by default + `[+ Add]`).
7. **`control_row`** — Compact enums, toggles, buttons, and numeric steppers.

### 5.2 Anti-Mini-Figma Guardrail (How Views Are Created)

Users do **not** get a drag-and-drop CAD canvas builder in MVP or Phase 2. Custom Named Views are created in exactly two simple ways:
1. **Git-friendly YAML files** (`~/.patchscreen/views/*.view.yaml`) — trivially shareable and AI-authorable.
2. **4-Field Picker Form** inside `Utility → Configs & Views`: **`Name`** → **`Target Synth (or Universal *)`** → **`Template` (`Universal Signal Flow`, `4×4 Grid`, `8-Knob Live Rig`, `16-Ch Mixer`)** → **`Parameter Picker` (searchable checklist)** → **`Save`**.

### 5.3 Concrete Examples

**Built-in Spatial Twin (`~/.patchscreen/views/emu_xl7_4x4_twin.view.yaml`):**
```yaml
schema: patchscreen.view/v0.1
id: builtin.emu_xl7_4x4_twin
name: "XL-7 4×4 Wireframe Twin"        # Printed verbatim: [UI: XL-7 4×4 Wireframe Twin ▾]
description: "Spatial mirror of XL-7 16 knobs + 16-track strip + Z-Plane/DAHDSR vector cards."
targets: ["emu.xl7_command_station", "family:proteus_2000"] # or ["*"] for Universal views
renderer: "wireframe/v0.1"
author: PatchScreen
editable: true                         # User can Duplicate -> Rename -> Edit in Utility

layout:
  style: "wireframe"
  show_part_strip: true                # Auto-collapses if multitimbral_parts == 1
  sections:
    - id: physical_knobs
      title: "16 Real-Time Knobs"
      widget: knob_grid
      grid: { cols: 4, rows: 4 }       # Responsive: 4x4 desktop, paged 2x4 iPad, 2x2 Pi
      show_ghost_arc: true             # Renders 0x03 non-motorized pickup arc
      modes:
        - id: quick_edit
          label: "Quick Edit"
          # Default bindings map physical 7-bit A-P CCs (0..127 preset-relative offsets:
          # CC74, CC71, CC25, CC26, ...). Do NOT mix with absolute 0..255 layer*.filter.cutoff
          # SysEx (ID 1538) unless Local Control = Off + Hub explicit remap!
          params:
            - "quick_edit.knob_a"              # CC 74 (0..127 preset-relative macro)
            - "quick_edit.knob_b"              # CC 71 (0..127 preset-relative macro)
            - "quick_edit.knob_c"              # CC 25 (0..127 preset-relative macro)
            - "quick_edit.knob_d"              # CC 26 (0..127 preset-relative macro)
            # ... slots 5..16 (CCs 73, 75, 85, 72, 78, 77, 27, 28, 1, 3, 82, 83)
        - id: mixer
          label: "Mixer"
          bind_block: "mixer"

    - id: visual_focus
      title: "Live Vector Stage"
      widget: block_tabs
      blocks: ["zplane", "envs", "lfos", "cords", "arp"]
      sparse_active_only: true
```

**User-Created Custom Live Rig (`user.live_acid_8knob`, stored in Hub SQLite `ui_views`):**
```json
{
  "schema": "patchscreen.view/v0.1",
  "id": "user.live_acid_8knob",
  "name": "Live Acid 8-Knob",
  "targets": ["emu.xl7_command_station"],
  "renderer": "wireframe/v0.1",
  "layout": {
    "show_part_strip": false,
    "sections": [
      {
        "id": "rig",
        "title": "Acid Performance",
        "widget": "knob_grid",
        "grid": { "cols": 4, "rows": 2 },
        "params": [
          "layer1.filter.cutoff", "layer1.filter.resonance", "layer1.env_filter.decay", "arp.note",
          "arp.velocity", "layer1.lfo1.rate", "fx.send_a", "multitimbral.channel_enable"
        ]
        # Note: arp.note = P2K ID 1028 (04 08, wire 1..19); arp.pattern is separate ID 1027 (03 08).
        # layer1.filter.cutoff = P2K ID 1538 (02 0C, 0..255 absolute); use quick_edit.knob_a for CC74.
      }
    ]
  }
}
```

---

## 6. Swappable JS Stage Cartridge Contract (`ES2017/safari12`)

Trusted local/bundled custom Stages load via classic `<script src="/uis/<ui_id>/stage.js">` (IIFE/UMD compiled to `ES2017/safari12`, avoiding ES module dynamic-import / Shadow DOM quirks on iOS 12), registering onto `window.PatchScreenStages.register(uiId, factory)` with optional stylesheet scoped strictly under `#sm-stage-root` (Shell uses `.sm-shell-*`).

```ts
// Compiled to ES2017/safari12 — zero WebMIDI, zero SysEx, zero GC per frame
interface StageHost {
  readonly instId: string;
  readonly instSlot: number;
  readonly schema: CompiledInstrumentSchema;             // from GET /v1/instruments/{id}/schema
  readonly activePart: number;                           // 0 = global, 1..32 = channel
  readonly confirmed: boolean;                           // false on 1-way / post-power-cycle (SPEC.md §2.7B)
  readonly dawOwnership: Readonly<Record<number, string>>; // part -> DAW owner (SPEC.md §3.3)
  readonly values: Int32Array;                           // (parts + 1) * denseParamCount (signed + u16_le safe)
  readonly ghosts: Int32Array;                           // 0x03 hw_knob_ghost values (INT32_MIN = none)
  readonly unconfirmed: Uint8Array;                      // 0x04 param_unconfirmed flags (1 = unconfirmed)
  readonly indexToSlot: Uint16Array;                     // sparse param.index -> dense slot (0xFFFF = unused)
  beginGesture(part: number, paramIndex: number): void;
  setParam(part: number, paramIndex: number, rawValue: number): void; // optimistic + throttled 0x01
  endGesture(part: number, paramIndex: number, finalValue: number): void;
  setPart(part: number): void;
  pushSnapshot(part?: number): void;                     // emits snapshot_push (1-way / reconnect recovery)
  openUtility(tab: "patches" | "configs" | "synths" | "hub", context?: object): void;
}

interface StageCartridge {
  mount(container: HTMLElement, host: StageHost, viewConfig?: NamedView): void;
  onDirty(changedSlots: Uint16Array, count: number): void; // invoked inside Shell's rAF loop
  onContextChange(host: StageHost): void;                  // part/preset/synth/confirmed changed
  unmount(): void;
}
```

*Security note:* Local trusted stages enjoy direct zero-copy `Int32Array` access for locked 60 fps on 10-year-old iPads. If installing untrusted community skins from the internet is ever added post-Phase 2, an optional `<iframe sandbox="allow-scripts">` transport forwarding dirty `(slot, value)` tuples via `postMessage` can be layered on cleanly.

### 6.1 Per-Layer Binding Trace (`[L1][L2][L3][L4]`) — Zero `layer` Byte on `0x53`

Because E-MU Proteus 2000 / XL-7 hardware reuses the exact same SysEx parameter IDs across Layers 1–4 (`EmuProteus2000.java:3684–4189`, 163-entry stride — e.g., `1538` `02 0C` Filter Freq `0..255` and `1539` `03 0C` Filter Q `0..127`, gated by `LAYER_SELECT` `898` / `02 07`), **`SPEC.md` §2.1 expands Layers 1–4 into distinct `parameters[]` entries** with explicit CSV `layer_context` (`0..3`, or `-1` global/all) and unique `index: u16`:

| Logical Role | Layer | Canonical `id` | `param_index` (`u16`) | `layer_context` | Wire ID | Range & `0x53` Encoding |
| :--- | :---: | :--- | :---: | :---: | :---: | :--- |
| Filter Freq | L1 | `layer1.filter.cutoff` | `10` | `0` | `1538` (`02 0C`) | `[0, 255]` → `u16_le` |
| Filter Q | L1 | `layer1.filter.resonance` | `11` | `0` | `1539` (`03 0C`) | `[0, 127]` → `u16_le` |
| Filter Freq | L2 | `layer2.filter.cutoff` | `12` | `1` | `1538` (`02 0C`) | `[0, 255]` → `u16_le` |
| Filter Q | L2 | `layer2.filter.resonance` | `13` | `1` | `1539` (`03 0C`) | `[0, 127]` → `u16_le` |
| Filter Freq / Q | L3–L4 | `layer{3,4}.filter.{cutoff,resonance}` | *(unique `u16`)* | `2` / `3` | `1538` / `1539` | `[0, 255]` / `[0, 127]` → `u16_le` |

**Exact Slot Resolution Inside `StageHost` & `Int32Array`:**
1. **UI-local `activeLayer` state (`0..3`):** Pressing `[L1][L2][L3][L4]` inside `"Universal Signal Flow"` (`1. SOURCE` / `2. FILTER` / `3. ENV` / `4. MOD`) or `"XL-7 4×4 Wireframe Twin"` (*Expanded Vector LCD*) updates **only a Stage-local variable `activeLayer`** — zero WebSocket packet is sent on tab tap, and the browser **never** tracks `tx_context`.
2. **Dense-array lookup (zero GC, `O(1)`):** The Stage precomputes a 4-row binding table at `mount()` from `host.schema.parameters` (`role` + `layer_context` → `paramIndex`). Switching `activeLayer` rebinds widgets to the target row's `paramIndex` and reads straight from the flat arrays:
   ```ts
   // Dense slot formula (identical in Phase 1A plain ES2017 Shell and Phase 2 Wireframe Engine)
   const paramIndex = layerBindings[activeLayer][roleKey]; // e.g., activeLayer=1, "cutoff" -> 12
   const denseSlot  = host.indexToSlot[paramIndex];        // 0xFFFF = unused sentinel
   const offset     = host.activePart * denseParamCount + denseSlot;
   const liveValue  = host.values[offset];                 // Int32Array (0..255 for ID 1538)
   const ghostValue = host.ghosts[offset];                 // INT32_MIN = no 0x03 pickup arc
   const unconf     = host.unconfirmed[offset];            // 1 = 0x04 dashed 1-way state
   ```
   - **Example (Part 1, switch `[L1]` → `[L2]`, drag Cutoff to `84`):** Widget resolves `layer2.filter.cutoff` → `paramIndex = 12` → emits standard **12-byte `0x53` frame** `[0x53, 0x01, instSlot, 1, 0x0C, 0x00, 0x54, 0x00, 0x00, 0x00, 0x00, 0x00]` (**zero extra `layer` byte**!).
3. **Atomic `Q2` Context-Prefixed Serialization (Hub Side):** `patchscreen-engine`'s `Q2` serializer looks up `paramIndex = 12` → `layer_context = 1`, checks `tx_context` (lives exclusively inside `Q2`), and **atomically prepends any changed context pair(s)** (`01 01` channel, `01 07` preset, `02 07` layer) into the **same** SysEx `param_edit` packet:
   - First drag frame after switching L1 → L2 (layer changed only): **`K = 2` (`16 B = 5.12 ms`)** — `F0 18 0F 00 55 01 04 02 07 01 00 02 0C 54 00 F7`
   - Next drag frame on L2 (steady-state): **`K = 1` (`12 B = 3.84 ms`)** — `F0 18 0F 00 55 01 02 02 0C 54 00 F7`
   - Full Ch + Preset + Layer switch: **`K = 4` (`24 B = 7.68 ms` max HOL)** — zero round-robin race across concurrent channels/layers!
   - Outbound `0x02` hub deltas carrying `paramIndex = 12` paint **only** the L2 slot even if the UI is currently viewing L1 (`activeLayer = 0`), eliminating stale cross-layer flicker.

### 6.2 XL-7 Quick-Edit Knob `A–P` Offsets vs. Deep Layer 1–4 SysEx (Zero-Lie Ghost Contract)

| Path | Hardware Message & Scale | Scope & Semantics | UI Binding & `0x03` Ghost Arc Rule |
| :--- | :--- | :--- | :--- |
| **Physical Quick-Edit Knobs `A–P`** | **MIDI CC** (3 B = `0.96 ms`, `0..127`, default `A–P`: `74, 71, 25, 26, 73, 75, 85, 72, 78, 77, 27, 28, 1, 3, 82, 83`) | **Preset-relative modulation offset** on the active MIDI channel — routed through the preset's PatchCords and `ctrl1..ctrl16` (*Initial MIDI Controller Amounts*, Edisyn IDs `915..922, 924..927, 967..970`, `-1..127` where `-1` = Off/Current). | Bound to dedicated `quick_edit.knob_{a..p}` (`0..127`) parameters in Twin **Quick Edit** mode and Tier 1 recall. Physical knob turns echo CC values directly onto the **exact same `param_index`**, so `0x03` amber ghost pickup arcs never jump or lie. |
| **Deep Layer 1–4 Edit (Expanded Vector LCD / Signal Flow)** | **E-MU SysEx `param_edit`** (`12–24 B = 3.84–7.68 ms`, e.g., `1538` Filter Freq **`0..255`**, `1539` Filter Q `0..127`) | **Absolute stored parameter value** inside one specific Layer (`layer_context = 0..3`) of the shared Preset Edit Buffer (`PRESET_SELECT = -1`, `897`). | Bound to expanded `layer{1..4}.*` parameters (`index: 10, 11, 12, 13, ...`). **Never cross-compare** a `0..127` CC macro offset against a `0..255` absolute Layer SysEx value in `ghosts[]` or `values[]`! |
| **Optional Hub Remap (`Local Control = Off`)** | Hub intercepts DIN CC `A–P` → emits `layer*.filter.*` SysEx | Opt-in studio preference only (explicitly labeled `[Mapped → L1 Abs]` on the knob card). | When explicitly remapped, the Hub converts the target cleanly and owns the authoritative `0x02`/`0x03` values for the mapped `param_index` — silent automatic conflation is **forbidden**. |

> **Why this matters for `0x03` ghost pickup arcs:** On a preset whose stored Layer 1 Cutoff (`ID 1538`) is `180/255` while Quick-Edit Knob `A` (`CC 74`) sits at `64/127` (neutral offset), binding Knob `A` to `layer1.filter.cutoff` would show a bogus `64 vs 180` ghost jump and send wrong-scale deltas. Keeping `quick_edit.knob_a..p` (`0..127`) strictly separate from `layer{1..4}.*` (`1538`: `0..255`) guarantees 100% honest arcs, honest display readouts (exact `FILTERS_TYPE_1/2/3` Hz table on deep SysEx vs `0..127` / `±offset` on Quick Edit), and zero unexpected jumps during live performance.

### 6.3 Zero-Node Phase 1A Shell vs. Phase 2 `esbuild` Upgrade Seam

- **Phase 1A (`M1A.4`, zero Node / zero Homebrew required):** Checked macOS toolchain has `Apple clang 21.0.0` + `git 2.50.1` — **no Node/npm/Homebrew is installed yet**, and Phase 1A does **not** need them! `ui/shell/index.html`, `store.js`, `tabs/{patches,synths,hub}.js`, and `ui/stage-debug/index.js` ship directly as **plain hand-authored `ES2017` JS/HTML/CSS** (`~500–700 LOC`, zero transpiler, zero `?.`/`??`/`#private`/Flexbox `gap`/`ResizeObserver`). Note: `ES2017` natively supports `Int32Array`, `Uint16Array`, `DataView`, `ArrayBuffer`, `WebSocket`, `async`/`await`, `class`, and `const`/`let` in iOS 12–15 Safari.
- **Exact Upgrade Seam for Phase 2 (`M2.1`):** Phase 1A's plain JS `store.js` exposes the **exact `StageHost` object shape** above (`values: Int32Array`, `ghosts: Int32Array`, `unconfirmed: Uint8Array`, `indexToSlot: Uint16Array`, `beginGesture`/`setParam`/`endGesture`/`setPart`/`pushSnapshot`/`openUtility`). In `M2.1`, adding `ui/package.json` (`esbuild --target=safari12` transpiling **`node_modules`** + **`preact@^10.26.6`** + `@preact/signals` + the **3-line `queueMicrotask` polyfill** loaded *before* bundle boot) drops straight in to compile the 7-primitive Wireframe Engine and Utility enhancements — **zero rewrite** of the `0x53` codec, `Int32Array` store, or `#token=` pairing flow!

---

## 7. Permanent Utility Screen, Hub SQLite Model & Auth Guardrails

### 7.1 Zero-Throwaway Evolution Across All 4 Utility Tabs

| Utility Tab | **Phase 1A: Bare MVP** *(Variant A, Wks 1–3)* | **Phase 1B: DAW Bridge** *(Variant A, ~3–4 Wks Post-1A)* | **Phase 2: Full UI Layer** *(Variant B Layer)* |
| :--- | :--- | :--- | :--- |
| **1. `Patches`** | FTS5 `preset_search` (`query` + `category`), results table, 1-click RAM-only `preset_audition`, local `.syx` / CLI dump note. | Unchanged (zero UI distraction). | Bank/tag/favorite facet chips (`W1`), Setlists, **Set as B** compare, live `Q3` dump trigger + cancelable progress (`W2`). |
| **2. `Configs & Views`** | **Omitted** *(keeps Phase 1A to 3 bare tabs; 1-click `snapshot_push` inline in `Synths` / header).* | Minimal read-only **DAW Recall Snapshot** preview (Tier 1 / 2A / opt-in Tier 2B scratch Flash status & `slot_leases` hits per `project_key`). | Full **Named UIs / Views + Saved Configs**: list/rename/duplicate/set-default, **4-field Picker Form**, user Studio Configs (diff-only `0 B` unchanged; **`daw_recall` entries strictly read-only / clone-only**), JS Stage manager. |
| **3. `Synths`** | Hub instruments list, online/2-way/confirmed badges, read-only `setup_checklist`, MIDI port display, **`soft_thru` mode readout (`auto` / `on` / `off`)**, 1-click `snapshot_push`. | Per-channel `daw_ownership` pills (`Logic Track 3`, `Reason Ext MIDI`) + live `soft_thru: auto` active/suppressed badge (prevents silent pads when DAW closed & double-notes when armed). | Interactive `setup_checklist` persistence (`W3`), **`soft_thru` toggle (`auto`/`on`/`off`)**, Pin/Follow toggle, inline rename, MIDI port/device-ID editor, printable QR stickers. |
| **4. `Hub & DAW`** | Hub version, WS status, live `Q0–Q3` wire meter (`B/s` vs `625 B/s`, `K=1`/`K=8`, `Q3` paused), `"PatchScreen XL-7"` virtual port status (**E-MU `F0 18 0F ... F7` SysEx strip active** + **`soft_thru` state**), `golden_tests[]` badge, `#token=` pairing info. | **DAW Bridge Panel:** connected AUv2/VST3/CLAP instances, active Master Multi-Bridge `project_key`, Tier 1/2A/2B status, **cancelable Tier 2B scratch Flash (`User 496..511`, `~1.72 s/ch` / `~27.5 s` for 16 cold ch @ `150 ms` empirical upload pause w/ ROM-ID-preserving `0A 01` unlock footer) dump progress bar** + `slot_leases` cache hit counter. | Rolling `Q0–Q3` sparklines (`W3`), zero-deploy `ui_bundle_hash` reload prompt, Topology B `patchscreen-agent` status (Phase 3 ready). |

### 7.2 Canonical Unified SQLite DDL (Single Source of Truth — All 6 Tables)

> **Normative Reference:** `IMPLEMENTATION-PLAN.md` and `SPEC.md` defer to this exact DDL for `crates/patchscreen-engine` (`rusqlite` bundled + `fts5`). Run `PRAGMA journal_mode = WAL; PRAGMA foreign_keys = ON;` on connection open. Zero copyrighted factory banks are ever bundled inside `presets`.

| Table | Phase | Purpose |
| :--- | :---: | :--- |
| **`presets`** | **1A** | Master patch library (`raw_blob`, `sha256`, bank/category/tags metadata). |
| **`presets_fts`** | **1A** | FTS5 virtual table + sync triggers for `<5 ms` full-text `preset_search`. |
| **`instrument_prefs`** | **1A → 2** | Per-synth MIDI ports, unicast `sysex_device_id`, `soft_thru` policy, `default_view_id`, checklist state. |
| **`saved_configs`** | **1B → 2** | Named snapshots, Studio Rig Configs, and **immutable** `daw_recall` blobs (`readonly = 1`). |
| **`slot_leases`** | **1B** | Tier 2B SHA-256 scratch Flash cache lease ledger (`User Bank 3`, slots `112..127` = global `User 496..511`). |
| **`ui_views`** | **2** | User-created `patchscreen.view/v0.1` views merged at runtime with `~/.patchscreen/views/*.view.yaml`. |

```sql
PRAGMA journal_mode = WAL;
PRAGMA foreign_keys = ON;

-- 1. presets (Phase 1A): User-dumped or imported presets (ZERO bundled copyrighted factory banks)
CREATE TABLE IF NOT EXISTS presets (
    preset_id       TEXT PRIMARY KEY,
    inst_profile_id TEXT NOT NULL,
    name            TEXT NOT NULL,
    category        TEXT NOT NULL DEFAULT '',
    source_bank     TEXT NOT NULL DEFAULT 'user',
    tags            TEXT NOT NULL DEFAULT '',       -- space- or comma-separated tokens for FTS5
    rom_id          INTEGER,                        -- nullable; e.g., 14 for XL-7 ROM, 0 for User Flash
    raw_blob        BLOB NOT NULL,                  -- raw SysEx / binary preset payload (1,494 B P2K / 1,502 B P2500)
    sha256          TEXT NOT NULL,                  -- lowercase hex SHA-256 of raw_blob
    is_favorite     INTEGER NOT NULL DEFAULT 0 CHECK (is_favorite IN (0, 1)),
    created_at      INTEGER NOT NULL,               -- Unix epoch ms
    updated_at      INTEGER NOT NULL,
    UNIQUE (inst_profile_id, sha256)
);
CREATE INDEX IF NOT EXISTS idx_presets_profile_cat ON presets (inst_profile_id, category);

-- 2. presets_fts (Phase 1A): External-content FTS5 index synced via triggers
CREATE VIRTUAL TABLE IF NOT EXISTS presets_fts USING fts5(
    name,
    category,
    source_bank,
    tags,
    content='presets',
    content_rowid='rowid'
);
CREATE TRIGGER IF NOT EXISTS trg_presets_ai AFTER INSERT ON presets BEGIN
    INSERT INTO presets_fts(rowid, name, category, source_bank, tags)
    VALUES (new.rowid, new.name, new.category, new.source_bank, new.tags);
END;
CREATE TRIGGER IF NOT EXISTS trg_presets_ad AFTER DELETE ON presets BEGIN
    INSERT INTO presets_fts(presets_fts, rowid, name, category, source_bank, tags)
    VALUES ('delete', old.rowid, old.name, old.category, old.source_bank, old.tags);
END;
CREATE TRIGGER IF NOT EXISTS trg_presets_au AFTER UPDATE ON presets BEGIN
    INSERT INTO presets_fts(presets_fts, rowid, name, category, source_bank, tags)
    VALUES ('delete', old.rowid, old.name, old.category, old.source_bank, old.tags);
    INSERT INTO presets_fts(rowid, name, category, source_bank, tags)
    VALUES (new.rowid, new.name, new.category, new.source_bank, new.tags);
END;

-- 3. instrument_prefs (Phase 1A -> 2): Persistent per-instrument hardware & routing preferences
CREATE TABLE IF NOT EXISTS instrument_prefs (
    inst_id            TEXT PRIMARY KEY,
    inst_profile_id    TEXT NOT NULL,
    display_name       TEXT NOT NULL,
    midi_in_port       TEXT,
    midi_out_port      TEXT,
    sysex_device_id    INTEGER NOT NULL DEFAULT 0
                       CHECK (sysex_device_id BETWEEN 0 AND 126),  -- 0x7F broadcast FORBIDDEN!
    packet_delay_ms    INTEGER NOT NULL DEFAULT 0 CHECK (packet_delay_ms >= 0),
    soft_thru          TEXT NOT NULL DEFAULT 'auto'
                       CHECK (soft_thru IN ('auto', 'on', 'off')), -- Virtual port Thru policy
    tier2b_enabled     INTEGER NOT NULL DEFAULT 0 CHECK (tier2b_enabled IN (0, 1)),
    default_view_id    TEXT,                                       -- Phase 2: Named View / JS Stage ID
    checklist_ack_json TEXT NOT NULL DEFAULT '{}',                 -- Phase 2: W3 checklist state
    updated_at         INTEGER NOT NULL
);

-- 4. saved_configs (Phase 1B -> 2): Snapshots, Rig Configs & strictly immutable DAW Recall blobs
CREATE TABLE IF NOT EXISTS saved_configs (
    config_id         TEXT PRIMARY KEY,
    name              TEXT NOT NULL,
    kind              TEXT NOT NULL CHECK (kind IN ('daw_recall', 'snapshot', 'rig_config')),
    owner_project_key TEXT,                         -- required & non-null when kind = 'daw_recall'
    readonly          INTEGER NOT NULL DEFAULT 0 CHECK (readonly IN (0, 1)),
    inst_id           TEXT NOT NULL,
    part_scope        TEXT NOT NULL DEFAULT 'all',  -- 'all' or '1'..'32'
    view_id           TEXT,                         -- optional Phase 2 Named View (for rig_config)
    state_json        TEXT NOT NULL,                -- canonical tier1/2a/2b snapshot JSON
    notes             TEXT NOT NULL DEFAULT '',
    updated_at        INTEGER NOT NULL,
    -- Hard DB-level guardrail: DAW-owned recall blobs are strictly immutable (inspect/clone only)
    CHECK (kind != 'daw_recall' OR (owner_project_key IS NOT NULL AND readonly = 1))
);
CREATE INDEX IF NOT EXISTS idx_saved_configs_inst_kind ON saved_configs (inst_id, kind);
CREATE INDEX IF NOT EXISTS idx_saved_configs_project   ON saved_configs (owner_project_key);

-- 5. slot_leases (Phase 1B): Tier 2B SHA-256 scratch Flash lease ledger (XL-7 User 496..511)
CREATE TABLE IF NOT EXISTS slot_leases (
    inst_id           TEXT NOT NULL,
    slot_index        INTEGER NOT NULL,             -- 0..15 relative index within scratch_user_slots
    global_index      INTEGER NOT NULL,             -- e.g., 496..511 on XL-7 (User Bank 3, 112..127)
    bank_cc0          INTEGER NOT NULL DEFAULT 0,
    bank_cc32         INTEGER NOT NULL DEFAULT 3,
    slot_num          INTEGER NOT NULL,             -- program number within bank (112..127)
    blob_sha256       TEXT NOT NULL,                -- SHA-256 of uploaded preset payload (cache hit key)
    owner_project_key TEXT,                         -- last DAW project owning this lease
    part              INTEGER,                      -- last target MIDI part (1..16)
    rom_id            INTEGER NOT NULL DEFAULT 0,   -- restored via 0A 01 unlock footer (0 = User Flash)
    write_count       INTEGER NOT NULL DEFAULT 0,   -- cumulative Flash write counter (wear visibility)
    written_at        INTEGER NOT NULL,             -- Unix epoch ms of last Flash write
    last_used_at      INTEGER NOT NULL,             -- LRU eviction timestamp for cold misses
    PRIMARY KEY (inst_id, slot_index)
);
CREATE INDEX IF NOT EXISTS idx_slot_leases_sha256 ON slot_leases (inst_id, blob_sha256);

-- 6. ui_views (Phase 2): User-created Named Views merged with ~/.patchscreen/views/*.view.yaml
CREATE TABLE IF NOT EXISTS ui_views (
    view_id      TEXT PRIMARY KEY,
    name         TEXT NOT NULL,
    targets_json TEXT NOT NULL,                     -- JSON array: ["emu.xl7_command_station"] or ["*"]
    view_json    TEXT NOT NULL,                     -- serialized patchscreen.view/v0.1 document
    is_builtin   INTEGER NOT NULL DEFAULT 0 CHECK (is_builtin IN (0, 1)),
    updated_at   INTEGER NOT NULL
);
```

### 7.3 Additive Phase 2 Endpoints & Auth Invariant

- `GET /v1/views?inst_id=...` · `POST /v1/views` · `PATCH /v1/views/{view_id}` · `DELETE /v1/views/{view_id}`
- `GET /v1/configs?inst_id=...` · `POST /v1/configs` · `DELETE /v1/configs/{config_id}` · WS `config_apply { inst_id, config_id, apply_view?: bool }` *(Hub MUST reject `PATCH`/`DELETE` on `saved_configs` where `readonly = 1` / `kind = 'daw_recall'` with HTTP `403`/`409`.)*
- **Auth Invariant (Already Normative in `SPEC.md` §3.1):** Every mutating HTTP endpoint and WS write enforces `Host`/`Origin` allowlist + constant-time bearer token (`~/.patchscreen/hub.token` `0600` for loopback CLI/DAW Bridge; **`#token=` URL fragment only** for LAN/local screens—never `?token=` query parameters; WS `4401` timeout `5 s`).

---

## 8. Calm Musical Surface, 4 Themeable Visual Worlds & `ES2017/safari12` Spec

The main instrument surface replaces dense protocol readouts with a **calm musical aesthetic** powered by **CSS custom properties** (`ui/shell/tokens.css`), giving users **4 zero-glow, zero-neon visual worlds** selectable live from the Shell header without reloading the WebSocket or losing state:

| Theme ID | Display Name | Surface Mood & Key Cues | `bg` / `deck` / `well` | `ink` / `muted` | `accent` / `sync` / `ghost` |
| :--- | :--- | :--- | :--- | :--- | :--- |
| **`braun`** | **Braun Studio** | Warm matte Dieter Rams studio plates, crisp dark typography, zero sheen | `#F3F1EC` / `#EAE6DE` / `#E2DDD3` | `#1C1B18` / `#5F5950` | `#D94E28` / `#2F6F5E` / `#8C6D46` |
| **`swiss`** | **Swiss Blueprint** | Stark dark drafting table, `1 px` hairline cells, precision amber index | `#111214` / `#181A1E` / `#131519` | `#F4F3EF` / `#939AA7` | `#F0A500` / `#52C48A` / `#C98B4A` |
| **`console`** | **Console Scribble-Strip** | Mixing-desk strip layout with dedicated **OLED scribble-strip well** (`#F2B84B`) above each knob | `#16191D` / `#1F242B` / `#0D1014` | `#E8EDF2` / `#94A0B0` | `#4E9AF1` / `#4CC38A` / `#E05A47` |
| **`fluid`** | **Fluid Play Canvas** | Soft rounded tactile dark canvas, coral/teal role arcs, live mod range arcs | `#141316` / `#1D1C21` / `#16151A` | `#FAF8F5` / `#A29DAA` | `#E86F51` / `#70C1B3` / `#F2B84B` |

*(Full CSS custom-property table, including `--sm-mod`, `--sm-space`, `--sm-line`, `--sm-radius`, and `--sm-oled`, is specified in [ui-component-plan.md](ui-component-plan.md) §4. Zero neon glow, zero purple gradients, zero external CDN fonts.)*

- **Color = Musical Role / State, Never Decoration:** Cyan/blue/coral/amber tokens map cleanly to semantic roles (`tone`, `mod`, `space`), sync/save health, and subtle non-motorized pickup dots — raw `0x03`/`0x04`/`Q2 B/s`/`Rev #` readouts live in `Utility → Diagnostics`.
- **Typography & Accessibility:** System UI sans + system monospace with `font-variant-numeric: tabular-nums` (`0 KB` font payload, 100% air-gapped studio LAN), **minimum `12 px` readable labels**, and **minimum `44 px` touch targets** on interactive controls.
- **Bundle & Runtime Budget:**
  - **Zero-Node Scaffold (`M1A.4` / `U1`):** Plain hand-authored **`ES2017` JS/HTML/CSS** (`ui/shell/`, `ui/components/`, `ui/stages/` — **zero Node/npm/Homebrew/build step**).
  - **Optional Phase 2 Bundle (`M2.1+`):** `~40 KB` gzipped core only if introducing `preact@^10.26.6` + `@preact/signals` + 3-line `queueMicrotask` polyfill + **`esbuild --target=safari12`** transpiling `node_modules`.
- **60 fps Zero-GC & Safari 12 Rules (iPad Air 1/2 & Old Intel iMac Proof):**
  - Classic IIFEs registering on `window.PatchScreen` (no ES module `import`/`export`), zero `?.`, zero `??`, zero `#private` fields, zero `ResizeObserver`.
  - Flat `Int32Array` store sized to `(multitimbral_parts + 1) * denseParamCount` + `Uint16Array` sparse-index LUT (`0xFFFF` sentinel).
  - Pre-allocated 12-byte `ArrayBuffer` outbound `0x01` frame (`SPEC.md` §3.4), throttled `30–60 Hz` with guaranteed JSON `gesture_end`.
  - Direct SVG curve updates inside `onDragValue` + dirty-flag shared `rAF` paint loop (`≈0%` idle CPU when untouched).
  - `150–250 ms` per-parameter echo suppression + soft ease-out reconciliation.
  - Touch+Mouse dual-event fallback (`touch-action: none`, `{ passive: false }` `touchmove`, mandatory `touchcancel` cleanup), vertical drag coarse + `Shift` or `>40 px` horizontal slide = `4×` fine detent, double-click/tap reset to saved value; **zero** Flexbox `gap` and **zero** CSS `:where()`.

---

## 9. Zero-Throwaway Engineering Plan (Phase 1A → Phase 1B → Phase 2)

| Phase | Frontend Budget | Exact Deliverables | Explicitly **NOT** Built Yet |
| :--- | :---: | :--- | :--- |
| **Phase 1A** *(Variant A · Wks 1–3)* | **≤2–3 days** (`~500–700 LOC`, `~20 KB` gz, **plain `ES2017` JS/HTML/CSS — zero Node/Homebrew!**) | • Permanent **Utility Shell skeleton** (`ui/shell/index.html`) + 1-line `42 px` Identity Header + `<main id="sm-stage-root">`<br>• Persistent WS client + `Int32Array` / `Uint16Array` store (`StageHost` shape) + `0x53` 12-byte codec + `150–250 ms` echo suppression + `#token=` pairing<br>• **3 bare HTML Utility tabs:** `Patches`, `Synths` (incl. `soft_thru`), `Hub & DAW` (incl. SysEx strip & `soft_thru`)<br>• **`~150 LOC` flat HTML diagnostic stub** (`<input type="range">` / `<select>` grouped by `semantic_blocks[]`) | ❌ No Node/npm/`esbuild` build step<br>❌ No `patchscreen.view/v0.1` engine or `ui_views` table<br>❌ No Canvas curves or rotary knobs<br>❌ No XL-7 `4×4` Twin<br>❌ No `Configs & Views` tab or JS Stage loader |
| **Phase 1B** *(Variant A · ~3–4 Wks Post-1A)* | **`+~120 LOC`** (existing tabs only) | • `Hub & DAW`: connected Bridges, `project_key`, Tier 1/2A/2B status, `slot_leases` hits, cancelable Tier 2B scratch Flash (`User 496..511`, `~1.72 s/ch` / `~27.5 s` for 16 cold ch @ `150 ms` pause w/ ROM-ID-preserving `0A 01` unlock footer) progress bar<br>• `Synths`: per-channel `daw_ownership` pills, `soft_thru: auto` live state + read-only `daw_recall` inspection | ❌ Still **zero** Phase 2 visual UI work (95%+ focus stays on Rust `nih-plug` + `clap-wrapper-rs 0.18.0` AUv2/VST3/CLAP, `auval`, Logic/Reason) |
| **Phase 2** *(Variant B Layer · Post-1B)* | **`+~1,200–1,800 LOC`** (plugs straight into `#sm-stage-root`) | • `ui/package.json`: `esbuild --target=safari12` (transpiling `node_modules`) + `preact@^10.26.6` + `@preact/signals` + 3-line `queueMicrotask` polyfill<br>• Declarative Wireframe Engine (`patchscreen.view/v0.1`, 7 frozen primitives)<br>• **4 built-in Named Views:** `"Universal Signal Flow"`, `"XL-7 4×4 Wireframe Twin"`, `"XL-7 16-Ch Mixer"`, `"Quick 8 Macros"`<br>• `Configs & Views` tab + `[UI: <Name> ▾]` switcher + 4-field Picker Form (`daw_recall` strictly read-only)<br>• Optional JS Stage Cartridge loader (`patchscreen.ui/v0.2` `"mode": "stage"`) + `W1–W3` Utility polish + QR stickers | ❌ No mini-Figma drag-and-drop IDE<br>❌ No photorealistic/raster skeuomorphic skins<br>❌ No WebMIDI/WebUSB/WebGPU/`SharedArrayBuffer` |

> See [ui-component-plan.md](ui-component-plan.md) §6 for the granular **`U1 → U2 → U3 → U4`** UI implementation checklist (Zero-Node Scaffold & Mock Mode → Hub `:48100` Live Binding → DAW/MIDI-CI/OSC Name Broadcast → 2nd-Controller MIDI-Learn & Community Hardware Maps) mapped cleanly onto `M1A.4 → M2` in [IMPLEMENTATION-PLAN.md](IMPLEMENTATION-PLAN.md).

---

## 10. Non-Breaking `SPEC.md` Evolution Path *(Deferred to Phase 2)*

**Zero breaking changes to [SPEC.md](SPEC.md) are required to start Phase 1A.** *(Note: `SPEC.md` §3.1 is **already hardened** with `Host`/`Origin` allowlists, `~/.patchscreen/hub.token` `0600`, constant-time bearer auth, `4401` WS timeout, and `#token=` fragment-only pairing — no auth rework remains!)* When Phase 2 begins, `SPEC.md` evolves cleanly with 100% backward compatibility:

1. **`patchscreen.profile/v0.1`:** **Zero breaking changes** (remains 100% hardware truth, zero pixels; `param_table_csv` already includes `layer_context`, `emu_ones_comp_7f_skip` uses the 7-bit arithmetic sum, and `unlock_footer` restores per-channel `0A 01` ROM/User bank ID). Optionally add `P1` (`oscillator`/`operator`/`amp_voice`) and `P3` (`scope`/`layers`/`grid`) block metadata in `v0.2` so `"Universal Signal Flow"` requires zero heuristic inference.
2. **`patchscreen.ui/v0.1` → `v0.2`:** Add one optional field in `ui.manifest.json`: `"mode": "stage" | "standalone"` (defaults to `"standalone"`). When `"stage"`, `"entry"` points to `stage.js` implementing `StageCartridge` against `StageHost`.
3. **New Optional Spec `patchscreen.view/v0.1`:** Standardizes the declarative logical-grid Named Views schema (7 frozen primitives, YAML/JSON) and references **§7.2** of this doc as the canonical 6-table SQLite DDL.
