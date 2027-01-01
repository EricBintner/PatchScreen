# PatchScreen Marketing Site (`site/`)

Minimal scroll-choreographed marketing site and interactive IKEA-style WebGL storytelling stage themed in **World B (Machined Aluminum & Braun Industrial)** with a placeholder **dotless `B6`** SVG logo.

All copy and links match the actual `v0.1 Alpha` repo state ([`../docs/CUSTOMER-ENTRY-AND-SETUP.md`](../docs/CUSTOMER-ENTRY-AND-SETUP.md), [`../SYNTHS.md`](../SYNTHS.md), [`../TODO.md`](../TODO.md)). The primary CTA is `Download`, which points at the latest GitHub release (`DOWNLOAD_URL` in `src/components/links.js`) until an on-site download page that detects the visitor's platform exists. `Synth List` points at `SYNTHS.md` (`SYNTHS_URL`) until an on-site page explaining how synth support works exists. The site names no price and links to no app store; the tablet apps are found in the stores, not advertised here. A `/demo` route is intentionally omitted.

## Routes (Vite MPA)

- **`/` (`index.html`)** — 6-stop pinned scroll story (`hero`, `sync`, `edit`, `second`, `recall`, `close`) told on one World B WebGL scene, the same one `/setup/` uses. The scene stays on stage while the copy changes beside it; the laptop shows the real app at `edit`. three.js is fetched only after first paint, and never on screens under 744px wide or 480px tall (a phone, upright or on its side) or with reduced motion, which get the same story as still drawings, each cropped to its own picture so it fills a phone's width. Its three CTAs are `Download` (latest GitHub release), `How it connects` (`/setup/`) and `Synth List` (`SYNTHS.md`). Design: [`../docs/LANDING-SCENE-DESIGN.md`](../docs/LANDING-SCENE-DESIGN.md).
- **`/setup/` (`setup/index.html`)** — One World B WebGL stage (`three@0.188.0`, dynamically imported) that says one thing: PatchScreen is a dedicated screen for your synth. It has exactly two controls:
  - **Scenario** (bottom): `One synth` · `Two synths` · `With a DAW`. Picks the rig.
  - **Detail** (top-left): `The idea` · `How it connects` · `In your studio`. Picks how much of the studio is drawn. Drag-to-rotate is available only at `How it connects`; a vertical swipe on a touch screen still scrolls the page.
  - Each synth and its screen share one colour. Every cable is thin graphite. The DAW, speakers and controller keys are 50% ghosts, and nothing ever attaches to the tablet. Inline SVG fallbacks cover SSR prerendering, `prefers-reduced-motion`, and no-WebGL environments.
  - Design: [`../docs/SETUP-SCENE-CLARITY-DESIGN.md`](../docs/SETUP-SCENE-CLARITY-DESIGN.md).

> **Earlier Wiring Manual Template:** Git commit `1df01b5` preserves the earlier 2-guide step-by-step wiring manual (`Single Synth` + `Two Synths + iPad`, `$5` cable check, rear `OUT → IN` crossover plumbing, `← Prev` / `Next →` navigation) as a parked starting point for the future **`/how-to/`** section.

For **external reviewer context** (founder intentions, creative rules, and review scope), read **[`../docs/SETUP-PAGE-HANDOFF.md`](../docs/SETUP-PAGE-HANDOFF.md)**. For the full 7-phase evolution, visual grammar, projection-blend math, QA lessons, and **`/how-to/`** roadmap, see **[`../docs/SETUP-AND-HOWTO-WEBGL-PLAN.md`](../docs/SETUP-AND-HOWTO-WEBGL-PLAN.md)**.

## Scene Module Structure (`src/scene/`, `src/setup/`, `src/story/landing/`)

```text
src/scene/                     # Shared by / and /setup/
├── sections.js                # ACTOR_IDS, CABLE_IDS, 3 SECTIONS, 3 DETAIL_LEVELS, chip LABELS
├── sceneState.js              # Pure resolveScenePose(sectionId, detailLevel, orbitActive, spread)
├── SceneCanvas.jsx            # Lazy Three.js wrapper: engine lifecycle, canvas, DOM chip pool
├── SceneStaticFallback.jsx    # SVG version of the nine cells (`bare`, `wifi` for the landing)
├── webgl/
│   ├── materials.js           # World B PALETTE, HLR fills, thick edges & hull/cable shaders
│   ├── actors.js              # Procedural actors, two-line LCD readout, panel readout, app screen
│   ├── cables.js              # Cable specs and CatmullRom routes, Wi-Fi arcs
│   └── createSetupEngine.js   # GSAP tweens, anchor projection, loadAppScreen, setActive, dispose
└── __tests__/                 # Model, fallback and canvas tests (webgl/__tests__/ for the engine)

src/setup/                     # /setup/ only
├── orbitGesture.js            # Pure drag-start classifier: wait, page scroll, or orbit
├── SetupGuide.jsx             # Split stage, Scenario + Detail controls, copy, CTA
└── SetupCanvas.jsx            # SceneCanvas plus drag-to-rotate at "How it connects"

src/story/landing/             # / only
├── storyboard.js              # 6 stops: pacing and copy slot
├── landingPose.js             # Pure resolveLandingPose(stopId, spread, aspect): a setup cell + camera
├── LandingScene.jsx           # The chapter's backdrop: SceneCanvas in the scene region
├── StopStill.jsx              # Still drawing per stop (stacked page, pre-WebGL, no-WebGL)
├── AppScreenStill.jsx         # The edit stop's still: the app picture in a drawn laptop
└── copy.jsx, copyEntries.jsx, HeroColumn.jsx, ClosingBlock.jsx, panels.jsx, chapter.js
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
- **Landing scene framing:** `src/story/landing/landingPose.js` (camera per stop) and `.landing-copy` / `.landing-scene` in `src/index.css` (where copy and scene sit).
- **App picture on the laptop (`public/app-screen.webp`):** a 1600 × 956 capture of the app's demo mode. To retake it, serve `../ui/` on a free port, then:

  ```zsh
  "/Applications/Google Chrome.app/Contents/MacOS/Google Chrome" --headless=new --disable-gpu --hide-scrollbars \
    --window-size=1280,765 --force-device-scale-factor=1.25 --virtual-time-budget=6000 \
    --screenshot=/tmp/app-screen.png "http://127.0.0.1:<port>/shell/?demo=1"
  cwebp -q 88 /tmp/app-screen.png -o public/app-screen.webp
  ```
- **Landing copy:** `src/story/landing/copy.jsx` and `src/story/landing/ClosingBlock.jsx`.
- **Setup stage copy, poses & future `/how-to/` recipes:** `src/scene/sections.js`, `src/scene/sceneState.js`, and [`../docs/SETUP-AND-HOWTO-WEBGL-PLAN.md`](../docs/SETUP-AND-HOWTO-WEBGL-PLAN.md).
- **Theme tokens:** `src/tokens.css` (1:1 match with `ui/shell/tokens.css` `[data-theme="metal"]`).
