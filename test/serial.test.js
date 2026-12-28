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
    assert.equal(/^ +- native_usb\.h$/m.test(y), f.includes('jc1060p470'), f);
  }
});

test('Guition P4 firmware updates an old radio chip once the screen is set up, and gives up after a few tries', () => {
  const dir = path.join(__dirname, '..', 'firmware-source');
  for (const f of fs.readdirSync(dir).filter((x) => /^printer-screen.*\.yaml$/.test(x))) {
    const y = fs.readFileSync(path.join(dir, f), 'utf8');
    const block = (/^update:\r?\n(?:[ #].*\r?\n|\r?\n)+/m.exec(y) || [''])[0];
    assert.equal(!!block, f.includes('jc1060p470'), f);
    if (!block) continue;
    assert.match(block, /type: embedded/); assert.match(block, /sha256: [0-9a-f]{64}/);
    assert.match(block, /cfg_ssid/, 'not while the app is still sending settings (that restarts the screen)');
    assert.match(block, /id\(radio_tries\) < 3/); assert.match(y, /- id: radio_tries[^\n]*\n +type: int\r?\n +restore_value: true/);
  }
});
