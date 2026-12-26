# PatchScreen Marketing Site (`site/`)

Minimal scroll-choreographed marketing site and interactive IKEA-style WebGL storytelling stage themed in **World B (Machined Aluminum & Braun Industrial)** with a placeholder **dotless `B6`** SVG logo.

All copy and links match the actual `v0.1 Alpha` repo state ([`../docs/CUSTOMER-ENTRY-AND-SETUP.md`](../docs/CUSTOMER-ENTRY-AND-SETUP.md), [`../SYNTHS.md`](../SYNTHS.md), [`../TODO.md`](../TODO.md)). `/download` and `/demo` routes are intentionally omitted until post-`R1`/`R2` packaging and Universal Binary installers land.

## Routes (Vite MPA)

- **`/` (`index.html`)** — 5-stop pinned scroll story (`hero`, `screen`, `edit`, `recall`, `close`) linking directly to `/setup/`, GitHub (`EricBintner/PatchScreen`), `SYNTHS.md`, Synth Requests, and `SPEC.md`. Loads **0 KB** of WebGL.
- **`/setup/` (`setup/index.html`)** — Non-linear **3-Scenario World B WebGL showcase** (`three@0.188.0`, dynamically imported only on `/setup/`) with responsive large-screen spatial scaling:
  - **`Classic Synth`** — One synth paired 1:1 with a live Filter Curve screen; `Direct Audio` sits at **50% opacity**. Switching to `Rack` automatically adds a **50% opacity** `MIDI Keys` or `4×4` `Drum Pad` controller out front (**Rack Completeness Rule**).
  - **`Local Devices`** — Two synths sharing one central `2-PORT MIDI` hub with a **100% cable-free wireless iPad** (Filter Curve vs. 4-stage ADSR Envelope) and automatic front controller on any `Rack` synth.
  - **`DAW & Studio`** — Full studio rig showing a **50% opacity** `DAW` and front controller alongside **100% opacity** hero synths and 1:1 screens, plus the 3D `Rear Ports` view exposing all four symmetric DIN loops.
  - Features an always-direct **`2D | 3D`** toggle (bounded drag-to-orbit in 3D), live **`Groovebox | Rack | Keys`** switcher, bottom **Scenario Switcher bar**, variation pills restricted to hardware/rig choices (`Direct`, `MIDI Keys`, `Drum Pad`) or port inspection (`Rear Ports` — no `"Overhead"` camera-mode pills), dot-only signal legend, single-line chips (muted at `0.58` opacity on `50%` supporting gear), and inline SVG fallbacks for SSR prerendering, `prefers-reduced-motion`, and no-WebGL environments.

> **Earlier Wiring Manual Template:** Git commit `1df01b5` preserves the earlier 2-guide step-by-step wiring manual (`Single Synth` + `Two Synths + iPad`, `$5` cable check, rear `OUT → IN` crossover plumbing, `← Prev` / `Next →` navigation) as a parked starting point for the future **`/how-to/`** section.

For **external reviewer context** (founder intentions, creative rules, and review scope), read **[`../docs/SETUP-PAGE-HANDOFF.md`](../docs/SETUP-PAGE-HANDOFF.md)**. For the full 7-phase evolution, visual grammar, projection-blend math, QA lessons, and **`/how-to/`** roadmap, see **[`../docs/SETUP-AND-HOWTO-WEBGL-PLAN.md`](../docs/SETUP-AND-HOWTO-WEBGL-PLAN.md)**.

## Setup Stage Module Structure (`src/setup/`)

```text
src/setup/
├── sections.js                # 9 ACTOR_IDS, 10 CABLE_IDS, SYNTH_FORM_FACTORS, 3 non-linear SECTIONS
├── sceneState.js              # Pure resolveScenePose(), computeStageSpread(), computeBlendedProjectionMatrix()
├── SetupGuide.jsx             # Split stage, named scenario rail + bottom switcher, dot-only legend, CTA
├── SetupCanvas.jsx            # Lazy Three.js wrapper, 2D | 3D toggle, drag-orbit, muted DOM chip pool
├── SetupStaticFallback.jsx    # 3-scenario World B SVG fallback (0.5 opacity gear, SSR/reduced motion)
├── webgl/
│   ├── materials.js           # World B + cyan PALETTE, HLR fills, thick edges & hull/cable shaders
│   ├── actors.js              # 9 procedural actors (+ 4×4 drumpad variant), dual OLED readouts & rear math
│   ├── cables.js              # 10 CatmullRom routes, front-aisle keysRight, narrowed Wi-Fi arcs, 36×36 grid
│   └── createSetupEngine.js   # GSAP tweens, variant forwarding, muted anchor sig, aspect auto-fit & dispose()
└── __tests__/
    └── sections.test.js       # 3-scenario, Rack Completeness, 50% opacity, spread, matrix, tablet & jargon/'overhead' lint
```

## Commands

```zsh
cd site
npm install
npm run dev      # Local dev server on http://127.0.0.1:48173
npm test         # Vitest unit tests + storyboardLint + setup invariants
npm run lint     # ESLint check
npm run build    # Vite MPA build + SSR prerender into dist/
```

## Where to Swap Assets Later

- **Final logo SVG:** `src/components/BrandMark.jsx` and `public/favicon.svg` (currently dotless `B6` placeholder).
- **Landing screen animations / mockups:** `src/story/landing/mockups.jsx` and `src/story/landing/actions.js`.
- **Landing copy:** `src/story/landing/copy.jsx` and `src/story/landing/ClosingBlock.jsx`.
- **Setup stage copy, poses & future `/how-to/` recipes:** `src/setup/sections.js`, `src/setup/sceneState.js`, and [`../docs/SETUP-AND-HOWTO-WEBGL-PLAN.md`](../docs/SETUP-AND-HOWTO-WEBGL-PLAN.md).
- **Theme tokens:** `src/tokens.css` (1:1 match with `ui/shell/tokens.css` `[data-theme="metal"]`).
