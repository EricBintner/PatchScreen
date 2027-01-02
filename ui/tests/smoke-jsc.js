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

/* ---------- 1. Load all 21 scripts in exact index.html order ---------- */
var loadOrder = [
  'ui/shell/synths.js',
  'ui/shell/transport.js',
  'ui/shell/store.js',
  'ui/components/dom.js',
  'ui/components/qr-code.js',
  'ui/components/curves.js',
  'ui/components/knob.js',
  'ui/components/controls-basic.js',
  'ui/components/controls-display.js',
  'ui/components/part-strip.js',
  'ui/components/mod-matrix.js',
  'ui/components/midi-learn.js',
  'ui/components/broadcast-bar.js',
  'ui/components/patch-bar.js',
  'ui/components/utility-tabs.js',
  'ui/stages/custom-grid.js',
  'ui/stages/xl7-hardware-map.js',
  'ui/stages/panel-editor.js',
  'ui/stages/panel-renderer.js',
  'ui/stages/multi-mixer.js',
  'ui/shell/app.js'
];

for (var li = 0; li < loadOrder.length; li++) {
  load(loadOrder[li]);
}

var SM = window.PatchScreen;
assert(SM && typeof SM.createStore === 'function', 'SM.createStore loaded');
assert(SM.THEMES && SM.THEMES.length === 3, '3 themes loaded');
assert(SM.SYNTHS && SM.SYNTHS.xl7 && SM.SYNTHS.p2000 && SM.SYNTHS.m1000, '3-synth triad loaded');
assert(typeof SM.Stages.get('custom_grid') === 'function', 'custom_grid stage registered');
assert(typeof SM.Stages.get('xl7_hardware_map') === 'function', 'xl7_hardware_map stage registered');
assert(typeof SM.Stages.get('multi_mixer') === 'function', 'multi_mixer stage registered');
assert(typeof SM.Components.renderUtilityHtml === 'function', 'utility-tabs loaded');
assert(typeof SM.Components.renderPatchDrawerHtml === 'function', 'renderPatchDrawerHtml loaded');
assert(typeof SM.Components.bindPatchDrawer === 'function', 'bindPatchDrawer loaded');
assert(SM.QrCode && typeof SM.QrCode.encodeMatrix === 'function' && typeof SM.QrCode.renderSvg === 'function', 'qr-code.js loaded');
assertEq(loadOrder.length, 21, '21 scripts loaded matching index.html');
var hdrHtml = docElements['sm-header'].innerHTML;
assert(hdrHtml.indexOf('data-sm-synth-select') !== -1, 'app.js renders synth select');
assert(hdrHtml.indexOf('class="sm-status') !== -1, 'app.js renders connection status');
assert(hdrHtml.indexOf('class="sm-tabs"') !== -1, 'app.js renders view tabs for xl7');
assert(hdrHtml.indexOf('class="sm-tab') !== -1, 'app.js renders .sm-tab buttons');
assert(hdrHtml.indexOf('>Standard<') !== -1, 'app.js renders Standard tab');
assert(hdrHtml.indexOf('>Hardware<') !== -1, 'app.js renders Hardware tab');
assert(hdrHtml.indexOf('>Mixer<') !== -1, 'app.js renders Mixer tab');
assert(hdrHtml.indexOf('aria-label="Setup"') !== -1, 'app.js renders standalone Setup gear button');

/* Header auto-hide behavior across xl7, ms2000, p2000, m1000 */
SM._store.selectSynth('ms2000');
var msHdr = docElements['sm-header'].innerHTML;
assert(msHdr.indexOf('class="sm-tabs"') !== -1, 'ms2000 renders view tabs');
assert(msHdr.indexOf('>Standard<') !== -1 && msHdr.indexOf('>Hardware<') !== -1 && msHdr.indexOf('>Mixer<') !== -1, 'ms2000 shows Standard, Hardware, Mixer');
assert(msHdr.indexOf('aria-label="Setup"') !== -1, 'ms2000 renders Setup gear button');
SM._store.selectSynth('p2000');
var p2kHdr = docElements['sm-header'].innerHTML;
assert(p2kHdr.indexOf('class="sm-tabs"') !== -1, 'p2000 renders view tabs');
assert(p2kHdr.indexOf('>Standard<') !== -1 && p2kHdr.indexOf('>Hardware<') !== -1 && p2kHdr.indexOf('>Mixer<') !== -1, 'p2000 shows Standard, Hardware, and Mixer');
SM._store.selectSynth('m1000');
var m1kHdr = docElements['sm-header'].innerHTML;
assert(m1kHdr.indexOf('class="sm-tabs"') === -1, 'm1000 omits the view tabs completely');
assert(m1kHdr.indexOf('aria-label="Setup"') !== -1, 'm1000 still renders standalone Setup gear button');
SM._store.selectSynth('xl7');

/* ---------- 2. Offline U1 Demo Mode across 3 skins x 3 synths ---------- */
var demoStore = SM.createStore();
assertEq(demoStore.getDiagnostics().mode, 'Demo', 'default mode is Demo');
assertEq(demoStore.getDiagnostics().wsStatus, 'offline', 'default wsStatus is offline');
assertEq(wsInstances.length, 0, 'no WS created in file:// offline mode');

var themes = ['hardware', 'metal', 'vector'];
var synths = ['xl7', 'p2000', 'm1000'];

for (var ti = 0; ti < themes.length; ti++) {
  demoStore.setTheme(themes[ti]);
  assertEq(demoStore.getTheme(), themes[ti], 'theme set to ' + themes[ti]);
  for (var si = 0; si < synths.length; si++) {
    var sid = synths[si];
    demoStore.selectSynth(sid);
    assertEq(demoStore.getSynth().id, sid, 'synth set to ' + sid);

    demoStore.setLayout('hardware_map');
    if (sid === 'xl7' || sid === 'p2000') {
      assertEq(demoStore.getLayout(), 'hardware_map', sid + ' allows hardware_map');
      if (sid === 'xl7') {
        var xl7Host = makeEl('div');
        var xl7Stage = SM.Stages.get('xl7_hardware_map')();
        xl7Stage.mount(xl7Host, demoStore);
        assert(xl7Host.innerHTML.length > 100, 'xl7_hardware_map renders for ' + themes[ti]);
        xl7Stage.unmount();
      } else {
        var p2kHwHost = makeEl('div');
        var p2kHwStage = SM.Stages.get('panel_renderer')();
        p2kHwStage.mount(p2kHwHost, demoStore);
        assert(p2kHwHost.innerHTML.indexOf('official.emu_proteus2000.hardware') !== -1, 'p2000 panel_renderer renders for ' + themes[ti]);
        p2kHwStage.unmount();
      }
    } else {
      assertEq(demoStore.getLayout(), 'custom_grid', sid + ' falls back to custom_grid');
    }

    var cgHost = makeEl('div');
    var cgStage = SM.Stages.get('custom_grid')();
    cgStage.mount(cgHost, demoStore);
    assert(cgHost.innerHTML.length > 100, 'custom_grid renders for ' + sid + '/' + themes[ti]);
    cgStage.unmount();

    demoStore.setUtilityTab('setup');
    var setupTabHtml = SM.Components.renderUtilityHtml(demoStore, {});
    var setupTablistMatch = setupTabHtml.match(/role="tablist"[\s\S]*?<\/div>/);
    assert(Boolean(setupTablistMatch), 'Gear bar renders tablist');
    var setupTablist = setupTablistMatch[0];
    assert(setupTablist.indexOf('>Setup<') !== -1 && setupTablist.indexOf('>Diagnostics<') !== -1, 'Gear bar renders Setup and Diagnostics tabs');
    assert(setupTablist.indexOf('Patches') === -1 && setupTablist.indexOf('data-sm-util-tab="patches"') === -1, 'Gear tablist has zero Patches tab');
    assertEq((setupTablist.match(/role="tab"/g) || []).length, 2, 'Gear tablist has strictly 2 tabs');
    assert(setupTabHtml.indexOf('Visual Skin') !== -1, 'Setup tab shows Visual Skin');
    assert(setupTabHtml.indexOf('Desktop Hub Connection') !== -1, 'Setup tab shows Desktop Hub Connection');
    assert(setupTabHtml.indexOf('All Supported Synths') !== -1, 'Setup tab shows All Supported Synths');
    assert(setupTabHtml.indexOf('External Controller Mapping') !== -1, 'Setup tab shows External Controller Mapping');
    assert(setupTabHtml.indexOf('MIDI Thru:') !== -1, 'Setup tab shows MIDI Thru pill');
    assert(setupTabHtml.indexOf('Control Source:') !== -1, 'Setup tab shows Control Source pill');
    assertEq((setupTabHtml.match(/data-sm-settings-dev-id/g) || []).length, 1, 'Setup tab renders single Synth Settings card');

    demoStore.setUtilityTab('patches');
    assert(SM.Components.renderUtilityHtml(demoStore, {}).indexOf('sm-util-patch-card') !== -1, 'legacy patches tab render still works');
    demoStore.setUtilityTab('synths');
    var synthsHtml = SM.Components.renderUtilityHtml(demoStore, {});
    assert(synthsHtml.indexOf('MIDI Thru:') !== -1, 'synths alias routes to unified Setup with MIDI Thru pill');
    assert(synthsHtml.indexOf('Control Source:') !== -1, 'synths alias routes to unified Setup with Control Source pill');
    assertEq((synthsHtml.match(/data-sm-settings-dev-id/g) || []).length, 1, 'synths alias renders single Synth Settings card');
    demoStore.setUtilityTab('diagnostics');
    var diagHtml = SM.Components.renderUtilityHtml(demoStore, {});
    assert(diagHtml.indexOf('Internal Link Self-Test (0x53)') !== -1, 'diagnostics tab shows 0x53 self-test');
    assert(diagHtml.indexOf('data-sm-follow-toggle') === -1, 'diagnostics tab omits duplicate Follow button');
    assert(diagHtml.indexOf('Desktop Hub Connection') !== -1, 'diagnostics tab links to Desktop Hub Connection');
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
assertEq(sessionStorage.getItem('patchscreen.hub.token'), 'frag-secret-xyz', 'stored in sessionStorage');
assertEq(localStorage.getItem('patchscreen.hub.token'), 'frag-secret-xyz', 'stored in localStorage');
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
assertEq(privStore.getTheme(), 'hardware', 'legacy swiss migrates to hardware when storage throws');
privStore.setTheme('braun');
assertEq(privStore.getTheme(), 'metal', 'legacy braun migrates to metal when storage throws');
privStore.setTheme('vector');
assertEq(privStore.getTheme(), 'vector', 'vector preserved when storage throws');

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
liveStore.setParamMeta(28, { min: 0, max: 65535, signed: false });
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
  values: { '0': { '4': -1 }, '1': { '18': 84, '28': 50000 } },
  hw_ghost_values: { '1': { '18': 64 } }
});
assertEq(liveStore.getParamValue(0), 84, 'hydrated part 1 cutoff via wire 18');
assertEq(liveStore.getParamValue(10), 50000, 'hydrated wide unsigned value 50000 via wire 28');
assertEq(liveStore.values[liveStore.getDenseOffset(0, 4)], -1, 'hydrated part 0 signed -1 without clobbering');
assertEq(liveStore.getGhostValue(0, 1), 64, 'hydrated ghost value 64 via wire 18');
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
var echoFrame = liveStore.encodeFrame0x53(0, 1, 18, 42, { min: 0, frameType: 0x02, rev: 483 });
sock._recvBinary(echoFrame);
assertEq(liveStore.getParamValue(0), 99, '0x02 echo suppressed within 200 ms');

/* After 201 ms, 0x02 delta must apply */
advanceTime(250);
var freshFrame = liveStore.encodeFrame0x53(0, 1, 18, 42, { min: 0, frameType: 0x02, rev: 484 });
sock._recvBinary(freshFrame);
assertEq(liveStore.getParamValue(0), 42, '0x02 delta applied after 200 ms window');

/* Signed 0x02 & wide unsigned 0x02 */
var negDelta = liveStore.encodeFrame0x53(0, 0, 4, -12, { min: -1, frameType: 0x02, rev: 485 });
sock._recvBinary(negDelta);
assertEq(liveStore.values[liveStore.getDenseOffset(0, 4)], -12, 'signed 0x02 decoded with paramMeta');

var wideDelta = liveStore.encodeFrame0x53(0, 1, 28, 50000, { min: 0, frameType: 0x02, rev: 486 });
sock._recvBinary(wideDelta);
assertEq(liveStore.getParamValue(10), 50000, 'unsigned 0x02 decoded wide 50000');

/* 0x03 hw_knob_ghost & 0x04 param_unconfirmed */
sock._recvBinary(liveStore.encodeFrame0x53(0, 1, 18, 77, { min: 0, frameType: 0x03 }));
assertEq(liveStore.getGhostValue(0, 1), 77, '0x03 ghost updated');
sock._recvBinary(liveStore.encodeFrame0x53(0, 1, 18, 1, { min: 0, frameType: 0x04 }));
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
assert(recallHtml.indexOf('Restoring synth parts') !== -1, 'recall_progress plain-English heading rendered');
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
assertEq(SM.SYNTHS.xl7.storage.banks[3].id, 'user3', 'xl7 has user3 bank');
assertEq(SM.SYNTHS.xl7.storage.banks[3].reserved_slots[0][0], 112, 'xl7 user3 reserved start 112');
assertEq(SM.SYNTHS.xl7.storage.banks[3].reserved_slots[0][1], 127, 'xl7 user3 reserved end 127');
assertEq(SM.SYNTHS.xl7.storage.banks[4].id, 'rom14', 'xl7 has rom14 bank');
assertEq(SM.SYNTHS.xl7.storage.banks[4].writable, false, 'xl7 rom14 read-only');
assertEq(SM.SYNTHS.p2000.storage.tier, 'slot_read_write_with_names', 'p2000 tier S3');
assertEq(SM.SYNTHS.p2000.storage.banks[0].id, 'user0', 'p2000 has user0 bank');
assertEq(SM.SYNTHS.p2000.storage.banks[4].id, 'rom_composer', 'p2000 has rom_composer bank');
assertEq(SM.SYNTHS.m1000.storage.tier, 'slot_read_write', 'm1000 tier S2');
assertEq(SM.SYNTHS.jv1080.storage.tier, 'slot_read_write_with_names', 'jv1080 tier S3');
assertEq(SM.SYNTHS.blofeld.storage.tier, 'slot_read_write', 'blofeld tier S2');
assertEq(SM.SYNTHS.rev2.storage.tier, 'slot_read_write', 'rev2 tier S2');
assertEq(SM.SYNTHS.tx81z.storage.tier, 'bank_container', 'tx81z tier S2-Bank');
assertEq(SM.SYNTHS.tx81z.storage.banks[0].id, 'internal_ram', 'tx81z has internal_ram bank');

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
  assert(SM.Components.renderUtilityHtml(demoStore, { patchSubTab: 'hw' }).indexOf('Synth Memory (Beta)') !== -1, esid + ' HW tab renders');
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
assert(exportStr.indexOf('patchscreen.backup/v1') !== -1, 'export contains schema');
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
var impErrHtml = SM.Components.renderUtilityHtml(demoStore, { importOpen: true, importDraft: '{bad', importError: 'Invalid <b>JSON</b> backup file.' });
assert(impErrHtml.indexOf('class="sm-import-error" role="alert"') !== -1, 'import dialog renders the error as an alert');
assert(impErrHtml.indexOf('Invalid &lt;b&gt;JSON&lt;/b&gt; backup file.') !== -1, 'import error text is escaped');
assert(SM.Components.renderUtilityHtml(demoStore, { importOpen: true }).indexOf('sm-import-error') === -1, 'no error block without an error');
assert(impHtml.indexOf('data-sm-util-delete=') !== -1, 'Delete button shown on user copy');
assert(impHtml.indexOf('data-sm-export-json=') !== -1, 'Export JSON button shown');
assert(impHtml.indexOf('data-sm-import-toggle=') !== -1, 'Import JSON button shown');

/* ---------- 9. Demo Hardware Memory: Scan / Pull / Dry-Run / Guard / Write / Restore ---------- */
demoStore.selectSynth('xl7');
var stInfo = demoStore.getHwStorageInfo();
assertEq(stInfo.tier, 'slot_read_write_with_names', 'xl7 storage info tier');
var u0Slots = demoStore.getHwSlots('user0');
assertEq(u0Slots.slots.length, 128, 'xl7 user0 has 128 slots');
var scanRes = demoStore.scanHwBank('user0', 'names');
assertEq(scanRes.ok, true, 'scanHwBank ok');
assertEq(scanRes.scanned, 128, 'scanHwBank scanned 128 slots');
var origSlot0Name = u0Slots.slots[0].name;

var pullRes = demoStore.pullHwSlot('user0', 0, true);
assertEq(pullRes.ok, true, 'pullHwSlot ok');
assertEq(demoStore.getPatchState().hwSyncState, 'synced', 'hwSyncState synced after pull');
assert(demoStore.getPatchState().hwLink !== null, 'hwLink populated after pull');

/* Editing flips sync state to local_ahead */
demoStore.beginGesture(1, 0);
demoStore.setParam(1, 0, 111);
demoStore.endGesture(1, 0, 111);
assertEq(demoStore.getPatchState().hwSyncState, 'local_ahead', 'hwSyncState local_ahead after edit');

/* Blocked while experimental_hw_write is OFF */
var drOff = demoStore.previewHwWrite({ bank_id: 'user0', slot: 0, name: 'Too Long Patch Name 12345' });
assertEq(drOff.blocked, true, 'dry-run blocked when hw write off');
assertEq(drOff.code, 'HARDWARE_WRITE_DISABLED', 'dry-run code HARDWARE_WRITE_DISABLED');
assert(drOff.warnings.length >= 1, 'dry-run reports truncation/protect warnings');
assertEq(demoStore.writeHwSlot({ bank_id: 'user0', slot: 0 }).code, 'HARDWARE_WRITE_DISABLED', 'live write blocked when disabled');

/* Blocked on Read-Only ROM & Reserved Tier 2B slots */
demoStore.updateSynthSettings({ experimental_hw_write: true });
assertEq(demoStore.previewHwWrite({ bank_id: 'rom14', slot: 0 }).code, 'SLOT_READ_ONLY', 'ROM preview blocked');
assertEq(demoStore.writeHwSlot({ bank_id: 'rom14', slot: 0 }).code, 'SLOT_READ_ONLY', 'ROM write blocked');
assertEq(demoStore.previewHwWrite({ bank_id: 'user3', slot: 112 }).code, 'SLOT_READ_ONLY', 'reserved slot 112 preview blocked');
assertEq(demoStore.writeHwSlot({ bank_id: 'user3', slot: 127 }).code, 'SLOT_READ_ONLY', 'reserved slot 127 write blocked');

/* Allowed write creates automatic backup & truncates name */
var drOn = demoStore.previewHwWrite({ bank_id: 'user0', slot: 0, name: 'Super Long Patch Name XYZ' });
assertEq(drOn.blocked, false, 'dry-run unblocked on writable slot when enabled');
assertEq(drOn.next_hw_name.length, 16, 'dry-run truncates name to 16');
var wRes = demoStore.writeHwSlot({ bank_id: 'user0', slot: 0, name: 'Super Long Patch Name XYZ' });
assertEq(wRes.ok, true, 'writeHwSlot succeeds');
assertEq(wRes.written, true, 'written=true');
assertEq(wRes.hw_name.length, 16, 'written hw_name truncated to 16');
assertEq(demoStore.getPatchState().hwSyncState, 'synced', 'hwSyncState synced after write');
assert(Boolean(wRes.backup_id), 'backup_id returned');

/* Restore Backup reverts hardware slot name */
var rRes = demoStore.restoreHwBackup(wRes.backup_id);
assertEq(rRes.ok, true, 'restoreHwBackup succeeds');
assertEq(demoStore.getHwSlots('user0').slots[0].name, origSlot0Name, 'restoreHwBackup restored original slot name');

/* TX81Z bank_container dry-run estimate */
demoStore.selectSynth('tx81z');
var txDr = demoStore.previewHwWrite({ bank_id: 'internal_ram', slot: 5, name: 'FM Bass' });
assertEq(txDr.bytes_to_send, 4096, 'tx81z bank_container estimates 4096 bytes');

/* UI assertions: PatchBar sync pill + Save-to-Synth popover + HW sub-tab + Settings card */
demoStore.selectSynth('xl7');
var pbHtml = SM.Components.renderPatchBarHtml(demoStore, { saveOpen: true, saveToHw: true, saveHwBankId: 'user3', saveHwSlot: 112 });
assert(pbHtml.indexOf('sm-hw-sync-pill') !== -1, 'PatchBar renders sync pill');
assert(pbHtml.indexOf('Also write to synth memory') !== -1, 'Save popover has opt-in HW write toggle');
assert(pbHtml.indexOf('Reserved for session recall') !== -1, 'Save popover blocks reserved slot 112');
assert(pbHtml.indexOf('data-sm-save-dry-run') !== -1, 'Save popover has Preview Write button');
assert(pbHtml.indexOf('data-sm-save-name-counter') !== -1, 'Save popover has live HW Name counter');
assert(pbHtml.indexOf('data-sm-patch-browse') !== -1, 'PatchBar has Browse… button');

var pbRomHtml = SM.Components.renderPatchBarHtml(demoStore, { saveOpen: true, saveToHw: true, saveHwBankId: 'rom14', saveHwSlot: 0 });
assert(pbRomHtml.indexOf('Read-Only ROM') !== -1, 'Save popover blocks ROM bank');

demoStore.setUtilityTab('patches');
var hwTabHtml = SM.Components.renderUtilityHtml(demoStore, { patchSubTab: 'hw', hwBankId: 'user3', hwShowAllSlots: true });
assert(hwTabHtml.indexOf('Library') !== -1, 'Patches tab has Library sub-tab');
assert(hwTabHtml.indexOf('Synth Memory (Beta)') !== -1, 'Patches tab has Synth Memory (Beta) sub-tab');
assert(hwTabHtml.indexOf('Beta') !== -1, 'HW sub-tab shows Beta verification tier badge');
assert(hwTabHtml.indexOf('Reserved for session recall') !== -1, 'HW sub-tab marks reserved slots');
assert(hwTabHtml.indexOf('Load from Synth') !== -1, 'HW sub-tab has Load from Synth button');
assert(hwTabHtml.indexOf('Write to Slot') !== -1, 'HW sub-tab has Write to Slot button');
assert(hwTabHtml.indexOf('Restore Backup') !== -1, 'HW sub-tab has Restore Backup button');

/* B-01: 2-step Write to Slot confirmation & 2-step user patch delete */
var hwConfirmHtml = SM.Components.renderUtilityHtml(demoStore, { patchSubTab: 'hw', hwBankId: 'user0', pendingHwWrite: { bank_id: 'user0', slot: 0 }, hwPreviewResult: { ok: true, blocked: false, bank_id: 'user0', bank_label: 'User Bank 0', slot: 0, current_hw_name: 'Old', next_hw_name: 'New', changed_params: 2, warnings: [] } });
assert(hwConfirmHtml.indexOf('data-sm-hw-confirm-write=') !== -1, 'B-01 2-step Confirm Write rendered');

demoStore.savePatch({ name: 'Delete Confirm Copy', tags: ['Warm'], asCopy: true });
var delCopyId = demoStore.getPatchState().patchId;
var delConfirmHtml = SM.Components.renderUtilityHtml(demoStore, { confirmDeleteId: delCopyId });
assert(delConfirmHtml.indexOf('data-sm-util-delete-confirm=') !== -1, 'B-01 2-step Confirm Delete rendered');
demoStore.deletePatch(delCopyId);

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
assert(settingsCardHtml.indexOf('data-sm-settings-midi-in') !== -1, 'W-08 MIDI In Port field present');
assert(settingsCardHtml.indexOf('data-sm-settings-midi-out') !== -1, 'W-08 MIDI Out Port field present');

/* B-02: Mixer Vol persists across xl7_hardware_map unmount/remount */
demoStore.selectSynth('xl7');
demoStore.setChannelVolume(1, 61);
var mixHost1 = makeEl('div');
var mixStage1 = SM.Stages.get('xl7_hardware_map')();
mixStage1.mount(mixHost1, demoStore);
mixStage1.unmount();
var mixHost2 = makeEl('div');
var mixStage2 = SM.Stages.get('xl7_hardware_map')();
mixStage2.mount(mixHost2, demoStore);
assertEq(demoStore.getChannelVolume(1), 61, 'B-02 Mixer Vol persisted across remount');
mixStage2.unmount();
demoStore.setChannelVolume(1, 110);

/* B-04: selectPatch('non-existent-id') returns false without clobbering current patch */
demoStore.selectPatch('xl7-warm-pad');
var curPatchId = demoStore.getPatchState().patchId;
assertEq(demoStore.selectPatch('non-existent-id'), false, 'B-04 missing patch returns false');
assertEq(demoStore.getPatchState().patchId, curPatchId, 'B-04 current patch preserved');

/* B-07: setLayout('hardware_map') stays custom_grid on m1000 (no hardware faceplate) even with CC bindings */
demoStore.selectSynth('m1000');
demoStore.bindControllerCC(0, 16);
demoStore.setLayout('hardware_map');
assertEq(demoStore.getLayout(), 'custom_grid', 'B-07 m1000 stays custom_grid with CC binding');
demoStore.clearControllerBinding(0);

/* B-08: tx81z custom_grid renders FM preview without fake Hz filter readout */
demoStore.selectSynth('tx81z');
var txHost = makeEl('div');
var txStage = SM.Stages.get('custom_grid')();
txStage.mount(txHost, demoStore);
assert(txHost.innerHTML.indexOf('4-Op FM') !== -1, 'B-08 tx81z renders 4-Op FM preview');
assert(txHost.innerHTML.indexOf('Hz') === -1, 'B-08 tx81z omits fake Hz filter readout');
txStage.unmount();

/* W-02, W-04, W-05: stepPatch, initPatch, revertPatch, copyAB, full-context undo/redo */
demoStore.selectSynth('xl7');
var sp0 = demoStore.getPatchState().patchId;
var sp1 = demoStore.stepPatch(1);
assert(sp1 !== sp0, 'W-02 stepPatch(1) advances patch');
assertEq(demoStore.stepPatch(-1), sp0, 'W-02 stepPatch(-1) wraps back');
demoStore.beginGesture(1, 0);
demoStore.setParam(1, 0, 121);
demoStore.endGesture(1, 0, 121);
demoStore.copyAB('A', 'B');
assertEq(demoStore.getPatchState().activeAB, 'B', 'W-04 copyAB switches to B');
assertEq(demoStore.getParamValue(0), 121, 'W-04 copyAB copies A->B value');
demoStore.initPatch();
assertEq(demoStore.getParamValue(0), 64, 'W-04 initPatch sets default 64');
demoStore.undo();
assertEq(demoStore.canRedo(), true, 'W-05 canRedo true after undo');
assertEq(demoStore.getToast().canRedo, true, 'W-05 toast.canRedo true');
assertEq(demoStore.getParamValue(0), 121, 'W-05 undo restores 121');
demoStore.redo();
assertEq(demoStore.getParamValue(0), 64, 'W-05 redo restores init 64');
demoStore.revertPatch();
assertEq(demoStore.getPatchState().dirty, false, 'W-04 revertPatch clears dirty');
var beforeSelectPid = demoStore.getPatchState().patchId;
demoStore.stepPatch(1);
demoStore.undo();
assertEq(demoStore.getPatchState().patchId, beforeSelectPid, 'W-05 full-context undo restores patchId');

/* W-10 & C-02: broadcast-bar idle/disabled + setBroadcastEnabled(false) */
var freshBcStore = SM.createStore();
assertEq(SM.Components.renderBroadcastBarHtml(freshBcStore), '', 'C-02 broadcast-bar empty when idle');
freshBcStore.setBroadcastEnabled(false);
var bcLenBefore = freshBcStore.getBroadcastLog().length;
freshBcStore.renameControl(0, 'Local Only Name');
assertEq(freshBcStore.getBroadcastLog().length, bcLenBefore, 'W-10 setBroadcastEnabled(false) skips broadcast log');
assertEq(SM.Components.renderBroadcastBarHtml(freshBcStore), '', 'C-02 broadcast-bar empty when disabled');
freshBcStore.setBroadcastEnabled(true);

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
  { fn: function () { return tr.importBackup({ schema: 'patchscreen.backup/v1' }); }, method: 'POST', path: '/v1/import', auth: true },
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

/* ---------- 11b. Hub vs. Screen Client Role, Pairing & MIDI Ports UI ---------- */
(function () {
  var origFetch = fetch;
  var origWinFetch = window.fetch;
  var mockMidiPortsPayload = {
    inputs: ['MOTU 828mkII MIDI Port', 'Roland UM-ONE'],
    outputs: ['MOTU 828mkII MIDI Port', 'Roland UM-ONE'],
    active_in: 'MOTU 828mkII MIDI Port',
    active_out: 'MOTU 828mkII MIDI Port',
    virtual_port: 'PatchScreen XL-7',
    mock_mode: false
  };
  var mockPairingPayload = {
    hub_id: 'imac-hub',
    bind_host: '0.0.0.0',
    port: 48100,
    lan_enabled: true,
    lan_hosts: ['imac.local'],
    local_url: 'http://127.0.0.1:48100/screen/xl7#token=tok-lan',
    lan_urls: ['http://imac.local:48100/screen/xl7#token=tok-lan']
  };
  function syncPromise(val) {
    return {
      then: function (fn) {
        var next = fn(val);
        return (next && typeof next.then === 'function') ? next : syncPromise(next);
      },
      'catch': function () { return this; }
    };
  }
  fetch = function (url) {
    var payload = {};
    if (String(url).indexOf('/v1/midi/ports') !== -1) payload = mockMidiPortsPayload;
    else if (String(url).indexOf('/v1/hub/pairing') !== -1) payload = mockPairingPayload;
    return syncPromise({
      ok: true,
      status: 200,
      json: function () { return syncPromise(payload); },
      text: function () { return syncPromise(JSON.stringify(payload)); }
    });
  };
  window.fetch = fetch;

  var rStore = SM.createStore();
  assertEq(rStore.getDeviceRole(), 'demo', 'offline store role is demo');

  wsInstances.length = 0;
  rStore.connectHub('ws://127.0.0.1:48100/v1/ws', 'tok-lan');
  var hSock = wsInstances[wsInstances.length - 1];
  hSock._open();
  hSock._recvJson({
    v: '0.1',
    type: 'welcome',
    hub_id: 'imac-hub',
    client_id: 'c-role-1',
    ui_bundle_hash: 'h1',
    instruments: [{ inst_id: 'xl7', inst_slot: 0, profile_id: 'emu.xl7_command_station', name: 'E-MU XL-7', online: true, two_way: true, confirmed: true }]
  });
  assertEq(rStore.getDeviceRole(), 'hub', 'loopback live WS role is hub');

  rStore.openUtility('settings');
  var hubSettingsHtml = SM.Components.renderUtilityHtml(rStore, {});
  assert(hubSettingsHtml.indexOf('This Computer (Hub)') !== -1, 'settings shows This Computer (Hub) role badge');
  assert(hubSettingsHtml.indexOf('data-sm-pair-screen-card') !== -1, 'settings shows Pair iPad / Second Screen card');
  assert(hubSettingsHtml.indexOf('http://imac.local:48100/screen/xl7#token=tok-lan') !== -1, 'settings shows LAN pairing link');
  assert(hubSettingsHtml.indexOf('aria-label="Setup"') !== -1 || hubSettingsHtml.indexOf('Setup') !== -1, 'Hub settings card renders');

  rStore.openUtility('synths');
  var hubSynthsHtml = SM.Components.renderUtilityHtml(rStore, {});
  assert(hubSynthsHtml.indexOf('My Rig (On This Hub') !== -1, 'synths tab shows My Rig heading');
  assert(hubSynthsHtml.indexOf('All Supported Synths') !== -1, 'synths tab shows All Supported Synths heading');
  assert(hubSynthsHtml.indexOf('<select class="sm-select" data-sm-settings-midi-in="1">') !== -1, 'synths tab renders live MIDI In select dropdown');
  assert(hubSynthsHtml.indexOf('MOTU 828mkII MIDI Port') !== -1, 'synths tab lists MOTU 828mkII MIDI Port option');
  assert(hubSynthsHtml.indexOf('data-sm-no-midi-guide') === -1, 'no-MIDI guide hidden when mock_mode is false');
  assert(hubSynthsHtml.length > 0, 'Hub synths tab renders');

  mockMidiPortsPayload = {
    inputs: [],
    outputs: [],
    active_in: null,
    active_out: null,
    virtual_port: 'PatchScreen XL-7',
    mock_mode: true
  };
  rStore.refreshMidiPorts();
  var noMidiHtml = SM.Components.renderUtilityHtml(rStore, {});
  assert(noMidiHtml.indexOf('data-sm-no-midi-guide') !== -1, 'no-MIDI guide renders when connected with mock_mode true');
  assert(noMidiHtml.indexOf('No MIDI Interface Detected') !== -1, 'no-MIDI guide shows clear title');

  rStore.disconnectHub();
  assertEq(rStore.getDeviceRole(), 'demo', 'disconnect resets role to demo');

  rStore.connectHub('ws://192.168.1.50:48100/v1/ws', 'tok-lan');
  var lanSock = wsInstances[wsInstances.length - 1];
  lanSock._open();
  lanSock._recvJson({
    v: '0.1',
    type: 'welcome',
    hub_id: 'imac-hub',
    client_id: 'c-role-2',
    ui_bundle_hash: 'h1',
    instruments: [{ inst_id: 'xl7', inst_slot: 0, profile_id: 'emu.xl7_command_station', name: 'E-MU XL-7', online: true, two_way: true, confirmed: true }]
  });
  assertEq(rStore.getDeviceRole(), 'screen_client', 'remote LAN WS role is screen_client');
  rStore.openUtility('settings');
  var lanSettingsHtml = SM.Components.renderUtilityHtml(rStore, {});
  assert(lanSettingsHtml.indexOf('Screen Client (Remote)') !== -1, 'settings shows Screen Client (Remote) role badge');
  rStore.disconnectHub();

  fetch = origFetch;
  window.fetch = origWinFetch;
})();

/* ---------- 12. Dynamic >50-Param Store & Korg MS2000 Blueprint ---------- */
(function () {
  assert(Boolean(SM.SYNTHS.ms2000), 'ms2000 present in SM.SYNTHS');
  assertEq(SM.SYNTHS.ms2000.profileId, 'korg.ms2000', 'ms2000 profileId matches YAML');
  assertEq(SM.SYNTHS.ms2000.controls.length, 55, 'ms2000 has all 55 verified live controls');
  assertEq(SM.SYNTHS.ms2000.hasHardwareMap, true, 'ms2000 hasHardwareMap true');
  assertEq(SM.SYNTHS.ms2000.hardwareMapId, 'panel_renderer', 'ms2000 uses panel_renderer');
  assertEq(SM.SYNTHS.ms2000.readiness, 'draft', 'ms2000 readiness honestly set to draft');
  assertEq(SM.SYNTHS.ms2000.panelFidelity, 'ai_draft', 'ms2000 panelFidelity ai_draft');
  assertEq(SM.SYNTHS.ms2000.patches.length, 4, 'ms2000 has 4 demo patches');

  assertEq(SM.SYNTHS.xl7.hardwareMapId, 'panel_renderer', 'xl7 hardwareMapId switched to panel_renderer');
  assert(typeof SM.Stages.get('panel_renderer') === 'function', 'panel_renderer stage registered');
  assert(typeof SM.Stages.get('xl7_hardware_map') === 'function', 'legacy xl7_hardware_map remains registered');
  assert(Boolean(SM.PANELS && SM.PANELS.xl7 && SM.PANELS.ms2000), 'SM.PANELS includes xl7 and ms2000');

  /* Header two-axis tooltip check */
  assert(hdrHtml.indexOf('Protocol:') !== -1 && hdrHtml.indexOf('Panel:') !== -1, 'header includes two-axis Protocol/Panel tooltip');

  var msStore = SM.createStore();
  msStore.selectSynth('ms2000');
  assertEq(msStore.getParamSlotByKey('timbre1.filter.cutoff'), 19, 'getParamSlotByKey resolves cutoff past slot 15');
  assertEq(msStore.getParamSlotByKey('modseq.enabled'), 54, 'getParamSlotByKey resolves slot 54 (>50 params)');
  var semiSpec = msStore.getParamSpec('timbre1.osc2.semitone');
  assert(Boolean(semiSpec), 'getParamSpec returns ms2000 semitone spec');
  assertEq(semiSpec.min, -24, 'semitone min is -24');
  assertEq(semiSpec.max, 24, 'semitone max is 24');
  assertEq(semiSpec.signed, true, 'semitone signed is true');
  assertEq(msStore.setParamByKey(1, 'timbre1.osc2.semitone', -12), true, 'setParamByKey sets signed param');
  assertEq(msStore.getParamValueByKey('timbre1.osc2.semitone'), -12, 'getParamValueByKey reads signed -12');
  assertEq(msStore.setParamByKey(1, 'modseq.enabled', 1), true, 'setParamByKey sets slot 54');
  assertEq(msStore.getParamValueByKey('modseq.enabled'), 1, 'getParamValueByKey reads slot 54');
  assertEq(msStore.setParamByKey(1, 'does.not.exist', 5), false, 'setParamByKey returns false for unknown key');

  assertEq(msStore.getPanel('xl7').id, 'official.emu_xl7.hardware', 'getPanel(xl7) returns XL-7 blueprint');
  assertEq(msStore.getPanel('ms2000').id, 'official.korg_ms2000.hardware', 'getPanel(ms2000) returns MS2000 blueprint');
  var customP = { schema: 'patchscreen.panel/v1', id: 'custom.p2k', profile_id: 'emu.proteus_2000', name: 'Custom P2K', chassis: { columns: 12 }, sections: [] };
  assertEq(msStore.registerPanel('p2000', customP), true, 'registerPanel succeeds');
  assertEq(msStore.getPanel('p2000').id, 'custom.p2k', 'getPanel(p2000) returns registered panel');

  /* Dynamic schema param beyond slot 15 on XL-7 */
  msStore.selectSynth('xl7');
  msStore.bindSchemaParameters({
    schema_hash: 'sha256:xl7-dyn',
    parameters: [
      { id: 'quick_edit.knob_a', index: 18, range: [0, 127], fast_path_cc: 74 },
      { id: 'layer1.amp.volume', index: 42, range: [-96, 10], binary_encoding: 'i16_le' }
    ]
  });
  assert(msStore.getParamSlotByKey('layer1.amp.volume') >= 16, 'dynamic schema param allocated past slot 15');
  assertEq(msStore.setParamByKey(1, 'layer1.amp.volume', -18), true, 'setParamByKey works on dynamic schema param');
  assertEq(msStore.getParamValueByKey('layer1.amp.volume'), -18, 'getParamValueByKey reads dynamic signed schema param');
})();

/* ---------- 13. Design System Primitives (controls-basic + controls-display + knob styles) ---------- */
(function () {
  var C = SM.Components;
  assert(typeof C.renderBasicControlHtml === 'function', 'controls-basic.js loaded');
  assert(typeof C.renderDisplayControlHtml === 'function', 'controls-display.js loaded');
  assert(typeof C.renderSectionFrameHtml === 'function', 'renderSectionFrameHtml loaded');
  assert(typeof C.renderTabGroupHtml === 'function', 'renderTabGroupHtml loaded');
  assert(typeof C.bindTabGroups === 'function', 'bindTabGroups loaded');
  assert(typeof C.updateDisplaysLive === 'function', 'updateDisplaysLive loaded');
  assert(typeof C.updateBasicControlLive === 'function', 'updateBasicControlLive loaded');

  /* Narrow-screen rack reflow: frames wider than half the rack are marked so
     they keep a full row, and each body carries its column count for CSS. */
  var fullSec = C.renderSectionFrameHtml({ id: 'full', colSpan: 12, grid: { cols: 9 } }, '');
  var halfSec = C.renderSectionFrameHtml({ id: 'half', colSpan: 6, grid: { cols: 4 } }, '');
  assert(fullSec.indexOf('sm-hw-section sm-hw-sec-accent-neutral sm-hw-wide') !== -1, '12-of-12 section is marked wide');
  assert(halfSec.indexOf('sm-hw-wide') === -1, '6-of-12 section is not marked wide');
  assert(fullSec.indexOf('--sm-sec-cols:9;') !== -1, 'section body exposes its column count');
  assert(C.renderSectionFrameHtml({ id: 'half24', colSpan: 12 }, '', { parentCols: 24 }).indexOf('sm-hw-wide') === -1, '12-of-24 section is not marked wide');
  var oneTab = [{ id: 't1', label: 'One' }];
  assert(C.renderTabGroupHtml({ id: 'tgFull', colSpan: 12, tabs: oneTab }, 't1', {}).indexOf('class="sm-hw-tab-group sm-hw-wide"') !== -1, '12-of-12 tab group is marked wide');
  assert(C.renderTabGroupHtml({ id: 'tgHalf', colSpan: 6, tabs: oneTab }, 't1', {}).indexOf('class="sm-hw-tab-group"') !== -1, '6-of-12 tab group is not marked wide');

  var kStyles = ['skirted', 'pointer', 'miniknob', 'encoder'];
  var kModes = ['unipolar', 'bipolar', 'stepped'];
  for (var ki = 0; ki < kStyles.length; ki++) {
    for (var km = 0; km < kModes.length; km++) {
      var kh = C.renderKnobCardHtml({
        index: ki, label: 'Test', defaultLabel: 'Test', value: 0, min: -63, max: 63,
        style: kStyles[ki], mode: kModes[km], size: 'md', unit: 'st', stopLabels: ['A', 'B', 'C'], themeId: 'hardware'
      });
      assert(kh.indexOf('data-sm-knob-style="' + kStyles[ki] + '"') !== -1, 'knob style ' + kStyles[ki]);
      assert(kh.indexOf('data-sm-knob-mode="' + kModes[km] + '"') !== -1, 'knob mode ' + kModes[km]);
    }
  }

  var faderStyles = ['vertical', 'horizontal', 'compact_bank'];
  for (var fi = 0; fi < faderStyles.length; fi++) {
    var fh = C.renderBasicControlHtml({ type: 'fader', style: faderStyles[fi], capStyle: 'led_slit', mode: 'bipolar', label: '<script>x</script>' }, { index: 1, value: 64, min: 0, max: 127 }, 'hardware');
    assert(fh.indexOf('data-sm-control-type="fader"') !== -1, 'fader renders ' + faderStyles[fi]);
    assert(fh.indexOf('<script>') === -1, 'fader escapes XSS label');
  }

  var allIcons = ['wave_saw', 'wave_sqr', 'wave_tri', 'wave_sin', 'wave_vox', 'wave_dwgs', 'wave_noise', 'wave_sh', 'wave_ext', 'flt_lpf24', 'flt_lpf12', 'flt_lpf', 'flt_bpf', 'flt_hpf'];
  assertEq(allIcons.length, 14, '14 canonical iconSet IDs');
  var selStyles = ['rotary_detent', 'segmented', 'led_cycle'];
  for (var si = 0; si < selStyles.length; si++) {
    var sh = C.renderBasicControlHtml({ type: 'selector', style: selStyles[si], label: 'Wave', iconSet: allIcons, options: allIcons }, { index: 2, value: 1, min: 0, max: 13 }, 'metal');
    assert(sh.indexOf('data-sm-control-type="selector"') !== -1, 'selector renders ' + selStyles[si]);
  }
  for (var ii = 0; ii < allIcons.length; ii++) {
    var iconSvg = C._renderControlIconSvg ? C._renderControlIconSvg(allIcons[ii]) : '';
    assert(iconSvg.indexOf('<svg') !== -1, 'icon glyph renders for ' + allIcons[ii]);
  }

  var togStyles = ['bat_vertical', 'rocker', 'slide_switch'];
  for (var tgi = 0; tgi < togStyles.length; tgi++) {
    var th2 = C.renderBasicControlHtml({ type: 'toggle', style: togStyles[tgi], positions: 2, positionLabels: ['OFF', 'ON'], label: 'Sw' }, { index: 3, value: 1, min: 0, max: 1 }, 'vector');
    var th3 = C.renderBasicControlHtml({ type: 'toggle', style: togStyles[tgi], positions: 3, positionLabels: ['L', 'M', 'H'], label: 'Sw3' }, { index: 3, value: 2, min: 0, max: 2 }, 'hardware');
    assert(th2.indexOf('role="switch"') !== -1, '2-way toggle has role=switch for ' + togStyles[tgi]);
    assert(th3.indexOf('role="radiogroup"') !== -1, '3-way toggle has role=radiogroup for ' + togStyles[tgi]);
  }

  var btnStyles = ['latching', 'momentary', 'step_key'];
  var ledCols = ['accent', 'green', 'amber', 'red'];
  for (var bsi = 0; bsi < btnStyles.length; bsi++) {
    var bh = C.renderBasicControlHtml({ type: 'button', style: btnStyles[bsi], ledColor: ledCols[bsi], label: 'B' }, { index: 4, value: 1, min: 0, max: 1 }, 'hardware');
    assert(bh.indexOf('data-sm-control-type="button"') !== -1, 'button renders ' + btnStyles[bsi]);
  }

  var dispStyles = ['lcd_2line', 'seven_seg', 'curve_filter', 'curve_env', 'fm_algo', 'mod_matrix'];
  for (var di = 0; di < dispStyles.length; di++) {
    var dh = C.renderDisplayControlHtml({ type: 'display', style: dispStyles[di], title: '<script>d</script>' }, { patchName: 'Test Patch', activeReadout: 'Cut 64', value: 42, modRoutes: [{ src: 'LFO', dst: 'Cut', amt: '+20%' }] }, 'hardware');
    assert(dh.indexOf('data-sm-display-type="' + dispStyles[di] + '"') !== -1, 'display renders ' + dispStyles[di]);
    assert(dh.indexOf('<script>') === -1, 'display escapes XSS title');
  }

  var framers = [
    { type: 'divider', style: 'hairline' },
    { type: 'spacer', style: 'empty' },
    { type: 'silkscreen_label', style: 'header', text: '<script>lbl</script>' },
    { type: 'signal_arrow', style: 'inline', direction: 'right', text: 'OUT' },
    { type: 'led_indicator', style: 'jewel', label: 'SYNC', ledColor: 'green', bindStatus: 'two_way' }
  ];
  for (var fri = 0; fri < framers.length; fri++) {
    var frh = C.renderDisplayControlHtml(framers[fri], { statusFlags: { two_way: true } }, 'hardware');
    assert(frh.length > 0 && frh.indexOf('<script>') === -1, 'framer renders & escapes ' + framers[fri].type);
  }
})();

/* ---------- 14. panel_renderer Stage Mounting (xl7 & ms2000 x 3 skins) ---------- */
(function () {
  var pStore = SM.createStore();
  var pThemes = ['hardware', 'metal', 'vector'];
  var pSynths = ['xl7', 'ms2000'];
  for (var ti = 0; ti < pThemes.length; ti++) {
    pStore.setTheme(pThemes[ti]);
    for (var si = 0; si < pSynths.length; si++) {
      var sid = pSynths[si];
      pStore.selectSynth(sid);
      var host = makeEl('div');
      var stage = SM.Stages.get('panel_renderer')();
      stage.mount(host, pStore);
      assert(host.innerHTML.indexOf('data-sm-stage="panel_renderer"') !== -1, 'panel_renderer mounted for ' + sid + '/' + pThemes[ti]);
      assert(host.innerHTML.indexOf('Protocol:') !== -1, 'panel_renderer shows Protocol badge for ' + sid);
      assert(host.innerHTML.indexOf('Panel:') !== -1, 'panel_renderer shows Panel badge for ' + sid);
      assert(host.innerHTML.indexOf('data-sm-panel-id="' + SM.PANELS[sid].id + '"') !== -1, 'panel_renderer panel id matches for ' + sid);
      stage.unmount();
      assertEq(host.innerHTML, '', 'panel_renderer unmount clears host');
    }
  }
})();

/* ---------- 15. SM.Panels Validator & Simple YAML Parser ---------- */
(function () {
  assert(Boolean(SM.Panels && typeof SM.Panels.validatePanel === 'function'), 'SM.Panels.validatePanel exported');
  assert(Boolean(SM.Panels && typeof SM.Panels.parseSimplePanelText === 'function'), 'SM.Panels.parseSimplePanelText exported');

  var msReport = SM.Panels.validatePanel(SM.PANELS.ms2000, SM.SYNTHS.ms2000);
  assertEq(msReport.valid, true, 'MS2000 blueprint validates cleanly');
  assertEq(msReport.errors.length, 0, 'MS2000 blueprint has 0 errors');
  assertEq(msReport.coverage.mapped_params, 55, 'MS2000 maps 55 params');
  assertEq(msReport.coverage.total_params, 55, 'MS2000 total 55 params');

  /* Missing param */
  var badParamPanel = {
    schema: 'patchscreen.panel/v1', id: 'bad.param', profile_id: 'korg.ms2000', name: 'Bad Param',
    chassis: { columns: 12 },
    sections: [{ id: 's1', title: 'S1', col: 1, row: 1, colSpan: 4, grid: { cols: 2, rows: 1 }, controls: [{ type: 'knob', param: 'nope.missing', col: 1, row: 1 }] }]
  };
  var badParamRep = SM.Panels.validatePanel(badParamPanel, SM.SYNTHS.ms2000);
  assertEq(badParamRep.valid, false, 'missing param fails validation');
  assert(badParamRep.errors.some(function (e) { return e.code === 'PARAM_NOT_FOUND'; }), 'reports PARAM_NOT_FOUND');

  /* Grid overlap */
  var overlapPanel = {
    schema: 'patchscreen.panel/v1', id: 'bad.overlap', profile_id: 'korg.ms2000', name: 'Overlap',
    chassis: { columns: 12 },
    sections: [{ id: 's1', title: 'S1', col: 1, row: 1, colSpan: 4, grid: { cols: 2, rows: 1 }, controls: [
      { type: 'knob', param: 'timbre1.filter.cutoff', col: 1, row: 1, colSpan: 2 },
      { type: 'knob', param: 'timbre1.filter.resonance', col: 2, row: 1 }
    ] }]
  };
  var overlapRep = SM.Panels.validatePanel(overlapPanel, SM.SYNTHS.ms2000);
  assertEq(overlapRep.valid, false, 'grid overlap fails validation');
  assert(overlapRep.errors.some(function (e) { return e.code === 'GRID_OVERLAP'; }), 'reports GRID_OVERLAP');

  /* Unknown style */
  var badStylePanel = {
    schema: 'patchscreen.panel/v1', id: 'bad.style', profile_id: 'korg.ms2000', name: 'Bad Style',
    chassis: { columns: 12 },
    sections: [{ id: 's1', title: 'S1', col: 1, row: 1, colSpan: 4, grid: { cols: 2, rows: 1 }, controls: [
      { type: 'knob', style: 'lava_lamp', param: 'timbre1.filter.cutoff', col: 1, row: 1 }
    ] }]
  };
  assert(SM.Panels.validatePanel(badStylePanel, SM.SYNTHS.ms2000).errors.some(function (e) { return e.code === 'UNKNOWN_STYLE'; }), 'reports UNKNOWN_STYLE');

  /* XSS <script> hygiene */
  var xssPanel = {
    schema: 'patchscreen.panel/v1', id: 'bad.xss', profile_id: 'korg.ms2000', name: '<script>alert(1)</script>',
    chassis: { columns: 12 },
    sections: [{ id: 's1', title: 'S1', col: 1, row: 1, colSpan: 4, grid: { cols: 1, rows: 1 }, controls: [
      { type: 'silkscreen_label', text: 'OK' }
    ] }]
  };
  assert(SM.Panels.validatePanel(xssPanel, SM.SYNTHS.ms2000).errors.some(function (e) { return e.code === 'HYGIENE_VIOLATION'; }), 'reports HYGIENE_VIOLATION on <script>');

  /* YAML subset parser */
  var sampleYaml = [
    '# comment',
    'schema: patchscreen.panel/v1',
    'id: test.yaml.panel',
    'profile_id: korg.ms2000',
    'name: "YAML Test"',
    'chassis:',
    '  columns: 12',
    '  show_part_strip: false',
    'sections:',
    '  - id: f_sec',
    '    title: "FILTER"',
    '    colSpan: 6',
    '    grid: { cols: 2, rows: 1 }',
    '    controls:',
    '      - { type: knob, style: pointer, param: "timbre1.filter.cutoff", col: 1, row: 1 }',
    '      - { type: knob, style: pointer, param: "timbre1.filter.resonance", col: 2, row: 1 }'
  ].join('\n');
  var parsedYaml = SM.Panels.parseSimplePanelText(sampleYaml);
  assertEq(parsedYaml.schema, 'patchscreen.panel/v1', 'YAML parser reads schema');
  assertEq(parsedYaml.chassis.columns, 12, 'YAML parser reads nested int');
  assertEq(parsedYaml.chassis.show_part_strip, false, 'YAML parser reads boolean');
  assertEq(parsedYaml.sections[0].controls.length, 2, 'YAML parser reads flow controls');
  assertEq(SM.Panels.validatePanel(parsedYaml, SM.SYNTHS.ms2000).valid, true, 'parsed YAML passes validatePanel');
})();

/* ---------- 16. Wave 2: v1.5 Controls, PanelEditor, Canonical YAML, CRUD & Trace Zero-Leak ---------- */
(function () {
  var C = SM.Components;
  assert(typeof C.renderWheelCardHtml === 'function', 'renderWheelCardHtml exported');
  assert(typeof C.renderPatchBayHtml === 'function', 'renderPatchBayHtml exported');
  assert(Boolean(SM.PanelEditor && typeof SM.PanelEditor.createEditor === 'function'), 'SM.PanelEditor exported');
  assert(typeof SM.Panels.serializePanelToYaml === 'function', 'SM.Panels.serializePanelToYaml exported');
  assertEq(SM.PanelEditor.PALETTE_TYPES.length, 13, 'palette has all 13 control types');

  /* v1.5 wheel styles x 3 skins */
  var wStyles = ['pitch_wheel', 'mod_wheel', 'xy_pad', 'joystick'];
  var wThemes = ['hardware', 'metal', 'vector'];
  for (var wt = 0; wt < wThemes.length; wt++) {
    for (var ws = 0; ws < wStyles.length; ws++) {
      var wh = C.renderBasicControlHtml({ type: 'wheel', style: wStyles[ws], label: '<script>w</script>' }, { index: 0, value: 64, indexY: 1, valueY: 32, min: 0, max: 127 }, wThemes[wt]);
      assert(wh.indexOf('data-sm-control-type="wheel"') !== -1, 'wheel renders ' + wStyles[ws] + '/' + wThemes[wt]);
      assert(wh.indexOf('data-sm-style="' + wStyles[ws] + '"') !== -1, 'wheel style attr ' + wStyles[ws]);
      assert(wh.indexOf('<script>') === -1, 'wheel escapes XSS');
    }
  }

  /* v1.5 patch_bay styles x 3 skins */
  var pbStyles = ['jack_grid', 'virtual_cords'];
  for (var pt = 0; pt < wThemes.length; pt++) {
    for (var ps = 0; ps < pbStyles.length; ps++) {
      var pbh = C.renderDisplayControlHtml({
        type: 'patch_bay', style: pbStyles[ps], title: '<script>pb</script>',
        jacks: [{ id: 'j1', label: 'CV IN', kind: 'in', role: 'mod' }, { id: 'j2', label: 'ENV OUT', kind: 'out', role: 'tone' }]
      }, { modRoutes: [{ src: 'ENV', dst: 'CUT', amt: '+40%' }] }, wThemes[pt]);
      assert(pbh.indexOf('data-sm-patchbay="1"') !== -1, 'patch_bay renders ' + pbStyles[ps] + '/' + wThemes[pt]);
      assert(pbh.indexOf('<script>') === -1, 'patch_bay escapes XSS');
    }
  }

  /* Contract C validation: valid wheel + patch_bay + negative cases */
  var v15Valid = {
    schema: 'patchscreen.panel/v1', id: 'test.v15.panel', profile_id: 'korg.ms2000', name: 'V15 Test',
    chassis: { columns: 12 },
    sections: [{
      id: 'perf', title: 'PERF', col: 1, row: 1, colSpan: 12, grid: { cols: 4, rows: 1 },
      controls: [
        { type: 'wheel', style: 'pitch_wheel', param: 'timbre1.osc2.semitone', mode: 'bipolar', springReturn: true, col: 1, row: 1 },
        { type: 'wheel', style: 'xy_pad', params: { x: 'timbre1.filter.cutoff', y: 'timbre1.filter.resonance' }, col: 2, row: 1 },
        { type: 'wheel', style: 'joystick', param: 'timbre1.filter.cutoff', paramY: 'timbre1.filter.resonance', col: 3, row: 1 },
        { type: 'patch_bay', style: 'jack_grid', jacks: [{ id: 'a', label: 'IN', kind: 'in', role: 'mod' }, { id: 'b', label: 'OUT', kind: 'out', role: 'tone' }], col: 4, row: 1 }
      ]
    }]
  };
  assertEq(SM.Panels.validatePanel(v15Valid, SM.SYNTHS.ms2000).valid, true, 'v1.5 wheel & patch_bay pass validatePanel');

  var v15BadWheel = {
    schema: 'patchscreen.panel/v1', id: 'bad.wheel', profile_id: 'korg.ms2000', name: 'Bad Wheel',
    chassis: { columns: 12 },
    sections: [{ id: 's', title: 'S', col: 1, row: 1, colSpan: 4, grid: { cols: 1, rows: 1 }, controls: [{ type: 'wheel', style: 'mod_wheel', col: 1, row: 1 }] }]
  };
  assertEq(SM.Panels.validatePanel(v15BadWheel, SM.SYNTHS.ms2000).valid, false, 'mod_wheel without param rejected');

  var v15BadJack = {
    schema: 'patchscreen.panel/v1', id: 'bad.jack', profile_id: 'korg.ms2000', name: 'Bad Jack',
    chassis: { columns: 12 },
    sections: [{ id: 's', title: 'S', col: 1, row: 1, colSpan: 4, grid: { cols: 1, rows: 1 }, controls: [{ type: 'patch_bay', jacks: [{ id: 'j', label: 'X', kind: 'bidi' }], col: 1, row: 1 }] }]
  };
  assertEq(SM.Panels.validatePanel(v15BadJack, SM.SYNTHS.ms2000).valid, false, 'patch_bay jack kind!=in|out rejected');

  /* Play Mode quietness + Edit Layout handoff */
  var edStore = SM.createStore();
  edStore.selectSynth('ms2000');
  var prHost = makeEl('div');
  var prStage = SM.Stages.get('panel_renderer')();
  prStage.mount(prHost, edStore);
  assert(prHost.innerHTML.indexOf('data-sm-pr-edit="1"') !== -1, 'Play Mode renders quiet Edit Layout button');
  assert(prHost.innerHTML.indexOf('data-sm-panel-editor="1"') === -1, 'Play Mode shows zero editor chrome');
  assertEq(prStage.enterEditMode(), true, 'enterEditMode switches to editor');
  assert(prHost.innerHTML.indexOf('data-sm-panel-editor="1"') !== -1, 'Edit Mode mounts PanelEditor');
  prStage.exitEditMode();
  assert(prHost.innerHTML.indexOf('data-sm-panel-editor="1"') === -1, 'exitEditMode returns to Play Mode');
  prStage.unmount();

  /* PanelEditor Copy-on-Edit, Inspector, Nudge, Undo/Redo (50-step cap), Blank/Dup/Import */
  var origName = SM.PANELS.ms2000.name;
  var edHost = makeEl('div');
  var editor = SM.PanelEditor.createEditor({});
  editor.mount(edHost, edStore, SM.PANELS.ms2000);
  editor.selectControl([0], 0);
  editor.updateControl({ label: 'CUSTOM LCD' });
  assertEq(SM.PANELS.ms2000.name, origName, 'Copy-on-Edit never mutates official SM.PANELS');
  assertEq(editor.getWorkingPanel().sections[0].controls[0].label, 'CUSTOM LCD', 'Inspector updateControl applies');

  /* Undo / Redo */
  assertEq(editor.undo(), true, 'editor undo works');
  assert(editor.getWorkingPanel().sections[0].controls[0].label !== 'CUSTOM LCD', 'undo reverted label');
  assertEq(editor.redo(), true, 'editor redo works');
  assertEq(editor.getWorkingPanel().sections[0].controls[0].label, 'CUSTOM LCD', 'redo restored label');

  /* Blank panel + add control + nudge + collision guard + swap */
  editor.newBlankPanel();
  assertEq(editor.getWorkingPanel().sections.length, 1, 'newBlankPanel starts with 1 section');
  var a1 = editor.addControlToSection([0], 'knob', 1, 1);
  assertEq(a1.ok, true, 'addControlToSection knob at (1,1)');
  var a2 = editor.addControlToSection([0], 'button', 2, 1);
  assertEq(a2.ok, true, 'addControlToSection button at (2,1)');
  editor.selectControl([0], 0);
  assertEq(editor.nudgeControl('left').ok, false, 'nudge left at col 1 blocked OOB');
  var swapRes = editor.nudgeControl('right');
  assertEq(swapRes.ok, true, 'nudge right swaps 1x1 neighbors');
  assertEq(swapRes.swapped, true, 'swap flag set');
  assertEq(editor.getWorkingPanel().sections[0].controls[0].col, 2, 'swapped knob moved to col 2');
  assertEq(editor.getWorkingPanel().sections[0].controls[1].col, 1, 'swapped button moved to col 1');

  /* 50-step Undo stack cap */
  for (var h = 0; h < 60; h++) {
    editor.updateSection({ title: 'SEC ' + h });
  }
  var undoCount = 0;
  while (editor.undo()) undoCount += 1;
  assertEq(undoCount, 50, 'Undo stack capped at 50 steps');

  /* Duplicate + Import YAML + Canonical YAML round-trip */
  var dupP = editor.duplicatePanel();
  assert(dupP.name.indexOf('(Copy)') !== -1, 'duplicatePanel appends (Copy)');
  var withInternal = SM.PANELS.ms2000;
  var yamlOut = SM.Panels.serializePanelToYaml({
    schema: 'patchscreen.panel/v1', id: 'rt.test', profile_id: 'korg.ms2000', name: 'Round Trip',
    _source: 'ui_view', _validation: { valid: true }, has_official_base: true,
    chassis: { columns: 12, default_skin: 'hardware' },
    sections: [{ id: 's1', title: 'S1', col: 1, row: 1, colSpan: 6, grid: { cols: 2, rows: 1 }, controls: [
      { type: 'knob', style: 'pointer', col: 1, row: 1, param: 'timbre1.filter.cutoff', label: 'Cut' }
    ] }]
  });
  assert(yamlOut.indexOf('_source') === -1 && yamlOut.indexOf('_validation') === -1 && yamlOut.indexOf('has_official_base') === -1, 'canonical YAML strips internal metadata keys');
  var rtParsed = SM.Panels.parseSimplePanelText(yamlOut);
  assertEq(SM.Panels.validatePanel(rtParsed, SM.SYNTHS.ms2000).valid, true, 'canonical YAML round-trips cleanly');
  assertEq(editor.importYaml(yamlOut).ok, true, 'importYaml loads canonical YAML');
  void withInternal;

  /* Volatile Trace Photo zero-leak invariant */
  var traceSecret = 'data:image/png;base64,TRACE_SECRET_BYTES_XYZ_999';
  editor.setTracePhoto(traceSecret, { opacity: 0.4, scale: 120, offsetX: 5, offsetY: -3 });
  assertEq(editor.getTraceState().hasImage, true, 'trace photo loaded into private closure');
  assert(edHost.innerHTML.indexOf('data-sm-pe-trace-overlay="1"') !== -1, 'trace overlay rendered in edit mode');
  assert(JSON.stringify(editor.getWorkingPanel()).indexOf('TRACE_SECRET') === -1, 'trace NEVER leaks into workingPanel');
  assert(editor.exportYaml().indexOf('TRACE_SECRET') === -1, 'trace NEVER leaks into exported YAML');
  assert(JSON.stringify(localStorage._dump()).indexOf('TRACE_SECRET') === -1, 'trace NEVER leaks into localStorage');
  editor.unmount();
  assertEq(editor.getTraceState().hasImage, false, 'trace wiped on unmount()');
  assertEq(edHost.innerHTML, '', 'editor unmount clears host');

  /* store.saveUserPanel / listPanels / deleteUserPanel override precedence */
  var uCopy = JSON.parse(JSON.stringify(SM.PANELS.ms2000));
  uCopy.name = 'Korg MS2000 (My Studio)';
  var sRes = edStore.saveUserPanel('ms2000', uCopy);
  assertEq(sRes.ok, true, 'saveUserPanel succeeds locally');
  assertEq(edStore.getPanel('ms2000').name, 'Korg MS2000 (My Studio)', 'getPanel returns user override');
  assertEq(edStore.getPanel('ms2000')._source, 'ui_view', 'user override tagged _source: ui_view');
  assertEq(edStore.getPanel('ms2000').has_official_base, true, 'override marks has_official_base: true');
  assertEq(edStore.getActivePanelId('ms2000'), 'official.korg_ms2000.hardware', 'active panel id set');
  assertEq(edStore.deleteUserPanel('ms2000', 'official.korg_ms2000.hardware').ok, true, 'deleteUserPanel succeeds');
  assertEq(edStore.getPanel('ms2000').name, SM.PANELS.ms2000.name, 'deleteUserPanel restores official base');
  assertEq(edStore.getPanel('ms2000')._source, 'panel_file', 'restored base tagged panel_file');
})();

/* ---------- 16b. Slide-out Patch Drawer & Multi Mixer Stage ---------- */
(function () {
  var dmStore = SM.createStore();
  dmStore.selectSynth('xl7');
  assertEq(dmStore.getScreen(), 'main', 'drawer test starts on main screen');
  assertEq(dmStore.isPatchDrawerOpen(), false, 'patch drawer starts closed');

  /* open / close / toggle / subTab */
  dmStore.openPatchDrawer();
  assertEq(dmStore.isPatchDrawerOpen(), true, 'openPatchDrawer opens drawer');
  assertEq(dmStore.getScreen(), 'main', 'openPatchDrawer keeps screen main');
  var drawerHtml = SM.Components.renderPatchDrawerHtml(dmStore, {});
  assert(drawerHtml.indexOf('sm-patch-drawer-head') !== -1, 'renderPatchDrawerHtml renders drawer header');
  assert(drawerHtml.indexOf('data-sm-drawer-close') !== -1, 'renderPatchDrawerHtml renders close button');
  assert(drawerHtml.indexOf('sm-util-patch-card') !== -1, 'renderPatchDrawerHtml renders patch cards');
  assert(drawerHtml.indexOf('Patches') !== -1 && drawerHtml.indexOf('XL-7') !== -1, 'drawer header titles active synth');
  assert(drawerHtml.length > 0, 'patch drawer renders');

  dmStore.closePatchDrawer();
  assertEq(dmStore.isPatchDrawerOpen(), false, 'closePatchDrawer closes drawer');
  dmStore.togglePatchDrawer('hw');
  assertEq(dmStore.isPatchDrawerOpen(), true, 'togglePatchDrawer opens drawer');
  assertEq(dmStore.getPatchDrawerSubTab(), 'hw', 'togglePatchDrawer sets hw sub-tab');
  var hwDrawerHtml = SM.Components.renderPatchDrawerHtml(dmStore, {});
  assert(hwDrawerHtml.indexOf('Synth Memory (Beta)') !== -1, 'drawer hw sub-tab renders Synth Memory');
  dmStore.togglePatchDrawer();
  assertEq(dmStore.isPatchDrawerOpen(), false, 'second togglePatchDrawer closes drawer');

  /* openUtility closes drawer; openPatchDrawer from utility switches back to main */
  dmStore.openPatchDrawer('library');
  assertEq(dmStore.isPatchDrawerOpen(), true, 'drawer reopened before openUtility');
  dmStore.openUtility('setup');
  assertEq(dmStore.getScreen(), 'utility', 'openUtility enters utility screen');
  assertEq(dmStore.isPatchDrawerOpen(), false, 'openUtility closes open patch drawer');
  dmStore.openPatchDrawer();
  assertEq(dmStore.isPatchDrawerOpen(), true, 'openPatchDrawer reopens from utility');
  assertEq(dmStore.getScreen(), 'main', 'openPatchDrawer returns screen to main');
  dmStore.closePatchDrawer();

  /* Browse… button in PatchBar toggles drawer while keeping screen === 'main' */
  var pbClosedHtml = SM.Components.renderPatchBarHtml(dmStore, {});
  assert(pbClosedHtml.indexOf('data-sm-patch-browse="1"') !== -1, 'PatchBar renders Browse… button');
  assert(pbClosedHtml.indexOf('aria-expanded="false"') !== -1, 'Browse… aria-expanded=false when closed');
  var browseBtn = makeEl('button');
  var pbRoot = makeEl('div');
  pbRoot.querySelector = function (sel) {
    if (sel === '[data-sm-patch-browse]') return browseBtn;
    return null;
  };
  var pbNotifyCount = 0;
  SM.Components.bindPatchBar(pbRoot, dmStore, {}, function () { pbNotifyCount += 1; });
  assertEq(typeof browseBtn.listeners.click, 'function', 'bindPatchBar attaches click handler to Browse…');
  browseBtn.listeners.click();
  assertEq(dmStore.isPatchDrawerOpen(), true, 'clicking Browse… opens patch drawer');
  assertEq(dmStore.getScreen(), 'main', 'clicking Browse… keeps screen === main');
  assert(pbNotifyCount >= 1, 'clicking Browse… triggers rerender callback');
  var pbOpenHtml = SM.Components.renderPatchBarHtml(dmStore, {});
  assert(pbOpenHtml.indexOf('aria-expanded="true"') !== -1, 'Browse… aria-expanded=true when open');
  browseBtn.listeners.click();
  assertEq(dmStore.isPatchDrawerOpen(), false, 'clicking Browse… again closes patch drawer');

  /* multi_mixer stage routing across multitimbral & mono-timbral synths */
  var multiSynths = ['xl7', 'p2000', 'tx81z', 'ms2000'];
  for (var mi = 0; mi < multiSynths.length; mi++) {
    dmStore.selectSynth(multiSynths[mi]);
    dmStore.setLayout('multi_mixer');
    assertEq(dmStore.getLayout(), 'multi_mixer', multiSynths[mi] + ' accepts multi_mixer layout');
  }
  dmStore.selectSynth('xl7');
  dmStore.setLayout('multi_mixer');
  dmStore.selectSynth('p2000');
  assertEq(dmStore.getLayout(), 'multi_mixer', 'multi_mixer preserved across xl7 -> p2000');
  dmStore.selectSynth('m1000');
  assertEq(dmStore.getLayout(), 'custom_grid', 'multi_mixer resets to custom_grid on mono-timbral m1000');
  dmStore.setLayout('multi_mixer');
  assertEq(dmStore.getLayout(), 'custom_grid', 'setLayout(multi_mixer) blocked on mono-timbral m1000');

  /* multi_mixer fallback rendering on mono-timbral m1000 */
  var m1kMixHost = makeEl('div');
  var m1kMixStage = SM.Stages.get('multi_mixer')();
  m1kMixStage.mount(m1kMixHost, dmStore);
  assert(m1kMixHost.innerHTML.indexOf('single-part synth') !== -1, 'multi_mixer renders fallback on m1000');
  assert(m1kMixHost.innerHTML.indexOf('data-sm-mixer-back="1"') !== -1, 'm1000 fallback renders Back to Standard button');
  m1kMixStage.unmount();

  /* multi_mixer mounts across all 3 skins */
  dmStore.selectSynth('xl7');
  dmStore.setLayout('multi_mixer');
  var mixThemes = ['hardware', 'metal', 'vector'];
  for (var mti = 0; mti < mixThemes.length; mti++) {
    dmStore.setTheme(mixThemes[mti]);
    var mmHost = makeEl('div');
    var mmStage = SM.Stages.get('multi_mixer')();
    mmStage.mount(mmHost, dmStore);
    assert(mmHost.innerHTML.indexOf('data-sm-stage="multi_mixer"') !== -1, 'multi_mixer mounts on ' + mixThemes[mti]);
    assert(mmHost.innerHTML.indexOf('data-sm-mixer-strip="16"') !== -1, 'multi_mixer renders 16 strips for xl7 on ' + mixThemes[mti]);
    assert(mmHost.innerHTML.indexOf('data-sm-mixer-vol="1"') !== -1 && mmHost.innerHTML.indexOf('data-sm-mixer-pan="1"') !== -1, 'multi_mixer renders Volume and Pan sliders');
    assert(mmHost.innerHTML.indexOf('data-sm-mixer-mute="1"') !== -1 && mmHost.innerHTML.indexOf('data-sm-mixer-patch="1"') !== -1, 'multi_mixer renders Mute and Patch controls');
    assert(mmHost.innerHTML.length > 0, 'multi_mixer renders');
    assert(mmHost.innerHTML.indexOf('data-sm-mixer-solo="1"') !== -1 && mmHost.innerHTML.indexOf('data-sm-mixer-solo="16"') !== -1, 'multi_mixer renders Solo on every strip on ' + mixThemes[mti]);
    assert(mmHost.innerHTML.indexOf('data-sm-mixer-fader="1"') !== -1 && mmHost.innerHTML.indexOf('data-sm-mixer-knob="1"') !== -1, 'multi_mixer renders a vertical fader and a pan knob on ' + mixThemes[mti]);
    assert(mmHost.innerHTML.indexOf('sm-hw-fader-track') !== -1 && mmHost.innerHTML.indexOf('<svg') !== -1, 'multi_mixer draws the shared fader track and knob SVG on ' + mixThemes[mti]);
    assert(mmHost.innerHTML.indexOf('data-sm-mixer-bank=') === -1, '16 strips fit one row when width is unknown: no bank tabs on ' + mixThemes[mti]);
    assert(mmHost.innerHTML.indexOf('is-off-bank') === -1, 'no strip is hidden when all 16 fit on ' + mixThemes[mti]);
    var mmStripsHtml = mmHost.innerHTML.slice(mmHost.innerHTML.indexOf('sm-mixer-bankrow'));
    assert(mmStripsHtml.indexOf('-pill') === -1 && mmStripsHtml.indexOf('-badge') === -1 && mmStripsHtml.indexOf('-chip') === -1, 'mixer bank row and strips carry no pill, badge or chip classes on ' + mixThemes[mti]);
    mmStage.unmount();
  }

  /* Per-part Volume, Pan, Mute, and Patch persistence */
  dmStore.setChannelVolume(2, 83);
  dmStore.setChannelPan(2, 24);
  dmStore.setChannelMuted(2, true);
  dmStore.setChannelPatch(2, 'xl7-warm-pad');
  dmStore.setChannelPan(3, 999);
  assertEq(dmStore.getChannelPan(3), 127, 'setChannelPan clamps high to 127');
  dmStore.setChannelPan(3, -5);
  assertEq(dmStore.getChannelPan(3), 0, 'setChannelPan clamps low to 0');
  var reloadStore = SM.createStore();
  reloadStore.selectSynth('xl7');
  assertEq(reloadStore.getChannelVolume(2), 83, 'part 2 Volume persisted');
  assertEq(reloadStore.getChannelPan(2), 24, 'part 2 Pan persisted');
  assertEq(reloadStore.isChannelMuted(2), true, 'part 2 Mute persisted');
  assertEq(reloadStore.getChannelPatchName(2), SM.SYNTHS.xl7.patches.filter(function (p) { return p.id === 'xl7-warm-pad'; })[0].name, 'part 2 Patch persisted');

  /* Clicking Edit on a part calls setPart(ch) + setLayout('custom_grid') */
  var editBtn = makeEl('button');
  editBtn.setAttribute('data-sm-mixer-edit', '4');
  var mmBindHost = makeEl('div');
  mmBindHost.querySelectorAll = function (sel) {
    if (sel === '[data-sm-mixer-edit]') return [editBtn];
    return [];
  };
  var editStage = SM.Stages.get('multi_mixer')();
  dmStore.setLayout('multi_mixer');
  editStage.mount(mmBindHost, dmStore);
  assertEq(typeof editBtn.listeners.click, 'function', 'multi_mixer binds Edit click handler');
  editBtn.listeners.click();
  assertEq(dmStore.activePart, 4, 'Edit button calls setPart(4)');
  assertEq(dmStore.getLayout(), 'custom_grid', 'Edit button switches layout to custom_grid');
  editStage.unmount();

  /* Narrow container: 16 parts fall back to banks of 8, every strip stays in the markup */
  var narrowMixHost = makeEl('div');
  narrowMixHost.clientWidth = 600;
  var narrowMixStage = SM.Stages.get('multi_mixer')();
  dmStore.setLayout('multi_mixer');
  dmStore.setPart(1);
  narrowMixStage.mount(narrowMixHost, dmStore);
  assert(narrowMixHost.innerHTML.indexOf('data-sm-mixer-bank="0"') !== -1 && narrowMixHost.innerHTML.indexOf('data-sm-mixer-bank="1"') !== -1, 'narrow mixer renders two bank tabs for 16 parts');
  assert(narrowMixHost.innerHTML.indexOf('data-sm-mixer-bank="2"') === -1, 'narrow 16-part mixer has exactly two banks of 8');
  assert(narrowMixHost.innerHTML.indexOf('data-sm-mixer-strip="16"') !== -1, 'narrow mixer keeps strip 16 in the markup');
  assert(/class="[^"]*is-off-bank[^"]*" data-sm-mixer-strip="9"/.test(narrowMixHost.innerHTML), 'narrow mixer hides strip 9 while bank 1-8 is shown');
  assert(!/class="[^"]*is-off-bank[^"]*" data-sm-mixer-strip="8"/.test(narrowMixHost.innerHTML), 'narrow mixer shows strip 8 in bank 1-8');
  narrowMixStage.unmount();
  dmStore.setPart(12);
  narrowMixStage = SM.Stages.get('multi_mixer')();
  narrowMixStage.mount(narrowMixHost, dmStore);
  assert(/class="[^"]*is-off-bank[^"]*" data-sm-mixer-strip="1"/.test(narrowMixHost.innerHTML), 'narrow mixer opens on the bank holding the active part (hides strip 1)');
  assert(!/class="[^"]*is-off-bank[^"]*" data-sm-mixer-strip="12"/.test(narrowMixHost.innerHTML), 'narrow mixer shows the active part 12');
  narrowMixStage.unmount();
  dmStore.setPart(1);

  /* Clicking Solo toggles store solo for that part */
  var soloBtn = makeEl('button');
  soloBtn.setAttribute('data-sm-mixer-solo', '6');
  var soloBindHost = makeEl('div');
  soloBindHost.querySelectorAll = function (sel) {
    if (sel === '[data-sm-mixer-solo]') return [soloBtn];
    return [];
  };
  var soloStage = SM.Stages.get('multi_mixer')();
  dmStore.setLayout('multi_mixer');
  soloStage.mount(soloBindHost, dmStore);
  assertEq(typeof soloBtn.listeners.click, 'function', 'multi_mixer binds Solo click handler');
  soloBtn.listeners.click();
  assertEq(dmStore.isChannelSoloed(6), true, 'Solo button solos part 6');
  soloBtn.listeners.click();
  assertEq(dmStore.isChannelSoloed(6), false, 'Solo button releases part 6');
  soloStage.unmount();

  /* Restore defaults so subsequent sections start clean */
  dmStore.setChannelVolume(2, 110);
  dmStore.setChannelPan(2, 64);
  dmStore.setChannelMuted(2, false);
  dmStore.setTheme('hardware');
  dmStore.setPart(1);
})();

/* ---------- 16c. Five Essential UX Features: QR SVG, MIDI Ping, Patch Diff, Scoped Mutate, Audition + Panic, Vault Backup ---------- */
(function () {
  /* 1. Zero-Dependency ISO/IEC 18004 QR Code Encoder & Inline SVG */
  var Q = SM.QrCode;
  assertEq(Q.encodeMatrix('').ok, false, 'QR rejects empty string');
  assertEq(Q.encodeMatrix(new Array(210).join('x')).ok, false, 'QR rejects payload exceeding V8-L');

  var qrV1 = Q.encodeMatrix('HELLO');
  assertEq(qrV1.ok, true, 'QR V1 encodes short text');
  assertEq(qrV1.version, 1, 'QR short text picks Version 1');
  assertEq(qrV1.size, 21, 'QR Version 1 matrix is 21x21');

  var pairUrl = 'http://imac-studio.local:48100/screen/xl7#token=a1b2c3d4e5f60718293a4b5c6d7e8f90';
  var qrPairA = Q.encodeMatrix(pairUrl);
  var qrPairB = Q.encodeMatrix(pairUrl);
  assertEq(qrPairA.ok, true, 'QR encodes LAN pairing URL with #token=');
  assert(qrPairA.version >= 4 && qrPairA.version <= 6, 'pairing URL selects Version 4..6');
  assertEq(qrPairA.size, 17 + 4 * qrPairA.version, 'QR matrix size equals 17 + 4*V');
  assertEq(JSON.stringify(qrPairA.modules), JSON.stringify(qrPairB.modules), 'QR matrix deterministic across calls');

  var longPairUrl = 'http://studio-rack-mac-mini.local:48100/screen/follow#token=0123456789abcdef0123456789abcdef0123456789abcdef0123456789ab';
  var qrV6 = Q.encodeMatrix(longPairUrl);
  assertEq(qrV6.ok, true, 'QR encodes ~120-char pairing URL in V6-L');
  assertEq(qrV6.version, 6, '120-char pairing URL picks 2-block Version 6-L');
  assertEq(qrV6.size, 41, 'Version 6-L matrix is 41x41');

  var qrSvg = Q.renderSvg(pairUrl, { ariaLabel: 'Pairing QR Code' });
  assert(qrSvg.indexOf('<svg ') === 0, 'QR renderSvg outputs inline <svg>');
  assert(qrSvg.indexOf('viewBox="0 0 ' + (qrPairA.size + 8) + ' ' + (qrPairA.size + 8) + '"') !== -1, 'QR SVG includes 4-module quiet zone viewBox');
  assert(qrSvg.indexOf('role="img"') !== -1 && qrSvg.indexOf('aria-label="Pairing QR Code"') !== -1, 'QR SVG has accessible role and aria-label');
  assert(qrSvg.indexOf('<path ') !== -1, 'QR SVG renders crisp module path');
  var xssQrSvg = Q.renderSvg('OK', { ariaLabel: '<script>x</script>' });
  assert(xssQrSvg.indexOf('<script>') === -1, 'QR SVG escapes aria-label XSS');

  /* Verify Setup pairing card renders inline QR SVG beside LAN URL */
  var origFetch = fetch;
  var origWinFetch = window.fetch;
  var capturedHttp = [];
  function syncProm(val) {
    return {
      then: function (fn) {
        var next = typeof fn === 'function' ? fn(val) : val;
        return (next && typeof next.then === 'function') ? next : syncProm(next);
      },
      'catch': function () { return this; }
    };
  }

  var eStore = SM.createStore();
  eStore.selectSynth('xl7');

  /* Offline Demo mode: Test MIDI Link ping + Vault Backup download + MIDI Audition fallback */
  var demoPing = eStore.pingInstrument();
  assertEq(demoPing.ok, false, 'Demo ping returns ok:false');
  assertEq(demoPing.mode, 'demo', 'Demo ping mode is demo');
  assertEq(demoPing.detail, 'Demo mode — connect Desktop Hub to test 5-pin DIN MIDI cabling', 'Demo ping honest message exact');
  assertEq(eStore.getToast().message, 'Demo mode — connect Desktop Hub to test 5-pin DIN MIDI cabling', 'Demo ping surfaces toast');

  eStore.openUtility('setup');
  var demoSetupHtml = SM.Components.renderUtilityHtml(eStore, {});
  assert(demoSetupHtml.indexOf('data-sm-ping-midi="1"') !== -1, 'Setup Synth Settings renders Test MIDI Link button');
  assert(demoSetupHtml.indexOf('data-sm-ping-status="1"') !== -1, 'Setup Synth Settings renders inline ping status');
  assert(demoSetupHtml.indexOf('Demo mode — connect Desktop Hub to test 5-pin DIN MIDI cabling') !== -1, 'Setup renders Demo ping fallback status');
  assert(demoSetupHtml.indexOf('data-sm-vault-download="1"') !== -1, 'Setup renders Download Vault Backup button');
  assert(demoSetupHtml.length > 0, 'Setup renders');

  /* 2A: Vault Insurance Backup headless fallback */
  var vaultRes = eStore.downloadVaultBackup();
  assertEq(vaultRes.ok, true, 'downloadVaultBackup succeeds');
  assertEq(vaultRes.fallback, true, 'downloadVaultBackup falls back cleanly in headless jsc');
  assert(vaultRes.json.indexOf('"schema": "patchscreen.backup/v1"') !== -1, 'Vault backup uses patchscreen.backup/v1 schema');
  var parsedVault = JSON.parse(vaultRes.json);
  assert(Array.isArray(parsedVault.patches) && Array.isArray(parsedVault.settings) && Array.isArray(parsedVault.hw_backups), 'Vault backup includes patches, settings, and hw_backups');

  /* 2B: Read-Only Visual Patch Diff (store.getPatchDiff + Compare Changes UI + Close/Esc) */
  eStore.setScreen('main');
  eStore.selectSynth('ms2000');
  eStore.selectPatch('ms2k-acid-lead');
  var cleanSavedDiff = eStore.getPatchDiff('saved');
  assertEq(cleanSavedDiff.mode, 'saved', 'getPatchDiff default saved mode');
  assertEq(cleanSavedDiff.count, 0, 'clean patch has 0 saved differences');
  assertEq(cleanSavedDiff.rows.length, 0, 'clean patch rows empty');
  assertEq(eStore.getPatchDiff('ab').count, 0, 'clean patch has 0 A/B differences');

  var abMenuOpenHtml = SM.Components.renderPatchBarHtml(eStore, { abMenuOpen: true });
  assert(abMenuOpenHtml.indexOf('data-sm-ab-diff="1"') !== -1, 'A/B menu renders Compare Changes…');
  assert(abMenuOpenHtml.indexOf('data-sm-mutate="subtle"') !== -1, 'A/B menu renders Mutate Tone (Subtle)');
  assert(abMenuOpenHtml.indexOf('data-sm-mutate="bold"') !== -1, 'A/B menu renders Mutate Tone (Bold)');

  var cleanDiffHtml = SM.Components.renderPatchBarHtml(eStore, { diffOpen: true, diffMode: 'saved' });
  assert(cleanDiffHtml.indexOf('No parameter differences.') !== -1, 'Compare popover shows "No parameter differences." when clean');
  assert(cleanDiffHtml.indexOf('data-sm-diff-mode="saved"') !== -1 && cleanDiffHtml.indexOf('data-sm-diff-mode="ab"') !== -1, 'Compare popover renders Current vs Saved | A vs B toggle');
  assert(cleanDiffHtml.indexOf('data-sm-diff-close="1"') !== -1, 'Compare popover renders Close button');

  var cutSlot = eStore.getParamSlotByKey('timbre1.filter.cutoff');
  var waveSlot = eStore.getParamSlotByKey('timbre1.osc1.wave');
  var origCut = eStore.getParamValue(cutSlot);
  eStore.beginGesture(1, cutSlot);
  eStore.setParam(1, cutSlot, origCut + 20);
  eStore.endGesture(1, cutSlot, origCut + 20);
  eStore.beginGesture(1, waveSlot);
  eStore.setParam(1, waveSlot, 3); /* Sin */
  eStore.endGesture(1, waveSlot, 3);

  var editedDiff = eStore.getPatchDiff('saved');
  assertEq(editedDiff.count, 2, 'getPatchDiff(saved) detects 2 changed params');
  assertEq(editedDiff.rows[0].key, 'timbre1.osc1.wave', 'diff row 0 key matches wave');
  assertEq(editedDiff.rows[0].fromText, 'Saw', 'diff row 0 formats enum Saw');
  assertEq(editedDiff.rows[0].toText, 'Sin', 'diff row 0 formats enum Sin');
  assertEq(editedDiff.rows[1].key, 'timbre1.filter.cutoff', 'diff row 1 key matches cutoff');
  assertEq(editedDiff.rows[1].delta, 20, 'diff row 1 delta is +20');

  var abDiff = eStore.getPatchDiff('ab');
  assertEq(abDiff.mode, 'ab', 'getPatchDiff(ab) mode is ab');
  assertEq(abDiff.count, 2, 'getPatchDiff(ab) detects 2 differences between A and B');
  assertEq(abDiff.rows[1].delta, -20, 'A->B delta reflects B minus A (-20)');

  var dirtyDiffHtml = SM.Components.renderPatchBarHtml(eStore, { diffOpen: true, diffMode: 'saved' });
  assert(dirtyDiffHtml.indexOf('Filter Cutoff') !== -1 && dirtyDiffHtml.indexOf('+20') !== -1, 'Compare popover renders changed parameter row and +20 delta');
  assert(dirtyDiffHtml.length > 0, 'Compare popover renders');

  /* Verify Esc and Close button close Compare popover via bindPatchBar */
  var diffUiState = { diffOpen: true, diffMode: 'saved' };
  var mockDiffPop = makeEl('div');
  var mockDiffClose = makeEl('button');
  var mockDiffHost = makeEl('div');
  mockDiffHost.querySelector = function (sel) {
    if (sel === '[data-sm-diff-popover]') return mockDiffPop;
    if (sel === '[data-sm-diff-close]') return mockDiffClose;
    return null;
  };
  SM.Components.bindPatchBar(mockDiffHost, eStore, diffUiState, function () {});
  mockDiffPop.listeners.keydown({ key: 'Escape', preventDefault: function () {} });
  assertEq(diffUiState.diffOpen, false, 'Esc key closes Compare popover');
  diffUiState.diffOpen = true;
  mockDiffClose.listeners.click();
  assertEq(diffUiState.diffOpen, false, 'Close button closes Compare popover');

  /* 3A: Scoped Smart Mutate (subtle 0.06 & bold 0.18 + strict safety blocklist + 1-step Undo) */
  eStore.selectPatch('ms2k-warm-brass');
  var msCount = SM.SYNTHS.ms2000.controls.length;
  var snapBefore = [];
  for (var mi = 0; mi < msCount; mi++) {
    snapBefore.push(eStore.getParamValue(mi));
  }
  var blockedKeys = [
    'global.pan',
    'timbre1.osc2.semitone',
    'timbre1.osc2.tune',
    'timbre1.mixer.osc1_level',
    'timbre1.mixer.osc2_level',
    'timbre1.mixer.noise_level',
    'timbre1.amp.level',
    'timbre1.eg1.attack',
    'timbre1.eg1.release',
    'timbre1.eg2.attack',
    'timbre1.eg2.release'
  ];
  var allowedKeys = [
    'timbre1.filter.cutoff',
    'timbre1.filter.resonance',
    'timbre1.filter.eg1_int',
    'timbre1.eg1.decay',
    'timbre1.eg1.sustain'
  ];

  var subtleRes = eStore.mutatePatch('subtle');
  assertEq(subtleRes.ok, true, 'mutatePatch(subtle) returns ok');
  assertEq(subtleRes.mode, 'subtle', 'mutatePatch(subtle) mode');
  assertEq(subtleRes.amount, 0.06, 'mutatePatch(subtle) uses 0.06 amount');
  assert(subtleRes.mutated >= allowedKeys.length, 'mutatePatch(subtle) mutates allowed controls');
  for (var bki = 0; bki < blockedKeys.length; bki++) {
    var bSlot = eStore.getParamSlotByKey(blockedKeys[bki]);
    assertEq(eStore.getParamValue(bSlot), snapBefore[bSlot], 'subtle mutate leaves blocked ' + blockedKeys[bki] + ' untouched');
  }
  for (var aki = 0; aki < allowedKeys.length; aki++) {
    var aSlot = eStore.getParamSlotByKey(allowedKeys[aki]);
    assert(eStore.getParamValue(aSlot) !== snapBefore[aSlot], 'subtle mutate changes allowed ' + allowedKeys[aki]);
  }
  eStore.undo();
  for (mi = 0; mi < msCount; mi++) {
    assertEq(eStore.getParamValue(mi), snapBefore[mi], '1-step Undo restores exact pre-mutate value at slot ' + mi);
  }

  var boldRes = eStore.mutatePatch('bold');
  assertEq(boldRes.mode, 'bold', 'mutatePatch(bold) mode');
  assertEq(boldRes.amount, 0.18, 'mutatePatch(bold) uses 0.18 amount');
  for (bki = 0; bki < blockedKeys.length; bki++) {
    var bSlot2 = eStore.getParamSlotByKey(blockedKeys[bki]);
    assertEq(eStore.getParamValue(bSlot2), snapBefore[bSlot2], 'bold mutate leaves blocked ' + blockedKeys[bki] + ' untouched');
  }
  eStore.undo();
  for (mi = 0; mi < msCount; mi++) {
    assertEq(eStore.getParamValue(mi), snapBefore[mi], '1-step Undo after bold mutate restores exact value at slot ' + mi);
  }

  /* 5 (S-04): Collapsible 1-Tap MIDI-Only Audition & 3-Layer Panic Strip */
  eStore.selectSynth('xl7');
  eStore.setPart(3);
  assertEq(eStore.isAuditionOpen(), false, 'Audition strip closed by default');
  var closedBarHtml = SM.Components.renderPatchBarHtml(eStore, {});
  assert(closedBarHtml.indexOf('data-sm-audition-toggle="1"') !== -1, 'PatchBar renders Audition toggle button');
  assert(closedBarHtml.indexOf('data-sm-audition-strip="1"') === -1, 'Audition strip hidden when closed');

  eStore.toggleAuditionOpen();
  assertEq(eStore.isAuditionOpen(), true, 'toggleAuditionOpen opens strip');
  var openBarHtml = SM.Components.renderPatchBarHtml(eStore, {});
  assert(openBarHtml.indexOf('data-sm-audition-strip="1"') !== -1, 'Audition strip rendered when open');
  assert(openBarHtml.indexOf('data-sm-audition-pad="note"') !== -1 && openBarHtml.indexOf('data-sm-audition-notes="60"') !== -1, 'Audition strip has Note (60)');
  assert(openBarHtml.indexOf('data-sm-audition-pad="maj"') !== -1 && openBarHtml.indexOf('data-sm-audition-notes="60,64,67"') !== -1, 'Audition strip has Maj (60,64,67)');
  assert(openBarHtml.indexOf('data-sm-audition-pad="min"') !== -1 && openBarHtml.indexOf('data-sm-audition-notes="60,63,67"') !== -1, 'Audition strip has Min (60,63,67)');
  assert(openBarHtml.indexOf('data-sm-audition-pad="m7"') !== -1 && openBarHtml.indexOf('data-sm-audition-notes="60,63,67,70"') !== -1, 'Audition strip has m7 (60,63,67,70)');
  assert(openBarHtml.indexOf('data-sm-audition-hold="1"') !== -1, 'Audition strip has Hold latch toggle');
  assert(openBarHtml.indexOf('data-sm-midi-panic="1"') !== -1, 'Audition strip has Panic button');
  assert(openBarHtml.length > 0, 'Audition strip renders');

  /* Offline Demo Audition + Hold + Panic */
  eStore.setAuditionHold(true);
  assertEq(eStore.isAuditionHold(), true, 'setAuditionHold(true) enables Hold');
  var demoAud = eStore.triggerAudition('chord', [60, 64, 67], { padId: 'maj' });
  assertEq(demoAud.ok, false, 'offline Demo triggerAudition returns ok:false');
  assertEq(demoAud.mode, 'demo', 'offline Demo triggerAudition mode is demo');
  assertEq(demoAud.part, 3, 'offline Demo triggerAudition uses activePart 3');
  assertEq(eStore.getToast().message, 'MIDI Audition sends real notes via Desktop Hub', 'offline Demo audition shows calm Hub toast');
  assertEq(eStore.getAuditionState().heldNotes.length, 3, 'Hold latches 3 chord notes');
  eStore.triggerAudition('panic', []);
  assertEq(eStore.isAuditionHold(), false, 'Panic clears Hold latch');
  assertEq(eStore.getAuditionState().heldNotes.length, 0, 'Panic clears heldNotes');

  /* Live Hub HTTP verification for QR Pairing Card, Test MIDI Link Ping & MIDI Audition + Panic */
  fetch = function (url, init) {
    capturedHttp.push({ url: String(url), init: init || {} });
    var payload = { ok: true };
    if (String(url).indexOf('/v1/hub/pairing') !== -1) {
      payload = {
        hub_id: 'studio-hub',
        bind_host: '0.0.0.0',
        port: 48100,
        lan_enabled: true,
        lan_hosts: ['imac-studio.local'],
        local_url: 'http://127.0.0.1:48100/screen/xl7#token=tok-qr-1',
        lan_urls: [pairUrl]
      };
    } else if (String(url).indexOf('/v1/midi/ports') !== -1) {
      payload = { inputs: ['MOTU MIDI'], outputs: ['MOTU MIDI'], active_in: 'MOTU MIDI', active_out: 'MOTU MIDI', mock_mode: false };
    } else if (String(url).indexOf('/ping') !== -1) {
      payload = { ok: true, inst_id: 'xl7', mode: 'live_din', latency_ms: 4, rx_bytes: 15, detail: 'E-MU XL-7 Device Inquiry OK' };
    } else if (String(url).indexOf('/audition') !== -1) {
      var reqBody = (init && init.body) ? JSON.parse(init.body) : {};
      payload = { ok: true, inst_id: 'xl7', action: reqBody.action || 'note_on', queued_messages: (reqBody.notes || []).length || 3 };
    }
    return syncProm({
      ok: true,
      status: 200,
      json: function () { return syncProm(payload); },
      text: function () { return syncProm(JSON.stringify(payload)); }
    });
  };
  window.fetch = fetch;

  wsInstances.length = 0;
  eStore.connectHub('ws://127.0.0.1:48100/v1/ws', 'tok-qr-1');
  var liveSock = wsInstances[wsInstances.length - 1];
  liveSock._open();
  liveSock._recvJson({
    v: '0.1',
    type: 'welcome',
    hub_id: 'studio-hub',
    client_id: 'c-ess-1',
    ui_bundle_hash: 'h-ess',
    instruments: [{ inst_id: 'xl7', inst_slot: 0, profile_id: 'emu.xl7_command_station', name: 'E-MU XL-7', online: true, two_way: true, confirmed: true }]
  });

  eStore.openUtility('setup');
  var liveSetupQrHtml = SM.Components.renderUtilityHtml(eStore, {});
  assert(liveSetupQrHtml.indexOf('data-sm-pair-qr="1"') !== -1, 'Live LAN Setup card renders data-sm-pair-qr');
  assert(liveSetupQrHtml.indexOf('aria-label="Pairing QR Code"') !== -1, 'Live LAN Setup card renders inline Pairing QR Code SVG');

  /* Live Test MIDI Link ping */
  capturedHttp = [];
  var livePingRes = null;
  eStore.pingInstrument().then(function (r) { livePingRes = r; });
  assertEq(capturedHttp.length, 1, 'pingInstrument issued 1 POST');
  assertEq(capturedHttp[0].url, 'http://127.0.0.1:48100/v1/instruments/xl7/ping', 'pingInstrument exact endpoint');
  assertEq(capturedHttp[0].init.method, 'POST', 'pingInstrument uses POST');
  assertEq(capturedHttp[0].init.headers.Authorization, 'Bearer tok-qr-1', 'pingInstrument sends Bearer token');
  assertEq(livePingRes.ok, true, 'livePingRes ok:true');
  assertEq(livePingRes.mode, 'live_din', 'livePingRes mode live_din');
  assertEq(livePingRes.latency_ms, 4, 'livePingRes latency_ms 4');
  assertEq(livePingRes.rx_bytes, 15, 'livePingRes rx_bytes 15');
  var afterPingHtml = SM.Components.renderUtilityHtml(eStore, {});
  assert(afterPingHtml.indexOf('E-MU XL-7 Device Inquiry OK') !== -1 && afterPingHtml.indexOf('15 B') !== -1, 'Setup renders live MIDI ping result details');

  /* Live Audition: 1-tap auto-gate, Hold latch + release, and 3-layer Panic */
  eStore.setPart(2);
  capturedHttp = [];
  eStore.triggerAudition('note_on', [60], { padId: 'note', autoGate: true, gateMs: 420 });
  assertEq(capturedHttp.length, 1, '1-tap Note issued POST /audition');
  assertEq(capturedHttp[0].url, 'http://127.0.0.1:48100/v1/instruments/xl7/audition', 'audition exact endpoint');
  var body1 = JSON.parse(capturedHttp[0].init.body);
  assertEq(body1.action, 'note_on', '1-tap Note action=note_on');
  assertEq(body1.notes[0], 60, '1-tap Note notes=[60]');
  assertEq(body1.velocity, 100, '1-tap Note velocity=100');
  assertEq(body1.part, 2, '1-tap Note part=2');
  advanceTime(450);
  assertEq(capturedHttp.length, 2, 'autoGate issued automatic note_off after 420 ms');
  assertEq(JSON.parse(capturedHttp[1].init.body).action, 'note_off', 'autoGate sent note_off');

  capturedHttp = [];
  eStore.setAuditionHold(true);
  eStore.triggerAudition('chord', [60, 63, 67, 70], { padId: 'm7' });
  assertEq(capturedHttp.length, 1, 'latched m7 issued 1 POST');
  var bodyM7 = JSON.parse(capturedHttp[0].init.body);
  assertEq(bodyM7.action, 'chord', 'm7 action=chord');
  assertEq(bodyM7.notes.join(','), '60,63,67,70', 'm7 notes=[60,63,67,70]');
  advanceTime(1000);
  assertEq(capturedHttp.length, 1, 'Hold=true keeps m7 latched without auto note_off');
  eStore.setAuditionHold(false);
  assertEq(capturedHttp.length, 2, 'toggling Hold OFF sends note_off for held chord');
  assertEq(JSON.parse(capturedHttp[1].init.body).action, 'note_off', 'Hold OFF sent note_off');
  assertEq(JSON.parse(capturedHttp[1].init.body).notes.join(','), '60,63,67,70', 'Hold OFF released m7 notes');

  capturedHttp = [];
  eStore.setAuditionHold(true);
  eStore.triggerAudition('chord', [60, 63, 67], { padId: 'min' });
  eStore.triggerAudition('panic', []);
  assertEq(capturedHttp.length, 2, 'Panic after chord sent POST /audition');
  var panicBody = JSON.parse(capturedHttp[1].init.body);
  assertEq(panicBody.action, 'panic', 'Panic sends action=panic');
  assertEq(panicBody.part, 2, 'Panic targets active part');
  assertEq(eStore.isAuditionHold(), false, 'Panic resets Hold latch');

  eStore.disconnectHub();
  fetch = origFetch;
  window.fetch = origWinFetch;
})();

/* ---------- 16d. Wave 2: 32-Part Proteus 2000 Multi Mixer, Bank-ID Parity & MS2000 Non-Contiguous wireIndex ---------- */
(function () {
  /* 1. 32-Part Proteus 2000 Multi Mixer (zero 1..16 clamping) */
  assertEq(SM.SYNTHS.p2000.parts.length, 32, 'Proteus 2000 defines 32 parts (1..32)');
  assert(SM.SYNTHS.p2000.note.indexOf('736') !== -1, 'Proteus 2000 note cites 736 parameters');

  var p2kStore = SM.createStore();
  p2kStore.selectSynth('p2000');
  assertEq(p2kStore.getPartCount(), 32, 'store.getPartCount() returns 32 for Proteus 2000');

  var p16VolBefore = p2kStore.getChannelVolume(16);
  var p16PanBefore = p2kStore.getChannelPan(16);
  var p16MuteBefore = p2kStore.isChannelMuted(16);

  p2kStore.setChannelVolume(32, 87);
  p2kStore.setChannelPan(32, 21);
  p2kStore.setChannelMuted(32, true);
  p2kStore.setChannelPatch(32, 'p2k-cinema-pad');
  p2kStore.setPart(32);

  assertEq(p2kStore.activePart, 32, 'setPart(32) selects Part 32 without clamping to 16');
  assertEq(p2kStore.getChannelVolume(32), 87, 'Part 32 Volume set to 87');
  assertEq(p2kStore.getChannelPan(32), 21, 'Part 32 Pan set to 21');
  assertEq(p2kStore.isChannelMuted(32), true, 'Part 32 Mute set to true');
  assertEq(p2kStore.getChannelPatchName(32), 'Drift Horizon', 'Part 32 Patch assigned');

  /* Part 16 must remain completely untouched (zero 32->16 clamp collision!) */
  assertEq(p2kStore.getChannelVolume(16), p16VolBefore, 'Part 32 Volume edit did NOT clobber Part 16');
  assertEq(p2kStore.getChannelPan(16), p16PanBefore, 'Part 32 Pan edit did NOT clobber Part 16');
  assertEq(p2kStore.isChannelMuted(16), p16MuteBefore, 'Part 32 Mute edit did NOT clobber Part 16');

  /* Persistence across store reload */
  var p2kReload = SM.createStore();
  p2kReload.selectSynth('p2000');
  assertEq(p2kReload.getChannelVolume(32), 87, 'Part 32 Volume persisted across reload');
  assertEq(p2kReload.getChannelPan(32), 21, 'Part 32 Pan persisted across reload');
  assertEq(p2kReload.isChannelMuted(32), true, 'Part 32 Mute persisted across reload');

  /* Mount Multi Mixer stage on p2000 and verify all 32 strips + Part 32 slider wiring */
  p2kStore.setLayout('multi_mixer');
  var p2kMixHost = makeEl('div');
  var mockVol32Input = makeEl('input');
  mockVol32Input.setAttribute('data-sm-mixer-vol', '32');
  mockVol32Input.value = '119';
  var mockPan32Input = makeEl('input');
  mockPan32Input.setAttribute('data-sm-mixer-pan', '32');
  mockPan32Input.value = '99';
  p2kMixHost.querySelectorAll = function (sel) {
    if (sel === '[data-sm-mixer-vol]') return [mockVol32Input];
    if (sel === '[data-sm-mixer-pan]') return [mockPan32Input];
    return [];
  };
  var p2kMixStage = SM.Stages.get('multi_mixer')();
  p2kMixStage.mount(p2kMixHost, p2kStore);
  assert(p2kMixHost.innerHTML.indexOf('32 Parts') !== -1, 'Multi Mixer header shows 32 Parts on Proteus 2000');
  assert(p2kMixHost.innerHTML.indexOf('data-sm-mixer-strip="32"') !== -1, 'Multi Mixer renders strip 32');
  assert(p2kMixHost.innerHTML.indexOf('data-sm-mixer-bank="0"') !== -1 && p2kMixHost.innerHTML.indexOf('data-sm-mixer-bank="1"') !== -1 && p2kMixHost.innerHTML.indexOf('data-sm-mixer-bank="2"') === -1, '32-part mixer banks by port: two tabs of 16');
  assert(p2kMixHost.innerHTML.indexOf('>Port A<') !== -1 && p2kMixHost.innerHTML.indexOf('>Port B<') !== -1, '32-part mixer labels its banks Port A and Port B');
  assert(p2kMixHost.innerHTML.indexOf('data-sm-mixer-vol="32"') !== -1 && p2kMixHost.innerHTML.indexOf('data-sm-mixer-pan="32"') !== -1, 'Multi Mixer renders Part 32 Volume & Pan controls');
  mockVol32Input.listeners.input();
  mockPan32Input.listeners.input();
  assertEq(p2kStore.getChannelVolume(32), 119, 'Multi Mixer input listener updates Part 32 Volume without 1..16 clamp');
  assertEq(p2kStore.getChannelPan(32), 99, 'Multi Mixer input listener updates Part 32 Pan without 1..16 clamp');
  assertEq(p2kStore.getChannelVolume(16), p16VolBefore, 'Multi Mixer Part 32 drag did NOT clobber Part 16');
  p2kMixStage.unmount();

  /* Dynamic schema multitimbral_parts expansion beyond static def.parts */
  p2kStore.selectSynth('xl7');
  assertEq(p2kStore.getPartCount(), 16, 'XL-7 starts at 16 parts');
  p2kStore.bindSchemaParameters({
    schema_hash: 'sha256:exp32',
    capabilities: { multitimbral_parts: 32 },
    parameters: [{ id: 'quick_edit.knob_a', index: 18, range: [0, 127], fast_path_cc: 74 }]
  });
  assertEq(p2kStore.getPartCount(), 32, 'schema multitimbral_parts dynamically lifts partCount to 32');
  p2kStore.setChannelVolume(28, 73);
  assertEq(p2kStore.getChannelVolume(28), 73, 'dynamically expanded Part 28 Volume works');

  /* 2. Korg MS2000 Contiguous 55-Param wireIndex Parity (0..54, zero dead NRPN stubs) */
  var msCtrls = SM.SYNTHS.ms2000.controls;
  assertEq(msCtrls.length, 55, '55 canonical MS2000 live controls');
  for (var wi = 0; wi < 55; wi++) {
    assertEq(msCtrls[wi].index, wi, 'MS2000 control UI slot index is ' + wi);
    assertEq(msCtrls[wi].wireIndex, wi, 'MS2000 control ' + msCtrls[wi].key + ' wireIndex === ' + wi);
  }

  /* Verify pre-schema MS2000 wireIndex mapping & zero overlap clobber between cutoff and filter.type */
  var msPreStore = SM.createStore();
  msPreStore.selectSynth('ms2000');
  var fltTypeSlot = msPreStore.getParamSlotByKey('timbre1.filter.type');
  var fltCutSlot = msPreStore.getParamSlotByKey('timbre1.filter.cutoff');
  var modSeqEnSlot = msPreStore.getParamSlotByKey('modseq.enabled');
  assertEq(msPreStore.getWireIndex(fltTypeSlot), 18, 'filter.type pre-schema wireIndex is 18');
  assertEq(msPreStore.getWireIndex(fltCutSlot), 19, 'filter.cutoff pre-schema wireIndex is 19');
  assertEq(msPreStore.getWireIndex(modSeqEnSlot), 54, 'modseq.enabled pre-schema wireIndex is 54');

  msPreStore.setParam(1, fltTypeSlot, 2); /* 12BPF */
  msPreStore.setParam(1, fltCutSlot, 115);
  assertEq(msPreStore.getParamValue(fltTypeSlot), 2, 'editing cutoff does NOT clobber filter.type');
  assertEq(msPreStore.getParamValue(fltCutSlot), 115, 'cutoff value updated to 115');
})();

/* ---------- 16e. Wave 3: Q2 Bridge Config, Q3 Overlays, Q5 Live Mixer Emit & Q7 Controller Map Builder ---------- */
(function () {
  localStorage = makeStorage(false);
  sessionStorage = makeStorage(false);
  window.localStorage = localStorage;
  window.sessionStorage = sessionStorage;
  window.location.protocol = 'file:';
  window.location.host = '';
  window.location.pathname = '/index.html';
  window.location.search = '';
  window.location.hash = '';

  var origFetch = fetch;
  var origWinFetch = window.fetch;
  var capturedHttp = [];

  function syncProm(val) {
    return {
      then: function (onOk) {
        var next = typeof onOk === 'function' ? onOk(val) : val;
        return (next && typeof next.then === 'function') ? next : syncProm(next);
      },
      'catch': function () { return this; }
    };
  }

  var w3Store = SM.createStore();
  w3Store.selectSynth('xl7');

  /* 1. Q2 DAW Bridge Config Card (Offline Demo persistence + validation) */
  var defBridge = w3Store.getBridgeConfig();
  assertEq(defBridge.recall_tier, 'tier1', 'default bridge recall_tier is tier1');
  assertEq(defBridge.allow_flash_writes, false, 'default bridge allow_flash_writes is false');
  assertEq(defBridge.hub_url, 'ws://127.0.0.1:48100/v1/ws', 'default bridge hub_url is localhost WS');
  assert(Array.isArray(defBridge.macro_params) && defBridge.macro_params.length === 16, 'default bridge hydrates 16 macro_params');

  var badTierRes = w3Store.updateBridgeConfig({ recall_tier: 'tier99' });
  assertEq(badTierRes.ok, false, 'updateBridgeConfig rejects invalid recall_tier');
  var badUrlRes = w3Store.updateBridgeConfig({ hub_url: 'http://127.0.0.1:48100' });
  assertEq(badUrlRes.ok, false, 'updateBridgeConfig rejects non-ws:// hub_url');

  var okBridgeRes = w3Store.updateBridgeConfig({
    recall_tier: 'tier2b',
    allow_flash_writes: true,
    hub_url: 'ws://192.168.1.77:48100/v1/ws'
  });
  assertEq(okBridgeRes.ok, true, 'updateBridgeConfig accepts valid tier2b config');
  assertEq(okBridgeRes.hub_sync, false, 'offline Demo updateBridgeConfig sets hub_sync:false');
  assertEq(w3Store.getBridgeConfig().recall_tier, 'tier2b', 'bridge recall_tier updated to tier2b');
  assertEq(w3Store.getBridgeConfig().allow_flash_writes, true, 'bridge allow_flash_writes updated to true');
  assertEq(w3Store.getBridgeConfig().hub_url, 'ws://192.168.1.77:48100/v1/ws', 'bridge hub_url updated');

  /* 2. Q3 Hardware Expansions & Firmware Overlays (Offline Demo catalog + toggle + persistence) */
  var xl7Ov = w3Store.getHardwareOverlays();
  assertEq(xl7Ov.enabled_overlays.length, 0, 'XL-7 starts with 0 enabled overlays');
  assert(xl7Ov.available_overlays.length >= 1 && xl7Ov.available_overlays[0].id === 'emu.rom.composer', 'XL-7 exposes emu.rom.composer overlay');

  w3Store.toggleHardwareOverlay('emu.rom.composer');
  assertEq(w3Store.getHardwareOverlays().enabled_overlays[0], 'emu.rom.composer', 'toggleHardwareOverlay enables emu.rom.composer');

  w3Store.selectSynth('jv1080');
  assertEq(w3Store.getHardwareOverlays().available_overlays[0].id, 'roland.sr_jv80.vintage', 'JV-1080 exposes roland.sr_jv80.vintage overlay');
  w3Store.toggleHardwareOverlay('roland.sr_jv80.vintage', true);

  w3Store.selectSynth('m1000');
  assertEq(w3Store.getHardwareOverlays().available_overlays[0].id, 'oberheim.matrix1000.v120', 'Matrix-1000 exposes oberheim.matrix1000.v120 firmware overlay');
  w3Store.toggleHardwareOverlay('oberheim.matrix1000.v120', true);

  /* Reload store to verify localStorage persistence for Bridge Config + Overlays */
  var w3Reload = SM.createStore();
  w3Reload.selectSynth('xl7');
  assertEq(w3Reload.getBridgeConfig().recall_tier, 'tier2b', 'Bridge recall_tier persisted across reload');
  assertEq(w3Reload.getBridgeConfig().allow_flash_writes, true, 'Bridge allow_flash_writes persisted across reload');
  assertEq(w3Reload.getBridgeConfig().hub_url, 'ws://192.168.1.77:48100/v1/ws', 'Bridge hub_url persisted across reload');
  assertEq(w3Reload.getHardwareOverlays().enabled_overlays[0], 'emu.rom.composer', 'XL-7 enabled overlay persisted across reload');
  w3Reload.selectSynth('m1000');
  assertEq(w3Reload.getHardwareOverlays().enabled_overlays[0], 'oberheim.matrix1000.v120', 'Matrix-1000 v1.20 overlay persisted across reload');

  /* Render Setup tab and verify Bridge Config Card, Overlays Card, and Controller Map Builder DOM */
  w3Store.selectSynth('xl7');
  w3Store.openUtility('setup');
  var setupHtml = SM.Components.renderUtilityHtml(w3Store, {});
  assert(setupHtml.indexOf('data-sm-bridge-config-card="1"') !== -1, 'Setup renders DAW Total-Recall Bridge card');
  assert(setupHtml.indexOf('data-sm-bridge-tier="1"') !== -1, 'Setup renders Bridge Recall Mode selector');
  assert(setupHtml.indexOf('data-sm-bridge-hub-url="1"') !== -1, 'Setup renders Bridge Hub WebSocket URL input');
  assert(setupHtml.indexOf('data-sm-bridge-allow-flash="1"') !== -1, 'Setup renders Bridge Allow Scratch Slot Writes toggle');
  assert(setupHtml.indexOf('data-sm-bridge-save="1"') !== -1, 'Setup renders Save Bridge Config button');
  assert(setupHtml.indexOf('data-sm-overlays-card="1"') !== -1, 'Synth Settings renders Hardware Expansions & Firmware Overlays card');
  assert(setupHtml.indexOf('data-sm-overlay-toggle="emu.rom.composer"') !== -1, 'Synth Settings renders emu.rom.composer overlay checkbox');
  assert(setupHtml.indexOf('data-sm-cmap-builder="1"') !== -1, 'Setup renders Controller Map Builder bar');
  assert(setupHtml.indexOf('data-sm-cmap-template="1"') !== -1, 'Controller Map Builder renders template selector');
  assert(setupHtml.indexOf('data-sm-cmap-page="B"') !== -1 && setupHtml.indexOf('data-sm-cmap-page="D"') !== -1, 'Controller Map Builder renders Pages A..D');
  assert(setupHtml.indexOf('data-sm-cmap-takeover="1"') !== -1, 'Controller Map Builder renders takeover selector');
  assert(setupHtml.indexOf('data-sm-cmap-export="1"') !== -1, 'Controller Map Builder renders Export Controller Map (.map.yaml) button');
  assert(setupHtml.length > 0, 'Wave 3 Setup cards render');

  /* 3. Live Hub HTTP Sync: Bridge Config GET/PUT, Overlays GET/PUT, and Q5 32-Part Multi-Mixer POST /mixer */
  fetch = function (url, init) {
    var u = String(url);
    var m = (init && init.method) ? String(init.method).toUpperCase() : 'GET';
    var bodyObj = (init && init.body) ? JSON.parse(init.body) : null;
    capturedHttp.push({ url: u, method: m, body: bodyObj, headers: (init && init.headers) || {} });

    var payload = { ok: true };
    if (u.indexOf('/bridge-config') !== -1 && m === 'GET') {
      payload = {
        inst_id: 'p2000',
        recall_tier: 'tier2a',
        allow_flash_writes: false,
        hub_url: 'ws://10.0.1.9:48100/v1/ws',
        macro_params: ['quick_edit.knob_a', 'quick_edit.knob_b']
      };
    } else if (u.indexOf('/bridge-config') !== -1 && m === 'PUT') {
      payload = bodyObj || { ok: true };
    } else if (u.indexOf('/overlays') !== -1 && m === 'GET') {
      payload = {
        inst_id: 'p2000',
        enabled_overlays: ['emu.rom.composer'],
        available_overlays: [
          { id: 'emu.rom.composer', name: 'E-MU Composer SIMM ROM (ID 4 · 32 MB)', kind: 'rom_expansion' },
          { id: 'emu.rom.mo_phatt', name: 'E-MU Mo Phatt SIMM ROM', kind: 'rom_expansion' }
        ]
      };
    } else if (u.indexOf('/overlays') !== -1 && m === 'PUT') {
      payload = bodyObj || { ok: true };
    } else if (u.indexOf('/mixer') !== -1 && m === 'POST') {
      var pNum = bodyObj && bodyObj.part ? bodyObj.part : 1;
      payload = {
        ok: true,
        inst_id: 'p2000',
        part: pNum,
        port: pNum > 16 ? 'B' : 'A',
        queued_messages: 1
      };
    }
    return syncProm({
      ok: true,
      status: 200,
      json: function () { return syncProm(payload); },
      text: function () { return syncProm(JSON.stringify(payload)); }
    });
  };
  window.fetch = fetch;

  w3Store.selectSynth('p2000');
  wsInstances.length = 0;
  w3Store.connectHub('ws://127.0.0.1:48100/v1/ws', 'tok-w3');
  var w3Sock = wsInstances[wsInstances.length - 1];
  w3Sock._open();
  w3Sock._recvJson({
    v: '0.1',
    type: 'welcome',
    hub_id: 'hub-w3',
    client_id: 'c-w3',
    ui_bundle_hash: 'h-w3',
    instruments: [
      { inst_id: 'p2000', inst_slot: 1, profile_id: 'emu.proteus_2000', name: 'E-MU Proteus 2000', online: true, two_way: true, confirmed: true },
      { inst_id: 'xl7', inst_slot: 0, profile_id: 'emu.xl7_command_station', name: 'E-MU XL-7', online: true, two_way: true, confirmed: true }
    ]
  });

  /* Verify Welcome hydrated GET /bridge-config and GET /overlays */
  assertEq(w3Store.getBridgeConfig().recall_tier, 'tier2a', 'Live Hub GET /bridge-config hydrated tier2a');
  assertEq(w3Store.getBridgeConfig().hub_url, 'ws://10.0.1.9:48100/v1/ws', 'Live Hub GET /bridge-config hydrated hub_url');
  assertEq(w3Store.getHardwareOverlays().available_overlays.length, 2, 'Live Hub GET /overlays hydrated 2 SIMM overlays');
  assertEq(w3Store.getHardwareOverlays().enabled_overlays[0], 'emu.rom.composer', 'Live Hub GET /overlays hydrated enabled emu.rom.composer');

  /* Verify PUT /bridge-config */
  capturedHttp = [];
  var liveBrPut = w3Store.updateBridgeConfig({
    recall_tier: 'tier2b',
    allow_flash_writes: true,
    hub_url: 'ws://10.0.1.9:48100/v1/ws'
  });
  assertEq(liveBrPut.ok, true, 'Live Hub updateBridgeConfig ok:true');
  assertEq(liveBrPut.hub_sync, true, 'Live Hub updateBridgeConfig hub_sync:true');
  assertEq(capturedHttp.length, 1, 'updateBridgeConfig sent 1 PUT request');
  assertEq(capturedHttp[0].method, 'PUT', 'updateBridgeConfig used PUT');
  assertEq(capturedHttp[0].url, 'http://127.0.0.1:48100/v1/instruments/p2000/bridge-config', 'updateBridgeConfig exact endpoint');
  assertEq(capturedHttp[0].body.recall_tier, 'tier2b', 'PUT /bridge-config body.recall_tier=tier2b');
  assertEq(capturedHttp[0].body.allow_flash_writes, true, 'PUT /bridge-config body.allow_flash_writes=true');

  /* Verify PUT /overlays */
  capturedHttp = [];
  var liveOvPut = w3Store.toggleHardwareOverlay('emu.rom.mo_phatt', true);
  assertEq(liveOvPut.ok, true, 'Live Hub toggleHardwareOverlay ok:true');
  assertEq(liveOvPut.hub_sync, true, 'Live Hub toggleHardwareOverlay hub_sync:true');
  assertEq(capturedHttp[0].method, 'PUT', 'toggleHardwareOverlay used PUT');
  assertEq(capturedHttp[0].url, 'http://127.0.0.1:48100/v1/instruments/p2000/overlays', 'toggleHardwareOverlay exact endpoint');
  assertEq(capturedHttp[0].body.enabled_overlays.join(','), 'emu.rom.composer,emu.rom.mo_phatt', 'PUT /overlays sends both enabled SIMM IDs');

  /* Verify Q5 Live 32-Part Multi-Mixer POST /v1/instruments/{id}/mixer across Port A (1..16) and Port B (17..32) */
  capturedHttp = [];
  w3Store.setChannelVolume(32, 118, { immediate: true });
  assertEq(capturedHttp.length, 1, 'setChannelVolume(32) emitted POST /mixer');
  assertEq(capturedHttp[0].method, 'POST', 'mixer emit uses POST');
  assertEq(capturedHttp[0].url, 'http://127.0.0.1:48100/v1/instruments/p2000/mixer', 'mixer emit exact endpoint');
  assertEq(capturedHttp[0].body.part, 32, 'mixer emit part=32');
  assertEq(capturedHttp[0].body.volume, 118, 'mixer emit volume=118');
  assertEq(w3Store.getLastMixerEmit().port, 'B', 'Part 32 tagged as Port B');

  capturedHttp = [];
  w3Store.setChannelPan(17, 20, { immediate: true });
  assertEq(capturedHttp.length, 1, 'setChannelPan(17) emitted POST /mixer');
  assertEq(capturedHttp[0].body.part, 17, 'mixer pan emit part=17');
  assertEq(capturedHttp[0].body.pan, 20, 'mixer pan emit pan=20');
  assertEq(w3Store.getLastMixerEmit().port, 'B', 'Part 17 tagged as Port B');

  capturedHttp = [];
  w3Store.setChannelMuted(5, true);
  assertEq(capturedHttp.length, 1, 'setChannelMuted(5, true) emitted POST /mixer');
  assertEq(capturedHttp[0].body.part, 5, 'mixer mute emit part=5');
  assertEq(capturedHttp[0].body.mute, true, 'mixer mute emit mute=true');
  assertEq(w3Store.getLastMixerEmit().port, 'A', 'Part 5 tagged as Port A');

  capturedHttp = [];
  w3Store.setChannelPatch(32, 'p2k-deep-bass'); /* bank: 'CMPSR · 019' -> program 19 */
  assertEq(capturedHttp.length, 1, 'setChannelPatch(32) emitted POST /mixer');
  assertEq(capturedHttp[0].body.part, 32, 'mixer patch emit part=32');
  assertEq(capturedHttp[0].body.program, 19, 'mixer patch emit resolved program=19 from CMPSR · 019');

  /* A silenced part sends no volume; un-silencing sends the current volume (Part 5 is muted above) */
  var vol5Before = w3Store.getChannelVolume(5);
  capturedHttp = [];
  w3Store.setChannelVolume(5, 61, { immediate: true });
  assertEq(w3Store.getChannelVolume(5), 61, 'muted part still stores its new volume');
  assertEq(capturedHttp.length, 0, 'volume change on a muted part emits nothing');
  w3Store.setChannelMuted(5, false);
  assertEq(capturedHttp.length, 1, 'unmute emitted one POST /mixer');
  assertEq(capturedHttp[0].body.mute, false, 'unmute emit mute=false');
  assertEq(capturedHttp[0].body.volume, 61, 'unmute emit carries the current volume');

  /* Solo: additive, session-only, silences the rest without touching their mute settings */
  assertEq(typeof w3Store.setChannelSoloed, 'function', 'store exposes setChannelSoloed');
  w3Store.setChannelMuted(3, true);
  capturedHttp = [];
  w3Store.setChannelSoloed(2, true);
  assertEq(w3Store.isChannelSoloed(2), true, 'part 2 is soloed');
  assertEq(w3Store.hasSoloedChannels(), true, 'hasSoloedChannels is true while a part is soloed');
  assertEq(capturedHttp.length, 30, 'solo silences the 30 audible other parts (not the soloed part, not the muted part)');
  var soloEmitParts = {};
  var soloAllMuteTrue = true;
  for (var sei = 0; sei < capturedHttp.length; sei++) {
    soloEmitParts[capturedHttp[sei].body.part] = true;
    if (capturedHttp[sei].body.mute !== true) { soloAllMuteTrue = false; }
  }
  assert(soloAllMuteTrue, 'solo silences other parts with mute=true');
  assert(!soloEmitParts[2] && !soloEmitParts[3], 'solo sends nothing to the soloed part or the already-muted part');
  assertEq(w3Store.isChannelSilenced(4), true, 'non-soloed part is silenced');
  assertEq(w3Store.isChannelSilenced(2), false, 'soloed part is not silenced');
  assertEq(w3Store.isChannelMuted(4), false, 'solo leaves other parts mute settings alone');

  var soloReload = SM.createStore();
  soloReload.selectSynth('p2000');
  assertEq(soloReload.isChannelSoloed(2), false, 'solo does not survive a reload');
  assertEq(soloReload.isChannelMuted(3), true, 'mute still survives a reload');

  capturedHttp = [];
  w3Store.setChannelVolume(4, 77, { immediate: true });
  assertEq(capturedHttp.length, 0, 'volume change on a solo-silenced part emits nothing');
  w3Store.setChannelMuted(4, true);
  assertEq(capturedHttp.length, 0, 'muting an already solo-silenced part emits nothing');
  w3Store.setChannelMuted(4, false);
  assertEq(capturedHttp.length, 0, 'unmuting a part that solo still silences emits nothing');

  capturedHttp = [];
  w3Store.setChannelSoloed(7, true);
  assertEq(capturedHttp.length, 1, 'a second solo un-silences only that part');
  assertEq(capturedHttp[0].body.part, 7, 'second solo emit part=7');
  assertEq(capturedHttp[0].body.mute, false, 'second solo emit mute=false');
  assertEq(capturedHttp[0].body.volume, w3Store.getChannelVolume(7), 'second solo emit carries part 7 volume');

  capturedHttp = [];
  w3Store.setChannelSoloed(2, false);
  assertEq(capturedHttp.length, 1, 'releasing one of two solos silences only that part');
  assertEq(capturedHttp[0].body.part, 2, 'released solo emit part=2');
  assertEq(capturedHttp[0].body.mute, true, 'released solo emit mute=true');

  capturedHttp = [];
  w3Store.setChannelSoloed(7, false);
  assertEq(w3Store.hasSoloedChannels(), false, 'no solos left');
  assertEq(capturedHttp.length, 30, 'releasing the last solo restores the 30 parts it silenced');
  var restoreOk = true;
  var restoredPart4 = null;
  for (var rei = 0; rei < capturedHttp.length; rei++) {
    var reb = capturedHttp[rei].body;
    if (reb.mute !== false || reb.volume !== w3Store.getChannelVolume(reb.part) || reb.part === 3 || reb.part === 7) { restoreOk = false; }
    if (reb.part === 4) { restoredPart4 = reb.volume; }
  }
  assert(restoreOk, 'solo release restores each part with its own volume and skips the muted part');
  assertEq(restoredPart4, 77, 'solo release restores the volume set while the part was silenced');
  assertEq(w3Store.isChannelMuted(3), true, 'muted part stays muted after solo release');

  w3Store.setChannelMuted(3, false);
  w3Store.setChannelVolume(5, vol5Before, { immediate: true });
  w3Store.setChannelMuted(5, true);

  /* Verify 32-part Multi Mixer renders Port A / Port B badges */
  var mix32Host = makeEl('div');
  var mix32Stage = SM.Stages.get('multi_mixer')();
  mix32Stage.mount(mix32Host, w3Store);
  assert(mix32Host.innerHTML.indexOf('data-sm-mixer-port="A"') !== -1, '32-part Multi Mixer renders Port A badge on Parts 1..16');
  assert(mix32Host.innerHTML.indexOf('data-sm-mixer-port="B"') !== -1, '32-part Multi Mixer renders Port B badge on Parts 17..32');
  mix32Stage.unmount();

  /* 4. Q7 (C3.1) Controller Map Builder, inbound controller_activity WS Learn & .map.yaml Export */
  w3Store.selectSynth('xl7');
  var templates = w3Store.getControllerTemplates();
  assertEq(templates.length, 3, '3 built-in controller templates registered');
  assertEq(templates[0].controller_id, 'djtechtools.midi_fighter_twister', 'Twister canonical controller_id');
  assertEq(templates[1].controller_id, 'arturia.beatstep', 'BeatStep canonical controller_id');
  assertEq(templates[2].controller_id, 'novation.launch_control_xl', 'Launch Control XL canonical controller_id');
  assertEq(templates[2].controls[0].id, 'send_a_01', 'Launch Control XL pot control IDs match .controller.yaml (send_a_01)');
  assertEq(templates[2].controls[24].id, 'fader_01', 'Launch Control XL fader control IDs match .controller.yaml (fader_01)');

  w3Store.clearAllControllerPageBindings();
  w3Store.setControllerTemplate('twister');
  w3Store.setControllerTakeover('scaled');
  w3Store.setControllerPage('A');

  /* Arm MIDI Learn on slot 0 (quick_edit.knob_a) and simulate inbound controller_activity WS frame */
  w3Store.setLearnMode(true);
  w3Store.setLearnTargetIndex(0);
  w3Sock._recvJson({
    v: '0.1',
    type: 'controller_activity',
    controller_id: 'djtechtools.midi_fighter_twister',
    control_id: 'enc_01',
    channel: 1,
    cc: 0,
    raw_value: 65,
    encoding: 'rel_binary_offset'
  });
  var lastAct = w3Store.getLastControllerActivity();
  assert(Boolean(lastAct), 'lastControllerActivity captured from WS');
  assertEq(lastAct.control_id, 'enc_01', 'lastControllerActivity control_id=enc_01');
  assertEq(w3Store.getControllerBindings()[0], 0, 'controller_activity updated CC binding on slot 0');
  assertEq(w3Store.getControllerMapConfig().pages.A[0].control, 'enc_01', 'controller_activity bound enc_01 on Page A');
  assertEq(w3Store.getControllerMapConfig().pages.A[0].param, 'quick_edit.knob_a', 'controller_activity bound quick_edit.knob_a on Page A');

  var mlBannerHtml = SM.Components.renderMidiLearnBannerHtml(w3Store);
  assert(mlBannerHtml.indexOf('data-sm-ml-last-activity="1"') !== -1 && mlBannerHtml.indexOf('enc_01') !== -1, 'MIDI Learn banner displays last controller_activity');

  /* Switch to Page B, arm deep param via Panel Editor Inspector (armControllerLearnForParam), and learn enc_05 */
  w3Store.setControllerPage('B');
  var peHost = makeEl('div');
  var peInst = SM.PanelEditor.createEditor();
  peInst.mount(peHost, w3Store, SM.PANELS.xl7);
  assert(peHost.innerHTML.indexOf('data-sm-pe-action="export_controller_map"') !== -1, 'Panel Editor toolbar renders Export .map.yaml');
  peInst.selectControl([0], 0); /* quick_edit.knob_a */
  assert(peHost.innerHTML.indexOf('data-sm-pe-learn-param="quick_edit.knob_a"') !== -1, 'Panel Editor Control Inspector renders Learn Knob button');
  w3Store.armControllerLearnForParam('quick_edit.knob_b');
  w3Sock._recvJson({
    v: '0.1',
    type: 'controller_activity',
    controller_id: 'djtechtools.midi_fighter_twister',
    control_id: 'enc_05',
    channel: 1,
    cc: 4,
    raw_value: 63
  });
  assertEq(w3Store.getControllerMapConfig().pages.B[0].control, 'enc_05', 'Page B learned enc_05 via armControllerLearnForParam');
  assertEq(w3Store.getControllerMapConfig().pages.B[0].param, 'quick_edit.knob_b', 'Page B bound quick_edit.knob_b');
  /* Confirm workingPanel itself stayed 100% pure patchscreen.panel/v1 with zero MIDI bytes added */
  var peYaml = peInst.exportYaml();
  assert(peYaml.indexOf('schema: patchscreen.panel/v1') !== -1 && peYaml.indexOf('enc_05') === -1, 'Panel Editor workingPanel stays pure patchscreen.panel/v1');
  peInst.unmount();

  /* Export deterministic patchscreen.controller_map/v1 YAML & verify schema fields + XSS/URL hygiene */
  var expRes = w3Store.exportControllerMapYaml();
  assertEq(expRes.ok, true, 'exportControllerMapYaml succeeds');
  assertEq(expRes.fallback, true, 'exportControllerMapYaml uses headless fallback in jsc');
  assertEq(expRes.filename, 'twister_xl7.map.yaml', 'exportControllerMapYaml deterministic filename');
  assert(expRes.yaml.indexOf('schema: "patchscreen.controller_map/v1"') !== -1 || expRes.yaml.indexOf('schema: patchscreen.controller_map/v1') !== -1, 'exported YAML declares patchscreen.controller_map/v1');
  assert(expRes.yaml.indexOf('controller_id: djtechtools.midi_fighter_twister') !== -1, 'exported YAML declares canonical controller_id');
  assert(expRes.yaml.indexOf('profile_id: emu.xl7_command_station') !== -1, 'exported YAML declares canonical profile_id');
  assert(expRes.yaml.indexOf('default_takeover: scaled') !== -1, 'exported YAML declares selected takeover mode');
  assert(expRes.yaml.indexOf('- id: A') !== -1 && expRes.yaml.indexOf('- id: B') !== -1, 'exported YAML includes Pages A and B');
  assert(expRes.yaml.indexOf('- control: enc_01') !== -1 && expRes.yaml.indexOf('param: quick_edit.knob_a') !== -1, 'exported YAML includes Page A enc_01 -> quick_edit.knob_a');
  assert(expRes.yaml.indexOf('- control: enc_05') !== -1 && expRes.yaml.indexOf('param: quick_edit.knob_b') !== -1, 'exported YAML includes Page B enc_05 -> quick_edit.knob_b');
  assertEq(expRes.yaml, w3Store.serializeControllerMapToYaml(), 'serializeControllerMapToYaml is 100% deterministic');

  /* Verify Launch Control XL template + XSS/URL sanitization on export */
  w3Store.setControllerTemplate('launch_control_xl');
  w3Store.setControllerTakeover('jump');
  w3Store.clearAllControllerPageBindings();
  w3Store.setControllerPageBinding('C', 'fader_01', 'quick_edit.knob_h', { part_target: 0 });
  var lcxlYaml = w3Store.serializeControllerMapToYaml({ id: 'bad<script>https://evil.test/map' });
  assert(lcxlYaml.indexOf('controller_id: novation.launch_control_xl') !== -1, 'LCXL export uses novation.launch_control_xl');
  assert(lcxlYaml.indexOf('default_takeover: jump') !== -1, 'LCXL export uses default_takeover: jump');
  assert(lcxlYaml.indexOf('part_target: global') !== -1, 'part_target: 0 normalizes to schema-valid global');
  assert(lcxlYaml.indexOf('<script') === -1 && lcxlYaml.indexOf('https://') === -1, 'exported .map.yaml strips XSS and external URLs');

  w3Store.disconnectHub();
  fetch = origFetch;
  window.fetch = origWinFetch;
})();

/* ---------- 16f. Wave A Adversarial Remediation Regressions (P0 / P1 / P2) ---------- */
(function () {
  var origFetch = fetch;
  var origWinFetch = window.fetch;
  var capturedHttp = [];

  function syncProm(val) {
    return {
      then: function (onOk, onFail) {
        try {
          var next = typeof onOk === 'function' ? onOk(val) : val;
          return (next && typeof next.then === 'function') ? next : syncProm(next);
        } catch (e) {
          return typeof onFail === 'function' ? syncProm(onFail(e)) : syncProm(e);
        }
      },
      'catch': function () { return this; }
    };
  }

  /* 1. P0-1: PanelEditor unsaved-work & Trace Photo wipe guard across store.emit() */
  var edGuardStore = SM.createStore();
  edGuardStore.selectSynth('ms2000');
  var prGuardHost = makeEl('div');
  var prGuardStage = SM.Stages.get('panel_renderer')();
  prGuardStage.mount(prGuardHost, edGuardStore);
  var unsubGuard = edGuardStore.subscribe(function () {
    prGuardStage.update(edGuardStore);
  });
  assertEq(prGuardStage.enterEditMode(), true, 'P0-1 enterEditMode succeeds');
  assert(prGuardHost.innerHTML.indexOf('data-sm-panel-editor="1"') !== -1, 'P0-1 editor mounted');
  /* Mutate DOM marker inside prGuardHost to prove activeEditor is NOT torn down & remounted on store.emit() */
  prGuardHost._unsavedSentinel = 'UNSAVED_LAYOUT_INTACT';
  var htmlBeforeEmit = prGuardHost.innerHTML;
  edGuardStore.armControllerLearnForParam('timbre1.filter.cutoff');
  edGuardStore.exportControllerMapYaml();
  advanceTime(4000); /* expire toast timer -> store.emit() */
  assertEq(prGuardStage.isEditMode(), true, 'P0-1 still in editMode after armControllerLearnForParam + exportControllerMapYaml + toast expiry');
  assertEq(prGuardHost.innerHTML, htmlBeforeEmit, 'P0-1 activeEditor DOM NOT wiped or remounted on store.emit()');
  unsubGuard();
  prGuardStage.unmount();

  /* 2. P1-5, P2-1, P2-3: Multi-Panel Catalog (XL-7 + Twister Companion, P2000) & Generic CC S0 */
  assert(Boolean(SM.SYNTHS.generic_cc), 'P2-2 generic_cc synth present in SM.SYNTHS');
  assertEq(SM.SYNTHS.generic_cc.profileId, 'generic.cc_synth', 'generic_cc profileId matches generic.cc_synth');
  assertEq(SM.SYNTHS.p2000.hasHardwareMap, true, 'P1-5 p2000 hasHardwareMap=true');
  assertEq(SM.SYNTHS.p2000.hardwareMapId, 'panel_renderer', 'P1-5 p2000 uses panel_renderer');
  assert(Boolean(SM.PANELS.p2000 && SM.PANELS.xl7_twister_companion), 'P2-1 SM.PANELS embeds p2000 and xl7_twister_companion');
  assertEq(SM.Panels.validatePanel(SM.PANELS.p2000, { parameters: [
    { id: 'multitimbral.channel_select' }, { id: 'multitimbral.preset_rom_id' }, { id: 'multitimbral.channel_enable' },
    { id: 'arp.status' }, { id: 'quick_edit.knob_a' }, { id: 'quick_edit.knob_b' }, { id: 'quick_edit.knob_c' },
    { id: 'quick_edit.knob_d' }, { id: 'quick_edit.knob_e' }, { id: 'quick_edit.knob_f' }, { id: 'quick_edit.knob_g' },
    { id: 'quick_edit.knob_h' }, { id: 'quick_edit.knob_i' }, { id: 'quick_edit.knob_j' }, { id: 'quick_edit.knob_k' },
    { id: 'quick_edit.knob_l' }, { id: 'layer1.filter.cutoff' }, { id: 'layer1.filter.resonance' }, { id: 'layer1.filter.type' },
    { id: 'edit.layer_select' }, { id: 'layer2.filter.cutoff' }, { id: 'layer2.filter.resonance' }, { id: 'layer3.filter.cutoff' },
    { id: 'layer4.filter.cutoff' }, { id: 'layer1.vol_env.atk1_rate' }, { id: 'layer1.vol_env.dcy1_rate' },
    { id: 'layer1.vol_env.dcy1_level' }, { id: 'layer1.vol_env.rls1_rate' }, { id: 'layer1.filter_env.atk1_rate' },
    { id: 'layer1.filter_env.dcy1_rate' }, { id: 'layer1.filter_env.dcy1_level' }, { id: 'layer1.filter_env.rls1_rate' },
    { id: 'preset.cord1.source' }, { id: 'preset.cord1.dest' }, { id: 'preset.cord1.amount' }, { id: 'preset.cord2.source' },
    { id: 'preset.cord2.dest' }, { id: 'preset.cord2.amount' }, { id: 'layer1.cord1.source' }, { id: 'layer1.cord1.dest' },
    { id: 'layer1.cord1.amount' }, { id: 'layer1.osc.instrument' }, { id: 'layer1.amp.volume' }, { id: 'layer1.amp.pan' },
    { id: 'layer1.amp.submix' }, { id: 'layer1.osc.coarse_tune' }, { id: 'layer1.osc.fine_tune' }, { id: 'layer1.lfo1.shape' },
    { id: 'layer1.lfo1.rate' }, { id: 'fx.a.algorithm' }, { id: 'fx.a.send_main' }, { id: 'fx.b.algorithm' }, { id: 'fx.b.send_main' }
  ] }).valid, true, 'P1-5 embedded Proteus 2000 panel passes validatePanel');

  var mpStore = SM.createStore();
  mpStore.selectSynth('xl7');
  var xl7Panels = mpStore.listPanels('xl7');
  assertEq(xl7Panels.length, 2, 'P2-1 Offline Demo listPanels(xl7) lists both Hardware Map and Twister Companion');
  assertEq(xl7Panels[0].id, 'official.emu_xl7.hardware', 'XL-7 panel 0 is hardware map');
  assertEq(xl7Panels[1].id, 'official.emu_xl7.twister_companion', 'XL-7 panel 1 is Twister Companion');
  mpStore.setActivePanelId('xl7', 'official.emu_xl7.twister_companion');
  assertEq(mpStore.getPanel('xl7').id, 'official.emu_xl7.twister_companion', 'P2-1 setActivePanelId switches offline XL-7 to Twister Companion');
  var twHost = makeEl('div');
  var twStage = SM.Stages.get('panel_renderer')();
  twStage.mount(twHost, mpStore);
  assert(twHost.innerHTML.indexOf('data-sm-pr-panel-select="1"') !== -1, 'panel_renderer renders panel switcher dropdown offline');
  assert(twHost.innerHTML.indexOf('official.emu_xl7.twister_companion') !== -1, 'panel_renderer mounts Twister Companion');
  twStage.unmount();

  /* 3. P0-3, P1-4, P1-9: Pre-schema signed negative 0x53 decode, per-synth paramMeta isolation, 0x04 value+zero handling, bipolar ghost null */
  var binStore = SM.createStore();
  binStore.selectSynth('ms2000');
  var semiSlot = binStore.getParamSlotByKey('timbre1.osc2.semitone'); /* min -24, max 24 */
  assertEq(binStore.getGhostValue(semiSlot), null, 'P1-9 bipolar control has null ghost when unset (not -1)');
  var msPrHost = makeEl('div');
  var msPrStage = SM.Stages.get('panel_renderer')();
  msPrStage.mount(msPrHost, binStore);
  assert(msPrHost.innerHTML.indexOf('HW -1') === -1, 'P1-9 zero phantom HW -1 badge on MS2000 bipolar controls');
  msPrStage.unmount();

  /* Verify custom-grid preserves negative (-12) and >127 (185 BPM) values without [0, 127] clamp */
  binStore.bindSchemaParameters({
    schema_hash: 'sha256:ms2k-wide-range',
    parameters: SM.SYNTHS.ms2000.controls.map(function (c) {
      return { index: c.wireIndex, id: c.key, label: c.defaultLabel, range: [c.min, c.max], default: c.defaultValue, unit: c.unit || '', value_type: c.valueType || 'int', fast_path_cc: c.cc };
    }).concat([
      { index: 99, id: 'ext.arp_tempo', label: 'Arp Tempo', range: [20, 300], default: 120, unit: 'BPM', value_type: 'int', automatable_priority: 1 }
    ])
  });
  var tempoSlot = binStore.getParamSlotByKey('ext.arp_tempo');
  binStore.setComplexity('deep');
  binStore.setParam(1, semiSlot, -12);
  binStore.setParam(1, tempoSlot, 185);
  var cgMsHost = makeEl('div');
  var cgMsStage = SM.Stages.get('custom_grid')();
  cgMsStage.mount(cgMsHost, binStore);
  assert(cgMsHost.innerHTML.indexOf('-12 st') !== -1, 'P1-9 custom-grid renders signed -12 st without 0..127 clamp');
  assert(cgMsHost.innerHTML.indexOf('185 BPM') !== -1, 'P1-9 custom-grid renders 185 BPM without 0..127 clamp');
  assert(cgMsHost.innerHTML.indexOf('HW -1') === -1, 'P1-9 custom-grid has zero phantom HW -1 badges');
  cgMsStage.unmount();

  /* Per-synth paramMeta isolation */
  binStore.selectSynth('xl7');
  binStore.setParamMeta(77, { min: -96, max: 10, signed: true });
  binStore.selectSynth('ms2000');
  assertEq(binStore.getParamMeta(77), null, 'P0-3 paramMeta on xl7 does NOT bleed into ms2000');

  /* Live WS test: single-profile inst_id="xl7" + profile_id="korg.ms2000", pre-schema negative 0x02, 0x04 with value=0, unloaded synth 404 guard */
  fetch = function (url, init) {
    var m = (init && init.method) ? String(init.method).toUpperCase() : 'GET';
    var u = String(url);
    var bodyObj = (init && init.body) ? JSON.parse(init.body) : null;
    capturedHttp.push({ method: m, url: u, body: bodyObj });
    var payload = { ok: true };
    if (u.indexOf('/schema') !== -1) {
      /* Intentionally return empty error/defer on first check when desired, or overlay schema */
      payload = {
        schema_hash: 'sha256:ms2k-ov',
        storage: {
          tier: 'slot_read_write_with_names',
          verification: 'official_beta',
          preserve_unknown_bytes: true,
          supports_fast_name_scan: true,
          requires_memory_protect_off: false,
          name_max_len: 16,
          banks: [
            { id: 'user0', label: 'User Bank 0', writable: true, medium: 'flash', slot_start: 0, slot_end: 15, reserved_slots: [] },
            { id: 'exp_a_vintage_lo', label: 'SR-JV80-04 Vintage A', writable: false, medium: 'rom', slot_start: 0, slot_end: 15, reserved_slots: [] }
          ]
        },
        parameters: [
          { id: 'timbre1.osc2.semitone', index: 16, range: [-24, 24], default: 0, value_type: 'int', binary_encoding: 'i16_le', automatable_priority: 1 },
          { id: 'timbre1.filter.type', index: 21, range: [0, 4], default: 0, value_type: 'enum', enum_values: ['24LPF', '12LPF', '12BPF', '12HPF', 'LPF (Expansion)'], automatable_priority: 1 },
          { id: 'overlay.wave_group', index: 200, range: [0, 2], default: 2, label: 'Expansion Wave Group', value_type: 'enum', enum_values: ['INT', 'PCM', 'EXP'], automatable_priority: 1 }
        ]
      };
    } else if (u.indexOf('/hw/slots') !== -1) {
      payload = {
        storage_tier: 'slot_read_write_with_names',
        verification: 'official_beta',
        experimental_hw_write_enabled: true,
        requires_memory_protect_off: false,
        banks: [],
        slots: [{ bank_id: 'user0', slot: 0, name: 'Real Hub Bass', category: 'Bass', writable: true, reserved: false, medium: 'flash', last_scanned_at: '2026-12-25T00:00:00Z' }]
      };
    } else if (u.indexOf('/hw/scan') !== -1) {
      payload = {
        scanned: 2,
        bank_id: 'user0',
        elapsed_ms: 38,
        slots: [
          { bank_id: 'user0', slot: 0, name: 'Scanned Hub 00', category: 'Lead', writable: true, reserved: false, medium: 'flash' },
          { bank_id: 'user0', slot: 1, name: 'Scanned Hub 01', category: 'Pad', writable: true, reserved: false, medium: 'flash' }
        ]
      };
    } else if (u.indexOf('/hw/pull') !== -1) {
      payload = {
        backup_id: 'hub-sqlite-bk-pull-99',
        bytes_received: 588,
        patch: {
          preset_id: 'hub-pulled-0',
          name: 'Pulled Hardware Lead',
          category: 'Lead',
          tags: ['Lead'],
          params: { 'timbre1.osc2.semitone': -7, 'overlay.wave_group': 2 },
          custom_labels: {}
        }
      };
    } else if (u.indexOf('/hw/write') !== -1) {
      if (bodyObj && bodyObj.dry_run) {
        payload = {
          dry_run: true,
          blocked: false,
          bank_id: bodyObj.bank_id,
          slot: bodyObj.slot,
          current_hw_name: 'Scanned Hub 00',
          next_hw_name: bodyObj.name || 'Edited',
          changed_params: 3,
          bytes_to_send: 588,
          backup_will_be_created: true,
          preserve_unknown_bytes: true,
          warnings: []
        };
      } else {
        payload = {
          written: true,
          backup_id: 'hub-sqlite-bk-write-777',
          hw_name: (bodyObj && bodyObj.name) || 'Written Patch',
          bank_id: (bodyObj && bodyObj.bank_id) || 'user0',
          slot: (bodyObj && bodyObj.slot) || 0,
          bytes_sent: 588,
          elapsed_ms: 112,
          verified: true,
          warnings: []
        };
      }
    } else if (u.indexOf('/hw/restore-backup') !== -1) {
      payload = {
        restored: true,
        backup_id: bodyObj ? bodyObj.backup_id : '',
        bank_id: 'user0',
        slot: 0,
        hw_name: 'Scanned Hub 00',
        bytes_sent: 588
      };
    } else if (u.indexOf('/vault/capture') !== -1) {
      payload = {
        inst_id: 'xl7',
        bank_id: (bodyObj && bodyObj.bank_id) || 'user0',
        run_id: 'run-v1',
        captured_slots: 16,
        new_blobs: 12,
        deduplicated_blobs: 4,
        total_bytes: 9408,
        stats: { total_blobs: 12, total_bytes: 9408, entry_count: 16 }
      };
    } else if (u.indexOf('/vault/export/') !== -1) {
      return syncProm({
        ok: true,
        status: 200,
        headers: { get: function (h) { return String(h).toLowerCase() === 'content-disposition' ? 'attachment; filename="xl7_user0.syx"' : ''; } },
        arrayBuffer: function () {
          var syx = new Uint8Array([0xF0, 0x42, 0x30, 0x58, 0xF7]);
          return syncProm(syx.buffer);
        }
      });
    } else if (u.indexOf('/vault') !== -1) {
      payload = {
        inst_id: 'xl7',
        stats: { total_blobs: 12, total_bytes: 9408, entry_count: 16 },
        entries: [{ entry_id: 'e1', bank_id: 'user0', slot: 0, name: 'Vault Patch 0', sha256: 'abc', byte_len: 588 }]
      };
    } else if (u.indexOf('/v1/export') !== -1) {
      payload = {
        schema: 'patchscreen.backup/v1',
        exported_at: '2026-12-25T00:00:00Z',
        patches: [{ inst_id: 'matrix-1000', preset_id: 'm1k-hub-1', name: 'Matrix Brass', params: { cutoff: 91 } }],
        settings: [{ inst_id: 'jv-1080', sysex_device_id: 21, soft_thru: 'off' }],
        hw_backups: [],
        configs: [],
        views: [{ inst_id: 'jv-1080', panel: { schema: 'patchscreen.panel/v1', id: 'custom.jv1080.view', profile_id: 'roland.jv_1080', name: 'Custom JV View', chassis: { columns: 12 }, sections: [] } }]
      };
    } else if (u.indexOf('/controller-maps/') !== -1 && m === 'PUT') {
      payload = { ok: true, activated: true };
    } else if (u.indexOf('/v1/controllers/event') !== -1 && m === 'POST') {
      payload = { ok: true, active_page: bodyObj ? bodyObj.select_page : 'A' };
    }
    return syncProm({
      ok: true,
      status: 200,
      json: function () { return syncProm(payload); },
      text: function () { return syncProm(JSON.stringify(payload)); }
    });
  };
  window.fetch = fetch;

  wsInstances = [];
  var remStore = SM.createStore();
  /* First test pre-schema negative binary 0x02 before /schema binds an unknown deep wire index (e.g. wireIndex 511 = -36) */
  remStore.connectHub('ws://127.0.0.1:48100/v1/ws', 'tok-rem');
  var remSock = wsInstances[wsInstances.length - 1];
  remSock._open();
  /* Single-profile Hub launch bug test: inst_id is "xl7" while profile_id is "korg.ms2000"! */
  remSock._recvJson({
    v: '0.1',
    type: 'welcome',
    hub_id: 'hub-rem',
    client_id: 'c-rem',
    instruments: [
      { inst_id: 'xl7', inst_slot: 0, profile_id: 'korg.ms2000', name: 'Korg MS2000', online: true, two_way: false, confirmed: false }
    ]
  });
  assertEq(remStore.getSynth().id, 'ms2000', 'P1-8 single-profile inst_id=xl7 + profile_id=korg.ms2000 maps to ms2000 (profileId first)');

  /* Pre-schema unknown wireIndex 511 negative i16_le (-36) must decode as -36, NOT +65500! */
  remSock._recvBinary(SM.Transport.encodeFrame0x53(0, 1, 511, -36, { signed: true, frameType: 0x02, rev: 2 }));
  assertEq(remStore.values[remStore.getDenseOffset(1, 511)], -36, 'P0-3 unknown wireIndex negative i16_le decodes as -36 (not +65500)');

  /* 0x04 ParamUnconfirmed updates value AND keeps unconfirmed=true even when value === 0! */
  remSock._recvBinary(SM.Transport.encodeFrame0x53(0, 1, 16, -9, { signed: true, frameType: 0x04, rev: 3 }));
  assertEq(remStore.getParamValueByKey('timbre1.osc2.semitone'), -9, 'P1-4 0x04 ParamUnconfirmed updates parameter value to -9');
  assertEq(remStore.isUnconfirmed(remStore.getParamSlotByKey('timbre1.osc2.semitone')), true, 'P1-4 0x04 marks parameter unconfirmed');
  remSock._recvBinary(SM.Transport.encodeFrame0x53(0, 1, 16, 0, { signed: true, frameType: 0x04, rev: 4 }));
  assertEq(remStore.getParamValueByKey('timbre1.osc2.semitone'), 0, 'P1-4 0x04 updates parameter value to 0');
  assertEq(remStore.isUnconfirmed(remStore.getParamSlotByKey('timbre1.osc2.semitone')), true, 'P1-4 0x04 value=0 does NOT clear unconfirmed flag');

  /* P1-2: Verify overlay bank, additive parameter, and enum_extensions hydrated live without reload */
  assertEq(remStore.getHwSlots('exp_a_vintage_lo').slots.length, 16, 'P1-2 overlay bank exp_a_vintage_lo seeded in hwMemory');
  var ovSlot = remStore.getParamSlotByKey('overlay.wave_group');
  assert(ovSlot >= 55, 'P1-2 additive overlay parameter bound to live UI slot');
  var effCtrls = remStore.getEffectiveControls('ms2000', { includeExtra: true });
  assert(effCtrls.some(function (c) { return c.wireParamId === 'overlay.wave_group'; }), 'P1-2 overlay param visible in getEffectiveControls (Standard Deep & MidiLearn)');
  var peOvHost = makeEl('div');
  var peOvEd = SM.PanelEditor.createEditor();
  peOvEd.mount(peOvHost, remStore, SM.PANELS.ms2000);
  peOvEd.selectControl([1], 0);
  assert(peOvHost.innerHTML.indexOf('overlay.wave_group') !== -1, 'P1-2 overlay param visible in PanelEditor Control Inspector picker');
  peOvEd.unmount();

  /* Selector enum_extensions merge check */
  var mergedSelHtml = SM.Components.renderBasicControlHtml(
    { type: 'selector', style: 'segmented', options: ['24LPF', '12LPF', '12BPF', '12HPF'], label: 'Type' },
    { index: 20, value: 4, min: 0, max: 4, enumValues: ['24LPF', '12LPF', '12BPF', '12HPF', 'LPF (Expansion)'] },
    'hardware'
  );
  assert(mergedSelHtml.indexOf('LPF (Expansion)') !== -1, 'P1-2 selector merges overlay enum_extensions beyond static panel options');

  /* P0-2: Real Live Hub Librarian scan / pull / preview / write / restore-backup */
  remStore.updateSynthSettings({ experimental_hw_write: true });
  var liveScanOut = null;
  remStore.scanHwBank('user0', 'names').then(function (r) { liveScanOut = r; });
  assertEq(liveScanOut.ok, true, 'P0-2 live scanHwBank resolves Hub response');
  assertEq(remStore.getHwSlots('user0').slots[0].name, 'Scanned Hub 00', 'P0-2 getHwSlots reflects real scanned Hub slot name (not fake Warm Horizon)');

  var livePullOut = null;
  remStore.pullHwSlot('user0', 0, true).then(function (r) { livePullOut = r; });
  assertEq(livePullOut.ok, true, 'P0-2 live pullHwSlot resolves Hub response');
  assertEq(livePullOut.backup_id, 'hub-sqlite-bk-pull-99', 'P0-2 pullHwSlot preserves real Hub SQLite backup_id');
  assertEq(remStore.getParamValueByKey('timbre1.osc2.semitone'), -7, 'P0-2 pullHwSlot hydrates pulled patch parameter values');
  assertEq(remStore.getParamValueByKey('overlay.wave_group'), 2, 'P0-2 pullHwSlot hydrates overlay parameter value');

  var livePrevOut = null;
  remStore.previewHwWrite({ bank_id: 'user0', slot: 0, name: 'Live Synth Lead' }).then(function (r) { livePrevOut = r; });
  assertEq(livePrevOut.blocked, false, 'P0-2 live previewHwWrite calls Hub dry_run');
  assertEq(livePrevOut.bytes_to_send, 588, 'P0-2 live previewHwWrite returns Hub byte count');

  var liveWriteOut = null;
  remStore.writeHwSlot({ bank_id: 'user0', slot: 0, name: 'Live Synth Lead' }).then(function (r) { liveWriteOut = r; });
  assertEq(liveWriteOut.ok, true, 'P0-2 live writeHwSlot succeeds');
  assertEq(liveWriteOut.backup_id, 'hub-sqlite-bk-write-777', 'P0-2 writeHwSlot stores real Hub SQLite backup_id');

  capturedHttp = [];
  var liveRestOut = null;
  remStore.restoreHwBackup(liveWriteOut.backup_id).then(function (r) { liveRestOut = r; });
  assertEq(liveRestOut.ok, true, 'P0-2 live restoreHwBackup succeeds');
  assertEq(capturedHttp[0].body.backup_id, 'hub-sqlite-bk-write-777', 'P0-2 restoreHwBackup posts real Hub backup_id (zero fake xl7-bk-* 404)');

  /* P1-1: Hardware .syx Vault endpoints (GET /vault, POST /vault/capture, GET /vault/export/{bank_id}) + GET /v1/export */
  assertEq(remStore.getVaultInfo().stats.total_blobs, 12, 'P1-1 GET /vault hydrated stats');
  capturedHttp = [];
  var capOut = null;
  remStore.captureVaultBank('user0').then(function (r) { capOut = r; });
  assertEq(capOut.ok, true, 'P1-1 captureVaultBank succeeds');
  assertEq(capOut.captured_slots, 16, 'P1-1 captureVaultBank returns 16 captured slots');
  assertEq(capturedHttp[0].url, 'http://127.0.0.1:48100/v1/instruments/xl7/vault/capture', 'P1-1 POST /vault/capture exact URL');

  capturedHttp = [];
  var syxExpOut = null;
  remStore.exportVaultBankSyx('user0').then(function (r) { syxExpOut = r; });
  assertEq(syxExpOut.ok, true, 'P1-1 exportVaultBankSyx succeeds');
  assertEq(syxExpOut.filename, 'xl7_user0.syx', 'P1-1 exportVaultBankSyx parses Content-Disposition .syx filename');
  assertEq(syxExpOut.byteLength, 5, 'P1-1 exportVaultBankSyx returns raw .syx binary payload');
  assertEq(capturedHttp[0].url, 'http://127.0.0.1:48100/v1/instruments/xl7/vault/export/user0', 'P1-1 GET /vault/export/{bank_id} exact URL');

  var hubJsonBackupOut = null;
  remStore.downloadVaultBackup().then(function (r) { hubJsonBackupOut = r; });
  assertEq(hubJsonBackupOut.ok, true, 'P1-1 live downloadVaultBackup fetches GET /v1/export');
  assertEq(hubJsonBackupOut.source, 'hub', 'P1-1 live downloadVaultBackup uses Hub bundle');

  /* P1-8: Import Hub bundle with cli.rs derived inst_ids ("matrix-1000", "jv-1080") + views[] */
  var impDriftRes = remStore.importBackup(hubJsonBackupOut.json);
  assertEq(impDriftRes.ok, true, 'P1-8 importBackup succeeds on Hub bundle');
  assertEq(impDriftRes.imported_settings, 1, 'P1-8 jv-1080 settings mapped to jv1080');
  assertEq(impDriftRes.imported_views, 1, 'P1-8 jv-1080 view restored into userPanelsBySynth.jv1080');
  assertEq(remStore.getSynthSettings('jv1080').sysex_device_id, 21, 'P1-8 jv1080 device_id=21 hydrated from jv-1080');
  assertEq(remStore.getPanel('jv1080').id, 'custom.jv1080.view', 'P1-8 jv1080 custom view active');
  assertEq(impDriftRes.hub_sync, true, 'importBackup reports that the Hub was asked to import');
  assertEq(remStore.getToast().message, 'Imported 1 patch', 'success toast only after the Hub accepted the bundle');
  assert(remStore.getToast().kind !== 'warn', 'accepted import is not a warning');

  /* A Hub that rejects POST /v1/import must not be reported as a successful import. */
  (function () {
    var okFetch = fetch;
    fetch = function (url, init) {
      if (String(url).indexOf('/v1/import') !== -1) {
        var errBody = { type: 'error', code: 'INVALID_SCHEMA', message: 'bundle rejected' };
        return syncProm({
          ok: false,
          status: 400,
          json: function () { return syncProm(errBody); },
          text: function () { return syncProm(JSON.stringify(errBody)); }
        });
      }
      return okFetch(url, init);
    };
    window.fetch = fetch;
    var rejectedRes = remStore.importBackup(hubJsonBackupOut.json);
    assertEq(rejectedRes.ok, true, 'local import still succeeds when the Hub rejects the bundle');
    var rejToast = remStore.getToast();
    assertEq(rejToast.kind, 'warn', 'Hub rejection surfaces as a warning toast');
    assert(rejToast.message.indexOf('on this screen only') !== -1, 'toast says the import is local only');
    assert(rejToast.message.indexOf('bundle rejected') !== -1, 'toast carries the Hub error message');
    fetch = okFetch;
    window.fetch = okFetch;
  })();

  /* P1-3: Controller page POST /v1/controllers/event & PUT /controller-maps/{map_id} */
  capturedHttp = [];
  remStore.setControllerPage('C');
  assertEq(capturedHttp.length, 1, 'P1-3 setControllerPage posts to /v1/controllers/event');
  assertEq(capturedHttp[0].url, 'http://127.0.0.1:48100/v1/instruments/xl7'.indexOf('never') !== -1 ? '' : 'http://127.0.0.1:48100/v1/controllers/event', 'P1-3 controller event exact URL');
  assertEq(capturedHttp[0].body.select_page, 'C', 'P1-3 controller event sends select_page=C');

  capturedHttp = [];
  var applyMapOut = null;
  remStore.applyControllerMapToHub().then(function (r) { applyMapOut = r; });
  assertEq(applyMapOut.ok, true, 'P1-3 applyControllerMapToHub succeeds');
  assertEq(capturedHttp[0].method, 'PUT', 'P1-3 applyControllerMapToHub uses PUT');
  assert(capturedHttp[0].url.indexOf('/v1/instruments/xl7/controller-maps/') !== -1, 'P1-3 PUT /controller-maps/{map_id} endpoint exact');
  assert(capturedHttp[0].body.yaml.indexOf('schema: patchscreen.controller_map/v1') !== -1 || capturedHttp[0].body.yaml.indexOf('schema: "patchscreen.controller_map/v1"') !== -1, 'P1-3 PUT body includes .map.yaml');

  /* P1-6: savePatch sends canonical param IDs (quick_edit.knob_a / timbre1.osc2.semitone) across all slots */
  capturedHttp = [];
  remStore.savePatch({ name: 'Canonical Save Test', tags: ['Lead'], asCopy: true });
  var savedPost = capturedHttp.filter(function (req) { return req.url.indexOf('/patches') !== -1 && req.method === 'POST'; })[0];
  assert(Boolean(savedPost), 'P1-6 savePatch sent POST /patches');
  assert(savedPost.body.params['timbre1.osc2.semitone'] !== undefined, 'P1-6 savePatch keys params by canonical ID');
  assert(savedPost.body.params['overlay.wave_group'] !== undefined, 'P1-6 savePatch preserves deep/overlay params beyond slot 15');

  /* P1-8: Switching to unloaded synth ("blofeld") while connected to single-synth Hub fires 0 404 fetches and 0 WS frames */
  capturedHttp = [];
  var wsJsonBeforeUnloaded = remSock.sentJson.length;
  var wsBinBeforeUnloaded = remSock.sentBinary.length;
  remStore.selectSynth('blofeld');
  assertEq(remStore.isInstrumentOnHub('blofeld'), false, 'P1-8 blofeld recognized as not loaded on Hub');
  assertEq(capturedHttp.length, 0, 'P1-8 selecting unloaded synth fires 0 404 HTTP requests');
  remStore.beginGesture(1, 0);
  remStore.setParam(1, 0, 77);
  assertEq(remStore.hasActiveGesture(), true, 'P1-7 hasActiveGesture() true during drag');
  remStore.endGesture(1, 0, 80);
  assertEq(remStore.hasActiveGesture(), false, 'P1-7 hasActiveGesture() false after endGesture');
  assertEq(remSock.sentJson.length, wsJsonBeforeUnloaded, 'P1-8 unloaded synth sends 0 WS JSON frames');
  assertEq(remSock.sentBinary.length, wsBinBeforeUnloaded, 'P1-8 unloaded synth sends 0 WS 0x53 binary frames');

  /* P2-3: Saved user override of official panel survives Hub GET /panels reconnect refresh */
  var ovPanelStore = SM.createStore();
  ovPanelStore.selectSynth('xl7');
  var userXl7Panel = JSON.parse(JSON.stringify(SM.PANELS.xl7));
  userXl7Panel.name = 'XL-7 Custom Studio Desk';
  ovPanelStore.saveUserPanel('xl7', userXl7Panel);
  assertEq(ovPanelStore.getPanel('xl7').name, 'XL-7 Custom Studio Desk', 'P2-3 user override saved');
  fetch = function (url) {
    var u = String(url);
    var payload = { ok: true };
    if (u.indexOf('/panels') !== -1) {
      payload = { panels: [SM.PANELS.xl7, SM.PANELS.xl7_twister_companion] };
    }
    return syncProm({
      ok: true,
      status: 200,
      json: function () { return syncProm(payload); },
      text: function () { return syncProm(JSON.stringify(payload)); }
    });
  };
  window.fetch = fetch;
  ovPanelStore.connectHub('ws://127.0.0.1:48100/v1/ws', 'tok-p23');
  var p23Sock = wsInstances[wsInstances.length - 1];
  p23Sock._open();
  p23Sock._recvJson({
    v: '0.1',
    type: 'welcome',
    hub_id: 'hub-p23',
    client_id: 'c-p23',
    instruments: [{ inst_id: 'xl7', inst_slot: 0, profile_id: 'emu.xl7_command_station', name: 'XL-7', online: true, two_way: true }]
  });
  assertEq(ovPanelStore.getPanel('xl7').name, 'XL-7 Custom Studio Desk', 'P2-3 user panel override preserved after Hub GET /panels reconnect');
  ovPanelStore.disconnectHub();

  /* P1-7 & P2-2: Mid-drag _smKnobCleanup invokes store.endGesture so activeGesture lock never leaks */
  var dragLeakStore = SM.createStore();
  dragLeakStore.selectSynth('xl7');
  var dialMock = makeEl('div');
  var cardMock = makeEl('div');
  cardMock.setAttribute('data-sm-knob-card', '0');
  cardMock.setAttribute('data-sm-min', '0');
  cardMock.setAttribute('data-sm-max', '127');
  cardMock.querySelector = function (sel) {
    if (sel === '[data-sm-knob-dial="0"]') return dialMock;
    return null;
  };
  var hostMock = makeEl('div');
  hostMock.querySelectorAll = function (sel) {
    if (sel === '[data-sm-knob-card]') return [cardMock];
    return [];
  };
  SM.Components.bindKnobCards(hostMock, dragLeakStore, {});
  dialMock.listeners.mousedown({ button: 0, clientX: 50, clientY: 50, preventDefault: function () {} });
  assertEq(dragLeakStore.hasActiveGesture(), true, 'P1-7 mousedown begins active gesture');
  hostMock._smKnobCleanup();
  assertEq(dragLeakStore.hasActiveGesture(), false, 'P1-7 mid-drag _smKnobCleanup calls endGesture and clears active gesture lock');

  /* P2-4: Safari-12 touch-drag hit-testing (touchstart -> touchmove -> touchend via elementFromPoint) in PanelEditor */
  var touchEdStore = SM.createStore();
  touchEdStore.selectSynth('ms2000');
  var palChipMock = makeEl('button');
  palChipMock.setAttribute('data-sm-pe-palette', 'knob');
  var targetCellMock = makeEl('div');
  targetCellMock.setAttribute('data-sm-pe-cell', '0:2:1');
  var touchEdHost = makeEl('div');
  targetCellMock.parentNode = touchEdHost;
  var winTouchListeners = {};
  var origWinAdd = window.addEventListener;
  var origWinRem = window.removeEventListener;
  var origElemFromPoint = document.elementFromPoint;
  window.addEventListener = function (ev, fn) { winTouchListeners[ev] = fn; };
  window.removeEventListener = function (ev) { delete winTouchListeners[ev]; };
  document.elementFromPoint = function () { return targetCellMock; };
  touchEdHost.querySelectorAll = function (sel) {
    if (sel === '[data-sm-pe-palette]') return [palChipMock];
    return [];
  };
  var touchEd = SM.PanelEditor.createEditor();
  touchEd.mount(touchEdHost, touchEdStore, SM.PANELS.ms2000);
  touchEd.newBlankPanel();
  assertEq(touchEd.getWorkingPanel().sections[0].controls.length, 0, 'P2-4 blank panel starts with 0 controls');
  palChipMock.listeners.touchstart.call(palChipMock, { touches: [{ clientX: 10, clientY: 10 }] });
  winTouchListeners.touchmove({ touches: [{ clientX: 40, clientY: 45 }], preventDefault: function () {} });
  winTouchListeners.touchend({ changedTouches: [{ clientX: 40, clientY: 45 }], preventDefault: function () {} });
  assertEq(touchEd.getWorkingPanel().sections[0].controls.length, 1, 'P2-4 touch-drag dropped palette knob onto target cell');
  assertEq(touchEd.getWorkingPanel().sections[0].controls[0].col, 2, 'P2-4 touch-drag placed knob at col 2');
  assertEq(touchEd.getWorkingPanel().sections[0].controls[0].row, 1, 'P2-4 touch-drag placed knob at row 1');
  assertEq(Object.keys(winTouchListeners).length, 0, 'P2-4 window touch listeners cleaned up after touchend');
  touchEd.unmount();
  window.addEventListener = origWinAdd;
  window.removeEventListener = origWinRem;
  document.elementFromPoint = origElemFromPoint;

  /* P0-1 & P2-1 in /showcase/showcase.js: boot Workbench, switch to Sandbox, Edit Visually, verify store.emit() preserves editor */
  docElements['sm-wb-header'] = makeEl('header');
  docElements['sm-wb-root'] = makeEl('main');
  load('ui/showcase/showcase.js');
  assert(Boolean(SM._workbenchStore), 'showcase.js booted and created _workbenchStore');
  assert(docElements['sm-wb-root'].innerHTML.indexOf('Patch Safety Bar') !== -1, 'showcase.js rendered Control Catalog');
  var wbKit = docElements['sm-wb-root'].innerHTML;
  assert(wbKit.indexOf('Chrome Kit') !== -1 && wbKit.indexOf('Chrome Kit') < wbKit.indexOf('Patch Safety Bar'), 'showcase opens with the Chrome Kit catalog');
  var wbKitParts = ['sm-btn"', 'sm-btn is-active', 'sm-btn sm-btn-primary', 'sm-btn sm-btn-danger', 'sm-btn sm-btn-ghost', 'sm-btn sm-btn-icon',
    'sm-key"', 'sm-key is-active', 'sm-key sm-key-red is-active', 'sm-key sm-key-green is-active', 'class="sm-seg"', 'sm-seg-btn is-active',
    'class="sm-tabs"', 'sm-tab is-active', 'class="sm-select"', 'class="sm-text-input"', 'class="sm-icon-btn"', 'sm-icon-btn is-active',
    'class="sm-display', 'sm-status is-ok', 'sm-status is-warn', 'sm-status is-busy', 'class="sm-check"', 'class="sm-check-box"'];
  for (var wki = 0; wki < wbKitParts.length; wki++) {
    assert(wbKit.indexOf(wbKitParts[wki]) !== -1, 'Chrome Kit catalog shows ' + wbKitParts[wki].replace(/"/g, ''));
  }
  assert((wbKit.match(/ disabled="disabled"/g) || []).length >= 5, 'Chrome Kit catalog shows the disabled state of each control');
  assert(docElements['sm-wb-root'].innerHTML.indexOf('HW -1') === -1, 'showcase.js has zero phantom HW -1 badges');
  delete docElements['sm-wb-header'];
  delete docElements['sm-wb-root'];

  remStore.disconnectHub();
  fetch = origFetch;
  window.fetch = origWinFetch;
})();

/* ---------- 16b. Phase 2 Classic Synths Widgets, Live RX DOM & Dynamic Hub Discovery ---------- */
(function () {
  var C = SM.Components;

  /* 1. All 32 Yamaha DX7 6-operator FM algorithms (0..31 -> ALG 1..32) + 4-op (1..8) */
  function extractCarriers(svg) {
    var out = [];
    var re = /data-sm-fm-op="([0-9]+)"\s+data-sm-fm-carrier="1"/g;
    var m;
    while ((m = re.exec(svg)) !== null) {
      out.push(Number(m[1]));
    }
    out.sort(function (a, b) { return a - b; });
    return out.join(',');
  }
  for (var alg0 = 0; alg0 < 32; alg0++) {
    var svg6 = C.renderFmAlgoSvg(alg0, { ops: 6, zeroBased: true });
    assert(svg6.indexOf('data-sm-fm-ops="6"') !== -1, 'DX7 algo ' + (alg0 + 1) + ' renders 6-op mode');
    assert(svg6.indexOf('data-sm-fm-algo="' + (alg0 + 1) + '"') !== -1, 'DX7 algo 0-based ' + alg0 + ' maps to ALG ' + (alg0 + 1));
    assert(svg6.indexOf('>ALG ' + (alg0 + 1) + '<') !== -1, 'DX7 algo ' + (alg0 + 1) + ' SVG label exact');
    for (var opId = 1; opId <= 6; opId++) {
      assert(svg6.indexOf('data-sm-fm-op="' + opId + '"') !== -1, 'DX7 algo ' + (alg0 + 1) + ' renders OP ' + opId);
    }
  }
  assertEq(extractCarriers(C.renderFmAlgoSvg(0, { ops: 6, zeroBased: true })), '1,3', 'DX7 ALG 1 carriers = OP 1, 3');
  assertEq(extractCarriers(C.renderFmAlgoSvg(2, { ops: 6, zeroBased: true })), '1,4', 'DX7 ALG 3 carriers = OP 1, 4');
  assertEq(extractCarriers(C.renderFmAlgoSvg(4, { ops: 6, zeroBased: true })), '1,3,5', 'DX7 ALG 5 carriers = OP 1, 3, 5');
  assertEq(extractCarriers(C.renderFmAlgoSvg(15, { ops: 6, zeroBased: true })), '1', 'DX7 ALG 16 single carrier = OP 1');
  assertEq(extractCarriers(C.renderFmAlgoSvg(31, { ops: 6, zeroBased: true })), '1,2,3,4,5,6', 'DX7 ALG 32 additive carriers = OP 1..6');
  var svg4 = C.renderFmAlgoSvg(5);
  assert(svg4.indexOf('data-sm-fm-ops="4"') !== -1 && svg4.indexOf('>ALG 5<') !== -1, '4-op TX81Z renderFmAlgoSvg(5) preserved');

  /* 2. seven_seg 1-based 01..32 formatting + title preservation on updateDisplaysLive */
  var segSpec = { min: 0, max: 31, enum_values: [] };
  for (var si = 1; si <= 32; si++) segSpec.enum_values.push(String(si));
  var segInitHtml = C.renderDisplayControlHtml(
    { type: 'display', style: 'seven_seg', title: 'ALG', digits: 2, ledColor: 'red', params: { value: 'common.algorithm' } },
    { value: 0, paramValuesByRole: { value: 0 }, paramSpecsByRole: { value: segSpec } },
    'hardware'
  );
  assert(segInitHtml.indexOf('sm-hw-7seg-head">ALG<') !== -1, 'seven_seg renders ALG title header');
  assert(segInitHtml.indexOf('aria-label="ALG 01"') !== -1, 'seven_seg formats 0 -> 01 on DX7 2-digit LED');

  var mockDispStore = {
    getParamSlotByKey: function (k) { return k === 'common.algorithm' ? 0 : -1; },
    getParamValue: function () { return 31; },
    getParamSpec: function (k) { return (k === 'common.algorithm' || k === 0) ? segSpec : null; }
  };
  var segEl = makeEl('div');
  segEl.setAttribute('data-sm-display-type', 'seven_seg');
  segEl.setAttribute('data-sm-display-params', JSON.stringify({ value: 'common.algorithm' }));
  segEl.setAttribute('data-sm-digits', '2');
  segEl.setAttribute('data-sm-led-color', 'red');
  segEl.setAttribute('data-sm-title', 'ALG');
  var segHost = makeEl('div');
  segHost.querySelectorAll = function (sel) { return sel === '[data-sm-display-type]' ? [segEl] : []; };
  C.updateDisplaysLive(segHost, mockDispStore, null, 'hardware', 0, 31);
  assert(segEl.innerHTML.indexOf('sm-hw-7seg-head">ALG<') !== -1, 'updateDisplaysLive preserves seven_seg ALG title header');
  assert(segEl.innerHTML.indexOf('aria-label="ALG 32"') !== -1, 'updateDisplaysLive formats 31 -> 32 on DX7 seven_seg');

  /* 3. curve_env: Inverted-rate FM 4-rate/4-level, 6-stage DAHDSR (Sub 37), and 5-stage ADSTR (Virus) */
  function parseSvgPathPoints(svg) {
    var m = /<path d="([^"]+)"/.exec(svg);
    if (!m) return [];
    var raw = m[1].split(/\s+[MLZ]\s*|^M/);
    var pts = [];
    for (var i = 0; i < raw.length; i++) {
      if (!raw[i] || raw[i].indexOf(',') === -1) continue;
      var xy = raw[i].split(',');
      pts.push({ x: parseFloat(xy[0]), y: parseFloat(xy[1]) });
    }
    return pts;
  }
  var fmFast = C.renderEnvSvg(99, 75, 99, 60, 'hardware', false, {
    mode: 'fm_4rate', rate1: 99, rate2: 75, rate3: 65, rate4: 60, level1: 99, level2: 92, level3: 99, level4: 0
  });
  var fmSlow = C.renderEnvSvg(0, 75, 99, 60, 'hardware', false, {
    mode: 'fm_4rate', rate1: 0, rate2: 75, rate3: 65, rate4: 60, level1: 99, level2: 92, level3: 99, level4: 0
  });
  var ptsFast = parseSvgPathPoints(fmFast);
  var ptsSlow = parseSvgPathPoints(fmSlow);
  assert((ptsFast[1].x - ptsFast[0].x) < (ptsSlow[1].x - ptsSlow[0].x) * 0.3, 'DX7 Rate 99 draws instant narrow attack vs Rate 0 wide slow ramp');
  assertEq(ptsFast[1].y, ptsFast[3].y, 'DX7 Level 99 reaches 100% topY height on 0..99 range (not capped at 99/127)');

  var dahNoDly = C.renderEnvSvg(20, 50, 80, 40, 'hardware', false, { mode: 'dahdsr', delay: 0, hold: 0 });
  var dahWithDly = C.renderEnvSvg(20, 50, 80, 40, 'hardware', false, { mode: 'dahdsr', delay: 90, hold: 90 });
  assert(dahWithDly.indexOf('>DL<') !== -1 && dahWithDly.indexOf('>H<') !== -1, 'Moog 6-stage DAHDSR renders DL and H stages when > 0');
  assert(parseSvgPathPoints(dahWithDly).length > parseSvgPathPoints(dahNoDly).length, 'Moog DAHDSR adds delay & hold vertices');

  var adstrFall = parseSvgPathPoints(C.renderEnvSvg(20, 50, 70, 40, 'hardware', false, {
    mode: 'adstr', sustainTime: -50, ranges: { sustain_time: { min: -64, max: 63 } }
  }));
  var adstrFlat = parseSvgPathPoints(C.renderEnvSvg(20, 50, 70, 40, 'hardware', false, {
    mode: 'adstr', sustainTime: 0, ranges: { sustain_time: { min: -64, max: 63 } }
  }));
  var adstrRise = parseSvgPathPoints(C.renderEnvSvg(20, 50, 70, 40, 'hardware', false, {
    mode: 'adstr', sustainTime: 50, ranges: { sustain_time: { min: -64, max: 63 } }
  }));
  assert(adstrFall[3].y > adstrFlat[3].y, 'Virus ADSTR negative sustain_time slopes downward toward 0');
  assertEq(adstrFlat[2].y, adstrFlat[3].y, 'Virus ADSTR center sustain_time holds flat sustain');
  assert(adstrRise[3].y < adstrFlat[3].y, 'Virus ADSTR positive sustain_time slopes upward toward max');

  /* 4. Live mod_matrix route derivation from synth matrix parameters */
  var mmStore = SM.createStore();
  mmStore.selectSynth('ms2000');
  var liveRoutes0 = C.deriveLiveModRoutes(mmStore, mmStore.getSynth(), { routes: 'meta.mod_routes' });
  assertEq(liveRoutes0.length, 3, 'MS2000 live mod_matrix derives 3 non-zero VP routes (filtering VP4 intensity=0)');
  assertEq(liveRoutes0[0].src, 'Vel', 'MS2000 VP1 live route source = Vel');
  assertEq(liveRoutes0[0].dst, 'Cutoff', 'MS2000 VP1 live route dest = Cutoff');
  assertEq(liveRoutes0[0].amt, 28, 'MS2000 VP1 live route intensity = +28');
  var vp4AmtSlot = mmStore.getParamSlotByKey('timbre1.vp4.intensity');
  mmStore.setParam(1, vp4AmtSlot, -42);
  var liveRoutes1 = C.deriveLiveModRoutes(mmStore, mmStore.getSynth(), { routes: 'meta.mod_routes' });
  assertEq(liveRoutes1.length, 4, 'Editing VP4 intensity from 0 -> -42 activates 4th live mod_matrix route');
  assertEq(liveRoutes1[3].amt, -42, 'VP4 live route reflects -42 intensity');

  /* 5. part-strip.js: 4-slot Clavia Nord Lead 2X shrinks to 4 Slots A-D instead of 16 parts */
  var nordStripHtml = C.renderPartStripHtml({
    activePart: 2,
    getPartCount: function () { return 4; },
    getSynth: function () { return { id: 'nord_lead_2x', profileId: 'clavia.nord_lead_2x', name: 'Clavia Nord Lead 2X', multitimbral: true, oneWay: false, parts: [1, 2, 3, 4] }; }
  }, { mode: 'compact' });
  assert(nordStripHtml.indexOf('>Slot<') !== -1, 'Nord Lead 2X part-strip renders Slot label');
  assert(nordStripHtml.indexOf('Select Slot A') !== -1 && nordStripHtml.indexOf('Select Slot D') !== -1, 'Nord Lead 2X part-strip renders Slots A..D');
  assert(nordStripHtml.indexOf('data-sm-ps-part-select') === -1 && nordStripHtml.indexOf('data-sm-ps-part="5"') === -1, 'Nord Lead 2X part-strip has zero phantom parts 5..16');

  /* 6. panel-renderer.js updateLive: 3-arg updateKnobCardLive & [data-sm-hw-control="1"][data-sm-param-index] */
  var livePrStore = SM.createStore();
  livePrStore.selectSynth('ms2000');
  var knobWrapEl = makeEl('div');
  var knobValEl = makeEl('span');
  var knobCardEl = makeEl('div');
  var cutSlot = livePrStore.getParamSlotByKey('timbre1.filter.cutoff');
  knobCardEl.setAttribute('data-sm-knob-card', String(cutSlot));
  knobCardEl.setAttribute('data-sm-min', '0');
  knobCardEl.setAttribute('data-sm-max', '127');
  knobCardEl.querySelector = function (sel) {
    if (sel === '[data-sm-knob-svg-wrap="' + cutSlot + '"]') return knobWrapEl;
    if (sel === '[data-sm-knob-val="' + cutSlot + '"]') return knobValEl;
    return null;
  };
  var distSlot = livePrStore.getParamSlotByKey('timbre1.amp.distortion');
  var btnHitEl = makeEl('button');
  var btnValEl = makeEl('span');
  var btnCardEl = makeEl('div');
  btnCardEl.setAttribute('data-sm-hw-control', '1');
  btnCardEl.setAttribute('data-sm-param-index', String(distSlot));
  btnCardEl.setAttribute('data-sm-control-type', 'button');
  btnCardEl.setAttribute('data-sm-min', '0');
  btnCardEl.setAttribute('data-sm-max', '1');
  btnCardEl.setAttribute('data-sm-active-value', '1');
  btnCardEl.setAttribute('data-sm-inactive-value', '0');
  btnCardEl.querySelector = function (sel) {
    if (sel === '[data-sm-button-hit="' + distSlot + '"]') return btnHitEl;
    if (sel === '[data-sm-hw-val="' + distSlot + '"]') return btnValEl;
    return null;
  };
  var prHost = makeEl('div');
  prHost.querySelectorAll = function (sel) {
    if (sel === '[data-sm-knob-card]') return [knobCardEl];
    if (sel === '[data-sm-hw-control="1"][data-sm-param-index]') return [btnCardEl];
    if (sel === '[data-sm-hw-control="1"][data-sm-param-index="' + distSlot + '"]') return [btnCardEl];
    return [];
  };
  prHost.querySelector = function () { return null; };
  var prStage = SM.Stages.get('panel_renderer')();
  prStage.mount(prHost, livePrStore);
  livePrStore.setParam(1, cutSlot, 119);
  livePrStore.setParam(1, distSlot, 1);
  prStage.updateLive(livePrStore);
  assertEq(knobValEl.textContent, '119', 'panel-renderer updateLive passes 3 args to updateKnobCardLive and updates readout to 119');
  assert(knobWrapEl.innerHTML.indexOf('<svg') !== -1, 'panel-renderer updateLive updates knob SVG arc');
  assertEq(btnValEl.textContent, 'ON', 'panel-renderer updateLive updates [data-sm-hw-control="1"] button state to ON');

  /* 7. Dynamic Hub Synth & Panel Discovery (zero hardcoded 9-synth gate) */
  var origFetchDyn = fetch;
  var origWinFetchDyn = window.fetch;
  var dynPanelYaml = [
    'schema: "patchscreen.panel/v1"',
    'id: "community.juno_test.hardware"',
    'profile_id: "roland.juno_dynamic_test"',
    'name: "Dynamic Juno Test Panel"',
    'description: "Dynamic Hub panel discovery proof"',
    'author: "JSC Test"',
    'verification:',
    '  panel_fidelity: ai_draft',
    'chassis:',
    '  columns: 12',
    '  show_part_strip: true',
    'sections:',
    '  - id: vcf',
    '    title: "VCF"',
    '    col: 1',
    '    row: 1',
    '    colSpan: 4',
    '    grid:',
    '      cols: 2',
    '      rows: 1',
    '    controls:',
    '      - type: fader',
    '        col: 1',
    '        row: 1',
    '        param: "vcf.cutoff"',
    '        label: "FREQ"',
    '      - type: fader',
    '        col: 2',
    '        row: 1',
    '        param: "vcf.res"',
    '        label: "RES"'
  ].join('\n');

  function syncPromDyn(val) {
    return {
      then: function (onOk) {
        var next = typeof onOk === 'function' ? onOk(val) : val;
        return (next && typeof next.then === 'function') ? next : syncPromDyn(next);
      },
      'catch': function () { return this; }
    };
  }

  fetch = function (url) {
    var u = String(url);
    var payload = { ok: true };
    if (u.indexOf('/v1/panels') !== -1) {
      payload = [{ id: 'community.juno_test.hardware', profile_id: 'roland.juno_dynamic_test', yaml: dynPanelYaml }];
    } else if (u.indexOf('/v1/instruments/juno-dyn/schema') !== -1) {
      payload = {
        schema_hash: 'sha-juno-dyn',
        capabilities: { multitimbral_parts: 4, two_way: true },
        parameters: [
          { index: 0, id: 'vcf.cutoff', label: 'VCF Freq', range: [0, 127], default: 80, value_type: 'int', fast_path_cc: 74 },
          { index: 1, id: 'vcf.res', label: 'VCF Res', range: [0, 127], default: 20, value_type: 'int', fast_path_cc: 71 }
        ]
      };
    } else if (u.indexOf('/v1/instruments/juno-dyn/panels') !== -1 || u.indexOf('/v1/instruments/juno-dyn/panel') !== -1) {
      payload = { yaml: dynPanelYaml };
    }
    return syncPromDyn({
      ok: true,
      status: 200,
      json: function () { return syncPromDyn(payload); },
      text: function () { return syncPromDyn(JSON.stringify(payload)); }
    });
  };
  window.fetch = fetch;

  var dynStore = SM.createStore();
  dynStore.connectHub('ws://127.0.0.1:48100/v1/ws', 'tok-dyn');
  var dynSock = wsInstances[wsInstances.length - 1];
  dynSock._open();
  dynSock._recvJson({
    v: '0.1',
    type: 'welcome',
    hub_id: 'hub-dyn',
    client_id: 'c-dyn',
    instruments: [
      { inst_id: 'juno-dyn', inst_slot: 0, profile_id: 'roland.juno_dynamic_test', display_name: 'Roland Juno Dynamic', online: true, two_way: true, multitimbral_parts: 4 }
    ]
  });
  var openDevs = dynStore.getOpenDevices();
  assert(openDevs.some(function (d) { return d && d.id === 'juno-dyn' && d.online === true; }), 'Dynamic Hub instrument appears in top-bar getOpenDevices()');
  dynStore.selectSynth('juno-dyn');
  assertEq(dynStore.getSynth().id, 'juno-dyn', 'Dynamic Hub instrument selectable via selectSynth');
  assertEq(dynStore.getPartCount(), 4, 'Dynamic Hub instrument shrinks partCount to exact schema multitimbral_parts=4');
  assert(Boolean(dynStore.getPanel('juno-dyn') && dynStore.getPanel('juno-dyn').id === 'community.juno_test.hardware'), 'Dynamic Hub YAML panel parsed and registered');
  var dynMountHost = makeEl('div');
  var dynStage = SM.Stages.get('panel_renderer')();
  dynStage.mount(dynMountHost, dynStore);
  assert(dynMountHost.innerHTML.indexOf('Dynamic Juno Test Panel') !== -1, 'panel_renderer renders dynamically discovered Hub synth & YAML panel');
  dynStage.unmount();
  dynStore.disconnectHub();
  delete SM.SYNTHS['juno-dyn'];
  delete SM.PANELS['juno-dyn'];
  delete SM.PANELS['roland.juno_dynamic_test'];
  delete SM.PANEL_CATALOG['juno-dyn'];
  fetch = origFetchDyn;
  window.fetch = origWinFetchDyn;

  /* 8. Offline Catalog & Disk-YAML 100% Validation + 3-Skin Mount across all 6 Classic Synths (Phase 3 RE) */
  var classicPairs = [
    { sid: 'ms2000', panelFile: 'panels/korg_ms2000.panel.yaml', expectedParams: 55 },
    { sid: 'dx7', panelFile: 'panels/yamaha_dx7.panel.yaml', expectedParams: 145 },
    { sid: 'virus', panelFile: 'panels/access_virus.panel.yaml', expectedParams: 134 },
    { sid: 'nord_lead_2x', panelFile: 'panels/clavia_nord_lead_2x.panel.yaml', expectedParams: 43 },
    { sid: 'waldorf_q', panelFile: 'panels/waldorf_q.panel.yaml', expectedParams: 111 },
    { sid: 'sub37', panelFile: 'panels/moog_sub37.panel.yaml', expectedParams: 76 }
  ];
  var catStore = SM.createStore();
  for (var cpi = 0; cpi < classicPairs.length; cpi++) {
    var cp = classicPairs[cpi];
    var sDef = SM.SYNTHS[cp.sid];
    var bPan = SM.PANELS[cp.sid];
    assert(Boolean(sDef && bPan), cp.sid + ' bundled in SM.SYNTHS & SM.PANELS');
    assertEq(sDef.controls.length, cp.expectedParams, cp.sid + ' bundled controls count === ' + cp.expectedParams);
    var bundledRep = SM.Panels.validatePanel(bPan, sDef);
    assertEq(bundledRep.valid, true, cp.sid + ' bundled panel passes validatePanel');
    assertEq(bundledRep.errors.length, 0, cp.sid + ' bundled panel has 0 errors');
    assertEq(bundledRep.coverage.mapped_params, cp.expectedParams, cp.sid + ' 100% mapped coverage (' + cp.expectedParams + ')');

    var diskYaml = readFile(cp.panelFile);
    var diskParsed = SM.Panels.parseSimplePanelText(diskYaml);
    var diskRep = SM.Panels.validatePanel(diskParsed, sDef);
    assertEq(diskRep.valid, true, cp.panelFile + ' parsed from disk passes validatePanel');
    assertEq(diskRep.coverage.mapped_params, cp.expectedParams, cp.panelFile + ' disk YAML 100% mapped coverage');

    catStore.selectSynth(cp.sid);
    assertEq(catStore.getSynth().id, cp.sid, 'selectSynth(' + cp.sid + ') active');
    assertEq(catStore.hasHardwarePanel(cp.sid), true, 'hasHardwarePanel(' + cp.sid + ') true');
    var allSkins = ['hardware', 'metal', 'vector'];
    for (var ski = 0; ski < allSkins.length; ski++) {
      catStore.setTheme(allSkins[ski]);
      var mountEl = makeEl('div');
      var stg = SM.Stages.get('panel_renderer')();
      stg.mount(mountEl, catStore);
      assert(mountEl.innerHTML.indexOf('data-sm-stage="panel_renderer"') !== -1, 'panel_renderer mounts ' + cp.sid + ' in ' + allSkins[ski]);
      assert(mountEl.innerHTML.indexOf('HW -1') === -1, 'zero phantom HW -1 badges on ' + cp.sid + ' in ' + allSkins[ski]);
      if (ski === 0) {
        if (cp.sid === 'dx7') {
          assert(mountEl.innerHTML.indexOf('data-sm-fm-ops="6"') !== -1, 'DX7 panel mounts 6-op fm_algo SVG');
          assert(mountEl.innerHTML.indexOf('data-sm-env-mode="fm_4rate"') !== -1, 'DX7 panel mounts inverted-rate fm_4rate curve_env');
          assert(mountEl.innerHTML.indexOf('sm-hw-7seg-head">ALG<') !== -1, 'DX7 panel mounts seven_seg ALG readout');
        } else if (cp.sid === 'sub37') {
          assert(mountEl.innerHTML.indexOf('data-sm-env-mode="dahdsr"') !== -1, 'Moog Sub 37 panel mounts 6-stage DAHDSR curve_env');
        } else if (cp.sid === 'virus') {
          assert(mountEl.innerHTML.indexOf('data-sm-env-mode="adstr"') !== -1, 'Access Virus panel mounts 5-stage ADSTR curve_env');
          assert(mountEl.innerHTML.indexOf('data-sm-display-type="mod_matrix"') !== -1, 'Access Virus panel mounts live mod_matrix');
          /* Multi-destination Assign 2 (dest2/amount2) & Assign 3 (dest3/amount3) route derivation */
          catStore.setParamByKey(1, 'mod2.source', 3);
          catStore.setParamByKey(1, 'mod2.dest', 12);
          catStore.setParamByKey(1, 'mod2.amount', 24);
          catStore.setParamByKey(1, 'mod2.dest2', 15);
          catStore.setParamByKey(1, 'mod2.amount2', -18);
          var virRoutes = C.deriveLiveModRoutes(catStore, catStore.getSynth(), { routes: 'meta.mod_routes' });
          assert(virRoutes.some(function (r) { return r.amt === -18; }), 'Virus C multi-dest mod2.dest2/amount2 derived in live mod_matrix');
        } else if (cp.sid === 'nord_lead_2x') {
          assert(mountEl.innerHTML.indexOf('Select Slot A') !== -1 && mountEl.innerHTML.indexOf('data-sm-ps-part="5"') === -1, 'Nord Lead 2X panel mounts 4-Slot A-D strip');
          assert(mountEl.innerHTML.indexOf('data-sm-digits="3"') !== -1, 'Nord Lead 2X panel mounts 3-digit seven_seg LED');
        } else if (cp.sid === 'waldorf_q') {
          assert(mountEl.innerHTML.indexOf('data-sm-env-mode="ads1ds2r"') !== -1, 'Waldorf Q panel mounts 5-stage ADS1DS2R curve_env');
          assert(mountEl.innerHTML.indexOf('data-sm-knob-style="encoder"') !== -1, 'Waldorf Q panel mounts endless rotary encoders');
        } else if (cp.sid === 'ms2000') {
          assert(mountEl.innerHTML.indexOf('data-sm-control-type="fader"') === -1, 'Korg MS2000 panel uses authentic 35-pot rotary layout with 0 linear faders');
        }
      }
      stg.unmount();
    }
  }

  /* Verify remaining 3 E-MU disk YAML panels also parse & match SM.PANELS (9/9 shipped panels covered) */
  var emuPanelFiles = [
    { key: 'xl7', file: 'panels/emu_xl7.panel.yaml' },
    { key: 'xl7_twister_companion', file: 'panels/emu_xl7_twister_companion.panel.yaml' },
    { key: 'p2000', file: 'panels/emu_proteus2000.panel.yaml' }
  ];
  for (var epi = 0; epi < emuPanelFiles.length; epi++) {
    var ep = emuPanelFiles[epi];
    var epParsed = SM.Panels.parseSimplePanelText(readFile(ep.file));
    assertEq(epParsed.id, SM.PANELS[ep.key].id, ep.file + ' disk YAML matches bundled SM.PANELS.' + ep.key);
  }
  var expectedPanelKeys = ['xl7', 'xl7_twister_companion', 'p2000', 'ms2000', 'dx7', 'virus', 'nord_lead_2x', 'waldorf_q', 'sub37'];
  for (var pkIdx = 0; pkIdx < expectedPanelKeys.length; pkIdx++) {
    assert(Boolean(SM.PANELS[expectedPanelKeys[pkIdx]]), 'Shipped panel bundled in SM.PANELS.' + expectedPanelKeys[pkIdx]);
  }

  /* Verify showcase.js exposes all 6 classic synths in header selector */
  docElements['sm-wb-header'] = makeEl('header');
  docElements['sm-wb-root'] = makeEl('main');
  load('ui/showcase/showcase.js');
  var wbHdrHtml = docElements['sm-wb-header'].innerHTML;
  for (var wsi = 0; wsi < classicPairs.length; wsi++) {
    assert(wbHdrHtml.indexOf('data-wb-synth="' + classicPairs[wsi].sid + '"') !== -1, 'showcase.js header selector includes ' + classicPairs[wsi].sid);
  }
  delete docElements['sm-wb-header'];
  delete docElements['sm-wb-root'];
})();

/* ---------- 17. Static Safari 12 Forbidden-Syntax Audit ---------- */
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

var cssFiles = ['ui/shell/tokens.css', 'ui/components/chrome.css', 'ui/shell/shell.css', 'ui/components/components.css'];
for (var ci = 0; ci < cssFiles.length; ci++) {
  var css = stripComments(readFile(cssFiles[ci]));
  assert(!/:where\s*\(/.test(css), cssFiles[ci] + ' has no :where()');
  assert(!/display\s*:\s*flex[^}]*(^|[;\s])gap\s*:/mi.test(css), cssFiles[ci] + ' has no flexbox gap');
  assert(!/url\s*\(\s*['"]?https?:/i.test(css), cssFiles[ci] + ' has no external font/asset URL');
}

/* Hard-coded control heights left in shell.css and components.css. Lower it as screens migrate. */
var LEGACY_LITERAL_HEIGHTS = 10;
/* ---------- 18. Chrome kit: one set of chrome controls, sized and typed by tokens ---------- */
(function () {
  var tokensCss = stripComments(readFile('ui/shell/tokens.css'));
  var kitCss = stripComments(readFile('ui/components/chrome.css'));
  var shellCss = stripComments(readFile('ui/shell/shell.css'));
  var compCss = stripComments(readFile('ui/components/components.css'));
  var legacyCss = shellCss + '\n' + compCss;

  /* Tokens: sizes, spacing and type live in tokens.css, once, for every skin. */
  var sizeTokens = ['--sm-ctl-h', '--sm-ctl-inset', '--sm-ctl-pad', '--sm-gap-1', '--sm-gap-2', '--sm-gap-3', '--sm-gap-4',
    '--sm-text-legend', '--sm-text-label', '--sm-text-body', '--sm-text-title', '--sm-weight-label', '--sm-weight-strong'];
  for (var ti = 0; ti < sizeTokens.length; ti++) {
    assert(tokensCss.indexOf(sizeTokens[ti] + ':') !== -1, 'tokens.css defines ' + sizeTokens[ti]);
  }
  assert(/--sm-ctl-h:\s*44px/.test(tokensCss), 'the control height token is the 44px touch floor');

  /* The kit loads after the tokens and before the legacy sheets, in both entry pages. */
  var pages = ['ui/shell/index.html', 'ui/showcase/index.html'];
  for (var pi = 0; pi < pages.length; pi++) {
    var html = readFile(pages[pi]);
    var iTok = html.indexOf('tokens.css');
    var iKit = html.indexOf('components/chrome.css');
    var iShell = html.indexOf('shell.css');
    assert(iKit !== -1, pages[pi] + ' links chrome.css');
    assert(iTok < iKit && iKit < iShell, pages[pi] + ' loads chrome.css between tokens.css and shell.css');
  }

  /* The kit defines each component once. */
  var kitClasses = ['.sm-btn', '.sm-btn-primary', '.sm-btn-danger', '.sm-btn-ghost', '.sm-key', '.sm-key-led', '.sm-seg', '.sm-seg-btn',
    '.sm-tabs', '.sm-tab', '.sm-select', '.sm-text-input', '.sm-icon-btn', '.sm-display', '.sm-status', '.sm-led', '.sm-check'];
  for (var ki = 0; ki < kitClasses.length; ki++) {
    var esc = kitClasses[ki].replace(/[.\-]/g, '\\$&');
    assert(new RegExp('(^|[\\s,}])' + esc + '\\s*[{,]').test(kitCss), 'chrome.css defines ' + kitClasses[ki]);
    assert(!new RegExp('(^|\\n)' + esc + '\\s*\\{').test(legacyCss), 'legacy sheets no longer carry a base rule for ' + kitClasses[ki]);
  }

  /* Inside the kit, control sizes and type sizes come from tokens, never literals. */
  var kitHeights = kitCss.match(/(?:^|[\s;{])(?:min-)?height:\s*[^;}]+/g) || [];
  for (var hi = 0; hi < kitHeights.length; hi++) {
    var hm = /(\d+)px/.exec(kitHeights[hi]);
    assert(!hm || Number(hm[1]) < 24 || kitHeights[hi].indexOf('var(') !== -1,
      'chrome.css control height uses a token, not a literal: ' + kitHeights[hi].replace(/\s+/g, ' '));
  }
  var kitFonts = kitCss.match(/font-size:\s*[^;}]+/g) || [];
  assert(kitFonts.length > 0, 'chrome.css sets type sizes');
  for (var fi = 0; fi < kitFonts.length; fi++) {
    assert(kitFonts[fi].indexOf('var(--sm-text-') !== -1, 'chrome.css type size uses a token: ' + kitFonts[fi]);
  }
  assert(!/border-radius:\s*(99|999|9999)px/.test(kitCss), 'chrome.css draws no pill shapes');

  /* No button, tab, select or toggle family outside the kit. Two things may carry such a
     name: a synth-panel primitive (the hardware control system, listed here and closed), and
     a layout hook that sits on a kit control and paints nothing of its own. */
  var PANEL_PRIMITIVES = [
    'sm-hw-btn-step', 'sm-hw-cycle-btn', 'sm-hw-label-btn', 'sm-hw-seg-btn', 'sm-hw-tab-body', 'sm-hw-tab-btn', 'sm-hw-tab-group',
    'sm-hw-tab-head', 'sm-hw-tab-panel', 'sm-hw-tab-strip', 'sm-hw-toggle-hit', 'sm-hw-toggle-tri', 'sm-knob-label-btn',
    'sm-pr-tab-sections', 'sm-rename-reset-btn'
  ];
  var KIT_NAMES = ['sm-btn', 'sm-btn-primary', 'sm-btn-danger', 'sm-btn-ghost', 'sm-btn-icon', 'sm-icon-btn', 'sm-seg-btn', 'sm-select', 'sm-tab', 'sm-tabs'];
  var famRe = /\.(sm-(?:[a-z0-9]+-)*(?:btn|btns|tab|tabs|select|toggle)(?:-[a-z0-9]+)*)(?![a-z0-9-])/g;
  var seen = {};
  var fm;
  while ((fm = famRe.exec(legacyCss + '\n' + kitCss)) !== null) { seen[fm[1]] = true; }
  var names = Object.keys(seen).sort();
  for (var ni = 0; ni < names.length; ni++) {
    var nm = names[ni];
    if (KIT_NAMES.indexOf(nm) !== -1 || PANEL_PRIMITIVES.indexOf(nm) !== -1) { continue; }
    assert(!new RegExp('\\.' + nm + '(?![a-z0-9-])[^{}]*\\{[^}]*(background|border-radius|box-shadow)[a-z-]*\\s*:').test(legacyCss),
      'control family "' + nm + '" paints its own surface — build it from the chrome kit (ui/components/chrome.css) instead');
  }
  for (var li = 0; li < PANEL_PRIMITIVES.length; li++) {
    assert(seen[PANEL_PRIMITIVES[li]] === true, 'PANEL_PRIMITIVES entry "' + PANEL_PRIMITIVES[li] + '" is gone from the CSS — delete it from the list');
  }

  /* Ratchet 2: hard-coded control heights in the legacy sheets only go down. */
  var literalHeights = (legacyCss.match(/(?:min-)?height:\s*(?:28|30|32|34|36|40|44)px/g) || []).length;
  assert(literalHeights <= LEGACY_LITERAL_HEIGHTS,
    'hard-coded control heights grew to ' + literalHeights + ' (budget ' + LEGACY_LITERAL_HEIGHTS + ') — use var(--sm-ctl-h)');

  /* Every screen is on the kit: the families they used to own are gone everywhere. */
  var retired = ['sm-console-tab', 'sm-header-select', 'sm-patch-step-btn', 'sm-patch-browse-btn', 'sm-patch-oled-window', 'sm-ab-caret',
    'sm-ab-group', 'sm-seg-group', 'sm-dirty-pill', 'sm-status-pill', 'sm-mixer-toggle', 'sm-mixer-bank-tab', 'sm-mixer-led',
    'sm-btn-sm', 'sm-btn-sync', 'sm-hw-switch', 'sm-cg-btn', 'sm-cg-select', 'sm-cg-seg', 'sm-ps-btn', 'sm-ps-select', 'sm-ps-seg',
    'sm-ps-ch-led', 'sm-ml-btn', 'sm-xl7-btn', 'sm-xl7-seg', 'sm-pe-btn', 'sm-pe-select', 'sm-pe-input', 'sm-track-btn',
    'sm-led-btn', 'sm-header-toggle', 'sm-util-tab', 'sm-utility-tabs', 'sm-cc-select', 'sm-save-hw-toggle', 'sm-settings-exp-toggle',
    'sm-hdr-badge', 'sm-update-pill', 'sm-toast-action', 'sm-toast-close', 'sm-bc-dismiss', 'class="sm-input', '.sm-input'];
  var allSrc = legacyCss + '\n' + kitCss + '\n' + readFile('ui/showcase/showcase.js');
  for (var si = 0; si < loadOrder.length; si++) { allSrc += '\n' + readFile(loadOrder[si]); }
  /* A data-sm-* hook may keep an old name; only classes are retired. */
  allSrc = allSrc.replace(/data-sm-/g, 'data-');
  for (var ri = 0; ri < retired.length; ri++) {
    assert(allSrc.indexOf(retired[ri]) === -1, 'retired class "' + retired[ri] + '" is gone from the CSS and scripts');
  }
  var chromeScripts = ['ui/shell/app.js', 'ui/components/patch-bar.js', 'ui/components/part-strip.js', 'ui/components/midi-learn.js',
    'ui/components/broadcast-bar.js', 'ui/components/utility-tabs.js', 'ui/stages/custom-grid.js', 'ui/stages/multi-mixer.js',
    'ui/stages/xl7-hardware-map.js', 'ui/stages/panel-renderer.js', 'ui/stages/panel-editor.js', 'ui/showcase/showcase.js'];
  for (var qi = 0; qi < chromeScripts.length; qi++) {
    var src = readFile(chromeScripts[qi]);
    assert(!/&#9662;|&lt;<\/button>|&gt;<\/button>|&times;<\/button>/.test(src), chromeScripts[qi] + ' draws icons instead of text glyphs');
    assert(!/<input type="checkbox"(?![^>]*class="sm-check-box")/.test(src), chromeScripts[qi] + ' draws every checkbox with the kit');
  }

  /* Header. */
  assert(hdrHtml.indexOf('class="sm-tabs"') !== -1 && hdrHtml.indexOf('class="sm-tab') !== -1, 'header view switch is kit tabs');
  assert(/<select class="sm-select sm-synth-select"/.test(hdrHtml), 'header synth picker is a kit select');
  assert(/class="sm-status[ "]/.test(hdrHtml) && hdrHtml.indexOf('class="sm-led"') !== -1, 'header connection state is an LED and legend');
  assert(/class="sm-icon-btn[ "]/.test(hdrHtml), 'header Setup is a kit icon button');

  /* Patch bar. */
  var kitStore = SM.createStore();
  kitStore.selectSynth('xl7');
  var bar = SM.Components.renderPatchBarHtml(kitStore, {});
  assert(/class="sm-display sm-patch-display"/.test(bar), 'patch readout is a kit display');
  assert(/<button type="button" class="sm-icon-btn" data-sm-patch-prev="1"[^>]*>\s*<svg/.test(bar), 'previous-patch is a drawn icon button');
  assert(/<button type="button" class="sm-icon-btn" data-sm-patch-next="1"[^>]*>\s*<svg/.test(bar), 'next-patch is a drawn icon button');
  assert(/<select class="sm-select" data-sm-patch-select="1"/.test(bar), 'patch picker is a kit select');
  assert(/<button type="button" class="sm-btn[ "][^>]*data-sm-patch-browse="1"/.test(bar), 'Browse is a kit button outside the display');
  assert(/<button type="button" class="sm-btn"[^>]*data-sm-patch-undo="1"/.test(bar), 'Undo is a plain kit button');
  assert(/<div class="sm-seg"[^>]*aria-label="A\/B Compare">\s*<button type="button" class="sm-seg-btn is-active" data-sm-ab="A"[^>]*>A<\/button>\s*<button type="button" class="sm-seg-btn" data-sm-ab="B"[^>]*>B<\/button>\s*<\/div>/.test(bar),
    'A/B is a two-segment kit choice with no LEDs and no menu segment');
  assert(/<button type="button" class="sm-btn sm-btn-icon[ "][^>]*data-sm-ab-menu-toggle="1"[^>]*>\s*<svg/.test(bar), 'the patch actions menu is its own icon button');
  assert(/<button type="button" class="sm-key[ "][^>]*data-sm-audition-toggle="1"[^>]*>\s*<span class="sm-key-led"/.test(bar), 'Audition is a latching key with an LED');
  assert(/class="sm-status is-ok"/.test(bar) && bar.indexOf('>Saved<') !== -1, 'saved state is an LED and legend');
  assert(/class="sm-btn"[^>]*data-sm-patch-save-toggle="1"/.test(bar), 'Save Patch is a plain key while nothing is edited');
  kitStore.setParam(1, 0, 99);
  var barDirty = SM.Components.renderPatchBarHtml(kitStore, {});
  assert(/class="sm-btn sm-btn-primary"[^>]*data-sm-patch-save-toggle="1"/.test(barDirty), 'Save Patch becomes the one primary once the patch is edited');
  assert(/class="sm-status is-warn"/.test(barDirty) && barDirty.indexOf('>Edited<') !== -1, 'edited state lights the LED');
  assertEq((barDirty.match(/sm-btn-primary/g) || []).length, 1, 'the patch bar has exactly one primary button');

  /* Mixer. */
  kitStore.setLayout('multi_mixer');
  var kitMixHost = makeEl('div');
  kitMixHost.clientWidth = 600;
  var kitMixStage = SM.Stages.get('multi_mixer')();
  kitMixStage.mount(kitMixHost, kitStore);
  var mix = kitMixHost.innerHTML;
  kitStore.setChannelMuted(2, true);
  kitStore.setChannelSoloed(3, true);
  kitMixStage.update(kitStore);
  var mix2 = kitMixHost.innerHTML;
  kitStore.setChannelMuted(2, false);
  kitStore.setChannelSoloed(3, false);
  kitMixStage.unmount();
  assert(/<button type="button" class="sm-key sm-key-red sm-mixer-mute-btn" data-sm-mixer-mute="1"[^>]*>\s*<span class="sm-key-led"/.test(mix), 'Mute is a kit latching key with a red LED');
  assert(/<button type="button" class="sm-key sm-key-green sm-mixer-solo-btn" data-sm-mixer-solo="1"[^>]*>\s*<span class="sm-key-led"/.test(mix), 'Solo is a kit latching key with a green LED');
  assert(/class="sm-key sm-key-red sm-mixer-mute-btn is-active" data-sm-mixer-mute="2"/.test(mix2), 'a muted part lights its key with is-active');
  assert(/class="sm-key sm-key-green sm-mixer-solo-btn is-active" data-sm-mixer-solo="3"/.test(mix2), 'a soloed part lights its key with is-active');
  assert(/<div class="sm-tabs sm-mixer-banks" role="tablist"/.test(mix) && /class="sm-tab is-active" data-sm-mixer-bank="0"/.test(mix), 'bank switch is kit tabs');
  assert(/<button type="button" class="sm-btn sm-btn-ghost sm-mixer-part-btn"/.test(mix), 'part number is a quiet kit button');
  assert(/<div class="sm-display sm-mixer-lcd">/.test(mix), 'strip patch readout is a kit display');

  /* Standard: part strip and grid toolbar. */
  kitStore.setLayout('custom_grid');
  var strip = SM.Components.renderPartStripHtml(kitStore, { mode: 'compact', showLayers: true });
  assert(/<div class="sm-seg"[^>]*aria-label="Part selector">\s*<button type="button" class="sm-seg-btn[ "]/.test(strip), 'part choice is a kit segmented control');
  assert(/<div class="sm-seg"[^>]*aria-label="Layer selector"/.test(strip), 'layer choice is a kit segmented control');
  assert(/<select class="sm-select" data-sm-ps-part-select="1"/.test(strip), 'part picker is a kit select');
  assert(/<button type="button" class="sm-btn" data-sm-ps-push="1"/.test(strip), 'Send Sound is a kit button');
  var tracks = SM.Components.renderPartStripHtml(kitStore, { mode: 'tracks' });
  assert(/<button type="button" class="sm-key sm-ps-ch-pad[ "][^>]*>\s*<span class="sm-key-led"/.test(tracks), 'a part pad is a kit latching key');
  var kitGridHost = makeEl('div');
  var kitGridStage = SM.Stages.get('custom_grid')();
  kitGridStage.mount(kitGridHost, kitStore);
  var grid = kitGridHost.innerHTML;
  kitGridStage.unmount();
  assert(/<div class="sm-seg"[^>]*aria-label="Controls shown">\s*<button type="button" class="sm-seg-btn[ "]/.test(grid), 'Essential | All is a kit segmented control');
  assert(/<button type="button" class="sm-key[ "][^>]*data-sm-learn-toggle="1"[^>]*>\s*<span class="sm-key-led"/.test(grid), 'MIDI Learn is a kit latching key');

  /* Hardware: XL-7 map toolbars. */
  var kitXlHost = makeEl('div');
  var kitXlStage = SM.Stages.get('xl7_hardware_map')();
  kitXlStage.mount(kitXlHost, kitStore);
  var xl = kitXlHost.innerHTML;
  kitXlStage.unmount();
  assert(/<div class="sm-seg"[^>]*aria-label="Knob mode">\s*<button type="button" class="sm-seg-btn[ "]/.test(xl), 'knob mode is a kit segmented control');
  assert(/<div class="sm-tabs"[^>]*aria-label="Display view tabs">\s*<button type="button" role="tab" class="sm-tab[ "]/.test(xl), 'display view switch is kit tabs');

  /* Setup. */
  kitStore.setUtilityTab('setup');
  var setup = SM.Components.renderUtilityHtml(kitStore, {});
  assert(/<div class="sm-tabs sm-util-nav" role="tablist"/.test(setup) && /role="tab" class="sm-tab is-active" data-sm-util-tab="setup"/.test(setup), 'Setup sections are kit tabs');
  assert(/<label class="sm-check[ "][^>]*>\s*<input type="checkbox" class="sm-check-box"/.test(setup), 'Setup checkboxes are kit checks');
  assert(setup.indexOf('sm-btn sm-btn-primary') !== -1, 'Setup still has its primary action');
  assert(/class="sm-key[^"]*" data-sm-bc-toggle="1"[^>]*>\s*<span class="sm-key-led"/.test(setup), 'Label Sync is a latching key');
  assert(/class="sm-key[^"]*" data-sm-toggle-open-device=/.test(setup), 'In Switcher is a latching key');
  assert(!/class="sm-btn sm-btn-primary" data-sm-util-synth=/.test(setup), 'the synth list repeats no filled primary');
  assert(!/class="sm-btn is-active"/.test(setup), 'Setup shows no on/off state on a plain button');

  /* Panel editor: its controls are kit controls, and its stylesheet and script agree on names. */
  var peSrc = readFile('ui/stages/panel-editor.js');
  assert(/class="sm-btn sm-pe-palette-chip"/.test(peSrc), 'a palette entry is a kit button');
  assert(/class="sm-btn sm-pe-ctrl-tile' \+ \(isCtrlSel \? ' is-active'/.test(peSrc), 'a canvas tile is a kit button that latches with is-active');
  assert(/class="sm-btn sm-btn-ghost sm-pe-sec-sel-btn' \+ \(isSecSel \? ' is-active'/.test(peSrc), 'a section title is a kit ghost button');
  assert(/class="sm-status ' \+ \(report\.valid \? 'is-ok' : 'is-warn'\)/.test(peSrc), 'blueprint validity is a kit status');
  var peRules = compCss.match(/\.sm-pe-[a-z0-9-]+/g) || [];
  for (var pri = 0; pri < peRules.length; pri++) {
    assert(peSrc.indexOf(peRules[pri].slice(1)) !== -1, 'panel-editor rule ' + peRules[pri] + ' styles a class the editor emits');
  }
  var peNeeds = ['sm-pe-shell', 'sm-pe-sec', 'sm-pe-sec-head', 'sm-pe-ctrl-tile', 'sm-pe-ctrl-type', 'sm-pe-ctrl-param', 'sm-pe-actions',
    'sm-pe-row-2', 'sm-pe-insp-group', 'sm-pe-status', 'sm-pe-import-drawer', 'sm-pe-trace-drawer', 'sm-pe-tabgroup-note'];
  for (var pni = 0; pni < peNeeds.length; pni++) {
    assert(new RegExp('\\.' + peNeeds[pni] + '(?![a-z0-9-])').test(compCss), 'the editor class ' + peNeeds[pni] + ' has a rule');
  }

  /* Patch library drawer. */
  var utilSrc = readFile('ui/components/utility-tabs.js');
  assert(/<div class="sm-tabs sm-patch-subtabs" role="tablist"/.test(utilSrc) && /role="tab" class="sm-tab' \+ \(subTab === 'software'/.test(utilSrc), 'Library | Synth Memory is kit tabs');
  assert(!/\.sm-patch-subtabs[^{]*\{[^}]*(background|border|padding)\s*:/.test(compCss), 'the drawer tabs have no surface of their own');
  assert(!/sm-btn-primary[^>]*data-sm-(util-load|util-audition|hw-push)=/.test(utilSrc), 'a row in a list repeats no filled primary');

  /* Header extras and transient chrome. */
  var appSrc = readFile('ui/shell/app.js');
  assert(/class="sm-status is-ok" data-sm-open-synths="1"/.test(appSrc), 'the mapped-controls count is a kit status');
  assert(/class="sm-status is-warn" data-sm-reload-ui="1"/.test(appSrc), 'the update notice is a kit status');
  assert(/class="sm-icon-btn" data-sm-toast-close/.test(appSrc), 'toast dismiss is a kit icon button');
  assert(/class="sm-icon-btn" data-sm-bc-dismiss="1"/.test(readFile('ui/components/broadcast-bar.js')), 'label-sync dismiss is a kit icon button');
})();

var indexHtml = readFile('ui/shell/index.html');
assert(!/https?:\/\//i.test(indexHtml), 'ui/shell/index.html has no external URLs');
var showcaseHtml = readFile('ui/showcase/index.html');
assert(!/https?:\/\//i.test(showcaseHtml), 'ui/showcase/index.html has no external URLs');
assert(showcaseHtml.indexOf('data-theme="hardware"') !== -1, 'ui/showcase/index.html defaults to hardware theme');
assert(showcaseHtml.indexOf('controls-basic.js') !== -1, 'ui/showcase/index.html loads controls-basic.js');
assert(showcaseHtml.indexOf('controls-display.js') !== -1, 'ui/showcase/index.html loads controls-display.js');
assert(showcaseHtml.indexOf('panel-editor.js') !== -1, 'ui/showcase/index.html loads panel-editor.js');
assert(showcaseHtml.indexOf('panel-renderer.js') !== -1, 'ui/showcase/index.html loads panel-renderer.js');

/* ---------- ?ws= / ?hub= overrides never carry the pairing token off-host ---------- */
(function () {
  var savedLoc = window.location;
  function autoWs(protocol, host, hostname, search) {
    window.location = { protocol: protocol, host: host, hostname: hostname, pathname: '/shell/', search: search, hash: '' };
    try {
      return SM.Transport.resolveAutoWsUrl(true);
    } finally {
      window.location = savedLoc;
    }
  }
  var own = 'ws://127.0.0.1:48100/v1/ws';
  assertEq(autoWs('http:', '127.0.0.1:48100', '127.0.0.1', '?ws=wss://attacker.example/x'), own,
    'foreign ?ws= target is ignored in favour of the page host');
  assertEq(autoWs('http:', '127.0.0.1:48100', '127.0.0.1', '?hub=http://attacker.example'), own,
    'foreign ?hub= target is ignored in favour of the page host');
  assertEq(autoWs('http:', '127.0.0.1:48100', '127.0.0.1', '?ws=ws://attacker.example%5C@127.0.0.1/x'), own,
    'backslash/userinfo host confusion does not pass as loopback');
  assertEq(autoWs('http:', '127.0.0.1:48100', '127.0.0.1', '?ws=ws://127.0.0.1@attacker.example/x'), own,
    'userinfo host confusion does not pass as loopback');
  assertEq(autoWs('http:', '192.168.1.20:48100', '192.168.1.20', '?ws=ws://127.0.0.1:9/v1/ws'), 'ws://192.168.1.20:48100/v1/ws',
    'LAN page ignores a loopback ?ws= target');
  assertEq(autoWs('http:', 'localhost:8080', 'localhost', '?ws=ws://127.0.0.1:48100/v1/ws'), own,
    'local dev server may target the local Hub');
  assertEq(autoWs('http:', '192.168.1.20:8080', '192.168.1.20', '?hub=http://192.168.1.20:48100'), 'ws://192.168.1.20:48100/v1/ws',
    'same-host ?hub= on another port is honoured');
  assertEq(autoWs('file:', '', '', '?ws=wss://attacker.example/x'), null,
    'file: page ignores a foreign ?ws= target and stays offline');
  assertEq(autoWs('file:', '', '', '?ws=ws://localhost:48100/v1/ws'), 'ws://localhost:48100/v1/ws',
    'file: page may target the local Hub');
})();

/* ---------- Security & Safety Audit Regressions (UI-01 through UI-12) ---------- */
(function () {
  var C = SM.Components;
  var P = SM.Panels;
  var D = SM.Dom;

  /* [UI-01] Non-numeric / injection grid coords rejected by validatePanel & coerced on render */
  var badGridPanel = {
    schema: 'patchscreen.panel/v1',
    id: 'test.badgrid',
    profile_id: 'korg.ms2000',
    name: 'Bad Grid',
    chassis: { columns: '12;background:red' },
    sections: [{
      id: 's1',
      title: 'S1',
      col: '1" onclick="x',
      row: 1,
      colSpan: '6;background:url(x)',
      rowSpan: '2;color:red',
      grid: { cols: '4;evil:1', rows: 1 },
      controls: [{
        type: 'knob',
        style: 'pointer',
        col: '1;bad:1',
        row: '1" onmouseover="x',
        colSpan: '2;x:1',
        rowSpan: '1;y:1',
        param: 'timbre1.filter.cutoff',
        label: 'Cut'
      }]
    }]
  };
  var bgRep = P.validatePanel(badGridPanel, null);
  assertEq(bgRep.valid, false, 'UI-01 validatePanel rejects string/injection grid coords');
  var hasGridErr = false;
  for (var gi = 0; gi < bgRep.errors.length; gi++) {
    if (bgRep.errors[gi].code === 'INVALID_GRID_COORD') {
      hasGridErr = true;
      break;
    }
  }
  assertEq(hasGridErr, true, 'UI-01 emits INVALID_GRID_COORD error code');

  var safeFrameHtml = C.renderSectionFrameHtml(badGridPanel.sections[0], '');
  assert(safeFrameHtml.indexOf('url(') === -1 && safeFrameHtml.indexOf('onclick=') === -1 && safeFrameHtml.indexOf('evil:') === -1,
    'UI-01 renderSectionFrameHtml coerces non-numeric grid coords safely');

  var peStageStore = SM.createStore();
  peStageStore.selectSynth('ms2000');
  var peEdHost = makeEl('div');
  var peEd = SM.PanelEditor.createEditor();
  peEd.mount(peEdHost, peStageStore, badGridPanel);
  var peStyles = peEdHost.innerHTML.match(/style="[^"]*"/g) || [];
  assert(peStyles.length > 0, 'UI-01 panel-editor rendered grid style attributes');
  var peStylesJoined = peStyles.join(' ');
  assert(peStylesJoined.indexOf('url(') === -1 && peStylesJoined.indexOf('evil') === -1 && peStylesJoined.indexOf('bad') === -1 && peStylesJoined.indexOf('red') === -1,
    'UI-01 panel-editor coerces non-numeric grid coords safely in style attributes');
  assert(!/\sonclick=|\sonmouseover=/.test(peEdHost.innerHTML),
    'UI-01 panel-editor emits no unescaped event handler attributes');
  peEd.unmount();

  /* [UI-02] Secondary HTML/SVG/CSS/attribute injection sinks */
  var xssKnob = C.renderKnobCardHtml({
    index: 0,
    label: 'Cutoff',
    value: 64,
    role: 'filter" onclick="alert(1)',
    accent: 'red;background:url(x)',
    stroke: 'blue" onload="alert(1)'
  });
  assert(xssKnob.indexOf('onclick=') === -1 && xssKnob.indexOf('onload=') === -1 && xssKnob.indexOf('url(x)') === -1 && xssKnob.indexOf('background:') === -1,
    'UI-02 knob.js neutralizes crafted role/accent/stroke');

  var xssFader = C.renderFaderCardHtml({ index: 0, label: 'Lvl', value: 64, role: 'amp" onmouseover="x' }, { value: 64 });
  var xssSel = C.renderSelectorCardHtml({ index: 0, label: 'Wave', value: 0, role: 'osc" onclick="x', options: ['Saw', 'Sqr'] }, { value: 0 });
  var xssTog = C.renderToggleCardHtml({ index: 0, label: 'Sync', value: 0, role: 'mod" onclick="x' }, { value: 0 });
  var xssBtn = C.renderButtonCardHtml({ index: 0, label: 'Trig', value: 0, role: 'util" onclick="x' }, { value: 0 });
  var xssWhl = C.renderWheelCardHtml({ index: 0, label: 'Mod', value: 64, role: 'fx" onclick="x' }, { value: 64 });
  var allBasicXss = xssFader + xssSel + xssTog + xssBtn + xssWhl;
  assert(allBasicXss.indexOf('onclick=') === -1 && allBasicXss.indexOf('onmouseover=') === -1,
    'UI-02 controls-basic.js neutralizes crafted role classes');

  var xssGapFrame = C.renderSectionFrameHtml({ id: 'g', colSpan: 6, grid: { cols: 2, gap: '8px;background:red' } }, '');
  assert(xssGapFrame.indexOf('background:red') === -1, 'UI-02 controls-display sanitizes grid gap CSS');
  var xssBay = C.renderPatchBayHtml({ id: 'pb', jacks: [{ label: 'CV', role: 'mod" onclick="x', dir: 'in' }] }, {});
  assert(xssBay.indexOf('onclick=') === -1, 'UI-02 patch bay allowlists jack role');

  var xssEnv = C.renderEnvSvg({ a: 20, d: 40, s: 80, r: 30 }, { mode: 'adsr" onload="alert(1)' });
  assert(xssEnv.indexOf('onload=') === -1 && xssEnv.indexOf('data-sm-env-mode="adsr"') !== -1,
    'UI-02 curves.js allowlists env mode');

  var pbStoreMock = SM.createStore();
  pbStoreMock.selectSynth('xl7');
  var origGetHwBanks = pbStoreMock.getHwBanks;
  pbStoreMock.getHwBanks = function () {
    return [{ id: 'user_bad', name: 'User', writable: true, slot_start: '0" onclick="x', slot_end: '127<img src=x>' }];
  };
  var xssPbHtml = C.renderPatchBarHtml(pbStoreMock, { saveOpen: true, saveToHw: true, saveHwBankId: 'user_bad', saveHwSlot: 0 });
  pbStoreMock.getHwBanks = origGetHwBanks;
  assert(xssPbHtml.indexOf('onclick=') === -1 && xssPbHtml.indexOf('<img') === -1,
    'UI-02 patch-bar.js coerces slot_start/slot_end integers');

  var xssPartHtml = C.renderPartStripHtml({
    getSynth: function () { return { id: 'xl7', name: 'XL-7', parts: ['1" onclick="x', 2] }; },
    getActivePart: function () { return '1" onmouseover="x'; },
    getActiveLayer: function () { return 0; },
    isMultiTimbral: function () { return true; },
    getPartSummary: function () { return { name: 'Init', dirty: false }; }
  }, { mode: 'tracks' });
  assert(xssPartHtml.indexOf('onclick=') === -1 && xssPartHtml.indexOf('onmouseover=') === -1,
    'UI-02 part-strip.js coerces part numbers to integers');

  /* [UI-03] Trace photo overlay rejects SVG/remote/CSS breakout, uses <img>, clamps numeric opts */
  var trHost = makeEl('div');
  var trEd = SM.PanelEditor.createEditor();
  trEd.mount(trHost, peStageStore, SM.PANELS.ms2000);
  assertEq(trEd.setTracePhoto('data:image/svg+xml;base64,PHN2Zz4='), false, 'UI-03 rejects SVG data URL');
  assertEq(trEd.setTracePhoto('https://evil.example/trace.png'), false, 'UI-03 rejects remote URL');
  assertEq(trEd.setTracePhoto('data:image/png;base64,AAAA")};background:url(x)'), false, 'UI-03 rejects CSS breakout in data URL');
  assertEq(trEd.getTraceState().hasImage, false, 'UI-03 rejected trace leaves hasImage false');
  assertEq(trEd.setTracePhoto('data:image/png;base64,AAAA', { opacity: 5, scale: 9000, offsetX: -9999, offsetY: 9999 }), true, 'UI-03 accepts valid raster PNG data URL');
  var trState = trEd.getTraceState();
  assertEq(trState.opacity, 0.8, 'UI-03 clamps opacity max to 0.8');
  assertEq(trState.scale, 200, 'UI-03 clamps scale max to 200');
  assertEq(trState.offsetX, -2000, 'UI-03 clamps offsetX min to -2000');
  assertEq(trState.offsetY, 2000, 'UI-03 clamps offsetY max to 2000');
  assert(trHost.innerHTML.indexOf('<img alt="" src="data:image/png;base64,AAAA"') !== -1, 'UI-03 renders trace overlay via <img>');
  assert(trHost.innerHTML.indexOf('background-image:url(') === -1, 'UI-03 does not use CSS background-image:url()');
  trEd.unmount();

  /* [UI-04] Prototype pollution & Object.prototype lookup hardening */
  var protoThrewJson = false;
  try { P.parseSimplePanelText('{"__proto__":{"ui04Polluted":true}}'); } catch (e1) { protoThrewJson = true; }
  assertEq(protoThrewJson, true, 'UI-04 parseSimplePanelText rejects __proto__ in JSON');
  var protoThrewCtor = false;
  try { P.parseSimplePanelText('{"constructor":{"prototype":{"ui04Polluted":true}}}'); } catch (e2) { protoThrewCtor = true; }
  assertEq(protoThrewCtor, true, 'UI-04 parseSimplePanelText rejects constructor in JSON');
  var protoThrewYaml = false;
  try { P.parseSimplePanelText('schema: patchscreen.panel/v1\n__proto__:\n  ui04Polluted: true\n'); } catch (e3) { protoThrewYaml = true; }
  assertEq(protoThrewYaml, true, 'UI-04 parseSimplePanelText rejects __proto__ in YAML');
  assertEq(({}).ui04Polluted, undefined, 'UI-04 Object.prototype remains unpolluted');

  assertEq(D.iconSvg('toString'), '', 'UI-04 Dom.iconSvg rejects Object.prototype.toString');
  assertEq(D.iconSvg('constructor'), '', 'UI-04 Dom.iconSvg rejects Object.prototype.constructor');
  assertEq(C._renderControlIconSvg('toString'), '', 'UI-04 controls-basic icon lookup rejects toString');
  assertEq(C._renderControlIconSvg('__proto__'), '', 'UI-04 controls-basic icon lookup rejects __proto__');
  var tgProtoHtml = C.renderTabGroupHtml({ id: 'tg04', colSpan: 6, tabs: [{ id: 'toString', title: 'Safe' }] }, 'toString', {});
  assert(tgProtoHtml.indexOf('function toString') === -1, 'UI-04 renderTabGroupHtml ignores prototype property on bodies');

  /* [UI-05] Broadened panel hygiene & store/import enforcement */
  var hygienePayloads = [
    '<img src=x>',
    'Cut onfocus=alert(1)',
    'Cut srcdoc=x',
    'vbscript:msgbox(1)',
    'data:text/html,hi',
    'data:image/svg+xml,hi',
    'file:///etc/passwd',
    'blob:http://127.0.0.1/abc',
    'expression(alert(1))',
    'url(http://evil)',
    '@import x',
    '//evil.example/a',
    'Bad\u0007Bell',
    'Bidi\u202EOverride'
  ];
  for (var hpi = 0; hpi < hygienePayloads.length; hpi++) {
    var hpPanel = {
      schema: 'patchscreen.panel/v1',
      id: 'test.hygiene.' + hpi,
      profile_id: 'korg.ms2000',
      name: hygienePayloads[hpi],
      chassis: { columns: 12 },
      sections: [{
        id: 's1', title: 'S1', col: 1, row: 1, colSpan: 6, grid: { cols: 2, rows: 1 },
        controls: [{ type: 'knob', col: 1, row: 1, param: 'timbre1.filter.cutoff', label: 'Cut' }]
      }]
    };
    var hpRep = P.validatePanel(hpPanel, null);
    assertEq(hpRep.valid, false, 'UI-05 hygiene rejects payload #' + hpi);
  }
  var badSaveStore = SM.createStore();
  badSaveStore.selectSynth('ms2000');
  var badSaveRes = badSaveStore.saveUserPanel('ms2000', {
    schema: 'patchscreen.panel/v1', id: 'bad.xss', profile_id: 'korg.ms2000', name: '<img src=x>',
    chassis: { columns: 12 }, sections: []
  });
  assertEq(badSaveRes.ok, false, 'UI-05 store.saveUserPanel rejects invalid/XSS panel');

  var badImpEd = SM.PanelEditor.createEditor();
  badImpEd.mount(makeEl('div'), badSaveStore, SM.PANELS.ms2000);
  var badYamlImp = badImpEd.importYaml('schema: patchscreen.panel/v1\nid: bad.y\nprofile_id: korg.ms2000\nname: "<img src=x>"\nchassis:\n  columns: 12\nsections:\n  - id: s1\n    col: 1\n    row: 1\n    colSpan: 6\n    grid:\n      cols: 2\n      rows: 1\n    controls:\n      - type: knob\n        col: 1\n        row: 1\n        param: timbre1.filter.cutoff\n        label: Cut\n');
  assertEq(badYamlImp.ok, false, 'UI-05 editor.importYaml rejects panel failing validatePanel');
  badImpEd.unmount();

  var backupWithBadView = JSON.stringify({
    schema: 'patchscreen.backup/v1',
    views: [{
      inst_id: 'ms2000',
      panel: {
        schema: 'patchscreen.panel/v1', id: 'evil.view', profile_id: 'korg.ms2000', name: 'url(http://evil)',
        chassis: { columns: 12 }, sections: []
      }
    }]
  });
  badSaveStore.importBackup(backupWithBadView);
  var listedAfterBad = badSaveStore.listPanels('ms2000');
  var foundEvilView = false;
  for (var lvi = 0; lvi < listedAfterBad.length; lvi++) {
    if (listedAfterBad[lvi].id === 'evil.view') foundEvilView = true;
  }
  assertEq(foundEvilView, false, 'UI-05 importBackup drops invalid/XSS views');

  /* [UI-06] YAML serializer quotes dangerous keys and values */
  var ySpecial = P.serializePanelToYaml({
    schema: 'patchscreen.panel/v1',
    id: 'yaml.quote.test',
    profile_id: 'korg.ms2000',
    name: 'true',
    notes: 'line1\ninjected: yes',
    'bad:key\n#x': 'on',
    chassis: { columns: 12 },
    sections: [{
      id: 's1', title: 'null', col: 1, row: 1, colSpan: 6, grid: { cols: 1, rows: 1 },
      controls: [{ type: 'knob', col: 1, row: 1, param: 'timbre1.filter.cutoff', label: '123' }]
    }]
  });
  assert(ySpecial.indexOf('name: "true"') !== -1, 'UI-06 YAML quotes boolean-like scalar');
  assert(ySpecial.indexOf('title: "null"') !== -1, 'UI-06 YAML quotes null scalar');
  assert(ySpecial.indexOf('label: "123"') !== -1, 'UI-06 YAML quotes numeric-like string');
  assert(ySpecial.indexOf('notes: "line1\\ninjected: yes"') !== -1, 'UI-06 YAML escapes newlines in values');
  assert(ySpecial.indexOf('"bad:key\\n#x": "on"') !== -1, 'UI-06 YAML quotes dangerous keys and YAML 1.1 bools');

  /* [UI-07] Fragment token fallback clearing, clearPairingToken disconnect, and draft wipe */
  var savedHist = window.history;
  var savedLoc07 = window.location;
  try {
    window.history = { replaceState: function () { throw new Error('SecurityError'); } };
    window.location = { protocol: 'http:', host: '127.0.0.1:48100', pathname: '/shell/', search: '', hash: '#token=fallback-tok-1' };
    var extractedTok = SM.Transport.extractFragmentToken();
    assertEq(extractedTok, 'fallback-tok-1', 'UI-07 extracts fragment token even when replaceState throws');
    assertEq(window.location.hash, '', 'UI-07 clears window.location.hash via fallback when replaceState throws');

    window.location = { protocol: 'http:', host: '127.0.0.1:48100', pathname: '/shell/', search: '', hash: '#token=%E0%A4%A' };
    var badPctTok = SM.Transport.extractFragmentToken();
    assertEq(badPctTok, 'fallback-tok-1', 'UI-07 malformed percent token does not overwrite existing token');
    assertEq(window.location.hash, '', 'UI-07 malformed percent token still clears location.hash');
  } finally {
    window.history = savedHist;
    window.location = savedLoc07;
  }

  /* clearPairingToken disconnects active WS and wipes pairingInfo */
  wsInstances = [];
  var tokStore = SM.createStore();
  tokStore.connectHub('ws://127.0.0.1:48100/v1/ws', 'tok-active-1');
  assertEq(wsInstances.length, 1, 'UI-07 connectHub opened mock WS');
  wsInstances[0]._open();
  wsInstances[0]._recvJson({
    v: '0.1', type: 'welcome', hub_id: 'h-tok', client_id: 'c-tok',
    ui_bundle_hash: 'sha256:t', soft_thru: 'auto', instruments: []
  });
  assertEq(tokStore.hasToken(), true, 'UI-07 token active before clearPairingToken');
  assertEq(tokStore.getDiagnostics().wsStatus, 'connected', 'UI-07 connected before clearPairingToken');
  tokStore.clearPairingToken();
  assertEq(tokStore.hasToken(), false, 'UI-07 clearPairingToken clears token');
  assertEq(tokStore.getPairingInfo(), null, 'UI-07 clearPairingToken wipes pairingInfo');
  assertEq(tokStore.getDiagnostics().wsStatus, 'offline', 'UI-07 clearPairingToken disconnects active Hub WS');

  /* utility-tabs Save Code clears hubTokenDraft and input.value */
  var uState07 = { hubTokenDraft: 'secret-draft' };
  var tokInput07 = makeEl('input');
  tokInput07.value = 'secret-draft';
  var saveTokBtn07 = makeEl('button');
  var uRoot07 = makeEl('div');
  uRoot07.querySelector = function (sel) {
    if (sel === '[data-sm-diag-hub-token]') return tokInput07;
    if (sel === '[data-sm-diag-save-token]') return saveTokBtn07;
    return null;
  };
  C.bindUtility(uRoot07, tokStore, uState07, function () {});
  assert(typeof saveTokBtn07.listeners.click === 'function', 'UI-07 save token click handler bound');
  saveTokBtn07.listeners.click();
  assertEq(uState07.hubTokenDraft, '', 'UI-07 Save Code clears state.hubTokenDraft');
  assertEq(tokInput07.value, '', 'UI-07 Save Code clears input.value');
  tokStore.clearPairingToken();

  /* [UI-08] importBackup cannot flip experimental_hw_write from false to true */
  var hwStore = SM.createStore();
  hwStore.selectSynth('xl7');
  assertEq(hwStore.getSynthSettings().experimental_hw_write, false, 'UI-08 starts with experimental_hw_write=false');
  var hwEscBackup = JSON.stringify({
    schema: 'patchscreen.backup/v1',
    settings: [
      { inst_id: 'xl7', sysex_device_id: 7, experimental_hw_write: true, tier2b_enabled: true }
    ]
  });
  var hwImpRes = hwStore.importBackup(hwEscBackup);
  assertEq(hwImpRes.ok, true, 'UI-08 importBackup completes for safe settings');
  assertEq(hwStore.getSynthSettings().sysex_device_id, 7, 'UI-08 safe setting sysex_device_id imported');
  assertEq(hwStore.getSynthSettings().experimental_hw_write, false, 'UI-08 importBackup refuses to enable experimental_hw_write');

  /* [UI-09] custom_grid.updateLive passes 3 args (card, idx, val) to updateKnobCardLive */
  var cg09Store = SM.createStore();
  cg09Store.selectSynth('xl7');
  cg09Store.setParam(null, 0, 77);
  var fakeCard09 = makeEl('div');
  fakeCard09.setAttribute('data-sm-knob-card', '0');
  var cgHost09 = makeEl('div');
  cgHost09.querySelectorAll = function (sel) {
    if (sel === '[data-sm-knob-card]') return [fakeCard09];
    return [];
  };
  var cgStage09 = SM.Stages.get('custom_grid')();
  cgStage09.mount(cgHost09, cg09Store);
  var origUpdateKnobLive = C.updateKnobCardLive;
  var captured09 = [];
  C.updateKnobCardLive = function (card, idx, val) {
    captured09.push({ argc: arguments.length, card: card, idx: idx, val: val });
  };
  try {
    cgStage09.updateLive(cg09Store);
  } finally {
    C.updateKnobCardLive = origUpdateKnobLive;
    cgStage09.unmount();
  }
  assertEq(captured09.length, 1, 'UI-09 custom_grid.updateLive invoked updateKnobCardLive');
  assertEq(captured09[0].argc, 3, 'UI-09 passed 3 arguments');
  assertEq(captured09[0].card, fakeCard09, 'UI-09 arg 1 is card element');
  assertEq(captured09[0].idx, 0, 'UI-09 arg 2 is param index');
  assertEq(captured09[0].val, 77, 'UI-09 arg 3 is live param value');

  /* [UI-10] Async synth-switch race guard on settings, patches, and schema */
  function makeDeferred() {
    var resolveFn = null;
    var resolved = false;
    var resolvedVal = null;
    var waiters = [];
    var p = {
      then: function (onOk) {
        var child = makeDeferred();
        var run = function (v) {
          var next = typeof onOk === 'function' ? onOk(v) : v;
          if (next && typeof next.then === 'function') {
            next.then(function (nv) { child.resolve(nv); });
          } else {
            child.resolve(next);
          }
        };
        if (resolved) {
          run(resolvedVal);
        } else {
          waiters.push(run);
        }
        return child.promise;
      },
      'catch': function () { return p; }
    };
    return {
      promise: p,
      resolve: function (v) {
        if (resolved) return;
        resolved = true;
        resolvedVal = v;
        for (var wi = 0; wi < waiters.length; wi++) waiters[wi](v);
        waiters = [];
      }
    };
  }

  var deferredByPath = {};
  var origFetch10 = window.fetch;
  var origGlobalFetch10 = typeof fetch !== 'undefined' ? fetch : undefined;
  var mockDeferredFetch = function (url) {
    var d = makeDeferred();
    deferredByPath[String(url)] = d;
    return d.promise;
  };
  window.fetch = mockDeferredFetch;
  fetch = mockDeferredFetch;
  wsInstances = [];
  var raceStore = SM.createStore();
  try {
    raceStore.connectHub('ws://127.0.0.1:48100/v1/ws', 'tok-race');
    var rSock = wsInstances[0];
    rSock._open();
    rSock._recvJson({
      v: '0.1',
      type: 'welcome',
      hub_id: 'hub-race',
      client_id: 'c-race',
      ui_bundle_hash: 'sha256:r',
      soft_thru: 'auto',
      instruments: [
        { inst_id: 'xl7', inst_slot: 0, profile_id: 'emu.xl7_command_station', schema_hash: 's1', display_name: 'XL-7', two_way: true, online: true },
        { inst_id: 'p2000', inst_slot: 1, profile_id: 'emu.proteus_2000', schema_hash: 's2', display_name: 'P2000', two_way: true, online: true }
      ]
    });
    var xl7SettingsKey = 'http://127.0.0.1:48100/v1/instruments/xl7/settings';
    var xl7PatchesKey = 'http://127.0.0.1:48100/v1/instruments/xl7/patches';
    var xl7SchemaKey = 'http://127.0.0.1:48100/v1/instruments/xl7/schema';
    assert(Boolean(deferredByPath[xl7SettingsKey]), 'UI-10 captured pending xl7 settings request');
    assert(Boolean(deferredByPath[xl7PatchesKey]), 'UI-10 captured pending xl7 patches request');
    assert(Boolean(deferredByPath[xl7SchemaKey]), 'UI-10 captured pending xl7 schema request');

    /* Switch active synth to p2000 BEFORE xl7 responses arrive */
    raceStore.selectSynth('p2000');
    assertEq(raceStore.getSynth().id, 'p2000', 'UI-10 switched to p2000 before xl7 fetch resolved');
    var p2kDeviceBefore = raceStore.getSynthSettings().sysex_device_id;
    var p2kPatchesBefore = raceStore.getPatchState().patches.length;

    /* Resolve stale xl7 responses while p2000 is active */
    deferredByPath[xl7SettingsKey].resolve({
      ok: true, status: 200,
      json: function () { return makeSyncPromise({ sysex_device_id: 99, soft_thru: 'off' }, false); }
    });
    deferredByPath[xl7PatchesKey].resolve({
      ok: true, status: 200,
      json: function () {
        return makeSyncPromise({
          patches: [{ preset_id: 'stale-xl7-p1', name: 'Stale XL7 Patch', params: {} }]
        }, false);
      }
    });
    deferredByPath[xl7SchemaKey].resolve({
      ok: true, status: 200,
      json: function () {
        return makeSyncPromise({
          profile_id: 'emu.xl7_command_station',
          parameters: [{ id: 'stale.xl7.param', index: 0, label: 'STALE_XL7', min: 0, max: 127, default_val: 0 }]
        }, false);
      }
    });

    assertEq(raceStore.getSynth().id, 'p2000', 'UI-10 active synth remains p2000');
    assertEq(raceStore.getSynthSettings().sysex_device_id, p2kDeviceBefore, 'UI-10 stale xl7 settings did NOT overwrite p2000 settings');
    assertEq(raceStore.getSoftThru(), 'auto', 'UI-10 stale xl7 soft_thru did NOT overwrite active synth softThru');
    assertEq(raceStore.getPatchState().patches.length, p2kPatchesBefore, 'UI-10 stale xl7 patches did NOT leak into p2000');
    assert(raceStore.getEffectiveControls()[0].label !== 'STALE_XL7', 'UI-10 stale xl7 schema did NOT bind onto p2000');

    /* Switching back to xl7 confirms xl7 still received its own settings & patches cleanly */
    raceStore.selectSynth('xl7');
    assertEq(raceStore.getSynthSettings().sysex_device_id, 99, 'UI-10 xl7 received its own settings');
    var foundStaleOnXl7 = false;
    var xl7Patches = raceStore.getPatchState().patches;
    for (var xpi = 0; xpi < xl7Patches.length; xpi++) {
      if (xl7Patches[xpi].id === 'stale-xl7-p1') foundStaleOnXl7 = true;
    }
    assertEq(foundStaleOnXl7, true, 'UI-10 xl7 received its own patches');
    raceStore.disconnectHub();
  } finally {
    if (origFetch10 === undefined) {
      delete window.fetch;
    } else {
      window.fetch = origFetch10;
    }
    fetch = origGlobalFetch10;
  }

  /* [UI-11] Momentary button listener cleanup + live part + transport disconnect gesture clear */
  var origWinAdd = window.addEventListener;
  var origWinRem = window.removeEventListener;
  var winAdded = [];
  var winRemoved = [];
  window.addEventListener = function (ev, fn) { winAdded.push({ ev: ev, fn: fn }); };
  window.removeEventListener = function (ev, fn) { winRemoved.push({ ev: ev, fn: fn }); };
  try {
    var gestureLog11 = [];
    var mockStore11 = {
      activePart: 1,
      getParamValue: function () { return 0; },
      setParam: function () {},
      beginGesture: function (p, idx) { gestureLog11.push(['begin', p, idx]); },
      endGesture: function (p, idx, v) { gestureLog11.push(['end', p, idx, v]); }
    };
    var keyEl11 = makeEl('button');
    var cardEl11 = makeEl('div');
    cardEl11.setAttribute('data-sm-hw-control', '1');
    cardEl11.setAttribute('data-sm-control-type', 'button');
    cardEl11.setAttribute('data-sm-style', 'momentary');
    cardEl11.setAttribute('data-sm-param-index', '3');
    cardEl11.setAttribute('data-sm-min', '0');
    cardEl11.setAttribute('data-sm-max', '127');
    cardEl11.setAttribute('data-sm-active-value', '127');
    cardEl11.setAttribute('data-sm-inactive-value', '0');
    cardEl11.querySelector = function (sel) {
      if (sel === '[data-sm-button-hit="3"]') return keyEl11;
      return null;
    };
    var root11 = makeEl('div');
    root11.querySelectorAll = function (sel) {
      if (sel === '[data-sm-hw-control="1"]') return [cardEl11];
      return [];
    };
    var cleanup11 = C.bindBasicControls(root11, mockStore11, {});
    keyEl11.listeners.mousedown({ button: 0 });
    assertEq(winAdded.length, 1, 'UI-11 momentary mousedown registers 1 window mouseup listener');
    winAdded[0].fn();
    var removedSameFn = false;
    for (var ri = 0; ri < winRemoved.length; ri++) {
      if (winRemoved[ri].ev === 'mouseup' && winRemoved[ri].fn === winAdded[0].fn) {
        removedSameFn = true;
      }
    }
    assertEq(removedSameFn, true, 'UI-11 momentary release detaches window mouseup listener');
    mockStore11.activePart = 5;
    keyEl11.listeners.mousedown({ button: 0 });
    winAdded[winAdded.length - 1].fn();
    assertEq(gestureLog11[0][1], 1, 'UI-11 first press used part 1');
    assertEq(gestureLog11[2][1], 5, 'UI-11 second press read updated live part 5');
    assertEq(gestureLog11[3][1], 5, 'UI-11 second release ended gesture on updated part 5');
    cleanup11();
  } finally {
    window.addEventListener = origWinAdd;
    window.removeEventListener = origWinRem;
  }

  var tr11 = SM.Transport.createTransport({});
  tr11.connect({ mode: 'hub', hubUrl: 'http://127.0.0.1:48100', token: 'tok-11' });
  tr11.sendGestureBegin(0, 4);
  assertEq(tr11.hasActiveDrag(), true, 'UI-11 active gesture tracked before disconnect');
  tr11.disconnect();
  assertEq(tr11.hasActiveDrag(), false, 'UI-11 transport.disconnect clears activeGestures');

  /* [UI-12] renderSevenSegHtml NaN guard, dead renderSynthsTabHtml removal, app.js guards */
  var segNanHtml = C.renderSevenSegHtml(42, { digits: 'bogus' });
  assert(segNanHtml.indexOf('NaN') === -1 && segNanHtml.indexOf('<svg') !== -1,
    'UI-12 renderSevenSegHtml guards NaN digits cleanly');
  var utilSrc12 = readFile('ui/components/utility-tabs.js');
  assert(utilSrc12.indexOf('function renderSynthsTabHtml') === -1,
    'UI-12 dead renderSynthsTabHtml removed from utility-tabs.js');
  var appSrc12 = readFile('ui/shell/app.js');
  assert(appSrc12.indexOf('store.hasHardwarePanel(curSynth.id)') !== -1,
    'UI-12 app.js checks store.hasHardwarePanel for hardware layout tab');
  assert(appSrc12.indexOf('[data-sm-panel-editor="1"]') !== -1,
    'UI-12 app.js defers Cmd/Ctrl+Z when panel editor is mounted');

  /* [UI-16] /showcase/ sandbox refuses live preview on HYGIENE_VIOLATION / INVALID_GRID_COORD */
  var wbSrc16 = readFile('ui/showcase/showcase.js');
  assert(
    wbSrc16.indexOf("bCode === 'HYGIENE_VIOLATION' || bCode === 'INVALID_GRID_COORD'") !== -1 &&
      wbSrc16.indexOf('Preview blocked until security/grid validation errors above are resolved.') !== -1,
    'UI-16 showcase.js blocks sandbox preview on hygiene/grid errors'
  );
})();

Date.now = origDateNow;
print('PASS: ' + passed + ' assertions passed, ' + failed + ' failed.');
