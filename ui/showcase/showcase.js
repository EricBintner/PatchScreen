/* SynthMod Zero-Node Component Workbench (/showcase/)
 * Renders live isolated demos of every reusable UI primitive across all 4 themes
 * and all 3 reference synthesizers. Strict ES2017, Safari 12-safe.
 */
(function () {
  'use strict';

  var SM = (window.SynthMod = window.SynthMod || {});

  function esc(str) {
    if (SM.Dom && typeof SM.Dom.escapeHtml === 'function') {
      return SM.Dom.escapeHtml(str);
    }
    return String(str == null ? '' : str)
      .replace(/&/g, '&amp;')
      .replace(/</g, '&lt;')
      .replace(/>/g, '&gt;')
      .replace(/"/g, '&quot;')
      .replace(/'/g, '&#39;');
  }

  function boot() {
    var headerEl = document.getElementById('sm-wb-header');
    var rootEl = document.getElementById('sm-wb-root');
    if (!headerEl || !rootEl || typeof SM.createStore !== 'function') {
      return;
    }

    var store = SM.createStore();
    var patchUiState = { saveOpen: false, saveDraftName: '', saveDraftTags: [] };
    var editingKnobIndex = -1;

    /* Seed one realistic custom label and CC binding in-memory if empty? No — use non-destructive showcase preview */
    function applyTheme() {
      var theme = store.getTheme();
      if (document.documentElement.getAttribute('data-theme') !== theme) {
        document.documentElement.setAttribute('data-theme', theme);
      }
    }

    function renderHeader() {
      var synth = store.getSynth();
      var theme = store.getTheme();
      var synthIds = ['xl7', 'p2000', 'm1000'];

      var synthBtns = '';
      for (var i = 0; i < synthIds.length; i++) {
        var s = SM.SYNTHS[synthIds[i]];
        synthBtns +=
          '<button type="button" class="sm-seg-btn' + (s.id === synth.id ? ' is-active' : '') + '" ' +
          'data-wb-synth="' + esc(s.id) + '">' + esc(s.shortName) + '</button>';
      }

      var themeBtns = '';
      for (var t = 0; t < SM.THEMES.length; t++) {
        var th = SM.THEMES[t];
        themeBtns +=
          '<button type="button" class="sm-seg-btn' + (th.id === theme ? ' is-active' : '') + '" ' +
          'data-wb-theme="' + esc(th.id) + '">' + esc(th.name) + '</button>';
      }

      headerEl.innerHTML =
        '<div class="sm-header-group sm-header-left">' +
          '<span class="sm-brand"><span class="sm-brand-dot" aria-hidden="true"></span>Workbench</span>' +
          '<div class="sm-seg" role="group" aria-label="Synth">' + synthBtns + '</div>' +
        '</div>' +
        '<div class="sm-header-group sm-header-mid">' +
          '<div class="sm-seg" role="group" aria-label="Theme">' + themeBtns + '</div>' +
        '</div>' +
        '<div class="sm-header-group sm-header-right">' +
          '<a class="sm-btn sm-btn-sm" href="../shell/" style="text-decoration:none;">Open App Shell</a>' +
        '</div>';

      var sBtns = headerEl.querySelectorAll('[data-wb-synth]');
      for (var a = 0; a < sBtns.length; a++) {
        sBtns[a].addEventListener('click', function () {
          editingKnobIndex = -1;
          store.selectSynth(this.getAttribute('data-wb-synth'));
        });
      }
      var tBtns = headerEl.querySelectorAll('[data-wb-theme]');
      for (var b = 0; b < tBtns.length; b++) {
        tBtns[b].addEventListener('click', function () {
          store.setTheme(this.getAttribute('data-wb-theme'));
        });
      }
    }

    function updateCurvesLive() {
      var synth = store.getSynth();
      var theme = store.getTheme();
      var fEl = rootEl.querySelector('[data-wb-filter-svg]');
      var eEl = rootEl.querySelector('[data-wb-env-svg]');
      var fRead = rootEl.querySelector('[data-wb-filter-read]');
      var eRead = rootEl.querySelector('[data-wb-env-read]');
      var cut = store.getParamValue(0);
      var res = store.getParamValue(1);
      var atk = store.getParamValue(2);
      var dec = store.getParamValue(3);
      var sus = store.getParamValue(4);
      var rel = store.getParamValue(5);
      if (fEl && SM.Components.renderFilterCurveSvg) {
        fEl.innerHTML = SM.Components.renderFilterCurveSvg(cut, res, theme, false);
      }
      if (eEl && SM.Components.renderEnvSvg) {
        eEl.innerHTML = SM.Components.renderEnvSvg(atk, dec, sus, rel, theme, false);
      }
      if (fRead) {
        var hz = (SM.Dom && SM.Dom.formatHz) ? SM.Dom.formatHz(cut) : String(cut);
        fRead.textContent = hz + ' · Q ' + res;
      }
      if (eRead) {
        eRead.textContent = 'A ' + atk + ' · D ' + dec + ' · S ' + sus + ' · R ' + rel;
      }
      void synth;
    }

    function renderShowcase() {
      var C = SM.Components || {};
      var synth = store.getSynth();
      var theme = store.getTheme();
      var bindings = store.getControllerBindings();

      /* 1. PatchBar */
      var patchBarHtml = C.renderPatchBarHtml ? C.renderPatchBarHtml(store, patchUiState) : '';

      /* 2. Knob variants */
      var knobSpecs = [
        { idx: 0, title: 'Default / HW Ghost', ghostVal: 64, modAmt: 0, cc: bindings[0], learn: false, target: false, renamed: false },
        { idx: 1, title: 'Renamed', ghostVal: -1, modAmt: 0, cc: bindings[1], learn: false, target: false, renamed: true },
        { idx: 6, title: 'Mod Arc', ghostVal: -1, modAmt: 42, cc: bindings[6], learn: false, target: false, renamed: false },
        { idx: 8, title: 'Bound CC 16', ghostVal: -1, modAmt: 18, cc: bindings[8] != null ? bindings[8] : 16, learn: false, target: false, renamed: false },
        { idx: 9, title: 'MIDI-Learn Active', ghostVal: -1, modAmt: 0, cc: bindings[9], learn: true, target: false, renamed: false },
        { idx: 10, title: 'MIDI-Learn Target', ghostVal: -1, modAmt: 0, cc: bindings[10], learn: true, target: true, renamed: false }
      ];
      var knobsHtml = '';
      if (C.renderKnobCardHtml) {
        for (var i = 0; i < knobSpecs.length; i++) {
          var ks = knobSpecs[i];
          var ctrl = synth.controls[ks.idx] || synth.controls[0];
          var lbl = ks.renamed && store.getControlName(ks.idx) === ctrl.defaultLabel
            ? 'Acid Bite'
            : store.getControlName(ks.idx);
          knobsHtml +=
            '<div style="display:flex;flex-direction:column;">' +
              '<span class="sm-wb-sub" style="margin-bottom:4px;font-weight:600;">' + esc(ks.title) + '</span>' +
              C.renderKnobCardHtml({
                index: ks.idx,
                label: lbl,
                defaultLabel: ctrl.defaultLabel,
                value: store.getParamValue(ks.idx),
                addr: ctrl.addr,
                role: ctrl.role,
                modAmt: ks.modAmt || ctrl.modAmt,
                ghostVal: ks.ghostVal,
                themeId: theme,
                size: 64,
                isEditing: editingKnobIndex === ks.idx,
                boundCC: ks.cc != null ? ks.cc : null,
                isLearnActive: ks.learn,
                isLearnTarget: ks.target
              }) +
            '</div>';
        }
      }

      /* 3. Curves */
      var cut = store.getParamValue(0);
      var res = store.getParamValue(1);
      var atk = store.getParamValue(2);
      var dec = store.getParamValue(3);
      var sus = store.getParamValue(4);
      var rel = store.getParamValue(5);
      var filterSvg = C.renderFilterCurveSvg ? C.renderFilterCurveSvg(cut, res, theme, false) : '';
      var envSvg = C.renderEnvSvg ? C.renderEnvSvg(atk, dec, sus, rel, theme, false) : '';
      var hzText = (SM.Dom && SM.Dom.formatHz) ? SM.Dom.formatHz(cut) : String(cut);

      /* 4. PartStrip variants */
      var partCompactHtml = C.renderPartStripHtml
        ? C.renderPartStripHtml(store, { mode: 'compact', showLayers: true })
        : '<div class="sm-wb-sub">part-strip.js not loaded</div>';
      var partTracksHtml = C.renderPartStripHtml
        ? C.renderPartStripHtml(store, { mode: 'tracks', showLayers: false })
        : '';

      /* 5. ModMatrix variants */
      var modGridHtml = C.renderModMatrixHtml
        ? C.renderModMatrixHtml(synth.modRoutes, { variant: 'grid', title: 'Modulation Matrix (Grid)' })
        : '';
      var modCompactHtml = C.renderModMatrixHtml
        ? C.renderModMatrixHtml(synth.modRoutes, { variant: 'compact', title: 'PatchCords (Compact)' })
        : '';

      /* 6. BroadcastBar */
      var broadcastHtml = C.renderBroadcastBarHtml ? C.renderBroadcastBarHtml(store) : '';

      /* 7. MIDI-Learn banner & controller table */
      var learnBannerHtml = C.renderMidiLearnBannerHtml ? C.renderMidiLearnBannerHtml(store) : '';
      var ctrlTableHtml = C.renderControllerTableHtml ? C.renderControllerTableHtml(store) : '';

      rootEl.innerHTML =
        '<section class="sm-wb-section">' +
          '<div class="sm-wb-head"><h2 class="sm-wb-title">1. Patch Safety Bar</h2><span class="sm-wb-sub">Undo · A/B · Mutate ±15% · Save/Copy with mood tags</span></div>' +
          patchBarHtml +
        '</section>' +

        '<section class="sm-wb-section">' +
          '<div class="sm-wb-head"><h2 class="sm-wb-title">2. Knob Variants</h2><span class="sm-wb-sub">Drag vertically · Shift/slide for fine · click label to rename</span></div>' +
          '<div class="sm-wb-knob-row">' + knobsHtml + '</div>' +
        '</section>' +

        '<section class="sm-wb-section">' +
          '<div class="sm-wb-head"><h2 class="sm-wb-title">3. Filter &amp; Envelope Curves</h2><span class="sm-wb-sub">Live SVG redraw linked to Cutoff, Resonance &amp; ADSR</span></div>' +
          '<div class="sm-curves-row">' +
            '<div class="sm-curve-card">' +
              '<div class="sm-curve-head"><span class="sm-curve-title">' + esc(synth.filterType) + '</span><span class="sm-curve-readout" data-wb-filter-read>' + esc(hzText) + ' · Q ' + res + '</span></div>' +
              '<div class="sm-curve-well" data-wb-filter-svg>' + filterSvg + '</div>' +
            '</div>' +
            '<div class="sm-curve-card">' +
              '<div class="sm-curve-head"><span class="sm-curve-title">Envelope Contour</span><span class="sm-curve-readout" data-wb-env-read>A ' + atk + ' · D ' + dec + ' · S ' + sus + ' · R ' + rel + '</span></div>' +
              '<div class="sm-curve-well" data-wb-env-svg>' + envSvg + '</div>' +
            '</div>' +
          '</div>' +
        '</section>' +

        '<section class="sm-wb-section">' +
          '<div class="sm-wb-head"><h2 class="sm-wb-title">4. Part Strip (Compact &amp; 16-Track / 1-Way)</h2><span class="sm-wb-sub">Switch to Matrix-1000 to see 1-way auto-collapse</span></div>' +
          '<div class="sm-wb-stack">' +
            '<div data-wb-ps-compact>' + partCompactHtml + '</div>' +
            '<div data-wb-ps-tracks>' + partTracksHtml + '</div>' +
          '</div>' +
        '</section>' +

        '<section class="sm-wb-section">' +
          '<div class="sm-wb-head"><h2 class="sm-wb-title">5. Modulation Matrix (Grid &amp; Compact)</h2><span class="sm-wb-sub">Active routes for ' + esc(synth.shortName) + '</span></div>' +
          '<div class="sm-wb-stack">' + modGridHtml + modCompactHtml + '</div>' +
        '</section>' +

        '<section class="sm-wb-section">' +
          '<div class="sm-wb-head"><h2 class="sm-wb-title">6. Live Name Broadcast Bar</h2><button type="button" class="sm-btn sm-btn-sm" data-wb-demo-rename="1">Simulate Rename Broadcast</button></div>' +
          broadcastHtml +
        '</section>' +

        '<section class="sm-wb-section">' +
          '<div class="sm-wb-head"><h2 class="sm-wb-title">7. MIDI-Learn Banner &amp; Controller Table</h2><button type="button" class="sm-btn sm-btn-sm" data-wb-toggle-learn="1">' + (store.isLearnMode() ? 'Exit Learn Mode' : 'Preview Learn Mode') + '</button></div>' +
          '<div class="sm-wb-stack">' +
            learnBannerHtml +
            ctrlTableHtml +
          '</div>' +
        '</section>';

      bindShowcase();
    }

    function bindShowcase() {
      var C = SM.Components || {};
      if (C.bindPatchBar) {
        C.bindPatchBar(rootEl, store, patchUiState, renderShowcase);
      }
      if (C.bindKnobCards) {
        C.bindKnobCards(rootEl, store, {
          onDragValue: function () {
            updateCurvesLive();
          },
          onRequestRename: function (index) {
            editingKnobIndex = index;
            renderShowcase();
            var inp = rootEl.querySelector('[data-sm-rename-input="' + index + '"]');
            if (inp) {
              inp.focus();
              inp.select();
            }
          },
          onCommitRename: function (index, name) {
            editingKnobIndex = -1;
            store.renameControl(index, name);
          },
          onCancelRename: function () {
            editingKnobIndex = -1;
            renderShowcase();
          },
          onSelectLearnTarget: function (index) {
            store.setLearnTargetIndex(index);
          }
        });
      }
      if (C.bindPartStrip) {
        var psC = rootEl.querySelector('[data-wb-ps-compact]');
        var psT = rootEl.querySelector('[data-wb-ps-tracks]');
        if (psC) C.bindPartStrip(psC, store, renderShowcase);
        if (psT) C.bindPartStrip(psT, store, renderShowcase);
      }
      if (C.bindMidiLearnBanner) {
        C.bindMidiLearnBanner(rootEl, store, renderShowcase);
      }
      if (C.bindControllerTable) {
        C.bindControllerTable(rootEl, store, renderShowcase);
      }

      var demoBtn = rootEl.querySelector('[data-wb-demo-rename]');
      if (demoBtn) {
        demoBtn.addEventListener('click', function () {
          var next = store.getControlName(0) === 'Warmth' ? 'Acid Bite' : 'Warmth';
          store.renameControl(0, next);
        });
      }

      var learnBtn = rootEl.querySelector('[data-wb-toggle-learn]');
      if (learnBtn) {
        learnBtn.addEventListener('click', function () {
          var next = !store.isLearnMode();
          store.setLearnMode(next);
          if (next) store.setLearnTargetIndex(0);
        });
      }
    }

    function syncAll() {
      applyTheme();
      renderHeader();
      renderShowcase();
    }

    store.subscribe(syncAll);
    syncAll();
    SM._workbenchStore = store;
  }

  if (document.readyState === 'loading') {
    document.addEventListener('DOMContentLoaded', boot);
  } else {
    boot();
  }
})();
