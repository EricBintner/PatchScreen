/* SynthMod StageHost & Reactive UI Store
 * Strict ES2017, zero modules, zero Node, Safari 12-safe.
 * Implements typed-array StageHost, 12-byte 0x53 wire codec, Undo/A-B/Mutate/Save,
 * inline custom-name broadcasting, MIDI-Learn bindings, and offline Demo mode.
 */
(function () {
  'use strict';

  var SM = (window.SynthMod = window.SynthMod || {});
  var STORAGE_KEY = 'synthmod.ui.v1';
  var MAX_UNDO = 30;
  var ECHO_WINDOW_MS = 200;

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

  function getQueryWsUrl() {
    try {
      if (typeof window === 'undefined' || !window.location || !window.location.search) {
        return '';
      }
      var s = window.location.search.replace(/^\?/, '');
      var parts = s.split('&');
      for (var i = 0; i < parts.length; i++) {
        var kv = parts[i].split('=');
        if (kv[0] === 'ws' && kv[1]) {
          return decodeURIComponent(kv[1]);
        }
      }
    } catch (err) {
      return '';
    }
    return '';
  }

  /**
   * Normative 12-byte little-endian 0x53 frame codec (docs/SPEC.md §3.4):
   *   [0]    u8      magic       = 0x53
   *   [1]    u8      frame_type  = 0x01 (client param_set)
   *   [2]    u8      inst_slot
   *   [3]    u8      part        (0 = global, 1..32 = part)
   *   [4..5] u16_le  param_index
   *   [6..7] i16/u16 raw_value   (i16_le when signed/min<0, else u16_le)
   *   [8..11] u32_le rev         (0 on client->hub writes)
   */
  function encodeFrame0x53(instSlot, part, paramIndex, value, opts) {
    var buf = new ArrayBuffer(12);
    var dv = new DataView(buf);
    var frameType = opts && opts.frameType != null ? opts.frameType : 0x01;
    var rev = opts && opts.rev != null ? opts.rev : 0;
    var isSigned = (opts && opts.min < 0) || value < 0;

    dv.setUint8(0, 0x53);
    dv.setUint8(1, frameType & 0xff);
    dv.setUint8(2, instSlot & 0xff);
    dv.setUint8(3, part & 0xff);
    dv.setUint16(4, paramIndex & 0xffff, true);
    if (isSigned) {
      dv.setInt16(6, clamp(value, -32768, 32767), true);
    } else {
      dv.setUint16(6, clamp(value, 0, 65535), true);
    }
    dv.setUint32(8, rev >>> 0, true);
    return buf;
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
    return 0;
  }

  SM.createStore = function createStore() {
    var persisted = safeReadStorage() || {};
    var synthIds = ['xl7', 'p2000', 'm1000'];

    /* Build per-synth mutable state */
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
        activePart: def.parts[0] || 1,
        activeLayer: def.layers.length ? def.layers[0] : 'L1',
        syncStatus: def.oneWay ? 'Ready (1-way)' : 'Synced'
      };
    }

    var listeners = [];
    var themeId = persisted.themeId || 'braun';
    var validTheme = false;
    for (var t = 0; t < SM.THEMES.length; t++) {
      if (SM.THEMES[t].id === themeId) validTheme = true;
    }
    if (!validTheme) themeId = 'braun';

    var layoutId = persisted.layoutId || 'custom_grid';
    var complexity = persisted.complexity === 'deep' ? 'deep' : 'simple';
    var screen = 'main';
    var utilityTab = 'patches';
    var learnMode = false;
    var learnTargetIndex = -1;
    var broadcastLog = [];
    var lastBroadcast = null;
    var toast = null;
    var toastTimer = null;

    var txCount = 0;
    var rxCount = 0;
    var q2BytesPerSec = 0;
    var wsUrl = getQueryWsUrl();
    var wsStatus = wsUrl ? 'connecting' : 'offline';
    var wsMode = wsUrl ? 'Live Hub' : 'Demo';
    var ws = null;
    var lastGestureRelease = {};

    var store = {
      /* StageHost core public fields */
      instId: 'xl7',
      instSlot: 0,
      activePart: 1,
      activeLayer: 'L1',
      confirmed: true,
      dawOwnership: { owner: 'Local UI', locked: false },
      values: new Int32Array(16),
      ghosts: new Int32Array(16),
      unconfirmed: new Uint8Array(16),
      indexToSlot: new Uint16Array(16)
    };

    for (var idx = 0; idx < 16; idx++) {
      store.indexToSlot[idx] = idx;
      store.ghosts[idx] = -1;
      store.unconfirmed[idx] = 0;
    }

    function currentState() {
      return synthStates[store.instId];
    }

    function currentSynth() {
      return SM.SYNTHS[store.instId];
    }

    function hasBindingsFor(instId) {
      var b = synthStates[instId].bindings;
      return Object.keys(b).length > 0;
    }

    function syncTypedArraysFromState() {
      var st = currentState();
      var def = currentSynth();
      var activeBuf = st.buffers[st.activeAB];
      for (var i = 0; i < 16; i++) {
        store.values[i] = activeBuf.values[i] != null ? activeBuf.values[i] : 0;
        store.ghosts[i] = i === def.hwGhostIndex ? def.hwGhostValue : -1;
        store.unconfirmed[i] = def.oneWay ? 1 : 0;
      }
      store.activePart = st.activePart;
      store.activeLayer = st.activeLayer;
      store.confirmed = !def.oneWay;
    }

    function persistAll() {
      var labelsOut = {};
      var bindingsOut = {};
      var customOut = {};
      for (var i = 0; i < synthIds.length; i++) {
        var sid = synthIds[i];
        labelsOut[sid] = synthStates[sid].buffers[synthStates[sid].activeAB].labels;
        bindingsOut[sid] = synthStates[sid].bindings;
        customOut[sid] = synthStates[sid].customPatches;
      }
      safeWriteStorage({
        themeId: themeId,
        layoutId: layoutId,
        complexity: complexity,
        labels: labelsOut,
        bindings: bindingsOut,
        customPatches: customOut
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
      if (toastTimer) {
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

    function sendWireFrame(part, paramIndex, value) {
      var frame = encodeFrame0x53(store.instSlot, part, paramIndex, value);
      txCount += 1;
      q2BytesPerSec = Math.min(625, 12 * Math.max(1, Math.min(50, txCount % 24 + 4)));
      if (ws && ws.readyState === 1) {
        try {
          ws.send(frame);
        } catch (err) {
          wsStatus = 'error';
        }
      }
      return frame;
    }

    function maybeConnectWebSocket() {
      if (!wsUrl || typeof WebSocket === 'undefined') return;
      try {
        ws = new WebSocket(wsUrl);
        ws.binaryType = 'arraybuffer';
        ws.onopen = function () {
          wsStatus = 'connected';
          wsMode = 'Live Hub';
          emit();
        };
        ws.onclose = function () {
          wsStatus = 'disconnected';
          wsMode = 'Demo';
          emit();
        };
        ws.onerror = function () {
          wsStatus = 'error';
          wsMode = 'Demo';
          emit();
        };
        ws.onmessage = function (ev) {
          rxCount += 1;
          if (ev && ev.data instanceof ArrayBuffer && ev.data.byteLength === 12) {
            var dv = new DataView(ev.data);
            if (dv.getUint8(0) === 0x53) {
              var fType = dv.getUint8(1);
              var slot = dv.getUint8(2);
              var pIdx = dv.getUint16(4, true);
              var raw = dv.getUint16(6, true);
              if (slot === store.instSlot && pIdx < 16) {
                if (fType === 0x03) {
                  store.ghosts[pIdx] = raw;
                  emit();
                } else if (fType === 0x02) {
                  var releaseAt = lastGestureRelease[pIdx] || 0;
                  if (Date.now() - releaseAt > ECHO_WINDOW_MS) {
                    var st = currentState();
                    st.buffers[st.activeAB].values[pIdx] = raw;
                    store.values[pIdx] = raw;
                    emit();
                  }
                }
              }
            }
          }
        };
      } catch (err) {
        wsStatus = 'error';
        wsMode = 'Demo';
      }
    }

    function recordBroadcast(paramIndex, newLabel) {
      var def = currentSynth();
      var ctrl = def.controls[paramIndex];
      var slotNum = paramIndex + 1;
      var entry = {
        synthId: def.id,
        paramIndex: paramIndex,
        label: newLabel,
        addr: ctrl ? ctrl.addr : 'Slot ' + slotNum,
        slot: 'P' + (slotNum < 10 ? '0' + slotNum : String(slotNum)),
        oscPath: def.oscSlug + '/p' + slotNum + '/label',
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

    /* Validate initial layout against initial synth */
    if (layoutId === 'hardware_map' && !currentSynth().hasHardwareMap && !hasBindingsFor(store.instId)) {
      layoutId = 'custom_grid';
    }
    syncTypedArraysFromState();
    maybeConnectWebSocket();

    /* -------------------- StageHost Core Methods -------------------- */

    store.beginGesture = function (part, paramIndex) {
      if (paramIndex < 0 || paramIndex >= 16) return;
      pushUndoSnapshot();
      lastGestureRelease[paramIndex] = Date.now() + 60000;
    };

    store.setParam = function (part, paramIndex, rawValue) {
      if (paramIndex < 0 || paramIndex >= 16) return;
      var st = currentState();
      var clamped = clamp(rawValue, 0, 127);
      var buf = st.buffers[st.activeAB];
      buf.values[paramIndex] = clamped;
      store.values[paramIndex] = clamped;
      st.dirty = true;
      st.syncStatus = currentSynth().oneWay ? 'Modified (Send to Hardware)' : 'Live Edit';
      sendWireFrame(part || st.activePart, paramIndex, clamped);
    };

    store.endGesture = function (part, paramIndex, finalValue) {
      if (paramIndex < 0 || paramIndex >= 16) return;
      var st = currentState();
      var clamped = clamp(finalValue, 0, 127);
      st.buffers[st.activeAB].values[paramIndex] = clamped;
      store.values[paramIndex] = clamped;
      st.dirty = true;
      lastGestureRelease[paramIndex] = Date.now();
      sendWireFrame(part || st.activePart, paramIndex, clamped);
      emit();
    };

    store.setPart = function (part) {
      var def = currentSynth();
      var st = currentState();
      var p = clamp(part, 1, def.parts.length);
      if (st.activePart === p) return;
      st.activePart = p;
      store.activePart = p;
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
      for (var i = 0; i < 16; i++) {
        sendWireFrame(st.activePart, i, buf.values[i]);
      }
      st.syncStatus = def.oneWay ? 'Sent to Hardware' : 'Synced';
      setToast('Sent ' + def.shortName + ' snapshot (' + buf.values.length + ' controls)');
      emit();
    };

    store.openUtility = function (tab) {
      screen = 'utility';
      if (tab === 'patches' || tab === 'synths' || tab === 'diagnostics') {
        utilityTab = tab;
      }
      emit();
    };

    /* -------------------- High-Level UI API -------------------- */

    store.getSynth = function () {
      return currentSynth();
    };

    store.selectSynth = function (instId) {
      if (!SM.SYNTHS[instId]) return;
      store.instId = instId;
      store.instSlot = synthSlotForId(instId);
      learnMode = false;
      learnTargetIndex = -1;
      var def = currentSynth();
      if (layoutId === 'hardware_map' && !def.hasHardwareMap && !hasBindingsFor(instId)) {
        layoutId = 'custom_grid';
      }
      syncTypedArraysFromState();
      setToast('Active synth: ' + def.shortName);
      emit();
    };

    store.getTheme = function () {
      return themeId;
    };

    store.setTheme = function (nextTheme) {
      for (var i = 0; i < SM.THEMES.length; i++) {
        if (SM.THEMES[i].id === nextTheme) {
          themeId = nextTheme;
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
      if (tab === 'patches' || tab === 'synths' || tab === 'diagnostics') {
        utilityTab = tab;
        emit();
      }
    };

    store.getParamValue = function (paramIndex) {
      if (paramIndex < 0 || paramIndex >= 16) return 0;
      return store.values[paramIndex];
    };

    store.getSavedParamValue = function (paramIndex) {
      var st = currentState();
      if (paramIndex < 0 || paramIndex >= 16) return 0;
      return st.savedValues[paramIndex] != null ? st.savedValues[paramIndex] : 0;
    };

    store.getControlName = function (paramIndex) {
      var def = currentSynth();
      var ctrl = def.controls[paramIndex];
      if (!ctrl) return 'Control ' + (paramIndex + 1);
      var st = currentState();
      var labels = st.buffers[st.activeAB].labels;
      if (labels && typeof labels[paramIndex] === 'string' && labels[paramIndex].length > 0) {
        return labels[paramIndex];
      }
      return ctrl.defaultLabel;
    };

    store.renameControl = function (paramIndex, newName) {
      var def = currentSynth();
      var ctrl = def.controls[paramIndex];
      if (!ctrl) return;
      var trimmed = String(newName == null ? '' : newName).trim();
      var st = currentState();
      var buf = st.buffers[st.activeAB];
      var nextLabel = trimmed || ctrl.defaultLabel;
      var prevLabel = store.getControlName(paramIndex);
      if (nextLabel === prevLabel) return;

      pushUndoSnapshot();
      if (nextLabel === ctrl.defaultLabel) {
        delete buf.labels[paramIndex];
      } else {
        buf.labels[paramIndex] = nextLabel.slice(0, 28);
      }
      st.dirty = true;
      recordBroadcast(paramIndex, buf.labels[paramIndex] || ctrl.defaultLabel);
      persistAll();
      setToast('Renamed to "' + (buf.labels[paramIndex] || ctrl.defaultLabel) + '" · Broadcast live');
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

    store.bindControllerCC = function (paramIndex, ccNum) {
      if (paramIndex < 0 || paramIndex >= 16) return;
      var cc = clamp(ccNum, 0, 127);
      var st = currentState();
      st.bindings[paramIndex] = cc;
      persistAll();
      setToast('Bound ' + store.getControlName(paramIndex) + ' to CC ' + cc);
      emit();
    };

    store.clearControllerBinding = function (paramIndex) {
      var st = currentState();
      if (st.bindings[paramIndex] != null) {
        delete st.bindings[paramIndex];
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
      return {
        patchId: patch.id,
        patchName: patch.name,
        patchBank: patch.bank,
        patchTags: cloneArray(patch.tags || []),
        patches: cloneArray(st.patches),
        dirty: st.dirty,
        activeAB: st.activeAB,
        canUndo: st.undoStack.length > 0,
        syncStatus: st.syncStatus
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
      emit();
    };

    store.mutatePatch = function () {
      var def = currentSynth();
      var st = currentState();
      var buf = st.buffers[st.activeAB];
      pushUndoSnapshot();
      var changed = 0;
      for (var i = 0; i < def.controls.length; i++) {
        var ctrl = def.controls[i];
        if (isProtectedFromMutate(ctrl)) continue;
        var base = buf.values[i] != null ? buf.values[i] : 64;
        var delta = Math.round((Math.random() * 2 - 1) * 19); /* ±15% of 127 */
        if (delta === 0) delta = i % 2 === 0 ? 4 : -4;
        var next = clamp(base + delta, 0, 127);
        buf.values[i] = next;
        store.values[i] = next;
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

      if (o.asCopy) {
        var newId = def.id + '-copy-' + Date.now();
        var copyObj = {
          id: newId,
          name: cleanName,
          bank: 'User Copy',
          tags: tags,
          values: cloneArray(buf.values),
          labels: cloneObj(buf.labels)
        };
        st.patches.push(copyObj);
        st.customPatches.push(copyObj);
        st.patchId = newId;
        setToast('Saved copy "' + cleanName + '"');
      } else {
        currentPatch.name = cleanName;
        currentPatch.tags = tags;
        currentPatch.values = cloneArray(buf.values);
        currentPatch.labels = cloneObj(buf.labels);
        setToast('Saved "' + cleanName + '"');
      }

      st.savedValues = cloneArray(buf.values);
      st.savedLabels = cloneObj(buf.labels);
      st.dirty = false;
      st.syncStatus = def.oneWay ? 'Saved locally (1-way)' : 'Saved & Synced';
      persistAll();
      emit();
    };

    store.getDiagnostics = function () {
      return {
        mode: wsMode,
        wsUrl: wsUrl || 'ws://127.0.0.1:48100/v1/ws',
        wsStatus: wsStatus,
        q2BytesPerSec: q2BytesPerSec,
        txCount: txCount,
        rxCount: rxCount,
        echoWindowMs: ECHO_WINDOW_MS
      };
    };

    store.getToast = function () {
      return toast;
    };

    store.clearToast = function () {
      if (toastTimer) {
        clearTimeout(toastTimer);
        toastTimer = null;
      }
      toast = null;
      emit();
    };

    store.subscribe = function (fn) {
      if (typeof fn !== 'function') {
        return function () {};
      }
      listeners.push(fn);
      return function () {
        var idx = listeners.indexOf(fn);
        if (idx !== -1) {
          listeners.splice(idx, 1);
        }
      };
    };

    store.encodeFrame0x53 = encodeFrame0x53;

    return store;
  };
})();
