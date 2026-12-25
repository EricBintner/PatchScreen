import {
  ACTOR_IDS,
  CABLE_IDS,
  getComplementarySynthFormFactor,
  getDefaultSubsection,
  getSectionById,
  normalizeSynthFormFactor,
} from './sections.js';

function createBaseActors() {
  return {
    synth: {
      visible: false,
      opacity: 0,
      position: [-0.85, 0, 0.85],
      rotationYDeg: 0,
      emphasis: 'normal',
      variant: 'groovebox',
    },
    synth2: {
      visible: false,
      opacity: 0,
      position: [2.35, 0, 0.85],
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
  synthFormFactor = 'groovebox',
  synth2FormFactor,
  spread = 0,
} = {}) {
  const s = clampSpread(spread);
  const section = getSectionById(sectionId);
  const resolvedSectionId = section.id;
  let resolvedSubsectionId = normalizeSubsection(section, subsectionId);
  const resolvedSynthFormFactor = normalizeSynthFormFactor(synthFormFactor);
  const resolvedSynth2FormFactor = synth2FormFactor
    ? normalizeSynthFormFactor(synth2FormFactor)
    : getComplementarySynthFormFactor(resolvedSynthFormFactor);

  const activeSub = section.subsections.find(
    (sub) => sub.id === resolvedSubsectionId,
  );
  const isOverhead = Boolean(activeSub?.isOverhead || section.isOverhead);
  const hasClickableDetail = Boolean(section.detailView) && !isOverhead;
  const resolvedDetailActive =
    !isOverhead &&
    ((hasClickableDetail && Boolean(detailActive)) ||
      Boolean(activeSub?.isDetail));

  const actors = createBaseActors();
  const cables = createBaseCables();

  let camera;
  let gridOpacity = 0;
  const screenActive = true;
  let knobSyncActive = true;
  let synth2KnobSyncActive = false;
  let keys1Active;
  let keys2Active = false;
  let wifiLink = {
    active: false,
    fromActor: 'computer',
    toActor: 'tablet',
    tone: 'cyan',
  };
  let callouts;

  if (resolvedSectionId === 'classic-synth') {
    let showKeys1 = false;
    let keys1Variant = 'keyboard';

    if (resolvedSubsectionId === 'controller-pad') {
      showKeys1 = true;
      keys1Variant = 'drumpad';
    } else if (
      resolvedSubsectionId === 'controller-keys' ||
      resolvedSynthFormFactor === 'rack'
    ) {
      showKeys1 = true;
      keys1Variant = 'keyboard';
      if (
        resolvedSynthFormFactor === 'rack' &&
        resolvedSubsectionId === 'controller-auto'
      ) {
        resolvedSubsectionId = 'controller-keys';
      }
    }

    setActor(actors, 'synth', {
      visible: true,
      opacity: 1,
      position: [
        lerp(-0.85, -1.3, s),
        0,
        showKeys1 ? lerp(0.5, 0.9, s) : lerp(0.85, 1.42, s),
      ],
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
    setActor(actors, 'largeKeys1', {
      visible: showKeys1,
      opacity: showKeys1 ? 0.5 : 0,
      position: [lerp(-0.85, -1.3, s), 0, lerp(2.2, 3.1, s)],
      rotationYDeg: 0,
      emphasis: 'ghost',
      variant: keys1Variant,
    });

    setCable(cables, 'usb', {
      progress: 1,
      opacity: 0.88,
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
    setCable(cables, 'keys1Hub', {
      progress: showKeys1 ? 1 : 0,
      opacity: showKeys1 ? 0.5 : 0,
      tone: 'cyan',
      pulse: 'none',
    });

    keys1Active = showKeys1;

    camera = resolvedDetailActive
      ? {
          target: [lerp(-0.45, -0.6, s), 0.34, showKeys1 ? 0.2 : -0.15],
          azimuthDeg: 24,
          elevationDeg: 17,
          distance: lerp(showKeys1 ? 7.8 : 6.8, showKeys1 ? 9.4 : 8.2, s),
          frustumHeight: lerp(
            showKeys1 ? 4.55 : 3.85,
            showKeys1 ? 5.55 : 4.75,
            s,
          ),
          perspFactor: 0.88,
        }
      : {
          target: [lerp(-0.55, -0.75, s), 0.34, showKeys1 ? 0.15 : -0.25],
          azimuthDeg: 22,
          elevationDeg: 27,
          distance: lerp(12.5, 14.5, s),
          frustumHeight: lerp(
            showKeys1 ? 6.0 : 5.3,
            showKeys1 ? 7.15 : 6.25,
            s,
          ),
          perspFactor: 0,
        };

    callouts = [
      {
        id: 'cs-screen',
        label: '1:1 Filter UI',
        sublabel: '',
        actor: 'computer',
        socket: 'screen',
        offset: [0.15, 0.62, -0.1],
        tone: 'accent',
      },
      {
        id: 'cs-audio',
        label: 'Direct Audio',
        sublabel: '',
        actor: 'audio',
        socket: 'top',
        offset: [-0.45, 0.25, -0.05],
        tone: 'ink',
      },
    ];

    if (showKeys1) {
      callouts.push({
        id: 'cs-ctrl',
        label: keys1Variant === 'drumpad' ? 'Drum Pad' : 'MIDI Keys',
        sublabel: '',
        actor: 'largeKeys1',
        socket: 'top',
        offset: [0, 0.25, 0.72],
        tone: 'ink',
      });
    }
  } else if (resolvedSectionId === 'local-devices') {
    const padMode = resolvedSubsectionId === 'rack-pad';
    const ctrlVariant = padMode ? 'drumpad' : 'keyboard';
    let showKeys1 = false;
    let showKeys2 = false;

    if (resolvedSynthFormFactor === 'rack') {
      showKeys1 = true;
    } else if (resolvedSynth2FormFactor === 'rack') {
      showKeys2 = true;
    } else {
      showKeys2 = padMode;
    }

    const hasCtrl = showKeys1 || showKeys2;
    const colX = lerp(2.35, 3.45, s);
    const synthZ = hasCtrl ? lerp(0.55, 0.98, s) : lerp(0.85, 1.45, s);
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
      position: [-colX, 0, lerp(-1.35, -2.1, s)],
      rotationYDeg: isOverhead ? 0 : 4,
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
      position: [colX, 0, lerp(-1.25, -2.0, s)],
      rotationYDeg: isOverhead ? 0 : -4,
      emphasis: 'active',
    });
    setActor(actors, 'largeKeys1', {
      visible: showKeys1,
      opacity: showKeys1 ? 0.5 : 0,
      position: [-colX, 0, keysZ],
      rotationYDeg: 0,
      emphasis: 'ghost',
      variant: ctrlVariant,
    });
    setActor(actors, 'largeKeys2', {
      visible: showKeys2,
      opacity: showKeys2 ? 0.5 : 0,
      position: [colX, 0, keysZ],
      rotationYDeg: 0,
      emphasis: 'ghost',
      variant: ctrlVariant,
    });

    setCable(cables, 'usb', {
      progress: 1,
      opacity: 0.88,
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
    setCable(cables, 'keys1Hub', {
      progress: showKeys1 ? 1 : 0,
      opacity: showKeys1 ? 0.5 : 0,
      tone: 'cyan',
      pulse: 'none',
    });
    setCable(cables, 'keys2Hub', {
      progress: showKeys2 ? 1 : 0,
      opacity: showKeys2 ? 0.5 : 0,
      tone: 'cyan',
      pulse: 'none',
    });

    gridOpacity = isOverhead ? 0.36 : 0;
    synth2KnobSyncActive = true;
    keys1Active = showKeys1;
    keys2Active = showKeys2;
    wifiLink = {
      active: true,
      fromActor: 'computer',
      toActor: 'tablet',
      tone: 'cyan',
    };

    camera = isOverhead
      ? {
          target: [0, 0, hasCtrl ? lerp(0.35, 0.45, s) : -0.15],
          azimuthDeg: 0,
          elevationDeg: 89.5,
          distance: lerp(16, 18, s),
          frustumHeight: lerp(10.6, 12.8, s),
          perspFactor: 0,
        }
      : resolvedDetailActive
        ? {
            target: [0, 0.32, hasCtrl ? 0.25 : -0.15],
            azimuthDeg: 18,
            elevationDeg: 17,
            distance: lerp(9.6, 11.4, s),
            frustumHeight: lerp(5.3, 6.4, s),
            perspFactor: 0.88,
          }
        : {
            target: [0, 0.32, hasCtrl ? 0.25 : -0.15],
            azimuthDeg: 14,
            elevationDeg: 27,
            distance: lerp(14.2, 16.2, s),
            frustumHeight: lerp(6.7, 8.0, s),
            perspFactor: 0,
          };

    callouts = [
      {
        id: 'ld-s1',
        label: 'Synth 1 · Filter',
        sublabel: '',
        actor: 'computer',
        socket: 'screen',
        offset: [0, 0.56, -0.1],
        tone: 'accent',
      },
      {
        id: 'ld-s2',
        label: 'Synth 2 · Envelope',
        sublabel: '',
        actor: 'tablet',
        socket: 'top',
        offset: [0, 0.58, -0.15],
        tone: 'cyan',
      },
    ];

    if (showKeys1 || showKeys2) {
      callouts.push({
        id: 'ld-ctrl',
        label: ctrlVariant === 'drumpad' ? 'Drum Pad' : 'MIDI Keys',
        sublabel: '',
        actor: showKeys1 ? 'largeKeys1' : 'largeKeys2',
        socket: 'top',
        offset: [0, 0.25, isOverhead ? 1.15 : 0.72],
        tone: 'ink',
      });
    }
  } else {
    // daw-workflow
    const isRearDetail = resolvedSubsectionId === 'rear-ports-3d';
    let showKeys1 = false;
    let showKeys2 = false;
    let keys1Variant = 'keyboard';
    let keys2Variant = 'keyboard';

    if (resolvedSynthFormFactor === 'rack') {
      showKeys1 = true;
      keys1Variant = 'keyboard';
    } else if (resolvedSynth2FormFactor === 'rack') {
      showKeys2 = true;
      keys2Variant = 'keyboard';
    } else {
      showKeys2 = true;
      keys2Variant = 'drumpad';
    }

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
      position: [-colX, 0, lerp(-1.35, -2.1, s)],
      rotationYDeg: isOverhead ? 0 : 4,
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
      position: [colX, 0, lerp(-1.25, -2.0, s)],
      rotationYDeg: isOverhead ? 0 : -4,
      emphasis: 'active',
    });
    setActor(actors, 'workstation', {
      visible: true,
      opacity: isRearDetail ? 0.24 : 0.5,
      position: [lerp(-4.55, -6.2, s), 0, lerp(-0.65, -0.85, s)],
      rotationYDeg: 0,
      emphasis: 'ghost',
    });
    setActor(actors, 'largeKeys1', {
      visible: showKeys1,
      opacity: showKeys1 ? (isRearDetail ? 0.24 : 0.5) : 0,
      position: [-colX, 0, keysZ],
      rotationYDeg: 0,
      emphasis: 'ghost',
      variant: keys1Variant,
    });
    setActor(actors, 'largeKeys2', {
      visible: showKeys2,
      opacity: showKeys2 ? (isRearDetail ? 0.24 : 0.5) : 0,
      position: [colX, 0, keysZ],
      rotationYDeg: 0,
      emphasis: 'ghost',
      variant: keys2Variant,
    });

    setCable(cables, 'usb', {
      progress: 1,
      opacity: 0.9,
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
    setCable(cables, 'keys1Hub', {
      progress: showKeys1 ? 1 : 0,
      opacity: showKeys1 ? (isRearDetail ? 0.22 : 0.5) : 0,
      tone: 'cyan',
      pulse: 'none',
    });
    setCable(cables, 'keys2Hub', {
      progress: showKeys2 ? 1 : 0,
      opacity: showKeys2 ? (isRearDetail ? 0.22 : 0.5) : 0,
      tone: 'cyan',
      pulse: 'none',
    });

    gridOpacity = isOverhead ? 0.36 : 0;
    knobSyncActive = !isRearDetail;
    synth2KnobSyncActive = !isRearDetail;
    keys1Active = showKeys1 && !isRearDetail;
    keys2Active = showKeys2 && !isRearDetail;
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
      : isOverhead
        ? {
            target: [lerp(-0.75, -1.05, s), 0, lerp(0.35, 0.45, s)],
            azimuthDeg: 0,
            elevationDeg: 89.5,
            distance: lerp(16, 18, s),
            frustumHeight: lerp(11.4, 13.8, s),
            perspFactor: 0,
          }
        : resolvedDetailActive
          ? {
              target: [lerp(-0.85, -1.15, s), 0.32, 0.15],
              azimuthDeg: 20,
              elevationDeg: 17,
              distance: lerp(10.4, 12.4, s),
              frustumHeight: lerp(5.8, 7.0, s),
              perspFactor: 0.88,
            }
          : {
              target: [lerp(-0.85, -1.15, s), 0.34, 0.15],
              azimuthDeg: 16,
              elevationDeg: 28,
              distance: lerp(14.8, 16.8, s),
              frustumHeight: lerp(7.3, 8.75, s),
              perspFactor: 0,
            };

    if (isRearDetail) {
      callouts = [
        {
          id: 'dw-p1',
          label: 'Port 1',
          sublabel: '',
          actor: 'synth',
          socket: 'midiOut',
          offset: [0.15, 0.65, -0.2],
          tone: 'accent',
        },
        {
          id: 'dw-p2',
          label: 'Port 2',
          sublabel: '',
          actor: 'synth2',
          socket: 'midiOut',
          offset: [-0.15, 0.65, -0.2],
          tone: 'accent',
        },
      ];
    } else {
      const ctrlId = showKeys1 ? 'largeKeys1' : 'largeKeys2';
      const ctrlVariant = showKeys1 ? keys1Variant : keys2Variant;
      callouts = [
        {
          id: 'dw-daw',
          label: 'DAW',
          sublabel: '',
          actor: 'workstation',
          socket: 'top',
          offset: [0, 0.56, -0.1],
          tone: 'ink',
        },
        {
          id: 'dw-hub',
          label: '1:1 Synth UI',
          sublabel: '',
          actor: 'computer',
          socket: 'top',
          offset: [0.15, 0.56, -0.15],
          tone: 'accent',
        },
        {
          id: 'dw-ipad',
          label: 'Wireless UI',
          sublabel: '',
          actor: 'tablet',
          socket: 'top',
          offset: [0, 0.56, -0.15],
          tone: 'cyan',
        },
        {
          id: 'dw-ctrl',
          label: ctrlVariant === 'drumpad' ? 'Drum Pad' : 'MIDI Keys',
          sublabel: '',
          actor: ctrlId,
          socket: 'top',
          offset: [0, 0.25, isOverhead ? 1.15 : 0.72],
          tone: 'ink',
        },
      ];
    }
  }

  actors.synth.variant = resolvedSynthFormFactor;
  actors.synth2.variant = resolvedSynth2FormFactor;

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
    isOverhead,
    spread: s,
    synthFormFactor: resolvedSynthFormFactor,
    synth2FormFactor: resolvedSynth2FormFactor,
    synth2KnobSyncActive,
    keys1Active,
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
