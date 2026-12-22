/* SynthMod Reference Triad & Theme Definitions (Clean-Room Mock Data)
 * Strict ES2017, zero modules, Safari 12-safe.
 */
(function () {
  'use strict';

  var SM = (window.SynthMod = window.SynthMod || {});

  function range(start, end) {
    var out = [];
    for (var i = start; i <= end; i++) {
      out.push(i);
    }
    return out;
  }

  SM.THEMES = [
    {
      id: 'hardware',
      name: 'Classic Hardware',
      desc: 'Dark charcoal faceplate, gold silkscreen & recessed OLED',
      swatches: ['#15161A', '#1E2026', '#EAB308', '#0A1215']
    },
    {
      id: 'metal',
      name: 'Brushed Metal',
      desc: 'Machined anodized aluminum sheen, engraved labels & black glass OLED',
      swatches: ['#D8DCE2', '#A8AFB8', '#22262C', '#D94E28']
    },
    {
      id: 'vector',
      name: 'Retro Vector',
      desc: 'Pitch-black P31 phosphor-green 1 px wireframe (oscilloscope style)',
      swatches: ['#050806', '#0A140D', '#39E575', '#1D6B39']
    }
  ];

  SM.SYNTHS = {
    xl7: {
      id: 'xl7',
      name: 'E-MU XL-7 Command Station',
      shortName: 'XL-7',
      badge: '16-Part · 4×4 Hardware Map',
      multitimbral: true,
      parts: range(1, 16),
      layers: ['L1', 'L2', 'L3', 'L4'],
      oneWay: false,
      hasHardwareMap: true,
      hardwareMapId: 'xl7_hardware_map',
      filterType: 'Z-Plane 12-Pole',
      oscSlug: 'xl7',
      dawName: 'XL-7 Track 1',
      hwGhostIndex: 0,
      hwGhostValue: 64,
      storage: {
        tier: 'slot_read_write_with_names',
        verification: 'official_beta',
        preserve_unknown_bytes: true,
        supports_fast_name_scan: true,
        requires_memory_protect_off: true,
        name_max_len: 16,
        banks: [
          { id: 'user_0', label: 'User Bank 0', writable: true, medium: 'flash', slot_start: 0, slot_end: 127, reserved_slots: [] },
          { id: 'user_1', label: 'User Bank 1', writable: true, medium: 'flash', slot_start: 0, slot_end: 127, reserved_slots: [] },
          { id: 'user_2', label: 'User Bank 2', writable: true, medium: 'flash', slot_start: 0, slot_end: 127, reserved_slots: [] },
          { id: 'user_3', label: 'User Bank 3', writable: true, medium: 'flash', slot_start: 0, slot_end: 127, reserved_slots: [[112, 127]] },
          { id: 'rom_14', label: 'ROM 14 (XL-7)', writable: false, medium: 'rom', slot_start: 0, slot_end: 127, reserved_slots: [] }
        ]
      },
      note: 'Quick Edit A–P mirror with live pickup ghost on Knob A (sequencer half intentionally left in your DAW).',
      controls: [
        { index: 0,  wireIndex: 18, wireParamId: 'quick_edit.knob_a', key: 'cutoff',     defaultLabel: 'Cutoff',       addr: 'A · CC 74', cc: 74, role: 'tone',  modAmt: 34 },
        { index: 1,  wireIndex: 19, wireParamId: 'quick_edit.knob_b', key: 'resonance',  defaultLabel: 'Resonance',    addr: 'B · CC 71', cc: 71, role: 'tone',  modAmt: 18 },
        { index: 2,  wireIndex: 20, wireParamId: 'quick_edit.knob_c', key: 'attack',     defaultLabel: 'Attack',       addr: 'C · CC 25', cc: 25, role: 'tone',  modAmt: 0  },
        { index: 3,  wireIndex: 21, wireParamId: 'quick_edit.knob_d', key: 'decay',      defaultLabel: 'Decay',        addr: 'D · CC 26', cc: 26, role: 'tone',  modAmt: 0  },
        { index: 4,  wireIndex: 22, wireParamId: 'quick_edit.knob_e', key: 'sustain',    defaultLabel: 'Sustain',      addr: 'E · CC 73', cc: 73, role: 'tone',  modAmt: 12 },
        { index: 5,  wireIndex: 23, wireParamId: 'quick_edit.knob_f', key: 'release',    defaultLabel: 'Release',      addr: 'F · CC 75', cc: 75, role: 'tone',  modAmt: 0  },
        { index: 6,  wireIndex: 24, wireParamId: 'quick_edit.knob_g', key: 'filter_env', defaultLabel: 'Filter Env',   addr: 'G · CC 85', cc: 85, role: 'mod',   modAmt: 26 },
        { index: 7,  wireIndex: 25, wireParamId: 'quick_edit.knob_h', key: 'level',      defaultLabel: 'Level',        addr: 'H · CC 72', cc: 72, role: 'space', modAmt: 0  },
        { index: 8,  wireIndex: 26, wireParamId: 'quick_edit.knob_i', key: 'lfo_rate',   defaultLabel: 'LFO Rate',     addr: 'I · CC 78', cc: 78, role: 'mod',   modAmt: 20 },
        { index: 9,  wireIndex: 27, wireParamId: 'quick_edit.knob_j', key: 'lfo_depth',  defaultLabel: 'LFO Depth',    addr: 'J · CC 77', cc: 77, role: 'mod',   modAmt: 15 },
        { index: 10, wireIndex: 28, wireParamId: 'quick_edit.knob_k', key: 'glide',      defaultLabel: 'Glide',        addr: 'K · CC 27', cc: 27, role: 'tone',  modAmt: 0  },
        { index: 11, wireIndex: 29, wireParamId: 'quick_edit.knob_l', key: 'amp_rel',    defaultLabel: 'Amp Release',  addr: 'L · CC 28', cc: 28, role: 'space', modAmt: 0  },
        { index: 12, wireIndex: 30, wireParamId: 'quick_edit.knob_m', key: 'mod_wheel',  defaultLabel: 'Mod Wheel',    addr: 'M · CC 01', cc: 1,  role: 'mod',   modAmt: 40 },
        { index: 13, wireIndex: 31, wireParamId: 'quick_edit.knob_n', key: 'morph',      defaultLabel: 'Z-Morph',      addr: 'N · CC 03', cc: 3,  role: 'mod',   modAmt: 30 },
        { index: 14, wireIndex: 32, wireParamId: 'quick_edit.knob_o', key: 'fx_send_a',  defaultLabel: 'FX A Reverb',  addr: 'O · CC 82', cc: 82, role: 'space', modAmt: 0  },
        { index: 15, wireIndex: 33, wireParamId: 'quick_edit.knob_p', key: 'fx_send_b',  defaultLabel: 'FX B Delay',   addr: 'P · CC 83', cc: 83, role: 'space', modAmt: 0  }
      ],
      patches: [
        {
          id: 'xl7-acid-sweep',
          name: 'Z-Plane Acid Line',
          bank: 'User A · 001',
          tags: ['Acid', 'Bass', 'Z-Plane'],
          values: [82, 92, 6, 48, 54, 34, 88, 108, 56, 44, 18, 36, 32, 72, 28, 42],
          labels: {}
        },
        {
          id: 'xl7-warm-pad',
          name: 'Hollow Brass Pad',
          bank: 'User A · 014',
          tags: ['Warm', 'Pad', 'Airy'],
          values: [58, 28, 52, 76, 86, 88, 42, 98, 24, 30, 8, 92, 18, 48, 84, 54],
          labels: { 0: 'Warmth', 13: 'Formant' }
        },
        {
          id: 'xl7-sub-stab',
          name: 'Warehouse Chord',
          bank: 'User A · 029',
          tags: ['Lead', 'Analog', 'Z-Plane'],
          values: [68, 52, 10, 56, 38, 46, 74, 104, 42, 22, 12, 48, 20, 62, 64, 70],
          labels: { 14: 'Room', 15: 'Dub Tap' }
        }
      ],
      modRoutes: [
        { src: 'Filter Env', dst: 'Cutoff', amt: '+48%' },
        { src: 'LFO 1', dst: 'Z-Morph', amt: '+26%' },
        { src: 'Mod Wheel', dst: 'Resonance', amt: '+34%' },
        { src: 'Velocity', dst: 'Level', amt: '+62%' }
      ]
    },

    p2000: {
      id: 'p2000',
      name: 'E-MU Proteus 2000',
      shortName: 'Proteus 2000',
      badge: '16-Part · Rack Synth',
      multitimbral: true,
      parts: range(1, 16),
      layers: ['L1', 'L2', 'L3', 'L4'],
      oneWay: false,
      hasHardwareMap: false,
      hardwareMapId: null,
      filterType: 'Z-Plane 6-Pole',
      oscSlug: 'p2000',
      dawName: 'P2K Ch 1',
      hwGhostIndex: -1,
      hwGhostValue: -1,
      storage: {
        tier: 'slot_read_write_with_names',
        verification: 'official_beta',
        preserve_unknown_bytes: true,
        supports_fast_name_scan: true,
        requires_memory_protect_off: true,
        name_max_len: 16,
        banks: [
          { id: 'user_0', label: 'User Bank 0', writable: true, medium: 'flash', slot_start: 0, slot_end: 127, reserved_slots: [] },
          { id: 'user_1', label: 'User Bank 1', writable: true, medium: 'flash', slot_start: 0, slot_end: 127, reserved_slots: [] },
          { id: 'user_2', label: 'User Bank 2', writable: true, medium: 'flash', slot_start: 0, slot_end: 127, reserved_slots: [] },
          { id: 'user_3', label: 'User Bank 3', writable: true, medium: 'flash', slot_start: 0, slot_end: 127, reserved_slots: [[112, 127]] },
          { id: 'cmpsr', label: 'CMPSR ROM', writable: false, medium: 'rom', slot_start: 0, slot_end: 127, reserved_slots: [] }
        ]
      },
      note: 'Knobless 1U rack: Custom Grid is primary. Use MIDI Learn to pair any desk knob box.',
      controls: [
        { index: 0,  key: 'cutoff',     defaultLabel: 'Cutoff',       addr: 'CC 21', cc: 21, role: 'tone',  modAmt: 28 },
        { index: 1,  key: 'resonance',  defaultLabel: 'Resonance',    addr: 'CC 22', cc: 22, role: 'tone',  modAmt: 16 },
        { index: 2,  key: 'attack',     defaultLabel: 'Attack',       addr: 'CC 23', cc: 23, role: 'tone',  modAmt: 0  },
        { index: 3,  key: 'decay',      defaultLabel: 'Decay',        addr: 'CC 24', cc: 24, role: 'tone',  modAmt: 0  },
        { index: 4,  key: 'sustain',    defaultLabel: 'Sustain',      addr: 'CC 25', cc: 25, role: 'tone',  modAmt: 10 },
        { index: 5,  key: 'release',    defaultLabel: 'Release',      addr: 'CC 26', cc: 26, role: 'tone',  modAmt: 0  },
        { index: 6,  key: 'filter_env', defaultLabel: 'Contour',      addr: 'CC 27', cc: 27, role: 'mod',   modAmt: 22 },
        { index: 7,  key: 'level',      defaultLabel: 'Level',        addr: 'CC 07', cc: 7,  role: 'space', modAmt: 0  },
        { index: 8,  key: 'lfo_rate',   defaultLabel: 'LFO Rate',     addr: 'CC 28', cc: 28, role: 'mod',   modAmt: 18 },
        { index: 9,  key: 'lfo_depth',  defaultLabel: 'Vibrato',      addr: 'CC 29', cc: 29, role: 'mod',   modAmt: 14 },
        { index: 10, key: 'detune',     defaultLabel: 'Layer Detune', addr: 'CC 30', cc: 30, role: 'tone',  modAmt: 0  },
        { index: 11, key: 'sub_mix',    defaultLabel: 'Sub Layer',    addr: 'CC 31', cc: 31, role: 'tone',  modAmt: 0  },
        { index: 12, key: 'morph',      defaultLabel: 'Filter Morph', addr: 'CC 03', cc: 3,  role: 'mod',   modAmt: 35 },
        { index: 13, key: 'pan',        defaultLabel: 'Stereo Pan',   addr: 'CC 10', cc: 10, role: 'space', modAmt: 0  },
        { index: 14, key: 'reverb',     defaultLabel: 'Hall Send',    addr: 'CC 91', cc: 91, role: 'space', modAmt: 0  },
        { index: 15, key: 'chorus',     defaultLabel: 'Chorus Send',  addr: 'CC 93', cc: 93, role: 'space', modAmt: 0  }
      ],
      patches: [
        {
          id: 'p2k-glass-keys',
          name: 'Glass Electric Keys',
          bank: 'CMPSR · 042',
          tags: ['Warm', 'Airy', 'Z-Plane'],
          values: [76, 22, 8, 62, 48, 56, 38, 102, 32, 18, 24, 30, 44, 64, 72, 48],
          labels: {}
        },
        {
          id: 'p2k-deep-bass',
          name: 'Sub Foundation',
          bank: 'CMPSR · 019',
          tags: ['Bass', 'Warm', 'Analog'],
          values: [46, 34, 4, 44, 62, 26, 68, 112, 16, 8, 14, 96, 28, 64, 18, 12],
          labels: { 0: 'Weight', 1: 'Bite' }
        },
        {
          id: 'p2k-cinema-pad',
          name: 'Drift Horizon',
          bank: 'CMPSR · 108',
          tags: ['Pad', 'Airy', 'Z-Plane'],
          values: [64, 40, 74, 82, 84, 98, 50, 96, 22, 38, 42, 58, 78, 64, 94, 68],
          labels: { 12: 'Horizon' }
        }
      ],
      modRoutes: [
        { src: 'Mod Wheel', dst: 'Filter Morph', amt: '+42%' },
        { src: 'LFO 2', dst: 'Stereo Pan', amt: '+18%' },
        { src: 'Key Track', dst: 'Cutoff', amt: '+55%' }
      ]
    },

    m1000: {
      id: 'm1000',
      name: 'Oberheim Matrix-1000',
      shortName: 'Matrix-1000',
      badge: 'Mono-Timbral · 1-Way SysEx',
      multitimbral: false,
      parts: [1],
      layers: [],
      oneWay: true,
      hasHardwareMap: false,
      hardwareMapId: null,
      filterType: '4-Pole CEM Lowpass',
      oscSlug: 'm1000',
      dawName: 'Matrix-1000',
      hwGhostIndex: -1,
      hwGhostValue: -1,
      storage: {
        tier: 'slot_read_write',
        verification: 'official_beta',
        preserve_unknown_bytes: true,
        supports_fast_name_scan: false,
        requires_memory_protect_off: true,
        name_max_len: 8,
        banks: [
          { id: 'user_0', label: 'User Bank 0', writable: true, medium: 'ram', slot_start: 0, slot_end: 99, reserved_slots: [] },
          { id: 'user_1', label: 'User Bank 1', writable: true, medium: 'ram', slot_start: 0, slot_end: 99, reserved_slots: [] },
          { id: 'rom_2', label: 'ROM Bank 2', writable: false, medium: 'rom', slot_start: 0, slot_end: 99, reserved_slots: [] }
        ]
      },
      note: '1-part analog rack (1-way writes): Part/Layer clutter collapsed. Use Send to Hardware to push full snapshots.',
      controls: [
        { index: 0,  key: 'cutoff',     defaultLabel: 'Cutoff',       addr: 'PP 21', cc: null, role: 'tone',  modAmt: 36 },
        { index: 1,  key: 'resonance',  defaultLabel: 'Resonance',    addr: 'PP 24', cc: null, role: 'tone',  modAmt: 14 },
        { index: 2,  key: 'attack',     defaultLabel: 'Attack',       addr: 'PP 50', cc: null, role: 'tone',  modAmt: 0  },
        { index: 3,  key: 'decay',      defaultLabel: 'Decay',        addr: 'PP 51', cc: null, role: 'tone',  modAmt: 0  },
        { index: 4,  key: 'sustain',    defaultLabel: 'Sustain',      addr: 'PP 52', cc: null, role: 'tone',  modAmt: 0  },
        { index: 5,  key: 'release',    defaultLabel: 'Release',      addr: 'PP 53', cc: null, role: 'tone',  modAmt: 0  },
        { index: 6,  key: 'filter_env', defaultLabel: 'VCF Env Amt',  addr: 'PP 22', cc: null, role: 'mod',   modAmt: 44 },
        { index: 7,  key: 'level',      defaultLabel: 'Level',        addr: 'PP 27', cc: null, role: 'space', modAmt: 0  },
        { index: 8,  key: 'lfo_rate',   defaultLabel: 'LFO Speed',    addr: 'PP 80', cc: null, role: 'mod',   modAmt: 16 },
        { index: 9,  key: 'lfo_depth',  defaultLabel: 'PW Mod',       addr: 'PP 03', cc: null, role: 'mod',   modAmt: 22 },
        { index: 10, key: 'dco2_detune',defaultLabel: 'DCO2 Detune',  addr: 'PP 12', cc: null, role: 'tone',  modAmt: 0  },
        { index: 11, key: 'dco_mix',    defaultLabel: 'DCO Balance',  addr: 'PP 20', cc: null, role: 'tone',  modAmt: 0  },
        { index: 12, key: 'vca_attack', defaultLabel: 'VCA Attack',   addr: 'PP 60', cc: null, role: 'space', modAmt: 0  },
        { index: 13, key: 'vca_release',defaultLabel: 'VCA Release',  addr: 'PP 63', cc: null, role: 'space', modAmt: 0  },
        { index: 14, key: 'fm_amt',     defaultLabel: 'VCF FM',       addr: 'PP 30', cc: null, role: 'mod',   modAmt: 28 },
        { index: 15, key: 'portamento', defaultLabel: 'Lag Time',     addr: 'PP 44', cc: null, role: 'space', modAmt: 0  }
      ],
      patches: [
        {
          id: 'm1k-warm-brass',
          name: 'Analog Brass Swell',
          bank: 'Bank 0 · 012',
          tags: ['Warm', 'Analog', 'Pad'],
          values: [66, 26, 28, 58, 72, 60, 70, 102, 20, 32, 28, 64, 24, 62, 10, 12],
          labels: {}
        },
        {
          id: 'm1k-sync-lead',
          name: 'Creamy Mono Lead',
          bank: 'Bank 0 · 055',
          tags: ['Lead', 'Analog', 'Acid'],
          values: [88, 62, 6, 46, 66, 32, 76, 106, 44, 48, 36, 74, 4, 30, 34, 26],
          labels: { 0: 'Brightness', 10: 'Thickness' }
        },
        {
          id: 'm1k-velvet-bass',
          name: 'Velvet Pulse Bass',
          bank: 'Bank 0 · 087',
          tags: ['Bass', 'Warm', 'Analog'],
          values: [52, 38, 4, 40, 44, 24, 84, 110, 12, 26, 16, 56, 4, 22, 18, 6],
          labels: {}
        }
      ],
      modRoutes: [
        { src: 'Env 1', dst: 'VCF Cutoff', amt: '+68%' },
        { src: 'LFO 1', dst: 'DCO1 Pulse', amt: '+24%' },
        { src: 'DCO 1', dst: 'VCF FM', amt: '+14%' }
      ]
    },

    jv1080: {
      id: 'jv1080',
      name: 'Roland JV-1080',
      shortName: 'JV-1080',
      badge: '16-Part · 4-Byte DT1/RQ1',
      multitimbral: true,
      parts: range(1, 16),
      layers: ['T1', 'T2', 'T3', 'T4'],
      oneWay: false,
      hasHardwareMap: false,
      hardwareMapId: null,
      filterType: 'TVF Multimode',
      oscSlug: 'jv1080',
      dawName: 'JV-1080 Part 1',
      hwGhostIndex: -1,
      hwGhostValue: -1,
      storage: {
        tier: 'slot_read_write_with_names',
        verification: 'official_beta',
        preserve_unknown_bytes: true,
        supports_fast_name_scan: true,
        requires_memory_protect_off: true,
        name_max_len: 12,
        banks: [
          { id: 'user', label: 'User Bank', writable: true, medium: 'ram', slot_start: 0, slot_end: 127, reserved_slots: [] },
          { id: 'preset_a', label: 'Preset A (ROM)', writable: false, medium: 'rom', slot_start: 0, slot_end: 127, reserved_slots: [] }
        ]
      },
      note: 'Classic 2U rompler with 4-byte addressed RQ1/DT1 storage and fast patch-name queries.',
      controls: [
        { index: 0,  key: 'cutoff',     defaultLabel: 'TVF Cutoff',   addr: 'CC 74', cc: 74, role: 'tone',  modAmt: 30 },
        { index: 1,  key: 'resonance',  defaultLabel: 'Resonance',    addr: 'CC 71', cc: 71, role: 'tone',  modAmt: 16 },
        { index: 2,  key: 'attack',     defaultLabel: 'Attack',       addr: 'CC 73', cc: 73, role: 'tone',  modAmt: 0  },
        { index: 3,  key: 'decay',      defaultLabel: 'Decay',        addr: 'CC 75', cc: 75, role: 'tone',  modAmt: 0  },
        { index: 4,  key: 'sustain',    defaultLabel: 'TVF Env',      addr: 'CC 16', cc: 16, role: 'tone',  modAmt: 18 },
        { index: 5,  key: 'release',    defaultLabel: 'Release',      addr: 'CC 72', cc: 72, role: 'tone',  modAmt: 0  },
        { index: 6,  key: 'lfo_rate',   defaultLabel: 'LFO Rate',     addr: 'CC 76', cc: 76, role: 'mod',   modAmt: 20 },
        { index: 7,  key: 'level',      defaultLabel: 'Level',        addr: 'CC 07', cc: 7,  role: 'space', modAmt: 0  },
        { index: 8,  key: 'lfo_depth',  defaultLabel: 'LFO Depth',    addr: 'CC 77', cc: 77, role: 'mod',   modAmt: 14 },
        { index: 9,  key: 'tone_bal',   defaultLabel: 'Tone Mix',     addr: 'CC 17', cc: 17, role: 'tone',  modAmt: 0  },
        { index: 10, key: 'pan',        defaultLabel: 'Pan',          addr: 'CC 10', cc: 10, role: 'space', modAmt: 0  },
        { index: 11, key: 'portamento', defaultLabel: 'Portamento',   addr: 'CC 05', cc: 5,  role: 'tone',  modAmt: 0  },
        { index: 12, key: 'mod_wheel',  defaultLabel: 'Mod Wheel',    addr: 'CC 01', cc: 1,  role: 'mod',   modAmt: 32 },
        { index: 13, key: 'mfx_send',   defaultLabel: 'MFX Depth',    addr: 'CC 94', cc: 94, role: 'space', modAmt: 0  },
        { index: 14, key: 'reverb',     defaultLabel: 'Reverb Send',  addr: 'CC 91', cc: 91, role: 'space', modAmt: 0  },
        { index: 15, key: 'chorus',     defaultLabel: 'Chorus Send',  addr: 'CC 93', cc: 93, role: 'space', modAmt: 0  }
      ],
      patches: [
        {
          id: 'jv-gloss-pad',
          name: 'Gloss Strings',
          bank: 'User · 001',
          tags: ['Pad', 'Airy', 'Warm'],
          values: [72, 20, 46, 68, 74, 84, 24, 102, 22, 64, 64, 0, 18, 40, 78, 56],
          labels: {}
        },
        {
          id: 'jv-fm-tines',
          name: 'Studio Tines',
          bank: 'User · 018',
          tags: ['Warm', 'Airy'],
          values: [86, 14, 4, 58, 42, 62, 18, 104, 16, 12, 64, 0, 12, 28, 66, 48],
          labels: {}
        }
      ],
      modRoutes: [
        { src: 'TVF Env', dst: 'Cutoff', amt: '+40%' },
        { src: 'Mod Wheel', dst: 'LFO Depth', amt: '+28%' }
      ]
    },

    blofeld: {
      id: 'blofeld',
      name: 'Waldorf Blofeld',
      shortName: 'Blofeld',
      badge: '16-Part · Wavetable',
      multitimbral: true,
      parts: range(1, 16),
      layers: [],
      oneWay: false,
      hasHardwareMap: false,
      hardwareMapId: null,
      filterType: 'Dual Multimode',
      oscSlug: 'blofeld',
      dawName: 'Blofeld Ch 1',
      hwGhostIndex: -1,
      hwGhostValue: -1,
      storage: {
        tier: 'slot_read_write',
        verification: 'official_beta',
        preserve_unknown_bytes: true,
        supports_fast_name_scan: false,
        requires_memory_protect_off: false,
        name_max_len: 16,
        banks: [
          { id: 'bank_a', label: 'Bank A', writable: true, medium: 'flash', slot_start: 0, slot_end: 127, reserved_slots: [] },
          { id: 'bank_b', label: 'Bank B', writable: true, medium: 'flash', slot_start: 0, slot_end: 127, reserved_slots: [] }
        ]
      },
      note: 'Desktop wavetable synth using raw 7-bit SysEx dumps with post-write screen settle delay.',
      controls: [
        { index: 0,  key: 'cutoff',     defaultLabel: 'Filter 1 Cut', addr: 'CC 69', cc: 69, role: 'tone',  modAmt: 34 },
        { index: 1,  key: 'resonance',  defaultLabel: 'Filter 1 Res', addr: 'CC 70', cc: 70, role: 'tone',  modAmt: 18 },
        { index: 2,  key: 'attack',     defaultLabel: 'Env Attack',   addr: 'CC 95', cc: 95, role: 'tone',  modAmt: 0  },
        { index: 3,  key: 'decay',      defaultLabel: 'Env Decay',    addr: 'CC 96', cc: 96, role: 'tone',  modAmt: 0  },
        { index: 4,  key: 'sustain',    defaultLabel: 'Env Sustain',  addr: 'CC 97', cc: 97, role: 'tone',  modAmt: 0  },
        { index: 5,  key: 'release',    defaultLabel: 'Env Release',  addr: 'CC 100', cc: 100, role: 'tone', modAmt: 0 },
        { index: 6,  key: 'wt_pos',     defaultLabel: 'WT Position',  addr: 'CC 33', cc: 33, role: 'mod',   modAmt: 42 },
        { index: 7,  key: 'level',      defaultLabel: 'Amp Volume',   addr: 'CC 07', cc: 7,  role: 'space', modAmt: 0  },
        { index: 8,  key: 'lfo_rate',   defaultLabel: 'LFO 1 Speed',  addr: 'CC 16', cc: 16, role: 'mod',   modAmt: 22 },
        { index: 9,  key: 'lfo_depth',  defaultLabel: 'Filter Drive', addr: 'CC 71', cc: 71, role: 'tone',  modAmt: 10 },
        { index: 10, key: 'osc_mix',    defaultLabel: 'Osc 1 Level',  addr: 'CC 52', cc: 52, role: 'tone',  modAmt: 0  },
        { index: 11, key: 'glide',      defaultLabel: 'Glide Rate',   addr: 'CC 05', cc: 5,  role: 'tone',  modAmt: 0  },
        { index: 12, key: 'mod_wheel',  defaultLabel: 'Mod Wheel',    addr: 'CC 01', cc: 1,  role: 'mod',   modAmt: 30 },
        { index: 13, key: 'pan',        defaultLabel: 'Pan',          addr: 'CC 10', cc: 10, role: 'space', modAmt: 0  },
        { index: 14, key: 'fx1_mix',    defaultLabel: 'FX 1 Mix',     addr: 'CC 93', cc: 93, role: 'space', modAmt: 0  },
        { index: 15, key: 'fx2_mix',    defaultLabel: 'FX 2 Mix',     addr: 'CC 94', cc: 94, role: 'space', modAmt: 0  }
      ],
      patches: [
        {
          id: 'blo-glass-wave',
          name: 'Glass Wave Sweep',
          bank: 'Bank A · 001',
          tags: ['Airy', 'Pad'],
          values: [78, 34, 38, 66, 70, 86, 54, 98, 28, 20, 88, 6, 22, 64, 48, 62],
          labels: {}
        },
        {
          id: 'blo-metal-bass',
          name: 'Brushed Bass',
          bank: 'Bank A · 014',
          tags: ['Bass', 'Acid'],
          values: [52, 58, 4, 44, 36, 26, 82, 108, 18, 48, 96, 12, 16, 64, 24, 18],
          labels: {}
        }
      ],
      modRoutes: [
        { src: 'LFO 1', dst: 'WT Position', amt: '+38%' },
        { src: 'Filter Env', dst: 'Filter 1 Cut', amt: '+52%' }
      ]
    },

    rev2: {
      id: 'rev2',
      name: 'Sequential Prophet Rev2',
      shortName: 'Prophet Rev2',
      badge: 'Bi-Timbral · Packed 7-to-8',
      multitimbral: true,
      parts: [1, 2],
      layers: ['A', 'B'],
      oneWay: false,
      hasHardwareMap: false,
      hardwareMapId: null,
      filterType: '2/4-Pole Curtis LPF',
      oscSlug: 'rev2',
      dawName: 'Prophet Rev2',
      hwGhostIndex: -1,
      hwGhostValue: -1,
      storage: {
        tier: 'slot_read_write',
        verification: 'official_beta',
        preserve_unknown_bytes: true,
        supports_fast_name_scan: false,
        requires_memory_protect_off: true,
        name_max_len: 16,
        banks: [
          { id: 'u1', label: 'User Bank U1', writable: true, medium: 'flash', slot_start: 0, slot_end: 127, reserved_slots: [] },
          { id: 'u2', label: 'User Bank U2', writable: true, medium: 'flash', slot_start: 0, slot_end: 127, reserved_slots: [] },
          { id: 'f1', label: 'Factory F1 (ROM)', writable: false, medium: 'rom', slot_start: 0, slot_end: 127, reserved_slots: [] }
        ]
      },
      note: 'Modern analog polysynth using LSB-first 7-to-8 packed SysEx patch dumps.',
      controls: [
        { index: 0,  key: 'cutoff',     defaultLabel: 'LPF Cutoff',   addr: 'CC 102', cc: 102, role: 'tone',  modAmt: 36 },
        { index: 1,  key: 'resonance',  defaultLabel: 'Resonance',    addr: 'CC 103', cc: 103, role: 'tone',  modAmt: 20 },
        { index: 2,  key: 'attack',     defaultLabel: 'Filt Attack',  addr: 'CC 106', cc: 106, role: 'tone',  modAmt: 0  },
        { index: 3,  key: 'decay',      defaultLabel: 'Filt Decay',   addr: 'CC 107', cc: 107, role: 'tone',  modAmt: 0  },
        { index: 4,  key: 'sustain',    defaultLabel: 'Filt Sustain', addr: 'CC 108', cc: 108, role: 'tone',  modAmt: 0  },
        { index: 5,  key: 'release',    defaultLabel: 'Filt Release', addr: 'CC 109', cc: 109, role: 'tone',  modAmt: 0  },
        { index: 6,  key: 'filter_env', defaultLabel: 'Env Amount',   addr: 'CC 105', cc: 105, role: 'mod',   modAmt: 40 },
        { index: 7,  key: 'level',      defaultLabel: 'VCA Level',    addr: 'CC 114', cc: 114, role: 'space', modAmt: 0  },
        { index: 8,  key: 'slop',       defaultLabel: 'Osc Slop',     addr: 'CC 09',  cc: 9,   role: 'tone',  modAmt: 0  },
        { index: 9,  key: 'sub_level',  defaultLabel: 'Sub Osc',      addr: 'CC 29',  cc: 29,  role: 'tone',  modAmt: 0  },
        { index: 10, key: 'shape_mod',  defaultLabel: 'Shape Mod',    addr: 'CC 21',  cc: 21,  role: 'mod',   modAmt: 18 },
        { index: 11, key: 'noise',      defaultLabel: 'Noise Mix',    addr: 'CC 28',  cc: 28,  role: 'tone',  modAmt: 0  },
        { index: 12, key: 'mod_wheel',  defaultLabel: 'Mod Wheel',    addr: 'CC 01',  cc: 1,   role: 'mod',   modAmt: 32 },
        { index: 13, key: 'pan_spread', defaultLabel: 'Pan Spread',   addr: 'CC 10',  cc: 10,  role: 'space', modAmt: 0  },
        { index: 14, key: 'fx_mix',     defaultLabel: 'FX Mix',       addr: 'CC 12',  cc: 12,  role: 'space', modAmt: 0  },
        { index: 15, key: 'fx_param',   defaultLabel: 'FX Depth',     addr: 'CC 13',  cc: 13,  role: 'space', modAmt: 0  }
      ],
      patches: [
        {
          id: 'rev2-warm-poly',
          name: 'Curtis Silk Poly',
          bank: 'U1 · 001',
          tags: ['Analog', 'Warm', 'Pad'],
          values: [64, 24, 30, 62, 74, 72, 48, 102, 22, 34, 44, 8, 16, 84, 38, 42],
          labels: {}
        },
        {
          id: 'rev2-brass-lead',
          name: 'Poly Brass Lead',
          bank: 'U1 · 022',
          tags: ['Analog', 'Lead'],
          values: [84, 38, 10, 50, 68, 40, 72, 106, 18, 20, 26, 6, 24, 70, 28, 32],
          labels: {}
        }
      ],
      modRoutes: [
        { src: 'Filter Env', dst: 'LPF Cutoff', amt: '+58%' },
        { src: 'LFO 1', dst: 'Shape Mod', amt: '+22%' }
      ]
    },

    tx81z: {
      id: 'tx81z',
      name: 'Yamaha TX81Z',
      shortName: 'TX81Z',
      badge: '8-Part · VMEM Bank Container',
      multitimbral: true,
      parts: range(1, 8),
      layers: [],
      oneWay: false,
      hasHardwareMap: false,
      hardwareMapId: null,
      filterType: '4-Op FM Engine',
      oscSlug: 'tx81z',
      dawName: 'TX81Z Ch 1',
      hwGhostIndex: -1,
      hwGhostValue: -1,
      storage: {
        tier: 'bank_container',
        verification: 'official_beta',
        preserve_unknown_bytes: true,
        supports_fast_name_scan: false,
        requires_memory_protect_off: true,
        name_max_len: 10,
        banks: [
          { id: 'internal', label: 'Internal (VMEM)', writable: true, medium: 'ram', slot_start: 0, slot_end: 31, reserved_slots: [] },
          { id: 'preset_a', label: 'Preset A (ROM)', writable: false, medium: 'rom', slot_start: 0, slot_end: 31, reserved_slots: [] }
        ]
      },
      note: '4-op FM rack using 32-voice VMEM bank container splice-write (backup created automatically).',
      controls: [
        { index: 0,  key: 'op4_level',  defaultLabel: 'OP4 Brilliance', addr: 'VCED 1', cc: null, role: 'tone',  modAmt: 34 },
        { index: 1,  key: 'feedback',   defaultLabel: 'Feedback',       addr: 'VCED 2', cc: null, role: 'tone',  modAmt: 16 },
        { index: 2,  key: 'attack',     defaultLabel: 'Attack',         addr: 'VCED 3', cc: null, role: 'tone',  modAmt: 0  },
        { index: 3,  key: 'decay',      defaultLabel: 'Decay 1',        addr: 'VCED 4', cc: null, role: 'tone',  modAmt: 0  },
        { index: 4,  key: 'sustain',    defaultLabel: 'Decay Level',    addr: 'VCED 5', cc: null, role: 'tone',  modAmt: 0  },
        { index: 5,  key: 'release',    defaultLabel: 'Release',        addr: 'VCED 6', cc: null, role: 'tone',  modAmt: 0  },
        { index: 6,  key: 'algorithm',  defaultLabel: 'Algorithm',      addr: 'VCED 7', cc: null, role: 'mod',   modAmt: 0  },
        { index: 7,  key: 'level',      defaultLabel: 'Output Level',   addr: 'VCED 8', cc: null, role: 'space', modAmt: 0  },
        { index: 8,  key: 'lfo_rate',   defaultLabel: 'LFO Speed',      addr: 'VCED 9', cc: null, role: 'mod',   modAmt: 14 },
        { index: 9,  key: 'pm_depth',   defaultLabel: 'PM Depth',       addr: 'VCED 10', cc: null, role: 'mod',  modAmt: 18 },
        { index: 10, key: 'am_depth',   defaultLabel: 'AM Depth',       addr: 'VCED 11', cc: null, role: 'mod',  modAmt: 10 },
        { index: 11, key: 'op2_level',  defaultLabel: 'OP2 Index',      addr: 'VCED 12', cc: null, role: 'tone', modAmt: 0  },
        { index: 12, key: 'op3_level',  defaultLabel: 'OP3 Index',      addr: 'VCED 13', cc: null, role: 'tone', modAmt: 0  },
        { index: 13, key: 'detune',     defaultLabel: 'Detune',         addr: 'VCED 14', cc: null, role: 'tone', modAmt: 0  },
        { index: 14, key: 'chorus_sim', defaultLabel: 'Stereo Width',   addr: 'VCED 15', cc: null, role: 'space', modAmt: 0 },
        { index: 15, key: 'portamento', defaultLabel: 'Portamento',     addr: 'VCED 16', cc: null, role: 'space', modAmt: 0 }
      ],
      patches: [
        {
          id: 'tx-lately-bass',
          name: 'House Bass',
          bank: 'Internal · 014',
          tags: ['Bass', 'Analog'],
          values: [88, 62, 4, 48, 40, 26, 20, 108, 12, 8, 4, 92, 64, 18, 10, 0],
          labels: {}
        },
        {
          id: 'tx-fm-piano',
          name: 'Glass FM Keys',
          bank: 'Internal · 002',
          tags: ['Airy', 'Warm'],
          values: [70, 24, 6, 56, 46, 52, 36, 102, 18, 12, 8, 54, 42, 22, 38, 0],
          labels: {}
        }
      ],
      modRoutes: [
        { src: 'OP4 Mod', dst: 'Carrier', amt: '+46%' },
        { src: 'LFO', dst: 'PM Depth', amt: '+16%' }
      ]
    }
  };
})();
