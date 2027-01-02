(function (window) {
  'use strict';

  var PatchScreen = window.PatchScreen = window.PatchScreen || {};
  var Components = PatchScreen.Components = PatchScreen.Components || {};
  var Dom = PatchScreen.Dom || {};

  var dismissedTs = null;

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

  function ensureDelegatedDismiss() {
    if (typeof document === 'undefined' || !document.addEventListener) {
      return;
    }
    if (window._smBcDismissBound) {
      return;
    }
    window._smBcDismissBound = true;
    document.addEventListener('click', function (ev) {
      var target = ev.target;
      while (target && target !== document) {
        if (target.getAttribute && target.getAttribute('data-sm-bc-dismiss') === '1') {
          var ts = target.getAttribute('data-sm-bc-ts') || '';
          dismissedTs = ts;
          var bar = target.parentNode;
          while (bar && bar !== document) {
            if (bar.classList && bar.classList.contains('sm-broadcast-bar')) {
              if (bar.parentNode) {
                bar.parentNode.removeChild(bar);
              }
              break;
            }
            bar = bar.parentNode;
          }
          return;
        }
        target = target.parentNode;
      }
    });
  }

  function renderBroadcastBarHtml(store) {
    ensureDelegatedDismiss();

    if (store && typeof store.isBroadcastEnabled === 'function' && !store.isBroadcastEnabled()) {
      return '';
    }

    var last = (store && typeof store.getLastBroadcast === 'function')
      ? store.getLastBroadcast()
      : null;

    if (!last) {
      return '';
    }

    var tsKey = String(last.ts !== undefined && last.ts !== null ? last.ts : '');
    if (dismissedTs !== null && tsKey === dismissedTs) {
      return '';
    }

    var synth = (store && typeof store.getSynth === 'function')
      ? (store.getSynth() || {})
      : {};
    var oledText = String(last.label || '').slice(0, 16);
    var slotText = last.dawTarget ? String(last.dawTarget) : ('Param ' + String(last.slot !== undefined ? last.slot : last.paramIndex));
    var oscText = cleanOscPath(last.oscPath, last.synthId || synth.oscSlug || synth.id || 'synth', last.paramIndex);
    var fromText = last.prevLabel ? (esc(last.prevLabel) + ' &rarr; ') : '';

    return '' +
      '<footer class="sm-broadcast-bar is-active" data-sm-bc-bar="1" aria-label="Label Sync confirmation">' +
      '<div class="sm-broadcast-lead">' +
      '<span class="sm-broadcast-dot is-live" aria-hidden="true"></span>' +
      '<span class="sm-broadcast-title">Label Sync</span>' +
      '</div>' +
      '<div class="sm-broadcast-items">' +
      '<span class="sm-broadcast-chip is-name"><span class="sm-bc-k">Renamed</span> <span class="sm-bc-v">' + fromText + esc(last.label) + '</span></span>' +
      '<span class="sm-broadcast-chip"><span class="sm-bc-k">DAW Param</span> <span class="sm-bc-v">' + esc(slotText) + '</span></span>' +
      '<span class="sm-broadcast-chip"><span class="sm-bc-k">External Sync</span> <span class="sm-bc-v">' + esc(oscText) + '</span></span>' +
      '<span class="sm-broadcast-chip is-oled"><span class="sm-bc-k">Controller Screen</span> <span class="sm-bc-v sm-oled-text">' + esc(oledText) + '</span></span>' +
      '</div>' +
      '<button type="button" class="sm-icon-btn" data-sm-bc-dismiss="1" data-sm-bc-ts="' + esc(tsKey) + '" aria-label="Dismiss Label Sync notice" title="Dismiss">' + Dom.iconSvg('close') + '</button>' +
      '</footer>';
  }

  function bindBroadcastBar(containerEl, onDismiss) {
    ensureDelegatedDismiss();
    if (!containerEl || typeof onDismiss !== 'function') {
      return;
    }
    var btn = containerEl.querySelector('[data-sm-bc-dismiss]');
    if (btn) {
      btn.addEventListener('click', function () {
        dismissedTs = btn.getAttribute('data-sm-bc-ts') || '';
        onDismiss();
      });
    }
  }

  Components.renderBroadcastBarHtml = renderBroadcastBarHtml;
  Components.bindBroadcastBar = bindBroadcastBar;
})(window);
