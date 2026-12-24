(function (window) {
  'use strict';

  var SynthMod = window.SynthMod = window.SynthMod || {};
  var Components = SynthMod.Components = SynthMod.Components || {};
  var Dom = SynthMod.Dom || {};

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
    var hasTarget = targetIdx >= 0 && targetIdx < controls.length;
    var targetName = hasTarget
      ? (typeof store.getControlName === 'function' ? store.getControlName(targetIdx) : (controls[targetIdx].defaultLabel || ('Param ' + (targetIdx + 1))))
      : '';
    var existingCC = hasTarget ? getBoundCC(bindings, targetIdx) : null;

    var html = '<div class="sm-ml-banner" data-sm-ml-banner="1" role="region" aria-label="MIDI Learn">';
    html += '<div class="sm-ml-copy">';
    if (hasTarget) {
      html += 'Mapping: <strong>' + esc(targetName) + '</strong> &mdash; turn a hardware knob to map it' +
        (existingCC !== null ? (' (currently CC ' + existingCC + ').') : '.');
    } else {
      html += '<strong>Click a knob, then turn a hardware knob to map it.</strong>';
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

  function renderControllerTableHtml(store) {
    var activeSynth = (store && typeof store.getSynth === 'function') ? (store.getSynth() || { controls: [] }) : { controls: [] };
    var bindings = (store && typeof store.getControllerBindings === 'function') ? (store.getControllerBindings() || {}) : {};
    var learnOn = (store && typeof store.isLearnMode === 'function') ? Boolean(store.isLearnMode()) : false;
    var controls = activeSynth.controls || [];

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

      rowsHtml += '<tr>' +
        '<td class="sm-td-num">' + (c.index + 1) + '</td>' +
        '<td class="sm-td-name">' + esc(curLabel) + renamedMark + '</td>' +
        '<td class="sm-td-mono">' + esc(c.addr || ('CC ' + c.cc)) + '</td>' +
        '<td class="sm-td-bind">' +
        '<select class="sm-cc-select" data-sm-cc-select="' + c.index + '" aria-label="Controller CC for ' + esc(curLabel) + '">' +
        renderCCOptionsHtml(boundCC) +
        '</select>' +
        '</td>' +
        '<td class="sm-td-actions">' +
        '<button type="button" class="sm-btn sm-btn-sm sm-btn-ghost" data-sm-cc-clear="' + c.index + '"' +
        (boundCC === null ? ' disabled="disabled"' : '') + '>Clear</button>' +
        '</td>' +
        '</tr>';
    }

    return '' +
      '<section class="sm-ml-panel sm-midi-bind-panel" data-sm-ml-table="1" aria-label="External Controller Mapping">' +
      '<div class="sm-ml-panel-head sm-midi-bind-head">' +
      '<div>' +
      '<h3 class="sm-section-title">External Controller Mapping (' + esc(activeSynth.shortName || activeSynth.name || 'Synth') + ')</h3>' +
      '<p class="sm-section-sub">Pair any external knob controller for hands-on control of rack synths.</p>' +
      '</div>' +
      '<div class="sm-ml-panel-actions sm-midi-bind-actions">' +
      '<button type="button" class="sm-btn' + (learnOn ? ' sm-btn-primary' : '') + '" data-sm-cc-learn-toggle="1">' +
      (learnOn ? 'MIDI Learn: On' : 'MIDI Learn') +
      '</button>' +
      '<button type="button" class="sm-btn" data-sm-cc-preset8="1">Quick Map 8 Knobs (CC 16&ndash;23)</button>' +
      '<button type="button" class="sm-btn sm-btn-ghost" data-sm-cc-clear-all="1">Clear All</button>' +
      '</div>' +
      '</div>' +
      '<div class="sm-table-scroll">' +
      '<table class="sm-data-table">' +
      '<thead><tr>' +
      '<th>#</th><th>Control Name</th><th>Synth CC / Param</th><th>Controller CC</th><th>Actions</th>' +
      '</tr></thead>' +
      '<tbody>' + rowsHtml + '</tbody>' +
      '</table>' +
      '</div>' +
      '</section>';
  }

  function bindControllerTable(containerEl, store, onAfterChange) {
    if (!containerEl || !store) {
      return;
    }
    var notify = typeof onAfterChange === 'function' ? onAfterChange : function () {};
    var i;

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
  }

  Components.renderMidiLearnBannerHtml = renderMidiLearnBannerHtml;
  Components.bindMidiLearnBanner = bindMidiLearnBanner;
  Components.renderControllerTableHtml = renderControllerTableHtml;
  Components.bindControllerTable = bindControllerTable;
})(window);
