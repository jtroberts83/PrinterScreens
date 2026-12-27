'use strict';
// Camera pictures at a screen's size, filling it like the real one (main.js does the same with Electron's nativeImage):
// scaled until both sides cover W x H, then the middle cut out. Pure JavaScript (jpeg-js), so it runs in any Node.
// Shrinking averages every source pixel that lands in an output pixel (a box filter); growing is bilinear.
const jpeg = require('jpeg-js');

function shrink(input, W = 800, H = 480, quality = 72) {
  W = Math.max(1, Math.round(W)); H = Math.max(1, Math.round(H));
  let img;
  try { img = jpeg.decode(input, { useTArray: true, formatAsRGBA: true, maxResolutionInMP: 64, maxMemoryUsageInMB: 512 }); } catch { return null; }
  const { width: w, height: h, data: src } = img;
  if (!w || !h) return null;
  const k = Math.max(W / w, H / h);                 // output pixels per source pixel
  const ox = (w - W / k) / 2, oy = (h - H / k) / 2;    // the part of the source that is kept starts here
  const out = Buffer.alloc(W * H * 4);
  if (k < 1) {
    // each output pixel averages the source rectangle it covers
    const span = (o, n, lim) => { const a = Math.min(lim - 1, Math.floor(o + n / k)), b = Math.max(a + 1, Math.min(lim, Math.floor(o + (n + 1) / k))); return [a, b]; };
    const xs = Array.from({ length: W }, (_, x) => span(ox, x, w)), ys = Array.from({ length: H }, (_, y) => span(oy, y, h));
    const acc = new Float64Array(W * 3), cnt = new Uint32Array(W);
    for (let y = 0; y < H; y++) {
      acc.fill(0); cnt.fill(0);
      const [y0, y1] = ys[y];
      for (let sy = y0; sy < y1; sy++) {
        const row = sy * w * 4;
        for (let x = 0; x < W; x++) {
          const [x0, x1] = xs[x]; let r = 0, g = 0, b = 0;
          for (let sx = x0, i = row + x0 * 4; sx < x1; sx++, i += 4) { r += src[i]; g += src[i + 1]; b += src[i + 2]; }
          acc[x * 3] += r; acc[x * 3 + 1] += g; acc[x * 3 + 2] += b; cnt[x] += x1 - x0;
        }
      }
      for (let x = 0, o = y * W * 4; x < W; x++, o += 4) { const n = cnt[x]; out[o] = acc[x * 3] / n + 0.5; out[o + 1] = acc[x * 3 + 1] / n + 0.5; out[o + 2] = acc[x * 3 + 2] / n + 0.5; out[o + 3] = 255; }
    }
  } else {
    for (let y = 0; y < H; y++) {
      const fy = Math.min(h - 1, Math.max(0, oy + (y + 0.5) / k - 0.5)), y0 = Math.floor(fy), y1 = Math.min(h - 1, y0 + 1), ty = fy - y0;
      for (let x = 0; x < W; x++) {
        const fx = Math.min(w - 1, Math.max(0, ox + (x + 0.5) / k - 0.5)), x0 = Math.floor(fx), x1 = Math.min(w - 1, x0 + 1), tx = fx - x0;
        const a = (y0 * w + x0) * 4, b = (y0 * w + x1) * 4, c = (y1 * w + x0) * 4, d = (y1 * w + x1) * 4, o = (y * W + x) * 4;
        for (let ch = 0; ch < 3; ch++) out[o + ch] = (src[a + ch] * (1 - tx) + src[b + ch] * tx) * (1 - ty) + (src[c + ch] * (1 - tx) + src[d + ch] * tx) * ty + 0.5;
        out[o + 3] = 255;
      }
    }
  }
  try { return Buffer.from(jpeg.encode({ data: out, width: W, height: H }, quality).data); } catch { return null; }
}

// The same, off the main thread: decoding a big camera picture in JavaScript takes a few hundred milliseconds, which
// would hold up the screens and the web page. Resolves to the JPEG, or null (never rejects). Callers already await it
// (lib/moonraker.js camera()).
const { Worker, isMainThread, parentPort } = require('node:worker_threads');
function shrinkPool({ workers = Math.min(2, require('node:os').availableParallelism?.() || 1), maxQueue = 8 } = {}) {
  const idle = [], all = [], queue = [];
  let closed = false;
  const spawn = () => {
    const w = new Worker(__filename); w.unref();
    w.job = null;
    w.on('message', (m) => { const j = w.job; w.job = null; if (j) j.done(m && m.data ? Buffer.from(m.data) : null); idle.push(w); pump(); });
    w.on('error', () => { const j = w.job; w.job = null; if (j) j.done(null); for (const l of [all, idle]) { const i = l.indexOf(w); if (i >= 0) l.splice(i, 1); } if (!closed) { all.push(spawn()); idle.push(all[all.length - 1]); pump(); } });
    return w;
  };
  for (let i = 0; i < Math.max(1, workers); i++) { const w = spawn(); all.push(w); idle.push(w); }
  const pump = () => { while (idle.length && queue.length) { const w = idle.pop(), j = queue.shift(); w.job = j; w.postMessage({ jpeg: j.jpeg, W: j.W, H: j.H }); } };
  const run = (jpeg, W = 800, H = 480) => new Promise((done) => {
    if (closed || queue.length >= maxQueue) return done(null);
    queue.push({ jpeg: new Uint8Array(jpeg), W, H, done }); pump();
  });
  run.close = () => { closed = true; for (const j of queue.splice(0)) j.done(null); return Promise.all(all.map((w) => w.terminate().catch(() => {}))); };
  return run;
}

if (!isMainThread && parentPort) {
  parentPort.on('message', ({ jpeg: j, W, H }) => { let out = null; try { out = shrink(Buffer.from(j.buffer, j.byteOffset, j.byteLength), W, H); } catch { /* null */ } parentPort.postMessage({ data: out ? new Uint8Array(out.buffer, out.byteOffset, out.byteLength) : null }); });
}

module.exports = { shrink, shrinkPool };
