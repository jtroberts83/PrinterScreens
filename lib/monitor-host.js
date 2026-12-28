'use strict';
// The Print Monitor inside Printer Screens: the monitor from AI 3D Print Advisor Studio / 3D Print Monitor (../monitor),
// fed from Printer Screens' own printer list, so a printer is added once (Screens tab) and shows up everywhere.
// Monitor settings live in config.json under "monitor": { snapshot_progress, safe_bed_c, alerts, cameras: { <id>: {...} } }.
const path = require('node:path');
const { MonitorHub } = require('../monitor/hub');
const { Notifier } = require('../monitor/notify');

const EVENTS = ['start', 'paused', 'error', 'cancelled', 'snapshot', 'complete', 'ready', 'toolhead'];
const EVENT_DEFAULTS = { start: true, paused: true, error: true, cancelled: true, snapshot: false, complete: true, ready: true, toolhead: true };
const CAM_DEFAULTS = { mode: 'u1', url: '', intervalMs: 1000, keepalive: true, main: '', extra: '' };
const addr = (p) => p.ip || p.host;   // printers added by name: the address it was last found at (lib/resolve.js)
const baseOf = (p) => `http://${addr(p)}:${Number(p.port) || 7125}`;
const webOf = (p) => `http://${addr(p)}`;

function cleanCamera(c, old) {
  if (!c || typeof c !== 'object') return old;
  const mode = ['u1', 'snapshot', 'mjpeg', 'off'].includes(c.mode) ? c.mode : 'u1';
  const url = typeof c.url === 'string' && /^https?:\/\/\S+$/i.test(c.url.trim()) ? c.url.trim().slice(0, 500) : '';
  const iv = Number.isFinite(+c.intervalMs) ? Math.min(10000, Math.max(250, +c.intervalMs)) : 1000;
  // the default camera (a key from the printer's camera list, e.g. 'webcam:usb') and one extra camera address
  const main = typeof c.main === 'string' && /^(builtin|extra|webcam:[^\n]{1,40})$/.test(c.main) ? c.main : '';
  const extra = typeof c.extra === 'string' && /^https?:\/\/\S+$/i.test(c.extra.trim()) ? c.extra.trim().slice(0, 500) : '';
  return { mode, url, intervalMs: iv, keepalive: c.keepalive !== false, found: !!c.found, main, extra };
}

class MonitorHost {
  // store: lib/store.js Store; fetchFn: Electron's net.fetch; desktop(title, body, image): a Windows notification
  constructor({ store, dataDir, fetchFn, desktop, log = () => {} }) {
    Object.assign(this, { store, fetchFn, log });
    this.notifier = new Notifier({ getCfg: () => this.settings().notifications, desktop, log });
    this.hub = new MonitorHub({ dataDir, getPrinters: () => this.printers(), getSettings: () => this.settings(), notifier: this.notifier, log, appName: 'Printer Screens' });
  }
  get m() { if (!this.store.data.monitor) this.store.data.monitor = {}; return this.store.data.monitor; }
  settings() {
    const m = this.m, a = m.alerts || {};
    return {
      enabled: true, units: this.store.data.unit === 'F' ? 'F' : 'C',
      snapshot_progress: Number(m.snapshot_progress) || 99, safe_bed_c: Number(m.safe_bed_c) || 40, preview_minutes: 5,
      notifications: {
        desktop: { enabled: !!a.enabled, events: { ...EVENT_DEFAULTS, ...(a.events || {}) } },
        ntfy: { enabled: false, events: {} }, email: { enabled: false, events: {}, milestones: [] },
      },
    };
  }
  async printers() {
    await this.findMissing();
    const cams = this.m.cameras || {};
    return this.store.data.printers.map((p) => ({ id: p.id, name: p.name, url: baseOf(p), apiKey: p.apiKey || '', enabled: true, camera: { ...CAM_DEFAULTS, ...(cams[p.id] || {}) } }));
  }
  async get(p, route, ms = 5000) {
    const r = await this.fetchFn(baseOf(p) + route, { headers: p.apiKey ? { 'X-Api-Key': p.apiKey } : {}, signal: AbortSignal.timeout(ms) });
    if (!r.ok) throw new Error(`HTTP ${r.status}`);
    return (await r.json()).result;
  }
  // A Snapmaker U1 uses its own camera; another Klipper printer the first camera Mainsail / Fluidd set up.
  // Also reads the printer's API key from it when none was typed (Moonraker gives it to computers on the home network).
  async findCamera(p) {
    if (!p.apiKey) {
      try { const k = await this.get(p, '/access/api_key', 4000); if (typeof k === 'string' && /^[A-Za-z0-9_-]{16,128}$/.test(k)) { p.apiKey = k; this.log(`${p.name}: API key read from the printer`); } } catch { /* not given */ }
    }
    const objs = await this.get(p, '/printer/objects/list').then((r) => r.objects || []);
    if (objs.includes('print_task_config')) return { mode: 'u1', url: '', found: true };
    const cams = await this.get(p, '/server/webcams/list').then((r) => (r.webcams || []).filter((w) => w.enabled !== false)).catch(() => []);
    const abs = (s) => (/^https?:\/\//i.test(s || '') ? s : s ? `${webOf(p)}${s.startsWith('/') ? '' : '/'}${s}` : '');
    if (cams[0] && cams[0].snapshot_url) return { mode: 'snapshot', url: abs(cams[0].snapshot_url), found: true };
    if (cams[0] && /mjpeg/i.test(cams[0].service || '') && cams[0].stream_url) return { mode: 'mjpeg', url: abs(cams[0].stream_url), found: true };
    return { mode: 'off', url: '', found: true };
  }
  // printers added on the Screens tab that the monitor hasn't looked at yet (an offline printer is tried again later)
  async findMissing() {
    const cams = this.m.cameras || (this.m.cameras = {});
    let changed = false;
    await Promise.all(this.store.data.printers.filter((p) => !cams[p.id]).map(async (p) => {
      try { cams[p.id] = { ...CAM_DEFAULTS, ...(await this.findCamera(p)) }; changed = true; } catch (e) { this.log(`${p.name}: camera not found yet (${e.message})`); }
    }));
    for (const id of Object.keys(cams)) if (!this.store.data.printers.some((p) => p.id === id)) { delete cams[id]; changed = true; }
    if (changed) this.store.save();
  }
  reload() { return this.hub.reload().catch((e) => this.log(`print monitor: ${e.message}`)); }
  stop() { this.hub.stop(); }

  // ------------------------------------------------------------ the Settings tab
  view() {
    const s = this.settings(), cams = this.m.cameras || {};
    return {
      printers: this.store.data.printers.map((p) => ({ id: p.id, name: p.name, host: p.host, camera: { ...CAM_DEFAULTS, ...(cams[p.id] || {}) }, hasKey: !!p.apiKey, sources: (this.hub.watches.get(p.id) || {}).sources || [] })),
      units: s.units, snapshot_progress: s.snapshot_progress, safe_bed_c: s.safe_bed_c,
      alerts: { enabled: s.notifications.desktop.enabled, events: s.notifications.desktop.events },
    };
  }
  async save(patch) {
    const p = patch && typeof patch === 'object' ? patch : {}, m = this.m;
    if (p.units === 'C' || p.units === 'F') this.store.data.unit = p.units;
    const num = (v, lo, hi) => (Number.isFinite(+v) && +v >= lo && +v <= hi ? +v : null);
    if (num(p.snapshot_progress, 50, 100) != null) m.snapshot_progress = +p.snapshot_progress;
    if (num(p.safe_bed_c, 20, 80) != null) m.safe_bed_c = +p.safe_bed_c;
    if (p.alerts && typeof p.alerts === 'object') {
      const a = m.alerts || (m.alerts = {});
      if (typeof p.alerts.enabled === 'boolean') a.enabled = p.alerts.enabled;
      if (p.alerts.events && typeof p.alerts.events === 'object') { a.events = { ...EVENT_DEFAULTS, ...(a.events || {}) }; for (const e of EVENTS) if (typeof p.alerts.events[e] === 'boolean') a.events[e] = p.alerts.events[e]; }
    }
    if (p.cameras && typeof p.cameras === 'object') {
      const cams = m.cameras || (m.cameras = {});
      for (const pr of this.store.data.printers) if (p.cameras[pr.id]) cams[pr.id] = cleanCamera({ ...p.cameras[pr.id], found: true }, cams[pr.id]);
    }
    this.store.save();
    await this.reload();
    return this.view();
  }
  async detect(id) {
    const p = this.store.data.printers.find((x) => x.id === id);
    if (!p) throw new Error('That printer is no longer in the list.');
    const c = await this.findCamera(p).catch((e) => { throw new Error(`The printer didn't answer (${e.message}).`); });
    (this.m.cameras || (this.m.cameras = {}))[id] = { ...CAM_DEFAULTS, ...((this.m.cameras || {})[id] || {}), ...c };
    this.store.save();
    await this.reload();
    return this.view();
  }
  async keepalive(id) {
    const w = this.hub.watches.get(id);
    if (!w) return { ok: false, status: 'That printer isn’t being watched.' };
    const ok = await w.camera.sendKeepalive();
    return { ok, status: w.camera.keepaliveStatus };
  }
  // a change to a print (monitor/watch.js tune): the page always asks first
  tune(id, change) {
    const w = this.hub.watches.get(id);
    if (!w) throw new Error('That printer isn’t being watched.');
    return w.tune(change || {});
  }
  testAlert() { return this.notifier.send({ event: 'test', printer: '', title: 'Test from Printer Screens', message: 'Your alerts work.', force: true }); }
}

module.exports = { MonitorHost, EVENTS };
