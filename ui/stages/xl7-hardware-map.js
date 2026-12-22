(function (window) {
  'use strict';

  var SM = window.SynthMod = window.SynthMod || {};
  var Dom = SM.Dom;
  SM.Stages = SM.Stages || (function () {
    var registry = {};
    return {
      register: function (id, factory) { registry[id] = factory; },
      get: function (id) { return registry[id] || null; }
    };
  })();

  var LETTERS = ['A', 'B', 'C', 'D', 'E', 'F', 'G', 'H', 'I', 'J', 'K', 'L', 'M', 'N', 'O', 'P'];
  var DEFAULT_MIXER = [110, 96, 88, 102, 74, 80, 92, 68, 84, 76, 90, 62, 78, 86, 70, 94];

  function clampInt(val, min, max) {
    return Math.round(Dom.clamp(val, min, max));
  }

  function fmtHz(val) {
    if (Dom && typeof Dom.formatHz === 'function') {
      return Dom.formatHz(val);
    }
    return String(clampInt(val, 0, 127));
  }

  function getCurveIndices(synth) {
    return {
      cutoff: Dom.findParamIndex(synth, ['cutoff', 'flt_cutoff', 'filter_cutoff', 'vcf_cutoff', 'freq'], ['cutoff', 'vcf freq', 'flt freq', 'filter'], 0),
      reso: Dom.findParamIndex(synth, ['reso', 'resonance', 'flt_reso', 'vcf_reso', 'q'], ['resonance', 'reso', 'emphasis'], 1),
      attack: Dom.findParamIndex(synth, ['attack', 'env_attack', 'amp_attack', 'env1_atk', 'atk'], ['attack', 'atk'], 4),
      decay: Dom.findParamIndex(synth, ['decay', 'env_decay', 'amp_decay', 'env1_dec', 'dec'], ['decay', 'dec'], 5),
      sustain: Dom.findParamIndex(synth, ['sustain', 'env_sustain', 'amp_sustain', 'env1_sus', 'sus'], ['sustain', 'sus'], 6),
      release: Dom.findParamIndex(synth, ['release', 'env_release', 'amp_release', 'env1_rel', 'rel'], ['release', 'rel'], 11)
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

  function createXl7Stage() {
    var containerEl = null;
    var storeRef = null;
    var lastSynthId = null;
    var knobMode = 'quick_edit';
    var displayTab = 'filter';
    var activeKnobIndex = 0;
    var editingIndex = -1;
    var mixerVolumes = DEFAULT_MIXER.slice();
    var uiState = {
      saveOpen: false,
      saveDraftName: '',
      saveDraftTags: []
    };
    var curveIdx = { cutoff: 0, reso: 1, attack: 4, decay: 5, sustain: 6, release: 11 };

    function getVal(store, idx, overrideIdx, overrideVal) {
      if (overrideIdx !== undefined && idx === overrideIdx) {
        return clampInt(overrideVal, 0, 127);
      }
      return clampInt(store.getParamValue(idx), 0, 127);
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
      var hzStat = containerEl.querySelector('[data-sm-xl7-stat="cutoff-hz"]');
      if (hzStat) { hzStat.textContent = fmtHz(cutoff); }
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
        var ch = clampInt(store.activePart || 1, 1, 16);
        var vol = mixerVolumes[ch - 1];
        if (letterEl) { letterEl.textContent = 'CH ' + Dom.pad2(ch); }
        if (nameEl) { nameEl.textContent = 'Channel ' + Dom.pad2(ch) + ' Volume'; }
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

      html += '<div class="sm-xl7-screen" style="background:var(--sm-lcd-bg, var(--sm-well));border-color:var(--sm-lcd-border, var(--sm-line-strong));color:var(--sm-lcd-ink, var(--sm-ink));">';
      html += '<div class="sm-xl7-screen-head">';
      if (displayTab === 'filter') {
        html += '<span class="sm-xl7-screen-title" style="color:var(--sm-accent);">' + Dom.escapeHtml(synth.filterType || 'Z-Plane Filter') + '</span>';
      } else if (displayTab === 'env') {
        html += '<span class="sm-xl7-screen-title" style="color:var(--sm-accent);">Envelope Contour</span>';
      } else {
        html += '<span class="sm-xl7-screen-title" style="color:var(--sm-accent);">PatchCords Matrix</span>';
      }
      html += '<span class="sm-xl7-screen-meta" style="color:var(--sm-lcd-muted, var(--sm-muted));">Ch ' + Dom.pad2(activePart) + ' · ' + Dom.escapeHtml(activeLayer) + '</span>';
      html += '</div>';

      if (displayTab === 'filter') {
        html += '<div class="sm-xl7-screen-body" data-sm-xl7-curve="filter">';
        html += C.renderFilterCurveSvg ? C.renderFilterCurveSvg(cutoff, reso, themeId, false) : '';
        html += '</div>';
        html += '<div class="sm-xl7-screen-stats">';
        html += '<div class="sm-xl7-stat" style="background:rgba(255,255,255,0.04);border-color:var(--sm-lcd-grid, var(--sm-line));"><span class="sm-xl7-stat-k" style="color:var(--sm-lcd-muted, var(--sm-muted));">Freq</span><span class="sm-xl7-stat-v" data-sm-xl7-stat="cutoff-hz" style="color:var(--sm-lcd-ink, var(--sm-ink));">' + fmtHz(cutoff) + '</span></div>';
        html += '<div class="sm-xl7-stat" style="background:rgba(255,255,255,0.04);border-color:var(--sm-lcd-grid, var(--sm-line));"><span class="sm-xl7-stat-k" style="color:var(--sm-lcd-muted, var(--sm-muted));">Cutoff</span><span class="sm-xl7-stat-v" data-sm-xl7-stat="cutoff" style="color:var(--sm-lcd-ink, var(--sm-ink));">' + cutoff + '</span></div>';
        html += '<div class="sm-xl7-stat" style="background:rgba(255,255,255,0.04);border-color:var(--sm-lcd-grid, var(--sm-line));"><span class="sm-xl7-stat-k" style="color:var(--sm-lcd-muted, var(--sm-muted));">Reso</span><span class="sm-xl7-stat-v" data-sm-xl7-stat="reso" style="color:var(--sm-lcd-ink, var(--sm-ink));">' + reso + '</span></div>';
        html += '<div class="sm-xl7-stat" style="background:rgba(255,255,255,0.04);border-color:var(--sm-lcd-grid, var(--sm-line));"><span class="sm-xl7-stat-k" style="color:var(--sm-lcd-muted, var(--sm-muted));">Layer</span><span class="sm-xl7-stat-v" style="color:var(--sm-lcd-ink, var(--sm-ink));">' + Dom.escapeHtml(activeLayer) + '</span></div>';
        html += '</div>';
      } else if (displayTab === 'env') {
        html += '<div class="sm-xl7-screen-body" data-sm-xl7-curve="env">';
        html += C.renderEnvSvg ? C.renderEnvSvg(atk, dec, sus, rel, themeId, false) : '';
        html += '</div>';
        html += '<div class="sm-xl7-screen-stats">';
        html += '<div class="sm-xl7-stat" style="background:rgba(255,255,255,0.04);border-color:var(--sm-lcd-grid, var(--sm-line));"><span class="sm-xl7-stat-k" style="color:var(--sm-lcd-muted, var(--sm-muted));">Attack</span><span class="sm-xl7-stat-v" data-sm-xl7-stat="attack" style="color:var(--sm-lcd-ink, var(--sm-ink));">' + atk + '</span></div>';
        html += '<div class="sm-xl7-stat" style="background:rgba(255,255,255,0.04);border-color:var(--sm-lcd-grid, var(--sm-line));"><span class="sm-xl7-stat-k" style="color:var(--sm-lcd-muted, var(--sm-muted));">Decay</span><span class="sm-xl7-stat-v" data-sm-xl7-stat="decay" style="color:var(--sm-lcd-ink, var(--sm-ink));">' + dec + '</span></div>';
        html += '<div class="sm-xl7-stat" style="background:rgba(255,255,255,0.04);border-color:var(--sm-lcd-grid, var(--sm-line));"><span class="sm-xl7-stat-k" style="color:var(--sm-lcd-muted, var(--sm-muted));">Sustain</span><span class="sm-xl7-stat-v" data-sm-xl7-stat="sustain" style="color:var(--sm-lcd-ink, var(--sm-ink));">' + sus + '</span></div>';
        html += '<div class="sm-xl7-stat" style="background:rgba(255,255,255,0.04);border-color:var(--sm-lcd-grid, var(--sm-line));"><span class="sm-xl7-stat-k" style="color:var(--sm-lcd-muted, var(--sm-muted));">Release</span><span class="sm-xl7-stat-v" data-sm-xl7-stat="release" style="color:var(--sm-lcd-ink, var(--sm-ink));">' + rel + '</span></div>';
        html += '</div>';
      } else {
        html += '<div class="sm-xl7-screen-body">';
        if (C.renderModMatrixHtml) {
          html += C.renderModMatrixHtml(synth.modRoutes, { variant: 'compact', title: 'PatchCords Matrix' });
        }
        html += '</div>';
      }

      var ctrl = (synth.controls || [])[activeKnobIndex] || (synth.controls || [])[0] || { index: 0, defaultLabel: 'Cutoff', cc: 74 };
      var activeVal = getVal(store, ctrl.index);
      var activeLabel = store.getControlName ? store.getControlName(ctrl.index) : ctrl.defaultLabel;
      var pickup = knobMode === 'quick_edit' ? getPickupHintText(synth, ctrl.index, activeVal) : { text: 'Mixer Vol preview across XL-7 channels 01–16', synced: true };

      html += '<div class="sm-xl7-active-foot" aria-live="polite" style="margin-top:10px;border-top:1px solid var(--sm-lcd-grid, var(--sm-line));border-left:none;border-right:none;border-bottom:none;border-radius:0;background:transparent;padding:8px 2px 2px 2px;">';
      if (knobMode === 'mixer_vol') {
        var chVol = mixerVolumes[clampInt(activePart, 1, 16) - 1];
        html += '<div class="sm-xl7-active-id"><span class="sm-xl7-letter" data-sm-active-letter="1">CH ' + Dom.pad2(activePart) + '</span><span class="sm-xl7-active-name" data-sm-active-name="1" style="color:var(--sm-lcd-ink, var(--sm-ink));">Channel ' + Dom.pad2(activePart) + ' Volume</span></div>';
        html += '<div class="sm-xl7-active-nums" style="color:var(--sm-lcd-muted, var(--sm-muted));"><strong data-sm-active-val="1" style="color:var(--sm-lcd-ink, var(--sm-ink));">' + chVol + '</strong> · <span data-sm-active-cc="1">CC 07</span></div>';
      } else {
        html += '<div class="sm-xl7-active-id"><span class="sm-xl7-letter" data-sm-active-letter="1">' + Dom.escapeHtml(LETTERS[activeKnobIndex] || 'A') + '</span><span class="sm-xl7-active-name" data-sm-active-name="1" style="color:var(--sm-lcd-ink, var(--sm-ink));">' + Dom.escapeHtml(activeLabel) + '</span></div>';
        html += '<div class="sm-xl7-active-nums" style="color:var(--sm-lcd-muted, var(--sm-muted));"><strong data-sm-active-val="1" style="color:var(--sm-lcd-ink, var(--sm-ink));">' + activeVal + '</strong> · <span data-sm-active-cc="1">' + Dom.escapeHtml(ctrl.cc !== undefined && ctrl.cc !== null ? 'CC ' + ctrl.cc : (ctrl.addr || 'SysEx')) + '</span></div>';
      }
      if (pickup) {
        html += '<div class="sm-xl7-pickup-hint' + (pickup.synced ? ' is-synced' : '') + '" data-sm-active-hint="1">' + Dom.escapeHtml(pickup.text) + '</div>';
      } else {
        html += '<div class="sm-xl7-pickup-hint" data-sm-active-hint="1" style="display:none;"></div>';
      }
      html += '</div>';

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
          html += '<button type="button" class="sm-xl7-mix-ch' + (isAct ? ' is-active' : '') + '" data-sm-xl7-mix-ch="' + ch + '">CH ' + Dom.pad2(ch) + '</button>';
          if (C.renderKnobSvg) {
            html += '<div class="sm-xl7-mix-svg" data-sm-xl7-mix-dial="' + ch + '">';
            html += C.renderKnobSvg(vol, { size: 52, stroke: 5, accent: C.getRoleColor ? C.getRoleColor(themeId, 'space') : null, themeId: themeId, modAmt: 0, ghostVal: -1 });
            html += '</div>';
          }
          html += '<input type="range" min="0" max="127" value="' + vol + '" class="sm-xl7-mix-range" data-sm-xl7-mix-range="' + ch + '" aria-label="Channel ' + Dom.pad2(ch) + ' volume">';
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
        html += '<div class="sm-xl7-cell-top" style="display:flex;align-items:center;justify-content:space-between;width:100%;">';
        html += '<span class="sm-xl7-letter" style="flex-shrink:0;margin-right:6px;">' + letter + '</span>';
        html += '<span class="sm-xl7-cc" style="flex-shrink:0;white-space:nowrap;text-align:right;margin-left:auto;">' + Dom.escapeHtml(ccText) + '</span>';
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

      var partHost = containerEl.querySelector('[data-sm-host="part-strip"]');
      if (partHost && C.bindPartStrip) {
        C.bindPartStrip(partHost, store, function () { render(); });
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
            var ch = clampInt(this.getAttribute('data-sm-xl7-mix-range'), 1, 16);
            var vol = clampInt(this.value, 0, 127);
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
        fallbackHtml += '<h2>No 1:1 Hardware Map for ' + Dom.escapeHtml(synthName) + '</h2>';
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

      var html = '<div class="sm-xl7 sm-xl7-stack" data-sm-stage="xl7_hardware_map">';

      html += '<div data-sm-host="patch-bar">';
      if (C.renderPatchBarHtml) {
        html += C.renderPatchBarHtml(store, uiState);
      }
      html += '</div>';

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

      html += '<section class="sm-xl7-panel" aria-label="Expanded Vector OLED Display">';
      html += '<div class="sm-xl7-disp-controls">';
      html += '<div class="sm-xl7-seg" role="tablist" aria-label="Display view tabs">';
      html += '<button type="button" role="tab" class="sm-xl7-btn' + (displayTab === 'filter' ? ' is-active' : '') + '" data-sm-xl7-tab="filter" aria-selected="' + (displayTab === 'filter' ? 'true' : 'false') + '">Z-Plane Filter</button>';
      html += '<button type="button" role="tab" class="sm-xl7-btn' + (displayTab === 'env' ? ' is-active' : '') + '" data-sm-xl7-tab="env" aria-selected="' + (displayTab === 'env' ? 'true' : 'false') + '">Envelope</button>';
      html += '<button type="button" role="tab" class="sm-xl7-btn' + (displayTab === 'patchcords' ? ' is-active' : '') + '" data-sm-xl7-tab="patchcords" aria-selected="' + (displayTab === 'patchcords' ? 'true' : 'false') + '">PatchCords</button>';
      html += '</div>';

      html += '<div class="sm-xl7-seg" role="group" aria-label="Layer selector">';
      for (var l = 0; l < layers.length; l++) {
        var lyr = layers[l];
        html += '<button type="button" class="sm-xl7-btn' + (activeLayer === lyr ? ' is-active' : '') + '" data-sm-xl7-layer="' + Dom.escapeHtml(lyr) + '" aria-pressed="' + (activeLayer === lyr ? 'true' : 'false') + '">' + Dom.escapeHtml(lyr) + '</button>';
      }
      html += '</div>';
      html += '</div>';

      html += renderDisplayViewport(synth, store, themeId);
      html += '</section>';

      html += '</div>';

      html += '<div data-sm-host="part-strip">';
      if (C.renderPartStripHtml) {
        html += C.renderPartStripHtml(store, { mode: 'tracks', showLayers: false });
      }
      html += '</div>';

      if (C.renderBroadcastBarHtml) {
        html += C.renderBroadcastBarHtml(store);
      }

      html += '</div>';

      containerEl.innerHTML = html;
      bindEvents(synth, store);
    }

    return {
      mount: function (container, store) {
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
