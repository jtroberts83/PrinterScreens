'use strict';
// The app's log (printer-screens.log in the data folder), and clean(): what makes any text safe to share.
// Normal logging records what matters (printers added, errors, updates); verbose logging (Settings → Diagnostics)
// also records every printer request, camera retry and screen visit, for a bug report. Nothing secret is ever
// written: API keys, screen keys, passwords and tokens are replaced before a line reaches the file.
const fs = require('node:fs'); const path = require('node:path'); const os = require('node:os');

const MAX = 4e6;

// Replaces anything secret or personal in a piece of text. `secrets` are exact values to hide (API keys, screen keys).
function clean(text, secrets = []) {
  let s = String(text == null ? '' : text);
  for (const v of secrets) if (v && String(v).length >= 6) s = s.split(String(v)).join('[hidden]');
  s = s
    // key=value pairs and headers that carry secrets
    .replace(/\b((?:api[_-]?key|x-api-key|x-screen-key|x-aipa-key|token|access_token|password|passwd|pass|psk|secret|key|k)\s*["']?\s*[=:]\s*["']?)([^\s"'&,;}]+)/gi, '$1[hidden]')
    .replace(/(Authorization\s*:\s*)(\S+(?:\s+\S+)?)/gi, '$1[hidden]')
    // a screen's update address carries its key: /fw/<32 hex>.bin
    .replace(/\/fw\/[0-9a-f]{32}\.bin/gi, '/fw/[hidden].bin')
    // long random-looking strings (keys nobody told us about)
    .replace(/\b[A-Fa-f0-9]{32,}\b/g, '[hidden]')
    // the Windows user name in paths, e-mail addresses, MAC addresses
    .replace(/([A-Za-z]:[\\/]+Users[\\/]+)[^\\/\s"']+/gi, '$1<user>')
    .replace(/(\/(?:home|Users)\/)[^/\s"']+/g, '$1<user>')
    .replace(/[A-Za-z0-9._%+-]+@[A-Za-z0-9.-]+\.[A-Za-z]{2,}/g, '<email>')
    .replace(/\b(?:[0-9A-Fa-f]{2}[:-]){5}[0-9A-Fa-f]{2}\b/g, '<mac>');
  // public IP addresses are hidden; home-network ones keep their first and last part (enough to tell printers apart)
  s = s.replace(/\b(\d{1,3})\.(\d{1,3})\.(\d{1,3})\.(\d{1,3})\b/g, (all, a, b, _c, d) => {
    const A = +a, B = +b;
    const lan = A === 10 || A === 127 || (A === 192 && B === 168) || (A === 172 && B >= 16 && B <= 31) || (A === 169 && B === 254);
    return lan ? `${a}.${b}.x.${d}` : '<ip>';
  });
  return s;
}

class Log {
  // dir: the data folder; verbose(): is verbose logging on; secrets(): values to hide
  constructor({ dir, verbose = () => false, secrets = () => [], console: toConsole = false }) {
    this.file = path.join(dir, 'printer-screens.log');
    this.verbose = verbose; this.secrets = secrets; this.toConsole = toConsole;
    this.last = new Map();   // the same verbose line at most once every 30 s
  }
  clean(text) { return clean(text, this.secrets()); }
  write(level, parts) {
    const text = parts.map((x) => (x instanceof Error ? x.message : typeof x === 'string' ? x : JSON.stringify(x))).join(' ');
    const line = `[${new Date().toISOString()}] ${level.padEnd(5)} ${this.clean(text).replace(/[\r\n]+/g, ' ').slice(0, 2000)}\n`;
    if (this.toConsole) process.stdout.write(line);
    try {
      try { if (fs.statSync(this.file).size > MAX) fs.renameSync(this.file, this.file + '.old'); } catch { /* new log */ }
      fs.appendFileSync(this.file, line);
    } catch { /* not important */ }
  }
  info(...a) { this.write('info', a); }
  error(...a) { this.write('error', a); }
  // only with verbose logging on; a line repeating within 30 s is written once
  debug(...a) {
    if (!this.verbose()) return;
    const k = a.map(String).join(' ').replace(/\d+ ?ms\b/g, '');
    const t = this.last.get(k); if (t && Date.now() - t < 30000) return;
    this.last.set(k, Date.now()); if (this.last.size > 500) this.last.clear();
    this.write('debug', a);
  }
  // the end of the log, cleaned again (an older line may predate a key being added), with a short header
  tail(n = 400) {
    let lines = [];
    for (const f of [this.file + '.old', this.file]) { try { lines = lines.concat(fs.readFileSync(f, 'utf8').split('\n').filter(Boolean)); } catch { /* none */ } }
    const head = `Printer Screens log, ${new Date().toISOString()}, ${os.type()} ${os.release()}, verbose ${this.verbose() ? 'on' : 'off'}\n`;
    return this.clean(head + lines.slice(-n).join('\n'));
  }
}

module.exports = { Log, clean };
