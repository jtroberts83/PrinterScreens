// Printer Screens' Stats tab (#/stats): lifetime totals of every printer and all of them together (Moonraker's job
// totals), print hours per day over the last 30 days, success rate, and the print history (Moonraker's job history,
// served by the monitor: /api/monitor/history).
(function () {
  'use strict';
  const hrs = (s) => { s = s || 0; const h = s / 3600; return h >= 100 ? `${Math.round(h).toLocaleString()} h` : `${Math.floor(h)} h ${String(Math.round((s % 3600) / 60)).padStart(2, '0')} m`; };
  const dur = (s) => { s = Math.round(s || 0); const h = Math.floor(s / 3600), m = Math.round((s % 3600) / 60); return h ? `${h} h ${String(m).padStart(2, '0')} m` : `${m} m`; };
  const fil = (mm) => (!mm ? '0 m' : mm >= 1e6 ? `${(mm / 1e6).toFixed(2)} km` : `${(mm / 1000).toFixed(mm >= 1e5 ? 0 : 1)} m`);
  const day = (t) => { const d = new Date(t * 1000); return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`; };
  const when = (t) => new Date(t * 1000).toLocaleString([], { weekday: 'short', month: 'short', day: 'numeric', hour: 'numeric', minute: '2-digit' });
  const RESULT = { completed: ['Finished', 'good'], cancelled: ['Cancelled', 'warn'], error: ['Failed', 'bad'], klippy_shutdown: ['Failed', 'bad'], klippy_disconnect: ['Failed', 'bad'], server_exit: ['Stopped', 'warn'], interrupted: ['Interrupted', 'warn'], in_progress: ['Printing', 'live'] };
  const COLORS = ['#3b82f6', '#f59e0b', '#22c55e', '#ec4899', '#8b5cf6', '#06b6d4', '#ef4444', '#84cc16'];

  window.PMStats = function mount(el, { api, store, esc, icon, pname }) {
    let hist = null, filter = '', err = '';
    el.innerHTML = `<div class="st"><h1 class="h2">${icon('chart')} Stats</h1><div data-body></div></div>`;
    const body = el.querySelector('[data-body]');
    const ids = () => store.order.filter((id) => store.printers[id]);
    const color = (id) => COLORS[Math.max(0, store.order.indexOf(id)) % COLORS.length];

    function rate(jobs) {
      const done = jobs.filter((j) => j.status === 'completed').length, ended = jobs.filter((j) => j.status && j.status !== 'in_progress').length;
      return ended ? Math.round((100 * done) / ended) : null;
    }
    function chart(jobs) {
      const n = 30, today = new Date(), days = [];
      for (let i = n - 1; i >= 0; i--) { const d = new Date(today.getFullYear(), today.getMonth(), today.getDate() - i); days.push({ k: day(d.getTime() / 1000), d, by: {} }); }
      const map = new Map(days.map((x) => [x.k, x]));
      for (const j of jobs) { const x = map.get(day(j.start)); if (x) x.by[j.printer] = (x.by[j.printer] || 0) + (j.print || 0); }
      const max = Math.max(3600, ...days.map((x) => Object.values(x.by).reduce((a, b) => a + b, 0)));
      const W = 24, G = 6, H = 140;
      const bars = days.map((x, i) => {
        let y = H; const tot = Object.values(x.by).reduce((a, b) => a + b, 0);
        const segs = Object.entries(x.by).map(([pid, s]) => { const h = (H - 4) * (s / max); y -= h; return `<rect x="${i * (W + G)}" y="${y.toFixed(1)}" width="${W}" height="${h.toFixed(1)}" rx="3" fill="${color(pid)}"></rect>`; }).join('');
        const lbl = x.d.getDate() === 1 || i === 0 || i === n - 1 || i % 7 === 0 ? `<text x="${i * (W + G) + W / 2}" y="${H + 16}" text-anchor="middle">${x.d.toLocaleDateString([], { month: 'short', day: 'numeric' })}</text>` : '';
        return `<g><title>${esc(x.d.toLocaleDateString([], { weekday: 'long', month: 'long', day: 'numeric' }))}: ${tot ? hrs(tot) : 'no printing'}</title><rect x="${i * (W + G)}" y="0" width="${W}" height="${H}" fill="transparent"></rect>${segs}</g>${lbl}`;
      }).join('');
      return `<svg class="st-chart" viewBox="0 -4 ${n * (W + G)} ${H + 24}" role="img" aria-label="Print hours per day, last 30 days">${bars}</svg>
        <div class="st-legend">${ids().map((id) => `<span><i style="background:${color(id)}"></i>${esc(pname(id))}</span>`).join('')}</div>`;
    }
    function draw() {
      const ps = ids().map((id) => store.printers[id]);
      const T = (p, k) => (p.totals && p.totals[k]) || 0;
      const all = { time: ps.reduce((a, p) => a + T(p, 'total_print_time'), 0), jobs: ps.reduce((a, p) => a + T(p, 'total_jobs'), 0), fil: ps.reduce((a, p) => a + T(p, 'total_filament_used'), 0), longest: Math.max(0, ...ps.map((p) => T(p, 'longest_print'))) };
      const jobs = hist ? hist.jobs : [];
      const month = jobs.filter((j) => j.start > Date.now() / 1000 - 30 * 86400);
      const card = (big, small, ic, col) => `<div class="card st-tile"><span style="color:${col}">${icon(ic, 26)}</span><div><div class="lv">${big}</div><div class="ll">${small}</div></div></div>`;
      const r = rate(jobs);
      let html = `<div class="st-tiles">
        ${card(hrs(all.time), 'printed on all printers', 'history', '#f59e0b')}
        ${card(Math.round(all.jobs).toLocaleString(), 'prints', 'printer', '#3b82f6')}
        ${card(fil(all.fil), 'of filament', 'ruler', '#22c55e')}
        ${card(all.jobs ? dur(all.time / all.jobs) : '—', 'average print', 'hourglass', '#8b5cf6')}
        ${card(all.longest ? dur(all.longest) : '—', 'longest print', 'flag', '#ec4899')}
        ${card(r == null ? '—' : r + '%', `prints finished${hist ? ` (last ${jobs.length})` : ''}`, 'check', '#06b6d4')}
      </div>`;
      html += `<section class="card st-sec"><h3>Each printer</h3><div class="st-table-wrap"><table class="st-table"><thead><tr><th>Printer</th><th>Printed</th><th>Prints</th><th>Filament</th><th>Average print</th><th>Longest print</th><th>Finished</th><th>Last 30 days</th></tr></thead><tbody>
        ${ps.map((p) => { const pj = jobs.filter((j) => j.printer === p.id), pr = rate(pj), pm = month.filter((j) => j.printer === p.id);
          return `<tr><td><i class="st-dot" style="background:${color(p.id)}"></i><a href="#/p/${esc(p.id)}">${esc(p.name)}</a></td><td>${hrs(T(p, 'total_print_time'))}</td><td>${Math.round(T(p, 'total_jobs')).toLocaleString()}</td><td>${fil(T(p, 'total_filament_used'))}</td>
            <td>${T(p, 'total_jobs') ? dur(T(p, 'total_print_time') / T(p, 'total_jobs')) : '—'}</td><td>${T(p, 'longest_print') ? dur(T(p, 'longest_print')) : '—'}</td><td>${pr == null ? '—' : pr + '%'}</td><td>${pm.length} prints · ${hrs(pm.reduce((a, j) => a + j.print, 0))}</td></tr>`; }).join('')}
      </tbody></table></div><p class="muted small" style="margin:8px 0 0">Totals are each printer's own lifetime count. "Finished" is the share of recent prints that ended without being cancelled or failing.</p></section>`;
      html += `<section class="card st-sec"><h3>Print hours per day, last 30 days</h3>${hist ? chart(month) : '<div class="empty">Loading…</div>'}</section>`;
      const shown = jobs.filter((j) => !filter || j.printer === filter);
      html += `<section class="card st-sec"><h3>Print history</h3>
        <div class="tabs">${[['', 'All printers'], ...ids().map((id) => [id, pname(id)])].map(([id, n]) => `<button class="btn ${id === filter ? 'on' : ''}" data-f="${esc(id)}">${esc(n)}</button>`).join('')}</div>
        ${err ? `<div class="empty bad">${esc(err)}</div>` : !hist ? '<div class="empty">Loading…</div>' : !shown.length ? '<div class="empty">No prints in the printers’ history yet.</div>'
          : `<div class="st-table-wrap"><table class="st-table st-hist"><thead><tr><th>Started</th><th>Printer</th><th>File</th><th>Result</th><th>Print time</th><th>Filament</th></tr></thead><tbody>
          ${shown.slice(0, 300).map((j) => { const rs = RESULT[j.status] || [j.status || '—', '']; return `<tr><td>${esc(when(j.start))}</td><td><i class="st-dot" style="background:${color(j.printer)}"></i>${esc(j.name)}</td><td class="st-file" title="${esc(j.file)}">${esc(j.file.replace(/_/g, ' '))}</td><td><span class="st-res ${rs[1]}">${esc(rs[0])}</span></td><td>${dur(j.print)}</td><td>${fil(j.filament)}</td></tr>`; }).join('')}
          </tbody></table></div>`}
        ${hist && hist.errors.length ? `<p class="muted small">Not included: ${hist.errors.map((e) => `${esc(e.name)} (${esc(e.error)})`).join(', ')}.</p>` : ''}</section>`;
      body.innerHTML = html;
    }
    body.addEventListener('click', (e) => { const f = e.target.closest('[data-f]'); if (f) { filter = f.dataset.f; draw(); } });
    async function load() { try { hist = await api('/history?limit=300'); err = ''; } catch (e) { err = `Couldn’t read the print history: ${e.message}`; } draw(); }
    draw(); load();
    const timer = setInterval(() => { if (!document.hidden) load(); }, 120000);
    return { update() {}, keep: true, unmount() { clearInterval(timer); } };
  };
})();
