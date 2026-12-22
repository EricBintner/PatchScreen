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

  function clampInt(val, min, max) {
    var n;
    if (typeof Dom.clamp === 'function') {
      n = Dom.clamp(val, min, max);
    } else {
      n = Number(val);
      if (isNaN(n)) { n = min; }
      if (n < min) { n = min; }
      if (n > max) { n = max; }
    }
    return Math.round(n);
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

  function renderMidiLearnBannerHtml(store, opts) {
    if (!store || typeof store.isLearnMode !== 'function' || !store.isLearnMode()) {
      return '';
    }
    var o = opts || {};
    var synth = typeof store.getSynth === 'function' ? (store.getSynth() || { controls: [] }) : { controls: [] };
    var controls = synth.controls || [];
    var bindings = typeof store.getControllerBindings === 'function' ? (store.getControllerBindings() || {}) : {};
    var targetIdx = typeof store.getLearnTargetIndex === 'function' ? store.getLearnTargetIndex() : -1;
    var hasTarget = targetIdx >= 0 && targetIdx < controls.length;
    var targetName = hasTarget
      ? (typeof store.getControlName === 'function' ? store.getControlName(targetIdx) : (controls[targetIdx].defaultLabel || ('Param ' + (targetIdx + 1))))
      : '';
    var existingCC = hasTarget ? getBoundCC(bindings, targetIdx) : null;
    var suggestedCC = existingCC !== null
      ? String(existingCC)
      : (o.draftCC !== undefined && o.draftCC !== null ? String(o.draftCC) : '16');

    var html = '<div class="sm-ml-banner" data-sm-ml-banner="1" role="region" aria-label="MIDI Learn">';
    html += '<div class="sm-ml-copy">';
    if (hasTarget) {
      html += 'Target: <strong>' + esc(targetName) + '</strong> &mdash; click another control to switch, or simulate a CC below.';
    } else {
      html += '<strong>Click a control to bind, or simulate CC</strong> to map a 2nd physical knob controller.';
    }
    html += '</div>';
    html += '<div class="sm-ml-controls">';
    html += '<label class="sm-ml-label" for="sm-ml-sim-cc">CC #</label>';
    html += '<input id="sm-ml-sim-cc" class="sm-ml-input" type="number" min="0" max="127" value="' + esc(suggestedCC) + '" data-sm-ml-cc-input="1" aria-label="Simulated MIDI CC number" />';
    html += '<button type="button" class="sm-ml-btn sm-ml-btn-primary" data-sm-ml-simulate="1"' + (hasTarget ? '' : ' disabled="disabled"') + '>Simulate CC</button>';
    if (hasTarget && existingCC !== null && typeof store.clearControllerBinding === 'function') {
      html += '<button type="button" class="sm-ml-btn" data-sm-ml-clear="1">Clear</button>';
    }
    html += '<button type="button" class="sm-ml-btn" data-sm-ml-done="1">Done</button>';
    html += '</div>';
    html += '</div>';
    return html;
  }

  function bindMidiLearnBanner(containerEl, store, onAfterChange) {
    if (!containerEl || !store) {
      return;
    }
    var notify = typeof onAfterChange === 'function' ? onAfterChange : function () {};

    var ccInput = containerEl.querySelector('[data-sm-ml-cc-input]');
    var simBtn = containerEl.querySelector('[data-sm-ml-simulate]');
    var clearBtn = containerEl.querySelector('[data-sm-ml-clear]');
    var doneBtn = containerEl.querySelector('[data-sm-ml-done]');

    if (ccInput) {
      ccInput.addEventListener('keydown', function (ev) {
        if (ev.key === 'Enter') {
          ev.preventDefault();
          if (simBtn && !simBtn.disabled) {
            simBtn.click();
          }
        }
      });
    }

    if (simBtn) {
      simBtn.addEventListener('click', function () {
        var targetIdx = typeof store.getLearnTargetIndex === 'function' ? store.getLearnTargetIndex() : -1;
        var raw = ccInput ? ccInput.value : '16';
        var ccNum = clampInt(raw, 0, 127);
        if (targetIdx >= 0 && typeof store.bindControllerCC === 'function') {
          store.bindControllerCC(targetIdx, ccNum);
        }
        notify();
      });
    }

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
        '<select class="sm-cc-select" data-sm-cc-select="' + c.index + '" aria-label="External CC for ' + esc(curLabel) + '">' +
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
      '<section class="sm-ml-panel sm-midi-bind-panel" data-sm-ml-table="1" aria-label="2nd MIDI Knob-Controller Binding">' +
      '<div class="sm-ml-panel-head sm-midi-bind-head">' +
      '<div>' +
      '<h3 class="sm-section-title">2nd MIDI Knob-Controller Binding (' + esc(activeSynth.shortName || activeSynth.name || 'Synth') + ')</h3>' +
      '<p class="sm-section-sub">Pair any external desk knob box so knobless racks get direct hands-on control.</p>' +
      '</div>' +
      '<div class="sm-ml-panel-actions sm-midi-bind-actions">' +
      '<button type="button" class="sm-btn' + (learnOn ? ' sm-btn-primary' : '') + '" data-sm-cc-learn-toggle="1">' +
      (learnOn ? 'Learn Mode: On' : 'Learn Mode') +
      '</button>' +
      '<button type="button" class="sm-btn" data-sm-cc-preset8="1">Bind 8-Knob Box (CC 16&ndash;23)</button>' +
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

    var ccSims = containerEl.querySelectorAll('[data-sm-cc-sim]');
    for (i = 0; i < ccSims.length; i++) {
      (function (btn) {
        btn.addEventListener('click', function () {
          var idx = parseInt(btn.getAttribute('data-sm-cc-sim'), 10);
          if (isNaN(idx)) {
            return;
          }
          var synth = typeof store.getSynth === 'function' ? (store.getSynth() || { controls: [] }) : { controls: [] };
          var ctrl = (synth.controls && synth.controls[idx]) ? synth.controls[idx] : null;
          var bindings = typeof store.getControllerBindings === 'function' ? (store.getControllerBindings() || {}) : {};
          if (getBoundCC(bindings, idx) === null && typeof store.bindControllerCC === 'function') {
            store.bindControllerCC(idx, (ctrl && ctrl.cc !== undefined) ? ctrl.cc : (16 + idx));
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
  }

  Components.renderMidiLearnBannerHtml = renderMidiLearnBannerHtml;
  Components.bindMidiLearnBanner = bindMidiLearnBanner;
  Components.renderControllerTableHtml = renderControllerTableHtml;
  Components.bindControllerTable = bindControllerTable;
})(window);
