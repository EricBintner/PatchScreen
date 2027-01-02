(function (window) {
  'use strict';

  var PatchScreen = window.PatchScreen = window.PatchScreen || {};
  var Components = PatchScreen.Components = PatchScreen.Components || {};
  var Dom = PatchScreen.Dom || {};

  var LAYER_TOOLTIP = 'Patch-level Quick Edit active — per-layer parameter isolation pending';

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

  function pad2(n) {
    if (typeof Dom.pad2 === 'function') {
      return Dom.pad2(n);
    }
    var v = Math.floor(Number(n));
    return (isNaN(v) || v < 0) ? '00' : (v < 10 ? ('0' + v) : String(v));
  }

  function renderPartStripHtml(store, opts) {
    var o = opts || {};
    var mode = o.mode === 'tracks' ? 'tracks' : 'compact';
    var showLayers = o.showLayers !== false;
    var rightHtml = o.rightHtml ? String(o.rightHtml) : '';
    var synth = (store && typeof store.getSynth === 'function') ? (store.getSynth() || {}) : {};
    var activePart = (store && store.activePart !== undefined && store.activePart !== null) ? Number(store.activePart) : 1;
    var activeLayer = (store && store.activeLayer) ? String(store.activeLayer) : 'L1';
    var html = '';
    var i;

    function isNordFourSlotSynth(s, partLen) {
      if (partLen !== 4) {
        return false;
      }
      if (Array.isArray(s.partLabels) && s.partLabels.length === 4) {
        return true;
      }
      var tag = (String(s.id || '') + ' ' + String(s.profileId || '') + ' ' + String(s.name || '')).toLowerCase();
      return tag.indexOf('nord') !== -1;
    }

    var totalParts = (store && typeof store.getPartCount === 'function') ? Number(store.getPartCount()) : 0;
    var parts = [];
    if (!isNaN(totalParts) && totalParts >= 1) {
      if (synth.parts && synth.parts.length === totalParts) {
        parts = synth.parts.slice();
      } else {
        for (i = 1; i <= totalParts; i++) {
          parts.push(i);
        }
      }
    } else if (synth.parts && synth.parts.length) {
      parts = synth.parts.slice();
    } else {
      parts = [1, 2, 3, 4, 5, 6, 7, 8, 9, 10, 11, 12, 13, 14, 15, 16];
    }

    if (synth.oneWay === true || synth.multitimbral === false || parts.length <= 1) {
      var singleBadge = synth.oneWay === true ? '1-Part &middot; Send-Only' : '1-Part &middot; 2-Way';
      html += '<div class="sm-ps-bar sm-ps-oneway" data-sm-ps="oneway" role="region" aria-label="Single-part send control">';
      html += '<div class="sm-ps-group">';
      html += '<span class="sm-ps-badge">' + singleBadge + '</span>';
      html += '<button type="button" class="sm-btn sm-btn-primary" data-sm-ps-push="1">Send Sound</button>';
      html += '</div>';
      if (rightHtml) {
        html += '<div class="sm-part-strip-right">' + rightHtml + '</div>';
      }
      html += '</div>';
      return html;
    }

    var useSlotLabels = isNordFourSlotSynth(synth, parts.length);
    var slotLetters = (Array.isArray(synth.partLabels) && synth.partLabels.length === parts.length)
      ? synth.partLabels
      : ['A', 'B', 'C', 'D'];
    function formatPartBtnLabel(partNum, idx) {
      if (useSlotLabels && slotLetters[idx]) {
        return esc(String(slotLetters[idx]));
      }
      return pad2(partNum);
    }
    function formatPartAriaLabel(partNum, idx) {
      if (useSlotLabels && slotLetters[idx]) {
        return 'Select Slot ' + esc(String(slotLetters[idx]));
      }
      return 'Select part ' + pad2(partNum);
    }

    var layers = (synth.layers && synth.layers.length) ? synth.layers : [];

    if (mode === 'tracks') {
      var tracksTitle = useSlotLabels ? 'Slots (A&ndash;D)' : ('Parts (1&ndash;' + parts.length + ')');
      html += '<section class="sm-ps-tracks-panel" data-sm-ps="tracks" aria-label="' + (useSlotLabels ? 'Slots A to D' : ('Parts 1 to ' + parts.length)) + '">';
      html += '<div class="sm-ps-tracks-head">';
      html += '<span class="sm-ps-tracks-title">' + tracksTitle + '</span>';
      if (rightHtml) {
        html += '<div class="sm-part-strip-right">' + rightHtml + '</div>';
      }
      html += '</div>';
      html += '<div class="sm-ps-tracks-grid">';
      for (i = 0; i < parts.length; i++) {
        var ch = Math.floor(Number(parts[i]));
        if (isNaN(ch) || ch < 1) { ch = i + 1; }
        var chActive = activePart === ch;
        html += '<button type="button" class="sm-key sm-ps-ch-pad' + (chActive ? ' is-active' : '') + '" ' +
          'data-sm-ps-part="' + ch + '" aria-pressed="' + (chActive ? 'true' : 'false') + '" ' +
          'aria-label="' + formatPartAriaLabel(ch, i) + '">';
        html += '<span class="sm-key-led" aria-hidden="true"></span>';
        html += '<span>' + (useSlotLabels && slotLetters[i] ? ('Slot ' + esc(String(slotLetters[i]))) : pad2(ch)) + '</span>';
        html += '</button>';
      }
      html += '</div>';
      html += '</section>';
      return html;
    }

    var quickCount = parts.length < 4 ? parts.length : 4;
    html += '<div class="sm-ps-bar" data-sm-ps="compact" role="region" aria-label="' + (useSlotLabels ? 'Slot selector' : 'Part and layer selector') + '">';
    html += '<div class="sm-ps-group">';
    html += '<span class="sm-ps-label">' + (useSlotLabels ? 'Slot' : 'Part') + '</span>';
    html += '<div class="sm-seg" role="group" aria-label="' + (useSlotLabels ? 'Slot' : 'Part') + ' selector">';
    for (i = 0; i < quickCount; i++) {
      var p = Math.floor(Number(parts[i]));
      if (isNaN(p) || p < 1) { p = i + 1; }
      var isAct = activePart === p;
      html += '<button type="button" class="sm-seg-btn' + (isAct ? ' is-active' : '') + '" ' +
        'data-sm-ps-part="' + p + '" aria-label="' + formatPartAriaLabel(p, i) + '" aria-pressed="' + (isAct ? 'true' : 'false') + '">' + formatPartBtnLabel(p, i) + '</button>';
    }
    html += '</div>';
    if (parts.length > 4) {
      html += '<select class="sm-select" data-sm-ps-part-select="1" aria-label="Select MIDI Part">';
      for (i = 0; i < parts.length; i++) {
        var selCh = Math.floor(Number(parts[i]));
        if (isNaN(selCh) || selCh < 1) { selCh = i + 1; }
        html += '<option value="' + selCh + '"' + (activePart === selCh ? ' selected="selected"' : '') + '>Part ' + pad2(selCh) + '</option>';
      }
      html += '</select>';
    }
    if (showLayers && layers.length > 0) {
      html += '<span class="sm-ps-label sm-ps-label-gap" title="' + esc(LAYER_TOOLTIP) + '">Layer</span>';
      html += '<div class="sm-seg" role="group" aria-label="Layer selector" title="' + esc(LAYER_TOOLTIP) + '">';
      for (i = 0; i < layers.length; i++) {
        var lyr = layers[i];
        var lyrAct = activeLayer === lyr;
        html += '<button type="button" class="sm-seg-btn' + (lyrAct ? ' is-active' : '') + '" ' +
          'data-sm-ps-layer="' + esc(lyr) + '" aria-pressed="' + (lyrAct ? 'true' : 'false') + '" title="' + esc(LAYER_TOOLTIP) + '">' + esc(lyr) + '</button>';
      }
      html += '</div>';
    }
    html += '<button type="button" class="sm-btn" data-sm-ps-push="1" title="Send current sound settings to synth">Send Sound</button>';
    html += '</div>';

    if (rightHtml) {
      html += '<div class="sm-part-strip-right">' + rightHtml + '</div>';
    }
    html += '</div>';

    return html;
  }

  function bindPartStrip(containerEl, store, onAfterChange) {
    if (!containerEl || !store) {
      return;
    }
    var notify = typeof onAfterChange === 'function' ? onAfterChange : function () {};
    var i;

    var partBtns = containerEl.querySelectorAll('[data-sm-ps-part]');
    for (i = 0; i < partBtns.length; i++) {
      (function (btn) {
        btn.addEventListener('click', function () {
          var p = Number(btn.getAttribute('data-sm-ps-part'));
          if (!isNaN(p) && typeof store.setPart === 'function') {
            store.setPart(p);
          }
          notify();
        });
      })(partBtns[i]);
    }

    var partSelect = containerEl.querySelector('[data-sm-ps-part-select]');
    if (partSelect) {
      partSelect.addEventListener('change', function () {
        var p = Number(partSelect.value);
        if (!isNaN(p) && typeof store.setPart === 'function') {
          store.setPart(p);
        }
        notify();
      });
    }

    var layerBtns = containerEl.querySelectorAll('[data-sm-ps-layer]');
    for (i = 0; i < layerBtns.length; i++) {
      (function (btn) {
        btn.addEventListener('click', function () {
          var lyr = btn.getAttribute('data-sm-ps-layer');
          if (lyr && typeof store.setLayer === 'function') {
            store.setLayer(lyr);
          }
          notify();
        });
      })(layerBtns[i]);
    }

    var pushBtns = containerEl.querySelectorAll('[data-sm-ps-push]');
    for (i = 0; i < pushBtns.length; i++) {
      (function (btn) {
        btn.addEventListener('click', function () {
          if (typeof store.pushSnapshot === 'function') {
            store.pushSnapshot();
          }
          notify();
        });
      })(pushBtns[i]);
    }
  }

  Components.renderPartStripHtml = renderPartStripHtml;
  Components.bindPartStrip = bindPartStrip;
})(window);
