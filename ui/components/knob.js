(function (window) {
  'use strict';

  var SynthMod = window.SynthMod = window.SynthMod || {};
  var Components = SynthMod.Components = SynthMod.Components || {};

  var START_DEG = -135;
  var SWEEP_DEG = 270;

  var THEME_KNOB_STYLE = {
    braun: {
      track: '#CFC8BC',
      body: '#E2DDD3',
      bodyStroke: '#C8C0B2',
      pointer: '#1C1B18',
      ghost: '#8C6D46',
      mod: '#3D6B82'
    },
    swiss: {
      track: '#2A2D34',
      body: '#131519',
      bodyStroke: '#2A2D34',
      pointer: '#F4F3EF',
      ghost: '#C98B4A',
      mod: '#F0A500'
    },
    console: {
      track: '#2D343E',
      body: '#13171C',
      bodyStroke: '#38414E',
      pointer: '#E8EDF2',
      ghost: '#E05A47',
      mod: '#4E9AF1'
    },
    fluid: {
      track: '#2C2A32',
      body: '#16151A',
      bodyStroke: '#3A3742',
      pointer: '#FAF8F5',
      ghost: '#F2B84B',
      mod: '#4EA8DE'
    }
  };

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

  function clampVal(v) {
    var n = Math.round(Number(v));
    if (isNaN(n)) {
      return 0;
    }
    if (n < 0) {
      return 0;
    }
    if (n > 127) {
      return 127;
    }
    return n;
  }

  function degToRad(deg) {
    return (deg - 90) * (Math.PI / 180);
  }

  function polar(cx, cy, r, deg) {
    var rad = degToRad(deg);
    return {
      x: cx + r * Math.cos(rad),
      y: cy + r * Math.sin(rad)
    };
  }

  function fmt(n) {
    return String(Math.round(n * 100) / 100);
  }

  function describeArc(cx, cy, r, startDeg, endDeg) {
    var delta = endDeg - startDeg;
    if (Math.abs(delta) < 0.1) {
      return '';
    }
    var a0 = delta >= 0 ? startDeg : endDeg;
    var a1 = delta >= 0 ? endDeg : startDeg;
    var span = a1 - a0;
    if (span >= 359.9) {
      span = 359.9;
      a1 = a0 + span;
    }
    var p0 = polar(cx, cy, r, a0);
    var p1 = polar(cx, cy, r, a1);
    var largeArc = span > 180 ? 1 : 0;
    return 'M' + fmt(p0.x) + ',' + fmt(p0.y) +
      ' A' + fmt(r) + ',' + fmt(r) + ' 0 ' + largeArc + ' 1 ' + fmt(p1.x) + ',' + fmt(p1.y);
  }

  function getAccentColor(themeId, role, explicitAccent) {
    if (explicitAccent) {
      return explicitAccent;
    }
    if (Components.getRoleColor) {
      return Components.getRoleColor(themeId, role || 'tone');
    }
    return '#D94E28';
  }

  function getKnobStyle(themeId) {
    if (themeId && THEME_KNOB_STYLE[themeId]) {
      return THEME_KNOB_STYLE[themeId];
    }
    return THEME_KNOB_STYLE.braun;
  }

  function renderKnobSvg(val, opts) {
    var o = opts || {};
    var v = clampVal(val);
    var size = o.size || 64;
    var stroke = o.stroke || 4.5;
    var themeId = o.themeId || 'braun';
    var style = getKnobStyle(themeId);
    var accent = getAccentColor(themeId, o.role || 'tone', o.accent);
    var modAmt = Number(o.modAmt || 0);
    var ghostVal = (o.ghostVal === null || o.ghostVal === undefined) ? -1 : Number(o.ghostVal);

    var cx = size / 2;
    var cy = size / 2;
    var showMod = !isNaN(modAmt) && Math.abs(modAmt) > 0 && (themeId === 'fluid' || themeId === 'console');
    var outerOffset = showMod ? (stroke + 3) : (stroke * 0.85 + 2);
    var trackR = (size / 2) - outerOffset;
    if (trackR < 8) {
      trackR = 8;
    }
    var bodyR = Math.max(5, trackR - stroke * 1.15);

    var endDeg = START_DEG + SWEEP_DEG;
    var valDeg = START_DEG + (v / 127) * SWEEP_DEG;

    var trackPath = describeArc(cx, cy, trackR, START_DEG, endDeg);
    var valPath = v > 0 ? describeArc(cx, cy, trackR, START_DEG, valDeg) : '';

    var modPathHtml = '';
    if (showMod) {
      var targetVal = clampVal(v + modAmt);
      if (targetVal !== v) {
        var modEndDeg = START_DEG + (targetVal / 127) * SWEEP_DEG;
        var modR = Math.min((size / 2) - 2, trackR + stroke * 0.95);
        var modD = describeArc(cx, cy, modR, valDeg, modEndDeg);
        if (modD) {
          modPathHtml = '<path d="' + modD + '" fill="none" stroke="' + style.mod + '" stroke-width="2" stroke-linecap="round" opacity="0.72" />';
        }
      }
    }

    var pInner = polar(cx, cy, Math.max(1.5, bodyR * 0.24), valDeg);
    var pOuter = polar(cx, cy, Math.max(3, bodyR - 1.5), valDeg);

    var ghostHtml = '';
    if (!isNaN(ghostVal) && ghostVal >= 0 && Math.abs(ghostVal - v) > 2) {
      var clampedGhost = clampVal(ghostVal);
      var ghostDeg = START_DEG + (clampedGhost / 127) * SWEEP_DEG;
      var gp = polar(cx, cy, trackR, ghostDeg);
      ghostHtml = '' +
        '<circle cx="' + fmt(gp.x) + '" cy="' + fmt(gp.y) + '" r="4.2" fill="' + style.ghost + '" fill-opacity="0.28" />' +
        '<circle cx="' + fmt(gp.x) + '" cy="' + fmt(gp.y) + '" r="2.7" fill="' + style.ghost + '" stroke="' + style.body + '" stroke-width="1" />';
    }

    var bodyHtml = '<circle cx="' + fmt(cx) + '" cy="' + fmt(cy) + '" r="' + fmt(bodyR) + '" fill="' + style.body + '" stroke="' + style.bodyStroke + '" stroke-width="1" />';
    var pointerHtml = '<line x1="' + fmt(pInner.x) + '" y1="' + fmt(pInner.y) + '" x2="' + fmt(pOuter.x) + '" y2="' + fmt(pOuter.y) + '" stroke="' + style.pointer + '" stroke-width="' + (size < 52 ? '1.8' : '2.2') + '" stroke-linecap="round" />';

    return '' +
      '<svg class="sm-knob-svg" data-sm-knob-svg="1" width="' + size + '" height="' + size + '" viewBox="0 0 ' + size + ' ' + size + '" aria-hidden="true">' +
      '<path d="' + trackPath + '" fill="none" stroke="' + style.track + '" stroke-width="' + fmt(stroke) + '" stroke-linecap="round" />' +
      (valPath ? '<path d="' + valPath + '" fill="none" stroke="' + accent + '" stroke-width="' + fmt(stroke) + '" stroke-linecap="round" />' : '') +
      modPathHtml +
      bodyHtml +
      pointerHtml +
      ghostHtml +
      '</svg>';
  }

  function renderLabelControlHtml(index, label, defaultLabel, isEditing, isRenamed, isConsole) {
    var safeLabel = escapeHtml(label);
    var safeDefault = escapeHtml(defaultLabel);
    var cls = isConsole ? 'sm-scribble-well' : 'sm-knob-label-wrap';

    if (isEditing) {
      return '' +
        '<div class="' + cls + ' is-editing">' +
        '<input type="text" class="sm-rename-input" data-sm-rename-input="' + index + '" ' +
        'value="' + safeLabel + '" maxlength="24" ' +
        'aria-label="Rename control ' + safeDefault + '" />' +
        '</div>';
    }

    var dotHtml = isRenamed
      ? '<span class="sm-renamed-dot" title="Renamed from ' + safeDefault + '" aria-hidden="true"></span>'
      : '';

    return '' +
      '<div class="' + cls + '">' +
      '<button type="button" class="sm-knob-label-btn" data-sm-rename-trigger="' + index + '" ' +
      'title="Click to rename (default: ' + safeDefault + ')">' +
      '<span class="sm-knob-label-text">' + safeLabel + '</span>' +
      dotHtml +
      '</button>' +
      '</div>';
  }

  function renderKnobCardHtml(opts) {
    var o = opts || {};
    var index = Number(o.index || 0);
    var label = (o.label !== undefined && o.label !== null && String(o.label).length > 0)
      ? String(o.label)
      : String(o.defaultLabel || ('Param ' + (index + 1)));
    var defaultLabel = (o.defaultLabel !== undefined && o.defaultLabel !== null)
      ? String(o.defaultLabel)
      : label;
    var value = clampVal(o.value);
    var addr = o.addr ? String(o.addr) : '';
    var role = o.role || 'tone';
    var modAmt = Number(o.modAmt || 0);
    var ghostVal = (o.ghostVal === null || o.ghostVal === undefined) ? -1 : Number(o.ghostVal);
    var themeId = o.themeId || 'braun';
    var size = o.size || 64;
    var stroke = o.stroke || (size <= 54 ? 4 : 4.5);
    var isEditing = Boolean(o.isEditing);
    var boundCC = (o.boundCC === null || o.boundCC === undefined || o.boundCC === '') ? null : Number(o.boundCC);
    var isLearnActive = Boolean(o.isLearnActive);
    var isLearnTarget = Boolean(o.isLearnTarget);
    var isRenamed = label !== defaultLabel;
    var isConsole = themeId === 'console';
    var accent = getAccentColor(themeId, role, o.accent);
    var hasGhost = !isNaN(ghostVal) && ghostVal >= 0 && Math.abs(ghostVal - value) > 2;

    var cardClasses = ['sm-knob-card', 'role-' + role];
    if (isConsole) {
      cardClasses.push('is-console');
    }
    if (isRenamed) {
      cardClasses.push('is-renamed');
    }
    if (isEditing) {
      cardClasses.push('is-editing');
    }
    if (isLearnActive) {
      cardClasses.push('is-learn-active');
    }
    if (isLearnTarget) {
      cardClasses.push('is-learn-target');
    }

    var labelHtml = renderLabelControlHtml(index, label, defaultLabel, isEditing, isRenamed, isConsole);

    var badgesHtml = '';
    if (boundCC !== null && !isNaN(boundCC)) {
      badgesHtml += '<span class="sm-cc-badge" title="Bound to external MIDI CC ' + boundCC + '">CC ' + boundCC + '</span>';
    }
    if (isLearnActive) {
      badgesHtml += '<span class="sm-learn-badge">' + (isLearnTarget ? 'Target' : 'Learn') + '</span>';
    }
    var ghostBadgeHtml = '<span class="sm-ghost-badge" data-sm-ghost-badge="' + index + '"' +
      (hasGhost ? '' : ' style="display:none;"') +
      ' title="Hardware pickup position">HW ' + (ghostVal >= 0 ? clampVal(ghostVal) : 0) + '</span>';

    var addrHtml = addr ? '<span class="sm-knob-addr">' + escapeHtml(addr) + '</span>' : '';

    var knobSvg = renderKnobSvg(value, {
      size: size,
      stroke: stroke,
      accent: accent,
      themeId: themeId,
      role: role,
      modAmt: modAmt,
      ghostVal: ghostVal
    });

    var metaHtml = '' +
      '<div class="sm-knob-meta">' +
      '<span class="sm-knob-val" data-sm-knob-val="' + index + '">' + value + '</span>' +
      ghostBadgeHtml +
      badgesHtml +
      addrHtml +
      '</div>';

    var dialHtml = '' +
      '<div class="sm-knob-dial" data-sm-knob-dial="' + index + '" ' +
      'role="slider" tabindex="0" ' +
      'aria-valuemin="0" aria-valuemax="127" aria-valuenow="' + value + '" ' +
      'aria-label="' + escapeHtml(label) + '">' +
      '<span class="sm-knob-svg-wrap" data-sm-knob-svg-wrap="' + index + '">' + knobSvg + '</span>' +
      '</div>';

    return '' +
      '<div class="' + cardClasses.join(' ') + '" ' +
      'data-sm-knob-card="' + index + '" ' +
      'data-sm-role="' + escapeHtml(role) + '" ' +
      'data-sm-theme="' + escapeHtml(themeId) + '" ' +
      'data-sm-size="' + size + '" ' +
      'data-sm-stroke="' + stroke + '" ' +
      'data-sm-accent="' + escapeHtml(accent) + '" ' +
      'data-sm-mod-amt="' + modAmt + '" ' +
      'data-sm-ghost-val="' + ghostVal + '">' +
      (isConsole ? labelHtml + dialHtml + metaHtml : dialHtml + metaHtml + labelHtml) +
      '</div>';
  }

  function updateCardLive(cardEl, index, value) {
    if (!cardEl) {
      return;
    }
    var v = clampVal(value);
    var dial = cardEl.querySelector('[data-sm-knob-dial="' + index + '"]');
    var wrap = cardEl.querySelector('[data-sm-knob-svg-wrap="' + index + '"]');
    var valEl = cardEl.querySelector('[data-sm-knob-val="' + index + '"]');
    var ghostBadge = cardEl.querySelector('[data-sm-ghost-badge="' + index + '"]');

    var themeId = cardEl.getAttribute('data-sm-theme') || 'braun';
    var role = cardEl.getAttribute('data-sm-role') || 'tone';
    var size = parseInt(cardEl.getAttribute('data-sm-size') || '64', 10) || 64;
    var stroke = parseFloat(cardEl.getAttribute('data-sm-stroke') || '4.5') || 4.5;
    var accent = cardEl.getAttribute('data-sm-accent') || '';
    var modAmt = parseFloat(cardEl.getAttribute('data-sm-mod-amt') || '0') || 0;
    var ghostVal = parseFloat(cardEl.getAttribute('data-sm-ghost-val') || '-1');
    if (isNaN(ghostVal)) {
      ghostVal = -1;
    }

    if (wrap) {
      wrap.innerHTML = renderKnobSvg(v, {
        size: size,
        stroke: stroke,
        accent: accent,
        themeId: themeId,
        role: role,
        modAmt: modAmt,
        ghostVal: ghostVal
      });
    }
    if (valEl) {
      valEl.textContent = String(v);
    }
    if (dial) {
      dial.setAttribute('aria-valuenow', String(v));
    }
    if (ghostBadge) {
      var showGhost = ghostVal >= 0 && Math.abs(ghostVal - v) > 2;
      ghostBadge.style.display = showGhost ? '' : 'none';
    }
  }

  function bindKnobCards(containerEl, store, opts) {
    if (!containerEl || !store) {
      return;
    }
    var o = opts || {};

    if (typeof containerEl._smKnobCleanup === 'function') {
      containerEl._smKnobCleanup();
      containerEl._smKnobCleanup = null;
    }

    var activeCleanup = null;

    function getPart() {
      return (store.activePart !== undefined && store.activePart !== null) ? store.activePart : 1;
    }

    function applyValue(cardEl, index, nextVal) {
      var v = clampVal(nextVal);
      store.setParam(getPart(), index, v);
      updateCardLive(cardEl, index, v);
      if (typeof o.onDragValue === 'function') {
        o.onDragValue(index, v);
      }
      return v;
    }

    function selectLearnTarget(index) {
      if (typeof o.onSelectLearnTarget === 'function') {
        o.onSelectLearnTarget(index);
      } else if (typeof store.setLearnTargetIndex === 'function') {
        store.setLearnTargetIndex(index);
      }
    }

    function startDrag(cardEl, dialEl, index, startX, startY, isTouch) {
      if (activeCleanup) {
        activeCleanup();
      }
      var part = getPart();
      var startVal = clampVal(store.getParamValue(index));
      var currentVal = startVal;
      var accumVal = startVal;
      var lastY = startY;
      var fineLatched = false;

      dialEl.classList.add('is-dragging');
      cardEl.classList.add('is-dragging');

      if (typeof store.beginGesture === 'function') {
        store.beginGesture(part, index);
      }

      function onMove(ev) {
        var clientX;
        var clientY;
        if (isTouch) {
          if (!ev.touches || ev.touches.length === 0) {
            return;
          }
          clientX = ev.touches[0].clientX;
          clientY = ev.touches[0].clientY;
          if (ev.cancelable) {
            ev.preventDefault();
          }
        } else {
          clientX = ev.clientX;
          clientY = ev.clientY;
        }

        var dx = Math.abs(clientX - startX);
        var dyStep = lastY - clientY;
        lastY = clientY;

        if (dx > 40) {
          fineLatched = true;
        }
        var isFine = Boolean(ev.shiftKey) || fineLatched;
        var pxPerUnit = isFine ? 5.4 : 1.35;

        accumVal = accumVal + (dyStep / pxPerUnit);
        if (accumVal < 0) {
          accumVal = 0;
        }
        if (accumVal > 127) {
          accumVal = 127;
        }

        var nextRounded = Math.round(accumVal);
        if (nextRounded !== currentVal) {
          currentVal = applyValue(cardEl, index, nextRounded);
        }
      }

      function finish() {
        if (activeCleanup) {
          activeCleanup();
        }
        if (typeof store.endGesture === 'function') {
          store.endGesture(part, index, currentVal);
        }
      }

      function cleanup() {
        dialEl.classList.remove('is-dragging');
        cardEl.classList.remove('is-dragging');
        if (isTouch) {
          window.removeEventListener('touchmove', onMove);
          window.removeEventListener('touchend', finish);
          window.removeEventListener('touchcancel', finish);
        } else {
          window.removeEventListener('mousemove', onMove);
          window.removeEventListener('mouseup', finish);
        }
        activeCleanup = null;
      }

      activeCleanup = cleanup;

      if (isTouch) {
        window.addEventListener('touchmove', onMove, { passive: false });
        window.addEventListener('touchend', finish);
        window.addEventListener('touchcancel', finish);
      } else {
        window.addEventListener('mousemove', onMove);
        window.addEventListener('mouseup', finish);
      }
    }

    var cards = containerEl.querySelectorAll('[data-sm-knob-card]');
    var i;
    for (i = 0; i < cards.length; i++) {
      (function (cardEl) {
        var index = parseInt(cardEl.getAttribute('data-sm-knob-card'), 10);
        if (isNaN(index)) {
          return;
        }

        var dialEl = cardEl.querySelector('[data-sm-knob-dial="' + index + '"]');
        var renameBtn = cardEl.querySelector('[data-sm-rename-trigger="' + index + '"]');
        var renameInput = cardEl.querySelector('[data-sm-rename-input="' + index + '"]');

        cardEl.addEventListener('click', function (ev) {
          if (renameInput && ev.target === renameInput) {
            return;
          }
          if (typeof store.isLearnMode === 'function' && store.isLearnMode()) {
            ev.stopPropagation();
            selectLearnTarget(index);
          }
        });

        if (dialEl) {
          dialEl.addEventListener('mousedown', function (ev) {
            if (ev.button !== 0) {
              return;
            }
            if (typeof store.isLearnMode === 'function' && store.isLearnMode()) {
              ev.preventDefault();
              ev.stopPropagation();
              selectLearnTarget(index);
              return;
            }
            ev.preventDefault();
            dialEl.focus();
            startDrag(cardEl, dialEl, index, ev.clientX, ev.clientY, false);
          });

          dialEl.addEventListener('touchstart', function (ev) {
            if (!ev.touches || ev.touches.length === 0) {
              return;
            }
            if (typeof store.isLearnMode === 'function' && store.isLearnMode()) {
              ev.preventDefault();
              ev.stopPropagation();
              selectLearnTarget(index);
              return;
            }
            ev.preventDefault();
            startDrag(cardEl, dialEl, index, ev.touches[0].clientX, ev.touches[0].clientY, true);
          }, { passive: false });

          dialEl.addEventListener('dblclick', function (ev) {
            if (typeof store.isLearnMode === 'function' && store.isLearnMode()) {
              return;
            }
            ev.preventDefault();
            var part = getPart();
            var savedVal = clampVal(store.getSavedParamValue(index));
            if (typeof store.beginGesture === 'function') {
              store.beginGesture(part, index);
            }
            applyValue(cardEl, index, savedVal);
            if (typeof store.endGesture === 'function') {
              store.endGesture(part, index, savedVal);
            }
          });

          dialEl.addEventListener('keydown', function (ev) {
            var key = ev.key;
            if (typeof store.isLearnMode === 'function' && store.isLearnMode() && (key === 'Enter' || key === ' ')) {
              ev.preventDefault();
              selectLearnTarget(index);
              return;
            }

            var step = ev.shiftKey ? 1 : 4;
            var cur = clampVal(store.getParamValue(index));
            var next = null;

            if (key === 'ArrowUp' || key === 'ArrowRight') {
              next = cur + step;
            } else if (key === 'ArrowDown' || key === 'ArrowLeft') {
              next = cur - step;
            } else if (key === 'Home') {
              next = 0;
            } else if (key === 'End') {
              next = 127;
            } else {
              return;
            }

            ev.preventDefault();
            var clamped = clampVal(next);
            var part = getPart();
            if (typeof store.beginGesture === 'function') {
              store.beginGesture(part, index);
            }
            applyValue(cardEl, index, clamped);
            if (typeof store.endGesture === 'function') {
              store.endGesture(part, index, clamped);
            }
          });
        }

        if (renameBtn) {
          renameBtn.addEventListener('click', function (ev) {
            ev.stopPropagation();
            if (typeof store.isLearnMode === 'function' && store.isLearnMode()) {
              selectLearnTarget(index);
              return;
            }
            if (typeof o.onRequestRename === 'function') {
              o.onRequestRename(index);
            }
          });
        }

        if (renameInput) {
          var committed = false;

          function commitRename() {
            if (committed) {
              return;
            }
            committed = true;
            var nextName = renameInput.value ? renameInput.value.replace(/^\s+|\s+$/g, '') : '';
            if (typeof o.onCommitRename === 'function') {
              o.onCommitRename(index, nextName);
            }
          }

          function cancelRename() {
            if (committed) {
              return;
            }
            committed = true;
            if (typeof o.onCancelRename === 'function') {
              o.onCancelRename();
            }
          }

          renameInput.addEventListener('keydown', function (ev) {
            if (ev.key === 'Enter') {
              ev.preventDefault();
              commitRename();
            } else if (ev.key === 'Escape') {
              ev.preventDefault();
              cancelRename();
            }
          });

          renameInput.addEventListener('blur', function () {
            commitRename();
          });

          setTimeout(function () {
            try {
              renameInput.focus();
              renameInput.select();
            } catch (err) {
              // ignore focus failures in detached DOM
            }
          }, 0);
        }
      })(cards[i]);
    }

    containerEl._smKnobCleanup = function () {
      if (activeCleanup) {
        activeCleanup();
      }
    };
  }

  Components.renderKnobSvg = renderKnobSvg;
  Components.renderKnobCardHtml = renderKnobCardHtml;
  Components.bindKnobCards = bindKnobCards;
})(window);
