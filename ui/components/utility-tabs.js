(function (window) {
  'use strict';

  var PatchScreen = window.PatchScreen = window.PatchScreen || {};
  var Components = PatchScreen.Components = PatchScreen.Components || {};
  var Dom = PatchScreen.Dom || {};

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

  function getAllSynths() {
    var map = PatchScreen.SYNTHS || {};
    var order = ['xl7', 'p2000', 'm1000', 'jv1080', 'blofeld', 'rev2', 'tx81z'];
    var list = [];
    var seen = {};
    var i;
    var k;
    for (i = 0; i < order.length; i++) {
      k = order[i];
      if (map[k]) {
        list.push(map[k]);
        seen[k] = true;
      }
    }
    var keys = Object.keys(map);
    for (i = 0; i < keys.length; i++) {
      k = keys[i];
      if (!seen[k] && map[k]) {
        list.push(map[k]);
      }
    }
    return list;
  }

  function pad3(n) {
    var v = Math.floor(Number(n));
    if (isNaN(v) || v < 0) return '000';
    if (v < 10) return '00' + v;
    if (v < 100) return '0' + v;
    return String(v);
  }

  function formatVerificationLabel(v) {
    var s = String(v || 'draft');
    if (s === 'hardware_verified') return 'Hardware Verified';
    if (s === 'official_beta') return 'Beta';
    if (s === 'community_beta') return 'Community Profile';
    return 'Draft';
  }

  function formatTierLabel(t) {
    var s = String(t || 'none');
    if (s === 'slot_read_write_with_names') return 'Full Bank + Names';
    if (s === 'slot_read_write') return 'Bank Read & Write';
    if (s === 'bank_container') return 'Full-Bank Backup Write';
    if (s === 'edit_buffer_only') return 'Live Sound Only';
    return 'App Library Only';
  }

  function formatSoftThruLabel(val) {
    var s = String(val || 'auto').toLowerCase();
    if (s === 'on') return 'On';
    if (s === 'off') return 'Off';
    return 'Auto';
  }

  function formatControlSource(owner) {
    var s = String(owner || 'Local UI');
    if (s === 'Local UI') return 'This Screen';
    return s;
  }

  function isUserDeletablePatch(p) {
    if (!p) return false;
    return Boolean(
      p.isUser ||
      p.bank === 'User Copy' ||
      String(p.id || '').indexOf('-copy-') !== -1 ||
      String(p.id || '').indexOf('-imp-') !== -1 ||
      String(p.id || '').indexOf('-hw-') !== -1
    );
  }

  function filterPatches(patches, searchQuery, tagFilter) {
    var q = searchQuery ? String(searchQuery).replace(/^\s+|\s+$/g, '').toLowerCase() : '';
    var tag = tagFilter ? String(tagFilter).toLowerCase() : '';
    var out = [];
    var i;
    var p;
    var tags;
    var hay;
    for (i = 0; i < patches.length; i++) {
      p = patches[i];
      tags = Array.isArray(p.tags) ? p.tags : [];
      if (tag && !hasTag(tags, tag)) {
        continue;
      }
      if (q) {
        hay = (String(p.name || '') + ' ' + String(p.bank || '') + ' ' + tags.join(' ')).toLowerCase();
        if (hay.indexOf(q) === -1) {
          continue;
        }
      }
      out.push(p);
    }
    return out;
  }

  function isLiveHubMode(store) {
    if (!store || typeof store.getDiagnostics !== 'function') {
      return false;
    }
    var d = store.getDiagnostics() || {};
    return d.mode === 'Live Hub' || d.wsStatus === 'connected';
  }

  function getRecallProgressSafe(store) {
    if (store && typeof store.getRecallProgress === 'function') {
      var rp = store.getRecallProgress();
      if (rp) {
        return rp;
      }
    }
    if (store && typeof store.getDiagnostics === 'function') {
      var d = store.getDiagnostics() || {};
      if (d.recallProgress) {
        return d.recallProgress;
      }
    }
    return null;
  }

  function renderRecallBannerHtml(store) {
    var rp = getRecallProgressSafe(store);
    if (!rp) {
      return '';
    }
    var done = rp.parts_done || 0;
    var total = rp.parts_total || 1;
    var pct = Math.max(0, Math.min(100, Math.round((done / total) * 100)));
    var etaSec = rp.eta_ms ? (Math.round(rp.eta_ms / 100) / 10).toFixed(1) + 's left' : '';
    var cancelBtn = rp.cancelable !== false
      ? '<button type="button" class="sm-btn sm-btn-sm" data-sm-recall-cancel="1">Cancel</button>'
      : '';

    return '' +
      '<section class="sm-codec-card" aria-label="Session recall progress">' +
      '<div class="sm-codec-head">' +
      '<div>' +
      '<h3 class="sm-section-title">Restoring synth parts&hellip;</h3>' +
      '<p class="sm-section-sub sm-td-mono">' +
      escapeHtml(String(done) + ' / ' + String(total) + ' parts' + (etaSec ? ' · ' + etaSec : '')) +
      '</p>' +
      '</div>' +
      '<div class="sm-codec-actions">' +
      '<span class="sm-badge sm-badge-accent sm-td-mono">' + escapeHtml(String(pct) + '%') + '</span>' +
      cancelBtn +
      '</div>' +
      '</div>' +
      '<div class="sm-cg-mod-track" style="width:100%;height:8px;margin-right:0;">' +
      '<div class="sm-cg-mod-fill" style="left:0;width:' + String(pct) + '%;"></div>' +
      '</div>' +
      '</section>';
  }

  function renderHubSummaryStripHtml(store) {
    var d = typeof store.getDiagnostics === 'function' ? (store.getDiagnostics() || {}) : {};
    var softThru = d.softThru || 'auto';
    var daw = d.dawOwnership || { owner: 'Local UI', locked: false };
    var dawLabel = formatControlSource(daw.owner);
    var dawCls = daw.locked ? 'sm-badge sm-badge-accent' : 'sm-badge sm-badge-sync';
    var thruCls = softThru === 'off' ? 'sm-badge' : 'sm-badge sm-badge-sync';
    var pairCls = d.hasToken ? 'sm-badge sm-badge-sync' : 'sm-badge';
    var pairText = d.hasToken ? 'Paired' : 'Unpaired';
    var modeCls = d.wsStatus === 'connected' ? 'sm-badge sm-badge-sync' : 'sm-badge';
    var modeText = d.wsStatus === 'connected' ? 'Live' : 'Demo Mode';

    return '' +
      '<section class="sm-codec-card" aria-label="Connection Summary">' +
      '<div class="sm-codec-head">' +
      '<div>' +
      '<h3 class="sm-section-title">Routing &amp; Connection</h3>' +
      '<p class="sm-section-sub">Follows the synth you touch &mdash; ignores DAW playback and won&rsquo;t jump while you drag.</p>' +
      '</div>' +
      '</div>' +
      '<div class="sm-tag-chip-row">' +
      '<span class="' + modeCls + '">' + escapeHtml(modeText) + '</span>' +
      '<span class="' + pairCls + '">' + escapeHtml(pairText) + '</span>' +
      '<span class="' + thruCls + '">MIDI Thru: ' + escapeHtml(formatSoftThruLabel(softThru)) + '</span>' +
      '<span class="' + dawCls + '">Control Source: ' + escapeHtml(dawLabel) + '</span>' +
      (d.bundleUpdateAvailable ? '<span class="sm-badge sm-badge-accent">Update ready</span>' : '') +
      '</div>' +
      '</section>';
  }

  function renderPatchCardsHtml(ps, searchQuery, tagFilter, hubHits, isLive, uiState) {
    var state = uiState || {};
    var usingHub = Boolean(isLive && Array.isArray(hubHits) && hubHits.length > 0);
    var source = ps.patches || [];
    if (usingHub) {
      source = [];
      for (var h = 0; h < hubHits.length; h++) {
        var hit = hubHits[h];
        source.push({
          id: hit.preset_id || hit.id || ('hub-' + h),
          presetId: hit.preset_id || hit.id || ('hub-' + h),
          name: hit.name || 'Untitled',
          bank: hit.source_bank || hit.category || 'Library',
          tags: Array.isArray(hit.tags) ? hit.tags : (hit.category ? [hit.category] : []),
          labels: {},
          isHubHit: true
        });
      }
    }
    var hintHtml = '';
    if (!isLive) {
      hintHtml = '<div class="sm-util-hub-hint">Offline Demo mode &mdash; showing starter patches. Connect to your desktop app in Settings for full library search &amp; live preview.</div>';
    } else if (!usingHub) {
      hintHtml = '<div class="sm-util-hub-hint">Connected &mdash; no saved library patches matched this search yet. Showing starter patches below.</div>';
    }
    var matches = filterPatches(source, searchQuery, tagFilter);
    if (!matches.length) {
      return hintHtml +
        '<div class="sm-empty-state">' +
        '<p class="sm-empty-title">No patches match those filters.</p>' +
        '<button type="button" class="sm-btn" data-sm-util-clear-filters="1">Clear Filters</button>' +
        '</div>';
    }

    var cards = '';
    var i;
    var p;
    var isCurrent;
    var tagsHtml;
    var j;
    var tags;
    var labelKeys;
    var customCount;

    for (i = 0; i < matches.length; i++) {
      p = matches[i];
      isCurrent = p.id === ps.patchId;
      tags = Array.isArray(p.tags) ? p.tags : [];
      tagsHtml = '';
      for (j = 0; j < tags.length; j++) {
        tagsHtml += '<span class="sm-mini-tag">' + escapeHtml(tags[j]) + '</span>';
      }
      labelKeys = p.labels ? Object.keys(p.labels) : [];
      customCount = labelKeys.length;
      var syncBadge = p.hwLink
        ? '<span class="sm-mini-tag sm-mini-tag-sync">' + escapeHtml(String(p.hwLink.bank_id) + ':' + pad3(p.hwLink.slot)) + '</span>'
        : '';

      var delHtml = '';
      if (isUserDeletablePatch(p)) {
        if (state.confirmDeleteId === p.id) {
          delHtml = '' +
            '<button type="button" class="sm-btn sm-btn-sm sm-btn-danger" data-sm-util-delete-confirm="' + escapeHtml(p.id) + '">Confirm Delete</button>' +
            '<button type="button" class="sm-btn sm-btn-sm sm-btn-ghost" data-sm-util-delete-cancel="1">Cancel</button>';
        } else {
          delHtml = '<button type="button" class="sm-btn sm-btn-sm sm-btn-ghost" data-sm-util-delete="' + escapeHtml(p.id) + '" aria-label="Delete ' + escapeHtml(p.name) + '">Delete</button>';
        }
      }

      cards += '' +
        '<article class="sm-util-patch-card' + (isCurrent ? ' is-active' : '') + '">' +
        '<div class="sm-util-patch-head">' +
        '<div>' +
        '<h3 class="sm-util-patch-name">' + escapeHtml(p.name) + '</h3>' +
        '<span class="sm-util-patch-bank">' + escapeHtml(p.bank || 'User') + '</span>' +
        '</div>' +
        (isCurrent ? '<span class="sm-active-pill">Loaded</span>' : '') +
        '</div>' +
        '<div class="sm-util-patch-tags">' + syncBadge + tagsHtml + '</div>' +
        '<div class="sm-util-patch-foot">' +
        '<span class="sm-util-patch-meta">' + (p.isHubHit ? 'Library' : (customCount > 0 ? (customCount + ' renamed') : 'Default labels')) + '</span>' +
        '<div class="sm-util-patch-actions sm-util-patch-btns">' +
        (p.isHubHit ? '<button type="button" class="sm-btn sm-btn-primary" data-sm-util-audition="' + escapeHtml(p.presetId) + '">Preview on Synth</button>' : delHtml) +
        '<button type="button" class="sm-btn' + (isCurrent || p.isHubHit ? '' : ' sm-btn-primary') + '" data-sm-util-load="' + escapeHtml(p.id) + '">' +
        (isCurrent ? 'Open Standard' : 'Load') +
        '</button>' +
        '</div>' +
        '</div>' +
        '</article>';
    }

    return hintHtml + '<div class="sm-patch-grid">' + cards + '</div>';
  }

  function renderHwMemorySubTabHtml(store, uiState) {
    var storage = typeof store.getHwStorageInfo === 'function'
      ? store.getHwStorageInfo()
      : { tier: 'none', banks: [] };
    if (!storage || storage.tier === 'none' || !Array.isArray(storage.banks) || !storage.banks.length) {
      return '<div class="sm-empty-state"><p class="sm-empty-title">This synth profile has no synth memory map.</p></div>';
    }

    var selectedBankId = uiState.hwBankId || storage.banks[0].id;
    var hwData = typeof store.getHwSlots === 'function'
      ? store.getHwSlots(selectedBankId)
      : { banks: storage.banks, slots: [], experimental_hw_write_enabled: false };
    var hwWriteEnabled = Boolean(hwData.experimental_hw_write_enabled);
    var lastBk = typeof store.getLastHwBackup === 'function' ? store.getLastHwBackup() : null;
    var slotFilter = uiState.hwSlotFilter ? String(uiState.hwSlotFilter).replace(/^\s+|\s+$/g, '').toLowerCase() : '';
    var showAllSlots = Boolean(uiState.hwShowAllSlots);

    var bankOpts = '';
    var bi;
    for (bi = 0; bi < storage.banks.length; bi++) {
      var b = storage.banks[bi];
      var bSel = b.id === selectedBankId ? ' selected="selected"' : '';
      var bSuffix = b.writable ? '' : ' (Read-Only ROM)';
      bankOpts += '<option value="' + escapeHtml(b.id) + '"' + bSel + '>' + escapeHtml(b.label + bSuffix) + '</option>';
    }

    var protectHtml = storage.requires_memory_protect_off
      ? '<span class="sm-badge sm-badge-accent">Turn Memory Protect OFF before writing</span>'
      : '';
    var scanNamesBtn = storage.supports_fast_name_scan
      ? '<button type="button" class="sm-btn" data-sm-hw-scan="names">Refresh Names</button>'
      : '';
    var restoreBtn = lastBk
      ? '<button type="button" class="sm-btn" data-sm-hw-restore="' + escapeHtml(lastBk.backup_id) + '"' + (hwWriteEnabled ? '' : ' disabled="disabled"') + '>Restore Backup (' + escapeHtml(pad3(lastBk.slot)) + ')</button>'
      : '<button type="button" class="sm-btn" disabled="disabled">Restore Backup</button>';

    var lastScanHtml = hwData.last_scan
      ? '<span class="sm-badge sm-td-mono">Last refresh: ' + escapeHtml(String(hwData.last_scan.scanned)) + ' slots</span>'
      : '';

    var dryRunBox = '';
    if (uiState.hwPreviewResult) {
      var dr = uiState.hwPreviewResult;
      var pending = uiState.pendingHwWrite || null;
      var isPendingMatch = Boolean(pending && !dr.blocked && dr.ok !== false && pending.bank_id === dr.bank_id && Number(pending.slot) === Number(dr.slot));
      var drCls = dr.blocked ? 'sm-hw-dryrun is-blocked' : 'sm-hw-dryrun is-ok';
      var confirmActions = '';
      if (isPendingMatch) {
        confirmActions = '' +
          '<div class="sm-confirm-row">' +
          '<button type="button" class="sm-btn sm-btn-sm sm-btn-danger" data-sm-hw-confirm-write="1">Confirm Write</button>' +
          '<button type="button" class="sm-btn sm-btn-sm sm-btn-ghost" data-sm-hw-cancel-write="1">Cancel</button>' +
          '</div>';
      }
      dryRunBox = '<div class="' + drCls + '">' +
        '<div class="sm-hw-dryrun-head">' +
        escapeHtml(dr.blocked ? ('Blocked: ' + (dr.reason || dr.code)) : ('Ready to write → ' + (dr.bank_label || dr.bank_id) + ' ' + pad3(dr.slot))) +
        '</div>' +
        '<div class="sm-hw-dryrun-meta sm-td-mono">' +
        'Name: "' + escapeHtml(dr.current_hw_name || '') + '" &rarr; "' + escapeHtml(dr.next_hw_name || '') + '"' +
        ' &middot; ' + escapeHtml(String(dr.changed_params || 0)) + ' changed &middot; Auto-backup: ON' +
        '</div>' +
        confirmActions +
        '</div>';
    }

    var allSlots = hwData.slots || [];
    var filtered = [];
    var si;
    for (si = 0; si < allSlots.length; si++) {
      var sl = allSlots[si];
      if (slotFilter) {
        var hay = (pad3(sl.slot) + ' ' + String(sl.name || '') + ' ' + String(sl.category || '')).toLowerCase();
        if (hay.indexOf(slotFilter) === -1) continue;
      }
      filtered.push(sl);
    }

    var maxRender = showAllSlots ? filtered.length : Math.min(filtered.length, 32);
    var rowsHtml = '';
    for (si = 0; si < maxRender; si++) {
      var s = filtered[si];
      var statusBadge;
      if (s.reserved) {
        statusBadge = '<span class="sm-badge sm-badge-accent">Reserved for session recall (locked)</span>';
      } else if (!s.writable) {
        statusBadge = '<span class="sm-badge">Read-Only ROM</span>';
      } else {
        statusBadge = '<span class="sm-badge sm-badge-sync">Writable</span>';
      }
      var pushDisabled = (!s.writable || s.reserved || !hwWriteEnabled) ? ' disabled="disabled"' : '';
      var pushTitle = s.reserved
        ? 'Reserved for session recall (locked)'
        : (!s.writable ? 'Read-only ROM slot' : (!hwWriteEnabled ? 'Enable Synth Memory Writes in Setup' : 'Preview and confirm writing current patch to this slot'));

      rowsHtml += '' +
        '<tr>' +
        '<td class="sm-td-mono"><strong>' + escapeHtml(pad3(s.slot)) + '</strong></td>' +
        '<td>' + escapeHtml(s.name || '—') + '</td>' +
        '<td>' + escapeHtml(s.category || '') + '</td>' +
        '<td>' + statusBadge + '</td>' +
        '<td class="sm-hw-actions-cell">' +
        '<button type="button" class="sm-btn sm-btn-sm" data-sm-hw-pull="' + escapeHtml(s.bank_id + ':' + s.slot) + '">Load from Synth</button>' +
        '<button type="button" class="sm-btn sm-btn-sm' + (pushDisabled ? '' : ' sm-btn-primary') + '" data-sm-hw-push="' + escapeHtml(s.bank_id + ':' + s.slot) + '"' + pushDisabled + ' title="' + escapeHtml(pushTitle) + '">Write to Slot</button>' +
        '</td>' +
        '</tr>';
    }
    if (!rowsHtml) {
      rowsHtml = '<tr><td colspan="5" class="sm-td-empty">No synth slots match this filter.</td></tr>';
    }

    var moreHtml = filtered.length > maxRender
      ? '<div class="sm-hw-more-wrap"><button type="button" class="sm-btn sm-btn-sm" data-sm-hw-show-all="1">Show all ' + escapeHtml(String(filtered.length)) + ' slots</button></div>'
      : '';

    return '' +
      '<section class="sm-codec-card" aria-label="Synth Memory (Beta)">' +
      '<div class="sm-codec-head">' +
      '<div>' +
      '<h3 class="sm-section-title">Synth Memory (Beta)</h3>' +
      '<p class="sm-section-sub">Keeps hidden synth settings intact. Always creates a backup first.</p>' +
      '</div>' +
      '<div class="sm-codec-actions">' +
      '<span class="sm-badge sm-badge-sync">' + escapeHtml(formatVerificationLabel(storage.verification)) + '</span>' +
      '<span class="sm-badge">' + escapeHtml(formatTierLabel(storage.tier)) + '</span>' +
      '</div>' +
      '</div>' +
      '<div class="sm-tag-chip-row">' +
      '<span class="sm-badge ' + (hwWriteEnabled ? 'sm-badge-accent' : '') + '">' + (hwWriteEnabled ? 'Synth Memory Writes: On (Beta)' : 'Synth Memory Writes: Off (Safe Mode)') + '</span>' +
      protectHtml +
      lastScanHtml +
      (hwWriteEnabled ? '' : '<button type="button" class="sm-btn sm-btn-sm" data-sm-hw-open-settings="1">Enable in Setup</button>') +
      '</div>' +
      '<div class="sm-hw-toolbar">' +
      '<select class="sm-select sm-hw-bank-select" data-sm-hw-bank="1" aria-label="Synth bank">' + bankOpts + '</select>' +
      '<input type="search" class="sm-text-input sm-hw-filter-input" data-sm-hw-slot-filter="1" data-sm-keep-focus="1" value="' + escapeHtml(uiState.hwSlotFilter || '') + '" placeholder="Filter slots or names…" aria-label="Filter synth slots" />' +
      scanNamesBtn +
      '<button type="button" class="sm-btn" data-sm-hw-scan="full">Read Full Bank</button>' +
      restoreBtn +
      '</div>' +
      dryRunBox +
      '<div class="sm-table-scroll">' +
      '<table class="sm-data-table">' +
      '<thead><tr><th>Slot</th><th>Name</th><th>Category</th><th>Status</th><th>Actions</th></tr></thead>' +
      '<tbody>' + rowsHtml + '</tbody>' +
      '</table>' +
      '</div>' +
      moreHtml +
      '</section>';
  }

  function renderPatchesTabHtml(store, uiState) {
    var ps = store.getPatchState() || { patches: [], patchId: '' };
    var searchQuery = uiState.searchQuery || '';
    var tagFilter = uiState.tagFilter || '';
    var hubHits = typeof store.getPresetResults === 'function' ? store.getPresetResults() : null;
    var storage = typeof store.getHwStorageInfo === 'function' ? store.getHwStorageInfo() : { tier: 'none' };
    var hasHw = Boolean(storage && storage.tier && storage.tier !== 'none');
    var subTab = (hasHw && uiState.patchSubTab === 'hw') ? 'hw' : 'software';

    var subTabSwitcher = '';
    if (hasHw) {
      subTabSwitcher = '' +
        '<div class="sm-patch-subtabs" role="tablist" aria-label="Library source">' +
        '<button type="button" role="tab" class="sm-seg-btn' + (subTab === 'software' ? ' is-active' : '') + '" ' +
        'data-sm-patch-subtab="software" aria-selected="' + (subTab === 'software' ? 'true' : 'false') + '">Library</button>' +
        '<button type="button" role="tab" class="sm-seg-btn' + (subTab === 'hw' ? ' is-active' : '') + '" ' +
        'data-sm-patch-subtab="hw" aria-selected="' + (subTab === 'hw' ? 'true' : 'false') + '">Synth Memory (Beta)</button>' +
        '</div>';
    }

    if (subTab === 'hw') {
      return '' +
        '<div class="sm-util-panel">' +
        subTabSwitcher +
        renderHwMemorySubTabHtml(store, uiState) +
        '</div>';
    }

    var tagChips = '<button type="button" class="sm-tag-chip' + (!tagFilter ? ' is-active' : '') + '" ' +
      'data-sm-util-tag="" aria-pressed="' + (!tagFilter ? 'true' : 'false') + '">All</button>';
    var i;
    var active;
    for (i = 0; i < MOOD_TAGS.length; i++) {
      active = tagFilter.toLowerCase() === MOOD_TAGS[i].toLowerCase();
      tagChips += '<button type="button" class="sm-tag-chip' + (active ? ' is-active' : '') + '" ' +
        'data-sm-util-tag="' + escapeHtml(MOOD_TAGS[i]) + '" aria-pressed="' + (active ? 'true' : 'false') + '">' +
        escapeHtml(MOOD_TAGS[i]) + '</button>';
    }

    var importPanelHtml = '';
    if (uiState.importOpen) {
      importPanelHtml = '' +
        '<div class="sm-codec-card">' +
        '<h3 class="sm-section-title">Import Backup</h3>' +
        '<p class="sm-section-sub">Choose a PatchScreen backup (.json) or paste backup data below.</p>' +
        '<textarea class="sm-text-input sm-import-textarea" data-sm-import-json="1" data-sm-keep-focus="1" rows="5" placeholder="Paste backup JSON here…">' + escapeHtml(uiState.importDraft || '') + '</textarea>' +
        (uiState.importError
          ? '<p class="sm-import-error" role="alert">' + escapeHtml(uiState.importError) + '</p>'
          : '') +
        '<div class="sm-save-actions">' +
        '<button type="button" class="sm-btn sm-btn-primary" data-sm-import-commit="1">Import Backup</button>' +
        '<button type="button" class="sm-btn sm-btn-ghost" data-sm-import-cancel="1">Cancel</button>' +
        '</div>' +
        '</div>';
    }

    return '' +
      '<div class="sm-util-panel">' +
      subTabSwitcher +
      '<div class="sm-util-search-bar">' +
      '<div class="sm-util-sw-toolbar">' +
      '<input type="search" class="sm-text-input sm-util-search-input" data-sm-util-search="1" data-sm-keep-focus="1" ' +
      'value="' + escapeHtml(searchQuery) + '" placeholder="Search patches by name, bank, or mood tag…" ' +
      'aria-label="Search patches" />' +
      '<div class="sm-util-sw-btns">' +
      '<button type="button" class="sm-btn sm-btn-sm" data-sm-export-json="1">Export Backup</button>' +
      '<button type="button" class="sm-btn sm-btn-sm" data-sm-import-toggle="1">Import Backup</button>' +
      '</div>' +
      '</div>' +
      '<div class="sm-tag-chip-row">' + tagChips + '</div>' +
      '</div>' +
      importPanelHtml +
      '<div data-sm-util-patch-results="1">' +
      renderPatchCardsHtml(ps, searchQuery, tagFilter, hubHits, isLiveHubMode(store), uiState) +
      '</div>' +
      '</div>';
  }

  function renderPortControlHtml(attrName, value, portList, activePort, liveMode) {
    var ports = Array.isArray(portList) ? portList : [];
    var curVal = String(value || '');
    if (ports.length > 0 || liveMode) {
      var autoLabel = activePort ? ('Auto (' + activePort + ')') : 'Auto / Default';
      var opts = '<option value=""' + (!curVal ? ' selected="selected"' : '') + '>' + escapeHtml(autoLabel) + '</option>';
      var seen = {};
      var i;
      for (i = 0; i < ports.length; i++) {
        var pn = String(ports[i] || '');
        if (!pn || seen[pn]) continue;
        seen[pn] = true;
        opts += '<option value="' + escapeHtml(pn) + '"' + (curVal === pn ? ' selected="selected"' : '') + '>' + escapeHtml(pn) + '</option>';
      }
      if (curVal && !seen[curVal]) {
        opts += '<option value="' + escapeHtml(curVal) + '" selected="selected">' + escapeHtml(curVal + ' (unplugged)') + '</option>';
      }
      return '<select class="sm-select" ' + attrName + '="1">' + opts + '</select>';
    }
    return '<input type="text" class="sm-text-input" ' + attrName + '="1" data-sm-keep-focus="1" value="' + escapeHtml(curVal) + '" placeholder="Auto / Default" />';
  }

  function renderNoMidiBannerHtml(store) {
    if (!isLiveHubMode(store)) {
      return '';
    }
    var ports = typeof store.getMidiPorts === 'function' ? store.getMidiPorts() : null;
    if (!ports || !ports.loaded || !ports.mock_mode) {
      return '';
    }
    return '' +
      '<section class="sm-codec-card sm-no-midi-guide" data-sm-no-midi-guide="1" aria-label="No MIDI Interface Detected">' +
      '<div class="sm-codec-head">' +
      '<div>' +
      '<h3 class="sm-section-title">No MIDI Interface Detected</h3>' +
      '<p class="sm-section-sub">1. Plug in your USB-MIDI or FireWire MIDI interface &middot; 2. Connect Synth MIDI OUT &rarr; Interface IN and Synth MIDI IN &larr; Interface OUT &middot; 3. Click Refresh Ports.</p>' +
      '</div>' +
      '<div class="sm-codec-actions">' +
      '<button type="button" class="sm-btn sm-btn-primary" data-sm-midi-refresh="1">Refresh Ports</button>' +
      '</div>' +
      '</div>' +
      '</section>';
  }

  function renderSynthSettingsCardHtml(store, uiState) {
    var synth = store.getSynth() || { shortName: 'Synth' };
    var settings = typeof store.getSynthSettings === 'function'
      ? store.getSynthSettings()
      : { sysex_device_id: 0, soft_thru: 'auto', packet_delay_ms: 0, experimental_hw_write: false, midi_in_port: '', midi_out_port: '' };
    var storage = typeof store.getHwStorageInfo === 'function' ? store.getHwStorageInfo() : { tier: 'none' };
    var liveMode = isLiveHubMode(store);
    var midiPorts = typeof store.getMidiPorts === 'function'
      ? store.getMidiPorts()
      : { inputs: [], outputs: [], active_in: null, active_out: null, mock_mode: true, loaded: false };

    var devIdVal = (uiState && uiState.settingsDevId !== undefined)
      ? uiState.settingsDevId
      : String(settings.sysex_device_id != null ? settings.sysex_device_id : 0);
    var softThruVal = (uiState && uiState.settingsSoftThru !== undefined)
      ? uiState.settingsSoftThru
      : (settings.soft_thru || 'auto');
    var delayVal = (uiState && uiState.settingsDelayMs !== undefined)
      ? uiState.settingsDelayMs
      : String(settings.packet_delay_ms != null ? settings.packet_delay_ms : 0);
    var midiInVal = (uiState && uiState.settingsMidiIn !== undefined)
      ? uiState.settingsMidiIn
      : String(settings.midi_in_port || '');
    var midiOutVal = (uiState && uiState.settingsMidiOut !== undefined)
      ? uiState.settingsMidiOut
      : String(settings.midi_out_port || '');
    var expWriteVal = (uiState && uiState.settingsExpWrite !== undefined)
      ? Boolean(uiState.settingsExpWrite)
      : Boolean(settings.experimental_hw_write);
    var errHtml = (uiState && uiState.settingsError)
      ? '<div class="sm-hw-dryrun is-blocked"><div class="sm-hw-dryrun-head">' + escapeHtml(uiState.settingsError) + '</div></div>'
      : '';
    var lastPing = typeof store.getLastMidiPing === 'function' ? store.getLastMidiPing() : null;
    var pingHtml = '';
    if (lastPing) {
      var pingCls = lastPing.ok ? 'sm-hw-dryrun is-ok sm-ping-status' : 'sm-hw-dryrun sm-ping-status';
      var pingMeta = (lastPing.mode && lastPing.mode !== 'demo')
        ? ('<div class="sm-hw-dryrun-meta sm-td-mono">Mode: ' + escapeHtml(lastPing.mode) +
            ' &middot; Latency: ' + escapeHtml(String(Math.round(lastPing.latency_ms || 0))) + ' ms' +
            ' &middot; Reply: ' + escapeHtml(String(lastPing.rx_bytes || 0)) + ' B</div>')
        : '';
      pingHtml =
        '<div class="' + pingCls + '" data-sm-ping-status="1" role="status">' +
        '<div class="sm-hw-dryrun-head">' + escapeHtml(lastPing.detail || '') + '</div>' +
        pingMeta +
        '</div>';
    }
    var refreshBtnHtml = liveMode
      ? '<button type="button" class="sm-btn sm-btn-sm" data-sm-midi-refresh="1">Refresh Ports</button>'
      : '';
    var overlaysHtml = renderHardwareOverlaysSubcardHtml(store);

    return '' +
      '<section class="sm-codec-card" aria-label="Synth Settings">' +
      '<div class="sm-codec-head">' +
      '<div>' +
      '<h3 class="sm-section-title">Synth Settings (' + escapeHtml(synth.shortName || synth.id) + ')</h3>' +
      '<p class="sm-section-sub">Memory support: <strong>' + escapeHtml(formatTierLabel(storage.tier)) + '</strong></p>' +
      '</div>' +
      '<div class="sm-codec-actions">' +
      refreshBtnHtml +
      '<span class="sm-badge ' + (expWriteVal ? 'sm-badge-accent' : 'sm-badge-sync') + '">' +
      (expWriteVal ? 'Memory Writes: On (Beta)' : 'Safe Mode (Read-Only)') +
      '</span>' +
      '</div>' +
      '</div>' +
      '<div class="sm-settings-grid sm-settings-ports">' +
      '<label class="sm-settings-field">' +
      '<span class="sm-settings-label">MIDI In Port</span>' +
      renderPortControlHtml('data-sm-settings-midi-in', midiInVal, midiPorts.inputs, midiPorts.active_in, liveMode) +
      '</label>' +
      '<label class="sm-settings-field">' +
      '<span class="sm-settings-label">MIDI Out Port</span>' +
      renderPortControlHtml('data-sm-settings-midi-out', midiOutVal, midiPorts.outputs, midiPorts.active_out, liveMode) +
      '</label>' +
      '</div>' +
      '<div class="sm-settings-grid">' +
      '<label class="sm-settings-field">' +
      '<span class="sm-settings-label">Device ID (0–126)</span>' +
      '<input type="number" class="sm-text-input" data-sm-settings-dev-id="1" data-sm-keep-focus="1" min="0" max="126" value="' + escapeHtml(devIdVal) + '" />' +
      '</label>' +
      '<label class="sm-settings-field">' +
      '<span class="sm-settings-label">MIDI Thru</span>' +
      '<select class="sm-select" data-sm-settings-soft-thru="1">' +
      '<option value="auto"' + (softThruVal === 'auto' ? ' selected="selected"' : '') + '>Auto</option>' +
      '<option value="on"' + (softThruVal === 'on' ? ' selected="selected"' : '') + '>On</option>' +
      '<option value="off"' + (softThruVal === 'off' ? ' selected="selected"' : '') + '>Off</option>' +
      '</select>' +
      '</label>' +
      '<label class="sm-settings-field">' +
      '<span class="sm-settings-label">Message Delay (ms)</span>' +
      '<input type="number" class="sm-text-input" data-sm-settings-delay="1" data-sm-keep-focus="1" min="0" max="2000" value="' + escapeHtml(delayVal) + '" />' +
      '</label>' +
      '</div>' +
      '<label class="sm-save-hw-toggle sm-settings-exp-toggle">' +
      '<input type="checkbox" data-sm-settings-exp-write="1"' + (expWriteVal ? ' checked="checked"' : '') + ' />' +
      '<span>Allow writing patches to synth memory (Beta)</span>' +
      '</label>' +
      '<p class="sm-hw-protect-note">Keeps hidden synth settings intact. Always creates a backup first and blocks read-only ROM or locked recall slots. Turn Memory Protect OFF on your synth before writing.</p>' +
      overlaysHtml +
      errHtml +
      pingHtml +
      '<div class="sm-save-actions">' +
      '<button type="button" class="sm-btn sm-btn-primary" data-sm-settings-save="1">Save Settings</button>' +
      '<button type="button" class="sm-btn" data-sm-ping-midi="1">Test MIDI Link</button>' +
      '</div>' +
      '</section>';
  }

  function formatOverlayKindLabel(kind) {
    var k = String(kind || '').toLowerCase();
    if (k === 'firmware' || k === 'firmware_upgrade') return 'Firmware';
    if (k === 'synth_board') return 'Synth Board';
    if (k === 'rom_expansion' || k === 'rom') return 'ROM Expansion';
    return 'Expansion';
  }

  function renderHardwareOverlaysSubcardHtml(store) {
    if (!store || typeof store.getHardwareOverlays !== 'function') {
      return '';
    }
    var ov = store.getHardwareOverlays() || { enabled_overlays: [], available_overlays: [] };
    var avail = Array.isArray(ov.available_overlays) ? ov.available_overlays : [];
    var enabled = Array.isArray(ov.enabled_overlays) ? ov.enabled_overlays : [];
    var enabledMap = {};
    var i;
    for (i = 0; i < enabled.length; i++) {
      enabledMap[String(enabled[i])] = true;
    }

    var listHtml = '';
    if (!avail.length) {
      listHtml = '<p class="sm-section-sub sm-overlays-empty">Stock hardware configuration &mdash; no modular ROM or firmware overlays registered for this synth profile.</p>';
    } else {
      for (i = 0; i < avail.length; i++) {
        var item = avail[i];
        if (!item || !item.id) continue;
        var checked = Boolean(enabledMap[String(item.id)]);
        listHtml += '' +
          '<label class="sm-overlay-check-row' + (checked ? ' is-enabled' : '') + '">' +
          '<input type="checkbox" data-sm-overlay-toggle="' + escapeHtml(item.id) + '"' + (checked ? ' checked="checked"' : '') + ' />' +
          '<span class="sm-overlay-name">' + escapeHtml(item.name || item.id) + '</span>' +
          '<span class="sm-mini-tag">' + escapeHtml(formatOverlayKindLabel(item.kind)) + '</span>' +
          '</label>';
      }
    }

    return '' +
      '<div class="sm-overlays-box" data-sm-overlays-card="1" role="group" aria-label="Hardware Expansions and Firmware Overlays">' +
      '<div class="sm-overlays-head">' +
      '<span class="sm-settings-label">Hardware Expansions &amp; Firmware Overlays</span>' +
      '<span class="sm-mini-tag' + (enabled.length ? ' sm-mini-tag-sync' : '') + '">' +
      escapeHtml(enabled.length ? (String(enabled.length) + ' Enabled') : 'Stock Base') +
      '</span>' +
      '</div>' +
      '<p class="sm-section-sub">Enable installed SIMM ROMs, expansion boards, or upgraded firmware without modifying the base synth profile.</p>' +
      '<div class="sm-overlays-list">' + listHtml + '</div>' +
      '</div>';
  }

  function formatBridgeTierLabel(tier) {
    var t = String(tier || 'tier1').toLowerCase();
    if (t === 'tier2b') return 'Tier 2B · Scratch Slots';
    if (t === 'tier2a') return 'Tier 2A · RAM Edit Buffer';
    return 'Tier 1 · Multi + Macros';
  }

  function renderBridgeConfigCardHtml(store, uiState) {
    if (!store || typeof store.getBridgeConfig !== 'function') {
      return '';
    }
    var state = uiState || {};
    var synth = store.getSynth() || { shortName: 'Synth', id: 'synth' };
    var cfg = store.getBridgeConfig() || {
      recall_tier: 'tier1',
      allow_flash_writes: false,
      hub_url: 'ws://127.0.0.1:48100/v1/ws',
      macro_params: []
    };
    var tierVal = state.bridgeTier !== undefined ? String(state.bridgeTier) : String(cfg.recall_tier || 'tier1');
    var hubUrlVal = state.bridgeHubUrl !== undefined ? String(state.bridgeHubUrl) : String(cfg.hub_url || 'ws://127.0.0.1:48100/v1/ws');
    var allowFlashVal = state.bridgeAllowFlash !== undefined ? Boolean(state.bridgeAllowFlash) : Boolean(cfg.allow_flash_writes);
    var macroCount = Array.isArray(cfg.macro_params) ? cfg.macro_params.length : 0;
    var errHtml = state.bridgeError
      ? '<div class="sm-hw-dryrun is-blocked"><div class="sm-hw-dryrun-head">' + escapeHtml(state.bridgeError) + '</div></div>'
      : '';

    return '' +
      '<section class="sm-codec-card" data-sm-bridge-config-card="1" aria-label="DAW Total-Recall Bridge">' +
      '<div class="sm-codec-head">' +
      '<div>' +
      '<h3 class="sm-section-title">DAW Total-Recall Bridge (' + escapeHtml(synth.shortName || synth.id) + ')</h3>' +
      '<p class="sm-section-sub">Configure how CLAP, AUv2, and VST3 Bridge instances recall this synth when opening a DAW session (' + escapeHtml(String(macroCount)) + ' host macros hydrated).</p>' +
      '</div>' +
      '<div class="sm-codec-actions">' +
      '<span class="sm-badge ' + (tierVal === 'tier2b' && allowFlashVal ? 'sm-badge-accent' : 'sm-badge-sync') + '">' +
      escapeHtml(formatBridgeTierLabel(tierVal)) +
      '</span>' +
      '</div>' +
      '</div>' +
      '<div class="sm-settings-grid sm-settings-ports">' +
      '<label class="sm-settings-field">' +
      '<span class="sm-settings-label">Recall Mode</span>' +
      '<select class="sm-select" data-sm-bridge-tier="1" aria-label="DAW Bridge Recall Mode">' +
      '<option value="tier1"' + (tierVal === 'tier1' ? ' selected="selected"' : '') + '>Tier 1 &middot; Multi Bank/PC + Macros (Zero Flash Wear)</option>' +
      '<option value="tier2a"' + (tierVal === 'tier2a' ? ' selected="selected"' : '') + '>Tier 2A &middot; RAM Edit-Buffer Dump (Zero Flash Wear)</option>' +
      '<option value="tier2b"' + (tierVal === 'tier2b' ? ' selected="selected"' : '') + '>Tier 2B &middot; Scratch Slots (Multi-Part Deep Recall)</option>' +
      '</select>' +
      '</label>' +
      '<label class="sm-settings-field">' +
      '<span class="sm-settings-label">Hub WebSocket URL</span>' +
      '<input type="text" class="sm-text-input" data-sm-bridge-hub-url="1" data-sm-keep-focus="1" value="' + escapeHtml(hubUrlVal) + '" placeholder="ws://127.0.0.1:48100/v1/ws" aria-label="Bridge Hub WebSocket URL" />' +
      '</label>' +
      '</div>' +
      '<label class="sm-save-hw-toggle sm-settings-exp-toggle">' +
      '<input type="checkbox" data-sm-bridge-allow-flash="1"' + (allowFlashVal ? ' checked="checked"' : '') + ' />' +
      '<span>Allow Scratch Slot Writes (Tier 2B reserved scratch slots only)</span>' +
      '</label>' +
      errHtml +
      '<div class="sm-save-actions">' +
      '<button type="button" class="sm-btn sm-btn-primary" data-sm-bridge-save="1">Save Bridge Config</button>' +
      '</div>' +
      '</section>';
  }

  function renderLiveHubInstrumentsHtml(store) {
    var d = typeof store.getDiagnostics === 'function' ? (store.getDiagnostics() || {}) : {};
    var instruments = Array.isArray(d.instruments) ? d.instruments : [];
    if (!instruments.length) {
      return '';
    }
    var defaultDaw = (d.dawOwnership && d.dawOwnership.owner) ? String(d.dawOwnership.owner) : 'Local UI';
    var defaultThru = d.softThru || 'auto';
    var cards = '';
    var i;
    var inst;
    var instName;
    var isOnline;
    var isTwoWay;
    var isConfirmed;
    var thruVal;
    var dawVal;
    var thruOverrideHtml;
    var dawOverrideHtml;

    for (i = 0; i < instruments.length; i++) {
      inst = instruments[i] || {};
      instName = inst.name || inst.inst_id || ('Synth ' + (i + 1));
      isOnline = inst.online !== false;
      isTwoWay = Boolean(inst.two_way);
      isConfirmed = typeof inst.confirmed === 'boolean' ? inst.confirmed : Boolean(d.confirmed);
      thruVal = inst.soft_thru || '';
      dawVal = (inst.daw_ownership && inst.daw_ownership.owner)
        ? String(inst.daw_ownership.owner)
        : (typeof inst.daw_ownership === 'string' ? inst.daw_ownership : '');

      thruOverrideHtml = (thruVal && thruVal !== defaultThru)
        ? '<span class="sm-mini-tag">MIDI Thru: ' + escapeHtml(formatSoftThruLabel(thruVal)) + '</span>'
        : '';
      dawOverrideHtml = (dawVal && dawVal !== defaultDaw)
        ? '<span class="sm-mini-tag">Control Source: ' + escapeHtml(formatControlSource(dawVal)) + '</span>'
        : '';

      var midiPorts = typeof store.getMidiPorts === 'function' ? store.getMidiPorts() : null;
      var portPillHtml = '';
      if (midiPorts && midiPorts.loaded) {
        portPillHtml = midiPorts.mock_mode
          ? '<span class="sm-mini-tag">No MIDI Interface</span>'
          : (midiPorts.active_out
            ? '<span class="sm-mini-tag sm-mini-tag-sync">MIDI: ' + escapeHtml(midiPorts.active_out) + '</span>'
            : '<span class="sm-mini-tag">MIDI Ready</span>');
      }

      var selectTargetId = inst.local_id || inst.inst_id || '';
      var isCurrentInst = Boolean(selectTargetId && store.getSynth && store.getSynth() && store.getSynth().id === selectTargetId);
      var selectRigBtn = selectTargetId
        ? ('<button type="button" class="sm-btn sm-btn-sm' + (isCurrentInst ? '' : ' sm-btn-primary') + '" data-sm-util-synth="' + escapeHtml(selectTargetId) + '">' +
            (isCurrentInst ? 'Active' : 'Open') +
          '</button>')
        : '';

      cards += '' +
        '<div class="sm-hub-inst-card' + (isCurrentInst ? ' is-active' : '') + '">' +
        '<div class="sm-hub-inst-head">' +
        '<span class="sm-hub-inst-name">' + escapeHtml(instName) + '</span>' +
        '<span class="sm-badge ' + (isOnline ? 'sm-badge-sync' : '') + '">' + (isOnline ? 'Online' : 'Offline') + '</span>' +
        '</div>' +
        '<div class="sm-hub-inst-pills">' +
        '<span class="sm-mini-tag">' + (isTwoWay ? '2-Way' : 'Send-Only') + '</span>' +
        '<span class="sm-mini-tag">' + (isConfirmed ? 'Synced' : 'Unconfirmed') + '</span>' +
        portPillHtml +
        thruOverrideHtml +
        dawOverrideHtml +
        selectRigBtn +
        '</div>' +
        '</div>';
    }

    return '' +
      '<section class="sm-hub-inst-panel" aria-label="My Rig (On This Hub)">' +
      '<h3 class="sm-section-title">My Rig (On This Hub &middot; ' + instruments.length + ')</h3>' +
      '<div class="sm-hub-inst-grid">' + cards + '</div>' +
      '</section>';
  }

  function renderSynthSelectorGridHtml(store) {
    var activeSynth = store.getSynth() || { id: 'xl7', controls: [] };
    var synths = getAllSynths();
    var cardsHtml = '';
    var i;
    var s;
    var isActive;
    var mapBadge;
    var archText;
    var storageBadge;
    var openCount = (typeof store.getOpenDevices === 'function')
      ? (store.getOpenDevices() || []).length
      : 0;
    for (i = 0; i < synths.length; i++) {
      s = synths[i];
      isActive = s.id === activeSynth.id;
      var isOpenDev = typeof store.isDeviceOpen === 'function' ? Boolean(store.isDeviceOpen(s.id)) : false;
      var openDisabled = (isOpenDev && openCount <= 1) ? ' disabled="disabled"' : '';
      var openToggleBtn = (typeof store.toggleOpenDevice === 'function')
        ? ('<button type="button" class="sm-btn sm-btn-sm' + (isOpenDev ? ' is-active' : '') + '" ' +
            'data-sm-toggle-open-device="' + escapeHtml(s.id) + '"' + openDisabled + '>' +
            (isOpenDev ? 'In Switcher ✓' : '+ Add to Switcher') +
            '</button>')
        : '';
      mapBadge = s.hasHardwareMap ? 'Hardware + Standard Views' : 'Standard View Only';
      archText = s.multitimbral
        ? ((s.parts ? s.parts.length : 16) + ' Parts &middot; ' + (s.layers && s.layers.length ? s.layers.length + ' Layers' : 'Single Layer'))
        : ('1 Part &middot; ' + (s.oneWay ? 'Send-Only' : '2-Way'));
      storageBadge = (s.storage && s.storage.tier && s.storage.tier !== 'none')
        ? '<span class="sm-mini-tag sm-mini-tag-sync">' + escapeHtml(formatVerificationLabel(s.storage.verification)) + '</span>'
        : '';
      cardsHtml += '' +
        '<article class="sm-util-synth-card' + (isActive ? ' is-active' : '') + '">' +
        '<div class="sm-util-synth-head">' +
        '<div>' +
        '<h3 class="sm-util-synth-name">' + escapeHtml(s.name) + '</h3>' +
        '<span class="sm-util-synth-meta">' + archText + '</span>' +
        '</div>' +
        (isActive ? '<span class="sm-active-pill">Active</span>' : '') +
        '</div>' +
        '<div class="sm-util-synth-tags">' +
        '<span class="sm-mini-tag">' + escapeHtml(mapBadge) + '</span>' +
        (s.badge ? '<span class="sm-mini-tag">' + escapeHtml(s.badge) + '</span>' : '') +
        storageBadge +
        '</div>' +
        (s.note ? '<p class="sm-util-synth-note">' + escapeHtml(s.note) + '</p>' : '') +
        '<div class="sm-util-synth-foot">' +
        '<button type="button" class="sm-btn' + (isActive ? '' : ' sm-btn-primary') + '" data-sm-util-synth="' + escapeHtml(s.id) + '">' +
        (isActive ? 'Selected' : 'Select Synth') +
        '</button>' +
        openToggleBtn +
        '</div>' +
        '</article>';
    }

    return '' +
      '<section class="sm-util-section" aria-label="All Supported Synths">' +
      '<h3 class="sm-section-title">All Supported Synths (Switch or Preview)</h3>' +
      '<p class="sm-section-sub sm-util-catalog-sub">Synths wired to this Hub appear under My Rig above. Select any synth below to switch views or try offline demo profiles.</p>' +
      '<div class="sm-synth-grid">' + cardsHtml + '</div>' +
      '</section>';
  }

  function renderSynthsTabHtml(store, uiState) {
    var controllerTableHtml = typeof Components.renderControllerTableHtml === 'function'
      ? Components.renderControllerTableHtml(store, uiState)
      : '';

    return '' +
      '<div class="sm-util-panel">' +
      renderHubSummaryStripHtml(store) +
      renderNoMidiBannerHtml(store) +
      renderLiveHubInstrumentsHtml(store) +
      renderRecallBannerHtml(store) +
      renderSynthSettingsCardHtml(store, uiState) +
      renderBridgeConfigCardHtml(store, uiState) +
      renderSynthSelectorGridHtml(store) +
      controllerTableHtml +
      '</div>';
  }

  function formatFrameHex(buffer) {
    if (!buffer || !buffer.byteLength) {
      return { ok: false, len: 0, headerOk: false, hex: '—' };
    }
    var bytes = new Uint8Array(buffer);
    var parts = [];
    var i;
    var hex;
    for (i = 0; i < bytes.length; i++) {
      hex = bytes[i].toString(16).toUpperCase();
      if (hex.length < 2) {
        hex = '0' + hex;
      }
      parts.push(hex);
    }
    return {
      ok: bytes.length === 12 && bytes[0] === 0x53,
      len: bytes.length,
      headerOk: bytes[0] === 0x53,
      hex: parts.join(' ')
    };
  }

  function renderHubConnectCardHtml(store, uiState) {
    var canConnect = typeof store.connectHub === 'function' && typeof store.disconnectHub === 'function';
    if (!canConnect) {
      return '';
    }
    var d = (typeof store.getDiagnostics === 'function') ? (store.getDiagnostics() || {}) : {};
    var deviceRole = typeof store.getDeviceRole === 'function'
      ? store.getDeviceRole()
      : (isLiveHubMode(store) ? 'hub' : 'demo');
    var roleBadgeText = deviceRole === 'hub'
      ? 'This Computer (Hub)'
      : (deviceRole === 'screen_client' ? 'Screen Client (Remote)' : 'Offline Demo');
    var roleBadgeCls = deviceRole === 'demo' ? 'sm-badge' : 'sm-badge sm-badge-sync';
    var roleSub = deviceRole === 'hub'
      ? 'This computer owns the MIDI connection and serves this screen locally (and to any iPad on your network).'
      : (deviceRole === 'screen_client'
        ? 'Connected as a wireless screen client. No MIDI cables needed on this device.'
        : 'Connect to a computer running PatchScreen with a MIDI interface, or continue exploring in Offline Demo mode.');

    var hubUrlDraft = (uiState && uiState.hubUrlDraft !== undefined)
      ? uiState.hubUrlDraft
      : (d.wsUrl || 'ws://127.0.0.1:48100/v1/ws');
    var hubTokenDraft = (uiState && uiState.hubTokenDraft !== undefined)
      ? uiState.hubTokenDraft
      : '';
    var pairStatusText = d.hasToken
      ? 'Paired (saved locally)'
      : 'Not paired — paste the pairing code from your desktop app, or open its pairing link.';

    var pairSectionHtml = '';
    if (isLiveHubMode(store)) {
      var pInfo = typeof store.getPairingInfo === 'function' ? store.getPairingInfo() : d.pairingInfo;
      var lanUrl = (pInfo && pInfo.lan_enabled && Array.isArray(pInfo.lan_urls) && pInfo.lan_urls.length > 0)
        ? String(pInfo.lan_urls[0])
        : '';
      if (lanUrl) {
        var qrSvgHtml = (PatchScreen.QrCode && typeof PatchScreen.QrCode.renderSvg === 'function')
          ? ('<div class="sm-pair-qr" data-sm-pair-qr="1">' +
              PatchScreen.QrCode.renderSvg(lanUrl, { pxSize: 132, ariaLabel: 'Pairing QR Code' }) +
              '</div>')
          : '';
        pairSectionHtml = '' +
          '<div class="sm-pair-card" data-sm-pair-screen-card="1">' +
          '<div class="sm-pair-layout">' +
          qrSvgHtml +
          '<div class="sm-pair-main">' +
          '<div class="sm-pair-head">' +
          '<span class="sm-settings-label">Pair iPad / Second Screen</span>' +
          '<span class="sm-mini-tag sm-mini-tag-sync">LAN Ready</span>' +
          '</div>' +
          '<div class="sm-pair-row">' +
          '<input type="text" readonly="readonly" class="sm-text-input sm-pair-url" data-sm-pair-lan-url="1" data-sm-keep-focus="1" value="' + escapeHtml(lanUrl) + '" aria-label="iPad pairing link" />' +
          '<button type="button" class="sm-btn sm-btn-primary" data-sm-pair-copy="1">Copy Pairing Link</button>' +
          '</div>' +
          '<p class="sm-section-sub">Scan with your iPad camera or open this link in Safari on the same Wi-Fi &mdash; zero installs, zero MIDI cables.</p>' +
          '</div>' +
          '</div>' +
          '</div>';
      } else {
        pairSectionHtml = '' +
          '<div class="sm-pair-card" data-sm-pair-screen-card="1">' +
          '<div class="sm-pair-head">' +
          '<span class="sm-settings-label">Pair iPad / Second Screen</span>' +
          '<span class="sm-mini-tag">Local Only</span>' +
          '</div>' +
          '<p class="sm-section-sub">Local-only mode is active. To pair an iPad over Wi-Fi, launch PatchScreen with LAN sharing enabled (<code>--host 0.0.0.0 --lan-host &lt;this-mac.local&gt;</code>).</p>' +
          '</div>';
      }
    }

    return '' +
      '<section class="sm-codec-card" aria-label="Desktop Hub Connection">' +
      '<div class="sm-codec-head">' +
      '<div>' +
      '<h3 class="sm-section-title">Desktop Hub Connection</h3>' +
      '<p class="sm-section-sub">' + escapeHtml(roleSub) + '</p>' +
      '</div>' +
      '<span class="' + roleBadgeCls + '">' + escapeHtml(roleBadgeText) + '</span>' +
      '</div>' +
      pairSectionHtml +
      '<div class="sm-hub-other-head">' +
      '<span class="sm-settings-label">Connect to a Different Hub</span>' +
      '<span class="sm-mini-tag' + (d.hasToken ? ' sm-mini-tag-sync' : '') + '">' + escapeHtml(pairStatusText) + '</span>' +
      '</div>' +
      '<div class="sm-save-row">' +
      '<input id="sm-diag-hub-url" type="text" class="sm-text-input sm-save-input" data-sm-diag-hub-url="1" data-sm-keep-focus="1" value="' + escapeHtml(hubUrlDraft) + '" placeholder="ws://127.0.0.1:48100/v1/ws" aria-label="Desktop Hub URL" />' +
      '<input id="sm-diag-hub-token" type="password" class="sm-text-input sm-save-input" data-sm-diag-hub-token="1" data-sm-keep-focus="1" value="' + escapeHtml(hubTokenDraft) + '" placeholder="Pairing code" autocomplete="off" aria-label="Pairing code" />' +
      '</div>' +
      '<div class="sm-save-actions">' +
      '<button type="button" class="sm-btn sm-btn-primary" data-sm-diag-connect="1">Connect Hub</button>' +
      '<button type="button" class="sm-btn sm-btn-ghost" data-sm-diag-disconnect="1">Disconnect</button>' +
      '<button type="button" class="sm-btn" data-sm-diag-save-token="1">Save Code</button>' +
      '<button type="button" class="sm-btn" data-sm-diag-clear-token="1">Clear Code</button>' +
      '</div>' +
      '</section>';
  }

  function renderBroadcastPrefCardHtml(store) {
    if (typeof store.isBroadcastEnabled !== 'function' || typeof store.setBroadcastEnabled !== 'function') {
      return '';
    }
    var enabled = Boolean(store.isBroadcastEnabled());
    return '' +
      '<section class="sm-codec-card" aria-label="Label Sync">' +
      '<div class="sm-codec-head">' +
      '<div>' +
      '<h3 class="sm-section-title">Label Sync</h3>' +
      '<p class="sm-section-sub">When enabled, renaming a knob broadcasts the new label to your DAW, external controllers, and connected screens.</p>' +
      '</div>' +
      '<button type="button" class="sm-btn' + (enabled ? ' is-active' : '') + '" data-sm-bc-toggle="1" aria-pressed="' + (enabled ? 'true' : 'false') + '">' +
      (enabled ? 'Label Sync: On' : 'Label Sync: Off') +
      '</button>' +
      '</div>' +
      '</section>';
  }

  function renderDiagnosticsTabHtml(store) {
    var d = (typeof store.getDiagnostics === 'function')
      ? (store.getDiagnostics() || {})
      : {};
    var instSlot = store.instSlot || 0;
    var activePart = store.activePart || 1;
    var wireIdx = typeof store.getWireIndex === 'function' ? store.getWireIndex(0) : 0;
    var sampleVal = typeof store.getParamValue === 'function' ? store.getParamValue(0) : 0;
    var buf = (typeof store.encodeFrame0x53 === 'function')
      ? store.encodeFrame0x53(instSlot, activePart, wireIdx, sampleVal, { min: 0 })
      : null;
    var check = formatFrameHex(buf);

    var decodeFn = typeof store.decodeFrame0x53 === 'function'
      ? store.decodeFrame0x53
      : (PatchScreen.Transport && typeof PatchScreen.Transport.decodeFrame0x53 === 'function'
        ? PatchScreen.Transport.decodeFrame0x53
        : null);
    var decoded = (buf && decodeFn) ? decodeFn(buf, { min: 0 }) : null;
    var roundTripOk = Boolean(
      check.ok && decoded &&
      decoded.magic === 0x53 &&
      decoded.instSlot === instSlot &&
      decoded.part === activePart &&
      decoded.paramIndex === wireIdx &&
      decoded.value === sampleVal
    );
    var decodedHtml = '';
    if (decoded) {
      decodedHtml = '<div class="sm-codec-decoded sm-td-mono">' +
        'Decoded: <strong>type 0x0' + escapeHtml(String(decoded.frameType)) + '</strong>' +
        ' &middot; slot ' + escapeHtml(String(decoded.instSlot)) +
        ' &middot; part ' + escapeHtml(String(decoded.part)) +
        ' &middot; wireIdx ' + escapeHtml(String(decoded.paramIndex)) +
        ' &middot; val ' + escapeHtml(String(decoded.value)) +
        ' &middot; rev ' + escapeHtml(String(decoded.rev !== undefined ? decoded.rev : 0)) +
        ' &middot; round-trip <strong>' + (roundTripOk ? 'OK' : 'MISMATCH') + '</strong>' +
        '</div>';
    }

    var log = (typeof store.getBroadcastLog === 'function')
      ? (store.getBroadcastLog() || [])
      : [];
    var logRows = '';
    var i;
    var entry;
    var tsText;
    for (i = 0; i < log.length && i < 12; i++) {
      entry = log[i];
      tsText = entry.ts ? String(entry.ts) : '—';
      logRows += '' +
        '<tr>' +
        '<td class="sm-td-mono">' + escapeHtml(tsText) + '</td>' +
        '<td>' + escapeHtml(entry.synthId || '') + '</td>' +
        '<td><strong>' + escapeHtml(entry.label || '') + '</strong></td>' +
        '<td class="sm-td-mono">' + escapeHtml(entry.dawTarget || ('Slot ' + entry.slot)) + '</td>' +
        '<td class="sm-td-mono">' + escapeHtml(entry.oscPath || '') + '</td>' +
        '</tr>';
    }
    if (!logRows) {
      logRows = '<tr><td colspan="5" class="sm-td-empty">No label sync events yet. Click any knob label to rename it.</td></tr>';
    }

    var statusText = (decodeFn ? roundTripOk : check.ok)
      ? (decodeFn ? 'PASS · Round-Trip OK' : 'PASS · 12 bytes')
      : 'CHECK FAILED';
    var statusOk = decodeFn ? roundTripOk : check.ok;
    var errText = d.lastError ? String(d.lastError) : 'None';

    var synth = store.getSynth ? (store.getSynth() || { controls: [] }) : { controls: [] };
    var simCtrl = (synth.controls && synth.controls[0]) ? synth.controls[0] : null;
    var testCcHtml = simCtrl
      ? '<section class="sm-codec-card" aria-label="Test CC Input">' +
        '<div class="sm-codec-head">' +
        '<div>' +
        '<h3 class="sm-section-title">Test CC Input</h3>' +
        '<p class="sm-section-sub">Simulate an incoming controller turn on control 1 (' + escapeHtml(simCtrl.defaultLabel || 'Knob 1') + ') to verify live updates.</p>' +
        '</div>' +
        '<button type="button" class="sm-btn" data-sm-diag-sim-cc="0">Simulate CC</button>' +
        '</div>' +
        '</section>'
      : '';

    return '' +
      '<div class="sm-util-panel">' +
      '<div class="sm-diag-link-row">' +
      '<span class="sm-section-sub">Manage pairing and Hub URL in <strong>Setup</strong>.</span>' +
      '<button type="button" class="sm-btn sm-btn-sm" data-sm-diag-open-settings="1">Desktop Hub Connection</button>' +
      '</div>' +
      '<div class="sm-diag-grid">' +
      '<div class="sm-diag-card"><span class="sm-diag-k">State</span><span class="sm-diag-v">' + escapeHtml(d.mode === 'Live Hub' ? ('Live (' + (d.wsStatus || 'connected') + ')') : ('Demo (' + (d.wsStatus || 'offline') + ')')) + '</span></div>' +
      '<div class="sm-diag-card"><span class="sm-diag-k">Hub URL</span><span class="sm-diag-v sm-td-mono">' + escapeHtml(d.wsUrl || 'ws://127.0.0.1:48100/v1/ws') + '</span></div>' +
      '<div class="sm-diag-card"><span class="sm-diag-k">Sync Revision</span><span class="sm-diag-v sm-td-mono">' + escapeHtml(String(d.rev !== undefined ? d.rev : 0)) + '</span></div>' +
      '<div class="sm-diag-card"><span class="sm-diag-k">Profile Version</span><span class="sm-diag-v sm-td-mono">' + escapeHtml(d.schemaHash ? String(d.schemaHash).slice(0, 16) : '—') + '</span></div>' +
      '<div class="sm-diag-card"><span class="sm-diag-k">Control Bandwidth (Q2)</span><span class="sm-diag-v sm-td-mono">' + escapeHtml(String(d.q2BytesPerSec !== undefined ? d.q2BytesPerSec : 0)) + ' B/s</span></div>' +
      '<div class="sm-diag-card"><span class="sm-diag-k">Feedback Guard</span><span class="sm-diag-v sm-td-mono">' + escapeHtml(String(d.echoWindowMs !== undefined ? d.echoWindowMs : 0)) + ' ms</span></div>' +
      '<div class="sm-diag-card"><span class="sm-diag-k">Messages Sent / Received</span><span class="sm-diag-v sm-td-mono">' + escapeHtml(String(d.txCount || 0)) + ' / ' + escapeHtml(String(d.rxCount || 0)) + '</span></div>' +
      '<div class="sm-diag-card"><span class="sm-diag-k">UI Version</span><span class="sm-diag-v sm-td-mono">' + escapeHtml(d.uiBundleHash ? String(d.uiBundleHash).slice(0, 14) : 'local') + '</span></div>' +
      '<div class="sm-diag-card"><span class="sm-diag-k">Last Error</span><span class="sm-diag-v' + (d.lastError ? ' sm-diag-val-err' : '') + '">' + escapeHtml(errText) + '</span></div>' +
      '</div>' +
      testCcHtml +
      '<section class="sm-codec-card" aria-label="Internal Link Self-Test (0x53)">' +
      '<div class="sm-codec-head">' +
      '<div>' +
      '<h3 class="sm-section-title">Internal Link Self-Test (0x53)</h3>' +
      '<p class="sm-section-sub">Frame for slot ' + instSlot + ', part ' + activePart + ', UI slot 0 &rarr; wire index ' + wireIdx + ', value ' + sampleVal + '</p>' +
      '</div>' +
      '<div class="sm-codec-actions">' +
      '<span class="sm-codec-status ' + (statusOk ? 'is-ok' : 'is-err') + '">' + statusText + '</span>' +
      '<button type="button" class="sm-btn" data-sm-diag-check="1">Re-verify</button>' +
      '</div>' +
      '</div>' +
      '<div class="sm-codec-hex sm-td-mono">' + escapeHtml(check.hex) + '</div>' +
      decodedHtml +
      '</section>' +
      '<section class="sm-log-card" aria-label="Label Sync Event Log">' +
      '<h3 class="sm-section-title">Label Sync Event Log</h3>' +
      '<div class="sm-table-scroll">' +
      '<table class="sm-data-table">' +
      '<thead><tr><th>Time</th><th>Synth</th><th>Label</th><th>DAW Param</th><th>External Sync</th></tr></thead>' +
      '<tbody>' + logRows + '</tbody>' +
      '</table>' +
      '</div>' +
      '</section>' +
      '</div>';
  }

  function getThemesList() {
    if (Array.isArray(PatchScreen.THEMES) && PatchScreen.THEMES.length > 0) {
      return PatchScreen.THEMES;
    }
    return [
      { id: 'hardware', name: 'Classic Hardware', desc: 'Dark charcoal faceplate, gold silkscreen & recessed OLED', swatches: ['#15161A', '#1E2026', '#EAB308', '#0A1215'] },
      { id: 'metal', name: 'Brushed Metal', desc: 'Machined anodized aluminum sheen, engraved labels & black glass OLED', swatches: ['#D8DCE2', '#A8AFB8', '#22262C', '#D94E28'] },
      { id: 'vector', name: 'Retro Vector', desc: 'Pitch-black green wireframe inspired by vintage oscilloscopes', swatches: ['#050806', '#0A140D', '#39E575', '#1D6B39'] }
    ];
  }

  function renderSkinPickerHtml(store) {
    var cur = (store && typeof store.getTheme === 'function') ? String(store.getTheme() || 'hardware').toLowerCase() : 'hardware';
    if (cur === 'braun') { cur = 'metal'; }
    else if (cur !== 'metal' && cur !== 'vector') { cur = 'hardware'; }
    var themes = getThemesList();
    var cards = '';
    var i;
    var j;
    var th;
    var isAct;
    var swatches;
    var swHtml;

    for (i = 0; i < themes.length; i++) {
      th = themes[i];
      isAct = th.id === cur;
      swatches = Array.isArray(th.swatches) ? th.swatches : [];
      swHtml = '';
      for (j = 0; j < swatches.length; j++) {
        swHtml += '<span class="sm-skin-swatch" style="background:' + escapeHtml(swatches[j]) + ';"></span>';
      }
      cards += '' +
        '<button type="button" class="sm-skin-card' + (isAct ? ' is-active' : '') + '" ' +
        'data-sm-skin-id="' + escapeHtml(th.id) + '" aria-pressed="' + (isAct ? 'true' : 'false') + '">' +
        '<div class="sm-skin-head">' +
        '<span class="sm-skin-name">' + escapeHtml(th.name) + '</span>' +
        '<span class="sm-skin-led" aria-hidden="true"></span>' +
        '</div>' +
        (th.desc ? '<p class="sm-skin-desc">' + escapeHtml(th.desc) + '</p>' : '') +
        (swHtml ? '<div class="sm-skin-swatches" aria-hidden="true">' + swHtml + '</div>' : '') +
        '</button>';
    }

    return '' +
      '<section class="sm-codec-card" aria-label="Visual Skin">' +
      '<div class="sm-codec-head">' +
      '<div>' +
      '<h3 class="sm-section-title">Visual Skin</h3>' +
      '<p class="sm-section-sub">Instant live preview across every knob, scope, and panel. Saved locally.</p>' +
      '</div>' +
      '</div>' +
      '<div class="sm-skin-grid">' + cards + '</div>' +
      '</section>';
  }

  function renderVaultBackupCardHtml(store, uiState) {
    if (!store || typeof store.exportBackup !== 'function') {
      return '';
    }
    var state = uiState || {};
    var fallbackBoxHtml = '';
    if (state.vaultFallbackJson) {
      fallbackBoxHtml =
        '<textarea readonly="readonly" class="sm-text-input sm-import-textarea" data-sm-vault-fallback-json="1" data-sm-keep-focus="1" rows="4" aria-label="Vault backup JSON snapshot">' +
        escapeHtml(state.vaultFallbackJson) +
        '</textarea>';
    }
    var storage = typeof store.getHwStorageInfo === 'function' ? store.getHwStorageInfo() : { tier: 'none', banks: [] };
    var hasHwBanks = Boolean(storage && storage.tier && storage.tier !== 'none' && Array.isArray(storage.banks) && storage.banks.length > 0);
    var vaultInfo = typeof store.getVaultInfo === 'function' ? store.getVaultInfo() : { stats: null, entries: [], loaded: false };
    var statsBadgeHtml = '';
    if (vaultInfo && vaultInfo.stats) {
      var vBlobs = typeof vaultInfo.stats.total_blobs === 'number' ? vaultInfo.stats.total_blobs : 0;
      var vBytes = typeof vaultInfo.stats.total_bytes === 'number' ? vaultInfo.stats.total_bytes : 0;
      var vEntries = typeof vaultInfo.stats.entry_count === 'number'
        ? vaultInfo.stats.entry_count
        : (Array.isArray(vaultInfo.entries) ? vaultInfo.entries.length : 0);
      statsBadgeHtml = '<span class="sm-badge sm-td-mono" data-sm-vault-stats="1">Vault: ' +
        escapeHtml(String(vBlobs)) + ' .syx blobs &middot; ' +
        escapeHtml(String(vEntries)) + ' slots &middot; ' +
        escapeHtml(String(vBytes)) + ' B</span>';
    }
    var syxControlsHtml = '';
    if (hasHwBanks) {
      var selectedVaultBank = state.vaultBankId || storage.banks[0].id;
      var vBankOpts = '';
      for (var bi = 0; bi < storage.banks.length; bi++) {
        var b = storage.banks[bi];
        var bSel = b.id === selectedVaultBank ? ' selected="selected"' : '';
        vBankOpts += '<option value="' + escapeHtml(b.id) + '"' + bSel + '>' + escapeHtml(b.label) + '</option>';
      }
      syxControlsHtml =
        '<div class="sm-hw-toolbar" style="margin-top:10px;" data-sm-vault-syx-bar="1">' +
        '<select class="sm-select sm-hw-bank-select" data-sm-vault-bank="1" aria-label="Vault .syx bank">' + vBankOpts + '</select>' +
        '<button type="button" class="sm-btn" data-sm-vault-capture="1">Capture Bank to .syx Vault</button>' +
        '<button type="button" class="sm-btn" data-sm-vault-export-syx="1">Export Bank .syx</button>' +
        statsBadgeHtml +
        '</div>';
    }
    return '' +
      '<section class="sm-codec-card" aria-label="Vault Insurance Backup">' +
      '<div class="sm-codec-head">' +
      '<div>' +
      '<h3 class="sm-section-title">Vault Insurance Backup</h3>' +
      '<p class="sm-section-sub">Save a portable PatchScreen snapshot (.json) or capture content-addressed hardware bank SysEx (.syx) dumps to protect against battery failure.</p>' +
      '</div>' +
      '<div class="sm-codec-actions">' +
      '<button type="button" class="sm-btn sm-btn-primary" data-sm-vault-download="1">Download Vault Backup</button>' +
      '</div>' +
      '</div>' +
      syxControlsHtml +
      fallbackBoxHtml +
      '</section>';
  }

  function renderSetupTabHtml(store, uiState) {
    var controllerTableHtml = typeof Components.renderControllerTableHtml === 'function'
      ? Components.renderControllerTableHtml(store, uiState)
      : '';
    var controllerNoteHtml = controllerTableHtml
      ? '<p class="sm-section-sub sm-controller-postmvp-note">Export portable <code>.map.yaml</code> mappings for Midi Fighter Twister, BeatStep, and Launch Control XL.</p>'
      : '';

    return '' +
      '<div class="sm-util-panel">' +
      renderSkinPickerHtml(store) +
      renderHubConnectCardHtml(store, uiState) +
      renderBroadcastPrefCardHtml(store) +
      renderHubSummaryStripHtml(store) +
      renderNoMidiBannerHtml(store) +
      renderRecallBannerHtml(store) +
      renderLiveHubInstrumentsHtml(store) +
      renderSynthSettingsCardHtml(store, uiState) +
      renderBridgeConfigCardHtml(store, uiState) +
      renderVaultBackupCardHtml(store, uiState) +
      renderSynthSelectorGridHtml(store) +
      controllerTableHtml +
      controllerNoteHtml +
      '</div>';
  }

  function renderUtilityHtml(store, uiState) {
    var state = uiState || {};
    var activeTab = (store && typeof store.getUtilityTab === 'function')
      ? (store.getUtilityTab() || 'setup')
      : 'setup';

    var bodyHtml = '';
    var isDiag = activeTab === 'diagnostics';
    var isSetup = activeTab === 'setup' || activeTab === 'settings' || activeTab === 'synths';

    if (isDiag) {
      bodyHtml = renderDiagnosticsTabHtml(store, state);
    } else if (activeTab === 'patches') {
      // Legacy direct unit-test call only — not a tab in the Gear bar.
      bodyHtml = renderPatchesTabHtml(store, state);
    } else {
      isSetup = true;
      bodyHtml = renderSetupTabHtml(store, state);
    }

    return '' +
      '<section class="sm-utility" aria-label="Setup and Diagnostics">' +
      '<div class="sm-utility-tabs" role="tablist" aria-label="Setup sections">' +
      '<button type="button" role="tab" class="sm-util-tab' + (isSetup ? ' is-active' : '') + '" ' +
      'data-sm-util-tab="setup" aria-selected="' + (isSetup ? 'true' : 'false') + '">Setup</button>' +
      '<button type="button" role="tab" class="sm-util-tab' + (isDiag ? ' is-active' : '') + '" ' +
      'data-sm-util-tab="diagnostics" aria-selected="' + (isDiag ? 'true' : 'false') + '">Diagnostics</button>' +
      '</div>' +
      bodyHtml +
      '</section>';
  }

  function renderPatchDrawerHtml(store, uiState) {
    var state = uiState || {};
    var synth = (store && typeof store.getSynth === 'function') ? (store.getSynth() || {}) : {};
    var shortName = synth.shortName || synth.name || 'Synth';
    var subTab = state.patchSubTab;
    if (!subTab && store && typeof store.getPatchDrawerSubTab === 'function') {
      var storeSub = store.getPatchDrawerSubTab();
      subTab = storeSub === 'hw' ? 'hw' : 'software';
      state.patchSubTab = subTab;
    }

    return '' +
      '<div class="sm-patch-drawer-head">' +
      '<h2 class="sm-patch-drawer-title">Patches &middot; ' + escapeHtml(shortName) + '</h2>' +
      '<button type="button" class="sm-btn sm-btn-sm sm-btn-ghost sm-patch-drawer-close" data-sm-drawer-close="1" aria-label="Close Patch Library">&times;</button>' +
      '</div>' +
      '<div class="sm-patch-drawer-body">' +
      renderPatchesTabHtml(store, state) +
      '</div>';
  }

  function bindPatchLoadButtons(rootEl, store, uiState, notify, opts) {
    var state = uiState || {};
    var isDrawer = Boolean(opts && opts.isDrawer);
    var auditionBtns = rootEl.querySelectorAll('[data-sm-util-audition]');
    var i;
    for (i = 0; i < auditionBtns.length; i++) {
      (function (btn) {
        btn.addEventListener('click', function () {
          var presetId = btn.getAttribute('data-sm-util-audition');
          if (presetId && typeof store.auditionPreset === 'function') {
            store.auditionPreset(presetId);
          }
          notify();
        });
      })(auditionBtns[i]);
    }

    var loadBtns = rootEl.querySelectorAll('[data-sm-util-load]');
    for (i = 0; i < loadBtns.length; i++) {
      (function (btn) {
        btn.addEventListener('click', function () {
          var patchId = btn.getAttribute('data-sm-util-load');
          var ok = true;
          if (patchId && typeof store.selectPatch === 'function') {
            var res = store.selectPatch(patchId);
            if (res === false) {
              ok = false;
            }
          }
          if (ok) {
            if (isDrawer && typeof store.closePatchDrawer === 'function') {
              store.closePatchDrawer();
            } else if (typeof store.setScreen === 'function') {
              store.setScreen('main');
            }
          }
          notify();
        });
      })(loadBtns[i]);
    }

    var delBtns = rootEl.querySelectorAll('[data-sm-util-delete]');
    for (i = 0; i < delBtns.length; i++) {
      (function (btn) {
        btn.addEventListener('click', function () {
          state.confirmDeleteId = btn.getAttribute('data-sm-util-delete') || '';
          notify();
        });
      })(delBtns[i]);
    }

    var delConfirmBtns = rootEl.querySelectorAll('[data-sm-util-delete-confirm]');
    for (i = 0; i < delConfirmBtns.length; i++) {
      (function (btn) {
        btn.addEventListener('click', function () {
          var patchId = btn.getAttribute('data-sm-util-delete-confirm');
          state.confirmDeleteId = '';
          if (patchId && typeof store.deletePatch === 'function') {
            store.deletePatch(patchId);
          }
          notify();
        });
      })(delConfirmBtns[i]);
    }

    var delCancelBtns = rootEl.querySelectorAll('[data-sm-util-delete-cancel]');
    for (i = 0; i < delCancelBtns.length; i++) {
      (function (btn) {
        btn.addEventListener('click', function () {
          state.confirmDeleteId = '';
          notify();
        });
      })(delCancelBtns[i]);
    }

    var clearFiltersBtn = rootEl.querySelector('[data-sm-util-clear-filters]');
    if (clearFiltersBtn && rootEl._smClearFilters) {
      clearFiltersBtn.addEventListener('click', rootEl._smClearFilters);
    }
  }

  function bindPatchAndHwControls(containerEl, store, state, notify, opts) {
    var isDrawer = Boolean(opts && opts.isDrawer);
    var i;

    containerEl._smClearFilters = function () {
      state.searchQuery = '';
      state.tagFilter = '';
      state.confirmDeleteId = '';
      if (typeof store.searchPresets === 'function') {
        store.searchPresets('', '', 50);
      }
      notify();
    };

    var searchInput = containerEl.querySelector('[data-sm-util-search]');
    var resultsWrap = containerEl.querySelector('[data-sm-util-patch-results]');
    if (searchInput) {
      searchInput.addEventListener('input', function () {
        state.searchQuery = searchInput.value;
        var isLive = isLiveHubMode(store);
        if (isLive && typeof store.searchPresets === 'function') {
          store.searchPresets(state.searchQuery, state.tagFilter || '', 50);
        }
        if (resultsWrap) {
          var ps = store.getPatchState() || { patches: [], patchId: '' };
          var hubHits = typeof store.getPresetResults === 'function' ? store.getPresetResults() : null;
          resultsWrap.innerHTML = renderPatchCardsHtml(ps, state.searchQuery, state.tagFilter || '', hubHits, isLive, state);
          resultsWrap._smClearFilters = containerEl._smClearFilters;
          bindPatchLoadButtons(resultsWrap, store, state, notify, { isDrawer: isDrawer });
        } else {
          notify();
        }
      });
    }

    var tagBtns = containerEl.querySelectorAll('[data-sm-util-tag]');
    for (i = 0; i < tagBtns.length; i++) {
      (function (btn) {
        btn.addEventListener('click', function () {
          state.tagFilter = btn.getAttribute('data-sm-util-tag') || '';
          if (typeof store.searchPresets === 'function') {
            store.searchPresets(state.searchQuery || '', state.tagFilter, 50);
          }
          notify();
        });
      })(tagBtns[i]);
    }

    bindPatchLoadButtons(containerEl, store, state, notify, { isDrawer: isDrawer });

    var subTabBtns = containerEl.querySelectorAll('[data-sm-patch-subtab]');
    for (i = 0; i < subTabBtns.length; i++) {
      (function (btn) {
        btn.addEventListener('click', function () {
          state.patchSubTab = btn.getAttribute('data-sm-patch-subtab') === 'hw' ? 'hw' : 'software';
          state.hwPreviewResult = null;
          state.pendingHwWrite = null;
          notify();
        });
      })(subTabBtns[i]);
    }

    var exportBtn = containerEl.querySelector('[data-sm-export-json]');
    if (exportBtn) {
      exportBtn.addEventListener('click', function () {
        if (typeof store.exportBackup !== 'function') return;
        var jsonStr = store.exportBackup();
        try {
          if (typeof Blob === 'function' && typeof URL !== 'undefined' && typeof URL.createObjectURL === 'function' && typeof document !== 'undefined') {
            var blob = new Blob([jsonStr], { type: 'application/json' });
            var url = URL.createObjectURL(blob);
            var a = document.createElement('a');
            a.href = url;
            a.download = 'patchscreen-backup.json';
            document.body.appendChild(a);
            a.click();
            document.body.removeChild(a);
            URL.revokeObjectURL(url);
          }
        } catch (err) {
          state.importOpen = true;
          state.importDraft = jsonStr;
        }
        notify();
      });
    }

    var importToggleBtn = containerEl.querySelector('[data-sm-import-toggle]');
    if (importToggleBtn) {
      importToggleBtn.addEventListener('click', function () {
        state.importOpen = !state.importOpen;
        state.importError = '';
        notify();
      });
    }

    var importArea = containerEl.querySelector('[data-sm-import-json]');
    if (importArea) {
      importArea.addEventListener('input', function () {
        state.importDraft = importArea.value;
      });
    }

    var importCommitBtn = containerEl.querySelector('[data-sm-import-commit]');
    if (importCommitBtn) {
      importCommitBtn.addEventListener('click', function () {
        var raw = importArea ? importArea.value : (state.importDraft || '');
        state.importDraft = raw;
        if (!String(raw).replace(/\s+/g, '')) {
          state.importError = 'Paste backup data or choose a backup file first.';
        } else if (typeof store.importBackup === 'function') {
          var res = store.importBackup(raw);
          if (res && res.ok) {
            state.importOpen = false;
            state.importDraft = '';
            state.importError = '';
          } else {
            state.importError = (res && res.error) || 'This backup could not be imported.';
          }
        }
        notify();
      });
    }

    var importCancelBtn = containerEl.querySelector('[data-sm-import-cancel]');
    if (importCancelBtn) {
      importCancelBtn.addEventListener('click', function () {
        state.importOpen = false;
        state.importError = '';
        notify();
      });
    }

    var hwBankSel = containerEl.querySelector('[data-sm-hw-bank]');
    if (hwBankSel) {
      hwBankSel.addEventListener('change', function () {
        state.hwBankId = hwBankSel.value;
        state.hwShowAllSlots = false;
        state.hwPreviewResult = null;
        state.pendingHwWrite = null;
        notify();
      });
    }

    var hwFilterInp = containerEl.querySelector('[data-sm-hw-slot-filter]');
    if (hwFilterInp) {
      hwFilterInp.addEventListener('input', function () {
        state.hwSlotFilter = hwFilterInp.value;
        notify();
      });
    }

    var hwScanBtns = containerEl.querySelectorAll('[data-sm-hw-scan]');
    for (i = 0; i < hwScanBtns.length; i++) {
      (function (btn) {
        btn.addEventListener('click', function () {
          var mode = btn.getAttribute('data-sm-hw-scan') === 'full' ? 'full' : 'names';
          if (typeof store.scanHwBank === 'function') {
            var scanRes = store.scanHwBank(state.hwBankId, mode);
            if (scanRes && typeof scanRes.then === 'function') {
              scanRes.then(function () { notify(); });
              return;
            }
          }
          notify();
        });
      })(hwScanBtns[i]);
    }

    var hwPullBtns = containerEl.querySelectorAll('[data-sm-hw-pull]');
    for (i = 0; i < hwPullBtns.length; i++) {
      (function (btn) {
        btn.addEventListener('click', function () {
          var raw = btn.getAttribute('data-sm-hw-pull') || '';
          var idx = raw.lastIndexOf(':');
          if (idx > 0 && typeof store.pullHwSlot === 'function') {
            var pullRes = store.pullHwSlot(raw.slice(0, idx), Number(raw.slice(idx + 1)), true);
            if (pullRes && typeof pullRes.then === 'function') {
              pullRes.then(function () { notify(); });
              return;
            }
          }
          notify();
        });
      })(hwPullBtns[i]);
    }

    // B-01: Mandatory 2-step confirmation before writeHwSlot
    var hwPushBtns = containerEl.querySelectorAll('[data-sm-hw-push]');
    for (i = 0; i < hwPushBtns.length; i++) {
      (function (btn) {
        btn.addEventListener('click', function () {
          var raw = btn.getAttribute('data-sm-hw-push') || '';
          var idx = raw.lastIndexOf(':');
          if (idx > 0) {
            var bankId = raw.slice(0, idx);
            var slotNum = Number(raw.slice(idx + 1));
            if (typeof store.previewHwWrite === 'function') {
              var applyPreview = function (preview) {
                state.hwPreviewResult = preview;
                if (preview && preview.ok !== false && !preview.blocked) {
                  state.pendingHwWrite = { bank_id: bankId, slot: slotNum };
                } else {
                  state.pendingHwWrite = null;
                }
                notify();
              };
              var preview = store.previewHwWrite({ bank_id: bankId, slot: slotNum });
              if (preview && typeof preview.then === 'function') {
                preview.then(applyPreview);
                return;
              }
              applyPreview(preview);
              return;
            }
          }
          notify();
        });
      })(hwPushBtns[i]);
    }

    var hwConfirmBtn = containerEl.querySelector('[data-sm-hw-confirm-write]');
    if (hwConfirmBtn) {
      hwConfirmBtn.addEventListener('click', function () {
        var pending = state.pendingHwWrite;
        state.pendingHwWrite = null;
        state.hwPreviewResult = null;
        if (pending && typeof store.writeHwSlot === 'function') {
          var writeRes = store.writeHwSlot({
            bank_id: pending.bank_id,
            slot: pending.slot,
            dry_run: false,
            allow_hw_write: true
          });
          if (writeRes && typeof writeRes.then === 'function') {
            writeRes.then(function () { notify(); });
            return;
          }
        }
        notify();
      });
    }

    var hwCancelBtn = containerEl.querySelector('[data-sm-hw-cancel-write]');
    if (hwCancelBtn) {
      hwCancelBtn.addEventListener('click', function () {
        state.pendingHwWrite = null;
        state.hwPreviewResult = null;
        notify();
      });
    }

    var hwRestoreBtn = containerEl.querySelector('[data-sm-hw-restore]');
    if (hwRestoreBtn) {
      hwRestoreBtn.addEventListener('click', function () {
        var bkId = hwRestoreBtn.getAttribute('data-sm-hw-restore');
        if (typeof store.restoreHwBackup === 'function') {
          var restRes = store.restoreHwBackup(bkId || undefined);
          if (restRes && typeof restRes.then === 'function') {
            restRes.then(function () { notify(); });
            return;
          }
        }
        notify();
      });
    }

    var hwShowAllBtn = containerEl.querySelector('[data-sm-hw-show-all]');
    if (hwShowAllBtn) {
      hwShowAllBtn.addEventListener('click', function () {
        state.hwShowAllSlots = true;
        notify();
      });
    }

    var hwOpenSettingsBtn = containerEl.querySelector('[data-sm-hw-open-settings]');
    if (hwOpenSettingsBtn) {
      hwOpenSettingsBtn.addEventListener('click', function () {
        if (isDrawer && typeof store.closePatchDrawer === 'function') {
          store.closePatchDrawer();
        }
        if (typeof store.openUtility === 'function') {
          store.openUtility('setup');
        } else if (typeof store.setUtilityTab === 'function') {
          store.setUtilityTab('setup');
        }
        notify();
      });
    }
  }

  function bindPatchDrawer(containerEl, store, uiState, rerender) {
    if (!containerEl || !store) {
      return;
    }
    var state = uiState || {};
    var notify = typeof rerender === 'function' ? rerender : function () {};

    var closeBtn = containerEl.querySelector('[data-sm-drawer-close]');
    if (closeBtn) {
      closeBtn.addEventListener('click', function () {
        if (typeof store.closePatchDrawer === 'function') {
          store.closePatchDrawer();
        }
        notify();
      });
    }

    bindPatchAndHwControls(containerEl, store, state, notify, { isDrawer: true });
  }

  function bindUtility(containerEl, store, uiState, rerender) {
    if (!containerEl || !store) {
      return;
    }
    var state = uiState || {};
    var notify = typeof rerender === 'function' ? rerender : function () {};

    var tabBtns = containerEl.querySelectorAll('[data-sm-util-tab]');
    var i;
    for (i = 0; i < tabBtns.length; i++) {
      (function (btn) {
        btn.addEventListener('click', function () {
          var tab = btn.getAttribute('data-sm-util-tab');
          state.confirmDeleteId = '';
          state.pendingHwWrite = null;
          if (typeof store.setUtilityTab === 'function') {
            store.setUtilityTab(tab);
          }
          notify();
        });
      })(tabBtns[i]);
    }

    var skinBtns = containerEl.querySelectorAll('[data-sm-skin-id]');
    for (i = 0; i < skinBtns.length; i++) {
      (function (btn) {
        btn.addEventListener('click', function () {
          var themeId = btn.getAttribute('data-sm-skin-id');
          if (themeId && typeof store.setTheme === 'function') {
            store.setTheme(themeId);
          }
          notify();
        });
      })(skinBtns[i]);
    }

    var bcToggle = containerEl.querySelector('[data-sm-bc-toggle]');
    if (bcToggle) {
      bcToggle.addEventListener('click', function () {
        if (typeof store.isBroadcastEnabled === 'function' && typeof store.setBroadcastEnabled === 'function') {
          store.setBroadcastEnabled(!store.isBroadcastEnabled());
        }
        notify();
      });
    }

    var cancelRecallBtn = containerEl.querySelector('[data-sm-recall-cancel]');
    if (cancelRecallBtn) {
      cancelRecallBtn.addEventListener('click', function () {
        if (typeof store.cancelRecall === 'function') {
          store.cancelRecall();
        }
        notify();
      });
    }

    bindPatchAndHwControls(containerEl, store, state, notify, { isDrawer: false });

    var diagOpenSettingsBtn = containerEl.querySelector('[data-sm-diag-open-settings]');
    if (diagOpenSettingsBtn) {
      diagOpenSettingsBtn.addEventListener('click', function () {
        if (typeof store.setUtilityTab === 'function') {
          store.setUtilityTab('setup');
        }
        notify();
      });
    }

    var diagSimCcBtn = containerEl.querySelector('[data-sm-diag-sim-cc]');
    if (diagSimCcBtn) {
      diagSimCcBtn.addEventListener('click', function () {
        var idx = parseInt(diagSimCcBtn.getAttribute('data-sm-diag-sim-cc'), 10);
        if (isNaN(idx)) { return; }
        var cur = typeof store.getParamValue === 'function' ? store.getParamValue(idx) : 64;
        var next = (cur + 12) % 128;
        var part = store.activePart || 1;
        if (typeof store.beginGesture === 'function') {
          store.beginGesture(part, idx);
        }
        if (typeof store.setParam === 'function') {
          store.setParam(part, idx, next);
        }
        if (typeof store.endGesture === 'function') {
          store.endGesture(part, idx, next);
        }
        notify();
      });
    }

    var midiInInp = containerEl.querySelector('[data-sm-settings-midi-in]');
    var midiOutInp = containerEl.querySelector('[data-sm-settings-midi-out]');
    var devIdInp = containerEl.querySelector('[data-sm-settings-dev-id]');
    var softThruSel = containerEl.querySelector('[data-sm-settings-soft-thru]');
    var delayInp = containerEl.querySelector('[data-sm-settings-delay]');
    var expWriteChk = containerEl.querySelector('[data-sm-settings-exp-write]');
    if (midiInInp) {
      midiInInp.addEventListener('input', function () {
        state.settingsMidiIn = midiInInp.value;
      });
      midiInInp.addEventListener('change', function () {
        state.settingsMidiIn = midiInInp.value;
      });
    }
    if (midiOutInp) {
      midiOutInp.addEventListener('input', function () {
        state.settingsMidiOut = midiOutInp.value;
      });
      midiOutInp.addEventListener('change', function () {
        state.settingsMidiOut = midiOutInp.value;
      });
    }
    var midiRefreshBtns = containerEl.querySelectorAll('[data-sm-midi-refresh]');
    for (i = 0; i < midiRefreshBtns.length; i++) {
      (function (btn) {
        btn.addEventListener('click', function () {
          if (typeof store.refreshMidiPorts === 'function') {
            var p = store.refreshMidiPorts();
            if (p && typeof p.then === 'function') {
              p.then(function () { notify(); });
              return;
            }
          }
          notify();
        });
      })(midiRefreshBtns[i]);
    }
    var pairCopyBtn = containerEl.querySelector('[data-sm-pair-copy]');
    if (pairCopyBtn) {
      pairCopyBtn.addEventListener('click', function () {
        var urlEl = containerEl.querySelector('[data-sm-pair-lan-url]');
        var copyText = urlEl ? String(urlEl.value || '') : '';
        if (!copyText) return;
        var copied = false;
        if (typeof navigator !== 'undefined' && navigator.clipboard && typeof navigator.clipboard.writeText === 'function') {
          try {
            navigator.clipboard.writeText(copyText);
            copied = true;
          } catch (err) {
            copied = false;
          }
        }
        if (!copied && urlEl && typeof urlEl.select === 'function') {
          try {
            urlEl.select();
            if (typeof document !== 'undefined' && typeof document.execCommand === 'function') {
              copied = Boolean(document.execCommand('copy'));
            }
          } catch (err2) {
            copied = false;
          }
        }
        pairCopyBtn.textContent = copied ? 'Copied!' : 'Select & Copy';
        if (typeof setTimeout === 'function') {
          setTimeout(function () {
            pairCopyBtn.textContent = 'Copy Pairing Link';
          }, 1800);
        }
      });
    }
    if (devIdInp) {
      devIdInp.addEventListener('input', function () {
        state.settingsDevId = devIdInp.value;
        state.settingsError = '';
      });
    }
    if (softThruSel) {
      softThruSel.addEventListener('change', function () {
        state.settingsSoftThru = softThruSel.value;
      });
    }
    if (delayInp) {
      delayInp.addEventListener('input', function () {
        state.settingsDelayMs = delayInp.value;
      });
    }
    if (expWriteChk) {
      expWriteChk.addEventListener('change', function () {
        state.settingsExpWrite = Boolean(expWriteChk.checked);
      });
    }
    var saveSettingsBtn = containerEl.querySelector('[data-sm-settings-save]');
    if (saveSettingsBtn) {
      saveSettingsBtn.addEventListener('click', function () {
        if (typeof store.updateSynthSettings !== 'function') return;
        var res = store.updateSynthSettings({
          midi_in_port: midiInInp ? midiInInp.value : (state.settingsMidiIn || ''),
          midi_out_port: midiOutInp ? midiOutInp.value : (state.settingsMidiOut || ''),
          sysex_device_id: devIdInp ? Number(devIdInp.value) : Number(state.settingsDevId || 0),
          soft_thru: softThruSel ? softThruSel.value : (state.settingsSoftThru || 'auto'),
          packet_delay_ms: delayInp ? Number(delayInp.value) : Number(state.settingsDelayMs || 0),
          experimental_hw_write: expWriteChk ? Boolean(expWriteChk.checked) : Boolean(state.settingsExpWrite)
        });
        if (res && !res.ok) {
          state.settingsError = res.error || 'Invalid settings.';
        } else {
          state.settingsError = '';
          delete state.settingsMidiIn;
          delete state.settingsMidiOut;
          delete state.settingsDevId;
          delete state.settingsSoftThru;
          delete state.settingsDelayMs;
          delete state.settingsExpWrite;
        }
        notify();
      });
    }

    var overlayChecks = containerEl.querySelectorAll('[data-sm-overlay-toggle]');
    for (i = 0; i < overlayChecks.length; i++) {
      (function (chk) {
        chk.addEventListener('change', function () {
          var ovId = chk.getAttribute('data-sm-overlay-toggle');
          if (ovId && typeof store.toggleHardwareOverlay === 'function') {
            store.toggleHardwareOverlay(ovId, Boolean(chk.checked));
          }
          notify();
        });
      })(overlayChecks[i]);
    }

    var bridgeTierSel = containerEl.querySelector('[data-sm-bridge-tier]');
    var bridgeUrlInp = containerEl.querySelector('[data-sm-bridge-hub-url]');
    var bridgeFlashChk = containerEl.querySelector('[data-sm-bridge-allow-flash]');
    if (bridgeTierSel) {
      bridgeTierSel.addEventListener('change', function () {
        state.bridgeTier = bridgeTierSel.value;
        state.bridgeError = '';
      });
    }
    if (bridgeUrlInp) {
      bridgeUrlInp.addEventListener('input', function () {
        state.bridgeHubUrl = bridgeUrlInp.value;
        state.bridgeError = '';
      });
    }
    if (bridgeFlashChk) {
      bridgeFlashChk.addEventListener('change', function () {
        state.bridgeAllowFlash = Boolean(bridgeFlashChk.checked);
      });
    }
    var bridgeSaveBtn = containerEl.querySelector('[data-sm-bridge-save]');
    if (bridgeSaveBtn) {
      bridgeSaveBtn.addEventListener('click', function () {
        if (typeof store.updateBridgeConfig !== 'function') return;
        var res = store.updateBridgeConfig({
          recall_tier: bridgeTierSel ? bridgeTierSel.value : (state.bridgeTier || 'tier1'),
          hub_url: bridgeUrlInp ? bridgeUrlInp.value : (state.bridgeHubUrl || 'ws://127.0.0.1:48100/v1/ws'),
          allow_flash_writes: bridgeFlashChk ? Boolean(bridgeFlashChk.checked) : Boolean(state.bridgeAllowFlash)
        });
        if (res && !res.ok) {
          state.bridgeError = res.error || 'Invalid DAW Bridge configuration.';
        } else {
          state.bridgeError = '';
          delete state.bridgeTier;
          delete state.bridgeHubUrl;
          delete state.bridgeAllowFlash;
        }
        notify();
      });
    }

    var synthBtns = containerEl.querySelectorAll('[data-sm-util-synth]');
    for (i = 0; i < synthBtns.length; i++) {
      (function (btn) {
        btn.addEventListener('click', function () {
          var id = btn.getAttribute('data-sm-util-synth');
          delete state.settingsMidiIn;
          delete state.settingsMidiOut;
          delete state.settingsDevId;
          delete state.settingsSoftThru;
          delete state.settingsDelayMs;
          delete state.settingsExpWrite;
          delete state.bridgeTier;
          delete state.bridgeHubUrl;
          delete state.bridgeAllowFlash;
          state.bridgeError = '';
          state.controllerMapFallbackYaml = '';
          state.settingsError = '';
          state.hwBankId = '';
          state.hwPreviewResult = null;
          state.pendingHwWrite = null;
          if (id && typeof store.selectSynth === 'function') {
            store.selectSynth(id);
          }
          notify();
        });
      })(synthBtns[i]);
    }

    var openDevBtns = containerEl.querySelectorAll('[data-sm-toggle-open-device]');
    for (i = 0; i < openDevBtns.length; i++) {
      (function (btn) {
        btn.addEventListener('click', function () {
          var id = btn.getAttribute('data-sm-toggle-open-device');
          if (id && typeof store.toggleOpenDevice === 'function') {
            store.toggleOpenDevice(id);
          }
          notify();
        });
      })(openDevBtns[i]);
    }

    if (typeof Components.bindControllerTable === 'function') {
      Components.bindControllerTable(containerEl, store, notify, state);
    }

    var hubUrlInput = containerEl.querySelector('[data-sm-diag-hub-url]');
    var hubTokenInput = containerEl.querySelector('[data-sm-diag-hub-token]');
    if (hubUrlInput) {
      hubUrlInput.addEventListener('input', function () {
        state.hubUrlDraft = hubUrlInput.value;
      });
    }
    if (hubTokenInput) {
      hubTokenInput.addEventListener('input', function () {
        state.hubTokenDraft = hubTokenInput.value;
      });
    }

    var connectBtn = containerEl.querySelector('[data-sm-diag-connect]');
    if (connectBtn) {
      connectBtn.addEventListener('click', function () {
        var wsUrl = hubUrlInput ? hubUrlInput.value.replace(/^\s+|\s+$/g, '') : (state.hubUrlDraft || 'ws://127.0.0.1:48100/v1/ws');
        var token = hubTokenInput ? hubTokenInput.value.replace(/^\s+|\s+$/g, '') : (state.hubTokenDraft || '');
        state.hubUrlDraft = wsUrl;
        state.hubTokenDraft = token;
        if (typeof store.connectHub === 'function') {
          store.connectHub(wsUrl, token);
        }
        notify();
      });
    }

    var disconnectBtn = containerEl.querySelector('[data-sm-diag-disconnect]');
    if (disconnectBtn) {
      disconnectBtn.addEventListener('click', function () {
        if (typeof store.disconnectHub === 'function') {
          store.disconnectHub();
        }
        notify();
      });
    }

    var saveTokenBtn = containerEl.querySelector('[data-sm-diag-save-token]');
    if (saveTokenBtn) {
      saveTokenBtn.addEventListener('click', function () {
        var nextTok = hubTokenInput ? hubTokenInput.value.replace(/^\s+|\s+$/g, '') : (state.hubTokenDraft || '');
        state.hubTokenDraft = nextTok;
        if (typeof store.setPairingToken === 'function') {
          store.setPairingToken(nextTok);
        }
        notify();
      });
    }

    var clearTokenBtn = containerEl.querySelector('[data-sm-diag-clear-token]');
    if (clearTokenBtn) {
      clearTokenBtn.addEventListener('click', function () {
        state.hubTokenDraft = '';
        if (typeof store.clearPairingToken === 'function') {
          store.clearPairingToken();
        }
        notify();
      });
    }

    var diagCheck = containerEl.querySelector('[data-sm-diag-check]');
    if (diagCheck) {
      diagCheck.addEventListener('click', function () {
        notify();
      });
    }

    var pingMidiBtn = containerEl.querySelector('[data-sm-ping-midi]');
    if (pingMidiBtn) {
      pingMidiBtn.addEventListener('click', function () {
        if (typeof store.pingInstrument === 'function') {
          var p = store.pingInstrument();
          if (p && typeof p.then === 'function') {
            p.then(function () { notify(); });
            return;
          }
        }
        notify();
      });
    }

    var vaultDownloadBtn = containerEl.querySelector('[data-sm-vault-download]');
    if (vaultDownloadBtn) {
      vaultDownloadBtn.addEventListener('click', function () {
        if (typeof store.downloadVaultBackup === 'function') {
          var applyVaultRes = function (vRes) {
            if (vRes && vRes.fallback && vRes.json) {
              state.vaultFallbackJson = vRes.json;
            } else {
              state.vaultFallbackJson = '';
            }
            notify();
          };
          var vRes = store.downloadVaultBackup();
          if (vRes && typeof vRes.then === 'function') {
            vRes.then(applyVaultRes);
            return;
          }
          applyVaultRes(vRes);
          return;
        } else if (typeof store.exportBackup === 'function') {
          state.vaultFallbackJson = store.exportBackup();
        }
        notify();
      });
    }

    var vaultBankSel = containerEl.querySelector('[data-sm-vault-bank]');
    if (vaultBankSel) {
      vaultBankSel.addEventListener('change', function () {
        state.vaultBankId = vaultBankSel.value;
        notify();
      });
    }

    var vaultCaptureBtn = containerEl.querySelector('[data-sm-vault-capture]');
    if (vaultCaptureBtn) {
      vaultCaptureBtn.addEventListener('click', function () {
        var bankId = state.vaultBankId || (vaultBankSel ? vaultBankSel.value : '');
        if (typeof store.captureVaultBank === 'function') {
          var capRes = store.captureVaultBank(bankId);
          if (capRes && typeof capRes.then === 'function') {
            capRes.then(function () { notify(); });
            return;
          }
        }
        notify();
      });
    }

    var vaultExportSyxBtn = containerEl.querySelector('[data-sm-vault-export-syx]');
    if (vaultExportSyxBtn) {
      vaultExportSyxBtn.addEventListener('click', function () {
        var bankId = state.vaultBankId || (vaultBankSel ? vaultBankSel.value : '');
        if (typeof store.exportVaultBankSyx === 'function') {
          var expRes = store.exportVaultBankSyx(bankId);
          if (expRes && typeof expRes.then === 'function') {
            expRes.then(function () { notify(); });
            return;
          }
        }
        notify();
      });
    }
  }

  Components.renderUtilityHtml = renderUtilityHtml;
  Components.bindUtility = bindUtility;
  Components.renderPatchDrawerHtml = renderPatchDrawerHtml;
  Components.bindPatchDrawer = bindPatchDrawer;
})(window);
