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
      position: [-2.45, 0, 1.78],
      rotationYDeg: 0,
      emphasis: 'normal',
      variant: 'default',
    },
    largeKeys2: {
      visible: false,
      opacity: 0,
      position: [2.45, 0, 1.78],
      rotationYDeg: 0,
      emphasis: 'normal',
      variant: 'default',
    },
    interface: {
      visible: false,
      opacity: 0,
      position: [0.95, 0, -0.35],
      rotationYDeg: 0,
      emphasis: 'normal',
      variant: 'single',
    },
    computer: {
      visible: false,
      opacity: 0,
      position: [-0.85, 0, -1.25],
      rotationYDeg: 0,
      emphasis: 'normal',
      variant: 'laptop',
    },
    tablet: {
      visible: false,
      opacity: 0,
      position: [2.35, 0, -1.15],
      rotationYDeg: -5,
      emphasis: 'normal',
      variant: 'default',
    },
    audio: {
      visible: false,
      opacity: 0,
      position: [-2.8, 0, -1.35],
      rotationYDeg: 0,
      emphasis: 'ghost',
      variant: 'default',
    },
    workstation: {
      visible: false,
      opacity: 0,
      position: [-4.4, 0, -0.55],
      rotationYDeg: 0,
      emphasis: 'normal',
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
  const resolvedSubsectionId = normalizeSubsection(section, subsectionId);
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
  let screenActive;
  let knobSyncActive;
  let synth2KnobSyncActive = false;
  let keys1Active = false;
  let keys2Active = false;
  let wifiLink = {
    active: false,
    fromActor: 'computer',
    toActor: 'tablet',
    tone: 'cyan',
  };
  let callouts;

  if (resolvedSectionId === 'one-to-one') {
    const isLive = resolvedSubsectionId === 'live-ui';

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
      position: [lerp(-0.85, -1.3, s), 0, lerp(-1.25, -2.05, s)],
      rotationYDeg: 0,
      emphasis: isLive ? 'active' : 'normal',
      variant: 'laptop',
    });
    setActor(actors, 'interface', {
      visible: true,
      opacity: isLive ? 0.78 : 1,
      position: [lerp(0.95, 1.85, s), 0, lerp(-0.35, -0.2, s)],
      rotationYDeg: 0,
      emphasis: isLive ? 'normal' : 'active',
      variant: 'single',
    });
    setActor(actors, 'audio', {
      visible: true,
      opacity: 0.35,
      position: [lerp(-2.8, -3.95, s), 0, lerp(-1.35, -1.95, s)],
      rotationYDeg: 0,
      emphasis: 'ghost',
    });

    setCable(cables, 'usb', {
      progress: 1,
      opacity: isLive ? 0.85 : 1,
      tone: isLive ? 'ink' : 'accent',
      pulse: isLive ? 'none' : 'forward',
    });
    setCable(cables, 'dinOutToIn', {
      progress: 1,
      opacity: isLive ? 0.85 : 1,
      tone: isLive ? 'ink' : 'accent',
      pulse: isLive ? 'none' : 'forward',
    });
    setCable(cables, 'dinInToOut', {
      progress: 1,
      opacity: isLive ? 0.85 : 1,
      tone: isLive ? 'ink' : 'accent',
      pulse: isLive ? 'none' : 'forward',
    });
    setCable(cables, 'audioDirect', {
      progress: 1,
      opacity: 0.35,
      tone: 'ghost',
      pulse: 'none',
    });

    screenActive = isLive;
    knobSyncActive = isLive;

    camera = resolvedDetailActive
      ? {
          target: [lerp(-0.4, -0.5, s), 0.34, -0.15],
          azimuthDeg: 24,
          elevationDeg: 16,
          distance: lerp(6.8, 8.2, s),
          frustumHeight: lerp(3.85, 4.75, s),
          perspFactor: 0.88,
        }
      : {
          target: [lerp(-0.45, -0.6, s), 0.36, -0.25],
          azimuthDeg: 22,
          elevationDeg: 27,
          distance: lerp(11.5, 13.0, s),
          frustumHeight: lerp(5.2, 6.2, s),
          perspFactor: 0,
        };

    callouts = isLive
      ? [
          {
            id: 's1-screen',
            label: '1:1 Filter UI',
            sublabel: '',
            actor: 'computer',
            socket: 'screen',
            offset: [0.15, 0.62, -0.1],
            tone: 'accent',
          },
          {
            id: 's1-audio',
            label: 'Direct Audio',
            sublabel: '',
            actor: 'audio',
            socket: 'top',
            offset: [-0.45, 0.25, -0.05],
            tone: 'ink',
          },
        ]
      : [
          {
            id: 's1-midi',
            label: 'MIDI Link',
            sublabel: '',
            actor: 'interface',
            socket: 'top',
            offset: [0.25, 0.5, 0.05],
            tone: 'accent',
          },
          {
            id: 's1-host',
            label: '1:1 Screen',
            sublabel: '',
            actor: 'computer',
            socket: 'top',
            offset: [-0.1, 0.52, -0.1],
            tone: 'ink',
          },
        ];
  } else if (resolvedSectionId === 'dual-screens') {
    const isSync = resolvedSubsectionId === 'dual-sync';
    const colX = lerp(2.35, 3.45, s);

    setActor(actors, 'synth', {
      visible: true,
      opacity: 1,
      position: [-colX, 0, lerp(0.85, 1.45, s)],
      rotationYDeg: 0,
      emphasis: 'active',
    });
    setActor(actors, 'computer', {
      visible: true,
      opacity: 1,
      position: [-colX, 0, lerp(-1.25, -2.1, s)],
      rotationYDeg: 5,
      emphasis: isSync ? 'active' : 'normal',
      variant: 'laptop',
    });
    setActor(actors, 'interface', {
      visible: true,
      opacity: isSync ? 0.84 : 1,
      position: [0, 0, lerp(-0.35, -0.15, s)],
      rotationYDeg: 0,
      emphasis: 'normal',
      variant: 'dual',
    });
    setActor(actors, 'synth2', {
      visible: true,
      opacity: 1,
      position: [colX, 0, lerp(0.85, 1.45, s)],
      rotationYDeg: 0,
      emphasis: 'active',
    });
    setActor(actors, 'tablet', {
      visible: true,
      opacity: 1,
      position: [colX, 0, lerp(-1.15, -2.0, s)],
      rotationYDeg: -5,
      emphasis: 'active',
    });

    setCable(cables, 'usb', {
      progress: 1,
      opacity: 0.88,
      tone: 'ink',
      pulse: 'none',
    });
    setCable(cables, 'dinOutToIn', {
      progress: 1,
      opacity: 0.9,
      tone: 'ink',
      pulse: 'none',
    });
    setCable(cables, 'dinInToOut', {
      progress: 1,
      opacity: 0.9,
      tone: 'ink',
      pulse: 'none',
    });
    setCable(cables, 'din2OutToIn', {
      progress: 1,
      opacity: 1,
      tone: isSync ? 'ink' : 'accent',
      pulse: isSync ? 'none' : 'forward',
    });
    setCable(cables, 'din2InToOut', {
      progress: 1,
      opacity: 0.92,
      tone: 'ink',
      pulse: 'none',
    });

    screenActive = true;
    knobSyncActive = isSync;
    synth2KnobSyncActive = isSync;
    wifiLink = {
      active: true,
      fromActor: 'computer',
      toActor: 'tablet',
      tone: 'cyan',
    };

    camera = resolvedDetailActive
      ? {
          target: [0, 0.34, -0.15],
          azimuthDeg: 18,
          elevationDeg: 16,
          distance: lerp(8.8, 10.6, s),
          frustumHeight: lerp(4.8, 5.85, s),
          perspFactor: 0.88,
        }
      : {
          target: [0, 0.34, -0.15],
          azimuthDeg: 14,
          elevationDeg: 27,
          distance: lerp(13.5, 15.5, s),
          frustumHeight: lerp(6.2, 7.5, s),
          perspFactor: 0,
        };

    callouts = [
      {
        id: 's2-screen1',
        label: 'Synth 1 · Filter',
        sublabel: '',
        actor: 'computer',
        socket: 'screen',
        offset: [0, 0.56, -0.1],
        tone: isSync ? 'accent' : 'ink',
      },
      {
        id: 's2-screen2',
        label: 'Synth 2 · Envelope',
        sublabel: '',
        actor: 'tablet',
        socket: 'top',
        offset: [0, 0.58, -0.15],
        tone: 'cyan',
      },
    ];
  } else if (resolvedSectionId === 'hub-routing') {
    const isRearDetail = resolvedSubsectionId === 'rear-hub-3d';
    const colX = lerp(2.35, 3.35, s);

    setActor(actors, 'synth', {
      visible: true,
      opacity: 1,
      position: [-colX, 0, lerp(0.85, 1.42, s)],
      rotationYDeg: 0,
      emphasis: 'active',
    });
    setActor(actors, 'computer', {
      visible: true,
      opacity: isRearDetail ? 0.26 : 1,
      position: [-colX, 0, lerp(-1.25, -2.1, s)],
      rotationYDeg: 5,
      emphasis: 'active',
      variant: 'laptop',
    });
    setActor(actors, 'interface', {
      visible: true,
      opacity: 1,
      position: [0, 0, lerp(-0.35, -0.15, s)],
      rotationYDeg: 0,
      emphasis: 'active',
      variant: 'dual',
    });
    setActor(actors, 'synth2', {
      visible: true,
      opacity: 1,
      position: [colX, 0, lerp(0.85, 1.42, s)],
      rotationYDeg: 0,
      emphasis: 'active',
    });
    setActor(actors, 'tablet', {
      visible: true,
      opacity: isRearDetail ? 0.26 : 1,
      position: [colX, 0, lerp(-1.15, -2.0, s)],
      rotationYDeg: -5,
      emphasis: 'normal',
    });
    setActor(actors, 'workstation', {
      visible: true,
      opacity: isRearDetail ? 0.45 : 1,
      position: [lerp(-4.4, -6.15, s), 0, lerp(-0.55, -0.75, s)],
      rotationYDeg: 0,
      emphasis: isRearDetail ? 'ghost' : 'active',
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
      opacity: isRearDetail ? 0.45 : 1,
      tone: 'cyan',
      pulse: isRearDetail ? 'none' : 'forward',
      dashed: true,
    });

    screenActive = true;
    knobSyncActive = !isRearDetail;
    synth2KnobSyncActive = !isRearDetail;
    wifiLink = {
      active: !isRearDetail,
      fromActor: 'computer',
      toActor: 'tablet',
      tone: 'cyan',
    };

    camera = isRearDetail
      ? {
          target: [0, 0.28, lerp(-0.4, -0.25, s)],
          azimuthDeg: 176,
          elevationDeg: 30,
          distance: lerp(7.8, 9.6, s),
          frustumHeight: lerp(5.1, 6.35, s),
          perspFactor: 0.9,
        }
      : resolvedDetailActive
        ? {
            target: [lerp(-0.9, -1.2, s), 0.32, -0.25],
            azimuthDeg: 20,
            elevationDeg: 17,
            distance: lerp(9.8, 11.8, s),
            frustumHeight: lerp(5.5, 6.65, s),
            perspFactor: 0.88,
          }
        : {
            target: [lerp(-0.85, -1.2, s), 0.35, -0.25],
            azimuthDeg: 16,
            elevationDeg: 28,
            distance: lerp(14.5, 16.5, s),
            frustumHeight: lerp(6.9, 8.3, s),
            perspFactor: 0,
          };

    callouts = isRearDetail
      ? [
          {
            id: 's3-p1',
            label: 'Port 1',
            sublabel: '',
            actor: 'synth',
            socket: 'midiOut',
            offset: [0.15, 0.65, -0.2],
            tone: 'accent',
          },
          {
            id: 's3-p2',
            label: 'Port 2',
            sublabel: '',
            actor: 'synth2',
            socket: 'midiOut',
            offset: [-0.15, 0.65, -0.2],
            tone: 'accent',
          },
        ]
      : [
          {
            id: 's3-daw',
            label: 'DAW',
            sublabel: '',
            actor: 'workstation',
            socket: 'top',
            offset: [0, 0.56, -0.1],
            tone: 'cyan',
          },
          {
            id: 's3-hub',
            label: 'MIDI Hub',
            sublabel: '',
            actor: 'computer',
            socket: 'top',
            offset: [0.15, 0.56, -0.15],
            tone: 'accent',
          },
          {
            id: 's3-tablet',
            label: 'Wireless UI',
            sublabel: '',
            actor: 'tablet',
            socket: 'top',
            offset: [0, 0.56, -0.15],
            tone: 'cyan',
          },
        ];
  } else {
    // 04 · studio-scale
    const isWithIpad = resolvedSubsectionId === 'overhead-with-ipad';
    const isPlan = isOverhead;
    const colX = lerp(2.45, 3.55, s);

    gridOpacity = isPlan ? 0.36 : 0.14;

    setActor(actors, 'computer', {
      visible: true,
      opacity: 1,
      position: [0, 0, lerp(-1.95, -2.95, s)],
      rotationYDeg: 0,
      emphasis: 'active',
      variant: 'laptop',
    });
    setActor(actors, 'interface', {
      visible: true,
      opacity: 1,
      position: [0, 0, lerp(-0.75, -1.05, s)],
      rotationYDeg: 0,
      emphasis: 'normal',
      variant: 'dual',
    });
    setActor(actors, 'synth', {
      visible: true,
      opacity: 1,
      position: [-colX, 0, lerp(0.15, 0.4, s)],
      rotationYDeg: 0,
      emphasis: 'active',
    });
    setActor(actors, 'synth2', {
      visible: true,
      opacity: 1,
      position: [colX, 0, lerp(0.15, 0.4, s)],
      rotationYDeg: 0,
      emphasis: 'active',
    });
    setActor(actors, 'largeKeys1', {
      visible: true,
      opacity: 1,
      position: [-colX, 0, lerp(1.78, 2.6, s)],
      rotationYDeg: 0,
      emphasis: 'active',
    });
    setActor(actors, 'largeKeys2', {
      visible: true,
      opacity: 1,
      position: [colX, 0, lerp(1.78, 2.6, s)],
      rotationYDeg: 0,
      emphasis: 'active',
    });
    setActor(actors, 'tablet', isWithIpad
      ? {
          visible: true,
          opacity: 1,
          position: [lerp(3.25, 4.4, s), 0, lerp(-3.55, -4.75, s)],
          rotationYDeg: 0,
          emphasis: 'active',
        }
      : {
          visible: false,
          opacity: 0,
          position: [lerp(4.6, 5.8, s), 0, lerp(-3.55, -4.75, s)],
          rotationYDeg: 0,
          emphasis: 'ghost',
        });

    setCable(cables, 'usb', {
      progress: 1,
      opacity: 0.9,
      tone: 'ink',
      pulse: 'none',
    });
    setCable(cables, 'dinOutToIn', {
      progress: 1,
      opacity: 0.92,
      tone: isPlan ? 'ink' : 'accent',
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
      opacity: 0.92,
      tone: isPlan ? 'ink' : 'accent',
      pulse: 'none',
    });
    setCable(cables, 'din2InToOut', {
      progress: 1,
      opacity: 0.88,
      tone: 'ink',
      pulse: 'none',
    });
    setCable(cables, 'keys1Hub', {
      progress: 1,
      opacity: 1,
      tone: 'cyan',
      pulse: 'forward',
    });
    setCable(cables, 'keys2Hub', {
      progress: 1,
      opacity: 1,
      tone: 'cyan',
      pulse: 'forward',
    });

    screenActive = true;
    knobSyncActive = true;
    synth2KnobSyncActive = true;
    keys1Active = true;
    keys2Active = true;
    wifiLink = {
      active: isWithIpad,
      fromActor: 'computer',
      toActor: 'tablet',
      tone: 'cyan',
    };

    if (isPlan) {
      camera = isWithIpad
        ? {
            target: [lerp(0.2, 0.3, s), 0, lerp(-0.55, -0.65, s)],
            azimuthDeg: 0,
            elevationDeg: 89.5,
            distance: lerp(16, 18, s),
            frustumHeight: lerp(13.4, 15.8, s),
            perspFactor: 0,
          }
        : {
            target: [0, 0, -0.1],
            azimuthDeg: 0,
            elevationDeg: 89.5,
            distance: lerp(16, 18, s),
            frustumHeight: lerp(11.8, 14.0, s),
            perspFactor: 0,
          };
    } else if (resolvedDetailActive) {
      camera = {
        target: [0, 0.28, -0.05],
        azimuthDeg: 18,
        elevationDeg: 18,
        distance: lerp(11.5, 13.8, s),
        frustumHeight: lerp(5.8, 7.1, s),
        perspFactor: 0.88,
      };
    } else {
      camera = {
        target: [0, 0.28, -0.05],
        azimuthDeg: 18,
        elevationDeg: 30,
        distance: lerp(14, 16.5, s),
        frustumHeight: lerp(7.4, 9.0, s),
        perspFactor: 0,
      };
    }

    callouts = isWithIpad
      ? [
          {
            id: 's4-hub',
            label: 'MIDI Hub',
            sublabel: '',
            actor: 'computer',
            socket: 'top',
            offset: [0, 0.25, -0.95],
            tone: 'accent',
          },
          {
            id: 's4-ipad',
            label: 'Wireless UI',
            sublabel: '',
            actor: 'tablet',
            socket: 'top',
            offset: [0, 0.25, -0.85],
            tone: 'cyan',
          },
          {
            id: 's4-k1',
            label: 'Keys 1',
            sublabel: '',
            actor: 'largeKeys1',
            socket: 'top',
            offset: [0, 0.25, 1.38],
            tone: 'cyan',
          },
          {
            id: 's4-k2',
            label: 'Keys 2',
            sublabel: '',
            actor: 'largeKeys2',
            socket: 'top',
            offset: [0, 0.25, 1.38],
            tone: 'cyan',
          },
        ]
      : [
          {
            id: 's4-hub',
            label: 'MIDI Hub',
            sublabel: '',
            actor: 'computer',
            socket: 'top',
            offset: [0, 0.35, isPlan ? -0.95 : -0.35],
            tone: 'accent',
          },
          {
            id: 's4-k1',
            label: 'Keys 1',
            sublabel: '',
            actor: 'largeKeys1',
            socket: 'top',
            offset: [0, 0.25, isPlan ? 1.38 : 1.05],
            tone: 'cyan',
          },
          {
            id: 's4-k2',
            label: 'Keys 2',
            sublabel: '',
            actor: 'largeKeys2',
            socket: 'top',
            offset: [0, 0.25, isPlan ? 1.38 : 1.05],
            tone: 'cyan',
          },
        ];
  }

  // Keep synth form factors consistent across every pose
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
