'use strict';
// Everything Printer Screens does that isn't the Windows app around it: the settings, the screen server, the Print
// Monitor and every request the page makes. Used by the Windows app (main.js, over Electron IPC) and by the Docker /
// headless server (server/headless.js, over HTTP), so both always offer the same things.
const fs = require('node:fs'); const path = require('node:path'); const crypto = require('node:crypto');
const { Store, lanAddresses, bestAddress } = require('./store');
const { ScreenServer, pageSeconds, VIEWS } = require('./server');
const { Moonraker } = require('./moonraker');
const { MonitorHost } = require('./monitor-host');
const { BOARDS } = require('./boards');
const { Log } = require('./log');
const resolver = require('./resolve');
const discover = require('./discover');
const { ScreenLink, LINK_URL } = require('./screen-link');

const ROOT = path.join(__dirname, '..');
const fwFile = (n) => path.join(ROOT, 'firmware', n);

// opts: { dataDir, version, fetchFn, shrink(jpeg, w, h), desktop(title, body, image), advertise(p) -> host or null,
//         onRemove(id), platform: 'windows' | 'docker', console: also print the log to stdout }
function createCore(opts) {
  const { dataDir, version } = opts;
  fs.mkdirSync(dataDir, { recursive: true });
  const store = new Store(dataDir);
  const log = new Log({ dir: dataDir, verbose: () => !!store.data.verbose, secrets: () => secretsOf(store), console: !!opts.console });
  const fwVersion = fs.readFileSync(fwFile('version.txt'), 'utf8').trim();
  const server = new ScreenServer(store.data, { log });
  server.shrink = opts.shrink || ((b) => b);
  for (const b of BOARDS) {
    const f = fwFile(`printer-screen-${b.id}.ota.bin`); if (!fs.existsSync(f)) continue;
    const ota = fs.readFileSync(f); server.firmware[b.id] = { data: ota, md5: crypto.createHash('md5').update(ota).digest('hex') };
  }
  server.onSeen = () => { if (!store.data.screenSeen) { store.data.screenSeen = true; store.save(); } };
  const monitor = new MonitorHost({ store, dataDir: path.join(dataDir, 'monitor'), fetchFn: opts.fetchFn || fetch, log: (...a) => log.info(...a), desktop: opts.desktop || (async () => { throw new Error('Desktop alerts aren’t available here.'); }) });
  require('../monitor/camera').Camera.debug = (...a) => log.debug(...a);
  const core = { store, server, monitor, log, version, fwVersion, serverError: null, firewallOk: null, platform: opts.platform || 'windows' };
  const listeners = new Set();
  core.on = (fn) => (listeners.add(fn), () => listeners.delete(fn));
  core.emit = (m) => { for (const fn of listeners) { try { fn(m); } catch { /* a closed page */ } } };
  monitor.hub.on('printer', (p) => core.emit({ type: 'printer', printer: p }));
  monitor.hub.on('notify', (item) => core.emit({ type: 'notify', item }));
  monitor.hub.on('state', () => core.emit({ type: 'state' }));

  // printers added by name: their address is looked up now and again later (a router can hand out a new one)
  const relink = async () => {
    const changed = await resolver.refresh(store.data.printers, log).catch(() => false);
    if (changed) { store.save(); server.update(store.data); await monitor.reload(); server.update(store.data); }
  };
  core.resolveTimer = setInterval(relink, 5 * 60e3); core.resolveTimer.unref?.();

  // Screens this app connects to, instead of the other way round (lib/screen-link.js)
  const links = new Map(); core.links = links;
  const syncLinks = () => {
    const want = new Map(store.data.printers.filter((p) => p.screenLink && p.screenHost).map((p) => [p.id, p]));
    for (const [id, l] of links) { const p = want.get(id); if (!p || p.screenHost !== l.host || p.key !== l.key) { l.stop(); links.delete(id); } }
    for (const [id, p] of want) if (!links.has(id)) { const l = new ScreenLink({ host: p.screenHost, id, key: p.key, serve: (s) => server.serve(s), log, ...opts.link }); links.set(id, l); l.start(); }
  };
  const accepting = () => store.data.acceptScreens !== false;

  core.start = async () => { await relink(); await monitor.reload(); server.update(store.data); syncLinks(); };
  core.listen = async (mayMove, host) => {
    core.listenHost = host;
    if (!accepting()) { core.serverError = null; return; }   // screens never connect to this computer: no port is opened
    if (server.http) return;
    try {
      const port = await server.listenSafely(store.data.port, mayMove, host);
      if (port !== store.data.port) { store.data.port = port; store.save(); }
      core.serverError = null;
    } catch (e) { server.http = null; core.serverError = e.code === 'EADDRINUSE' ? `Another program is using port ${store.data.port}, so screens can't connect.` : `Screens can't connect: ${e.message}`; log.error('screen server:', e.message); }
  };
  core.stop = () => { clearInterval(core.resolveTimer); for (const l of links.values()) l.stop(); links.clear(); server.close(); monitor.stop(); };

  const find = (id) => { const p = store.data.printers.find((x) => x.id === id); if (!p) throw new Error('That printer is no longer in the list.'); return p; };
  const linkOf = (id) => server.printers.get(find(id).id).link;
  const boards = () => BOARDS.filter((b) => fs.existsSync(fwFile(`printer-screen-${b.id}.bin`))).map(({ id, name, chip, tested, port, link }) => ({ id, name, chip, tested: !!tested, port: port || '', link: !!link }));
  // what's typed in the add-printer form, with a name looked up first (Moonraker.test only speaks to addresses)
  const reach = async (p) => {
    const r = await resolver.resolve(p.host, log);
    const t = await Moonraker.test({ host: r.ip, port: p.port, apiKey: p.apiKey });
    return { ...t, ip: r.ip, via: r.via, name: r.name };
  };

  // Every request the page can make: name -> async (...args). Errors become the message the page shows.
  core.handlers = {
    'virtual-state': (id) => ({ ...server.payload(find(id)), detail: server.detail(find(id)) }),
    'virtual-image': async (id, name) => { const l = linkOf(id); return name === 'thumb' ? l.thumbnail() : name === 'layers' ? l.layerPic.png : name === 'cam1' || name === 'cam2' ? l.camera(name === 'cam1' ? 0 : 1, server.shrink) : null; },
    'virtual-action': (id, name) => linkOf(id).action(name),
    'set-pages': (p) => { store.data.pages = pageSeconds(p); store.save(); },
    'update-screen': (id) => { server.updates.add(find(id).id); },
    state: () => ({
      version, platform: core.platform, unit: store.data.unit, port: store.data.port, serverError: core.serverError, firewallOk: accepting() ? core.firewallOk : null, acceptScreens: accepting(), pages: pageSeconds(store.data.pages), fwVersion,
      boards: boards(), addresses: opts.addresses ? opts.addresses() : lanAddresses().map((a) => a.address), startup: store.data.startup,
      printers: store.data.printers.map(({ key, apiKey, ...p }) => ({ ...p, hasKey: !!apiKey, live: server.printers.has(p.id) ? server.payload({ ...p, key }) : null, error: server.printers.has(p.id) ? log.clean(server.printers.get(p.id).link.error || '') || null : null, screenSeen: server.seen.get(p.id) || 0, screenVersion: server.versions.get(p.id) || '', screenModel: server.models.has(p.id) ? server.model(p.id).name : '', updating: server.updates.has(p.id), linked: links.has(p.id) && links.get(p.id).connected, linkError: links.has(p.id) ? links.get(p.id).error : '' })),
      actionError: server.lastActionError || null, now: Date.now(),
    }),
    'test-printer': (p) => reach(p),
    'save-printer': async (p) => {
      const old = store.data.printers.find((x) => x.id === p.id); if (old && !p.apiKey) p.apiKey = old.apiKey;
      const r = await reach(p);
      const s = store.put({ ...p, ip: r.ip !== String(p.host).trim() ? r.ip : '' });
      log.info(`printer ${old ? 'changed' : 'added'}: ${s.name} (${r.via})`);
      server.update(store.data); await monitor.reload(); server.update(store.data); core.emit({ type: 'state' });
      return { id: s.id, ip: r.ip, via: r.via };
    },
    'remove-printer': async (id) => { if (opts.onRemove) opts.onRemove(id); store.remove(id); syncLinks(); server.update(store.data); await monitor.reload(); core.emit({ type: 'state' }); },
    'set-unit': (u) => { store.data.unit = u === 'F' ? 'F' : 'C'; store.save(); core.emit({ type: 'state' }); },
    // connect to this printer's screen from here (on), at this address ('' = not known yet: the screen shows it)
    'set-screen-link': (id, on, host) => {
      const p = find(id), h = String(host || '').trim();
      if (on && h && !/^[a-z0-9]([a-z0-9.-]{0,251}[a-z0-9])?$/i.test(h)) throw new Error('Enter the screen’s address as it shows it, for example 192.168.40.20.');
      if (on) { p.screenLink = true; p.screenHost = h; } else { delete p.screenLink; delete p.screenHost; }
      store.save(); syncLinks(); core.emit({ type: 'state' });
    },
    // several printers on this printer's screen: which ones, and how ('' = only this printer, as usual)
    'set-screen-group': (id, ids, view) => {
      const p = find(id);
      if (!view) delete p.group;
      else {
        if (!VIEWS.includes(view)) throw new Error('Choose what the screen shows.');
        const list = [...new Set(Array.isArray(ids) ? ids.map(String) : [])].filter((x) => store.data.printers.some((q) => q.id === x));
        if (!list.length) throw new Error('Tick at least one printer.');
        if (list.length > 4) throw new Error('A screen can show up to 4 printers.');
        p.group = { ids: list, view };
      }
      store.save(); core.emit({ type: 'state' });
    },
    // off: no port is open for screens on this computer; only screens it connects to itself work
    'set-accept-screens': async (on) => {
      if (on) delete store.data.acceptScreens; else store.data.acceptScreens = false;
      store.save(); log.info(`connections from screens ${on ? 'allowed' : 'off: no port is open for them'}`);
      if (on) await core.listen(false, core.listenHost); else { server.stopListening(); core.serverError = null; }
      core.emit({ type: 'state' });
    },
    // the settings a screen needs; the Wi-Fi password is typed in the page and never stored here
    // link: the setup page's choice (saved by set-screen-link once the screen has its settings); left out = as saved
    'screen-setup': (id, link) => {
      const linked = find(id); if (link === undefined ? linked.screenLink : link) return { url: LINK_URL, id: linked.id, key: linked.key };
      if (!accepting()) throw new Error('This computer doesn’t accept connections from screens. Tick "This computer connects to the screen" for this one, or allow connections at the top.');
      if (core.serverError) throw new Error(core.serverError);
      if (core.firewallOk === false) throw new Error('Windows is blocking screens from reaching this app. Click "Allow screens to connect" at the top first.');
      const p = find(id);
      const ip = opts.advertise ? opts.advertise(p) : bestAddress(p.ip || p.host);
      if (!ip) throw new Error(core.platform === 'docker' ? 'This server doesn’t know its own address on your network. Set PS_ADVERTISE_HOST to it (see the Docker guide).' : 'This computer is not connected to a network.');
      return { url: `http://${ip}:${store.data.port}`, id: p.id, key: p.key };
    },
    firmware: (model) => { const b = BOARDS.find((x) => x.id === model && fs.existsSync(fwFile(`printer-screen-${x.id}.bin`))); if (!b) throw new Error('There is no firmware for that screen in this version.'); return new Uint8Array(fs.readFileSync(fwFile(`printer-screen-${b.id}.bin`))); },
    // printers on the home network (Moonraker answering on port 7125); only asks, never changes anything
    discover: async () => {
      const found = await discover.scan({ log, addresses: opts.scanAddresses ? opts.scanAddresses() : lanAddresses() });
      const have = (ip) => store.data.printers.find((p) => p.host === ip || p.ip === ip);
      return found.map((f) => ({ ...f, added: have(f.ip) ? have(f.ip).name : '' }));
    },
    // the Print Monitor's own settings (cameras, alerts, final photo)
    'mon-settings': () => monitor.view(),
    'mon-save': async (patch) => { const v = await monitor.save(patch); server.update(store.data); return v; },
    'mon-detect': async (id) => { const v = await monitor.detect(id); server.update(store.data); return v; },
    'mon-keepalive': (id) => monitor.keepalive(id),
    'mon-test-alert': () => monitor.testAlert(),
    // changes to a print (speed, flow, fans, temperatures, pause at a layer): always asked for in the page
    'mon-tune': (id, change) => monitor.tune(find(id).id, change),
    // diagnostics: verbose logging, and a cleaned-up copy of the log for a bug report
    'log-settings': () => ({ verbose: !!store.data.verbose, file: log.file }),
    'log-verbose': (on) => { store.data.verbose = !!on; store.save(); log.info(`verbose logging ${on ? 'on' : 'off'}`); return store.data.verbose; },
    'log-tail': (lines) => log.tail(Math.min(2000, Math.max(20, Number(lines) || 400))),
    'log-client': (level, text) => { const t = String(text || '').slice(0, 2000); if (level === 'error') log.error('page:', t); else log.debug('page:', t); },
  };
  return core;
}

// values that must never reach a log or a bug report
function secretsOf(store) {
  const out = [];
  for (const p of store.data.printers || []) { if (p.key) out.push(p.key); if (p.apiKey) out.push(p.apiKey); }
  const m = store.data.monitor || {};
  for (const v of [m.smtp && m.smtp.password, m.ntfy && m.ntfy.token]) if (v) out.push(String(v));
  return out;
}

module.exports = { createCore, fwFile };
