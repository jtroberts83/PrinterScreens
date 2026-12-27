'use strict';
// Reads one printer through Moonraker (Snapmaker U1, Voron, Creality K1, any Klipper printer with Moonraker).
// Other printer types (Bambu over MQTT, for example) can be added as another class with the same
// start() / stop() / snapshot() / thumbnail() / action() methods.

const { LayerPicture } = require('./layers');

const POLL_MS = 2000;
const STALE_MS = 15000;

function baseUrl(host, port) {
  const m = String(host || '').trim().replace(/^https?:\/\//i, '').replace(/\/.*$/, '');
  const [h, p] = m.split(':');
  if (!/^[A-Za-z0-9._-]+$/.test(h || '')) throw new Error('That does not look like an IP address or host name.');
  const n = Number(p || port || 7125);
  if (!Number.isInteger(n) || n < 1 || n > 65535) throw new Error('The port must be a number from 1 to 65535.');
  return `http://${h}:${n}`;
}

const encPath = (p) => p.split('/').map(encodeURIComponent).join('/');

class Moonraker {
  constructor({ host, port, apiKey, log, name, camMain }) {
    this.camMain = camMain || '';
    this.log = log || { debug() {} }; this.name = name || host;
    this.base = baseUrl(host, port);
    this.headers = apiKey ? { 'X-Api-Key': apiKey } : {};
    this.status = null; this.meta = null; this.metaFile = null; this.metaTriedAt = 0;
    this.lastOk = 0; this.error = null; this.objects = null; this.thumb = null; this.timer = null;
    this.cams = []; this.totals = null; this.slowAt = 0; this.layerPic = new LayerPicture(); this.wantLayers = true; this.camCache = {};
  }

  async request(path, { method = 'GET', timeout = 5000, raw = false } = {}) {
    let res; const t0 = Date.now();
    try {
      res = await fetch(this.base + path, { method, headers: this.headers, signal: AbortSignal.timeout(timeout) });
    } catch (e) {
      this.log.debug(`printer ${this.name}: ${method} ${path.split('?')[0]} failed: ${e.name === 'TimeoutError' ? 'timed out' : (e.cause && e.cause.code) || e.message}`);
      throw new Error(e.name === 'TimeoutError' ? 'The printer did not answer in time.' : 'Could not reach the printer at that address.');
    }
    if (!res.ok || Date.now() - t0 > 2000) this.log.debug(`printer ${this.name}: ${method} ${path.split('?')[0]} -> ${res.status} in ${Date.now() - t0} ms`);
    if (res.status === 401 || res.status === 403) throw new Error('The printer refused access. It may need a Moonraker API key.');
    if (!res.ok) throw new Error(`The printer answered with error ${res.status}.`);
    if (raw) return Buffer.from(await res.arrayBuffer());
    try { return (await res.json()).result; } catch { throw new Error('Something answered at that address, but it is not Moonraker.'); }
  }

  // Which readings does this printer have? Chamber sensors have different names on every machine.
  async discover() {
    const r = await this.request('/printer/objects/list');
    if (!r || !Array.isArray(r.objects)) throw new Error('Something answered at that address, but it is not Moonraker.');
    const all = r.objects;
    const want = ['print_stats', 'virtual_sdcard', 'display_status', 'toolhead', 'gcode_move', 'fan', 'heater_bed', 'print_task_config', 'exception_manager']
      .filter((o) => all.includes(o));
    this.extruders = all.filter((o) => /^extruder\d*$/.test(o)).sort();
    this.chamber = all.find((o) => /^(heater_generic|temperature_sensor|temperature_fan) .*(chamber|cavity|enclosure)/i.test(o)) || null;
    this.objects = [...want, ...this.extruders, ...(this.chamber ? [this.chamber] : [])];
  }

  async poll() {
    if (!this.objects) await this.discover();
    const r = await this.request('/printer/objects/query?' + this.objects.map(encodeURIComponent).join('&'));
    if (!r || !r.status || !r.status.print_stats) throw new Error('The printer is on, but Klipper is not ready.');
    this.status = r.status; this.lastOk = Date.now(); this.error = null;
    await this.loadMeta(r.status.print_stats.filename || '');
    await this.slow();
    this.drawLayers();
  }

  // Slicer time, layer counts and thumbnail of the current file
  async loadMeta(file) {
    if (file === this.metaFile && (this.meta || !file || Date.now() - this.metaTriedAt < 30000)) return;
    if (file !== this.metaFile) { this.meta = null; this.thumb = null; }
    this.metaFile = file; this.metaTriedAt = Date.now();
    if (!file) return;
    try {
      const meta = await this.request('/server/files/metadata?filename=' + encodeURIComponent(file));
      const pics = (meta.thumbnails || []).filter((t) => t.relative_path && /\.png$/i.test(t.relative_path));
      // The smallest picture that still fills the 300 px box, else the biggest there is
      pics.sort((a, b) => a.width - b.width);
      const pic = pics.find((t) => t.width >= 300) || pics[pics.length - 1];
      if (pic) {
        const dir = file.includes('/') ? file.slice(0, file.lastIndexOf('/') + 1) : '';
        const png = await this.request('/server/files/gcodes/' + encPath(dir + pic.relative_path), { raw: true }).catch(() => null);
        if (png && png.subarray(1, 4).toString() === 'PNG' && png.length < 2e6) this.thumb = png;
      }
      this.meta = meta;
    } catch { /* no metadata: the screen still works, with less detail */ }
  }

  // Cameras and lifetime totals change rarely
  async slow() {
    if (Date.now() - this.slowAt < 60000) return; this.slowAt = Date.now();
    const cams = await this.request('/server/webcams/list').catch(() => null);
    if (cams && cams.webcams) {
      // the camera chosen as the default in Settings (e.g. a USB camera) is Camera 1 on the screens too
      const list = cams.webcams.filter((c) => c.enabled !== false && c.snapshot_url), want = this.camMain.startsWith('webcam:') ? this.camMain.slice(7) : null;
      const at = want ? list.findIndex((c) => String(c.name) === want) : -1; if (at > 0) list.unshift(...list.splice(at, 1));
      cams.webcams = list;
    }
    if (cams && cams.webcams) this.cams = cams.webcams.slice(0, 2).map((c) => new URL(c.snapshot_url, this.base.replace(/:\d+$/, '') + '/').href);
    const t = await this.request('/server/history/totals').catch(() => null); if (t && t.job_totals) this.totals = t.job_totals;
  }

  // Filament colors by the tool numbers in the G-code. The U1 can map those to other toolheads.
  gcodeColors() {
    const c = this.status.print_task_config || {}, rgba = c.filament_color_rgba || [], map = c.extruder_map_table || [];
    return rgba.map((_v, i) => { const t = map[i]; return rgba[Number.isInteger(t) && t < rgba.length ? t : i]; });
  }
  drawLayers() {
    const s = this.status, ps = s.print_stats, on = this.wantLayers && ps.filename && ['printing', 'paused', 'complete'].includes(ps.state);
    if (!on) return this.layerPic.stop();
    this.layerPic.update({ key: ps.filename + '|' + ((this.meta && this.meta.modified) || ''), url: this.base + '/server/files/gcodes/' + encPath(ps.filename), headers: this.headers, position: (s.virtual_sdcard && s.virtual_sdcard.file_position) || 0, done: ps.state === 'complete', colors: this.gcodeColors() });
  }

  // A camera picture at most one second old; several screens can share it. Only this printer's own cameras.
  async camera(i, shrink, w = 800, h = 480) {
    const url = this.cams[i]; if (!url) return null; const k = `${i}:${w}x${h}`, c = this.camCache[k];
    if (c && Date.now() - c.at < 1000) return c.job;
    // a failed picture (a camera waking up often answers 500 once) shows the last good one for up to 30 s
    const last = (this.camLast ||= {});
    const job = (async () => {
      const res = await fetch(url, { signal: AbortSignal.timeout(3500) }); if (!res.ok) throw new Error(`HTTP ${res.status}`);
      const b = Buffer.from(await res.arrayBuffer()); const pic = b[0] === 0xff && b[1] === 0xd8 && b.length < 2e7 ? await shrink(b, w, h) : null;
      if (pic) last[k] = { at: Date.now(), pic };
      return pic;
    })().catch((e) => { this.log.debug(`printer ${this.name}: camera ${i + 1} for a screen: ${e.message}`); const l = last[k]; return l && Date.now() - l.at < 30000 ? l.pic : null; });
    this.camCache[k] = { at: Date.now(), job }; return job;
  }

  tools() {
    const s = this.status; if (!s) return [];
    const c = s.print_task_config || {}, active = s.toolhead && s.toolhead.extruder;
    return (this.extruders || []).slice(0, 4).map((name, i) => {
      const e = s[name] || {}, empty = c.filament_exist && c.filament_exist[i] === false, clean = (v) => (v && !/^none$/i.test(v) && !empty ? String(v) : '');
      const rate = e.switch_count ? (100 * (e.retry_count || 0)) / e.switch_count : 0, n = e.switch_count, r = e.retry_count, x = e.error_count;
      const level = n == null ? null : n >= 100 && r >= 10 && rate >= 3 ? 'ALERT' : (n >= 100 && r >= 5 && rate >= 1) || x >= 3 ? 'WATCH' : 'OK';
      return { n: i + 1, type: clean((c.filament_type || [])[i]), sub: clean((c.filament_sub_type || [])[i]), vendor: clean((c.filament_vendor || [])[i]), color: clean((c.filament_color_rgba || [])[i]).slice(0, 6), temp: typeof e.temperature === 'number' ? e.temperature : null, active: name === active && e.target > 150, level, swaps: n, retries: r, failed: x };
    });
  }

  start() {
    this.stopped = false;
    const loop = async () => {
      try { await this.poll(); } catch (e) { this.error = e.message; this.objects = null; }
      if (!this.stopped) this.timer = setTimeout(loop, POLL_MS);
    };
    loop();
  }
  stop() { this.stopped = true; this.layerPic.stop(); clearTimeout(this.timer); }

  thumbnail() { return this.thumb; }

  snapshot() {
    const online = !!this.status && Date.now() - this.lastOk < STALE_MS;
    if (!online) return { online: false, state: 'offline', error: this.error };
    const s = this.status, ps = s.print_stats, meta = this.meta || {};
    const state = ps.state || 'standby';
    const active = state === 'printing' || state === 'paused';
    const progress = Math.max(0, Math.min(1, (s.virtual_sdcard && s.virtual_sdcard.progress) ?? (s.display_status && s.display_status.progress) ?? 0));
    const elapsed = Number(ps.print_duration) || 0;

    const info = ps.info || {};
    const layers = info.total_layer || meta.layer_count || null;
    let layer = info.current_layer ?? null;
    if (layer == null && active && meta.layer_height && s.gcode_move && s.gcode_move.gcode_position) {
      layer = Math.max(0, Math.ceil((s.gcode_move.gcode_position[2] - (meta.first_layer_height || meta.layer_height)) / meta.layer_height + 1));
      if (layers) layer = Math.min(layer, layers);
    }

    // Time left: the slicer's estimate early on, fading to the printer's own between 40% and 60%
    let left = null;
    if (active) {
      const slicer = meta.estimated_time ? Math.max(0, meta.estimated_time - elapsed) : null;
      const own = progress > 0.01 && elapsed > 60 ? elapsed / progress - elapsed : null;
      const done = layers && layer != null ? layer / layers : progress;
      const w = Math.max(0, Math.min(1, (done - 0.4) / 0.2));
      left = slicer == null ? own : own == null ? slicer : slicer * (1 - w) + own * w;
    }
    const tool = s.toolhead && s[s.toolhead.extruder] ? s.toolhead.extruder : (this.extruders || [])[0];
    const temp = (o) => (o && typeof o.temperature === 'number' ? o.temperature : null);
    return {
      online: true, state, file: ps.filename || '',
      pct: state === 'complete' ? 100 : Math.floor(progress * 100 + 1e-6),
      left: left == null ? null : Math.round(left),
      elapsed: active || state === 'complete' ? Math.round(elapsed) : null,
      layer, layers,
      nozzle: temp(s[tool]), bed: temp(s.heater_bed), chamber: temp(this.chamber && s[this.chamber]),
      speed: s.gcode_move ? Math.round((s.gcode_move.speed_factor ?? 1) * 100) : null,
      fan: s.fan && typeof s.fan.speed === 'number' ? Math.round(s.fan.speed * 100) : null,
      message: ps.message || '',
    };
  }

  async action(name) {
    const st = this.snapshot().state;
    const allowed = { pause: ['printing'], resume: ['paused'], cancel: ['printing', 'paused'] }[name];
    if (!allowed) throw new Error('Unknown action.');
    if (!allowed.includes(st)) throw new Error(`Can't ${name} while the printer is ${st}.`);
    await this.request(`/printer/print/${name}`, { method: 'POST', timeout: 30000 });
  }

  static async test(cfg) {
    const m = new Moonraker(cfg);
    await m.discover();
    await m.poll();
    const s = m.snapshot();
    return { state: s.state, tools: m.extruders.length, chamber: !!m.chamber };
  }
}

module.exports = { Moonraker, baseUrl };
