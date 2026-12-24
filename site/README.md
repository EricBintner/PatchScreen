# PatchScreen Marketing Site (`site/`)

Minimal scroll-choreographed marketing site and interactive IKEA-style WebGL storytelling stage themed in **World B (Machined Aluminum & Braun Industrial)** with a placeholder **dotless `B6`** SVG logo.

All copy and links match the actual `v0.1 Alpha` repo state ([`../docs/CUSTOMER-ENTRY-AND-SETUP.md`](../docs/CUSTOMER-ENTRY-AND-SETUP.md), [`../SYNTHS.md`](../SYNTHS.md), [`../TODO.md`](../TODO.md)). `/download` and `/demo` routes are intentionally omitted until post-`R1`/`R2` packaging and Universal Binary installers land.

## Routes (Vite MPA)

- **`/` (`index.html`)** — 5-stop pinned scroll story (`hero`, `screen`, `edit`, `recall`, `close`) linking directly to `/setup/`, GitHub (`EricBintner/PatchScreen`), `SYNTHS.md`, Synth Requests, and `SPEC.md`. Loads **0 KB** of WebGL.
- **`/setup/` (`setup/index.html`)** — Compacted **4-chapter World B WebGL storytelling stage** (`three@0.188.0`, dynamically imported only on `/setup/`):
  - **`01 · 1:1 Screen`** — One synth paired 1:1 with a modern Filter Curve screen while analog audio stays direct.
  - **`02 · Dedicated Screens`** — Two synths, each with its own dedicated 1:1 screen (Filter vs. 4-stage ADSR Envelope on a cable-free wireless iPad over local Wi-Fi).
  - **`03 · Central Hub`** — One computer owns every MIDI port, feeds wireless UI, and connects to a DAW with zero port conflicts (`Rear Ports` exposes symmetric zero-crossing DIN wings).
  - **`04 · Studio Scale`** — Slides the iPad out and fronts each synth with a full-size 61-key master keyboard (`Overhead` & `+ Sidecar` `89.5°` blueprints).
  - Features a compact **`2D | 3D`** stage toggle (bounded drag-to-orbit in 3D), live **`Groovebox | Rack | Keys`** switcher (auto-pairing the second synth), dot-only signal legend, single-line chips, and crisp inline SVG fallbacks for SSR prerendering, `prefers-reduced-motion`, and no-WebGL environments.

> **Earlier Wiring Manual Template:** Git commit `1df01b5` preserves the earlier 2-guide step-by-step wiring manual (`Single Synth` + `Two Synths + iPad`, `$5` cable check, rear `OUT → IN` crossover plumbing) as a parked starting point for the future **`/how-to/`** section.

For the full 5-phase evolution, visual grammar, projection-blend math, QA lessons, and unaccomplished **`/how-to/`** roadmap, see **[`../docs/SETUP-AND-HOWTO-WEBGL-PLAN.md`](../docs/SETUP-AND-HOWTO-WEBGL-PLAN.md)**.

## Setup Stage Module Structure (`src/setup/`)

```text
src/setup/
├── sections.js                # 9 ACTOR_IDS, 10 CABLE_IDS, SYNTH_FORM_FACTORS, 4 SECTIONS
├── sceneState.js              # Pure resolveScenePose() + computeBlendedProjectionMatrix()
├── SetupGuide.jsx             # Split stage, 01–04 rail, dot-only legend, minimal chapter cards, CTA
├── SetupCanvas.jsx            # Lazy Three.js wrapper, 2D | 3D toggle, drag-orbit, DOM chip pool
├── SetupStaticFallback.jsx    # Minimal World B inline SVG fallback (SSR, reduced motion, no-WebGL)
├── webgl/
│   ├── materials.js           # World B + cyan PALETTE, HLR fills, thick edges & hull/cable shaders
│   ├── actors.js              # 9 procedural actors, dual OLED readouts, symmetric 2-port MIDI & rear math
│   ├── cables.js              # 10 CatmullRom routes, symmetric wings, outer controller lanes & Wi-Fi arcs
│   └── createSetupEngine.js   # GSAP tweens, aspect auto-fit, anchor projection & dispose()
└── __tests__/
    └── sections.test.js       # Pose invariants, ortho↔persp NDC check, wireless iPad, single-line & jargon lint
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
