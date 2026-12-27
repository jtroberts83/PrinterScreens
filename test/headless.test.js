'use strict';
// The Docker / headless server (server/headless.js): random ports, a temporary data folder, no printers.
const test = require('node:test'); const assert = require('node:assert');
const fs = require('node:fs'); const os = require('node:os'); const path = require('node:path');
const jpeg = require('jpeg-js');
const { start } = require('../server/headless');
const { shrink, shrinkPool } = require('../server/shrink');

const tmp = () => fs.mkdtempSync(path.join(os.tmpdir(), 'ps-headless-'));
const boot = (o = {}) => start({ dataDir: tmp(), webPort: 0, webHost: '127.0.0.1', screenPort: 0, password: '', advertiseHost: '', console: false, ...o });
const ipc = (base, name, args = [], headers = {}) => fetch(`${base}/api/ipc/${name}`, { method: 'POST', headers: { 'content-type': 'application/json', ...headers }, body: JSON.stringify(args) });

test('headless: requests, page files, live updates', async (t) => {
  const s = await boot(); t.after(() => s.close());
  const base = `http://127.0.0.1:${s.port}`;

  await t.test('state over /api/ipc', async () => {
    const r = await ipc(base, 'state'); assert.equal(r.status, 200);
    const j = await r.json();
    assert.equal(j.ok, true); assert.equal(j.value.platform, 'docker'); assert.deepEqual(j.value.printers, []);
    assert.equal(j.value.port, s.screenPort);
  });
  await t.test('errors and unknown requests', async () => {
    assert.deepEqual(await (await ipc(base, 'remove-printer-nope')).json(), { ok: false, error: 'Unknown request: remove-printer-nope' });
    const j = await (await ipc(base, 'virtual-state', ['nope'])).json(); assert.equal(j.ok, false); assert.match(j.error, /no longer in the list/);
    assert.equal((await ipc(base, '__proto__')).status, 404);
    assert.deepEqual(await (await ipc(base, 'wifi-networks')).json(), { ok: true, value: [] });
    const u = await (await ipc(base, 'update-settings')).json(); assert.equal(u.value.supported, false);
    // a page on another site can't post, and a form can't either (no JSON content type)
    assert.equal((await ipc(base, 'set-unit', ['F'], { origin: 'http://evil.example' })).status, 403);
    assert.equal((await fetch(`${base}/api/ipc/set-unit`, { method: 'POST', headers: { 'content-type': 'text/plain' }, body: '["F"]' })).status, 415);
  });
  await t.test('binary values come as $b64', async () => {
    const st = (await (await ipc(base, 'state')).json()).value;
    if (!st.boards.length) return;
    const j = await (await ipc(base, 'firmware', [st.boards[0].id])).json();
    assert.equal(j.ok, true); assert.equal(typeof j.value.$b64, 'string'); assert.ok(Buffer.from(j.value.$b64, 'base64').length > 1000);
  });
  await t.test('page files, and nothing outside ui/', async () => {
    const r = await fetch(`${base}/`, { redirect: 'manual' }); assert.equal(r.status, 302); assert.equal(r.headers.get('location'), '/ui/index.html');
    const p = await fetch(`${base}/ui/index.html`); assert.equal(p.status, 200); assert.match(p.headers.get('content-type'), /text\/html/);
    const html = await p.text(); assert.match(html, /web-bridge\.js/);
    assert.match((await fetch(`${base}/ui/web-bridge.js`)).headers.get('content-type'), /text\/javascript/);
    for (const bad of ['/ui/%2e%2e/package.json', '/ui/..%2fpackage.json', '/ui/..%5cpackage.json', '/package.json', '/lib/core.js', '/ui/%00x', '/ui/', '/ui/monitor']) {
      assert.equal((await fetch(base + bad)).status, 404, bad);
    }
  });
  await t.test('/api/monitor goes to the monitor, streamed, with ranges', async () => {
    const st = await (await fetch(`${base}/api/monitor/state`)).json(); assert.deepEqual(st.printers, []);
    const real = s.core.monitor.hub.handle;
    s.core.monitor.hub.handle = async (req) => new Response(new ReadableStream({ start(c) { c.enqueue(new TextEncoder().encode('abc')); c.close(); } }),
      { status: req.headers.get('range') ? 206 : 200, headers: { 'content-type': 'video/mp4', 'content-range': `bytes 0-2/10 ${req.headers.get('range')}`, 'accept-ranges': 'bytes' } });
    try {
      const r = await fetch(`${base}/api/monitor/p/x/file/timelapse/a.mp4`, { headers: { range: 'bytes=0-2' } });
      assert.equal(r.status, 206); assert.equal(r.headers.get('content-range'), 'bytes 0-2/10 bytes=0-2'); assert.equal(await r.text(), 'abc');
    } finally { s.core.monitor.hub.handle = real; }
  });
  await t.test('live updates over SSE', async () => {
    const ac = new AbortController();
    const r = await fetch(`${base}/api/live`, { signal: ac.signal }); assert.equal(r.status, 200); assert.match(r.headers.get('content-type'), /text\/event-stream/);
    const reader = r.body.getReader(), dec = new TextDecoder(); let got = '';
    await ipc(base, 'set-unit', ['F']);
    const deadline = Date.now() + 5000;
    while (!/event: monitor\ndata: \{"type":"state"\}/.test(got) && Date.now() < deadline) { const { value, done } = await reader.read(); if (done) break; got += dec.decode(value); }
    ac.abort();
    assert.match(got, /event: monitor\ndata: \{"type":"state"\}/);
  });
});

test('headless: password on the web page only', async (t) => {
  const s = await boot({ password: 's3cret pass' }); t.after(() => s.close());
  const base = `http://127.0.0.1:${s.port}`, auth = (u, p) => ({ authorization: 'Basic ' + Buffer.from(`${u}:${p}`).toString('base64') });
  const no = await fetch(`${base}/ui/index.html`); assert.equal(no.status, 401); assert.match(no.headers.get('www-authenticate'), /Basic/);
  assert.equal((await fetch(`${base}/ui/index.html`, { headers: auth('x', 'wrong') })).status, 401);
  assert.equal((await fetch(`${base}/ui/index.html`, { headers: auth('anyone', 's3cret pass') })).status, 200);
  assert.equal((await ipc(base, 'state')).status, 401);
  assert.equal((await ipc(base, 'state', [], auth('', 's3cret pass'))).status, 200);
  assert.equal((await fetch(`${base}/healthz`)).status, 200);
  // the screens' port never asks
  const sr = await fetch(`http://127.0.0.1:${s.screenPort}/`); assert.notEqual(sr.status, 401);
});

test('shrink: crop-to-fill JPEG at exactly the size asked for', () => {
  const make = (w, h) => { const d = Buffer.alloc(w * h * 4); for (let i = 0; i < w * h; i++) { d[i * 4] = (i % w) * 255 / w; d[i * 4 + 1] = 128; d[i * 4 + 2] = 40; d[i * 4 + 3] = 255; } return jpeg.encode({ data: d, width: w, height: h }, 90).data; };
  for (const [w, h, W, H] of [[1280, 720, 800, 480], [640, 480, 800, 480], [1920, 1080, 480, 480], [300, 900, 800, 480], [801, 481, 800, 480]]) {
    const out = shrink(make(w, h), W, H);
    assert.ok(Buffer.isBuffer(out)); assert.equal(out[0], 0xff); assert.equal(out[1], 0xd8);
    const img = jpeg.decode(out); assert.equal(img.width, W); assert.equal(img.height, H);
    // the middle stays the middle: green is 128 everywhere
    const mid = ((H >> 1) * W + (W >> 1)) * 4; assert.ok(Math.abs(img.data[mid + 1] - 128) < 12);
  }
  assert.equal(shrink(Buffer.from('not a jpeg'), 800, 480), null);
});

test('shrink pool: the same off the main thread, never throws', async (t) => {
  const pool = shrinkPool({ workers: 2 }); t.after(() => pool.close());
  const d = Buffer.alloc(640 * 360 * 4, 200), src = jpeg.encode({ data: d, width: 640, height: 360 }, 80).data;
  const [a, b, bad] = await Promise.all([pool(src, 800, 480), pool(src, 320, 240), pool(Buffer.from('nope'), 800, 480)]);
  assert.deepEqual([jpeg.decode(a).width, jpeg.decode(a).height], [800, 480]);
  assert.deepEqual([jpeg.decode(b).width, jpeg.decode(b).height], [320, 240]);
  assert.equal(bad, null);
});
