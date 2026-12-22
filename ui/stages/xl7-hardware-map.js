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

  var LETTERS = ['A', 'B', 'C', 'D', 'E', 'F', 'G', 'H', 'I', 'J', 'K', 'L', 'M', 'N', 'O', 'P'];
  var DEFAULT_MIXER = [110, 96, 88, 102, 74, 80, 92, 68, 84, 76, 90, 62, 78, 86, 70, 94];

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
    if (document.getElementById('sm-stage-xl7-css')) { return; }
    var style = document.createElement('style');
    style.id = 'sm-stage-xl7-css';
    style.type = 'text/css';
    style.textContent = [
      '.sm-xl7 { display: block; width: 100%; max-width: 1220px; margin: 0 auto; color: var(--sm-ink); }',
      '.sm-xl7-stack > * + * { margin-top: 12px; }',
      '.sm-xl7-fallback { background: var(--sm-deck); border: 1px solid var(--sm-line); border-radius: var(--sm-radius-lg); padding: 28px 20px; text-align: center; }',
      '.sm-xl7-fallback h2 { font-size: 16px; margin: 0 0 8px 0; color: var(--sm-ink); }',
      '.sm-xl7-fallback p { font-size: 13px; color: var(--sm-muted); margin: 0 0 16px 0; }',
      '.sm-xl7-split { display: grid; grid-template-columns: minmax(0, 1.15fr) minmax(0, 0.85fr); grid-gap: 12px; align-items: stretch; }',
      '.sm-xl7-panel { background: var(--sm-deck); border: 1px solid var(--sm-line); border-radius: var(--sm-radius-lg); padding: 12px; display: flex; flex-direction: column; min-width: 0; }',
      '.sm-xl7-panel-head { display: flex; flex-wrap: wrap; align-items: center; justify-content: space-between; margin-bottom: 10px; }',
      '.sm-xl7-title-wrap { display: flex; flex-direction: column; margin-right: 8px; margin-bottom: 4px; }',
      '.sm-xl7-title { font-size: 12px; font-weight: 700; letter-spacing: 0.05em; text-transform: uppercase; color: var(--sm-ink); }',
      '.sm-xl7-subtitle { font-size: 12px; color: var(--sm-muted); margin-top: 2px; }',
      '.sm-xl7-seg { display: inline-flex; border: 1px solid var(--sm-line-strong); border-radius: var(--sm-radius); overflow: hidden; background: var(--sm-well); }',
      '.sm-xl7-btn { min-height: 44px; min-width: 44px; padding: 0 10px; border: 1px solid var(--sm-line-strong); background: var(--sm-well); color: var(--sm-ink); border-radius: var(--sm-radius); font-size: 12px; font-weight: 600; font-family: inherit; cursor: pointer; font-variant-numeric: tabular-nums; display: inline-flex; align-items: center; justify-content: center; }',
      '.sm-xl7-btn:hover { border-color: var(--sm-accent); }',
      '.sm-xl7-btn:focus-visible { outline: 2px solid var(--sm-accent); outline-offset: 2px; }',
      '.sm-xl7-btn.is-active { background: var(--sm-accent-soft); border-color: var(--sm-accent); color: var(--sm-ink); }',
      '.sm-xl7-btn-primary { background: var(--sm-accent); border-color: var(--sm-accent); color: var(--sm-accent-ink, #ffffff); }',
      '.sm-xl7-seg .sm-xl7-btn { border: none; border-radius: 0; border-right: 1px solid var(--sm-line); margin: 0; background: transparent; }',
      '.sm-xl7-seg .sm-xl7-btn:last-child { border-right: none; }',
      '.sm-xl7-seg .sm-xl7-btn.is-active { background: var(--sm-accent-soft); color: var(--sm-ink); }',
      '.sm-xl7-matrix { display: grid; grid-template-columns: repeat(4, minmax(0, 1fr)); grid-gap: 8px; }',
      '.sm-xl7-cell { position: relative; border: 1px solid var(--sm-line); border-radius: var(--sm-radius); background: var(--sm-well); padding: 6px; min-width: 0; display: flex; flex-direction: column; }',
      '.sm-xl7-cell.is-selected { border-color: var(--sm-accent); }',
      '.sm-xl7-cell .sm-knob-card { border: none; background: transparent; padding: 2px 0 0 0; box-shadow: none; }',
      '.sm-xl7-cell .sm-ghost-badge { display: none !important; }',
      '.sm-xl7-cell-top { display: flex; align-items: center; justify-content: space-between; margin-bottom: 4px; }',
      '.sm-xl7-letter { display: inline-flex; align-items: center; justify-content: center; min-width: 22px; height: 22px; padding: 0 5px; border-radius: var(--sm-radius); background: var(--sm-deck); border: 1px solid var(--sm-line-strong); color: var(--sm-ink); font-size: 12px; font-weight: 700; font-variant-numeric: tabular-nums; }',
      '.sm-xl7-cell.is-selected .sm-xl7-letter { background: var(--sm-accent); border-color: var(--sm-accent); color: var(--sm-accent-ink, #ffffff); }',
      '.sm-xl7-cc { font-size: 12px; color: var(--sm-muted); font-variant-numeric: tabular-nums; }',
      '.sm-xl7-hw-badge { font-size: 12px; font-weight: 600; color: var(--sm-ghost, var(--sm-accent)); background: var(--sm-deck); border: 1px solid var(--sm-line); border-radius: var(--sm-radius); padding: 1px 6px; margin-bottom: 4px; text-align: center; font-variant-numeric: tabular-nums; }',
      '.sm-xl7-hw-badge.is-synced { color: var(--sm-sync); border-color: var(--sm-sync); background: var(--sm-sync-soft); }',
      '.sm-xl7-mix-cell { align-items: center; text-align: center; padding: 8px 6px; }',
      '.sm-xl7-mix-ch { width: 100%; min-height: 44px; padding: 0 6px; border: 1px solid var(--sm-line); background: var(--sm-deck); color: var(--sm-ink); border-radius: var(--sm-radius); font-size: 12px; font-weight: 700; cursor: pointer; font-variant-numeric: tabular-nums; margin-bottom: 6px; }',
      '.sm-xl7-mix-ch.is-active { background: var(--sm-accent-soft); border-color: var(--sm-accent); }',
      '.sm-xl7-mix-svg { display: block; margin: 0 auto 4px auto; }',
      '.sm-xl7-mix-range { width: 100%; height: 28px; cursor: pointer; margin: 2px 0; }',
      '.sm-xl7-mix-val { font-size: 12px; font-weight: 700; color: var(--sm-ink); font-variant-numeric: tabular-nums; }',
      '.sm-xl7-disp-controls { display: flex; flex-wrap: wrap; align-items: center; justify-content: space-between; margin-bottom: 10px; }',
      '.sm-xl7-disp-controls > * { margin-bottom: 6px; margin-right: 6px; }',
      '.sm-xl7-disp-controls > *:last-child { margin-right: 0; }',
      '.sm-xl7-screen { flex: 1 1 auto; display: flex; flex-direction: column; justify-content: space-between; background: var(--sm-well); border: 1px solid var(--sm-line-strong); border-radius: var(--sm-radius-lg); padding: 12px; min-height: 260px; }',
      '.sm-xl7-screen-head { display: flex; align-items: center; justify-content: space-between; margin-bottom: 8px; }',
      '.sm-xl7-screen-title { font-size: 12px; font-weight: 700; text-transform: uppercase; letter-spacing: 0.05em; color: var(--sm-oled, var(--sm-accent)); }',
      '.sm-xl7-screen-meta { font-size: 12px; color: var(--sm-muted); font-variant-numeric: tabular-nums; }',
      '.sm-xl7-screen-body { flex: 1 1 auto; display: flex; align-items: center; justify-content: center; }',
      '.sm-xl7-screen-body svg { display: block; width: 100%; height: auto; max-height: 210px; }',
      '.sm-xl7-screen-stats { display: grid; grid-template-columns: repeat(4, minmax(0, 1fr)); grid-gap: 6px; margin-top: 10px; }',
      '.sm-xl7-stat { background: var(--sm-deck); border: 1px solid var(--sm-line); border-radius: var(--sm-radius); padding: 6px 8px; text-align: center; }',
      '.sm-xl7-stat-k { display: block; font-size: 12px; color: var(--sm-muted); }',
      '.sm-xl7-stat-v { display: block; font-size: 13px; font-weight: 700; color: var(--sm-ink); font-variant-numeric: tabular-nums; margin-top: 2px; }',
      '.sm-xl7-cords { width: 100%; }',
      '.sm-xl7-cord-row { display: flex; align-items: center; justify-content: space-between; padding: 7px 10px; border: 1px solid var(--sm-line); background: var(--sm-deck); border-radius: var(--sm-radius); margin-bottom: 6px; font-size: 12px; font-variant-numeric: tabular-nums; }',
      '.sm-xl7-cord-row:last-child { margin-bottom: 0; }',
      '.sm-xl7-cord-lbl { font-weight: 600; color: var(--sm-ink); margin-right: 8px; }',
      '.sm-xl7-cord-bar-wrap { display: flex; align-items: center; flex-shrink: 0; }',
      '.sm-xl7-cord-track { width: 70px; height: 6px; background: var(--sm-well); border: 1px solid var(--sm-line); border-radius: 99px; position: relative; margin-right: 8px; overflow: hidden; }',
      '.sm-xl7-cord-fill { position: absolute; top: 0; bottom: 0; background: var(--sm-mod, var(--sm-accent)); }',
      '.sm-xl7-cord-val { min-width: 36px; text-align: right; color: var(--sm-muted); font-weight: 600; }',
      '.sm-xl7-active-foot { margin-top: 10px; padding: 10px 12px; background: var(--sm-well); border: 1px solid var(--sm-line); border-radius: var(--sm-radius); display: flex; flex-wrap: wrap; align-items: center; justify-content: space-between; }',
      '.sm-xl7-active-id { display: flex; align-items: center; margin-right: 10px; margin-bottom: 4px; }',
      '.sm-xl7-active-name { font-size: 13px; font-weight: 700; color: var(--sm-ink); margin-left: 8px; }',
      '.sm-xl7-active-nums { font-size: 12px; color: var(--sm-muted); font-variant-numeric: tabular-nums; margin-bottom: 4px; }',
      '.sm-xl7-active-nums strong { color: var(--sm-ink); font-size: 13px; }',
      '.sm-xl7-pickup-hint { width: 100%; font-size: 12px; font-weight: 600; color: var(--sm-ghost, var(--sm-accent)); margin-top: 4px; }',
      '.sm-xl7-pickup-hint.is-synced { color: var(--sm-sync); }',
      '.sm-xl7-strip-panel { background: var(--sm-deck); border: 1px solid var(--sm-line); border-radius: var(--sm-radius-lg); padding: 10px 12px; }',
      '.sm-xl7-strip-grid { display: grid; grid-template-columns: repeat(16, minmax(0, 1fr)); grid-gap: 6px; margin-top: 8px; }',
      '.sm-xl7-ch-pad { min-height: 44px; min-width: 0; padding: 4px 2px; border: 1px solid var(--sm-line-strong); background: var(--sm-well); color: var(--sm-ink); border-radius: var(--sm-radius); font-size: 12px; font-weight: 700; font-family: inherit; cursor: pointer; font-variant-numeric: tabular-nums; display: flex; flex-direction: column; align-items: center; justify-content: center; }',
      '.sm-xl7-ch-pad:hover { border-color: var(--sm-accent); }',
      '.sm-xl7-ch-pad.is-active { background: var(--sm-accent); border-color: var(--sm-accent); color: var(--sm-accent-ink, #ffffff); }',
      '.sm-xl7-ch-led { width: 10px; height: 3px; border-radius: 99px; background: var(--sm-line-strong); margin-bottom: 4px; }',
      '.sm-xl7-ch-pad.is-active .sm-xl7-ch-led { background: var(--sm-accent-ink, #ffffff); }',
      '.sm-xl7-toast { font-size: 12px; font-weight: 600; color: var(--sm-ink); background: var(--sm-sync-soft); border: 1px solid var(--sm-sync); border-radius: var(--sm-radius); padding: 8px 12px; }',
      '@media (max-width: 980px) {',
      '  .sm-xl7-split { grid-template-columns: 1fr; }',
      '  .sm-xl7-strip-grid { grid-template-columns: repeat(8, minmax(0, 1fr)); }',
      '}',
      '@media (max-width: 560px) {',
      '  .sm-xl7-matrix { grid-template-columns: repeat(2, minmax(0, 1fr)); }',
      '  .sm-xl7-screen-stats { grid-template-columns: repeat(2, minmax(0, 1fr)); }',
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

  function formatModAmount(amt) {
    var n = Number(amt);
    if (isNaN(n)) { return String(amt); }
    return (n > 0 ? '+' : '') + String(n);
  }

  function createXl7Stage() {
    var containerEl = null;
    var storeRef = null;
    var lastSynthId = null;
    var knobMode = 'quick_edit';
    var displayTab = 'filter';
    var activeKnobIndex = 0;
    var editingIndex = -1;
    var mixerVolumes = DEFAULT_MIXER.slice();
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

    function getPickupHintText(synth, idx, val) {
      if (synth.hwGhostIndex === idx && synth.hwGhostValue >= 0) {
        var diff = val - synth.hwGhostValue;
        if (Math.abs(diff) <= 2) {
          return { text: 'HW ' + synth.hwGhostValue + ' pickup locked', synced: true };
        }
        var rel = diff > 0 ? ('+' + diff + ' above') : (String(diff) + ' below');
        return { text: 'HW ' + synth.hwGhostValue + ' · ' + rel + ' physical knob (gentle pickup)', synced: false };
      }
      return null;
    }

    function updateLiveReadouts(overrideIdx, overrideVal) {
      if (!containerEl || !storeRef) { return; }
      var C = SM.Components || {};
      var synth = storeRef.getSynth ? storeRef.getSynth() : null;
      if (!synth) { return; }
      var themeId = storeRef.getTheme ? storeRef.getTheme() : 'braun';

      var cutoff = getVal(storeRef, curveIdx.cutoff, overrideIdx, overrideVal);
      var reso = getVal(storeRef, curveIdx.reso, overrideIdx, overrideVal);
      var atk = getVal(storeRef, curveIdx.attack, overrideIdx, overrideVal);
      var dec = getVal(storeRef, curveIdx.decay, overrideIdx, overrideVal);
      var sus = getVal(storeRef, curveIdx.sustain, overrideIdx, overrideVal);
      var rel = getVal(storeRef, curveIdx.release, overrideIdx, overrideVal);

      var filterWrap = containerEl.querySelector('[data-sm-xl7-curve="filter"]');
      if (filterWrap && C.renderFilterCurveSvg) {
        filterWrap.innerHTML = C.renderFilterCurveSvg(cutoff, reso, themeId, false);
      }
      var envWrap = containerEl.querySelector('[data-sm-xl7-curve="env"]');
      if (envWrap && C.renderEnvSvg) {
        envWrap.innerHTML = C.renderEnvSvg(atk, dec, sus, rel, themeId, false);
      }

      var cutStat = containerEl.querySelector('[data-sm-xl7-stat="cutoff"]');
      if (cutStat) { cutStat.textContent = String(cutoff); }
      var resStat = containerEl.querySelector('[data-sm-xl7-stat="reso"]');
      if (resStat) { resStat.textContent = String(reso); }
      var atkStat = containerEl.querySelector('[data-sm-xl7-stat="attack"]');
      if (atkStat) { atkStat.textContent = String(atk); }
      var decStat = containerEl.querySelector('[data-sm-xl7-stat="decay"]');
      if (decStat) { decStat.textContent = String(dec); }
      var susStat = containerEl.querySelector('[data-sm-xl7-stat="sustain"]');
      if (susStat) { susStat.textContent = String(sus); }
      var relStat = containerEl.querySelector('[data-sm-xl7-stat="release"]');
      if (relStat) { relStat.textContent = String(rel); }

      if (knobMode === 'quick_edit' && overrideIdx !== undefined) {
        var controls = synth.controls || [];
        var pos = -1;
        for (var p = 0; p < controls.length; p++) {
          if (controls[p].index === overrideIdx) { pos = p; break; }
        }
        if (pos >= 0) { activeKnobIndex = pos; }
        var cells = containerEl.querySelectorAll('[data-sm-xl7-cell]');
        for (var i = 0; i < cells.length; i++) {
          var ci = Number(cells[i].getAttribute('data-sm-xl7-cell'));
          if (ci === activeKnobIndex) {
            cells[i].classList.add('is-selected');
          } else {
            cells[i].classList.remove('is-selected');
          }
        }
        if (synth.hwGhostIndex === overrideIdx && synth.hwGhostValue >= 0) {
          var hwBadge = containerEl.querySelector('[data-sm-xl7-hw-badge="' + overrideIdx + '"]');
          if (hwBadge) {
            var synced = Math.abs(overrideVal - synth.hwGhostValue) <= 2;
            hwBadge.textContent = synced ? 'HW ' + synth.hwGhostValue + ' Synced' : 'HW ' + synth.hwGhostValue;
            if (synced) {
              hwBadge.classList.add('is-synced');
            } else {
              hwBadge.classList.remove('is-synced');
            }
          }
        }
      }

      updateActiveFooter(synth, storeRef, overrideIdx, overrideVal);
    }

    function updateActiveFooter(synth, store, overrideIdx, overrideVal) {
      if (!containerEl) { return; }
      var controls = synth.controls || [];
      var letterEl = containerEl.querySelector('[data-sm-active-letter]');
      var nameEl = containerEl.querySelector('[data-sm-active-name]');
      var valEl = containerEl.querySelector('[data-sm-active-val]');
      var ccEl = containerEl.querySelector('[data-sm-active-cc]');
      var hintEl = containerEl.querySelector('[data-sm-active-hint]');

      if (knobMode === 'mixer_vol') {
        var ch = clamp(store.activePart || 1, 1, 16);
        var vol = mixerVolumes[ch - 1];
        if (letterEl) { letterEl.textContent = 'CH ' + pad2(ch); }
        if (nameEl) { nameEl.textContent = 'Channel ' + pad2(ch) + ' Volume'; }
        if (valEl) { valEl.textContent = String(vol); }
        if (ccEl) { ccEl.textContent = 'CC 07'; }
        if (hintEl) {
          hintEl.textContent = 'Mixer Vol preview across XL-7 channels 01–16';
          hintEl.className = 'sm-xl7-pickup-hint is-synced';
        }
        return;
      }

      var ctrl = controls[activeKnobIndex] || controls[0];
      if (!ctrl) { return; }
      var val = getVal(store, ctrl.index, overrideIdx, overrideVal);
      var letter = LETTERS[activeKnobIndex] || String(activeKnobIndex + 1);
      var label = store.getControlName ? store.getControlName(ctrl.index) : ctrl.defaultLabel;
      var cc = ctrl.cc !== undefined && ctrl.cc !== null ? ctrl.cc : null;

      if (letterEl) { letterEl.textContent = letter; }
      if (nameEl) { nameEl.textContent = label; }
      if (valEl) { valEl.textContent = String(val); }
      if (ccEl) { ccEl.textContent = cc !== null ? 'CC ' + cc : (ctrl.addr || 'SysEx'); }

      if (hintEl) {
        var pickup = getPickupHintText(synth, ctrl.index, val);
        if (pickup) {
          hintEl.style.display = 'block';
          hintEl.textContent = pickup.text;
          hintEl.className = 'sm-xl7-pickup-hint' + (pickup.synced ? ' is-synced' : '');
        } else {
          hintEl.style.display = 'none';
          hintEl.textContent = '';
        }
      }
    }

    function renderDisplayViewport(synth, store, themeId) {
      var C = SM.Components || {};
      var cutoff = getVal(store, curveIdx.cutoff);
      var reso = getVal(store, curveIdx.reso);
      var atk = getVal(store, curveIdx.attack);
      var dec = getVal(store, curveIdx.decay);
      var sus = getVal(store, curveIdx.sustain);
      var rel = getVal(store, curveIdx.release);
      var activeLayer = store.activeLayer || 'L1';
      var activePart = store.activePart || 1;
      var html = '';

      html += '<div class="sm-xl7-screen">';
      html += '<div class="sm-xl7-screen-head">';
      if (displayTab === 'filter') {
        html += '<span class="sm-xl7-screen-title">' + escHtml(synth.filterType || 'Z-Plane Filter') + '</span>';
      } else if (displayTab === 'env') {
        html += '<span class="sm-xl7-screen-title">Envelope Contour</span>';
      } else {
        html += '<span class="sm-xl7-screen-title">PatchCords Matrix</span>';
      }
      html += '<span class="sm-xl7-screen-meta">Ch ' + pad2(activePart) + ' · ' + escHtml(activeLayer) + '</span>';
      html += '</div>';

      if (displayTab === 'filter') {
        html += '<div class="sm-xl7-screen-body" data-sm-xl7-curve="filter">';
        html += C.renderFilterCurveSvg ? C.renderFilterCurveSvg(cutoff, reso, themeId, false) : '';
        html += '</div>';
        html += '<div class="sm-xl7-screen-stats">';
        html += '<div class="sm-xl7-stat"><span class="sm-xl7-stat-k">Cutoff</span><span class="sm-xl7-stat-v" data-sm-xl7-stat="cutoff">' + cutoff + '</span></div>';
        html += '<div class="sm-xl7-stat"><span class="sm-xl7-stat-k">Resonance</span><span class="sm-xl7-stat-v" data-sm-xl7-stat="reso">' + reso + '</span></div>';
        html += '<div class="sm-xl7-stat"><span class="sm-xl7-stat-k">Layer</span><span class="sm-xl7-stat-v">' + escHtml(activeLayer) + '</span></div>';
        html += '<div class="sm-xl7-stat"><span class="sm-xl7-stat-k">Part</span><span class="sm-xl7-stat-v">Ch ' + pad2(activePart) + '</span></div>';
        html += '</div>';
      } else if (displayTab === 'env') {
        html += '<div class="sm-xl7-screen-body" data-sm-xl7-curve="env">';
        html += C.renderEnvSvg ? C.renderEnvSvg(atk, dec, sus, rel, themeId, false) : '';
        html += '</div>';
        html += '<div class="sm-xl7-screen-stats">';
        html += '<div class="sm-xl7-stat"><span class="sm-xl7-stat-k">Attack</span><span class="sm-xl7-stat-v" data-sm-xl7-stat="attack">' + atk + '</span></div>';
        html += '<div class="sm-xl7-stat"><span class="sm-xl7-stat-k">Decay</span><span class="sm-xl7-stat-v" data-sm-xl7-stat="decay">' + dec + '</span></div>';
        html += '<div class="sm-xl7-stat"><span class="sm-xl7-stat-k">Sustain</span><span class="sm-xl7-stat-v" data-sm-xl7-stat="sustain">' + sus + '</span></div>';
        html += '<div class="sm-xl7-stat"><span class="sm-xl7-stat-k">Release</span><span class="sm-xl7-stat-v" data-sm-xl7-stat="release">' + rel + '</span></div>';
        html += '</div>';
      } else {
        var routes = synth.modRoutes || [];
        html += '<div class="sm-xl7-screen-body">';
        html += '<div class="sm-xl7-cords">';
        if (routes.length === 0) {
          html += '<p class="sm-xl7-subtitle">No active PatchCords in this preset.</p>';
        } else {
          for (var i = 0; i < routes.length; i++) {
            var r = routes[i];
            var amtNum = Number(r.amt);
            if (isNaN(amtNum)) { amtNum = 0; }
            var pct = Math.min(50, Math.abs(amtNum) / 2);
            var fillStyle = amtNum >= 0
              ? 'left:50%;width:' + pct + '%;'
              : 'left:' + (50 - pct) + '%;width:' + pct + '%;';
            html += '<div class="sm-xl7-cord-row">';
            html += '<span class="sm-xl7-cord-lbl">' + escHtml(r.src) + ' &rarr; ' + escHtml(r.dst) + '</span>';
            html += '<span class="sm-xl7-cord-bar-wrap">';
            html += '<span class="sm-xl7-cord-track"><span class="sm-xl7-cord-fill" style="' + fillStyle + '"></span></span>';
            html += '<span class="sm-xl7-cord-val">' + escHtml(formatModAmount(r.amt)) + '</span>';
            html += '</span>';
            html += '</div>';
          }
        }
        html += '</div>';
        html += '</div>';
      }

      html += '</div>';
      return html;
    }

    function renderKnobMatrix(synth, store, themeId) {
      var C = SM.Components || {};
      var bindings = store.getControllerBindings ? store.getControllerBindings() : {};
      var controls = synth.controls || [];
      var activePart = store.activePart || 1;
      var html = '';
      var i;

      if (knobMode === 'mixer_vol') {
        html += '<div class="sm-xl7-matrix" data-sm-host="xl7-mixer">';
        for (i = 0; i < 16; i++) {
          var ch = i + 1;
          var vol = mixerVolumes[i];
          var isAct = activePart === ch;
          html += '<div class="sm-xl7-cell sm-xl7-mix-cell' + (isAct ? ' is-selected' : '') + '" data-sm-xl7-mix-cell="' + ch + '">';
          html += '<button type="button" class="sm-xl7-mix-ch' + (isAct ? ' is-active' : '') + '" data-sm-xl7-mix-ch="' + ch + '">CH ' + pad2(ch) + '</button>';
          if (C.renderKnobSvg) {
            html += '<div class="sm-xl7-mix-svg" data-sm-xl7-mix-dial="' + ch + '">';
            html += C.renderKnobSvg(vol, { size: 52, stroke: 5, accent: C.getRoleColor ? C.getRoleColor(themeId, 'space') : null, themeId: themeId, modAmt: 0, ghostVal: -1 });
            html += '</div>';
          }
          html += '<input type="range" min="0" max="127" value="' + vol + '" class="sm-xl7-mix-range" data-sm-xl7-mix-range="' + ch + '" aria-label="Channel ' + pad2(ch) + ' volume">';
          html += '<span class="sm-xl7-mix-val" data-sm-xl7-mix-val="' + ch + '">' + vol + '</span>';
          html += '</div>';
        }
        html += '</div>';
        return html;
      }

      var isLearn = store.isLearnMode ? !!store.isLearnMode() : false;
      var learnTarget = store.getLearnTargetIndex ? store.getLearnTargetIndex() : -1;
      html += '<div class="sm-xl7-matrix" data-sm-host="xl7-knobs">';
      for (i = 0; i < 16; i++) {
        var c = controls[i];
        if (!c) { break; }
        var letter = LETTERS[i] || String(i + 1);
        var val = getVal(store, c.index);
        var isSel = activeKnobIndex === i;
        var hasGhost = synth.hwGhostIndex === c.index && synth.hwGhostValue >= 0;
        var ghostVal = hasGhost ? synth.hwGhostValue : -1;
        var isSynced = hasGhost && Math.abs(val - synth.hwGhostValue) <= 2;
        var ccText = c.cc !== undefined && c.cc !== null ? 'CC ' + c.cc : (c.addr || '');

        html += '<div class="sm-xl7-cell' + (isSel ? ' is-selected' : '') + '" data-sm-xl7-cell="' + i + '">';
        html += '<div class="sm-xl7-cell-top">';
        html += '<span class="sm-xl7-letter">' + letter + '</span>';
        html += '<span class="sm-xl7-cc">' + escHtml(ccText) + '</span>';
        html += '</div>';
        if (hasGhost) {
          html += '<div class="sm-xl7-hw-badge' + (isSynced ? ' is-synced' : '') + '" data-sm-xl7-hw-badge="' + c.index + '">' + (isSynced ? 'HW ' + synth.hwGhostValue + ' Synced' : 'HW ' + synth.hwGhostValue) + '</div>';
        }
        if (C.renderKnobCardHtml) {
          html += C.renderKnobCardHtml({
            index: c.index,
            label: store.getControlName ? store.getControlName(c.index) : c.defaultLabel,
            defaultLabel: c.defaultLabel,
            value: val,
            addr: '',
            role: c.role || 'tone',
            modAmt: c.modAmt || 0,
            ghostVal: ghostVal,
            themeId: themeId,
            size: 54,
            isEditing: editingIndex === c.index,
            boundCC: getBoundCC(bindings, c.index),
            isLearnActive: isLearn,
            isLearnTarget: isLearn && learnTarget === c.index
          });
        }
        html += '</div>';
      }
      html += '</div>';
      return html;
    }

    function bindEvents(synth, store) {
      if (!containerEl) { return; }
      var C = SM.Components || {};
      var i;

      var backBtn = containerEl.querySelector('[data-sm-xl7-back]');
      if (backBtn) {
        backBtn.addEventListener('click', function () {
          if (store.setLayout) { store.setLayout('custom_grid'); }
        });
        return;
      }

      var patchHost = containerEl.querySelector('[data-sm-host="patch-bar"]');
      if (patchHost && C.bindPatchBar) {
        C.bindPatchBar(patchHost, store, uiState, function () { render(); });
      }

      var modeBtns = containerEl.querySelectorAll('[data-sm-xl7-mode]');
      for (i = 0; i < modeBtns.length; i++) {
        modeBtns[i].addEventListener('click', function () {
          var m = this.getAttribute('data-sm-xl7-mode');
          if (m && m !== knobMode) {
            knobMode = m;
            editingIndex = -1;
            render();
          }
        });
      }

      var tabBtns = containerEl.querySelectorAll('[data-sm-xl7-tab]');
      for (i = 0; i < tabBtns.length; i++) {
        tabBtns[i].addEventListener('click', function () {
          var t = this.getAttribute('data-sm-xl7-tab');
          if (t && t !== displayTab) {
            displayTab = t;
            render();
          }
        });
      }

      var layerBtns = containerEl.querySelectorAll('[data-sm-xl7-layer]');
      for (i = 0; i < layerBtns.length; i++) {
        layerBtns[i].addEventListener('click', function () {
          var lyr = this.getAttribute('data-sm-xl7-layer');
          if (lyr && store.setLayer) { store.setLayer(lyr); }
        });
      }

      var chPads = containerEl.querySelectorAll('[data-sm-xl7-ch]');
      for (i = 0; i < chPads.length; i++) {
        chPads[i].addEventListener('click', function () {
          var ch = Number(this.getAttribute('data-sm-xl7-ch'));
          if (!isNaN(ch) && store.setPart) { store.setPart(ch); }
        });
      }

      if (knobMode === 'mixer_vol') {
        var mixChBtns = containerEl.querySelectorAll('[data-sm-xl7-mix-ch]');
        for (i = 0; i < mixChBtns.length; i++) {
          mixChBtns[i].addEventListener('click', function () {
            var ch = Number(this.getAttribute('data-sm-xl7-mix-ch'));
            if (!isNaN(ch) && store.setPart) { store.setPart(ch); }
          });
        }
        var mixRanges = containerEl.querySelectorAll('[data-sm-xl7-mix-range]');
        for (i = 0; i < mixRanges.length; i++) {
          mixRanges[i].addEventListener('input', function () {
            var ch = clamp(this.getAttribute('data-sm-xl7-mix-range'), 1, 16);
            var vol = clamp(this.value, 0, 127);
            mixerVolumes[ch - 1] = vol;
            var valEl = containerEl.querySelector('[data-sm-xl7-mix-val="' + ch + '"]');
            if (valEl) { valEl.textContent = String(vol); }
            var dialWrap = containerEl.querySelector('[data-sm-xl7-mix-dial="' + ch + '"]');
            var themeId = store.getTheme ? store.getTheme() : 'braun';
            if (dialWrap && C.renderKnobSvg) {
              dialWrap.innerHTML = C.renderKnobSvg(vol, { size: 52, stroke: 5, accent: C.getRoleColor ? C.getRoleColor(themeId, 'space') : null, themeId: themeId, modAmt: 0, ghostVal: -1 });
            }
            if ((store.activePart || 1) === ch) {
              updateActiveFooter(synth, store);
            }
          });
        }
      } else {
        var cells = containerEl.querySelectorAll('[data-sm-xl7-cell]');
        function selectCell(cellEl) {
          var ci = Number(cellEl.getAttribute('data-sm-xl7-cell'));
          if (isNaN(ci)) { return; }
          activeKnobIndex = ci;
          var all = containerEl.querySelectorAll('[data-sm-xl7-cell]');
          for (var k = 0; k < all.length; k++) {
            if (Number(all[k].getAttribute('data-sm-xl7-cell')) === ci) {
              all[k].classList.add('is-selected');
            } else {
              all[k].classList.remove('is-selected');
            }
          }
          updateActiveFooter(synth, store);
        }
        for (i = 0; i < cells.length; i++) {
          cells[i].addEventListener('mousedown', function () { selectCell(this); });
          cells[i].addEventListener('touchstart', function () { selectCell(this); }, { passive: true });
        }

        var knobHost = containerEl.querySelector('[data-sm-host="xl7-knobs"]');
        if (knobHost && C.bindKnobCards) {
          C.bindKnobCards(knobHost, store, {
            onDragValue: function (idx, val) {
              updateLiveReadouts(idx, val);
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
              if (store.setLearnTargetIndex) { store.setLearnTargetIndex(idx); }
              var controls = synth.controls || [];
              for (var p = 0; p < controls.length; p++) {
                if (controls[p].index === idx) { activeKnobIndex = p; break; }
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
    }

    function render() {
      if (!containerEl || !storeRef) { return; }
      var store = storeRef;
      var C = SM.Components || {};
      var synth = store.getSynth ? store.getSynth() : null;

      if (!synth || synth.hasHardwareMap === false) {
        var synthName = synth ? (synth.name || synth.shortName) : 'This synth';
        var fallbackHtml = '<div class="sm-xl7">';
        fallbackHtml += '<div class="sm-xl7-fallback" role="region" aria-label="Hardware Map Unavailable">';
        fallbackHtml += '<h2>No 1:1 Hardware Map for ' + escHtml(synthName) + '</h2>';
        fallbackHtml += '<p>This instrument has no dedicated front-panel knob matrix to mirror. Use the Custom Grid for named controls, curves, and 2nd-controller MIDI Learn.</p>';
        fallbackHtml += '<button type="button" class="sm-xl7-btn sm-xl7-btn-primary" data-sm-xl7-back="1">Back to Custom Grid</button>';
        fallbackHtml += '</div></div>';
        containerEl.innerHTML = fallbackHtml;
        bindEvents(synth || {}, store);
        return;
      }

      if (synth.id !== lastSynthId) {
        lastSynthId = synth.id;
        editingIndex = -1;
        activeKnobIndex = 0;
        uiState.saveOpen = false;
        uiState.saveDraftName = '';
        uiState.saveDraftTags = [];
        curveIdx = getCurveIndices(synth);
      }

      var themeId = store.getTheme ? store.getTheme() : 'braun';
      var layers = synth.layers && synth.layers.length ? synth.layers : ['L1', 'L2', 'L3', 'L4'];
      var activeLayer = store.activeLayer || 'L1';
      var activePart = store.activePart || 1;
      var ctrl = (synth.controls || [])[activeKnobIndex] || (synth.controls || [])[0] || { index: 0, defaultLabel: 'Cutoff', cc: 74 };
      var activeVal = getVal(store, ctrl.index);
      var activeLabel = store.getControlName ? store.getControlName(ctrl.index) : ctrl.defaultLabel;
      var pickup = knobMode === 'quick_edit' ? getPickupHintText(synth, ctrl.index, activeVal) : { text: 'Mixer Vol preview across XL-7 channels 01–16', synced: true };

      var html = '<div class="sm-xl7 sm-xl7-stack" data-sm-stage="xl7_hardware_map">';

      html += '<div data-sm-host="patch-bar">';
      if (C.renderPatchBarHtml) {
        html += C.renderPatchBarHtml(store, uiState);
      }
      html += '</div>';

      var toast = store.getToast ? store.getToast() : '';
      if (toast) {
        html += '<div class="sm-xl7-toast" role="status">' + escHtml(toast) + '</div>';
      }

      html += '<div class="sm-xl7-split">';

      html += '<section class="sm-xl7-panel" aria-label="XL-7 4x4 Physical Knob Matrix">';
      html += '<div class="sm-xl7-panel-head">';
      html += '<div class="sm-xl7-title-wrap">';
      html += '<span class="sm-xl7-title">XL-7 4&times;4 Knob Matrix (A&ndash;P)</span>';
      html += '<span class="sm-xl7-subtitle">' + (knobMode === 'quick_edit' ? 'Sound-engine half mirrored · sequencer stays in DAW' : 'Same 4&times;4 matrix switched to Channels 01&ndash;16 Mixer Vol') + '</span>';
      html += '</div>';
      html += '<div class="sm-xl7-seg" role="group" aria-label="Knob matrix mode">';
      html += '<button type="button" class="sm-xl7-btn' + (knobMode === 'quick_edit' ? ' is-active' : '') + '" data-sm-xl7-mode="quick_edit" aria-pressed="' + (knobMode === 'quick_edit' ? 'true' : 'false') + '">Quick Edit</button>';
      html += '<button type="button" class="sm-xl7-btn' + (knobMode === 'mixer_vol' ? ' is-active' : '') + '" data-sm-xl7-mode="mixer_vol" aria-pressed="' + (knobMode === 'mixer_vol' ? 'true' : 'false') + '">Mixer Vol</button>';
      html += '</div>';
      html += '</div>';
      html += renderKnobMatrix(synth, store, themeId);
      html += '</section>';

      html += '<section class="sm-xl7-panel" aria-label="Expanded Vector Display">';
      html += '<div class="sm-xl7-disp-controls">';
      html += '<div class="sm-xl7-seg" role="tablist" aria-label="Display view tabs">';
      html += '<button type="button" role="tab" class="sm-xl7-btn' + (displayTab === 'filter' ? ' is-active' : '') + '" data-sm-xl7-tab="filter" aria-selected="' + (displayTab === 'filter' ? 'true' : 'false') + '">Z-Plane Filter</button>';
      html += '<button type="button" role="tab" class="sm-xl7-btn' + (displayTab === 'env' ? ' is-active' : '') + '" data-sm-xl7-tab="env" aria-selected="' + (displayTab === 'env' ? 'true' : 'false') + '">Envelope</button>';
      html += '<button type="button" role="tab" class="sm-xl7-btn' + (displayTab === 'patchcords' ? ' is-active' : '') + '" data-sm-xl7-tab="patchcords" aria-selected="' + (displayTab === 'patchcords' ? 'true' : 'false') + '">PatchCords</button>';
      html += '</div>';

      html += '<div class="sm-xl7-seg" role="group" aria-label="Layer selector">';
      for (var l = 0; l < layers.length; l++) {
        var lyr = layers[l];
        html += '<button type="button" class="sm-xl7-btn' + (activeLayer === lyr ? ' is-active' : '') + '" data-sm-xl7-layer="' + escHtml(lyr) + '" aria-pressed="' + (activeLayer === lyr ? 'true' : 'false') + '">' + escHtml(lyr) + '</button>';
      }
      html += '</div>';
      html += '</div>';

      html += renderDisplayViewport(synth, store, themeId);

      html += '<div class="sm-xl7-active-foot" aria-live="polite">';
      if (knobMode === 'mixer_vol') {
        var chVol = mixerVolumes[clamp(activePart, 1, 16) - 1];
        html += '<div class="sm-xl7-active-id"><span class="sm-xl7-letter" data-sm-active-letter="1">CH ' + pad2(activePart) + '</span><span class="sm-xl7-active-name" data-sm-active-name="1">Channel ' + pad2(activePart) + ' Volume</span></div>';
        html += '<div class="sm-xl7-active-nums"><strong data-sm-active-val="1">' + chVol + '</strong> · <span data-sm-active-cc="1">CC 07</span></div>';
      } else {
        html += '<div class="sm-xl7-active-id"><span class="sm-xl7-letter" data-sm-active-letter="1">' + escHtml(LETTERS[activeKnobIndex] || 'A') + '</span><span class="sm-xl7-active-name" data-sm-active-name="1">' + escHtml(activeLabel) + '</span></div>';
        html += '<div class="sm-xl7-active-nums"><strong data-sm-active-val="1">' + activeVal + '</strong> · <span data-sm-active-cc="1">' + escHtml(ctrl.cc !== undefined && ctrl.cc !== null ? 'CC ' + ctrl.cc : (ctrl.addr || 'SysEx')) + '</span></div>';
      }
      if (pickup) {
        html += '<div class="sm-xl7-pickup-hint' + (pickup.synced ? ' is-synced' : '') + '" data-sm-active-hint="1">' + escHtml(pickup.text) + '</div>';
      } else {
        html += '<div class="sm-xl7-pickup-hint" data-sm-active-hint="1" style="display:none;"></div>';
      }
      html += '</div>';
      html += '</section>';

      html += '</div>';

      html += '<section class="sm-xl7-strip-panel" aria-label="16-Track Multi Channel Strip">';
      html += '<div class="sm-xl7-panel-head" style="margin-bottom:0;">';
      html += '<span class="sm-xl7-title">16-Track / Multi Channel Strip</span>';
      html += '<span class="sm-xl7-subtitle">Active: Ch ' + pad2(activePart) + ' · ' + escHtml(activeLayer) + '</span>';
      html += '</div>';
      html += '<div class="sm-xl7-strip-grid">';
      for (var ch = 1; ch <= 16; ch++) {
        var chActive = activePart === ch;
        html += '<button type="button" class="sm-xl7-ch-pad' + (chActive ? ' is-active' : '') + '" data-sm-xl7-ch="' + ch + '" aria-pressed="' + (chActive ? 'true' : 'false') + '" aria-label="Select channel ' + pad2(ch) + '">';
        html += '<span class="sm-xl7-ch-led" aria-hidden="true"></span>';
        html += '<span>' + pad2(ch) + '</span>';
        html += '</button>';
      }
      html += '</div>';
      html += '</section>';

      if (C.renderBroadcastBarHtml) {
        html += C.renderBroadcastBarHtml(store);
      }

      html += '</div>';

      containerEl.innerHTML = html;
      bindEvents(synth, store);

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

  SM.Stages.register('xl7_hardware_map', createXl7Stage);
})(window);
