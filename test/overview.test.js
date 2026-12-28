'use strict';
const test = require('node:test'); const assert = require('node:assert'); const jpeg = require('jpeg-js'); const fs = require('node:fs'); const os = require('node:os'); const path = require('node:path');
const { ScreenServer, groupOf } = require('../lib/server'); const wall = require('../lib/wall'); const { shrink } = require('../server/shrink');
const color = (r, g, b, w = 320, h = 180) => { const d = Buffer.alloc(w * h * 4, 255); for (let i = 0; i < d.length; i += 4) { d[i] = r; d[i + 1] = g; d[i + 2] = b; } return Buffer.from(jpeg.encode({ data: d, width: w, height: h }, 90).data); };
const near = (img, x, y, c) => { const i = (y * img.width + x) * 4; return c.every((v, k) => Math.abs(img.data[i + k] - v) < 12); };

const printers = ['a', 'b', 'c'].map((id) => ({ id, key: id.repeat(32), name: `Printer ${id}`, host: '127.0.0.1', port: 9 }));
async function setup(group) {
  const list = printers.map((p) => ({ ...p })); list[0].group = group; const s = new ScreenServer({ unit: 'C', printers: list }); const acts = [];
  const cam = { a: color(200, 0, 0), b: color(0, 180, 0), c: null };
  for (const p of list) { const { link } = s.printers.get(p.id); link.stop(); link.cams = cam[p.id] ? ['x'] : []; link.camera = async (_i, f, w, h) => (cam[p.id] ? f(cam[p.id], w, h) : null); link.snapshot = () => ({ online: true, state: p.id === 'c' ? 'standby' : 'printing', pct: 42, left: 5100, file: `${p.id}.gcode` }); link.action = async (n) => { acts.push(`${p.id}:${n}`); }; }
  s.shrink = shrink; const port = await s.listen(0, '127.0.0.1');
  const get = async (u, o = {}) => { const r = await fetch(`http://127.0.0.1:${port}/screen/a/${u}`, { ...o, headers: { 'X-Screen-Key': 'a'.repeat(32), 'X-Screen-Model': 'jc1060p470-v2', ...o.headers } }); return { status: r.status, body: Buffer.from(await r.arrayBuffer()) }; };
  return { s, get, acts, json: async (u) => JSON.parse((await get(u)).body), close: () => { s.close(); wall.stop(); } };
}

test('one screen, several printers: the overview, and one printer’s own pages', async () => {
  const x = await setup({ ids: ['b', 'a', 'c', 'gone', 'b'], view: 'both' });
  try {
    const st = await x.json('state'); assert.equal(st.me, 'a'); assert.equal(st.multi.v, 'both'); assert.deepEqual(st.multi.p.map((p) => p.i), ['b', 'a', 'c']);
    assert.equal(st.multi.p[0].n, 'PRINTER B'); assert.equal(st.multi.p[0].c, 42); assert.equal(st.multi.p[0].t, '1h 25m left'); assert.equal(st.multi.p[2].t, ''); assert.equal(st.multi.p[2].k, 0);
    const b = await x.json('state?p=b'); assert.equal(b.me, 'b'); assert.equal(b.title, 'PRINTER B'); assert.equal(b.file, 'b'); assert.ok(JSON.stringify(b).length < 2900, 'fits the screen’s 3 kB buffer');
  } finally { x.close(); }
});

test('buttons only ever reach the printer the screen named, and only printers on that screen', async () => {
  const x = await setup({ ids: ['a', 'b'], view: 'cards' });
  try {
    assert.equal((await x.get('action/pause?p=b', { method: 'POST' })).status, 200); assert.deepEqual(x.acts, ['b:pause']);
    assert.equal((await x.get('action/cancel', { method: 'POST' })).status, 409, 'no printer named');
    assert.equal((await x.get('action/cancel?p=c', { method: 'POST' })).status, 404, 'c isn’t on this screen'); assert.equal((await x.get('state?p=c')).status, 404);
    assert.equal((await x.get('state?p=b', { headers: { 'X-Screen-Key': 'b'.repeat(32) } })).status, 404, 'another screen’s key'); assert.deepEqual(x.acts, ['b:pause']);
  } finally { x.close(); }
});

test('without a group nothing changes for a screen', async () => {
  const x = await setup(undefined);
  try { const st = await x.json('state'); assert.ok(!('multi' in st) && !('me' in st)); assert.equal((await x.get('state?p=b')).status, 404); assert.equal((await x.get('wall.jpg')).status, 404); assert.equal((await x.get('action/pause', { method: 'POST' })).status, 200); assert.deepEqual(x.acts, ['a:pause']); } finally { x.close(); }
});

test('the camera wall: every camera in its own place, black where there is none', async () => {
  const x = await setup({ ids: ['a', 'b', 'c'], view: 'video' });
  try {
    await x.get('state');   // says which model it is, so its size
    const r = await x.get('wall.jpg'); assert.equal(r.status, 200); const img = jpeg.decode(r.body); assert.deepEqual([img.width, img.height], [1024, 600]);
    assert.ok(near(img, 200, 150, [200, 0, 0])); assert.ok(near(img, 800, 150, [0, 180, 0])); assert.ok(near(img, 200, 450, [0, 0, 0])); assert.ok(near(img, 800, 450, [0, 0, 0]));
  } finally { x.close(); }
  for (const n of [1, 2, 3, 4]) for (const c of wall.cells(n, 800, 480)) assert.ok(c.x + c.w <= 800 && c.y + c.h <= 480);
});

test('choosing the printers on a screen', () => {
  const { createCore } = require('../lib/core'); const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'ps-ov-')); const many = [...'abcde'].map((id) => ({ ...printers[0], id }));
  fs.writeFileSync(path.join(dir, 'config.json'), JSON.stringify({ port: 0, printers: many })); const core = createCore({ dataDir: dir, version: 'x' }); const set = core.handlers['set-screen-group'];
  try {
    set('a', ['b', 'a', 'nope'], 'video'); assert.deepEqual(core.store.data.printers[0].group, { ids: ['b', 'a'], view: 'video' });
    assert.throws(() => set('a', [], 'cards'), /at least one/); assert.throws(() => set('a', [...'abcde'], 'cards'), /up to 4/); assert.throws(() => set('a', ['a'], 'x'), /Choose/);
    set('a', [], ''); assert.equal(core.store.data.printers[0].group, undefined); assert.equal(groupOf(core.store.data.printers[0], many), null);
  } finally { core.stop(); fs.rmSync(dir, { recursive: true, force: true }); }
});

test('text in a font that isn’t only for clocks has every letter, on every screen size', () => {
  const dir = path.join(__dirname, '..', 'firmware-source');
  for (const f of fs.readdirSync(dir).filter((x) => /^printer-screen-.*\.yaml$/.test(x))) {
    const y = fs.readFileSync(path.join(dir, f), 'utf8').replace(/\r/g, ''); const fonts = (/^font:\n(?: .*\n)+/m.exec(y) || [''])[0];
    for (const id of ['ask_lbl', 'c1_info', 't1_temp']) {
      const at = y.indexOf(`id: ${id}\n`); const font = /text_font: (\w+)/.exec(y.slice(at))[1]; if (!font.startsWith('big_')) continue;
      const def = fonts.split('  - file:').find((x) => x.includes(`id: ${font}\n`)); assert.ok(def && def.includes('ABCDEFGHIJKLMNOPQRSTUVWXYZ') && def.includes('?'), `${f} ${id} ${font}`);
    }
  }
});
