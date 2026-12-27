# `/setup/` Scene Clarity Redesign — Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.
>
> **Status (2026-12-27):** Executed on branch `site/setup-scene-clarity`. The code listings below are the plan as written; review fixes made afterwards changed some details (the pose field `detailActive` is now `orbiting`, orbit starts on drag rather than on press, readouts return handles instead of `userData` tags, and narrow-stage label positions were tuned). The source and tests are the reference for current behaviour.

**Goal:** Make the `/setup/` WebGL scene say "a dedicated screen for your synth" by replacing its scenarios, controls, labels and readouts with the model in [SETUP-SCENE-CLARITY-DESIGN.md](SETUP-SCENE-CLARITY-DESIGN.md).

**Architecture:** The scene is driven by one pure function, `resolveScenePose`, which turns UI state into a pose (actors, cables, camera, callout chips). This plan changes that function's inputs from `(sectionId, subsectionId, detailActive, controllerVariant)` to `(sectionId, detailLevel, orbitActive)`, then updates the WebGL builders, React controls and static SVG fallback to match. No new runtime modules are added.

**Tech Stack:** React 19, Vite 8 (multi-page), three.js 0.188, GSAP, Tailwind 4, Vitest 4 (jsdom).

**Conventions for this plan**

- Work happens in a git worktree created in Task 1. All paths are relative to that worktree's root (the folder containing `site/` and `docs/`). Run `npm`/`npx` commands from its `site/`.
- Commit messages are a subject line and optional body only. No trailers of any kind.
- The main checkout has unrelated work in progress (`crates/`, `ui/`, `plugins/`, `.github/`). Do not switch its branch, stash, or commit there. Every commit step uses explicit paths. Never run `git add -A` or `git add .`.
- UI copy uses the typographic apostrophe `’` (U+2019), matching the existing site copy. Copy the strings exactly.
- Baseline before starting: `npm test` reports 6 files, 95 tests, all passing. After Task 6 it reports 10 files, 120 tests.
- **Dry run (2026-12-26):** every code block in Tasks 2–6 was applied to a scratch copy of `site/`. Result: 120 tests passing, ESLint clean, build and prerender clean. All nine cells were viewed at 1440×900 and the phone layout at 375×812. Two things found there are already folded in below: screen marks need a negative polygon offset to show on the tilted tablet, and the page test must run in Node.

**File map**

| File | Responsibility after this plan |
|---|---|
| `site/src/setup/sections.js` | Single source of actor ids, cable ids, scenarios, detail levels and chip labels |
| `site/src/setup/sceneState.js` | Pure `resolveScenePose` for the nine cells, plus unchanged spread and projection maths |
| `site/src/setup/webgl/cables.js` | Cable specs and routes, including the two new direct cables |
| `site/src/setup/webgl/actors.js` | Procedural actors, with a character-LCD readout on synths and a panel readout on screens |
| `site/src/setup/webgl/createSetupEngine.js` | Engine; only its cable and actor flag wiring changes |
| `site/src/setup/SetupGuide.jsx` | Page state (`activeSectionId`, `detailLevel`, `orbitActive`), both controls, copy |
| `site/src/setup/SetupCanvas.jsx` | Canvas wrapper; orbit gated on the `connect` level |
| `site/src/setup/SetupStaticFallback.jsx` | SVG version of the same nine cells |
| `site/src/setup/__tests__/sections.test.js` | Rewritten model tests |
| `site/src/setup/__tests__/SetupStaticFallback.test.jsx` | New: fallback renders the right parts per cell |
| `site/src/setup/__tests__/SetupGuide.test.jsx` | New: server-rendered page copy and controls |
| `site/src/setup/webgl/__tests__/cables.test.js` | New: cable spec invariants |
| `site/src/setup/webgl/__tests__/readouts.test.js` | New: LCD and panel readout behaviour |

Between Task 2 and Task 6 the page is half-migrated: it loads without crashing but shows the wrong diagram. That is expected. Task 6 is the first point where the page is correct end to end.

---

### Task 1: Worktree and baseline

**Files:** none

- [ ] **Step 1: Create a worktree on a new branch**

Run from the main checkout's root (the existing `PatchScreen/` repo folder):

```bash
git worktree add -b site/setup-scene-clarity ../PatchScreen-setup-scene-clarity main
```

- [ ] **Step 2: Copy the two untracked docs into it and move there**

```bash
cp docs/SETUP-SCENE-CLARITY-DESIGN.md docs/SETUP-SCENE-CLARITY-PLAN.md ../PatchScreen-setup-scene-clarity/docs/
cd ../PatchScreen-setup-scene-clarity
```

Every later step runs inside this worktree.

- [ ] **Step 3: Install and confirm the baseline**

Run from `site/`: `npm ci --no-audit --no-fund`, then `npm test`
Expected: `Test Files  6 passed (6)` and `Tests  95 passed (95)`.

- [ ] **Step 4: Commit the design and plan docs**

```bash
git add docs/SETUP-SCENE-CLARITY-DESIGN.md docs/SETUP-SCENE-CLARITY-PLAN.md
git commit -m "docs: add /setup/ scene clarity design and plan"
```

---

### Task 2: Scene model (scenarios, detail levels, nine cells)

**Files:**
- Modify: `site/src/setup/sections.js` (replace whole file)
- Modify: `site/src/setup/sceneState.js` (replace everything above `computeBlendedProjectionMatrix`)
- Test: `site/src/setup/__tests__/sections.test.js` (replace whole file)

- [ ] **Step 1: Replace the test file with the new model tests**

Replace the entire contents of `site/src/setup/__tests__/sections.test.js` with:

```js
import { describe, expect, it } from 'vitest';
import {
  ACTOR_IDS,
  CABLE_IDS,
  DEFAULT_DETAIL_LEVEL,
  DETAIL_LEVELS,
  LABELS,
  SECTIONS,
  getSectionById,
  normalizeDetailLevel,
} from '../sections.js';
import {
  computeBlendedProjectionMatrix,
  computeStageSpread,
  resolveScenePose,
} from '../sceneState.js';

const BANNED_TERMS = [
  'MidiPortPool',
  'Gate R4',
  'Q0',
  'Q1',
  'Q2',
  'Q3',
  'Tier 2B',
  'S0',
  'S1',
  'S2',
  'S3',
  '0x53',
  'SQLite',
  'midir',
  '#token=',
  'vermilion',
  'cyan',
  'ortho',
  'overhead',
  'Synth 1',
  'Synth 2',
  'Hub',
  'Main Synth',
  'Aux',
  '1:1',
  'Local Devices',
];

const HERO_IDS = ['synth', 'computer', 'synth2', 'tablet'];
const GHOST_ACTOR_IDS = ['workstation', 'audio', 'largeKeys2'];
const GHOST_CABLE_IDS = ['keys2Hub', 'audioDirect', 'dawVirtual'];
const TABLET_ALLOWED_SOCKETS = new Set(['top', 'center']);

const DIN = ['dinOutToIn', 'dinInToOut'];
const DIN2 = ['din2OutToIn', 'din2InToOut'];

// What is on stage in each cell (design spec section 3.1). Lists follow ACTOR_IDS / CABLE_IDS order.
const EXPECTED = {
  'one-synth:idea': {
    actors: ['synth', 'computer'],
    cables: ['midiDirect'],
    wifi: false,
    labels: [LABELS.screenA, LABELS.lcd],
  },
  'one-synth:connect': {
    actors: ['synth', 'interface', 'computer'],
    cables: ['usb', ...DIN],
    wifi: false,
    labels: [LABELS.screenA, LABELS.lcd, LABELS.iface],
  },
  'one-synth:studio': {
    actors: ['synth', 'interface', 'computer', 'audio'],
    cables: ['usb', ...DIN, 'audioDirect'],
    wifi: false,
    labels: [LABELS.screenA, LABELS.lcd, LABELS.iface, LABELS.audio],
  },
  'two-synths:idea': {
    actors: ['synth', 'synth2', 'computer', 'tablet'],
    cables: ['midiDirect', 'midi2Direct'],
    wifi: false,
    labels: [LABELS.screenA, LABELS.screenB],
  },
  'two-synths:connect': {
    actors: ['synth', 'synth2', 'interface', 'computer', 'tablet'],
    cables: ['usb', ...DIN, ...DIN2],
    wifi: true,
    labels: [LABELS.screenA, LABELS.screenB, LABELS.iface],
  },
  'two-synths:studio': {
    actors: ['synth', 'synth2', 'largeKeys2', 'interface', 'computer', 'tablet', 'audio'],
    cables: ['usb', ...DIN, ...DIN2, 'keys2Hub', 'audioDirect'],
    wifi: true,
    labels: [LABELS.screenA, LABELS.screenB, LABELS.iface, LABELS.audio],
  },
  'with-daw:idea': {
    actors: ['synth', 'synth2', 'computer', 'tablet', 'workstation'],
    cables: ['midiDirect', 'midi2Direct'],
    wifi: false,
    labels: [LABELS.screenA, LABELS.screenB, LABELS.daw],
  },
  'with-daw:connect': {
    actors: ['synth', 'synth2', 'interface', 'computer', 'tablet', 'workstation'],
    cables: ['usb', ...DIN, ...DIN2, 'dawVirtual'],
    wifi: true,
    labels: [LABELS.screenA, LABELS.screenB, LABELS.daw, LABELS.iface],
  },
  'with-daw:studio': {
    actors: [...ACTOR_IDS],
    cables: ['usb', ...DIN, ...DIN2, 'keys2Hub', 'audioDirect', 'dawVirtual'],
    wifi: true,
    labels: [LABELS.screenA, LABELS.screenB, LABELS.daw, LABELS.iface, LABELS.audio],
  },
};

const CELLS = SECTIONS.flatMap((section) =>
  DETAIL_LEVELS.map((level) => ({ sectionId: section.id, detailLevel: level.id })),
);

const cellKey = (cfg) => `${cfg.sectionId}:${cfg.detailLevel}`;
const visibleActors = (pose) => ACTOR_IDS.filter((id) => pose.actors[id].visible);
const visibleCables = (pose) =>
  CABLE_IDS.filter((id) => pose.cables[id].opacity > 0 && pose.cables[id].progress > 0);

function collectStrings(value, out = []) {
  if (typeof value === 'string') {
    out.push(value);
  } else if (Array.isArray(value)) {
    for (const item of value) collectStrings(item, out);
  } else if (value && typeof value === 'object') {
    for (const item of Object.values(value)) collectStrings(item, out);
  }
  return out;
}

function projectPoint(matrix, x, y, z) {
  const cx = matrix[0] * x + matrix[4] * y + matrix[8] * z + matrix[12];
  const cy = matrix[1] * x + matrix[5] * y + matrix[9] * z + matrix[13];
  const cw = matrix[3] * x + matrix[7] * y + matrix[11] * z + matrix[15];
  return [cx / cw, cy / cw];
}

describe('scenario × detail scene model', () => {
  it('defines three scenarios and three detail levels with plain labels', () => {
    expect(SECTIONS.map((s) => s.id)).toEqual(['one-synth', 'two-synths', 'with-daw']);
    expect(SECTIONS.map((s) => s.shortLabel)).toEqual(['One synth', 'Two synths', 'With a DAW']);
    expect(DETAIL_LEVELS.map((l) => l.id)).toEqual(['idea', 'connect', 'studio']);
    expect(DETAIL_LEVELS.map((l) => l.label)).toEqual([
      'The idea',
      'How it connects',
      'In your studio',
    ]);
    expect(DEFAULT_DETAIL_LEVEL).toBe('idea');

    for (const section of SECTIONS) {
      expect(section.title).toBeTruthy();
      expect(section.description).toBeTruthy();
      expect(section.subsections).toBeUndefined();
      expect(section.detailView).toBeUndefined();
      expect(section.eyebrow).toBeUndefined();
    }

    expect(getSectionById('with-daw').shortLabel).toBe('With a DAW');
    expect(getSectionById('nope').id).toBe('one-synth');
    expect(normalizeDetailLevel('studio')).toBe('studio');
    expect(normalizeDetailLevel('nope')).toBe('idea');
    expect(normalizeDetailLevel(undefined)).toBe('idea');
  });

  it('puts exactly the expected actors, cables and chips on stage in all nine cells', () => {
    expect(CELLS).toHaveLength(9);
    for (const cfg of CELLS) {
      const pose = resolveScenePose(cfg);
      const expected = EXPECTED[cellKey(cfg)];
      expect(pose.sectionId).toBe(cfg.sectionId);
      expect(pose.detailLevel).toBe(cfg.detailLevel);
      expect(Object.keys(pose.actors)).toEqual([...ACTOR_IDS]);
      expect(Object.keys(pose.cables)).toEqual([...CABLE_IDS]);
      expect(visibleActors(pose), cellKey(cfg)).toEqual(expected.actors);
      expect(visibleCables(pose), cellKey(cfg)).toEqual(expected.cables);
      expect(pose.wifiLink.active, cellKey(cfg)).toBe(expected.wifi);
      expect(pose.callouts.map((c) => c.label), cellKey(cfg)).toEqual(expected.labels);
      expect(pose.actors.synth.variant).toBe('keyboard');
      expect(pose.actors.synth2.variant).toBe('rack');
      expect(pose.actors.interface.variant).toBe(
        cfg.sectionId === 'one-synth' ? 'single' : 'dual',
      );
      expect(pose.gridOpacity).toBe(0);
      expect(pose.isOverhead).toBe(false);
      expect(pose.screenActive).toBe(true);
      expect(pose.knobSyncActive).toBe(true);
    }
  });

  it('falls back to one-synth at idea for unknown or missing input', () => {
    expect(resolveScenePose()).toEqual(
      resolveScenePose({ sectionId: 'one-synth', detailLevel: 'idea' }),
    );
    expect(resolveScenePose({ sectionId: 'nope', detailLevel: 'nope' })).toEqual(
      resolveScenePose({ sectionId: 'one-synth', detailLevel: 'idea' }),
    );
  });

  it('never moves a hero actor or the camera when detail changes', () => {
    for (const section of SECTIONS) {
      for (const spread of [0, 1]) {
        const base = resolveScenePose({ sectionId: section.id, detailLevel: 'idea', spread });
        for (const level of DETAIL_LEVELS) {
          const pose = resolveScenePose({ sectionId: section.id, detailLevel: level.id, spread });
          for (const id of HERO_IDS) {
            expect(pose.actors[id].position).toEqual(base.actors[id].position);
            expect(pose.actors[id].rotationYDeg).toBe(base.actors[id].rotationYDeg);
          }
          expect(pose.camera).toEqual(base.camera);
        }
      }
    }
  });

  it('never moves a hero actor when the DAW appears', () => {
    for (const level of DETAIL_LEVELS) {
      for (const spread of [0, 1]) {
        const two = resolveScenePose({ sectionId: 'two-synths', detailLevel: level.id, spread });
        const daw = resolveScenePose({ sectionId: 'with-daw', detailLevel: level.id, spread });
        for (const id of HERO_IDS) {
          expect(daw.actors[id].position).toEqual(two.actors[id].position);
          expect(daw.actors[id].rotationYDeg).toBe(two.actors[id].rotationYDeg);
        }
      }
    }
  });

  it('draws heroes at full strength and ghosts at half, in graphite only', () => {
    for (const cfg of CELLS) {
      const pose = resolveScenePose(cfg);
      for (const id of HERO_IDS) {
        if (pose.actors[id].visible) expect(pose.actors[id].opacity).toBe(1);
      }
      for (const id of GHOST_ACTOR_IDS) {
        if (pose.actors[id].visible) expect(pose.actors[id].opacity).toBe(0.5);
      }
      for (const id of visibleCables(pose)) {
        const cable = pose.cables[id];
        if (GHOST_CABLE_IDS.includes(id)) {
          expect(cable.tone, id).toBe('ghost');
          expect(cable.opacity, id).toBe(0.5);
          expect(cable.pulse, id).toBe('none');
        } else {
          expect(['ink', 'inkCyan'], id).toContain(cable.tone);
        }
      }
    }
    expect(
      resolveScenePose({ sectionId: 'with-daw', detailLevel: 'idea' }).cables.dawVirtual.opacity,
    ).toBe(0);
    expect(
      resolveScenePose({ sectionId: 'with-daw', detailLevel: 'connect' }).cables.dawVirtual.dashed,
    ).toBe(true);
  });

  it('pulses only the synth-to-interface cables, and only above the idea level', () => {
    for (const cfg of CELLS) {
      const pose = resolveScenePose(cfg);
      const pulsing = CABLE_IDS.filter((id) => pose.cables[id].pulse !== 'none');
      if (cfg.detailLevel === 'idea') {
        expect(pulsing, cellKey(cfg)).toEqual([]);
      } else if (cfg.sectionId === 'one-synth') {
        expect(pulsing, cellKey(cfg)).toEqual(['dinInToOut']);
      } else {
        expect(pulsing, cellKey(cfg)).toEqual(['dinInToOut', 'din2InToOut']);
      }
    }
  });

  it('allows orbit only at the connect level', () => {
    for (const section of SECTIONS) {
      const flat = resolveScenePose({ sectionId: section.id, detailLevel: 'connect' });
      expect(flat.detailActive).toBe(false);
      expect(flat.camera.perspFactor).toBe(0);

      const orbit = resolveScenePose({
        sectionId: section.id,
        detailLevel: 'connect',
        orbitActive: true,
      });
      expect(orbit.detailActive).toBe(true);
      expect(orbit.camera.perspFactor).toBe(0.88);

      for (const level of ['idea', 'studio']) {
        const pose = resolveScenePose({
          sectionId: section.id,
          detailLevel: level,
          orbitActive: true,
        });
        expect(pose.detailActive).toBe(false);
        expect(pose.camera.perspFactor).toBe(0);
      }
    }
  });

  it('computes responsive stage spread and scales desk spacing monotonically', () => {
    expect(computeStageSpread(undefined)).toBe(0);
    expect(computeStageSpread(0)).toBe(0);
    expect(computeStageSpread(390)).toBe(0);
    expect(computeStageSpread(560)).toBe(0);
    expect(computeStageSpread(800)).toBeGreaterThan(0);
    expect(computeStageSpread(1160)).toBeCloseTo(1, 6);
    expect(computeStageSpread(1800)).toBe(1.25);
    expect(computeStageSpread(3000)).toBe(1.25);

    for (const cfg of CELLS) {
      expect(resolveScenePose({ ...cfg, spread: 0 })).toEqual(resolveScenePose(cfg));
    }

    const distXZ = (a, b) =>
      Math.hypot(a.position[0] - b.position[0], a.position[2] - b.position[2]);

    for (const { cfg, pairs } of [
      {
        cfg: { sectionId: 'one-synth', detailLevel: 'studio' },
        pairs: [
          ['synth', 'computer'],
          ['synth', 'interface'],
          ['computer', 'audio'],
        ],
      },
      {
        cfg: { sectionId: 'two-synths', detailLevel: 'idea' },
        pairs: [
          ['synth', 'synth2'],
          ['computer', 'tablet'],
        ],
      },
      {
        cfg: { sectionId: 'with-daw', detailLevel: 'idea' },
        pairs: [
          ['workstation', 'computer'],
          ['synth', 'synth2'],
        ],
      },
    ]) {
      const p0 = resolveScenePose({ ...cfg, spread: 0 });
      const p1 = resolveScenePose({ ...cfg, spread: 1 });
      const p125 = resolveScenePose({ ...cfg, spread: 1.25 });
      for (const [a, b] of pairs) {
        expect(distXZ(p1.actors[a], p1.actors[b])).toBeGreaterThan(
          distXZ(p0.actors[a], p0.actors[b]),
        );
        expect(distXZ(p125.actors[a], p125.actors[b])).toBeGreaterThan(
          distXZ(p1.actors[a], p1.actors[b]),
        );
      }
    }
  });

  it('computes Float32Array(16) blended projection with focus-plane NDC invariance', () => {
    const aspect = 16 / 9;
    const frustumHeight = 4.2;
    const distance = 6.5;

    const ortho = computeBlendedProjectionMatrix({
      aspect,
      frustumHeight,
      distance,
      perspFactor: 0,
    });
    const mid = computeBlendedProjectionMatrix({
      aspect,
      frustumHeight,
      distance,
      perspFactor: 0.5,
    });
    const full = computeBlendedProjectionMatrix({
      aspect,
      frustumHeight,
      distance,
      perspFactor: 1,
    });

    expect(ortho).toBeInstanceOf(Float32Array);
    expect(ortho).toHaveLength(16);
    for (const [x, y, z] of [
      [0, 0, -distance],
      [1.2, -0.7, -distance],
    ]) {
      const [ox, oy] = projectPoint(ortho, x, y, z);
      const [mx, my] = projectPoint(mid, x, y, z);
      const [px, py] = projectPoint(full, x, y, z);
      expect(mx).toBeCloseTo(ox, 5);
      expect(my).toBeCloseTo(oy, 5);
      expect(px).toBeCloseTo(ox, 5);
      expect(py).toBeCloseTo(oy, 5);
    }
  });

  it('keeps the tablet wireless and bans plumbing words from all copy', () => {
    const strings = collectStrings(SECTIONS);
    strings.push(...collectStrings(DETAIL_LEVELS), ...Object.values(LABELS));

    for (const cfg of CELLS) {
      const pose = resolveScenePose(cfg);
      expect(pose.wifiLink.fromActor).toBe('computer');
      expect(pose.wifiLink.toActor).toBe('tablet');
      for (const callout of pose.callouts) {
        expect(callout.sublabel).toBe('');
        expect(callout.actor).not.toBe('largeKeys2');
        if (callout.actor === 'tablet') {
          expect(TABLET_ALLOWED_SOCKETS.has(callout.socket)).toBe(true);
        }
        strings.push(callout.label);
      }
    }

    for (const text of strings) {
      for (const term of BANNED_TERMS) {
        const escaped = term.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
        const pattern = new RegExp(`\\b${escaped}\\b`, 'i');
        if (term.startsWith('#')) {
          expect(text.toLowerCase()).not.toContain(term.toLowerCase());
        } else {
          expect(pattern.test(text), `Found "${term}" in "${text}"`).toBe(false);
        }
      }
    }
  });
});
```

- [ ] **Step 2: Run the tests and confirm they fail**

Run from `site/`: `npx vitest run src/setup/__tests__/sections.test.js`
Expected: FAIL. The first failure is that `DETAIL_LEVELS` (and the other new exports) are undefined, so the suite errors while building `CELLS`.

- [ ] **Step 3: Replace `sections.js`**

Replace the entire contents of `site/src/setup/sections.js` with:

```js
export const ACTOR_IDS = Object.freeze([
  'synth',
  'synth2',
  'largeKeys2',
  'interface',
  'computer',
  'tablet',
  'audio',
  'workstation',
]);

export const CABLE_IDS = Object.freeze([
  'midiDirect',
  'midi2Direct',
  'usb',
  'dinOutToIn',
  'dinInToOut',
  'din2OutToIn',
  'din2InToOut',
  'keys2Hub',
  'audioDirect',
  'dawVirtual',
]);

/** How much of the studio is drawn. Independent of the scenario. */
export const DETAIL_LEVELS = [
  { id: 'idea', label: 'The idea' },
  { id: 'connect', label: 'How it connects' },
  { id: 'studio', label: 'In your studio' },
];

export const DEFAULT_DETAIL_LEVEL = 'idea';

/** Callout chip text, shared by the WebGL scene and the static SVG fallback. */
export const LABELS = Object.freeze({
  screenA: 'Keyboard synth’s screen',
  screenB: 'Rack synth’s screen',
  lcd: 'Built-in display',
  daw: 'Your DAW · optional',
  iface: 'MIDI interface',
  audio: 'Direct audio',
});

/** Which rig is on stage. `shortLabel` is both the switcher label and the card eyebrow. */
export const SECTIONS = [
  {
    id: 'one-synth',
    shortLabel: 'One synth',
    title: 'A full screen for your classic synth.',
    description:
      'Everything behind the two-line display, laid out on one screen. One MIDI cable to your computer.',
  },
  {
    id: 'two-synths',
    shortLabel: 'Two synths',
    title: 'Every synth gets its own screen.',
    description:
      'Plug a second synth into the same computer and open its screen on an iPad over Wi-Fi. Nothing plugs into the tablet.',
  },
  {
    id: 'with-daw',
    shortLabel: 'With a DAW',
    title: 'Works alongside your DAW—or without one.',
    description:
      'PatchScreen is only the synth’s screen. Your DAW stays exactly as it is; an optional plugin saves patches with your song.',
  },
];

export function getSectionById(sectionId) {
  return SECTIONS.find((section) => section.id === sectionId) ?? SECTIONS[0];
}

export function normalizeDetailLevel(detailLevel) {
  return DETAIL_LEVELS.some((level) => level.id === detailLevel)
    ? detailLevel
    : DEFAULT_DETAIL_LEVEL;
}
```

- [ ] **Step 4: Replace the pose resolver in `sceneState.js`**

In `site/src/setup/sceneState.js`, delete everything from the top of the file down to (not including) the line `export function computeBlendedProjectionMatrix({`. Put this in its place, leaving `computeBlendedProjectionMatrix` untouched below it:

```js
import {
  ACTOR_IDS,
  CABLE_IDS,
  LABELS,
  getSectionById,
  normalizeDetailLevel,
} from './sections.js';

const HERO_CABLE_OPACITY = 0.95;
const GHOST_OPACITY = 0.5;

function clamp01(value) {
  if (value <= 0) return 0;
  if (value >= 1) return 1;
  return value;
}

function lerp(a, b, t) {
  return a + (b - a) * t;
}

function clampSpread(v) {
  return !Number.isFinite(v) ? 0 : Math.max(0, Math.min(1.25, v));
}

export function computeStageSpread(stageWidthPx) {
  if (!Number.isFinite(stageWidthPx) || stageWidthPx <= 560) return 0;
  if (stageWidthPx <= 1160) return (stageWidthPx - 560) / 600;
  return Math.min(1.25, 1 + ((stageWidthPx - 1160) / 560) * 0.25);
}

/**
 * World positions for every actor in a scenario. Hidden actors get positions too, so they
 * fade in where they belong instead of sliding in. `two-synths` and `with-daw` share one
 * layout on purpose: nothing moves when the DAW appears.
 */
function layoutFor(sectionId, s) {
  const colX = lerp(2.35, 3.4, s);
  const multi = {
    synth: [-colX, 0, lerp(0.55, 0.98, s)],
    computer: [-colX, 0, lerp(-1.45, -2.2, s)],
    synth2: [colX, 0, lerp(0.55, 0.98, s)],
    tablet: [colX + lerp(0.18, 0.28, s), 0, lerp(-1.62, -2.38, s)],
    interface: [0, 0, lerp(-0.3, -0.15, s)],
    largeKeys2: [colX, 0, lerp(2.25, 3.15, s)],
    audio: [-colX - lerp(2.95, 3.5, s), 0, lerp(-5.0, -6.0, s)],
    workstation: [lerp(-4.55, -6.2, s), 0, lerp(-0.65, -0.85, s)],
  };
  if (sectionId !== 'one-synth') return multi;
  return {
    ...multi,
    synth: [lerp(-0.85, -1.3, s), 0, lerp(0.85, 1.42, s)],
    computer: [lerp(-0.85, -1.3, s), 0, lerp(-1.35, -2.1, s)],
    interface: [lerp(1.05, 1.9, s), 0, lerp(-0.35, -0.2, s)],
    audio: [lerp(-2.75, -3.75, s), 0, lerp(-2.35, -3.15, s)],
  };
}

/** Flat resting camera and the perspective camera used while orbiting, per scenario. */
function cameraFor(sectionId, s, orbiting) {
  if (sectionId === 'one-synth') {
    return orbiting
      ? {
          target: [lerp(-0.45, -0.6, s), 0.34, -0.15],
          azimuthDeg: 24,
          elevationDeg: 17,
          distance: lerp(6.8, 8.2, s),
          frustumHeight: lerp(3.85, 4.75, s),
          perspFactor: 0.88,
        }
      : {
          target: [lerp(-0.55, -0.75, s), 0.34, -0.25],
          azimuthDeg: 22,
          elevationDeg: 27,
          distance: lerp(12.5, 14.5, s),
          frustumHeight: lerp(5.3, 6.25, s),
          perspFactor: 0,
        };
  }
  if (sectionId === 'two-synths') {
    return orbiting
      ? {
          target: [0, 0.32, 0.25],
          azimuthDeg: 18,
          elevationDeg: 17,
          distance: lerp(9.6, 11.4, s),
          frustumHeight: lerp(5.45, 6.55, s),
          perspFactor: 0.88,
        }
      : {
          target: [0, 0.32, 0.25],
          azimuthDeg: 14,
          elevationDeg: 27,
          distance: lerp(14.2, 16.2, s),
          frustumHeight: lerp(6.9, 8.2, s),
          perspFactor: 0,
        };
  }
  return orbiting
    ? {
        target: [lerp(-0.85, -1.15, s), 0.32, 0.15],
        azimuthDeg: 20,
        elevationDeg: 17,
        distance: lerp(10.4, 12.4, s),
        frustumHeight: lerp(5.95, 7.15, s),
        perspFactor: 0.88,
      }
    : {
        target: [lerp(-0.85, -1.15, s), 0.34, 0.15],
        azimuthDeg: 16,
        elevationDeg: 28,
        distance: lerp(14.8, 16.8, s),
        frustumHeight: lerp(7.45, 8.9, s),
        perspFactor: 0,
      };
}

function hiddenCable(id) {
  return {
    progress: 0,
    opacity: 0,
    tone: id === 'keys2Hub' || id === 'audioDirect' || id === 'dawVirtual' ? 'ghost' : 'ink',
    pulse: 'none',
    dashed: id === 'dawVirtual',
  };
}

/**
 * Pure scene pose for one cell of the scenario × detail grid.
 *  - sectionId:   'one-synth' | 'two-synths' | 'with-daw'
 *  - detailLevel: 'idea' | 'connect' | 'studio'
 *  - orbitActive: the visitor is dragging the stage (only honoured at 'connect')
 *  - spread:      0..1.25 desk spacing from stage width
 */
export function resolveScenePose({
  sectionId,
  detailLevel,
  orbitActive = false,
  spread = 0,
} = {}) {
  const s = clampSpread(spread);
  const section = getSectionById(sectionId);
  const level = normalizeDetailLevel(detailLevel);

  const multi = section.id !== 'one-synth';
  const withDaw = section.id === 'with-daw';
  const showWiring = level !== 'idea';
  const showStudio = level === 'studio';
  const detailActive = level === 'connect' && Boolean(orbitActive);

  const positions = layoutFor(section.id, s);

  const show = {
    synth: 1,
    computer: 1,
    synth2: multi ? 1 : 0,
    tablet: multi ? 1 : 0,
    interface: showWiring ? 1 : 0,
    audio: showStudio ? GHOST_OPACITY : 0,
    largeKeys2: multi && showStudio ? GHOST_OPACITY : 0,
    workstation: withDaw ? GHOST_OPACITY : 0,
  };
  const variants = {
    synth: 'keyboard',
    synth2: 'rack',
    largeKeys2: 'keyboard',
    interface: multi ? 'dual' : 'single',
    computer: 'laptop',
    tablet: 'default',
    audio: 'default',
    workstation: 'default',
  };
  const rotations = { computer: multi ? 4 : 0, tablet: -4 };

  const actors = {};
  for (const id of ACTOR_IDS) {
    const opacity = clamp01(show[id]);
    actors[id] = {
      visible: opacity > 0,
      opacity,
      position: positions[id],
      rotationYDeg: rotations[id] ?? 0,
      emphasis: opacity === 1 ? 'active' : 'ghost',
      variant: variants[id],
    };
  }

  const cables = {};
  for (const id of CABLE_IDS) cables[id] = hiddenCable(id);

  const on = (id, patch) => {
    cables[id] = { ...cables[id], progress: 1, opacity: HERO_CABLE_OPACITY, ...patch };
  };

  if (!showWiring) {
    on('midiDirect', { tone: 'ink' });
    if (multi) on('midi2Direct', { tone: 'inkCyan' });
  } else {
    on('usb', { tone: 'ink' });
    on('dinOutToIn', { tone: 'ink' });
    on('dinInToOut', { tone: 'ink', pulse: 'forward' });
    if (multi) {
      on('din2OutToIn', { tone: 'inkCyan' });
      on('din2InToOut', { tone: 'inkCyan', pulse: 'forward' });
    }
    if (withDaw) on('dawVirtual', { tone: 'ghost', opacity: GHOST_OPACITY, dashed: true });
  }
  if (showStudio) {
    on('audioDirect', { tone: 'ghost', opacity: GHOST_OPACITY });
    if (multi) on('keys2Hub', { tone: 'ghost', opacity: GHOST_OPACITY });
  }

  const callouts = [
    {
      id: 'screen-a',
      label: LABELS.screenA,
      sublabel: '',
      actor: 'computer',
      socket: 'screen',
      offset: multi ? [0, 0.56, -0.1] : [0.45, 0.72, -0.1],
      tone: 'accent',
    },
  ];
  if (!multi) {
    callouts.push({
      id: 'lcd-a',
      label: LABELS.lcd,
      sublabel: '',
      actor: 'synth',
      socket: 'top',
      offset: [-0.95, 0.02, 0],
      tone: 'ink',
    });
  }
  if (multi) {
    callouts.push({
      id: 'screen-b',
      label: LABELS.screenB,
      sublabel: '',
      actor: 'tablet',
      socket: 'top',
      offset: [0, 0.58, -0.15],
      tone: 'cyan',
    });
  }
  if (withDaw) {
    callouts.push({
      id: 'daw',
      label: LABELS.daw,
      sublabel: '',
      actor: 'workstation',
      socket: 'top',
      offset: [-0.28, 0.34, 0],
      tone: 'ink',
    });
  }
  if (showWiring) {
    callouts.push({
      id: 'iface',
      label: LABELS.iface,
      sublabel: '',
      actor: 'interface',
      socket: 'top',
      offset: [0, 0.2, 0],
      tone: 'ink',
      muted: true,
    });
  }
  if (showStudio) {
    callouts.push({
      id: 'audio',
      label: LABELS.audio,
      sublabel: '',
      actor: 'audio',
      socket: 'top',
      offset: [-0.58, 0.14, 0],
      tone: 'ink',
    });
  }

  return {
    sectionId: section.id,
    detailLevel: level,
    detailActive,
    isOverhead: false,
    spread: s,
    camera: cameraFor(section.id, s, detailActive),
    gridOpacity: 0,
    screenActive: true,
    knobSyncActive: true,
    synth2KnobSyncActive: multi,
    keys2Active: multi && showStudio,
    wifiLink: {
      active: multi && showWiring,
      fromActor: 'computer',
      toActor: 'tablet',
      tone: 'cyan',
    },
    actors,
    cables,
    callouts,
  };
}

```

- [ ] **Step 5: Run the tests and confirm they pass**

Run from `site/`: `npx vitest run src/setup/__tests__/sections.test.js`
Expected: PASS, 11 tests.

- [ ] **Step 6: Commit**

```bash
git add site/src/setup/sections.js site/src/setup/sceneState.js site/src/setup/__tests__/sections.test.js
git commit -m "feat(site): model /setup/ as three scenarios by three detail levels"
```

---

### Task 3: Cables (shared ids, direct cables, thinner, graphite)

**Files:**
- Modify: `site/src/setup/webgl/cables.js`
- Modify: `site/src/setup/webgl/createSetupEngine.js`
- Test: `site/src/setup/webgl/__tests__/cables.test.js` (create)

- [ ] **Step 1: Write the failing test**

Create `site/src/setup/webgl/__tests__/cables.test.js`:

```js
import { describe, expect, it } from 'vitest';
import { ACTOR_IDS, CABLE_IDS as SECTION_CABLE_IDS } from '../../sections.js';
import { CABLE_IDS, CABLE_SPECS } from '../cables.js';

describe('cable specs', () => {
  it('uses the one cable id list from sections.js', () => {
    expect(CABLE_IDS).toBe(SECTION_CABLE_IDS);
    expect(Object.keys(CABLE_SPECS).sort()).toEqual([...CABLE_IDS].sort());
  });

  it('never attaches a cable to the tablet', () => {
    for (const [id, spec] of Object.entries(CABLE_SPECS)) {
      expect(spec.from.actor, id).not.toBe('tablet');
      expect(spec.to.actor, id).not.toBe('tablet');
      expect(ACTOR_IDS, id).toContain(spec.from.actor);
      expect(ACTOR_IDS, id).toContain(spec.to.actor);
    }
  });

  it('runs each direct cable from a synth to the computer', () => {
    expect(CABLE_SPECS.midiDirect.from.actor).toBe('synth');
    expect(CABLE_SPECS.midiDirect.to.actor).toBe('computer');
    expect(CABLE_SPECS.midi2Direct.from.actor).toBe('synth2');
    expect(CABLE_SPECS.midi2Direct.to.actor).toBe('computer');
  });

  it('keeps every cable thin', () => {
    for (const [id, spec] of Object.entries(CABLE_SPECS)) {
      expect(spec.radius, id).toBeLessThanOrEqual(0.022);
    }
  });
});
```

- [ ] **Step 2: Run it and confirm it fails**

Run from `site/`: `npx vitest run src/setup/webgl/__tests__/cables.test.js`
Expected: FAIL. `CABLE_SPECS` is not exported, so it is `undefined`.

- [ ] **Step 3: Share the id list and replace the specs**

In `site/src/setup/webgl/cables.js`, replace the block that starts at `export const CABLE_IDS = Object.freeze([` and ends at the closing `};` of `const CABLE_SPECS = {` (the whole id list and the whole specs object) with:

```js
import { CABLE_IDS } from '../sections.js';

export { CABLE_IDS };

export const CABLE_SPECS = {
  // "The idea": one cable per synth, straight to the computer. Stands for a USB-MIDI cable.
  midiDirect: {
    from: { actor: 'synth', socket: 'midiOut' },
    to: { actor: 'computer', socket: 'usb' },
    radius: 0.022,
    plugKind: 'usb',
    routeKind: 'direct',
    hasPlug: true,
  },
  midi2Direct: {
    from: { actor: 'synth2', socket: 'midiOut' },
    to: { actor: 'computer', socket: 'ctrlIn2' },
    radius: 0.022,
    plugKind: 'usb',
    routeKind: 'direct',
    hasPlug: true,
  },
  usb: {
    from: { actor: 'interface', socket: 'usb' },
    to: { actor: 'computer', socket: 'usb' },
    radius: 0.02,
    plugKind: 'usb',
    routeKind: 'usb',
    hasPlug: true,
  },
  dinOutToIn: {
    from: { actor: 'interface', socket: 'dinOut' },
    to: { actor: 'synth', socket: 'midiIn' },
    radius: 0.022,
    plugKind: 'din',
    routeKind: 'dinOuter',
    hasPlug: true,
  },
  dinInToOut: {
    from: { actor: 'synth', socket: 'midiOut' },
    to: { actor: 'interface', socket: 'dinIn' },
    radius: 0.022,
    plugKind: 'din',
    routeKind: 'dinInner',
    hasPlug: true,
  },
  din2OutToIn: {
    from: { actor: 'interface', socket: 'din2Out' },
    to: { actor: 'synth2', socket: 'midiIn' },
    radius: 0.022,
    plugKind: 'din',
    routeKind: 'din2Inner',
    hasPlug: true,
  },
  din2InToOut: {
    from: { actor: 'synth2', socket: 'midiOut' },
    to: { actor: 'interface', socket: 'din2In' },
    radius: 0.022,
    plugKind: 'din',
    routeKind: 'din2Outer',
    hasPlug: true,
  },
  keys2Hub: {
    from: { actor: 'largeKeys2', socket: 'midiOut' },
    to: { actor: 'computer', socket: 'ctrlIn2' },
    radius: 0.018,
    plugKind: 'usb',
    routeKind: 'keysRight',
    hasPlug: true,
  },
  audioDirect: {
    from: { actor: 'synth', socket: 'audioOut' },
    to: { actor: 'audio', socket: 'audioIn' },
    radius: 0.018,
    plugKind: 'trs',
    routeKind: 'audio',
    hasPlug: true,
  },
  dawVirtual: {
    from: { actor: 'computer', socket: 'virtualPort' },
    to: { actor: 'workstation', socket: 'audioLink' },
    radius: 0.016,
    plugKind: 'none',
    routeKind: 'daw',
    hasPlug: false,
  },
};
```

Move the new `import { CABLE_IDS } from '../sections.js';` line up to sit directly under the existing `from './materials.js';` import so all imports are together.

- [ ] **Step 4: Add the direct route and drop the two unused routes**

Still in `cables.js`, inside `buildRoutePoints`:

Delete the whole `} else if (kind === 'keysLeft') { ... }` branch and the whole `} else if (kind === 'audio2') { ... }` branch.

Then replace the opening of the function:

```js
function buildRoutePoints(kind, pA, nA, pB, nB) {
  const pts = [];

  if (kind === 'dinOuter') {
```

with:

```js
function buildRoutePoints(kind, pA, nA, pB, nB) {
  const pts = [];

  if (kind === 'direct') {
    // Leaves the synth's rear, runs low across the desk, and arrives square-on to the port.
    const leave = pA.clone().addScaledVector(nA, 0.26);
    const approach = pB.clone().addScaledVector(nB, 0.3);
    pts.push(
      pA.clone(),
      leave,
      new Vector3((leave.x + approach.x) * 0.5, 0.06, leave.z + (approach.z - leave.z) * 0.35),
      new Vector3(approach.x, 0.06, approach.z + (leave.z - approach.z) * 0.3),
      approach,
      pB.clone()
    );
  } else if (kind === 'dinOuter') {
```

In `rebuildIfMoved`, replace the `tubularSegs` expression:

```js
    const tubularSegs =
      entry.spec.routeKind === 'dinOuter' ||
      entry.spec.routeKind === 'dinInner' ||
      entry.spec.routeKind === 'din2Outer' ||
      entry.spec.routeKind === 'din2Inner' ||
      entry.spec.routeKind === 'keysLeft' ||
      entry.spec.routeKind === 'keysRight'
        ? 56
        : 40;
```

with:

```js
    const tubularSegs =
      entry.spec.routeKind === 'direct' ||
      entry.spec.routeKind === 'dinOuter' ||
      entry.spec.routeKind === 'dinInner' ||
      entry.spec.routeKind === 'din2Outer' ||
      entry.spec.routeKind === 'din2Inner' ||
      entry.spec.routeKind === 'keysRight'
        ? 56
        : 40;
```

- [ ] **Step 5: Update the engine's cable flags**

In `site/src/setup/webgl/createSetupEngine.js`, inside `syncSceneFromState`, replace this part of `actorStateFlags`:

```js
      dinInToOutActive:
        cableTweens.dinInToOut.opacity > 0.25 && cableTweens.dinInToOut.progress > 0.2,
      synth2DinOutToInActive:
        cableTweens.din2OutToIn.opacity > 0.25 && cableTweens.din2OutToIn.progress > 0.2,
      synth2DinInToOutActive:
        cableTweens.din2InToOut.opacity > 0.25 && cableTweens.din2InToOut.progress > 0.2,
      audioActive:
        cableTweens.audioDirect.opacity > 0.55 && cableTweens.audioDirect.progress > 0.2,
      synth2AudioActive:
        cableTweens.audio2Direct.opacity > 0.55 && cableTweens.audio2Direct.progress > 0.2,
```

with:

```js
      dinInToOutActive:
        (cableTweens.dinInToOut.opacity > 0.25 && cableTweens.dinInToOut.progress > 0.2) ||
        (cableTweens.midiDirect.opacity > 0.25 && cableTweens.midiDirect.progress > 0.2),
      synth2DinOutToInActive:
        cableTweens.din2OutToIn.opacity > 0.25 && cableTweens.din2OutToIn.progress > 0.2,
      synth2DinInToOutActive:
        (cableTweens.din2InToOut.opacity > 0.25 && cableTweens.din2InToOut.progress > 0.2) ||
        (cableTweens.midi2Direct.opacity > 0.25 && cableTweens.midi2Direct.progress > 0.2),
      audioActive:
        cableTweens.audioDirect.opacity > 0.55 && cableTweens.audioDirect.progress > 0.2,
      synth2AudioActive: false,
```

- [ ] **Step 6: Run the tests and confirm they pass**

Run from `site/`: `npx vitest run src/setup`
Expected: PASS, 2 files (`sections.test.js` 11 tests, `cables.test.js` 4 tests).

- [ ] **Step 7: Commit**

```bash
git add site/src/setup/webgl/cables.js site/src/setup/webgl/createSetupEngine.js site/src/setup/webgl/__tests__/cables.test.js
git commit -m "feat(site): add direct synth cables and thin all /setup/ cables"
```

---

### Task 4: Actors (two-line LCD on synths, panel on screens, drop unused gear)

**Files:**
- Modify: `site/src/setup/webgl/actors.js`
- Modify: `site/src/setup/webgl/createSetupEngine.js`
- Test: `site/src/setup/webgl/__tests__/readouts.test.js` (create)

- [ ] **Step 1: Write the failing test**

Create `site/src/setup/webgl/__tests__/readouts.test.js`:

```js
import { describe, expect, it } from 'vitest';
import { ACTOR_IDS as SECTION_ACTOR_IDS } from '../../sections.js';
import { ACTOR_IDS, createCharLcdReadout, createPanelReadout } from '../actors.js';

const cellsInRow = (readout, row) =>
  readout.group.children.filter((child) => child.userData.lcdRow === row);
const litInRow = (readout, row) => cellsInRow(readout, row).filter((cell) => cell.visible).length;

// The synced value follows sin(time * 2.1): highest near t = 0.748, lowest near t = 2.244.
const T_HIGH = Math.PI / 4.2;
const T_LOW = (3 * Math.PI) / 4.2;

describe('synth and screen readouts', () => {
  it('uses the one actor id list from sections.js', () => {
    expect(ACTOR_IDS).toBe(SECTION_ACTOR_IDS);
  });

  it('builds a two-row character LCD', () => {
    const lcd = createCharLcdReadout(0.74, 0.22, { tone: 'accent', cols: 12 });
    expect(cellsInRow(lcd, 0)).toHaveLength(12);
    expect(cellsInRow(lcd, 1)).toHaveLength(12);
  });

  it('keeps the name row fixed and moves the value row while syncing', () => {
    const lcd = createCharLcdReadout(0.74, 0.22, { tone: 'accent', cols: 12 });

    lcd.update(T_HIGH, { active: true, syncing: true });
    const nameHigh = litInRow(lcd, 0);
    const valueHigh = litInRow(lcd, 1);

    lcd.update(T_LOW, { active: true, syncing: true });
    const nameLow = litInRow(lcd, 0);
    const valueLow = litInRow(lcd, 1);

    expect(nameHigh).toBe(nameLow);
    expect(nameHigh).toBeGreaterThan(0);
    expect(valueHigh).toBeGreaterThan(valueLow);
    expect(valueLow).toBeGreaterThanOrEqual(1);
  });

  it('holds a steady value when not syncing', () => {
    const lcd = createCharLcdReadout(0.74, 0.22, { tone: 'cyan', cols: 12 });
    lcd.update(T_HIGH, { active: true, syncing: false });
    const a = litInRow(lcd, 1);
    lcd.update(T_LOW, { active: true, syncing: false });
    expect(litInRow(lcd, 1)).toBe(a);
  });

  it('builds a panel with a header and the requested number of knobs', () => {
    const panel = createPanelReadout(1.34, 0.76, { tone: 'accent', knobs: 6 });
    const knobs = panel.group.children.filter((child) => child.userData.panelKnob);
    const headers = panel.group.children.filter((child) => child.userData.panelHeader);
    expect(knobs).toHaveLength(6);
    expect(headers).toHaveLength(1);
    expect(() => panel.update(T_HIGH, { active: true, syncing: true })).not.toThrow();
  });
});
```

- [ ] **Step 2: Run it and confirm it fails**

Run from `site/`: `npx vitest run src/setup/webgl/__tests__/readouts.test.js`
Expected: FAIL. `createCharLcdReadout` is not exported from `actors.js`.

- [ ] **Step 3: Share the actor id list**

In `site/src/setup/webgl/actors.js`, replace:

```js
export const ACTOR_IDS = Object.freeze([
  'synth',
  'synth2',
  'largeKeys1',
  'largeKeys2',
  'interface',
  'computer',
  'tablet',
  'audio',
  'workstation',
]);
```

with:

```js
import { ACTOR_IDS } from '../sections.js';

export { ACTOR_IDS };
```

Move the `import { ACTOR_IDS } from '../sections.js';` line up to sit directly under the existing `from './materials.js';` import.

- [ ] **Step 4: Add the two new readouts**

Still in `actors.js`, find the comment banner that begins the synth section:

```js
/* -------------------------------------------------------------------------- */
/*                                1. SYNTH                                    */
/* -------------------------------------------------------------------------- */
```

Insert this immediately above that banner (after the closing `}` of `createEnvelopeModReadout`):

```js
/**
 * Flat fill for marks drawn on a screen face. Ordinary flat fills are pushed away from the
 * camera (positive polygon offset), which hides them on a tilted surface such as the tablet.
 * These are pulled toward the camera instead, the same way the screen glass itself is.
 */
function createScreenMarkMaterial(hex, options = {}) {
  return createFlatFillMaterial(hex, {
    depthWrite: false,
    polygonOffset: true,
    polygonOffsetFactor: -2,
    polygonOffsetUnits: -2,
    ...options,
  });
}

/**
 * The synth's own built-in display: a backlit two-row character LCD. Row 0 is a fixed
 * parameter name, row 1 is a value that changes while the knob turns. At this scale the
 * characters are blocks, which is the point: it is the "before" the big screen replaces.
 */
export function createCharLcdReadout(
  width,
  height,
  { zOffset = 0.004, tone = 'accent', cols = 12 } = {}
) {
  const group = new Group();
  const lit = tone === 'cyan' ? PALETTE.cyan : PALETTE.accent;

  const backMat = createScreenMarkMaterial(lit);
  const back = new Mesh(new PlaneGeometry(width, height), backMat);
  back.position.z = zOffset;
  back.renderOrder = 4;
  group.add(back);

  const cellPitch = (width * 0.9) / cols;
  const cellGeo = new PlaneGeometry(cellPitch * 0.72, height * 0.3);
  const rows = [[], []];
  for (let row = 0; row < 2; row++) {
    for (let col = 0; col < cols; col++) {
      const cell = new Mesh(cellGeo, createScreenMarkMaterial(PALETTE.oled));
      cell.position.set(
        -width * 0.45 + cellPitch * (col + 0.5),
        (row === 0 ? 1 : -1) * height * 0.2,
        zOffset + 0.002
      );
      cell.renderOrder = 5;
      cell.userData.lcdRow = row;
      group.add(cell);
      rows[row].push(cell);
    }
  }

  // Fixed "name" pattern for row 0: two words with a gap, like "CUTOFF FRQ".
  const NAME = [1, 1, 1, 1, 1, 1, 0, 1, 1, 1, 0, 0];

  const update = (time, { active = true, syncing = false } = {}) => {
    backMat.color.set(active ? lit : PALETTE.oledBorder);
    const level = syncing ? 0.56 + Math.sin(time * 2.1) * 0.19 : 0.62;
    const valueCells = Math.max(1, Math.min(cols, Math.round(level * (cols - 2))));
    for (let col = 0; col < cols; col++) {
      rows[0][col].visible = Boolean(NAME[col % NAME.length]);
      rows[1][col].visible = col < valueCells;
    }
  };

  update(0, { active: false, syncing: false });
  return { group, update };
}

/**
 * The big screen's view of one synth: a header bar in the pair colour, the live curve, and
 * a row of knobs. Knob 0 mirrors the hardware knob that is being turned.
 */
export function createPanelReadout(
  width,
  height,
  { zOffset = 0.006, tone = 'accent', knobs = 6 } = {}
) {
  const group = new Group();
  const lit = tone === 'cyan' ? PALETTE.oledCyan : PALETTE.accent;

  const headerMat = createScreenMarkMaterial(lit);
  const header = new Mesh(new PlaneGeometry(width, height * 0.09), headerMat);
  header.position.set(0, height * 0.455, zOffset);
  header.renderOrder = 5;
  header.userData.panelHeader = true;
  group.add(header);

  const curve =
    tone === 'cyan'
      ? createEnvelopeModReadout(width * 0.92, height * 0.5, { zOffset })
      : createFilterCurveReadout(width * 0.92, height * 0.5, { zOffset });
  curve.group.position.y = height * 0.1;
  group.add(curve.group);

  const radius = Math.min(height * 0.085, (width / knobs) * 0.3);
  const knobParts = [];
  for (let i = 0; i < knobs; i++) {
    const ringMat = createScreenMarkMaterial(PALETTE.oledMuted, { side: DoubleSide });
    const tickMat = createScreenMarkMaterial(PALETTE.oledMuted);

    const knob = new Group();
    knob.position.set(
      -width * 0.42 + (width * 0.84 * (i + 0.5)) / knobs,
      -height * 0.36,
      zOffset + 0.001
    );
    knob.userData.panelKnob = true;

    const ring = new Mesh(new RingGeometry(radius * 0.72, radius, 20), ringMat);
    ring.renderOrder = 5;
    knob.add(ring);

    const tick = new Mesh(new PlaneGeometry(radius * 0.18, radius * 0.7), tickMat);
    tick.position.set(0, radius * 0.35, 0.001);
    tick.renderOrder = 6;
    knob.add(tick);

    group.add(knob);
    knobParts.push({ knob, ringMat, tickMat });
  }

  const update = (time, { active = true, syncing = false } = {}) => {
    curve.update(time, { active, syncing });
    headerMat.color.set(active ? lit : PALETTE.oledBorder);
    for (let i = 0; i < knobParts.length; i++) {
      const turning = i === 0 && syncing;
      const color = turning ? lit : active ? PALETTE.oledInk : PALETTE.oledMuted;
      knobParts[i].ringMat.color.set(color);
      knobParts[i].tickMat.color.set(color);
      knobParts[i].knob.rotation.z = turning ? -Math.sin(time * 2.1) * 0.95 : 0.35;
    }
  };

  update(0, { active: false, syncing: false });
  return { group, update };
}

```

- [ ] **Step 5: Put the LCD on all three synth bodies**

`buildSynthActor` builds three body variants, each with an `oledReadout`. Replace each of the three constructions. The surrounding lines (position, rotation, `add`) stay as they are.

Groovebox body. Replace:

```js
    const oledReadout = isSecondary
      ? createEnvelopeModReadout(0.82, 0.28, { zOffset: 0.005 })
      : createFilterCurveReadout(0.82, 0.28, { zOffset: 0.005 });
```

with:

```js
    const oledReadout = createCharLcdReadout(0.82, 0.28, {
      zOffset: 0.005,
      tone: isSecondary ? 'cyan' : 'accent',
    });
```

Rack body. Replace:

```js
    const oledReadout = isSecondary
      ? createEnvelopeModReadout(0.74, 0.18, { zOffset: 0.004 })
      : createFilterCurveReadout(0.74, 0.18, { zOffset: 0.004 });
```

with:

```js
    const oledReadout = createCharLcdReadout(0.74, 0.18, {
      zOffset: 0.004,
      tone: isSecondary ? 'cyan' : 'accent',
    });
```

Keyboard body. Replace:

```js
    const oledReadout = isSecondary
      ? createEnvelopeModReadout(0.74, 0.22, { zOffset: 0.005 })
      : createFilterCurveReadout(0.74, 0.22, { zOffset: 0.005 });
```

with:

```js
    const oledReadout = createCharLcdReadout(0.74, 0.22, {
      zOffset: 0.005,
      tone: isSecondary ? 'cyan' : 'accent',
    });
```

- [ ] **Step 6: Put the panel on the laptop**

In `buildComputerActor`, replace:

```js
  // Minimal PatchScreen UI header bar + readout curve
  const headerBar = new Mesh(
    new PlaneGeometry(1.36, 0.07),
    createFlatFillMaterial(PALETTE.oledBorder, { depthWrite: false })
  );
  headerBar.position.set(0, lidH - 0.16, 0.006);
  headerBar.renderOrder = 4;
  lidPivot.add(headerBar);

  const laptopReadout = createFilterCurveReadout(1.26, 0.56, { zOffset: 0.009 });
  laptopReadout.group.position.set(0, lidH / 2 - 0.06, 0.002);
  lidPivot.add(laptopReadout.group);
```

with:

```js
  // The keyboard synth's panel: header in its pair colour, live curve, six knobs like the hardware
  const laptopReadout = createPanelReadout(1.34, 0.76, {
    zOffset: 0.009,
    tone: 'accent',
    knobs: 6,
  });
  laptopReadout.group.position.set(0, lidH / 2 + 0.01, 0.002);
  lidPivot.add(laptopReadout.group);
```

- [ ] **Step 7: Put the panel on the tablet**

In `buildTabletActor`, replace:

```js
  const tabletReadout = createEnvelopeModReadout(W - 0.24, D - 0.3, { zOffset: 0.006 });
  tabletReadout.group.rotation.x = -Math.PI / 2;
  tabletReadout.group.position.set(0, T / 2 + 0.005, 0.04);
  slabPivot.add(tabletReadout.group);
```

with:

```js
  // The rack synth's panel: header in its pair colour, live envelope, four knobs
  const tabletReadout = createPanelReadout(W - 0.24, D - 0.24, {
    zOffset: 0.006,
    tone: 'cyan',
    knobs: 4,
  });
  tabletReadout.group.rotation.x = -Math.PI / 2;
  tabletReadout.group.position.set(0, T / 2 + 0.005, 0);
  slabPivot.add(tabletReadout.group);
```

The tablet's screen must not depend on the Wi-Fi arcs being drawn, because at "The idea" they are hidden. In the same function replace:

```js
      const active = Boolean(state.screenActive || state.wifiActive);
      const syncing = Boolean(state.synth2KnobSyncActive || state.wifiActive);
```

with:

```js
      const active = Boolean(state.screenActive);
      const syncing = Boolean(state.synth2KnobSyncActive);
```

- [ ] **Step 8: Remove the drum pad and the unused second controller**

In `buildMasterKeyboardActor`, delete every line from the comment

```js
  // ---- Variant B: 4x4 MIDI Drum Pad Controller ----
```

down to and including

```js
  drumpadGroup.visible = false;
  root.add(drumpadGroup);
```

Then replace everything from `let variant = 'keyboard';` to the end of that function (its final `}`) with:

```js
  let currentOpacity = 1;

  return {
    id,
    root,
    sockets,
    setOpacity(op) {
      currentOpacity = op;
      applyActorOpacity(root, op);
    },
    getOpacity: () => currentOpacity,
    update(time, state) {
      // A ghost: graphite only, never a pair colour.
      const active = Boolean(isRight ? state.keys2Active : state.keys1Active);
      const col = active ? PALETTE.ink : PALETTE.inkSecondary;
      kbActiveLedMat.color.set(col);
      kbWheelDotMat.color.set(col);
    },
  };
}
```

In `createActors`, delete this line:

```js
    largeKeys1: buildMasterKeyboardActor(sharedUniforms, { id: 'largeKeys1', side: -1 }),
```

- [ ] **Step 9: Remove the engine's `largeKeys1` branch**

In `site/src/setup/webgl/createSetupEngine.js`, inside `setPose`, delete:

```js
      if (id === 'largeKeys1' && actors.largeKeys1?.setVariant) {
        actors.largeKeys1.setVariant(target.variant || 'keyboard');
      }
```

- [ ] **Step 10: Run the tests and lint**

Run from `site/`: `npx vitest run src/setup`
Expected: PASS, 3 files (`sections` 11, `cables` 4, `readouts` 5).

Run from `site/`: `npx eslint src/setup`
Expected: no errors. If ESLint reports an unused variable left behind by the drum-pad deletion (for example a constant only the drum pad used), delete that declaration and re-run.

- [ ] **Step 11: Commit**

```bash
git add site/src/setup/webgl/actors.js site/src/setup/webgl/createSetupEngine.js site/src/setup/webgl/__tests__/readouts.test.js
git commit -m "feat(site): show a two-line LCD on synths and a full panel on their screens"
```

---

### Task 5: Static SVG fallback for the nine cells

**Files:**
- Modify: `site/src/setup/SetupStaticFallback.jsx` (replace whole file)
- Test: `site/src/setup/__tests__/SetupStaticFallback.test.jsx` (create)

- [ ] **Step 1: Write the failing test**

Create `site/src/setup/__tests__/SetupStaticFallback.test.jsx`:

```jsx
import { describe, expect, it } from 'vitest';
import { renderToStaticMarkup } from 'react-dom/server';
import { DETAIL_LEVELS, LABELS, SECTIONS } from '../sections.js';
import { SetupStaticFallback } from '../SetupStaticFallback.jsx';

const render = (sectionId, detailLevel) =>
  renderToStaticMarkup(<SetupStaticFallback sectionId={sectionId} detailLevel={detailLevel} />);

describe('SetupStaticFallback', () => {
  it('renders every scenario × detail cell and tags it', () => {
    for (const section of SECTIONS) {
      for (const level of DETAIL_LEVELS) {
        const html = render(section.id, level.id);
        expect(html).toContain(`data-cell="${section.id}:${level.id}"`);
        expect(html).toContain(LABELS.screenA);
      }
    }
  });

  it('shows the built-in display callout only with one synth', () => {
    expect(render('one-synth', 'idea')).toContain(LABELS.lcd);
    expect(render('two-synths', 'idea')).not.toContain(LABELS.lcd);
    expect(render('with-daw', 'idea')).not.toContain(LABELS.lcd);
  });

  it('adds the second pair from two synths onward', () => {
    expect(render('one-synth', 'studio')).not.toContain(LABELS.screenB);
    expect(render('two-synths', 'idea')).toContain(LABELS.screenB);
    expect(render('with-daw', 'idea')).toContain(LABELS.screenB);
  });

  it('shows the DAW only in the DAW scenario, and its link only above the idea level', () => {
    expect(render('two-synths', 'studio')).not.toContain(LABELS.daw);
    expect(render('with-daw', 'idea')).toContain(LABELS.daw);
    expect(render('with-daw', 'idea')).not.toContain('data-part="daw-link"');
    expect(render('with-daw', 'connect')).toContain('data-part="daw-link"');
  });

  it('reveals wiring at connect and studio context at studio', () => {
    for (const section of SECTIONS) {
      expect(render(section.id, 'idea')).not.toContain(LABELS.iface);
      expect(render(section.id, 'idea')).toContain('data-part="direct-cable"');
      expect(render(section.id, 'connect')).toContain(LABELS.iface);
      expect(render(section.id, 'connect')).not.toContain('data-part="direct-cable"');
      expect(render(section.id, 'connect')).not.toContain(LABELS.audio);
      expect(render(section.id, 'studio')).toContain(LABELS.audio);
    }
    expect(render('one-synth', 'connect')).not.toContain('data-part="wifi"');
    expect(render('two-synths', 'idea')).not.toContain('data-part="wifi"');
    expect(render('two-synths', 'connect')).toContain('data-part="wifi"');
    expect(render('one-synth', 'studio')).not.toContain('data-part="controller"');
    expect(render('two-synths', 'studio')).toContain('data-part="controller"');
  });

  it('never uses the retired plumbing words', () => {
    for (const section of SECTIONS) {
      for (const level of DETAIL_LEVELS) {
        const html = render(section.id, level.id);
        for (const term of ['Hub', 'Aux', 'Main Synth', '1:1', '2D', '3D']) {
          expect(new RegExp(`\\b${term}\\b`).test(html), `${term} in ${section.id}:${level.id}`).toBe(
            false,
          );
        }
      }
    }
  });
});
```

- [ ] **Step 2: Run it and confirm it fails**

Run from `site/`: `npx vitest run src/setup/__tests__/SetupStaticFallback.test.jsx`
Expected: FAIL. The current fallback has no `data-cell` attribute and still prints "Main Synth · MIDI Hub".

- [ ] **Step 3: Replace the fallback**

Replace the entire contents of `site/src/setup/SetupStaticFallback.jsx` with:

```jsx
import { LABELS, normalizeDetailLevel } from './sections';

const INK = '#1E2228';
const HAIR = '#737B87';
const RAISE = '#C6CCD4';
const CANVAS = '#D2D7DE';
const ACCENT = '#D94E28';
const CYAN = '#1496B8';
const OLED_CYAN = '#29B6D8';
const OLED = '#0C0F13';
const OLED_INK = '#EEF2F6';
const MONO = 'ui-monospace, monospace';

const ARIA = {
  'one-synth': 'A classic keyboard synth with its own full screen on a laptop',
  'two-synths': 'Two synths, each with its own screen: one on a laptop, one on a cable-free iPad',
  'with-daw': 'Two synths with their own screens, beside an optional DAW',
};

function Label({ x, y, color = INK, anchor = 'middle', children }) {
  return (
    <text
      x={x}
      y={y}
      textAnchor={anchor}
      fontFamily={MONO}
      fontSize="9"
      fontWeight="700"
      letterSpacing="0.04em"
      fill={color}
    >
      {children}
    </text>
  );
}

function SynthKeysStrip({ x, y, w, h, keysCount = 12 }) {
  const kw = w / keysCount;
  return (
    <g>
      <rect x={x} y={y} width={w} height={h} rx="1.5" fill={CANVAS} stroke={INK} strokeWidth="1.2" />
      {Array.from({ length: keysCount - 1 }).map((_, i) => (
        <line
          key={`wk-${i}`}
          x1={x + kw * (i + 1)}
          y1={y}
          x2={x + kw * (i + 1)}
          y2={y + h}
          stroke={INK}
          strokeWidth="0.7"
        />
      ))}
      {Array.from({ length: keysCount - 1 }).map((_, i) => {
        const mod = i % 7;
        if (mod === 2 || mod === 6) return null;
        return (
          <rect
            key={`bk-${i}`}
            x={x + kw * (i + 0.68)}
            y={y}
            width={kw * 0.62}
            height={h * 0.56}
            rx="0.8"
            fill={INK}
          />
        );
      })}
    </g>
  );
}

/** The synth's own built-in display: a backlit strip with two rows of character blocks. */
function CharLcd({ x, y, w, h, color }) {
  const cols = 10;
  const pitch = (w - 6) / cols;
  const name = [1, 1, 1, 1, 1, 0, 1, 1, 1, 0];
  return (
    <g>
      <rect x={x} y={y} width={w} height={h} rx="2" fill={color} stroke={INK} strokeWidth="1" />
      {Array.from({ length: cols }).map((_, i) =>
        name[i] ? (
          <rect key={`n-${i}`} x={x + 3 + pitch * i} y={y + 3} width={pitch * 0.72} height={h * 0.3} fill={OLED} />
        ) : null,
      )}
      {Array.from({ length: 6 }).map((_, i) => (
        <rect key={`v-${i}`} x={x + 3 + pitch * i} y={y + h * 0.56} width={pitch * 0.72} height={h * 0.3} fill={OLED} />
      ))}
    </g>
  );
}

function SynthBox({ x, y, w, h, formFactor, color }) {
  return (
    <g transform={`translate(${x}, ${y})`}>
      {formFactor === 'rack' && (
        <>
          <rect x="-8" y="6" width="8" height={h - 12} rx="1.5" fill={RAISE} stroke={INK} strokeWidth="1.4" />
          <rect x={w} y="6" width="8" height={h - 12} rx="1.5" fill={RAISE} stroke={INK} strokeWidth="1.4" />
        </>
      )}
      <rect x="0" y="0" width={w} height={h} rx="5" fill={RAISE} stroke={INK} strokeWidth="1.9" />
      <CharLcd x={12} y={9} w={Math.min(72, w * 0.42)} h={20} color={color} />
      <circle cx={w - 22} cy="19" r="7.5" fill={CANVAS} stroke={INK} strokeWidth="1.5" />
      <line x1={w - 22} y1="19" x2={w - 17} y2="14" stroke={color} strokeWidth="1.6" strokeLinecap="round" />
      {formFactor === 'keyboard' ? (
        <SynthKeysStrip x={10} y={h - 28} w={w - 20} h={21} keysCount={14} />
      ) : (
        [0, 1, 2, 3].map((i) => (
          <rect
            key={i}
            x={12 + i * ((w - 30) / 4)}
            y={h - 21}
            width="16"
            height="12"
            rx="1.5"
            fill={CANVAS}
            stroke={INK}
            strokeWidth="1.2"
          />
        ))
      )}
    </g>
  );
}

function KnobRow({ x, y, w, count, color }) {
  return (
    <g>
      {Array.from({ length: count }).map((_, i) => (
        <circle
          key={i}
          cx={x + (w * (i + 0.5)) / count}
          cy={y}
          r="3.4"
          fill="none"
          stroke={i === 0 ? color : OLED_INK}
          strokeWidth="1.3"
        />
      ))}
    </g>
  );
}

/** The keyboard synth's screen: header in its pair colour, filter curve, six knobs. */
function LaptopScreen({ x, y, w = 160, h = 92 }) {
  const sw = w - 32;
  const sh = h - 30;
  return (
    <g transform={`translate(${x}, ${y})`}>
      <rect x="8" y="0" width={w - 16} height={h - 14} rx="5" fill={RAISE} stroke={INK} strokeWidth="1.9" />
      <rect x="16" y="8" width={sw} height={sh} rx="2" fill={OLED} stroke={INK} strokeWidth="1" />
      <rect x="16" y="8" width={sw} height="6" fill={ACCENT} />
      <path
        d={`M 24 ${8 + sh * 0.62} L ${16 + sw * 0.42} ${8 + sh * 0.62} Q ${16 + sw * 0.56} ${8 + sh * 0.18}, ${16 + sw * 0.66} ${8 + sh * 0.5} L ${w - 24} ${8 + sh * 0.7}`}
        fill="none"
        stroke={ACCENT}
        strokeWidth="2"
      />
      <KnobRow x={22} y={8 + sh - 8} w={sw - 12} count={6} color={ACCENT} />
      <path d={`M 0 ${h - 14} L ${w} ${h - 14} L ${w - 10} ${h} L 10 ${h} Z`} fill={RAISE} stroke={INK} strokeWidth="1.8" />
    </g>
  );
}

/** The rack synth's screen. HARD RULE: nothing ever touches the tablet on any edge. */
function WirelessTablet({ x, y, w = 136, h = 84 }) {
  const sw = w - 14;
  const sh = h - 14;
  return (
    <g transform={`translate(${x}, ${y})`}>
      <rect x="0" y="0" width={w} height={h} rx="7" fill={RAISE} stroke={INK} strokeWidth="1.9" />
      <rect x="7" y="7" width={sw} height={sh} rx="3" fill={OLED} stroke={INK} strokeWidth="1" />
      <rect x="7" y="7" width={sw} height="6" fill={OLED_CYAN} />
      <path
        d={`M 16 ${7 + sh * 0.68} L ${7 + sw * 0.2} ${7 + sh * 0.26} L ${7 + sw * 0.38} ${7 + sh * 0.46} L ${7 + sw * 0.7} ${7 + sh * 0.46} L ${w - 16} ${7 + sh * 0.68}`}
        fill="none"
        stroke={OLED_CYAN}
        strokeWidth="2"
        strokeLinecap="round"
        strokeLinejoin="round"
      />
      <KnobRow x={14} y={7 + sh - 8} w={sw - 14} count={4} color={OLED_CYAN} />
    </g>
  );
}

function WifiLink({ x1, y1, x2, y2 }) {
  const mx = (x1 + x2) / 2;
  const my = (y1 + y2) / 2;
  return (
    <g data-part="wifi">
      <line x1={x1} y1={y1} x2={x2} y2={y2} stroke={CYAN} strokeWidth="1.6" strokeDasharray="5 4" />
      {[10, 18, 26].map((r) => (
        <path
          key={r}
          d={`M ${mx - r * 0.45} ${my - r * 0.45} A ${r * 0.64} ${r * 0.64} 0 0 1 ${mx + r * 0.45} ${my - r * 0.45}`}
          fill="none"
          stroke={CYAN}
          strokeWidth="1.5"
          strokeLinecap="round"
        />
      ))}
    </g>
  );
}

function InterfaceBox({ x, y, w, h }) {
  return (
    <g data-part="interface">
      <rect x={x} y={y} width={w} height={h} rx="4" fill={RAISE} stroke={INK} strokeWidth="1.8" />
      <text x={x + w / 2} y={y + h / 2 + 3} textAnchor="middle" fontFamily={MONO} fontSize="9" fontWeight="700" fill={INK}>
        MIDI
      </text>
      <Label x={x + w / 2} y={y - 8} color={HAIR}>
        {LABELS.iface}
      </Label>
    </g>
  );
}

/** Ghost: speakers, with audio going straight from the synth. */
function Speakers({ x, y, fromX, fromY }) {
  return (
    <g data-part="speakers" opacity="0.5">
      <path d={`M ${fromX} ${fromY} L ${x + 70} ${y + 8}`} stroke={HAIR} strokeWidth="1.5" strokeDasharray="4 4" />
      <rect x={x} y={y} width="96" height="56" rx="4" fill={RAISE} stroke={INK} strokeWidth="1.5" />
      <circle cx={x + 28} cy={y + 28} r="12" fill={CANVAS} stroke={INK} strokeWidth="1.3" />
      <circle cx={x + 68} cy={y + 28} r="12" fill={CANVAS} stroke={INK} strokeWidth="1.3" />
      <Label x={x + 48} y={y + 70} color={INK}>
        {LABELS.audio}
      </Label>
    </g>
  );
}

/** Ghost: one fixed controller keyboard in front of the rack synth. Unlabelled. */
function ControllerKeys({ x, y, w, h }) {
  return (
    <g data-part="controller" opacity="0.5">
      <path d={`M ${x} ${y + h / 2} L ${x - 72} ${y + h / 2} L ${x - 72} ${y - 88}`} fill="none" stroke={HAIR} strokeWidth="1.5" />
      <rect x={x} y={y} width={w} height={h} rx="4" fill={RAISE} stroke={INK} strokeWidth="1.8" />
      <rect x={x + 9} y={y + 7} width={w - 18} height="8" rx="1.5" fill={CANVAS} stroke={HAIR} strokeWidth="1" />
      <SynthKeysStrip x={x + 9} y={y + 20} w={w - 18} h={h - 26} keysCount={14} />
    </g>
  );
}

/** Ghost: the DAW. Not wired to anything unless the wiring is being shown. */
function Daw({ linked }) {
  return (
    <g>
      <g opacity="0.5">
        <rect x="24" y="72" width="98" height="62" rx="4" fill={RAISE} stroke={INK} strokeWidth="1.6" />
        <rect x="34" y="84" width="78" height="7" rx="1.5" fill={CANVAS} stroke={HAIR} strokeWidth="1" />
        <rect x="34" y="98" width="54" height="7" rx="1.5" fill={HAIR} />
        <rect x="46" y="112" width="66" height="7" rx="1.5" fill={CANVAS} stroke={HAIR} strokeWidth="1" />
        <Label x={73} y={150} color={INK}>
          {LABELS.daw}
        </Label>
      </g>
      {linked && (
        <line
          data-part="daw-link"
          x1="122"
          y1="104"
          x2="152"
          y2="104"
          stroke={HAIR}
          strokeWidth="1.8"
          strokeDasharray="5 4"
          opacity="0.5"
        />
      )}
    </g>
  );
}

function OneSynth({ wiring, studio }) {
  return (
    <g>
      {studio && <Speakers x={40} y={300} fromX={194} fromY={290} />}

      <LaptopScreen x={200} y={66} w={184} h={104} />
      <Label x={292} y={50} color={ACCENT}>
        {LABELS.screenA}
      </Label>

      {!wiring && <path data-part="direct-cable" d="M 292 226 L 292 170" stroke={INK} strokeWidth="2" />}
      {wiring && (
        <>
          <InterfaceBox x={446} y={166} w={112} h={54} />
          <path d="M 384 126 L 446 192" stroke={INK} strokeWidth="2" />
          <path d="M 390 258 C 446 258, 496 258, 496 220" fill="none" stroke={INK} strokeWidth="2" />
        </>
      )}

      <SynthBox x={194} y={226} w={196} h={84} formFactor="keyboard" color={ACCENT} />
      <line x1="186" y1="245" x2="204" y2="245" stroke={HAIR} strokeWidth="1" />
      <Label x={182} y={248} color={INK} anchor="end">
        {LABELS.lcd}
      </Label>
    </g>
  );
}

/** Shared by `two-synths` and `with-daw`: the two pairs sit in the same place in both. */
function TwoSynths({ withDaw, wiring, studio }) {
  return (
    <g transform={withDaw ? undefined : 'translate(-40 0)'}>
      {withDaw && <Daw linked={wiring} />}
      {studio && <Speakers x={40} y={312} fromX={150} fromY={282} />}

      <LaptopScreen x={148} y={54} w={156} h={94} />
      <Label x={226} y={40} color={ACCENT}>
        {LABELS.screenA}
      </Label>
      <WirelessTablet x={442} y={44} w={152} h={86} />
      <Label x={518} y={32} color={CYAN}>
        {LABELS.screenB}
      </Label>

      {!wiring && (
        <g data-part="direct-cable">
          <path d="M 200 206 L 200 148" stroke={INK} strokeWidth="2" />
          <path d="M 440 206 L 440 180 L 280 180 L 280 148" fill="none" stroke={INK} strokeWidth="2" />
        </g>
      )}
      {wiring && (
        <>
          <WifiLink x1={308} y1={98} x2={436} y2={90} />
          <InterfaceBox x={296} y={174} w={96} h={44} />
          <path d="M 330 174 L 300 148" stroke={INK} strokeWidth="2" />
          <path d="M 268 238 L 296 202" stroke={INK} strokeWidth="2" />
          <path d="M 416 238 L 392 202" stroke={INK} strokeWidth="2" />
        </>
      )}

      <SynthBox x={96} y={206} w={172} h={76} formFactor="keyboard" color={ACCENT} />
      <SynthBox x={416} y={206} w={172} h={74} formFactor="rack" color={CYAN} />

      {studio && <ControllerKeys x={416} y={306} w={172} h={62} />}
    </g>
  );
}

/**
 * Inline SVG version of the scenario × detail grid. Used for SSR prerendering,
 * prefers-reduced-motion, and when WebGL is unavailable.
 */
export function SetupStaticFallback({ sectionId = 'one-synth', detailLevel = 'idea', className = '' }) {
  const level = normalizeDetailLevel(detailLevel);
  const scenario = ARIA[sectionId] ? sectionId : 'one-synth';
  const wiring = level !== 'idea';
  const studio = level === 'studio';

  return (
    <div className={`relative w-full h-full flex items-center justify-center bg-canvas p-4 sm:p-6 overflow-hidden ${className}`}>
      <div aria-hidden="true" className="pointer-events-none absolute inset-3">
        <span className="absolute top-0 left-0 w-3 h-3 border-t border-l border-hairline-strong/60" />
        <span className="absolute top-0 right-0 w-3 h-3 border-t border-r border-hairline-strong/60" />
        <span className="absolute bottom-0 left-0 w-3 h-3 border-b border-l border-hairline-strong/60" />
        <span className="absolute bottom-0 right-0 w-3 h-3 border-b border-r border-hairline-strong/60" />
      </div>

      <div className="w-full h-full max-w-[680px] max-h-[460px] flex items-center justify-center">
        <svg
          viewBox="0 0 640 420"
          className="w-full h-full"
          role="img"
          aria-label={ARIA[scenario]}
          data-cell={`${scenario}:${level}`}
        >
          {scenario === 'one-synth' ? (
            <OneSynth wiring={wiring} studio={studio} />
          ) : (
            <TwoSynths withDaw={scenario === 'with-daw'} wiring={wiring} studio={studio} />
          )}
        </svg>
      </div>
    </div>
  );
}
```

- [ ] **Step 4: Run the tests and confirm they pass**

Run from `site/`: `npx vitest run src/setup/__tests__/SetupStaticFallback.test.jsx`
Expected: PASS, 6 tests.

- [ ] **Step 5: Commit**

```bash
git add site/src/setup/SetupStaticFallback.jsx site/src/setup/__tests__/SetupStaticFallback.test.jsx
git commit -m "feat(site): redraw the /setup/ static fallback for the nine cells"
```

---

### Task 6: Page controls, copy and orbit

**Files:**
- Modify: `site/src/setup/SetupGuide.jsx` (replace whole file)
- Modify: `site/src/setup/SetupCanvas.jsx`
- Test: `site/src/setup/__tests__/SetupGuide.test.jsx` (create)

- [ ] **Step 1: Write the failing test**

Create `site/src/setup/__tests__/SetupGuide.test.jsx`. It server-renders the page in Node, which is what the prerender step does, so the page renders the static fallback. The first line is required: the page imports GSAP's ScrollTrigger, which throws on import under jsdom because jsdom has no `matchMedia`.

```jsx
// @vitest-environment node
import { describe, expect, it } from 'vitest';
import { renderToStaticMarkup } from 'react-dom/server';
import { DETAIL_LEVELS, SECTIONS } from '../sections.js';
import { SetupGuide } from '../SetupGuide.jsx';

const html = renderToStaticMarkup(<SetupGuide />);

describe('SetupGuide (server render)', () => {
  it('leads with the dedicated-screen message', () => {
    expect(html).toContain('A dedicated screen');
    expect(html).toContain('for your classic synth.');
    expect(html).toContain('See it with one synth, with two, or alongside your DAW.');
  });

  it('prints all three scenario cards', () => {
    for (const section of SECTIONS) {
      expect(html).toContain(section.title);
      expect(html).toContain(section.description);
      expect(html).toContain(`id="scenario-${section.id}"`);
    }
  });

  it('offers exactly two controls: scenario and detail', () => {
    expect(html).toContain('aria-label="Studio scenarios"');
    expect(html).toContain('aria-label="Detail"');
    for (const level of DETAIL_LEVELS) {
      expect(html).toContain(`>${level.label}</button>`);
    }
    expect(html).not.toContain('aria-label="View mode"');
    expect(html).not.toContain('MIDI Keys');
    expect(html).not.toContain('Drum Pad');
    expect(html).not.toContain('Rear Ports');
  });

  it('starts on one synth at the idea level', () => {
    expect(html).toContain('data-cell="one-synth:idea"');
  });

  it('never uses the retired plumbing words', () => {
    for (const term of ['Hub', 'Aux', 'Main Synth', '1:1', 'Local Devices', 'Wireless UI']) {
      expect(new RegExp(`\\b${term}\\b`).test(html), term).toBe(false);
    }
  });
});
```

- [ ] **Step 2: Run it and confirm it fails**

Run from `site/`: `npx vitest run src/setup/__tests__/SetupGuide.test.jsx`
Expected: FAIL. The heading is still "Modern 1:1 screens" and there is no "Detail" control.

- [ ] **Step 3: Replace `SetupGuide.jsx`**

Replace the entire contents of `site/src/setup/SetupGuide.jsx` with:

```jsx
import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { DEFAULT_DETAIL_LEVEL, DETAIL_LEVELS, SECTIONS } from './sections';
import { computeStageSpread, resolveScenePose } from './sceneState';
import { SetupCanvas } from './SetupCanvas';
import { SetupStaticFallback } from './SetupStaticFallback';
import { getLenis } from '../lib/useSmoothScroll';
import { GITHUB_URL, SYNTHS_URL, REQUEST_URL } from '../components/links';

const PILL_BAR =
  'pointer-events-auto inline-flex items-center rounded-[4px] border border-hairline-strong/85 bg-canvas/95 p-0.5 shadow-[0_1px_0_rgba(255,255,255,0.5)] shrink-0';

function pillClass(isActive) {
  return `px-2.5 sm:px-3 py-1 rounded-[3px] font-mono text-[10px] sm:text-[10.5px] tracking-[0.03em] whitespace-nowrap transition-colors ${
    isActive ? 'bg-ink text-canvas font-semibold' : 'text-ink-secondary hover:text-ink'
  }`;
}

/**
 * /setup/ — one stage, two controls.
 * Scenario picks the rig (one synth, two synths, with a DAW).
 * Detail picks how much of the studio is drawn (the idea, how it connects, in your studio).
 */
export function SetupGuide() {
  const [activeSectionId, setActiveSectionId] = useState(SECTIONS[0].id);
  const [detailLevel, setDetailLevel] = useState(DEFAULT_DETAIL_LEVEL);
  const [orbitActive, setOrbitActive] = useState(false);
  const [stageSpread, setStageSpread] = useState(0);

  // SSR-safe: false in Node so prerendered HTML emits SetupStaticFallback cleanly.
  const [motionOk, setMotionOk] = useState(
    () =>
      typeof window !== 'undefined' &&
      'matchMedia' in window &&
      !window.matchMedia('(prefers-reduced-motion: reduce)').matches,
  );
  const [webglFailed, setWebglFailed] = useState(false);

  const stageRef = useRef(null);
  const listRef = useRef(null);
  const programmaticScrollUntilRef = useRef(0);
  const activeSectionIdRef = useRef(activeSectionId);

  useEffect(() => {
    activeSectionIdRef.current = activeSectionId;
  }, [activeSectionId]);

  // Responsive large-screen spatial spread from live stage width (0 on SSR / mobile <= 560px)
  useEffect(() => {
    const el = stageRef.current;
    if (!el || typeof window === 'undefined') return undefined;

    const applyWidth = (width) => {
      if (!(width > 0)) return;
      const next = Math.round(computeStageSpread(width) * 50) / 50;
      setStageSpread((prev) => (Math.abs(prev - next) >= 0.015 ? next : prev));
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

  useEffect(() => {
    if (typeof window === 'undefined' || !('matchMedia' in window)) return undefined;
    const mq = window.matchMedia('(prefers-reduced-motion: reduce)');
    const onChange = (e) => setMotionOk(!e.matches);
    mq.addEventListener('change', onChange);
    return () => mq.removeEventListener('change', onChange);
  }, []);

  const pose = useMemo(
    () =>
      resolveScenePose({
        sectionId: activeSectionId,
        detailLevel,
        orbitActive,
        spread: stageSpread,
      }),
    [activeSectionId, detailLevel, orbitActive, stageSpread],
  );

  const selectDetailLevel = useCallback((nextLevel) => {
    setOrbitActive(false);
    setDetailLevel(nextLevel);
  }, []);

  const selectSection = useCallback(
    (sectionId, { scroll = true } = {}) => {
      if (sectionId !== activeSectionId) setOrbitActive(false);
      setActiveSectionId(sectionId);
      if (!scroll) return;

      const el = listRef.current?.querySelector(`[data-setup-section="${sectionId}"]`);
      if (!el || typeof window === 'undefined') return;

      programmaticScrollUntilRef.current = Date.now() + 900;
      const headerOffset =
        window.innerWidth >= 1024 ? -88 : -Math.round(window.innerHeight * 0.46) - 72;
      const lenis = getLenis();
      if (lenis) {
        lenis.scrollTo(el, { offset: headerOffset, duration: 0.75 });
      } else {
        const top = el.getBoundingClientRect().top + window.scrollY + headerOffset;
        window.scrollTo({ top: Math.max(0, top), behavior: 'smooth' });
      }
    },
    [activeSectionId],
  );

  // Activate whichever scenario card is centered as the user scrolls
  useEffect(() => {
    if (typeof window === 'undefined' || typeof IntersectionObserver === 'undefined') {
      return undefined;
    }

    const ratios = new Map();
    const observer = new IntersectionObserver(
      (entries) => {
        for (const entry of entries) {
          const id = entry.target.getAttribute('data-setup-section');
          if (id) ratios.set(id, entry.isIntersecting ? entry.intersectionRatio : 0);
        }
        if (Date.now() < programmaticScrollUntilRef.current) return;

        let bestId = null;
        let bestRatio = 0;
        for (const sec of SECTIONS) {
          const r = ratios.get(sec.id) || 0;
          if (r > bestRatio) {
            bestRatio = r;
            bestId = sec.id;
          }
        }
        if (bestId && bestRatio >= 0.2 && bestId !== activeSectionIdRef.current) {
          setOrbitActive(false);
          setActiveSectionId(bestId);
        }
      },
      {
        rootMargin: '-22% 0px -42% 0px',
        threshold: [0, 0.2, 0.4, 0.6, 0.8, 1],
      },
    );

    const listEl = listRef.current;
    if (!listEl) {
      observer.disconnect();
      return undefined;
    }
    const items = listEl.querySelectorAll('[data-setup-section]');
    for (const el of items) {
      observer.observe(el);
    }

    return () => observer.disconnect();
  }, []);

  const handleWebGLError = useCallback(() => {
    setWebglFailed(true);
  }, []);
  const handleOrbitStart = useCallback(() => setOrbitActive(true), []);
  const handleOrbitReset = useCallback(() => setOrbitActive(false), []);

  const showWebGL = motionOk && !webglFailed;

  return (
    <div className="pt-[var(--header-h)] bg-canvas text-ink min-h-svh">
      <div className="w-full lg:grid lg:grid-cols-[minmax(0,1fr)_380px] xl:grid-cols-[minmax(0,1fr)_430px] 2xl:grid-cols-[minmax(0,1fr)_470px]">
        {/* Sticky WebGL / static stage */}
        <div
          ref={stageRef}
          className="sticky top-[var(--header-h)] z-30 h-[46svh] min-h-[260px] max-h-[420px] lg:h-[calc(100svh-var(--header-h))] lg:max-h-none border-b lg:border-b-0 lg:border-r border-hairline bg-canvas"
        >
          {showWebGL ? (
            <SetupCanvas
              pose={pose}
              onError={handleWebGLError}
              onOrbitStart={handleOrbitStart}
              onOrbitReset={handleOrbitReset}
            />
          ) : (
            <SetupStaticFallback sectionId={activeSectionId} detailLevel={detailLevel} />
          )}

          {/* Detail: how much of the studio is drawn */}
          <div className="pointer-events-none absolute top-4 left-4 lg:top-5 lg:left-5 z-30">
            <div role="group" aria-label="Detail" className={PILL_BAR}>
              {DETAIL_LEVELS.map((level) => {
                const isActive = level.id === detailLevel;
                return (
                  <button
                    key={level.id}
                    type="button"
                    onClick={() => selectDetailLevel(level.id)}
                    aria-pressed={isActive}
                    className={pillClass(isActive)}
                  >
                    {level.label}
                  </button>
                );
              })}
            </div>
          </div>

          {/* Scenario: which rig is on stage */}
          <div className="pointer-events-none absolute inset-x-0 bottom-0 z-30 flex items-center justify-center px-3 py-3 lg:px-6 lg:py-4 bg-gradient-to-t from-canvas via-canvas/90 to-transparent">
            <div role="group" aria-label="Studio scenarios" className={PILL_BAR}>
              {SECTIONS.map((sec) => {
                const isActive = sec.id === activeSectionId;
                return (
                  <button
                    key={sec.id}
                    type="button"
                    onClick={() => selectSection(sec.id, { scroll: true })}
                    aria-pressed={isActive}
                    className={pillClass(isActive)}
                  >
                    {sec.shortLabel}
                  </button>
                );
              })}
            </div>
          </div>
        </div>

        {/* Scenario copy column */}
        <div className="relative z-10 px-5 sm:px-8 lg:px-8 xl:px-10 2xl:px-12 pb-20">
          <div className="pt-8 pb-6 lg:pt-10 border-b border-hairline">
            <p className="eyebrow">Studio scenarios</p>
            <h1 className="mt-2 text-3xl sm:text-4xl font-bold tracking-[var(--tracking-display)] leading-[1.06] text-ink">
              A dedicated screen
              <br />
              for your classic synth.
            </h1>
            <p className="mt-3 text-sm leading-relaxed text-ink-secondary max-w-[30rem]">
              See it with one synth, with two, or alongside your DAW.
            </p>
          </div>

          <ul ref={listRef} className="divide-y divide-hairline">
            {SECTIONS.map((section) => {
              const isActive = section.id === activeSectionId;
              return (
                <li
                  key={section.id}
                  id={`scenario-${section.id}`}
                  data-setup-section={section.id}
                  onClick={() => {
                    if (!isActive) selectSection(section.id, { scroll: false });
                  }}
                  className={`py-10 lg:py-16 lg:min-h-[64svh] flex flex-col justify-center transition-opacity duration-200 ${
                    isActive ? 'opacity-100' : 'opacity-50 hover:opacity-85 cursor-pointer'
                  }`}
                >
                  <div className="flex items-center gap-2.5">
                    <span
                      className={`inline-block w-2 h-2 rounded-full transition-colors ${
                        isActive ? 'bg-accent' : 'bg-hairline-strong'
                      }`}
                      aria-hidden="true"
                    />
                    <span className="eyebrow">{section.shortLabel}</span>
                  </div>

                  <h2 className="mt-3 text-2xl sm:text-[1.7rem] font-bold tracking-[var(--tracking-display)] leading-[1.12] text-ink">
                    {section.title}
                  </h2>

                  <p className="mt-3 text-[15px] leading-relaxed text-ink-secondary max-w-[30rem]">
                    {section.description}
                  </p>
                </li>
              );
            })}
          </ul>

          <section className="mt-8 rounded-[6px] border border-hairline-strong bg-raised p-6 sm:p-7">
            <p className="eyebrow">Open Source</p>
            <h2 className="mt-2 text-2xl font-bold tracking-[var(--tracking-display)] text-ink">
              Free on desktop. Optional tablet apps soon.
            </h2>
            <p className="mt-2.5 text-sm leading-relaxed text-ink-secondary">
              Build from source today—free Mac, Windows, and Linux installers are on the way. Any tablet browser works free, with optional $9.99 iPad and Android apps coming soon. No subscription, no cloud.
            </p>
            <div className="mt-5 flex flex-wrap gap-2.5">
              <a href={GITHUB_URL} className="btn-primary h-10 px-4 text-sm">
                View on GitHub
              </a>
              <a href={SYNTHS_URL} className="btn-secondary h-10 px-4 text-sm">
                Supported Synths
              </a>
              <a href={REQUEST_URL} className="btn-secondary h-10 px-4 text-sm">
                Request a Synth
              </a>
            </div>
          </section>
        </div>
      </div>
    </div>
  );
}
```

- [ ] **Step 4: Gate orbit on the connect level in `SetupCanvas.jsx`**

Make these six replacements in `site/src/setup/SetupCanvas.jsx`.

(a) Pose key. Replace:

```js
function getPoseKey(pose) {
  return pose
    ? `${pose.sectionId}|${pose.subsectionId || ''}|${Boolean(pose.detailActive)}|${pose.actors?.largeKeys2?.variant || ''}`
    : '';
}
```

with:

```js
function getPoseKey(pose) {
  return pose ? `${pose.sectionId}|${pose.detailLevel}|${Boolean(pose.detailActive)}` : '';
}
```

(b) Props. Replace:

```js
export function SetupCanvas({ pose, onError, onToggleDetail, className = '' }) {
```

with:

```js
export function SetupCanvas({ pose, onError, onOrbitStart, onOrbitReset, className = '' }) {
```

(c) Derived flags. Replace:

```js
  const detailActive = Boolean(pose?.detailActive);
```

with:

```js
  // Orbit is offered only while the wiring is on show; it begins on the first drag.
  const canOrbit = pose?.detailLevel === 'connect';
  const detailActive = Boolean(pose?.detailActive);
```

(d) Pointer down. Replace:

```js
  const handlePointerDown = (event) => {
    if (!poseRef.current?.detailActive) return;
    if (event.button !== undefined && event.button !== 0 && event.pointerType === 'mouse') return;
```

with:

```js
  const handlePointerDown = (event) => {
    if (poseRef.current?.detailLevel !== 'connect') return;
    if (event.button !== undefined && event.button !== 0 && event.pointerType === 'mouse') return;
    if (!poseRef.current.detailActive) onOrbitStart?.();
```

(e) Cursor and touch behaviour. Replace:

```js
  const cursorClass = detailActive
    ? isDragging
      ? 'cursor-grabbing'
      : 'cursor-grab'
    : 'cursor-default';
```

with:

```js
  const cursorClass = canOrbit
    ? isDragging
      ? 'cursor-grabbing'
      : 'cursor-grab'
    : 'cursor-default';
```

and replace:

```js
      style={{ touchAction: detailActive ? 'none' : 'pan-y' }}
```

with:

```js
      style={{ touchAction: canOrbit ? 'none' : 'pan-y' }}
```

(f) The old toggle. Replace the whole block that starts with the comment `{/* Compact 2D | 3D toggle + subtle orbit hint */}` and ends with the `</div>` that closes it (the last element before the component's final `</div>`) with:

```jsx
      {/* Orbit hint / reset, only while the wiring is on show */}
      {canOrbit && (
        <div
          className="absolute top-12 right-4 sm:top-4 lg:top-5 lg:right-5 z-30"
          onPointerDown={(e) => e.stopPropagation()}
        >
          {detailActive ? (
            <button
              type="button"
              onClick={() => onOrbitReset?.()}
              className="inline-flex items-center px-2 py-0.5 rounded-[3px] border border-hairline-strong/80 bg-canvas/92 font-mono text-[10px] tracking-[0.05em] text-ink hover:border-ink"
            >
              Reset view
            </button>
          ) : (
            <span className="pointer-events-none hidden sm:inline-flex items-center px-2 py-0.5 rounded-[3px] border border-hairline bg-canvas/90 font-mono text-[10px] tracking-[0.05em] text-ink-secondary">
              Drag to rotate
            </span>
          )}
        </div>
      )}
```

- [ ] **Step 5: Run the whole suite, lint and build**

Run from `site/`: `npm test`
Expected: PASS, 10 files. The setup files report: `sections` 11, `cables` 4, `readouts` 5, `SetupStaticFallback` 6, `SetupGuide` 5.

Run from `site/`: `npm run lint`
Expected: no errors.

Run from `site/`: `npm run build`
Expected: the Vite build and the prerender step both finish without errors. Then confirm the prerendered page carries the new copy:

```bash
grep -c "A dedicated screen" dist/setup/index.html
```

Expected: `1` or more.

- [ ] **Step 6: Commit**

```bash
git add site/src/setup/SetupGuide.jsx site/src/setup/SetupCanvas.jsx site/src/setup/__tests__/SetupGuide.test.jsx
git commit -m "feat(site): replace /setup/ controls with scenario and detail, and rewrite its copy"
```

---

### Task 7: Look at all nine cells and tune

The dry run already showed all nine cells reading correctly at 1440×900, so most rows below should pass first time. This task confirms that in the real branch, and covers what the dry run did not: 2200×1240, tablet widths, and the reduced-motion fallback in a browser. Positions are allowed to change here; the nine-cell table and the five invariants are not.

**Files:**
- Modify (only if a check below fails): `site/src/setup/sceneState.js`, `site/src/setup/webgl/cables.js`

- [ ] **Step 1: Start the dev server**

Run from `site/`: `npm run dev`
Open `http://127.0.0.1:48173/setup/`.

The port is fixed and strict. If the main checkout's dev server already holds it, run `npx vite --port 48174 --strictPort` instead and open `http://127.0.0.1:48174/setup/`.

- [ ] **Step 2: Check every cell at 1440×900**

For each of the three scenarios, click through the three detail levels. Confirm each line; fix with the named constant if it fails, then re-check that cell.

| Check | If it fails, change |
|---|---|
| "One synth" at "The idea" shows exactly two devices and one cable. | Nothing to tune; this is a model bug. Re-run Task 2's tests. |
| The keyboard synth's own display is a coloured strip with two rows of dark blocks, and row two changes as the knob turns. | `createCharLcdReadout` in `actors.js` (cell size is `height * 0.3`). |
| The laptop shows a coloured header bar, a curve, and six knobs; the first knob turns with the hardware. The tablet shows the same in its own colour with four knobs. | `createPanelReadout` in `actors.js`. If the tablet shows only a curve, its marks are not using `createScreenMarkMaterial`. |
| The single cable from the keyboard synth reaches the laptop's left side without passing through the laptop body. | In `cables.js` `direct` route, raise `0.35` (first bend sits further back) or `0.3` (approach offset). |
| In "Two synths" at "The idea", the rack synth's cable crosses the aisle to the laptop's right side and stays clear of the tablet. | Same two `direct` route constants. |
| The "Built-in display" chip points at the keyboard synth's display and does not cover the laptop. | In `sceneState.js`, the `lcd-a` callout `offset` (`[-0.95, 0.02, 0]`): lower the second number, or move the first further negative. |
| No chip covers either hero screen in any cell. | The matching callout `offset` in `sceneState.js`. |
| In "With a DAW" at "In your studio", the speakers sit behind and above the DAW monitor without touching it or its label. | In `sceneState.js` `layoutFor`, the multi `audio` entry: make the z range more negative, e.g. `lerp(-5.4, -6.4, s)`. |
| Switching "Two synths" ↔ "With a DAW" leaves both synths and both screens visibly still relative to each other; only the framing widens. | Model bug. Re-run Task 2's tests. |
| Changing detail level moves no synth or screen. | Model bug. Re-run Task 2's tests. |
| The DAW is faint, labelled "Your DAW · optional", and has no line to it at "The idea". | Model bug. Re-run Task 2's tests. |
| Nothing touches the tablet in any cell. | Model bug. Re-run Task 3's tests. |
| At "How it connects", dragging rotates the scene and "Reset view" returns it; at the other two levels dragging does nothing. | `SetupCanvas.jsx` Task 6 Step 4. |

- [ ] **Step 3: Check 390×844 and 2200×1240**

At 390×844: no horizontal scroll, both control bars fully visible and not overlapping each other, every chip readable. At "How it connects", drag the stage: "Reset view" appears below the detail bar, not on top of it.
At 2200×1240: devices spread out without any hero actor leaving the stage.

If the two control bars collide on the phone, shorten the detail pill padding in `SetupGuide.jsx` by changing `px-2.5` to `px-2` in `pillClass`.

- [ ] **Step 4: Check the fallback matches**

In the browser's rendering settings, emulate `prefers-reduced-motion: reduce` and reload. The SVG fallback should appear. Click through all nine cells and confirm each shows the same set of devices as the WebGL version, and that both controls still work.

- [ ] **Step 5: Re-run the suite**

Run from `site/`: `npm test`
Expected: PASS, 10 files. (Tuning positions cannot break a test unless an invariant was broken; if one fails, undo that change.)

- [ ] **Step 6: Commit any tuning**

Skip this step if nothing changed.

```bash
git add site/src/setup/sceneState.js site/src/setup/webgl/cables.js site/src/setup/webgl/actors.js site/src/setup/SetupGuide.jsx
git commit -m "fix(site): tune /setup/ cable routes and chip positions after visual review"
```

---

### Task 8: Bring the docs in line

**Files:**
- Modify: `site/README.md`
- Modify: `docs/SETUP-PAGE-HANDOFF.md`
- Modify: `docs/SETUP-AND-HOWTO-WEBGL-PLAN.md`
- Modify: `docs/SETUP-SCENE-CLARITY-DESIGN.md`

- [ ] **Step 1: Update the route description in `site/README.md`**

Replace the `/setup/` bullet (the line beginning ``- **`/setup/` (`setup/index.html`)**`` and all of its indented sub-bullets, down to the blank line before the `> **Earlier Wiring Manual Template:**` note) with:

```markdown
- **`/setup/` (`setup/index.html`)** — One World B WebGL stage (`three@0.188.0`, dynamically imported only on `/setup/`) that says one thing: PatchScreen is a dedicated screen for your synth. It has exactly two controls:
  - **Scenario** (bottom): `One synth` · `Two synths` · `With a DAW`. Picks the rig.
  - **Detail** (top-left): `The idea` · `How it connects` · `In your studio`. Picks how much of the studio is drawn. Drag-to-rotate is available only at `How it connects`.
  - Each synth and its screen share one colour. Every cable is thin graphite. The DAW, speakers and controller keys are 50% ghosts, and nothing ever attaches to the tablet. Inline SVG fallbacks cover SSR prerendering, `prefers-reduced-motion`, and no-WebGL environments.
  - Design: [`../docs/SETUP-SCENE-CLARITY-DESIGN.md`](../docs/SETUP-SCENE-CLARITY-DESIGN.md).
```

- [ ] **Step 2: Update the module structure block in `site/README.md`**

Replace the fenced `text` block under `## Setup Stage Module Structure (`src/setup/`)` with:

````markdown
```text
src/setup/
├── sections.js                # ACTOR_IDS, CABLE_IDS, 3 SECTIONS, 3 DETAIL_LEVELS, chip LABELS
├── sceneState.js              # Pure resolveScenePose(sectionId, detailLevel, orbitActive, spread)
├── SetupGuide.jsx             # Split stage, Scenario + Detail controls, copy, CTA
├── SetupCanvas.jsx            # Lazy Three.js wrapper, drag-to-rotate at "How it connects", DOM chip pool
├── SetupStaticFallback.jsx    # SVG version of the same nine cells
├── webgl/
│   ├── materials.js           # World B PALETTE, HLR fills, thick edges & hull/cable shaders
│   ├── actors.js              # Procedural actors, two-line LCD readout, panel readout
│   ├── cables.js              # Cable specs and CatmullRom routes, Wi-Fi arcs
│   └── createSetupEngine.js   # GSAP tweens, anchor projection, aspect auto-fit & dispose()
└── __tests__/                 # Model, fallback and page tests (webgl/__tests__/ for cables and readouts)
```
````

- [ ] **Step 3: Mark the superseded parts of the two older docs**

In `docs/SETUP-PAGE-HANDOFF.md`, insert this as a new line directly under the existing `> **Companion Docs:**` line at the top:

```markdown
> **Superseded in part (2026-12-26):** Rules 3, 4 and 5 and the scenario table in section 3 describe the previous scene. The current scenarios, detail control, labels and pairing colour are in [SETUP-SCENE-CLARITY-DESIGN.md](SETUP-SCENE-CLARITY-DESIGN.md). Rules 1, 2 and 6 and the four product truths in section 5 still hold.
```

In `docs/SETUP-AND-HOWTO-WEBGL-PLAN.md`, insert this as a new line directly under the existing `> **Companion Docs:**` line at the top:

```markdown
> **Superseded in part (2026-12-26):** The Phase 7 scenario, pill and legend descriptions below are history. The live `/setup/` scene follows [SETUP-SCENE-CLARITY-DESIGN.md](SETUP-SCENE-CLARITY-DESIGN.md). The rendering style, camera maths and `/how-to/` roadmap in this document are unchanged.
```

- [ ] **Step 4: Mark the design as built**

In `docs/SETUP-SCENE-CLARITY-DESIGN.md`, replace the line beginning `> **Status:**` with:

```markdown
> **Status:** Implemented on `/setup/` per [SETUP-SCENE-CLARITY-PLAN.md](SETUP-SCENE-CLARITY-PLAN.md).
```

- [ ] **Step 5: Final verification**

Run from `site/`: `npm test && npm run lint && npm run build`
Expected: tests pass (10 files), lint reports no errors, build and prerender finish.

- [ ] **Step 6: Commit**

```bash
git add site/README.md docs/SETUP-PAGE-HANDOFF.md docs/SETUP-AND-HOWTO-WEBGL-PLAN.md docs/SETUP-SCENE-CLARITY-DESIGN.md
git commit -m "docs: describe the scenario and detail model for /setup/"
```
