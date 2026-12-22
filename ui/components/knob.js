(function (window) {
  'use strict';

  var SynthMod = window.SynthMod = window.SynthMod || {};
  var Components = SynthMod.Components = SynthMod.Components || {};
  var Dom = SynthMod.Dom || {};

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

  function clampVal(v) {
    if (typeof Dom.clamp === 'function') {
      return Math.round(Dom.clamp(v, 0, 127));
    }
    var n = Math.round(Number(v));
    if (isNaN(n)) {
      return 0;
    }
    if (n < 0) {
      return 0;
    }
    if (n > 127) {
      return 127;
    }
    return n;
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

  function getAccentColor(themeId, role, explicitAccent) {
    if (explicitAccent) {
      return explicitAccent;
    }
    if (Components.getRoleColor) {
      return Components.getRoleColor(themeId, role || 'tone');
    }
    return getKnobStyle(themeId).accent;
  }

  function renderTicks(cx, cy, size, style, isVector) {
    var tickOuterR = (size / 2) - 1.2;
    var tickInnerMinor = tickOuterR - (size <= 54 ? 2.8 : 3.4);
    var tickInnerMajor = tickOuterR - (size <= 54 ? 4.4 : 5.2);
    var html = '';
    var ti;
    var tDeg;
    var isMajor;
    var tp0;
    var tp1;
    for (ti = 0; ti <= 10; ti++) {
      tDeg = START_DEG + (ti / 10) * SWEEP_DEG;
      isMajor = (ti === 0 || ti === 5 || ti === 10);
      tp0 = polar(cx, cy, isMajor ? tickInnerMajor : tickInnerMinor, tDeg);
      tp1 = polar(cx, cy, tickOuterR, tDeg);
      html += '<line x1="' + fmt(tp0.x) + '" y1="' + fmt(tp0.y) + '" ' +
        'x2="' + fmt(tp1.x) + '" y2="' + fmt(tp1.y) + '" ' +
        'stroke="' + (isMajor ? style.tickMajor : style.tick) + '" ' +
        'stroke-width="' + (isVector ? '1' : (isMajor ? '1.4' : '1')) + '" ' +
        'stroke-linecap="' + (isVector ? 'butt' : 'round') + '" />';
    }
    return { html: html, tickInnerMajor: tickInnerMajor };
  }

  function renderKnobSvg(val, opts) {
    var o = opts || {};
    var v = clampVal(val);
    var size = o.size || 64;
    var themeNorm = normalizeTheme(o.themeId);
    var style = getKnobStyle(themeNorm);
    var stroke = o.stroke || (themeNorm === 'vector' ? 1.6 : (size <= 54 ? 3.2 : 3.8));
    var accent = themeNorm === 'vector' ? style.accent : getAccentColor(themeNorm, o.role || 'tone', o.accent);
    var modAmt = Number(o.modAmt || 0);
    var ghostVal = (o.ghostVal === null || o.ghostVal === undefined) ? -1 : Number(o.ghostVal);

    var cx = size / 2;
    var cy = size / 2;
    var endDeg = START_DEG + SWEEP_DEG;
    var valDeg = START_DEG + (v / 127) * SWEEP_DEG;
    var ticks = renderTicks(cx, cy, size, style, themeNorm === 'vector');

    // === Skin 3: Retro Vector (Tektronix P31 hollow wireframe dial) ===
    if (themeNorm === 'vector') {
      var vOuterR = ticks.tickInnerMajor - 2;
      if (vOuterR < 10) { vOuterR = 10; }
      var vArcR = vOuterR;
      var vTrackPath = describeArc(cx, cy, vArcR, START_DEG, endDeg);
      var vValPath = v > 0 ? describeArc(cx, cy, vArcR, START_DEG, valDeg) : '';
      var vHubR = Math.max(2.6, size * 0.055);
      var vp0 = polar(cx, cy, vHubR, valDeg);
      var vp1 = polar(cx, cy, vOuterR, valDeg);
      var vGhostHtml = '';
      if (!isNaN(ghostVal) && ghostVal >= 0 && Math.abs(ghostVal - v) > 2) {
        var vgp = polar(cx, cy, vArcR, START_DEG + (clampVal(ghostVal) / 127) * SWEEP_DEG);
        vGhostHtml = '<circle cx="' + fmt(vgp.x) + '" cy="' + fmt(vgp.y) + '" r="2.6" fill="' + style.bg + '" stroke="' + style.node + '" stroke-width="1" />';
      }
      return '' +
        '<svg class="sm-knob-svg sm-knob-vector" data-sm-knob-svg="1" width="' + size + '" height="' + size + '" viewBox="0 0 ' + size + ' ' + size + '" aria-hidden="true">' +
        ticks.html +
        '<circle cx="' + fmt(cx) + '" cy="' + fmt(cy) + '" r="' + fmt(vOuterR) + '" fill="none" stroke="' + style.track + '" stroke-width="1" />' +
        '<path d="' + vTrackPath + '" fill="none" stroke="' + style.track + '" stroke-width="1" />' +
        (vValPath ? '<path d="' + vValPath + '" fill="none" stroke="' + style.accent + '" stroke-width="1.6" />' : '') +
        '<line x1="' + fmt(vp0.x) + '" y1="' + fmt(vp0.y) + '" x2="' + fmt(vp1.x) + '" y2="' + fmt(vp1.y) + '" stroke="' + style.pointer + '" stroke-width="1.5" />' +
        '<circle cx="' + fmt(cx) + '" cy="' + fmt(cy) + '" r="' + fmt(vHubR) + '" fill="' + style.bg + '" stroke="' + style.ring + '" stroke-width="1" />' +
        '<circle cx="' + fmt(vp1.x) + '" cy="' + fmt(vp1.y) + '" r="2.1" fill="' + style.node + '" />' +
        vGhostHtml +
        '</svg>';
    }

    var showMod = !isNaN(modAmt) && Math.abs(modAmt) > 0 && themeNorm === 'hardware';
    var trackR = ticks.tickInnerMajor - (stroke * 0.65) - (showMod ? 2.6 : 1.5);
    if (trackR < 10) { trackR = 10; }
    var capR = Math.max(6, trackR - stroke * 0.95 - 1.8);
    var innerRingR = Math.max(3, capR - (size <= 54 ? 2.8 : 3.5));

    var trackPath = describeArc(cx, cy, trackR, START_DEG, endDeg);
    var valPath = v > 0 ? describeArc(cx, cy, trackR, START_DEG, valDeg) : '';

    var modPathHtml = '';
    if (showMod) {
      var targetVal = clampVal(v + modAmt);
      if (targetVal !== v) {
        var modEndDeg = START_DEG + (targetVal / 127) * SWEEP_DEG;
        var modR = trackR + stroke * 0.85 + 0.8;
        var modD = describeArc(cx, cy, modR, valDeg, modEndDeg);
        if (modD) {
          modPathHtml = '<path d="' + modD + '" fill="none" stroke="' + style.mod + '" stroke-width="1.8" stroke-linecap="round" opacity="0.78" />';
        }
      }
    }

    var ghostHtml = '';
    if (!isNaN(ghostVal) && ghostVal >= 0 && Math.abs(ghostVal - v) > 2) {
      var clampedGhost = clampVal(ghostVal);
      var ghostDeg = START_DEG + (clampedGhost / 127) * SWEEP_DEG;
      var gp = polar(cx, cy, trackR, ghostDeg);
      ghostHtml = '' +
        '<circle cx="' + fmt(gp.x) + '" cy="' + fmt(gp.y) + '" r="4" fill="' + style.ghost + '" fill-opacity="0.32" />' +
        '<circle cx="' + fmt(gp.x) + '" cy="' + fmt(gp.y) + '" r="2.4" fill="' + style.ghost + '" stroke="' + style.rim + '" stroke-width="0.9" />';
    }

    gradSeq = (gradSeq + 1) % 1000000;

    // === Skin 2: Brushed Metal (Lathe-turned brushed aluminum knob) ===
    if (themeNorm === 'metal') {
      var skirtGradId = 'sm-kskirt-' + gradSeq;
      var mCapGradId = 'sm-kmcap-' + gradSeq;
      var centerCapR = Math.max(4, capR * 0.72);
      var mpInner = polar(cx, cy, Math.max(1.5, centerCapR * 0.28), valDeg);
      var mpOuter = polar(cx, cy, Math.max(3, capR - 0.8), valDeg);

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
        '<svg class="sm-knob-svg sm-knob-metal" data-sm-knob-svg="1" width="' + size + '" height="' + size + '" viewBox="0 0 ' + size + ' ' + size + '" aria-hidden="true">' +
        mDefs +
        ticks.html +
        '<path d="' + trackPath + '" fill="none" stroke="' + style.track + '" stroke-width="' + fmt(Math.max(2.2, stroke - 0.6)) + '" stroke-linecap="round" opacity="0.55" />' +
        (valPath ? '<path d="' + valPath + '" fill="none" stroke="' + accent + '" stroke-width="' + fmt(Math.max(2.4, stroke - 0.4)) + '" stroke-linecap="round" />' : '') +
        '<circle cx="' + fmt(cx) + '" cy="' + fmt(cy + (size <= 54 ? 1.8 : 2.2)) + '" r="' + fmt(capR + 0.8) + '" fill="' + style.shadow + '" />' +
        '<circle cx="' + fmt(cx) + '" cy="' + fmt(cy) + '" r="' + fmt(capR + 0.7) + '" fill="url(#' + skirtGradId + ')" stroke="' + style.rim + '" stroke-width="0.9" />' +
        '<circle cx="' + fmt(cx) + '" cy="' + fmt(cy) + '" r="' + fmt(centerCapR) + '" fill="url(#' + mCapGradId + ')" stroke="' + style.ring + '" stroke-width="0.8" />' +
        '<line x1="' + fmt(mpInner.x) + '" y1="' + fmt(mpInner.y) + '" x2="' + fmt(mpOuter.x) + '" y2="' + fmt(mpOuter.y) + '" stroke="' + style.pointer + '" stroke-width="' + (size <= 54 ? '2' : '2.4') + '" stroke-linecap="round" />' +
        ghostHtml +
        '</svg>';
    }

    // === Skin 1: Classic Hardware (Dark anodized rubberized cap) ===
    var gradId = 'sm-kcap-' + gradSeq;
    var pInner = polar(cx, cy, Math.max(1.5, capR * 0.28), valDeg);
    var pOuter = polar(cx, cy, Math.max(3, capR - 1.2), valDeg);

    var defsHtml = '<defs>' +
      '<radialGradient id="' + gradId + '" cx="38%" cy="30%" r="72%">' +
      '<stop offset="0%" stop-color="' + style.capTop + '" />' +
      '<stop offset="100%" stop-color="' + style.capBot + '" />' +
      '</radialGradient>' +
      '</defs>';

    return '' +
      '<svg class="sm-knob-svg sm-knob-hardware" data-sm-knob-svg="1" width="' + size + '" height="' + size + '" viewBox="0 0 ' + size + ' ' + size + '" aria-hidden="true">' +
      defsHtml +
      ticks.html +
      '<path d="' + trackPath + '" fill="none" stroke="' + style.track + '" stroke-width="' + fmt(stroke) + '" stroke-linecap="round" />' +
      (valPath ? '<path d="' + valPath + '" fill="none" stroke="' + accent + '" stroke-width="' + fmt(stroke) + '" stroke-linecap="round" />' : '') +
      modPathHtml +
      '<circle cx="' + fmt(cx) + '" cy="' + fmt(cy + (size <= 54 ? 1.8 : 2.2)) + '" r="' + fmt(capR + 0.6) + '" fill="' + style.shadow + '" />' +
      '<circle cx="' + fmt(cx) + '" cy="' + fmt(cy) + '" r="' + fmt(capR + 0.8) + '" fill="' + style.rim + '" />' +
      '<circle cx="' + fmt(cx) + '" cy="' + fmt(cy) + '" r="' + fmt(capR) + '" fill="url(#' + gradId + ')" stroke="' + style.ring + '" stroke-width="0.8" />' +
      '<circle cx="' + fmt(cx) + '" cy="' + fmt(cy) + '" r="' + fmt(innerRingR) + '" fill="none" stroke="' + style.ring + '" stroke-width="0.7" opacity="0.6" />' +
      '<line x1="' + fmt(pInner.x) + '" y1="' + fmt(pInner.y) + '" x2="' + fmt(pOuter.x) + '" y2="' + fmt(pOuter.y) + '" stroke="' + style.pointer + '" stroke-width="' + (size <= 54 ? '1.9' : '2.3') + '" stroke-linecap="round" />' +
      ghostHtml +
      '</svg>';
  }

  function renderLabelControlHtml(index, label, defaultLabel, isEditing, isRenamed, isConsole) {
    var safeLabel = escapeHtml(label);
    var safeDefault = escapeHtml(defaultLabel);
    var cls = isConsole ? 'sm-scribble-well' : 'sm-knob-label-wrap';

    if (isEditing) {
      return '' +
        '<div class="' + cls + ' is-editing">' +
        '<input type="text" class="sm-rename-input" data-sm-rename-input="' + index + '" ' +
        'value="' + safeLabel + '" maxlength="24" ' +
        'aria-label="Rename control ' + safeDefault + '" />' +
        '</div>';
    }

    var dotHtml = isRenamed
      ? '<span class="sm-renamed-dot" title="Renamed from ' + safeDefault + '" aria-hidden="true"></span>'
      : '';

    return '' +
      '<div class="' + cls + '">' +
      '<button type="button" class="sm-knob-label-btn" data-sm-rename-trigger="' + index + '" ' +
      'title="Click to rename (default: ' + safeDefault + ')">' +
      '<span class="sm-knob-label-text">' + safeLabel + '</span>' +
      dotHtml +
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
    var value = clampVal(o.value);
    var addr = o.addr ? String(o.addr) : '';
    var role = o.role || 'tone';
    var modAmt = Number(o.modAmt || 0);
    var ghostVal = (o.ghostVal === null || o.ghostVal === undefined) ? -1 : Number(o.ghostVal);
    var themeId = o.themeId || 'hardware';
    var themeNorm = normalizeTheme(themeId);
    var size = o.size || 64;
    var stroke = o.stroke || (themeNorm === 'vector' ? 1.6 : (size <= 54 ? 3.2 : 3.8));
    var isEditing = Boolean(o.isEditing);
    var boundCC = (o.boundCC === null || o.boundCC === undefined || o.boundCC === '') ? null : Number(o.boundCC);
    var isLearnActive = Boolean(o.isLearnActive);
    var isLearnTarget = Boolean(o.isLearnTarget);
    var isRenamed = label !== defaultLabel;
    var isConsole = themeId === 'console';
    var accent = getAccentColor(themeNorm, role, o.accent);
    var hasGhost = !isNaN(ghostVal) && ghostVal >= 0 && Math.abs(ghostVal - value) > 2;

    var cardClasses = ['sm-knob-card', 'role-' + role];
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

    var labelHtml = renderLabelControlHtml(index, label, defaultLabel, isEditing, isRenamed, isConsole);

    var badgesHtml = '';
    if (boundCC !== null && !isNaN(boundCC)) {
      badgesHtml += '<span class="sm-cc-badge" title="Bound to external MIDI CC ' + boundCC + '">CC ' + boundCC + '</span>';
    }
    if (isLearnActive) {
      badgesHtml += '<span class="sm-learn-badge">' + (isLearnTarget ? 'Target' : 'Learn') + '</span>';
    }
    var ghostBadgeHtml = '<span class="sm-ghost-badge" data-sm-ghost-badge="' + index + '"' +
      (hasGhost ? '' : ' style="display:none;"') +
      ' title="Hardware pickup position">HW ' + (ghostVal >= 0 ? clampVal(ghostVal) : 0) + '</span>';

    var addrHtml = addr ? '<span class="sm-knob-addr">' + escapeHtml(addr) + '</span>' : '';

    var knobSvg = renderKnobSvg(value, {
      size: size,
      stroke: stroke,
      accent: accent,
      themeId: themeId,
      role: role,
      modAmt: modAmt,
      ghostVal: ghostVal
    });

    var subMetaHtml = (badgesHtml || addrHtml || hasGhost)
      ? '<div class="sm-knob-badges">' + ghostBadgeHtml + badgesHtml + addrHtml + '</div>'
      : ghostBadgeHtml;

    var metaHtml = '' +
      '<div class="sm-knob-meta">' +
      '<span class="sm-knob-val" data-sm-knob-val="' + index + '">' + value + '</span>' +
      subMetaHtml +
      '</div>';

    var dialHtml = '' +
      '<div class="sm-knob-dial" data-sm-knob-dial="' + index + '" ' +
      'role="slider" tabindex="0" ' +
      'aria-valuemin="0" aria-valuemax="127" aria-valuenow="' + value + '" ' +
      'aria-label="' + escapeHtml(label) + '">' +
      '<span class="sm-knob-svg-wrap" data-sm-knob-svg-wrap="' + index + '">' + knobSvg + '</span>' +
      '</div>';

    return '' +
      '<div class="' + cardClasses.join(' ') + '" ' +
      'data-sm-knob-card="' + index + '" ' +
      'data-sm-role="' + escapeHtml(role) + '" ' +
      'data-sm-theme="' + escapeHtml(themeId) + '" ' +
      'data-sm-size="' + size + '" ' +
      'data-sm-stroke="' + stroke + '" ' +
      'data-sm-accent="' + escapeHtml(accent) + '" ' +
      'data-sm-mod-amt="' + modAmt + '" ' +
      'data-sm-ghost-val="' + ghostVal + '">' +
      (isConsole ? labelHtml + dialHtml + metaHtml : dialHtml + metaHtml + labelHtml) +
      '</div>';
  }

  function updateCardLive(cardEl, index, value) {
    if (!cardEl) {
      return;
    }
    var v = clampVal(value);
    var dial = cardEl.querySelector('[data-sm-knob-dial="' + index + '"]');
    var wrap = cardEl.querySelector('[data-sm-knob-svg-wrap="' + index + '"]');
    var valEl = cardEl.querySelector('[data-sm-knob-val="' + index + '"]');
    var ghostBadge = cardEl.querySelector('[data-sm-ghost-badge="' + index + '"]');

    var themeId = cardEl.getAttribute('data-sm-theme') || 'hardware';
    var role = cardEl.getAttribute('data-sm-role') || 'tone';
    var size = parseInt(cardEl.getAttribute('data-sm-size') || '64', 10) || 64;
    var stroke = parseFloat(cardEl.getAttribute('data-sm-stroke') || '3.8') || 3.8;
    var accent = cardEl.getAttribute('data-sm-accent') || '';
    var modAmt = parseFloat(cardEl.getAttribute('data-sm-mod-amt') || '0') || 0;
    var ghostVal = parseFloat(cardEl.getAttribute('data-sm-ghost-val') || '-1');
    if (isNaN(ghostVal)) {
      ghostVal = -1;
    }

    if (wrap) {
      wrap.innerHTML = renderKnobSvg(v, {
        size: size,
        stroke: stroke,
        accent: accent,
        themeId: themeId,
        role: role,
        modAmt: modAmt,
        ghostVal: ghostVal
      });
    }
    if (valEl) {
      valEl.textContent = String(v);
    }
    if (dial) {
      dial.setAttribute('aria-valuenow', String(v));
    }
    if (ghostBadge) {
      var showGhost = ghostVal >= 0 && Math.abs(ghostVal - v) > 2;
      ghostBadge.style.display = showGhost ? '' : 'none';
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

    function applyValue(cardEl, index, nextVal) {
      var v = clampVal(nextVal);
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
      var startVal = clampVal(store.getParamValue(index));
      var currentVal = startVal;
      var accumVal = startVal;
      var lastY = startY;
      var fineLatched = false;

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
        var pxPerUnit = isFine ? 5.4 : 1.35;

        accumVal = accumVal + (dyStep / pxPerUnit);
        if (accumVal < 0) {
          accumVal = 0;
        }
        if (accumVal > 127) {
          accumVal = 127;
        }

        var nextRounded = Math.round(accumVal);
        if (nextRounded !== currentVal) {
          currentVal = applyValue(cardEl, index, nextRounded);
        }
      }

      function finish() {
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
        if (isTouch) {
          window.removeEventListener('touchmove', onMove);
          window.removeEventListener('touchend', finish);
          window.removeEventListener('touchcancel', finish);
        } else {
          window.removeEventListener('mousemove', onMove);
          window.removeEventListener('mouseup', finish);
        }
        activeCleanup = null;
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
            dialEl.focus();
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
            var savedVal = clampVal(store.getSavedParamValue(index));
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

            var step = ev.shiftKey ? 1 : 4;
            var cur = clampVal(store.getParamValue(index));
            var next = null;

            if (key === 'ArrowUp' || key === 'ArrowRight') {
              next = cur + step;
            } else if (key === 'ArrowDown' || key === 'ArrowLeft') {
              next = cur - step;
            } else if (key === 'Home') {
              next = 0;
            } else if (key === 'End') {
              next = 127;
            } else {
              return;
            }

            ev.preventDefault();
            var clamped = clampVal(next);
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

  Components.renderKnobSvg = renderKnobSvg;
  Components.renderKnobCardHtml = renderKnobCardHtml;
  Components.bindKnobCards = bindKnobCards;
})(window);
