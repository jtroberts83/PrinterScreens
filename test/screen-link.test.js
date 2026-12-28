'use strict';
const test = require('node:test'); const assert = require('node:assert'); const net = require('node:net'); const http = require('node:http'); const crypto = require('node:crypto');
const fs = require('node:fs'); const os = require('node:os'); const path = require('node:path');
const { ScreenLink, sign, LINK_URL } = require('../lib/screen-link');
const KEY = 'a'.repeat(32); const wait = (ms) => new Promise((r) => setTimeout(r, ms));
const until = async (f, ms = 4000) => { const end = Date.now() + ms; while (Date.now() < end) { const v = f(); if (v) return v; await wait(10); } throw new Error('timed out'); };

// The screen's side of firmware-source/reverse_link.h
async function fakeScreen({ key = KEY, id = 'p1', lie = false, mute = () => false } = {}) {
  const waiting = [], all = new Set(), got = [], hello = []; let pushedOut = 0;
  const srv = net.createServer((s) => {
    hello.push(s); if (hello.length > 3) { pushedOut++; hello.shift().destroy(); }   // MAX_HELLO: the oldest login has to go
    s.on('close', () => { const i = hello.indexOf(s); if (i >= 0) hello.splice(i, 1); });
    all.add(s); s.on('close', () => { all.delete(s); const i = waiting.indexOf(s); if (i >= 0) waiting.splice(i, 1); }); s.on('error', () => {});
    if (mute()) return;
    const n = crypto.randomBytes(16).toString('hex'); s.write(`PSLINK1 ${n}\n`);
    s.once('data', async (d) => {
      await wait(20); hello.splice(hello.indexOf(s), 1);
      got.push(String(d)); const [a, mac] = String(d).trim().split(' ');
      if (!lie && mac !== sign(key, 'app', id, n, a)) return s.destroy();
      s.write((lie ? 'f'.repeat(64) : sign(key, 'screen', id, n, a)) + '\n'); waiting.push(s);
    });
  });
  await new Promise((r) => srv.listen(0, '127.0.0.1', r));
  const get = async (url, headers = {}, method = 'GET') => {
    const s = await until(() => waiting.shift());
    return new Promise((ok, bad) => { const q = http.request({ createConnection: () => s, path: url, method, headers }, (r) => { const b = []; r.on('data', (x) => b.push(x)); r.on('end', () => { s.destroy(); ok({ status: r.statusCode, body: Buffer.concat(b) }); }); }); q.on('error', bad); q.end(); });
  };
  return { port: srv.address().port, waiting, got, get, all, pushedOut: () => pushedOut, close: () => { srv.close(); for (const s of all) s.destroy(); } };
}

test('screen link: several requests at once are answered, and used connections are replaced', async () => {
  const scr = await fakeScreen(); const web = http.createServer((q, r) => r.end(q.url === '/big' ? Buffer.alloc(3e6, 7) : `hello ${q.url}`));
  const l = new ScreenLink({ host: '127.0.0.1', port: scr.port, id: 'p1', key: KEY, idle: 4, serve: (s) => { web.emit('connection', s); s.resume(); } }); l.start();
  try {
    await until(() => scr.waiting.length === 4);
    const r = await Promise.all(['/a', '/big', '/b', '/c', '/d'].map((u) => scr.get(u)));
    assert.deepEqual([r[0], r[2], r[3], r[4]].map((x) => String(x.body)), ['hello /a', 'hello /b', 'hello /c', 'hello /d']); assert.equal(r[1].body.length, 3e6);
    await until(() => scr.waiting.length === 4); assert.equal(l.error, '');
    assert.equal(scr.pushedOut(), 0, 'never more logins at once than the screen takes');
    assert.ok(!scr.got.join('').includes(KEY), 'the login never sends the key');
  } finally { l.stop(); web.close(); web.closeAllConnections(); scr.close(); }
});

test('screen link: a wrong key, an impostor and something that isn’t a screen are never served', async () => {
  let served = 0; const run = async (port, re) => { const l = new ScreenLink({ host: '127.0.0.1', port, id: 'p1', key: KEY, retryMs: 20, serve: () => { served++; } }); l.start(); try { await until(() => re.test(l.error)); assert.equal(l.connected, false); } finally { l.stop(); } };
  const other = await fakeScreen({ key: 'b'.repeat(32) }), liar = await fakeScreen({ lie: true }); const ssh = net.createServer((s) => { s.on('error', () => {}); s.write('SSH-2.0-x\r\n'); }); await new Promise((r) => ssh.listen(0, '127.0.0.1', r));
  await run(other.port, /closed the connection/); await run(liar.port, /different key/); await run(ssh.address().port, /isn’t a screen/); assert.equal(served, 0);
  other.close(); liar.close(); ssh.close();
});

test('screen link: comes back by itself after the screen restarts', async () => {
  const a = await fakeScreen(); const l = new ScreenLink({ host: '127.0.0.1', port: a.port, id: 'p1', key: KEY, idle: 2, retryMs: 20, serve() {} }); l.start();
  await until(() => l.connected); a.close(); await until(() => l.error);
  const b = await fakeScreen(); l.port = b.port; await until(() => l.connected && !l.error); l.stop(); b.close();
});

test('with connections from screens off, no port is open and a linked screen still works', async () => {
  const { createCore } = require('../lib/core'); const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'ps-link-')); const scr = await fakeScreen();
  fs.writeFileSync(path.join(dir, 'config.json'), JSON.stringify({ port: 0, printers: [{ id: 'p1', key: KEY, name: 'P', host: '127.0.0.1', port: 9 }] }));
  const core = createCore({ dataDir: dir, version: 'x', link: { port: scr.port, retryMs: 20 } }); const h = core.handlers;
  try {
    await core.start(); await core.listen(false, '127.0.0.1'); const open = core.server.http.address().port;
    await h['set-accept-screens'](false);
    await assert.rejects(new Promise((ok, bad) => { const s = net.connect(open, '127.0.0.1', ok); s.on('error', bad); }));
    assert.throws(() => h['screen-setup']('p1'), /doesn’t accept/);
    assert.throws(() => h['set-screen-link']('p1', true, 'http://x/'), /address/);
    h['set-screen-link']('p1', true, '127.0.0.1'); assert.deepEqual(h['screen-setup']('p1'), { url: LINK_URL, id: 'p1', key: KEY });
    const hd = { 'X-Screen-Key': KEY, 'X-Screen-Model': 'jc1060p470-v2', 'X-Screen-Version': '0.2.3' };
    const r = await scr.get('/screen/p1/state', hd); assert.equal(r.status, 200); assert.equal(JSON.parse(r.body).title, 'P');
    assert.equal((await scr.get('/screen/p1/state', { 'X-Screen-Key': 'nope' })).status, 404);
    await until(() => h.state().printers[0].linked); assert.ok(h.state().printers[0].screenSeen); assert.equal(core.server.http, null);
    await core.listen(false); assert.equal(core.server.http, null, 'still closed after a restart');
    h['set-screen-link']('p1', false); await until(() => scr.all.size === 0);
  } finally { core.stop(); scr.close(); fs.rmSync(dir, { recursive: true, force: true }); }
});

test('every firmware shows its own model on the “not connected” page, and never the password or key', () => {
  const dir = path.join(__dirname, '..', 'firmware-source'); const { BOARDS } = require('../lib/boards');
  for (const b of BOARDS) {
    const y = fs.readFileSync(path.join(dir, b.id === 'crowpanel5' ? 'printer-screen.yaml' : `printer-screen-${b.id}.yaml`), 'utf8');
    assert.match(y, new RegExp(`^  board_id: ${b.id.replace('.', '\\.')}\\b`, 'm')); assert.match(y, /id: info_lbl/);
    const info = y.slice(y.indexOf("Details for finding out"), y.indexOf('lv_label_set_text(id(info_lbl)')); assert.ok(info.length > 100 && !/cfg_pass|cfg_key/.test(info), b.id);
    assert.equal(/reverse_link\.h/.test(y.split('project:')[0]), !!b.link, b.id);
  }
});

// A new connection per request (more than one a second) stalled the link: a router on the way dropped new connections from
// port numbers it still remembered, for minutes. So the same few connections are used again and again.
test('screen link: connections are kept and used again, not opened for every request', async () => {
  const { ScreenServer } = require('../lib/server'); const srv = new ScreenServer({ unit: 'C', printers: [] }); const scr = await fakeScreen();
  const l = new ScreenLink({ host: '127.0.0.1', port: scr.port, id: 'p1', key: KEY, idle: 2, serve: (s) => srv.serve(s) }); l.start();
  try {
    await until(() => scr.waiting.length === 2); const s = scr.waiting[0]; let got = ''; s.on('data', (d) => { got += d; });
    for (let i = 1; i <= 20; i++) { s.write(`GET /x${i} HTTP/1.1\r\nHost: a\r\n\r\n`); await until(() => got.split('HTTP/1.1 404').length === i + 1); }
    assert.equal((got.match(/Content-Length: \d+/gi) || []).length, 20, 'the screen needs it to know where an answer ends');
    await wait(200); assert.ok(!s.destroyed && scr.got.length === 2, `logins: ${scr.got.length}`); assert.equal(l.connected, true);
  } finally { l.stop(); srv.close(); scr.close(); }
});

test('screen link: a connection that gets no answer is replaced soon, and isn’t an error while others work', async () => {
  let n = 0; const scr = await fakeScreen({ mute: () => ++n === 2 }); const said = [];
  const l = new ScreenLink({ host: '127.0.0.1', port: scr.port, id: 'p1', key: KEY, idle: 4, helloMs: 150, serve() {}, log: { info: (...a) => said.push(a.join(' ')), debug() {}, error() {} } }); l.start();
  try { await until(() => scr.waiting.length === 4, 2000); assert.equal(l.error, ''); assert.ok(!said.some((x) => /answer/.test(x)), said.join()); } finally { l.stop(); scr.close(); }
});

test('screen link: a screen that drops connections right after login gets backoff, not a reconnect loop', async () => {
  const scr = await fakeScreen(); let logins = 0;
  const drop = setInterval(() => { while (scr.waiting.length) { logins++; scr.waiting.shift().destroy(); } }, 5);
  const l = new ScreenLink({ host: '127.0.0.1', port: scr.port, id: 'p1', key: KEY, idle: 4, serve: (s) => s.resume() }); l.start();
  try { await wait(2000); assert.ok(logins < 40, `${logins} logins in 2 s`); } finally { clearInterval(drop); l.stop(); scr.close(); }
});
