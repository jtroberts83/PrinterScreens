'use strict';
const test = require('node:test'); const assert = require('node:assert'); const fs = require('node:fs'); const path = require('node:path');

// Opening or closing a chip's built-in USB port restarts it, so reopening the port again and again looks like a reboot loop.
test('waiting for a manual restart keeps the port open instead of restarting the screen over and over', async () => {
  const { sendSettings } = await import('../ui/serial.mjs'); let opens = 0, atManual = null;
  const port = {
    async open() { opens++; port.readable = new ReadableStream({}); port.writable = new WritableStream({}); },
    async setSignals() {}, async close() { port.readable = port.writable = null; },
  };
  await assert.rejects(sendSettings(port, { ssid: 'Home' }, { tick: 1, manualMs: 1500, onStep: () => { atManual = opens; } }), /didn't answer/);
  assert.equal(opens - atManual, 1);
});

test('Guition P4 screens also take their settings on the chip’s built-in USB port; the other boards are unchanged', () => {
  const dir = path.join(__dirname, '..', 'firmware-source');
  for (const f of fs.readdirSync(dir).filter((x) => /^printer-screen.*\.yaml$/.test(x))) {
    const y = fs.readFileSync(path.join(dir, f), 'utf8');
    assert.equal(/^ +- native_usb\.h$/m.test(y), /jc1060p470|jc8012p4a1/.test(f), f);
  }
});

test('Guition P4 firmware updates an old radio chip once the screen is set up, and gives up after a few tries', () => {
  const dir = path.join(__dirname, '..', 'firmware-source');
  for (const f of fs.readdirSync(dir).filter((x) => /^printer-screen.*\.yaml$/.test(x))) {
    const y = fs.readFileSync(path.join(dir, f), 'utf8');
    const block = (/^update:\r?\n(?:[ #].*\r?\n|\r?\n)+/m.exec(y) || [''])[0];
    assert.equal(!!block, /jc1060p470|jc8012p4a1/.test(f), f);
    if (!block) continue;
    assert.match(block, /type: embedded/); assert.match(block, /sha256: [0-9a-f]{64}/);
    assert.match(block, /cfg_ssid/, 'not while the app is still sending settings (that restarts the screen)');
    assert.match(block, /id\(radio_tries\) < 3/); assert.match(y, /- id: radio_tries[^\n]*\n +type: int\r?\n +restore_value: true/);
  }
});

// Recorded on a JC1060P470 labelled V3 (V2 firmware): the GT911 reports 1024 x 600 the same way round as the picture. Turning
// it made a tap at the top right land on the thumbnail at the top left, and moved the Pause and Cancel buttons.
test('Guition JC1060P470: touches are used as the panel reports them', () => {
  for (const v of ['jc1060p470', 'jc1060p470-v2']) {
    const y = fs.readFileSync(path.join(__dirname, '..', 'firmware-source', `printer-screen-${v}.yaml`), 'utf8').replace(/\r/g, '');
    const touch = /^touchscreen:\n(?: .*\n)+/m.exec(y)[0]; assert.match(touch, /gt911/); assert.doesNotMatch(touch, /^ *(transform|swap_xy|mirror_[xy]):/m);
  }
});
