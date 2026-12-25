import { describe, expect, it } from 'vitest';
import {
  ACTOR_IDS,
  CABLE_IDS,
  SECTIONS,
  SYNTH_FORM_FACTORS,
  getComplementarySynthFormFactor,
  getDefaultSubsection,
  getSectionById,
  normalizeSynthFormFactor,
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
  return configs;
}

describe('Phase 7 scenario-first setup showcase', () => {
  it('defines the 3 non-linear studio scenarios without step numbers', () => {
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

    expect(SECTIONS[0].subsections.map((s) => s.id)).toEqual([
      'controller-auto',
      'controller-keys',
      'controller-pad',
    ]);
    expect(SECTIONS[0].subsections[0].hideWhenRack).toBe(true);

    expect(SECTIONS[1].subsections.map((s) => s.id)).toEqual([
      'rack-keys',
      'rack-pad',
      'local-overhead',
    ]);
    expect(SECTIONS[1].subsections[2].isOverhead).toBe(true);

    expect(SECTIONS[2].subsections.map((s) => s.id)).toEqual([
      'daw-desk',
      'daw-overhead',
      'rear-ports-3d',
    ]);
    expect(SECTIONS[2].subsections[1].isOverhead).toBe(true);
    expect(SECTIONS[2].subsections[2].isDetail).toBe(true);

    expect(getSectionById('daw-workflow').shortLabel).toBe('DAW & Studio');
    expect(getDefaultSubsection('classic-synth')).toBe('controller-auto');
    expect(normalizeSynthFormFactor('rack')).toBe('rack');
    expect(normalizeSynthFormFactor('unknown')).toBe('groovebox');
    expect(getComplementarySynthFormFactor('groovebox')).toBe('rack');
    expect(getComplementarySynthFormFactor('rack')).toBe('keyboard');
    expect(getComplementarySynthFormFactor('keyboard')).toBe('groovebox');
  });

  it('includes all ACTOR_IDS and CABLE_IDS with valid ranges across all poses', () => {
    for (const cfg of allPoseConfigs()) {
      for (const ff of SYNTH_FORM_FACTORS) {
        const pose = resolveScenePose({ ...cfg, synthFormFactor: ff.id });
        expect(pose.sectionId).toBe(cfg.sectionId);
        expect(Object.keys(pose.actors)).toEqual(ACTOR_IDS);
        expect(Object.keys(pose.cables)).toEqual(CABLE_IDS);

        for (const id of ACTOR_IDS) {
          const actor = pose.actors[id];
          expect(typeof actor.visible).toBe('boolean');
          expect(actor.opacity).toBeGreaterThanOrEqual(0);
          expect(actor.opacity).toBeLessThanOrEqual(1);
          expect(actor.position).toHaveLength(3);
        }

        for (const id of CABLE_IDS) {
          const cable = pose.cables[id];
          expect(cable.progress).toBeGreaterThanOrEqual(0);
          expect(cable.progress).toBeLessThanOrEqual(1);
          expect(cable.opacity).toBeGreaterThanOrEqual(0);
          expect(cable.opacity).toBeLessThanOrEqual(1);
          expect(['ink', 'accent', 'cyan', 'inkCyan', 'ghost']).toContain(
            cable.tone,
          );
          expect(['none', 'forward', 'bidirectional']).toContain(cable.pulse);
        }
      }
    }
  });

  it('enforces the Rack Completeness Law across every pose and form factor', () => {
    for (const cfg of allPoseConfigs()) {
      for (const ff of SYNTH_FORM_FACTORS) {
        const pose = resolveScenePose({ ...cfg, synthFormFactor: ff.id });

        if (
          pose.actors.synth.visible &&
          pose.actors.synth.variant === 'rack'
        ) {
          expect(pose.actors.largeKeys1.visible).toBe(true);
          expect(['keyboard', 'drumpad']).toContain(
            pose.actors.largeKeys1.variant,
          );
          expect(pose.cables.keys1Hub.progress).toBe(1);
        }

        if (
          pose.actors.synth2.visible &&
          pose.actors.synth2.variant === 'rack'
        ) {
          expect(pose.actors.largeKeys2.visible).toBe(true);
          expect(['keyboard', 'drumpad']).toContain(
            pose.actors.largeKeys2.variant,
          );
          expect(pose.cables.keys2Hub.progress).toBe(1);
        }
      }
    }

    // classic-synth auto-promotes controller-auto → controller-keys when rack
    const rackAuto = resolveScenePose({
      sectionId: 'classic-synth',
      subsectionId: 'controller-auto',
      synthFormFactor: 'rack',
    });
    expect(rackAuto.subsectionId).toBe('controller-keys');
    expect(rackAuto.actors.largeKeys1.visible).toBe(true);
    expect(rackAuto.actors.largeKeys1.variant).toBe('keyboard');
  });

  it('enforces the 50% Contextual Hierarchy Law on non-rear-detail views', () => {
    for (const cfg of allPoseConfigs()) {
      for (const ff of SYNTH_FORM_FACTORS) {
        const pose = resolveScenePose({ ...cfg, synthFormFactor: ff.id });
        const isRear = pose.subsectionId === 'rear-ports-3d';
        if (isRear) {
          expect(pose.detailActive).toBe(true);
          expect(pose.camera.perspFactor).toBe(0.9);
          expect(pose.actors.computer.opacity).toBe(0.24);
          expect(pose.actors.tablet.opacity).toBe(0.24);
          continue;
        }

        // Immediate live 1:1 UI
        expect(pose.screenActive).toBe(true);
        expect(pose.knobSyncActive).toBe(true);

        // Hero synths & screens at 100%
        for (const heroId of ['synth', 'computer', 'synth2', 'tablet']) {
          if (pose.actors[heroId].visible) {
            expect(pose.actors[heroId].opacity).toBe(1);
          }
        }

        // Out-of-context supporting gear at 50%
        for (const supportId of [
          'workstation',
          'audio',
          'largeKeys1',
          'largeKeys2',
        ]) {
          if (pose.actors[supportId].visible) {
            expect(pose.actors[supportId].opacity).toBe(0.5);
          }
        }
      }
    }
  });

  it('enforces 3D detail rules and keeps overhead plans strictly flat', () => {
    for (const cfg of [
      {
        sectionId: 'classic-synth',
        subsectionId: 'controller-keys',
        detailActive: true,
      },
      {
        sectionId: 'local-devices',
        subsectionId: 'rack-keys',
        detailActive: true,
      },
      {
        sectionId: 'daw-workflow',
        subsectionId: 'daw-desk',
        detailActive: true,
      },
    ]) {
      const pose = resolveScenePose(cfg);
      expect(pose.detailActive).toBe(true);
      expect(pose.camera.perspFactor).toBeGreaterThanOrEqual(0.88);
    }

    for (const cfg of [
      {
        sectionId: 'local-devices',
        subsectionId: 'local-overhead',
        detailActive: true,
      },
      {
        sectionId: 'daw-workflow',
        subsectionId: 'daw-overhead',
        detailActive: true,
      },
    ]) {
      const pose = resolveScenePose(cfg);
      expect(pose.isOverhead).toBe(true);
      expect(pose.detailActive).toBe(false);
      expect(pose.camera.perspFactor).toBe(0);
      expect(pose.camera.elevationDeg).toBe(89.5);
      expect(pose.gridOpacity).toBe(0.36);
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
        cfg: { sectionId: 'classic-synth', subsectionId: 'controller-keys' },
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

  it('keeps the tablet 100% wireless and avoids all banned terms', () => {
    const strings = [
      ...collectStrings(SECTIONS),
      ...collectStrings(SYNTH_FORM_FACTORS),
    ];

    for (const cfg of allPoseConfigs()) {
      for (const ff of SYNTH_FORM_FACTORS) {
        const pose = resolveScenePose({ ...cfg, synthFormFactor: ff.id });
        expect(pose.wifiLink.fromActor).toBe('computer');
        expect(pose.wifiLink.toActor).toBe('tablet');

        for (const callout of pose.callouts) {
          expect(callout.sublabel).toBe('');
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
