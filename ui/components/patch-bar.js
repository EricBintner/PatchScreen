(function (window) {
  'use strict';

  var SynthMod = window.SynthMod = window.SynthMod || {};
  var Components = SynthMod.Components = SynthMod.Components || {};
  var Dom = SynthMod.Dom || {};

  var MOOD_TAGS = ['Acid', 'Warm', 'Bass', 'Pad', 'Lead', 'Analog', 'Airy', 'Z-Plane'];

  function escapeHtml(value) {
    if (typeof Dom.escapeHtml === 'function') {
      return Dom.escapeHtml(value);
    }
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

  function pad3(n) {
    var v = Math.floor(Number(n));
    if (isNaN(v) || v < 0) return '000';
    if (v < 10) return '00' + v;
    if (v < 100) return '0' + v;
    return String(v);
  }

  function shortBankCode(bankId) {
    var s = String(bankId || 'U').toLowerCase();
    var m = /^user_(\d+)$/.exec(s);
    if (m) return 'U' + m[1];
    if (s === 'user') return 'U0';
    if (s === 'internal') return 'INT';
    if (s.indexOf('bank_') === 0) return s.slice(5).toUpperCase();
    if (s.indexOf('rom_') === 0) return 'R' + s.slice(4);
    return s.slice(0, 4).toUpperCase();
  }

  function isSlotReserved(bank, slot) {
    if (!bank || !Array.isArray(bank.reserved_slots)) return false;
    var i;
    for (i = 0; i < bank.reserved_slots.length; i++) {
      var rng = bank.reserved_slots[i];
      if (Array.isArray(rng) && rng.length >= 2 && slot >= rng[0] && slot <= rng[1]) {
        return true;
      }
    }
    return false;
  }

  function findBank(storage, bankId) {
    if (!storage || !Array.isArray(storage.banks)) return null;
    var i;
    for (i = 0; i < storage.banks.length; i++) {
      if (storage.banks[i].id === bankId) return storage.banks[i];
    }
    return null;
  }

  function firstWritableBank(storage) {
    if (!storage || !Array.isArray(storage.banks)) return null;
    var i;
    for (i = 0; i < storage.banks.length; i++) {
      if (storage.banks[i].writable) return storage.banks[i];
    }
    return storage.banks[0] || null;
  }

  function renderSyncPillHtml(ps) {
    var state = ps.hwSyncState || 'unlinked';
    var link = ps.hwLink || null;
    if (state === 'unlinked') {
      return '';
    }
    var cls = 'sm-hw-sync-pill is-unlinked';
    var text = '';
    var title = '';

    if (state === 'synced' && link) {
      cls = 'sm-hw-sync-pill is-synced';
      text = 'Synced · ' + shortBankCode(link.bank_id) + ':' + pad3(link.slot);
      title = 'Linked and synced with synth slot ' + String(link.bank_id) + ':' + pad3(link.slot);
    } else if (state === 'local_ahead') {
      cls = 'sm-hw-sync-pill is-ahead';
      text = link ? ('Unsaved to Synth · ' + shortBankCode(link.bank_id) + ':' + pad3(link.slot)) : 'Unsaved to Synth';
      title = 'App edits have not been written to the linked synth slot yet';
    } else if (state === 'hw_only') {
      cls = 'sm-hw-sync-pill is-hw-only';
      text = 'From Synth';
      title = 'Loaded from synth memory — save to keep in your Library';
    } else {
      return '';
    }

    return '<span class="' + cls + '" title="' + escapeHtml(title) + '">' + escapeHtml(text) + '</span>';
  }

  function renderDryRunHtml(dr) {
    if (!dr) return '';
    var cls = dr.blocked ? 'sm-hw-dryrun is-blocked' : 'sm-hw-dryrun is-ok';
    var headText = dr.blocked
      ? ('Blocked: ' + (dr.reason || dr.code || 'Cannot write to slot'))
      : ('Ready to write · ' + (dr.bank_label || dr.bank_id) + ' ' + pad3(dr.slot));
    var details = '';
    if (!dr.blocked || dr.code === 'HARDWARE_WRITE_DISABLED') {
      details = '<div class="sm-hw-dryrun-meta sm-td-mono">' +
        'Name: "' + escapeHtml(dr.current_hw_name || '') + '" &rarr; "' + escapeHtml(dr.next_hw_name || '') + '"' +
        ' &middot; ' + escapeHtml(String(dr.changed_params || 0)) + ' changed' +
        ' &middot; Auto-backup: ON' +
        '</div>';
    }
    var warnHtml = '';
    if (Array.isArray(dr.warnings) && dr.warnings.length > 0) {
      var wList = '';
      var wi;
      for (wi = 0; wi < dr.warnings.length; wi++) {
        wList += '<li>' + escapeHtml(dr.warnings[wi]) + '</li>';
      }
      warnHtml = '<ul class="sm-hw-warn-list">' + wList + '</ul>';
    }
    return '<div class="' + cls + '">' +
      '<div class="sm-hw-dryrun-head">' + escapeHtml(headText) + '</div>' +
      details +
      warnHtml +
      '</div>';
  }

  function formatHwNameCounter(name, maxLen) {
    var s = String(name || '');
    var len = s.length;
    var max = Number(maxLen);
    if (isNaN(max) || max <= 0) {
      return '';
    }
    var over = len > max;
    var text = 'HW Name: ' + len + '/' + max;
    if (over) {
      text += ' (truncates to "' + s.slice(0, max) + '")';
    }
    return { text: text, over: over };
  }

  function renderPatchBarHtml(store, uiState) {
    var state = uiState || {};
    var ps = (store && typeof store.getPatchState === 'function' ? store.getPatchState() : null) || {
      patchId: '',
      patchName: 'Init',
      patchBank: '',
      patchTags: [],
      patches: [],
      dirty: false,
      activeAB: 'A',
      canUndo: false,
      hwLink: null,
      hwSyncState: 'unlinked'
    };

    var storage = typeof store.getHwStorageInfo === 'function'
      ? store.getHwStorageInfo()
      : { tier: 'none', banks: [] };
    var settings = typeof store.getSynthSettings === 'function'
      ? store.getSynthSettings()
      : { experimental_hw_write: false };

    var hasHwStorage = Boolean(storage && storage.tier && storage.tier !== 'none' && Array.isArray(storage.banks) && storage.banks.length > 0);
    var hwNameMax = (storage && typeof storage.name_max_len === 'number' && storage.name_max_len > 0)
      ? storage.name_max_len
      : (hasHwStorage ? 16 : 0);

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
    var redoEnabled = (store && typeof store.canRedo === 'function') ? Boolean(store.canRedo()) : false;
    var redoDisabled = redoEnabled ? '' : ' disabled="disabled"';
    var revertDisabled = ps.dirty ? '' : ' disabled="disabled"';
    var abA = ps.activeAB !== 'B';
    var abMenuOpen = Boolean(state.abMenuOpen);
    var saveOpen = Boolean(state.saveOpen);
    var draftName = (state.saveDraftName !== undefined && state.saveDraftName !== null)
      ? state.saveDraftName
      : (ps.patchName || '');
    var draftTags = Array.isArray(state.saveDraftTags)
      ? state.saveDraftTags
      : (ps.patchTags || []).slice();

    var abMenuHtml = '';
    if (abMenuOpen) {
      abMenuHtml = '' +
        '<div class="sm-ab-menu" role="menu" aria-label="Patch compare and history actions">' +
        '<button type="button" role="menuitem" class="sm-ab-menu-item" data-sm-ab-copy="A:B">Copy A &rarr; B</button>' +
        '<button type="button" role="menuitem" class="sm-ab-menu-item" data-sm-ab-copy="B:A">Copy B &rarr; A</button>' +
        '<button type="button" role="menuitem" class="sm-ab-menu-item" data-sm-patch-revert="1"' + revertDisabled + '>Revert to Saved</button>' +
        '<button type="button" role="menuitem" class="sm-ab-menu-item" data-sm-patch-init="1">Init Patch</button>' +
        '<button type="button" role="menuitem" class="sm-ab-menu-item" data-sm-patch-redo="1"' + redoDisabled + '>Redo</button>' +
        '</div>';
    }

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

      var counterInfo = hwNameMax > 0 ? formatHwNameCounter(draftName, hwNameMax) : null;
      var counterHtml = counterInfo
        ? '<span class="sm-hw-name-counter' + (counterInfo.over ? ' is-over' : '') + '" data-sm-save-name-counter="1" data-sm-hw-name-max="' + hwNameMax + '">' + escapeHtml(counterInfo.text) + '</span>'
        : '';

      var hwSectionHtml = '';
      if (hasHwStorage) {
        var defaultBank = firstWritableBank(storage);
        var chosenBankId = state.saveHwBankId || (ps.hwLink && ps.hwLink.bank_id) || (defaultBank ? defaultBank.id : storage.banks[0].id);
        var chosenBank = findBank(storage, chosenBankId) || defaultBank || storage.banks[0];
        var chosenSlot = (state.saveHwSlot !== undefined && state.saveHwSlot !== null)
          ? Number(state.saveHwSlot)
          : ((ps.hwLink && ps.hwLink.slot != null) ? Number(ps.hwLink.slot) : chosenBank.slot_start);
        var hwEnabled = Boolean(settings && settings.experimental_hw_write);
        var saveToHw = Boolean(state.saveToHw && hwEnabled);
        var reserved = isSlotReserved(chosenBank, chosenSlot);
        var slotWritable = Boolean(chosenBank.writable && !reserved && chosenSlot >= chosenBank.slot_start && chosenSlot <= chosenBank.slot_end);

        var bankOpts = '';
        for (i = 0; i < storage.banks.length; i++) {
          var b = storage.banks[i];
          var bSel = b.id === chosenBank.id ? ' selected="selected"' : '';
          var bTag = b.writable ? '' : ' (Read-Only ROM)';
          bankOpts += '<option value="' + escapeHtml(b.id) + '"' + bSel + '>' + escapeHtml(b.label + bTag) + '</option>';
        }

        var slotHintHtml = '';
        if (!chosenBank.writable) {
          slotHintHtml = '<span class="sm-hw-slot-hint is-blocked">Read-Only ROM &mdash; writes blocked</span>';
        } else if (reserved) {
          slotHintHtml = '<span class="sm-hw-slot-hint is-blocked">Reserved for session recall (locked)</span>';
        } else if (slotWritable) {
          slotHintHtml = '<span class="sm-hw-slot-hint is-writable">Ready to write &middot; Backup created first</span>';
        } else {
          slotHintHtml = '<span class="sm-hw-slot-hint is-blocked">Slot out of range (' + chosenBank.slot_start + '–' + chosenBank.slot_end + ')</span>';
        }

        var gateNotice = '';
        if (!hwEnabled) {
          gateNotice = '<div class="sm-hw-gate-note">' +
            '<span>Synth memory writes are OFF by default for safety.</span> ' +
            '<button type="button" class="sm-btn sm-btn-sm" data-sm-save-open-settings="1">Enable in Setup</button>' +
            '</div>';
        }

        var protectHtml = storage.requires_memory_protect_off
          ? '<p class="sm-hw-protect-note">Reminder: Turn Memory Protect OFF on your synth before writing.</p>'
          : '';

        hwSectionHtml = '' +
          '<div class="sm-save-hw-box">' +
          '<label class="sm-save-hw-toggle">' +
          '<input type="checkbox" data-sm-save-to-hw="1"' + (saveToHw ? ' checked="checked"' : '') + (hwEnabled ? '' : ' disabled="disabled"') + ' /> ' +
          '<span>Also write to synth memory (Beta)</span>' +
          '</label>' +
          gateNotice +
          '<div class="sm-save-hw-controls">' +
          '<select class="sm-select sm-hw-bank-select" data-sm-save-hw-bank="1" aria-label="Synth bank">' + bankOpts + '</select>' +
          '<input type="number" class="sm-text-input sm-hw-slot-input" data-sm-save-hw-slot="1" ' +
          'min="' + chosenBank.slot_start + '" max="' + chosenBank.slot_end + '" value="' + escapeHtml(String(chosenSlot)) + '" aria-label="Synth slot" />' +
          '<button type="button" class="sm-btn sm-btn-sm" data-sm-save-dry-run="1">Preview Write</button>' +
          slotHintHtml +
          '</div>' +
          protectHtml +
          renderDryRunHtml(state.saveDryRunResult || null) +
          '</div>';
      }

      popoverHtml = '' +
        '<div class="sm-save-popover" role="dialog" aria-label="Save Patch">' +
        '<div class="sm-save-row">' +
        '<label class="sm-save-label" for="sm-save-name-input">Patch Name</label>' +
        '<input id="sm-save-name-input" type="text" class="sm-text-input sm-save-name-input" ' +
        'data-sm-save-name="1" maxlength="40" value="' + escapeHtml(draftName) + '" ' +
        'placeholder="Name this patch…" />' +
        counterHtml +
        '</div>' +
        '<div class="sm-save-tags">' +
        '<span class="sm-save-label">Mood Tags</span>' +
        '<div class="sm-tag-chip-row">' + tagsHtml + '</div>' +
        '</div>' +
        hwSectionHtml +
        '<div class="sm-save-actions">' +
        '<button type="button" class="sm-btn sm-btn-primary" data-sm-save-commit="overwrite">Save</button>' +
        '<button type="button" class="sm-btn" data-sm-save-commit="copy">Save Copy</button>' +
        '<button type="button" class="sm-btn sm-btn-ghost" data-sm-save-cancel="1">Cancel</button>' +
        '<span class="sm-save-kbd-hint">Enter to save &middot; Esc to cancel</span>' +
        '</div>' +
        '</div>';
    }

    var canStep = patches.length > 1;
    var stepDisabled = canStep ? '' : ' disabled="disabled"';
    var drawerOpen = Boolean(store && typeof store.isPatchDrawerOpen === 'function' && store.isPatchDrawerOpen());

    return '' +
      '<section class="sm-patch-bar-wrap" aria-label="Patch bar">' +
      '<div class="sm-patch-bar">' +
      '<div class="sm-patch-bar-left sm-patch-oled-window">' +
      '<div class="sm-patch-stepper">' +
      '<button type="button" class="sm-btn sm-btn-sm sm-patch-step-btn" data-sm-patch-prev="1"' + stepDisabled + ' aria-label="Previous patch" title="Previous patch">&lt;</button>' +
      '<select class="sm-patch-select" data-sm-patch-select="1" aria-label="Select patch">' +
      optionsHtml +
      '</select>' +
      '<button type="button" class="sm-btn sm-btn-sm sm-patch-step-btn" data-sm-patch-next="1"' + stepDisabled + ' aria-label="Next patch" title="Next patch">&gt;</button>' +
      '</div>' +
      '<button type="button" class="sm-btn sm-btn-sm sm-patch-browse-btn' + (drawerOpen ? ' is-active' : '') + '" data-sm-patch-browse="1" aria-expanded="' + (drawerOpen ? 'true' : 'false') + '" title="Search and browse patch library">Browse&hellip;</button>' +
      '<span class="sm-dirty-pill ' + dirtyCls + '" aria-live="polite">' +
      '<span class="sm-dirty-dot" aria-hidden="true"></span>' +
      '<span>' + dirtyText + '</span>' +
      '</span>' +
      renderSyncPillHtml(ps) +
      '</div>' +
      '<div class="sm-patch-bar-right">' +
      '<button type="button" class="sm-btn sm-hw-switch" data-sm-patch-undo="1"' + undoDisabled + ' title="Undo last edit (Cmd/Ctrl+Z)">Undo</button>' +
      '<div class="sm-ab-wrap">' +
      '<div class="sm-seg-group sm-ab-group" role="group" aria-label="A/B Compare">' +
      '<button type="button" class="sm-seg-btn sm-hw-switch' + (abA ? ' is-active' : '') + '" data-sm-ab="A" aria-pressed="' + (abA ? 'true' : 'false') + '"><span class="sm-hw-switch-led" aria-hidden="true"></span>A</button>' +
      '<button type="button" class="sm-seg-btn sm-hw-switch' + (!abA ? ' is-active' : '') + '" data-sm-ab="B" aria-pressed="' + (!abA ? 'true' : 'false') + '"><span class="sm-hw-switch-led" aria-hidden="true"></span>B</button>' +
      '<button type="button" class="sm-seg-btn sm-hw-switch sm-ab-caret' + (abMenuOpen ? ' is-active' : '') + '" data-sm-ab-menu-toggle="1" aria-haspopup="menu" aria-expanded="' + (abMenuOpen ? 'true' : 'false') + '" aria-label="More patch compare actions" title="Copy A/B, Revert, Init, Redo">&#9662;</button>' +
      '</div>' +
      abMenuHtml +
      '</div>' +
      '<button type="button" class="sm-btn sm-hw-switch" data-sm-patch-mutate="1" title="Subtle tone variation (±15%)">Mutate</button>' +
      '<button type="button" class="sm-btn sm-hw-switch' + ((ps.dirty || saveOpen) ? ' sm-btn-primary' : '') + '" ' +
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

    var prevBtn = containerEl.querySelector('[data-sm-patch-prev]');
    if (prevBtn) {
      prevBtn.addEventListener('click', function () {
        if (typeof store.stepPatch === 'function') {
          store.stepPatch(-1);
        }
        state.saveOpen = false;
        state.abMenuOpen = false;
        notify();
      });
    }

    var nextBtn = containerEl.querySelector('[data-sm-patch-next]');
    if (nextBtn) {
      nextBtn.addEventListener('click', function () {
        if (typeof store.stepPatch === 'function') {
          store.stepPatch(1);
        }
        state.saveOpen = false;
        state.abMenuOpen = false;
        notify();
      });
    }

    var browseBtn = containerEl.querySelector('[data-sm-patch-browse]');
    if (browseBtn) {
      browseBtn.addEventListener('click', function () {
        state.saveOpen = false;
        state.abMenuOpen = false;
        if (typeof store.togglePatchDrawer === 'function') {
          store.togglePatchDrawer();
        } else if (typeof store.openUtility === 'function') {
          store.openUtility('patches');
        }
        notify();
      });
    }

    var patchSelect = containerEl.querySelector('[data-sm-patch-select]');
    if (patchSelect) {
      patchSelect.addEventListener('change', function () {
        if (typeof store.selectPatch === 'function') {
          store.selectPatch(patchSelect.value);
        }
        state.saveOpen = false;
        state.abMenuOpen = false;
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
          state.abMenuOpen = false;
          notify();
        });
      })(abBtns[i]);
    }

    var abMenuToggle = containerEl.querySelector('[data-sm-ab-menu-toggle]');
    if (abMenuToggle) {
      abMenuToggle.addEventListener('click', function () {
        state.abMenuOpen = !state.abMenuOpen;
        notify();
      });
    }

    var abCopyBtns = containerEl.querySelectorAll('[data-sm-ab-copy]');
    for (i = 0; i < abCopyBtns.length; i++) {
      (function (btn) {
        btn.addEventListener('click', function () {
          var spec = String(btn.getAttribute('data-sm-ab-copy') || 'A:B').split(':');
          if (typeof store.copyAB === 'function') {
            store.copyAB(spec[0] || 'A', spec[1] || 'B');
          }
          state.abMenuOpen = false;
          notify();
        });
      })(abCopyBtns[i]);
    }

    var revertBtn = containerEl.querySelector('[data-sm-patch-revert]');
    if (revertBtn) {
      revertBtn.addEventListener('click', function () {
        if (typeof store.revertPatch === 'function') {
          store.revertPatch();
        }
        state.abMenuOpen = false;
        notify();
      });
    }

    var initBtn = containerEl.querySelector('[data-sm-patch-init]');
    if (initBtn) {
      initBtn.addEventListener('click', function () {
        if (typeof store.initPatch === 'function') {
          store.initPatch();
        }
        state.abMenuOpen = false;
        notify();
      });
    }

    var redoBtn = containerEl.querySelector('[data-sm-patch-redo]');
    if (redoBtn) {
      redoBtn.addEventListener('click', function () {
        if (typeof store.redo === 'function') {
          store.redo();
        }
        state.abMenuOpen = false;
        notify();
      });
    }

    var mutateBtn = containerEl.querySelector('[data-sm-patch-mutate]');
    if (mutateBtn) {
      mutateBtn.addEventListener('click', function () {
        if (typeof store.mutatePatch === 'function') {
          store.mutatePatch();
        }
        state.abMenuOpen = false;
        notify();
      });
    }

    var saveToggle = containerEl.querySelector('[data-sm-patch-save-toggle]');
    if (saveToggle) {
      saveToggle.addEventListener('click', function () {
        var ps = store.getPatchState() || {};
        state.abMenuOpen = false;
        if (!state.saveOpen) {
          var stInfo = typeof store.getHwStorageInfo === 'function' ? store.getHwStorageInfo() : { tier: 'none', banks: [] };
          var defBank = firstWritableBank(stInfo);
          state.saveOpen = true;
          state.saveDraftName = ps.patchName || '';
          state.saveDraftTags = Array.isArray(ps.patchTags) ? ps.patchTags.slice() : [];
          state.saveToHw = false;
          state.saveDryRunResult = null;
          state.saveHwBankId = (ps.hwLink && ps.hwLink.bank_id) || (defBank ? defBank.id : '');
          state.saveHwSlot = (ps.hwLink && ps.hwLink.slot != null) ? Number(ps.hwLink.slot) : (defBank ? defBank.slot_start : 0);
        } else {
          state.saveOpen = false;
        }
        notify();
      });
    }

    var nameInput = containerEl.querySelector('[data-sm-save-name]');
    var counterEl = containerEl.querySelector('[data-sm-save-name-counter]');
    function commitSave(asCopy) {
      var ps = store.getPatchState() || {};
      var rawName = nameInput ? nameInput.value : state.saveDraftName;
      var trimmed = rawName ? String(rawName).replace(/^\s+|\s+$/g, '') : '';
      var finalName = trimmed || ps.patchName || 'Untitled Patch';
      var tags = Array.isArray(state.saveDraftTags) ? state.saveDraftTags.slice() : [];
      var saved = null;
      if (typeof store.savePatch === 'function') {
        saved = store.savePatch({
          name: finalName,
          tags: tags,
          asCopy: Boolean(asCopy)
        });
      }
      if (state.saveToHw && typeof store.writeHwSlot === 'function') {
        var hwRes = store.writeHwSlot({
          preset_id: saved && saved.id ? saved.id : ps.patchId,
          name: finalName,
          bank_id: state.saveHwBankId,
          slot: Number(state.saveHwSlot),
          dry_run: false,
          allow_hw_write: true
        });
        if (hwRes && !hwRes.ok) {
          state.saveDryRunResult = {
            blocked: true,
            code: hwRes.code,
            reason: hwRes.error || 'Write blocked',
            warnings: []
          };
          notify();
          return;
        }
      }
      state.saveOpen = false;
      state.saveDryRunResult = null;
      notify();
    }

    var saveToHwChk = containerEl.querySelector('[data-sm-save-to-hw]');
    if (saveToHwChk) {
      saveToHwChk.addEventListener('change', function () {
        state.saveToHw = Boolean(saveToHwChk.checked);
        notify();
      });
    }

    var saveBankSel = containerEl.querySelector('[data-sm-save-hw-bank]');
    if (saveBankSel) {
      saveBankSel.addEventListener('change', function () {
        state.saveHwBankId = saveBankSel.value;
        state.saveDryRunResult = null;
        notify();
      });
    }

    var saveSlotInp = containerEl.querySelector('[data-sm-save-hw-slot]');
    if (saveSlotInp) {
      saveSlotInp.addEventListener('input', function () {
        state.saveHwSlot = Number(saveSlotInp.value);
        state.saveDryRunResult = null;
      });
      saveSlotInp.addEventListener('change', function () {
        state.saveHwSlot = Number(saveSlotInp.value);
        state.saveDryRunResult = null;
        notify();
      });
    }

    var dryRunBtn = containerEl.querySelector('[data-sm-save-dry-run]');
    if (dryRunBtn) {
      dryRunBtn.addEventListener('click', function () {
        var ps = store.getPatchState() || {};
        var rawName = nameInput ? nameInput.value : state.saveDraftName;
        var trimmed = rawName ? String(rawName).replace(/^\s+|\s+$/g, '') : '';
        if (typeof store.previewHwWrite === 'function') {
          state.saveDryRunResult = store.previewHwWrite({
            preset_id: ps.patchId,
            name: trimmed || ps.patchName || 'Untitled',
            bank_id: state.saveHwBankId,
            slot: Number(state.saveHwSlot)
          });
        }
        notify();
      });
    }

    var openSettingsBtn = containerEl.querySelector('[data-sm-save-open-settings]');
    if (openSettingsBtn) {
      openSettingsBtn.addEventListener('click', function () {
        state.saveOpen = false;
        if (typeof store.openUtility === 'function') {
          store.openUtility('setup');
        }
        notify();
      });
    }

    if (nameInput) {
      nameInput.addEventListener('input', function () {
        state.saveDraftName = nameInput.value;
        if (counterEl) {
          var maxLen = parseInt(counterEl.getAttribute('data-sm-hw-name-max') || '0', 10);
          var info = formatHwNameCounter(nameInput.value, maxLen);
          if (info) {
            counterEl.textContent = info.text;
            if (info.over) {
              counterEl.classList.add('is-over');
            } else {
              counterEl.classList.remove('is-over');
            }
          }
        }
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

  Components.renderPatchBarHtml = renderPatchBarHtml;
  Components.bindPatchBar = bindPatchBar;
})(window);
