# Landing Page WebGL Scene — Implementation Plan

<!-- GitHub Pages builds docs/ with Jekyll, whose Liquid reads the JSX double braces below as its own tags. The raw markers switch it off for this file. {% raw %} -->

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.
>
> **Status:** Executed on branch `site/landing-scene`. The code listings below are the plan as written; the framing constants tuned in Task 12 and the differences listed at the top of the design are in the source.

**Goal:** Replace the landing page's AI photo and flat mock-up cards with the `/setup/` WebGL scene, held on stage for the whole page while six stops of copy change beside it, as designed in [LANDING-SCENE-DESIGN.md](LANDING-SCENE-DESIGN.md).

**Architecture:** The scene code moves from `site/src/setup/` to a shared `site/src/scene/` folder, and the engine-hosting half of `SetupCanvas` becomes `SceneCanvas`. A new pure function, `resolveLandingPose`, wraps the existing `resolveScenePose` and overrides the camera per stop. The pinned story framework gains an optional `chapter.Backdrop`, which the landing chapter uses to mount one canvas (`LandingScene`) in place of its DOM actors. The engine gains two things: the real app image on the laptop screen, and `setActive` to stop drawing off screen.

**Tech Stack:** React 19, Vite 8 (multi-page), three.js 0.188, GSAP + ScrollTrigger, Tailwind 4, Vitest 4 (jsdom), ESLint 10.

**Conventions for this plan**

- Work happens in the git worktree created in Task 1. All paths are relative to that worktree's root (the folder containing `site/` and `docs/`). Run `npm` and `npx` from its `site/`.
- Commit messages are a subject line and optional body only. No trailers of any kind.
- The main checkout (`/Volumes/Thunderbolt/AI/PatchScreen/PatchScreen`) is on another session's branch with unrelated work in progress. Do not switch its branch, stash, or commit there. Every commit step uses explicit paths. Never run `git add -A` or `git add .`.
- UI copy uses the typographic apostrophe `’` and the em dash `—` exactly as printed here.
- No pill shapes in any UI this plan adds.
- Design and check at 1440 × 900, 1024 × 768 and 768 × 1024. Phones only need to not break.
- Baseline before starting: `npm test` reports 15 files, 200 tests, all passing. Expected totals are given after each task. If a total differs, read which tests ran; the names matter more than the number.
- Line numbers quoted for `SetupCanvas.jsx` refer to the file as it is on `origin/main` (494 lines). Task 2 changes two of its lines in place and does not shift any.

**File map**

| File | After this plan |
|---|---|
| `site/src/scene/sections.js` | Moved from `setup/`. Unchanged. |
| `site/src/scene/sceneState.js` | Moved from `setup/`. Unchanged. |
| `site/src/scene/webgl/*` | Moved from `setup/webgl/`. `actors.js` and `createSetupEngine.js` gain the app screen; the engine gains `loadAppScreen` and `setActive`. |
| `site/src/scene/SceneStaticFallback.jsx` | Moved and renamed from `setup/SetupStaticFallback.jsx`. Gains `bare` and `wifi`. |
| `site/src/scene/SceneCanvas.jsx` | New. Engine lifecycle, canvas, callout chips. |
| `site/src/setup/SetupCanvas.jsx` | `SceneCanvas` plus the orbit gesture. |
| `site/src/story/StoryBackdrop.jsx` | New. Renders `chapter.Backdrop` with the current stop id. |
| `site/src/story/Story.jsx`, `useStory.js`, `chapter.js`, `useMediaQueries.js` | Backdrop slot, stop listener, 744px floor. |
| `site/src/story/landing/landingPose.js` | New. Pure `resolveLandingPose`. |
| `site/src/story/landing/LandingScene.jsx` | New. The landing chapter's backdrop. |
| `site/src/story/landing/StopStill.jsx`, `AppScreenStill.jsx` | New. Still drawings per stop. |
| `site/src/story/landing/storyboard.js`, `copy.jsx`, `copyEntries.jsx`, `chapter.js`, `panels.jsx`, `HeroColumn.jsx`, `ClosingBlock.jsx` | Rewritten for six stops. |
| `site/src/story/landing/actors.jsx`, `mockups.jsx`, `actions.js`, `site/public/hero-setup.jpg` | Deleted. |
| `site/public/app-screen.webp` | New. The app picture. |
| `site/src/index.css` | `.landing-copy` and `.landing-scene` replace `.hero-frame` and `.hero-photo-frame`. |

Between Task 2 and Task 9 the landing page is unchanged for visitors. Task 10 is where `/` switches over.

---

### Task 1: Worktree and baseline

**Files:**
- Create: worktree `/Volumes/Thunderbolt/AI/PatchScreen/PatchScreen-landing-scene` on branch `site/landing-scene`

- [ ] **Step 1: Create the worktree from `origin/main`**

```bash
cd /Volumes/Thunderbolt/AI/PatchScreen/PatchScreen
git fetch origin
git worktree add ../PatchScreen-landing-scene -b site/landing-scene origin/main
```

Expected: `Preparing worktree (new branch 'site/landing-scene')`.

- [ ] **Step 2: Copy the design and plan into it**

The two documents are untracked files in the main checkout. Copy them; leave the originals where they are.

```bash
cp docs/LANDING-SCENE-DESIGN.md docs/LANDING-SCENE-PLAN.md ../PatchScreen-landing-scene/docs/
```

- [ ] **Step 3: Install and run the baseline**

```bash
cd /Volumes/Thunderbolt/AI/PatchScreen/PatchScreen-landing-scene/site
npm ci
npm test
npx eslint .
```

Use `npm install` instead of `npm ci` if `site/` has no `package-lock.json`.

Expected: `Test Files  15 passed (15)`, `Tests  200 passed (200)`, and no ESLint output.

- [ ] **Step 4: Commit the documents**

```bash
cd /Volumes/Thunderbolt/AI/PatchScreen/PatchScreen-landing-scene
git add docs/LANDING-SCENE-DESIGN.md docs/LANDING-SCENE-PLAN.md
git commit -m "docs: landing page scene design and plan"
```

---

### Task 2: Move the scene code to `site/src/scene/`

A mechanical move. No behaviour changes; the 200 tests are the check.

**Files:**
- Move: `site/src/setup/webgl/` → `site/src/scene/webgl/`
- Move: `site/src/setup/sceneState.js` → `site/src/scene/sceneState.js`
- Move: `site/src/setup/sections.js` → `site/src/scene/sections.js`
- Move: `site/src/setup/SetupStaticFallback.jsx` → `site/src/scene/SceneStaticFallback.jsx`
- Move: `site/src/setup/__tests__/sections.test.js` → `site/src/scene/__tests__/sections.test.js`
- Move: `site/src/setup/__tests__/SetupStaticFallback.test.jsx` → `site/src/scene/__tests__/SceneStaticFallback.test.jsx`
- Modify: `site/src/setup/SetupGuide.jsx`, `site/src/setup/SetupCanvas.jsx`, `site/src/setup/__tests__/*.jsx` (import paths only)

- [ ] **Step 1: Move the files**

```bash
cd site
mkdir -p src/scene/__tests__
git mv src/setup/webgl src/scene/webgl
git mv src/setup/sceneState.js src/scene/sceneState.js
git mv src/setup/sections.js src/scene/sections.js
git mv src/setup/SetupStaticFallback.jsx src/scene/SceneStaticFallback.jsx
git mv src/setup/__tests__/sections.test.js src/scene/__tests__/sections.test.js
git mv src/setup/__tests__/SetupStaticFallback.test.jsx src/scene/__tests__/SceneStaticFallback.test.jsx
```

The moved files import each other by relative path (`./sections.js`, `../sections.js`, `../../sceneState.js`), and those relations are unchanged.

- [ ] **Step 2: Rename the fallback component**

```bash
perl -pi -e 's/SetupStaticFallback/SceneStaticFallback/g' src/scene/SceneStaticFallback.jsx src/scene/__tests__/SceneStaticFallback.test.jsx
```

- [ ] **Step 3: Repoint the files that stayed in `setup/`**

```bash
perl -pi -e "s#'\./sections'#'../scene/sections'#; s#'\./sceneState'#'../scene/sceneState'#; s#'\./SetupStaticFallback'#'../scene/SceneStaticFallback'#; s/SetupStaticFallback/SceneStaticFallback/g" src/setup/SetupGuide.jsx
perl -pi -e "s#'\./sections\.js'#'../scene/sections.js'#; s#'\./webgl/createSetupEngine\.js'#'../scene/webgl/createSetupEngine.js'#" src/setup/SetupCanvas.jsx
perl -pi -e "s#'\.\./sections\.js'#'../../scene/sections.js'#; s#'\.\./webgl/createSetupEngine\.js'#'../../scene/webgl/createSetupEngine.js'#" src/setup/__tests__/*.jsx
```

- [ ] **Step 4: Check nothing still points at the old paths**

```bash
grep -rnE "SetupStaticFallback|from '\./(sections|sceneState)|'\.\./sections|'\.\.?/webgl/" src/setup
```

Expected: no output. Any hit is an import to fix by hand, using the same replacements as Step 3. (A comment in `src/setup/SetupCanvas.jsx` still names the old engine path in backticks; Task 3 rewrites that file.)

- [ ] **Step 5: Run the checks**

```bash
npm test
npx eslint .
```

Expected: `Test Files  15 passed (15)`, `Tests  200 passed (200)`, no ESLint output.

- [ ] **Step 6: Commit**

```bash
cd ..
git add site/src/scene site/src/setup
git commit -m "refactor(site): move the scene model, engine and fallback to src/scene"
```

---

### Task 3: Extract `SceneCanvas` from `SetupCanvas`

`SetupCanvas.jsx` does two jobs. This task splits them: `SceneCanvas` runs the engine, the canvas and the chips; `SetupCanvas` keeps the orbit gesture. `/setup/` must behave exactly as before.

**Files:**
- Create: `site/src/scene/SceneCanvas.jsx`
- Create: `site/src/scene/__tests__/SceneCanvas.test.jsx`
- Modify: `site/src/setup/SetupCanvas.jsx` (rewritten)

- [ ] **Step 1: Write the failing test**

Create `site/src/scene/__tests__/SceneCanvas.test.jsx`:

```jsx
import { act } from 'react';
import { createRoot } from 'react-dom/client';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { SceneCanvas } from '../SceneCanvas.jsx';

// The real engine needs WebGL; these tests only watch what the wrapper asks of it.
const engine = vi.hoisted(() => ({
  setPose: vi.fn(),
  setOrbitOffset: vi.fn(),
  resize: vi.fn(),
  dispose: vi.fn(),
  loadAppScreen: vi.fn(),
  setActive: vi.fn(),
}));
vi.mock('../webgl/createSetupEngine.js', () => ({ createSetupEngine: () => engine }));

const poseA = { sectionId: 'one-synth', detailLevel: 'idea', tag: 'a' };
const poseB = { sectionId: 'two-synths', detailLevel: 'idea', tag: 'b' };

describe('SceneCanvas', () => {
  let host;
  let root;

  const render = (props) =>
    act(async () => {
      root.render(<SceneCanvas {...props} />);
    });
  const mounted = () => vi.waitFor(() => expect(engine.setPose).toHaveBeenCalled());

  beforeEach(() => {
    globalThis.IS_REACT_ACT_ENVIRONMENT = true;
    host = document.createElement('div');
    document.body.appendChild(host);
    root = createRoot(host);
    for (const fn of Object.values(engine)) fn.mockClear();
  });

  afterEach(() => {
    act(() => root.unmount());
    host.remove();
  });

  it('starts the engine and snaps to the first pose', async () => {
    await render({ pose: poseA, poseKey: 'a', ariaLabel: 'A drawing' });
    await mounted();
    expect(engine.setPose).toHaveBeenCalledTimes(1);
    expect(engine.setPose).toHaveBeenCalledWith(poseA, { immediate: true });
    expect(host.querySelector('canvas').getAttribute('aria-label')).toBe('A drawing');
  });

  it('eases to a pose with a new key and snaps to one with the same key', async () => {
    await render({ pose: poseA, poseKey: 'a' });
    await mounted();
    engine.setPose.mockClear();

    await render({ pose: poseB, poseKey: 'b' });
    expect(engine.setPose).toHaveBeenLastCalledWith(poseB);

    const resized = { ...poseB, spread: 0.5 };
    await render({ pose: resized, poseKey: 'b' });
    expect(engine.setPose).toHaveBeenLastCalledWith(resized, { immediate: true });
  });

  it('hands the engine and the container to its parent, and disposes on unmount', async () => {
    const engineRef = { current: null };
    const containerRef = { current: null };
    await render({ pose: poseA, poseKey: 'a', engineRef, containerRef });
    await mounted();
    expect(engineRef.current).toBe(engine);
    expect(containerRef.current).toBe(host.firstElementChild);

    act(() => root.unmount());
    expect(engine.dispose).toHaveBeenCalledTimes(1);
    expect(engineRef.current).toBeNull();
    root = createRoot(host);
  });

  it('drops the sheet colour and corner ticks when it is not framed', async () => {
    await render({ pose: poseA, poseKey: 'a' });
    await mounted();
    expect(host.firstElementChild.className).toContain('bg-canvas');
    expect(host.querySelectorAll('span.border-t').length).toBe(2);

    await render({ pose: poseA, poseKey: 'a', framed: false });
    expect(host.firstElementChild.className).not.toContain('bg-canvas');
    expect(host.querySelectorAll('span.border-t').length).toBe(0);
  });
});
```

- [ ] **Step 2: Run it to see it fail**

```bash
cd site && npx vitest run src/scene/__tests__/SceneCanvas.test.jsx
```

Expected: FAIL, `Failed to resolve import "../SceneCanvas.jsx"`.

- [ ] **Step 3: Create `SceneCanvas.jsx`**

Create `site/src/scene/SceneCanvas.jsx`. Four blocks are moved unchanged from `site/src/setup/SetupCanvas.jsx`; each is marked `MOVE lines N–M` and means: paste those lines of `SetupCanvas.jsx` here, exactly as they are, in place of the marker comment.

```jsx
import { useEffect, useRef } from 'react';

const MAX_CHIPS = 10;

// MOVE lines 26–59 of setup/SetupCanvas.jsx: function chipToneClasses(tone) { … }

/**
 * Client-only WebGL stage: the engine, its canvas and the callout chips.
 * Dynamic-imports `./webgl/createSetupEngine.js` strictly inside `useEffect`, so SSR
 * prerendering and any page that never mounts this never load Three.js.
 *
 *  - `pose` / `poseKey`: a pose with a new key is eased to; a new pose with the same key is
 *    applied at once (the stage was resized).
 *  - `engineRef` / `containerRef`: refs the parent owns, filled with the engine and the root
 *    element, for a parent that drives the engine itself (the `/setup/` orbit gesture).
 *  - `containerProps`: handlers and style for the root element.
 *  - `framed`: paint the sheet colour and corner ticks (`/setup/`); off, the stage is transparent.
 */
export function SceneCanvas({
  pose,
  poseKey = '',
  ariaLabel,
  engineRef: engineOut,
  containerRef: containerOut,
  containerProps,
  onError,
  framed = true,
  className = '',
  children,
}) {
  const ownContainerRef = useRef(null);
  const ownEngineRef = useRef(null);
  const containerRef = containerOut ?? ownContainerRef;
  const engineRef = engineOut ?? ownEngineRef;

  const canvasRef = useRef(null);
  const chipRefs = useRef([]);
  const chipBoxRefs = useRef([]);
  const chipGlyphRefs = useRef([]);
  const chipLabelRefs = useRef([]);
  const chipSubRefs = useRef([]);
  const chipStemRefs = useRef([]);

  const poseRef = useRef(pose);
  const poseKeyRef = useRef(poseKey);
  const prevKeyRef = useRef('');
  const onErrorRef = useRef(onError);

  useEffect(() => {
    poseRef.current = pose;
    poseKeyRef.current = poseKey;
  }, [pose, poseKey]);

  useEffect(() => {
    onErrorRef.current = onError;
  }, [onError]);

  // Mount the Three.js engine asynchronously, once, on the client
  useEffect(() => {
    const container = containerRef.current;
    const canvas = canvasRef.current;
    if (!container || !canvas) return undefined;

    let cancelled = false;
    let engine = null;
    let resizeObserver = null;
    let contextLostTimer = null;

    // MOVE lines 140–211 of setup/SetupCanvas.jsx: const updateAnchors = (anchors = []) => { … };

    // MOVE lines 213–231 of setup/SetupCanvas.jsx: handleContextLost, handleContextRestored
    // and the two canvas.addEventListener calls.

    (async () => {
      try {
        const mod = await import('./webgl/createSetupEngine.js');
        if (cancelled) return;

        const reducedMotion =
          typeof window !== 'undefined' &&
          'matchMedia' in window &&
          window.matchMedia('(prefers-reduced-motion: reduce)').matches;

        engine = mod.createSetupEngine({
          canvas,
          onAnchorsUpdate: updateAnchors,
          reducedMotion,
        });
        engineRef.current = engine;

        const rect = container.getBoundingClientRect();
        const dpr = Math.min(window.devicePixelRatio || 1, 2);
        engine.resize(Math.max(1, rect.width), Math.max(1, rect.height), dpr);
        prevKeyRef.current = poseKeyRef.current;
        engine.setPose(poseRef.current, { immediate: true });

        if (typeof ResizeObserver !== 'undefined') {
          resizeObserver = new ResizeObserver((entries) => {
            const entry = entries[0];
            if (!entry || !engineRef.current) return;
            const { width, height } = entry.contentRect;
            if (width > 0 && height > 0) {
              engineRef.current.resize(width, height, Math.min(window.devicePixelRatio || 1, 2));
            }
          });
          resizeObserver.observe(container);
        }
      } catch (err) {
        if (!cancelled) {
          onErrorRef.current?.(err);
        }
      }
    })();

    return () => {
      cancelled = true;
      if (contextLostTimer) window.clearTimeout(contextLostTimer);
      canvas.removeEventListener('webglcontextlost', handleContextLost, false);
      canvas.removeEventListener('webglcontextrestored', handleContextRestored, false);
      if (resizeObserver) resizeObserver.disconnect();
      if (engine) {
        engine.dispose();
        engine = null;
      }
      engineRef.current = null;
    };
  }, [containerRef, engineRef]);

  // Forward the pose: eased when its key changed, at once when only its numbers did.
  useEffect(() => {
    const engine = engineRef.current;
    if (!engine || !pose) return;
    if (prevKeyRef.current === poseKey) {
      engine.setPose(pose, { immediate: true });
    } else {
      prevKeyRef.current = poseKey;
      engine.setPose(pose);
    }
  }, [pose, poseKey, engineRef]);

  return (
    <div
      ref={containerRef}
      {...containerProps}
      className={`relative w-full h-full overflow-hidden select-none ${framed ? 'bg-canvas' : ''} ${className}`}
    >
      {framed && (
        <div aria-hidden="true" className="pointer-events-none absolute inset-3 z-10">
          <span className="absolute top-0 left-0 w-3 h-3 border-t border-l border-hairline-strong/60" />
          <span className="absolute top-0 right-0 w-3 h-3 border-t border-r border-hairline-strong/60" />
          <span className="absolute bottom-0 left-0 w-3 h-3 border-b border-l border-hairline-strong/60" />
          <span className="absolute bottom-0 right-0 w-3 h-3 border-b border-r border-hairline-strong/60" />
        </div>
      )}

      {/* Single continuous WebGL canvas */}
      <canvas ref={canvasRef} className="block w-full h-full" aria-label={ariaLabel} />

      {/* MOVE lines 418–468 of setup/SetupCanvas.jsx: the pre-allocated chip overlay,
          from its comment line to the closing </div> of the overlay. */}

      {children}
    </div>
  );
}
```

- [ ] **Step 4: Run the new test**

```bash
npx vitest run src/scene/__tests__/SceneCanvas.test.jsx
```

Expected: 4 passed.

- [ ] **Step 5: Rewrite `SetupCanvas.jsx` on top of it**

Replace the whole of `site/src/setup/SetupCanvas.jsx` with this. The three handlers and the orbit hint are the existing code, unchanged; `MOVE` markers again mean "these lines of the old file, exactly".

```jsx
import { useCallback, useEffect, useRef, useState } from 'react';
import { classifyDragStart } from './orbitGesture.js';
import { getDetailAriaClause, getSectionAriaLabel } from '../scene/sections.js';
import { SceneCanvas } from '../scene/SceneCanvas.jsx';

const YAW_LIMIT = 38;
const PITCH_LIMIT = 22;
const DRAG_SENSITIVITY_YAW = 0.28;
const DRAG_SENSITIVITY_PITCH = 0.22;
// Lenis leaves touches alone while their target sits inside an element carrying this.
const LENIS_PREVENT_TOUCH = 'data-lenis-prevent-touch';

const IDLE_DRAG = Object.freeze({
  phase: 'idle',
  pointerId: null,
  startX: 0,
  startY: 0,
  startYaw: 0,
  startPitch: 0,
});

function clamp(v, min, max) {
  return Math.max(min, Math.min(max, v));
}

function getSceneKey(pose) {
  return pose ? `${pose.sectionId}|${pose.detailLevel}` : '';
}

function getPoseKey(pose) {
  return pose ? `${getSceneKey(pose)}|${Boolean(pose.orbiting)}` : '';
}

/**
 * The `/setup/` stage: SceneCanvas plus drag-to-rotate, offered while the wiring is on show.
 */
export function SetupCanvas({ pose, onError, onOrbitStart, onOrbitReset, className = '' }) {
  const containerRef = useRef(null);
  const engineRef = useRef(null);
  const poseRef = useRef(pose);
  const prevSceneKeyRef = useRef(getSceneKey(pose));
  const orbitRef = useRef({ yawDeg: 0, pitchDeg: 0 });
  // phase: 'idle' → 'armed' (pressed, not yet a drag) → 'active' (orbiting, pointer captured)
  const dragStateRef = useRef(IDLE_DRAG);
  // True while a live drag has asked for orbit and its orbiting pose (a render later) is still due.
  const orbitRequestedRef = useRef(false);

  const [isDragging, setIsDragging] = useState(false);

  // Orbit is offered only while the wiring is on show; it begins on the first drag.
  const canOrbit = pose?.detailLevel === 'connect';
  const orbiting = Boolean(pose?.orbiting);

  const endDrag = useCallback(() => {
    const { phase, pointerId } = dragStateRef.current;
    dragStateRef.current = IDLE_DRAG;
    orbitRequestedRef.current = false;
    if (phase === 'active') {
      const container = containerRef.current;
      if (container?.hasPointerCapture?.(pointerId)) container.releasePointerCapture(pointerId);
      container?.removeAttribute(LENIS_PREVENT_TOUCH);
    }
    setIsDragging(false);
  }, []);

  // The engine adds the orbit offset in every pose, so it has to be back at zero whenever the
  // scene is not orbiting. The engine eases it there.
  const squareUpView = useCallback(() => {
    if (orbitRef.current.yawDeg === 0 && orbitRef.current.pitchDeg === 0) return;
    orbitRef.current = { yawDeg: 0, pitchDeg: 0 };
    engineRef.current?.setOrbitOffset({ yawDeg: 0, pitchDeg: 0 });
  }, []);

  useEffect(() => {
    poseRef.current = pose;
  }, [pose]);

  // End a drag the new pose no longer supports. SceneCanvas has already forwarded the pose:
  // a child's effects run before its parent's.
  useEffect(() => {
    const sceneKey = getSceneKey(pose);
    const sceneChanged = prevSceneKeyRef.current !== sceneKey;
    prevSceneKeyRef.current = sceneKey;
    if (orbiting || sceneChanged) orbitRequestedRef.current = false;
    // A drag that has just asked for orbit is still waiting for its pose: leave it be.
    const orbitOff = !orbiting && !orbitRequestedRef.current;
    if (sceneChanged || orbitOff) endDrag();
    if (orbitOff && engineRef.current && pose) squareUpView();
  }, [pose, orbiting, endDrag, squareUpView]);

  // MOVE lines 311–378 of the old setup/SetupCanvas.jsx: handlePointerDown, handlePointerMove
  // and handlePointerEnd, with their comments.

  const diagramName = orbiting ? 'Interactive 3D setup diagram' : 'Interactive technical setup diagram';
  // The label goes on to say which scenario is drawn and how much of the studio, in the same
  // words as the static fallback.
  const canvasLabel = pose
    ? `${diagramName}: ${getSectionAriaLabel(pose.sectionId)}, ${getDetailAriaClause(pose.detailLevel)}`
    : diagramName;

  const cursorClass = canOrbit
    ? isDragging
      ? 'cursor-grabbing'
      : 'cursor-grab'
    : 'cursor-default';

  return (
    <SceneCanvas
      pose={pose}
      poseKey={getPoseKey(pose)}
      ariaLabel={canvasLabel}
      engineRef={engineRef}
      containerRef={containerRef}
      onError={onError}
      className={`${cursorClass} ${className}`}
      containerProps={{
        onPointerDown: handlePointerDown,
        onPointerMove: handlePointerMove,
        onPointerUp: handlePointerEnd,
        onPointerCancel: handlePointerEnd,
        style: { touchAction: 'pan-y' },
      }}
    >
      {/* MOVE lines 470–491 of the old setup/SetupCanvas.jsx: the orbit hint / reset block,
          from its comment line to the closing `)}`. */}
    </SceneCanvas>
  );
}
```

Take the three `MOVE` blocks from `git show HEAD:site/src/setup/SetupCanvas.jsx`, since the working file is being replaced.

- [ ] **Step 6: Run everything**

```bash
npm test
npx eslint .
```

Expected: `Test Files  16 passed (16)`, `Tests  204 passed (204)`, no ESLint output. The existing `SetupCanvas.test.jsx` and both `SetupGuide` tests pass untouched; if one fails, the split changed behaviour and must be fixed here, not in the test.

If ESLint objects to writing `engineRef.current` on a ref received as a prop, keep the code and silence nothing: rename nothing, and report the exact rule name and message instead of adding a disable comment.

- [ ] **Step 7: Commit**

```bash
cd ..
git add site/src/scene/SceneCanvas.jsx site/src/scene/__tests__/SceneCanvas.test.jsx site/src/setup/SetupCanvas.jsx
git commit -m "refactor(site): split SceneCanvas out of SetupCanvas"
```

---

### Task 4: Engine: the app image on the laptop, and `setActive`

**Files:**
- Modify: `site/src/scene/webgl/actors.js` (three-import list; the laptop builder near `laptopReadout`; the computer actor's returned object)
- Modify: `site/src/scene/webgl/createSetupEngine.js`
- Modify: `site/src/scene/webgl/__tests__/createSetupEngine.test.js`

- [ ] **Step 1: Write the failing tests**

In `site/src/scene/webgl/__tests__/createSetupEngine.test.js`, replace the hoisted state and the `three` mock at the top of the file (the `const gl = …` line through the end of the `vi.mock('three', …)` call) with:

```js
// jsdom has no WebGL: swap the renderer for one that only remembers what it was handed, and the
// texture loader for one that answers at once.
const gl = vi.hoisted(() => ({ camera: null, scene: null, loads: [] }));
vi.mock('three', async (importOriginal) => {
  const actual = await importOriginal();
  class WebGLRenderer {
    setClearColor() {}
    setPixelRatio() {}
    setSize() {}
    render(scene, camera) {
      gl.scene = scene;
      gl.camera = camera;
    }
    dispose() {}
  }
  class TextureLoader {
    load(url, onLoad) {
      gl.loads.push(url);
      const texture = new actual.Texture();
      onLoad?.(texture);
      return texture;
    }
  }
  return { ...actual, WebGLRenderer, TextureLoader };
});
```

Then append this at the end of the file:

```js
describe('setup engine app screen and activity', () => {
  let engine;
  let getContext;

  const flat = resolveScenePose({ sectionId: 'one-synth', detailLevel: 'idea' });
  const withApp = { ...flat, screens: { computer: 'app' } };
  const appScreen = () => gl.scene.getObjectByName('laptopAppScreen');

  function mount() {
    engine = createSetupEngine({ canvas: document.createElement('canvas'), reducedMotion: true });
    engine.resize(800, 450, 1);
    return engine;
  }

  beforeEach(() => {
    gl.camera = null;
    gl.scene = null;
    gl.loads = [];
    const ctx = new Proxy({}, { get: (target, key) => target[key] ?? (() => {}) });
    getContext = vi.spyOn(HTMLCanvasElement.prototype, 'getContext').mockReturnValue(ctx);
  });

  afterEach(() => {
    engine?.dispose();
    engine = null;
    getContext.mockRestore();
  });

  it('shows the app image on the laptop only while the pose asks for it', () => {
    mount();
    engine.loadAppScreen('/app-screen.webp');
    engine.loadAppScreen('/app-screen.webp');
    expect(gl.loads).toEqual(['/app-screen.webp']);

    engine.setPose(flat, { immediate: true });
    expect(appScreen().visible).toBe(false);
    expect(appScreen().material.opacity).toBe(0);

    engine.setPose(withApp, { immediate: true });
    expect(appScreen().visible).toBe(true);
    expect(appScreen().material.opacity).toBe(1);
    expect(appScreen().material.map).not.toBeNull();

    engine.setPose(flat, { immediate: true });
    expect(appScreen().visible).toBe(false);
  });

  it('keeps the drawn panel when no image has loaded', () => {
    mount();
    engine.setPose(withApp, { immediate: true });
    expect(appScreen().visible).toBe(false);
    expect(appScreen().material.opacity).toBe(0);
  });

  it('stops asking for frames while inactive and asks again on return', () => {
    mount();
    engine.setPose(flat, { immediate: true });
    const raf = vi.spyOn(globalThis, 'requestAnimationFrame');
    const caf = vi.spyOn(globalThis, 'cancelAnimationFrame');

    engine.setActive(false);
    engine.setActive(false);
    expect(caf).toHaveBeenCalledTimes(1);
    expect(raf).not.toHaveBeenCalled();

    engine.setActive(true);
    engine.setActive(true);
    expect(raf).toHaveBeenCalledTimes(1);

    raf.mockRestore();
    caf.mockRestore();
  });
});
```

- [ ] **Step 2: Run them to see them fail**

```bash
cd site && npx vitest run src/scene/webgl/__tests__/createSetupEngine.test.js
```

Expected: the three new tests FAIL (`engine.loadAppScreen is not a function`, `Cannot read properties of undefined (reading 'visible')`, `engine.setActive is not a function`). The existing tests in the file still pass.

- [ ] **Step 3: Add the app screen to the laptop actor**

In `site/src/scene/webgl/actors.js`:

Add `MeshBasicMaterial` to the import from `'three'` (keep the list alphabetical: after `Mesh`).

Find `lidPivot.add(laptopReadout.group);` and add directly after it:

```js
  // The real app, shown over the drawn panel when a pose asks for it (the landing page).
  // It is not a flat fill, so applyActorOpacity leaves its depthWrite off; update() owns its
  // opacity. It sits in front of every screen mark (z 0.02 against their 0.013 at most).
  const appScreenMat = new MeshBasicMaterial({
    color: 0xffffff,
    transparent: true,
    opacity: 0,
    depthWrite: false,
    toneMapped: false,
    polygonOffset: true,
    polygonOffsetFactor: -4,
    polygonOffsetUnits: -4,
  });
  appScreenMat.userData.baseOpacity = 0;
  const appScreen = new Mesh(new PlaneGeometry(1.44, 0.86), appScreenMat);
  appScreen.name = 'laptopAppScreen';
  appScreen.position.set(0, lidH / 2 + 0.01, 0.02);
  appScreen.renderOrder = 8;
  appScreen.visible = false;
  lidPivot.add(appScreen);
```

In the object the computer actor returns (the one with `id: 'computer'`), add a method before `update`:

```js
    setAppScreenTexture(texture) {
      appScreenMat.map = texture;
      appScreenMat.needsUpdate = true;
    },
```

and add these lines at the end of its `update(time, state)` body:

```js
      const shown = appScreenMat.map ? Math.max(0, Math.min(1, state.appScreen ?? 0)) : 0;
      appScreenMat.userData.baseOpacity = shown;
      appScreenMat.opacity = shown * currentOpacity;
      appScreen.visible = shown > 0.004;
```

- [ ] **Step 4: Wire it through the engine and add `setActive`**

In `site/src/scene/webgl/createSetupEngine.js`:

Add `TextureLoader` to the import from `'three'` (after `Scene`).

In `miscState`, add a field after `wifiOpacity: 0,`:

```js
    appScreen: 0,
```

After `let lastAnchorSig = '';` add:

```js
  let active = true;
  let appScreenRequested = false;
```

In `syncSceneFromState`, add to `actorStateFlags` after `keys2Active: miscState.keys2Active,`:

```js
      appScreen: miscState.appScreen,
```

In `function tick(now)`, change its first line (the `if (disposed) return;` directly above `rafId = requestAnimationFrame(tick);`) to:

```js
    if (disposed || !active) return;
```

In `setPose`, replace the whole "Drafting grid & Wi-Fi opacity" block (from its comment to the closing brace of its `else`) with:

```js
    // Drafting grid, Wi-Fi and the laptop's app screen
    const appScreenTarget = pose.screens?.computer === 'app' ? 1 : 0;
    gsap.killTweensOf(miscState);
    if (snap) {
      miscState.gridOpacity = pose.gridOpacity ?? 0;
      miscState.wifiOpacity = pose.wifiLink?.active ? 1 : 0;
      miscState.appScreen = appScreenTarget;
    } else {
      gsap.to(miscState, {
        gridOpacity: pose.gridOpacity ?? 0,
        wifiOpacity: pose.wifiLink?.active ? 1 : 0,
        appScreen: appScreenTarget,
        duration: dur * 0.9,
        ease: 'power2.inOut',
        onUpdate: markRender,
      });
    }
```

After the `resize` function, add:

```js
  /** Fetches the picture the laptop shows when a pose sets `screens.computer` to `'app'`. */
  function loadAppScreen(url) {
    if (disposed || appScreenRequested || !url) return;
    appScreenRequested = true;
    new TextureLoader().load(url, (texture) => {
      if (disposed) {
        texture.dispose();
        return;
      }
      texture.colorSpace = SRGBColorSpace;
      texture.anisotropy = renderer.capabilities?.getMaxAnisotropy?.() ?? 1;
      actors.computer.setAppScreenTexture(texture);
      needsRender = true;
    });
  }

  /** Stops the frame loop while the stage is off screen; one fresh frame is drawn on return. */
  function setActive(next) {
    const on = Boolean(next);
    if (disposed || on === active) return;
    active = on;
    if (active) {
      lastFrameTime = performance.now();
      needsRender = true;
      rafId = requestAnimationFrame(tick);
    } else if (rafId) {
      cancelAnimationFrame(rafId);
      rafId = 0;
    }
  }
```

Change the returned object to:

```js
  return {
    setPose,
    setOrbitOffset,
    resize,
    loadAppScreen,
    setActive,
    dispose,
  };
```

- [ ] **Step 5: Run the checks**

```bash
npm test
npx eslint .
```

Expected: `Test Files  16 passed (16)`, `Tests  207 passed (207)`, no ESLint output.

- [ ] **Step 6: Commit**

```bash
cd ..
git add site/src/scene/webgl/actors.js site/src/scene/webgl/createSetupEngine.js site/src/scene/webgl/__tests__/createSetupEngine.test.js
git commit -m "feat(site): app image on the laptop screen, and engine setActive"
```

---

### Task 5: `SceneCanvas`: ready signal, app image, pause off screen

**Files:**
- Modify: `site/src/scene/SceneCanvas.jsx`
- Modify: `site/src/scene/__tests__/SceneCanvas.test.jsx`

- [ ] **Step 1: Write the failing tests**

Append inside the `describe('SceneCanvas', …)` block of `site/src/scene/__tests__/SceneCanvas.test.jsx`, after the last `it`:

```jsx
  it('reports its first frame once and asks for the app image when given one', async () => {
    const onReady = vi.fn();
    await render({ pose: poseA, poseKey: 'a', onReady, appScreenUrl: '/app-screen.webp' });
    await mounted();
    expect(onReady).toHaveBeenCalledTimes(1);
    expect(engine.loadAppScreen).toHaveBeenCalledWith('/app-screen.webp');

    await render({ pose: poseB, poseKey: 'b', onReady, appScreenUrl: '/app-screen.webp' });
    expect(onReady).toHaveBeenCalledTimes(1);
    expect(engine.loadAppScreen).toHaveBeenCalledTimes(1);
  });

  it('asks for no image when none is given', async () => {
    await render({ pose: poseA, poseKey: 'a' });
    await mounted();
    expect(engine.loadAppScreen).not.toHaveBeenCalled();
  });

  it('pauses the engine while the stage is off screen, when asked to', async () => {
    const io = { callback: null, observed: null, disconnected: false };
    vi.stubGlobal(
      'IntersectionObserver',
      class {
        constructor(callback) {
          io.callback = callback;
        }
        observe(el) {
          io.observed = el;
        }
        disconnect() {
          io.disconnected = true;
        }
      },
    );

    await render({ pose: poseA, poseKey: 'a', pauseOffscreen: true });
    await mounted();
    expect(io.observed).toBe(host.firstElementChild);

    io.callback([{ isIntersecting: false }]);
    expect(engine.setActive).toHaveBeenLastCalledWith(false);
    io.callback([{ isIntersecting: true }]);
    expect(engine.setActive).toHaveBeenLastCalledWith(true);

    act(() => root.unmount());
    expect(io.disconnected).toBe(true);
    root = createRoot(host);
    vi.unstubAllGlobals();
  });
```

- [ ] **Step 2: Run them to see them fail**

```bash
cd site && npx vitest run src/scene/__tests__/SceneCanvas.test.jsx
```

Expected: the first and third new tests FAIL (`onReady` not called; `io.observed` is null). The second passes already.

- [ ] **Step 3: Implement**

In `site/src/scene/SceneCanvas.jsx`:

Add three props to the destructuring, after `onError,`:

```jsx
  onReady,
  appScreenUrl,
  pauseOffscreen = false,
```

Add to the doc comment, before the closing `*/`:

```jsx
 *  - `onReady`: called once, after the engine has drawn its first pose.
 *  - `appScreenUrl`: the picture the laptop shows when a pose sets `screens.computer` to `'app'`.
 *  - `pauseOffscreen`: stop the engine's frame loop while the stage is out of the viewport.
```

After `const onErrorRef = useRef(onError);` add:

```jsx
  const onReadyRef = useRef(onReady);
  const appScreenUrlRef = useRef(appScreenUrl);
  const onScreenRef = useRef(true);
```

Replace the `onError` effect with:

```jsx
  useEffect(() => {
    onErrorRef.current = onError;
    onReadyRef.current = onReady;
    appScreenUrlRef.current = appScreenUrl;
  }, [onError, onReady, appScreenUrl]);
```

In the mount effect, directly after `engine.setPose(poseRef.current, { immediate: true });` add:

```jsx
        if (!onScreenRef.current) engine.setActive(false);
        if (appScreenUrlRef.current) engine.loadAppScreen(appScreenUrlRef.current);
        onReadyRef.current?.();
```

After the pose-forwarding effect, add:

```jsx
  // Off screen (the story has scrolled away) the engine stops drawing.
  useEffect(() => {
    if (!pauseOffscreen || typeof IntersectionObserver === 'undefined') return undefined;
    const container = containerRef.current;
    if (!container) return undefined;
    const observer = new IntersectionObserver((entries) => {
      const entry = entries[entries.length - 1];
      if (!entry) return;
      onScreenRef.current = entry.isIntersecting;
      engineRef.current?.setActive(entry.isIntersecting);
    });
    observer.observe(container);
    return () => observer.disconnect();
  }, [pauseOffscreen, containerRef, engineRef]);
```

- [ ] **Step 4: Run the checks**

```bash
npm test
npx eslint .
```

Expected: `Test Files  16 passed (16)`, `Tests  210 passed (210)`, no ESLint output.

- [ ] **Step 5: Commit**

```bash
cd ..
git add site/src/scene/SceneCanvas.jsx site/src/scene/__tests__/SceneCanvas.test.jsx
git commit -m "feat(site): SceneCanvas ready signal, app image and off-screen pause"
```

---

### Task 6: `resolveLandingPose`

**Files:**
- Create: `site/src/story/landing/landingPose.js`
- Create: `site/src/story/landing/__tests__/landingPose.test.js`

- [ ] **Step 1: Write the failing tests**

Create `site/src/story/landing/__tests__/landingPose.test.js`:

```js
import { describe, expect, it } from 'vitest';
import { resolveScenePose } from '../../../scene/sceneState.js';
import { APP_SCREEN_URL, LANDING_STOP_IDS, landingScenario, resolveLandingPose } from '../landingPose.js';

const SPREADS = [0, 0.35, 0.75, 1.25];
const at = (stopId, spread) => resolveLandingPose({ stopId, spread });
const litCables = (pose) =>
  Object.entries(pose.cables)
    .filter(([, cable]) => cable.opacity > 0)
    .map(([id]) => id)
    .sort();

describe('resolveLandingPose', () => {
  it('names six stops in story order and one app picture', () => {
    expect([...LANDING_STOP_IDS]).toEqual(['hero', 'sync', 'edit', 'second', 'recall', 'close']);
    expect(APP_SCREEN_URL).toBe('/app-screen.webp');
  });

  it('resolves every stop to a finite camera, and an unknown stop to the hero', () => {
    for (const spread of SPREADS) {
      for (const stopId of LANDING_STOP_IDS) {
        const pose = at(stopId, spread);
        expect(pose.stopId).toBe(stopId);
        const { target, azimuthDeg, elevationDeg, distance, frustumHeight } = pose.camera;
        for (const n of [...target, azimuthDeg, elevationDeg, distance, frustumHeight]) {
          expect(Number.isFinite(n)).toBe(true);
        }
      }
      expect(at('nope', spread)).toEqual(at('hero', spread));
      expect(resolveLandingPose({ spread })).toEqual(at('hero', spread));
    }
  });

  it('never moves a device between stops that share a scenario', () => {
    for (const spread of SPREADS) {
      for (const stopId of LANDING_STOP_IDS) {
        const base = resolveScenePose({ sectionId: landingScenario(stopId), detailLevel: 'idea', spread });
        const pose = at(stopId, spread);
        expect(pose.actors).toEqual(base.actors);
        expect(pose.cables).toEqual(base.cables);
      }
    }
  });

  it('shows the real app at the edit stop and nowhere else', () => {
    for (const stopId of LANDING_STOP_IDS) {
      expect(at(stopId, 0.75).screens.computer).toBe(stopId === 'edit' ? 'app' : 'panel');
    }
  });

  it('draws one direct cable per synth and nothing else', () => {
    for (const spread of SPREADS) {
      for (const stopId of LANDING_STOP_IDS) {
        const multi = landingScenario(stopId) !== 'one-synth';
        expect(litCables(at(stopId, spread))).toEqual(multi ? ['midi2Direct', 'midiDirect'] : ['midiDirect']);
      }
    }
  });

  it('shows the DAW only at the recall stop, as a half-strength ghost with no cable', () => {
    for (const stopId of LANDING_STOP_IDS) {
      const pose = at(stopId, 0.75);
      expect(pose.actors.workstation.opacity).toBe(stopId === 'recall' ? 0.5 : 0);
      expect(pose.cables.dawVirtual.opacity).toBe(0);
      expect(pose.actors.audio.visible).toBe(false);
      expect(pose.actors.largeKeys2.visible).toBe(false);
    }
  });

  it('turns the Wi-Fi link on at the second-synth stop only', () => {
    for (const stopId of LANDING_STOP_IDS) {
      expect(at(stopId, 0.75).wifiLink.active).toBe(stopId === 'second');
    }
    expect(at('second', 0.75).wifiLink.toActor).toBe('tablet');
  });

  it('opens and closes on the same view, and pushes in without turning for the sync stop', () => {
    for (const spread of SPREADS) {
      const hero = at('hero', spread);
      const sync = at('sync', spread);
      expect(at('close', spread).camera).toEqual(hero.camera);
      expect(sync.camera.azimuthDeg).toBe(hero.camera.azimuthDeg);
      expect(sync.camera.elevationDeg).toBe(hero.camera.elevationDeg);
      expect(sync.camera.frustumHeight).toBeLessThan(hero.camera.frustumHeight);
    }
  });

  it('squares the edit camera on the laptop screen and labels only what each stop needs', () => {
    for (const spread of SPREADS) {
      const edit = at('edit', spread);
      const [cx, , cz] = edit.actors.computer.position;
      expect(edit.camera.target[0]).toBeCloseTo(cx, 6);
      expect(edit.camera.target[1]).toBeCloseTo(0.62, 6);
      expect(edit.camera.target[2]).toBeCloseTo(cz - 0.66, 6);
      expect(edit.camera.perspFactor).toBe(0);
    }
    const ids = (stopId) => at(stopId, 0.75).callouts.map((c) => c.id);
    expect(ids('hero')).toEqual(['screen-a', 'lcd-a']);
    expect(ids('sync')).toEqual(['screen-a', 'lcd-a']);
    expect(ids('edit')).toEqual([]);
    expect(ids('second')).toEqual(['screen-a', 'screen-b']);
    expect(ids('recall')).toEqual(['screen-a', 'screen-b', 'daw']);
    expect(ids('close')).toEqual([]);
  });
});
```

- [ ] **Step 2: Run them to see them fail**

```bash
cd site && npx vitest run src/story/landing/__tests__/landingPose.test.js
```

Expected: FAIL, `Failed to resolve import "../landingPose.js"`.

- [ ] **Step 3: Implement**

Create `site/src/story/landing/landingPose.js`:

```js
import { resolveScenePose } from '../../scene/sceneState.js';

/** The app picture the laptop shows at the `edit` stop. `site/README.md` says how to retake it. */
export const APP_SCREEN_URL = '/app-screen.webp';

/** The landing page's stops, in story order. */
export const LANDING_STOP_IDS = Object.freeze(['hero', 'sync', 'edit', 'second', 'recall', 'close']);

/** Which `/setup/` scenario each stop shows. Every stop draws it at the `idea` level. */
const SCENARIO = Object.freeze({
  hero: 'one-synth',
  sync: 'one-synth',
  edit: 'one-synth',
  second: 'two-synths',
  recall: 'with-daw',
  close: 'one-synth',
});

/**
 * The laptop's `screen` socket in the laptop's own space (scene/webgl/actors.js). The laptop is
 * not turned in the one-synth scenario, so adding its position gives the world position.
 */
const LAPTOP_SCREEN = Object.freeze([0, 0.62, -0.66]);
/** How far the `sync` stop pushes in: its view is this fraction of the resting view's height. */
const SYNC_ZOOM = 0.62;
/** Height the `sync` camera aims at, between the synth's panel and the laptop screen. */
const SYNC_TARGET_Y = 0.45;
/** Square on the laptop lid, which leans back 19.5°, with the 1.62 × 1.04 lid filling the view. */
const EDIT_CAMERA = Object.freeze({ azimuthDeg: 4, elevationDeg: 19, frustumHeight: 1.2 });

export function landingScenario(stopId) {
  return SCENARIO[stopId] ?? SCENARIO.hero;
}

/**
 * Pure scene pose for one landing stop: a `/setup/` cell with the camera, chips and screen
 * content the stop needs. Devices and cables are never touched, so nothing moves between
 * stops that share a scenario except the camera.
 *  - stopId: one of LANDING_STOP_IDS (anything else is the hero)
 *  - spread: 0..1.25 desk spacing from the stage width (computeStageSpread)
 */
export function resolveLandingPose({ stopId, spread = 0 } = {}) {
  const id = Object.hasOwn(SCENARIO, stopId) ? stopId : 'hero';
  const base = resolveScenePose({ sectionId: SCENARIO[id], detailLevel: 'idea', spread });
  const pose = { ...base, stopId: id, screens: { computer: 'panel' } };

  if (id === 'sync' || id === 'edit') {
    const [cx, , cz] = base.actors.computer.position;
    const screen = [cx + LAPTOP_SCREEN[0], LAPTOP_SCREEN[1], cz + LAPTOP_SCREEN[2]];
    if (id === 'sync') {
      const [sx, , sz] = base.actors.synth.position;
      pose.camera = {
        ...base.camera,
        target: [(sx + screen[0]) / 2, SYNC_TARGET_Y, (sz + screen[2]) / 2],
        frustumHeight: base.camera.frustumHeight * SYNC_ZOOM,
      };
    } else {
      pose.camera = { ...base.camera, target: screen, ...EDIT_CAMERA };
      pose.callouts = [];
      pose.screens = { computer: 'app' };
    }
  }

  if (id === 'second') pose.wifiLink = { ...base.wifiLink, active: true };
  if (id === 'close') pose.callouts = [];

  return pose;
}
```

- [ ] **Step 4: Run the checks**

```bash
npm test
npx eslint .
```

Expected: `Test Files  17 passed (17)`, `Tests  219 passed (219)`, no ESLint output.

- [ ] **Step 5: Commit**

```bash
cd ..
git add site/src/story/landing/landingPose.js site/src/story/landing/__tests__/landingPose.test.js
git commit -m "feat(site): resolveLandingPose, the landing page's six scene poses"
```

---

### Task 7: The app picture

**Files:**
- Create: `site/public/app-screen.webp`

This task needs Google Chrome and `cwebp` (both present on the build machine: `/Applications/Google Chrome.app`, `/opt/homebrew/bin/cwebp`). It serves the worktree's own `ui/` folder, so the picture matches `origin/main`, not another session's work in progress.

- [ ] **Step 1: Serve the app's demo mode**

Claim a port through port-authority first (slot `ui-shot`); call the port it gives you `$SHOT_PORT`. From the worktree root:

```bash
python3 -m http.server "$SHOT_PORT" --bind 127.0.0.1 --directory ui
```

Run it in the background and note its process id.

- [ ] **Step 2: Capture at the laptop screen's shape**

The laptop screen is 1.44 × 0.86. A 1280 × 765 window at 1.25× gives a 1600 × 956 picture.

```bash
SHOT="$(mktemp -d)/app-screen.png"
"/Applications/Google Chrome.app/Contents/MacOS/Google Chrome" --headless=new --disable-gpu --hide-scrollbars \
  --window-size=1280,765 --force-device-scale-factor=1.25 --virtual-time-budget=6000 \
  --screenshot="$SHOT" "http://127.0.0.1:$SHOT_PORT/shell/?demo=1"
sips -g pixelWidth -g pixelHeight "$SHOT"
```

Expected: `pixelWidth: 1600`, `pixelHeight: 956`.

- [ ] **Step 3: Look at it**

Open `$SHOT` with the Read tool. It must show the app's dark interface for the E-MU XL-7 demo synth: the patch bar, the quick-edit knob grid and the filter panel. A blank page, a spinner, or an error means the capture ran too early or the path is wrong: raise `--virtual-time-budget` to `12000` and capture again. Do not continue with a picture that does not show the app.

- [ ] **Step 4: Convert and stop the server**

```bash
cwebp -q 88 "$SHOT" -o site/public/app-screen.webp
ls -l site/public/app-screen.webp
```

Expected: a file under 300 KB. Then stop the `python3` server by the process id noted in Step 1, and release the `ui-shot` port.

- [ ] **Step 5: Commit**

```bash
git add site/public/app-screen.webp
git commit -m "feat(site): app picture for the landing page's laptop screen"
```

---

### Task 8: Stills

**Files:**
- Modify: `site/src/scene/SceneStaticFallback.jsx`
- Modify: `site/src/scene/__tests__/SceneStaticFallback.test.jsx`
- Create: `site/src/story/landing/AppScreenStill.jsx`
- Create: `site/src/story/landing/StopStill.jsx`
- Create: `site/src/story/landing/__tests__/stills.test.jsx`

- [ ] **Step 1: Write the failing tests**

Append to `site/src/scene/__tests__/SceneStaticFallback.test.jsx`:

```jsx
describe('SceneStaticFallback options for the landing page', () => {
  it('bare drops the sheet colour and the corner ticks, and keeps the drawing', () => {
    const framed = render('one-synth', 'idea');
    expect(framed).toContain('bg-canvas');
    expect(framed).toContain('border-hairline-strong');

    const bare = renderToStaticMarkup(<SceneStaticFallback sectionId="one-synth" detailLevel="idea" bare />);
    expect(bare).not.toContain('bg-canvas');
    expect(bare).not.toContain('border-hairline-strong');
    expect(bare).toContain('data-cell="one-synth:idea"');
  });

  it('wifi draws the link at the idea level, without the interface', () => {
    expect(render('two-synths', 'idea')).not.toContain('data-part="wifi"');
    expect(render('two-synths', 'connect')).toContain('data-part="wifi"');

    const html = renderToStaticMarkup(<SceneStaticFallback sectionId="two-synths" detailLevel="idea" wifi />);
    expect(html).toContain('data-part="wifi"');
    expect(html).not.toContain('data-part="interface"');
    expect(html).toContain('data-part="direct-cable"');
  });
});
```

Create `site/src/story/landing/__tests__/stills.test.jsx`:

```jsx
// @vitest-environment node
import { describe, expect, it } from 'vitest';
import { renderToStaticMarkup } from 'react-dom/server';
import { LANDING_STOP_IDS } from '../landingPose.js';
import { StopStill } from '../StopStill.jsx';

const still = (stopId) => renderToStaticMarkup(<StopStill stopId={stopId} />);

describe('landing stills', () => {
  it('draws every stop without a canvas', () => {
    const cell = {
      hero: 'one-synth:idea',
      sync: 'one-synth:idea',
      second: 'two-synths:idea',
      recall: 'with-daw:idea',
      close: 'one-synth:idea',
    };
    for (const stopId of LANDING_STOP_IDS) {
      const html = still(stopId);
      expect(html).toContain('<svg');
      expect(html).not.toContain('<canvas');
      if (stopId !== 'edit') expect(html).toContain(`data-cell="${cell[stopId]}"`);
    }
  });

  it('shows the app picture inside a drawn laptop at the edit stop', () => {
    const html = still('edit');
    expect(html).toContain('data-still="app-screen"');
    expect(html).toContain('href="/app-screen.webp"');
  });

  it('shows the Wi-Fi link at the second-synth stop only', () => {
    expect(still('second')).toContain('data-part="wifi"');
    expect(still('recall')).not.toContain('data-part="wifi"');
    expect(still('hero')).not.toContain('data-part="wifi"');
  });

  it('draws the landing stills bare', () => {
    expect(still('hero')).not.toContain('bg-canvas');
  });
});
```

- [ ] **Step 2: Run them to see them fail**

```bash
cd site && npx vitest run src/scene/__tests__/SceneStaticFallback.test.jsx src/story/landing/__tests__/stills.test.jsx
```

Expected: the two new fallback tests FAIL (`bare` and `wifi` do nothing yet) and `stills.test.jsx` FAILS on `Failed to resolve import "../StopStill.jsx"`.

- [ ] **Step 3: Add `bare` and `wifi` to the fallback**

In `site/src/scene/SceneStaticFallback.jsx`:

Change `TwoSynths`'s signature and move the Wi-Fi link out of the wiring block:

```jsx
function TwoSynths({ withDaw, wiring, studio, wifi }) {
```

Directly before `{!wiring && (` (the direct-cable block) add:

```jsx
      {(wiring || wifi) && <WifiLink x1={308} y1={98} x2={424} y2={90} />}
```

and delete the line `<WifiLink x1={308} y1={98} x2={424} y2={90} />` from inside the `{wiring && (<> … </>)}` block.

Replace the exported component, from its doc comment to the end of the file, with:

```jsx
/**
 * Inline SVG version of the scenario × detail grid. Used for SSR prerendering,
 * prefers-reduced-motion, and when WebGL is unavailable.
 *  - `bare`: no sheet colour, padding or corner ticks (the landing page lays it on its own stage).
 *  - `wifi`: draw the Wi-Fi link even at the `idea` level, where `/setup/` leaves it out.
 */
export function SceneStaticFallback({
  sectionId = 'one-synth',
  detailLevel = 'idea',
  bare = false,
  wifi = false,
  className = '',
}) {
  const level = normalizeDetailLevel(detailLevel);
  // An unknown scenario is drawn, and described, as the first one.
  const section = getSectionById(sectionId);
  const scenario = section.id;
  const wiring = level !== 'idea';
  const studio = level === 'studio';

  return (
    <div
      className={`relative w-full h-full flex items-center justify-center overflow-hidden ${bare ? '' : 'bg-canvas p-4 sm:p-6'} ${className}`}
    >
      {!bare && (
        <div aria-hidden="true" className="pointer-events-none absolute inset-3">
          <span className="absolute top-0 left-0 w-3 h-3 border-t border-l border-hairline-strong/60" />
          <span className="absolute top-0 right-0 w-3 h-3 border-t border-r border-hairline-strong/60" />
          <span className="absolute bottom-0 left-0 w-3 h-3 border-b border-l border-hairline-strong/60" />
          <span className="absolute bottom-0 right-0 w-3 h-3 border-b border-r border-hairline-strong/60" />
        </div>
      )}

      <div className="w-full h-full max-w-[680px] max-h-[460px] flex items-center justify-center">
        <svg
          viewBox="0 0 640 420"
          className="w-full h-full"
          role="img"
          aria-label={`${section.ariaLabel}, ${getDetailAriaClause(level)}`}
          data-cell={`${scenario}:${level}`}
        >
          {scenario === 'one-synth' ? (
            <OneSynth wiring={wiring} studio={studio} />
          ) : (
            <TwoSynths withDaw={scenario === 'with-daw'} wiring={wiring} studio={studio} wifi={wifi} />
          )}
        </svg>
      </div>
    </div>
  );
}
```

- [ ] **Step 4: Create the two landing stills**

Create `site/src/story/landing/AppScreenStill.jsx`:

```jsx
import { APP_SCREEN_URL } from './landingPose';

const INK = '#1E2228';
const RAISE = '#C6CCD4';
const OLED = '#0C0F13';

/** The `edit` stop's still: the real app inside a drawn laptop, close up. */
export function AppScreenStill({ className = '' }) {
  return (
    <div className={`relative w-full h-full flex items-center justify-center overflow-hidden ${className}`}>
      <div className="w-full h-full max-w-[680px] max-h-[460px] flex items-center justify-center">
        <svg
          viewBox="0 0 640 420"
          className="w-full h-full"
          role="img"
          aria-label="PatchScreen on a laptop, showing the whole synth on one screen"
          data-still="app-screen"
        >
          <rect x="54" y="22" width="532" height="336" rx="10" fill={RAISE} stroke={INK} strokeWidth="2" />
          <rect x="70" y="38" width="500" height="299" fill={OLED} />
          <image href={APP_SCREEN_URL} x="70" y="38" width="500" height="299" preserveAspectRatio="xMidYMid slice" />
          <path d="M 22 358 L 618 358 L 596 392 L 44 392 Z" fill={RAISE} stroke={INK} strokeWidth="2" />
        </svg>
      </div>
    </div>
  );
}
```

Create `site/src/story/landing/StopStill.jsx`:

```jsx
import { SceneStaticFallback } from '../../scene/SceneStaticFallback';
import { AppScreenStill } from './AppScreenStill';
import { landingScenario } from './landingPose';

/**
 * The still drawing for one landing stop: what the stacked page shows, and what the pinned
 * story shows until WebGL has drawn (or if it cannot).
 */
export function StopStill({ stopId }) {
  if (stopId === 'edit') return <AppScreenStill />;
  return (
    <SceneStaticFallback
      sectionId={landingScenario(stopId)}
      detailLevel="idea"
      wifi={stopId === 'second'}
      bare
    />
  );
}
```

- [ ] **Step 5: Run the checks**

```bash
npm test
npx eslint .
```

Expected: `Test Files  18 passed (18)`, `Tests  225 passed (225)`, no ESLint output. The existing fallback tests (nothing touches the tablet, per-cell parts) pass untouched.

- [ ] **Step 6: Commit**

```bash
cd ..
git add site/src/scene/SceneStaticFallback.jsx site/src/scene/__tests__/SceneStaticFallback.test.jsx site/src/story/landing/AppScreenStill.jsx site/src/story/landing/StopStill.jsx site/src/story/landing/__tests__/stills.test.jsx
git commit -m "feat(site): still drawings for the landing stops"
```

---

### Task 9: Story framework: backdrop slot, stop listener, 744px floor

**Files:**
- Create: `site/src/story/StoryBackdrop.jsx`
- Create: `site/src/story/__tests__/StoryBackdrop.test.jsx`
- Create: `site/src/story/__tests__/useMediaQueries.test.js`
- Modify: `site/src/story/Story.jsx`
- Modify: `site/src/story/useStory.js`
- Modify: `site/src/story/chapter.js` (doc comment only)
- Modify: `site/src/story/useMediaQueries.js`

- [ ] **Step 1: Write the failing tests**

Create `site/src/story/__tests__/StoryBackdrop.test.jsx`:

```jsx
import { act } from 'react';
import { createRoot } from 'react-dom/client';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { StoryBackdrop } from '../StoryBackdrop.jsx';

function Backdrop({ stopId, stage, orientation }) {
  return <div data-backdrop={stopId} data-size={`${stage.width}x${stage.height}`} data-orientation={String(orientation)} />;
}

const chapter = { id: 'c', stops: [{ id: 'first' }, { id: 'second' }], Backdrop };
const stage = { width: 1000, height: 700 };

describe('StoryBackdrop', () => {
  let host;
  let root;

  beforeEach(() => {
    globalThis.IS_REACT_ACT_ENVIRONMENT = true;
    host = document.createElement('div');
    document.body.appendChild(host);
    root = createRoot(host);
  });

  afterEach(() => {
    act(() => root.unmount());
    host.remove();
  });

  it('renders the chapter backdrop at the first stop, with the field size and orientation', () => {
    const listenerRef = { current: null };
    act(() => {
      root.render(<StoryBackdrop chapter={chapter} stage={stage} orientation="portrait" listenerRef={listenerRef} />);
    });
    const el = host.querySelector('[data-backdrop]');
    expect(el.dataset.backdrop).toBe('first');
    expect(el.dataset.size).toBe('1000x700');
    expect(el.dataset.orientation).toBe('portrait');
  });

  it('follows the stop its listener is told about, and lets go of the listener on unmount', () => {
    const listenerRef = { current: null };
    act(() => {
      root.render(<StoryBackdrop chapter={chapter} stage={stage} orientation={false} listenerRef={listenerRef} />);
    });
    expect(typeof listenerRef.current).toBe('function');

    act(() => listenerRef.current('second'));
    expect(host.querySelector('[data-backdrop]').dataset.backdrop).toBe('second');

    act(() => root.unmount());
    expect(listenerRef.current).toBeNull();
    root = createRoot(host);
  });
});
```

Create `site/src/story/__tests__/useMediaQueries.test.js`:

```js
import { describe, expect, it } from 'vitest';
import { STORY_MIN_WIDTH, STORY_QUERY, storyQuery } from '../useMediaQueries';

describe('story mode query', () => {
  it('keeps the pinned story to tablet widths and up, with motion', () => {
    expect(STORY_MIN_WIDTH).toBe(744);
    expect(STORY_QUERY).toBe('(min-width: 744px) and (prefers-reduced-motion: no-preference)');
    expect(storyQuery(1024)).toBe('(min-width: 1024px) and (prefers-reduced-motion: no-preference)');
  });
});
```

- [ ] **Step 2: Run them to see them fail**

```bash
cd site && npx vitest run src/story/__tests__/StoryBackdrop.test.jsx src/story/__tests__/useMediaQueries.test.js
```

Expected: `StoryBackdrop.test.jsx` FAILS on `Failed to resolve import "../StoryBackdrop.jsx"`; `useMediaQueries.test.js` FAILS on `expected +0 to be 744`.

- [ ] **Step 3: Create `StoryBackdrop.jsx`**

Create `site/src/story/StoryBackdrop.jsx`:

```jsx
import { useLayoutEffect, useState } from 'react';

/**
 * A chapter's backdrop: one component that stays on the pinned stage behind the copy for the
 * whole chapter (the landing's WebGL scene). `useStory` never re-renders React on scroll; it
 * tells the listener here when the stop changes, so the backdrop alone re-renders, once per stop.
 */
export function StoryBackdrop({ chapter, stage, orientation, listenerRef }) {
  const [stopId, setStopId] = useState(chapter.stops[0].id);

  // A layout effect, so the listener is in place before the parent's timeline is built.
  useLayoutEffect(() => {
    listenerRef.current = setStopId;
    return () => {
      listenerRef.current = null;
    };
  }, [listenerRef]);

  const Backdrop = chapter.Backdrop;
  return <Backdrop stopId={stopId} stage={stage} orientation={orientation} />;
}
```

- [ ] **Step 4: Mount it from `Story` and report stops from `useStory`**

In `site/src/story/Story.jsx`:

Add the import after the `StoryCopy` import:

```jsx
import { StoryBackdrop } from './StoryBackdrop';
```

Replace the two lines `const blurCapable = useBlurCapable();` and `useStory({ … });` with:

```jsx
  const blurCapable = useBlurCapable();
  const stopListenerRef = useRef(null);
  const orientation = orientationOf(stage);
  useStory({ scope, chapter, stage, blurCapable, index, copyFit, stopListenerRef });
```

Replace the three children of the field `<div>` (the glow, `<Stage>`, `<StoryCopy>`) with:

```jsx
        {/* One grounding radial, as the hero has today. Static — never animated. */}
        <div className={GLOW[glow] ?? GLOW.default} />
        {chapter.Backdrop && (
          <StoryBackdrop chapter={chapter} stage={stage} orientation={orientation} listenerRef={stopListenerRef} />
        )}
        <Stage chapter={chapter} />
        <StoryCopy chapter={chapter} headingLevel={headingLevel} orientation={orientation} />
```

In `site/src/story/useStory.js`:

Change the signature to:

```js
export function useStory({ scope, chapter, stage, blurCapable, index = 0, copyFit = 'line', stopListenerRef }) {
```

In `markStop`, directly after `root.setAttribute('data-stop', stops[idx].id);` add:

```js
        stopListenerRef?.current?.(stops[idx].id);
```

In the doc comment above `useStory`, replace the two lines that begin ` * per travel segment.` and `` * `data-stop` on the root `` with these four (the line after them, ` * page: the bare debug params target index 0.`, stays):

```js
 * per travel segment. React never re-renders on scroll — the current stop is written to
 * `data-stop` on the root by ScrollTrigger's onUpdate, and handed to `stopListenerRef.current`
 * when the chapter has a backdrop (StoryBackdrop), which re-renders once per stop. `index` =
 * the chapter's position on the
```

In `site/src/story/chapter.js`, in the `Chapter` typedef, add after the `@property {Actor[]} actors` line:

```js
 * @property {(props: { stopId: string, stage: { width: number, height: number }, orientation: false | 'portrait' | 'phone' }) => import('react').ReactNode} [Backdrop]
 *   one component held on the pinned stage behind the copy for the whole chapter, re-rendered
 *   once per stop (the landing's WebGL scene). A chapter with a backdrop may declare no actors.
```

- [ ] **Step 5: Raise the story floor to 744px**

In `site/src/story/useMediaQueries.js`, replace the comment block above `STORY_MIN_WIDTH` and the constant with:

```js
/**
 * The pinned story needs motion and room: reduced motion and screens under 744px wide get the
 * stacked page. The landing's stage is a WebGL scene beside a column of copy, which a phone
 * cannot hold; a phone gets the same story as still drawings instead. A page may pass its own
 * floor.
 */
export const STORY_MIN_WIDTH = 744;
```

The prerender's pre-JavaScript rules (`src/prerender/entry-server.jsx`) are built from `STORY_QUERY` and follow without a change.

- [ ] **Step 6: Run the checks**

```bash
npm test
npx eslint .
```

Expected: `Test Files  20 passed (20)`, `Tests  228 passed (228)`, no ESLint output.

`useStory`'s one new line runs only under ScrollTrigger, which jsdom cannot drive. It is checked in the browser in Task 12.

- [ ] **Step 7: Commit**

```bash
cd ..
git add site/src/story/StoryBackdrop.jsx site/src/story/__tests__/StoryBackdrop.test.jsx site/src/story/__tests__/useMediaQueries.test.js site/src/story/Story.jsx site/src/story/useStory.js site/src/story/chapter.js site/src/story/useMediaQueries.js
git commit -m "feat(site): story backdrop slot, stop listener and a 744px story floor"
```

---

### Task 10: The landing chapter: six stops on one scene

This is the task where `/` changes.

**Files:**
- Create: `site/src/story/landing/LandingScene.jsx`
- Modify (rewrite): `site/src/story/landing/storyboard.js`, `copy.jsx`, `copyEntries.jsx`, `chapter.js`, `panels.jsx`
- Modify: `site/src/story/landing/HeroColumn.jsx`, `ClosingBlock.jsx`, `site/src/index.css`
- Modify: `site/src/story/__tests__/stageEngine.test.js`, `site/src/story/__tests__/chapter.test.js`, `site/src/story/landing/__tests__/stills.test.jsx`
- Delete: `site/src/story/landing/actors.jsx`, `mockups.jsx`, `actions.js`, `site/public/hero-setup.jpg`

- [ ] **Step 1: Update the tests first**

In `site/src/story/__tests__/stageEngine.test.js`:

Replace the import `import { STOPS, NATIVE } from '../landing/storyboard';` with:

```js
import { STOPS } from '../landing/storyboard';
import { LANDING_STOP_IDS } from '../landing/landingPose';
```

Leave the test `the landing never sets z, so no stop changes z-order` as it is; it still holds with no actors.

Replace the whole `describe('STOPS (storyboard sanity)', () => { … });` block with:

```js
describe('STOPS (storyboard sanity)', () => {
  it('tells the story in order: hero -> sync -> edit -> second -> recall -> close', () => {
    expect(STOPS.map((s) => s.id)).toEqual(['hero', 'sync', 'edit', 'second', 'recall', 'close']);
  });
  it('has a scene pose for every stop', () => {
    expect(STOPS.map((s) => s.id)).toEqual([...LANDING_STOP_IDS]);
  });
  it('poses no actors and declares no orientation blocks: the scene is one backdrop', () => {
    for (const stop of STOPS) {
      expect(stop.actors).toEqual({});
      expect(stop.portrait).toBeUndefined();
      expect(stop.phone).toBeUndefined();
    }
  });
});
```

In `site/src/story/__tests__/chapter.test.js`:

Replace the test `it('the landing keeps h2 on every stop and panel title', () => { … });` with:

```js
  it('the landing keeps h2 on every stop and panel title', () => {
    // The closing block renders its own markup (no stop title), so it is stubbed out here.
    const story = renderToStaticMarkup(h(StoryCopy, { chapter: { ...landing, copy: { ...landing.copy, close: { render: () => null } } } }));
    expect(story.match(/<h2 /g)?.length).toBe(4); // sync · edit · second · recall (hero is a frame, close a render)
    expect(story).not.toContain('<h3');
    const stacked = renderToStaticMarkup(h(StackedChapter, { chapter: { ...landing, stackedTail: undefined } }));
    expect(stacked.split('<h2 class="text-3xl font-semibold tracking-display leading-[1.1] text-ink mb-3 text-balance">').length - 1).toBe(4);
    expect(stacked).not.toContain('<h3 class="text-3xl font-semibold');
  });
```

Replace the whole `describe('the landing chapter', () => { … });` block with:

```js
describe('the landing chapter', () => {
  it('declares its stops, copy, backdrop and panels, and no actors', () => {
    expect(landing.id).toBe('landing');
    expect(landing.actors).toEqual([]);
    expect(landing.actions).toEqual([]);
    expect(typeof landing.Backdrop).toBe('function');
    expect(landing.stops.map((s) => s.id)).toEqual(['hero', 'sync', 'edit', 'second', 'recall', 'close']);
    expect(Object.keys(landing.copy).sort()).toEqual(['close', 'edit', 'hero', 'recall', 'second', 'sync']);
    expect(typeof landing.copy.hero.frame).toBe('function');
    expect(typeof landing.copy.close.render).toBe('function');
    expect(Object.keys(landing.slots)).toEqual(['side']);
    expect(landing.panels.map((p) => p.id)).toEqual(['sync', 'edit', 'second', 'recall']);
  });
});
```

Append to `site/src/story/landing/__tests__/stills.test.jsx` (add `import { PANELS, stackedHead } from '../panels.jsx';` and `import { COPY } from '../copy.jsx';` to its imports):

```jsx
describe('the stacked landing page', () => {
  it('opens on the headline and the hero still, with no photo and no canvas', () => {
    const html = renderToStaticMarkup(stackedHead());
    expect(html).toContain('<h1');
    expect(html).toContain('A dedicated screen for your classic synth.');
    expect(html).toContain('data-cell="one-synth:idea"');
    expect(html).toContain('How it connects');
    expect(html).not.toContain('hero-setup.jpg');
    expect(html).not.toContain('<canvas');
  });

  it('has one panel per middle stop, each with its copy and its still', () => {
    expect(PANELS.map((p) => p.id)).toEqual(['sync', 'edit', 'second', 'recall']);
    for (const panel of PANELS) {
      expect(panel.title).toBe(COPY[panel.id].title);
      expect(panel.body).toBe(COPY[panel.id].body);
      expect(renderToStaticMarkup(panel.render())).toContain('<svg');
    }
  });

  it('says the DAW is optional', () => {
    expect(COPY.recall.body).toContain('no DAW needed');
  });
});
```

- [ ] **Step 2: Run them to see them fail**

```bash
cd site && npx vitest run src/story/__tests__ src/story/landing/__tests__/stills.test.jsx
```

Expected: FAIL in all three files (stop ids, actor list, missing `How it connects`, panel ids).

- [ ] **Step 3: Rewrite the storyboard and copy**

Replace the whole of `site/src/story/landing/storyboard.js` with:

```js
/**
 * 6-stop storyboard for PatchScreen's landing page. The picture is one WebGL scene held on
 * stage as the chapter's backdrop (LandingScene); what it shows at each stop is
 * `resolveLandingPose` (landingPose.js). A stop here carries only its pacing and its copy slot.
 * Copy and scene are placed by `.landing-copy` and `.landing-scene` (index.css), which switch
 * between the landscape and portrait arrangements themselves, so no stop has a `portrait` block.
 */
export const STOPS = [
  { id: 'hero', dwell: 0.6, copy: 'side', copyExit: 'scroll', actors: {} },
  { id: 'sync', travel: 1.0, dwell: 0.7, copy: 'side', actors: {} },
  { id: 'edit', travel: 0.9, dwell: 0.7, copy: 'side', actors: {} },
  { id: 'second', travel: 0.9, dwell: 0.7, copy: 'side', actors: {} },
  { id: 'recall', travel: 0.9, dwell: 0.7, copy: 'side', actors: {} },
  { id: 'close', travel: 0.8, dwell: 0.7, copy: 'side', actors: {} },
];
```

Replace the whole of `site/src/story/landing/copy.jsx` with:

```jsx
// JSX values, not components: plain copy explaining what PatchScreen is.
export const COPY = {
  hero: {
    eyebrow: '',
    title: 'A dedicated screen for your classic synth.',
    body: 'Connect your synth to your computer with a MIDI cable and control the whole instrument on screen—no more paging through a tiny display.',
    note: 'Free and open source for Mac, Windows, and Linux. Optional $9.99 iPad and Android apps coming soon — no subscription.',
  },
  sync: {
    title: 'Two lines on the synth. The whole sound on screen.',
    body: 'Your synth shows one value at a time on a small display. PatchScreen shows all of it on your computer. Turn a knob on the hardware or drag on screen—both stay in sync.',
  },
  edit: {
    title: 'See the whole sound at once.',
    body: 'Shape filters, envelopes, and modulation visually, and browse all your patches in one place.',
  },
  second: {
    title: 'A screen for every synth.',
    body: 'Add a second synth and give it its own screen—a spare computer, or an iPad or tablet over Wi-Fi. No cable runs to the tablet.',
  },
  recall: {
    title: 'Save patches with your song.',
    body: 'PatchScreen runs on its own—no DAW needed. If you use one, drop the optional plugin onto a track, and your hardware synth jumps back to the sound you used when you reopen the project.',
  },
  close: {
    eyebrow: '',
    title: <>Free on desktop.<br />Tablet apps coming soon.</>,
    body: 'PatchScreen is free and open source on GitHub (early alpha). Free Mac, Windows, and Linux installers are on the way—plus optional $9.99 iPad and Android companion apps, with no subscription.',
    meta: 'New synth profiles are being added · Request yours on GitHub',
  },
};
```

Replace the whole of `site/src/story/landing/copyEntries.jsx` with:

```jsx
// JSX values, not components: data only for fast refresh.
import { COPY } from './copy';
import { HeroColumn } from './HeroColumn';
import { ClosingBlock } from './ClosingBlock';

export const COPY_ENTRIES = {
  hero: { frame: (stop) => <HeroColumn stop={stop} /> },
  sync: COPY.sync,
  edit: COPY.edit,
  second: COPY.second,
  recall: COPY.recall,
  close: { render: () => <ClosingBlock align="start" /> },
};
```

- [ ] **Step 4: Update the hero column and the closing block**

In `site/src/story/landing/HeroColumn.jsx`:

Replace the doc comment above `HeroColumn` with:

```jsx
/**
 * Stop 0 (hero) copy frame. It sits in the landing's copy column (`.landing-copy`, index.css):
 * left of the scene on landscape stages, above it on portrait ones.
 */
```

Change `<div className="hero-frame absolute">` to:

```jsx
    <div className="landing-copy absolute">
```

Change the second button's text from `Set Up Guide` to `How it connects`.

Replace the whole of `site/src/story/landing/ClosingBlock.jsx` with:

```jsx
import { GITHUB_URL, REQUEST_URL, SETUP_URL } from '../../components/links';
import { COPY } from './copy';

/** `align="start"` sets it flush left for the story's copy column; the stacked page centres it. */
export function ClosingBlock({ className = '', align = 'center' }) {
  const c = COPY.close;
  const start = align === 'start';
  return (
    <div className={`flex flex-col ${start ? 'text-left items-start' : 'text-center items-center'} ${className}`}>
      {c.eyebrow ? <p className="eyebrow mb-3">{c.eyebrow}</p> : null}
      <h2 className="closing-headline font-semibold text-ink tracking-display leading-[1.08] mb-4 text-balance">
        {c.title}
      </h2>
      <p className="text-base sm:text-lg text-ink-secondary max-w-[44ch] mb-3 text-pretty">
        {c.body}
      </p>
      <p className="text-xs font-mono text-ink-secondary max-w-[48ch] mb-6 text-pretty">{c.meta}</p>
      <div className={`flex flex-wrap items-center gap-3 ${start ? 'justify-start' : 'justify-center'}`}>
        <a href={GITHUB_URL} className="btn-primary h-11 px-6 text-sm">
          View on GitHub
        </a>
        <a href={SETUP_URL} className="btn-secondary h-11 px-6 text-sm">
          See how it connects
        </a>
        <a href={REQUEST_URL} className="btn-secondary h-11 px-6 text-sm">
          Request a Synth
        </a>
      </div>
    </div>
  );
}
```

- [ ] **Step 5: Create `LandingScene.jsx`**

Create `site/src/story/landing/LandingScene.jsx`:

```jsx
import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { SceneCanvas } from '../../scene/SceneCanvas';
import { computeStageSpread } from '../../scene/sceneState';
import { getSectionAriaLabel } from '../../scene/sections';
import { APP_SCREEN_URL, landingScenario, resolveLandingPose } from './landingPose';
import { StopStill } from './StopStill';

/**
 * The landing chapter's backdrop: the `/setup/` scene in the stage's scene region, showing
 * whatever the current stop's pose says. Until the engine has drawn, and if WebGL fails, the
 * stop's still drawing stands in.
 */
export function LandingScene({ stopId }) {
  const regionRef = useRef(null);
  const [spread, setSpread] = useState(0);
  const [ready, setReady] = useState(false);
  const [failed, setFailed] = useState(false);

  // Desk spacing follows the region's width, as the stage's does on /setup/.
  useEffect(() => {
    const el = regionRef.current;
    if (!el || typeof window === 'undefined') return undefined;

    const applyWidth = (width) => {
      if (!(width > 0)) return;
      const next = Math.round(computeStageSpread(width) * 50) / 50;
      setSpread((prev) => (Math.abs(prev - next) >= 0.015 ? next : prev));
    };

    const rafId = window.requestAnimationFrame(() => {
      applyWidth(el.getBoundingClientRect().width);
    });

    if (typeof ResizeObserver === 'undefined') {
      return () => window.cancelAnimationFrame(rafId);
    }

    const observer = new ResizeObserver((entries) => {
      const entry = entries[0];
      if (!entry) return;
      applyWidth(entry.contentRect.width);
    });
    observer.observe(el);

    return () => {
      window.cancelAnimationFrame(rafId);
      observer.disconnect();
    };
  }, []);

  const pose = useMemo(() => resolveLandingPose({ stopId, spread }), [stopId, spread]);
  const handleReady = useCallback(() => setReady(true), []);
  const handleError = useCallback(() => setFailed(true), []);

  const live = ready && !failed;

  return (
    <div ref={regionRef} className="landing-scene" data-landing-scene={stopId}>
      <div
        aria-hidden={live ? 'true' : undefined}
        className={`absolute inset-0 transition-opacity duration-300 ${live ? 'opacity-0 pointer-events-none' : 'opacity-100'}`}
      >
        <StopStill stopId={stopId} />
      </div>
      {!failed && (
        <div className={`absolute inset-0 transition-opacity duration-300 ${ready ? 'opacity-100' : 'opacity-0'}`}>
          <SceneCanvas
            pose={pose}
            poseKey={pose.stopId}
            ariaLabel={`PatchScreen setup drawing: ${getSectionAriaLabel(landingScenario(stopId))}`}
            appScreenUrl={APP_SCREEN_URL}
            pauseOffscreen
            framed={false}
            onReady={handleReady}
            onError={handleError}
          />
        </div>
      )}
    </div>
  );
}
```

- [ ] **Step 6: Rewrite the chapter and the stacked panels**

Replace the whole of `site/src/story/landing/chapter.js` with:

```js
import { defineChapter } from '../chapter';
import { STOPS } from './storyboard';
import { COPY_ENTRIES } from './copyEntries';
import { LandingScene } from './LandingScene';
import { PANELS, stackedHead, stackedTail } from './panels';

/** PatchScreen landing chapter: hero -> sync -> edit -> second -> recall -> close, on one scene. */
export const landing = defineChapter({
  id: 'landing',
  label: 'How PatchScreen works',
  stops: STOPS,
  actors: [],
  copy: COPY_ENTRIES,
  slots: {
    side: { at: 'landing-copy text-left items-start', align: 'items-start' },
  },
  Backdrop: LandingScene,
  panels: PANELS,
  stackedHead,
  stackedTail,
});
```

Replace the whole of `site/src/story/landing/panels.jsx` with:

```jsx
// JSX values, not components: data only for fast refresh.
import { GITHUB_URL, REQUEST_URL, SETUP_URL } from '../../components/links';
import { ClosingBlock } from './ClosingBlock';
import { COPY } from './copy';
import { StopStill } from './StopStill';

export const stackedHead = () => (
  <div className="grid grid-cols-1 lg:grid-cols-2 lg:items-center gap-10 lg:gap-12 pt-4">
    <div className="flex flex-col items-start text-left gap-4 sm:gap-5">
      {COPY.hero.eyebrow ? <p className="eyebrow m-0">{COPY.hero.eyebrow}</p> : null}
      <h1 className="hero-headline font-semibold tracking-display text-ink text-balance m-0">
        {COPY.hero.title}
      </h1>
      <p className="text-base sm:text-lg text-ink-secondary max-w-[46ch] text-pretty m-0">
        {COPY.hero.body}
      </p>
      <div className="flex flex-wrap items-center justify-start gap-3 mt-1">
        <a href={GITHUB_URL} className="btn-primary h-11 px-6 text-sm">View on GitHub</a>
        <a href={SETUP_URL} className="btn-secondary h-11 px-6 text-sm">How it connects</a>
        <a href={REQUEST_URL} className="btn-secondary h-11 px-6 text-sm">Request a Synth</a>
      </div>
      <p className="text-xs text-ink-secondary max-w-[50ch] text-pretty m-0">{COPY.hero.note}</p>
    </div>

    <div className="w-full aspect-[4/3]">
      <StopStill stopId="hero" />
    </div>
  </div>
);

/** One static end-state picture per middle stop; the hero and the close are the head and tail. */
export const PANELS = ['sync', 'edit', 'second', 'recall'].map((id) => ({
  id,
  ...COPY[id],
  render: () => <StopStill stopId={id} />,
}));

export const stackedTail = () => <ClosingBlock className="stacked-panel pt-6" />;
```

- [ ] **Step 7: Place the copy and the scene in CSS**

In `site/src/index.css`, replace everything from the comment `/* Split hero frame: left-aligned column on landscape, top gutter-aligned stack on portrait/phone */` through the closing brace of the `@media (max-width: 639.98px) { .hero-frame { … } }` rule with:

```css
/* Landing stage: a copy column and the scene region share the pinned field (a size container).
   Landscape: copy on the left 40%, scene on the right 60%. A portrait-shaped field below the
   1440 cap (stageEngine isPortrait): copy on top, scene in the lower 58%. */
.landing-copy {
  --story-gutter: max(calc(max(0px, (100cqw - 80rem) / 2) + 1.5rem), 3.75rem);
  left: var(--story-gutter);
  top: 50%;
  transform: translateY(-50%);
  width: min(calc(40% - var(--story-gutter) - 1rem), 30rem);
}
.landing-scene {
  position: absolute;
  top: 0;
  right: 0;
  bottom: 0;
  width: 60%;
}
@container (max-width: 1439.98px) and (not (min-aspect-ratio: 1/1)) {
  .landing-copy {
    right: var(--story-gutter);
    top: 21%;
    width: auto;
    max-width: 36rem;
  }
  .landing-scene {
    top: 42%;
    left: 0;
    width: 100%;
  }
}
```

Then delete the `.hero-photo-frame { … }` rule and the comment line above it (`/* Subtle machined aluminum plate framing the photographic hero setup */`).

- [ ] **Step 8: Delete what the scene replaces**

```bash
cd ..
git rm site/src/story/landing/actors.jsx site/src/story/landing/mockups.jsx site/src/story/landing/actions.js site/public/hero-setup.jpg
grep -rnE "hero-setup|hero-frame|hero-photo-frame|landing/mockups|landing/actors|landing/actions" site/src site/index.html site/scripts
```

Expected from the `grep`: no output.

- [ ] **Step 9: Run the checks**

```bash
cd site
npm test
npx eslint .
```

Expected: `Test Files  20 passed (20)`, `Tests  231 passed (231)`, no ESLint output. `the landing chapter lints clean` (in `chapter.test.js`) must be among the passing tests.

- [ ] **Step 10: Commit**

```bash
cd ..
git add site/src/story/landing site/src/story/__tests__/stageEngine.test.js site/src/story/__tests__/chapter.test.js site/src/index.css
git commit -m "feat(site): landing page tells its story on the setup scene

Six stops on one WebGL backdrop replace the AI photo and the flat
mock-up cards. The headline is now 'A dedicated screen for your
classic synth.'"
```

The `git rm` in Step 8 already staged the four deletions.

---

### Task 11: Build checks

**Files:** none changed unless a check fails.

- [ ] **Step 1: Build**

```bash
cd site && npm run build
```

Expected: Vite builds both pages and `scripts/prerender.mjs` reports `index.html` and `setup/index.html` with no error.

- [ ] **Step 2: Check the prerendered landing page**

```bash
grep -c 'A dedicated screen for your classic synth.' dist/index.html
grep -c 'data-cell="one-synth:idea"' dist/index.html
grep -c '<canvas' dist/index.html
grep -c 'hero-setup' dist/index.html
grep -c 'min-width: 744px' dist/index.html
```

Expected, in order: `1` or more, `1`, `0`, `0`, `1` or more.

- [ ] **Step 3: Check three.js is not in what the landing page loads up front**

```bash
for f in $(grep -o 'assets/[^"]*\.js' dist/index.html | sort -u); do grep -l 'WebGLRenderer' "dist/$f"; done
ls dist/app-screen.webp
```

Expected: no output from the loop (three.js is only in a chunk fetched by the dynamic import), then `dist/app-screen.webp`.

If the loop prints a file, something imports the engine statically. Find it with `grep -rn "createSetupEngine\|from 'three'" src --include=*.jsx --include=*.js | grep -v "src/scene/webgl/"`; the only hit outside `scene/webgl/` must be the `await import(` in `src/scene/SceneCanvas.jsx`.

- [ ] **Step 4: Commit only if a fix was needed**

If Steps 1–3 passed first time there is nothing to commit.

---

### Task 12: Look at it, and tune

The poses in `landingPose.js` and the region split in `index.css` are starting values. This task is where they are judged by eye. Do it yourself in the browser; do not ask the user to look.

**Files:**
- Modify (tuning only): `site/src/story/landing/landingPose.js`, `site/src/index.css`, `site/src/story/landing/storyboard.js`
- Modify (temporary): `/Volumes/Thunderbolt/AI/PatchScreen/.claude/launch.json`

- [ ] **Step 1: Serve the worktree**

Port 48173 belongs to the main checkout's `site` server. Add a temporary entry to `/Volumes/Thunderbolt/AI/PatchScreen/.claude/launch.json`, beside the existing ones, and start it with the Browser pane's `preview_start`:

```json
{
  "name": "site-landing",
  "runtimeExecutable": "/Users/ericbintner/.nvm/versions/node/v22.19.0/bin/npm",
  "runtimeArgs": ["--prefix", "/Volumes/Thunderbolt/AI/PatchScreen/PatchScreen-landing-scene/site", "run", "dev", "--", "--port", "4121"],
  "port": 4121
}
```

Do not touch the other entries. Remove this one when the branch is merged.

- [ ] **Step 2: Walk all six stops at 1440 × 900**

Open `http://localhost:4121/`. Scroll through the page and, at each stop, check against this list. `document.querySelector('[data-story-stage]').dataset.stop` and `document.querySelector('[data-landing-scene]').dataset.landingScene` must name the same stop at every dwell; that is the check on `useStory`'s listener call from Task 9.

| Stop | Must be true |
|---|---|
| `hero` | Headline reads "A dedicated screen for your classic synth." One synth, one laptop, one cable. Chips "Built-in display" and "Keyboard synth’s screen" are whole and clear of the copy. |
| `sync` | The view has pushed in without turning. The synth's display and the laptop screen are both fully in view. The hardware knob and the on-screen knob move together. |
| `edit` | The laptop screen fills most of the region, square to the view. The app picture is sharp and its text is readable. No drawn panel shows through. No chips. |
| `second` | Two synths, laptop and tablet all inside the region. The Wi-Fi link is drawn. No cable touches the tablet. |
| `recall` | The DAW monitor is a faint graphite ghost with no cable. Its chip reads "Your DAW · optional". |
| `close` | Same view as the hero. The three buttons work; "See how it connects" goes to `/setup/`. |

Also: nothing is cut off by the region's left edge at any stop, and the copy never overlaps the drawing.

- [ ] **Step 3: Repeat at 1024 × 768 and 768 × 1024**

Use the Browser pane's `resize_window`, and take a screenshot before any click. At 768 × 1024 the copy sits above the scene. The hero copy (headline, body, three buttons, note) must not run into the scene region at either size.

- [ ] **Step 4: Tune what fails**

Change only these, one at a time, and re-check the stop at all three sizes after each change:

| Symptom | Knob |
|---|---|
| `sync` cuts off the synth or the laptop | `SYNC_ZOOM` (larger shows more) and `SYNC_TARGET_Y` in `landingPose.js` |
| `edit` shows the lid's edges unevenly, or the picture is cropped | `EDIT_CAMERA` in `landingPose.js` |
| The scene is cramped or the copy column too narrow on landscape | the `40%` / `60%` pair in `.landing-copy` and `.landing-scene` in `index.css` (they must add to 100%) |
| Copy runs into the scene on portrait | the `21%` / `42%` pair in the container query (`top` of the copy is half the scene's `top`) |
| A stop goes by too fast or drags | that stop's `travel` and `dwell` in `storyboard.js` |
| `second` or `recall` does not fit at 1024 × 768 | Stop and report. The design's fallback (copy on top at that size for those two stops) is a larger change and needs a decision. |

If a tuned constant makes a `landingPose.test.js` assertion wrong (only the `edit` target and the `sync` comparisons depend on them), fix the test to state the new intent, not just the new number.

- [ ] **Step 5: Check the fallbacks**

- Fast scroll from top to bottom and back: every stop ends in its own pose, and the scene never sticks on a previous one.
- Resize the pane while parked at `second`: the scene re-lays itself and stays on `second`.
- Phone (375 × 812, reload after resizing): the stacked page shows the headline, the hero still, four sections each with a still, and the closing block. `document.querySelector('canvas')` is `null`.
- Reduced motion (`resize_window` cannot set it; run `matchMedia('(prefers-reduced-motion: reduce)').matches` to see the pane's state, and if it is `false`, check this case by reading `dist/index.html`'s stacked markup instead and say so in the report).
- Scroll to the footer: the page stays smooth. In the console, `performance.now()` deltas are not the check; the unit test in Task 4 is. Just confirm nothing visibly stutters.

- [ ] **Step 6: Check `/setup/` did not change**

Open `http://localhost:4121/setup/`. At 1440 × 900: all three scenarios at "The idea"; "How it connects" for one synth, then drag to rotate and press "Reset view"; "In your studio" with a DAW. The laptop must show the drawn panel, never the app picture.

- [ ] **Step 7: Run the checks and commit the tuning**

```bash
cd site && npm test && npx eslint . && npm run build
cd ..
git add site/src/story/landing/landingPose.js site/src/story/landing/storyboard.js site/src/story/landing/__tests__/landingPose.test.js site/src/index.css
git commit -m "fix(site): tune the landing scene's framing and pacing"
```

Skip the commit if nothing needed tuning. Report what was checked, at which sizes, what was changed, and anything that could not be checked.

---

### Task 13: Documentation

**Files:**
- Modify: `site/README.md`
- Modify: `docs/LANDING-SCENE-DESIGN.md` (status line)
- Modify: `docs/LANDING-SCENE-PLAN.md` (status note)

- [ ] **Step 1: Update `site/README.md`**

Replace the `/` bullet under "Routes (Vite MPA)" with:

```markdown
- **`/` (`index.html`)** — 6-stop pinned scroll story (`hero`, `sync`, `edit`, `second`, `recall`, `close`) told on one World B WebGL scene, the same one `/setup/` uses. The scene stays on stage while the copy changes beside it; the laptop shows the real app at `edit`. three.js is fetched only after first paint, and never on screens under 744px wide or with reduced motion, which get the same story as still drawings. Design: [`../docs/LANDING-SCENE-DESIGN.md`](../docs/LANDING-SCENE-DESIGN.md).
```

In the `/setup/` bullet, change "(`three@0.188.0`, dynamically imported only on `/setup/`)" to "(`three@0.188.0`, dynamically imported)".

Replace the "Setup Stage Module Structure" section (heading and code block) with:

````markdown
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
├── landingPose.js             # Pure resolveLandingPose(stopId, spread): a setup cell + camera
├── LandingScene.jsx           # The chapter's backdrop: SceneCanvas in the scene region
├── StopStill.jsx              # Still drawing per stop (stacked page, pre-WebGL, no-WebGL)
├── AppScreenStill.jsx         # The edit stop's still: the app picture in a drawn laptop
└── copy.jsx, copyEntries.jsx, HeroColumn.jsx, ClosingBlock.jsx, panels.jsx, chapter.js
```
````

Under "Where to Swap Assets Later", replace the "Landing screen animations / mockups" bullet with:

```markdown
- **Landing scene framing:** `src/story/landing/landingPose.js` (camera per stop) and `.landing-copy` / `.landing-scene` in `src/index.css` (where copy and scene sit).
- **App picture on the laptop (`public/app-screen.webp`):** a 1600 × 956 capture of the app's demo mode. To retake it, serve `../ui/` on a free port, then:

  ```zsh
  "/Applications/Google Chrome.app/Contents/MacOS/Google Chrome" --headless=new --disable-gpu --hide-scrollbars \
    --window-size=1280,765 --force-device-scale-factor=1.25 --virtual-time-budget=6000 \
    --screenshot=/tmp/app-screen.png "http://127.0.0.1:<port>/shell/?demo=1"
  cwebp -q 88 /tmp/app-screen.png -o public/app-screen.webp
  ```
```

Change the "Setup stage copy, poses & future `/how-to/` recipes" bullet's paths from `src/setup/sections.js`, `src/setup/sceneState.js` to `src/scene/sections.js`, `src/scene/sceneState.js`.

- [ ] **Step 2: Mark the design and plan as built**

In `docs/LANDING-SCENE-DESIGN.md`, replace the `Status:` line with:

```markdown
Status: built on branch `site/landing-scene`; plan in [LANDING-SCENE-PLAN.md](LANDING-SCENE-PLAN.md). The source and tests are the reference for current behaviour.
```

In `docs/LANDING-SCENE-PLAN.md`, add directly under the "For agentic workers" note:

```markdown
>
> **Status:** Executed on branch `site/landing-scene`. The code listings below are the plan as written; constants tuned in Task 12 and any review fixes are in the source.
```

- [ ] **Step 3: Check the README's claims against the tree**

```bash
ls site/src/scene site/src/scene/webgl site/src/setup site/src/story/landing
```

Every file the new README section names must exist, and no file in those folders (other than `__tests__/`) may be missing from it. Fix the README, not the tree.

- [ ] **Step 4: Commit**

```bash
git add site/README.md docs/LANDING-SCENE-DESIGN.md docs/LANDING-SCENE-PLAN.md
git commit -m "docs: landing page scene, shared scene module and app picture"
```

---

## After the last task

Run the final whole-branch review, then use superpowers:finishing-a-development-branch. Nothing is merged or pushed without the user asking for it. When the branch is merged, remove the `site-landing` entry from `/Volumes/Thunderbolt/AI/PatchScreen/.claude/launch.json`, and delete the two untracked document copies in the main checkout once they are confirmed identical to the committed ones.

## Known limits, stated up front

- The camera eases to each stop's pose; it does not track the scroll position. Scrolling slowly through a travel shows the scene change at the halfway point, not gradually.
- `useStory`'s call to the stop listener has no unit test (ScrollTrigger cannot run in jsdom). Task 12, Step 2 checks it in the browser.
- The still shown before WebGL draws is composed differently from the 3D scene, so the 300 ms cross-fade between them is a visible change of drawing, not a seamless one.
- "A screen for every synth" (stop 4) follows the two-synth scenario `/setup/` already shows. It has not been checked against what the app supports today.
- The app picture is a committed capture and will go stale as the app changes.

<!-- {% endraw %} -->
