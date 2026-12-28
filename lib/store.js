'use strict';
const fs = require('node:fs'); const path = require('node:path'); const crypto = require('node:crypto'); const os = require('node:os');
const DEFAULTS = { port: 47865, screenSeen: false, startup: true, unit: 'C', printers: [], autoUpdate: true };

class Store {
  constructor(dir) { this.file = path.join(dir, 'config.json'); this.data = { ...DEFAULTS }; try { this.data = { ...DEFAULTS, ...JSON.parse(fs.readFileSync(this.file, 'utf8')) }; } catch { /* first run */ } }
  save() {
    fs.mkdirSync(path.dirname(this.file), { recursive: true });
    const tmp = this.file + '.tmp'; fs.writeFileSync(tmp, JSON.stringify(this.data, null, 2), { mode: 0o600 }); fs.renameSync(tmp, this.file);
  }
  put(p) {
    const have = this.data.printers.find((x) => x.id === p.id);
    const clean = { name: String(p.name || 'Printer').slice(0, 24), host: String(p.host || '').trim(), port: Number(p.port) || 7125, apiKey: String(p.apiKey || '').trim() || (have ? have.apiKey : ''), ip: /^\d+\.\d+\.\d+\.\d+$/.test(String(p.ip || '')) ? String(p.ip) : '' };
    if (!clean.ip) delete clean.ip;
    if (have) { delete have.ip; Object.assign(have, clean); this.save(); return have; }
    const n = { id: crypto.randomBytes(4).toString('hex'), key: crypto.randomBytes(16).toString('hex'), ...clean };
    this.data.printers.push(n); this.save(); return n;
  }
  remove(id) { this.data.printers = this.data.printers.filter((x) => x.id !== id); this.save(); }
}

// This computer's addresses on the home network, most likely one first
function lanAddresses() {
  const out = [];
  for (const [name, list] of Object.entries(os.networkInterfaces())) for (const a of list || []) {
    if (a.family !== 'IPv4' || a.internal || a.address.startsWith('169.254.')) continue;
    const virtual = /vethernet|virtual|vmware|vbox|docker|wsl|tailscale|zerotier|vpn|utun|tun|tap|bridge/i.test(name);
    out.push({ address: a.address, name, netmask: a.netmask, rank: (virtual ? 10 : 0) + (a.address.startsWith('192.168.') ? 0 : a.address.startsWith('10.') ? 1 : 2) });
  }
  return out.sort((a, b) => a.rank - b.rank);
}
// Prefer the address on the same network as the printer
function bestAddress(printerHost) {
  const all = lanAddresses(); const n = (ip) => ip.split('.').reduce((v, o) => (v << 8 | Number(o)) >>> 0, 0);
  if (/^\d+\.\d+\.\d+\.\d+$/.test(printerHost || '')) { const hit = all.find((a) => (n(a.address) & n(a.netmask)) === (n(printerHost) & n(a.netmask))); if (hit) return hit.address; }
  return all.length ? all[0].address : null;
}
module.exports = { Store, lanAddresses, bestAddress };
