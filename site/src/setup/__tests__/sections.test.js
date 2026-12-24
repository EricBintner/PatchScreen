import { describe, expect, it } from 'vitest';
import {
  ACTOR_IDS,
  CABLE_IDS,
  OVERHEAD_SCENARIOS,
  SECTIONS,
  SYNTH_FORM_FACTORS,
  getDefaultSubsection,
  getDefaultVariation,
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

function allPoseConfigs() {
  const configs = [];
  for (const section of SECTIONS) {
    if (section.isOverhead) {
      for (const scenario of OVERHEAD_SCENARIOS) {
        for (const variation of scenario.variations) {
          configs.push({
            sectionId: section.id,
            scenarioId: scenario.id,
            variationId: variation.id,
          });
        }
      }
    } else if (section.subsections.length) {
      for (const sub of section.subsections) {
        configs.push({
          sectionId: section.id,
          subsectionId: sub.id,
        });
        if (section.detailView) {
          configs.push({
            sectionId: section.id,
            subsectionId: sub.id,
            detailActive: true,
          });
        }
      }
    } else {
      configs.push({ sectionId: section.id });
      if (section.detailView) {
        configs.push({ sectionId: section.id, detailActive: true });
      }
    }
  }
  return configs;
}

describe('setup sections and sceneState', () => {
  it('defines all 5 sections, subsections, 2 scenarios, and 5 variations', () => {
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

    expect(SYNTH_FORM_FACTORS.map((f) => f.id)).toEqual([
      'groovebox',
      'rack',
      'keyboard',
    ]);
    expect(normalizeSynthFormFactor('rack')).toBe('rack');
    expect(normalizeSynthFormFactor('keyboard')).toBe('keyboard');
    expect(normalizeSynthFormFactor('unknown')).toBe('groovebox');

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

    expect(getSectionById('midi').number).toBe('03');
    expect(getDefaultSubsection('parts')).toBe('inventory');
    expect(getDefaultSubsection('usb')).toBeNull();
    expect(getScenarioById('workstation').number).toBe('B');
    expect(getDefaultVariation('simple')).toBe('single-computer');
  });

  it('includes every ACTOR_ID and CABLE_ID with valid 0..1 ranges in every pose', () => {
    const configs = allPoseConfigs();
    expect(configs.length).toBeGreaterThanOrEqual(12);

    for (const cfg of configs) {
      const pose = resolveScenePose(cfg);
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
    }

    const dedicated = resolveScenePose({
      sectionId: 'overhead',
      scenarioId: 'simple',
      variationId: 'dedicated-host',
    });
    expect(dedicated.actors.computer.variant).toBe('compact');
    expect(dedicated.gridOpacity).toBe(0.35);
    expect(resolveScenePose({ sectionId: 'parts' }).gridOpacity).toBe(0);
    expect(
      resolveScenePose({ sectionId: 'parts', subsectionId: 'adapter-check' })
        .badAdapterVisible,
    ).toBe(true);
    expect(
      resolveScenePose({ sectionId: 'live', subsectionId: 'open-screen' })
        .knobSyncActive,
    ).toBe(true);
  });

  it('propagates synthFormFactor to every resolved pose and actors.synth.variant', () => {
    for (const formFactor of SYNTH_FORM_FACTORS) {
      for (const cfg of allPoseConfigs()) {
        const pose = resolveScenePose({
          ...cfg,
          synthFormFactor: formFactor.id,
        });
        expect(pose.synthFormFactor).toBe(formFactor.id);
        expect(pose.actors.synth.variant).toBe(formFactor.id);
      }
    }

    const fallbackPose = resolveScenePose({
      sectionId: 'parts',
      synthFormFactor: 'invalid-model',
    });
    expect(fallbackPose.synthFormFactor).toBe('groovebox');
    expect(fallbackPose.actors.synth.variant).toBe('groovebox');
  });

  it('activates perspective detailActive on usb, midi (incl. 03.c), and live only', () => {
    for (const section of SECTIONS) {
      const pose = resolveScenePose({
        sectionId: section.id,
        detailActive: true,
      });
      if (
        section.id === 'usb' ||
        section.id === 'midi' ||
        section.id === 'live'
      ) {
        expect(pose.detailActive).toBe(true);
        expect(pose.camera.perspFactor).toBeGreaterThanOrEqual(0.88);
        expect(pose.camera.perspFactor).toBeLessThanOrEqual(0.9);
      } else {
        expect(pose.detailActive).toBe(false);
        expect(pose.camera.perspFactor).toBe(0);
      }
    }

    // 03.c timeline-triggered detail view activates even when detailActive=false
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

    // usb detail camera
    const usbDetail = resolveScenePose({
      sectionId: 'usb',
      detailActive: true,
    });
    expect(usbDetail.camera).toEqual({
      target: [1.15, 0.24, 0.25],
      azimuthDeg: 28,
      elevationDeg: 16,
      distance: 5.2,
      frustumHeight: 2.35,
      perspFactor: 0.88,
    });

    // live direct-audio (04.a) and open-screen (04.b) detail cameras
    const liveAudioDetail = resolveScenePose({
      sectionId: 'live',
      subsectionId: 'direct-audio',
      detailActive: true,
    });
    expect(liveAudioDetail.camera).toEqual({
      target: [-1.55, 0.28, -0.9],
      azimuthDeg: 142,
      elevationDeg: 18,
      distance: 5.8,
      frustumHeight: 2.85,
      perspFactor: 0.88,
    });

    const liveScreenDetail = resolveScenePose({
      sectionId: 'live',
      subsectionId: 'open-screen',
      detailActive: true,
    });
    expect(liveScreenDetail.camera).toEqual({
      target: [0.22, 0.32, 0.1],
      azimuthDeg: 22,
      elevationDeg: 15,
      distance: 6.4,
      frustumHeight: 3.55,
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

  it('keeps the tablet 100% wireless across all poses and callouts', () => {
    const configs = allPoseConfigs();
    for (const cfg of configs) {
      const pose = resolveScenePose(cfg);
      const expectWifi =
        pose.isOverhead &&
        (pose.variationId === 'wireless-tablet' ||
          pose.variationId === 'studio-tablet');
      expect(pose.wifiLink.active).toBe(expectWifi);

      for (const callout of pose.callouts) {
        if (callout.actor === 'tablet') {
          expect(TABLET_ALLOWED_SOCKETS.has(callout.socket)).toBe(true);
        }
      }
    }
  });

  it('contains zero internal codenames or protocol jargon in user-facing copy', () => {
    const strings = [
      ...collectStrings(SECTIONS),
      ...collectStrings(OVERHEAD_SCENARIOS),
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
