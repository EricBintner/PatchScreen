# Hardware Control Design System, AI-Authoring Pipeline & Visual Panel Editor — Product Roadmap

> **Status:** **Part 1 (`P1–P3`) & Part 2 (`P4–P5`) Implemented & Verified on `HEAD`** (`d09b8a8`: `79/79` Rust tests, `1,134/1,134` `smoke-jsc.js`, `3 CSS + 20 JS` scripts, UX Lock-In shipped; see [TODO.md](../TODO.md) for active hardware/DAW gates `R1–R4` and post-MVP `C1–C3` controller mode)  
> **Date:** December 2026  
> **Companion Docs:** [README.md](../README.md) · [TODO.md](../TODO.md) · [SYNTHS.md](../SYNTHS.md) · [PLAN.md](PLAN.md) · [SPEC.md](SPEC.md) · [DEDICATED-CONTROLLER-PROGRAMMER-INVESTIGATION.md](DEDICATED-CONTROLLER-PROGRAMMER-INVESTIGATION.md) · [CONTRIBUTING_PROFILES.md](CONTRIBUTING_PROFILES.md) · [ui-architecture-and-concepts-plan.md](ui-architecture-and-concepts-plan.md) · [ui-component-plan.md](ui-component-plan.md) · [feature-roadmap-and-ux-curation.md](feature-roadmap-and-ux-curation.md) · [marketing-site-plan.md](marketing-site-plan.md) · [ADVERSARIAL-REVIEW.md](ADVERSARIAL-REVIEW.md)

---

## Executive Summary

PatchScreen's next major product upgrade reframes the platform from *"a fixed set of synth editors we hand-build one by one"* into **"an open Hardware Control Design System built so an AI agent—or a human polishing its output—can accurately reconstruct any synthesizer's front panel and push it to GitHub."**

This upgrade intentionally splits into **two tightly coupled parts** built on one shared declarative schema (`patchscreen.panel/v1`):

- **Part 1 — Essential Core & Flagship Marketing Wedge (Ship First, Advertise Immediately):**
  1. **Official Hardware Control Design System:** Safari-12-safe, zero-Node `ES2017` SVG/HTML replicas of real physical synth controls (`knob`, `fader`, `selector`, `toggle`, `button`, `display`, `wheel`, plus silkscreen framing primitives) across all 3 locked visual skins (`hardware`, `metal`, `vector`).
  2. **Declarative Panel Blueprint Engine (`patchscreen.panel/v1`):** One universal renderer (`ui/stages/panel-renderer.js`) that paints *any* synthesizer's physical layout from a clean YAML file (`panels/<mfr>_<model>.panel.yaml`) with zero custom JavaScript or CSS per synth.
  3. **`AGENTS.md` AI-Authoring Pipeline & Automated Validators:** Step-by-step, agent-ready instructions, component cheat sheets, clean-room legal guardrails, CLI/browser validators (`patchscreen panel test`), and GitHub PR automation—built for **both AI-noobs (zero terminal/Git) and tech-geeks (Claude Code, Cursor, Codex, Antigravity)**.
- **Part 2 — Built-In Visual Hardware Panel Editor (`Edit` Mode, Roadmapped Major Upgrade):**
  - An unobtrusive **`Edit`** button directly inside the Hardware View that flips the live faceplate into a structured **rack-grid visual layout editor**. Humans tweak what the AI built (the **90/10 loop**), adjust ergonomics, optionally align against a local memory-only reference photo, and export deterministic `.panel.yaml` right back to GitHub.

> **Core Thesis:** Traditional synth editors die on the *content wall*—there are 500+ beloved classic synths, and hand-crafting a faithful UI for each takes weeks. By treating **AI agents as primary faceplate authors** and **humans as creative polishers**, PatchScreen turns its small early-alpha synth roster from a weakness into its sharpest competitive differentiator.

---

## §1. Strategic Thesis — Why "AI as Primary Builder" Unlocks Vintage Synth Hardware

### 1.1 The Historical Scaling Wall of Hardware Synth Editors

Every generation of hardware synth editor/librarian has hit the same structural bottleneck:

| Legacy / Current Approach | Examples | How New Synths Are Added | Why It Hits a Wall |
| :--- | :--- | :--- | :--- |
| **Hand-coded vendor/community drivers** | *SoundDiver*, *Midi Quest*, *Edisyn* | Specialist writes Java/C++/Lua UI + SysEx code per synth | Slow, high maintenance, and often yields dense generic tables instead of spatial replicas of the physical instrument. |
| **Bespoke visual canvas builders** | *Ctrlr*, *TouchOSC*, *Open Stage Control* | Individual users drag pixel-locked widgets + glue scripts | Brittle across screen sizes (desktop vs. iPad vs. old laptop), inconsistent visual quality, hard to share cleanly in git, easy to introduce bugs. |
| **Curated commercial catalog** | *Patch Base* | Small company hand-authors every panel and MIDI engine | High quality and cohesive feel—but slow roster expansion; if your synth isn't supported yet, you simply have to wait. |
| **PatchScreen (This Upgrade)** | **Design System + `AGENTS.md` + `Edit` Mode** | **AI agent composes official Design System primitives into pure declarative YAML; human optionally polishes in-app** | **Scales to hundreds of synths with cohesive aesthetics, zero custom JS/CSS per synth, responsive layouts, and clean git diffs.** |

### 1.2 The 2026+ Breakthrough: Flipping the Primary Author

For the first time, mainstream AI assistants (Claude, Claude Code, Codex, Cursor, ChatGPT, Gemini CLI) can reliably:
1. Read a synth's public MIDI Implementation Chart or user manual control layout.
2. Inspect structured documentation (`AGENTS.md`) and a closed JSON Schema (`schemas/patchscreen.panel.v1.schema.json`).
3. Map dozens or hundreds of parameters cleanly onto **exact pre-built hardware control components** without inventing broken CSS, brittle SVG math, or incompatible JavaScript.
4. Run deterministic CLI validators (`patchscreen profile test`, `patchscreen panel test`), fix their own errors, and open a clean GitHub Pull Request.

The catch—and the exact reason most "ask AI to build a UI" projects produce slop—is **unconstrained generation**. If you tell an AI *"build a Korg MS2000 UI in HTML/JS,"* it will generate inconsistent aesthetics, break Safari 12 compatibility, miss `44px` touch targets, invent fake MIDI bytes, or duplicate the app shell.

**PatchScreen eliminates all of those failure modes** by constraining AI agents to:
- **One official Design System** (hand-crafted, touch-tested, Safari-12-safe components in `ui/components/`),
- **One closed YAML schema** (`panels/*.panel.yaml` for layout, `profiles/*.synth.yaml` for MIDI truth),
- **One deterministic instruction file** (`AGENTS.md` at the repo root), and
- **Hard automated gates** (`patchscreen profile test`, `patchscreen panel test`, `jsc ui/tests/smoke-jsc.js`).

### 1.3 Serving "AI-Noobs and Tech-Geeks Alike"

Instead of choosing between a developer-only CLI tool and a watered-down consumer app, the workflow naturally serves **both ends of the spectrum**:

- **For AI-Noobs:** *"Your Korg MS2000 isn't supported yet? Click 'Copy AI Prompt,' paste it into Claude with the manual pages, preview the faceplate right in your browser, and submit it. Zero coding, zero terminal required."*
- **For Tech-Geeks & Studio Engineers:** *"Clone the repo, tell Claude Code / Cursor 'build the Korg MS2000 following AGENTS.md,' validate golden SysEx vectors and grid collisions locally, tweak any knob spacing visually in Edit Mode, and push a clean declarative YAML PR."*

### 1.4 Two-Part Split Summary & The "90/10 Loop"

| Dimension | **Part 1 — Essential Core (Advertise Now)** | **Part 2 — Roadmapped Major Upgrade (`Edit` Mode)** |
| :--- | :--- | :--- |
| **Core Deliverables** | Official Hardware Control Design System + `patchscreen.panel/v1` Universal Renderer + Upgraded `/showcase/` Workbench & Sandbox + `AGENTS.md` / `CLAUDE.md` + `patchscreen panel test` + GitHub Actions PR CI | In-place `Edit` toggle inside Hardware View + Rack-Grid Inspector Drawer + Drag/Nudge reordering + Copy-on-Edit persistence (`ui_views`) + Clean `.panel.yaml` Export + Local Reference Photo Trace Overlay |
| **Primary User** | **AI agents** (directed by AI-noobs or tech-geeks) | **Humans** polishing AI output or tailoring studio ergonomics |
| **Role in the Workflow** | **The 90%:** Manual parsing, MIDI parameter mapping, full module scaffolding, initial faceplate layout, validation | **The 10%:** Micro-adjusting spatial grouping, changing knob styles/colors, hiding unused sections (e.g., Vocoder), exporting clean YAML back to git |
| **Dependency** | Prerequisite: Gate `R0` (`smoke-jsc.js` + MIDI routing hygiene) | Depends **directly** on Part 1's `patchscreen.panel/v1` schema and universal `panel-renderer.js` |
| **Marketing Status** | **Headline feature** across `README.md`, `SYNTHS.md`, and `patchscreen.com` | **Public roadmap item** ("Visual Panel Tweaking coming next") |
| **Risk if Skipped** | PatchScreen stays bottlenecked on manual synth-by-synth authoring | AI-generated layouts feel slightly off and require hand-editing YAML coordinates to polish |

**Why they are multiplicative, not redundant:** Both Part 1 and Part 2 read and write the **exact same `patchscreen.panel/v1` schema**. Building Part 1 first gives immediate community velocity *and* guarantees that Part 2 never becomes a bespoke rewrite or a second incompatible file format.

---

## §2. Architectural Decision Record (ADR) — Evolving `patchscreen.view/v0.1` & Reconciling "Anti-Mini-Figma"

Before adding new files or expanding UI primitives, this ADR explicitly reconciles this upgrade with PatchScreen's existing locked architecture invariants in [SPEC.md](SPEC.md), [ui-architecture-and-concepts-plan.md](ui-architecture-and-concepts-plan.md), [feature-roadmap-and-ux-curation.md](feature-roadmap-and-ux-curation.md), and [TODO.md](../TODO.md).

### 2.1 Invariants That Remain 100% Intact

1. **Strict Separation of Hardware Truth vs. Visual Layout:**
   - `profiles/<mfr>_<model>.synth.yaml` = MIDI CCs, NRPNs, SysEx codecs, checksums, parameter ranges, `enum_values`, and golden tests (**zero** layout/pixel/color fields).
   - `panels/<mfr>_<model>.panel.yaml` = Front-panel layout, control types, styles, section framing, and silkscreen labels referencing canonical `param` IDs only (**zero** MIDI bytes, **zero** SysEx, **zero** checksums).
2. **Zero-Node `ES2017` / Safari-12-Safe Runtime (`ui/`):**
   - Classic IIFEs attached to `window.PatchScreen`. No bundler, no `npm` build step required to run the app, no ES module `import`/`export`, no optional chaining (`?.`), no nullish coalescing (`??`), no `#private` fields, no `ResizeObserver`, no `:where()`, no Flexbox `gap`.
   - *CSS Grid Note:* CSS Grid Level 1 (`display: grid`, `grid-template-columns`, `grid-column: span N`, and `grid-gap`) **is natively supported in Safari 10.1+ / Safari 12**—giving us clean structured rack-grid geometry with zero Flexbox-`gap` breakage.
3. **Zero Custom JS/CSS in Synth Contributor PRs:**
   - Community and AI-generated synth PRs touch only `profiles/` and `panels/`. They **never** inject JavaScript, `<style>` blocks, raw HTML, or external image URLs. This eliminates XSS vectors, Safari-12 regressions, and ongoing maintainer JS debt.
4. **Strict Clean-Room Legal Hygiene:**
   - No factory ROM waveforms, firmware binaries, copyrighted preset banks, copyrighted PDF manuals, or raster faceplate scans are ever committed to git.
5. **Calm Play Mode Surface (6 Anti-Clutter Laws):**
   - In normal performance/editing Play Mode, **zero** editor chrome (no snap grids, no selection handles, no inspector sidebars, no resize corners) is visible—only a quiet **`Edit`** button (or view-menu entry) on the Hardware stage.

### 2.2 What Deliberately Evolves

| Previous Plan / Doc | Old Constraint | New Evolved Decision | Rationale |
| :--- | :--- | :--- | :--- |
| [ui-architecture-and-concepts-plan.md](ui-architecture-and-concepts-plan.md) §5.1 | `patchscreen.view/v0.1` with 7 minimal wireframe primitives | **Promote to `patchscreen.panel/v1`** — richer, still-closed **Hardware Control Design System** (knobs, faders, selectors, toggles, buttons, displays, wheels, silkscreen framing) | Real synths like the Korg MS2000, Juno-106, or Prophet Rev2 need authentic control silhouettes (bat switches, LED-cycle waveform selectors, mini knobs, 2-line LCDs, step keys), not just plain uniform knob grids. |
| [ui/stages/xl7-hardware-map.js](../ui/stages/xl7-hardware-map.js) | One-off hand-coded JS stage per hardware synth | **Universal `ui/stages/panel-renderer.js`** rendering *any* `*.panel.yaml` (XL-7 becomes a flagship blueprint `panels/emu_xl7.panel.yaml`) | Hand-coding a JS file per synth doesn't scale; one universal renderer unlocks every AI-authored and community-authored faceplate automatically. |
| [ui-architecture-and-concepts-plan.md](ui-architecture-and-concepts-plan.md) §5.2 | *"Anti-Mini-Figma Guardrail"* (no drag-and-drop canvas builder at all) | **Refined to "No Freeform Pixel Canvas — Structured Rack-Grid Visual Editing Only" (Part 2)** | Musicians *need* to nudge, re-group, and swap controls visually to polish AI output. Constraining Part 2 to **snapped rack-grid cells** (never arbitrary X/Y pixels) keeps the UX calm, responsive on iPads/Pis, and clean in git diffs while eliminating "mini-Figma" bloat. |
| [ui/shell/store.js](../ui/shell/store.js) | Temporary 16-slot `new Array(16)` control ceiling | **Schema-driven unbounded binding** (matches Gate `R3` invariant in [TODO.md](../TODO.md)) | Full hardware panels like E-MU XL-7 (736 params) or Korg MS2000 (~100+ params) must bind directly to any parameter ID in `/v1/instruments/{id}/schema`. |

### 2.3 End-to-End Architecture Flow

```mermaid
flowchart TD
    subgraph AUTHOR["Authoring Layer (Part 1: AI-First)"]
        USER["Musician (AI-Noob or Tech-Geek)"]
        AGENT["AI Agent (Claude / Codex / Cursor / ChatGPT)"]
        GUIDE["AGENTS.md + CLAUDE.md + Component Cheat Sheet"]
        MANUAL["Synth Manual / MIDI Chart / Reference Photo (Local Only)"]
        USER -->|"Asks to build Korg MS2000"| AGENT
        MANUAL -.->|"User supplies locally"| AGENT
        GUIDE --> AGENT
    end

    subgraph REPO["Declarative Repo Artifacts (Zero Custom JS/CSS)"]
        PROF["profiles/korg_ms2000.synth.yaml<br/>(MIDI/SysEx Truth + Golden Tests)"]
        PANEL["panels/korg_ms2000.panel.yaml<br/>(Layout Blueprint — param IDs only)"]
        SCHEMA["schemas/patchscreen.panel.v1.schema.json"]
        AGENT --> PROF
        AGENT --> PANEL
        SCHEMA --> AGENT
    end

    subgraph GATES["Automated Validation & CI"]
        CLI1["patchscreen profile test"]
        CLI2["patchscreen panel test<br/>(Schema + Param Ref + Grid + Hygiene)"]
        JSC["jsc ui/tests/smoke-jsc.js<br/>(Safari-12 ES2017 Gate)"]
        PROF --> CLI1
        PANEL --> CLI2
        PROF --> CLI2
        JSC --> CI["GitHub Actions PR Check"]
        CLI1 --> CI
        CLI2 --> CI
    end

    subgraph RUNTIME["PatchScreen Runtime (Zero-Node ES2017)"]
        HUB["patchscreen-hub (:48100)<br/>GET/PUT /v1/instruments/{id}/panels<br/>SQLite ui_views (User Forks)"]
        RENDER["ui/stages/panel-renderer.js<br/>(Universal Play Mode + Part 2 Edit Mode)"]
        DS["ui/components/*<br/>Official Hardware Control Design System<br/>(3 Skins: hardware | metal | vector)"]
        EXPORT["Export Deterministic .panel.yaml"]
        PROF --> HUB
        PANEL --> HUB
        HUB --> RENDER
        DS --> RENDER
        RENDER -->|"Part 2: User clicks Edit"| EXPORT
        EXPORT -.->|"90/10 Loop → PR"| PANEL
    end
```

---

## §3. Part 1 Deep Dive — The Official Hardware Control Design System

### 3.1 Existing Inventory Audit (`ui/`)

PatchScreen already has a clean, Safari-12-safe foundation we will extend—**not** throw away:

| Existing File | Current Capability | Gap for Full Hardware Replicas |
| :--- | :--- | :--- |
| [ui/shell/tokens.css](../ui/shell/tokens.css) | 3 locked visual skins (`hardware`, `metal`, `vector`) as CSS custom properties (`--sm-chassis`, `--sm-panel`, `--sm-lcd-*`, `--sm-knob-*`, `--sm-silk`, `--sm-led-off`, bevels) | Add tokens for switch metal/bat, fader slot/groove, illuminated step-key LEDs (amber/red/green/off), silkscreen header inversion, and subtle Edit Mode snap-grid guides. |
| [ui/components/knob.js](../ui/components/knob.js) | Polished SVG rotary knob, mod-range arc, `0x03` ghost pickup arc, inline click-to-rename, MIDI-Learn ring, mouse+touch vertical drag (`Shift`/horizontal `4×` fine), double-click revert, ARIA `role="slider"` | Add `style` variants (`skirted`, `pointer`, `miniknob`, `encoder`) and `mode` variants (`unipolar`, `bipolar` center-detent, `stepped` discrete ticks with radial labels/icons). |
| [ui/components/curves.js](../ui/components/curves.js) | Live SVG resonant Filter transfer curve + ADSR Envelope polyline across all 3 skins | Expose clean spec-driven wrappers (`curve_filter`, `curve_env`) plus optional DAHDSR support and compact grid sizing. |
| [ui/components/mod-matrix.js](../ui/components/mod-matrix.js) | Sparse active-only modulation / PatchCord readout rows (`grid` and `compact`) | Bind dynamically to panel-specified route arrays (e.g., Korg MS2000 Virtual Patch 1–4, XL-7 PatchCords, Matrix-1000 matrix). |
| [ui/components/part-strip.js](../ui/components/part-strip.js) | Adaptive compact / 16-track selector / 1-way sync bar | Reusable header/footer dock beneath any declarative panel. |
| [ui/components/patch-bar.js](../ui/components/patch-bar.js), [broadcast-bar.js](../ui/components/broadcast-bar.js), [midi-learn.js](../ui/components/midi-learn.js), [dom.js](../ui/components/dom.js) | Patch safety bar, label-sync broadcast, MIDI-Learn, shared `escapeHtml` / `clamp` / `formatHz` | Reuse verbatim across `panel-renderer.js` with zero duplication. |
| [ui/showcase/index.html](../ui/showcase/index.html) | Isolated component workbench across skins & 3 reference synths | Upgrade into the **Official Design System Catalog & Browser `.panel.yaml`/`.panel.json` Live Sandbox** (zero Rust install required for AI-noobs!). |

### 3.2 Complete Hardware Control Primitive Taxonomy (`patchscreen.panel/v1`)

Every physical synthesizer front panel ever built decomposes into **7 interactive control families**, **5 structural/silkscreen framing primitives**, and **1 Phase 1.5 modular extension**. Keeping this vocabulary **closed and semantic** ensures AI agents always make crisp, accurate choices.

#### A. Interactive Control Primitives (`v1` Core)

| `type` | `style` Variants | Real-Hardware Inspiration | Required / Key Optional Props | Interaction & Visual Spec |
| :--- | :--- | :--- | :--- | :--- |
| **`knob`** | `skirted` *(default)*, `pointer`, `miniknob`, `encoder` | E-MU XL-7 (`skirted`), Korg MS2000 / Roland SH-101 (`pointer`), dense EQ/LFO trims (`miniknob`), endless data dial (`encoder`) | `param`, `label`, `role` (`tone`/`mod`/`space`/`neutral`), `mode` (`unipolar`/`bipolar`/`stepped`), `size` (`sm`/`md`/`lg`), `ticks`, `stopLabels[]`, `unit`, `showValue` | Vertical drag (`4×` fine on `Shift` or `>40 px` horizontal), double-click revert, Arrow keys, `0x03` ghost arc, `0x04` dashed unconfirmed, mod arc, MIDI-Learn ring, inline rename. `bipolar` draws center-12-o'clock notch + dual-direction arc. `stepped` snaps cleanly to discrete stops. |
| **`fader`** | `vertical`, `horizontal`, `compact_bank` | Roland Juno-106 / SH-101 / Jupiter-8 ADSR & filter sliders, Korg ARP Odyssey, 16-ch mixer banks | `param`, `label`, `role`, `orientation`, `mode` (`unipolar`/`bipolar`), `ticks`, `capStyle` (`bar`/`led_slit`), `unit` | Recessed well groove, graduated tick marks on silkscreen flank, tactile cap with LED slit or pointer line, identical vertical/horizontal drag + `4×` fine + double-click revert physics as `knob`. |
| **`selector`** | `rotary_detent`, `segmented`, `led_cycle` | Korg MS2000/MicroKORG **button + vertical LED stack** (`led_cycle`), Roland/Sequential **waveform rotary click switch** (`rotary_detent`), compact mode pills (`segmented`) | `param`, `label`, `options[]` *(optional override of schema `enum_values`)*, `iconSet` *(optional built-in SVG glyphs: `wave_saw`, `wave_sqr`, `wave_tri`, `wave_sin`, `wave_noise`, `flt_lpf`, `flt_bpf`, `flt_hpf`)*, `orientation` | Discrete value picker bound straight to parameter enums/steps. `led_cycle` is a single tactile button cycling through stacked vertical LEDs (saving huge space while looking 100% iconic!). `rotary_detent` renders radial text/waveform ticks. |
| **`toggle`** | `bat_vertical`, `rocker`, `slide_switch` | Classic Moog/Prophet/MS-20 **metal bat switch** (`bat_vertical`), Juno/Oberheim **rocker** (`rocker`), Korg/Roland **2/3-pos slide switch** (`slide_switch`) | `param`, `label`, `positions` (`2` or `3`), `positionLabels[]`, `role` | Crisp mechanical throw animation (`<=80 ms`, disabled under `prefers-reduced-motion`). Click/tap toggles (2-way) or steps/selects (3-way). `role="switch"` (2-way) or `role="radiogroup"` (3-way). |
| **`button`** | `latching`, `momentary`, `step_key` | On/Off/Bypass/Chorus/Sync buttons (`latching`), Trig/Write/Tap (`momentary`), Korg MS2000 **16-step illuminated keys** & E-MU track buttons (`step_key`) | `param`, `label`, `ledColor` (`accent`/`green`/`amber`/`red`), `activeValue`, `inactiveValue`, `subLabel` | Rectangular beveled keycap with real inset LED window. `latching` toggles `activeValue`/`inactiveValue`; `momentary` sends active on press and inactive on release/cancel (`pointercancel` safe!). |
| **`display`** | `lcd_2line`, `seven_seg`, `curve_filter`, `curve_env`, `fm_algo`, `mod_matrix` | Korg MS2000 / Roland JV-1080 backlit **16×2 LCD** (`lcd_2line`), Matrix-1000 / Juno-106 **3-digit red/green LED** (`seven_seg`), E-MU **Z-Plane/Env OLED** (`curve_*`), Yamaha DX7/TX81Z **algorithm map** (`fm_algo`) | `params` (map by role: e.g. `{ cutoff, resonance, type }`, `{ attack, decay, sustain, release }`, or `{ text }`), `title`, `variant`, `lines`, `digits` | Pure live SVG/monospace readouts updated at `60 fps` inside `onDragValue` (zero full DOM re-render). Uses `--sm-lcd-bg`, `--sm-lcd-ink`, `--sm-lcd-grid` across all 3 skins. Zero fake `Hz` on non-filter synth architectures (e.g., FM). |
| **`wheel`** *(v1.5)* | `pitch_wheel`, `mod_wheel`, `xy_pad`, `joystick` | Classic left-hand pitch/mod wheels, Korg Wavestation / Prophet VS **vector joystick / XY pad** | `param` (or `paramX`/`paramY` for XY), `label`, `springReturn` (true for pitch/joystick) | Tactile grooved wheel silhouette with vertical drag + smooth spring-to-center release (`pointerup`/`pointercancel`/`touchend`). |

#### B. Structural & Silkscreen Framing Primitives (Zero-Parameter Layout)

| `type` | Purpose | Key Props | Visual Output |
| :--- | :--- | :--- | :--- |
| **`section`** | Physical front-panel module box (e.g., `OSC 1`, `FILTER`, `EG 1`, `LFO 2`) | `id`, `title`, `col`, `row`, `colSpan`, `rowSpan`, `grid: { cols, rows }`, `accent`, `collapsible`, `visibleByDefault`, `controls[]` | Crisp 1px chassis box with inverted or accent-ruled silkscreen header bar mirroring physical printed synth blocks. Internal CSS Grid (`grid-gap`) holds controls. |
| **`tab_group`** | Paged sub-panels for deep/multi-timbral hardware without vertical sprawl | `id`, `title`, `colSpan`, `rowSpan`, `tabs: [{ id, label, bindContext?, sections[] }]` | Compact beveled tab strip (e.g., `Timbre A | Timbre B`, `Vocoder`, `Mod Seq`, or `Layer 1..4`). Switching tabs stays local (`0` MIDI traffic) until a control is turned. |
| **`divider`** / **`spacer`** | Visual breathing room and grouping inside a section | `col`, `row`, `colSpan`, `orientation` (`horizontal`/`vertical`) | Subtle 1px silkscreen hairline or empty grid cell for faithful hardware spacing. |
| **`silkscreen_label`** / **`signal_arrow`** | Authentic front-panel graphics, legends, and signal-flow arrows (`OSC → MIX → VCF → VCA`) | `text`, `direction` (`right`/`down`/`left`), `size`, `muted`, `colSpan` | Pure typography / tiny inline SVG arrow—zero clutter, high spatial comprehension. |
| **`led_indicator`** | Read-only status LED (e.g., `SYNC`, `PEAK`, `CLIP`, `VOICE ACTIVE`, `1-WAY`) | `label`, `bindStatus`, `ledColor` | Non-interactive inset LED jewel driven by live Hub/synth state. |

#### C. Modular / Semi-Modular Extension (`v1.5`, Deferred)

- **`patch_bay` / `patch_jack`:** Clean jack grid for semi-modular classics (Korg MS-20, ARP 2600, Behringer Neutron) that lets users inspect/select virtual routings cleanly without slow, unreadable canvas spaghetti cables.

### 3.3 Universal Design System Contracts

Every control primitive in `ui/components/` **MUST** enforce all 6 contracts:

1. **Three-Skin Token Fidelity:** Every color, bevel, LCD fill, LED state, tick mark, and silkscreen ink reads strictly from CSS custom properties in [ui/shell/tokens.css](../ui/shell/tokens.css) (`hardware` = Classic Hardware amber/charcoal, `metal` = Brushed Metal vermilion/aluminum, `vector` = Retro Vector P31 phosphor green). Zero hardcoded neon halos or purple gradients.
2. **Minimum `44px` Touch Hit Area:** Even if a `miniknob`, `toggle`, or `led_cycle` graphic renders visually at `28–36px` inside a dense synth panel, its interactive container enforces `>=44px` tap/drag hit padding for reliable iPad use.
3. **Safari 12 / `ES2017` Compliance:** Classic IIFE on `window.PatchScreen.Components`, `var`/`function` safe, zero `?.`/`??`/`#private`/Flexbox `gap`/`ResizeObserver`, verified by `jsc ui/tests/smoke-jsc.js`.
4. **Full Dual-Input & Accessibility:** Mouse + Touch (`{ passive: false }` `touchmove` + mandatory `touchcancel` release) + Keyboard (`ArrowUp`/`Down`, `Shift+Arrow` fine, `Home`/`End`, `Space`/`Enter`) + proper ARIA roles (`slider`, `switch`, `radiogroup`, `button`).
5. **XSS-Safe Rendering:** Every label, title, unit, option text, and user-renamed string passes through `SM.Dom.escapeHtml()`.
6. **Uniform Module Contract:**
   ```js
   // Every primitive registers under window.PatchScreen.Components
   // Rendering is pure string HTML (fast on Safari 12, easy to diff/test in jsc)
   renderControlHtml(controlSpec, liveState, themeId)   // -> escaped HTML string
   bindControls(containerEl, store, callbacks)          // -> teardown() function
   updateControlLive(el, controlSpec, value, opts)      // -> 60 fps fast path (no full re-render)
   ```

### 3.4 Upgrading `/showcase/` Into the Design System Workbench & Live Sandbox

[ui/showcase/index.html](../ui/showcase/index.html) evolves from a small component demo into **two essential public tools** (zero Node, zero Rust install required):

1. **Official Control Catalog Tab:** Live interactive gallery of every primitive × style variant × state (default, renamed, ghost `0x03`, unconfirmed `0x04`, MIDI-Learn, disabled, bipolar, stepped) with instant 3-skin flipping (`hardware` | `metal` | `vector`). Also serves as the visual truth for humans and AI agents alike.
2. **Browser Panel Sandbox Tab:** Paste or drag-and-drop any `*.panel.yaml` (or `.panel.json`) straight into the browser to render it live against mocked parameters, inspect validation errors/warnings in plain English, and test responsive Desktop / iPad / Compact reflow—**letting AI-noobs verify what Claude generated in 5 seconds without installing Rust or Git!**

---

## §4. Part 1 Deep Dive — Declarative Panel Blueprint (`patchscreen.panel/v1`) & Structured Rack-Grid Geometry

### 4.1 Why Structured Rack-Grid Beats Pixel X/Y and Rigid 4×4 Grids

| Coordinate System | AI Accuracy | Responsive Reflow (Desktop → iPad → Pi) | Visual Editability (Part 2) | Git Diff Quality |
| :--- | :---: | :---: | :---: | :---: |
| **Absolute Pixel X/Y** (`x: 342, y: 118`) | Poor (math errors, overlaps) | Broken (scrollbars or microscopic knobs) | Messy | Noisy |
| **Rigid Fixed `4×4` Grid** | High | Good | Limited | Clean |
| **Structured Rack-Grid (`patchscreen.panel/v1`)** | **Excellent** (semantic modules + small ints) | **Native** (sections reflow cleanly while preserving internal clusters!) | **Clean** (snap-to-cell drag + nudge buttons) | **Minimal & readable** |

**How Rack-Grid Works:**
- **Chassis level:** Declares `columns` (typically `12` or `16` logical rack columns) and ordered `sections[]` (each declaring `colSpan`, optional `rowSpan`, optional explicit `col`/`row`).
- **Section level:** Each module box (`OSC 1`, `FILTER`, `EG 1`, `EFFECTS`) owns its own internal CSS Grid (`grid: { cols, rows }`), placing controls with compact integer coordinates (`col`, `row`, optional `colSpan`, `rowSpan`). Controls may also omit `col`/`row` to auto-flow left-to-right!
- **Responsive Reflow Rules (Zero Media-Query Sprawl in YAML):**
  - **Desktop (`>=1280px`):** Renders full `chassis.columns` layout faithfully reproducing physical left-to-right hardware topology (e.g., Oscillators → Mixer → Filter → Amp/EG → LFO → FX).
  - **Tablet / iPad Landscape (`768–1279px`):** Reflows sections gracefully into a balanced 2-row/2-column grid while keeping each module's **internal** knob/switch positions 100% intact.
  - **Compact / Pi (`<768px`):** Stacks sections vertically in signal-flow order (or switches to horizontal section jump pills) so every control stays `>=44px` touchable with zero pinch-zooming.

### 4.2 Schema-Driven Parameter Hydration (Breaking the 16-Slot Cap)

When `panel-renderer.js` mounts a panel, it resolves every control's `param` string (e.g., `"osc1.wave"`, `"filter.cutoff"`) against the live schema returned by `GET /v1/instruments/{id}/schema` (compiled from `profiles/*.synth.yaml` + any active `HardwareOverlay` expansion boards):
- Inherits authoritative `param_index` (`u16`, `0..65,535`), `min`, `max`, `signed`, `default`, `enum_values`, `cc`, and `unit`.
- Automatically selects `bipolar` visual detent when `min < 0` (unless explicitly overridden in YAML).
- Automatically populates `selector` stops from `enum_values` when the panel omits custom short labels.
- Updates `ui/shell/store.js` dense typed arrays (`Int32Array`, `Uint16Array`) dynamically for **any parameter count**—retiring the temporary 16-slot `new Array(16)` ceiling (aligned directly with Gate `R3` in [TODO.md](../TODO.md)).

### 4.3 Concrete Reference Example: `panels/korg_ms2000.panel.yaml`

Below is a representative, verbose example of exactly what an AI agent (following `AGENTS.md`) will generate for the **Korg MS2000 / MS2000R** using PatchScreen's official Design System primitives. Notice: **zero MIDI bytes, zero SysEx, zero pixel math, zero JS/CSS**—pure readable, git-diff-friendly hardware layout:

```yaml
# Clean-room declarative faceplate for Korg MS2000 / MS2000R.
# Layout truth only — all MIDI/SysEx definitions live in profiles/korg_ms2000.synth.yaml.
schema: patchscreen.panel/v1
id: official.korg_ms2000.hardware
profile_id: korg.ms2000
name: "Korg MS2000 Hardware Map"
description: "Faithful rack-grid replica of the MS2000 front panel (Osc 1/2, Filter, EG 1/2, LFO 1/2, FX & Mod Seq)."
author: "Community (AI-Drafted via AGENTS.md)"
verification:
  panel_fidelity: ai_draft        # ai_draft | visual_verified | hardware_matched
  notes: "Control grouping from public MS2000 manual block layout; awaiting physical unit check."

chassis:
  columns: 12
  default_skin: hardware          # User can always override to metal | vector
  show_part_strip: false          # MS2000 is bi-timbral (Timbre A/B tab_group below)

sections:
  # ── Top Row: Display / Master + Timbre Select ──────────────────────────────
  - id: display_master
    title: "PROGRAM / DISPLAY"
    col: 1
    row: 1
    colSpan: 4
    grid: { cols: 4, rows: 2 }
    controls:
      - type: display
        style: lcd_2line
        col: 1
        row: 1
        colSpan: 3
        title: "PROGRAM"
        lines: 2
        params:
          line1: "meta.patch_name"
          line2: "meta.active_param_readout"
      - type: knob
        style: pointer
        size: md
        col: 4
        row: 1
        param: "global.volume"
        label: "VOLUME"
        role: neutral
      - type: toggle
        style: bat_vertical
        positions: 2
        col: 1
        row: 2
        param: "global.voice_mode"
        label: "VOICE"
        positionLabels: ["POLY", "MONO"]
      - type: button
        style: latching
        ledColor: amber
        col: 2
        row: 2
        param: "arp.enabled"
        label: "ARP"
      - type: knob
        style: miniknob
        size: sm
        col: 3
        row: 2
        param: "arp.tempo"
        label: "TEMPO"
        unit: "BPM"
      - type: button
        style: latching
        ledColor: red
        col: 4
        row: 2
        param: "global.portamento_on"
        label: "PORTA"

  # ── Signal Flow Banner ─────────────────────────────────────────────────────
  - id: osc1
    title: "OSC 1"
    col: 5
    row: 1
    colSpan: 4
    grid: { cols: 4, rows: 2 }
    controls:
      - type: selector
        style: led_cycle
        col: 1
        row: 1
        rowSpan: 2
        param: "timbre1.osc1.wave"
        label: "WAVE"
        iconSet: ["wave_saw", "wave_sqr", "wave_tri", "wave_sin", "wave_vox", "wave_dwgs", "wave_noise", "wave_ext"]
      - type: knob
        style: pointer
        size: md
        col: 2
        row: 1
        param: "timbre1.osc1.control1"
        label: "CTRL 1"
        role: tone
      - type: knob
        style: pointer
        size: md
        col: 3
        row: 1
        param: "timbre1.osc1.control2"
        label: "CTRL 2"
        role: tone
      - type: selector
        style: segmented
        col: 4
        row: 1
        param: "timbre1.osc1.mod_type"
        label: "MOD"
        options: ["OFF", "RING", "SYNC", "R+S"]
      - type: knob
        style: miniknob
        size: sm
        col: 2
        row: 2
        mode: bipolar
        param: "timbre1.osc1.pitch_mod"
        label: "LFO/EG"
        role: mod
      - type: silkscreen_label
        col: 3
        row: 2
        colSpan: 2
        text: "OSC 1 → MIX → FILTER → AMP"
        muted: true

  - id: osc2_mixer
    title: "OSC 2 & MIXER"
    col: 9
    row: 1
    colSpan: 4
    grid: { cols: 4, rows: 2 }
    controls:
      - type: selector
        style: led_cycle
        col: 1
        row: 1
        rowSpan: 2
        param: "timbre1.osc2.wave"
        label: "WAVE"
        iconSet: ["wave_saw", "wave_sqr", "wave_tri"]
      - type: knob
        style: pointer
        size: md
        col: 2
        row: 1
        mode: bipolar
        param: "timbre1.osc2.semitone"
        label: "SEMI"
        role: tone
      - type: knob
        style: pointer
        size: md
        col: 3
        row: 1
        mode: bipolar
        param: "timbre1.osc2.tune"
        label: "TUNE"
        role: tone
      - type: fader
        style: compact_bank
        orientation: vertical
        col: 4
        row: 1
        rowSpan: 2
        param: "timbre1.mixer.osc2_level"
        label: "OSC2 LVL"
        role: tone
      - type: fader
        style: compact_bank
        orientation: vertical
        col: 2
        row: 2
        param: "timbre1.mixer.osc1_level"
        label: "OSC1 LVL"
        role: tone
      - type: fader
        style: compact_bank
        orientation: vertical
        col: 3
        row: 2
        param: "timbre1.mixer.noise_level"
        label: "NOISE"
        role: tone

  # ── Second Row: Filter + Envelopes + LFOs ──────────────────────────────────
  - id: filter
    title: "FILTER"
    col: 1
    row: 2
    colSpan: 4
    grid: { cols: 4, rows: 2 }
    controls:
      - type: display
        style: curve_filter
        col: 1
        row: 1
        colSpan: 2
        params:
          cutoff: "timbre1.filter.cutoff"
          resonance: "timbre1.filter.resonance"
          type: "timbre1.filter.type"
      - type: selector
        style: led_cycle
        col: 3
        row: 1
        param: "timbre1.filter.type"
        label: "TYPE"
        iconSet: ["flt_lpf24", "flt_lpf12", "flt_bpf", "flt_hpf"]
      - type: knob
        style: pointer
        size: lg
        col: 4
        row: 1
        param: "timbre1.filter.cutoff"
        label: "CUTOFF"
        role: tone
      - type: knob
        style: pointer
        size: md
        col: 1
        row: 2
        param: "timbre1.filter.resonance"
        label: "RESONANCE"
        role: tone
      - type: knob
        style: pointer
        size: md
        col: 2
        row: 2
        mode: bipolar
        param: "timbre1.filter.eg1_int"
        label: "EG1 INT"
        role: mod
      - type: knob
        style: miniknob
        size: sm
        col: 3
        row: 2
        mode: bipolar
        param: "timbre1.filter.kbd_track"
        label: "KBD TRK"
        role: mod
      - type: knob
        style: miniknob
        size: sm
        col: 4
        row: 2
        param: "timbre1.amp.drive"
        label: "DRIVE"
        role: space

  - id: envelopes
    title: "EG 1 (FILTER) / EG 2 (AMP)"
    col: 5
    row: 2
    colSpan: 5
    grid: { cols: 5, rows: 2 }
    controls:
      - type: display
        style: curve_env
        col: 1
        row: 1
        colSpan: 5
        params:
          attack: "timbre1.eg1.attack"
          decay: "timbre1.eg1.decay"
          sustain: "timbre1.eg1.sustain"
          release: "timbre1.eg1.release"
      - type: fader
        style: vertical
        col: 1
        row: 2
        param: "timbre1.eg1.attack"
        label: "ATK"
        role: mod
      - type: fader
        style: vertical
        col: 2
        row: 2
        param: "timbre1.eg1.decay"
        label: "DEC"
        role: mod
      - type: fader
        style: vertical
        col: 3
        row: 2
        param: "timbre1.eg1.sustain"
        label: "SUS"
        role: mod
      - type: fader
        style: vertical
        col: 4
        row: 2
        param: "timbre1.eg1.release"
        label: "REL"
        role: mod
      - type: toggle
        style: slide_switch
        positions: 2
        col: 5
        row: 2
        param: "timbre1.eg1.reset"
        label: "RESET"
        positionLabels: ["LEG", "RST"]

  - id: lfos
    title: "LFO 1 / LFO 2"
    col: 10
    row: 2
    colSpan: 3
    grid: { cols: 3, rows: 2 }
    controls:
      - type: selector
        style: rotary_detent
        col: 1
        row: 1
        param: "timbre1.lfo1.wave"
        label: "LFO1 WAVE"
        iconSet: ["wave_saw", "wave_sqr", "wave_tri", "wave_sh"]
      - type: knob
        style: pointer
        size: md
        col: 2
        row: 1
        param: "timbre1.lfo1.freq"
        label: "FREQ"
        role: mod
      - type: toggle
        style: bat_vertical
        positions: 2
        col: 3
        row: 1
        param: "timbre1.lfo1.tempo_sync"
        label: "SYNC"
        positionLabels: ["FREE", "BPM"]
      - type: selector
        style: rotary_detent
        col: 1
        row: 2
        param: "timbre1.lfo2.wave"
        label: "LFO2 WAVE"
        iconSet: ["wave_saw", "wave_sqr", "wave_tri", "wave_sh"]
      - type: knob
        style: pointer
        size: md
        col: 2
        row: 2
        param: "timbre1.lfo2.freq"
        label: "FREQ"
        role: mod
      - type: toggle
        style: bat_vertical
        positions: 2
        col: 3
        row: 2
        param: "timbre1.lfo2.tempo_sync"
        label: "SYNC"
        positionLabels: ["FREE", "BPM"]

  # ── Bottom Row: Paged Deep Features (Virtual Patch / FX / 16-Step Mod Seq) ─
  - id: deep_tabs
    title: "MODULATION / EFFECTS / SEQUENCER"
    type: tab_group
    col: 1
    row: 3
    colSpan: 12
    tabs:
      - id: effects
        label: "Effects"
        sections:
          - id: fx_mod
            title: "MOD FX (CHORUS / FLANGER / ENSEMBLE)"
            colSpan: 4
            grid: { cols: 3, rows: 1 }
            controls:
              - { type: selector, style: segmented, param: "fx.mod.type", label: "TYPE" }
              - { type: knob, style: pointer, param: "fx.mod.speed", label: "SPEED", role: space }
              - { type: knob, style: pointer, param: "fx.mod.depth", label: "DEPTH", role: space }
          - id: fx_delay
            title: "DELAY"
            colSpan: 4
            grid: { cols: 3, rows: 1 }
            controls:
              - { type: selector, style: segmented, param: "fx.delay.type", label: "TYPE" }
              - { type: knob, style: pointer, param: "fx.delay.time", label: "TIME", role: space }
              - { type: knob, style: pointer, param: "fx.delay.depth", label: "DEPTH", role: space }
          - id: fx_eq
            title: "EQ"
            colSpan: 4
            grid: { cols: 2, rows: 1 }
            controls:
              - { type: knob, style: miniknob, mode: bipolar, param: "fx.eq.low", label: "LOW", role: neutral }
              - { type: knob, style: miniknob, mode: bipolar, param: "fx.eq.high", label: "HIGH", role: neutral }
      - id: virtual_patch
        label: "Virtual Patch (1–4)"
        sections:
          - id: vp_matrix
            title: "PATCH CORDS"
            colSpan: 12
            grid: { cols: 1, rows: 1 }
            controls:
              - type: display
                style: mod_matrix
                params:
                  routes: "timbre1.virtual_patch"
      - id: mod_seq
        label: "Mod Seq (16-Step)"
        sections:
          - id: step_keys
            title: "STEP ENABLE (1–16)"
            colSpan: 12
            grid: { cols: 16, rows: 1 }
            controls:
              - { type: button, style: step_key, ledColor: red, param: "modseq.step1.on", label: "1" }
              - { type: button, style: step_key, ledColor: red, param: "modseq.step2.on", label: "2" }
              # ... steps 3..16 ...
              - { type: button, style: step_key, ledColor: red, param: "modseq.step16.on", label: "16" }
```

### 4.4 Automated Validation Suite (`patchscreen panel test`)

Every `.panel.yaml` must pass **6 deterministic automated checks** before merge (implemented in Rust CLI `patchscreen panel test <path>` and mirrored by a lightweight browser/JS validator inside `/showcase/`):

1. **JSON Schema Validity:** Strictly validates against `schemas/patchscreen.panel.v1.schema.json` (rejects unknown keys, missing required fields, bad types).
2. **100% Referential Integrity:** Every `param` (and `display.params.*`) MUST exist in the referenced `profiles/*.synth.yaml` (or active overlay). Flags discrete mismatch if a `toggle`/`selector` specifies more options than the parameter's range or `enum_values`.
3. **Design System Whitelist:** Rejects any `type`, `style`, `role`, `iconSet`, or `ledColor` outside the official Design System catalog—guaranteeing AI agents never hallucinate fake components.
4. **Grid Bounds & Collision Detection:** Verifies `col + colSpan - 1 <= grid.cols` for every control, no overlapping `(col, row, colSpan, rowSpan)` rectangles inside any section, and no overlapping sections on the chassis grid.
5. **Security & Clean-Room Hygiene:** Rejects raw HTML tags (`<script>`, `<svg>`, `onerror=`), `javascript:` URLs, external `http(s)://` image/font URLs, and forbidden bundled binary/asset references.
6. **Completeness Advisory (Warnings, Not Errors):** Reports percentage of profile parameters exposed on the panel (e.g., `68 / 92 parameters mapped on panel — 24 accessible via Standard view`) so reviewers immediately spot omitted knobs.

---

## §5. Part 1 Deep Dive — `AGENTS.md`, AI-Noob vs. Tech-Geek Workflows & GitHub PR Pipeline

### 5.1 Root `AGENTS.md` Blueprint (+ `CLAUDE.md` Pointer)

Place a crisp, unambiguous **`AGENTS.md`** at the repository root—and a 5-line **`CLAUDE.md`** forwarding directly to `AGENTS.md` (plus optional `.cursor/rules/synth-panels.mdc` pointer)—so **Claude Code, Codex, Cursor, Gemini CLI, and Antigravity** all discover the exact same single source of truth automatically.

**Required Sections inside `AGENTS.md`:**
1. **Who You Are & What You're Building:** Concise repo orientation (PatchScreen = Rust Hub + zero-Node `ES2017` UI + declarative `profiles/` and `panels/`).
2. **Hard Rules (Never Violate):**
   - For a synth contribution PR, **only** create/edit `profiles/<mfr>_<model>.synth.yaml` (+ optional CSV), `panels/<mfr>_<model>.panel.yaml`, and optionally update `SYNTHS.md`. **Never** edit `ui/`, `crates/`, `plugins/`, or `docs/SPEC.md`.
   - **Zero** copyrighted ROM data, factory presets, manual PDFs, or raster faceplate images in git.
   - **Zero** fabricated MIDI bytes: if a SysEx offset or CC isn't confirmed by the MIDI chart, mark it `# UNVERIFIED` and leave `verification.panel_fidelity: ai_draft` / `storage.verification: draft`.
3. **Hardware Control Component Cheat Sheet:** Compact Markdown table of every allowed `type`, `style`, `mode`, `iconSet`, and exact prop names, referencing `schemas/patchscreen.panel.v1.schema.json` and `ui/showcase/index.html`.
4. **Canonical 5-Step Build Recipe (e.g., "Build the Korg MS2000"):**
   - **Step 1 — Gather Source Facts:** Read the user-supplied MIDI Implementation Chart, public parameter list, and/or front-panel block layout. Summarize the sections & control types before writing files.
   - **Step 2 — Author Profile (`profiles/<mfr>_<model>.synth.yaml`):** Pick the matching template from `profiles/templates/` (`s0`–`s3`, `s2_bank`). Add `golden_tests[]` with hand-checked bytes. Run `cargo run -p patchscreen-hub -- profile test profiles/<mfr>_<model>.synth.yaml`.
   - **Step 3 — Author Panel (`panels/<mfr>_<model>.panel.yaml`):** Map real physical modules left-to-right onto `chassis.columns: 12` using exact official Design System primitives. Copy patterns from `panels/emu_xl7.panel.yaml` (and `panels/korg_ms2000.panel.yaml` once shipped).
   - **Step 4 — Validate Everything:** Run `profile test`, `panel test`, and `jsc ui/tests/smoke-jsc.js`. Fix every error until all three exit `0`. Report any warnings (e.g., unmapped parameters) honestly.
   - **Step 5 — Branch, Commit, Push & Open PR:** Create branch `synth/<mfr>-<model>`, commit cleanly, push to fork/origin, and open a PR using the **mandatory Synth Contribution PR Checklist** (honest badge declarations, source citations, test output pasted).
5. **Exact Failure Recovery Guide:** Common validator errors (`PARAM_NOT_FOUND`, `GRID_OVERLAP`, `UNKNOWN_STYLE`, `CHECKSUM_MISMATCH`) paired with exact one-line fixes so agents self-heal without spinning.

### 5.2 Three User Friction Tiers ("AI-Noobs and Tech-Geeks Alike")

| Tier | User Persona | Tools Needed | Exact End-to-End Flow |
| :--- | :--- | :--- | :--- |
| **Tier 1 — True AI-Noob** | Musician who owns a Korg MS2000, uses ChatGPT/Claude in a browser, **zero Terminal/Rust/Git CLI** | Browser + free/paid Claude or ChatGPT | 1. Click **"Build My Synth (Copy AI Prompt)"** on `patchscreen.com` or `README.md`.<br>2. Paste prompt + synth MIDI chart / manual pages / photo into Claude.<br>3. Drag the returned `.yaml` files into PatchScreen's **Browser Panel Sandbox** (`/showcase/`), visually verify knobs & switches, click **Download**.<br>4. Click **"Submit Synth"** → opens a pre-filled GitHub Issue drop-box (or GitHub Web "Upload Files" PR link) where maintainers/bots run CI and merge. |
| **Tier 2 — Desktop AI Coding App** | Producer/hobbyist comfortable in Cursor, Claude Code, Codex, or Antigravity | Git clone + AI coding app | 1. Open repo in AI app.<br>2. Prompt: *"Build the Korg MS2000 interface following AGENTS.md using these manual pages."*<br>3. Agent builds profile + panel, runs `profile test` / `panel test` / `jsc`, starts local preview, and opens a GitHub PR via `gh pr create` or git push. |
| **Tier 3 — Hardware Power User / Maintainer** | Owns the physical synth + USB-MIDI cable + DAW | Full toolchain + physical 5-pin DIN rig | 1. Pulls community PR branch.<br>2. Tests live knob sweeps, `0x03` pickup arcs, and Backup-Before-Write on real hardware.<br>3. Polishes minor spacing via **Part 2 `Edit` Mode**, upgrades badges (`hardware_verified` + `hardware_matched`), and merges. |

### 5.3 Honest Two-Axis Verification Badges

Separating MIDI accuracy from visual panel accuracy prevents the #1 trust failure of AI-assisted tools (*"gorgeous faceplate, broken MIDI"*):

| Axis 1: Protocol Readiness (`profiles/*.synth.yaml`) | Axis 2: Panel Fidelity (`panels/*.panel.yaml`) | What It Tells the Musician |
| :--- | :--- | :--- |
| `draft` | `ai_draft` | AI-generated starting point; passes schema/collision validation, **not** yet checked on hardware. |
| `community_beta` | `visual_verified` | Golden SysEx bytes pass CI **and** a human visually inspected the faceplate layout against the real synth. |
| `hardware_verified` | `hardware_matched` | Verified end-to-end over real 5-pin DIN MIDI **and** layout/control behavior matched on a physical unit (model + firmware logged). |

### 5.4 GitHub Actions PR Automation (`.github/workflows/validate-synth-pr.yml`)

Whenever a PR touches `profiles/**` or `panels/**`:
1. Runs `cargo run -p patchscreen-hub -- profile test` on every changed `.synth.yaml`.
2. Runs `cargo run -p patchscreen-hub -- panel test` on every changed `.panel.yaml`.
3. Runs `jsc ui/tests/smoke-jsc.js` (or cross-platform JS syntax check on Linux runners).
4. Runs a clean-room hygiene check rejecting committed binary blobs (`*.pdf`, `*.rom`, `*.bin`, `*.png`/`*.jpg` outside approved `site/` paths, `*.dli`).
5. Posts a crisp **PR Summary Comment** showing exact verification status, mapped parameter coverage (`X / Y params`), and current Two-Axis badges. *(Phase P5 upgrade: automatically attach rendered headless screenshots across `hardware` / `metal` / `vector` skins and Desktop/iPad widths!)*

### 5.5 Marketing & Positioning Playbook (Zero AI-Slop Tone)

Lead with **concrete utility for musicians**, never vague AI buzzwords:

- **Headline angle:** *"Don't see your synth yet? Let your AI build its faceplate with PatchScreen's real hardware controls."*
- **Concrete 3-Step Visual Story (for `README.md`, `SYNTHS.md`, and `patchscreen.com`):**
  1. **Grab the prompt** — Works with Claude, ChatGPT, Cursor, or Codex (`AGENTS.md` built right in).
  2. **Drop your synth's manual** — It builds a real Korg MS2000 / Juno / Prophet panel using our official knobs, faders, switches, LED selectors, and displays—never fragile custom code.
  3. **Verify, tweak, share** — Preview right in the browser, polish the layout with our upcoming inline `Edit` mode, and share it on GitHub for every other owner of that synth.
- **Honest Differentiation:** Emphasize *"Every community panel runs on the exact same fast, Safari-12-safe engine—100% open source, zero code bloat, clearly labeled `AI Draft` vs. `Hardware Verified`."*

---

## §6. Part 2 Deep Dive (Roadmapped Major Upgrade) — Built-In Visual Hardware Panel Editor (`Edit` Mode)

> **Status:** Roadmapped (`P4` + `P5`) — designed now so Part 1's `patchscreen.panel/v1` schema supports it natively with **zero migration or rewrite**.

### 6.1 The 90/10 Loop: Why the Visual Editor Belongs *Inside* the Hardware View

AI agents are extraordinary at generating 90% of a faceplate accurately in seconds (all sections, all parameter bindings, right control types, sensible grouping). Humans are vastly better at the final 10%:
- *"Swap `CUTOFF` and `RESONANCE` slightly larger—I grab them constantly."*
- *"Move `MOD SEQ` to a collapsed tab so the main screen fits my iPad Mini without scrolling."*
- *"Change `OSC WAVE` from a dropdown pill to that classic Korg LED-cycle button."*

By embedding **`Edit`** right inside the Hardware View (never a separate intimidating "IDE" app!), users polish layouts **in context**, seeing live MIDI behavior, real values, and true iPad/desktop proportions simultaneously.

### 6.2 Anti-Clutter Rules for `Edit` Mode

1. **Invisible in Play Mode:** While making music, the only difference on the Hardware View is a single quiet **`Edit`** button (or inside the view menu). Zero grid overlays, zero selection outlines, zero accidental knob-drags that rearrange your panel!
2. **Non-Destructive Copy-on-Edit:** Clicking **`Edit`** on an official/community panel automatically forks a private local draft (`user.<synth>.<name>`) stored in Hub SQLite `ui_views` (or `localStorage` in Demo mode). **`Reset to Official`** is always 1 click away.
3. **Structured Grid Snapping Only:** Controls snap strictly to `section.grid` cells; sections snap strictly to `chassis.columns`. No arbitrary pixel X/Y dragging, guaranteeing every tweaked panel stays responsive across iMac, iPad, and Pi.

### 6.3 Inline `Edit` Mode ASCII Wireframe

```text
┌──────────────────────────────────────────────────────────────────────────────────────────────────────────┐
│ [MS2000 ▾]  ● Live     [ EDIT MODE · Unsaved Copy ]   [+ Control] [+ Section] [Undo|Redo] [Export YAML] [Done] │
├──────────────────────────────────────────────────────────────────────────┬───────────────────────────────┤
│  Preview: [Desktop 1440] [iPad 1024] [Compact]   Skin: [HW|Mtl|Vec]  [📷 Trace] │  INSPECTOR                    │
│ ┌─ OSC 1 (colSpan 4) ─────────────┐ ┌─ FILTER (colSpan 4) ─────────────┐ │  Selected: FILTER → CUTOFF    │
│ │ [⊞ WAVE] [● CTRL1] [● CTRL2]    │ │ [┌─ CURVE ──┐] [⊞ TYPE] [*CUTOFF*]│ │  ─────────────────────────── │
│ │   ·····    ·····     ·····      │ │ [● RESO] [● EG1] [● KBD] [● DRV] │ │  Param: timbre1.filter.cutoff │
│ └─────────────────────────────────┘ └──────────────────────────────────┘ │         [ Search 92 params▾ ] │
│   (Dashed snap grid shown ONLY while Edit Mode is active)                │  Type:  [ knob ▾ ]            │
│                                                                          │  Style: [ pointer ▾ ]         │
│   Click any control or section to inspect · Drag or nudge to move        │  Mode:  [ unipolar ▾ ]  Size: lg│
│                                                                          │  Label: [ CUTOFF            ] │
│                                                                          │  Role:  [●Tone ○Mod ○Spc ○Ntr]│
│                                                                          │  Grid:  col 4 · row 1 · 1×1   │
│                                                                          │  Move:  [ ← ] [ ↑ ] [ ↓ ] [ → ] │
│                                                                          │  [Duplicate]         [Delete] │
└──────────────────────────────────────────────────────────────────────────┴───────────────────────────────┘
```

### 6.4 Phased Breakdown of Part 2

#### Phase 2A (`P4`) — In-Place Layout Tweaker *(High-Value V1)*
- **`Edit` / `Done` toggle** on the Hardware View with non-destructive Copy-on-Edit into Hub SQLite `ui_views` (`PUT /v1/instruments/{id}/panels/{panel_id}`).
- **Control Inspector Drawer:**
  - Searchable full-schema `param` rebinder (all parameters, zero 16-slot limit).
  - Switch `type` & `style` live (e.g., `knob:skirted` ↔ `knob:pointer` ↔ `fader:vertical` ↔ `selector:led_cycle`).
  - Edit silkscreen `label`, `role` (`tone`/`mod`/`space`/`neutral`), `size` (`sm`/`md`/`lg`), `mode` (`unipolar`/`bipolar`/`stepped`), `colSpan`/`rowSpan`, `Duplicate`, `Delete`.
- **Dual Move Controls (Desktop + iPad Reliable):**
  - Classic pointer drag-and-drop onto grid snap cells **AND** tactile **`← ↑ ↓ →`** directional nudge buttons (essential for rock-solid touch editing in Safari 12 on iPads!).
- **Section Management:** Add/remove/rename section, change `colSpan` / internal `cols`, reorder sections, toggle default visibility (e.g., hide Vocoder section if you never use it), add a new control (`+ Add Control`).
- **History & Clean Round-Trip Export:** In-memory Undo/Redo stack + **`Export .panel.yaml` / `Copy YAML`** using a deterministic key-ordered serializer so exporting a tweaked panel produces minimal, readable git diffs ready to commit straight back to GitHub!

#### Phase 2B (`P5`) — Full Visual Faceplate Studio *(V2)*
- **`+ New Blank Panel`**, **`Duplicate Official Panel`**, and **`Import .panel.yaml`** directly inside the app.
- **Control Palette Drag-to-Cell:** Drag a fresh `knob`, `fader`, `toggle`, `led_cycle`, or `curve_filter` straight from the palette onto any empty grid cell with live collision ghost highlighting.
- **Multi-Viewport & 3-Skin Live Simulator:** Toggle `Desktop 1440` / `iPad 1024` / `Compact 768` and `hardware` / `metal` / `vector` right inside the Edit toolbar.
- **Clean-Room Local Reference Photo Trace Overlay:**
  - Load a local photograph of your own physical synth front panel strictly in browser memory via `FileReader` (`data:` URL held only in runtime JS memory—**never** uploaded to Hub, **never** saved to SQLite, **never** written into YAML!).
  - Opacity (`0–80%`), zoom/scale, and X/Y pan sliders let users trace section borders and knob positions 1:1 over their real synth with **zero copyright contamination**.
- **One-Click "Share to GitHub" Helper:** Bundles exported `.panel.yaml`, runs browser validator inline, prints coverage stats, and offers a pre-filled GitHub PR / Issue drop-box link.

---

## §7. Adversarial Risk Analysis & Guardrails

| # | Risk | Failure Mode if Unmitigated | Concrete Mitigation / Guardrail |
| :-: | :--- | :--- | :--- |
| **1** | **Building pretty faceplates over unverified MIDI/DAW plumbing** | Users generate a gorgeous Korg MS2000 panel, plug in a 5-pin cable, and hit `R0`/`R1`/`R2` bugs (note duplication, mock-only librarian, missing `packet_delay_ms`). | Run Gate `R0` (`1–2 d`) first. Keep hardware verification (`R1` live DIN, `R2` Logic/Reason recall) progressing **in parallel** with `P1` Design System work—never declare full hardware readiness until `R1`/`R2` pass. |
| **2** | **AI-hallucinated MIDI CCs / SysEx bytes** | *"Looks amazing, does nothing on my real synth."* Destroys product credibility instantly. | Enforce **Two-Axis Verification Badges** (`ai_draft` vs. `visual_verified` vs. `hardware_matched` paired with `draft` / `community_beta` / `hardware_verified`). Require `golden_tests[]` for `community_beta`, and explicitly instruct AI in `AGENTS.md` to mark uncertain offsets `# UNVERIFIED`. |
| **3** | **Safari-12 / Zero-Node regressions** | Community PRs or bloated component code breaks 10-year-old iPads or introduces Node/build-step fragility. | **Zero custom JS/CSS allowed in synth PRs.** All Design System primitives stay strict `ES2017` IIFEs using CSS Grid (`grid-gap`, zero Flexbox `gap`), verified continuously by `jsc ui/tests/smoke-jsc.js`. |
| **4** | **Script / asset count bloat in `ui/shell/index.html`** | Adding 12 tiny JS files slows old Safari loads and drifts against existing script-count invariants (`e2e_server.rs` / docs currently expect 15 classic scripts). | Group new primitives into **3 cohesive ES2017 modules** (`controls-basic.js`, `controls-display.js`, `panel-renderer.js`) instead of 15 micro-files, and update the documented script count invariant intentionally in one PR during `P1`/`P2`. |
| **5** | **Copyright / clean-room contamination in PRs** | AI-noob attaches a copyrighted synth manual PDF, factory preset bank, or trademarked faceplate scan directly to a GitHub PR. | Automated CI file-type guard blocks `*.pdf`, `*.rom`, `*.bin`, unauthorized raster images, and firmware dumps. Part 2's **Trace Photo Overlay** stays strictly in volatile browser memory (`FileReader` only). |
| **6** | **AI-noob drop-off at Git / Rust / Terminal** | Non-technical musicians love the concept, hit `cargo run` or `git rebase`, and give up. | Provide **Tier 1 Zero-Install Flow**: one-click Copy AI Prompt → paste into Claude → preview/validate in Browser Panel Sandbox (`/showcase/`) → upload via GitHub Web PR / structured Issue drop-box. |

---

## §8. Integrated Product Roadmap (`P0 → P5`, Harmonized with Gates `R0 → R4`)

| Phase | Track / Scope | Aligns With Existing Gates | Key Deliverables | Exit Criteria |
| :--- | :--- | :---: | :--- | :--- |
| **`P0`** | **Baseline Hygiene Prerequisite** | **Gate `R0`** *(1–2 days)* | Fix `smoke-jsc.js` 3-skin drift; fix `handle_daw_virtual_in` N× note-duplication bug; add explicit profile `readiness` badge. | `cargo test`, `cargo deny`, `cargo tree`, and `jsc ui/tests/smoke-jsc.js` all **100% green**. |
| **`P1`** | **Part 1A — Official Hardware Control Design System & Workbench** | *Runs in parallel with `R1` / `R2`* | Extend `tokens.css` (switch/fader/LED/grid tokens); add `knob` variants (`pointer`, `miniknob`, `encoder`, `bipolar`, `stepped`); build `controls-basic.js` (`fader`, `selector` incl. `led_cycle`, `toggle`, `button` incl. `step_key`) & `controls-display.js` (`lcd_2line`, `seven_seg`, `fm_algo`, framing primitives); upgrade `/showcase/` into Control Catalog + Panel Sandbox. | Every v1 primitive renders cleanly across all 3 skins (`hardware`, `metal`, `vector`), `>=44px` touch targets, `jsc` passes 100%, interactive in `/showcase/`. |
| **`P2`** | **Part 1B — `patchscreen.panel/v1` Schema, Universal Renderer & Validator** | **Merges with Gate `R3`** *(16-slot unlock)* | Publish `schemas/patchscreen.panel.v1.schema.json`; remove temporary 16-slot cap in `ui/shell/store.js`; build universal `ui/stages/panel-renderer.js`; add Hub `GET /v1/instruments/{id}/panels` + CLI `patchscreen panel test`; ship `panels/emu_xl7.panel.yaml` proving full parity with [xl7-hardware-map.js](../ui/stages/xl7-hardware-map.js). | XL-7 renders identically from declarative YAML over the full 736-param schema; `patchscreen panel test` catches schema, missing-param, whitelist, and collision errors. |
| **`P3`** | **Part 1C — `AGENTS.md`, Korg MS2000 Dogfood & Public Launch** | *Post-`P2` (Marketing Ready)* | Author root `AGENTS.md` + `CLAUDE.md` + Copy-Paste AI-Noob prompt; **dogfood end-to-end** by asking an AI agent to build `profiles/korg_ms2000.synth.yaml` + `panels/korg_ms2000.panel.yaml` strictly from `AGENTS.md`; fix every friction point found; add `.github/workflows/validate-synth-pr.yml`; update `README.md`, `SYNTHS.md`, and `site/` positioning copy. | A fresh AI agent builds a valid, passing Korg MS2000 profile + panel from `AGENTS.md` alone; Browser Sandbox renders it live; PR CI gates pass automatically. |
| **`P4`** | **Part 2A — Inline Visual Panel Tweaker (`Edit` Mode)** | *Post-`P3` (Major Upgrade V1)* | Add quiet `Edit` button on Hardware View; copy-on-edit fork persisted via Hub `PUT /v1/instruments/{id}/panels/{id}` into SQLite `ui_views`; Control Inspector Drawer (full-schema param rebind, type/style/role/size/label/spans); drag + tactile iPad `←↑↓→` nudge moves; section manager; Undo/Redo; deterministic `Export .panel.yaml`. | User clicks `Edit` on an AI-drafted MS2000 panel, swaps knob styles/positions on desktop or iPad, clicks `Export .panel.yaml`, and exported YAML passes `patchscreen panel test` with minimal diff. |
| **`P5`** | **Part 2B — Full Visual Faceplate Studio & Community PR Loop** | *Later (Major Upgrade V2)* | `+ New Blank Panel` / `Duplicate` / `Import`; palette drag-to-cell with collision ghost preview; multi-viewport (`1440`/`1024`/`768`) + 3-skin preview switcher; clean-room local Reference Photo Trace Overlay; v1.5 primitives (`wheel`, `xy_pad`, `patch_bay`); CI headless PR screenshot preview bot. | Community members can craft, trace, preview, validate, and submit a faithful new synth faceplate with zero hand-written YAML or JS. |

---

## §9. Actionable Master TODO List for Next Steps

### Immediate Prerequisites (`P0` / Gate `R0`)
- [ ] Align `ui/tests/smoke-jsc.js` assertions to the 3 locked visual skins (`hardware`, `metal`, `vector`) so `jsc ui/tests/smoke-jsc.js` passes 100%.
- [ ] Fix `HubState::handle_daw_virtual_in` N× MIDI note-duplication bug (`crates/patchscreen-hub/src/server.rs`).
- [ ] Add honest profile `readiness` badge (`full` | `storage_stub` | `draft`) in `/v1/instruments` and UI switcher.
- [ ] Keep live hardware/DAW gates (`R1` live DIN E-MU XL-7 + `R2` Logic/Reason Total Recall) tracked on their parallel path in [TODO.md](../TODO.md).

### Part 1A — Official Hardware Control Design System (`P1`)
- [ ] Extend `ui/shell/tokens.css` with semantic tokens for switch bats/rockers, fader grooves, illuminated step-key LEDs (`red`, `amber`, `green`, `off`), silkscreen header bars, and subtle Edit Mode snap-grid guides across all 3 skins (`hardware`, `metal`, `vector`).
- [ ] Extend `ui/components/knob.js` with `style` variants (`skirted`, `pointer`, `miniknob`, `encoder`) and `mode` variants (`unipolar`, `bipolar` center-detent, `stepped` discrete ticks + radial labels).
- [ ] Create `ui/components/controls-basic.js` implementing `fader` (`vertical`, `horizontal`, `compact_bank`), `selector` (`rotary_detent`, `segmented`, `led_cycle` + built-in SVG waveform/filter icon set), `toggle` (`bat_vertical`, `rocker`, `slide_switch`), and `button` (`latching`, `momentary`, `step_key`), upholding all 6 Design System contracts (`>=44px` hit target, Safari-12 `ES2017`, `touchcancel`, ARIA, `escapeHtml`, `updateControlLive`).
- [ ] Create `ui/components/controls-display.js` implementing `display` (`lcd_2line`, `seven_seg`, spec-driven wrappers for `curve_filter`, `curve_env`, `mod_matrix`, and `fm_algo`) plus structural/silkscreen primitives (`section`, `tab_group`, `divider`, `spacer`, `silkscreen_label`, `signal_arrow`, `led_indicator`).
- [ ] Update `ui/components/components.css` with responsive CSS Grid (`grid-gap`, zero Flexbox `gap`) styles for all control primitives and structural boxes.
- [ ] Upgrade `ui/showcase/index.html` + `ui/showcase/showcase.js` into the **Design System Catalog** (all variants × states × 3 skins) and **Browser Panel Sandbox** (paste/drop `.panel.yaml`/`.panel.json` live preview + plain-English error list).
- [ ] Expand `ui/tests/smoke-jsc.js` to render, bind, and syntax-check every new primitive and verify zero Safari-12 violations.

### Part 1B — Declarative Schema, Universal Renderer & Validator (`P2`)
- [ ] Author `schemas/patchscreen.panel.v1.schema.json` covering all v1 primitives, rack-grid layout rules, `verification.panel_fidelity` enum, and hygiene constraints.
- [ ] Remove the temporary 16-slot ceiling in `ui/shell/store.js` (dynamic dense slots driven by `/v1/instruments/{id}/schema` + active `HardwareOverlay` extensions — aligned with Gate `R3`).
- [ ] Create `ui/stages/panel-renderer.js` consuming any compiled `patchscreen.panel/v1` blueprint, hydrating parameters from schema, handling responsive Desktop/iPad/Compact reflow, updating displays at `60 fps` inside `onDragValue`, and keeping Play Mode 100% calm.
- [ ] Update `ui/shell/index.html` load order and document the updated classic-script count invariant (`e2e_server.rs` + `docs/ui-component-plan.md`).
- [ ] Add Rust Hub panel loader & endpoints (`crates/patchscreen-core/src/panel.rs` + `GET /v1/instruments/{id}/panels` serving YAML compiled to JSON from `panels/` merged with SQLite `ui_views`).
- [ ] Implement `patchscreen panel test <path/to/panel.yaml>` CLI validator (schema check, 100% param referential integrity, Design System whitelist, grid bounds/collision check, security/clean-room hygiene check, mapped-param coverage report).
- [ ] Author `panels/emu_xl7.panel.yaml` and verify full visual + functional parity with [ui/stages/xl7-hardware-map.js](../ui/stages/xl7-hardware-map.js) (keeping the legacy stage only until parity sign-off, then deprecating).

### Part 1C — `AGENTS.md`, Korg MS2000 Dogfood & AI-Noob Launch (`P3`)
- [ ] Write root `AGENTS.md` (repo orientation, inviolable zero-JS/clean-room rules, component cheat sheet, 5-step build recipe, self-healing validator error guide, PR checklist).
- [ ] Write short root `CLAUDE.md` (and optional `.cursor/rules/synth-panels.mdc`) pointing directly to `AGENTS.md` so all coding agents auto-discover it.
- [ ] Create a one-click **"Build My Synth" Copy-Paste Prompt** for Tier 1 AI-noobs (usable in browser Claude/ChatGPT with zero CLI).
- [ ] **Dogfood test:** Run a fresh AI agent session instructed **only** via `AGENTS.md` to build `profiles/korg_ms2000.synth.yaml` + `panels/korg_ms2000.panel.yaml` (using public MIDI specs). Document and fix every ambiguity discovered in `AGENTS.md`, the schema, or the component library!
- [ ] Add `.github/workflows/validate-synth-pr.yml` running `profile test`, `panel test`, `jsc` syntax check, clean-room binary guard, and posting a structured PR summary comment.
- [ ] Update `.github/ISSUE_TEMPLATE/synth_request.yml` (or add a `panel_submission.yml` template) so Tier 1 AI-noobs can drop validated YAML files without Git CLI.
- [ ] Add Two-Axis Verification Badges (`Protocol Readiness` × `Panel Fidelity`) to [SYNTHS.md](../SYNTHS.md) and UI switcher tooltips.
- [ ] Update flagship messaging on [README.md](../README.md), [SYNTHS.md](../SYNTHS.md), and [marketing-site-plan.md](marketing-site-plan.md) highlighting the AI-friendly Hardware Control Design System.

### Part 2A — Inline Visual Panel Tweaker (`P4`, Roadmapped)
- [ ] Add quiet **`Edit`** button on Hardware View (Play Mode stays completely uncluttered).
- [ ] Add Hub `PUT /v1/instruments/{id}/panels/{panel_id}` + `DELETE` (reset to official) persisting non-destructive user copies in SQLite `ui_views` (`localStorage` fallback in Demo mode).
- [ ] Build `Edit` Mode toolbar (`[+ Control]`, `[+ Section]`, `[Undo|Redo]`, `[Export YAML]`, `[Done]`) and slim **Inspector Drawer** (searchable param rebinder, `type`/`style`/`mode`/`size`/`label`/`role`/`colSpan`/`rowSpan`, Duplicate/Delete).
- [ ] Implement pointer drag-to-cell snapping **plus** tactile **`← ↑ ↓ →`** directional nudge buttons (iPad Safari-12 safe) with real-time collision prevention.
- [ ] Implement section editing (add/remove/rename, `colSpan`, internal `cols`, reorder, default visibility toggle).
- [ ] Implement deterministic key-ordered `.panel.yaml` exporter (`Export File` + `Copy YAML`) producing minimal, git-diff-friendly YAML passing `patchscreen panel test`.

### Part 2B — Full Visual Faceplate Studio & Community PR Loop (`P5`, Roadmapped)
- [ ] Add `+ New Blank Panel`, `Duplicate Official Panel`, and `Import .panel.yaml` inside `Edit` Mode / `Utility → Configs & Views`.
- [ ] Add drag-from-palette control creation with live snap-cell collision ghost preview.
- [ ] Add multi-viewport simulator (`Desktop 1440` | `iPad 1024` | `Compact 768`) + instant 3-skin preview switcher inside Edit Mode.
- [ ] Build clean-room **Local Reference Photo Trace Overlay** (`FileReader` strictly in volatile browser memory — never saved to disk/DB/YAML) with opacity, scale, and alignment sliders.
- [ ] Add `v1.5` specialized primitives: `wheel` (`pitch_wheel`, `mod_wheel`, `xy_pad`, `joystick`) and `patch_bay` / `patch_jack` for semi-modular synths.
- [ ] Add GitHub Actions headless screenshot preview bot posting rendered renders across `hardware`/`metal`/`vector` skins on synth panel PRs.

---

## §10. Open Product & Technical Decisions for Sign-Off

Please confirm these 4 choices before starting `P1` implementation:

| # | Decision | Options | Recommendation |
| :-: | :--- | :--- | :--- |
| **1** | **Execution order vs. Gates `R1`/`R2`** | *(A)* Finish 1–2 day `R0` first, then run `P1` Design System & `AGENTS.md` **in parallel** with `R1` live XL-7 DIN testing<br>*(B)* Pause all UI/Design System work until `R1` + `R2` finish | **(A)** — `P1` is pure zero-Node UI/schema work that unblocks community hype and Korg MS2000 testing immediately without delaying hardware verification. |
| **2** | **Canonical Panel File Format** | *(A)* `panels/*.panel.yaml` canonical (compiled to JSON by Hub + lightweight zero-Node YAML/JSON parser in Browser Sandbox)<br>*(B)* `panels/*.panel.json` only | **(A)** — YAML matches `profiles/*.synth.yaml`, is dramatically easier for AI agents and humans to read/comment/diff, and compiles trivially to JSON for the browser. |
| **3** | **First AI-Dogfood Synth (alongside XL-7 migration)** | *(A)* **Korg MS2000 / MS2000R** (VA synth: knobs, LED-cycle wave selectors, switches, 2-line LCD, 16-step mod seq)<br>*(B)* **Korg MS-20 / MS-20 mini** (semi-modular, heavier patch-bay focus) | **(A)** — Confirm exact model (`MS2000` vs `MS2000R` vs `MS-20`). The **MS2000** is ideal because it exercises nearly every v1 Design System primitive immediately and has clean public MIDI specs. |
| **4** | **`ui/shell/index.html` Script Count Invariant** | *(A)* Bundle new Design System primitives into **3 cohesive ES2017 files** (`controls-basic.js`, `controls-display.js`, `panel-renderer.js`) and update the 15-script invariant once<br>*(B)* One JS file per control primitive (~10+ new `<script>` tags) | **(A)** — Keeps classic Safari-12 HTTP script loading fast, minimal, and maintainable while keeping code modular. |

---

## §11. Post-MVP Extension — Dedicated Controller Companion Panels (Clean-Room 3-File Boundary)

The post-MVP **Dedicated Hardware MIDI Controller Programmer Mode** ([DEDICATED-CONTROLLER-PROGRAMMER-INVESTIGATION.md](DEDICATED-CONTROLLER-PROGRAMMER-INVESTIGATION.md)) reuses `patchscreen.panel/v1`, `panel-renderer.js`, and `panel-editor.js` directly **without weakening Rule #1 in `AGENTS.md`** by enforcing a clean-room **3-file boundary**:

| File | Schema | Responsibility | Forbidden Contents |
| :--- | :--- | :--- | :--- |
| **`controllers/<box>.controller.yaml`** | `patchscreen.controller/v1` | Physical controller hardware truth (CCs, LED-ring feedback rules, RGB colors, bank buttons) | Synth parameter names, pixel layouts |
| **`maps/<synth>_on_<box>.map.yaml`** | `patchscreen.controller_map/v1` | Assignments across pages `A–D` linking physical controls to canonical profile `param` IDs + `part_target` | Pixel layouts, custom JS/CSS |
| **`panels/<box>_<synth>.panel.yaml`** | `patchscreen.panel/v1` *(unchanged)* | Pure companion scribble-strip grid layout (`4×4`, `8×2`, `8×3 + 8 faders`, `tab_group` pages `A–D`, formatted units) | **Zero MIDI bytes, zero CCs, zero SysEx, zero JS/CSS** |

Because `.panel.yaml` stays 100% layout-only, both AI agents and `panel-editor.js` can generate and polish controller scribble-strip screens using the exact same validator (`patchscreen panel test`) and PR CI pipeline already shipped on `HEAD`.
