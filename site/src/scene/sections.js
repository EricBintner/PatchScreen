export const ACTOR_IDS = Object.freeze([
  'synth',
  'synth2',
  'largeKeys2',
  'interface',
  'computer',
  'tablet',
  'audio',
  'workstation',
]);

export const CABLE_IDS = Object.freeze([
  'midiDirect',
  'midi2Direct',
  'usb',
  'dinOutToIn',
  'dinInToOut',
  'din2OutToIn',
  'din2InToOut',
  'keys2Hub',
  'audioDirect',
  'dawVirtual',
]);

/**
 * How much of the studio is drawn. Independent of the scenario.
 * `ariaClause` is appended to the diagram's accessible name (WebGL canvas and static fallback).
 */
export const DETAIL_LEVELS = [
  { id: 'idea', label: 'The idea', ariaClause: 'showing the idea' },
  { id: 'connect', label: 'How it connects', ariaClause: 'showing how it connects' },
  { id: 'studio', label: 'In your studio', ariaClause: 'shown in your studio' },
];

export const DEFAULT_DETAIL_LEVEL = 'idea';

/** Callout chip text, shared by the WebGL scene and the static SVG fallback. */
export const LABELS = Object.freeze({
  screenA: 'Keyboard synth’s screen',
  screenB: 'Rack synth’s screen',
  lcd: 'Built-in display',
  daw: 'Your DAW · optional',
  iface: 'MIDI interface',
  audio: 'Direct audio',
});

/**
 * Which rig is on stage. `shortLabel` is both the switcher label and the card eyebrow.
 * `ariaLabel` describes the picture for screen readers; it opens the diagram's accessible name
 * (WebGL canvas and static fallback), ahead of the detail level's `ariaClause`.
 */
export const SECTIONS = [
  {
    id: 'one-synth',
    shortLabel: 'One synth',
    title: 'A full screen for your classic synth.',
    description:
      'Everything behind the two-line display, laid out on one screen. One connection to your computer: USB, or a MIDI interface.',
    ariaLabel: 'A classic keyboard synth with its own full screen on a laptop',
  },
  {
    id: 'two-synths',
    shortLabel: 'Two synths',
    title: 'Every synth gets its own screen.',
    description:
      'Plug a second synth into the same computer and open its screen on an iPad over Wi-Fi. Nothing plugs into the tablet.',
    ariaLabel: 'Two synths, each with its own screen: one on a laptop, one on a cable-free iPad',
  },
  {
    id: 'with-daw',
    shortLabel: 'With a DAW',
    title: 'Works alongside your DAW—or without one.',
    description:
      'PatchScreen is only the synth’s screen. Your DAW stays exactly as it is; an optional plugin saves patches with your song.',
    ariaLabel: 'Two synths with their own screens, beside an optional DAW',
  },
];

export function getSectionById(sectionId) {
  return SECTIONS.find((section) => section.id === sectionId) ?? SECTIONS[0];
}

/** The screen-reader description of a scenario; unknown scenarios read as the default one. */
export function getSectionAriaLabel(sectionId) {
  return getSectionById(sectionId).ariaLabel;
}

export function normalizeDetailLevel(detailLevel) {
  return DETAIL_LEVELS.some((level) => level.id === detailLevel)
    ? detailLevel
    : DEFAULT_DETAIL_LEVEL;
}

/** The screen-reader clause for a detail level; unknown levels read as the default one. */
export function getDetailAriaClause(detailLevel) {
  const id = normalizeDetailLevel(detailLevel);
  return DETAIL_LEVELS.find((level) => level.id === id).ariaClause;
}
