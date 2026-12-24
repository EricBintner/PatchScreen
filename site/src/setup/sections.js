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
    id: 'one-to-one',
    number: '01',
    eyebrow: '01 · 1:1 Screen',
    title: 'One synth. One modern screen.',
    description:
      'Plug your synth into your computer once. Every hidden filter, envelope, and patch opens up 1:1 right behind the hardware—while analog audio stays direct to your speakers.',
    detailView: {
      id: 'desk-1-3d',
      label: '3D',
      trigger: 'clickable',
    },
    subsections: [
      { id: 'simple-link', label: 'MIDI Link' },
      { id: 'live-ui', label: 'Live UI' },
    ],
  },
  {
    id: 'dual-screens',
    number: '02',
    eyebrow: '02 · Dedicated Screens',
    title: 'Two synths. Each gets its own screen.',
    description:
      'Add a second synth and pair a wireless iPad over local Wi-Fi. Each instrument keeps its own dedicated 1:1 display side by side.',
    detailView: {
      id: 'desk-2-3d',
      label: '3D',
      trigger: 'clickable',
    },
    subsections: [
      { id: 'pair-second', label: 'Second Screen' },
      { id: 'dual-sync', label: 'Dual Sync' },
    ],
  },
  {
    id: 'hub-routing',
    number: '03',
    eyebrow: '03 · Central Hub',
    title: 'One computer runs the whole rig.',
    description:
      'One computer owns every MIDI port, feeds wireless screens, and lets your DAW sequence and recall patches without port conflicts.',
    detailView: {
      id: 'hub-3d',
      label: '3D',
      trigger: 'clickable',
    },
    subsections: [
      { id: 'hub-recall', label: 'DAW & Hub' },
      { id: 'rear-hub-3d', label: 'Rear Ports', isDetail: true },
    ],
  },
  {
    id: 'studio-scale',
    number: '04',
    eyebrow: '04 · Studio Scale',
    title: 'Slide the iPad out. Add full-size keys.',
    description:
      'Set the wireless screen aside and front each synth with a full-size master keyboard—every controller routes cleanly through the same Hub.',
    detailView: {
      id: 'studio-3d',
      label: '3D',
      trigger: 'clickable',
    },
    subsections: [
      { id: 'dual-keyboards', label: 'Studio' },
      { id: 'overhead-map', label: 'Overhead', isOverhead: true },
      { id: 'overhead-with-ipad', label: '+ Sidecar', isOverhead: true },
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
