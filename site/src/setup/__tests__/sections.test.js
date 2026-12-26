import { describe, expect, it } from 'vitest';
import {
  ACTOR_IDS,
  CABLE_IDS,
  SECTIONS,
  getDefaultSubsection,
  getSectionById,
} from '../sections.js';
import {
  computeBlendedProjectionMatrix,
  computeStageSpread,
  resolveScenePose,
} from '../sceneState.js';

const BANNED_TERMS = [
  'SynthMod',
  'synthmod',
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
];

const TABLET_ALLOWED_SOCKETS = new Set(['top', 'center']);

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

function allPoseConfigs() {
  const configs = [];
  for (const section of SECTIONS) {
    if (!section.subsections.length) {
      configs.push({ sectionId: section.id });
      if (section.detailView) {
        configs.push({ sectionId: section.id, detailActive: true });
      }
    } else {
      for (const sub of section.subsections) {
        configs.push({ sectionId: section.id, subsectionId: sub.id });
        if (section.detailView) {
          configs.push({
            sectionId: section.id,
            subsectionId: sub.id,
            detailActive: true,
          });
        }
      }
    }
  }
  return configs;
}

describe('fixed-cast progressive 3-scenario setup showcase', () => {
  it('defines the 3 progressive scenarios with minimal pill sets', () => {
    expect(SECTIONS.map((s) => s.id)).toEqual([
      'classic-synth',
      'local-devices',
      'daw-workflow',
    ]);
    for (const section of SECTIONS) {
      expect(section.number).toBeUndefined();
      expect(section.shortLabel).toBeTruthy();
      expect(section.eyebrow.startsWith('Scenario ·')).toBe(true);
      expect(section.checks).toBeUndefined();
      expect(section.tip).toBeUndefined();
      for (const sub of section.subsections) {
        expect(sub.summary).toBeUndefined();
      }
    }

    expect(SECTIONS[0].subsections).toEqual([]);
    expect(SECTIONS[1].subsections.map((s) => s.id)).toEqual([
      'rack-keys',
      'rack-pad',
    ]);
    expect(SECTIONS[2].subsections.map((s) => s.id)).toEqual([
      'daw-desk',
      'rear-ports-3d',
    ]);
    expect(SECTIONS[2].subsections[1].isDetail).toBe(true);

    expect(getSectionById('daw-workflow').shortLabel).toBe('DAW & Studio');
    expect(getDefaultSubsection('classic-synth')).toBeNull();
    expect(getDefaultSubsection('local-devices')).toBe('rack-keys');
  });

  it('enforces the fixed progressive cast, Rack Completeness, and controller carry-over', () => {
    // Classic Synth: Keyboard synth + Laptop + MIDI I/F + 50% Direct Audio, no front controller
    const classic = resolveScenePose({ sectionId: 'classic-synth' });
    expect(classic.subsectionId).toBeNull();
    expect(classic.actors.synth.variant).toBe('keyboard');
    expect(classic.actors.synth.opacity).toBe(1);
    expect(classic.actors.computer.opacity).toBe(1);
    expect(classic.actors.interface.variant).toBe('single');
    expect(classic.actors.interface.opacity).toBe(0.92);
    expect(classic.actors.audio.visible).toBe(true);
    expect(classic.actors.audio.opacity).toBe(0.5);
    expect(classic.actors.largeKeys1.visible).toBe(false);
    expect(classic.actors.largeKeys2.visible).toBe(false);
    expect(classic.cables.keys1Hub.progress).toBe(0);
    expect(classic.cables.keys2Hub.progress).toBe(0);

    // Local Devices: Keyboard + 19" Rack + cable-free iPad + 50% front controller
    const localKeys = resolveScenePose({
      sectionId: 'local-devices',
      subsectionId: 'rack-keys',
    });
    expect(localKeys.actors.synth.variant).toBe('keyboard');
    expect(localKeys.actors.synth2.variant).toBe('rack');
    expect(localKeys.actors.interface.variant).toBe('dual');
    expect(localKeys.actors.largeKeys2.visible).toBe(true);
    expect(localKeys.actors.largeKeys2.opacity).toBe(0.5);
    expect(localKeys.actors.largeKeys2.variant).toBe('keyboard');
    expect(localKeys.cables.keys2Hub.progress).toBe(1);

    const localPad = resolveScenePose({
      sectionId: 'local-devices',
      subsectionId: 'rack-pad',
    });
    expect(localPad.actors.largeKeys2.variant).toBe('drumpad');
    expect(localPad.controllerVariant).toBe('drumpad');

    // DAW & Studio carries over controllerVariant chosen in Scenario 2
    const dawKeys = resolveScenePose({
      sectionId: 'daw-workflow',
      subsectionId: 'daw-desk',
      controllerVariant: 'keyboard',
    });
    expect(dawKeys.actors.synth.variant).toBe('keyboard');
    expect(dawKeys.actors.synth2.variant).toBe('rack');
    expect(dawKeys.actors.workstation.visible).toBe(true);
    expect(dawKeys.actors.workstation.opacity).toBe(0.5);
    expect(dawKeys.actors.largeKeys2.visible).toBe(true);
    expect(dawKeys.actors.largeKeys2.opacity).toBe(0.5);
    expect(dawKeys.actors.largeKeys2.variant).toBe('keyboard');
    expect(dawKeys.cables.keys2Hub.progress).toBe(1);

    const dawPad = resolveScenePose({
      sectionId: 'daw-workflow',
      subsectionId: 'daw-desk',
      controllerVariant: 'drumpad',
    });
    expect(dawPad.actors.largeKeys2.variant).toBe('drumpad');
  });

  it('includes all ACTOR_IDS and CABLE_IDS with valid ranges and 50% hierarchy', () => {
    for (const cfg of allPoseConfigs()) {
      for (const ctrl of ['keyboard', 'drumpad']) {
        const pose = resolveScenePose({ ...cfg, controllerVariant: ctrl });
        expect(Object.keys(pose.actors)).toEqual(ACTOR_IDS);
        expect(Object.keys(pose.cables)).toEqual(CABLE_IDS);
        expect(pose.isOverhead).toBe(false);
        expect(pose.gridOpacity).toBe(0);
        expect(pose.actors.synth.variant).toBe('keyboard');
        expect(pose.actors.synth2.variant).toBe('rack');
        expect(pose.actors.largeKeys1.visible).toBe(false);

        const isRear = pose.subsectionId === 'rear-ports-3d';
        if (isRear) {
          expect(pose.detailActive).toBe(true);
          expect(pose.camera.perspFactor).toBe(0.9);
          expect(pose.actors.computer.opacity).toBe(0.24);
          expect(pose.actors.tablet.opacity).toBe(0.24);
          expect(pose.actors.workstation.opacity).toBe(0.24);
          expect(pose.actors.largeKeys2.opacity).toBe(0.24);
        } else {
          expect(pose.screenActive).toBe(true);
          expect(pose.knobSyncActive).toBe(true);
          for (const heroId of ['synth', 'computer', 'synth2', 'tablet']) {
            if (pose.actors[heroId].visible) {
              expect(pose.actors[heroId].opacity).toBe(1);
            }
          }
          for (const supportId of ['workstation', 'audio', 'largeKeys2']) {
            if (pose.actors[supportId].visible) {
              expect(pose.actors[supportId].opacity).toBe(0.5);
            }
          }
        }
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

    for (const cfg of allPoseConfigs()) {
      expect(resolveScenePose({ ...cfg, spread: 0 })).toEqual(
        resolveScenePose(cfg),
      );
    }

    const distXZ = (a, b) =>
      Math.hypot(a.position[0] - b.position[0], a.position[2] - b.position[2]);

    for (const { cfg, pairs } of [
      {
        cfg: { sectionId: 'classic-synth' },
        pairs: [
          ['synth', 'computer'],
          ['synth', 'interface'],
          ['computer', 'audio'],
        ],
      },
      {
        cfg: { sectionId: 'local-devices', subsectionId: 'rack-keys' },
        pairs: [
          ['synth', 'synth2'],
          ['computer', 'tablet'],
        ],
      },
      {
        cfg: { sectionId: 'daw-workflow', subsectionId: 'daw-desk' },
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

  it('keeps tablet wireless, uses clear Main/Aux role labels, omits controller callouts, and bans forbidden terms', () => {
    expect(
      resolveScenePose({ sectionId: 'classic-synth' }).callouts.map(
        (c) => c.label,
      ),
    ).toEqual(['Main Synth · MIDI Hub', 'Direct Audio']);
    expect(
      resolveScenePose({
        sectionId: 'local-devices',
        subsectionId: 'rack-keys',
      }).callouts.map((c) => c.label),
    ).toEqual(['Main Synth · MIDI Hub', 'Aux Synth · Wireless']);
    expect(
      resolveScenePose({
        sectionId: 'daw-workflow',
        subsectionId: 'daw-desk',
      }).callouts.map((c) => c.label),
    ).toEqual(['DAW', 'Main Synth · MIDI Hub', 'Aux Synth · Wireless']);
    expect(
      resolveScenePose({
        sectionId: 'daw-workflow',
        subsectionId: 'rear-ports-3d',
      }).callouts.map((c) => c.label),
    ).toEqual(['Main Synth', 'Aux Synth']);

    const strings = collectStrings(SECTIONS);

    for (const cfg of allPoseConfigs()) {
      for (const ctrl of ['keyboard', 'drumpad']) {
        const pose = resolveScenePose({ ...cfg, controllerVariant: ctrl });
        expect(pose.wifiLink.fromActor).toBe('computer');
        expect(pose.wifiLink.toActor).toBe('tablet');

        for (const callout of pose.callouts) {
          expect(callout.sublabel).toBe('');
          expect(callout.actor).not.toBe('largeKeys1');
          expect(callout.actor).not.toBe('largeKeys2');
          if (callout.actor === 'tablet') {
            expect(TABLET_ALLOWED_SOCKETS.has(callout.socket)).toBe(true);
          }
          strings.push(callout.label);
        }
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
