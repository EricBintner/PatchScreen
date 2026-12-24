(function (window) {
  'use strict';

  var SynthMod = window.SynthMod = window.SynthMod || {};
  var Components = SynthMod.Components = SynthMod.Components || {};
  var Dom = SynthMod.Dom || {};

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
    var digits = Math.max(2, Math.min(5, Number(o.digits || 3)));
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
   * 3. FM Operator Algorithm Topology SVG (TX81Z 4-op 1..8)
   * ========================================================================== */
  var FM_ALGOS_4OP = {
    1: { nodes: [{ id: 4, x: 24, y: 18, c: false }, { id: 3, x: 58, y: 18, c: false }, { id: 2, x: 92, y: 18, c: false }, { id: 1, x: 126, y: 18, c: true }], edges: [[4, 3], [3, 2], [2, 1]], fb: 4 },
    2: { nodes: [{ id: 4, x: 30, y: 10, c: false }, { id: 3, x: 30, y: 34, c: false }, { id: 2, x: 75, y: 22, c: false }, { id: 1, x: 120, y: 22, c: true }], edges: [[4, 2], [3, 2], [2, 1]], fb: 4 },
    3: { nodes: [{ id: 4, x: 30, y: 10, c: false }, { id: 3, x: 75, y: 10, c: false }, { id: 2, x: 75, y: 34, c: false }, { id: 1, x: 120, y: 22, c: true }], edges: [[4, 3], [3, 1], [2, 1]], fb: 4 },
    4: { nodes: [{ id: 4, x: 30, y: 12, c: false }, { id: 3, x: 75, y: 12, c: false }, { id: 2, x: 75, y: 34, c: false }, { id: 1, x: 120, y: 22, c: true }], edges: [[4, 3], [3, 2], [2, 1]], fb: 4 },
    5: { nodes: [{ id: 4, x: 45, y: 11, c: false }, { id: 3, x: 95, y: 11, c: true }, { id: 2, x: 45, y: 33, c: false }, { id: 1, x: 95, y: 33, c: true }], edges: [[4, 3], [2, 1]], fb: 4 },
    6: { nodes: [{ id: 4, x: 42, y: 22, c: false }, { id: 3, x: 100, y: 9, c: true }, { id: 2, x: 100, y: 22, c: true }, { id: 1, x: 100, y: 35, c: true }], edges: [[4, 3], [4, 2], [4, 1]], fb: 4 },
    7: { nodes: [{ id: 4, x: 45, y: 11, c: false }, { id: 3, x: 95, y: 11, c: true }, { id: 2, x: 95, y: 25, c: true }, { id: 1, x: 95, y: 39, c: true }], edges: [[4, 3]], fb: 4 },
    8: { nodes: [{ id: 4, x: 24, y: 22, c: true }, { id: 3, x: 58, y: 22, c: true }, { id: 2, x: 92, y: 22, c: true }, { id: 1, x: 126, y: 22, c: true }], edges: [], fb: 4 }
  };

  function renderFmAlgoSvg(algoNum, opts) {
    var num = Math.round(Number(algoNum));
    if (isNaN(num) || num < 1) { num = 1; }
    var algoIdx = ((num - 1) % 8) + 1;
    var spec = FM_ALGOS_4OP[algoIdx];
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
    var fbNode = nodeMap[spec.fb];
    var fbHtml = fbNode
      ? '<rect x="' + (fbNode.x - 12) + '" y="' + (fbNode.y - 12) + '" width="12" height="10" rx="2" fill="none" class="sm-hw-fm-fb" />'
      : '';
    var nodesHtml = '';
    for (i = 0; i < spec.nodes.length; i++) {
      var nd = spec.nodes[i];
      var cls = nd.c ? 'sm-hw-fm-carrier' : 'sm-hw-fm-mod';
      nodesHtml += '<g class="' + cls + '">' +
        '<rect x="' + (nd.x - 9) + '" y="' + (nd.y - 8) + '" width="18" height="16" rx="2" />' +
        '<text x="' + nd.x + '" y="' + (nd.y + 4) + '" text-anchor="middle" font-size="9" font-weight="700">' + nd.id + '</text>' +
        '</g>';
    }
    return '' +
      '<svg class="sm-hw-fm-svg" data-sm-fm-svg="1" viewBox="0 0 150 48" preserveAspectRatio="xMidYMid meet" ' +
      'role="img" aria-label="FM Algorithm ' + num + '">' +
      '<rect x="0" y="0" width="150" height="48" rx="3" class="sm-hw-fm-bg" />' +
      fbHtml +
      edgesHtml +
      nodesHtml +
      '<text x="6" y="43" font-size="7.5" class="sm-hw-fm-label">ALG ' + num + '</text>' +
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
        var jRole = jk.role || 'neutral';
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
      var sv = ls.value !== undefined ? ls.value : readRoleVal(byRole, 'value', 0);
      return '<div class="sm-hw-disp sm-hw-disp-7seg" data-sm-display-type="seven_seg" data-sm-display-id="' + dispId + '" data-sm-display-params="' + paramsJson + '" data-sm-digits="' + Number(s.digits || 3) + '" data-sm-led-color="' + esc(s.ledColor || 'red') + '">' +
        renderSevenSegHtml(sv, { digits: s.digits || 3, title: s.title, ledColor: s.ledColor || 'red' }) +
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
      var a = readRoleVal(byRole, 'attack', 14);
      var d = readRoleVal(byRole, 'decay', 60);
      var su = readRoleVal(byRole, 'sustain', 84);
      var r = readRoleVal(byRole, 'release', 52);
      var envSvg = (typeof Components.renderEnvSvg === 'function')
        ? Components.renderEnvSvg(a, d, su, r, themeId || 'hardware', isCompact)
        : '';
      var envTxt = 'A ' + Math.round(a) + ' · D ' + Math.round(d) + ' · S ' + Math.round(su) + ' · R ' + Math.round(r);
      return '<div class="sm-hw-disp sm-hw-disp-curve" data-sm-display-type="curve_env" data-sm-display-id="' + dispId + '" data-sm-display-params="' + paramsJson + '" data-sm-compact="' + (isCompact ? '1' : '0') + '">' +
        '<div class="sm-hw-disp-head"><span class="sm-hw-disp-title">' + esc(s.title || 'ENVELOPE') + '</span>' +
        '<span class="sm-hw-disp-readout" data-sm-disp-readout="1">' + esc(envTxt) + '</span></div>' +
        '<div class="sm-hw-disp-well" data-sm-disp-svg-wrap="1">' + envSvg + '</div>' +
        '</div>';
    }

    if (dispStyle === 'fm_algo') {
      var algo = readRoleVal(byRole, 'algo', ls.value !== undefined ? ls.value : 1);
      return '<div class="sm-hw-disp sm-hw-disp-fm" data-sm-display-type="fm_algo" data-sm-display-id="' + dispId + '" data-sm-display-params="' + paramsJson + '">' +
        '<div class="sm-hw-disp-head"><span class="sm-hw-disp-title">' + esc(s.title || 'FM ALGO') + '</span>' +
        '<span class="sm-hw-disp-readout" data-sm-disp-readout="1">ALG ' + Math.round(algo) + '</span></div>' +
        '<div class="sm-hw-disp-well" data-sm-disp-svg-wrap="1">' + renderFmAlgoSvg(algo) + '</div>' +
        '</div>';
    }

    if (dispStyle === 'mod_matrix') {
      var routes = Array.isArray(ls.modRoutes) ? ls.modRoutes : [];
      var mmHtml = (typeof Components.renderModMatrixHtml === 'function')
        ? Components.renderModMatrixHtml(routes, { variant: s.variant || 'compact', title: s.title || '', hideTitle: !s.title })
        : '';
      return '<div class="sm-hw-disp sm-hw-disp-mm" data-sm-display-type="mod_matrix" data-sm-display-id="' + dispId + '" data-sm-display-params="' + paramsJson + '">' +
        mmHtml +
        '</div>';
    }

    return '<div class="sm-hw-disp sm-hw-disp-unknown">' + esc(s.title || dispStyle) + '</div>';
  }

  /* ==========================================================================
   * 5. Section Frame & Tab Group Framing Containers (CSS Grid Level 1)
   * ========================================================================== */
  function renderSectionFrameHtml(sectionSpec, innerHtml, opts) {
    var s = sectionSpec || {};
    var o = opts || {};
    var secId = s.id ? String(s.id) : 'section';
    var title = s.title ? String(s.title) : '';
    var accent = (s.accent === 'tone' || s.accent === 'mod' || s.accent === 'space') ? s.accent : 'neutral';
    var grid = s.grid || {};
    var cols = Math.max(1, Math.min(24, Number(grid.cols || 4)));
    var colSpan = Math.max(1, Math.min(24, Number(s.colSpan || 4)));
    var rowSpan = Math.max(1, Number(s.rowSpan || 1));

    var outerStyle = '';
    if (s.col && Number(s.col) >= 1) {
      outerStyle += 'grid-column:' + Math.round(Number(s.col)) + ' / span ' + colSpan + ';';
    } else {
      outerStyle += 'grid-column:span ' + colSpan + ';';
    }
    if (s.row && Number(s.row) >= 1) {
      outerStyle += 'grid-row:' + Math.round(Number(s.row)) + (rowSpan > 1 ? (' / span ' + rowSpan) : '') + ';';
    } else if (rowSpan > 1) {
      outerStyle += 'grid-row:span ' + rowSpan + ';';
    }

    var bodyStyle = 'display:grid;grid-template-columns:repeat(' + cols + ', minmax(0, 1fr));grid-gap:' + (o.gridGap || '8px') + ';';

    var cls = 'sm-hw-section sm-hw-sec-accent-' + accent;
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
    var colSpan = Math.max(1, Math.min(24, Number(tg.colSpan || 12)));
    var rowSpan = Math.max(1, Number(tg.rowSpan || 1));

    var outerStyle = '';
    if (tg.col && Number(tg.col) >= 1) {
      outerStyle += 'grid-column:' + Math.round(Number(tg.col)) + ' / span ' + colSpan + ';';
    } else {
      outerStyle += 'grid-column:span ' + colSpan + ';';
    }
    if (tg.row && Number(tg.row) >= 1) {
      outerStyle += 'grid-row:' + Math.round(Number(tg.row)) + (rowSpan > 1 ? (' / span ' + rowSpan) : '') + ';';
    } else if (rowSpan > 1) {
      outerStyle += 'grid-row:span ' + rowSpan + ';';
    }

    var stripHtml = '<div class="sm-hw-tab-strip" role="tablist" aria-label="' + esc(tg.title || groupId) + '">';
    var panelsHtml = '';
    for (var i = 0; i < tabs.length; i++) {
      var tab = tabs[i] || {};
      var tid = String(tab.id || ('tab_' + i));
      var isSel = tid === active;
      stripHtml += '<button type="button" class="sm-hw-tab-btn' + (isSel ? ' is-active' : '') + '" ' +
        'role="tab" aria-selected="' + (isSel ? 'true' : 'false') + '" ' +
        'tabindex="' + (isSel ? '0' : '-1') + '" ' +
        'data-sm-tab-btn="' + esc(tid) + '">' +
        esc(tab.label || tid) +
        '</button>';
      panelsHtml += '<div class="sm-hw-tab-panel' + (isSel ? ' is-active' : '') + '" ' +
        'role="tabpanel" data-sm-tab-panel="' + esc(tid) + '"' + (isSel ? '' : ' style="display:none;"') + '>' +
        (bodies[tid] || '') +
        '</div>';
    }
    stripHtml += '</div>';

    return '' +
      '<section class="sm-hw-tab-group" data-sm-tab-group="' + esc(groupId) + '" style="' + outerStyle + '">' +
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
      if (overrideIdx !== undefined && overrideIdx !== null && overrideVal !== undefined) {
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
        var a = Number(resolveParamFromStore(store, params.attack, overrideIdx, overrideVal, 14));
        var d = Number(resolveParamFromStore(store, params.decay, overrideIdx, overrideVal, 60));
        var su = Number(resolveParamFromStore(store, params.sustain, overrideIdx, overrideVal, 84));
        var r = Number(resolveParamFromStore(store, params.release, overrideIdx, overrideVal, 52));
        if (wrap && typeof Components.renderEnvSvg === 'function') {
          wrap.innerHTML = Components.renderEnvSvg(a, d, su, r, themeId || 'hardware', isCompact);
        }
        if (readoutEl) {
          readoutEl.textContent = 'A ' + Math.round(a) + ' · D ' + Math.round(d) + ' · S ' + Math.round(su) + ' · R ' + Math.round(r);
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
          el.innerHTML = renderSevenSegHtml(sv, { digits: digits, ledColor: ledColor });
        }
      } else if (dType === 'fm_algo') {
        var algo = Number(resolveParamFromStore(store, params.algo, overrideIdx, overrideVal, 1));
        if (wrap) {
          wrap.innerHTML = renderFmAlgoSvg(algo);
        }
        if (readoutEl) {
          readoutEl.textContent = 'ALG ' + Math.round(algo);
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
  Components.updateDisplaysLive = updateDisplaysLive;
})(window);
