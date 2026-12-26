(function (window) {
  'use strict';

  var SM = window.PatchScreen = window.PatchScreen || {};
  var Dom = SM.Dom || {};
  SM.Stages = SM.Stages || (function () {
    var registry = {};
    return {
      register: function (id, factory) { registry[id] = factory; },
      get: function (id) { return registry[id] || null; }
    };
  })();

  function esc(val) {
    if (typeof Dom.escapeHtml === 'function') {
      return Dom.escapeHtml(val);
    }
    var s = val === null || val === undefined ? '' : String(val);
    return s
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

  function pad2(n) {
    if (typeof Dom.pad2 === 'function') {
      return Dom.pad2(n);
    }
    var v = Math.floor(Number(n));
    if (isNaN(v) || v < 0) { return '00'; }
    return v < 10 ? ('0' + v) : String(v);
  }

  function formatPan(val) {
    var v = clampInt(val, 0, 127);
    if (v === 64) { return 'C'; }
    if (v < 64) { return 'L' + String(64 - v); }
    return 'R' + String(v - 64);
  }

  function getVol(store, ch) {
    if (store && typeof store.getChannelVolume === 'function') {
      return clampInt(store.getChannelVolume(ch), 0, 127);
    }
    return 100;
  }

  function setVol(store, ch, val, opts) {
    var v = clampInt(val, 0, 127);
    if (store && typeof store.setChannelVolume === 'function') {
      store.setChannelVolume(ch, v, opts);
    }
    return v;
  }

  function getPan(store, ch) {
    if (store && typeof store.getChannelPan === 'function') {
      return clampInt(store.getChannelPan(ch), 0, 127);
    }
    return 64;
  }

  function setPan(store, ch, val, opts) {
    var v = clampInt(val, 0, 127);
    if (store && typeof store.setChannelPan === 'function') {
      store.setChannelPan(ch, v, opts);
    }
    return v;
  }

  function isMuted(store, ch) {
    if (store && typeof store.isChannelMuted === 'function') {
      return Boolean(store.isChannelMuted(ch));
    }
    return false;
  }

  function setMuted(store, ch, muted) {
    if (store && typeof store.setChannelMuted === 'function') {
      store.setChannelMuted(ch, Boolean(muted));
    }
  }

  function getPatchName(store, ch) {
    if (store && typeof store.getChannelPatchName === 'function') {
      var name = store.getChannelPatchName(ch);
      return name ? String(name) : '';
    }
    return '';
  }

  function setPatch(store, ch, patchId) {
    if (store && typeof store.setChannelPatch === 'function') {
      store.setChannelPatch(ch, patchId);
    }
  }

  function getEffectiveParts(store, synth) {
    var base = (synth && Array.isArray(synth.parts) && synth.parts.length) ? synth.parts : [];
    var count = (store && typeof store.getPartCount === 'function')
      ? Number(store.getPartCount())
      : (base.length || (store && store.partCount) || 0);
    if (!isNaN(count) && count > base.length) {
      var out = [];
      for (var i = 1; i <= count; i++) {
        out.push(i);
      }
      return out;
    }
    return base;
  }

  function createMultiMixerStage() {
    var containerEl = null;
    var storeRef = null;
    var lastSynthId = null;
    var lastPartCount = 0;
    var dragging = false;
    var activeDragKey = null;
    var patchUiState = {
      saveOpen: false,
      saveDraftName: '',
      saveDraftTags: []
    };

    function clearDrag() {
      dragging = false;
      activeDragKey = null;
    }

    function hasActiveRangeOrDrag() {
      if (dragging) { return true; }
      if (!containerEl || typeof document === 'undefined') { return false; }
      var ae = document.activeElement;
      if (!ae || !ae.getAttribute) { return false; }
      if (ae.getAttribute('data-sm-mixer-vol') || ae.getAttribute('data-sm-mixer-pan')) {
        if (typeof containerEl.contains === 'function') {
          return containerEl.contains(ae);
        }
        return true;
      }
      return false;
    }

    function renderPatchOptionsHtml(patches, chPatchName, isActivePart, activePatchId) {
      var matched = false;
      var i;
      var p;
      var html = '';
      var optParts = '';

      for (i = 0; i < patches.length; i++) {
        p = patches[i];
        var isSel = false;
        if (chPatchName && p.name === chPatchName) {
          isSel = true;
          matched = true;
        } else if (!chPatchName && isActivePart && activePatchId && p.id === activePatchId) {
          isSel = true;
          matched = true;
        }
        optParts += '<option value="' + esc(p.id) + '"' + (isSel ? ' selected="selected"' : '') + '>' + esc(p.name) + '</option>';
      }

      if (chPatchName && !matched) {
        html += '<option value="" selected="selected">' + esc(chPatchName) + '</option>';
      }
      if (!html && !optParts) {
        html += '<option value="">Default Patch</option>';
      }
      return html + optParts;
    }

    function syncInPlace(store, synth) {
      if (!containerEl || !store || !synth) { return false; }
      var parts = getEffectiveParts(store, synth);
      var activePart = Number(store.activePart || parts[0] || 1);
      var i;

      for (i = 0; i < parts.length; i++) {
        var ch = parts[i];
        var muted = isMuted(store, ch);
        var vol = getVol(store, ch);
        var pan = getPan(store, ch);
        var strip = containerEl.querySelector('[data-sm-mixer-strip="' + ch + '"]');
        if (strip) {
          if (ch === activePart) { strip.classList.add('is-active'); } else { strip.classList.remove('is-active'); }
          if (muted) { strip.classList.add('is-muted'); } else { strip.classList.remove('is-muted'); }
        }
        var volKey = 'vol:' + ch;
        if (activeDragKey !== volKey) {
          var volInput = containerEl.querySelector('[data-sm-mixer-vol="' + ch + '"]');
          if (volInput) { volInput.value = String(vol); }
          var volVal = containerEl.querySelector('[data-sm-mixer-vol-val="' + ch + '"]');
          if (volVal) { volVal.textContent = String(vol); }
        }
        var panKey = 'pan:' + ch;
        if (activeDragKey !== panKey) {
          var panInput = containerEl.querySelector('[data-sm-mixer-pan="' + ch + '"]');
          if (panInput) { panInput.value = String(pan); }
          var panVal = containerEl.querySelector('[data-sm-mixer-pan-val="' + ch + '"]');
          if (panVal) { panVal.textContent = formatPan(pan); }
        }
        var muteBtn = containerEl.querySelector('[data-sm-mixer-mute="' + ch + '"]');
        if (muteBtn) {
          muteBtn.textContent = muted ? 'Muted' : 'Mute';
          muteBtn.setAttribute('aria-pressed', muted ? 'true' : 'false');
          if (muted) { muteBtn.classList.add('is-muted'); } else { muteBtn.classList.remove('is-muted'); }
        }
      }
      return true;
    }

    function bindControls(synth, store) {
      if (!containerEl) { return; }
      var C = SM.Components || {};
      var i;

      var backBtn = containerEl.querySelector('[data-sm-mixer-back]');
      if (backBtn) {
        backBtn.addEventListener('click', function () {
          if (typeof store.setLayout === 'function') {
            store.setLayout('custom_grid');
          }
        });
        return;
      }

      var patchHost = containerEl.querySelector('[data-sm-host="patch-bar"]');
      if (patchHost && typeof C.bindPatchBar === 'function') {
        C.bindPatchBar(patchHost, store, patchUiState, function () { render(); });
      }

      var editBtns = containerEl.querySelectorAll('[data-sm-mixer-edit]');
      for (i = 0; i < editBtns.length; i++) {
        (function (btn) {
          btn.addEventListener('click', function () {
            var ch = Number(btn.getAttribute('data-sm-mixer-edit'));
            if (!isNaN(ch) && typeof store.setPart === 'function') {
              store.setPart(ch);
            }
            if (typeof store.setLayout === 'function') {
              store.setLayout('custom_grid');
            }
          });
        })(editBtns[i]);
      }

      var patchSelects = containerEl.querySelectorAll('[data-sm-mixer-patch]');
      for (i = 0; i < patchSelects.length; i++) {
        (function (sel) {
          sel.addEventListener('change', function () {
            var ch = Number(sel.getAttribute('data-sm-mixer-patch'));
            if (!isNaN(ch) && sel.value) {
              setPatch(store, ch, sel.value);
            }
          });
        })(patchSelects[i]);
      }

      var partsList = getEffectiveParts(store, synth);
      var maxPart = Math.max(1, partsList.length || (store && store.partCount) || 16);

      var volInputs = containerEl.querySelectorAll('[data-sm-mixer-vol]');
      for (i = 0; i < volInputs.length; i++) {
        (function (inp) {
          var ch = clampInt(inp.getAttribute('data-sm-mixer-vol'), 1, maxPart);
          function handleVol(opts) {
            var v = setVol(store, ch, inp.value, opts);
            var out = containerEl ? containerEl.querySelector('[data-sm-mixer-vol-val="' + ch + '"]') : null;
            if (out) { out.textContent = String(v); }
          }
          inp.addEventListener('mousedown', function () { dragging = true; activeDragKey = 'vol:' + ch; });
          inp.addEventListener('touchstart', function () { dragging = true; activeDragKey = 'vol:' + ch; }, { passive: true });
          inp.addEventListener('input', function () {
            dragging = true;
            activeDragKey = 'vol:' + ch;
            handleVol();
          });
          inp.addEventListener('change', function () {
            handleVol({ immediate: true });
            clearDrag();
          });
          inp.addEventListener('blur', function () { clearDrag(); });
        })(volInputs[i]);
      }

      var panInputs = containerEl.querySelectorAll('[data-sm-mixer-pan]');
      for (i = 0; i < panInputs.length; i++) {
        (function (inp) {
          var ch = clampInt(inp.getAttribute('data-sm-mixer-pan'), 1, maxPart);
          function handlePan(val, opts) {
            var v = setPan(store, ch, val, opts);
            var out = containerEl ? containerEl.querySelector('[data-sm-mixer-pan-val="' + ch + '"]') : null;
            if (out) { out.textContent = formatPan(v); }
            return v;
          }
          inp.addEventListener('mousedown', function () { dragging = true; activeDragKey = 'pan:' + ch; });
          inp.addEventListener('touchstart', function () { dragging = true; activeDragKey = 'pan:' + ch; }, { passive: true });
          inp.addEventListener('input', function () {
            dragging = true;
            activeDragKey = 'pan:' + ch;
            handlePan(inp.value);
          });
          inp.addEventListener('change', function () {
            handlePan(inp.value, { immediate: true });
            clearDrag();
          });
          inp.addEventListener('dblclick', function () {
            inp.value = '64';
            handlePan(64, { immediate: true });
            clearDrag();
          });
          inp.addEventListener('blur', function () { clearDrag(); });
        })(panInputs[i]);
      }

      var muteBtns = containerEl.querySelectorAll('[data-sm-mixer-mute]');
      for (i = 0; i < muteBtns.length; i++) {
        (function (btn) {
          btn.addEventListener('click', function () {
            var ch = Number(btn.getAttribute('data-sm-mixer-mute'));
            if (isNaN(ch)) { return; }
            var nextMuted = !isMuted(store, ch);
            setMuted(store, ch, nextMuted);
            syncInPlace(store, synth);
          });
        })(muteBtns[i]);
      }
    }

    function render() {
      if (!containerEl || !storeRef) { return; }
      var store = storeRef;
      var C = SM.Components || {};
      var synth = typeof store.getSynth === 'function' ? store.getSynth() : null;

      if (!synth || !synth.multitimbral) {
        var shortName = synth ? (synth.shortName || synth.name || 'This synth') : 'This synth';
        lastSynthId = synth ? synth.id : null;
        lastPartCount = 0;
        containerEl.innerHTML =
          '<div class="sm-multi-mixer" data-sm-stage="multi_mixer">' +
          '<div class="sm-mixer-empty" role="region" aria-label="Single-part synth">' +
          '<h2>' + esc(shortName) + ' is a single-part synth.</h2>' +
          '<p>Multi Mixer is only shown for multitimbral synths with 2 or more parts.</p>' +
          '<button type="button" class="sm-btn sm-btn-primary" data-sm-mixer-back="1">Back to Standard</button>' +
          '</div>' +
          '</div>';
        bindControls(synth || {}, store);
        return;
      }

      if (synth.id !== lastSynthId) {
        lastSynthId = synth.id;
        clearDrag();
        patchUiState.saveOpen = false;
        patchUiState.saveDraftName = '';
        patchUiState.saveDraftTags = [];
      }

      var effParts = getEffectiveParts(store, synth);
      var parts = effParts.length ? effParts : [1, 2];
      lastPartCount = parts.length;
      var activePart = Number(store.activePart || parts[0] || 1);
      var patchState = typeof store.getPatchState === 'function' ? (store.getPatchState() || {}) : {};
      var patches = patchState.patches || synth.patches || [];
      var activePatchId = patchState.patchId || '';

      var html = '<div class="sm-multi-mixer" data-sm-stage="multi_mixer">';

      html += '<div data-sm-host="patch-bar">';
      if (typeof C.renderPatchBarHtml === 'function') {
        html += C.renderPatchBarHtml(store, patchUiState);
      }
      html += '</div>';

      html += '<div class="sm-mixer-head">';
      html += '<div class="sm-mixer-title-group">';
      html += '<h2 class="sm-mixer-title">' + esc(synth.name || synth.shortName) + ' &middot; Multi Mixer</h2>';
      html += '<span class="sm-mixer-badge">' + parts.length + ' Parts</span>';
      html += '</div>';
      html += '<span class="sm-mixer-hint">Click Edit on any part to open its sound controls</span>';
      html += '</div>';

      html += '<div class="sm-mixer-grid" role="region" aria-label="Multi Mixer">';
      for (var i = 0; i < parts.length; i++) {
        var ch = parts[i];
        var label = 'Part ' + pad2(ch);
        var isAct = ch === activePart;
        var muted = isMuted(store, ch);
        var vol = getVol(store, ch);
        var pan = getPan(store, ch);
        var chPatchName = getPatchName(store, ch);
        var stripClasses = 'sm-mixer-strip' + (isAct ? ' is-active' : '') + (muted ? ' is-muted' : '');

        var portBadgeHtml = parts.length > 16
          ? (' <span class="sm-mixer-port-pill" data-sm-mixer-port="' + (ch > 16 ? 'B' : 'A') + '">Port ' + (ch > 16 ? 'B' : 'A') + '</span>')
          : '';
        html += '<div class="' + stripClasses + '" data-sm-mixer-strip="' + ch + '">';
        html += '<div class="sm-mixer-part-head">';
        html += '<span class="sm-mixer-part-label">' + label + portBadgeHtml + '</span>';
        html += '<button type="button" class="sm-mixer-edit-btn" data-sm-mixer-edit="' + ch + '" aria-label="Edit ' + label + '">Edit</button>';
        html += '</div>';

        html += '<select class="sm-select sm-mixer-patch-select" data-sm-mixer-patch="' + ch + '" aria-label="' + label + ' Patch">';
        html += renderPatchOptionsHtml(patches, chPatchName, isAct, activePatchId);
        html += '</select>';

        html += '<div class="sm-mixer-ctrl-row">';
        html += '<label class="sm-mixer-ctrl-label" for="sm-mix-vol-' + ch + '">Volume</label>';
        html += '<input id="sm-mix-vol-' + ch + '" type="range" class="sm-mixer-range" min="0" max="127" value="' + vol + '" data-sm-mixer-vol="' + ch + '" aria-label="' + label + ' Volume" />';
        html += '<span class="sm-mixer-val" data-sm-mixer-vol-val="' + ch + '">' + vol + '</span>';
        html += '</div>';

        html += '<div class="sm-mixer-ctrl-row">';
        html += '<label class="sm-mixer-ctrl-label" for="sm-mix-pan-' + ch + '">Pan</label>';
        html += '<input id="sm-mix-pan-' + ch + '" type="range" class="sm-mixer-range" min="0" max="127" value="' + pan + '" data-sm-mixer-pan="' + ch + '" title="Double-click to center (C)" aria-label="' + label + ' Pan" />';
        html += '<span class="sm-mixer-val" data-sm-mixer-pan-val="' + ch + '">' + formatPan(pan) + '</span>';
        html += '</div>';

        html += '<button type="button" class="sm-mixer-mute-btn' + (muted ? ' is-muted' : '') + '" data-sm-mixer-mute="' + ch + '" aria-pressed="' + (muted ? 'true' : 'false') + '">' + (muted ? 'Muted' : 'Mute') + '</button>';
        html += '</div>';
      }
      html += '</div>';

      html += '</div>';

      containerEl.innerHTML = html;
      bindControls(synth, store);
    }

    function onGlobalRelease() {
      clearDrag();
    }

    return {
      mount: function (container, store) {
        containerEl = container;
        storeRef = store;
        lastSynthId = null;
        lastPartCount = 0;
        clearDrag();
        if (typeof document !== 'undefined' && typeof document.addEventListener === 'function') {
          document.addEventListener('mouseup', onGlobalRelease);
          document.addEventListener('touchend', onGlobalRelease);
          document.addEventListener('touchcancel', onGlobalRelease);
        }
        render();
      },
      update: function (store) {
        storeRef = store;
        var synth = store && typeof store.getSynth === 'function' ? store.getSynth() : null;
        var partCount = (synth && synth.multitimbral) ? getEffectiveParts(store, synth).length : 0;
        if (synth && synth.id === lastSynthId && partCount === lastPartCount && hasActiveRangeOrDrag()) {
          syncInPlace(store, synth);
          return;
        }
        render();
      },
      unmount: function () {
        if (typeof document !== 'undefined' && typeof document.removeEventListener === 'function') {
          document.removeEventListener('mouseup', onGlobalRelease);
          document.removeEventListener('touchend', onGlobalRelease);
          document.removeEventListener('touchcancel', onGlobalRelease);
        }
        clearDrag();
        if (containerEl) {
          containerEl.innerHTML = '';
        }
        containerEl = null;
        storeRef = null;
        lastSynthId = null;
        lastPartCount = 0;
        patchUiState.saveOpen = false;
        patchUiState.saveDraftName = '';
        patchUiState.saveDraftTags = [];
      }
    };
  }

  SM.Stages.register('multi_mixer', createMultiMixerStage);
})(window);
