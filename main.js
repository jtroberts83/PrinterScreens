'use strict';
const { app, BrowserWindow, Tray, Menu, ipcMain, nativeImage, dialog } = require('electron');
const fs = require('node:fs'); const path = require('node:path');
const { Store, lanAddresses, bestAddress } = require('./lib/store');
const { ScreenServer, pageSeconds } = require('./lib/server');
const { Moonraker } = require('./lib/moonraker');
const firewall = require('./lib/firewall');
const wifi = require('./lib/wifi');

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
let win, tray, store, server, serverError = null, quitting = false, choosePort = null, firewallOk = null;
const fwFile = (n) => path.join(__dirname, 'firmware', n), fwVersion = fs.readFileSync(fwFile('version.txt'), 'utf8').trim();
const hidden = process.argv.includes('--hidden');
const page = path.join(__dirname, 'ui', 'index.html');

function show() {
  if (win) { win.show(); win.focus(); return; }
  win = new BrowserWindow({ width: 1080, height: 800, minWidth: 820, minHeight: 600, backgroundColor: '#0b0f14', autoHideMenuBar: true, icon: path.join(__dirname, 'ui', 'icon.png'),
    webPreferences: { preload: path.join(__dirname, 'preload.js'), contextIsolation: true, sandbox: true, nodeIntegration: false } });
  win.loadFile(page);
  win.webContents.setWindowOpenHandler(() => ({ action: 'deny' }));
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
// One window per printer that looks and behaves like its screen
const virtual = new Map();
function openVirtual(id) {
  const have = virtual.get(id); if (have) { have.show(); have.focus(); return; }
  const w = new BrowserWindow({ width: 800, height: 526, useContentSize: true, minWidth: 420, minHeight: 330, backgroundColor: '#000000', autoHideMenuBar: true, icon: path.join(__dirname, 'ui', 'icon.png'), webPreferences: { preload: path.join(__dirname, 'screen-preload.js'), contextIsolation: true, sandbox: true, nodeIntegration: false } });
  virtual.set(id, w); w.on('closed', () => virtual.delete(id)); w.webContents.setWindowOpenHandler(() => ({ action: 'deny' })); w.webContents.on('will-navigate', (e) => e.preventDefault());
  w.loadFile(path.join(__dirname, 'ui', 'screen.html'), { query: { id } });
}
// Camera pictures at the screen's size, filling it like the real one
function shrink(jpeg) {
  const img = nativeImage.createFromBuffer(jpeg); if (img.isEmpty()) return null; const { width: w, height: h } = img.getSize(), k = Math.max(800 / w, 480 / h);
  const r = img.resize({ width: Math.ceil(w * k), height: Math.ceil(h * k), quality: 'good' }), z = r.getSize();
  return r.crop({ x: Math.floor((z.width - 800) / 2), y: Math.floor((z.height - 480) / 2), width: 800, height: 480 }).toJPEG(72);
}

ipcMain.on('pick-port', (_e, id) => { if (choosePort) { choosePort(String(id || '')); choosePort = null; } });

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
    version: VERSION, unit: store.data.unit, port: store.data.port, serverError, firewallOk, pages: pageSeconds(store.data.pages), fwVersion, addresses: lanAddresses().map((a) => a.address), startup: store.data.startup,
    printers: store.data.printers.map(({ key, apiKey, ...p }) => ({ ...p, hasKey: !!apiKey, live: server ? server.payload({ ...p, key }) : null, error: server ? server.printers.get(p.id).link.error : null, screenSeen: server ? server.seen.get(p.id) || 0 : 0, screenVersion: server ? server.versions.get(p.id) || '' : '', updating: server ? server.updates.has(p.id) : false })),
    actionError: server ? server.lastActionError || null : null, now: Date.now(),
  }));
  handle('test-printer', (p) => Moonraker.test({ host: p.host, port: p.port, apiKey: p.apiKey }));
  handle('wifi-networks', () => (process.env.PS_FAKE_WIFI ? JSON.parse(process.env.PS_FAKE_WIFI) : wifi.networks()));
  handle('move-port', () => startServer(true));
  handle('allow-firewall', async () => { await firewall.add(store.data.port); firewallOk = await firewall.check(store.data.port); });
  handle('save-printer', async (p) => { const old = store.data.printers.find((x) => x.id === p.id); if (old && !p.apiKey) p.apiKey = old.apiKey; await Moonraker.test(p); const s = store.put(p); server.update(store.data); return { id: s.id }; });
  handle('remove-printer', (id) => { const w = virtual.get(id); if (w) w.close(); store.remove(id); server.update(store.data); });
  handle('set-unit', (u) => { store.data.unit = u === 'F' ? 'F' : 'C'; store.save(); });
  handle('set-startup', (on) => { store.data.startup = !!on; store.save(); applyStartup(); });
  // The settings a screen needs. The Wi-Fi password is typed in the window and never stored on this computer.
  handle('screen-setup', (id) => {
    if (serverError) throw new Error(serverError);
    if (firewallOk === false) throw new Error('Windows is blocking screens from reaching this app. Click "Allow screens to connect" at the top first.');
    const p = store.data.printers.find((x) => x.id === id); if (!p) throw new Error('That printer is no longer in the list.');
    const ip = bestAddress(p.host); if (!ip) throw new Error('This computer is not connected to a network.');
    return { url: `http://${ip}:${store.data.port}`, id: p.id, key: p.key };
  });
  handle('firmware', () => new Uint8Array(fs.readFileSync(path.join(__dirname, 'firmware', 'printer-screen-crowpanel5.bin'))));
}

// On by default, or screens would go dark after a restart. Set on every launch, because the program's
// folder changes when a new version is unzipped somewhere else.
function applyStartup() { if (app.isPackaged && process.platform !== 'linux') app.setLoginItemSettings({ openAtLogin: store.data.startup, args: ['--hidden'] }); }

async function startServer(mayMove) {
  if (server.http) return;
  try {
    const port = await server.listenSafely(store.data.port, mayMove);
    if (port !== store.data.port) { store.data.port = port; store.save(); }
    serverError = null;
  } catch (e) { server.http = null; serverError = e.code === 'EADDRINUSE' ? `Another program is using port ${store.data.port}, so screens can't connect.` : `Screens can't connect: ${e.message}`; }
  firewallOk = await firewall.check(store.data.port);
}

app.on('second-instance', (_e, _argv, _cwd, data) => { if (data && data.version && data.version !== VERSION) { quitting = true; app.quit(); } else show(); });
app.on('before-quit', () => { quitting = true; if (server) server.close(); });
app.on('window-all-closed', () => {});
app.on('activate', show);
becomeTheOne().then(async (yes) => {
  if (!yes) { quitting = true; app.exit(0); return; }
  await app.whenReady();
  try { fs.mkdirSync(app.getPath('userData'), { recursive: true }); fs.writeFileSync(runFile(), JSON.stringify({ version: VERSION })); } catch { /* not important */ }
  store = new Store(app.getPath('userData'));
  server = new ScreenServer(store.data); server.shrink = shrink;
  const ota = fs.readFileSync(fwFile('printer-screen-crowpanel5.ota.bin')); server.firmware = { data: ota, md5: require('node:crypto').createHash('md5').update(ota).digest('hex') };
  server.onSeen = () => { if (!store.data.screenSeen) { store.data.screenSeen = true; store.save(); } };
  registerIpc(); applyStartup();
  const starting = startServer(!store.data.screenSeen);
  tray = new Tray(nativeImage.createFromPath(path.join(__dirname, 'ui', 'icon.png')).resize({ width: 18, height: 18 }));
  tray.setToolTip('Printer Screens');
  tray.setContextMenu(Menu.buildFromTemplate([{ label: 'Open Printer Screens', click: show }, { type: 'separator' }, { label: 'Quit (screens will stop updating)', click: () => { quitting = true; app.quit(); } }]));
  tray.on('click', show);
  if (!hidden) show();
  await starting;
});
