import {
  ACTOR_IDS,
  CABLE_IDS,
  LABELS,
  getSectionById,
  normalizeDetailLevel,
} from './sections.js';

const HERO_CABLE_OPACITY = 0.95;
const GHOST_OPACITY = 0.5;
/** How far the camera leans into perspective while the visitor orbits. */
const ORBIT_PERSP_FACTOR = 0.88;
/** Widest desk spacing; `computeStageSpread` tops out here on very wide stages. */
const MAX_SPREAD = 1.25;
/** Spreads of a tablet-width stage (about 740px to 860px): wide, but no taller than a phone's. */
const TABLET_SPREAD_MIN = 0.3;
const TABLET_SPREAD_MAX = 0.5;
/** From this spread up (about 1010px) the stage is a desktop one: wide and tall. */
const DESKTOP_SPREAD = 0.75;

function clamp01(value) {
  if (value <= 0) return 0;
  if (value >= 1) return 1;
  return value;
}

function lerp(a, b, t) {
  return a + (b - a) * t;
}

/**
 * A value keyed to the three stage shapes. The phone stage (spread 0) is narrow but roughly
 * square, the tablet stage is wide but short, and the desktop stage is wide and tall. Chips stay
 * the same size on all three, so the ghosts and their chips cannot stand in the same place on
 * each. The value eases from `phone` to `tablet`, holds across the tablet spreads, then eases
 * to `desktop`, which applies as given from DESKTOP_SPREAD up.
 */
function byStage(s, phone, tablet, desktop) {
  const compact = lerp(phone, tablet, clamp01(s / TABLET_SPREAD_MIN));
  const roomy = clamp01((s - TABLET_SPREAD_MAX) / (DESKTOP_SPREAD - TABLET_SPREAD_MAX));
  return lerp(compact, desktop, roomy);
}

function clampSpread(v) {
  return !Number.isFinite(v) ? 0 : Math.max(0, Math.min(MAX_SPREAD, v));
}

/**
 * The view height the engine really shows for a pose's `frustumHeight` on a stage of the given
 * shape (width / height). A stage narrower than the threshold keeps the pose's width by showing
 * more height. Overhead layouts use a tighter threshold so diagrams fill split panes; the 3/4
 * views keep 1.65 so wide hardware rigs never clip horizontally.
 */
export function effectiveFrustumHeight(baseHeight, aspect, isOverhead = false) {
  const minAspect = isOverhead ? 1.28 : 1.65;
  if (aspect < minAspect) {
    return baseHeight * (minAspect / Math.max(aspect, 0.55));
  }
  return baseHeight;
}

export function computeStageSpread(stageWidthPx) {
  if (!Number.isFinite(stageWidthPx) || stageWidthPx <= 560) return 0;
  if (stageWidthPx <= 1160) return (stageWidthPx - 560) / 600;
  return Math.min(MAX_SPREAD, 1 + ((stageWidthPx - 1160) / 560) * (MAX_SPREAD - 1));
}

/**
 * Where the two left-margin ghosts stand beside the two-synth desk. Their chips need room too,
 * and how much the margin offers depends on the stage:
 *  - desktop: the speakers stand well behind the heroes, the DAW monitor beside the laptop;
 *  - tablet: there is no headroom, so the speakers come forward into the top-left corner and
 *    the monitor moves down beside the keyboard synth, clear of the speakers' cable;
 *  - phone: there is no width, so the monitor stays tucked against the laptop and the
 *    speakers stand above it, clear of the laptop's chip. With a DAW on stage the camera
 *    looks further left, so there they step left with it.
 * The x of each is given as its distance left of the keyboard synth's column.
 */
function ghostLayoutFor(sectionId, s, colX) {
  const withDaw = sectionId === 'with-daw';
  return {
    audio: [
      -colX - byStage(s, withDaw ? 4.6 : 3.3, withDaw ? 4.6 : 3.05, lerp(2.95, 3.5, s)),
      0,
      byStage(s, withDaw ? -4.7 : -6.2, withDaw ? -2.25 : -2.6, lerp(-5.0, -6.0, s)),
    ],
    workstation: [
      -colX - byStage(s, 2.85, 2.3, lerp(4.55, 6.2, s) - colX),
      0,
      byStage(s, -0.3, 4.2, lerp(-0.65, -0.85, s)),
    ],
  };
}

/**
 * World positions for every actor in a scenario. Hidden actors get positions too, so they
 * fade in where they belong instead of sliding in. `two-synths` and `with-daw` share one
 * hero layout on purpose: no hero moves when the DAW appears.
 */
function layoutFor(sectionId, s) {
  const colX = lerp(2.35, 3.4, s);
  const multi = {
    synth: [-colX, 0, lerp(0.55, 0.98, s)],
    computer: [-colX, 0, lerp(-1.45, -2.2, s)],
    synth2: [colX, 0, lerp(0.55, 0.98, s)],
    tablet: [colX + lerp(0.18, 0.28, s), 0, lerp(-1.62, -2.38, s)],
    interface: [0, 0, lerp(-0.3, -0.15, s)],
    largeKeys2: [colX, 0, lerp(2.25, 3.15, s)],
    ...ghostLayoutFor(sectionId, s, colX),
  };
  if (sectionId !== 'one-synth') return multi;
  return {
    ...multi,
    synth: [lerp(-0.85, -1.3, s), 0, lerp(0.85, 1.42, s)],
    computer: [lerp(-0.85, -1.3, s), 0, lerp(-1.35, -2.1, s)],
    interface: [lerp(1.05, 1.9, s), 0, lerp(-0.35, -0.2, s)],
    // On a phone the speakers stand a little further from the laptop, so their chip clears its.
    audio: [byStage(s, -3.0, -3.1, lerp(-2.75, -3.75, s)), 0, lerp(-2.35, -3.15, s)],
  };
}

/** Flat resting camera and the perspective camera used while orbiting, per scenario. */
function cameraFor(sectionId, s, orbiting) {
  if (sectionId === 'one-synth') {
    return orbiting
      ? {
          target: [lerp(-0.45, -0.6, s), 0.34, -0.15],
          azimuthDeg: 24,
          elevationDeg: 17,
          distance: lerp(6.8, 8.2, s),
          frustumHeight: lerp(3.85, 4.75, s),
          perspFactor: ORBIT_PERSP_FACTOR,
        }
      : {
          // A tablet stage is short: aim higher there, so the scene sits lower and the
          // speakers' chip clears the Detail pills.
          target: [lerp(-0.55, -0.75, s), byStage(s, 0.34, 0.7, 0.34), -0.25],
          azimuthDeg: 22,
          elevationDeg: 27,
          distance: lerp(12.5, 14.5, s),
          frustumHeight: lerp(5.3, 6.25, s),
          perspFactor: 0,
        };
  }
  if (sectionId === 'two-synths') {
    return orbiting
      ? {
          target: [0, 0.32, 0.25],
          azimuthDeg: 18,
          elevationDeg: 17,
          distance: lerp(9.6, 11.4, s),
          frustumHeight: lerp(5.45, 6.55, s),
          perspFactor: ORBIT_PERSP_FACTOR,
        }
      : {
          // Aimed above the desk, so the scene sits low enough for the speakers and their chip
          // to stand between it and the Detail pills. Chips are largest against a phone's
          // scene, so that is where it aims highest.
          target: [0, lerp(1.22, 0.62, s), 0.25],
          azimuthDeg: 14,
          elevationDeg: 27,
          distance: lerp(14.2, 16.2, s),
          frustumHeight: lerp(6.9, 8.2, s),
          perspFactor: 0,
        };
  }
  return orbiting
    ? {
        target: [lerp(-0.85, -1.15, s), 0.32, 0.15],
        azimuthDeg: 20,
        elevationDeg: 17,
        distance: lerp(10.4, 12.4, s),
        frustumHeight: lerp(5.95, 7.15, s),
        perspFactor: ORBIT_PERSP_FACTOR,
      }
    : {
        target: [lerp(-0.85, -1.15, s), 0.34, 0.15],
        azimuthDeg: 16,
        elevationDeg: 28,
        distance: lerp(14.8, 16.8, s),
        frustumHeight: lerp(7.45, 8.9, s),
        perspFactor: 0,
      };
}

function hiddenCable(id) {
  return {
    progress: 0,
    opacity: 0,
    tone: id === 'keys2Hub' || id === 'audioDirect' || id === 'dawVirtual' ? 'ghost' : 'ink',
    pulse: 'none',
    dashed: id === 'dawVirtual',
  };
}

/**
 * Pure scene pose for one cell of the scenario × detail grid.
 *  - sectionId:   'one-synth' | 'two-synths' | 'with-daw'
 *  - detailLevel: 'idea' | 'connect' | 'studio'
 *  - orbitActive: the visitor is dragging the stage (only honoured at 'connect')
 *  - spread:      0..MAX_SPREAD desk spacing from stage width
 */
export function resolveScenePose({
  sectionId,
  detailLevel,
  orbitActive = false,
  spread = 0,
} = {}) {
  const s = clampSpread(spread);
  const section = getSectionById(sectionId);
  const level = normalizeDetailLevel(detailLevel);

  const multi = section.id !== 'one-synth';
  const withDaw = section.id === 'with-daw';
  const showWiring = level !== 'idea';
  const showStudio = level === 'studio';
  const orbiting = level === 'connect' && Boolean(orbitActive);

  const positions = layoutFor(section.id, s);

  const show = {
    synth: 1,
    computer: 1,
    synth2: multi ? 1 : 0,
    tablet: multi ? 1 : 0,
    interface: showWiring ? 1 : 0,
    audio: showStudio ? GHOST_OPACITY : 0,
    largeKeys2: multi && showStudio ? GHOST_OPACITY : 0,
    workstation: withDaw ? GHOST_OPACITY : 0,
  };
  const variants = {
    synth: 'keyboard',
    synth2: 'rack',
    largeKeys2: 'keyboard',
    interface: multi ? 'dual' : 'single',
    computer: 'laptop',
    tablet: 'default',
    audio: 'default',
    workstation: 'default',
  };
  const rotations = { computer: multi ? 4 : 0, tablet: -4 };

  const actors = {};
  for (const id of ACTOR_IDS) {
    const opacity = show[id] ?? 0;
    actors[id] = {
      visible: opacity > 0,
      opacity,
      position: positions[id],
      rotationYDeg: rotations[id] ?? 0,
      variant: variants[id],
    };
  }

  const cables = {};
  for (const id of CABLE_IDS) cables[id] = hiddenCable(id);

  const on = (id, patch) => {
    cables[id] = { ...cables[id], progress: 1, opacity: HERO_CABLE_OPACITY, ...patch };
  };

  if (!showWiring) {
    on('midiDirect', { tone: 'ink' });
    if (multi) on('midi2Direct', { tone: 'inkCyan' });
  } else {
    on('usb', { tone: 'ink' });
    on('dinOutToIn', { tone: 'ink' });
    on('dinInToOut', { tone: 'ink', pulse: 'forward' });
    if (multi) {
      on('din2OutToIn', { tone: 'inkCyan' });
      on('din2InToOut', { tone: 'inkCyan', pulse: 'forward' });
    }
    if (withDaw) on('dawVirtual', { tone: 'ghost', opacity: GHOST_OPACITY, dashed: true });
  }
  if (showStudio) {
    on('audioDirect', { tone: 'ghost', opacity: GHOST_OPACITY });
    if (multi) on('keys2Hub', { tone: 'ghost', opacity: GHOST_OPACITY });
  }

  const callouts = [
    {
      id: 'screen-a',
      label: LABELS.screenA,
      sublabel: '',
      actor: 'computer',
      socket: 'screen',
      offset: multi ? [0, 0.56, -0.1] : [0.45, 0.72, -0.1],
      tone: 'accent',
    },
  ];
  if (!multi) {
    callouts.push({
      id: 'lcd-a',
      label: LABELS.lcd,
      sublabel: '',
      actor: 'synth',
      socket: 'top',
      // Nudged left on a phone, where the chip would otherwise run over the laptop's corner.
      offset: [byStage(s, -1.2, -0.95, -0.95), 0.02, 0],
      tone: 'ink',
    });
  }
  if (multi) {
    callouts.push({
      id: 'screen-b',
      label: LABELS.screenB,
      sublabel: '',
      actor: 'tablet',
      socket: 'top',
      offset: [0, 0.58, -0.15],
      tone: 'cyan',
    });
  }
  if (withDaw) {
    callouts.push({
      id: 'daw',
      label: LABELS.daw,
      sublabel: '',
      actor: 'workstation',
      socket: 'top',
      offset: [byStage(s, 0.15, 0, -0.28), byStage(s, -0.53, 0.34, 0.34), 0],
      tone: 'ink',
      muted: true,
    });
  }
  if (showWiring) {
    callouts.push({
      id: 'iface',
      label: LABELS.iface,
      sublabel: '',
      actor: 'interface',
      socket: 'top',
      // Nudged right on a phone, where the chip would otherwise run over the laptop's corner.
      offset: [byStage(s, 0.7, 0, 0), 0.2, 0],
      tone: 'ink',
      muted: true,
    });
  }
  if (showStudio) {
    callouts.push({
      id: 'audio',
      label: LABELS.audio,
      sublabel: '',
      actor: 'audio',
      socket: 'top',
      offset: [multi ? byStage(s, 0, 0, -0.58) : -0.58, 0.14, 0],
      tone: 'ink',
      muted: true,
    });
  }

  return {
    sectionId: section.id,
    detailLevel: level,
    orbiting,
    isOverhead: false,
    spread: s,
    camera: cameraFor(section.id, s, orbiting),
    gridOpacity: 0,
    screenActive: true,
    knobSyncActive: true,
    synth2KnobSyncActive: multi,
    keys2Active: multi && showStudio,
    wifiLink: {
      active: multi && showWiring,
      fromActor: 'computer',
      toActor: 'tablet',
      tone: 'cyan',
    },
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
