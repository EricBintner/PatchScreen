/* PatchScreen Zero-Node Hardware Control Design System & Panel Sandbox (/showcase/)
 * View 1: Control Catalog — live interactive gallery of every primitive across all 3 skins.
 * View 2: Panel Sandbox — paste/drop custom YAML or JSON faceplate blueprints, validate,
 *         and preview interactively at Desktop / iPad / Compact widths.
 * Strict ES2017, zero modules, zero Node, Safari 12-safe.
 */
(function () {
  'use strict';

  var SM = (window.PatchScreen = window.PatchScreen || {});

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

  function getSynthList() {
    var preferred = ['xl7', 'ms2000', 'dx7', 'virus', 'nord_lead_2x', 'waldorf_q', 'sub37', 'p2000', 'm1000'];
    var out = [];
    var seen = {};
    var i;
    for (i = 0; i < preferred.length; i++) {
      if (SM.SYNTHS && SM.SYNTHS[preferred[i]]) {
        out.push(preferred[i]);
        seen[preferred[i]] = true;
      }
    }
    var allKeys = Object.keys(SM.SYNTHS || {});
    for (i = 0; i < allKeys.length; i++) {
      if (!seen[allKeys[i]] && SM.SYNTHS[allKeys[i]]) {
        out.push(allKeys[i]);
        seen[allKeys[i]] = true;
      }
    }
    return out;
  }

  function makeFallbackSampleBlueprint() {
    return JSON.stringify({
      schema: 'patchscreen.panel/v1',
      id: 'sandbox.demo.panel',
      profile_id: 'emu.xl7_command_station',
      name: 'Sandbox Demo Faceplate',
      description: 'Edit this JSON or paste YAML to test layout & validation live.',
      author: 'PatchScreen Sandbox',
      verification: { panel_fidelity: 'ai_draft' },
      chassis: { columns: 12, default_skin: 'hardware', show_part_strip: false },
      sections: [
        {
          id: 'filter_sec',
          title: 'FILTER',
          type: 'section',
          colSpan: 6,
          grid: { cols: 2, rows: 1 },
          accent: 'tone',
          controls: [
            { type: 'knob', style: 'pointer', param: 'cutoff', label: 'Cutoff', role: 'tone', col: 1, row: 1 },
            { type: 'knob', style: 'pointer', param: 'resonance', label: 'Resonance', role: 'tone', col: 2, row: 1 }
          ]
        },
        {
          id: 'disp_sec',
          title: 'DISPLAY',
          type: 'section',
          colSpan: 6,
          grid: { cols: 1, rows: 1 },
          accent: 'neutral',
          controls: [
            {
              type: 'display',
              style: 'curve_filter',
              label: 'Filter Curve',
              col: 1,
              row: 1,
              params: { cutoff: 'cutoff', resonance: 'resonance' }
            }
          ]
        }
      ]
    }, null, 2);
  }

  function getPanelBlueprintChoices() {
    var choices = [];
    var seen = {};
    function pushChoice(key, panelObj, synthId, labelOverride) {
      if (!panelObj || typeof panelObj !== 'object') return;
      var uniq = String(panelObj.id || key);
      if (seen[uniq]) return;
      seen[uniq] = true;
      choices.push({
        key: key,
        panelId: uniq,
        synthId: synthId || key,
        label: labelOverride || panelObj.name || uniq,
        panel: panelObj
      });
    }
    var preferredKeys = [
      'xl7', 'xl7_twister_companion', 'p2000', 'ms2000',
      'dx7', 'virus', 'nord_lead_2x', 'waldorf_q', 'sub37'
    ];
    var i;
    for (i = 0; i < preferredKeys.length; i++) {
      var pk = preferredKeys[i];
      if (SM.PANELS && SM.PANELS[pk]) {
        pushChoice(pk, SM.PANELS[pk], pk === 'xl7_twister_companion' ? 'xl7' : pk);
      }
    }
    if (SM.PANEL_CATALOG && typeof SM.PANEL_CATALOG === 'object') {
      var catKeys = Object.keys(SM.PANEL_CATALOG);
      for (i = 0; i < catKeys.length; i++) {
        var arr = SM.PANEL_CATALOG[catKeys[i]];
        if (!Array.isArray(arr)) continue;
        for (var j = 0; j < arr.length; j++) {
          if (arr[j]) pushChoice(arr[j].id || catKeys[i], arr[j], catKeys[i]);
        }
      }
    }
    if (SM.PANELS && typeof SM.PANELS === 'object') {
      var panKeys = Object.keys(SM.PANELS);
      for (i = 0; i < panKeys.length; i++) {
        var k = panKeys[i];
        var matchedS = matchSynthForPanel(SM.PANELS[k], null);
        pushChoice(k, SM.PANELS[k], (matchedS && matchedS.id) || k);
      }
    }
    return choices;
  }

  function serializeBlueprintForEditor(panelKey) {
    if (SM.PANELS && SM.PANELS[panelKey]) {
      return JSON.stringify(SM.PANELS[panelKey], null, 2);
    }
    var choices = getPanelBlueprintChoices();
    for (var i = 0; i < choices.length; i++) {
      if (choices[i].key === panelKey || choices[i].panelId === panelKey || choices[i].synthId === panelKey) {
        return JSON.stringify(choices[i].panel, null, 2);
      }
    }
    return makeFallbackSampleBlueprint();
  }

  function matchSynthForPanel(panelSpec, fallbackSynth) {
    if (!panelSpec || !SM.SYNTHS) return fallbackSynth;
    var pid = String(panelSpec.profile_id || '').toLowerCase();
    if (!pid) return fallbackSynth;
    var keys = Object.keys(SM.SYNTHS);
    var i;
    var s;
    /* Pass 1: exact canonical profileId match */
    for (i = 0; i < keys.length; i++) {
      s = SM.SYNTHS[keys[i]];
      if (s && s.profileId && String(s.profileId).toLowerCase() === pid) return s;
    }
    /* Pass 2: normalized token/alias match */
    var normPid = pid.replace(/[^a-z0-9]+/g, '_');
    for (i = 0; i < keys.length; i++) {
      s = SM.SYNTHS[keys[i]];
      if (!s) continue;
      var sid = String(s.id || '').toLowerCase();
      var normSid = sid.replace(/[^a-z0-9]+/g, '_');
      if (sid && (pid === sid || normPid === normSid || normPid.indexOf('_' + normSid) !== -1 || normPid.indexOf(normSid) !== -1)) {
        return s;
      }
    }
    return fallbackSynth;
  }

  function boot() {
    var headerEl = document.getElementById('sm-wb-header');
    var rootEl = document.getElementById('sm-wb-root');
    if (!headerEl || !rootEl || typeof SM.createStore !== 'function') {
      return;
    }

    var store = SM.createStore();
    var activeView = 'catalog'; /* 'catalog' | 'sandbox' */
    var patchUiState = { saveOpen: false, saveDraftName: '', saveDraftTags: [] };
    var editingKnobIndex = -1;
    var sandboxText = serializeBlueprintForEditor(SM.PANELS && SM.PANELS.ms2000 ? 'ms2000' : 'xl7');
    var sandboxPreviewWidth = 'desktop'; /* 'desktop' | 'tablet' | 'compact' */
    var sandboxStage = null;
    var sandboxLastReport = null;
    var sandboxParseError = '';
    var sandboxParsedPanel = null;
    var suppressSandboxSync = false;
    var sandboxDemoVals = {
      fader_v: 84,
      fader_h: 64,
      fader_bipolar: 90,
      sel_detent: 0,
      sel_seg: 1,
      sel_led: 2,
      tog_bat: 1,
      tog_rock: 0,
      tog_slide: 1,
      btn_latch: 1,
      btn_mom: 0,
      btn_step0: 1,
      btn_step1: 0,
      btn_step2: 1,
      btn_step3: 0
    };

    function applyTheme() {
      var theme = store.getTheme();
      if (document.documentElement.getAttribute('data-theme') !== theme) {
        document.documentElement.setAttribute('data-theme', theme);
      }
    }

    function cleanupCatalogListeners() {
      if (!rootEl) return;
      if (typeof rootEl._smKnobCleanup === 'function') {
        rootEl._smKnobCleanup();
        rootEl._smKnobCleanup = null;
      }
      if (typeof rootEl._smBasicCleanup === 'function') {
        rootEl._smBasicCleanup();
        rootEl._smBasicCleanup = null;
      }
    }

    function unmountSandboxStage() {
      if (sandboxStage && typeof sandboxStage.unmount === 'function') {
        try { sandboxStage.unmount(); } catch (err) { /* ignore */ }
      }
      sandboxStage = null;
    }

    function renderHeader() {
      var synth = store.getSynth();
      var theme = store.getTheme();
      var synthIds = getSynthList();

      var viewBtns =
        '<button type="button" class="sm-seg-btn' + (activeView === 'catalog' ? ' is-active' : '') + '" data-wb-view="catalog">1. Control Catalog</button>' +
        '<button type="button" class="sm-seg-btn' + (activeView === 'sandbox' ? ' is-active' : '') + '" data-wb-view="sandbox">2. Panel Sandbox</button>';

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
          '<div class="sm-seg" role="group" aria-label="Workbench Mode">' + viewBtns + '</div>' +
        '</div>' +
        '<div class="sm-header-group sm-header-mid">' +
          '<div class="sm-seg" role="group" aria-label="Synth">' + synthBtns + '</div>' +
          '<div class="sm-seg" role="group" aria-label="Theme">' + themeBtns + '</div>' +
        '</div>' +
        '<div class="sm-header-group sm-header-right">' +
          '<a class="sm-btn" href="../shell/" style="text-decoration:none;">Open App Shell</a>' +
        '</div>';

      var vBtns = headerEl.querySelectorAll('[data-wb-view]');
      for (var v = 0; v < vBtns.length; v++) {
        vBtns[v].addEventListener('click', function () {
          var next = this.getAttribute('data-wb-view');
          if (next && next !== activeView) {
            activeView = next;
            if (activeView !== 'sandbox') unmountSandboxStage();
            renderActiveView();
            renderHeader();
          }
        });
      }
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
    }

    /* 0. Chrome kit: every shell control, in each of its states. Static specimens; keys,
       segments and tabs respond to a click so their states can be tried in every skin. */
    function renderChromeKitHtml() {
      var icon = (SM.Dom && SM.Dom.iconSvg) ? SM.Dom.iconSvg : function () { return ''; };
      function row(name, use, body) {
        return '<div class="sm-wb-kit-row">' +
          '<div class="sm-wb-kit-name"><strong>' + esc(name) + '</strong><span>' + esc(use) + '</span></div>' +
          '<div class="sm-wb-kit-specimens">' + body + '</div>' +
        '</div>';
      }
      var led = '<span class="sm-key-led" aria-hidden="true"></span>';
      var buttons =
        '<button type="button" class="sm-btn">Undo</button>' +
        '<button type="button" class="sm-btn is-active" aria-expanded="true">Browse&hellip;</button>' +
        '<button type="button" class="sm-btn sm-btn-primary">Save Patch</button>' +
        '<button type="button" class="sm-btn sm-btn-danger">Panic</button>' +
        '<button type="button" class="sm-btn sm-btn-ghost">Cancel</button>' +
        '<button type="button" class="sm-btn sm-btn-icon" aria-label="More actions">' + icon('chevron-down') + '</button>' +
        '<button type="button" class="sm-btn" disabled="disabled">Undo</button>';
      var keys =
        '<button type="button" class="sm-key" data-wb-kit-toggle="1" aria-pressed="false">' + led + 'Audition</button>' +
        '<button type="button" class="sm-key is-active" data-wb-kit-toggle="1" aria-pressed="true">' + led + 'Hold</button>' +
        '<button type="button" class="sm-key sm-key-red is-active" data-wb-kit-toggle="1" aria-pressed="true">' + led + 'Mute</button>' +
        '<button type="button" class="sm-key sm-key-green is-active" data-wb-kit-toggle="1" aria-pressed="true">' + led + 'Solo</button>' +
        '<button type="button" class="sm-key" disabled="disabled">' + led + 'Hold</button>';
      var segs =
        '<div class="sm-seg" role="group" aria-label="A/B Compare" data-wb-kit-pick="1">' +
          '<button type="button" class="sm-seg-btn is-active" aria-pressed="true">A</button>' +
          '<button type="button" class="sm-seg-btn" aria-pressed="false">B</button>' +
        '</div>' +
        '<div class="sm-seg" role="group" aria-label="View Follow Mode" data-wb-kit-pick="1">' +
          '<button type="button" class="sm-seg-btn" aria-pressed="false">Lock View</button>' +
          '<button type="button" class="sm-seg-btn is-active" aria-pressed="true">Auto-Follow</button>' +
          '<button type="button" class="sm-seg-btn" disabled="disabled">Off</button>' +
        '</div>';
      var tabs =
        '<div class="sm-tabs" role="tablist" aria-label="View" data-wb-kit-pick="1">' +
          '<button type="button" role="tab" class="sm-tab" aria-selected="false">Standard</button>' +
          '<button type="button" role="tab" class="sm-tab" aria-selected="false">Hardware</button>' +
          '<button type="button" role="tab" class="sm-tab is-active" aria-selected="true">Mixer</button>' +
        '</div>';
      var selects =
        '<select class="sm-select" aria-label="Active synth"><option>E-MU XL-7 Command Station</option><option>Proteus 2000</option></select>' +
        '<select class="sm-select" aria-label="Bank" disabled="disabled"><option>User A</option></select>';
      var fields =
        '<input type="text" class="sm-text-input" aria-label="Patch name" value="Z-Plane Acid Line" />' +
        '<input type="text" class="sm-text-input" aria-label="Pairing code" placeholder="Pairing code" />' +
        '<input type="text" class="sm-text-input" aria-label="Slot" value="112" disabled="disabled" />';
      var checks =
        '<label class="sm-check"><input type="checkbox" class="sm-check-box" />Follow the synth</label>' +
        '<label class="sm-check"><input type="checkbox" class="sm-check-box" checked="checked" />Write to synth memory</label>' +
        '<label class="sm-check"><input type="checkbox" class="sm-check-box" disabled="disabled" />Unavailable</label>';
      var icons =
        '<button type="button" class="sm-icon-btn" aria-label="Setup">' + icon('gear') + '</button>' +
        '<button type="button" class="sm-icon-btn is-active" aria-label="Setup, open" aria-pressed="true">' + icon('gear') + '</button>' +
        '<button type="button" class="sm-icon-btn" aria-label="Previous">' + icon('chevron-left') + '</button>' +
        '<button type="button" class="sm-icon-btn" aria-label="Dismiss">' + icon('close') + '</button>' +
        '<button type="button" class="sm-icon-btn" aria-label="Next" disabled="disabled">' + icon('chevron-right') + '</button>';
      var displays =
        '<div class="sm-display sm-wb-kit-display">' +
          '<button type="button" class="sm-icon-btn" aria-label="Previous patch">' + icon('chevron-left') + '</button>' +
          '<select class="sm-select" aria-label="Patch"><option>User A &middot; 001 &middot; Z-Plane Acid Line</option><option>User A &middot; 002 &middot; Hollow Brass Pad</option></select>' +
          '<button type="button" class="sm-icon-btn" aria-label="Next patch">' + icon('chevron-right') + '</button>' +
        '</div>';
      var dot = '<span class="sm-led" aria-hidden="true"></span>';
      var statuses =
        '<span class="sm-status">' + dot + 'Unlinked</span>' +
        '<span class="sm-status is-ok">' + dot + 'Saved</span>' +
        '<span class="sm-status is-warn">' + dot + 'Edited</span>' +
        '<span class="sm-status is-busy">' + dot + 'Reconnecting</span>' +
        '<button type="button" class="sm-status">' + dot + 'Demo</button>';

      return '' +
        '<section class="sm-wb-section" data-wb-kit="1">' +
          '<div class="sm-wb-head"><h2 class="sm-wb-title">Chrome Kit</h2><span class="sm-wb-sub">Every shell control &middot; one 44px height &middot; three surfaces: key, well, display</span></div>' +
          row('Button', 'Does something once', buttons) +
          row('Latching key', 'Holds a state; the LED shows it', keys) +
          row('Segmented', 'One choice of a few', segs) +
          row('Tabs', 'Switches the view below', tabs) +
          row('Select', 'Picks one value from a list', selects) +
          row('Text field', 'Takes typed text or a number', fields) +
          row('Check', 'Turns one option on or off', checks) +
          row('Icon button', 'Quiet, icon only', icons) +
          row('Display', 'The synth reports; its parts join the glass', displays) +
          row('Status', 'Read-only state: LED and legend', statuses) +
        '</section>';
    }

    function renderCatalog() {
      unmountSandboxStage();
      cleanupCatalogListeners();
      var C = SM.Components || {};
      var synth = store.getSynth();
      var theme = store.getTheme();
      var bindings = store.getControllerBindings();

      /* 1. PatchBar */
      var patchBarHtml = C.renderPatchBarHtml ? C.renderPatchBarHtml(store, patchUiState) : '';

      /* 2. Knob variants (style + mode + state) */
      var knobSpecs = [
        { idx: 0, title: 'Skirted · HW Ghost', style: 'skirted', mode: 'unipolar', size: 64, ghostVal: 64, modAmt: 0, cc: bindings[0], learn: false, target: false, renamed: false },
        { idx: 1, title: 'Pointer · Renamed', style: 'pointer', mode: 'unipolar', size: 64, ghostVal: null, modAmt: 0, cc: bindings[1], learn: false, target: false, renamed: true },
        { idx: 6, title: 'Bipolar · Mod Arc', style: 'pointer', mode: 'bipolar', size: 64, ghostVal: null, modAmt: 42, cc: bindings[6], learn: false, target: false, renamed: false },
        { idx: 8, title: 'Miniknob · CC 16', style: 'miniknob', mode: 'unipolar', size: 48, ghostVal: null, modAmt: 18, cc: bindings[8] != null ? bindings[8] : 16, learn: false, target: false, renamed: false },
        { idx: 9, title: 'Stepped · Learn Active', style: 'skirted', mode: 'stepped', size: 64, ghostVal: null, modAmt: 0, stopLabels: ['16\'', '8\'', '4\'', '2\''], cc: bindings[9], learn: true, target: false, renamed: false },
        { idx: 10, title: 'Encoder · Learn Target', style: 'encoder', mode: 'unipolar', size: 64, ghostVal: null, modAmt: 0, cc: bindings[10], learn: true, target: true, renamed: false }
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
                style: ks.style,
                mode: ks.mode,
                stopLabels: ks.stopLabels || null,
                modAmt: ks.modAmt || ctrl.modAmt,
                ghostVal: ks.ghostVal,
                themeId: theme,
                size: ks.size,
                sizePx: ks.size,
                isEditing: editingKnobIndex === ks.idx,
                boundCC: ks.cc != null ? ks.cc : null,
                isLearnActive: ks.learn,
                isLearnTarget: ks.target
              }) +
            '</div>';
        }
      }

      /* 3. Basic controls (faders, selectors, toggles, buttons) */
      var basicHtml = '';
      if (C.renderBasicControlHtml) {
        basicHtml +=
          '<div style="display:grid;grid-template-columns:repeat(4,minmax(0,1fr));grid-gap:10px;margin-bottom:10px;">' +
            C.renderBasicControlHtml({ type: 'fader', style: 'vertical', capStyle: 'led_slit', mode: 'unipolar', label: 'Attack (LED Slit)', role: 'tone' }, { index: 2, value: store.getParamValue(2), min: 0, max: 127, savedValue: 20, label: 'Attack', defaultLabel: 'Attack' }, theme) +
            C.renderBasicControlHtml({ type: 'fader', style: 'vertical', capStyle: 'bar', mode: 'bipolar', label: 'Bipolar Bar', role: 'mod' }, { index: 6, value: store.getParamValue(6), min: 0, max: 127, savedValue: 64, label: 'Filter Env', defaultLabel: 'Filter Env' }, theme) +
            C.renderBasicControlHtml({ type: 'fader', style: 'horizontal', capStyle: 'bar', mode: 'unipolar', label: 'Horizontal', role: 'space' }, { index: 7, value: store.getParamValue(7), min: 0, max: 127, savedValue: 100, label: 'Level', defaultLabel: 'Level' }, theme) +
            C.renderBasicControlHtml({ type: 'fader', style: 'compact_bank', capStyle: 'led_slit', mode: 'unipolar', label: 'Compact Bank', role: 'tone' }, { index: 4, value: store.getParamValue(4), min: 0, max: 127, savedValue: 64, label: 'Sustain', defaultLabel: 'Sustain' }, theme) +
          '</div>' +
          '<div style="display:grid;grid-template-columns:repeat(3,minmax(0,1fr));grid-gap:10px;margin-bottom:10px;">' +
            C.renderBasicControlHtml({ type: 'selector', style: 'led_cycle', label: 'Osc 1 Wave (LED Cycle)', iconSet: ['wave_saw', 'wave_sqr', 'wave_tri', 'wave_sin', 'wave_vox', 'wave_dwgs', 'wave_noise', 'wave_ext'], options: ['SAW', 'SQR', 'TRI', 'SIN', 'VOX', 'DWGS', 'NOISE', 'EXT'] }, { index: 12, value: sandboxDemoVals.sel_led, min: 0, max: 7, label: 'Osc 1 Wave', defaultLabel: 'Osc 1 Wave' }, theme) +
            C.renderBasicControlHtml({ type: 'selector', style: 'rotary_detent', label: 'Filter Mode (Detent)', iconSet: ['flt_lpf24', 'flt_lpf12', 'flt_lpf', 'flt_bpf', 'flt_hpf'], options: ['LPF24', 'LPF12', 'LPF', 'BPF', 'HPF'] }, { index: 13, value: sandboxDemoVals.sel_detent, min: 0, max: 4, label: 'Filter Mode', defaultLabel: 'Filter Mode' }, theme) +
            C.renderBasicControlHtml({ type: 'selector', style: 'segmented', label: 'LFO Wave (Segmented)', iconSet: ['wave_saw', 'wave_sqr', 'wave_tri', 'wave_sh'], options: ['SAW', 'SQR', 'TRI', 'S&H'] }, { index: 14, value: sandboxDemoVals.sel_seg, min: 0, max: 3, label: 'LFO Wave', defaultLabel: 'LFO Wave' }, theme) +
          '</div>' +
          '<div style="display:grid;grid-template-columns:repeat(3,minmax(0,1fr));grid-gap:10px;margin-bottom:10px;">' +
            C.renderBasicControlHtml({ type: 'toggle', style: 'bat_vertical', positions: 2, positionLabels: ['OFF', 'ON'], label: 'Bat Switch (2-Way)', role: 'tone' }, { index: 10, value: sandboxDemoVals.tog_bat, min: 0, max: 1, label: 'Chorus', defaultLabel: 'Chorus' }, theme) +
            C.renderBasicControlHtml({ type: 'toggle', style: 'rocker', positions: 2, positionLabels: ['NORM', 'SYNC'], label: 'Rocker (2-Way)', role: 'mod' }, { index: 11, value: sandboxDemoVals.tog_rock, min: 0, max: 1, label: 'Hard Sync', defaultLabel: 'Hard Sync' }, theme) +
            C.renderBasicControlHtml({ type: 'toggle', style: 'slide_switch', positions: 3, positionLabels: ['LO', 'MID', 'HI'], label: 'Slide Switch (3-Way)', role: 'space' }, { index: 15, value: sandboxDemoVals.tog_slide, min: 0, max: 2, label: 'Octave', defaultLabel: 'Octave' }, theme) +
          '</div>' +
          '<div style="display:grid;grid-template-columns:repeat(6,minmax(0,1fr));grid-gap:8px;">' +
            C.renderBasicControlHtml({ type: 'button', style: 'latching', ledColor: 'green', label: 'Active' }, { index: 8, value: 1, min: 0, max: 1, label: 'Active' }, theme) +
            C.renderBasicControlHtml({ type: 'button', style: 'momentary', ledColor: 'amber', label: 'Trigger' }, { index: 9, value: 0, min: 0, max: 1, label: 'Trigger' }, theme) +
            C.renderBasicControlHtml({ type: 'button', style: 'step_key', ledColor: 'red', label: '1', subLabel: 'STEP' }, { index: 0, value: 1, min: 0, max: 1, label: '1' }, theme) +
            C.renderBasicControlHtml({ type: 'button', style: 'step_key', ledColor: 'red', label: '2', subLabel: 'STEP' }, { index: 1, value: 0, min: 0, max: 1, label: '2' }, theme) +
            C.renderBasicControlHtml({ type: 'button', style: 'step_key', ledColor: 'accent', label: '3', subLabel: 'STEP' }, { index: 2, value: 1, min: 0, max: 1, label: '3' }, theme) +
            C.renderBasicControlHtml({ type: 'button', style: 'step_key', ledColor: 'green', label: '4', subLabel: 'STEP' }, { index: 3, value: 0, min: 0, max: 1, label: '4' }, theme) +
          '</div>';
      } else {
        basicHtml = '<div class="sm-wb-sub">controls-basic.js not loaded</div>';
      }

      /* 4. Displays & framing */
      var displaysHtml = '';
      if (C.renderDisplayControlHtml) {
        displaysHtml +=
          '<div style="display:grid;grid-template-columns:repeat(3,minmax(0,1fr));grid-gap:10px;margin-bottom:10px;">' +
            C.renderDisplayControlHtml({ type: 'display', style: 'lcd_2line', label: '16×2 LCD Display', lines: 2 }, { patchName: store.getPatchState().patchName, activeReadout: 'Cutoff: ' + store.getParamValue(0) }, theme) +
            C.renderDisplayControlHtml({ type: 'display', style: 'seven_seg', label: '3-Digit LED', digits: 3 }, { value: store.getParamValue(0), label: 'Cutoff' }, theme) +
            C.renderDisplayControlHtml({ type: 'display', style: 'fm_algo', label: 'FM Algorithm Map' }, { value: 2 }, theme) +
          '</div>' +
          '<div style="display:grid;grid-template-columns:repeat(4,minmax(0,1fr));grid-gap:8px;align-items:center;">' +
            C.renderDisplayControlHtml({ type: 'silkscreen_label', style: 'header', text: 'OSC 1 MODULE' }, {}, theme) +
            C.renderDisplayControlHtml({ type: 'signal_arrow', style: 'inline', direction: 'right', text: 'FILTER' }, {}, theme) +
            C.renderDisplayControlHtml({ type: 'led_indicator', style: 'jewel', label: 'SYNC', ledColor: 'green', bindStatus: 'two_way' }, { statusFlags: { two_way: true } }, theme) +
            C.renderDisplayControlHtml({ type: 'led_indicator', style: 'jewel', label: '1-WAY', ledColor: 'amber', bindStatus: 'one_way' }, { statusFlags: { one_way: true } }, theme) +
          '</div>';
      }

      /* 4b. v1.5 Performance Wheels, XY/Joystick & Patch Bay */
      var v15Html = '';
      if (C.renderBasicControlHtml && C.renderDisplayControlHtml) {
        v15Html +=
          '<div style="display:grid;grid-template-columns:repeat(4,minmax(0,1fr));grid-gap:10px;margin-bottom:10px;">' +
            C.renderBasicControlHtml({ type: 'wheel', style: 'pitch_wheel', mode: 'bipolar', label: 'Pitch Wheel' }, { index: 12, value: 64, min: 0, max: 127, label: 'Pitch' }, theme) +
            C.renderBasicControlHtml({ type: 'wheel', style: 'mod_wheel', mode: 'unipolar', label: 'Mod Wheel' }, { index: 12, value: 48, min: 0, max: 127, label: 'Mod' }, theme) +
            C.renderBasicControlHtml({ type: 'wheel', style: 'xy_pad', mode: 'unipolar', label: 'Vector XY Pad' }, { index: 0, value: store.getParamValue(0), indexY: 1, valueY: store.getParamValue(1), min: 0, max: 127, label: 'XY Pad' }, theme) +
            C.renderBasicControlHtml({ type: 'wheel', style: 'joystick', mode: 'bipolar', label: 'Joystick' }, { index: 0, value: 64, indexY: 1, valueY: 64, min: 0, max: 127, label: 'Joy' }, theme) +
          '</div>' +
          '<div style="display:grid;grid-template-columns:repeat(2,minmax(0,1fr));grid-gap:10px;">' +
            C.renderDisplayControlHtml({
              type: 'patch_bay',
              style: 'jack_grid',
              title: 'Semi-Modular Patch Bay',
              jacks: [
                { id: 'osc_out', label: 'OSC OUT', kind: 'out', role: 'tone' },
                { id: 'env_out', label: 'ENV OUT', kind: 'out', role: 'mod' },
                { id: 'lfo_out', label: 'LFO OUT', kind: 'out', role: 'mod' },
                { id: 'cut_in', label: 'CUT IN', kind: 'in', role: 'tone' },
                { id: 'pw_in', label: 'PWM IN', kind: 'in', role: 'mod' },
                { id: 'vca_in', label: 'VCA IN', kind: 'in', role: 'space' }
              ]
            }, { modRoutes: synth.modRoutes }, theme) +
            C.renderDisplayControlHtml({
              type: 'patch_bay',
              style: 'virtual_cords',
              title: 'Virtual Cords',
              jacks: [
                { id: 'src1', label: 'LFO 1', kind: 'out', role: 'mod' },
                { id: 'dst1', label: 'FILTER', kind: 'in', role: 'tone' }
              ]
            }, { modRoutes: synth.modRoutes }, theme) +
          '</div>';
      }

      /* 5. Curves */
      var cut = store.getParamValue(0);
      var res = store.getParamValue(1);
      var atk = store.getParamValue(2);
      var dec = store.getParamValue(3);
      var sus = store.getParamValue(4);
      var rel = store.getParamValue(5);
      var filterSvg = C.renderFilterCurveSvg ? C.renderFilterCurveSvg(cut, res, theme, false) : '';
      var envSvg = C.renderEnvSvg ? C.renderEnvSvg(atk, dec, sus, rel, theme, false) : '';
      var hzText = (SM.Dom && SM.Dom.formatHz) ? SM.Dom.formatHz(cut) : String(cut);

      /* 6. PartStrip / ModMatrix / Broadcast / MIDI-Learn */
      var partCompactHtml = C.renderPartStripHtml ? C.renderPartStripHtml(store, { mode: 'compact', showLayers: true }) : '';
      var modGridHtml = C.renderModMatrixHtml ? C.renderModMatrixHtml(synth.modRoutes, { variant: 'grid', title: 'Modulation Matrix (Grid)' }) : '';
      var broadcastHtml = C.renderBroadcastBarHtml ? C.renderBroadcastBarHtml(store) : '';
      var learnBannerHtml = C.renderMidiLearnBannerHtml ? C.renderMidiLearnBannerHtml(store) : '';
      var ctrlTableHtml = C.renderControllerTableHtml ? C.renderControllerTableHtml(store) : '';

      rootEl.innerHTML =
        renderChromeKitHtml() +

        '<section class="sm-wb-section">' +
          '<div class="sm-wb-head"><h2 class="sm-wb-title">1. Patch Safety Bar</h2><span class="sm-wb-sub">Undo · A/B · Mutate ±15% · Save/Copy with mood tags</span></div>' +
          patchBarHtml +
        '</section>' +

        '<section class="sm-wb-section">' +
          '<div class="sm-wb-head"><h2 class="sm-wb-title">2. Rotary Knob Variants</h2><span class="sm-wb-sub">skirted · pointer · miniknob · encoder · bipolar · stepped</span></div>' +
          '<div class="sm-wb-knob-row">' + knobsHtml + '</div>' +
        '</section>' +

        '<section class="sm-wb-section">' +
          '<div class="sm-wb-head"><h2 class="sm-wb-title">3. Faders, Selectors, Toggles &amp; Step Keys</h2><span class="sm-wb-sub">All 14 waveform &amp; filter icons · 44px touch targets · 3 skins</span></div>' +
          basicHtml +
        '</section>' +

        '<section class="sm-wb-section">' +
          '<div class="sm-wb-head"><h2 class="sm-wb-title">4. Hardware Displays &amp; Silkscreen Framing</h2><span class="sm-wb-sub">lcd_2line · seven_seg · fm_algo · silkscreen_label · signal_arrow · led_indicator</span></div>' +
          displaysHtml +
        '</section>' +

        '<section class="sm-wb-section">' +
          '<div class="sm-wb-head"><h2 class="sm-wb-title">4b. Performance Wheels, XY/Joystick &amp; Patch Bay (v1.5)</h2><span class="sm-wb-sub">pitch_wheel · mod_wheel · xy_pad · joystick · jack_grid · virtual_cords</span></div>' +
          v15Html +
        '</section>' +

        '<section class="sm-wb-section">' +
          '<div class="sm-wb-head"><h2 class="sm-wb-title">5. Filter &amp; Envelope Curves</h2><span class="sm-wb-sub">Live SVG redraw linked to Cutoff, Resonance &amp; ADSR</span></div>' +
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
          '<div class="sm-wb-head"><h2 class="sm-wb-title">6. Part Strip, Mod Matrix &amp; Broadcast</h2><span class="sm-wb-sub">Switch synth above to preview ' + esc(synth.shortName) + '</span></div>' +
          '<div class="sm-wb-stack">' + partCompactHtml + modGridHtml + broadcastHtml + '</div>' +
        '</section>' +

        '<section class="sm-wb-section">' +
          '<div class="sm-wb-head"><h2 class="sm-wb-title">7. MIDI-Learn Banner &amp; Controller Table</h2><button type="button" class="sm-btn" data-wb-toggle-learn="1">' + (store.isLearnMode() ? 'Exit Learn Mode' : 'Preview Learn Mode') + '</button></div>' +
          '<div class="sm-wb-stack">' + learnBannerHtml + ctrlTableHtml + '</div>' +
        '</section>';

      bindCatalog();
    }

    function bindChromeKit() {
      var kit = typeof rootEl.querySelector === 'function' ? rootEl.querySelector('[data-wb-kit]') : null;
      if (!kit) { return; }
      kit.addEventListener('click', function (e) {
        var el = e.target;
        while (el && el !== kit && el.tagName !== 'BUTTON') { el = el.parentNode; }
        if (!el || el === kit || el.disabled) { return; }
        if (el.getAttribute('data-wb-kit-toggle')) {
          var on = !el.classList.contains('is-active');
          if (on) { el.classList.add('is-active'); } else { el.classList.remove('is-active'); }
          el.setAttribute('aria-pressed', on ? 'true' : 'false');
          return;
        }
        var group = el.parentNode;
        if (group && group.getAttribute('data-wb-kit-pick')) {
          var sibs = group.children;
          var attr = el.getAttribute('role') === 'tab' ? 'aria-selected' : 'aria-pressed';
          for (var i = 0; i < sibs.length; i++) {
            sibs[i].classList.remove('is-active');
            sibs[i].setAttribute(attr, 'false');
          }
          el.classList.add('is-active');
          el.setAttribute(attr, 'true');
        }
      });
    }

    function bindCatalog() {
      var C = SM.Components || {};
      bindChromeKit();
      if (C.bindPatchBar) C.bindPatchBar(rootEl, store, patchUiState, renderCatalog);
      if (C.bindKnobCards) {
        C.bindKnobCards(rootEl, store, {
          onDragValue: function () { updateCurvesLive(); },
          onRequestRename: function (index) {
            editingKnobIndex = index;
            renderCatalog();
            var inp = rootEl.querySelector('[data-sm-rename-input="' + index + '"]');
            if (inp) { inp.focus(); inp.select(); }
          },
          onCommitRename: function (index, name) {
            editingKnobIndex = -1;
            store.renameControl(index, name);
          },
          onCancelRename: function () {
            editingKnobIndex = -1;
            renderCatalog();
          },
          onSelectLearnTarget: function (index) {
            store.setLearnTargetIndex(index);
          }
        });
      }
      if (C.bindBasicControls) {
        C.bindBasicControls(rootEl, store, {
          onDragValue: function (idx, val) {
            updateCurvesLive();
            if (C.updateBasicControlLive) C.updateBasicControlLive(rootEl, idx, val);
          },
          onValueChange: function (idx, val) {
            updateCurvesLive();
            if (C.updateBasicControlLive) C.updateBasicControlLive(rootEl, idx, val);
          }
        });
      }
      if (C.bindPartStrip) C.bindPartStrip(rootEl, store, renderCatalog);
      if (C.bindMidiLearnBanner) C.bindMidiLearnBanner(rootEl, store, renderCatalog);
      if (C.bindControllerTable) C.bindControllerTable(rootEl, store, renderCatalog);

      var learnBtn = rootEl.querySelector('[data-wb-toggle-learn]');
      if (learnBtn) {
        learnBtn.addEventListener('click', function () {
          var next = !store.isLearnMode();
          store.setLearnMode(next);
          if (next) store.setLearnTargetIndex(0);
        });
      }
    }

    function runSandboxValidation() {
      sandboxParseError = '';
      sandboxLastReport = null;
      sandboxParsedPanel = null;
      if (!SM.Panels || typeof SM.Panels.parseSimplePanelText !== 'function') {
        sandboxParseError = 'panel-renderer.js is not loaded.';
        return;
      }
      try {
        var parsed = SM.Panels.parseSimplePanelText(sandboxText);
        sandboxParsedPanel = parsed;
        var matchedSynth = matchSynthForPanel(parsed, store.getSynth());
        sandboxLastReport = SM.Panels.validatePanel(parsed, matchedSynth);
      } catch (err) {
        sandboxParseError = String(err && err.message ? err.message : err);
      }
    }

    function renderSandboxBadgesHtml() {
      if (sandboxParseError) {
        return '<div class="sm-pr-val-summary is-error"><strong>Parse Error:</strong> ' + esc(sandboxParseError) + '</div>';
      }
      if (!sandboxLastReport) {
        return '<div class="sm-pr-val-summary">Click <strong>Validate &amp; Render</strong> to inspect your blueprint.</div>';
      }
      var r = sandboxLastReport;
      var cls = r.valid ? 'is-ok' : 'is-error';
      var out =
        '<div class="sm-pr-val-summary ' + cls + '">' +
          '<strong>' + (r.valid ? 'PASS' : ('FAIL · ' + r.errors.length + ' error(s)')) + '</strong>' +
          ' · Coverage: ' + r.coverage.mapped_params + ' / ' + r.coverage.total_params + ' (' + r.coverage.percent + '%)' +
          (r.warnings.length ? (' · ' + r.warnings.length + ' warning(s)') : '') +
        '</div>';
      if (r.errors.length > 0) {
        out += '<ul class="sm-pr-val-list">';
        for (var i = 0; i < r.errors.length; i++) {
          var e = r.errors[i];
          out += '<li class="is-error"><span class="sm-mono">' + esc(e.code) + '</span> ' + esc(e.message) + '</li>';
        }
        out += '</ul>';
      }
      if (r.warnings.length > 0) {
        out += '<ul class="sm-pr-val-list">';
        for (var w = 0; w < r.warnings.length; w++) {
          var wr = r.warnings[w];
          out += '<li class="is-warn"><span class="sm-mono">' + esc(wr.code) + '</span> ' + esc(wr.message) + '</li>';
        }
        out += '</ul>';
      }
      return out;
    }

    function previewWidthStyle() {
      if (sandboxPreviewWidth === 'tablet') return 'max-width:820px;margin:0 auto;';
      if (sandboxPreviewWidth === 'compact') return 'max-width:420px;margin:0 auto;';
      return 'width:100%;';
    }

    function mountSandboxPreview() {
      unmountSandboxStage();
      var mountEl = rootEl.querySelector('[data-wb-sb-preview]');
      if (!mountEl) return;
      if (!sandboxParsedPanel || !SM.Stages || !SM.Stages.get('panel_renderer')) {
        mountEl.innerHTML = '<div class="sm-wb-sub">Fix parse errors above to preview faceplate.</div>';
        return;
      }
      if (sandboxLastReport && Array.isArray(sandboxLastReport.errors)) {
        for (var bei = 0; bei < sandboxLastReport.errors.length; bei++) {
          var bCode = sandboxLastReport.errors[bei] && sandboxLastReport.errors[bei].code;
          if (bCode === 'HYGIENE_VIOLATION' || bCode === 'INVALID_GRID_COORD') {
            mountEl.innerHTML = '<div class="sm-wb-sub">Preview blocked until security/grid validation errors above are resolved.</div>';
            return;
          }
        }
      }
      var matchedSynth = matchSynthForPanel(sandboxParsedPanel, store.getSynth());
      if (matchedSynth && store.getSynth().id !== matchedSynth.id) {
        suppressSandboxSync = true;
        store.selectSynth(matchedSynth.id);
        suppressSandboxSync = false;
        renderHeader();
      }
      var factory = SM.Stages.get('panel_renderer');
      sandboxStage = factory({
        panelOverride: sandboxParsedPanel,
        hideChrome: true,
        previewMode: sandboxPreviewWidth
      });
      sandboxStage.mount(mountEl, store);
    }

    function renderSandbox() {
      cleanupCatalogListeners();
      if (!sandboxParsedPanel && !sandboxParseError) {
        runSandboxValidation();
      }
      var bpChoices = getPanelBlueprintChoices();
      var bpOptionsHtml = '<option value="">Load Shipped Faceplate…</option>';
      for (var bpi = 0; bpi < bpChoices.length; bpi++) {
        var bpc = bpChoices[bpi];
        var isSelBp = Boolean(sandboxParsedPanel && sandboxParsedPanel.id === bpc.panelId);
        bpOptionsHtml += '<option value="' + esc(bpc.key) + '" data-wb-sb-synth="' + esc(bpc.synthId) + '"' + (isSelBp ? ' selected="selected"' : '') + '>' + esc(bpc.label) + '</option>';
      }

      rootEl.innerHTML =
        '<section class="sm-wb-section">' +
          '<div class="sm-wb-head">' +
            '<h2 class="sm-wb-title">Panel Blueprint Sandbox (Zero-Install Validator)</h2>' +
            '<div style="display:flex;align-items:center;flex-wrap:wrap;">' +
              '<select class="sm-select" data-wb-sb-load-select="1" aria-label="Load shipped faceplate blueprint" style="margin-right:6px;">' + bpOptionsHtml + '</select>' +
              '<button type="button" class="sm-btn" data-wb-sb-load="xl7" style="margin-right:6px;">XL-7</button>' +
              '<button type="button" class="sm-btn" data-wb-sb-load="ms2000" style="margin-right:6px;">MS2000</button>' +
              (SM.PANELS && SM.PANELS.dx7 ? '<button type="button" class="sm-btn" data-wb-sb-load="dx7" style="margin-right:6px;">DX7</button>' : '') +
              (SM.PANELS && SM.PANELS.virus ? '<button type="button" class="sm-btn" data-wb-sb-load="virus" style="margin-right:6px;">Virus C</button>' : '') +
              (SM.PANELS && SM.PANELS.nord_lead_2x ? '<button type="button" class="sm-btn" data-wb-sb-load="nord_lead_2x" style="margin-right:6px;">Nord 2X</button>' : '') +
              (SM.PANELS && SM.PANELS.waldorf_q ? '<button type="button" class="sm-btn" data-wb-sb-load="waldorf_q" style="margin-right:6px;">Waldorf Q</button>' : '') +
              (SM.PANELS && SM.PANELS.sub37 ? '<button type="button" class="sm-btn" data-wb-sb-load="sub37" style="margin-right:6px;">Sub 37</button>' : '') +
              '<button type="button" class="sm-btn" data-wb-sb-edit="1" style="margin-right:6px;">Edit Visually</button>' +
              '<button type="button" class="sm-btn" data-wb-sb-export="1" style="margin-right:6px;">Export YAML</button>' +
              '<button type="button" class="sm-btn sm-btn-primary" data-wb-sb-run="1">Validate &amp; Render</button>' +
            '</div>' +
          '</div>' +
          '<p class="sm-wb-sub" style="margin:0 0 8px 0;">Paste or drag-and-drop any <code>*.panel.yaml</code> or <code>*.panel.json</code> file below. Zero Rust or Git required.</p>' +
          '<textarea data-wb-sb-input="1" spellcheck="false" style="width:100%;min-height:190px;font-family:var(--sm-font-mono);font-size:12px;padding:10px;border:1px solid var(--sm-line-strong);border-radius:var(--sm-radius);background:var(--sm-well);color:var(--sm-ink);">' + esc(sandboxText) + '</textarea>' +
          '<div data-wb-sb-report="1" style="margin-top:10px;">' + renderSandboxBadgesHtml() + '</div>' +
        '</section>' +

        '<section class="sm-wb-section">' +
          '<div class="sm-wb-head">' +
            '<h2 class="sm-wb-title">Live Faceplate Preview</h2>' +
            '<div class="sm-seg" role="group" aria-label="Preview Width">' +
              '<button type="button" class="sm-seg-btn' + (sandboxPreviewWidth === 'desktop' ? ' is-active' : '') + '" data-wb-sb-width="desktop">Desktop</button>' +
              '<button type="button" class="sm-seg-btn' + (sandboxPreviewWidth === 'tablet' ? ' is-active' : '') + '" data-wb-sb-width="tablet">iPad</button>' +
              '<button type="button" class="sm-seg-btn' + (sandboxPreviewWidth === 'compact' ? ' is-active' : '') + '" data-wb-sb-width="compact">Compact</button>' +
            '</div>' +
          '</div>' +
          '<div data-wb-sb-frame="1" style="' + previewWidthStyle() + 'border:1px dashed var(--sm-line-strong);border-radius:var(--sm-radius);padding:10px;background:var(--sm-chassis,var(--sm-bg));">' +
            '<div data-wb-sb-preview="1"></div>' +
          '</div>' +
        '</section>';

      var textarea = rootEl.querySelector('[data-wb-sb-input]');
      if (textarea) {
        textarea.addEventListener('input', function () {
          sandboxText = this.value;
        });
        textarea.addEventListener('dragover', function (ev) {
          ev.preventDefault();
        });
        textarea.addEventListener('drop', function (ev) {
          ev.preventDefault();
          var droppedFile = ev.dataTransfer && ev.dataTransfer.files && ev.dataTransfer.files[0];
          if (droppedFile && typeof FileReader === 'function') {
            var MAX_DROP_BYTES = 2 * 1024 * 1024;
            if (typeof droppedFile.size === 'number' && droppedFile.size > MAX_DROP_BYTES) {
              sandboxParseError = 'Dropped file exceeds 2 MB sandbox limit.';
              sandboxLastReport = null;
              sandboxParsedPanel = null;
              renderSandbox();
              return;
            }
            var reader = new FileReader();
            reader.onload = function () {
              sandboxText = String(reader.result || '');
              runSandboxValidation();
              renderSandbox();
            };
            reader.readAsText(droppedFile);
          }
        });
      }

      function loadBlueprintByKey(bpKey) {
        if (!bpKey) return;
        var choices = getPanelBlueprintChoices();
        var targetSynthId = bpKey === 'xl7_twister_companion' ? 'xl7' : bpKey;
        for (var ci = 0; ci < choices.length; ci++) {
          if (choices[ci].key === bpKey || choices[ci].panelId === bpKey) {
            targetSynthId = choices[ci].synthId || targetSynthId;
            break;
          }
        }
        if (targetSynthId && SM.SYNTHS && SM.SYNTHS[targetSynthId]) {
          suppressSandboxSync = true;
          store.selectSynth(targetSynthId);
          suppressSandboxSync = false;
        }
        sandboxText = serializeBlueprintForEditor(bpKey);
        runSandboxValidation();
        renderHeader();
        renderSandbox();
      }

      var loadSelect = rootEl.querySelector('[data-wb-sb-load-select]');
      if (loadSelect) {
        loadSelect.addEventListener('change', function () {
          loadBlueprintByKey(this.value);
        });
      }

      var loadBtns = rootEl.querySelectorAll('[data-wb-sb-load]');
      for (var i = 0; i < loadBtns.length; i++) {
        loadBtns[i].addEventListener('click', function () {
          loadBlueprintByKey(this.getAttribute('data-wb-sb-load'));
        });
      }

      var runBtn = rootEl.querySelector('[data-wb-sb-run]');
      if (runBtn) {
        runBtn.addEventListener('click', function () {
          runSandboxValidation();
          renderSandbox();
        });
      }

      var editVisBtn = rootEl.querySelector('[data-wb-sb-edit]');
      if (editVisBtn) {
        editVisBtn.addEventListener('click', function () {
          if (!sandboxParsedPanel) runSandboxValidation();
          if (sandboxParsedPanel && sandboxStage && typeof sandboxStage.enterEditMode === 'function') {
            sandboxStage.enterEditMode();
          } else if (sandboxParsedPanel && SM.PanelEditor && typeof SM.PanelEditor.createEditor === 'function') {
            var mountEl = rootEl.querySelector('[data-wb-sb-preview]');
            if (mountEl) {
              unmountSandboxStage();
              sandboxStage = SM.PanelEditor.createEditor({
                onSaved: function (savedPanel) {
                  sandboxParsedPanel = savedPanel;
                  sandboxText = SM.Panels.serializePanelToYaml ? SM.Panels.serializePanelToYaml(savedPanel) : JSON.stringify(savedPanel, null, 2);
                  runSandboxValidation();
                  renderSandbox();
                },
                onExit: function () {
                  renderSandbox();
                },
                onReset: function () {
                  renderSandbox();
                }
              });
              sandboxStage.mount(mountEl, store, sandboxParsedPanel);
            }
          }
        });
      }

      var expYamlBtn = rootEl.querySelector('[data-wb-sb-export]');
      if (expYamlBtn) {
        expYamlBtn.addEventListener('click', function () {
          if (!sandboxParsedPanel) runSandboxValidation();
          if (sandboxParsedPanel && SM.Panels && typeof SM.Panels.serializePanelToYaml === 'function') {
            var yaml = SM.Panels.serializePanelToYaml(sandboxParsedPanel);
            sandboxText = yaml;
            try {
              if (typeof Blob === 'function' && typeof URL !== 'undefined' && typeof URL.createObjectURL === 'function') {
                var blob = new Blob([yaml], { type: 'text/yaml;charset=utf-8' });
                var url = URL.createObjectURL(blob);
                var a = document.createElement('a');
                var safeFileId = String(sandboxParsedPanel.id || 'panel')
                  .toLowerCase()
                  .replace(/[^a-z0-9._-]+/g, '_')
                  .replace(/^_+|_+$/g, '') || 'panel';
                a.href = url;
                a.download = safeFileId + '.panel.yaml';
                if (document.body && typeof document.body.appendChild === 'function') {
                  document.body.appendChild(a);
                  a.click();
                  document.body.removeChild(a);
                }
                if (typeof URL.revokeObjectURL === 'function') {
                  if (typeof setTimeout === 'function') {
                    setTimeout(function () { URL.revokeObjectURL(url); }, 1000);
                  } else {
                    URL.revokeObjectURL(url);
                  }
                }
              }
            } catch (err) { /* ignore download fallback */ }
            runSandboxValidation();
            renderSandbox();
          }
        });
      }

      var wBtns = rootEl.querySelectorAll('[data-wb-sb-width]');
      for (var w = 0; w < wBtns.length; w++) {
        wBtns[w].addEventListener('click', function () {
          sandboxPreviewWidth = this.getAttribute('data-wb-sb-width') || 'desktop';
          renderSandbox();
        });
      }

      mountSandboxPreview();
    }

    function renderActiveView() {
      if (activeView === 'sandbox') {
        renderSandbox();
      } else {
        renderCatalog();
      }
    }

    function isSandboxVisualEditing() {
      if (!sandboxStage) return false;
      if (sandboxStage.isPanelEditor) return true;
      if (typeof sandboxStage.isEditMode === 'function' && sandboxStage.isEditMode()) return true;
      return false;
    }

    function syncAll() {
      if (suppressSandboxSync) return;
      applyTheme();
      if (typeof store.hasActiveGesture === 'function' && store.hasActiveGesture()) {
        if (activeView === 'sandbox' && sandboxStage && typeof sandboxStage.updateLive === 'function') {
          sandboxStage.updateLive(store);
        }
        return;
      }
      renderHeader();
      if (activeView === 'sandbox' && isSandboxVisualEditing()) {
        /* Preserve active PanelEditor workingPanel, undo stack & volatile Trace Photo across store.emit() */
        return;
      }
      renderActiveView();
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
