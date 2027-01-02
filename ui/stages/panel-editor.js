/* PatchScreen Visual Rack-Grid Panel Editor (Part 2 P4+P5) & Canonical YAML Exporter
 * Zero-Node ES2017 classic IIFE, Safari 12-safe.
 * Exports:
 *   SM.Panels.serializePanelToYaml(panelSpec)
 *   SM.PanelEditor = { createEditor(opts), PALETTE_TYPES, STYLES_BY_TYPE }
 *
 * Security / Clean-Room Invariant:
 *   Trace Photo Overlay stores image Data URLs strictly inside a private closure
 *   variable (traceState.dataUrl). It NEVER writes to store, localStorage,
 *   Transport, serializePanelToYaml, or DOM outside the volatile edit overlay,
 *   and is unconditionally wiped on unmount().
 */
(function (window) {
  'use strict';

  var SM = (window.PatchScreen = window.PatchScreen || {});
  var Dom = SM.Dom || {};
  SM.Panels = SM.Panels || {};

  var MAX_HISTORY = 50;
  var MAX_TRACE_BYTES = 15 * 1024 * 1024;
  var ALLOWED_TRACE_MIMES = {
    'image/png': true,
    'image/jpeg': true,
    'image/webp': true,
    'image/gif': true
  };
  var TRACE_DATA_URL_RE = /^data:image\/(?:png|jpe?g|webp|gif);base64,[A-Za-z0-9+\/=_-]+$/i;

  var PALETTE_TYPES = [
    { type: 'knob', label: 'Knob', defaultStyle: 'pointer', needsParam: true },
    { type: 'fader', label: 'Fader', defaultStyle: 'vertical', needsParam: true },
    { type: 'selector', label: 'Selector', defaultStyle: 'segmented', needsParam: true },
    { type: 'toggle', label: 'Toggle', defaultStyle: 'bat_vertical', needsParam: true },
    { type: 'button', label: 'Button', defaultStyle: 'latching', needsParam: true },
    { type: 'display', label: 'Display', defaultStyle: 'lcd_2line', needsParam: false },
    { type: 'wheel', label: 'Wheel / XY', defaultStyle: 'mod_wheel', needsParam: true },
    { type: 'patch_bay', label: 'Patch Bay', defaultStyle: 'jack_grid', needsParam: false },
    { type: 'silkscreen_label', label: 'Label', defaultStyle: 'plain', needsParam: false },
    { type: 'signal_arrow', label: 'Arrow', defaultStyle: 'inline', needsParam: false },
    { type: 'divider', label: 'Divider', defaultStyle: 'hairline', needsParam: false },
    { type: 'spacer', label: 'Spacer', defaultStyle: 'empty', needsParam: false },
    { type: 'led_indicator', label: 'LED', defaultStyle: 'jewel', needsParam: false }
  ];

  var STYLES_BY_TYPE = {
    knob: ['skirted', 'pointer', 'miniknob', 'encoder'],
    fader: ['vertical', 'horizontal', 'compact_bank'],
    selector: ['rotary_detent', 'segmented', 'led_cycle'],
    toggle: ['bat_vertical', 'rocker', 'slide_switch'],
    button: ['latching', 'momentary', 'step_key'],
    display: ['lcd_2line', 'seven_seg', 'curve_filter', 'curve_env', 'fm_algo', 'mod_matrix'],
    wheel: ['pitch_wheel', 'mod_wheel', 'xy_pad', 'joystick'],
    patch_bay: ['jack_grid', 'virtual_cords'],
    silkscreen_label: ['plain', 'badge', 'header'],
    signal_arrow: ['inline'],
    divider: ['hairline', 'groove'],
    spacer: ['empty'],
    led_indicator: ['jewel']
  };

  var DISPLAY_PARAM_ROLES = {
    lcd_2line: ['line1', 'line2'],
    seven_seg: ['value'],
    curve_filter: ['cutoff', 'resonance', 'type'],
    curve_env: ['attack', 'decay', 'sustain', 'release'],
    fm_algo: ['algo'],
    mod_matrix: ['routes']
  };

  function esc(val) {
    if (Dom && typeof Dom.escapeHtml === 'function') {
      return Dom.escapeHtml(val);
    }
    if (val === null || val === undefined) return '';
    return String(val)
      .replace(/&/g, '&amp;')
      .replace(/</g, '&lt;')
      .replace(/>/g, '&gt;')
      .replace(/"/g, '&quot;')
      .replace(/'/g, '&#39;');
  }

  function deepClone(obj) {
    if (obj === null || obj === undefined) return obj;
    return JSON.parse(JSON.stringify(obj));
  }

  function isForbiddenKey(key) {
    return key === '__proto__' || key === 'constructor' || key === 'prototype';
  }

  function stripInternalKeys(node) {
    if (Array.isArray(node)) {
      var arr = [];
      for (var i = 0; i < node.length; i++) {
        arr.push(stripInternalKeys(node[i]));
      }
      return arr;
    }
    if (node && typeof node === 'object') {
      var out = {};
      var keys = Object.keys(node);
      for (var k = 0; k < keys.length; k++) {
        var key = keys[k];
        if (isForbiddenKey(key) || key === '_source' || key === '_validation' || key === 'has_official_base' || key.charAt(0) === '_') {
          continue;
        }
        if (node[key] !== undefined) {
          out[key] = stripInternalKeys(node[key]);
        }
      }
      return out;
    }
    return node;
  }

  function clampInt(val, min, max) {
    var n = Math.round(Number(val));
    if (isNaN(n)) return min;
    if (n < min) return min;
    if (n > max) return max;
    return n;
  }

  function slugId(raw) {
    var s = String(raw || '').toLowerCase().replace(/[^a-z0-9._-]+/g, '_').replace(/^_+|_+$/g, '');
    return s || 'panel';
  }

  /* ==================== Deterministic Canonical YAML Exporter ==================== */

  var TOP_KEYS = ['schema', 'id', 'profile_id', 'name', 'description', 'author', 'verification', 'chassis', 'sections'];
  var VERIF_KEYS = ['panel_fidelity', 'notes'];
  var CHASSIS_KEYS = ['columns', 'default_skin', 'show_part_strip', 'part_strip_mode'];
  var SEC_KEYS = ['id', 'title', 'type', 'col', 'row', 'colSpan', 'rowSpan', 'accent', 'collapsible', 'visibleByDefault', 'grid', 'controls', 'tabs'];
  var TAB_KEYS = ['id', 'label', 'bindContext', 'sections'];
  var CTRL_KEYS = [
    'type', 'style', 'id', 'label', 'subLabel', 'role', 'mode', 'size', 'capStyle', 'orientation',
    'positions', 'positionLabels', 'ledColor', 'activeValue', 'inactiveValue', 'springReturn',
    'col', 'row', 'colSpan', 'rowSpan', 'param', 'paramY', 'params', 'options', 'iconSet',
    'jacks', 'unit', 'showValue', 'ticks', 'stopLabels', 'lines', 'digits',
    'text', 'muted', 'direction', 'bindStatus', 'title'
  ];
  var JACK_KEYS = ['id', 'label', 'kind', 'role'];

  function needsYamlQuotes(str) {
    if (str === '') return true;
    if (/^\s|\s$/.test(str)) return true;
    if (/[\x00-\x1f\x7f\u0085\u2028\u2029]/.test(str)) return true;
    if (/^(?:true|false|null|~|yes|no|on|off|y|n|\.inf|\+\.inf|-\.inf|\.nan)$/i.test(str)) return true;
    if (/^[+-]?(?:0|[1-9][0-9]*)(?:\.[0-9]+)?(?:[eE][+-]?[0-9]+)?$/.test(str)) return true;
    if (/^(?:0x[0-9a-f]+|0o[0-7]+|\.[0-9]+(?:[eE][+-]?[0-9]+)?)$/i.test(str)) return true;
    if (/[:#\[\]{},&*!?|>'\"%@`\n\r\t]/.test(str)) return true;
    if (/^[-?:]$/.test(str) || str.indexOf('---') === 0 || str.indexOf('...') === 0 ||
        str.indexOf('- ') === 0 || str.indexOf('? ') === 0 || str.indexOf(': ') === 0) {
      return true;
    }
    return false;
  }

  function formatYamlKey(key) {
    var s = String(key == null ? '' : key);
    if (/^[A-Za-z0-9_.-]+$/.test(s) && !needsYamlQuotes(s)) {
      return s;
    }
    return JSON.stringify(s);
  }

  function formatYamlScalar(val) {
    if (val === null || val === undefined) return 'null';
    if (typeof val === 'boolean') return val ? 'true' : 'false';
    if (typeof val === 'number') return isFinite(val) ? String(val) : '0';
    var s = String(val);
    if (needsYamlQuotes(s)) {
      return JSON.stringify(s);
    }
    return s;
  }

  function orderedKeys(obj, preferred) {
    var out = [];
    var seen = {};
    var i;
    if (Array.isArray(preferred)) {
      for (i = 0; i < preferred.length; i++) {
        var pk = preferred[i];
        if (Object.prototype.hasOwnProperty.call(obj, pk) && obj[pk] !== undefined) {
          out.push(pk);
          seen[pk] = true;
        }
      }
    }
    var rest = Object.keys(obj).sort();
    for (i = 0; i < rest.length; i++) {
      var rk = rest[i];
      if (!seen[rk] && obj[rk] !== undefined) {
        out.push(rk);
      }
    }
    return out;
  }

  function isSimpleFlatObject(obj) {
    if (!obj || typeof obj !== 'object' || Array.isArray(obj)) return false;
    var keys = Object.keys(obj);
    if (keys.length === 0 || keys.length > 6) return false;
    for (var i = 0; i < keys.length; i++) {
      var v = obj[keys[i]];
      if (v && typeof v === 'object') return false;
    }
    return true;
  }

  function isScalarArray(arr) {
    if (!Array.isArray(arr)) return false;
    for (var i = 0; i < arr.length; i++) {
      if (arr[i] && typeof arr[i] === 'object') return false;
    }
    return true;
  }

  function serializeFlowArray(arr) {
    var parts = [];
    for (var i = 0; i < arr.length; i++) {
      parts.push(formatYamlScalar(arr[i]));
    }
    return '[' + parts.join(', ') + ']';
  }

  function serializeFlowObject(obj, keyOrder) {
    var keys = orderedKeys(obj, keyOrder);
    var parts = [];
    for (var i = 0; i < keys.length; i++) {
      parts.push(formatYamlKey(keys[i]) + ': ' + formatYamlScalar(obj[keys[i]]));
    }
    return '{ ' + parts.join(', ') + ' }';
  }

  function spaces(n) {
    var s = '';
    for (var i = 0; i < n; i++) s += ' ';
    return s;
  }

  function emitMapping(obj, indent, keyOrder, childOrderFn) {
    var lines = [];
    var keys = orderedKeys(obj, keyOrder);
    var pad = spaces(indent);
    for (var i = 0; i < keys.length; i++) {
      var k = keys[i];
      var fk = formatYamlKey(k);
      var v = obj[k];
      if (v === undefined) continue;
      if (v === null || typeof v !== 'object') {
        lines.push(pad + fk + ': ' + formatYamlScalar(v));
      } else if (Array.isArray(v)) {
        if (v.length === 0) {
          lines.push(pad + fk + ': []');
        } else if (isScalarArray(v) && v.length <= 16) {
          lines.push(pad + fk + ': ' + serializeFlowArray(v));
        } else {
          lines.push(pad + fk + ':');
          var subOrder = childOrderFn ? childOrderFn(k) : null;
          for (var ai = 0; ai < v.length; ai++) {
            var item = v[ai];
            if (item === null || typeof item !== 'object') {
              lines.push(spaces(indent + 2) + '- ' + formatYamlScalar(item));
            } else {
              var itemKeys = orderedKeys(item, subOrder);
              if (!itemKeys.length) {
                lines.push(spaces(indent + 2) + '- {}');
                continue;
              }
              var firstK = itemKeys[0];
              var fFirstK = formatYamlKey(firstK);
              var firstV = item[firstK];
              if (firstV === null || typeof firstV !== 'object') {
                lines.push(spaces(indent + 2) + '- ' + fFirstK + ': ' + formatYamlScalar(firstV));
              } else if (Array.isArray(firstV) && firstV.length === 0) {
                lines.push(spaces(indent + 2) + '- ' + fFirstK + ': []');
              } else if (Array.isArray(firstV) && isScalarArray(firstV)) {
                lines.push(spaces(indent + 2) + '- ' + fFirstK + ': ' + serializeFlowArray(firstV));
              } else if (isSimpleFlatObject(firstV)) {
                lines.push(spaces(indent + 2) + '- ' + fFirstK + ': ' + serializeFlowObject(firstV, null));
              } else {
                lines.push(spaces(indent + 2) + '- ' + fFirstK + ':');
                lines = lines.concat(emitValueBlock(firstV, indent + 6, firstK));
              }
              var restObj = {};
              for (var rki = 1; rki < itemKeys.length; rki++) {
                restObj[itemKeys[rki]] = item[itemKeys[rki]];
              }
              if (itemKeys.length > 1) {
                lines = lines.concat(emitMapping(restObj, indent + 4, subOrder, childOrderFn));
              }
            }
          }
        }
      } else if (k === 'grid' && isSimpleFlatObject(v)) {
        lines.push(pad + fk + ': ' + serializeFlowObject(v, ['cols', 'rows']));
      } else if (Object.keys(v).length === 0) {
        lines.push(pad + fk + ': {}');
      } else {
        lines.push(pad + fk + ':');
        var nestedOrder = childOrderFn ? childOrderFn(k) : null;
        lines = lines.concat(emitMapping(v, indent + 2, nestedOrder, childOrderFn));
      }
    }
    return lines;
  }

  function orderForKey(k) {
    if (k === 'verification') return VERIF_KEYS;
    if (k === 'chassis') return CHASSIS_KEYS;
    if (k === 'sections') return SEC_KEYS;
    if (k === 'tabs') return TAB_KEYS;
    if (k === 'controls') return CTRL_KEYS;
    if (k === 'jacks') return JACK_KEYS;
    return null;
  }

  function emitValueBlock(v, indent, keyName) {
    if (Array.isArray(v)) {
      var out = [];
      for (var i = 0; i < v.length; i++) {
        out.push(spaces(indent) + '- ' + formatYamlScalar(v[i]));
      }
      return out;
    }
    return emitMapping(v, indent, orderForKey(keyName), orderForKey);
  }

  function serializePanelToYaml(panelSpec) {
    var clean = stripInternalKeys(panelSpec || {});
    var header = [
      '# Exported by PatchScreen Visual Panel Editor (patchscreen.panel/v1).',
      '# Dual-licensed MIT OR Apache-2.0.'
    ];
    var body = emitMapping(clean, 0, TOP_KEYS, orderForKey);
    return header.concat(body).join('\n') + '\n';
  }

  SM.Panels.serializePanelToYaml = serializePanelToYaml;

  /* ==================== Grid Collision & Placement Helpers ==================== */

  function rectsOverlap(a, b) {
    var ax2 = a.col + (a.colSpan || 1) - 1;
    var ay2 = a.row + (a.rowSpan || 1) - 1;
    var bx2 = b.col + (b.colSpan || 1) - 1;
    var by2 = b.row + (b.rowSpan || 1) - 1;
    return a.col <= bx2 && ax2 >= b.col && a.row <= by2 && ay2 >= b.row;
  }

  function collectSectionsFlat(panel) {
    var list = [];
    if (!panel || !Array.isArray(panel.sections)) return list;
    for (var i = 0; i < panel.sections.length; i++) {
      var sec = panel.sections[i];
      if (!sec) continue;
      if ((sec.type || 'section') === 'tab_group' && Array.isArray(sec.tabs)) {
        list.push({ path: [i], isTabGroup: true, section: sec, label: sec.title || sec.id || ('tabs_' + i) });
        for (var ti = 0; ti < sec.tabs.length; ti++) {
          var tab = sec.tabs[ti];
          if (!tab || !Array.isArray(tab.sections)) continue;
          for (var ts = 0; ts < tab.sections.length; ts++) {
            var sub = tab.sections[ts];
            list.push({ path: [i, ti, ts], isTabGroup: false, section: sub, label: (tab.label || tab.id) + ' / ' + (sub.title || sub.id) });
          }
        }
      } else {
        list.push({ path: [i], isTabGroup: false, section: sec, label: sec.title || sec.id || ('sec_' + i) });
      }
    }
    return list;
  }

  function getSectionByPath(panel, path) {
    if (!panel || !Array.isArray(path) || !Array.isArray(panel.sections)) return null;
    if (path.length === 1) return panel.sections[path[0]] || null;
    if (path.length === 3) {
      var tg = panel.sections[path[0]];
      if (!tg || !Array.isArray(tg.tabs)) return null;
      var tab = tg.tabs[path[1]];
      if (!tab || !Array.isArray(tab.sections)) return null;
      return tab.sections[path[2]] || null;
    }
    return null;
  }

  function getOccupiedMap(controls, excludeIdx) {
    var occ = {};
    for (var i = 0; i < controls.length; i++) {
      if (i === excludeIdx) continue;
      var c = controls[i];
      if (!c || typeof c.col !== 'number' || typeof c.row !== 'number') continue;
      var w = c.colSpan || 1;
      var h = c.rowSpan || 1;
      for (var r = c.row; r < c.row + h; r++) {
        for (var x = c.col; x < c.col + w; x++) {
          occ[x + ',' + r] = i;
        }
      }
    }
    return occ;
  }

  function findFirstFreeCell(controls, cols, rows, w, h) {
    var occ = getOccupiedMap(controls, -1);
    for (var r = 1; r <= rows; r++) {
      for (var x = 1; x <= cols - w + 1; x++) {
        var free = true;
        for (var rr = r; rr < r + h && free; rr++) {
          for (var xx = x; xx < x + w; xx++) {
            if (rr > rows || occ[xx + ',' + rr] !== undefined) {
              free = false;
              break;
            }
          }
        }
        if (free) return { col: x, row: r };
      }
    }
    return null;
  }

  function collectSynthParamList(synth, store) {
    var out = [];
    var seen = {};
    var i;
    if (store && typeof store.getSchemaParameters === 'function') {
      var spList = store.getSchemaParameters(synth && synth.id);
      if (Array.isArray(spList)) {
        for (i = 0; i < spList.length; i++) {
          var sp = spList[i];
          if (!sp || !sp.id || seen[sp.id]) continue;
          seen[sp.id] = true;
          out.push({ id: String(sp.id), label: sp.label || sp.id, min: sp.min, max: sp.max });
        }
      }
    }
    if (synth && Array.isArray(synth.controls)) {
      for (i = 0; i < synth.controls.length; i++) {
        var c = synth.controls[i];
        if (!c) continue;
        var key = c.wireParamId || c.key;
        if (!key || seen[key]) continue;
        seen[key] = true;
        out.push({ id: String(key), label: c.defaultLabel || key, min: c.min, max: c.max });
      }
    }
    return out;
  }

  /* ==================== Visual Panel Editor Instance ==================== */

  function createEditor(opts) {
    var o = opts || {};
    var containerEl = null;
    var storeRef = null;
    var workingPanel = null;
    var basePanelId = '';
    var undoStack = [];
    var redoStack = [];
    var selectedSectionPath = [0];
    var selectedControlIdx = -1;
    var paramSearch = '';
    var viewportMode = 'desktop'; /* 'desktop' | 'tablet' | 'compact' */
    var previewSkin = ''; /* '' = follow store, or 'hardware'|'metal'|'vector' */
    var importOpen = false;
    var importText = '';
    var statusMsg = '';
    var statusKind = 'info';
    var dragPayload = null; /* { kind: 'palette'|'control', type?, secPath?, ctrlIdx? } */
    var hoverCell = null; /* { secKey, col, row, valid } */
    var keydownHandler = null;
    var activeTouchDragCleanup = null;

    /* STRICTLY VOLATILE, CLOSURE-PRIVATE Trace Photo state (never persisted/exported!) */
    var traceState = {
      dataUrl: '',
      blobUrl: '',
      opacity: 0.35,
      scale: 100,
      offsetX: 0,
      offsetY: 0
    };
    var tracePanelOpen = false;

    function revokeTraceBlob() {
      if (traceState.blobUrl) {
        try {
          if (typeof URL !== 'undefined' && typeof URL.revokeObjectURL === 'function') {
            URL.revokeObjectURL(traceState.blobUrl);
          }
        } catch (err) {
          /* ignore revoke failures */
        }
        traceState.blobUrl = '';
      }
    }

    function isValidTraceDataUrl(url) {
      if (typeof url !== 'string' || !url.length || url.length > 22 * 1024 * 1024) {
        return false;
      }
      return TRACE_DATA_URL_RE.test(url);
    }

    function isAllowedTraceSrc(src) {
      if (typeof src !== 'string' || !src.length) return false;
      if (traceState.blobUrl && src === traceState.blobUrl && src.indexOf('blob:') === 0) {
        return true;
      }
      return isValidTraceDataUrl(src);
    }

    function clampTraceOpacity(val) {
      var n = Number(val);
      if (isNaN(n) || !isFinite(n)) return 0.35;
      if (n < 0) return 0;
      if (n > 0.8) return 0.8;
      return Math.round(n * 100) / 100;
    }

    function resetTraceState() {
      revokeTraceBlob();
      traceState.dataUrl = '';
      traceState.opacity = 0.35;
      traceState.scale = 100;
      traceState.offsetX = 0;
      traceState.offsetY = 0;
      tracePanelOpen = false;
    }

    function pushHistory() {
      if (!workingPanel) return;
      undoStack.push(deepClone(workingPanel));
      if (undoStack.length > MAX_HISTORY) {
        undoStack.shift();
      }
      redoStack = [];
    }

    function setStatus(msg, kind) {
      statusMsg = msg || '';
      statusKind = kind || 'info';
    }

    function getSynth() {
      return (storeRef && typeof storeRef.getSynth === 'function') ? storeRef.getSynth() : null;
    }

    function ensureSelectedSectionValid() {
      var flat = collectSectionsFlat(workingPanel);
      if (!flat.length) {
        selectedSectionPath = [0];
        selectedControlIdx = -1;
        return null;
      }
      var target = getSectionByPath(workingPanel, selectedSectionPath);
      if (!target) {
        selectedSectionPath = flat[0].path.slice();
        selectedControlIdx = -1;
        return flat[0].section;
      }
      return target;
    }

    function makeDefaultControl(type, synth) {
      var styles = STYLES_BY_TYPE[type] || [];
      var params = collectSynthParamList(synth, storeRef);
      var firstParam = params.length > 0 ? params[0].id : '';
      var ctrl = {
        type: type,
        style: styles[0] || undefined,
        colSpan: type === 'display' ? 2 : 1,
        rowSpan: 1
      };
      if (type === 'knob' || type === 'fader' || type === 'selector' || type === 'toggle' || type === 'button') {
        ctrl.param = firstParam;
        ctrl.label = type.charAt(0).toUpperCase() + type.slice(1);
        ctrl.role = 'tone';
      }
      if (type === 'toggle') ctrl.positions = 2;
      if (type === 'button') { ctrl.ledColor = 'amber'; ctrl.activeValue = 1; ctrl.inactiveValue = 0; }
      if (type === 'display') {
        ctrl.title = 'DISPLAY';
        ctrl.params = { line1: 'meta.patch_name', line2: 'meta.active_param_readout' };
      }
      if (type === 'wheel') {
        ctrl.param = firstParam;
        ctrl.label = 'Mod';
        ctrl.mode = 'unipolar';
        ctrl.springReturn = false;
      }
      if (type === 'patch_bay') {
        ctrl.label = 'PATCH BAY';
        ctrl.jacks = [
          { id: 'in_1', label: 'CV IN', kind: 'in', role: 'mod' },
          { id: 'out_1', label: 'ENV OUT', kind: 'out', role: 'tone' }
        ];
      }
      if (type === 'silkscreen_label') {
        ctrl.text = 'MODULE LABEL';
        ctrl.muted = false;
      }
      if (type === 'signal_arrow') {
        ctrl.direction = 'right';
        ctrl.text = 'FLOW';
      }
      if (type === 'led_indicator') {
        ctrl.label = 'SYNC';
        ctrl.ledColor = 'green';
        ctrl.bindStatus = 'online';
      }
      return ctrl;
    }

    function addControlToSection(secPath, type, targetCol, targetRow) {
      var sec = getSectionByPath(workingPanel, secPath || selectedSectionPath);
      if (!sec || (sec.type || 'section') === 'tab_group') {
        return { ok: false, reason: 'Select a regular section (not a tab group) first.' };
      }
      sec.grid = sec.grid || { cols: 4, rows: 1 };
      sec.controls = Array.isArray(sec.controls) ? sec.controls : [];
      var ctrl = makeDefaultControl(type, getSynth());
      var w = ctrl.colSpan || 1;
      var h = ctrl.rowSpan || 1;
      if (w > sec.grid.cols) {
        w = 1;
        ctrl.colSpan = 1;
      }

      var col = targetCol;
      var row = targetRow;
      if (typeof col === 'number' && typeof row === 'number') {
        if (col < 1 || row < 1 || col + w - 1 > sec.grid.cols || row + h - 1 > sec.grid.rows) {
          return { ok: false, reason: 'Target cell is out of bounds.' };
        }
        var occ = getOccupiedMap(sec.controls, -1);
        for (var rr = row; rr < row + h; rr++) {
          for (var xx = col; xx < col + w; xx++) {
            if (occ[xx + ',' + rr] !== undefined) {
              return { ok: false, reason: 'Target cell is occupied.' };
            }
          }
        }
      } else {
        var free = findFirstFreeCell(sec.controls, sec.grid.cols, sec.grid.rows, w, h);
        if (!free) {
          if (sec.grid.rows >= 24) {
            return { ok: false, reason: 'Section grid is full (max 24 rows).' };
          }
          sec.grid.rows += 1;
          free = findFirstFreeCell(sec.controls, sec.grid.cols, sec.grid.rows, w, h);
        }
        if (!free) {
          return { ok: false, reason: 'No free grid cell found.' };
        }
        col = free.col;
        row = free.row;
      }

      pushHistory();
      ctrl.col = col;
      ctrl.row = row;
      sec.controls.push(ctrl);
      selectedSectionPath = (secPath || selectedSectionPath).slice();
      selectedControlIdx = sec.controls.length - 1;
      setStatus('Added ' + type + ' at (' + col + ',' + row + ').', 'ok');
      render();
      return { ok: true, index: selectedControlIdx, control: ctrl };
    }

    function moveControl(secPath, ctrlIdx, nextCol, nextRow) {
      var sec = getSectionByPath(workingPanel, secPath);
      if (!sec || !Array.isArray(sec.controls) || !sec.controls[ctrlIdx]) {
        return { ok: false, reason: 'Control not found.' };
      }
      var ctrl = sec.controls[ctrlIdx];
      var cols = (sec.grid && sec.grid.cols) || 4;
      var rows = (sec.grid && sec.grid.rows) || 1;
      var w = ctrl.colSpan || 1;
      var h = ctrl.rowSpan || 1;
      if (nextCol < 1 || nextRow < 1 || nextCol + w - 1 > cols || nextRow + h - 1 > rows) {
        setStatus('Blocked: target is outside grid ' + cols + '×' + rows + '.', 'warn');
        render();
        return { ok: false, reason: 'OUT_OF_BOUNDS' };
      }

      var candidate = { col: nextCol, row: nextRow, colSpan: w, rowSpan: h };
      var blockers = [];
      for (var i = 0; i < sec.controls.length; i++) {
        if (i === ctrlIdx) continue;
        var other = sec.controls[i];
        if (!other || typeof other.col !== 'number' || typeof other.row !== 'number') continue;
        if (rectsOverlap(candidate, other)) {
          blockers.push(i);
        }
      }

      if (blockers.length === 0) {
        pushHistory();
        ctrl.col = nextCol;
        ctrl.row = nextRow;
        setStatus('Moved to (' + nextCol + ',' + nextRow + ').', 'ok');
        render();
        return { ok: true, moved: true };
      }

      /* Allow crisp swap when both controls are 1×1 neighbors */
      if (blockers.length === 1 && w === 1 && h === 1) {
        var bIdx = blockers[0];
        var neighbor = sec.controls[bIdx];
        if ((neighbor.colSpan || 1) === 1 && (neighbor.rowSpan || 1) === 1) {
          pushHistory();
          neighbor.col = ctrl.col;
          neighbor.row = ctrl.row;
          ctrl.col = nextCol;
          ctrl.row = nextRow;
          setStatus('Swapped with adjacent control.', 'ok');
          render();
          return { ok: true, swapped: true };
        }
      }

      setStatus('Blocked: cell (' + nextCol + ',' + nextRow + ') collides with another control.', 'warn');
      render();
      return { ok: false, reason: 'COLLISION' };
    }

    function nudgeControl(dir) {
      var sec = getSectionByPath(workingPanel, selectedSectionPath);
      if (!sec || !Array.isArray(sec.controls) || !sec.controls[selectedControlIdx]) {
        return { ok: false, reason: 'No control selected.' };
      }
      var c = sec.controls[selectedControlIdx];
      var dx = dir === 'left' ? -1 : (dir === 'right' ? 1 : 0);
      var dy = dir === 'up' ? -1 : (dir === 'down' ? 1 : 0);
      return moveControl(selectedSectionPath, selectedControlIdx, (c.col || 1) + dx, (c.row || 1) + dy);
    }

    function updateControl(patch) {
      var sec = getSectionByPath(workingPanel, selectedSectionPath);
      if (!sec || !Array.isArray(sec.controls) || !sec.controls[selectedControlIdx]) return false;
      pushHistory();
      var ctrl = sec.controls[selectedControlIdx];
      var keys = Object.keys(patch || {});
      for (var i = 0; i < keys.length; i++) {
        var k = keys[i];
        if (patch[k] === undefined || patch[k] === '') {
          if (k === 'subLabel' || k === 'unit' || k === 'paramY' || k === 'label') {
            delete ctrl[k];
          }
        } else {
          ctrl[k] = patch[k];
        }
      }
      if (patch && patch.type) {
        var allowed = STYLES_BY_TYPE[patch.type] || [];
        if (allowed.length && allowed.indexOf(ctrl.style) === -1) {
          ctrl.style = allowed[0];
        }
      }
      render();
      return true;
    }

    function duplicateControl() {
      var sec = getSectionByPath(workingPanel, selectedSectionPath);
      if (!sec || !Array.isArray(sec.controls) || !sec.controls[selectedControlIdx]) return false;
      var orig = deepClone(sec.controls[selectedControlIdx]);
      var cols = (sec.grid && sec.grid.cols) || 4;
      var rows = (sec.grid && sec.grid.rows) || 1;
      var free = findFirstFreeCell(sec.controls, cols, rows, orig.colSpan || 1, orig.rowSpan || 1);
      if (!free && rows < 24) {
        sec.grid.rows = rows + 1;
        free = findFirstFreeCell(sec.controls, cols, sec.grid.rows, orig.colSpan || 1, orig.rowSpan || 1);
      }
      if (!free) {
        setStatus('No free cell to duplicate control.', 'warn');
        render();
        return false;
      }
      pushHistory();
      orig.col = free.col;
      orig.row = free.row;
      if (orig.id) orig.id = orig.id + '_copy';
      sec.controls.push(orig);
      selectedControlIdx = sec.controls.length - 1;
      setStatus('Duplicated control.', 'ok');
      render();
      return true;
    }

    function deleteControl() {
      var sec = getSectionByPath(workingPanel, selectedSectionPath);
      if (!sec || !Array.isArray(sec.controls) || !sec.controls[selectedControlIdx]) return false;
      pushHistory();
      sec.controls.splice(selectedControlIdx, 1);
      selectedControlIdx = -1;
      setStatus('Removed control.', 'ok');
      render();
      return true;
    }

    function updateSection(patch) {
      var sec = getSectionByPath(workingPanel, selectedSectionPath);
      if (!sec) return false;
      pushHistory();
      var keys = Object.keys(patch || {});
      for (var i = 0; i < keys.length; i++) {
        var k = keys[i];
        if (k === 'gridCols') {
          sec.grid = sec.grid || { cols: 4, rows: 1 };
          sec.grid.cols = clampInt(patch[k], 1, 24);
        } else if (k === 'gridRows') {
          sec.grid = sec.grid || { cols: 4, rows: 1 };
          sec.grid.rows = clampInt(patch[k], 1, 24);
        } else if (k === 'colSpan') {
          sec.colSpan = clampInt(patch[k], 1, (workingPanel.chassis && workingPanel.chassis.columns) || 12);
        } else if (k === 'rowSpan') {
          sec.rowSpan = clampInt(patch[k], 1, 12);
        } else {
          sec[k] = patch[k];
        }
      }
      render();
      return true;
    }

    function addSection(isTabGroup) {
      if (!workingPanel) return false;
      pushHistory();
      workingPanel.sections = Array.isArray(workingPanel.sections) ? workingPanel.sections : [];
      var idx = workingPanel.sections.length + 1;
      var sec;
      if (isTabGroup) {
        sec = {
          id: 'tabs_' + idx,
          title: 'TAB GROUP ' + idx,
          type: 'tab_group',
          colSpan: 12,
          tabs: [{ id: 'tab_1', label: 'Page 1', sections: [{ id: 'sub_' + idx + '_1', title: 'SECTION', colSpan: 12, grid: { cols: 4, rows: 2 }, controls: [] }] }]
        };
      } else {
        sec = {
          id: 'section_' + idx,
          title: 'NEW SECTION ' + idx,
          type: 'section',
          colSpan: 6,
          accent: 'neutral',
          grid: { cols: 4, rows: 2 },
          controls: []
        };
      }
      workingPanel.sections.push(sec);
      selectedSectionPath = [workingPanel.sections.length - 1];
      selectedControlIdx = -1;
      setStatus('Added ' + (isTabGroup ? 'tab group' : 'section') + '.', 'ok');
      render();
      return true;
    }

    function moveSection(delta) {
      if (!workingPanel || !Array.isArray(workingPanel.sections)) return false;
      var idx = selectedSectionPath[0];
      if (selectedSectionPath.length !== 1) return false;
      var next = idx + delta;
      if (next < 0 || next >= workingPanel.sections.length) return false;
      pushHistory();
      var tmp = workingPanel.sections[idx];
      workingPanel.sections[idx] = workingPanel.sections[next];
      workingPanel.sections[next] = tmp;
      selectedSectionPath = [next];
      setStatus('Reordered section.', 'ok');
      render();
      return true;
    }

    function deleteSection() {
      if (!workingPanel || !Array.isArray(workingPanel.sections)) return false;
      if (selectedSectionPath.length === 1) {
        if (workingPanel.sections.length <= 1) {
          setStatus('Panel must keep at least one section.', 'warn');
          render();
          return false;
        }
        pushHistory();
        workingPanel.sections.splice(selectedSectionPath[0], 1);
        selectedSectionPath = [0];
        selectedControlIdx = -1;
        setStatus('Deleted section.', 'ok');
        render();
        return true;
      }
      if (selectedSectionPath.length === 3) {
        var tg = workingPanel.sections[selectedSectionPath[0]];
        var tab = tg && tg.tabs && tg.tabs[selectedSectionPath[1]];
        if (tab && Array.isArray(tab.sections) && tab.sections.length > 0) {
          pushHistory();
          tab.sections.splice(selectedSectionPath[2], 1);
          selectedSectionPath = [selectedSectionPath[0]];
          selectedControlIdx = -1;
          setStatus('Deleted tab section.', 'ok');
          render();
          return true;
        }
      }
      return false;
    }

    function addTabToSelectedGroup() {
      var tg = workingPanel && workingPanel.sections && workingPanel.sections[selectedSectionPath[0]];
      if (!tg || (tg.type || 'section') !== 'tab_group') return false;
      pushHistory();
      tg.tabs = Array.isArray(tg.tabs) ? tg.tabs : [];
      var n = tg.tabs.length + 1;
      tg.tabs.push({
        id: 'tab_' + n,
        label: 'Tab ' + n,
        sections: [{ id: slugId(tg.id + '_t' + n + '_s1'), title: 'SECTION', colSpan: 12, grid: { cols: 4, rows: 2 }, controls: [] }]
      });
      selectedSectionPath = [selectedSectionPath[0], tg.tabs.length - 1, 0];
      selectedControlIdx = -1;
      setStatus('Added tab ' + n + '.', 'ok');
      render();
      return true;
    }

    function newBlankPanel() {
      var synth = getSynth();
      var pid = (synth && synth.profileId) || (synth && synth.id) || 'custom.synth';
      pushHistory();
      workingPanel = {
        schema: 'patchscreen.panel/v1',
        id: 'community.' + slugId((synth && synth.id) || 'custom') + '.custom_' + (Date.now() % 10000),
        profile_id: pid,
        name: ((synth && synth.shortName) || 'Custom') + ' Custom Panel',
        description: 'Custom layout created in PatchScreen Visual Panel Editor.',
        author: 'Community',
        verification: { panel_fidelity: 'ai_draft' },
        chassis: { columns: 12, default_skin: (storeRef && storeRef.getTheme ? storeRef.getTheme() : 'hardware'), show_part_strip: false },
        sections: [
          {
            id: 'main_sec',
            title: 'MAIN CONTROLS',
            type: 'section',
            colSpan: 12,
            accent: 'tone',
            grid: { cols: 4, rows: 2 },
            controls: []
          }
        ]
      };
      selectedSectionPath = [0];
      selectedControlIdx = -1;
      setStatus('Created blank panel.', 'ok');
      render();
      return workingPanel;
    }

    function duplicatePanel() {
      if (!workingPanel) return null;
      pushHistory();
      workingPanel = stripInternalKeys(workingPanel);
      workingPanel.id = slugId(workingPanel.id + '_copy_' + (Date.now() % 1000));
      workingPanel.name = String(workingPanel.name || 'Panel') + ' (Copy)';
      if (workingPanel.verification) {
        workingPanel.verification.panel_fidelity = 'ai_draft';
      }
      setStatus('Duplicated panel as "' + workingPanel.id + '".', 'ok');
      render();
      return workingPanel;
    }

    function importYaml(text) {
      if (!SM.Panels || typeof SM.Panels.parseSimplePanelText !== 'function') {
        return { ok: false, error: 'Parser unavailable.' };
      }
      try {
        var parsed = SM.Panels.parseSimplePanelText(text);
        if (!parsed || typeof parsed !== 'object' || Array.isArray(parsed)) {
          return { ok: false, error: 'Blueprint must be a YAML/JSON object.' };
        }
        var clean = stripInternalKeys(parsed);
        if (typeof SM.Panels.validatePanel === 'function') {
          var valRep = SM.Panels.validatePanel(clean, null);
          if (!valRep.valid) {
            var firstErr = (valRep.errors && valRep.errors[0] && valRep.errors[0].message)
              ? valRep.errors[0].message
              : ('Validation failed (' + valRep.errors.length + ' error(s)).');
            setStatus('Import rejected: ' + firstErr, 'warn');
            render();
            return { ok: false, error: firstErr, validation: valRep };
          }
        }
        pushHistory();
        workingPanel = clean;
        selectedSectionPath = [0];
        selectedControlIdx = -1;
        importOpen = false;
        setStatus('Imported "' + (workingPanel.name || workingPanel.id) + '".', 'ok');
        render();
        return { ok: true, panel: workingPanel };
      } catch (err) {
        var msg = String(err && err.message ? err.message : err);
        setStatus('Import error: ' + msg, 'warn');
        render();
        return { ok: false, error: msg };
      }
    }

    function undo() {
      if (!undoStack.length) return false;
      redoStack.push(deepClone(workingPanel));
      workingPanel = undoStack.pop();
      selectedControlIdx = -1;
      ensureSelectedSectionValid();
      setStatus('Undid layout edit.', 'info');
      render();
      return true;
    }

    function redo() {
      if (!redoStack.length) return false;
      undoStack.push(deepClone(workingPanel));
      workingPanel = redoStack.pop();
      selectedControlIdx = -1;
      ensureSelectedSectionValid();
      setStatus('Redid layout edit.', 'info');
      render();
      return true;
    }

    function savePanel() {
      var synth = getSynth();
      var clean = stripInternalKeys(workingPanel);
      var report = (SM.Panels && typeof SM.Panels.validatePanel === 'function')
        ? SM.Panels.validatePanel(clean, synth)
        : { valid: true, errors: [], warnings: [] };
      if (!report.valid) {
        setStatus('Fix ' + report.errors.length + ' validation error(s) before saving.', 'warn');
        render();
        return { ok: false, validation: report };
      }
      var res = { ok: true, panel: clean, validation: report };
      if (storeRef && typeof storeRef.saveUserPanel === 'function' && synth) {
        var saved = storeRef.saveUserPanel(synth.id, clean);
        res.storeResult = saved;
      }
      if (typeof o.onSaved === 'function') {
        o.onSaved(clean);
      }
      return res;
    }

    function resetToOfficial() {
      var synth = getSynth();
      if (storeRef && typeof storeRef.deleteUserPanel === 'function' && synth && basePanelId) {
        storeRef.deleteUserPanel(synth.id, basePanelId);
      }
      if (typeof o.onReset === 'function') {
        o.onReset();
      }
      return true;
    }

    function exportYaml() {
      return serializePanelToYaml(workingPanel);
    }

    function triggerDownloadYaml() {
      var yaml = exportYaml();
      var filename = slugId((workingPanel && workingPanel.id) || 'panel') + '.panel.yaml';
      try {
        if (typeof Blob === 'function' && typeof URL !== 'undefined' && typeof URL.createObjectURL === 'function' && typeof document !== 'undefined') {
          var blob = new Blob([yaml], { type: 'text/yaml;charset=utf-8' });
          var url = URL.createObjectURL(blob);
          var a = document.createElement('a');
          a.href = url;
          a.download = filename;
          if (document.body && typeof document.body.appendChild === 'function') {
            document.body.appendChild(a);
            a.click();
            document.body.removeChild(a);
          }
          if (typeof URL.revokeObjectURL === 'function') {
            if (typeof setTimeout === 'function') {
              setTimeout(function () { URL.revokeObjectURL(url); }, 1000);
            } else {
              URL.revokeObjectURL(url);
            }
          }
          setStatus('Downloaded ' + filename, 'ok');
        }
      } catch (err) {
        setStatus('Exported YAML ready to copy.', 'info');
      }
      render();
      return yaml;
    }

    function fallbackCopyText(text) {
      try {
        if (typeof document !== 'undefined' && document && document.body &&
            typeof document.createElement === 'function' &&
            typeof document.execCommand === 'function') {
          var ta = document.createElement('textarea');
          ta.value = text;
          ta.setAttribute('readonly', 'readonly');
          ta.style.position = 'fixed';
          ta.style.opacity = '0';
          document.body.appendChild(ta);
          if (typeof ta.select === 'function') ta.select();
          var ok = Boolean(document.execCommand('copy'));
          document.body.removeChild(ta);
          return ok;
        }
      } catch (err) {
        return false;
      }
      return false;
    }

    function writeClipboardText(text, onDone) {
      if (typeof navigator !== 'undefined' && navigator.clipboard && typeof navigator.clipboard.writeText === 'function') {
        try {
          var p = navigator.clipboard.writeText(text);
          if (p && typeof p.then === 'function') {
            p.then(
              function () { onDone(true); },
              function () { onDone(fallbackCopyText(text)); }
            );
            return;
          }
          onDone(true);
          return;
        } catch (err) {
          onDone(fallbackCopyText(text));
          return;
        }
      }
      onDone(fallbackCopyText(text));
    }

    function copyYamlToClipboard() {
      var yaml = exportYaml();
      writeClipboardText(yaml, function (ok) {
        setStatus(ok ? 'Copied canonical .panel.yaml to clipboard.' : 'Clipboard unavailable — use Export .panel.yaml.', ok ? 'ok' : 'warn');
        render();
      });
      return yaml;
    }

    /** Copy the panel YAML and say where it goes. The app stays offline, so it never opens GitHub itself. */
    function shareToGithub() {
      writeClipboardText(exportYaml(), function (copied) {
        setStatus(
          (copied ? 'Panel YAML copied. ' : 'Export .panel.yaml first. ') +
            'On GitHub: New issue \u2192 Submit a synth you built, then paste.',
          copied ? 'ok' : 'info'
        );
        render();
      });
    }

    function renderTraceOverlayHtml() {
      if (!isAllowedTraceSrc(traceState.dataUrl)) return '';
      var op = clampTraceOpacity(traceState.opacity);
      var sc = clampInt(traceState.scale, 50, 200);
      var ox = clampInt(traceState.offsetX, -2000, 2000);
      var oy = clampInt(traceState.offsetY, -2000, 2000);
      var imgStyle =
        'position:absolute;top:50%;left:50%;width:' + sc + '%;height:auto;max-width:none;' +
        'transform:translate(calc(-50% + ' + ox + 'px),calc(-50% + ' + oy + 'px));' +
        'pointer-events:none;user-select:none;';
      return '<div class="sm-pe-trace-layer" data-sm-pe-trace-overlay="1" aria-hidden="true" style="opacity:' + op + ';">' +
        '<img alt="" src="' + esc(traceState.dataUrl) + '" style="' + imgStyle + '" />' +
        '</div>';
    }

    function renderSectionCanvasHtml(sec, path, flatIdx) {
      var secKey = path.join('.');
      var isSecSel = path.join('.') === selectedSectionPath.join('.');
      var isTabGroup = (sec.type || 'section') === 'tab_group';
      var cols = clampInt((sec.grid && sec.grid.cols) || 4, 1, 24);
      var rows = clampInt((sec.grid && sec.grid.rows) || 1, 1, 24);
      var controls = Array.isArray(sec.controls) ? sec.controls : [];

      var headHtml =
        '<div class="sm-pe-sec-head">' +
          '<button type="button" class="sm-btn sm-btn-ghost sm-pe-sec-sel-btn' + (isSecSel ? ' is-active' : '') + '" data-sm-pe-sel-sec="' + esc(secKey) + '">' +
            esc(sec.title || sec.id || ('Section ' + (flatIdx + 1))) +
            ' <span class="sm-mono">(' + (isTabGroup ? 'tab_group' : (cols + '×' + rows)) + ')</span>' +
          '</button>' +
        '</div>';

      if (isTabGroup) {
        return '<div class="sm-pe-sec sm-pe-sec-tabgroup' + (isSecSel ? ' is-selected' : '') + '" style="grid-column:span ' + clampInt(sec.colSpan || 4, 1, 12) + ';">' + headHtml +
          '<div class="sm-pe-tabgroup-note">Tab group (' + ((sec.tabs && sec.tabs.length) || 0) + ' tabs) — edit child sections below.</div></div>';
      }

      var occ = getOccupiedMap(controls, -1);
      var gridStyle = 'display:grid;grid-template-columns:repeat(' + cols + ',minmax(0,1fr));grid-gap:6px;';
      var cellsHtml = '';

      /* Render placed controls */
      for (var ci = 0; ci < controls.length; ci++) {
        var c = controls[ci];
        if (!c) continue;
        var cw = clampInt(c.colSpan || 1, 1, 24);
        var ch = clampInt(c.rowSpan || 1, 1, 24);
        var posStyle = '';
        if (typeof c.col === 'number' && isFinite(c.col) && typeof c.row === 'number' && isFinite(c.row)) {
          posStyle = 'grid-column:' + clampInt(c.col, 1, 24) + ' / span ' + cw + ';grid-row:' + clampInt(c.row, 1, 24) + ' / span ' + ch + ';';
        }
        var isCtrlSel = isSecSel && selectedControlIdx === ci;
        cellsHtml +=
          '<button type="button" draggable="true" class="sm-btn sm-pe-ctrl-tile' + (isCtrlSel ? ' is-active' : '') + '" ' +
            'style="' + posStyle + '" ' +
            'data-sm-pe-ctrl="' + esc(secKey + ':' + ci) + '" ' +
            'data-sm-pe-drag-ctrl="' + esc(secKey + ':' + ci) + '">' +
            '<span class="sm-pe-ctrl-type">' + esc(c.type + (c.style ? (':' + c.style) : '')) + '</span>' +
            '<strong class="sm-pe-ctrl-label">' + esc(c.label || c.text || c.param || c.type) + '</strong>' +
            (c.param ? '<span class="sm-pe-ctrl-param sm-mono">' + esc(c.param) + '</span>' : '') +
          '</button>';
      }

      /* Render empty snap cells for drop targets & tap placement */
      for (var r = 1; r <= rows; r++) {
        for (var x = 1; x <= cols; x++) {
          if (occ[x + ',' + r] !== undefined) continue;
          var dropCls = '';
          if (hoverCell && hoverCell.secKey === secKey && hoverCell.col === x && hoverCell.row === r) {
            dropCls = hoverCell.valid ? ' is-drop-ok' : ' is-drop-bad';
          }
          cellsHtml +=
            '<div class="sm-pe-empty-cell' + dropCls + '" ' +
              'style="grid-column:' + x + ';grid-row:' + r + ';" ' +
              'data-sm-pe-cell="' + esc(secKey + ':' + x + ':' + r) + '" ' +
              'aria-label="Empty cell column ' + x + ' row ' + r + '">' +
              '<span class="sm-pe-cell-coord sm-mono">' + x + ',' + r + '</span>' +
            '</div>';
        }
      }

      return '<div class="sm-pe-sec' + (isSecSel ? ' is-selected' : '') + '" style="grid-column:span ' + clampInt(sec.colSpan || 4, 1, 12) + ';">' +
        headHtml +
        '<div class="sm-pe-sec-grid" style="' + gridStyle + '">' + cellsHtml + '</div>' +
      '</div>';
    }

    function renderInspectorHtml(synth) {
      var sec = ensureSelectedSectionValid();
      if (!sec) {
        return '<div class="sm-pe-inspector"><p class="sm-wb-sub">No section selected.</p></div>';
      }
      var isTabGroup = (sec.type || 'section') === 'tab_group';
      var ctrl = (!isTabGroup && Array.isArray(sec.controls) && sec.controls[selectedControlIdx]) ? sec.controls[selectedControlIdx] : null;
      var html = '<aside class="sm-pe-inspector" aria-label="Inspector">';

      if (ctrl) {
        var styles = STYLES_BY_TYPE[ctrl.type] || [];
        var allParams = collectSynthParamList(synth, storeRef);
        var q = paramSearch.toLowerCase();
        var filteredParams = [];
        for (var pi = 0; pi < allParams.length; pi++) {
          if (!q || allParams[pi].id.toLowerCase().indexOf(q) !== -1 || allParams[pi].label.toLowerCase().indexOf(q) !== -1) {
            filteredParams.push(allParams[pi]);
          }
        }
        var typeOpts = '';
        for (var ti = 0; ti < PALETTE_TYPES.length; ti++) {
          var pt = PALETTE_TYPES[ti].type;
          typeOpts += '<option value="' + esc(pt) + '"' + (pt === ctrl.type ? ' selected' : '') + '>' + esc(pt) + '</option>';
        }
        var styleOpts = '';
        for (var si = 0; si < styles.length; si++) {
          styleOpts += '<option value="' + esc(styles[si]) + '"' + (styles[si] === ctrl.style ? ' selected' : '') + '>' + esc(styles[si]) + '</option>';
        }
        var paramOpts = '<option value="">— None —</option>';
        for (var fi = 0; fi < filteredParams.length; fi++) {
          var fp = filteredParams[fi];
          paramOpts += '<option value="' + esc(fp.id) + '"' + (fp.id === ctrl.param ? ' selected' : '') + '>' + esc(fp.id + ' (' + fp.label + ')') + '</option>';
        }

        html += '<div class="sm-pe-insp-group">';
        html += '<div class="sm-pe-insp-title">Control Inspector</div>';
        html += '<label class="sm-pe-field"><span>Type</span><select class="sm-select" data-sm-pe-c-field="type">' + typeOpts + '</select></label>';
        html += '<label class="sm-pe-field"><span>Style</span><select class="sm-select" data-sm-pe-c-field="style">' + styleOpts + '</select></label>';
        html += '<label class="sm-pe-field"><span>Label</span><input type="text" class="sm-text-input" data-sm-pe-c-field="label" value="' + esc(ctrl.label || '') + '" /></label>';
        html += '<label class="sm-pe-field"><span>Sub-Label</span><input type="text" class="sm-text-input" data-sm-pe-c-field="subLabel" value="' + esc(ctrl.subLabel || '') + '" /></label>';
        html += '<label class="sm-pe-field"><span>Search Param</span><input type="search" class="sm-text-input" data-sm-pe-param-search="1" value="' + esc(paramSearch) + '" placeholder="Filter params…" /></label>';
        html += '<label class="sm-pe-field"><span>Param</span><select class="sm-select" data-sm-pe-c-field="param">' + paramOpts + '</select></label>';

        if (ctrl.type === 'wheel' && (ctrl.style === 'xy_pad' || ctrl.style === 'joystick')) {
          var yOpts = '<option value="">— None —</option>';
          for (var yi = 0; yi < filteredParams.length; yi++) {
            var yp = filteredParams[yi];
            yOpts += '<option value="' + esc(yp.id) + '"' + (yp.id === ctrl.paramY ? ' selected' : '') + '>' + esc(yp.id) + '</option>';
          }
          html += '<label class="sm-pe-field"><span>Param Y</span><select class="sm-select" data-sm-pe-c-field="paramY">' + yOpts + '</select></label>';
          html += '<label class="sm-pe-field"><span>Spring Return</span><input type="checkbox" class="sm-check-box" data-sm-pe-c-bool="springReturn"' + (ctrl.springReturn ? ' checked' : '') + ' /></label>';
        }
        if (ctrl.type === 'display') {
          var dRoles = DISPLAY_PARAM_ROLES[ctrl.style] || ['line1', 'line2'];
          var curParams = ctrl.params || {};
          for (var dri = 0; dri < dRoles.length; dri++) {
            var rName = dRoles[dri];
            html += '<label class="sm-pe-field"><span>params.' + esc(rName) + '</span><input type="text" class="sm-text-input sm-mono" data-sm-pe-c-param-role="' + esc(rName) + '" value="' + esc(curParams[rName] || '') + '" /></label>';
          }
        }
        if (ctrl.type === 'silkscreen_label' || ctrl.type === 'signal_arrow') {
          html += '<label class="sm-pe-field"><span>Text</span><input type="text" class="sm-text-input" data-sm-pe-c-field="text" value="' + esc(ctrl.text || '') + '" /></label>';
        }
        if (ctrl.type === 'button' || ctrl.type === 'led_indicator') {
          var lcOpts = '';
          var lcs = ['accent', 'green', 'amber', 'red'];
          for (var lci = 0; lci < lcs.length; lci++) {
            lcOpts += '<option value="' + lcs[lci] + '"' + (ctrl.ledColor === lcs[lci] ? ' selected' : '') + '>' + lcs[lci] + '</option>';
          }
          html += '<label class="sm-pe-field"><span>LED Color</span><select class="sm-select" data-sm-pe-c-field="ledColor">' + lcOpts + '</select></label>';
        }

        html += '<div class="sm-pe-row-2">';
        html += '<label class="sm-pe-field"><span>Col</span><input type="number" min="1" max="24" class="sm-text-input" data-sm-pe-c-num="col" value="' + esc(ctrl.col || 1) + '" /></label>';
        html += '<label class="sm-pe-field"><span>Row</span><input type="number" min="1" max="24" class="sm-text-input" data-sm-pe-c-num="row" value="' + esc(ctrl.row || 1) + '" /></label>';
        html += '<label class="sm-pe-field"><span>ColSpan</span><input type="number" min="1" max="24" class="sm-text-input" data-sm-pe-c-num="colSpan" value="' + esc(ctrl.colSpan || 1) + '" /></label>';
        html += '<label class="sm-pe-field"><span>RowSpan</span><input type="number" min="1" max="24" class="sm-text-input" data-sm-pe-c-num="rowSpan" value="' + esc(ctrl.rowSpan || 1) + '" /></label>';
        html += '</div>';

        html += '<div class="sm-pe-nudge-pad" role="group" aria-label="Nudge control">';
        html += '<button type="button" class="sm-btn sm-btn-icon" data-sm-pe-nudge="left" aria-label="Nudge Left">' + Dom.iconSvg('arrow-left') + '</button>';
        html += '<button type="button" class="sm-btn sm-btn-icon" data-sm-pe-nudge="up" aria-label="Nudge Up">' + Dom.iconSvg('arrow-up') + '</button>';
        html += '<button type="button" class="sm-btn sm-btn-icon" data-sm-pe-nudge="down" aria-label="Nudge Down">' + Dom.iconSvg('arrow-down') + '</button>';
        html += '<button type="button" class="sm-btn sm-btn-icon" data-sm-pe-nudge="right" aria-label="Nudge Right">' + Dom.iconSvg('arrow-right') + '</button>';
        html += '</div>';

        html += '<div class="sm-pe-actions">';
        if (ctrl.param && storeRef && typeof storeRef.armControllerLearnForParam === 'function') {
          var isArmedParam = typeof storeRef.isLearnMode === 'function' &&
            storeRef.isLearnMode() &&
            typeof storeRef.getLearnTargetParamId === 'function' &&
            storeRef.getLearnTargetParamId() === ctrl.param;
          html += '<button type="button" class="sm-btn' + (isArmedParam ? ' sm-btn-primary' : '') + '" data-sm-pe-learn-param="' + esc(ctrl.param) + '">' +
            (isArmedParam ? 'Listening…' : 'Learn Knob') +
            '</button>';
        }
        html += '<button type="button" class="sm-btn" data-sm-pe-dup-ctrl="1">Duplicate</button>';
        html += '<button type="button" class="sm-btn" data-sm-pe-del-ctrl="1">Delete</button>';
        html += '</div>';
        html += '</div>';
      }

      /* Section Inspector */
      html += '<div class="sm-pe-insp-group">';
      html += '<div class="sm-pe-insp-title">' + (isTabGroup ? 'Tab Group Inspector' : 'Section Inspector') + '</div>';
      html += '<label class="sm-pe-field"><span>Title</span><input type="text" class="sm-text-input" data-sm-pe-s-field="title" value="' + esc(sec.title || '') + '" /></label>';
      var accOpts = '';
      var accs = ['tone', 'mod', 'space', 'neutral'];
      for (var ai = 0; ai < accs.length; ai++) {
        accOpts += '<option value="' + accs[ai] + '"' + ((sec.accent || 'neutral') === accs[ai] ? ' selected' : '') + '>' + accs[ai] + '</option>';
      }
      html += '<label class="sm-pe-field"><span>Accent</span><select class="sm-select" data-sm-pe-s-field="accent">' + accOpts + '</select></label>';
      html += '<div class="sm-pe-row-2">';
      html += '<label class="sm-pe-field"><span>ColSpan</span><input type="number" min="1" max="24" class="sm-text-input" data-sm-pe-s-num="colSpan" value="' + esc(sec.colSpan || 4) + '" /></label>';
      html += '<label class="sm-pe-field"><span>RowSpan</span><input type="number" min="1" max="12" class="sm-text-input" data-sm-pe-s-num="rowSpan" value="' + esc(sec.rowSpan || 1) + '" /></label>';
      if (!isTabGroup) {
        html += '<label class="sm-pe-field"><span>Grid Cols</span><input type="number" min="1" max="24" class="sm-text-input" data-sm-pe-s-num="gridCols" value="' + esc((sec.grid && sec.grid.cols) || 4) + '" /></label>';
        html += '<label class="sm-pe-field"><span>Grid Rows</span><input type="number" min="1" max="24" class="sm-text-input" data-sm-pe-s-num="gridRows" value="' + esc((sec.grid && sec.grid.rows) || 1) + '" /></label>';
      }
      html += '</div>';
      html += '<label class="sm-pe-field"><span>Collapsible</span><input type="checkbox" class="sm-check-box" data-sm-pe-s-bool="collapsible"' + (sec.collapsible ? ' checked' : '') + ' /></label>';
      html += '<div class="sm-pe-actions">';
      if (selectedSectionPath.length === 1) {
        html += '<button type="button" class="sm-btn" data-sm-pe-move-sec="-1">Move Left</button>';
        html += '<button type="button" class="sm-btn" data-sm-pe-move-sec="1">Move Right</button>';
      }
      if (isTabGroup) {
        html += '<button type="button" class="sm-btn" data-sm-pe-add-tab="1">+ Add Tab</button>';
      } else {
        html += '<button type="button" class="sm-btn" data-sm-pe-quick-add="knob">+ Add Control</button>';
      }
      html += '<button type="button" class="sm-btn" data-sm-pe-del-sec="1">Delete Section</button>';
      html += '</div>';
      html += '</div>';

      html += '</aside>';
      return html;
    }

    function viewportWidthStyle() {
      if (viewportMode === 'tablet') return 'max-width:1024px;margin:0 auto;';
      if (viewportMode === 'compact') return 'max-width:768px;margin:0 auto;';
      return 'max-width:1440px;margin:0 auto;';
    }

    function render() {
      if (!containerEl || !workingPanel) return;
      var synth = getSynth();
      var report = (SM.Panels && typeof SM.Panels.validatePanel === 'function')
        ? SM.Panels.validatePanel(workingPanel, storeRef || synth)
        : { valid: true, errors: [], warnings: [], coverage: { mapped_params: 0, total_params: 0, percent: 0 } };
      var activeSkin = previewSkin || (storeRef && storeRef.getTheme ? storeRef.getTheme() : 'hardware');

      var paletteHtml = '';
      for (var p = 0; p < PALETTE_TYPES.length; p++) {
        var pt = PALETTE_TYPES[p];
        paletteHtml += '<button type="button" draggable="true" class="sm-btn sm-pe-palette-chip" data-sm-pe-palette="' + esc(pt.type) + '" title="Drag onto empty cell or tap to add">' + esc(pt.label) + '</button>';
      }

      var flat = collectSectionsFlat(workingPanel);
      var canvasSectionsHtml = '';
      for (var s = 0; s < flat.length; s++) {
        canvasSectionsHtml += renderSectionCanvasHtml(flat[s].section, flat[s].path, s);
      }

      var traceDrawerHtml = '';
      if (tracePanelOpen) {
        traceDrawerHtml =
          '<div class="sm-pe-trace-drawer" data-sm-pe-trace-drawer="1">' +
            '<span class="sm-pe-insp-title">Trace Photo (Volatile Memory Only — Never Saved)</span>' +
            '<input type="file" accept="image/png,image/jpeg,image/webp,image/gif" data-sm-pe-trace-file="1" />' +
            '<label>Opacity <input type="range" min="0" max="80" value="' + Math.round(traceState.opacity * 100) + '" data-sm-pe-trace-opacity="1" /></label>' +
            '<label>Scale <input type="range" min="50" max="200" value="' + traceState.scale + '" data-sm-pe-trace-scale="1" /></label>' +
            '<label>X <input type="number" class="sm-text-input" style="width:68px;" value="' + traceState.offsetX + '" data-sm-pe-trace-x="1" /></label>' +
            '<label>Y <input type="number" class="sm-text-input" style="width:68px;" value="' + traceState.offsetY + '" data-sm-pe-trace-y="1" /></label>' +
            '<button type="button" class="sm-btn" data-sm-pe-trace-clear="1">Clear Trace</button>' +
          '</div>';
      }

      var importDrawerHtml = '';
      if (importOpen) {
        importDrawerHtml =
          '<div class="sm-pe-import-drawer">' +
            '<textarea class="sm-text-input" data-sm-pe-import-text="1" style="width:100%;min-height:140px;font-family:var(--sm-font-mono);" placeholder="Paste .panel.yaml or .panel.json…">' + esc(importText) + '</textarea>' +
            '<div class="sm-pe-actions">' +
              '<button type="button" class="sm-btn sm-btn-primary" data-sm-pe-import-apply="1">Load Blueprint</button>' +
              '<button type="button" class="sm-btn" data-sm-pe-import-close="1">Close</button>' +
            '</div>' +
          '</div>';
      }

      var html =
        '<div class="sm-pe-shell" data-sm-panel-editor="1" data-theme="' + esc(activeSkin) + '">' +
          '<div class="sm-pe-toolbar" role="toolbar" aria-label="Panel Editor Toolbar">' +
            '<div class="sm-pe-tb-group">' +
              '<button type="button" class="sm-btn" data-sm-pe-action="blank">+ Blank Panel</button>' +
              '<button type="button" class="sm-btn" data-sm-pe-action="dup_panel">Duplicate</button>' +
              '<button type="button" class="sm-btn" data-sm-pe-action="import_toggle">Import YAML</button>' +
              '<button type="button" class="sm-btn" data-sm-pe-action="add_section">+ Section</button>' +
              '<button type="button" class="sm-btn" data-sm-pe-action="undo"' + (undoStack.length ? '' : ' disabled') + '>Undo (' + undoStack.length + ')</button>' +
              '<button type="button" class="sm-btn" data-sm-pe-action="redo"' + (redoStack.length ? '' : ' disabled') + '>Redo</button>' +
            '</div>' +
            '<div class="sm-pe-tb-group">' +
              '<div class="sm-seg" role="group" aria-label="Viewport simulator">' +
                '<button type="button" class="sm-seg-btn' + (viewportMode === 'desktop' ? ' is-active' : '') + '" data-sm-pe-vp="desktop">Desktop 1440</button>' +
                '<button type="button" class="sm-seg-btn' + (viewportMode === 'tablet' ? ' is-active' : '') + '" data-sm-pe-vp="tablet">iPad 1024</button>' +
                '<button type="button" class="sm-seg-btn' + (viewportMode === 'compact' ? ' is-active' : '') + '" data-sm-pe-vp="compact">Compact 768</button>' +
              '</div>' +
              '<select class="sm-select" data-sm-pe-skin="1" aria-label="Preview skin">' +
                '<option value="hardware"' + (activeSkin === 'hardware' ? ' selected' : '') + '>Hardware</option>' +
                '<option value="metal"' + (activeSkin === 'metal' ? ' selected' : '') + '>Metal</option>' +
                '<option value="vector"' + (activeSkin === 'vector' ? ' selected' : '') + '>Vector</option>' +
              '</select>' +
              '<button type="button" class="sm-btn" data-sm-pe-action="trace_toggle">Trace Photo</button>' +
            '</div>' +
            '<div class="sm-pe-tb-group">' +
              '<span class="sm-status ' + (report.valid ? 'is-ok' : 'is-warn') + '" data-sm-pe-val-badge="1">' +
                '<span class="sm-led" aria-hidden="true"></span>' +
                (report.valid ? ('Valid · ' + report.coverage.mapped_params + '/' + report.coverage.total_params) : (report.errors.length + ' Error(s)')) +
              '</span>' +
              '<button type="button" class="sm-btn" data-sm-pe-action="copy_yaml">Copy YAML</button>' +
              '<button type="button" class="sm-btn" data-sm-pe-action="export_yaml">Export .panel.yaml</button>' +
              (storeRef && typeof storeRef.applyControllerMapToHub === 'function'
                ? '<button type="button" class="sm-btn" data-sm-pe-action="apply_controller_map">Apply Map to Hub</button>'
                : '') +
              (storeRef && typeof storeRef.exportControllerMapYaml === 'function'
                ? '<button type="button" class="sm-btn" data-sm-pe-action="export_controller_map">Export .map.yaml</button>'
                : '') +
              '<button type="button" class="sm-btn" data-sm-pe-action="share_github">Share to GitHub</button>' +
              '<button type="button" class="sm-btn" data-sm-pe-action="reset">Reset to Official</button>' +
              '<button type="button" class="sm-btn" data-sm-pe-action="cancel">Cancel</button>' +
              '<button type="button" class="sm-btn sm-btn-primary" data-sm-pe-action="save">Save &amp; Done</button>' +
            '</div>' +
          '</div>' +
          (statusMsg ? ('<div class="sm-pe-status is-' + esc(statusKind) + '">' + esc(statusMsg) + '</div>') : '') +
          traceDrawerHtml +
          importDrawerHtml +
          '<div class="sm-pe-palette" role="group" aria-label="Control Palette">' + paletteHtml + '</div>' +
          '<div class="sm-pe-workspace">' +
            '<div class="sm-pe-canvas-wrap" style="' + viewportWidthStyle() + 'position:relative;">' +
              renderTraceOverlayHtml() +
              '<div class="sm-pe-canvas" style="display:grid;grid-template-columns:repeat(12,minmax(0,1fr));grid-gap:10px;position:relative;z-index:1;">' +
                canvasSectionsHtml +
              '</div>' +
            '</div>' +
            renderInspectorHtml(synth) +
          '</div>' +
        '</div>';

      containerEl.innerHTML = html;
      bindEvents();
    }

    function parseSecPath(str) {
      var parts = String(str || '').split('.');
      var out = [];
      for (var i = 0; i < parts.length; i++) {
        out.push(parseInt(parts[i], 10));
      }
      return out;
    }

    function bindEvents() {
      if (!containerEl) return;

      var actBtns = containerEl.querySelectorAll('[data-sm-pe-action]');
      for (var i = 0; i < actBtns.length; i++) {
        actBtns[i].addEventListener('click', function () {
          var act = this.getAttribute('data-sm-pe-action');
          if (act === 'blank') newBlankPanel();
          else if (act === 'dup_panel') duplicatePanel();
          else if (act === 'import_toggle') { importOpen = !importOpen; render(); }
          else if (act === 'add_section') addSection(false);
          else if (act === 'undo') undo();
          else if (act === 'redo') redo();
          else if (act === 'trace_toggle') { tracePanelOpen = !tracePanelOpen; render(); }
          else if (act === 'copy_yaml') copyYamlToClipboard();
          else if (act === 'export_yaml') triggerDownloadYaml();
          else if (act === 'apply_controller_map') {
            if (storeRef && typeof storeRef.applyControllerMapToHub === 'function') {
              var applyRes = storeRef.applyControllerMapToHub();
              if (applyRes && typeof applyRes.then === 'function') {
                applyRes.then(function (resolved) {
                  if (resolved && resolved.ok) {
                    setStatus('Applied controller map (' + (resolved.map_id || '') + ') to live Hub.', 'ok');
                  } else {
                    setStatus((resolved && (resolved.error || resolved.detail)) || 'Controller map apply unavailable.', 'warn');
                  }
                  render();
                });
              } else {
                setStatus((applyRes && (applyRes.detail || applyRes.error)) || 'Connect Desktop Hub to apply controller map live.', 'info');
                render();
              }
            }
          } else if (act === 'export_controller_map') {
            if (storeRef && typeof storeRef.exportControllerMapYaml === 'function') {
              var mapRes = storeRef.exportControllerMapYaml();
              setStatus('Exported controller map (' + (mapRes && mapRes.filename ? mapRes.filename : '.map.yaml') + ').', 'info');
              render();
            }
          } else if (act === 'share_github') {
            shareToGithub();
          } else if (act === 'reset') resetToOfficial();
          else if (act === 'cancel') {
            if (typeof o.onExit === 'function') o.onExit();
          } else if (act === 'save') savePanel();
        });
      }

      var vpBtns = containerEl.querySelectorAll('[data-sm-pe-vp]');
      for (var vi = 0; vi < vpBtns.length; vi++) {
        vpBtns[vi].addEventListener('click', function () {
          viewportMode = this.getAttribute('data-sm-pe-vp') || 'desktop';
          render();
        });
      }

      var skinSel = containerEl.querySelector('[data-sm-pe-skin]');
      if (skinSel) {
        skinSel.addEventListener('change', function () {
          previewSkin = this.value;
          render();
        });
      }

      function findDropCellAtPoint(clientX, clientY) {
        if (typeof document === 'undefined' || typeof document.elementFromPoint !== 'function') return null;
        var el = document.elementFromPoint(clientX, clientY);
        while (el && el !== containerEl) {
          if (el.getAttribute && el.getAttribute('data-sm-pe-cell')) {
            return el.getAttribute('data-sm-pe-cell');
          }
          el = el.parentNode;
        }
        return null;
      }

      function beginTouchDrag(startEv, payload) {
        if (!startEv || !startEv.touches || !startEv.touches.length || typeof window === 'undefined' || typeof window.addEventListener !== 'function') {
          return;
        }
        if (activeTouchDragCleanup) activeTouchDragCleanup();
        var startX = startEv.touches[0].clientX;
        var startY = startEv.touches[0].clientY;
        var draggingTouch = false;
        var lastCellAttr = '';

        var onTouchMove = function (mv) {
          if (!mv || !mv.touches || !mv.touches.length) return;
          var cx = mv.touches[0].clientX;
          var cy = mv.touches[0].clientY;
          if (!draggingTouch && Math.abs(cx - startX) + Math.abs(cy - startY) >= 10) {
            draggingTouch = true;
            dragPayload = payload;
          }
          if (draggingTouch) {
            mv.preventDefault();
            var cellAttr = findDropCellAtPoint(cx, cy);
            lastCellAttr = cellAttr || '';
          }
        };

        var cleanupTouch = function () {
          window.removeEventListener('touchmove', onTouchMove);
          window.removeEventListener('touchend', onTouchEnd);
          window.removeEventListener('touchcancel', onTouchCancel);
          activeTouchDragCleanup = null;
        };

        var onTouchEnd = function (endEv) {
          var finalAttr = lastCellAttr;
          if (draggingTouch && endEv && endEv.changedTouches && endEv.changedTouches.length) {
            var hit = findDropCellAtPoint(endEv.changedTouches[0].clientX, endEv.changedTouches[0].clientY);
            if (hit) finalAttr = hit;
          }
          cleanupTouch();
          if (draggingTouch && finalAttr && dragPayload) {
            if (endEv && typeof endEv.preventDefault === 'function') endEv.preventDefault();
            var raw = String(finalAttr).split(':');
            var targetPath = parseSecPath(raw[0]);
            var tc = parseInt(raw[1], 10);
            var tr = parseInt(raw[2], 10);
            if (dragPayload.kind === 'palette') {
              addControlToSection(targetPath, dragPayload.type, tc, tr);
            } else if (dragPayload.kind === 'control') {
              moveControl(dragPayload.secPath, dragPayload.ctrlIdx, tc, tr);
            }
          }
          dragPayload = null;
          hoverCell = null;
        };

        var onTouchCancel = function () {
          cleanupTouch();
          dragPayload = null;
          hoverCell = null;
        };

        activeTouchDragCleanup = cleanupTouch;
        window.addEventListener('touchmove', onTouchMove, { passive: false });
        window.addEventListener('touchend', onTouchEnd);
        window.addEventListener('touchcancel', onTouchCancel);
      }

      /* Palette click (iPad 1-tap add), desktop drag & Safari-12 touch-drag */
      var palBtns = containerEl.querySelectorAll('[data-sm-pe-palette]');
      for (var pi = 0; pi < palBtns.length; pi++) {
        palBtns[pi].addEventListener('click', function () {
          addControlToSection(selectedSectionPath, this.getAttribute('data-sm-pe-palette'));
        });
        palBtns[pi].addEventListener('dragstart', function (ev) {
          dragPayload = { kind: 'palette', type: this.getAttribute('data-sm-pe-palette') };
          if (ev.dataTransfer) { ev.dataTransfer.effectAllowed = 'copy'; }
        });
        palBtns[pi].addEventListener('touchstart', function (ev) {
          beginTouchDrag(ev, { kind: 'palette', type: this.getAttribute('data-sm-pe-palette') });
        }, { passive: true });
      }

      /* Section select */
      var secBtns = containerEl.querySelectorAll('[data-sm-pe-sel-sec]');
      for (var sb = 0; sb < secBtns.length; sb++) {
        secBtns[sb].addEventListener('click', function () {
          selectedSectionPath = parseSecPath(this.getAttribute('data-sm-pe-sel-sec'));
          selectedControlIdx = -1;
          render();
        });
      }

      /* Control select, desktop drag & Safari-12 touch-drag */
      var ctrlTiles = containerEl.querySelectorAll('[data-sm-pe-ctrl]');
      for (var ct = 0; ct < ctrlTiles.length; ct++) {
        ctrlTiles[ct].addEventListener('click', function () {
          var raw = String(this.getAttribute('data-sm-pe-ctrl') || '').split(':');
          selectedSectionPath = parseSecPath(raw[0]);
          selectedControlIdx = parseInt(raw[1], 10);
          render();
        });
        ctrlTiles[ct].addEventListener('dragstart', function (ev) {
          var raw = String(this.getAttribute('data-sm-pe-drag-ctrl') || '').split(':');
          dragPayload = { kind: 'control', secPath: parseSecPath(raw[0]), ctrlIdx: parseInt(raw[1], 10) };
          if (ev.dataTransfer) { ev.dataTransfer.effectAllowed = 'move'; }
        });
        ctrlTiles[ct].addEventListener('touchstart', function (ev) {
          var raw = String(this.getAttribute('data-sm-pe-drag-ctrl') || '').split(':');
          beginTouchDrag(ev, { kind: 'control', secPath: parseSecPath(raw[0]), ctrlIdx: parseInt(raw[1], 10) });
        }, { passive: true });
      }

      /* Empty cell drop targets */
      var emptyCells = containerEl.querySelectorAll('[data-sm-pe-cell]');
      for (var ec = 0; ec < emptyCells.length; ec++) {
        emptyCells[ec].addEventListener('dragover', function (ev) {
          if (!dragPayload) return;
          ev.preventDefault();
          var raw = String(this.getAttribute('data-sm-pe-cell') || '').split(':');
          hoverCell = { secKey: raw[0], col: parseInt(raw[1], 10), row: parseInt(raw[2], 10), valid: true };
        });
        emptyCells[ec].addEventListener('drop', function (ev) {
          ev.preventDefault();
          if (!dragPayload) return;
          var raw = String(this.getAttribute('data-sm-pe-cell') || '').split(':');
          var targetPath = parseSecPath(raw[0]);
          var tc = parseInt(raw[1], 10);
          var tr = parseInt(raw[2], 10);
          if (dragPayload.kind === 'palette') {
            addControlToSection(targetPath, dragPayload.type, tc, tr);
          } else if (dragPayload.kind === 'control') {
            moveControl(dragPayload.secPath, dragPayload.ctrlIdx, tc, tr);
          }
          dragPayload = null;
          hoverCell = null;
        });
      }

      /* Inspector fields */
      var cFields = containerEl.querySelectorAll('[data-sm-pe-c-field]');
      for (var cf = 0; cf < cFields.length; cf++) {
        cFields[cf].addEventListener('change', function () {
          var p = {};
          p[this.getAttribute('data-sm-pe-c-field')] = this.value;
          updateControl(p);
        });
      }
      var cNums = containerEl.querySelectorAll('[data-sm-pe-c-num]');
      for (var cn = 0; cn < cNums.length; cn++) {
        cNums[cn].addEventListener('change', function () {
          var key = this.getAttribute('data-sm-pe-c-num');
          var val = clampInt(this.value, 1, 24);
          var p = {};
          p[key] = val;
          updateControl(p);
        });
      }
      var cBools = containerEl.querySelectorAll('[data-sm-pe-c-bool]');
      for (var cb = 0; cb < cBools.length; cb++) {
        cBools[cb].addEventListener('change', function () {
          var p = {};
          p[this.getAttribute('data-sm-pe-c-bool')] = Boolean(this.checked);
          updateControl(p);
        });
      }
      var cRoles = containerEl.querySelectorAll('[data-sm-pe-c-param-role]');
      for (var cr = 0; cr < cRoles.length; cr++) {
        cRoles[cr].addEventListener('change', function () {
          var sec = getSectionByPath(workingPanel, selectedSectionPath);
          var ctrl = sec && sec.controls && sec.controls[selectedControlIdx];
          if (!ctrl) return;
          var nextMap = deepClone(ctrl.params || {});
          nextMap[this.getAttribute('data-sm-pe-c-param-role')] = this.value;
          updateControl({ params: nextMap });
        });
      }

      var searchEl = containerEl.querySelector('[data-sm-pe-param-search]');
      if (searchEl) {
        searchEl.addEventListener('input', function () {
          var selStart = typeof this.selectionStart === 'number' ? this.selectionStart : null;
          var selEnd = typeof this.selectionEnd === 'number' ? this.selectionEnd : null;
          paramSearch = this.value;
          render();
          var nextSearchEl = containerEl && containerEl.querySelector('[data-sm-pe-param-search]');
          if (nextSearchEl && typeof nextSearchEl.focus === 'function') {
            nextSearchEl.focus();
            if (selStart !== null && typeof nextSearchEl.setSelectionRange === 'function') {
              try {
                nextSearchEl.setSelectionRange(selStart, selEnd !== null ? selEnd : selStart);
              } catch (selErr) { /* ignore non-selectable input types */ }
            }
          }
        });
      }

      var nudgeBtns = containerEl.querySelectorAll('[data-sm-pe-nudge]');
      for (var nb = 0; nb < nudgeBtns.length; nb++) {
        nudgeBtns[nb].addEventListener('click', function () {
          nudgeControl(this.getAttribute('data-sm-pe-nudge'));
        });
      }

      var learnParamBtn = containerEl.querySelector('[data-sm-pe-learn-param]');
      if (learnParamBtn) {
        learnParamBtn.addEventListener('click', function () {
          var targetParam = this.getAttribute('data-sm-pe-learn-param');
          if (targetParam && storeRef && typeof storeRef.armControllerLearnForParam === 'function') {
            storeRef.armControllerLearnForParam(targetParam);
            setStatus('Armed physical MIDI Learn for "' + targetParam + '" — move a hardware knob.', 'info');
            render();
          }
        });
      }
      var dupCtrl = containerEl.querySelector('[data-sm-pe-dup-ctrl]');
      if (dupCtrl) dupCtrl.addEventListener('click', duplicateControl);
      var delCtrl = containerEl.querySelector('[data-sm-pe-del-ctrl]');
      if (delCtrl) delCtrl.addEventListener('click', deleteControl);

      /* Section Inspector fields */
      var sFields = containerEl.querySelectorAll('[data-sm-pe-s-field]');
      for (var sf = 0; sf < sFields.length; sf++) {
        sFields[sf].addEventListener('change', function () {
          var p = {};
          p[this.getAttribute('data-sm-pe-s-field')] = this.value;
          updateSection(p);
        });
      }
      var sNums = containerEl.querySelectorAll('[data-sm-pe-s-num]');
      for (var sn = 0; sn < sNums.length; sn++) {
        sNums[sn].addEventListener('change', function () {
          var p = {};
          p[this.getAttribute('data-sm-pe-s-num')] = this.value;
          updateSection(p);
        });
      }
      var sBools = containerEl.querySelectorAll('[data-sm-pe-s-bool]');
      for (var sbo = 0; sbo < sBools.length; sbo++) {
        sBools[sbo].addEventListener('change', function () {
          var p = {};
          p[this.getAttribute('data-sm-pe-s-bool')] = Boolean(this.checked);
          updateSection(p);
        });
      }
      var mvBtns = containerEl.querySelectorAll('[data-sm-pe-move-sec]');
      for (var mv = 0; mv < mvBtns.length; mv++) {
        mvBtns[mv].addEventListener('click', function () {
          moveSection(parseInt(this.getAttribute('data-sm-pe-move-sec'), 10));
        });
      }
      var addTabBtn = containerEl.querySelector('[data-sm-pe-add-tab]');
      if (addTabBtn) addTabBtn.addEventListener('click', addTabToSelectedGroup);
      var quickAddBtn = containerEl.querySelector('[data-sm-pe-quick-add]');
      if (quickAddBtn) {
        quickAddBtn.addEventListener('click', function () {
          addControlToSection(selectedSectionPath, this.getAttribute('data-sm-pe-quick-add'));
        });
      }
      var delSecBtn = containerEl.querySelector('[data-sm-pe-del-sec]');
      if (delSecBtn) delSecBtn.addEventListener('click', deleteSection);

      /* Import drawer */
      var impText = containerEl.querySelector('[data-sm-pe-import-text]');
      if (impText) impText.addEventListener('input', function () { importText = this.value; });
      var impApply = containerEl.querySelector('[data-sm-pe-import-apply]');
      if (impApply) impApply.addEventListener('click', function () { importYaml(importText); });
      var impClose = containerEl.querySelector('[data-sm-pe-import-close]');
      if (impClose) impClose.addEventListener('click', function () { importOpen = false; render(); });

      /* Volatile Trace Photo controls (strictly closure-private!) */
      var tFile = containerEl.querySelector('[data-sm-pe-trace-file]');
      if (tFile) {
        tFile.addEventListener('change', function () {
          var file = this.files && this.files[0];
          if (!file) return;
          var mime = String(file.type || '').toLowerCase();
          if (!Object.prototype.hasOwnProperty.call(ALLOWED_TRACE_MIMES, mime)) {
            setStatus('Trace photo rejected: only PNG, JPEG, WebP, or GIF images are allowed (SVG is blocked).', 'warn');
            render();
            return;
          }
          if (typeof file.size === 'number' && file.size > MAX_TRACE_BYTES) {
            setStatus('Trace photo rejected: image exceeds 15 MB size limit.', 'warn');
            render();
            return;
          }
          if (typeof URL !== 'undefined' && typeof URL.createObjectURL === 'function') {
            revokeTraceBlob();
            traceState.blobUrl = URL.createObjectURL(file);
            traceState.dataUrl = traceState.blobUrl;
            setStatus('Loaded trace photo (volatile memory only).', 'ok');
            render();
          } else if (typeof FileReader === 'function') {
            var reader = new FileReader();
            reader.onload = function () {
              var res = String(reader.result || '');
              if (!isValidTraceDataUrl(res)) {
                setStatus('Trace photo rejected: unsupported image encoding.', 'warn');
                render();
                return;
              }
              revokeTraceBlob();
              traceState.dataUrl = res;
              setStatus('Loaded trace photo (volatile memory only).', 'ok');
              render();
            };
            reader.readAsDataURL(file);
          }
        });
      }
      var tOp = containerEl.querySelector('[data-sm-pe-trace-opacity]');
      if (tOp) {
        tOp.addEventListener('input', function () {
          traceState.opacity = clampInt(this.value, 0, 80) / 100;
          var ov = containerEl.querySelector('[data-sm-pe-trace-overlay]');
          if (ov) ov.style.opacity = String(traceState.opacity);
        });
      }
      var tSc = containerEl.querySelector('[data-sm-pe-trace-scale]');
      if (tSc) {
        tSc.addEventListener('input', function () {
          traceState.scale = clampInt(this.value, 50, 200);
          render();
        });
      }
      var tX = containerEl.querySelector('[data-sm-pe-trace-x]');
      if (tX) tX.addEventListener('change', function () { traceState.offsetX = clampInt(parseInt(this.value, 10) || 0, -2000, 2000); render(); });
      var tY = containerEl.querySelector('[data-sm-pe-trace-y]');
      if (tY) tY.addEventListener('change', function () { traceState.offsetY = clampInt(parseInt(this.value, 10) || 0, -2000, 2000); render(); });
      var tClr = containerEl.querySelector('[data-sm-pe-trace-clear]');
      if (tClr) {
        tClr.addEventListener('click', function () {
          revokeTraceBlob();
          traceState.dataUrl = '';
          render();
        });
      }
    }

    return {
      mount: function (container, store, initialPanel) {
        containerEl = container;
        storeRef = store;
        workingPanel = stripInternalKeys(initialPanel || {});
        basePanelId = String(workingPanel.id || '');
        undoStack = [];
        redoStack = [];
        selectedSectionPath = [0];
        selectedControlIdx = -1;
        resetTraceState();
        setStatus('Editing copy of "' + (workingPanel.name || basePanelId) + '".', 'info');
        if (typeof document !== 'undefined' && typeof document.addEventListener === 'function') {
          keydownHandler = function (ev) {
            if (!ev || !(ev.metaKey || ev.ctrlKey) || ev.altKey) return;
            if (String(ev.key || '').toLowerCase() !== 'z') return;
            var tag = ev.target && ev.target.tagName ? String(ev.target.tagName).toUpperCase() : '';
            if (tag === 'INPUT' || tag === 'TEXTAREA' || tag === 'SELECT') return;
            ev.preventDefault();
            if (ev.shiftKey) redo(); else undo();
          };
          document.addEventListener('keydown', keydownHandler);
        }
        render();
      },
      isPanelEditor: true,
      unmount: function () {
        if (activeTouchDragCleanup) {
          activeTouchDragCleanup();
        }
        if (keydownHandler && typeof document !== 'undefined' && typeof document.removeEventListener === 'function') {
          document.removeEventListener('keydown', keydownHandler);
        }
        keydownHandler = null;
        resetTraceState();
        if (containerEl) containerEl.innerHTML = '';
        containerEl = null;
        storeRef = null;
        workingPanel = null;
        undoStack = [];
        redoStack = [];
      },
      getWorkingPanel: function () { return workingPanel ? deepClone(workingPanel) : null; },
      undo: undo,
      redo: redo,
      canUndo: function () { return undoStack.length > 0; },
      canRedo: function () { return redoStack.length > 0; },
      selectSection: function (path) { selectedSectionPath = path.slice(); selectedControlIdx = -1; render(); },
      selectControl: function (path, idx) { selectedSectionPath = path.slice(); selectedControlIdx = idx; render(); },
      addControlToSection: addControlToSection,
      moveControl: moveControl,
      nudgeControl: nudgeControl,
      updateControl: updateControl,
      duplicateControl: duplicateControl,
      deleteControl: deleteControl,
      updateSection: updateSection,
      addSection: addSection,
      moveSection: moveSection,
      deleteSection: deleteSection,
      addTabToSelectedGroup: addTabToSelectedGroup,
      newBlankPanel: newBlankPanel,
      duplicatePanel: duplicatePanel,
      importYaml: importYaml,
      savePanel: savePanel,
      resetToOfficial: resetToOfficial,
      exportYaml: exportYaml,
      setViewport: function (vp) { viewportMode = vp || 'desktop'; render(); },
      setPreviewSkin: function (sk) { previewSkin = sk || ''; render(); },
      setTracePhoto: function (dataUrl, opts) {
        var raw = String(dataUrl || '');
        if (!raw) {
          revokeTraceBlob();
          traceState.dataUrl = '';
          render();
          return true;
        }
        if (!isValidTraceDataUrl(raw)) {
          setStatus('Trace photo rejected: only raster PNG/JPEG/WebP/GIF base64 data URLs are allowed.', 'warn');
          render();
          return false;
        }
        revokeTraceBlob();
        traceState.dataUrl = raw;
        if (opts && typeof opts.opacity === 'number') traceState.opacity = clampTraceOpacity(opts.opacity);
        if (opts && typeof opts.scale === 'number') traceState.scale = clampInt(opts.scale, 50, 200);
        if (opts && typeof opts.offsetX === 'number') traceState.offsetX = clampInt(opts.offsetX, -2000, 2000);
        if (opts && typeof opts.offsetY === 'number') traceState.offsetY = clampInt(opts.offsetY, -2000, 2000);
        render();
        return true;
      },
      clearTracePhoto: function () { revokeTraceBlob(); traceState.dataUrl = ''; render(); },
      getTraceState: function () { return { hasImage: Boolean(traceState.dataUrl), opacity: traceState.opacity, scale: traceState.scale, offsetX: traceState.offsetX, offsetY: traceState.offsetY }; }
    };
  }

  SM.PanelEditor = {
    createEditor: createEditor,
    PALETTE_TYPES: PALETTE_TYPES.slice(),
    STYLES_BY_TYPE: STYLES_BY_TYPE
  };
})(window);
