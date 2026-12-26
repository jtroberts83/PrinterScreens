'use strict';
// Draws the "layers printed so far" picture from the print's G-code. Runs in its own thread, so big
// files never slow down the screens. JavaScript version of the snapmaker_gcode_preview.py drawing.
const { parentPort, workerData } = require('node:worker_threads');
const zlib = require('node:zlib');
const SIZE = 480, SS = 2, N = SIZE * SS, BG = [11, 15, 20], GHOST = [62, 72, 90], FOOT = [74, 84, 102];
const MIN_LEN2 = 0.3 * 0.3, YAW = -35 * Math.PI / 180, PITCH = 32 * Math.PI / 180;

class Grow { constructor(T) { this.T = T; this.a = new T(1 << 16); this.n = 0; } push(v) { if (this.n === this.a.length) { const b = new this.T(this.a.length * 2); b.set(this.a); this.a = b; } this.a[this.n++] = v; } }

class Parser {
  constructor() { this.x = this.y = this.z = this.e = 0; this.absXyz = this.absE = true; this.tool = 0; this.off = 0; this.xy = new Grow(Float32Array); this.t = new Grow(Uint8Array); this.layers = []; this.curz = null; this.colors = null; this.box = [1e9, 1e9, -1e9, -1e9, 0]; this.pen = null; }
  line(s, len) {
    const start = this.off; this.off += len; const c0 = s.charCodeAt(0);
    if (c0 === 59) { if (/^; ?filament_colou?r ?=/i.test(s)) this.colors = s.slice(s.indexOf('=') + 1).split(/[;,]/).map((c) => c.trim()); return; }
    if (c0 === 84) { const m = /^T(\d+)\s*(;|$)/.exec(s); if (m) { this.flush(); this.tool = Number(m[1]); } return; }
    if (c0 === 77) { if (/^M82\b/.test(s)) this.absE = true; else if (/^M83\b/.test(s)) this.absE = false; return; }
    if (c0 !== 71) return;
    const m = /^G0*(\d+)/.exec(s); const g = m ? Number(m[1]) : -1;
    if (g === 90) { this.absXyz = true; return; } if (g === 91) { this.absXyz = false; return; }
    if (g === 92) { const e = /E(-?[\d.]+)/.exec(s); if (e) this.e = Number(e[1]); return; }
    if (g > 3 || g < 0) return;
    let nx = this.x, ny = this.y, nz = this.z, ne = null; const semi = s.indexOf(';'), end = semi < 0 ? s.length : semi;
    for (let i = m[0].length; i < end; i++) {
      const c = s.charCodeAt(i); if (c !== 88 && c !== 89 && c !== 90 && c !== 69) continue;
      let j = i + 1; while (j < end && s.charCodeAt(j) > 32) j++;
      const v = parseFloat(s.slice(i + 1, j)); i = j; if (v !== v) continue;
      if (c === 88) nx = this.absXyz ? v : this.x + v; else if (c === 89) ny = this.absXyz ? v : this.y + v; else if (c === 90) nz = this.absXyz ? v : this.z + v; else ne = v;
    }
    let de = 0; if (ne !== null) { if (this.absE) { de = ne - this.e; this.e = ne; } else de = ne; }
    if (de > 0 && (nx !== this.x || ny !== this.y)) {
      if (this.curz === null || Math.abs(nz - this.curz) > 0.004) { this.flush(); this.layers.push({ z: nz, off: start, seg: this.t.n }); this.curz = nz; }
      if (!this.pen) this.pen = [this.x, this.y];
      const dx = nx - this.pen[0], dy = ny - this.pen[1]; this.last = [nx, ny];
      if (dx * dx + dy * dy >= MIN_LEN2) { this.seg(nx, ny); this.pen = [nx, ny]; this.last = null; } // tiny moves are joined
    } else if (nx !== this.x || ny !== this.y || nz !== this.z) this.flush();
    this.x = nx; this.y = ny; this.z = nz;
  }
  flush() { if (this.pen && this.last) this.seg(this.last[0], this.last[1]); this.pen = this.last = null; }
  seg(x, y) { const [a, b] = this.pen, B = this.box; this.xy.push(a); this.xy.push(b); this.xy.push(x); this.xy.push(y); this.t.push(this.tool); B[0] = Math.min(B[0], a, x); B[1] = Math.min(B[1], b, y); B[2] = Math.max(B[2], a, x); B[3] = Math.max(B[3], b, y); B[4] = Math.max(B[4], this.curz); }
}

async function load({ url, headers }) {
  const res = await fetch(url, { headers }); if (!res.ok) throw new Error('G-code download failed: ' + res.status);
  const p = new Parser(); let rest = Buffer.alloc(0);
  for await (const part of res.body) {
    const b = rest.length ? Buffer.concat([rest, part]) : Buffer.from(part.buffer, part.byteOffset, part.byteLength); let from = 0;
    for (;;) { const i = b.indexOf(10, from); if (i < 0) break; if (i > from) p.line(b.latin1Slice(from, i), i - from + 1); else p.off++; from = i + 1; }
    rest = Buffer.from(b.subarray(from)); if (rest.length > 1e6) throw new Error('Not a text G-code file.');
  }
  if (rest.length) p.line(rest.latin1Slice(), rest.length); p.flush();
  if (!p.t.n) throw new Error('No printing moves found.');
  return p;
}

const crcT = new Uint32Array(256).map((_, n) => { let c = n; for (let k = 0; k < 8; k++) c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1; return c >>> 0; });
const crc = (b) => { let c = ~0 >>> 0; for (const x of b) c = crcT[(c ^ x) & 255] ^ (c >>> 8); return ~c >>> 0; };
const chunk = (tag, d) => { const o = Buffer.alloc(12 + d.length); o.writeUInt32BE(d.length); o.write(tag, 4, 'latin1'); d.copy(o, 8); o.writeUInt32BE(crc(o.subarray(4, 8 + d.length)), 8 + d.length); return o; };
function png(rgb, w, h) {
  const raw = Buffer.alloc((w * 3 + 1) * h); for (let y = 0; y < h; y++) rgb.copy(raw, y * (w * 3 + 1) + 1, y * w * 3, (y + 1) * w * 3);
  const hd = Buffer.alloc(13); hd.writeUInt32BE(w); hd.writeUInt32BE(h, 4); hd[8] = 8; hd[9] = 2;
  return Buffer.concat([Buffer.from([137, 80, 78, 71, 13, 10, 26, 10]), chunk('IHDR', hd), chunk('IDAT', zlib.deflateSync(raw, { level: 6 })), chunk('IEND', Buffer.alloc(0))]);
}
const hex = (v) => { const m = /^#?([0-9a-f]{6})/i.exec(v || ''); if (!m) return null; const n = parseInt(m[1], 16), c = [n >> 16, (n >> 8) & 255, n & 255]; return Math.max(...c) < 90 ? c.map((x) => (x * 0.5 + 70) | 0) : c; };

function render(p, { position, done, colors }) {
  const buf = Buffer.alloc(N * N * 3); for (let i = 0; i < buf.length; i += 3) { buf[i] = BG[0]; buf[i + 1] = BG[1]; buf[i + 2] = BG[2]; }
  const cy = Math.cos(YAW), sy = Math.sin(YAW), cp = Math.cos(PITCH), sp = Math.sin(PITCH), [x0, y0, x1, y1, top] = p.box, ox = (x0 + x1) / 2, oy = (y0 + y1) / 2;
  const rx = (x, y) => (x - ox) * cy - (y - oy) * sy, ry = (x, y, z) => z * cp + ((x - ox) * sy + (y - oy) * cy) * sp;
  let a = 1e9, b = -1e9, c = 1e9, d = -1e9; for (const x of [x0, x1]) for (const y of [y0, y1]) for (const z of [0, top]) { a = Math.min(a, rx(x, y)); b = Math.max(b, rx(x, y)); c = Math.min(c, ry(x, y, z)); d = Math.max(d, ry(x, y, z)); }
  const k = N * 0.92 / Math.max(b - a, d - c, 1), mx = (a + b) / 2, my = (c + d) / 2, X = (x, y) => (N / 2 + (rx(x, y) - mx) * k) | 0, Y = (x, y, z) => (N / 2 - (ry(x, y, z) - my) * k) | 0;
  const line = (ax, ay, bx, by, r, g, bl) => {
    const dx = Math.abs(bx - ax), dy = -Math.abs(by - ay), sx = ax < bx ? 1 : -1, sY = ay < by ? 1 : -1; let er = dx + dy;
    for (;;) { if (ax >= 0 && ax < N - 1 && ay >= 0 && ay < N) { const i = (ay * N + ax) * 3; buf[i] = buf[i + 3] = r; buf[i + 1] = buf[i + 4] = g; buf[i + 2] = buf[i + 5] = bl; } if (ax === bx && ay === by) break; const e2 = 2 * er; if (e2 >= dy) { er += dy; ax += sx; } if (e2 <= dx) { er += dx; ay += sY; } }
  };
  const pad = 0.06 * Math.max(x1 - x0, y1 - y0), q = [[x0 - pad, y0 - pad], [x1 + pad, y0 - pad], [x1 + pad, y1 + pad], [x0 - pad, y1 + pad]];
  for (let i = 0; i < 4; i++) { const [m, n] = [q[i], q[(i + 1) % 4]]; line(X(...m), Y(...m, 0), X(...n), Y(...n, 0), ...FOOT); }
  let printed = p.layers.length; if (!done) { printed = 0; while (printed < p.layers.length && p.layers[printed].off <= position) printed++; }
  const pal = Array.from({ length: 33 }, (_, i) => hex(colors[i]) || hex((p.colors || [])[i]) || [56, 189, 248]), xy = p.xy.a, T = p.t.a;
  p.layers.forEach((L, li) => {
    const end = li + 1 < p.layers.length ? p.layers[li + 1].seg : p.t.n, on = li < printed, glow = !done && on && li >= printed - 2, sh = 0.6 + 0.4 * (L.z / (top || 1));
    for (let s = L.seg; s < end; s++) { const w = on ? pal[Math.min(T[s], 32)] : GHOST, f = on && !glow ? sh : 1, i = s * 4, v = (x) => (glow ? (x + 255) >> 1 : (x * f) | 0); line(X(xy[i], xy[i + 1]), Y(xy[i], xy[i + 1], L.z), X(xy[i + 2], xy[i + 3]), Y(xy[i + 2], xy[i + 3], L.z), v(w[0]), v(w[1]), v(w[2])); }
  });
  const out = Buffer.alloc(SIZE * SIZE * 3), row = N * 3;
  for (let y = 0; y < SIZE; y++) for (let x = 0; x < SIZE; x++) { const i = y * 2 * row + x * 6, o = (y * SIZE + x) * 3; for (let j = 0; j < 3; j++) out[o + j] = (buf[i + j] + buf[i + j + 3] + buf[i + j + row] + buf[i + j + row + 3]) >> 2; }
  return { png: png(out, SIZE, SIZE), printed, total: p.layers.length };
}

const ready = load(workerData);
ready.then((p) => parentPort.postMessage({ loaded: true, segments: p.t.n, layers: p.layers.length }), (e) => { parentPort.postMessage({ error: e.message }); process.exit(0); });
parentPort.on('message', async (m) => { const p = await ready; const r = render(p, m); parentPort.postMessage({ png: r.png, printed: r.printed, total: r.total }); });
