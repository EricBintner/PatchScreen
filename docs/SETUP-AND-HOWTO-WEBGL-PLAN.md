# PatchScreen — IKEA-Style WebGL Setup Guide, Evolution & Future "How To" Plan

> **Status:** Complete 7-Phase Evolution Documented — Phases 1–6 committed locally (`c5c95f1`, `1df01b5`, `d2d47af`, `84c3af6`); **Phase 7** (Focused Progressive 3-Scenario Showcase, Fixed Cast, Rack Completeness, 50% Contextual Opacity, Role-Based Labels & Minimal Chrome) was verified and live on `/setup/` until the scene-clarity redesign replaced it (see "Superseded in part" below).  
> **Date:** December 2026  
> **Live Route:** `/setup/` (`site/setup/index.html`)  
> **Git Template Snapshot:** Commit `1df01b5` preserves the earlier 2-guide wiring-manual state (`01 · Single Synth` + `02 · Two Synths + iPad`, `$5` cable check, rear `OUT → IN` crossover plumbing) as a parked starting template for future `/how-to/` recipes.  
> **Companion Docs:** [BRAND-AND-LOGO-HANDOFF.md](BRAND-AND-LOGO-HANDOFF.md) · [CUSTOMER-ENTRY-AND-SETUP.md](CUSTOMER-ENTRY-AND-SETUP.md) · [CASE-STUDY-PAGE-HANDOFF.md](CASE-STUDY-PAGE-HANDOFF.md) · [marketing-site-plan.md](marketing-site-plan.md) · [01-linguistics-and-terminology-audit.md](ux-review/01-linguistics-and-terminology-audit.md) · [PLAN.md](PLAN.md) · [SPEC.md](SPEC.md) · [../site/README.md](../site/README.md) · [../SYNTHS.md](../SYNTHS.md) · [../TODO.md](../TODO.md)  
> **Superseded in part (2026-12-26):** `/setup/` was redesigned after Phase 7, and the live scene follows [SETUP-SCENE-CLARITY-DESIGN.md](SETUP-SCENE-CLARITY-DESIGN.md). The body below is left as written, so read it with this guide:
>
> **History — describes the Phase 7 page, not the live one**
> - Wherever "live", "current state" or "Phase 7" is used of `/setup/`: section 1 and 1.1 (including the list of automated assertions), section 4 (the file tree and its line counts, the 9-actor and 10-cable inventories, the 4.3 scenario table and the 4.4 invariants), and the line-number links into `site/src/setup/` throughout.
> - Scenario ids and labels (`classic-synth` / `local-devices` / `daw-workflow`, `Main Synth · MIDI Hub`, `Aux Synth · Wireless`), the per-scenario pills (`MIDI Keys` / `Drum Pad`, `Studio` / `Rear Ports`), `controllerVariant`, the drum-pad controller and the `largeKeys1` / `keys1Hub` / `audio2Direct` parts.
> - The `2D | 3D` toggle (2.4, 7.3, 7.4), the `detailActive` orbit gate (3) and the `Rear Ports` view. Orbit is now offered only at the "How it connects" detail level.
> - The dot-only signal legend, and the usage rules for the two accents in 2.2: colour no longer encodes transport (hardware MIDI versus wireless, controllers and the DAW link). It marks which screen belongs to which synth; cables are graphite. The hex values and `PALETTE` keys in that table are unchanged.
> - In section 5, the role chips and variation pills named in law 5 and the "hub" wording in laws 2 and 4. The truths themselves still hold.
>
> **Still holds**
> - The rendering style and recipe (2.1, 2.3) and the pre-allocated chip pool (2.4).
> - The camera maths (section 3: orthographic rest, the depth-matched perspective blend, bounded orbit, aspect auto-fit) and the responsive spread curve (3.1).
> - The hardware and product laws in section 5: nothing touches the tablet, audio goes straight from the synth, one computer owns a synth's MIDI port, and UI copy never names colours, numbers or camera modes.
> - The `/how-to/` roadmap and parked work (section 6), and the build, SSR and lint rules (7.1, 7.2).

---

> **External Reviewer Brief:** Start with **[SETUP-PAGE-HANDOFF.md](SETUP-PAGE-HANDOFF.md)** for a concise, jargon-free overview of the founder's intentions, the 6 creative rules, the 3 live scenarios, and what to review vs. what is intentionally parked. Keep this document as the deep WebGL, shader, camera-math, QA, and `/how-to/` engineering reference.

## 1. How We Got Here — The Complete 7-Phase Narrative

Rather than arriving at the current `/setup/` page in one jump, the design evolved through seven deliberate passes driven by seeing real WebGL frames in headless Chrome and live browser inspection:

| Phase | Git State | What Changed | Key Insight / Decision |
| :--- | :--- | :--- | :--- |
| **Phase 1 — IKEA Proof of Concept** | Committed at `c5c95f1` | Added `/setup/` Vite MPA entry, lazy `three@0.188.0` engine (`0 KB` WebGL on `/`), flat matte HLR fills (`polygonOffset`), instanced screen-space `EdgesGeometry` + inverted-hull outlines, SSR prerender parity, `prefers-reduced-motion` SVG fallback, and initial 5-step single-synth guide. | Proved a single continuous Three.js scene can read like a razor-sharp 2D Braun/IKEA technical plate at 60 fps with zero PBR or post-FX. |
| **Phase 2 — 3D Detail & Form Factors** | Included in `c5c95f1` | Added depth-matched `computeBlendedProjectionMatrix` (ortho ↔ perspective matrix lerp with zero framing jump), bounded drag-to-orbit (`±38°` / `±22°`), timeline + clickable 3D detail views (`02`, `03.c`, `04`), procedural `Groovebox` / `Rack` / `Keys` synth variants, and `/` Hero & Closing CTAs. | Pure orthographic carries the 2D graphic feel; perspective is strongest when unlocked on demand for inspecting recessed rear ports or studio depth. |
| **Phase 3 — Dual-Synth + iPad & "Why Torn"** | Committed at `1df01b5` + `d2d47af` | Built `SETUP_GUIDES` switching between `01 · Single Synth` and `02 · Two Synths + iPad` (`2-PORT MIDI`, 4 nested zero-crossing DIN U-loops, twin direct ¼" audio, cable-free wireless iPad) and documented the full engine & `/how-to/` plan. | **Strategic realization:** Stacking more step-by-step wiring tabs onto `/setup/` would overwhelm first-time visitors. Preserved `1df01b5` in git as our **parked `/how-to/` wiring-manual template** and freed `/setup/` to focus on crisp storytelling. |
| **Phase 4 — 4-Chapter Marketing Storytelling Pivot** | Committed at `84c3af6` | Streamlined `/setup/` into **one unified 4-chapter narrative**: `01` 1:1 Screen → `02` Dedicated 1:1 Screens (Filter vs. 4-stage ADSR readouts) → `03` One Central MIDI Hub (DAW recall + unobstructed symmetric rear DIN wings) → `04` Full Dual-Keyboard Rig (iPad slides out, dual 61-key master keyboards + optional overhead `+ Sidecar`). Added oscilloscope cyan (`#1496B8` / `#29B6D8`) and calm Braun signal restraint (`pulse: 'none'` on settled wires). | Replacing plumbing chores (`$5` dongle lecture, `OUT → IN` wiring quizzes) with **1:1 hardware-to-screen pairing** and **calm visual hierarchy** made the page immediately legible as product storytelling. |
| **Phase 5 — Dieter Rams Anti-Redundancy & Declutter Pass** | Committed at `84c3af6` | Replaced passive `2D Ortho` / `3D Detail` badge with a single interactive **`2D | 3D`** toggle; removed color names from UI copy (`dot + role` legend only); stripped wordy stickers (`SYNTH`, `19" RACK`, `KEYS`, `MASTER KEYS`, `OLD USB`) from 3D meshes; converted all callout chips to **single-line (`sublabel: ''`)**; trimmed chapter cards down to `eyebrow` + `<h2>` + `<p>` + subsection pills; removed duplicate `Synth 2:` pickers, `checks`, `tip`, `summary` boxes, and per-card footers; cleaned closing CTA repetition. | `sections.js` shrank from `520 → 123` lines and `sceneState.js` from `2,317 → 947` lines. Every pixel on screen now earns its place. |
| **Phase 6 — Responsive Large-Screen Spatial Scaling** | Committed at `84c3af6` | Added `computeStageSpread(stageWidthPx)` (`spread ∈ [0, 1.25]`, `0` on SSR/mobile `<= 560px`), uncapped full-width desktop split grid with fixed-measure story rail, instant-snap resize updates vs. GSAP chapter tweens, constant-weight Wi-Fi arcs, proportional `usb` corridor routing, and a `36 × 36` perimeter-fade drafting grid. | Preserves compact/mobile `390×844` layout 100% identically while giving desktop/ultrawide (`1280px → 2560px+`) generous desk breathing room without stretching hardware meshes. |
| **Phase 7 — Focused Progressive 3-Scenario Showcase & Minimal Chrome** | Live on `/setup/` *(committed on `main`)* | Replaced the 4 numbered linear chapters (`← Prev` / `Next →`, `ArrowLeft`/`ArrowRight`, `01`–`04`, `<ol>`) and `"Overhead"` camera-mode pills with **3 non-linear progressive scenarios** (`classic-synth`, `local-devices`, `daw-workflow`), removed `SYNTH_FORM_FACTORS` / top-right switcher, duplicate header scenario nav, bottom-left title repeat, and self-obvious controller callout chips, added the `drumpad` 4×4 MIDI Drum Pad controller + rear-panel `midiOut` sockets, routed `keysRight` in front of `2-PORT MIDI`, narrowed/lifted `wifiLink` (`-0.17π..+0.17π`, `y = 0.42`), enforced **Rack Completeness** with `controllerVariant` carry-over, and introduced **50% contextual opacity** (`0.5` meshes + `0.58` muted chips) for supporting gear. | Linear step-by-step wizards belong strictly in future `/how-to/` guides (parked at `1df01b5`). `/setup/` now showcases one crisp, jumpable progressive cast (`Keyboard` → `+19" Rack, 50% controller & wireless iPad` → `+50% DAW`) with a single centered Scenario Switcher bar. |

### 1.1 Why `/setup/` Is Structured This Way (Current State)
- **MPA Route Isolation:** `/setup/` builds as its own HTML entry (`setup/index.html`). The landing page `/` loads **0 KB** of WebGL (`three@0.188.0` is dynamically imported only inside `useEffect` in [`SetupCanvas.jsx`](../site/src/setup/SetupCanvas.jsx#L199-L238)).
- **Bundle Footprint:** Lazy `createSetupEngine-*.js` chunk ≈ `634 kB` raw / `161 kB` gzip (`three@0.188.0` core + procedural meshes + shaders + GSAP hooks). Zero `.glb`/`.gltf` assets, zero Draco WASM, zero webfont downloads.
- **SSR & Reduced-Motion Parity:** Node prerender (`scripts/prerender.mjs`) emits `<header>`, `<main>`, `<footer>` with full semantic HTML and minimal World B inline SVGs ([`SetupStaticFallback.jsx`](../site/src/setup/SetupStaticFallback.jsx)). Never emits `data-story-stage`. `prefers-reduced-motion: reduce` and WebGL failures degrade cleanly to the same interactive SVG fallback.
- **Automated Quality Gate:** `npm test` (Vitest 4), `npm run lint` (ESLint 10), and `npm run build` all pass clean, including automated assertions for the fixed progressive 3-scenario cast, **Rack Completeness Law**, `controllerVariant` carry-over, **50% Contextual Hierarchy Law**, zero controller callout chips, banned internal jargon, banned color/projection terms (`vermilion`, `cyan`, `ortho`, `overhead`), responsive spread monotonicity, matrix focus-plane invariance, and the wireless iPad zero-cable law ([`sections.test.js`](../site/src/setup/__tests__/sections.test.js)).

---

## 2. Visual Grammar — "World B IKEA Technical Plate in One WebGL Scene"

### 2.1 Creative Synthesis & Anti-References
The aesthetic fuses three references aligned with [BRAND-AND-LOGO-HANDOFF.md](BRAND-AND-LOGO-HANDOFF.md):
- **Braun / Dieter Rams & Teenage Engineering:** Satin bead-blasted anodized aluminum ground, machined hairline seams, deep graphite ink, zero chrome, zero redundant labels ("as little design as possible").
- **Classic IKEA Assembly Manuals:** Oversimplified geometric hardware, wordless visual logic, numbered steps, clear silhouettes readable from front 3/4, rear 3/4, and top-down overhead.
- **Architectural Drafting Plates:** Parallel orthographic rays, subtle `0.5`-unit / `2.0`-unit blueprint grid fading in only on overhead views, crisp corner registration ticks framing the stage.

**Explicit Anti-References (Never Add):** PBR lighting/shadows, specular reflections, bloom/glow post-processing, dark-mode neon gradients, glassmorphism, floating dust particles, or photorealistic `.glb` textures.

### 2.2 World B + Strategic Signal Color Tokens
Mirrored between [`site/src/tokens.css`](../site/src/tokens.css) and `PALETTE` in [`site/src/setup/webgl/materials.js`](../site/src/setup/webgl/materials.js#L22-L38):

| Role | Hex | Token / `PALETTE` Key | Usage Rule |
| :--- | :---: | :--- | :--- |
| **Ground & Primary Chassis Fill** | `#D2D7DE` | `--color-canvas` / `canvas` | Page ground behind transparent canvas, matte hardware faces, cable gap-bridge halos. |
| **Secondary Flat Plane** | `#C6CCD4` | `--color-raised` / `raised` | Side cheeks, recessed top bands, monitor cabinets, raised panels. |
| **Recessed Well** | `#B4BBC5` | `--color-well` / `well` | Rear socket bays, keyboard beds, top vent slits, `$5` dongle prop (when used). |
| **Minor Grid & Hairlines** | `#9AA2AE` | `--color-hairline` / `hairline` | Minor overhead grid (`0.5`-unit step), card borders, subtle seams. |
| **Major Grid & Ghosted Lines** | `#737B87` | `--color-hairline-strong` / `hairlineStrong` | Major overhead grid (`2.0`-unit step), bypassed/ghosted `audioDirect` leads. |
| **Primary Ink Linework** | `#1E2228` | `--color-ink` / `ink` | Crease edges, inverted-hull silhouettes, settled physical cables (`pulse: 'none'`), typography, active `2D | 3D` and form-factor pills. |
| **Secondary Ink** | `#464E59` | `--color-ink-secondary` / `inkSecondary` | Secondary copy, muted labels, inactive LEDs. |
| **Hardware MIDI Accent** | `#D94E28` | `--color-accent` / `accent` | **Strategic only:** active hardware MIDI cables/port rings, `Main Synth` OLED readout accent, active knob ring, `Main Synth · MIDI Hub` / active indicators, `✗` warnings. *(Never named `"vermilion"` in UI copy.)* |
| **Accent Foreground Ink** | `#FFFFFF` | `--color-accent-ink` / `accentInk` | High-contrast text on `#D94E28` chips, pills, and CTAs. |
| **Hub-Routed Routing Accent** | `#1496B8` | `PALETTE.cyan` *(light)* | **Strategic only:** wireless Wi-Fi arcs, outer-perimeter/aisle controller cables (`keys1Hub`/`keys2Hub`), dashed DAW virtual MIDI link (`dawVirtual`), active controller dots, and `Aux Synth · Wireless` chips. *(Never named `"cyan"` in UI copy.)* |
| **OLED Cyan Readout Accent** | `#29B6D8` | `PALETTE.oledCyan` *(dark)* | High-contrast oscilloscope readout accent on `#0C0F13` dark glass for **`Aux Synth` & wireless iPad** envelope nodes and mod bars, visually separating the wireless aux station from the `Main Synth`'s `#D94E28` readout. |
| **Recessed OLED Glass** | `#0C0F13` | `--color-oled` / `oled` | Synth/laptop/tablet/DAW displays, recessed DIN socket bores, jack holes, rack slots. |
| **OLED Border / Frame** | `#383F49` | `--color-oled-border` / `oledBorder` | Display bezels, USB port frames, DAW track dividers. |
| **OLED Primary Readout** | `#EEF2F6` | `--color-oled-ink` / `oledInk` | Crisp off-white curves, DIN pin dots, piano white keybeds, DAW clip blocks. |
| **OLED Muted Readout** | `#8E98A6` | `--color-oled-muted` / `oledMuted` | Readout baselines, inactive traces, alternating DAW clips. |
| **Check Indicator** | `#1F6E56` | `--color-sync` (CSS) | `✓` indicator dots when used in checklist recipes (`ok` chip tone). |

> **Calm Signal Restraint (Phase 4 Rule):** Settled physical cables sit in **solid graphite `#1E2228` with `pulse: 'none'`**. Never animate pulses on every cable simultaneously — reserve motion strictly for the active narrative signal so the page feels like a calm Dieter Rams instrument rather than a pinball machine.

### 2.3 Single-Pass Forward Rendering Recipe (Zero Post-FX)
Configured in [`createSetupEngine.js`](../site/src/setup/webgl/createSetupEngine.js#L33-L41):
- `new WebGLRenderer({ canvas, antialias: true, alpha: true, powerPreference: 'high-performance' })`
- `outputColorSpace = SRGBColorSpace`, `toneMapping = NoToneMapping` (preserves exact `#D2D7DE`, `#D94E28`, `#1496B8` hexes), `setClearColor(0x000000, 0)` (transparent over CSS `bg-canvas` so `App.jsx`'s subtle `0.025` aluminum `NoiseOverlay` tooth unifies page and 3D stage).
- Every custom `ShaderMaterial` sets `toneMapped: false` and ends with `#include <colorspace_fragment>`.
- Native MSAA preserved (beats MRT Sobel post-processing on older Intel integrated GPUs).

#### Flat Matte HLR Fills & Hybrid Crisp Ink Linework
- **HLR Fills (`createFlatFillMaterial`, [`materials.js`](../site/src/setup/webgl/materials.js#L48-L60)):** `MeshBasicMaterial` with `polygonOffset: true` (`1.5, 1.5`), explicit `side: options.side ?? FrontSide`, and dynamic `depthWrite = next > 0.12` during actor fades so ghosted devices never punch depth holes.
- **Boxy Creases (`createThickEdges`, [`materials.js`](../site/src/setup/webgl/materials.js#L130)):** Bypasses WebGL's `1px` `gl.lineWidth` clamp on macOS/Metal by extracting `EdgesGeometry(geo, thresholdAngle)` segments into `InstancedBufferAttribute`s and expanding 2-triangle screen-space quads using shared `uResolution` (DPR-independent CSS px weights, `halfWidth * 0.42` end caps, `depthBias: 0.00045`).
- **Curved Silhouettes (`createOutlineMaterial`, [`materials.js`](../site/src/setup/webgl/materials.js#L248)):** `BackSide` inverted-hull extrusion scaling by `clipPos.w` so outline thickness stays exact in both orthographic (`w = 1`) and blended perspective (`w > 1`) projection matrices.

### 2.4 Pre-Allocated DOM Callout Pool & Minimal `2D | 3D` Stage Chrome
- **Zero-React-Re-Render Chips ([`SetupCanvas.jsx`](../site/src/setup/SetupCanvas.jsx#L3-L177)):** `MAX_CHIPS = 10` pre-allocated DOM nodes mutated directly via refs (`translate3d`) and deduplicated by `lastAnchorSig`. Supports `ink`, `accent` (`#D94E28`), `cyan` (`#1496B8`), `ok`, and `ban` tones with white high-contrast foreground text on both `accent` and `cyan` chips (`text-white/90` sublabel fallback kept supported even though Phase 5 enforces `sublabel: ''` on `/setup/`). **Phase 7 muted state:** `createSetupEngine.js` marks an anchor `muted = Boolean(c.muted || actor.getOpacity() <= 0.62)` and includes it in `sig`; `SetupCanvas.jsx` renders muted chips at `opacity: 0.58` (tracked via `el.dataset.muted`) so labels on 50%-opacity peripherals visually recede alongside their hardware.
- **Minimal Top-Left Chrome ([`SetupCanvas.jsx`](../site/src/setup/SetupCanvas.jsx#L395-L435)):** Single compact **`2D | 3D`** segmented toggle wired directly to `onToggleDetail` (`onPointerDown` stops propagation so drag-orbit never hijacks button clicks). Always directly interactive (no locked overhead `2D` state), and shows `Drag to orbit` on `sm:` and above only when `3D` is active.

---

## 3. Camera Rig, Ortho-to-Perspective Matrix Blend & Framing Math

- **Default (`perspFactor = 0`):** Pure orthographic projection keeps parallel lines strictly parallel — zero wide-angle distortion across wide dual-column rigs.
- **No `"Overhead"` Pills on `/setup/` (Engine Retained for `/how-to/`):** Following the founder's pill-semantics rule (§4.4), `/setup/` removed `local-overhead` / `daw-overhead`, locking `gridOpacity = 0` and `isOverhead = false` in `sceneState.js`. The underlying `89.5°` blueprint-grid renderer (`createDraftingGrid`, `elevationDeg: 89.5`) remains available in `cables.js` / `createSetupEngine.js` for future `/how-to/` wiring recipes.
- **Depth-Matched Perspective Blend (`computeBlendedProjectionMatrix`, [`sceneState.js`](../site/src/setup/sceneState.js#L691)):**
  - Given `aspect`, `frustumHeight`, `distance` ($d$), `near` (`0.5`), `far` (`80`), and `perspFactor` ($t \in [0, 1]$):
  - `halfH = frustumHeight / 2`, `halfW = halfH * aspect`, `depthRange = far - near`, focal scale `f = d / halfH` (equivalent to $\text{fov} = 2 \arctan(\text{halfH} / d)$).
  - Orthographic matrix $O$ and perspective matrix $P$ are blended element-wise ($M_i = (1 - t) O_i + t P_i$), snapping strictly to $O$ for $t \le 0.0001$ and $P$ for $t \ge 0.9999$.
  - **Why not dolly-zoom (`fov → 0.5°`)?** Collapses depth-buffer precision and z-fights fills/edges. Blending $O \leftrightarrow P$ keeps `near/far` constant and guarantees **exact NDC $(x, y)$ invariance at the focus plane $z = -d$** for every $t$ (verified in [`sections.test.js`](../site/src/setup/__tests__/sections.test.js#L271)).
- **Bounded Drag-to-Orbit:** Active when `detailActive === true`, clamped to `±38°` yaw / `±22°` pitch in `SetupCanvas.jsx` (`±40° / ±24°` engine clamp), auto-resetting to `{0, 0}` on exit. Shortest-angle interpolation (`shortestAngleTarget`) keeps front↔rear orbits smooth.
- **Aspect-Ratio Auto-Scaling (`getEffectiveFrustumHeight`, [`createSetupEngine.js`](../site/src/setup/webgl/createSetupEngine.js#L127-L135)):** Uses `minAspect = miscState.isOverhead ? 1.28 : 1.65`, scaling `baseHeight * (minAspect / Math.max(aspect, 0.55))` on narrower desktop split panes (`aspect ≈ 1.17`) and `390px` mobile viewports (`aspect ≈ 1.08`) so wide rigs never clip horizontally while overhead blueprints still fill the frame cleanly.

### 3.1 Phase 6 — Responsive Large-Screen Spatial Scaling
Rather than uniformly scaling meshes up on wide monitors (which makes hardware look chunky and wastes desk spacing), Phase 6 keeps hardware sizes locked and smoothly opens up world-space `X`/`Z` gaps and camera distances as the stage widens:

- **Spread Curve (`computeStageSpread(stageWidthPx)` in [`sceneState.js`](../site/src/setup/sceneState.js)):**
  - `!Number.isFinite(stageWidthPx) || stageWidthPx <= 560` → `0` (SSR and compact/mobile `390×844` stay 100% identical to Phase 5).
  - `560px..1160px` → linear ramp `0 → 1.0`.
  - `> 1160px` → gentle ultrawide extension capped at `1.25` (`1 + ((w - 1160) / 560) * 0.25`).
  - `resolveScenePose({ ..., spread = 0 })` interpolates actor `X`/`Z` positions and camera `target`/`distance`/`frustumHeight` across all 3 scenarios and exposes `spread` on the pose object.
- **Full-Width Desktop Split Grid ([`SetupGuide.jsx`](../site/src/setup/SetupGuide.jsx)):** Drops `lg:max-w-[1600px] lg:mx-auto` in favor of `w-full lg:grid lg:grid-cols-[minmax(0,1fr)_380px] xl:grid-cols-[minmax(0,1fr)_430px] 2xl:grid-cols-[minmax(0,1fr)_470px]`, pairing an uncapped stage canvas with a fixed-measure story rail (`max-w-[30rem]` prose). A `ResizeObserver` tracks the stage width (quantized & hysteresis-guarded) to feed `spread` without thrashing React state.
- **Instant-Snap Resize vs. Smooth Transitions ([`SetupCanvas.jsx`](../site/src/setup/SetupCanvas.jsx#L48-L52)):** Tracks `getPoseKey(pose)` (`sectionId|subsectionId|detailActive|largeKeys2.variant`). When only `pose.spread` changes during window resizing, the canvas calls `engine.setPose(pose, { immediate: true })` so devices track the window edge instantaneously; changing scenario, subsection, `2D | 3D`, or controller variant still triggers smooth GSAP transitions.
- **Scale-Safe Cables, Wi-Fi Arcs & Drafting Grid ([`cables.js`](../site/src/setup/webgl/cables.js)):**
  - **Proportional `usb` corridor routing:** Replaces fixed `±Z` offsets with `0.36` / `0.56` interpolation along the `interface → computer` Z span so the lead stays centered across every spread.
  - **Constant-weight `wifiLink` arcs:** Widens `RingGeometry` inner radius (`0.72..1.0`, `36` segs), passes polar `vRadius = length(position.xz)` in the vertex shader (leaving planar `vUv.x` intact for the 9-dash pattern), and updates `uInnerRatio = clamp(1 - 0.075 / radius, 0.72, 0.985)` each frame so arc stroke thickness stays visually constant as waves span wider desks.
  - **`36 × 36` perimeter-fade drafting grid:** Expands `half` from `9 → 18` and multiplies `uOpacity` by `smoothstep(17.8, 12.5, max(abs(vWorldXZ.x), abs(vWorldXZ.y)))` so ultrawide overhead and 3D views never show a hard grid edge.

---

## 4. Live Codebase Reference — 9 Actors, 10 Cables & Dual Readouts

Coordinate convention: desk floor is `y = 0`, **`+Z` faces front viewer** (azimuth `0°`), **`-Z` is rear** (all 5-pin DIN & ¼" audio jacks). Source files live under [`site/src/setup/`](../site/src/setup/):

```text
site/src/setup/
├── sections.js                # 84 lines — 9 ACTOR_IDS, 10 CABLE_IDS, 3 fixed-cast SECTIONS (no SYNTH_FORM_FACTORS)
├── sceneState.js              # 736 lines — Pure resolveScenePose(controllerVariant, spread), computeBlendedProjectionMatrix()
├── SetupGuide.jsx             # 397 lines — Split stage, single centered bottom Scenario Switcher, dot-only legend, CTA
├── SetupCanvas.jsx            # 438 lines — Lazy Three.js mount, direct 2D|3D toggle, drag-orbit, muted DOM chip pool
├── SetupStaticFallback.jsx    # 433 lines — Fixed-cast 3-scenario World B SVG fallback (role labels, wide iPad gap)
├── webgl/
│   ├── materials.js           # 501 lines — World B + cyan PALETTE, HLR fills, thick edges, hull/cable shaders
│   ├── actors.js              # 2,771 lines — 9 procedural actors (+ 4×4 drumpad variant), dual OLED readouts, rear panel math
│   ├── cables.js              # 764 lines — 10 CatmullRom routes, tightened DIN loops, front-aisle keysRight, Wi-Fi arcs
│   └── createSetupEngine.js   # 576 lines — GSAP tweens, variant forwarding, muted anchor sig, aspect auto-fit, dispose()
└── __tests__/
    └── sections.test.js       # 370 lines — Fixed cast, role callouts, Rack Completeness, 50% opacity, spread, NDC & lint
```

### 4.1 Complete 9-Actor Inventory (`ACTOR_IDS`)

| Actor ID | Variants & Approx. Dimensions (`W × H × D`) | Key Visual Features & Minimal Markings *(Phase 5)* | Exposed Sockets |
| :--- | :--- | :--- | :--- |
| **`synth`** (`phaseOffset: 0`) | `groovebox` (`2.6 × 0.24..0.62 × 1.65`), `rack` (`2.38 × 0.50 × 1.18` + `0.17` ears), `keyboard` (`2.86 × 0.33 × 1.38`) | **Filter Curve OLED readout** (`createFilterCurveReadout`, [`actors.js`](../site/src/setup/webgl/actors.js#L318)) + vermilion hero knob ring/tick. Wordless top deck (stickers removed). Rear silkscreen tightened to **`IN`**, **`OUT`**, **`AUDIO`**, plus wordless `✗` on legacy USB jack. | `midiIn`, `midiOut`, `audioOut`, `legacyUsb` (`-Z`), `top` (`+Y`), `front` (`+Z`) |
| **`synth2`** (`phaseOffset: 1.65`) | Same 3 variants (defaults to `getComplementarySynthFormFactor(synth)`) | **4-stage ADSR Envelope + 3 mini mod bars readout** (`createEnvelopeModReadout`, [`actors.js`](../site/src/setup/webgl/actors.js#L415)) using **`#29B6D8` (`oledCyan`)** nodes/bars so Synth 2 visually pairs 1:1 with Screen 2 (iPad). Same wordless deck & tightened rear silkscreen. | Same as `synth`, updated dynamically per variant |
| **`largeKeys1`** (`side: -1`) & **`largeKeys2`** (`side: +1`) | • `keyboard`: `3.26 × 0.23 × 1.22` (61-key-style master)<br>• `drumpad` *(Phase 7)*: `2.04 × 0.21 × 1.24` (4×4 MIDI Drum Pad) | Refactored in [`buildMasterKeyboardActor`](../site/src/setup/webgl/actors.js#L2409) into `keyboardGroup` (28 white key divisions, `#1E2228` `2+3` black keys, pitch/mod wheels, `PALETTE.raised` feet at `renderOrder: 3` eliminating dark X-ray spots at `opacity: 0.5`) and `drumpadGroup` (16 square velocity pads, 4 left-rail encoders, active `#1496B8` LED dot). `setVariant`/`setOpacity` keep the inactive group hidden. Wordless top rails. | Shared rear-panel `midiOut` (`[side < 0 ? -0.55 : -0.45, 0.11, -0.63]`, normal `-Z`) + rear USB recess on both variants, `top` (`[0, 0.34, 0.10]`) |
| **`interface`** | • `single` (`MIDI I/F`): `0.88 × 0.24 × 0.54` (2 rear DIN)<br>• `dual` (`2-PORT MIDI`): `1.44 × 0.24 × 0.62` (4 rear DIN, `P1`/`P2` LEDs, center rear divider) | Functional top markings kept (`MIDI I/F`, `2-PORT MIDI`, `P1`, `P2`, `✓`). **Phase 4 Symmetric Rear Socket Layout:** Left pair **`P1`** (`dinOut: -0.48`, `dinIn: -0.18` → left `synth`); Right pair **`P2`** (`din2Out: +0.18`, `din2In: +0.48` → right `synth2`). Optional `badAdapter` prop (`$5` puck + `✗`) retained in `actors.js` for future `/how-to/` recipes. | `single`: `dinOut`, `dinIn`, `usb`, `top`, `badAdapter`.<br>`dual`: symmetric `dinOut`/`dinIn` (left), `din2Out`/`din2In` (right), `usb`, `top`, `badAdapter`. |
| **`computer`** | • `laptop`: `1.62 × 0.072 × 1.10`, lid `1.62 × 1.04` tilted `19.5°`<br>• `compact` (`HOST`): `0.92 × 0.24 × 0.92` | Laptop displays PatchScreen **Filter Curve OLED readout** (`createFilterCurveReadout`, [`actors.js`](../site/src/setup/webgl/actors.js#L1959)) matching Synth 1 (`1:1`). Added side hub ports **`ctrlIn1`** (`-X`) & **`ctrlIn2`** (`+X`). Wordless laptop screen header (sticker removed); `compact` retains `HOST`. | `usb` (`-X`), `ctrlIn1` (`-X`), `ctrlIn2` (`+X`), `virtualPort` (`+X`), `screen`, `top` |
| **`tablet`** *(iPad / Screen 2)* | Sealed rounded slab `1.18 × 0.042 × 0.84`, tilted `21°` | **HARD RULE: ZERO ports, cutouts, cables, or dongles on all 4 edges.** Displays **4-stage ADSR Envelope readout** (`createEnvelopeModReadout`, [`actors.js`](../site/src/setup/webgl/actors.js#L2158)) in `#29B6D8` matching Synth 2 (`1:1`). | `top` (`+Y`), `center` (`+Y`) *(no port sockets exist!)* |
| **`audio`** | Central box `0.88 × 0.24 × 0.56` + twin `0.38 × 0.54 × 0.38` nearfields | Twin gain knobs, woofer/tweeter rings; wordless top deck (`AUDIO I/F` removed). | `audioIn` (`-0.18`), `audioIn2` (`+0.18`), `usbLink` (`+X`), `top` |
| **`workstation`** (`DAW`) | Plinth `0.92 × 0.055 × 0.56`, widescreen `1.92 × 1.02` | 4-lane DAW timeline clips + moving playhead when `dawActive`. Plinth retains `DAW`; duplicate top monitor sticker removed. | `midiLink` (`-X`), `audioLink` (`+X`), `top` |

#### Rear-Panel Silkscreen Clearance (`buildSynthRearPanel`, [`actors.js`](../site/src/setup/webgl/actors.js#L540-L600))
| Variant | `rearZ` | `yCenter` | `bayWidth × bayHeight` | `xSpread` | `dinScale` | `labelGap` | `labelH` |
| :--- | :---: | :---: | :---: | :---: | :---: | :---: | :---: |
| `groovebox` | `-0.825` | `0.255` | `2.38 × 0.42` | `1.00` | `0.92` | `0.182` | `0.072` |
| `rack` | `-0.590` | `0.215` | `2.18 × 0.40` | `0.92` | `0.86` | `0.175` | `0.068` |
| `keyboard` | `-0.690` | `0.145` | `2.52 × 0.30` | `1.06` | `0.72` | `0.148` | `0.060` |

### 4.2 Complete 10-Cable Inventory & Symmetric Routing (`CABLE_IDS`, [`cables.js`](../site/src/setup/webgl/cables.js))
- **Draw-on & Gap-Bridge Halos:** Static `TubeGeometry` clipped by `vUv.x > uProgress`, riding 3D plug barrel, underlined by `#D2D7DE` inverted-hull halo (`outlinePx: 2.2`) so overlapping lines break cleanly like architectural CAD.
- **Pulse Color Rule:** `accent` (`#D94E28`) and `cyan` (`#1496B8`) cables both use **`PALETTE.ink` (`#1E2228`)** pulses (avoiding the Round 1 white-pulse "broken wire" artifact); `inkCyan` option uses `#29B6D8` pulses on `#1E2228` core.
- **Symmetric Zero-Crossing DIN Wings:** Because `P1` sits on the left half of `2-PORT MIDI` facing `synth` (`x < 0`) and `P2` sits on the right half facing `synth2` (`x > 0`), `dinInner`/`dinOuter` (`backZ - 0.34 / -0.54`) and `din2Inner`/`din2Outer` (`backZ - 0.34 / -0.54`) form **compact mirror-image wings that never cross**—tightened from `-0.44 / -0.70` to open an unmistakable aluminum gap behind the Aux Synth before the floating wireless iPad.
- **Rear-Panel Controller Routing (`keysLeft` / `keysRight`, [`cables.js`](../site/src/setup/webgl/cables.js#L279-L315)):** Both controller variants exit straight out their rear-panel `midiOut` socket (`pA.z - 0.22`) in `#1496B8` (`cyan`):
  - **`keysLeft` (`largeKeys1.midiOut` → `computer.ctrlIn1`):** Sweeps left around `outerX = Math.min(pA.x - 1.35, pB.x - 0.48)` past `synth`'s outer-left cheek and turns cleanly into `computer.ctrlIn1`.
  - **`keysRight` (`largeKeys2.midiOut` → `computer.ctrlIn2`):** When `computer` sits on the left (`pB.x < -0.8`, i.e., `tablet` occupies upper-right), **never wraps past the wireless `tablet`** — routes left through the open center aisle (`x = 0.85`), crosses cleanly **in front of `2-PORT MIDI` (`x = 0.0, z = 0.52`)**, ascends the left-center aisle (`x = -0.92`), and plugs straight into `computer.ctrlIn2`. When `computer` is centered (`pB.x >= -0.8`), sweeps symmetrically around `outerX = Math.max(pA.x + 1.35, pB.x + 0.48)`.
- **Corridor-Wrapped `usb` Cable:** When `interface` sits forward-right of `computer`, `usb` wraps proportionally (`0.36` / `0.56` Z interpolation) through the corridor behind `interface` and in front of the laptop base instead of cutting across the screen face.
- **Whole-Dash `wifiLink` Arcs ([`cables.js`](../site/src/setup/webgl/cables.js#L419-L515)):** 4 expanding `RingGeometry` sectors (`-0.17π`, span `0.34π`, narrowed in Phase 7 so bottom dashes clear `2-PORT MIDI` on wide screens) lifted to **`y = 0.42`** strictly in open air between `computer` and `tablet` (`vUv.x * 9.0`, margins `0.02..0.98`), colored `#1496B8` (`cyan`).

### 4.3 Live 3-Scenario Showcase Reference (`SECTIONS`, [`sections.js`](../site/src/setup/sections.js#L26-L75))
- **Fixed Progressive Cast (No `SYNTH_FORM_FACTORS` Picker):** `synth` is always a classic **Keyboard synth** (`'keyboard'`); `synth2` (introduced in Scenario 2) is always a **19" Rack synth** (`'rack'`) fronted by `largeKeys2` (`'keyboard'` or `'drumpad'`, carrying over from Scenario 2 into Scenario 3).
- **Minimal Non-Linear Chrome:** Right-column editorial header (`Studio Scenarios` / `Modern 1:1 screens for classic synths.` + dot-only signal legend `● MIDI` · `● Wireless UI & Controllers`), always-direct top-left **`2D | 3D`** toggle, and **one centered bottom Scenario Switcher bar** (`Classic Synth | Local Devices | DAW & Studio`, `aria-pressed` tabs, `<ul>` semantic list). Zero top-right form-factor switcher, zero duplicate header scenario buttons, zero bottom-left title repeat, zero `← Prev`/`Next →`, and zero controller callout chips.

| Scenario (`id`) | `shortLabel` / Eyebrow | Subsections (Pills) | Chips *(single-line, high-signal only)* | Visual Story & Opacity Roles |
| :--- | :--- | :--- | :--- | :--- |
| **`classic-synth`** | `Classic Synth`<br>`Scenario · Main Synth` | *(none — `subsections: []`)* | `Main Synth · MIDI Hub` (`accent`), `Direct Audio` (`ink`, muted) | Classic **Keyboard synth** (`100%`) + Laptop MIDI hub (`100%`, crisp `usb` `0.95`) + `MIDI I/F` (`single`, `0.92`) + **`50%` `Direct Audio`**. No front controllers (`largeKeys1`/`2` hidden). Clickable **`3D`** view. |
| **`local-devices`** | `Local Devices`<br>`Scenario · Aux & Wireless` | `MIDI Keys` · `Drum Pad` | `Main Synth · MIDI Hub` (`accent`), `Aux Synth · Wireless` (`cyan`) | Keeps Keyboard synth + Laptop (`100%`, `z: lerp(-1.45, -2.2, s)`), upgrades to `2-PORT MIDI` (`dual`, `0.92`, `usb` `0.95`), adds **19" Rack aux synth** (`100%`) + **cable-free wireless iPad** (`100%`, shifted to `x: colX + lerp(0.18, 0.28, s), z: lerp(-1.62, -2.38, s)` clear of tightened DIN arcs; `frustumHeight` 2D `6.9..8.2` / 3D `5.45..6.55`) + **`50%` front controller** (`largeKeys2`, `keys2Hub` `0.5`, zero chip covering keys/pads). |
| **`daw-workflow`** | `DAW & Studio`<br>`Scenario · DAW Workflow` | `Studio` · `Rear Ports` (`isDetail`) | `DAW` (`ink`, muted), `Main Synth · MIDI Hub` (`accent`), `Aux Synth · Wireless` (`cyan`); **`Rear Ports`:** `Main Synth`, `Aux Synth` (`accent`) | Carries over `controllerVariant` from Scenario 2 and adds `workstation` (`DAW`, **`50%` opacity**, dashed `dawVirtual` link) alongside dual hero synths/screens (`100%`, widened `computer`/`tablet` separation; `frustumHeight` 2D `7.45..8.9` / 3D `5.95..7.15`) and `largeKeys2` (**`50%`**, zero covering chip). `Rear Ports` elevates to `30°` (`azimuth: 176°`), fades occluders to `0.24`, and exposes all 4 symmetric DIN loops. Clicking `2D` exits cleanly back to `Studio`. |

### 4.4 Phase 7 — Five Architectural Invariants (Why `/setup/` Pivoted Again)
1. **Scenario Showcase vs. Deferred `/how-to/` Rule:** Linear `← Prev` / `Next →` step sequences, numbered chapters (`01`–`04`), `<ol>` progression lists, `aria-current="step"`, and keyboard arrow-step wizards live **exclusively** in future `/how-to/` guides (template parked at commit `1df01b5`). `/setup/` is intentionally a **non-linear 3-Scenario Showcase** (`classic-synth`, `local-devices`, `daw-workflow`) where every view opens directly in a finished, live 1:1 studio state (`screenActive: true`, `knobSyncActive: true` on all non-rear-detail views).
2. **Rack Completeness & Controller Carry-Over:** A 19" Rack synthesizer has no built-in keyboard or pads—showing one alone reads as unplayable hardware. In `local-devices` and `daw-workflow`, `synth2` (`rack`) is **always fronted by `largeKeys2` (`'keyboard'` or `'drumpad'`)** with `keys2Hub.progress === 1`, and the `controllerVariant` selected in `local-devices` (`MIDI Keys` / `Drum Pad`) carries directly into `daw-workflow` (`SetupGuide.jsx#L93`, `sceneState.js#L194-L223`). Asserted in [`sections.test.js`](../site/src/setup/__tests__/sections.test.js#L117).
3. **50% Contextual Opacity & High-Signal Callouts:** To spotlight PatchScreen's core value without deleting essential studio context, **out-of-scope supporting gear renders at `opacity: 0.5`** (`audio`, `workstation`, `largeKeys2`, and their `audioDirect` / `dawVirtual` / `keys2Hub` leads; `rear-ports-3d` fades occluders to `0.24`) while **hero synths and 1:1 screens remain crisp at `100%`** (`interface` `0.92` in Scenarios 1–2, `1.0` in Scenario 3; `usb` `0.95` across all 3 scenarios). Self-obvious controller chips (`MIDI Keys` / `Drum Pad`) are **omitted completely** so keys and pads stay unobstructed. Asserted in [`sections.test.js`](../site/src/setup/__tests__/sections.test.js#L176).
4. **No Arbitrary Camera-Mode Pills (`"Overhead"` Removed):** Variation pills represent **hardware/rig choices** (`MIDI Keys`, `Drum Pad`) or **purposeful port inspection** (`Rear Ports`)—never arbitrary camera angles like `"Overhead"`. Removing `local-overhead` and `daw-overhead` keeps `2D | 3D` direct and consistent everywhere on `/setup/`, locks `isOverhead: false` and `gridOpacity: 0`, and enforces `'overhead'` in `BANNED_TERMS` ([`sections.test.js`](../site/src/setup/__tests__/sections.test.js#L36)). *(The WebGL engine retains `createDraftingGrid` and `isOverhead` aspect handling for future `/how-to/` blueprint plates.)*
5. **Role-Based Naming & Wireless Separation:** Random synthesis-parameter labels (`1:1 Filter UI`, `Synth 1 · Filter`, `Synth 2 · Envelope`) and generic numbering (`Synth 1`, `Synth 2`, `Port 1`, `Port 2`) were replaced with studio role labels (**`Main Synth · MIDI Hub`**, **`Aux Synth · Wireless`**, **`Main Synth`**, **`Aux Synth`**) so MIDI hub ownership vs. cable-free wireless screen reads unmistakably. `'Synth 1'` and `'Synth 2'` are now banned in `BANNED_TERMS` ([`sections.test.js`](../site/src/setup/__tests__/sections.test.js#L15)), and tightened DIN arcs (`backZ - 0.34 / -0.54`) plus shifted `tablet` placement keep wide open-air clearance between the aux synth's cables and the wireless iPad.

---

## 5. Non-Negotiable Brand, Hardware & Terminology Laws

Every future `/setup/` or `/how-to/` animation MUST uphold these rules ([BRAND-AND-LOGO-HANDOFF.md](BRAND-AND-LOGO-HANDOFF.md), [CUSTOMER-ENTRY-AND-SETUP.md](CUSTOMER-ENTRY-AND-SETUP.md), [CASE-STUDY-PAGE-HANDOFF.md](CASE-STUDY-PAGE-HANDOFF.md), [01-linguistics-and-terminology-audit.md](ux-review/01-linguistics-and-terminology-audit.md)):

1. **Wireless iPad / Tablet Law:** NEVER draw any cable, wire, port cutout, or dongle touching `tablet` on any of its 4 edges (only `top` and `center` sockets exist; asserted automatically in `sections.test.js`).
2. **One Synth = One Hub:** One computer wired to a synth owns that synth's physical MIDI port. No competing-hub diagrams.
3. **Direct Analog Audio Law (`+0.00 ms`):** ¼" audio always goes straight from synth to speakers, mixer, or audio interface. PatchScreen never streams audio, and sleeping the iPad adds zero latency.
4. **MIDI & Local-Network Truths:** Rear-panel 5-pin DIN `OUT → IN` / `IN → OUT` crossover required for 2-way sync; buffered class-compliant interfaces vs unbranded `$5` cables; ignore legacy synth USB 1.0 jacks; Hub owns physical MIDI while DAW uses virtual MIDI (raw port disabled in DAW prefs, recall plugin opens zero raw ports); wireless UI uses plain browsers (Safari 12+ floor) over local Wi-Fi/Ethernet (zero cloud, zero WebMIDI, zero inline Wi-Fi note streaming); honest positioning (*free & open source on GitHub, free Mac, Windows & Linux desktop installers + optional `$9.99` iPad & Android companion apps coming soon — no subscription, no cloud*).
5. **Show, Don't Name Colors, Numbers, or Camera Modes:** Never write `"vermilion"`, `"cyan"`, `"orange"`, `"ortho"`, `"overhead"`, `"Synth 1"`, or `"Synth 2"` in user-facing UI text — let the colored dots, wires, and role-based chips (`Main Synth · MIDI Hub`, `Aux Synth · Wireless`) speak directly, and keep variation pills strictly to hardware/rig choices or port inspection (enforced automatically by `BANNED_TERMS` in [`sections.test.js`](../site/src/setup/__tests__/sections.test.js#L15)).
6. **Zero Internal Jargon:** `BANNED_TERMS` also blocks `PatchScreen`, `patchscreen`, `MidiPortPool`, `Gate R4`, `Q0`–`Q3`, `Tier 2B`, `S0`–`S3`, `0x53`, `SQLite`, `midir`, `#token=`.

---

## 6. Comprehensive Inventory of Unaccomplished & Parked Work

### A. `/how-to/` Route & Shared `site/src/webgl-manual/` Extraction *(Parked Template: Commit `1df01b5`)*
- **Why Extract Instead of Adding Tabs to `/setup/`:** Browsers cap live WebGL contexts at **~8–16 per tab** (Safari crashes faster on mobile). Keep `/setup/` focused on the 3-Scenario Showcase above, and extract the shared rendering core into `site/src/webgl-manual/` so **`/how-to/`** can host an index of **static World B SVG poster cards** backed by **one pooled WebGL `<canvas>`** mounted only on the active/expanded card (via click or `IntersectionObserver`).
- **Revive Commit `1df01b5`'s Wiring Manual Content:** Commit `1df01b5` already contains tested, QA-verified prose, SVGs, and poses for:
  - `$5` unbranded cable vs. buffered USB-MIDI interface (`badAdapter` prop still lives in `actors.js`!)
  - Explicit step-by-step `OUT → IN` / `IN → OUT` rear crossover walkthrough & `OLD USB ✗` callout
  - Dual-synth nested 4-cable `2-PORT MIDI` wiring & `Auto-Follow` vs. `Dual Screens` variations
  - Dedicated spare Mac / Raspberry Pi (`compact` `HOST` variant) standalone station
  - Pull those directly out of `git show 1df01b5:site/src/setup/sections.js` and `sceneState.js` when authoring the `/how-to/` recipes below!

#### 7 Prioritized `/how-to/` Animated Recipes (2–4 Beats Each)

| # | Recipe | Storyboard Beats | New Props / Engine Tweaks |
| :-: | :--- | :--- | :--- |
| **H1** | **Legacy Standalone Synth Station** *(bridges [CASE-STUDY-PAGE-HANDOFF.md](CASE-STUDY-PAGE-HANDOFF.md))* | `1.` Flat-lay `XL-7` + `MOTU 828mkII` + `2011 iMac` (`FW400→FW800`, main workstation OFF) → `2.` Standalone live + CueMix audio → `3.` Add 2nd synth via USB-MIDI + cable-free iPad → `4.` Modern USB4 Mac/Linux joins via dashed LAN Network MIDI (`RTP-MIDI`) without rewiring. | `firewire` rack I/F variant (`FW` label), `imac` stand variant on `computer`, `NETWORK MIDI` dashed lane. |
| **H2** | **USB Knob Controller for Knobless Rack (`MIDI Learn`)** | `1.` Compact 8-knob USB controller beside `Rack` synth + Hub → `2.` Turn controller knob → pulse hits Hub → `MIDI Learn` locks target → rack OLED bends live → `3.` Lockstep play with wireless tablet. | `controller` actor (8 rotary knobs, USB-only `+X`). |
| **H3** | **DAW Setup Without MIDI Port Fights** | `1.` Conflict (`✗`): DAW + Hub both grabbing raw port → `2.` Disable raw port in DAW prefs, route via virtual MIDI dashed lane → `3.` Optional DAW plugin docks on `workstation` (zero raw ports) for Total Recall. | `RAW PORT: OFF` / `VIRTUAL PORT: ON` floating DOM plaque, `pluginStrip` badge. |
| **H4** | **One-Time Synth Front-Panel MIDI Check** | `1.` `MIDI Mode = Multi` → `2.` `SysEx = On` → `3.` `Local Control = Off` (DAW only) → `4.` Unique `Device ID` across twin racks. | `checklist` OLED display mode on `synth` + tight `perspFactor: 0.85` front close-up. |
| **H5** | **Wireless iPad Studio Workflow** | `1.` Same local Wi-Fi + QR / local link → `2.` Add to Home Screen fullscreen icon → `3.` `Auto-Follow` vs `Lock View` + sleep safety (`+0.00 ms` hit). | Minimal QR canvas texture on `computer`, floating `LOCK` glyph above `tablet`. |
| **H6** | **1-Port `MIDI THRU` Daisy-Chain vs. 2-Port Buffered** | `1.` `OUT → Synth 1 IN`, `THRU → Synth 2 IN` (1-way ticks, `✗ NO READ BACK` on Synth 2) → `2.` Trade-off summary → `3.` Swap in `2-PORT MIDI` for full 2-way bidirectional sync. | 3rd rear `THRU` socket on `synth` + `dinThru` route. |
| **H7** | **Troubleshooting Dropped Patch Reads** | `1.` `$5` unbuffered dongle (`✗`) drops/stutters pulse segments mid-wire (`ERR / TIMEOUT`) → `2.` Swap in buffered box (`✓`) for clean continuous transfer (`PATCH OK`). | Fragment shader uniform `uDropRate` (`0..1`) in `CABLE_CORE_FRAG`. |

#### Proposed Refactor Directory Structure & Schema
```text
site/
├── setup/index.html                  # Focused 3-Scenario Showcase (/setup/)
├── howto/index.html                  # Future How-To index MPA entry (/how-to/)
└── src/
    ├── webgl-manual/                 # Extracted shared World B IKEA WebGL core
    │   ├── materials.js · actors.js · cables.js · projection.js
    │   ├── createManualEngine.js     # Accepts minimal actor/cable subset + pose
    │   ├── ManualCanvas.jsx          # Shared lazy Three.js wrapper + DOM callout pool
    │   └── schema.js                 # defineManualRecipe(), validateRecipe(), banned-term lint
    ├── setup/                        # Current 3-Scenario Showcase consumer
    └── howto/                        # HowToApp.jsx + HowToIndex.jsx + recipes/*.js + recipes.test.js
```

```js
export function defineManualRecipe(spec) {
  return Object.freeze({
    id: spec.id,                  // e.g. 'daw-no-port-fights'
    number: spec.number,          // e.g. 'H3'
    category: spec.category,      // 'rig' | 'daw' | 'ipad' | 'troubleshooting'
    title: spec.title,
    summary: spec.summary,
    readTimeSec: spec.readTimeSec ?? 30,
    actors: spec.actors,
    beats: spec.beats,            // 2–4 beats: { id, label, caption, detailView?, pose }
    renderStaticSvg: spec.renderStaticSvg,
  });
}
```
Register `howto/index.html` in [`site/vite.config.js`](../site/vite.config.js) and [`site/src/prerender/pages.jsx`](../site/src/prerender/pages.jsx), and add `HOWTO_URL = '/how-to/'` in [`site/src/components/links.js`](../site/src/components/links.js) (keep `CHAPTER_PAGES = ['index.html']` untouched in `scripts/prerender.mjs`).

### B. Deeper WebGL Interactivity Not Yet Built
1. **Direct 3D Canvas Raycasting:** Click or hover hardware boxes, rear sockets, or cables directly in the scene to highlight the signal path and reveal a concise contextual note (without cluttering the resting view).
2. **Continuous Scroll-Scrubbing vs. Discrete GSAP Transitions:** Today `/setup/` uses `IntersectionObserver` to trigger discrete `0.62s` GSAP transitions between chapters. Worth A/B testing gentle Lenis-scrubbed camera dolly/elevation interpolation (reusing [`site/src/story/stageEngine.js`](../site/src/story/stageEngine.js) helpers) against snappy discrete IKEA page flips.
3. **Named Hardware Faceplate Profiles:** Parametric JSON presets swapping generic `Groovebox` / `Rack` / `Keys` silhouettes for recognizable clean-room layouts matching supported synths in [`SYNTHS.md`](../SYNTHS.md) (`E-MU XL-7`, `Proteus 2000`, `Oberheim Matrix-1000`, `Roland JV-1080`, `Waldorf Blofeld`, `Sequential Prophet Rev2`).
4. **Interactive Live Knob / Filter Curve Micro-Demo:** Allow visitors in `01` / `02` (`3D` mode or on-screen overlay) to drag the virtual synth knob or filter node directly and watch the paired 1:1 screen respond in real time.
5. **Printable 2-Color Vector Wiring Sheet Export:** Generate a crisp single-page monochrome/2-color printable SVG/PDF summary card of a chosen studio setup (ideal for taping behind a rack!).

### C. Broader Site & Product Gates Still Ahead
1. **Final Official Brand Logo (`B6` vs. `B2`):** Swap placeholder dotless `B6` in `site/src/components/BrandMark.jsx` and `site/public/favicon.svg` after dedicated logo refinement ([BRAND-AND-LOGO-HANDOFF.md](BRAND-AND-LOGO-HANDOFF.md)).
2. **Standalone Legacy Rig Case-Study Page:** Full editorial companion page for the `E-MU XL-7 + MOTU 828mkII + 2011 Intel iMac` story ([CASE-STUDY-PAGE-HANDOFF.md](CASE-STUDY-PAGE-HANDOFF.md)).
3. **Engineering & Packaging Gates (`R0 → R4` in [`TODO.md`](../TODO.md)):**
   - Live E-MU XL-7 MIDI hardware soak & DAW Total Recall verification (`R1` / `R2`).
   - Simultaneous multi-port `MidiPortPool` runtime in `patchscreen-hub` (`R4` — note: `/setup/` depicts the target multi-synth architecture cleanly without claiming unreleased installer features ship today).
   - Free signed/notarized Universal Binary macOS & cross-OS desktop installers before adding any `/download` route.
4. **Minor UX Consideration:** On narrow stacked viewports (~`554×701`), sticky header + sticky top stage leaves a modest vertical window when jumping via anchors; worth tuning mobile sticky stage height if adding longer `/how-to/` pages.

---

## 7. Build, SSR Prerender, Lint & Visual QA Playbook

### 7.1 Commands (`site/`)
```zsh
cd site
npm install
npm test         # Vitest 4 (jsdom) — unit tests, storyboardLint, setup invariants
npm run lint     # ESLint 10 flat config (react-hooks v7 + react-refresh)
npm run build    # vite build && node scripts/prerender.mjs
npm run dev      # Vite dev server on http://127.0.0.1:48173
```

### 7.2 Hard SSR, ESLint & Bundle Invariants
- **Never emit `data-story-stage`** in Node SSR HTML (`scripts/prerender.mjs` throws immediately).
- **Every page in `PAGES`** must emit `<header`, `<main`, and `<footer>` in `renderToStaticMarkup`.
- **Client-only WebGL imports:** Never import `three` or read `window`, `document`, `matchMedia`, `ResizeObserver`, or `WebGLRenderingContext` at module top level in SSR-reachable files; use `await import('./webgl/createSetupEngine.js')` inside `useEffect`.
- **ESLint `react-refresh/only-export-components`:** `.jsx` files export **only** React components; constants/schemas/helpers live in `.js` files.
- **Bundle isolation:** Confirm `dist/index.html` and `main-*.js` contain zero references to `createSetupEngine` or `WebGLRenderer`.
- **Vitest `jsdom` note:** Stub `window.matchMedia` before importing `ScrollTrigger` (matching [`src/story/__tests__/chapter.test.js`](../site/src/story/__tests__/chapter.test.js)).

### 7.3 QA Lessons Learned Across All Rounds (Avoid Repeating!)

| Round | Issue Caught in Headless Chrome | Root Fix Applied |
| :---: | :--- | :--- |
| **1** | ~150 `THREE.Material: parameter 'side' has value of undefined.` warnings | Default `side: options.side ?? FrontSide` in `createFlatFillMaterial` ([`materials.js`](../site/src/setup/webgl/materials.js#L58)). |
| **1** | Split-pane horizontal clipping (`aspect ≈ 1.17`) | Raise `minAspect` to `1.65` for 3/4 & detail views (`1.28` for overhead) in `getEffectiveFrustumHeight` ([`createSetupEngine.js`](../site/src/setup/webgl/createSetupEngine.js#L127-L135)). |
| **1** | White `#EEF2F6` pulse looked like erased gap on `#D94E28` cable | Use `PALETTE.ink` (`#1E2228`) pulses on `accent` & `cyan` cables ([`cables.js`](../site/src/setup/webgl/cables.js#L122-L137)). |
| **1** | Dark sublabels unreadable on `#D94E28` chips | Dynamic `text-white/90` on `accent` & `cyan` chips ([`SetupCanvas.jsx`](../site/src/setup/SetupCanvas.jsx#L133-L139)). |
| **1** | `390px` overhead chip collisions | Tighter mobile padding/font + hide sublabels below `sm` ([`SetupCanvas.jsx`](../site/src/setup/SetupCanvas.jsx#L127-L139)). |
| **2** | DIN rings clipping rear `MIDI OUT` / `MIDI IN` labels on `rack` & `keyboard` | Parameterized `dinScale` / `labelGap` / `labelH` in `buildSynthRearPanel` ([`actors.js`](../site/src/setup/webgl/actors.js#L540-L600)). |
| **2** | Top-left `3D DETAIL` + `Drag to orbit` colliding with top-right switcher on `390px` | Compact `2D | 3D` toggle, hid `Drag to orbit` below `sm`, concise `Groovebox / Rack / Keys`. |
| **3** | Dual-guide `01.b` `$5` puck overlapping laptop corner (`1df01b5`) | Shifted `dual` `badAdapter` to `[1.08, 0, 0.45]` and widened laptop gap (`x = 4.35`). |
| **4** | `03.b` rear Hub view obstructed by laptop/tablet; `04.c` iPad near `keys2Hub` | Raised `03.b` elevation to `30°`, faded laptop/tablet to `0.26`; floated `04.c` iPad at `[3.25, 0, -3.55]` (`1.6` units clear above `keys2Hub`; historical Phase 4 snapshot committed at `84c3af6`). |
| **5** | Redundant copy, color names, verbose stickers, duplicate `Synth 2` & `3D` button rows | Dieter Rams declutter pass — dot-only legend, single `2D | 3D` toggle, single-line chips, stripped stickers & cards, automated `BANNED_TERMS` gate. |
| **6** | Capped `1600px` layout & cramped fixed desk spacing on large/ultrawide displays | Responsive `computeStageSpread(stageWidthPx)`, uncapped split grid with fixed-measure rail, instant-snap resize updates, proportional `usb` routing, constant-weight Wi-Fi arcs, and `36 × 36` fading drafting grid. |
| **7** | Linear wizard chrome confused showcase vs. future `/how-to/`; bare `rack` synths read unplayable; wide `wifiLink` bottom dash clipped `2-PORT MIDI`; dark X-ray feet spots at `0.5` opacity; `keysRight` risked passing near `tablet` | Removed `← Prev`/`Next →`/numbers/`<ol>`; rebuilt 3-Scenario Showcase; added `drumpad` variant + **Rack Completeness**; **50% opacity** + `0.58` muted chips; `PALETTE.raised` feet (`renderOrder: 3`); front-aisle `keysRight` (`z = 0.52`); narrowed/lifted `wifiLink` (`-0.17π..+0.17π`, `y = 0.42`). |

### 7.4 Pre-Merge Visual Verification Checklist
1. `npm test && npm run lint && npm run build` (0 errors, 0 warnings).
2. `dist/index.html` loads **0 KB** WebGL and emits zero `data-story-stage`.
3. Headless Chrome screenshots across **`1440×900` desktop** and **`390×844` mobile** verifying:
   - Zero console errors, zero `THREE.Material` warnings, zero failed requests.
   - Zero cables/dongles/ports touching `tablet` on all 4 edges.
   - Zero overlapping callout chips or clipped letters.
   - Rear `IN` / `OUT` / `AUDIO` labels clear of socket rings across `groovebox`, `rack`, and `keyboard`.
   - `prefers-reduced-motion: reduce` emits crisp inline SVG fallbacks (`hasCanvas: false`).
   - Clicking `2D` exits cleanly from `isDetail` subsections (`Rear Ports`) back to `Studio`.
