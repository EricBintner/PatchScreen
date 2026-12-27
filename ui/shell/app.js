/* Hardware Synth Interface — Minimal Top Bar & Stage Controller
 * Clean 2-group 1-line bezel bar:
 *   Left:  Dynamic Active Synth <select> + compact status pill (Live / 1-Way / Demo / Pair Hub)
 *   Right: Optional N Mapped button + Lock View | Auto-Follow (when Hub live) + Update Ready + [ Standard | Hardware | Gear ]
 * Strict ES2017, zero modules, Safari 12-safe.
 */
(function () {
  'use strict';

  var SM = (window.PatchScreen = window.PatchScreen || {});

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

  function isEditableTarget(el) {
    if (!el || !el.tagName) return false;
    var tag = String(el.tagName).toUpperCase();
    if (tag === 'INPUT' || tag === 'TEXTAREA' || tag === 'SELECT') return true;
    if (el.isContentEditable) return true;
    return false;
  }

  function isTextInputElement(el) {
    if (!el || !el.tagName) return false;
    if (el.hasAttribute && el.hasAttribute('data-sm-keep-focus')) return true;
    var tag = String(el.tagName).toUpperCase();
    if (tag === 'TEXTAREA') return true;
    if (tag === 'INPUT') {
      var type = String(el.type || 'text').toLowerCase();
      return (
        type === 'text' ||
        type === 'search' ||
        type === 'number' ||
        type === 'password' ||
        type === 'url' ||
        type === 'email'
      );
    }
    return false;
  }

  function boot() {
    var headerEl = document.getElementById('sm-header');
    var stageRoot = document.getElementById('sm-stage-root');
    var toastWrap = document.getElementById('sm-toast-wrap');
    if (!headerEl || !stageRoot || typeof SM.createStore !== 'function') {
      return;
    }

    var drawerRoot = document.getElementById('sm-drawer-root');
    if (!drawerRoot) {
      var appEl = document.getElementById('sm-app');
      if (appEl && typeof document.createElement === 'function' && typeof appEl.appendChild === 'function') {
        drawerRoot = document.createElement('div');
        drawerRoot.id = 'sm-drawer-root';
        drawerRoot.className = 'sm-drawer-root';
        appEl.appendChild(drawerRoot);
      }
    }

    var store = SM.createStore();
    var utilityUiState = {
      searchQuery: '',
      tagFilter: '',
      patchSubTab: 'library'
    };
    var activeStageId = null;
    var activeStage = null;
    var lastScreen = null;
    var lastSynthId = null;
    var lastLayout = null;
    var lastUtilityTab = null;
    var lastTheme = null;
    var lastDrawerOpen = false;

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

    function formatReadinessLabel(synth) {
      var r = (synth && synth.readiness) || (synth && synth.storage && synth.storage.verification) || 'official_beta';
      if (r === 'full') return 'Full';
      if (r === 'official_beta') return 'Official Beta';
      if (r === 'storage_stub') return 'Storage Stub';
      if (r === 'draft') return 'Draft';
      return String(r);
    }

    function formatPanelFidelityLabel(synth) {
      var panel = (typeof store.getPanel === 'function' && synth) ? store.getPanel(synth.id) : null;
      var f = (panel && panel.verification && panel.verification.panel_fidelity)
        ? panel.verification.panel_fidelity
        : ((synth && synth.panelFidelity) || '');
      if (f === 'hardware_matched') return 'Hardware-Matched';
      if (f === 'visual_verified') return 'Visual-Verified';
      if (f === 'ai_draft') return 'AI Draft';
      return f ? String(f) : '';
    }

    function buildAxisTooltip(synth) {
      var proto = formatReadinessLabel(synth);
      var fidelity = formatPanelFidelityLabel(synth);
      if (fidelity) {
        return 'Protocol: ' + proto + ' · Panel: ' + fidelity;
      }
      return 'Protocol: ' + proto;
    }

    function renderStatusPill(synth, diag) {
      var wsStatus = diag && diag.wsStatus ? diag.wsStatus : 'offline';
      var axisTip = buildAxisTooltip(synth);
      if (wsStatus === 'connected') {
        var isOneWay = Boolean(synth.oneWay || store.confirmed === false);
        if (isOneWay) {
          return (
            '<span class="sm-status-pill is-oneway" role="status" title="' + escapeHtml('Connected (send-only — synth does not report back) · ' + axisTip) + '">' +
              '<span class="sm-status-dot" aria-hidden="true"></span>1-Way' +
            '</span>'
          );
        }
        return (
          '<span class="sm-status-pill is-live" role="status" title="' + escapeHtml('Connected to Desktop Hub (two-way) · ' + axisTip) + '">' +
            '<span class="sm-status-dot" aria-hidden="true"></span>Live' +
          '</span>'
        );
      }
      if (wsStatus === 'reconnecting' || wsStatus === 'connecting') {
        return (
          '<span class="sm-status-pill is-warn" role="status" title="' + escapeHtml('Reconnecting to Desktop Hub · ' + axisTip) + '">' +
            '<span class="sm-status-dot" aria-hidden="true"></span>Reconnecting…' +
          '</span>'
        );
      }
      if (wsStatus === 'unauthorized') {
        return (
          '<button type="button" class="sm-status-pill is-warn" data-sm-open-settings="1" ' +
            'title="' + escapeHtml('Pairing needed — open Settings to connect your Desktop Hub · ' + axisTip) + '">' +
            '<span class="sm-status-dot" aria-hidden="true"></span>Pair Hub' +
          '</button>'
        );
      }
      return (
        '<button type="button" class="sm-status-pill is-demo" data-sm-open-settings="1" ' +
          'title="' + escapeHtml('Running in offline Demo mode — click to connect your Desktop Hub · ' + axisTip) + '">' +
          '<span class="sm-status-dot" aria-hidden="true"></span>Demo' +
        '</button>'
      );
    }

    /* `keepSelect`: the synth <select> has focus (its native picker may be open, or the user just
     * picked from it and focus stayed there). Replacing that node would close the picker and drop
     * focus, so leave it in place and rebuild everything around it — status pill, view tabs,
     * follow switch, gear — so the header never shows the previous synth's controls. */
    function renderHeader(keepSelect) {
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
        synthOptsHtml +=
          '<option value="' + escapeHtml(opt.id) + '"' + (opt.id === synth.id ? ' selected' : '') + '>' +
            escapeHtml(optText) +
          '</option>';
      }
      synthOptsHtml += '<option value="__manage__">+ Manage Synths…</option>';

      var hasHw = typeof store.hasHardwarePanel === 'function'
        ? Boolean(store.hasHardwarePanel(synth.id))
        : Boolean(synth.hasHardwareMap);
      var isMulti = Boolean(synth.multitimbral);
      var settingsActive = screen === 'utility';
      var views = [{ id: 'custom_grid', label: 'Standard', tip: 'Standard control panel · ' + buildAxisTooltip(synth) }];
      if (hasHw) {
        views.push({ id: 'hardware_map', label: 'Hardware', tip: 'Hardware faceplate · ' + buildAxisTooltip(synth) });
      }
      if (isMulti) {
        views.push({ id: 'multi_mixer', label: 'Mixer', tip: 'Multitimbral part mixer · ' + buildAxisTooltip(synth) });
      }

      var tabsHtml = '';
      if (views.length > 1) {
        var tabItems = '';
        for (var vi = 0; vi < views.length; vi++) {
          var v = views[vi];
          var vActive = (screen === 'main' && layout === v.id) || (screen === 'main' && v.id === 'custom_grid' && layout !== 'hardware_map' && layout !== 'multi_mixer');
          if (v.id === 'hardware_map' && !hasHw) vActive = false;
          if (v.id === 'multi_mixer' && !isMulti) vActive = false;
          tabItems +=
            '<button type="button" class="sm-console-tab' + (vActive ? ' is-active' : '') + '" ' +
              'data-sm-layout="' + escapeHtml(v.id) + '" ' +
              'title="' + escapeHtml(v.tip) + '" ' +
              'aria-pressed="' + (vActive ? 'true' : 'false') + '">' +
              escapeHtml(v.label) +
            '</button>';
        }
        tabsHtml = '<nav class="sm-console-tabs" aria-label="View">' + tabItems + '</nav>';
      }

      var gearSvg =
        '<svg class="sm-gear-icon" width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">' +
          '<circle cx="12" cy="12" r="3"></circle>' +
          '<path d="M19.4 15a1.65 1.65 0 0 0 .33 1.82l.06.06a2 2 0 1 1-2.83 2.83l-.06-.06a1.65 1.65 0 0 0-1.82-.33 1.65 1.65 0 0 0-1 1.51V21a2 2 0 1 1-4 0v-.09A1.65 1.65 0 0 0 9 19.4a1.65 1.65 0 0 0-1.82.33l-.06.06a2 2 0 1 1-2.83-2.83l.06-.06a1.65 1.65 0 0 0 .33-1.82 1.65 1.65 0 0 0-1.51-1H3a2 2 0 1 1 0-4h.09A1.65 1.65 0 0 0 4.6 9a1.65 1.65 0 0 0-.33-1.82l-.06-.06a2 2 0 1 1 2.83-2.83l.06.06a1.65 1.65 0 0 0 1.82.33H9a1.65 1.65 0 0 0 1-1.51V3a2 2 0 1 1 4 0v.09a1.65 1.65 0 0 0 1 1.51 1.65 1.65 0 0 0 1.82-.33l.06-.06a2 2 0 1 1 2.83 2.83l-.06.06a1.65 1.65 0 0 0-.33 1.82V9c0 .66.26 1.3.73 1.77.47.47 1.11.73 1.77.73H21a2 2 0 1 1 0 4h-.09a1.65 1.65 0 0 0-1.51 1z"></path>' +
        '</svg>';

      var gearHtml =
        '<button type="button" class="sm-icon-btn sm-gear-btn' + (settingsActive ? ' is-active' : '') + '" ' +
          'data-sm-screen="settings" aria-label="Setup" title="Setup &amp; Diagnostics" aria-pressed="' + (settingsActive ? 'true' : 'false') + '">' +
          gearSvg +
        '</button>';

      var viewGroupHtml = tabsHtml + gearHtml;

      var hubControlsHtml = '';
      if (!hasHw && bindingCount > 0) {
        hubControlsHtml +=
          '<button type="button" class="sm-hdr-badge sm-hdr-badge-btn" data-sm-open-synths="1" title="Manage external MIDI controller bindings">' +
            bindingCount + ' Mapped' +
          '</button>';
      }
      if (isHub && typeof store.isFollowMode === 'function') {
        var isFollow = Boolean(store.isFollowMode());
        hubControlsHtml +=
          '<div class="sm-seg sm-follow-seg" role="group" aria-label="View Follow Mode">' +
            '<button type="button" class="sm-seg-btn' + (!isFollow ? ' is-active' : '') + '" ' +
              'data-sm-follow="0" aria-pressed="' + (!isFollow ? 'true' : 'false') + '" ' +
              'title="Keep this synth locked on screen">Lock View</button>' +
            '<button type="button" class="sm-seg-btn' + (isFollow ? ' is-active' : '') + '" ' +
              'data-sm-follow="1" aria-pressed="' + (isFollow ? 'true' : 'false') + '" ' +
              'title="Automatically follow whichever synth you touch">Auto-Follow</button>' +
          '</div>';
      }
      if (typeof store.isBundleUpdateAvailable === 'function' && store.isBundleUpdateAvailable()) {
        hubControlsHtml +=
          '<button type="button" class="sm-update-pill" data-sm-reload-ui="1" title="Update ready — click to reload">' +
            'Update ready' +
          '</button>';
      }

      var pillHtml = renderStatusPill(synth, diag);
      var rightHtml = hubControlsHtml + viewGroupHtml;

      var liveSel = keepSelect && typeof headerEl.querySelector === 'function'
        ? headerEl.querySelector('[data-sm-synth-select]')
        : null;
      var liveRight = liveSel ? headerEl.querySelector('.sm-header-right') : null;
      if (liveSel && liveRight && liveSel.parentNode && typeof liveSel.insertAdjacentHTML === 'function') {
        var leftGroup = liveSel.parentNode;
        while (liveSel.nextSibling) {
          leftGroup.removeChild(liveSel.nextSibling);
        }
        liveSel.insertAdjacentHTML('afterend', pillHtml);
        /* Another screen or Auto-Follow may have changed the synth while the select was focused. */
        if (liveSel.value !== synth.id && liveSel.value !== '__manage__') {
          liveSel.value = synth.id;
        }
        liveRight.innerHTML = rightHtml;
        bindHeaderControls();
        return;
      }

      headerEl.innerHTML =
        '<div class="sm-header-group sm-header-left">' +
          '<select class="sm-header-select sm-synth-select" data-sm-synth-select aria-label="Active Synth">' +
            synthOptsHtml +
          '</select>' +
          pillHtml +
        '</div>' +
        '<div class="sm-header-group sm-header-right">' +
          rightHtml +
        '</div>';

      bindSynthSelect();
      bindHeaderControls();
    }

    function bindSynthSelect() {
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
    }

    /* Binds every header control except the synth <select>; safe to call after a partial
     * re-render because those nodes are always freshly created. */
    function bindHeaderControls() {
      var statusSettingsBtn = headerEl.querySelector('[data-sm-open-settings]');
      if (statusSettingsBtn) {
        statusSettingsBtn.addEventListener('click', function () {
          store.openUtility('settings');
        });
      }

      var mappedBtn = headerEl.querySelector('[data-sm-open-synths]');
      if (mappedBtn) {
        mappedBtn.addEventListener('click', function () {
          store.openUtility('synths');
        });
      }

      var layoutBtns = headerEl.querySelectorAll('[data-sm-layout]');
      for (var j = 0; j < layoutBtns.length; j++) {
        layoutBtns[j].addEventListener('click', function () {
          var nextLayout = this.getAttribute('data-sm-layout');
          if (nextLayout === 'hardware_map' && !store.getSynth().hasHardwareMap) {
            var msg = store.getSynth().shortName + ' has no front-panel knob layout — use Standard view with MIDI Learn.';
            if (typeof store.showToast === 'function') {
              store.showToast(msg);
            }
            return;
          }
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
              store.openUtility('setup');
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
      var hasHw = typeof store.hasHardwarePanel === 'function'
        ? Boolean(store.hasHardwarePanel(synth.id))
        : Boolean(synth.hasHardwareMap);
      if (layout === 'multi_mixer' && synth.multitimbral) {
        return 'multi_mixer';
      }
      if (layout === 'hardware_map' && hasHw) {
        return synth.hardwareMapId || 'panel_renderer';
      }
      return 'custom_grid';
    }

    function renderDrawer() {
      if (!drawerRoot) return;
      var open = typeof store.isPatchDrawerOpen === 'function' && store.isPatchDrawerOpen();
      if (!open || !SM.Components || typeof SM.Components.renderPatchDrawerHtml !== 'function') {
        if (lastDrawerOpen || drawerRoot.innerHTML) {
          drawerRoot.innerHTML = '';
        }
        lastDrawerOpen = false;
        return;
      }
      if (!lastDrawerOpen && typeof store.getPatchDrawerSubTab === 'function') {
        utilityUiState.patchSubTab = store.getPatchDrawerSubTab();
      }
      drawerRoot.innerHTML =
        '<div class="sm-drawer-backdrop" data-sm-drawer-backdrop="1" aria-hidden="true"></div>' +
        '<aside class="sm-patch-drawer" role="dialog" aria-label="Patch Library">' +
          SM.Components.renderPatchDrawerHtml(store, utilityUiState) +
        '</aside>';
      lastDrawerOpen = true;

      var backdrop = drawerRoot.querySelector('[data-sm-drawer-backdrop]');
      if (backdrop) {
        backdrop.addEventListener('click', function () {
          if (typeof store.closePatchDrawer === 'function') {
            store.closePatchDrawer();
          }
        });
      }
      if (typeof SM.Components.bindPatchDrawer === 'function') {
        SM.Components.bindPatchDrawer(drawerRoot, store, utilityUiState, function () {
          if (typeof store.isPatchDrawerOpen === 'function' && store.isPatchDrawerOpen()) {
            renderDrawer();
          }
        });
      }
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
            '<div class="sm-panel">This view couldn\'t load. Switch to Standard view or reload.</div>';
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
      var cls = 'sm-toast' + (t.kind === 'warn' ? ' is-warn' : '');
      var redoHtml = (t.canRedo && typeof store.redo === 'function')
        ? '<button type="button" class="sm-toast-action" data-sm-toast-redo="1">Redo</button>'
        : '';
      toastWrap.innerHTML =
        '<div class="' + cls + '" role="status">' +
          '<span class="sm-toast-msg">' + escapeHtml(t.message) + '</span>' +
          redoHtml +
          '<button type="button" class="sm-toast-close" data-sm-toast-close aria-label="Dismiss">&times;</button>' +
        '</div>';
      var redoBtn = toastWrap.querySelector('[data-sm-toast-redo]');
      if (redoBtn) {
        redoBtn.addEventListener('click', function () {
          store.redo();
        });
      }
      var btn = toastWrap.querySelector('[data-sm-toast-close]');
      if (btn) {
        btn.addEventListener('click', function () {
          store.clearToast();
        });
      }
    }

    function syncAll() {
      var prevTheme = lastTheme;
      var screen = store.getScreen();
      var utilTab = store.getUtilityTab();
      var synth = store.getSynth();
      var layout = store.getLayout();
      var activeEl = document.activeElement;
      var isDragging = Boolean(typeof store.hasActiveGesture === 'function' && store.hasActiveGesture());
      var headerSelectFocused = Boolean(
        activeEl &&
        activeEl.tagName &&
        String(activeEl.tagName).toUpperCase() === 'SELECT' &&
        headerEl.contains &&
        headerEl.contains(activeEl)
      );
      applyTheme();
      if (!isDragging) {
        renderHeader(headerSelectFocused);
      }
      if (screen === 'utility') {
        var insideStage = activeEl && stageRoot.contains && stageRoot.contains(activeEl);
        var keepFocus = Boolean(insideStage && isTextInputElement(activeEl));
        var sameContext = (lastScreen === 'utility' && lastUtilityTab === utilTab && prevTheme === lastTheme);
        if (!keepFocus || !sameContext) {
          renderBody();
        }
      } else {
        var targetStageId = resolveStageId();
        var sameMainStage = (
          lastScreen === 'main' &&
          activeStageId === targetStageId &&
          lastSynthId === synth.id &&
          lastLayout === layout &&
          prevTheme === lastTheme
        );
        if (isDragging && sameMainStage && activeStage) {
          if (typeof activeStage.updateLive === 'function') {
            activeStage.updateLive(store);
          }
        } else {
          renderBody();
        }
      }
      var insideDrawer = drawerRoot && activeEl && drawerRoot.contains && drawerRoot.contains(activeEl);
      var keepDrawerFocus = Boolean(insideDrawer && isTextInputElement(activeEl) && lastDrawerOpen && store.isPatchDrawerOpen && store.isPatchDrawerOpen() && prevTheme === lastTheme);
      if (!keepDrawerFocus && !isDragging) {
        renderDrawer();
      }
      renderToast();
    }

    if (typeof document.addEventListener === 'function') {
      document.addEventListener('keydown', function (ev) {
        if (!ev) return;
        var key = String(ev.key || '').toLowerCase();
        if (key === 'escape') {
          if (typeof store.isPatchDrawerOpen === 'function' && store.isPatchDrawerOpen()) {
            ev.preventDefault();
            store.closePatchDrawer();
          }
          return;
        }
        var mod = ev.metaKey || ev.ctrlKey;
        if (!mod || ev.altKey) return;
        if (key !== 'z') return;
        if (isEditableTarget(ev.target || document.activeElement)) return;
        if (ev.shiftKey) {
          if (typeof store.redo === 'function' && (!store.canRedo || store.canRedo())) {
            ev.preventDefault();
            store.redo();
          }
        } else {
          if (typeof store.undo === 'function') {
            ev.preventDefault();
            store.undo();
          }
        }
      });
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
