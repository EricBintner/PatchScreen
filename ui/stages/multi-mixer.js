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

  /* Narrowest usable strip, and the stage root's side padding that the
     container width includes. */
  var STRIP_SLOT_PX = 56;
  var STAGE_PAD_PX = 32;
  var KNOB_PX = 40;
  var KNOB_UNITS_PER_PX = 0.8;
  var FINE_DIVISOR = 4;
  var FINE_LATCH_PX = 40;
  var TAP_SLOP_PX = 4;
  var DOUBLE_TAP_MS = 350;
  var PAN_CENTER = 64;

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
    if (v === PAN_CENTER) { return 'C'; }
    if (v < PAN_CENTER) { return 'L' + String(PAN_CENTER - v); }
    return 'R' + String(v - PAN_CENTER);
  }

  function volPct(vol) {
    return Math.round((clampInt(vol, 0, 127) / 127) * 1000) / 10;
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
    return PAN_CENTER;
  }

  function setPan(store, ch, val, opts) {
    var v = clampInt(val, 0, 127);
    if (store && typeof store.setChannelPan === 'function') {
      store.setChannelPan(ch, v, opts);
    }
    return v;
  }

  function isMuted(store, ch) {
    return Boolean(store && typeof store.isChannelMuted === 'function' && store.isChannelMuted(ch));
  }

  function isSoloed(store, ch) {
    return Boolean(store && typeof store.isChannelSoloed === 'function' && store.isChannelSoloed(ch));
  }

  function isSilenced(store, ch) {
    if (store && typeof store.isChannelSilenced === 'function') {
      return Boolean(store.isChannelSilenced(ch));
    }
    return isMuted(store, ch);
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

  /* How many strips to show at once. Up to 16 parts sit in one row when they
     fit; otherwise the row falls back to banks of 8, then 4. An unknown width
     (headless runner, detached host) counts as "fits". */
  function pickBankSize(partCount, widthPx) {
    var w = Number(widthPx);
    var fit = (!isNaN(w) && w > 0) ? Math.floor((w - STAGE_PAD_PX) / STRIP_SLOT_PX) : 9999;
    var whole = Math.min(partCount, 16);
    if (fit >= whole) { return whole; }
    if (partCount > 8 && fit >= 8) { return 8; }
    if (partCount > 4) { return 4; }
    return partCount;
  }

  function bankLabel(bankIdx, bankSize, partCount) {
    var first = bankIdx * bankSize + 1;
    var last = Math.min(partCount, first + bankSize - 1);
    if (partCount > 16) {
      var port = first > 16 ? 'B' : 'A';
      if (bankSize === 16) { return 'Port ' + port; }
      return port + ' ' + first + '\u2013' + last;
    }
    return first + '\u2013' + last;
  }

  function createMultiMixerStage() {
    var containerEl = null;
    var storeRef = null;
    var lastSynthId = null;
    var lastPartCount = 0;
    var bankSize = 0;
    var currentBank = 0;
    var dragging = false;
    var activeDragKey = null;
    var activeDragCleanup = null;
    var lastTapKey = null;
    var lastTapAt = 0;
    var patchUiState = {
      saveOpen: false,
      saveDraftName: '',
      saveDraftTags: []
    };

    function clearDrag() {
      dragging = false;
      activeDragKey = null;
    }

    function q(sel) {
      return containerEl ? containerEl.querySelector(sel) : null;
    }

    function themeId() {
      return (storeRef && typeof storeRef.getTheme === 'function') ? (storeRef.getTheme() || 'hardware') : 'hardware';
    }

    function knobSvg(pan) {
      var C = SM.Components || {};
      if (typeof C.renderKnobSvg !== 'function') { return ''; }
      /* Drawn over 1..127 so that pan 64 sits exactly on the centre detent. */
      return C.renderKnobSvg(Math.max(1, pan), {
        sizePx: KNOB_PX,
        min: 1,
        max: 127,
        mode: 'bipolar',
        role: 'space',
        themeId: themeId()
      });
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

    /* ---- Painting: push a value into one strip's drawn control ---- */

    function paintVol(ch, vol, skipInput) {
      var pct = volPct(vol);
      var fill = q('[data-sm-mixer-fill="' + ch + '"]');
      if (fill) { fill.style.height = pct + '%'; }
      var cap = q('[data-sm-mixer-cap="' + ch + '"]');
      if (cap) { cap.style.bottom = pct + '%'; }
      var out = q('[data-sm-mixer-vol-val="' + ch + '"]');
      if (out) { out.textContent = String(vol); }
      if (!skipInput) {
        var inp = q('[data-sm-mixer-vol="' + ch + '"]');
        if (inp) { inp.value = String(vol); }
      }
    }

    function paintPan(ch, pan, skipInput) {
      var knob = q('[data-sm-mixer-knob="' + ch + '"]');
      if (knob) { knob.innerHTML = knobSvg(pan); }
      var out = q('[data-sm-mixer-pan-val="' + ch + '"]');
      if (out) { out.textContent = formatPan(pan); }
      if (!skipInput) {
        var inp = q('[data-sm-mixer-pan="' + ch + '"]');
        if (inp) { inp.value = String(pan); }
      }
    }

    function setToggle(el, on) {
      if (!el) { return; }
      el.setAttribute('aria-pressed', on ? 'true' : 'false');
      if (on) { el.classList.add('is-active'); } else { el.classList.remove('is-active'); }
    }

    function syncInPlace(store, synth) {
      if (!containerEl || !store || !synth) { return false; }
      var parts = getEffectiveParts(store, synth);
      var activePart = Number(store.activePart || parts[0] || 1);

      for (var i = 0; i < parts.length; i++) {
        var ch = parts[i];
        var strip = q('[data-sm-mixer-strip="' + ch + '"]');
        if (strip) {
          if (ch === activePart) { strip.classList.add('is-active'); } else { strip.classList.remove('is-active'); }
          if (isSilenced(store, ch)) { strip.classList.add('is-silenced'); } else { strip.classList.remove('is-silenced'); }
        }
        if (activeDragKey !== 'vol:' + ch) {
          paintVol(ch, getVol(store, ch));
        }
        if (activeDragKey !== 'pan:' + ch) {
          paintPan(ch, getPan(store, ch));
        }
        setToggle(q('[data-sm-mixer-mute="' + ch + '"]'), isMuted(store, ch));
        setToggle(q('[data-sm-mixer-solo="' + ch + '"]'), isSoloed(store, ch));
      }
      return true;
    }

    /* ---- Banks: every strip stays in the DOM; one bank is shown by class ---- */

    function applyBank() {
      if (!containerEl || !bankSize) { return; }
      var strips = containerEl.querySelectorAll('[data-sm-mixer-strip]');
      var i;
      for (i = 0; i < strips.length; i++) {
        var ch = Number(strips[i].getAttribute('data-sm-mixer-strip'));
        if (Math.floor((ch - 1) / bankSize) === currentBank) {
          strips[i].classList.remove('is-off-bank');
        } else {
          strips[i].classList.add('is-off-bank');
        }
      }
      var tabs = containerEl.querySelectorAll('[data-sm-mixer-bank]');
      for (i = 0; i < tabs.length; i++) {
        var on = Number(tabs[i].getAttribute('data-sm-mixer-bank')) === currentBank;
        tabs[i].setAttribute('aria-selected', on ? 'true' : 'false');
        if (on) { tabs[i].classList.add('is-active'); } else { tabs[i].classList.remove('is-active'); }
      }
    }

    /* ---- Relative drag shared by the fader and the pan knob ----
       opts: { key, getValue, unitsPerPx(), onValue(v, isFinal), onDoubleTap? } */
    function bindDrag(surfaceEl, opts) {
      function start(startX, startY, isTouch) {
        if (activeDragCleanup) { activeDragCleanup(); }
        var cur = opts.getValue();
        var accum = cur;
        var lastY = startY;
        var moved = 0;
        var fineLatched = false;
        var upp = opts.unitsPerPx();
        dragging = true;
        activeDragKey = opts.key;
        surfaceEl.classList.add('is-dragging');

        function onMove(ev) {
          var cx;
          var cy;
          if (isTouch) {
            if (!ev.touches || ev.touches.length === 0) { return; }
            cx = ev.touches[0].clientX;
            cy = ev.touches[0].clientY;
            if (ev.cancelable) { ev.preventDefault(); }
          } else {
            cx = ev.clientX;
            cy = ev.clientY;
          }
          var step = lastY - cy;
          lastY = cy;
          moved += Math.abs(step);
          if (Math.abs(cx - startX) > FINE_LATCH_PX) { fineLatched = true; }
          var fine = Boolean(ev.shiftKey) || fineLatched;
          accum += step * (fine ? upp / FINE_DIVISOR : upp);
          if (accum < 0) { accum = 0; }
          if (accum > 127) { accum = 127; }
          var rounded = Math.round(accum);
          if (rounded !== cur) {
            cur = rounded;
            opts.onValue(cur, false);
          }
        }

        function cleanup() {
          surfaceEl.classList.remove('is-dragging');
          if (isTouch) {
            window.removeEventListener('touchmove', onMove);
            window.removeEventListener('touchend', finish);
            window.removeEventListener('touchcancel', finish);
          } else {
            window.removeEventListener('mousemove', onMove);
            window.removeEventListener('mouseup', finish);
          }
          activeDragCleanup = null;
          clearDrag();
        }

        function finish() {
          cleanup();
          if (moved <= TAP_SLOP_PX) {
            var now = Date.now();
            if (opts.onDoubleTap && lastTapKey === opts.key && (now - lastTapAt) <= DOUBLE_TAP_MS) {
              lastTapKey = null;
              opts.onDoubleTap();
              return;
            }
            lastTapKey = opts.key;
            lastTapAt = now;
            return;
          }
          lastTapKey = null;
          opts.onValue(cur, true);
        }

        activeDragCleanup = cleanup;
        if (isTouch) {
          window.addEventListener('touchmove', onMove, { passive: false });
          window.addEventListener('touchend', finish);
          window.addEventListener('touchcancel', finish);
        } else {
          window.addEventListener('mousemove', onMove);
          window.addEventListener('mouseup', finish);
        }
      }

      surfaceEl.addEventListener('mousedown', function (ev) {
        if (ev.button !== undefined && ev.button !== 0) { return; }
        if (ev.preventDefault) { ev.preventDefault(); }
        start(ev.clientX, ev.clientY, false);
      });
      surfaceEl.addEventListener('touchstart', function (ev) {
        if (!ev.touches || ev.touches.length !== 1) { return; }
        if (ev.cancelable) { ev.preventDefault(); }
        start(ev.touches[0].clientX, ev.touches[0].clientY, true);
      }, { passive: false });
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

      var bankTabs = containerEl.querySelectorAll('[data-sm-mixer-bank]');
      for (i = 0; i < bankTabs.length; i++) {
        (function (tab) {
          tab.addEventListener('click', function () {
            var n = Number(tab.getAttribute('data-sm-mixer-bank'));
            if (!isNaN(n)) {
              currentBank = n;
              applyBank();
            }
          });
        })(bankTabs[i]);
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

      /* Hidden native ranges: keyboard and screen-reader path for volume and pan. */
      var volInputs = containerEl.querySelectorAll('[data-sm-mixer-vol]');
      for (i = 0; i < volInputs.length; i++) {
        (function (inp) {
          var ch = clampInt(inp.getAttribute('data-sm-mixer-vol'), 1, maxPart);
          inp.addEventListener('input', function () {
            paintVol(ch, setVol(store, ch, inp.value), true);
          });
          inp.addEventListener('change', function () {
            paintVol(ch, setVol(store, ch, inp.value, { immediate: true }), true);
          });
        })(volInputs[i]);
      }

      var panInputs = containerEl.querySelectorAll('[data-sm-mixer-pan]');
      for (i = 0; i < panInputs.length; i++) {
        (function (inp) {
          var ch = clampInt(inp.getAttribute('data-sm-mixer-pan'), 1, maxPart);
          inp.addEventListener('input', function () {
            paintPan(ch, setPan(store, ch, inp.value), true);
          });
          inp.addEventListener('change', function () {
            paintPan(ch, setPan(store, ch, inp.value, { immediate: true }), true);
          });
        })(panInputs[i]);
      }

      var faders = containerEl.querySelectorAll('[data-sm-mixer-fader]');
      for (i = 0; i < faders.length; i++) {
        (function (el) {
          var ch = clampInt(el.getAttribute('data-sm-mixer-fader'), 1, maxPart);
          bindDrag(el, {
            key: 'vol:' + ch,
            getValue: function () { return getVol(store, ch); },
            /* The cap tracks the finger: full travel maps to the track's own height. */
            unitsPerPx: function () {
              var track = el.querySelector ? el.querySelector('.sm-hw-fader-track') : null;
              var rect = track && track.getBoundingClientRect ? track.getBoundingClientRect() : null;
              var h = rect && rect.height > 0 ? rect.height : 127;
              return 127 / Math.max(60, h);
            },
            onValue: function (v, isFinal) {
              paintVol(ch, setVol(store, ch, v, isFinal ? { immediate: true } : undefined));
            }
          });
        })(faders[i]);
      }

      var knobs = containerEl.querySelectorAll('[data-sm-mixer-knob]');
      for (i = 0; i < knobs.length; i++) {
        (function (el) {
          var ch = clampInt(el.getAttribute('data-sm-mixer-knob'), 1, maxPart);
          function centre() {
            paintPan(ch, setPan(store, ch, PAN_CENTER, { immediate: true }));
          }
          bindDrag(el, {
            key: 'pan:' + ch,
            getValue: function () { return getPan(store, ch); },
            unitsPerPx: function () { return KNOB_UNITS_PER_PX; },
            onValue: function (v, isFinal) {
              paintPan(ch, setPan(store, ch, v, isFinal ? { immediate: true } : undefined));
            },
            onDoubleTap: centre
          });
        })(knobs[i]);
      }

      var muteBtns = containerEl.querySelectorAll('[data-sm-mixer-mute]');
      for (i = 0; i < muteBtns.length; i++) {
        (function (btn) {
          btn.addEventListener('click', function () {
            var ch = Number(btn.getAttribute('data-sm-mixer-mute'));
            if (isNaN(ch) || typeof store.setChannelMuted !== 'function') { return; }
            store.setChannelMuted(ch, !isMuted(store, ch));
            syncInPlace(store, synth);
          });
        })(muteBtns[i]);
      }

      var soloBtns = containerEl.querySelectorAll('[data-sm-mixer-solo]');
      for (i = 0; i < soloBtns.length; i++) {
        (function (btn) {
          btn.addEventListener('click', function () {
            var ch = Number(btn.getAttribute('data-sm-mixer-solo'));
            if (isNaN(ch) || typeof store.setChannelSoloed !== 'function') { return; }
            store.setChannelSoloed(ch, !isSoloed(store, ch));
            syncInPlace(store, synth);
          });
        })(soloBtns[i]);
      }
    }

    function renderStripHtml(store, ch, opts) {
      var label = 'Part ' + pad2(ch);
      var isAct = ch === opts.activePart;
      var muted = isMuted(store, ch);
      var soloed = isSoloed(store, ch);
      var vol = getVol(store, ch);
      var pan = getPan(store, ch);
      var pct = volPct(vol);
      var chPatchName = getPatchName(store, ch);
      var offBank = Math.floor((ch - 1) / opts.bankSize) !== opts.bank;
      var cls = 'sm-mixer-strip' +
        (isAct ? ' is-active' : '') +
        (isSilenced(store, ch) ? ' is-silenced' : '') +
        (offBank ? ' is-off-bank' : '');
      var port = ch > 16 ? 'B' : 'A';
      var html = '<div class="' + cls + '" data-sm-mixer-strip="' + ch + '">';

      /* On dual-port synths the bank tabs name the port; the strip only carries it as a hook and tooltip. */
      var portAttr = opts.partCount > 16 ? (' data-sm-mixer-port="' + port + '"') : '';
      var editTitle = 'Edit ' + label + (opts.partCount > 16 ? (' \u00b7 MIDI Port ' + port) : '');
      html += '<button type="button" class="sm-btn sm-btn-ghost sm-mixer-part-btn" data-sm-mixer-edit="' + ch + '"' + portAttr + ' aria-label="' + editTitle + '" title="' + editTitle + '">' + pad2(ch) + '</button>';

      html += '<div class="sm-display sm-mixer-lcd">';
      html += '<span class="sm-mixer-lcd-text" aria-hidden="true">' + esc(chPatchName || 'Default Patch') + '</span>';
      html += '<select class="sm-mixer-patch-select" data-sm-mixer-patch="' + ch + '" aria-label="' + label + ' Patch">';
      html += renderPatchOptionsHtml(opts.patches, chPatchName, isAct, opts.activePatchId);
      html += '</select>';
      html += '</div>';

      html += '<div class="sm-mixer-pan">';
      html += '<input type="range" class="sm-mixer-native" min="0" max="127" value="' + pan + '" data-sm-mixer-pan="' + ch + '" aria-label="' + label + ' Pan" />';
      html += '<div class="sm-mixer-knob" data-sm-mixer-knob="' + ch + '" title="Drag to pan \u00b7 Shift for fine \u00b7 Double-click to center">' + knobSvg(pan) + '</div>';
      html += '<span class="sm-mixer-val" data-sm-mixer-pan-val="' + ch + '">' + formatPan(pan) + '</span>';
      html += '</div>';

      html += '<div class="sm-mixer-vol">';
      html += '<input type="range" class="sm-mixer-native" min="0" max="127" value="' + vol + '" data-sm-mixer-vol="' + ch + '" aria-label="' + label + ' Volume" />';
      html += '<div class="sm-hw-fader-hit sm-mixer-fader" data-sm-mixer-fader="' + ch + '" title="Drag to set volume \u00b7 Shift for fine">';
      html += '<div class="sm-hw-fader-track">';
      html += '<span class="sm-hw-fader-groove" aria-hidden="true"></span>';
      html += '<span class="sm-hw-fader-fill" data-sm-mixer-fill="' + ch + '" style="bottom:0%;height:' + pct + '%;"></span>';
      html += '<span class="sm-hw-fader-cap" data-sm-mixer-cap="' + ch + '" style="bottom:' + pct + '%;"><span class="sm-hw-fader-cap-mark" aria-hidden="true"></span></span>';
      html += '</div>';
      html += '</div>';
      html += '<span class="sm-mixer-val" data-sm-mixer-vol-val="' + ch + '">' + vol + '</span>';
      html += '</div>';

      html += '<button type="button" class="sm-key sm-key-red sm-mixer-mute-btn' + (muted ? ' is-active' : '') + '" data-sm-mixer-mute="' + ch + '" aria-pressed="' + (muted ? 'true' : 'false') + '" aria-label="Mute ' + label + '" title="Mute">';
      html += '<span class="sm-key-led" aria-hidden="true"></span>M</button>';
      html += '<button type="button" class="sm-key sm-key-green sm-mixer-solo-btn' + (soloed ? ' is-active' : '') + '" data-sm-mixer-solo="' + ch + '" aria-pressed="' + (soloed ? 'true' : 'false') + '" aria-label="Solo ' + label + '" title="Solo">';
      html += '<span class="sm-key-led" aria-hidden="true"></span>S</button>';

      html += '</div>';
      return html;
    }

    function render() {
      if (!containerEl || !storeRef) { return; }
      var store = storeRef;
      var C = SM.Components || {};
      var synth = typeof store.getSynth === 'function' ? store.getSynth() : null;

      if (activeDragCleanup) { activeDragCleanup(); }

      if (!synth || !synth.multitimbral) {
        var shortName = synth ? (synth.shortName || synth.name || 'This synth') : 'This synth';
        lastSynthId = synth ? synth.id : null;
        lastPartCount = 0;
        bankSize = 0;
        containerEl.innerHTML =
          '<div class="sm-multi-mixer" data-sm-stage="multi_mixer">' +
          '<div class="sm-mixer-empty" role="region" aria-label="Single-part synth">' +
          '<h2>' + esc(shortName) + ' is a single-part synth.</h2>' +
          '<p>The Mixer is only shown for multitimbral synths with 2 or more parts.</p>' +
          '<button type="button" class="sm-btn sm-btn-primary" data-sm-mixer-back="1">Back to Standard</button>' +
          '</div>' +
          '</div>';
        bindControls(synth || {}, store);
        return;
      }

      var effParts = getEffectiveParts(store, synth);
      var parts = effParts.length ? effParts : [1, 2];
      var activePart = Number(store.activePart || parts[0] || 1);
      var nextBankSize = pickBankSize(parts.length, containerEl.clientWidth);
      var bankCount = Math.ceil(parts.length / nextBankSize);

      if (synth.id !== lastSynthId) {
        lastSynthId = synth.id;
        clearDrag();
        patchUiState.saveOpen = false;
        patchUiState.saveDraftName = '';
        patchUiState.saveDraftTags = [];
        bankSize = 0;
      }
      if (!bankSize || parts.length !== lastPartCount) {
        /* New synth or part count: open on the bank that holds the active part. */
        currentBank = Math.floor((activePart - 1) / nextBankSize);
      } else if (nextBankSize !== bankSize) {
        /* Resize or rotation: keep the first strip that was on screen in view. */
        currentBank = Math.floor((currentBank * bankSize) / nextBankSize);
      }
      bankSize = nextBankSize;
      lastPartCount = parts.length;
      if (currentBank < 0 || currentBank >= bankCount) { currentBank = 0; }

      var patchState = typeof store.getPatchState === 'function' ? (store.getPatchState() || {}) : {};
      var stripOpts = {
        activePart: activePart,
        partCount: parts.length,
        bankSize: bankSize,
        bank: currentBank,
        patches: patchState.patches || synth.patches || [],
        activePatchId: patchState.patchId || ''
      };
      var i;

      var html = '<div class="sm-multi-mixer" data-sm-stage="multi_mixer">';

      html += '<div data-sm-host="patch-bar">';
      if (typeof C.renderPatchBarHtml === 'function') {
        html += C.renderPatchBarHtml(store, patchUiState);
      }
      html += '</div>';

      html += '<div class="sm-mixer-bankrow">';
      html += '<span class="sm-mixer-count">' + parts.length + ' Parts</span>';
      if (bankCount > 1) {
        html += '<div class="sm-tabs sm-mixer-banks" role="tablist" aria-label="Part bank">';
        for (i = 0; i < bankCount; i++) {
          var on = i === currentBank;
          html += '<button type="button" role="tab" class="sm-tab' + (on ? ' is-active' : '') + '" data-sm-mixer-bank="' + i + '" aria-selected="' + (on ? 'true' : 'false') + '">' + esc(bankLabel(i, bankSize, parts.length)) + '</button>';
        }
        html += '</div>';
      }
      html += '<span class="sm-mixer-hint">Tap a part number to edit its sound</span>';
      html += '</div>';

      html += '<div class="sm-mixer-strips" role="region" aria-label="Mixer">';
      for (i = 0; i < parts.length; i++) {
        html += renderStripHtml(store, parts[i], stripOpts);
      }
      html += '</div>';

      html += '</div>';

      containerEl.innerHTML = html;
      bindControls(synth, store);
    }

    function onResize() {
      if (!containerEl || !storeRef || dragging || !lastPartCount) { return; }
      if (pickBankSize(lastPartCount, containerEl.clientWidth) !== bankSize) {
        render();
      }
    }

    return {
      mount: function (container, store) {
        containerEl = container;
        storeRef = store;
        lastSynthId = null;
        lastPartCount = 0;
        bankSize = 0;
        currentBank = 0;
        clearDrag();
        if (typeof window.addEventListener === 'function') {
          window.addEventListener('resize', onResize);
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
        if (typeof window.removeEventListener === 'function') {
          window.removeEventListener('resize', onResize);
        }
        if (activeDragCleanup) { activeDragCleanup(); }
        clearDrag();
        if (containerEl) {
          containerEl.innerHTML = '';
        }
        containerEl = null;
        storeRef = null;
        lastSynthId = null;
        lastPartCount = 0;
        bankSize = 0;
        currentBank = 0;
        patchUiState.saveOpen = false;
        patchUiState.saveDraftName = '';
        patchUiState.saveDraftTags = [];
      }
    };
  }

  SM.Stages.register('multi_mixer', createMultiMixerStage);
})(window);
