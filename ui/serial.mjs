// Sends the settings line to a screen over USB and waits for its answer.
// The screen only answers once it has restarted into the new firmware. Boards wire their reset differently, so several
// ways are tried in turn: pulse the reset line (RTS), release both lines (boards whose wiring is the other way round),
// leave the lines alone. If none works, the person is asked to press the screen's RESET button or unplug it and plug it
// back in, and setup carries on by itself as soon as the screen answers (also on its new port after a re-plug).
const pause = (ms) => new Promise((r) => setTimeout(r, ms));
const WAYS = [
  { name: 'reset line pulsed', signals: [[{ dataTerminalReady: false, requestToSend: true }, 150], [{ dataTerminalReady: false, requestToSend: false }, 0]], tries: 6 },
  { name: 'both lines released', signals: [[{ dataTerminalReady: true, requestToSend: true }, 0]], tries: 3 },
  { name: 'lines left alone', signals: [], tries: 2 },
];
export async function sendSettings(port, cfg, { tick = 150, onStep = () => {}, log = () => {}, manualMs = 120000 } = {}) {
  const info = port.getInfo ? port.getInfo() : {};
  for (const way of WAYS) {
    const r = await session(port, way, cfg, tick, log);
    if (r === 'done') return;
    if (r === 'gone') break;   // unplugged: wait for it below
  }
  // last resort: the person restarts the screen; it may come back as a new port after a re-plug
  onStep('manual'); log('asking for a manual restart');
  const until = Date.now() + manualMs;
  while (Date.now() < until) {
    const p = await samePort(port, info);
    if (!p) { await pause(1000); continue; }
    // Keep the port open for the whole wait: opening and closing a chip's built-in USB port restarts it, which looks like a
    // reboot loop. Unplugging ends the session ('gone'), and the next round picks up the new port.
    port = p;
    const r = await session(port, { name: 'after a manual restart', signals: [], tries: Math.max(1, Math.ceil((until - Date.now()) / (20 * tick))) }, cfg, tick, log);
    if (r === 'done') return;
    if (r === 'gone') await pause(1000);
  }
  throw new Error("The screen didn't answer. Press its RESET (RST) button, or unplug it, wait a few seconds and plug it back in, then choose \"Only change Wi-Fi settings\". Make sure you pick the screen's port (often named CH340 or USB Serial).");
}

// the screen's port: the same one, or the one with the same USB ids after it was unplugged and plugged back in
async function samePort(port, info) {
  if (!navigator.serial || !navigator.serial.getPorts) return port;
  const list = await navigator.serial.getPorts().catch(() => []);
  if (list.includes(port)) return port;
  return list.find((p) => { const i = p.getInfo ? p.getInfo() : {}; return info.usbVendorId && i.usbVendorId === info.usbVendorId && i.usbProductId === info.usbProductId; }) || null;
}

// one try: open the port, restart the screen one way, say hello until it answers, send the settings. 'done' | 'no' | 'gone'
async function session(port, way, cfg, tick, log) {
  try { await port.open({ baudRate: 115200, bufferSize: 16384 }); } catch (e) { log(`${way.name}: can't open the port (${e.message})`); return 'gone'; }
  const enc = new TextEncoder(), dec = new TextDecoder(); let text = '', open = true, reader = null, gone = false;
  // A restarting screen puts noise on the line. The browser reports that as an error and ends the
  // current reader, so a new one has to take over or every later answer is missed.
  const pump = (async () => {
    while (open && port.readable) {
      reader = port.readable.getReader();
      try { while (open) { const { value, done } = await reader.read(); if (done) break; text = (text + dec.decode(value, { stream: true })).slice(-4000); } } catch { /* noise, or unplugged */ } finally { reader.releaseLock(); reader = null; }
      await pause(10);
    }
    if (open) gone = true;
  })();
  const send = async (s) => { const w = port.writable && port.writable.getWriter(); if (!w) { gone = true; throw new Error('The screen was unplugged.'); } try { await w.write(enc.encode(s)); } finally { w.releaseLock(); } };
  const until = async (re, line, times) => { for (let i = 0; i < times && !gone; i++) { await send(line).catch(() => {}); for (let k = 0; k < 20 && !gone; k++) { await pause(tick); const m = re.exec(text); if (m) return m; } } return null; };
  try {
    for (const [sig, ms] of way.signals) { await port.setSignals(sig).catch(() => {}); if (ms) await pause(ms); }
    if (!await until(/PSREADY/, '\nPSHELLO\n', way.tries)) { log(`${way.name}: no answer${gone ? ' (unplugged)' : ''}`); return gone ? 'gone' : 'no'; }
    log(`${way.name}: the screen answered`);
    text = '';
    const m = await until(/PSOK|PSERR [^\r\n]*/, 'PSCFG ' + JSON.stringify(cfg) + '\n', 3);
    if (!m) throw new Error("The screen didn't confirm its settings. Try \"Only change Wi-Fi settings\".");
    if (m[0] !== 'PSOK') throw new Error('The screen refused the settings: ' + m[0].slice(6));
    return 'done';
  } finally { open = false; if (reader) await reader.cancel().catch(() => {}); await pump; await port.close().catch(() => {}); }
}
