'use strict';
// What the screens talk to. Only screens with the right key get an answer; setup is never served here.
const http = require('node:http');
const crypto = require('node:crypto');
const { Moonraker } = require('./moonraker');
const { byId, DEFAULT } = require('./boards');
const wall = require('./wall');

const STATE_TEXT = { printing: 'PRINTING', paused: 'PAUSED', complete: 'COMPLETE', error: 'ERROR', cancelled: 'CANCELLED', standby: 'READY', offline: 'PRINTER OFFLINE' };

// The fonts on the screen only have plain characters
const plain = (s) => String(s).normalize('NFKD').replace(/[^\x20-\x7e]/g, '').slice(0, 80);

// When the print finishes, in this computer's time (the screens have no clock): "Today" + "4:35 PM", "Wednesday" + "7:47 AM",
// or "Mon, Jan 4" a week or more away
function finish(left, now = Date.now()) {
  if (left == null || !Number.isFinite(left) || left < 0) return null;
  const t = new Date(now + left * 1000), d0 = (x) => new Date(x.getFullYear(), x.getMonth(), x.getDate()).getTime();
  const dd = Math.round((d0(t) - d0(new Date(now))) / 86400000);
  const day = dd <= 0 ? 'Today' : dd < 7 ? t.toLocaleDateString([], { weekday: 'long' }) : t.toLocaleDateString([], { weekday: 'short', month: 'short', day: 'numeric' });
  const time = t.toLocaleTimeString([], { hour: 'numeric', minute: '2-digit' }).replace(/[\u202f\u00a0]/g, ' ');
  return { day: plain(day), time: plain(time) };
}

// Page numbers are shared with the firmware
const PAGES = { home: 0, layers: 1, cam1: 2, cam2: 3, tools: 4, stats: 5 };
const PAGE_DEFAULTS = { home: 15, layers: 15, cam1: 10, cam2: 10, tools: 10, stats: 10 };
const secs = (v, d) => { const n = Math.round(Number(v)); return Number.isFinite(n) ? (n <= 0 ? 0 : Math.min(600, Math.max(5, n))) : d; };
function pageSeconds(pages) { const out = {}; for (const k of Object.keys(PAGES)) out[k] = secs((pages || {})[k], PAGE_DEFAULTS[k]); if (!out.home) out.home = 15; return out; }

function ends(snap) {
  const f = snap.state === 'printing' || snap.state === 'paused' ? finish(snap.left) : null;
  return f ? { ends_day: f.day, ends_time: f.time, ends: `${f.day} at ${f.time}` } : { ends_day: '--', ends_time: '', ends: '' };
}
function screenState(printer, snap, unit) {
  const v = (x, suffix) => (x == null ? '--' : `${x}${suffix}`);
  const t = (c) => (c == null ? '--' : unit === 'F' ? `${Math.round(c * 9 / 5 + 32)}\u00b0F` : `${Math.round(c)}\u00b0C`);
  const file = plain((snap.file || '').split('/').pop().replace(/\.gcode$/i, ''));
  return {
    state: snap.state, title: plain(printer.name).toUpperCase().slice(0, 24) || 'PRINTER',
    state_text: STATE_TEXT[snap.state] || plain(snap.state).toUpperCase(),
    file, pct: snap.pct || 0, left: snap.left ?? -1, elapsed: snap.elapsed ?? -1,
    layer: `Layer  ${v(snap.layer, '')}/${v(snap.layers, '')}`.replace('--/--', '--'),
    speed: `Speed  ${v(snap.speed, '%')}`, fan: `Fan  ${v(snap.fan, '%')}`,
    nozzle: `Nozzle  ${t(snap.nozzle)}`, bed: `Bed  ${t(snap.bed)}`, chamber: `Chamber  ${t(snap.chamber)}`,
    can_pause: snap.state === 'printing', can_resume: snap.state === 'paused',
    can_cancel: snap.state === 'printing' || snap.state === 'paused',
    ...ends(snap),
  };
}

// Several printers on one screen: p.group = { ids: [up to 4 printer ids], view: 'cards' | 'video' | 'both' }
const VIEWS = ['cards', 'video', 'both'];
function groupOf(p, printers) {
  const g = p && p.group; if (!g || !VIEWS.includes(g.view) || !Array.isArray(g.ids)) return null;
  const list = [...new Set(g.ids)].map((id) => printers.find((x) => x.id === id)).filter(Boolean).slice(0, 4);
  return list.length ? { view: g.view, list } : null;
}
const leftText = (s) => { if (s == null || s < 0) return ''; const m = Math.ceil(s / 60), h = Math.floor(m / 60); return h ? `${h}h ${m % 60}m left` : `${m}m left`; };

class ScreenServer {
  constructor(config, { log } = {}) { this.log = log || { debug() {}, info() {}, error() {} }; this.printers = new Map(); this.seen = new Map(); this.versions = new Map(); this.updates = new Set(); this.models = new Map(); this.shrink = (b) => b; this.firmware = {}; this.update(config); }

  update(config) {
    const old = this.printers; this.printers = new Map(); this.config = config;
    for (const p of config.printers) {
      const camMain = (((config.monitor || {}).cameras || {})[p.id] || {}).main || '';
      const sig = JSON.stringify([p.host, p.ip, p.port, p.apiKey, camMain]);
      const have = old.get(p.id);
      if (have && have.sig === sig) { this.printers.set(p.id, have); old.delete(p.id); continue; }
      const link = new Moonraker({ ...p, host: p.ip || p.host, log: this.log, name: p.name, camMain }); link.start();
      this.printers.set(p.id, { sig, link });
    }
    for (const x of old.values()) x.link.stop();
  }

  // Only pages that have something to show right now
  sequence(link) {
    const t = pageSeconds(this.config.pages), tools = link.tools();
    const have = { home: true, layers: !!link.layerPic.png, cam1: link.cams.length > 0, cam2: link.cams.length > 1, tools: tools.some((x) => x.type || x.color) || tools.length > 1, stats: !!link.totals };
    return Object.keys(PAGES).filter((k) => have[k] && t[k]).map((k) => `${PAGES[k]}:${t[k]}`).join(',');
  }

  detail(p) {
    const { link } = this.printers.get(p.id), tot = link.totals || {}, F = this.config.unit === 'F', n = (v) => (v == null ? '--' : Math.round(v).toLocaleString('en-US'));
    const h = Math.floor((tot.total_print_time || 0) / 3600), ex = link.status && link.status.exception_manager;
    return {
      jobs: n(tot.total_jobs), fil: tot.total_filament_used == null ? '--' : tot.total_filament_used >= 1e6 ? `${(tot.total_filament_used / 1e6).toFixed(2)} km` : `${n(tot.total_filament_used / 1000)} m`,
      time: link.totals ? (h >= 48 ? `${Math.floor(h / 24)}d ${h % 24}h` : `${h}h`) : '--', err: ex && ex.exceptions ? `Printer errors: ${ex.exceptions.length}` : '',
      t: link.tools().map((x) => ({ y: plain(x.type || 'Empty').slice(0, 12), s: plain([x.vendor, x.sub].filter(Boolean).join(' ')).slice(0, 40), c: x.color ? parseInt(x.color, 16) : -1, d: x.temp == null ? '--' : `${Math.round(F ? x.temp * 9 / 5 + 32 : x.temp)}\u00b0${F ? 'F' : 'C'}`, a: x.active, l: x.level || '', w: n(x.swaps), r: n(x.retries), f: n(x.failed) })),
    };
  }

  payload(p) {
    const { link } = this.printers.get(p.id);
    const out = screenState(p, link.snapshot(), this.config.unit);
    const pic = link.thumbnail();
    // Changes when the picture does, so the screen knows to fetch it again
    out.seq = this.sequence(link); out.lay = `${link.snapshot().layer ?? '--'} / ${link.snapshot().layers ?? '--'}`;
    const fw = this.fwFor(p.id); if (this.updates.has(p.id) && fw) out.fw = fw.md5;
    out.job = crypto.createHash('sha1').update(link.metaFile || '').update(pic || '').digest('hex').slice(0, 12);
    return out;
  }

  // Every printer of a screen that shows several, short enough for the screen's 3 kB answer
  overview(g) {
    return { v: g.view, p: g.list.map((q) => {
      const { link } = this.printers.get(q.id), s = link.snapshot(), busy = s.state === 'printing' || s.state === 'paused', e = ends(s);
      return { i: q.id, n: plain(q.name).toUpperCase().slice(0, 24) || 'PRINTER', s: s.state, x: STATE_TEXT[s.state] || plain(s.state).toUpperCase().slice(0, 16), c: s.pct || 0, t: busy ? leftText(s.left) : '', e: busy && e.ends ? `${e.ends_day} ${e.ends_time}` : '', k: link.cams.length ? 1 : 0 };
    }) };
  }
  // Their cameras in one picture, at most a second old
  wall(p, g, W, H) {
    const key = `${W}x${H}:${g.list.map((q) => q.id)}`, c = (this.walls ||= new Map()).get(p.id);
    if (c && c.key === key && Date.now() - c.at < 1000) return c.job;
    const job = (async () => {
      const at = wall.cells(g.list.length, W, H).map(wall.picture);
      const pics = await Promise.all(g.list.map((q, i) => this.printers.get(q.id).link.camera(0, this.shrink, at[i].w, at[i].h).catch(() => null)));
      const tiles = pics.map((b, i) => b && { ...at[i], jpeg: new Uint8Array(b) }).filter(Boolean);
      return tiles.length ? wall.joinAsync(tiles, W, H) : null;
    })();
    this.walls.set(p.id, { key, at: Date.now(), job }); return job;
  }

  // Which screen model asked (screens from before the choice don't say, and are CrowPanels), and its firmware
  model(id) { return byId(this.models.get(id)); }
  fwFor(id) { return this.firmware[this.model(id).id] || null; }

  handler() {
    return async (req, res) => {
      const send = (code, body, type = 'application/json') => {
        const b = Buffer.isBuffer(body) ? body : Buffer.from(JSON.stringify(body));
        res.writeHead(code, { 'Content-Type': type, 'Content-Length': b.length, 'Cache-Control': 'no-store' });
        res.end(b);
      };
      try {
        req.resume();
        const m = /^\/screen\/([A-Za-z0-9]{1,15})\/(state|detail|thumb\.png|layers\.png|cam1\.jpg|cam2\.jpg|wall\.jpg|fw\/([0-9a-f]{32})\.bin|action\/(pause|resume|cancel))(?:\?p=([A-Za-z0-9]{1,15}))?$/.exec(req.url);
        const p = m && this.config.printers.find((x) => x.id === m[1]);
        // The updater can't send headers, so its address carries the key
        const key = Buffer.from(String((m && m[3]) || req.headers['x-screen-key'] || '')), want = Buffer.from(p ? p.key : '');
        if (!p || key.length !== want.length || !crypto.timingSafeEqual(key, want)) { this.log.debug(`screen request refused: ${req.method} ${String(req.url).slice(0, 80)} from ${req.socket.remoteAddress}`); return send(404, { error: 'not found' }); }
        this.log.debug(`screen ${p.name}: ${req.method} ${m[2].replace(/^fw\/.*/, 'fw')} (model ${req.headers['x-screen-model'] || '?'}, version ${req.headers['x-screen-version'] || '?'}) from ${req.socket.remoteAddress}`);
        // ?p= picks one of the printers this screen shows; anything else is refused, never answered for another printer
        const g = groupOf(p, this.config.printers), q = m[5] ? g && g.list.find((x) => x.id === m[5]) : p;
        if (!q) return send(404, { error: 'not on this screen' });
        const { link } = this.printers.get(q.id);
        this.seen.set(p.id, Date.now());
        if (this.onSeen) this.onSeen();
        const ver = String(req.headers['x-screen-version'] || ''); if (m[2] === 'state' && /^[\w.-]{1,20}$/.test(ver)) this.versions.set(p.id, ver);
        const mod = String(req.headers['x-screen-model'] || DEFAULT); if (m[2] === 'state' && /^[\w.-]{1,20}$/.test(mod)) this.models.set(p.id, mod);
        if (m[2] === 'state' && req.method === 'GET') { const out = this.payload(q); delete out.fw; const fw = this.fwFor(p.id); if (this.updates.has(p.id) && fw) out.fw = fw.md5; if (g) { out.me = q.id; out.multi = this.overview(g); } return send(200, out); }
        if (m[2] === 'wall.jpg' && req.method === 'GET') { const b = this.model(p.id), pic = g && await this.wall(p, g, b.w, b.h); return pic ? send(200, pic, 'image/jpeg') : send(404, { error: 'no picture' }); }
        if (m[2] === 'detail' && req.method === 'GET') return send(200, this.detail(q));
        if (m[2] === 'layers.png' && req.method === 'GET') { const pic = link.layerPic.png; return pic ? send(200, pic, 'image/png') : send(404, { error: 'no picture' }); }
        if (/^cam/.test(m[2]) && req.method === 'GET') { const b = this.model(p.id), pic = await link.camera(Number(m[2][3]) - 1, this.shrink, b.w, b.h); return pic ? send(200, pic, 'image/jpeg') : send(404, { error: 'no picture' }); }
        if (m[3] && req.method === 'GET') { const fw = this.fwFor(p.id); if (!this.updates.has(p.id) || !fw) return send(404, { error: 'no update' }); this.updates.delete(p.id); return send(200, fw.data, 'application/octet-stream'); }
        if (m[2] === 'thumb.png' && req.method === 'GET') {
          const pic = link.thumbnail();
          return pic ? send(200, pic, 'image/png') : send(404, { error: 'no picture' });
        }
        if (m[4] && req.method === 'POST') {
          // Answer at once: pausing can take the printer longer than the screen should wait
          const st = link.snapshot().state;
          const ok = { pause: st === 'printing', resume: st === 'paused', cancel: st === 'printing' || st === 'paused' }[m[4]];
          if (!ok) return send(409, { error: 'not possible right now' });
          if (g && !m[5]) return send(409, { error: 'which printer?' });   // a screen with several must say which one
          this.log.info(`screen ${p.name}: ${m[4]} pressed on the screen${q === p ? '' : ` for ${q.name}`}`);
          link.action(m[4]).catch((e) => { this.lastActionError = `${q.name}: ${e.message}`; this.log.error(`screen ${p.name}: ${m[4]} failed: ${e.message}`); });
          return send(200, { ok: true });
        }
        send(405, { error: 'method' });
      } catch (e) { this.log.error('screen server:', e.message); if (!res.headersSent) send(500, { error: 'internal' }); }
    };
  }

  // A request arriving on a connection this app opened itself (lib/screen-link.js); nothing listens for it
  serve(socket) {
    if (!this.inner) {
      // Kept open for the next request, whatever the request says: opening one each time isn't reliable through some routers
      const answer = this.handler(); this.inner = http.createServer((req, res) => { res.shouldKeepAlive = true; return answer(req, res); });
      this.inner.keepAliveTimeout = 0; this.inner.requestTimeout = 0; this.inner.headersTimeout = 0;
    }
    this.inner.emit('connection', socket); socket.resume();
  }
  stopListening() { if (this.http) { this.http.close(); this.http.closeAllConnections(); this.http = null; } }

  listen(port, host = '0.0.0.0') {
    return new Promise((resolve, reject) => {
      this.http = http.createServer(this.handler());
      this.http.once('error', reject);
      this.http.listen(port, host, () => resolve(this.http.address().port));
    });
  }
  // Screens remember the port, so it only moves if no screen has ever connected (or the person asks).
  async listenSafely(port, mayMove, host) {
    try { return await this.listen(port, host); } catch (e) { if (e.code !== 'EADDRINUSE' || !mayMove) throw e; }
    for (let i = 0; i < 40; i++) {
      const p = 47865 + i; if (p === port) continue;
      try { return await this.listen(p, host); } catch (e) { if (e.code !== 'EADDRINUSE' && e.code !== 'EACCES') throw e; }
    }
    throw new Error('No free port was found.');
  }
  close() { for (const x of this.printers.values()) x.link.stop(); this.stopListening(); if (this.inner) this.inner.closeAllConnections(); }
}

module.exports = { groupOf, VIEWS, finish, ScreenServer, screenState, pageSeconds };
