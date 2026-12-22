(function (window) {
  'use strict';

  var SM = window.SynthMod = window.SynthMod || {};
  SM.Stages = SM.Stages || (function () {
    var registry = {};
    return {
      register: function (id, factory) { registry[id] = factory; },
      get: function (id) { return registry[id] || null; }
    };
  })();

  function escHtml(val) {
    var s = val === null || val === undefined ? '' : String(val);
    return s
      .replace(/&/g, '&amp;')
      .replace(/</g, '&lt;')
      .replace(/>/g, '&gt;')
      .replace(/"/g, '&quot;')
      .replace(/'/g, '&#39;');
  }

  function clamp(num, min, max) {
    var n = Number(num);
    if (isNaN(n)) { return min; }
    if (n < min) { return min; }
    if (n > max) { return max; }
    return Math.round(n);
  }

  function pad2(n) {
    return n < 10 ? '0' + n : String(n);
  }

  function injectStyles() {
    if (typeof document === 'undefined' || !document.head) { return; }
    if (document.getElementById('sm-stage-cg-css')) { return; }
    var style = document.createElement('style');
    style.id = 'sm-stage-cg-css';
    style.type = 'text/css';
    style.textContent = [
      '.sm-cg { display: block; width: 100%; max-width: 1180px; margin: 0 auto; color: var(--sm-ink); }',
      '.sm-cg-stack > * + * { margin-top: 12px; }',
      '.sm-cg-bar { display: flex; flex-wrap: wrap; align-items: center; justify-content: space-between; padding: 10px 12px; background: var(--sm-deck); border: 1px solid var(--sm-line); border-radius: var(--sm-radius-lg); }',
      '.sm-cg-bar-group { display: flex; flex-wrap: wrap; align-items: center; margin: 2px 0; }',
      '.sm-cg-bar-group > * { margin-right: 6px; margin-bottom: 4px; }',
      '.sm-cg-bar-group > *:last-child { margin-right: 0; }',
      '.sm-cg-label { font-size: 12px; font-weight: 600; color: var(--sm-muted); letter-spacing: 0.04em; text-transform: uppercase; margin-right: 8px; }',
      '.sm-cg-btn { min-height: 44px; min-width: 44px; padding: 0 12px; border: 1px solid var(--sm-line-strong); background: var(--sm-well); color: var(--sm-ink); border-radius: var(--sm-radius); font-size: 12px; font-weight: 600; font-family: inherit; cursor: pointer; font-variant-numeric: tabular-nums; display: inline-flex; align-items: center; justify-content: center; transition: background 120ms ease, border-color 120ms ease, color 120ms ease; }',
      '.sm-cg-btn:hover { border-color: var(--sm-accent); }',
      '.sm-cg-btn:focus-visible { outline: 2px solid var(--sm-accent); outline-offset: 2px; }',
      '.sm-cg-btn.is-active { background: var(--sm-accent-soft); border-color: var(--sm-accent); color: var(--sm-ink); }',
      '.sm-cg-btn-primary { background: var(--sm-accent); border-color: var(--sm-accent); color: var(--sm-accent-ink, #ffffff); }',
      '.sm-cg-btn-primary:hover { opacity: 0.92; }',
      '.sm-cg-btn-sync { background: var(--sm-sync-soft); border-color: var(--sm-sync); color: var(--sm-ink); }',
      '.sm-cg-select { min-height: 44px; padding: 0 10px; border: 1px solid var(--sm-line-strong); background: var(--sm-well); color: var(--sm-ink); border-radius: var(--sm-radius); font-size: 12px; font-weight: 600; font-family: inherit; font-variant-numeric: tabular-nums; }',
      '.sm-cg-input { min-height: 44px; width: 76px; padding: 0 8px; border: 1px solid var(--sm-line-strong); background: var(--sm-well); color: var(--sm-ink); border-radius: var(--sm-radius); font-size: 13px; font-family: inherit; font-variant-numeric: tabular-nums; }',
      '.sm-cg-seg { display: inline-flex; border: 1px solid var(--sm-line-strong); border-radius: var(--sm-radius); overflow: hidden; background: var(--sm-well); }',
      '.sm-cg-seg .sm-cg-btn { border: none; border-radius: 0; border-right: 1px solid var(--sm-line); margin: 0; background: transparent; }',
      '.sm-cg-seg .sm-cg-btn:last-child { border-right: none; }',
      '.sm-cg-seg .sm-cg-btn.is-active { background: var(--sm-accent-soft); color: var(--sm-ink); }',
      '.sm-cg-oneway-meta { display: flex; flex-wrap: wrap; align-items: center; }',
      '.sm-cg-badge { display: inline-flex; align-items: center; padding: 4px 10px; border-radius: var(--sm-radius); border: 1px solid var(--sm-line); background: var(--sm-well); color: var(--sm-ink); font-size: 12px; font-weight: 600; margin-right: 10px; margin-bottom: 4px; }',
      '.sm-cg-hint { font-size: 12px; color: var(--sm-muted); line-height: 1.4; }',
      '.sm-cg-learn-banner { display: flex; flex-wrap: wrap; align-items: center; justify-content: space-between; padding: 10px 12px; background: var(--sm-accent-soft); border: 1px solid var(--sm-accent); border-radius: var(--sm-radius-lg); }',
      '.sm-cg-learn-copy { font-size: 12px; color: var(--sm-ink); margin-right: 12px; margin-bottom: 4px; }',
      '.sm-cg-learn-copy strong { font-weight: 700; }',
      '.sm-cg-curves { display: grid; grid-template-columns: repeat(2, minmax(0, 1fr)); grid-gap: 12px; }',
      '.sm-cg-curve-card { background: var(--sm-deck); border: 1px solid var(--sm-line); border-radius: var(--sm-radius-lg); padding: 10px 12px; min-width: 0; }',
      '.sm-cg-curve-head { display: flex; flex-wrap: wrap; align-items: baseline; justify-content: space-between; margin-bottom: 6px; }',
      '.sm-cg-curve-title { font-size: 12px; font-weight: 700; text-transform: uppercase; letter-spacing: 0.05em; color: var(--sm-muted); margin-right: 8px; }',
      '.sm-cg-curve-readout { font-size: 12px; color: var(--sm-ink); font-variant-numeric: tabular-nums; }',
      '.sm-cg-curve-well { background: var(--sm-well); border: 1px solid var(--sm-line); border-radius: var(--sm-radius); padding: 6px; overflow: hidden; }',
      '.sm-cg-curve-well svg { display: block; width: 100%; height: auto; max-height: 128px; }',
      '.sm-cg-grid { display: grid; grid-template-columns: repeat(4, minmax(0, 1fr)); grid-gap: 10px; }',
      '.sm-cg-mod-card { background: var(--sm-deck); border: 1px solid var(--sm-line); border-radius: var(--sm-radius-lg); padding: 12px; }',
      '.sm-cg-mod-head { display: flex; align-items: center; justify-content: space-between; margin-bottom: 8px; }',
      '.sm-cg-mod-list { display: grid; grid-template-columns: repeat(2, minmax(0, 1fr)); grid-gap: 8px; }',
      '.sm-cg-mod-row { display: flex; align-items: center; justify-content: space-between; padding: 8px 10px; background: var(--sm-well); border: 1px solid var(--sm-line); border-radius: var(--sm-radius); font-size: 12px; font-variant-numeric: tabular-nums; }',
      '.sm-cg-mod-route { color: var(--sm-ink); font-weight: 600; margin-right: 8px; white-space: nowrap; overflow: hidden; text-overflow: ellipsis; }',
      '.sm-cg-mod-meter { display: flex; align-items: center; flex-shrink: 0; }',
      '.sm-cg-mod-track { width: 64px; height: 6px; background: var(--sm-deck); border: 1px solid var(--sm-line); border-radius: 99px; position: relative; margin-right: 8px; overflow: hidden; }',
      '.sm-cg-mod-fill { position: absolute; top: 0; bottom: 0; background: var(--sm-accent); }',
      '.sm-cg-mod-amt { min-width: 36px; text-align: right; color: var(--sm-muted); font-weight: 600; }',
      '.sm-cg-foot { display: flex; flex-wrap: wrap; align-items: center; justify-content: space-between; padding: 8px 12px; background: var(--sm-deck); border: 1px solid var(--sm-line); border-radius: var(--sm-radius-lg); }',
      '.sm-cg-note { font-size: 12px; color: var(--sm-muted); margin-right: 12px; }',
      '.sm-cg-tags { display: flex; flex-wrap: wrap; align-items: center; }',
      '.sm-cg-tag { font-size: 12px; color: var(--sm-ink); background: var(--sm-well); border: 1px solid var(--sm-line); border-radius: var(--sm-radius); padding: 2px 8px; margin-right: 6px; margin-top: 2px; margin-bottom: 2px; }',
      '.sm-cg-tag:last-child { margin-right: 0; }',
      '.sm-cg-toast { font-size: 12px; font-weight: 600; color: var(--sm-ink); background: var(--sm-sync-soft); border: 1px solid var(--sm-sync); border-radius: var(--sm-radius); padding: 8px 12px; }',
      '@media (max-width: 820px) {',
      '  .sm-cg-grid { grid-template-columns: repeat(2, minmax(0, 1fr)); }',
      '  .sm-cg-curves { grid-template-columns: 1fr; }',
      '  .sm-cg-mod-list { grid-template-columns: 1fr; }',
      '}'
    ].join('\n');
    document.head.appendChild(style);
  }

  function findParamIndex(synth, keyCandidates, labelPatterns, fallbackIndex) {
    var controls = (synth && synth.controls) || [];
    var i, j, c, key, lbl;
    for (i = 0; i < controls.length; i++) {
      c = controls[i];
      key = (c.key || '').toLowerCase();
      for (j = 0; j < keyCandidates.length; j++) {
        if (key === keyCandidates[j]) { return c.index; }
      }
    }
    for (i = 0; i < controls.length; i++) {
      c = controls[i];
      key = (c.key || '').toLowerCase();
      lbl = (c.defaultLabel || '').toLowerCase();
      for (j = 0; j < labelPatterns.length; j++) {
        if (key.indexOf(labelPatterns[j]) !== -1 || lbl.indexOf(labelPatterns[j]) !== -1) {
          return c.index;
        }
      }
    }
    if (controls.length === 0) { return 0; }
    var idx = fallbackIndex < controls.length ? fallbackIndex : controls.length - 1;
    return controls[idx].index;
  }

  function getCurveIndices(synth) {
    return {
      cutoff: findParamIndex(synth, ['cutoff', 'flt_cutoff', 'filter_cutoff', 'vcf_cutoff', 'freq'], ['cutoff', 'vcf freq', 'flt freq', 'filter'], 0),
      reso: findParamIndex(synth, ['reso', 'resonance', 'flt_reso', 'vcf_reso', 'q'], ['resonance', 'reso', 'emphasis'], 1),
      attack: findParamIndex(synth, ['attack', 'env_attack', 'amp_attack', 'env1_atk', 'atk'], ['attack', 'atk'], 4),
      decay: findParamIndex(synth, ['decay', 'env_decay', 'amp_decay', 'env1_dec', 'dec'], ['decay', 'dec'], 5),
      sustain: findParamIndex(synth, ['sustain', 'env_sustain', 'amp_sustain', 'env1_sus', 'sus'], ['sustain', 'sus'], 6),
      release: findParamIndex(synth, ['release', 'env_release', 'amp_release', 'env1_rel', 'rel'], ['release', 'rel'], 11)
    };
  }

  function getBoundCC(bindings, idx) {
    if (!bindings) { return null; }
    var v = bindings[idx];
    if (v === undefined || v === null) { v = bindings[String(idx)]; }
    if (v === undefined || v === null || v === '') { return null; }
    var n = Number(v);
    return isNaN(n) ? null : n;
  }

  function countBindings(bindings) {
    if (!bindings) { return 0; }
    var keys = Object.keys(bindings);
    var count = 0;
    var i;
    for (i = 0; i < keys.length; i++) {
      if (bindings[keys[i]] !== null && bindings[keys[i]] !== undefined && bindings[keys[i]] !== '') {
        count++;
      }
    }
    return count;
  }

  function formatModAmount(amt) {
    var n = Number(amt);
    if (isNaN(n)) { return String(amt); }
    return (n > 0 ? '+' : '') + String(n);
  }

  function createCustomGridStage() {
    var containerEl = null;
    var storeRef = null;
    var lastSynthId = null;
    var editingIndex = -1;
    var draftCC = '16';
    var toastTimer = null;
    var uiState = {
      saveOpen: false,
      saveDraftName: '',
      saveDraftTags: []
    };
    var curveIdx = { cutoff: 0, reso: 1, attack: 4, decay: 5, sustain: 6, release: 11 };

    function clearTimers() {
      if (toastTimer !== null) {
        window.clearTimeout(toastTimer);
        toastTimer = null;
      }
    }

    function getVal(store, idx, overrideIdx, overrideVal) {
      if (overrideIdx !== undefined && idx === overrideIdx) {
        return clamp(overrideVal, 0, 127);
      }
      return clamp(store.getParamValue(idx), 0, 127);
    }

    function updateCurvesLive(overrideIdx, overrideVal) {
      if (!containerEl || !storeRef) { return; }
      var C = SM.Components || {};
      var themeId = storeRef.getTheme ? storeRef.getTheme() : 'braun';
      var cutoff = getVal(storeRef, curveIdx.cutoff, overrideIdx, overrideVal);
      var reso = getVal(storeRef, curveIdx.reso, overrideIdx, overrideVal);
      var atk = getVal(storeRef, curveIdx.attack, overrideIdx, overrideVal);
      var dec = getVal(storeRef, curveIdx.decay, overrideIdx, overrideVal);
      var sus = getVal(storeRef, curveIdx.sustain, overrideIdx, overrideVal);
      var rel = getVal(storeRef, curveIdx.release, overrideIdx, overrideVal);

      var filterWrap = containerEl.querySelector('[data-sm-curve="filter"]');
      if (filterWrap && C.renderFilterCurveSvg) {
        filterWrap.innerHTML = C.renderFilterCurveSvg(cutoff, reso, themeId, false);
      }
      var filterReadout = containerEl.querySelector('[data-sm-readout="filter"]');
      if (filterReadout) {
        filterReadout.textContent = 'Cut ' + cutoff + ' · Res ' + reso;
      }

      var envWrap = containerEl.querySelector('[data-sm-curve="env"]');
      if (envWrap && C.renderEnvSvg) {
        envWrap.innerHTML = C.renderEnvSvg(atk, dec, sus, rel, themeId, false);
      }
      var envReadout = containerEl.querySelector('[data-sm-readout="env"]');
      if (envReadout) {
        envReadout.textContent = 'A ' + atk + ' · D ' + dec + ' · S ' + sus + ' · R ' + rel;
      }
    }

    function renderContextBar(synth, store) {
      var activePart = store.activePart || 1;
      var activeLayer = store.activeLayer || 'L1';
      var html = '';

      if (synth.multitimbral === true) {
        var parts = synth.parts && synth.parts.length ? synth.parts : [1, 2, 3, 4, 5, 6, 7, 8, 9, 10, 11, 12, 13, 14, 15, 16];
        var quickCount = parts.length < 4 ? parts.length : 4;
        var layers = synth.layers && synth.layers.length ? synth.layers : [];
        var i;

        html += '<div class="sm-cg-bar" data-sm-cg-context="multi">';
        html += '<div class="sm-cg-bar-group">';
        html += '<span class="sm-cg-label">Part</span>';
        for (i = 0; i < quickCount; i++) {
          var p = parts[i];
          html += '<button type="button" class="sm-cg-btn' + (activePart === p ? ' is-active' : '') + '" data-sm-part-btn="' + p + '" aria-pressed="' + (activePart === p ? 'true' : 'false') + '">Ch ' + pad2(p) + '</button>';
        }
        if (parts.length > 4) {
          html += '<select class="sm-cg-select" data-sm-part-select="1" aria-label="Select MIDI Part Channel">';
          for (i = 0; i < parts.length; i++) {
            var ch = parts[i];
            html += '<option value="' + ch + '"' + (activePart === ch ? ' selected' : '') + '>Ch ' + pad2(ch) + '</option>';
          }
          html += '</select>';
        }
        html += '</div>';

        html += '<div class="sm-cg-bar-group">';
        if (layers.length > 0) {
          html += '<span class="sm-cg-label">Layer</span>';
          html += '<div class="sm-cg-seg" role="group" aria-label="Layer selector">';
          for (i = 0; i < layers.length; i++) {
            var lyr = layers[i];
            html += '<button type="button" class="sm-cg-btn' + (activeLayer === lyr ? ' is-active' : '') + '" data-sm-layer-btn="' + escHtml(lyr) + '" aria-pressed="' + (activeLayer === lyr ? 'true' : 'false') + '">' + escHtml(lyr) + '</button>';
          }
          html += '</div>';
        }
        html += '<button type="button" class="sm-cg-btn sm-cg-btn-sync" data-sm-push-snapshot="1">Sync to Hardware</button>';
        html += '</div>';
        html += '</div>';
      } else {
        html += '<div class="sm-cg-bar" data-sm-cg-context="single">';
        html += '<div class="sm-cg-oneway-meta">';
        html += '<span class="sm-cg-badge">Single Part · 1-Way</span>';
        html += '<span class="sm-cg-hint">Part &amp; Layer selectors hidden for ' + escHtml(synth.shortName || synth.name) + '. Adjust tone below, then send snapshot.</span>';
        html += '</div>';
        html += '<div class="sm-cg-bar-group">';
        html += '<button type="button" class="sm-cg-btn sm-cg-btn-primary" data-sm-push-snapshot="1">Send to Hardware</button>';
        html += '</div>';
        html += '</div>';
      }

      return html;
    }

    function renderToolbar(synth, store, bindings) {
      var complexity = store.getComplexity ? store.getComplexity() : 'simple';
      var isLearn = store.isLearnMode ? !!store.isLearnMode() : false;
      var boundCount = countBindings(bindings);
      var html = '';

      html += '<div class="sm-cg-bar" data-sm-cg-toolbar="1">';
      html += '<div class="sm-cg-bar-group">';
      html += '<span class="sm-cg-label">View</span>';
      html += '<div class="sm-cg-seg" role="group" aria-label="Control complexity">';
      html += '<button type="button" class="sm-cg-btn' + (complexity !== 'deep' ? ' is-active' : '') + '" data-sm-complexity="simple" aria-pressed="' + (complexity !== 'deep' ? 'true' : 'false') + '">Simple (8)</button>';
      html += '<button type="button" class="sm-cg-btn' + (complexity === 'deep' ? ' is-active' : '') + '" data-sm-complexity="deep" aria-pressed="' + (complexity === 'deep' ? 'true' : 'false') + '">Deep (16)</button>';
      html += '</div>';
      html += '</div>';

      html += '<div class="sm-cg-bar-group">';
      if (boundCount > 0) {
        html += '<span class="sm-cg-badge">' + boundCount + ' CC bound</span>';
      }
      var learnLabel = isLearn ? 'Exit MIDI Learn' : (synth.hasHardwareMap ? 'MIDI Learn' : 'MIDI Learn (2nd Box)');
      html += '<button type="button" class="sm-cg-btn' + (isLearn ? ' is-active' : '') + '" data-sm-learn-toggle="1" aria-pressed="' + (isLearn ? 'true' : 'false') + '">' + escHtml(learnLabel) + '</button>';
      html += '</div>';
      html += '</div>';

      if (isLearn) {
        var targetIdx = store.getLearnTargetIndex ? store.getLearnTargetIndex() : -1;
        var hasTarget = targetIdx >= 0 && targetIdx < (synth.controls || []).length;
        var targetName = hasTarget ? store.getControlName(targetIdx) : '';
        var existingCC = hasTarget ? getBoundCC(bindings, targetIdx) : null;
        var suggestedCC = existingCC !== null ? String(existingCC) : draftCC;

        html += '<div class="sm-cg-learn-banner" role="region" aria-label="MIDI Learn">';
        html += '<div class="sm-cg-learn-copy">';
        if (hasTarget) {
          html += 'Target: <strong>' + escHtml(targetName) + '</strong> — click another control to switch, or simulate a CC below.';
        } else {
          html += '<strong>Click a control to bind, or simulate CC</strong> to map a 2nd physical knob controller.';
        }
        html += '</div>';
        html += '<div class="sm-cg-bar-group">';
        html += '<label class="sm-cg-label" for="sm-cg-sim-cc">CC #</label>';
        html += '<input id="sm-cg-sim-cc" class="sm-cg-input" type="number" min="0" max="127" value="' + escHtml(suggestedCC) + '" data-sm-learn-cc-input="1" aria-label="Simulated MIDI CC number">';
        html += '<button type="button" class="sm-cg-btn sm-cg-btn-primary" data-sm-learn-simulate="1"' + (hasTarget ? '' : ' disabled') + '>Simulate CC</button>';
        if (hasTarget && existingCC !== null && store.clearControllerBinding) {
          html += '<button type="button" class="sm-cg-btn" data-sm-learn-clear="1">Clear</button>';
        }
        html += '<button type="button" class="sm-cg-btn" data-sm-learn-done="1">Done</button>';
        html += '</div>';
        html += '</div>';
      }

      return html;
    }

    function renderModMatrix(synth) {
      var routes = synth.modRoutes || [];
      var html = '<section class="sm-cg-mod-card" aria-label="Active Modulation Matrix">';
      html += '<div class="sm-cg-mod-head">';
      html += '<span class="sm-cg-curve-title">Active Modulation Matrix</span>';
      html += '<span class="sm-cg-hint">' + routes.length + ' active route' + (routes.length === 1 ? '' : 's') + '</span>';
      html += '</div>';
      if (routes.length === 0) {
        html += '<p class="sm-cg-hint">No active modulation routes in this patch.</p>';
      } else {
        html += '<div class="sm-cg-mod-list">';
        for (var i = 0; i < routes.length; i++) {
          var r = routes[i];
          var amtNum = Number(r.amt);
          if (isNaN(amtNum)) { amtNum = 0; }
          var pct = Math.min(50, Math.abs(amtNum) / 2);
          var fillStyle = amtNum >= 0
            ? 'left:50%;width:' + pct + '%;'
            : 'left:' + (50 - pct) + '%;width:' + pct + '%;background:var(--sm-mod, var(--sm-accent));';
          html += '<div class="sm-cg-mod-row">';
          html += '<span class="sm-cg-mod-route">' + escHtml(r.src) + ' &rarr; ' + escHtml(r.dst) + '</span>';
          html += '<span class="sm-cg-mod-meter">';
          html += '<span class="sm-cg-mod-track"><span class="sm-cg-mod-fill" style="' + fillStyle + '"></span></span>';
          html += '<span class="sm-cg-mod-amt">' + escHtml(formatModAmount(r.amt)) + '</span>';
          html += '</span>';
          html += '</div>';
        }
        html += '</div>';
      }
      html += '</section>';
      return html;
    }

    function bindControls(synth, store) {
      if (!containerEl) { return; }
      var C = SM.Components || {};

      var patchHost = containerEl.querySelector('[data-sm-host="patch-bar"]');
      if (patchHost && C.bindPatchBar) {
        C.bindPatchBar(patchHost, store, uiState, function () { render(); });
      }

      var partBtns = containerEl.querySelectorAll('[data-sm-part-btn]');
      var i;
      for (i = 0; i < partBtns.length; i++) {
        partBtns[i].addEventListener('click', function () {
          var p = Number(this.getAttribute('data-sm-part-btn'));
          if (!isNaN(p) && store.setPart) { store.setPart(p); }
        });
      }

      var partSelect = containerEl.querySelector('[data-sm-part-select]');
      if (partSelect) {
        partSelect.addEventListener('change', function () {
          var p = Number(this.value);
          if (!isNaN(p) && store.setPart) { store.setPart(p); }
        });
      }

      var layerBtns = containerEl.querySelectorAll('[data-sm-layer-btn]');
      for (i = 0; i < layerBtns.length; i++) {
        layerBtns[i].addEventListener('click', function () {
          var lyr = this.getAttribute('data-sm-layer-btn');
          if (lyr && store.setLayer) { store.setLayer(lyr); }
        });
      }

      var pushBtns = containerEl.querySelectorAll('[data-sm-push-snapshot]');
      for (i = 0; i < pushBtns.length; i++) {
        pushBtns[i].addEventListener('click', function () {
          if (store.pushSnapshot) { store.pushSnapshot(); }
          render();
        });
      }

      var compBtns = containerEl.querySelectorAll('[data-sm-complexity]');
      for (i = 0; i < compBtns.length; i++) {
        compBtns[i].addEventListener('click', function () {
          var mode = this.getAttribute('data-sm-complexity');
          if (mode && store.setComplexity) { store.setComplexity(mode); }
        });
      }

      var learnToggle = containerEl.querySelector('[data-sm-learn-toggle]');
      if (learnToggle) {
        learnToggle.addEventListener('click', function () {
          if (store.setLearnMode) {
            var next = !(store.isLearnMode && store.isLearnMode());
            store.setLearnMode(next);
          }
        });
      }

      var learnDone = containerEl.querySelector('[data-sm-learn-done]');
      if (learnDone) {
        learnDone.addEventListener('click', function () {
          if (store.setLearnMode) { store.setLearnMode(false); }
        });
      }

      var ccInput = containerEl.querySelector('[data-sm-learn-cc-input]');
      if (ccInput) {
        ccInput.addEventListener('input', function () {
          draftCC = this.value;
        });
        ccInput.addEventListener('keydown', function (ev) {
          if (ev.key === 'Enter') {
            ev.preventDefault();
            var simBtn = containerEl.querySelector('[data-sm-learn-simulate]');
            if (simBtn && !simBtn.disabled) { simBtn.click(); }
          }
        });
      }

      var simBtn = containerEl.querySelector('[data-sm-learn-simulate]');
      if (simBtn) {
        simBtn.addEventListener('click', function () {
          var targetIdx = store.getLearnTargetIndex ? store.getLearnTargetIndex() : -1;
          var inputEl = containerEl.querySelector('[data-sm-learn-cc-input]');
          var raw = inputEl ? inputEl.value : draftCC;
          var ccNum = clamp(raw, 0, 127);
          draftCC = String(ccNum);
          if (targetIdx >= 0 && store.bindControllerCC) {
            store.bindControllerCC(targetIdx, ccNum);
            render();
          }
        });
      }

      var clearBtn = containerEl.querySelector('[data-sm-learn-clear]');
      if (clearBtn) {
        clearBtn.addEventListener('click', function () {
          var targetIdx = store.getLearnTargetIndex ? store.getLearnTargetIndex() : -1;
          if (targetIdx >= 0 && store.clearControllerBinding) {
            store.clearControllerBinding(targetIdx);
            render();
          }
        });
      }

      var gridHost = containerEl.querySelector('[data-sm-host="knob-grid"]');
      if (gridHost && C.bindKnobCards) {
        C.bindKnobCards(gridHost, store, {
          onDragValue: function (idx, val) {
            updateCurvesLive(idx, val);
          },
          onRequestRename: function (idx) {
            editingIndex = idx;
            render();
          },
          onCommitRename: function (idx, name) {
            editingIndex = -1;
            if (store.renameControl) {
              store.renameControl(idx, name);
            }
            render();
          },
          onCancelRename: function () {
            editingIndex = -1;
            render();
          },
          onSelectLearnTarget: function (idx) {
            if (store.setLearnTargetIndex) {
              store.setLearnTargetIndex(idx);
            }
            render();
          }
        });
      }

      if (editingIndex >= 0) {
        var inp = containerEl.querySelector('[data-sm-rename-input="' + editingIndex + '"]');
        if (inp && typeof inp.focus === 'function') {
          inp.focus();
          if (typeof inp.select === 'function') { inp.select(); }
        }
      }
    }

    function render() {
      if (!containerEl || !storeRef) { return; }
      var store = storeRef;
      var C = SM.Components || {};
      var synth = store.getSynth ? store.getSynth() : null;
      if (!synth) {
        containerEl.innerHTML = '<div class="sm-cg"><div class="sm-cg-bar">No synth loaded.</div></div>';
        return;
      }

      if (synth.id !== lastSynthId) {
        lastSynthId = synth.id;
        editingIndex = -1;
        uiState.saveOpen = false;
        uiState.saveDraftName = '';
        uiState.saveDraftTags = [];
        curveIdx = getCurveIndices(synth);
      }

      var themeId = store.getTheme ? store.getTheme() : 'braun';
      var complexity = store.getComplexity ? store.getComplexity() : 'simple';
      var isLearn = store.isLearnMode ? !!store.isLearnMode() : false;
      var learnTarget = store.getLearnTargetIndex ? store.getLearnTargetIndex() : -1;
      var bindings = store.getControllerBindings ? store.getControllerBindings() : {};
      var patchState = store.getPatchState ? store.getPatchState() : {};
      var controls = synth.controls || [];
      var visibleCount = complexity === 'deep' ? controls.length : Math.min(8, controls.length);

      var cutoff = getVal(store, curveIdx.cutoff);
      var reso = getVal(store, curveIdx.reso);
      var atk = getVal(store, curveIdx.attack);
      var dec = getVal(store, curveIdx.decay);
      var sus = getVal(store, curveIdx.sustain);
      var rel = getVal(store, curveIdx.release);

      var html = '<div class="sm-cg sm-cg-stack" data-sm-stage="custom_grid">';

      html += '<div data-sm-host="patch-bar">';
      if (C.renderPatchBarHtml) {
        html += C.renderPatchBarHtml(store, uiState);
      }
      html += '</div>';

      html += renderContextBar(synth, store);
      html += renderToolbar(synth, store, bindings);

      var toast = store.getToast ? store.getToast() : '';
      if (toast) {
        html += '<div class="sm-cg-toast" role="status">' + escHtml(toast) + '</div>';
      }

      html += '<section class="sm-cg-curves" aria-label="Live Filter and Envelope Curves">';
      html += '<div class="sm-cg-curve-card">';
      html += '<div class="sm-cg-curve-head">';
      html += '<span class="sm-cg-curve-title">' + escHtml(synth.filterType || 'Filter Shape') + '</span>';
      html += '<span class="sm-cg-curve-readout" data-sm-readout="filter">Cut ' + cutoff + ' · Res ' + reso + '</span>';
      html += '</div>';
      html += '<div class="sm-cg-curve-well" data-sm-curve="filter">';
      html += C.renderFilterCurveSvg ? C.renderFilterCurveSvg(cutoff, reso, themeId, false) : '';
      html += '</div>';
      html += '</div>';

      html += '<div class="sm-cg-curve-card">';
      html += '<div class="sm-cg-curve-head">';
      html += '<span class="sm-cg-curve-title">Envelope Contour</span>';
      html += '<span class="sm-cg-curve-readout" data-sm-readout="env">A ' + atk + ' · D ' + dec + ' · S ' + sus + ' · R ' + rel + '</span>';
      html += '</div>';
      html += '<div class="sm-cg-curve-well" data-sm-curve="env">';
      html += C.renderEnvSvg ? C.renderEnvSvg(atk, dec, sus, rel, themeId, false) : '';
      html += '</div>';
      html += '</div>';
      html += '</section>';

      html += '<section class="sm-cg-grid" data-sm-host="knob-grid" aria-label="Named Control Grid">';
      for (var i = 0; i < visibleCount; i++) {
        var c = controls[i];
        var ghostVal = -1;
        if (synth.hwGhostIndex === c.index && synth.hwGhostValue >= 0) {
          ghostVal = synth.hwGhostValue;
        } else if (store.ghosts && typeof store.ghosts[c.index] === 'number' && store.ghosts[c.index] >= 0) {
          ghostVal = store.ghosts[c.index];
        }
        if (C.renderKnobCardHtml) {
          html += C.renderKnobCardHtml({
            index: c.index,
            label: store.getControlName ? store.getControlName(c.index) : c.defaultLabel,
            defaultLabel: c.defaultLabel,
            value: clamp(store.getParamValue(c.index), 0, 127),
            addr: c.addr || '',
            role: c.role || 'tone',
            modAmt: c.modAmt || 0,
            ghostVal: ghostVal,
            themeId: themeId,
            size: 64,
            isEditing: editingIndex === c.index,
            boundCC: getBoundCC(bindings, c.index),
            isLearnActive: isLearn,
            isLearnTarget: isLearn && learnTarget === c.index
          });
        }
      }
      html += '</section>';

      if (complexity === 'deep') {
        html += renderModMatrix(synth);
      }

      if (C.renderBroadcastBarHtml) {
        html += C.renderBroadcastBarHtml(store);
      }

      var tags = patchState.patchTags || [];
      html += '<div class="sm-cg-foot">';
      html += '<span class="sm-cg-note">' + escHtml(synth.note || synth.name) + '</span>';
      if (tags.length > 0) {
        html += '<div class="sm-cg-tags">';
        for (var t = 0; t < tags.length; t++) {
          html += '<span class="sm-cg-tag">' + escHtml(tags[t]) + '</span>';
        }
        html += '</div>';
      }
      html += '</div>';

      html += '</div>';

      containerEl.innerHTML = html;
      bindControls(synth, store);

      clearTimers();
      if (toast && store.clearToast) {
        toastTimer = window.setTimeout(function () {
          toastTimer = null;
          if (storeRef && storeRef.clearToast) {
            storeRef.clearToast();
          }
        }, 3200);
      }
    }

    return {
      mount: function (container, store) {
        injectStyles();
        containerEl = container;
        storeRef = store;
        lastSynthId = null;
        editingIndex = -1;
        render();
      },
      update: function (store) {
        storeRef = store;
        render();
      },
      unmount: function () {
        clearTimers();
        if (containerEl) {
          containerEl.innerHTML = '';
        }
        containerEl = null;
        storeRef = null;
        lastSynthId = null;
        editingIndex = -1;
        uiState.saveOpen = false;
        uiState.saveDraftName = '';
        uiState.saveDraftTags = [];
      }
    };
  }

  SM.Stages.register('custom_grid', createCustomGridStage);
})(window);
