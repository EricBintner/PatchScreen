# PatchScreen Marketing Site (`site/`)

Minimal scroll-choreographed marketing site and interactive IKEA-style WebGL setup guide themed in **World B (Machined Aluminum & Braun Industrial)** with a placeholder **dotless `B6`** SVG logo.

All copy and links match the actual `v0.1 Alpha` repo state ([`../docs/CUSTOMER-ENTRY-AND-SETUP.md`](../docs/CUSTOMER-ENTRY-AND-SETUP.md), [`../SYNTHS.md`](../SYNTHS.md), [`../TODO.md`](../TODO.md)). `/download` and `/demo` routes are intentionally omitted until post-`R1`/`R2` packaging and Universal Binary installers land.

## Routes (Vite MPA)

- **`/` (`index.html`)** — 5-stop pinned scroll story (`hero`, `screen`, `edit`, `recall`, `close`) linking directly to `/setup/`, GitHub (`EricBintner/PatchScreen`), `SYNTHS.md`, Synth Requests, and `SPEC.md`. Loads **0 KB** of WebGL.
- **`/setup/` (`setup/index.html`)** — Single continuous **World B 2-color IKEA WebGL setup guide** (`three@0.188.0`, dynamically imported only on `/setup/`). Supports two combinations (`01 · Single Synth` and `02 · Two Synths + iPad`, deep-linkable via `?guide=dual-synth-ipad`), live synth form-factor switching (`Groovebox` / `19" Rack` / `Keyboard`), clickable & timeline-triggered `3D Detail` views, 90° orthographic overhead studio blueprints, and crisp inline SVG fallbacks for SSR prerendering, `prefers-reduced-motion`, and no-WebGL environments.

For full architectural thinking, visual grammar, projection-blend math, QA lessons, and the future **`/how-to/`** animated recipe roadmap, see **[`../docs/SETUP-AND-HOWTO-WEBGL-PLAN.md`](../docs/SETUP-AND-HOWTO-WEBGL-PLAN.md)**.

## Setup Guide Module Structure (`src/setup/`)

```text
src/setup/
├── sections.js                # SETUP_GUIDES, SYNTH_FORM_FACTORS, section/scenario schemas
├── sceneState.js              # Pure resolveScenePose() + computeBlendedProjectionMatrix()
├── SetupGuide.jsx             # Split drafting-table layout, guide switcher, step/detail controls
├── SetupCanvas.jsx            # Client-only lazy Three.js wrapper, orbit drag, DOM callout pool
├── SetupStaticFallback.jsx    # 2-color inline SVG plates for SSR, reduced motion & no-WebGL
├── webgl/
│   ├── materials.js           # World B flat HLR fills, instanced thick edges & hull outline shaders
│   ├── actors.js              # Procedural hardware cast (synth, synth2, interface, computer, tablet, audio, workstation)
│   ├── cables.js              # Nested zero-crossing DIN U-loops, draw-on plugs, Wi-Fi arcs & drafting grid
│   └── createSetupEngine.js   # GSAP camera/actor engine, aspect auto-fit & anchor projection
└── __tests__/
    └── sections.test.js       # Pose coverage, ortho↔persp NDC invariance, wireless iPad & jargon lint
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
- **Setup guide copy, combinations & future How-To recipes:** `src/setup/sections.js`, `src/setup/sceneState.js`, and [`../docs/SETUP-AND-HOWTO-WEBGL-PLAN.md`](../docs/SETUP-AND-HOWTO-WEBGL-PLAN.md).
- **Theme tokens:** `src/tokens.css` (1:1 match with `ui/shell/tokens.css` `[data-theme="metal"]`).
