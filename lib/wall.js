'use strict';
// One picture of several cameras for a screen (GET /screen/<id>/wall.jpg): the screen downloads one JPEG instead of one
// per printer and draws the names and progress on top (firmware-source/overview.h uses the same cells()).
// Joining is done in a worker, so it never holds up the screens or the window.
const { Worker, isMainThread, parentPort, workerData } = require('node:worker_threads');
const MARK = 'ps-wall';

const GAP = 4;
// Where each of n printers goes on a W x H screen: 1 = everything, 2 = side by side, 3 and 4 = two by two
function cells(n, W, H) {
  const cols = n > 1 ? 2 : 1, rows = n > 2 ? 2 : 1, w = Math.floor((W - GAP * (cols - 1)) / cols), h = Math.floor((H - GAP * (rows - 1)) / rows);
  return Array.from({ length: n }, (_, i) => ({ x: (i % cols) * (w + GAP), y: Math.floor(i / cols) * (h + GAP), w, h }));
}
// The camera part of a cell: tall cells would cut most of a wide picture away, so it stops above the text there
const picture = (c) => ({ ...c, h: Math.min(c.h, Math.round(c.w * 0.84)) });

function join(tiles, W, H, quality = 75) {
  const jpeg = require('jpeg-js'); const out = Buffer.alloc(W * H * 4);
  for (let i = 3; i < out.length; i += 4) out[i] = 255;
  for (const t of tiles) {
    let img; try { img = jpeg.decode(t.jpeg, { useTArray: true, formatAsRGBA: true, maxResolutionInMP: 16, maxMemoryUsageInMB: 256 }); } catch { continue; }
    const w = Math.min(t.w, img.width, W - t.x), h = Math.min(t.h, img.height, H - t.y);
    for (let y = 0; y < h; y++) out.set(img.data.subarray(y * img.width * 4, (y * img.width + w) * 4), ((t.y + y) * W + t.x) * 4);
  }
  return Buffer.from(jpeg.encode({ data: out, width: W, height: H }, quality).data);
}

if (!isMainThread && parentPort && workerData === MARK) {
  parentPort.on('message', ({ id, tiles, W, H }) => { let pic = null; try { pic = new Uint8Array(join(tiles, W, H)); } catch { /* null */ } parentPort.postMessage({ id, pic }); });
}

// A shared worker, started when the first screen asks and stopped again when nobody has for a while
let worker = null, seq = 0, quiet = null; const jobs = new Map();
const stop = () => { clearTimeout(quiet); const w = worker; worker = null; for (const f of jobs.values()) f(null); jobs.clear(); if (w) w.terminate().catch(() => {}); };
function joinAsync(tiles, W, H) {
  if (!worker) { const w = worker = new Worker(__filename, { workerData: MARK }); w.unref(); w.on('message', (m) => { const f = jobs.get(m.id); jobs.delete(m.id); if (f) f(m.pic ? Buffer.from(m.pic) : null); }); w.on('error', () => { if (worker === w) stop(); }); w.on('exit', () => { if (worker === w) stop(); }); }
  clearTimeout(quiet); quiet = setTimeout(stop, 60000); quiet.unref?.();
  return new Promise((done) => { const id = ++seq; jobs.set(id, done); worker.postMessage({ id, tiles, W, H }); });
}

module.exports = { cells, picture, join, joinAsync, stop };
