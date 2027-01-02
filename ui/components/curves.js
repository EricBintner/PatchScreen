(function (window) {
  'use strict';

  var PatchScreen = window.PatchScreen = window.PatchScreen || {};
  var Components = PatchScreen.Components = PatchScreen.Components || {};
  var Dom = PatchScreen.Dom || {};

  var curveGradSeq = 0;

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

  var THEME_PALETTES = {
    hardware: {
      lcdBg: '#0A1215',
      lcdBorder: '#2A343A',
      lcdInk: '#FAF8F5',
      lcdMuted: '#97A4AA',
      lcdGrid: '#19262B',
      tone: '#EAB308',
      mod: '#4EA8DE',
      space: '#52C48A',
      ghost: '#F2B84B',
      fillTop: '0.34',
      fillBot: '0.02',
      isVector: false
    },
    metal: {
      lcdBg: '#0C0F13',
      lcdBorder: '#2A2F37',
      lcdInk: '#EEF2F6',
      lcdMuted: '#96A0AD',
      lcdGrid: '#1C2128',
      tone: '#D94E28',
      mod: '#4E9AF1',
      space: '#3DA382',
      ghost: '#E0A458',
      fillTop: '0.32',
      fillBot: '0.02',
      isVector: false
    },
    vector: {
      lcdBg: '#050806',
      lcdBorder: '#1C6B3A',
      lcdInk: '#8AFFB0',
      lcdMuted: '#39E575',
      lcdGrid: '#164D2B',
      tone: '#39E575',
      mod: '#39E575',
      space: '#8AFFB0',
      ghost: '#8AFFB0',
      fillTop: '0.06',
      fillBot: '0.01',
      isVector: true
    }
  };

  function getPalette(themeId) {
    return THEME_PALETTES[normalizeTheme(themeId)] || THEME_PALETTES.hardware;
  }

  function clamp(val, min, max) {
    if (typeof Dom.clamp === 'function') {
      return Dom.clamp(val, min, max);
    }
    var n = Number(val);
    if (isNaN(n)) {
      return min;
    }
    if (n < min) {
      return min;
    }
    if (n > max) {
      return max;
    }
    return n;
  }

  function fmtNum(n) {
    return String(Math.round(n * 10) / 10);
  }

  function formatFreqHz(cutoff) {
    if (typeof Dom.formatHz === 'function') {
      return Dom.formatHz(cutoff);
    }
    var norm = clamp(cutoff, 0, 127) / 127;
    var hz = 24 * Math.pow(750, norm);
    if (hz >= 1000) {
      return (Math.round(hz / 100) / 10).toFixed(1) + ' kHz';
    }
    return Math.round(hz) + ' Hz';
  }

  function getRoleColor(themeId, role) {
    var p = getPalette(themeId);
    if (role === 'mod') {
      return p.mod;
    }
    if (role === 'space') {
      return p.space;
    }
    return p.tone;
  }

  function renderFilterCurveSvg(cutoff, reso, themeId, compact) {
    var p = getPalette(themeId);
    var fcVal = clamp(cutoff, 0, 127);
    var qVal = clamp(reso, 0, 127);
    var isCompact = Boolean(compact);
    var isVec = p.isVector;

    curveGradSeq = (curveGradSeq + 1) % 1000000;
    var fillGradId = 'sm-flt-fill-' + curveGradSeq;

    var w = isCompact ? 220 : 360;
    var h = isCompact ? 76 : 128;
    var padL = isCompact ? 10 : 16;
    var padR = isCompact ? 10 : 16;
    var padT = isCompact ? 10 : 18;
    var padB = isCompact ? 10 : 22;

    var plotW = w - padL - padR;
    var plotH = h - padT - padB;
    var baseY = padT + plotH;
    var passY = padT + plotH * 0.42;
    var unitH = baseY - passY;

    var fcNorm = 0.14 + (fcVal / 127) * 0.76;
    var fcX = padL + fcNorm * plotW;

    var qNorm = qVal / 127;
    var q = 0.68 + Math.pow(qNorm, 1.35) * 3.9;

    function magAt(normX) {
      var u = Math.pow(10, (normX - fcNorm) * 2.15);
      var denom = Math.sqrt(Math.pow(1 - u * u, 2) + Math.pow(u / q, 2));
      var mag = denom > 0.0001 ? 1 / denom : 1;
      if (mag > 1.0) {
        mag = 1.0 + Math.min(0.68, (mag - 1.0) * 0.45);
      }
      return clamp(mag, 0, 1.72);
    }

    var steps = isCompact ? 48 : 72;
    var linePts = [];
    var i;
    var t;
    var x;
    var y;
    var m;

    for (i = 0; i <= steps; i++) {
      t = i / steps;
      x = padL + t * plotW;
      m = magAt(t);
      y = baseY - m * unitH;
      if (y < padT - 1) {
        y = padT - 1;
      }
      linePts.push((i === 0 ? 'M' : 'L') + fmtNum(x) + ',' + fmtNum(y));
    }

    var linePath = linePts.join(' ');
    var areaPath = linePath + ' L' + fmtNum(padL + plotW) + ',' + fmtNum(baseY) + ' L' + fmtNum(padL) + ',' + fmtNum(baseY) + ' Z';

    var dotM = magAt(fcNorm);
    var dotY = baseY - dotM * unitH;
    if (dotY < padT + 1) {
      dotY = padT + 1;
    }

    var strokeColor = getRoleColor(themeId, 'tone');
    var defsHtml = isVec ? '' : (
      '<defs>' +
      '<linearGradient id="' + fillGradId + '" x1="0" y1="0" x2="0" y2="1">' +
      '<stop offset="0%" stop-color="' + strokeColor + '" stop-opacity="' + p.fillTop + '" />' +
      '<stop offset="100%" stop-color="' + strokeColor + '" stop-opacity="' + p.fillBot + '" />' +
      '</linearGradient>' +
      '</defs>'
    );

    var screenBgHtml = '<rect x="0" y="0" width="' + w + '" height="' + h + '" rx="' + (isVec ? '0' : '4') + '" fill="' + p.lcdBg + '" />';

    var gridHtml = '';
    var gy1 = padT + plotH * 0.25;
    var gy2 = padT + plotH * 0.50;
    var gy3 = padT + plotH * 0.75;
    var dash = isVec ? '' : ' stroke-dasharray="2,3"';
    gridHtml += '<line x1="' + fmtNum(padL) + '" y1="' + fmtNum(gy1) + '" x2="' + fmtNum(padL + plotW) + '" y2="' + fmtNum(gy1) + '" stroke="' + p.lcdGrid + '" stroke-width="1"' + dash + ' />';
    gridHtml += '<line x1="' + fmtNum(padL) + '" y1="' + fmtNum(gy2) + '" x2="' + fmtNum(padL + plotW) + '" y2="' + fmtNum(gy2) + '" stroke="' + p.lcdGrid + '" stroke-width="1" />';
    gridHtml += '<line x1="' + fmtNum(padL) + '" y1="' + fmtNum(gy3) + '" x2="' + fmtNum(padL + plotW) + '" y2="' + fmtNum(gy3) + '" stroke="' + p.lcdGrid + '" stroke-width="1"' + dash + ' />';
    if (isVec) {
      gridHtml += '<line x1="' + fmtNum(padL + plotW * 0.25) + '" y1="' + fmtNum(padT) + '" x2="' + fmtNum(padL + plotW * 0.25) + '" y2="' + fmtNum(baseY) + '" stroke="' + p.lcdGrid + '" stroke-width="1" />';
      gridHtml += '<line x1="' + fmtNum(padL + plotW * 0.75) + '" y1="' + fmtNum(padT) + '" x2="' + fmtNum(padL + plotW * 0.75) + '" y2="' + fmtNum(baseY) + '" stroke="' + p.lcdGrid + '" stroke-width="1" />';
    }
    gridHtml += '<line x1="' + fmtNum(padL + plotW * 0.5) + '" y1="' + fmtNum(padT) + '" x2="' + fmtNum(padL + plotW * 0.5) + '" y2="' + fmtNum(baseY) + '" stroke="' + p.lcdGrid + '" stroke-width="1"' + dash + ' />';
    gridHtml += '<line x1="' + fmtNum(padL) + '" y1="' + fmtNum(baseY) + '" x2="' + fmtNum(padL + plotW) + '" y2="' + fmtNum(baseY) + '" stroke="' + p.lcdBorder + '" stroke-width="1" />';
    gridHtml += '<line x1="' + fmtNum(fcX) + '" y1="' + fmtNum(padT) + '" x2="' + fmtNum(fcX) + '" y2="' + fmtNum(baseY) + '" stroke="' + strokeColor + '" stroke-width="1" stroke-dasharray="2,3" opacity="0.55" />';

    var labelsHtml = '';
    if (!isCompact) {
      labelsHtml += '<text x="' + fmtNum(padL + plotW) + '" y="' + fmtNum(padT + 10) + '" text-anchor="end" font-size="10.5" font-weight="600" font-family="ui-monospace, SFMono-Regular, Menlo, monospace" fill="' + p.lcdInk + '">' + formatFreqHz(fcVal) + '</text>';
      labelsHtml += '<text x="' + fmtNum(padL) + '" y="' + fmtNum(h - 6) + '" text-anchor="start" font-size="9.5" font-family="ui-monospace, SFMono-Regular, Menlo, monospace" fill="' + p.lcdMuted + '">20Hz</text>';
      labelsHtml += '<text x="' + fmtNum(padL + plotW * 0.5) + '" y="' + fmtNum(h - 6) + '" text-anchor="middle" font-size="9.5" font-family="ui-monospace, SFMono-Regular, Menlo, monospace" fill="' + p.lcdMuted + '">1kHz</text>';
      labelsHtml += '<text x="' + fmtNum(padL + plotW) + '" y="' + fmtNum(h - 6) + '" text-anchor="end" font-size="9.5" font-family="ui-monospace, SFMono-Regular, Menlo, monospace" fill="' + p.lcdMuted + '">18kHz</text>';
    }

    var areaHtml = isVec
      ? '<path d="' + areaPath + '" fill="' + strokeColor + '" fill-opacity="0.06" />'
      : '<path d="' + areaPath + '" fill="url(#' + fillGradId + ')" />';
    var traceHtml = isVec
      ? '<path d="' + linePath + '" fill="none" stroke="' + strokeColor + '" stroke-width="' + (isCompact ? '1.3' : '1.5') + '" stroke-linejoin="round" />'
      : '<path d="' + linePath + '" fill="none" stroke="' + strokeColor + '" stroke-width="' + (isCompact ? '2' : '2.4') + '" stroke-linejoin="round" stroke-linecap="round" opacity="0.28" transform="translate(0,0.4)" />' +
        '<path d="' + linePath + '" fill="none" stroke="' + strokeColor + '" stroke-width="' + (isCompact ? '1.8' : '2.1') + '" stroke-linejoin="round" stroke-linecap="round" />';
    var nodeHtml = isVec
      ? '<circle cx="' + fmtNum(fcX) + '" cy="' + fmtNum(dotY) + '" r="' + (isCompact ? '3' : '3.8') + '" fill="' + p.lcdBg + '" stroke="' + p.lcdInk + '" stroke-width="1.3" />' +
        '<circle cx="' + fmtNum(fcX) + '" cy="' + fmtNum(dotY) + '" r="1.2" fill="' + p.lcdInk + '" />'
      : '<circle cx="' + fmtNum(fcX) + '" cy="' + fmtNum(dotY) + '" r="' + (isCompact ? '6.5' : '8.8') + '" fill="' + strokeColor + '" fill-opacity="0.26" />' +
        '<circle cx="' + fmtNum(fcX) + '" cy="' + fmtNum(dotY) + '" r="' + (isCompact ? '3.2' : '4.2') + '" fill="' + strokeColor + '" stroke="' + p.lcdBg + '" stroke-width="1.6" />' +
        '<circle cx="' + fmtNum(fcX) + '" cy="' + fmtNum(dotY) + '" r="' + (isCompact ? '1.2' : '1.6') + '" fill="' + p.lcdInk + '" opacity="0.85" />';

    return '' +
      '<svg class="sm-curve-svg sm-filter-svg' + (isCompact ? ' is-compact' : '') + (isVec ? ' is-vector' : '') + '" ' +
      'viewBox="0 0 ' + w + ' ' + h + '" preserveAspectRatio="xMidYMid meet" ' +
      'role="img" aria-label="Filter response curve, cutoff ' + Math.round(fcVal) + ', resonance ' + Math.round(qVal) + '">' +
      defsHtml +
      screenBgHtml +
      gridHtml +
      areaHtml +
      traceHtml +
      nodeHtml +
      labelsHtml +
      '</svg>';
  }

  function normRange(val, rangeSpec, fallbackMin, fallbackMax) {
    var lo = (rangeSpec && typeof rangeSpec.min === 'number' && !isNaN(rangeSpec.min)) ? rangeSpec.min : fallbackMin;
    var hi = (rangeSpec && typeof rangeSpec.max === 'number' && !isNaN(rangeSpec.max)) ? rangeSpec.max : fallbackMax;
    if (hi <= lo) {
      return 0;
    }
    var v = clamp(val, lo, hi);
    return (v - lo) / (hi - lo);
  }

  function normBipolarRange(val, rangeSpec, fallbackMin, fallbackMax) {
    var lo = (rangeSpec && typeof rangeSpec.min === 'number' && !isNaN(rangeSpec.min)) ? rangeSpec.min : fallbackMin;
    var hi = (rangeSpec && typeof rangeSpec.max === 'number' && !isNaN(rangeSpec.max)) ? rangeSpec.max : fallbackMax;
    var v = clamp(val, lo, hi);
    if (lo < 0 && hi > 0) {
      if (v === 0) { return 0; }
      return v < 0 ? (v / Math.abs(lo)) : (v / hi);
    }
    var mid = (lo + hi) * 0.5;
    var half = Math.max(1, (hi - lo) * 0.5);
    return (v - mid) / half;
  }

  function escapeHtml(val) {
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

  function normalizeEnvMode(raw) {
    var m = String(raw || '').toLowerCase();
    if (m === 'dahdsr' || m === 'adstr' || m === 'ads1ds2r' || m === 'fm_4rate') {
      return m;
    }
    return 'adsr';
  }

  function renderEnvSvg(attack, decay, sustain, release, themeId, compact, envOpts) {
    var p = getPalette(themeId);
    var opts = envOpts || {};
    var ranges = opts.ranges || {};
    var mode = normalizeEnvMode(opts.mode); /* 'adsr' | 'dahdsr' | 'adstr' | 'ads1ds2r' | 'fm_4rate' */
    var isCompact = Boolean(compact);
    var isVec = p.isVector;

    curveGradSeq = (curveGradSeq + 1) % 1000000;
    var fillGradId = 'sm-env-fill-' + curveGradSeq;

    var w = isCompact ? 220 : 360;
    var h = isCompact ? 76 : 128;
    var padL = isCompact ? 10 : 16;
    var padR = isCompact ? 10 : 16;
    var padT = isCompact ? 10 : 18;
    var padB = isCompact ? 10 : 22;

    var plotW = w - padL - padR;
    var plotH = h - padT - padB;
    var baseY = padT + plotH;
    var topY = padT + 2;
    var spanY = baseY - topY;

    var points = [];
    var stageLabels = [];
    var guideXs = [];
    var ariaDesc = '';

    if (mode === 'fm_4rate') {
      /* Yamaha DX7 4-Rate / 4-Level inverted-rate envelope:
       * Rate 99 (max) = instant 0 ms vertical jump; Rate 0 (min) = slowest ramp.
       * Trajectory: L4 (start) -> L1 (via R1) -> L2 (via R2) -> L3 (via R3) -> [gate hold L3] -> L4 (via R4).
       */
      var r1Val = opts.rate1 !== undefined ? Number(opts.rate1) : Number(attack);
      var r2Val = opts.rate2 !== undefined ? Number(opts.rate2) : Number(decay);
      var r3Val = opts.rate3 !== undefined ? Number(opts.rate3) : 65;
      var r4Val = opts.rate4 !== undefined ? Number(opts.rate4) : Number(release);
      var l1Val = opts.level1 !== undefined ? Number(opts.level1) : 99;
      var l2Val = opts.level2 !== undefined ? Number(opts.level2) : 90;
      var l3Val = opts.level3 !== undefined ? Number(opts.level3) : Number(sustain);
      var l4Val = opts.level4 !== undefined ? Number(opts.level4) : 0;

      var invR1 = 1 - normRange(r1Val, ranges.rate1 || ranges.attack, 0, 99);
      var invR2 = 1 - normRange(r2Val, ranges.rate2 || ranges.decay, 0, 99);
      var invR3 = 1 - normRange(r3Val, ranges.rate3, 0, 99);
      var invR4 = 1 - normRange(r4Val, ranges.rate4 || ranges.release, 0, 99);

      var l1Norm = normRange(l1Val, ranges.level1, 0, 99);
      var l2Norm = normRange(l2Val, ranges.level2, 0, 99);
      var l3Norm = normRange(l3Val, ranges.level3 || ranges.sustain, 0, 99);
      var l4Norm = normRange(l4Val, ranges.level4, 0, 99);

      var wR1 = 0.014 + Math.pow(invR1, 0.9) * 0.23;
      var wR2 = 0.018 + Math.pow(invR2, 0.9) * 0.22;
      var wR3 = 0.018 + Math.pow(invR3, 0.9) * 0.22;
      var wGate = 0.14;
      var wR4 = 0.018 + Math.pow(invR4, 0.9) * 0.23;
      var fmScale = plotW / (wR1 + wR2 + wR3 + wGate + wR4);

      var fx0 = padL;
      var fx1 = fx0 + wR1 * fmScale;
      var fx2 = fx1 + wR2 * fmScale;
      var fx3 = fx2 + wR3 * fmScale;
      var fxG = fx3 + wGate * fmScale;
      var fx4 = fxG + wR4 * fmScale;

      var fy4 = baseY - l4Norm * spanY;
      var fy1 = baseY - l1Norm * spanY;
      var fy2 = baseY - l2Norm * spanY;
      var fy3 = baseY - l3Norm * spanY;

      points.push({ x: fx0, y: fy4, dot: true });
      points.push({ x: fx1, y: fy1, dot: true, glow: true });
      points.push({ x: fx2, y: fy2, dot: true });
      points.push({ x: fx3, y: fy3, dot: true });
      points.push({ x: fxG, y: fy3, dot: true });
      points.push({ x: fx4, y: fy4, dot: true });

      guideXs.push({ x: fx1, y: fy1 });
      guideXs.push({ x: fxG, y: fy3 });
      stageLabels.push({ x: (fx0 + fx1) * 0.5, text: 'R1' });
      stageLabels.push({ x: (fx1 + fx2) * 0.5, text: 'R2' });
      stageLabels.push({ x: (fx2 + fx3) * 0.5, text: 'R3' });
      stageLabels.push({ x: (fx3 + fxG) * 0.5, text: 'L3' });
      stageLabels.push({ x: (fxG + fx4) * 0.5, text: 'R4' });
      ariaDesc = 'FM 4-rate envelope, R1 ' + Math.round(r1Val) + ', R2 ' + Math.round(r2Val) +
        ', R3 ' + Math.round(r3Val) + ', R4 ' + Math.round(r4Val) + ', L3 ' + Math.round(l3Val);
    } else {
      var aNorm = normRange(attack, ranges.attack, 0, 127);
      var dNorm = normRange(decay, ranges.decay, 0, 127);
      var sNorm = normRange(sustain, ranges.sustain, 0, 127);
      var rNorm = normRange(release, ranges.release, 0, 127);

      var hasDelay = opts.delay !== undefined && opts.delay !== null && !isNaN(Number(opts.delay));
      var hasHold = opts.hold !== undefined && opts.hold !== null && !isNaN(Number(opts.hold));
      var hasStage2 = (mode === 'ads1ds2r') ||
        (opts.decay2 !== undefined && opts.decay2 !== null && !isNaN(Number(opts.decay2)) &&
         opts.sustain2 !== undefined && opts.sustain2 !== null && !isNaN(Number(opts.sustain2)));
      var hasSustainTime = !hasStage2 && ((mode === 'adstr') ||
        (opts.sustainTime !== undefined && opts.sustainTime !== null && !isNaN(Number(opts.sustainTime))));

      var dlyNorm = hasDelay ? normRange(opts.delay, ranges.delay, 0, 127) : 0;
      var hldNorm = hasHold ? normRange(opts.hold, ranges.hold, 0, 127) : 0;
      var d2Norm = hasStage2 ? normRange(opts.decay2, ranges.decay2, 0, 127) : 0;
      var s2Norm = hasStage2 ? normRange(opts.sustain2, ranges.sustain2, 0, 127) : sNorm;

      var wDly = hasDelay ? (dlyNorm > 0 ? (0.02 + Math.pow(dlyNorm, 0.85) * 0.16) : 0) : 0;
      var wA = 0.04 + Math.pow(aNorm, 0.85) * 0.24;
      var wHld = hasHold ? (hldNorm > 0 ? (0.02 + Math.pow(hldNorm, 0.85) * 0.16) : 0) : 0;
      var wD = 0.06 + Math.pow(dNorm, 0.85) * (hasStage2 ? 0.20 : 0.26);
      var wD2 = hasStage2 ? (0.05 + Math.pow(d2Norm, 0.85) * 0.20) : 0;
      var wS = hasSustainTime ? 0.22 : (hasStage2 ? 0.14 : 0.18);
      var wR = 0.06 + Math.pow(rNorm, 0.85) * (hasStage2 ? 0.22 : 0.26);
      var totalW = wDly + wA + wHld + wD + wD2 + wS + wR;
      var scale = plotW / totalW;

      var curX = padL;
      var yS = baseY - sNorm * spanY;
      var yEndS = yS;
      points.push({ x: curX, y: baseY, dot: false });

      if (wDly > 0) {
        var xDly = curX + wDly * scale;
        points.push({ x: xDly, y: baseY, dot: true });
        stageLabels.push({ x: (curX + xDly) * 0.5, text: 'DL' });
        curX = xDly;
      }

      var xA = curX + wA * scale;
      points.push({ x: xA, y: topY, dot: true, glow: true });
      guideXs.push({ x: xA, y: topY });
      stageLabels.push({ x: (curX + xA) * 0.5, text: 'A' });
      curX = xA;

      if (wHld > 0) {
        var xHld = curX + wHld * scale;
        points.push({ x: xHld, y: topY, dot: true });
        stageLabels.push({ x: (curX + xHld) * 0.5, text: 'H' });
        curX = xHld;
      }

      var xD = curX + wD * scale;
      points.push({ x: xD, y: yS, dot: true });
      stageLabels.push({ x: (curX + xD) * 0.5, text: hasStage2 ? 'D1' : 'D' });
      curX = xD;

      if (hasStage2) {
        var xD2 = curX + wD2 * scale;
        var yS2 = baseY - s2Norm * spanY;
        points.push({ x: xD2, y: yS2, dot: true });
        stageLabels.push({ x: (curX + xD2) * 0.5, text: 'D2' });
        curX = xD2;
        yS = yS2;
        yEndS = yS2;
      }

      var xS = curX + wS * scale;
      if (hasSustainTime) {
        var stBip = normBipolarRange(opts.sustainTime, ranges.sustain_time || ranges.sustainTime, 0, 127);
        if (Math.abs(stBip) < 0.02) {
          yEndS = yS;
        } else if (stBip < 0) {
          /* Negative / 0..63 on Virus: fall toward 0 during sustain-time */
          var fallAmt = Math.min(1, Math.abs(stBip));
          yEndS = yS + (baseY - yS) * fallAmt;
        } else {
          /* Positive / 65..127 on Virus: rise toward 100% during sustain-time */
          var riseAmt = Math.min(1, stBip);
          yEndS = yS - (yS - topY) * riseAmt;
        }
      }
      points.push({ x: xS, y: yEndS, dot: true });
      guideXs.push({ x: xS, y: yEndS });
      stageLabels.push({ x: (curX + xS) * 0.5, text: hasSustainTime ? 'ST' : (hasStage2 ? 'S2' : 'S') });
      curX = xS;

      var xR = curX + wR * scale;
      points.push({ x: xR, y: baseY, dot: true });
      stageLabels.push({ x: (curX + xR) * 0.5, text: 'R' });

      ariaDesc = 'Envelope ' + (hasDelay || hasHold ? 'DAHDSR' : (hasStage2 ? 'ADS1DS2R' : (hasSustainTime ? 'ADSTR' : 'ADSR'))) +
        ' curve, A ' + Math.round(Number(attack) || 0) + ', D ' + Math.round(Number(decay) || 0) +
        ', S ' + Math.round(Number(sustain) || 0) + ', R ' + Math.round(Number(release) || 0);
    }

    var linePath = '';
    var pi;
    for (pi = 0; pi < points.length; pi++) {
      linePath += (pi === 0 ? 'M' : ' L') + fmtNum(points[pi].x) + ',' + fmtNum(points[pi].y);
    }
    var lastPt = points[points.length - 1];
    var firstPt = points[0];
    var areaPath = linePath + ' L' + fmtNum(lastPt.x) + ',' + fmtNum(baseY) + ' L' + fmtNum(firstPt.x) + ',' + fmtNum(baseY) + ' Z';

    var strokeColor = getRoleColor(themeId, 'mod');
    var rDot = isCompact ? 2.6 : 3.4;

    var defsHtml = isVec ? '' : (
      '<defs>' +
      '<linearGradient id="' + fillGradId + '" x1="0" y1="0" x2="0" y2="1">' +
      '<stop offset="0%" stop-color="' + strokeColor + '" stop-opacity="' + p.fillTop + '" />' +
      '<stop offset="100%" stop-color="' + strokeColor + '" stop-opacity="' + p.fillBot + '" />' +
      '</linearGradient>' +
      '</defs>'
    );

    var screenBgHtml = '<rect x="0" y="0" width="' + w + '" height="' + h + '" rx="' + (isVec ? '0' : '4') + '" fill="' + p.lcdBg + '" />';

    var gridHtml = '';
    var midY = padT + plotH * 0.5;
    var dash = isVec ? '' : ' stroke-dasharray="2,3"';
    gridHtml += '<line x1="' + fmtNum(padL) + '" y1="' + fmtNum(midY) + '" x2="' + fmtNum(padL + plotW) + '" y2="' + fmtNum(midY) + '" stroke="' + p.lcdGrid + '" stroke-width="1"' + dash + ' />';
    if (isVec) {
      gridHtml += '<line x1="' + fmtNum(padL + plotW * 0.25) + '" y1="' + fmtNum(padT) + '" x2="' + fmtNum(padL + plotW * 0.25) + '" y2="' + fmtNum(baseY) + '" stroke="' + p.lcdGrid + '" stroke-width="1" />';
      gridHtml += '<line x1="' + fmtNum(padL + plotW * 0.5) + '" y1="' + fmtNum(padT) + '" x2="' + fmtNum(padL + plotW * 0.5) + '" y2="' + fmtNum(baseY) + '" stroke="' + p.lcdGrid + '" stroke-width="1" />';
      gridHtml += '<line x1="' + fmtNum(padL + plotW * 0.75) + '" y1="' + fmtNum(padT) + '" x2="' + fmtNum(padL + plotW * 0.75) + '" y2="' + fmtNum(baseY) + '" stroke="' + p.lcdGrid + '" stroke-width="1" />';
    }
    gridHtml += '<line x1="' + fmtNum(padL) + '" y1="' + fmtNum(baseY) + '" x2="' + fmtNum(padL + plotW) + '" y2="' + fmtNum(baseY) + '" stroke="' + p.lcdBorder + '" stroke-width="1" />';
    for (var gi = 0; gi < guideXs.length; gi++) {
      gridHtml += '<line x1="' + fmtNum(guideXs[gi].x) + '" y1="' + fmtNum(guideXs[gi].y) + '" x2="' + fmtNum(guideXs[gi].x) + '" y2="' + fmtNum(baseY) + '" stroke="' + strokeColor + '" stroke-width="1" stroke-dasharray="2,3" opacity="0.34" />';
    }

    var nodeFill = isVec ? p.lcdBg : strokeColor;
    var nodeStroke = isVec ? p.lcdInk : p.lcdBg;
    var nodesHtml = '';
    for (pi = 0; pi < points.length; pi++) {
      var pt = points[pi];
      if (!pt.dot) { continue; }
      if (!isVec && pt.glow) {
        nodesHtml += '<circle cx="' + fmtNum(pt.x) + '" cy="' + fmtNum(pt.y) + '" r="' + (rDot + 2.6) + '" fill="' + strokeColor + '" fill-opacity="0.22" />';
      }
      nodesHtml += '<circle cx="' + fmtNum(pt.x) + '" cy="' + fmtNum(pt.y) + '" r="' + rDot + '" fill="' + nodeFill + '" stroke="' + nodeStroke + '" stroke-width="1.3" />';
    }

    var labelsHtml = '';
    if (!isCompact) {
      for (var li = 0; li < stageLabels.length; li++) {
        labelsHtml += '<text x="' + fmtNum(stageLabels[li].x) + '" y="' + fmtNum(h - 6) + '" text-anchor="middle" font-size="9.5" font-weight="600" font-family="ui-monospace, SFMono-Regular, Menlo, monospace" fill="' + p.lcdMuted + '">' + stageLabels[li].text + '</text>';
      }
    }

    var areaHtml = isVec
      ? '<path d="' + areaPath + '" fill="' + strokeColor + '" fill-opacity="0.06" />'
      : '<path d="' + areaPath + '" fill="url(#' + fillGradId + ')" />';
    var traceHtml = isVec
      ? '<path d="' + linePath + '" fill="none" stroke="' + strokeColor + '" stroke-width="' + (isCompact ? '1.3' : '1.5') + '" stroke-linejoin="round" />'
      : '<path d="' + linePath + '" fill="none" stroke="' + strokeColor + '" stroke-width="' + (isCompact ? '2' : '2.4') + '" stroke-linejoin="round" stroke-linecap="round" opacity="0.28" transform="translate(0,0.4)" />' +
        '<path d="' + linePath + '" fill="none" stroke="' + strokeColor + '" stroke-width="' + (isCompact ? '1.8' : '2.1') + '" stroke-linejoin="round" stroke-linecap="round" />';

    return '' +
      '<svg class="sm-curve-svg sm-env-svg' + (isCompact ? ' is-compact' : '') + (isVec ? ' is-vector' : '') + '" ' +
      'data-sm-env-mode="' + escapeHtml(mode) + '" ' +
      'viewBox="0 0 ' + w + ' ' + h + '" preserveAspectRatio="xMidYMid meet" ' +
      'role="img" aria-label="' + escapeHtml(ariaDesc) + '">' +
      defsHtml +
      screenBgHtml +
      gridHtml +
      areaHtml +
      traceHtml +
      nodesHtml +
      labelsHtml +
      '</svg>';
  }

  Components.getRoleColor = getRoleColor;
  Components.renderFilterCurveSvg = renderFilterCurveSvg;
  Components.renderEnvSvg = renderEnvSvg;
})(window);
