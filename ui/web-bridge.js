// The Docker / headless version's stand-in for preload.js and screen-preload.js: the same window.app, window.advisor
// and window.screen_ the Windows app gives the page, over HTTP to server/headless.js (POST /api/ipc/<name>, live
// updates from GET /api/live). In the Windows app (preload already ran) this does nothing.
(function () {
  'use strict';
  // (window.app alone could be the page's <main id="app">: the preload's is an object with state())
  if ((window.app && typeof window.app.state === 'function') || window.advisor || window.screen_) return;
  if (!/^https?:$/.test(location.protocol)) return;
  window.PS_DOCKER = true;   // the Docker / headless page (ps-settings.js hides Windows-only buttons)
  window.PSWeb = true;

  const unb64 = (s) => { const b = atob(s), u = new Uint8Array(b.length); for (let i = 0; i < b.length; i++) u[i] = b.charCodeAt(i); return u; };
  const decode = (v) => {
    if (Array.isArray(v)) return v.map(decode);
    if (v && typeof v === 'object') { if (typeof v.$b64 === 'string' && Object.keys(v).length === 1) return unb64(v.$b64); const o = {}; for (const k of Object.keys(v)) o[k] = decode(v[k]); return o; }
    return v;
  };
  // { ok, value } or { ok: false, error }, like ipcRenderer.invoke on a main.js handler
  async function invoke(name, args) {
    try {
      const r = await fetch(`/api/ipc/${encodeURIComponent(name)}`, { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify(args), cache: 'no-store', credentials: 'same-origin' });
      const j = await r.json().catch(() => null);
      if (!j) return { ok: false, error: `The server answered HTTP ${r.status}.` };
      return j.ok ? { ok: true, value: decode(j.value) } : { ok: false, error: j.error || 'Something went wrong.' };
    } catch { return { ok: false, error: 'Can’t reach the Printer Screens server.' }; }
  }
  const call = (name) => (...a) => invoke(name, a);
  const ask = (name) => async (...a) => { const r = await invoke(name, a); if (!r.ok) throw new Error(r.error); return r.value; };
  const ok = (value) => Promise.resolve({ ok: true, value });

  // the virtual screen (ui/screen.html) in a tab of its own
  if (/\/screen\.html$/.test(location.pathname)) {
    window.screen_ = { state: call('virtual-state'), image: call('virtual-image'), action: call('virtual-action') };
    return;
  }

  // live updates: one EventSource for the page, shared by every onMonitor
  const monitorFns = new Set();
  let es = null;
  const listen = () => {
    if (es) return;
    es = new EventSource('/api/live');
    es.addEventListener('monitor', (e) => { let m; try { m = JSON.parse(e.data); } catch { return; } for (const f of monitorFns) { try { f(m); } catch (x) { console.error(x); } } });
    // back after the server restarted: a fresh state, as if the page had just loaded
    let lost = false;
    es.onerror = () => { lost = true; };
    es.onopen = () => { if (lost) { lost = false; for (const f of monitorFns) { try { f({ type: 'state' }); } catch { /* ignore */ } } } };
  };

  window.app = {
    state: call('state'), testPrinter: call('test-printer'), savePrinter: call('save-printer'), removePrinter: call('remove-printer'),
    setUnit: call('set-unit'), screenSetup: call('screen-setup'), firmware: call('firmware'), setStartup: call('set-startup'), movePort: call('move-port'),
    openVirtual: (id) => { const w = window.open(`screen.html?id=${encodeURIComponent(id)}`, `ps-screen-${id}`, 'popup,width=800,height=526'); return ok(!!w); },
    setPages: call('set-pages'), updateScreen: call('update-screen'), wifiNetworks: call('wifi-networks'), allowFirewall: call('allow-firewall'), setScreenLink: call('set-screen-link'), setAcceptScreens: call('set-accept-screens'), setScreenGroup: call('set-screen-group'),
    discover: call('discover'), logSettings: call('log-settings'), setVerbose: call('log-verbose'), logTail: call('log-tail'), openLog: call('log-open'), logClient: (level, text) => invoke('log-client', [level, text]),
    // the browser shows its own serial port picker
    onPorts: () => {}, pickPort: () => {},
  };

  // zoom per tab, kept in this browser (the Windows app keeps it in config.json): the same keys as lib/window-state.js
  const ZOOM_MIN = 0.5, ZOOM_MAX = 2.5, ZOOM_STEP = 0.1, ZKEY = 'ps-zoom';
  const clampZoom = (z) => Math.round(Math.min(ZOOM_MAX, Math.max(ZOOM_MIN, Number(z) || 1)) * 100) / 100;
  const tabKey = (url) => {
    const hash = String(url || '').split('#')[1] || '';
    const parts = hash.replace(/^\/+/, '').split(/[/?]/).filter(Boolean);
    if (!parts.length) return 'all';
    if (parts[0] === 'p' && parts[1]) return `p/${parts[1].slice(0, 40)}`;
    return parts[0].slice(0, 40);
  };
  const zooms = () => { try { return JSON.parse(localStorage.getItem(ZKEY)) || {}; } catch { return {}; } };
  const saved = () => clampZoom(zooms()[tabKey(location.href)] || 1);
  const zoomFns = new Set(), applyFns = new Set();
  let cur = 1;
  const apply = () => { cur = saved(); const z = { factor: cur, tab: tabKey(location.href) }; for (const f of applyFns) f(z); };
  const setZoom = (z) => {
    cur = clampZoom(z);
    const all = zooms(), k = tabKey(location.href);
    if (cur === 1) delete all[k]; else all[k] = cur;
    try { localStorage.setItem(ZKEY, JSON.stringify(all)); } catch { /* private window */ }
    const m = { factor: cur, tab: k }; for (const f of zoomFns) f(m);
    return cur;
  };
  addEventListener('hashchange', apply);
  // Ctrl + / Ctrl - / Ctrl 0 zoom the tab's content, as in the Windows app (main.js), not the whole page
  addEventListener('keydown', (e) => {
    if (!(e.ctrlKey || e.metaKey) || e.altKey || !zoomFns.size) return;
    const k = e.key, c = e.code;
    if (k === '+' || k === '=' || c === 'NumpadAdd') { e.preventDefault(); setZoom(cur + ZOOM_STEP); }
    else if (k === '-' || k === '_' || c === 'NumpadSubtract') { e.preventDefault(); setZoom(cur - ZOOM_STEP); }
    else if (k === '0' || c === 'Numpad0') { e.preventDefault(); setZoom(1); }
  });

  window.advisor = {
    onMonitor: (cb) => { monitorFns.add(cb); listen(); return () => monitorFns.delete(cb); },
    onMonitorFocus: () => () => {},
    settings: ask('mon-settings'),
    updateCheck: ask('update-check'), updateInstall: ask('update-install'), updateSkip: ask('update-skip'),
    updateSettings: ask('update-settings'), setAutoUpdate: ask('update-auto'),
    onUpdateAvailable: () => {}, onUpdateProgress: () => {},
    zoom: (z) => Promise.resolve(setZoom(z === 'in' ? cur + ZOOM_STEP : z === 'out' ? cur - ZOOM_STEP : Number(z) || 1)),
    onZoom: (cb) => { zoomFns.add(cb); },
    onZoomApply: (cb) => { applyFns.add(cb); setTimeout(apply, 0); },
    saveSettings: ask('mon-save'),
    tune: (id, change) => ask('mon-tune')(id, change), detectCamera: ask('mon-detect'), keepalive: ask('mon-keepalive'), testAlert: ask('mon-test-alert'),
    printerScreens: true,
  };
})();
