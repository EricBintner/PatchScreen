import { describe, expect, it } from 'vitest';
import {
  ACTOR_IDS,
  CABLE_IDS,
  DEFAULT_DETAIL_LEVEL,
  DETAIL_LEVELS,
  LABELS,
  SECTIONS,
  getDetailAriaClause,
  getSectionAriaLabel,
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

// Every chip the model can place: which actor it points at, its colour, and whether it is a ghost.
const EXPECTED_CALLOUTS = {
  'screen-a': { tone: 'accent', actor: 'computer', muted: false },
  'screen-b': { tone: 'cyan', actor: 'tablet', muted: false },
  'lcd-a': { tone: 'ink', actor: 'synth', muted: false },
  daw: { tone: 'ink', actor: 'workstation', muted: true },
  iface: { tone: 'ink', actor: 'interface', muted: true },
  audio: { tone: 'ink', actor: 'audio', muted: true },
};

// Each synth's cables carry its pair colour: the keyboard synth's read as accent, the rack's as cyan.
const PAIR_CABLE_TONES = {
  midiDirect: 'ink',
  dinOutToIn: 'ink',
  dinInToOut: 'ink',
  midi2Direct: 'inkCyan',
  din2OutToIn: 'inkCyan',
  din2InToOut: 'inkCyan',
};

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
      for (const callout of pose.callouts) {
        const want = EXPECTED_CALLOUTS[callout.id];
        expect(want, `unexpected callout ${callout.id}`).toBeDefined();
        expect(callout.tone, callout.id).toBe(want.tone);
        expect(callout.actor, callout.id).toBe(want.actor);
        expect(Boolean(callout.muted), callout.id).toBe(want.muted);
      }
      expect(pose.actors.synth.variant).toBe('keyboard');
      expect(pose.actors.synth2.variant).toBe('rack');
      expect(pose.actors.interface.variant).toBe(
        cfg.sectionId === 'one-synth' ? 'single' : 'dual',
      );
      expect(pose.gridOpacity).toBe(0);
      expect(pose.isOverhead).toBe(false);
      expect(pose.screenActive).toBe(true);
      expect(pose.knobSyncActive).toBe(true);
      expect(pose.synth2KnobSyncActive, cellKey(cfg)).toBe(cfg.sectionId !== 'one-synth');
      expect(pose.keys2Active, cellKey(cfg)).toBe(expected.actors.includes('largeKeys2'));
    }
  });

  it('gives every actor a finite position in every cell, on stage or not', () => {
    for (const cfg of CELLS) {
      for (const spread of [0, 1, 1.25]) {
        const pose = resolveScenePose({ ...cfg, spread });
        for (const id of ACTOR_IDS) {
          const actor = pose.actors[id];
          expect(actor.position, `${cellKey(cfg)} ${id}`).toHaveLength(3);
          for (const n of actor.position) expect(Number.isFinite(n), `${cellKey(cfg)} ${id}`).toBe(true);
          expect(Number.isFinite(actor.opacity), `${cellKey(cfg)} ${id}`).toBe(true);
          expect(actor.visible).toBe(actor.opacity > 0);
          expect(actor.emphasis).toBeUndefined();
        }
      }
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
      if (pose.actors.interface.visible) expect(pose.actors.interface.opacity).toBe(1);
      for (const id of visibleCables(pose)) {
        const cable = pose.cables[id];
        if (GHOST_CABLE_IDS.includes(id)) {
          expect(cable.tone, id).toBe('ghost');
          expect(cable.opacity, id).toBe(0.5);
          expect(cable.pulse, id).toBe('none');
        } else {
          expect(cable.tone, id).toBe(PAIR_CABLE_TONES[id] ?? 'ink');
          expect(cable.opacity, id).toBe(0.95);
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
      // A pulse is drawn in its cable's pair colour: accent on the keyboard synth, cyan on the rack.
      if (pulsing.includes('dinInToOut')) expect(pose.cables.dinInToOut.tone).toBe('ink');
      if (pulsing.includes('din2InToOut')) expect(pose.cables.din2InToOut.tone).toBe('inkCyan');
    }
  });

  it('allows orbit only at the connect level', () => {
    for (const section of SECTIONS) {
      const flat = resolveScenePose({ sectionId: section.id, detailLevel: 'connect' });
      expect(flat.orbiting).toBe(false);
      expect(flat.camera.perspFactor).toBe(0);

      const orbit = resolveScenePose({
        sectionId: section.id,
        detailLevel: 'connect',
        orbitActive: true,
      });
      expect(orbit.orbiting).toBe(true);
      expect(orbit.camera.perspFactor).toBe(0.88);

      for (const level of ['idea', 'studio']) {
        const pose = resolveScenePose({
          sectionId: section.id,
          detailLevel: level,
          orbitActive: true,
        });
        expect(pose.orbiting).toBe(false);
        expect(pose.camera.perspFactor).toBe(0);
      }
    }
    expect(resolveScenePose({ sectionId: 'one-synth', detailLevel: 'connect' })).not.toHaveProperty(
      'detailActive',
    );
  });

  it('treats a non-finite or negative spread as 0 and caps it at 1.25', () => {
    for (const cfg of CELLS) {
      const zero = resolveScenePose({ ...cfg, spread: 0 });
      for (const bad of [NaN, Infinity, -Infinity, -1]) {
        expect(resolveScenePose({ ...cfg, spread: bad }), `${cellKey(cfg)} ${bad}`).toEqual(zero);
      }
      const capped = resolveScenePose({ ...cfg, spread: 9 });
      expect(capped.spread).toBe(1.25);
      expect(capped).toEqual(resolveScenePose({ ...cfg, spread: 1.25 }));
    }
  });

  it('describes each scenario for screen readers, once, for the canvas and the fallback', () => {
    expect(Object.fromEntries(SECTIONS.map((s) => [s.id, s.ariaLabel]))).toEqual({
      'one-synth': 'A classic keyboard synth with its own full screen on a laptop',
      'two-synths': 'Two synths, each with its own screen: one on a laptop, one on a cable-free iPad',
      'with-daw': 'Two synths with their own screens, beside an optional DAW',
    });
    expect(getSectionAriaLabel('with-daw')).toBe(getSectionById('with-daw').ariaLabel);
    // Unknown scenarios read as the default one, as they are drawn.
    expect(getSectionAriaLabel('nope')).toBe(SECTIONS[0].ariaLabel);
    expect(getSectionAriaLabel(undefined)).toBe(SECTIONS[0].ariaLabel);
  });

  // A computer has no MIDI socket: a synth reaches it over USB, or through a MIDI interface.
  it('says how one synth really connects to a computer', () => {
    const { description } = getSectionById('one-synth');
    expect(description).toContain('USB, or a MIDI interface');
    expect(description).not.toMatch(/MIDI cable/i);
  });

  it('gives each detail level one screen-reader clause, shared by the canvas and the fallback', () => {
    expect(DETAIL_LEVELS.map((l) => l.ariaClause)).toEqual([
      'showing the idea',
      'showing how it connects',
      'shown in your studio',
    ]);
    for (const level of DETAIL_LEVELS) {
      expect(getDetailAriaClause(level.id)).toBe(level.ariaClause);
    }
    expect(getDetailAriaClause('nope')).toBe('showing the idea');
    expect(getDetailAriaClause(undefined)).toBe('showing the idea');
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

  // Cable endpoints (no cable may end at the tablet) are checked in webgl/__tests__/cables.test.js.
  it('aims the Wi-Fi link from computer to tablet and bans plumbing words from all copy', () => {
    const strings = collectStrings(SECTIONS);
    // DETAIL_LEVELS carries both the button labels and the aria clauses.
    strings.push(...collectStrings(DETAIL_LEVELS), ...Object.values(LABELS));
    expect(strings).toContain('showing how it connects');
    // SECTIONS carries the scenario descriptions read out by screen readers.
    expect(strings).toContain(SECTIONS[1].ariaLabel);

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
