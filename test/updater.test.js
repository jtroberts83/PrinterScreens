'use strict';
const test = require('node:test');
const assert = require('node:assert');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const U = require('../lib/updater');

test('version order', () => {
  assert.ok(U.newer('0.5.0', '0.4.9')); assert.ok(U.newer('v1.0.0', '0.9.9')); assert.ok(U.newer('0.10.0', '0.9.0'));
  assert.ok(!U.newer('0.4.0', '0.4.0')); assert.ok(!U.newer('0.3.9', '0.4.0'));
});

test('what changed since the running version, newest first', () => {
  const log = '# Changelog\n\n## 0.6.0\n- six\n\n## 0.5.0\n- five\n  more\n\n## 0.4.0\n- four\n';
  assert.deepEqual(U.changesSince(log, '0.4.0'), [{ version: '0.6.0', text: '- six' }, { version: '0.5.0', text: '- five\n  more' }]);
  assert.deepEqual(U.changesSince(log, '0.6.0'), []);
});

test('the Windows zip of a release (not the source zip)', () => {
  const rel = { assets: [{ name: 'PrinterScreens-0.5.0-source.zip' }, { name: 'PrinterScreens-win-x64.zip' }, { name: 'SHA256SUMS.txt' }] };
  assert.equal(U.winZip(rel).name, 'PrinterScreens-win-x64.zip');
  assert.equal(U.winZip({ assets: [{ name: 'PrinterScreens-0.4.0-windows.zip' }] }).name, 'PrinterScreens-0.4.0-windows.zip');
});

test('check() finds the newest release and its notes', async () => {
  const rel = (tag, extra = {}) => ({ tag_name: tag, html_url: `https://x/${tag}`, assets: [{ name: 'PrinterScreens-win-x64.zip', browser_download_url: `https://x/${tag}.zip`, size: 9 }, { name: 'SHA256SUMS.txt', browser_download_url: 'https://x/sums' }], ...extra });
  const fetch = async (url) => {
    if (url.endsWith('/releases?per_page=30')) return { ok: true, json: async () => [rel('v0.5.0'), rel('v0.7.0', { prerelease: true }), rel('v0.6.0')] };
    if (url.endsWith('/releases/latest')) return { ok: true, json: async () => rel('v0.6.0') };
    if (url.includes('CHANGELOG.md')) return { ok: true, text: async () => '## 0.6.0\n- new\n## 0.5.0\n- older\n' };
    return { ok: false, status: 404 };
  };
  const info = await U.check({ fetch, current: '0.5.0' });
  assert.equal(info.latest, '0.6.0'); assert.ok(info.available); assert.equal(info.zip.url, 'https://x/v0.6.0.zip'); assert.equal(info.sumsUrl, 'https://x/sums');
  assert.deepEqual(info.notes, [{ version: '0.6.0', text: '- new' }]);
  assert.equal((await U.check({ fetch, current: '0.6.0' })).available, false);
});

test('only a release folder can update itself', () => {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), 'ps-upd-'));
  fs.mkdirSync(path.join(root, 'app'));
  fs.writeFileSync(path.join(root, 'app', 'Printer Screens.exe'), '');
  assert.equal(U.installLayout(path.join(root, 'app', 'Printer Screens.exe')), null, 'no launcher yet');
  fs.writeFileSync(path.join(root, 'Printer Screens.exe'), '');
  assert.equal(U.installLayout(path.join(root, 'app', 'Printer Screens.exe')).root, root);
  assert.equal(U.installLayout(path.join(root, 'Printer Screens.exe')), null, 'an old-style folder');
  // the unpacked release: with or without one wrapper folder
  assert.equal(U.releaseTop(root, 'Printer Screens.exe'), root);
  const wrap = fs.mkdtempSync(path.join(os.tmpdir(), 'ps-upd-'));
  fs.renameSync(root, path.join(wrap, 'inner'));
  assert.equal(U.releaseTop(wrap, 'Printer Screens.exe'), path.join(wrap, 'inner'));
  fs.rmSync(wrap, { recursive: true, force: true });
});
