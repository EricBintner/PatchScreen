/* Zero-Dependency ISO/IEC 18004 QR Code Byte-Mode Encoder & Inline SVG Renderer
 * Supports Versions 1..8, ECC Level L (UTF-8 payloads up to 192 bytes, incl. #token= LAN URLs).
 * Real GF(256) 0x11D Reed-Solomon, block interleaving, finder/timing/alignment patterns,
 * 8-mask N1..N4 penalty evaluation, BCH(15,5) format info, Golay(18,6) version info, quiet zone.
 * Strict ES2017, zero modules, zero external URLs, Safari 12-safe.
 */
(function (window) {
  'use strict';

  var SM = (window.PatchScreen = window.PatchScreen || {});

  /* ISO/IEC 18004 Table 9 — ECC Level L (01) parameters for Versions 1..8 */
  var VERSION_TABLE_L = [
    null,
    { version: 1, size: 21, totalData: 19,  ecPerBlock: 7,  numBlocks: 1, align: [] },
    { version: 2, size: 25, totalData: 34,  ecPerBlock: 10, numBlocks: 1, align: [6, 18] },
    { version: 3, size: 29, totalData: 55,  ecPerBlock: 15, numBlocks: 1, align: [6, 22] },
    { version: 4, size: 33, totalData: 80,  ecPerBlock: 20, numBlocks: 1, align: [6, 26] },
    { version: 5, size: 37, totalData: 108, ecPerBlock: 26, numBlocks: 1, align: [6, 30] },
    { version: 6, size: 41, totalData: 136, ecPerBlock: 18, numBlocks: 2, align: [6, 34] },
    { version: 7, size: 45, totalData: 156, ecPerBlock: 20, numBlocks: 2, align: [6, 22, 38] },
    { version: 8, size: 49, totalData: 194, ecPerBlock: 24, numBlocks: 2, align: [6, 24, 42] }
  ];

  /* GF(256) with primitive polynomial x^8 + x^4 + x^3 + x^2 + 1 (0x11D) */
  var GF_EXP = new Array(512);
  var GF_LOG = new Array(256);

  (function initGaloisField() {
    var x = 1;
    var i;
    for (i = 0; i < 255; i++) {
      GF_EXP[i] = x;
      GF_LOG[x] = i;
      x = x << 1;
      if ((x & 0x100) !== 0) {
        x = x ^ 0x11d;
      }
    }
    for (i = 255; i < 512; i++) {
      GF_EXP[i] = GF_EXP[i - 255];
    }
    GF_LOG[0] = 0;
  })();

  function gfMul(a, b) {
    if (a === 0 || b === 0) return 0;
    return GF_EXP[GF_LOG[a] + GF_LOG[b]];
  }

  function rsGeneratorPoly(degree) {
    var poly = [1];
    var i;
    var j;
    for (i = 0; i < degree; i++) {
      var next = new Array(poly.length + 1);
      for (j = 0; j < next.length; j++) next[j] = 0;
      var root = GF_EXP[i];
      for (j = 0; j < poly.length; j++) {
        next[j] = next[j] ^ poly[j];
        next[j + 1] = next[j + 1] ^ gfMul(poly[j], root);
      }
      poly = next;
    }
    return poly.slice(1);
  }

  function rsRemainder(dataBytes, degree) {
    var gen = rsGeneratorPoly(degree);
    var rem = new Array(degree);
    var i;
    var j;
    for (i = 0; i < degree; i++) rem[i] = 0;
    for (i = 0; i < dataBytes.length; i++) {
      var factor = (dataBytes[i] ^ rem[0]) & 0xff;
      for (j = 0; j < degree - 1; j++) {
        rem[j] = rem[j + 1] ^ gfMul(gen[j], factor);
      }
      rem[degree - 1] = gfMul(gen[degree - 1], factor);
    }
    return rem;
  }

  function encodeUtf8Bytes(str) {
    var s = String(str == null ? '' : str);
    var out = [];
    var i;
    for (i = 0; i < s.length; i++) {
      var c = s.charCodeAt(i);
      if (c < 0x80) {
        out.push(c);
      } else if (c < 0x800) {
        out.push(0xc0 | (c >> 6));
        out.push(0x80 | (c & 0x3f));
      } else if (c >= 0xd800 && c <= 0xdbff && i + 1 < s.length) {
        var c2 = s.charCodeAt(i + 1);
        if (c2 >= 0xdc00 && c2 <= 0xdfff) {
          var cp = ((c - 0xd800) << 10) + (c2 - 0xdc00) + 0x10000;
          out.push(0xf0 | (cp >> 18));
          out.push(0x80 | ((cp >> 12) & 0x3f));
          out.push(0x80 | ((cp >> 6) & 0x3f));
          out.push(0x80 | (cp & 0x3f));
          i += 1;
        } else {
          out.push(0xe0 | (c >> 12));
          out.push(0x80 | ((c >> 6) & 0x3f));
          out.push(0x80 | (c & 0x3f));
        }
      } else {
        out.push(0xe0 | (c >> 12));
        out.push(0x80 | ((c >> 6) & 0x3f));
        out.push(0x80 | (c & 0x3f));
      }
    }
    return out;
  }

  function chooseVersion(byteLen, minVersion) {
    var startV = typeof minVersion === 'number' && minVersion >= 1 ? Math.floor(minVersion) : 1;
    if (startV > 8) startV = 8;
    for (var v = startV; v <= 8; v++) {
      var spec = VERSION_TABLE_L[v];
      /* Byte mode in V1..V9 uses 4-bit mode (0100) + 8-bit length = 12 header bits */
      var maxBytes = Math.floor((spec.totalData * 8 - 12) / 8);
      if (byteLen <= maxBytes) {
        return spec;
      }
    }
    return null;
  }

  function pushBits(bits, val, len) {
    for (var i = len - 1; i >= 0; i--) {
      bits.push((val >>> i) & 1);
    }
  }

  function buildCodewords(utf8Bytes, spec) {
    var bits = [];
    var capacityBits = spec.totalData * 8;
    var i;
    /* Mode indicator: Byte mode = 0100 */
    pushBits(bits, 0x04, 4);
    /* Character count indicator (8 bits for Versions 1..9 Byte mode) */
    pushBits(bits, utf8Bytes.length, 8);
    for (i = 0; i < utf8Bytes.length; i++) {
      pushBits(bits, utf8Bytes[i], 8);
    }
    /* Terminator: up to 4 zero bits */
    var termLen = Math.min(4, capacityBits - bits.length);
    for (i = 0; i < termLen; i++) {
      bits.push(0);
    }
    /* Pad to byte boundary */
    while (bits.length % 8 !== 0) {
      bits.push(0);
    }
    var dataWords = [];
    for (i = 0; i < bits.length; i += 8) {
      var b = 0;
      for (var k = 0; k < 8; k++) {
        b = (b << 1) | bits[i + k];
      }
      dataWords.push(b);
    }
    /* Alternate pad codewords 0xEC, 0x11 */
    var padIdx = 0;
    while (dataWords.length < spec.totalData) {
      dataWords.push(padIdx % 2 === 0 ? 0xec : 0x11);
      padIdx += 1;
    }

    /* Split into blocks, compute Reed-Solomon EC per block, and interleave */
    var numBlocks = spec.numBlocks;
    var dataPerBlock = spec.totalData / numBlocks;
    var dataBlocks = [];
    var ecBlocks = [];
    var bIdx;
    for (bIdx = 0; bIdx < numBlocks; bIdx++) {
      var start = bIdx * dataPerBlock;
      var slice = dataWords.slice(start, start + dataPerBlock);
      dataBlocks.push(slice);
      ecBlocks.push(rsRemainder(slice, spec.ecPerBlock));
    }

    var finalWords = [];
    for (i = 0; i < dataPerBlock; i++) {
      for (bIdx = 0; bIdx < numBlocks; bIdx++) {
        finalWords.push(dataBlocks[bIdx][i]);
      }
    }
    for (i = 0; i < spec.ecPerBlock; i++) {
      for (bIdx = 0; bIdx < numBlocks; bIdx++) {
        finalWords.push(ecBlocks[bIdx][i]);
      }
    }
    return finalWords;
  }

  function makeGrid(size, fillVal) {
    var rows = new Array(size);
    for (var y = 0; y < size; y++) {
      var r = new Array(size);
      for (var x = 0; x < size; x++) {
        r[x] = fillVal;
      }
      rows[y] = r;
    }
    return rows;
  }

  function cloneGrid(grid) {
    var size = grid.length;
    var out = new Array(size);
    for (var y = 0; y < size; y++) {
      out[y] = grid[y].slice();
    }
    return out;
  }

  function setFunctionModule(modules, isFunc, x, y, dark) {
    var size = modules.length;
    if (x < 0 || y < 0 || x >= size || y >= size) return;
    modules[y][x] = dark ? 1 : 0;
    isFunc[y][x] = true;
  }

  function drawFinder(modules, isFunc, topX, topY) {
    for (var dy = -1; dy <= 7; dy++) {
      for (var dx = -1; dx <= 7; dx++) {
        var xx = topX + dx;
        var yy = topY + dy;
        var inOuter = dx >= 0 && dx <= 6 && dy >= 0 && dy <= 6;
        var onRing = dx === 0 || dx === 6 || dy === 0 || dy === 6;
        var inCenter = dx >= 2 && dx <= 4 && dy >= 2 && dy <= 4;
        var dark = inOuter && (onRing || inCenter);
        setFunctionModule(modules, isFunc, xx, yy, dark);
      }
    }
  }

  function drawAlignment(modules, isFunc, centerX, centerY) {
    for (var dy = -2; dy <= 2; dy++) {
      for (var dx = -2; dx <= 2; dx++) {
        var dist = Math.max(Math.abs(dx), Math.abs(dy));
        setFunctionModule(modules, isFunc, centerX + dx, centerY + dy, dist !== 1);
      }
    }
  }

  /* BCH(15, 5) Format Info for ECC Level L (bits 01) and mask 0..7 */
  function computeFormatBitsL(mask) {
    var data = (0x01 << 3) | (mask & 0x07);
    var rem = data;
    for (var i = 0; i < 10; i++) {
      rem = (rem << 1) ^ (((rem >>> 9) & 1) * 0x537);
    }
    return (((data << 10) | rem) ^ 0x5412) & 0x7fff;
  }

  function drawFormatInfo(modules, isFunc, mask) {
    var size = modules.length;
    var bits = computeFormatBitsL(mask);
    var i;
    /* Top-left copy */
    for (i = 0; i <= 5; i++) {
      setFunctionModule(modules, isFunc, 8, i, ((bits >>> i) & 1) !== 0);
    }
    setFunctionModule(modules, isFunc, 8, 7, ((bits >>> 6) & 1) !== 0);
    setFunctionModule(modules, isFunc, 8, 8, ((bits >>> 7) & 1) !== 0);
    setFunctionModule(modules, isFunc, 7, 8, ((bits >>> 8) & 1) !== 0);
    for (i = 9; i < 15; i++) {
      setFunctionModule(modules, isFunc, 14 - i, 8, ((bits >>> i) & 1) !== 0);
    }
    /* Top-right & bottom-left split copy */
    for (i = 0; i < 8; i++) {
      setFunctionModule(modules, isFunc, size - 1 - i, 8, ((bits >>> i) & 1) !== 0);
    }
    for (i = 8; i < 15; i++) {
      setFunctionModule(modules, isFunc, 8, size - 15 + i, ((bits >>> i) & 1) !== 0);
    }
    /* Fixed dark module */
    setFunctionModule(modules, isFunc, 8, size - 8, true);
  }

  /* Golay(18, 6) Version Info for Version >= 7 */
  function drawVersionInfo(modules, isFunc, version) {
    if (version < 7) return;
    var size = modules.length;
    var rem = version;
    var i;
    for (i = 0; i < 12; i++) {
      rem = (rem << 1) ^ (((rem >>> 11) & 1) * 0x1f25);
    }
    var bits = ((version << 12) | rem) & 0x3ffff;
    for (i = 0; i < 18; i++) {
      var dark = ((bits >>> i) & 1) !== 0;
      var a = size - 11 + (i % 3);
      var b = Math.floor(i / 3);
      setFunctionModule(modules, isFunc, a, b, dark);
      setFunctionModule(modules, isFunc, b, a, dark);
    }
  }

  function drawFunctionPatterns(modules, isFunc, spec) {
    var size = spec.size;
    var i;
    var j;

    /* 3 Finder patterns + separators */
    drawFinder(modules, isFunc, 0, 0);
    drawFinder(modules, isFunc, size - 7, 0);
    drawFinder(modules, isFunc, 0, size - 7);

    /* Timing patterns */
    for (i = 8; i < size - 8; i++) {
      var dark = (i % 2) === 0;
      setFunctionModule(modules, isFunc, i, 6, dark);
      setFunctionModule(modules, isFunc, 6, i, dark);
    }

    /* Alignment patterns (skipping the 3 finder corners) */
    var coords = spec.align;
    for (i = 0; i < coords.length; i++) {
      for (j = 0; j < coords.length; j++) {
        var cx = coords[i];
        var cy = coords[j];
        var overlapsFinder =
          (cx <= 8 && cy <= 8) ||
          (cx >= size - 9 && cy <= 8) ||
          (cx <= 8 && cy >= size - 9);
        if (!overlapsFinder) {
          drawAlignment(modules, isFunc, cx, cy);
        }
      }
    }

    /* Reserve format bits (dummy mask 0) & version bits */
    drawFormatInfo(modules, isFunc, 0);
    drawVersionInfo(modules, isFunc, spec.version);
  }

  function placeDataZigzag(modules, isFunc, codewords) {
    var size = modules.length;
    var bitIdx = 0;
    var totalBits = codewords.length * 8;
    var upward = true;

    for (var right = size - 1; right >= 1; right -= 2) {
      if (right === 6) {
        right = 5; /* Skip vertical timing line */
      }
      for (var step = 0; step < size; step++) {
        var y = upward ? (size - 1 - step) : step;
        for (var dx = 0; dx < 2; dx++) {
          var x = right - dx;
          if (!isFunc[y][x]) {
            var dark = 0;
            if (bitIdx < totalBits) {
              var word = codewords[bitIdx >>> 3];
              dark = (word >>> (7 - (bitIdx & 7))) & 1;
              bitIdx += 1;
            }
            modules[y][x] = dark;
          }
        }
      }
      upward = !upward;
    }
  }

  function maskBit(mask, x, y) {
    if (mask === 0) return (y + x) % 2 === 0;
    if (mask === 1) return y % 2 === 0;
    if (mask === 2) return x % 3 === 0;
    if (mask === 3) return (y + x) % 3 === 0;
    if (mask === 4) return (Math.floor(y / 2) + Math.floor(x / 3)) % 2 === 0;
    if (mask === 5) return ((y * x) % 2) + ((y * x) % 3) === 0;
    if (mask === 6) return (((y * x) % 2) + ((y * x) % 3)) % 2 === 0;
    return (((y + x) % 2) + ((y * x) % 3)) % 2 === 0;
  }

  function applyMask(modules, isFunc, mask) {
    var size = modules.length;
    for (var y = 0; y < size; y++) {
      for (var x = 0; x < size; x++) {
        if (!isFunc[y][x] && maskBit(mask, x, y)) {
          modules[y][x] = modules[y][x] ^ 1;
        }
      }
    }
  }

  function scoreLineRuns(line) {
    var score = 0;
    var runColor = line[0];
    var runLen = 1;
    for (var i = 1; i < line.length; i++) {
      if (line[i] === runColor) {
        runLen += 1;
      } else {
        if (runLen >= 5) score += 3 + (runLen - 5);
        runColor = line[i];
        runLen = 1;
      }
    }
    if (runLen >= 5) score += 3 + (runLen - 5);
    return score;
  }

  function scoreLineFinderLike(line) {
    /* ISO/IEC 18004 N3: 1:1:3:1:1 dark-light-dark-light-dark with 4 light modules on either side */
    var score = 0;
    var n = line.length;
    for (var i = 0; i <= n - 11; i++) {
      var p1 =
        line[i] === 1 && line[i + 1] === 0 &&
        line[i + 2] === 1 && line[i + 3] === 1 && line[i + 4] === 1 &&
        line[i + 5] === 0 && line[i + 6] === 1 &&
        line[i + 7] === 0 && line[i + 8] === 0 && line[i + 9] === 0 && line[i + 10] === 0;
      var p2 =
        line[i] === 0 && line[i + 1] === 0 && line[i + 2] === 0 && line[i + 3] === 0 &&
        line[i + 4] === 1 && line[i + 5] === 0 &&
        line[i + 6] === 1 && line[i + 7] === 1 && line[i + 8] === 1 &&
        line[i + 9] === 0 && line[i + 10] === 1;
      if (p1 || p2) {
        score += 40;
      }
    }
    return score;
  }

  function computePenalty(modules) {
    var size = modules.length;
    var penalty = 0;
    var x;
    var y;

    /* N1 & N3 on rows */
    for (y = 0; y < size; y++) {
      penalty += scoreLineRuns(modules[y]);
      penalty += scoreLineFinderLike(modules[y]);
    }
    /* N1 & N3 on columns */
    var col = new Array(size);
    for (x = 0; x < size; x++) {
      for (y = 0; y < size; y++) {
        col[y] = modules[y][x];
      }
      penalty += scoreLineRuns(col);
      penalty += scoreLineFinderLike(col);
    }
    /* N2: 2x2 blocks of identical color */
    for (y = 0; y < size - 1; y++) {
      for (x = 0; x < size - 1; x++) {
        var c = modules[y][x];
        if (c === modules[y][x + 1] && c === modules[y + 1][x] && c === modules[y + 1][x + 1]) {
          penalty += 3;
        }
      }
    }
    /* N4: dark module ratio balance */
    var darkCount = 0;
    for (y = 0; y < size; y++) {
      for (x = 0; x < size; x++) {
        if (modules[y][x] === 1) darkCount += 1;
      }
    }
    var total = size * size;
    var k = Math.ceil(Math.abs(darkCount * 20 - total * 10) / total) - 1;
    if (k > 0) {
      penalty += k * 10;
    }
    return penalty;
  }

  function escapeAttr(val) {
    if (SM.Dom && typeof SM.Dom.escapeHtml === 'function') {
      return SM.Dom.escapeHtml(val);
    }
    return String(val == null ? '' : val)
      .replace(/&/g, '&amp;')
      .replace(/</g, '&lt;')
      .replace(/>/g, '&gt;')
      .replace(/"/g, '&quot;')
      .replace(/'/g, '&#39;');
  }

  function encodeMatrix(text, opts) {
    var o = opts || {};
    var str = String(text == null ? '' : text);
    if (!str.length) {
      return { ok: false, error: 'QR text cannot be empty' };
    }
    var utf8 = encodeUtf8Bytes(str);
    var spec = chooseVersion(utf8.length, o.minVersion);
    if (!spec) {
      return { ok: false, error: 'QR payload exceeds Version 8-L capacity (192 bytes)' };
    }

    var codewords = buildCodewords(utf8, spec);
    var baseModules = makeGrid(spec.size, 0);
    var isFunc = makeGrid(spec.size, false);
    drawFunctionPatterns(baseModules, isFunc, spec);
    placeDataZigzag(baseModules, isFunc, codewords);

    var bestMask = 0;
    var bestGrid = null;
    var bestScore = Infinity;

    if (typeof o.mask === 'number' && o.mask >= 0 && o.mask <= 7) {
      bestMask = Math.floor(o.mask);
      bestGrid = cloneGrid(baseModules);
      applyMask(bestGrid, isFunc, bestMask);
      drawFormatInfo(bestGrid, isFunc, bestMask);
    } else {
      for (var m = 0; m < 8; m++) {
        var candidate = cloneGrid(baseModules);
        applyMask(candidate, isFunc, m);
        drawFormatInfo(candidate, isFunc, m);
        var score = computePenalty(candidate);
        if (score < bestScore) {
          bestScore = score;
          bestMask = m;
          bestGrid = candidate;
        }
      }
    }

    return {
      ok: true,
      version: spec.version,
      size: spec.size,
      mask: bestMask,
      byteLength: utf8.length,
      modules: bestGrid
    };
  }

  function renderSvg(text, opts) {
    var o = opts || {};
    var mat = encodeMatrix(text, o);
    if (!mat || !mat.ok) {
      return '';
    }
    var quiet = typeof o.quietZone === 'number' && o.quietZone >= 0 ? Math.floor(o.quietZone) : 4;
    var vb = mat.size + quiet * 2;
    var px = typeof o.pxSize === 'number' && o.pxSize > 0 ? Math.floor(o.pxSize) : 132;
    var ariaLabel = o.ariaLabel ? String(o.ariaLabel) : 'Pairing QR Code';
    var fg = o.fg ? String(o.fg) : '#0B0D10';
    var bg = o.bg ? String(o.bg) : '#FFFFFF';

    var pathParts = [];
    for (var y = 0; y < mat.size; y++) {
      var row = mat.modules[y];
      var x = 0;
      while (x < mat.size) {
        if (row[x] === 1) {
          var run = 1;
          while (x + run < mat.size && row[x + run] === 1) {
            run += 1;
          }
          pathParts.push('M' + (x + quiet) + ' ' + (y + quiet) + 'h' + run + 'v1h-' + run + 'z');
          x += run;
        } else {
          x += 1;
        }
      }
    }

    return (
      '<svg class="sm-qr-svg" viewBox="0 0 ' + vb + ' ' + vb + '" ' +
      'width="' + px + '" height="' + px + '" shape-rendering="crispEdges" ' +
      'role="img" aria-label="' + escapeAttr(ariaLabel) + '" ' +
      'data-sm-qr-version="' + mat.version + '" data-sm-qr-size="' + mat.size + '">' +
      '<rect x="0" y="0" width="' + vb + '" height="' + vb + '" rx="2" fill="' + escapeAttr(bg) + '"/>' +
      '<path fill="' + escapeAttr(fg) + '" d="' + pathParts.join('') + '"/>' +
      '</svg>'
    );
  }

  SM.QrCode = {
    encodeMatrix: encodeMatrix,
    renderSvg: renderSvg
  };
})(window);
