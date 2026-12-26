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

  PatchScreen.Dom = {
    escapeHtml: escapeHtml,
    clamp: clamp,
    pad2: pad2,
    slugify: slugify,
    findParamIndex: findParamIndex,
    formatHz: formatHz
  };
})(window);
