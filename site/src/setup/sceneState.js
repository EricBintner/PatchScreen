import {
  ACTOR_IDS,
  CABLE_IDS,
  getComplementarySynthFormFactor,
  getDefaultSubsection,
  getDefaultVariation,
  getGuideById,
  getScenarioById,
  getSectionById,
  normalizeSynthFormFactor,
} from './sections.js';

function createBaseActors() {
  return {
    synth: {
      visible: false,
      opacity: 0,
      position: [-1.55, 0, 0.25],
      rotationYDeg: 0,
      emphasis: 'normal',
      variant: 'groovebox',
    },
    synth2: {
      visible: false,
      opacity: 0,
      position: [-0.35, 0, 0.45],
      rotationYDeg: 0,
      emphasis: 'normal',
      variant: 'rack',
    },
    interface: {
      visible: false,
      opacity: 0,
      position: [0.3, 0, 0.3],
      rotationYDeg: 0,
      emphasis: 'normal',
      variant: 'single',
    },
    computer: {
      visible: false,
      opacity: 0,
      position: [2.05, 0, 0.2],
      rotationYDeg: -14,
      emphasis: 'normal',
      variant: 'laptop',
    },
    tablet: {
      visible: false,
      opacity: 0,
      position: [1.85, 0, -2.05],
      rotationYDeg: 0,
      emphasis: 'normal',
      variant: 'default',
    },
    audio: {
      visible: false,
      opacity: 0,
      position: [-1.55, 0, -2.15],
      rotationYDeg: 0,
      emphasis: 'normal',
      variant: 'default',
    },
    workstation: {
      visible: false,
      opacity: 0,
      position: [2.2, 0, -1.75],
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
      tone: 'ink',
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

function normalizeSubsection(section, subsectionId, guideId) {
  if (!section.subsections.length) return null;
  const match = section.subsections.find((sub) => sub.id === subsectionId);
  return match ? match.id : getDefaultSubsection(section.id, guideId);
}

function normalizeVariation(scenario, variationId, guideId) {
  const match = scenario.variations.find((item) => item.id === variationId);
  return match ? match.id : getDefaultVariation(scenario.id, guideId);
}

function applySingleOverheadPose({ actors, cables, scenarioId, variationId }) {
  let camera = {
    target: [0.1, 0, -0.35],
    azimuthDeg: 0,
    elevationDeg: 89.5,
    distance: 14,
    frustumHeight: 8.8,
    perspFactor: 0,
  };
  let wifiLink = {
    active: false,
    fromActor: 'computer',
    toActor: 'tablet',
    tone: 'accent',
  };
  let callouts;

  if (scenarioId === 'simple' && variationId === 'single-computer') {
    setActor(actors, 'synth', {
      visible: true,
      opacity: 1,
      position: [-1.95, 0, 0.65],
      rotationYDeg: 0,
      emphasis: 'active',
    });
    setActor(actors, 'interface', {
      visible: true,
      opacity: 1,
      position: [0.15, 0, 0.65],
      rotationYDeg: 0,
      emphasis: 'normal',
    });
    setActor(actors, 'computer', {
      visible: true,
      opacity: 1,
      position: [2.25, 0, 0.65],
      rotationYDeg: 0,
      emphasis: 'active',
      variant: 'laptop',
    });
    setActor(actors, 'audio', {
      visible: true,
      opacity: 0.55,
      position: [-1.95, 0, -1.95],
      rotationYDeg: 0,
      emphasis: 'ghost',
    });

    setCable(cables, 'usb', {
      progress: 1,
      opacity: 0.9,
      tone: 'ink',
      pulse: 'bidirectional',
    });
    setCable(cables, 'dinOutToIn', {
      progress: 1,
      opacity: 1,
      tone: 'accent',
      pulse: 'forward',
    });
    setCable(cables, 'dinInToOut', {
      progress: 1,
      opacity: 0.9,
      tone: 'ink',
      pulse: 'forward',
    });
    setCable(cables, 'audioDirect', {
      progress: 1,
      opacity: 0.5,
      tone: 'ghost',
      pulse: 'none',
    });

    callouts = [
      {
        id: 'oh-simple-synth',
        label: 'Synth',
        sublabel: '2-way MIDI',
        actor: 'synth',
        socket: 'top',
        offset: [0, 0.25, 0.65],
        tone: 'ink',
      },
      {
        id: 'oh-simple-hub',
        label: 'Hub + Screen',
        sublabel: 'One computer',
        actor: 'computer',
        socket: 'top',
        offset: [0, 0.25, 0.65],
        tone: 'accent',
      },
      {
        id: 'oh-simple-audio',
        label: 'Direct Audio',
        sublabel: 'Speakers / mixer',
        actor: 'audio',
        socket: 'top',
        offset: [0, 0.25, -0.45],
        tone: 'ink',
      },
    ];
    camera = { ...camera, target: [0.1, 0, -0.35], frustumHeight: 8.6 };
  } else if (scenarioId === 'simple' && variationId === 'wireless-tablet') {
    setActor(actors, 'synth', {
      visible: true,
      opacity: 1,
      position: [-2.35, 0, 1.05],
      rotationYDeg: 0,
      emphasis: 'active',
    });
    setActor(actors, 'interface', {
      visible: true,
      opacity: 1,
      position: [-0.1, 0, 0.95],
      rotationYDeg: 0,
      emphasis: 'normal',
    });
    setActor(actors, 'computer', {
      visible: true,
      opacity: 1,
      position: [2.2, 0, 0.75],
      rotationYDeg: 0,
      emphasis: 'normal',
      variant: 'laptop',
    });
    setActor(actors, 'audio', {
      visible: true,
      opacity: 0.55,
      position: [-2.35, 0, -1.85],
      rotationYDeg: 0,
      emphasis: 'ghost',
    });
    setActor(actors, 'tablet', {
      visible: true,
      opacity: 1,
      position: [1.85, 0, -2.05],
      rotationYDeg: 0,
      emphasis: 'active',
    });

    setCable(cables, 'usb', {
      progress: 1,
      opacity: 0.9,
      tone: 'ink',
      pulse: 'bidirectional',
    });
    setCable(cables, 'dinOutToIn', {
      progress: 1,
      opacity: 0.95,
      tone: 'ink',
      pulse: 'forward',
    });
    setCable(cables, 'dinInToOut', {
      progress: 1,
      opacity: 0.95,
      tone: 'ink',
      pulse: 'forward',
    });
    setCable(cables, 'audioDirect', {
      progress: 1,
      opacity: 0.5,
      tone: 'ghost',
      pulse: 'none',
    });

    wifiLink = {
      active: true,
      fromActor: 'computer',
      toActor: 'tablet',
      tone: 'accent',
    };

    callouts = [
      {
        id: 'oh-tablet-wireless',
        label: 'Wireless Screen',
        sublabel: 'Zero cables',
        actor: 'tablet',
        socket: 'top',
        offset: [0, 0.25, -0.55],
        tone: 'accent',
      },
      {
        id: 'oh-tablet-hub',
        label: 'Local Hub',
        sublabel: 'Local Wi-Fi',
        actor: 'computer',
        socket: 'top',
        offset: [0, 0.25, 0.65],
        tone: 'ink',
      },
      {
        id: 'oh-tablet-audio',
        label: 'Direct Audio',
        sublabel: 'Untouched',
        actor: 'audio',
        socket: 'top',
        offset: [0, 0.25, -0.45],
        tone: 'ink',
      },
    ];
    camera = { ...camera, target: [0.0, 0, -0.45], frustumHeight: 9.8 };
  } else if (scenarioId === 'simple' && variationId === 'dedicated-host') {
    setActor(actors, 'synth', {
      visible: true,
      opacity: 1,
      position: [-1.55, 0, 0.8],
      rotationYDeg: 0,
      emphasis: 'active',
    });
    setActor(actors, 'interface', {
      visible: true,
      opacity: 1,
      position: [0.45, 0, 0.8],
      rotationYDeg: 0,
      emphasis: 'normal',
    });
    setActor(actors, 'computer', {
      visible: true,
      opacity: 1,
      position: [2.05, 0, 0.8],
      rotationYDeg: 0,
      emphasis: 'active',
      variant: 'compact',
    });
    setActor(actors, 'audio', {
      visible: true,
      opacity: 0.55,
      position: [-1.55, 0, -1.9],
      rotationYDeg: 0,
      emphasis: 'ghost',
    });

    setCable(cables, 'usb', {
      progress: 1,
      opacity: 1,
      tone: 'accent',
      pulse: 'bidirectional',
    });
    setCable(cables, 'dinOutToIn', {
      progress: 1,
      opacity: 0.95,
      tone: 'ink',
      pulse: 'forward',
    });
    setCable(cables, 'dinInToOut', {
      progress: 1,
      opacity: 0.95,
      tone: 'ink',
      pulse: 'forward',
    });
    setCable(cables, 'audioDirect', {
      progress: 1,
      opacity: 0.5,
      tone: 'ghost',
      pulse: 'none',
    });

    callouts = [
      {
        id: 'oh-host-compact',
        label: 'Dedicated Host',
        sublabel: 'Spare Mac or Pi',
        actor: 'computer',
        socket: 'top',
        offset: [0, 0.25, 0.55],
        tone: 'accent',
      },
      {
        id: 'oh-host-midi',
        label: '2-Way MIDI',
        sublabel: 'Always wired',
        actor: 'interface',
        socket: 'top',
        offset: [0, 0.25, -0.5],
        tone: 'ok',
      },
      {
        id: 'oh-host-audio',
        label: 'Direct Audio',
        sublabel: 'Speakers / mixer',
        actor: 'audio',
        socket: 'top',
        offset: [0, 0.25, -0.45],
        tone: 'ink',
      },
    ];
    camera = { ...camera, target: [0.2, 0, -0.4], frustumHeight: 8.8 };
  } else if (scenarioId === 'workstation' && variationId === 'studio-single') {
    setActor(actors, 'synth', {
      visible: true,
      opacity: 1,
      position: [-2.6, 0, 1.35],
      rotationYDeg: 0,
      emphasis: 'active',
    });
    setActor(actors, 'interface', {
      visible: true,
      opacity: 1,
      position: [-0.35, 0, 1.25],
      rotationYDeg: 0,
      emphasis: 'normal',
    });
    setActor(actors, 'computer', {
      visible: true,
      opacity: 1,
      position: [2.2, 0, 1.15],
      rotationYDeg: 0,
      emphasis: 'active',
      variant: 'laptop',
    });
    setActor(actors, 'audio', {
      visible: true,
      opacity: 1,
      position: [-2.6, 0, -1.65],
      rotationYDeg: 0,
      emphasis: 'active',
    });
    setActor(actors, 'workstation', {
      visible: true,
      opacity: 1,
      position: [2.2, 0, -1.75],
      rotationYDeg: 0,
      emphasis: 'active',
    });

    setCable(cables, 'usb', {
      progress: 1,
      opacity: 0.9,
      tone: 'ink',
      pulse: 'bidirectional',
    });
    setCable(cables, 'dinOutToIn', {
      progress: 1,
      opacity: 0.95,
      tone: 'ink',
      pulse: 'forward',
    });
    setCable(cables, 'dinInToOut', {
      progress: 1,
      opacity: 0.95,
      tone: 'ink',
      pulse: 'forward',
    });
    setCable(cables, 'audioDirect', {
      progress: 1,
      opacity: 0.95,
      tone: 'ink',
      pulse: 'forward',
    });
    setCable(cables, 'dawVirtual', {
      progress: 1,
      opacity: 1,
      tone: 'accent',
      pulse: 'bidirectional',
      dashed: true,
    });

    callouts = [
      {
        id: 'oh-daw-block',
        label: 'DAW',
        sublabel: 'Notes & clock',
        actor: 'workstation',
        socket: 'top',
        offset: [0, 0.25, -0.55],
        tone: 'ink',
      },
      {
        id: 'oh-daw-virtual',
        label: 'Virtual MIDI',
        sublabel: 'No port fights',
        actor: 'computer',
        socket: 'virtualPort',
        offset: [0.65, 0.25, -0.35],
        tone: 'accent',
      },
      {
        id: 'oh-daw-audio',
        label: 'Direct Audio',
        sublabel: 'Synth to interface',
        actor: 'audio',
        socket: 'audioIn',
        offset: [0, 0.25, -0.45],
        tone: 'ok',
      },
    ];
    camera = { ...camera, target: [-0.15, 0, -0.25], frustumHeight: 10.2 };
  } else {
    // workstation + studio-tablet
    setActor(actors, 'synth', {
      visible: true,
      opacity: 1,
      position: [-3.0, 0, 1.65],
      rotationYDeg: 0,
      emphasis: 'active',
    });
    setActor(actors, 'interface', {
      visible: true,
      opacity: 1,
      position: [-0.65, 0, 1.45],
      rotationYDeg: 0,
      emphasis: 'normal',
    });
    setActor(actors, 'computer', {
      visible: true,
      opacity: 1,
      position: [2.35, 0, 1.25],
      rotationYDeg: 0,
      emphasis: 'active',
      variant: 'laptop',
    });
    setActor(actors, 'audio', {
      visible: true,
      opacity: 1,
      position: [-3.0, 0, -1.65],
      rotationYDeg: 0,
      emphasis: 'active',
    });
    setActor(actors, 'workstation', {
      visible: true,
      opacity: 1,
      position: [2.35, 0, -1.85],
      rotationYDeg: 0,
      emphasis: 'active',
    });
    setActor(actors, 'tablet', {
      visible: true,
      opacity: 1,
      position: [-0.5, 0, -1.85],
      rotationYDeg: 0,
      emphasis: 'active',
    });

    setCable(cables, 'usb', {
      progress: 1,
      opacity: 0.9,
      tone: 'ink',
      pulse: 'bidirectional',
    });
    setCable(cables, 'dinOutToIn', {
      progress: 1,
      opacity: 0.9,
      tone: 'ink',
      pulse: 'forward',
    });
    setCable(cables, 'dinInToOut', {
      progress: 1,
      opacity: 0.9,
      tone: 'ink',
      pulse: 'forward',
    });
    setCable(cables, 'audioDirect', {
      progress: 1,
      opacity: 0.9,
      tone: 'ink',
      pulse: 'forward',
    });
    setCable(cables, 'dawVirtual', {
      progress: 1,
      opacity: 0.95,
      tone: 'ink',
      pulse: 'bidirectional',
      dashed: true,
    });

    wifiLink = {
      active: true,
      fromActor: 'computer',
      toActor: 'tablet',
      tone: 'accent',
    };

    callouts = [
      {
        id: 'oh-studio-tablet',
        label: 'Wireless Tablet',
        sublabel: 'Zero cables',
        actor: 'tablet',
        socket: 'top',
        offset: [0, 0.25, -1.4],
        tone: 'accent',
      },
      {
        id: 'oh-studio-daw',
        label: 'DAW',
        sublabel: 'Virtual MIDI',
        actor: 'workstation',
        socket: 'top',
        offset: [0.25, 0.25, -0.3],
        tone: 'ink',
      },
      {
        id: 'oh-studio-hub',
        label: 'Local Hub',
        sublabel: 'Same Wi-Fi',
        actor: 'computer',
        socket: 'top',
        offset: [0, 0.25, 0.65],
        tone: 'ink',
      },
      {
        id: 'oh-studio-audio',
        label: 'Direct Audio',
        sublabel: 'Untouched',
        actor: 'audio',
        socket: 'top',
        offset: [-0.25, 0.25, -0.3],
        tone: 'ok',
      },
    ];
    camera = { ...camera, target: [-0.25, 0, -0.2], frustumHeight: 11.2 };
  }

  return { camera, wifiLink, callouts };
}

function applyDualOverheadPose({ actors, cables, scenarioId, variationId }) {
  const isWorkstation = scenarioId === 'dual-workstation';
  const isCompact =
    variationId === 'compact-hub-ipad' || variationId === 'daw-compact-ipad';
  const isSplit = variationId === 'split-screens';

  setActor(actors, 'synth', {
    visible: true,
    opacity: 1,
    position: [-3.45, 0, 0.65],
    rotationYDeg: 0,
    emphasis: 'active',
  });
  setActor(actors, 'synth2', {
    visible: true,
    opacity: 1,
    position: [-0.35, 0, 0.65],
    rotationYDeg: 0,
    emphasis: 'active',
  });
  setActor(actors, 'interface', {
    visible: true,
    opacity: 1,
    position: [1.95, 0, 0.5],
    rotationYDeg: 0,
    emphasis: 'normal',
    variant: 'dual',
  });
  setActor(actors, 'computer', {
    visible: true,
    opacity: 1,
    position: [3.85, 0, 0.45],
    rotationYDeg: 0,
    emphasis: isCompact || isSplit ? 'active' : 'normal',
    variant: isCompact ? 'compact' : 'laptop',
  });
  setActor(actors, 'audio', {
    visible: true,
    opacity: isWorkstation ? 1 : 0.72,
    position: [-3.25, 0, -2.35],
    rotationYDeg: 0,
    emphasis: isWorkstation ? 'active' : 'ghost',
  });
  setActor(actors, 'tablet', {
    visible: true,
    opacity: 1,
    position: [0.55, 0, -2.25],
    rotationYDeg: 0,
    emphasis: 'active',
  });

  if (isWorkstation) {
    setActor(actors, 'workstation', {
      visible: true,
      opacity: 1,
      position: [3.85, 0, -2.35],
      rotationYDeg: 0,
      emphasis: 'active',
    });
  }

  setCable(cables, 'usb', {
    progress: 1,
    opacity: 0.92,
    tone: isCompact ? 'accent' : 'ink',
    pulse: 'bidirectional',
  });
  setCable(cables, 'dinOutToIn', {
    progress: 1,
    opacity: 0.92,
    tone: 'ink',
    pulse: 'forward',
  });
  setCable(cables, 'dinInToOut', {
    progress: 1,
    opacity: 0.92,
    tone: 'ink',
    pulse: 'forward',
  });
  setCable(cables, 'din2OutToIn', {
    progress: 1,
    opacity: 0.95,
    tone: isSplit ? 'accent' : 'ink',
    pulse: 'forward',
  });
  setCable(cables, 'din2InToOut', {
    progress: 1,
    opacity: 0.95,
    tone: isSplit ? 'accent' : 'ink',
    pulse: 'forward',
  });
  setCable(cables, 'audioDirect', {
    progress: 1,
    opacity: isWorkstation ? 0.95 : 0.65,
    tone: isWorkstation ? 'ink' : 'ghost',
    pulse: isWorkstation ? 'forward' : 'none',
  });
  setCable(cables, 'audio2Direct', {
    progress: 1,
    opacity: isWorkstation ? 0.95 : 0.65,
    tone: isWorkstation ? 'ink' : 'ghost',
    pulse: isWorkstation ? 'forward' : 'none',
  });

  if (isWorkstation) {
    setCable(cables, 'dawVirtual', {
      progress: 1,
      opacity: 1,
      tone: 'accent',
      pulse: 'bidirectional',
      dashed: true,
    });
  }

  const wifiLink = {
    active: true,
    fromActor: 'computer',
    toActor: 'tablet',
    tone: 'accent',
  };

  let callouts;
  if (isWorkstation) {
    callouts = [
      {
        id: 'dual-oh-tablet',
        label: 'Wireless iPad',
        sublabel: 'Zero cables',
        actor: 'tablet',
        socket: 'top',
        offset: [0, 0.25, -1.25],
        tone: 'accent',
      },
      {
        id: 'dual-oh-audio',
        label: 'Direct Audio',
        sublabel: 'Both synths',
        actor: 'audio',
        socket: 'top',
        offset: [-0.15, 0.25, -0.35],
        tone: 'ok',
      },
      {
        id: 'dual-oh-daw',
        label: 'DAW',
        sublabel: 'Virtual MIDI',
        actor: 'workstation',
        socket: 'top',
        offset: [0.15, 0.25, -0.35],
        tone: 'ink',
      },
      {
        id: 'dual-oh-hub',
        label: isCompact ? 'Dedicated Hub' : 'Local Hub',
        sublabel: isCompact ? 'Spare Mac or Pi' : 'Owns 2 ports',
        actor: 'computer',
        socket: 'top',
        offset: [0, 0.25, 0.85],
        tone: 'ink',
      },
    ];
  } else if (isSplit) {
    callouts = [
      {
        id: 'dual-oh-s1',
        label: 'Synth 1',
        sublabel: 'Locked on Hub',
        actor: 'synth',
        socket: 'top',
        offset: [0, 0.25, 0.95],
        tone: 'ink',
      },
      {
        id: 'dual-oh-tablet',
        label: 'Wireless iPad',
        sublabel: 'Locked on Synth 2',
        actor: 'tablet',
        socket: 'top',
        offset: [0, 0.25, -1.15],
        tone: 'accent',
      },
      {
        id: 'dual-oh-hub',
        label: 'Hub Screen',
        sublabel: 'Local Wi-Fi',
        actor: 'computer',
        socket: 'top',
        offset: [0, 0.25, 0.85],
        tone: 'ok',
      },
    ];
  } else if (isCompact) {
    callouts = [
      {
        id: 'dual-oh-tablet',
        label: 'Wireless iPad',
        sublabel: 'Controls both',
        actor: 'tablet',
        socket: 'top',
        offset: [0, 0.25, -1.15],
        tone: 'accent',
      },
      {
        id: 'dual-oh-hub',
        label: 'Dedicated Hub',
        sublabel: 'Spare Mac or Pi',
        actor: 'computer',
        socket: 'top',
        offset: [0, 0.25, 0.85],
        tone: 'accent',
      },
      {
        id: 'dual-oh-audio',
        label: 'Direct Audio',
        sublabel: 'Untouched',
        actor: 'audio',
        socket: 'top',
        offset: [-0.15, 0.25, -0.35],
        tone: 'ink',
      },
    ];
  } else {
    callouts = [
      {
        id: 'dual-oh-tablet',
        label: 'Wireless iPad',
        sublabel: 'Auto-Follow',
        actor: 'tablet',
        socket: 'top',
        offset: [0, 0.25, -1.15],
        tone: 'accent',
      },
      {
        id: 'dual-oh-box',
        label: '2-Port MIDI',
        sublabel: 'Both synths',
        actor: 'interface',
        socket: 'top',
        offset: [0, 0.25, 0.85],
        tone: 'ok',
      },
      {
        id: 'dual-oh-audio',
        label: 'Direct Audio',
        sublabel: 'Both synths',
        actor: 'audio',
        socket: 'top',
        offset: [-0.15, 0.25, -0.35],
        tone: 'ink',
      },
    ];
  }

  const camera = {
    target: [0.2, 0, -0.85],
    azimuthDeg: 0,
    elevationDeg: 89.5,
    distance: 16,
    frustumHeight: isWorkstation ? 12.6 : isCompact ? 11.4 : 11.8,
    perspFactor: 0,
  };

  return { camera, wifiLink, callouts };
}

function resolveSingleSynthPose({
  sectionId,
  subsectionId,
  scenarioId,
  variationId,
  detailActive,
  actors,
  cables,
}) {
  let camera;
  let gridOpacity = 0;
  let screenActive = false;
  let badAdapterVisible = false;
  let knobSyncActive = false;
  let wifiLink = {
    active: false,
    fromActor: 'computer',
    toActor: 'tablet',
    tone: 'ink',
  };
  let callouts;

  if (sectionId === 'parts') {
    if (subsectionId === 'adapter-check') {
      setActor(actors, 'synth', {
        visible: true,
        opacity: 0.32,
        position: [-2.15, 0, -0.15],
        rotationYDeg: 0,
        emphasis: 'ghost',
      });
      setActor(actors, 'interface', {
        visible: true,
        opacity: 1,
        position: [-0.1, 0, 0.25],
        rotationYDeg: 0,
        emphasis: 'active',
      });
      setActor(actors, 'computer', {
        visible: true,
        opacity: 0.32,
        position: [2.1, 0, -0.15],
        rotationYDeg: -10,
        emphasis: 'ghost',
        variant: 'laptop',
      });
      badAdapterVisible = true;
      camera = {
        target: [0.2, 0.28, 0.2],
        azimuthDeg: 18,
        elevationDeg: 24,
        distance: 9,
        frustumHeight: 3.4,
        perspFactor: 0,
      };
      callouts = [
        {
          id: 'parts-ok-adapter',
          label: 'Buffered USB-MIDI',
          sublabel: 'Full patch sync',
          actor: 'interface',
          socket: 'top',
          offset: [-0.25, 0.55, 0],
          tone: 'ok',
        },
        {
          id: 'parts-bad-adapter',
          label: 'Generic $5 Cable',
          sublabel: 'Drops patch data',
          actor: 'interface',
          socket: 'badAdapter',
          offset: [0.25, 0.45, 0.1],
          tone: 'ban',
        },
      ];
    } else {
      setActor(actors, 'synth', {
        visible: true,
        opacity: 1,
        position: [-1.55, 0, 0.25],
        rotationYDeg: 0,
        emphasis: 'normal',
      });
      setActor(actors, 'interface', {
        visible: true,
        opacity: 1,
        position: [0.35, 0, 0.8],
        rotationYDeg: 0,
        emphasis: 'normal',
      });
      setActor(actors, 'computer', {
        visible: true,
        opacity: 1,
        position: [2.0, 0, -0.05],
        rotationYDeg: -10,
        emphasis: 'normal',
        variant: 'laptop',
      });
      camera = {
        target: [0.2, 0.35, 0.25],
        azimuthDeg: 26,
        elevationDeg: 28,
        distance: 10,
        frustumHeight: 4.8,
        perspFactor: 0,
      };
      callouts = [
        {
          id: 'parts-synth',
          label: '1 · Synth',
          sublabel: '5-pin DIN rear',
          actor: 'synth',
          socket: 'top',
          offset: [0, 0.45, 0],
          tone: 'ink',
        },
        {
          id: 'parts-interface',
          label: '2 · USB-MIDI',
          sublabel: 'Buffered interface',
          actor: 'interface',
          socket: 'top',
          offset: [0, 0.45, 0.15],
          tone: 'ink',
        },
        {
          id: 'parts-computer',
          label: '3 · Computer',
          sublabel: 'Runs Hub + Screen',
          actor: 'computer',
          socket: 'top',
          offset: [0, 0.45, 0],
          tone: 'ink',
        },
      ];
    }
  } else if (sectionId === 'usb') {
    setActor(actors, 'synth', {
      visible: true,
      opacity: 0.52,
      position: [-2.1, 0, 0.15],
      rotationYDeg: 0,
      emphasis: 'ghost',
    });
    setActor(actors, 'interface', {
      visible: true,
      opacity: 1,
      position: [0.1, 0, 0.25],
      rotationYDeg: 0,
      emphasis: 'active',
    });
    setActor(actors, 'computer', {
      visible: true,
      opacity: 1,
      position: [2.15, 0, 0.1],
      rotationYDeg: -14,
      emphasis: 'active',
      variant: 'laptop',
    });
    setCable(cables, 'usb', {
      progress: 1,
      opacity: 1,
      tone: 'accent',
      pulse: 'forward',
      dashed: false,
    });
    camera = detailActive
      ? {
          target: [1.15, 0.24, 0.25],
          azimuthDeg: 28,
          elevationDeg: 16,
          distance: 5.2,
          frustumHeight: 2.35,
          perspFactor: 0.88,
        }
      : {
          target: [0.45, 0.35, 0.15],
          azimuthDeg: 22,
          elevationDeg: 25,
          distance: 10,
          frustumHeight: 4.5,
          perspFactor: 0,
        };
    callouts = [
      {
        id: 'usb-interface',
        label: 'USB-MIDI Interface',
        sublabel: 'Host link',
        actor: 'interface',
        socket: 'usb',
        offset: [-0.15, 0.55, 0.1],
        tone: 'accent',
      },
      {
        id: 'usb-computer',
        label: 'Computer USB',
        sublabel: 'PatchScreen Hub',
        actor: 'computer',
        socket: 'usb',
        offset: [0.1, 0.55, 0],
        tone: 'ink',
      },
    ];
  } else if (sectionId === 'midi') {
    setActor(actors, 'synth', {
      visible: true,
      opacity: 1,
      position: [-1.55, 0, 0.1],
      rotationYDeg: 0,
      emphasis: 'active',
    });
    setActor(actors, 'interface', {
      visible: true,
      opacity: 1,
      position: [0.35, 0, 0.1],
      rotationYDeg: 0,
      emphasis: 'active',
    });
    setActor(actors, 'computer', {
      visible: true,
      opacity: 0.48,
      position: [2.2, 0, 0.15],
      rotationYDeg: -14,
      emphasis: 'ghost',
      variant: 'laptop',
    });
    setCable(cables, 'usb', {
      progress: 1,
      opacity: 0.65,
      tone: 'ink',
      pulse: 'none',
      dashed: false,
    });

    if (subsectionId === 'in-to-out' || subsectionId === 'pin-check-3d') {
      const isPinCheck = subsectionId === 'pin-check-3d';
      setCable(cables, 'dinOutToIn', {
        progress: 1,
        opacity: isPinCheck ? 0.94 : 0.9,
        tone: 'ink',
        pulse: 'forward',
        dashed: false,
      });
      setCable(cables, 'dinInToOut', {
        progress: 1,
        opacity: 1,
        tone: 'accent',
        pulse: isPinCheck ? 'bidirectional' : 'forward',
        dashed: false,
      });
      callouts = [
        {
          id: 'midi-synth-out',
          label: 'Synth MIDI OUT',
          sublabel: 'Rear panel',
          actor: 'synth',
          socket: 'midiOut',
          offset: [0.22, 0.42, -0.2],
          tone: 'accent',
        },
        {
          id: 'midi-if-in',
          label: 'Interface MIDI IN',
          sublabel: 'Knobs & patches',
          actor: 'interface',
          socket: 'dinIn',
          offset: [0.15, 0.52, -0.15],
          tone: 'accent',
        },
        {
          id: 'midi-loop-ok',
          label: '2-Way Loop',
          sublabel: 'OUT → IN done',
          actor: 'synth',
          socket: 'midiIn',
          offset: [0.35, 0.85, -0.2],
          tone: 'ok',
        },
      ];
    } else {
      setCable(cables, 'dinOutToIn', {
        progress: 1,
        opacity: 1,
        tone: 'accent',
        pulse: 'forward',
        dashed: false,
      });
      callouts = [
        {
          id: 'midi-if-out',
          label: 'Interface MIDI OUT',
          sublabel: 'Sends edits',
          actor: 'interface',
          socket: 'dinOut',
          offset: [0.2, 0.52, -0.15],
          tone: 'accent',
        },
        {
          id: 'midi-synth-in',
          label: 'Synth MIDI IN',
          sublabel: 'Rear panel',
          actor: 'synth',
          socket: 'midiIn',
          offset: [-0.15, 0.55, -0.2],
          tone: 'accent',
        },
        {
          id: 'midi-legacy-usb',
          label: 'Skip Old USB',
          sublabel: 'Not class-compliant',
          actor: 'synth',
          socket: 'legacyUsb',
          offset: [-0.35, -0.25, -0.25],
          tone: 'ban',
        },
      ];
    }

    camera = detailActive
      ? {
          target: [-0.55, 0.32, -0.45],
          azimuthDeg: 166,
          elevationDeg: 14,
          distance: 5.4,
          frustumHeight: 3.05,
          perspFactor: 0.9,
        }
      : {
          target: [-0.45, 0.35, -0.15],
          azimuthDeg: 164,
          elevationDeg: 22,
          distance: 10,
          frustumHeight: 3.9,
          perspFactor: 0,
        };
  } else if (sectionId === 'live') {
    if (subsectionId === 'open-screen') {
      setActor(actors, 'synth', {
        visible: true,
        opacity: 1,
        position: [-1.55, 0, 0.25],
        rotationYDeg: 0,
        emphasis: 'active',
      });
      setActor(actors, 'interface', {
        visible: true,
        opacity: 0.92,
        position: [0.3, 0, 0.35],
        rotationYDeg: 0,
        emphasis: 'normal',
      });
      setActor(actors, 'computer', {
        visible: true,
        opacity: 1,
        position: [2.05, 0, 0.25],
        rotationYDeg: -14,
        emphasis: 'active',
        variant: 'laptop',
      });
      setActor(actors, 'audio', {
        visible: true,
        opacity: 0.38,
        position: [-1.55, 0, -2.15],
        rotationYDeg: 0,
        emphasis: 'ghost',
      });
      setCable(cables, 'usb', {
        progress: 1,
        opacity: 0.9,
        tone: 'ink',
        pulse: 'bidirectional',
      });
      setCable(cables, 'dinOutToIn', {
        progress: 1,
        opacity: 1,
        tone: 'accent',
        pulse: 'forward',
      });
      setCable(cables, 'dinInToOut', {
        progress: 1,
        opacity: 0.95,
        tone: 'ink',
        pulse: 'forward',
      });
      setCable(cables, 'audioDirect', {
        progress: 1,
        opacity: 0.45,
        tone: 'ghost',
        pulse: 'none',
      });
      screenActive = true;
      knobSyncActive = true;
      camera = detailActive
        ? {
            target: [0.22, 0.32, 0.1],
            azimuthDeg: 22,
            elevationDeg: 15,
            distance: 6.4,
            frustumHeight: 3.55,
            perspFactor: 0.88,
          }
        : {
            target: [0.25, 0.4, 0.15],
            azimuthDeg: 24,
            elevationDeg: 25,
            distance: 10.5,
            frustumHeight: 4.7,
            perspFactor: 0,
          };
      callouts = [
        {
          id: 'live-knob',
          label: 'Turn a Knob',
          sublabel: 'Moves in sync',
          actor: 'synth',
          socket: 'front',
          offset: [0, 0.55, 0.15],
          tone: 'accent',
        },
        {
          id: 'live-screen',
          label: 'Open Screen',
          sublabel: 'Any browser',
          actor: 'computer',
          socket: 'screen',
          offset: [0, 0.48, 0],
          tone: 'ok',
        },
        {
          id: 'live-audio-dim',
          label: 'Direct Audio',
          sublabel: 'Untouched',
          actor: 'audio',
          socket: 'top',
          offset: [0, 0.35, -0.1],
          tone: 'ink',
        },
      ];
    } else {
      setActor(actors, 'synth', {
        visible: true,
        opacity: 1,
        position: [-1.55, 0, 0.25],
        rotationYDeg: 0,
        emphasis: 'normal',
      });
      setActor(actors, 'interface', {
        visible: true,
        opacity: 0.5,
        position: [0.3, 0, 0.35],
        rotationYDeg: 0,
        emphasis: 'ghost',
      });
      setActor(actors, 'computer', {
        visible: true,
        opacity: 0.5,
        position: [2.05, 0, 0.25],
        rotationYDeg: -14,
        emphasis: 'ghost',
        variant: 'laptop',
      });
      setActor(actors, 'audio', {
        visible: true,
        opacity: 1,
        position: [-1.55, 0, -2.15],
        rotationYDeg: 0,
        emphasis: 'active',
      });
      setCable(cables, 'usb', {
        progress: 1,
        opacity: 0.45,
        tone: 'ink',
        pulse: 'none',
      });
      setCable(cables, 'dinOutToIn', {
        progress: 1,
        opacity: 0.45,
        tone: 'ink',
        pulse: 'none',
      });
      setCable(cables, 'dinInToOut', {
        progress: 1,
        opacity: 0.45,
        tone: 'ink',
        pulse: 'none',
      });
      setCable(cables, 'audioDirect', {
        progress: 1,
        opacity: 1,
        tone: 'accent',
        pulse: 'forward',
      });
      camera = detailActive
        ? {
            target: [-1.55, 0.28, -0.9],
            azimuthDeg: 142,
            elevationDeg: 18,
            distance: 5.8,
            frustumHeight: 2.85,
            perspFactor: 0.88,
          }
        : {
            target: [-0.6, 0.38, -0.4],
            azimuthDeg: 28,
            elevationDeg: 28,
            distance: 10.5,
            frustumHeight: 4.9,
            perspFactor: 0,
          };
      callouts = [
        {
          id: 'audio-out',
          label: '¼" Audio Out',
          sublabel: 'Analog sound',
          actor: 'synth',
          socket: 'audioOut',
          offset: [-0.25, 0.45, -0.1],
          tone: 'accent',
        },
        {
          id: 'audio-speakers',
          label: 'Speakers / Mixer',
          sublabel: 'Direct connection',
          actor: 'audio',
          socket: 'audioIn',
          offset: [0, 0.55, -0.1],
          tone: 'ok',
        },
        {
          id: 'audio-midi-only',
          label: 'MIDI Only',
          sublabel: 'Zero added latency',
          actor: 'computer',
          socket: 'top',
          offset: [0, 0.45, 0],
          tone: 'ink',
        },
      ];
    }
  } else {
    gridOpacity = 0.35;
    screenActive = true;
    knobSyncActive = true;
    const overhead = applySingleOverheadPose({
      actors,
      cables,
      scenarioId,
      variationId,
    });
    camera = overhead.camera;
    wifiLink = overhead.wifiLink;
    callouts = overhead.callouts;
  }

  actors.interface.variant = 'single';

  return {
    camera,
    gridOpacity,
    screenActive,
    badAdapterVisible,
    knobSyncActive,
    synth2KnobSyncActive: false,
    wifiLink,
    callouts,
  };
}

function resolveDualSynthPose({
  sectionId,
  subsectionId,
  scenarioId,
  variationId,
  detailActive,
  actors,
  cables,
}) {
  let camera;
  let gridOpacity = 0;
  let screenActive = false;
  let badAdapterVisible = false;
  let knobSyncActive = false;
  let synth2KnobSyncActive = false;
  let wifiLink = {
    active: false,
    fromActor: 'computer',
    toActor: 'tablet',
    tone: 'accent',
  };
  let callouts;

  if (sectionId === 'parts') {
    if (subsectionId === 'adapter-check') {
      setActor(actors, 'synth', {
        visible: true,
        opacity: 0.28,
        position: [-3.45, 0, 0.45],
        rotationYDeg: 0,
        emphasis: 'ghost',
      });
      setActor(actors, 'synth2', {
        visible: true,
        opacity: 0.28,
        position: [-0.35, 0, 0.45],
        rotationYDeg: 0,
        emphasis: 'ghost',
      });
      setActor(actors, 'interface', {
        visible: true,
        opacity: 1,
        position: [1.95, 0, 0.35],
        rotationYDeg: 0,
        emphasis: 'active',
        variant: 'dual',
      });
      setActor(actors, 'computer', {
        visible: true,
        opacity: 0.28,
        position: [4.35, 0, 0.3],
        rotationYDeg: -14,
        emphasis: 'ghost',
        variant: 'laptop',
      });
      badAdapterVisible = true;
      camera = {
        target: [2.25, 0.28, 0.35],
        azimuthDeg: 18,
        elevationDeg: 24,
        distance: 9,
        frustumHeight: 4.1,
        perspFactor: 0,
      };
      callouts = [
        {
          id: 'dual-parts-ok',
          label: '2-Port USB-MIDI',
          sublabel: 'Dedicated P1 + P2',
          actor: 'interface',
          socket: 'top',
          offset: [-0.25, 0.58, 0],
          tone: 'ok',
        },
        {
          id: 'dual-parts-bad',
          label: 'Generic Splitter',
          sublabel: 'Drops patch data',
          actor: 'interface',
          socket: 'badAdapter',
          offset: [0.35, 0.48, 0.1],
          tone: 'ban',
        },
      ];
    } else {
      setActor(actors, 'synth', {
        visible: true,
        opacity: 1,
        position: [-3.45, 0, 0.45],
        rotationYDeg: 0,
        emphasis: 'normal',
      });
      setActor(actors, 'synth2', {
        visible: true,
        opacity: 1,
        position: [-0.35, 0, 0.45],
        rotationYDeg: 0,
        emphasis: 'normal',
      });
      setActor(actors, 'interface', {
        visible: true,
        opacity: 1,
        position: [1.95, 0, 0.35],
        rotationYDeg: 0,
        emphasis: 'normal',
        variant: 'dual',
      });
      setActor(actors, 'computer', {
        visible: true,
        opacity: 1,
        position: [3.85, 0, 0.3],
        rotationYDeg: -14,
        emphasis: 'normal',
        variant: 'laptop',
      });
      setActor(actors, 'tablet', {
        visible: true,
        opacity: 0.95,
        position: [1.85, 0, -1.95],
        rotationYDeg: 0,
        emphasis: 'normal',
      });
      camera = {
        target: [0.15, 0.35, -0.25],
        azimuthDeg: 24,
        elevationDeg: 28,
        distance: 13,
        frustumHeight: 6.4,
        perspFactor: 0,
      };
      callouts = [
        {
          id: 'dual-p-s1',
          label: '1 · Synth 1',
          sublabel: '5-pin DIN rear',
          actor: 'synth',
          socket: 'top',
          offset: [0, 0.45, 0.15],
          tone: 'ink',
        },
        {
          id: 'dual-p-s2',
          label: '2 · Synth 2',
          sublabel: '5-pin DIN rear',
          actor: 'synth2',
          socket: 'top',
          offset: [0, 0.45, 0.15],
          tone: 'ink',
        },
        {
          id: 'dual-p-box',
          label: '3 · 2-Port MIDI',
          sublabel: 'Buffered box',
          actor: 'interface',
          socket: 'top',
          offset: [0, 0.45, 0.25],
          tone: 'ink',
        },
        {
          id: 'dual-p-ipad',
          label: '4 · iPad',
          sublabel: 'Wireless screen',
          actor: 'tablet',
          socket: 'top',
          offset: [0, 0.55, -0.2],
          tone: 'accent',
        },
      ];
    }
  } else if (sectionId === 'usb') {
    setActor(actors, 'synth', {
      visible: true,
      opacity: 0.42,
      position: [-3.45, 0, 0.45],
      rotationYDeg: 0,
      emphasis: 'ghost',
    });
    setActor(actors, 'synth2', {
      visible: true,
      opacity: 0.42,
      position: [-0.35, 0, 0.45],
      rotationYDeg: 0,
      emphasis: 'ghost',
    });
    setActor(actors, 'interface', {
      visible: true,
      opacity: 1,
      position: [1.95, 0, 0.35],
      rotationYDeg: 0,
      emphasis: 'active',
      variant: 'dual',
    });
    setActor(actors, 'computer', {
      visible: true,
      opacity: 1,
      position: [3.85, 0, 0.3],
      rotationYDeg: -14,
      emphasis: 'active',
      variant: 'laptop',
    });
    setCable(cables, 'usb', {
      progress: 1,
      opacity: 1,
      tone: 'accent',
      pulse: 'forward',
      dashed: false,
    });
    camera = detailActive
      ? {
          target: [2.85, 0.26, 0.3],
          azimuthDeg: 28,
          elevationDeg: 16,
          distance: 5.2,
          frustumHeight: 2.5,
          perspFactor: 0.88,
        }
      : {
          target: [2.5, 0.32, 0.3],
          azimuthDeg: 22,
          elevationDeg: 25,
          distance: 10,
          frustumHeight: 4.8,
          perspFactor: 0,
        };
    callouts = [
      {
        id: 'dual-usb-box',
        label: '2-Port MIDI USB',
        sublabel: 'Feeds P1 + P2',
        actor: 'interface',
        socket: 'usb',
        offset: [-0.2, 0.58, 0.1],
        tone: 'accent',
      },
      {
        id: 'dual-usb-host',
        label: 'Computer USB',
        sublabel: 'PatchScreen Hub',
        actor: 'computer',
        socket: 'usb',
        offset: [0.1, 0.58, 0],
        tone: 'ink',
      },
    ];
  } else if (sectionId === 'midi') {
    setActor(actors, 'synth', {
      visible: true,
      opacity: subsectionId === 'synth2-port2' ? 0.72 : 1,
      position: [-3.45, 0, 0.45],
      rotationYDeg: 0,
      emphasis: subsectionId === 'synth2-port2' ? 'normal' : 'active',
    });
    setActor(actors, 'synth2', {
      visible: true,
      opacity: subsectionId === 'synth1-port1' ? 0.42 : 1,
      position: [-0.35, 0, 0.45],
      rotationYDeg: 0,
      emphasis: subsectionId === 'synth1-port1' ? 'ghost' : 'active',
    });
    setActor(actors, 'interface', {
      visible: true,
      opacity: 1,
      position: [1.95, 0, 0.35],
      rotationYDeg: 0,
      emphasis: 'active',
      variant: 'dual',
    });
    setActor(actors, 'computer', {
      visible: true,
      opacity: 0.42,
      position: [3.85, 0, 0.3],
      rotationYDeg: -14,
      emphasis: 'ghost',
      variant: 'laptop',
    });
    setCable(cables, 'usb', {
      progress: 1,
      opacity: 0.62,
      tone: 'ink',
      pulse: 'none',
      dashed: false,
    });

    if (subsectionId === 'synth1-port1') {
      setCable(cables, 'dinOutToIn', {
        progress: 1,
        opacity: 1,
        tone: 'accent',
        pulse: 'forward',
      });
      setCable(cables, 'dinInToOut', {
        progress: 1,
        opacity: 1,
        tone: 'accent',
        pulse: 'forward',
      });
      callouts = [
        {
          id: 'dual-m1-s1',
          label: 'Synth 1 DIN',
          sublabel: 'OUT ↔ IN',
          actor: 'synth',
          socket: 'midiOut',
          offset: [0, 0.72, -0.2],
          tone: 'accent',
        },
        {
          id: 'dual-m1-p1',
          label: 'Port 1',
          sublabel: 'Dedicated pair',
          actor: 'interface',
          socket: 'dinOut',
          offset: [0, 0.65, -0.15],
          tone: 'accent',
        },
        {
          id: 'dual-m1-usb',
          label: 'Skip Old USB',
          sublabel: 'Use rear DIN',
          actor: 'synth',
          socket: 'legacyUsb',
          offset: [-0.25, -0.22, -0.25],
          tone: 'ban',
        },
      ];
    } else if (subsectionId === 'pin-check-3d') {
      setCable(cables, 'dinOutToIn', {
        progress: 1,
        opacity: 0.94,
        tone: 'ink',
        pulse: 'forward',
      });
      setCable(cables, 'dinInToOut', {
        progress: 1,
        opacity: 0.94,
        tone: 'ink',
        pulse: 'bidirectional',
      });
      setCable(cables, 'din2OutToIn', {
        progress: 1,
        opacity: 1,
        tone: 'accent',
        pulse: 'forward',
      });
      setCable(cables, 'din2InToOut', {
        progress: 1,
        opacity: 1,
        tone: 'accent',
        pulse: 'bidirectional',
      });
      callouts = [
        {
          id: 'dual-m3-s1',
          label: 'Port 1 ↔ Synth 1',
          sublabel: 'Rear 2-way',
          actor: 'synth',
          socket: 'midiOut',
          offset: [0.3, 0.85, -0.2],
          tone: 'ink',
        },
        {
          id: 'dual-m3-s2',
          label: 'Port 2 ↔ Synth 2',
          sublabel: 'Rear 2-way',
          actor: 'synth2',
          socket: 'midiOut',
          offset: [0.1, 0.58, -0.2],
          tone: 'accent',
        },
        {
          id: 'dual-m3-box',
          label: '4 Cables Done',
          sublabel: 'Zero splitters',
          actor: 'interface',
          socket: 'din2In',
          offset: [0, 0.82, -0.2],
          tone: 'ok',
        },
      ];
    } else {
      // synth2-port2
      setCable(cables, 'dinOutToIn', {
        progress: 1,
        opacity: 0.82,
        tone: 'ink',
        pulse: 'forward',
      });
      setCable(cables, 'dinInToOut', {
        progress: 1,
        opacity: 0.82,
        tone: 'ink',
        pulse: 'forward',
      });
      setCable(cables, 'din2OutToIn', {
        progress: 1,
        opacity: 1,
        tone: 'accent',
        pulse: 'forward',
      });
      setCable(cables, 'din2InToOut', {
        progress: 1,
        opacity: 1,
        tone: 'accent',
        pulse: 'forward',
      });
      callouts = [
        {
          id: 'dual-m2-s1',
          label: 'Port 1 Done',
          sublabel: 'Synth 1 linked',
          actor: 'synth',
          socket: 'midiOut',
          offset: [0.2, 0.72, -0.2],
          tone: 'ok',
        },
        {
          id: 'dual-m2-s2',
          label: 'Synth 2 DIN',
          sublabel: 'OUT ↔ IN',
          actor: 'synth2',
          socket: 'midiOut',
          offset: [0.15, 0.65, -0.2],
          tone: 'accent',
        },
        {
          id: 'dual-m2-p2',
          label: 'Port 2',
          sublabel: 'Dedicated pair',
          actor: 'interface',
          socket: 'din2Out',
          offset: [-0.05, 0.72, -0.15],
          tone: 'accent',
        },
      ];
    }

    camera = detailActive
      ? {
          target: [-0.65, 0.28, -0.25],
          azimuthDeg: 168,
          elevationDeg: 16,
          distance: 8.2,
          frustumHeight: 4.35,
          perspFactor: 0.9,
        }
      : {
          target: [-0.75, 0.32, -0.15],
          azimuthDeg: 168,
          elevationDeg: 23,
          distance: 13,
          frustumHeight: 5.5,
          perspFactor: 0,
        };
  } else if (sectionId === 'ipad') {
    const isAutoFollow = subsectionId === 'auto-follow';

    setActor(actors, 'synth', {
      visible: true,
      opacity: 1,
      position: [-3.45, 0, 0.45],
      rotationYDeg: 0,
      emphasis: isAutoFollow ? 'active' : 'normal',
    });
    setActor(actors, 'synth2', {
      visible: true,
      opacity: 1,
      position: [-0.35, 0, 0.45],
      rotationYDeg: 0,
      emphasis: isAutoFollow ? 'active' : 'normal',
    });
    setActor(actors, 'interface', {
      visible: true,
      opacity: 0.92,
      position: [1.95, 0, 0.35],
      rotationYDeg: 0,
      emphasis: 'normal',
      variant: 'dual',
    });
    setActor(actors, 'computer', {
      visible: true,
      opacity: 1,
      position: [3.85, 0, 0.3],
      rotationYDeg: -14,
      emphasis: 'active',
      variant: 'laptop',
    });
    setActor(actors, 'tablet', {
      visible: true,
      opacity: 1,
      position: [0.55, 0, -2.15],
      rotationYDeg: 0,
      emphasis: 'active',
    });
    setActor(actors, 'audio', {
      visible: true,
      opacity: isAutoFollow ? 0.85 : 0.42,
      position: [-3.25, 0, -2.35],
      rotationYDeg: 0,
      emphasis: isAutoFollow ? 'normal' : 'ghost',
    });

    setCable(cables, 'usb', {
      progress: 1,
      opacity: 0.9,
      tone: 'ink',
      pulse: isAutoFollow ? 'bidirectional' : 'none',
    });
    setCable(cables, 'dinOutToIn', {
      progress: 1,
      opacity: 0.9,
      tone: isAutoFollow ? 'accent' : 'ink',
      pulse: isAutoFollow ? 'forward' : 'none',
    });
    setCable(cables, 'dinInToOut', {
      progress: 1,
      opacity: 0.9,
      tone: 'ink',
      pulse: isAutoFollow ? 'forward' : 'none',
    });
    setCable(cables, 'din2OutToIn', {
      progress: 1,
      opacity: 0.9,
      tone: isAutoFollow ? 'accent' : 'ink',
      pulse: isAutoFollow ? 'forward' : 'none',
    });
    setCable(cables, 'din2InToOut', {
      progress: 1,
      opacity: 0.9,
      tone: 'ink',
      pulse: isAutoFollow ? 'forward' : 'none',
    });
    setCable(cables, 'audioDirect', {
      progress: 1,
      opacity: isAutoFollow ? 0.85 : 0.45,
      tone: isAutoFollow ? 'ink' : 'ghost',
      pulse: isAutoFollow ? 'forward' : 'none',
    });
    setCable(cables, 'audio2Direct', {
      progress: 1,
      opacity: isAutoFollow ? 0.85 : 0.45,
      tone: isAutoFollow ? 'ink' : 'ghost',
      pulse: isAutoFollow ? 'forward' : 'none',
    });

    screenActive = true;
    knobSyncActive = isAutoFollow;
    synth2KnobSyncActive = isAutoFollow;
    wifiLink = {
      active: true,
      fromActor: 'computer',
      toActor: 'tablet',
      tone: 'accent',
    };

    camera = detailActive
      ? {
          target: [0.05, 0.32, -0.4],
          azimuthDeg: 20,
          elevationDeg: 16,
          distance: 9.2,
          frustumHeight: 6.35,
          perspFactor: 0.88,
        }
      : {
          target: [0.2, 0.35, -0.55],
          azimuthDeg: 22,
          elevationDeg: 27,
          distance: 13,
          frustumHeight: isAutoFollow ? 7.5 : 7.2,
          perspFactor: 0,
        };

    callouts = isAutoFollow
      ? [
          {
            id: 'dual-live-s1',
            label: 'Turn Either Synth',
            sublabel: 'Moves in sync',
            actor: 'synth',
            socket: 'front',
            offset: [0, 0.58, 0.15],
            tone: 'accent',
          },
          {
            id: 'dual-live-ipad',
            label: 'Auto-Follow iPad',
            sublabel: 'Zero cables',
            actor: 'tablet',
            socket: 'top',
            offset: [0, 0.65, -0.35],
            tone: 'accent',
          },
          {
            id: 'dual-live-audio',
            label: 'Direct Audio',
            sublabel: 'Both synths',
            actor: 'audio',
            socket: 'top',
            offset: [-0.15, 0.45, -0.25],
            tone: 'ok',
          },
        ]
      : [
          {
            id: 'dual-pair-ipad',
            label: 'Wireless iPad',
            sublabel: 'Local Wi-Fi only',
            actor: 'tablet',
            socket: 'top',
            offset: [0, 0.65, -0.3],
            tone: 'accent',
          },
          {
            id: 'dual-pair-hub',
            label: 'Local Hub',
            sublabel: 'Same Wi-Fi',
            actor: 'computer',
            socket: 'screen',
            offset: [0, 0.55, 0],
            tone: 'ok',
          },
          {
            id: 'dual-pair-audio',
            label: 'Direct Audio',
            sublabel: 'Bypasses iPad',
            actor: 'audio',
            socket: 'top',
            offset: [-0.15, 0.42, -0.25],
            tone: 'ink',
          },
        ];
  } else {
    gridOpacity = 0.35;
    screenActive = true;
    knobSyncActive = true;
    synth2KnobSyncActive = true;
    const overhead = applyDualOverheadPose({
      actors,
      cables,
      scenarioId,
      variationId,
    });
    camera = overhead.camera;
    wifiLink = overhead.wifiLink;
    callouts = overhead.callouts;
  }

  actors.interface.variant = 'dual';

  return {
    camera,
    gridOpacity,
    screenActive,
    badAdapterVisible,
    knobSyncActive,
    synth2KnobSyncActive,
    wifiLink,
    callouts,
  };
}

export function resolveScenePose({
  guideId = 'single-synth',
  sectionId,
  subsectionId,
  scenarioId,
  variationId,
  detailActive = false,
  synthFormFactor = 'groovebox',
  synth2FormFactor,
} = {}) {
  const guide = getGuideById(guideId);
  const resolvedGuideId = guide.id;
  const section = getSectionById(sectionId, resolvedGuideId);
  const resolvedSectionId = section.id;
  const resolvedSubsectionId = normalizeSubsection(
    section,
    subsectionId,
    resolvedGuideId,
  );
  const scenario = getScenarioById(scenarioId, resolvedGuideId);
  const resolvedScenarioId = scenario.id;
  const resolvedVariationId = normalizeVariation(
    scenario,
    variationId,
    resolvedGuideId,
  );
  const resolvedSynthFormFactor = normalizeSynthFormFactor(synthFormFactor);
  const resolvedSynth2FormFactor = synth2FormFactor
    ? normalizeSynthFormFactor(synth2FormFactor)
    : getComplementarySynthFormFactor(resolvedSynthFormFactor);

  const activeSub = section.subsections.find(
    (sub) => sub.id === resolvedSubsectionId,
  );
  const hasClickableDetail = Boolean(section.detailView);
  const resolvedDetailActive =
    (hasClickableDetail && Boolean(detailActive)) ||
    Boolean(activeSub?.isDetail);
  const isOverhead = Boolean(section.isOverhead);

  const actors = createBaseActors();
  const cables = createBaseCables();

  const resolved =
    resolvedGuideId === 'dual-synth-ipad'
      ? resolveDualSynthPose({
          sectionId: resolvedSectionId,
          subsectionId: resolvedSubsectionId,
          scenarioId: resolvedScenarioId,
          variationId: resolvedVariationId,
          detailActive: resolvedDetailActive,
          actors,
          cables,
        })
      : resolveSingleSynthPose({
          sectionId: resolvedSectionId,
          subsectionId: resolvedSubsectionId,
          scenarioId: resolvedScenarioId,
          variationId: resolvedVariationId,
          detailActive: resolvedDetailActive,
          actors,
          cables,
        });

  // Keep synth form factors consistent across every pose
  actors.synth.variant = resolvedSynthFormFactor;
  actors.synth2.variant = resolvedSynth2FormFactor;

  // Ensure every ACTOR_ID and CABLE_ID is always normalized cleanly
  for (const id of ACTOR_IDS) {
    actors[id].opacity = clamp01(actors[id].opacity);
  }
  for (const id of CABLE_IDS) {
    cables[id].progress = clamp01(cables[id].progress);
    cables[id].opacity = clamp01(cables[id].opacity);
  }

  return {
    guideId: resolvedGuideId,
    sectionId: resolvedSectionId,
    subsectionId: resolvedSubsectionId,
    scenarioId: resolvedScenarioId,
    variationId: resolvedVariationId,
    synthFormFactor: resolvedSynthFormFactor,
    synth2FormFactor: resolvedSynth2FormFactor,
    detailActive: resolvedDetailActive,
    isOverhead,
    camera: resolved.camera,
    gridOpacity: resolved.gridOpacity,
    screenActive: resolved.screenActive,
    badAdapterVisible: resolved.badAdapterVisible,
    knobSyncActive: resolved.knobSyncActive,
    synth2KnobSyncActive: resolved.synth2KnobSyncActive,
    wifiLink: resolved.wifiLink,
    actors,
    cables,
    callouts: resolved.callouts,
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
