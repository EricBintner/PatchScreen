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
    { id: 'braun', name: 'Braun Studio' },
    { id: 'swiss', name: 'Swiss Blueprint' },
    { id: 'console', name: 'Console Scribble-Strip' },
    { id: 'fluid', name: 'Fluid Play Canvas' }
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
      oscSlug: '/xl7',
      dawName: 'XL-7 Track 1',
      hwGhostIndex: 0,
      hwGhostValue: 64,
      note: 'Quick Edit A–P mirror with live pickup ghost on Knob A (sequencer half intentionally left in your DAW).',
      controls: [
        { index: 0,  key: 'cutoff',     defaultLabel: 'Cutoff',       addr: 'A · CC 74', cc: 74, role: 'tone',  modAmt: 34 },
        { index: 1,  key: 'resonance',  defaultLabel: 'Resonance',    addr: 'B · CC 71', cc: 71, role: 'tone',  modAmt: 18 },
        { index: 2,  key: 'attack',     defaultLabel: 'Attack',       addr: 'C · CC 25', cc: 25, role: 'tone',  modAmt: 0  },
        { index: 3,  key: 'decay',      defaultLabel: 'Decay',        addr: 'D · CC 26', cc: 26, role: 'tone',  modAmt: 0  },
        { index: 4,  key: 'sustain',    defaultLabel: 'Sustain',      addr: 'E · CC 73', cc: 73, role: 'tone',  modAmt: 12 },
        { index: 5,  key: 'release',    defaultLabel: 'Release',      addr: 'F · CC 75', cc: 75, role: 'tone',  modAmt: 0  },
        { index: 6,  key: 'filter_env', defaultLabel: 'Filter Env',   addr: 'G · CC 85', cc: 85, role: 'mod',   modAmt: 26 },
        { index: 7,  key: 'level',      defaultLabel: 'Level',        addr: 'H · CC 78', cc: 78, role: 'space', modAmt: 0  },
        { index: 8,  key: 'lfo_rate',   defaultLabel: 'LFO Rate',     addr: 'I · CC 77', cc: 77, role: 'mod',   modAmt: 20 },
        { index: 9,  key: 'lfo_depth',  defaultLabel: 'LFO Depth',    addr: 'J · CC 28', cc: 28, role: 'mod',   modAmt: 15 },
        { index: 10, key: 'glide',      defaultLabel: 'Glide',        addr: 'K · CC 27', cc: 27, role: 'tone',  modAmt: 0  },
        { index: 11, key: 'amp_rel',    defaultLabel: 'Amp Release',  addr: 'L · CC 72', cc: 72, role: 'space', modAmt: 0  },
        { index: 12, key: 'mod_wheel',  defaultLabel: 'Mod Wheel',    addr: 'M · CC 01', cc: 1,  role: 'mod',   modAmt: 40 },
        { index: 13, key: 'morph',      defaultLabel: 'Z-Morph',      addr: 'N · CC 03', cc: 3,  role: 'mod',   modAmt: 30 },
        { index: 14, key: 'fx_send_a',  defaultLabel: 'FX A Reverb',  addr: 'O · CC 82', cc: 82, role: 'space', modAmt: 0  },
        { index: 15, key: 'fx_send_b',  defaultLabel: 'FX B Delay',   addr: 'P · CC 83', cc: 83, role: 'space', modAmt: 0  }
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
      oscSlug: '/p2000',
      dawName: 'P2K Ch 1',
      hwGhostIndex: -1,
      hwGhostValue: -1,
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
      oscSlug: '/m1000',
      dawName: 'Matrix-1000',
      hwGhostIndex: -1,
      hwGhostValue: -1,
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
    }
  };
})();
