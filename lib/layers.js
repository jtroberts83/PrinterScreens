'use strict';
const { Worker } = require('node:worker_threads'); const path = require('node:path');
const EVERY = 60000;
// One per printer: loads the current file once, then redraws at most once a minute
class LayerPicture {
  constructor() { this.file = null; this.png = null; this.worker = null; this.at = 0; this.busy = false; this.failedAt = 0; }
  update({ key, url, headers, position, done, colors }) {
    if (!key) return this.stop();
    if (key !== this.file) { this.stop(); this.file = key; this.start(url, headers); }
    if (!this.worker) { if (this.failedAt && Date.now() - this.failedAt > 600000) this.start(url, headers); return; }
    const sig = JSON.stringify([done, colors]); if (!this.loaded || this.busy || (this.sig === sig && (done || Date.now() - this.at < EVERY))) return;
    this.busy = true; this.sig = sig; this.at = Date.now(); this.worker.postMessage({ position, done, colors });
  }
  start(url, headers) {
    this.loaded = false; this.busy = false; this.sig = null; this.failedAt = 0;
    const w = this.worker = new Worker(path.join(__dirname, 'layers-worker.js'), { workerData: { url, headers } });
    const fail = (msg) => { if (this.worker !== w) return; this.error = msg; this.failedAt = Date.now(); this.worker = null; w.terminate(); };
    w.on('message', (m) => { if (this.worker !== w) return; if (m.error) return fail(m.error); if (m.loaded) { this.loaded = true; return; } this.png = Buffer.from(m.png); this.printed = m.printed; this.busy = false; });
    w.on('error', (e) => fail(e.message)); w.unref();
  }
  stop() { const w = this.worker; this.worker = null; this.png = null; this.file = null; this.failedAt = 0; if (w) w.terminate(); }
}
module.exports = { LayerPicture };
