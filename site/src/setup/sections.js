export const ACTOR_IDS = [
  'synth',
  'synth2',
  'largeKeys1',
  'largeKeys2',
  'interface',
  'computer',
  'tablet',
  'audio',
  'workstation',
];

export const CABLE_IDS = [
  'usb',
  'dinOutToIn',
  'dinInToOut',
  'din2OutToIn',
  'din2InToOut',
  'keys1Hub',
  'keys2Hub',
  'audioDirect',
  'audio2Direct',
  'dawVirtual',
];

export const SECTIONS = [
  {
    id: 'classic-synth',
    shortLabel: 'Classic Synth',
    eyebrow: 'Scenario · Main Synth',
    title: 'A complete UI for your classic synth.',
    description:
      'Connect your main synth to your computer’s MIDI hub once. A dedicated 1:1 editor opens right behind the hardware—while analog audio goes straight to your speakers.',
    detailView: {
      id: 'classic-3d',
      label: '3D',
      trigger: 'clickable',
    },
    subsections: [],
  },
  {
    id: 'local-devices',
    shortLabel: 'Local Devices',
    eyebrow: 'Scenario · Aux & Wireless',
    title: 'Add linked MIDI instruments on other local devices.',
    description:
      'Your aux synth plugs into the same computer MIDI hub—never into the tablet. Open its dedicated 1:1 UI on a wireless iPad or any local screen over Wi-Fi with zero cables attached.',
    detailView: {
      id: 'local-3d',
      label: '3D',
      trigger: 'clickable',
    },
    subsections: [
      { id: 'rack-keys', label: 'MIDI Keys' },
      { id: 'rack-pad', label: 'Drum Pad' },
    ],
  },
  {
    id: 'daw-workflow',
    shortLabel: 'DAW & Studio',
    eyebrow: 'Scenario · DAW Workflow',
    title: 'Connect to your DAW just like always—with modern synth UIs at your fingertips.',
    description:
      'Your computer stays the central MIDI hub for your DAW, controllers, and synths—sequencing tracks without port conflicts while main and wireless aux UIs stay live beside you.',
    detailView: {
      id: 'daw-3d',
      label: '3D',
      trigger: 'clickable',
    },
    subsections: [
      { id: 'daw-desk', label: 'Studio' },
      { id: 'rear-ports-3d', label: 'Rear Ports', isDetail: true },
    ],
  },
];

export function getSectionById(sectionId) {
  return SECTIONS.find((section) => section.id === sectionId) ?? SECTIONS[0];
}

export function getDefaultSubsection(sectionId) {
  const section = getSectionById(sectionId);
  return section.subsections[0]?.id ?? null;
}
