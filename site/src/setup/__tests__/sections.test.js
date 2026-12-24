import { describe, expect, it } from 'vitest';
import {
  ACTOR_IDS,
  CABLE_IDS,
  DUAL_SYNTH_SCENARIOS,
  DUAL_SYNTH_SECTIONS,
  OVERHEAD_SCENARIOS,
  SECTIONS,
  SETUP_GUIDES,
  SYNTH_FORM_FACTORS,
  getComplementarySynthFormFactor,
  getDefaultSubsection,
  getDefaultVariation,
  getGuideById,
  getScenarioById,
  getSectionById,
  normalizeSynthFormFactor,
} from '../sections.js';
import {
  computeBlendedProjectionMatrix,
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

function allPoseConfigsForGuide(guide) {
  const configs = [];
  for (const section of guide.sections) {
    if (section.isOverhead) {
      for (const scenario of guide.overheadScenarios) {
        for (const variation of scenario.variations) {
          configs.push({
            guideId: guide.id,
            sectionId: section.id,
            scenarioId: scenario.id,
            variationId: variation.id,
          });
        }
      }
    } else if (section.subsections.length) {
      for (const sub of section.subsections) {
        configs.push({
          guideId: guide.id,
          sectionId: section.id,
          subsectionId: sub.id,
        });
        if (section.detailView) {
          configs.push({
            guideId: guide.id,
            sectionId: section.id,
            subsectionId: sub.id,
            detailActive: true,
          });
        }
      }
    } else {
      configs.push({ guideId: guide.id, sectionId: section.id });
      if (section.detailView) {
        configs.push({
          guideId: guide.id,
          sectionId: section.id,
          detailActive: true,
        });
      }
    }
  }
  return configs;
}

function allPoseConfigs() {
  return SETUP_GUIDES.flatMap((guide) => allPoseConfigsForGuide(guide));
}

describe('setup sections, guides, and sceneState', () => {
  it('defines both guides, all sections, subsections, scenarios, variations, and form factors', () => {
    expect(SETUP_GUIDES.map((g) => g.id)).toEqual([
      'single-synth',
      'dual-synth-ipad',
    ]);
    expect(getGuideById('unknown').id).toBe('single-synth');
    expect(getGuideById('dual-synth-ipad').number).toBe('02');

    expect(SECTIONS.map((s) => s.id)).toEqual([
      'parts',
      'usb',
      'midi',
      'live',
      'overhead',
    ]);
    expect(SECTIONS[0].subsections.map((s) => s.id)).toEqual([
      'inventory',
      'adapter-check',
    ]);
    expect(SECTIONS[1].subsections).toEqual([]);
    expect(SECTIONS[1].detailView).toEqual({
      id: 'usb-port-3d',
      label: '3D USB Detail',
      trigger: 'clickable',
    });
    expect(SECTIONS[2].subsections.map((s) => s.id)).toEqual([
      'out-to-in',
      'in-to-out',
      'pin-check-3d',
    ]);
    expect(SECTIONS[2].subsections[2].isDetail).toBe(true);
    expect(SECTIONS[2].detailView).toEqual({
      id: 'rear-din-3d',
      label: '3D Rear View',
      trigger: 'clickable',
    });
    expect(SECTIONS[3].subsections.map((s) => s.id)).toEqual([
      'direct-audio',
      'open-screen',
    ]);
    expect(SECTIONS[3].detailView).toEqual({
      id: 'live-desk-3d',
      label: '3D Desk View',
      trigger: 'clickable',
    });
    expect(SECTIONS[4].isOverhead).toBe(true);

    expect(DUAL_SYNTH_SECTIONS.map((s) => s.id)).toEqual([
      'parts',
      'usb',
      'midi',
      'ipad',
      'overhead',
    ]);
    expect(DUAL_SYNTH_SECTIONS[0].subsections.map((s) => s.id)).toEqual([
      'inventory',
      'adapter-check',
    ]);
    expect(DUAL_SYNTH_SECTIONS[2].subsections.map((s) => s.id)).toEqual([
      'synth1-port1',
      'synth2-port2',
      'pin-check-3d',
    ]);
    expect(DUAL_SYNTH_SECTIONS[2].subsections[2].isDetail).toBe(true);
    expect(DUAL_SYNTH_SECTIONS[3].subsections.map((s) => s.id)).toEqual([
      'pair-ipad',
      'auto-follow',
    ]);

    expect(OVERHEAD_SCENARIOS.map((s) => s.id)).toEqual([
      'simple',
      'workstation',
    ]);
    expect(OVERHEAD_SCENARIOS[0].variations.map((v) => v.id)).toEqual([
      'single-computer',
      'wireless-tablet',
      'dedicated-host',
    ]);
    expect(OVERHEAD_SCENARIOS[1].variations.map((v) => v.id)).toEqual([
      'studio-single',
      'studio-tablet',
    ]);

    expect(DUAL_SYNTH_SCENARIOS.map((s) => s.id)).toEqual([
      'dual-simple',
      'dual-workstation',
    ]);
    expect(DUAL_SYNTH_SCENARIOS[0].variations.map((v) => v.id)).toEqual([
      'auto-follow',
      'split-screens',
      'compact-hub-ipad',
    ]);
    expect(DUAL_SYNTH_SCENARIOS[1].variations.map((v) => v.id)).toEqual([
      'daw-dual-ipad',
      'daw-compact-ipad',
    ]);

    expect(SYNTH_FORM_FACTORS.map((f) => f.id)).toEqual([
      'groovebox',
      'rack',
      'keyboard',
    ]);
    expect(normalizeSynthFormFactor('rack')).toBe('rack');
    expect(normalizeSynthFormFactor('keyboard')).toBe('keyboard');
    expect(normalizeSynthFormFactor('unknown')).toBe('groovebox');
    expect(getComplementarySynthFormFactor('groovebox')).toBe('rack');
    expect(getComplementarySynthFormFactor('rack')).toBe('keyboard');
    expect(getComplementarySynthFormFactor('keyboard')).toBe('groovebox');

    expect(getSectionById('midi').number).toBe('03');
    expect(getSectionById('ipad', 'dual-synth-ipad').number).toBe('04');
    expect(getDefaultSubsection('parts')).toBe('inventory');
    expect(getDefaultSubsection('usb')).toBeNull();
    expect(getScenarioById('workstation').number).toBe('B');
    expect(getScenarioById('dual-workstation', 'dual-synth-ipad').number).toBe(
      'B',
    );
    expect(getDefaultVariation('simple')).toBe('single-computer');
    expect(getDefaultVariation('dual-simple', 'dual-synth-ipad')).toBe(
      'auto-follow',
    );
  });

  it('includes every ACTOR_ID and CABLE_ID with valid 0..1 ranges in every pose across both guides', () => {
    const configs = allPoseConfigs();
    expect(configs.length).toBeGreaterThanOrEqual(30);

    for (const cfg of configs) {
      const pose = resolveScenePose(cfg);
      expect(pose.guideId).toBe(cfg.guideId);
      expect(pose.sectionId).toBe(cfg.sectionId);
      expect(Object.keys(pose.actors)).toEqual(ACTOR_IDS);
      expect(Object.keys(pose.cables)).toEqual(CABLE_IDS);

      for (const id of ACTOR_IDS) {
        const actor = pose.actors[id];
        expect(typeof actor.visible).toBe('boolean');
        expect(actor.opacity).toBeGreaterThanOrEqual(0);
        expect(actor.opacity).toBeLessThanOrEqual(1);
        expect(actor.position).toHaveLength(3);
        expect(['normal', 'active', 'ghost']).toContain(actor.emphasis);
      }

      for (const id of CABLE_IDS) {
        const cable = pose.cables[id];
        expect(cable.progress).toBeGreaterThanOrEqual(0);
        expect(cable.progress).toBeLessThanOrEqual(1);
        expect(cable.opacity).toBeGreaterThanOrEqual(0);
        expect(cable.opacity).toBeLessThanOrEqual(1);
        expect(['ink', 'accent', 'ghost']).toContain(cable.tone);
        expect(['none', 'forward', 'bidirectional']).toContain(cable.pulse);
        expect(typeof cable.dashed).toBe('boolean');
      }

      expect(pose.gridOpacity).toBeGreaterThanOrEqual(0);
      expect(pose.gridOpacity).toBeLessThanOrEqual(1);
      expect(typeof pose.synth2KnobSyncActive).toBe('boolean');

      // Single-synth guide never shows synth2 or second-synth cables
      if (pose.guideId === 'single-synth') {
        expect(pose.actors.synth2.visible).toBe(false);
        expect(pose.actors.synth2.opacity).toBe(0);
        expect(pose.actors.interface.variant).toBe('single');
        expect(pose.cables.din2OutToIn.progress).toBe(0);
        expect(pose.cables.din2InToOut.progress).toBe(0);
        expect(pose.cables.audio2Direct.progress).toBe(0);
        expect(pose.synth2KnobSyncActive).toBe(false);
      } else {
        expect(pose.actors.interface.variant).toBe('dual');
        expect(pose.actors.synth2.visible).toBe(true);
      }
    }

    const dedicated = resolveScenePose({
      sectionId: 'overhead',
      scenarioId: 'simple',
      variationId: 'dedicated-host',
    });
    expect(dedicated.actors.computer.variant).toBe('compact');
    expect(dedicated.gridOpacity).toBe(0.35);

    const dualCompact = resolveScenePose({
      guideId: 'dual-synth-ipad',
      sectionId: 'overhead',
      scenarioId: 'dual-simple',
      variationId: 'compact-hub-ipad',
    });
    expect(dualCompact.actors.computer.variant).toBe('compact');
    expect(dualCompact.wifiLink.active).toBe(true);

    expect(
      resolveScenePose({
        guideId: 'dual-synth-ipad',
        sectionId: 'parts',
        subsectionId: 'adapter-check',
      }).badAdapterVisible,
    ).toBe(true);
    expect(
      resolveScenePose({
        guideId: 'dual-synth-ipad',
        sectionId: 'ipad',
        subsectionId: 'auto-follow',
      }).synth2KnobSyncActive,
    ).toBe(true);
  });

  it('propagates synthFormFactor and synth2FormFactor cleanly across both guides', () => {
    for (const formFactor of SYNTH_FORM_FACTORS) {
      const complementary = getComplementarySynthFormFactor(formFactor.id);
      for (const cfg of allPoseConfigs()) {
        const pose = resolveScenePose({
          ...cfg,
          synthFormFactor: formFactor.id,
        });
        expect(pose.synthFormFactor).toBe(formFactor.id);
        expect(pose.actors.synth.variant).toBe(formFactor.id);
        expect(pose.synth2FormFactor).toBe(complementary);
        expect(pose.actors.synth2.variant).toBe(complementary);
      }
    }

    const explicitPair = resolveScenePose({
      guideId: 'dual-synth-ipad',
      sectionId: 'midi',
      synthFormFactor: 'keyboard',
      synth2FormFactor: 'keyboard',
    });
    expect(explicitPair.actors.synth.variant).toBe('keyboard');
    expect(explicitPair.actors.synth2.variant).toBe('keyboard');
  });

  it('activates perspective detailActive on 02, 03 (incl. 03.c), and 04 in both guides', () => {
    for (const guide of SETUP_GUIDES) {
      for (const section of guide.sections) {
        const pose = resolveScenePose({
          guideId: guide.id,
          sectionId: section.id,
          detailActive: true,
        });
        if (section.detailView) {
          expect(pose.detailActive).toBe(true);
          expect(pose.camera.perspFactor).toBeGreaterThanOrEqual(0.88);
          expect(pose.camera.perspFactor).toBeLessThanOrEqual(0.9);
        } else {
          expect(pose.detailActive).toBe(false);
          expect(pose.camera.perspFactor).toBe(0);
        }
      }
    }

    // Guide 01: 03.c auto-detail
    const pinCheck = resolveScenePose({
      sectionId: 'midi',
      subsectionId: 'pin-check-3d',
      detailActive: false,
    });
    expect(pinCheck.detailActive).toBe(true);
    expect(pinCheck.camera.perspFactor).toBe(0.9);
    expect(pinCheck.camera.azimuthDeg).toBe(166);
    expect(pinCheck.camera.elevationDeg).toBe(14);
    expect(pinCheck.cables.dinOutToIn.progress).toBe(1);
    expect(pinCheck.cables.dinInToOut.progress).toBe(1);
    expect(pinCheck.cables.dinInToOut.tone).toBe('accent');
    expect(pinCheck.cables.dinInToOut.pulse).toBe('bidirectional');

    // Guide 02: 03.c auto-detail shows all 4 DIN crossovers
    const dualPinCheck = resolveScenePose({
      guideId: 'dual-synth-ipad',
      sectionId: 'midi',
      subsectionId: 'pin-check-3d',
      detailActive: false,
    });
    expect(dualPinCheck.detailActive).toBe(true);
    expect(dualPinCheck.camera.perspFactor).toBe(0.9);
    expect(dualPinCheck.camera.frustumHeight).toBe(4.35);
    expect(dualPinCheck.cables.dinOutToIn.progress).toBe(1);
    expect(dualPinCheck.cables.dinInToOut.progress).toBe(1);
    expect(dualPinCheck.cables.din2OutToIn.progress).toBe(1);
    expect(dualPinCheck.cables.din2InToOut.progress).toBe(1);

    // Guide 01 detail cameras
    expect(
      resolveScenePose({ sectionId: 'usb', detailActive: true }).camera,
    ).toEqual({
      target: [1.15, 0.24, 0.25],
      azimuthDeg: 28,
      elevationDeg: 16,
      distance: 5.2,
      frustumHeight: 2.35,
      perspFactor: 0.88,
    });
    expect(
      resolveScenePose({
        sectionId: 'live',
        subsectionId: 'direct-audio',
        detailActive: true,
      }).camera,
    ).toEqual({
      target: [-1.55, 0.28, -0.9],
      azimuthDeg: 142,
      elevationDeg: 18,
      distance: 5.8,
      frustumHeight: 2.85,
      perspFactor: 0.88,
    });
    expect(
      resolveScenePose({
        sectionId: 'live',
        subsectionId: 'open-screen',
        detailActive: true,
      }).camera,
    ).toEqual({
      target: [0.22, 0.32, 0.1],
      azimuthDeg: 22,
      elevationDeg: 15,
      distance: 6.4,
      frustumHeight: 3.55,
      perspFactor: 0.88,
    });

    // Guide 02 detail cameras
    expect(
      resolveScenePose({
        guideId: 'dual-synth-ipad',
        sectionId: 'usb',
        detailActive: true,
      }).camera,
    ).toEqual({
      target: [2.85, 0.26, 0.3],
      azimuthDeg: 28,
      elevationDeg: 16,
      distance: 5.2,
      frustumHeight: 2.5,
      perspFactor: 0.88,
    });
    expect(
      resolveScenePose({
        guideId: 'dual-synth-ipad',
        sectionId: 'ipad',
        detailActive: true,
      }).camera,
    ).toEqual({
      target: [0.05, 0.32, -0.4],
      azimuthDeg: 20,
      elevationDeg: 16,
      distance: 9.2,
      frustumHeight: 6.35,
      perspFactor: 0.88,
    });
  });

  it('computes Float32Array(16) blended projection matching ortho at 0 and preserving focus-plane NDC', () => {
    const aspect = 16 / 9;
    const frustumHeight = 4.2;
    const distance = 6.5;

    const ortho = computeBlendedProjectionMatrix({
      aspect,
      frustumHeight,
      distance,
      perspFactor: 0,
    });
    const nearZero = computeBlendedProjectionMatrix({
      aspect,
      frustumHeight,
      distance,
      perspFactor: 0.00005,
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
    expect(Array.from(nearZero)).toEqual(Array.from(ortho));
    expect(ortho[11]).toBe(0);
    expect(ortho[15]).toBe(1);

    const samplePoints = [
      [0, 0, -distance],
      [1.2, -0.7, -distance],
      [-2.1, 1.35, -distance],
    ];
    for (const [x, y, z] of samplePoints) {
      const [ox, oy] = projectPoint(ortho, x, y, z);
      const [mx, my] = projectPoint(mid, x, y, z);
      const [px, py] = projectPoint(full, x, y, z);
      expect(mx).toBeCloseTo(ox, 5);
      expect(my).toBeCloseTo(oy, 5);
      expect(px).toBeCloseTo(ox, 5);
      expect(py).toBeCloseTo(oy, 5);
    }
  });

  it('keeps the tablet/iPad 100% wireless across all poses and callouts in both guides', () => {
    for (const cfg of allPoseConfigs()) {
      const pose = resolveScenePose(cfg);
      if (pose.guideId === 'single-synth') {
        const expectWifi =
          pose.isOverhead &&
          (pose.variationId === 'wireless-tablet' ||
            pose.variationId === 'studio-tablet');
        expect(pose.wifiLink.active).toBe(expectWifi);
      } else {
        const expectWifi = pose.sectionId === 'ipad' || pose.isOverhead;
        expect(pose.wifiLink.active).toBe(expectWifi);
      }

      expect(pose.wifiLink.fromActor).toBe('computer');
      expect(pose.wifiLink.toActor).toBe('tablet');

      for (const callout of pose.callouts) {
        if (callout.actor === 'tablet') {
          expect(TABLET_ALLOWED_SOCKETS.has(callout.socket)).toBe(true);
        }
      }
    }
  });

  it('contains zero internal codenames or protocol jargon in any user-facing copy', () => {
    const strings = [
      ...collectStrings(SETUP_GUIDES),
      ...collectStrings(SYNTH_FORM_FACTORS),
    ];
    for (const cfg of allPoseConfigs()) {
      const pose = resolveScenePose(cfg);
      for (const callout of pose.callouts) {
        strings.push(callout.label);
        if (callout.sublabel) strings.push(callout.sublabel);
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
