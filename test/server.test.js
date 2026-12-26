'use strict';
const test = require('node:test'); const assert = require('node:assert'); const http = require('node:http');
const { ScreenServer } = require('../lib/server'); const { Moonraker, baseUrl } = require('../lib/moonraker');
const PNG = Buffer.concat([Buffer.from([0x89]), Buffer.from('PNG\r\n\x1a\n'), Buffer.alloc(50)]);
const wait = (ms) => new Promise((r) => setTimeout(r, ms));

function fakePrinter(opts = {}) {
  const st = { state: 'printing', progress: 0.25, dur: 3600, calls: [], cur: 50, ...opts };
  const srv = http.createServer((q, r) => {
    const j = (o, c = 200) => { r.writeHead(c); r.end(JSON.stringify({ result: o })); };
    if (st.apiKey && q.headers['x-api-key'] !== st.apiKey) return j({}, 401);
    if (q.url === '/printer/objects/list') return j({ objects: ['print_stats', 'virtual_sdcard', 'toolhead', 'gcode_move', 'fan', 'heater_bed', 'extruder', 'extruder1', 'temperature_sensor cavity'] });
    if (q.url.startsWith('/printer/objects/query')) return j({ status: { print_stats: { state: st.state, filename: 'sub dir/Ca\u0301t #1.gcode', print_duration: st.dur, info: { current_layer: st.cur, total_layer: 200 } }, virtual_sdcard: { progress: st.progress }, toolhead: { extruder: 'extruder1' }, gcode_move: { speed_factor: 1.2 }, fan: { speed: 0.5 }, heater_bed: { temperature: 60.2 }, extruder: { temperature: 30 }, extruder1: { temperature: 220.4 }, 'temperature_sensor cavity': { temperature: 40 } } });
    if (q.url.startsWith('/server/files/metadata')) return j({ estimated_time: 10800, thumbnails: [{ width: 48, relative_path: '.thumbs/a-48.png' }, { width: 300, relative_path: '.thumbs/a 300.png' }] });
    if (q.url.startsWith('/server/files/gcodes/')) { if (q.url.includes('.thumbs')) st.thumbUrl = q.url; r.writeHead(200); return r.end(PNG); }
    if (q.method === 'POST') { st.calls.push(q.url); return j('ok'); }
    r.writeHead(404); r.end();
  });
  return new Promise((ok) => srv.listen(0, '127.0.0.1', () => ok({ st, srv, port: srv.address().port })));
}

test('a screen gets state, picture and working buttons; strangers get nothing', async () => {
  const f = await fakePrinter();
  const s = new ScreenServer({ unit: 'F', printers: [{ id: 'a1', key: 'k'.repeat(32), name: 'Printer 3', host: '127.0.0.1', port: f.port }] });
  const port = await s.listen(0, '127.0.0.1'); await wait(400);
  const go = (p, o = {}) => fetch(`http://127.0.0.1:${port}/screen/a1/${p}`, { headers: { 'X-Screen-Key': 'k'.repeat(32) }, ...o });
  const d = await (await go('state')).json();
  assert.equal(d.title, 'PRINTER 3'); assert.equal(d.pct, 25); assert.equal(d.elapsed, 3600);
  assert.equal(d.left, 7200);                       // early: slicer estimate
  assert.equal(d.file, 'Cat #1'); assert.equal(d.layer, 'Layer  50/200');
  assert.equal(d.nozzle, 'Nozzle  429\u00b0F');     // the active tool, not the first one
  assert.equal(d.chamber, 'Chamber  104\u00b0F'); assert.equal(d.can_pause, true); assert.equal(d.can_resume, false);
  assert.ok(JSON.stringify(d).length < 1500);
  assert.equal(f.st.thumbUrl, '/server/files/gcodes/sub%20dir/.thumbs/a%20300.png');
  assert.deepEqual(Buffer.from(await (await go('thumb.png')).arrayBuffer()), PNG);
  assert.equal((await go('state', { headers: {} })).status, 404);
  assert.equal((await go('action/cancel', { method: 'POST', headers: { 'X-Screen-Key': 'x'.repeat(32) } })).status, 404);
  assert.equal((await go('action/cancel')).status, 405);            // GET never acts
  assert.equal((await go('action/resume', { method: 'POST' })).status, 409);
  assert.deepEqual(f.st.calls, []);
  assert.equal((await go('action/pause', { method: 'POST' })).status, 200); await wait(100);
  assert.deepEqual(f.st.calls, ['/printer/print/pause']);
  s.close(); f.srv.close();
});

test('late in a print the time left comes from the printer', async () => {
  const f = await fakePrinter({ progress: 0.8, dur: 8000, cur: 160 });
  const m = new Moonraker({ host: `127.0.0.1:${f.port}` }); await m.poll();
  assert.equal(m.snapshot().left, 2000); f.srv.close();
});

test('clear errors for wrong addresses and missing keys', async () => {
  await assert.rejects(Moonraker.test({ host: '127.0.0.1', port: 9 }), /Could not reach/);
  assert.throws(() => baseUrl('my printer!'), /does not look like/);
  const f = await fakePrinter({ apiKey: 'secret' });
  await assert.rejects(Moonraker.test({ host: '127.0.0.1', port: f.port }), /API key/);
  assert.equal((await Moonraker.test({ host: '127.0.0.1', port: f.port, apiKey: 'secret' })).tools, 2); f.srv.close();
});

test('an unreachable printer shows as offline, not as an error', async () => {
  const s = new ScreenServer({ unit: 'C', printers: [{ id: 'a1', key: 'k', name: 'X', host: '127.0.0.1', port: 9 }] });
  await wait(200); assert.equal(s.payload(s.config.printers[0]).state_text, 'PRINTER OFFLINE'); s.close();
});

test('a busy port moves only when no screen depends on it', async () => {
  const other = http.createServer((q, r) => { r.writeHead(401); r.end(); }); await new Promise((ok) => other.listen(0, '127.0.0.1', ok)); const busy = other.address().port;
  const s = new ScreenServer({ unit: 'C', printers: [] });
  await assert.rejects(s.listenSafely(busy, false, '127.0.0.1'), { code: 'EADDRINUSE' });
  const got = await s.listenSafely(busy, true, '127.0.0.1'); assert.notEqual(got, busy);
  assert.equal((await fetch(`http://127.0.0.1:${got}/screen/x/state`)).status, 404); s.close(); other.close();
});
test('editing keeps the screen link and the saved API key', () => {
  const { Store } = require('../lib/store'); const dir = require('node:fs').mkdtempSync(require('node:path').join(require('node:os').tmpdir(), 'ps-'));
  const st = new Store(dir); const a = { ...st.put({ name: 'A', host: '192.168.1.87', apiKey: 'zz' }) }; const b = st.put({ id: a.id, name: 'A', host: '192.168.1.86', apiKey: '' });
  assert.equal(b.key, a.key); assert.equal(b.apiKey, 'zz'); assert.equal(b.host, '192.168.1.86'); assert.equal(st.data.printers.length, 1);
});

test('the Wi-Fi list keeps 2.4 GHz networks and copes with hidden, repeated and translated ones', () => {
  const { parse } = require('../lib/wifi'); const b = (s, g) => `    BSSID 1   : aa:bb\r\n         Signal             : ${s}%  \r\n${g ? `         Band               : ${g} GHz\r\n` : ''}         Bss Load:\r\n             Channel Utilization:        172 (67 %)\r\n`;
  const out = parse('Interface name : Wi-Fi \r\nSSID 1 : \r\n' + b(99, '2.4') + 'SSID 2 : Home: up & down\r\n' + b(95, '5') + b(60, '2.4') + 'SSID 3 : Fast\r\n' + b(90, '5') + 'SSID 4 : Old\r\n' + b(30) + 'SSID 5 : Caf\u00e9\r\n' + b(70, '2,4'));
  assert.deepEqual(out, [{ ssid: 'Caf\u00e9', signal: 70 }, { ssid: 'Home: up & down', signal: 60 }, { ssid: 'Old', signal: 30 }]);
  assert.deepEqual(parse('There is no wireless interface on the system.'), []);
});

test('updates need the key, are offered once, and page times are kept sane', async () => {
  const { pageSeconds } = require('../lib/server'); assert.deepEqual(pageSeconds({ home: 0, layers: 0, cam1: 2, cam2: 9999, tools: 'x' }), { home: 15, layers: 0, cam1: 5, cam2: 600, tools: 10, stats: 10 });
  const key = 'a'.repeat(32), s = new ScreenServer({ unit: 'C', printers: [{ id: 'a1', key, name: 'X', host: '127.0.0.1', port: 9 }] }); s.firmware = { crowpanel5: { data: Buffer.from('new'), md5: 'm' }, 'p4-7b': { data: Buffer.from('seven'), md5: 'n' } };
  const port = await s.listen(0, '127.0.0.1'), get = (k) => fetch(`http://127.0.0.1:${port}/screen/a1/fw/${k}.bin`).then((r) => r.status);
  assert.equal(await get(key), 404); s.updates.add('a1'); assert.equal(await get('b'.repeat(32)), 404); assert.equal(await get(key), 200); assert.equal(await get(key), 404);
  // a screen that says it is a 7B gets the 7B update, and camera pictures at its size
  const st = await fetch(`http://127.0.0.1:${port}/screen/a1/state`, { headers: { 'X-Screen-Key': key, 'X-Screen-Model': 'p4-7b' } }); assert.equal(st.status, 200);
  assert.equal(s.model('a1').w, 1024); s.updates.add('a1'); assert.equal((await s.payload(s.config.printers[0])).fw, 'n');
  assert.equal(await fetch(`http://127.0.0.1:${port}/screen/a1/fw/${key}.bin`).then((r) => r.text()), 'seven');
  assert.equal(s.model('nobody').id, 'crowpanel5'); s.close();
});

test('settings still reach a screen that restarts and puts noise on the USB line', async () => {
  const { sendSettings } = await import('../ui/serial.mjs'); const got = []; let ctl, errors = 0, isOpen = false, held = false, running = false; // running: only after a real reset
  const port = {
    async open() { isOpen = true; port.fresh(); setTimeout(() => port.noise(), 30); setTimeout(() => port.noise(), 80); }, async setSignals(x) { if (x.requestToSend) { assert.equal(x.dataTerminalReady, false); held = true; } else if (held) { held = false; running = true; } }, async close() { assert.ok(!port.readable.locked && !port.writable.locked); isOpen = false; },
    fresh() { port.readable = new ReadableStream({ start(c) { ctl = c; } }); }, noise() { errors++; const c = ctl; port.fresh(); c.error(new Error('BreakError')); },
    writable: new WritableStream({ write(b) { const s = new TextDecoder().decode(b); if (errors < 2 || !running) return; const say = (x) => ctl.enqueue(new TextEncoder().encode(x)); if (s.includes('PSHELLO')) say('PSREADY\n'); if (s.startsWith('PSCFG ')) { got.push(JSON.parse(s.slice(6))); say('PSOK\n'); } } }),
  };
  await sendSettings(port, { ssid: 'Home', pass: 'secret12' }, { tick: 10 }); assert.equal(errors, 2); assert.deepEqual(got, [{ ssid: 'Home', pass: 'secret12' }]); assert.equal(isOpen, false);
});

// When the print finishes, as the screens show it
test('finish: today, later this week, a week away, unknown', () => {
  const { finish } = require('../lib/server');
  const now = new Date(2026, 11, 23, 14, 0, 0).getTime();   // Wednesday 2:00 PM
  assert.deepStrictEqual(finish(2.5 * 3600, now).day, 'Today');
  assert.match(finish(2.5 * 3600, now).time, /^4:30 PM$/);
  assert.strictEqual(finish(20 * 3600, now).day, 'Thursday');
  assert.match(finish(8 * 86400, now).day, /^Thu, Dec 31$/);
  assert.strictEqual(finish(null, now), null);
  assert.strictEqual(finish(-1, now), null);
  assert.ok(/^[\x20-\x7e]+$/.test(finish(3600, now).time), 'plain characters only (the screen fonts)');
});
test('screen state carries the finish time only while printing or paused', () => {
  const { screenState } = require('../lib/server');
  const p = { name: 'U1' };
  const a = screenState(p, { state: 'printing', left: 3600, pct: 50 }, 'C');
  assert.ok(a.ends.includes(' at ') && a.ends_day && a.ends_time);
  const b = screenState(p, { state: 'complete', left: 0, pct: 100 }, 'C');
  assert.deepStrictEqual([b.ends, b.ends_day, b.ends_time], ['', '--', '']);
});
