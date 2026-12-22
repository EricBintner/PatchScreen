/* Headless JavaScriptCore Verification Suite for PatchScreen UI (U1 + U2)
 * Run: /System/Library/Frameworks/JavaScriptCore.framework/Versions/Current/Helpers/jsc ui/tests/smoke-jsc.js
 */
'use strict';

var passed = 0;
var failed = 0;

function assert(cond, msg) {
  if (!cond) {
    failed += 1;
    print('FAIL: ' + msg);
    throw new Error('Assertion failed: ' + msg);
  }
  passed += 1;
}

function assertEq(actual, expected, msg) {
  if (actual !== expected) {
    failed += 1;
    print('FAIL: ' + msg + ' (expected ' + JSON.stringify(expected) + ', got ' + JSON.stringify(actual) + ')');
    throw new Error('Assertion failed: ' + msg);
  }
  passed += 1;
}

/* ---------- Minimal Deterministic Fake Clock & Timers ---------- */
var fakeNow = 1000000;
var origDateNow = Date.now;
Date.now = function () { return fakeNow; };

var timerSeq = 1;
var activeTimers = {};
var lastScheduledDelay = null;
var scheduledDelays = [];

function setTimeout(fn, delay) {
  var id = timerSeq;
  timerSeq += 1;
  lastScheduledDelay = delay;
  scheduledDelays.push(delay);
  activeTimers[id] = { fn: fn, due: fakeNow + (delay || 0) };
  return id;
}

function clearTimeout(id) {
  delete activeTimers[id];
}

function advanceTime(ms) {
  fakeNow += ms;
  var dueIds = [];
  var keys = Object.keys(activeTimers);
  for (var i = 0; i < keys.length; i++) {
    var k = keys[i];
    if (activeTimers[k] && activeTimers[k].due <= fakeNow) {
      dueIds.push(k);
    }
  }
  for (var j = 0; j < dueIds.length; j++) {
    var t = activeTimers[dueIds[j]];
    if (t) {
      delete activeTimers[dueIds[j]];
      t.fn();
    }
  }
}

/* ---------- Minimal Storage & DOM / Window Mock ---------- */
function makeStorage(shouldThrow) {
  var data = {};
  return {
    getItem: function (k) {
      if (shouldThrow) throw new Error('SecurityError');
      return Object.prototype.hasOwnProperty.call(data, k) ? data[k] : null;
    },
    setItem: function (k, v) {
      if (shouldThrow) throw new Error('SecurityError');
      data[k] = String(v);
    },
    removeItem: function (k) {
      if (shouldThrow) throw new Error('SecurityError');
      delete data[k];
    },
    _dump: function () { return data; }
  };
}

function makeEl(tag) {
  return {
    tagName: (tag || 'div').toUpperCase(),
    innerHTML: '',
    textContent: '',
    value: '',
    attrs: {},
    listeners: {},
    style: {},
    setAttribute: function (k, v) { this.attrs[k] = String(v); },
    getAttribute: function (k) { return Object.prototype.hasOwnProperty.call(this.attrs, k) ? this.attrs[k] : null; },
    hasAttribute: function (k) { return Object.prototype.hasOwnProperty.call(this.attrs, k); },
    addEventListener: function (ev, fn) { this.listeners[ev] = fn; },
    removeEventListener: function () {},
    querySelector: function () { return null; },
    querySelectorAll: function () { return []; },
    getBoundingClientRect: function () { return { left: 0, top: 0, width: 100, height: 100 }; },
    classList: {
      add: function () {},
      remove: function () {},
      contains: function () { return false; }
    }
  };
}

var replaceStateCalls = [];
var historyObj = {
  replaceState: function (state, title, url) {
    replaceStateCalls.push(url);
    var hashIdx = String(url || '').indexOf('#');
    window.location.hash = hashIdx === -1 ? '' : String(url).slice(hashIdx);
  }
};

var localStorage = makeStorage(false);
var sessionStorage = makeStorage(false);

var docElements = {
  'sm-header': makeEl('header'),
  'sm-stage-root': makeEl('main'),
  'sm-toast-wrap': makeEl('div')
};

var document = {
  readyState: 'complete',
  activeElement: null,
  documentElement: makeEl('html'),
  body: makeEl('body'),
  getElementById: function (id) { return docElements[id] || null; },
  createElement: function (tag) { return makeEl(tag); },
  addEventListener: function () {},
  removeEventListener: function () {},
  querySelector: function () { return null; },
  querySelectorAll: function () { return []; }
};

var window = {
  location: {
    protocol: 'file:',
    host: '',
    pathname: '/ui/shell/index.html',
    search: '',
    hash: ''
  },
  history: historyObj,
  document: document,
  localStorage: localStorage,
  sessionStorage: sessionStorage,
  setTimeout: setTimeout,
  clearTimeout: clearTimeout,
  addEventListener: function () {},
  removeEventListener: function () {},
  requestAnimationFrame: function (fn) { return setTimeout(fn, 16); },
  cancelAnimationFrame: clearTimeout
};
this.window = window;

/* ---------- Mock WebSocket ---------- */
var wsInstances = [];
function MockWebSocket(url) {
  this.url = url;
  this.readyState = 0; /* CONNECTING */
  this.binaryType = 'arraybuffer';
  this.sentJson = [];
  this.sentBinary = [];
  this.onopen = null;
  this.onmessage = null;
  this.onerror = null;
  this.onclose = null;
  this.closedCode = null;
  wsInstances.push(this);
}
MockWebSocket.prototype.send = function (data) {
  if (typeof data === 'string') {
    this.sentJson.push(JSON.parse(data));
  } else {
    this.sentBinary.push(data);
  }
};
MockWebSocket.prototype.close = function (code) {
  this.closedCode = code || 1000;
  this.readyState = 3;
};
MockWebSocket.prototype._open = function () {
  this.readyState = 1;
  if (this.onopen) this.onopen();
};
MockWebSocket.prototype._recvJson = function (obj) {
  if (this.onmessage) this.onmessage({ data: JSON.stringify(obj) });
};
MockWebSocket.prototype._recvBinary = function (buf) {
  if (this.onmessage) this.onmessage({ data: buf });
};
MockWebSocket.prototype._close = function (code) {
  this.readyState = 3;
  if (this.onclose) this.onclose({ code: code });
};
MockWebSocket.prototype._error = function () {
  if (this.onerror) this.onerror({});
};
var WebSocket = MockWebSocket;
window.WebSocket = MockWebSocket;

/* ---------- 1. Load all 15 scripts in exact index.html order ---------- */
var loadOrder = [
  'ui/shell/synths.js',
  'ui/shell/transport.js',
  'ui/shell/store.js',
  'ui/components/dom.js',
  'ui/components/curves.js',
  'ui/components/knob.js',
  'ui/components/part-strip.js',
  'ui/components/mod-matrix.js',
  'ui/components/midi-learn.js',
  'ui/components/broadcast-bar.js',
  'ui/components/patch-bar.js',
  'ui/components/utility-tabs.js',
  'ui/stages/custom-grid.js',
  'ui/stages/xl7-hardware-map.js',
  'ui/shell/app.js'
];

for (var li = 0; li < loadOrder.length; li++) {
  load(loadOrder[li]);
}

var SM = window.SynthMod;
assert(SM && typeof SM.createStore === 'function', 'SM.createStore loaded');
assert(SM.THEMES && SM.THEMES.length === 4, '4 themes loaded');
assert(SM.SYNTHS && SM.SYNTHS.xl7 && SM.SYNTHS.p2000 && SM.SYNTHS.m1000, '3-synth triad loaded');
assert(typeof SM.Stages.get('custom_grid') === 'function', 'custom_grid stage registered');
assert(typeof SM.Stages.get('xl7_hardware_map') === 'function', 'xl7_hardware_map stage registered');
assert(typeof SM.Components.renderUtilityHtml === 'function', 'utility-tabs loaded');
assert(docElements['sm-header'].innerHTML.indexOf('SynthMod') !== -1, 'app.js booted header');

/* ---------- 2. Offline U1 Demo Mode across 4 themes x 3 synths ---------- */
var demoStore = SM.createStore();
assertEq(demoStore.getDiagnostics().mode, 'Demo', 'default mode is Demo');
assertEq(demoStore.getDiagnostics().wsStatus, 'offline', 'default wsStatus is offline');
assertEq(wsInstances.length, 0, 'no WS created in file:// offline mode');

var themes = ['braun', 'swiss', 'console', 'fluid'];
var synths = ['xl7', 'p2000', 'm1000'];

for (var ti = 0; ti < themes.length; ti++) {
  demoStore.setTheme(themes[ti]);
  assertEq(demoStore.getTheme(), themes[ti], 'theme set to ' + themes[ti]);
  for (var si = 0; si < synths.length; si++) {
    var sid = synths[si];
    demoStore.selectSynth(sid);
    assertEq(demoStore.getSynth().id, sid, 'synth set to ' + sid);

    demoStore.setLayout('hardware_map');
    if (sid === 'xl7') {
      assertEq(demoStore.getLayout(), 'hardware_map', 'xl7 allows hardware_map');
      var xl7Host = makeEl('div');
      var xl7Stage = SM.Stages.get('xl7_hardware_map')();
      xl7Stage.mount(xl7Host, demoStore);
      assert(xl7Host.innerHTML.length > 100, 'xl7_hardware_map renders for ' + themes[ti]);
      xl7Stage.unmount();
    } else {
      assertEq(demoStore.getLayout(), 'custom_grid', sid + ' falls back to custom_grid');
    }

    var cgHost = makeEl('div');
    var cgStage = SM.Stages.get('custom_grid')();
    cgStage.mount(cgHost, demoStore);
    assert(cgHost.innerHTML.length > 100, 'custom_grid renders for ' + sid + '/' + themes[ti]);
    cgStage.unmount();

    demoStore.setUtilityTab('patches');
    assert(SM.Components.renderUtilityHtml(demoStore, {}).indexOf('sm-util-patch-card') !== -1, 'patches tab renders');
    demoStore.setUtilityTab('synths');
    var synthsHtml = SM.Components.renderUtilityHtml(demoStore, {});
    assert(synthsHtml.indexOf('soft_thru:') !== -1, 'synths tab shows soft_thru pill');
    assert(synthsHtml.indexOf('daw_ownership:') !== -1, 'synths tab shows daw_ownership pill');
    assert(synthsHtml.indexOf('data-sm-follow-toggle') !== -1, 'synths tab shows Follow/Pin toggle');
    demoStore.setUtilityTab('diagnostics');
    var diagHtml = SM.Components.renderUtilityHtml(demoStore, {});
    assert(diagHtml.indexOf('#token=') !== -1, 'diagnostics tab shows #token= note');
    assert(diagHtml.indexOf('data-sm-diag-clear-token') !== -1, 'diagnostics tab shows Clear Token button');
    assert(diagHtml.indexOf('Round-Trip OK') !== -1, 'diagnostics tab shows 0x53 round-trip OK');
  }
}

/* Undo / A-B / Mutate / Save / Rename in Demo Mode */
demoStore.selectSynth('xl7');
demoStore.selectPatch('xl7-acid-sweep');
var origCutoff = demoStore.getParamValue(0);
demoStore.beginGesture(1, 0);
demoStore.setParam(1, 0, 100);
demoStore.endGesture(1, 0, 100);
assertEq(demoStore.getParamValue(0), 100, 'setParam/endGesture updates cutoff');
assertEq(demoStore.getPatchState().dirty, true, 'patch marked dirty');

demoStore.switchAB('B');
assertEq(demoStore.getParamValue(0), origCutoff, 'B buffer independent from A');
demoStore.switchAB('A');
assertEq(demoStore.getParamValue(0), 100, 'A buffer preserved');

demoStore.renameControl(0, 'Acid Bite');
assertEq(demoStore.getControlName(0), 'Acid Bite', 'renameControl updates label');
assertEq(demoStore.getLastBroadcast().label, 'Acid Bite', 'broadcast logged');
demoStore.undo();
assertEq(demoStore.getControlName(0), 'Cutoff', 'undo restores label');
demoStore.undo();
assertEq(demoStore.getParamValue(0), origCutoff, 'undo restores value');

var atkBefore = demoStore.getParamValue(2);
var relBefore = demoStore.getParamValue(5);
var lvlBefore = demoStore.getParamValue(7);
demoStore.mutatePatch();
assertEq(demoStore.getParamValue(2), atkBefore, 'mutate skips attack');
assertEq(demoStore.getParamValue(5), relBefore, 'mutate skips release');
assertEq(demoStore.getParamValue(7), lvlBefore, 'mutate skips level');

demoStore.savePatch({ name: 'Saved Acid', tags: ['Acid', 'Bass'], asCopy: true });
assertEq(demoStore.getPatchState().patchName, 'Saved Acid', 'savePatch copy sets name');
assertEq(demoStore.getPatchState().dirty, false, 'savePatch clears dirty');

/* ---------- 3. 0x53 Binary Codec Signed & Unsigned Round-Trips ---------- */
var uBuf = demoStore.encodeFrame0x53(1, 3, 10, 50000, { min: 0 });
assertEq(uBuf.byteLength, 12, 'unsigned 0x53 is 12 bytes');
var uDec = demoStore.decodeFrame0x53(uBuf, { min: 0 });
assertEq(uDec.magic, 0x53, 'magic 0x53');
assertEq(uDec.frameType, 0x01, 'frameType 0x01');
assertEq(uDec.instSlot, 1, 'instSlot 1');
assertEq(uDec.part, 3, 'part 3');
assertEq(uDec.paramIndex, 10, 'paramIndex 10');
assertEq(uDec.value, 50000, 'unsigned u16_le round-trip 50000');

var sBuf = demoStore.encodeFrame0x53(0, 1, 4, -1, { min: -1, frameType: 0x02, rev: 77 });
var sDec = demoStore.decodeFrame0x53(sBuf, { min: -1 });
assertEq(sDec.frameType, 0x02, 'frameType 0x02');
assertEq(sDec.value, -1, 'signed i16_le round-trip -1');
assertEq(sDec.rev, 77, 'rev u32_le round-trip 77');

var sBuf2 = demoStore.encodeFrame0x53(2, 0, 5, -36, { min: -64, frameType: 0x03 });
var sDec2 = demoStore.decodeFrame0x53(sBuf2, { min: -64 });
assertEq(sDec2.frameType, 0x03, 'frameType 0x03');
assertEq(sDec2.value, -36, 'signed i16_le round-trip -36');

var unconfBuf = demoStore.encodeFrame0x53(0, 1, 0, 1, { min: 0, frameType: 0x04 });
var unconfDec = demoStore.decodeFrame0x53(unconfBuf, { min: 0 });
assertEq(unconfDec.frameType, 0x04, 'frameType 0x04');
assertEq(unconfDec.value, 1, 'unconfirmed flag round-trip');

/* Bad frames rejected */
assertEq(demoStore.decodeFrame0x53(new ArrayBuffer(11)), null, 'short frame rejected');
var badMagic = new ArrayBuffer(12);
new DataView(badMagic).setUint8(0, 0x54);
assertEq(demoStore.decodeFrame0x53(badMagic), null, 'bad magic rejected');
var badType = new ArrayBuffer(12);
new DataView(badType).setUint8(0, 0x53);
new DataView(badType).setUint8(1, 0x09);
assertEq(demoStore.decodeFrame0x53(badType), null, 'bad frameType rejected');

/* ---------- 4. #token= Extraction, Stripping & ?token= Rejection ---------- */
localStorage = makeStorage(false);
sessionStorage = makeStorage(false);
window.localStorage = localStorage;
window.sessionStorage = sessionStorage;
replaceStateCalls = [];
window.location.protocol = 'http:';
window.location.host = '127.0.0.1:48100';
window.location.pathname = '/screen/xl7';
window.location.search = '?token=MUST_IGNORE_QUERY';
window.location.hash = '#token=frag-secret-xyz';

wsInstances = [];
var pairedStore = SM.createStore();
assertEq(pairedStore.hasToken(), true, '#token= extracted');
assertEq(window.location.hash, '', '#token= stripped immediately');
assertEq(replaceStateCalls.length, 1, 'history.replaceState called once');
assertEq(replaceStateCalls[0], '/screen/xl7?token=MUST_IGNORE_QUERY', 'replaceState removed hash only');
assertEq(sessionStorage.getItem('synthmod.hub.token'), 'frag-secret-xyz', 'stored in sessionStorage');
assertEq(localStorage.getItem('synthmod.hub.token'), 'frag-secret-xyz', 'stored in localStorage');
assertEq(wsInstances.length, 1, 'auto-connected on /screen/xl7');
assertEq(wsInstances[0].url, 'ws://127.0.0.1:48100/v1/ws', 'resolved same-origin /v1/ws');
assertEq(pairedStore.isFollowMode(), false, '/screen/xl7 defaults Pinned');

/* Verify ?token= alone is NOT accepted when storage is empty */
pairedStore.clearPairingToken();
localStorage = makeStorage(false);
sessionStorage = makeStorage(false);
window.localStorage = localStorage;
window.sessionStorage = sessionStorage;
window.location.pathname = '/shell/';
window.location.search = '?token=EVIL_QUERY_TOKEN';
window.location.hash = '';
wsInstances = [];
var queryOnlyStore = SM.createStore();
assertEq(queryOnlyStore.hasToken(), false, '?token= query param strictly ignored');
assertEq(wsInstances.length, 0, 'no auto-connect on /shell/ without token');

/* Verify ?demo=1 forces offline even on /screen/follow */
window.location.pathname = '/screen/follow';
window.location.search = '?demo=1';
window.location.hash = '#token=tok-demo-skip';
var forcedDemoStore = SM.createStore();
assertEq(forcedDemoStore.resolveWsUrl(), null, '?demo=1 disables auto WS');
assertEq(forcedDemoStore.isFollowMode(), true, '/screen/follow defaults Follow mode');
assertEq(wsInstances.length, 0, '?demo=1 creates zero WS');

/* Verify private-browsing throwing storage never crashes */
localStorage = makeStorage(true);
sessionStorage = makeStorage(true);
window.localStorage = localStorage;
window.sessionStorage = sessionStorage;
window.location.pathname = '/shell/';
window.location.search = '';
window.location.hash = '#token=mem-only-token';
var privStore = SM.createStore();
assertEq(privStore.hasToken(), true, 'token preserved in memory when storage throws');
privStore.setTheme('swiss');
assertEq(privStore.getTheme(), 'swiss', 'theme works when storage throws');

/* ---------- 5. Full Mocked WebSocket U2 Protocol Lifecycle ---------- */
localStorage = makeStorage(false);
sessionStorage = makeStorage(false);
window.localStorage = localStorage;
window.sessionStorage = sessionStorage;
window.location.protocol = 'http:';
window.location.host = '127.0.0.1:48100';
window.location.pathname = '/screen/follow';
window.location.search = '';
window.location.hash = '#token=live-test-token';
wsInstances = [];
activeTimers = {};

var liveStore = SM.createStore();
assertEq(wsInstances.length, 1, 'live WS created');
var sock = wsInstances[0];
assertEq(sock.url, 'ws://127.0.0.1:48100/v1/ws', 'live WS URL correct');

/* onopen -> hello */
sock._open();
assertEq(sock.sentJson.length, 1, 'hello sent on open');
assertEq(sock.sentJson[0].v, '0.1', 'hello v=0.1');
assertEq(sock.sentJson[0].type, 'hello', 'hello type');
assertEq(sock.sentJson[0].client_kind, 'screen', 'hello client_kind=screen');
assertEq(sock.sentJson[0].client_name, 'PatchScreen UI', 'hello client_name');
assertEq(sock.sentJson[0].token, 'live-test-token', 'hello includes #token= secret');

/* welcome -> subscribe */
sock._recvJson({
  v: '0.1',
  type: 'welcome',
  hub_id: 'hub-test-1',
  client_id: 'c-42',
  ui_bundle_hash: 'sha256:abc123',
  soft_thru: 'auto',
  instruments: [
    { inst_id: 'xl7-main', inst_slot: 0, profile_id: 'emu.xl7_command_station', schema_hash: 'sha256:s1', display_name: 'E-MU XL-7', two_way: true, online: true },
    { inst_id: 'm1000-rack', inst_slot: 2, profile_id: 'oberheim.matrix1000', schema_hash: 'sha256:s2', display_name: 'Matrix-1000', two_way: false, online: true }
  ]
});
assertEq(liveStore.getDiagnostics().mode, 'Live Hub', 'mode is Live Hub after welcome');
assertEq(liveStore.getUiBundleHash(), 'sha256:abc123', 'ui_bundle_hash tracked');
assertEq(liveStore.getSoftThru(), 'auto', 'soft_thru tracked');
assertEq(sock.sentJson.length, 2, 'subscribe sent after welcome');
assertEq(sock.sentJson[1].type, 'subscribe', 'second frame is subscribe');
assertEq(sock.sentJson[1].inst_id, 'xl7-main', 'subscribe resolved xl7-main');
assertEq(sock.sentJson[1].parts, 'all', 'subscribe parts=all');
assertEq(sock.sentJson[1].follow_hw_touch, true, 'subscribe follow_hw_touch=true');

/* state_snapshot -> typed arrays hydration */
liveStore.setParamMeta(4, { min: -1, max: 255, signed: true });
liveStore.setParamMeta(10, { min: 0, max: 65535, signed: false });
sock._recvJson({
  v: '0.1',
  type: 'state_snapshot',
  inst_id: 'xl7-main',
  inst_slot: 0,
  schema_hash: 'sha256:s1',
  rev: 482,
  confirmed: true,
  transport_playing: false,
  active_presets: { '1': { name: 'Acid Bass 04', category: 'Bass' } },
  daw_ownership: { '1': { client_id: 'c-99', label: 'Logic: XL-7' } },
  values: { '0': { '4': -1 }, '1': { '0': 84, '10': 50000 } },
  hw_ghost_values: { '1': { '0': 64 } }
});
assertEq(liveStore.getParamValue(0), 84, 'hydrated part 1 cutoff');
assertEq(liveStore.getParamValue(10), 50000, 'hydrated wide unsigned value 50000');
assertEq(liveStore.values[liveStore.getDenseOffset(0, 4)], -1, 'hydrated part 0 signed -1 without clobbering');
assertEq(liveStore.getGhostValue(0, 1), 64, 'hydrated ghost value 64');
assertEq(liveStore.getPatchState().patchName, 'Acid Bass 04', 'active preset name hydrated');
assertEq(liveStore.dawOwnership.owner, 'Logic: XL-7', 'dawOwnership hydrated');
assertEq(liveStore.dawOwnership.locked, true, 'dawOwnership locked=true');

/* gesture_begin -> 0x01 -> gesture_end + 200 ms echo suppression */
var beforeJsonCount = sock.sentJson.length;
var beforeBinCount = sock.sentBinary.length;
liveStore.beginGesture(1, 0);
liveStore.setParam(1, 0, 95);
liveStore.endGesture(1, 0, 99);
assertEq(sock.sentJson[beforeJsonCount].type, 'gesture_begin', 'gesture_begin sent');
assertEq(sock.sentJson[beforeJsonCount + 1].type, 'gesture_end', 'gesture_end sent');
assertEq(sock.sentJson[beforeJsonCount + 1].final_value, 99, 'gesture_end final_value=99');
assert(sock.sentBinary.length > beforeBinCount, '0x01 binary frame sent');

/* Echo delta inside 200 ms window must be suppressed */
var echoFrame = liveStore.encodeFrame0x53(0, 1, 0, 42, { min: 0, frameType: 0x02, rev: 483 });
sock._recvBinary(echoFrame);
assertEq(liveStore.getParamValue(0), 99, '0x02 echo suppressed within 200 ms');

/* After 201 ms, 0x02 delta must apply */
advanceTime(250);
var freshFrame = liveStore.encodeFrame0x53(0, 1, 0, 42, { min: 0, frameType: 0x02, rev: 484 });
sock._recvBinary(freshFrame);
assertEq(liveStore.getParamValue(0), 42, '0x02 delta applied after 200 ms window');

/* Signed 0x02 & wide unsigned 0x02 */
var negDelta = liveStore.encodeFrame0x53(0, 0, 4, -12, { min: -1, frameType: 0x02, rev: 485 });
sock._recvBinary(negDelta);
assertEq(liveStore.values[liveStore.getDenseOffset(0, 4)], -12, 'signed 0x02 decoded with paramMeta');

var wideDelta = liveStore.encodeFrame0x53(0, 1, 10, 50000, { min: 0, frameType: 0x02, rev: 486 });
sock._recvBinary(wideDelta);
assertEq(liveStore.getParamValue(10), 50000, 'unsigned 0x02 decoded wide 50000');

/* 0x03 hw_knob_ghost & 0x04 param_unconfirmed */
sock._recvBinary(liveStore.encodeFrame0x53(0, 1, 0, 77, { min: 0, frameType: 0x03 }));
assertEq(liveStore.getGhostValue(0, 1), 77, '0x03 ghost updated');
sock._recvBinary(liveStore.encodeFrame0x53(0, 1, 0, 1, { min: 0, frameType: 0x04 }));
assertEq(liveStore.isUnconfirmed(0, 1), true, '0x04 unconfirmed updated');

/* hw_activity Follow mode: ignore DAW, debounce 500 ms, drag lockout */
sock._recvJson({ v: '0.1', type: 'hw_activity', inst_id: 'm1000-rack', inst_slot: 2, part: 1, kind: 'knob', origin: 'daw', ts_ms: fakeNow });
assertEq(liveStore.getSynth().id, 'xl7', 'DAW hw_activity never hijacks synth');

liveStore.beginGesture(1, 0);
sock._recvJson({ v: '0.1', type: 'hw_activity', inst_id: 'm1000-rack', inst_slot: 2, part: 1, kind: 'knob', origin: 'synth_hw', ts_ms: fakeNow });
assertEq(liveStore.getSynth().id, 'xl7', 'active drag suspends Follow switch');
liveStore.endGesture(1, 0, 42);

sock._recvJson({ v: '0.1', type: 'hw_activity', inst_id: 'm1000-rack', inst_slot: 2, part: 1, kind: 'knob', origin: 'synth_hw', ts_ms: fakeNow });
assertEq(liveStore.getSynth().id, 'm1000', 'hw_activity switches synth in Follow mode');

/* Debounced within 500 ms */
advanceTime(200);
sock._recvJson({ v: '0.1', type: 'hw_activity', inst_id: 'xl7-main', inst_slot: 0, part: 1, kind: 'knob', origin: 'synth_hw', ts_ms: fakeNow });
assertEq(liveStore.getSynth().id, 'm1000', 'Follow switch debounced within 500 ms');

/* Allowed after >= 500 ms */
advanceTime(400);
sock._recvJson({ v: '0.1', type: 'hw_activity', inst_id: 'xl7-main', inst_slot: 0, part: 1, kind: 'knob', origin: 'synth_hw', ts_ms: fakeNow });
assertEq(liveStore.getSynth().id, 'xl7', 'Follow switch executes after 500 ms debounce');

/* preset_search / preset_results / preset_audition / snapshot_push / control_rename */
liveStore.searchPresets('acid', 'Bass', 25);
assertEq(sock.sentJson[sock.sentJson.length - 1].type, 'preset_search', 'preset_search sent');
sock._recvJson({
  v: '0.1',
  type: 'preset_results',
  seq: 1,
  hits: [{ preset_id: 'p-1', name: '<script>alert(1)</script> Acid', category: 'Bass', source_bank: 'ROM', tags: ['Acid'] }]
});
assertEq(liveStore.getPresetResults().length, 1, 'preset_results stored');
liveStore.setUtilityTab('patches');
var xssCheck = SM.Components.renderUtilityHtml(liveStore, {});
assert(xssCheck.indexOf('<script>') === -1, 'XSS escaped in preset_results');
assert(xssCheck.indexOf('&lt;script&gt;') !== -1, 'HTML entities escaped properly');

liveStore.auditionPreset('p-1', 1);
assertEq(sock.sentJson[sock.sentJson.length - 1].type, 'preset_audition', 'preset_audition sent');

liveStore.pushSnapshot();
assertEq(sock.sentJson[sock.sentJson.length - 1].type, 'snapshot_push', 'snapshot_push sent');

liveStore.renameControl(0, 'Z-Sweep');
assertEq(sock.sentJson[sock.sentJson.length - 1].type, 'control_rename', 'control_rename broadcast sent');
assertEq(sock.sentJson[sock.sentJson.length - 1].label, 'Z-Sweep', 'control_rename label matches');

/* Inbound remote control_rename */
sock._recvJson({ v: '0.1', type: 'control_rename', inst_id: 'xl7-main', part: 1, param_index: 1, label: 'Bite Q' });
assertEq(liveStore.getControlName(1), 'Bite Q', 'remote control_rename applied');

/* recall_progress + cancel + recall_result */
sock._recvJson({
  v: '0.1',
  type: 'recall_progress',
  seq: 19,
  inst_id: 'xl7-main',
  tier: 'tier2b_scratch_slots',
  parts_done: 3,
  parts_total: 16,
  bytes_sent: 4881,
  eta_ms: 22368,
  cancelable: true
});
liveStore.setUtilityTab('synths');
var recallHtml = SM.Components.renderUtilityHtml(liveStore, {});
assert(recallHtml.indexOf('3 / 16 parts') !== -1, 'recall_progress rendered in Synths tab');
assert(recallHtml.indexOf('data-sm-recall-cancel') !== -1, 'recall cancel button rendered');
liveStore.cancelRecall();
assertEq(sock.sentJson[sock.sentJson.length - 1].type, 'recall_cancel', 'recall_cancel sent');
assertEq(sock.sentJson[sock.sentJson.length - 1].target_seq, 19, 'recall_cancel targets seq 19');
sock._recvJson({ v: '0.1', type: 'recall_result', seq: 19, status: 'canceled', bytes_sent: 4881 });
assertEq(liveStore.getRecallProgress(), null, 'recall_result clears progress');

/* error toast */
sock._recvJson({ v: '0.1', type: 'error', code: 'GESTURE_LOCKED', message: 'Locked by peer', recoverable: true });
assert(liveStore.getToast().message.indexOf('GESTURE_LOCKED') !== -1, 'error surfaced as toast');

/* Exponential reconnect backoff on unexpected close */
scheduledDelays = [];
sock._close(1006);
assertEq(liveStore.getDiagnostics().wsStatus, 'reconnecting', 'unexpected close enters reconnecting');
assertEq(liveStore.getDiagnostics().mode, 'Demo', 'falls back to Demo while reconnecting');
assertEq(lastScheduledDelay, 500, 'first reconnect delay 500 ms');
advanceTime(500);
assertEq(wsInstances.length, 2, 'reconnect spawned new WS');
wsInstances[1]._close(1006);
assertEq(lastScheduledDelay, 1000, 'second reconnect delay doubled to 1000 ms');

/* 4401 close stops reconnect loop */
advanceTime(1000);
assertEq(wsInstances.length, 3, 'third WS created');
wsInstances[2]._close(4401);
assertEq(liveStore.getDiagnostics().wsStatus, 'unauthorized', '4401 sets unauthorized');
advanceTime(30000);
assertEq(wsInstances.length, 3, '4401 does NOT auto-reconnect');

/* ---------- 6. Official Beta Roster & Storage Summaries ---------- */
var betaIds = ['xl7', 'p2000', 'm1000', 'jv1080', 'blofeld', 'rev2', 'tx81z'];
for (var bi = 0; bi < betaIds.length; bi++) {
  var bid = betaIds[bi];
  var bdef = SM.SYNTHS[bid];
  assert(Boolean(bdef), 'synth present in SM.SYNTHS: ' + bid);
  assert(bdef.storage && bdef.storage.tier && bdef.storage.tier !== 'none', bid + ' has storage summary');
  assert(Array.isArray(bdef.storage.banks) && bdef.storage.banks.length >= 2, bid + ' has banks');
  assertEq(bdef.storage.verification, 'official_beta', bid + ' verification is official_beta');
}
assertEq(SM.SYNTHS.xl7.storage.tier, 'slot_read_write_with_names', 'xl7 tier S3');
assertEq(SM.SYNTHS.xl7.storage.supports_fast_name_scan, true, 'xl7 supports fast name scan');
assertEq(SM.SYNTHS.xl7.storage.banks[3].id, 'user_3', 'xl7 has user_3 bank');
assertEq(SM.SYNTHS.xl7.storage.banks[3].reserved_slots[0][0], 112, 'xl7 user_3 reserved start 112');
assertEq(SM.SYNTHS.xl7.storage.banks[3].reserved_slots[0][1], 127, 'xl7 user_3 reserved end 127');
assertEq(SM.SYNTHS.xl7.storage.banks[4].writable, false, 'xl7 rom_14 read-only');
assertEq(SM.SYNTHS.p2000.storage.tier, 'slot_read_write_with_names', 'p2000 tier S3');
assertEq(SM.SYNTHS.m1000.storage.tier, 'slot_read_write', 'm1000 tier S2');
assertEq(SM.SYNTHS.jv1080.storage.tier, 'slot_read_write_with_names', 'jv1080 tier S3');
assertEq(SM.SYNTHS.blofeld.storage.tier, 'slot_read_write', 'blofeld tier S2');
assertEq(SM.SYNTHS.rev2.storage.tier, 'slot_read_write', 'rev2 tier S2');
assertEq(SM.SYNTHS.tx81z.storage.tier, 'bank_container', 'tx81z tier S2-Bank');

/* Verify new beta synths render cleanly in custom_grid & utility tabs */
var extraSynths = ['jv1080', 'blofeld', 'rev2', 'tx81z'];
for (var ei = 0; ei < extraSynths.length; ei++) {
  var esid = extraSynths[ei];
  demoStore.selectSynth(esid);
  var eHost = makeEl('div');
  var eStage = SM.Stages.get('custom_grid')();
  eStage.mount(eHost, demoStore);
  assert(eHost.innerHTML.length > 100, 'custom_grid renders for ' + esid);
  eStage.unmount();
  demoStore.setUtilityTab('patches');
  assert(SM.Components.renderUtilityHtml(demoStore, { patchSubTab: 'hw' }).indexOf('Synth Memory (Experimental)') !== -1, esid + ' HW tab renders');
}

/* ---------- 7. Synth Settings Validation ---------- */
demoStore.selectSynth('xl7');
assertEq(demoStore.updateSynthSettings({ sysex_device_id: -1 }).ok, false, 'sysex_device_id rejects -1');
assertEq(demoStore.updateSynthSettings({ sysex_device_id: 127 }).ok, false, 'sysex_device_id rejects 127');
assertEq(demoStore.updateSynthSettings({ sysex_device_id: 12.5 }).ok, false, 'sysex_device_id rejects float');
assertEq(demoStore.updateSynthSettings({ soft_thru: 'invalid' }).ok, false, 'soft_thru rejects invalid');
assertEq(demoStore.updateSynthSettings({ sysex_device_id: 0 }).ok, true, 'sysex_device_id accepts 0');
assertEq(demoStore.updateSynthSettings({ sysex_device_id: 126 }).ok, true, 'sysex_device_id accepts 126');
var setOk = demoStore.updateSynthSettings({ sysex_device_id: 17, soft_thru: 'off', packet_delay_ms: 9999, experimental_hw_write: false });
assertEq(setOk.ok, true, 'valid settings update succeeds');
assertEq(demoStore.getSynthSettings().sysex_device_id, 17, 'sysex_device_id persisted');
assertEq(demoStore.getSynthSettings().soft_thru, 'off', 'soft_thru persisted');
assertEq(demoStore.getSynthSettings().packet_delay_ms, 2000, 'packet_delay_ms clamped to 2000');
assertEq(demoStore.getSynthSettings().experimental_hw_write, false, 'experimental_hw_write false');

/* ---------- 8. Software Patch Delete & Export/Import JSON Round-Trip ---------- */
demoStore.selectPatch('xl7-acid-sweep');
assertEq(demoStore.deletePatch('xl7-acid-sweep').ok, false, 'factory patch delete blocked');
demoStore.savePatch({ name: '<img src=x> Export Test', tags: ['Warm', 'Bass'], asCopy: true });
var copyId = demoStore.getPatchState().patchId;
var exportStr = demoStore.exportBackup();
assert(exportStr.indexOf('synthmod.backup/v1') !== -1, 'export contains schema');
assertEq(demoStore.deletePatch(copyId).ok, true, 'user copy deleted');
assertEq(demoStore.importBackup('not json').ok, false, 'invalid JSON rejected');
assertEq(demoStore.importBackup('{"schema":"bad/v0"}').ok, false, 'bad schema rejected');
var impRes = demoStore.importBackup(exportStr);
assertEq(impRes.ok, true, 'valid backup imported');
assert(impRes.imported_patches >= 1, 'at least 1 patch imported');
demoStore.setUtilityTab('patches');
var impHtml = SM.Components.renderUtilityHtml(demoStore, {});
assert(impHtml.indexOf('<img src=x>') === -1, 'XSS escaped in imported patch name');
assert(impHtml.indexOf('&lt;img src=x&gt;') !== -1, 'HTML entities escaped in imported patch name');
assert(impHtml.indexOf('data-sm-util-delete=') !== -1, 'Delete button shown on user copy');
assert(impHtml.indexOf('data-sm-export-json=') !== -1, 'Export JSON button shown');
assert(impHtml.indexOf('data-sm-import-toggle=') !== -1, 'Import JSON button shown');

/* ---------- 9. Demo Hardware Memory: Scan / Pull / Dry-Run / Guard / Write / Restore ---------- */
demoStore.selectSynth('xl7');
var stInfo = demoStore.getHwStorageInfo();
assertEq(stInfo.tier, 'slot_read_write_with_names', 'xl7 storage info tier');
var u0Slots = demoStore.getHwSlots('user_0');
assertEq(u0Slots.slots.length, 128, 'xl7 user_0 has 128 slots');
var scanRes = demoStore.scanHwBank('user_0', 'names');
assertEq(scanRes.ok, true, 'scanHwBank ok');
assertEq(scanRes.scanned, 128, 'scanHwBank scanned 128 slots');
var origSlot0Name = u0Slots.slots[0].name;

var pullRes = demoStore.pullHwSlot('user_0', 0, true);
assertEq(pullRes.ok, true, 'pullHwSlot ok');
assertEq(demoStore.getPatchState().hwSyncState, 'synced', 'hwSyncState synced after pull');
assert(demoStore.getPatchState().hwLink !== null, 'hwLink populated after pull');

/* Editing flips sync state to local_ahead */
demoStore.beginGesture(1, 0);
demoStore.setParam(1, 0, 111);
demoStore.endGesture(1, 0, 111);
assertEq(demoStore.getPatchState().hwSyncState, 'local_ahead', 'hwSyncState local_ahead after edit');

/* Blocked while experimental_hw_write is OFF */
var drOff = demoStore.previewHwWrite({ bank_id: 'user_0', slot: 0, name: 'Too Long Patch Name 12345' });
assertEq(drOff.blocked, true, 'dry-run blocked when hw write off');
assertEq(drOff.code, 'HARDWARE_WRITE_DISABLED', 'dry-run code HARDWARE_WRITE_DISABLED');
assert(drOff.warnings.length >= 1, 'dry-run reports truncation/protect warnings');
assertEq(demoStore.writeHwSlot({ bank_id: 'user_0', slot: 0 }).code, 'HARDWARE_WRITE_DISABLED', 'live write blocked when disabled');

/* Blocked on Read-Only ROM & Reserved Tier 2B slots */
demoStore.updateSynthSettings({ experimental_hw_write: true });
assertEq(demoStore.previewHwWrite({ bank_id: 'rom_14', slot: 0 }).code, 'SLOT_READ_ONLY', 'ROM preview blocked');
assertEq(demoStore.writeHwSlot({ bank_id: 'rom_14', slot: 0 }).code, 'SLOT_READ_ONLY', 'ROM write blocked');
assertEq(demoStore.previewHwWrite({ bank_id: 'user_3', slot: 112 }).code, 'SLOT_READ_ONLY', 'reserved slot 112 preview blocked');
assertEq(demoStore.writeHwSlot({ bank_id: 'user_3', slot: 127 }).code, 'SLOT_READ_ONLY', 'reserved slot 127 write blocked');

/* Allowed write creates automatic backup & truncates name */
var drOn = demoStore.previewHwWrite({ bank_id: 'user_0', slot: 0, name: 'Super Long Patch Name XYZ' });
assertEq(drOn.blocked, false, 'dry-run unblocked on writable slot when enabled');
assertEq(drOn.next_hw_name.length, 16, 'dry-run truncates name to 16');
var wRes = demoStore.writeHwSlot({ bank_id: 'user_0', slot: 0, name: 'Super Long Patch Name XYZ' });
assertEq(wRes.ok, true, 'writeHwSlot succeeds');
assertEq(wRes.written, true, 'written=true');
assertEq(wRes.hw_name.length, 16, 'written hw_name truncated to 16');
assertEq(demoStore.getPatchState().hwSyncState, 'synced', 'hwSyncState synced after write');
assert(Boolean(wRes.backup_id), 'backup_id returned');

/* Restore Backup reverts hardware slot name */
var rRes = demoStore.restoreHwBackup(wRes.backup_id);
assertEq(rRes.ok, true, 'restoreHwBackup succeeds');
assertEq(demoStore.getHwSlots('user_0').slots[0].name, origSlot0Name, 'restoreHwBackup restored original slot name');

/* TX81Z bank_container dry-run estimate */
demoStore.selectSynth('tx81z');
var txDr = demoStore.previewHwWrite({ bank_id: 'internal', slot: 5, name: 'FM Bass' });
assertEq(txDr.bytes_to_send, 4096, 'tx81z bank_container estimates 4096 bytes');

/* UI assertions: PatchBar sync pill + Save-to-Synth popover + HW sub-tab + Settings card */
demoStore.selectSynth('xl7');
var pbHtml = SM.Components.renderPatchBarHtml(demoStore, { saveOpen: true, saveToHw: true, saveHwBankId: 'user_3', saveHwSlot: 112 });
assert(pbHtml.indexOf('sm-hw-sync-pill') !== -1, 'PatchBar renders sync pill');
assert(pbHtml.indexOf('Also save to synth (Experimental)') !== -1, 'Save popover has opt-in HW write toggle');
assert(pbHtml.indexOf('Reserved (Tier 2B)') !== -1, 'Save popover blocks reserved slot 112');
assert(pbHtml.indexOf('data-sm-save-dry-run') !== -1, 'Save popover has Dry-Run Preview button');

var pbRomHtml = SM.Components.renderPatchBarHtml(demoStore, { saveOpen: true, saveToHw: true, saveHwBankId: 'rom_14', saveHwSlot: 0 });
assert(pbRomHtml.indexOf('Read-Only ROM') !== -1, 'Save popover blocks ROM bank');

demoStore.setUtilityTab('patches');
var hwTabHtml = SM.Components.renderUtilityHtml(demoStore, { patchSubTab: 'hw', hwBankId: 'user_3', hwShowAllSlots: true });
assert(hwTabHtml.indexOf('Software Library') !== -1, 'Patches tab has Software Library sub-tab');
assert(hwTabHtml.indexOf('Synth Memory (Experimental)') !== -1, 'Patches tab has Synth Memory sub-tab');
assert(hwTabHtml.indexOf('Official Beta') !== -1, 'HW sub-tab shows verification tier badge');
assert(hwTabHtml.indexOf('Reserved (Tier 2B)') !== -1, 'HW sub-tab marks reserved slots');
assert(hwTabHtml.indexOf('Pull &amp; Edit') !== -1, 'HW sub-tab has Pull & Edit button');
assert(hwTabHtml.indexOf('Restore Backup') !== -1, 'HW sub-tab has Restore Backup button');

var noHwStore = {
  getSynth: function () { return { id: 's0', shortName: 'S0', badge: '' }; },
  getPatchState: function () { return { patches: [], patchId: '', hwSyncState: 'unlinked' }; },
  getUtilityTab: function () { return 'patches'; },
  getHwStorageInfo: function () { return { tier: 'none', banks: [] }; }
};
var noHwHtml = SM.Components.renderUtilityHtml(noHwStore, { patchSubTab: 'hw' });
assert(noHwHtml.indexOf('data-sm-patch-subtab=') === -1, 'sub-tab switcher auto-hidden when tier is none');

demoStore.setUtilityTab('synths');
var settingsCardHtml = SM.Components.renderUtilityHtml(demoStore, {});
assert(settingsCardHtml.indexOf('data-sm-settings-dev-id') !== -1, 'Settings card has sysex_device_id');
assert(settingsCardHtml.indexOf('data-sm-settings-soft-thru') !== -1, 'Settings card has soft_thru');
assert(settingsCardHtml.indexOf('data-sm-settings-delay') !== -1, 'Settings card has packet_delay_ms');
assert(settingsCardHtml.indexOf('data-sm-settings-exp-write') !== -1, 'Settings card has experimental_hw_write');

/* ---------- 10. Transport HTTP Contract Tests ---------- */
var fetchCalls = [];
function makeSyncPromise(val, isErr) {
  return {
    then: function (onOk, onFail) {
      try {
        if (isErr) {
          return typeof onFail === 'function' ? makeSyncPromise(onFail(val), false) : makeSyncPromise(val, true);
        }
        var next = typeof onOk === 'function' ? onOk(val) : val;
        if (next && typeof next.then === 'function') return next;
        return makeSyncPromise(next, false);
      } catch (e) {
        return typeof onFail === 'function' ? makeSyncPromise(onFail(e), false) : makeSyncPromise(e, true);
      }
    }
  };
}
var mockFetchMode = 'ok';
var fetch = function (url, init) {
  fetchCalls.push({ url: url, init: init || {} });
  if (mockFetchMode === 'network') {
    return makeSyncPromise(new Error('offline'), true);
  }
  if (mockFetchMode === 'http403') {
    return makeSyncPromise({
      ok: false,
      status: 403,
      json: function () { return makeSyncPromise({ code: 'HARDWARE_WRITE_DISABLED', message: 'Disabled' }, false); }
    }, false);
  }
  return makeSyncPromise({
    ok: true,
    status: 200,
    json: function () { return makeSyncPromise({ ok: true, url: url }, false); }
  }, false);
};
window.fetch = fetch;

var tr = SM.Transport.createTransport({});
tr.connect({ mode: 'hub', hubUrl: 'http://127.0.0.1:48100', token: 'bearer-tok-1' });
var httpChecks = [
  { fn: function () { return tr.getHubInfo(); }, method: 'GET', path: '/v1/hub', auth: false },
  { fn: function () { return tr.listPatches('xl7', { q: 'acid', tag: 'Bass' }); }, method: 'GET', path: '/v1/instruments/xl7/patches?q=acid&tag=Bass', auth: true },
  { fn: function () { return tr.savePatch('xl7', { name: 'A' }); }, method: 'POST', path: '/v1/instruments/xl7/patches', auth: true },
  { fn: function () { return tr.getPatch('xl7', 'p-1'); }, method: 'GET', path: '/v1/instruments/xl7/patches/p-1', auth: true },
  { fn: function () { return tr.deletePatch('xl7', 'p-1'); }, method: 'DELETE', path: '/v1/instruments/xl7/patches/p-1', auth: true },
  { fn: function () { return tr.getSettings('xl7'); }, method: 'GET', path: '/v1/instruments/xl7/settings', auth: true },
  { fn: function () { return tr.putSettings('xl7', { sysex_device_id: 1 }); }, method: 'PUT', path: '/v1/instruments/xl7/settings', auth: true },
  { fn: function () { return tr.listConfigs('xl7'); }, method: 'GET', path: '/v1/instruments/xl7/configs', auth: true },
  { fn: function () { return tr.saveConfig('xl7', { name: 'C' }); }, method: 'POST', path: '/v1/instruments/xl7/configs', auth: true },
  { fn: function () { return tr.deleteConfig('xl7', 'c-1'); }, method: 'DELETE', path: '/v1/instruments/xl7/configs/c-1', auth: true },
  { fn: function () { return tr.exportBackup('xl7'); }, method: 'GET', path: '/v1/export?inst_id=xl7', auth: true },
  { fn: function () { return tr.importBackup({ schema: 'synthmod.backup/v1' }); }, method: 'POST', path: '/v1/import', auth: true },
  { fn: function () { return tr.getHwSlots('xl7', 'user_0'); }, method: 'GET', path: '/v1/instruments/xl7/hw/slots?bank_id=user_0', auth: true },
  { fn: function () { return tr.scanHw('xl7', { bank_id: 'user_0', mode: 'names' }); }, method: 'POST', path: '/v1/instruments/xl7/hw/scan', auth: true },
  { fn: function () { return tr.pullHwSlot('xl7', { bank_id: 'user_0', slot: 0 }); }, method: 'POST', path: '/v1/instruments/xl7/hw/pull', auth: true },
  { fn: function () { return tr.writeHwSlot('xl7', { preset_id: 'p-1', bank_id: 'user_0', slot: 0, dry_run: true }); }, method: 'POST', path: '/v1/instruments/xl7/hw/write', auth: true },
  { fn: function () { return tr.restoreHwBackup('xl7', { backup_id: 'bk-1', allow_hw_write: true }); }, method: 'POST', path: '/v1/instruments/xl7/hw/restore-backup', auth: true }
];
for (var hi = 0; hi < httpChecks.length; hi++) {
  var hc = httpChecks[hi];
  fetchCalls = [];
  var resObj = null;
  hc.fn().then(function (r) { resObj = r; });
  assertEq(fetchCalls.length, 1, hc.path + ' issued 1 fetch');
  assertEq(fetchCalls[0].url, 'http://127.0.0.1:48100' + hc.path, hc.path + ' URL exact');
  assertEq(fetchCalls[0].init.method, hc.method, hc.path + ' method ' + hc.method);
  if (hc.auth) {
    assertEq(fetchCalls[0].init.headers.Authorization, 'Bearer bearer-tok-1', hc.path + ' sends Bearer token');
  } else {
    assertEq(fetchCalls[0].init.headers.Authorization, undefined, hc.path + ' omits Authorization header');
  }
  assertEq(resObj && resObj.ok, true, hc.path + ' parsed JSON result');
}

/* Error response object mapping */
mockFetchMode = 'http403';
var err403 = null;
tr.writeHwSlot('xl7', { bank_id: 'user_0', slot: 0 }).then(function (r) { err403 = r; });
assertEq(err403.ok, false, 'HTTP 403 returns ok:false');
assertEq(err403.status, 403, 'HTTP 403 status preserved');
assertEq(err403.code, 'HARDWARE_WRITE_DISABLED', 'HTTP 403 code preserved');

mockFetchMode = 'network';
var errNet = null;
tr.listPatches('xl7').then(function (r) { errNet = r; });
assertEq(errNet.ok, false, 'network failure returns ok:false');
assertEq(errNet.code, 'NETWORK_ERROR', 'network failure code NETWORK_ERROR');
tr.disconnect();
delete window.fetch;
fetch = undefined;

/* ---------- 11. Real XL-7 Compiled Schema Binding & Wire Index Mapping (0..15 <-> 18..33) ---------- */
(function () {
  var origHash = window.location.hash;
  var origSearch = window.location.search;
  var origPath = window.location.pathname;
  window.location.protocol = 'http:';
  window.location.host = '127.0.0.1:48100';
  window.location.pathname = '/screen/xl7';
  window.location.search = '';
  window.location.hash = '#token=xl7-wire-test-token';
  wsInstances = [];
  activeTimers = {};

  var sStore = SM.createStore();
  assertEq(wsInstances.length, 1, 'schema test WS created');
  var sSock = wsInstances[0];
  sSock._open();
  sSock._recvJson({
    v: '0.1',
    type: 'welcome',
    hub_id: 'hub-xl7-wire',
    client_id: 'c-xl7',
    ui_bundle_hash: 'sha256:xl7',
    soft_thru: 'auto',
    instruments: [
      { inst_id: 'xl7-main', inst_slot: 0, profile_id: 'emu.xl7_command_station', schema_hash: 'sha256:xl7s', display_name: 'E-MU XL-7', two_way: true, online: true }
    ]
  });

  var xl7Ccs = [74, 71, 25, 26, 73, 75, 85, 72, 78, 77, 27, 28, 1, 3, 82, 83];
  var xl7Letters = ['a', 'b', 'c', 'd', 'e', 'f', 'g', 'h', 'i', 'j', 'k', 'l', 'm', 'n', 'o', 'p'];
  var xl7Params = [
    { id: 'multitimbral.channel_select', index: 0, range: [0, 15], value_type: 'int', binary_encoding: 'u16_le' }
  ];
  for (var ki = 0; ki < 16; ki++) {
    xl7Params.push({
      id: 'quick_edit.knob_' + xl7Letters[ki],
      index: 18 + ki,
      range: [0, 127],
      value_type: 'int',
      fast_path_cc: xl7Ccs[ki],
      binary_encoding: 'u16_le'
    });
  }
  xl7Params.push({
    id: 'layer1.amp.volume',
    index: 42,
    range: [-96, 10],
    value_type: 'int',
    binary_encoding: 'i16_le'
  });

  var boundOk = sStore.bindSchemaParameters({ schema_hash: 'sha256:xl7s', parameters: xl7Params });
  assertEq(boundOk, true, 'bindSchemaParameters returns true');
  assertEq(sStore.getWireIndex(0), 18, 'UI slot 0 maps to wireIndex 18');
  assertEq(sStore.getWireIndex(15), 33, 'UI slot 15 maps to wireIndex 33');
  assertEq(sStore.getWireParamId(0), 'quick_edit.knob_a', 'UI slot 0 maps to quick_edit.knob_a');
  assertEq(sStore.getWireParamId(15), 'quick_edit.knob_p', 'UI slot 15 maps to quick_edit.knob_p');

  /* Check XL-7 synths.js CC alignment */
  for (var ci = 0; ci < 16; ci++) {
    assertEq(SM.SYNTHS.xl7.controls[ci].index, ci, 'xl7 control index stays ' + ci);
    assertEq(SM.SYNTHS.xl7.controls[ci].wireIndex, 18 + ci, 'xl7 wireIndex ' + (18 + ci));
    assertEq(SM.SYNTHS.xl7.controls[ci].wireParamId, 'quick_edit.knob_' + xl7Letters[ci], 'xl7 wireParamId ' + xl7Letters[ci]);
    assertEq(SM.SYNTHS.xl7.controls[ci].cc, xl7Ccs[ci], 'xl7 CC ' + xl7Ccs[ci]);
  }

  /* Gesture begin/set/end emit wireIndex 18 & quick_edit.knob_a */
  var jBefore = sSock.sentJson.length;
  var bBefore = sSock.sentBinary.length;
  sStore.beginGesture(1, 0);
  sStore.setParam(1, 0, 95);
  sStore.endGesture(1, 0, 99);
  assertEq(sSock.sentJson[jBefore].type, 'gesture_begin', 'schema gesture_begin sent');
  assertEq(sSock.sentJson[jBefore].param_id, 'quick_edit.knob_a', 'gesture_begin param_id is quick_edit.knob_a');
  assertEq(sSock.sentJson[jBefore + 1].type, 'gesture_end', 'schema gesture_end sent');
  assertEq(sSock.sentJson[jBefore + 1].param_id, 'quick_edit.knob_a', 'gesture_end param_id is quick_edit.knob_a');
  assertEq(sSock.sentJson[jBefore + 1].final_value, 99, 'gesture_end final_value is 99');
  assert(sSock.sentBinary.length > bBefore, '0x53 0x01 binary frames sent');
  for (var bi = bBefore; bi < sSock.sentBinary.length; bi++) {
    var sentDec = SM.Transport.decodeFrame0x53(sSock.sentBinary[bi], { min: 0 });
    assertEq(sentDec.frameType, 0x01, 'outbound frame type is 0x01');
    assertEq(sentDec.paramIndex, 18, 'outbound 0x53 paramIndex is 18 (NOT 0!)');
  }
  assertEq(sStore.getParamValue(0), 99, 'local getParamValue(0) updated to 99');

  /* Inbound 0x53 0x02 on wire index 0 (channel_select) must NOT clobber Knob A (UI slot 0) */
  advanceTime(250);
  sSock._recvBinary(SM.Transport.encodeFrame0x53(0, 1, 0, 5, { min: 0, frameType: 0x02, rev: 10 }));
  assertEq(sStore.getParamValue(0), 99, 'channel_select (index 0) does NOT clobber Knob A');

  /* Inbound 0x53 0x02 and 0x03 on wire index 18 update getParamValue(0) and getGhostValue(0, 1) */
  sSock._recvBinary(SM.Transport.encodeFrame0x53(0, 1, 18, 63, { min: 0, frameType: 0x02, rev: 11 }));
  assertEq(sStore.getParamValue(0), 63, 'inbound 0x02 on wireIndex 18 updates UI slot 0');
  sSock._recvBinary(SM.Transport.encodeFrame0x53(0, 1, 18, 41, { min: 0, frameType: 0x03, rev: 12 }));
  assertEq(sStore.getGhostValue(0, 1), 41, 'inbound 0x03 on wireIndex 18 updates ghost for UI slot 0');

  /* Inbound control_rename with ONLY param_id (no param_index) resolves to UI slot 1 */
  sSock._recvJson({ v: '0.1', type: 'control_rename', inst_id: 'xl7-main', param_id: 'quick_edit.knob_b', label: 'Reso Bite' });
  assertEq(sStore.getControlName(1), 'Reso Bite', 'control_rename with param_id quick_edit.knob_b renames slot 1');

  /* selectPatch while live + schemaBound pushes 16 mapped macro frames (18..33) */
  var pBinBefore = sSock.sentBinary.length;
  sStore.selectPatch('xl7-warm-pad');
  assertEq(sSock.sentBinary.length - pBinBefore, 16, 'selectPatch pushes 16 mapped frames when live & schemaBound');
  assertEq(SM.Transport.decodeFrame0x53(sSock.sentBinary[pBinBefore], { min: 0 }).paramIndex, 18, 'selectPatch first frame targets wireIndex 18');
  assertEq(SM.Transport.decodeFrame0x53(sSock.sentBinary[pBinBefore + 15], { min: 0 }).paramIndex, 33, 'selectPatch last frame targets wireIndex 33');

  /* SM.Transport.encodeFrame0x53 / decodeFrame0x53 signed i16_le round-trip parity */
  var tNeg1 = SM.Transport.encodeFrame0x53(0, 1, 42, -1, { min: -96, frameType: 0x02, rev: 1 });
  assertEq(SM.Transport.decodeFrame0x53(tNeg1, { min: -96 }).value, -1, 'Transport 0x53 signed round-trip -1');
  var tNeg36 = SM.Transport.encodeFrame0x53(0, 1, 42, -36, { signed: true, frameType: 0x03, rev: 2 });
  assertEq(SM.Transport.decodeFrame0x53(tNeg36, { signed: true }).value, -36, 'Transport 0x53 signed round-trip -36');
  var tWide = SM.Transport.encodeFrame0x53(0, 1, 10, 50000, { min: 0, frameType: 0x01, rev: 3 });
  assertEq(SM.Transport.decodeFrame0x53(tWide, { min: 0 }).value, 50000, 'Transport 0x53 unsigned round-trip 50000');

  /* Store channel volume persistence API */
  assertEq(sStore.getChannelVolume(1), 110, 'default channel 1 volume is 110');
  sStore.setChannelVolume(1, 77);
  assertEq(sStore.getChannelVolume(1), 77, 'setChannelVolume(1, 77) persisted');
  sStore.setChannelVolume(1, 999);
  assertEq(sStore.getChannelVolume(1), 127, 'setChannelVolume clamps high to 127');
  sStore.setChannelVolume(1, -10);
  assertEq(sStore.getChannelVolume(1), 0, 'setChannelVolume clamps low to 0');

  /* Unauthorized connection pill renders 'Pair Hub' */
  sSock._close(4401);
  assertEq(sStore.getDiagnostics().wsStatus, 'unauthorized', '4401 sets unauthorized for pill check');

  sStore.disconnectHub();
  window.location.hash = origHash;
  window.location.search = origSearch;
  window.location.pathname = origPath;
})();

/* ---------- 12. Static Safari 12 Forbidden-Syntax Audit ---------- */
function stripComments(src) {
  return src.replace(/\/\*[\s\S]*?\*\//g, '').replace(/(^|[^:])\/\/.*$/gm, '$1');
}

var jsFiles = loadOrder.concat(['ui/showcase/showcase.js']);
for (var ji = 0; ji < jsFiles.length; ji++) {
  var code = stripComments(readFile(jsFiles[ji]));
  assert(!/^\s*(import|export)\s/m.test(code), jsFiles[ji] + ' has no ES module import/export');
  assert(!/\?\./.test(code), jsFiles[ji] + ' has no optional chaining');
  assert(!/\?\?/.test(code), jsFiles[ji] + ' has no nullish coalescing');
  assert(!/ResizeObserver/.test(code), jsFiles[ji] + ' has no ResizeObserver');
  assert(!/class\s+\w+[^{]*\{[^}]*#[a-zA-Z_]/.test(code), jsFiles[ji] + ' has no private class fields');
  assert(!/https?:\/\/(?!(?:127\.0\.0\.1|localhost)(?:[:\/]|$))[a-z0-9.-]+/i.test(code), jsFiles[ji] + ' has no external CDN URL');
}

var cssFiles = ['ui/shell/tokens.css', 'ui/shell/shell.css', 'ui/components/components.css'];
for (var ci = 0; ci < cssFiles.length; ci++) {
  var css = stripComments(readFile(cssFiles[ci]));
  assert(!/:where\s*\(/.test(css), cssFiles[ci] + ' has no :where()');
  assert(!/display\s*:\s*flex[^}]*(^|[;\s])gap\s*:/mi.test(css), cssFiles[ci] + ' has no flexbox gap');
  assert(!/url\s*\(\s*['"]?https?:/i.test(css), cssFiles[ci] + ' has no external font/asset URL');
}

var indexHtml = readFile('ui/shell/index.html');
assert(!/https?:\/\//i.test(indexHtml), 'ui/shell/index.html has no external URLs');

Date.now = origDateNow;
print('PASS: ' + passed + ' assertions passed, ' + failed + ' failed.');
