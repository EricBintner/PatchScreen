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
      desc: 'Pitch-black green wireframe inspired by vintage oscilloscopes',
      swatches: ['#050806', '#0A140D', '#39E575', '#1D6B39']
    }
  ];

  SM.SYNTHS = {
    xl7: {
      id: 'xl7',
      profileId: 'emu.xl7_command_station',
      readiness: 'official_beta',
      panelFidelity: 'visual_verified',
      name: 'E-MU XL-7 Command Station',
      shortName: 'XL-7',
      badge: '16-Part · 4×4 Knob Panel',
      multitimbral: true,
      parts: range(1, 16),
      layers: ['L1', 'L2', 'L3', 'L4'],
      oneWay: false,
      hasHardwareMap: true,
      hardwareMapId: 'panel_renderer',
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
          { id: 'user0', label: 'User Bank 0', writable: true, medium: 'flash', slot_start: 0, slot_end: 127, reserved_slots: [] },
          { id: 'user1', label: 'User Bank 1', writable: true, medium: 'flash', slot_start: 0, slot_end: 127, reserved_slots: [] },
          { id: 'user2', label: 'User Bank 2', writable: true, medium: 'flash', slot_start: 0, slot_end: 127, reserved_slots: [] },
          { id: 'user3', label: 'User Bank 3', writable: true, medium: 'flash', slot_start: 0, slot_end: 127, reserved_slots: [[112, 127]] },
          { id: 'rom14', label: 'ROM 14 (XL-7)', writable: false, medium: 'rom', slot_start: 0, slot_end: 127, reserved_slots: [] }
        ]
      },
      note: 'Mirrors Quick Edit knobs A–P with smooth takeover. Sequencing stays in your DAW.',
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
      profileId: 'emu.proteus_2000',
      readiness: 'full',
      panelFidelity: 'visual_verified',
      name: 'E-MU Proteus 2000',
      shortName: 'Proteus 2000',
      badge: '32-Part · 736 Params · Rack Synth',
      multitimbral: true,
      parts: range(1, 32),
      layers: ['L1', 'L2', 'L3', 'L4'],
      oneWay: false,
      hasHardwareMap: true,
      hardwareMapId: 'panel_renderer',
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
          { id: 'user0', label: 'User Bank 0', writable: true, medium: 'flash', slot_start: 0, slot_end: 127, reserved_slots: [] },
          { id: 'user1', label: 'User Bank 1', writable: true, medium: 'flash', slot_start: 0, slot_end: 127, reserved_slots: [] },
          { id: 'user2', label: 'User Bank 2', writable: true, medium: 'flash', slot_start: 0, slot_end: 127, reserved_slots: [] },
          { id: 'user3', label: 'User Bank 3', writable: true, medium: 'flash', slot_start: 0, slot_end: 127, reserved_slots: [[112, 127]] },
          { id: 'rom_composer', label: 'Composer ROM (ID 4)', writable: false, medium: 'rom', slot_start: 0, slot_end: 127, reserved_slots: [] }
        ]
      },
      note: '32-part dual-MIDI 1U rack sharing all 736 Z-Plane parameters with XL-7. Use MIDI Learn to pair any desk controller.',
      controls: [
        { index: 0,  wireIndex: 18, wireParamId: 'quick_edit.knob_a', key: 'cutoff',     defaultLabel: 'Cutoff',       addr: 'CC 21', cc: 21, role: 'tone',  modAmt: 28 },
        { index: 1,  wireIndex: 19, wireParamId: 'quick_edit.knob_b', key: 'resonance',  defaultLabel: 'Resonance',    addr: 'CC 22', cc: 22, role: 'tone',  modAmt: 16 },
        { index: 2,  wireIndex: 20, wireParamId: 'quick_edit.knob_c', key: 'attack',     defaultLabel: 'Attack',       addr: 'CC 23', cc: 23, role: 'tone',  modAmt: 0  },
        { index: 3,  wireIndex: 21, wireParamId: 'quick_edit.knob_d', key: 'decay',      defaultLabel: 'Decay',        addr: 'CC 24', cc: 24, role: 'tone',  modAmt: 0  },
        { index: 4,  wireIndex: 22, wireParamId: 'quick_edit.knob_e', key: 'sustain',    defaultLabel: 'Sustain',      addr: 'CC 25', cc: 25, role: 'tone',  modAmt: 10 },
        { index: 5,  wireIndex: 23, wireParamId: 'quick_edit.knob_f', key: 'release',    defaultLabel: 'Release',      addr: 'CC 26', cc: 26, role: 'tone',  modAmt: 0  },
        { index: 6,  wireIndex: 24, wireParamId: 'quick_edit.knob_g', key: 'filter_env', defaultLabel: 'Contour',      addr: 'CC 27', cc: 27, role: 'mod',   modAmt: 22 },
        { index: 7,  wireIndex: 25, wireParamId: 'quick_edit.knob_h', key: 'level',      defaultLabel: 'Level',        addr: 'CC 07', cc: 7,  role: 'space', modAmt: 0  },
        { index: 8,  wireIndex: 26, wireParamId: 'quick_edit.knob_i', key: 'lfo_rate',   defaultLabel: 'LFO Rate',     addr: 'CC 28', cc: 28, role: 'mod',   modAmt: 18 },
        { index: 9,  wireIndex: 27, wireParamId: 'quick_edit.knob_j', key: 'lfo_depth',  defaultLabel: 'Vibrato',      addr: 'CC 29', cc: 29, role: 'mod',   modAmt: 14 },
        { index: 10, wireIndex: 28, wireParamId: 'quick_edit.knob_k', key: 'detune',     defaultLabel: 'Layer Detune', addr: 'CC 30', cc: 30, role: 'tone',  modAmt: 0  },
        { index: 11, wireIndex: 29, wireParamId: 'quick_edit.knob_l', key: 'sub_mix',    defaultLabel: 'Sub Layer',    addr: 'CC 31', cc: 31, role: 'tone',  modAmt: 0  },
        { index: 12, wireIndex: 30, wireParamId: 'quick_edit.knob_m', key: 'morph',      defaultLabel: 'Filter Morph', addr: 'CC 03', cc: 3,  role: 'mod',   modAmt: 35 },
        { index: 13, wireIndex: 31, wireParamId: 'quick_edit.knob_n', key: 'pan',        defaultLabel: 'Stereo Pan',   addr: 'CC 10', cc: 10, role: 'space', modAmt: 0  },
        { index: 14, wireIndex: 32, wireParamId: 'quick_edit.knob_o', key: 'reverb',     defaultLabel: 'Hall Send',    addr: 'CC 91', cc: 91, role: 'space', modAmt: 0  },
        { index: 15, wireIndex: 33, wireParamId: 'quick_edit.knob_p', key: 'chorus',     defaultLabel: 'Chorus Send',  addr: 'CC 93', cc: 93, role: 'space', modAmt: 0  }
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
      profileId: 'oberheim.matrix_1000',
      name: 'Oberheim Matrix-1000',
      shortName: 'Matrix-1000',
      badge: '1-Part · Send-Only',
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
      note: 'Single-part analog rack. Tweak below, then click Send Sound to update the sound.',
      controls: [
        { index: 0,  key: 'cutoff',     defaultLabel: 'Cutoff',       addr: 'Param 21', cc: null, role: 'tone',  modAmt: 36 },
        { index: 1,  key: 'resonance',  defaultLabel: 'Resonance',    addr: 'Param 24', cc: null, role: 'tone',  modAmt: 14 },
        { index: 2,  key: 'attack',     defaultLabel: 'Attack',       addr: 'Param 50', cc: null, role: 'tone',  modAmt: 0  },
        { index: 3,  key: 'decay',      defaultLabel: 'Decay',        addr: 'Param 51', cc: null, role: 'tone',  modAmt: 0  },
        { index: 4,  key: 'sustain',    defaultLabel: 'Sustain',      addr: 'Param 52', cc: null, role: 'tone',  modAmt: 0  },
        { index: 5,  key: 'release',    defaultLabel: 'Release',      addr: 'Param 53', cc: null, role: 'tone',  modAmt: 0  },
        { index: 6,  key: 'filter_env', defaultLabel: 'VCF Env Amt',  addr: 'Param 22', cc: null, role: 'mod',   modAmt: 44 },
        { index: 7,  key: 'level',      defaultLabel: 'Level',        addr: 'Param 27', cc: null, role: 'space', modAmt: 0  },
        { index: 8,  key: 'lfo_rate',   defaultLabel: 'LFO Speed',    addr: 'Param 80', cc: null, role: 'mod',   modAmt: 16 },
        { index: 9,  key: 'lfo_depth',  defaultLabel: 'PW Mod',       addr: 'Param 03', cc: null, role: 'mod',   modAmt: 22 },
        { index: 10, key: 'dco2_detune',defaultLabel: 'DCO2 Detune',  addr: 'Param 12', cc: null, role: 'tone',  modAmt: 0  },
        { index: 11, key: 'dco_mix',    defaultLabel: 'DCO Balance',  addr: 'Param 20', cc: null, role: 'tone',  modAmt: 0  },
        { index: 12, key: 'vca_attack', defaultLabel: 'VCA Attack',   addr: 'Param 60', cc: null, role: 'space', modAmt: 0  },
        { index: 13, key: 'vca_release',defaultLabel: 'VCA Release',  addr: 'Param 63', cc: null, role: 'space', modAmt: 0  },
        { index: 14, key: 'fm_amt',     defaultLabel: 'VCF FM',       addr: 'Param 30', cc: null, role: 'mod',   modAmt: 28 },
        { index: 15, key: 'portamento', defaultLabel: 'Lag Time',     addr: 'Param 44', cc: null, role: 'space', modAmt: 0  }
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
      profileId: 'roland.jv_1080',
      name: 'Roland JV-1080',
      shortName: 'JV-1080',
      badge: '16-Part · Fast Bank Scan',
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
      note: '16-part rack synth with fast patch-name browsing and full bank backup.',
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
      profileId: 'waldorf.blofeld',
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
      note: 'Desktop wavetable synth with full patch backup and recall.',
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
      profileId: 'sequential.prophet_rev2',
      name: 'Sequential Prophet Rev2',
      shortName: 'Prophet Rev2',
      badge: '2-Part · Analog Polysynth',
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
      note: 'Two-layer analog polysynth with full patch backup and recall.',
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
      profileId: 'yamaha.tx81z',
      name: 'Yamaha TX81Z',
      shortName: 'TX81Z',
      badge: '8-Part · 32-Patch Bank',
      multitimbral: true,
      parts: range(1, 8),
      layers: [],
      oneWay: false,
      hasHardwareMap: false,
      hardwareMapId: null,
      hasFilter: false,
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
          { id: 'internal_ram', label: 'Internal Bank (VMEM)', writable: true, medium: 'ram', slot_start: 0, slot_end: 31, reserved_slots: [] },
          { id: 'preset_a', label: 'Preset A (ROM)', writable: false, medium: 'rom', slot_start: 0, slot_end: 31, reserved_slots: [] }
        ]
      },
      note: '4-op FM rack. Saves write the full 32-patch bank safely with an automatic backup first.',
      controls: [
        { index: 0,  key: 'op4_level',  defaultLabel: 'OP4 Brilliance', addr: 'Param 1', cc: null, role: 'tone',  modAmt: 34 },
        { index: 1,  key: 'feedback',   defaultLabel: 'Feedback',       addr: 'Param 2', cc: null, role: 'tone',  modAmt: 16 },
        { index: 2,  key: 'attack',     defaultLabel: 'Attack',         addr: 'Param 3', cc: null, role: 'tone',  modAmt: 0  },
        { index: 3,  key: 'decay',      defaultLabel: 'Decay 1',        addr: 'Param 4', cc: null, role: 'tone',  modAmt: 0  },
        { index: 4,  key: 'sustain',    defaultLabel: 'Decay Level',    addr: 'Param 5', cc: null, role: 'tone',  modAmt: 0  },
        { index: 5,  key: 'release',    defaultLabel: 'Release',        addr: 'Param 6', cc: null, role: 'tone',  modAmt: 0  },
        { index: 6,  key: 'algorithm',  defaultLabel: 'Algorithm',      addr: 'Param 7', cc: null, role: 'mod',   modAmt: 0  },
        { index: 7,  key: 'level',      defaultLabel: 'Output Level',   addr: 'Param 8', cc: null, role: 'space', modAmt: 0  },
        { index: 8,  key: 'lfo_rate',   defaultLabel: 'LFO Speed',      addr: 'Param 9', cc: null, role: 'mod',   modAmt: 14 },
        { index: 9,  key: 'pm_depth',   defaultLabel: 'PM Depth',       addr: 'Param 10', cc: null, role: 'mod',  modAmt: 18 },
        { index: 10, key: 'am_depth',   defaultLabel: 'AM Depth',       addr: 'Param 11', cc: null, role: 'mod',  modAmt: 10 },
        { index: 11, key: 'op2_level',  defaultLabel: 'OP2 Index',      addr: 'Param 12', cc: null, role: 'tone', modAmt: 0  },
        { index: 12, key: 'op3_level',  defaultLabel: 'OP3 Index',      addr: 'Param 13', cc: null, role: 'tone', modAmt: 0  },
        { index: 13, key: 'detune',     defaultLabel: 'Detune',         addr: 'Param 14', cc: null, role: 'tone', modAmt: 0  },
        { index: 14, key: 'chorus_sim', defaultLabel: 'Stereo Width',   addr: 'Param 15', cc: null, role: 'space', modAmt: 0 },
        { index: 15, key: 'portamento', defaultLabel: 'Portamento',     addr: 'Param 16', cc: null, role: 'space', modAmt: 0 }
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
    },

    ms2000: {"id":"ms2000","profileId":"korg.ms2000","name":"Korg MS2000","shortName":"MS2000","badge":"2-Timbre · 81 Params","multitimbral":true,"parts":[1,2],"layers":["A","B"],"oneWay":false,"hasHardwareMap":true,"hardwareMapId":"panel_renderer","readiness":"storage_stub","panelFidelity":"visual_verified","filterType":"24/12dB Multimode","oscSlug":"ms2000","dawName":"MS2000","hwGhostIndex":-1,"hwGhostValue":-1,"storage":{"tier":"none","verification":"draft","preserve_unknown_bytes":true,"supports_fast_name_scan":false,"requires_memory_protect_off":false,"name_max_len":12,"banks":[]},"note":"Virtual analog front panel covering all 81 Korg MS2000 controls, Virtual Patch 1-4, and 16-step Mod Seq.","controls":[{"index":0,"wireIndex":0,"wireParamId":"global.volume","key":"global.volume","defaultLabel":"Master Volume","addr":"CC 7","cc":7,"role":"neutral","modAmt":0,"min":0,"max":127,"defaultValue":100,"valueType":"int"},{"index":1,"wireIndex":1,"wireParamId":"global.pan","key":"global.pan","defaultLabel":"Pan","addr":"CC 10","cc":10,"role":"space","modAmt":0,"min":0,"max":127,"defaultValue":64,"valueType":"int"},{"index":2,"wireIndex":2,"wireParamId":"global.portamento_time","key":"global.portamento_time","defaultLabel":"Portamento Time","addr":"CC 5","cc":5,"role":"tone","modAmt":0,"min":0,"max":127,"defaultValue":0,"valueType":"int"},{"index":3,"wireIndex":3,"wireParamId":"global.portamento_on","key":"global.portamento_on","defaultLabel":"Portamento On","addr":"NRPN","cc":null,"role":"tone","modAmt":0,"min":0,"max":1,"defaultValue":0,"valueType":"bool"},{"index":4,"wireIndex":4,"wireParamId":"global.voice_mode","key":"global.voice_mode","defaultLabel":"Voice Assign Mode","addr":"NRPN","cc":null,"role":"neutral","modAmt":0,"min":0,"max":1,"defaultValue":0,"enumValues":["Poly","Mono"],"valueType":"enum"},{"index":5,"wireIndex":5,"wireParamId":"arp.enabled","key":"arp.enabled","defaultLabel":"Arpeggiator Enable","addr":"NRPN","cc":null,"role":"mod","modAmt":0,"min":0,"max":1,"defaultValue":0,"valueType":"bool"},{"index":6,"wireIndex":6,"wireParamId":"arp.tempo","key":"arp.tempo","defaultLabel":"Arp Tempo","addr":"NRPN","cc":null,"role":"mod","modAmt":0,"min":20,"max":300,"defaultValue":120,"valueType":"int","unit":"BPM"},{"index":7,"wireIndex":7,"wireParamId":"arp.type","key":"arp.type","defaultLabel":"Arp Type","addr":"NRPN","cc":null,"role":"mod","modAmt":0,"min":0,"max":5,"defaultValue":0,"enumValues":["Up","Down","Alt1","Alt2","Rand","Trig"],"valueType":"enum"},{"index":8,"wireIndex":8,"wireParamId":"arp.latch","key":"arp.latch","defaultLabel":"Arp Latch","addr":"NRPN","cc":null,"role":"mod","modAmt":0,"min":0,"max":1,"defaultValue":0,"valueType":"bool"},{"index":9,"wireIndex":10,"wireParamId":"timbre1.osc1.wave","key":"timbre1.osc1.wave","defaultLabel":"OSC 1 Waveform","addr":"CC 77","cc":77,"role":"tone","modAmt":0,"min":0,"max":7,"defaultValue":0,"enumValues":["Saw","Pulse","Tri","Sin","Vox","DWGS","Noise","AudioIn"],"valueType":"enum"},{"index":10,"wireIndex":11,"wireParamId":"timbre1.osc1.control1","key":"timbre1.osc1.control1","defaultLabel":"OSC 1 Control 1","addr":"CC 14","cc":14,"role":"tone","modAmt":18,"min":0,"max":127,"defaultValue":64,"valueType":"int"},{"index":11,"wireIndex":12,"wireParamId":"timbre1.osc1.control2","key":"timbre1.osc1.control2","defaultLabel":"OSC 1 Control 2","addr":"CC 15","cc":15,"role":"tone","modAmt":0,"min":0,"max":127,"defaultValue":0,"valueType":"int"},{"index":12,"wireIndex":13,"wireParamId":"timbre1.osc1.mod_type","key":"timbre1.osc1.mod_type","defaultLabel":"OSC Mod Select","addr":"CC 82","cc":82,"role":"tone","modAmt":0,"min":0,"max":3,"defaultValue":0,"enumValues":["Off","Ring","Sync","R+S"],"valueType":"enum"},{"index":13,"wireIndex":14,"wireParamId":"timbre1.osc1.pitch_mod","key":"timbre1.osc1.pitch_mod","defaultLabel":"OSC 1 Pitch Mod","addr":"NRPN","cc":null,"role":"tone","modAmt":0,"min":-63,"max":63,"defaultValue":0,"valueType":"int"},{"index":14,"wireIndex":15,"wireParamId":"timbre1.osc2.wave","key":"timbre1.osc2.wave","defaultLabel":"OSC 2 Waveform","addr":"CC 78","cc":78,"role":"tone","modAmt":0,"min":0,"max":2,"defaultValue":0,"enumValues":["Saw","Square","Triangle"],"valueType":"enum"},{"index":15,"wireIndex":16,"wireParamId":"timbre1.osc2.semitone","key":"timbre1.osc2.semitone","defaultLabel":"OSC 2 Semitone","addr":"CC 18","cc":18,"role":"tone","modAmt":0,"min":-24,"max":24,"defaultValue":0,"valueType":"int","unit":"st"},{"index":16,"wireIndex":17,"wireParamId":"timbre1.osc2.tune","key":"timbre1.osc2.tune","defaultLabel":"OSC 2 Fine Tune","addr":"CC 19","cc":19,"role":"tone","modAmt":0,"min":-63,"max":63,"defaultValue":0,"valueType":"int"},{"index":17,"wireIndex":18,"wireParamId":"timbre1.mixer.osc1_level","key":"timbre1.mixer.osc1_level","defaultLabel":"Mixer OSC 1 Level","addr":"CC 20","cc":20,"role":"tone","modAmt":0,"min":0,"max":127,"defaultValue":127,"valueType":"int"},{"index":18,"wireIndex":19,"wireParamId":"timbre1.mixer.osc2_level","key":"timbre1.mixer.osc2_level","defaultLabel":"Mixer OSC 2 Level","addr":"CC 21","cc":21,"role":"tone","modAmt":0,"min":0,"max":127,"defaultValue":96,"valueType":"int"},{"index":19,"wireIndex":20,"wireParamId":"timbre1.mixer.noise_level","key":"timbre1.mixer.noise_level","defaultLabel":"Mixer Noise Level","addr":"CC 22","cc":22,"role":"tone","modAmt":0,"min":0,"max":127,"defaultValue":0,"valueType":"int"},{"index":20,"wireIndex":21,"wireParamId":"timbre1.filter.type","key":"timbre1.filter.type","defaultLabel":"Filter Type","addr":"CC 83","cc":83,"role":"tone","modAmt":0,"min":0,"max":3,"defaultValue":0,"enumValues":["24LPF","12LPF","12BPF","12HPF"],"valueType":"enum"},{"index":21,"wireIndex":22,"wireParamId":"timbre1.filter.cutoff","key":"timbre1.filter.cutoff","defaultLabel":"Filter Cutoff","addr":"CC 74","cc":74,"role":"tone","modAmt":32,"min":0,"max":127,"defaultValue":88,"valueType":"int"},{"index":22,"wireIndex":23,"wireParamId":"timbre1.filter.resonance","key":"timbre1.filter.resonance","defaultLabel":"Filter Resonance","addr":"CC 71","cc":71,"role":"tone","modAmt":0,"min":0,"max":127,"defaultValue":28,"valueType":"int"},{"index":23,"wireIndex":24,"wireParamId":"timbre1.filter.eg1_int","key":"timbre1.filter.eg1_int","defaultLabel":"Filter EG 1 Int","addr":"CC 79","cc":79,"role":"tone","modAmt":0,"min":-63,"max":63,"defaultValue":32,"valueType":"int"},{"index":24,"wireIndex":25,"wireParamId":"timbre1.filter.kbd_track","key":"timbre1.filter.kbd_track","defaultLabel":"Filter Kbd Track","addr":"CC 85","cc":85,"role":"tone","modAmt":0,"min":-63,"max":63,"defaultValue":0,"valueType":"int"},{"index":25,"wireIndex":26,"wireParamId":"timbre1.amp.level","key":"timbre1.amp.level","defaultLabel":"Amp Level","addr":"NRPN","cc":null,"role":"neutral","modAmt":0,"min":0,"max":127,"defaultValue":110,"valueType":"int"},{"index":26,"wireIndex":27,"wireParamId":"timbre1.amp.distortion","key":"timbre1.amp.distortion","defaultLabel":"Distortion Switch","addr":"CC 92","cc":92,"role":"space","modAmt":0,"min":0,"max":1,"defaultValue":0,"valueType":"bool"},{"index":27,"wireIndex":28,"wireParamId":"timbre1.amp.eg_mode","key":"timbre1.amp.eg_mode","defaultLabel":"Amp EG / Gate","addr":"CC 86","cc":86,"role":"neutral","modAmt":0,"min":0,"max":1,"defaultValue":0,"enumValues":["EG2","Gate"],"valueType":"enum"},{"index":28,"wireIndex":30,"wireParamId":"timbre1.eg1.attack","key":"timbre1.eg1.attack","defaultLabel":"EG 1 Attack","addr":"CC 23","cc":23,"role":"mod","modAmt":0,"min":0,"max":127,"defaultValue":8,"valueType":"int"},{"index":29,"wireIndex":31,"wireParamId":"timbre1.eg1.decay","key":"timbre1.eg1.decay","defaultLabel":"EG 1 Decay","addr":"CC 24","cc":24,"role":"mod","modAmt":0,"min":0,"max":127,"defaultValue":48,"valueType":"int"},{"index":30,"wireIndex":32,"wireParamId":"timbre1.eg1.sustain","key":"timbre1.eg1.sustain","defaultLabel":"EG 1 Sustain","addr":"CC 25","cc":25,"role":"mod","modAmt":0,"min":0,"max":127,"defaultValue":64,"valueType":"int"},{"index":31,"wireIndex":33,"wireParamId":"timbre1.eg1.release","key":"timbre1.eg1.release","defaultLabel":"EG 1 Release","addr":"CC 26","cc":26,"role":"mod","modAmt":0,"min":0,"max":127,"defaultValue":36,"valueType":"int"},{"index":32,"wireIndex":34,"wireParamId":"timbre1.eg1.reset","key":"timbre1.eg1.reset","defaultLabel":"EG 1 Reset","addr":"NRPN","cc":null,"role":"mod","modAmt":0,"min":0,"max":1,"defaultValue":0,"valueType":"bool"},{"index":33,"wireIndex":35,"wireParamId":"timbre1.eg2.attack","key":"timbre1.eg2.attack","defaultLabel":"EG 2 Attack","addr":"CC 73","cc":73,"role":"mod","modAmt":0,"min":0,"max":127,"defaultValue":4,"valueType":"int"},{"index":34,"wireIndex":36,"wireParamId":"timbre1.eg2.decay","key":"timbre1.eg2.decay","defaultLabel":"EG 2 Decay","addr":"CC 75","cc":75,"role":"mod","modAmt":0,"min":0,"max":127,"defaultValue":52,"valueType":"int"},{"index":35,"wireIndex":37,"wireParamId":"timbre1.eg2.sustain","key":"timbre1.eg2.sustain","defaultLabel":"EG 2 Sustain","addr":"CC 70","cc":70,"role":"mod","modAmt":0,"min":0,"max":127,"defaultValue":100,"valueType":"int"},{"index":36,"wireIndex":38,"wireParamId":"timbre1.eg2.release","key":"timbre1.eg2.release","defaultLabel":"EG 2 Release","addr":"CC 72","cc":72,"role":"mod","modAmt":0,"min":0,"max":127,"defaultValue":42,"valueType":"int"},{"index":37,"wireIndex":39,"wireParamId":"timbre1.eg2.reset","key":"timbre1.eg2.reset","defaultLabel":"EG 2 Reset","addr":"NRPN","cc":null,"role":"mod","modAmt":0,"min":0,"max":1,"defaultValue":0,"valueType":"bool"},{"index":38,"wireIndex":40,"wireParamId":"timbre1.lfo1.wave","key":"timbre1.lfo1.wave","defaultLabel":"LFO 1 Waveform","addr":"CC 87","cc":87,"role":"mod","modAmt":0,"min":0,"max":3,"defaultValue":2,"enumValues":["Saw","Square","Tri","S/H"],"valueType":"enum"},{"index":39,"wireIndex":41,"wireParamId":"timbre1.lfo1.freq","key":"timbre1.lfo1.freq","defaultLabel":"LFO 1 Frequency","addr":"CC 27","cc":27,"role":"mod","modAmt":0,"min":0,"max":127,"defaultValue":40,"valueType":"int"},{"index":40,"wireIndex":42,"wireParamId":"timbre1.lfo1.tempo_sync","key":"timbre1.lfo1.tempo_sync","defaultLabel":"LFO 1 Tempo Sync","addr":"NRPN","cc":null,"role":"mod","modAmt":0,"min":0,"max":1,"defaultValue":0,"valueType":"bool"},{"index":41,"wireIndex":43,"wireParamId":"timbre1.lfo2.wave","key":"timbre1.lfo2.wave","defaultLabel":"LFO 2 Waveform","addr":"CC 88","cc":88,"role":"mod","modAmt":0,"min":0,"max":3,"defaultValue":2,"enumValues":["Saw","Square","Tri","S/H"],"valueType":"enum"},{"index":42,"wireIndex":44,"wireParamId":"timbre1.lfo2.freq","key":"timbre1.lfo2.freq","defaultLabel":"LFO 2 Frequency","addr":"CC 76","cc":76,"role":"mod","modAmt":0,"min":0,"max":127,"defaultValue":56,"valueType":"int"},{"index":43,"wireIndex":45,"wireParamId":"timbre1.lfo2.tempo_sync","key":"timbre1.lfo2.tempo_sync","defaultLabel":"LFO 2 Tempo Sync","addr":"NRPN","cc":null,"role":"mod","modAmt":0,"min":0,"max":1,"defaultValue":0,"valueType":"bool"},{"index":44,"wireIndex":50,"wireParamId":"timbre1.vp1.source","key":"timbre1.vp1.source","defaultLabel":"VP 1 Source","addr":"NRPN","cc":null,"role":"mod","modAmt":0,"min":0,"max":7,"defaultValue":4,"enumValues":["EG1","EG2","LFO1","LFO2","Vel","Kbd","Pitch","ModWh"],"valueType":"enum"},{"index":45,"wireIndex":51,"wireParamId":"timbre1.vp1.dest","key":"timbre1.vp1.dest","defaultLabel":"VP 1 Destination","addr":"NRPN","cc":null,"role":"mod","modAmt":0,"min":0,"max":7,"defaultValue":4,"enumValues":["Pitch","Osc2","Ctrl1","Noise","Cutoff","Amp","Pan","LFO2"],"valueType":"enum"},{"index":46,"wireIndex":52,"wireParamId":"timbre1.vp1.intensity","key":"timbre1.vp1.intensity","defaultLabel":"VP 1 Intensity","addr":"NRPN","cc":null,"role":"mod","modAmt":0,"min":-63,"max":63,"defaultValue":28,"valueType":"int"},{"index":47,"wireIndex":53,"wireParamId":"timbre1.vp2.source","key":"timbre1.vp2.source","defaultLabel":"VP 2 Source","addr":"NRPN","cc":null,"role":"mod","modAmt":0,"min":0,"max":7,"defaultValue":2,"enumValues":["EG1","EG2","LFO1","LFO2","Vel","Kbd","Pitch","ModWh"],"valueType":"enum"},{"index":48,"wireIndex":54,"wireParamId":"timbre1.vp2.dest","key":"timbre1.vp2.dest","defaultLabel":"VP 2 Destination","addr":"NRPN","cc":null,"role":"mod","modAmt":0,"min":0,"max":7,"defaultValue":2,"enumValues":["Pitch","Osc2","Ctrl1","Noise","Cutoff","Amp","Pan","LFO2"],"valueType":"enum"},{"index":49,"wireIndex":55,"wireParamId":"timbre1.vp2.intensity","key":"timbre1.vp2.intensity","defaultLabel":"VP 2 Intensity","addr":"NRPN","cc":null,"role":"mod","modAmt":0,"min":-63,"max":63,"defaultValue":18,"valueType":"int"},{"index":50,"wireIndex":56,"wireParamId":"timbre1.vp3.source","key":"timbre1.vp3.source","defaultLabel":"VP 3 Source","addr":"NRPN","cc":null,"role":"mod","modAmt":0,"min":0,"max":7,"defaultValue":7,"enumValues":["EG1","EG2","LFO1","LFO2","Vel","Kbd","Pitch","ModWh"],"valueType":"enum"},{"index":51,"wireIndex":57,"wireParamId":"timbre1.vp3.dest","key":"timbre1.vp3.dest","defaultLabel":"VP 3 Destination","addr":"NRPN","cc":null,"role":"mod","modAmt":0,"min":0,"max":7,"defaultValue":4,"enumValues":["Pitch","Osc2","Ctrl1","Noise","Cutoff","Amp","Pan","LFO2"],"valueType":"enum"},{"index":52,"wireIndex":58,"wireParamId":"timbre1.vp3.intensity","key":"timbre1.vp3.intensity","defaultLabel":"VP 3 Intensity","addr":"NRPN","cc":null,"role":"mod","modAmt":0,"min":-63,"max":63,"defaultValue":36,"valueType":"int"},{"index":53,"wireIndex":59,"wireParamId":"timbre1.vp4.source","key":"timbre1.vp4.source","defaultLabel":"VP 4 Source","addr":"NRPN","cc":null,"role":"mod","modAmt":0,"min":0,"max":7,"defaultValue":3,"enumValues":["EG1","EG2","LFO1","LFO2","Vel","Kbd","Pitch","ModWh"],"valueType":"enum"},{"index":54,"wireIndex":60,"wireParamId":"timbre1.vp4.dest","key":"timbre1.vp4.dest","defaultLabel":"VP 4 Destination","addr":"NRPN","cc":null,"role":"mod","modAmt":0,"min":0,"max":7,"defaultValue":6,"enumValues":["Pitch","Osc2","Ctrl1","Noise","Cutoff","Amp","Pan","LFO2"],"valueType":"enum"},{"index":55,"wireIndex":61,"wireParamId":"timbre1.vp4.intensity","key":"timbre1.vp4.intensity","defaultLabel":"VP 4 Intensity","addr":"NRPN","cc":null,"role":"mod","modAmt":0,"min":-63,"max":63,"defaultValue":0,"valueType":"int"},{"index":56,"wireIndex":65,"wireParamId":"fx.mod.type","key":"fx.mod.type","defaultLabel":"Mod FX Type","addr":"NRPN","cc":null,"role":"space","modAmt":0,"min":0,"max":2,"defaultValue":0,"enumValues":["Chorus","Flanger","Ensemble"],"valueType":"enum"},{"index":57,"wireIndex":66,"wireParamId":"fx.mod.speed","key":"fx.mod.speed","defaultLabel":"Mod FX LFO Speed","addr":"CC 12","cc":12,"role":"space","modAmt":0,"min":0,"max":127,"defaultValue":32,"valueType":"int"},{"index":58,"wireIndex":67,"wireParamId":"fx.mod.depth","key":"fx.mod.depth","defaultLabel":"Mod FX Depth","addr":"CC 93","cc":93,"role":"space","modAmt":0,"min":0,"max":127,"defaultValue":48,"valueType":"int"},{"index":59,"wireIndex":68,"wireParamId":"fx.delay.type","key":"fx.delay.type","defaultLabel":"Delay Type","addr":"NRPN","cc":null,"role":"space","modAmt":0,"min":0,"max":2,"defaultValue":0,"enumValues":["Stereo","Cross","L/R"],"valueType":"enum"},{"index":60,"wireIndex":69,"wireParamId":"fx.delay.time","key":"fx.delay.time","defaultLabel":"Delay Time","addr":"CC 13","cc":13,"role":"space","modAmt":0,"min":0,"max":127,"defaultValue":52,"valueType":"int"},{"index":61,"wireIndex":70,"wireParamId":"fx.delay.depth","key":"fx.delay.depth","defaultLabel":"Delay Depth","addr":"CC 94","cc":94,"role":"space","modAmt":0,"min":0,"max":127,"defaultValue":36,"valueType":"int"},{"index":62,"wireIndex":71,"wireParamId":"fx.eq.low","key":"fx.eq.low","defaultLabel":"EQ Low Gain","addr":"NRPN","cc":null,"role":"space","modAmt":0,"min":-12,"max":12,"defaultValue":0,"valueType":"int","unit":"dB"},{"index":63,"wireIndex":72,"wireParamId":"fx.eq.high","key":"fx.eq.high","defaultLabel":"EQ High Gain","addr":"NRPN","cc":null,"role":"space","modAmt":0,"min":-12,"max":12,"defaultValue":0,"valueType":"int","unit":"dB"},{"index":64,"wireIndex":80,"wireParamId":"modseq.enabled","key":"modseq.enabled","defaultLabel":"Mod Seq Enable","addr":"CC 89","cc":89,"role":"mod","modAmt":0,"min":0,"max":1,"defaultValue":0,"valueType":"bool"},{"index":65,"wireIndex":81,"wireParamId":"modseq.step1.on","key":"modseq.step1.on","defaultLabel":"Mod Seq Step 1","addr":"NRPN","cc":null,"role":"mod","modAmt":0,"min":0,"max":1,"defaultValue":1,"valueType":"bool"},{"index":66,"wireIndex":82,"wireParamId":"modseq.step2.on","key":"modseq.step2.on","defaultLabel":"Mod Seq Step 2","addr":"NRPN","cc":null,"role":"mod","modAmt":0,"min":0,"max":1,"defaultValue":0,"valueType":"bool"},{"index":67,"wireIndex":83,"wireParamId":"modseq.step3.on","key":"modseq.step3.on","defaultLabel":"Mod Seq Step 3","addr":"NRPN","cc":null,"role":"mod","modAmt":0,"min":0,"max":1,"defaultValue":1,"valueType":"bool"},{"index":68,"wireIndex":84,"wireParamId":"modseq.step4.on","key":"modseq.step4.on","defaultLabel":"Mod Seq Step 4","addr":"NRPN","cc":null,"role":"mod","modAmt":0,"min":0,"max":1,"defaultValue":0,"valueType":"bool"},{"index":69,"wireIndex":85,"wireParamId":"modseq.step5.on","key":"modseq.step5.on","defaultLabel":"Mod Seq Step 5","addr":"NRPN","cc":null,"role":"mod","modAmt":0,"min":0,"max":1,"defaultValue":1,"valueType":"bool"},{"index":70,"wireIndex":86,"wireParamId":"modseq.step6.on","key":"modseq.step6.on","defaultLabel":"Mod Seq Step 6","addr":"NRPN","cc":null,"role":"mod","modAmt":0,"min":0,"max":1,"defaultValue":0,"valueType":"bool"},{"index":71,"wireIndex":87,"wireParamId":"modseq.step7.on","key":"modseq.step7.on","defaultLabel":"Mod Seq Step 7","addr":"NRPN","cc":null,"role":"mod","modAmt":0,"min":0,"max":1,"defaultValue":1,"valueType":"bool"},{"index":72,"wireIndex":88,"wireParamId":"modseq.step8.on","key":"modseq.step8.on","defaultLabel":"Mod Seq Step 8","addr":"NRPN","cc":null,"role":"mod","modAmt":0,"min":0,"max":1,"defaultValue":1,"valueType":"bool"},{"index":73,"wireIndex":89,"wireParamId":"modseq.step9.on","key":"modseq.step9.on","defaultLabel":"Mod Seq Step 9","addr":"NRPN","cc":null,"role":"mod","modAmt":0,"min":0,"max":1,"defaultValue":1,"valueType":"bool"},{"index":74,"wireIndex":90,"wireParamId":"modseq.step10.on","key":"modseq.step10.on","defaultLabel":"Mod Seq Step 10","addr":"NRPN","cc":null,"role":"mod","modAmt":0,"min":0,"max":1,"defaultValue":0,"valueType":"bool"},{"index":75,"wireIndex":91,"wireParamId":"modseq.step11.on","key":"modseq.step11.on","defaultLabel":"Mod Seq Step 11","addr":"NRPN","cc":null,"role":"mod","modAmt":0,"min":0,"max":1,"defaultValue":1,"valueType":"bool"},{"index":76,"wireIndex":92,"wireParamId":"modseq.step12.on","key":"modseq.step12.on","defaultLabel":"Mod Seq Step 12","addr":"NRPN","cc":null,"role":"mod","modAmt":0,"min":0,"max":1,"defaultValue":0,"valueType":"bool"},{"index":77,"wireIndex":93,"wireParamId":"modseq.step13.on","key":"modseq.step13.on","defaultLabel":"Mod Seq Step 13","addr":"NRPN","cc":null,"role":"mod","modAmt":0,"min":0,"max":1,"defaultValue":1,"valueType":"bool"},{"index":78,"wireIndex":94,"wireParamId":"modseq.step14.on","key":"modseq.step14.on","defaultLabel":"Mod Seq Step 14","addr":"NRPN","cc":null,"role":"mod","modAmt":0,"min":0,"max":1,"defaultValue":0,"valueType":"bool"},{"index":79,"wireIndex":95,"wireParamId":"modseq.step15.on","key":"modseq.step15.on","defaultLabel":"Mod Seq Step 15","addr":"NRPN","cc":null,"role":"mod","modAmt":0,"min":0,"max":1,"defaultValue":1,"valueType":"bool"},{"index":80,"wireIndex":96,"wireParamId":"modseq.step16.on","key":"modseq.step16.on","defaultLabel":"Mod Seq Step 16","addr":"NRPN","cc":null,"role":"mod","modAmt":0,"min":0,"max":1,"defaultValue":0,"valueType":"bool"}],"patches":[{"id":"ms2k-acid-lead","name":"Analog Acid Lead","bank":"Demo · A01","tags":["Acid","Lead","Analog"],"values":[100,64,0,0,0,0,120,0,0,0,76,18,0,0,1,0,12,127,78,12,0,68,94,52,0,110,1,0,4,44,28,32,0,4,52,100,42,0,2,40,0,2,56,0,4,4,28,2,2,18,7,4,36,3,6,0,0,32,48,0,48,42,0,0,0,1,0,1,0,1,0,1,1,1,0,1,0,1,0,1,0],"labels":{}},{"id":"ms2k-warm-brass","name":"Warm Poly Brass","bank":"Demo · A12","tags":["Warm","Pad","Analog"],"values":[100,64,0,0,0,0,120,0,0,0,54,0,0,0,0,0,18,112,110,0,1,56,24,38,0,110,0,0,28,66,72,58,0,24,60,96,62,0,2,40,0,2,56,0,4,4,28,2,2,18,7,4,36,3,6,0,2,28,62,0,52,36,0,0,0,1,0,1,0,1,0,1,1,1,0,1,0,1,0,1,0],"labels":{}},{"id":"ms2k-modseq-arp","name":"Mod Seq Arpeggio","bank":"Demo · B04","tags":["Arp","Acid","Mod"],"values":[100,64,0,0,0,1,128,2,1,1,92,0,2,0,0,12,0,127,96,0,2,74,70,32,0,110,0,0,8,48,64,36,0,4,52,100,42,0,2,40,0,2,56,0,4,4,28,2,2,18,7,4,36,3,6,0,0,32,48,1,40,54,0,0,1,1,0,1,0,1,0,1,1,1,0,1,0,1,0,1,0],"labels":{}},{"id":"ms2k-lofi-sub","name":"Lo-Fi Sub Bass","bank":"Demo · B16","tags":["Bass","Warm","Sub"],"values":[100,64,26,1,1,0,120,0,0,2,64,0,0,0,0,-12,0,127,96,18,0,42,36,44,0,110,0,0,2,38,30,24,0,4,52,100,42,0,2,40,0,2,56,0,4,4,28,2,2,18,7,4,36,3,6,0,0,32,48,0,52,36,4,0,0,1,0,1,0,1,0,1,1,1,0,1,0,1,0,1,0],"labels":{}}],"modRoutes":[{"src":"EG 1","dst":"Cutoff","amt":"+50%"},{"src":"LFO 1","dst":"Ctrl 1","amt":"+28%"},{"src":"Mod Wheel","dst":"Cutoff","amt":"+57%"},{"src":"LFO 2","dst":"Pan","amt":"0%"}]},
    generic_cc: {
      id: 'generic_cc',
      profileId: 'generic.cc_synth',
      readiness: 'official_beta',
      panelFidelity: 'ai_draft',
      name: 'Generic CC Synth',
      shortName: 'Generic CC',
      badge: '1-Part · CC Only (S0)',
      multitimbral: false,
      parts: [1],
      layers: [],
      oneWay: true,
      hasHardwareMap: false,
      hardwareMapId: null,
      filterType: 'Standard MIDI CC Filter',
      oscSlug: 'generic_cc',
      dawName: 'Generic CC',
      hwGhostIndex: -1,
      hwGhostValue: -1,
      storage: {
        tier: 'none',
        verification: 'official_beta',
        preserve_unknown_bytes: true,
        supports_fast_name_scan: false,
        requires_memory_protect_off: false,
        name_max_len: 16,
        banks: []
      },
      note: 'Clean-room S0 starter profile for CC-only hardware synthesizers (software library & real-time CC control).',
      controls: [
        { index: 0, wireIndex: 0, wireParamId: 'filter.cutoff',    key: 'filter.cutoff',    defaultLabel: 'Filter Cutoff',    addr: 'CC 74', cc: 74, role: 'tone',    modAmt: 24, min: 0, max: 127, defaultValue: 64,  valueType: 'int' },
        { index: 1, wireIndex: 1, wireParamId: 'filter.resonance', key: 'filter.resonance', defaultLabel: 'Filter Resonance', addr: 'CC 71', cc: 71, role: 'tone',    modAmt: 0,  min: 0, max: 127, defaultValue: 0,   valueType: 'int' },
        { index: 2, wireIndex: 2, wireParamId: 'amp.attack',       key: 'amp.attack',       defaultLabel: 'Amp Attack',       addr: 'CC 73', cc: 73, role: 'mod',     modAmt: 0,  min: 0, max: 127, defaultValue: 0,   valueType: 'int' },
        { index: 3, wireIndex: 3, wireParamId: 'amp.decay',        key: 'amp.decay',        defaultLabel: 'Amp Decay',        addr: 'CC 75', cc: 75, role: 'mod',     modAmt: 0,  min: 0, max: 127, defaultValue: 40,  valueType: 'int' },
        { index: 4, wireIndex: 4, wireParamId: 'amp.release',      key: 'amp.release',      defaultLabel: 'Amp Release',      addr: 'CC 72', cc: 72, role: 'mod',     modAmt: 0,  min: 0, max: 127, defaultValue: 32,  valueType: 'int' },
        { index: 5, wireIndex: 5, wireParamId: 'ctrl.mod_wheel',   key: 'ctrl.mod_wheel',   defaultLabel: 'Mod Wheel',        addr: 'CC 01', cc: 1,  role: 'mod',     modAmt: 30, min: 0, max: 127, defaultValue: 0,   valueType: 'int' },
        { index: 6, wireIndex: 6, wireParamId: 'ctrl.volume',      key: 'ctrl.volume',      defaultLabel: 'Channel Volume',   addr: 'CC 07', cc: 7,  role: 'space',   modAmt: 0,  min: 0, max: 127, defaultValue: 100, valueType: 'int' },
        { index: 7, wireIndex: 7, wireParamId: 'ctrl.pan',         key: 'ctrl.pan',         defaultLabel: 'Channel Pan',      addr: 'CC 10', cc: 10, role: 'space',   modAmt: 0,  min: 0, max: 127, defaultValue: 64,  valueType: 'int' }
      ],
      patches: [
        {
          id: 'gen-init-lead',
          name: 'Init CC Lead',
          bank: 'Software · 001',
          tags: ['Lead', 'Clean'],
          values: [84, 24, 4, 44, 28, 0, 104, 64],
          labels: {}
        },
        {
          id: 'gen-soft-pad',
          name: 'Warm CC Pad',
          bank: 'Software · 002',
          tags: ['Pad', 'Warm'],
          values: [56, 18, 52, 74, 78, 22, 98, 64],
          labels: {}
        }
      ],
      modRoutes: [
        { src: 'Mod Wheel', dst: 'Filter Cutoff', amt: '+30%' }
      ]
    }
  };

  SM.PANELS = {
    xl7: {"schema":"synthmod.panel/v1","id":"official.emu_xl7.hardware","profile_id":"emu.xl7_command_station","name":"E-MU XL-7 Command Station Hardware Map","description":"Physical 4x4 Quick Edit knob matrix (A-P) paired with the tabbed Vector OLED (Z-Plane Filter, Envelope, PatchCords, Deep Layer 1) and 16-channel track strip.","author":"PatchScreen Team","verification":{"panel_fidelity":"visual_verified","notes":"Matches XL-7 physical 4x4 Quick Edit knob bank (A-P) and OLED inspector pages against profiles/emu_xl7.synth.yaml."},"chassis":{"columns":12,"default_skin":"hardware","show_part_strip":true,"part_strip_mode":"tracks"},"sections":[{"id":"quick_edit_matrix","title":"QUICK EDIT KNOBS (A - P)","type":"section","col":1,"row":1,"colSpan":6,"rowSpan":1,"accent":"tone","grid":{"cols":4,"rows":4},"controls":[{"type":"knob","style":"skirted","size":"md","col":1,"row":1,"param":"quick_edit.knob_a","label":"A · CUTOFF","subLabel":"CC 74","role":"tone"},{"type":"knob","style":"skirted","size":"md","col":2,"row":1,"param":"quick_edit.knob_b","label":"B · RESO","subLabel":"CC 71","role":"tone"},{"type":"knob","style":"skirted","size":"md","col":3,"row":1,"param":"quick_edit.knob_c","label":"C · CTRL","subLabel":"CC 25","role":"mod"},{"type":"knob","style":"skirted","size":"md","col":4,"row":1,"param":"quick_edit.knob_d","label":"D · CTRL","subLabel":"CC 26","role":"mod"},{"type":"knob","style":"skirted","size":"md","col":1,"row":2,"param":"quick_edit.knob_e","label":"E · ATTACK","subLabel":"CC 73","role":"mod"},{"type":"knob","style":"skirted","size":"md","col":2,"row":2,"param":"quick_edit.knob_f","label":"F · DECAY","subLabel":"CC 75","role":"mod"},{"type":"knob","style":"skirted","size":"md","col":3,"row":2,"param":"quick_edit.knob_g","label":"G · CTRL","subLabel":"CC 85","role":"mod"},{"type":"knob","style":"skirted","size":"md","col":4,"row":2,"param":"quick_edit.knob_h","label":"H · RELEASE","subLabel":"CC 72","role":"mod"},{"type":"knob","style":"skirted","size":"md","col":1,"row":3,"param":"quick_edit.knob_i","label":"I · CTRL","subLabel":"CC 78","role":"space"},{"type":"knob","style":"skirted","size":"md","col":2,"row":3,"param":"quick_edit.knob_j","label":"J · CTRL","subLabel":"CC 77","role":"space"},{"type":"knob","style":"skirted","size":"md","col":3,"row":3,"param":"quick_edit.knob_k","label":"K · CTRL","subLabel":"CC 27","role":"space"},{"type":"knob","style":"skirted","size":"md","col":4,"row":3,"param":"quick_edit.knob_l","label":"L · CTRL","subLabel":"CC 28","role":"space"},{"type":"knob","style":"skirted","size":"md","col":1,"row":4,"param":"quick_edit.knob_m","label":"M · MOD","subLabel":"CC 1","role":"neutral"},{"type":"knob","style":"skirted","size":"md","col":2,"row":4,"param":"quick_edit.knob_n","label":"N · CTRL","subLabel":"CC 3","role":"neutral"},{"type":"knob","style":"skirted","size":"md","col":3,"row":4,"param":"quick_edit.knob_o","label":"O · CTRL","subLabel":"CC 82","role":"neutral"},{"type":"knob","style":"skirted","size":"md","col":4,"row":4,"param":"quick_edit.knob_p","label":"P · CTRL","subLabel":"CC 83","role":"neutral"}]},{"id":"oled_inspector","title":"VECTOR OLED / DEEP EDIT","type":"tab_group","col":7,"row":1,"colSpan":6,"rowSpan":1,"accent":"neutral","tabs":[{"id":"zplane_filter","label":"Z-Plane Filter","sections":[{"id":"xl7_zplane_sec","title":"Z-PLANE FILTER (LAYERS 1-4)","colSpan":12,"grid":{"cols":4,"rows":3},"controls":[{"type":"display","style":"curve_filter","col":1,"row":1,"colSpan":4,"title":"Z-PLANE RESPONSE","params":{"cutoff":"layer1.filter.cutoff","resonance":"layer1.filter.resonance","type":"layer1.filter.type"}},{"type":"knob","style":"skirted","size":"lg","col":1,"row":2,"param":"layer1.filter.cutoff","label":"L1 CUTOFF","role":"tone"},{"type":"knob","style":"skirted","size":"md","col":2,"row":2,"param":"layer1.filter.resonance","label":"L1 RESO Q","role":"tone"},{"type":"selector","style":"rotary_detent","col":3,"row":2,"param":"layer1.filter.type","label":"TYPE (0-50)","role":"tone"},{"type":"selector","style":"segmented","col":4,"row":2,"param":"edit.layer_select","label":"LAYER","options":["ALL","L1","L2","L3","L4"],"role":"neutral"},{"type":"knob","style":"miniknob","size":"sm","col":1,"row":3,"param":"layer2.filter.cutoff","label":"L2 CUT","role":"tone"},{"type":"knob","style":"miniknob","size":"sm","col":2,"row":3,"param":"layer2.filter.resonance","label":"L2 RESO","role":"tone"},{"type":"knob","style":"miniknob","size":"sm","col":3,"row":3,"param":"layer3.filter.cutoff","label":"L3 CUT","role":"tone"},{"type":"knob","style":"miniknob","size":"sm","col":4,"row":3,"param":"layer4.filter.cutoff","label":"L4 CUT","role":"tone"}]}]},{"id":"envelope","label":"Envelope","sections":[{"id":"xl7_env_sec","title":"LAYER 1 VOL & FILTER ENVELOPES","colSpan":12,"grid":{"cols":4,"rows":3},"controls":[{"type":"display","style":"curve_env","col":1,"row":1,"colSpan":4,"title":"VOL ENV 1 SHAPE","params":{"attack":"layer1.vol_env.atk1_rate","decay":"layer1.vol_env.dcy1_rate","sustain":"layer1.vol_env.dcy1_level","release":"layer1.vol_env.rls1_rate"}},{"type":"fader","style":"vertical","capStyle":"led_slit","col":1,"row":2,"param":"layer1.vol_env.atk1_rate","label":"ATK1","unit":"","role":"mod"},{"type":"fader","style":"vertical","capStyle":"led_slit","col":2,"row":2,"param":"layer1.vol_env.dcy1_rate","label":"DCY1","unit":"","role":"mod"},{"type":"fader","style":"vertical","capStyle":"led_slit","col":3,"row":2,"param":"layer1.vol_env.dcy1_level","label":"SUS1","unit":"%","role":"mod"},{"type":"fader","style":"vertical","capStyle":"led_slit","col":4,"row":2,"param":"layer1.vol_env.rls1_rate","label":"RLS1","unit":"","role":"mod"},{"type":"knob","style":"miniknob","size":"sm","col":1,"row":3,"param":"layer1.filter_env.atk1_rate","label":"F ATK","role":"mod"},{"type":"knob","style":"miniknob","size":"sm","col":2,"row":3,"param":"layer1.filter_env.dcy1_rate","label":"F DCY","role":"mod"},{"type":"knob","style":"miniknob","size":"sm","col":3,"row":3,"mode":"bipolar","param":"layer1.filter_env.dcy1_level","label":"F LVL","role":"mod"},{"type":"knob","style":"miniknob","size":"sm","col":4,"row":3,"param":"layer1.filter_env.rls1_rate","label":"F RLS","role":"mod"}]}]},{"id":"patchcords","label":"PatchCords","sections":[{"id":"xl7_cords_sec","title":"PRESET PATCHCORDS (LIVE MATRIX)","colSpan":12,"grid":{"cols":3,"rows":3},"controls":[{"type":"display","style":"mod_matrix","col":1,"row":1,"colSpan":3,"title":"ACTIVE PATCHCORDS","params":{"routes":"meta.mod_routes"}},{"type":"knob","style":"miniknob","size":"sm","mode":"stepped","col":1,"row":2,"param":"preset.cord1.source","label":"C1 SRC","role":"mod"},{"type":"knob","style":"miniknob","size":"sm","mode":"stepped","col":2,"row":2,"param":"preset.cord1.dest","label":"C1 DST","role":"mod"},{"type":"knob","style":"pointer","size":"sm","mode":"bipolar","col":3,"row":2,"param":"preset.cord1.amount","label":"C1 AMT","unit":"%","role":"mod"},{"type":"knob","style":"miniknob","size":"sm","mode":"stepped","col":1,"row":3,"param":"preset.cord2.source","label":"C2 SRC","role":"mod"},{"type":"knob","style":"miniknob","size":"sm","mode":"stepped","col":2,"row":3,"param":"preset.cord2.dest","label":"C2 DST","role":"mod"},{"type":"knob","style":"pointer","size":"sm","mode":"bipolar","col":3,"row":3,"param":"preset.cord2.amount","label":"C2 AMT","unit":"%","role":"mod"}]}]},{"id":"deep_layer1","label":"Deep Layer 1","sections":[{"id":"xl7_layer1_sec","title":"LAYER 1 OSC / AMP / LFO 1 / ARP","colSpan":12,"grid":{"cols":4,"rows":3},"controls":[{"type":"knob","style":"encoder","size":"md","col":1,"row":1,"param":"layer1.osc.instrument","label":"INSTRUMENT","role":"neutral"},{"type":"knob","style":"skirted","size":"md","col":2,"row":1,"mode":"bipolar","param":"layer1.amp.volume","label":"VOLUME","unit":"dB","role":"neutral"},{"type":"knob","style":"pointer","size":"md","col":3,"row":1,"mode":"bipolar","param":"layer1.amp.pan","label":"PAN","role":"space"},{"type":"selector","style":"segmented","col":4,"row":1,"param":"layer1.amp.submix","label":"SUBMIX","options":["MAIN","SUB1","SUB2"],"role":"space"},{"type":"knob","style":"miniknob","size":"sm","col":1,"row":2,"mode":"bipolar","param":"layer1.osc.coarse_tune","label":"COARSE","unit":"st","role":"tone"},{"type":"knob","style":"miniknob","size":"sm","col":2,"row":2,"mode":"bipolar","param":"layer1.osc.fine_tune","label":"FINE","role":"tone"},{"type":"knob","style":"miniknob","size":"sm","col":3,"row":2,"mode":"stepped","param":"layer1.lfo1.shape","label":"LFO1 SHP","role":"mod"},{"type":"knob","style":"miniknob","size":"sm","col":4,"row":2,"mode":"bipolar","param":"layer1.lfo1.rate","label":"LFO1 RATE","role":"mod"},{"type":"toggle","style":"bat_vertical","positions":2,"col":1,"row":3,"param":"layer1.lfo1.sync","label":"LFO SYNC","positionLabels":["FREE","SYNC"],"role":"mod"},{"type":"knob","style":"miniknob","size":"sm","col":2,"row":3,"mode":"bipolar","param":"layer1.lfo1.delay","label":"LFO DLY","role":"mod"},{"type":"knob","style":"miniknob","size":"sm","col":3,"row":3,"param":"layer1.osc.glide_rate","label":"GLIDE","role":"tone"},{"type":"button","style":"latching","ledColor":"amber","col":4,"row":3,"param":"arp.status","label":"ARP","activeValue":1,"inactiveValue":0,"role":"neutral"}]}]}]}]},
    ms2000: {"schema":"synthmod.panel/v1","id":"official.korg_ms2000.hardware","profile_id":"korg.ms2000","name":"Korg MS2000 Hardware Map","description":"Faithful rack-grid replica of the Korg MS2000 front panel (LCD Display, Osc 1/2, Mixer, Filter, EG 1/2, LFO 1/2, FX, Virtual Patch & 16-Step Mod Seq).","author":"PatchScreen Team","verification":{"panel_fidelity":"visual_verified","notes":"Control grouping follows the public Korg MS2000 block layout; parameters without fixed factory-default CCs remain draft/NRPN in profiles/korg_ms2000.synth.yaml."},"chassis":{"columns":12,"default_skin":"hardware","show_part_strip":false},"sections":[{"id":"display_master","title":"PROGRAM / DISPLAY","type":"section","col":1,"row":1,"colSpan":4,"accent":"neutral","grid":{"cols":4,"rows":2},"controls":[{"type":"display","style":"lcd_2line","col":1,"row":1,"colSpan":3,"title":"PROGRAM","lines":2,"params":{"line1":"meta.patch_name","line2":"meta.active_param_readout"}},{"type":"knob","style":"pointer","size":"md","col":4,"row":1,"param":"global.volume","label":"VOLUME","role":"neutral"},{"type":"toggle","style":"bat_vertical","positions":2,"col":1,"row":2,"param":"global.voice_mode","label":"VOICE","positionLabels":["POLY","MONO"]},{"type":"button","style":"latching","ledColor":"amber","col":2,"row":2,"param":"arp.enabled","label":"ARP","activeValue":1,"inactiveValue":0},{"type":"knob","style":"miniknob","size":"sm","col":3,"row":2,"param":"arp.tempo","label":"TEMPO","unit":"BPM"},{"type":"button","style":"latching","ledColor":"red","col":4,"row":2,"param":"global.portamento_on","label":"PORTA","activeValue":1,"inactiveValue":0}]},{"id":"osc1","title":"OSC 1","type":"section","col":5,"row":1,"colSpan":4,"accent":"tone","grid":{"cols":4,"rows":2},"controls":[{"type":"selector","style":"led_cycle","col":1,"row":1,"rowSpan":2,"param":"timbre1.osc1.wave","label":"WAVE","iconSet":["wave_saw","wave_sqr","wave_tri","wave_sin","wave_vox","wave_dwgs","wave_noise","wave_ext"]},{"type":"knob","style":"pointer","size":"md","col":2,"row":1,"param":"timbre1.osc1.control1","label":"CTRL 1","role":"tone"},{"type":"knob","style":"pointer","size":"md","col":3,"row":1,"param":"timbre1.osc1.control2","label":"CTRL 2","role":"tone"},{"type":"selector","style":"segmented","col":4,"row":1,"param":"timbre1.osc1.mod_type","label":"MOD","options":["OFF","RING","SYNC","R+S"]},{"type":"knob","style":"miniknob","size":"sm","col":2,"row":2,"mode":"bipolar","param":"timbre1.osc1.pitch_mod","label":"PITCH MOD","role":"mod"},{"type":"silkscreen_label","style":"plain","col":3,"row":2,"colSpan":2,"text":"OSC 1 -> MIX -> FILTER -> AMP","muted":true}]},{"id":"osc2_mixer","title":"OSC 2 & MIXER","type":"section","col":9,"row":1,"colSpan":4,"accent":"tone","grid":{"cols":4,"rows":2},"controls":[{"type":"selector","style":"led_cycle","col":1,"row":1,"rowSpan":2,"param":"timbre1.osc2.wave","label":"WAVE","iconSet":["wave_saw","wave_sqr","wave_tri"]},{"type":"knob","style":"pointer","size":"md","col":2,"row":1,"mode":"bipolar","param":"timbre1.osc2.semitone","label":"SEMI","unit":"st","role":"tone"},{"type":"knob","style":"pointer","size":"md","col":3,"row":1,"mode":"bipolar","param":"timbre1.osc2.tune","label":"TUNE","role":"tone"},{"type":"fader","style":"compact_bank","orientation":"vertical","col":4,"row":1,"rowSpan":2,"param":"timbre1.mixer.osc2_level","label":"OSC2 LVL","role":"tone"},{"type":"fader","style":"compact_bank","orientation":"vertical","col":2,"row":2,"param":"timbre1.mixer.osc1_level","label":"OSC1 LVL","role":"tone"},{"type":"fader","style":"compact_bank","orientation":"vertical","col":3,"row":2,"param":"timbre1.mixer.noise_level","label":"NOISE","role":"tone"}]},{"id":"filter","title":"FILTER & DRIVE","type":"section","col":1,"row":2,"colSpan":4,"accent":"tone","grid":{"cols":4,"rows":2},"controls":[{"type":"display","style":"curve_filter","col":1,"row":1,"colSpan":2,"title":"FILTER RESPONSE","params":{"cutoff":"timbre1.filter.cutoff","resonance":"timbre1.filter.resonance","type":"timbre1.filter.type"}},{"type":"selector","style":"led_cycle","col":3,"row":1,"param":"timbre1.filter.type","label":"TYPE","iconSet":["flt_lpf24","flt_lpf12","flt_bpf","flt_hpf"]},{"type":"knob","style":"pointer","size":"lg","col":4,"row":1,"param":"timbre1.filter.cutoff","label":"CUTOFF","role":"tone"},{"type":"knob","style":"pointer","size":"md","col":1,"row":2,"param":"timbre1.filter.resonance","label":"RESO","role":"tone"},{"type":"knob","style":"pointer","size":"md","col":2,"row":2,"mode":"bipolar","param":"timbre1.filter.eg1_int","label":"EG1 INT","role":"mod"},{"type":"knob","style":"miniknob","size":"sm","col":3,"row":2,"mode":"bipolar","param":"timbre1.filter.kbd_track","label":"KBD TRK","role":"mod"},{"type":"button","style":"latching","ledColor":"red","col":4,"row":2,"param":"timbre1.amp.distortion","label":"DIST","activeValue":1,"inactiveValue":0,"role":"space"}]},{"id":"envelopes","title":"EG 1 (FILTER)","type":"section","col":5,"row":2,"colSpan":5,"accent":"mod","grid":{"cols":5,"rows":2},"controls":[{"type":"display","style":"curve_env","col":1,"row":1,"colSpan":5,"title":"FILTER ENVELOPE (EG 1)","params":{"attack":"timbre1.eg1.attack","decay":"timbre1.eg1.decay","sustain":"timbre1.eg1.sustain","release":"timbre1.eg1.release"}},{"type":"fader","style":"vertical","capStyle":"led_slit","col":1,"row":2,"param":"timbre1.eg1.attack","label":"ATK","role":"mod"},{"type":"fader","style":"vertical","capStyle":"led_slit","col":2,"row":2,"param":"timbre1.eg1.decay","label":"DEC","role":"mod"},{"type":"fader","style":"vertical","capStyle":"led_slit","col":3,"row":2,"param":"timbre1.eg1.sustain","label":"SUS","role":"mod"},{"type":"fader","style":"vertical","capStyle":"led_slit","col":4,"row":2,"param":"timbre1.eg1.release","label":"REL","role":"mod"},{"type":"toggle","style":"slide_switch","positions":2,"col":5,"row":2,"param":"timbre1.eg1.reset","label":"RESET","positionLabels":["LEG","RST"],"role":"mod"}]},{"id":"lfos","title":"LFO 1 / LFO 2","type":"section","col":10,"row":2,"colSpan":3,"accent":"mod","grid":{"cols":3,"rows":2},"controls":[{"type":"selector","style":"rotary_detent","col":1,"row":1,"param":"timbre1.lfo1.wave","label":"LFO1","iconSet":["wave_saw","wave_sqr","wave_tri","wave_sh"]},{"type":"knob","style":"pointer","size":"md","col":2,"row":1,"param":"timbre1.lfo1.freq","label":"FREQ","role":"mod"},{"type":"toggle","style":"bat_vertical","positions":2,"col":3,"row":1,"param":"timbre1.lfo1.tempo_sync","label":"SYNC","positionLabels":["FREE","BPM"],"role":"mod"},{"type":"selector","style":"rotary_detent","col":1,"row":2,"param":"timbre1.lfo2.wave","label":"LFO2","iconSet":["wave_saw","wave_sqr","wave_tri","wave_sh"]},{"type":"knob","style":"pointer","size":"md","col":2,"row":2,"param":"timbre1.lfo2.freq","label":"FREQ","role":"mod"},{"type":"toggle","style":"bat_vertical","positions":2,"col":3,"row":2,"param":"timbre1.lfo2.tempo_sync","label":"SYNC","positionLabels":["FREE","BPM"],"role":"mod"}]},{"id":"deep_tabs","title":"AMP EG 2 / EFFECTS / VIRTUAL PATCH / MOD SEQ","type":"tab_group","col":1,"row":3,"colSpan":12,"accent":"space","tabs":[{"id":"amp_eg2","label":"Amp & EG 2","sections":[{"id":"amp_sec","title":"AMP & PORTAMENTO","col":1,"row":1,"colSpan":4,"grid":{"cols":4,"rows":1},"controls":[{"type":"knob","style":"pointer","size":"md","col":1,"row":1,"param":"timbre1.amp.level","label":"LEVEL","role":"neutral"},{"type":"knob","style":"pointer","size":"md","col":2,"row":1,"mode":"bipolar","param":"global.pan","label":"PAN","role":"space"},{"type":"knob","style":"miniknob","size":"sm","col":3,"row":1,"param":"global.portamento_time","label":"PORTA","role":"tone"},{"type":"toggle","style":"slide_switch","positions":2,"col":4,"row":1,"param":"timbre1.amp.eg_mode","label":"MODE","positionLabels":["EG2","GATE"]}]},{"id":"eg2_sec","title":"EG 2 (AMP ENVELOPE)","col":5,"row":1,"colSpan":8,"grid":{"cols":5,"rows":2},"controls":[{"type":"display","style":"curve_env","col":1,"row":1,"colSpan":5,"title":"AMP ENVELOPE (EG 2)","params":{"attack":"timbre1.eg2.attack","decay":"timbre1.eg2.decay","sustain":"timbre1.eg2.sustain","release":"timbre1.eg2.release"}},{"type":"fader","style":"vertical","col":1,"row":2,"param":"timbre1.eg2.attack","label":"ATK","role":"mod"},{"type":"fader","style":"vertical","col":2,"row":2,"param":"timbre1.eg2.decay","label":"DEC","role":"mod"},{"type":"fader","style":"vertical","col":3,"row":2,"param":"timbre1.eg2.sustain","label":"SUS","role":"mod"},{"type":"fader","style":"vertical","col":4,"row":2,"param":"timbre1.eg2.release","label":"REL","role":"mod"},{"type":"toggle","style":"slide_switch","positions":2,"col":5,"row":2,"param":"timbre1.eg2.reset","label":"RESET","positionLabels":["LEG","RST"]}]}]},{"id":"effects","label":"Effects","sections":[{"id":"fx_mod","title":"MOD FX (CHORUS / FLANGER / ENSEMBLE)","col":1,"row":1,"colSpan":4,"grid":{"cols":3,"rows":1},"controls":[{"type":"selector","style":"segmented","col":1,"row":1,"param":"fx.mod.type","label":"TYPE"},{"type":"knob","style":"pointer","col":2,"row":1,"param":"fx.mod.speed","label":"SPEED","role":"space"},{"type":"knob","style":"pointer","col":3,"row":1,"param":"fx.mod.depth","label":"DEPTH","role":"space"}]},{"id":"fx_delay","title":"DELAY","col":5,"row":1,"colSpan":4,"grid":{"cols":3,"rows":1},"controls":[{"type":"selector","style":"segmented","col":1,"row":1,"param":"fx.delay.type","label":"TYPE"},{"type":"knob","style":"pointer","col":2,"row":1,"param":"fx.delay.time","label":"TIME","role":"space"},{"type":"knob","style":"pointer","col":3,"row":1,"param":"fx.delay.depth","label":"DEPTH","role":"space"}]},{"id":"fx_eq","title":"EQ","col":9,"row":1,"colSpan":4,"grid":{"cols":2,"rows":1},"controls":[{"type":"knob","style":"miniknob","mode":"bipolar","col":1,"row":1,"param":"fx.eq.low","label":"LOW","unit":"dB","role":"neutral"},{"type":"knob","style":"miniknob","mode":"bipolar","col":2,"row":1,"param":"fx.eq.high","label":"HIGH","unit":"dB","role":"neutral"}]}]},{"id":"virtual_patch","label":"Virtual Patch (1-4)","sections":[{"id":"vp_matrix","title":"VIRTUAL PATCH CORDS","col":1,"row":1,"colSpan":12,"grid":{"cols":6,"rows":3},"controls":[{"type":"display","style":"mod_matrix","col":1,"row":1,"colSpan":6,"title":"ACTIVE ROUTES","params":{"routes":"meta.mod_routes"}},{"type":"selector","style":"segmented","col":1,"row":2,"param":"timbre1.vp1.source","label":"VP1 SRC"},{"type":"selector","style":"segmented","col":2,"row":2,"param":"timbre1.vp1.dest","label":"VP1 DST"},{"type":"knob","style":"pointer","mode":"bipolar","col":3,"row":2,"param":"timbre1.vp1.intensity","label":"VP1 INT","role":"mod"},{"type":"selector","style":"segmented","col":4,"row":2,"param":"timbre1.vp2.source","label":"VP2 SRC"},{"type":"selector","style":"segmented","col":5,"row":2,"param":"timbre1.vp2.dest","label":"VP2 DST"},{"type":"knob","style":"pointer","mode":"bipolar","col":6,"row":2,"param":"timbre1.vp2.intensity","label":"VP2 INT","role":"mod"},{"type":"selector","style":"segmented","col":1,"row":3,"param":"timbre1.vp3.source","label":"VP3 SRC"},{"type":"selector","style":"segmented","col":2,"row":3,"param":"timbre1.vp3.dest","label":"VP3 DST"},{"type":"knob","style":"pointer","mode":"bipolar","col":3,"row":3,"param":"timbre1.vp3.intensity","label":"VP3 INT","role":"mod"},{"type":"selector","style":"segmented","col":4,"row":3,"param":"timbre1.vp4.source","label":"VP4 SRC"},{"type":"selector","style":"segmented","col":5,"row":3,"param":"timbre1.vp4.dest","label":"VP4 DST"},{"type":"knob","style":"pointer","mode":"bipolar","col":6,"row":3,"param":"timbre1.vp4.intensity","label":"VP4 INT","role":"mod"}]}]},{"id":"mod_seq","label":"Mod Seq (16-Step)","sections":[{"id":"step_keys","title":"STEP ENABLE (1-16)","col":1,"row":1,"colSpan":12,"grid":{"cols":16,"rows":2},"controls":[{"type":"button","style":"latching","ledColor":"green","col":1,"row":1,"colSpan":2,"param":"modseq.enabled","label":"SEQ ON","activeValue":1,"inactiveValue":0},{"type":"silkscreen_label","style":"plain","col":3,"row":1,"colSpan":10,"text":"16-STEP MODULATION SEQUENCER","muted":true},{"type":"selector","style":"segmented","col":13,"row":1,"colSpan":2,"param":"arp.type","label":"ARP TYPE"},{"type":"button","style":"latching","ledColor":"amber","col":15,"row":1,"colSpan":2,"param":"arp.latch","label":"LATCH","activeValue":1,"inactiveValue":0},{"type":"button","style":"step_key","ledColor":"red","col":1,"row":2,"param":"modseq.step1.on","label":"1","activeValue":1,"inactiveValue":0},{"type":"button","style":"step_key","ledColor":"red","col":2,"row":2,"param":"modseq.step2.on","label":"2","activeValue":1,"inactiveValue":0},{"type":"button","style":"step_key","ledColor":"red","col":3,"row":2,"param":"modseq.step3.on","label":"3","activeValue":1,"inactiveValue":0},{"type":"button","style":"step_key","ledColor":"red","col":4,"row":2,"param":"modseq.step4.on","label":"4","activeValue":1,"inactiveValue":0},{"type":"button","style":"step_key","ledColor":"red","col":5,"row":2,"param":"modseq.step5.on","label":"5","activeValue":1,"inactiveValue":0},{"type":"button","style":"step_key","ledColor":"red","col":6,"row":2,"param":"modseq.step6.on","label":"6","activeValue":1,"inactiveValue":0},{"type":"button","style":"step_key","ledColor":"red","col":7,"row":2,"param":"modseq.step7.on","label":"7","activeValue":1,"inactiveValue":0},{"type":"button","style":"step_key","ledColor":"red","col":8,"row":2,"param":"modseq.step8.on","label":"8","activeValue":1,"inactiveValue":0},{"type":"button","style":"step_key","ledColor":"red","col":9,"row":2,"param":"modseq.step9.on","label":"9","activeValue":1,"inactiveValue":0},{"type":"button","style":"step_key","ledColor":"red","col":10,"row":2,"param":"modseq.step10.on","label":"10","activeValue":1,"inactiveValue":0},{"type":"button","style":"step_key","ledColor":"red","col":11,"row":2,"param":"modseq.step11.on","label":"11","activeValue":1,"inactiveValue":0},{"type":"button","style":"step_key","ledColor":"red","col":12,"row":2,"param":"modseq.step12.on","label":"12","activeValue":1,"inactiveValue":0},{"type":"button","style":"step_key","ledColor":"red","col":13,"row":2,"param":"modseq.step13.on","label":"13","activeValue":1,"inactiveValue":0},{"type":"button","style":"step_key","ledColor":"red","col":14,"row":2,"param":"modseq.step14.on","label":"14","activeValue":1,"inactiveValue":0},{"type":"button","style":"step_key","ledColor":"red","col":15,"row":2,"param":"modseq.step15.on","label":"15","activeValue":1,"inactiveValue":0},{"type":"button","style":"step_key","ledColor":"red","col":16,"row":2,"param":"modseq.step16.on","label":"16","activeValue":1,"inactiveValue":0}]}]}]}]},
    p2000: {"schema":"synthmod.panel/v1","id":"official.emu_proteus2000.hardware","profile_id":"emu.proteus_2000","name":"E-MU Proteus 2000 1U Rack Hardware Map","description":"Authentic 1U rack Master/Edit backlit LCD, Data Entry dial, 3-row x 4 real-time controller bank (A-L: Row 1 A-D, Row 2 E-H, Row 3 I-L), and tabbed Z-Plane / Envelope / PatchCords / Deep Layer & FX inspector.","author":"PatchScreen Team","verification":{"panel_fidelity":"visual_verified","notes":"Models the Proteus 2000 1U rack front panel (2x24 LCD, Master/Edit/Audition navigation, 4x3 A-L Real-Time Controller matrix) plus deep 4-layer Z-Plane synthesis tabs against profiles/emu_proteus2000.synth.yaml."},"chassis":{"columns":12,"default_skin":"hardware","show_part_strip":true,"part_strip_mode":"tracks"},"sections":[{"id":"rack_master_lcd","title":"PROTEUS 2000 · 128-VOICE 32-CH RACK MASTER / EDIT","type":"section","col":1,"row":1,"colSpan":12,"rowSpan":1,"accent":"neutral","grid":{"cols":8,"rows":1},"controls":[{"type":"display","style":"lcd_2line","col":1,"row":1,"colSpan":3,"title":"PROTEUS 2000 · MULTI A/B","params":{"patch":"meta.patch_name","readout":"meta.active_param_readout"}},{"type":"knob","style":"encoder","size":"lg","col":4,"row":1,"param":"multitimbral.channel_select","label":"CHANNEL (1-32)","role":"neutral","showValue":true},{"type":"knob","style":"encoder","size":"md","col":5,"row":1,"param":"multitimbral.preset_rom_id","label":"ROM SIMM","role":"neutral","showValue":true},{"type":"button","style":"latching","ledColor":"green","col":6,"row":1,"param":"multitimbral.channel_enable","label":"CH ON","activeValue":1,"inactiveValue":0,"role":"neutral"},{"type":"button","style":"latching","ledColor":"amber","col":7,"row":1,"param":"arp.status","label":"ARP","activeValue":1,"inactiveValue":0,"role":"mod"},{"type":"led_indicator","style":"jewel","col":8,"row":1,"label":"MIDI A/B","ledColor":"green","bindStatus":"two_way"}]},{"id":"realtime_controllers","title":"REAL-TIME CONTROLLERS (ROWS 1-3 · A - L)","type":"section","col":1,"row":2,"colSpan":6,"rowSpan":1,"accent":"tone","grid":{"cols":4,"rows":3},"controls":[{"type":"knob","style":"skirted","size":"md","col":1,"row":1,"param":"quick_edit.knob_a","label":"A · CUTOFF","subLabel":"ROW 1 · 1","role":"tone"},{"type":"knob","style":"skirted","size":"md","col":2,"row":1,"param":"quick_edit.knob_b","label":"B · RESO","subLabel":"ROW 1 · 2","role":"tone"},{"type":"knob","style":"skirted","size":"md","col":3,"row":1,"param":"quick_edit.knob_c","label":"C · FILTER","subLabel":"ROW 1 · 3","role":"tone"},{"type":"knob","style":"skirted","size":"md","col":4,"row":1,"param":"quick_edit.knob_d","label":"D · TONE","subLabel":"ROW 1 · 4","role":"tone"},{"type":"knob","style":"skirted","size":"md","col":1,"row":2,"param":"quick_edit.knob_e","label":"E · ATTACK","subLabel":"ROW 2 · 1","role":"mod"},{"type":"knob","style":"skirted","size":"md","col":2,"row":2,"param":"quick_edit.knob_f","label":"F · DECAY","subLabel":"ROW 2 · 2","role":"mod"},{"type":"knob","style":"skirted","size":"md","col":3,"row":2,"param":"quick_edit.knob_g","label":"G · SUSTAIN","subLabel":"ROW 2 · 3","role":"mod"},{"type":"knob","style":"skirted","size":"md","col":4,"row":2,"param":"quick_edit.knob_h","label":"H · RELEASE","subLabel":"ROW 2 · 4","role":"mod"},{"type":"knob","style":"skirted","size":"md","col":1,"row":3,"param":"quick_edit.knob_i","label":"I · LFO / FX","subLabel":"ROW 3 · 1","role":"space"},{"type":"knob","style":"skirted","size":"md","col":2,"row":3,"param":"quick_edit.knob_j","label":"J · MOD","subLabel":"ROW 3 · 2","role":"space"},{"type":"knob","style":"skirted","size":"md","col":3,"row":3,"param":"quick_edit.knob_k","label":"K · FX A","subLabel":"ROW 3 · 3","role":"space"},{"type":"knob","style":"skirted","size":"md","col":4,"row":3,"param":"quick_edit.knob_l","label":"L · FX B","subLabel":"ROW 3 · 4","role":"space"}]},{"id":"p2k_deep_inspector","title":"DEEP SYNTHESIS / LAYER EDIT","type":"tab_group","col":7,"row":2,"colSpan":6,"rowSpan":1,"accent":"neutral","tabs":[{"id":"zplane_filter","label":"Z-Plane Filter","sections":[{"id":"p2k_zplane_sec","title":"Z-PLANE 50-MODEL MORPHING FILTER (LAYERS 1-4)","colSpan":12,"grid":{"cols":4,"rows":3},"controls":[{"type":"display","style":"curve_filter","col":1,"row":1,"colSpan":4,"title":"Z-PLANE RESPONSE","params":{"cutoff":"layer1.filter.cutoff","resonance":"layer1.filter.resonance","type":"layer1.filter.type"}},{"type":"knob","style":"skirted","size":"lg","col":1,"row":2,"param":"layer1.filter.cutoff","label":"L1 CUTOFF","role":"tone"},{"type":"knob","style":"skirted","size":"md","col":2,"row":2,"param":"layer1.filter.resonance","label":"L1 RESO Q","role":"tone"},{"type":"selector","style":"rotary_detent","col":3,"row":2,"param":"layer1.filter.type","label":"TYPE (0-50)","role":"tone"},{"type":"selector","style":"segmented","col":4,"row":2,"param":"edit.layer_select","label":"LAYER","options":["ALL","L1","L2","L3","L4"],"role":"neutral"},{"type":"knob","style":"miniknob","size":"sm","col":1,"row":3,"param":"layer2.filter.cutoff","label":"L2 CUT","role":"tone"},{"type":"knob","style":"miniknob","size":"sm","col":2,"row":3,"param":"layer2.filter.resonance","label":"L2 RESO","role":"tone"},{"type":"knob","style":"miniknob","size":"sm","col":3,"row":3,"param":"layer3.filter.cutoff","label":"L3 CUT","role":"tone"},{"type":"knob","style":"miniknob","size":"sm","col":4,"row":3,"param":"layer4.filter.cutoff","label":"L4 CUT","role":"tone"}]}]},{"id":"envelope","label":"Envelope","sections":[{"id":"p2k_env_sec","title":"LAYER 1 6-STAGE VOL & FILTER ENVELOPES","colSpan":12,"grid":{"cols":4,"rows":3},"controls":[{"type":"display","style":"curve_env","col":1,"row":1,"colSpan":4,"title":"VOL ENV 1 SHAPE","params":{"attack":"layer1.vol_env.atk1_rate","decay":"layer1.vol_env.dcy1_rate","sustain":"layer1.vol_env.dcy1_level","release":"layer1.vol_env.rls1_rate"}},{"type":"fader","style":"vertical","capStyle":"led_slit","col":1,"row":2,"param":"layer1.vol_env.atk1_rate","label":"ATK1","unit":"","role":"mod"},{"type":"fader","style":"vertical","capStyle":"led_slit","col":2,"row":2,"param":"layer1.vol_env.dcy1_rate","label":"DCY1","unit":"","role":"mod"},{"type":"fader","style":"vertical","capStyle":"led_slit","col":3,"row":2,"param":"layer1.vol_env.dcy1_level","label":"SUS1","unit":"%","role":"mod"},{"type":"fader","style":"vertical","capStyle":"led_slit","col":4,"row":2,"param":"layer1.vol_env.rls1_rate","label":"RLS1","unit":"","role":"mod"},{"type":"knob","style":"miniknob","size":"sm","col":1,"row":3,"param":"layer1.filter_env.atk1_rate","label":"F ATK","role":"mod"},{"type":"knob","style":"miniknob","size":"sm","col":2,"row":3,"param":"layer1.filter_env.dcy1_rate","label":"F DCY","role":"mod"},{"type":"knob","style":"miniknob","size":"sm","col":3,"row":3,"mode":"bipolar","param":"layer1.filter_env.dcy1_level","label":"F LVL","role":"mod"},{"type":"knob","style":"miniknob","size":"sm","col":4,"row":3,"param":"layer1.filter_env.rls1_rate","label":"F RLS","role":"mod"}]}]},{"id":"patchcords","label":"PatchCords","sections":[{"id":"p2k_cords_sec","title":"PRESET & LAYER 1 PATCHCORDS (24-CORD MATRIX)","colSpan":12,"grid":{"cols":3,"rows":4},"controls":[{"type":"display","style":"mod_matrix","col":1,"row":1,"colSpan":3,"title":"ACTIVE PATCHCORDS","params":{"routes":"meta.mod_routes"}},{"type":"knob","style":"miniknob","size":"sm","mode":"stepped","col":1,"row":2,"param":"preset.cord1.source","label":"P-C1 SRC","role":"mod"},{"type":"knob","style":"miniknob","size":"sm","mode":"stepped","col":2,"row":2,"param":"preset.cord1.dest","label":"P-C1 DST","role":"mod"},{"type":"knob","style":"pointer","size":"sm","mode":"bipolar","col":3,"row":2,"param":"preset.cord1.amount","label":"P-C1 AMT","unit":"%","role":"mod"},{"type":"knob","style":"miniknob","size":"sm","mode":"stepped","col":1,"row":3,"param":"preset.cord2.source","label":"P-C2 SRC","role":"mod"},{"type":"knob","style":"miniknob","size":"sm","mode":"stepped","col":2,"row":3,"param":"preset.cord2.dest","label":"P-C2 DST","role":"mod"},{"type":"knob","style":"pointer","size":"sm","mode":"bipolar","col":3,"row":3,"param":"preset.cord2.amount","label":"P-C2 AMT","unit":"%","role":"mod"},{"type":"knob","style":"miniknob","size":"sm","mode":"stepped","col":1,"row":4,"param":"layer1.cord1.source","label":"L1-C1 SRC","role":"mod"},{"type":"knob","style":"miniknob","size":"sm","mode":"stepped","col":2,"row":4,"param":"layer1.cord1.dest","label":"L1-C1 DST","role":"mod"},{"type":"knob","style":"pointer","size":"sm","mode":"bipolar","col":3,"row":4,"param":"layer1.cord1.amount","label":"L1-C1 AMT","unit":"%","role":"mod"}]}]},{"id":"deep_layer_fx","label":"Deep Layer & FX","sections":[{"id":"p2k_layer_fx_sec","title":"LAYER 1 OSC / AMP / LFO & DUAL 24-BIT FX","colSpan":12,"grid":{"cols":4,"rows":3},"controls":[{"type":"knob","style":"encoder","size":"md","col":1,"row":1,"param":"layer1.osc.instrument","label":"INSTRUMENT","role":"neutral"},{"type":"knob","style":"skirted","size":"md","col":2,"row":1,"mode":"bipolar","param":"layer1.amp.volume","label":"VOLUME","unit":"dB","role":"neutral"},{"type":"knob","style":"pointer","size":"md","col":3,"row":1,"mode":"bipolar","param":"layer1.amp.pan","label":"PAN","role":"space"},{"type":"selector","style":"segmented","col":4,"row":1,"param":"layer1.amp.submix","label":"OUTPUT","options":["MAIN","SUB1","SUB2","SUB3"],"role":"space"},{"type":"knob","style":"miniknob","size":"sm","col":1,"row":2,"mode":"bipolar","param":"layer1.osc.coarse_tune","label":"COARSE","unit":"st","role":"tone"},{"type":"knob","style":"miniknob","size":"sm","col":2,"row":2,"mode":"bipolar","param":"layer1.osc.fine_tune","label":"FINE","role":"tone"},{"type":"knob","style":"miniknob","size":"sm","col":3,"row":2,"mode":"stepped","param":"layer1.lfo1.shape","label":"LFO1 SHP","role":"mod"},{"type":"knob","style":"miniknob","size":"sm","col":4,"row":2,"mode":"bipolar","param":"layer1.lfo1.rate","label":"LFO1 RATE","role":"mod"},{"type":"knob","style":"miniknob","size":"sm","col":1,"row":3,"mode":"stepped","param":"fx.a.algorithm","label":"FX A ALG","role":"space"},{"type":"knob","style":"miniknob","size":"sm","col":2,"row":3,"param":"fx.a.send_main","label":"FX A SEND","unit":"%","role":"space"},{"type":"knob","style":"miniknob","size":"sm","col":3,"row":3,"mode":"stepped","param":"fx.b.algorithm","label":"FX B ALG","role":"space"},{"type":"knob","style":"miniknob","size":"sm","col":4,"row":3,"param":"fx.b.send_main","label":"FX B SEND","unit":"%","role":"space"}]}]}]}]},
    xl7_twister_companion: {"schema":"synthmod.panel/v1","id":"official.emu_xl7.twister_companion","profile_id":"emu.xl7_command_station","name":"E-MU XL-7 · Twister 4x4 Scribble-Strip Companion","description":"High-legibility 4x4 wireless scribble-strip display mirroring Pages A-D of the Midi Fighter Twister programmer map.","author":"PatchScreen Team","verification":{"panel_fidelity":"visual_verified","notes":"Pure 4x4 companion scribble-strip layout aligned cell-for-cell with controllers/twister_emu_xl7.map.yaml."},"chassis":{"columns":12,"default_skin":"vector","show_part_strip":true,"part_strip_mode":"compact"},"sections":[{"id":"scribble_header","title":"PROGRAMMER STATUS & READOUT","type":"section","col":1,"row":1,"colSpan":12,"rowSpan":1,"accent":"neutral","grid":{"cols":6,"rows":1},"controls":[{"type":"display","style":"lcd_2line","col":1,"row":1,"colSpan":4,"title":"ACTIVE PATCH / PARAMETER","params":{"patch":"meta.patch_name","readout":"meta.active_param_readout"}},{"type":"led_indicator","style":"jewel","col":5,"row":1,"label":"MIDI LINK","ledColor":"green","bindStatus":"two_way"},{"type":"led_indicator","style":"jewel","col":6,"row":1,"label":"ACTIVITY","ledColor":"amber","bindStatus":"midi_activity"}]},{"id":"twister_pages","title":"4x4 ENCODER SCRIBBLE PAGES (A - D)","type":"tab_group","col":1,"row":2,"colSpan":12,"rowSpan":1,"accent":"tone","tabs":[{"id":"page_a","label":"Page A · Quick Edit","sections":[{"id":"twister_page_a_grid","title":"PAGE A · QUICK EDIT KNOBS (A - P)","colSpan":12,"grid":{"cols":4,"rows":4},"controls":[{"type":"knob","style":"encoder","size":"lg","col":1,"row":1,"param":"quick_edit.knob_a","label":"E1 · QE A","subLabel":"CUTOFF","role":"tone","showValue":true},{"type":"knob","style":"encoder","size":"lg","col":2,"row":1,"param":"quick_edit.knob_b","label":"E2 · QE B","subLabel":"RESO","role":"tone","showValue":true},{"type":"knob","style":"encoder","size":"lg","col":3,"row":1,"param":"quick_edit.knob_c","label":"E3 · QE C","subLabel":"CTRL C","role":"mod","showValue":true},{"type":"knob","style":"encoder","size":"lg","col":4,"row":1,"param":"quick_edit.knob_d","label":"E4 · QE D","subLabel":"CTRL D","role":"mod","showValue":true},{"type":"knob","style":"encoder","size":"lg","col":1,"row":2,"param":"quick_edit.knob_e","label":"E5 · QE E","subLabel":"ATTACK","role":"mod","showValue":true},{"type":"knob","style":"encoder","size":"lg","col":2,"row":2,"param":"quick_edit.knob_f","label":"E6 · QE F","subLabel":"DECAY","role":"mod","showValue":true},{"type":"knob","style":"encoder","size":"lg","col":3,"row":2,"param":"quick_edit.knob_g","label":"E7 · QE G","subLabel":"CTRL G","role":"mod","showValue":true},{"type":"knob","style":"encoder","size":"lg","col":4,"row":2,"param":"quick_edit.knob_h","label":"E8 · QE H","subLabel":"RELEASE","role":"mod","showValue":true},{"type":"knob","style":"encoder","size":"lg","col":1,"row":3,"param":"quick_edit.knob_i","label":"E9 · QE I","subLabel":"CTRL I","role":"space","showValue":true},{"type":"knob","style":"encoder","size":"lg","col":2,"row":3,"param":"quick_edit.knob_j","label":"E10 · QE J","subLabel":"CTRL J","role":"space","showValue":true},{"type":"knob","style":"encoder","size":"lg","col":3,"row":3,"param":"quick_edit.knob_k","label":"E11 · QE K","subLabel":"CTRL K","role":"space","showValue":true},{"type":"knob","style":"encoder","size":"lg","col":4,"row":3,"param":"quick_edit.knob_l","label":"E12 · QE L","subLabel":"CTRL L","role":"space","showValue":true},{"type":"knob","style":"encoder","size":"lg","col":1,"row":4,"param":"quick_edit.knob_m","label":"E13 · QE M","subLabel":"MOD","role":"neutral","showValue":true},{"type":"knob","style":"encoder","size":"lg","col":2,"row":4,"param":"quick_edit.knob_n","label":"E14 · QE N","subLabel":"CTRL N","role":"neutral","showValue":true},{"type":"knob","style":"encoder","size":"lg","col":3,"row":4,"param":"quick_edit.knob_o","label":"E15 · QE O","subLabel":"CTRL O","role":"neutral","showValue":true},{"type":"knob","style":"encoder","size":"lg","col":4,"row":4,"param":"quick_edit.knob_p","label":"E16 · QE P","subLabel":"CTRL P","role":"neutral","showValue":true}]}]},{"id":"page_b","label":"Page B · Z-Plane","sections":[{"id":"twister_page_b_grid","title":"PAGE B · Z-PLANE FILTERS (LAYERS 1 - 4)","colSpan":12,"grid":{"cols":4,"rows":4},"controls":[{"type":"knob","style":"encoder","size":"lg","col":1,"row":1,"param":"layer1.filter.cutoff","label":"E1 · L1 CUT","role":"tone","showValue":true},{"type":"knob","style":"encoder","size":"lg","col":2,"row":1,"param":"layer1.filter.resonance","label":"E2 · L1 RESO","role":"tone","showValue":true},{"type":"knob","style":"encoder","size":"lg","mode":"stepped","col":3,"row":1,"param":"layer1.filter.type","label":"E3 · L1 TYPE","role":"tone","showValue":true},{"type":"knob","style":"encoder","size":"lg","mode":"stepped","col":4,"row":1,"param":"edit.layer_select","label":"E4 · LAYER","role":"neutral","showValue":true},{"type":"knob","style":"encoder","size":"lg","col":1,"row":2,"param":"layer2.filter.cutoff","label":"E5 · L2 CUT","role":"tone","showValue":true},{"type":"knob","style":"encoder","size":"lg","col":2,"row":2,"param":"layer2.filter.resonance","label":"E6 · L2 RESO","role":"tone","showValue":true},{"type":"knob","style":"encoder","size":"lg","mode":"stepped","col":3,"row":2,"param":"layer2.filter.type","label":"E7 · L2 TYPE","role":"tone","showValue":true},{"type":"knob","style":"encoder","size":"lg","mode":"bipolar","col":4,"row":2,"param":"layer1.amp.volume","label":"E8 · L1 VOL","unit":"dB","role":"neutral","showValue":true},{"type":"knob","style":"encoder","size":"lg","col":1,"row":3,"param":"layer3.filter.cutoff","label":"E9 · L3 CUT","role":"tone","showValue":true},{"type":"knob","style":"encoder","size":"lg","col":2,"row":3,"param":"layer3.filter.resonance","label":"E10 · L3 RESO","role":"tone","showValue":true},{"type":"knob","style":"encoder","size":"lg","mode":"stepped","col":3,"row":3,"param":"layer3.filter.type","label":"E11 · L3 TYPE","role":"tone","showValue":true},{"type":"knob","style":"encoder","size":"lg","mode":"bipolar","col":4,"row":3,"param":"layer1.amp.pan","label":"E12 · L1 PAN","role":"space","showValue":true},{"type":"knob","style":"encoder","size":"lg","col":1,"row":4,"param":"layer4.filter.cutoff","label":"E13 · L4 CUT","role":"tone","showValue":true},{"type":"knob","style":"encoder","size":"lg","col":2,"row":4,"param":"layer4.filter.resonance","label":"E14 · L4 RESO","role":"tone","showValue":true},{"type":"knob","style":"encoder","size":"lg","mode":"stepped","col":3,"row":4,"param":"layer4.filter.type","label":"E15 · L4 TYPE","role":"tone","showValue":true},{"type":"knob","style":"encoder","size":"lg","col":4,"row":4,"param":"layer1.osc.instrument","label":"E16 · L1 WAVE","role":"tone","showValue":true}]}]},{"id":"page_c","label":"Page C · Env & LFO","sections":[{"id":"twister_page_c_grid","title":"PAGE C · LAYER 1 ENVELOPES & LFOS","colSpan":12,"grid":{"cols":4,"rows":4},"controls":[{"type":"knob","style":"encoder","size":"lg","col":1,"row":1,"param":"layer1.vol_env.atk1_rate","label":"E1 · V ATK","role":"mod","showValue":true},{"type":"knob","style":"encoder","size":"lg","col":2,"row":1,"param":"layer1.vol_env.dcy1_rate","label":"E2 · V DCY","role":"mod","showValue":true},{"type":"knob","style":"encoder","size":"lg","col":3,"row":1,"param":"layer1.vol_env.dcy1_level","label":"E3 · V SUS","unit":"%","role":"mod","showValue":true},{"type":"knob","style":"encoder","size":"lg","col":4,"row":1,"param":"layer1.vol_env.rls1_rate","label":"E4 · V RLS","role":"mod","showValue":true},{"type":"knob","style":"encoder","size":"lg","col":1,"row":2,"param":"layer1.filter_env.atk1_rate","label":"E5 · F ATK","role":"mod","showValue":true},{"type":"knob","style":"encoder","size":"lg","col":2,"row":2,"param":"layer1.filter_env.dcy1_rate","label":"E6 · F DCY","role":"mod","showValue":true},{"type":"knob","style":"encoder","size":"lg","mode":"bipolar","col":3,"row":2,"param":"layer1.filter_env.dcy1_level","label":"E7 · F LVL","role":"mod","showValue":true},{"type":"knob","style":"encoder","size":"lg","col":4,"row":2,"param":"layer1.filter_env.rls1_rate","label":"E8 · F RLS","role":"mod","showValue":true},{"type":"knob","style":"encoder","size":"lg","mode":"stepped","col":1,"row":3,"param":"layer1.lfo1.shape","label":"E9 · LFO1 SHP","role":"mod","showValue":true},{"type":"knob","style":"encoder","size":"lg","mode":"bipolar","col":2,"row":3,"param":"layer1.lfo1.rate","label":"E10 · LFO1 RAT","role":"mod","showValue":true},{"type":"knob","style":"encoder","size":"lg","mode":"bipolar","col":3,"row":3,"param":"layer1.lfo1.delay","label":"E11 · LFO1 DLY","role":"mod","showValue":true},{"type":"knob","style":"encoder","size":"lg","mode":"stepped","col":4,"row":3,"param":"layer1.lfo1.sync","label":"E12 · LFO1 SYN","role":"mod","showValue":true},{"type":"knob","style":"encoder","size":"lg","mode":"stepped","col":1,"row":4,"param":"layer1.lfo2.shape","label":"E13 · LFO2 SHP","role":"mod","showValue":true},{"type":"knob","style":"encoder","size":"lg","mode":"bipolar","col":2,"row":4,"param":"layer1.lfo2.rate","label":"E14 · LFO2 RAT","role":"mod","showValue":true},{"type":"knob","style":"encoder","size":"lg","mode":"bipolar","col":3,"row":4,"param":"layer1.lfo2.delay","label":"E15 · LFO2 DLY","role":"mod","showValue":true},{"type":"knob","style":"encoder","size":"lg","mode":"stepped","col":4,"row":4,"param":"layer1.lfo2.sync","label":"E16 · LFO2 SYN","role":"mod","showValue":true}]}]},{"id":"page_d","label":"Page D · Cords & FX","sections":[{"id":"twister_page_d_grid","title":"PAGE D · PATCHCORDS, ARPEGGIATOR & MASTER FX","colSpan":12,"grid":{"cols":4,"rows":4},"controls":[{"type":"knob","style":"encoder","size":"lg","mode":"stepped","col":1,"row":1,"param":"preset.cord1.source","label":"E1 · C1 SRC","role":"mod","showValue":true},{"type":"knob","style":"encoder","size":"lg","mode":"stepped","col":2,"row":1,"param":"preset.cord1.dest","label":"E2 · C1 DST","role":"mod","showValue":true},{"type":"knob","style":"encoder","size":"lg","mode":"bipolar","col":3,"row":1,"param":"preset.cord1.amount","label":"E3 · C1 AMT","unit":"%","role":"mod","showValue":true},{"type":"knob","style":"encoder","size":"lg","mode":"stepped","col":4,"row":1,"param":"arp.status","label":"E4 · ARP ON","role":"neutral","showValue":true},{"type":"knob","style":"encoder","size":"lg","mode":"stepped","col":1,"row":2,"param":"preset.cord2.source","label":"E5 · C2 SRC","role":"mod","showValue":true},{"type":"knob","style":"encoder","size":"lg","mode":"stepped","col":2,"row":2,"param":"preset.cord2.dest","label":"E6 · C2 DST","role":"mod","showValue":true},{"type":"knob","style":"encoder","size":"lg","mode":"bipolar","col":3,"row":2,"param":"preset.cord2.amount","label":"E7 · C2 AMT","unit":"%","role":"mod","showValue":true},{"type":"knob","style":"encoder","size":"lg","mode":"stepped","col":4,"row":2,"param":"arp.mode","label":"E8 · ARP MOD","role":"neutral","showValue":true},{"type":"knob","style":"encoder","size":"lg","mode":"stepped","col":1,"row":3,"param":"fx.a.algorithm","label":"E9 · FX A","role":"space","showValue":true},{"type":"knob","style":"encoder","size":"lg","col":2,"row":3,"param":"fx.a.decay","label":"E10 · A DCY","role":"space","showValue":true},{"type":"knob","style":"encoder","size":"lg","col":3,"row":3,"param":"fx.a.hf_damp","label":"E11 · A DAMP","role":"space","showValue":true},{"type":"knob","style":"encoder","size":"lg","col":4,"row":3,"param":"fx.a.send_main","label":"E12 · A SEND","unit":"%","role":"space","showValue":true},{"type":"knob","style":"encoder","size":"lg","mode":"stepped","col":1,"row":4,"param":"fx.b.algorithm","label":"E13 · FX B","role":"space","showValue":true},{"type":"knob","style":"encoder","size":"lg","col":2,"row":4,"param":"fx.b.feedback","label":"E14 · B FDBK","role":"space","showValue":true},{"type":"knob","style":"encoder","size":"lg","mode":"bipolar","col":3,"row":4,"param":"fx.b.delay","label":"E15 · B DLY","role":"space","showValue":true},{"type":"knob","style":"encoder","size":"lg","col":4,"row":4,"param":"fx.b.send_main","label":"E16 · B SEND","unit":"%","role":"space","showValue":true}]}]}]}]}
  };

  SM.PANEL_CATALOG = {
    xl7: [SM.PANELS.xl7, SM.PANELS.xl7_twister_companion],
    p2000: [SM.PANELS.p2000],
    ms2000: [SM.PANELS.ms2000]
  };
})();

