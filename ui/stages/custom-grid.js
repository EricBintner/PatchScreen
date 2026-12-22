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

  function clampInt(val, min, max) {
    return Math.round(Dom.clamp(val, min, max));
  }

  function fmtHz(val) {
    if (Dom && typeof Dom.formatHz === 'function') {
      return Dom.formatHz(val);
    }
    return String(clampInt(val, 0, 127));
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

  function createCustomGridStage() {
    var containerEl = null;
    var storeRef = null;
    var lastSynthId = null;
    var editingIndex = -1;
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
        filterReadout.textContent = fmtHz(cutoff) + ' · Cut ' + cutoff + ' · Res ' + reso;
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

    function renderToolbar(synth, store, bindings) {
      var C = SM.Components || {};
      var complexity = store.getComplexity ? store.getComplexity() : 'simple';
      var isLearn = store.isLearnMode ? !!store.isLearnMode() : false;
      var boundCount = countBindings(bindings);
      var deckLabel = complexity === 'deep' ? 'Parameter Deck · 16 Controls' : 'Parameter Deck · 8 Macros';
      var html = '';

      html += '<div class="sm-cg-bar" data-sm-cg-toolbar="1">';
      html += '<div class="sm-cg-bar-group">';
      html += '<span class="sm-cg-label">' + deckLabel + '</span>';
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
      html += '<button type="button" class="sm-cg-btn' + (isLearn ? ' is-active' : '') + '" data-sm-learn-toggle="1" aria-pressed="' + (isLearn ? 'true' : 'false') + '">' + Dom.escapeHtml(learnLabel) + '</button>';
      html += '</div>';
      html += '</div>';

      if (isLearn && C.renderMidiLearnBannerHtml) {
        html += '<div data-sm-host="midi-learn-banner">' + C.renderMidiLearnBannerHtml(store) + '</div>';
      }

      return html;
    }

    function bindControls(synth, store) {
      if (!containerEl) { return; }
      var C = SM.Components || {};
      var i;

      var patchHost = containerEl.querySelector('[data-sm-host="patch-bar"]');
      if (patchHost && C.bindPatchBar) {
        C.bindPatchBar(patchHost, store, uiState, function () { render(); });
      }

      var partHost = containerEl.querySelector('[data-sm-host="part-strip"]');
      if (partHost && C.bindPartStrip) {
        C.bindPartStrip(partHost, store, function () { render(); });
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

      var learnHost = containerEl.querySelector('[data-sm-host="midi-learn-banner"]');
      if (learnHost && C.bindMidiLearnBanner) {
        C.bindMidiLearnBanner(learnHost, store, function () { render(); });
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

      html += '<div data-sm-host="part-strip">';
      if (C.renderPartStripHtml) {
        html += C.renderPartStripHtml(store, { mode: 'compact', showLayers: true });
      }
      html += '</div>';

      html += '<section class="sm-cg-curves" aria-label="Live Filter and Envelope Scopes">';
      html += '<div class="sm-cg-curve-card">';
      html += '<div class="sm-cg-curve-well" style="background:var(--sm-lcd-bg, var(--sm-well));border-color:var(--sm-lcd-border, var(--sm-line-strong));padding:8px 10px;">';
      html += '<div class="sm-cg-curve-head" style="margin-bottom:4px;">';
      html += '<span class="sm-cg-curve-title" style="color:var(--sm-lcd-muted, var(--sm-muted));">' + Dom.escapeHtml(synth.filterType || 'Filter Shape') + '</span>';
      html += '<span class="sm-cg-curve-readout" data-sm-readout="filter" style="color:var(--sm-lcd-ink, var(--sm-ink));">' + fmtHz(cutoff) + ' · Cut ' + cutoff + ' · Res ' + reso + '</span>';
      html += '</div>';
      html += '<div data-sm-curve="filter">';
      html += C.renderFilterCurveSvg ? C.renderFilterCurveSvg(cutoff, reso, themeId, false) : '';
      html += '</div>';
      html += '</div>';
      html += '</div>';

      html += '<div class="sm-cg-curve-card">';
      html += '<div class="sm-cg-curve-well" style="background:var(--sm-lcd-bg, var(--sm-well));border-color:var(--sm-lcd-border, var(--sm-line-strong));padding:8px 10px;">';
      html += '<div class="sm-cg-curve-head" style="margin-bottom:4px;">';
      html += '<span class="sm-cg-curve-title" style="color:var(--sm-lcd-muted, var(--sm-muted));">Envelope Contour</span>';
      html += '<span class="sm-cg-curve-readout" data-sm-readout="env" style="color:var(--sm-lcd-ink, var(--sm-ink));">A ' + atk + ' · D ' + dec + ' · S ' + sus + ' · R ' + rel + '</span>';
      html += '</div>';
      html += '<div data-sm-curve="env">';
      html += C.renderEnvSvg ? C.renderEnvSvg(atk, dec, sus, rel, themeId, false) : '';
      html += '</div>';
      html += '</div>';
      html += '</div>';
      html += '</section>';

      html += renderToolbar(synth, store, bindings);

      html += '<section class="sm-cg-grid" data-sm-host="knob-grid" aria-label="Named Control Deck">';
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
            value: clampInt(store.getParamValue(c.index), 0, 127),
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

      if (complexity === 'deep' && C.renderModMatrixHtml) {
        html += C.renderModMatrixHtml(synth.modRoutes, { variant: 'grid', title: 'Active Modulation Matrix' });
      }

      if (C.renderBroadcastBarHtml) {
        html += C.renderBroadcastBarHtml(store);
      }

      var tags = patchState.patchTags || [];
      html += '<div class="sm-cg-foot">';
      html += '<span class="sm-cg-note">' + Dom.escapeHtml(synth.note || synth.name) + '</span>';
      if (tags.length > 0) {
        html += '<div class="sm-cg-tags">';
        for (var t = 0; t < tags.length; t++) {
          html += '<span class="sm-cg-tag">' + Dom.escapeHtml(tags[t]) + '</span>';
        }
        html += '</div>';
      }
      html += '</div>';

      html += '</div>';

      containerEl.innerHTML = html;
      bindControls(synth, store);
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

  SM.Stages.register('custom_grid', createCustomGridStage);
})(window);
