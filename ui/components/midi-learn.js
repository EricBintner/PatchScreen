(function (window) {
  'use strict';

  var PatchScreen = window.PatchScreen = window.PatchScreen || {};
  var Components = PatchScreen.Components = PatchScreen.Components || {};
  var Dom = PatchScreen.Dom || {};

  function esc(val) {
    if (typeof Dom.escapeHtml === 'function') {
      return Dom.escapeHtml(val);
    }
    return String(val === null || val === undefined ? '' : val)
      .replace(/&/g, '&amp;')
      .replace(/</g, '&lt;')
      .replace(/>/g, '&gt;')
      .replace(/"/g, '&quot;')
      .replace(/'/g, '&#39;');
  }

  function getBoundCC(bindings, idx) {
    if (!bindings) {
      return null;
    }
    var v = bindings[idx];
    if (v === undefined || v === null) {
      v = bindings[String(idx)];
    }
    if (v === undefined || v === null || v === '') {
      return null;
    }
    var n = Number(v);
    return isNaN(n) ? null : n;
  }

  function renderMidiLearnBannerHtml(store) {
    if (!store || typeof store.isLearnMode !== 'function' || !store.isLearnMode()) {
      return '';
    }
    var synth = typeof store.getSynth === 'function' ? (store.getSynth() || { controls: [] }) : { controls: [] };
    var controls = synth.controls || [];
    var bindings = typeof store.getControllerBindings === 'function' ? (store.getControllerBindings() || {}) : {};
    var targetIdx = typeof store.getLearnTargetIndex === 'function' ? store.getLearnTargetIndex() : -1;
    var targetParamId = typeof store.getLearnTargetParamId === 'function' ? store.getLearnTargetParamId() : '';
    var hasTarget = (targetIdx >= 0 && targetIdx < controls.length) || Boolean(targetParamId);
    var targetName = (targetIdx >= 0 && targetIdx < controls.length)
      ? (typeof store.getControlName === 'function' ? store.getControlName(targetIdx) : (controls[targetIdx].defaultLabel || ('Param ' + (targetIdx + 1))))
      : (targetParamId || '');
    var existingCC = (targetIdx >= 0 && targetIdx < controls.length) ? getBoundCC(bindings, targetIdx) : null;
    var mapCfg = typeof store.getControllerMapConfig === 'function' ? store.getControllerMapConfig() : null;
    var lastAct = typeof store.getLastControllerActivity === 'function' ? store.getLastControllerActivity() : null;
    var actBadgeHtml = '';
    if (lastAct) {
      var actDesc = lastAct.control_id
        ? (lastAct.control_id + (lastAct.cc !== null ? (' · CC ' + lastAct.cc) : ''))
        : (lastAct.cc !== null ? ('CC ' + lastAct.cc) : 'Activity');
      actBadgeHtml = ' <span class="sm-mini-tag sm-mini-tag-sync" data-sm-ml-last-activity="1">Last: ' + esc(actDesc) + '</span>';
    }
    var pageSuffix = mapCfg ? (' [' + esc(mapCfg.controllerName) + ' · Page ' + esc(mapCfg.activePage) + ']') : '';

    var html = '<div class="sm-ml-banner" data-sm-ml-banner="1" role="region" aria-label="MIDI Learn">';
    html += '<div class="sm-ml-copy">';
    if (hasTarget) {
      html += 'Mapping: <strong>' + esc(targetName) + '</strong>' + pageSuffix + ' &mdash; turn a hardware knob to map it' +
        (existingCC !== null ? (' (currently CC ' + existingCC + ').') : '.') + actBadgeHtml;
    } else {
      html += '<strong>Click a knob, then turn a hardware knob to map it.</strong>' + pageSuffix + actBadgeHtml;
    }
    html += '</div>';
    html += '<div class="sm-ml-controls">';
    if (hasTarget && existingCC !== null && typeof store.clearControllerBinding === 'function') {
      html += '<button type="button" class="sm-ml-btn" data-sm-ml-clear="1">Clear</button>';
    }
    html += '<button type="button" class="sm-ml-btn sm-ml-btn-primary" data-sm-ml-done="1">Done</button>';
    html += '</div>';
    html += '</div>';
    return html;
  }

  function bindMidiLearnBanner(containerEl, store, onAfterChange) {
    if (!containerEl || !store) {
      return;
    }
    var notify = typeof onAfterChange === 'function' ? onAfterChange : function () {};

    var clearBtn = containerEl.querySelector('[data-sm-ml-clear]');
    var doneBtn = containerEl.querySelector('[data-sm-ml-done]');

    if (clearBtn) {
      clearBtn.addEventListener('click', function () {
        var targetIdx = typeof store.getLearnTargetIndex === 'function' ? store.getLearnTargetIndex() : -1;
        if (targetIdx >= 0 && typeof store.clearControllerBinding === 'function') {
          store.clearControllerBinding(targetIdx);
        }
        notify();
      });
    }

    if (doneBtn) {
      doneBtn.addEventListener('click', function () {
        if (typeof store.setLearnMode === 'function') {
          store.setLearnMode(false);
        }
        notify();
      });
    }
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

  function findPageControlForParam(pageBindings, paramId) {
    if (!Array.isArray(pageBindings) || !paramId) return '';
    for (var i = 0; i < pageBindings.length; i++) {
      if (pageBindings[i] && pageBindings[i].param === paramId) {
        return String(pageBindings[i].control || '');
      }
    }
    return '';
  }

  function renderTemplateControlOptionsHtml(controlsList, selectedId) {
    var html = '<option value=""' + (!selectedId ? ' selected="selected"' : '') + '>Unassigned</option>';
    var list = Array.isArray(controlsList) ? controlsList : [];
    for (var i = 0; i < list.length; i++) {
      var item = list[i];
      if (!item || !item.id) continue;
      var sel = item.id === selectedId ? ' selected="selected"' : '';
      var ccHint = typeof item.cc === 'number' ? (' (CC ' + item.cc + ')') : '';
      html += '<option value="' + esc(item.id) + '"' + sel + '>' + esc((item.label || item.id) + ccHint) + '</option>';
    }
    if (selectedId) {
      var found = false;
      for (var j = 0; j < list.length; j++) {
        if (list[j] && list[j].id === selectedId) { found = true; break; }
      }
      if (!found) {
        html += '<option value="' + esc(selectedId) + '" selected="selected">' + esc(selectedId) + '</option>';
      }
    }
    return html;
  }

  function renderControllerMapBuilderBarHtml(store, uiState) {
    if (!store || typeof store.getControllerMapConfig !== 'function') {
      return '';
    }
    var state = uiState || {};
    var cfg = store.getControllerMapConfig();
    var templates = typeof store.getControllerTemplates === 'function' ? store.getControllerTemplates() : [];
    var tmplOpts = '';
    var i;
    for (i = 0; i < templates.length; i++) {
      var t = templates[i];
      var sel = t.key === cfg.templateKey ? ' selected="selected"' : '';
      tmplOpts += '<option value="' + esc(t.key) + '"' + sel + '>' + esc(t.name) + '</option>';
    }
    var pages = ['A', 'B', 'C', 'D'];
    var pageBtns = '';
    for (i = 0; i < pages.length; i++) {
      var p = pages[i];
      var pCount = (cfg.pages && Array.isArray(cfg.pages[p])) ? cfg.pages[p].length : 0;
      var isAct = cfg.activePage === p;
      pageBtns += '<button type="button" class="sm-seg-btn' + (isAct ? ' is-active' : '') + '" ' +
        'data-sm-cmap-page="' + p + '" aria-pressed="' + (isAct ? 'true' : 'false') + '">' +
        'Page ' + p + (pCount > 0 ? (' (' + pCount + ')') : '') +
        '</button>';
    }
    var tk = cfg.defaultTakeover || 'pickup';
    var yamlPreviewHtml = state.controllerMapFallbackYaml
      ? ('<textarea readonly="readonly" class="sm-text-input sm-import-textarea sm-cmap-yaml-preview" data-sm-cmap-yaml="1" data-sm-keep-focus="1" rows="6" aria-label="Exported Controller Map YAML">' +
          esc(state.controllerMapFallbackYaml) +
          '</textarea>')
      : '';

    return '' +
      '<div class="sm-cmap-toolbar" data-sm-cmap-builder="1" role="region" aria-label="Controller Map Builder">' +
      '<div class="sm-cmap-row">' +
      '<label class="sm-cmap-field">' +
      '<span class="sm-settings-label">Controller Template</span>' +
      '<select class="sm-select" data-sm-cmap-template="1" aria-label="Controller Template">' + tmplOpts + '</select>' +
      '</label>' +
      '<div class="sm-cmap-field">' +
      '<span class="sm-settings-label">Bank Page (A&ndash;D)</span>' +
      '<div class="sm-seg" role="group" aria-label="Controller Bank Page">' + pageBtns + '</div>' +
      '</div>' +
      '<label class="sm-cmap-field">' +
      '<span class="sm-settings-label">Takeover Mode</span>' +
      '<select class="sm-select" data-sm-cmap-takeover="1" aria-label="Default Takeover Mode">' +
      '<option value="pickup"' + (tk === 'pickup' ? ' selected="selected"' : '') + '>Pickup (No Jump)</option>' +
      '<option value="scaled"' + (tk === 'scaled' ? ' selected="selected"' : '') + '>Scaled</option>' +
      '<option value="jump"' + (tk === 'jump' ? ' selected="selected"' : '') + '>Jump (Immediate)</option>' +
      '</select>' +
      '</label>' +
      '<div class="sm-cmap-export-btns">' +
      (typeof store.applyControllerMapToHub === 'function'
        ? '<button type="button" class="sm-btn" data-sm-cmap-apply="1" style="margin-right:6px;">Apply to Hub</button>'
        : '') +
      '<button type="button" class="sm-btn sm-btn-primary" data-sm-cmap-export="1">Export Controller Map (.map.yaml)</button>' +
      '</div>' +
      '</div>' +
      yamlPreviewHtml +
      '</div>';
  }

  function renderControllerTableHtml(store, uiState) {
    var activeSynth = (store && typeof store.getSynth === 'function') ? (store.getSynth() || { controls: [] }) : { controls: [] };
    var bindings = (store && typeof store.getControllerBindings === 'function') ? (store.getControllerBindings() || {}) : {};
    var learnOn = (store && typeof store.isLearnMode === 'function') ? Boolean(store.isLearnMode()) : false;
    var learnIdx = (store && typeof store.getLearnTargetIndex === 'function') ? store.getLearnTargetIndex() : -1;
    var mapCfg = (store && typeof store.getControllerMapConfig === 'function') ? store.getControllerMapConfig() : null;
    var activePageBindings = (mapCfg && mapCfg.pages && mapCfg.pages[mapCfg.activePage]) ? mapCfg.pages[mapCfg.activePage] : [];
    var tmplControls = mapCfg ? mapCfg.controls : [];
    var hasMapBuilder = Boolean(mapCfg);
    var controls = (store && typeof store.getEffectiveControls === 'function')
      ? store.getEffectiveControls(activeSynth.id, { includeExtra: true })
      : (activeSynth.controls || []);

    var rowsHtml = '';
    var i;
    var c;
    var boundCC;
    var curLabel;
    var renamedMark;
    for (i = 0; i < controls.length; i++) {
      c = controls[i];
      boundCC = getBoundCC(bindings, c.index);
      curLabel = (store && typeof store.getControlName === 'function') ? store.getControlName(c.index) : c.defaultLabel;
      renamedMark = (curLabel !== c.defaultLabel)
        ? ' <span class="sm-table-default">(' + esc(c.defaultLabel) + ')</span>'
        : '';
      var paramId = c.wireParamId || c.key || String(c.index);
      var boundCtrlId = hasMapBuilder ? findPageControlForParam(activePageBindings, paramId) : '';
      var isArmedRow = learnOn && learnIdx === c.index;
      var pageCellHtml = hasMapBuilder
        ? ('<td class="sm-td-bind">' +
            '<select class="sm-cc-select" data-sm-cmap-control="' + c.index + '" data-sm-cmap-param="' + esc(paramId) + '" aria-label="Page ' + esc(mapCfg.activePage) + ' control for ' + esc(curLabel) + '">' +
            renderTemplateControlOptionsHtml(tmplControls, boundCtrlId) +
            '</select>' +
            '</td>')
        : '';
      var armBtnHtml = hasMapBuilder
        ? ('<button type="button" class="sm-btn sm-btn-sm' + (isArmedRow ? ' sm-btn-primary' : '') + '" data-sm-cc-arm="' + c.index + '">' +
            (isArmedRow ? 'Listening…' : 'Learn') +
            '</button> ')
        : '';

      rowsHtml += '<tr>' +
        '<td class="sm-td-num">' + (c.index + 1) + '</td>' +
        '<td class="sm-td-name">' + esc(curLabel) + renamedMark + '</td>' +
        '<td class="sm-td-mono">' + esc(c.addr || ('CC ' + c.cc)) + '</td>' +
        pageCellHtml +
        '<td class="sm-td-bind">' +
        '<select class="sm-cc-select" data-sm-cc-select="' + c.index + '" aria-label="Controller CC for ' + esc(curLabel) + '">' +
        renderCCOptionsHtml(boundCC) +
        '</select>' +
        '</td>' +
        '<td class="sm-td-actions">' +
        armBtnHtml +
        '<button type="button" class="sm-btn sm-btn-sm sm-btn-ghost" data-sm-cc-clear="' + c.index + '"' +
        (boundCC === null && !boundCtrlId ? ' disabled="disabled"' : '') + '>Clear</button>' +
        '</td>' +
        '</tr>';
    }

    return '' +
      '<section class="sm-ml-panel sm-midi-bind-panel" data-sm-ml-table="1" aria-label="External Controller Mapping">' +
      '<div class="sm-ml-panel-head sm-midi-bind-head">' +
      '<div>' +
      '<h3 class="sm-section-title">External Controller Mapping (' + esc(activeSynth.shortName || activeSynth.name || 'Synth') + ')</h3>' +
      '<p class="sm-section-sub">Pair any external knob controller for hands-on control of rack synths and export portable <code>.map.yaml</code> maps.</p>' +
      '</div>' +
      '<div class="sm-ml-panel-actions sm-midi-bind-actions">' +
      '<button type="button" class="sm-btn' + (learnOn ? ' sm-btn-primary' : '') + '" data-sm-cc-learn-toggle="1">' +
      (learnOn ? 'MIDI Learn: On' : 'MIDI Learn') +
      '</button>' +
      '<button type="button" class="sm-btn" data-sm-cc-preset8="1">Quick Map 8 Knobs (CC 16&ndash;23)</button>' +
      '<button type="button" class="sm-btn sm-btn-ghost" data-sm-cc-clear-all="1">Clear All</button>' +
      '</div>' +
      '</div>' +
      renderControllerMapBuilderBarHtml(store, uiState) +
      '<div class="sm-table-scroll">' +
      '<table class="sm-data-table">' +
      '<thead><tr>' +
      '<th>#</th><th>Control Name</th><th>Synth CC / Param</th>' +
      (hasMapBuilder ? ('<th>' + esc(mapCfg.controllerName) + ' (Page ' + esc(mapCfg.activePage) + ')</th>') : '') +
      '<th>Controller CC</th><th>Actions</th>' +
      '</tr></thead>' +
      '<tbody>' + rowsHtml + '</tbody>' +
      '</table>' +
      '</div>' +
      '</section>';
  }

  function bindControllerTable(containerEl, store, onAfterChange, uiState) {
    if (!containerEl || !store) {
      return;
    }
    var state = uiState || {};
    var notify = typeof onAfterChange === 'function' ? onAfterChange : function () {};
    var i;

    var tmplSel = containerEl.querySelector('[data-sm-cmap-template]');
    if (tmplSel) {
      tmplSel.addEventListener('change', function () {
        if (typeof store.setControllerTemplate === 'function') {
          store.setControllerTemplate(tmplSel.value);
        }
        notify();
      });
    }

    var pageBtns = containerEl.querySelectorAll('[data-sm-cmap-page]');
    for (i = 0; i < pageBtns.length; i++) {
      (function (btn) {
        btn.addEventListener('click', function () {
          var pg = btn.getAttribute('data-sm-cmap-page');
          if (pg && typeof store.setControllerPage === 'function') {
            store.setControllerPage(pg);
          }
          notify();
        });
      })(pageBtns[i]);
    }

    var takeoverSel = containerEl.querySelector('[data-sm-cmap-takeover]');
    if (takeoverSel) {
      takeoverSel.addEventListener('change', function () {
        if (typeof store.setControllerTakeover === 'function') {
          store.setControllerTakeover(takeoverSel.value);
        }
        notify();
      });
    }

    var applyMapBtn = containerEl.querySelector('[data-sm-cmap-apply]');
    if (applyMapBtn) {
      applyMapBtn.addEventListener('click', function () {
        if (typeof store.applyControllerMapToHub === 'function') {
          var applyRes = store.applyControllerMapToHub();
          if (applyRes && typeof applyRes.then === 'function') {
            applyRes.then(function () { notify(); });
            return;
          }
        }
        notify();
      });
    }

    var exportMapBtn = containerEl.querySelector('[data-sm-cmap-export]');
    if (exportMapBtn) {
      exportMapBtn.addEventListener('click', function () {
        if (typeof store.exportControllerMapYaml === 'function') {
          var res = store.exportControllerMapYaml();
          if (res && res.fallback && res.yaml) {
            state.controllerMapFallbackYaml = res.yaml;
          } else {
            state.controllerMapFallbackYaml = '';
          }
        }
        notify();
      });
    }

    var cmapCtrlSels = containerEl.querySelectorAll('[data-sm-cmap-control]');
    for (i = 0; i < cmapCtrlSels.length; i++) {
      (function (sel) {
        sel.addEventListener('change', function () {
          var paramId = sel.getAttribute('data-sm-cmap-param') || '';
          var cfg = typeof store.getControllerMapConfig === 'function' ? store.getControllerMapConfig() : null;
          var pageId = cfg ? cfg.activePage : 'A';
          if (cfg && cfg.pages && Array.isArray(cfg.pages[pageId])) {
            for (var bi = 0; bi < cfg.pages[pageId].length; bi++) {
              if (cfg.pages[pageId][bi] && cfg.pages[pageId][bi].param === paramId && typeof store.clearControllerPageBinding === 'function') {
                store.clearControllerPageBinding(pageId, cfg.pages[pageId][bi].control);
              }
            }
          }
          if (sel.value && paramId && typeof store.setControllerPageBinding === 'function') {
            store.setControllerPageBinding(pageId, sel.value, paramId, { part_target: 'active' });
          }
          notify();
        });
      })(cmapCtrlSels[i]);
    }

    var armBtns = containerEl.querySelectorAll('[data-sm-cc-arm]');
    for (i = 0; i < armBtns.length; i++) {
      (function (btn) {
        btn.addEventListener('click', function () {
          var idx = parseInt(btn.getAttribute('data-sm-cc-arm'), 10);
          if (!isNaN(idx)) {
            if (typeof store.setLearnMode === 'function') store.setLearnMode(true);
            if (typeof store.setLearnTargetIndex === 'function') store.setLearnTargetIndex(idx);
          }
          notify();
        });
      })(armBtns[i]);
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
        var activeSynth = typeof store.getSynth === 'function' ? store.getSynth() : null;
        var total = (activeSynth && Array.isArray(activeSynth.controls)) ? Math.max(16, activeSynth.controls.length) : 16;
        if (typeof store.clearControllerBinding === 'function') {
          for (idx = 0; idx < total; idx++) {
            store.clearControllerBinding(idx);
          }
        }
        if (typeof store.clearAllControllerPageBindings === 'function' && typeof store.getControllerMapConfig === 'function') {
          var cfg = store.getControllerMapConfig();
          store.clearAllControllerPageBindings(cfg ? cfg.activePage : 'A');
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
  }

  Components.renderMidiLearnBannerHtml = renderMidiLearnBannerHtml;
  Components.bindMidiLearnBanner = bindMidiLearnBanner;
  Components.renderControllerTableHtml = renderControllerTableHtml;
  Components.bindControllerTable = bindControllerTable;
})(window);
