// The "Adjust" card on a printer's page: speed and flow, fans, heater targets and pause at a layer, while printing or
// any time. Changes go to the app (advisor.tune → monitor/tune.js), which turns them into one G-code command each.
// Built once per printer and then only its live numbers are updated, so a value being typed is never overwritten.
(function () {
  'use strict';
  const esc = (s) => String(s == null ? '' : s).replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
  const human = (s) => { const t = String(s).replace(/_/g, ' ').trim(); return t.charAt(0).toUpperCase() + t.slice(1); };
  const OPEN_KEY = 'ps.tune.open';

  function fanName(f, u1) {
    if (f === 'fan') return u1 ? 'Toolhead 1 part fan' : 'Part cooling fan';
    const n = f.replace(/^fan_generic /, ''), m = /^e(\d)_fan$/.exec(n);
    return m ? `Toolhead ${+m[1] + 1} part fan` : human(n);
  }
  function heaterName(h, u1) {
    if (h === 'heater_bed') return 'Bed';
    const m = /^extruder(\d*)$/.exec(h);
    if (m) return u1 ? `Toolhead ${(+m[1] || 0) + 1}` : m[1] ? `Extruder ${m[1]}` : 'Extruder';
    return human(h.replace(/^heater_generic /, ''));
  }
  window.PSTune = { fanName, heaterName };

  // deps: { api (advisor), toast, confirmBox, dialog, units(), store }
  window.PSTune.mount = function mount(box, pid, deps) {
    let sig = '', p = null;
    const toC = (v) => (deps.units() === 'F' ? (v - 32) * 5 / 9 : v), fromC = (c) => (deps.units() === 'F' ? c * 9 / 5 + 32 : c);
    const U = () => `°${deps.units()}`;
    const open = () => { try { return localStorage.getItem(OPEN_KEY) !== '0'; } catch { return true; } };

    async function send(change, label) {
      try { const r = await deps.api.tune(pid, change); deps.toast(`${label}: sent`, `${p ? p.name + ' · ' : ''}${r && r.script ? r.script : ''}`, 'good'); return true; }
      catch (e) { deps.toast(`${label}: not changed`, e.message, 'error'); return false; }
    }
    const printing = () => p && ['printing', 'paused', 'preparing'].includes(p.stage);

    function build(t) {
      const u1 = p.kind === 'u1';
      box.innerHTML = `<details class="card tune" ${open() ? 'open' : ''}><summary><b>Adjust</b><span class="muted small">speed, fans, temperatures${t.pause.at_layer ? ', pause at a layer' : ''}</span></summary>
        <div class="tune-body">
          <div class="tune-row">
            ${slider('speed', 'Speed', 10, 300, 100, '%', 'Print speed. 100% is what the slicer planned.')}
            ${slider('flow', 'Flow', 50, 150, 100, '%', 'Extrusion multiplier. Leave at 100% unless you know you need it.')}
          </div>
          ${t.fans.length ? `<h4>Fans</h4><div class="tune-row">${t.fans.map((f) => slider('fan', fanName(f, u1), 0, 100, 0, '%', 'The print file can change this fan again at its next fan command.', f)).join('')}</div>` : ''}
          ${t.heaters.length ? `<h4>Temperatures</h4><div class="tune-heat">${t.heaters.map((h) => `<div class="th" data-heater="${esc(h.name)}">
              <span class="th-n">${esc(heaterName(h.name, u1))}</span><span class="th-a" data-actual>—</span>
              <label class="th-t"><span class="sr">Target</span><input type="number" min="0" max="${Math.round(fromC(h.max))}" step="1" data-target inputmode="numeric"><span>${U()}</span></label>
              <button type="button" class="btn" data-set>Set</button><button type="button" class="btn ghost" data-off title="Turn this heater off">Off</button></div>`).join('')}</div>` : ''}
          ${t.pause.at_layer || t.pause.next_layer ? `<h4>Pause at a layer</h4><div class="tune-pause" data-pause>
              ${t.pause.at_layer ? `<label>Pause when layer <input type="number" min="1" step="1" data-player style="width:90px"> starts</label><button type="button" class="btn" data-pset>Set</button>` : ''}
              ${t.pause.next_layer ? '<button type="button" class="btn" data-pnext>Pause at the next layer</button>' : ''}
              <span class="small" data-pstate></span></div>` : ''}
          <p class="muted small" style="margin:6px 0 0">Changes go straight to the printer. Speed, flow and fans can be changed again by the print file; temperatures stay until the print file or you change them.</p>
        </div></details>`;
      box.querySelector('details').addEventListener('toggle', (e) => { try { localStorage.setItem(OPEN_KEY, e.target.open ? '1' : '0'); } catch { /* private window */ } });
    }
    function slider(kind, label, lo, hi, def, unit, tip, fan = '') {
      return `<div class="ts" data-kind="${kind}" ${fan ? `data-fan="${esc(fan)}"` : ''} title="${esc(tip)}"><div class="ts-top"><span>${esc(label)}</span>
        <span class="ts-val"><input type="number" min="${lo}" max="${hi}" step="1" data-num>${unit}</span>
        <button type="button" class="ts-reset" data-reset="${def}" title="Back to ${def}${unit}">↺</button></div>
        <input type="range" min="${lo}" max="${hi}" step="1" data-range></div>`;
    }

    // a slider or its number box was changed by the user: send it (once they let go)
    box.addEventListener('input', (e) => {
      const ts = e.target.closest('.ts'); if (!ts) return;
      ts.dataset.dirty = Date.now();
      if (e.target.matches('[data-range]')) ts.querySelector('[data-num]').value = e.target.value;
    });
    box.addEventListener('change', async (e) => {
      const ts = e.target.closest('.ts'); if (!ts || !e.isTrusted) return;
      const v = Math.round(Number(e.target.value)); if (!Number.isFinite(v)) return;
      ts.querySelector('[data-range]').value = v; ts.querySelector('[data-num]').value = v;
      await apply(ts, v);
    });
    async function apply(ts, v) {
      const kind = ts.dataset.kind, label = ts.querySelector('.ts-top span').textContent;
      ts.dataset.dirty = Date.now();
      await send(kind === 'fan' ? { kind, fan: ts.dataset.fan, pct: v } : { kind, pct: v }, `${label} ${v}%`);
      ts.dataset.dirty = Date.now() - 2500;   // the printer's answer shows within a moment
    }
    box.addEventListener('click', async (e) => {
      if (!e.isTrusted) return;
      const reset = e.target.closest('[data-reset]');
      if (reset) { const ts = reset.closest('.ts'), v = Number(reset.dataset.reset); ts.querySelector('[data-range]').value = v; ts.querySelector('[data-num]').value = v; return apply(ts, v); }
      const row = e.target.closest('[data-heater]');
      if (row && (e.target.closest('[data-set]') || e.target.closest('[data-off]'))) {
        const input = row.querySelector('[data-target]');
        const off = !!e.target.closest('[data-off]'), shown = off ? 0 : Number(input.value);
        if (!off && !(shown >= 0)) { input.focus(); return; }
        await setHeater(row.dataset.heater, off ? 0 : Math.round(toC(shown)), row.querySelector('.th-n').textContent);
        row.dataset.dirty = '';
        return;
      }
      if (e.target.closest('[data-pset]')) {
        const n = Math.round(Number(box.querySelector('[data-player]').value));
        if (!(n > 0)) { box.querySelector('[data-player]').focus(); return; }
        if (!(await deps.confirmBox(`Pause ${p.name} at layer ${n}?`, `The printer pauses when it reaches layer <b>${n}</b>, for example to change filament or insert a magnet or nut. Resume it afterwards with Resume.`, 'Pause at that layer'))) return;
        await send({ kind: 'pause_at_layer', layer: n }, `Pause at layer ${n}`);
        return;
      }
      if (e.target.closest('[data-pclear]')) { await send({ kind: 'pause_at_layer', layer: 0 }, 'Pause at layer cancelled'); return; }
      if (e.target.closest('[data-pnext]')) {
        if (!(await deps.confirmBox(`Pause ${p.name} at the next layer?`, 'The printer pauses when it starts the next layer. Resume it afterwards with Resume.', 'Pause at the next layer'))) return;
        await send({ kind: 'pause_next_layer', on: true }, 'Pause at the next layer');
        return;
      }
      if (e.target.closest('[data-pnextoff]')) { await send({ kind: 'pause_next_layer', on: false }, 'Pause at the next layer cancelled'); }
    });
    box.addEventListener('input', (e) => { const row = e.target.closest('[data-heater]'); if (row) row.dataset.dirty = '1'; });
    box.addEventListener('keydown', (e) => {
      if (e.key !== 'Enter') return;
      const row = e.target.closest('[data-heater]'); if (row) { e.preventDefault(); row.querySelector('[data-set]').click(); }
      if (e.target.matches('[data-player]')) { e.preventDefault(); box.querySelector('[data-pset]').click(); }
    });

    // also used by the toolhead cards' ✎ button
    async function setHeater(heater, targetC, label) {
      const now = p && p.status && p.status[heater], cur = now && typeof now.target === 'number' ? now.target : 0;
      const inUse = printing() && cur > 0 && (heater === 'heater_bed' || (p.status.toolhead && p.status.toolhead.extruder === heater));
      if (inUse && (targetC === 0 || targetC < cur - 15)) {
        const ok = await deps.confirmBox(`Lower ${label} during the print?`, targetC === 0 ? `Turning off <b>${esc(label)}</b> while it's printing will most likely ruin the print.` : `Dropping <b>${esc(label)}</b> from ${Math.round(fromC(cur))}${U()} to ${Math.round(fromC(targetC))}${U()} while it's printing can cause poor layer adhesion or a clog.`, targetC === 0 ? 'Turn it off' : 'Set it', true);
        if (!ok) return false;
      }
      return send({ kind: 'temp', heater, target: targetC }, `${label} → ${targetC ? Math.round(fromC(targetC)) + U() : 'off'}`);
    }
    window.PSTune.setHeater = (id, heater, targetC, label) => (id === pid ? setHeater(heater, targetC, label) : null);

    return {
      update(np) {
        p = np;
        const t = p && p.connected ? p.tune : null;
        box.hidden = !t;
        if (!t) { sig = ''; return; }
        const s = JSON.stringify([t.fans, t.heaters, t.pause.at_layer, t.pause.next_layer, deps.units(), p.kind]);
        if (s !== sig) { sig = s; build(t); }
        const st = p.status || {}, g = st.gcode_move || {}, fresh = (el) => !el.dataset.dirty || Date.now() - Number(el.dataset.dirty) > 4000;
        for (const ts of box.querySelectorAll('.ts')) {
          if (!fresh(ts) || ts.contains(document.activeElement)) continue;
          const k = ts.dataset.kind;
          const v = k === 'speed' ? g.speed_factor : k === 'flow' ? g.extrude_factor : (st[ts.dataset.fan] || {}).speed;
          if (typeof v !== 'number') continue;
          const n = Math.round(v * 100); ts.querySelector('[data-range]').value = n; ts.querySelector('[data-num]').value = n;
        }
        for (const row of box.querySelectorAll('[data-heater]')) {
          const h = st[row.dataset.heater] || {};
          row.querySelector('[data-actual]').textContent = typeof h.temperature === 'number' ? `${Math.round(fromC(h.temperature))}${U()}${h.target ? ` → ${Math.round(fromC(h.target))}${U()}` : ''}` : '—';
          const input = row.querySelector('[data-target]');
          if (!row.dataset.dirty && document.activeElement !== input) input.value = typeof h.target === 'number' ? Math.round(fromC(h.target)) : '';
        }
        const ps = box.querySelector('[data-pstate]');
        if (ps) {
          const info = (st.print_stats && st.print_stats.info) || {}, cur = info.current_layer, tot = info.total_layer;
          const pl = box.querySelector('[data-player]');
          if (pl) { pl.min = (Number(cur) || 0) + 1; if (tot) pl.max = tot; pl.placeholder = cur ? String(Math.min(tot || 1e9, cur + 1)) : ''; }
          const html = [t.pause.layer ? `<span class="good">Will pause at layer ${t.pause.layer}</span> <button type="button" class="linkbtn" data-pclear>cancel</button>` : '',
            t.pause.next ? `<span class="good">Will pause at the next layer</span> <button type="button" class="linkbtn" data-pnextoff>cancel</button>` : '',
            !printing() ? '<span class="muted">Available during a print.</span>' : cur ? `<span class="muted">Now on layer ${cur}${tot ? ` of ${tot}` : ''}.</span>` : ''].filter(Boolean).join(' · ');
          if (ps.__h !== html) { ps.innerHTML = html; ps.__h = html; }
          for (const b of box.querySelectorAll('[data-pset],[data-pnext]')) b.disabled = !printing();
        }
      },
      unmount() { if (window.PSTune.setHeater && box.isConnected === false) window.PSTune.setHeater = null; },
    };
  };
})();
