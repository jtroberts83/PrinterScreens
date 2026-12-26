'use strict';
// The splash screen runs as a second copy of this program (lib/splash/run.js), so it keeps animating while the app starts
if (process.argv.includes('--ps-splash')) { require('./lib/splash/run'); return; }
const { app, BrowserWindow, Tray, Menu, ipcMain, nativeImage, dialog, protocol, Notification, shell, net, screen } = require('electron');
const fs = require('node:fs'); const path = require('node:path');
const { Store, lanAddresses, bestAddress } = require('./lib/store');
const { ScreenServer, pageSeconds } = require('./lib/server');
const { Moonraker } = require('./lib/moonraker');
const firewall = require('./lib/firewall');
const wifi = require('./lib/wifi');
const { MonitorHost } = require('./lib/monitor-host');
const { BOARDS } = require('./lib/boards');
const Updater = require('./lib/updater');
const WinState = require('./lib/window-state');

// The window loads from app://ps/ (a secure origin of its own): the Print Monitor pages ask app://ps/api/monitor/...
protocol.registerSchemesAsPrivileged([{ scheme: 'app', privileges: { standard: true, secure: true, supportFetchAPI: true, stream: true } }]);

// A separate data folder (and with it a separate single-copy lock), for testing a copy next to the one in use
if (process.env.PS_USER_DATA) app.setPath('userData', process.env.PS_USER_DATA);

// Only one copy may run. A newer or different version takes over from the one in the tray.
const VERSION = app.getVersion(), runFile = () => path.join(app.getPath('userData'), 'running.json');
const pause = (ms) => new Promise((r) => setTimeout(r, ms));
async function becomeTheOne() {
  if (app.requestSingleInstanceLock({ version: VERSION })) return true;
  let running = null; try { running = JSON.parse(fs.readFileSync(runFile(), 'utf8')).version; } catch { /* a version before 0.2.1 */ }
  if (running === VERSION) return false;               // that copy has just shown its window
  if (running) for (let i = 0; i < 20; i++) { await pause(300); if (app.requestSingleInstanceLock({ version: VERSION })) return true; }
  await app.whenReady();
  dialog.showMessageBoxSync({ type: 'warning', title: `Printer Screens ${VERSION}`, message: 'An older copy of Printer Screens is still running.', detail: `Right-click its icon in the system tray (near the clock, maybe behind the ^ arrow) and choose Quit. Then open version ${VERSION} again.`, buttons: ['OK'] });
  return false;
}
let win, tray, store, server, monitor, serverError = null, quitting = false, choosePort = null, firewallOk = null;
const fwFile = (n) => path.join(__dirname, 'firmware', n), fwVersion = fs.readFileSync(fwFile('version.txt'), 'utf8').trim();
const hidden = process.argv.includes('--hidden');
const page = 'app://ps/ui/index.html';
let Splash = null;   // the splash screen while the app starts (not when started hidden in the tray)
const startupStep = (label, pct) => { if (Splash) Splash.status(label, pct); };

function show(hash) {
  if (win) { win.show(); win.focus(); if (hash !== undefined) win.webContents.send('monitor-focus', hash); return; }
  // where it was last time, if that place is still on a screen (else Windows centres it on the main screen)
  const saved = store.data.window || {}, place = WinState.restoreBounds(saved, screen.getAllDisplays().map((d) => d.workArea));
  win = new BrowserWindow({ show: false, ...(place || { width: 1440, height: 920 }), minWidth: 820, minHeight: 600, backgroundColor: '#0b0f14', autoHideMenuBar: true, icon: path.join(__dirname, 'ui', 'icon.png'),
    webPreferences: { preload: path.join(__dirname, 'preload.js'), contextIsolation: true, sandbox: true, nodeIntegration: false } });
  if (place && saved.maximized) win.maximize();
  rememberPlace(win);
  zoomPerTab(win);
  win.loadURL(page + (hash ? `#/${hash}` : ''));
  // shown once it has drawn itself, and not before the splash has been up for its minimum time; then the splash goes
  win.once('ready-to-show', async () => {
    if (Splash) { startupStep('Ready', 100); await Splash.ready(); }
    if (win) { win.show(); win.focus(); }
    if (Splash) { const s = Splash; Splash = null; setTimeout(() => s.close(), 120); }
  });
  win.webContents.setWindowOpenHandler(({ url }) => { if (/^https?:/i.test(url)) shell.openExternal(url); return { action: 'deny' }; });
  win.webContents.on('will-navigate', (e) => e.preventDefault());
  // Closing the window keeps the screens fed; Quit is in the tray menu
  win.on('close', (e) => { if (!quitting) { e.preventDefault(); win.hide(); } });
  win.on('closed', () => { win = null; });

  // USB: only serial ports, only for our own page, and the person picks the port in the window
  const ses = win.webContents.session;
  ses.setPermissionCheckHandler((_wc, perm) => perm === 'serial');
  ses.setPermissionRequestHandler((_wc, perm, cb) => cb(perm === 'serial'));
  ses.setDevicePermissionHandler((d) => d.deviceType === 'serial');
  const slim = (l) => l.map((p) => ({ id: p.portId, name: p.displayName || p.portName, port: p.portName, vendor: p.vendorId }));
  let ports = [];
  const push = () => win && win.webContents.send('ports', slim(ports));
  ses.on('select-serial-port', (e, list, _wc, cb) => { e.preventDefault(); if (choosePort) choosePort(''); choosePort = cb; ports = list; push(); });
  ses.on('serial-port-added', (_e, p) => { ports.push(p); push(); });
  ses.on('serial-port-removed', (_e, p) => { ports = ports.filter((x) => x.portId !== p.portId); push(); });
}
// The window's place (monitor, position, size, maximized), saved a moment after it moves and when it closes
function rememberPlace(w) {
  let timer = null;
  const save = () => {
    clearTimeout(timer); timer = null;
    if (!w || w.isDestroyed() || w.isMinimized()) return;
    const b = w.isMaximized() || w.isFullScreen() ? w.getNormalBounds() : w.getBounds();
    store.data.window = { x: b.x, y: b.y, width: b.width, height: b.height, maximized: w.isMaximized() };
    store.save();
  };
  const soon = () => { clearTimeout(timer); timer = setTimeout(save, 600); };
  for (const ev of ['move', 'resize', 'maximize', 'unmaximize']) w.on(ev, soon);
  w.on('close', save); w.on('hide', save);
  app.on('before-quit', () => { if (timer) save(); });
}
// Zoom: Ctrl + / Ctrl - / Ctrl 0 (here) and Ctrl + mouse wheel (ui/monitor/ps-zoom.js), remembered for each tab (All
// printers, each printer, Stats, ...). Only the tab's content zooms (CSS zoom in the page), not the tab bar; the window
// itself always stays at 100%.
function zoomPerTab(w) {
  const wc = w.webContents, key = () => WinState.tabKey(wc.getURL());
  const saved = () => WinState.clampZoom((store.data.zoom || {})[key()] || 1);
  let cur = 1;
  const apply = () => { if (wc.getZoomFactor() !== 1) wc.setZoomFactor(1); cur = saved(); wc.send('zoom-apply', { factor: cur, tab: key() }); };
  const set = (z) => {
    cur = WinState.clampZoom(z);
    const all = store.data.zoom || {}; if (cur === 1) delete all[key()]; else all[key()] = cur;
    store.data.zoom = all; store.save();
    wc.send('zoom', { factor: cur, tab: key() });
  };
  wc.on('did-finish-load', apply);
  wc.on('did-navigate-in-page', apply);   // switching tabs changes only the #/... part
  // a zoom the page didn't catch (e.g. a touchpad pinch): undo it on the window and zoom the content instead
  wc.on('zoom-changed', (_e, dir) => { wc.setZoomFactor(1); set(cur + (dir === 'in' ? WinState.ZOOM_STEP : -WinState.ZOOM_STEP)); });
  wc.on('before-input-event', (e, i) => {
    if (i.type !== 'keyDown' || !(i.control || i.meta) || i.alt) return;
    const k = i.key, c = i.code;
    if (k === '+' || k === '=' || c === 'NumpadAdd') { e.preventDefault(); set(cur + WinState.ZOOM_STEP); }
    else if (k === '-' || k === '_' || c === 'NumpadSubtract') { e.preventDefault(); set(cur - WinState.ZOOM_STEP); }
    else if (k === '0' || c === 'Numpad0') { e.preventDefault(); set(1); }
  });
  ipcMain.removeHandler('zoom-set');
  ipcMain.handle('zoom-set', (_e, z) => { if (!w.isDestroyed()) set(z === 'in' ? cur + WinState.ZOOM_STEP : z === 'out' ? cur - WinState.ZOOM_STEP : Number(z) || 1); return cur; });
}

// One window per printer that looks and behaves like its screen
const virtual = new Map();
function openVirtual(id) {
  const have = virtual.get(id); if (have) { have.show(); have.focus(); return; }
  const w = new BrowserWindow({ width: 800, height: 526, useContentSize: true, minWidth: 420, minHeight: 330, backgroundColor: '#000000', autoHideMenuBar: true, icon: path.join(__dirname, 'ui', 'icon.png'), webPreferences: { preload: path.join(__dirname, 'screen-preload.js'), contextIsolation: true, sandbox: true, nodeIntegration: false } });
  virtual.set(id, w); w.on('closed', () => virtual.delete(id)); w.webContents.setWindowOpenHandler(() => ({ action: 'deny' })); w.webContents.on('will-navigate', (e) => e.preventDefault());
  w.loadFile(path.join(__dirname, 'ui', 'screen.html'), { query: { id } });
}
// Camera pictures at the screen's size, filling it like the real one
function shrink(jpeg, W = 800, H = 480) {
  const img = nativeImage.createFromBuffer(jpeg); if (img.isEmpty()) return null; const { width: w, height: h } = img.getSize(), k = Math.max(W / w, H / h);
  const r = img.resize({ width: Math.ceil(w * k), height: Math.ceil(h * k), quality: 'good' }), z = r.getSize();
  return r.crop({ x: Math.floor((z.width - W) / 2), y: Math.floor((z.height - H) / 2), width: W, height: H }).toJPEG(72);
}

ipcMain.on('pick-port', (_e, id) => { if (choosePort) { choosePort(String(id || '')); choosePort = null; } });

const sendMonitor = (m) => { if (win && !win.isDestroyed()) win.webContents.send('monitor', m); };
function logLine(...a) {
  try {
    const f = path.join(app.getPath('userData'), 'monitor.log');
    try { if (fs.statSync(f).size > 2e6) fs.renameSync(f, f + '.old'); } catch { /* new log */ }
    fs.appendFileSync(f, `[${new Date().toISOString()}] ${a.map((x) => (x instanceof Error ? x.message : String(x))).join(' ')}\n`);
  } catch { /* not important */ }
}
// The tray: each printer's status, and the way back to the window
let trayTimer = null;
function trayMenu() {
  if (!tray || trayTimer) return;
  trayTimer = setTimeout(() => {
    trayTimer = null; if (!tray) return;
    const ps = monitor ? monitor.hub.state().printers : [];
    const line = (p) => {
      const pct = Math.round((p.progress || 0) * 100), t = p.time || {};
      const left = t.left != null ? ` \u00b7 ${Math.floor(t.left / 3600)}:${String(Math.round((t.left % 3600) / 60)).padStart(2, '0')} left` : '';
      return `${p.name}: ${{ printing: `printing ${pct}%${left}`, preparing: 'heating up', paused: `paused at ${pct}%`, cooling: 'done, bed cooling', ready: 'done, ready to remove', waiting: 'idle', idle: 'idle', error: 'error', cancelled: 'cancelled', offline: 'offline' }[p.stage] || p.stage}`;
    };
    tray.setToolTip(['Printer Screens', ...ps.slice(0, 5).map(line)].join('\n').slice(0, 127));
    tray.setContextMenu(Menu.buildFromTemplate([
      { label: 'Open Printer Screens', click: () => show('') },
      ...(ps.length ? [{ type: 'separator' }, ...ps.map((p) => ({ label: line(p), click: () => show(`p/${p.id}`) }))] : []),
      { type: 'separator' }, { label: 'Screens', click: () => show('screens') },
      { label: 'Help && feedback', submenu: [
        { label: 'Report a problem\u2026', click: () => shell.openExternal(issueUrl('bug_report.yml')) },
        { label: 'Request a screen\u2026', click: () => shell.openExternal(issueUrl('screen_request.yml')) },
        { label: 'Suggest a feature\u2026', click: () => shell.openExternal(issueUrl('feature_request.yml')) },
      ] },
      { label: 'Quit (screens will stop updating)', click: () => { quitting = true; app.quit(); } }]));
  }, 1000);
}

// Wraps every request from the window: errors come back as text the page can show
const handle = (name, fn) => ipcMain.handle(name, async (_e, ...a) => { try { return { ok: true, value: await fn(...a) }; } catch (e) { return { ok: false, error: e.message }; } });

function registerIpc() {
  const find = (id) => { const p = store.data.printers.find((x) => x.id === id); if (!p) throw new Error('That printer is no longer in the list.'); return p; };
  const linkOf = (id) => server.printers.get(find(id).id).link;
  handle('open-virtual', (id) => openVirtual(find(id).id));
  handle('virtual-state', (id) => ({ ...server.payload(find(id)), detail: server.detail(find(id)) }));
  handle('virtual-image', async (id, name) => { const l = linkOf(id); return name === 'thumb' ? l.thumbnail() : name === 'layers' ? l.layerPic.png : name === 'cam1' || name === 'cam2' ? l.camera(name === 'cam1' ? 0 : 1, shrink) : null; });
  handle('virtual-action', (id, name) => linkOf(id).action(name));
  handle('set-pages', (p) => { store.data.pages = pageSeconds(p); store.save(); });
  handle('update-screen', (id) => { server.updates.add(find(id).id); });
  handle('state', () => ({
    version: VERSION, unit: store.data.unit, port: store.data.port, serverError, firewallOk, pages: pageSeconds(store.data.pages), fwVersion, boards: BOARDS.filter((b) => fs.existsSync(fwFile(`printer-screen-${b.id}.bin`))).map(({ id, name, chip, tested, port }) => ({ id, name, chip, tested: !!tested, port: port || '' })), addresses: lanAddresses().map((a) => a.address), startup: store.data.startup,
    printers: store.data.printers.map(({ key, apiKey, ...p }) => ({ ...p, hasKey: !!apiKey, live: server ? server.payload({ ...p, key }) : null, error: server ? server.printers.get(p.id).link.error : null, screenSeen: server ? server.seen.get(p.id) || 0 : 0, screenVersion: server ? server.versions.get(p.id) || '' : '', screenModel: server && server.models.has(p.id) ? server.model(p.id).name : '', updating: server ? server.updates.has(p.id) : false })),
    actionError: server ? server.lastActionError || null : null, now: Date.now(),
  }));
  handle('test-printer', (p) => Moonraker.test({ host: p.host, port: p.port, apiKey: p.apiKey }));
  handle('wifi-networks', () => (process.env.PS_FAKE_WIFI ? JSON.parse(process.env.PS_FAKE_WIFI) : wifi.networks()));
  handle('move-port', () => startServer(true));
  handle('allow-firewall', async () => { await firewall.add(store.data.port); firewallOk = await firewall.check(store.data.port); });
  handle('save-printer', async (p) => { const old = store.data.printers.find((x) => x.id === p.id); if (old && !p.apiKey) p.apiKey = old.apiKey; await Moonraker.test(p); const s = store.put(p); server.update(store.data); await monitor.reload(); server.update(store.data); return { id: s.id }; });
  handle('remove-printer', async (id) => { const w = virtual.get(id); if (w) w.close(); store.remove(id); server.update(store.data); await monitor.reload(); });
  handle('set-unit', (u) => { store.data.unit = u === 'F' ? 'F' : 'C'; store.save(); sendMonitor({ type: 'state' }); });
  handle('set-startup', (on) => { store.data.startup = !!on; store.save(); applyStartup(); });
  // The settings a screen needs. The Wi-Fi password is typed in the window and never stored on this computer.
  handle('screen-setup', (id) => {
    if (serverError) throw new Error(serverError);
    if (firewallOk === false) throw new Error('Windows is blocking screens from reaching this app. Click "Allow screens to connect" at the top first.');
    const p = store.data.printers.find((x) => x.id === id); if (!p) throw new Error('That printer is no longer in the list.');
    const ip = bestAddress(p.host); if (!ip) throw new Error('This computer is not connected to a network.');
    return { url: `http://${ip}:${store.data.port}`, id: p.id, key: p.key };
  });
  // the Print Monitor's own settings (cameras, alerts, final photo); printers themselves are added on the Screens tab
  handle('mon-settings', () => monitor.view());
  handle('mon-save', async (patch) => { const v = await monitor.save(patch); server.update(store.data); return v; });
  handle('mon-detect', async (id) => { const v = await monitor.detect(id); server.update(store.data); return v; });
  handle('mon-keepalive', (id) => monitor.keepalive(id));
  handle('mon-test-alert', () => monitor.testAlert());
  // updates
  handle('update-check', () => updateCheck());
  handle('update-install', () => updateInstall());
  handle('update-skip', (version) => { store.data.updateSkip = version ? String(version).slice(0, 20) : null; store.save(); return true; });
  handle('update-settings', () => ({ version: VERSION, os: windowsName(), autoUpdate: store.data.autoUpdate !== false, lastCheck: store.data.updateLastCheck || 0,
    canInstall: !!Updater.installLayout(process.execPath), supported: app.isPackaged, info: UPD.info, installing: UPD.installing }));
  handle('update-auto', (on) => { store.data.autoUpdate = !!on; store.save(); return store.data.autoUpdate; });
  handle('firmware', (model) => { const b = BOARDS.find((x) => x.id === model && fs.existsSync(fwFile(`printer-screen-${x.id}.bin`))); if (!b) throw new Error('There is no firmware for that screen in this version.'); return new Uint8Array(fs.readFileSync(fwFile(`printer-screen-${b.id}.bin`))); });
}

// On by default, or screens would go dark after a restart. Set on every launch, because the program's
// folder changes when a new version is unzipped somewhere else.
// A test copy (PS_USER_DATA) never touches Windows' start-up list, which belongs to the copy in use.
function applyStartup() { if (app.isPackaged && process.platform !== 'linux' && !process.env.PS_USER_DATA) app.setLoginItemSettings({ openAtLogin: store.data.startup, args: ['--hidden'] }); }

async function startServer(mayMove) {
  if (server.http) return;
  try {
    const port = await server.listenSafely(store.data.port, mayMove);
    if (port !== store.data.port) { store.data.port = port; store.save(); }
    serverError = null;
  } catch (e) { server.http = null; serverError = e.code === 'EADDRINUSE' ? `Another program is using port ${store.data.port}, so screens can't connect.` : `Screens can't connect: ${e.message}`; }
  firewallOk = await firewall.check(store.data.port);
}

// "Windows 11 (10.0.26100)": for the bug report form, nothing more
function windowsName() {
  if (process.platform !== 'win32') return `${process.platform} ${require('node:os').release()}`;
  const r = require('node:os').release(), build = Number(r.split('.')[2]) || 0;
  return `Windows ${build >= 22000 ? 11 : 10} (${r})`;
}
const ISSUES = 'https://github.com/jtroberts83/PrinterScreens/issues/new?';
const issueUrl = (template) => ISSUES + new URLSearchParams({ template, version: VERSION, ...(template === 'bug_report.yml' ? { windows: windowsName() } : {}) });

// ---------- updates from GitHub releases (lib/updater.js), installed in place ----------
const UPD = { info: null, installing: false, launchChecked: false };
const toWin = (ch, data) => { if (win && !win.isDestroyed()) win.webContents.send(ch, data); };
async function updateCheck({ auto = false } = {}) {
  const info = await Updater.check({ fetch: (u, o) => net.fetch(u, o), current: VERSION });
  store.data.updateLastCheck = Date.now(); store.save();
  info.canInstall = !!Updater.installLayout(process.execPath);
  info.skipped = !!info.available && store.data.updateSkip === info.latest;
  UPD.info = info;
  if (auto && info.available && !info.skipped) toWin('update-available', info);
  return info;
}
// 20 s after start (once the app has settled), then once a day while it stays open. Not in a test copy or from source.
function scheduleUpdateChecks() {
  if (!app.isPackaged || process.env.PS_USER_DATA || process.env.PS_NO_UPDATE_CHECK) return;
  const due = async () => {
    if (store.data.autoUpdate === false || UPD.installing) return;
    if (store.data.updateLastCheck && Date.now() - store.data.updateLastCheck < 23.5 * 3600e3 && UPD.launchChecked) return;
    UPD.launchChecked = true;
    await updateCheck({ auto: true }).catch((e) => logLine('update check failed: ' + e.message));
  };
  setTimeout(due, 20e3);
  setInterval(due, 3600e3);
}
async function updateInstall() {
  if (UPD.installing) throw new Error('Already updating.');
  // ask GitHub again: an earlier check may name a release that has since been replaced by a newer one
  const info = await updateCheck();
  if (!info.available) throw new Error('You already have the newest version.');
  toWin('update-progress', { stage: 'download', pct: 0, version: info.latest });
  UPD.installing = true;
  try {
    const send = (stage, p) => toWin('update-progress', { stage, pct: Math.round(100 * p) });
    const r = await Updater.install({ fetch: (u, o) => net.fetch(u, o), info, execPath: process.execPath, pid: process.pid, onProgress: send });
    logLine(`update: installing ${info.latest} over ${VERSION}`);
    send('restart', 1);
    Updater.runHandOver(r.bat);
    setTimeout(() => { quitting = true; app.quit(); }, 400);
    return true;
  } catch (e) { UPD.installing = false; logLine('update failed: ' + e.message); throw e; }
}

app.on('second-instance', (_e, _argv, _cwd, data) => { if (data && data.version && data.version !== VERSION) { quitting = true; app.quit(); } else show(); });
app.on('before-quit', () => { quitting = true; if (server) server.close(); if (monitor) monitor.stop(); });
app.on('window-all-closed', () => {});
app.on('activate', () => show());
becomeTheOne().then(async (yes) => {
  if (!yes) { quitting = true; app.exit(0); return; }
  // the splash opens where the window will (its saved place), read before the settings are loaded
  const lastPlace = (() => { try { return JSON.parse(fs.readFileSync(path.join(app.getPath('userData'), 'config.json'), 'utf8')).window || null; } catch { return null; } })();
  if (!hidden) Splash = require('./lib/splash').start({ version: VERSION, appPath: app.getAppPath(), isPackaged: app.isPackaged, at: lastPlace });
  await app.whenReady();
  startupStep('Loading settings\u2026', 15);
  Updater.cleanUp(process.execPath);
  try { fs.mkdirSync(app.getPath('userData'), { recursive: true }); fs.writeFileSync(runFile(), JSON.stringify({ version: VERSION })); } catch { /* not important */ }
  store = new Store(app.getPath('userData'));
  startupStep('Loading the screen firmware\u2026', 30);
  server = new ScreenServer(store.data); server.shrink = shrink;
  // every screen model's update, picked by what each screen says it is
  for (const b of BOARDS) { const f = fwFile(`printer-screen-${b.id}.ota.bin`); if (!fs.existsSync(f)) continue; const ota = fs.readFileSync(f); server.firmware[b.id] = { data: ota, md5: require('node:crypto').createHash('md5').update(ota).digest('hex') }; }
  server.onSeen = () => { if (!store.data.screenSeen) { store.data.screenSeen = true; store.save(); } };
  startupStep('Starting the Print Monitor\u2026', 50);
  // the Print Monitor: watches every printer for the window, the final photos and the alerts, also from the tray
  monitor = new MonitorHost({ store, dataDir: path.join(app.getPath('userData'), 'monitor'), fetchFn: (u, o) => net.fetch(u, o), log: logLine,
    desktop: async (title, body, image) => {
      if (!Notification.isSupported()) throw new Error('Windows notifications aren\u2019t available.');
      const n = new Notification({ title, body, icon: image ? nativeImage.createFromPath(image).resize({ width: 256 }) : nativeImage.createFromPath(path.join(__dirname, 'ui', 'icon.png')) });
      n.on('click', () => show()); n.show();
    } });
  monitor.hub.on('printer', (p) => { sendMonitor({ type: 'printer', printer: p }); trayMenu(); });
  monitor.hub.on('notify', (item) => sendMonitor({ type: 'notify', item }));
  monitor.hub.on('state', () => { sendMonitor({ type: 'state' }); trayMenu(); });
  protocol.handle('app', async (req) => {
    const u = new URL(req.url);
    if (u.host !== 'ps') return new Response('Not found', { status: 404 });
    if (u.pathname.startsWith('/api/monitor/')) return monitor.hub.handle(req);
    const root = path.join(__dirname, 'ui'), file = path.normalize(path.join(__dirname, decodeURIComponent(u.pathname)));
    if (!file.startsWith(root + path.sep)) return new Response('Not found', { status: 404 });
    const MIME = { '.html': 'text/html; charset=utf-8', '.js': 'text/javascript; charset=utf-8', '.mjs': 'text/javascript; charset=utf-8', '.css': 'text/css; charset=utf-8', '.json': 'application/json', '.png': 'image/png', '.ico': 'image/x-icon', '.svg': 'image/svg+xml', '.woff2': 'font/woff2' };
    try { return new Response(await fs.promises.readFile(file), { headers: { 'content-type': MIME[path.extname(file).toLowerCase()] || 'application/octet-stream' } }); }
    catch { return new Response('Not found', { status: 404 }); }
  });
  registerIpc(); applyStartup();
  startupStep('Connecting to your printers\u2026', 70);
  monitor.reload().then(() => server.update(store.data));
  startupStep('Starting the screen server\u2026', 85);
  const starting = startServer(!store.data.screenSeen);
  tray = new Tray(nativeImage.createFromPath(path.join(__dirname, 'ui', 'icon.png')).resize({ width: 18, height: 18 }));
  tray.setToolTip('Printer Screens');
  trayMenu();
  tray.on('click', () => show());
  if (!hidden) show();
  scheduleUpdateChecks();
  await starting;
});
