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

describe('4-chapter setup storytelling sections and sceneState', () => {
  it('defines all 4 chapters, subsections, detail views, and form-factor helpers', () => {
    expect(SECTIONS.map((s) => s.id)).toEqual([
      'one-to-one',
      'dual-screens',
      'hub-routing',
      'studio-scale',
    ]);
    expect(SECTIONS[0].subsections.map((s) => s.id)).toEqual([
      'simple-link',
      'live-ui',
    ]);
    expect(SECTIONS[1].subsections.map((s) => s.id)).toEqual([
      'pair-second',
      'dual-sync',
    ]);
    expect(SECTIONS[2].subsections.map((s) => s.id)).toEqual([
      'hub-recall',
      'rear-hub-3d',
    ]);
    expect(SECTIONS[2].subsections[1].isDetail).toBe(true);
    expect(SECTIONS[3].subsections.map((s) => s.id)).toEqual([
      'dual-keyboards',
      'overhead-map',
      'overhead-with-ipad',
    ]);
    expect(SECTIONS[3].subsections[1].isOverhead).toBe(true);
    expect(SECTIONS[3].subsections[2].isOverhead).toBe(true);

    expect(getSectionById('hub-routing').number).toBe('03');
    expect(getDefaultSubsection('one-to-one')).toBe('simple-link');
    expect(getDefaultSubsection('studio-scale')).toBe('dual-keyboards');

    expect(SYNTH_FORM_FACTORS).toEqual([
      { id: 'groovebox', label: 'Groovebox', shortLabel: 'Groovebox' },
      { id: 'rack', label: 'Rack', shortLabel: 'Rack' },
      { id: 'keyboard', label: 'Keys', shortLabel: 'Keys' },
    ]);
    for (const section of SECTIONS) {
      expect(section.checks).toBeUndefined();
      expect(section.tip).toBeUndefined();
      for (const sub of section.subsections) {
        expect(sub.summary).toBeUndefined();
      }
    }
    expect(normalizeSynthFormFactor('rack')).toBe('rack');
    expect(normalizeSynthFormFactor('unknown')).toBe('groovebox');
    expect(getComplementarySynthFormFactor('groovebox')).toBe('rack');
    expect(getComplementarySynthFormFactor('rack')).toBe('keyboard');
    expect(getComplementarySynthFormFactor('keyboard')).toBe('groovebox');
  });

  it('includes all ACTOR_IDS and CABLE_IDS with valid ranges in every pose', () => {
    const configs = allPoseConfigs();
    expect(configs.length).toBeGreaterThanOrEqual(16);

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
        expect(typeof cable.dashed).toBe('boolean');
      }

      expect(typeof pose.synth2KnobSyncActive).toBe('boolean');
      expect(typeof pose.keys1Active).toBe('boolean');
      expect(typeof pose.keys2Active).toBe('boolean');
      expect(pose.gridOpacity).toBeGreaterThanOrEqual(0);
      expect(pose.gridOpacity).toBeLessThanOrEqual(1);
    }
  });

  it('propagates synthFormFactor and synth2FormFactor cleanly', () => {
    for (const formFactor of SYNTH_FORM_FACTORS) {
      const comp = getComplementarySynthFormFactor(formFactor.id);
      const pose = resolveScenePose({
        sectionId: 'dual-screens',
        synthFormFactor: formFactor.id,
      });
      expect(pose.synthFormFactor).toBe(formFactor.id);
      expect(pose.actors.synth.variant).toBe(formFactor.id);
      expect(pose.synth2FormFactor).toBe(comp);
      expect(pose.actors.synth2.variant).toBe(comp);
    }

    const explicit = resolveScenePose({
      sectionId: 'studio-scale',
      synthFormFactor: 'keyboard',
      synth2FormFactor: 'keyboard',
    });
    expect(explicit.actors.synth.variant).toBe('keyboard');
    expect(explicit.actors.synth2.variant).toBe('keyboard');
  });

  it('enforces 3D detail rules and keeps overhead plans strictly ortho', () => {
    // 03.b triggers 3D detail even when detailActive is false
    const rearHub = resolveScenePose({
      sectionId: 'hub-routing',
      subsectionId: 'rear-hub-3d',
      detailActive: false,
    });
    expect(rearHub.detailActive).toBe(true);
    expect(rearHub.camera.perspFactor).toBe(0.9);
    expect(rearHub.camera.azimuthDeg).toBe(176);
    expect(rearHub.camera.elevationDeg).toBe(30);
    expect(rearHub.camera.frustumHeight).toBe(5.1);
    expect(rearHub.actors.computer.opacity).toBeLessThanOrEqual(0.28);

    // Clickable detail works on 01, 02, 03.a, 04.a
    for (const cfg of [
      { sectionId: 'one-to-one', subsectionId: 'live-ui', detailActive: true },
      {
        sectionId: 'dual-screens',
        subsectionId: 'dual-sync',
        detailActive: true,
      },
      {
        sectionId: 'hub-routing',
        subsectionId: 'hub-recall',
        detailActive: true,
      },
      {
        sectionId: 'studio-scale',
        subsectionId: 'dual-keyboards',
        detailActive: true,
      },
    ]) {
      const pose = resolveScenePose(cfg);
      expect(pose.detailActive).toBe(true);
      expect(pose.camera.perspFactor).toBeGreaterThanOrEqual(0.88);
    }

    // 04.b and 04.c overhead stay locked to pure ortho
    for (const sub of ['overhead-map', 'overhead-with-ipad']) {
      const pose = resolveScenePose({
        sectionId: 'studio-scale',
        subsectionId: sub,
        detailActive: true,
      });
      expect(pose.isOverhead).toBe(true);
      expect(pose.detailActive).toBe(false);
      expect(pose.camera.perspFactor).toBe(0);
      expect(pose.camera.elevationDeg).toBe(89.5);
    }
  });

  it('maintains calm Braun pulse restraint, strategic cyan routing, and dual-keyboard finale', () => {
    // 01.b settled physical cables stop pulsing; audio is ghosted
    const liveOne = resolveScenePose({
      sectionId: 'one-to-one',
      subsectionId: 'live-ui',
    });
    expect(liveOne.cables.usb.tone).toBe('ink');
    expect(liveOne.cables.usb.pulse).toBe('none');
    expect(liveOne.cables.dinOutToIn.pulse).toBe('none');
    expect(liveOne.cables.dinInToOut.pulse).toBe('none');
    expect(liveOne.cables.audioDirect.tone).toBe('ghost');
    expect(liveOne.cables.audioDirect.pulse).toBe('none');
    expect(liveOne.knobSyncActive).toBe(true);

    // 02.b uses cyan Wi-Fi between Screen 1 and cable-free Screen 2
    const dualSync = resolveScenePose({
      sectionId: 'dual-screens',
      subsectionId: 'dual-sync',
    });
    expect(dualSync.wifiLink).toEqual({
      active: true,
      fromActor: 'computer',
      toActor: 'tablet',
      tone: 'cyan',
    });
    expect(dualSync.cables.usb.pulse).toBe('none');
    expect(dualSync.cables.dinOutToIn.pulse).toBe('none');
    expect(dualSync.synth2KnobSyncActive).toBe(true);

    // 03.a uses cyan dashed DAW virtual link
    const hub = resolveScenePose({
      sectionId: 'hub-routing',
      subsectionId: 'hub-recall',
    });
    expect(hub.cables.dawVirtual.tone).toBe('cyan');
    expect(hub.cables.dawVirtual.dashed).toBe(true);
    expect(hub.cables.usb.pulse).toBe('none');

    // 04.a/b move tablet out and show both larger master keyboards with cyan hub links
    for (const sub of ['dual-keyboards', 'overhead-map']) {
      const pose = resolveScenePose({
        sectionId: 'studio-scale',
        subsectionId: sub,
      });
      expect(pose.actors.largeKeys1.visible).toBe(true);
      expect(pose.actors.largeKeys2.visible).toBe(true);
      expect(pose.actors.tablet.visible).toBe(false);
      expect(pose.actors.tablet.opacity).toBe(0);
      expect(pose.wifiLink.active).toBe(false);
      expect(pose.cables.keys1Hub.tone).toBe('cyan');
      expect(pose.cables.keys2Hub.tone).toBe('cyan');
      expect(pose.keys1Active).toBe(true);
      expect(pose.keys2Active).toBe(true);
    }

    // 04.c brings wireless iPad sidecar back over cyan Wi-Fi
    const sidecar = resolveScenePose({
      sectionId: 'studio-scale',
      subsectionId: 'overhead-with-ipad',
    });
    expect(sidecar.actors.largeKeys1.visible).toBe(true);
    expect(sidecar.actors.largeKeys2.visible).toBe(true);
    expect(sidecar.actors.tablet.visible).toBe(true);
    expect(sidecar.actors.tablet.opacity).toBe(1);
    expect(sidecar.wifiLink.active).toBe(true);
    expect(sidecar.wifiLink.tone).toBe('cyan');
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

    for (const [x, y, z] of [
      [0, 0, -distance],
      [1.2, -0.7, -distance],
      [-2.1, 1.35, -distance],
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

  it('keeps the tablet 100% wireless and avoids all banned jargon', () => {
    const strings = [
      ...collectStrings(SECTIONS),
      ...collectStrings(SYNTH_FORM_FACTORS),
    ];

    for (const cfg of allPoseConfigs()) {
      const pose = resolveScenePose(cfg);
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

  it('computes responsive stage spread and scales desk spacing without overlaps', () => {
    // computeStageSpread bounds & monotonicity
    expect(computeStageSpread(undefined)).toBe(0);
    expect(computeStageSpread(NaN)).toBe(0);
    expect(computeStageSpread(0)).toBe(0);
    expect(computeStageSpread(390)).toBe(0);
    expect(computeStageSpread(560)).toBe(0);
    const s800 = computeStageSpread(800);
    expect(s800).toBeGreaterThan(0);
    expect(s800).toBeLessThan(1);
    expect(computeStageSpread(1160)).toBeCloseTo(1, 6);
    const s1500 = computeStageSpread(1500);
    expect(s1500).toBeGreaterThan(1);
    expect(s1500).toBeLessThan(1.25);
    expect(computeStageSpread(1800)).toBe(1.25);
    expect(computeStageSpread(3000)).toBe(1.25);

    // spread=0 matches default resolveScenePose identically
    for (const cfg of allPoseConfigs()) {
      expect(resolveScenePose({ ...cfg, spread: 0 })).toEqual(
        resolveScenePose(cfg),
      );
    }

    const distXZ = (a, b) =>
      Math.hypot(a.position[0] - b.position[0], a.position[2] - b.position[2]);

    // Check monotonic horizontal & depth expansion across all 4 chapters
    const pairsByChapter = [
      {
        cfg: { sectionId: 'one-to-one', subsectionId: 'live-ui' },
        pairs: [
          ['synth', 'computer'],
          ['synth', 'interface'],
          ['computer', 'audio'],
        ],
      },
      {
        cfg: { sectionId: 'dual-screens', subsectionId: 'dual-sync' },
        pairs: [
          ['synth', 'synth2'],
          ['synth', 'computer'],
          ['computer', 'tablet'],
        ],
      },
      {
        cfg: { sectionId: 'hub-routing', subsectionId: 'hub-recall' },
        pairs: [
          ['workstation', 'computer'],
          ['synth', 'synth2'],
          ['synth', 'computer'],
        ],
      },
      {
        cfg: { sectionId: 'studio-scale', subsectionId: 'overhead-with-ipad' },
        pairs: [
          ['synth', 'synth2'],
          ['largeKeys1', 'largeKeys2'],
          ['computer', 'synth'],
          ['computer', 'tablet'],
        ],
      },
    ];

    for (const { cfg, pairs } of pairsByChapter) {
      const p0 = resolveScenePose({ ...cfg, spread: 0 });
      const p06 = resolveScenePose({ ...cfg, spread: 0.6 });
      const p1 = resolveScenePose({ ...cfg, spread: 1.0 });
      const p125 = resolveScenePose({ ...cfg, spread: 1.25 });

      expect(p0.spread).toBe(0);
      expect(p06.spread).toBe(0.6);
      expect(p1.spread).toBe(1.0);
      expect(p125.spread).toBe(1.25);

      for (const [a, b] of pairs) {
        const d0 = distXZ(p0.actors[a], p0.actors[b]);
        const d06 = distXZ(p06.actors[a], p06.actors[b]);
        const d1 = distXZ(p1.actors[a], p1.actors[b]);
        const d125 = distXZ(p125.actors[a], p125.actors[b]);
        expect(d06).toBeGreaterThan(d0);
        expect(d1).toBeGreaterThan(d06);
        expect(d125).toBeGreaterThan(d1);
      }
    }

    // Approximate max chassis footprints for non-overlap check across all synth variants
    const footprint = (actorId, variant) => {
      if (actorId === 'synth' || actorId === 'synth2') {
        if (variant === 'keyboard') return [2.5, 1.4];
        if (variant === 'rack') return [2.1, 1.2];
        return [2.2, 1.65];
      }
      if (actorId === 'largeKeys1' || actorId === 'largeKeys2') {
        return [3.26, 1.22];
      }
      if (actorId === 'interface') return [1.44, 0.62];
      if (actorId === 'computer') return [1.7, 1.25];
      if (actorId === 'tablet') return [1.25, 0.85];
      if (actorId === 'audio') return [1.6, 0.9];
      return [1.8, 1.0];
    };

    for (const formFactor of SYNTH_FORM_FACTORS) {
      for (const s of [0, 0.6, 1.0, 1.25]) {
        const sidecar = resolveScenePose({
          sectionId: 'studio-scale',
          subsectionId: 'overhead-with-ipad',
          synthFormFactor: formFactor.id,
          spread: s,
        });
        expect(sidecar.actors.tablet.position[2]).toBeLessThanOrEqual(
          sidecar.actors.computer.position[2] - 1.5,
        );

        const visibleIds = ACTOR_IDS.filter((id) => sidecar.actors[id].visible);
        for (let i = 0; i < visibleIds.length; i += 1) {
          for (let j = i + 1; j < visibleIds.length; j += 1) {
            const idA = visibleIds[i];
            const idB = visibleIds[j];
            const a = sidecar.actors[idA];
            const b = sidecar.actors[idB];
            const [wA, dA] = footprint(idA, a.variant);
            const [wB, dB] = footprint(idB, b.variant);
            const overlapX =
              Math.abs(a.position[0] - b.position[0]) < (wA + wB) * 0.5;
            const overlapZ =
              Math.abs(a.position[2] - b.position[2]) < (dA + dB) * 0.5;
            expect(
              overlapX && overlapZ,
              `Overlap ${idA} & ${idB} (${formFactor.id}, spread=${s})`,
            ).toBe(false);
          }
        }
      }
    }
  });
});
