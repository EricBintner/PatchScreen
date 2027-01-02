(function (window) {
  'use strict';

  var SM = window.PatchScreen = window.PatchScreen || {};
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
      release: Dom.findParamIndex(synth, ['release', 'env_release', 'amp_release', 'env1_rel', 'rel'], ['release', 'rel'], 11),
      op4: Dom.findParamIndex(synth, ['op4_level'], ['op4'], 0),
      feedback: Dom.findParamIndex(synth, ['feedback'], ['feedback', 'fb'], 1),
      op2: Dom.findParamIndex(synth, ['op2_level'], ['op2'], 11),
      op3: Dom.findParamIndex(synth, ['op3_level'], ['op3'], 12)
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

  function getFmPalette(themeId) {
    var t = String(themeId || '').toLowerCase();
    if (t === 'metal' || t === 'braun') {
      return {
        bg: '#0C0F13',
        grid: '#1C2128',
        muted: '#96A0AD',
        ink: '#EEF2F6',
        bar: '#D94E28',
        mod: '#4E9AF1',
        fb: '#E0A458'
      };
    }
    if (t === 'vector') {
      return {
        bg: '#020703',
        grid: '#0E2414',
        muted: '#48A866',
        ink: '#76FF9D',
        bar: '#4DFF88',
        mod: '#3BE0A0',
        fb: '#A6FF7A'
      };
    }
    return {
      bg: '#0A1215',
      grid: '#19262B',
      muted: '#97A4AA',
      ink: '#FAF8F5',
      bar: '#EAB308',
      mod: '#4EA8DE',
      fb: '#F28B3C'
    };
  }

  function renderFmModPreviewSvg(op4, feedback, op2, op3, themeId) {
    var pal = getFmPalette(themeId);
    var w = 320;
    var h = 92;
    var padX = 24;
    var topY = 12;
    var baseY = 70;
    var plotH = baseY - topY;
    var bars = [
      { label: 'OP2', val: clampInt(op2, 0, 127), color: pal.mod },
      { label: 'OP3', val: clampInt(op3, 0, 127), color: pal.mod },
      { label: 'OP4', val: clampInt(op4, 0, 127), color: pal.bar },
      { label: 'FB', val: clampInt(feedback, 0, 127), color: pal.fb }
    ];
    var step = (w - padX * 2) / bars.length;
    var barW = 34;
    var i;
    var parts = [
      '<svg viewBox="0 0 ' + w + ' ' + h + '" width="' + w + '" height="' + h + '" role="img" aria-label="4-Op FM modulation and feedback levels" preserveAspectRatio="xMidYMid meet">',
      '<rect x="0" y="0" width="' + w + '" height="' + h + '" rx="4" fill="' + pal.bg + '" />',
      '<line x1="' + padX + '" y1="' + topY + '" x2="' + (w - padX) + '" y2="' + topY + '" stroke="' + pal.grid + '" stroke-width="1" />',
      '<line x1="' + padX + '" y1="' + Math.round(topY + plotH * 0.5) + '" x2="' + (w - padX) + '" y2="' + Math.round(topY + plotH * 0.5) + '" stroke="' + pal.grid + '" stroke-width="1" stroke-dasharray="3,3" />',
      '<line x1="' + padX + '" y1="' + baseY + '" x2="' + (w - padX) + '" y2="' + baseY + '" stroke="' + pal.grid + '" stroke-width="1.5" />'
    ];

    for (i = 0; i < bars.length; i++) {
      var b = bars[i];
      var pct = b.val / 127;
      var bh = Math.max(3, Math.round(pct * plotH));
      var bx = Math.round(padX + step * i + (step - barW) / 2);
      var by = baseY - bh;
      var cx = Math.round(bx + barW / 2);
      parts.push('<rect x="' + bx + '" y="' + topY + '" width="' + barW + '" height="' + plotH + '" rx="2" fill="' + pal.grid + '" fill-opacity="0.35" />');
      parts.push('<rect x="' + bx + '" y="' + by + '" width="' + barW + '" height="' + bh + '" rx="2" fill="' + b.color + '" fill-opacity="0.82" />');
      parts.push('<line x1="' + bx + '" y1="' + by + '" x2="' + (bx + barW) + '" y2="' + by + '" stroke="' + pal.ink + '" stroke-width="1.5" stroke-opacity="0.85" />');
      parts.push('<text x="' + cx + '" y="' + (h - 6) + '" fill="' + pal.muted + '" font-size="10" font-weight="600" text-anchor="middle" font-family="ui-monospace, Menlo, monospace">' + b.label + '</text>');
    }

    parts.push('</svg>');
    return parts.join('');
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
    var curveIdx = {
      cutoff: 0,
      reso: 1,
      attack: 4,
      decay: 5,
      sustain: 6,
      release: 11,
      op4: 0,
      feedback: 1,
      op2: 11,
      op3: 12
    };

    function getVal(store, idx, overrideIdx, overrideVal) {
      if (overrideIdx !== undefined && idx === overrideIdx) {
        return clampInt(overrideVal, 0, 127);
      }
      return clampInt(store.getParamValue(idx), 0, 127);
    }

    function updateCurvesLive(overrideIdx, overrideVal) {
      if (!containerEl || !storeRef) { return; }
      var C = SM.Components || {};
      var synth = storeRef.getSynth ? storeRef.getSynth() : null;
      var hasFilter = !synth || synth.hasFilter !== false;
      var themeId = storeRef.getTheme ? storeRef.getTheme() : 'hardware';

      if (hasFilter) {
        var cutoff = getVal(storeRef, curveIdx.cutoff, overrideIdx, overrideVal);
        var reso = getVal(storeRef, curveIdx.reso, overrideIdx, overrideVal);
        var filterWrap = containerEl.querySelector('[data-sm-curve="filter"]');
        if (filterWrap && C.renderFilterCurveSvg) {
          filterWrap.innerHTML = C.renderFilterCurveSvg(cutoff, reso, themeId, false);
        }
        var filterReadout = containerEl.querySelector('[data-sm-readout="filter"]');
        if (filterReadout) {
          filterReadout.textContent = fmtHz(cutoff);
        }
      } else {
        var op4 = getVal(storeRef, curveIdx.op4, overrideIdx, overrideVal);
        var fb = getVal(storeRef, curveIdx.feedback, overrideIdx, overrideVal);
        var op2 = getVal(storeRef, curveIdx.op2, overrideIdx, overrideVal);
        var op3 = getVal(storeRef, curveIdx.op3, overrideIdx, overrideVal);
        var fmWrap = containerEl.querySelector('[data-sm-curve="fm"]');
        if (fmWrap) {
          fmWrap.innerHTML = renderFmModPreviewSvg(op4, fb, op2, op3, themeId);
        }
      }

      var atk = getVal(storeRef, curveIdx.attack, overrideIdx, overrideVal);
      var dec = getVal(storeRef, curveIdx.decay, overrideIdx, overrideVal);
      var sus = getVal(storeRef, curveIdx.sustain, overrideIdx, overrideVal);
      var rel = getVal(storeRef, curveIdx.release, overrideIdx, overrideVal);

      var envWrap = containerEl.querySelector('[data-sm-curve="env"]');
      if (envWrap && C.renderEnvSvg) {
        envWrap.innerHTML = C.renderEnvSvg(atk, dec, sus, rel, themeId, false);
      }
    }

    function renderDeckControlsHtml(store) {
      var complexity = store.getComplexity ? store.getComplexity() : 'simple';
      var isLearn = store.isLearnMode ? !!store.isLearnMode() : false;
      var html = '';

      html += '<div class="sm-seg" role="group" aria-label="Controls shown">';
      html += '<button type="button" class="sm-seg-btn' + (complexity !== 'deep' ? ' is-active' : '') + '" data-sm-complexity="simple" aria-pressed="' + (complexity !== 'deep' ? 'true' : 'false') + '">Essential (8)</button>';
      html += '<button type="button" class="sm-seg-btn' + (complexity === 'deep' ? ' is-active' : '') + '" data-sm-complexity="deep" aria-pressed="' + (complexity === 'deep' ? 'true' : 'false') + '">All (16)</button>';
      html += '</div>';
      html += '<button type="button" class="sm-key' + (isLearn ? ' is-active' : '') + '" data-sm-learn-toggle="1" aria-pressed="' + (isLearn ? 'true' : 'false') + '"><span class="sm-key-led" aria-hidden="true"></span>MIDI Learn</button>';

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

    function cleanupChildListeners() {
      if (!containerEl) return;
      var prevGrid = containerEl.querySelector('[data-sm-host="knob-grid"]');
      if (prevGrid && typeof prevGrid._smKnobCleanup === 'function') {
        prevGrid._smKnobCleanup();
      }
    }

    function render() {
      if (!containerEl || !storeRef) { return; }
      var store = storeRef;
      var C = SM.Components || {};
      var synth = store.getSynth ? store.getSynth() : null;
      if (!synth) {
        cleanupChildListeners();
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

      var themeId = store.getTheme ? store.getTheme() : 'hardware';
      var complexity = store.getComplexity ? store.getComplexity() : 'simple';
      var isLearn = store.isLearnMode ? !!store.isLearnMode() : false;
      var learnTarget = store.getLearnTargetIndex ? store.getLearnTargetIndex() : -1;
      var bindings = store.getControllerBindings ? store.getControllerBindings() : {};
      var controls = (complexity === 'deep' && typeof store.getEffectiveControls === 'function')
        ? store.getEffectiveControls(synth.id, { includeExtra: true })
        : (synth.controls || []);
      var visibleCount = complexity === 'deep' ? controls.length : Math.min(8, controls.length);
      var hasFilter = synth.hasFilter !== false;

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
        html += C.renderPartStripHtml(store, {
          mode: 'compact',
          showLayers: true,
          rightHtml: renderDeckControlsHtml(store)
        });
      }
      html += '</div>';

      if (isLearn && C.renderMidiLearnBannerHtml) {
        html += '<div data-sm-host="midi-learn-banner">' + C.renderMidiLearnBannerHtml(store) + '</div>';
      }

      html += '<section class="sm-cg-curves" aria-label="' + (hasFilter ? 'Filter and Envelope Preview' : 'FM Modulation and Envelope Preview') + '">';
      html += '<div class="sm-cg-curve-card">';
      html += '<div class="sm-cg-curve-well" style="background:var(--sm-lcd-bg, var(--sm-well));border-color:var(--sm-lcd-border, var(--sm-line-strong));padding:8px 10px;">';
      if (hasFilter) {
        var cutoff = getVal(store, curveIdx.cutoff);
        var reso = getVal(store, curveIdx.reso);
        html += '<div class="sm-cg-curve-head" style="margin-bottom:4px;">';
        html += '<span class="sm-cg-curve-title" style="color:var(--sm-lcd-muted, var(--sm-muted));">' + Dom.escapeHtml(synth.filterType || 'Filter Shape') + '</span>';
        html += '<span class="sm-cg-curve-readout" data-sm-readout="filter" style="color:var(--sm-lcd-ink, var(--sm-ink));">' + fmtHz(cutoff) + '</span>';
        html += '</div>';
        html += '<div data-sm-curve="filter">';
        html += C.renderFilterCurveSvg ? C.renderFilterCurveSvg(cutoff, reso, themeId, false) : '';
        html += '</div>';
      } else {
        var op4 = getVal(store, curveIdx.op4);
        var fb = getVal(store, curveIdx.feedback);
        var op2 = getVal(store, curveIdx.op2);
        var op3 = getVal(store, curveIdx.op3);
        html += '<div class="sm-cg-curve-head" style="margin-bottom:4px;">';
        html += '<span class="sm-cg-curve-title" style="color:var(--sm-lcd-muted, var(--sm-muted));">4-Op FM Mod &amp; Feedback</span>';
        html += '</div>';
        html += '<div data-sm-curve="fm">';
        html += renderFmModPreviewSvg(op4, fb, op2, op3, themeId);
        html += '</div>';
      }
      html += '</div>';
      html += '</div>';

      html += '<div class="sm-cg-curve-card">';
      html += '<div class="sm-cg-curve-well" style="background:var(--sm-lcd-bg, var(--sm-well));border-color:var(--sm-lcd-border, var(--sm-line-strong));padding:8px 10px;">';
      html += '<div class="sm-cg-curve-head" style="margin-bottom:4px;">';
      html += '<span class="sm-cg-curve-title" style="color:var(--sm-lcd-muted, var(--sm-muted));">Envelope Contour</span>';
      html += '</div>';
      html += '<div data-sm-curve="env">';
      html += C.renderEnvSvg ? C.renderEnvSvg(atk, dec, sus, rel, themeId, false) : '';
      html += '</div>';
      html += '</div>';
      html += '</div>';
      html += '</section>';

      html += '<section class="sm-cg-grid" data-sm-host="knob-grid" aria-label="Synth Controls">';
      for (var i = 0; i < visibleCount; i++) {
        var c = controls[i];
        var pSpec = (typeof store.getParamSpec === 'function') ? store.getParamSpec(c.index) : null;
        var cMin = (pSpec && typeof pSpec.min === 'number') ? pSpec.min : (typeof c.min === 'number' ? c.min : 0);
        var cMax = (pSpec && typeof pSpec.max === 'number') ? pSpec.max : (typeof c.max === 'number' ? c.max : 127);
        var cUnit = c.unit || (pSpec && pSpec.unit) || '';
        var cMode = cMin < 0 ? 'bipolar' : 'unipolar';
        var ghostVal = null;
        if (typeof store.getGhostValue === 'function') {
          ghostVal = store.getGhostValue(c.index);
        } else if (synth.hwGhostIndex === c.index && synth.hwGhostValue >= 0) {
          ghostVal = synth.hwGhostValue;
        }
        if (C.renderKnobCardHtml) {
          html += C.renderKnobCardHtml({
            index: c.index,
            label: store.getControlName ? store.getControlName(c.index) : c.defaultLabel,
            defaultLabel: c.defaultLabel,
            value: clampInt(store.getParamValue(c.index), cMin, cMax),
            min: cMin,
            max: cMax,
            mode: cMode,
            unit: cUnit,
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
        html += C.renderModMatrixHtml(synth.modRoutes, { variant: 'grid', title: 'Mod Matrix' });
      }

      if (C.renderBroadcastBarHtml) {
        html += C.renderBroadcastBarHtml(store);
      }

      html += '</div>';

      cleanupChildListeners();
      containerEl.innerHTML = html;
      bindControls(synth, store);
    }

    function updateLive(store) {
      storeRef = store;
      if (!containerEl || !storeRef) return;
      var C = SM.Components || {};
      var cards = containerEl.querySelectorAll('[data-sm-knob-card]');
      for (var i = 0; i < cards.length; i++) {
        var card = cards[i];
        if (card.classList && card.classList.contains('is-dragging')) continue;
        var idx = parseInt(card.getAttribute('data-sm-knob-card'), 10);
        if (!isNaN(idx) && C.updateKnobCardLive) {
          C.updateKnobCardLive(card, idx, store.getParamValue(idx));
        }
      }
      updateCurvesLive();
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
        if (typeof store.hasActiveGesture === 'function' && store.hasActiveGesture()) {
          updateLive(store);
          return;
        }
        render();
      },
      updateLive: updateLive,
      unmount: function () {
        cleanupChildListeners();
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
