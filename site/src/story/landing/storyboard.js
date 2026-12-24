/**
 * 5-stop minimal storyboard for PatchScreen's landing page.
 * All poses are stage fractions (see stageEngine.js); portrait/phone override x/w only.
 */
export const NATIVE = {
  heroPhoto: { w: 748, h: 584 },
  tablet: { w: 760, h: 520 },
  synth: { w: 600, h: 308 },
  daw: { w: 320, h: 380 },
};

const HERO_PHOTO_REST = { x: 0.235, y: 0.0, w: 0.47, opacity: 1 };
const HERO_PHOTO_GONE = { x: 0.235, y: -0.06, w: 0.44, opacity: 0, fade: [0, 0.35] };

// Sized and offset so SynthPlaceholder's rear MIDI cable SVG sits cleanly BELOW TabletPlaceholder
// with positive clearance at both 1440×900 and 1280×720 (zero overlap).
const TABLET_SCREEN = { x: 0.24, y: -0.20, w: 0.36, opacity: 1, screen: 'live' };
const SYNTH_SCREEN = { x: 0.21, y: 0.25, w: 0.33, opacity: 1 };
const DAW_HIDDEN = { x: -0.12, y: 0.04, w: 0.19, opacity: 0 };

const TABLET_EDIT = { x: 0.18, y: 0.0, w: 0.52, opacity: 1, screen: 'edit' };
const SYNTH_OFF = { x: 0.24, y: 0.40, w: 0.28, opacity: 0 };

const DAW_RECALL = { x: -0.02, y: 0.0, w: 0.18, opacity: 1 };
const TABLET_RECALL = { x: 0.28, y: 0.0, w: 0.36, opacity: 1, screen: 'recall' };

const TABLET_CLOSE = { x: 0.25, y: -0.20, w: 0.35, opacity: 1, screen: 'live' };
const SYNTH_CLOSE = { x: 0.22, y: 0.25, w: 0.32, opacity: 1 };

export const STOPS = [
  {
    id: 'hero',
    dwell: 0.6,
    copy: 'hero',
    copyExit: 'scroll',
    portrait: {
      copy: 'top',
      own: true,
      actors: {
        heroPhoto: { x: 0, w: 0.72 },
        tablet: { x: 0.05, w: 0.62, dy: -0.14 },
        synth: { x: -0.04, w: 0.48, dy: 0.19 },
        daw: { x: 0, w: 0.32 },
      },
    },
    phone: {
      actors: {
        heroPhoto: { x: 0, w: 0.88 },
      },
    },
    actors: {
      heroPhoto: HERO_PHOTO_REST,
      tablet: { ...TABLET_SCREEN, w: TABLET_SCREEN.w * 0.88, opacity: 0 },
      synth: { ...SYNTH_SCREEN, w: SYNTH_SCREEN.w * 0.88, opacity: 0 },
      daw: DAW_HIDDEN,
    },
  },
  {
    id: 'screen',
    travel: 1.0,
    dir: { x: 0, y: 1 },
    dwell: 0.7,
    copy: 'left',
    portrait: {
      copy: 'top',
      actors: {
        heroPhoto: { x: 0, w: 0.64 },
        tablet: { x: 0.04, w: 0.54, dy: -0.10 },
        synth: { x: -0.03, w: 0.44, dy: 0.16 },
        daw: { x: 0, w: 0.32 },
      },
    },
    phone: {
      actors: {
        heroPhoto: { x: 0, w: 0.72 },
        tablet: { x: 0.03, w: 0.56, dy: -0.08 },
        synth: { x: -0.02, w: 0.48, dy: 0.105 },
      },
    },
    actors: {
      heroPhoto: HERO_PHOTO_GONE,
      tablet: TABLET_SCREEN,
      synth: SYNTH_SCREEN,
      daw: DAW_HIDDEN,
    },
  },
  {
    id: 'edit',
    travel: 0.9,
    dir: { x: 1, y: 0 },
    dwell: 0.7,
    copy: 'left',
    portrait: {
      copy: 'top',
      actors: {
        heroPhoto: { x: 0, w: 0.5 },
        tablet: { x: 0, w: 0.86, dy: 0 },
        synth: { x: 0, w: 0.5 },
        daw: { x: 0, w: 0.36 },
      },
    },
    phone: {
      actors: {
        tablet: { x: 0, w: 0.88 },
      },
    },
    actors: {
      heroPhoto: HERO_PHOTO_GONE,
      tablet: TABLET_EDIT,
      synth: SYNTH_OFF,
      daw: DAW_HIDDEN,
    },
  },
  {
    id: 'recall',
    travel: 0.9,
    dir: { x: 0, y: 1 },
    dwell: 0.7,
    copy: 'left',
    portrait: {
      copy: 'top',
      actors: {
        heroPhoto: { x: 0, w: 0.5 },
        daw: { x: -0.30, w: 0.32 },
        tablet: { x: 0.18, w: 0.56 },
        synth: { x: 0, w: 0.42 },
      },
    },
    phone: {
      actors: {
        daw: { x: -0.30, w: 0.32 },
        tablet: { x: 0.18, w: 0.56 },
      },
    },
    actors: {
      heroPhoto: HERO_PHOTO_GONE,
      tablet: TABLET_RECALL,
      synth: SYNTH_OFF,
      daw: DAW_RECALL,
    },
  },
  {
    id: 'close',
    travel: 0.8,
    dir: { x: 0, y: 1 },
    dwell: 0.7,
    copy: 'closing',
    portrait: {
      copy: 'topCenter',
      own: true,
      actors: {
        heroPhoto: { x: 0, w: 0.5 },
        tablet: { x: -0.22, w: 0.50, dy: 0 },
        synth: { x: 0.27, w: 0.42, dy: 0 },
        daw: { x: 0, w: 0.32 },
      },
    },
    phone: {
      actors: {
        tablet: { x: -0.22, w: 0.50, dy: 0 },
        synth: { x: 0.27, w: 0.42, dy: 0 },
      },
    },
    actors: {
      heroPhoto: HERO_PHOTO_GONE,
      tablet: TABLET_CLOSE,
      synth: SYNTH_CLOSE,
      daw: DAW_HIDDEN,
    },
  },
];
