(function (window) {
  'use strict';

  var PatchScreen = window.PatchScreen = window.PatchScreen || {};
  var Components = PatchScreen.Components = PatchScreen.Components || {};
  var Dom = PatchScreen.Dom || {};

  function esc(val) {
    if (typeof Dom.escapeHtml === 'function') {
      return Dom.escapeHtml(val);
    }
    if (val === null || val === undefined) {
      return '';
    }
    return String(val)
      .replace(/&/g, '&amp;')
      .replace(/</g, '&lt;')
      .replace(/>/g, '&gt;')
      .replace(/"/g, '&quot;')
      .replace(/'/g, '&#39;');
  }

  function formatFreqHz(cutoff) {
    if (typeof Dom.formatHz === 'function') {
      return Dom.formatHz(cutoff);
    }
    var n = Number(cutoff);
    if (isNaN(n)) { n = 64; }
    if (n < 0) { n = 0; }
    if (n > 127) { n = 127; }
    var hz = 24 * Math.pow(750, n / 127);
    if (hz >= 1000) {
      return (Math.round(hz / 100) / 10).toFixed(1) + ' kHz';
    }
    return Math.round(hz) + ' Hz';
  }

  /* ==========================================================================
   * 1. 16x2 Backlit Character LCD
   * ========================================================================== */
  function renderLcd2LineHtml(line1, line2, opts) {
    var o = opts || {};
    var title = o.title ? String(o.title) : '';
    var maxChars = Number(o.chars || 20);
    if (isNaN(maxChars) || maxChars < 8) { maxChars = 16; }
    var l1 = String(line1 === null || line1 === undefined ? '' : line1).slice(0, maxChars);
    var l2 = String(line2 === null || line2 === undefined ? '' : line2).slice(0, maxChars);

    return '' +
      '<div class="sm-hw-lcd" role="status" aria-live="polite" aria-label="' + esc(title || 'LCD Display') + '">' +
      (title ? '<div class="sm-hw-lcd-head">' + esc(title) + '</div>' : '') +
      '<div class="sm-hw-lcd-screen">' +
      '<div class="sm-hw-lcd-line sm-hw-lcd-line1" data-sm-lcd-line="1">' + esc(l1 || ' ') + '</div>' +
      '<div class="sm-hw-lcd-line sm-hw-lcd-line2" data-sm-lcd-line="2">' + esc(l2 || ' ') + '</div>' +
      '</div>' +
      '</div>';
  }

  /* ==========================================================================
   * 2. Classic 7-Segment LED Numeric Display (SVG)
   * ========================================================================== */
  var SEG_MAP = {
    '0': 'abcdef',
    '1': 'bc',
    '2': 'abged',
    '3': 'abgcd',
    '4': 'fgbc',
    '5': 'afgcd',
    '6': 'afgedc',
    '7': 'abc',
    '8': 'abcdefg',
    '9': 'abcdfg',
    '-': 'g',
    'A': 'abcefg',
    'b': 'cdefg',
    'C': 'adef',
    'd': 'bcdeg',
    'E': 'adefg',
    'F': 'aefg',
    'P': 'abefg',
    ' ': ''
  };

  function renderSevenSegDigit(ch, ox) {
    var lit = SEG_MAP[ch] || '';
    function segCls(name) {
      return lit.indexOf(name) !== -1 ? 'sm-hw-seg-on' : 'sm-hw-seg-off';
    }
    return '' +
      '<g transform="translate(' + ox + ',0)">' +
      '<polygon class="' + segCls('a') + '" points="4,2 16,2 14,5 6,5" />' +
      '<polygon class="' + segCls('b') + '" points="17,3 19,5 19,15 16.5,16.5 15,15 15,6" />' +
      '<polygon class="' + segCls('c') + '" points="16.5,18.5 19,20 19,30 17,32 15,29 15,20" />' +
      '<polygon class="' + segCls('d') + '" points="6,30 14,30 16,33 4,33" />' +
      '<polygon class="' + segCls('e') + '" points="3.5,18.5 5,20 5,29 3,32 1,30 1,20" />' +
      '<polygon class="' + segCls('f') + '" points="3,3 5,6 5,15 3.5,16.5 1,15 1,5" />' +
      '<polygon class="' + segCls('g') + '" points="4.5,17.5 6.5,16 13.5,16 15.5,17.5 13.5,19 6.5,19" />' +
      '</g>';
  }

  function renderSevenSegHtml(value, opts) {
    var o = opts || {};
    var parsedD = Number(o.digits);
    var digits = (!isNaN(parsedD) && isFinite(parsedD) && parsedD > 0) ? Math.max(2, Math.min(5, Math.round(parsedD))) : 3;
    var ledColor = (o.ledColor === 'green' || o.ledColor === 'amber' || o.ledColor === 'accent') ? o.ledColor : 'red';
    var raw = String(value === null || value === undefined ? '0' : value);
    if (raw.length > digits) {
      raw = raw.slice(raw.length - digits);
    }
    while (raw.length < digits) {
      raw = ' ' + raw;
    }
    var stepW = 24;
    var svgW = digits * stepW + 6;
    var body = '';
    for (var i = 0; i < digits; i++) {
      body += renderSevenSegDigit(raw.charAt(i), 4 + i * stepW);
    }
    var title = o.title ? String(o.title) : '';
    return '' +
      '<div class="sm-hw-7seg sm-hw-7seg-' + esc(ledColor) + '" role="status" aria-label="' + esc((title ? title + ' ' : '') + raw.replace(/^\s+/, '')) + '">' +
      (title ? '<div class="sm-hw-7seg-head">' + esc(title) + '</div>' : '') +
      '<div class="sm-hw-7seg-well">' +
      '<svg class="sm-hw-7seg-svg" data-sm-7seg-svg="1" width="' + svgW + '" height="36" viewBox="0 0 ' + svgW + ' 36" aria-hidden="true">' +
      body +
      '</svg>' +
      '</div>' +
      '</div>';
  }

  /* ==========================================================================
   * 3. FM Operator Algorithm Topology SVG (TX81Z 4-op 1..8 & Yamaha DX7 6-op 1..32)
   *    Clean-room 6-op topology coordinates & feedback loops verified against
   *    official Yamaha DX7 algorithm chart & Apache-2.0 Edisyn DX7Algorithms.
   * ========================================================================== */
  var FM_ALGOS_4OP = {
    1: { nodes: [{ id: 4, x: 24, y: 18, c: false }, { id: 3, x: 58, y: 18, c: false }, { id: 2, x: 92, y: 18, c: false }, { id: 1, x: 126, y: 18, c: true }], edges: [[4, 3], [3, 2], [2, 1]], fb: [4, 4] },
    2: { nodes: [{ id: 4, x: 30, y: 10, c: false }, { id: 3, x: 30, y: 34, c: false }, { id: 2, x: 75, y: 22, c: false }, { id: 1, x: 120, y: 22, c: true }], edges: [[4, 2], [3, 2], [2, 1]], fb: [4, 4] },
    3: { nodes: [{ id: 4, x: 30, y: 10, c: false }, { id: 3, x: 75, y: 10, c: false }, { id: 2, x: 75, y: 34, c: false }, { id: 1, x: 120, y: 22, c: true }], edges: [[4, 3], [3, 1], [2, 1]], fb: [4, 4] },
    4: { nodes: [{ id: 4, x: 30, y: 12, c: false }, { id: 3, x: 75, y: 12, c: false }, { id: 2, x: 75, y: 34, c: false }, { id: 1, x: 120, y: 22, c: true }], edges: [[4, 3], [3, 2], [2, 1]], fb: [4, 4] },
    5: { nodes: [{ id: 4, x: 45, y: 11, c: false }, { id: 3, x: 95, y: 11, c: true }, { id: 2, x: 45, y: 33, c: false }, { id: 1, x: 95, y: 33, c: true }], edges: [[4, 3], [2, 1]], fb: [4, 4] },
    6: { nodes: [{ id: 4, x: 42, y: 22, c: false }, { id: 3, x: 100, y: 9, c: true }, { id: 2, x: 100, y: 22, c: true }, { id: 1, x: 100, y: 35, c: true }], edges: [[4, 3], [4, 2], [4, 1]], fb: [4, 4] },
    7: { nodes: [{ id: 4, x: 45, y: 11, c: false }, { id: 3, x: 95, y: 11, c: true }, { id: 2, x: 95, y: 25, c: true }, { id: 1, x: 95, y: 39, c: true }], edges: [[4, 3]], fb: [4, 4] },
    8: { nodes: [{ id: 4, x: 24, y: 22, c: true }, { id: 3, x: 58, y: 22, c: true }, { id: 2, x: 92, y: 22, c: true }, { id: 1, x: 126, y: 22, c: true }], edges: [], fb: [4, 4] }
  };

  var FM_ALGOS_6OP = {
    1: { nodes: [{ id: 1, x: 70, y: 60, c: true }, { id: 2, x: 70, y: 44, c: false }, { id: 3, x: 118, y: 60, c: true }, { id: 4, x: 118, y: 44, c: false }, { id: 5, x: 118, y: 28, c: false }, { id: 6, x: 118, y: 12, c: false }], edges: [[2, 1], [4, 3], [5, 4], [6, 5]], fb: [6, 6] },
    2: { nodes: [{ id: 1, x: 70, y: 60, c: true }, { id: 2, x: 70, y: 44, c: false }, { id: 3, x: 118, y: 60, c: true }, { id: 4, x: 118, y: 44, c: false }, { id: 5, x: 118, y: 28, c: false }, { id: 6, x: 118, y: 12, c: false }], edges: [[2, 1], [4, 3], [5, 4], [6, 5]], fb: [2, 2] },
    3: { nodes: [{ id: 1, x: 70, y: 60, c: true }, { id: 2, x: 70, y: 44, c: false }, { id: 3, x: 70, y: 28, c: false }, { id: 4, x: 118, y: 60, c: true }, { id: 5, x: 118, y: 44, c: false }, { id: 6, x: 118, y: 28, c: false }], edges: [[2, 1], [3, 2], [5, 4], [6, 5]], fb: [6, 6] },
    4: { nodes: [{ id: 1, x: 70, y: 60, c: true }, { id: 2, x: 70, y: 44, c: false }, { id: 3, x: 70, y: 28, c: false }, { id: 4, x: 118, y: 60, c: true }, { id: 5, x: 118, y: 44, c: false }, { id: 6, x: 118, y: 28, c: false }], edges: [[2, 1], [3, 2], [5, 4], [6, 5]], fb: [4, 6] },
    5: { nodes: [{ id: 1, x: 46, y: 60, c: true }, { id: 2, x: 46, y: 44, c: false }, { id: 3, x: 94, y: 60, c: true }, { id: 4, x: 94, y: 44, c: false }, { id: 5, x: 142, y: 60, c: true }, { id: 6, x: 142, y: 44, c: false }], edges: [[2, 1], [4, 3], [6, 5]], fb: [6, 6] },
    6: { nodes: [{ id: 1, x: 46, y: 60, c: true }, { id: 2, x: 46, y: 44, c: false }, { id: 3, x: 94, y: 60, c: true }, { id: 4, x: 94, y: 44, c: false }, { id: 5, x: 142, y: 60, c: true }, { id: 6, x: 142, y: 44, c: false }], edges: [[2, 1], [4, 3], [6, 5]], fb: [5, 6] },
    7: { nodes: [{ id: 1, x: 46, y: 60, c: true }, { id: 2, x: 46, y: 44, c: false }, { id: 3, x: 118, y: 60, c: true }, { id: 4, x: 94, y: 44, c: false }, { id: 5, x: 142, y: 44, c: false }, { id: 6, x: 142, y: 28, c: false }], edges: [[2, 1], [4, 3], [5, 3], [6, 5]], fb: [6, 6] },
    8: { nodes: [{ id: 1, x: 46, y: 60, c: true }, { id: 2, x: 46, y: 44, c: false }, { id: 3, x: 118, y: 60, c: true }, { id: 4, x: 94, y: 44, c: false }, { id: 5, x: 142, y: 44, c: false }, { id: 6, x: 142, y: 28, c: false }], edges: [[2, 1], [4, 3], [5, 3], [6, 5]], fb: [4, 4] },
    9: { nodes: [{ id: 1, x: 46, y: 60, c: true }, { id: 2, x: 46, y: 44, c: false }, { id: 3, x: 118, y: 60, c: true }, { id: 4, x: 94, y: 44, c: false }, { id: 5, x: 142, y: 44, c: false }, { id: 6, x: 142, y: 28, c: false }], edges: [[2, 1], [4, 3], [5, 3], [6, 5]], fb: [2, 2] },
    10: { nodes: [{ id: 1, x: 46, y: 60, c: true }, { id: 2, x: 46, y: 44, c: false }, { id: 3, x: 46, y: 28, c: false }, { id: 4, x: 118, y: 60, c: true }, { id: 5, x: 142, y: 44, c: false }, { id: 6, x: 94, y: 44, c: false }], edges: [[2, 1], [3, 2], [5, 4], [6, 4]], fb: [3, 3] },
    11: { nodes: [{ id: 1, x: 46, y: 60, c: true }, { id: 2, x: 46, y: 44, c: false }, { id: 3, x: 46, y: 28, c: false }, { id: 4, x: 118, y: 60, c: true }, { id: 5, x: 142, y: 44, c: false }, { id: 6, x: 94, y: 44, c: false }], edges: [[2, 1], [3, 2], [5, 4], [6, 4]], fb: [6, 6] },
    12: { nodes: [{ id: 1, x: 46, y: 60, c: true }, { id: 2, x: 46, y: 44, c: false }, { id: 3, x: 118, y: 60, c: true }, { id: 4, x: 94, y: 44, c: false }, { id: 5, x: 118, y: 44, c: false }, { id: 6, x: 142, y: 44, c: false }], edges: [[2, 1], [4, 3], [5, 3], [6, 3]], fb: [2, 2] },
    13: { nodes: [{ id: 1, x: 46, y: 60, c: true }, { id: 2, x: 46, y: 44, c: false }, { id: 3, x: 118, y: 60, c: true }, { id: 4, x: 94, y: 44, c: false }, { id: 5, x: 118, y: 44, c: false }, { id: 6, x: 142, y: 44, c: false }], edges: [[2, 1], [4, 3], [5, 3], [6, 3]], fb: [6, 6] },
    14: { nodes: [{ id: 1, x: 46, y: 60, c: true }, { id: 2, x: 46, y: 44, c: false }, { id: 3, x: 118, y: 60, c: true }, { id: 4, x: 118, y: 44, c: false }, { id: 5, x: 142, y: 28, c: false }, { id: 6, x: 94, y: 28, c: false }], edges: [[2, 1], [4, 3], [5, 4], [6, 4]], fb: [6, 6] },
    15: { nodes: [{ id: 1, x: 46, y: 60, c: true }, { id: 2, x: 46, y: 44, c: false }, { id: 3, x: 118, y: 60, c: true }, { id: 4, x: 118, y: 44, c: false }, { id: 5, x: 142, y: 28, c: false }, { id: 6, x: 94, y: 28, c: false }], edges: [[2, 1], [4, 3], [5, 4], [6, 4]], fb: [2, 2] },
    16: { nodes: [{ id: 1, x: 94, y: 60, c: true }, { id: 2, x: 70, y: 44, c: false }, { id: 3, x: 94, y: 44, c: false }, { id: 4, x: 94, y: 28, c: false }, { id: 5, x: 118, y: 44, c: false }, { id: 6, x: 118, y: 28, c: false }], edges: [[2, 1], [3, 1], [4, 3], [5, 1], [6, 5]], fb: [6, 6] },
    17: { nodes: [{ id: 1, x: 94, y: 60, c: true }, { id: 2, x: 70, y: 44, c: false }, { id: 3, x: 94, y: 44, c: false }, { id: 4, x: 94, y: 28, c: false }, { id: 5, x: 118, y: 44, c: false }, { id: 6, x: 118, y: 28, c: false }], edges: [[2, 1], [3, 1], [4, 3], [5, 1], [6, 5]], fb: [2, 2] },
    18: { nodes: [{ id: 1, x: 94, y: 60, c: true }, { id: 2, x: 94, y: 44, c: false }, { id: 3, x: 70, y: 44, c: false }, { id: 4, x: 118, y: 44, c: false }, { id: 5, x: 118, y: 28, c: false }, { id: 6, x: 118, y: 12, c: false }], edges: [[2, 1], [3, 1], [4, 1], [5, 4], [6, 5]], fb: [3, 3] },
    19: { nodes: [{ id: 1, x: 46, y: 60, c: true }, { id: 2, x: 46, y: 44, c: false }, { id: 3, x: 46, y: 28, c: false }, { id: 4, x: 94, y: 60, c: true }, { id: 5, x: 142, y: 60, c: true }, { id: 6, x: 118, y: 44, c: false }], edges: [[2, 1], [3, 2], [6, 4], [6, 5]], fb: [6, 6] },
    20: { nodes: [{ id: 1, x: 34, y: 60, c: true }, { id: 2, x: 82, y: 60, c: true }, { id: 3, x: 58, y: 44, c: false }, { id: 4, x: 130, y: 60, c: true }, { id: 5, x: 106, y: 44, c: false }, { id: 6, x: 154, y: 44, c: false }], edges: [[3, 1], [3, 2], [5, 4], [6, 4]], fb: [3, 3] },
    21: { nodes: [{ id: 1, x: 34, y: 60, c: true }, { id: 2, x: 82, y: 60, c: true }, { id: 3, x: 58, y: 44, c: false }, { id: 4, x: 106, y: 60, c: true }, { id: 5, x: 154, y: 60, c: true }, { id: 6, x: 130, y: 44, c: false }], edges: [[3, 1], [3, 2], [6, 4], [6, 5]], fb: [3, 3] },
    22: { nodes: [{ id: 1, x: 46, y: 60, c: true }, { id: 2, x: 46, y: 44, c: false }, { id: 3, x: 94, y: 60, c: true }, { id: 4, x: 118, y: 60, c: true }, { id: 5, x: 142, y: 60, c: true }, { id: 6, x: 118, y: 44, c: false }], edges: [[2, 1], [6, 3], [6, 4], [6, 5]], fb: [6, 6] },
    23: { nodes: [{ id: 1, x: 34, y: 60, c: true }, { id: 2, x: 58, y: 60, c: true }, { id: 3, x: 58, y: 44, c: false }, { id: 4, x: 106, y: 60, c: true }, { id: 5, x: 154, y: 60, c: true }, { id: 6, x: 130, y: 44, c: false }], edges: [[3, 2], [6, 4], [6, 5]], fb: [6, 6] },
    24: { nodes: [{ id: 1, x: 34, y: 60, c: true }, { id: 2, x: 58, y: 60, c: true }, { id: 3, x: 106, y: 60, c: true }, { id: 4, x: 130, y: 60, c: true }, { id: 5, x: 154, y: 60, c: true }, { id: 6, x: 130, y: 44, c: false }], edges: [[6, 3], [6, 4], [6, 5]], fb: [6, 6] },
    25: { nodes: [{ id: 1, x: 34, y: 60, c: true }, { id: 2, x: 58, y: 60, c: true }, { id: 3, x: 82, y: 60, c: true }, { id: 4, x: 106, y: 60, c: true }, { id: 5, x: 154, y: 60, c: true }, { id: 6, x: 130, y: 44, c: false }], edges: [[6, 4], [6, 5]], fb: [6, 6] },
    26: { nodes: [{ id: 1, x: 34, y: 60, c: true }, { id: 2, x: 58, y: 60, c: true }, { id: 3, x: 58, y: 44, c: false }, { id: 4, x: 130, y: 60, c: true }, { id: 5, x: 106, y: 44, c: false }, { id: 6, x: 154, y: 44, c: false }], edges: [[3, 2], [5, 4], [6, 4]], fb: [6, 6] },
    27: { nodes: [{ id: 1, x: 34, y: 60, c: true }, { id: 2, x: 58, y: 60, c: true }, { id: 3, x: 58, y: 44, c: false }, { id: 4, x: 130, y: 60, c: true }, { id: 5, x: 106, y: 44, c: false }, { id: 6, x: 154, y: 44, c: false }], edges: [[3, 2], [5, 4], [6, 4]], fb: [3, 3] },
    28: { nodes: [{ id: 1, x: 46, y: 60, c: true }, { id: 2, x: 46, y: 44, c: false }, { id: 3, x: 94, y: 60, c: true }, { id: 4, x: 94, y: 44, c: false }, { id: 5, x: 94, y: 28, c: false }, { id: 6, x: 142, y: 60, c: true }], edges: [[2, 1], [4, 3], [5, 4]], fb: [5, 5] },
    29: { nodes: [{ id: 1, x: 34, y: 60, c: true }, { id: 2, x: 58, y: 60, c: true }, { id: 3, x: 106, y: 60, c: true }, { id: 4, x: 106, y: 44, c: false }, { id: 5, x: 154, y: 60, c: true }, { id: 6, x: 154, y: 44, c: false }], edges: [[4, 3], [6, 5]], fb: [6, 6] },
    30: { nodes: [{ id: 1, x: 34, y: 60, c: true }, { id: 2, x: 58, y: 60, c: true }, { id: 3, x: 106, y: 60, c: true }, { id: 4, x: 106, y: 44, c: false }, { id: 5, x: 106, y: 28, c: false }, { id: 6, x: 154, y: 60, c: true }], edges: [[4, 3], [5, 4]], fb: [5, 5] },
    31: { nodes: [{ id: 1, x: 46, y: 60, c: true }, { id: 2, x: 70, y: 60, c: true }, { id: 3, x: 94, y: 60, c: true }, { id: 4, x: 118, y: 60, c: true }, { id: 5, x: 142, y: 60, c: true }, { id: 6, x: 142, y: 44, c: false }], edges: [[6, 5]], fb: [6, 6] },
    32: { nodes: [{ id: 1, x: 34, y: 60, c: true }, { id: 2, x: 58, y: 60, c: true }, { id: 3, x: 82, y: 60, c: true }, { id: 4, x: 106, y: 60, c: true }, { id: 5, x: 130, y: 60, c: true }, { id: 6, x: 154, y: 60, c: true }], edges: [], fb: [6, 6] }
  };

  function resolveFmAlgoNumber(rawVal, opts) {
    var o = opts || {};
    var is6Op = o.ops === 6 || Number(rawVal) > 8;
    var maxAlgos = is6Op ? 32 : 8;
    var n = Math.round(Number(rawVal));
    if (isNaN(n)) {
      n = o.zeroBased ? 0 : 1;
    }
    var displayNum = o.zeroBased ? (n + 1) : n;
    if (displayNum < 1) { displayNum = 1; }
    if (displayNum > maxAlgos) { displayNum = ((displayNum - 1) % maxAlgos) + 1; }
    return { ops: is6Op ? 6 : 4, algoNum: displayNum };
  }

  function renderFmAlgoSvg(algoNum, opts) {
    var resolved = resolveFmAlgoNumber(algoNum, opts);
    var is6Op = resolved.ops === 6;
    var displayNum = resolved.algoNum;
    var spec = is6Op ? FM_ALGOS_6OP[displayNum] : FM_ALGOS_4OP[displayNum];
    var svgW = is6Op ? 180 : 150;
    var svgH = is6Op ? 76 : 48;
    var boxHalfW = is6Op ? 8 : 9;
    var boxHalfH = is6Op ? 6 : 8;
    var nodeMap = {};
    var i;
    for (i = 0; i < spec.nodes.length; i++) {
      nodeMap[spec.nodes[i].id] = spec.nodes[i];
    }
    var edgesHtml = '';
    for (i = 0; i < spec.edges.length; i++) {
      var from = nodeMap[spec.edges[i][0]];
      var to = nodeMap[spec.edges[i][1]];
      if (from && to) {
        edgesHtml += '<line x1="' + from.x + '" y1="' + from.y + '" x2="' + to.x + '" y2="' + to.y + '" class="sm-hw-fm-edge" />';
      }
    }

    var busHtml = '';
    if (is6Op) {
      var carrierXs = [];
      for (i = 0; i < spec.nodes.length; i++) {
        if (spec.nodes[i].c) {
          carrierXs.push(spec.nodes[i].x);
          edgesHtml += '<line x1="' + spec.nodes[i].x + '" y1="' + (spec.nodes[i].y + boxHalfH) + '" x2="' + spec.nodes[i].x + '" y2="71" class="sm-hw-fm-edge" />';
        }
      }
      if (carrierXs.length > 1) {
        var minCx = Math.min.apply(Math, carrierXs);
        var maxCx = Math.max.apply(Math, carrierXs);
        busHtml = '<line x1="' + minCx + '" y1="71" x2="' + maxCx + '" y2="71" class="sm-hw-fm-edge" />';
      }
    }

    var fbPair = Array.isArray(spec.fb) ? spec.fb : [spec.fb, spec.fb];
    var fbFrom = nodeMap[fbPair[0]];
    var fbTo = nodeMap[fbPair[1]];
    var fbHtml = '';
    if (fbFrom && fbTo) {
      if (fbFrom.id === fbTo.id) {
        fbHtml = '<path d="M' + (fbFrom.x + boxHalfW) + ',' + (fbFrom.y + 2) +
          ' L' + (fbFrom.x + boxHalfW + 5) + ',' + (fbFrom.y + 2) +
          ' L' + (fbFrom.x + boxHalfW + 5) + ',' + (fbFrom.y - boxHalfH - 3) +
          ' L' + fbFrom.x + ',' + (fbFrom.y - boxHalfH - 3) +
          ' L' + fbFrom.x + ',' + (fbFrom.y - boxHalfH) + '" fill="none" class="sm-hw-fm-fb" />';
      } else {
        var loopX = Math.max(fbFrom.x, fbTo.x) + boxHalfW + 6;
        fbHtml = '<path d="M' + fbFrom.x + ',' + (fbFrom.y + boxHalfH) +
          ' L' + loopX + ',' + (fbFrom.y + boxHalfH) +
          ' L' + loopX + ',' + (fbTo.y - boxHalfH - 3) +
          ' L' + fbTo.x + ',' + (fbTo.y - boxHalfH - 3) +
          ' L' + fbTo.x + ',' + (fbTo.y - boxHalfH) + '" fill="none" class="sm-hw-fm-fb" />';
      }
    }

    var nodesHtml = '';
    for (i = 0; i < spec.nodes.length; i++) {
      var nd = spec.nodes[i];
      var cls = nd.c ? 'sm-hw-fm-carrier' : 'sm-hw-fm-mod';
      nodesHtml += '<g class="' + cls + '" data-sm-fm-op="' + nd.id + '" data-sm-fm-carrier="' + (nd.c ? '1' : '0') + '">' +
        '<rect x="' + (nd.x - boxHalfW) + '" y="' + (nd.y - boxHalfH) + '" width="' + (boxHalfW * 2) + '" height="' + (boxHalfH * 2) + '" rx="2" />' +
        '<text x="' + nd.x + '" y="' + (nd.y + (is6Op ? 3.2 : 4)) + '" text-anchor="middle" font-size="' + (is6Op ? '8.2' : '9') + '" font-weight="700">' + nd.id + '</text>' +
        '</g>';
    }
    return '' +
      '<svg class="sm-hw-fm-svg" data-sm-fm-svg="1" data-sm-fm-ops="' + (is6Op ? 6 : 4) + '" data-sm-fm-algo="' + displayNum + '" ' +
      'viewBox="0 0 ' + svgW + ' ' + svgH + '" preserveAspectRatio="xMidYMid meet" ' +
      'role="img" aria-label="FM Algorithm ' + displayNum + '">' +
      '<rect x="0" y="0" width="' + svgW + '" height="' + svgH + '" rx="3" class="sm-hw-fm-bg" />' +
      fbHtml +
      edgesHtml +
      busHtml +
      nodesHtml +
      '<text x="5" y="' + (svgH - 5) + '" font-size="7.5" class="sm-hw-fm-label">ALG ' + displayNum + '</text>' +
      '</svg>';
  }

  /* ==========================================================================
   * 3b. Modular / Semi-Modular Patch Bay (v1.5: jack_grid | virtual_cords)
   * ========================================================================== */
  function renderJackSvg(kind, role) {
    var k = kind === 'out' ? 'out' : 'in';
    var r = (role === 'tone' || role === 'mod' || role === 'space') ? role : 'neutral';
    return '' +
      '<svg class="sm-hw-jack-svg kind-' + k + ' role-' + r + '" width="28" height="28" viewBox="0 0 28 28" aria-hidden="true">' +
      '<polygon points="14,2 24,8 24,20 14,26 4,20 4,8" class="sm-hw-jack-nut" />' +
      '<circle cx="14" cy="14" r="8.2" class="sm-hw-jack-washer" />' +
      '<circle cx="14" cy="14" r="5" class="sm-hw-jack-bore" />' +
      '</svg>';
  }

  function renderPatchBayHtml(spec, liveState, themeId) {
    var s = spec || {};
    var ls = liveState || {};
    var pbStyle = String(s.style || 'jack_grid').toLowerCase() === 'virtual_cords' ? 'virtual_cords' : 'jack_grid';
    var pbId = s.id ? esc(s.id) : '';
    var jacks = Array.isArray(s.jacks) ? s.jacks : [];
    var routes = Array.isArray(ls.modRoutes) ? ls.modRoutes : [];
    var title = s.title || s.label || 'PATCH BAY';

    var html = '<div class="sm-hw-patchbay sm-hw-patchbay-' + pbStyle + '" ' +
      'data-sm-patchbay="1" data-sm-patchbay-style="' + pbStyle + '" data-sm-patchbay-id="' + pbId + '" ' +
      'aria-label="' + esc(title) + '">';

    if (title) {
      html += '<div class="sm-hw-patchbay-head">' +
        '<span class="sm-hw-disp-title">' + esc(title) + '</span>' +
        '<span class="sm-hw-patchbay-meta">' + (jacks.length > 0 ? (jacks.length + ' jacks') : (routes.length + ' cords')) + '</span>' +
        '</div>';
    }

    if (jacks.length > 0) {
      html += '<div class="sm-hw-jack-grid">';
      for (var ji = 0; ji < jacks.length; ji++) {
        var jk = jacks[ji] || {};
        var jId = String(jk.id || ('jack_' + ji));
        var jKind = jk.kind === 'out' ? 'out' : 'in';
        var jRole = (jk.role === 'tone' || jk.role === 'mod' || jk.role === 'space') ? jk.role : 'neutral';
        var jLabel = jk.label || jId;
        html += '<div class="sm-hw-jack-cell is-' + jKind + ' role-' + esc(jRole) + '" ' +
          'data-sm-jack-id="' + esc(jId) + '" data-sm-jack-kind="' + jKind + '">' +
          renderJackSvg(jKind, jRole) +
          '<span class="sm-hw-jack-lbl">' + esc(jLabel) + '</span>' +
          '<span class="sm-hw-jack-kind">' + (jKind === 'out' ? 'OUT' : 'IN') + '</span>' +
          '</div>';
      }
      html += '</div>';
    }

    if (pbStyle === 'virtual_cords' || routes.length > 0) {
      html += '<div class="sm-hw-cord-pills">';
      if (routes.length === 0) {
        html += '<span class="sm-hw-cord-empty">No active patch cords</span>';
      } else {
        for (var ri = 0; ri < routes.length; ri++) {
          var rt = routes[ri] || {};
          var amt = Number(rt.amt);
          var amtStr = isNaN(amt) ? '' : ((amt > 0 ? '+' : '') + String(amt));
          html += '<span class="sm-hw-cord-pill">' +
            '<span class="sm-hw-cord-src">' + esc(rt.src || 'SRC') + '</span>' +
            '<span class="sm-hw-cord-arrow">&rarr;</span>' +
            '<span class="sm-hw-cord-dst">' + esc(rt.dst || 'DST') + '</span>' +
            (amtStr ? '<span class="sm-hw-cord-amt">' + esc(amtStr) + '</span>' : '') +
            '</span>';
        }
      }
      html += '</div>';
    }

    html += '</div>';
    return html;
  }

  /* ==========================================================================
   * 4. Display & Framing Control Renderer
   * ========================================================================== */
  function readRoleVal(byRole, role, fallback) {
    if (byRole && byRole[role] !== undefined && byRole[role] !== null && !isNaN(Number(byRole[role]))) {
      return Number(byRole[role]);
    }
    return fallback;
  }

  function renderSignalArrowSvg(direction) {
    var d = String(direction || 'right').toLowerCase();
    var path = 'M2,8 L18,8 M14,4 L19,8 L14,12';
    if (d === 'left') {
      path = 'M20,8 L4,8 M8,4 L3,8 L8,12';
    } else if (d === 'down') {
      path = 'M10,2 L10,14 M6,10 L10,14 L14,10';
    } else if (d === 'up') {
      path = 'M10,14 L10,2 M6,6 L10,2 L14,6';
    }
    return '<svg class="sm-hw-arrow-svg" width="22" height="16" viewBox="0 0 22 16" aria-hidden="true">' +
      '<path d="' + path + '" fill="none" stroke="currentColor" stroke-width="1.5" stroke-linecap="round" stroke-linejoin="round" />' +
      '</svg>';
  }

  function renderDisplayControlHtml(spec, liveState, themeId) {
    var s = spec || {};
    var ls = liveState || {};
    var t = String(s.type || 'display').toLowerCase();
    var style = String(s.style || '').toLowerCase();
    var paramsJson = s.params ? esc(JSON.stringify(s.params)) : '';
    var dispId = s.id ? esc(s.id) : '';

    /* --- Framing primitives --- */
    if (t === 'divider') {
      var divCls = 'sm-hw-divider sm-hw-divider-' + (style === 'groove' ? 'groove' : 'hairline') +
        (s.orientation === 'vertical' ? ' is-vertical' : ' is-horizontal');
      return '<div class="' + divCls + '" role="separator" aria-hidden="true"></div>';
    }
    if (t === 'spacer') {
      return '<div class="sm-hw-spacer" aria-hidden="true"></div>';
    }
    if (t === 'silkscreen_label') {
      var lblStyle = (style === 'badge' || style === 'header') ? style : 'plain';
      var lblCls = 'sm-hw-silk sm-hw-silk-' + lblStyle + (s.muted ? ' is-muted' : '');
      return '<div class="' + lblCls + '">' + esc(s.text || s.label || '') + '</div>';
    }
    if (t === 'signal_arrow') {
      var dir = (s.direction === 'left' || s.direction === 'down' || s.direction === 'up') ? s.direction : 'right';
      return '<div class="sm-hw-signal-arrow dir-' + dir + '" aria-hidden="true">' +
        (s.text ? '<span class="sm-hw-arrow-txt">' + esc(s.text) + '</span>' : '') +
        renderSignalArrowSvg(dir) +
        '</div>';
    }
    if (t === 'led_indicator') {
      var indColor = (s.ledColor === 'green' || s.ledColor === 'amber' || s.ledColor === 'red') ? s.ledColor : 'accent';
      var flags = ls.statusFlags || {};
      var statusKey = s.bindStatus ? String(s.bindStatus) : '';
      var isLit = statusKey ? Boolean(flags[statusKey]) : Boolean(ls.value);
      return '<div class="sm-hw-indicator sm-hw-led-' + esc(indColor) + (isLit ? ' is-lit' : '') + '" ' +
        'data-sm-led-indicator="' + esc(statusKey) + '">' +
        '<span class="sm-hw-jewel" aria-hidden="true"></span>' +
        '<span class="sm-hw-ind-label">' + esc(s.label || s.text || '') + '</span>' +
        '</div>';
    }
    if (t === 'patch_bay') {
      return renderPatchBayHtml(s, ls, themeId);
    }

    /* --- Display primitives --- */
    var byRole = ls.paramValuesByRole || {};
    var specsByRole = ls.paramSpecsByRole || {};
    var isCompact = s.variant === 'compact' || Boolean(s.compact);
    var dispStyle = style || 'lcd_2line';

    if (dispStyle === 'lcd_2line') {
      var l1 = ls.patchName !== undefined ? ls.patchName : (s.params && s.params.line1 ? String(s.params.line1) : 'Patch');
      var l2 = ls.activeReadout !== undefined ? ls.activeReadout : (s.params && s.params.line2 ? String(s.params.line2) : 'Ready');
      return '<div class="sm-hw-disp sm-hw-disp-lcd" data-sm-display-type="lcd_2line" data-sm-display-id="' + dispId + '" data-sm-display-params="' + paramsJson + '">' +
        renderLcd2LineHtml(l1, l2, { title: s.title, chars: s.chars || 20 }) +
        '</div>';
    }

    if (dispStyle === 'seven_seg') {
      var rawSv = (s.params && s.params.value !== undefined)
        ? readRoleVal(byRole, 'value', ls.value !== undefined ? ls.value : 0)
        : (ls.value !== undefined ? ls.value : readRoleVal(byRole, 'value', 0));
      var parsedSegD = Number(s.digits);
      var segDigits = (!isNaN(parsedSegD) && isFinite(parsedSegD) && parsedSegD > 0) ? Math.max(2, Math.min(5, Math.round(parsedSegD))) : 3;
      var segSpec = specsByRole.value || lookupParamSpec(ls.store, s.params && s.params.value);
      var formattedSv = formatSevenSegValue(rawSv, s.params && s.params.value, segSpec, segDigits);
      return '<div class="sm-hw-disp sm-hw-disp-7seg" data-sm-display-type="seven_seg" data-sm-display-id="' + dispId + '" data-sm-display-params="' + paramsJson + '" data-sm-digits="' + segDigits + '" data-sm-led-color="' + esc(s.ledColor || 'red') + '" data-sm-title="' + esc(s.title || '') + '">' +
        renderSevenSegHtml(formattedSv, { digits: segDigits, title: s.title, ledColor: s.ledColor || 'red' }) +
        '</div>';
    }

    if (dispStyle === 'curve_filter') {
      var fc = readRoleVal(byRole, 'cutoff', 76);
      var q = readRoleVal(byRole, 'resonance', 44);
      var fltSvg = (typeof Components.renderFilterCurveSvg === 'function')
        ? Components.renderFilterCurveSvg(fc, q, themeId || 'hardware', isCompact)
        : '';
      var showHz = s.showHz !== false;
      var readoutTxt = showHz ? (formatFreqHz(fc) + ' · Q ' + Math.round(q)) : ('Cut ' + Math.round(fc) + ' · Q ' + Math.round(q));
      return '<div class="sm-hw-disp sm-hw-disp-curve" data-sm-display-type="curve_filter" data-sm-display-id="' + dispId + '" data-sm-display-params="' + paramsJson + '" data-sm-compact="' + (isCompact ? '1' : '0') + '" data-sm-show-hz="' + (showHz ? '1' : '0') + '">' +
        '<div class="sm-hw-disp-head"><span class="sm-hw-disp-title">' + esc(s.title || 'FILTER') + '</span>' +
        '<span class="sm-hw-disp-readout" data-sm-disp-readout="1">' + esc(readoutTxt) + '</span></div>' +
        '<div class="sm-hw-disp-well" data-sm-disp-svg-wrap="1">' + fltSvg + '</div>' +
        '</div>';
    }

    if (dispStyle === 'curve_env') {
      var envModel = buildEnvDisplayModel(s.params, byRole, specsByRole, ls.store, undefined, undefined);
      var envSvg = (typeof Components.renderEnvSvg === 'function')
        ? Components.renderEnvSvg(envModel.a, envModel.d, envModel.su, envModel.r, themeId || 'hardware', isCompact, envModel.envOpts)
        : '';
      return '<div class="sm-hw-disp sm-hw-disp-curve" data-sm-display-type="curve_env" data-sm-display-id="' + dispId + '" data-sm-display-params="' + paramsJson + '" data-sm-compact="' + (isCompact ? '1' : '0') + '">' +
        '<div class="sm-hw-disp-head"><span class="sm-hw-disp-title">' + esc(s.title || 'ENVELOPE') + '</span>' +
        '<span class="sm-hw-disp-readout" data-sm-disp-readout="1">' + esc(envModel.readoutTxt) + '</span></div>' +
        '<div class="sm-hw-disp-well" data-sm-disp-svg-wrap="1">' + envSvg + '</div>' +
        '</div>';
    }

    if (dispStyle === 'fm_algo') {
      var algoRaw = readRoleVal(byRole, 'algo', ls.value !== undefined ? ls.value : 1);
      var algoSpec = specsByRole.algo || lookupParamSpec(ls.store, s.params && s.params.algo);
      var fmCfg = resolveFmDisplayConfig(s, algoSpec, s.params && s.params.algo, algoRaw);
      var fmResolved = resolveFmAlgoNumber(algoRaw, fmCfg);
      return '<div class="sm-hw-disp sm-hw-disp-fm" data-sm-display-type="fm_algo" data-sm-display-id="' + dispId + '" data-sm-display-params="' + paramsJson + '" data-sm-fm-ops="' + fmCfg.ops + '" data-sm-fm-zero-based="' + (fmCfg.zeroBased ? '1' : '0') + '">' +
        '<div class="sm-hw-disp-head"><span class="sm-hw-disp-title">' + esc(s.title || 'FM ALGO') + '</span>' +
        '<span class="sm-hw-disp-readout" data-sm-disp-readout="1">ALG ' + fmResolved.algoNum + '</span></div>' +
        '<div class="sm-hw-disp-well" data-sm-disp-svg-wrap="1">' + renderFmAlgoSvg(algoRaw, fmCfg) + '</div>' +
        '</div>';
    }

    if (dispStyle === 'mod_matrix') {
      var routes = Array.isArray(ls.modRoutes) ? ls.modRoutes : [];
      var mmVariant = s.variant || 'compact';
      var mmTitle = s.title || '';
      var mmHtml = (typeof Components.renderModMatrixHtml === 'function')
        ? Components.renderModMatrixHtml(routes, { variant: mmVariant, title: mmTitle, hideTitle: !mmTitle })
        : '';
      return '<div class="sm-hw-disp sm-hw-disp-mm" data-sm-display-type="mod_matrix" data-sm-display-id="' + dispId + '" data-sm-display-params="' + paramsJson + '" data-sm-mm-variant="' + esc(mmVariant) + '" data-sm-mm-title="' + esc(mmTitle) + '">' +
        mmHtml +
        '</div>';
    }

    return '<div class="sm-hw-disp sm-hw-disp-unknown">' + esc(s.title || dispStyle) + '</div>';
  }

  /* ==========================================================================
   * 5. Section Frame & Tab Group Framing Containers (CSS Grid Level 1)
   * ========================================================================== */
  /* A frame that takes more than half of its parent rack keeps a full row when
     the rack reflows to two columns on narrow screens (see "Responsive
     Rack-Grid Reflow" in components.css). */
  function isWideSpan(colSpan, parentCols) {
    var total = Number(parentCols) > 0 ? Number(parentCols) : 12;
    return colSpan * 2 > total;
  }

  function clampGridInt(val, min, max, fallback) {
    var n = Math.floor(Number(val));
    if (isNaN(n) || !isFinite(n)) {
      return fallback;
    }
    if (n < min) { return min; }
    if (n > max) { return max; }
    return n;
  }

  function sanitizeCssGap(raw, fallback) {
    if (raw !== null && raw !== undefined) {
      var s = String(raw).replace(/^\s+|\s+$/g, '');
      if (/^\d+(?:\.\d+)?(?:px|rem|em|%)$/.test(s)) {
        return s;
      }
    }
    return fallback || '8px';
  }

  function renderSectionFrameHtml(sectionSpec, innerHtml, opts) {
    var s = sectionSpec || {};
    var o = opts || {};
    var secId = s.id ? String(s.id) : 'section';
    var title = s.title ? String(s.title) : '';
    var accent = (s.accent === 'tone' || s.accent === 'mod' || s.accent === 'space') ? s.accent : 'neutral';
    var grid = s.grid || {};
    var cols = clampGridInt(grid.cols, 1, 24, 4);
    var colSpan = clampGridInt(s.colSpan, 1, 24, 4);
    var rowSpan = clampGridInt(s.rowSpan, 1, 24, 1);

    var outerStyle = '';
    var sCol = clampGridInt(s.col, 1, 24, 0);
    if (sCol >= 1) {
      outerStyle += 'grid-column:' + sCol + ' / span ' + colSpan + ';';
    } else {
      outerStyle += 'grid-column:span ' + colSpan + ';';
    }
    var sRow = clampGridInt(s.row, 1, 24, 0);
    if (sRow >= 1) {
      outerStyle += 'grid-row:' + sRow + (rowSpan > 1 ? (' / span ' + rowSpan) : '') + ';';
    } else if (rowSpan > 1) {
      outerStyle += 'grid-row:span ' + rowSpan + ';';
    }

    /* --sm-sec-cols lets the phone reflow rule size a dense section from its column count. */
    var safeGap = sanitizeCssGap(o.gridGap, '8px');
    var bodyStyle = 'display:grid;grid-template-columns:repeat(' + cols + ', minmax(0, 1fr));grid-gap:' + safeGap + ';--sm-sec-cols:' + cols + ';';

    var cls = 'sm-hw-section sm-hw-sec-accent-' + accent;
    if (isWideSpan(colSpan, o.parentCols)) {
      cls += ' sm-hw-wide';
    }
    if (o.extraClass) {
      cls += ' ' + o.extraClass;
    }

    return '' +
      '<section class="' + esc(cls) + '" data-sm-section-id="' + esc(secId) + '" data-sm-section-cols="' + cols + '" style="' + outerStyle + '" aria-label="' + esc(title || secId) + '">' +
      (title ? '<header class="sm-hw-section-head"><span class="sm-hw-section-title">' + esc(title) + '</span></header>' : '') +
      '<div class="sm-hw-section-body" style="' + bodyStyle + '">' +
      (innerHtml || '') +
      '</div>' +
      '</section>';
  }

  function renderTabGroupHtml(tabGroupSpec, activeTabId, tabBodiesMap, opts) {
    var tg = tabGroupSpec || {};
    var groupId = tg.id ? String(tg.id) : 'tabs';
    var tabs = Array.isArray(tg.tabs) ? tg.tabs : [];
    var bodies = tabBodiesMap || {};
    var active = activeTabId || (tabs[0] && tabs[0].id) || '';
    var colSpan = clampGridInt(tg.colSpan, 1, 24, 12);
    var groupCls = 'sm-hw-tab-group' + (isWideSpan(colSpan, (opts || {}).parentCols) ? ' sm-hw-wide' : '');
    var rowSpan = clampGridInt(tg.rowSpan, 1, 24, 1);

    var outerStyle = '';
    var tgCol = clampGridInt(tg.col, 1, 24, 0);
    if (tgCol >= 1) {
      outerStyle += 'grid-column:' + tgCol + ' / span ' + colSpan + ';';
    } else {
      outerStyle += 'grid-column:span ' + colSpan + ';';
    }
    var tgRow = clampGridInt(tg.row, 1, 24, 0);
    if (tgRow >= 1) {
      outerStyle += 'grid-row:' + tgRow + (rowSpan > 1 ? (' / span ' + rowSpan) : '') + ';';
    } else if (rowSpan > 1) {
      outerStyle += 'grid-row:span ' + rowSpan + ';';
    }

    var stripHtml = '<div class="sm-hw-tab-strip" role="tablist" aria-label="' + esc(tg.title || groupId) + '">';
    var panelsHtml = '';
    for (var i = 0; i < tabs.length; i++) {
      var tab = tabs[i] || {};
      var tid = String(tab.id || ('tab_' + i));
      var isSel = tid === active;
      var bodyHtml = Object.prototype.hasOwnProperty.call(bodies, tid) ? bodies[tid] : '';
      stripHtml += '<button type="button" class="sm-hw-tab-btn' + (isSel ? ' is-active' : '') + '" ' +
        'role="tab" aria-selected="' + (isSel ? 'true' : 'false') + '" ' +
        'tabindex="' + (isSel ? '0' : '-1') + '" ' +
        'data-sm-tab-btn="' + esc(tid) + '">' +
        esc(tab.label || tid) +
        '</button>';
      panelsHtml += '<div class="sm-hw-tab-panel' + (isSel ? ' is-active' : '') + '" ' +
        'role="tabpanel" data-sm-tab-panel="' + esc(tid) + '"' + (isSel ? '' : ' style="display:none;"') + '>' +
        (bodyHtml || '') +
        '</div>';
    }
    stripHtml += '</div>';

    return '' +
      '<section class="' + groupCls + '" data-sm-tab-group="' + esc(groupId) + '" style="' + outerStyle + '">' +
      '<header class="sm-hw-tab-head">' +
      (tg.title ? '<span class="sm-hw-section-title">' + esc(tg.title) + '</span>' : '') +
      stripHtml +
      '</header>' +
      '<div class="sm-hw-tab-body">' + panelsHtml + '</div>' +
      '</section>';
  }

  function bindTabGroups(containerEl, onTabChange) {
    if (!containerEl) {
      return function () {};
    }
    if (typeof containerEl._smTabCleanup === 'function') {
      containerEl._smTabCleanup();
      containerEl._smTabCleanup = null;
    }
    var groups = containerEl.querySelectorAll('[data-sm-tab-group]');
    var listeners = [];

    for (var gi = 0; gi < groups.length; gi++) {
      (function (grpEl) {
        var groupId = grpEl.getAttribute('data-sm-tab-group') || 'tabs';
        var btns = grpEl.querySelectorAll('[data-sm-tab-btn]');
        var panels = grpEl.querySelectorAll('[data-sm-tab-panel]');

        function activate(tabId, focusBtn) {
          for (var bi = 0; bi < btns.length; bi++) {
            var bid = btns[bi].getAttribute('data-sm-tab-btn');
            var sel = bid === tabId;
            btns[bi].setAttribute('aria-selected', sel ? 'true' : 'false');
            btns[bi].setAttribute('tabindex', sel ? '0' : '-1');
            if (sel) {
              btns[bi].classList.add('is-active');
              if (focusBtn && typeof btns[bi].focus === 'function') {
                btns[bi].focus();
              }
            } else {
              btns[bi].classList.remove('is-active');
            }
          }
          for (var pi = 0; pi < panels.length; pi++) {
            var pid = panels[pi].getAttribute('data-sm-tab-panel');
            if (pid === tabId) {
              panels[pi].classList.add('is-active');
              panels[pi].style.display = '';
            } else {
              panels[pi].classList.remove('is-active');
              panels[pi].style.display = 'none';
            }
          }
          if (typeof onTabChange === 'function') {
            onTabChange(groupId, tabId);
          }
        }

        for (var i = 0; i < btns.length; i++) {
          (function (btn, idx) {
            var onClick = function () {
              activate(btn.getAttribute('data-sm-tab-btn'), false);
            };
            var onKey = function (ev) {
              if (ev.key === 'ArrowRight') {
                ev.preventDefault();
                var nextB = btns[(idx + 1) % btns.length];
                activate(nextB.getAttribute('data-sm-tab-btn'), true);
              } else if (ev.key === 'ArrowLeft') {
                ev.preventDefault();
                var prevB = btns[(idx - 1 + btns.length) % btns.length];
                activate(prevB.getAttribute('data-sm-tab-btn'), true);
              }
            };
            btn.addEventListener('click', onClick);
            btn.addEventListener('keydown', onKey);
            listeners.push({ el: btn, ev: 'click', fn: onClick });
            listeners.push({ el: btn, ev: 'keydown', fn: onKey });
          })(btns[i], i);
        }
      })(groups[gi]);
    }

    var teardown = function () {
      for (var li = 0; li < listeners.length; li++) {
        listeners[li].el.removeEventListener(listeners[li].ev, listeners[li].fn);
      }
      listeners = [];
      containerEl._smTabCleanup = null;
    };
    containerEl._smTabCleanup = teardown;
    return teardown;
  }

  /* ==========================================================================
   * 6. 60 FPS Live Display Updates (Zero Full Re-Render)
   * ========================================================================== */
  function lookupParamSpec(store, paramKey) {
    if (!store || !paramKey || typeof paramKey !== 'string' || paramKey.indexOf('meta.') === 0) {
      return null;
    }
    if (typeof store.getParamSpec === 'function') {
      var spec = store.getParamSpec(paramKey);
      if (spec) {
        return spec;
      }
    }
    return null;
  }

  function formatSevenSegValue(rawVal, paramKey, roleSpec, digits) {
    var d = Math.max(2, Math.min(5, Number(digits || 3)));
    if (rawVal === null || rawVal === undefined) {
      return '0';
    }
    var n = Number(rawVal);
    if (!isNaN(n)) {
      var rounded = Math.round(n);
      if (roleSpec && Array.isArray(roleSpec.enum_values) && roleSpec.enum_values.length > 0) {
        var baseMin = typeof roleSpec.min === 'number' ? roleSpec.min : 0;
        var eIdx = rounded - baseMin;
        if (eIdx >= 0 && eIdx < roleSpec.enum_values.length) {
          var tok = String(roleSpec.enum_values[eIdx]).replace(/^\s+|\s+$/g, '');
          if (/^[0-9]+$/.test(tok)) {
            if (d === 2 && tok.length === 1 && roleSpec.enum_values.length >= 16) {
              return '0' + tok;
            }
            return tok;
          }
          if (/^[-0-9A-FbCdEP ]+$/.test(tok) && tok.length <= d) {
            return tok;
          }
        }
      }
      if (roleSpec && roleSpec.min === 0 && roleSpec.max === 31 && /algo/i.test(String(paramKey || ''))) {
        var oneBased = Math.max(1, Math.min(32, rounded + 1));
        return (d === 2 && oneBased < 10) ? ('0' + oneBased) : String(oneBased);
      }
      return String(rounded);
    }
    return String(rawVal);
  }

  function resolveFmDisplayConfig(dispSpec, roleSpec, paramKey, rawVal) {
    var is6Op = Boolean(dispSpec && Number(dispSpec.ops) === 6);
    var zeroBased = Boolean(dispSpec && dispSpec.zeroBased);
    if (roleSpec) {
      var rMin = typeof roleSpec.min === 'number' ? roleSpec.min : 1;
      var rMax = typeof roleSpec.max === 'number' ? roleSpec.max : 8;
      var span = rMax - rMin + 1;
      if (span >= 16 || rMax === 31 || rMax === 32 || (Array.isArray(roleSpec.enum_values) && roleSpec.enum_values.length >= 16)) {
        is6Op = true;
      }
      if (rMin === 0) {
        zeroBased = true;
      }
    } else if (/dx7/i.test(String(paramKey || '')) || Number(rawVal) > 8) {
      is6Op = true;
    }
    return { ops: is6Op ? 6 : 4, zeroBased: zeroBased };
  }

  function buildEnvDisplayModel(params, byRole, specsByRole, store, overrideIdx, overrideVal) {
    var p = params || {};
    var roles = byRole || {};
    var specs = specsByRole || {};

    function readVal(roleName, paramId, fallback) {
      if (store && paramId) {
        var fromStore = resolveParamFromStore(store, paramId, overrideIdx, overrideVal, undefined);
        if (fromStore !== undefined && fromStore !== null && !isNaN(Number(fromStore))) {
          return Number(fromStore);
        }
      }
      return readRoleVal(roles, roleName, fallback);
    }

    function readRange(roleName, paramId, defMin, defMax) {
      var sp = specs[roleName] || lookupParamSpec(store, paramId);
      if (sp && typeof sp.min === 'number' && typeof sp.max === 'number') {
        return { min: sp.min, max: sp.max };
      }
      return { min: defMin, max: defMax };
    }

    var isFm4Rate = Boolean(
      p.rate1 || p.level1 ||
      (typeof p.attack === 'string' && /(?:^|\.)rate1$/i.test(p.attack))
    );

    if (isFm4Rate) {
      var prefix = '';
      var seedKey = String(p.rate1 || p.attack || '');
      var dotIdx = seedKey.lastIndexOf('.');
      if (dotIdx > 0) {
        prefix = seedKey.slice(0, dotIdx + 1);
      }
      var isPitchEg = /pitch/i.test(prefix);
      var defNeutralLvl = isPitchEg ? 50 : 0;

      var r1Key = p.rate1 || p.attack || (prefix ? prefix + 'rate1' : '');
      var r2Key = p.rate2 || p.decay || (prefix ? prefix + 'rate2' : '');
      var r3Key = p.rate3 || (prefix ? prefix + 'rate3' : '');
      var r4Key = p.rate4 || p.release || (prefix ? prefix + 'rate4' : '');
      var l1Key = p.level1 || (prefix ? prefix + 'level1' : '');
      var l2Key = p.level2 || (prefix ? prefix + 'level2' : '');
      var l3Key = p.level3 || p.sustain || (prefix ? prefix + 'level3' : '');
      var l4Key = p.level4 || (prefix ? prefix + 'level4' : '');

      var r1 = readVal('rate1', r1Key, readRoleVal(roles, 'attack', 99));
      var r2 = readVal('rate2', r2Key, readRoleVal(roles, 'decay', 75));
      var r3 = readVal('rate3', r3Key, 65);
      var r4 = readVal('rate4', r4Key, readRoleVal(roles, 'release', 60));
      var l1 = readVal('level1', l1Key, isPitchEg ? 50 : 99);
      var l3 = readVal('level3', l3Key, readRoleVal(roles, 'sustain', isPitchEg ? 50 : 85));
      var l2 = readVal('level2', l2Key, isPitchEg ? 50 : Math.max(l3, 90));
      var l4 = readVal('level4', l4Key, defNeutralLvl);

      return {
        a: r1,
        d: r2,
        su: l3,
        r: r4,
        envOpts: {
          mode: 'fm_4rate',
          rate1: r1,
          rate2: r2,
          rate3: r3,
          rate4: r4,
          level1: l1,
          level2: l2,
          level3: l3,
          level4: l4,
          ranges: {
            rate1: readRange('rate1', r1Key, 0, 99),
            rate2: readRange('rate2', r2Key, 0, 99),
            rate3: readRange('rate3', r3Key, 0, 99),
            rate4: readRange('rate4', r4Key, 0, 99),
            level1: readRange('level1', l1Key, 0, 99),
            level2: readRange('level2', l2Key, 0, 99),
            level3: readRange('level3', l3Key, 0, 99),
            level4: readRange('level4', l4Key, 0, 99)
          }
        },
        readoutTxt: 'R ' + Math.round(r1) + '/' + Math.round(r2) + '/' + Math.round(r3) + '/' + Math.round(r4) +
          ' · L ' + Math.round(l1) + '/' + Math.round(l2) + '/' + Math.round(l3) + '/' + Math.round(l4)
      };
    }

    var a = readVal('attack', p.attack, 14);
    var d = readVal('decay', p.decay, 60);
    var su = readVal('sustain', p.sustain, 84);
    var r = readVal('release', p.release, 52);
    var envRanges = {
      attack: readRange('attack', p.attack, 0, 127),
      decay: readRange('decay', p.decay, 0, 127),
      sustain: readRange('sustain', p.sustain, 0, 127),
      release: readRange('release', p.release, 0, 127)
    };

    var hasDelay = Boolean(p.delay) || roles.delay !== undefined;
    var hasHold = Boolean(p.hold) || roles.hold !== undefined;
    var stParamKey = p.sustain_time || p.sustainTime || '';
    var hasSustainTime = Boolean(stParamKey) || roles.sustain_time !== undefined || roles.sustainTime !== undefined;

    if (hasDelay || hasHold) {
      var dlyVal = hasDelay ? readVal('delay', p.delay, 0) : 0;
      var hldVal = hasHold ? readVal('hold', p.hold, 0) : 0;
      envRanges.delay = readRange('delay', p.delay, 0, 127);
      envRanges.hold = readRange('hold', p.hold, 0, 127);
      var dahParts = [];
      if (hasDelay) { dahParts.push('DL ' + Math.round(dlyVal)); }
      dahParts.push('A ' + Math.round(a));
      if (hasHold) { dahParts.push('H ' + Math.round(hldVal)); }
      dahParts.push('D ' + Math.round(d));
      dahParts.push('S ' + Math.round(su));
      dahParts.push('R ' + Math.round(r));
      return {
        a: a,
        d: d,
        su: su,
        r: r,
        envOpts: {
          mode: 'dahdsr',
          delay: hasDelay ? dlyVal : undefined,
          hold: hasHold ? hldVal : undefined,
          ranges: envRanges
        },
        readoutTxt: dahParts.join(' · ')
      };
    }

    if (hasSustainTime) {
      var stRoleKey = p.sustain_time ? 'sustain_time' : 'sustainTime';
      var stRange = readRange(stRoleKey, stParamKey, 0, 127);
      var stDefault = stRange.min < 0 ? 0 : Math.round((stRange.min + stRange.max) * 0.5);
      var stVal = readVal(stRoleKey, stParamKey, stDefault);
      envRanges.sustain_time = stRange;
      envRanges.sustainTime = stRange;
      return {
        a: a,
        d: d,
        su: su,
        r: r,
        envOpts: {
          mode: 'adstr',
          sustainTime: stVal,
          ranges: envRanges
        },
        readoutTxt: 'A ' + Math.round(a) + ' · D ' + Math.round(d) + ' · S ' + Math.round(su) + ' · ST ' + Math.round(stVal) + ' · R ' + Math.round(r)
      };
    }

    var envPrefix = '';
    if (typeof p.decay === 'string' && p.decay.lastIndexOf('.') > 0) {
      envPrefix = p.decay.slice(0, p.decay.lastIndexOf('.') + 1);
    }
    var d2Key = p.decay2 || (envPrefix && lookupParamSpec(store, envPrefix + 'decay2') ? (envPrefix + 'decay2') : '');
    var s2Key = p.sustain2 || (envPrefix && lookupParamSpec(store, envPrefix + 'sustain2') ? (envPrefix + 'sustain2') : '');
    if (d2Key && s2Key) {
      var d2Val = readVal('decay2', d2Key, 50);
      var s2Val = readVal('sustain2', s2Key, su);
      envRanges.decay2 = readRange('decay2', d2Key, 0, 127);
      envRanges.sustain2 = readRange('sustain2', s2Key, 0, 127);
      return {
        a: a,
        d: d,
        su: su,
        r: r,
        envOpts: {
          mode: 'ads1ds2r',
          decay2: d2Val,
          sustain2: s2Val,
          ranges: envRanges
        },
        readoutTxt: 'A ' + Math.round(a) + ' · D1 ' + Math.round(d) + ' · S1 ' + Math.round(su) +
          ' · D2 ' + Math.round(d2Val) + ' · S2 ' + Math.round(s2Val) + ' · R ' + Math.round(r)
      };
    }

    return {
      a: a,
      d: d,
      su: su,
      r: r,
      envOpts: {
        mode: 'adsr',
        ranges: envRanges
      },
      readoutTxt: 'A ' + Math.round(a) + ' · D ' + Math.round(d) + ' · S ' + Math.round(su) + ' · R ' + Math.round(r)
    };
  }

  function deriveLiveModRoutes(store, synth, displayParams, overrideIdx, overrideVal) {
    var fallbackRoutes = (synth && Array.isArray(synth.modRoutes)) ? synth.modRoutes : [];
    if (!store) {
      return fallbackRoutes;
    }

    var paramList = [];
    var synthId = (synth && synth.id) ? synth.id : store.instId;
    if (typeof store.getSchemaParameters === 'function') {
      paramList = store.getSchemaParameters(synthId) || [];
    } else if (typeof store.getEffectiveControls === 'function') {
      paramList = store.getEffectiveControls(synthId, { includeExtra: true }) || [];
    } else if (synth && Array.isArray(synth.controls)) {
      paramList = synth.controls;
    }

    var groups = {};
    var groupOrder = [];
    var slotRe = /(?:^|\.)((?:vp|mod|cord|matrix|slot)\d+)\.(source|src|(?:dest|dst|destination)(\d*)|(?:intensity|amount|amt|depth)(\d*))$/i;
    var i;
    function ensureSubTarget(grpObj, subIdx) {
      var k = subIdx || '1';
      if (!grpObj.targets[k]) {
        grpObj.targets[k] = { subOrder: parseInt(k, 10) || 1 };
        grpObj.targetKeys.push(k);
      }
      return grpObj.targets[k];
    }
    for (i = 0; i < paramList.length; i++) {
      var item = paramList[i];
      if (!item) { continue; }
      var pid = String(item.id || item.wireParamId || item.key || '');
      var m = slotRe.exec(pid);
      if (!m) { continue; }
      var slotPrefix = pid.slice(0, pid.lastIndexOf('.')).toLowerCase();
      var field = m[2].toLowerCase();
      if (!groups[slotPrefix]) {
        groups[slotPrefix] = { orderNum: parseInt(m[1].replace(/[^0-9]+/g, ''), 10) || 0, prefix: slotPrefix, targets: {}, targetKeys: [] };
        groupOrder.push(slotPrefix);
      }
      if (field === 'source' || field === 'src') {
        groups[slotPrefix].srcId = pid;
      } else if (/^(?:dest|dst|destination)/.test(field)) {
        ensureSubTarget(groups[slotPrefix], m[3] || '1').dstId = pid;
      } else {
        ensureSubTarget(groups[slotPrefix], m[4] || '1').amtId = pid;
      }
    }

    /* Also accept explicit triples on display.params (e.g. mod1_src / mod1_dst / mod1_amt) */
    if (displayParams && typeof displayParams === 'object') {
      var dpKeys = Object.keys(displayParams);
      var explicitRe = /^([a-z0-9_]+)[._](source|src|(?:dest|dst|destination)(\d*)|(?:intensity|amount|amt|depth)(\d*))$/i;
      for (i = 0; i < dpKeys.length; i++) {
        var rk = dpKeys[i];
        var refId = displayParams[rk];
        if (typeof refId !== 'string' || refId.indexOf('meta.') === 0) { continue; }
        var em = explicitRe.exec(rk);
        if (!em) { continue; }
        var egKey = 'explicit:' + em[1].toLowerCase();
        var ef = em[2].toLowerCase();
        if (!groups[egKey]) {
          groups[egKey] = { orderNum: parseInt(em[1].replace(/[^0-9]+/g, ''), 10) || 0, prefix: egKey, targets: {}, targetKeys: [] };
          groupOrder.push(egKey);
        }
        if (ef === 'source' || ef === 'src') { groups[egKey].srcId = refId; }
        else if (/^(?:dest|dst|destination)/.test(ef)) { ensureSubTarget(groups[egKey], em[3] || '1').dstId = refId; }
        else { ensureSubTarget(groups[egKey], em[4] || '1').amtId = refId; }
      }
    }

    var completeRoutesSpec = [];
    var sortedGroupKeys = groupOrder.slice();
    sortedGroupKeys.sort(function (ka, kb) {
      var a = groups[ka];
      var b = groups[kb];
      if (a.orderNum !== b.orderNum) { return a.orderNum - b.orderNum; }
      return a.prefix < b.prefix ? -1 : (a.prefix > b.prefix ? 1 : 0);
    });
    for (i = 0; i < sortedGroupKeys.length; i++) {
      var grp = groups[sortedGroupKeys[i]];
      if (!grp || !grp.srcId) { continue; }
      var tKeys = grp.targetKeys.slice();
      tKeys.sort(function (ta, tb) {
        return grp.targets[ta].subOrder - grp.targets[tb].subOrder;
      });
      for (var ti = 0; ti < tKeys.length; ti++) {
        var tgt = grp.targets[tKeys[ti]];
        if (tgt && tgt.dstId && tgt.amtId) {
          completeRoutesSpec.push({ srcId: grp.srcId, dstId: tgt.dstId, amtId: tgt.amtId });
        }
      }
    }
    if (completeRoutesSpec.length === 0) {
      return fallbackRoutes;
    }

    function resolveEnumText(paramId, numVal) {
      var sp = lookupParamSpec(store, paramId);
      if (sp && Array.isArray(sp.enum_values) && sp.enum_values.length > 0) {
        var minV = typeof sp.min === 'number' ? sp.min : 0;
        var idx = Math.round(numVal) - minV;
        if (idx >= 0 && idx < sp.enum_values.length) {
          return String(sp.enum_values[idx]);
        }
      }
      return String(Math.round(numVal));
    }

    function isOffEndpoint(label) {
      var low = String(label || '').replace(/^\s+|\s+$/g, '').toLowerCase();
      return !low || low === 'off' || low === 'none' || low === '---' || low === 'disabled';
    }

    var activeRoutes = [];
    for (i = 0; i < completeRoutesSpec.length; i++) {
      var cg = completeRoutesSpec[i];
      var srcVal = Number(resolveParamFromStore(store, cg.srcId, overrideIdx, overrideVal, 0));
      var dstVal = Number(resolveParamFromStore(store, cg.dstId, overrideIdx, overrideVal, 0));
      var amtRaw = Number(resolveParamFromStore(store, cg.amtId, overrideIdx, overrideVal, 0));
      var amtSpec = lookupParamSpec(store, cg.amtId);
      var amtSigned = Math.round(amtRaw);
      if (amtSpec && amtSpec.min === 0 && amtSpec.max === 127 && /amount|intensity|amt|depth/i.test(cg.amtId) && amtSpec.defaultValue === 64) {
        amtSigned = Math.round(amtRaw) - 64;
      }
      if (isNaN(amtSigned) || amtSigned === 0) {
        continue;
      }
      var srcLabel = resolveEnumText(cg.srcId, srcVal);
      var dstLabel = resolveEnumText(cg.dstId, dstVal);
      if (isOffEndpoint(srcLabel) || isOffEndpoint(dstLabel)) {
        continue;
      }
      activeRoutes.push({
        src: srcLabel,
        dst: dstLabel,
        amt: amtSigned
      });
    }
    return activeRoutes;
  }

  function resolveParamFromStore(store, paramKey, overrideIdx, overrideVal, fallback) {
    if (!paramKey) {
      return fallback;
    }
    if (paramKey === 'meta.patch_name') {
      if (store && typeof store.getPatchState === 'function') {
        var ps = store.getPatchState();
        return (ps && ps.patchName) ? ps.patchName : 'Init Patch';
      }
      return fallback;
    }
    if (paramKey === 'meta.active_param_readout') {
      if (overrideIdx !== undefined && overrideIdx !== null && overrideIdx >= 0 && overrideVal !== undefined) {
        var nm = (store && typeof store.getControlName === 'function') ? store.getControlName(overrideIdx) : ('P' + (overrideIdx + 1));
        return nm + ': ' + overrideVal;
      }
      return fallback;
    }
    if (store && typeof store.getParamSlotByKey === 'function') {
      var slot = store.getParamSlotByKey(paramKey);
      if (slot !== null && slot !== undefined && slot >= 0) {
        if (overrideIdx !== undefined && overrideIdx !== null && Number(slot) === Number(overrideIdx) && overrideVal !== undefined) {
          return Number(overrideVal);
        }
        if (typeof store.getParamValue === 'function') {
          return Number(store.getParamValue(slot));
        }
      }
    }
    if (store && typeof store.getParamValueByKey === 'function') {
      var byKey = store.getParamValueByKey(paramKey);
      if (byKey !== undefined && byKey !== null && !isNaN(Number(byKey))) {
        return Number(byKey);
      }
    }
    return fallback;
  }

  function updateDisplaysLive(containerEl, store, panelSpec, themeId, overrideIdx, overrideVal) {
    if (!containerEl || !store) {
      return;
    }
    var synth = (typeof store.getSynth === 'function') ? store.getSynth() : null;
    var displays = containerEl.querySelectorAll('[data-sm-display-type]');
    for (var i = 0; i < displays.length; i++) {
      var el = displays[i];
      var dType = el.getAttribute('data-sm-display-type');
      var params = {};
      try {
        params = JSON.parse(el.getAttribute('data-sm-display-params') || '{}');
      } catch (e) {
        params = {};
      }
      var wrap = el.querySelector('[data-sm-disp-svg-wrap="1"]');
      var readoutEl = el.querySelector('[data-sm-disp-readout="1"]');
      var isCompact = el.getAttribute('data-sm-compact') === '1';

      if (dType === 'curve_filter') {
        var fc = Number(resolveParamFromStore(store, params.cutoff, overrideIdx, overrideVal, 76));
        var q = Number(resolveParamFromStore(store, params.resonance, overrideIdx, overrideVal, 44));
        if (wrap && typeof Components.renderFilterCurveSvg === 'function') {
          wrap.innerHTML = Components.renderFilterCurveSvg(fc, q, themeId || 'hardware', isCompact);
        }
        if (readoutEl) {
          var showHz = el.getAttribute('data-sm-show-hz') !== '0';
          readoutEl.textContent = showHz ? (formatFreqHz(fc) + ' · Q ' + Math.round(q)) : ('Cut ' + Math.round(fc) + ' · Q ' + Math.round(q));
        }
      } else if (dType === 'curve_env') {
        var envModel = buildEnvDisplayModel(params, null, null, store, overrideIdx, overrideVal);
        if (wrap && typeof Components.renderEnvSvg === 'function') {
          wrap.innerHTML = Components.renderEnvSvg(
            envModel.a,
            envModel.d,
            envModel.su,
            envModel.r,
            themeId || 'hardware',
            isCompact,
            envModel.envOpts
          );
        }
        if (readoutEl) {
          readoutEl.textContent = envModel.readoutTxt;
        }
      } else if (dType === 'lcd_2line') {
        var l1El = el.querySelector('[data-sm-lcd-line="1"]');
        var l2El = el.querySelector('[data-sm-lcd-line="2"]');
        if (l1El && params.line1) {
          var nextL1 = resolveParamFromStore(store, params.line1, overrideIdx, overrideVal, l1El.textContent);
          l1El.textContent = String(nextL1).slice(0, 20);
        }
        if (l2El && params.line2) {
          var nextL2 = resolveParamFromStore(store, params.line2, overrideIdx, overrideVal, l2El.textContent);
          l2El.textContent = String(nextL2).slice(0, 20);
        }
      } else if (dType === 'seven_seg') {
        var sv = resolveParamFromStore(store, params.value, overrideIdx, overrideVal, null);
        if (sv !== null) {
          var digits = parseInt(el.getAttribute('data-sm-digits') || '3', 10) || 3;
          var ledColor = el.getAttribute('data-sm-led-color') || 'red';
          var segTitle = el.getAttribute('data-sm-title') || '';
          var segSpec = lookupParamSpec(store, params.value);
          var fmtSv = formatSevenSegValue(sv, params.value, segSpec, digits);
          el.innerHTML = renderSevenSegHtml(fmtSv, { digits: digits, ledColor: ledColor, title: segTitle });
        }
      } else if (dType === 'fm_algo') {
        var algoRaw = Number(resolveParamFromStore(store, params.algo, overrideIdx, overrideVal, 1));
        var algoSpec = lookupParamSpec(store, params.algo);
        var domOps = parseInt(el.getAttribute('data-sm-fm-ops') || '0', 10);
        var domZero = el.getAttribute('data-sm-fm-zero-based') === '1';
        var fmCfg = algoSpec
          ? resolveFmDisplayConfig({ ops: domOps === 6 ? 6 : undefined, zeroBased: domZero }, algoSpec, params.algo, algoRaw)
          : { ops: domOps === 6 ? 6 : (algoRaw > 8 ? 6 : 4), zeroBased: domZero };
        var fmResolved = resolveFmAlgoNumber(algoRaw, fmCfg);
        if (wrap) {
          wrap.innerHTML = renderFmAlgoSvg(algoRaw, fmCfg);
        }
        if (readoutEl) {
          readoutEl.textContent = 'ALG ' + fmResolved.algoNum;
        }
      } else if (dType === 'mod_matrix') {
        if (typeof Components.renderModMatrixHtml === 'function') {
          var mmRoutes = deriveLiveModRoutes(store, synth, params, overrideIdx, overrideVal);
          var mmVariant = el.getAttribute('data-sm-mm-variant') || 'compact';
          var mmTitle = el.getAttribute('data-sm-mm-title') || '';
          el.innerHTML = Components.renderModMatrixHtml(mmRoutes, {
            variant: mmVariant,
            title: mmTitle,
            hideTitle: !mmTitle
          });
        }
      }
    }
  }

  Components.renderLcd2LineHtml = renderLcd2LineHtml;
  Components.renderSevenSegHtml = renderSevenSegHtml;
  Components.renderFmAlgoSvg = renderFmAlgoSvg;
  Components.renderPatchBayHtml = renderPatchBayHtml;
  Components.renderDisplayControlHtml = renderDisplayControlHtml;
  Components.renderSectionFrameHtml = renderSectionFrameHtml;
  Components.renderTabGroupHtml = renderTabGroupHtml;
  Components.bindTabGroups = bindTabGroups;
  Components.deriveLiveModRoutes = deriveLiveModRoutes;
  Components.updateDisplaysLive = updateDisplaysLive;
})(window);
