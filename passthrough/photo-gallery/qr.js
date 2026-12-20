/* Zero-dependency QR encoder (byte mode, ECC M, versions 1–10). Draws onto Canvas. */
(function (global) {
  "use strict";

  var EXP = new Uint8Array(512);
  var LOG = new Uint8Array(256);
  (function initGf() {
    var x = 1;
    for (var i = 0; i < 255; i++) {
      EXP[i] = x;
      LOG[x] = i;
      x <<= 1;
      if (x & 0x100) x ^= 0x11d;
    }
    for (i = 255; i < 512; i++) EXP[i] = EXP[i - 255];
  })();

  function gfMul(a, b) {
    if (!a || !b) return 0;
    return EXP[LOG[a] + LOG[b]];
  }

  function rsGenerator(ecLen) {
    var poly = [1];
    for (var i = 0; i < ecLen; i++) {
      var next = new Array(poly.length + 1);
      for (var j = 0; j < next.length; j++) next[j] = 0;
      for (j = 0; j < poly.length; j++) {
        next[j] ^= poly[j];
        next[j + 1] ^= gfMul(poly[j], EXP[i]);
      }
      poly = next;
    }
    return poly;
  }

  function rsEncode(data, ecLen) {
    var gen = rsGenerator(ecLen);
    var res = new Array(ecLen);
    var i, j;
    for (i = 0; i < ecLen; i++) res[i] = 0;
    for (i = 0; i < data.length; i++) {
      var factor = data[i] ^ res[0];
      res.shift();
      res.push(0);
      if (!factor) continue;
      for (j = 0; j < ecLen; j++) res[j] ^= gfMul(gen[j + 1], factor);
    }
    return res;
  }

  /* ECC M: [totalCw, ecPerBlock, g1Blocks, g1Data, g2Blocks, g2Data] */
  var VERS = {
    1: [26, 10, 1, 16, 0, 0],
    2: [44, 16, 1, 28, 0, 0],
    3: [70, 26, 1, 44, 0, 0],
    4: [100, 18, 2, 32, 0, 0],
    5: [134, 24, 2, 43, 0, 0],
    6: [172, 16, 4, 27, 0, 0],
    7: [196, 18, 4, 31, 0, 0],
    8: [242, 22, 2, 38, 2, 39],
    9: [292, 22, 3, 36, 2, 37],
    10: [346, 26, 4, 43, 1, 44]
  };

  var ALIGN = {
    1: [],
    2: [6, 18],
    3: [6, 22],
    4: [6, 26],
    5: [6, 30],
    6: [6, 34],
    7: [6, 22, 38],
    8: [6, 24, 42],
    9: [6, 26, 46],
    10: [6, 28, 50]
  };

  var REMAINDER = { 1: 0, 2: 7, 3: 7, 4: 7, 5: 7, 6: 7, 7: 0, 8: 0, 9: 0, 10: 0 };

  function dataCapacity(ver) {
    var v = VERS[ver];
    return v[2] * v[3] + v[4] * v[5];
  }

  function utf8Bytes(text) {
    if (typeof TextEncoder !== "undefined") return Array.prototype.slice.call(new TextEncoder().encode(text));
    var out = [];
    for (var i = 0; i < text.length; i++) {
      var c = text.charCodeAt(i);
      if (c < 0x80) out.push(c);
      else if (c < 0x800) out.push(0xc0 | (c >> 6), 0x80 | (c & 63));
      else if (c >= 0xd800 && c <= 0xdbff && i + 1 < text.length) {
        var c2 = text.charCodeAt(++i);
        var u = 0x10000 + ((c & 0x3ff) << 10) + (c2 & 0x3ff);
        out.push(0xf0 | (u >> 18), 0x80 | ((u >> 12) & 63), 0x80 | ((u >> 6) & 63), 0x80 | (u & 63));
      } else out.push(0xe0 | (c >> 12), 0x80 | ((c >> 6) & 63), 0x80 | (c & 63));
    }
    return out;
  }

  function chooseVersion(byteLen) {
    for (var v = 1; v <= 10; v++) {
      var countBits = v < 10 ? 8 : 16;
      var need = 4 + countBits + byteLen * 8 + 4;
      if (Math.ceil(need / 8) <= dataCapacity(v)) return v;
    }
    throw new Error("内容过长，无法生成二维码");
  }

  function BitBuf() {
    this.bits = [];
  }
  BitBuf.prototype.put = function (val, len) {
    for (var i = len - 1; i >= 0; i--) this.bits.push((val >>> i) & 1);
  };
  BitBuf.prototype.toBytes = function (cap) {
    while (this.bits.length % 8) this.bits.push(0);
    var bytes = [];
    for (var i = 0; i < this.bits.length; i += 8) {
      var b = 0;
      for (var j = 0; j < 8; j++) b = (b << 1) | this.bits[i + j];
      bytes.push(b);
    }
    var pad = [0xec, 0x11];
    var p = 0;
    while (bytes.length < cap) bytes.push(pad[p++ % 2]);
    return bytes.slice(0, cap);
  };

  function encodeData(text, ver) {
    var bytes = utf8Bytes(text);
    var cap = dataCapacity(ver);
    var buf = new BitBuf();
    buf.put(0x4, 4);
    buf.put(bytes.length, ver < 10 ? 8 : 16);
    for (var i = 0; i < bytes.length; i++) buf.put(bytes[i], 8);
    var remain = cap * 8 - buf.bits.length;
    buf.put(0, Math.min(4, Math.max(0, remain)));
    return buf.toBytes(cap);
  }

  function interleave(data, ver) {
    var spec = VERS[ver];
    var ecLen = spec[1];
    var blocks = [];
    var offset = 0;
    var i, b;
    for (i = 0; i < spec[2]; i++) {
      var d1 = data.slice(offset, offset + spec[3]);
      offset += spec[3];
      blocks.push({ data: d1, ec: rsEncode(d1, ecLen) });
    }
    for (i = 0; i < spec[4]; i++) {
      var d2 = data.slice(offset, offset + spec[5]);
      offset += spec[5];
      blocks.push({ data: d2, ec: rsEncode(d2, ecLen) });
    }
    var out = [];
    var maxData = Math.max(spec[3], spec[5] || 0);
    for (i = 0; i < maxData; i++) {
      for (b = 0; b < blocks.length; b++) if (i < blocks[b].data.length) out.push(blocks[b].data[i]);
    }
    for (i = 0; i < ecLen; i++) {
      for (b = 0; b < blocks.length; b++) out.push(blocks[b].ec[i]);
    }
    return out;
  }

  function sizeOf(ver) { return 21 + (ver - 1) * 4; }

  function makeMatrix(ver) {
    var n = sizeOf(ver);
    var m = [];
    var reserved = [];
    var r, c;
    for (r = 0; r < n; r++) {
      m[r] = [];
      reserved[r] = [];
      for (c = 0; c < n; c++) {
        m[r][c] = 0;
        reserved[r][c] = 0;
      }
    }
    return { n: n, m: m, reserved: reserved };
  }

  function setMod(g, r, c, v, lock) {
    if (r < 0 || c < 0 || r >= g.n || c >= g.n) return;
    g.m[r][c] = v ? 1 : 0;
    if (lock) g.reserved[r][c] = 1;
  }

  function placeFinder(g, r0, c0) {
    for (var r = -1; r <= 7; r++) {
      for (var c = -1; c <= 7; c++) {
        var rr = r0 + r, cc = c0 + c;
        if (rr < 0 || cc < 0 || rr >= g.n || cc >= g.n) continue;
        var on = r >= 0 && r <= 6 && c >= 0 && c <= 6 &&
          (r === 0 || r === 6 || c === 0 || c === 6 || (r >= 2 && r <= 4 && c >= 2 && c <= 4));
        setMod(g, rr, cc, on, true);
      }
    }
  }

  function placeAlign(g, ver) {
    var pos = ALIGN[ver];
    for (var i = 0; i < pos.length; i++) {
      for (var j = 0; j < pos.length; j++) {
        var r = pos[i], c = pos[j];
        if (g.reserved[r][c]) continue;
        for (var dr = -2; dr <= 2; dr++) {
          for (var dc = -2; dc <= 2; dc++) {
            var on = Math.max(Math.abs(dr), Math.abs(dc)) !== 1;
            setMod(g, r + dr, c + dc, on, true);
          }
        }
      }
    }
  }

  function placeTiming(g) {
    for (var i = 8; i < g.n - 8; i++) {
      if (!g.reserved[6][i]) setMod(g, 6, i, i % 2 === 0, true);
      if (!g.reserved[i][6]) setMod(g, i, 6, i % 2 === 0, true);
    }
  }

  function reserveFormat(g) {
    var n = g.n, i;
    for (i = 0; i < 9; i++) {
      if (i !== 6) {
        g.reserved[8][i] = 1;
        g.reserved[i][8] = 1;
      }
    }
    g.reserved[8][7] = 1;
    g.reserved[8][8] = 1;
    g.reserved[7][8] = 1;
    for (i = 0; i < 8; i++) {
      g.reserved[8][n - 1 - i] = 1;
      g.reserved[n - 1 - i][8] = 1;
    }
    setMod(g, n - 8, 8, 1, true);
  }

  function bchFormat(data) {
    var d = data << 10;
    var g = 0x537;
    for (var i = 14; i >= 10; i--) {
      if ((d >>> i) & 1) d ^= g << (i - 10);
    }
    return ((data << 10) | d) ^ 0x5412;
  }

  function bchVersion(ver) {
    var d = ver << 12;
    var g = 0x1f25;
    for (var i = 17; i >= 12; i--) {
      if ((d >>> i) & 1) d ^= g << (i - 12);
    }
    return (ver << 12) | d;
  }

  function placeFormat(g, mask) {
    var bits = bchFormat((0x0 << 3) | mask); /* ECC M = 00 */
    var n = g.n, i;
    for (i = 0; i < 15; i++) {
      var bit = (bits >>> (14 - i)) & 1;
      if (i < 6) setMod(g, 8, i, bit, true);
      else if (i === 6) setMod(g, 8, 7, bit, true);
      else if (i === 7) setMod(g, 8, 8, bit, true);
      else if (i === 8) setMod(g, 7, 8, bit, true);
      else setMod(g, 14 - i, 8, bit, true);

      if (i < 7) setMod(g, n - 1 - i, 8, bit, true);
      else setMod(g, 8, n - 15 + i, bit, true);
    }
  }

  function placeVersion(g, ver) {
    if (ver < 7) return;
    var bits = bchVersion(ver);
    var n = g.n;
    for (var i = 0; i < 18; i++) {
      var bit = (bits >>> i) & 1;
      var r = Math.floor(i / 3);
      var c = n - 11 + (i % 3);
      setMod(g, r, c, bit, true);
      setMod(g, c, r, bit, true);
    }
  }

  function maskFn(id, r, c) {
    switch (id) {
      case 0: return (r + c) % 2 === 0;
      case 1: return r % 2 === 0;
      case 2: return c % 3 === 0;
      case 3: return (r + c) % 3 === 0;
      case 4: return (Math.floor(r / 2) + Math.floor(c / 3)) % 2 === 0;
      case 5: return ((r * c) % 2) + ((r * c) % 3) === 0;
      case 6: return (((r * c) % 2) + ((r * c) % 3)) % 2 === 0;
      default: return (((r + c) % 2) + ((r * c) % 3)) % 2 === 0;
    }
  }

  function placeData(g, codewords, mask) {
    var n = g.n;
    var bits = [];
    for (var i = 0; i < codewords.length; i++) {
      for (var b = 7; b >= 0; b--) bits.push((codewords[i] >>> b) & 1);
    }
    var rem = REMAINDER[(n - 17) / 4] || 0;
    for (i = 0; i < rem; i++) bits.push(0);
    var idx = 0;
    var dir = -1;
    var row = n - 1;
    for (var col = n - 1; col > 0; col -= 2) {
      if (col === 6) col--;
      while (true) {
        for (var k = 0; k < 2; k++) {
          var c = col - k;
          if (!g.reserved[row][c]) {
            var bit = idx < bits.length ? bits[idx++] : 0;
            if (maskFn(mask, row, c)) bit ^= 1;
            g.m[row][c] = bit;
          }
        }
        row += dir;
        if (row < 0 || row >= n) {
          row -= dir;
          dir = -dir;
          break;
        }
      }
    }
  }

  function penalty(g) {
    var n = g.n, m = g.m, score = 0, r, c, run, last;
    for (r = 0; r < n; r++) {
      run = 1; last = m[r][0];
      for (c = 1; c < n; c++) {
        if (m[r][c] === last) { run++; if (run === 5) score += 3; else if (run > 5) score++; }
        else { run = 1; last = m[r][c]; }
      }
    }
    for (c = 0; c < n; c++) {
      run = 1; last = m[0][c];
      for (r = 1; r < n; r++) {
        if (m[r][c] === last) { run++; if (run === 5) score += 3; else if (run > 5) score++; }
        else { run = 1; last = m[r][c]; }
      }
    }
    for (r = 0; r < n - 1; r++) {
      for (c = 0; c < n - 1; c++) {
        var v = m[r][c];
        if (v === m[r][c + 1] && v === m[r + 1][c] && v === m[r + 1][c + 1]) score += 3;
      }
    }
    var pat1 = [1, 0, 1, 1, 1, 0, 1, 0, 0, 0, 0];
    var pat2 = [0, 0, 0, 0, 1, 0, 1, 1, 1, 0, 1];
    function match(arr, pat, s) {
      for (var i = 0; i < 11; i++) if (arr[s + i] !== pat[i]) return false;
      return true;
    }
    for (r = 0; r < n; r++) {
      for (c = 0; c <= n - 11; c++) {
        if (match(m[r], pat1, c) || match(m[r], pat2, c)) score += 40;
      }
    }
    for (c = 0; c < n; c++) {
      var col = [];
      for (r = 0; r < n; r++) col.push(m[r][c]);
      for (r = 0; r <= n - 11; r++) {
        if (match(col, pat1, r) || match(col, pat2, r)) score += 40;
      }
    }
    var dark = 0;
    for (r = 0; r < n; r++) for (c = 0; c < n; c++) dark += m[r][c];
    var pct = (dark * 100) / (n * n);
    score += Math.floor(Math.abs(pct - 50) / 5) * 10;
    return score;
  }

  function cloneGrid(g) {
    var n = g.n, m = [], reserved = [], r, c;
    for (r = 0; r < n; r++) {
      m[r] = g.m[r].slice();
      reserved[r] = g.reserved[r].slice();
    }
    return { n: n, m: m, reserved: reserved };
  }

  function buildMatrix(text) {
    var bytes = utf8Bytes(String(text || ""));
    var ver = chooseVersion(bytes.length);
    var data = encodeData(String(text || ""), ver);
    var codewords = interleave(data, ver);
    var base = makeMatrix(ver);
    placeFinder(base, 0, 0);
    placeFinder(base, 0, base.n - 7);
    placeFinder(base, base.n - 7, 0);
    placeAlign(base, ver);
    placeTiming(base);
    reserveFormat(base);
    placeVersion(base, ver);

    var best = null, bestScore = Infinity, bestMask = 0;
    for (var mask = 0; mask < 8; mask++) {
      var g = cloneGrid(base);
      placeData(g, codewords, mask);
      placeFormat(g, mask);
      var sc = penalty(g);
      if (sc < bestScore) {
        bestScore = sc;
        best = g;
        bestMask = mask;
      }
    }
    return { version: ver, mask: bestMask, size: best.n, modules: best.m };
  }

  function draw(canvas, text, opts) {
    opts = opts || {};
    var qr = buildMatrix(text);
    var margin = opts.margin == null ? 4 : opts.margin;
    var dark = opts.dark || "#111827";
    var light = opts.light || "#ffffff";
    var dim = qr.size + margin * 2;
    var px = opts.size || 280;
    var scale = Math.max(1, Math.floor(px / dim));
    canvas.width = dim * scale;
    canvas.height = dim * scale;
    var ctx = canvas.getContext("2d");
    ctx.fillStyle = light;
    ctx.fillRect(0, 0, canvas.width, canvas.height);
    ctx.fillStyle = dark;
    for (var r = 0; r < qr.size; r++) {
      for (var c = 0; c < qr.size; c++) {
        if (qr.modules[r][c]) ctx.fillRect((c + margin) * scale, (r + margin) * scale, scale, scale);
      }
    }
    return qr;
  }

  function toDataURL(text, size) {
    var canvas = document.createElement("canvas");
    draw(canvas, text, { size: size || 280 });
    return canvas.toDataURL("image/png");
  }

  global.BWQR = {
    buildMatrix: buildMatrix,
    draw: draw,
    toDataURL: toDataURL
  };

  if (typeof module !== "undefined" && module.exports) module.exports = global.BWQR;
})(typeof window !== "undefined" ? window : global);
