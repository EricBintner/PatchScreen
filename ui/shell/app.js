/* SynthMod Permanent Shell Controller
 * Manages 1-line 44px identity header, synth/layout/theme/screen switching,
 * stage mount/update/unmount lifecycle, utility screen rendering, and toasts.
 * Strict ES2017, zero modules, Safari 12-safe.
 */
(function () {
  'use strict';

  var SM = (window.SynthMod = window.SynthMod || {});

  function escapeHtml(str) {
    return String(str == null ? '' : str)
      .replace(/&/g, '&amp;')
      .replace(/</g, '&lt;')
      .replace(/>/g, '&gt;')
      .replace(/"/g, '&quot;')
      .replace(/'/g, '&#39;');
  }

  function boot() {
    var headerEl = document.getElementById('sm-header');
    var stageRoot = document.getElementById('sm-stage-root');
    var toastWrap = document.getElementById('sm-toast-wrap');
    if (!headerEl || !stageRoot || typeof SM.createStore !== 'function') {
      return;
    }

    var store = SM.createStore();
    var utilityUiState = {
      searchQuery: '',
      tagFilter: ''
    };
    var activeStageId = null;
    var activeStage = null;
    var lastScreen = null;
    var lastSynthId = null;
    var lastLayout = null;
    var lastUtilityTab = null;
    var lastTheme = null;

    function countBindings() {
      var bindings = store.getControllerBindings();
      return Object.keys(bindings).length;
    }

    function applyTheme() {
      var theme = store.getTheme();
      if (document.documentElement.getAttribute('data-theme') !== theme) {
        document.documentElement.setAttribute('data-theme', theme);
      }
      lastTheme = theme;
    }

    function renderHeader() {
      var synth = store.getSynth();
      var screen = store.getScreen();
      var layout = store.getLayout();
      var theme = store.getTheme();
      var bindingCount = countBindings();
      var synthIds = ['xl7', 'p2000', 'm1000'];

      var synthBtns = '';
      for (var i = 0; i < synthIds.length; i++) {
        var s = SM.SYNTHS[synthIds[i]];
        var sActive = s.id === synth.id ? ' is-active' : '';
        synthBtns +=
          '<button type="button" class="sm-seg-btn' + sActive + '" ' +
          'data-sm-synth="' + escapeHtml(s.id) + '" ' +
          'aria-pressed="' + (s.id === synth.id ? 'true' : 'false') + '">' +
          escapeHtml(s.shortName) +
          '</button>';
      }

      var layoutHtml = '';
      if (synth.hasHardwareMap) {
        layoutHtml =
          '<div class="sm-seg" role="group" aria-label="Layout">' +
          '<button type="button" class="sm-seg-btn' + (layout === 'custom_grid' ? ' is-active' : '') + '" ' +
          'data-sm-layout="custom_grid" aria-pressed="' + (layout === 'custom_grid' ? 'true' : 'false') + '">Custom Grid</button>' +
          '<button type="button" class="sm-seg-btn' + (layout === 'hardware_map' ? ' is-active' : '') + '" ' +
          'data-sm-layout="hardware_map" aria-pressed="' + (layout === 'hardware_map' ? 'true' : 'false') + '">1:1 XL-7 Map</button>' +
          '</div>';
      } else if (bindingCount > 0) {
        layoutHtml =
          '<span class="sm-hdr-badge" title="External MIDI knob bindings active">' +
          'Controller Map (' + bindingCount + ')' +
          '</span>';
      }

      var themeOpts = '';
      for (var t = 0; t < SM.THEMES.length; t++) {
        var th = SM.THEMES[t];
        themeOpts +=
          '<option value="' + escapeHtml(th.id) + '"' + (th.id === theme ? ' selected' : '') + '>' +
          escapeHtml(th.name) +
          '</option>';
      }

      headerEl.innerHTML =
        '<div class="sm-header-group sm-header-left">' +
          '<span class="sm-brand"><span class="sm-brand-dot" aria-hidden="true"></span>SynthMod</span>' +
          '<div class="sm-seg" role="group" aria-label="Active Synthesizer">' + synthBtns + '</div>' +
        '</div>' +
        '<div class="sm-header-group sm-header-mid">' +
          layoutHtml +
        '</div>' +
        '<div class="sm-header-group sm-header-right">' +
          '<label class="sm-sr-only" for="sm-theme-select">Visual Theme</label>' +
          '<select id="sm-theme-select" class="sm-header-select" data-sm-theme-select>' + themeOpts + '</select>' +
          '<div class="sm-seg" role="group" aria-label="Screen">' +
            '<button type="button" class="sm-seg-btn' + (screen === 'main' ? ' is-active' : '') + '" ' +
            'data-sm-screen="main" aria-pressed="' + (screen === 'main' ? 'true' : 'false') + '">Main</button>' +
            '<button type="button" class="sm-seg-btn' + (screen === 'utility' ? ' is-active' : '') + '" ' +
            'data-sm-screen="utility" aria-pressed="' + (screen === 'utility' ? 'true' : 'false') + '">Utility</button>' +
          '</div>' +
        '</div>';

      bindHeader();
    }

    function bindHeader() {
      var synthBtns = headerEl.querySelectorAll('[data-sm-synth]');
      for (var i = 0; i < synthBtns.length; i++) {
        synthBtns[i].addEventListener('click', function () {
          var nextId = this.getAttribute('data-sm-synth');
          store.selectSynth(nextId);
        });
      }

      var layoutBtns = headerEl.querySelectorAll('[data-sm-layout]');
      for (var j = 0; j < layoutBtns.length; j++) {
        layoutBtns[j].addEventListener('click', function () {
          var nextLayout = this.getAttribute('data-sm-layout');
          if (store.getScreen() !== 'main') {
            store.setScreen('main');
          }
          store.setLayout(nextLayout);
        });
      }

      var screenBtns = headerEl.querySelectorAll('[data-sm-screen]');
      for (var k = 0; k < screenBtns.length; k++) {
        screenBtns[k].addEventListener('click', function () {
          store.setScreen(this.getAttribute('data-sm-screen'));
        });
      }

      var themeSel = headerEl.querySelector('[data-sm-theme-select]');
      if (themeSel) {
        themeSel.addEventListener('change', function () {
          store.setTheme(this.value);
        });
      }
    }

    function unmountActiveStage() {
      if (activeStage && typeof activeStage.unmount === 'function') {
        try {
          activeStage.unmount();
        } catch (err) {
          /* Ignore unmount errors */
        }
      }
      activeStage = null;
      activeStageId = null;
    }

    function resolveStageId() {
      var synth = store.getSynth();
      var layout = store.getLayout();
      if (layout === 'hardware_map' && synth.hasHardwareMap && synth.hardwareMapId) {
        return synth.hardwareMapId;
      }
      return 'custom_grid';
    }

    function renderUtility() {
      if (!SM.Components || typeof SM.Components.renderUtilityHtml !== 'function') {
        stageRoot.innerHTML = '<div class="sm-panel">Utility components unavailable.</div>';
        return;
      }
      stageRoot.innerHTML = SM.Components.renderUtilityHtml(store, utilityUiState);
      if (typeof SM.Components.bindUtility === 'function') {
        SM.Components.bindUtility(stageRoot, store, utilityUiState, function () {
          if (store.getScreen() === 'utility') {
            renderUtility();
          }
        });
      }
    }

    function renderBody() {
      var screen = store.getScreen();
      var synth = store.getSynth();
      var layout = store.getLayout();
      var utilTab = store.getUtilityTab();

      if (screen === 'utility') {
        unmountActiveStage();
        if (lastScreen !== 'utility' || lastUtilityTab !== utilTab || lastSynthId !== synth.id || lastTheme !== store.getTheme()) {
          renderUtility();
        } else {
          renderUtility();
        }
        lastScreen = screen;
        lastSynthId = synth.id;
        lastLayout = layout;
        lastUtilityTab = utilTab;
        return;
      }

      var targetStageId = resolveStageId();
      var needsRemount = (
        lastScreen !== 'main' ||
        activeStageId !== targetStageId ||
        lastSynthId !== synth.id ||
        lastLayout !== layout
      );

      if (needsRemount) {
        unmountActiveStage();
        stageRoot.innerHTML = '';
        var factory = SM.Stages && SM.Stages.get(targetStageId);
        if (typeof factory === 'function') {
          activeStage = factory();
          activeStageId = targetStageId;
          if (activeStage && typeof activeStage.mount === 'function') {
            activeStage.mount(stageRoot, store);
          }
        } else {
          stageRoot.innerHTML =
            '<div class="sm-panel">Stage "' + escapeHtml(targetStageId) + '" is not registered.</div>';
        }
      } else if (activeStage && typeof activeStage.update === 'function') {
        activeStage.update(store);
      }

      lastScreen = screen;
      lastSynthId = synth.id;
      lastLayout = layout;
      lastUtilityTab = utilTab;
    }

    function renderToast() {
      if (!toastWrap) return;
      var t = store.getToast();
      if (!t || !t.message) {
        toastWrap.innerHTML = '';
        return;
      }
      toastWrap.innerHTML =
        '<div class="sm-toast" role="status">' +
          '<span class="sm-toast-msg">' + escapeHtml(t.message) + '</span>' +
          '<button type="button" class="sm-toast-close" data-sm-toast-close aria-label="Dismiss">&times;</button>' +
        '</div>';
      var btn = toastWrap.querySelector('[data-sm-toast-close]');
      if (btn) {
        btn.addEventListener('click', function () {
          store.clearToast();
        });
      }
    }

    function syncAll() {
      var prevTheme = lastTheme;
      applyTheme();
      renderHeader();
      if (store.getScreen() === 'utility') {
        var activeEl = document.activeElement;
        var isTypingSearch = activeEl && activeEl.hasAttribute && activeEl.hasAttribute('data-sm-util-search');
        if (!isTypingSearch || lastScreen !== 'utility' || lastUtilityTab !== store.getUtilityTab() || prevTheme !== lastTheme) {
          renderBody();
        }
      } else {
        renderBody();
      }
      renderToast();
    }

    store.subscribe(syncAll);
    syncAll();

    /* Expose store reference for optional debugging / live inspection */
    SM._store = store;
  }

  if (document.readyState === 'loading') {
    document.addEventListener('DOMContentLoaded', boot);
  } else {
    boot();
  }
})();
