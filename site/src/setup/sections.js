export const ACTOR_IDS = [
  'synth',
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
  'audioDirect',
  'dawVirtual',
];

export const SYNTH_FORM_FACTORS = [
  { id: 'groovebox', label: 'Groovebox', shortLabel: 'Groovebox' },
  { id: 'rack', label: '19" Rack', shortLabel: 'Rack' },
  { id: 'keyboard', label: 'Keyboard', shortLabel: 'Keys' },
];

export function normalizeSynthFormFactor(id) {
  const match = SYNTH_FORM_FACTORS.find((item) => item.id === id);
  return match ? match.id : 'groovebox';
}

export const SECTIONS = [
  {
    id: 'parts',
    number: '01',
    eyebrow: '01 · What You Need',
    title: 'Gather four simple pieces.',
    description:
      'Start with the hardware synth you already own, a computer, a buffered USB-MIDI interface, and two 5-pin DIN MIDI cables.',
    items: [
      { count: '1×', label: 'Hardware synth with 5-pin DIN MIDI' },
      { count: '1×', label: 'Computer (Mac, Windows, or Linux)' },
      { count: '1×', label: 'Buffered USB-MIDI interface' },
      { count: '2×', label: '5-pin DIN MIDI cables' },
    ],
    checks: [
      {
        status: 'ok',
        label: 'Buffered USB-MIDI interface',
        detail: 'Handles full patch dumps cleanly without dropping messages.',
      },
      {
        status: 'ban',
        label: 'Generic $5 unbranded cable',
        detail: 'Often drops or scrambles large patch data during reads and writes.',
      },
    ],
    tip: 'Already have an audio interface with 5-pin MIDI ports? That works too.',
    subsections: [
      {
        id: 'inventory',
        label: '01.a · Parts',
        summary: 'Lay out your synth, interface, computer, and two MIDI cables.',
      },
      {
        id: 'adapter-check',
        label: '01.b · Adapter Check',
        summary: 'Use a buffered USB-MIDI interface — skip unbranded $5 cables.',
      },
    ],
  },
  {
    id: 'usb',
    number: '02',
    eyebrow: '02 · Host Link',
    title: 'Connect the interface to your computer.',
    description:
      'Plug the USB-MIDI interface straight into a USB port on your computer. That computer becomes your local PatchScreen Hub.',
    checks: [
      {
        status: 'ok',
        label: 'Direct USB port',
        detail: 'Use a standard computer USB port for reliable timing and detection.',
      },
      {
        status: 'ban',
        label: 'Skip legacy synth USB jacks',
        detail: 'Older synth USB ports are not class-compliant MIDI — use the rear 5-pin DIN ports instead.',
      },
    ],
    tip: 'No special drivers needed for class-compliant USB-MIDI interfaces.',
    detailView: {
      id: 'usb-port-3d',
      label: '3D USB Detail',
      trigger: 'clickable',
    },
    subsections: [],
  },
  {
    id: 'midi',
    number: '03',
    eyebrow: '03 · Two-Way MIDI',
    title: 'Cross both 5-pin DIN cables.',
    description:
      'Always plug OUT to IN on both ends, using the rear panel of your synth. Two cables let screen edits and physical knob moves stay in sync.',
    checks: [
      {
        status: 'ok',
        label: 'Interface OUT → Synth IN',
        detail: 'Sends edits, patch recalls, and notes from the computer to the synth.',
      },
      {
        status: 'ok',
        label: 'Synth OUT → Interface IN',
        detail: 'Brings patch reads and physical knob movements back to the screen.',
      },
      {
        status: 'ban',
        label: 'Do not plug OUT → OUT or IN → IN',
        detail: 'Matching labels block MIDI traffic in both directions.',
      },
    ],
    tip: 'Open 3D Rear View to inspect the rear 5-pin DIN sockets up close and drag to orbit.',
    detailView: {
      id: 'rear-din-3d',
      label: '3D Rear View',
      trigger: 'clickable',
    },
    subsections: [
      {
        id: 'out-to-in',
        label: '03.a · OUT → IN',
        summary: 'Connect interface MIDI OUT to synth rear MIDI IN.',
      },
      {
        id: 'in-to-out',
        label: '03.b · IN → OUT',
        summary: 'Connect synth rear MIDI OUT back to interface MIDI IN.',
      },
      {
        id: 'pin-check-3d',
        label: '03.c · 3D Pin Check',
        summary: 'Inspect the rear 5-pin DIN crossover in 3D — drag to orbit.',
        isDetail: true,
      },
    ],
  },
  {
    id: 'live',
    number: '04',
    eyebrow: '04 · Sound & Screen',
    title: 'Keep sound direct, open the screen.',
    description:
      'Your synth’s ¼" audio outputs stay plugged straight into your speakers, mixer, or audio interface. PatchScreen only handles MIDI control.',
    checks: [
      {
        status: 'ok',
        label: 'Direct analog audio',
        detail: 'PatchScreen never routes audio, so it adds zero latency to your sound.',
      },
      {
        status: 'ok',
        label: 'Open Screen in any browser',
        detail: 'Launch PatchScreen, click Open Screen, and turn a knob to verify live sync.',
      },
    ],
    tip: 'Set your synth to Multi MIDI mode once if you want multi-part control.',
    detailView: {
      id: 'live-desk-3d',
      label: '3D Desk View',
      trigger: 'clickable',
    },
    subsections: [
      {
        id: 'direct-audio',
        label: '04.a · Direct Audio',
        summary: 'Run ¼" audio straight from your synth to speakers, mixer, or audio interface.',
      },
      {
        id: 'open-screen',
        label: '04.b · Open Screen',
        summary: 'Launch PatchScreen and turn a physical knob — both sides move together.',
      },
    ],
  },
  {
    id: 'overhead',
    number: '05',
    eyebrow: '05 · Studio Layouts',
    title: 'Scale up without rewiring.',
    description:
      'Keep the exact same synth-to-hub connection, then pick the studio layout that matches how you play or record.',
    tip: 'Tablets connect strictly over local Wi-Fi in a browser — zero cables, zero dongles, and zero cloud.',
    isOverhead: true,
    subsections: [],
  },
];

export const OVERHEAD_SCENARIOS = [
  {
    id: 'simple',
    number: 'A',
    label: 'Simple Rig',
    summary: 'Just your synth and a dedicated PatchScreen Hub — with or without a wireless tablet.',
    variations: [
      {
        id: 'single-computer',
        label: 'Single Computer',
        summary: 'One laptop or desktop runs the Hub and shows the control screen beside your synth.',
      },
      {
        id: 'wireless-tablet',
        label: '+ Wireless Tablet',
        summary: 'Set an old tablet right on the synth over local Wi-Fi — zero cables or dongles attached.',
      },
      {
        id: 'dedicated-host',
        label: 'Dedicated Spare Mac / Pi',
        summary: 'Park a compact spare Mac or Raspberry Pi beside the synth for an always-ready setup.',
      },
    ],
  },
  {
    id: 'workstation',
    number: 'B',
    label: 'Workstation + DAW',
    summary: 'Record notes and audio in your DAW while PatchScreen owns the raw MIDI port cleanly.',
    variations: [
      {
        id: 'studio-single',
        label: 'Studio Computer',
        summary: 'Your DAW sends notes through PatchScreen’s virtual MIDI port while audio stays direct.',
      },
      {
        id: 'studio-tablet',
        label: '+ Wireless Tablet on Synth',
        summary: 'Keep the DAW up front and put a cable-free tablet screen right above your synth knobs.',
      },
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

export function getScenarioById(scenarioId) {
  return (
    OVERHEAD_SCENARIOS.find((scenario) => scenario.id === scenarioId) ??
    OVERHEAD_SCENARIOS[0]
  );
}

export function getDefaultVariation(scenarioId) {
  const scenario = getScenarioById(scenarioId);
  return scenario.variations[0]?.id ?? null;
}
