/* PatchScreen StageHost & Reactive UI Store (U1 Demo + U2 Live Hub :48100)
 * Strict ES2017, zero modules, zero Node, Safari 12-safe.
 * Delegates ALL WebSocket, Bearer HTTP, 0x53 framing, #token= pairing, reconnect
 * backoff, 200 ms echo suppression, and 30-60 Hz throttling to SM.Transport.
 * Translates UI slots (0..N-1, schema-driven) <-> Hub wire indices (e.g. 18..33 on XL-7) at the boundary.
 */
(function () {
  'use strict';

  var SM = (window.PatchScreen = window.PatchScreen || {});
  var STORAGE_KEY = 'patchscreen.ui.v1';
  var MAX_UNDO = 30;
  var DEFAULT_WS_URL = 'ws://127.0.0.1:48100/v1/ws';
  var FOLLOW_DEBOUNCE_MS = 500;

  /* Stage registry (loaded before ui/stages/*.js) */
  var stageRegistry = {};
  SM.Stages = SM.Stages || {
    register: function (id, factory) {
      stageRegistry[id] = factory;
    },
    get: function (id) {
      return stageRegistry[id] || null;
    },
    list: function () {
      return Object.keys(stageRegistry);
    }
  };

  function clamp(val, min, max) {
    var n = Math.round(Number(val));
    if (isNaN(n)) n = 0;
    if (n < min) return min;
    if (n > max) return max;
    return n;
  }

  function cloneArray(arr) {
    var out = new Array(arr.length);
    for (var i = 0; i < arr.length; i++) {
      out[i] = arr[i];
    }
    return out;
  }

  function isForbiddenKey(key) {
    return key === '__proto__' || key === 'constructor' || key === 'prototype';
  }

  function cloneObj(src) {
    var out = {};
    if (!src) return out;
    var keys = Object.keys(src);
    for (var i = 0; i < keys.length; i++) {
      var k = keys[i];
      if (isForbiddenKey(k)) continue;
      out[k] = src[k];
    }
    return out;
  }

  function safeReadStorage() {
    try {
      if (typeof localStorage === 'undefined' || !localStorage) return null;
      var raw = localStorage.getItem(STORAGE_KEY);
      return raw ? JSON.parse(raw) : null;
    } catch (err) {
      return null;
    }
  }

  function safeWriteStorage(data) {
    try {
      if (typeof localStorage === 'undefined' || !localStorage) return;
      localStorage.setItem(STORAGE_KEY, JSON.stringify(data));
    } catch (err) {
      /* Ignore storage quota / privacy mode errors */
    }
  }

  var MUTATE_BLOCKED_TOKENS = {
    volume: true,
    vol: true,
    level: true,
    gain: true,
    master: true,
    output: true,
    pan: true,
    tune: true,
    coarse: true,
    transpose: true,
    pitch: true,
    semitone: true,
    channel: true,
    part: true,
    bank: true,
    program: true,
    midi: true,
    clock: true,
    tempo: true,
    attack: true,
    release: true
  };

  var MUTATE_BLOCKED_SUBSTRINGS = [
    'volume', 'level', 'gain', 'master', 'output',
    'tune', 'coarse', 'transpose', 'pitch', 'semitone',
    'channel', 'bank', 'program', 'midi', 'clock', 'tempo',
    'attack', 'release', 'amp_rel', 'vca_attack', 'vca_release'
  ];

  function matchesMutateBlocklist(text) {
    if (!text) return false;
    var norm = String(text).replace(/([a-z])([A-Z])/g, '$1_$2').toLowerCase();
    var i;
    for (i = 0; i < MUTATE_BLOCKED_SUBSTRINGS.length; i++) {
      if (norm.indexOf(MUTATE_BLOCKED_SUBSTRINGS[i]) !== -1) {
        return true;
      }
    }
    var tokens = norm.split(/[^a-z0-9]+/);
    for (i = 0; i < tokens.length; i++) {
      if (tokens[i] && MUTATE_BLOCKED_TOKENS[tokens[i]]) {
        return true;
      }
    }
    return false;
  }

  function isProtectedFromMutate(ctrl, extraLabel) {
    if (!ctrl) return true;
    if (
      matchesMutateBlocklist(ctrl.id) ||
      matchesMutateBlocklist(ctrl.key) ||
      matchesMutateBlocklist(ctrl.wireParamId) ||
      matchesMutateBlocklist(ctrl.defaultLabel) ||
      matchesMutateBlocklist(ctrl.label) ||
      matchesMutateBlocklist(extraLabel)
    ) {
      return true;
    }
    return false;
  }

  function synthSlotForId(instId) {
    if (instId === 'xl7') return 0;
    if (instId === 'p2000') return 1;
    if (instId === 'm1000') return 2;
    if (instId === 'jv1080') return 3;
    if (instId === 'blofeld') return 4;
    if (instId === 'rev2') return 5;
    if (instId === 'tx81z') return 6;
    if (instId === 'ms2000') return 7;
    if (instId === 'generic_cc') return 8;
    if (instId === 'dx7') return 9;
    if (instId === 'virus') return 10;
    if (instId === 'nord_lead_2x') return 11;
    if (instId === 'waldorf_q') return 12;
    if (instId === 'sub37') return 13;
    return 0;
  }

  function sanitizeDynamicSynthId(raw) {
    var clean = String(raw || '')
      .toLowerCase()
      .replace(/[^a-z0-9_-]+/g, '_')
      .replace(/^_+|_+$/g, '');
    return clean;
  }

  function buildPartRange(partCount) {
    var n = Math.max(1, Math.min(255, Math.floor(Number(partCount) || 1)));
    var out = new Array(n);
    for (var i = 0; i < n; i++) {
      out[i] = i + 1;
    }
    return out;
  }

  function humanizeProfileName(profileId, fallbackId) {
    var raw = String(profileId || fallbackId || 'Synth');
    var tokens = raw.split(/[._-]+/);
    var words = [];
    for (var i = 0; i < tokens.length; i++) {
      var w = tokens[i];
      if (!w) continue;
      if (w.length <= 3 && /[0-9]/.test(w)) {
        words.push(w.toUpperCase());
      } else {
        words.push(w.charAt(0).toUpperCase() + w.slice(1));
      }
    }
    return words.length ? words.join(' ') : raw;
  }

  function mapHubInstToLocalSynth(hubInstId, profileId) {
    var s = String(hubInstId || '').toLowerCase();
    var p = String(profileId || '').toLowerCase();
    /* Match canonical profile_id FIRST so single-profile Hub launches (e.g. inst_id="xl7" + profile_id="yamaha.dx7") map accurately */
    if (p) {
      if (SM.SYNTHS) {
        var skeys = Object.keys(SM.SYNTHS);
        for (var i = 0; i < skeys.length; i++) {
          var sd = SM.SYNTHS[skeys[i]];
          if (sd && sd.profileId && String(sd.profileId).toLowerCase() === p) {
            return sd.id;
          }
        }
      }
      if (p.indexOf('xl7') !== -1) return 'xl7';
      if (p.indexOf('proteus') !== -1) return 'p2000';
      if (p.indexOf('matrix') !== -1) return 'm1000';
      if (p.indexOf('jv1080') !== -1 || p.indexOf('jv_1080') !== -1) return 'jv1080';
      if (p.indexOf('blofeld') !== -1) return 'blofeld';
      if (p.indexOf('rev2') !== -1) return 'rev2';
      if (p.indexOf('tx81z') !== -1) return 'tx81z';
      if (p.indexOf('ms2000') !== -1) return 'ms2000';
      if (p.indexOf('dx7') !== -1) return 'dx7';
      if (p.indexOf('virus') !== -1) return 'virus';
      if (p.indexOf('nord_lead_2x') !== -1 || p.indexOf('nord-lead-2x') !== -1 || p.indexOf('nordlead2') !== -1) return 'nord_lead_2x';
      if (p === 'waldorf.q' || p.indexOf('waldorf_q') !== -1 || p.indexOf('waldorf.q') !== -1) return 'waldorf_q';
      if (p.indexOf('sub37') !== -1 || p.indexOf('sub_37') !== -1) return 'sub37';
      if (p.indexOf('generic.cc_synth') !== -1 || p.indexOf('generic_cc') !== -1) return 'generic_cc';
    }
    if (SM.SYNTHS && SM.SYNTHS[s]) return s;
    if (SM.SYNTHS && s) {
      var sAlt = s.replace(/-/g, '_');
      if (SM.SYNTHS[sAlt]) return sAlt;
      var skeys2 = Object.keys(SM.SYNTHS);
      for (var j = 0; j < skeys2.length; j++) {
        var sd2 = SM.SYNTHS[skeys2[j]];
        if (sd2 && sd2.profileId && String(sd2.profileId).toLowerCase() === s) {
          return sd2.id;
        }
      }
    }
    if (s.indexOf('xl7') !== -1) return 'xl7';
    if (s.indexOf('p2000') !== -1 || s.indexOf('p2k') !== -1 || s.indexOf('proteus') !== -1) return 'p2000';
    if (s.indexOf('m1000') !== -1 || s.indexOf('matrix') !== -1) return 'm1000';
    if (s.indexOf('jv1080') !== -1 || s.indexOf('jv-1080') !== -1 || s.indexOf('jv_1080') !== -1) return 'jv1080';
    if (s.indexOf('blofeld') !== -1) return 'blofeld';
    if (s.indexOf('rev2') !== -1) return 'rev2';
    if (s.indexOf('tx81z') !== -1) return 'tx81z';
    if (s.indexOf('ms2000') !== -1 || s.indexOf('ms-2000') !== -1) return 'ms2000';
    if (s.indexOf('dx7') !== -1 || s.indexOf('dx-7') !== -1) return 'dx7';
    if (s.indexOf('virus') !== -1) return 'virus';
    if (s.indexOf('nord-lead-2x') !== -1 || s.indexOf('nord_lead_2x') !== -1 || s.indexOf('nordlead') !== -1) return 'nord_lead_2x';
    if (s === 'q' || s === 'waldorf_q' || s === 'waldorf-q') return 'waldorf_q';
    if (s.indexOf('sub37') !== -1 || s.indexOf('sub-37') !== -1 || s.indexOf('sub_37') !== -1) return 'sub37';
    if (s.indexOf('generic-cc') !== -1 || s.indexOf('generic_cc') !== -1) return 'generic_cc';
    if (p) return sanitizeDynamicSynthId(s && s !== 'xl7' ? s : p);
    if (s) return sanitizeDynamicSynthId(s);
    return '';
  }

  function slotCountForDef(def, schemaParamCount) {
    var ctrlCount = (def && Array.isArray(def.controls)) ? def.controls.length : 0;
    var sCount = typeof schemaParamCount === 'number' && schemaParamCount > 0 ? Math.floor(schemaParamCount) : 0;
    return Math.max(16, ctrlCount, sCount);
  }

  function clampForRange(val, minVal, maxVal) {
    var lo = typeof minVal === 'number' && !isNaN(minVal) ? minVal : 0;
    var hi = typeof maxVal === 'number' && !isNaN(maxVal) ? maxVal : 127;
    return clamp(val, lo, hi);
  }

  var DEFAULT_MIXER_VOLUMES = [110, 96, 88, 102, 74, 80, 92, 68, 84, 76, 90, 62, 78, 86, 70, 94];
  var DEFAULT_MIXER_PANS = [64, 64, 64, 64, 64, 64, 64, 64, 64, 64, 64, 64, 64, 64, 64, 64];
  var DEFAULT_MIXER_MUTES = [false, false, false, false, false, false, false, false, false, false, false, false, false, false, false, false];

  function buildMixerArray(savedArr, targetLen, seedArr, fallbackVal) {
    var len = Math.max(16, Math.floor(Number(targetLen) || 16));
    var src = Array.isArray(savedArr) ? savedArr : [];
    var out = new Array(Math.max(len, src.length));
    for (var i = 0; i < out.length; i++) {
      if (i < src.length && src[i] !== undefined && src[i] !== null) {
        out[i] = src[i];
      } else if (seedArr && seedArr.length > 0) {
        out[i] = seedArr[i % seedArr.length];
      } else {
        out[i] = fallbackVal;
      }
    }
    return out;
  }

  function ensureMixerCapacity(st, partCount) {
    var needed = Math.max(16, Math.floor(Number(partCount) || 16));
    if (!st.mixerVolumes || st.mixerVolumes.length < needed) {
      st.mixerVolumes = buildMixerArray(st.mixerVolumes, needed, DEFAULT_MIXER_VOLUMES, 100);
    }
    if (!st.mixerPans || st.mixerPans.length < needed) {
      st.mixerPans = buildMixerArray(st.mixerPans, needed, DEFAULT_MIXER_PANS, 64);
    }
    if (!st.mixerMutes || st.mixerMutes.length < needed) {
      st.mixerMutes = buildMixerArray(st.mixerMutes, needed, DEFAULT_MIXER_MUTES, false);
    }
    /* Solo is session-only: it lives on the in-memory synth state and is never persisted. */
    if (!st.mixerSolos || st.mixerSolos.length < needed) {
      st.mixerSolos = buildMixerArray(st.mixerSolos, needed, null, false);
    }
  }

  function mixerHasSolo(st) {
    var solos = st.mixerSolos || [];
    for (var i = 0; i < solos.length; i++) {
      if (solos[i]) { return true; }
    }
    return false;
  }

  /* A part is silenced when it is muted, or when any part is soloed and it is not one of them. */
  function mixerIsSilenced(st, idx) {
    if (st.mixerMutes && st.mixerMutes[idx]) { return true; }
    return mixerHasSolo(st) && !(st.mixerSolos && st.mixerSolos[idx]);
  }

  function mixerSilencedSnapshot(st, partCount) {
    var out = new Array(partCount);
    for (var i = 0; i < partCount; i++) {
      out[i] = mixerIsSilenced(st, i);
    }
    return out;
  }

  /* ---- Schema-driven dynamic UI slot (0..N-1) <-> Hub wire index/paramId/key maps ---- */
  function buildDefaultWireMaps(def, schemaParamCount) {
    var controls = (def && def.controls) || [];
    var count = slotCountForDef(def, schemaParamCount);
    var uiSlotToWireIndex = new Array(count);
    var wireIndexToUiSlot = {};
    var uiSlotToParamId = new Array(count);
    var paramIdToUiSlot = {};
    var paramKeyToSlot = {};
    for (var i = 0; i < count; i++) {
      var ctrl = controls[i];
      var key = (ctrl && ctrl.key) ? String(ctrl.key) : String(i);
      var wIdx = (ctrl && typeof ctrl.wireIndex === 'number') ? ctrl.wireIndex : i;
      var wId = (ctrl && ctrl.wireParamId) ? String(ctrl.wireParamId) : key;
      uiSlotToWireIndex[i] = wIdx;
      if (wireIndexToUiSlot[wIdx] === undefined) {
        wireIndexToUiSlot[wIdx] = i;
      }
      uiSlotToParamId[i] = wId;
      paramIdToUiSlot[wId] = i;
      paramKeyToSlot[wId] = i;
      if (ctrl && ctrl.key) {
        if (paramIdToUiSlot[key] === undefined) {
          paramIdToUiSlot[key] = i;
        }
        if (paramKeyToSlot[key] === undefined) {
          paramKeyToSlot[key] = i;
        }
      }
    }
    return {
      schemaBound: false,
      slotCount: count,
      baseControlCount: Math.max(16, controls.length),
      uiSlotToWireIndex: uiSlotToWireIndex,
      wireIndexToUiSlot: wireIndexToUiSlot,
      uiSlotToParamId: uiSlotToParamId,
      paramIdToUiSlot: paramIdToUiSlot,
      paramKeyToSlot: paramKeyToSlot
    };
  }

  var EMPTY_STORAGE = {
    tier: 'none',
    verification: 'draft',
    preserve_unknown_bytes: true,
    supports_fast_name_scan: false,
    requires_memory_protect_off: false,
    name_max_len: 16,
    banks: []
  };

  var DEMO_SLOT_NAMES = [
    'Warm Horizon', 'Sub Foundation', 'Glass Keys', 'Analog Brass',
    'Hollow Fifth', 'Velvet Pad', 'Crisp Pluck', 'Deep Pulse',
    'Airy Choir', 'Soft Bell', 'Studio Lead', 'Silk Strings',
    'Muted Clav', 'Amber Drone', 'Clean Bass', 'Echo Rhodes'
  ];

  var DEMO_CATEGORIES = ['Pad', 'Bass', 'Lead', 'Keys', 'Analog', 'Warm'];

  function cloneStorageSummary(src) {
    if (!src || typeof src !== 'object') {
      return cloneObj(EMPTY_STORAGE);
    }
    var banksOut = [];
    if (Array.isArray(src.banks)) {
      for (var i = 0; i < src.banks.length; i++) {
        var b = src.banks[i];
        if (!b || !b.id) continue;
        var resCopy = [];
        if (Array.isArray(b.reserved_slots)) {
          for (var r = 0; r < b.reserved_slots.length; r++) {
            var rng = b.reserved_slots[r];
            if (Array.isArray(rng) && rng.length >= 2) {
              resCopy.push([Number(rng[0]), Number(rng[1])]);
            }
          }
        }
        banksOut.push({
          id: String(b.id),
          label: String(b.label || b.id),
          writable: Boolean(b.writable),
          medium: String(b.medium || (b.writable ? 'ram' : 'rom')),
          slot_start: typeof b.slot_start === 'number' ? b.slot_start : 0,
          slot_end: typeof b.slot_end === 'number' ? b.slot_end : 127,
          reserved_slots: resCopy
        });
      }
    }
    return {
      tier: String(src.tier || 'none'),
      verification: String(src.verification || 'draft'),
      preserve_unknown_bytes: src.preserve_unknown_bytes !== false,
      supports_fast_name_scan: Boolean(src.supports_fast_name_scan),
      requires_memory_protect_off: Boolean(src.requires_memory_protect_off),
      name_max_len: typeof src.name_max_len === 'number' && src.name_max_len > 0 ? src.name_max_len : 16,
      banks: banksOut
    };
  }

  function findBank(storage, bankId) {
    if (!storage || !Array.isArray(storage.banks)) return null;
    for (var i = 0; i < storage.banks.length; i++) {
      if (storage.banks[i].id === bankId) return storage.banks[i];
    }
    return null;
  }

  function isSlotReservedInBank(bank, slot) {
    if (!bank || !Array.isArray(bank.reserved_slots)) return false;
    for (var i = 0; i < bank.reserved_slots.length; i++) {
      var rng = bank.reserved_slots[i];
      if (Array.isArray(rng) && rng.length >= 2) {
        if (slot >= rng[0] && slot <= rng[1]) return true;
      }
    }
    return false;
  }

  function isSlotWritableInBank(bank, slot) {
    if (!bank || !bank.writable) return false;
    if (typeof slot !== 'number' || isNaN(slot)) return false;
    if (slot < bank.slot_start || slot > bank.slot_end) return false;
    if (isSlotReservedInBank(bank, slot)) return false;
    return true;
  }

  function pad3(n) {
    var v = Math.floor(Number(n));
    if (isNaN(v) || v < 0) return '000';
    if (v < 10) return '00' + v;
    if (v < 100) return '0' + v;
    return String(v);
  }

  function pad2Or3(n) {
    return n < 10 ? '0' + n : String(n);
  }

  function buildDemoValues(seedIndex, def) {
    var basePatch = (def && def.patches && def.patches[seedIndex % def.patches.length]) || null;
    var count = slotCountForDef(def, 0);
    var controls = (def && def.controls) || [];
    var vals = [];
    for (var i = 0; i < count; i++) {
      var ctrl = controls[i];
      var minVal = (ctrl && typeof ctrl.min === 'number') ? ctrl.min : 0;
      var maxVal = (ctrl && typeof ctrl.max === 'number') ? ctrl.max : 127;
      var fallback = (ctrl && typeof ctrl.defaultValue === 'number') ? ctrl.defaultValue : 64;
      var base = basePatch && basePatch.values && basePatch.values[i] != null ? basePatch.values[i] : fallback;
      var jitter = maxVal - minVal > 8 ? (((seedIndex * 13 + i * 7) % 19) - 9) : 0;
      vals.push(clampForRange(base + jitter, minVal, maxVal));
    }
    return vals;
  }

  function buildSlotsForBank(bank, bIdx, def, nameMaxLen, blankNames) {
    var list = [];
    var maxLen = typeof nameMaxLen === 'number' && nameMaxLen > 0 ? nameMaxLen : 16;
    for (var slot = bank.slot_start; slot <= bank.slot_end; slot++) {
      var reserved = isSlotReservedInBank(bank, slot);
      var writable = Boolean(bank.writable && !reserved);
      var seedIdx = bIdx * 17 + slot;
      var patchSeed = (!blankNames && bIdx === 0 && def && def.patches && slot < def.patches.length) ? def.patches[slot] : null;
      var rawName;
      var vals;
      var cat;
      if (reserved) {
        rawName = 'Scratch #' + pad3(slot);
        vals = buildDemoValues(seedIdx, def);
        cat = 'Reserved';
      } else if (blankNames) {
        rawName = '';
        vals = buildDemoValues(seedIdx, def);
        cat = '';
      } else if (patchSeed) {
        rawName = patchSeed.name;
        vals = cloneArray(patchSeed.values);
        cat = (patchSeed.tags && patchSeed.tags[0]) || 'User';
      } else {
        rawName = DEMO_SLOT_NAMES[seedIdx % DEMO_SLOT_NAMES.length] + ' ' + pad2Or3(slot);
        vals = buildDemoValues(seedIdx, def);
        cat = DEMO_CATEGORIES[seedIdx % DEMO_CATEGORIES.length];
      }
      if (rawName.length > maxLen) {
        rawName = rawName.slice(0, maxLen);
      }
      list.push({
        bank_id: bank.id,
        bank_label: bank.label,
        slot: slot,
        name: rawName,
        category: cat,
        writable: writable,
        reserved: reserved,
        medium: bank.medium,
        values: vals,
        labels: patchSeed ? cloneObj(patchSeed.labels) : {},
        scanned: blankNames ? false : (slot < 16 || reserved)
      });
    }
    return list;
  }

  function createDemoHwMemory(def) {
    var storage = cloneStorageSummary(def && def.storage);
    var slotsByBank = {};
    for (var bIdx = 0; bIdx < storage.banks.length; bIdx++) {
      var bank = storage.banks[bIdx];
      slotsByBank[bank.id] = buildSlotsForBank(bank, bIdx, def, storage.name_max_len, false);
    }
    return {
      slotsByBank: slotsByBank,
      hubSlotsByBank: {},
      hubHydratedBanks: {},
      lastScan: null
    };
  }

  function ensureHwMemoryBanksForStorage(st, def, storage, isLiveHub) {
    if (!st || !st.hwMemory || !storage || !Array.isArray(storage.banks)) return;
    if (!st.hwMemory.slotsByBank) st.hwMemory.slotsByBank = {};
    if (!st.hwMemory.hubSlotsByBank) st.hwMemory.hubSlotsByBank = {};
    for (var bIdx = 0; bIdx < storage.banks.length; bIdx++) {
      var bank = storage.banks[bIdx];
      if (!bank || !bank.id) continue;
      if (!st.hwMemory.slotsByBank[bank.id]) {
        st.hwMemory.slotsByBank[bank.id] = buildSlotsForBank(bank, bIdx, def, storage.name_max_len, false);
      }
      if (isLiveHub && !st.hwMemory.hubSlotsByBank[bank.id]) {
        st.hwMemory.hubSlotsByBank[bank.id] = buildSlotsForBank(bank, bIdx, def, storage.name_max_len, true);
      }
    }
  }

  function normalizeThemeId(raw) {
    var id = String(raw || '').toLowerCase();
    if (id === 'hardware' || id === 'metal' || id === 'vector') return id;
    if (id === 'braun') return 'metal';
    if (id === 'fluid' || id === 'swiss' || id === 'console') return 'hardware';
    return 'hardware';
  }

  function buildControllerControls(prefix, labelPrefix, count, ccBase, kind) {
    var list = [];
    for (var i = 1; i <= count; i++) {
      var num = i < 10 ? ('0' + i) : String(i);
      list.push({
        id: prefix + num,
        label: labelPrefix + ' ' + i,
        kind: kind || 'encoder',
        cc: ccBase + (i - 1),
        channel: 1
      });
    }
    return list;
  }

  function buildBeatstepControls() {
    var beatstepCcs = [10, 74, 71, 76, 77, 93, 73, 75, 114, 18, 19, 16, 17, 91, 79, 72];
    var list = [];
    for (var i = 1; i <= 16; i++) {
      var num = i < 10 ? ('0' + i) : String(i);
      list.push({
        id: 'enc_' + num,
        label: 'Encoder ' + i,
        kind: 'encoder',
        cc: beatstepCcs[i - 1],
        channel: 1
      });
    }
    list.push({
      id: 'enc_master',
      label: 'Large Encoder',
      kind: 'encoder',
      cc: 7,
      channel: 1
    });
    return list;
  }

  function buildLcxlControls() {
    var list = [];
    var i;
    var num;
    for (i = 1; i <= 8; i++) {
      num = '0' + i;
      list.push({ id: 'send_a_' + num, label: 'Send A ' + i, kind: 'knob', cc: 12 + i, channel: 9 });
    }
    for (i = 1; i <= 8; i++) {
      num = '0' + i;
      list.push({ id: 'send_b_' + num, label: 'Send B ' + i, kind: 'knob', cc: 28 + i, channel: 9 });
    }
    for (i = 1; i <= 8; i++) {
      num = '0' + i;
      list.push({ id: 'pan_' + num, label: 'Pan/Dev ' + i, kind: 'knob', cc: 48 + i, channel: 9 });
    }
    for (i = 1; i <= 8; i++) {
      num = '0' + i;
      list.push({ id: 'fader_' + num, label: 'Fader ' + i, kind: 'fader', cc: 76 + i, channel: 9 });
    }
    return list;
  }

  var CONTROLLER_TEMPLATES = {
    twister: {
      key: 'twister',
      controller_id: 'djtechtools.midi_fighter_twister',
      slug: 'twister',
      name: 'Midi Fighter Twister',
      manufacturer: 'DJ TechTools',
      controls: buildControllerControls('enc_', 'Encoder', 16, 0, 'encoder')
    },
    beatstep: {
      key: 'beatstep',
      controller_id: 'arturia.beatstep',
      slug: 'beatstep',
      name: 'Arturia BeatStep',
      manufacturer: 'Arturia',
      controls: buildBeatstepControls()
    },
    launch_control_xl: {
      key: 'launch_control_xl',
      controller_id: 'novation.launch_control_xl',
      slug: 'launch_control_xl',
      name: 'Novation Launch Control XL',
      manufacturer: 'Novation',
      controls: buildLcxlControls()
    }
  };

  var CONTROLLER_PAGES = ['A', 'B', 'C', 'D'];
  var CONTROLLER_PAGE_LABELS = {
    A: 'Page A · Primary Tone',
    B: 'Page B · Modulation & Env',
    C: 'Page C · Space & FX',
    D: 'Page D · Performance & Mix'
  };

  var DEFAULT_OVERLAYS_BY_SYNTH = {
    xl7: [
      { id: 'emu.rom.composer', name: 'E-MU Composer SIMM ROM (ID 4 · 32 MB)', kind: 'rom_expansion' }
    ],
    p2000: [
      { id: 'emu.rom.composer', name: 'E-MU Composer SIMM ROM (ID 4 · 32 MB)', kind: 'rom_expansion' }
    ],
    jv1080: [
      { id: 'roland.sr_jv80.vintage', name: 'Roland SR-JV80-04 Vintage Synth Expansion Board', kind: 'synth_board' }
    ],
    m1000: [
      { id: 'oberheim.matrix1000.v120', name: 'Oberheim Matrix-1000 Firmware v1.20', kind: 'firmware_upgrade' }
    ]
  };

  function normalizeRecallTier(raw) {
    var s = String(raw || '').toLowerCase();
    if (s === 'tier2b' || s === 'tier2b_scratch_slots') return 'tier2b';
    if (s === 'tier2a' || s === 'tier2a_edit_buffer') return 'tier2a';
    return 'tier1';
  }

  function isValidBridgeTier(raw) {
    var s = String(raw || '').toLowerCase();
    return (
      s === 'tier1' || s === 'tier2a' || s === 'tier2b' ||
      s === 'tier1_multi_macro' || s === 'tier2a_edit_buffer' || s === 'tier2b_scratch_slots'
    );
  }

  function defaultMacroParamsForDef(def) {
    var out = [];
    var seen = {};
    var ctrls = (def && Array.isArray(def.controls)) ? def.controls : [];
    for (var i = 0; i < ctrls.length && out.length < 16; i++) {
      var c = ctrls[i];
      if (!c) continue;
      var pid = String(c.wireParamId || c.key || '');
      if (pid && !seen[pid]) {
        seen[pid] = true;
        out.push(pid);
      }
    }
    return out;
  }

  function buildDefaultBridgeConfig(sid, def, saved) {
    var src = (saved && typeof saved === 'object') ? saved : {};
    var macros = [];
    if (Array.isArray(src.macro_params) && src.macro_params.length > 0) {
      for (var i = 0; i < src.macro_params.length; i++) {
        var mp = String(src.macro_params[i] || '').trim();
        if (mp) macros.push(mp);
      }
    }
    if (!macros.length) {
      macros = defaultMacroParamsForDef(def);
    }
    var rawUrl = typeof src.hub_url === 'string' ? src.hub_url.trim() : '';
    var hubUrl = (rawUrl.indexOf('ws://') === 0 || rawUrl.indexOf('wss://') === 0) ? rawUrl : DEFAULT_WS_URL;
    return {
      inst_id: sid,
      recall_tier: normalizeRecallTier(src.recall_tier),
      allow_flash_writes: Boolean(src.allow_flash_writes),
      hub_url: hubUrl,
      macro_params: macros
    };
  }

  function buildDefaultOverlaysState(sid, saved) {
    var defaults = DEFAULT_OVERLAYS_BY_SYNTH[sid] || [];
    var avail = [];
    var seenAvail = {};
    var i;
    var item;
    if (saved && Array.isArray(saved.available_overlays) && saved.available_overlays.length > 0) {
      for (i = 0; i < saved.available_overlays.length; i++) {
        item = saved.available_overlays[i];
        if (item && item.id && !seenAvail[item.id]) {
          seenAvail[item.id] = true;
          avail.push({
            id: String(item.id),
            name: String(item.name || item.id),
            kind: String(item.kind || 'expansion')
          });
        }
      }
    }
    for (i = 0; i < defaults.length; i++) {
      item = defaults[i];
      if (item && item.id && !seenAvail[item.id]) {
        seenAvail[item.id] = true;
        avail.push({
          id: String(item.id),
          name: String(item.name),
          kind: String(item.kind)
        });
      }
    }
    var enabled = [];
    var seenEn = {};
    var rawEnabled = (saved && Array.isArray(saved.enabled_overlays))
      ? saved.enabled_overlays
      : (Array.isArray(saved) ? saved : []);
    for (i = 0; i < rawEnabled.length; i++) {
      var eid = String(rawEnabled[i] || '').trim();
      if (eid && !seenEn[eid]) {
        seenEn[eid] = true;
        enabled.push(eid);
      }
    }
    return {
      enabled_overlays: enabled,
      available_overlays: avail
    };
  }

  function normalizePartTarget(raw, maxParts) {
    if (raw === undefined || raw === null || raw === '' || raw === 'active') return 'active';
    if (raw === 'global' || raw === 0 || raw === '0') return 'global';
    var pn = Number(raw);
    var limit = (typeof maxParts === 'number' && maxParts >= 1) ? Math.floor(maxParts) : 255;
    if (!isNaN(pn) && pn >= 1 && pn <= limit) {
      return Math.floor(pn);
    }
    return 'active';
  }

  function normalizeTakeoverMode(raw) {
    var s = String(raw || '').toLowerCase();
    if (s === 'scaled' || s === 'jump' || s === 'pickup') return s;
    return 'pickup';
  }

  function normalizeControllerPage(raw) {
    var s = String(raw || 'A').toUpperCase();
    if (s === 'A' || s === 'B' || s === 'C' || s === 'D') return s;
    if (s === 'PAGE_A') return 'A';
    if (s === 'PAGE_B') return 'B';
    if (s === 'PAGE_C') return 'C';
    if (s === 'PAGE_D') return 'D';
    return 'A';
  }

  function matchControllerTemplateKey(raw) {
    var s = String(raw || '').toLowerCase();
    if (s === 'beatstep' || s.indexOf('beatstep') !== -1) return 'beatstep';
    if (s === 'launch_control_xl' || s === 'lcxl' || s.indexOf('launch_control') !== -1 || s.indexOf('launch control') !== -1) {
      return 'launch_control_xl';
    }
    return 'twister';
  }

  function sanitizeCleanRoomString(val) {
    var s = String(val == null ? '' : val);
    s = s.replace(/<script/gi, '')
      .replace(/<svg/gi, '')
      .replace(/onerror\s*=/gi, '')
      .replace(/javascript:/gi, '')
      .replace(/https?:\/\/\S+/gi, '')
      .replace(/data:image\/\S+/gi, '');
    return s.replace(/[\r\n\t]+/g, ' ').trim();
  }

  function sanitizeIdToken(val, fallback) {
    var clean = sanitizeCleanRoomString(val).toLowerCase().replace(/[^a-z0-9._-]+/g, '_').replace(/^_+|_+$/g, '');
    return clean || fallback || 'custom';
  }

  function buildDefaultControllerMapState(sid, def, saved) {
    var src = (saved && typeof saved === 'object') ? saved : {};
    var tKey = matchControllerTemplateKey(src.templateKey || src.controllerId || 'twister');
    var tmpl = CONTROLLER_TEMPLATES[tKey] || CONTROLLER_TEMPLATES.twister;
    var pages = { A: [], B: [], C: [], D: [] };
    if (src.pages && typeof src.pages === 'object') {
      for (var p = 0; p < CONTROLLER_PAGES.length; p++) {
        var pid = CONTROLLER_PAGES[p];
        var rawList = src.pages[pid];
        if (Array.isArray(rawList)) {
          for (var i = 0; i < rawList.length; i++) {
            var b = rawList[i];
            if (!b || !b.control || !b.param) continue;
            var entry = {
              control: sanitizeIdToken(b.control, 'enc_01'),
              param: sanitizeIdToken(b.param, 'param'),
              part_target: normalizePartTarget(b.part_target, 255)
            };
            if (b.takeover) {
              entry.takeover = normalizeTakeoverMode(b.takeover);
            }
            pages[pid].push(entry);
          }
        }
      }
    }
    return {
      templateKey: tKey,
      controllerId: src.controllerId ? sanitizeIdToken(src.controllerId, tmpl.controller_id) : tmpl.controller_id,
      activePage: normalizeControllerPage(src.activePage),
      defaultTakeover: normalizeTakeoverMode(src.defaultTakeover),
      pages: pages
    };
  }

  function yamlQuoteScalar(val) {
    if (typeof val === 'number' && !isNaN(val)) {
      return String(Math.floor(val));
    }
    if (typeof val === 'boolean') {
      return val ? 'true' : 'false';
    }
    var s = sanitizeCleanRoomString(val);
    if (/^[a-zA-Z0-9._-]+$/.test(s) && s !== 'true' && s !== 'false' && s !== 'null' && !/^\d+$/.test(s)) {
      return s;
    }
    return '"' + s.replace(/\\/g, '\\\\').replace(/"/g, '\\"') + '"';
  }

  function defaultSynthSettings(sid, def, themeId, layoutId, complexity) {
    return {
      inst_id: sid,
      display_name: def.name || sid,
      midi_in_port: '',
      midi_out_port: '',
      sysex_device_id: 0,
      packet_delay_ms: 0,
      soft_thru: 'auto',
      tier2b_enabled: false,
      experimental_hw_write: false,
      default_view_id: layoutId || 'custom_grid',
      theme_id: normalizeThemeId(themeId),
      layout_id: layoutId || 'custom_grid',
      complexity: complexity === 'deep' ? 'deep' : 'simple',
      midi_learn_bindings: {},
      custom_labels: {},
      checklist_ack: false,
      updated_at: ''
    };
  }

  function paramsMapToValues(paramsObj, def, fallback, st) {
    var wmCount = (st && st.wireMaps && st.wireMaps.uiSlotToParamId) ? st.wireMaps.uiSlotToParamId.length : 0;
    var count = slotCountForDef(def, wmCount);
    var controls = (def && def.controls) || [];
    var out = fallback ? cloneArray(fallback) : [];
    while (out.length < count) {
      var idx = out.length;
      var fc = controls[idx];
      var spDef = (st && st.schemaParamsBySlot && st.schemaParamsBySlot[idx]) ? st.schemaParamsBySlot[idx] : null;
      var dVal = (fc && typeof fc.defaultValue === 'number')
        ? fc.defaultValue
        : ((spDef && typeof spDef.defaultValue === 'number') ? spDef.defaultValue : 64);
      out.push(dVal);
    }
    if (!paramsObj || typeof paramsObj !== 'object') return out;
    for (var i = 0; i < count; i++) {
      var ctrl = controls[i];
      var sp = (st && st.schemaParamsBySlot && st.schemaParamsBySlot[i]) ? st.schemaParamsBySlot[i] : null;
      var minVal = (sp && typeof sp.min === 'number') ? sp.min : ((ctrl && typeof ctrl.min === 'number') ? ctrl.min : 0);
      var maxVal = (sp && typeof sp.max === 'number') ? sp.max : ((ctrl && typeof ctrl.max === 'number') ? ctrl.max : 127);
      var wmPid = (st && st.wireMaps && st.wireMaps.uiSlotToParamId && st.wireMaps.uiSlotToParamId[i]) ? st.wireMaps.uiSlotToParamId[i] : '';
      if (wmPid && paramsObj[wmPid] != null) {
        out[i] = clampForRange(paramsObj[wmPid], minVal, maxVal);
      } else if (ctrl && ctrl.wireParamId && paramsObj[ctrl.wireParamId] != null) {
        out[i] = clampForRange(paramsObj[ctrl.wireParamId], minVal, maxVal);
      } else if (ctrl && ctrl.key && paramsObj[ctrl.key] != null) {
        out[i] = clampForRange(paramsObj[ctrl.key], minVal, maxVal);
      } else if (sp && sp.id && paramsObj[sp.id] != null) {
        out[i] = clampForRange(paramsObj[sp.id], minVal, maxVal);
      } else if (paramsObj[String(i)] != null) {
        out[i] = clampForRange(paramsObj[String(i)], minVal, maxVal);
      }
    }
    return out;
  }

  function valuesToParamsMap(values, def, st) {
    var map = {};
    var controls = (def && def.controls) || [];
    var wmIds = (st && st.wireMaps && Array.isArray(st.wireMaps.uiSlotToParamId)) ? st.wireMaps.uiSlotToParamId : null;
    var vals = Array.isArray(values) ? values : [];
    var total = Math.max(controls.length, wmIds ? wmIds.length : 0, vals.length);
    for (var i = 0; i < total; i++) {
      var ctrl = controls[i];
      var sp = (st && st.schemaParamsBySlot && st.schemaParamsBySlot[i]) ? st.schemaParamsBySlot[i] : null;
      var canonicalId = (wmIds && wmIds[i])
        ? String(wmIds[i])
        : ((ctrl && (ctrl.wireParamId || ctrl.key)) || (sp && sp.id) || '');
      if (!canonicalId) continue;
      if (vals[i] !== undefined && vals[i] !== null) {
        map[canonicalId] = vals[i];
      } else if (i < controls.length) {
        map[canonicalId] = (ctrl && typeof ctrl.defaultValue === 'number') ? ctrl.defaultValue : 0;
      }
    }
    return map;
  }

  function fillInt32(arr, val) {
    for (var i = 0; i < arr.length; i++) {
      arr[i] = val;
    }
  }

  function fillUint8(arr, val) {
    for (var i = 0; i < arr.length; i++) {
      arr[i] = val;
    }
  }

  SM.createStore = function createStore() {
    var T = SM.Transport || {};
    var persisted = safeReadStorage() || {};
    var synthIds = [];
    var preferredOrder = ['xl7', 'p2000', 'm1000'];
    var seenSynth = {};
    var poIdx;
    for (poIdx = 0; poIdx < preferredOrder.length; poIdx++) {
      if (SM.SYNTHS[preferredOrder[poIdx]]) {
        synthIds.push(preferredOrder[poIdx]);
        seenSynth[preferredOrder[poIdx]] = true;
      }
    }
    var allSynthKeys = Object.keys(SM.SYNTHS);
    for (poIdx = 0; poIdx < allSynthKeys.length; poIdx++) {
      if (!seenSynth[allSynthKeys[poIdx]]) {
        synthIds.push(allSynthKeys[poIdx]);
      }
    }

    var themeId = normalizeThemeId(persisted.themeId);
    var validTheme = false;
    for (var t = 0; t < SM.THEMES.length; t++) {
      if (SM.THEMES[t].id === themeId) validTheme = true;
    }
    if (!validTheme) themeId = 'hardware';

    var layoutId = persisted.layoutId || 'custom_grid';
    var complexity = persisted.complexity === 'deep' ? 'deep' : 'simple';

    var openDevices = [];
    var rawOpen = Array.isArray(persisted.openDevices) ? persisted.openDevices : ['xl7', 'p2000'];
    var openSeen = {};
    for (var od = 0; od < rawOpen.length; od++) {
      var odId = String(rawOpen[od] || '');
      if (odId && SM.SYNTHS[odId] && !openSeen[odId]) {
        openSeen[odId] = true;
        openDevices.push(odId);
      }
    }
    if (!openDevices.length && synthIds.length) {
      openDevices.push(synthIds[0]);
    }
    var broadcastEnabled = persisted.broadcastEnabled !== false;

    /* Build per-synth mutable state + seeded slot<->wire maps */
    var synthStates = {};
    function initSynthState(sid, def) {
      var savedCustomPatches = (persisted.customPatches && persisted.customPatches[sid]) || [];
      var basePatches = (def && Array.isArray(def.patches) && def.patches.length > 0)
        ? def.patches
        : [{ id: sid + '-init', name: 'Init Patch', bank: 'Init', tags: ['Init'], values: [], labels: {} }];
      var allPatches = cloneArray(basePatches);
      for (var cp = 0; cp < savedCustomPatches.length; cp++) {
        allPatches.push(savedCustomPatches[cp]);
      }
      var firstPatch = allPatches[0];
      var persistedLabels = (persisted.labels && persisted.labels[sid]) || {};
      var initLabels = cloneObj(firstPatch.labels);
      var plKeys = Object.keys(persistedLabels);
      for (var pk = 0; pk < plKeys.length; pk++) {
        initLabels[plKeys[pk]] = persistedLabels[plKeys[pk]];
      }
      var initValues = cloneArray(firstPatch.values || []);
      var defSlotCount = slotCountForDef(def, 0);
      while (initValues.length < defSlotCount) {
        var fillCtrl = def.controls && def.controls[initValues.length];
        initValues.push((fillCtrl && typeof fillCtrl.defaultValue === 'number') ? fillCtrl.defaultValue : 64);
      }
      var initSavedValues = cloneArray(firstPatch.values || []);
      while (initSavedValues.length < defSlotCount) {
        var fillSaved = def.controls && def.controls[initSavedValues.length];
        initSavedValues.push((fillSaved && typeof fillSaved.defaultValue === 'number') ? fillSaved.defaultValue : 64);
      }
      var initBindings = cloneObj((persisted.bindings && persisted.bindings[sid]) || {});
      var savedSettings = (persisted.settings && persisted.settings[sid]) || {};
      var mergedSettings = defaultSynthSettings(sid, def, themeId, layoutId, complexity);
      var skKeys = Object.keys(savedSettings);
      for (var sk = 0; sk < skKeys.length; sk++) {
        if (isForbiddenKey(skKeys[sk])) continue;
        mergedSettings[skKeys[sk]] = savedSettings[skKeys[sk]];
      }
      mergedSettings.inst_id = sid;
      if (typeof mergedSettings.sysex_device_id !== 'number' || mergedSettings.sysex_device_id < 0 || mergedSettings.sysex_device_id > 126) {
        mergedSettings.sysex_device_id = 0;
      }
      if (mergedSettings.soft_thru !== 'auto' && mergedSettings.soft_thru !== 'on' && mergedSettings.soft_thru !== 'off') {
        mergedSettings.soft_thru = 'auto';
      }
      mergedSettings.packet_delay_ms = clamp(mergedSettings.packet_delay_ms || 0, 0, 2000);
      mergedSettings.experimental_hw_write = Boolean(mergedSettings.experimental_hw_write);
      mergedSettings.tier2b_enabled = Boolean(mergedSettings.tier2b_enabled);
      mergedSettings.checklist_ack = Boolean(mergedSettings.checklist_ack);
      mergedSettings.midi_learn_bindings = cloneObj(initBindings);
      mergedSettings.custom_labels = cloneObj(initLabels);

      var savedBackups = (persisted.hwBackups && Array.isArray(persisted.hwBackups[sid]))
        ? cloneArray(persisted.hwBackups[sid])
        : [];

      var defPartCount = Math.max(1, (def && Array.isArray(def.parts) && def.parts.length) ? def.parts.length : (def && def.multitimbral === false ? 1 : 16));
      var savedMix = buildMixerArray(persisted.mixerVolumes && persisted.mixerVolumes[sid], defPartCount, DEFAULT_MIXER_VOLUMES, 100);
      var savedPans = buildMixerArray(persisted.mixerPans && persisted.mixerPans[sid], defPartCount, DEFAULT_MIXER_PANS, 64);
      var savedMutes = buildMixerArray(persisted.mixerMutes && persisted.mixerMutes[sid], defPartCount, DEFAULT_MIXER_MUTES, false);
      var savedMixPatches = (persisted.mixerPatches && persisted.mixerPatches[sid] && typeof persisted.mixerPatches[sid] === 'object')
        ? cloneObj(persisted.mixerPatches[sid])
        : {};
      var savedBridgeCfg = buildDefaultBridgeConfig(sid, def, persisted.bridgeConfigs && persisted.bridgeConfigs[sid]);
      var savedOverlays = buildDefaultOverlaysState(sid, persisted.overlays && persisted.overlays[sid]);
      var savedCtrlMap = buildDefaultControllerMapState(sid, def, persisted.controllerMaps && persisted.controllerMaps[sid]);

      synthStates[sid] = {
        patches: allPatches,
        customPatches: cloneArray(savedCustomPatches),
        patchId: firstPatch.id,
        savedValues: initSavedValues,
        savedLabels: cloneObj(initLabels),
        activeAB: 'A',
        buffers: {
          A: { values: cloneArray(initValues), labels: cloneObj(initLabels) },
          B: { values: cloneArray(initValues), labels: cloneObj(initLabels) }
        },
        dirty: false,
        undoStack: [],
        redoStack: [],
        bindings: initBindings,
        settings: mergedSettings,
        bridgeConfig: savedBridgeCfg,
        overlays: savedOverlays,
        controllerMap: savedCtrlMap,
        hwMemory: createDemoHwMemory(def),
        hwBackups: savedBackups,
        hubStorage: null,
        hasHubPanels: false,
        vaultInfo: { stats: null, entries: [], loaded: false },
        wireMaps: buildDefaultWireMaps(def),
        schemaParamsBySlot: {},
        schemaParamsByKey: {},
        schemaParamList: [],
        extraSchemaControls: [],
        schemaPartCount: defPartCount,
        activePart: (def.parts && def.parts[0]) ? def.parts[0] : 1,
        activeLayer: (def.layers && def.layers.length) ? def.layers[0] : 'L1',
        mixerVolumes: savedMix,
        mixerPans: savedPans,
        mixerMutes: savedMutes,
        mixerPatches: savedMixPatches,
        lastMidiPing: null,
        syncStatus: def.oneWay ? 'Ready (send-only)' : 'Synced'
      };
      return synthStates[sid];
    }

    for (var sIdx = 0; sIdx < synthIds.length; sIdx++) {
      var sid = synthIds[sIdx];
      initSynthState(sid, SM.SYNTHS[sid]);
    }

    var listeners = [];
    var backupSeq = 1;
    var screen = 'main';
    var utilityTab = 'setup';
    var patchDrawerOpen = false;
    var patchDrawerSubTab = 'library';
    var learnMode = false;
    var learnTargetIndex = -1;
    var learnTargetParamId = '';
    var lastControllerActivity = null;
    var lastMixerEmit = null;
    var MIXER_THROTTLE_MS = 25;
    var mixerThrottleTimers = {};
    var mixerThrottleLastSent = {};
    var mixerThrottlePending = {};
    var broadcastLog = [];
    var lastBroadcast = null;
    var toast = null;
    var toastTimer = null;
    var auditionOpen = false;
    var auditionHold = false;
    var auditionActivePad = '';
    var auditionHeldNotes = [];
    var lastAuditionPayload = null;
    var auditionGateTimer = null;

    function clearAuditionGateTimer() {
      if (auditionGateTimer && typeof clearTimeout === 'function') {
        clearTimeout(auditionGateTimer);
      }
      auditionGateTimer = null;
    }

    var encode0x53 = T.encodeFrame0x53;
    var decode0x53 = T.decodeFrame0x53;

    var routeInfo = (typeof T.getScreenPathInfo === 'function')
      ? T.getScreenPathInfo()
      : { isScreenRoute: false, isFollowRoute: false, instId: '' };
    var initialToken = (typeof T.extractFragmentToken === 'function')
      ? T.extractFragmentToken()
      : '';
    var followHwTouch = Boolean(routeInfo.isFollowRoute);
    var hubInstId = routeInfo.instId || '';
    var lastFollowSwitchMs = 0;

    var uiBundleHash = '';
    var bundleUpdateAvailable = false;
    var schemaHash = '';
    var rev = 0;
    var transportPlaying = false;
    var softThru = '';
    var hubInstruments = [];
    var activePresets = {};
    var hubPresetResults = null;
    var recallProgress = null;
    var hasHydratedFromHub = false;
    var midiPorts = {
      inputs: [],
      outputs: [],
      active_in: null,
      active_out: null,
      virtual_port: '',
      mock_mode: true,
      loaded: false
    };
    var GHOST_NONE = -32768;
    var pairingInfo = null;
    var paramMetaBySynth = {}; /* synthId -> { wireIndex -> { min, max, signed, value_type, id } } */
    var activeUiGestures = {}; /* "part:uiSlot" -> true */
    var panelSpecs = {}; /* synthId/profileId -> runtime registered panelSpec */
    var hubPanelsBySynth = {}; /* synthId -> PanelSpec[] from Hub GET /panels */
    var userPanelsBySynth = (persisted.userPanels && typeof persisted.userPanels === 'object') ? persisted.userPanels : {};
    var activePanelIdsBySynth = (persisted.activePanelIds && typeof persisted.activePanelIds === 'object') ? cloneObj(persisted.activePanelIds) : {};

    function seedDefaultParamMetaForSynth(sid) {
      var def = SM.SYNTHS && SM.SYNTHS[sid];
      if (!paramMetaBySynth[sid]) paramMetaBySynth[sid] = {};
      if (!def || !Array.isArray(def.controls)) return paramMetaBySynth[sid];
      for (var i = 0; i < def.controls.length; i++) {
        var c = def.controls[i];
        if (!c) continue;
        var wIdx = typeof c.wireIndex === 'number' ? c.wireIndex : c.index;
        var cMin = typeof c.min === 'number' ? c.min : 0;
        var cMax = typeof c.max === 'number' ? c.max : 127;
        if (!paramMetaBySynth[sid][wIdx]) {
          paramMetaBySynth[sid][wIdx] = {
            min: cMin,
            max: cMax,
            signed: Boolean(cMin < 0),
            value_type: c.valueType || 'int',
            id: c.wireParamId || c.key || String(wIdx),
            label: c.defaultLabel || c.key || '',
            defaultValue: typeof c.defaultValue === 'number' ? c.defaultValue : clamp(64, cMin, cMax),
            enum_values: Array.isArray(c.enumValues) ? cloneArray(c.enumValues) : null,
            unit: c.unit ? String(c.unit) : '',
            fast_path_cc: typeof c.cc === 'number' ? c.cc : null,
            wireIndex: wIdx
          };
        }
      }
      return paramMetaBySynth[sid];
    }

    for (var smIdx = 0; smIdx < synthIds.length; smIdx++) {
      seedDefaultParamMetaForSynth(synthIds[smIdx]);
    }

    function ensureHubInstrumentRegistered(hi) {
      if (!hi || typeof hi !== 'object') return '';
      var localId = mapHubInstToLocalSynth(hi.inst_id, hi.profile_id);
      if (!localId) return '';
      hi.local_id = localId;
      if (!SM.SYNTHS) SM.SYNTHS = {};
      var partCnt = (typeof hi.multitimbral_parts === 'number' && hi.multitimbral_parts >= 1)
        ? Math.floor(hi.multitimbral_parts)
        : 1;
      var profStr = String(hi.profile_id || localId);
      var dispName = hi.display_name || hi.name || humanizeProfileName(profStr, localId);
      var existingPanel = (SM.PANELS && (SM.PANELS[localId] || SM.PANELS[profStr])) || null;
      var isNord4 = partCnt === 4 && (profStr.toLowerCase().indexOf('nord') !== -1 || localId.indexOf('nord') !== -1);
      if (!SM.SYNTHS[localId]) {
        SM.SYNTHS[localId] = {
          id: localId,
          profileId: profStr,
          name: dispName,
          shortName: hi.short_name || dispName,
          dawName: dispName,
          oscSlug: localId,
          badge: hi.two_way === false ? 'Hub · Send-Only' : 'Hub · Live',
          readiness: hi.readiness || 'community_beta',
          panelFidelity: (existingPanel && existingPanel.verification && existingPanel.verification.panel_fidelity) || 'ai_draft',
          multitimbral: partCnt > 1,
          oneWay: hi.two_way === false,
          hasHardwareMap: Boolean(existingPanel || (SM.PANEL_CATALOG && Array.isArray(SM.PANEL_CATALOG[localId]) && SM.PANEL_CATALOG[localId].length > 0)),
          hardwareMapId: 'panel_renderer',
          parts: buildPartRange(partCnt),
          partLabels: isNord4 ? ['A', 'B', 'C', 'D'] : undefined,
          layers: [],
          hwGhostIndex: -1,
          hwGhostValue: 0,
          storage: cloneObj(EMPTY_STORAGE),
          controls: [],
          patches: [
            { id: localId + '-init', name: 'Init Patch', bank: 'Init', tags: ['Init'], values: [], labels: {} }
          ],
          modRoutes: [],
          _dynamicFromHub: true
        };
      } else {
        if (!SM.SYNTHS[localId].profileId && hi.profile_id) {
          SM.SYNTHS[localId].profileId = String(hi.profile_id);
        }
        if (typeof hi.two_way === 'boolean' && SM.SYNTHS[localId]._dynamicFromHub) {
          SM.SYNTHS[localId].oneWay = !hi.two_way;
        }
        if (typeof hi.multitimbral_parts === 'number' && hi.multitimbral_parts >= 1 && SM.SYNTHS[localId]._dynamicFromHub) {
          SM.SYNTHS[localId].multitimbral = partCnt > 1;
          SM.SYNTHS[localId].parts = buildPartRange(partCnt);
          if (isNord4) SM.SYNTHS[localId].partLabels = ['A', 'B', 'C', 'D'];
        }
      }
      if (synthIds.indexOf(localId) === -1) {
        synthIds.push(localId);
      }
      if (!synthStates[localId]) {
        initSynthState(localId, SM.SYNTHS[localId]);
        seedDefaultParamMetaForSynth(localId);
      }
      if (typeof hi.multitimbral_parts === 'number' && hi.multitimbral_parts >= 1 && synthStates[localId]) {
        synthStates[localId].schemaPartCount = partCnt;
      }
      return localId;
    }

    function currentParamMetaMap() {
      if (!paramMetaBySynth[store.instId]) {
        seedDefaultParamMetaForSynth(store.instId);
      }
      return paramMetaBySynth[store.instId];
    }

    function resolveLocalSynthForSlot(instSlot) {
      if (typeof instSlot === 'number') {
        if (instSlot === store.instSlot) return store.instId;
        for (var i = 0; i < hubInstruments.length; i++) {
          var hi = hubInstruments[i];
          if (hi && hi.inst_slot === instSlot) {
            var mapped = mapHubInstToLocalSynth(hi.inst_id, hi.profile_id);
            if (mapped) return mapped;
          }
        }
      }
      return store.instId;
    }

    function deepCloneJson(obj) {
      if (obj === null || obj === undefined) return obj;
      try {
        return JSON.parse(JSON.stringify(obj));
      } catch (e) {
        return cloneObj(obj);
      }
    }

    function stripForbiddenDeep(node) {
      if (Array.isArray(node)) {
        var arr = [];
        for (var i = 0; i < node.length; i++) {
          arr.push(stripForbiddenDeep(node[i]));
        }
        return arr;
      }
      if (node && typeof node === 'object') {
        var out = {};
        var keys = Object.keys(node);
        for (var k = 0; k < keys.length; k++) {
          var key = keys[k];
          if (isForbiddenKey(key)) continue;
          out[key] = stripForbiddenDeep(node[key]);
        }
        return out;
      }
      return node;
    }

    function stripInternalPanelMeta(panel) {
      var copy = stripForbiddenDeep(deepCloneJson(panel));
      if (copy && typeof copy === 'object') {
        delete copy._source;
        delete copy._validation;
        delete copy.has_official_base;
      }
      return copy;
    }

    function validatePanelSpecForStore(panel) {
      if (!panel || typeof panel !== 'object' || Array.isArray(panel)) {
        return { valid: false, errors: [{ code: 'INVALID_PANEL', message: 'Panel specification must be an object.' }] };
      }
      if (SM.Panels && typeof SM.Panels.validatePanel === 'function') {
        return SM.Panels.validatePanel(panel, null);
      }
      return { valid: true, errors: [] };
    }

    function getOfficialPanelsFor(id) {
      var out = [];
      if (SM.PANEL_CATALOG && id && Array.isArray(SM.PANEL_CATALOG[id])) {
        for (var i = 0; i < SM.PANEL_CATALOG[id].length; i++) {
          if (SM.PANEL_CATALOG[id][i]) out.push(SM.PANEL_CATALOG[id][i]);
        }
      }
      if (!out.length) {
        var def = (SM.SYNTHS && id) ? SM.SYNTHS[id] : null;
        if (SM.PANELS && id && SM.PANELS[id]) out.push(SM.PANELS[id]);
        else if (SM.PANELS && def && def.profileId && SM.PANELS[def.profileId]) out.push(SM.PANELS[def.profileId]);
      }
      return out;
    }

    function getOfficialPanelFor(id) {
      var list = getOfficialPanelsFor(id);
      return list.length > 0 ? list[0] : null;
    }

    /* StageHost dense typed-array layout: (parts + 1) * denseParamCount */
    var initParts = 16;
    var initDense = slotCountForDef(SM.SYNTHS.xl7, 0);
    var store = {
      instId: 'xl7',
      instSlot: 0,
      activePart: 1,
      activeLayer: 'L1',
      confirmed: true,
      dawOwnership: { owner: 'Local UI', locked: false, byPart: {} },
      partCount: initParts,
      denseParamCount: initDense,
      values: new Int32Array((initParts + 1) * initDense),
      ghosts: new Int32Array((initParts + 1) * initDense),
      hasGhost: new Uint8Array((initParts + 1) * initDense),
      unconfirmed: new Uint8Array((initParts + 1) * initDense),
      indexToSlot: new Uint16Array(initDense)
    };
    fillInt32(store.ghosts, GHOST_NONE);
    fillUint8(store.hasGhost, 0);
    for (var idx = 0; idx < initDense; idx++) {
      store.indexToSlot[idx] = idx;
    }

    function currentState() {
      return synthStates[store.instId];
    }

    function currentSynth() {
      return SM.SYNTHS[store.instId];
    }

    function getActiveSlotCount() {
      var st = currentState();
      var def = currentSynth();
      var wmCount = (st && st.wireMaps && st.wireMaps.uiSlotToWireIndex) ? st.wireMaps.uiSlotToWireIndex.length : 0;
      return slotCountForDef(def, wmCount);
    }

    function getBaseControlCount() {
      var def = currentSynth();
      var ctrlCount = (def && Array.isArray(def.controls)) ? def.controls.length : 0;
      return Math.max(16, ctrlCount);
    }

    function hasBindingsFor(instId) {
      return Object.keys(synthStates[instId].bindings).length > 0;
    }

    function isSchemaBound() {
      var st = currentState();
      return Boolean(st && st.wireMaps && st.wireMaps.schemaBound);
    }

    function slotToWireIndex(uiSlot) {
      var st = currentState();
      if (
        st && st.wireMaps &&
        uiSlot >= 0 && uiSlot < st.wireMaps.uiSlotToWireIndex.length &&
        st.wireMaps.uiSlotToWireIndex[uiSlot] !== undefined
      ) {
        return st.wireMaps.uiSlotToWireIndex[uiSlot];
      }
      return uiSlot;
    }

    function slotToParamId(uiSlot) {
      var st = currentState();
      if (
        st && st.wireMaps &&
        uiSlot >= 0 && uiSlot < st.wireMaps.uiSlotToParamId.length &&
        st.wireMaps.uiSlotToParamId[uiSlot]
      ) {
        return st.wireMaps.uiSlotToParamId[uiSlot];
      }
      var ctrl = currentSynth().controls[uiSlot];
      return ctrl ? (ctrl.wireParamId || ctrl.key) : String(uiSlot);
    }

    function wireIndexToSlot(wireIdx) {
      var st = currentState();
      if (st && st.wireMaps && st.wireMaps.wireIndexToUiSlot[wireIdx] !== undefined) {
        return st.wireMaps.wireIndexToUiSlot[wireIdx];
      }
      return -1;
    }

    function paramIdToSlot(paramId) {
      var st = currentState();
      if (!paramId) return -1;
      var key = String(paramId);
      if (st && st.wireMaps && st.wireMaps.paramKeyToSlot && st.wireMaps.paramKeyToSlot[key] !== undefined) {
        return st.wireMaps.paramKeyToSlot[key];
      }
      if (st && st.wireMaps && st.wireMaps.paramIdToUiSlot[key] !== undefined) {
        return st.wireMaps.paramIdToUiSlot[key];
      }
      var ctrls = currentSynth().controls || [];
      for (var ci = 0; ci < ctrls.length; ci++) {
        if (ctrls[ci] && (ctrls[ci].wireParamId === key || ctrls[ci].key === key)) {
          return ctrls[ci].index;
        }
      }
      return -1;
    }

    function getParamRangeForSlot(uiSlot, wireIdx) {
      var pMap = currentParamMetaMap();
      var meta = pMap[wireIdx] || pMap[uiSlot];
      if (meta && typeof meta.min === 'number' && typeof meta.max === 'number') {
        return { min: meta.min, max: meta.max };
      }
      var def = currentSynth();
      var ctrl = (def && def.controls) ? def.controls[uiSlot] : null;
      if (ctrl && typeof ctrl.min === 'number' && typeof ctrl.max === 'number') {
        return { min: ctrl.min, max: ctrl.max };
      }
      var st = currentState();
      var sp = (st && st.schemaParamsBySlot) ? st.schemaParamsBySlot[uiSlot] : null;
      if (sp && typeof sp.min === 'number' && typeof sp.max === 'number') {
        return { min: sp.min, max: sp.max };
      }
      return { min: 0, max: 127 };
    }

    function getDenseOffset(part, paramIndex) {
      if (paramIndex < 0 || paramIndex >= store.indexToSlot.length) return -1;
      var p = clamp(part, 0, store.partCount);
      var slot = store.indexToSlot[paramIndex];
      if (slot >= store.denseParamCount) return -1;
      var off = p * store.denseParamCount + slot;
      if (off < 0 || off >= store.values.length) return -1;
      return off;
    }

    function allocateDenseStorage(partCount, paramIndices, defaultUnconfirmed) {
      var defParts = (currentSynth() && currentSynth().parts && currentSynth().parts.length) ? currentSynth().parts.length : 16;
      var stParts = (currentState() && currentState().schemaPartCount) ? currentState().schemaPartCount : defParts;
      var pCount = Math.max(1, Math.min(255, Math.floor(partCount || Math.max(defParts, stParts))));
      var baseCount = getActiveSlotCount();
      var seen = {};
      var maxIdx = baseCount - 1;
      var unique = [];
      var i;
      for (i = 0; i < baseCount; i++) {
        seen[i] = true;
        unique.push(i);
      }
      var wm = currentState().wireMaps;
      if (wm && wm.uiSlotToWireIndex) {
        for (i = 0; i < wm.uiSlotToWireIndex.length; i++) {
          var wi = wm.uiSlotToWireIndex[i];
          if (typeof wi === 'number' && wi >= 0 && wi <= 65535) {
            if (wi > maxIdx) maxIdx = wi;
            if (!seen[wi]) {
              seen[wi] = true;
              unique.push(wi);
            }
          }
        }
      }
      for (i = 0; i < paramIndices.length; i++) {
        var pi = parseInt(paramIndices[i], 10);
        if (!isNaN(pi) && pi >= 0 && pi <= 65535) {
          if (pi > maxIdx) maxIdx = pi;
          if (!seen[pi]) {
            seen[pi] = true;
            unique.push(pi);
          }
        }
      }
      unique.sort(function (a, b) { return a - b; });
      var dense = unique.length;
      var indexToSlot = new Uint16Array(maxIdx + 1);
      for (i = 0; i < indexToSlot.length; i++) {
        indexToSlot[i] = 0xffff;
      }
      for (i = 0; i < dense; i++) {
        indexToSlot[unique[i]] = i;
      }
      var total = (pCount + 1) * dense;
      var values = new Int32Array(total);
      var ghosts = new Int32Array(total);
      var hasGhost = new Uint8Array(total);
      var unconfirmed = new Uint8Array(total);
      fillInt32(ghosts, GHOST_NONE);
      fillUint8(hasGhost, 0);
      if (defaultUnconfirmed) {
        fillUint8(unconfirmed, 1);
      }
      store.partCount = pCount;
      store.denseParamCount = dense;
      store.indexToSlot = indexToSlot;
      store.values = values;
      store.ghosts = ghosts;
      store.hasGhost = hasGhost;
      store.unconfirmed = unconfirmed;
    }

    function ensureParamIndexAllocated(paramIndex) {
      if (paramIndex < 0 || paramIndex > 65535) return -1;
      var off = getDenseOffset(store.activePart, paramIndex);
      if (off !== -1) return store.indexToSlot[paramIndex];
      var existing = [];
      for (var i = 0; i < store.indexToSlot.length; i++) {
        if (store.indexToSlot[i] !== 0xffff) existing.push(i);
      }
      existing.push(paramIndex);
      var oldValues = store.values;
      var oldGhosts = store.ghosts;
      var oldHasGhost = store.hasGhost;
      var oldUnconf = store.unconfirmed;
      var oldLut = store.indexToSlot;
      var oldDense = store.denseParamCount;
      var oldParts = store.partCount;
      allocateDenseStorage(oldParts, existing, false);
      for (var p = 0; p <= oldParts; p++) {
        for (var idx2 = 0; idx2 < oldLut.length; idx2++) {
          var oldSlot = oldLut[idx2];
          if (oldSlot !== 0xffff && idx2 < store.indexToSlot.length) {
            var newSlot = store.indexToSlot[idx2];
            var oOff = p * oldDense + oldSlot;
            var nOff = p * store.denseParamCount + newSlot;
            store.values[nOff] = oldValues[oOff];
            store.ghosts[nOff] = oldGhosts[oOff];
            store.hasGhost[nOff] = oldHasGhost ? oldHasGhost[oOff] : 0;
            store.unconfirmed[nOff] = oldUnconf[oOff];
          }
        }
      }
      return store.indexToSlot[paramIndex];
    }

    function getMaxPartForState(st, def) {
      if (st && typeof st.schemaPartCount === 'number' && st.schemaPartCount > 0 && st.wireMaps && st.wireMaps.schemaBound) {
        return Math.max(1, st.schemaPartCount);
      }
      if (def && Array.isArray(def.parts) && def.parts.length) {
        return Math.max(1, def.parts.length);
      }
      var schemaLen = (st && typeof st.schemaPartCount === 'number' && st.schemaPartCount > 0) ? st.schemaPartCount : 1;
      return Math.max(1, schemaLen);
    }

    function syncTypedArraysFromState() {
      var st = currentState();
      var def = currentSynth();
      var neededParts = getMaxPartForState(st, def);
      if (store.partCount < neededParts) {
        allocateDenseStorage(neededParts, [], Boolean(def && def.oneWay));
      } else {
        store.partCount = Math.max(neededParts, store.partCount);
      }
      ensureMixerCapacity(st, neededParts);
      var activeBuf = st.buffers[st.activeAB];
      var activePart = clamp(st.activePart, 1, Math.max(1, neededParts));
      var baseCount = getBaseControlCount();
      var maxSlot = Math.max(baseCount, activeBuf.values.length);
      for (var uiSlot = 0; uiSlot < maxSlot; uiSlot++) {
        var wireIdx = slotToWireIndex(uiSlot);
        if (st.wireMaps && st.wireMaps.schemaBound && st.wireMaps.wireIndexToUiSlot && st.wireMaps.wireIndexToUiSlot[wireIdx] !== undefined && st.wireMaps.wireIndexToUiSlot[wireIdx] !== uiSlot) {
          continue;
        }
        ensureParamIndexAllocated(wireIdx);
        var off = getDenseOffset(activePart, wireIdx);
        if (off !== -1) {
          var defCtrl = def.controls ? def.controls[uiSlot] : null;
          var fallbackVal = (defCtrl && typeof defCtrl.defaultValue === 'number') ? defCtrl.defaultValue : 0;
          store.values[off] = activeBuf.values[uiSlot] != null ? activeBuf.values[uiSlot] : fallbackVal;
          if (def.hwGhostIndex >= 0 && uiSlot === def.hwGhostIndex) {
            store.ghosts[off] = def.hwGhostValue;
            store.hasGhost[off] = 1;
          } else {
            store.ghosts[off] = GHOST_NONE;
            store.hasGhost[off] = 0;
          }
          store.unconfirmed[off] = def.oneWay ? 1 : 0;
        }
      }
      store.activePart = st.activePart;
      store.activeLayer = st.activeLayer;
      store.confirmed = !def.oneWay;
    }

    function syncBufferFromActivePart() {
      var st = currentState();
      var buf = st.buffers[st.activeAB];
      var slotCount = getActiveSlotCount();
      for (var uiSlot = 0; uiSlot < slotCount; uiSlot++) {
        var wireIdx = slotToWireIndex(uiSlot);
        var off = getDenseOffset(st.activePart, wireIdx);
        if (off !== -1) {
          buf.values[uiSlot] = store.values[off];
        }
      }
    }

    function persistAll() {
      var labelsOut = {};
      var bindingsOut = {};
      var customOut = {};
      var settingsOut = {};
      var backupsOut = {};
      var mixerOut = {};
      var mixerPansOut = {};
      var mixerMutesOut = {};
      var mixerPatchesOut = {};
      var bridgeConfigsOut = {};
      var overlaysOut = {};
      var controllerMapsOut = {};
      for (var i = 0; i < synthIds.length; i++) {
        var sid = synthIds[i];
        var sst = synthStates[sid];
        labelsOut[sid] = sst.buffers[sst.activeAB].labels;
        bindingsOut[sid] = sst.bindings;
        customOut[sid] = sst.customPatches;
        sst.settings.midi_learn_bindings = cloneObj(sst.bindings);
        sst.settings.custom_labels = cloneObj(labelsOut[sid]);
        sst.settings.theme_id = themeId;
        sst.settings.layout_id = layoutId;
        sst.settings.complexity = complexity;
        settingsOut[sid] = sst.settings;
        backupsOut[sid] = sst.hwBackups.slice(0, 20);
        mixerOut[sid] = cloneArray(sst.mixerVolumes || DEFAULT_MIXER_VOLUMES);
        mixerPansOut[sid] = cloneArray(sst.mixerPans || DEFAULT_MIXER_PANS);
        mixerMutesOut[sid] = cloneArray(sst.mixerMutes || DEFAULT_MIXER_MUTES);
        mixerPatchesOut[sid] = cloneObj(sst.mixerPatches || {});
        bridgeConfigsOut[sid] = deepCloneJson(sst.bridgeConfig);
        overlaysOut[sid] = deepCloneJson(sst.overlays);
        controllerMapsOut[sid] = deepCloneJson(sst.controllerMap);
      }
      safeWriteStorage({
        themeId: themeId,
        layoutId: layoutId,
        complexity: complexity,
        broadcastEnabled: Boolean(broadcastEnabled),
        openDevices: cloneArray(openDevices),
        labels: labelsOut,
        bindings: bindingsOut,
        customPatches: customOut,
        settings: settingsOut,
        hwBackups: backupsOut,
        mixerVolumes: mixerOut,
        mixerPans: mixerPansOut,
        mixerMutes: mixerMutesOut,
        mixerPatches: mixerPatchesOut,
        bridgeConfigs: bridgeConfigsOut,
        overlays: overlaysOut,
        controllerMaps: controllerMapsOut,
        userPanels: deepCloneJson(userPanelsBySynth),
        activePanelIds: cloneObj(activePanelIdsBySynth)
      });
    }

    function emit() {
      for (var i = 0; i < listeners.length; i++) {
        try {
          listeners[i](store);
        } catch (err) {
          /* Keep store resilient to subscriber exceptions */
        }
      }
    }

    function setToast(message, opts) {
      if (toastTimer && typeof clearTimeout === 'function') {
        clearTimeout(toastTimer);
        toastTimer = null;
      }
      var o = opts || {};
      toast = message
        ? {
            message: message,
            kind: o.kind || 'info',
            canRedo: Boolean(o.canRedo),
            ts: Date.now()
          }
        : null;
      if (toast && typeof setTimeout === 'function') {
        toastTimer = setTimeout(function () {
          toast = null;
          toastTimer = null;
          emit();
        }, o.canRedo ? 4800 : 3200);
      }
    }

    function findPatchById(st, patchId) {
      for (var i = 0; i < st.patches.length; i++) {
        if (st.patches[i].id === patchId) return st.patches[i];
      }
      return null;
    }

    function captureSnapshot(st) {
      var patch = getPatchById(st, st.patchId);
      return {
        patchId: st.patchId,
        patchName: patch ? patch.name : '',
        patchCategory: patch && Array.isArray(patch.tags) && patch.tags[0] ? patch.tags[0] : '',
        patchTags: patch && Array.isArray(patch.tags) ? cloneArray(patch.tags) : [],
        valuesA: cloneArray(st.buffers.A.values),
        valuesB: cloneArray(st.buffers.B.values),
        savedValues: cloneArray(st.savedValues),
        labels: cloneObj(st.buffers[st.activeAB].labels),
        savedLabels: cloneObj(st.savedLabels),
        dirty: Boolean(st.dirty),
        activeAB: st.activeAB,
        hwLink: patch && patch.hwLink ? cloneObj(patch.hwLink) : null,
        hwSyncState: patch && patch.hwSyncState ? patch.hwSyncState : 'unlinked'
      };
    }

    function applySnapshot(st, snap) {
      st.activeAB = snap.activeAB === 'B' ? 'B' : 'A';
      if (snap.patchId && findPatchById(st, snap.patchId)) {
        st.patchId = snap.patchId;
        var p = findPatchById(st, snap.patchId);
        if (p) {
          if (snap.patchName) p.name = snap.patchName;
          if (Array.isArray(snap.patchTags)) p.tags = cloneArray(snap.patchTags);
          if (snap.hwLink !== undefined) p.hwLink = snap.hwLink ? cloneObj(snap.hwLink) : null;
          if (snap.hwSyncState) p.hwSyncState = snap.hwSyncState;
        }
      }
      var nextLabels = cloneObj(snap.labels);
      st.buffers.A = {
        values: cloneArray(snap.valuesA || snap.values || st.buffers.A.values),
        labels: cloneObj(nextLabels)
      };
      st.buffers.B = {
        values: cloneArray(snap.valuesB || snap.values || st.buffers.B.values),
        labels: cloneObj(nextLabels)
      };
      st.savedValues = cloneArray(snap.savedValues || st.savedValues);
      st.savedLabels = cloneObj(snap.savedLabels || st.savedLabels);
      st.dirty = Boolean(snap.dirty);
    }

    function pushUndoSnapshot() {
      var st = currentState();
      st.undoStack.push(captureSnapshot(st));
      if (st.undoStack.length > MAX_UNDO) {
        st.undoStack.shift();
      }
      st.redoStack = [];
    }

    function recordBroadcast(uiSlot, newLabel) {
      var def = currentSynth();
      var ctrl = def.controls[uiSlot];
      var slotNum = uiSlot + 1;
      var entry = {
        synthId: def.id,
        paramIndex: uiSlot,
        wireIndex: slotToWireIndex(uiSlot),
        paramId: slotToParamId(uiSlot),
        label: newLabel,
        addr: ctrl ? ctrl.addr : 'Slot ' + slotNum,
        slot: 'P' + (slotNum < 10 ? '0' + slotNum : String(slotNum)),
        oscPath: '/' + String(def.oscSlug || def.id).replace(/^\/+/, '') + '/p' + slotNum + '/label',
        dawTarget: def.dawName + ' · Slot ' + slotNum,
        ts: Date.now()
      };
      lastBroadcast = entry;
      broadcastLog.unshift(entry);
      if (broadcastLog.length > 30) {
        broadcastLog.pop();
      }
    }

    function getPatchById(st, patchId) {
      for (var i = 0; i < st.patches.length; i++) {
        if (st.patches[i].id === patchId) return st.patches[i];
      }
      return st.patches[0];
    }

    function findHubInstrumentForLocalSynth(synthId) {
      var sid = synthId || store.instId;
      for (var i = 0; i < hubInstruments.length; i++) {
        var entry = hubInstruments[i];
        if (!entry) continue;
        if (entry.inst_id === sid) return entry;
        if (mapHubInstToLocalSynth(entry.inst_id, entry.profile_id) === sid) return entry;
      }
      return null;
    }

    function isInstrumentOnHub(synthId) {
      if (!isHubConnected()) return false;
      if (!hubInstruments || hubInstruments.length === 0) return true;
      var sid = synthId || store.instId;
      if (sid === store.instId && hubInstId) {
        for (var i = 0; i < hubInstruments.length; i++) {
          if (hubInstruments[i] && hubInstruments[i].inst_id === hubInstId) return true;
        }
      }
      return Boolean(findHubInstrumentForLocalSynth(sid));
    }

    function effectiveHubInstId() {
      if (hubInstId) return hubInstId;
      var found = findHubInstrumentForLocalSynth(store.instId);
      if (found && found.inst_id) return found.inst_id;
      return store.instId;
    }

    function summarizeDawOwnership(rawMap) {
      if (!rawMap || typeof rawMap !== 'object') {
        return { owner: 'Local UI', locked: false, byPart: {} };
      }
      var keys = Object.keys(rawMap);
      if (!keys.length) {
        return { owner: 'Local UI', locked: false, byPart: {} };
      }
      var first = rawMap[keys[0]];
      var label = (first && (first.label || first.client_id)) || 'DAW Bridge';
      if (keys.length > 1) {
        label = label + ' (+' + (keys.length - 1) + ')';
      }
      return {
        owner: label,
        locked: true,
        byPart: cloneObj(rawMap)
      };
    }

    function isHubConnected() {
      if (!transport) return false;
      return transport.getStatus().wsStatus === 'connected';
    }

    function hubHttpJson(method, path, body) {
      if (!transport || !isHubConnected()) return null;
      if (path && path.indexOf('/v1/instruments/') === 0 && !isInstrumentOnHub(store.instId)) {
        return null;
      }
      return transport.httpJson(method, path, body);
    }

    function sendParam(part, wireIdx, value, opts) {
      if (!transport || (isHubConnected() && !isInstrumentOnHub(store.instId))) {
        return encode0x53(store.instSlot, part, wireIdx, value, opts);
      }
      return transport.sendParam0x53(store.instSlot, part, wireIdx, value, opts);
    }

    function pushAllActiveSlotsToHub() {
      if (!isInstrumentOnHub(store.instId)) return;
      var st = currentState();
      var buf = st.buffers[st.activeAB];
      var count = getBaseControlCount();
      for (var uiSlot = 0; uiSlot < count; uiSlot++) {
        var wireIdx = slotToWireIndex(uiSlot);
        var val = buf.values[uiSlot] != null ? buf.values[uiSlot] : 0;
        sendParam(st.activePart, wireIdx, val, { immediate: true });
      }
    }

    function inferControlRole(p) {
      var b = String((p && (p.block || p.role)) || '').toLowerCase();
      if (b.indexOf('lfo') !== -1 || b.indexOf('env') !== -1 || b.indexOf('mod') !== -1 || b.indexOf('cord') !== -1 || b.indexOf('arp') !== -1) {
        return 'mod';
      }
      if (b.indexOf('fx') !== -1 || b.indexOf('pan') !== -1 || b.indexOf('rev') !== -1 || b.indexOf('delay') !== -1 || b.indexOf('chorus') !== -1) {
        return 'space';
      }
      if (b.indexOf('vol') !== -1 || b.indexOf('amp') !== -1 || b.indexOf('mix') !== -1 || b.indexOf('global') !== -1) {
        return 'neutral';
      }
      return 'tone';
    }

    function bindSchemaParameters(schema) {
      if (!schema || typeof schema !== 'object') return false;
      var st = currentState();
      var def = currentSynth();
      var pMap = currentParamMetaMap();
      if (typeof schema.schema_hash === 'string') schemaHash = schema.schema_hash;
      if (schema.storage && typeof schema.storage === 'object') {
        st.hubStorage = cloneStorageSummary(schema.storage);
        ensureHwMemoryBanksForStorage(st, def, st.hubStorage, isInstrumentOnHub(store.instId));
      }
      var schemaParts = (schema.capabilities && typeof schema.capabilities.multitimbral_parts === 'number')
        ? Math.floor(schema.capabilities.multitimbral_parts)
        : (typeof schema.multitimbral_parts === 'number' ? Math.floor(schema.multitimbral_parts) : 0);
      if (schemaParts > 0) {
        st.schemaPartCount = Math.max(1, Math.min(255, schemaParts));
        if (def && (def._dynamicFromHub || !Array.isArray(def.parts) || def.parts.length !== st.schemaPartCount)) {
          def.multitimbral = st.schemaPartCount > 1;
          def.parts = buildPartRange(st.schemaPartCount);
          if (st.schemaPartCount === 4 && (String(def.profileId || def.id || '').toLowerCase().indexOf('nord') !== -1)) {
            def.partLabels = ['A', 'B', 'C', 'D'];
          }
        }
        if (st.activePart > st.schemaPartCount) {
          st.activePart = 1;
          store.activePart = 1;
        }
        ensureMixerCapacity(st, st.schemaPartCount);
        if (store.partCount < st.schemaPartCount) {
          var keepIndices = [];
          for (var ki = 0; ki < store.indexToSlot.length; ki++) {
            if (store.indexToSlot[ki] !== 0xffff) keepIndices.push(ki);
          }
          allocateDenseStorage(st.schemaPartCount, keepIndices, !store.confirmed);
        }
      }
      var params = Array.isArray(schema.parameters) ? schema.parameters : null;
      if (params && params.length > 0 && def && def._dynamicFromHub && (!Array.isArray(def.controls) || def.controls.length === 0)) {
        var seededCtrls = [];
        var seedMax = Math.min(16, params.length);
        for (var sc = 0; sc < seedMax; sc++) {
          var sp0 = params[sc];
          if (!sp0 || typeof sp0.index !== 'number') continue;
          var sMin = (sp0.range && typeof sp0.range[0] === 'number') ? sp0.range[0] : (typeof sp0.min === 'number' ? sp0.min : 0);
          var sMax = (sp0.range && typeof sp0.range[1] === 'number') ? sp0.range[1] : (typeof sp0.max === 'number' ? sp0.max : 127);
          var sDef = typeof sp0.default === 'number' ? sp0.default : (typeof sp0.default_value === 'number' ? sp0.default_value : sMin);
          seededCtrls.push({
            index: seededCtrls.length,
            wireIndex: sp0.index,
            wireParamId: sp0.id || String(sp0.index),
            key: sp0.id || String(sp0.index),
            defaultLabel: sp0.label || sp0.name || sp0.id || ('Param ' + (seededCtrls.length + 1)),
            addr: typeof sp0.fast_path_cc === 'number' ? ('CC ' + sp0.fast_path_cc) : ('Param ' + sp0.index),
            cc: typeof sp0.fast_path_cc === 'number' ? sp0.fast_path_cc : null,
            role: inferControlRole(sp0),
            modAmt: 0,
            min: sMin,
            max: sMax,
            defaultValue: sDef,
            enumValues: Array.isArray(sp0.enum_values) ? cloneArray(sp0.enum_values) : null,
            unit: sp0.unit ? String(sp0.unit) : '',
            valueType: sp0.value_type || 'int'
          });
        }
        def.controls = seededCtrls;
        seedDefaultParamMetaForSynth(def.id);
      }
      var wm = buildDefaultWireMaps(def, params ? params.length : 0);
      st.wireMaps = wm;
      st.schemaParamsBySlot = {};
      st.schemaParamsByKey = {};
      st.schemaParamList = [];
      st.extraSchemaControls = [];
      if (!params) {
        emit();
        return false;
      }

      var i;
      for (i = 0; i < params.length; i++) {
        var p = params[i];
        if (!p || typeof p.index !== 'number') continue;
        var rMin = (p.range && typeof p.range[0] === 'number') ? p.range[0] : (typeof p.min === 'number' ? p.min : 0);
        var rMax = (p.range && typeof p.range[1] === 'number') ? p.range[1] : (typeof p.max === 'number' ? p.max : 127);
        var metaObj = {
          min: rMin,
          max: rMax,
          signed: Boolean(rMin < 0 || p.binary_encoding === 'i16_le'),
          value_type: p.value_type || 'int',
          id: p.id || '',
          label: p.label || p.name || p.id || '',
          short_label: p.short_label || '',
          defaultValue: typeof p.default === 'number' ? p.default : (typeof p.default_value === 'number' ? p.default_value : rMin),
          enum_values: Array.isArray(p.enum_values) ? cloneArray(p.enum_values) : null,
          unit: p.unit ? String(p.unit) : '',
          fast_path_cc: typeof p.fast_path_cc === 'number' ? p.fast_path_cc : null,
          automatable_priority: typeof p.automatable_priority === 'number' ? p.automatable_priority : 2,
          role: inferControlRole(p),
          wireIndex: p.index
        };
        pMap[p.index] = metaObj;
        if (metaObj.id) {
          st.schemaParamsByKey[String(metaObj.id)] = metaObj;
        }
        st.schemaParamList.push(metaObj);
      }

      var newWireToSlot = {};
      var newParamToSlot = {};
      var newKeyToSlot = {};
      var mappedWireIndices = [];
      var matchedParamIndices = {};
      var anyBound = false;
      var ctrls = def.controls || [];
      for (i = 0; i < ctrls.length; i++) {
        var ctrl = ctrls[i];
        if (!ctrl) continue;
        var matched = null;
        var j;
        /* Priority 1: exact wireParamId === p.id */
        if (ctrl.wireParamId) {
          for (j = 0; j < params.length; j++) {
            if (params[j] && params[j].id === ctrl.wireParamId) {
              matched = params[j];
              break;
            }
          }
        }
        /* Priority 2: ctrl.key === p.id */
        if (!matched && ctrl.key) {
          for (j = 0; j < params.length; j++) {
            if (params[j] && params[j].id === ctrl.key) {
              matched = params[j];
              break;
            }
          }
        }
        /* Priority 3: fast_path_cc === ctrl.cc */
        if (!matched && typeof ctrl.cc === 'number') {
          for (j = 0; j < params.length; j++) {
            if (params[j] && typeof params[j].fast_path_cc === 'number' && params[j].fast_path_cc === ctrl.cc) {
              matched = params[j];
              break;
            }
          }
        }
        if (matched && typeof matched.index === 'number') {
          wm.uiSlotToWireIndex[ctrl.index] = matched.index;
          newWireToSlot[matched.index] = ctrl.index;
          matchedParamIndices[matched.index] = true;
          if (matched.id) {
            wm.uiSlotToParamId[ctrl.index] = String(matched.id);
            newParamToSlot[String(matched.id)] = ctrl.index;
            newKeyToSlot[String(matched.id)] = ctrl.index;
          }
          if (ctrl.key) {
            if (newParamToSlot[ctrl.key] === undefined) {
              newParamToSlot[ctrl.key] = ctrl.index;
            }
            if (newKeyToSlot[ctrl.key] === undefined) {
              newKeyToSlot[ctrl.key] = ctrl.index;
            }
          }
          if (pMap[matched.index]) {
            st.schemaParamsBySlot[ctrl.index] = pMap[matched.index];
          }
          mappedWireIndices.push(matched.index);
          anyBound = true;
        }
      }

      /* Dynamically register any additional schema params beyond def.controls without a 16-slot ceiling */
      var nextExtraSlot = Math.max(16, ctrls.length);
      for (i = 0; i < params.length; i++) {
        var ep = params[i];
        if (!ep || typeof ep.index !== 'number' || matchedParamIndices[ep.index]) continue;
        var extraSlot = nextExtraSlot;
        nextExtraSlot += 1;
        wm.uiSlotToWireIndex[extraSlot] = ep.index;
        newWireToSlot[ep.index] = extraSlot;
        var epMeta = pMap[ep.index];
        if (ep.id) {
          var epId = String(ep.id);
          wm.uiSlotToParamId[extraSlot] = epId;
          newParamToSlot[epId] = extraSlot;
          newKeyToSlot[epId] = extraSlot;
        }
        if (epMeta) {
          st.schemaParamsBySlot[extraSlot] = epMeta;
          if (st.buffers.A.values[extraSlot] === undefined) {
            st.buffers.A.values[extraSlot] = epMeta.defaultValue;
            st.buffers.B.values[extraSlot] = epMeta.defaultValue;
            st.savedValues[extraSlot] = epMeta.defaultValue;
          }
          if (epMeta.automatable_priority >= 1 && epMeta.automatable_priority <= 3 && st.extraSchemaControls.length < 512) {
            st.extraSchemaControls.push({
              index: extraSlot,
              wireIndex: ep.index,
              wireParamId: epMeta.id || String(ep.index),
              key: epMeta.id || String(ep.index),
              defaultLabel: epMeta.label || epMeta.id || ('Param ' + ep.index),
              addr: epMeta.fast_path_cc != null ? ('CC ' + epMeta.fast_path_cc) : ('Param ' + ep.index),
              cc: epMeta.fast_path_cc,
              role: epMeta.role || 'tone',
              modAmt: 0,
              min: epMeta.min,
              max: epMeta.max,
              defaultValue: epMeta.defaultValue,
              enumValues: epMeta.enum_values,
              unit: epMeta.unit,
              valueType: epMeta.value_type
            });
          }
        }
        mappedWireIndices.push(ep.index);
        anyBound = true;
      }
      wm.slotCount = Math.max(wm.uiSlotToWireIndex.length, nextExtraSlot);

      if (anyBound) {
        wm.schemaBound = true;
        wm.wireIndexToUiSlot = newWireToSlot;
        wm.paramIdToUiSlot = newParamToSlot;
        wm.paramKeyToSlot = newKeyToSlot;
        for (i = 0; i < mappedWireIndices.length; i++) {
          var allocIdx = mappedWireIndices[i];
          ensureParamIndexAllocated(allocIdx);
          if (!hasHydratedFromHub && pMap[allocIdx]) {
            var dOff = getDenseOffset(st.activePart, allocIdx);
            var uSlot = newWireToSlot[allocIdx];
            if (dOff !== -1 && uSlot >= ctrls.length) {
              store.values[dOff] = pMap[allocIdx].defaultValue;
            }
          }
        }
        if (hasHydratedFromHub) {
          var buf = st.buffers[st.activeAB];
          for (i = 0; i < nextExtraSlot; i++) {
            var wIdx = wm.uiSlotToWireIndex[i];
            if (wIdx === undefined || newWireToSlot[wIdx] !== i) continue;
            var wOff = getDenseOffset(st.activePart, wIdx);
            if (wOff !== -1) {
              buf.values[i] = store.values[wOff];
            }
          }
        }
      }

      emit();
      return anyBound;
    }

    function parseIncomingPanelSpec(item) {
      if (!item) return null;
      if (typeof item === 'string') {
        if (SM.Panels && typeof SM.Panels.parseSimplePanelText === 'function') {
          try { return SM.Panels.parseSimplePanelText(item); } catch (e0) { return null; }
        }
        return null;
      }
      if (typeof item !== 'object') return null;
      if (item.schema === 'patchscreen.panel/v1' || Array.isArray(item.sections)) {
        return deepCloneJson(item);
      }
      if (item.panel && typeof item.panel === 'object') {
        return deepCloneJson(item.panel);
      }
      if (typeof item.yaml === 'string' && SM.Panels && typeof SM.Panels.parseSimplePanelText === 'function') {
        try { return SM.Panels.parseSimplePanelText(item.yaml); } catch (e1) { return null; }
      }
      return null;
    }

    function extractPanelListFromResponse(data) {
      if (!data) return [];
      var rawList = [];
      if (typeof data === 'string') {
        rawList = [data];
      } else if (Array.isArray(data)) {
        rawList = data;
      } else if (typeof data === 'object') {
        if (Array.isArray(data.panels)) rawList = data.panels;
        else if (data.panel) rawList = [data.panel];
        else if (data.schema === 'patchscreen.panel/v1' || Array.isArray(data.sections) || typeof data.yaml === 'string') rawList = [data];
      }
      var clean = [];
      for (var i = 0; i < rawList.length; i++) {
        var parsed = parseIncomingPanelSpec(rawList[i]);
        if (parsed && typeof parsed === 'object') {
          clean.push(parsed);
        }
      }
      return clean;
    }

    function registerDiscoveredPanelsForSynth(synthId, cleanList) {
      if (!synthId || !Array.isArray(cleanList) || !cleanList.length) return;
      var validated = [];
      for (var vi = 0; vi < cleanList.length; vi++) {
        var cand = stripForbiddenDeep(cleanList[vi]);
        if (!cand || typeof cand !== 'object' || !cand.id || isForbiddenKey(String(cand.id))) continue;
        if (validatePanelSpecForStore(cand).valid) {
          validated.push(cand);
        }
      }
      if (!validated.length) return;
      cleanList = validated;
      hubPanelsBySynth[synthId] = cleanList;
      if (synthStates[synthId]) {
        synthStates[synthId].hasHubPanels = true;
      }
      if (!SM.PANELS) SM.PANELS = {};
      if (!SM.PANEL_CATALOG) SM.PANEL_CATALOG = {};
      if (!SM.PANELS[synthId]) {
        SM.PANELS[synthId] = deepCloneJson(cleanList[0]);
      }
      if (!Array.isArray(SM.PANEL_CATALOG[synthId])) {
        SM.PANEL_CATALOG[synthId] = [];
      }
      for (var i = 0; i < cleanList.length; i++) {
        var p = cleanList[i];
        if (!p || !p.id) continue;
        var exists = false;
        for (var j = 0; j < SM.PANEL_CATALOG[synthId].length; j++) {
          if (SM.PANEL_CATALOG[synthId][j] && SM.PANEL_CATALOG[synthId][j].id === p.id) {
            exists = true;
            break;
          }
        }
        if (!exists) {
          SM.PANEL_CATALOG[synthId].push(deepCloneJson(p));
        }
        if (p.profile_id && !SM.PANELS[p.profile_id]) {
          SM.PANELS[p.profile_id] = deepCloneJson(p);
        }
      }
      if (SM.SYNTHS && SM.SYNTHS[synthId]) {
        SM.SYNTHS[synthId].hasHardwareMap = true;
        SM.SYNTHS[synthId].hardwareMapId = 'panel_renderer';
      }
    }

    function fetchAllPanelsFromHub() {
      var p = hubHttpJson('GET', '/v1/panels');
      if (!p || typeof p.then !== 'function') return null;
      return p.then(function (data) {
        var list = extractPanelListFromResponse(data);
        if (!list.length) return null;
        var bySynth = {};
        for (var i = 0; i < list.length; i++) {
          var pan = list[i];
          if (!pan) continue;
          var sid = mapHubInstToLocalSynth('', pan.profile_id || '');
          if (!sid) continue;
          if (!bySynth[sid]) bySynth[sid] = [];
          bySynth[sid].push(pan);
        }
        var sids = Object.keys(bySynth);
        for (var k = 0; k < sids.length; k++) {
          registerDiscoveredPanelsForSynth(sids[k], bySynth[sids[k]]);
        }
        if (sids.length > 0) emit();
        return list;
      });
    }

    function fetchPanelsForCurrent() {
      if (!isInstrumentOnHub(store.instId)) return null;
      var targetId = effectiveHubInstId();
      var reqSynthId = store.instId;
      function applyFetchedData(data) {
        var cleanList = extractPanelListFromResponse(data);
        if (cleanList.length > 0) {
          registerDiscoveredPanelsForSynth(reqSynthId, cleanList);
          /* Do NOT clobber user overrides or explicitly selected companion panels */
          var resolved = store.getPanel(reqSynthId);
          emit();
          return resolved || cleanList[0];
        }
        return null;
      }
      var p = hubHttpJson('GET', '/v1/instruments/' + encodeURIComponent(targetId) + '/panels');
      if (!p || typeof p.then !== 'function') return null;
      return p.then(function (data) {
        if (data && !data.error) {
          var res = applyFetchedData(data);
          if (res) return res;
        }
        var pSingle = hubHttpJson('GET', '/v1/instruments/' + encodeURIComponent(targetId) + '/panel');
        if (!pSingle || typeof pSingle.then !== 'function') return null;
        return pSingle.then(applyFetchedData);
      });
    }

    function fetchSchemaForCurrent() {
      if (!transport || !isInstrumentOnHub(store.instId)) return null;
      var targetId = effectiveHubInstId();
      var reqSynthId = store.instId;
      var boundViaPromise = false;
      var req = transport.fetchSchema(targetId, function (schema) {
        if (!boundViaPromise && store.instId === reqSynthId && schema && typeof schema === 'object') {
          bindSchemaParameters(schema);
        }
      });
      if (req && typeof req.then === 'function') {
        boundViaPromise = true;
        return req.then(function (schema) {
          if (store.instId !== reqSynthId) return null;
          if (!schema || typeof schema !== 'object' || schema.error) return null;
          bindSchemaParameters(schema);
          return schema;
        });
      }
      return req || null;
    }

    function isLoopbackWsUrl(url) {
      var raw = String(url || '').toLowerCase();
      if (!raw) return true;
      var withoutScheme = raw.replace(/^wss?:\/\//, '');
      var hostPart = withoutScheme.split('/')[0] || '';
      var host = hostPart;
      if (hostPart.charAt(0) === '[') {
        var endBracket = hostPart.indexOf(']');
        host = endBracket !== -1 ? hostPart.slice(0, endBracket + 1) : hostPart;
      } else {
        var colonIdx = hostPart.indexOf(':');
        if (colonIdx !== -1) host = hostPart.slice(0, colonIdx);
      }
      return host === '127.0.0.1' || host === 'localhost' || host === '[::1]' || host === '::1';
    }

    function syncMidiPortsFromHub() {
      var p = hubHttpJson('GET', '/v1/midi/ports');
      if (!p) return null;
      return p.then(function (dto) {
        if (!dto || typeof dto !== 'object') return null;
        midiPorts = {
          inputs: Array.isArray(dto.inputs) ? cloneArray(dto.inputs) : [],
          outputs: Array.isArray(dto.outputs) ? cloneArray(dto.outputs) : [],
          active_in: typeof dto.active_in === 'string' ? dto.active_in : null,
          active_out: typeof dto.active_out === 'string' ? dto.active_out : null,
          virtual_port: typeof dto.virtual_port === 'string' ? dto.virtual_port : '',
          mock_mode: Boolean(dto.mock_mode),
          loaded: true
        };
        emit();
        return cloneObj(midiPorts);
      });
    }

    function syncPairingFromHub() {
      var p = hubHttpJson('GET', '/v1/hub/pairing');
      if (!p) return null;
      return p.then(function (dto) {
        if (!dto || typeof dto !== 'object') return null;
        pairingInfo = {
          hub_id: typeof dto.hub_id === 'string' ? dto.hub_id : '',
          bind_host: typeof dto.bind_host === 'string' ? dto.bind_host : '',
          port: typeof dto.port === 'number' ? dto.port : 48100,
          lan_enabled: Boolean(dto.lan_enabled),
          lan_hosts: Array.isArray(dto.lan_hosts) ? cloneArray(dto.lan_hosts) : [],
          local_url: typeof dto.local_url === 'string' ? dto.local_url : '',
          lan_urls: Array.isArray(dto.lan_urls) ? cloneArray(dto.lan_urls) : []
        };
        emit();
        return cloneObj(pairingInfo);
      });
    }

    function syncSettingsFromHub() {
      var targetId = effectiveHubInstId();
      var reqSynthId = store.instId;
      var p = hubHttpJson('GET', '/v1/instruments/' + encodeURIComponent(targetId) + '/settings');
      if (!p) return null;
      return p.then(function (dto) {
        if (!dto || typeof dto !== 'object') return null;
        var st = synthStates[reqSynthId];
        if (!st) return null;
        if (typeof dto.sysex_device_id === 'number' && dto.sysex_device_id >= 0 && dto.sysex_device_id <= 126) {
          st.settings.sysex_device_id = Math.round(dto.sysex_device_id);
        }
        if (dto.soft_thru === 'auto' || dto.soft_thru === 'on' || dto.soft_thru === 'off') {
          st.settings.soft_thru = dto.soft_thru;
          if (store.instId === reqSynthId) {
            softThru = dto.soft_thru;
          }
        }
        if (typeof dto.packet_delay_ms === 'number') {
          st.settings.packet_delay_ms = clamp(dto.packet_delay_ms, 0, 2000);
        }
        if (typeof dto.experimental_hw_write === 'boolean') {
          st.settings.experimental_hw_write = dto.experimental_hw_write;
        }
        if (typeof dto.tier2b_enabled === 'boolean') {
          st.settings.tier2b_enabled = dto.tier2b_enabled;
        }
        if (typeof dto.checklist_ack === 'boolean') {
          st.settings.checklist_ack = dto.checklist_ack;
        }
        if (typeof dto.midi_in_port === 'string') st.settings.midi_in_port = dto.midi_in_port;
        if (typeof dto.midi_out_port === 'string') st.settings.midi_out_port = dto.midi_out_port;
        if (typeof dto.display_name === 'string') st.settings.display_name = dto.display_name;
        if (typeof dto.updated_at === 'string') st.settings.updated_at = dto.updated_at;
        persistAll();
        emit();
        return dto;
      });
    }

    function syncBridgeConfigFromHub() {
      if (!isHubConnected() || !transport || typeof transport.getBridgeConfig !== 'function') return null;
      var targetId = effectiveHubInstId();
      var reqSynthId = store.instId;
      var p = transport.getBridgeConfig(targetId);
      if (!p || typeof p.then !== 'function') return null;
      return p.then(function (dto) {
        if (!dto || typeof dto !== 'object' || dto.error) return null;
        var st = synthStates[reqSynthId];
        if (!st) return null;
        if (dto.recall_tier && isValidBridgeTier(dto.recall_tier)) {
          st.bridgeConfig.recall_tier = normalizeRecallTier(dto.recall_tier);
        }
        if (typeof dto.allow_flash_writes === 'boolean') {
          st.bridgeConfig.allow_flash_writes = dto.allow_flash_writes;
        }
        if (typeof dto.hub_url === 'string' && (dto.hub_url.indexOf('ws://') === 0 || dto.hub_url.indexOf('wss://') === 0)) {
          st.bridgeConfig.hub_url = dto.hub_url.trim();
        }
        if (Array.isArray(dto.macro_params) && dto.macro_params.length > 0) {
          var cleanMacros = [];
          for (var i = 0; i < dto.macro_params.length; i++) {
            var mp = String(dto.macro_params[i] || '').trim();
            if (mp) cleanMacros.push(mp);
          }
          if (cleanMacros.length > 0) {
            st.bridgeConfig.macro_params = cleanMacros;
          }
        }
        persistAll();
        emit();
        return cloneObj(st.bridgeConfig);
      });
    }

    function syncOverlaysFromHub() {
      if (!isHubConnected() || !transport || typeof transport.getOverlays !== 'function') return null;
      var targetId = effectiveHubInstId();
      var reqSynthId = store.instId;
      var p = transport.getOverlays(targetId);
      if (!p || typeof p.then !== 'function') return null;
      return p.then(function (dto) {
        if (!dto || typeof dto !== 'object' || dto.error) return null;
        var st = synthStates[reqSynthId];
        if (!st) return null;
        if (Array.isArray(dto.available_overlays)) {
          var nextAvail = [];
          var seenA = {};
          for (var i = 0; i < dto.available_overlays.length; i++) {
            var item = dto.available_overlays[i];
            if (item && item.id && !seenA[item.id]) {
              seenA[item.id] = true;
              nextAvail.push({
                id: String(item.id),
                name: String(item.name || item.id),
                kind: String(item.kind || 'expansion')
              });
            }
          }
          st.overlays.available_overlays = nextAvail;
        }
        if (Array.isArray(dto.enabled_overlays)) {
          var nextEn = [];
          var seenE = {};
          for (var j = 0; j < dto.enabled_overlays.length; j++) {
            var eid = String(dto.enabled_overlays[j] || '').trim();
            if (eid && !seenE[eid]) {
              seenE[eid] = true;
              nextEn.push(eid);
            }
          }
          st.overlays.enabled_overlays = nextEn;
        }
        persistAll();
        emit();
        return deepCloneJson(st.overlays);
      });
    }

    function syncHwSlotsFromHub(bankId) {
      if (!transport || typeof transport.getHwSlots !== 'function' || !isInstrumentOnHub(store.instId)) return null;
      var targetId = effectiveHubInstId();
      var reqSynthId = store.instId;
      var p = transport.getHwSlots(targetId, bankId || '');
      if (!p || typeof p.then !== 'function') return null;
      return p.then(function (dto) {
        if (!dto || typeof dto !== 'object' || dto.error) return null;
        var st = synthStates[reqSynthId];
        var def = SM.SYNTHS[reqSynthId];
        if (!st || !def) return null;
        var storage = st.hubStorage || cloneStorageSummary(def.storage);
        ensureHwMemoryBanksForStorage(st, def, storage, true);
        if (typeof dto.experimental_hw_write_enabled === 'boolean') {
          st.settings.experimental_hw_write = dto.experimental_hw_write_enabled;
        }
        if (Array.isArray(dto.slots)) {
          hydrateHubSlotsIntoState(st, def, storage, dto.slots, false);
        }
        emit();
        return dto;
      });
    }

    function hydrateHubSlotsIntoState(st, def, storage, rawSlots, markScanned) {
      if (!st || !st.hwMemory || !Array.isArray(rawSlots)) return;
      ensureHwMemoryBanksForStorage(st, def, storage, true);
      for (var i = 0; i < rawSlots.length; i++) {
        var r = rawSlots[i];
        if (!r || !r.bank_id || typeof r.slot !== 'number') continue;
        var bank = findBank(storage, r.bank_id);
        var bLabel = bank ? bank.label : r.bank_id;
        var list = st.hwMemory.hubSlotsByBank[r.bank_id];
        if (!list) {
          list = [];
          st.hwMemory.hubSlotsByBank[r.bank_id] = list;
        }
        st.hwMemory.hubHydratedBanks[r.bank_id] = true;
        var found = null;
        for (var j = 0; j < list.length; j++) {
          if (list[j].slot === r.slot) {
            found = list[j];
            break;
          }
        }
        if (found) {
          found.name = typeof r.name === 'string' ? r.name : found.name;
          found.category = typeof r.category === 'string' ? r.category : found.category;
          if (typeof r.writable === 'boolean') found.writable = r.writable;
          if (typeof r.reserved === 'boolean') found.reserved = r.reserved;
          if (r.medium) found.medium = String(r.medium);
          found.scanned = Boolean(markScanned || r.last_scanned_at || r.name);
        } else {
          list.push({
            bank_id: String(r.bank_id),
            bank_label: bLabel,
            slot: r.slot,
            name: typeof r.name === 'string' ? r.name : '',
            category: typeof r.category === 'string' ? r.category : '',
            writable: typeof r.writable === 'boolean' ? r.writable : Boolean(bank && bank.writable),
            reserved: Boolean(r.reserved),
            medium: String(r.medium || (bank ? bank.medium : 'ram')),
            values: [],
            labels: {},
            scanned: Boolean(markScanned || r.last_scanned_at || r.name)
          });
        }
      }
    }

    function syncVaultFromHub(bankId) {
      if (!transport || typeof transport.getVault !== 'function' || !isInstrumentOnHub(store.instId)) return null;
      var targetId = effectiveHubInstId();
      var reqSynthId = store.instId;
      var p = transport.getVault(targetId, bankId ? { bank_id: bankId } : {});
      if (!p || typeof p.then !== 'function') return null;
      return p.then(function (dto) {
        if (!dto || typeof dto !== 'object' || dto.error) return null;
        var st = synthStates[reqSynthId];
        if (!st) return null;
        st.vaultInfo = {
          stats: dto.stats ? cloneObj(dto.stats) : null,
          entries: Array.isArray(dto.entries) ? deepCloneJson(dto.entries) : [],
          loaded: true
        };
        emit();
        return deepCloneJson(st.vaultInfo);
      });
    }

    function syncPatchesFromHub() {
      if (!isInstrumentOnHub(store.instId)) return null;
      var targetId = effectiveHubInstId();
      var reqSynthId = store.instId;
      var p = hubHttpJson('GET', '/v1/instruments/' + encodeURIComponent(targetId) + '/patches');
      if (!p) return null;
      return p.then(function (data) {
        if (!data || !Array.isArray(data.patches)) return null;
        var st = synthStates[reqSynthId];
        var def = SM.SYNTHS && SM.SYNTHS[reqSynthId];
        if (!st || !def) return null;
        for (var i = 0; i < data.patches.length; i++) {
          var dto = data.patches[i];
          if (!dto || !dto.preset_id) continue;
          var existing = null;
          for (var j = 0; j < st.patches.length; j++) {
            if (st.patches[j].id === dto.preset_id) {
              existing = st.patches[j];
              break;
            }
          }
          var vals = paramsMapToValues(dto.params, def, existing ? existing.values : null, st);
          var patchObj = {
            id: String(dto.preset_id),
            name: String(dto.name || 'Untitled'),
            bank: String(dto.source_bank || dto.category || 'Hub Library'),
            tags: Array.isArray(dto.tags) ? cloneArray(dto.tags) : [],
            values: vals,
            labels: dto.custom_labels ? cloneObj(dto.custom_labels) : {},
            hwLink: dto.hw_link ? cloneObj(dto.hw_link) : null,
            isUser: true
          };
          if (existing) {
            existing.name = patchObj.name;
            existing.bank = patchObj.bank;
            existing.tags = patchObj.tags;
            existing.values = patchObj.values;
            existing.labels = patchObj.labels;
            existing.hwLink = patchObj.hwLink;
          } else {
            st.patches.push(patchObj);
            st.customPatches.push(patchObj);
          }
        }
        persistAll();
        emit();
        return data;
      });
    }

    function applyStateSnapshot(msg) {
      if (!msg || typeof msg !== 'object') return;
      if (msg.inst_id) hubInstId = String(msg.inst_id);
      if (typeof msg.inst_slot === 'number') store.instSlot = msg.inst_slot;
      if (typeof msg.schema_hash === 'string') {
        var prevSchema = schemaHash;
        schemaHash = msg.schema_hash;
        if (prevSchema && prevSchema !== schemaHash) {
          fetchSchemaForCurrent();
        }
      }
      if (typeof msg.rev === 'number') rev = msg.rev;
      if (typeof msg.confirmed === 'boolean') store.confirmed = msg.confirmed;
      if (typeof msg.transport_playing === 'boolean') transportPlaying = msg.transport_playing;
      if (msg.active_presets && typeof msg.active_presets === 'object') {
        activePresets = cloneObj(msg.active_presets);
      }
      if (msg.daw_ownership && typeof msg.daw_ownership === 'object') {
        store.dawOwnership = summarizeDawOwnership(msg.daw_ownership);
      }
      if (typeof msg.soft_thru === 'string') {
        softThru = msg.soft_thru;
      }

      var maxPart = currentSynth().parts.length || 16;
      var paramIndices = [];
      var collectMap = function (mapObj) {
        if (!mapObj || typeof mapObj !== 'object') return;
        var pKeys = Object.keys(mapObj);
        for (var i = 0; i < pKeys.length; i++) {
          var pNum = parseInt(pKeys[i], 10);
          if (!isNaN(pNum) && pNum > maxPart) maxPart = pNum;
          var inner = mapObj[pKeys[i]];
          if (inner && typeof inner === 'object') {
            var kKeys = Object.keys(inner);
            for (var j = 0; j < kKeys.length; j++) {
              paramIndices.push(kKeys[j]);
            }
          }
        }
      };
      collectMap(msg.values);
      collectMap(msg.hw_ghost_values);

      allocateDenseStorage(maxPart, paramIndices, msg.confirmed === false);
      hasHydratedFromHub = true;

      if (msg.values && typeof msg.values === 'object') {
        var vpKeys = Object.keys(msg.values);
        for (var vi = 0; vi < vpKeys.length; vi++) {
          var vp = parseInt(vpKeys[vi], 10);
          var vMap = msg.values[vpKeys[vi]];
          if (isNaN(vp) || !vMap || typeof vMap !== 'object') continue;
          var vkKeys = Object.keys(vMap);
          for (var vj = 0; vj < vkKeys.length; vj++) {
            var vIdx = parseInt(vkKeys[vj], 10);
            if (isNaN(vIdx)) continue;
            var vVal = Number(vMap[vkKeys[vj]]);
            var vOff = getDenseOffset(vp, vIdx);
            if (vOff !== -1) {
              store.values[vOff] = vVal;
            }
          }
        }
      }

      if (msg.hw_ghost_values && typeof msg.hw_ghost_values === 'object') {
        var gpKeys = Object.keys(msg.hw_ghost_values);
        for (var gi = 0; gi < gpKeys.length; gi++) {
          var gp = parseInt(gpKeys[gi], 10);
          var gMap = msg.hw_ghost_values[gpKeys[gi]];
          if (isNaN(gp) || !gMap || typeof gMap !== 'object') continue;
          var gkKeys = Object.keys(gMap);
          for (var gj = 0; gj < gkKeys.length; gj++) {
            var gIdx = parseInt(gkKeys[gj], 10);
            if (isNaN(gIdx)) continue;
            var gVal = Number(gMap[gkKeys[gj]]);
            var gOff = getDenseOffset(gp, gIdx);
            if (gOff !== -1) {
              store.ghosts[gOff] = gVal;
              store.hasGhost[gOff] = 1;
            }
          }
        }
      }

      syncBufferFromActivePart();
      var st = currentState();
      st.syncStatus = store.confirmed ? 'Hub Synced' : 'Unconfirmed (1-way)';
      emit();
    }

    function applyParamDelta(frame) {
      if (!frame || frame.instSlot !== store.instSlot) return;
      ensureParamIndexAllocated(frame.paramIndex);
      var off = getDenseOffset(frame.part, frame.paramIndex);
      if (off === -1) return;
      store.values[off] = frame.value;
      if (frame.rev > rev) rev = frame.rev;
      var uiSlot = wireIndexToSlot(frame.paramIndex);
      var slotLimit = getActiveSlotCount();
      if (uiSlot >= 0 && uiSlot < slotLimit) {
        if (frame.part === store.activePart) {
          var st = currentState();
          st.buffers[st.activeAB].values[uiSlot] = frame.value;
        }
      }
      emit();
    }

    function applyGhostUpdate(frame) {
      if (!frame || frame.instSlot !== store.instSlot) return;
      ensureParamIndexAllocated(frame.paramIndex);
      var off = getDenseOffset(frame.part, frame.paramIndex);
      if (off === -1) return;
      store.ghosts[off] = frame.value;
      store.hasGhost[off] = 1;
      emit();
    }

    function applyUnconfirmed(frame) {
      if (!frame || frame.instSlot !== store.instSlot) return;
      ensureParamIndexAllocated(frame.paramIndex);
      var off = getDenseOffset(frame.part, frame.paramIndex);
      if (off === -1) return;
      store.unconfirmed[off] = 1;
      store.confirmed = false;
      if (!frame.echoSuppressed) {
        store.values[off] = frame.value;
        if (frame.rev > rev) rev = frame.rev;
        var uiSlot = wireIndexToSlot(frame.paramIndex);
        var slotLimit = getActiveSlotCount();
        if (uiSlot >= 0 && uiSlot < slotLimit && frame.part === store.activePart) {
          var st = currentState();
          st.buffers[st.activeAB].values[uiSlot] = frame.value;
        }
      }
      emit();
    }

    function applyHwActivity(msg) {
      if (!msg || typeof msg !== 'object') return;
      if (msg.origin && String(msg.origin).toLowerCase() === 'daw') return;
      if (!followHwTouch) return;
      if (transport && transport.hasActiveDrag()) return;
      var now = Date.now();
      if (lastFollowSwitchMs > 0 && (now - lastFollowSwitchMs) < FOLLOW_DEBOUNCE_MS) {
        return;
      }

      var targetHubId = String(msg.inst_id || '');
      var matchedEntry = null;
      var matchedProfile = '';
      for (var i = 0; i < hubInstruments.length; i++) {
        if (hubInstruments[i] && hubInstruments[i].inst_id === targetHubId) {
          matchedEntry = hubInstruments[i];
          matchedProfile = hubInstruments[i].profile_id || '';
          break;
        }
      }
      if (matchedEntry) {
        ensureHubInstrumentRegistered(matchedEntry);
      }
      var localId = mapHubInstToLocalSynth(targetHubId, matchedProfile);
      var changed = false;

      if (localId && SM.SYNTHS[localId] && localId !== store.instId) {
        lastFollowSwitchMs = now;
        store.instId = localId;
        hubInstId = targetHubId;
        store.instSlot = typeof msg.inst_slot === 'number' ? msg.inst_slot : synthSlotForId(localId);
        learnMode = false;
        learnTargetIndex = -1;
        var def = currentSynth();
        if (layoutId === 'hardware_map' && !store.hasHardwarePanel(localId) && !hasBindingsFor(localId)) {
          layoutId = 'custom_grid';
        }
        hasHydratedFromHub = false;
        currentState().wireMaps = buildDefaultWireMaps(def);
        syncTypedArraysFromState();
        changed = true;
        if (transport) transport.sendSubscribe(effectiveHubInstId(), followHwTouch);
        fetchSchemaForCurrent();
        fetchPanelsForCurrent();
        setToast('Following ' + def.shortName);
      } else if (targetHubId && targetHubId !== hubInstId) {
        lastFollowSwitchMs = now;
        hubInstId = targetHubId;
        if (typeof msg.inst_slot === 'number') store.instSlot = msg.inst_slot;
        changed = true;
        if (transport) transport.sendSubscribe(effectiveHubInstId(), followHwTouch);
        fetchSchemaForCurrent();
        fetchPanelsForCurrent();
      }

      if (typeof msg.part === 'number' && msg.part >= 1 && msg.part <= store.partCount) {
        var st = currentState();
        if (st.activePart !== msg.part) {
          st.activePart = msg.part;
          store.activePart = msg.part;
          if (hasHydratedFromHub) syncBufferFromActivePart();
          changed = true;
        }
      }
      if (changed) emit();
    }

    function applyRemoteRename(msg) {
      if (!msg || typeof msg !== 'object') return;
      var st = currentState();
      var slotLimit = getActiveSlotCount();
      var changed = false;
      if (msg.type === 'control_rename') {
        var uiSlot = -1;
        if (msg.param_id) {
          uiSlot = paramIdToSlot(String(msg.param_id));
        }
        if (uiSlot === -1 && typeof msg.param_index === 'number') {
          var mapped = wireIndexToSlot(msg.param_index);
          uiSlot = mapped !== -1 ? mapped : (msg.param_index >= 0 && msg.param_index < slotLimit ? msg.param_index : -1);
        }
        if (uiSlot === -1 && typeof msg.slot === 'number' && msg.slot >= 0 && msg.slot < slotLimit) {
          uiSlot = msg.slot;
        }
        var nextLabel = typeof msg.label === 'string' ? msg.label : '';
        if (uiSlot >= 0 && uiSlot < slotLimit && nextLabel) {
          var clean = nextLabel.slice(0, 28);
          st.buffers[st.activeAB].labels[uiSlot] = clean;
          recordBroadcast(uiSlot, clean);
          changed = true;
        }
      } else if (msg.type === 'automation_map_update' && Array.isArray(msg.slots)) {
        for (var i = 0; i < msg.slots.length; i++) {
          var s = msg.slots[i];
          if (!s || !s.host_label) continue;
          var targetSlot = s.param_id ? paramIdToSlot(String(s.param_id)) : -1;
          if (targetSlot === -1 && typeof s.slot === 'number') {
            var m2 = wireIndexToSlot(s.slot);
            targetSlot = m2 !== -1 ? m2 : (s.slot >= 0 && s.slot < slotLimit ? s.slot : -1);
          }
          if (targetSlot >= 0 && targetSlot < slotLimit) {
            var sl = String(s.host_label).slice(0, 28);
            st.buffers[st.activeAB].labels[targetSlot] = sl;
            recordBroadcast(targetSlot, sl);
            changed = true;
          }
        }
      }
      if (changed) emit();
    }

    function upsertPageBindingOnState(st, pageId, controlId, paramId, opts) {
      var o = opts || {};
      var pId = normalizeControllerPage(pageId || st.controllerMap.activePage);
      var cId = sanitizeIdToken(controlId, 'enc_01');
      var prm = sanitizeCleanRoomString(paramId);
      if (!cId || !prm) return null;
      var list = st.controllerMap.pages[pId];
      if (!Array.isArray(list)) {
        list = [];
        st.controllerMap.pages[pId] = list;
      }
      var maxP = getMaxPartForState(st, currentSynth());
      var partTarget = normalizePartTarget(o.part_target, maxP);
      var entry = {
        control: cId,
        param: sanitizeIdToken(prm, 'param'),
        part_target: partTarget
      };
      if (o.takeover) {
        entry.takeover = normalizeTakeoverMode(o.takeover);
      }
      var replaced = false;
      for (var i = 0; i < list.length; i++) {
        if (list[i].control === cId) {
          list[i] = entry;
          replaced = true;
          break;
        }
      }
      if (!replaced) {
        list.push(entry);
      }
      return entry;
    }

    function findTemplateControlForCcOrSlot(tmpl, cc, uiSlot) {
      var controls = (tmpl && Array.isArray(tmpl.controls)) ? tmpl.controls : CONTROLLER_TEMPLATES.twister.controls;
      var i;
      if (typeof cc === 'number' && !isNaN(cc)) {
        for (i = 0; i < controls.length; i++) {
          if (controls[i].cc === cc) return controls[i].id;
        }
      }
      if (typeof uiSlot === 'number' && uiSlot >= 0 && controls.length > 0) {
        return controls[uiSlot % controls.length].id;
      }
      return controls[0] ? controls[0].id : 'enc_01';
    }

    function applyControllerActivity(msg) {
      if (!msg || typeof msg !== 'object') return false;
      var ctrlBoxId = msg.controller_id ? String(msg.controller_id) : (msg.controller ? String(msg.controller) : '');
      var physCtrlId = msg.control_id ? String(msg.control_id) : (msg.control ? String(msg.control) : '');
      var cc = (typeof msg.cc === 'number' && !isNaN(msg.cc)) ? clamp(msg.cc, 0, 127) : null;
      var ch = (typeof msg.channel === 'number' && !isNaN(msg.channel)) ? clamp(msg.channel, 1, 16) : 1;
      var nrpn = (typeof msg.nrpn === 'number' && !isNaN(msg.nrpn)) ? clamp(msg.nrpn, 0, 16383) : null;
      var rawVal = (typeof msg.raw_value === 'number' && !isNaN(msg.raw_value))
        ? msg.raw_value
        : ((typeof msg.value === 'number' && !isNaN(msg.value)) ? msg.value : null);

      lastControllerActivity = {
        controller_id: ctrlBoxId,
        control_id: physCtrlId,
        channel: ch,
        cc: cc,
        nrpn: nrpn,
        raw_value: rawVal,
        encoding: msg.encoding ? String(msg.encoding) : '',
        ts: Date.now()
      };

      if (!learnMode) {
        emit();
        return false;
      }

      var st = currentState();
      if (ctrlBoxId) {
        var matchedKey = matchControllerTemplateKey(ctrlBoxId);
        if (
          ctrlBoxId.toLowerCase().indexOf('twister') !== -1 ||
          ctrlBoxId.toLowerCase().indexOf('beatstep') !== -1 ||
          ctrlBoxId.toLowerCase().indexOf('launch') !== -1 ||
          ctrlBoxId.toLowerCase().indexOf('lcxl') !== -1
        ) {
          st.controllerMap.templateKey = matchedKey;
        }
        st.controllerMap.controllerId = sanitizeIdToken(ctrlBoxId, CONTROLLER_TEMPLATES[st.controllerMap.templateKey].controller_id);
      }

      var targetSlot = learnTargetIndex;
      var targetParam = learnTargetParamId;
      if (!targetParam && targetSlot >= 0 && targetSlot < getActiveSlotCount()) {
        targetParam = slotToParamId(targetSlot);
      } else if (targetParam && targetSlot < 0) {
        targetSlot = paramIdToSlot(targetParam);
      }

      if (!targetParam) {
        emit();
        return false;
      }

      var tmpl = CONTROLLER_TEMPLATES[st.controllerMap.templateKey] || CONTROLLER_TEMPLATES.twister;
      var resolvedControlId = physCtrlId
        ? sanitizeIdToken(physCtrlId, 'enc_01')
        : findTemplateControlForCcOrSlot(tmpl, cc, targetSlot);
      var activePage = st.controllerMap.activePage || 'A';

      upsertPageBindingOnState(st, activePage, resolvedControlId, targetParam, { part_target: 'active' });
      if (cc !== null && targetSlot >= 0 && targetSlot < getActiveSlotCount()) {
        st.bindings[targetSlot] = cc;
      }

      var friendlyLabel = targetSlot >= 0 ? store.getControlName(targetSlot) : targetParam;
      persistAll();
      setToast('Learned ' + resolvedControlId + ' → ' + friendlyLabel + ' (Page ' + activePage + ')');
      emit();
      return true;
    }

    /* Wire up single Transport adapter (zero duplicate WebSocket code in store.js) */
    var transport = (typeof T.createTransport === 'function')
      ? T.createTransport({
          getParamMeta: function (wireIdx, instSlot) {
            var sid = resolveLocalSynthForSlot(instSlot);
            var mMap = paramMetaBySynth[sid] || seedDefaultParamMetaForSynth(sid);
            return (mMap && mMap[wireIdx]) ? mMap[wireIdx] : null;
          },
          onStatus: function (status) {
            if (status.wsStatus === 'unauthorized') {
              setToast('Hub pairing required — open Settings', { kind: 'warn' });
            }
            emit();
          },
          onWelcome: function (msg) {
            if (typeof msg.ui_bundle_hash === 'string') {
              if (uiBundleHash && uiBundleHash !== msg.ui_bundle_hash) {
                bundleUpdateAvailable = true;
              }
              uiBundleHash = msg.ui_bundle_hash;
            }
            if (typeof msg.soft_thru === 'string') {
              softThru = msg.soft_thru;
            }
            if (Array.isArray(msg.instruments)) {
              hubInstruments = cloneArray(msg.instruments);
              var i;
              for (i = 0; i < hubInstruments.length; i++) {
                if (hubInstruments[i]) {
                  ensureHubInstrumentRegistered(hubInstruments[i]);
                }
              }
              var chosen = null;
              if (hubInstId) {
                for (i = 0; i < hubInstruments.length; i++) {
                  if (hubInstruments[i] && hubInstruments[i].inst_id === hubInstId) {
                    chosen = hubInstruments[i];
                    break;
                  }
                }
              }
              if (!chosen) {
                for (i = 0; i < hubInstruments.length; i++) {
                  if (hubInstruments[i] && mapHubInstToLocalSynth(hubInstruments[i].inst_id, hubInstruments[i].profile_id) === store.instId) {
                    chosen = hubInstruments[i];
                    break;
                  }
                }
              }
              if (!chosen && hubInstruments.length > 0 && hubInstruments[0]) {
                chosen = hubInstruments[0];
              }
              if (chosen) {
                var mappedLocal = ensureHubInstrumentRegistered(chosen) || mapHubInstToLocalSynth(chosen.inst_id, chosen.profile_id);
                hubInstId = chosen.inst_id || hubInstId;
                if (typeof chosen.inst_slot === 'number') store.instSlot = chosen.inst_slot;
                if (typeof chosen.two_way === 'boolean') store.confirmed = chosen.two_way;
                if (typeof chosen.schema_hash === 'string') schemaHash = chosen.schema_hash;
                if (typeof chosen.soft_thru === 'string') softThru = chosen.soft_thru;
                if (mappedLocal && SM.SYNTHS[mappedLocal] && mappedLocal !== store.instId) {
                  store.instId = mappedLocal;
                  if (openDevices.indexOf(mappedLocal) === -1) {
                    openDevices.push(mappedLocal);
                  }
                  syncTypedArraysFromState();
                }
              }
            }
            fetchAllPanelsFromHub();
            if (isInstrumentOnHub(store.instId)) {
              transport.sendSubscribe(effectiveHubInstId(), followHwTouch);
              fetchSchemaForCurrent();
              fetchPanelsForCurrent();
              syncSettingsFromHub();
              syncBridgeConfigFromHub();
              syncOverlaysFromHub();
              syncPatchesFromHub();
              syncHwSlotsFromHub();
              syncVaultFromHub();
            }
            syncMidiPortsFromHub();
            syncPairingFromHub();
            setToast('Connected to Desktop Hub');
            emit();
          },
          onSnapshot: applyStateSnapshot,
          onParamDelta: applyParamDelta,
          onGhostUpdate: applyGhostUpdate,
          onUnconfirmed: applyUnconfirmed,
          onHwActivity: applyHwActivity,
          onPresetResults: function (msg) {
            hubPresetResults = Array.isArray(msg.hits) ? cloneArray(msg.hits) : [];
            emit();
          },
          onRecallProgress: function (msg) {
            recallProgress = {
              seq: msg.seq,
              inst_id: msg.inst_id || effectiveHubInstId(),
              tier: msg.tier || 'tier2b_scratch_slots',
              parts_done: Number(msg.parts_done || 0),
              parts_total: Number(msg.parts_total || 0),
              bytes_sent: Number(msg.bytes_sent || 0),
              eta_ms: Number(msg.eta_ms || 0),
              cancelable: msg.cancelable !== false,
              ts: Date.now()
            };
            emit();
          },
          onRecallResult: function (msg) {
            recallProgress = null;
            var stText = msg.status || 'ok';
            var bytesText = typeof msg.bytes_sent === 'number' ? (' · ' + msg.bytes_sent + ' B') : '';
            setToast('Recall ' + stText + bytesText);
            emit();
          },
          onTransportState: function (msg) {
            if (typeof msg.playing === 'boolean') transportPlaying = msg.playing;
            emit();
          },
          onBroadcastRemote: applyRemoteRename,
          onControllerActivity: applyControllerActivity,
          onError: function (msg, errText) {
            setToast(errText);
            emit();
          }
        })
      : null;

    if (layoutId === 'hardware_map' && !currentSynth().hasHardwareMap && !hasBindingsFor(store.instId)) {
      layoutId = 'custom_grid';
    }
    syncTypedArraysFromState();

    var autoWsUrl = (typeof T.resolveAutoWsUrl === 'function')
      ? T.resolveAutoWsUrl(Boolean(initialToken))
      : null;
    if (transport && autoWsUrl) {
      transport.connect({
        mode: 'hub',
        wsUrl: autoWsUrl,
        token: initialToken,
        instId: effectiveHubInstId(),
        followHwTouch: followHwTouch
      });
    }

    /* -------------------- StageHost Core Methods -------------------- */

    store.getWireIndex = function (uiSlot) {
      return slotToWireIndex(uiSlot);
    };

    store.getWireParamId = function (uiSlot) {
      return slotToParamId(uiSlot);
    };

    store.getParamSlotByKey = function (paramKey) {
      return paramIdToSlot(paramKey);
    };

    store.getParamSpec = function (slotOrKey) {
      var uiSlot = -1;
      if (typeof slotOrKey === 'number' && !isNaN(slotOrKey)) {
        uiSlot = slotOrKey;
      } else if (slotOrKey !== null && slotOrKey !== undefined && slotOrKey !== '') {
        uiSlot = paramIdToSlot(String(slotOrKey));
      }
      var st = currentState();
      var def = currentSynth();
      if (uiSlot < 0) {
        var keyMeta = (st && st.schemaParamsByKey && slotOrKey) ? st.schemaParamsByKey[String(slotOrKey)] : null;
        if (!keyMeta) return null;
        return {
          index: -1,
          wireIndex: keyMeta.wireIndex,
          id: keyMeta.id,
          key: keyMeta.id,
          label: keyMeta.label || keyMeta.id,
          defaultLabel: keyMeta.label || keyMeta.id,
          min: keyMeta.min,
          max: keyMeta.max,
          defaultValue: keyMeta.defaultValue,
          signed: keyMeta.signed,
          value_type: keyMeta.value_type,
          enum_values: keyMeta.enum_values ? cloneArray(keyMeta.enum_values) : null,
          unit: keyMeta.unit || '',
          cc: keyMeta.fast_path_cc,
          role: 'tone'
        };
      }
      var ctrl = (def && def.controls) ? def.controls[uiSlot] : null;
      var wireIdx = slotToWireIndex(uiSlot);
      var pMap = currentParamMetaMap();
      var sp = (st && st.schemaParamsBySlot && st.schemaParamsBySlot[uiSlot]) || pMap[wireIdx] || null;
      if (!ctrl && !sp) return null;
      var minVal = (sp && typeof sp.min === 'number') ? sp.min : ((ctrl && typeof ctrl.min === 'number') ? ctrl.min : 0);
      var maxVal = (sp && typeof sp.max === 'number') ? sp.max : ((ctrl && typeof ctrl.max === 'number') ? ctrl.max : 127);
      var defVal = (ctrl && typeof ctrl.defaultValue === 'number') ? ctrl.defaultValue : ((sp && typeof sp.defaultValue === 'number') ? sp.defaultValue : minVal);
      var defLabel = (ctrl && ctrl.defaultLabel) ? ctrl.defaultLabel : ((sp && sp.label) ? sp.label : ('Param ' + (uiSlot + 1)));
      var pId = (sp && sp.id) ? sp.id : ((ctrl && (ctrl.wireParamId || ctrl.key)) || String(uiSlot));
      var pKey = (ctrl && ctrl.key) ? ctrl.key : pId;
      return {
        index: uiSlot,
        wireIndex: wireIdx,
        id: pId,
        key: pKey,
        wireParamId: (ctrl && ctrl.wireParamId) ? ctrl.wireParamId : pId,
        label: store.getControlName(uiSlot),
        defaultLabel: defLabel,
        addr: (ctrl && ctrl.addr) ? ctrl.addr : (sp && typeof sp.fast_path_cc === 'number' ? ('CC ' + sp.fast_path_cc) : ''),
        min: minVal,
        max: maxVal,
        defaultValue: defVal,
        signed: Boolean(minVal < 0 || (sp && sp.signed)),
        value_type: (sp && sp.value_type) || (ctrl && ctrl.valueType) || 'int',
        enum_values: (sp && Array.isArray(sp.enum_values)) ? cloneArray(sp.enum_values) : ((ctrl && Array.isArray(ctrl.enumValues)) ? cloneArray(ctrl.enumValues) : null),
        unit: (ctrl && ctrl.unit) ? ctrl.unit : ((sp && sp.unit) ? sp.unit : ''),
        cc: (ctrl && ctrl.cc !== undefined) ? ctrl.cc : ((sp && typeof sp.fast_path_cc === 'number') ? sp.fast_path_cc : null),
        role: (ctrl && ctrl.role) ? ctrl.role : 'tone',
        modAmt: (ctrl && typeof ctrl.modAmt === 'number') ? ctrl.modAmt : 0
      };
    };

    store.getParamValueByKey = function (paramKey) {
      var uiSlot = paramIdToSlot(paramKey);
      if (uiSlot < 0) return 0;
      return store.getParamValue(uiSlot);
    };

    store.setParamByKey = function (part, paramKey, val) {
      var uiSlot = paramIdToSlot(paramKey);
      if (uiSlot < 0) return false;
      store.setParam(part, uiSlot, val);
      return true;
    };

    store.listPanels = function (synthId) {
      var id = synthId || store.instId;
      var def = (SM.SYNTHS && id) ? SM.SYNTHS[id] : null;
      var byId = {};
      var order = [];
      var officialIds = {};

      function upsert(raw, fallbackSource) {
        if (!raw || typeof raw !== 'object') return;
        var pid = String(raw.id || (id + '.default'));
        var copy = deepCloneJson(raw);
        var src = copy._source || fallbackSource || 'panel_file';
        if (src === 'panel_file') {
          officialIds[pid] = true;
        }
        copy._source = src;
        if (src === 'ui_view' && copy.has_official_base === undefined) {
          copy.has_official_base = Boolean(officialIds[pid]);
        }
        if (byId[pid] === undefined) {
          order.push(pid);
        }
        byId[pid] = copy;
      }

      var officials = getOfficialPanelsFor(id);
      for (var ofi = 0; ofi < officials.length; ofi++) {
        upsert(officials[ofi], 'panel_file');
      }

      var hubList = hubPanelsBySynth[id];
      if (Array.isArray(hubList)) {
        for (var hi = 0; hi < hubList.length; hi++) {
          upsert(hubList[hi], hubList[hi] && hubList[hi]._source ? hubList[hi]._source : 'panel_file');
        }
      }

      var runtimePanel = panelSpecs[id] || (def && def.profileId && panelSpecs[def.profileId]) || null;
      if (runtimePanel) {
        upsert(runtimePanel, runtimePanel._source || 'ui_view');
      }

      var userMap = userPanelsBySynth[id];
      if (userMap && typeof userMap === 'object') {
        var uKeys = Object.keys(userMap);
        for (var ui = 0; ui < uKeys.length; ui++) {
          var up = userMap[uKeys[ui]];
          if (up && typeof up === 'object') {
            upsert(up, 'ui_view');
          }
        }
      }

      var out = [];
      for (var oi = 0; oi < order.length; oi++) {
        out.push(byId[order[oi]]);
      }
      return out;
    };

    store.getActivePanelId = function (synthId) {
      var id = synthId || store.instId;
      var list = store.listPanels(id);
      var chosen = activePanelIdsBySynth[id];
      if (chosen) {
        for (var i = 0; i < list.length; i++) {
          if (list[i] && list[i].id === chosen) return chosen;
        }
      }
      /* Prefer user override if present, else first */
      for (var j = 0; j < list.length; j++) {
        if (list[j] && list[j]._source === 'ui_view' && list[j].has_official_base) return list[j].id;
      }
      return list.length > 0 ? String(list[0].id || '') : '';
    };

    store.setActivePanelId = function (synthId, panelId) {
      var id = synthId || store.instId;
      if (!panelId) return false;
      activePanelIdsBySynth[id] = String(panelId);
      persistAll();
      emit();
      return true;
    };

    store.getPanel = function (synthId) {
      var id = synthId || store.instId;
      var list = store.listPanels(id);
      if (!list.length) return null;
      var activeId = store.getActivePanelId(id);
      for (var i = 0; i < list.length; i++) {
        if (list[i] && list[i].id === activeId) return list[i];
      }
      return list[0];
    };

    store.registerPanel = function (synthId, panelSpec) {
      if (!synthId || !panelSpec || typeof panelSpec !== 'object') return false;
      var sid = String(synthId);
      panelSpecs[sid] = panelSpec;
      if (panelSpec.profile_id) {
        panelSpecs[String(panelSpec.profile_id)] = panelSpec;
      }
      if (panelSpec.id) {
        activePanelIdsBySynth[sid] = String(panelSpec.id);
      }
      emit();
      return true;
    };

    store.saveUserPanel = function (synthId, panelSpec) {
      var sid = synthId || store.instId;
      if (!panelSpec || typeof panelSpec !== 'object' || !panelSpec.id) {
        return { ok: false, error: 'Panel specification requires an id.' };
      }
      var pid = String(panelSpec.id);
      if (isForbiddenKey(pid)) {
        return { ok: false, error: 'Invalid panel id.' };
      }
      var clean = stripInternalPanelMeta(panelSpec);
      var valRep = validatePanelSpecForStore(clean);
      if (!valRep.valid) {
        var firstErr = (valRep.errors && valRep.errors[0] && valRep.errors[0].message) || 'Invalid panel specification.';
        return { ok: false, error: firstErr, validation: valRep };
      }
      var officials = getOfficialPanelsFor(sid);
      var hasBase = false;
      for (var oi = 0; oi < officials.length; oi++) {
        if (officials[oi] && officials[oi].id === pid) {
          hasBase = true;
          break;
        }
      }
      var hubList = hubPanelsBySynth[sid];
      if (!hasBase && Array.isArray(hubList)) {
        for (var i = 0; i < hubList.length; i++) {
          if (hubList[i] && hubList[i].id === pid && hubList[i]._source !== 'ui_view') {
            hasBase = true;
            break;
          }
        }
      }

      if (!userPanelsBySynth[sid] || typeof userPanelsBySynth[sid] !== 'object') {
        userPanelsBySynth[sid] = {};
      }
      var stored = deepCloneJson(clean);
      stored._source = 'ui_view';
      stored.has_official_base = hasBase;
      userPanelsBySynth[sid][pid] = stored;
      panelSpecs[sid] = stored;
      activePanelIdsBySynth[sid] = pid;

      var hubSync = isHubConnected();
      var req = null;
      if (hubSync) {
        req = hubHttpJson(
          'PUT',
          '/v1/instruments/' + encodeURIComponent(effectiveHubInstId()) + '/panels/' + encodeURIComponent(pid),
          { panel: clean, set_default: true }
        );
      }
      persistAll();
      setToast('Saved layout "' + (clean.name || pid) + '"' + (hubSync ? ' (syncing to Hub)' : ' (local)'));
      emit();
      return { ok: true, panel_id: pid, saved_local: true, hub_sync: hubSync, panel: stored, request: req };
    };

    store.deleteUserPanel = function (synthId, panelId) {
      var sid = synthId || store.instId;
      var pid = String(panelId || '');
      if (!pid) return { ok: false, error: 'Missing panel_id.' };
      var deletedLocal = false;
      if (userPanelsBySynth[sid] && userPanelsBySynth[sid][pid]) {
        delete userPanelsBySynth[sid][pid];
        deletedLocal = true;
      }
      if (Array.isArray(hubPanelsBySynth[sid])) {
        var nextHub = [];
        for (var i = 0; i < hubPanelsBySynth[sid].length; i++) {
          var hp = hubPanelsBySynth[sid][i];
          if (hp && hp.id === pid && hp._source === 'ui_view') {
            deletedLocal = true;
            continue;
          }
          nextHub.push(hp);
        }
        hubPanelsBySynth[sid] = nextHub;
      }
      if (panelSpecs[sid] && panelSpecs[sid].id === pid && panelSpecs[sid]._source === 'ui_view') {
        delete panelSpecs[sid];
      }
      var official = getOfficialPanelFor(sid);
      if (activePanelIdsBySynth[sid] === pid) {
        if (official && official.id) {
          activePanelIdsBySynth[sid] = official.id;
        } else {
          delete activePanelIdsBySynth[sid];
        }
      }
      var hubSync = isHubConnected();
      var req = null;
      if (hubSync) {
        req = hubHttpJson(
          'DELETE',
          '/v1/instruments/' + encodeURIComponent(effectiveHubInstId()) + '/panels/' + encodeURIComponent(pid)
        );
      }
      persistAll();
      setToast(deletedLocal ? 'Reset layout to official base' : 'Layout removed');
      emit();
      return { ok: true, deleted: true, deleted_local: deletedLocal, panel_id: pid, hub_sync: hubSync, request: req };
    };

    store.beginGesture = function (part, uiSlot) {
      if (uiSlot < 0) return;
      var p = part != null ? part : currentState().activePart;
      var wireIdx = slotToWireIndex(uiSlot);
      var wireId = slotToParamId(uiSlot);
      activeUiGestures[p + ':' + uiSlot] = true;
      pushUndoSnapshot();
      if (transport && (!isHubConnected() || isInstrumentOnHub(store.instId))) {
        transport.sendGestureBegin(effectiveHubInstId(), p, wireId, store.instSlot, wireIdx);
      }
    };

    store.setParam = function (part, uiSlot, rawValue) {
      if (uiSlot < 0) return;
      var st = currentState();
      var p = part != null ? part : st.activePart;
      var wireIdx = slotToWireIndex(uiSlot);
      var rng = getParamRangeForSlot(uiSlot, wireIdx);
      var clamped = clamp(rawValue, rng.min, rng.max);
      ensureParamIndexAllocated(wireIdx);
      var wireOff = getDenseOffset(p, wireIdx);
      if (wireOff !== -1) {
        store.values[wireOff] = clamped;
      }
      if (uiSlot < getActiveSlotCount() && p === st.activePart) {
        st.buffers[st.activeAB].values[uiSlot] = clamped;
      }
      st.dirty = true;
      st.syncStatus = currentSynth().oneWay ? 'Modified (Send to Hardware)' : 'Live Edit';
      sendParam(p, wireIdx, clamped);
    };

    store.endGesture = function (part, uiSlot, finalValue) {
      if (uiSlot < 0) return;
      var st = currentState();
      var p = part != null ? part : st.activePart;
      var wireIdx = slotToWireIndex(uiSlot);
      var wireId = slotToParamId(uiSlot);
      var rng = getParamRangeForSlot(uiSlot, wireIdx);
      var clamped = clamp(finalValue, rng.min, rng.max);
      ensureParamIndexAllocated(wireIdx);
      var wireOff = getDenseOffset(p, wireIdx);
      if (wireOff !== -1) {
        store.values[wireOff] = clamped;
      }
      if (uiSlot < getActiveSlotCount() && p === st.activePart) {
        st.buffers[st.activeAB].values[uiSlot] = clamped;
      }
      st.dirty = true;
      delete activeUiGestures[p + ':' + uiSlot];
      sendParam(p, wireIdx, clamped, { immediate: true });
      if (transport && (!isHubConnected() || isInstrumentOnHub(store.instId))) {
        transport.sendGestureEnd(effectiveHubInstId(), p, wireId, clamped, store.instSlot, wireIdx);
      }
      emit();
    };

    store.hasActiveGesture = function () {
      if (Object.keys(activeUiGestures).length > 0) return true;
      if (transport && typeof transport.hasActiveDrag === 'function' && transport.hasActiveDrag()) return true;
      return false;
    };

    store.isInstrumentOnHub = isInstrumentOnHub;

    store.hasHardwarePanel = function (synthId) {
      var sid = synthId || store.instId;
      var def = SM.SYNTHS && SM.SYNTHS[sid];
      if (def && def.hasHardwareMap) return true;
      if (synthStates[sid] && synthStates[sid].hasHubPanels) return true;
      return store.listPanels(sid).length > 0;
    };

    store.getSchemaParameters = function (synthId) {
      var sid = synthId || store.instId;
      var st = synthStates[sid];
      var def = SM.SYNTHS && SM.SYNTHS[sid];
      var out = [];
      var seen = {};
      var i;
      if (def && Array.isArray(def.controls)) {
        for (i = 0; i < def.controls.length; i++) {
          var c = def.controls[i];
          if (!c) continue;
          var cid = String(c.wireParamId || c.key || '');
          if (!cid || seen[cid]) continue;
          seen[cid] = true;
          var sp = (st && st.schemaParamsBySlot && st.schemaParamsBySlot[c.index]) || null;
          out.push({
            id: cid,
            key: c.key || cid,
            index: c.index,
            wireIndex: typeof c.wireIndex === 'number' ? c.wireIndex : c.index,
            label: (sp && sp.label) || c.defaultLabel || cid,
            min: (sp && typeof sp.min === 'number') ? sp.min : (typeof c.min === 'number' ? c.min : 0),
            max: (sp && typeof sp.max === 'number') ? sp.max : (typeof c.max === 'number' ? c.max : 127),
            enum_values: (sp && Array.isArray(sp.enum_values)) ? cloneArray(sp.enum_values) : (Array.isArray(c.enumValues) ? cloneArray(c.enumValues) : null),
            unit: (c.unit || (sp && sp.unit)) || ''
          });
        }
      }
      if (st && Array.isArray(st.schemaParamList)) {
        for (i = 0; i < st.schemaParamList.length; i++) {
          var p = st.schemaParamList[i];
          if (!p || !p.id || seen[p.id]) continue;
          seen[p.id] = true;
          var slot = (st.wireMaps && st.wireMaps.paramIdToUiSlot && st.wireMaps.paramIdToUiSlot[p.id] !== undefined)
            ? st.wireMaps.paramIdToUiSlot[p.id]
            : -1;
          out.push({
            id: String(p.id),
            key: String(p.id),
            index: slot,
            wireIndex: p.wireIndex,
            label: p.label || p.id,
            min: p.min,
            max: p.max,
            enum_values: p.enum_values ? cloneArray(p.enum_values) : null,
            unit: p.unit || ''
          });
        }
      }
      return out;
    };

    store.getEffectiveControls = function (synthId, opts) {
      var sid = synthId || store.instId;
      var st = synthStates[sid];
      var def = SM.SYNTHS && SM.SYNTHS[sid];
      var o = opts || {};
      var base = (def && Array.isArray(def.controls)) ? def.controls.slice() : [];
      if (o.includeExtra === false || !st || !Array.isArray(st.extraSchemaControls) || !st.extraSchemaControls.length) {
        return base;
      }
      return base.concat(st.extraSchemaControls);
    };

    store.getPartCount = function () {
      return getMaxPartForState(currentState(), currentSynth());
    };

    store.setPart = function (part) {
      var def = currentSynth();
      var st = currentState();
      var maxParts = getMaxPartForState(st, def);
      var p = clamp(part, 1, Math.max(maxParts, store.partCount));
      if (st.activePart === p) return;
      st.activePart = p;
      store.activePart = p;
      if (hasHydratedFromHub) {
        syncBufferFromActivePart();
      } else {
        syncTypedArraysFromState();
      }
      emit();
    };

    store.setLayer = function (layer) {
      var def = currentSynth();
      var st = currentState();
      if (!def.layers.length) return;
      if (st.activeLayer === layer) return;
      st.activeLayer = layer;
      store.activeLayer = layer;
      emit();
    };

    store.pushSnapshot = function () {
      var st = currentState();
      var def = currentSynth();
      var buf = st.buffers[st.activeAB];
      var count = getBaseControlCount();
      for (var uiSlot = 0; uiSlot < count; uiSlot++) {
        var wireIdx = slotToWireIndex(uiSlot);
        sendParam(st.activePart, wireIdx, buf.values[uiSlot], { immediate: true });
      }
      if (transport) {
        transport.sendSnapshotPush(effectiveHubInstId(), st.activePart);
      }
      st.syncStatus = def.oneWay ? 'Sent to Hardware' : 'Synced';
      setToast('Sent ' + def.shortName + ' snapshot (' + buf.values.length + ' controls)');
      emit();
    };

    store.openUtility = function (tab) {
      patchDrawerOpen = false;
      screen = 'utility';
      if (tab === 'setup' || tab === 'settings' || tab === 'patches' || tab === 'synths' || tab === 'diagnostics') {
        utilityTab = tab;
      }
      emit();
    };

    store.isPatchDrawerOpen = function () {
      return Boolean(patchDrawerOpen);
    };

    store.getPatchDrawerSubTab = function () {
      return patchDrawerSubTab;
    };

    store.openPatchDrawer = function (subTab) {
      patchDrawerOpen = true;
      if (subTab === 'library' || subTab === 'hw') {
        patchDrawerSubTab = subTab;
      }
      if (screen === 'utility') {
        screen = 'main';
      }
      emit();
    };

    store.closePatchDrawer = function () {
      if (!patchDrawerOpen) return;
      patchDrawerOpen = false;
      emit();
    };

    store.togglePatchDrawer = function (subTab) {
      if (patchDrawerOpen) {
        patchDrawerOpen = false;
      } else {
        patchDrawerOpen = true;
        if (subTab === 'library' || subTab === 'hw') {
          patchDrawerSubTab = subTab;
        }
        if (screen === 'utility') {
          screen = 'main';
        }
      }
      emit();
    };

    /* -------------------- Hub Transport & U2 Controls -------------------- */

    store.connectHub = function (nextWsUrl, nextToken) {
      if (!transport) return;
      setToast('Connecting to Hub...');
      transport.connect({
        mode: 'hub',
        wsUrl: nextWsUrl || transport.getStatus().wsUrl || DEFAULT_WS_URL,
        token: nextToken,
        instId: effectiveHubInstId(),
        followHwTouch: followHwTouch
      });
      emit();
    };

    store.disconnectHub = function () {
      if (transport) transport.disconnect();
      recallProgress = null;
      hasHydratedFromHub = false;
      pairingInfo = null;
      midiPorts = {
        inputs: [],
        outputs: [],
        active_in: null,
        active_out: null,
        virtual_port: '',
        mock_mode: true,
        loaded: false
      };
      setToast('Switched to offline Demo mode');
      emit();
    };

    store.getMidiPorts = function () {
      return {
        inputs: cloneArray(midiPorts.inputs),
        outputs: cloneArray(midiPorts.outputs),
        active_in: midiPorts.active_in,
        active_out: midiPorts.active_out,
        virtual_port: midiPorts.virtual_port,
        mock_mode: Boolean(midiPorts.mock_mode),
        loaded: Boolean(midiPorts.loaded)
      };
    };

    store.refreshMidiPorts = function () {
      return syncMidiPortsFromHub();
    };

    store.getPairingInfo = function () {
      return pairingInfo ? cloneObj(pairingInfo) : null;
    };

    store.getDeviceRole = function () {
      var ts = transport ? transport.getStatus() : null;
      if (!ts || ts.mode !== 'hub' || ts.wsStatus !== 'connected') {
        return 'demo';
      }
      return isLoopbackWsUrl(ts.wsUrl || DEFAULT_WS_URL) ? 'hub' : 'screen_client';
    };

    store.resolveWsUrl = function () {
      if (typeof T.resolveAutoWsUrl !== 'function') return null;
      return T.resolveAutoWsUrl(store.hasToken());
    };

    store.hasToken = function () {
      return transport ? Boolean(transport.getToken()) : Boolean(initialToken);
    };

    store.setPairingToken = function (nextToken) {
      if (transport) transport.setToken(nextToken);
      setToast(nextToken && String(nextToken).trim() ? 'Pairing token saved' : 'Pairing token cleared');
      emit();
    };

    store.clearPairingToken = function () {
      if (transport) {
        transport.clearToken();
        if (isHubConnected()) {
          transport.disconnect();
          recallProgress = null;
          hasHydratedFromHub = false;
        }
      }
      pairingInfo = null;
      setToast('Pairing token cleared');
      emit();
    };

    store.isFollowMode = function () {
      return Boolean(followHwTouch);
    };

    store.setFollowMode = function (flag) {
      var next = Boolean(flag);
      if (followHwTouch === next) return;
      followHwTouch = next;
      if (transport) {
        transport.setFollowHwTouch(followHwTouch);
        if (isHubConnected()) {
          transport.sendSubscribe(effectiveHubInstId(), followHwTouch);
        }
      }
      setToast(followHwTouch ? 'Follow HW Touch enabled' : 'Pinned to ' + currentSynth().shortName);
      emit();
    };

    store.toggleFollowMode = function () {
      store.setFollowMode(!followHwTouch);
    };

    store.getHubInstruments = function () {
      return cloneArray(hubInstruments);
    };

    store.getActivePresets = function () {
      return cloneObj(activePresets);
    };

    store.getSoftThru = function () {
      return softThru;
    };

    store.getUiBundleHash = function () {
      return uiBundleHash;
    };

    store.isBundleUpdateAvailable = function () {
      return bundleUpdateAvailable;
    };

    store.getRecallProgress = function () {
      return recallProgress ? cloneObj(recallProgress) : null;
    };

    store.cancelRecall = function () {
      if (!recallProgress || !transport) return false;
      var sent = transport.sendRecallCancel(recallProgress.inst_id || effectiveHubInstId(), recallProgress.seq);
      setToast('Canceling recall...');
      emit();
      return sent;
    };

    store.searchPresets = function (query, category, limit) {
      if (!transport) return false;
      return transport.sendPresetSearch(effectiveHubInstId(), query, category, limit);
    };

    store.getPresetResults = function () {
      return hubPresetResults ? cloneArray(hubPresetResults) : null;
    };

    store.auditionPreset = function (presetId, part) {
      if (!transport) return false;
      return transport.sendPresetAudition(
        effectiveHubInstId(),
        part != null ? part : currentState().activePart,
        presetId
      );
    };

    store.isEchoSuppressed = function (instSlot, part, paramIndex) {
      if (!transport) return false;
      return transport.isEchoSuppressed(instSlot, part, paramIndex);
    };

    store.getDenseOffset = getDenseOffset;

    store.hasGhostValue = function (uiSlot, part) {
      var p = part != null ? part : store.activePart;
      var wireIdx = uiSlot >= 0 && uiSlot < getActiveSlotCount() ? slotToWireIndex(uiSlot) : uiSlot;
      var off = getDenseOffset(p, wireIdx);
      if (off === -1 || !store.hasGhost) return false;
      return store.hasGhost[off] !== 0;
    };

    store.getGhostValue = function (uiSlot, part) {
      var p = part != null ? part : store.activePart;
      var wireIdx = uiSlot >= 0 && uiSlot < getActiveSlotCount() ? slotToWireIndex(uiSlot) : uiSlot;
      var off = getDenseOffset(p, wireIdx);
      if (off === -1 || !store.hasGhost || store.hasGhost[off] === 0) return null;
      return store.ghosts[off];
    };

    store.isUnconfirmed = function (uiSlot, part) {
      var p = part != null ? part : store.activePart;
      var wireIdx = uiSlot >= 0 && uiSlot < getActiveSlotCount() ? slotToWireIndex(uiSlot) : uiSlot;
      var off = getDenseOffset(p, wireIdx);
      if (off === -1) return !store.confirmed;
      return store.unconfirmed[off] !== 0;
    };

    store.getParamMeta = function (paramIndex, instSlot) {
      var sid = instSlot !== undefined ? resolveLocalSynthForSlot(instSlot) : store.instId;
      var pMap = paramMetaBySynth[sid] || seedDefaultParamMetaForSynth(sid);
      return pMap[paramIndex] ? cloneObj(pMap[paramIndex]) : null;
    };

    store.setParamMeta = function (paramIndex, meta) {
      if (typeof paramIndex !== 'number' || !meta) return;
      var pMap = currentParamMetaMap();
      pMap[paramIndex] = {
        min: typeof meta.min === 'number' ? meta.min : 0,
        max: typeof meta.max === 'number' ? meta.max : 127,
        signed: Boolean(meta.signed || (typeof meta.min === 'number' && meta.min < 0)),
        value_type: meta.value_type || 'int',
        id: meta.id || ''
      };
    };

    /* -------------------- High-Level UI API -------------------- */

    store.getSynth = function () {
      return currentSynth();
    };

    function deviceEntryFor(localId, online, overrideLabel) {
      var def = SM.SYNTHS[localId];
      if (!def) return null;
      var st = synthStates[localId];
      var ctrlCount = st && st.bindings ? Object.keys(st.bindings).length : 0;
      return {
        id: def.id,
        label: overrideLabel || def.name || def.shortName || def.id,
        shortName: def.shortName || def.id,
        online: Boolean(online),
        hasHardwareMap: Boolean(def.hasHardwareMap),
        controllerCount: ctrlCount
      };
    }

    store.getOpenDevices = function () {
      var out = [];
      var seen = {};
      var i;
      var liveHub = hubInstruments && hubInstruments.length > 0 && isHubConnected();
      if (liveHub) {
        for (i = 0; i < hubInstruments.length; i++) {
          var hi = hubInstruments[i];
          if (!hi) continue;
          var mapped = mapHubInstToLocalSynth(hi.inst_id, hi.profile_id);
          if (!mapped || !SM.SYNTHS[mapped] || seen[mapped]) continue;
          seen[mapped] = true;
          out.push(deviceEntryFor(mapped, hi.online !== false, hi.display_name || ''));
        }
      }
      for (i = 0; i < openDevices.length; i++) {
        var id = openDevices[i];
        if (!SM.SYNTHS[id] || seen[id]) continue;
        seen[id] = true;
        out.push(deviceEntryFor(id, false, ''));
      }
      if (store.instId && SM.SYNTHS[store.instId] && !seen[store.instId]) {
        out.push(deviceEntryFor(store.instId, false, ''));
      }
      return out;
    };

    store.isDeviceOpen = function (id) {
      var key = String(id || '');
      for (var i = 0; i < openDevices.length; i++) {
        if (openDevices[i] === key) return true;
      }
      return false;
    };

    store.toggleOpenDevice = function (id) {
      var key = String(id || '');
      if (!SM.SYNTHS[key]) return false;
      var idx = openDevices.indexOf(key);
      if (idx === -1) {
        openDevices.push(key);
        persistAll();
        emit();
        return true;
      }
      if (openDevices.length <= 1) {
        return false;
      }
      openDevices.splice(idx, 1);
      if (store.instId === key) {
        store.selectSynth(openDevices[0]);
        return true;
      }
      persistAll();
      emit();
      return true;
    };

    store.registerHubInstrument = function (hubEntry) {
      var sid = ensureHubInstrumentRegistered(hubEntry);
      if (sid) emit();
      return sid;
    };

    store.selectSynth = function (rawInstId) {
      var instId = String(rawInstId || '');
      if (!SM.SYNTHS[instId]) {
        var resolvedAlias = mapHubInstToLocalSynth(instId, instId.indexOf('.') !== -1 ? instId : '');
        if (resolvedAlias && SM.SYNTHS[resolvedAlias]) {
          instId = resolvedAlias;
        } else {
          return;
        }
      }
      if (openDevices.indexOf(instId) === -1) {
        openDevices.push(instId);
      }
      store.instId = instId;
      hubInstId = '';
      store.instSlot = synthSlotForId(instId);
      for (var i = 0; i < hubInstruments.length; i++) {
        if (hubInstruments[i] && mapHubInstToLocalSynth(hubInstruments[i].inst_id, hubInstruments[i].profile_id) === instId) {
          hubInstId = hubInstruments[i].inst_id;
          if (typeof hubInstruments[i].inst_slot === 'number') {
            store.instSlot = hubInstruments[i].inst_slot;
          }
          break;
        }
      }
      learnMode = false;
      learnTargetIndex = -1;
      learnTargetParamId = '';
      clearAuditionGateTimer();
      auditionHeldNotes = [];
      auditionActivePad = '';
      auditionHold = false;
      hasHydratedFromHub = false;
      var def = currentSynth();
      var st = currentState();
      st.wireMaps = buildDefaultWireMaps(def);
      allocateDenseStorage(getMaxPartForState(st, def), [], Boolean(def && def.oneWay));
      if (layoutId === 'hardware_map' && !store.hasHardwarePanel(instId)) {
        layoutId = 'custom_grid';
      } else if (layoutId === 'multi_mixer' && !def.multitimbral) {
        layoutId = 'custom_grid';
      }
      syncTypedArraysFromState();
      if (transport && isInstrumentOnHub(instId)) {
        transport.sendSubscribe(effectiveHubInstId(), followHwTouch);
        fetchSchemaForCurrent();
        fetchPanelsForCurrent();
        syncBridgeConfigFromHub();
        syncOverlaysFromHub();
        syncPatchesFromHub();
        syncHwSlotsFromHub();
        syncVaultFromHub();
      }
      persistAll();
      setToast('Active synth: ' + def.shortName);
      emit();
    };

    store.getTheme = function () {
      return themeId;
    };

    store.setTheme = function (nextTheme) {
      var normalized = normalizeThemeId(nextTheme);
      for (var i = 0; i < SM.THEMES.length; i++) {
        if (SM.THEMES[i].id === normalized) {
          themeId = normalized;
          persistAll();
          emit();
          return;
        }
      }
    };

    store.getLayout = function () {
      return layoutId;
    };

    store.setLayout = function (nextLayout) {
      var def = currentSynth();
      if (nextLayout === 'hardware_map' && def && store.hasHardwarePanel(def.id)) {
        layoutId = 'hardware_map';
      } else if (nextLayout === 'multi_mixer' && def && def.multitimbral) {
        layoutId = 'multi_mixer';
      } else {
        layoutId = 'custom_grid';
      }
      persistAll();
      emit();
    };

    store.getComplexity = function () {
      return complexity;
    };

    store.setComplexity = function (mode) {
      complexity = mode === 'deep' ? 'deep' : 'simple';
      persistAll();
      emit();
    };

    store.getScreen = function () {
      return screen;
    };

    store.setScreen = function (nextScreen) {
      screen = nextScreen === 'utility' ? 'utility' : 'main';
      emit();
    };

    store.getUtilityTab = function () {
      return utilityTab;
    };

    store.setUtilityTab = function (tab) {
      if (tab === 'setup' || tab === 'settings' || tab === 'patches' || tab === 'synths' || tab === 'diagnostics') {
        utilityTab = tab;
        emit();
      }
    };

    store.getParamValue = function (uiSlot) {
      if (uiSlot < 0) return 0;
      var wireIdx = uiSlot < getActiveSlotCount() ? slotToWireIndex(uiSlot) : uiSlot;
      var off = getDenseOffset(store.activePart, wireIdx);
      if (off === -1) return 0;
      return store.values[off];
    };

    store.getSavedParamValue = function (uiSlot) {
      var st = currentState();
      if (uiSlot < 0 || uiSlot >= getActiveSlotCount()) return 0;
      if (st.savedValues[uiSlot] != null) return st.savedValues[uiSlot];
      var sp = store.getParamSpec(uiSlot);
      return sp ? sp.defaultValue : 0;
    };

    store.getControlName = function (uiSlot) {
      var def = currentSynth();
      var ctrl = def.controls[uiSlot];
      var st = currentState();
      var labels = st.buffers[st.activeAB].labels;
      if (labels && typeof labels[uiSlot] === 'string' && labels[uiSlot].length > 0) {
        return labels[uiSlot];
      }
      if (ctrl && ctrl.defaultLabel) return ctrl.defaultLabel;
      var sp = st.schemaParamsBySlot ? st.schemaParamsBySlot[uiSlot] : null;
      if (sp && sp.label) return sp.label;
      return 'Control ' + (uiSlot + 1);
    };

    store.renameControl = function (uiSlot, newName) {
      var def = currentSynth();
      var st = currentState();
      var ctrl = def.controls[uiSlot];
      var sp = st.schemaParamsBySlot ? st.schemaParamsBySlot[uiSlot] : null;
      if (!ctrl && !sp) return;
      var defaultLbl = (ctrl && ctrl.defaultLabel) ? ctrl.defaultLabel : ((sp && sp.label) ? sp.label : ('Control ' + (uiSlot + 1)));
      var trimmed = String(newName == null ? '' : newName).trim();
      var buf = st.buffers[st.activeAB];
      var nextLabel = trimmed || defaultLbl;
      var prevLabel = store.getControlName(uiSlot);
      if (nextLabel === prevLabel) return;

      pushUndoSnapshot();
      if (nextLabel === defaultLbl) {
        delete buf.labels[uiSlot];
      } else {
        buf.labels[uiSlot] = nextLabel.slice(0, 28);
      }
      st.dirty = true;
      var resolvedLabel = buf.labels[uiSlot] || defaultLbl;
      if (broadcastEnabled) {
        recordBroadcast(uiSlot, resolvedLabel);
        if (transport) {
          transport.sendControlRename(effectiveHubInstId(), slotToWireIndex(uiSlot), resolvedLabel, {
            part: st.activePart,
            paramId: slotToParamId(uiSlot)
          });
        }
        setToast('Renamed to "' + resolvedLabel + '" · Label synced');
      } else {
        setToast('Renamed to "' + resolvedLabel + '" (local only)');
      }
      persistAll();
      emit();
    };

    store.isBroadcastEnabled = function () {
      return Boolean(broadcastEnabled);
    };

    store.setBroadcastEnabled = function (flag) {
      broadcastEnabled = Boolean(flag);
      persistAll();
      setToast(broadcastEnabled ? 'Label Sync enabled' : 'Label Sync paused');
      emit();
    };

    store.showToast = function (message, opts) {
      setToast(message, opts);
      emit();
    };

    store.getLastBroadcast = function () {
      return lastBroadcast;
    };

    store.getBroadcastLog = function () {
      return cloneArray(broadcastLog);
    };

    store.getControllerBindings = function () {
      return cloneObj(currentState().bindings);
    };

    store.bindControllerCC = function (uiSlot, ccNum) {
      if (uiSlot < 0 || uiSlot >= getActiveSlotCount()) return;
      var cc = clamp(ccNum, 0, 127);
      var st = currentState();
      st.bindings[uiSlot] = cc;
      var tmpl = CONTROLLER_TEMPLATES[st.controllerMap.templateKey] || CONTROLLER_TEMPLATES.twister;
      var ctrlId = findTemplateControlForCcOrSlot(tmpl, cc, uiSlot);
      var paramId = slotToParamId(uiSlot);
      if (ctrlId && paramId) {
        upsertPageBindingOnState(st, st.controllerMap.activePage, ctrlId, paramId, { part_target: 'active' });
      }
      persistAll();
      setToast('Bound ' + store.getControlName(uiSlot) + ' to CC ' + cc);
      emit();
    };

    store.clearControllerBinding = function (uiSlot) {
      var st = currentState();
      var changed = false;
      if (st.bindings[uiSlot] != null) {
        delete st.bindings[uiSlot];
        changed = true;
      }
      var paramId = slotToParamId(uiSlot);
      var activeList = st.controllerMap.pages[st.controllerMap.activePage] || [];
      var nextList = [];
      for (var i = 0; i < activeList.length; i++) {
        if (activeList[i].param === paramId) {
          changed = true;
          continue;
        }
        nextList.push(activeList[i]);
      }
      st.controllerMap.pages[st.controllerMap.activePage] = nextList;
      if (changed) {
        persistAll();
        emit();
      }
    };

    store.isLearnMode = function () {
      return learnMode;
    };

    store.setLearnMode = function (flag) {
      learnMode = Boolean(flag);
      if (!learnMode) {
        learnTargetIndex = -1;
        learnTargetParamId = '';
      }
      emit();
    };

    store.getLearnTargetIndex = function () {
      return learnTargetIndex;
    };

    store.setLearnTargetIndex = function (idx) {
      learnTargetIndex = typeof idx === 'number' ? idx : -1;
      if (learnTargetIndex >= 0 && learnTargetIndex < getActiveSlotCount()) {
        learnTargetParamId = slotToParamId(learnTargetIndex);
      } else if (learnTargetIndex < 0) {
        learnTargetParamId = '';
      }
      emit();
    };

    store.getLearnTargetParamId = function () {
      return learnTargetParamId;
    };

    store.armControllerLearnForParam = function (paramId) {
      var clean = String(paramId || '').trim();
      if (!clean) {
        learnTargetParamId = '';
        learnTargetIndex = -1;
        emit();
        return false;
      }
      learnMode = true;
      learnTargetParamId = clean;
      learnTargetIndex = paramIdToSlot(clean);
      setToast('MIDI Learn armed for ' + clean + ' — move a hardware controller knob');
      emit();
      return true;
    };

    store.getLastControllerActivity = function () {
      return lastControllerActivity ? cloneObj(lastControllerActivity) : null;
    };

    store.handleControllerActivity = function (msg) {
      return applyControllerActivity(msg);
    };

    /* -------------------- Q2 DAW Bridge Config & Q3 Hardware Overlays -------------------- */

    store.getBridgeConfig = function (instId) {
      var sid = instId && synthStates[instId] ? instId : store.instId;
      var st = synthStates[sid];
      var cfg = st.bridgeConfig;
      return {
        inst_id: cfg.inst_id || sid,
        recall_tier: normalizeRecallTier(cfg.recall_tier),
        allow_flash_writes: Boolean(cfg.allow_flash_writes),
        hub_url: cfg.hub_url || DEFAULT_WS_URL,
        macro_params: cloneArray(cfg.macro_params || [])
      };
    };

    store.syncBridgeConfig = function () {
      return syncBridgeConfigFromHub();
    };

    store.updateBridgeConfig = function (partial) {
      var p = partial || {};
      var st = currentState();
      var next = store.getBridgeConfig();

      if (p.recall_tier !== undefined) {
        if (!isValidBridgeTier(p.recall_tier)) {
          return { ok: false, error: 'Recall Mode must be "tier1", "tier2a", or "tier2b".' };
        }
        next.recall_tier = normalizeRecallTier(p.recall_tier);
      }
      if (p.allow_flash_writes !== undefined) {
        next.allow_flash_writes = Boolean(p.allow_flash_writes);
      }
      if (p.hub_url !== undefined) {
        var trimmedUrl = String(p.hub_url || '').trim();
        if (trimmedUrl.indexOf('ws://') !== 0 && trimmedUrl.indexOf('wss://') !== 0) {
          return { ok: false, error: 'Hub WebSocket URL must start with ws:// or wss://.' };
        }
        next.hub_url = trimmedUrl;
      }
      if (Array.isArray(p.macro_params)) {
        var macros = [];
        for (var i = 0; i < p.macro_params.length; i++) {
          var mp = String(p.macro_params[i] || '').trim();
          if (mp) macros.push(mp);
        }
        if (macros.length > 0) {
          next.macro_params = macros;
        }
      }

      st.bridgeConfig = next;
      persistAll();

      var hubSync = isInstrumentOnHub(store.instId) && Boolean(transport && typeof transport.putBridgeConfig === 'function');
      var payload = {
        inst_id: effectiveHubInstId(),
        recall_tier: next.recall_tier,
        allow_flash_writes: Boolean(next.allow_flash_writes),
        hub_url: next.hub_url,
        macro_params: cloneArray(next.macro_params)
      };
      var req = hubSync ? transport.putBridgeConfig(effectiveHubInstId(), payload) : null;
      setToast('Saved DAW Bridge config (' + next.recall_tier.toUpperCase() + ')');
      emit();
      return {
        ok: true,
        config: store.getBridgeConfig(),
        hub_sync: hubSync,
        request: req
      };
    };

    store.getHardwareOverlays = function (instId) {
      var sid = instId && synthStates[instId] ? instId : store.instId;
      var st = synthStates[sid];
      return {
        inst_id: sid,
        enabled_overlays: cloneArray(st.overlays.enabled_overlays || []),
        available_overlays: deepCloneJson(st.overlays.available_overlays || [])
      };
    };

    store.syncHardwareOverlays = function () {
      return syncOverlaysFromHub();
    };

    store.setHardwareOverlays = function (enabledIds) {
      var st = currentState();
      var raw = Array.isArray(enabledIds) ? enabledIds : [];
      var clean = [];
      var seen = {};
      for (var i = 0; i < raw.length; i++) {
        var id = String(raw[i] || '').trim();
        if (id && !seen[id]) {
          seen[id] = true;
          clean.push(id);
        }
      }
      st.overlays.enabled_overlays = clean;
      persistAll();

      var hubSync = isInstrumentOnHub(store.instId) && Boolean(transport && typeof transport.putOverlays === 'function');
      var payload = {
        inst_id: effectiveHubInstId(),
        enabled_overlays: cloneArray(clean),
        available_overlays: deepCloneJson(st.overlays.available_overlays || [])
      };
      var req = hubSync ? transport.putOverlays(effectiveHubInstId(), payload) : null;
      if (req && typeof req.then === 'function') {
        req.then(function (resp) {
          if (resp && !resp.error) {
            fetchSchemaForCurrent();
          }
        });
      }
      setToast(clean.length
        ? ('Enabled ' + clean.length + ' hardware expansion' + (clean.length === 1 ? '' : 's'))
        : 'Cleared hardware expansions (stock profile)');
      emit();
      return {
        ok: true,
        inst_id: store.instId,
        enabled_overlays: cloneArray(clean),
        available_overlays: deepCloneJson(st.overlays.available_overlays || []),
        hub_sync: hubSync,
        request: req
      };
    };

    store.toggleHardwareOverlay = function (overlayId, forceEnabled) {
      var id = String(overlayId || '').trim();
      if (!id) return { ok: false, error: 'Missing overlay ID.' };
      var st = currentState();
      var cur = cloneArray(st.overlays.enabled_overlays || []);
      var idx = cur.indexOf(id);
      var shouldEnable = forceEnabled !== undefined ? Boolean(forceEnabled) : (idx === -1);
      if (shouldEnable && idx === -1) {
        cur.push(id);
      } else if (!shouldEnable && idx !== -1) {
        cur.splice(idx, 1);
      }
      return store.setHardwareOverlays(cur);
    };

    /* -------------------- Q7 Controller Map Builder & .map.yaml Export -------------------- */

    store.getControllerTemplates = function () {
      var keys = ['twister', 'beatstep', 'launch_control_xl'];
      var out = [];
      for (var i = 0; i < keys.length; i++) {
        var t = CONTROLLER_TEMPLATES[keys[i]];
        out.push({
          key: t.key,
          controller_id: t.controller_id,
          name: t.name,
          manufacturer: t.manufacturer,
          control_count: t.controls.length,
          controls: deepCloneJson(t.controls)
        });
      }
      return out;
    };

    store.getControllerMapConfig = function (instId) {
      var sid = instId && synthStates[instId] ? instId : store.instId;
      var st = synthStates[sid];
      var cm = st.controllerMap;
      var tmpl = CONTROLLER_TEMPLATES[cm.templateKey] || CONTROLLER_TEMPLATES.twister;
      return {
        templateKey: cm.templateKey,
        controllerId: cm.controllerId || tmpl.controller_id,
        controllerName: tmpl.name,
        activePage: cm.activePage,
        defaultTakeover: cm.defaultTakeover,
        pages: deepCloneJson(cm.pages),
        controls: deepCloneJson(tmpl.controls)
      };
    };

    store.setControllerTemplate = function (templateKeyOrId) {
      var st = currentState();
      var nextKey = matchControllerTemplateKey(templateKeyOrId);
      var tmpl = CONTROLLER_TEMPLATES[nextKey] || CONTROLLER_TEMPLATES.twister;
      st.controllerMap.templateKey = nextKey;
      st.controllerMap.controllerId = tmpl.controller_id;
      persistAll();
      setToast('Controller template: ' + tmpl.name);
      emit();
      return store.getControllerMapConfig();
    };

    store.setControllerPage = function (pageId) {
      var st = currentState();
      var nextPage = normalizeControllerPage(pageId);
      st.controllerMap.activePage = nextPage;
      if (isInstrumentOnHub(store.instId) && transport && typeof transport.postControllerEvent === 'function') {
        var tmpl = CONTROLLER_TEMPLATES[st.controllerMap.templateKey] || CONTROLLER_TEMPLATES.twister;
        var ctrlId = st.controllerMap.controllerId || tmpl.controller_id;
        transport.postControllerEvent({
          action: 'select_page',
          controller_id: ctrlId,
          inst_id: effectiveHubInstId(),
          page: nextPage,
          select_page: nextPage
        });
      }
      persistAll();
      emit();
      return st.controllerMap.activePage;
    };

    store.setControllerTakeover = function (mode) {
      var st = currentState();
      st.controllerMap.defaultTakeover = normalizeTakeoverMode(mode);
      persistAll();
      emit();
      return st.controllerMap.defaultTakeover;
    };

    store.setControllerPageBinding = function (pageId, controlId, paramId, opts) {
      var st = currentState();
      var entry = upsertPageBindingOnState(st, pageId, controlId, paramId, opts);
      if (!entry) return { ok: false, error: 'Invalid control or parameter ID.' };
      persistAll();
      emit();
      return { ok: true, page: normalizeControllerPage(pageId || st.controllerMap.activePage), binding: cloneObj(entry) };
    };

    store.clearControllerPageBinding = function (pageId, controlId) {
      var st = currentState();
      var pId = normalizeControllerPage(pageId || st.controllerMap.activePage);
      var cId = sanitizeIdToken(controlId, '');
      var list = st.controllerMap.pages[pId] || [];
      var next = [];
      for (var i = 0; i < list.length; i++) {
        if (list[i].control !== cId) next.push(list[i]);
      }
      st.controllerMap.pages[pId] = next;
      persistAll();
      emit();
      return true;
    };

    store.clearAllControllerPageBindings = function (pageId) {
      var st = currentState();
      if (pageId) {
        var pId = normalizeControllerPage(pageId);
        st.controllerMap.pages[pId] = [];
      } else {
        st.controllerMap.pages = { A: [], B: [], C: [], D: [] };
      }
      persistAll();
      emit();
      return true;
    };

    store.buildControllerMapSpec = function (opts) {
      var o = opts || {};
      var st = currentState();
      var def = currentSynth();
      var cm = st.controllerMap;
      var tmpl = CONTROLLER_TEMPLATES[cm.templateKey] || CONTROLLER_TEMPLATES.twister;
      var profileId = sanitizeIdToken(o.profile_id || def.profileId || ('official.' + def.id), 'synth.profile');
      var controllerId = sanitizeIdToken(o.controller_id || cm.controllerId || tmpl.controller_id, tmpl.controller_id);
      var mapId = sanitizeIdToken(o.id || ('community.' + tmpl.slug + '_' + def.id), 'community.controller_map');
      var defaultTakeover = normalizeTakeoverMode(o.default_takeover || cm.defaultTakeover);

      var maxParts = getMaxPartForState(st, def);
      var pagesOut = [];
      for (var p = 0; p < CONTROLLER_PAGES.length; p++) {
        var pCode = CONTROLLER_PAGES[p];
        var rawBindings = cm.pages[pCode] || [];
        if (!rawBindings.length) continue;
        var cleanBindings = [];
        var seenCtrlOnPage = {};
        for (var bi = 0; bi < rawBindings.length; bi++) {
          var b = rawBindings[bi];
          if (!b || !b.control || !b.param) continue;
          var ctrlKey = sanitizeIdToken(b.control, 'enc_01');
          if (seenCtrlOnPage[ctrlKey]) continue;
          seenCtrlOnPage[ctrlKey] = true;
          var item = {
            control: ctrlKey,
            param: sanitizeIdToken(b.param, 'param'),
            part_target: normalizePartTarget(b.part_target, maxParts)
          };
          if (b.takeover) {
            item.takeover = normalizeTakeoverMode(b.takeover);
          }
          cleanBindings.push(item);
        }
        if (cleanBindings.length > 0) {
          pagesOut.push({
            id: pCode,
            label: sanitizeCleanRoomString(CONTROLLER_PAGE_LABELS[pCode] || ('Page ' + pCode)),
            bindings: cleanBindings
          });
        }
      }

      /* If no explicit page bindings exist yet, derive Page A deterministically from CC bindings or top controls */
      if (!pagesOut.length) {
        var fallbackBindings = [];
        var bindKeys = Object.keys(st.bindings || {});
        var k;
        if (bindKeys.length > 0) {
          bindKeys.sort(function (a, b) { return Number(a) - Number(b); });
          var usedCtrl = {};
          for (k = 0; k < bindKeys.length; k++) {
            var slotNum = Number(bindKeys[k]);
            if (isNaN(slotNum) || slotNum < 0) continue;
            var ccVal = Number(st.bindings[bindKeys[k]]);
            var cId = findTemplateControlForCcOrSlot(tmpl, ccVal, slotNum);
            if (usedCtrl[cId] && tmpl.controls[slotNum % tmpl.controls.length]) {
              cId = tmpl.controls[slotNum % tmpl.controls.length].id;
            }
            if (usedCtrl[cId]) continue;
            usedCtrl[cId] = true;
            fallbackBindings.push({
              control: cId,
              param: sanitizeIdToken(slotToParamId(slotNum), 'param'),
              part_target: 'active'
            });
          }
        }
        if (!fallbackBindings.length) {
          var ctrls = def.controls || [];
          var maxSeed = Math.min(8, ctrls.length, tmpl.controls.length);
          for (k = 0; k < maxSeed; k++) {
            fallbackBindings.push({
              control: tmpl.controls[k].id,
              param: sanitizeIdToken(slotToParamId(k), 'param'),
              part_target: 'active'
            });
          }
        }
        pagesOut.push({
          id: 'A',
          label: sanitizeCleanRoomString(CONTROLLER_PAGE_LABELS.A),
          bindings: fallbackBindings
        });
      }

      var synthTitle = sanitizeCleanRoomString(def.shortName || def.name || def.id);
      return {
        schema: 'patchscreen.controller_map/v1',
        id: mapId,
        name: sanitizeCleanRoomString(tmpl.name + ' · ' + synthTitle),
        description: sanitizeCleanRoomString('Clean-room controller mapping exported from PatchScreen.'),
        license: 'MIT OR Apache-2.0',
        controller_id: controllerId,
        profile_id: profileId,
        default_takeover: defaultTakeover,
        default_part_target: 'active',
        pages: pagesOut
      };
    };

    store.serializeControllerMapToYaml = function (opts) {
      var spec = store.buildControllerMapSpec(opts);
      var lines = [
        '# Exported by PatchScreen Controller Map Builder (patchscreen.controller_map/v1).',
        '# Clean-room hardware controller mapping — dual-licensed MIT OR Apache-2.0.',
        'schema: ' + yamlQuoteScalar(spec.schema),
        'id: ' + yamlQuoteScalar(spec.id),
        'name: ' + yamlQuoteScalar(spec.name),
        'description: ' + yamlQuoteScalar(spec.description),
        'license: ' + yamlQuoteScalar(spec.license),
        'controller_id: ' + yamlQuoteScalar(spec.controller_id),
        'profile_id: ' + yamlQuoteScalar(spec.profile_id),
        'default_takeover: ' + yamlQuoteScalar(spec.default_takeover),
        'default_part_target: ' + yamlQuoteScalar(spec.default_part_target),
        'pages:'
      ];
      for (var i = 0; i < spec.pages.length; i++) {
        var pg = spec.pages[i];
        lines.push('  - id: ' + yamlQuoteScalar(pg.id));
        lines.push('    label: ' + yamlQuoteScalar(pg.label));
        lines.push('    bindings:');
        for (var j = 0; j < pg.bindings.length; j++) {
          var b = pg.bindings[j];
          lines.push('      - control: ' + yamlQuoteScalar(b.control));
          lines.push('        param: ' + yamlQuoteScalar(b.param));
          lines.push('        part_target: ' + yamlQuoteScalar(b.part_target));
          if (b.takeover) {
            lines.push('        takeover: ' + yamlQuoteScalar(b.takeover));
          }
        }
      }
      return lines.join('\n') + '\n';
    };

    store.exportControllerMapYaml = function (opts) {
      var spec = store.buildControllerMapSpec(opts);
      var yamlStr = store.serializeControllerMapToYaml(opts);
      var def = currentSynth();
      var tmpl = CONTROLLER_TEMPLATES[currentState().controllerMap.templateKey] || CONTROLLER_TEMPLATES.twister;
      var filename = sanitizeIdToken(tmpl.slug + '_' + def.id, 'controller') + '.map.yaml';
      var downloaded = false;
      try {
        if (
          typeof Blob === 'function' &&
          typeof URL !== 'undefined' &&
          typeof URL.createObjectURL === 'function' &&
          typeof document !== 'undefined' &&
          document &&
          document.body &&
          typeof document.createElement === 'function' &&
          typeof document.body.appendChild === 'function' &&
          typeof document.body.removeChild === 'function'
        ) {
          var blob = new Blob([yamlStr], { type: 'text/yaml' });
          var url = URL.createObjectURL(blob);
          var link = document.createElement('a');
          link.href = url;
          link.download = filename;
          document.body.appendChild(link);
          if (typeof link.click === 'function') {
            link.click();
            downloaded = true;
          }
          document.body.removeChild(link);
          if (typeof URL.revokeObjectURL === 'function') {
            if (typeof setTimeout === 'function') {
              setTimeout(function () { URL.revokeObjectURL(url); }, 1000);
            } else {
              URL.revokeObjectURL(url);
            }
          }
        }
      } catch (err) {
        downloaded = false;
      }
      setToast(downloaded ? ('Exported ' + filename) : ('Controller map YAML ready (' + filename + ')'));
      emit();
      return {
        ok: true,
        downloaded: downloaded,
        fallback: !downloaded,
        filename: filename,
        spec: spec,
        yaml: yamlStr
      };
    };

    store.applyControllerMapToHub = function (opts) {
      var spec = store.buildControllerMapSpec(opts);
      var yamlStr = store.serializeControllerMapToYaml(opts);
      if (!isInstrumentOnHub(store.instId) || !transport || typeof transport.putControllerMap !== 'function') {
        setToast('Demo mode — connect Desktop Hub to activate controller map live');
        emit();
        return {
          ok: false,
          mode: 'demo',
          hub_sync: false,
          map_id: spec.id,
          spec: spec,
          yaml: yamlStr,
          detail: 'Demo mode — connect Desktop Hub to activate controller map live'
        };
      }
      var targetId = effectiveHubInstId();
      var req = transport.putControllerMap(targetId, spec.id, yamlStr);
      if (req && typeof req.then === 'function') {
        return req.then(function (resp) {
          if (resp && !resp.error && resp.ok !== false) {
            setToast('Applied controller map "' + spec.name + '" to Hub');
            emit();
            return {
              ok: true,
              mode: 'hub',
              hub_sync: true,
              map_id: spec.id,
              spec: spec,
              yaml: yamlStr,
              response: resp
            };
          }
          var errMsg = (resp && resp.message) ? resp.message : 'Hub does not yet accept runtime controller maps';
          setToast('Controller map apply failed: ' + errMsg, { kind: 'warn' });
          emit();
          return {
            ok: false,
            mode: 'hub',
            hub_sync: false,
            code: (resp && resp.code) || 'APPLY_FAILED',
            error: errMsg,
            map_id: spec.id,
            spec: spec,
            yaml: yamlStr
          };
        });
      }
      return { ok: false, mode: 'demo', hub_sync: false, map_id: spec.id, spec: spec, yaml: yamlStr };
    };

    store.getPatchState = function () {
      var st = currentState();
      var patch = getPatchById(st, st.patchId);
      var activePreset = activePresets[String(st.activePart)];
      var displayName = patch.name;
      if (hasHydratedFromHub && activePreset && activePreset.name) {
        displayName = String(activePreset.name);
      }
      var hwLink = patch && patch.hwLink ? cloneObj(patch.hwLink) : null;
      var hwSyncState = 'unlinked';
      if (hwLink) {
        hwSyncState = patch.hwSyncState === 'hw_only' ? 'hw_only' : ((st.dirty || patch.hwSyncState === 'local_ahead') ? 'local_ahead' : 'synced');
      }
      return {
        patchId: patch.id,
        patchName: displayName,
        patchBank: patch.bank,
        patchTags: cloneArray(patch.tags || []),
        patches: cloneArray(st.patches),
        dirty: st.dirty,
        activeAB: st.activeAB,
        canUndo: st.undoStack.length > 0,
        canRedo: st.redoStack.length > 0,
        syncStatus: st.syncStatus,
        hwLink: hwLink,
        hwSyncState: hwSyncState
      };
    };

    store.canRedo = function () {
      return currentState().redoStack.length > 0;
    };

    store.stepPatch = function (delta) {
      var st = currentState();
      if (!st.patches.length) return '';
      var curIdx = 0;
      for (var i = 0; i < st.patches.length; i++) {
        if (st.patches[i].id === st.patchId) {
          curIdx = i;
          break;
        }
      }
      var step = Number(delta) < 0 ? -1 : 1;
      var nextIdx = (curIdx + step + st.patches.length) % st.patches.length;
      var nextId = st.patches[nextIdx].id;
      store.selectPatch(nextId);
      return nextId;
    };

    store.selectPatch = function (patchId) {
      var st = currentState();
      var patch = findPatchById(st, patchId);
      if (!patch && Array.isArray(hubPresetResults)) {
        for (var r = 0; r < hubPresetResults.length; r++) {
          var hit = hubPresetResults[r];
          if (hit && hit.preset_id === patchId) {
            patch = {
              id: String(hit.preset_id),
              name: String(hit.name || 'Untitled'),
              bank: String(hit.source_bank || hit.category || 'Library'),
              tags: Array.isArray(hit.tags) ? cloneArray(hit.tags) : (hit.category ? [String(hit.category)] : []),
              values: cloneArray(st.buffers[st.activeAB].values),
              labels: {},
              isUser: true
            };
            st.patches.push(patch);
            break;
          }
        }
      }
      if (!patch) {
        setToast('Patch not found', { kind: 'warn' });
        emit();
        return false;
      }
      pushUndoSnapshot();
      st.patchId = patch.id;
      st.savedValues = cloneArray(patch.values);
      st.savedLabels = cloneObj(patch.labels);
      st.buffers.A = { values: cloneArray(patch.values), labels: cloneObj(patch.labels) };
      st.buffers.B = { values: cloneArray(patch.values), labels: cloneObj(patch.labels) };
      st.activeAB = 'A';
      st.dirty = false;
      st.syncStatus = currentSynth().oneWay ? 'Ready (send-only)' : 'Synced';
      syncTypedArraysFromState();
      if (isHubConnected() && isSchemaBound()) {
        pushAllActiveSlotsToHub();
      }
      store.auditionPreset(patch.id, st.activePart);
      setToast('Loaded "' + patch.name + '"');
      emit();
      return true;
    };

    store.revertPatch = function () {
      var st = currentState();
      pushUndoSnapshot();
      var buf = st.buffers[st.activeAB];
      buf.values = cloneArray(st.savedValues);
      buf.labels = cloneObj(st.savedLabels);
      st.dirty = false;
      st.syncStatus = currentSynth().oneWay ? 'Ready (send-only)' : 'Synced';
      syncTypedArraysFromState();
      pushAllActiveSlotsToHub();
      persistAll();
      setToast('Reverted to saved patch');
      emit();
    };

    store.initPatch = function () {
      var st = currentState();
      var def = currentSynth();
      pushUndoSnapshot();
      var vals = [];
      var count = getBaseControlCount();
      for (var i = 0; i < count; i++) {
        var ctrl = def.controls[i];
        var key = ctrl && ctrl.key ? String(ctrl.key).toLowerCase() : '';
        var lbl = ctrl && ctrl.defaultLabel ? String(ctrl.defaultLabel).toLowerCase() : '';
        var isLvl = key.indexOf('level') !== -1 || lbl.indexOf('level') !== -1 || lbl.indexOf('volume') !== -1;
        var minVal = (ctrl && typeof ctrl.min === 'number') ? ctrl.min : 0;
        var maxVal = (ctrl && typeof ctrl.max === 'number') ? ctrl.max : 127;
        var v = (ctrl && typeof ctrl.defaultValue === 'number')
          ? clamp(ctrl.defaultValue, minVal, maxVal)
          : (isLvl ? 100 : 64);
        vals.push(v);
      }
      st.buffers[st.activeAB] = { values: vals, labels: {} };
      st.dirty = true;
      st.syncStatus = def.oneWay ? 'Modified (send-only)' : 'Initialized';
      syncTypedArraysFromState();
      pushAllActiveSlotsToHub();
      persistAll();
      setToast('Initialized patch');
      emit();
    };

    store.copyAB = function (fromSlot, toSlot) {
      var src = fromSlot === 'B' ? 'B' : 'A';
      var dst = toSlot === 'B' ? 'B' : 'A';
      if (src === dst) return;
      var st = currentState();
      pushUndoSnapshot();
      st.buffers[dst] = {
        values: cloneArray(st.buffers[src].values),
        labels: cloneObj(st.buffers[src].labels)
      };
      st.activeAB = dst;
      st.dirty = true;
      syncTypedArraysFromState();
      pushAllActiveSlotsToHub();
      persistAll();
      setToast('Copied ' + src + ' → ' + dst);
      emit();
    };

    store.undo = function () {
      var st = currentState();
      if (!st.undoStack.length) return;
      st.redoStack.push(captureSnapshot(st));
      if (st.redoStack.length > MAX_UNDO) {
        st.redoStack.shift();
      }
      var snap = st.undoStack.pop();
      applySnapshot(st, snap);
      syncTypedArraysFromState();
      pushAllActiveSlotsToHub();
      persistAll();
      setToast('Undid last change', { canRedo: true });
      emit();
    };

    store.redo = function () {
      var st = currentState();
      if (!st.redoStack.length) return;
      st.undoStack.push(captureSnapshot(st));
      if (st.undoStack.length > MAX_UNDO) {
        st.undoStack.shift();
      }
      var snap = st.redoStack.pop();
      applySnapshot(st, snap);
      syncTypedArraysFromState();
      pushAllActiveSlotsToHub();
      persistAll();
      setToast('Redid change');
      emit();
    };

    store.switchAB = function (slot) {
      var target = slot === 'B' ? 'B' : 'A';
      var st = currentState();
      if (st.activeAB === target) return;
      st.activeAB = target;
      syncTypedArraysFromState();
      pushAllActiveSlotsToHub();
      emit();
    };

    function formatParamDiffValue(val, spec) {
      if (spec && Array.isArray(spec.enum_values) && spec.enum_values.length > 0) {
        var minBase = typeof spec.min === 'number' ? spec.min : 0;
        var idx = val - minBase;
        if (idx >= 0 && idx < spec.enum_values.length) {
          return String(spec.enum_values[idx]);
        }
        if (val >= 0 && val < spec.enum_values.length) {
          return String(spec.enum_values[val]);
        }
      }
      if (spec && spec.value_type === 'bool') {
        return val ? 'On' : 'Off';
      }
      var numStr = (spec && spec.signed && val > 0) ? ('+' + String(val)) : String(val);
      if (spec && spec.unit) {
        return numStr + ' ' + spec.unit;
      }
      return numStr;
    }

    store.getPatchDiff = function (mode) {
      var diffMode = String(mode || '').toLowerCase() === 'ab' ? 'ab' : 'saved';
      var st = currentState();
      var fromValues = diffMode === 'ab' ? (st.buffers.A.values || []) : (st.savedValues || []);
      var toValues = diffMode === 'ab' ? (st.buffers.B.values || []) : (st.buffers[st.activeAB].values || []);
      var totalSlots = Math.max(getActiveSlotCount(), fromValues.length, toValues.length);
      var rows = [];
      for (var i = 0; i < totalSlots; i++) {
        var spec = store.getParamSpec(i);
        if (!spec && fromValues[i] === undefined && toValues[i] === undefined) {
          continue;
        }
        var fallback = (spec && typeof spec.defaultValue === 'number') ? spec.defaultValue : 64;
        var fromVal = fromValues[i] != null ? Number(fromValues[i]) : fallback;
        var toVal = toValues[i] != null ? Number(toValues[i]) : fallback;
        if (fromVal === toVal) {
          continue;
        }
        var key = (spec && (spec.id || spec.key)) ? String(spec.id || spec.key) : slotToParamId(i);
        rows.push({
          index: i,
          key: key,
          label: store.getControlName(i),
          fromVal: fromVal,
          toVal: toVal,
          fromText: formatParamDiffValue(fromVal, spec),
          toText: formatParamDiffValue(toVal, spec),
          delta: toVal - fromVal
        });
      }
      return {
        mode: diffMode,
        count: rows.length,
        preserveUnknownBytes: Boolean(getActiveStorage().preserve_unknown_bytes),
        rows: rows
      };
    };

    store.mutatePatch = function (amountMode) {
      var def = currentSynth();
      var st = currentState();
      var buf = st.buffers[st.activeAB];
      var isBold = String(amountMode || '').toLowerCase() === 'bold';
      var modeName = isBold ? 'bold' : 'subtle';
      var amount = isBold ? 0.18 : 0.06;
      var slotCount = getActiveSlotCount();
      pushUndoSnapshot();
      var changed = 0;
      for (var uiSlot = 0; uiSlot < slotCount; uiSlot++) {
        var spec = store.getParamSpec(uiSlot);
        if (!spec) continue;
        if (isProtectedFromMutate(spec, store.getControlName(uiSlot))) continue;
        if (
          spec.value_type === 'bool' ||
          spec.value_type === 'enum' ||
          (Array.isArray(spec.enum_values) && spec.enum_values.length > 0)
        ) {
          continue;
        }
        var minVal = typeof spec.min === 'number' ? spec.min : 0;
        var maxVal = typeof spec.max === 'number' ? spec.max : 127;
        var span = maxVal - minVal;
        if (span <= 2) continue;
        var fallback = typeof spec.defaultValue === 'number' ? spec.defaultValue : clamp(64, minVal, maxVal);
        var base = buf.values[uiSlot] != null ? Number(buf.values[uiSlot]) : fallback;
        var gauss = ((Math.random() + Math.random() + Math.random()) / 1.5) - 1;
        var maxDelta = Math.max(1, Math.round(span * amount));
        var minStep = Math.max(1, Math.round(maxDelta * 0.25));
        var delta = Math.round(gauss * maxDelta);
        if (delta === 0) {
          delta = (uiSlot % 2 === 0 ? 1 : -1) * minStep;
        }
        var next = clamp(base + delta, minVal, maxVal);
        if (next === base) {
          next = clamp(base - delta, minVal, maxVal);
        }
        if (next === base) {
          next = base < maxVal ? base + 1 : base - 1;
        }
        buf.values[uiSlot] = next;
        var wireIdx = slotToWireIndex(uiSlot);
        ensureParamIndexAllocated(wireIdx);
        var off = getDenseOffset(st.activePart, wireIdx);
        if (off !== -1) store.values[off] = next;
        if (isHubConnected()) {
          sendParam(st.activePart, wireIdx, next, { immediate: true });
        }
        changed += 1;
      }
      if (changed > 0) {
        st.dirty = true;
      }
      st.syncStatus = def.oneWay ? 'Mutated (1-way)' : 'Mutated';
      setToast('Mutated ' + changed + ' tone/mod controls (' + (isBold ? '±18%' : '±6%') + ')');
      emit();
      return { ok: true, mode: modeName, amount: amount, mutated: changed };
    };

    store.getLastMidiPing = function () {
      var st = currentState();
      return (st && st.lastMidiPing) ? cloneObj(st.lastMidiPing) : null;
    };

    store.pingInstrument = function () {
      var st = currentState();
      if (!isHubConnected() || !transport || typeof transport.pingInstrument !== 'function') {
        var demoPing = {
          ok: false,
          inst_id: store.instId,
          mode: 'demo',
          latency_ms: 0,
          rx_bytes: 0,
          detail: 'Demo mode — connect Desktop Hub to test 5-pin DIN MIDI cabling'
        };
        st.lastMidiPing = demoPing;
        setToast(demoPing.detail);
        emit();
        return cloneObj(demoPing);
      }
      var targetId = effectiveHubInstId();
      var req = transport.pingInstrument(targetId);
      if (req && typeof req.then === 'function') {
        return req.then(function (resp) {
          var pingRes = {
            ok: Boolean(resp && resp.ok),
            inst_id: (resp && resp.inst_id) ? String(resp.inst_id) : targetId,
            mode: (resp && resp.mode) ? String(resp.mode) : 'hub',
            latency_ms: (resp && typeof resp.latency_ms === 'number') ? resp.latency_ms : 0,
            rx_bytes: (resp && typeof resp.rx_bytes === 'number') ? resp.rx_bytes : 0,
            detail: (resp && (resp.detail || resp.message))
              ? String(resp.detail || resp.message)
              : (resp && resp.ok ? 'MIDI SysEx link verified' : 'No MIDI SysEx reply received')
          };
          st.lastMidiPing = pingRes;
          var toastMsg = pingRes.detail;
          if (pingRes.ok && pingRes.latency_ms > 0 && toastMsg.indexOf('ms') === -1) {
            toastMsg += ' (' + Math.round(pingRes.latency_ms) + ' ms · ' + pingRes.rx_bytes + ' B)';
          }
          setToast(toastMsg, { kind: pingRes.ok ? 'info' : 'warn' });
          emit();
          return cloneObj(pingRes);
        });
      }
      return null;
    };

    store.isAuditionOpen = function () {
      return Boolean(auditionOpen);
    };

    store.setAuditionOpen = function (flag) {
      auditionOpen = Boolean(flag);
      emit();
      return auditionOpen;
    };

    store.toggleAuditionOpen = function () {
      auditionOpen = !auditionOpen;
      emit();
      return auditionOpen;
    };

    store.isAuditionHold = function () {
      return Boolean(auditionHold);
    };

    store.setAuditionHold = function (flag) {
      var next = Boolean(flag);
      if (auditionHold === next) return auditionHold;
      auditionHold = next;
      if (!auditionHold && auditionHeldNotes.length > 0) {
        var toRelease = cloneArray(auditionHeldNotes);
        auditionHeldNotes = [];
        auditionActivePad = '';
        store.triggerAudition('note_off', toRelease, { silentToast: true });
        return auditionHold;
      }
      emit();
      return auditionHold;
    };

    store.toggleAuditionHold = function () {
      return store.setAuditionHold(!auditionHold);
    };

    store.getAuditionState = function () {
      return {
        open: Boolean(auditionOpen),
        hold: Boolean(auditionHold),
        activePad: auditionActivePad,
        heldNotes: cloneArray(auditionHeldNotes),
        lastPayload: lastAuditionPayload ? {
          action: lastAuditionPayload.action,
          notes: cloneArray(lastAuditionPayload.notes),
          velocity: lastAuditionPayload.velocity,
          part: lastAuditionPayload.part
        } : null
      };
    };

    store.triggerAudition = function (action, notes, opts) {
      var o = opts || {};
      var rawAct = String(action || 'note_on').toLowerCase();
      var normAct = (rawAct === 'note_off' || rawAct === 'chord' || rawAct === 'panic') ? rawAct : 'note_on';
      var cleanNotes = [];
      if (Array.isArray(notes)) {
        for (var ni = 0; ni < notes.length; ni++) {
          var nVal = Number(notes[ni]);
          if (!isNaN(nVal)) cleanNotes.push(clamp(nVal, 0, 127));
        }
      } else if (typeof notes === 'number' && !isNaN(notes)) {
        cleanNotes.push(clamp(notes, 0, 127));
      } else if (normAct !== 'panic') {
        cleanNotes.push(60);
      }
      var vel = typeof o.velocity === 'number' ? clamp(o.velocity, 1, 127) : 100;
      var part = typeof o.part === 'number'
        ? clamp(o.part, 1, Math.max(1, store.partCount))
        : currentState().activePart;

      clearAuditionGateTimer();

      if (normAct === 'panic') {
        auditionHold = false;
        auditionHeldNotes = [];
        auditionActivePad = '';
      } else if (normAct === 'note_off') {
        auditionHeldNotes = [];
        auditionActivePad = '';
      } else if (auditionHold) {
        auditionHeldNotes = cloneArray(cleanNotes);
        auditionActivePad = o.padId ? String(o.padId) : cleanNotes.join(',');
      } else {
        auditionHeldNotes = [];
        auditionActivePad = o.padId ? String(o.padId) : '';
        if (o.autoGate && typeof setTimeout === 'function') {
          var gateMs = typeof o.gateMs === 'number' && o.gateMs > 0 ? o.gateMs : 420;
          var releaseNotes = cloneArray(cleanNotes);
          auditionGateTimer = setTimeout(function () {
            auditionGateTimer = null;
            auditionActivePad = '';
            store.triggerAudition('note_off', releaseNotes, { silentToast: true, part: part });
          }, gateMs);
        }
      }

      var payload = {
        action: normAct,
        notes: cleanNotes,
        velocity: vel,
        part: part
      };
      lastAuditionPayload = {
        action: normAct,
        notes: cloneArray(cleanNotes),
        velocity: vel,
        part: part
      };

      if (!isHubConnected() || !transport || typeof transport.sendAudition !== 'function') {
        var demoMsg = 'MIDI Audition sends real notes via Desktop Hub';
        if (!o.silentToast) {
          setToast(demoMsg);
        }
        emit();
        return {
          ok: false,
          mode: 'demo',
          action: normAct,
          notes: cloneArray(cleanNotes),
          velocity: vel,
          part: part,
          detail: demoMsg
        };
      }

      var targetId = effectiveHubInstId();
      var req = transport.sendAudition(targetId, payload);
      if (normAct === 'panic' && !o.silentToast) {
        setToast('MIDI Panic sent (Sustain Off · All Sound Off · All Notes Off)');
      }
      emit();
      if (req && typeof req.then === 'function') {
        return req.then(function (resp) {
          emit();
          return resp;
        });
      }
      return req;
    };

    store.savePatch = function (opts) {
      var o = opts || {};
      var st = currentState();
      var def = currentSynth();
      var buf = st.buffers[st.activeAB];
      var currentPatch = getPatchById(st, st.patchId);
      var cleanName = String(o.name || currentPatch.name).trim() || currentPatch.name;
      var tags = Array.isArray(o.tags) ? cloneArray(o.tags) : cloneArray(currentPatch.tags || []);
      var savedObj;

      if (o.asCopy) {
        var newId = def.id + '-copy-' + Date.now() + '-' + Math.floor(Math.random() * 1000);
        savedObj = {
          id: newId,
          name: cleanName,
          bank: 'User Copy',
          tags: tags,
          values: cloneArray(buf.values),
          labels: cloneObj(buf.labels),
          hwLink: o.hwLink ? cloneObj(o.hwLink) : null,
          hwSyncState: o.hwLink ? 'synced' : 'unlinked',
          isUser: true
        };
        st.patches.push(savedObj);
        st.customPatches.push(savedObj);
        st.patchId = newId;
        setToast('Saved copy "' + cleanName + '"');
      } else {
        currentPatch.name = cleanName;
        currentPatch.tags = tags;
        currentPatch.values = cloneArray(buf.values);
        currentPatch.labels = cloneObj(buf.labels);
        if (o.hwLink !== undefined) {
          currentPatch.hwLink = o.hwLink ? cloneObj(o.hwLink) : null;
          currentPatch.hwSyncState = o.hwLink ? 'synced' : 'unlinked';
        } else if (currentPatch.hwLink) {
          currentPatch.hwSyncState = 'local_ahead';
        }
        savedObj = currentPatch;
        setToast('Saved "' + cleanName + '"');
      }

      st.savedValues = cloneArray(buf.values);
      st.savedLabels = cloneObj(buf.labels);
      st.dirty = false;
      var hubLive = isInstrumentOnHub(store.instId);
      st.syncStatus = hubLive
        ? 'Saved locally (syncing…)'
        : (def.oneWay ? 'Saved locally (send-only)' : 'Saved locally');
      var saveReq = hubHttpJson('POST', '/v1/instruments/' + encodeURIComponent(effectiveHubInstId()) + '/patches', {
        preset_id: savedObj.id,
        name: cleanName,
        category: tags[0] || '',
        source_bank: savedObj.bank,
        tags: tags,
        params: valuesToParamsMap(buf.values, def, st),
        custom_labels: cloneObj(buf.labels),
        as_copy: Boolean(o.asCopy),
        hw_link: savedObj.hwLink || null
      });
      if (hubLive && saveReq && typeof saveReq.then === 'function') {
        saveReq.then(function (res) {
          if (res) {
            st.syncStatus = 'Saved & Synced';
          } else {
            st.syncStatus = 'Saved locally — Hub sync failed';
            setToast('Saved locally — Hub sync failed', { kind: 'warn' });
          }
          emit();
        }).catch(function () {
          st.syncStatus = 'Saved locally — Hub sync failed';
          setToast('Saved locally — Hub sync failed', { kind: 'warn' });
          emit();
        });
      }
      persistAll();
      emit();
      return cloneObj(savedObj);
    };

    store.deletePatch = function (patchId) {
      var st = currentState();
      var targetIdx = -1;
      for (var i = 0; i < st.patches.length; i++) {
        if (st.patches[i].id === patchId) {
          targetIdx = i;
          break;
        }
      }
      if (targetIdx === -1) return { ok: false, error: 'Patch not found' };
      var target = st.patches[targetIdx];
      var isUserPatch = Boolean(
        target.isUser ||
        target.bank === 'User Copy' ||
        String(target.id).indexOf('-copy-') !== -1 ||
        String(target.id).indexOf('-imp-') !== -1 ||
        String(target.id).indexOf('-hw-') !== -1
      );
      if (!isUserPatch || st.patches.length <= 1) {
        return { ok: false, error: 'Factory starter patches cannot be deleted' };
      }
      st.patches.splice(targetIdx, 1);
      for (var c = 0; c < st.customPatches.length; c++) {
        if (st.customPatches[c].id === patchId) {
          st.customPatches.splice(c, 1);
          break;
        }
      }
      if (st.patchId === patchId) {
        var fallback = st.patches[0];
        st.patchId = fallback.id;
        st.savedValues = cloneArray(fallback.values);
        st.savedLabels = cloneObj(fallback.labels);
        st.buffers.A = { values: cloneArray(fallback.values), labels: cloneObj(fallback.labels) };
        st.buffers.B = { values: cloneArray(fallback.values), labels: cloneObj(fallback.labels) };
        st.activeAB = 'A';
        st.dirty = false;
        syncTypedArraysFromState();
      }
      hubHttpJson('DELETE', '/v1/instruments/' + encodeURIComponent(effectiveHubInstId()) + '/patches/' + encodeURIComponent(String(patchId)));
      persistAll();
      setToast('Deleted "' + target.name + '"');
      emit();
      return { ok: true, deleted: true, preset_id: patchId };
    };

    /* -------------------- Synth Settings (Persistent) -------------------- */

    store.getSynthSettings = function (instId) {
      var sid = instId && synthStates[instId] ? instId : store.instId;
      var st = synthStates[sid];
      var out = cloneObj(st.settings);
      out.midi_learn_bindings = cloneObj(st.bindings);
      out.custom_labels = cloneObj(st.buffers[st.activeAB].labels);
      out.theme_id = themeId;
      out.layout_id = layoutId;
      out.complexity = complexity;
      return out;
    };

    store.updateSynthSettings = function (partial) {
      var p = partial || {};
      var st = currentState();
      var next = cloneObj(st.settings);

      if (p.sysex_device_id !== undefined) {
        var devId = Number(p.sysex_device_id);
        if (isNaN(devId) || Math.floor(devId) !== devId || devId < 0 || devId > 126) {
          return { ok: false, error: 'SysEx Device ID must be an integer between 0 and 126.' };
        }
        next.sysex_device_id = devId;
      }
      if (p.soft_thru !== undefined) {
        var stMode = String(p.soft_thru);
        if (stMode !== 'auto' && stMode !== 'on' && stMode !== 'off') {
          return { ok: false, error: 'soft_thru must be "auto", "on", or "off".' };
        }
        next.soft_thru = stMode;
        softThru = stMode;
      }
      if (p.packet_delay_ms !== undefined) next.packet_delay_ms = clamp(p.packet_delay_ms, 0, 2000);
      if (p.experimental_hw_write !== undefined) next.experimental_hw_write = Boolean(p.experimental_hw_write);
      if (p.tier2b_enabled !== undefined) next.tier2b_enabled = Boolean(p.tier2b_enabled);
      if (p.checklist_ack !== undefined) next.checklist_ack = Boolean(p.checklist_ack);
      if (p.midi_in_port !== undefined) next.midi_in_port = String(p.midi_in_port || '');
      if (p.midi_out_port !== undefined) next.midi_out_port = String(p.midi_out_port || '');
      if (p.display_name !== undefined && String(p.display_name).trim()) next.display_name = String(p.display_name).trim();
      if (p.default_view_id !== undefined) next.default_view_id = String(p.default_view_id);
      if (p.theme_id !== undefined) {
        var normTheme = normalizeThemeId(p.theme_id);
        for (var ti = 0; ti < SM.THEMES.length; ti++) {
          if (SM.THEMES[ti].id === normTheme) {
            themeId = normTheme;
            next.theme_id = normTheme;
            break;
          }
        }
      }
      if (p.layout_id !== undefined) {
        layoutId = (p.layout_id === 'hardware_map' && (currentSynth().hasHardwareMap || hasBindingsFor(store.instId)))
          ? 'hardware_map' : 'custom_grid';
        next.layout_id = layoutId;
      }
      if (p.complexity !== undefined) {
        complexity = p.complexity === 'deep' ? 'deep' : 'simple';
        next.complexity = complexity;
      }
      if (p.midi_learn_bindings && typeof p.midi_learn_bindings === 'object') {
        st.bindings = cloneObj(p.midi_learn_bindings);
        next.midi_learn_bindings = cloneObj(st.bindings);
      }
      if (p.custom_labels && typeof p.custom_labels === 'object') {
        st.buffers[st.activeAB].labels = cloneObj(p.custom_labels);
        next.custom_labels = cloneObj(st.buffers[st.activeAB].labels);
      }
      next.updated_at = new Date().toISOString();
      st.settings = next;
      persistAll();
      var putReq = hubHttpJson('PUT', '/v1/instruments/' + encodeURIComponent(effectiveHubInstId()) + '/settings', next);
      if (putReq && typeof putReq.then === 'function') {
        putReq.then(function (resp) {
          if (resp && typeof resp === 'object') {
            var changed = false;
            if (resp.active_midi_in !== undefined) {
              midiPorts.active_in = typeof resp.active_midi_in === 'string' ? resp.active_midi_in : null;
              changed = true;
            }
            if (resp.active_midi_out !== undefined) {
              midiPorts.active_out = typeof resp.active_midi_out === 'string' ? resp.active_midi_out : null;
              changed = true;
            }
            if (typeof resp.midi_mock_mode === 'boolean') {
              midiPorts.mock_mode = resp.midi_mock_mode;
              midiPorts.loaded = true;
              changed = true;
            }
            if (changed) emit();
          }
          if (p.midi_in_port !== undefined || p.midi_out_port !== undefined) {
            syncMidiPortsFromHub();
          }
        });
      }
      setToast('Saved ' + currentSynth().shortName + ' settings');
      emit();
      return { ok: true, settings: cloneObj(next) };
    };

    /* -------------------- Software Export / Import Backup -------------------- */

    store.exportBackup = function (opts) {
      var o = opts || {};
      var targetIds = o.onlyCurrentSynth ? [store.instId] : synthIds;
      var patchesOut = [];
      var settingsOut = [];
      var hwBackupsOut = [];
      var viewsOut = [];
      for (var i = 0; i < targetIds.length; i++) {
        var sid = targetIds[i];
        var sst = synthStates[sid];
        var sdef = SM.SYNTHS[sid];
        if (!sst || !sdef) continue;
        settingsOut.push(store.getSynthSettings(sid));
        for (var j = 0; j < sst.customPatches.length; j++) {
          var cp = sst.customPatches[j];
          patchesOut.push({
            inst_id: sid,
            preset_id: cp.id,
            name: cp.name,
            category: (cp.tags && cp.tags[0]) || '',
            source_bank: cp.bank || 'User Copy',
            tags: Array.isArray(cp.tags) ? cloneArray(cp.tags) : [],
            params: valuesToParamsMap(cp.values, sdef, sst),
            values: cloneArray(cp.values),
            custom_labels: cloneObj(cp.labels),
            hw_link: cp.hwLink ? cloneObj(cp.hwLink) : null,
            is_user: true
          });
        }
        if (Array.isArray(sst.hwBackups)) {
          for (var bk = 0; bk < sst.hwBackups.length; bk++) {
            hwBackupsOut.push(deepCloneJson(sst.hwBackups[bk]));
          }
        }
        var uViews = userPanelsBySynth[sid];
        if (uViews && typeof uViews === 'object') {
          var uvKeys = Object.keys(uViews);
          for (var uk = 0; uk < uvKeys.length; uk++) {
            if (uViews[uvKeys[uk]]) {
              viewsOut.push({ inst_id: sid, panel: stripInternalPanelMeta(uViews[uvKeys[uk]]) });
            }
          }
        }
      }
      return JSON.stringify({
        schema: 'patchscreen.backup/v1',
        exported_at: new Date().toISOString(),
        patches: patchesOut,
        settings: settingsOut,
        hw_backups: hwBackupsOut,
        configs: [],
        views: viewsOut
      }, null, 2);
    };

    function triggerTextOrBinaryDownload(contentOrBuffer, filename, mimeType) {
      var downloaded = false;
      try {
        if (
          typeof Blob === 'function' &&
          typeof URL !== 'undefined' &&
          typeof URL.createObjectURL === 'function' &&
          typeof document !== 'undefined' &&
          document &&
          document.body &&
          typeof document.createElement === 'function' &&
          typeof document.body.appendChild === 'function' &&
          typeof document.body.removeChild === 'function'
        ) {
          var blob = new Blob([contentOrBuffer], { type: mimeType || 'application/octet-stream' });
          var url = URL.createObjectURL(blob);
          var link = document.createElement('a');
          link.href = url;
          link.download = filename;
          document.body.appendChild(link);
          if (typeof link.click === 'function') {
            link.click();
            downloaded = true;
          }
          document.body.removeChild(link);
          if (typeof URL.revokeObjectURL === 'function') {
            if (typeof setTimeout === 'function') {
              setTimeout(function () { URL.revokeObjectURL(url); }, 1000);
            } else {
              URL.revokeObjectURL(url);
            }
          }
        }
      } catch (err) {
        downloaded = false;
      }
      return downloaded;
    }

    store.downloadVaultBackup = function (opts) {
      var o = opts || {};
      var dateTag = new Date().toISOString().slice(0, 10);
      var filename = 'patchscreen-vault-backup-' + dateTag + '.json';
      if (isHubConnected() && transport && typeof transport.exportBackup === 'function') {
        var reqInst = o.onlyCurrentSynth && isInstrumentOnHub(store.instId) ? effectiveHubInstId() : '';
        var p = transport.exportBackup(reqInst);
        if (p && typeof p.then === 'function') {
          return p.then(function (hubBundle) {
            var jsonStr;
            if (hubBundle && !hubBundle.error && hubBundle.schema === 'patchscreen.backup/v1') {
              jsonStr = JSON.stringify(hubBundle, null, 2);
            } else {
              jsonStr = store.exportBackup(opts);
            }
            var dl = triggerTextOrBinaryDownload(jsonStr, filename, 'application/json');
            setToast(dl ? ('Downloaded ' + filename) : 'Vault backup snapshot ready (.json)');
            emit();
            return {
              ok: true,
              source: (hubBundle && !hubBundle.error && hubBundle.schema === 'patchscreen.backup/v1') ? 'hub' : 'local',
              downloaded: dl,
              fallback: !dl,
              filename: filename,
              bytes: jsonStr.length,
              json: jsonStr
            };
          });
        }
      }
      var jsonStr = store.exportBackup(opts);
      var downloaded = triggerTextOrBinaryDownload(jsonStr, filename, 'application/json');
      setToast(downloaded ? ('Downloaded ' + filename) : 'Vault backup snapshot ready (.json)');
      emit();
      return {
        ok: true,
        source: 'local',
        downloaded: downloaded,
        fallback: !downloaded,
        filename: filename,
        bytes: jsonStr.length,
        json: jsonStr
      };
    };

    store.getVaultInfo = function (synthId) {
      var sid = synthId && synthStates[synthId] ? synthId : store.instId;
      var st = synthStates[sid];
      return (st && st.vaultInfo) ? deepCloneJson(st.vaultInfo) : { stats: null, entries: [], loaded: false };
    };

    store.refreshVault = function (bankId) {
      return syncVaultFromHub(bankId);
    };

    store.captureVaultBank = function (bankId, opts) {
      var o = opts || {};
      var storage = getActiveStorage();
      var chosenBank = bankId || (storage.banks.length ? storage.banks[0].id : '');
      if (storage.tier === 'none' || !chosenBank) {
        return { ok: false, code: 'STORAGE_UNSUPPORTED', error: 'This synth profile has no hardware bank storage.' };
      }
      if (!isInstrumentOnHub(store.instId) || !transport || typeof transport.captureVaultBank !== 'function') {
        setToast('Demo mode — connect Desktop Hub to capture .syx bank dumps into Vault');
        emit();
        return { ok: false, mode: 'demo', code: 'OFFLINE', error: 'Connect Desktop Hub to capture .syx bank dumps.' };
      }
      var targetId = effectiveHubInstId();
      var reqSynthId = store.instId;
      var payload = { bank_id: chosenBank };
      if (typeof o.max_slots === 'number' && o.max_slots > 0) {
        payload.max_slots = Math.floor(o.max_slots);
      }
      var req = transport.captureVaultBank(targetId, payload);
      if (req && typeof req.then === 'function') {
        return req.then(function (resp) {
          if (!resp || resp.error || resp.ok === false) {
            var errMsg = (resp && resp.message) ? resp.message : 'Vault bank capture failed';
            setToast('Vault capture failed: ' + errMsg, { kind: 'warn' });
            emit();
            return { ok: false, code: (resp && resp.code) || 'CAPTURE_FAILED', error: errMsg };
          }
          var st = synthStates[reqSynthId];
          if (st && resp.stats) {
            st.vaultInfo.stats = cloneObj(resp.stats);
            st.vaultInfo.loaded = true;
          }
          syncVaultFromHub();
          var capCount = typeof resp.captured_slots === 'number' ? resp.captured_slots : 0;
          setToast('Captured ' + capCount + ' .syx slot' + (capCount === 1 ? '' : 's') + ' from ' + chosenBank + ' into Vault');
          emit();
          return {
            ok: true,
            bank_id: resp.bank_id || chosenBank,
            captured_slots: capCount,
            new_blobs: resp.new_blobs || 0,
            deduplicated_blobs: resp.deduplicated_blobs || 0,
            total_bytes: resp.total_bytes || 0,
            stats: resp.stats || null
          };
        });
      }
      return { ok: false, mode: 'demo', code: 'OFFLINE', error: 'Vault capture unavailable.' };
    };

    store.exportVaultBankSyx = function (bankId, opts) {
      var storage = getActiveStorage();
      var chosenBank = bankId || (storage.banks.length ? storage.banks[0].id : '');
      if (storage.tier === 'none' || !chosenBank) {
        return { ok: false, code: 'STORAGE_UNSUPPORTED', error: 'This synth profile has no hardware bank storage.' };
      }
      if (!isInstrumentOnHub(store.instId) || !transport || typeof transport.exportVaultBank !== 'function') {
        setToast('Demo mode — connect Desktop Hub to export .syx bank dumps');
        emit();
        return { ok: false, mode: 'demo', code: 'OFFLINE', error: 'Connect Desktop Hub to export .syx bank dumps.' };
      }
      var targetId = effectiveHubInstId();
      var req = transport.exportVaultBank(targetId, chosenBank, opts);
      if (req && typeof req.then === 'function') {
        return req.then(function (resp) {
          if (!resp || resp.error || resp.ok === false) {
            var errMsg = (resp && resp.message) ? resp.message : 'No captured .syx bank in Vault yet';
            setToast('Vault .syx export: ' + errMsg, { kind: 'warn' });
            emit();
            return { ok: false, code: (resp && resp.code) || 'EXPORT_FAILED', error: errMsg };
          }
          var fn = resp.filename || (sanitizeIdToken(targetId + '_' + chosenBank, 'bank') + '.syx');
          var dl = triggerTextOrBinaryDownload(resp.bytes, fn, 'application/octet-stream');
          setToast(dl ? ('Exported ' + fn + ' (' + resp.byteLength + ' B)') : ('Vault .syx ready (' + fn + ', ' + resp.byteLength + ' B)'));
          emit();
          return {
            ok: true,
            downloaded: dl,
            fallback: !dl,
            filename: fn,
            byteLength: resp.byteLength,
            bytes: resp.bytes
          };
        });
      }
      return { ok: false, mode: 'demo', code: 'OFFLINE', error: 'Vault export unavailable.' };
    };

    store.importBackup = function (jsonInput) {
      var data = jsonInput;
      if (typeof jsonInput === 'string') {
        try {
          data = JSON.parse(jsonInput);
        } catch (err) {
          return { ok: false, error: 'Invalid JSON backup file.' };
        }
      }
      if (!data || typeof data !== 'object' || data.schema !== 'patchscreen.backup/v1') {
        return { ok: false, error: 'Unsupported backup schema (expected "patchscreen.backup/v1").' };
      }

      var importedPatches = 0;
      var importedSettings = 0;
      var importedViews = 0;
      var importedConfigs = Array.isArray(data.configs) ? data.configs.length : 0;

      function resolveImportedSynthId(rawInstId, rawProfileId, fallbackId) {
        if (rawInstId && synthStates[rawInstId]) return rawInstId;
        var mapped = mapHubInstToLocalSynth(rawInstId, rawProfileId);
        if (mapped && synthStates[mapped]) return mapped;
        return fallbackId || null;
      }

      if (Array.isArray(data.patches)) {
        for (var i = 0; i < data.patches.length; i++) {
          var entry = data.patches[i];
          if (!entry || typeof entry !== 'object') continue;
          var sid = resolveImportedSynthId(entry.inst_id, entry.inst_profile_id || entry.profile_id, store.instId);
          var sst = synthStates[sid];
          var sdef = SM.SYNTHS[sid];
          var pid = String(entry.preset_id || entry.id || (sid + '-imp-' + Date.now() + '-' + i));
          var vals = Array.isArray(entry.values)
            ? cloneArray(entry.values)
            : paramsMapToValues(entry.params, sdef, null, sst);
          var minLen = slotCountForDef(sdef, 0);
          while (vals.length < minLen) vals.push(64);
          var patchObj = {
            id: pid,
            name: String(entry.name || 'Imported Patch').slice(0, 64),
            bank: String(entry.source_bank || entry.bank || 'Imported'),
            tags: Array.isArray(entry.tags) ? cloneArray(entry.tags) : [],
            values: vals,
            labels: entry.custom_labels ? cloneObj(entry.custom_labels) : (entry.labels ? cloneObj(entry.labels) : {}),
            hwLink: entry.hw_link ? cloneObj(entry.hw_link) : null,
            hwSyncState: entry.hw_link ? 'local_ahead' : 'unlinked',
            isUser: true
          };
          var replaced = false;
          for (var j = 0; j < sst.patches.length; j++) {
            if (sst.patches[j].id === pid) { sst.patches[j] = patchObj; replaced = true; break; }
          }
          if (!replaced) sst.patches.push(patchObj);
          var replacedCustom = false;
          for (var c = 0; c < sst.customPatches.length; c++) {
            if (sst.customPatches[c].id === pid) { sst.customPatches[c] = patchObj; replacedCustom = true; break; }
          }
          if (!replacedCustom) sst.customPatches.push(patchObj);
          importedPatches += 1;
        }
      }

      if (Array.isArray(data.settings)) {
        for (var s = 0; s < data.settings.length; s++) {
          var sd = data.settings[s];
          if (!sd || typeof sd !== 'object') continue;
          var targetSid = resolveImportedSynthId(sd.inst_id, sd.profile_id, null);
          if (!targetSid) continue;
          var tsst = synthStates[targetSid];
          if (typeof sd.sysex_device_id === 'number' && sd.sysex_device_id >= 0 && sd.sysex_device_id <= 126) {
            tsst.settings.sysex_device_id = Math.round(sd.sysex_device_id);
          }
          if (sd.soft_thru === 'auto' || sd.soft_thru === 'on' || sd.soft_thru === 'off') {
            tsst.settings.soft_thru = sd.soft_thru;
          }
          if (typeof sd.packet_delay_ms === 'number') tsst.settings.packet_delay_ms = clamp(sd.packet_delay_ms, 0, 2000);
          if (sd.experimental_hw_write === false) tsst.settings.experimental_hw_write = false;
          if (typeof sd.midi_in_port === 'string') tsst.settings.midi_in_port = sd.midi_in_port;
          if (typeof sd.midi_out_port === 'string') tsst.settings.midi_out_port = sd.midi_out_port;
          importedSettings += 1;
        }
      }

      var validViewsForHub = [];
      if (Array.isArray(data.views)) {
        for (var v = 0; v < data.views.length; v++) {
          var vd = data.views[v];
          if (!vd || typeof vd !== 'object') continue;
          var panelObj = vd.panel && typeof vd.panel === 'object' ? vd.panel : (vd.schema === 'patchscreen.panel/v1' ? vd : null);
          if (!panelObj || !panelObj.id || isForbiddenKey(String(panelObj.id))) continue;
          var vSid = resolveImportedSynthId(vd.inst_id, panelObj.profile_id, null);
          if (!vSid) continue;
          var cleanView = stripInternalPanelMeta(panelObj);
          if (!validatePanelSpecForStore(cleanView).valid) continue;
          if (!userPanelsBySynth[vSid] || typeof userPanelsBySynth[vSid] !== 'object') {
            userPanelsBySynth[vSid] = {};
          }
          var storedView = deepCloneJson(cleanView);
          storedView._source = 'ui_view';
          userPanelsBySynth[vSid][String(panelObj.id)] = storedView;
          validViewsForHub.push({ inst_id: vSid, panel: cleanView });
          importedViews += 1;
        }
      }

      var hubReq = null;
      if (isHubConnected() && transport && typeof transport.importBackup === 'function') {
        var hubPayload = stripForbiddenDeep(deepCloneJson(data));
        var mapLocalToHubId = function (localOrHubId, profId) {
          var loc = resolveImportedSynthId(localOrHubId, profId, null);
          if (loc) {
            var hi = findHubInstrumentForLocalSynth(loc);
            if (hi && hi.inst_id) return hi.inst_id;
          }
          return localOrHubId;
        };
        if (Array.isArray(hubPayload.patches)) {
          for (var hp = 0; hp < hubPayload.patches.length; hp++) {
            if (hubPayload.patches[hp] && hubPayload.patches[hp].inst_id) {
              hubPayload.patches[hp].inst_id = mapLocalToHubId(hubPayload.patches[hp].inst_id, hubPayload.patches[hp].profile_id);
            }
          }
        }
        if (Array.isArray(hubPayload.settings)) {
          for (var hs = 0; hs < hubPayload.settings.length; hs++) {
            if (hubPayload.settings[hs]) {
              if (hubPayload.settings[hs].experimental_hw_write === true) {
                hubPayload.settings[hs].experimental_hw_write = false;
              }
              if (hubPayload.settings[hs].tier2b_enabled === true) {
                hubPayload.settings[hs].tier2b_enabled = false;
              }
              if (hubPayload.settings[hs].inst_id) {
                hubPayload.settings[hs].inst_id = mapLocalToHubId(hubPayload.settings[hs].inst_id, hubPayload.settings[hs].profile_id);
              }
            }
          }
        }
        if (Array.isArray(hubPayload.views)) {
          hubPayload.views = [];
          for (var hv = 0; hv < validViewsForHub.length; hv++) {
            var vv = validViewsForHub[hv];
            hubPayload.views.push({
              inst_id: mapLocalToHubId(vv.inst_id, vv.panel && vv.panel.profile_id),
              panel: deepCloneJson(vv.panel)
            });
          }
        }
        hubReq = transport.importBackup(hubPayload);
      }
      persistAll();
      var patchWord = importedPatches + ' patch' + (importedPatches === 1 ? '' : 'es');
      if (hubReq && typeof hubReq.then === 'function') {
        /* The Hub owns the shared library: do not claim success until it has accepted the
         * bundle, and say so plainly when it has not (other screens and the DAW bridge would
         * otherwise never see patches this screen reports as imported). */
        var hubImportFailed = function (why) {
          setToast(
            'Imported ' + patchWord + ' on this screen only — the Hub did not accept the backup' +
              (why ? ' (' + why + ')' : ''),
            { kind: 'warn' }
          );
          emit();
        };
        setToast('Importing ' + patchWord + ' to the Hub…');
        hubReq.then(function (res) {
          if (res && res.ok === false) {
            hubImportFailed(res.message || res.code || '');
            return;
          }
          setToast('Imported ' + patchWord);
          emit();
        }, function (err) {
          hubImportFailed(err && err.message ? String(err.message) : '');
        });
      } else {
        setToast('Imported ' + patchWord);
      }
      emit();
      return {
        ok: true,
        imported_patches: importedPatches,
        imported_settings: importedSettings,
        imported_views: importedViews,
        imported_configs: importedConfigs,
        hub_sync: Boolean(hubReq),
        request: hubReq
      };
    };

    /* -------------------- Experimental Hardware Memory -------------------- */

    function getActiveStorage() {
      var st = currentState();
      if (st && st.hubStorage && st.hubStorage.tier) {
        return cloneStorageSummary(st.hubStorage);
      }
      var def = currentSynth();
      return (def && def.storage) ? cloneStorageSummary(def.storage) : cloneObj(EMPTY_STORAGE);
    }

    function createBackupRecord(st, def, slotObj) {
      var id = def.id + '-bk-' + Date.now() + '-' + backupSeq;
      backupSeq += 1;
      var rec = {
        backup_id: id,
        inst_id: def.id,
        bank_id: slotObj.bank_id,
        bank_label: slotObj.bank_label,
        slot: slotObj.slot,
        hw_name: slotObj.name,
        values: cloneArray(slotObj.values),
        labels: cloneObj(slotObj.labels),
        bytes: 1620,
        created_at: new Date().toISOString()
      };
      st.hwBackups.unshift(rec);
      if (st.hwBackups.length > 20) st.hwBackups.pop();
      return rec;
    }

    store.getHwStorageInfo = function () {
      return getActiveStorage();
    };

    store.getHwSlots = function (bankId) {
      var st = currentState();
      var def = currentSynth();
      var storage = getActiveStorage();
      var isLive = isInstrumentOnHub(store.instId);
      ensureHwMemoryBanksForStorage(st, def, storage, isLive);
      var chosenBank = bankId || (storage.banks.length ? storage.banks[0].id : '');
      var list = [];
      var sourceMap = isLive ? st.hwMemory.hubSlotsByBank : st.hwMemory.slotsByBank;
      if (isLive && chosenBank && !st.hwMemory.hubHydratedBanks[chosenBank]) {
        st.hwMemory.hubHydratedBanks[chosenBank] = 'fetching';
        syncHwSlotsFromHub(chosenBank);
      }
      if (storage.tier !== 'none' && sourceMap && chosenBank && sourceMap[chosenBank]) {
        var raw = sourceMap[chosenBank];
        for (var i = 0; i < raw.length; i++) {
          list.push({
            bank_id: raw[i].bank_id,
            bank_label: raw[i].bank_label,
            slot: raw[i].slot,
            name: raw[i].name,
            category: raw[i].category,
            writable: raw[i].writable,
            reserved: raw[i].reserved,
            medium: raw[i].medium,
            scanned: raw[i].scanned
          });
        }
      }
      return {
        storage_tier: storage.tier,
        verification: storage.verification,
        experimental_hw_write_enabled: Boolean(st.settings.experimental_hw_write),
        requires_memory_protect_off: storage.requires_memory_protect_off,
        supports_fast_name_scan: storage.supports_fast_name_scan,
        name_max_len: storage.name_max_len,
        banks: storage.banks,
        bank_id: chosenBank,
        slots: list,
        last_scan: st.hwMemory ? st.hwMemory.lastScan : null
      };
    };

    store.scanHwBank = function (bankId, mode) {
      var st = currentState();
      var def = currentSynth();
      var storage = getActiveStorage();
      if (storage.tier === 'none') return { ok: false, code: 'STORAGE_UNSUPPORTED', error: 'This synth profile has no hardware memory map.' };
      var targetBankId = bankId || (storage.banks.length ? storage.banks[0].id : '');
      var bank = findBank(storage, targetBankId);
      if (!bank) return { ok: false, code: 'BANK_NOT_FOUND', error: 'Unknown bank: ' + targetBankId };
      var scanMode = mode === 'full' ? 'full' : 'names';

      if (isInstrumentOnHub(store.instId) && transport && typeof transport.scanHw === 'function') {
        var targetId = effectiveHubInstId();
        var reqSynthId = store.instId;
        var req = transport.scanHw(targetId, { bank_id: targetBankId, mode: scanMode });
        if (req && typeof req.then === 'function') {
          return req.then(function (resp) {
            var sst = synthStates[reqSynthId];
            var sdef = SM.SYNTHS[reqSynthId];
            if (!resp || resp.error || resp.ok === false) {
              var errMsg = (resp && resp.message) ? resp.message : 'Hardware scan failed';
              setToast('Scan failed: ' + errMsg, { kind: 'warn' });
              emit();
              return { ok: false, code: (resp && resp.code) || 'SCAN_FAILED', error: errMsg };
            }
            var sStorage = (sst && sst.hubStorage) || cloneStorageSummary(sdef && sdef.storage);
            if (sst && Array.isArray(resp.slots)) {
              hydrateHubSlotsIntoState(sst, sdef, sStorage, resp.slots, true);
            }
            var scannedCount = typeof resp.scanned === 'number' ? resp.scanned : (Array.isArray(resp.slots) ? resp.slots.length : 0);
            var elapsedMs = typeof resp.elapsed_ms === 'number' ? resp.elapsed_ms : 0;
            if (sst && sst.hwMemory) {
              sst.hwMemory.lastScan = { bank_id: targetBankId, mode: scanMode, scanned: scannedCount, elapsed_ms: elapsedMs, ts: Date.now() };
            }
            setToast('Scanned ' + scannedCount + ' slots in ' + bank.label + ' (' + scanMode + ')');
            emit();
            return {
              ok: true,
              mode: scanMode,
              source: 'hub',
              scanned: scannedCount,
              bank_id: resp.bank_id || targetBankId,
              elapsed_ms: elapsedMs,
              slots: store.getHwSlots(targetBankId).slots
            };
          });
        }
      }

      ensureHwMemoryBanksForStorage(st, def, storage, false);
      var list = st.hwMemory.slotsByBank[targetBankId] || [];
      for (var i = 0; i < list.length; i++) list[i].scanned = true;
      var elapsed = scanMode === 'names' ? (storage.supports_fast_name_scan ? 420 : 1200) : 2400;
      st.hwMemory.lastScan = { bank_id: targetBankId, mode: scanMode, scanned: list.length, elapsed_ms: elapsed, ts: Date.now() };
      setToast('Scanned ' + list.length + ' slots in ' + bank.label + ' (' + scanMode + ')');
      emit();
      return { ok: true, scanned: list.length, bank_id: targetBankId, mode: scanMode, elapsed_ms: elapsed, slots: store.getHwSlots(targetBankId).slots };
    };

    store.pullHwSlot = function (bankId, slot, saveToLibrary) {
      var st = currentState();
      var def = currentSynth();
      var storage = getActiveStorage();
      if (storage.tier === 'none') return { ok: false, code: 'STORAGE_UNSUPPORTED', error: 'This synth profile has no hardware memory map.' };
      var bank = findBank(storage, bankId);
      var slotNum = Number(slot);
      if (!bank || isNaN(slotNum) || slotNum < bank.slot_start || slotNum > bank.slot_end) {
        return { ok: false, code: 'SLOT_NOT_FOUND', error: 'Slot not found: ' + bankId + ':' + slotNum };
      }

      if (isInstrumentOnHub(store.instId) && transport && typeof transport.pullHwSlot === 'function') {
        var targetId = effectiveHubInstId();
        var reqSynthId = store.instId;
        var req = transport.pullHwSlot(targetId, {
          bank_id: bankId,
          slot: slotNum,
          save_to_library: saveToLibrary !== false
        });
        if (req && typeof req.then === 'function') {
          return req.then(function (resp) {
            var sst = synthStates[reqSynthId];
            var sdef = SM.SYNTHS[reqSynthId];
            if (!resp || resp.error || resp.ok === false || !resp.patch) {
              var errMsg = (resp && resp.message) ? resp.message : 'Hardware slot pull failed';
              setToast('Load from synth failed: ' + errMsg, { kind: 'warn' });
              emit();
              return { ok: false, code: (resp && resp.code) || 'PULL_FAILED', error: errMsg };
            }
            var dto = resp.patch;
            var pVals = paramsMapToValues(dto.params, sdef, null, sst);
            var pLabels = dto.custom_labels ? cloneObj(dto.custom_labels) : {};
            var realBkId = resp.backup_id || (sdef.id + '-hub-bk-' + Date.now());
            var bytesRecv = typeof resp.bytes_received === 'number' ? resp.bytes_received : 0;
            var pName = String(dto.name || ('Slot ' + pad3(slotNum)));
            var bkRec = {
              backup_id: realBkId,
              inst_id: targetId,
              bank_id: bank.id,
              bank_label: bank.label,
              slot: slotNum,
              hw_name: pName,
              values: cloneArray(pVals),
              labels: cloneObj(pLabels),
              bytes: bytesRecv,
              created_at: new Date().toISOString()
            };
            sst.hwBackups.unshift(bkRec);
            if (sst.hwBackups.length > 20) sst.hwBackups.pop();
            hydrateHubSlotsIntoState(sst, sdef, sst.hubStorage || cloneStorageSummary(sdef.storage), [{
              bank_id: bank.id,
              slot: slotNum,
              name: pName,
              category: dto.category || '',
              writable: Boolean(bank.writable && !isSlotReservedInBank(bank, slotNum)),
              reserved: isSlotReservedInBank(bank, slotNum),
              medium: bank.medium
            }], true);
            var hwLinkHub = { bank_id: bank.id, bank_label: bank.label, slot: slotNum, hw_name: pName, backup_id: realBkId, synced_at: new Date().toISOString() };
            if (reqSynthId === store.instId) pushUndoSnapshot();
            var pulledHubPatch = {
              id: String(dto.preset_id || (sdef.id + '-hw-' + bank.id + '-' + slotNum)),
              name: pName,
              bank: bank.label + ' · ' + pad3(slotNum),
              tags: Array.isArray(dto.tags) ? cloneArray(dto.tags) : (dto.category ? [dto.category] : []),
              values: cloneArray(pVals),
              labels: cloneObj(pLabels),
              hwLink: hwLinkHub,
              hwSyncState: 'synced',
              isUser: true
            };
            if (saveToLibrary !== false) {
              var f1 = false;
              for (var j1 = 0; j1 < sst.patches.length; j1++) {
                if (sst.patches[j1].id === pulledHubPatch.id) { sst.patches[j1] = pulledHubPatch; f1 = true; break; }
              }
              if (!f1) sst.patches.push(pulledHubPatch);
              var f2 = false;
              for (var c1 = 0; c1 < sst.customPatches.length; c1++) {
                if (sst.customPatches[c1].id === pulledHubPatch.id) { sst.customPatches[c1] = pulledHubPatch; f2 = true; break; }
              }
              if (!f2) sst.customPatches.push(pulledHubPatch);
              sst.patchId = pulledHubPatch.id;
            }
            sst.savedValues = cloneArray(pVals);
            sst.savedLabels = cloneObj(pLabels);
            sst.buffers.A = { values: cloneArray(pVals), labels: cloneObj(pLabels) };
            sst.buffers.B = { values: cloneArray(pVals), labels: cloneObj(pLabels) };
            sst.activeAB = 'A';
            sst.dirty = false;
            sst.syncStatus = 'Pulled ' + bank.id + ':' + pad3(slotNum);
            if (reqSynthId === store.instId) syncTypedArraysFromState();
            persistAll();
            setToast('Pulled "' + pName + '" from ' + bank.label + ' ' + pad3(slotNum));
            emit();
            return { ok: true, source: 'hub', patch: cloneObj(pulledHubPatch), backup_id: realBkId, bytes_received: bytesRecv };
          });
        }
      }

      ensureHwMemoryBanksForStorage(st, def, storage, false);
      var list = st.hwMemory.slotsByBank[bankId] || [];
      var slotObj = null;
      for (var i = 0; i < list.length; i++) {
        if (list[i].slot === slotNum) { slotObj = list[i]; break; }
      }
      if (!slotObj) return { ok: false, code: 'SLOT_NOT_FOUND', error: 'Slot not found: ' + bankId + ':' + slotNum };
      var backup = createBackupRecord(st, def, slotObj);
      var hwLink = { bank_id: slotObj.bank_id, bank_label: slotObj.bank_label, slot: slotObj.slot, hw_name: slotObj.name, backup_id: backup.backup_id, synced_at: new Date().toISOString() };
      pushUndoSnapshot();
      var pulledPatch = {
        id: def.id + '-hw-' + slotObj.bank_id + '-' + slotObj.slot,
        name: slotObj.name,
        bank: slotObj.bank_label + ' · ' + pad3(slotObj.slot),
        tags: slotObj.category && slotObj.category !== 'Reserved' ? [slotObj.category] : [],
        values: cloneArray(slotObj.values),
        labels: cloneObj(slotObj.labels),
        hwLink: hwLink,
        hwSyncState: 'synced',
        isUser: true
      };
      if (saveToLibrary !== false) {
        var found = false;
        for (var j = 0; j < st.patches.length; j++) {
          if (st.patches[j].id === pulledPatch.id) { st.patches[j] = pulledPatch; found = true; break; }
        }
        if (!found) st.patches.push(pulledPatch);
        var foundC = false;
        for (var c = 0; c < st.customPatches.length; c++) {
          if (st.customPatches[c].id === pulledPatch.id) { st.customPatches[c] = pulledPatch; foundC = true; break; }
        }
        if (!foundC) st.customPatches.push(pulledPatch);
        st.patchId = pulledPatch.id;
      }
      st.savedValues = cloneArray(slotObj.values);
      st.savedLabels = cloneObj(slotObj.labels);
      st.buffers.A = { values: cloneArray(slotObj.values), labels: cloneObj(slotObj.labels) };
      st.buffers.B = { values: cloneArray(slotObj.values), labels: cloneObj(slotObj.labels) };
      st.activeAB = 'A';
      st.dirty = false;
      st.syncStatus = 'Pulled ' + slotObj.bank_id + ':' + pad3(slotObj.slot);
      syncTypedArraysFromState();
      persistAll();
      setToast('Pulled "' + slotObj.name + '" from ' + slotObj.bank_label + ' ' + pad3(slotObj.slot));
      emit();
      return { ok: true, source: 'demo', patch: cloneObj(pulledPatch), backup_id: backup.backup_id, bytes_received: backup.bytes };
    };

    store.previewHwWrite = function (opts) {
      var o = opts || {};
      var st = currentState();
      var def = currentSynth();
      var storage = getActiveStorage();
      var warnings = [];
      if (storage.tier === 'none') return { ok: false, dry_run: true, blocked: true, code: 'STORAGE_UNSUPPORTED', reason: 'This synth profile has no hardware patch storage map.', warnings: warnings };
      var bankId = o.bank_id || (storage.banks.length ? storage.banks[0].id : '');
      var slotNum = Number(o.slot);
      var bank = findBank(storage, bankId);
      if (!bank || isNaN(slotNum) || slotNum < bank.slot_start || slotNum > bank.slot_end) {
        return { ok: false, dry_run: true, blocked: true, code: 'SLOT_READ_ONLY', reason: 'Invalid bank or slot number.', bank_id: bankId, slot: slotNum, warnings: warnings };
      }
      var reserved = isSlotReservedInBank(bank, slotNum);
      if (!bank.writable || reserved) {
        return {
          ok: false, dry_run: true, blocked: true, code: 'SLOT_READ_ONLY',
          reason: reserved ? ('Slot ' + pad3(slotNum) + ' in ' + bank.label + ' is reserved for Tier 2B recall.') : (bank.label + ' is read-only (' + bank.medium.toUpperCase() + ').'),
          bank_id: bank.id, bank_label: bank.label, slot: slotNum, warnings: warnings
        };
      }
      var isLive = isInstrumentOnHub(store.instId);
      ensureHwMemoryBanksForStorage(st, def, storage, isLive);
      var sourceSlots = isLive ? (st.hwMemory.hubSlotsByBank[bank.id] || []) : (st.hwMemory.slotsByBank[bank.id] || []);
      var slotObj = null;
      for (var i = 0; i < sourceSlots.length; i++) {
        if (sourceSlots[i].slot === slotNum) { slotObj = sourceSlots[i]; break; }
      }
      var buf = st.buffers[st.activeAB];
      var srcPatch = o.preset_id ? getPatchById(st, o.preset_id) : getPatchById(st, st.patchId);
      var desiredName = String(o.name || (srcPatch ? srcPatch.name : 'Untitled')).trim() || 'Untitled';
      var hwName = desiredName;
      if (desiredName.length > storage.name_max_len) {
        hwName = desiredName.slice(0, storage.name_max_len);
        warnings.push('Name will be truncated to ' + storage.name_max_len + ' chars ("' + hwName + '").');
      }
      if (storage.requires_memory_protect_off) warnings.push('Turn Memory Protect OFF on the synth before writing.');
      if (storage.tier === 'bank_container') warnings.push('Bank-container synth: full bank will be read, spliced, backed up, and written back.');
      var blocked = !st.settings.experimental_hw_write;

      if (!blocked && isLive && transport && typeof transport.writeHwSlot === 'function' && typeof transport.savePatch === 'function') {
        var targetId = effectiveHubInstId();
        var presetId = srcPatch ? srcPatch.id : (def.id + '-live-edit');
        var syncPatchReq = transport.savePatch(targetId, {
          preset_id: presetId,
          name: desiredName,
          category: (srcPatch && srcPatch.tags && srcPatch.tags[0]) || '',
          source_bank: (srcPatch && srcPatch.bank) || 'User',
          tags: (srcPatch && Array.isArray(srcPatch.tags)) ? cloneArray(srcPatch.tags) : [],
          params: valuesToParamsMap(buf ? buf.values : [], def, st),
          custom_labels: buf ? cloneObj(buf.labels) : {},
          as_copy: false
        });
        if (syncPatchReq && typeof syncPatchReq.then === 'function') {
          return syncPatchReq.then(function () {
            return transport.writeHwSlot(targetId, {
              preset_id: presetId,
              bank_id: bank.id,
              slot: slotNum,
              dry_run: true,
              allow_hw_write: true,
              name: desiredName
            });
          }).then(function (preview) {
            if (!preview || preview.error) {
              return {
                ok: false,
                dry_run: true,
                blocked: true,
                code: (preview && preview.code) || 'PREVIEW_FAILED',
                reason: (preview && preview.message) || 'Hardware write preview failed.',
                bank_id: bank.id,
                bank_label: bank.label,
                slot: slotNum,
                warnings: warnings
              };
            }
            preview.ok = !preview.blocked;
            preview.bank_label = preview.bank_label || bank.label;
            return preview;
          });
        }
      }

      var changedParams = 0;
      var baseVals = slotObj ? slotObj.values : [];
      var nextVals = buf ? buf.values : (srcPatch ? srcPatch.values : []);
      var paramCmpLen = Math.max(baseVals.length, nextVals.length);
      for (var p = 0; p < paramCmpLen; p++) { if (baseVals[p] !== nextVals[p]) changedParams += 1; }
      return {
        ok: true, dry_run: true, blocked: blocked,
        code: blocked ? 'HARDWARE_WRITE_DISABLED' : '',
        reason: blocked ? 'Enable Experimental Hardware Writes in Synths & MIDI settings to write.' : '',
        bank_id: bank.id, bank_label: bank.label, slot: slotNum,
        current_hw_name: slotObj ? slotObj.name : '', next_hw_name: hwName,
        changed_params: changedParams, bytes_to_send: storage.tier === 'bank_container' ? 4096 : 1620,
        backup_will_be_created: true, preserve_unknown_bytes: storage.preserve_unknown_bytes, warnings: warnings
      };
    };

    store.writeHwSlot = function (opts) {
      var o = opts || {};
      if (o.dry_run) return store.previewHwWrite(o);
      var st = currentState();
      var def = currentSynth();
      var storage = getActiveStorage();
      if (storage.tier === 'none') return { ok: false, code: 'STORAGE_UNSUPPORTED', error: 'This synth profile has no hardware patch storage map.' };
      var bankId = o.bank_id || (storage.banks.length ? storage.banks[0].id : '');
      var slotNum = Number(o.slot);
      var bank = findBank(storage, bankId);
      if (!bank || !isSlotWritableInBank(bank, slotNum)) {
        var msg = (bank && isSlotReservedInBank(bank, slotNum))
          ? ('Slot ' + pad3(slotNum) + ' in ' + bank.label + ' is reserved for Tier 2B recall.')
          : 'Target bank/slot is read-only or out of range.';
        setToast(msg);
        return { ok: false, code: 'SLOT_READ_ONLY', error: msg };
      }
      if (!st.settings.experimental_hw_write) {
        var gateMsg = 'Experimental Hardware Writes are disabled. Enable in Synths & MIDI settings first.';
        setToast(gateMsg);
        return { ok: false, code: 'HARDWARE_WRITE_DISABLED', error: gateMsg };
      }

      var buf = st.buffers[st.activeAB];
      var srcPatch = o.preset_id ? getPatchById(st, o.preset_id) : getPatchById(st, st.patchId);
      var desiredName = String(o.name || (srcPatch ? srcPatch.name : 'Untitled')).trim() || 'Untitled';
      var hwName = desiredName.slice(0, storage.name_max_len);

      if (isInstrumentOnHub(store.instId) && transport && typeof transport.writeHwSlot === 'function' && typeof transport.savePatch === 'function') {
        var targetId = effectiveHubInstId();
        var reqSynthId = store.instId;
        var presetId = srcPatch ? srcPatch.id : (def.id + '-live-edit');
        var snapVals = cloneArray(buf.values);
        var snapLabels = cloneObj(buf.labels);
        var syncReq = transport.savePatch(targetId, {
          preset_id: presetId,
          name: desiredName,
          category: (srcPatch && srcPatch.tags && srcPatch.tags[0]) || '',
          source_bank: (srcPatch && srcPatch.bank) || 'User',
          tags: (srcPatch && Array.isArray(srcPatch.tags)) ? cloneArray(srcPatch.tags) : [],
          params: valuesToParamsMap(snapVals, def, st),
          custom_labels: cloneObj(snapLabels),
          as_copy: false
        });
        if (syncReq && typeof syncReq.then === 'function') {
          return syncReq.then(function () {
            return transport.writeHwSlot(targetId, {
              preset_id: presetId,
              bank_id: bank.id,
              slot: slotNum,
              dry_run: false,
              allow_hw_write: true,
              name: desiredName
            });
          }).then(function (resp) {
            var sst = synthStates[reqSynthId];
            var sdef = SM.SYNTHS[reqSynthId];
            if (!resp || resp.error || resp.ok === false || resp.written === false) {
              var errMsg = (resp && resp.message) ? resp.message : 'Hardware slot write failed';
              setToast('Write failed: ' + errMsg, { kind: 'warn' });
              emit();
              return { ok: false, code: (resp && resp.code) || 'WRITE_FAILED', error: errMsg };
            }
            var realBkId = resp.backup_id || '';
            var finalHwName = resp.hw_name || hwName;
            var sStorage = (sst && sst.hubStorage) || cloneStorageSummary(sdef && sdef.storage);
            ensureHwMemoryBanksForStorage(sst, sdef, sStorage, true);
            var hList = sst.hwMemory.hubSlotsByBank[bank.id] || [];
            var prevName = finalHwName;
            for (var hi = 0; hi < hList.length; hi++) {
              if (hList[hi].slot === slotNum) {
                prevName = hList[hi].name || finalHwName;
                hList[hi].name = finalHwName;
                hList[hi].values = cloneArray(snapVals);
                hList[hi].labels = cloneObj(snapLabels);
                hList[hi].scanned = true;
                break;
              }
            }
            if (realBkId) {
              sst.hwBackups.unshift({
                backup_id: realBkId,
                inst_id: targetId,
                bank_id: bank.id,
                bank_label: bank.label,
                slot: slotNum,
                hw_name: prevName,
                values: cloneArray(snapVals),
                labels: cloneObj(snapLabels),
                bytes: typeof resp.bytes_sent === 'number' ? resp.bytes_sent : 1620,
                created_at: new Date().toISOString()
              });
              if (sst.hwBackups.length > 20) sst.hwBackups.pop();
            }
            var hwLinkLive = { bank_id: bank.id, bank_label: bank.label, slot: slotNum, hw_name: finalHwName, backup_id: realBkId, synced_at: new Date().toISOString() };
            if (srcPatch) {
              srcPatch.hwLink = hwLinkLive;
              srcPatch.hwSyncState = 'synced';
              srcPatch.values = cloneArray(snapVals);
              srcPatch.labels = cloneObj(snapLabels);
            }
            sst.savedValues = cloneArray(snapVals);
            sst.savedLabels = cloneObj(snapLabels);
            sst.dirty = false;
            sst.syncStatus = 'Written · ' + bank.id + ':' + pad3(slotNum);
            persistAll();
            setToast('Wrote "' + finalHwName + '" to ' + bank.label + ' ' + pad3(slotNum) + (realBkId ? ' (backup saved)' : ''));
            emit();
            return {
              ok: true,
              source: 'hub',
              written: true,
              backup_id: realBkId,
              hw_name: finalHwName,
              bank_id: bank.id,
              slot: slotNum,
              bytes_sent: resp.bytes_sent || 0,
              elapsed_ms: resp.elapsed_ms || 0,
              verified: resp.verified !== false,
              warnings: Array.isArray(resp.warnings) ? resp.warnings : []
            };
          });
        }
      }

      ensureHwMemoryBanksForStorage(st, def, storage, false);
      var list = st.hwMemory.slotsByBank[bank.id] || [];
      var slotObj = null;
      for (var i = 0; i < list.length; i++) {
        if (list[i].slot === slotNum) { slotObj = list[i]; break; }
      }
      if (!slotObj) return { ok: false, code: 'SLOT_NOT_FOUND', error: 'Slot not found.' };
      var warnings = [];
      if (storage.requires_memory_protect_off) warnings.push('Ensure Memory Protect is OFF on hardware.');
      var backup = createBackupRecord(st, def, slotObj);
      if (desiredName.length > storage.name_max_len) warnings.push('Name truncated to ' + storage.name_max_len + ' chars.');
      slotObj.name = hwName;
      slotObj.values = cloneArray(buf.values);
      slotObj.labels = cloneObj(buf.labels);
      slotObj.scanned = true;
      var hwLink = { bank_id: bank.id, bank_label: bank.label, slot: slotNum, hw_name: hwName, backup_id: backup.backup_id, synced_at: new Date().toISOString() };
      if (srcPatch) {
        srcPatch.hwLink = hwLink;
        srcPatch.hwSyncState = 'synced';
        srcPatch.values = cloneArray(buf.values);
        srcPatch.labels = cloneObj(buf.labels);
      }
      st.savedValues = cloneArray(buf.values);
      st.savedLabels = cloneObj(buf.labels);
      st.dirty = false;
      st.syncStatus = 'Written · ' + bank.id + ':' + pad3(slotNum);
      persistAll();
      setToast('Wrote "' + hwName + '" to ' + bank.label + ' ' + pad3(slotNum) + ' (backup saved)');
      emit();
      return {
        ok: true, source: 'demo', written: true, backup_id: backup.backup_id, hw_name: hwName, bank_id: bank.id, slot: slotNum,
        bytes_sent: storage.tier === 'bank_container' ? 4096 : 1620,
        elapsed_ms: storage.tier === 'bank_container' ? 1450 : 620, verified: true, warnings: warnings
      };
    };

    store.restoreHwBackup = function (backupId) {
      var st = currentState();
      var storage = getActiveStorage();
      if (!st.settings.experimental_hw_write) {
        return { ok: false, code: 'HARDWARE_WRITE_DISABLED', error: 'Experimental Hardware Writes are disabled. Enable in Synths & MIDI settings first.' };
      }
      var target = null;
      if (backupId) {
        for (var i = 0; i < st.hwBackups.length; i++) {
          if (st.hwBackups[i].backup_id === backupId) { target = st.hwBackups[i]; break; }
        }
      } else if (st.hwBackups.length > 0) {
        target = st.hwBackups[0];
      }
      if (!target && !backupId) return { ok: false, code: 'BACKUP_NOT_FOUND', error: 'No hardware backup found to restore.' };
      if (target) {
        var bank = findBank(storage, target.bank_id);
        if (!bank || !isSlotWritableInBank(bank, target.slot)) {
          return { ok: false, code: 'SLOT_READ_ONLY', error: 'Backup target slot is read-only or reserved.' };
        }
      }

      if (isInstrumentOnHub(store.instId) && transport && typeof transport.restoreHwBackup === 'function') {
        var targetId = effectiveHubInstId();
        var reqSynthId = store.instId;
        var resolvedBackupId = target ? target.backup_id : String(backupId);
        var req = transport.restoreHwBackup(targetId, {
          backup_id: resolvedBackupId,
          allow_hw_write: true
        });
        if (req && typeof req.then === 'function') {
          return req.then(function (resp) {
            var sst = synthStates[reqSynthId];
            if (!resp || resp.error || resp.ok === false || resp.restored === false) {
              var errMsg = (resp && resp.message) ? resp.message : 'Hardware backup restore failed';
              setToast('Restore failed: ' + errMsg, { kind: 'warn' });
              emit();
              return { ok: false, code: (resp && resp.code) || 'RESTORE_FAILED', error: errMsg };
            }
            var rBankId = resp.bank_id || (target ? target.bank_id : '');
            var rSlot = typeof resp.slot === 'number' ? resp.slot : (target ? target.slot : 0);
            var rName = resp.hw_name || (target ? target.hw_name : '');
            if (sst && sst.hwMemory && sst.hwMemory.hubSlotsByBank && sst.hwMemory.hubSlotsByBank[rBankId]) {
              var hList = sst.hwMemory.hubSlotsByBank[rBankId];
              for (var hj = 0; hj < hList.length; hj++) {
                if (hList[hj].slot === rSlot) {
                  if (rName) hList[hj].name = rName;
                  if (target && target.values) hList[hj].values = cloneArray(target.values);
                  break;
                }
              }
            }
            persistAll();
            setToast('Restored "' + (rName || resolvedBackupId) + '" to ' + ((target && target.bank_label) || rBankId) + ' ' + pad3(rSlot));
            emit();
            return {
              ok: true,
              source: 'hub',
              restored: true,
              backup_id: resolvedBackupId,
              bank_id: rBankId,
              slot: rSlot,
              hw_name: rName,
              bytes_sent: resp.bytes_sent || (target ? target.bytes : 0)
            };
          });
        }
      }

      if (!target) return { ok: false, code: 'BACKUP_NOT_FOUND', error: 'No hardware backup found to restore.' };
      var list = st.hwMemory.slotsByBank[target.bank_id] || [];
      for (var j = 0; j < list.length; j++) {
        if (list[j].slot === target.slot) {
          list[j].name = target.hw_name;
          list[j].values = cloneArray(target.values);
          list[j].labels = cloneObj(target.labels);
          break;
        }
      }
      persistAll();
      setToast('Restored "' + target.hw_name + '" to ' + target.bank_label + ' ' + pad3(target.slot));
      emit();
      return { ok: true, source: 'demo', restored: true, backup_id: target.backup_id, bank_id: target.bank_id, slot: target.slot, hw_name: target.hw_name, bytes_sent: target.bytes };
    };

    store.getLastHwBackup = function (bankId, slot) {
      var st = currentState();
      if (!st.hwBackups || !st.hwBackups.length) return null;
      for (var i = 0; i < st.hwBackups.length; i++) {
        var b = st.hwBackups[i];
        if (bankId && b.bank_id !== bankId) continue;
        if (slot !== undefined && slot !== null && b.slot !== Number(slot)) continue;
        return cloneObj(b);
      }
      return null;
    };

    store.getHwBackups = function () {
      var st = currentState();
      var out = [];
      for (var i = 0; i < st.hwBackups.length; i++) out.push(cloneObj(st.hwBackups[i]));
      return out;
    };

    store.getDiagnostics = function () {
      var ts = transport ? transport.getStatus() : {
        mode: 'demo', wsUrl: DEFAULT_WS_URL, wsStatus: 'offline',
        q2BytesPerSec: 0, txCount: 0, rxCount: 0, echoWindowMs: 200,
        hasToken: false, hubId: '', clientId: '', reconnectAttempt: 0, lastError: ''
      };
      return {
        mode: ts.mode === 'hub' && ts.wsStatus === 'connected' ? 'Live Hub' : 'Demo',
        wsUrl: ts.wsUrl || DEFAULT_WS_URL,
        wsStatus: ts.wsStatus,
        q2BytesPerSec: ts.q2BytesPerSec,
        txCount: ts.txCount,
        rxCount: ts.rxCount,
        echoWindowMs: ts.echoWindowMs,
        hasToken: Boolean(ts.hasToken),
        hubId: ts.hubId,
        clientId: ts.clientId,
        uiBundleHash: uiBundleHash,
        bundleUpdateAvailable: bundleUpdateAvailable,
        schemaHash: schemaHash,
        rev: rev,
        confirmed: store.confirmed,
        transportPlaying: transportPlaying,
        softThru: softThru,
        followMode: Boolean(followHwTouch),
        reconnectAttempt: ts.reconnectAttempt,
        lastError: ts.lastError,
        instruments: cloneArray(hubInstruments),
        activePresets: cloneObj(activePresets),
        dawOwnership: cloneObj(store.dawOwnership),
        recallProgress: recallProgress ? cloneObj(recallProgress) : null,
        deviceRole: store.getDeviceRole(),
        midiPorts: store.getMidiPorts(),
        pairingInfo: store.getPairingInfo()
      };
    };

    store.getToast = function () {
      return toast;
    };

    store.clearToast = function () {
      if (toastTimer && typeof clearTimeout === 'function') {
        clearTimeout(toastTimer);
        toastTimer = null;
      }
      toast = null;
      emit();
    };

    store.subscribe = function (fn) {
      if (typeof fn !== 'function') return function () {};
      listeners.push(fn);
      return function () {
        var idx = listeners.indexOf(fn);
        if (idx !== -1) listeners.splice(idx, 1);
      };
    };

    store.bindSchemaParameters = bindSchemaParameters;

    function resolvePatchProgramInfo(st, patchId) {
      var patches = (st && Array.isArray(st.patches)) ? st.patches : [];
      var patch = null;
      var patchIdx = 0;
      for (var i = 0; i < patches.length; i++) {
        if (patches[i] && patches[i].id === patchId) {
          patch = patches[i];
          patchIdx = i;
          break;
        }
      }
      var prog = patchIdx % 128;
      if (patch) {
        if (typeof patch.program === 'number' && !isNaN(patch.program)) {
          prog = clamp(patch.program, 0, 127);
        } else if (patch.hwLink && typeof patch.hwLink.slot === 'number' && !isNaN(patch.hwLink.slot)) {
          prog = clamp(patch.hwLink.slot, 0, 127);
        } else if (typeof patch.bank === 'string') {
          var m = /(\d{1,3})\s*$/.exec(patch.bank);
          if (m && m[1]) {
            prog = clamp(parseInt(m[1], 10), 0, 127);
          }
        }
      }
      var info = { program: prog };
      if (patch && typeof patch.bank_msb === 'number') info.bank_msb = clamp(patch.bank_msb, 0, 127);
      if (patch && typeof patch.bank_lsb === 'number') info.bank_lsb = clamp(patch.bank_lsb, 0, 127);
      return info;
    }

    function emitMixerUpdate(partNum, fields, opts) {
      var o = opts || {};
      var f = fields || {};
      var payload = { part: partNum };
      var fieldKey = 'mix';
      if (f.volume !== undefined) { payload.volume = clamp(f.volume, 0, 127); fieldKey = 'vol'; }
      if (f.pan !== undefined) { payload.pan = clamp(f.pan, 0, 127); fieldKey = 'pan'; }
      if (f.mute !== undefined) { payload.mute = Boolean(f.mute); fieldKey = 'mute'; }
      if (f.bank_msb !== undefined) { payload.bank_msb = clamp(f.bank_msb, 0, 127); }
      if (f.bank_lsb !== undefined) { payload.bank_lsb = clamp(f.bank_lsb, 0, 127); }
      if (f.program !== undefined) { payload.program = clamp(f.program, 0, 127); fieldKey = 'prog'; }

      var targetInst = effectiveHubInstId();
      var hubLive = isHubConnected() && Boolean(transport && typeof transport.sendMixerUpdate === 'function');
      lastMixerEmit = {
        inst_id: targetInst,
        part: partNum,
        port: partNum > 16 ? 'B' : 'A',
        payload: cloneObj(payload),
        hub_sync: hubLive
      };

      if (!hubLive) return null;

      var tKey = targetInst + ':' + partNum + ':' + fieldKey;
      var now = Date.now();
      var last = mixerThrottleLastSent[tKey] || 0;
      if (o.immediate || (now - last >= MIXER_THROTTLE_MS) || typeof setTimeout !== 'function') {
        if (mixerThrottleTimers[tKey] && typeof clearTimeout === 'function') {
          clearTimeout(mixerThrottleTimers[tKey]);
          delete mixerThrottleTimers[tKey];
          delete mixerThrottlePending[tKey];
        }
        mixerThrottleLastSent[tKey] = now;
        return transport.sendMixerUpdate(targetInst, payload);
      }

      mixerThrottlePending[tKey] = { instId: targetInst, payload: payload };
      if (!mixerThrottleTimers[tKey]) {
        var wait = Math.max(4, MIXER_THROTTLE_MS - (now - last));
        mixerThrottleTimers[tKey] = setTimeout(function () {
          delete mixerThrottleTimers[tKey];
          var pend = mixerThrottlePending[tKey];
          delete mixerThrottlePending[tKey];
          if (pend && isHubConnected() && transport && typeof transport.sendMixerUpdate === 'function') {
            mixerThrottleLastSent[tKey] = Date.now();
            transport.sendMixerUpdate(pend.instId, pend.payload);
          }
        }, wait);
      }
      return null;
    }

    function cancelPendingMixerVolume(partNum) {
      var tKey = effectiveHubInstId() + ':' + partNum + ':vol';
      if (mixerThrottleTimers[tKey] && typeof clearTimeout === 'function') {
        clearTimeout(mixerThrottleTimers[tKey]);
      }
      delete mixerThrottleTimers[tKey];
      delete mixerThrottlePending[tKey];
    }

    /* Sends one message per part whose silenced state differs from `before`.
       Un-silencing always carries the part's volume, so the wire level never
       depends on what the Hub happened to cache. */
    function emitSilenceChanges(st, before, partCount) {
      for (var i = 0; i < partCount; i++) {
        var nowSilenced = mixerIsSilenced(st, i);
        if (nowSilenced === Boolean(before[i])) { continue; }
        if (nowSilenced) {
          cancelPendingMixerVolume(i + 1);
          emitMixerUpdate(i + 1, { mute: true }, { immediate: true });
        } else {
          emitMixerUpdate(i + 1, { mute: false, volume: st.mixerVolumes[i] }, { immediate: true });
        }
      }
    }

    store.getLastMixerEmit = function () {
      return lastMixerEmit ? deepCloneJson(lastMixerEmit) : null;
    };

    store.getChannelVolume = function (ch) {
      var st = currentState();
      var maxCh = getMaxPartForState(st, currentSynth());
      ensureMixerCapacity(st, maxCh);
      var idx = clamp(ch, 1, maxCh) - 1;
      return st.mixerVolumes[idx];
    };

    store.setChannelVolume = function (ch, val, opts) {
      var st = currentState();
      var maxCh = getMaxPartForState(st, currentSynth());
      ensureMixerCapacity(st, maxCh);
      var partNum = clamp(ch, 1, maxCh);
      var idx = partNum - 1;
      var next = clamp(val, 0, 127);
      var changed = st.mixerVolumes[idx] !== next;
      if (changed) {
        st.mixerVolumes[idx] = next;
        persistAll();
      }
      if ((changed || (opts && opts.immediate)) && !mixerIsSilenced(st, idx)) {
        emitMixerUpdate(partNum, { volume: next }, opts);
      }
      if (changed) {
        emit();
      }
      return next;
    };

    store.getChannelPan = function (ch) {
      var st = currentState();
      var maxCh = getMaxPartForState(st, currentSynth());
      ensureMixerCapacity(st, maxCh);
      var idx = clamp(ch, 1, maxCh) - 1;
      return st.mixerPans[idx];
    };

    store.setChannelPan = function (ch, pan, opts) {
      var st = currentState();
      var maxCh = getMaxPartForState(st, currentSynth());
      ensureMixerCapacity(st, maxCh);
      var partNum = clamp(ch, 1, maxCh);
      var idx = partNum - 1;
      var next = clamp(pan, 0, 127);
      var changed = st.mixerPans[idx] !== next;
      if (changed) {
        st.mixerPans[idx] = next;
        persistAll();
      }
      if (changed || (opts && opts.immediate)) {
        emitMixerUpdate(partNum, { pan: next }, opts);
      }
      if (changed) {
        emit();
      }
      return next;
    };

    store.isChannelMuted = function (ch) {
      var st = currentState();
      var maxCh = getMaxPartForState(st, currentSynth());
      ensureMixerCapacity(st, maxCh);
      var idx = clamp(ch, 1, maxCh) - 1;
      return Boolean(st.mixerMutes[idx]);
    };

    store.setChannelMuted = function (ch, muted) {
      var st = currentState();
      var maxCh = getMaxPartForState(st, currentSynth());
      ensureMixerCapacity(st, maxCh);
      var partNum = clamp(ch, 1, maxCh);
      var idx = partNum - 1;
      var next = Boolean(muted);
      if (Boolean(st.mixerMutes[idx]) !== next) {
        var before = mixerSilencedSnapshot(st, maxCh);
        st.mixerMutes[idx] = next;
        persistAll();
        emitSilenceChanges(st, before, maxCh);
        emit();
      }
      return next;
    };

    store.isChannelSoloed = function (ch) {
      var st = currentState();
      var maxCh = getMaxPartForState(st, currentSynth());
      ensureMixerCapacity(st, maxCh);
      var idx = clamp(ch, 1, maxCh) - 1;
      return Boolean(st.mixerSolos[idx]);
    };

    store.setChannelSoloed = function (ch, soloed) {
      var st = currentState();
      var maxCh = getMaxPartForState(st, currentSynth());
      ensureMixerCapacity(st, maxCh);
      var idx = clamp(ch, 1, maxCh) - 1;
      var next = Boolean(soloed);
      if (Boolean(st.mixerSolos[idx]) !== next) {
        var before = mixerSilencedSnapshot(st, maxCh);
        st.mixerSolos[idx] = next;
        emitSilenceChanges(st, before, maxCh);
        emit();
      }
      return next;
    };

    store.hasSoloedChannels = function () {
      var st = currentState();
      ensureMixerCapacity(st, getMaxPartForState(st, currentSynth()));
      return mixerHasSolo(st);
    };

    store.isChannelSilenced = function (ch) {
      var st = currentState();
      var maxCh = getMaxPartForState(st, currentSynth());
      ensureMixerCapacity(st, maxCh);
      return mixerIsSilenced(st, clamp(ch, 1, maxCh) - 1);
    };

    store.getChannelPatchName = function (ch) {
      var st = currentState();
      var maxCh = getMaxPartForState(st, currentSynth());
      var partNum = clamp(ch, 1, maxCh);
      var ap = activePresets[String(partNum)];
      if (hasHydratedFromHub && ap && ap.name) {
        return String(ap.name);
      }
      var assignedId = st.mixerPatches && st.mixerPatches[String(partNum)];
      if (assignedId) {
        var assigned = findPatchById(st, assignedId);
        if (assigned && assigned.name) return String(assigned.name);
      }
      if (st.patches && st.patches.length > 0) {
        var fallbackPatch = st.patches[(partNum - 1) % st.patches.length];
        if (fallbackPatch && fallbackPatch.name) return String(fallbackPatch.name);
      }
      return 'Init';
    };

    store.setChannelPatch = function (ch, patchId) {
      var st = currentState();
      var maxCh = getMaxPartForState(st, currentSynth());
      var partNum = clamp(ch, 1, maxCh);
      if (!st.mixerPatches || typeof st.mixerPatches !== 'object') {
        st.mixerPatches = {};
      }
      st.mixerPatches[String(partNum)] = String(patchId || '');
      var progInfo = resolvePatchProgramInfo(st, patchId);
      emitMixerUpdate(partNum, progInfo, { immediate: true });
      if (partNum === st.activePart && findPatchById(st, patchId)) {
        store.selectPatch(patchId);
        return true;
      }
      persistAll();
      emit();
      return true;
    };

    store.encodeFrame0x53 = encode0x53;
    store.decodeFrame0x53 = decode0x53;

    return store;
  };
})();
