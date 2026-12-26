'use strict';
// Wi-Fi networks this computer can see, for picking instead of typing. Returns [] when there is no
// Wi-Fi adapter, when Windows location access is off, or on other systems; the name is then typed.
const { execFile } = require('node:child_process');

// "SSID 1 : name" and "2.4 GHz" look the same in every Windows language; other labels are translated.
function parse(text) {
  const nets = new Map(); let cur = null;
  for (const line of text.split(/\r?\n/)) {
    const m = /^SSID \d+\s*: ?(.*)$/.exec(line);
    if (m) { const name = m[1].trimEnd(); cur = name ? nets.get(name) || { ssid: name, signal: 0, b24: false, other: false } : null; if (cur) nets.set(name, cur); continue; }
    if (!cur) continue;
    const sig = /:\s*(\d{1,3})\s?%\s*$/.exec(line); if (sig) { cur.last = Number(sig[1]); cur.signal = Math.max(cur.signal, cur.last); }
    if (/:\s*2[.,]4\s*GHz/i.test(line)) { cur.b24 = true; cur.sig24 = Math.max(cur.sig24 || 0, cur.last || 0); }
    else if (/:\s*[56]\s*GHz/i.test(line)) cur.other = true;
  }
  // The screen only has 2.4 GHz Wi-Fi. Older Windows doesn't say the band: keep those.
  return [...nets.values()].filter((n) => n.b24 || !n.other).map((n) => ({ ssid: n.ssid, signal: n.b24 ? n.sig24 : n.signal })).sort((a, b) => b.signal - a.signal);
}

function networks() {
  if (process.platform !== 'win32') return Promise.resolve([]);
  return new Promise((ok) => execFile('cmd.exe', ['/d', '/c', 'chcp 65001>nul & netsh wlan show networks mode=bssid'], { timeout: 10000, windowsHide: true, encoding: 'utf8', maxBuffer: 4e6 }, (_e, out) => ok(parse(String(out || '')))));
}
module.exports = { networks, parse };
