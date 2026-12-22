/* SynthMod StageHost & Reactive UI Store (U1 Demo + U2 Live Hub :48100)
 * Strict ES2017, zero modules, zero Node, Safari 12-safe.
 * Delegates ALL WebSocket, Bearer HTTP, 0x53 framing, #token= pairing, reconnect
 * backoff, 200 ms echo suppression, and 30-60 Hz throttling to SM.Transport.
 * Translates UI slots (0..15) <-> Hub wire indices (e.g. 18..33 on XL-7) at the boundary.
 */
(function () {
  'use strict';

  var SM = (window.SynthMod = window.SynthMod || {});
  var STORAGE_KEY = 'synthmod.ui.v1';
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

  function cloneObj(src) {
    var out = {};
    if (!src) return out;
    var keys = Object.keys(src);
    for (var i = 0; i < keys.length; i++) {
      out[keys[i]] = src[keys[i]];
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

  function isProtectedFromMutate(ctrl) {
    var key = (ctrl.key || '').toLowerCase();
    var lbl = (ctrl.defaultLabel || '').toLowerCase();
    if (key.indexOf('attack') !== -1 || key.indexOf('release') !== -1 || key.indexOf('level') !== -1) {
      return true;
    }
    if (lbl.indexOf('attack') !== -1 || lbl.indexOf('release') !== -1 || lbl.indexOf('level') !== -1) {
      return true;
    }
    if (key === 'amp_rel' || key === 'vca_attack' || key === 'vca_release') {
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
    return 0;
  }

  function mapHubInstToLocalSynth(hubInstId, profileId) {
    var s = String(hubInstId || '').toLowerCase();
    var p = String(profileId || '').toLowerCase();
    if (SM.SYNTHS && SM.SYNTHS[s]) return s;
    if (s.indexOf('xl7') !== -1 || p.indexOf('xl7') !== -1) return 'xl7';
    if (s.indexOf('p2000') !== -1 || s.indexOf('p2k') !== -1 || p.indexOf('proteus') !== -1) return 'p2000';
    if (s.indexOf('m1000') !== -1 || p.indexOf('matrix') !== -1) return 'm1000';
    if (s.indexOf('jv1080') !== -1 || s.indexOf('jv-1080') !== -1 || p.indexOf('jv1080') !== -1) return 'jv1080';
    if (s.indexOf('blofeld') !== -1 || p.indexOf('blofeld') !== -1) return 'blofeld';
    if (s.indexOf('rev2') !== -1 || p.indexOf('rev2') !== -1) return 'rev2';
    if (s.indexOf('tx81z') !== -1 || p.indexOf('tx81z') !== -1) return 'tx81z';
    return '';
  }

  var DEFAULT_MIXER_VOLUMES = [110, 96, 88, 102, 74, 80, 92, 68, 84, 76, 90, 62, 78, 86, 70, 94];

  /* ---- Schema-driven UI slot (0..15) <-> Hub wire index/paramId maps ---- */
  function buildDefaultWireMaps(def) {
    var uiSlotToWireIndex = new Array(16);
    var wireIndexToUiSlot = {};
    var uiSlotToParamId = new Array(16);
    var paramIdToUiSlot = {};
    var controls = (def && def.controls) || [];
    for (var i = 0; i < 16; i++) {
      var ctrl = controls[i];
      var key = (ctrl && ctrl.key) ? String(ctrl.key) : String(i);
      var wIdx = (ctrl && typeof ctrl.wireIndex === 'number') ? ctrl.wireIndex : i;
      var wId = (ctrl && ctrl.wireParamId) ? String(ctrl.wireParamId) : key;
      uiSlotToWireIndex[i] = wIdx;
      wireIndexToUiSlot[wIdx] = i;
      uiSlotToParamId[i] = wId;
      paramIdToUiSlot[wId] = i;
      if (paramIdToUiSlot[key] === undefined) {
        paramIdToUiSlot[key] = i;
      }
    }
    return {
      schemaBound: false,
      uiSlotToWireIndex: uiSlotToWireIndex,
      wireIndexToUiSlot: wireIndexToUiSlot,
      uiSlotToParamId: uiSlotToParamId,
      paramIdToUiSlot: paramIdToUiSlot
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
    var vals = [];
    for (var i = 0; i < 16; i++) {
      var base = basePatch && basePatch.values[i] != null ? basePatch.values[i] : 64;
      var jitter = ((seedIndex * 13 + i * 7) % 19) - 9;
      vals.push(clamp(base + jitter, 0, 127));
    }
    return vals;
  }

  function createDemoHwMemory(def) {
    var storage = cloneStorageSummary(def && def.storage);
    var slotsByBank = {};
    for (var bIdx = 0; bIdx < storage.banks.length; bIdx++) {
      var bank = storage.banks[bIdx];
      var list = [];
      for (var slot = bank.slot_start; slot <= bank.slot_end; slot++) {
        var reserved = isSlotReservedInBank(bank, slot);
        var writable = Boolean(bank.writable && !reserved);
        var seedIdx = bIdx * 17 + slot;
        var patchSeed = (bIdx === 0 && def.patches && slot < def.patches.length) ? def.patches[slot] : null;
        var rawName;
        var vals;
        var cat;
        if (reserved) {
          rawName = 'Scratch #' + pad3(slot);
          vals = buildDemoValues(seedIdx, def);
          cat = 'Reserved';
        } else if (patchSeed) {
          rawName = patchSeed.name;
          vals = cloneArray(patchSeed.values);
          cat = (patchSeed.tags && patchSeed.tags[0]) || 'User';
        } else {
          rawName = DEMO_SLOT_NAMES[seedIdx % DEMO_SLOT_NAMES.length] + ' ' + pad2Or3(slot);
          vals = buildDemoValues(seedIdx, def);
          cat = DEMO_CATEGORIES[seedIdx % DEMO_CATEGORIES.length];
        }
        if (rawName.length > storage.name_max_len) {
          rawName = rawName.slice(0, storage.name_max_len);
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
          scanned: slot < 16 || reserved
        });
      }
      slotsByBank[bank.id] = list;
    }
    return {
      slotsByBank: slotsByBank,
      lastScan: null
    };
  }

  function normalizeThemeId(raw) {
    var id = String(raw || '').toLowerCase();
    if (id === 'hardware' || id === 'metal' || id === 'vector') return id;
    if (id === 'braun') return 'metal';
    if (id === 'fluid' || id === 'swiss' || id === 'console') return 'hardware';
    return 'hardware';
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

  function paramsMapToValues(paramsObj, def, fallback) {
    var out = fallback ? cloneArray(fallback) : [];
    while (out.length < 16) out.push(64);
    if (!paramsObj || typeof paramsObj !== 'object') return out;
    for (var i = 0; i < def.controls.length && i < 16; i++) {
      var ctrl = def.controls[i];
      if (paramsObj[ctrl.key] != null) {
        out[i] = clamp(paramsObj[ctrl.key], 0, 127);
      } else if (ctrl.wireParamId && paramsObj[ctrl.wireParamId] != null) {
        out[i] = clamp(paramsObj[ctrl.wireParamId], 0, 127);
      } else if (paramsObj[String(i)] != null) {
        out[i] = clamp(paramsObj[String(i)], 0, 127);
      }
    }
    return out;
  }

  function valuesToParamsMap(values, def) {
    var map = {};
    for (var i = 0; i < def.controls.length && i < 16; i++) {
      var ctrl = def.controls[i];
      map[ctrl.key] = values[i] != null ? values[i] : 0;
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

    /* Build per-synth mutable state + seeded slot<->wire maps */
    var synthStates = {};
    for (var sIdx = 0; sIdx < synthIds.length; sIdx++) {
      var sid = synthIds[sIdx];
      var def = SM.SYNTHS[sid];
      var savedCustomPatches = (persisted.customPatches && persisted.customPatches[sid]) || [];
      var allPatches = cloneArray(def.patches);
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
      var initValues = cloneArray(firstPatch.values);
      var initBindings = cloneObj((persisted.bindings && persisted.bindings[sid]) || {});
      var savedSettings = (persisted.settings && persisted.settings[sid]) || {};
      var mergedSettings = defaultSynthSettings(sid, def, themeId, layoutId, complexity);
      var skKeys = Object.keys(savedSettings);
      for (var sk = 0; sk < skKeys.length; sk++) {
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

      synthStates[sid] = {
        patches: allPatches,
        customPatches: cloneArray(savedCustomPatches),
        patchId: firstPatch.id,
        savedValues: cloneArray(firstPatch.values),
        savedLabels: cloneObj(initLabels),
        activeAB: 'A',
        buffers: {
          A: { values: cloneArray(initValues), labels: cloneObj(initLabels) },
          B: { values: cloneArray(initValues), labels: cloneObj(initLabels) }
        },
        dirty: false,
        undoStack: [],
        bindings: initBindings,
        settings: mergedSettings,
        hwMemory: createDemoHwMemory(def),
        hwBackups: savedBackups,
        hubStorage: null,
        wireMaps: buildDefaultWireMaps(def),
        activePart: def.parts[0] || 1,
        activeLayer: def.layers.length ? def.layers[0] : 'L1',
        mixerVolumes: cloneArray(DEFAULT_MIXER_VOLUMES),
        syncStatus: def.oneWay ? 'Ready (1-way)' : 'Synced'
      };
    }

    var listeners = [];
    var backupSeq = 1;
    var screen = 'main';
    var utilityTab = 'patches';
    var learnMode = false;
    var learnTargetIndex = -1;
    var broadcastLog = [];
    var lastBroadcast = null;
    var toast = null;
    var toastTimer = null;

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
    var paramMeta = {}; /* wireIndex -> { min, max, signed, value_type, id } */

    /* StageHost dense typed-array layout: (parts + 1) * denseParamCount */
    var initParts = 16;
    var initDense = 16;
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
      unconfirmed: new Uint8Array((initParts + 1) * initDense),
      indexToSlot: new Uint16Array(initDense)
    };
    fillInt32(store.ghosts, -1);
    for (var idx = 0; idx < initDense; idx++) {
      store.indexToSlot[idx] = idx;
    }

    function currentState() {
      return synthStates[store.instId];
    }

    function currentSynth() {
      return SM.SYNTHS[store.instId];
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
        uiSlot >= 0 && uiSlot < 16 && st.wireMaps.uiSlotToWireIndex[uiSlot] !== undefined
      ) {
        return st.wireMaps.uiSlotToWireIndex[uiSlot];
      }
      return uiSlot;
    }

    function slotToParamId(uiSlot) {
      var st = currentState();
      if (
        st && st.wireMaps &&
        uiSlot >= 0 && uiSlot < 16 && st.wireMaps.uiSlotToParamId[uiSlot]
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
      if (st && st.wireMaps && st.wireMaps.paramIdToUiSlot[paramId] !== undefined) {
        return st.wireMaps.paramIdToUiSlot[paramId];
      }
      var ctrls = currentSynth().controls || [];
      for (var ci = 0; ci < ctrls.length; ci++) {
        if (ctrls[ci] && (ctrls[ci].wireParamId === paramId || ctrls[ci].key === paramId)) {
          return ctrls[ci].index;
        }
      }
      return -1;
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
      var pCount = Math.max(1, Math.min(32, Math.floor(partCount || 16)));
      var seen = {};
      var maxIdx = 15;
      var unique = [];
      var i;
      for (i = 0; i < 16; i++) {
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
      var unconfirmed = new Uint8Array(total);
      fillInt32(ghosts, -1);
      if (defaultUnconfirmed) {
        fillUint8(unconfirmed, 1);
      }
      store.partCount = pCount;
      store.denseParamCount = dense;
      store.indexToSlot = indexToSlot;
      store.values = values;
      store.ghosts = ghosts;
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
            store.unconfirmed[nOff] = oldUnconf[oOff];
          }
        }
      }
      return store.indexToSlot[paramIndex];
    }

    function syncTypedArraysFromState() {
      var st = currentState();
      var def = currentSynth();
      var activeBuf = st.buffers[st.activeAB];
      var activePart = clamp(st.activePart, 1, Math.max(1, store.partCount));
      for (var uiSlot = 0; uiSlot < 16; uiSlot++) {
        var wireIdx = slotToWireIndex(uiSlot);
        ensureParamIndexAllocated(wireIdx);
        var off = getDenseOffset(activePart, wireIdx);
        if (off !== -1) {
          store.values[off] = activeBuf.values[uiSlot] != null ? activeBuf.values[uiSlot] : 0;
          store.ghosts[off] = uiSlot === def.hwGhostIndex ? def.hwGhostValue : -1;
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
      var bound = isSchemaBound();
      for (var uiSlot = 0; uiSlot < 16; uiSlot++) {
        var wireIdx = slotToWireIndex(uiSlot);
        var off = getDenseOffset(st.activePart, wireIdx);
        if (off !== -1) {
          buf.values[uiSlot] = store.values[off];
          if (bound && wireIdx !== uiSlot) {
            var uiOff = getDenseOffset(st.activePart, uiSlot);
            if (uiOff !== -1) {
              store.values[uiOff] = store.values[off];
            }
          }
        }
      }
    }

    function persistAll() {
      var labelsOut = {};
      var bindingsOut = {};
      var customOut = {};
      var settingsOut = {};
      var backupsOut = {};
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
      }
      safeWriteStorage({
        themeId: themeId,
        layoutId: layoutId,
        complexity: complexity,
        openDevices: cloneArray(openDevices),
        labels: labelsOut,
        bindings: bindingsOut,
        customPatches: customOut,
        settings: settingsOut,
        hwBackups: backupsOut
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

    function setToast(message) {
      if (toastTimer && typeof clearTimeout === 'function') {
        clearTimeout(toastTimer);
        toastTimer = null;
      }
      toast = message ? { message: message, ts: Date.now() } : null;
      if (toast && typeof setTimeout === 'function') {
        toastTimer = setTimeout(function () {
          toast = null;
          toastTimer = null;
          emit();
        }, 3200);
      }
    }

    function pushUndoSnapshot() {
      var st = currentState();
      var buf = st.buffers[st.activeAB];
      st.undoStack.push({
        values: cloneArray(buf.values),
        labels: cloneObj(buf.labels),
        dirty: st.dirty,
        activeAB: st.activeAB
      });
      if (st.undoStack.length > MAX_UNDO) {
        st.undoStack.shift();
      }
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

    function effectiveHubInstId() {
      if (hubInstId) return hubInstId;
      for (var i = 0; i < hubInstruments.length; i++) {
        var entry = hubInstruments[i];
        if (!entry) continue;
        if (entry.inst_id === store.instId) return entry.inst_id;
        if (mapHubInstToLocalSynth(entry.inst_id, entry.profile_id) === store.instId) {
          return entry.inst_id;
        }
      }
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
      return transport.httpJson(method, path, body);
    }

    function sendParam(part, wireIdx, value, opts) {
      if (!transport) return encode0x53(store.instSlot, part, wireIdx, value, opts);
      return transport.sendParam0x53(store.instSlot, part, wireIdx, value, opts);
    }

    function pushAllActiveSlotsToHub() {
      if (!isHubConnected()) return;
      var st = currentState();
      var buf = st.buffers[st.activeAB];
      for (var uiSlot = 0; uiSlot < 16; uiSlot++) {
        var wireIdx = slotToWireIndex(uiSlot);
        var val = buf.values[uiSlot] != null ? buf.values[uiSlot] : 0;
        sendParam(st.activePart, wireIdx, val, { immediate: true });
      }
    }

    function bindSchemaParameters(schema) {
      if (!schema || typeof schema !== 'object') return false;
      var st = currentState();
      var def = currentSynth();
      if (typeof schema.schema_hash === 'string') schemaHash = schema.schema_hash;
      if (schema.storage && typeof schema.storage === 'object') {
        st.hubStorage = cloneStorageSummary(schema.storage);
      }
      var wm = buildDefaultWireMaps(def);
      st.wireMaps = wm;
      if (!Array.isArray(schema.parameters)) {
        emit();
        return false;
      }

      var params = schema.parameters;
      var i;
      for (i = 0; i < params.length; i++) {
        var p = params[i];
        if (!p || typeof p.index !== 'number') continue;
        var rMin = (p.range && typeof p.range[0] === 'number') ? p.range[0] : 0;
        var rMax = (p.range && typeof p.range[1] === 'number') ? p.range[1] : 127;
        paramMeta[p.index] = {
          min: rMin,
          max: rMax,
          signed: Boolean(rMin < 0 || p.binary_encoding === 'i16_le'),
          value_type: p.value_type || 'int',
          id: p.id || '',
          fast_path_cc: typeof p.fast_path_cc === 'number' ? p.fast_path_cc : null
        };
      }

      var newWireToSlot = {};
      var newParamToSlot = {};
      var mappedWireIndices = [];
      var anyBound = false;
      var ctrls = def.controls || [];
      for (i = 0; i < ctrls.length && i < 16; i++) {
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
          if (matched.id) {
            wm.uiSlotToParamId[ctrl.index] = String(matched.id);
            newParamToSlot[String(matched.id)] = ctrl.index;
          }
          if (ctrl.key && newParamToSlot[ctrl.key] === undefined) {
            newParamToSlot[ctrl.key] = ctrl.index;
          }
          mappedWireIndices.push(matched.index);
          anyBound = true;
        }
      }

      if (anyBound) {
        wm.schemaBound = true;
        wm.wireIndexToUiSlot = newWireToSlot;
        wm.paramIdToUiSlot = newParamToSlot;
        for (i = 0; i < mappedWireIndices.length; i++) {
          ensureParamIndexAllocated(mappedWireIndices[i]);
        }
        if (hasHydratedFromHub) {
          var buf = st.buffers[st.activeAB];
          for (i = 0; i < ctrls.length && i < 16; i++) {
            var c = ctrls[i];
            if (!c || newWireToSlot[wm.uiSlotToWireIndex[c.index]] !== c.index) continue;
            var wIdx = wm.uiSlotToWireIndex[c.index];
            for (var partNum = 0; partNum <= store.partCount; partNum++) {
              var wOff = getDenseOffset(partNum, wIdx);
              var uOff = getDenseOffset(partNum, c.index);
              if (wOff !== -1 && uOff !== -1) {
                store.values[uOff] = store.values[wOff];
                store.ghosts[uOff] = store.ghosts[wOff];
                store.unconfirmed[uOff] = store.unconfirmed[wOff];
                if (partNum === st.activePart) {
                  buf.values[c.index] = store.values[wOff];
                }
              }
            }
          }
        }
      }

      emit();
      return anyBound;
    }

    function fetchSchemaForCurrent() {
      if (!transport) return null;
      var targetId = effectiveHubInstId();
      var req = transport.fetchSchema(targetId, function (schema) {
        bindSchemaParameters(schema);
      });
      if (req && typeof req.then === 'function') {
        return req.then(function (schema) {
          if (!schema || typeof schema !== 'object') return null;
          bindSchemaParameters(schema);
          return schema;
        });
      }
      return req || null;
    }

    function syncSettingsFromHub() {
      var targetId = effectiveHubInstId();
      var p = hubHttpJson('GET', '/v1/instruments/' + encodeURIComponent(targetId) + '/settings');
      if (!p) return null;
      return p.then(function (dto) {
        if (!dto || typeof dto !== 'object') return null;
        var st = currentState();
        if (typeof dto.sysex_device_id === 'number' && dto.sysex_device_id >= 0 && dto.sysex_device_id <= 126) {
          st.settings.sysex_device_id = Math.round(dto.sysex_device_id);
        }
        if (dto.soft_thru === 'auto' || dto.soft_thru === 'on' || dto.soft_thru === 'off') {
          st.settings.soft_thru = dto.soft_thru;
          softThru = dto.soft_thru;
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

    function syncPatchesFromHub() {
      var targetId = effectiveHubInstId();
      var p = hubHttpJson('GET', '/v1/instruments/' + encodeURIComponent(targetId) + '/patches');
      if (!p) return null;
      return p.then(function (data) {
        if (!data || !Array.isArray(data.patches)) return null;
        var st = currentState();
        var def = currentSynth();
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
          var vals = paramsMapToValues(dto.params, def, existing ? existing.values : null);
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
        var bound = isSchemaBound();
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
            if (bound) {
              var vUiSlot = wireIndexToSlot(vIdx);
              if (vUiSlot !== -1 && vUiSlot !== vIdx) {
                var vUiOff = getDenseOffset(vp, vUiSlot);
                if (vUiOff !== -1) {
                  store.values[vUiOff] = vVal;
                }
              }
            }
          }
        }
      }

      if (msg.hw_ghost_values && typeof msg.hw_ghost_values === 'object') {
        var boundG = isSchemaBound();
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
            }
            if (boundG) {
              var gUiSlot = wireIndexToSlot(gIdx);
              if (gUiSlot !== -1 && gUiSlot !== gIdx) {
                var gUiOff = getDenseOffset(gp, gUiSlot);
                if (gUiOff !== -1) {
                  store.ghosts[gUiOff] = gVal;
                }
              }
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
      if (uiSlot >= 0 && uiSlot < 16) {
        if (uiSlot !== frame.paramIndex) {
          ensureParamIndexAllocated(uiSlot);
          var uiOff = getDenseOffset(frame.part, uiSlot);
          if (uiOff !== -1) store.values[uiOff] = frame.value;
        }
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
      var uiSlot = wireIndexToSlot(frame.paramIndex);
      if (uiSlot >= 0 && uiSlot !== frame.paramIndex) {
        ensureParamIndexAllocated(uiSlot);
        var uiOff = getDenseOffset(frame.part, uiSlot);
        if (uiOff !== -1) store.ghosts[uiOff] = frame.value;
      }
      emit();
    }

    function applyUnconfirmed(frame) {
      if (!frame || frame.instSlot !== store.instSlot) return;
      ensureParamIndexAllocated(frame.paramIndex);
      var off = getDenseOffset(frame.part, frame.paramIndex);
      if (off === -1) return;
      store.unconfirmed[off] = frame.value ? 1 : 0;
      var uiSlot = wireIndexToSlot(frame.paramIndex);
      if (uiSlot >= 0 && uiSlot !== frame.paramIndex) {
        ensureParamIndexAllocated(uiSlot);
        var uiOff = getDenseOffset(frame.part, uiSlot);
        if (uiOff !== -1) store.unconfirmed[uiOff] = frame.value ? 1 : 0;
      }
      if (frame.value) store.confirmed = false;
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
      var matchedProfile = '';
      for (var i = 0; i < hubInstruments.length; i++) {
        if (hubInstruments[i] && hubInstruments[i].inst_id === targetHubId) {
          matchedProfile = hubInstruments[i].profile_id || '';
          break;
        }
      }
      var localId = mapHubInstToLocalSynth(targetHubId, matchedProfile);
      var changed = false;

      if (localId && localId !== store.instId) {
        lastFollowSwitchMs = now;
        store.instId = localId;
        hubInstId = targetHubId;
        store.instSlot = typeof msg.inst_slot === 'number' ? msg.inst_slot : synthSlotForId(localId);
        learnMode = false;
        learnTargetIndex = -1;
        var def = currentSynth();
        if (layoutId === 'hardware_map' && !def.hasHardwareMap && !hasBindingsFor(localId)) {
          layoutId = 'custom_grid';
        }
        hasHydratedFromHub = false;
        currentState().wireMaps = buildDefaultWireMaps(def);
        syncTypedArraysFromState();
        changed = true;
        if (transport) transport.sendSubscribe(effectiveHubInstId(), followHwTouch);
        fetchSchemaForCurrent();
        setToast('Following ' + def.shortName);
      } else if (targetHubId && targetHubId !== hubInstId) {
        lastFollowSwitchMs = now;
        hubInstId = targetHubId;
        if (typeof msg.inst_slot === 'number') store.instSlot = msg.inst_slot;
        changed = true;
        if (transport) transport.sendSubscribe(effectiveHubInstId(), followHwTouch);
        fetchSchemaForCurrent();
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
      var changed = false;
      if (msg.type === 'control_rename') {
        var uiSlot = -1;
        if (msg.param_id) {
          uiSlot = paramIdToSlot(String(msg.param_id));
        }
        if (uiSlot === -1 && typeof msg.param_index === 'number') {
          var mapped = wireIndexToSlot(msg.param_index);
          uiSlot = mapped !== -1 ? mapped : (msg.param_index >= 0 && msg.param_index < 16 ? msg.param_index : -1);
        }
        if (uiSlot === -1 && typeof msg.slot === 'number' && msg.slot >= 0 && msg.slot < 16) {
          uiSlot = msg.slot;
        }
        var nextLabel = typeof msg.label === 'string' ? msg.label : '';
        if (uiSlot >= 0 && uiSlot < 16 && nextLabel) {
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
            targetSlot = m2 !== -1 ? m2 : (s.slot >= 0 && s.slot < 16 ? s.slot : -1);
          }
          if (targetSlot >= 0 && targetSlot < 16) {
            var sl = String(s.host_label).slice(0, 28);
            st.buffers[st.activeAB].labels[targetSlot] = sl;
            recordBroadcast(targetSlot, sl);
            changed = true;
          }
        }
      }
      if (changed) emit();
    }

    /* Wire up single Transport adapter (zero duplicate WebSocket code in store.js) */
    var transport = (typeof T.createTransport === 'function')
      ? T.createTransport({
          getParamMeta: function (wireIdx) {
            return paramMeta[wireIdx] || null;
          },
          onStatus: function (status) {
            if (status.wsStatus === 'unauthorized') {
              setToast('Hub auth required (#token=)');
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
              var chosen = null;
              var i;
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
                hubInstId = chosen.inst_id || hubInstId;
                if (typeof chosen.inst_slot === 'number') store.instSlot = chosen.inst_slot;
                if (typeof chosen.two_way === 'boolean') store.confirmed = chosen.two_way;
                if (typeof chosen.schema_hash === 'string') schemaHash = chosen.schema_hash;
                if (typeof chosen.soft_thru === 'string') softThru = chosen.soft_thru;
                var mappedLocal = mapHubInstToLocalSynth(chosen.inst_id, chosen.profile_id);
                if (mappedLocal && mappedLocal !== store.instId) {
                  store.instId = mappedLocal;
                  syncTypedArraysFromState();
                }
              }
            }
            transport.sendSubscribe(effectiveHubInstId(), followHwTouch);
            fetchSchemaForCurrent();
            syncSettingsFromHub();
            syncPatchesFromHub();
            setToast('Connected to SynthMod Hub');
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

    store.beginGesture = function (part, uiSlot) {
      if (uiSlot < 0) return;
      var p = part != null ? part : currentState().activePart;
      var wireIdx = slotToWireIndex(uiSlot);
      var wireId = slotToParamId(uiSlot);
      pushUndoSnapshot();
      if (transport) {
        transport.sendGestureBegin(effectiveHubInstId(), p, wireId, store.instSlot, wireIdx);
      }
    };

    store.setParam = function (part, uiSlot, rawValue) {
      if (uiSlot < 0) return;
      var st = currentState();
      var p = part != null ? part : st.activePart;
      var wireIdx = slotToWireIndex(uiSlot);
      var meta = paramMeta[wireIdx] || paramMeta[uiSlot];
      var minVal = meta ? meta.min : 0;
      var maxVal = meta ? meta.max : 127;
      var clamped = clamp(rawValue, minVal, maxVal);
      ensureParamIndexAllocated(uiSlot);
      ensureParamIndexAllocated(wireIdx);
      var uiOff = getDenseOffset(p, uiSlot);
      if (uiOff !== -1) {
        store.values[uiOff] = clamped;
      }
      if (wireIdx !== uiSlot) {
        var wireOff = getDenseOffset(p, wireIdx);
        if (wireOff !== -1) {
          store.values[wireOff] = clamped;
        }
      }
      if (uiSlot < 16 && p === st.activePart) {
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
      var meta = paramMeta[wireIdx] || paramMeta[uiSlot];
      var minVal = meta ? meta.min : 0;
      var maxVal = meta ? meta.max : 127;
      var clamped = clamp(finalValue, minVal, maxVal);
      ensureParamIndexAllocated(uiSlot);
      ensureParamIndexAllocated(wireIdx);
      var uiOff = getDenseOffset(p, uiSlot);
      if (uiOff !== -1) {
        store.values[uiOff] = clamped;
      }
      if (wireIdx !== uiSlot) {
        var wireOff = getDenseOffset(p, wireIdx);
        if (wireOff !== -1) {
          store.values[wireOff] = clamped;
        }
      }
      if (uiSlot < 16 && p === st.activePart) {
        st.buffers[st.activeAB].values[uiSlot] = clamped;
      }
      st.dirty = true;
      sendParam(p, wireIdx, clamped, { immediate: true });
      if (transport) {
        transport.sendGestureEnd(effectiveHubInstId(), p, wireId, clamped, store.instSlot, wireIdx);
      }
      emit();
    };

    store.setPart = function (part) {
      var def = currentSynth();
      var st = currentState();
      var p = clamp(part, 1, Math.max(def.parts.length, store.partCount));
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
      for (var uiSlot = 0; uiSlot < 16; uiSlot++) {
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
      screen = 'utility';
      if (tab === 'settings' || tab === 'patches' || tab === 'synths' || tab === 'diagnostics') {
        utilityTab = tab;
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
      setToast('Switched to offline Demo mode');
      emit();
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
      if (transport) transport.clearToken();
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

    store.getGhostValue = function (uiSlot, part) {
      var p = part != null ? part : store.activePart;
      var wireIdx = uiSlot >= 0 && uiSlot < 16 ? slotToWireIndex(uiSlot) : uiSlot;
      var off = getDenseOffset(p, wireIdx);
      if (off === -1) return -1;
      return store.ghosts[off];
    };

    store.isUnconfirmed = function (uiSlot, part) {
      var p = part != null ? part : store.activePart;
      var wireIdx = uiSlot >= 0 && uiSlot < 16 ? slotToWireIndex(uiSlot) : uiSlot;
      var off = getDenseOffset(p, wireIdx);
      if (off === -1) return !store.confirmed;
      return store.unconfirmed[off] !== 0;
    };

    store.getParamMeta = function (paramIndex) {
      return paramMeta[paramIndex] ? cloneObj(paramMeta[paramIndex]) : null;
    };

    store.setParamMeta = function (paramIndex, meta) {
      if (typeof paramIndex !== 'number' || !meta) return;
      paramMeta[paramIndex] = {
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

    store.selectSynth = function (instId) {
      if (!SM.SYNTHS[instId]) return;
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
      hasHydratedFromHub = false;
      var def = currentSynth();
      currentState().wireMaps = buildDefaultWireMaps(def);
      if (layoutId === 'hardware_map' && !def.hasHardwareMap && !hasBindingsFor(instId)) {
        layoutId = 'custom_grid';
      }
      syncTypedArraysFromState();
      if (transport && isHubConnected()) {
        transport.sendSubscribe(effectiveHubInstId(), followHwTouch);
        fetchSchemaForCurrent();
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
      if (nextLayout === 'hardware_map') {
        if (currentSynth().hasHardwareMap || hasBindingsFor(store.instId)) {
          layoutId = 'hardware_map';
        } else {
          layoutId = 'custom_grid';
        }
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
      if (tab === 'settings' || tab === 'patches' || tab === 'synths' || tab === 'diagnostics') {
        utilityTab = tab;
        emit();
      }
    };

    store.getParamValue = function (uiSlot) {
      if (uiSlot < 0) return 0;
      var wireIdx = uiSlot < 16 ? slotToWireIndex(uiSlot) : uiSlot;
      var off = getDenseOffset(store.activePart, wireIdx);
      if (off === -1) return 0;
      return store.values[off];
    };

    store.getSavedParamValue = function (uiSlot) {
      var st = currentState();
      if (uiSlot < 0 || uiSlot >= 16) return 0;
      return st.savedValues[uiSlot] != null ? st.savedValues[uiSlot] : 0;
    };

    store.getControlName = function (uiSlot) {
      var def = currentSynth();
      var ctrl = def.controls[uiSlot];
      if (!ctrl) return 'Control ' + (uiSlot + 1);
      var st = currentState();
      var labels = st.buffers[st.activeAB].labels;
      if (labels && typeof labels[uiSlot] === 'string' && labels[uiSlot].length > 0) {
        return labels[uiSlot];
      }
      return ctrl.defaultLabel;
    };

    store.renameControl = function (uiSlot, newName) {
      var def = currentSynth();
      var ctrl = def.controls[uiSlot];
      if (!ctrl) return;
      var trimmed = String(newName == null ? '' : newName).trim();
      var st = currentState();
      var buf = st.buffers[st.activeAB];
      var nextLabel = trimmed || ctrl.defaultLabel;
      var prevLabel = store.getControlName(uiSlot);
      if (nextLabel === prevLabel) return;

      pushUndoSnapshot();
      if (nextLabel === ctrl.defaultLabel) {
        delete buf.labels[uiSlot];
      } else {
        buf.labels[uiSlot] = nextLabel.slice(0, 28);
      }
      st.dirty = true;
      var resolvedLabel = buf.labels[uiSlot] || ctrl.defaultLabel;
      recordBroadcast(uiSlot, resolvedLabel);
      if (transport) {
        transport.sendControlRename(effectiveHubInstId(), slotToWireIndex(uiSlot), resolvedLabel, {
          part: st.activePart,
          paramId: slotToParamId(uiSlot)
        });
      }
      persistAll();
      setToast('Renamed to "' + resolvedLabel + '" · Broadcast live');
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
      if (uiSlot < 0 || uiSlot >= 16) return;
      var cc = clamp(ccNum, 0, 127);
      var st = currentState();
      st.bindings[uiSlot] = cc;
      persistAll();
      setToast('Bound ' + store.getControlName(uiSlot) + ' to CC ' + cc);
      emit();
    };

    store.clearControllerBinding = function (uiSlot) {
      var st = currentState();
      if (st.bindings[uiSlot] != null) {
        delete st.bindings[uiSlot];
        persistAll();
        emit();
      }
    };

    store.isLearnMode = function () {
      return learnMode;
    };

    store.setLearnMode = function (flag) {
      learnMode = Boolean(flag);
      if (!learnMode) learnTargetIndex = -1;
      emit();
    };

    store.getLearnTargetIndex = function () {
      return learnTargetIndex;
    };

    store.setLearnTargetIndex = function (idx) {
      learnTargetIndex = typeof idx === 'number' ? idx : -1;
      emit();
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
        syncStatus: st.syncStatus,
        hwLink: hwLink,
        hwSyncState: hwSyncState
      };
    };

    store.selectPatch = function (patchId) {
      var st = currentState();
      var patch = getPatchById(st, patchId);
      if (!patch) return;
      pushUndoSnapshot();
      st.patchId = patch.id;
      st.savedValues = cloneArray(patch.values);
      st.savedLabels = cloneObj(patch.labels);
      st.buffers.A = { values: cloneArray(patch.values), labels: cloneObj(patch.labels) };
      st.buffers.B = { values: cloneArray(patch.values), labels: cloneObj(patch.labels) };
      st.activeAB = 'A';
      st.dirty = false;
      st.syncStatus = currentSynth().oneWay ? 'Ready (1-way)' : 'Synced';
      syncTypedArraysFromState();
      if (isHubConnected() && isSchemaBound()) {
        pushAllActiveSlotsToHub();
      }
      store.auditionPreset(patch.id, st.activePart);
      setToast('Loaded "' + patch.name + '"');
      emit();
    };

    store.undo = function () {
      var st = currentState();
      if (!st.undoStack.length) return;
      var snap = st.undoStack.pop();
      st.activeAB = snap.activeAB || st.activeAB;
      st.buffers[st.activeAB] = {
        values: cloneArray(snap.values),
        labels: cloneObj(snap.labels)
      };
      st.dirty = Boolean(snap.dirty);
      syncTypedArraysFromState();
      pushAllActiveSlotsToHub();
      persistAll();
      setToast('Undid last change');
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

    store.mutatePatch = function () {
      var def = currentSynth();
      var st = currentState();
      var buf = st.buffers[st.activeAB];
      pushUndoSnapshot();
      var changed = 0;
      for (var uiSlot = 0; uiSlot < def.controls.length; uiSlot++) {
        var ctrl = def.controls[uiSlot];
        if (isProtectedFromMutate(ctrl)) continue;
        var base = buf.values[uiSlot] != null ? buf.values[uiSlot] : 64;
        var delta = Math.round((Math.random() * 2 - 1) * 19);
        if (delta === 0) delta = uiSlot % 2 === 0 ? 4 : -4;
        var next = clamp(base + delta, 0, 127);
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
      st.dirty = true;
      st.syncStatus = def.oneWay ? 'Mutated (1-way)' : 'Mutated';
      setToast('Mutated ' + changed + ' tone/mod controls (±15%)');
      emit();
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
      st.syncStatus = def.oneWay ? 'Saved locally (1-way)' : 'Saved & Synced';
      hubHttpJson('POST', '/v1/instruments/' + encodeURIComponent(effectiveHubInstId()) + '/patches', {
        preset_id: savedObj.id,
        name: cleanName,
        category: tags[0] || '',
        source_bank: savedObj.bank,
        tags: tags,
        params: valuesToParamsMap(buf.values, def),
        custom_labels: cloneObj(buf.labels),
        as_copy: Boolean(o.asCopy),
        hw_link: savedObj.hwLink || null
      });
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
      hubHttpJson('PUT', '/v1/instruments/' + encodeURIComponent(effectiveHubInstId()) + '/settings', next);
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
            params: valuesToParamsMap(cp.values, sdef),
            values: cloneArray(cp.values),
            custom_labels: cloneObj(cp.labels),
            hw_link: cp.hwLink ? cloneObj(cp.hwLink) : null,
            is_user: true
          });
        }
      }
      return JSON.stringify({
        schema: 'synthmod.backup/v1',
        exported_at: new Date().toISOString(),
        patches: patchesOut,
        settings: settingsOut,
        configs: [],
        views: []
      }, null, 2);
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
      if (!data || typeof data !== 'object' || data.schema !== 'synthmod.backup/v1') {
        return { ok: false, error: 'Unsupported backup schema (expected "synthmod.backup/v1").' };
      }

      var importedPatches = 0;
      var importedSettings = 0;
      var importedConfigs = Array.isArray(data.configs) ? data.configs.length : 0;

      if (Array.isArray(data.patches)) {
        for (var i = 0; i < data.patches.length; i++) {
          var entry = data.patches[i];
          if (!entry || typeof entry !== 'object') continue;
          var sid = (entry.inst_id && synthStates[entry.inst_id]) ? entry.inst_id : store.instId;
          var sst = synthStates[sid];
          var sdef = SM.SYNTHS[sid];
          var pid = String(entry.preset_id || entry.id || (sid + '-imp-' + Date.now() + '-' + i));
          var vals = Array.isArray(entry.values)
            ? cloneArray(entry.values)
            : paramsMapToValues(entry.params, sdef, null);
          while (vals.length < 16) vals.push(64);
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
          var targetSid = (sd.inst_id && synthStates[sd.inst_id]) ? sd.inst_id : null;
          if (!targetSid) continue;
          var tsst = synthStates[targetSid];
          if (typeof sd.sysex_device_id === 'number' && sd.sysex_device_id >= 0 && sd.sysex_device_id <= 126) {
            tsst.settings.sysex_device_id = Math.round(sd.sysex_device_id);
          }
          if (sd.soft_thru === 'auto' || sd.soft_thru === 'on' || sd.soft_thru === 'off') {
            tsst.settings.soft_thru = sd.soft_thru;
          }
          if (typeof sd.packet_delay_ms === 'number') tsst.settings.packet_delay_ms = clamp(sd.packet_delay_ms, 0, 2000);
          if (typeof sd.experimental_hw_write === 'boolean') tsst.settings.experimental_hw_write = sd.experimental_hw_write;
          if (typeof sd.midi_in_port === 'string') tsst.settings.midi_in_port = sd.midi_in_port;
          if (typeof sd.midi_out_port === 'string') tsst.settings.midi_out_port = sd.midi_out_port;
          importedSettings += 1;
        }
      }

      hubHttpJson('POST', '/v1/import', data);
      persistAll();
      setToast('Imported ' + importedPatches + ' patch' + (importedPatches === 1 ? '' : 'es'));
      emit();
      return {
        ok: true,
        imported_patches: importedPatches,
        imported_settings: importedSettings,
        imported_configs: importedConfigs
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
      var storage = getActiveStorage();
      var chosenBank = bankId || (storage.banks.length ? storage.banks[0].id : '');
      var list = [];
      if (storage.tier !== 'none' && st.hwMemory && st.hwMemory.slotsByBank && chosenBank && st.hwMemory.slotsByBank[chosenBank]) {
        var raw = st.hwMemory.slotsByBank[chosenBank];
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
      var storage = getActiveStorage();
      if (storage.tier === 'none') return { ok: false, code: 'STORAGE_UNSUPPORTED', error: 'This synth profile has no hardware memory map.' };
      var targetBankId = bankId || (storage.banks.length ? storage.banks[0].id : '');
      var bank = findBank(storage, targetBankId);
      if (!bank) return { ok: false, code: 'BANK_NOT_FOUND', error: 'Unknown bank: ' + targetBankId };
      var scanMode = mode === 'full' ? 'full' : 'names';
      var list = st.hwMemory.slotsByBank[targetBankId] || [];
      for (var i = 0; i < list.length; i++) list[i].scanned = true;
      var elapsed = scanMode === 'names' ? (storage.supports_fast_name_scan ? 420 : 1200) : 2400;
      st.hwMemory.lastScan = { bank_id: targetBankId, mode: scanMode, scanned: list.length, elapsed_ms: elapsed, ts: Date.now() };
      hubHttpJson('POST', '/v1/instruments/' + encodeURIComponent(effectiveHubInstId()) + '/hw/scan', { bank_id: targetBankId, mode: scanMode });
      setToast('Scanned ' + list.length + ' slots in ' + bank.label + ' (' + scanMode + ')');
      emit();
      return { ok: true, scanned: list.length, bank_id: targetBankId, mode: scanMode, elapsed_ms: elapsed, slots: store.getHwSlots(targetBankId).slots };
    };

    store.pullHwSlot = function (bankId, slot, saveToLibrary) {
      var st = currentState();
      var def = currentSynth();
      var storage = getActiveStorage();
      if (storage.tier === 'none') return { ok: false, code: 'STORAGE_UNSUPPORTED', error: 'This synth profile has no hardware memory map.' };
      var list = st.hwMemory.slotsByBank[bankId] || [];
      var slotNum = Number(slot);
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
      hubHttpJson('POST', '/v1/instruments/' + encodeURIComponent(effectiveHubInstId()) + '/hw/pull', { bank_id: slotObj.bank_id, slot: slotObj.slot, save_to_library: saveToLibrary !== false });
      persistAll();
      setToast('Pulled "' + slotObj.name + '" from ' + slotObj.bank_label + ' ' + pad3(slotObj.slot));
      emit();
      return { ok: true, patch: cloneObj(pulledPatch), backup_id: backup.backup_id, bytes_received: backup.bytes };
    };

    store.previewHwWrite = function (opts) {
      var o = opts || {};
      var st = currentState();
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
      var list = st.hwMemory.slotsByBank[bank.id] || [];
      var slotObj = null;
      for (var i = 0; i < list.length; i++) {
        if (list[i].slot === slotNum) { slotObj = list[i]; break; }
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
      var changedParams = 0;
      var baseVals = slotObj ? slotObj.values : [];
      var nextVals = buf ? buf.values : (srcPatch ? srcPatch.values : []);
      for (var p = 0; p < 16; p++) { if (baseVals[p] !== nextVals[p]) changedParams += 1; }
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
      var list = st.hwMemory.slotsByBank[bank.id] || [];
      var slotObj = null;
      for (var i = 0; i < list.length; i++) {
        if (list[i].slot === slotNum) { slotObj = list[i]; break; }
      }
      if (!slotObj) return { ok: false, code: 'SLOT_NOT_FOUND', error: 'Slot not found.' };
      var warnings = [];
      if (storage.requires_memory_protect_off) warnings.push('Ensure Memory Protect is OFF on hardware.');
      var backup = createBackupRecord(st, def, slotObj);
      var buf = st.buffers[st.activeAB];
      var srcPatch = o.preset_id ? getPatchById(st, o.preset_id) : getPatchById(st, st.patchId);
      var desiredName = String(o.name || (srcPatch ? srcPatch.name : 'Untitled')).trim() || 'Untitled';
      var hwName = desiredName.slice(0, storage.name_max_len);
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
      hubHttpJson('POST', '/v1/instruments/' + encodeURIComponent(effectiveHubInstId()) + '/hw/write', {
        preset_id: srcPatch ? srcPatch.id : '', bank_id: bank.id, slot: slotNum, dry_run: false, allow_hw_write: true
      });
      persistAll();
      setToast('Wrote "' + hwName + '" to ' + bank.label + ' ' + pad3(slotNum) + ' (backup saved)');
      emit();
      return {
        ok: true, written: true, backup_id: backup.backup_id, hw_name: hwName, bank_id: bank.id, slot: slotNum,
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
      if (!target) return { ok: false, code: 'BACKUP_NOT_FOUND', error: 'No hardware backup found to restore.' };
      var bank = findBank(storage, target.bank_id);
      if (!bank || !isSlotWritableInBank(bank, target.slot)) {
        return { ok: false, code: 'SLOT_READ_ONLY', error: 'Backup target slot is read-only or reserved.' };
      }
      var list = st.hwMemory.slotsByBank[target.bank_id] || [];
      for (var j = 0; j < list.length; j++) {
        if (list[j].slot === target.slot) {
          list[j].name = target.hw_name;
          list[j].values = cloneArray(target.values);
          list[j].labels = cloneObj(target.labels);
          break;
        }
      }
      hubHttpJson('POST', '/v1/instruments/' + encodeURIComponent(effectiveHubInstId()) + '/hw/restore-backup', {
        backup_id: target.backup_id, allow_hw_write: true
      });
      persistAll();
      setToast('Restored "' + target.hw_name + '" to ' + target.bank_label + ' ' + pad3(target.slot));
      emit();
      return { ok: true, restored: true, backup_id: target.backup_id, bank_id: target.bank_id, slot: target.slot, hw_name: target.hw_name, bytes_sent: target.bytes };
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
        recallProgress: recallProgress ? cloneObj(recallProgress) : null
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

    store.getChannelVolume = function (ch) {
      var st = currentState();
      var idx = clamp(ch, 1, 16) - 1;
      if (!st.mixerVolumes || st.mixerVolumes.length < 16) {
        st.mixerVolumes = cloneArray(DEFAULT_MIXER_VOLUMES);
      }
      return st.mixerVolumes[idx];
    };

    store.setChannelVolume = function (ch, val) {
      var st = currentState();
      var idx = clamp(ch, 1, 16) - 1;
      var next = clamp(val, 0, 127);
      if (!st.mixerVolumes || st.mixerVolumes.length < 16) {
        st.mixerVolumes = cloneArray(DEFAULT_MIXER_VOLUMES);
      }
      st.mixerVolumes[idx] = next;
      return next;
    };

    store.encodeFrame0x53 = encode0x53;
    store.decodeFrame0x53 = decode0x53;

    return store;
  };
})();
