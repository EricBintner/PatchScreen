export const ACTOR_IDS = [
  'synth',
  'synth2',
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
  'audioDirect',
  'audio2Direct',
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

export function getComplementarySynthFormFactor(primaryId) {
  const normalized = normalizeSynthFormFactor(primaryId);
  if (normalized === 'groovebox') return 'rack';
  if (normalized === 'rack') return 'keyboard';
  return 'groovebox';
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

export const DUAL_SYNTH_SECTIONS = [
  {
    id: 'parts',
    number: '01',
    eyebrow: '01 · What You Need',
    title: 'Two synths, one 2-port MIDI box, an iPad.',
    description:
      'Give each synth its own dedicated MIDI port on one buffered USB-MIDI interface, then pair a cable-free iPad over local Wi-Fi.',
    items: [
      { count: '2×', label: 'Hardware synths (5-pin DIN)' },
      { count: '1×', label: '2-Port buffered USB-MIDI interface' },
      { count: '4×', label: '5-pin DIN MIDI cables (2 per synth)' },
      { count: '1×', label: 'Computer + 1× iPad (same local Wi-Fi)' },
    ],
    checks: [
      {
        status: 'ok',
        label: 'Dedicated Port 1 + Port 2',
        detail: 'Separate buffered ports keep patch dumps and live knob moves clean on both synths.',
      },
      {
        status: 'ban',
        label: 'Unbranded $5 splitters or cables',
        detail: 'Cheap splitters drop or scramble patch data and mix up messages between synths.',
      },
    ],
    tip: 'Any spare iPad with a modern or older browser works — zero cables, zero dongles, and zero app install.',
    subsections: [
      {
        id: 'inventory',
        label: '01.a · Parts',
        summary: 'Lay out both synths, the 2-port MIDI interface, computer, and wireless iPad.',
      },
      {
        id: 'adapter-check',
        label: '01.b · 2-Port Interface',
        summary: 'Pick a buffered 2-port interface — skip unbranded $5 splitters and cables.',
      },
    ],
  },
  {
    id: 'usb',
    number: '02',
    eyebrow: '02 · Host Link',
    title: 'One USB cable feeds both MIDI ports.',
    description:
      'Connect the 2-port USB-MIDI interface straight to your computer with a single USB cable. That computer hosts both synths and the local Wi-Fi screen.',
    checks: [
      {
        status: 'ok',
        label: 'One Hub, two physical ports',
        detail: 'PatchScreen talks to Port 1 and Port 2 independently over the same USB connection.',
      },
      {
        status: 'ban',
        label: 'Skip legacy synth USB jacks',
        detail: 'Ignore old built-in synth USB ports and use the rear 5-pin DIN jacks on both synths.',
      },
    ],
    tip: 'Plug straight into the computer USB port when possible for steady timing.',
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
    eyebrow: '03 · Wire Both Synths',
    title: 'Port 1 to Synth 1. Port 2 to Synth 2.',
    description:
      'Cross OUT to IN on both pairs of rear 5-pin DIN cables. Keeping each synth on its own port lets you read, edit, and sync both in full two-way MIDI.',
    checks: [
      {
        status: 'ok',
        label: 'Port 1 ↔ Synth 1 rear panel',
        detail: 'Interface Port 1 OUT → Synth 1 IN, and Synth 1 OUT → Interface Port 1 IN.',
      },
      {
        status: 'ok',
        label: 'Port 2 ↔ Synth 2 rear panel',
        detail: 'Interface Port 2 OUT → Synth 2 IN, and Synth 2 OUT → Interface Port 2 IN.',
      },
      {
        status: 'ban',
        label: 'Keep ports separate — do not cross-pair',
        detail: 'Both cables in a pair belong to the same synth so edits match the right patch.',
      },
    ],
    tip: 'Switch to 03.c · 3D Dual Pin Check to inspect all four rear DIN crossovers up close.',
    detailView: {
      id: 'rear-din-3d',
      label: '3D Rear View',
      trigger: 'clickable',
    },
    subsections: [
      {
        id: 'synth1-port1',
        label: '03.a · Synth 1 (Port 1)',
        summary: 'Wire Port 1 OUT → IN and IN ← OUT on Synth 1’s rear panel.',
      },
      {
        id: 'synth2-port2',
        label: '03.b · Add Synth 2 (Port 2)',
        summary: 'Wire Port 2 OUT → IN and IN ← OUT on Synth 2’s rear panel.',
      },
      {
        id: 'pin-check-3d',
        label: '03.c · 3D Dual Pin Check',
        summary: 'Inspect all four rear 5-pin DIN crossovers in 3D — drag to orbit.',
        isDetail: true,
      },
    ],
  },
  {
    id: 'ipad',
    number: '04',
    eyebrow: '04 · Connect the iPad',
    title: 'Open on iPad over Wi-Fi — zero cables.',
    description:
      'Put your iPad on the same local Wi-Fi network as the Hub computer and open the local PatchScreen link in its browser. Both synths’ audio stays plugged straight into your mixer or audio interface.',
    checks: [
      {
        status: 'ok',
        label: '100% cable-free wireless iPad',
        detail: 'No MIDI adapter, no USB cable, no dongle, and no cloud account required.',
      },
      {
        status: 'ok',
        label: 'Auto-Follow follows your hands',
        detail: 'Turn a knob on Synth 1 or Synth 2 and the iPad flips to match it right away.',
      },
      {
        status: 'ok',
        label: 'Twin direct analog audio',
        detail: 'Both synths run ¼" audio straight to your audio interface or mixer — zero added latency.',
      },
    ],
    tip: 'If the iPad falls asleep, MIDI notes and direct audio keep running without interruption.',
    detailView: {
      id: 'live-desk-3d',
      label: '3D Desk View',
      trigger: 'clickable',
    },
    subsections: [
      {
        id: 'pair-ipad',
        label: '04.a · Pair iPad over Wi-Fi',
        summary: 'Join the same local Wi-Fi and open the Hub screen in Safari or any browser.',
      },
      {
        id: 'auto-follow',
        label: '04.b · Touch Either Synth',
        summary: 'Move a physical knob on either synth — the wireless iPad switches to follow it live.',
      },
    ],
  },
  {
    id: 'overhead',
    number: '05',
    eyebrow: '05 · Studio Layouts',
    title: 'Two synths, one hub, your desk.',
    description:
      'Keep the exact same 2-port MIDI wiring and direct analog audio, then pick how you want to place the Hub, iPad, and optional DAW.',
    tip: 'One Hub owns the physical MIDI ports; the iPad stays purely wireless over your local network.',
    isOverhead: true,
    subsections: [],
  },
];

export const DUAL_SYNTH_SCENARIOS = [
  {
    id: 'dual-simple',
    number: 'A',
    label: 'Dual-Synth + iPad Desk',
    summary: 'Both synths feed one Hub computer while a cable-free iPad moves between them.',
    variations: [
      {
        id: 'auto-follow',
        label: 'Auto-Follow iPad',
        summary: 'Touch either synth and the wireless iPad automatically switches to show that synth.',
      },
      {
        id: 'split-screens',
        label: 'Dual Screens: Hub + iPad',
        summary: 'Lock the computer screen to Synth 1 and keep the wireless iPad focused on Synth 2.',
      },
      {
        id: 'compact-hub-ipad',
        label: 'Spare Mac / Pi + iPad',
        summary: 'Tuck a compact spare Mac or Raspberry Pi beside the 2-port box and drive both from the iPad.',
      },
    ],
  },
  {
    id: 'dual-workstation',
    number: 'B',
    label: 'Dual-Synth + iPad + DAW',
    summary: 'Sequence both synths from your DAW via virtual MIDI while analog audio records directly.',
    variations: [
      {
        id: 'daw-dual-ipad',
        label: 'DAW + 2 Synths + iPad',
        summary: 'Keep your DAW front and center, route notes through virtual MIDI, and patch wirelessly on the iPad.',
      },
      {
        id: 'daw-compact-ipad',
        label: 'Dedicated Hub + DAW',
        summary: 'Let a compact spare Mac or Pi hold the 2-port box while your workstation DAW records both direct audio lines.',
      },
    ],
  },
];

export const SETUP_GUIDES = [
  {
    id: 'single-synth',
    number: '01',
    label: 'Single Synth',
    shortLabel: '1 Synth',
    headline: 'Plug in once.\nPatch on glass.',
    intro:
      'Five quick steps from unplugged cables to a live, two-way hardware screen—plus overhead studio layouts when you grow.',
    sections: SECTIONS,
    overheadScenarios: OVERHEAD_SCENARIOS,
  },
  {
    id: 'dual-synth-ipad',
    number: '02',
    label: 'Two Synths + iPad',
    shortLabel: '2 Synths + iPad',
    headline: 'Add a second synth.\nPair an iPad.',
    intro:
      'Wire two hardware synths into one multi-port MIDI hub, then connect a cable-free iPad over local Wi-Fi to control both.',
    sections: DUAL_SYNTH_SECTIONS,
    overheadScenarios: DUAL_SYNTH_SCENARIOS,
  },
];

export function getGuideById(guideId) {
  return SETUP_GUIDES.find((guide) => guide.id === guideId) ?? SETUP_GUIDES[0];
}

export function getSectionById(sectionId, guideId = 'single-synth') {
  const guide = getGuideById(guideId);
  return (
    guide.sections.find((section) => section.id === sectionId) ??
    guide.sections[0]
  );
}

export function getDefaultSubsection(sectionId, guideId = 'single-synth') {
  const section = getSectionById(sectionId, guideId);
  return section.subsections[0]?.id ?? null;
}

export function getScenarioById(scenarioId, guideId = 'single-synth') {
  const guide = getGuideById(guideId);
  return (
    guide.overheadScenarios.find((scenario) => scenario.id === scenarioId) ??
    guide.overheadScenarios[0]
  );
}

export function getDefaultVariation(scenarioId, guideId = 'single-synth') {
  const scenario = getScenarioById(scenarioId, guideId);
  return scenario.variations[0]?.id ?? null;
}
