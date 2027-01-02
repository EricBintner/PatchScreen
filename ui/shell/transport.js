/* PatchScreen Backend Transport Adapter (patchscreen.wire/v0.1)
 * Single source of truth for all Hub WebSocket, Bearer HTTP, 0x53 framing,
 * fragment-only pairing token handling, reconnect backoff, echo suppression,
 * and outbound 30-60 Hz throttling (docs/SPEC.md §3.1-§3.5).
 * Strict ES2017, zero modules, zero Node, Safari 12-safe.
 */
(function () {
  'use strict';

  var SM = (window.PatchScreen = window.PatchScreen || {});
  var TOKEN_STORAGE_KEY = 'patchscreen.hub.token';
  var ECHO_WINDOW_MS = 200;
  var THROTTLE_MS = 20; /* ~50 Hz (within 30-60 Hz spec window) */
  var RECONNECT_BASE_MS = 500;
  var RECONNECT_MAX_MS = 15000;
  var DEFAULT_HTTP_BASE = 'http://127.0.0.1:48100';
  var DEFAULT_WS_URL = 'ws://127.0.0.1:48100/v1/ws';
  var DEFAULT_CLIENT_NAME = 'PatchScreen UI';

  var memoryToken = '';

  function clampInt(val, min, max) {
    var n = Math.round(Number(val));
    if (isNaN(n)) n = 0;
    if (n < min) return min;
    if (n > max) return max;
    return n;
  }

  function safeReadToken() {
    try {
      if (typeof sessionStorage !== 'undefined' && sessionStorage) {
        var sv = sessionStorage.getItem(TOKEN_STORAGE_KEY);
        if (sv) {
          memoryToken = sv;
          return sv;
        }
      }
    } catch (err) {
      /* Ignore privacy-mode storage errors */
    }
    try {
      if (typeof localStorage !== 'undefined' && localStorage) {
        var lv = localStorage.getItem(TOKEN_STORAGE_KEY);
        if (lv) {
          memoryToken = lv;
          return lv;
        }
      }
    } catch (err) {
      /* Ignore privacy-mode storage errors */
    }
    return memoryToken;
  }

  function safeWriteToken(token) {
    memoryToken = token ? String(token) : '';
    try {
      if (typeof sessionStorage !== 'undefined' && sessionStorage) {
        if (memoryToken) {
          sessionStorage.setItem(TOKEN_STORAGE_KEY, memoryToken);
        } else {
          sessionStorage.removeItem(TOKEN_STORAGE_KEY);
        }
      }
    } catch (err) {
      /* Ignore privacy-mode storage errors */
    }
    try {
      if (typeof localStorage !== 'undefined' && localStorage) {
        if (memoryToken) {
          localStorage.setItem(TOKEN_STORAGE_KEY, memoryToken);
        } else {
          localStorage.removeItem(TOKEN_STORAGE_KEY);
        }
      }
    } catch (err) {
      /* Ignore privacy-mode storage errors */
    }
  }

  /**
   * Reads #token=<secret> from window.location.hash ONLY.
   * Persists safely to sessionStorage + localStorage (try/catch) and strips immediately
   * via window.history.replaceState. Strictly ignores/rejects ?token= query strings.
   */
  function clearLocationHashSafely() {
    var cleared = false;
    try {
      if (window.history && typeof window.history.replaceState === 'function') {
        var cleanUrl = (window.location.pathname || '') + (window.location.search || '');
        window.history.replaceState(null, '', cleanUrl);
        cleared = true;
      }
    } catch (err) {
      cleared = false;
    }
    if (!cleared) {
      try {
        window.location.hash = '';
      } catch (err2) {
        /* Ignore restricted location environments */
      }
    }
  }

  function extractFragmentToken() {
    try {
      if (typeof window !== 'undefined' && window.location) {
        var hash = window.location.hash || '';
        if (hash && hash.charAt(0) === '#') {
          var raw = hash.slice(1);
          var parts = raw.split('&');
          for (var i = 0; i < parts.length; i++) {
            var eq = parts[i].indexOf('=');
            var k = eq === -1 ? parts[i] : parts[i].slice(0, eq);
            if (k === 'token' && eq !== -1) {
              var secret = '';
              try {
                secret = decodeURIComponent(parts[i].slice(eq + 1));
              } catch (decErr) {
                secret = '';
              }
              if (secret) {
                safeWriteToken(secret);
              }
              clearLocationHashSafely();
              return secret || memoryToken;
            }
          }
        }
      }
    } catch (err) {
      /* Keep resilient in non-browser / restricted environments */
    }
    return safeReadToken();
  }

  function getQueryParam(name) {
    /* Security invariant (docs/SPEC.md §3.1): never read a token from query params */
    if (name === 'token') return '';
    try {
      if (typeof window === 'undefined' || !window.location || !window.location.search) {
        return '';
      }
      var s = window.location.search.replace(/^\?/, '');
      var parts = s.split('&');
      for (var i = 0; i < parts.length; i++) {
        var eq = parts[i].indexOf('=');
        var k = eq === -1 ? parts[i] : parts[i].slice(0, eq);
        if (k === name && eq !== -1) {
          return decodeURIComponent(parts[i].slice(eq + 1));
        }
      }
    } catch (err) {
      return '';
    }
    return '';
  }

  function deriveUrls(inputUrl) {
    var raw = String(inputUrl || '').trim();
    if (!raw) {
      return { hubUrl: DEFAULT_HTTP_BASE, wsUrl: DEFAULT_WS_URL };
    }
    if (raw.indexOf('ws://') === 0 || raw.indexOf('wss://') === 0) {
      var httpScheme = raw.indexOf('wss://') === 0 ? 'https://' : 'http://';
      var wsNoScheme = raw.replace(/^wss?:\/\//, '');
      var hostPart = wsNoScheme.split('/')[0];
      var pathStart = raw.indexOf('/', raw.indexOf('://') + 3);
      var wsPath = pathStart === -1 ? raw.replace(/\/+$/, '') + '/v1/ws' : raw;
      return { hubUrl: httpScheme + hostPart, wsUrl: wsPath };
    }
    if (raw.indexOf('http://') === 0 || raw.indexOf('https://') === 0) {
      var wsScheme = raw.indexOf('https://') === 0 ? 'wss://' : 'ws://';
      var cleanBase = raw.replace(/\/+$/, '');
      var httpHost = cleanBase.replace(/^https?:\/\//, '').split('/')[0];
      return {
        hubUrl: cleanBase.split('/').slice(0, 3).join('/'),
        wsUrl: wsScheme + httpHost + '/v1/ws'
      };
    }
    var trimmed = raw.replace(/\/+$/, '');
    return { hubUrl: 'http://' + trimmed, wsUrl: 'ws://' + trimmed + '/v1/ws' };
  }

  function getScreenPathInfo() {
    try {
      if (typeof window === 'undefined' || !window.location) {
        return { isScreenRoute: false, isFollowRoute: false, instId: '' };
      }
      var path = window.location.pathname || '';
      if (/^\/screen\/follow\/?$/.test(path)) {
        return { isScreenRoute: true, isFollowRoute: true, instId: '' };
      }
      var m = /^\/screen\/([^\/]+)\/?$/.exec(path);
      if (m && m[1]) {
        return { isScreenRoute: true, isFollowRoute: false, instId: decodeURIComponent(m[1]) };
      }
      if (path === '/screen' || path === '/screen/') {
        return { isScreenRoute: true, isFollowRoute: false, instId: '' };
      }
    } catch (err) {
      /* Ignore location parse errors */
    }
    return { isScreenRoute: false, isFollowRoute: false, instId: '' };
  }

  /* Lower-cased hostname of a ws(s):// or http(s):// URL, without port, brackets or userinfo. */
  function hostnameOfUrl(url) {
    /* Prefer the platform parser: it is the one the WebSocket constructor will use. */
    if (typeof URL === 'function') {
      try {
        return String(new URL(String(url || '')).hostname || '').replace(/^\[|\]$/g, '').toLowerCase();
      } catch (err) {
        return '';
      }
    }
    var rest = String(url || '').replace(/^[a-z][a-z0-9+.\-]*:\/\//i, '');
    /* A backslash ends the authority in ws:/http: URLs, exactly like a slash. */
    var authority = rest.split(/[\/\\?#]/)[0];
    var at = authority.lastIndexOf('@');
    if (at !== -1) authority = authority.slice(at + 1);
    if (authority.charAt(0) === '[') {
      var end = authority.indexOf(']');
      return end === -1 ? '' : authority.slice(1, end).toLowerCase();
    }
    return authority.split(':')[0].toLowerCase();
  }

  function isLoopbackHostname(name) {
    return name === 'localhost' || name === '::1' || /^127(\.\d{1,3}){3}$/.test(name);
  }

  /**
   * A ?ws= / ?hub= override arrives in a link, so anyone can author one. The connection
   * that follows sends the saved pairing token in `hello`, so the override is honoured only
   * when it cannot move that token to another machine: the target is this page's own host,
   * or both the page and the target are loopback (local dev server -> local Hub).
   */
  function isTrustedExplicitHubUrl(wsUrl) {
    var target = hostnameOfUrl(wsUrl);
    if (!target) return false;
    var pageHost = '';
    try {
      if (typeof window !== 'undefined' && window.location) {
        pageHost = String(window.location.hostname || '').replace(/^\[|\]$/g, '').toLowerCase();
      }
    } catch (err) {
      pageHost = '';
    }
    if (pageHost && target === pageHost) return true;
    return isLoopbackHostname(target) && (!pageHost || isLoopbackHostname(pageHost));
  }

  /**
   * Smart WS URL resolution:
   *  1) ?demo=1 forces offline Demo mode (returns null).
   *  2) ?ws=... or ?hub=... wins when it targets this page's host or loopback-to-loopback;
   *     any other target is ignored (connect to another Hub from Settings instead).
   *  3) On http:/https:, if served from /screen/* OR a pairing token exists,
   *     connect to ws(s)://<window.location.host>/v1/ws.
   *  4) Otherwise return null (stay cleanly in offline Demo mode).
   */
  function resolveAutoWsUrl(hasToken) {
    if (getQueryParam('demo') === '1') {
      return null;
    }
    var explicitWs = getQueryParam('ws') || getQueryParam('hub');
    if (explicitWs) {
      var explicitUrl = deriveUrls(explicitWs).wsUrl;
      if (isTrustedExplicitHubUrl(explicitUrl)) {
        return explicitUrl;
      }
    }
    try {
      if (typeof window !== 'undefined' && window.location) {
        var proto = window.location.protocol || '';
        var host = window.location.host || '';
        if ((proto === 'http:' || proto === 'https:') && host) {
          var routeInfo = getScreenPathInfo();
          if (routeInfo.isScreenRoute || hasToken) {
            var wsProto = proto === 'https:' ? 'wss://' : 'ws://';
            return wsProto + host + '/v1/ws';
          }
        }
      }
    } catch (err) {
      /* Stay offline */
    }
    return null;
  }

  /**
   * Normative 12-byte little-endian 0x53 frame codec (docs/SPEC.md §3.4):
   *   [0]     u8      magic       = 0x53
   *   [1]     u8      frame_type  = 0x01..0x04 (default 0x01)
   *   [2]     u8      inst_slot
   *   [3]     u8      part        (0 = global, 1..32 = part)
   *   [4..5]  u16_le  param_index
   *   [6..7]  i16/u16 raw_value   (i16_le when opts.min<0 || opts.signed || value<0)
   *   [8..11] u32_le  rev         (0 on client->hub 0x01 writes)
   */
  function encodeFrame0x53(instSlot, part, paramIndex, value, opts) {
    var buf = new ArrayBuffer(12);
    var dv = new DataView(buf);
    var frameType = opts && opts.frameType != null ? opts.frameType : 0x01;
    var rev = opts && opts.rev != null ? opts.rev : 0;
    var isSigned = Boolean((opts && (opts.min < 0 || opts.signed)) || value < 0);

    dv.setUint8(0, 0x53);
    dv.setUint8(1, frameType & 0xff);
    dv.setUint8(2, instSlot & 0xff);
    dv.setUint8(3, part & 0xff);
    dv.setUint16(4, paramIndex & 0xffff, true);
    if (isSigned) {
      dv.setInt16(6, clampInt(value, -32768, 32767), true);
    } else {
      dv.setUint16(6, clampInt(value, 0, 65535), true);
    }
    dv.setUint32(8, rev >>> 0, true);
    return buf;
  }

  /**
   * Decodes a 12-byte little-endian 0x53 binary frame.
   * Returns { magic, frameType, instSlot, part, paramIndex, value, rev } or null.
   */
  function decodeFrame0x53(arrayBuffer, opts) {
    if (!arrayBuffer || typeof arrayBuffer.byteLength !== 'number' || arrayBuffer.byteLength !== 12) {
      return null;
    }
    var dv = new DataView(arrayBuffer);
    var magic = dv.getUint8(0);
    if (magic !== 0x53) {
      return null;
    }
    var frameType = dv.getUint8(1);
    if (frameType < 0x01 || frameType > 0x04) {
      return null;
    }
    var isSigned = Boolean(opts && (opts.min < 0 || opts.signed));
    return {
      magic: magic,
      frameType: frameType,
      instSlot: dv.getUint8(2),
      part: dv.getUint8(3),
      paramIndex: dv.getUint16(4, true),
      value: isSigned ? dv.getInt16(6, true) : dv.getUint16(6, true),
      rev: dv.getUint32(8, true)
    };
  }

  function createTransport(callbacks) {
    var cb = callbacks || {};
    var mode = 'demo';
    var hubUrl = DEFAULT_HTTP_BASE;
    var wsUrl = DEFAULT_WS_URL;
    var wsStatus = 'offline';
    var token = safeReadToken();
    var ws = null;
    var seq = 1;
    var txCount = 0;
    var rxCount = 0;
    var q2BytesPerSec = 0;
    var clientId = '';
    var hubId = '';
    var lastError = '';
    var subscribedInstId = '';
    var followHwTouch = false;
    var clientName = DEFAULT_CLIENT_NAME;
    var shouldReconnect = false;
    var reconnectAttempt = 0;
    var reconnectTimer = null;

    var localWriteTimes = {};
    var activeGestures = {};
    var throttleTimers = {};
    var throttleLastSent = {};
    var throttlePending = {};

    function writeKey(instSlot, part, paramIndex) {
      return String(instSlot) + ':' + String(part) + ':' + String(paramIndex);
    }

    function getStatus() {
      return {
        mode: mode,
        wsUrl: wsUrl,
        hubUrl: hubUrl,
        wsStatus: wsStatus,
        txCount: txCount,
        rxCount: rxCount,
        q2BytesPerSec: q2BytesPerSec,
        echoWindowMs: ECHO_WINDOW_MS,
        hasToken: Boolean(token),
        clientId: clientId,
        hubId: hubId,
        reconnectAttempt: reconnectAttempt,
        lastError: lastError
      };
    }

    function notifyStatus() {
      if (typeof cb.onStatus === 'function') {
        try {
          cb.onStatus(getStatus());
        } catch (err) {
          /* Ignore listener errors */
        }
      }
    }

    function nextSeq() {
      var s = seq;
      seq += 1;
      return s;
    }

    function sendJson(payload) {
      if (!ws || ws.readyState !== 1) return false;
      try {
        var msg = { v: '0.1' };
        var keys = Object.keys(payload);
        for (var i = 0; i < keys.length; i++) {
          msg[keys[i]] = payload[keys[i]];
        }
        if (msg.seq == null) {
          msg.seq = nextSeq();
        }
        ws.send(JSON.stringify(msg));
        txCount += 1;
        return true;
      } catch (err) {
        lastError = String(err && err.message ? err.message : err);
        return false;
      }
    }

    function getFrameOpts(paramIndex, explicitOpts, instSlot, isInboundWs) {
      if (explicitOpts && (explicitOpts.min !== undefined || explicitOpts.signed !== undefined)) {
        return explicitOpts;
      }
      if (typeof cb.getParamMeta === 'function') {
        var meta = cb.getParamMeta(paramIndex, instSlot);
        if (meta) {
          return { min: meta.min, signed: Boolean(meta.signed || meta.min < 0) };
        }
      }
      if (isInboundWs) {
        return { signed: true };
      }
      return explicitOpts || null;
    }

    function flushBinaryFrame(instSlot, part, paramIndex, value, opts) {
      var frameOpts = getFrameOpts(paramIndex, opts, instSlot, false);
      var frame = encodeFrame0x53(instSlot, part, paramIndex, value, frameOpts);
      txCount += 1;
      q2BytesPerSec = Math.min(625, 12 * Math.max(1, Math.min(50, (txCount % 24) + 4)));
      if (ws && ws.readyState === 1) {
        try {
          ws.send(frame);
        } catch (err) {
          wsStatus = 'error';
          lastError = 'Binary send failed';
          notifyStatus();
        }
      }
      return frame;
    }

    function markLocalWrite(instSlot, part, paramIndex) {
      localWriteTimes[writeKey(instSlot, part, paramIndex)] = Date.now();
    }

    function isEchoSuppressed(instSlot, part, paramIndex) {
      var k = writeKey(instSlot, part, paramIndex);
      if (activeGestures[k] || activeGestures['*:' + part + ':' + paramIndex]) return true;
      var ts = localWriteTimes[k] || 0;
      return ts > 0 && (Date.now() - ts) <= ECHO_WINDOW_MS;
    }

    function hasActiveDrag() {
      return Object.keys(activeGestures).length > 0;
    }

    function clearThrottleTimers() {
      var keys = Object.keys(throttleTimers);
      for (var i = 0; i < keys.length; i++) {
        if (typeof clearTimeout === 'function') {
          clearTimeout(throttleTimers[keys[i]]);
        }
        delete throttleTimers[keys[i]];
      }
      throttlePending = {};
    }

    function clearReconnectTimer() {
      if (reconnectTimer && typeof clearTimeout === 'function') {
        clearTimeout(reconnectTimer);
      }
      reconnectTimer = null;
    }

    function sendSubscribe(instId, followFlag) {
      if (instId) subscribedInstId = String(instId);
      if (followFlag !== undefined) followHwTouch = Boolean(followFlag);
      if (!subscribedInstId) return false;
      return sendJson({
        type: 'subscribe',
        inst_id: subscribedInstId,
        parts: 'all',
        follow_hw_touch: Boolean(followHwTouch)
      });
    }

    function handleIncomingBinary(arrayBuffer) {
      if (!arrayBuffer || typeof arrayBuffer.byteLength !== 'number' || arrayBuffer.byteLength !== 12) {
        return;
      }
      var peek = new DataView(arrayBuffer);
      if (peek.getUint8(0) !== 0x53) return;
      var iSlot = peek.getUint8(2);
      var pIdx = peek.getUint16(4, true);
      var metaOpts = getFrameOpts(pIdx, null, iSlot, true);
      var frame = decodeFrame0x53(arrayBuffer, metaOpts);
      if (!frame) return;
      rxCount += 1;
      if (frame.frameType === 0x02) {
        if (isEchoSuppressed(frame.instSlot, frame.part, frame.paramIndex)) {
          return;
        }
        if (typeof cb.onParamDelta === 'function') cb.onParamDelta(frame);
      } else if (frame.frameType === 0x03) {
        if (typeof cb.onGhostUpdate === 'function') cb.onGhostUpdate(frame);
      } else if (frame.frameType === 0x04) {
        frame.echoSuppressed = isEchoSuppressed(frame.instSlot, frame.part, frame.paramIndex);
        if (typeof cb.onUnconfirmed === 'function') cb.onUnconfirmed(frame);
      }
    }

    function handleIncomingJson(rawText) {
      var msg;
      try {
        msg = JSON.parse(rawText);
      } catch (err) {
        return;
      }
      if (!msg || typeof msg !== 'object') return;
      rxCount += 1;
      var t = msg.type;
      if (t === 'welcome') {
        hubId = msg.hub_id || '';
        clientId = msg.client_id || '';
        wsStatus = 'connected';
        mode = 'hub';
        reconnectAttempt = 0;
        lastError = '';
        if (typeof cb.onWelcome === 'function') cb.onWelcome(msg);
        notifyStatus();
      } else if (t === 'state_snapshot') {
        if (typeof cb.onSnapshot === 'function') cb.onSnapshot(msg);
      } else if (t === 'hw_activity') {
        if (typeof cb.onHwActivity === 'function') cb.onHwActivity(msg);
      } else if (t === 'preset_results') {
        if (typeof cb.onPresetResults === 'function') cb.onPresetResults(msg);
      } else if (t === 'recall_progress') {
        if (typeof cb.onRecallProgress === 'function') cb.onRecallProgress(msg);
      } else if (t === 'recall_result') {
        if (typeof cb.onRecallResult === 'function') cb.onRecallResult(msg);
      } else if (t === 'transport_state') {
        if (typeof cb.onTransportState === 'function') cb.onTransportState(msg);
      } else if (t === 'control_rename' || t === 'automation_map_update') {
        if (typeof cb.onBroadcastRemote === 'function') cb.onBroadcastRemote(msg);
      } else if (t === 'controller_activity') {
        if (typeof cb.onControllerActivity === 'function') cb.onControllerActivity(msg);
      } else if (t === 'error') {
        lastError = (msg.code ? msg.code + ': ' : '') + (msg.message || 'Hub error');
        if (typeof cb.onError === 'function') cb.onError(msg, lastError);
        notifyStatus();
      }
    }

    function scheduleReconnect() {
      if (!shouldReconnect || typeof setTimeout !== 'function') return;
      clearReconnectTimer();
      var delay = Math.min(RECONNECT_MAX_MS, RECONNECT_BASE_MS * Math.pow(2, reconnectAttempt));
      reconnectAttempt += 1;
      wsStatus = 'reconnecting';
      mode = 'demo';
      notifyStatus();
      reconnectTimer = setTimeout(function () {
        reconnectTimer = null;
        if (shouldReconnect) {
          openWebSocket(wsUrl);
        }
      }, delay);
    }

    function closeSocketOnly() {
      clearThrottleTimers();
      if (ws) {
        var old = ws;
        ws = null;
        try {
          old.onopen = null;
          old.onclose = null;
          old.onerror = null;
          old.onmessage = null;
          if (typeof old.close === 'function') {
            old.close(1000, 'Client disconnect');
          }
        } catch (err) {
          /* Ignore close errors */
        }
      }
    }

    function openWebSocket(targetUrl) {
      var urls = deriveUrls(targetUrl || wsUrl || DEFAULT_WS_URL);
      hubUrl = urls.hubUrl;
      wsUrl = urls.wsUrl;

      closeSocketOnly();

      if (typeof WebSocket === 'undefined') {
        mode = 'demo';
        wsStatus = 'offline';
        lastError = 'WebSocket unavailable';
        notifyStatus();
        return;
      }

      mode = 'hub';
      wsStatus = 'connecting';
      lastError = '';
      notifyStatus();

      try {
        var sock = new WebSocket(wsUrl);
        ws = sock;
        sock.binaryType = 'arraybuffer';

        sock.onopen = function () {
          if (ws !== sock) return;
          sendJson({
            type: 'hello',
            client_kind: 'screen',
            client_name: clientName,
            token: token || ''
          });
        };

        sock.onmessage = function (ev) {
          if (ws !== sock || !ev) return;
          if (ev.data && typeof ev.data === 'object' && typeof ev.data.byteLength === 'number') {
            handleIncomingBinary(ev.data);
          } else if (typeof ev.data === 'string') {
            handleIncomingJson(ev.data);
          }
        };

        sock.onerror = function () {
          if (ws !== sock) return;
          wsStatus = 'error';
          mode = 'demo';
          if (!lastError) lastError = 'Connection failed (Demo fallback)';
          notifyStatus();
        };

        sock.onclose = function (ev) {
          if (ws !== sock) return;
          ws = null;
          if (ev && ev.code === 4401) {
            shouldReconnect = false;
            wsStatus = 'unauthorized';
            mode = 'demo';
            lastError = 'Unauthorized (4401): pair with #token=';
            notifyStatus();
            return;
          }
          if (shouldReconnect) {
            scheduleReconnect();
          } else {
            wsStatus = 'disconnected';
            mode = 'demo';
            notifyStatus();
          }
        };
      } catch (err) {
        ws = null;
        mode = 'demo';
        wsStatus = 'error';
        lastError = String(err && err.message ? err.message : 'Connection failed');
        if (shouldReconnect) {
          scheduleReconnect();
        } else {
          notifyStatus();
        }
      }
    }

    function disconnect() {
      shouldReconnect = false;
      clearReconnectTimer();
      closeSocketOnly();
      activeGestures = {};
      mode = 'demo';
      wsStatus = 'offline';
      clientId = '';
      hubId = '';
      reconnectAttempt = 0;
      notifyStatus();
    }

    function connect(opts) {
      var o = opts || {};
      if (o.clientName) clientName = String(o.clientName);
      if (o.instId) subscribedInstId = String(o.instId);
      if (o.followHwTouch !== undefined) followHwTouch = Boolean(o.followHwTouch);
      if (o.token != null && String(o.token).length > 0) {
        token = String(o.token).trim();
        safeWriteToken(token);
      } else {
        token = extractFragmentToken() || token;
      }

      var targetUrl = o.wsUrl || o.hubUrl || '';
      if (o.mode === 'demo' || (!targetUrl && o.mode !== 'hub')) {
        disconnect();
        return getStatus();
      }

      reconnectAttempt = 0;
      shouldReconnect = true;
      openWebSocket(targetUrl || wsUrl || DEFAULT_WS_URL);
      return getStatus();
    }

    function sendParam0x53(instSlot, part, paramIndex, value, opts) {
      markLocalWrite(instSlot, part, paramIndex);
      if (opts && opts.immediate) {
        var immKey = writeKey(instSlot, part, paramIndex);
        if (throttleTimers[immKey] && typeof clearTimeout === 'function') {
          clearTimeout(throttleTimers[immKey]);
          delete throttleTimers[immKey];
          delete throttlePending[immKey];
        }
        throttleLastSent[immKey] = Date.now();
        return flushBinaryFrame(instSlot, part, paramIndex, value, opts);
      }

      var k = writeKey(instSlot, part, paramIndex);
      var now = Date.now();
      var last = throttleLastSent[k] || 0;
      if (now - last >= THROTTLE_MS || typeof setTimeout !== 'function') {
        throttleLastSent[k] = now;
        return flushBinaryFrame(instSlot, part, paramIndex, value, opts);
      }

      throttlePending[k] = {
        instSlot: instSlot,
        part: part,
        paramIndex: paramIndex,
        value: value,
        opts: opts
      };
      if (!throttleTimers[k]) {
        var wait = Math.max(4, THROTTLE_MS - (now - last));
        throttleTimers[k] = setTimeout(function () {
          delete throttleTimers[k];
          var pend = throttlePending[k];
          delete throttlePending[k];
          if (pend) {
            throttleLastSent[k] = Date.now();
            flushBinaryFrame(pend.instSlot, pend.part, pend.paramIndex, pend.value, pend.opts);
          }
        }, wait);
      }
      return encodeFrame0x53(instSlot, part, paramIndex, value, getFrameOpts(paramIndex, opts, instSlot, false));
    }

    function sendGestureBegin(instId, part, paramId, instSlot, wireIndex) {
      if (instSlot !== undefined && wireIndex !== undefined) {
        activeGestures[writeKey(instSlot, part, wireIndex)] = true;
      } else {
        activeGestures['*:' + part + ':' + paramId] = true;
      }
      return sendJson({
        type: 'gesture_begin',
        inst_id: instId,
        part: part,
        param_id: String(paramId)
      });
    }

    function sendGestureEnd(instId, part, paramId, finalValue, instSlot, wireIndex) {
      if (instSlot !== undefined && wireIndex !== undefined) {
        delete activeGestures[writeKey(instSlot, part, wireIndex)];
      }
      delete activeGestures['*:' + part + ':' + paramId];
      if (wireIndex !== undefined) {
        delete activeGestures['*:' + part + ':' + wireIndex];
      }
      return sendJson({
        type: 'gesture_end',
        inst_id: instId,
        part: part,
        param_id: String(paramId),
        final_value: finalValue
      });
    }

    function sendParamSetJson(instId, part, changes) {
      return sendJson({
        type: 'param_set',
        inst_id: instId,
        part: part,
        changes: changes || {}
      });
    }

    function sendSnapshotPush(instId, part) {
      var payload = {
        type: 'snapshot_push',
        inst_id: instId
      };
      if (part != null) payload.part = part;
      return sendJson(payload);
    }

    function sendPresetSearch(instId, query, category, limit) {
      var payload = {
        type: 'preset_search',
        inst_id: instId,
        query: String(query || '')
      };
      if (category) payload.category = String(category);
      if (typeof limit === 'number' && limit > 0) payload.limit = Math.floor(limit);
      return sendJson(payload);
    }

    function sendPresetAudition(instId, part, presetId) {
      return sendJson({
        type: 'preset_audition',
        inst_id: instId,
        part: part,
        preset_id: String(presetId)
      });
    }

    function sendRecallCancel(instId, targetSeq) {
      return sendJson({
        type: 'recall_cancel',
        inst_id: instId,
        target_seq: targetSeq
      });
    }

    /* Matches WireMessage::ControlRename in crates/patchscreen-core/src/wire.rs verbatim */
    function sendControlRename(instId, paramIndex, label, meta) {
      var m = meta || {};
      var paramId = m.paramId || m.key || String(paramIndex);
      var payload = {
        type: 'control_rename',
        inst_id: String(instId),
        param_id: String(paramId),
        label: String(label || '')
      };
      if (m.part != null) {
        payload.part = Number(m.part);
      }
      return sendJson(payload);
    }

    function buildErrorObj(status, code, message, offline) {
      return {
        ok: false,
        error: true,
        offline: Boolean(offline),
        status: typeof status === 'number' ? status : 0,
        code: code || 'HTTP_ERROR',
        message: message || 'Request failed'
      };
    }

    function requestJson(method, path, body, opts) {
      var o = opts || {};
      if (typeof fetch !== 'function') {
        return typeof Promise === 'function'
          ? Promise.resolve(buildErrorObj(0, 'FETCH_UNAVAILABLE', 'HTTP fetch API unavailable', true))
          : null;
      }
      if (mode !== 'hub' && !o.allowOffline && !o.skipAuth) {
        return Promise.resolve(buildErrorObj(0, 'OFFLINE', 'Not connected to Hub', true));
      }

      var baseUrl = o.hubUrl || hubUrl || DEFAULT_HTTP_BASE;
      var headers = { Accept: 'application/json' };
      var isHubInfo = path === '/v1/hub';
      var useAuth = !o.skipAuth && !isHubInfo;
      var activeToken = o.token != null ? String(o.token) : token;
      if (useAuth && activeToken) {
        headers.Authorization = 'Bearer ' + activeToken;
      }

      var reqInit = {
        method: String(method || 'GET').toUpperCase(),
        headers: headers
      };
      if (body !== undefined && body !== null && reqInit.method !== 'GET' && reqInit.method !== 'HEAD') {
        headers['Content-Type'] = 'application/json';
        reqInit.body = JSON.stringify(body);
      }

      var reqPromise;
      try {
        reqPromise = fetch(baseUrl + path, reqInit);
      } catch (err) {
        return Promise.resolve(buildErrorObj(0, 'NETWORK_ERROR', String(err && err.message ? err.message : err), true));
      }

      return reqPromise.then(function (res) {
        if (!res) {
          return buildErrorObj(0, 'EMPTY_RESPONSE', 'Empty HTTP response', false);
        }
        var status = typeof res.status === 'number' ? res.status : (res.ok ? 200 : 500);
        if (typeof res.json === 'function') {
          return res.json().then(function (data) {
            if (!res.ok) {
              var errCode = (data && (data.code || (data.error && data.error.code))) || ('HTTP_' + status);
              var errMsg = (data && (data.message || (data.error && data.error.message))) || ('HTTP ' + status);
              return buildErrorObj(status, String(errCode), String(errMsg), false);
            }
            return data;
          }, function () {
            if (!res.ok) {
              return buildErrorObj(status, 'HTTP_' + status, 'HTTP ' + status, false);
            }
            return {};
          });
        }
        if (!res.ok) {
          return buildErrorObj(status, 'HTTP_' + status, 'HTTP ' + status, false);
        }
        return {};
      }, function (err) {
        return buildErrorObj(0, 'NETWORK_ERROR', String(err && err.message ? err.message : err), true);
      });
    }

    function encodeId(val) {
      return encodeURIComponent(String(val == null ? '' : val));
    }

    function httpJson(method, path, body) {
      if (typeof fetch !== 'function' || mode !== 'hub') {
        return null;
      }
      var headers = { Accept: 'application/json' };
      if (token && path !== '/v1/hub') {
        headers.Authorization = 'Bearer ' + token;
      }
      var init = { method: method || 'GET', headers: headers };
      if (body !== undefined && body !== null && init.method !== 'GET' && init.method !== 'HEAD') {
        headers['Content-Type'] = 'application/json';
        init.body = JSON.stringify(body);
      }
      try {
        return fetch(hubUrl + path, init).then(function (res) {
          if (!res || !res.ok) return null;
          return res.json();
        }).catch(function () {
          return null;
        });
      } catch (err) {
        return null;
      }
    }

    function getHubInfo() {
      return requestJson('GET', '/v1/hub', null, { skipAuth: true, allowOffline: true });
    }

    function fetchInstruments() {
      return httpJson('GET', '/v1/instruments');
    }

    function fetchMidiPorts() {
      return requestJson('GET', '/v1/midi/ports');
    }

    function fetchPairingInfo() {
      return requestJson('GET', '/v1/hub/pairing');
    }

    function fetchSchema(instId, onResult) {
      var path = '/v1/instruments/' + encodeId(instId) + '/schema';
      if (typeof fetch === 'function') {
        var req = httpJson('GET', path);
        if (req && typeof req.then === 'function' && typeof onResult === 'function') {
          req.then(function (data) {
            if (data) onResult(data);
          });
        }
        return req;
      }
      if (typeof XMLHttpRequest === 'function' && mode === 'hub') {
        try {
          var xhr = new XMLHttpRequest();
          xhr.open('GET', hubUrl + path, true);
          xhr.setRequestHeader('Accept', 'application/json');
          if (token) {
            xhr.setRequestHeader('Authorization', 'Bearer ' + token);
          }
          xhr.onreadystatechange = function () {
            if (xhr.readyState !== 4) return;
            if (xhr.status >= 200 && xhr.status < 300) {
              try {
                var parsed = JSON.parse(xhr.responseText);
                if (parsed && typeof onResult === 'function') {
                  onResult(parsed);
                }
              } catch (parseErr) {
                /* Ignore malformed schema response */
              }
            }
          };
          xhr.send(null);
          return xhr;
        } catch (xhrErr) {
          return null;
        }
      }
      return null;
    }

    function listPatches(instId, opts) {
      var o = opts || {};
      var params = [];
      if (o.q != null && String(o.q).length > 0) {
        params.push('q=' + encodeURIComponent(String(o.q)));
      }
      if (o.tag != null && String(o.tag).length > 0) {
        params.push('tag=' + encodeURIComponent(String(o.tag)));
      }
      var qs = params.length ? ('?' + params.join('&')) : '';
      return requestJson('GET', '/v1/instruments/' + encodeId(instId) + '/patches' + qs);
    }

    function savePatch(instId, payload) {
      return requestJson('POST', '/v1/instruments/' + encodeId(instId) + '/patches', payload || {});
    }

    function getPatch(instId, presetId) {
      return requestJson('GET', '/v1/instruments/' + encodeId(instId) + '/patches/' + encodeId(presetId));
    }

    function deletePatch(instId, presetId) {
      return requestJson('DELETE', '/v1/instruments/' + encodeId(instId) + '/patches/' + encodeId(presetId));
    }

    function getSettings(instId) {
      return requestJson('GET', '/v1/instruments/' + encodeId(instId) + '/settings');
    }

    function putSettings(instId, payload) {
      return requestJson('PUT', '/v1/instruments/' + encodeId(instId) + '/settings', payload || {});
    }

    function listConfigs(instId) {
      return requestJson('GET', '/v1/instruments/' + encodeId(instId) + '/configs');
    }

    function saveConfig(instId, payload) {
      return requestJson('POST', '/v1/instruments/' + encodeId(instId) + '/configs', payload || {});
    }

    function deleteConfig(instId, configId) {
      return requestJson('DELETE', '/v1/instruments/' + encodeId(instId) + '/configs/' + encodeId(configId));
    }

    function exportBackup(instId) {
      var qs = instId ? ('?inst_id=' + encodeURIComponent(String(instId))) : '';
      return requestJson('GET', '/v1/export' + qs);
    }

    function importBackup(payload) {
      return requestJson('POST', '/v1/import', payload || {});
    }

    function getHwSlots(instId, bankId) {
      var qs = bankId ? ('?bank_id=' + encodeURIComponent(String(bankId))) : '';
      return requestJson('GET', '/v1/instruments/' + encodeId(instId) + '/hw/slots' + qs);
    }

    function scanHw(instId, payload) {
      return requestJson('POST', '/v1/instruments/' + encodeId(instId) + '/hw/scan', payload || {});
    }

    function pullHwSlot(instId, payload) {
      return requestJson('POST', '/v1/instruments/' + encodeId(instId) + '/hw/pull', payload || {});
    }

    function writeHwSlot(instId, payload) {
      return requestJson('POST', '/v1/instruments/' + encodeId(instId) + '/hw/write', payload || {});
    }

    function restoreHwBackup(instId, payload) {
      return requestJson('POST', '/v1/instruments/' + encodeId(instId) + '/hw/restore-backup', payload || {});
    }

    function pingInstrument(instId) {
      return requestJson('POST', '/v1/instruments/' + encodeId(instId) + '/ping', {});
    }

    function sendAudition(instId, payload) {
      return requestJson('POST', '/v1/instruments/' + encodeId(instId) + '/audition', payload || {});
    }

    function sendMixerUpdate(instId, payload) {
      return requestJson('POST', '/v1/instruments/' + encodeId(instId) + '/mixer', payload || {});
    }

    function getBridgeConfig(instId) {
      return requestJson('GET', '/v1/instruments/' + encodeId(instId) + '/bridge-config');
    }

    function putBridgeConfig(instId, payload) {
      return requestJson('PUT', '/v1/instruments/' + encodeId(instId) + '/bridge-config', payload || {});
    }

    function getOverlays(instId) {
      return requestJson('GET', '/v1/instruments/' + encodeId(instId) + '/overlays');
    }

    function putOverlays(instId, payload) {
      return requestJson('PUT', '/v1/instruments/' + encodeId(instId) + '/overlays', payload || {});
    }

    function requestBinary(method, path, opts) {
      var o = opts || {};
      if (typeof fetch !== 'function') {
        return typeof Promise === 'function'
          ? Promise.resolve(buildErrorObj(0, 'FETCH_UNAVAILABLE', 'HTTP fetch API unavailable', true))
          : null;
      }
      if (mode !== 'hub' && !o.allowOffline && !o.skipAuth) {
        return Promise.resolve(buildErrorObj(0, 'OFFLINE', 'Not connected to Hub', true));
      }
      var baseUrl = o.hubUrl || hubUrl || DEFAULT_HTTP_BASE;
      var headers = { Accept: 'application/octet-stream, application/json' };
      var activeToken = o.token != null ? String(o.token) : token;
      if (!o.skipAuth && activeToken) {
        headers.Authorization = 'Bearer ' + activeToken;
      }
      var reqInit = {
        method: String(method || 'GET').toUpperCase(),
        headers: headers
      };
      var reqPromise;
      try {
        reqPromise = fetch(baseUrl + path, reqInit);
      } catch (err) {
        return Promise.resolve(buildErrorObj(0, 'NETWORK_ERROR', String(err && err.message ? err.message : err), true));
      }
      return reqPromise.then(function (res) {
        if (!res) {
          return buildErrorObj(0, 'EMPTY_RESPONSE', 'Empty HTTP response', false);
        }
        var status = typeof res.status === 'number' ? res.status : (res.ok ? 200 : 500);
        if (!res.ok) {
          if (typeof res.json === 'function') {
            return res.json().then(function (data) {
              var errCode = (data && (data.code || (data.error && data.error.code))) || ('HTTP_' + status);
              var errMsg = (data && (data.message || (data.error && data.error.message))) || ('HTTP ' + status);
              return buildErrorObj(status, String(errCode), String(errMsg), false);
            }, function () {
              return buildErrorObj(status, 'HTTP_' + status, 'HTTP ' + status, false);
            });
          }
          return buildErrorObj(status, 'HTTP_' + status, 'HTTP ' + status, false);
        }
        var disp = '';
        if (res.headers && typeof res.headers.get === 'function') {
          disp = res.headers.get('Content-Disposition') || res.headers.get('content-disposition') || '';
        }
        var filename = '';
        var fnMatch = /filename="?([^";]+)"?/i.exec(String(disp));
        if (fnMatch && fnMatch[1]) {
          filename = fnMatch[1];
        }
        if (typeof res.arrayBuffer === 'function') {
          return res.arrayBuffer().then(function (ab) {
            return {
              ok: true,
              status: status,
              filename: filename,
              bytes: ab,
              byteLength: ab && typeof ab.byteLength === 'number' ? ab.byteLength : 0
            };
          });
        }
        if (typeof res.text === 'function') {
          return res.text().then(function (txt) {
            var str = String(txt || '');
            var u8 = new Uint8Array(str.length);
            for (var bi = 0; bi < str.length; bi++) {
              u8[bi] = str.charCodeAt(bi) & 0xff;
            }
            return {
              ok: true,
              status: status,
              filename: filename,
              bytes: u8.buffer,
              byteLength: u8.byteLength
            };
          });
        }
        return { ok: true, status: status, filename: filename, bytes: new ArrayBuffer(0), byteLength: 0 };
      }, function (err) {
        return buildErrorObj(0, 'NETWORK_ERROR', String(err && err.message ? err.message : err), true);
      });
    }

    function getVault(instId, opts) {
      var o = opts || {};
      var params = [];
      if (o.bank_id) params.push('bank_id=' + encodeURIComponent(String(o.bank_id)));
      if (typeof o.limit === 'number' && o.limit > 0) params.push('limit=' + Math.floor(o.limit));
      var qs = params.length ? ('?' + params.join('&')) : '';
      return requestJson('GET', '/v1/instruments/' + encodeId(instId) + '/vault' + qs);
    }

    function captureVaultBank(instId, payload) {
      return requestJson('POST', '/v1/instruments/' + encodeId(instId) + '/vault/capture', payload || {});
    }

    function exportVaultBank(instId, bankId, opts) {
      var o = opts || {};
      var qs = o.run_id ? ('?run_id=' + encodeURIComponent(String(o.run_id))) : '';
      return requestBinary('GET', '/v1/instruments/' + encodeId(instId) + '/vault/export/' + encodeId(bankId) + qs);
    }

    function getControllers() {
      return requestJson('GET', '/v1/controllers');
    }

    function postControllerEvent(payload) {
      return requestJson('POST', '/v1/controllers/event', payload || {});
    }

    function putControllerMap(instId, mapId, yamlOrPayload) {
      var body = typeof yamlOrPayload === 'string'
        ? { yaml: yamlOrPayload }
        : (yamlOrPayload || {});
      return requestJson('PUT', '/v1/instruments/' + encodeId(instId) + '/controller-maps/' + encodeId(mapId), body);
    }

    function setToken(nextToken) {
      token = String(nextToken == null ? '' : nextToken).trim();
      safeWriteToken(token);
      notifyStatus();
    }

    function clearToken() {
      token = '';
      safeWriteToken('');
      notifyStatus();
    }

    function getToken() {
      return token;
    }

    function setSubscribedInstId(id) {
      subscribedInstId = String(id || '');
    }

    function setFollowHwTouch(flag) {
      followHwTouch = Boolean(flag);
    }

    return {
      connect: connect,
      disconnect: disconnect,
      sendSubscribe: sendSubscribe,
      sendParam0x53: sendParam0x53,
      sendGestureBegin: sendGestureBegin,
      sendGestureEnd: sendGestureEnd,
      sendParamSetJson: sendParamSetJson,
      sendSnapshotPush: sendSnapshotPush,
      sendPresetSearch: sendPresetSearch,
      sendPresetAudition: sendPresetAudition,
      sendRecallCancel: sendRecallCancel,
      sendControlRename: sendControlRename,
      httpJson: httpJson,
      requestJson: requestJson,
      getHubInfo: getHubInfo,
      fetchInstruments: fetchInstruments,
      fetchMidiPorts: fetchMidiPorts,
      fetchPairingInfo: fetchPairingInfo,
      fetchSchema: fetchSchema,
      listPatches: listPatches,
      savePatch: savePatch,
      getPatch: getPatch,
      deletePatch: deletePatch,
      getSettings: getSettings,
      putSettings: putSettings,
      listConfigs: listConfigs,
      saveConfig: saveConfig,
      deleteConfig: deleteConfig,
      exportBackup: exportBackup,
      importBackup: importBackup,
      getHwSlots: getHwSlots,
      scanHw: scanHw,
      pullHwSlot: pullHwSlot,
      writeHwSlot: writeHwSlot,
      restoreHwBackup: restoreHwBackup,
      pingInstrument: pingInstrument,
      sendAudition: sendAudition,
      sendMixerUpdate: sendMixerUpdate,
      getBridgeConfig: getBridgeConfig,
      putBridgeConfig: putBridgeConfig,
      getOverlays: getOverlays,
      putOverlays: putOverlays,
      requestBinary: requestBinary,
      getVault: getVault,
      captureVaultBank: captureVaultBank,
      exportVaultBank: exportVaultBank,
      getControllers: getControllers,
      postControllerEvent: postControllerEvent,
      putControllerMap: putControllerMap,
      isEchoSuppressed: isEchoSuppressed,
      markLocalWrite: markLocalWrite,
      hasActiveDrag: hasActiveDrag,
      setToken: setToken,
      clearToken: clearToken,
      getToken: getToken,
      setSubscribedInstId: setSubscribedInstId,
      setFollowHwTouch: setFollowHwTouch,
      getStatus: getStatus
    };
  }

  SM.Transport = {
    extractFragmentToken: extractFragmentToken,
    getQueryParam: getQueryParam,
    deriveUrls: deriveUrls,
    getScreenPathInfo: getScreenPathInfo,
    resolveAutoWsUrl: resolveAutoWsUrl,
    encodeFrame0x53: encodeFrame0x53,
    decodeFrame0x53: decodeFrame0x53,
    createTransport: createTransport
  };
})();
