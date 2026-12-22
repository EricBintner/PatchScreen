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

  function getAllSynths() {
    var map = SynthMod.SYNTHS || {};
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
    if (s === 'official_beta') return 'Official Beta';
    if (s === 'community_beta') return 'Community Beta';
    return 'Draft';
  }

  function formatTierLabel(t) {
    var s = String(t || 'none');
    if (s === 'slot_read_write_with_names') return 'S3 · Read/Write + Names';
    if (s === 'slot_read_write') return 'S2 · Read/Write';
    if (s === 'bank_container') return 'S2-Bank · Container Splice';
    if (s === 'edit_buffer_only') return 'S1 · Edit Buffer Only';
    return 'S0 · Software Only';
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
    var etaSec = rp.eta_ms ? (Math.round(rp.eta_ms / 100) / 10).toFixed(1) + 's ETA' : '';
    var tierLabel = String(rp.tier || 'tier2b_scratch_slots');
    var bytesText = (rp.bytes_sent || 0) + ' B';
    var cancelBtn = rp.cancelable !== false
      ? '<button type="button" class="sm-btn sm-btn-sm" data-sm-recall-cancel="1">Cancel Recall</button>'
      : '';

    return '' +
      '<section class="sm-codec-card" aria-label="Tier 2B Recall Progress">' +
      '<div class="sm-codec-head">' +
      '<div>' +
      '<h3 class="sm-section-title">Total Recall In Progress (' + escapeHtml(tierLabel) + ')</h3>' +
      '<p class="sm-section-sub sm-td-mono">' +
      escapeHtml(String(done) + ' / ' + String(total) + ' parts · ' + bytesText + (etaSec ? ' · ' + etaSec : '')) +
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

  function renderHubStatusPillsHtml(store) {
    var d = typeof store.getDiagnostics === 'function' ? (store.getDiagnostics() || {}) : {};
    var followOn = typeof store.isFollowMode === 'function' ? store.isFollowMode() : Boolean(d.followMode);
    var softThru = d.softThru || 'auto';
    var daw = d.dawOwnership || { owner: 'Local UI', locked: false };
    var dawLabel = daw.owner || 'Local UI';
    var dawCls = daw.locked ? 'sm-badge sm-badge-accent' : 'sm-badge sm-badge-sync';
    var thruCls = softThru === 'off' ? 'sm-badge' : 'sm-badge sm-badge-sync';
    var pairCls = d.hasToken ? 'sm-badge sm-badge-sync' : 'sm-badge';
    var pairText = d.hasToken ? 'Token Paired' : 'Unpaired';
    var modeCls = d.wsStatus === 'connected' ? 'sm-badge sm-badge-sync' : 'sm-badge';
    var modeText = d.wsStatus === 'connected' ? 'Live Hub' : 'Demo Mode';
    var followLabel = followOn ? 'Follow HW Touch' : 'Pinned';

    return '' +
      '<section class="sm-codec-card" aria-label="Live Hub Routing Status">' +
      '<div class="sm-codec-head">' +
      '<div>' +
      '<h3 class="sm-section-title">Routing, Ownership &amp; Follow Mode</h3>' +
      '<p class="sm-section-sub">Follow switches only on genuine hardware touch (500 ms debounce, drag-locked, never hijacked by DAW).</p>' +
      '</div>' +
      '<div class="sm-codec-actions">' +
      '<button type="button" class="sm-btn sm-btn-sm' + (followOn ? ' is-active' : '') + '" ' +
      'data-sm-follow-toggle="1" aria-pressed="' + (followOn ? 'true' : 'false') + '">' +
      escapeHtml(followLabel) +
      '</button>' +
      '</div>' +
      '</div>' +
      '<div class="sm-tag-chip-row">' +
      '<span class="' + modeCls + '">' + escapeHtml(modeText) + '</span>' +
      '<span class="' + pairCls + '">' + escapeHtml(pairText) + '</span>' +
      '<span class="' + thruCls + '">soft_thru: ' + escapeHtml(softThru) + '</span>' +
      '<span class="' + dawCls + '">daw_ownership: ' + escapeHtml(dawLabel) + '</span>' +
      (d.uiBundleHash ? '<span class="sm-badge sm-td-mono">bundle: ' + escapeHtml(String(d.uiBundleHash).slice(0, 14)) + '</span>' : '') +
      (d.bundleUpdateAvailable ? '<span class="sm-badge sm-badge-accent">UI update ready</span>' : '') +
      '</div>' +
      '</section>';
  }

  function renderPatchCardsHtml(ps, searchQuery, tagFilter, hubHits, isLive) {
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
          bank: hit.source_bank || hit.category || 'Hub SQLite',
          tags: Array.isArray(hit.tags) ? hit.tags : (hit.category ? [hit.category] : []),
          labels: {},
          isHubHit: true
        });
      }
    }
    var hintHtml = '';
    if (!isLive) {
      hintHtml = '<div class="sm-util-hub-hint">Offline Demo mode &mdash; showing local starter patches. Connect to a Hub in Diagnostics for live SQLite preset search &amp; RAM audition.</div>';
    } else if (!usingHub) {
      hintHtml = '<div class="sm-util-hub-hint">Connected to Hub &mdash; no Hub presets matched this query yet. Showing local starter patches below.</div>';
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
      var delBtn = isUserDeletablePatch(p)
        ? '<button type="button" class="sm-btn sm-btn-sm sm-btn-ghost" data-sm-util-delete="' + escapeHtml(p.id) + '" aria-label="Delete ' + escapeHtml(p.name) + '">Delete</button>'
        : '';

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
        '<span class="sm-util-patch-meta">' + (p.isHubHit ? 'Hub Library' : (customCount > 0 ? (customCount + ' custom label' + (customCount === 1 ? '' : 's')) : 'Default labels')) + '</span>' +
        '<div class="sm-util-patch-actions sm-util-patch-btns">' +
        (p.isHubHit ? '<button type="button" class="sm-btn sm-btn-primary" data-sm-util-audition="' + escapeHtml(p.presetId) + '">Audition (RAM)</button>' : delBtn) +
        '<button type="button" class="sm-btn' + (isCurrent || p.isHubHit ? '' : ' sm-btn-primary') + '" data-sm-util-load="' + escapeHtml(p.id) + '">' +
        (isCurrent ? 'Open Main' : 'Load') +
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
      return '<div class="sm-empty-state"><p class="sm-empty-title">This synth profile has no hardware memory map.</p></div>';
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
      ? '<span class="sm-badge sm-badge-accent">Turn Memory Protect OFF before write</span>'
      : '';
    var scanNamesBtn = storage.supports_fast_name_scan
      ? '<button type="button" class="sm-btn" data-sm-hw-scan="names">Scan Names</button>'
      : '';
    var restoreBtn = lastBk
      ? '<button type="button" class="sm-btn" data-sm-hw-restore="' + escapeHtml(lastBk.backup_id) + '"' + (hwWriteEnabled ? '' : ' disabled="disabled"') + '>Restore Backup (' + escapeHtml(pad3(lastBk.slot)) + ')</button>'
      : '<button type="button" class="sm-btn" disabled="disabled">Restore Backup</button>';

    var lastScanHtml = hwData.last_scan
      ? '<span class="sm-badge sm-td-mono">Last scan: ' + escapeHtml(String(hwData.last_scan.scanned)) + ' slots · ' + escapeHtml(String(hwData.last_scan.elapsed_ms)) + ' ms</span>'
      : '';

    var dryRunBox = '';
    if (uiState.hwPreviewResult) {
      var dr = uiState.hwPreviewResult;
      var drCls = dr.blocked ? 'sm-hw-dryrun is-blocked' : 'sm-hw-dryrun is-ok';
      dryRunBox = '<div class="' + drCls + '">' +
        '<div class="sm-hw-dryrun-head">' +
        escapeHtml(dr.blocked ? ('Blocked: ' + (dr.reason || dr.code)) : ('Preview Push → ' + (dr.bank_label || dr.bank_id) + ' ' + pad3(dr.slot))) +
        '</div>' +
        '<div class="sm-hw-dryrun-meta sm-td-mono">' +
        'HW Name: "' + escapeHtml(dr.current_hw_name || '') + '" &rarr; "' + escapeHtml(dr.next_hw_name || '') + '"' +
        ' &middot; ' + escapeHtml(String(dr.changed_params || 0)) + ' changed &middot; ' + escapeHtml(String(dr.bytes_to_send || 0)) + ' B' +
        '</div>' +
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
        statusBadge = '<span class="sm-badge sm-badge-accent">Reserved (Tier 2B)</span>';
      } else if (!s.writable) {
        statusBadge = '<span class="sm-badge">Read-Only ROM</span>';
      } else {
        statusBadge = '<span class="sm-badge sm-badge-sync">Writable</span>';
      }
      var pushDisabled = (!s.writable || s.reserved || !hwWriteEnabled) ? ' disabled="disabled"' : '';
      var pushTitle = s.reserved
        ? 'Reserved for Tier 2B recall'
        : (!s.writable ? 'Read-only ROM slot' : (!hwWriteEnabled ? 'Enable Experimental Hardware Writes in Synths & MIDI' : 'Push active software patch to this slot'));

      rowsHtml += '' +
        '<tr>' +
        '<td class="sm-td-mono"><strong>' + escapeHtml(pad3(s.slot)) + '</strong></td>' +
        '<td>' + escapeHtml(s.name || '—') + '</td>' +
        '<td>' + escapeHtml(s.category || '') + '</td>' +
        '<td>' + statusBadge + '</td>' +
        '<td class="sm-hw-actions-cell">' +
        '<button type="button" class="sm-btn sm-btn-sm" data-sm-hw-pull="' + escapeHtml(s.bank_id + ':' + s.slot) + '">Pull &amp; Edit</button>' +
        '<button type="button" class="sm-btn sm-btn-sm' + (pushDisabled ? '' : ' sm-btn-primary') + '" data-sm-hw-push="' + escapeHtml(s.bank_id + ':' + s.slot) + '"' + pushDisabled + ' title="' + escapeHtml(pushTitle) + '">Push Local</button>' +
        '</td>' +
        '</tr>';
    }
    if (!rowsHtml) {
      rowsHtml = '<tr><td colspan="5" class="sm-td-empty">No hardware slots match this filter.</td></tr>';
    }

    var moreHtml = filtered.length > maxRender
      ? '<div class="sm-hw-more-wrap"><button type="button" class="sm-btn sm-btn-sm" data-sm-hw-show-all="1">Show all ' + escapeHtml(String(filtered.length)) + ' slots</button></div>'
      : '';

    return '' +
      '<section class="sm-codec-card" aria-label="Experimental Hardware Memory Librarian">' +
      '<div class="sm-codec-head">' +
      '<div>' +
      '<h3 class="sm-section-title">Synth Memory (Experimental)</h3>' +
      '<p class="sm-section-sub">Read-modify-write preserves unknown bytes. Every write creates an automatic backup first.</p>' +
      '</div>' +
      '<div class="sm-codec-actions">' +
      '<span class="sm-badge sm-badge-sync">' + escapeHtml(formatVerificationLabel(storage.verification)) + '</span>' +
      '<span class="sm-badge">' + escapeHtml(formatTierLabel(storage.tier)) + '</span>' +
      '</div>' +
      '</div>' +
      '<div class="sm-tag-chip-row">' +
      '<span class="sm-badge ' + (hwWriteEnabled ? 'sm-badge-accent' : '') + '">experimental_hw_write: ' + (hwWriteEnabled ? 'ON' : 'OFF') + '</span>' +
      protectHtml +
      lastScanHtml +
      (hwWriteEnabled ? '' : '<button type="button" class="sm-btn sm-btn-sm" data-sm-hw-open-settings="1">Enable in Synths &amp; MIDI</button>') +
      '</div>' +
      '<div class="sm-hw-toolbar">' +
      '<select class="sm-select sm-hw-bank-select" data-sm-hw-bank="1" aria-label="Hardware bank">' + bankOpts + '</select>' +
      '<input type="search" class="sm-text-input sm-hw-filter-input" data-sm-hw-slot-filter="1" value="' + escapeHtml(uiState.hwSlotFilter || '') + '" placeholder="Filter slots or names…" aria-label="Filter hardware slots" />' +
      scanNamesBtn +
      '<button type="button" class="sm-btn" data-sm-hw-scan="full">Scan Bank</button>' +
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
        'data-sm-patch-subtab="software" aria-selected="' + (subTab === 'software' ? 'true' : 'false') + '">Software Library</button>' +
        '<button type="button" role="tab" class="sm-seg-btn' + (subTab === 'hw' ? ' is-active' : '') + '" ' +
        'data-sm-patch-subtab="hw" aria-selected="' + (subTab === 'hw' ? 'true' : 'false') + '">Synth Memory (Experimental)</button>' +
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
        '<h3 class="sm-section-title">Import Software Library JSON</h3>' +
        '<p class="sm-section-sub">Paste a <code>synthmod.backup/v1</code> JSON backup below.</p>' +
        '<textarea class="sm-text-input sm-import-textarea" data-sm-import-json="1" rows="5" placeholder="{ &quot;schema&quot;: &quot;synthmod.backup/v1&quot;, ... }">' + escapeHtml(uiState.importDraft || '') + '</textarea>' +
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
      '<input type="search" class="sm-text-input sm-util-search-input" data-sm-util-search="1" ' +
      'value="' + escapeHtml(searchQuery) + '" placeholder="Search patches by name, bank, or mood tag…" ' +
      'aria-label="Search patches" />' +
      '<div class="sm-util-sw-btns">' +
      '<button type="button" class="sm-btn sm-btn-sm" data-sm-export-json="1">Export JSON</button>' +
      '<button type="button" class="sm-btn sm-btn-sm" data-sm-import-toggle="1">Import JSON</button>' +
      '</div>' +
      '</div>' +
      '<div class="sm-tag-chip-row">' + tagChips + '</div>' +
      '</div>' +
      importPanelHtml +
      '<div data-sm-util-patch-results="1">' +
      renderPatchCardsHtml(ps, searchQuery, tagFilter, hubHits, isLiveHubMode(store)) +
      '</div>' +
      '</div>';
  }

  function renderSynthSettingsCardHtml(store, uiState) {
    var synth = store.getSynth() || { shortName: 'Synth' };
    var settings = typeof store.getSynthSettings === 'function'
      ? store.getSynthSettings()
      : { sysex_device_id: 0, soft_thru: 'auto', packet_delay_ms: 0, experimental_hw_write: false };
    var storage = typeof store.getHwStorageInfo === 'function' ? store.getHwStorageInfo() : { tier: 'none' };

    var devIdVal = (uiState && uiState.settingsDevId !== undefined)
      ? uiState.settingsDevId
      : String(settings.sysex_device_id != null ? settings.sysex_device_id : 0);
    var softThruVal = (uiState && uiState.settingsSoftThru !== undefined)
      ? uiState.settingsSoftThru
      : (settings.soft_thru || 'auto');
    var delayVal = (uiState && uiState.settingsDelayMs !== undefined)
      ? uiState.settingsDelayMs
      : String(settings.packet_delay_ms != null ? settings.packet_delay_ms : 0);
    var expWriteVal = (uiState && uiState.settingsExpWrite !== undefined)
      ? Boolean(uiState.settingsExpWrite)
      : Boolean(settings.experimental_hw_write);
    var errHtml = (uiState && uiState.settingsError)
      ? '<div class="sm-hw-dryrun is-blocked"><div class="sm-hw-dryrun-head">' + escapeHtml(uiState.settingsError) + '</div></div>'
      : '';

    return '' +
      '<section class="sm-codec-card" aria-label="Synth Settings and Experimental Hardware Writes">' +
      '<div class="sm-codec-head">' +
      '<div>' +
      '<h3 class="sm-section-title">Synth Settings &amp; Experimental Hardware Writes (' + escapeHtml(synth.shortName || synth.id) + ')</h3>' +
      '<p class="sm-section-sub">Persisted locally and synced to Hub SQLite when connected. Storage tier: <strong>' + escapeHtml(formatTierLabel(storage.tier)) + '</strong></p>' +
      '</div>' +
      '<span class="sm-badge ' + (expWriteVal ? 'sm-badge-accent' : 'sm-badge-sync') + '">' +
      (expWriteVal ? 'HW Write ENABLED' : 'Software-Only Safe') +
      '</span>' +
      '</div>' +
      '<div class="sm-settings-grid">' +
      '<label class="sm-settings-field">' +
      '<span class="sm-settings-label">SysEx Device ID (0–126)</span>' +
      '<input type="number" class="sm-text-input" data-sm-settings-dev-id="1" min="0" max="126" value="' + escapeHtml(devIdVal) + '" />' +
      '</label>' +
      '<label class="sm-settings-field">' +
      '<span class="sm-settings-label">MIDI Soft Thru</span>' +
      '<select class="sm-select" data-sm-settings-soft-thru="1">' +
      '<option value="auto"' + (softThruVal === 'auto' ? ' selected="selected"' : '') + '>auto</option>' +
      '<option value="on"' + (softThruVal === 'on' ? ' selected="selected"' : '') + '>on</option>' +
      '<option value="off"' + (softThruVal === 'off' ? ' selected="selected"' : '') + '>off</option>' +
      '</select>' +
      '</label>' +
      '<label class="sm-settings-field">' +
      '<span class="sm-settings-label">Packet Delay (ms)</span>' +
      '<input type="number" class="sm-text-input" data-sm-settings-delay="1" min="0" max="2000" value="' + escapeHtml(delayVal) + '" />' +
      '</label>' +
      '</div>' +
      '<label class="sm-save-hw-toggle sm-settings-exp-toggle">' +
      '<input type="checkbox" data-sm-settings-exp-write="1"' + (expWriteVal ? ' checked="checked"' : '') + ' />' +
      '<span>Enable experimental writes to synth memory slots</span>' +
      '</label>' +
      '<p class="sm-hw-protect-note">Warning: Hardware writes are experimental. SynthMod always creates a backup before writing, preserves unknown bytes, and blocks read-only ROM / reserved Tier 2B slots. Turn Memory Protect OFF on your synth before writing.</p>' +
      errHtml +
      '<div class="sm-save-actions">' +
      '<button type="button" class="sm-btn sm-btn-primary" data-sm-settings-save="1">Save Settings</button>' +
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

    for (i = 0; i < instruments.length; i++) {
      inst = instruments[i] || {};
      instName = inst.name || inst.inst_id || ('Instrument ' + (i + 1));
      isOnline = inst.online !== false;
      isTwoWay = Boolean(inst.two_way);
      isConfirmed = typeof inst.confirmed === 'boolean' ? inst.confirmed : Boolean(d.confirmed);
      thruVal = inst.soft_thru || defaultThru;
      dawVal = (inst.daw_ownership && inst.daw_ownership.owner)
        ? String(inst.daw_ownership.owner)
        : (typeof inst.daw_ownership === 'string' ? inst.daw_ownership : defaultDaw);

      cards += '' +
        '<div class="sm-hub-inst-card">' +
        '<div class="sm-hub-inst-head">' +
        '<span class="sm-hub-inst-name">' + escapeHtml(instName) + '</span>' +
        '<span class="sm-badge ' + (isOnline ? 'sm-badge-sync' : '') + '">' + (isOnline ? 'Online' : 'Offline') + '</span>' +
        '</div>' +
        '<div class="sm-hub-inst-pills">' +
        '<span class="sm-mini-tag">' + (isTwoWay ? '2-Way' : '1-Way') + '</span>' +
        '<span class="sm-mini-tag">' + (isConfirmed ? 'Confirmed' : 'Unconfirmed') + '</span>' +
        '<span class="sm-mini-tag">softThru: ' + escapeHtml(thruVal) + '</span>' +
        '<span class="sm-mini-tag">DAW: ' + escapeHtml(dawVal) + '</span>' +
        '</div>' +
        '</div>';
    }

    return '' +
      '<section class="sm-hub-inst-panel" aria-label="Live Hub Instruments">' +
      '<h3 class="sm-section-title">Live Hub Instruments (' + instruments.length + ')</h3>' +
      '<div class="sm-hub-inst-grid">' + cards + '</div>' +
      '</section>';
  }

  function renderSynthsTabHtml(store, uiState) {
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
            (isOpenDev ? 'In Top Bar ✓' : '+ Add to Top Bar') +
            '</button>')
        : '';
      mapBadge = s.hasHardwareMap ? '1:1 Hardware Map + Custom Grid' : 'Custom Grid Only';
      archText = s.multitimbral
        ? ((s.parts ? s.parts.length : 16) + ' Parts &middot; ' + (s.layers && s.layers.length ? s.layers.length + ' Layers' : 'Single Layer'))
        : '1 Part &middot; 1-Way SysEx';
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

    var controllerTableHtml = typeof Components.renderControllerTableHtml === 'function'
      ? Components.renderControllerTableHtml(store)
      : '';

    return '' +
      '<div class="sm-util-panel">' +
      renderHubStatusPillsHtml(store) +
      renderLiveHubInstrumentsHtml(store) +
      renderRecallBannerHtml(store) +
      renderSynthSettingsCardHtml(store, uiState) +
      '<div class="sm-synth-grid">' + cardsHtml + '</div>' +
      '<div class="sm-boundary-note">' +
      '<strong>DAW Boundary:</strong> Notes, drum pads, and sequencing stay in the DAW. ' +
      'Knobs, faders, custom naming, and patch recall live here.' +
      '</div>' +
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

  function renderDiagnosticsTabHtml(store, uiState) {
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
      : (SynthMod.Transport && typeof SynthMod.Transport.decodeFrame0x53 === 'function'
        ? SynthMod.Transport.decodeFrame0x53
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

    var canConnect = typeof store.connectHub === 'function' && typeof store.disconnectHub === 'function';
    var hubUrlDraft = (uiState && uiState.hubUrlDraft !== undefined)
      ? uiState.hubUrlDraft
      : (d.wsUrl || 'ws://127.0.0.1:48100/v1/ws');
    var hubTokenDraft = (uiState && uiState.hubTokenDraft !== undefined)
      ? uiState.hubTokenDraft
      : '';
    var pairStatusText = d.hasToken ? 'Token paired (stored locally)' : 'No token paired — open URL with #token=<secret>';
    var hubConnectHtml = '';
    if (canConnect) {
      hubConnectHtml = '' +
        '<section class="sm-codec-card" aria-label="Hub Connection">' +
        '<div class="sm-codec-head">' +
        '<div>' +
        '<h3 class="sm-section-title">Hub Connection (U2 Live Binding)</h3>' +
        '<p class="sm-section-sub">Pair via URL fragment <strong>#token=&lt;secret&gt;</strong> (never query string token) or enter a token below. Offline Demo fallback stays active when unreachable.</p>' +
        '</div>' +
        '<span class="sm-badge ' + (d.hasToken ? 'sm-badge-sync' : '') + '">' + escapeHtml(pairStatusText) + '</span>' +
        '</div>' +
        '<div class="sm-save-row">' +
        '<input id="sm-diag-hub-url" type="text" class="sm-text-input sm-save-input" data-sm-diag-hub-url="1" value="' + escapeHtml(hubUrlDraft) + '" placeholder="ws://127.0.0.1:48100/v1/ws" aria-label="WebSocket URL" />' +
        '<input id="sm-diag-hub-token" type="password" class="sm-text-input sm-save-input" data-sm-diag-hub-token="1" value="' + escapeHtml(hubTokenDraft) + '" placeholder="Pairing token (#token= secret)" autocomplete="off" aria-label="Pairing token" />' +
        '</div>' +
        '<div class="sm-save-actions">' +
        '<button type="button" class="sm-btn sm-btn-primary" data-sm-diag-connect="1">Connect Hub</button>' +
        '<button type="button" class="sm-btn sm-btn-ghost" data-sm-diag-disconnect="1">Disconnect</button>' +
        '<button type="button" class="sm-btn" data-sm-diag-save-token="1">Save Token</button>' +
        '<button type="button" class="sm-btn" data-sm-diag-clear-token="1">Clear Token</button>' +
        '</div>' +
        '</section>';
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
      logRows = '<tr><td colspan="5" class="sm-td-empty">No broadcast events yet. Click any control label on the Main screen to rename and broadcast.</td></tr>';
    }

    var statusText = (decodeFn ? roundTripOk : check.ok)
      ? (decodeFn ? 'PASS · Round-Trip OK' : 'PASS · 12 bytes')
      : 'CHECK FAILED';
    var statusOk = decodeFn ? roundTripOk : check.ok;

    var followOn = typeof store.isFollowMode === 'function' ? store.isFollowMode() : Boolean(d.followMode);
    var errText = d.lastError ? String(d.lastError) : 'None';

    return '' +
      '<div class="sm-util-panel">' +
      renderHubStatusPillsHtml(store) +
      renderRecallBannerHtml(store) +
      '<div class="sm-diag-grid">' +
      '<div class="sm-diag-card"><span class="sm-diag-k">Hub Mode</span><span class="sm-diag-v">' + escapeHtml(d.mode || 'Demo') + '</span></div>' +
      '<div class="sm-diag-card"><span class="sm-diag-k">WebSocket URL</span><span class="sm-diag-v sm-td-mono">' + escapeHtml(d.wsUrl || 'ws://127.0.0.1:48100/v1/ws') + '</span></div>' +
      '<div class="sm-diag-card"><span class="sm-diag-k">WS Status</span><span class="sm-diag-v">' + escapeHtml(d.wsStatus || 'offline') + '</span></div>' +
      '<div class="sm-diag-card"><span class="sm-diag-k">Hub ID</span><span class="sm-diag-v sm-td-mono">' + escapeHtml(d.hubId || '—') + '</span></div>' +
      '<div class="sm-diag-card"><span class="sm-diag-k">Client ID</span><span class="sm-diag-v sm-td-mono">' + escapeHtml(d.clientId || '—') + '</span></div>' +
      '<div class="sm-diag-card"><span class="sm-diag-k">Rev</span><span class="sm-diag-v sm-td-mono">' + escapeHtml(String(d.rev !== undefined ? d.rev : 0)) + '</span></div>' +
      '<div class="sm-diag-card"><span class="sm-diag-k">Schema Hash</span><span class="sm-diag-v sm-td-mono">' + escapeHtml(d.schemaHash ? String(d.schemaHash).slice(0, 16) : '—') + '</span></div>' +
      '<div class="sm-diag-card"><span class="sm-diag-k">Soft Thru</span><span class="sm-diag-v sm-td-mono">' + escapeHtml(d.softThru || 'auto') + '</span></div>' +
      '<div class="sm-diag-card"><span class="sm-diag-k">Follow Mode</span><span class="sm-diag-v">' + (followOn ? 'Follow HW Touch' : 'Pinned') + '</span></div>' +
      '<div class="sm-diag-card"><span class="sm-diag-k">Q2 Wire Rate</span><span class="sm-diag-v sm-td-mono">' + escapeHtml(String(d.q2BytesPerSec !== undefined ? d.q2BytesPerSec : 0)) + ' B/s</span></div>' +
      '<div class="sm-diag-card"><span class="sm-diag-k">Echo Window</span><span class="sm-diag-v sm-td-mono">' + escapeHtml(String(d.echoWindowMs !== undefined ? d.echoWindowMs : 0)) + ' ms</span></div>' +
      '<div class="sm-diag-card"><span class="sm-diag-k">TX / RX Frames</span><span class="sm-diag-v sm-td-mono">' + escapeHtml(String(d.txCount || 0)) + ' / ' + escapeHtml(String(d.rxCount || 0)) + '</span></div>' +
      '<div class="sm-diag-card"><span class="sm-diag-k">Last Error</span><span class="sm-diag-v' + (d.lastError ? ' sm-diag-val-err' : '') + '">' + escapeHtml(errText) + '</span></div>' +
      '</div>' +
      hubConnectHtml +
      '<section class="sm-codec-card" aria-label="0x53 Binary Codec Self-Check">' +
      '<div class="sm-codec-head">' +
      '<div>' +
      '<h3 class="sm-section-title">0x53 12-Byte Codec Round-Trip Check</h3>' +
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
      '<section class="sm-log-card" aria-label="Recent Broadcast Event Log">' +
      '<h3 class="sm-section-title">Recent Name Broadcast Log</h3>' +
      '<div class="sm-table-scroll">' +
      '<table class="sm-data-table">' +
      '<thead><tr><th>Time</th><th>Synth</th><th>Label</th><th>DAW Slot</th><th>MIDI-CI / OSC</th></tr></thead>' +
      '<tbody>' + logRows + '</tbody>' +
      '</table>' +
      '</div>' +
      '</section>' +
      '</div>';
  }

  function getThemesList() {
    if (Array.isArray(SynthMod.THEMES) && SynthMod.THEMES.length > 0) {
      return SynthMod.THEMES;
    }
    return [
      { id: 'hardware', name: 'Classic Hardware', desc: 'Dark charcoal faceplate, gold silkscreen & recessed OLED', swatches: ['#15161A', '#1E2026', '#EAB308', '#0A1215'] },
      { id: 'metal', name: 'Brushed Metal', desc: 'Machined anodized aluminum sheen, engraved labels & black glass OLED', swatches: ['#D8DCE2', '#A8AFB8', '#22262C', '#D94E28'] },
      { id: 'vector', name: 'Retro Vector', desc: 'Pitch-black P31 phosphor-green 1 px wireframe (oscilloscope style)', swatches: ['#050806', '#0A140D', '#39E575', '#1D6B39'] }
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

  function renderSettingsTabHtml(store, uiState) {
    return '' +
      '<div class="sm-util-panel">' +
      renderSkinPickerHtml(store) +
      renderSynthSettingsCardHtml(store, uiState) +
      '</div>';
  }

  function renderUtilityHtml(store, uiState) {
    var state = uiState || {};
    var activeTab = (store && typeof store.getUtilityTab === 'function')
      ? (store.getUtilityTab() || 'patches')
      : 'patches';

    var bodyHtml = '';
    if (activeTab === 'settings') {
      bodyHtml = renderSettingsTabHtml(store, state);
    } else if (activeTab === 'synths') {
      bodyHtml = renderSynthsTabHtml(store, state);
    } else if (activeTab === 'diagnostics') {
      bodyHtml = renderDiagnosticsTabHtml(store, state);
    } else {
      activeTab = 'patches';
      bodyHtml = renderPatchesTabHtml(store, state);
    }

    return '' +
      '<section class="sm-utility" aria-label="Utility view">' +
      '<div class="sm-utility-tabs" role="tablist" aria-label="Utility sections">' +
      '<button type="button" role="tab" class="sm-util-tab' + (activeTab === 'settings' ? ' is-active' : '') + '" ' +
      'data-sm-util-tab="settings" aria-selected="' + (activeTab === 'settings' ? 'true' : 'false') + '">Settings</button>' +
      '<button type="button" role="tab" class="sm-util-tab' + (activeTab === 'patches' ? ' is-active' : '') + '" ' +
      'data-sm-util-tab="patches" aria-selected="' + (activeTab === 'patches' ? 'true' : 'false') + '">Patches</button>' +
      '<button type="button" role="tab" class="sm-util-tab' + (activeTab === 'synths' ? ' is-active' : '') + '" ' +
      'data-sm-util-tab="synths" aria-selected="' + (activeTab === 'synths' ? 'true' : 'false') + '">Synths &amp; MIDI</button>' +
      '<button type="button" role="tab" class="sm-util-tab' + (activeTab === 'diagnostics' ? ' is-active' : '') + '" ' +
      'data-sm-util-tab="diagnostics" aria-selected="' + (activeTab === 'diagnostics' ? 'true' : 'false') + '">Diagnostics</button>' +
      '</div>' +
      bodyHtml +
      '</section>';
  }

  function bindPatchLoadButtons(rootEl, store, notify) {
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
          if (patchId && typeof store.selectPatch === 'function') {
            store.selectPatch(patchId);
          }
          if (typeof store.setScreen === 'function') {
            store.setScreen('main');
          }
          notify();
        });
      })(loadBtns[i]);
    }

    var delBtns = rootEl.querySelectorAll('[data-sm-util-delete]');
    for (i = 0; i < delBtns.length; i++) {
      (function (btn) {
        btn.addEventListener('click', function () {
          var patchId = btn.getAttribute('data-sm-util-delete');
          if (patchId && typeof store.deletePatch === 'function') {
            store.deletePatch(patchId);
          }
          notify();
        });
      })(delBtns[i]);
    }

    var clearFiltersBtn = rootEl.querySelector('[data-sm-util-clear-filters]');
    if (clearFiltersBtn && rootEl._smClearFilters) {
      clearFiltersBtn.addEventListener('click', rootEl._smClearFilters);
    }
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

    var followBtn = containerEl.querySelector('[data-sm-follow-toggle]');
    if (followBtn) {
      followBtn.addEventListener('click', function () {
        if (typeof store.toggleFollowMode === 'function') {
          store.toggleFollowMode();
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

    containerEl._smClearFilters = function () {
      state.searchQuery = '';
      state.tagFilter = '';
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
          resultsWrap.innerHTML = renderPatchCardsHtml(ps, state.searchQuery, state.tagFilter || '', hubHits, isLive);
          resultsWrap._smClearFilters = containerEl._smClearFilters;
          bindPatchLoadButtons(resultsWrap, store, notify);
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

    bindPatchLoadButtons(containerEl, store, notify);

    var subTabBtns = containerEl.querySelectorAll('[data-sm-patch-subtab]');
    for (i = 0; i < subTabBtns.length; i++) {
      (function (btn) {
        btn.addEventListener('click', function () {
          state.patchSubTab = btn.getAttribute('data-sm-patch-subtab') === 'hw' ? 'hw' : 'software';
          state.hwPreviewResult = null;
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
            a.download = 'synthmod-backup.json';
            document.body.appendChild(a);
            a.click();
            document.body.removeChild(a);
            URL.revokeObjectURL(url);
          }
        } catch (err) {
          /* Fallback: leave in import draft box for easy copy on older Safari */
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
        if (typeof store.importBackup === 'function') {
          var res = store.importBackup(raw);
          if (res && res.ok) {
            state.importOpen = false;
            state.importDraft = '';
          }
        }
        notify();
      });
    }

    var importCancelBtn = containerEl.querySelector('[data-sm-import-cancel]');
    if (importCancelBtn) {
      importCancelBtn.addEventListener('click', function () {
        state.importOpen = false;
        notify();
      });
    }

    var hwBankSel = containerEl.querySelector('[data-sm-hw-bank]');
    if (hwBankSel) {
      hwBankSel.addEventListener('change', function () {
        state.hwBankId = hwBankSel.value;
        state.hwShowAllSlots = false;
        state.hwPreviewResult = null;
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
            store.scanHwBank(state.hwBankId, mode);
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
            store.pullHwSlot(raw.slice(0, idx), Number(raw.slice(idx + 1)), true);
          }
          notify();
        });
      })(hwPullBtns[i]);
    }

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
              var preview = store.previewHwWrite({ bank_id: bankId, slot: slotNum });
              state.hwPreviewResult = preview;
              if (preview && preview.ok && !preview.blocked && typeof store.writeHwSlot === 'function') {
                store.writeHwSlot({ bank_id: bankId, slot: slotNum, dry_run: false, allow_hw_write: true });
              }
            }
          }
          notify();
        });
      })(hwPushBtns[i]);
    }

    var hwRestoreBtn = containerEl.querySelector('[data-sm-hw-restore]');
    if (hwRestoreBtn) {
      hwRestoreBtn.addEventListener('click', function () {
        var bkId = hwRestoreBtn.getAttribute('data-sm-hw-restore');
        if (typeof store.restoreHwBackup === 'function') {
          store.restoreHwBackup(bkId || undefined);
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
        if (typeof store.setUtilityTab === 'function') {
          store.setUtilityTab('synths');
        }
        notify();
      });
    }

    var devIdInp = containerEl.querySelector('[data-sm-settings-dev-id]');
    var softThruSel = containerEl.querySelector('[data-sm-settings-soft-thru]');
    var delayInp = containerEl.querySelector('[data-sm-settings-delay]');
    var expWriteChk = containerEl.querySelector('[data-sm-settings-exp-write]');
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
          sysex_device_id: devIdInp ? Number(devIdInp.value) : Number(state.settingsDevId || 0),
          soft_thru: softThruSel ? softThruSel.value : (state.settingsSoftThru || 'auto'),
          packet_delay_ms: delayInp ? Number(delayInp.value) : Number(state.settingsDelayMs || 0),
          experimental_hw_write: expWriteChk ? Boolean(expWriteChk.checked) : Boolean(state.settingsExpWrite)
        });
        if (res && !res.ok) {
          state.settingsError = res.error || 'Invalid settings.';
        } else {
          state.settingsError = '';
          delete state.settingsDevId;
          delete state.settingsSoftThru;
          delete state.settingsDelayMs;
          delete state.settingsExpWrite;
        }
        notify();
      });
    }

    var synthBtns = containerEl.querySelectorAll('[data-sm-util-synth]');
    for (i = 0; i < synthBtns.length; i++) {
      (function (btn) {
        btn.addEventListener('click', function () {
          var id = btn.getAttribute('data-sm-util-synth');
          delete state.settingsDevId;
          delete state.settingsSoftThru;
          delete state.settingsDelayMs;
          delete state.settingsExpWrite;
          state.settingsError = '';
          state.hwBankId = '';
          state.hwPreviewResult = null;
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
      Components.bindControllerTable(containerEl, store, notify);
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
  }

  Components.renderUtilityHtml = renderUtilityHtml;
  Components.bindUtility = bindUtility;
})(window);
