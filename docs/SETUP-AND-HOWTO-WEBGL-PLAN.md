# PatchScreen — IKEA-Style WebGL Setup Guide & Future "How To" Section Plan

> **Status:** Milestone 1 committed locally (`c5c95f1`); Milestone 2 (`02 · Two Synths + iPad`) implemented, QA-verified, and queued for local commit alongside this document. Further `/setup/` combinations are **intentionally paused here** so this visual engine can evolve cleanly into a dedicated, modular **How To** animation section.  
> **Date:** December 2026  
> **Live Route:** `/setup/` (`site/setup/index.html`, deep-linkable via `?guide=dual-synth-ipad`)  
> **Companion Docs:** [BRAND-AND-LOGO-HANDOFF.md](BRAND-AND-LOGO-HANDOFF.md) · [CUSTOMER-ENTRY-AND-SETUP.md](CUSTOMER-ENTRY-AND-SETUP.md) · [CASE-STUDY-PAGE-HANDOFF.md](CASE-STUDY-PAGE-HANDOFF.md) · [marketing-site-plan.md](marketing-site-plan.md) · [01-linguistics-and-terminology-audit.md](ux-review/01-linguistics-and-terminology-audit.md) · [PLAN.md](PLAN.md) · [SPEC.md](SPEC.md) · [../site/README.md](../site/README.md) · [../SYNTHS.md](../SYNTHS.md) · [../TODO.md](../TODO.md)

---

## 1. Context, Current Status & Strategic Framing

### 1.1 What Is Built Right Now
Over three tightly scoped build-and-QA iterations, the PatchScreen marketing site ([`site/`](../site/README.md)) gained a second Vite MPA entry — **`/setup/`** — delivering an oversimplified, IKEA-style interactive setup manual rendered inside **one continuous Three.js WebGL scene** themed in **World B (Machined Aluminum & Braun Industrial)**.

| Aspect | Shipped State | Evidence / Key Files |
| :--- | :--- | :--- |
| **MPA Route Isolation** | `/setup/` builds as its own HTML entry (`setup/index.html`). The landing page `/` loads **0 KB** of WebGL (`three@0.188.0` is dynamically imported only on `/setup/` inside `useEffect`). | [`site/vite.config.js`](../site/vite.config.js), [`site/src/prerender/pages.jsx`](../site/src/prerender/pages.jsx), [`site/src/setup/SetupCanvas.jsx`](../site/src/setup/SetupCanvas.jsx) |
| **Bundle Footprint** | Lazy `createSetupEngine-*.js` chunk ≈ `628 kB` raw / `159 kB` gzip (`three@0.188.0` core + procedural meshes + shaders + GSAP timeline hooks). Zero external `.glb`/`.gltf` models, zero Draco WASM, zero webfont downloads. | Verified in `vite build` output |
| **SSR & Reduced-Motion Parity** | Node prerender (`scripts/prerender.mjs`) emits `<header>`, `<main>`, `<footer>` with full semantic copy and crisp 2-color inline SVG technical diagrams (`SetupStaticFallback.jsx`). Never emits `data-story-stage`. `prefers-reduced-motion: reduce` and WebGL failures degrade cleanly to the same interactive SVG fallback. | [`site/scripts/prerender.mjs`](../site/scripts/prerender.mjs), [`site/src/setup/SetupStaticFallback.jsx`](../site/src/setup/SetupStaticFallback.jsx) |
| **Navigation Cross-Links** | Header (`Set Up`, `aria-current="page"` when active, visible on mobile & desktop), Footer (`Set Up` first in nav), Landing Hero (`Set Up Guide`), and Landing Closing Block (`Set Up Guide`). | [`site/src/components/Header.jsx`](../site/src/components/Header.jsx), [`site/src/components/Footer.jsx`](../site/src/components/Footer.jsx), [`site/src/story/landing/HeroColumn.jsx`](../site/src/story/landing/HeroColumn.jsx), [`site/src/story/landing/ClosingBlock.jsx`](../site/src/story/landing/ClosingBlock.jsx) |
| **Shipped Combinations** | `01 · Single Synth` (`single-synth`) and `02 · Two Synths + iPad` (`dual-synth-ipad`), each with 5 steps, inline subsections, clickable & timeline-driven 3D detail views, synth form-factor switching (`Groovebox` / `19" Rack` / `Keyboard`), and a 90° top-down overhead finale with 2 scenarios (5 variations each). | [`site/src/setup/sections.js`](../site/src/setup/sections.js), [`site/src/setup/sceneState.js`](../site/src/setup/sceneState.js) |
| **Automated Checks** | `npm test` (Vitest 4): **96/96 passed** (6 test files, including `sections.test.js` covering all pose configurations, matrix projection math, wireless iPad invariants, and banned internal jargon). `npm run lint` (ESLint 10): **0 errors, 0 warnings**. `npm run build`: clean Vite + SSR prerender. | [`site/src/setup/__tests__/sections.test.js`](../site/src/setup/__tests__/sections.test.js) |

### 1.2 Why We Parked Further `/setup/` Combinations Here ("Why Torn")
After seeing `01 · Single Synth` and `02 · Two Synths + iPad` side-by-side live in the browser, the founder noted that they love the **style and storytelling**, yet felt genuinely **torn** about continuing to add more and more combinations directly onto `/setup/`.

That intuition identifies a real UX and product-architecture boundary:

1. **First-Time Onboarding Must Stay Unintimidating:** A musician holding a MIDI cable behind a vintage E-MU XL-7 or Roland JV-1080 wants `/setup/` to answer *"What do I plug into what so it turns on?"* in under 60 seconds. Adding a 3rd, 4th, 5th, and 6th combination tab (`MIDI Thru`, `Legacy FireWire`, `MIDI Learn Knob Box`, `DAW Port Fight Fix`, `SysEx Troubleshooting`) onto `/setup/` turns an intentionally oversimplified IKEA pamphlet into a dense configurator matrix.
2. **The Engine Already Solves a Bigger Problem ("How To" Animations):** What we actually proved in `site/src/setup/` is a **general-purpose World B animated technical-plate renderer**. The same flat orthographic drafting look, procedural hardware cast, nested cable draw-on shader, Wi-Fi wave emitter, projected DOM callouts, and ortho→perspective detail morph can explain *any* focused PatchScreen task in 2–4 beats — far better than walls of prose or static screenshots.
3. **Commit the Good Starting Point, Then Refactor Intentionally:** Rather than bolting more ad-hoc branches into `resolveSingleSynthPose` / `resolveDualSynthPose` inside `sceneState.js` (already ~2,317 lines across two guides), we should freeze `/setup/` at **2 crisp reference guides** (`Single Synth` and `Two Synths + iPad`), commit both code and full thinking, and when we pick this back up, extract the shared WebGL manual core to power a dedicated **`/how-to/`** section of short, modular, bite-sized animated recipes.

---

## 2. Visual Grammar — "World B IKEA Technical Plate in One WebGL Scene"

### 2.1 Creative Synthesis
The aesthetic merges three deliberate references documented alongside [BRAND-AND-LOGO-HANDOFF.md](BRAND-AND-LOGO-HANDOFF.md):
- **Braun / Dieter Rams & Teenage Engineering:** Satin bead-blasted anodized aluminum ground, machined hairline seams, deep graphite ink, zero chrome, zero decoration.
- **Classic IKEA Assembly Manuals:** Oversimplified geometric hardware, wordless visual logic (`✓` / `✗`, numbered callout badges, one physical action per beat), zero photorealism distractions.
- **Architectural Technical Plates:** Parallel orthographic drafting lines, subtle `0.5`-unit / `2.0`-unit blueprint grid fading in only for overhead layouts, crisp corner registration ticks framing the stage.

**Explicit Anti-References (Never Add):** PBR lighting/shadows, specular metal reflections, bloom/glow post-processing, dark-mode neon gradients, frosted glassmorphism, ambient floating dust, or photorealistic `.glb` textures.

### 2.2 Locked World B Color Tokens
Mirrored 1:1 between [`site/src/tokens.css`](../site/src/tokens.css) and `PALETTE` in [`site/src/setup/webgl/materials.js`](../site/src/setup/webgl/materials.js#L22-L36):

| Role | Hex | Token / `PALETTE` Key | Exact Usage Rule |
| :--- | :---: | :--- | :--- |
| **Page Ground & Primary Chassis Fill** | `#D2D7DE` | `--color-canvas` / `canvas` | Background behind transparent alpha canvas, primary matte faces of hardware boxes, cable gap-bridge halos. |
| **Secondary Flat Plane** | `#C6CCD4` | `--color-raised` / `raised` | Subtle architectural contrast on side cheeks, recessed top bands, monitor cabinets, active control panels. |
| **Recessed Well** | `#B4BBC5` | `--color-well` / `well` | Rear socket bays, keyboard beds, top vent slits, `$5` unbranded adapter body. |
| **Minor Grid & Faint Seams** | `#9AA2AE` | `--color-hairline` / `hairline` | Minor overhead drafting grid lines (`0.5`-unit step), card borders, subtle corner dividers. |
| **Major Grid & Ghosted Wires** | `#737B87` | `--color-hairline-strong` / `hairlineStrong` | Major overhead grid lines (`2.0`-unit step), dimmed/bypassed `audioDirect` cables, secondary guides. |
| **Primary Ink Linework** | `#1E2228` | `--color-ink` / `ink` | Crease edges, inverted-hull silhouettes, settled cables, typography, active tab pills, `HOST` / `MIDI I/F` silkscreen. |
| **Secondary Ink** | `#464E59` | `--color-ink-secondary` / `inkSecondary` | Secondary labels, muted captions, rear `AUDIO L/R` silkscreen, inactive status LEDs. |
| **Surgical Signal Accent** | `#D94E28` | `--color-accent` / `accent` | **Strictly surgical:** active cable being plugged in, active port halo rings, live traveling MIDI ticks, active Wi-Fi wave arcs, active knob tick/ring, active `✗` warning marks, active UI pill/button fill. |
| **Accent Foreground Ink** | `#FFFFFF` | `--color-accent-ink` / `accentInk` | High-contrast text on `#D94E28` buttons, active subsection pills, and `accent` callout chips. |
| **Recessed OLED Glass** | `#0C0F13` | `--color-oled` / `oled` | Synth/laptop/tablet/DAW displays, recessed DIN socket bores, TRS jack holes, rack-ear mounting slots. |
| **OLED Border / Frame** | `#383F49` | `--color-oled-border` / `oledBorder` | Bezel framing around OLEDs, USB port housings, DAW track lane dividers. |
| **OLED Primary Readout** | `#EEF2F6` | `--color-oled-ink` / `oledInk` | Crisp off-white filter curves, DIN pin dots, piano white keybed top surface, DAW clip bars. |
| **OLED Muted Readout** | `#8E98A6` | `--color-oled-muted` / `oledMuted` | Baseline grid line inside filter readouts, inactive OLED curve trace, alternating DAW clips. |
| **OK Check Badge** | `#1F6E56` | `--color-sync` (UI CSS) | `✓` confirmation check squares in DOM checklist items and callout chip dots. |

> **Why "2-Color + Surgical Vermilion" won over strict pure monochrome:** Pure `#D2D7DE` + `#1E2228` looks classy, yet when a beginner stares at 4 rear MIDI cables behind two synths, surgical `#D94E28` instantly directs the eye to *which* cable is active right now and *which* direction data flows — staying ~95% monochrome while tying seamlessly into the landing page CTAs and World B brand mark.

### 2.3 Single-Pass Forward Rendering Recipe (Zero Post-FX)
Configured in [`createSetupEngine.js`](../site/src/setup/webgl/createSetupEngine.js#L33-L41):
- `new WebGLRenderer({ canvas, antialias: true, alpha: true, powerPreference: 'high-performance' })`
- `renderer.outputColorSpace = SRGBColorSpace`
- `renderer.toneMapping = NoToneMapping` (critical — ACES/filmic tone mapping shifts `#D2D7DE` and `#D94E28` off-brand!)
- `renderer.setClearColor(0x000000, 0)` (transparent canvas over CSS `bg-canvas` so `App.jsx`'s subtle `0.025` aluminum `NoiseOverlay` tooth sits harmoniously across both UI and 3D art!)
- Every custom `ShaderMaterial` ends with `#include <colorspace_fragment>` and sets `toneMapped: false`.
- **Native MSAA preserved:** Because we avoid multi-render-target Sobel edge-detection post-processing, hardware MSAA stays crisp even on older Intel integrated GPUs.

#### Hidden-Line Removal (HLR) via Flat Matte Fills
`createFlatFillMaterial()` in [`materials.js`](../site/src/setup/webgl/materials.js#L46-L61):
- Uses `MeshBasicMaterial` with `polygonOffset: true`, `polygonOffsetFactor: 1.5`, `polygonOffsetUnits: 1.5`, `side: options.side ?? FrontSide` (explicitly defaulted to `FrontSide` after QA caught ~150 `THREE.Material: parameter 'side' has value of undefined` warnings in Round 1!).
- Pushing fills slightly back in the depth buffer lets the GPU depth buffer perform 60 fps hidden-line removal automatically without z-fighting against ink lines drawn directly on box corners.
- When fading actors (`applyActorOpacity`), `depthWrite` switches dynamically to `next > 0.12` so ghosted/fading devices don't punch invisible holes through devices behind them.

#### Hybrid Crisp Ink Linework (Solving WebGL's `1px` Line Limit)
WebGL on macOS/Metal clamps `gl.lineWidth` strictly to `1.0px`, making native `LineSegments` look wispy on Retina displays. We solve this cleanly with two lightweight shaders (zero `examples/jsm/lines` bloat):

1. **Boxy Hardware Creases — Instanced Screen-Space Quad `EdgesGeometry` (`createThickEdges`, [`materials.js`](../site/src/setup/webgl/materials.js#L128-L202)):**
   - Extracts hard creases via `new EdgesGeometry(sourceGeometry, thresholdAngle)` (default `24°`; `20°` for wedge/cheek profiles, `28°` for cylinders).
   - Stores each segment's start/end in `InstancedBufferAttribute`s (`instanceStart`, `instanceEnd`) and expands a 2-triangle quad per segment in clip space along the screen-space perpendicular normal using shared `uResolution` (CSS pixels — DPR-independent weight!).
   - Slight end-cap extension (`halfWidth * 0.42`) prevents notched corners where perpendicular edges meet; `clip.z -= uDepthBias * clip.w` (`0.00045`) keeps ink cleanly in front of matte fills.
   - Disposes the temporary `EdgesGeometry` immediately after extracting attributes; sets `frustumCulled = false` to avoid instanced-attribute culling glitches.
   - Typical weights: `1.85–2.0px` primary chassis silhouettes, `1.25–1.65px` secondary plates/buttons/knobs, `1.1–1.2px` subtle recessed details.

2. **Curved Silhouettes — Inverted-Hull `BackSide` Outlines (`createOutlineMaterial`, [`materials.js`](../site/src/setup/webgl/materials.js#L246-L276)):**
   - Extrudes back-facing vertices along clip-space normals (`vec2 ndcOffset = screenDir * (uOutlinePx * 2.0 / max(uResolution, vec2(1.0))); clipPos.xy += ndcOffset * clipPos.w;`).
   - Multiplying by `clipPos.w` guarantees **exact constant CSS pixel thickness** in both pure orthographic (`w = 1`) and perspective/blended (`w > 1`) projection matrices!
   - Used on cylindrical knobs, DIN collars, TRS jacks, molded plug barrels, `$5` dongle body, and `#D2D7DE` gap-bridge halos around cables.

### 2.4 Pre-Allocated DOM Callout Chip Pool & Contrast Lessons
All step callouts (`1 · Synth`, `MIDI OUT → IN`, `Wireless iPad`, `✓ 4 Cables Done`) render as **crisp DOM elements** projected from 3D world sockets in [`SetupCanvas.jsx`](../site/src/setup/SetupCanvas.jsx#L3-L161) — never as WebGL font atlases:
- **Zero React Re-Renders per Frame:** `MAX_CHIPS = 10` DOM nodes are pre-allocated once. On each rendered frame, `createSetupEngine.js` projects `actor.sockets[callout.socket].pos + callout.offset` into CSS pixel coords, deduplicates via a string signature (`lastAnchorSig`), and mutates `el.style.transform = translate3d(x, y, 0) translate(-50%, -100%)` directly via refs.
- **Accessibility & Sharpness:** Crisp subpixel system monospace text at any DPR, zero blurry canvas-scaled typography, `aria-hidden="true"` on the floating visual chips (all content is mirrored in the semantic step column).
- **Round 1 QA Contrast Lesson:** Initially, `chipSubRefs` had a hardcoded `text-ink-secondary` (`#464E59`) class, making sublabels unreadable dark gray on vermilion `#D94E28` `tone: 'accent'` chips. `SetupCanvas.jsx` now dynamically switches sublabels to `text-accent-ink/90` on `accent` chips and `text-ink-secondary` otherwise.
- **Round 1 QA Mobile Density Lesson (`390px`):** Full-size multi-line chips obscured hardware on `390×844` overhead views. Below Tailwind `sm` (`640px`), `SetupCanvas.jsx` hides chip sublabels (`hidden sm:block`) and tightens padding/font (`px-1.5 py-0.5 text-[9.5px] sm:px-2 sm:text-[11px]`), keeping hardware readable and unclipped.

---

## 3. Camera Rig, Ortho-to-Perspective Matrix Blend & Responsive Framing Math

### 3.1 Why Orthographic Default + Blended Perspective Detail
- **Default (`perspFactor = 0`):** Pure orthographic projection keeps parallel lines strictly parallel — zero perspective distortion, zero wide-angle warping across multi-device desk rows, and an unmistakable IKEA instruction-plate look. Subtle 3D arrives through axonometric angles (`azimuthDeg: 18°–28°`, `elevationDeg: 22°–28°` front 3/4; `164°–168°` rear 3/4) and smooth spherical rotations when flipping around to inspect rear 5-pin DIN ports.
- **Overhead Pull-Up (`05 · Studio Layouts`):** Remains pure orthographic (`perspFactor = 0`), pitching smoothly to **`elevationDeg: 89.5`** (`azimuthDeg: 0`). Using `89.5°` instead of exact `90°` prevents `camera.lookAt()` gimbal-flip singularities when `camera.up = (0, 1, 0)` while looking visually dead-vertical top-down.
- **3D Detail Views (`perspFactor = 0.88–0.9`):** Smoothly introduces real perspective convergence for close-up spatial inspection (e.g., recessed 5-pin DIN semicircle pinouts, USB plug seating, low studio-desk knob-to-screen depth).

### 3.2 Depth-Matched Projection Matrix Blend (`computeBlendedProjectionMatrix`)
Implemented as a pure, DOM-free function returning `Float32Array(16)` (column-major WebGL order) in [`site/src/setup/sceneState.js`](../site/src/setup/sceneState.js#L2272-L2317):

Given `aspect`, `frustumHeight`, `distance` ($d$), `near` ($0.5$), `far` ($80$), and `perspFactor` ($t \in [0, 1]$):

- Let `halfH = frustumHeight / 2`, `halfW = halfH * aspect`, `depthRange = far - near`, and focal scale `f = d / halfH` (equivalent to vertical $\text{fov} = 2 \arctan(\text{halfH} / d)$).
- **Orthographic matrix** $O$:
  - $O_{0} = 1 / \text{halfW},\quad O_{5} = 1 / \text{halfH},\quad O_{10} = -2 / \text{depthRange},\quad O_{14} = -(\text{far} + \text{near}) / \text{depthRange},\quad O_{15} = 1$.
- **Depth-matched perspective matrix** $P$:
  - $P_{0} = f / \text{aspect},\quad P_{5} = f,\quad P_{10} = -(\text{far} + \text{near}) / \text{depthRange},\quad P_{11} = -1,\quad P_{14} = -(2 \cdot \text{far} \cdot \text{near}) / \text{depthRange},\quad P_{15} = 0$.
- **Blend:**
  - Snap strictly to $O$ when $t \le 0.0001$ (guarantees exact `ortho[11] === 0`, `ortho[15] === 1`).
  - Snap strictly to $P$ when $t \ge 0.9999$.
  - Otherwise lerp element-wise: $M_i = (1 - t) O_i + t P_i$.

**Why this beats dolly-zoom (`fov → 0.5°`):** Extreme low-FOV perspective cameras collapse 24-bit depth-buffer precision, causing catastrophic z-fighting between fills, `EdgesGeometry` ink lines, and rear silkscreen plaques. Lerping $O \leftrightarrow P$ keeps `near = 0.5, far = 80` constant and mathematically guarantees **exact NDC $(x, y)$ invariance at the focus plane $z = -d$** for every $t \in [0, 1]$ — zero framing jump during transition! (Asserted in [`sections.test.js`](../site/src/setup/__tests__/sections.test.js#L464-L514).)

### 3.3 Bounded Drag-to-Orbit & Auto-Reset
- When `pose.detailActive === true`, `SetupCanvas.jsx` enables pointer capture (`touchAction: 'none'`), mapping pointer drag into `setOrbitOffset({ yawDeg, pitchDeg })` clamped strictly to **`±38°` yaw** and **`±22°` pitch** in UI (`±40° / ±24°` safety clamp inside engine).
- `Drag to orbit` helper chip appears on `sm:` and up (hidden below `sm` so top-left `3D DETAIL` never collides with the top-right synth switcher on `390px` phones).
- Leaving a detail view or switching sections/guides automatically resets `orbitRef` to `{ yawDeg: 0, pitchDeg: 0 }`.
- Note: shortest-angle interpolation (`shortestAngleTarget` in [`createSetupEngine.js`](../site/src/setup/webgl/createSetupEngine.js#L18-L22)) ensures pivoting from front `24°` → rear `166°` → front `22°` never spins `340°` the long way around.

### 3.4 Aspect-Ratio Auto-Scaling (`getEffectiveFrustumHeight`)
In [`createSetupEngine.js`](../site/src/setup/webgl/createSetupEngine.js#L125-L133):
```js
const minAspect = miscState.isOverhead ? 1.28 : 1.65;
if (aspect < minAspect) {
  return baseHeight * (minAspect / Math.max(aspect, 0.55));
}
return baseHeight;
```
- **Why two thresholds:** On desktop (`1440×900`), the split-pane WebGL stage sits around **`aspect ≈ 1.17`** (`~979×836` or narrower). Early Round 1 used `1.24`, which clipped wide 3/4 rigs horizontally (`synth` left edge / `laptop` right edge). Raising non-overhead `minAspect` to `1.65` gives generous horizontal margin for both 3/4 and `3D Detail` views. Meanwhile, using `1.28` for overhead (`isOverhead === true`) prevents top-down architectural blueprints from shrinking into tiny islands with giant empty side margins on `390×360` mobile (`aspect ≈ 1.08`).

---

## 4. Procedural Hardware Cast, Variant System & Nested Zero-Crossing Cable Routing

### 4.1 Why 100% Procedural Parametric Meshes Beat GLTF/GLB
1. **Zero Asset Fetch / Spinner / Draco Overhead:** Instant first frame after `three` chunk loads; nothing extra to validate against `dist/assets` in `scripts/prerender.mjs`.
2. **Exact Crease Angles:** Parametric boxes, extruded wedge profiles, and cylinders produce clean `EdgesGeometry` linework with zero stray triangulation creases.
3. **Exact Mathematical Socket Anchors:** Every port exposes `{ pos: Vector3, normal: Vector3 }` in actor-local space. Changing a synth variant or moving an actor automatically recalculates world positions, outward strain-relief tangents, plug barrel orientations, and DOM callout coordinates with **zero misalignment**.
4. **Live Parametric Swaps:** Switching `Groovebox` ↔ `19" Rack` ↔ `Keyboard` or `MIDI I/F` ↔ `2-PORT MIDI` or `laptop` ↔ `compact` swaps visible child groups and copies `activeSockets` in place inside the same scene graph.

### 4.2 Complete Actor, Variant & Socket Inventory
Coordinate convention: desk floor is `y = 0`, **`+Z` is front** (OLEDs, knobs, keys facing viewer at azimuth `0°`), **`-Z` is rear** (all 5-pin DIN and ¼" audio jacks). Source: [`site/src/setup/webgl/actors.js`](../site/src/setup/webgl/actors.js).

| Actor ID | Variants & Approximate Dimensions (`W × H × D`) | Key Visual & Animated Features | Exposed Sockets (`local + normal`) |
| :--- | :--- | :--- | :--- |
| **`synth`** (`phaseOffset: 0`) & **`synth2`** (`phaseOffset: 1.65`) | • **`groovebox`** *(default, XL-7-inspired wedge)*: `2.6 × (0.24..0.62) × 1.65`, side cheeks `0.055`<br>• **`rack`** *(2U 19" rackmount)*: `2.38 × 0.50 × 1.18` + twin `0.17` rack ears & slots<br>• **`keyboard`** *(49-key style)*: `2.86 × 0.33 × 1.38`, 18 white key divisions + raised `2+3` black keys + pitch/mod wheels | Recessed dark OLED filter-curve readout (`createFilterCurveReadout`) animated with `time + phaseOffset` so two synths move distinctly; hero knob (`groovebox`/`keyboard` spin Y; `rack` rotary wheel spins Z) with vermilion halo ring when syncing; **rear `-Z` panel** (`buildSynthRearPanel`) with 5-pin DIN semicircle pinout (5 dots across upper 180° arc + bottom keyway notch), twin ¼" `AUDIO L/R` jacks, and `OLD USB` jack with bold vermilion `✗`. | `midiIn` (`-Z`), `midiOut` (`-Z`), `audioOut` (`-Z`), `legacyUsb` (`-Z`), `top` (`+Y`), `front` (`+Z`). Rear socket Z & Y update per variant! |
| **`interface`** | • **`single`** (`MIDI I/F`): `0.88 × 0.24 × 0.54` (2 rear DIN)<br>• **`dual`** (`2-PORT MIDI`): `1.44 × 0.24 × 0.62` (4 rear DIN, `P2`/`P1` LEDs, rear divider) | Optional `badAdapter` child prop (`$5` unbranded teardrop puck + tangled lead + twin vermilion `✗` marks) and `okBadge` `✓` circle toggled by `badAdapterVisible`. Shifts `badAdapter` from `[0.95, 0, 0.06]` (`single`) to `[1.08, 0, 0.45]` (`dual`) so it clears the laptop corner cleanly in `01.b`. | `single`: `dinOut` (`-0.2`), `dinIn` (`+0.2`), `usb` (`+X`).<br>`dual`: `din2Out` (`-0.48`), `din2In` (`-0.18`), `dinOut` (`+0.18`), `dinIn` (`+0.48`), `usb` (`+X`). Plus `top`, `badAdapter`. |
| **`computer`** | • **`laptop`**: base `1.62 × 0.072 × 1.10`, lid `1.62 × 1.04` tilted back `19.5°`<br>• **`compact`** (`HOST` — spare Mac mini / Pi): `0.92 × 0.24 × 0.92` | Laptop displays PatchScreen OLED filter curve when `screenActive`/`knobSyncActive`; right-side recessed port slot for `virtualPort`. Compact box uses minimalist `HOST` top silkscreen + active LED dot for dedicated-hub layouts. | `usb` (`-X`), `virtualPort` (`+X`), `screen`, `top`. |
| **`tablet`** *(iPad)* | Sealed slab `1.18 × 0.042 × 0.84` on tucked center stand lip, tilted `21°` (`0.36 rad`) | **HARD RULE: ZERO ports, ZERO cutouts, ZERO cables, ZERO dongles on all 4 edges.** Displays `WI-FI SCREEN` readout when active or `wifiActive`. | `top` (`+Y`), `center` (`+Y`). *(No port sockets exist!)* |
| **`audio`** | Central `AUDIO I/F` `0.88 × 0.24 × 0.56` + twin flanking `0.38 × 0.54 × 0.38` nearfield monitors | Twin front gain knobs, woofer rings + tweeter rings; visually proves analog audio bypasses PatchScreen completely. | `audioIn` (`x=-0.18, +Z`), `audioIn2` (`x=+0.18, +Z`), `usbLink` (`+X`), `top`. |
| **`workstation`** (`DAW`) | Plinth `0.92 × 0.055 × 0.56`, neck `0.18 × 0.36`, widescreen `1.92 × 1.02` | Minimalist 4-lane horizontal DAW timeline clip blocks + moving vermilion playhead bar when `dawActive` (`!reducedMotion`). Top edge `DAW` label for overhead clarity. | `midiLink` (`-X`), `audioLink` (`+X`), `top`. |

#### Rear-Panel Silkscreen Clearance Math (`buildSynthRearPanel`)
Round 2 QA caught DIN socket rings clipping into `MIDI OUT` / `MIDI IN` silkscreen text on thinner `rack` and `keyboard` rear panels. Parameterizing `dinScale`, `yCenter`, `labelGap`, and `labelH` fixed all three cleanly:

| Variant | `rearZ` | `yCenter` | `bayWidth × bayHeight` | `xSpread` | `dinScale` | `labelGap` | `labelH` | Clearance Result |
| :--- | :---: | :---: | :---: | :---: | :---: | :---: | :---: | :--- |
| `groovebox` | `-0.825` | `0.255` | `2.38 × 0.42` | `1.00` | `0.92` | `0.182` | `0.072` | Ring top `0.388` < Label bottom `0.401` |
| `rack` | `-0.590` | `0.215` | `2.18 × 0.40` | `0.92` | `0.86` | `0.175` | `0.068` | Ring top `0.340` < Label bottom `0.356` |
| `keyboard` | `-0.690` | `0.145` | `2.52 × 0.30` | `1.06` | `0.72` | `0.148` | `0.060` | Ring top `0.249` < Label bottom `0.263`, top `0.323 < 0.355` |

### 4.3 Nested Planar U-Loop Cable Topology (`cables.js`)
In [`site/src/setup/webgl/cables.js`](../site/src/setup/webgl/cables.js), all **8 cables** use `CatmullRomCurve3` (`tension: 0.42`) leaving and entering sockets strictly along world-space outward normals (zero poking through chassis walls). Geometries rebuild **only** when the rounded world-socket signature (`lastSig`) changes — zero per-frame allocation/GC during steady playback.

| Cable ID | `from → to` | Radius / Plug | Route Kind & Geometry Notes |
| :--- | :--- | :---: | :--- |
| `usb` | `interface.usb → computer.usb` | `0.028` / `usb` | Low desk curve (`y ≈ 0.055`), `0.22` strain-relief tangents. |
| `dinOutToIn` | `interface.dinOut → synth.midiIn` | `0.032` / `din` | `dinOuter`: single-synth `backZ - 0.86, y = 0.085`; dual-synth (`\|Δx\| > 3.5`) **`backZ - 1.10, y = 0.10`**. |
| `dinInToOut` | `synth.midiOut → interface.dinIn` | `0.032` / `din` | `dinInner`: single-synth `backZ - 0.44, y = 0.21`; dual-synth (`\|Δx\| > 3.5`) **`backZ - 0.84, y = 0.16`**. |
| `din2OutToIn` | `interface.din2Out → synth2.midiIn` | `0.030` / `din` | `din2Inner`: **`backZ - 0.34, y = 0.19`** (innermost loop to `synth2`). |
| `din2InToOut` | `synth2.midiOut → interface.din2In` | `0.030` / `din` | `din2Outer`: **`backZ - 0.58, y = 0.14`** (wraps cleanly outside `din2Inner`). |
| `audioDirect` | `synth.audioOut → audio.audioIn` | `0.026` / `trs` | Direct rear analog lane (`y ≈ 0.08`). |
| `audio2Direct` | `synth2.audioOut → audio.audioIn2` | `0.025` / `trs` | Low second analog lead (`y = 0.05`), dipping cleanly beneath DIN loops into `audio.audioIn2`. |
| `dawVirtual` | `computer.virtualPort → workstation.audioLink` | `0.022` / `none` | Dashed architectural lane swinging cleanly to `maxX + 0.42` around the right edge, keeping tablet open air empty. |

**Why the `dual` 2-Port Socket Order Matters:** Ordering the 4 rear sockets on `2-PORT MIDI` as left pair (`P2`: `din2Out -0.48`, `din2In -0.18` → closer `synth2`) and right pair (`P1`: `dinOut +0.18`, `dinIn +0.48` → farther `synth`) guarantees **4 crisp concentric nested U-loops with zero awkward crossings** behind the desk!

#### Draw-On, Halos, Pulses & Wi-Fi Arcs
- **UV Draw-On (`uProgress ∈ [0..1]`):** Fragment shader discards `vUv.x > uProgress` on static `TubeGeometry` while a molded 3D plug barrel rides `curve.getPointAt(progress)` + `lookAt(point + tangent)` until seated.
- **Gap-Bridge Halos:** Every cable renders an underlying `#D2D7DE` `BackSide` inverted-hull halo (`outlinePx: 2.2`, `opacity * 0.92`, `renderOrder: 2`) so overlapping cables visually *break* cleanly over lower lines like classic CAD/IKEA drafting.
- **Pulse Color Lesson (QA Round 1):** Originally, `accent` (`#D94E28`) cables used off-white `#EEF2F6` pulses, which visually looked like a broken/erased gap right at the `MIDI OUT` plug. Switching `accent` pulse color to **`PALETTE.ink` (`#1E2228`)** keeps the cable solid and unmistakably continuous while still animating direction sharply (`forward` / `bidirectional`). Frozen cleanly under `prefers-reduced-motion`.
- **Whole-Dash Concentric `wifiLink` Arcs:** Four expanding `RingGeometry` sectors (`±0.22π`) float at `y = 0.34` strictly in open air between `computer` and `tablet` (`startDist = 0.92`, `usableSpan = max(0.6, dist - 1.95)`). Fragment shader enforces **whole dashes (`vUv.x * 9.0`) with end margins (`0.02..0.98`)** so no arc ends in an ugly half-clipped sliver.

---

## 5. Storytelling Architecture & Shipped Combinations (`SETUP_GUIDES`)

### 5.1 IKEA Storytelling Principles
1. **Unbroken Object Permanence:** Never hard-cut between disconnected diagrams. The same 3D actors slide, fade, and rotate while the camera smoothly orbits front → rear → front → 90° top-down overhead.
2. **One Physical Concept per Beat:** Split big steps into compact inline subsection pills (`01.a/b`, `03.a/b/c`, `04.a/b`). Highlight *one* active action in vermilion `#D94E28`; settle finished cables to graphite `#1E2228`; dim irrelevant hardware to `0.28–0.52` opacity.
3. **Show the Pitfall as a Physical Prop:** Rather than burying warnings in footnotes, put the generic `$5` cable puck (`✗`) beside the buffered interface (`✓`), and put a bold vermilion `✗` directly over the synth's legacy `OLD USB` port.
4. **Prove Audio Independence Visually:** Always include the `audio` block + direct ¼" cable(s) receding to `ghost` opacity once acknowledged — visually answering *"Does PatchScreen pass my audio?"* with a clear *"No."*
5. **Dual 3D Detail Entry Model:** Support *both* timeline-triggered subsections (`isDetail: true`, e.g., `03.c · 3D Pin Check` / `03.c · 3D Dual Pin Check`) AND clickable `detailView` toggle buttons (`02 · 3D USB Detail`, `03 · 3D Rear View`, `04 · 3D Desk View`). Exiting from a `isDetail` subsection automatically steps back to the previous non-detail subsection in 2D ortho.
6. **Overhead Finale = 2 Scenarios with Variations Within:** Keep top-level scenario choice binary (`A` standalone vs `B` workstation/DAW), putting hardware swaps (*Wireless Tablet*, *Spare Mac/Pi*, *Dual Screens*) as inline variation pills inside each scenario.

### 5.2 Shipped Reference: Guide `01 · Single Synth` (`single-synth`)
| Step | Subsections | 3D Detail View | Key Visual Action |
| :--- | :--- | :--- | :--- |
| **`01 · What You Need`** | `01.a · Parts` · `01.b · Adapter Check` | — (always ortho) | Flat-lay inventory (`Synth`, `USB-MIDI`, `Computer`); `01.b` zooms onto buffered box (`✓`) vs `$5` dongle (`✗`). |
| **`02 · Host Link`** | — | Clickable `3D USB Detail` (`persp: 0.88`, `frustum: 2.35`) | `usb` cable draws from interface to computer (`Hub`). |
| **`03 · Two-Way MIDI`** | `03.a · OUT → IN` · `03.b · IN → OUT` · `03.c · 3D Pin Check` (`isDetail`) | Clickable `3D Rear View` + auto `03.c` (`persp: 0.9`, `frustum: 3.05`) | Camera orbits rear (`164°–166°`); draws crossover DIN loops, flags `OLD USB ✗`, inspects 5-pin semicircle sockets. |
| **`04 · Sound & Screen`** | `04.a · Direct Audio` · `04.b · Open Screen` | Clickable `3D Desk View` (`persp: 0.88`, `2.85` / `3.55`) | `04.a` highlights ¼" analog audio bypass; `04.b` dims audio, activates OLED + animated knob + live laptop screen sync. |
| **`05 · Studio Layouts`** | **A · Simple Rig:** `Single Computer`, `+ Wireless Tablet`, `Dedicated Spare Mac / Pi`<br>**B · Workstation + DAW:** `Studio Computer`, `+ Wireless Tablet on Synth` | — (`89.5°` ortho) | Drafting grid fades in (`0.35`). Swaps `laptop` ↔ `compact`, cable-free `tablet` + Wi-Fi arcs, `workstation` DAW + dashed `dawVirtual`. |

### 5.3 Shipped Reference: Guide `02 · Two Synths + iPad` (`dual-synth-ipad`)
Deep-linkable via `/setup/?guide=dual-synth-ipad`. Adds a compact `Synth 2:` 3-pill override inside Step `01` (defaulting to `getComplementarySynthFormFactor(synthFormFactor)`: `groovebox → rack`, `rack → keyboard`, `keyboard → groovebox`).

| Step | Subsections | 3D Detail View | Key Visual Action |
| :--- | :--- | :--- | :--- |
| **`01 · What You Need`** | `01.a · Parts` · `01.b · 2-Port Interface` | — | `Synth 1` + `Synth 2` + `2-PORT MIDI` + `iPad` (open air) + `Computer`. `01.b` shifts laptop to `x=4.35` so `$5` splitter puck (`✗`) sits cleanly in open space. |
| **`02 · Host Link`** | — | Clickable `3D USB Detail` (`persp: 0.88`, `frustum: 2.5`) | Single USB cable feeds both `P1` and `P2` inside the Hub computer. |
| **`03 · Wire Both Synths`** | `03.a · Synth 1 (Port 1)` · `03.b · Add Synth 2 (Port 2)` · `03.c · 3D Dual Pin Check` (`isDetail`) | Clickable `3D Rear View` + auto `03.c` (`persp: 0.9`, `frustum: 4.35`) | Rear `168°` wide shot reveals **4 nested zero-crossing 5-pin DIN loops** behind both synths & `2-PORT MIDI` (`P1 ↔ Synth 1`, `P2 ↔ Synth 2`). |
| **`04 · Connect the iPad`** | `04.a · Pair iPad over Wi-Fi` · `04.b · Touch Either Synth` | Clickable `3D Desk View` (`persp: 0.88`, `frustum: 6.35`, `target.x: 0.05`) | iPad sits completely cable-free (`[0.55, 0, -2.15]`) receiving open-air Wi-Fi arcs from Computer Hub. `04.b` syncs both synths (`phaseOffset: 0` & `1.65`) + twin direct ¼" audio leads. |
| **`05 · Studio Layouts`** | **A · Dual-Synth + iPad Desk:** `Auto-Follow iPad`, `Dual Screens: Hub + iPad`, `Spare Mac / Pi + iPad`<br>**B · Dual-Synth + iPad + DAW:** `DAW + 2 Synths + iPad`, `Dedicated Hub + DAW` | — (`89.5°` ortho) | Full `2×4` drafting-grid studio blueprint with twin direct audio, 4 nested DIN cables, dashed DAW virtual link, and cable-free wireless iPad. |

---

## 6. Non-Negotiable Brand, Hardware & Terminology Laws

Every future `/setup/` or `/how-to/` animation MUST uphold these invariants (matching [BRAND-AND-LOGO-HANDOFF.md](BRAND-AND-LOGO-HANDOFF.md), [CUSTOMER-ENTRY-AND-SETUP.md](CUSTOMER-ENTRY-AND-SETUP.md), [CASE-STUDY-PAGE-HANDOFF.md](CASE-STUDY-PAGE-HANDOFF.md), and [01-linguistics-and-terminology-audit.md](ux-review/01-linguistics-and-terminology-audit.md)):

1. **Wireless iPad / Tablet Law:** NEVER draw a MIDI cable, USB cable, port cutout, or dongle touching the tablet/iPad in any 3D mesh, cable route, callout socket, or SVG fallback. Only `top` and `center` sockets exist on `tablet` (enforced automatically by `sections.test.js`!).
2. **One Synth = One Hub:** Exactly one computer physically wired to a synth owns that synth's MIDI port. Avoid competing-hub diagrams or "primary vs. secondary server" hierarchies.
3. **Direct Analog Audio Law (`+0.00 ms`):** Synth ¼" analog audio always goes straight to speakers, mixer, or audio interface. PatchScreen never streams, digitizes, or adds latency to audio — and if the wireless iPad sleeps, MIDI notes and audio take zero hit.
4. **MIDI & Network Truths:**
   - **5-pin DIN crossover** (`OUT → IN`, `IN → OUT`) on the **rear panel** of the synth is required for full 2-way sync (reads, discovery, knob feedback).
   - **Buffered interfaces vs `$5` cables:** Unbranded generic USB-MIDI cables drop/corrupt multi-packet patch dumps. Always recommend buffered class-compliant hardware.
   - **Ignore legacy synth USB 1.0 jacks:** Old non-class-compliant ports (e.g., E-MU XL-7 `E-Loader`) are not used.
   - **DAW port ownership:** The Hub owns the raw physical MIDI port; the DAW sends notes through PatchScreen's virtual MIDI port (raw port disabled in DAW prefs); the optional DAW recall plugin opens zero raw MIDI ports.
   - **Local network only:** Wireless screens use plain browsers (Safari 12+ floor) over **local Wi-Fi or Ethernet** — zero cloud, zero WebMIDI, zero Bluetooth MIDI, and never depict real-time musical notes streaming over Wi-Fi from iPad to synth.
   - **Honest project status:** Free & open source on GitHub (early alpha, build from source today); signed `$19` Mac & Windows installers coming soon — no subscription, no account, no cloud.
5. **Musician Vocabulary vs. Banned Internal Jargon:**
   - **Use:** `PatchScreen`, `Synth`, `Patch`, `Part`, `External Controller`, `Auto-Follow`, `Lock View`, `Hub`, `Screen`, `2-way MIDI`, `patch data`, `virtual MIDI`.
   - **Banned on site** (verified automatically by `BANNED_TERMS` in [`sections.test.js`](../site/src/setup/__tests__/sections.test.js#L24-L42)): `SynthMod`, `synthmod`, `MidiPortPool`, `Gate R4`, `Q0`, `Q1`, `Q2`, `Q3`, `Tier 2B`, `S0`, `S1`, `S2`, `S3`, `0x53`, `SQLite`, `midir`, `#token=`.

---

## 7. Architectural Options for the Future "How To" Section (`/setup/` vs `/how-to/`)

| Option | Structure | Pros | Cons | Verdict |
| :--- | :--- | :--- | :--- | :--- |
| **A. Keep Adding Tabs to `/setup/`** | Expand `SETUP_GUIDES` to 6–8 tabs on `/setup/`. | Zero new route work. | Overwhelms first-time users; `sceneState.js` grows monotonically into monolithic branches; single-purpose onboarding diluted by troubleshooting & niche rigs. | **Reject** |
| **B. Separate `/how-to/` MPA Hub with Multi-Canvas Cards** | New `howto/index.html` with one WebGL `<canvas>` per card. | Visual gallery of recipes. | Browsers cap live WebGL contexts at **~8–16 per tab**; mobile Safari crashes or drops contexts quickly when >4–6 canvases exist simultaneously. | **Reject** |
| **C. Lean `/setup/` + Dedicated `/how-to/` with Pooled Single-Context Vignettes** | Keep `/setup/` focused on the **2 core onboarding guides** (`Single Synth` + `Two Synths + iPad`). Extract the shared engine into `site/src/webgl-manual/` and build `/how-to/` as an index of **short 2–4 beat animated recipes** using **one shared WebGL canvas** (or strictly 1 active live canvas swapped via `IntersectionObserver` + crisp static SVG plates for off-screen cards!). | Zero WebGL context-limit risk; instantaneous first paint & SSR/SEO; tiny per-recipe declarative files; preserves `/setup/` simplicity while letting `/how-to/` scale cleanly to 10+ recipes. | Small one-time refactor extracting shared `webgl-manual/` core from `site/src/setup/`. | **Recommended** |

> **Why Static SVG Poster + Active WebGL Viewport Wins on `/how-to/`:** Each How-To card renders its crisp World B inline SVG plate by default (instant, zero GPU cost, printable, accessible). Hovering, clicking `Play / Inspect`, or centering a card in an expanded focus drawer activates the **single shared `<ManualCanvas />`** mounted cleanly over that slot (or in a sticky reader pane matching `/setup/`). Zero context churn, locked 60 fps on old Intel Macs and iPads!

---

## 8. Prioritized "How To" Animated Recipe Backlog (Storyboards & Beat Specs)

All 7 recipes stay strictly within **2–4 crisp IKEA beats** (`3–5` word captions, World B palette, same procedural engine).

### Recipe 1 — Standalone Legacy Synth Station *(Bridges [CASE-STUDY-PAGE-HANDOFF.md](CASE-STUDY-PAGE-HANDOFF.md))*
- **Audience:** Musicians with an old Intel iMac (e.g. 2011 High Sierra), FireWire interface (e.g. MOTU 828mkII), and vintage synth (E-MU XL-7) sitting in a closet.
- **Beats (4):**
  1. *Legacy Hardware Rig:* Flat-lay of `Synth` + `FireWire I/F` + `2011 iMac` (`FW400→FW800` cable callout + *"Main workstation OFF"* badge).
  2. *Standalone Live:* `XL-7` DIN loop → `828mkII` → `iMac` Hub + local screen; analog audio straight into `828mkII` headphone/monitors.
  3. *Add 2nd Synth + Wireless iPad:* USB-MIDI box adds `Synth 2` to the *same* iMac Hub; cable-free `iPad` opens browser over Wi-Fi.
  4. *Bring in Modern Workstation (Optional):* Modern USB4 Mac/Linux joins via **dashed LAN Network MIDI (RTP-MIDI)** link + direct analog audio into workstation interface — *"No rewiring. Turn workstation off anytime."*
- **New Procedural Props Needed:** Compact `firewire` cable badge/variant on `interface` (`828mkII` 1U rack audio+MIDI box with `FW` port label), `lanBridge` dashed icon (`NETWORK MIDI`), optional `imac` desktop stand variant on `computer`.
- **Camera:** Front 3/4 ortho → slight rear pivot on Beat 2 → `89.5°` overhead on Beats 3–4.

### Recipe 2 — USB MIDI Knob Controller for Knobless 19" Rack Synths (`MIDI Learn`)
- **Audience:** Owners of knobless racks (Proteus 2000, Matrix-1000, Roland JV-1080) wanting tactile control.
- **Beats (3):**
  1. *Add a Knob Box:* Compact USB MIDI controller sits in front of `19" Rack` synth + `Computer` Hub.
  2. *Link via MIDI Learn:* Turn physical knob on controller → dashed vermilion pulse hits `Computer` → `MIDI Learn` badge locks parameter → rack OLED filter curve bends live.
  3. *Hands-On Play:* Both controller knob, rack OLED, and wireless tablet curve move in lockstep.
- **New Props Needed:** `controller` actor (`8` rotary knobs, USB-only `+X` cable into `computer`).
- **Camera:** Front 3/4 ortho (`perspFactor: 0`) + optional clickable `3D Knob Map` perspective close-up.

### Recipe 3 — DAW Setup Without MIDI Port Fights
- **Audience:** Logic Pro, Ableton Live, Reason, and REAPER producers experiencing stuck notes, MIDI loops, or busy-port errors.
- **Beats (3):**
  1. *The Conflict (`✗`):* Shows DAW grabbing raw USB-MIDI port directly at the same time as PatchScreen Hub — bold vermilion `✗ PORT BUSY / LOOP` flash.
  2. *One Owner (`✓`):* Disable raw USB-MIDI input in DAW prefs; DAW routes tracks into **PatchScreen Virtual MIDI** dashed lane while Hub exclusively owns the physical cable.
  3. *Optional Total Recall:* Drop optional DAW plugin onto track (dashed localhost recall link to Hub, **zero raw MIDI ports** on plugin); notes always preempt knob sweeps cleanly.
- **New Props Needed:** Minimal `prefsToggle` floating DOM plaque (`RAW PORT: OFF`, `VIRTUAL PORT: ON`) + `pluginStrip` badge docking on `workstation`.
- **Camera:** Overhead `89.5°` architectural diagram (clearest way to read the 3 parallel lanes: *Audio*, *Notes via Virtual MIDI*, *Patch Recall*).

### Recipe 4 — One-Time Synth Front-Panel MIDI Check
- **Audience:** First-time users whose hardware receives notes but ignores knob turns, multi-part edits, or patch reads.
- **Beats (4):**
  1. *`MIDI Mode = Multi`:* Zoomed front-panel synth OLED highlights `MULTI` badge so all 16 parts listen independently.
  2. *`SysEx = On`:* Highlights `RECEIVE / SEND PATCH DATA` toggle enabling 2-way reads/writes.
  3. *`Local Control = Off` (Only With DAW):* Shows why turning `Local Off` prevents double-triggered notes when notes round-trip through a DAW.
  4. *`Device ID` (Multi-Unit):* Two identical racks side-by-side tagged `ID 01` / `ID 02`.
- **New Props Needed:** Alternate OLED plaque modes on `synth` (`checklist` mode displaying crisp monospace status rows on the front OLED glass).
- **Camera:** Tight front-panel **3D Perspective close-up** (`perspFactor: 0.85`, slight `12°` elevation) — showcases the OLED cleanly.

### Recipe 5 — Wireless iPad Studio Workflow
- **Audience:** Musicians repurposing an older iPad (even iOS 12 Safari) as a dedicated screen resting on the synth.
- **Beats (3):**
  1. *Same Local Wi-Fi (Zero Cables):* Hub computer shows minimal local link / QR card; open-air Wi-Fi arcs reach cable-free iPad (**all 4 edges visibly clear**).
  2. *Pin to Home Screen:* Minimal browser-bar → fullscreen HUD transition icon on the iPad slab (`Add to Home Screen`).
  3. *`Auto-Follow` vs `Lock View` + Sleep Safety:* Touch Synth 1 → iPad jumps (`Auto-Follow`); tap lock badge → stays pinned (`Lock View`); dim iPad screen (`SLEEP`) while MIDI & audio continue pulsing at `+0.00 ms`.
- **New Props Needed:** Minimal QR plaque texture on `computer` screen, floating `LOCK` glyph above `tablet`.
- **Camera:** 3/4 ortho pivoting gently closer onto the `computer ↔ tablet` open-air Wi-Fi corridor.

### Recipe 6 — 1-Port `MIDI THRU` Daisy-Chain vs. 2-Port Buffered USB-MIDI
- **Audience:** Musicians asking *"Can I save money with one MIDI port and `MIDI THRU`?"*
- **Beats (3):**
  1. *1-Port `MIDI THRU` Chain (1-Way):* `Hub OUT → Synth 1 IN`, `Synth 1 THRU → Synth 2 IN`. Shows **one-way** vermilion ticks reaching both synths, with `✗ NO PATCH READ BACK` on Synth 2.
  2. *Side-by-Side Trade-Off:* `✓ Works for simple 1-way sends`, `✗ No knob feedback / patch backup from Synth 2`.
  3. *Upgrade to 2-Port Buffered (`✓`):* Swaps in `2-PORT MIDI` box with 4 nested zero-crossing DIN loops — full 2-way bidirectional pulses on both synths!
- **New Props Needed:** `midiThru` third rear socket on `synth` (`THRU` silkscreen beside `IN`/`OUT`) + `dinThru` cable route.
- **Camera:** Rear `168°` ortho comparing both topologies cleanly in place.

### Recipe 7 — Troubleshooting Dropped Patch Reads (`$5` Cable vs Buffered)
- **Audience:** Users hitting scrambled sounds, stalled progress bars, or timeouts when pulling large patches.
- **Beats (2):**
  1. *Unbuffered `$5` Cable (`✗`):* Traveling pulse train breaks into stuttering dropped segments halfway along the gray dongle lead while synth screen shows `ERR / TIMEOUT`.
  2. *Buffered USB-MIDI (`✓`):* Swaps smoothly in place to the buffered aluminum box; solid continuous graphite↔vermilion pulse stream completes cleanly with `✓ PATCH OK`.
- **New Props Needed:** Fragment shader uniform `uDropRate` (`0..1`) on `CABLE_CORE_FRAG` to visually drop/skip ticks inside the `$5` cable demo!
- **Camera:** Close 3/4 ortho centered on `interface` (`frustumHeight ≈ 3.4`).

---

## 9. Module Refactor & Schema Blueprint for Phase Next (`/how-to/`)

When kicking off the `/how-to/` implementation, split the engine cleanly with minimal churn:

### 9.1 Proposed Directory Structure
```text
site/
├── setup/index.html                  # Existing onboarding MPA entry (/setup/)
├── howto/index.html                  # Future How-To index MPA entry (/how-to/)
└── src/
    ├── webgl-manual/                 # Extracted shared World B IKEA WebGL core
    │   ├── materials.js              # From src/setup/webgl/materials.js
    │   ├── actors.js                 # Extensible registry (synth, interface, tablet, controller, ...)
    │   ├── cables.js                 # Nested U-loops + optional thru + uDropRate shader
    │   ├── projection.js             # computeBlendedProjectionMatrix + aspect helpers
    │   ├── createManualEngine.js     # Generalized createSetupEngine (accepts actor subset + pose)
    │   ├── ManualCanvas.jsx          # Shared lazy Three.js wrapper + DOM callout chip pool
    │   └── schema.js                 # defineManualRecipe(), validateRecipe(), banned-jargon lint helper
    ├── setup/                        # Focused onboarding consumer (Guide 01 + Guide 02)
    │   ├── SetupGuide.jsx
    │   ├── SetupStaticFallback.jsx
    │   ├── sections.js
    │   ├── sceneState.js
    │   └── __tests__/sections.test.js
    └── howto/                        # Future modular How-To library
        ├── HowToApp.jsx              # Header + recipe index + pooled active stage drawer
        ├── HowToIndex.jsx            # Filter pills (Setup / DAW / iPad / Troubleshooting) + SVG cards
        ├── recipes/
        │   ├── legacyFirewire.js
        │   ├── midiLearnRack.js
        │   ├── dawNoPortFights.js
        │   ├── synthMidiCheck.js
        │   ├── wirelessIpad.js
        │   ├── midiThruVsDual.js
        │   └── droppedPatchReads.js
        └── __tests__/recipes.test.js # Validates every recipe + wireless tablet + banned-jargon rules
```

### 9.2 Declarative Recipe Schema (`defineManualRecipe`)
```js
export function defineManualRecipe(spec) {
  // Validates id, category, title, beats[], actorIds[], cableIds[], staticSvg, banned terms
  return Object.freeze({
    id: spec.id,                  // e.g. 'daw-no-port-fights'
    number: spec.number,          // e.g. 'H3'
    category: spec.category,      // 'rig' | 'daw' | 'ipad' | 'troubleshooting'
    title: spec.title,            // Short plain-English headline
    summary: spec.summary,        // 1-sentence musician outcome
    readTimeSec: spec.readTimeSec ?? 30,
    actors: spec.actors,          // Minimal subset instantiated by the shared engine
    beats: spec.beats,            // 2–4 beats: { id, label, caption, check?, detailView?, pose }
    renderStaticSvg: spec.renderStaticSvg, // Lightweight World B SVG poster & fallback
  });
}
```

### 9.3 Vite MPA & Prerender Registration
1. Add `howto: fileURLToPath(new URL('./howto/index.html', import.meta.url))` in [`site/vite.config.js`](../site/vite.config.js).
2. Add `HOWTO_URL = '/how-to/'` in [`site/src/components/links.js`](../site/src/components/links.js).
3. Register `'howto/index.html': { entry: 'src/howto-main.jsx', tree: () => <HowToApp /> }` in [`site/src/prerender/pages.jsx`](../site/src/prerender/pages.jsx) (keep `CHAPTER_PAGES = ['index.html']` untouched in `scripts/prerender.mjs`).
4. Keep **0 KB** WebGL loaded on `/` (`index.html`) and initially **0 KB** WebGL executed on `/how-to/` until a user opens/activates a recipe card (all cards show crisp World B SVGs on first paint).

---

## 10. Build, SSR Prerender, Lint & Visual QA Playbook

### 10.1 Commands (`site/`)
```zsh
cd site
npm test         # Vitest 4 (jsdom) — unit tests, storyboardLint, setup invariants
npm run lint     # ESLint 10 flat config (react-hooks v7 + react-refresh)
npm run build    # vite build && node scripts/prerender.mjs
npm run dev      # Vite dev server on http://127.0.0.1:48173
```

> **Note on local tooling:** Ensure Node 22+ / npm are on `PATH` before running commands inside `site/`.

### 10.2 Hard SSR, ESLint & Bundle Invariants
- **Never emit `data-story-stage`** in Node SSR HTML (`scripts/prerender.mjs` throws immediately if found).
- **Every page in `PAGES`** must emit `<header`, `<main`, and `<footer` in `renderToStaticMarkup`.
- **Client-only WebGL imports:** Never import `three` or read `window`, `document`, `matchMedia`, `ResizeObserver`, or `WebGLRenderingContext` at module top level in SSR-reachable files; use `await import('./webgl/createSetupEngine.js')` strictly inside `useEffect`.
- **ESLint `react-refresh/only-export-components`:** `.jsx` files must export **only** React components; keep all constants, schemas, and pure helpers in `.js` files.
- **Bundle isolation check after `npm run build`:** Confirm `dist/index.html` and its imported `main-*.js` chunk contain zero references to `createSetupEngine` or `WebGLRenderer`.
- **Vitest `jsdom` note:** Stub `window.matchMedia` before importing `ScrollTrigger` (matching existing `src/story/__tests__/chapter.test.js`).

### 10.3 Lessons Learned Across QA Rounds 1–3 (Avoid Repeating!)
| Round | Issue Caught in Headless Chrome | Root Fix Applied |
| :---: | :--- | :--- |
| **1** | ~150 `THREE.Material: parameter 'side' has value of undefined.` warnings | Default `side: options.side ?? FrontSide` in `createFlatFillMaterial` ([`materials.js`](../site/src/setup/webgl/materials.js#L56)). |
| **1** | Split-pane horizontal clipping (`aspect ≈ 1.17`) | Raise `minAspect` to `1.65` for 3/4 & detail views (`1.28` for overhead) in `getEffectiveFrustumHeight` ([`createSetupEngine.js`](../site/src/setup/webgl/createSetupEngine.js#L125-L133)). |
| **1** | White `#EEF2F6` pulse looked like erased gap on `#D94E28` cable | Use `PALETTE.ink` (`#1E2228`) pulses on `accent` cables ([`cables.js`](../site/src/setup/webgl/cables.js#L106-L112)). |
| **1** | Unreadable dark sublabels on vermilion callout chips | Dynamically toggle `text-accent-ink/90` when `tone === 'accent'` ([`SetupCanvas.jsx`](../site/src/setup/SetupCanvas.jsx#L127-L133)). |
| **1** | `390px` overhead chip collisions | Hide chip sublabels below `sm` and tighten mobile chip padding/font ([`SetupCanvas.jsx`](../site/src/setup/SetupCanvas.jsx#L121-L133)) + spread overhead callout offsets. |
| **2** | DIN socket rings clipping rear `MIDI OUT` / `MIDI IN` labels on `rack` & `keyboard` | Parameterized `dinScale` / `labelGap` / `labelH` inside `buildSynthRearPanel` ([`actors.js`](../site/src/setup/webgl/actors.js#L416-L587)). |
| **2** | Top-left `3D DETAIL` + `Drag to orbit` colliding with top-right Synth Switcher on `390px` | Hid `Drag to orbit` below `sm` and used `shortLabel` (`Rack`, `Keys`) on `< sm`. |
| **3** | Dual-guide `01.b` `$5` splitter puck overlapping laptop corner | Moved `dual` `badAdapter` to `[1.08, 0, 0.45]` and shifted laptop `+0.5` X to `4.35` ([`actors.js`](../site/src/setup/webgl/actors.js#L1732-L1736), [`sceneState.js`](../site/src/setup/sceneState.js#L1558-L1565)). |
| **3** | Dual-guide `04.a` / `04.b` tight left/right framing | Widened `04.a` ortho to `7.2`, `04.b` ortho to `7.5`, and `04.b` `3D Desk View` to `frustumHeight: 6.35, target.x: 0.05` ([`sceneState.js`](../site/src/setup/sceneState.js#L2065-L2081)). |

### 10.4 Pre-Merge Visual Verification Checklist
For every new `/setup/` edit or `/how-to/` recipe:
1. Run `npm test && npm run lint && npm run build` (0 errors, 0 warnings).
2. Confirm `dist/index.html` loads **0 KB** WebGL and has zero `data-story-stage`.
3. Capture `1440×900` desktop **and** `390×844` mobile screenshots across every beat, 3D detail view, and overhead layout — check:
   - Zero console errors, zero `THREE.Material` warnings, zero failed requests.
   - Zero cables/dongles/ports touching `tablet` on all 4 edges.
   - Zero overlapping callout chips or clipped leftmost/rightmost letters.
   - Rear-panel silkscreen labels clear of socket rings across `groovebox`, `rack`, and `keyboard`.
   - `prefers-reduced-motion: reduce` emits crisp inline SVG fallbacks with `hasCanvas: false`.
   - `Exit 3D ...` button returns cleanly to 2D ortho even when entered from a timeline `isDetail` subsection.
