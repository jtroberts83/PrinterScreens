const { contextBridge, ipcRenderer } = require('electron');
const call = (name) => (...a) => ipcRenderer.invoke(name, ...a);
contextBridge.exposeInMainWorld('app', {
  state: call('state'), testPrinter: call('test-printer'), savePrinter: call('save-printer'), removePrinter: call('remove-printer'),
  setUnit: call('set-unit'), screenSetup: call('screen-setup'), firmware: call('firmware'), setStartup: call('set-startup'), movePort: call('move-port'), openVirtual: call('open-virtual'), setPages: call('set-pages'), updateScreen: call('update-screen'), wifiNetworks: call('wifi-networks'), allowFirewall: call('allow-firewall'), setScreenLink: call('set-screen-link'), setAcceptScreens: call('set-accept-screens'), setScreenGroup: call('set-screen-group'),
  // find printers on the network; diagnostics (verbose logging, a cleaned-up log for bug reports)
  discover: call('discover'), logSettings: call('log-settings'), setVerbose: call('log-verbose'), logTail: call('log-tail'), openLog: call('log-open'), logClient: (level, text) => ipcRenderer.invoke('log-client', level, text),
  onPorts: (f) => ipcRenderer.on('ports', (_e, list) => f(list)), pickPort: (id) => ipcRenderer.send('pick-port', id),
});
// The Print Monitor tabs (ui/monitor/monitor.js, shared with AI 3D Print Advisor Studio, looks for `advisor`):
// live printer updates, and the monitor's own settings. Answers come back as { ok, value } or { ok: false, error }.
const ask = (name) => async (...a) => { const r = await ipcRenderer.invoke(name, ...a); if (!r.ok) throw new Error(r.error); return r.value; };
contextBridge.exposeInMainWorld('advisor', {
  onMonitor: (cb) => { const h = (_e, m) => cb(m); ipcRenderer.on('monitor', h); return () => ipcRenderer.removeListener('monitor', h); },
  onMonitorFocus: (cb) => { const h = (_e, id) => cb(id); ipcRenderer.on('monitor-focus', h); return () => ipcRenderer.removeListener('monitor-focus', h); },
  settings: ask('mon-settings'),
  // updates from GitHub releases, installed in place (main.js / lib/updater.js)
  updateCheck: ask('update-check'), updateInstall: ask('update-install'), updateSkip: ask('update-skip'),
  updateSettings: ask('update-settings'), setAutoUpdate: ask('update-auto'),
  onUpdateAvailable: (cb) => ipcRenderer.on('update-available', (_e, info) => cb(info)),
  onUpdateProgress: (cb) => ipcRenderer.on('update-progress', (_e, p) => cb(p)),
  // zoom per tab (main.js): 'in', 'out' or a factor; onZoom shows the badge
  zoom: (z) => ipcRenderer.invoke('zoom-set', z), onZoom: (cb) => ipcRenderer.on('zoom', (_e, z) => cb(z)),
  onZoomApply: (cb) => ipcRenderer.on('zoom-apply', (_e, z) => cb(z)), saveSettings: ask('mon-save'),
  // changes to a print: { kind: 'speed'|'flow'|'fan'|'temp'|'pause_at_layer'|'pause_next_layer', ... }
  tune: (id, change) => ask('mon-tune')(id, change), detectCamera: ask('mon-detect'), keepalive: ask('mon-keepalive'), testAlert: ask('mon-test-alert'),
  printerScreens: true,
});
