'use strict';
// "Find printers on my network": asks every address on this computer's home network(s) whether Moonraker answers on
// port 7125 (GET /printer/info, read-only). A /24 network takes about two seconds.
const net = require('node:net');

const toN = (ip) => ip.split('.').reduce((v, o) => ((v << 8) | Number(o)) >>> 0, 0);
const toIp = (n) => [24, 16, 8, 0].map((s) => (n >>> s) & 255).join('.');

// the addresses to ask: each home network this computer is on, at most 1024 addresses each (bigger ones: our /24)
function targets(addresses) {
  const out = new Set();
  for (const a of addresses || []) {
    if (!net.isIPv4(a.address) || a.rank >= 10) continue;   // skip VPNs and virtual adapters
    const ip = toN(a.address), maskBits = String(a.netmask || '255.255.255.0').split('.').reduce((n, o) => n + (Number(o).toString(2).match(/1/g) || []).length, 0);
    const bits = maskBits < 22 ? 24 : maskBits;
    const mask = bits === 0 ? 0 : (0xffffffff << (32 - bits)) >>> 0, base = (ip & mask) >>> 0, size = 2 ** (32 - bits);
    for (let i = 1; i < size - 1; i++) { const n = (base + i) >>> 0; if (n !== ip) out.add(toIp(n)); }
  }
  return [...out];
}

async function probe(ip, ms) {
  try {
    const r = await fetch(`http://${ip}:7125/printer/info`, { signal: AbortSignal.timeout(ms) });
    if (!r.ok && r.status !== 401 && r.status !== 403) return null;
    const j = r.ok ? await r.json().catch(() => null) : null, i = (j && j.result) || {};
    if (r.ok && !j) return null;
    const v = String(i.software_version || '');
    return { ip, hostname: String(i.hostname || '').slice(0, 63), version: v.slice(0, 40), needsKey: !r.ok, state: String(i.state || ''),
      kind: /paxx|snapmaker/i.test(v) || i.hostname === 'lava' ? 'Snapmaker U1' : 'Klipper printer' };
  } catch { return null; }
}

async function scan({ addresses, log, ms = 1200, concurrency = 96 } = {}) {
  const list = targets(addresses), found = [];
  let next = 0;
  const t0 = Date.now();
  await Promise.all(Array.from({ length: Math.min(concurrency, list.length) }, async () => {
    while (next < list.length) { const ip = list[next++]; const r = await probe(ip, ms); if (r) found.push(r); }
  }));
  found.sort((a, b) => toN(a.ip) - toN(b.ip));
  if (log) log.info(`find printers: asked ${list.length} addresses in ${Date.now() - t0} ms, found ${found.length}`);
  return found;
}

module.exports = { scan, targets, probe };
