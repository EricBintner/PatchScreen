/* Universal Declarative Faceplate Renderer (patchscreen.panel/v1)
 * Zero-Node ES2017 classic IIFE, Safari 12-safe.
 * Exports:
 *   SM.Stages.register('panel_renderer', factory)
 *   SM.Panels = { validatePanel(panelSpec, synthOrSchema), parseSimplePanelText(yamlOrJsonText) }
 */
(function (window) {
  'use strict';

  var SM = (window.PatchScreen = window.PatchScreen || {});
  var Dom = SM.Dom || {};

  SM.Stages = SM.Stages || (function () {
    var registry = {};
    return {
      register: function (id, factory) { registry[id] = factory; },
      get: function (id) { return registry[id] || null; },
      list: function () { return Object.keys(registry); }
    };
  })();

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

  function clampNum(val, min, max) {
    var n = Number(val);
    if (isNaN(n)) return min;
    if (n < min) return min;
    if (n > max) return max;
    return n;
  }

  function clampInt(val, min, max, fallback) {
    var n = Math.floor(Number(val));
    if (isNaN(n) || !isFinite(n)) return fallback;
    if (n < min) return min;
    if (n > max) return max;
    return n;
  }

  function isForbiddenKey(key) {
    return key === '__proto__' || key === 'constructor' || key === 'prototype';
  }

  function assertNoForbiddenKeys(node) {
    if (Array.isArray(node)) {
      for (var i = 0; i < node.length; i++) {
        assertNoForbiddenKeys(node[i]);
      }
      return;
    }
    if (node && typeof node === 'object') {
      var keys = Object.keys(node);
      for (var k = 0; k < keys.length; k++) {
        if (isForbiddenKey(keys[k])) {
          throw new Error('Forbidden property key: ' + keys[k]);
        }
        assertNoForbiddenKeys(node[keys[k]]);
      }
    }
  }

  function inList(val, list) {
    for (var i = 0; i < list.length; i++) {
      if (list[i] === val) return true;
    }
    return false;
  }

  function isPlainObject(v) {
    return Boolean(v && typeof v === 'object' && !Array.isArray(v));
  }

  /* ==================== Contract A Whitelists ==================== */

  var VALID_SKINS = ['hardware', 'metal', 'vector'];
  var VALID_FIDELITY = ['ai_draft', 'visual_verified', 'hardware_matched'];
  var VALID_ROLES = ['tone', 'mod', 'space', 'neutral'];
  var VALID_MODES_KNOB = ['unipolar', 'bipolar', 'stepped'];
  var VALID_MODES_FADER = ['unipolar', 'bipolar'];
  var VALID_SIZES = ['sm', 'md', 'lg'];
  var VALID_CAP_STYLES = ['bar', 'led_slit'];
  var VALID_LED_COLORS = ['accent', 'green', 'amber', 'red'];
  var VALID_DIRECTIONS = ['right', 'left', 'down', 'up'];
  var VALID_BIND_STATUS = ['online', 'two_way', 'one_way', 'dirty', 'midi_activity'];
  var VALID_ICONS = [
    'wave_saw', 'wave_sqr', 'wave_tri', 'wave_sin', 'wave_vox', 'wave_dwgs',
    'wave_noise', 'wave_sh', 'wave_ext',
    'flt_lpf24', 'flt_lpf12', 'flt_lpf', 'flt_bpf', 'flt_hpf'
  ];
  var RESERVED_META_PARAMS = [
    'meta.patch_name',
    'meta.active_param_readout',
    'meta.mod_routes'
  ];
  var VALID_CONTROL_STYLES = {
    knob: ['skirted', 'pointer', 'miniknob', 'encoder'],
    fader: ['vertical', 'horizontal', 'compact_bank'],
    selector: ['rotary_detent', 'segmented', 'led_cycle'],
    toggle: ['bat_vertical', 'rocker', 'slide_switch'],
    button: ['latching', 'momentary', 'step_key'],
    display: ['lcd_2line', 'seven_seg', 'curve_filter', 'curve_env', 'fm_algo', 'mod_matrix'],
    wheel: ['pitch_wheel', 'mod_wheel', 'xy_pad', 'joystick'],
    patch_bay: ['jack_grid', 'virtual_cords'],
    divider: ['hairline', 'groove'],
    spacer: ['empty'],
    silkscreen_label: ['plain', 'badge', 'header'],
    signal_arrow: ['inline'],
    led_indicator: ['jewel']
  };
  var VALID_JACK_KINDS = ['in', 'out'];
  var PARAM_REQUIRED_TYPES = ['knob', 'fader', 'selector', 'toggle', 'button'];
  var FRAMING_TYPES = ['divider', 'spacer', 'silkscreen_label', 'signal_arrow', 'led_indicator'];

  /* ==================== Lightweight YAML Subset + JSON Parser ==================== */

  function stripYamlComment(line) {
    var inSingle = false;
    var inDouble = false;
    for (var i = 0; i < line.length; i++) {
      var ch = line.charAt(i);
      if (ch === '\\' && inDouble && i + 1 < line.length) {
        i += 1;
        continue;
      }
      if (ch === "'" && !inDouble) {
        inSingle = !inSingle;
      } else if (ch === '"' && !inSingle) {
        inDouble = !inDouble;
      } else if (ch === '#' && !inSingle && !inDouble) {
        if (i === 0 || line.charAt(i - 1) === ' ' || line.charAt(i - 1) === '\t') {
          return line.slice(0, i);
        }
      }
    }
    return line;
  }

  function splitFlowItems(inner) {
    var items = [];
    var buf = '';
    var depth = 0;
    var inSingle = false;
    var inDouble = false;
    for (var i = 0; i < inner.length; i++) {
      var ch = inner.charAt(i);
      if (ch === '\\' && inDouble && i + 1 < inner.length) {
        buf += ch + inner.charAt(i + 1);
        i += 1;
        continue;
      }
      if (ch === "'" && !inDouble) {
        inSingle = !inSingle;
      } else if (ch === '"' && !inSingle) {
        inDouble = !inDouble;
      } else if (!inSingle && !inDouble) {
        if (ch === '[' || ch === '{') depth += 1;
        else if (ch === ']' || ch === '}') depth -= 1;
        else if (ch === ',' && depth === 0) {
          if (buf.trim().length > 0) items.push(buf.trim());
          buf = '';
          continue;
        }
      }
      buf += ch;
    }
    if (buf.trim().length > 0) items.push(buf.trim());
    return items;
  }

  function findUnquotedColon(str) {
    var inSingle = false;
    var inDouble = false;
    var depth = 0;
    for (var i = 0; i < str.length; i++) {
      var ch = str.charAt(i);
      if (ch === '\\' && inDouble && i + 1 < str.length) {
        i += 1;
        continue;
      }
      if (ch === "'" && !inDouble) {
        inSingle = !inSingle;
      } else if (ch === '"' && !inSingle) {
        inDouble = !inDouble;
      } else if (!inSingle && !inDouble) {
        if (ch === '[' || ch === '{') depth += 1;
        else if (ch === ']' || ch === '}') depth -= 1;
        else if (ch === ':' && depth === 0) {
          if (i + 1 >= str.length || str.charAt(i + 1) === ' ' || str.charAt(i + 1) === '\t') {
            return i;
          }
        }
      }
    }
    return -1;
  }

  function unquoteScalarKey(raw) {
    var s = raw.trim();
    if ((s.charAt(0) === '"' && s.charAt(s.length - 1) === '"') ||
        (s.charAt(0) === "'" && s.charAt(s.length - 1) === "'")) {
      return s.slice(1, -1);
    }
    return s;
  }

  function parseScalarOrFlow(raw) {
    var s = raw.trim();
    if (s === '' || s === 'null' || s === '~') return null;
    if (s === 'true' || s === 'True' || s === 'TRUE') return true;
    if (s === 'false' || s === 'False' || s === 'FALSE') return false;
    if (s.charAt(0) === '"' && s.charAt(s.length - 1) === '"' && s.length >= 2) {
      try {
        return JSON.parse(s);
      } catch (e) {
        return s.slice(1, -1);
      }
    }
    if (s.charAt(0) === "'" && s.charAt(s.length - 1) === "'" && s.length >= 2) {
      return s.slice(1, -1).replace(/''/g, "'");
    }
    if (s.charAt(0) === '[' && s.charAt(s.length - 1) === ']') {
      var arrInner = s.slice(1, -1).trim();
      if (!arrInner) return [];
      var arrParts = splitFlowItems(arrInner);
      var arrOut = [];
      for (var ai = 0; ai < arrParts.length; ai++) {
        arrOut.push(parseScalarOrFlow(arrParts[ai]));
      }
      return arrOut;
    }
    if (s.charAt(0) === '{' && s.charAt(s.length - 1) === '}') {
      var objInner = s.slice(1, -1).trim();
      if (!objInner) return {};
      var objParts = splitFlowItems(objInner);
      var objOut = {};
      for (var oi = 0; oi < objParts.length; oi++) {
        var cIdx = findUnquotedColon(objParts[oi]);
        if (cIdx === -1) {
          throw new Error('Invalid inline mapping entry: ' + objParts[oi]);
        }
        var ok = unquoteScalarKey(objParts[oi].slice(0, cIdx));
        if (isForbiddenKey(ok)) {
          throw new Error('Forbidden property key: ' + ok);
        }
        var ov = parseScalarOrFlow(objParts[oi].slice(cIdx + 1));
        objOut[ok] = ov;
      }
      return objOut;
    }
    if (/^-?(?:0|[1-9][0-9]*)$/.test(s)) {
      return parseInt(s, 10);
    }
    if (/^-?(?:0|[1-9][0-9]*)\.[0-9]+$/.test(s)) {
      return parseFloat(s);
    }
    return s;
  }

  function parseSimplePanelText(yamlOrJsonText) {
    var raw = String(yamlOrJsonText == null ? '' : yamlOrJsonText).replace(/^\uFEFF/, '');
    var trimmed = raw.trim();
    if (!trimmed) {
      throw new Error('Empty panel blueprint input.');
    }
    if (trimmed.charAt(0) === '{' || trimmed.charAt(0) === '[') {
      var jsonParsed = JSON.parse(trimmed);
      assertNoForbiddenKeys(jsonParsed);
      return jsonParsed;
    }

    var rawLines = raw.replace(/\r\n/g, '\n').replace(/\r/g, '\n').split('\n');
    var lines = [];
    for (var i = 0; i < rawLines.length; i++) {
      var cleaned = stripYamlComment(rawLines[i]).replace(/\s+$/, '');
      if (!cleaned.trim()) continue;
      if (cleaned.trim() === '---' || cleaned.trim() === '...') continue;
      var indent = 0;
      while (indent < cleaned.length && cleaned.charAt(indent) === ' ') {
        indent += 1;
      }
      if (indent < cleaned.length && cleaned.charAt(indent) === '\t') {
        throw new Error('Line ' + (i + 1) + ': tabs are not supported for indentation; use spaces.');
      }
      lines.push({
        indent: indent,
        text: cleaned.slice(indent),
        lineNum: i + 1
      });
    }

    if (!lines.length) {
      throw new Error('No YAML content found.');
    }

    var pos = 0;

    function parseBlock(expectedIndent) {
      if (pos >= lines.length) return null;
      if (lines[pos].text.indexOf('- ') === 0 || lines[pos].text === '-') {
        return parseSequence(expectedIndent);
      }
      return parseMapping(expectedIndent);
    }

    function parseSequence(seqIndent) {
      var arr = [];
      while (pos < lines.length) {
        var ln = lines[pos];
        if (ln.indent < seqIndent) break;
        if (ln.indent > seqIndent) {
          throw new Error('Line ' + ln.lineNum + ': unexpected indentation inside list.');
        }
        if (ln.text.indexOf('- ') !== 0 && ln.text !== '-') break;

        var afterDash = ln.text === '-' ? '' : ln.text.slice(2);
        pos += 1;

        if (!afterDash.trim()) {
          if (pos < lines.length && lines[pos].indent > seqIndent) {
            arr.push(parseBlock(lines[pos].indent));
          } else {
            arr.push(null);
          }
          continue;
        }

        var colonIdx = findUnquotedColon(afterDash);
        if (colonIdx !== -1 && afterDash.trim().charAt(0) !== '{' && afterDash.trim().charAt(0) !== '[') {
          var itemIndent = seqIndent + 2;
          var obj = {};
          var firstKey = unquoteScalarKey(afterDash.slice(0, colonIdx));
          if (isForbiddenKey(firstKey)) {
            throw new Error('Line ' + ln.lineNum + ': forbidden property key "' + firstKey + '".');
          }
          var firstValRaw = afterDash.slice(colonIdx + 1).trim();
          if (firstValRaw.length > 0) {
            obj[firstKey] = parseScalarOrFlow(firstValRaw);
          } else if (pos < lines.length && lines[pos].indent >= itemIndent) {
            obj[firstKey] = parseBlock(lines[pos].indent);
          } else {
            obj[firstKey] = null;
          }
          while (pos < lines.length && lines[pos].indent >= itemIndent) {
            if (lines[pos].indent > itemIndent) {
              throw new Error('Line ' + lines[pos].lineNum + ': unexpected indentation inside list item.');
            }
            if (lines[pos].text.indexOf('- ') === 0 || lines[pos].text === '-') break;
            var kLn = lines[pos];
            var kColon = findUnquotedColon(kLn.text);
            if (kColon === -1) {
              throw new Error('Line ' + kLn.lineNum + ': expected "key: value" inside list item.');
            }
            var kName = unquoteScalarKey(kLn.text.slice(0, kColon));
            if (isForbiddenKey(kName)) {
              throw new Error('Line ' + kLn.lineNum + ': forbidden property key "' + kName + '".');
            }
            var kValRaw = kLn.text.slice(kColon + 1).trim();
            pos += 1;
            if (kValRaw.length > 0) {
              obj[kName] = parseScalarOrFlow(kValRaw);
            } else if (pos < lines.length && lines[pos].indent > itemIndent) {
              obj[kName] = parseBlock(lines[pos].indent);
            } else if (pos < lines.length && lines[pos].indent === itemIndent &&
                       (lines[pos].text.indexOf('- ') === 0 || lines[pos].text === '-')) {
              obj[kName] = parseSequence(itemIndent);
            } else {
              obj[kName] = null;
            }
          }
          arr.push(obj);
        } else {
          arr.push(parseScalarOrFlow(afterDash));
        }
      }
      return arr;
    }

    function parseMapping(mapIndent) {
      var obj = {};
      while (pos < lines.length) {
        var ln = lines[pos];
        if (ln.indent < mapIndent) break;
        if (ln.indent > mapIndent) {
          throw new Error('Line ' + ln.lineNum + ': unexpected indentation.');
        }
        if (ln.text.indexOf('- ') === 0 || ln.text === '-') break;

        var colonIdx = findUnquotedColon(ln.text);
        if (colonIdx === -1) {
          throw new Error('Line ' + ln.lineNum + ': expected "key: value" pair.');
        }
        var key = unquoteScalarKey(ln.text.slice(0, colonIdx));
        if (isForbiddenKey(key)) {
          throw new Error('Line ' + ln.lineNum + ': forbidden property key "' + key + '".');
        }
        var valRaw = ln.text.slice(colonIdx + 1).trim();
        pos += 1;

        if (valRaw.length > 0) {
          obj[key] = parseScalarOrFlow(valRaw);
        } else if (pos < lines.length && lines[pos].indent > mapIndent) {
          obj[key] = parseBlock(lines[pos].indent);
        } else if (pos < lines.length && lines[pos].indent === mapIndent &&
                   (lines[pos].text.indexOf('- ') === 0 || lines[pos].text === '-')) {
          obj[key] = parseSequence(mapIndent);
        } else {
          obj[key] = null;
        }
      }
      return obj;
    }

    return parseBlock(lines[0].indent);
  }

  /* ==================== Panel Validator (Browser Mirror of panel.rs) ==================== */

  function hasHygieneViolation(str) {
    if (typeof str !== 'string') return null;
    if (/[\x00-\x1f\x7f]/.test(str)) return 'contains forbidden control character';
    if (/[\u200b-\u200f\u202a-\u202e\u2060-\u2064\ufeff]/.test(str)) return 'contains forbidden zero-width/bidi character';
    var low = str.toLowerCase();
    var compact = low.replace(/\s+/g, '');
    if (/<[a-z!\/]/.test(low) || /<[a-z!\/]/.test(compact)) return 'contains forbidden HTML tag';
    if (/\bon[a-z]+\s*=/.test(low)) return 'contains forbidden inline event handler';
    if (/\bsrcdoc\s*=/.test(low)) return 'contains forbidden "srcdoc="';
    if (compact.indexOf('javascript:') !== -1) return 'contains forbidden "javascript:"';
    if (compact.indexOf('vbscript:') !== -1) return 'contains forbidden "vbscript:"';
    if (compact.indexOf('data:text/html') !== -1) return 'contains forbidden "data:text/html"';
    if (compact.indexOf('data:image/') !== -1) return 'contains forbidden "data:image/"';
    if (/\bfile:/.test(low) || compact.indexOf('file:') !== -1) return 'contains forbidden "file:"';
    if (/\bblob:/.test(low) || compact.indexOf('blob:') !== -1) return 'contains forbidden "blob:"';
    if (/\bexpression\s*\(/.test(low)) return 'contains forbidden CSS "expression("';
    if (/\burl\s*\(/.test(low)) return 'contains forbidden CSS "url("';
    if (/@import\b/.test(low)) return 'contains forbidden "@import"';
    if (low.indexOf('ht' + 'tp://') !== -1 || low.indexOf('ht' + 'tps://') !== -1) {
      return 'contains forbidden external URL';
    }
    if (low.indexOf('//') !== -1) return 'contains forbidden protocol-relative "//"';
    return null;
  }

  function scanStringsForHygiene(node, path, errors) {
    if (typeof node === 'string') {
      var reason = hasHygieneViolation(node);
      if (reason) {
        errors.push({ code: 'HYGIENE_VIOLATION', path: path, message: path + ' ' + reason + '.' });
      }
      return;
    }
    if (Array.isArray(node)) {
      for (var i = 0; i < node.length; i++) {
        scanStringsForHygiene(node[i], path + '[' + i + ']', errors);
      }
      return;
    }
    if (isPlainObject(node)) {
      var keys = Object.keys(node);
      for (var k = 0; k < keys.length; k++) {
        var key = keys[k];
        if (isForbiddenKey(key)) {
          errors.push({ code: 'HYGIENE_VIOLATION', path: path ? (path + '.' + key) : key, message: 'Forbidden key "' + key + '".' });
          continue;
        }
        var keyReason = hasHygieneViolation(key);
        if (keyReason) {
          errors.push({ code: 'HYGIENE_VIOLATION', path: path + '.' + key, message: 'Key "' + key + '" ' + keyReason + '.' });
        }
        scanStringsForHygiene(node[key], path ? (path + '.' + key) : key, errors);
      }
    }
  }

  function collectParamSet(synthOrSchema) {
    var known = {};
    var uniqueIds = {};
    if (!synthOrSchema) {
      return { hasSource: false, known: known, total: 0 };
    }
    var i;
    if (typeof synthOrSchema.getSchemaParameters === 'function') {
      var spList = synthOrSchema.getSchemaParameters();
      if (Array.isArray(spList)) {
        for (i = 0; i < spList.length; i++) {
          var sp = spList[i];
          if (!sp) continue;
          if (sp.id) {
            known[String(sp.id)] = true;
            uniqueIds[String(sp.id)] = true;
          }
          if (sp.key) {
            known[String(sp.key)] = true;
          }
        }
      }
    }
    var src = synthOrSchema;
    if (typeof synthOrSchema.getSynth === 'function') {
      src = synthOrSchema.getSynth();
    }
    if (src && Array.isArray(src.parameters)) {
      for (i = 0; i < src.parameters.length; i++) {
        var p = src.parameters[i];
        if (p && p.id) {
          known[String(p.id)] = true;
          uniqueIds[String(p.id)] = true;
        }
      }
    }
    if (src && Array.isArray(src.controls)) {
      for (i = 0; i < src.controls.length; i++) {
        var c = src.controls[i];
        if (!c) continue;
        if (c.wireParamId) {
          known[String(c.wireParamId)] = true;
          uniqueIds[String(c.wireParamId)] = true;
        }
        if (c.key) {
          known[String(c.key)] = true;
          if (!c.wireParamId) uniqueIds[String(c.key)] = true;
        }
      }
    }
    var total = Object.keys(uniqueIds).length;
    return { hasSource: total > 0, known: known, total: total };
  }

  function autoPlaceItems(items, cols) {
    var occupied = {};
    var placed = [];
    var i;
    var r;
    var c;

    function mark(x, y, w, h, label) {
      for (r = y; r < y + h; r++) {
        for (c = x; c < x + w; c++) {
          occupied[c + ',' + r] = label;
        }
      }
    }

    function fits(x, y, w, h) {
      if (x < 1 || y < 1 || x + w - 1 > cols) return false;
      for (r = y; r < y + h; r++) {
        for (c = x; c < x + w; c++) {
          if (occupied[c + ',' + r] !== undefined) return false;
        }
      }
      return true;
    }

    /* First pass: reserve explicit coordinates */
    for (i = 0; i < items.length; i++) {
      var it = items[i];
      if (!isPlainObject(it)) continue;
      var w = typeof it.colSpan === 'number' && it.colSpan >= 1 ? Math.floor(it.colSpan) : 1;
      var h = typeof it.rowSpan === 'number' && it.rowSpan >= 1 ? Math.floor(it.rowSpan) : 1;
      if (typeof it.col === 'number' && typeof it.row === 'number') {
        var ex = Math.floor(it.col);
        var ey = Math.floor(it.row);
        var lbl = it.id || it.param || it.label || it.type || ('item_' + i);
        placed.push({ item: it, index: i, col: ex, row: ey, colSpan: w, rowSpan: h, explicit: true, label: lbl });
        mark(ex, ey, w, h, lbl);
      }
    }

    /* Second pass: flow items missing explicit coordinates */
    for (i = 0; i < items.length; i++) {
      var it2 = items[i];
      if (!isPlainObject(it2)) continue;
      if (typeof it2.col === 'number' && typeof it2.row === 'number') continue;
      var w2 = typeof it2.colSpan === 'number' && it2.colSpan >= 1 ? Math.floor(it2.colSpan) : 1;
      var h2 = typeof it2.rowSpan === 'number' && it2.rowSpan >= 1 ? Math.floor(it2.rowSpan) : 1;
      var lbl2 = it2.id || it2.param || it2.label || it2.type || ('item_' + i);
      var placedRow = 1;
      var placedCol = 1;
      if (w2 > cols) {
        placed.push({ item: it2, index: i, col: 1, row: 1, colSpan: w2, rowSpan: h2, explicit: false, label: lbl2 });
        continue;
      }
      var found = false;
      for (r = 1; r <= 64 && !found; r++) {
        for (c = 1; c <= cols - w2 + 1; c++) {
          if (fits(c, r, w2, h2)) {
            placedCol = c;
            placedRow = r;
            found = true;
            break;
          }
        }
      }
      placed.push({ item: it2, index: i, col: placedCol, row: placedRow, colSpan: w2, rowSpan: h2, explicit: false, label: lbl2 });
      mark(placedCol, placedRow, w2, h2, lbl2);
    }

    return placed;
  }

  function validateNumericGridField(obj, field, min, max, itemPath, errors) {
    if (!obj || obj[field] === undefined || obj[field] === null) return true;
    var v = obj[field];
    if (typeof v !== 'number' || !isFinite(v) || Math.floor(v) !== v || v < min || v > max) {
      errors.push({
        code: 'INVALID_GRID_COORD',
        path: itemPath + '.' + field,
        message: itemPath + '.' + field + ' must be an integer between ' + min + ' and ' + max + '.'
      });
      return false;
    }
    return true;
  }

  function validateGridCollisions(items, maxCols, maxRows, scopePath, errors) {
    var cells = {};
    var i;
    var r;
    var c;
    var placements = [];

    for (i = 0; i < items.length; i++) {
      var it = items[i];
      if (!isPlainObject(it)) continue;
      var itemPath = scopePath + '[' + i + ']';
      validateNumericGridField(it, 'col', 1, 24, itemPath, errors);
      validateNumericGridField(it, 'row', 1, 24, itemPath, errors);
      validateNumericGridField(it, 'colSpan', 1, 24, itemPath, errors);
      validateNumericGridField(it, 'rowSpan', 1, 24, itemPath, errors);
      var w = typeof it.colSpan === 'number' && isFinite(it.colSpan) && it.colSpan >= 1 ? Math.floor(it.colSpan) : 1;
      var h = typeof it.rowSpan === 'number' && isFinite(it.rowSpan) && it.rowSpan >= 1 ? Math.floor(it.rowSpan) : 1;
      var lbl = it.id || it.param || it.label || it.type || ('item_' + i);
      if (w > maxCols) {
        errors.push({ code: 'GRID_OUT_OF_BOUNDS', path: itemPath, message: lbl + ' colSpan ' + w + ' exceeds grid cols ' + maxCols + '.' });
      }
      if (typeof it.col === 'number' && typeof it.row === 'number') {
        var x = Math.floor(it.col);
        var y = Math.floor(it.row);
        if (x < 1 || y < 1 || x + w - 1 > maxCols || (maxRows > 0 && y + h - 1 > maxRows)) {
          errors.push({
            code: 'GRID_OUT_OF_BOUNDS',
            path: itemPath,
            message: lbl + ' at (' + x + ',' + y + ' span ' + w + 'x' + h + ') exceeds grid ' + maxCols + (maxRows > 0 ? ('x' + maxRows) : ' cols') + '.'
          });
        } else {
          for (r = y; r < y + h; r++) {
            for (c = x; c < x + w; c++) {
              var cellKey = c + ',' + r;
              if (cells[cellKey]) {
                errors.push({
                  code: 'GRID_OVERLAP',
                  path: itemPath,
                  message: lbl + ' overlaps ' + cells[cellKey] + ' at cell (' + c + ',' + r + ').'
                });
              } else {
                cells[cellKey] = lbl;
              }
            }
          }
        }
        placements.push({ col: x, row: y, colSpan: w, rowSpan: h });
      }
    }
    void placements;
  }

  function validatePanel(panelSpec, synthOrSchema) {
    var errors = [];
    var warnings = [];
    var mappedParams = {};

    if (!isPlainObject(panelSpec)) {
      errors.push({ code: 'INVALID_PANEL', path: '', message: 'Panel specification must be an object.' });
      return { valid: false, errors: errors, warnings: warnings, coverage: { mapped_params: 0, total_params: 0, percent: 0 } };
    }

    scanStringsForHygiene(panelSpec, '', errors);

    if (panelSpec.schema !== 'patchscreen.panel/v1') {
      errors.push({ code: 'INVALID_SCHEMA', path: 'schema', message: 'Expected schema "patchscreen.panel/v1", got "' + String(panelSpec.schema || '') + '".' });
    }
    if (!panelSpec.id || !/^[a-z0-9._-]+$/.test(String(panelSpec.id))) {
      errors.push({ code: 'INVALID_ID', path: 'id', message: 'Panel id must match [a-z0-9._-]+.' });
    }
    if (!panelSpec.profile_id || typeof panelSpec.profile_id !== 'string') {
      errors.push({ code: 'MISSING_PROFILE_ID', path: 'profile_id', message: 'Panel profile_id is required.' });
    }
    if (!panelSpec.name || typeof panelSpec.name !== 'string') {
      errors.push({ code: 'MISSING_NAME', path: 'name', message: 'Panel name is required.' });
    }

    if (panelSpec.verification) {
      var fid = panelSpec.verification.panel_fidelity;
      if (fid && !inList(fid, VALID_FIDELITY)) {
        errors.push({ code: 'UNKNOWN_FIDELITY', path: 'verification.panel_fidelity', message: 'Unknown panel_fidelity "' + fid + '".' });
      }
    }

    var chassis = isPlainObject(panelSpec.chassis) ? panelSpec.chassis : {};
    var chassisCols = 12;
    if (chassis.columns !== undefined && chassis.columns !== null) {
      if (typeof chassis.columns !== 'number' || !isFinite(chassis.columns) || Math.floor(chassis.columns) !== chassis.columns || chassis.columns < 1 || chassis.columns > 24) {
        errors.push({ code: 'INVALID_CHASSIS_COLUMNS', path: 'chassis.columns', message: 'chassis.columns must be an integer between 1 and 24.' });
      } else {
        chassisCols = Math.floor(chassis.columns);
      }
    }
    if (chassis.default_skin && !inList(chassis.default_skin, VALID_SKINS)) {
      errors.push({ code: 'UNKNOWN_SKIN', path: 'chassis.default_skin', message: 'Unknown skin "' + chassis.default_skin + '".' });
    }

    var paramInfo = collectParamSet(synthOrSchema);

    function checkParamRef(paramId, path) {
      if (!paramId || typeof paramId !== 'string') {
        errors.push({ code: 'MISSING_PARAM', path: path, message: 'Control at ' + path + ' requires a "param" string.' });
        return;
      }
      if (inList(paramId, RESERVED_META_PARAMS)) return;
      if (paramInfo.hasSource && !paramInfo.known[paramId]) {
        errors.push({ code: 'PARAM_NOT_FOUND', path: path, message: 'Parameter "' + paramId + '" not found in profile/schema.' });
        return;
      }
      mappedParams[paramId] = true;
    }

    function validateControl(ctrl, cPath) {
      if (!isPlainObject(ctrl)) {
        errors.push({ code: 'INVALID_CONTROL', path: cPath, message: 'Control must be an object.' });
        return;
      }
      var cType = String(ctrl.type || '');
      if (!Object.prototype.hasOwnProperty.call(VALID_CONTROL_STYLES, cType)) {
        errors.push({ code: 'UNKNOWN_TYPE', path: cPath + '.type', message: 'Unknown control type "' + cType + '".' });
        return;
      }
      var allowedStyles = VALID_CONTROL_STYLES[cType];
      if (ctrl.style !== undefined && ctrl.style !== null && !inList(String(ctrl.style), allowedStyles)) {
        errors.push({ code: 'UNKNOWN_STYLE', path: cPath + '.style', message: 'Unknown style "' + ctrl.style + '" for type "' + cType + '".' });
      }
      if (ctrl.role !== undefined && ctrl.role !== null && !inList(String(ctrl.role), VALID_ROLES)) {
        errors.push({ code: 'UNKNOWN_ROLE', path: cPath + '.role', message: 'Unknown role "' + ctrl.role + '".' });
      }

      if (inList(cType, PARAM_REQUIRED_TYPES)) {
        checkParamRef(ctrl.param, cPath + '.param');
      }

      if (cType === 'knob') {
        if (ctrl.mode && !inList(String(ctrl.mode), VALID_MODES_KNOB)) {
          errors.push({ code: 'UNKNOWN_MODE', path: cPath + '.mode', message: 'Unknown knob mode "' + ctrl.mode + '".' });
        }
        if (ctrl.size && typeof ctrl.size === 'string' && !inList(ctrl.size, VALID_SIZES)) {
          errors.push({ code: 'UNKNOWN_SIZE', path: cPath + '.size', message: 'Unknown knob size "' + ctrl.size + '".' });
        }
      } else if (cType === 'fader') {
        if (ctrl.mode && !inList(String(ctrl.mode), VALID_MODES_FADER)) {
          errors.push({ code: 'UNKNOWN_MODE', path: cPath + '.mode', message: 'Unknown fader mode "' + ctrl.mode + '".' });
        }
        if (ctrl.capStyle && !inList(String(ctrl.capStyle), VALID_CAP_STYLES)) {
          errors.push({ code: 'UNKNOWN_CAP_STYLE', path: cPath + '.capStyle', message: 'Unknown fader capStyle "' + ctrl.capStyle + '".' });
        }
      } else if (cType === 'selector') {
        if (Array.isArray(ctrl.iconSet)) {
          for (var ii = 0; ii < ctrl.iconSet.length; ii++) {
            var ic = String(ctrl.iconSet[ii]);
            if (!inList(ic, VALID_ICONS)) {
              errors.push({ code: 'UNKNOWN_ICON', path: cPath + '.iconSet[' + ii + ']', message: 'Unknown selector icon "' + ic + '".' });
            }
          }
        }
      } else if (cType === 'toggle') {
        if (ctrl.positions !== undefined && ctrl.positions !== 2 && ctrl.positions !== 3) {
          errors.push({ code: 'INVALID_POSITIONS', path: cPath + '.positions', message: 'Toggle positions must be 2 or 3.' });
        }
      } else if (cType === 'button') {
        if (ctrl.ledColor && !inList(String(ctrl.ledColor), VALID_LED_COLORS)) {
          errors.push({ code: 'UNKNOWN_LED_COLOR', path: cPath + '.ledColor', message: 'Unknown ledColor "' + ctrl.ledColor + '".' });
        }
      } else if (cType === 'display') {
        if (isPlainObject(ctrl.params)) {
          var pKeys = Object.keys(ctrl.params);
          for (var pk = 0; pk < pKeys.length; pk++) {
            var pVal = ctrl.params[pKeys[pk]];
            if (typeof pVal === 'string') {
              checkParamRef(pVal, cPath + '.params.' + pKeys[pk]);
            }
          }
        }
      } else if (cType === 'wheel') {
        var wStyle = ctrl.style ? String(ctrl.style) : 'pitch_wheel';
        if (ctrl.mode && !inList(String(ctrl.mode), VALID_MODES_FADER)) {
          errors.push({ code: 'UNKNOWN_MODE', path: cPath + '.mode', message: 'Unknown wheel mode "' + ctrl.mode + '".' });
        }
        if (ctrl.springReturn !== undefined && typeof ctrl.springReturn !== 'boolean') {
          errors.push({ code: 'INVALID_SPRING_RETURN', path: cPath + '.springReturn', message: 'wheel.springReturn must be boolean.' });
        }
        var hasParam = typeof ctrl.param === 'string' && ctrl.param.length > 0;
        var hasParamsMap = isPlainObject(ctrl.params) && Object.keys(ctrl.params).length > 0;
        if (wStyle === 'pitch_wheel' || wStyle === 'mod_wheel') {
          checkParamRef(ctrl.param, cPath + '.param');
        } else {
          if (!hasParam && !hasParamsMap) {
            errors.push({ code: 'MISSING_PARAM', path: cPath + '.param', message: '2D wheel (' + wStyle + ') requires "param" or "params" map (x/y).' });
          }
          if (hasParam) checkParamRef(ctrl.param, cPath + '.param');
        }
        if (typeof ctrl.paramY === 'string' && ctrl.paramY.length > 0) {
          checkParamRef(ctrl.paramY, cPath + '.paramY');
        }
        if (isPlainObject(ctrl.params)) {
          var wpKeys = Object.keys(ctrl.params);
          for (var wpk = 0; wpk < wpKeys.length; wpk++) {
            var wpVal = ctrl.params[wpKeys[wpk]];
            if (typeof wpVal === 'string') {
              checkParamRef(wpVal, cPath + '.params.' + wpKeys[wpk]);
            }
          }
        }
      } else if (cType === 'patch_bay') {
        if (typeof ctrl.param === 'string' && ctrl.param.length > 0) {
          checkParamRef(ctrl.param, cPath + '.param');
        }
        if (isPlainObject(ctrl.params)) {
          var pbKeys = Object.keys(ctrl.params);
          for (var pbk = 0; pbk < pbKeys.length; pbk++) {
            var pbVal = ctrl.params[pbKeys[pbk]];
            if (typeof pbVal === 'string') {
              checkParamRef(pbVal, cPath + '.params.' + pbKeys[pbk]);
            }
          }
        }
        if (ctrl.jacks !== undefined) {
          if (!Array.isArray(ctrl.jacks)) {
            errors.push({ code: 'INVALID_JACKS', path: cPath + '.jacks', message: 'patch_bay.jacks must be an array.' });
          } else {
            for (var ji = 0; ji < ctrl.jacks.length; ji++) {
              var jk = ctrl.jacks[ji];
              if (!isPlainObject(jk) || !jk.id || !jk.label || !inList(String(jk.kind || ''), VALID_JACK_KINDS)) {
                errors.push({ code: 'INVALID_JACK', path: cPath + '.jacks[' + ji + ']', message: 'Each jack requires id, label, and kind ("in"|"out").' });
              } else if (jk.role !== undefined && !inList(String(jk.role), VALID_ROLES)) {
                errors.push({ code: 'UNKNOWN_ROLE', path: cPath + '.jacks[' + ji + '].role', message: 'Unknown jack role "' + jk.role + '".' });
              }
            }
          }
        }
      } else if (cType === 'signal_arrow') {
        if (ctrl.direction && !inList(String(ctrl.direction), VALID_DIRECTIONS)) {
          errors.push({ code: 'UNKNOWN_DIRECTION', path: cPath + '.direction', message: 'Unknown signal_arrow direction "' + ctrl.direction + '".' });
        }
      } else if (cType === 'led_indicator') {
        if (ctrl.ledColor && !inList(String(ctrl.ledColor), VALID_LED_COLORS)) {
          errors.push({ code: 'UNKNOWN_LED_COLOR', path: cPath + '.ledColor', message: 'Unknown ledColor "' + ctrl.ledColor + '".' });
        }
        if (ctrl.bindStatus && !inList(String(ctrl.bindStatus), VALID_BIND_STATUS)) {
          errors.push({ code: 'UNKNOWN_BIND_STATUS', path: cPath + '.bindStatus', message: 'Unknown bindStatus "' + ctrl.bindStatus + '".' });
        }
      }
      void FRAMING_TYPES;
    }

    function validateSection(sec, sPath) {
      if (!isPlainObject(sec)) {
        errors.push({ code: 'INVALID_SECTION', path: sPath, message: 'Section must be an object.' });
        return;
      }
      if (sec.accent && !inList(String(sec.accent), VALID_ROLES)) {
        errors.push({ code: 'UNKNOWN_ACCENT', path: sPath + '.accent', message: 'Unknown section accent "' + sec.accent + '".' });
      }
      var sType = sec.type || 'section';
      if (sType === 'tab_group') {
        if (!Array.isArray(sec.tabs) || sec.tabs.length === 0) {
          errors.push({ code: 'EMPTY_TAB_GROUP', path: sPath + '.tabs', message: 'tab_group must contain at least one tab.' });
          return;
        }
        for (var ti = 0; ti < sec.tabs.length; ti++) {
          var tab = sec.tabs[ti];
          if (!isPlainObject(tab) || !tab.id) {
            errors.push({ code: 'INVALID_TAB', path: sPath + '.tabs[' + ti + ']', message: 'Each tab requires an id.' });
            continue;
          }
          var tSecs = Array.isArray(tab.sections) ? tab.sections : [];
          for (var ts = 0; ts < tSecs.length; ts++) {
            validateSection(tSecs[ts], sPath + '.tabs[' + ti + '].sections[' + ts + ']');
          }
        }
        return;
      }

      if (sType !== 'section') {
        errors.push({ code: 'UNKNOWN_SECTION_TYPE', path: sPath + '.type', message: 'Unknown section type "' + sType + '".' });
        return;
      }

      var grid = isPlainObject(sec.grid) ? sec.grid : { cols: 4, rows: 1 };
      var gColsValid = validateNumericGridField(grid, 'cols', 1, 24, sPath + '.grid', errors);
      var gRowsValid = validateNumericGridField(grid, 'rows', 1, 24, sPath + '.grid', errors);
      if (!gColsValid || !gRowsValid) {
        errors.push({ code: 'INVALID_GRID', path: sPath + '.grid', message: 'Section grid cols/rows must be integers between 1 and 24.' });
        return;
      }
      var gCols = typeof grid.cols === 'number' ? Math.floor(grid.cols) : 4;
      var gRows = typeof grid.rows === 'number' ? Math.floor(grid.rows) : 1;
      var controls = Array.isArray(sec.controls) ? sec.controls : [];
      for (var ci = 0; ci < controls.length; ci++) {
        validateControl(controls[ci], sPath + '.controls[' + ci + ']');
      }
      validateGridCollisions(controls, gCols, gRows, sPath + '.controls', errors);
    }

    var sections = Array.isArray(panelSpec.sections) ? panelSpec.sections : [];
    if (sections.length === 0) {
      warnings.push({ code: 'EMPTY_PANEL', path: 'sections', message: 'Panel has no sections defined.' });
    } else {
      for (var si = 0; si < sections.length; si++) {
        validateSection(sections[si], 'sections[' + si + ']');
      }
      validateGridCollisions(sections, chassisCols, 0, 'sections', errors);
    }

    var mappedCount = Object.keys(mappedParams).length;
    var totalCount = paramInfo.hasSource ? paramInfo.total : mappedCount;
    var pct = totalCount > 0 ? Math.round((mappedCount / totalCount) * 100) : 0;

    return {
      valid: errors.length === 0,
      errors: errors,
      warnings: warnings,
      coverage: {
        mapped_params: mappedCount,
        total_params: totalCount,
        percent: pct
      }
    };
  }

  SM.Panels = SM.Panels || {};
  SM.Panels.validatePanel = validatePanel;
  SM.Panels.parseSimplePanelText = parseSimplePanelText;
  SM.Panels.VALID_ICONS = VALID_ICONS.slice();

  /* ==================== Universal Panel Renderer Stage ==================== */

  function formatReadinessShort(val) {
    if (val === 'full') return 'Full';
    if (val === 'official_beta') return 'Official Beta';
    if (val === 'storage_stub') return 'Storage Stub';
    if (val === 'draft') return 'Draft';
    return val ? String(val) : 'Official Beta';
  }

  function formatFidelityShort(val) {
    if (val === 'hardware_matched') return 'Hardware-Matched';
    if (val === 'visual_verified') return 'Visual-Verified';
    if (val === 'ai_draft') return 'AI Draft';
    return val ? String(val) : 'AI Draft';
  }

  function sizeTokenToPx(size) {
    if (typeof size === 'number' && !isNaN(size)) return size;
    if (size === 'sm') return 48;
    if (size === 'lg') return 76;
    return 60;
  }

  function resolveParamSlot(store, paramKey) {
    if (!store || !paramKey) return -1;
    if (typeof store.getParamSlotByKey === 'function') {
      var s = store.getParamSlotByKey(paramKey);
      if (typeof s === 'number' && s >= 0) return s;
    }
    var synth = store.getSynth ? store.getSynth() : null;
    var ctrls = (synth && synth.controls) || [];
    for (var i = 0; i < ctrls.length; i++) {
      var c = ctrls[i];
      if (!c) continue;
      if (c.wireParamId === paramKey || c.key === paramKey) return c.index;
    }
    return -1;
  }

  function buildLiveStateForParam(store, synth, ctrlSpec, opts) {
    var o = opts || {};
    var paramKey = ctrlSpec.param || '';
    var slot = resolveParamSlot(store, paramKey);
    var spec = (store && typeof store.getParamSpec === 'function')
      ? store.getParamSpec(slot >= 0 ? slot : paramKey)
      : null;
    var bindings = (store && typeof store.getControllerBindings === 'function')
      ? store.getControllerBindings()
      : {};
    var val = (slot >= 0 && typeof store.getParamValue === 'function')
      ? store.getParamValue(slot)
      : (spec ? spec.defaultValue : 0);
    var savedVal = (slot >= 0 && typeof store.getSavedParamValue === 'function')
      ? store.getSavedParamValue(slot)
      : val;
    var defaultLabel = (spec && spec.defaultLabel) ? spec.defaultLabel : (ctrlSpec.label || paramKey);
    var liveLabel = ctrlSpec.label || ((slot >= 0 && typeof store.getControlName === 'function') ? store.getControlName(slot) : defaultLabel);
    var boundCC = null;
    if (slot >= 0 && bindings) {
      var rawCc = bindings[slot] !== undefined ? bindings[slot] : bindings[String(slot)];
      if (rawCc !== undefined && rawCc !== null && rawCc !== '') {
        var nCc = Number(rawCc);
        if (!isNaN(nCc)) boundCC = nCc;
      }
    }
    var ghostVal = (slot >= 0 && typeof store.getGhostValue === 'function')
      ? store.getGhostValue(slot)
      : null;
    var unconfirmed = (slot >= 0 && typeof store.isUnconfirmed === 'function')
      ? Boolean(store.isUnconfirmed(slot))
      : Boolean(synth && synth.oneWay);
    var isLearn = Boolean(store && typeof store.isLearnMode === 'function' && store.isLearnMode());
    var learnTarget = (store && typeof store.getLearnTargetIndex === 'function') ? store.getLearnTargetIndex() : -1;
    var patchState = (store && typeof store.getPatchState === 'function') ? store.getPatchState() : null;

    var paramValuesByRole = {};
    var paramSpecsByRole = {};
    var liveModRoutes = (SM.Components && typeof SM.Components.deriveLiveModRoutes === 'function')
      ? SM.Components.deriveLiveModRoutes(store, synth, ctrlSpec.params)
      : ((synth && synth.modRoutes) ? synth.modRoutes : []);
    if (isPlainObject(ctrlSpec.params)) {
      var pKeys = Object.keys(ctrlSpec.params);
      for (var k = 0; k < pKeys.length; k++) {
        var rk = pKeys[k];
        var refKey = ctrlSpec.params[rk];
        if (refKey === 'meta.patch_name') {
          paramValuesByRole[rk] = patchState ? patchState.patchName : '';
        } else if (refKey === 'meta.active_param_readout') {
          paramValuesByRole[rk] = o.activeReadout || '';
        } else if (refKey === 'meta.mod_routes') {
          paramValuesByRole[rk] = liveModRoutes;
        } else if (typeof refKey === 'string') {
          var rSlot = resolveParamSlot(store, refKey);
          var rSpec = (store && typeof store.getParamSpec === 'function')
            ? (rSlot >= 0 ? store.getParamSpec(rSlot) : store.getParamSpec(refKey))
            : null;
          if (rSpec) {
            paramSpecsByRole[rk] = {
              id: rSpec.id || refKey,
              min: rSpec.min,
              max: rSpec.max,
              enum_values: rSpec.enum_values || null
            };
          } else {
            paramSpecsByRole[rk] = { id: refKey };
          }
          paramValuesByRole[rk] = (rSlot >= 0 && typeof store.getParamValue === 'function')
            ? store.getParamValue(rSlot)
            : (rSpec && typeof rSpec.defaultValue === 'number' ? rSpec.defaultValue : 0);
        }
      }
    }

    var diag = (store && typeof store.getDiagnostics === 'function') ? store.getDiagnostics() : null;
    var wsLive = Boolean(diag && diag.wsStatus === 'connected');

    return {
      index: slot >= 0 ? slot : 0,
      paramKey: paramKey,
      value: val,
      min: spec ? spec.min : (typeof ctrlSpec.min === 'number' ? ctrlSpec.min : 0),
      max: spec ? spec.max : (typeof ctrlSpec.max === 'number' ? ctrlSpec.max : 127),
      defaultValue: spec ? spec.defaultValue : 0,
      savedValue: savedVal,
      label: liveLabel,
      defaultLabel: defaultLabel,
      enumValues: (spec && Array.isArray(spec.enum_values) && spec.enum_values.length > 0)
        ? (Array.isArray(ctrlSpec.options) && ctrlSpec.options.length > 0
            ? (spec.enum_values.length > ctrlSpec.options.length
                ? ctrlSpec.options.concat(spec.enum_values.slice(ctrlSpec.options.length))
                : ctrlSpec.options)
            : spec.enum_values)
        : (Array.isArray(ctrlSpec.options) ? ctrlSpec.options : null),
      ghostVal: ghostVal,
      unconfirmed: unconfirmed,
      boundCC: boundCC,
      isLearnActive: isLearn,
      isLearnTarget: isLearn && slot >= 0 && learnTarget === slot,
      isEditing: slot >= 0 && o.editingIndex === slot,
      addr: (spec && spec.addr) ? spec.addr : '',
      unit: ctrlSpec.unit || (spec ? spec.unit : ''),
      modAmt: spec && typeof spec.modAmt === 'number' ? spec.modAmt : 0,
      paramValuesByRole: paramValuesByRole,
      paramSpecsByRole: paramSpecsByRole,
      store: store,
      patchName: patchState ? patchState.patchName : '',
      activeReadout: o.activeReadout || '',
      modRoutes: liveModRoutes,
      statusFlags: {
        online: wsLive,
        two_way: wsLive && !(synth && synth.oneWay),
        one_way: Boolean(synth && synth.oneWay),
        dirty: Boolean(patchState && patchState.dirty),
        midi_activity: Boolean(o.midiActivity)
      }
    };
  }

  function createPanelRendererStage(stageOpts) {
    var opts = stageOpts || {};
    var containerEl = null;
    var storeRef = null;
    var lastSynthId = null;
    var activeTabs = {};
    var collapsedSections = {};
    var editingIndex = -1;
    var activeReadout = '';
    var editMode = false;
    var activeEditor = null;
    var activeEditorSynthId = '';
    var activeEditorPanelId = '';
    var uiState = {
      saveOpen: false,
      saveDraftName: '',
      saveDraftTags: []
    };

    function cleanupControlListeners() {
      if (!containerEl) return;
      if (typeof containerEl._smKnobCleanup === 'function') {
        containerEl._smKnobCleanup();
      }
      if (typeof containerEl._smBasicCleanup === 'function') {
        containerEl._smBasicCleanup();
      }
      if (typeof containerEl._smTabCleanup === 'function') {
        containerEl._smTabCleanup();
      }
    }

    function teardownEditor() {
      if (activeEditor && typeof activeEditor.unmount === 'function') {
        try { activeEditor.unmount(); } catch (err) { /* ignore */ }
      }
      activeEditor = null;
      activeEditorSynthId = '';
      activeEditorPanelId = '';
    }

    function getActivePanel(store, synth) {
      if (opts.panelOverride) return opts.panelOverride;
      if (store && typeof store.getPanel === 'function' && synth) {
        var p = store.getPanel(synth.id);
        if (p) return p;
      }
      if (SM.PANELS && synth && SM.PANELS[synth.id]) {
        return SM.PANELS[synth.id];
      }
      return null;
    }

    function computeReadout(store, slot, val) {
      if (!store || typeof slot !== 'number' || slot < 0) return '';
      var name = typeof store.getControlName === 'function' ? store.getControlName(slot) : ('Param ' + (slot + 1));
      var spec = typeof store.getParamSpec === 'function' ? store.getParamSpec(slot) : null;
      var unit = (spec && spec.unit) ? (' ' + spec.unit) : '';
      return name + ': ' + val + unit;
    }

    function renderControl(ctrlSpec, store, synth, themeId) {
      var C = SM.Components || {};
      var cType = ctrlSpec.type;
      var live = buildLiveStateForParam(store, synth, ctrlSpec, {
        editingIndex: editingIndex,
        activeReadout: activeReadout
      });

      var colStyle = '';
      var cColSpan = clampInt(ctrlSpec.colSpan, 1, 24, 1);
      var cRowSpan = clampInt(ctrlSpec.rowSpan, 1, 24, 1);
      if (typeof ctrlSpec.col === 'number' && isFinite(ctrlSpec.col) && ctrlSpec.col >= 1) {
        colStyle += 'grid-column:' + clampInt(ctrlSpec.col, 1, 24, 1) + ' / span ' + cColSpan + ';';
      } else if (cColSpan > 1) {
        colStyle += 'grid-column:span ' + cColSpan + ';';
      }
      if (typeof ctrlSpec.row === 'number' && isFinite(ctrlSpec.row) && ctrlSpec.row >= 1) {
        colStyle += 'grid-row:' + clampInt(ctrlSpec.row, 1, 24, 1) + ' / span ' + cRowSpan + ';';
      } else if (cRowSpan > 1) {
        colStyle += 'grid-row:span ' + cRowSpan + ';';
      }

      var inner = '';
      if (cType === 'knob' && C.renderKnobCardHtml) {
        var mode = ctrlSpec.mode || (live.min < 0 ? 'bipolar' : 'unipolar');
        inner = C.renderKnobCardHtml({
          index: live.index,
          label: live.label,
          defaultLabel: live.defaultLabel,
          value: live.value,
          min: live.min,
          max: live.max,
          addr: live.addr,
          role: ctrlSpec.role || 'tone',
          style: ctrlSpec.style || 'skirted',
          mode: mode,
          unit: live.unit,
          stopLabels: ctrlSpec.stopLabels || null,
          showValue: ctrlSpec.showValue,
          modAmt: live.modAmt,
          ghostVal: live.ghostVal,
          savedVal: live.savedValue,
          themeId: themeId,
          size: sizeTokenToPx(ctrlSpec.size),
          sizePx: sizeTokenToPx(ctrlSpec.size),
          isEditing: live.isEditing,
          boundCC: live.boundCC,
          isLearnActive: live.isLearnActive,
          isLearnTarget: live.isLearnTarget
        });
      } else if (inList(cType, ['fader', 'selector', 'toggle', 'button', 'wheel'])) {
        if (cType === 'wheel') {
          var yKey = ctrlSpec.paramY || (isPlainObject(ctrlSpec.params) ? ctrlSpec.params.y : '');
          if (yKey) {
            var ySlot = resolveParamSlot(store, yKey);
            live.indexY = ySlot >= 0 ? ySlot : -1;
            live.valueY = (ySlot >= 0 && typeof store.getParamValue === 'function') ? store.getParamValue(ySlot) : 64;
          }
          var xKey = ctrlSpec.param || (isPlainObject(ctrlSpec.params) ? ctrlSpec.params.x : '');
          if (xKey && !ctrlSpec.param) {
            var xSlot = resolveParamSlot(store, xKey);
            if (xSlot >= 0) {
              live.index = xSlot;
              live.value = typeof store.getParamValue === 'function' ? store.getParamValue(xSlot) : live.value;
            }
          }
        }
        if (C.renderBasicControlHtml) {
          inner = C.renderBasicControlHtml(ctrlSpec, live, themeId);
        } else {
          inner = '<div class="sm-pr-missing">' + esc(live.label) + ': ' + esc(live.value) + '</div>';
        }
      } else if (C.renderDisplayControlHtml) {
        inner = C.renderDisplayControlHtml(ctrlSpec, live, themeId);
      } else if (cType === 'silkscreen_label') {
        inner = '<div class="sm-pr-silk">' + esc(ctrlSpec.text || '') + '</div>';
      } else if (cType === 'divider') {
        inner = '<hr class="sm-pr-divider" />';
      } else if (cType === 'spacer') {
        inner = '<div class="sm-pr-spacer" aria-hidden="true"></div>';
      } else {
        inner = '<div class="sm-pr-missing">' + esc(ctrlSpec.label || ctrlSpec.text || cType) + '</div>';
      }

      return '<div class="sm-pr-cell sm-pr-cell-' + esc(cType) + '"' + (colStyle ? ' style="' + colStyle + '"' : '') + '>' + inner + '</div>';
    }

    function renderSection(secSpec, store, synth, themeId, parentCols) {
      var C = SM.Components || {};
      var sId = secSpec.id || 'sec';
      var sType = secSpec.type || 'section';
      var spanCols = clampInt(secSpec.colSpan, 1, 24, 4);
      var spanRows = clampInt(secSpec.rowSpan, 1, 24, 1);
      var gridStyle = '';
      if (typeof secSpec.col === 'number' && isFinite(secSpec.col) && secSpec.col >= 1) {
        gridStyle += 'grid-column:' + clampInt(secSpec.col, 1, 24, 1) + ' / span ' + spanCols + ';';
      } else {
        gridStyle += 'grid-column:span ' + spanCols + ';';
      }
      if (typeof secSpec.row === 'number' && isFinite(secSpec.row) && secSpec.row >= 1) {
        gridStyle += 'grid-row:' + clampInt(secSpec.row, 1, 24, 1) + ' / span ' + spanRows + ';';
      } else if (spanRows > 1) {
        gridStyle += 'grid-row:span ' + spanRows + ';';
      }

      if (sType === 'tab_group') {
        var tabs = Array.isArray(secSpec.tabs) ? secSpec.tabs : [];
        if (!tabs.length) return '';
        var currentTabId = activeTabs[sId];
        var validTab = false;
        var t;
        for (t = 0; t < tabs.length; t++) {
          if (tabs[t].id === currentTabId) validTab = true;
        }
        if (!validTab) {
          currentTabId = tabs[0].id;
          activeTabs[sId] = currentTabId;
        }
        var bodiesMap = Object.create(null);
        for (t = 0; t < tabs.length; t++) {
          var tab = tabs[t];
          var tabInner = '';
          var tSecs = Array.isArray(tab.sections) ? tab.sections : [];
          for (var ts = 0; ts < tSecs.length; ts++) {
            tabInner += renderSection(tSecs[ts], store, synth, themeId, 12);
          }
          if (tab && tab.id && !isForbiddenKey(String(tab.id))) {
            bodiesMap[tab.id] = '<div class="sm-pr-tab-sections" style="display:grid;grid-template-columns:repeat(12,minmax(0,1fr));grid-gap:10px;">' + tabInner + '</div>';
          }
        }
        return C.renderTabGroupHtml
          ? C.renderTabGroupHtml(secSpec, currentTabId, bodiesMap, { themeId: themeId, parentCols: parentCols })
          : ('<div class="sm-pr-chassis-slot" style="' + gridStyle + '">' + (bodiesMap[currentTabId] || '') + '</div>');
      }

      var isCollapsed = Boolean(collapsedSections[sId]);
      var gridCfg = isPlainObject(secSpec.grid) ? secSpec.grid : { cols: 4, rows: 1 };
      var safeGridCols = clampInt(gridCfg.cols, 1, 24, 4);
      var controls = Array.isArray(secSpec.controls) ? secSpec.controls : [];
      var controlsHtml = '';
      if (!isCollapsed) {
        for (var ci = 0; ci < controls.length; ci++) {
          controlsHtml += renderControl(controls[ci], store, synth, themeId);
        }
      }

      return C.renderSectionFrameHtml
        ? C.renderSectionFrameHtml(secSpec, controlsHtml, { collapsed: isCollapsed, themeId: themeId, parentCols: parentCols })
        : (
          '<div class="sm-pr-chassis-slot" style="' + gridStyle + '">' +
            '<section class="sm-pr-section" data-sm-sec-id="' + esc(sId) + '">' +
              '<div class="sm-pr-sec-head">' + esc(secSpec.title || sId) + '</div>' +
              '<div class="sm-pr-sec-grid" style="display:grid;grid-template-columns:repeat(' + safeGridCols + ',minmax(0,1fr));grid-gap:8px;">' +
                controlsHtml +
              '</div>' +
            '</section>' +
          '</div>'
        );
    }

    function bindEvents(panelSpec, store, synth) {
      if (!containerEl) return;
      var C = SM.Components || {};
      var themeId = store.getTheme ? store.getTheme() : 'hardware';

      var backBtn = containerEl.querySelector('[data-sm-pr-back]');
      if (backBtn) {
        backBtn.addEventListener('click', function () {
          if (store.setLayout) store.setLayout('custom_grid');
        });
        return;
      }

      var editBtn = containerEl.querySelector('[data-sm-pr-edit]');
      if (editBtn) {
        editBtn.addEventListener('click', function () {
          if (SM.PanelEditor && typeof SM.PanelEditor.createEditor === 'function') {
            editMode = true;
            render();
          }
        });
      }

      var panelSel = containerEl.querySelector('[data-sm-pr-panel-select]');
      if (panelSel) {
        panelSel.addEventListener('change', function () {
          if (store.setActivePanelId && synth && synth.id) {
            store.setActivePanelId(synth.id, this.value);
          }
        });
      }

      var patchHost = containerEl.querySelector('[data-sm-host="patch-bar"]');
      if (patchHost && C.bindPatchBar) {
        C.bindPatchBar(patchHost, store, uiState, function () { render(); });
      }

      var partHost = containerEl.querySelector('[data-sm-host="part-strip"]');
      if (partHost && C.bindPartStrip) {
        C.bindPartStrip(partHost, store, function () { render(); });
      }

      if (C.bindTabGroups) {
        C.bindTabGroups(containerEl, function (tabGroupId, tabId) {
          if (tabGroupId && tabId && activeTabs[tabGroupId] !== tabId) {
            activeTabs[tabGroupId] = tabId;
            render();
          }
        });
      }

      var collapseBtns = containerEl.querySelectorAll('[data-sm-sec-collapse]');
      for (var i = 0; i < collapseBtns.length; i++) {
        collapseBtns[i].addEventListener('click', function () {
          var sid = this.getAttribute('data-sm-sec-collapse');
          if (sid) {
            collapsedSections[sid] = !collapsedSections[sid];
            render();
          }
        });
      }

      function handleLiveChange(idx, val) {
        activeReadout = computeReadout(store, idx, val);
        if (C.updateDisplaysLive) {
          C.updateDisplaysLive(containerEl, store, panelSpec, themeId, idx, val);
        }
        if (C.updateBasicControlLive) {
          C.updateBasicControlLive(containerEl, idx, val);
        }
      }

      if (C.bindKnobCards) {
        C.bindKnobCards(containerEl, store, {
          onDragValue: handleLiveChange,
          onRequestRename: function (idx) {
            editingIndex = idx;
            render();
          },
          onCommitRename: function (idx, name) {
            editingIndex = -1;
            if (store.renameControl) store.renameControl(idx, name);
            render();
          },
          onCancelRename: function () {
            editingIndex = -1;
            render();
          },
          onSelectLearnTarget: function (idx) {
            if (store.setLearnTargetIndex) store.setLearnTargetIndex(idx);
            render();
          }
        });
      }

      if (C.bindBasicControls) {
        C.bindBasicControls(containerEl, store, {
          onDragValue: handleLiveChange,
          onValueChange: handleLiveChange,
          onSelectLearnTarget: function (idx) {
            if (store.setLearnTargetIndex) store.setLearnTargetIndex(idx);
            render();
          }
        });
      }

      if (editingIndex >= 0) {
        var inp = containerEl.querySelector('[data-sm-rename-input="' + editingIndex + '"]');
        if (inp && typeof inp.focus === 'function') {
          inp.focus();
          if (typeof inp.select === 'function') inp.select();
        }
      }
      void synth;
    }

    function render() {
      if (!containerEl || !storeRef) return;
      var store = storeRef;
      var C = SM.Components || {};
      var synth = store.getSynth ? store.getSynth() : null;
      var panelSpec = getActivePanel(store, synth);

      if (!synth || !panelSpec) {
        teardownEditor();
        cleanupControlListeners();
        var sName = synth ? (synth.name || synth.shortName) : 'This synth';
        containerEl.innerHTML =
          '<div class="sm-pr-wrap">' +
            '<div class="sm-xl7-fallback" role="region" aria-label="Hardware view unavailable">' +
              '<h2>No Hardware faceplate for ' + esc(sName) + '</h2>' +
              '<p>Use Standard view for controls, filter/envelope curves, and MIDI Learn.</p>' +
              '<button type="button" class="sm-btn sm-btn-primary" data-sm-pr-back="1">Back to Standard</button>' +
            '</div>' +
          '</div>';
        bindEvents(null, store, synth || {});
        return;
      }

      if (synth.id !== lastSynthId) {
        lastSynthId = synth.id;
        editingIndex = -1;
        activeTabs = {};
        collapsedSections = {};
        activeReadout = '';
        uiState.saveOpen = false;
        uiState.saveDraftName = '';
        uiState.saveDraftTags = [];
        var secsInit = Array.isArray(panelSpec.sections) ? panelSpec.sections : [];
        for (var k = 0; k < secsInit.length; k++) {
          if (secsInit[k] && secsInit[k].id && secsInit[k].visibleByDefault === false) {
            collapsedSections[secsInit[k].id] = true;
          }
        }
      }

      if (editMode && SM.PanelEditor && typeof SM.PanelEditor.createEditor === 'function') {
        var curPid = String(panelSpec.id || '');
        if (activeEditor && activeEditorSynthId === synth.id && activeEditorPanelId === curPid) {
          return;
        }
        cleanupControlListeners();
        teardownEditor();
        activeEditorSynthId = synth.id;
        activeEditorPanelId = curPid;
        activeEditor = SM.PanelEditor.createEditor({
          onExit: function () {
            teardownEditor();
            editMode = false;
            render();
          },
          onSaved: function (savedPanel) {
            teardownEditor();
            editMode = false;
            if (opts.onPanelSaved) opts.onPanelSaved(savedPanel);
            render();
          },
          onReset: function () {
            teardownEditor();
            editMode = false;
            render();
          }
        });
        activeEditor.mount(containerEl, store, panelSpec);
        return;
      }

      teardownEditor();
      cleanupControlListeners();
      var themeId = store.getTheme ? store.getTheme() : 'hardware';
      var chassis = isPlainObject(panelSpec.chassis) ? panelSpec.chassis : {};
      var cols = clampNum(chassis.columns || 12, 1, 24);
      var previewClass = opts.previewMode ? (' sm-pr-preview-' + esc(opts.previewMode)) : '';

      var readiness = synth.readiness || (synth.storage && synth.storage.verification) || 'official_beta';
      var fidelity = (panelSpec.verification && panelSpec.verification.panel_fidelity) || synth.panelFidelity || 'ai_draft';
      var notesText = (panelSpec.verification && panelSpec.verification.notes) || panelSpec.description || '';
      var panelList = (typeof store.listPanels === 'function') ? store.listPanels(synth.id) : [];
      var canEdit = !opts.hideChrome && Boolean(SM.PanelEditor && typeof SM.PanelEditor.createEditor === 'function');

      var html = '<div class="sm-pr-wrap' + previewClass + '" data-sm-stage="panel_renderer" data-sm-panel-id="' + esc(panelSpec.id || '') + '">';

      if (!opts.hideChrome) {
        html += '<div data-sm-host="patch-bar">';
        if (C.renderPatchBarHtml) {
          html += C.renderPatchBarHtml(store, uiState);
        }
        html += '</div>';
      }

      /* Subtle two-axis verification/title sub-bar (zero editor chrome in Play Mode) */
      html += '<div class="sm-pr-subbar" title="' + esc(notesText) + '">';
      html += '<div class="sm-pr-subbar-left">';
      html += '<span class="sm-pr-panel-title">' + esc(panelSpec.name || synth.name) + '</span>';
      html += '<span class="sm-pr-profile-id sm-mono">' + esc(panelSpec.profile_id || synth.id) + '</span>';
      html += '</div>';
      html += '<div class="sm-pr-subbar-right">';
      if (!opts.hideChrome && panelList.length > 1) {
        var activePid = (typeof store.getActivePanelId === 'function') ? store.getActivePanelId(synth.id) : panelSpec.id;
        html += '<select class="sm-select sm-pr-panel-select" data-sm-pr-panel-select="1" aria-label="Active faceplate layout">';
        for (var pi = 0; pi < panelList.length; pi++) {
          var pItem = panelList[pi];
          var pTag = pItem._source === 'ui_view' ? ' (Edited)' : '';
          html += '<option value="' + esc(pItem.id) + '"' + (pItem.id === activePid ? ' selected' : '') + '>' + esc((pItem.name || pItem.id) + pTag) + '</option>';
        }
        html += '</select>';
      }
      html += '<span class="sm-pr-axis-badge is-proto" title="Protocol Readiness">Protocol: ' + esc(formatReadinessShort(readiness)) + '</span>';
      html += '<span class="sm-pr-axis-badge is-fidelity-' + esc(fidelity) + '" title="Panel Fidelity">Panel: ' + esc(formatFidelityShort(fidelity)) + '</span>';
      if (canEdit) {
        html += '<button type="button" class="sm-btn sm-pr-edit-btn" data-sm-pr-edit="1" title="Edit this faceplate layout">Edit Layout</button>';
      }
      html += '</div>';
      html += '</div>';

      /* Main declarative rack-grid chassis */
      html += '<div class="sm-pr-chassis" style="display:grid;grid-template-columns:repeat(' + cols + ',minmax(0,1fr));grid-gap:12px;">';
      var sections = Array.isArray(panelSpec.sections) ? panelSpec.sections : [];
      for (var s = 0; s < sections.length; s++) {
        html += renderSection(sections[s], store, synth, themeId, cols);
      }
      html += '</div>';

      if (!opts.hideChrome && chassis.show_part_strip && C.renderPartStripHtml) {
        html += '<div data-sm-host="part-strip" style="margin-top:12px;">';
        html += C.renderPartStripHtml(store, {
          mode: chassis.part_strip_mode === 'tracks' ? 'tracks' : 'compact',
          showLayers: false
        });
        html += '</div>';
      }

      if (!opts.hideChrome && C.renderBroadcastBarHtml) {
        html += C.renderBroadcastBarHtml(store);
      }

      html += '</div>';
      containerEl.innerHTML = html;
      bindEvents(panelSpec, store, synth);
    }

    function updateLive(store) {
      storeRef = store;
      if (!containerEl || !storeRef || editMode) return;
      var C = SM.Components || {};
      var synth = store.getSynth ? store.getSynth() : null;
      var panelSpec = getActivePanel(store, synth);
      var themeId = store.getTheme ? store.getTheme() : 'hardware';
      var cards = containerEl.querySelectorAll('[data-sm-knob-card]');
      for (var i = 0; i < cards.length; i++) {
        var card = cards[i];
        if (card.classList && card.classList.contains('is-dragging')) continue;
        var idx = parseInt(card.getAttribute('data-sm-knob-card'), 10);
        if (!isNaN(idx) && C.updateKnobCardLive) {
          C.updateKnobCardLive(card, idx, store.getParamValue(idx));
        }
      }
      var basics = containerEl.querySelectorAll('[data-sm-hw-control="1"][data-sm-param-index]');
      var updatedBasicIdx = {};
      for (var b = 0; b < basics.length; b++) {
        var bEl = basics[b];
        if (bEl.classList && bEl.classList.contains('is-dragging')) continue;
        var bIdx = parseInt(bEl.getAttribute('data-sm-param-index'), 10);
        if (!isNaN(bIdx) && bIdx >= 0 && !updatedBasicIdx[bIdx] && C.updateBasicControlLive) {
          updatedBasicIdx[bIdx] = true;
          C.updateBasicControlLive(containerEl, bIdx, store.getParamValue(bIdx));
        }
        var bIdxY = parseInt(bEl.getAttribute('data-sm-param-index-y') || '-1', 10);
        if (!isNaN(bIdxY) && bIdxY >= 0 && !updatedBasicIdx[bIdxY] && C.updateBasicControlLive) {
          updatedBasicIdx[bIdxY] = true;
          C.updateBasicControlLive(containerEl, bIdxY, store.getParamValue(bIdxY));
        }
      }
      if (panelSpec && C.updateDisplaysLive) {
        C.updateDisplaysLive(containerEl, store, panelSpec, themeId, -1, 0);
      }
    }

    return {
      mount: function (container, store) {
        containerEl = container;
        storeRef = store;
        lastSynthId = null;
        editingIndex = -1;
        render();
      },
      update: function (store) {
        storeRef = store;
        if (editMode && activeEditor) {
          var synth = store && store.getSynth ? store.getSynth() : null;
          var panelSpec = getActivePanel(store, synth);
          if (synth && panelSpec && activeEditorSynthId === synth.id && activeEditorPanelId === String(panelSpec.id || '')) {
            return;
          }
        }
        if (typeof store.hasActiveGesture === 'function' && store.hasActiveGesture()) {
          updateLive(store);
          return;
        }
        render();
      },
      updateLive: updateLive,
      setPreviewMode: function (mode) {
        opts.previewMode = mode || '';
        render();
      },
      setPanelOverride: function (panelSpec) {
        opts.panelOverride = panelSpec || null;
        lastSynthId = null;
        render();
      },
      enterEditMode: function () {
        if (SM.PanelEditor && typeof SM.PanelEditor.createEditor === 'function') {
          editMode = true;
          render();
          return true;
        }
        return false;
      },
      exitEditMode: function () {
        teardownEditor();
        editMode = false;
        render();
      },
      isEditMode: function () {
        return Boolean(editMode);
      },
      unmount: function () {
        cleanupControlListeners();
        teardownEditor();
        editMode = false;
        if (containerEl) {
          containerEl.innerHTML = '';
        }
        containerEl = null;
        storeRef = null;
        lastSynthId = null;
        editingIndex = -1;
      }
    };
  }

  SM.Stages.register('panel_renderer', createPanelRendererStage);
})(window);
