(function (window) {
  'use strict';

  var SynthMod = window.SynthMod = window.SynthMod || {};
  var Components = SynthMod.Components = SynthMod.Components || {};
  var Dom = SynthMod.Dom || {};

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

  function renderEnvSvg(attack, decay, sustain, release, themeId, compact) {
    var p = getPalette(themeId);
    var aVal = clamp(attack, 0, 127);
    var dVal = clamp(decay, 0, 127);
    var sVal = clamp(sustain, 0, 127);
    var rVal = clamp(release, 0, 127);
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

    var wA = 0.04 + Math.pow(aVal / 127, 0.85) * 0.24;
    var wD = 0.06 + Math.pow(dVal / 127, 0.85) * 0.26;
    var wS = 0.18;
    var wR = 0.06 + Math.pow(rVal / 127, 0.85) * 0.26;
    var totalW = wA + wD + wS + wR;

    var scale = plotW / totalW;
    var x0 = padL;
    var xA = x0 + wA * scale;
    var xD = xA + wD * scale;
    var xS = xD + wS * scale;
    var xR = xS + wR * scale;

    var sNorm = sVal / 127;
    var yS = baseY - sNorm * (baseY - topY);

    var linePath = 'M' + fmtNum(x0) + ',' + fmtNum(baseY) +
      ' L' + fmtNum(xA) + ',' + fmtNum(topY) +
      ' L' + fmtNum(xD) + ',' + fmtNum(yS) +
      ' L' + fmtNum(xS) + ',' + fmtNum(yS) +
      ' L' + fmtNum(xR) + ',' + fmtNum(baseY);

    var areaPath = linePath + ' L' + fmtNum(x0) + ',' + fmtNum(baseY) + ' Z';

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
    gridHtml += '<line x1="' + fmtNum(xA) + '" y1="' + fmtNum(topY) + '" x2="' + fmtNum(xA) + '" y2="' + fmtNum(baseY) + '" stroke="' + strokeColor + '" stroke-width="1" stroke-dasharray="2,3" opacity="0.34" />';
    gridHtml += '<line x1="' + fmtNum(xS) + '" y1="' + fmtNum(yS) + '" x2="' + fmtNum(xS) + '" y2="' + fmtNum(baseY) + '" stroke="' + strokeColor + '" stroke-width="1" stroke-dasharray="2,3" opacity="0.34" />';

    var nodeFill = isVec ? p.lcdBg : strokeColor;
    var nodeStroke = isVec ? p.lcdInk : p.lcdBg;
    var nodesHtml = '';
    if (!isVec) {
      nodesHtml += '<circle cx="' + fmtNum(xA) + '" cy="' + fmtNum(topY) + '" r="' + (rDot + 2.6) + '" fill="' + strokeColor + '" fill-opacity="0.22" />';
    }
    nodesHtml += '<circle cx="' + fmtNum(xA) + '" cy="' + fmtNum(topY) + '" r="' + rDot + '" fill="' + nodeFill + '" stroke="' + nodeStroke + '" stroke-width="1.3" />';
    nodesHtml += '<circle cx="' + fmtNum(xD) + '" cy="' + fmtNum(yS) + '" r="' + rDot + '" fill="' + nodeFill + '" stroke="' + nodeStroke + '" stroke-width="1.3" />';
    nodesHtml += '<circle cx="' + fmtNum(xS) + '" cy="' + fmtNum(yS) + '" r="' + rDot + '" fill="' + nodeFill + '" stroke="' + nodeStroke + '" stroke-width="1.3" />';
    nodesHtml += '<circle cx="' + fmtNum(xR) + '" cy="' + fmtNum(baseY) + '" r="' + rDot + '" fill="' + nodeFill + '" stroke="' + nodeStroke + '" stroke-width="1.3" />';

    var labelsHtml = '';
    if (!isCompact) {
      var lxA = (x0 + xA) * 0.5;
      var lxD = (xA + xD) * 0.5;
      var lxS = (xD + xS) * 0.5;
      var lxR = (xS + xR) * 0.5;
      labelsHtml += '<text x="' + fmtNum(lxA) + '" y="' + fmtNum(h - 6) + '" text-anchor="middle" font-size="9.5" font-weight="600" font-family="ui-monospace, SFMono-Regular, Menlo, monospace" fill="' + p.lcdMuted + '">A</text>';
      labelsHtml += '<text x="' + fmtNum(lxD) + '" y="' + fmtNum(h - 6) + '" text-anchor="middle" font-size="9.5" font-weight="600" font-family="ui-monospace, SFMono-Regular, Menlo, monospace" fill="' + p.lcdMuted + '">D</text>';
      labelsHtml += '<text x="' + fmtNum(lxS) + '" y="' + fmtNum(h - 6) + '" text-anchor="middle" font-size="9.5" font-weight="600" font-family="ui-monospace, SFMono-Regular, Menlo, monospace" fill="' + p.lcdMuted + '">S</text>';
      labelsHtml += '<text x="' + fmtNum(lxR) + '" y="' + fmtNum(h - 6) + '" text-anchor="middle" font-size="9.5" font-weight="600" font-family="ui-monospace, SFMono-Regular, Menlo, monospace" fill="' + p.lcdMuted + '">R</text>';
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
      'viewBox="0 0 ' + w + ' ' + h + '" preserveAspectRatio="xMidYMid meet" ' +
      'role="img" aria-label="Envelope ADSR curve, A ' + Math.round(aVal) + ', D ' + Math.round(dVal) + ', S ' + Math.round(sVal) + ', R ' + Math.round(rVal) + '">' +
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
