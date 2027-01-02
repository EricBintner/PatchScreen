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

  function clampNum(v, min, max) {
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

  function valNorm(v, min, max) {
    if (max === min) {
      return 0;
    }
    var n = (v - min) / (max - min);
    if (n < 0) { return 0; }
    if (n > 1) { return 1; }
    return n;
  }

  function getRange(spec, liveState) {
    var s = spec || {};
    var ls = liveState || {};
    var min = (ls.min !== null && ls.min !== undefined && !isNaN(Number(ls.min)))
      ? Number(ls.min)
      : ((s.min !== null && s.min !== undefined && !isNaN(Number(s.min))) ? Number(s.min) : 0);
    var max = (ls.max !== null && ls.max !== undefined && !isNaN(Number(ls.max)))
      ? Number(ls.max)
      : ((s.max !== null && s.max !== undefined && !isNaN(Number(s.max))) ? Number(s.max) : 127);
    if (max < min) {
      return { min: max, max: min };
    }
    return { min: min, max: max };
  }

  function getLabel(spec, liveState, index) {
    var s = spec || {};
    var ls = liveState || {};
    if (ls.label !== undefined && ls.label !== null && String(ls.label).length > 0) {
      return String(ls.label);
    }
    if (s.label !== undefined && s.label !== null && String(s.label).length > 0) {
      return String(s.label);
    }
    if (ls.defaultLabel !== undefined && ls.defaultLabel !== null && String(ls.defaultLabel).length > 0) {
      return String(ls.defaultLabel);
    }
    return 'Param ' + (index + 1);
  }

  function getDefaultLabel(spec, liveState, fallbackLabel) {
    var s = spec || {};
    var ls = liveState || {};
    if (ls.defaultLabel !== undefined && ls.defaultLabel !== null && String(ls.defaultLabel).length > 0) {
      return String(ls.defaultLabel);
    }
    if (s.label !== undefined && s.label !== null && String(s.label).length > 0) {
      return String(s.label);
    }
    return fallbackLabel;
  }

  function renderLabelHtml(index, label, defaultLabel, isEditing, isRenamed, isLearnActive) {
    var safeLabel = esc(label);
    var safeDefault = esc(defaultLabel);
    if (isEditing) {
      return '' +
        '<div class="sm-hw-lbl-wrap is-editing">' +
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
    var editCueHtml = isLearnActive ? '' : '<span class="sm-edit-cue" aria-hidden="true">&#9998;</span>';
    return '' +
      '<div class="sm-hw-lbl-wrap">' +
      '<button type="button" class="sm-knob-label-btn sm-hw-label-btn" data-sm-rename-trigger="' + index + '" ' +
      'aria-label="Rename ' + safeLabel + '" title="Click to rename · Blank resets to ' + safeDefault + '">' +
      '<span class="sm-knob-label-text">' + safeLabel + '</span>' +
      dotHtml +
      editCueHtml +
      '</button>' +
      '</div>';
  }

  function renderBadgesHtml(index, boundCC, isLearnActive, isLearnTarget, ghostVal, hasGhost) {
    var html = '';
    if (hasGhost) {
      html += '<span class="sm-ghost-badge" data-sm-ghost-badge="' + index + '" title="Physical control at ' + ghostVal + '">HW ' + ghostVal + '</span>';
    } else {
      html += '<span class="sm-ghost-badge" data-sm-ghost-badge="' + index + '" style="display:none;"></span>';
    }
    if (boundCC !== null && boundCC !== undefined && boundCC !== '' && !isNaN(Number(boundCC))) {
      html += '<span class="sm-cc-badge">CC ' + Number(boundCC) + '</span>';
    }
    if (isLearnActive) {
      html += '<span class="sm-learn-badge">' + (isLearnTarget ? 'Move ctrl…' : 'Tap to map') + '</span>';
    }
    return html;
  }

  /* --- Crisp Inline SVG Waveform & Filter Icons (14+ IDs) --- */
  var ICON_PATHS = {
    wave_saw: '<polyline points="2,13 2,3 14,13 14,3" fill="none" stroke="currentColor" stroke-width="1.5" stroke-linejoin="round" stroke-linecap="round" />',
    wave_sqr: '<polyline points="2,12 2,4 8,4 8,12 14,12 14,4" fill="none" stroke="currentColor" stroke-width="1.5" stroke-linejoin="miter" />',
    wave_tri: '<polyline points="2,8 5,3 11,13 14,8" fill="none" stroke="currentColor" stroke-width="1.5" stroke-linejoin="round" stroke-linecap="round" />',
    wave_sin: '<path d="M2,8 C4,1 6,1 8,8 C10,15 12,15 14,8" fill="none" stroke="currentColor" stroke-width="1.5" stroke-linecap="round" />',
    wave_vox: '<path d="M2,9 L3.5,5 L5,11 L6.5,3 L8,13 L9.5,4 L11,11 L12.5,6 L14,9" fill="none" stroke="currentColor" stroke-width="1.3" stroke-linejoin="round" stroke-linecap="round" />',
    wave_dwgs: '<polyline points="2,11 4,11 4,6 6,6 6,3 8,3 8,9 10,9 10,13 12,13 12,8 14,8" fill="none" stroke="currentColor" stroke-width="1.3" stroke-linejoin="miter" />',
    wave_noise: '<polyline points="2,8 3.2,4 4.4,12 5.6,3 6.8,11 8,5 9.2,13 10.4,4 11.6,10 12.8,6 14,8" fill="none" stroke="currentColor" stroke-width="1.2" stroke-linejoin="round" stroke-linecap="round" />',
    wave_sh: '<polyline points="2,11 5,11 5,4 8,4 8,13 11,13 11,7 14,7" fill="none" stroke="currentColor" stroke-width="1.4" stroke-linejoin="miter" />',
    wave_ext: '<circle cx="10.5" cy="8" r="3.5" fill="none" stroke="currentColor" stroke-width="1.3" /><circle cx="10.5" cy="8" r="1.2" fill="currentColor" /><polyline points="1.5,8 6,8" fill="none" stroke="currentColor" stroke-width="1.4" /><polyline points="4,5.5 6.3,8 4,10.5" fill="none" stroke="currentColor" stroke-width="1.3" />',
    flt_lpf24: '<path d="M2,6 L7,6 C8.5,6 9,4.5 9.5,6 L10.8,13 L14,13" fill="none" stroke="currentColor" stroke-width="1.5" stroke-linejoin="round" stroke-linecap="round" />',
    flt_lpf12: '<path d="M2,6 L6.5,6 C8,6 8.5,5 9.2,6.5 L14,13" fill="none" stroke="currentColor" stroke-width="1.5" stroke-linejoin="round" stroke-linecap="round" />',
    flt_lpf: '<path d="M2,6.5 L6.5,6.5 C7.8,6.5 8.4,4.2 9.2,5.8 L13.8,13" fill="none" stroke="currentColor" stroke-width="1.5" stroke-linejoin="round" stroke-linecap="round" />',
    flt_bpf: '<path d="M2,13 L4.5,13 C6,13 6.8,4 8,4 C9.2,4 10,13 11.5,13 L14,13" fill="none" stroke="currentColor" stroke-width="1.5" stroke-linejoin="round" stroke-linecap="round" />',
    flt_hpf: '<path d="M2,13 L5.2,13 L6.8,6 C7.3,4.5 7.8,6 9.3,6 L14,6" fill="none" stroke="currentColor" stroke-width="1.5" stroke-linejoin="round" stroke-linecap="round" />'
  };

  var ICON_LABELS = {
    wave_saw: 'SAW',
    wave_sqr: 'SQR',
    wave_tri: 'TRI',
    wave_sin: 'SIN',
    wave_vox: 'VOX',
    wave_dwgs: 'DWGS',
    wave_noise: 'NSE',
    wave_sh: 'S&H',
    wave_ext: 'EXT',
    flt_lpf24: 'LP24',
    flt_lpf12: 'LP12',
    flt_lpf: 'LPF',
    flt_bpf: 'BPF',
    flt_hpf: 'HPF'
  };

  function normalizeRole(raw, fallback) {
    var r = String(raw || '').toLowerCase();
    if (r === 'tone' || r === 'mod' || r === 'space' || r === 'neutral') {
      return r;
    }
    return fallback || 'tone';
  }

  function renderIconSvg(iconId, cls) {
    var key = String(iconId || '');
    if (!Object.prototype.hasOwnProperty.call(ICON_PATHS, key)) {
      return '';
    }
    var body = ICON_PATHS[key];
    if (!body) {
      return '';
    }
    return '<svg class="sm-hw-icon' + (cls ? ' ' + esc(cls) : '') + '" width="18" height="16" viewBox="0 0 16 16" aria-hidden="true">' + body + '</svg>';
  }

  function resolveSelectorOptions(spec, liveState, range) {
    var s = spec || {};
    var ls = liveState || {};
    var rawOpts = null;
    if (Array.isArray(s.options) && s.options.length > 0) {
      rawOpts = (Array.isArray(ls.enumValues) && ls.enumValues.length > s.options.length)
        ? s.options.concat(ls.enumValues.slice(s.options.length))
        : s.options;
    } else if (Array.isArray(ls.enumValues) && ls.enumValues.length > 0) {
      rawOpts = ls.enumValues;
    } else if (Array.isArray(s.stopLabels) && s.stopLabels.length > 0) {
      rawOpts = s.stopLabels;
    } else if (Array.isArray(s.iconSet) && s.iconSet.length > 0) {
      rawOpts = [];
      for (var ii = 0; ii < s.iconSet.length; ii++) {
        var ik = String(s.iconSet[ii]);
        rawOpts.push(Object.prototype.hasOwnProperty.call(ICON_LABELS, ik) ? ICON_LABELS[ik] : ik.toUpperCase());
      }
    } else {
      rawOpts = [];
      var span = Math.min(16, Math.max(2, range.max - range.min + 1));
      for (var ni = 0; ni < span; ni++) {
        rawOpts.push(String(range.min + ni));
      }
    }
    var iconSet = Array.isArray(s.iconSet) ? s.iconSet : [];
    var out = [];
    for (var i = 0; i < rawOpts.length; i++) {
      var item = rawOpts[i];
      var lbl = (item && typeof item === 'object') ? String(item.label || item.name || item.value || i) : String(item);
      var iconId = (item && typeof item === 'object' && item.icon) ? String(item.icon) : (iconSet[i] ? String(iconSet[i]) : '');
      var val = (item && typeof item === 'object' && item.value !== undefined && !isNaN(Number(item.value)))
        ? Number(item.value)
        : (range.min + i);
      out.push({ label: lbl, icon: iconId, value: clampNum(val, range.min, range.max) });
    }
    return out;
  }

  function findOptionIndex(opts, val, min, max) {
    var i;
    for (i = 0; i < opts.length; i++) {
      if (opts[i].value === val) {
        return i;
      }
    }
    if (opts.length <= 1) {
      return 0;
    }
    var norm = valNorm(val, min, max);
    return Math.min(opts.length - 1, Math.max(0, Math.round(norm * (opts.length - 1))));
  }

  function getOptionValue(optIdx, optCount, min, max) {
    if (optCount <= 1) {
      return min;
    }
    if (max - min + 1 === optCount) {
      return min + optIdx;
    }
    return clampNum(min + (optIdx / (optCount - 1)) * (max - min), min, max);
  }

  function getCenterVal(min, max) {
    if (min < 0 && max > 0) {
      return 0;
    }
    return (min + max) / 2;
  }

  function formatFaderReadout(v, min, max, mode, unit) {
    var num = String(v);
    if (mode === 'bipolar' && min < 0 && max > 0 && v > 0) {
      num = '+' + num;
    }
    return unit ? (num + ' ' + String(unit)) : num;
  }

  function computeFaderGeom(v, min, max, mode, isHoriz) {
    var norm = valNorm(v, min, max);
    var pct = Math.round(norm * 1000) / 10;
    var fillStyle;
    var capStyle;
    if (mode === 'bipolar') {
      var cNorm = valNorm(getCenterVal(min, max), min, max);
      var cPct = Math.round(cNorm * 1000) / 10;
      var lo = Math.min(cPct, pct);
      var hi = Math.max(cPct, pct);
      var sz = Math.round((hi - lo) * 10) / 10;
      fillStyle = isHoriz
        ? ('left:' + lo + '%;width:' + sz + '%;')
        : ('bottom:' + lo + '%;height:' + sz + '%;');
    } else {
      fillStyle = isHoriz
        ? ('left:0%;width:' + pct + '%;')
        : ('bottom:0%;height:' + pct + '%;');
    }
    capStyle = isHoriz
      ? ('left:' + pct + '%;')
      : ('bottom:' + pct + '%;');
    return { pct: pct, fillStyle: fillStyle, capStyle: capStyle };
  }

  /* ==========================================================================
   * 1. FADER (vertical | horizontal | compact_bank; unipolar | bipolar)
   * ========================================================================== */
  function renderFaderCardHtml(spec, liveState, themeId) {
    var s = spec || {};
    var ls = liveState || {};
    var index = Number(ls.index !== undefined ? ls.index : (s.index || 0));
    var range = getRange(s, ls);
    var val = clampNum(ls.value !== undefined ? ls.value : (s.defaultValue !== undefined ? s.defaultValue : range.min), range.min, range.max);
    var savedVal = (ls.savedValue !== undefined && ls.savedValue !== null)
      ? clampNum(ls.savedValue, range.min, range.max)
      : ((ls.defaultValue !== undefined && ls.defaultValue !== null) ? clampNum(ls.defaultValue, range.min, range.max) : range.min);
    var faderStyle = (s.style === 'horizontal' || s.style === 'compact_bank') ? s.style : 'vertical';
    var isHoriz = faderStyle === 'horizontal' || s.orientation === 'horizontal';
    var orientation = isHoriz ? 'horizontal' : 'vertical';
    var mode = (s.mode === 'bipolar' || (s.mode === undefined && range.min < 0)) ? 'bipolar' : 'unipolar';
    var capStyle = s.capStyle === 'led_slit' ? 'led_slit' : 'bar';
    var role = normalizeRole(s.role, 'tone');
    var unit = s.unit ? String(s.unit) : '';
    var showValue = s.showValue === undefined ? true : Boolean(s.showValue);
    var label = getLabel(s, ls, index);
    var defaultLabel = getDefaultLabel(s, ls, label);
    var isRenamed = label !== defaultLabel;
    var ghostVal = (ls.ghostVal === null || ls.ghostVal === undefined || Number(ls.ghostVal) <= -32768) ? null : Number(ls.ghostVal);
    var hasGhost = ghostVal !== null && !isNaN(ghostVal) && ghostVal >= range.min && Math.abs(ghostVal - val) > Math.max(1, (range.max - range.min) * 0.015);
    var clampedGhost = hasGhost ? clampNum(ghostVal, range.min, range.max) : range.min;
    var geom = computeFaderGeom(val, range.min, range.max, mode, isHoriz);
    var readout = formatFaderReadout(val, range.min, range.max, mode, unit);
    var tickCount = (s.ticks && Number(s.ticks) >= 2) ? Math.min(11, Math.round(Number(s.ticks))) : (faderStyle === 'compact_bank' ? 5 : 7);

    var ticksHtml = '<div class="sm-hw-fader-ticks" aria-hidden="true">';
    for (var ti = 0; ti < tickCount; ti++) {
      var isMid = (mode === 'bipolar' && ti === Math.floor(tickCount / 2));
      var isEnd = (ti === 0 || ti === tickCount - 1);
      ticksHtml += '<span class="sm-hw-fader-tick' + (isMid ? ' is-center' : (isEnd ? ' is-major' : '')) + '"></span>';
    }
    ticksHtml += '</div>';

    var ghostPosPct = hasGhost ? (Math.round(valNorm(clampedGhost, range.min, range.max) * 1000) / 10) : 0;
    var ghostMarkerHtml = '<span class="sm-hw-fader-ghost" data-sm-fader-ghost="' + index + '" style="' +
      (hasGhost ? (isHoriz ? ('left:' + ghostPosPct + '%;') : ('bottom:' + ghostPosPct + '%;')) : 'display:none;') +
      '" aria-hidden="true"></span>';

    var cardCls = [
      'sm-hw-ctrl',
      'sm-hw-fader',
      'sm-hw-fader-' + faderStyle,
      'sm-hw-orient-' + orientation,
      'sm-hw-mode-' + mode,
      'sm-hw-cap-' + capStyle,
      'role-' + role
    ];
    if (isRenamed) { cardCls.push('is-renamed'); }
    if (ls.isEditing) { cardCls.push('is-editing'); }
    if (ls.isLearnActive) { cardCls.push('is-learn-active'); }
    if (ls.isLearnTarget) { cardCls.push('is-learn-target'); }
    if (ls.unconfirmed) { cardCls.push('is-unconfirmed'); }

    return '' +
      '<div class="' + esc(cardCls.join(' ')) + '" ' +
      'data-sm-hw-control="1" ' +
      'data-sm-control-type="fader" ' +
      'data-sm-param-index="' + index + '" ' +
      'data-sm-style="' + esc(faderStyle) + '" ' +
      'data-sm-orientation="' + orientation + '" ' +
      'data-sm-mode="' + mode + '" ' +
      'data-sm-role="' + esc(role) + '" ' +
      'data-sm-theme="' + esc(themeId || 'hardware') + '" ' +
      'data-sm-min="' + range.min + '" ' +
      'data-sm-max="' + range.max + '" ' +
      'data-sm-saved-val="' + savedVal + '" ' +
      'data-sm-ghost-val="' + (hasGhost ? clampedGhost : -999999) + '" ' +
      'data-sm-unit="' + esc(unit) + '">' +
      '<div class="sm-hw-fader-hit" data-sm-fader-hit="' + index + '" ' +
      'role="slider" tabindex="0" ' +
      'aria-orientation="' + orientation + '" ' +
      'aria-valuemin="' + range.min + '" aria-valuemax="' + range.max + '" aria-valuenow="' + val + '" ' +
      'aria-label="' + esc(label) + '" ' +
      'title="Drag to adjust · Shift for fine · Double-click to revert">' +
      ticksHtml +
      '<div class="sm-hw-fader-track">' +
      (mode === 'bipolar' ? '<span class="sm-hw-fader-center-notch" aria-hidden="true"></span>' : '') +
      '<span class="sm-hw-fader-groove" aria-hidden="true"></span>' +
      '<span class="sm-hw-fader-fill" data-sm-fader-fill="' + index + '" style="' + geom.fillStyle + '"></span>' +
      ghostMarkerHtml +
      '<span class="sm-hw-fader-cap" data-sm-fader-cap="' + index + '" style="' + geom.capStyle + '">' +
      '<span class="sm-hw-fader-cap-mark" aria-hidden="true"></span>' +
      '</span>' +
      '</div>' +
      (faderStyle !== 'compact_bank' ? ticksHtml : '') +
      '</div>' +
      '<div class="sm-hw-meta">' +
      '<span class="sm-hw-val' + (showValue ? '' : ' sm-sr-only') + '" data-sm-hw-val="' + index + '">' + esc(readout) + '</span>' +
      '<span class="sm-fine-pill" data-sm-fine-pill="' + index + '" style="display:none;">FINE</span>' +
      '<div class="sm-hw-badges">' + renderBadgesHtml(index, ls.boundCC, ls.isLearnActive, ls.isLearnTarget, clampedGhost, hasGhost) + '</div>' +
      '</div>' +
      renderLabelHtml(index, label, defaultLabel, Boolean(ls.isEditing), isRenamed, Boolean(ls.isLearnActive)) +
      '</div>';
  }

  /* ==========================================================================
   * 2. SELECTOR (rotary_detent | segmented | led_cycle)
   * ========================================================================== */
  function renderRotaryDetentSvg(activeIdx, optCount, role, themeId) {
    var count = Math.max(2, optCount);
    var size = 50;
    var cx = size / 2;
    var cy = size / 2;
    var startDeg = -135;
    var sweepDeg = count <= 2 ? 90 : 270;
    var startEff = count <= 2 ? -45 : startDeg;
    var activeDeg = startEff + (activeIdx / (count - 1)) * sweepDeg;
    var rad = (activeDeg - 90) * Math.PI / 180;
    var ticks = '';
    for (var i = 0; i < count; i++) {
      var d = startEff + (i / (count - 1)) * sweepDeg;
      var tr = (d - 90) * Math.PI / 180;
      var x0 = cx + 18 * Math.cos(tr);
      var y0 = cy + 18 * Math.sin(tr);
      var x1 = cx + 22.5 * Math.cos(tr);
      var y1 = cy + 22.5 * Math.sin(tr);
      ticks += '<line x1="' + x0.toFixed(1) + '" y1="' + y0.toFixed(1) + '" x2="' + x1.toFixed(1) + '" y2="' + y1.toFixed(1) + '" ' +
        'class="sm-hw-detent-tick' + (i === activeIdx ? ' is-active' : '') + '" />';
    }
    var px = cx + 12.5 * Math.cos(rad);
    var py = cy + 12.5 * Math.sin(rad);
    var tx = cx + 4 * Math.cos(rad);
    var ty = cy + 4 * Math.sin(rad);
    return '<svg class="sm-hw-detent-svg role-' + esc(role || 'tone') + '" width="50" height="50" viewBox="0 0 50 50" aria-hidden="true">' +
      ticks +
      '<circle cx="25" cy="25" r="15" class="sm-hw-detent-cap" />' +
      '<line x1="' + tx.toFixed(1) + '" y1="' + ty.toFixed(1) + '" x2="' + px.toFixed(1) + '" y2="' + py.toFixed(1) + '" class="sm-hw-detent-ptr" />' +
      '</svg>';
  }

  function renderSelectorCardHtml(spec, liveState, themeId) {
    var s = spec || {};
    var ls = liveState || {};
    var index = Number(ls.index !== undefined ? ls.index : (s.index || 0));
    var range = getRange(s, ls);
    var val = clampNum(ls.value !== undefined ? ls.value : range.min, range.min, range.max);
    var selStyle = (s.style === 'segmented' || s.style === 'led_cycle') ? s.style : 'rotary_detent';
    var role = normalizeRole(s.role, 'tone');
    var orientation = s.orientation === 'vertical' ? 'vertical' : 'horizontal';
    var label = getLabel(s, ls, index);
    var defaultLabel = getDefaultLabel(s, ls, label);
    var isRenamed = label !== defaultLabel;
    var opts = resolveSelectorOptions(s, ls, range);
    var activeIdx = findOptionIndex(opts, val, range.min, range.max);
    var activeOpt = opts[activeIdx] || { label: String(val), icon: '' };

    var cardCls = ['sm-hw-ctrl', 'sm-hw-selector', 'sm-hw-sel-' + selStyle, 'role-' + role];
    if (orientation === 'vertical') { cardCls.push('is-vertical'); }
    if (isRenamed) { cardCls.push('is-renamed'); }
    if (ls.isEditing) { cardCls.push('is-editing'); }
    if (ls.isLearnActive) { cardCls.push('is-learn-active'); }
    if (ls.isLearnTarget) { cardCls.push('is-learn-target'); }

    var bodyHtml = '';
    if (selStyle === 'led_cycle') {
      var ladder = '<div class="sm-hw-led-ladder" aria-hidden="true">';
      for (var li = 0; li < opts.length; li++) {
        var lo = opts[li];
        var isLit = li === activeIdx;
        ladder += '<div class="sm-hw-led-row' + (isLit ? ' is-active' : '') + '" data-sm-selector-led="' + li + '">' +
          '<span class="sm-hw-led-pip"></span>' +
          (lo.icon ? renderIconSvg(lo.icon, 'sm-hw-led-icon') : '') +
          '<span class="sm-hw-led-text">' + esc(lo.label) + '</span>' +
          '</div>';
      }
      ladder += '</div>';
      bodyHtml = '' +
        '<div class="sm-hw-led-cycle-wrap">' +
        ladder +
        '<button type="button" class="sm-hw-cycle-btn" data-sm-selector-hit="' + index + '" ' +
        'aria-label="' + esc(label) + ': ' + esc(activeOpt.label) + ' (tap to cycle)" ' +
        'aria-live="polite" title="Click to cycle · Shift+click previous">' +
        '<span class="sm-hw-cycle-cap"></span>' +
        '<span class="sm-hw-cycle-txt" data-sm-hw-val="' + index + '">' + esc(activeOpt.label) + '</span>' +
        '</button>' +
        '</div>';
    } else if (selStyle === 'segmented') {
      var seg = '<div class="sm-hw-seg-group' + (orientation === 'vertical' ? ' is-vertical' : '') + '" role="radiogroup" aria-label="' + esc(label) + '">';
      for (var si = 0; si < opts.length; si++) {
        var so = opts[si];
        var checked = si === activeIdx;
        seg += '<button type="button" class="sm-hw-seg-btn' + (checked ? ' is-active' : '') + '" ' +
          'role="radio" aria-checked="' + (checked ? 'true' : 'false') + '" ' +
          'data-sm-selector-opt="' + si + '" data-sm-opt-val="' + so.value + '" ' +
          'aria-label="' + esc(label + ' ' + so.label) + '">' +
          (so.icon ? renderIconSvg(so.icon, 'sm-hw-seg-icon') : '') +
          '<span class="sm-hw-seg-txt">' + esc(so.label) + '</span>' +
          '</button>';
      }
      seg += '</div>';
      bodyHtml = seg + '<span class="sm-sr-only" data-sm-hw-val="' + index + '">' + esc(activeOpt.label) + '</span>';
    } else {
      bodyHtml = '' +
        '<button type="button" class="sm-hw-detent-hit" data-sm-selector-hit="' + index + '" ' +
        'data-sm-selector-dial="' + index + '" ' +
        'aria-label="' + esc(label) + ': ' + esc(activeOpt.label) + '" ' +
        'title="Click or use Arrow keys to step through options">' +
        '<span class="sm-hw-detent-svg-wrap" data-sm-detent-wrap="' + index + '">' +
        renderRotaryDetentSvg(activeIdx, opts.length, role, themeId) +
        '</span>' +
        '<span class="sm-hw-detent-readout">' +
        (activeOpt.icon ? '<span class="sm-hw-detent-icon" data-sm-detent-icon="' + index + '">' + renderIconSvg(activeOpt.icon) + '</span>' : '') +
        '<span class="sm-hw-val" data-sm-hw-val="' + index + '">' + esc(activeOpt.label) + '</span>' +
        '</span>' +
        '</button>';
    }

    var optsMeta = esc(JSON.stringify(opts));

    return '' +
      '<div class="' + esc(cardCls.join(' ')) + '" ' +
      'data-sm-hw-control="1" ' +
      'data-sm-control-type="selector" ' +
      'data-sm-param-index="' + index + '" ' +
      'data-sm-style="' + esc(selStyle) + '" ' +
      'data-sm-orientation="' + orientation + '" ' +
      'data-sm-role="' + esc(role) + '" ' +
      'data-sm-theme="' + esc(themeId || 'hardware') + '" ' +
      'data-sm-min="' + range.min + '" ' +
      'data-sm-max="' + range.max + '" ' +
      'data-sm-options-count="' + opts.length + '" ' +
      'data-sm-selector-opts="' + optsMeta + '">' +
      bodyHtml +
      '<div class="sm-hw-badges">' + renderBadgesHtml(index, ls.boundCC, ls.isLearnActive, ls.isLearnTarget, 0, false) + '</div>' +
      renderLabelHtml(index, label, defaultLabel, Boolean(ls.isEditing), isRenamed, Boolean(ls.isLearnActive)) +
      '</div>';
  }

  /* ==========================================================================
   * 3. TOGGLE (bat_vertical | rocker | slide_switch; positions 2 | 3)
   * ========================================================================== */
  function resolveToggleLabels(spec, positions) {
    var s = spec || {};
    var custom = Array.isArray(s.positionLabels) ? s.positionLabels : [];
    var out = [];
    var defaults = positions === 3 ? ['1', '2', '3'] : ['OFF', 'ON'];
    for (var i = 0; i < positions; i++) {
      out.push(custom[i] !== undefined && custom[i] !== null ? String(custom[i]) : defaults[i]);
    }
    return out;
  }

  function getTogglePos(val, range, positions) {
    if (positions === 3) {
      if (range.max - range.min === 2) {
        return clampNum(val - range.min, 0, 2);
      }
      var n = valNorm(val, range.min, range.max);
      if (n < 0.34) { return 0; }
      if (n < 0.67) { return 1; }
      return 2;
    }
    var mid = (range.min + range.max) / 2;
    return val > mid ? 1 : 0;
  }

  function getToggleValue(pos, range, positions) {
    if (positions === 3) {
      if (pos <= 0) { return range.min; }
      if (pos >= 2) { return range.max; }
      return Math.round((range.min + range.max) / 2);
    }
    return pos >= 1 ? range.max : range.min;
  }

  function renderToggleCardHtml(spec, liveState, themeId) {
    var s = spec || {};
    var ls = liveState || {};
    var index = Number(ls.index !== undefined ? ls.index : (s.index || 0));
    var range = getRange(s, ls);
    var positions = Number(s.positions) === 3 ? 3 : 2;
    var val = clampNum(ls.value !== undefined ? ls.value : range.min, range.min, range.max);
    var pos = getTogglePos(val, range, positions);
    var togStyle = (s.style === 'rocker' || s.style === 'slide_switch') ? s.style : 'bat_vertical';
    var role = normalizeRole(s.role, 'neutral');
    var label = getLabel(s, ls, index);
    var defaultLabel = getDefaultLabel(s, ls, label);
    var isRenamed = label !== defaultLabel;
    var posLabels = resolveToggleLabels(s, positions);

    var cardCls = ['sm-hw-ctrl', 'sm-hw-toggle', 'sm-hw-tog-' + togStyle, 'sm-hw-pos-' + pos, 'sm-hw-positions-' + positions, 'role-' + role];
    if (isRenamed) { cardCls.push('is-renamed'); }
    if (ls.isEditing) { cardCls.push('is-editing'); }
    if (ls.isLearnActive) { cardCls.push('is-learn-active'); }
    if (ls.isLearnTarget) { cardCls.push('is-learn-target'); }

    var mechHtml = '';
    if (togStyle === 'rocker') {
      mechHtml = '<span class="sm-hw-rocker-bezel" aria-hidden="true">' +
        '<span class="sm-hw-rocker-cap" data-sm-toggle-bat="' + index + '">' +
        '<span class="sm-hw-rocker-pip"></span>' +
        '</span></span>';
    } else if (togStyle === 'slide_switch') {
      mechHtml = '<span class="sm-hw-slide-slot" aria-hidden="true">' +
        '<span class="sm-hw-slide-thumb" data-sm-toggle-bat="' + index + '"></span>' +
        '</span>';
    } else {
      mechHtml = '<span class="sm-hw-bat-mount" aria-hidden="true">' +
        '<span class="sm-hw-bat-nut"></span>' +
        '<span class="sm-hw-bat-shaft" data-sm-toggle-bat="' + index + '"></span>' +
        '</span>';
    }

    var ctrlHtml = '';
    if (positions === 2) {
      var isOn = pos === 1;
      ctrlHtml = '' +
        '<button type="button" class="sm-hw-toggle-hit' + (isOn ? ' is-on' : '') + '" ' +
        'data-sm-toggle-hit="' + index + '" ' +
        'role="switch" aria-checked="' + (isOn ? 'true' : 'false') + '" ' +
        'aria-label="' + esc(label) + ' (' + esc(posLabels[pos]) + ')">' +
        '<span class="sm-hw-tog-lbl is-top' + (isOn ? ' is-active' : '') + '" data-sm-toggle-lbl="1">' + esc(posLabels[1]) + '</span>' +
        mechHtml +
        '<span class="sm-hw-tog-lbl is-bot' + (!isOn ? ' is-active' : '') + '" data-sm-toggle-lbl="0">' + esc(posLabels[0]) + '</span>' +
        '</button>';
    } else {
      var radios = '';
      for (var pi = positions - 1; pi >= 0; pi--) {
        radios += '<button type="button" class="sm-hw-tog-stop' + (pos === pi ? ' is-active' : '') + '" ' +
          'role="radio" aria-checked="' + (pos === pi ? 'true' : 'false') + '" ' +
          'data-sm-toggle-pos="' + pi + '" ' +
          'aria-label="' + esc(label + ' ' + posLabels[pi]) + '">' +
          esc(posLabels[pi]) + '</button>';
      }
      ctrlHtml = '' +
        '<div class="sm-hw-toggle-tri" role="radiogroup" aria-label="' + esc(label) + '">' +
        '<button type="button" class="sm-hw-toggle-hit sm-hw-toggle-body" data-sm-toggle-hit="' + index + '" ' +
        'aria-label="Cycle ' + esc(label) + ' position">' + mechHtml + '</button>' +
        '<div class="sm-hw-tog-stops">' + radios + '</div>' +
        '</div>';
    }

    return '' +
      '<div class="' + esc(cardCls.join(' ')) + '" ' +
      'data-sm-hw-control="1" ' +
      'data-sm-control-type="toggle" ' +
      'data-sm-param-index="' + index + '" ' +
      'data-sm-style="' + esc(togStyle) + '" ' +
      'data-sm-positions="' + positions + '" ' +
      'data-sm-pos-labels="' + esc(JSON.stringify(posLabels)) + '" ' +
      'data-sm-role="' + esc(role) + '" ' +
      'data-sm-theme="' + esc(themeId || 'hardware') + '" ' +
      'data-sm-min="' + range.min + '" ' +
      'data-sm-max="' + range.max + '">' +
      ctrlHtml +
      '<span class="sm-sr-only" data-sm-hw-val="' + index + '">' + esc(posLabels[pos]) + '</span>' +
      '<div class="sm-hw-badges">' + renderBadgesHtml(index, ls.boundCC, ls.isLearnActive, ls.isLearnTarget, 0, false) + '</div>' +
      renderLabelHtml(index, label, defaultLabel, Boolean(ls.isEditing), isRenamed, Boolean(ls.isLearnActive)) +
      '</div>';
  }

  /* ==========================================================================
   * 4. BUTTON (latching | momentary | step_key)
   * ========================================================================== */
  function renderButtonCardHtml(spec, liveState, themeId) {
    var s = spec || {};
    var ls = liveState || {};
    var index = Number(ls.index !== undefined ? ls.index : (s.index || 0));
    var range = getRange(s, ls);
    var btnStyle = (s.style === 'momentary' || s.style === 'step_key') ? s.style : 'latching';
    var ledColor = (s.ledColor === 'green' || s.ledColor === 'amber' || s.ledColor === 'red') ? s.ledColor : 'accent';
    var activeVal = (s.activeValue !== undefined && s.activeValue !== null && !isNaN(Number(s.activeValue)))
      ? Number(s.activeValue)
      : range.max;
    var inactiveVal = (s.inactiveValue !== undefined && s.inactiveValue !== null && !isNaN(Number(s.inactiveValue)))
      ? Number(s.inactiveValue)
      : range.min;
    var val = clampNum(ls.value !== undefined ? ls.value : inactiveVal, range.min, range.max);
    var isActive = activeVal >= inactiveVal ? (val >= activeVal) : (val <= activeVal);
    var label = getLabel(s, ls, index);
    var defaultLabel = getDefaultLabel(s, ls, label);
    var subLabel = s.subLabel ? String(s.subLabel) : '';
    var isRenamed = label !== defaultLabel;

    var cardCls = ['sm-hw-ctrl', 'sm-hw-button', 'sm-hw-btn-' + btnStyle, 'sm-hw-led-' + ledColor];
    if (isActive) { cardCls.push('is-active'); }
    if (isRenamed) { cardCls.push('is-renamed'); }
    if (ls.isEditing) { cardCls.push('is-editing'); }
    if (ls.isLearnActive) { cardCls.push('is-learn-active'); }
    if (ls.isLearnTarget) { cardCls.push('is-learn-target'); }

    var pressAttr = btnStyle === 'momentary' ? '' : (' aria-pressed="' + (isActive ? 'true' : 'false') + '"');

    return '' +
      '<div class="' + esc(cardCls.join(' ')) + '" ' +
      'data-sm-hw-control="1" ' +
      'data-sm-control-type="button" ' +
      'data-sm-param-index="' + index + '" ' +
      'data-sm-style="' + esc(btnStyle) + '" ' +
      'data-sm-led-color="' + esc(ledColor) + '" ' +
      'data-sm-active-value="' + activeVal + '" ' +
      'data-sm-inactive-value="' + inactiveVal + '" ' +
      'data-sm-theme="' + esc(themeId || 'hardware') + '" ' +
      'data-sm-min="' + range.min + '" ' +
      'data-sm-max="' + range.max + '">' +
      '<button type="button" class="sm-hw-keycap' + (isActive ? ' is-active' : '') + '" ' +
      'data-sm-button-hit="' + index + '"' + pressAttr + ' ' +
      'aria-label="' + esc(label + (subLabel ? ' ' + subLabel : '')) + '">' +
      '<span class="sm-hw-key-led" aria-hidden="true"></span>' +
      '<span class="sm-hw-key-label">' + esc(label) + '</span>' +
      (subLabel ? '<span class="sm-hw-key-sub">' + esc(subLabel) + '</span>' : '') +
      '</button>' +
      '<span class="sm-sr-only" data-sm-hw-val="' + index + '">' + (isActive ? 'ON' : 'OFF') + '</span>' +
      '<div class="sm-hw-badges">' + renderBadgesHtml(index, ls.boundCC, ls.isLearnActive, ls.isLearnTarget, 0, false) + '</div>' +
      (btnStyle === 'step_key' ? '' : (ls.isEditing ? renderLabelHtml(index, label, defaultLabel, true, isRenamed, Boolean(ls.isLearnActive)) : '')) +
      '</div>';
  }

  /* ==========================================================================
   * 5. WHEEL / XY PAD / JOYSTICK (v1.5)
   *    styles: pitch_wheel (default) | mod_wheel | xy_pad | joystick
   * ========================================================================== */
  function getWheelRestVal(range, mode) {
    if (mode === 'bipolar') {
      var c = getCenterVal(range.min, range.max);
      return clampNum(c, range.min, range.max);
    }
    return range.min;
  }

  function renderWheelCardHtml(spec, liveState, themeId) {
    var s = spec || {};
    var ls = liveState || {};
    var index = Number(ls.index !== undefined ? ls.index : (s.index || 0));
    var rawStyle = String(s.style || 'pitch_wheel').toLowerCase();
    var wheelStyle = (rawStyle === 'mod_wheel' || rawStyle === 'xy_pad' || rawStyle === 'joystick') ? rawStyle : 'pitch_wheel';
    var is2D = (wheelStyle === 'xy_pad' || wheelStyle === 'joystick');
    var range = getRange(s, ls);
    var mode = (s.mode === 'bipolar' || s.mode === 'unipolar')
      ? s.mode
      : ((wheelStyle === 'pitch_wheel' || wheelStyle === 'joystick' || range.min < 0) ? 'bipolar' : 'unipolar');
    var springReturn = (typeof s.springReturn === 'boolean')
      ? s.springReturn
      : (wheelStyle === 'pitch_wheel' || wheelStyle === 'joystick');
    var role = normalizeRole(s.role, wheelStyle === 'pitch_wheel' ? 'tone' : 'mod');
    var unit = s.unit ? String(s.unit) : '';
    var label = getLabel(s, ls, index);
    var defaultLabel = getDefaultLabel(s, ls, label);
    var isRenamed = label !== defaultLabel;

    var restX = getWheelRestVal(range, mode);
    var valX = clampNum(ls.value !== undefined ? ls.value : restX, range.min, range.max);
    var savedX = (ls.savedValue !== undefined && ls.savedValue !== null)
      ? clampNum(ls.savedValue, range.min, range.max)
      : restX;

    var indexY = -1;
    var minY = range.min;
    var maxY = range.max;
    var valY = restX;
    var restY = restX;
    if (is2D) {
      if (ls.indexY !== undefined && ls.indexY !== null && !isNaN(Number(ls.indexY))) {
        indexY = Number(ls.indexY);
      } else if (ls.paramYIndex !== undefined && ls.paramYIndex !== null && !isNaN(Number(ls.paramYIndex))) {
        indexY = Number(ls.paramYIndex);
      }
      if (ls.minY !== undefined && ls.minY !== null && !isNaN(Number(ls.minY))) {
        minY = Number(ls.minY);
      } else if (s.minY !== undefined && s.minY !== null && !isNaN(Number(s.minY))) {
        minY = Number(s.minY);
      }
      if (ls.maxY !== undefined && ls.maxY !== null && !isNaN(Number(ls.maxY))) {
        maxY = Number(ls.maxY);
      } else if (s.maxY !== undefined && s.maxY !== null && !isNaN(Number(s.maxY))) {
        maxY = Number(s.maxY);
      }
      restY = getWheelRestVal({ min: minY, max: maxY }, mode);
      valY = clampNum(ls.valueY !== undefined ? ls.valueY : restY, minY, maxY);
    }

    var normX = valNorm(valX, range.min, range.max);
    var normY = valNorm(valY, minY, maxY);
    var pctX = Math.round(normX * 1000) / 10;
    var pctY = Math.round(normY * 1000) / 10;
    var readout = is2D
      ? (formatFaderReadout(valX, range.min, range.max, mode, '') + ', ' + formatFaderReadout(valY, minY, maxY, mode, ''))
      : formatFaderReadout(valX, range.min, range.max, mode, unit);

    var cardCls = [
      'sm-hw-ctrl',
      'sm-hw-wheel',
      'sm-hw-wheel-' + wheelStyle,
      'sm-hw-mode-' + mode,
      'role-' + role
    ];
    if (is2D) { cardCls.push('is-2d'); }
    if (springReturn) { cardCls.push('is-spring'); }
    if (isRenamed) { cardCls.push('is-renamed'); }
    if (ls.isEditing) { cardCls.push('is-editing'); }
    if (ls.isLearnActive) { cardCls.push('is-learn-active'); }
    if (ls.isLearnTarget) { cardCls.push('is-learn-target'); }

    var bodyHtml = '';
    if (is2D) {
      var stemSvg = '';
      if (wheelStyle === 'joystick') {
        var sx = Math.round((10 + normX * 80) * 10) / 10;
        var sy = Math.round((90 - normY * 80) * 10) / 10;
        stemSvg = '<svg class="sm-hw-xy-stem-svg" viewBox="0 0 100 100" preserveAspectRatio="none" aria-hidden="true">' +
          '<line data-sm-xy-stem="' + index + '" x1="50" y1="50" x2="' + sx + '" y2="' + sy + '" class="sm-hw-xy-stem" />' +
          '</svg>';
      }
      bodyHtml = '' +
        '<div class="sm-hw-xy-hit" data-sm-wheel-hit="' + index + '" ' +
        'role="slider" tabindex="0" ' +
        'aria-valuemin="' + range.min + '" aria-valuemax="' + range.max + '" aria-valuenow="' + valX + '" ' +
        'aria-valuetext="X ' + valX + ', Y ' + valY + '" ' +
        'aria-label="' + esc(label) + '" ' +
        'title="' + (springReturn ? 'Drag X/Y · springs to center on release' : 'Drag X/Y · double-click to reset') + '">' +
        '<div class="sm-hw-xy-well">' +
        '<span class="sm-hw-xy-grid-h" aria-hidden="true"></span>' +
        '<span class="sm-hw-xy-grid-v" aria-hidden="true"></span>' +
        '<span class="sm-hw-xy-cross-x" data-sm-xy-cross-x="' + index + '" style="left:' + pctX + '%;" aria-hidden="true"></span>' +
        '<span class="sm-hw-xy-cross-y" data-sm-xy-cross-y="' + index + '" style="bottom:' + pctY + '%;" aria-hidden="true"></span>' +
        stemSvg +
        '<span class="sm-hw-xy-puck" data-sm-xy-puck="' + index + '" style="left:' + pctX + '%;bottom:' + pctY + '%;" aria-hidden="true"></span>' +
        '</div>' +
        '</div>';
    } else {
      var grooveShift = Math.round((0.5 - normX) * 140) / 10;
      bodyHtml = '' +
        '<div class="sm-hw-wheel-hit" data-sm-wheel-hit="' + index + '" ' +
        'role="slider" tabindex="0" aria-orientation="vertical" ' +
        'aria-valuemin="' + range.min + '" aria-valuemax="' + range.max + '" aria-valuenow="' + valX + '" ' +
        'aria-label="' + esc(label) + '" ' +
        'title="' + (springReturn ? 'Drag vertically · springs back on release' : 'Drag vertically · double-click to revert') + '">' +
        '<div class="sm-hw-wheel-well">' +
        (mode === 'bipolar' ? '<span class="sm-hw-wheel-center" aria-hidden="true"></span>' : '') +
        '<div class="sm-hw-wheel-drum">' +
        '<div class="sm-hw-wheel-grooves" data-sm-wheel-grooves="' + index + '" style="transform:translateY(' + grooveShift + 'px);" aria-hidden="true">' +
        '<span></span><span></span><span></span><span></span><span></span><span></span><span></span>' +
        '</div>' +
        '<span class="sm-hw-wheel-thumb" data-sm-wheel-thumb="' + index + '" style="bottom:' + pctX + '%;" aria-hidden="true"></span>' +
        '</div>' +
        '</div>' +
        '</div>';
    }

    var yAttrs = is2D
      ? (' data-sm-param-index-y="' + indexY + '" data-sm-min-y="' + minY + '" data-sm-max-y="' + maxY + '" data-sm-val-y="' + valY + '"')
      : '';

    return '' +
      '<div class="' + esc(cardCls.join(' ')) + '" ' +
      'data-sm-hw-control="1" ' +
      'data-sm-control-type="wheel" ' +
      'data-sm-param-index="' + index + '" ' +
      'data-sm-style="' + esc(wheelStyle) + '" ' +
      'data-sm-mode="' + mode + '" ' +
      'data-sm-spring-return="' + (springReturn ? '1' : '0') + '" ' +
      'data-sm-role="' + esc(role) + '" ' +
      'data-sm-theme="' + esc(themeId || 'hardware') + '" ' +
      'data-sm-min="' + range.min + '" ' +
      'data-sm-max="' + range.max + '" ' +
      'data-sm-val-x="' + valX + '" ' +
      'data-sm-saved-val="' + savedX + '" ' +
      'data-sm-unit="' + esc(unit) + '"' + yAttrs + '>' +
      bodyHtml +
      '<div class="sm-hw-meta">' +
      '<span class="sm-hw-val" data-sm-hw-val="' + index + '">' + esc(readout) + '</span>' +
      '<span class="sm-fine-pill" data-sm-fine-pill="' + index + '" style="display:none;">FINE</span>' +
      '<div class="sm-hw-badges">' + renderBadgesHtml(index, ls.boundCC, ls.isLearnActive, ls.isLearnTarget, 0, false) + '</div>' +
      '</div>' +
      renderLabelHtml(index, label, defaultLabel, Boolean(ls.isEditing), isRenamed, Boolean(ls.isLearnActive)) +
      '</div>';
  }

  /* ==========================================================================
   * 6. UNIFIED DISPATCHER
   * ========================================================================== */
  function renderBasicControlHtml(spec, liveState, themeId) {
    var s = spec || {};
    var ls = liveState || {};
    var t = String(s.type || 'knob').toLowerCase();
    if (t === 'fader') {
      return renderFaderCardHtml(s, ls, themeId);
    }
    if (t === 'selector') {
      return renderSelectorCardHtml(s, ls, themeId);
    }
    if (t === 'toggle') {
      return renderToggleCardHtml(s, ls, themeId);
    }
    if (t === 'button') {
      return renderButtonCardHtml(s, ls, themeId);
    }
    if (t === 'wheel') {
      return renderWheelCardHtml(s, ls, themeId);
    }
    if (typeof Components.renderKnobCardHtml === 'function') {
      var range = getRange(s, ls);
      return Components.renderKnobCardHtml({
        index: Number(ls.index !== undefined ? ls.index : (s.index || 0)),
        value: ls.value !== undefined ? ls.value : (s.defaultValue !== undefined ? s.defaultValue : range.min),
        min: range.min,
        max: range.max,
        savedVal: ls.savedValue !== undefined ? ls.savedValue : ls.defaultValue,
        ghostVal: ls.ghostVal,
        unconfirmed: ls.unconfirmed,
        label: ls.label || s.label,
        defaultLabel: ls.defaultLabel || s.label,
        role: s.role || 'tone',
        style: s.style || 'skirted',
        mode: s.mode || (range.min < 0 ? 'bipolar' : 'unipolar'),
        size: s.size || 'md',
        sizePx: s.sizePx,
        ticks: s.ticks,
        stopLabels: s.stopLabels || ls.enumValues,
        unit: s.unit,
        showValue: s.showValue,
        themeId: themeId || 'hardware',
        boundCC: ls.boundCC,
        isLearnActive: ls.isLearnActive,
        isLearnTarget: ls.isLearnTarget,
        isEditing: ls.isEditing
      });
    }
    return '';
  }

  /* ==========================================================================
   * 6. 60 FPS LIVE UPDATE (no full re-render)
   * ========================================================================== */
  function updateSingleControlEl(cardEl, paramIndex, newValue) {
    var ctrlType = cardEl.getAttribute('data-sm-control-type');
    var minAttr = parseFloat(cardEl.getAttribute('data-sm-min'));
    var maxAttr = parseFloat(cardEl.getAttribute('data-sm-max'));
    var min = isNaN(minAttr) ? 0 : minAttr;
    var max = isNaN(maxAttr) ? 127 : maxAttr;
    var v = clampNum(newValue, min, max);
    var valEl = cardEl.querySelector('[data-sm-hw-val="' + paramIndex + '"]');

    if (ctrlType === 'fader') {
      var isHoriz = cardEl.getAttribute('data-sm-orientation') === 'horizontal';
      var mode = cardEl.getAttribute('data-sm-mode') || 'unipolar';
      var unit = cardEl.getAttribute('data-sm-unit') || '';
      var geom = computeFaderGeom(v, min, max, mode, isHoriz);
      var fillEl = cardEl.querySelector('[data-sm-fader-fill="' + paramIndex + '"]');
      var capEl = cardEl.querySelector('[data-sm-fader-cap="' + paramIndex + '"]');
      var hitEl = cardEl.querySelector('[data-sm-fader-hit="' + paramIndex + '"]');
      var ghostBadge = cardEl.querySelector('[data-sm-ghost-badge="' + paramIndex + '"]');
      var ghostVal = parseFloat(cardEl.getAttribute('data-sm-ghost-val') || '-999999');
      if (fillEl) {
        if (isHoriz) {
          fillEl.style.left = '';
          fillEl.style.width = '';
          fillEl.style.cssText = geom.fillStyle;
        } else {
          fillEl.style.bottom = '';
          fillEl.style.height = '';
          fillEl.style.cssText = geom.fillStyle;
        }
      }
      if (capEl) {
        capEl.style.cssText = geom.capStyle;
      }
      if (hitEl) {
        hitEl.setAttribute('aria-valuenow', String(v));
      }
      if (valEl) {
        valEl.textContent = formatFaderReadout(v, min, max, mode, unit);
      }
      if (ghostBadge) {
        var showGhost = !isNaN(ghostVal) && ghostVal >= min && Math.abs(ghostVal - v) > Math.max(1, (max - min) * 0.015);
        ghostBadge.style.display = showGhost ? '' : 'none';
      }
      return;
    }

    if (ctrlType === 'selector') {
      var selStyle = cardEl.getAttribute('data-sm-style') || 'rotary_detent';
      var role = cardEl.getAttribute('data-sm-role') || 'tone';
      var themeId = cardEl.getAttribute('data-sm-theme') || 'hardware';
      var opts = [];
      try {
        opts = JSON.parse(cardEl.getAttribute('data-sm-selector-opts') || '[]');
      } catch (e) {
        opts = [];
      }
      if (!Array.isArray(opts) || opts.length === 0) {
        return;
      }
      var activeIdx = findOptionIndex(opts, v, min, max);
      var activeOpt = opts[activeIdx] || { label: String(v), icon: '' };
      if (valEl) {
        valEl.textContent = activeOpt.label;
      }
      if (selStyle === 'led_cycle') {
        var rows = cardEl.querySelectorAll('[data-sm-selector-led]');
        for (var ri = 0; ri < rows.length; ri++) {
          var ledIdx = parseInt(rows[ri].getAttribute('data-sm-selector-led'), 10);
          if (ledIdx === activeIdx) {
            rows[ri].classList.add('is-active');
          } else {
            rows[ri].classList.remove('is-active');
          }
        }
      } else if (selStyle === 'segmented') {
        var btns = cardEl.querySelectorAll('[data-sm-selector-opt]');
        for (var bi = 0; bi < btns.length; bi++) {
          var optIdx = parseInt(btns[bi].getAttribute('data-sm-selector-opt'), 10);
          var isAct = optIdx === activeIdx;
          if (isAct) {
            btns[bi].classList.add('is-active');
          } else {
            btns[bi].classList.remove('is-active');
          }
          btns[bi].setAttribute('aria-checked', isAct ? 'true' : 'false');
        }
      } else {
        var wrapEl = cardEl.querySelector('[data-sm-detent-wrap="' + paramIndex + '"]');
        if (wrapEl) {
          wrapEl.innerHTML = renderRotaryDetentSvg(activeIdx, opts.length, role, themeId);
        }
        var iconEl = cardEl.querySelector('[data-sm-detent-icon="' + paramIndex + '"]');
        if (iconEl && activeOpt.icon) {
          iconEl.innerHTML = renderIconSvg(activeOpt.icon);
        }
      }
      return;
    }

    if (ctrlType === 'toggle') {
      var positions = parseInt(cardEl.getAttribute('data-sm-positions') || '2', 10) === 3 ? 3 : 2;
      var pos = getTogglePos(v, { min: min, max: max }, positions);
      var posLabels = [];
      try {
        posLabels = JSON.parse(cardEl.getAttribute('data-sm-pos-labels') || '[]');
      } catch (e2) {
        posLabels = [];
      }
      for (var cp = 0; cp < 3; cp++) {
        cardEl.classList.remove('sm-hw-pos-' + cp);
      }
      cardEl.classList.add('sm-hw-pos-' + pos);
      if (positions === 2) {
        var isOn = pos === 1;
        var tHit = cardEl.querySelector('[data-sm-toggle-hit="' + paramIndex + '"]');
        if (tHit) {
          tHit.setAttribute('aria-checked', isOn ? 'true' : 'false');
          if (isOn) { tHit.classList.add('is-on'); } else { tHit.classList.remove('is-on'); }
        }
        var lblTop = cardEl.querySelector('[data-sm-toggle-lbl="1"]');
        var lblBot = cardEl.querySelector('[data-sm-toggle-lbl="0"]');
        if (lblTop) { if (isOn) { lblTop.classList.add('is-active'); } else { lblTop.classList.remove('is-active'); } }
        if (lblBot) { if (!isOn) { lblBot.classList.add('is-active'); } else { lblBot.classList.remove('is-active'); } }
      } else {
        var stops = cardEl.querySelectorAll('[data-sm-toggle-pos]');
        for (var sti = 0; sti < stops.length; sti++) {
          var sp = parseInt(stops[sti].getAttribute('data-sm-toggle-pos'), 10);
          var sAct = sp === pos;
          stops[sti].setAttribute('aria-checked', sAct ? 'true' : 'false');
          if (sAct) { stops[sti].classList.add('is-active'); } else { stops[sti].classList.remove('is-active'); }
        }
      }
      if (valEl && posLabels[pos] !== undefined) {
        valEl.textContent = String(posLabels[pos]);
      }
      return;
    }

    if (ctrlType === 'button') {
      var activeVal = parseFloat(cardEl.getAttribute('data-sm-active-value') || String(max));
      var inactiveVal = parseFloat(cardEl.getAttribute('data-sm-inactive-value') || String(min));
      var isActBtn = activeVal >= inactiveVal ? (v >= activeVal) : (v <= activeVal);
      if (isActBtn) { cardEl.classList.add('is-active'); } else { cardEl.classList.remove('is-active'); }
      var keyBtn = cardEl.querySelector('[data-sm-button-hit="' + paramIndex + '"]');
      if (keyBtn) {
        if (isActBtn) { keyBtn.classList.add('is-active'); } else { keyBtn.classList.remove('is-active'); }
        if (cardEl.getAttribute('data-sm-style') !== 'momentary') {
          keyBtn.setAttribute('aria-pressed', isActBtn ? 'true' : 'false');
        }
      }
      if (valEl) {
        valEl.textContent = isActBtn ? 'ON' : 'OFF';
      }
      return;
    }

    if (ctrlType === 'wheel') {
      var wIdx = parseInt(cardEl.getAttribute('data-sm-param-index'), 10);
      var wIdxY = parseInt(cardEl.getAttribute('data-sm-param-index-y') || '-1', 10);
      var wStyle = cardEl.getAttribute('data-sm-style') || 'pitch_wheel';
      var wMode = cardEl.getAttribute('data-sm-mode') || 'bipolar';
      var wUnit = cardEl.getAttribute('data-sm-unit') || '';
      var is2DW = (wStyle === 'xy_pad' || wStyle === 'joystick');
      var wReadoutEl = cardEl.querySelector('[data-sm-hw-val="' + wIdx + '"]');
      var wHitEl = cardEl.querySelector('[data-sm-wheel-hit="' + wIdx + '"]');

      if (is2DW) {
        var minYAttr = parseFloat(cardEl.getAttribute('data-sm-min-y'));
        var maxYAttr = parseFloat(cardEl.getAttribute('data-sm-max-y'));
        var minY = isNaN(minYAttr) ? min : minYAttr;
        var maxY = isNaN(maxYAttr) ? max : maxYAttr;
        var curX = parseFloat(cardEl.getAttribute('data-sm-val-x'));
        var curY = parseFloat(cardEl.getAttribute('data-sm-val-y'));
        if (isNaN(curX)) { curX = getWheelRestVal({ min: min, max: max }, wMode); }
        if (isNaN(curY)) { curY = getWheelRestVal({ min: minY, max: maxY }, wMode); }
        if (Number(paramIndex) === wIdx) { curX = clampNum(newValue, min, max); }
        if (wIdxY >= 0 && Number(paramIndex) === wIdxY) { curY = clampNum(newValue, minY, maxY); }
        cardEl.setAttribute('data-sm-val-x', String(curX));
        cardEl.setAttribute('data-sm-val-y', String(curY));
        var nX = valNorm(curX, min, max);
        var nY = valNorm(curY, minY, maxY);
        var pX = Math.round(nX * 1000) / 10;
        var pY = Math.round(nY * 1000) / 10;
        var puckEl = cardEl.querySelector('[data-sm-xy-puck="' + wIdx + '"]');
        var cxEl = cardEl.querySelector('[data-sm-xy-cross-x="' + wIdx + '"]');
        var cyEl = cardEl.querySelector('[data-sm-xy-cross-y="' + wIdx + '"]');
        var stemEl = cardEl.querySelector('[data-sm-xy-stem="' + wIdx + '"]');
        if (puckEl) { puckEl.style.left = pX + '%'; puckEl.style.bottom = pY + '%'; }
        if (cxEl) { cxEl.style.left = pX + '%'; }
        if (cyEl) { cyEl.style.bottom = pY + '%'; }
        if (stemEl) {
          stemEl.setAttribute('x2', String(Math.round((10 + nX * 80) * 10) / 10));
          stemEl.setAttribute('y2', String(Math.round((90 - nY * 80) * 10) / 10));
        }
        if (wHitEl) {
          wHitEl.setAttribute('aria-valuenow', String(curX));
          wHitEl.setAttribute('aria-valuetext', 'X ' + curX + ', Y ' + curY);
        }
        if (wReadoutEl) {
          wReadoutEl.textContent = formatFaderReadout(curX, min, max, wMode, '') + ', ' + formatFaderReadout(curY, minY, maxY, wMode, '');
        }
      } else {
        cardEl.setAttribute('data-sm-val-x', String(v));
        var wNorm = valNorm(v, min, max);
        var wPct = Math.round(wNorm * 1000) / 10;
        var thumbEl = cardEl.querySelector('[data-sm-wheel-thumb="' + wIdx + '"]');
        var groovesEl = cardEl.querySelector('[data-sm-wheel-grooves="' + wIdx + '"]');
        if (thumbEl) { thumbEl.style.bottom = wPct + '%'; }
        if (groovesEl) { groovesEl.style.transform = 'translateY(' + (Math.round((0.5 - wNorm) * 140) / 10) + 'px)'; }
        if (wHitEl) { wHitEl.setAttribute('aria-valuenow', String(v)); }
        if (wReadoutEl) { wReadoutEl.textContent = formatFaderReadout(v, min, max, wMode, wUnit); }
      }
    }
  }

  function updateBasicControlLive(containerEl, paramIndex, newValue) {
    if (!containerEl) {
      return;
    }
    var idxStr = String(paramIndex);
    var knobCard = containerEl.querySelector('[data-sm-knob-card="' + idxStr + '"]');
    if (knobCard && typeof Components.updateKnobCardLive === 'function') {
      Components.updateKnobCardLive(knobCard, paramIndex, newValue);
    }
    var hwCards = containerEl.querySelectorAll('[data-sm-hw-control="1"][data-sm-param-index="' + idxStr + '"]');
    for (var i = 0; i < hwCards.length; i++) {
      updateSingleControlEl(hwCards[i], paramIndex, newValue);
    }
    var yCards = containerEl.querySelectorAll('[data-sm-hw-control="1"][data-sm-param-index-y="' + idxStr + '"]');
    for (var yi = 0; yi < yCards.length; yi++) {
      updateSingleControlEl(yCards[yi], paramIndex, newValue);
    }
  }

  /* ==========================================================================
   * 7. INTERACTION BINDING (Mouse + Touch + Keyboard + Momentary cancel-safe)
   * ========================================================================== */
  function bindBasicControls(containerEl, store, callbacks) {
    if (!containerEl || !store) {
      return function () {};
    }
    if (typeof containerEl._smBasicCleanup === 'function') {
      containerEl._smBasicCleanup();
      containerEl._smBasicCleanup = null;
    }
    var cb = callbacks || {};
    var activeCleanups = [];

    function registerCleanup(fn) {
      activeCleanups.push(fn);
    }

    function getPart() {
      return (store.activePart !== undefined && store.activePart !== null) ? store.activePart : 1;
    }

    function isLearnMode() {
      return typeof store.isLearnMode === 'function' && store.isLearnMode();
    }

    function selectLearnTarget(index) {
      if (typeof cb.onSelectLearnTarget === 'function') {
        cb.onSelectLearnTarget(index);
      } else if (typeof store.setLearnTargetIndex === 'function') {
        store.setLearnTargetIndex(index);
      }
    }

    function emitValue(index, value, wrapGesture) {
      var part = getPart();
      if (wrapGesture && typeof store.beginGesture === 'function') {
        store.beginGesture(part, index);
      }
      store.setParam(part, index, value);
      updateBasicControlLive(containerEl, index, value);
      if (typeof cb.onDragValue === 'function') {
        cb.onDragValue(index, value);
      }
      if (wrapGesture && typeof store.endGesture === 'function') {
        store.endGesture(part, index, value);
      }
    }

    var cards = containerEl.querySelectorAll('[data-sm-hw-control="1"]');
    var i;
    for (i = 0; i < cards.length; i++) {
      (function (cardEl) {
        var index = parseInt(cardEl.getAttribute('data-sm-param-index'), 10);
        if (isNaN(index)) {
          return;
        }
        var ctrlType = cardEl.getAttribute('data-sm-control-type');
        var minAttr = parseFloat(cardEl.getAttribute('data-sm-min'));
        var maxAttr = parseFloat(cardEl.getAttribute('data-sm-max'));
        var min = isNaN(minAttr) ? 0 : minAttr;
        var max = isNaN(maxAttr) ? 127 : maxAttr;
        var range = { min: min, max: max };

        /* Shared rename trigger & input */
        var renameBtn = cardEl.querySelector('[data-sm-rename-trigger="' + index + '"]');
        var renameInput = cardEl.querySelector('[data-sm-rename-input="' + index + '"]');
        var renameResetBtn = cardEl.querySelector('[data-sm-rename-reset="' + index + '"]');
        if (renameBtn) {
          renameBtn.addEventListener('click', function (ev) {
            ev.stopPropagation();
            if (isLearnMode()) {
              selectLearnTarget(index);
              return;
            }
            if (typeof cb.onRequestRename === 'function') {
              cb.onRequestRename(index);
            }
          });
        }
        if (renameInput) {
          var committed = false;
          var commitFn = function () {
            if (committed) { return; }
            committed = true;
            var nm = renameInput.value ? renameInput.value.replace(/^\s+|\s+$/g, '') : '';
            if (typeof cb.onCommitRename === 'function') {
              cb.onCommitRename(index, nm);
            }
          };
          renameInput.addEventListener('keydown', function (ev) {
            if (ev.key === 'Enter') {
              ev.preventDefault();
              commitFn();
            } else if (ev.key === 'Escape') {
              ev.preventDefault();
              if (!committed) {
                committed = true;
                if (typeof cb.onCancelRename === 'function') {
                  cb.onCancelRename();
                }
              }
            }
          });
          renameInput.addEventListener('blur', commitFn);
          if (renameResetBtn) {
            renameResetBtn.addEventListener('mousedown', function (ev) { ev.preventDefault(); });
            renameResetBtn.addEventListener('click', function (ev) {
              ev.stopPropagation();
              if (committed) { return; }
              committed = true;
              if (typeof cb.onCommitRename === 'function') {
                cb.onCommitRename(index, '');
              }
            });
          }
          setTimeout(function () {
            try { renameInput.focus(); renameInput.select(); } catch (err) {}
          }, 0);
        }

        /* --- FADER --- */
        if (ctrlType === 'fader') {
          var hitEl = cardEl.querySelector('[data-sm-fader-hit="' + index + '"]');
          var isHoriz = cardEl.getAttribute('data-sm-orientation') === 'horizontal';
          if (hitEl) {
            var activeDragCleanup = null;
            registerCleanup(function () {
              if (activeDragCleanup) { activeDragCleanup(); }
            });
            var startFaderDrag = function (startX, startY, isTouch) {
              if (activeDragCleanup) { activeDragCleanup(); }
              var part = getPart();
              var span = Math.max(1, max - min);
              var curVal = clampNum(store.getParamValue(index), min, max);
              var accum = curVal;
              var lastX = startX;
              var lastY = startY;
              var fineLatched = false;
              var basePxPerUnit = Math.max(1.0, 140 / span);

              cardEl.classList.add('is-dragging');
              if (typeof store.beginGesture === 'function') {
                store.beginGesture(part, index);
              }

              var onMove = function (ev) {
                var cx;
                var cy;
                if (isTouch) {
                  if (!ev.touches || ev.touches.length === 0) { return; }
                  cx = ev.touches[0].clientX;
                  cy = ev.touches[0].clientY;
                  if (ev.cancelable) { ev.preventDefault(); }
                } else {
                  cx = ev.clientX;
                  cy = ev.clientY;
                }
                var mainStep = isHoriz ? (cx - lastX) : (lastY - cy);
                var perpDist = isHoriz ? Math.abs(cy - startY) : Math.abs(cx - startX);
                lastX = cx;
                lastY = cy;
                if (perpDist > 40) { fineLatched = true; }
                var isFine = Boolean(ev.shiftKey) || fineLatched;
                var finePill = cardEl.querySelector('[data-sm-fine-pill="' + index + '"]');
                if (finePill) { finePill.style.display = isFine ? '' : 'none'; }
                var pxPerUnit = isFine ? basePxPerUnit * 4 : basePxPerUnit;
                accum = accum + (mainStep / pxPerUnit);
                if (accum < min) { accum = min; }
                if (accum > max) { accum = max; }
                var rounded = Math.round(accum);
                if (rounded !== curVal) {
                  curVal = rounded;
                  emitValue(index, curVal, false);
                }
              };

              var faderGestureEnded = false;

              var cleanup = function () {
                cardEl.classList.remove('is-dragging');
                var finePill = cardEl.querySelector('[data-sm-fine-pill="' + index + '"]');
                if (finePill) { finePill.style.display = 'none'; }
                if (isTouch) {
                  window.removeEventListener('touchmove', onMove);
                  window.removeEventListener('touchend', finish);
                  window.removeEventListener('touchcancel', finish);
                } else {
                  window.removeEventListener('mousemove', onMove);
                  window.removeEventListener('mouseup', finish);
                }
                activeDragCleanup = null;
                if (!faderGestureEnded) {
                  faderGestureEnded = true;
                  if (typeof store.endGesture === 'function') {
                    store.endGesture(part, index, curVal);
                  }
                }
              };

              var finish = function () {
                faderGestureEnded = true;
                cleanup();
                if (typeof store.endGesture === 'function') {
                  store.endGesture(part, index, curVal);
                }
              };

              activeDragCleanup = cleanup;
              if (isTouch) {
                window.addEventListener('touchmove', onMove, { passive: false });
                window.addEventListener('touchend', finish);
                window.addEventListener('touchcancel', finish);
              } else {
                window.addEventListener('mousemove', onMove);
                window.addEventListener('mouseup', finish);
              }
            };

            hitEl.addEventListener('mousedown', function (ev) {
              if (ev.button !== 0) { return; }
              if (isLearnMode()) {
                ev.preventDefault();
                selectLearnTarget(index);
                return;
              }
              ev.preventDefault();
              hitEl.focus();
              startFaderDrag(ev.clientX, ev.clientY, false);
            });
            hitEl.addEventListener('touchstart', function (ev) {
              if (!ev.touches || ev.touches.length === 0) { return; }
              if (isLearnMode()) {
                ev.preventDefault();
                selectLearnTarget(index);
                return;
              }
              ev.preventDefault();
              startFaderDrag(ev.touches[0].clientX, ev.touches[0].clientY, true);
            }, { passive: false });
            hitEl.addEventListener('dblclick', function (ev) {
              if (isLearnMode()) { return; }
              ev.preventDefault();
              var savedAttr = parseFloat(cardEl.getAttribute('data-sm-saved-val') || String(min));
              var target = isNaN(savedAttr) ? clampNum(store.getSavedParamValue(index), min, max) : clampNum(savedAttr, min, max);
              emitValue(index, target, true);
            });
            hitEl.addEventListener('keydown', function (ev) {
              var key = ev.key;
              var cur = clampNum(store.getParamValue(index), min, max);
              var step = ev.shiftKey ? 1 : (max - min <= 16 ? 1 : 4);
              var next = null;
              if (key === 'ArrowUp' || key === 'ArrowRight') { next = cur + step; }
              else if (key === 'ArrowDown' || key === 'ArrowLeft') { next = cur - step; }
              else if (key === 'Home') { next = min; }
              else if (key === 'End') { next = max; }
              else { return; }
              ev.preventDefault();
              emitValue(index, clampNum(next, min, max), true);
            });
          }
          return;
        }

        /* --- SELECTOR --- */
        if (ctrlType === 'selector') {
          var selStyle = cardEl.getAttribute('data-sm-style') || 'rotary_detent';
          var opts = [];
          try { opts = JSON.parse(cardEl.getAttribute('data-sm-selector-opts') || '[]'); } catch (e) { opts = []; }
          if (!Array.isArray(opts) || opts.length === 0) { return; }

          if (selStyle === 'segmented') {
            var segBtns = cardEl.querySelectorAll('[data-sm-selector-opt]');
            for (var sbi = 0; sbi < segBtns.length; sbi++) {
              (function (btn) {
                btn.addEventListener('click', function () {
                  if (isLearnMode()) { selectLearnTarget(index); return; }
                  var oi = parseInt(btn.getAttribute('data-sm-selector-opt'), 10);
                  var nextVal = (opts[oi] && opts[oi].value !== undefined) ? opts[oi].value : getOptionValue(oi, opts.length, min, max);
                  emitValue(index, clampNum(nextVal, min, max), true);
                });
              })(segBtns[sbi]);
            }
          } else {
            var selHit = cardEl.querySelector('[data-sm-selector-hit="' + index + '"]');
            if (selHit) {
              var stepSelector = function (dir) {
                var curVal = clampNum(store.getParamValue(index), min, max);
                var curIdx = findOptionIndex(opts, curVal, min, max);
                var nextIdx = (curIdx + dir + opts.length) % opts.length;
                var nextVal = (opts[nextIdx] && opts[nextIdx].value !== undefined) ? opts[nextIdx].value : getOptionValue(nextIdx, opts.length, min, max);
                emitValue(index, clampNum(nextVal, min, max), true);
              };
              selHit.addEventListener('click', function (ev) {
                if (isLearnMode()) { selectLearnTarget(index); return; }
                stepSelector(ev.shiftKey ? -1 : 1);
              });
              selHit.addEventListener('keydown', function (ev) {
                if (isLearnMode() && (ev.key === 'Enter' || ev.key === ' ')) {
                  ev.preventDefault();
                  selectLearnTarget(index);
                  return;
                }
                if (ev.key === 'ArrowUp' || ev.key === 'ArrowRight') {
                  ev.preventDefault();
                  stepSelector(1);
                } else if (ev.key === 'ArrowDown' || ev.key === 'ArrowLeft') {
                  ev.preventDefault();
                  stepSelector(-1);
                } else if (ev.key === 'Home') {
                  ev.preventDefault();
                  emitValue(index, clampNum(opts[0].value !== undefined ? opts[0].value : min, min, max), true);
                } else if (ev.key === 'End') {
                  ev.preventDefault();
                  var lastO = opts[opts.length - 1];
                  emitValue(index, clampNum(lastO.value !== undefined ? lastO.value : max, min, max), true);
                }
              });
            }
          }
          return;
        }

        /* --- TOGGLE --- */
        if (ctrlType === 'toggle') {
          var positions = parseInt(cardEl.getAttribute('data-sm-positions') || '2', 10) === 3 ? 3 : 2;
          var togHit = cardEl.querySelector('[data-sm-toggle-hit="' + index + '"]');
          if (togHit) {
            togHit.addEventListener('click', function () {
              if (isLearnMode()) { selectLearnTarget(index); return; }
              var curVal = clampNum(store.getParamValue(index), min, max);
              var curPos = getTogglePos(curVal, range, positions);
              var nextPos = (curPos + 1) % positions;
              emitValue(index, getToggleValue(nextPos, range, positions), true);
            });
          }
          var stopBtns = cardEl.querySelectorAll('[data-sm-toggle-pos]');
          for (var tpi = 0; tpi < stopBtns.length; tpi++) {
            (function (btn) {
              btn.addEventListener('click', function () {
                if (isLearnMode()) { selectLearnTarget(index); return; }
                var p = parseInt(btn.getAttribute('data-sm-toggle-pos'), 10);
                emitValue(index, getToggleValue(p, range, positions), true);
              });
            })(stopBtns[tpi]);
          }
          return;
        }

        /* --- BUTTON (latching | momentary | step_key) --- */
        if (ctrlType === 'button') {
          var btnStyle = cardEl.getAttribute('data-sm-style') || 'latching';
          var activeVal = clampNum(parseFloat(cardEl.getAttribute('data-sm-active-value') || String(max)), min, max);
          var inactiveVal = clampNum(parseFloat(cardEl.getAttribute('data-sm-inactive-value') || String(min)), min, max);
          var keyEl = cardEl.querySelector('[data-sm-button-hit="' + index + '"]');
          if (!keyEl) { return; }

          if (btnStyle === 'momentary') {
            var isPressed = false;
            var pressPart = getPart();
            var detachWindowRelease = function () {
              window.removeEventListener('mouseup', releaseOnWindow);
              window.removeEventListener('touchend', releaseOnWindow);
              window.removeEventListener('touchcancel', releaseOnWindow);
              window.removeEventListener('pointercancel', releaseOnWindow);
            };
            var pressDown = function () {
              if (isPressed) { return; }
              isPressed = true;
              pressPart = getPart();
              if (typeof store.beginGesture === 'function') {
                store.beginGesture(pressPart, index);
              }
              emitValue(index, activeVal, false);
            };
            var pressRelease = function () {
              detachWindowRelease();
              if (!isPressed) { return; }
              isPressed = false;
              emitValue(index, inactiveVal, false);
              if (typeof store.endGesture === 'function') {
                store.endGesture(pressPart, index, inactiveVal);
              }
            };
            var releaseOnWindow = function () { pressRelease(); };
            registerCleanup(function () {
              pressRelease();
            });
            keyEl.addEventListener('mousedown', function (ev) {
              if (ev.button !== 0) { return; }
              if (isLearnMode()) { selectLearnTarget(index); return; }
              pressDown();
              window.addEventListener('mouseup', releaseOnWindow);
            });
            keyEl.addEventListener('mouseup', releaseOnWindow);
            keyEl.addEventListener('pointercancel', releaseOnWindow);
            keyEl.addEventListener('touchstart', function (ev) {
              if (isLearnMode()) { ev.preventDefault(); selectLearnTarget(index); return; }
              ev.preventDefault();
              pressDown();
              window.addEventListener('touchend', releaseOnWindow);
              window.addEventListener('touchcancel', releaseOnWindow);
              window.addEventListener('pointercancel', releaseOnWindow);
            }, { passive: false });
            keyEl.addEventListener('touchend', releaseOnWindow);
            keyEl.addEventListener('touchcancel', releaseOnWindow);
            keyEl.addEventListener('keydown', function (ev) {
              if ((ev.key === ' ' || ev.key === 'Enter') && !ev.repeat) {
                ev.preventDefault();
                if (isLearnMode()) { selectLearnTarget(index); return; }
                pressDown();
              }
            });
            keyEl.addEventListener('keyup', function (ev) {
              if (ev.key === ' ' || ev.key === 'Enter') {
                pressRelease();
              }
            });
          } else {
            keyEl.addEventListener('click', function () {
              if (isLearnMode()) { selectLearnTarget(index); return; }
              var curVal = clampNum(store.getParamValue(index), min, max);
              var isAct = activeVal >= inactiveVal ? (curVal >= activeVal) : (curVal <= activeVal);
              emitValue(index, isAct ? inactiveVal : activeVal, true);
            });
          }
          return;
        }

        /* --- WHEEL / XY PAD / JOYSTICK (1D & 2D + spring-return) --- */
        if (ctrlType === 'wheel') {
          var wStyle = cardEl.getAttribute('data-sm-style') || 'pitch_wheel';
          var wMode = cardEl.getAttribute('data-sm-mode') || 'bipolar';
          var springReturn = cardEl.getAttribute('data-sm-spring-return') === '1';
          var is2DW = (wStyle === 'xy_pad' || wStyle === 'joystick');
          var indexY = parseInt(cardEl.getAttribute('data-sm-param-index-y') || '-1', 10);
          var minYAttr = parseFloat(cardEl.getAttribute('data-sm-min-y'));
          var maxYAttr = parseFloat(cardEl.getAttribute('data-sm-max-y'));
          var minY = isNaN(minYAttr) ? min : minYAttr;
          var maxY = isNaN(maxYAttr) ? max : maxYAttr;
          var restX = getWheelRestVal(range, wMode);
          var restY = getWheelRestVal({ min: minY, max: maxY }, wMode);
          var wHit = cardEl.querySelector('[data-sm-wheel-hit="' + index + '"]');
          if (!wHit) { return; }

          var activeWheelCleanup = null;
          registerCleanup(function () {
            if (activeWheelCleanup) { activeWheelCleanup(); }
          });
          var emitWheelPair = function (nx, ny) {
            emitValue(index, nx, false);
            if (is2DW && indexY >= 0) {
              emitValue(indexY, ny, false);
            } else if (is2DW) {
              cardEl.setAttribute('data-sm-val-y', String(ny));
              updateSingleControlEl(cardEl, index, nx);
            }
          };

          var startWheelDrag = function (startX, startY, isTouch) {
            if (activeWheelCleanup) { activeWheelCleanup(); }
            var part = getPart();
            var spanX = Math.max(1, max - min);
            var spanY = Math.max(1, maxY - minY);
            var curX = clampNum(store.getParamValue(index), min, max);
            var curY = (is2DW && indexY >= 0)
              ? clampNum(store.getParamValue(indexY), minY, maxY)
              : clampNum(parseFloat(cardEl.getAttribute('data-sm-val-y') || String(restY)), minY, maxY);
            var accumX = curX;
            var lastY = startY;
            var fineLatched = false;
            var basePxPerUnit = Math.max(0.85, 110 / spanX);
            var rect = (typeof wHit.getBoundingClientRect === 'function') ? wHit.getBoundingClientRect() : null;

            cardEl.classList.add('is-dragging');
            if (typeof store.beginGesture === 'function') {
              store.beginGesture(part, index);
              if (is2DW && indexY >= 0) {
                store.beginGesture(part, indexY);
              }
            }

            var apply2DPos = function (cx, cy) {
              if (!rect || rect.width <= 0 || rect.height <= 0) {
                return;
              }
              var rx = (cx - rect.left) / rect.width;
              var ry = 1 - ((cy - rect.top) / rect.height);
              if (rx < 0) { rx = 0; } if (rx > 1) { rx = 1; }
              if (ry < 0) { ry = 0; } if (ry > 1) { ry = 1; }
              var nextX = clampNum(min + rx * spanX, min, max);
              var nextY = clampNum(minY + ry * spanY, minY, maxY);
              if (nextX !== curX || nextY !== curY) {
                curX = nextX;
                curY = nextY;
                emitWheelPair(curX, curY);
              }
            };

            if (is2DW) {
              apply2DPos(startX, startY);
            }

            var onMove = function (ev) {
              var cx;
              var cy;
              if (isTouch) {
                if (!ev.touches || ev.touches.length === 0) { return; }
                cx = ev.touches[0].clientX;
                cy = ev.touches[0].clientY;
                if (ev.cancelable) { ev.preventDefault(); }
              } else {
                cx = ev.clientX;
                cy = ev.clientY;
              }
              if (is2DW) {
                apply2DPos(cx, cy);
                return;
              }
              var dyStep = lastY - cy;
              lastY = cy;
              if (Math.abs(cx - startX) > 40) { fineLatched = true; }
              var isFine = Boolean(ev.shiftKey) || fineLatched;
              var finePill = cardEl.querySelector('[data-sm-fine-pill="' + index + '"]');
              if (finePill) { finePill.style.display = isFine ? '' : 'none'; }
              var pxPerUnit = isFine ? basePxPerUnit * 4 : basePxPerUnit;
              accumX = accumX + (dyStep / pxPerUnit);
              if (accumX < min) { accumX = min; }
              if (accumX > max) { accumX = max; }
              var nextR = Math.round(accumX);
              if (nextR !== curX) {
                curX = nextR;
                emitValue(index, curX, false);
              }
            };

            var wheelGestureEnded = false;

            var cleanup = function () {
              cardEl.classList.remove('is-dragging');
              var finePill = cardEl.querySelector('[data-sm-fine-pill="' + index + '"]');
              if (finePill) { finePill.style.display = 'none'; }
              if (isTouch) {
                window.removeEventListener('touchmove', onMove);
                window.removeEventListener('touchend', finish);
                window.removeEventListener('touchcancel', finish);
                window.removeEventListener('pointercancel', finish);
              } else {
                window.removeEventListener('mousemove', onMove);
                window.removeEventListener('mouseup', finish);
                window.removeEventListener('pointerup', finish);
                window.removeEventListener('pointercancel', finish);
              }
              activeWheelCleanup = null;
              if (!wheelGestureEnded) {
                wheelGestureEnded = true;
                if (typeof store.endGesture === 'function') {
                  store.endGesture(part, index, curX);
                  if (is2DW && indexY >= 0) {
                    store.endGesture(part, indexY, curY);
                  }
                }
              }
            };

            var finish = function () {
              wheelGestureEnded = true;
              cleanup();
              if (springReturn) {
                curX = restX;
                curY = restY;
                emitWheelPair(restX, restY);
              }
              if (typeof store.endGesture === 'function') {
                store.endGesture(part, index, curX);
                if (is2DW && indexY >= 0) {
                  store.endGesture(part, indexY, curY);
                }
              }
            };

            activeWheelCleanup = cleanup;
            if (isTouch) {
              window.addEventListener('touchmove', onMove, { passive: false });
              window.addEventListener('touchend', finish);
              window.addEventListener('touchcancel', finish);
              window.addEventListener('pointercancel', finish);
            } else {
              window.addEventListener('mousemove', onMove);
              window.addEventListener('mouseup', finish);
              window.addEventListener('pointerup', finish);
              window.addEventListener('pointercancel', finish);
            }
          };

          wHit.addEventListener('mousedown', function (ev) {
            if (ev.button !== 0) { return; }
            if (isLearnMode()) { ev.preventDefault(); selectLearnTarget(index); return; }
            ev.preventDefault();
            wHit.focus();
            startWheelDrag(ev.clientX, ev.clientY, false);
          });
          wHit.addEventListener('touchstart', function (ev) {
            if (!ev.touches || ev.touches.length === 0) { return; }
            if (isLearnMode()) { ev.preventDefault(); selectLearnTarget(index); return; }
            ev.preventDefault();
            startWheelDrag(ev.touches[0].clientX, ev.touches[0].clientY, true);
          }, { passive: false });
          wHit.addEventListener('pointercancel', function () {
            if (activeWheelCleanup) { activeWheelCleanup(); }
            if (springReturn) { emitWheelPair(restX, restY); }
          });
          wHit.addEventListener('dblclick', function (ev) {
            if (isLearnMode()) { return; }
            ev.preventDefault();
            emitWheelPair(restX, restY);
          });
          wHit.addEventListener('keydown', function (ev) {
            var key = ev.key;
            var step = ev.shiftKey ? 1 : 4;
            var curX = clampNum(store.getParamValue(index), min, max);
            var curY = (is2DW && indexY >= 0)
              ? clampNum(store.getParamValue(indexY), minY, maxY)
              : clampNum(parseFloat(cardEl.getAttribute('data-sm-val-y') || String(restY)), minY, maxY);
            if (is2DW) {
              if (key === 'ArrowRight') { ev.preventDefault(); emitWheelPair(clampNum(curX + step, min, max), curY); }
              else if (key === 'ArrowLeft') { ev.preventDefault(); emitWheelPair(clampNum(curX - step, min, max), curY); }
              else if (key === 'ArrowUp') { ev.preventDefault(); emitWheelPair(curX, clampNum(curY + step, minY, maxY)); }
              else if (key === 'ArrowDown') { ev.preventDefault(); emitWheelPair(curX, clampNum(curY - step, minY, maxY)); }
              else if (key === 'Home' || key === 'Escape') { ev.preventDefault(); emitWheelPair(restX, restY); }
            } else {
              if (key === 'ArrowUp' || key === 'ArrowRight') { ev.preventDefault(); emitValue(index, clampNum(curX + step, min, max), true); }
              else if (key === 'ArrowDown' || key === 'ArrowLeft') { ev.preventDefault(); emitValue(index, clampNum(curX - step, min, max), true); }
              else if (key === 'Home') { ev.preventDefault(); emitValue(index, min, true); }
              else if (key === 'End') { ev.preventDefault(); emitValue(index, max, true); }
              else if (key === 'Escape') { ev.preventDefault(); emitValue(index, restX, true); }
            }
          });
        }
      })(cards[i]);
    }

    var teardown = function () {
      for (var ci = 0; ci < activeCleanups.length; ci++) {
        activeCleanups[ci]();
      }
      activeCleanups = [];
      containerEl._smBasicCleanup = null;
    };
    containerEl._smBasicCleanup = teardown;
    return teardown;
  }

  Components.renderFaderCardHtml = renderFaderCardHtml;
  Components.renderSelectorCardHtml = renderSelectorCardHtml;
  Components.renderToggleCardHtml = renderToggleCardHtml;
  Components.renderButtonCardHtml = renderButtonCardHtml;
  Components.renderWheelCardHtml = renderWheelCardHtml;
  Components.renderBasicControlHtml = renderBasicControlHtml;
  Components.bindBasicControls = bindBasicControls;
  Components.updateBasicControlLive = updateBasicControlLive;
  Components._renderControlIconSvg = renderIconSvg;
})(window);
