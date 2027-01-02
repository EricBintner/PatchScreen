(function (window) {
  'use strict';

  var PatchScreen = window.PatchScreen = window.PatchScreen || {};
  var Components = PatchScreen.Components = PatchScreen.Components || {};
  var Dom = PatchScreen.Dom || {};

  var START_DEG = -135;
  var SWEEP_DEG = 270;
  var gradSeq = 0;

  function normalizeTheme(themeId) {
    var t = String(themeId || '').toLowerCase();
    if (t === 'metal' || t === 'braun') {
      return 'metal';
    }
    if (t === 'vector') {
      return 'vector';
    }
    return 'hardware';
  }

  var THEME_KNOB_STYLE = {
    hardware: {
      track: '#2B2E36',
      tick: '#595E6A',
      tickMajor: '#EAB308',
      capTop: '#2B2E36',
      capBot: '#14161B',
      rim: '#0A0B0E',
      ring: '#3C404B',
      pointer: '#FAF8F5',
      ghost: '#F2B84B',
      mod: '#4EA8DE',
      accent: '#EAB308',
      shadow: 'rgba(0,0,0,0.46)'
    },
    metal: {
      track: '#8D95A0',
      tick: '#58606B',
      tickMajor: '#1E2228',
      skirtLight: '#E6EAF0',
      skirtMid: '#8F97A2',
      skirtEnd: '#CFD5DD',
      capTop: '#2A2F37',
      capBot: '#171A1F',
      rim: '#626A75',
      ring: '#454C56',
      pointer: '#D94E28',
      ghost: '#B36F2E',
      mod: '#2F6F8F',
      accent: '#D94E28',
      shadow: 'rgba(0,0,0,0.32)'
    },
    vector: {
      track: '#1C6B3A',
      tick: '#1C6B3A',
      tickMajor: '#39E575',
      ring: '#39E575',
      pointer: '#39E575',
      node: '#8AFFB0',
      ghost: '#8AFFB0',
      mod: '#8AFFB0',
      accent: '#39E575',
      bg: '#050806'
    }
  };

  function escapeHtml(value) {
    if (typeof Dom.escapeHtml === 'function') {
      return Dom.escapeHtml(value);
    }
    if (value === null || value === undefined) {
      return '';
    }
    return String(value)
      .replace(/&/g, '&amp;')
      .replace(/</g, '&lt;')
      .replace(/>/g, '&gt;')
      .replace(/"/g, '&quot;')
      .replace(/'/g, '&#39;');
  }

  function clampVal(v, min, max) {
    var lo = (min === null || min === undefined || isNaN(Number(min))) ? 0 : Number(min);
    var hi = (max === null || max === undefined || isNaN(Number(max))) ? 127 : Number(max);
    if (hi < lo) {
      var tmp = lo;
      lo = hi;
      hi = tmp;
    }
    if (typeof Dom.clamp === 'function') {
      return Math.round(Dom.clamp(v, lo, hi));
    }
    var n = Math.round(Number(v));
    if (isNaN(n)) {
      return lo;
    }
    if (n < lo) {
      return lo;
    }
    if (n > hi) {
      return hi;
    }
    return n;
  }

  function resolveKnobSizePx(size, sizePx) {
    var explicitPx = Number(sizePx);
    if (!isNaN(explicitPx) && explicitPx > 0) {
      return Math.round(explicitPx);
    }
    if (size === 'sm') {
      return 44;
    }
    if (size === 'md') {
      return 58;
    }
    if (size === 'lg') {
      return 72;
    }
    var n = Number(size);
    if (!isNaN(n) && n > 0) {
      return Math.round(n);
    }
    return 64;
  }

  function normalizeStyle(style) {
    var s = String(style || '').toLowerCase();
    if (s === 'pointer' || s === 'miniknob' || s === 'encoder') {
      return s;
    }
    return 'skirted';
  }

  function normalizeMode(mode) {
    var m = String(mode || '').toLowerCase();
    if (m === 'bipolar' || m === 'stepped') {
      return m;
    }
    return 'unipolar';
  }

  function getRange(opts) {
    var o = opts || {};
    var min = (o.min === null || o.min === undefined || isNaN(Number(o.min))) ? 0 : Number(o.min);
    var max = (o.max === null || o.max === undefined || isNaN(Number(o.max))) ? 127 : Number(o.max);
    if (max < min) {
      return { min: max, max: min };
    }
    return { min: min, max: max };
  }

  function valNorm(v, min, max) {
    if (max === min) {
      return 0;
    }
    var n = (v - min) / (max - min);
    if (n < 0) { return 0; }
    if (n > 1) { return 1; }
    return n;
  }

  function getCenterVal(min, max) {
    if (min < 0 && max > 0) {
      return 0;
    }
    return (min + max) / 2;
  }

  function formatReadout(v, min, max, mode, unit, stopLabels) {
    if (Array.isArray(stopLabels) && stopLabels.length > 0) {
      var idx = Math.round(v - min);
      if (stopLabels.length !== (max - min + 1) && max > min) {
        idx = Math.round(valNorm(v, min, max) * (stopLabels.length - 1));
      }
      if (idx >= 0 && idx < stopLabels.length) {
        return String(stopLabels[idx]);
      }
    }
    var numStr = String(v);
    if (mode === 'bipolar' && min < 0 && max > 0 && v > 0) {
      numStr = '+' + numStr;
    }
    if (unit) {
      return numStr + ' ' + String(unit);
    }
    return numStr;
  }

  function parseStopLabelsAttr(raw) {
    if (!raw) {
      return null;
    }
    try {
      var parsed = JSON.parse(raw);
      return Array.isArray(parsed) ? parsed : null;
    } catch (e) {
      return null;
    }
  }

  function degToRad(deg) {
    return (deg - 90) * (Math.PI / 180);
  }

  function polar(cx, cy, r, deg) {
    var rad = degToRad(deg);
    return {
      x: cx + r * Math.cos(rad),
      y: cy + r * Math.sin(rad)
    };
  }

  function fmt(n) {
    return String(Math.round(n * 100) / 100);
  }

  function describeArc(cx, cy, r, startDeg, endDeg) {
    var delta = endDeg - startDeg;
    if (Math.abs(delta) < 0.1) {
      return '';
    }
    var a0 = delta >= 0 ? startDeg : endDeg;
    var a1 = delta >= 0 ? endDeg : startDeg;
    var span = a1 - a0;
    if (span >= 359.9) {
      span = 359.9;
      a1 = a0 + span;
    }
    var p0 = polar(cx, cy, r, a0);
    var p1 = polar(cx, cy, r, a1);
    var largeArc = span > 180 ? 1 : 0;
    return 'M' + fmt(p0.x) + ',' + fmt(p0.y) +
      ' A' + fmt(r) + ',' + fmt(r) + ' 0 ' + largeArc + ' 1 ' + fmt(p1.x) + ',' + fmt(p1.y);
  }

  function getKnobStyle(themeId) {
    var norm = normalizeTheme(themeId);
    return THEME_KNOB_STYLE[norm] || THEME_KNOB_STYLE.hardware;
  }

  function normalizeRole(role) {
    var r = String(role || '').toLowerCase();
    if (r === 'tone' || r === 'mod' || r === 'space' || r === 'neutral') {
      return r;
    }
    return 'tone';
  }

  function sanitizeColor(colorVal, fallback) {
    if (colorVal !== null && colorVal !== undefined) {
      var s = String(colorVal).replace(/^\s+|\s+$/g, '');
      if (
        /^#[0-9a-f]{3,8}$/i.test(s) ||
        /^rgba?\(\s*\d{1,3}\s*,\s*\d{1,3}\s*,\s*\d{1,3}(?:\s*,\s*(?:0|1|0?\.\d+))?\s*\)$/i.test(s) ||
        /^hsla?\(\s*\d{1,3}\s*,\s*\d{1,3}%\s*,\s*\d{1,3}%(?:\s*,\s*(?:0|1|0?\.\d+))?\s*\)$/i.test(s) ||
        /^[a-z]{3,24}$/i.test(s)
      ) {
        return s;
      }
    }
    return fallback;
  }

  function getAccentColor(themeId, role, explicitAccent) {
    var fallback = Components.getRoleColor
      ? Components.getRoleColor(themeId, normalizeRole(role))
      : getKnobStyle(themeId).accent;
    if (explicitAccent) {
      return sanitizeColor(explicitAccent, fallback);
    }
    return fallback;
  }

  function renderTicks(cx, cy, size, style, isVector, opts) {
    var o = opts || {};
    var knobStyle = normalizeStyle(o.style);
    var mode = normalizeMode(o.mode);
    var stopLabels = Array.isArray(o.stopLabels) ? o.stopLabels : null;
    var range = getRange(o);
    var span = range.max - range.min;

    var tickOuterR = (size / 2) - 1.2;
    var tickInnerMinor = tickOuterR - (size <= 54 ? 2.6 : 3.4);
    var tickInnerMajor = tickOuterR - (size <= 54 ? 4.2 : 5.2);
    if (knobStyle === 'miniknob') {
      tickInnerMinor = tickOuterR - 2.2;
      tickInnerMajor = tickOuterR - 3.6;
    }

    var html = '';
    var ti;
    var tDeg;
    var isMajor;
    var tp0;
    var tp1;

    if (knobStyle === 'encoder') {
      var encR = (size / 2) - 2.2;
      for (ti = 0; ti < 12; ti++) {
        tDeg = (ti / 12) * 360;
        var ep = polar(cx, cy, encR, tDeg);
        html += '<circle cx="' + fmt(ep.x) + '" cy="' + fmt(ep.y) + '" r="' + (ti % 3 === 0 ? '1.3' : '0.9') + '" fill="' + (ti % 3 === 0 ? style.tickMajor : style.tick) + '" />';
      }
      return { html: html, tickInnerMajor: tickInnerMajor };
    }

    var steps = 10;
    if (mode === 'stepped') {
      if (stopLabels && stopLabels.length >= 2) {
        steps = stopLabels.length - 1;
      } else if (o.ticks && Number(o.ticks) >= 2) {
        steps = Math.round(Number(o.ticks)) - 1;
      } else if (span >= 1 && span <= 15) {
        steps = span;
      }
    }

    for (ti = 0; ti <= steps; ti++) {
      tDeg = START_DEG + (ti / steps) * SWEEP_DEG;
      isMajor = mode === 'stepped' ? true : (ti === 0 || (mode === 'bipolar' && ti === steps / 2) || ti === steps);
      if (mode === 'bipolar' && ti === Math.round(steps / 2)) {
        isMajor = true;
      }
      tp0 = polar(cx, cy, isMajor ? tickInnerMajor : tickInnerMinor, tDeg);
      tp1 = polar(cx, cy, tickOuterR, tDeg);
      html += '<line x1="' + fmt(tp0.x) + '" y1="' + fmt(tp0.y) + '" ' +
        'x2="' + fmt(tp1.x) + '" y2="' + fmt(tp1.y) + '" ' +
        'stroke="' + (isMajor ? style.tickMajor : style.tick) + '" ' +
        'stroke-width="' + (isVector ? '1' : (isMajor ? (mode === 'bipolar' && ti === Math.round(steps / 2) ? '1.8' : '1.4') : '1')) + '" ' +
        'stroke-linecap="' + (isVector ? 'butt' : 'round') + '" />';

      if (mode === 'stepped' && stopLabels && stopLabels.length >= 2 && stopLabels.length <= 6 && size >= 54) {
        var lblText = String(stopLabels[ti] || '').slice(0, 4);
        if (lblText) {
          var lp = polar(cx, cy, tickOuterR + 0.5, tDeg);
          var tx = lp.x;
          var ty = lp.y + (tDeg > -40 && tDeg < 40 ? -1.5 : 3);
          if (tx < cx - 3) {
            html += '<text x="' + fmt(tx) + '" y="' + fmt(ty) + '" text-anchor="end" font-size="6.5" font-family="ui-monospace, Menlo, monospace" fill="' + style.tickMajor + '" opacity="0.85">' + escapeHtml(lblText) + '</text>';
          } else if (tx > cx + 3) {
            html += '<text x="' + fmt(tx) + '" y="' + fmt(ty) + '" text-anchor="start" font-size="6.5" font-family="ui-monospace, Menlo, monospace" fill="' + style.tickMajor + '" opacity="0.85">' + escapeHtml(lblText) + '</text>';
          } else {
            html += '<text x="' + fmt(tx) + '" y="' + fmt(ty) + '" text-anchor="middle" font-size="6.5" font-family="ui-monospace, Menlo, monospace" fill="' + style.tickMajor + '" opacity="0.85">' + escapeHtml(lblText) + '</text>';
          }
        }
      }
    }

    if (mode === 'bipolar') {
      var notchP0 = polar(cx, cy, tickInnerMajor - 1.2, 0);
      var notchP1 = polar(cx, cy, tickOuterR + 0.6, 0);
      html += '<line x1="' + fmt(notchP0.x) + '" y1="' + fmt(notchP0.y) + '" ' +
        'x2="' + fmt(notchP1.x) + '" y2="' + fmt(notchP1.y) + '" ' +
        'stroke="' + style.tickMajor + '" stroke-width="1.8" stroke-linecap="round" />';
    }

    return { html: html, tickInnerMajor: tickInnerMajor };
  }

  function renderPointerShape(cx, cy, capR, valDeg, knobStyle, strokeColor, size, isVector) {
    var safeStroke = escapeHtml(sanitizeColor(strokeColor, '#FAF8F5'));
    if (knobStyle === 'pointer') {
      var tip = polar(cx, cy, Math.max(3, capR - 0.5), valDeg);
      var baseL = polar(cx, cy, Math.max(1.5, capR * 0.2), valDeg - 26);
      var baseR = polar(cx, cy, Math.max(1.5, capR * 0.2), valDeg + 26);
      return '<polygon points="' + fmt(tip.x) + ',' + fmt(tip.y) + ' ' + fmt(baseL.x) + ',' + fmt(baseL.y) + ' ' + fmt(baseR.x) + ',' + fmt(baseR.y) + '" ' +
        'fill="' + (isVector ? 'none' : safeStroke) + '" stroke="' + safeStroke + '" stroke-width="' + (isVector ? '1.3' : '0.6') + '" stroke-linejoin="round" />';
    }
    if (knobStyle === 'encoder') {
      var dimple = polar(cx, cy, Math.max(2.5, capR * 0.58), valDeg);
      return '<circle cx="' + fmt(dimple.x) + '" cy="' + fmt(dimple.y) + '" r="' + fmt(Math.max(1.8, size * 0.055)) + '" ' +
        'fill="' + (isVector ? 'none' : safeStroke) + '" stroke="' + safeStroke + '" stroke-width="' + (isVector ? '1.2' : '0.8') + '" />';
    }
    if (knobStyle === 'miniknob') {
      var mp0 = polar(cx, cy, Math.max(1.2, capR * 0.25), valDeg);
      var mp1 = polar(cx, cy, Math.max(2.5, capR - 0.8), valDeg);
      return '<line x1="' + fmt(mp0.x) + '" y1="' + fmt(mp0.y) + '" x2="' + fmt(mp1.x) + '" y2="' + fmt(mp1.y) + '" ' +
        'stroke="' + safeStroke + '" stroke-width="1.6" stroke-linecap="round" />';
    }
    var pInner = polar(cx, cy, Math.max(1.5, capR * 0.28), valDeg);
    var pOuter = polar(cx, cy, Math.max(3, capR - 1.1), valDeg);
    return '<line x1="' + fmt(pInner.x) + '" y1="' + fmt(pInner.y) + '" x2="' + fmt(pOuter.x) + '" y2="' + fmt(pOuter.y) + '" ' +
      'stroke="' + safeStroke + '" stroke-width="' + (size <= 54 ? '1.9' : '2.3') + '" stroke-linecap="round" />';
  }

  function resolveStrokeWidth(rawStroke, themeNorm, knobStyle, size) {
    var n = Number(rawStroke);
    if (!isNaN(n) && isFinite(n) && n > 0 && n <= 20) {
      return n;
    }
    return themeNorm === 'vector' ? 1.6 : (knobStyle === 'miniknob' ? 2.6 : (size <= 54 ? 3.2 : 3.8));
  }

  function renderKnobSvg(val, opts) {
    var o = opts || {};
    var range = getRange(o);
    var v = clampVal(val, range.min, range.max);
    var size = resolveKnobSizePx(o.size, o.sizePx);
    var knobStyle = normalizeStyle(o.style);
    var mode = normalizeMode(o.mode);
    var themeNorm = normalizeTheme(o.themeId);
    var style = getKnobStyle(themeNorm);
    var stroke = resolveStrokeWidth(o.stroke, themeNorm, knobStyle, size);
    var accent = escapeHtml(themeNorm === 'vector' ? style.accent : getAccentColor(themeNorm, o.role || 'tone', o.accent));
    var modAmt = Number(o.modAmt || 0);
    var ghostVal = (o.ghostVal === null || o.ghostVal === undefined) ? null : Number(o.ghostVal);
    var savedVal = (o.savedVal === null || o.savedVal === undefined) ? null : Number(o.savedVal);

    var cx = size / 2;
    var cy = size / 2;
    var endDeg = START_DEG + SWEEP_DEG;
    var norm = valNorm(v, range.min, range.max);
    var valDeg = START_DEG + norm * SWEEP_DEG;
    var centerVal = getCenterVal(range.min, range.max);
    var centerDeg = START_DEG + valNorm(centerVal, range.min, range.max) * SWEEP_DEG;
    var arcStartDeg = mode === 'bipolar' ? centerDeg : START_DEG;
    var hasArc = mode === 'bipolar' ? Math.abs(valDeg - centerDeg) > 0.5 : norm > 0.001;
    var ticks = renderTicks(cx, cy, size, style, themeNorm === 'vector', o);
    var hasGhost = ghostVal !== null && !isNaN(ghostVal) && ghostVal >= range.min && Math.abs(ghostVal - v) > Math.max(1, (range.max - range.min) * 0.015);
    var hasSaved = savedVal !== null && !isNaN(savedVal) && savedVal >= range.min && Math.abs(savedVal - v) > Math.max(0.5, (range.max - range.min) * 0.008);

    // === Skin 3: Retro Vector (Tektronix P31 hollow wireframe dial) ===
    if (themeNorm === 'vector') {
      var vOuterR = ticks.tickInnerMajor - (knobStyle === 'miniknob' ? 1.5 : 2);
      if (vOuterR < 9) { vOuterR = 9; }
      var vArcR = vOuterR;
      var vTrackPath = knobStyle === 'encoder' ? '' : describeArc(cx, cy, vArcR, START_DEG, endDeg);
      var vValPath = hasArc ? describeArc(cx, cy, vArcR, arcStartDeg, valDeg) : '';
      var vModHtml = '';
      if (!isNaN(modAmt) && Math.abs(modAmt) > 0) {
        var vModTarget = clampVal(v + modAmt, range.min, range.max);
        if (vModTarget !== v) {
          var vModD = describeArc(cx, cy, vArcR + 2.2, valDeg, START_DEG + valNorm(vModTarget, range.min, range.max) * SWEEP_DEG);
          if (vModD) {
            vModHtml = '<path d="' + vModD + '" fill="none" stroke="' + style.mod + '" stroke-width="1" stroke-dasharray="2,2" opacity="0.8"><title>Modulation range</title></path>';
          }
        }
      }
      var vSavedHtml = '';
      if (hasSaved) {
        var vsp = polar(cx, cy, vArcR, START_DEG + valNorm(clampVal(savedVal, range.min, range.max), range.min, range.max) * SWEEP_DEG);
        vSavedHtml = '<circle cx="' + fmt(vsp.x) + '" cy="' + fmt(vsp.y) + '" r="1.6" fill="' + style.node + '" opacity="0.5"><title>Saved value</title></circle>';
      }
      var vHubR = Math.max(2.4, size * 0.055);
      var vGhostHtml = '';
      if (hasGhost) {
        var vgp = polar(cx, cy, vArcR, START_DEG + valNorm(clampVal(ghostVal, range.min, range.max), range.min, range.max) * SWEEP_DEG);
        vGhostHtml = '<circle cx="' + fmt(vgp.x) + '" cy="' + fmt(vgp.y) + '" r="2.6" fill="' + style.bg + '" stroke="' + style.node + '" stroke-width="1"><title>Physical knob position</title></circle>';
      }
      return '' +
        '<svg class="sm-knob-svg sm-knob-vector sm-knob-style-' + knobStyle + ' sm-knob-mode-' + mode + '" data-sm-knob-svg="1" width="' + size + '" height="' + size + '" viewBox="0 0 ' + size + ' ' + size + '" aria-hidden="true">' +
        ticks.html +
        '<circle cx="' + fmt(cx) + '" cy="' + fmt(cy) + '" r="' + fmt(vOuterR) + '" fill="none" stroke="' + style.track + '" stroke-width="1" />' +
        (vTrackPath ? '<path d="' + vTrackPath + '" fill="none" stroke="' + style.track + '" stroke-width="1" />' : '') +
        (vValPath ? '<path d="' + vValPath + '" fill="none" stroke="' + style.accent + '" stroke-width="1.6" />' : '') +
        vModHtml +
        vSavedHtml +
        renderPointerShape(cx, cy, vOuterR, valDeg, knobStyle, style.pointer, size, true) +
        (knobStyle === 'encoder' ? '' : '<circle cx="' + fmt(cx) + '" cy="' + fmt(cy) + '" r="' + fmt(vHubR) + '" fill="' + style.bg + '" stroke="' + style.ring + '" stroke-width="1" />') +
        vGhostHtml +
        '</svg>';
    }

    var showMod = !isNaN(modAmt) && Math.abs(modAmt) > 0;
    var trackR = ticks.tickInnerMajor - (stroke * 0.65) - (showMod ? 2.6 : 1.5);
    if (trackR < 9) { trackR = 9; }
    var capR = Math.max(5.5, trackR - stroke * (knobStyle === 'miniknob' ? 0.72 : 0.95) - (knobStyle === 'skirted' ? 1.8 : 1.2));
    var innerRingR = Math.max(3, capR - (size <= 54 ? 2.8 : 3.5));

    var trackPath = knobStyle === 'encoder' ? '' : describeArc(cx, cy, trackR, START_DEG, endDeg);
    var valPath = hasArc ? describeArc(cx, cy, trackR, arcStartDeg, valDeg) : '';

    var modPathHtml = '';
    if (showMod) {
      var targetVal = clampVal(v + modAmt, range.min, range.max);
      if (targetVal !== v) {
        var modEndDeg = START_DEG + valNorm(targetVal, range.min, range.max) * SWEEP_DEG;
        var modR = trackR + stroke * 0.85 + 0.8;
        var modD = describeArc(cx, cy, modR, valDeg, modEndDeg);
        if (modD) {
          modPathHtml = '<path d="' + modD + '" fill="none" stroke="' + style.mod + '" stroke-width="1.8" stroke-linecap="round" opacity="0.78"><title>Modulation range</title></path>';
        }
      }
    }

    var savedHtml = '';
    if (hasSaved) {
      var sp = polar(cx, cy, trackR, START_DEG + valNorm(clampVal(savedVal, range.min, range.max), range.min, range.max) * SWEEP_DEG);
      savedHtml = '<circle cx="' + fmt(sp.x) + '" cy="' + fmt(sp.y) + '" r="1.9" fill="' + style.pointer + '" opacity="0.55"><title>Saved value</title></circle>';
    }

    var ghostHtml = '';
    if (hasGhost) {
      var clampedGhost = clampVal(ghostVal, range.min, range.max);
      var ghostDeg = START_DEG + valNorm(clampedGhost, range.min, range.max) * SWEEP_DEG;
      var gp = polar(cx, cy, trackR, ghostDeg);
      ghostHtml = '' +
        '<circle cx="' + fmt(gp.x) + '" cy="' + fmt(gp.y) + '" r="4" fill="' + style.ghost + '" fill-opacity="0.32" />' +
        '<circle cx="' + fmt(gp.x) + '" cy="' + fmt(gp.y) + '" r="2.4" fill="' + style.ghost + '" stroke="' + style.rim + '" stroke-width="0.9"><title>Physical knob position</title></circle>';
    }

    gradSeq = (gradSeq + 1) % 1000000;

    // === Skin 2: Brushed Metal (Lathe-turned brushed aluminum knob) ===
    if (themeNorm === 'metal') {
      var skirtGradId = 'sm-kskirt-' + gradSeq;
      var mCapGradId = 'sm-kmcap-' + gradSeq;
      var centerCapR = Math.max(4, capR * (knobStyle === 'pointer' ? 0.56 : 0.72));

      var mDefs = '<defs>' +
        '<linearGradient id="' + skirtGradId + '" x1="0%" y1="0%" x2="100%" y2="100%">' +
        '<stop offset="0%" stop-color="' + style.skirtLight + '" />' +
        '<stop offset="48%" stop-color="' + style.skirtMid + '" />' +
        '<stop offset="100%" stop-color="' + style.skirtEnd + '" />' +
        '</linearGradient>' +
        '<radialGradient id="' + mCapGradId + '" cx="38%" cy="30%" r="72%">' +
        '<stop offset="0%" stop-color="' + style.capTop + '" />' +
        '<stop offset="100%" stop-color="' + style.capBot + '" />' +
        '</radialGradient>' +
        '</defs>';

      return '' +
        '<svg class="sm-knob-svg sm-knob-metal sm-knob-style-' + knobStyle + ' sm-knob-mode-' + mode + '" data-sm-knob-svg="1" width="' + size + '" height="' + size + '" viewBox="0 0 ' + size + ' ' + size + '" aria-hidden="true">' +
        mDefs +
        ticks.html +
        (trackPath ? '<path d="' + trackPath + '" fill="none" stroke="' + style.track + '" stroke-width="' + fmt(Math.max(2.2, stroke - 0.6)) + '" stroke-linecap="round" opacity="0.55" />' : '<circle cx="' + fmt(cx) + '" cy="' + fmt(cy) + '" r="' + fmt(trackR) + '" fill="none" stroke="' + style.track + '" stroke-width="1.2" opacity="0.45" />') +
        (valPath ? '<path d="' + valPath + '" fill="none" stroke="' + accent + '" stroke-width="' + fmt(Math.max(2.4, stroke - 0.4)) + '" stroke-linecap="round" />' : '') +
        modPathHtml +
        savedHtml +
        '<circle cx="' + fmt(cx) + '" cy="' + fmt(cy + (size <= 54 ? 1.8 : 2.2)) + '" r="' + fmt(capR + 0.8) + '" fill="' + style.shadow + '" />' +
        '<circle cx="' + fmt(cx) + '" cy="' + fmt(cy) + '" r="' + fmt(capR + (knobStyle === 'skirted' ? 0.7 : 0.2)) + '" fill="url(#' + skirtGradId + ')" stroke="' + style.rim + '" stroke-width="0.9" />' +
        '<circle cx="' + fmt(cx) + '" cy="' + fmt(cy) + '" r="' + fmt(centerCapR) + '" fill="url(#' + mCapGradId + ')" stroke="' + style.ring + '" stroke-width="0.8" />' +
        renderPointerShape(cx, cy, capR, valDeg, knobStyle, style.pointer, size, false) +
        ghostHtml +
        '</svg>';
    }

    // === Skin 1: Classic Hardware (Dark anodized rubberized cap) ===
    var gradId = 'sm-kcap-' + gradSeq;

    var defsHtml = '<defs>' +
      '<radialGradient id="' + gradId + '" cx="38%" cy="30%" r="72%">' +
      '<stop offset="0%" stop-color="' + style.capTop + '" />' +
      '<stop offset="100%" stop-color="' + style.capBot + '" />' +
      '</radialGradient>' +
      '</defs>';

    return '' +
      '<svg class="sm-knob-svg sm-knob-hardware sm-knob-style-' + knobStyle + ' sm-knob-mode-' + mode + '" data-sm-knob-svg="1" width="' + size + '" height="' + size + '" viewBox="0 0 ' + size + ' ' + size + '" aria-hidden="true">' +
      defsHtml +
      ticks.html +
      (trackPath ? '<path d="' + trackPath + '" fill="none" stroke="' + style.track + '" stroke-width="' + fmt(stroke) + '" stroke-linecap="round" />' : '<circle cx="' + fmt(cx) + '" cy="' + fmt(cy) + '" r="' + fmt(trackR) + '" fill="none" stroke="' + style.track + '" stroke-width="1.4" opacity="0.65" />') +
      (valPath ? '<path d="' + valPath + '" fill="none" stroke="' + accent + '" stroke-width="' + fmt(stroke) + '" stroke-linecap="round" />' : '') +
      modPathHtml +
      savedHtml +
      '<circle cx="' + fmt(cx) + '" cy="' + fmt(cy + (size <= 54 ? 1.8 : 2.2)) + '" r="' + fmt(capR + 0.6) + '" fill="' + style.shadow + '" />' +
      '<circle cx="' + fmt(cx) + '" cy="' + fmt(cy) + '" r="' + fmt(capR + (knobStyle === 'skirted' ? 0.8 : 0.2)) + '" fill="' + style.rim + '" />' +
      '<circle cx="' + fmt(cx) + '" cy="' + fmt(cy) + '" r="' + fmt(capR) + '" fill="url(#' + gradId + ')" stroke="' + style.ring + '" stroke-width="0.8" />' +
      (knobStyle === 'skirted' ? '<circle cx="' + fmt(cx) + '" cy="' + fmt(cy) + '" r="' + fmt(innerRingR) + '" fill="none" stroke="' + style.ring + '" stroke-width="0.7" opacity="0.6" />' : '') +
      renderPointerShape(cx, cy, capR, valDeg, knobStyle, knobStyle === 'pointer' ? accent : style.pointer, size, false) +
      ghostHtml +
      '</svg>';
  }

  function renderLabelControlHtml(index, label, defaultLabel, isEditing, isRenamed, isConsole, isLearnActive) {
    var safeLabel = escapeHtml(label);
    var safeDefault = escapeHtml(defaultLabel);
    var cls = isConsole ? 'sm-scribble-well' : 'sm-knob-label-wrap';

    if (isEditing) {
      return '' +
        '<div class="' + cls + ' is-editing">' +
        '<input type="text" class="sm-rename-input" data-sm-rename-input="' + index + '" ' +
        'data-sm-keep-focus="1" value="' + safeLabel + '" maxlength="24" ' +
        'placeholder="Blank = default" ' +
        'aria-label="Rename control ' + safeDefault + ' (leave blank to reset)" />' +
        '<button type="button" class="sm-rename-reset-btn" data-sm-rename-reset="' + index + '" title="Reset to ' + safeDefault + '" aria-label="Reset label to ' + safeDefault + '">&#8634;</button>' +
        '</div>';
    }

    var dotHtml = isRenamed
      ? '<span class="sm-renamed-dot" aria-hidden="true"></span><span class="sm-sr-only"> (renamed from ' + safeDefault + ')</span>'
      : '';
    var editCueHtml = isLearnActive
      ? ''
      : '<span class="sm-edit-cue" aria-hidden="true">&#9998;</span>';
    var ariaText = isRenamed
      ? ('Rename ' + label + ' (renamed from ' + defaultLabel + ')')
      : ('Rename ' + label);

    return '' +
      '<div class="' + cls + '">' +
      '<button type="button" class="sm-knob-label-btn" data-sm-rename-trigger="' + index + '" ' +
      'aria-label="' + escapeHtml(ariaText) + '" ' +
      'title="Click to rename · Blank resets to ' + safeDefault + '">' +
      '<span class="sm-knob-label-text">' + safeLabel + '</span>' +
      dotHtml +
      editCueHtml +
      '</button>' +
      '</div>';
  }

  function renderKnobCardHtml(opts) {
    var o = opts || {};
    var index = Number(o.index || 0);
    var label = (o.label !== undefined && o.label !== null && String(o.label).length > 0)
      ? String(o.label)
      : String(o.defaultLabel || ('Param ' + (index + 1)));
    var defaultLabel = (o.defaultLabel !== undefined && o.defaultLabel !== null)
      ? String(o.defaultLabel)
      : label;
    var range = getRange(o);
    var value = clampVal(o.value, range.min, range.max);
    var addr = o.addr ? String(o.addr) : '';
    var role = normalizeRole(o.role);
    var knobStyle = normalizeStyle(o.style);
    var mode = normalizeMode(o.mode);
    var unit = o.unit ? String(o.unit) : '';
    var stopLabels = Array.isArray(o.stopLabels) ? o.stopLabels : null;
    var showValue = o.showValue === undefined ? true : Boolean(o.showValue);
    var modAmt = Number(o.modAmt || 0);
    var ghostVal = (o.ghostVal === null || o.ghostVal === undefined || Number(o.ghostVal) <= -32768) ? -999999 : Number(o.ghostVal);
    var savedVal = (o.savedVal === null || o.savedVal === undefined) ? -999999 : Number(o.savedVal);
    var unconfirmed = Boolean(o.unconfirmed);
    var themeId = o.themeId || 'hardware';
    var themeNorm = normalizeTheme(themeId);
    var size = resolveKnobSizePx(o.size, o.sizePx);
    var stroke = resolveStrokeWidth(o.stroke, themeNorm, knobStyle, size);
    var isEditing = Boolean(o.isEditing);
    var boundCC = (o.boundCC === null || o.boundCC === undefined || o.boundCC === '') ? null : Number(o.boundCC);
    var isLearnActive = Boolean(o.isLearnActive);
    var isLearnTarget = Boolean(o.isLearnTarget);
    var isRenamed = label !== defaultLabel;
    var isConsole = themeId === 'console';
    var accent = getAccentColor(themeNorm, role, o.accent);
    var hasGhost = !isNaN(ghostVal) && ghostVal >= range.min && Math.abs(ghostVal - value) > Math.max(1, (range.max - range.min) * 0.015);
    var readout = formatReadout(value, range.min, range.max, mode, unit, stopLabels);

    var cardClasses = ['sm-knob-card', 'role-' + role, 'sm-knob-card-' + knobStyle, 'sm-knob-card-' + mode];
    if (isConsole) {
      cardClasses.push('is-console');
    }
    if (isRenamed) {
      cardClasses.push('is-renamed');
    }
    if (isEditing) {
      cardClasses.push('is-editing');
    }
    if (isLearnActive) {
      cardClasses.push('is-learn-active');
    }
    if (isLearnTarget) {
      cardClasses.push('is-learn-target');
    }
    if (unconfirmed) {
      cardClasses.push('is-unconfirmed');
    }

    var labelHtml = renderLabelControlHtml(index, label, defaultLabel, isEditing, isRenamed, isConsole, isLearnActive);

    var badgesHtml = '';
    if (boundCC !== null && !isNaN(boundCC)) {
      badgesHtml += '<span class="sm-cc-badge" title="Mapped to external controller CC ' + boundCC + '">CC ' + boundCC + '</span>';
    }
    if (isLearnActive) {
      badgesHtml += '<span class="sm-learn-badge">' + (isLearnTarget ? 'Turn knob…' : 'Tap to map') + '</span>';
    }
    var ghostBadgeHtml = '<span class="sm-ghost-badge" data-sm-ghost-badge="' + index + '"' +
      (hasGhost ? (' title="Physical knob is at ' + clampVal(ghostVal, range.min, range.max) + '">HW ' + clampVal(ghostVal, range.min, range.max)) : ' style="display:none;">') +
      '</span>';

    var addrHtml = addr ? '<span class="sm-knob-addr">' + escapeHtml(addr) + '</span>' : '';

    var knobSvg = renderKnobSvg(value, {
      size: size,
      stroke: stroke,
      accent: accent,
      themeId: themeId,
      role: role,
      style: knobStyle,
      mode: mode,
      min: range.min,
      max: range.max,
      ticks: o.ticks,
      stopLabels: stopLabels,
      unit: unit,
      modAmt: modAmt,
      ghostVal: hasGhost ? ghostVal : null,
      savedVal: (savedVal >= range.min && !isNaN(savedVal)) ? savedVal : null
    });

    var finePillHtml = '<span class="sm-fine-pill" data-sm-fine-pill="' + index + '" style="display:none;">FINE</span>';

    var subMetaHtml = (badgesHtml || addrHtml || hasGhost)
      ? '<div class="sm-knob-badges">' + ghostBadgeHtml + badgesHtml + addrHtml + '</div>'
      : ghostBadgeHtml;

    var metaHtml = '' +
      '<div class="sm-knob-meta">' +
      (showValue ? '<span class="sm-knob-val" data-sm-knob-val="' + index + '">' + escapeHtml(readout) + '</span>' : '<span class="sm-knob-val sm-sr-only" data-sm-knob-val="' + index + '">' + escapeHtml(readout) + '</span>') +
      finePillHtml +
      subMetaHtml +
      '</div>';

    var dialHtml = '' +
      '<div class="sm-knob-dial" data-sm-knob-dial="' + index + '" ' +
      'role="slider" tabindex="0" ' +
      'aria-valuemin="' + range.min + '" aria-valuemax="' + range.max + '" aria-valuenow="' + value + '" ' +
      (stopLabels ? 'aria-valuetext="' + escapeHtml(readout) + '" ' : '') +
      'aria-keyshortcuts="ArrowUp ArrowDown Shift+ArrowUp Shift+ArrowDown Home End" ' +
      'title="Double-click to revert to saved value" ' +
      'aria-label="' + escapeHtml(label) + '">' +
      '<span class="sm-knob-svg-wrap" data-sm-knob-svg-wrap="' + index + '">' + knobSvg + '</span>' +
      '</div>';

    var stopLabelsAttr = stopLabels ? ' data-sm-stop-labels="' + escapeHtml(JSON.stringify(stopLabels)) + '"' : '';

    return '' +
      '<div class="' + escapeHtml(cardClasses.join(' ')) + '" ' +
      'data-sm-knob-card="' + index + '" ' +
      'data-sm-role="' + escapeHtml(role) + '" ' +
      'data-sm-theme="' + escapeHtml(themeId) + '" ' +
      'data-sm-size="' + size + '" ' +
      'data-sm-stroke="' + stroke + '" ' +
      'data-sm-accent="' + escapeHtml(accent) + '" ' +
      'data-sm-knob-style="' + escapeHtml(knobStyle) + '" ' +
      'data-sm-knob-mode="' + escapeHtml(mode) + '" ' +
      'data-sm-min="' + range.min + '" ' +
      'data-sm-max="' + range.max + '" ' +
      'data-sm-unit="' + escapeHtml(unit) + '"' +
      stopLabelsAttr +
      ' data-sm-show-value="' + (showValue ? '1' : '0') + '" ' +
      'data-sm-mod-amt="' + modAmt + '" ' +
      'data-sm-ghost-val="' + (hasGhost ? ghostVal : -999999) + '" ' +
      'data-sm-saved-val="' + ((savedVal >= range.min && !isNaN(savedVal)) ? savedVal : -999999) + '">' +
      (isConsole ? labelHtml + dialHtml + metaHtml : dialHtml + metaHtml + labelHtml) +
      '</div>';
  }

  function updateCardLive(cardEl, index, value) {
    if (!cardEl) {
      return;
    }
    var minAttr = parseFloat(cardEl.getAttribute('data-sm-min'));
    var maxAttr = parseFloat(cardEl.getAttribute('data-sm-max'));
    var min = isNaN(minAttr) ? 0 : minAttr;
    var max = isNaN(maxAttr) ? 127 : maxAttr;
    var v = clampVal(value, min, max);
    var dial = cardEl.querySelector('[data-sm-knob-dial="' + index + '"]');
    var wrap = cardEl.querySelector('[data-sm-knob-svg-wrap="' + index + '"]');
    var valEl = cardEl.querySelector('[data-sm-knob-val="' + index + '"]');
    var ghostBadge = cardEl.querySelector('[data-sm-ghost-badge="' + index + '"]');

    var themeId = cardEl.getAttribute('data-sm-theme') || 'hardware';
    var role = cardEl.getAttribute('data-sm-role') || 'tone';
    var knobStyle = cardEl.getAttribute('data-sm-knob-style') || 'skirted';
    var mode = cardEl.getAttribute('data-sm-knob-mode') || 'unipolar';
    var unit = cardEl.getAttribute('data-sm-unit') || '';
    var stopLabels = parseStopLabelsAttr(cardEl.getAttribute('data-sm-stop-labels'));
    var size = parseInt(cardEl.getAttribute('data-sm-size') || '64', 10) || 64;
    var stroke = parseFloat(cardEl.getAttribute('data-sm-stroke') || '3.8') || 3.8;
    var accent = cardEl.getAttribute('data-sm-accent') || '';
    var modAmt = parseFloat(cardEl.getAttribute('data-sm-mod-amt') || '0') || 0;
    var ghostVal = parseFloat(cardEl.getAttribute('data-sm-ghost-val') || '-999999');
    if (isNaN(ghostVal)) {
      ghostVal = -999999;
    }
    var savedVal = parseFloat(cardEl.getAttribute('data-sm-saved-val') || '-999999');
    if (isNaN(savedVal)) {
      savedVal = -999999;
    }
    var readout = formatReadout(v, min, max, mode, unit, stopLabels);
    var hasGhost = ghostVal >= min && Math.abs(ghostVal - v) > Math.max(1, (max - min) * 0.015);

    if (wrap) {
      wrap.innerHTML = renderKnobSvg(v, {
        size: size,
        stroke: stroke,
        accent: accent,
        themeId: themeId,
        role: role,
        style: knobStyle,
        mode: mode,
        min: min,
        max: max,
        stopLabels: stopLabels,
        unit: unit,
        modAmt: modAmt,
        ghostVal: ghostVal >= min ? ghostVal : null,
        savedVal: savedVal >= min ? savedVal : null
      });
    }
    if (valEl) {
      valEl.textContent = readout;
    }
    if (dial) {
      dial.setAttribute('aria-valuenow', String(v));
      if (stopLabels) {
        dial.setAttribute('aria-valuetext', readout);
      }
    }
    if (ghostBadge) {
      ghostBadge.style.display = hasGhost ? '' : 'none';
      ghostBadge.textContent = hasGhost ? ('HW ' + clampVal(ghostVal, min, max)) : '';
    }
  }

  function bindKnobCards(containerEl, store, opts) {
    if (!containerEl || !store) {
      return;
    }
    var o = opts || {};

    if (typeof containerEl._smKnobCleanup === 'function') {
      containerEl._smKnobCleanup();
      containerEl._smKnobCleanup = null;
    }

    var activeCleanup = null;

    function getPart() {
      return (store.activePart !== undefined && store.activePart !== null) ? store.activePart : 1;
    }

    function getCardRange(cardEl) {
      var minAttr = parseFloat(cardEl.getAttribute('data-sm-min'));
      var maxAttr = parseFloat(cardEl.getAttribute('data-sm-max'));
      var min = isNaN(minAttr) ? 0 : minAttr;
      var max = isNaN(maxAttr) ? 127 : maxAttr;
      if (max < min) {
        return { min: max, max: min };
      }
      return { min: min, max: max };
    }

    function applyValue(cardEl, index, nextVal) {
      var range = getCardRange(cardEl);
      var v = clampVal(nextVal, range.min, range.max);
      store.setParam(getPart(), index, v);
      updateCardLive(cardEl, index, v);
      if (typeof o.onDragValue === 'function') {
        o.onDragValue(index, v);
      }
      return v;
    }

    function selectLearnTarget(index) {
      if (typeof o.onSelectLearnTarget === 'function') {
        o.onSelectLearnTarget(index);
      } else if (typeof store.setLearnTargetIndex === 'function') {
        store.setLearnTargetIndex(index);
      }
    }

    function startDrag(cardEl, dialEl, index, startX, startY, isTouch) {
      if (activeCleanup) {
        activeCleanup();
      }
      var part = getPart();
      var range = getCardRange(cardEl);
      var span = Math.max(1, range.max - range.min);
      var startVal = clampVal(store.getParamValue(index), range.min, range.max);
      var currentVal = startVal;
      var accumVal = startVal;
      var lastY = startY;
      var fineLatched = false;
      var basePxPerUnit = Math.max(1.35, 170 / span);

      dialEl.classList.add('is-dragging');
      cardEl.classList.add('is-dragging');

      if (typeof store.beginGesture === 'function') {
        store.beginGesture(part, index);
      }

      function onMove(ev) {
        var clientX;
        var clientY;
        if (isTouch) {
          if (!ev.touches || ev.touches.length === 0) {
            return;
          }
          clientX = ev.touches[0].clientX;
          clientY = ev.touches[0].clientY;
          if (ev.cancelable) {
            ev.preventDefault();
          }
        } else {
          clientX = ev.clientX;
          clientY = ev.clientY;
        }

        var dx = Math.abs(clientX - startX);
        var dyStep = lastY - clientY;
        lastY = clientY;

        if (dx > 40) {
          fineLatched = true;
        }
        var isFine = Boolean(ev.shiftKey) || fineLatched;
        var finePill = cardEl.querySelector('[data-sm-fine-pill="' + index + '"]');
        if (finePill) {
          finePill.style.display = isFine ? '' : 'none';
        }
        var pxPerUnit = isFine ? basePxPerUnit * 4 : basePxPerUnit;

        accumVal = accumVal + (dyStep / pxPerUnit);
        if (accumVal < range.min) {
          accumVal = range.min;
        }
        if (accumVal > range.max) {
          accumVal = range.max;
        }

        var nextRounded = Math.round(accumVal);
        if (nextRounded !== currentVal) {
          currentVal = applyValue(cardEl, index, nextRounded);
        }
      }

      var gestureEnded = false;

      function finish() {
        gestureEnded = true;
        if (activeCleanup) {
          activeCleanup();
        }
        if (typeof store.endGesture === 'function') {
          store.endGesture(part, index, currentVal);
        }
      }

      function cleanup() {
        dialEl.classList.remove('is-dragging');
        cardEl.classList.remove('is-dragging');
        var finePill = cardEl.querySelector('[data-sm-fine-pill="' + index + '"]');
        if (finePill) {
          finePill.style.display = 'none';
        }
        if (isTouch) {
          window.removeEventListener('touchmove', onMove);
          window.removeEventListener('touchend', finish);
          window.removeEventListener('touchcancel', finish);
        } else {
          window.removeEventListener('mousemove', onMove);
          window.removeEventListener('mouseup', finish);
        }
        activeCleanup = null;
        if (!gestureEnded) {
          gestureEnded = true;
          if (typeof store.endGesture === 'function') {
            store.endGesture(part, index, currentVal);
          }
        }
      }

      activeCleanup = cleanup;

      if (isTouch) {
        window.addEventListener('touchmove', onMove, { passive: false });
        window.addEventListener('touchend', finish);
        window.addEventListener('touchcancel', finish);
      } else {
        window.addEventListener('mousemove', onMove);
        window.addEventListener('mouseup', finish);
      }
    }

    var cards = containerEl.querySelectorAll('[data-sm-knob-card]');
    var i;
    for (i = 0; i < cards.length; i++) {
      (function (cardEl) {
        var index = parseInt(cardEl.getAttribute('data-sm-knob-card'), 10);
        if (isNaN(index)) {
          return;
        }

        var dialEl = cardEl.querySelector('[data-sm-knob-dial="' + index + '"]');
        var renameBtn = cardEl.querySelector('[data-sm-rename-trigger="' + index + '"]');
        var renameInput = cardEl.querySelector('[data-sm-rename-input="' + index + '"]');
        var renameResetBtn = cardEl.querySelector('[data-sm-rename-reset="' + index + '"]');

        cardEl.addEventListener('click', function (ev) {
          if (renameInput && ev.target === renameInput) {
            return;
          }
          if (typeof store.isLearnMode === 'function' && store.isLearnMode()) {
            ev.stopPropagation();
            selectLearnTarget(index);
          }
        });

        if (dialEl) {
          dialEl.addEventListener('mousedown', function (ev) {
            if (ev.button !== 0) {
              return;
            }
            if (typeof store.isLearnMode === 'function' && store.isLearnMode()) {
              ev.preventDefault();
              ev.stopPropagation();
              selectLearnTarget(index);
              return;
            }
            ev.preventDefault();
            if (typeof dialEl.focus === 'function') {
              dialEl.focus();
            }
            startDrag(cardEl, dialEl, index, ev.clientX, ev.clientY, false);
          });

          dialEl.addEventListener('touchstart', function (ev) {
            if (!ev.touches || ev.touches.length === 0) {
              return;
            }
            if (typeof store.isLearnMode === 'function' && store.isLearnMode()) {
              ev.preventDefault();
              ev.stopPropagation();
              selectLearnTarget(index);
              return;
            }
            ev.preventDefault();
            startDrag(cardEl, dialEl, index, ev.touches[0].clientX, ev.touches[0].clientY, true);
          }, { passive: false });

          dialEl.addEventListener('dblclick', function (ev) {
            if (typeof store.isLearnMode === 'function' && store.isLearnMode()) {
              return;
            }
            ev.preventDefault();
            var part = getPart();
            var range = getCardRange(cardEl);
            var savedAttr = parseFloat(cardEl.getAttribute('data-sm-saved-val') || '-999999');
            var rawSaved = (!isNaN(savedAttr) && savedAttr >= range.min)
              ? savedAttr
              : store.getSavedParamValue(index);
            var savedVal = clampVal(rawSaved, range.min, range.max);
            if (typeof store.beginGesture === 'function') {
              store.beginGesture(part, index);
            }
            applyValue(cardEl, index, savedVal);
            if (typeof store.endGesture === 'function') {
              store.endGesture(part, index, savedVal);
            }
          });

          dialEl.addEventListener('keydown', function (ev) {
            var key = ev.key;
            if (typeof store.isLearnMode === 'function' && store.isLearnMode() && (key === 'Enter' || key === ' ')) {
              ev.preventDefault();
              selectLearnTarget(index);
              return;
            }

            var range = getCardRange(cardEl);
            var span = range.max - range.min;
            var mode = cardEl.getAttribute('data-sm-knob-mode') || 'unipolar';
            var defaultStep = (mode === 'stepped' || span <= 16) ? 1 : 4;
            var step = ev.shiftKey ? 1 : defaultStep;
            var cur = clampVal(store.getParamValue(index), range.min, range.max);
            var next = null;

            if (key === 'ArrowUp' || key === 'ArrowRight') {
              next = cur + step;
            } else if (key === 'ArrowDown' || key === 'ArrowLeft') {
              next = cur - step;
            } else if (key === 'Home') {
              next = range.min;
            } else if (key === 'End') {
              next = range.max;
            } else {
              return;
            }

            ev.preventDefault();
            var clamped = clampVal(next, range.min, range.max);
            var part = getPart();
            if (typeof store.beginGesture === 'function') {
              store.beginGesture(part, index);
            }
            applyValue(cardEl, index, clamped);
            if (typeof store.endGesture === 'function') {
              store.endGesture(part, index, clamped);
            }
          });
        }

        if (renameBtn) {
          renameBtn.addEventListener('click', function (ev) {
            ev.stopPropagation();
            if (typeof store.isLearnMode === 'function' && store.isLearnMode()) {
              selectLearnTarget(index);
              return;
            }
            if (typeof o.onRequestRename === 'function') {
              o.onRequestRename(index);
            }
          });
        }

        if (renameInput) {
          var committed = false;

          function commitRename() {
            if (committed) {
              return;
            }
            committed = true;
            var nextName = renameInput.value ? renameInput.value.replace(/^\s+|\s+$/g, '') : '';
            if (typeof o.onCommitRename === 'function') {
              o.onCommitRename(index, nextName);
            }
          }

          function cancelRename() {
            if (committed) {
              return;
            }
            committed = true;
            if (typeof o.onCancelRename === 'function') {
              o.onCancelRename();
            }
          }

          renameInput.addEventListener('keydown', function (ev) {
            if (ev.key === 'Enter') {
              ev.preventDefault();
              commitRename();
            } else if (ev.key === 'Escape') {
              ev.preventDefault();
              cancelRename();
            }
          });

          renameInput.addEventListener('blur', function () {
            commitRename();
          });

          if (renameResetBtn) {
            renameResetBtn.addEventListener('mousedown', function (ev) {
              ev.preventDefault();
            });
            renameResetBtn.addEventListener('click', function (ev) {
              ev.stopPropagation();
              if (committed) {
                return;
              }
              committed = true;
              if (typeof o.onCommitRename === 'function') {
                o.onCommitRename(index, '');
              }
            });
          }

          setTimeout(function () {
            try {
              renameInput.focus();
              renameInput.select();
            } catch (err) {
              // ignore focus failures in detached DOM
            }
          }, 0);
        }
      })(cards[i]);
    }

    containerEl._smKnobCleanup = function () {
      if (activeCleanup) {
        activeCleanup();
      }
    };
  }

  Components.resolveKnobSizePx = resolveKnobSizePx;
  Components.renderKnobSvg = renderKnobSvg;
  Components.renderKnobCardHtml = renderKnobCardHtml;
  Components.bindKnobCards = bindKnobCards;
  Components.updateKnobCardLive = updateCardLive;
})(window);
