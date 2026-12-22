(function (window) {
  'use strict';

  var SynthMod = window.SynthMod = window.SynthMod || {};
  var Components = SynthMod.Components = SynthMod.Components || {};

  var THEME_PALETTES = {
    braun: {
      bg: '#F3F1EC',
      deck: '#EAE6DE',
      well: '#E2DDD3',
      line: '#D6D0C5',
      ink: '#1C1B18',
      muted: '#5F5950',
      accent: '#D94E28',
      tone: '#D94E28',
      mod: '#3D6B82',
      space: '#2F6F5E',
      sync: '#2F6F5E',
      ghost: '#8C6D46',
      oled: '#1C1B18',
      fillOpacity: '0.14'
    },
    swiss: {
      bg: '#111214',
      deck: '#181A1E',
      well: '#131519',
      line: '#2A2D34',
      ink: '#F4F3EF',
      muted: '#939AA7',
      accent: '#F0A500',
      tone: '#F0A500',
      mod: '#F0A500',
      space: '#B5C0CF',
      sync: '#52C48A',
      ghost: '#C98B4A',
      oled: '#F0A500',
      fillOpacity: '0.13'
    },
    console: {
      bg: '#16191D',
      deck: '#1F242B',
      well: '#0D1014',
      line: '#2D343E',
      ink: '#E8EDF2',
      muted: '#94A0B0',
      accent: '#4E9AF1',
      tone: '#4E9AF1',
      mod: '#4E9AF1',
      space: '#5FB3A1',
      sync: '#4CC38A',
      ghost: '#E05A47',
      oled: '#F2B84B',
      fillOpacity: '0.18'
    },
    fluid: {
      bg: '#141316',
      deck: '#1D1C21',
      well: '#16151A',
      line: '#2C2A32',
      ink: '#FAF8F5',
      muted: '#A29DAA',
      accent: '#E86F51',
      tone: '#E86F51',
      mod: '#4EA8DE',
      space: '#70C1B3',
      sync: '#70C1B3',
      ghost: '#F2B84B',
      oled: '#FAF8F5',
      fillOpacity: '0.20'
    }
  };

  function getPalette(themeId) {
    if (themeId && THEME_PALETTES[themeId]) {
      return THEME_PALETTES[themeId];
    }
    return THEME_PALETTES.braun;
  }

  function clamp(val, min, max) {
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

    var w = isCompact ? 220 : 360;
    var h = isCompact ? 76 : 128;
    var padL = isCompact ? 10 : 16;
    var padR = isCompact ? 10 : 16;
    var padT = isCompact ? 10 : 18;
    var padB = isCompact ? 10 : 20;

    var plotW = w - padL - padR;
    var plotH = h - padT - padB;
    var baseY = padT + plotH;
    var passY = padT + plotH * 0.42;
    var unitH = baseY - passY;

    // Normalized cutoff on frequency axis (0.14..0.90)
    var fcNorm = 0.14 + (fcVal / 127) * 0.76;
    var fcX = padL + fcNorm * plotW;

    // Resonance Q factor mapped smoothly (0.65 .. 4.6)
    var qNorm = qVal / 127;
    var q = 0.68 + Math.pow(qNorm, 1.35) * 3.9;

    function magAt(normX) {
      var u = Math.pow(10, (normX - fcNorm) * 2.15);
      var denom = Math.sqrt(Math.pow(1 - u * u, 2) + Math.pow(u / q, 2));
      var mag = denom > 0.0001 ? 1 / denom : 1;
      // Soft peak cap so high Q stays visually dramatic yet inside plot frame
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
      if (y < padT - 2) {
        y = padT - 2;
      }
      linePts.push((i === 0 ? 'M' : 'L') + fmtNum(x) + ',' + fmtNum(y));
    }

    var linePath = linePts.join(' ');
    var areaPath = linePath + ' L' + fmtNum(padL + plotW) + ',' + fmtNum(baseY) + ' L' + fmtNum(padL) + ',' + fmtNum(baseY) + ' Z';

    var dotM = magAt(fcNorm);
    var dotY = baseY - dotM * unitH;
    if (dotY < padT) {
      dotY = padT;
    }

    var strokeColor = getRoleColor(themeId, 'tone');
    var gridColor = p.line;
    var mutedColor = p.muted;
    var dotRingColor = p.well;

    var gridHtml = '';
    var gy1 = padT + plotH * 0.25;
    var gy2 = padT + plotH * 0.50;
    var gy3 = padT + plotH * 0.75;
    gridHtml += '<line x1="' + fmtNum(padL) + '" y1="' + fmtNum(gy1) + '" x2="' + fmtNum(padL + plotW) + '" y2="' + fmtNum(gy1) + '" stroke="' + gridColor + '" stroke-width="1" stroke-dasharray="2,3" opacity="0.65" />';
    gridHtml += '<line x1="' + fmtNum(padL) + '" y1="' + fmtNum(gy2) + '" x2="' + fmtNum(padL + plotW) + '" y2="' + fmtNum(gy2) + '" stroke="' + gridColor + '" stroke-width="1" opacity="0.7" />';
    gridHtml += '<line x1="' + fmtNum(padL) + '" y1="' + fmtNum(gy3) + '" x2="' + fmtNum(padL + plotW) + '" y2="' + fmtNum(gy3) + '" stroke="' + gridColor + '" stroke-width="1" stroke-dasharray="2,3" opacity="0.65" />';
    gridHtml += '<line x1="' + fmtNum(fcX) + '" y1="' + fmtNum(padT) + '" x2="' + fmtNum(fcX) + '" y2="' + fmtNum(baseY) + '" stroke="' + strokeColor + '" stroke-width="1" stroke-dasharray="2,3" opacity="0.38" />';

    var labelsHtml = '';
    if (!isCompact) {
      labelsHtml += '<text x="' + fmtNum(padL + plotW) + '" y="' + fmtNum(padT + 10) + '" text-anchor="end" font-size="10" font-family="ui-monospace, SFMono-Regular, Menlo, monospace" fill="' + mutedColor + '">' + formatFreqHz(fcVal) + '</text>';
      labelsHtml += '<text x="' + fmtNum(padL) + '" y="' + fmtNum(h - 5) + '" text-anchor="start" font-size="9.5" font-family="ui-monospace, SFMono-Regular, Menlo, monospace" fill="' + mutedColor + '">20Hz</text>';
      labelsHtml += '<text x="' + fmtNum(padL + plotW * 0.5) + '" y="' + fmtNum(h - 5) + '" text-anchor="middle" font-size="9.5" font-family="ui-monospace, SFMono-Regular, Menlo, monospace" fill="' + mutedColor + '">1kHz</text>';
      labelsHtml += '<text x="' + fmtNum(padL + plotW) + '" y="' + fmtNum(h - 5) + '" text-anchor="end" font-size="9.5" font-family="ui-monospace, SFMono-Regular, Menlo, monospace" fill="' + mutedColor + '">18kHz</text>';
    }

    var dotR = isCompact ? 3.5 : 4.5;
    var haloR = isCompact ? 7 : 9;

    return '' +
      '<svg class="sm-curve-svg sm-filter-svg' + (isCompact ? ' is-compact' : '') + '" ' +
      'viewBox="0 0 ' + w + ' ' + h + '" preserveAspectRatio="xMidYMid meet" ' +
      'role="img" aria-label="Filter response curve, cutoff ' + Math.round(fcVal) + ', resonance ' + Math.round(qVal) + '">' +
      gridHtml +
      '<path d="' + areaPath + '" fill="' + strokeColor + '" fill-opacity="' + p.fillOpacity + '" />' +
      '<path d="' + linePath + '" fill="none" stroke="' + strokeColor + '" stroke-width="' + (isCompact ? '2' : '2.25') + '" stroke-linejoin="round" stroke-linecap="round" />' +
      '<circle cx="' + fmtNum(fcX) + '" cy="' + fmtNum(dotY) + '" r="' + haloR + '" fill="' + strokeColor + '" fill-opacity="0.22" />' +
      '<circle cx="' + fmtNum(fcX) + '" cy="' + fmtNum(dotY) + '" r="' + dotR + '" fill="' + strokeColor + '" stroke="' + dotRingColor + '" stroke-width="1.75" />' +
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

    var w = isCompact ? 220 : 360;
    var h = isCompact ? 76 : 128;
    var padL = isCompact ? 10 : 16;
    var padR = isCompact ? 10 : 16;
    var padT = isCompact ? 10 : 18;
    var padB = isCompact ? 10 : 20;

    var plotW = w - padL - padR;
    var plotH = h - padT - padB;
    var baseY = padT + plotH;
    var topY = padT + 2;

    // Gentle perceptual weights so every ADSR stage stays clearly visible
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
    var gridColor = p.line;
    var mutedColor = p.muted;
    var dotRingColor = p.well;
    var rDot = isCompact ? 2.6 : 3.4;

    var gridHtml = '';
    var midY = padT + plotH * 0.5;
    gridHtml += '<line x1="' + fmtNum(padL) + '" y1="' + fmtNum(midY) + '" x2="' + fmtNum(padL + plotW) + '" y2="' + fmtNum(midY) + '" stroke="' + gridColor + '" stroke-width="1" stroke-dasharray="2,3" opacity="0.6" />';
    gridHtml += '<line x1="' + fmtNum(padL) + '" y1="' + fmtNum(baseY) + '" x2="' + fmtNum(padL + plotW) + '" y2="' + fmtNum(baseY) + '" stroke="' + gridColor + '" stroke-width="1" opacity="0.85" />';
    gridHtml += '<line x1="' + fmtNum(xA) + '" y1="' + fmtNum(topY) + '" x2="' + fmtNum(xA) + '" y2="' + fmtNum(baseY) + '" stroke="' + strokeColor + '" stroke-width="1" stroke-dasharray="2,3" opacity="0.28" />';
    gridHtml += '<line x1="' + fmtNum(xS) + '" y1="' + fmtNum(yS) + '" x2="' + fmtNum(xS) + '" y2="' + fmtNum(baseY) + '" stroke="' + strokeColor + '" stroke-width="1" stroke-dasharray="2,3" opacity="0.28" />';

    var nodesHtml = '';
    nodesHtml += '<circle cx="' + fmtNum(xA) + '" cy="' + fmtNum(topY) + '" r="' + rDot + '" fill="' + strokeColor + '" stroke="' + dotRingColor + '" stroke-width="1.5" />';
    nodesHtml += '<circle cx="' + fmtNum(xD) + '" cy="' + fmtNum(yS) + '" r="' + rDot + '" fill="' + strokeColor + '" stroke="' + dotRingColor + '" stroke-width="1.5" />';
    nodesHtml += '<circle cx="' + fmtNum(xS) + '" cy="' + fmtNum(yS) + '" r="' + rDot + '" fill="' + strokeColor + '" stroke="' + dotRingColor + '" stroke-width="1.5" />';
    nodesHtml += '<circle cx="' + fmtNum(xR) + '" cy="' + fmtNum(baseY) + '" r="' + rDot + '" fill="' + strokeColor + '" stroke="' + dotRingColor + '" stroke-width="1.5" />';

    var labelsHtml = '';
    if (!isCompact) {
      var lxA = (x0 + xA) * 0.5;
      var lxD = (xA + xD) * 0.5;
      var lxS = (xD + xS) * 0.5;
      var lxR = (xS + xR) * 0.5;
      labelsHtml += '<text x="' + fmtNum(lxA) + '" y="' + fmtNum(h - 5) + '" text-anchor="middle" font-size="9.5" font-family="ui-monospace, SFMono-Regular, Menlo, monospace" fill="' + mutedColor + '">A</text>';
      labelsHtml += '<text x="' + fmtNum(lxD) + '" y="' + fmtNum(h - 5) + '" text-anchor="middle" font-size="9.5" font-family="ui-monospace, SFMono-Regular, Menlo, monospace" fill="' + mutedColor + '">D</text>';
      labelsHtml += '<text x="' + fmtNum(lxS) + '" y="' + fmtNum(h - 5) + '" text-anchor="middle" font-size="9.5" font-family="ui-monospace, SFMono-Regular, Menlo, monospace" fill="' + mutedColor + '">S</text>';
      labelsHtml += '<text x="' + fmtNum(lxR) + '" y="' + fmtNum(h - 5) + '" text-anchor="middle" font-size="9.5" font-family="ui-monospace, SFMono-Regular, Menlo, monospace" fill="' + mutedColor + '">R</text>';
    }

    return '' +
      '<svg class="sm-curve-svg sm-env-svg' + (isCompact ? ' is-compact' : '') + '" ' +
      'viewBox="0 0 ' + w + ' ' + h + '" preserveAspectRatio="xMidYMid meet" ' +
      'role="img" aria-label="Envelope ADSR curve, A ' + Math.round(aVal) + ', D ' + Math.round(dVal) + ', S ' + Math.round(sVal) + ', R ' + Math.round(rVal) + '">' +
      gridHtml +
      '<path d="' + areaPath + '" fill="' + strokeColor + '" fill-opacity="' + p.fillOpacity + '" />' +
      '<path d="' + linePath + '" fill="none" stroke="' + strokeColor + '" stroke-width="' + (isCompact ? '2' : '2.25') + '" stroke-linejoin="round" stroke-linecap="round" />' +
      nodesHtml +
      labelsHtml +
      '</svg>';
  }

  Components.getRoleColor = getRoleColor;
  Components.renderFilterCurveSvg = renderFilterCurveSvg;
  Components.renderEnvSvg = renderEnvSvg;
})(window);
