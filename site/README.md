# PatchScreen Marketing Site (`site/`)

Minimal scroll-choreographed marketing site and interactive IKEA-style WebGL storytelling stage themed in **World B (Machined Aluminum & Braun Industrial)** with a placeholder **dotless `B6`** SVG logo.

All copy and links match the actual `v0.1 Alpha` repo state ([`../docs/CUSTOMER-ENTRY-AND-SETUP.md`](../docs/CUSTOMER-ENTRY-AND-SETUP.md), [`../SYNTHS.md`](../SYNTHS.md), [`../TODO.md`](../TODO.md)). `/download` and `/demo` routes are intentionally omitted until post-`H1`/`H2` free cross-OS desktop installers (with `P1` macOS notarization) land alongside the optional `$9.99` tablet companion app roadmap.

## Routes (Vite MPA)

- **`/` (`index.html`)** — 5-stop pinned scroll story (`hero`, `screen`, `edit`, `recall`, `close`) linking directly to `/setup/`, GitHub (`EricBintner/PatchScreen`), `SYNTHS.md`, Synth Requests, and `SPEC.md`. Loads **0 KB** of WebGL.
- **`/setup/` (`setup/index.html`)** — One World B WebGL stage (`three@0.188.0`, dynamically imported only on `/setup/`) that says one thing: PatchScreen is a dedicated screen for your synth. It has exactly two controls:
  - **Scenario** (bottom): `One synth` · `Two synths` · `With a DAW`. Picks the rig.
  - **Detail** (top-left): `The idea` · `How it connects` · `In your studio`. Picks how much of the studio is drawn. Drag-to-rotate is available only at `How it connects`; a vertical swipe on a touch screen still scrolls the page.
  - Each synth and its screen share one colour. Every cable is thin graphite. The DAW, speakers and controller keys are 50% ghosts, and nothing ever attaches to the tablet. Inline SVG fallbacks cover SSR prerendering, `prefers-reduced-motion`, and no-WebGL environments.
  - Design: [`../docs/SETUP-SCENE-CLARITY-DESIGN.md`](../docs/SETUP-SCENE-CLARITY-DESIGN.md).

> **Earlier Wiring Manual Template:** Git commit `1df01b5` preserves the earlier 2-guide step-by-step wiring manual (`Single Synth` + `Two Synths + iPad`, `$5` cable check, rear `OUT → IN` crossover plumbing, `← Prev` / `Next →` navigation) as a parked starting point for the future **`/how-to/`** section.

For **external reviewer context** (founder intentions, creative rules, and review scope), read **[`../docs/SETUP-PAGE-HANDOFF.md`](../docs/SETUP-PAGE-HANDOFF.md)**. For the full 7-phase evolution, visual grammar, projection-blend math, QA lessons, and **`/how-to/`** roadmap, see **[`../docs/SETUP-AND-HOWTO-WEBGL-PLAN.md`](../docs/SETUP-AND-HOWTO-WEBGL-PLAN.md)**.

## Setup Stage Module Structure (`src/setup/`)

```text
src/setup/
├── sections.js                # ACTOR_IDS, CABLE_IDS, 3 SECTIONS, 3 DETAIL_LEVELS, chip LABELS
├── sceneState.js              # Pure resolveScenePose(sectionId, detailLevel, orbitActive, spread)
├── orbitGesture.js            # Pure drag-start classifier: wait, page scroll, or orbit
├── SetupGuide.jsx             # Split stage, Scenario + Detail controls, copy, CTA
├── SetupCanvas.jsx            # Lazy Three.js wrapper, drag-to-rotate at "How it connects", DOM chip pool
├── SetupStaticFallback.jsx    # SVG version of the same nine cells
├── webgl/
│   ├── materials.js           # World B PALETTE, HLR fills, thick edges & hull/cable shaders
│   ├── actors.js              # Procedural actors, two-line LCD readout, panel readout
│   ├── cables.js              # Cable specs and CatmullRom routes, Wi-Fi arcs
│   └── createSetupEngine.js   # GSAP tweens, anchor projection, aspect auto-fit & dispose()
└── __tests__/                 # Model, fallback, canvas and page tests (webgl/__tests__/ for cables, readouts and the engine)
```

## Commands

```zsh
cd site
npm install
npm run dev      # Local dev server on http://127.0.0.1:48173
npm test         # Vitest unit tests + storyboardLint + setup + metadata invariants
npm run lint     # ESLint check
npm run build    # Vite MPA build + SSR prerender into dist/
```

## Production Deploy (`https://patchscreen.app`)

Deploys run via [`.github/workflows/deploy-site.yml`](../.github/workflows/deploy-site.yml) to Netlify **only** when pushing `main` with `--deploy` (e.g., `./scripts/push.sh --deploy` or `git commit -m "... --deploy" && git push`) or via manual `workflow_dispatch`. Full Netlify + Cloudflare DNS instructions: **[`../docs/NETLIFY-CLOUDFLARE-DEPLOY.md`](../docs/NETLIFY-CLOUDFLARE-DEPLOY.md)**.

## Where to Swap Assets Later

- **Final logo SVG:** `src/components/BrandMark.jsx` and `public/favicon.svg` (currently dotless `B6` placeholder).
- **Landing screen animations / mockups:** `src/story/landing/mockups.jsx` and `src/story/landing/actions.js`.
- **Landing copy:** `src/story/landing/copy.jsx` and `src/story/landing/ClosingBlock.jsx`.
- **Setup stage copy, poses & future `/how-to/` recipes:** `src/setup/sections.js`, `src/setup/sceneState.js`, and [`../docs/SETUP-AND-HOWTO-WEBGL-PLAN.md`](../docs/SETUP-AND-HOWTO-WEBGL-PLAN.md).
- **Theme tokens:** `src/tokens.css` (1:1 match with `ui/shell/tokens.css` `[data-theme="metal"]`).
