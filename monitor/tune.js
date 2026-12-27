// Changes to a running (or idle) printer from the Print Monitor: speed, flow, fans, heater targets, pause at a layer.
// Each change is checked here and turned into one line of G-code for Moonraker's printer.gcode.script. Nothing else
// can be sent: the page only names a kind and a value, never G-code.
//   speed            { pct: 10..300 }                      M220 S<pct>
//   flow             { pct: 50..150 }                      M221 S<pct>
//   fan              { fan: 'fan' | 'fan_generic <n>', pct: 0..100 }
//                    part fan: M106 S<0..255>; others: SET_FAN_SPEED FAN=<n> SPEED=<0..1>
//   temp             { heater: 'extruder[N]' | 'heater_bed' | 'heater_generic <n>', target: 0..max_temp }
//                    SET_HEATER_TEMPERATURE HEATER=<n> TARGET=<t>
//   pause_at_layer   { layer: N } (0 = no longer)          SET_PAUSE_AT_LAYER ENABLE=1 LAYER=<N> / ENABLE=0
//   pause_next_layer { on: true|false }                    SET_PAUSE_NEXT_LAYER ENABLE=1|0
// (pause_at_layer / pause_next_layer need the Mainsail/Fluidd macros, which the Snapmaker U1 has.)

const DEFAULT_MAX = { extruder: 300, heater_bed: 120, heater_generic: 80 };
const NAME = /^[A-Za-z0-9_]{1,40}$/;
const int = (v) => (Number.isFinite(+v) ? Math.round(+v) : NaN);

// ctx: { objects: [...printer objects], status, limits: { <heater>: max_temp }, state: 'printing'|... }
function tuneScript(change, ctx) {
  const c = change || {}, objs = new Set(ctx.objects || []), st = ctx.status || {};
  const range = (v, lo, hi, what) => { const n = int(v); if (!(n >= lo && n <= hi)) throw new Error(`${what} must be from ${lo} to ${hi}.`); return n; };
  switch (c.kind) {
    case 'speed': return `M220 S${range(c.pct, 10, 300, 'Speed')}`;
    case 'flow': return `M221 S${range(c.pct, 50, 150, 'Flow')}`;
    case 'fan': {
      const f = String(c.fan || ''), pct = range(c.pct, 0, 100, 'Fan speed');
      if (!objs.has(f)) throw new Error('This printer has no such fan.');
      if (f === 'fan') return `M106 S${Math.round(pct * 2.55)}`;
      const m = /^fan_generic (.+)$/.exec(f);
      if (!m || !NAME.test(m[1])) throw new Error('That fan can’t be set from here.');
      return `SET_FAN_SPEED FAN=${m[1]} SPEED=${(pct / 100).toFixed(2)}`;
    }
    case 'temp': {
      const h = String(c.heater || '');
      const kind = /^extruder\d*$/.test(h) ? 'extruder' : h === 'heater_bed' ? 'heater_bed' : /^heater_generic [A-Za-z0-9_]+$/.test(h) ? 'heater_generic' : null;
      if (!kind || !objs.has(h)) throw new Error('This printer has no such heater.');
      const max = Number((ctx.limits || {})[h]) || DEFAULT_MAX[kind];
      const t = range(c.target, 0, Math.floor(max), 'The temperature');
      const name = kind === 'heater_generic' ? h.slice('heater_generic '.length) : h;
      return `SET_HEATER_TEMPERATURE HEATER=${name} TARGET=${t}`;
    }
    case 'pause_at_layer': {
      if (!objs.has('gcode_macro SET_PAUSE_AT_LAYER')) throw new Error('This printer doesn’t offer “pause at layer”.');
      const n = int(c.layer);
      if (n === 0) return 'SET_PAUSE_AT_LAYER ENABLE=0';
      if (!['printing', 'paused'].includes(ctx.state)) throw new Error('A pause at a layer can only be set during a print.');
      const info = (st.print_stats && st.print_stats.info) || {}, cur = int(info.current_layer) || 0, tot = int(info.total_layer) || 100000;
      if (!(n > cur && n <= tot)) throw new Error(`Choose a layer from ${cur + 1} to ${tot}.`);
      return `SET_PAUSE_AT_LAYER ENABLE=1 LAYER=${n}`;
    }
    case 'pause_next_layer': {
      if (!objs.has('gcode_macro SET_PAUSE_NEXT_LAYER')) throw new Error('This printer doesn’t offer “pause at the next layer”.');
      if (c.on && !['printing', 'paused'].includes(ctx.state)) throw new Error('This can only be set during a print.');
      return `SET_PAUSE_NEXT_LAYER ENABLE=${c.on ? 1 : 0}`;
    }
    default: throw new Error('Unknown change.');
  }
}

// What the page needs to offer the controls: which fans and heaters, their limits, and any pause already set.
function tuneInfo(ctx) {
  const objs = ctx.objects || [], st = ctx.status || {}, lim = ctx.limits || {};
  const fans = objs.filter((o) => o === 'fan' || /^fan_generic [A-Za-z0-9_]+$/.test(o));
  const heaters = objs.filter((o) => /^extruder\d*$/.test(o) || o === 'heater_bed' || /^heater_generic [A-Za-z0-9_]+$/.test(o))
    .map((h) => ({ name: h, max: Math.floor(Number(lim[h]) || DEFAULT_MAX[/^extruder/.test(h) ? 'extruder' : h === 'heater_bed' ? 'heater_bed' : 'heater_generic']) }));
  const vars = st['gcode_macro SET_PRINT_STATS_INFO'] || {};
  const pal = vars.pause_at_layer || {}, pnl = vars.pause_next_layer || {};
  return {
    fans, heaters,
    pause: { at_layer: objs.includes('gcode_macro SET_PAUSE_AT_LAYER'), next_layer: objs.includes('gcode_macro SET_PAUSE_NEXT_LAYER'),
      layer: pal.enable ? int(pal.layer) || 0 : 0, next: !!pnl.enable },
  };
}

module.exports = { tuneScript, tuneInfo };
