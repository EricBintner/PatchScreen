import {
  ACTOR_IDS,
  CABLE_IDS,
  getDefaultSubsection,
  getSectionById,
} from './sections.js';

function createBaseActors() {
  return {
    synth: {
      visible: false,
      opacity: 0,
      position: [-0.85, 0, 0.85],
      rotationYDeg: 0,
      emphasis: 'normal',
      variant: 'keyboard',
    },
    synth2: {
      visible: false,
      opacity: 0,
      position: [2.35, 0, 0.55],
      rotationYDeg: 0,
      emphasis: 'normal',
      variant: 'rack',
    },
    largeKeys1: {
      visible: false,
      opacity: 0,
      position: [-0.85, 0, 2.2],
      rotationYDeg: 0,
      emphasis: 'normal',
      variant: 'keyboard',
    },
    largeKeys2: {
      visible: false,
      opacity: 0,
      position: [2.35, 0, 2.25],
      rotationYDeg: 0,
      emphasis: 'normal',
      variant: 'keyboard',
    },
    interface: {
      visible: false,
      opacity: 0,
      position: [1.05, 0, -0.35],
      rotationYDeg: 0,
      emphasis: 'normal',
      variant: 'single',
    },
    computer: {
      visible: false,
      opacity: 0,
      position: [-0.85, 0, -1.35],
      rotationYDeg: 0,
      emphasis: 'normal',
      variant: 'laptop',
    },
    tablet: {
      visible: false,
      opacity: 0,
      position: [2.35, 0, -1.25],
      rotationYDeg: -4,
      emphasis: 'normal',
      variant: 'default',
    },
    audio: {
      visible: false,
      opacity: 0,
      position: [-2.75, 0, -2.35],
      rotationYDeg: 0,
      emphasis: 'ghost',
      variant: 'default',
    },
    workstation: {
      visible: false,
      opacity: 0,
      position: [-4.55, 0, -0.65],
      rotationYDeg: 0,
      emphasis: 'ghost',
      variant: 'default',
    },
  };
}

function createBaseCables() {
  return {
    usb: {
      progress: 0,
      opacity: 0,
      tone: 'ink',
      pulse: 'none',
      dashed: false,
    },
    dinOutToIn: {
      progress: 0,
      opacity: 0,
      tone: 'ink',
      pulse: 'none',
      dashed: false,
    },
    dinInToOut: {
      progress: 0,
      opacity: 0,
      tone: 'ink',
      pulse: 'none',
      dashed: false,
    },
    din2OutToIn: {
      progress: 0,
      opacity: 0,
      tone: 'ink',
      pulse: 'none',
      dashed: false,
    },
    din2InToOut: {
      progress: 0,
      opacity: 0,
      tone: 'ink',
      pulse: 'none',
      dashed: false,
    },
    keys1Hub: {
      progress: 0,
      opacity: 0,
      tone: 'cyan',
      pulse: 'none',
      dashed: false,
    },
    keys2Hub: {
      progress: 0,
      opacity: 0,
      tone: 'cyan',
      pulse: 'none',
      dashed: false,
    },
    audioDirect: {
      progress: 0,
      opacity: 0,
      tone: 'ghost',
      pulse: 'none',
      dashed: false,
    },
    audio2Direct: {
      progress: 0,
      opacity: 0,
      tone: 'ghost',
      pulse: 'none',
      dashed: false,
    },
    dawVirtual: {
      progress: 0,
      opacity: 0,
      tone: 'cyan',
      pulse: 'none',
      dashed: true,
    },
  };
}

function setActor(actors, id, patch) {
  actors[id] = { ...actors[id], ...patch };
}

function setCable(cables, id, patch) {
  cables[id] = { ...cables[id], ...patch };
}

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

function normalizeSubsection(section, subsectionId) {
  if (!section.subsections.length) return null;
  const match = section.subsections.find((sub) => sub.id === subsectionId);
  return match ? match.id : getDefaultSubsection(section.id);
}

export function resolveScenePose({
  sectionId,
  subsectionId,
  detailActive = false,
  controllerVariant = 'keyboard',
  spread = 0,
} = {}) {
  const s = clampSpread(spread);
  const section = getSectionById(sectionId);
  const resolvedSectionId = section.id;
  const resolvedSubsectionId = normalizeSubsection(section, subsectionId);

  const activeSub = section.subsections.find(
    (sub) => sub.id === resolvedSubsectionId,
  );
  const hasClickableDetail = Boolean(section.detailView);
  const resolvedDetailActive =
    (hasClickableDetail && Boolean(detailActive)) ||
    Boolean(activeSub?.isDetail);

  const actors = createBaseActors();
  const cables = createBaseCables();

  let camera;
  const gridOpacity = 0;
  const screenActive = true;
  let knobSyncActive = true;
  let synth2KnobSyncActive = false;
  let keys2Active = false;
  let resolvedCtrl = controllerVariant === 'drumpad' ? 'drumpad' : 'keyboard';
  let wifiLink = {
    active: false,
    fromActor: 'computer',
    toActor: 'tablet',
    tone: 'cyan',
  };
  let callouts;

  if (resolvedSectionId === 'classic-synth') {
    setActor(actors, 'synth', {
      visible: true,
      opacity: 1,
      position: [lerp(-0.85, -1.3, s), 0, lerp(0.85, 1.42, s)],
      rotationYDeg: 0,
      emphasis: 'active',
    });
    setActor(actors, 'computer', {
      visible: true,
      opacity: 1,
      position: [lerp(-0.85, -1.3, s), 0, lerp(-1.35, -2.1, s)],
      rotationYDeg: 0,
      emphasis: 'active',
      variant: 'laptop',
    });
    setActor(actors, 'interface', {
      visible: true,
      opacity: 0.92,
      position: [lerp(1.05, 1.9, s), 0, lerp(-0.35, -0.2, s)],
      rotationYDeg: 0,
      emphasis: 'normal',
      variant: 'single',
    });
    setActor(actors, 'audio', {
      visible: true,
      opacity: 0.5,
      position: [lerp(-2.75, -3.75, s), 0, lerp(-2.35, -3.15, s)],
      rotationYDeg: 0,
      emphasis: 'ghost',
    });

    setCable(cables, 'usb', {
      progress: 1,
      opacity: 0.95,
      tone: 'ink',
      pulse: 'none',
    });
    setCable(cables, 'dinOutToIn', {
      progress: 1,
      opacity: 0.96,
      tone: 'accent',
      pulse: 'forward',
    });
    setCable(cables, 'dinInToOut', {
      progress: 1,
      opacity: 0.88,
      tone: 'ink',
      pulse: 'none',
    });
    setCable(cables, 'audioDirect', {
      progress: 1,
      opacity: 0.45,
      tone: 'ghost',
      pulse: 'none',
    });

    camera = resolvedDetailActive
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

    callouts = [
      {
        id: 'cs-screen',
        label: 'Main Synth · MIDI Hub',
        sublabel: '',
        actor: 'computer',
        socket: 'screen',
        offset: [0.45, 0.72, -0.1],
        tone: 'accent',
      },
      {
        id: 'cs-audio',
        label: 'Direct Audio',
        sublabel: '',
        actor: 'audio',
        socket: 'top',
        offset: [-0.58, 0.14, 0],
        tone: 'ink',
      },
    ];
  } else if (resolvedSectionId === 'local-devices') {
    resolvedCtrl = resolvedSubsectionId === 'rack-pad' ? 'drumpad' : 'keyboard';

    const colX = lerp(2.35, 3.45, s);
    const synthZ = lerp(0.55, 0.98, s);
    const keysZ = lerp(2.25, 3.15, s);

    setActor(actors, 'synth', {
      visible: true,
      opacity: 1,
      position: [-colX, 0, synthZ],
      rotationYDeg: 0,
      emphasis: 'active',
    });
    setActor(actors, 'computer', {
      visible: true,
      opacity: 1,
      position: [-colX, 0, lerp(-1.45, -2.2, s)],
      rotationYDeg: 4,
      emphasis: 'active',
      variant: 'laptop',
    });
    setActor(actors, 'interface', {
      visible: true,
      opacity: 0.92,
      position: [0, 0, lerp(-0.3, -0.15, s)],
      rotationYDeg: 0,
      emphasis: 'normal',
      variant: 'dual',
    });
    setActor(actors, 'synth2', {
      visible: true,
      opacity: 1,
      position: [colX, 0, synthZ],
      rotationYDeg: 0,
      emphasis: 'active',
    });
    setActor(actors, 'tablet', {
      visible: true,
      opacity: 1,
      position: [colX + lerp(0.18, 0.28, s), 0, lerp(-1.62, -2.38, s)],
      rotationYDeg: -4,
      emphasis: 'active',
    });
    setActor(actors, 'largeKeys2', {
      visible: true,
      opacity: 0.5,
      position: [colX, 0, keysZ],
      rotationYDeg: 0,
      emphasis: 'ghost',
      variant: resolvedCtrl,
    });

    setCable(cables, 'usb', {
      progress: 1,
      opacity: 0.95,
      tone: 'ink',
      pulse: 'none',
    });
    setCable(cables, 'dinOutToIn', {
      progress: 1,
      opacity: 0.95,
      tone: 'accent',
      pulse: 'none',
    });
    setCable(cables, 'dinInToOut', {
      progress: 1,
      opacity: 0.88,
      tone: 'ink',
      pulse: 'none',
    });
    setCable(cables, 'din2OutToIn', {
      progress: 1,
      opacity: 0.95,
      tone: 'accent',
      pulse: 'forward',
    });
    setCable(cables, 'din2InToOut', {
      progress: 1,
      opacity: 0.88,
      tone: 'ink',
      pulse: 'none',
    });
    setCable(cables, 'keys2Hub', {
      progress: 1,
      opacity: 0.5,
      tone: 'cyan',
      pulse: 'none',
    });

    synth2KnobSyncActive = true;
    keys2Active = true;
    wifiLink = {
      active: true,
      fromActor: 'computer',
      toActor: 'tablet',
      tone: 'cyan',
    };

    camera = resolvedDetailActive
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

    callouts = [
      {
        id: 'ld-s1',
        label: 'Main Synth · MIDI Hub',
        sublabel: '',
        actor: 'computer',
        socket: 'screen',
        offset: [0, 0.56, -0.1],
        tone: 'accent',
      },
      {
        id: 'ld-s2',
        label: 'Aux Synth · Wireless',
        sublabel: '',
        actor: 'tablet',
        socket: 'top',
        offset: [0, 0.58, -0.15],
        tone: 'cyan',
      },
    ];
  } else {
    // daw-workflow
    const isRearDetail = resolvedSubsectionId === 'rear-ports-3d';

    const colX = lerp(2.35, 3.35, s);
    const synthZ = lerp(0.55, 0.98, s);
    const keysZ = lerp(2.25, 3.15, s);

    setActor(actors, 'synth', {
      visible: true,
      opacity: 1,
      position: [-colX, 0, synthZ],
      rotationYDeg: 0,
      emphasis: 'active',
    });
    setActor(actors, 'computer', {
      visible: true,
      opacity: isRearDetail ? 0.24 : 1,
      position: [-colX, 0, lerp(-1.45, -2.2, s)],
      rotationYDeg: 4,
      emphasis: 'active',
      variant: 'laptop',
    });
    setActor(actors, 'interface', {
      visible: true,
      opacity: 1,
      position: [0, 0, lerp(-0.3, -0.15, s)],
      rotationYDeg: 0,
      emphasis: 'active',
      variant: 'dual',
    });
    setActor(actors, 'synth2', {
      visible: true,
      opacity: 1,
      position: [colX, 0, synthZ],
      rotationYDeg: 0,
      emphasis: 'active',
    });
    setActor(actors, 'tablet', {
      visible: true,
      opacity: isRearDetail ? 0.24 : 1,
      position: [colX + lerp(0.18, 0.28, s), 0, lerp(-1.62, -2.38, s)],
      rotationYDeg: -4,
      emphasis: 'active',
    });
    setActor(actors, 'workstation', {
      visible: true,
      opacity: isRearDetail ? 0.24 : 0.5,
      position: [lerp(-4.55, -6.2, s), 0, lerp(-0.65, -0.85, s)],
      rotationYDeg: 0,
      emphasis: 'ghost',
    });
    setActor(actors, 'largeKeys2', {
      visible: true,
      opacity: isRearDetail ? 0.24 : 0.5,
      position: [colX, 0, keysZ],
      rotationYDeg: 0,
      emphasis: 'ghost',
      variant: resolvedCtrl,
    });

    setCable(cables, 'usb', {
      progress: 1,
      opacity: 0.95,
      tone: 'ink',
      pulse: 'none',
    });
    setCable(cables, 'dinOutToIn', {
      progress: 1,
      opacity: 0.96,
      tone: 'accent',
      pulse: 'forward',
    });
    setCable(cables, 'dinInToOut', {
      progress: 1,
      opacity: 0.88,
      tone: 'ink',
      pulse: 'none',
    });
    setCable(cables, 'din2OutToIn', {
      progress: 1,
      opacity: 0.96,
      tone: 'accent',
      pulse: 'forward',
    });
    setCable(cables, 'din2InToOut', {
      progress: 1,
      opacity: 0.88,
      tone: 'ink',
      pulse: 'none',
    });
    setCable(cables, 'dawVirtual', {
      progress: 1,
      opacity: isRearDetail ? 0.25 : 0.5,
      tone: 'cyan',
      pulse: 'none',
      dashed: true,
    });
    setCable(cables, 'keys2Hub', {
      progress: 1,
      opacity: isRearDetail ? 0.22 : 0.5,
      tone: 'cyan',
      pulse: 'none',
    });

    knobSyncActive = !isRearDetail;
    synth2KnobSyncActive = !isRearDetail;
    keys2Active = !isRearDetail;
    wifiLink = {
      active: !isRearDetail,
      fromActor: 'computer',
      toActor: 'tablet',
      tone: 'cyan',
    };

    camera = isRearDetail
      ? {
          target: [0, 0.28, lerp(-0.25, -0.1, s)],
          azimuthDeg: 176,
          elevationDeg: 30,
          distance: lerp(7.9, 9.7, s),
          frustumHeight: lerp(5.2, 6.45, s),
          perspFactor: 0.9,
        }
      : resolvedDetailActive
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

    callouts = isRearDetail
      ? [
          {
            id: 'dw-p1',
            label: 'Main Synth',
            sublabel: '',
            actor: 'synth',
            socket: 'midiOut',
            offset: [0.15, 0.65, -0.2],
            tone: 'accent',
          },
          {
            id: 'dw-p2',
            label: 'Aux Synth',
            sublabel: '',
            actor: 'synth2',
            socket: 'midiOut',
            offset: [-0.15, 0.65, -0.2],
            tone: 'accent',
          },
        ]
      : [
          {
            id: 'dw-daw',
            label: 'DAW',
            sublabel: '',
            actor: 'workstation',
            socket: 'top',
            offset: [-0.28, 0.34, 0],
            tone: 'ink',
          },
          {
            id: 'dw-hub',
            label: 'Main Synth · MIDI Hub',
            sublabel: '',
            actor: 'computer',
            socket: 'top',
            offset: [0.42, 0.68, -0.15],
            tone: 'accent',
          },
          {
            id: 'dw-ipad',
            label: 'Aux Synth · Wireless',
            sublabel: '',
            actor: 'tablet',
            socket: 'top',
            offset: [-0.35, 0.58, -0.15],
            tone: 'cyan',
          },
        ];
  }

  // Fixed curated progressive cast
  actors.synth.variant = 'keyboard';
  actors.synth2.variant = 'rack';

  for (const id of ACTOR_IDS) {
    actors[id].opacity = clamp01(actors[id].opacity);
  }
  for (const id of CABLE_IDS) {
    cables[id].progress = clamp01(cables[id].progress);
    cables[id].opacity = clamp01(cables[id].opacity);
  }

  return {
    sectionId: resolvedSectionId,
    subsectionId: resolvedSubsectionId,
    detailActive: resolvedDetailActive,
    isOverhead: false,
    spread: s,
    controllerVariant: resolvedCtrl,
    synth2KnobSyncActive,
    keys1Active: false,
    keys2Active,
    camera,
    gridOpacity,
    screenActive,
    knobSyncActive,
    wifiLink,
    actors,
    cables,
    callouts,
  };
}

export function computeBlendedProjectionMatrix({
  aspect,
  frustumHeight,
  distance,
  near = 0.5,
  far = 80,
  perspFactor = 0,
}) {
  const safeAspect = Math.max(aspect || 1, 0.0001);
  const halfH = Math.max(frustumHeight || 1, 0.0001) * 0.5;
  const halfW = halfH * safeAspect;
  const safeDist = Math.max(distance || 1, 0.0001);
  const depthRange = Math.max(far - near, 0.0001);

  const ortho = new Float32Array(16);
  ortho[0] = 1 / halfW;
  ortho[5] = 1 / halfH;
  ortho[10] = -2 / depthRange;
  ortho[14] = -(far + near) / depthRange;
  ortho[15] = 1;

  const t = clamp01(perspFactor);
  if (t <= 0.0001) {
    return ortho;
  }

  const persp = new Float32Array(16);
  const f = safeDist / halfH;
  persp[0] = f / safeAspect;
  persp[5] = f;
  persp[10] = -(far + near) / depthRange;
  persp[11] = -1;
  persp[14] = -(2 * far * near) / depthRange;
  persp[15] = 0;

  if (t >= 0.9999) {
    return persp;
  }

  const out = new Float32Array(16);
  const inv = 1 - t;
  for (let i = 0; i < 16; i += 1) {
    out[i] = ortho[i] * inv + persp[i] * t;
  }
  return out;
}
