(function (window) {
  'use strict';

  var PatchScreen = window.PatchScreen = window.PatchScreen || {};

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

  function clamp(num, min, max) {
    var n = Number(num);
    if (isNaN(n)) {
      return min;
    }
    if (n < min) {
      return min;
    }
    if (n > max) {
      return max;
    }
    return n;
  }

  function pad2(n) {
    var num = Math.floor(Number(n));
    if (isNaN(num) || num < 0) {
      return '00';
    }
    return num < 10 ? ('0' + num) : String(num);
  }

  function slugify(str) {
    if (str === null || str === undefined) {
      return '';
    }
    return String(str)
      .toLowerCase()
      .replace(/[^a-z0-9]+/g, '-')
      .replace(/^-+|-+$/g, '');
  }

  function findParamIndex(synth, keyCandidates, labelPatterns, fallbackIndex) {
    var controls = (synth && synth.controls) ? synth.controls : [];
    var keys = Array.isArray(keyCandidates) ? keyCandidates : [];
    var patterns = Array.isArray(labelPatterns) ? labelPatterns : [];
    var i;
    var j;
    var c;
    var key;
    var lbl;

    for (i = 0; i < controls.length; i++) {
      c = controls[i];
      key = String(c.key || '').toLowerCase();
      for (j = 0; j < keys.length; j++) {
        if (key === String(keys[j]).toLowerCase()) {
          return c.index;
        }
      }
    }

    for (i = 0; i < controls.length; i++) {
      c = controls[i];
      key = String(c.key || '').toLowerCase();
      lbl = String(c.defaultLabel || '').toLowerCase();
      for (j = 0; j < patterns.length; j++) {
        var pat = String(patterns[j]).toLowerCase();
        if (key.indexOf(pat) !== -1 || lbl.indexOf(pat) !== -1) {
          return c.index;
        }
      }
    }

    if (controls.length === 0) {
      return fallbackIndex || 0;
    }
    var fb = typeof fallbackIndex === 'number' ? fallbackIndex : 0;
    var idx = (fb >= 0 && fb < controls.length) ? fb : (controls.length - 1);
    return controls[idx].index;
  }

  function formatHz(rawVal) {
    var norm = clamp(rawVal, 0, 127) / 127;
    var hz = 24 * Math.pow(750, norm);
    if (hz >= 1000) {
      return (Math.round(hz / 100) / 10).toFixed(1) + ' kHz';
    }
    return Math.round(hz) + ' Hz';
  }

  /* Chrome icons: one set, one stroke. 24px grid, 2px round stroke, drawn in the control's
     own ink. Sized by the kit (--sm-icon-size), never by the caller. */
  var ICON_PATHS = {
    'chevron-left': '<polyline points="15 5 8 12 15 19"></polyline>',
    'chevron-right': '<polyline points="9 5 16 12 9 19"></polyline>',
    'chevron-down': '<polyline points="5 9 12 16 19 9"></polyline>',
    'arrow-left': '<line x1="19" y1="12" x2="5" y2="12"></line><polyline points="11 6 5 12 11 18"></polyline>',
    'arrow-right': '<line x1="5" y1="12" x2="19" y2="12"></line><polyline points="13 6 19 12 13 18"></polyline>',
    'arrow-up': '<line x1="12" y1="19" x2="12" y2="5"></line><polyline points="6 11 12 5 18 11"></polyline>',
    'arrow-down': '<line x1="12" y1="5" x2="12" y2="19"></line><polyline points="6 13 12 19 18 13"></polyline>',
    'close': '<line x1="6" y1="6" x2="18" y2="18"></line><line x1="18" y1="6" x2="6" y2="18"></line>',
    'gear': '<circle cx="12" cy="12" r="3"></circle>' +
      '<path d="M19.4 15a1.65 1.65 0 0 0 .33 1.82l.06.06a2 2 0 1 1-2.83 2.83l-.06-.06a1.65 1.65 0 0 0-1.82-.33 1.65 1.65 0 0 0-1 1.51V21a2 2 0 1 1-4 0v-.09A1.65 1.65 0 0 0 9 19.4a1.65 1.65 0 0 0-1.82.33l-.06.06a2 2 0 1 1-2.83-2.83l.06-.06a1.65 1.65 0 0 0 .33-1.82 1.65 1.65 0 0 0-1.51-1H3a2 2 0 1 1 0-4h.09A1.65 1.65 0 0 0 4.6 9a1.65 1.65 0 0 0-.33-1.82l-.06-.06a2 2 0 1 1 2.83-2.83l.06.06a1.65 1.65 0 0 0 1.82.33H9a1.65 1.65 0 0 0 1-1.51V3a2 2 0 1 1 4 0v.09a1.65 1.65 0 0 0 1 1.51 1.65 1.65 0 0 0 1.82-.33l.06-.06a2 2 0 1 1 2.83 2.83l-.06.06a1.65 1.65 0 0 0-.33 1.82V9a1.65 1.65 0 0 0 1.51 1H21a2 2 0 1 1 0 4h-.09a1.65 1.65 0 0 0-1.51 1z"></path>'
  };

  function iconSvg(name) {
    if (!Object.prototype.hasOwnProperty.call(ICON_PATHS, name)) {
      return '';
    }
    var body = ICON_PATHS[name];
    if (!body) {
      return '';
    }
    return '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true" focusable="false">' + body + '</svg>';
  }

  PatchScreen.Dom = {
    escapeHtml: escapeHtml,
    iconSvg: iconSvg,
    clamp: clamp,
    pad2: pad2,
    slugify: slugify,
    findParamIndex: findParamIndex,
    formatHz: formatHz
  };
})(window);
