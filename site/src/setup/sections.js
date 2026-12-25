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

export const SYNTH_FORM_FACTORS = [
  { id: 'groovebox', label: 'Groovebox', shortLabel: 'Groovebox' },
  { id: 'rack', label: 'Rack', shortLabel: 'Rack' },
  { id: 'keyboard', label: 'Keys', shortLabel: 'Keys' },
];

export function normalizeSynthFormFactor(id) {
  const match = SYNTH_FORM_FACTORS.find((item) => item.id === id);
  return match ? match.id : 'groovebox';
}

export function getComplementarySynthFormFactor(primaryId) {
  const normalized = normalizeSynthFormFactor(primaryId);
  if (normalized === 'groovebox') return 'rack';
  if (normalized === 'rack') return 'keyboard';
  return 'groovebox';
}

export const SECTIONS = [
  {
    id: 'classic-synth',
    shortLabel: 'Classic Synth',
    eyebrow: 'Scenario · Single Synth',
    title: 'A complete UI for your classic synth.',
    description:
      'Give any hardware synth a dedicated 1:1 screen right behind it. Every hidden filter, envelope, and patch opens up clearly—while analog audio goes straight to your speakers.',
    detailView: {
      id: 'classic-3d',
      label: '3D',
      trigger: 'clickable',
    },
    subsections: [
      { id: 'controller-auto', label: 'Direct', hideWhenRack: true },
      { id: 'controller-keys', label: 'MIDI Keys' },
      { id: 'controller-pad', label: 'Drum Pad' },
    ],
  },
  {
    id: 'local-devices',
    shortLabel: 'Local Devices',
    eyebrow: 'Scenario · Multi-Device',
    title: 'Add linked MIDI instruments on other local devices.',
    description:
      'Connect additional synths through one computer and open dedicated 1:1 screens on a local iPad or second display over Wi-Fi—each instrument keeps its own hands-on view.',
    detailView: {
      id: 'local-3d',
      label: '3D',
      trigger: 'clickable',
    },
    subsections: [
      { id: 'rack-keys', label: 'MIDI Keys' },
      { id: 'rack-pad', label: 'Drum Pad' },
      { id: 'local-overhead', label: 'Overhead', isOverhead: true },
    ],
  },
  {
    id: 'daw-workflow',
    shortLabel: 'DAW & Studio',
    eyebrow: 'Scenario · DAW Workflow',
    title: 'Connect to your DAW just like always—with modern synth UIs at your fingertips.',
    description:
      'Keep your DAW and MIDI controllers wired the way you work today. Your DAW sequences tracks without port conflicts while every synth keeps a live 1:1 interface beside you.',
    detailView: {
      id: 'daw-3d',
      label: '3D',
      trigger: 'clickable',
    },
    subsections: [
      { id: 'daw-desk', label: 'Studio' },
      { id: 'daw-overhead', label: 'Overhead', isOverhead: true },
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
