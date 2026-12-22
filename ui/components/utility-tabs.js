(function (window) {
  'use strict';

  var SynthMod = window.SynthMod = window.SynthMod || {};
  var Components = SynthMod.Components = SynthMod.Components || {};

  var MOOD_TAGS = ['Acid', 'Warm', 'Bass', 'Pad', 'Lead', 'Analog', 'Airy', 'Z-Plane'];

  function escapeHtml(value) {
    if (value === null || value === undefined) {
      return '';
    }
    return String(value)
      .replace(/&/g, '&amp;')
      .replace(/</g, '&lt;')
      .replace(/>/g, '&gt;')
      .replace(/"/g, '&quot;')
      .replace(/'/g, '&#39;');
  }

  function hasTag(list, tag) {
    if (!list || !list.length) {
      return false;
    }
    var target = String(tag).toLowerCase();
    var i;
    for (i = 0; i < list.length; i++) {
      if (String(list[i]).toLowerCase() === target) {
        return true;
      }
    }
    return false;
  }

  function getAllSynths() {
    var map = SynthMod.SYNTHS || {};
    var order = ['xl7', 'p2000', 'm1000'];
    var list = [];
    var seen = {};
    var i;
    var k;
    for (i = 0; i < order.length; i++) {
      k = order[i];
      if (map[k]) {
        list.push(map[k]);
        seen[k] = true;
      }
    }
    var keys = Object.keys(map);
    for (i = 0; i < keys.length; i++) {
      k = keys[i];
      if (!seen[k] && map[k]) {
        list.push(map[k]);
      }
    }
    return list;
  }

  function filterPatches(patches, searchQuery, tagFilter) {
    var q = searchQuery ? String(searchQuery).replace(/^\s+|\s+$/g, '').toLowerCase() : '';
    var tag = tagFilter ? String(tagFilter).toLowerCase() : '';
    var out = [];
    var i;
    var p;
    var tags;
    var hay;
    for (i = 0; i < patches.length; i++) {
      p = patches[i];
      tags = Array.isArray(p.tags) ? p.tags : [];
      if (tag && !hasTag(tags, tag)) {
        continue;
      }
      if (q) {
        hay = (String(p.name || '') + ' ' + String(p.bank || '') + ' ' + tags.join(' ')).toLowerCase();
        if (hay.indexOf(q) === -1) {
          continue;
        }
      }
      out.push(p);
    }
    return out;
  }

  function renderPatchCardsHtml(ps, searchQuery, tagFilter) {
    var matches = filterPatches(ps.patches || [], searchQuery, tagFilter);
    if (!matches.length) {
      return '' +
        '<div class="sm-empty-state">' +
        '<p class="sm-empty-title">No patches match those filters.</p>' +
        '<button type="button" class="sm-btn" data-sm-util-clear-filters="1">Clear Filters</button>' +
        '</div>';
    }

    var cards = '';
    var i;
    var p;
    var isCurrent;
    var tagsHtml;
    var j;
    var tags;
    var labelKeys;
    var customCount;

    for (i = 0; i < matches.length; i++) {
      p = matches[i];
      isCurrent = p.id === ps.patchId;
      tags = Array.isArray(p.tags) ? p.tags : [];
      tagsHtml = '';
      for (j = 0; j < tags.length; j++) {
        tagsHtml += '<span class="sm-mini-tag">' + escapeHtml(tags[j]) + '</span>';
      }
      labelKeys = p.labels ? Object.keys(p.labels) : [];
      customCount = labelKeys.length;

      cards += '' +
        '<article class="sm-util-patch-card' + (isCurrent ? ' is-active' : '') + '">' +
        '<div class="sm-util-patch-head">' +
        '<div>' +
        '<h3 class="sm-util-patch-name">' + escapeHtml(p.name) + '</h3>' +
        '<span class="sm-util-patch-bank">' + escapeHtml(p.bank || 'User') + '</span>' +
        '</div>' +
        (isCurrent ? '<span class="sm-active-pill">Loaded</span>' : '') +
        '</div>' +
        '<div class="sm-util-patch-tags">' + tagsHtml + '</div>' +
        '<div class="sm-util-patch-foot">' +
        '<span class="sm-util-patch-meta">' + (customCount > 0 ? (customCount + ' custom label' + (customCount === 1 ? '' : 's')) : 'Default labels') + '</span>' +
        '<button type="button" class="sm-btn' + (isCurrent ? '' : ' sm-btn-primary') + '" data-sm-util-load="' + escapeHtml(p.id) + '">' +
        (isCurrent ? 'Open Main' : 'Load') +
        '</button>' +
        '</div>' +
        '</article>';
    }

    return '<div class="sm-patch-grid">' + cards + '</div>';
  }

  function renderPatchesTabHtml(store, uiState) {
    var ps = store.getPatchState() || { patches: [], patchId: '' };
    var searchQuery = uiState.searchQuery || '';
    var tagFilter = uiState.tagFilter || '';

    var tagChips = '<button type="button" class="sm-tag-chip' + (!tagFilter ? ' is-active' : '') + '" ' +
      'data-sm-util-tag="" aria-pressed="' + (!tagFilter ? 'true' : 'false') + '">All</button>';
    var i;
    var active;
    for (i = 0; i < MOOD_TAGS.length; i++) {
      active = tagFilter.toLowerCase() === MOOD_TAGS[i].toLowerCase();
      tagChips += '<button type="button" class="sm-tag-chip' + (active ? ' is-active' : '') + '" ' +
        'data-sm-util-tag="' + escapeHtml(MOOD_TAGS[i]) + '" aria-pressed="' + (active ? 'true' : 'false') + '">' +
        escapeHtml(MOOD_TAGS[i]) + '</button>';
    }

    return '' +
      '<div class="sm-util-panel">' +
      '<div class="sm-util-search-bar">' +
      '<input type="search" class="sm-text-input sm-util-search-input" data-sm-util-search="1" ' +
      'value="' + escapeHtml(searchQuery) + '" placeholder="Search patches by name, bank, or mood tag…" ' +
      'aria-label="Search patches" />' +
      '<div class="sm-tag-chip-row">' + tagChips + '</div>' +
      '</div>' +
      '<div data-sm-util-patch-results="1">' +
      renderPatchCardsHtml(ps, searchQuery, tagFilter) +
      '</div>' +
      '</div>';
  }

  function renderCCOptionsHtml(selectedCC) {
    var html = '<option value=""' + (selectedCC === null || selectedCC === undefined ? ' selected="selected"' : '') + '>Unassigned</option>';
    var cc;
    var sel;
    for (cc = 0; cc <= 127; cc++) {
      sel = (selectedCC !== null && selectedCC !== undefined && Number(selectedCC) === cc) ? ' selected="selected"' : '';
      html += '<option value="' + cc + '"' + sel + '>CC ' + cc + '</option>';
    }
    return html;
  }

  function renderSynthsTabHtml(store) {
    var activeSynth = store.getSynth() || { id: 'xl7', controls: [] };
    var synths = getAllSynths();
    var bindings = (typeof store.getControllerBindings === 'function')
      ? (store.getControllerBindings() || {})
      : {};
    var learnOn = typeof store.isLearnMode === 'function' ? Boolean(store.isLearnMode()) : false;

    var cardsHtml = '';
    var i;
    var s;
    var isActive;
    var mapBadge;
    var archText;
    for (i = 0; i < synths.length; i++) {
      s = synths[i];
      isActive = s.id === activeSynth.id;
      mapBadge = s.hasHardwareMap ? '1:1 Hardware Map + Custom Grid' : 'Custom Grid Only';
      archText = s.multitimbral
        ? ((s.parts ? s.parts.length : 16) + ' Parts · ' + (s.layers ? s.layers.length : 4) + ' Layers')
        : '1 Part · 1-Way SysEx';
      cardsHtml += '' +
        '<article class="sm-util-synth-card' + (isActive ? ' is-active' : '') + '">' +
        '<div class="sm-util-synth-head">' +
        '<div>' +
        '<h3 class="sm-util-synth-name">' + escapeHtml(s.name) + '</h3>' +
        '<span class="sm-util-synth-meta">' + escapeHtml(archText) + '</span>' +
        '</div>' +
        (isActive ? '<span class="sm-active-pill">Active</span>' : '') +
        '</div>' +
        '<div class="sm-util-synth-tags">' +
        '<span class="sm-mini-tag">' + escapeHtml(mapBadge) + '</span>' +
        (s.badge ? '<span class="sm-mini-tag">' + escapeHtml(s.badge) + '</span>' : '') +
        '</div>' +
        (s.note ? '<p class="sm-util-synth-note">' + escapeHtml(s.note) + '</p>' : '') +
        '<div class="sm-util-synth-foot">' +
        '<button type="button" class="sm-btn' + (isActive ? '' : ' sm-btn-primary') + '" data-sm-util-synth="' + escapeHtml(s.id) + '">' +
        (isActive ? 'Selected' : 'Select Synth') +
        '</button>' +
        '</div>' +
        '</article>';
    }

    var controls = activeSynth.controls || [];
    var rowsHtml = '';
    var c;
    var boundCC;
    var curLabel;
    var renamedMark;
    for (i = 0; i < controls.length; i++) {
      c = controls[i];
      boundCC = (bindings[c.index] !== undefined && bindings[c.index] !== null && bindings[c.index] !== '')
        ? Number(bindings[c.index])
        : null;
      curLabel = typeof store.getControlName === 'function' ? store.getControlName(c.index) : c.defaultLabel;
      renamedMark = (curLabel !== c.defaultLabel)
        ? ' <span class="sm-table-default">(' + escapeHtml(c.defaultLabel) + ')</span>'
        : '';

      rowsHtml += '' +
        '<tr>' +
        '<td class="sm-td-num">' + (c.index + 1) + '</td>' +
        '<td class="sm-td-name">' + escapeHtml(curLabel) + renamedMark + '</td>' +
        '<td class="sm-td-mono">' + escapeHtml(c.addr || ('CC ' + c.cc)) + '</td>' +
        '<td class="sm-td-bind">' +
        '<select class="sm-cc-select" data-sm-cc-select="' + c.index + '" aria-label="External CC for ' + escapeHtml(curLabel) + '">' +
        renderCCOptionsHtml(boundCC) +
        '</select>' +
        '</td>' +
        '<td class="sm-td-actions">' +
        '<button type="button" class="sm-btn sm-btn-sm" data-sm-cc-sim="' + c.index + '" title="Simulate incoming CC message">Sim CC</button>' +
        '<button type="button" class="sm-btn sm-btn-sm sm-btn-ghost" data-sm-cc-clear="' + c.index + '"' +
        (boundCC === null ? ' disabled="disabled"' : '') + '>Clear</button>' +
        '</td>' +
        '</tr>';
    }

    return '' +
      '<div class="sm-util-panel">' +
      '<div class="sm-synth-grid">' + cardsHtml + '</div>' +
      '<div class="sm-boundary-note">' +
      '<strong>DAW Boundary:</strong> Notes, drum pads, and sequencing stay in the DAW. ' +
      'Knobs, faders, custom naming, and patch recall live here.' +
      '</div>' +
      '<section class="sm-midi-bind-panel" aria-label="2nd MIDI Knob-Controller Binding">' +
      '<div class="sm-midi-bind-head">' +
      '<div>' +
      '<h3 class="sm-section-title">2nd MIDI Knob-Controller Binding (' + escapeHtml(activeSynth.shortName || activeSynth.name) + ')</h3>' +
      '<p class="sm-section-sub">Pair any external desk knob box so knobless racks get direct hands-on control.</p>' +
      '</div>' +
      '<div class="sm-midi-bind-actions">' +
      '<button type="button" class="sm-btn' + (learnOn ? ' sm-btn-primary' : '') + '" data-sm-cc-learn-toggle="1">' +
      (learnOn ? 'Learn Mode: On' : 'Learn Mode') +
      '</button>' +
      '<button type="button" class="sm-btn" data-sm-cc-preset8="1">Bind 8-Knob Box (CC 16–23)</button>' +
      '<button type="button" class="sm-btn sm-btn-ghost" data-sm-cc-clear-all="1">Clear All</button>' +
      '</div>' +
      '</div>' +
      '<div class="sm-table-scroll">' +
      '<table class="sm-data-table">' +
      '<thead><tr>' +
      '<th>#</th><th>Control Name</th><th>Synth Addr</th><th>External CC</th><th>Actions</th>' +
      '</tr></thead>' +
      '<tbody>' + rowsHtml + '</tbody>' +
      '</table>' +
      '</div>' +
      '</section>' +
      '</div>';
  }

  function formatFrameHex(buffer) {
    if (!buffer || !buffer.byteLength) {
      return { ok: false, len: 0, headerOk: false, hex: '—' };
    }
    var bytes = new Uint8Array(buffer);
    var parts = [];
    var i;
    var hex;
    for (i = 0; i < bytes.length; i++) {
      hex = bytes[i].toString(16).toUpperCase();
      if (hex.length < 2) {
        hex = '0' + hex;
      }
      parts.push(hex);
    }
    return {
      ok: bytes.length === 12 && bytes[0] === 0x53,
      len: bytes.length,
      headerOk: bytes[0] === 0x53,
      hex: parts.join(' ')
    };
  }

  function renderDiagnosticsTabHtml(store) {
    var d = (typeof store.getDiagnostics === 'function')
      ? (store.getDiagnostics() || {})
      : {};
    var instSlot = store.instSlot || 0;
    var activePart = store.activePart || 1;
    var sampleVal = typeof store.getParamValue === 'function' ? store.getParamValue(0) : 0;
    var buf = (typeof store.encodeFrame0x53 === 'function')
      ? store.encodeFrame0x53(instSlot, activePart, 0, sampleVal)
      : null;
    var check = formatFrameHex(buf);

    var log = (typeof store.getBroadcastLog === 'function')
      ? (store.getBroadcastLog() || [])
      : [];
    var logRows = '';
    var i;
    var entry;
    var tsText;
    for (i = 0; i < log.length && i < 12; i++) {
      entry = log[i];
      tsText = entry.ts ? String(entry.ts) : '—';
      logRows += '' +
        '<tr>' +
        '<td class="sm-td-mono">' + escapeHtml(tsText) + '</td>' +
        '<td>' + escapeHtml(entry.synthId || '') + '</td>' +
        '<td><strong>' + escapeHtml(entry.label || '') + '</strong></td>' +
        '<td class="sm-td-mono">' + escapeHtml(entry.dawTarget || ('Slot ' + entry.slot)) + '</td>' +
        '<td class="sm-td-mono">' + escapeHtml(entry.oscPath || '') + '</td>' +
        '</tr>';
    }
    if (!logRows) {
      logRows = '<tr><td colspan="5" class="sm-td-empty">No broadcast events yet. Click any control label on the Main screen to rename and broadcast.</td></tr>';
    }

    return '' +
      '<div class="sm-util-panel">' +
      '<div class="sm-diag-grid">' +
      '<div class="sm-diag-card"><span class="sm-diag-k">Hub Mode</span><span class="sm-diag-v">' + escapeHtml(d.mode || 'Demo') + '</span></div>' +
      '<div class="sm-diag-card"><span class="sm-diag-k">WebSocket URL</span><span class="sm-diag-v sm-td-mono">' + escapeHtml(d.wsUrl || 'ws://127.0.0.1:48100/v1/ws') + '</span></div>' +
      '<div class="sm-diag-card"><span class="sm-diag-k">WS Status</span><span class="sm-diag-v">' + escapeHtml(d.wsStatus || 'Offline (Demo)') + '</span></div>' +
      '<div class="sm-diag-card"><span class="sm-diag-k">Q2 Wire Rate</span><span class="sm-diag-v sm-td-mono">' + escapeHtml(String(d.q2BytesPerSec !== undefined ? d.q2BytesPerSec : 0)) + ' B/s</span></div>' +
      '<div class="sm-diag-card"><span class="sm-diag-k">Echo Window</span><span class="sm-diag-v sm-td-mono">' + escapeHtml(String(d.echoWindowMs !== undefined ? d.echoWindowMs : 0)) + ' ms</span></div>' +
      '<div class="sm-diag-card"><span class="sm-diag-k">TX / RX Frames</span><span class="sm-diag-v sm-td-mono">' + escapeHtml(String(d.txCount || 0)) + ' / ' + escapeHtml(String(d.rxCount || 0)) + '</span></div>' +
      '</div>' +
      '<section class="sm-codec-card" aria-label="0x53 Binary Codec Self-Check">' +
      '<div class="sm-codec-head">' +
      '<div>' +
      '<h3 class="sm-section-title">0x53 12-Byte Codec Self-Check</h3>' +
      '<p class="sm-section-sub">Frame for slot ' + instSlot + ', part ' + activePart + ', param 0, value ' + sampleVal + '</p>' +
      '</div>' +
      '<div class="sm-codec-actions">' +
      '<span class="sm-codec-status ' + (check.ok ? 'is-ok' : 'is-err') + '">' +
      (check.ok ? 'PASS · 12 bytes' : 'CHECK FAILED') +
      '</span>' +
      '<button type="button" class="sm-btn" data-sm-diag-check="1">Re-verify</button>' +
      '</div>' +
      '</div>' +
      '<div class="sm-codec-hex sm-td-mono">' + escapeHtml(check.hex) + '</div>' +
      '</section>' +
      '<section class="sm-log-card" aria-label="Recent Broadcast Event Log">' +
      '<h3 class="sm-section-title">Recent Name Broadcast Log</h3>' +
      '<div class="sm-table-scroll">' +
      '<table class="sm-data-table">' +
      '<thead><tr><th>Time</th><th>Synth</th><th>Label</th><th>DAW Slot</th><th>MIDI-CI / OSC</th></tr></thead>' +
      '<tbody>' + logRows + '</tbody>' +
      '</table>' +
      '</div>' +
      '</section>' +
      '</div>';
  }

  function renderUtilityHtml(store, uiState) {
    var state = uiState || {};
    var activeTab = (store && typeof store.getUtilityTab === 'function')
      ? (store.getUtilityTab() || 'patches')
      : 'patches';

    var bodyHtml = '';
    if (activeTab === 'synths') {
      bodyHtml = renderSynthsTabHtml(store);
    } else if (activeTab === 'diagnostics') {
      bodyHtml = renderDiagnosticsTabHtml(store);
    } else {
      activeTab = 'patches';
      bodyHtml = renderPatchesTabHtml(store, state);
    }

    return '' +
      '<section class="sm-utility" aria-label="Utility view">' +
      '<div class="sm-utility-tabs" role="tablist" aria-label="Utility sections">' +
      '<button type="button" role="tab" class="sm-util-tab' + (activeTab === 'patches' ? ' is-active' : '') + '" ' +
      'data-sm-util-tab="patches" aria-selected="' + (activeTab === 'patches' ? 'true' : 'false') + '">Patches</button>' +
      '<button type="button" role="tab" class="sm-util-tab' + (activeTab === 'synths' ? ' is-active' : '') + '" ' +
      'data-sm-util-tab="synths" aria-selected="' + (activeTab === 'synths' ? 'true' : 'false') + '">Synths &amp; MIDI</button>' +
      '<button type="button" role="tab" class="sm-util-tab' + (activeTab === 'diagnostics' ? ' is-active' : '') + '" ' +
      'data-sm-util-tab="diagnostics" aria-selected="' + (activeTab === 'diagnostics' ? 'true' : 'false') + '">Diagnostics</button>' +
      '</div>' +
      bodyHtml +
      '</section>';
  }

  function bindPatchLoadButtons(rootEl, store, notify) {
    var loadBtns = rootEl.querySelectorAll('[data-sm-util-load]');
    var i;
    for (i = 0; i < loadBtns.length; i++) {
      (function (btn) {
        btn.addEventListener('click', function () {
          var patchId = btn.getAttribute('data-sm-util-load');
          if (patchId && typeof store.selectPatch === 'function') {
            store.selectPatch(patchId);
          }
          if (typeof store.setScreen === 'function') {
            store.setScreen('main');
          }
          notify();
        });
      })(loadBtns[i]);
    }

    var clearFiltersBtn = rootEl.querySelector('[data-sm-util-clear-filters]');
    if (clearFiltersBtn && rootEl._smClearFilters) {
      clearFiltersBtn.addEventListener('click', rootEl._smClearFilters);
    }
  }

  function bindUtility(containerEl, store, uiState, rerender) {
    if (!containerEl || !store) {
      return;
    }
    var state = uiState || {};
    var notify = typeof rerender === 'function' ? rerender : function () {};

    var tabBtns = containerEl.querySelectorAll('[data-sm-util-tab]');
    var i;
    for (i = 0; i < tabBtns.length; i++) {
      (function (btn) {
        btn.addEventListener('click', function () {
          var tab = btn.getAttribute('data-sm-util-tab');
          if (typeof store.setUtilityTab === 'function') {
            store.setUtilityTab(tab);
          }
          notify();
        });
      })(tabBtns[i]);
    }

    containerEl._smClearFilters = function () {
      state.searchQuery = '';
      state.tagFilter = '';
      notify();
    };

    var searchInput = containerEl.querySelector('[data-sm-util-search]');
    var resultsWrap = containerEl.querySelector('[data-sm-util-patch-results]');
    if (searchInput) {
      searchInput.addEventListener('input', function () {
        state.searchQuery = searchInput.value;
        if (resultsWrap) {
          var ps = store.getPatchState() || { patches: [], patchId: '' };
          resultsWrap.innerHTML = renderPatchCardsHtml(ps, state.searchQuery, state.tagFilter || '');
          resultsWrap._smClearFilters = containerEl._smClearFilters;
          bindPatchLoadButtons(resultsWrap, store, notify);
        } else {
          notify();
        }
      });
    }

    var tagBtns = containerEl.querySelectorAll('[data-sm-util-tag]');
    for (i = 0; i < tagBtns.length; i++) {
      (function (btn) {
        btn.addEventListener('click', function () {
          state.tagFilter = btn.getAttribute('data-sm-util-tag') || '';
          notify();
        });
      })(tagBtns[i]);
    }

    bindPatchLoadButtons(containerEl, store, notify);

    var synthBtns = containerEl.querySelectorAll('[data-sm-util-synth]');
    for (i = 0; i < synthBtns.length; i++) {
      (function (btn) {
        btn.addEventListener('click', function () {
          var id = btn.getAttribute('data-sm-util-synth');
          if (id && typeof store.selectSynth === 'function') {
            store.selectSynth(id);
          }
          notify();
        });
      })(synthBtns[i]);
    }

    var learnToggle = containerEl.querySelector('[data-sm-cc-learn-toggle]');
    if (learnToggle) {
      learnToggle.addEventListener('click', function () {
        if (typeof store.setLearnMode === 'function' && typeof store.isLearnMode === 'function') {
          store.setLearnMode(!store.isLearnMode());
        }
        notify();
      });
    }

    var preset8 = containerEl.querySelector('[data-sm-cc-preset8]');
    if (preset8) {
      preset8.addEventListener('click', function () {
        var idx;
        if (typeof store.bindControllerCC === 'function') {
          for (idx = 0; idx < 8; idx++) {
            store.bindControllerCC(idx, 16 + idx);
          }
        }
        notify();
      });
    }

    var clearAll = containerEl.querySelector('[data-sm-cc-clear-all]');
    if (clearAll) {
      clearAll.addEventListener('click', function () {
        var idx;
        if (typeof store.clearControllerBinding === 'function') {
          for (idx = 0; idx < 16; idx++) {
            store.clearControllerBinding(idx);
          }
        }
        notify();
      });
    }

    var ccSelects = containerEl.querySelectorAll('[data-sm-cc-select]');
    for (i = 0; i < ccSelects.length; i++) {
      (function (sel) {
        sel.addEventListener('change', function () {
          var idx = parseInt(sel.getAttribute('data-sm-cc-select'), 10);
          if (isNaN(idx)) {
            return;
          }
          if (sel.value === '') {
            if (typeof store.clearControllerBinding === 'function') {
              store.clearControllerBinding(idx);
            }
          } else if (typeof store.bindControllerCC === 'function') {
            store.bindControllerCC(idx, parseInt(sel.value, 10));
          }
          notify();
        });
      })(ccSelects[i]);
    }

    var ccClears = containerEl.querySelectorAll('[data-sm-cc-clear]');
    for (i = 0; i < ccClears.length; i++) {
      (function (btn) {
        btn.addEventListener('click', function () {
          var idx = parseInt(btn.getAttribute('data-sm-cc-clear'), 10);
          if (!isNaN(idx) && typeof store.clearControllerBinding === 'function') {
            store.clearControllerBinding(idx);
          }
          notify();
        });
      })(ccClears[i]);
    }

    var ccSims = containerEl.querySelectorAll('[data-sm-cc-sim]');
    for (i = 0; i < ccSims.length; i++) {
      (function (btn) {
        btn.addEventListener('click', function () {
          var idx = parseInt(btn.getAttribute('data-sm-cc-sim'), 10);
          if (isNaN(idx)) {
            return;
          }
          var synth = store.getSynth() || { controls: [] };
          var ctrl = (synth.controls && synth.controls[idx]) ? synth.controls[idx] : null;
          var bindings = typeof store.getControllerBindings === 'function' ? (store.getControllerBindings() || {}) : {};
          if (bindings[idx] === undefined || bindings[idx] === null) {
            if (typeof store.bindControllerCC === 'function') {
              store.bindControllerCC(idx, (ctrl && ctrl.cc !== undefined) ? ctrl.cc : (16 + idx));
            }
          }
          var cur = typeof store.getParamValue === 'function' ? store.getParamValue(idx) : 64;
          var next = (cur + 12) % 128;
          var part = store.activePart || 1;
          if (typeof store.beginGesture === 'function') {
            store.beginGesture(part, idx);
          }
          if (typeof store.setParam === 'function') {
            store.setParam(part, idx, next);
          }
          if (typeof store.endGesture === 'function') {
            store.endGesture(part, idx, next);
          }
          notify();
        });
      })(ccSims[i]);
    }

    var diagCheck = containerEl.querySelector('[data-sm-diag-check]');
    if (diagCheck) {
      diagCheck.addEventListener('click', function () {
        notify();
      });
    }
  }

  Components.renderUtilityHtml = renderUtilityHtml;
  Components.bindUtility = bindUtility;
})(window);
