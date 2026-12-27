'use strict';
// Printers added by name instead of address ("u1-garage", "u1-garage.local", "voron.lan").
// Windows, routers and Docker find names in different ways, so several are tried, first answer wins:
//   1. the system (DNS from the router, hosts file, and on Windows also LLMNR / NetBIOS / mDNS)
//   2. an mDNS question sent by the app itself (printers that announce <name>.local; Docker containers can't use
//      the system's mDNS)
//   3. the name with the router's usual suffixes: .local, .lan, .home, .localdomain
// The printer is then reached at the address found (IPv4: Moonraker and the cameras are on IPv4 on every printer
// seen so far). The name is kept, and looked up again every few minutes in case the router hands out a new address.
const dns = require('node:dns').promises;
const dgram = require('node:dgram');
const net = require('node:net');

const isIp = (h) => net.isIPv4(String(h || ''));
const SUFFIXES = ['.local', '.lan', '.home', '.localdomain'];

// one mDNS "A" question for name (must end in .local); resolves to an IPv4 address or null
function mdns(name, ms = 1500) {
  return new Promise((resolve) => {
    let sock, done = false;
    const finish = (ip) => { if (done) return; done = true; clearTimeout(t); try { sock.close(); } catch { /* closed */ } resolve(ip); };
    const t = setTimeout(() => finish(null), ms);
    try { sock = dgram.createSocket({ type: 'udp4', reuseAddr: true }); } catch { return finish(null); }
    const labels = name.replace(/\.$/, '').split('.');
    const q = Buffer.concat([
      Buffer.from([0, 0, 0, 0, 0, 1, 0, 0, 0, 0, 0, 0]),   // id 0, standard query, 1 question
      ...labels.map((l) => Buffer.concat([Buffer.from([Buffer.byteLength(l)]), Buffer.from(l)])), Buffer.from([0]),
      Buffer.from([0, 1, 0x80, 1]),                          // type A, class IN with "unicast reply please"
    ]);
    sock.on('error', () => finish(null));
    sock.on('message', (msg) => { const ip = parseA(msg, name); if (ip) finish(ip); });
    sock.bind(0, () => { try { sock.send(q, 5353, '224.0.0.251'); } catch { finish(null); } });
  });
}
// the first A record for `name` in an mDNS answer
function parseA(msg, name) {
  try {
    const qd = msg.readUInt16BE(4), an = msg.readUInt16BE(6) + msg.readUInt16BE(8) + msg.readUInt16BE(10);
    let o = 12;
    const readName = (pos) => {
      const parts = []; let jumped = false, end = pos;
      for (let guard = 0; guard < 64; guard++) {
        const len = msg[pos];
        if (len === 0) { if (!jumped) end = pos + 1; break; }
        if ((len & 0xc0) === 0xc0) { if (!jumped) end = pos + 2; pos = ((len & 0x3f) << 8) | msg[pos + 1]; jumped = true; continue; }
        parts.push(msg.toString('utf8', pos + 1, pos + 1 + len)); pos += len + 1;
      }
      return { name: parts.join('.'), end };
    };
    for (let i = 0; i < qd; i++) o = readName(o).end + 4;
    for (let i = 0; i < an; i++) {
      const r = readName(o); o = r.end;
      const type = msg.readUInt16BE(o), len = msg.readUInt16BE(o + 8); o += 10;
      if (type === 1 && len === 4 && r.name.toLowerCase() === name.toLowerCase()) return `${msg[o]}.${msg[o + 1]}.${msg[o + 2]}.${msg[o + 3]}`;
      o += len;
    }
  } catch { /* not an answer we understand */ }
  return null;
}

async function system(name) {
  try { const r = await dns.lookup(name, { family: 4 }); return r && r.address; } catch { return null; }
}

// host as typed -> { ip, via, name }; throws a message for the page when nothing answers
async function resolve(host, log) {
  const h = String(host || '').trim().replace(/^https?:\/\//i, '').replace(/[/:].*$/, '');
  if (!h) throw new Error('Enter the printer’s address or name.');
  if (isIp(h)) return { ip: h, via: h, name: '' };
  if (!/^[A-Za-z0-9._-]+$/.test(h)) throw new Error('That does not look like an IP address or a printer name.');
  const tries = [];
  const sys = await system(h); if (sys) { log && log.debug(`name ${h}: ${sys} (system)`); return { ip: sys, via: `${h} → ${sys}`, name: h }; }
  tries.push('system');
  const local = /\.local$/i.test(h) ? h : `${h}.local`;
  const m = await mdns(local); if (m) { log && log.debug(`name ${h}: ${m} (mDNS ${local})`); return { ip: m, via: `${local} → ${m}`, name: h }; }
  tries.push('mDNS');
  if (!h.includes('.')) {
    for (const sfx of SUFFIXES) {
      const ip = await system(h + sfx);
      if (ip) { log && log.debug(`name ${h}: ${ip} (${h + sfx})`); return { ip, via: `${h + sfx} → ${ip}`, name: h }; }
    }
  }
  log && log.info(`name ${h}: not found (${tries.join(', ')})`);
  throw new Error(`No printer called “${h}” was found on your network. Try its IP address instead (on the printer's screen or your router's device list), or use “Find printers on my network”. Note: every Snapmaker U1 is called “lava” unless you renamed it, so names only work for printers with their own name.`);
}

// looks every named printer up again; true when an address changed
async function refresh(printers, log) {
  let changed = false;
  for (const p of printers) {
    if (isIp(p.host)) { if (p.ip) { delete p.ip; changed = true; } continue; }
    try {
      const r = await resolve(p.host);
      if (r.ip !== p.ip) { log && log.info(`printer ${p.name}: ${p.host} is now at ${r.ip}`); p.ip = r.ip; changed = true; }
    } catch { /* keep the last address; it may just be switched off */ }
  }
  return changed;
}

module.exports = { resolve, refresh, mdns, parseA, isIp };
