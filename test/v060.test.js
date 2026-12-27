// 0.6.0: print controls, a printer's cameras, cleaned-up logs, names instead of addresses, finding printers.
const test = require('node:test');
const assert = require('node:assert');
const { tuneScript, tuneInfo } = require('../monitor/tune');
const { cameraSources } = require('../monitor/watch');
const { clean } = require('../lib/log');
const { parseA, resolve } = require('../lib/resolve');
const { targets } = require('../lib/discover');

const U1 = ['fan', 'fan_generic e1_fan', 'fan_generic cavity_fan', 'heater_fan e0_nozzle_fan', 'extruder', 'extruder1', 'heater_bed',
  'gcode_macro SET_PAUSE_AT_LAYER', 'gcode_macro SET_PAUSE_NEXT_LAYER', 'print_stats'];
const ctx = (over = {}) => ({ objects: U1, limits: { extruder: 300, extruder1: 300, heater_bed: 100 }, state: 'printing',
  status: { print_stats: { info: { current_layer: 10, total_layer: 80 } } }, ...over });

test('print controls become exactly one checked G-code line', () => {
  assert.strictEqual(tuneScript({ kind: 'speed', pct: 150 }, ctx()), 'M220 S150');
  assert.strictEqual(tuneScript({ kind: 'flow', pct: '95' }, ctx()), 'M221 S95');
  assert.strictEqual(tuneScript({ kind: 'fan', fan: 'fan', pct: 100 }, ctx()), 'M106 S255');
  assert.strictEqual(tuneScript({ kind: 'fan', fan: 'fan_generic cavity_fan', pct: 45 }, ctx()), 'SET_FAN_SPEED FAN=cavity_fan SPEED=0.45');
  assert.strictEqual(tuneScript({ kind: 'temp', heater: 'extruder1', target: 220 }, ctx()), 'SET_HEATER_TEMPERATURE HEATER=extruder1 TARGET=220');
  assert.strictEqual(tuneScript({ kind: 'temp', heater: 'heater_bed', target: 0 }, ctx({ state: 'standby' })), 'SET_HEATER_TEMPERATURE HEATER=heater_bed TARGET=0', 'temperatures any time');
  assert.strictEqual(tuneScript({ kind: 'pause_at_layer', layer: 40 }, ctx()), 'SET_PAUSE_AT_LAYER ENABLE=1 LAYER=40');
  assert.strictEqual(tuneScript({ kind: 'pause_at_layer', layer: 0 }, ctx({ state: 'standby' })), 'SET_PAUSE_AT_LAYER ENABLE=0');
  assert.strictEqual(tuneScript({ kind: 'pause_next_layer', on: true }, ctx()), 'SET_PAUSE_NEXT_LAYER ENABLE=1');
});

test('print controls refuse anything out of range, unknown or injected', () => {
  const bad = [
    [{ kind: 'speed', pct: 5 }, /from 10 to 300/], [{ kind: 'speed', pct: 'x' }, /from 10/], [{ kind: 'flow', pct: 200 }, /from 50 to 150/],
    [{ kind: 'temp', heater: 'heater_bed', target: 120 }, /from 0 to 100/], [{ kind: 'temp', heater: 'extruder', target: 301 }, /from 0 to 300/],
    [{ kind: 'temp', heater: 'extruder3', target: 200 }, /no such heater/], [{ kind: 'temp', heater: 'extruder\nFIRMWARE_RESTART', target: 1 }, /no such heater/],
    [{ kind: 'fan', fan: 'heater_fan e0_nozzle_fan', pct: 50 }, /no such fan|can’t be set/], [{ kind: 'fan', fan: 'fan_generic x; G28', pct: 5 }, /no such fan/],
    [{ kind: 'pause_at_layer', layer: 10 }, /layer from 11 to 80/], [{ kind: 'pause_at_layer', layer: 81 }, /from 11 to 80/],
    [{ kind: 'pause_at_layer', layer: 20 }, /during a print/, { state: 'standby' }],
    [{ kind: 'pause_at_layer', layer: 20 }, /doesn’t offer/, { objects: ['print_stats'] }],
    [{ kind: 'gcode', script: 'G28' }, /Unknown change/], [null, /Unknown change/],
  ];
  for (const [c, re, over] of bad) assert.throws(() => tuneScript(c, ctx(over)), re, JSON.stringify(c));
});

test('the page learns which fans and heaters there are and any pause already set', () => {
  const i = tuneInfo(ctx({ status: { 'gcode_macro SET_PRINT_STATS_INFO': { pause_at_layer: { enable: true, layer: 42 }, pause_next_layer: { enable: false } } } }));
  assert.deepStrictEqual(i.fans, ['fan', 'fan_generic e1_fan', 'fan_generic cavity_fan'], 'heater fans are automatic: not offered');
  assert.deepStrictEqual(i.heaters.map((h) => `${h.name}:${h.max}`), ['extruder:300', 'extruder1:300', 'heater_bed:100']);
  assert.deepStrictEqual(i.pause, { at_layer: true, next_layer: true, layer: 42, next: false });
});

test('a printer’s cameras: the U1’s own once (with paxx12’s snapshot as fallback), its USB camera, an extra address', () => {
  const base = 'http://printer.test';
  const cams = [{ name: 'case', snapshot_url: '/webcam/snapshot.jpg', service: 'webrtc-camerastreamer' }, { name: 'usb', snapshot_url: '/webcam2/snapshot.jpg' }];
  const s = cameraSources(cams, { mode: 'u1', url: '', port80Base: base, extra: 'http://cam.test/stream' });
  assert.deepStrictEqual(s.map((x) => x.key), ['builtin', 'webcam:usb', 'extra']);
  assert.strictEqual(s[0].fallback, 'http://printer.test/webcam/snapshot.jpg');
  assert.strictEqual(s[1].name, 'USB camera');
  assert.strictEqual(s[2].mode, 'mjpeg');
  assert.deepStrictEqual(cameraSources(cams, { mode: 'off', port80Base: base }), [], 'no camera: none at all');
  assert.strictEqual(cameraSources([...cams, ...cams, ...cams], { mode: 'u1', port80Base: base }).length, 4, 'at most 4');
});

test('logs and bug reports never carry secrets or personal details', () => {
  const out = clean('GET http://192.168.1.87:7125/x?token=abc123&k=zzz X-Api-Key: deadbeef C:\\Users\\jamie\\AppData pass=hunter22 8.8.8.8 aa:bb:cc:dd:ee:ff jo@example.com /fw/0123456789abcdef0123456789abcdef.bin my-key-value-123', ['my-key-value-123']);
  for (const leak of ['abc123', 'zzz', 'deadbeef', 'jamie', 'hunter22', '8.8.8.8', 'aa:bb', 'jo@example.com', '0123456789abcdef', 'my-key-value-123', '.1.87']) assert.ok(!out.includes(leak), `${leak} in ${out}`);
  assert.match(out, /192\.168\.x\.87/, 'home addresses keep enough to tell printers apart');
  assert.strictEqual(clean('Disk: 50% · Printer: ready'), 'Disk: 50% · Printer: ready', 'ordinary words are left alone');
});

test('names: an mDNS answer is read, and an address is used as it is', async () => {
  // answer for u1.local A 192.168.1.86 (with a compressed name pointer)
  const q = Buffer.from([0, 0, 0x84, 0, 0, 0, 0, 1, 0, 0, 0, 0]);
  const name = Buffer.from([2, 0x75, 0x31, 5, 0x6c, 0x6f, 0x63, 0x61, 0x6c, 0]);
  const rr = Buffer.from([0, 1, 0x80, 1, 0, 0, 0, 120, 0, 4, 192, 168, 1, 86]);
  assert.strictEqual(parseA(Buffer.concat([q, name, rr]), 'u1.local'), '192.168.1.86');
  assert.strictEqual(parseA(Buffer.concat([q, name, rr]), 'other.local'), null);
  assert.deepStrictEqual(await resolve('192.168.1.86'), { ip: '192.168.1.86', via: '192.168.1.86', name: '' });
  assert.strictEqual((await resolve('localhost')).ip, '127.0.0.1');
  await assert.rejects(resolve('bad name!'), /does not look like/);
});

test('finding printers asks only this computer’s home network, never VPNs', () => {
  const t = targets([{ address: '192.168.1.20', netmask: '255.255.255.0', rank: 0 }, { address: '10.8.0.2', netmask: '255.255.255.0', rank: 10 }]);
  assert.strictEqual(t.length, 253);
  assert.ok(t.includes('192.168.1.86') && !t.includes('192.168.1.20') && !t.some((x) => x.startsWith('10.8.')));
  assert.strictEqual(targets([{ address: '10.0.5.9', netmask: '255.0.0.0', rank: 1 }]).length, 253, 'a huge network: only our /24');
});

test('a camera hiccup isn’t shown as “unavailable” until it fails three times in a row', () => {
  const { Camera } = require('../monitor/camera');
  const c = new Camera({ port80Base: 'http://printer.test', mode: 'u1', log: () => {} });
  const e500 = Object.assign(new Error('the camera answered with error 500'), { status: 500 });
  assert.ok(c.failed(e500) < 1000); assert.strictEqual(c.error, ''); assert.strictEqual(c.info().retrying, true);
  c.failed(e500); assert.strictEqual(c.error, '');
  c.failed(e500); assert.match(c.error, /error 500/);
  c.ok(); assert.strictEqual(c.error, ''); assert.strictEqual(c.fails, 0);
});
