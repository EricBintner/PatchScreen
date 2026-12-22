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

  function cleanSlug(raw) {
    var s = String(raw || 'synth').replace(/^\/+/, '').replace(/\/+$/, '');
    return s || 'synth';
  }

  function cleanOscPath(raw, fallbackSlug, paramIndex) {
    if (!raw) {
      return '/' + cleanSlug(fallbackSlug) + '/p' + String(paramIndex !== undefined ? paramIndex : 0);
    }
    return '/' + String(raw).replace(/^\/+/, '');
  }

  function renderBroadcastBarHtml(store) {
    var last = (store && typeof store.getLastBroadcast === 'function')
      ? store.getLastBroadcast()
      : null;
    var synth = (store && typeof store.getSynth === 'function')
      ? (store.getSynth() || {})
      : {};

    if (!last) {
      var slug = cleanSlug(synth.oscSlug || synth.id || 'synth');
      var dawTarget = synth.dawName || synth.shortName || 'DAW Host';
      return '' +
        '<footer class="sm-broadcast-bar" aria-label="Live name broadcast status">' +
        '<div class="sm-broadcast-lead">' +
        '<span class="sm-broadcast-dot" aria-hidden="true"></span>' +
        '<span class="sm-broadcast-title">Live Name Broadcast</span>' +
        '</div>' +
        '<div class="sm-broadcast-items">' +
        '<span class="sm-broadcast-hint">Click any control label to rename &amp; broadcast</span>' +
        '<span class="sm-broadcast-chip"><span class="sm-bc-k">DAW</span> <span class="sm-bc-v">' + esc(dawTarget) + '</span></span>' +
        '<span class="sm-broadcast-chip"><span class="sm-bc-k">MIDI-CI / OSC</span> <span class="sm-bc-v">/' + esc(slug) + '/*</span></span>' +
        '<span class="sm-broadcast-chip"><span class="sm-bc-k">Controller OLED</span> <span class="sm-bc-v">Ready</span></span>' +
        '</div>' +
        '</footer>';
    }

    var oledText = String(last.label || '').slice(0, 16);
    var slotText = last.dawTarget ? String(last.dawTarget) : ('Slot ' + String(last.slot !== undefined ? last.slot : last.paramIndex));
    var oscText = cleanOscPath(last.oscPath, last.synthId || synth.oscSlug || synth.id || 'synth', last.paramIndex);

    return '' +
      '<footer class="sm-broadcast-bar is-active" aria-label="Live name broadcast status">' +
      '<div class="sm-broadcast-lead">' +
      '<span class="sm-broadcast-dot is-live" aria-hidden="true"></span>' +
      '<span class="sm-broadcast-title">Live Name Broadcast</span>' +
      '</div>' +
      '<div class="sm-broadcast-items">' +
      '<span class="sm-broadcast-chip is-name"><span class="sm-bc-k">Renamed</span> <span class="sm-bc-v">' + esc(last.label) + '</span></span>' +
      '<span class="sm-broadcast-chip"><span class="sm-bc-k">DAW Slot</span> <span class="sm-bc-v">' + esc(slotText) + '</span></span>' +
      '<span class="sm-broadcast-chip"><span class="sm-bc-k">MIDI-CI / OSC</span> <span class="sm-bc-v">' + esc(oscText) + '</span></span>' +
      '<span class="sm-broadcast-chip is-oled"><span class="sm-bc-k">Controller OLED</span> <span class="sm-bc-v sm-oled-text">' + esc(oledText) + '</span></span>' +
      '</div>' +
      '</footer>';
  }

  Components.renderBroadcastBarHtml = renderBroadcastBarHtml;
})(window);
