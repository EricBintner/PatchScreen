(function (window) {
  'use strict';

  var SynthMod = window.SynthMod = window.SynthMod || {};
  var Components = SynthMod.Components = SynthMod.Components || {};

  var MOOD_TAGS = ['Acid', 'Warm', 'Bass', 'Pad', 'Lead', 'Analog', 'Airy', 'Z-Plane'];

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

  function hasTag(list, tag) {
    if (!list || !list.length) {
      return false;
    }
    var target = String(tag).toLowerCase();
    var i;
    for (i = 0; i < list.length; i++) {
      if (String(list[i]).toLowerCase() === target) {
        return true;
      }
    }
    return false;
  }

  function renderPatchBarHtml(store, uiState) {
    var state = uiState || {};
    var synth = store.getSynth() || { name: 'Synth', shortName: 'Synth', badge: '' };
    var ps = store.getPatchState() || {
      patchId: '',
      patchName: 'Init',
      patchBank: '',
      patchTags: [],
      patches: [],
      dirty: false,
      activeAB: 'A',
      canUndo: false
    };

    var patches = ps.patches || [];
    var optionsHtml = '';
    var i;
    var p;
    var selected;
    var label;
    for (i = 0; i < patches.length; i++) {
      p = patches[i];
      selected = p.id === ps.patchId ? ' selected="selected"' : '';
      label = (p.bank ? (p.bank + ' · ') : '') + p.name;
      optionsHtml += '<option value="' + escapeHtml(p.id) + '"' + selected + '>' + escapeHtml(label) + '</option>';
    }

    var dirtyCls = ps.dirty ? 'is-dirty' : 'is-saved';
    var dirtyText = ps.dirty ? 'Edited' : 'Saved';
    var undoDisabled = ps.canUndo ? '' : ' disabled="disabled"';
    var abA = ps.activeAB !== 'B';
    var saveOpen = Boolean(state.saveOpen);
    var draftName = (state.saveDraftName !== undefined && state.saveDraftName !== null)
      ? state.saveDraftName
      : (ps.patchName || '');
    var draftTags = Array.isArray(state.saveDraftTags)
      ? state.saveDraftTags
      : (ps.patchTags || []).slice();

    var popoverHtml = '';
    if (saveOpen) {
      var tagsHtml = '';
      var t;
      var activeCls;
      for (t = 0; t < MOOD_TAGS.length; t++) {
        activeCls = hasTag(draftTags, MOOD_TAGS[t]) ? ' is-active' : '';
        tagsHtml += '<button type="button" class="sm-tag-chip' + activeCls + '" ' +
          'data-sm-save-tag="' + escapeHtml(MOOD_TAGS[t]) + '" ' +
          'aria-pressed="' + (activeCls ? 'true' : 'false') + '">' +
          escapeHtml(MOOD_TAGS[t]) + '</button>';
      }

      popoverHtml = '' +
        '<div class="sm-save-popover" role="dialog" aria-label="Save Patch">' +
        '<div class="sm-save-row">' +
        '<label class="sm-save-label" for="sm-save-name-input">Patch Name</label>' +
        '<input id="sm-save-name-input" type="text" class="sm-text-input sm-save-name-input" ' +
        'data-sm-save-name="1" maxlength="40" value="' + escapeHtml(draftName) + '" ' +
        'placeholder="Name this patch…" />' +
        '</div>' +
        '<div class="sm-save-tags">' +
        '<span class="sm-save-label">Mood Tags</span>' +
        '<div class="sm-tag-chip-row">' + tagsHtml + '</div>' +
        '</div>' +
        '<div class="sm-save-actions">' +
        '<button type="button" class="sm-btn sm-btn-primary" data-sm-save-commit="overwrite">Save</button>' +
        '<button type="button" class="sm-btn" data-sm-save-commit="copy">Save Copy</button>' +
        '<button type="button" class="sm-btn sm-btn-ghost" data-sm-save-cancel="1">Cancel</button>' +
        '</div>' +
        '</div>';
    }

    var badgeText = synth.shortName || synth.name || 'Synth';
    var subBadge = synth.badge ? '<span class="sm-synth-subbadge">' + escapeHtml(synth.badge) + '</span>' : '';

    return '' +
      '<section class="sm-patch-bar-wrap" aria-label="Patch safety bar">' +
      '<div class="sm-patch-bar">' +
      '<div class="sm-patch-bar-left">' +
      '<div class="sm-synth-badge">' +
      '<span class="sm-synth-badge-name">' + escapeHtml(badgeText) + '</span>' +
      subBadge +
      '</div>' +
      '<select class="sm-patch-select" data-sm-patch-select="1" aria-label="Select patch">' +
      optionsHtml +
      '</select>' +
      '<span class="sm-dirty-pill ' + dirtyCls + '" aria-live="polite">' +
      '<span class="sm-dirty-dot" aria-hidden="true"></span>' +
      '<span>' + dirtyText + '</span>' +
      '</span>' +
      '</div>' +
      '<div class="sm-patch-bar-right">' +
      '<button type="button" class="sm-btn" data-sm-patch-undo="1"' + undoDisabled + ' title="Undo last edit">Undo</button>' +
      '<div class="sm-seg-group sm-ab-group" role="group" aria-label="A/B Compare">' +
      '<button type="button" class="sm-seg-btn' + (abA ? ' is-active' : '') + '" data-sm-ab="A" aria-pressed="' + (abA ? 'true' : 'false') + '">A</button>' +
      '<button type="button" class="sm-seg-btn' + (!abA ? ' is-active' : '') + '" data-sm-ab="B" aria-pressed="' + (!abA ? 'true' : 'false') + '">B</button>' +
      '</div>' +
      '<button type="button" class="sm-btn" data-sm-patch-mutate="1" title="Bounded tone variation (±15%)">Mutate</button>' +
      '<button type="button" class="sm-btn' + ((ps.dirty || saveOpen) ? ' sm-btn-primary' : '') + '" ' +
      'data-sm-patch-save-toggle="1" aria-expanded="' + (saveOpen ? 'true' : 'false') + '">Save Patch</button>' +
      '</div>' +
      '</div>' +
      popoverHtml +
      '</section>';
  }

  function bindPatchBar(containerEl, store, uiState, rerender) {
    if (!containerEl || !store) {
      return;
    }
    var state = uiState || {};
    var notify = typeof rerender === 'function' ? rerender : function () {};

    var patchSelect = containerEl.querySelector('[data-sm-patch-select]');
    if (patchSelect) {
      patchSelect.addEventListener('change', function () {
        if (typeof store.selectPatch === 'function') {
          store.selectPatch(patchSelect.value);
        }
        state.saveOpen = false;
        notify();
      });
    }

    var undoBtn = containerEl.querySelector('[data-sm-patch-undo]');
    if (undoBtn) {
      undoBtn.addEventListener('click', function () {
        if (typeof store.undo === 'function') {
          store.undo();
        }
        notify();
      });
    }

    var abBtns = containerEl.querySelectorAll('[data-sm-ab]');
    var i;
    for (i = 0; i < abBtns.length; i++) {
      (function (btn) {
        btn.addEventListener('click', function () {
          var slot = btn.getAttribute('data-sm-ab') === 'B' ? 'B' : 'A';
          if (typeof store.switchAB === 'function') {
            store.switchAB(slot);
          }
          notify();
        });
      })(abBtns[i]);
    }

    var mutateBtn = containerEl.querySelector('[data-sm-patch-mutate]');
    if (mutateBtn) {
      mutateBtn.addEventListener('click', function () {
        if (typeof store.mutatePatch === 'function') {
          store.mutatePatch();
        }
        notify();
      });
    }

    var saveToggle = containerEl.querySelector('[data-sm-patch-save-toggle]');
    if (saveToggle) {
      saveToggle.addEventListener('click', function () {
        var ps = store.getPatchState() || {};
        if (!state.saveOpen) {
          state.saveOpen = true;
          state.saveDraftName = ps.patchName || '';
          state.saveDraftTags = Array.isArray(ps.patchTags) ? ps.patchTags.slice() : [];
        } else {
          state.saveOpen = false;
        }
        notify();
      });
    }

    var nameInput = containerEl.querySelector('[data-sm-save-name]');
    function commitSave(asCopy) {
      var ps = store.getPatchState() || {};
      var rawName = nameInput ? nameInput.value : state.saveDraftName;
      var trimmed = rawName ? String(rawName).replace(/^\s+|\s+$/g, '') : '';
      var finalName = trimmed || ps.patchName || 'Untitled Patch';
      var tags = Array.isArray(state.saveDraftTags) ? state.saveDraftTags.slice() : [];
      if (typeof store.savePatch === 'function') {
        store.savePatch({
          name: finalName,
          tags: tags,
          asCopy: Boolean(asCopy)
        });
      }
      state.saveOpen = false;
      notify();
    }

    if (nameInput) {
      nameInput.addEventListener('input', function () {
        state.saveDraftName = nameInput.value;
      });
      nameInput.addEventListener('keydown', function (ev) {
        if (ev.key === 'Enter') {
          ev.preventDefault();
          commitSave(false);
        } else if (ev.key === 'Escape') {
          ev.preventDefault();
          state.saveOpen = false;
          notify();
        }
      });
    }

    var tagBtns = containerEl.querySelectorAll('[data-sm-save-tag]');
    for (i = 0; i < tagBtns.length; i++) {
      (function (btn) {
        btn.addEventListener('click', function () {
          var tag = btn.getAttribute('data-sm-save-tag');
          var nextTags = Array.isArray(state.saveDraftTags) ? state.saveDraftTags.slice() : [];
          var foundIdx = -1;
          var j;
          for (j = 0; j < nextTags.length; j++) {
            if (String(nextTags[j]).toLowerCase() === String(tag).toLowerCase()) {
              foundIdx = j;
              break;
            }
          }
          if (foundIdx >= 0) {
            nextTags.splice(foundIdx, 1);
          } else {
            nextTags.push(tag);
          }
          state.saveDraftTags = nextTags;
          notify();
        });
      })(tagBtns[i]);
    }

    var commitBtns = containerEl.querySelectorAll('[data-sm-save-commit]');
    for (i = 0; i < commitBtns.length; i++) {
      (function (btn) {
        btn.addEventListener('click', function () {
          var mode = btn.getAttribute('data-sm-save-commit');
          commitSave(mode === 'copy');
        });
      })(commitBtns[i]);
    }

    var cancelBtn = containerEl.querySelector('[data-sm-save-cancel]');
    if (cancelBtn) {
      cancelBtn.addEventListener('click', function () {
        state.saveOpen = false;
        notify();
      });
    }
  }

  function renderBroadcastBarHtml(store) {
    var last = (store && typeof store.getLastBroadcast === 'function')
      ? store.getLastBroadcast()
      : null;
    var synth = (store && typeof store.getSynth === 'function')
      ? (store.getSynth() || {})
      : {};

    if (!last) {
      var slug = synth.oscSlug || synth.id || 'synth';
      var dawTarget = synth.dawName || synth.shortName || 'DAW Host';
      return '' +
        '<footer class="sm-broadcast-bar" aria-label="Live name broadcast status">' +
        '<div class="sm-broadcast-lead">' +
        '<span class="sm-broadcast-dot" aria-hidden="true"></span>' +
        '<span class="sm-broadcast-title">Live Name Broadcast</span>' +
        '</div>' +
        '<div class="sm-broadcast-items">' +
        '<span class="sm-broadcast-hint">Click any control label to rename &amp; broadcast</span>' +
        '<span class="sm-broadcast-chip"><span class="sm-bc-k">DAW</span> <span class="sm-bc-v">' + escapeHtml(dawTarget) + '</span></span>' +
        '<span class="sm-broadcast-chip"><span class="sm-bc-k">MIDI-CI / OSC</span> <span class="sm-bc-v">/' + escapeHtml(slug) + '/*</span></span>' +
        '<span class="sm-broadcast-chip"><span class="sm-bc-k">Controller OLED</span> <span class="sm-bc-v">Ready</span></span>' +
        '</div>' +
        '</footer>';
    }

    var oledText = String(last.label || '').slice(0, 16);
    var slotText = last.dawTarget ? String(last.dawTarget) : ('Slot ' + String(last.slot !== undefined ? last.slot : last.paramIndex));
    var oscText = last.oscPath ? String(last.oscPath) : ('/' + (last.synthId || synth.id || 'synth') + '/p' + last.paramIndex);

    return '' +
      '<footer class="sm-broadcast-bar is-active" aria-label="Live name broadcast status">' +
      '<div class="sm-broadcast-lead">' +
      '<span class="sm-broadcast-dot is-live" aria-hidden="true"></span>' +
      '<span class="sm-broadcast-title">Live Name Broadcast</span>' +
      '</div>' +
      '<div class="sm-broadcast-items">' +
      '<span class="sm-broadcast-chip is-name"><span class="sm-bc-k">Renamed</span> <span class="sm-bc-v">' + escapeHtml(last.label) + '</span></span>' +
      '<span class="sm-broadcast-chip"><span class="sm-bc-k">DAW Slot</span> <span class="sm-bc-v">' + escapeHtml(slotText) + '</span></span>' +
      '<span class="sm-broadcast-chip"><span class="sm-bc-k">MIDI-CI / OSC</span> <span class="sm-bc-v">' + escapeHtml(oscText) + '</span></span>' +
      '<span class="sm-broadcast-chip is-oled"><span class="sm-bc-k">Controller OLED</span> <span class="sm-bc-v sm-oled-text">' + escapeHtml(oledText) + '</span></span>' +
      '</div>' +
      '</footer>';
  }

  Components.renderPatchBarHtml = renderPatchBarHtml;
  Components.bindPatchBar = bindPatchBar;
  Components.renderBroadcastBarHtml = renderBroadcastBarHtml;
})(window);
