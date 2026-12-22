/* Hardware Synth Interface — Minimal Top Bar & Stage Controller
 * 3-zone 1-line bezel bar:
 *   Left:   Dynamic Active Synth <select>
 *   Center: Compact [ Custom Grid | 1:1 Hardware ] layout toggle
 *   Right:  Optional Pin|Follow (when Hub connected) + Update Ready + [ Panel | Settings ]
 * Strict ES2017, zero modules, Safari 12-safe.
 */
(function () {
  'use strict';

  var SM = (window.SynthMod = window.SynthMod || {});

  function escapeHtml(str) {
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

  function mapHubInstToLocalId(hubInstId, profileId) {
    var s = String(hubInstId || '').toLowerCase();
    var p = String(profileId || '').toLowerCase();
    if (SM.SYNTHS && SM.SYNTHS[s]) return s;
    if (s.indexOf('xl7') !== -1 || p.indexOf('xl7') !== -1) return 'xl7';
    if (s.indexOf('p2000') !== -1 || s.indexOf('p2k') !== -1 || p.indexOf('proteus') !== -1) return 'p2000';
    if (s.indexOf('m1000') !== -1 || p.indexOf('matrix') !== -1) return 'm1000';
    if (s.indexOf('jv1080') !== -1 || s.indexOf('jv-1080') !== -1 || p.indexOf('jv1080') !== -1) return 'jv1080';
    if (s.indexOf('blofeld') !== -1 || p.indexOf('blofeld') !== -1) return 'blofeld';
    if (s.indexOf('rev2') !== -1 || p.indexOf('rev2') !== -1) return 'rev2';
    if (s.indexOf('tx81z') !== -1 || p.indexOf('tx81z') !== -1) return 'tx81z';
    return '';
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

    function collectSynthOptions() {
      if (typeof store.getOpenDevices === 'function') {
        return store.getOpenDevices();
      }
      var out = [];
      var keys = Object.keys(SM.SYNTHS || {});
      for (var i = 0; i < keys.length; i++) {
        var def = SM.SYNTHS[keys[i]];
        if (!def) continue;
        out.push({
          id: def.id,
          label: def.name || def.shortName || def.id,
          shortName: def.shortName || def.id,
          online: false,
          hasHardwareMap: Boolean(def.hasHardwareMap),
          controllerCount: 0
        });
      }
      return out;
    }

    function renderHeader() {
      var synth = store.getSynth();
      var screen = store.getScreen();
      var layout = store.getLayout();
      var bindingCount = countBindings();
      var diag = typeof store.getDiagnostics === 'function' ? store.getDiagnostics() : null;
      var isHub = Boolean(diag && diag.wsStatus === 'connected');

      var synthOpts = collectSynthOptions();
      var synthOptsHtml = '';
      for (var i = 0; i < synthOpts.length; i++) {
        var opt = synthOpts[i];
        var optText = (opt.online ? '● ' : '') + opt.label;
        if (!opt.hasHardwareMap && opt.controllerCount > 0) {
          optText += ' (Ctrl)';
        }
        synthOptsHtml +=
          '<option value="' + escapeHtml(opt.id) + '"' + (opt.id === synth.id ? ' selected' : '') + '>' +
            escapeHtml(optText) +
          '</option>';
      }
      synthOptsHtml += '<option value="__manage__">+ Manage Devices…</option>';

      var hasHw = Boolean(synth.hasHardwareMap);
      var gridActive = screen === 'main' && (!hasHw || layout === 'custom_grid');
      var hwActive = screen === 'main' && hasHw && layout === 'hardware_map';
      var settingsActive = screen === 'utility';
      var hwDisabledAttr = hasHw
        ? ''
        : ' disabled title="' + escapeHtml('No Hardware layout on ' + synth.shortName + ' — use Standard or bind a MIDI controller in Settings') + '"';

      var gearSvg =
        '<svg class="sm-gear-icon" width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">' +
          '<circle cx="12" cy="12" r="3"></circle>' +
          '<path d="M19.4 15a1.65 1.65 0 0 0 .33 1.82l.06.06a2 2 0 1 1-2.83 2.83l-.06-.06a1.65 1.65 0 0 0-1.82-.33 1.65 1.65 0 0 0-1 1.51V21a2 2 0 1 1-4 0v-.09A1.65 1.65 0 0 0 9 19.4a1.65 1.65 0 0 0-1.82.33l-.06.06a2 2 0 1 1-2.83-2.83l.06-.06a1.65 1.65 0 0 0 .33-1.82 1.65 1.65 0 0 0-1.51-1H3a2 2 0 1 1 0-4h.09A1.65 1.65 0 0 0 4.6 9a1.65 1.65 0 0 0-.33-1.82l-.06-.06a2 2 0 1 1 2.83-2.83l.06.06a1.65 1.65 0 0 0 1.82.33H9a1.65 1.65 0 0 0 1-1.51V3a2 2 0 1 1 4 0v.09a1.65 1.65 0 0 0 1 1.51 1.65 1.65 0 0 0 1.82-.33l.06-.06a2 2 0 1 1 2.83 2.83l-.06.06a1.65 1.65 0 0 0-.33 1.82V9c0 .66.26 1.3.73 1.77.47.47 1.11.73 1.77.73H21a2 2 0 1 1 0 4h-.09a1.65 1.65 0 0 0-1.51 1z"></path>' +
        '</svg>';

      var viewGroupHtml =
        '<div class="sm-seg" role="group" aria-label="View">' +
          '<button type="button" class="sm-seg-btn' + (gridActive ? ' is-active' : '') + '" ' +
            'data-sm-layout="custom_grid" aria-pressed="' + (gridActive ? 'true' : 'false') + '">Standard</button>' +
          '<button type="button" class="sm-seg-btn' + (hwActive ? ' is-active' : '') + '" ' +
            'data-sm-layout="hardware_map" aria-pressed="' + (hwActive ? 'true' : 'false') + '"' + hwDisabledAttr + '>Hardware</button>' +
          '<button type="button" class="sm-seg-btn sm-gear-btn' + (settingsActive ? ' is-active' : '') + '" ' +
            'data-sm-screen="settings" aria-label="Settings" title="Settings" aria-pressed="' + (settingsActive ? 'true' : 'false') + '">' +
            gearSvg +
          '</button>' +
        '</div>';

      var hubControlsHtml = '';
      if (!hasHw && bindingCount > 0) {
        hubControlsHtml +=
          '<span class="sm-hdr-badge" title="External MIDI knob bindings active">' +
            'Controller (' + bindingCount + ')' +
          '</span>';
      }
      if (isHub && typeof store.isFollowMode === 'function') {
        var isFollow = Boolean(store.isFollowMode());
        hubControlsHtml +=
          '<div class="sm-seg sm-follow-seg" role="group" aria-label="Follow Physical Touch">' +
            '<button type="button" class="sm-seg-btn' + (!isFollow ? ' is-active' : '') + '" ' +
              'data-sm-follow="0" aria-pressed="' + (!isFollow ? 'true' : 'false') + '">Pin</button>' +
            '<button type="button" class="sm-seg-btn' + (isFollow ? ' is-active' : '') + '" ' +
              'data-sm-follow="1" aria-pressed="' + (isFollow ? 'true' : 'false') + '">Follow</button>' +
          '</div>';
      }
      if (typeof store.isBundleUpdateAvailable === 'function' && store.isBundleUpdateAvailable()) {
        hubControlsHtml +=
          '<button type="button" class="sm-update-pill" data-sm-reload-ui="1" title="New UI bundle available on Hub">' +
            'Update Ready' +
          '</button>';
      }

      headerEl.innerHTML =
        '<div class="sm-header-group sm-header-left">' +
          '<select class="sm-header-select sm-synth-select" data-sm-synth-select aria-label="Active Device">' +
            synthOptsHtml +
          '</select>' +
        '</div>' +
        '<div class="sm-header-group sm-header-right">' +
          hubControlsHtml +
          viewGroupHtml +
        '</div>';

      bindHeader();
    }

    function bindHeader() {
      var synthSel = headerEl.querySelector('[data-sm-synth-select]');
      if (synthSel) {
        synthSel.addEventListener('change', function () {
          if (this.value === '__manage__') {
            this.value = store.getSynth().id;
            store.openUtility('synths');
            return;
          }
          store.selectSynth(this.value);
          if (store.getScreen() === 'utility') {
            store.setScreen('main');
          }
        });
      }

      var layoutBtns = headerEl.querySelectorAll('[data-sm-layout]');
      for (var j = 0; j < layoutBtns.length; j++) {
        layoutBtns[j].addEventListener('click', function () {
          if (this.disabled) return;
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
          var target = this.getAttribute('data-sm-screen');
          if (target === 'settings') {
            if (store.getScreen() === 'utility') {
              store.setScreen('main');
            } else {
              store.openUtility('settings');
            }
          } else {
            store.setScreen('main');
          }
        });
      }

      var followBtns = headerEl.querySelectorAll('[data-sm-follow]');
      for (var f = 0; f < followBtns.length; f++) {
        followBtns[f].addEventListener('click', function () {
          var nextFollow = this.getAttribute('data-sm-follow') === '1';
          if (typeof store.setFollowMode === 'function') {
            store.setFollowMode(nextFollow);
          }
        });
      }

      var reloadBtn = headerEl.querySelector('[data-sm-reload-ui]');
      if (reloadBtn) {
        reloadBtn.addEventListener('click', function () {
          if (typeof window !== 'undefined' && window.location && typeof window.location.reload === 'function') {
            window.location.reload();
          }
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
        stageRoot.innerHTML = '<div class="sm-panel">Settings view unavailable.</div>';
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
        renderUtility();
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
        var isTypingHub = activeEl && activeEl.hasAttribute && (
          activeEl.hasAttribute('data-sm-hub-url') || activeEl.hasAttribute('data-sm-hub-token')
        );
        if ((!isTypingSearch && !isTypingHub) || lastScreen !== 'utility' || lastUtilityTab !== store.getUtilityTab() || prevTheme !== lastTheme) {
          renderBody();
        }
      } else {
        renderBody();
      }
      renderToast();
    }

    store.subscribe(syncAll);
    syncAll();

    SM._store = store;
  }

  if (document.readyState === 'loading') {
    document.addEventListener('DOMContentLoaded', boot);
  } else {
    boot();
  }
})();
