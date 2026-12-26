// Sends the settings line to a screen over USB and waits for its answer.
const wait = (ms) => new Promise((r) => setTimeout(r, ms));
export async function sendSettings(port, cfg, { tick = 150, tries = 10 } = {}) {
  await port.open({ baudRate: 115200, bufferSize: 16384 });
  const enc = new TextEncoder(), dec = new TextDecoder(); let text = '', open = true, reader = null;
  // A restarting screen puts noise on the line. The browser reports that as an error and ends the
  // current reader, so a new one has to take over or every later answer is missed.
  const pump = (async () => {
    while (open && port.readable) {
      reader = port.readable.getReader();
      try { while (open) { const { value, done } = await reader.read(); if (done) break; text = (text + dec.decode(value, { stream: true })).slice(-4000); } } catch { /* noise, or unplugged */ } finally { reader.releaseLock(); reader = null; }
      await wait(10);
    }
  })();
  const send = async (s) => { const w = port.writable && port.writable.getWriter(); if (!w) throw new Error('The screen was unplugged.'); try { await w.write(enc.encode(s)); } finally { w.releaseLock(); } };
  const until = async (re, line, times) => { for (let i = 0; i < times; i++) { await send(line).catch((e) => { if (!port.writable) throw e; }); for (let k = 0; k < 20; k++) { await wait(tick); const m = re.exec(text); if (m) return m; } } return null; };
  try {
    // Restart the screen: RTS pulls its reset line low. After installing it is still in install mode
    // (black screen) and stays there until this happens.
    await port.setSignals({ dataTerminalReady: false, requestToSend: true }); await wait(150);
    await port.setSignals({ dataTerminalReady: false, requestToSend: false });
    if (!await until(/PSREADY/, '\nPSHELLO\n', tries)) throw new Error("The screen didn't answer. Unplug it, wait a few seconds, plug it back in and choose \"Only change Wi-Fi settings\". Make sure you pick the screen's port (often named CH340).");
    text = '';
    const m = await until(/PSOK|PSERR [^\r\n]*/, 'PSCFG ' + JSON.stringify(cfg) + '\n', 3);
    if (!m) throw new Error("The screen didn't confirm its settings. Try \"Only change Wi-Fi settings\".");
    if (m[0] !== 'PSOK') throw new Error('The screen refused the settings: ' + m[0].slice(6));
  } finally { open = false; if (reader) await reader.cancel().catch(() => {}); await pump; await port.close().catch(() => {}); }
}
