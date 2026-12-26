'use strict';
// The same pages as the real screen, at the same positions, from the same data.
const S = document.getElementById('s'), id = new URLSearchParams(location.search).get('id'), T = {}, NAMES = ['Home', 'Layers', 'Camera 1', 'Camera 2', 'Toolheads', 'Stats'];
function add(parent, tag, x, y, o = {}) { const e = document.createElement(tag); Object.assign(e.style, { left: x + 'px', top: y + 'px', width: o.w ? o.w + 'px' : '', height: o.h ? o.h + 'px' : '', fontSize: o.f ? o.f + 'px' : '', lineHeight: o.f ? '1.12' : '', color: o.c || '', textAlign: o.a || '', overflow: o.w && !o.h ? 'hidden' : '' }, o.s || {}); if (o.k) e.className = o.k; if (o.t) e.textContent = o.t; if (o.id) T[o.id] = e; parent.append(e); return e; }
const txt = (p, i, x, y, f, o = {}) => add(p, 'div', x, y, { id: i, f, ...o }), D = '#8b98a5', pages = NAMES.map((_n, i) => add(S, 'div', 0, 0, { k: 'pg', s: i ? { display: 'none' } : {} }));
{ const p = pages[0], b = add(p, 'div', 16, 16, { w: 320, h: 320, k: 'c', s: { cursor: 'pointer' } }); add(b, 'div', 0, 148, { w: 320, f: 20, k: 'cc', c: '#4b5663', t: 'No picture' }); add(b, 'img', 10, 10, { w: 300, h: 300, id: 'thumb', s: { display: 'none' } }); b.onclick = () => go(next());
  [['speed', 16, 350], ['layer', 181, 350], ['nozzle', 16, 392], ['fan', 181, 392], ['bed', 16, 434], ['chamber', 181, 434]].forEach(([k, x, y]) => add(p, 'div', x, y, { id: k, k: 'chip' }));
  txt(p, 'title', 356, 16, 28); txt(p, 'state', 356, 54, 24); txt(p, 'file', 356, 90, 16, { w: 428, c: '#9aa7b4', s: { textOverflow: 'ellipsis' } }); T.pbar = add(add(p, 'div', 356, 124, { w: 350, h: 14, k: 'bar' }), 'i', 0, 0); txt(p, 'pct', 722, 117, 20);
  txt(p, 0, 356, 156, 14, { t: 'TIME REMAINING', c: D }); txt(p, 'left', 356, 174, 48); txt(p, 0, 356, 244, 14, { t: 'ELAPSED', c: D }); txt(p, 'elapsed', 356, 262, 48);
  txt(p, 0, 600, 156, 14, { t: 'FINISHES', c: D }); txt(p, 'ends_day', 600, 178, 28, { w: 184, s: { textOverflow: 'ellipsis', whiteSpace: 'nowrap' } }); txt(p, 'ends_time', 600, 214, 28, { w: 184, s: { whiteSpace: 'nowrap' } });
  [['pause', 356, 'Pause', '#f59e0b'], ['resume', 506, 'Resume', '#22c55e'], ['cancel', 656, 'Cancel', '#ef4444']].forEach(([k, x, t, c]) => { add(p, 'button', x, 350, { w: 134, h: 114, id: k, t, c }).onclick = () => question(k); }); }
{ const p = pages[1]; add(p, 'img', 0, 0, { w: 480, h: 480, id: 'layers' }); const b = add(p, 'div', 480, 0, { w: 320, h: 480, s: { background: '#151b23' } }), t = (i, y, f, o) => txt(b, i, 6, y, f, { w: 308, k: 'cc', ...o });
  t('l_title', 22, 28); t(0, 90, 20, { t: 'TIME REMAINING', c: D }); t('l_left', 118, 48); t(0, 208, 20, { t: 'LAYER', c: D }); t('l_lay', 236, 48); t(0, 318, 20, { t: 'COMPLETE', c: D }); t('l_pct', 346, 48); T.lbar = add(add(b, 'div', 24, 426, { w: 272, h: 18, k: 'bar' }), 'i', 0, 0); }
for (const n of [1, 2]) { const p = pages[n + 1], o = { background: 'rgba(0,0,0,.6)', padding: '8px', borderRadius: '8px' }; add(p, 'img', 0, 0, { w: 800, h: 480, id: 'cam' + n }); txt(p, 'c_title' + n, 12, 12, 20, { s: o }); const i = txt(p, 'c_info' + n, 0, 0, 34, { s: o }); Object.assign(i.style, { left: '', top: '', right: '12px', bottom: '12px', whiteSpace: 'pre', textAlign: 'right' }); }
{ const p = pages[4], q = pages[5]; txt(p, 't_title', 16, 18, 28); txt(q, 's_title', 16, 18, 28); Object.assign(txt(q, 's_err', 0, 26, 16, { c: D }).style, { left: '', right: '16px' });
  [['jobs', 'JOBS'], ['fil', 'FILAMENT USED'], ['time', 'PRINT TIME']].forEach(([k, t], i) => { const b = add(q, 'div', 16 + i * 260, 66, { w: 248, h: 84, k: 'c' }); txt(b, 0, 14, 8, 14, { t, c: D }); txt(b, 's_' + k, 14, 34, 28); });
  for (let i = 0; i < 4; i++) { const x = 16 + i * 195, b = add(p, 'div', x, 66, { w: 183, h: 398, k: 'c', id: 'tc' + i }), h = add(q, 'div', x, 162, { w: 183, h: 302, k: 'c', id: 'hc' + i });
    txt(b, 0, 14, 14, 28, { t: 'T' + (i + 1) }); txt(b, 'ta' + i, 70, 20, 16, { w: 100, a: 'right', c: '#ff9f0a' }); add(b, 'div', 31, 62, { w: 120, h: 120, id: 'tw' + i, s: { borderRadius: '60px', border: '2px solid #4b5663' } }); txt(b, 'ty' + i, 6, 204, 28, { w: 171, k: 'cc' }); txt(b, 'ts' + i, 8, 246, 16, { w: 167, h: 62, k: 'cc', c: '#9aa7b4', s: { whiteSpace: 'normal' } }); txt(b, 'td' + i, 6, 336, 34, { w: 171, k: 'cc' });
    txt(h, 0, 14, 14, 28, { t: 'T' + (i + 1) }); txt(h, 'hl' + i, 70, 20, 20, { w: 98, a: 'right' }); [['w', 'toolchanges'], ['r', 'retries'], ['f', 'failed']].forEach(([k, t], j) => { txt(h, 'h' + k + i, 14, 66 + j * 76, 28); txt(h, 0, 14, 100 + j * 76, 14, { t, c: D }); }); } }
pages.slice(1).forEach((p) => { p.onclick = () => go(0); p.style.cursor = 'pointer'; });
const lost = add(S, 'div', 0, 0, { k: 'pg', w: 800, h: 480, s: { display: 'none' } }); add(lost, 'div', 0, 220, { w: 800, k: 'cc', f: 28, t: 'Waiting for data...' });
const box = add(S, 'div', 0, 0, { w: 800, h: 480, s: { background: 'rgba(11,15,20,.92)', display: 'none' } }); txt(box, 'q', 0, 110, 34, { w: 800, k: 'cc', s: { whiteSpace: 'pre-line' } });
add(box, 'button', 90, 270, { w: 290, h: 110, t: 'No, go back', c: '#fff', s: { background: '#3a4450', fontSize: '28px' } }).onclick = () => close(); add(box, 'button', 420, 270, { w: 290, h: 110, t: 'Yes', c: '#fff', s: { background: '#b91c1c', fontSize: '28px' } }).onclick = async () => { const a = ask; close(); const r = await window.screen_.action(id, a); if (!r.ok) alert(r.error); };

let st = null, at = 0, seq = [], pos = 0, since = Date.now(), cur = 0, ask = null, timer = 0, job = null, ready = {}, moving = false;
const set = (k, v) => { if (T[k].textContent !== v) T[k].textContent = v; }, clock = (s) => (s < 0 ? '--:--:--' : `${Math.floor(s / 3600)}:${String(Math.floor(s / 60) % 60).padStart(2, '0')}:${String(s % 60).padStart(2, '0')}`);
function question(k) { ask = k; T.q.textContent = { pause: 'Pause this print?', resume: 'Resume this print?', cancel: "Cancel this print?\nThis can't be undone." }[k]; box.style.display = ''; timer = setTimeout(close, 10000); }
function close() { ask = null; clearTimeout(timer); box.style.display = 'none'; since = Date.now(); }
const next = () => (seq.length ? seq[(pos + 1) % seq.length][0] : 0);
async function picture(slot, name) { const r = await window.screen_.image(id, name); if (!r.ok || !r.value) return false; const u = URL.createObjectURL(new Blob([r.value])), i = T[slot], old = i.src; await new Promise((ok) => { i.onload = i.onerror = ok; i.src = u; }); if (old) URL.revokeObjectURL(old); i.style.display = ''; return true; }
const IMG = { 1: ['layers', 'layers'], 2: ['cam1', 'cam1'], 3: ['cam2', 'cam2'] };
async function go(p) {
  if (moving) return; moving = true;
  try { if (IMG[p] && !await picture(...IMG[p])) { pos = Math.max(0, seq.findIndex((x) => x[0] === p)); since = Date.now() - 1e6; return; }
    cur = p; pos = Math.max(0, seq.findIndex((x) => x[0] === p)); since = Date.now(); pages.forEach((e, i) => { e.style.display = i === p ? '' : 'none'; }); nav(); } finally { moving = false; }
}
function nav() { document.getElementById('nav').replaceChildren(...seq.map(([p]) => { const b = document.createElement('button'); b.textContent = NAMES[p]; b.className = p === cur ? 'on' : ''; b.onclick = () => go(p); return b; })); }
async function poll() {
  const r = await window.screen_.state(id).catch(() => null); if (r && r.ok) { st = r.value; at = Date.now(); } else return; const d = st.detail;
  document.title = `${st.title} - virtual screen`; for (const k of ['title', 'l_title', 'c_title1', 'c_title2']) set(k, st.title); set('t_title', st.title + '  TOOLHEADS'); set('s_title', st.title + '  STATS');
  set('state', st.state_text); T.state.style.color = { printing: '#3b82f6', complete: '#22c55e', error: '#ef4444', offline: '#ef4444', paused: '#f59e0b' }[st.state] || D; set('file', st.file); set('ends_day', st.ends_day || '--'); set('ends_time', st.ends_time || '');
  for (const k of ['speed', 'layer', 'nozzle', 'fan', 'bed', 'chamber']) set(k, st[k].replace('  ', '\u00a0\u00a0')); set('pct', st.pct + '%'); set('l_pct', st.pct + '%'); set('l_lay', st.lay); T.pbar.style.width = T.lbar.style.width = st.pct + '%'; T.pbar.style.height = T.lbar.style.height = '100%';
  T.pause.disabled = !st.can_pause; T.resume.disabled = !st.can_resume; T.cancel.disabled = !st.can_cancel;
  set('s_jobs', d.jobs); set('s_fil', d.fil); set('s_time', d.time); set('s_err', d.err);
  for (let i = 0; i < 4; i++) { const t = d.t[i]; T['tc' + i].hidden = !t; T['hc' + i].hidden = !t || !t.l; if (!t) continue; set('ty' + i, t.y); set('ts' + i, t.s); set('td' + i, t.d); set('ta' + i, t.a ? 'ACTIVE' : ''); T['tc' + i].style.boxShadow = t.a ? 'inset 0 0 0 3px #ff9f0a' : ''; T['td' + i].style.color = t.a ? '#ff9f0a' : D; T['tw' + i].style.background = t.c < 0 ? '#2a3440' : '#' + t.c.toString(16).padStart(6, '0'); const h = { ALERT: '#ef4444', WATCH: '#f59e0b' }[t.l] || '#22c55e'; T['hc' + i].style.boxShadow = `inset 0 0 0 3px ${h}`; T['hl' + i].style.color = h; set('hl' + i, t.l); set('hw' + i, t.w); set('hr' + i, t.r); set('hf' + i, t.f); }
  if (st.job !== job) { job = st.job; if (!await picture('thumb', 'thumb')) T.thumb.style.display = 'none'; }
  const q = JSON.stringify(st.seq.split(',').filter(Boolean).map((x) => x.split(':').map(Number))); if (q !== JSON.stringify(seq)) { seq = JSON.parse(q); pos = Math.max(0, seq.findIndex((x) => x[0] === cur)); if (!seq.some((x) => x[0] === cur)) go(0); nav(); }
}
setInterval(poll, 2000); poll();
setInterval(() => {
  const gone = !st || Date.now() - at > 10000; lost.style.display = gone ? '' : 'none'; if (gone) return;
  const add_ = st.state === 'printing' ? Math.floor((Date.now() - at) / 1000) : 0, l = clock(st.left < 0 ? -1 : Math.max(0, st.left - add_)); set('left', l); set('l_left', l); set('elapsed', clock(st.elapsed < 0 ? -1 : st.elapsed + add_)); const info = `${st.pct}%   ${l} left${st.ends ? `\nEnds ${st.ends}` : ''}`; set('c_info1', info); set('c_info2', info);
  if (!ask && seq.length > 1 && Date.now() - since >= seq[pos % seq.length][1] * 1000) go(next());
}, 500);
setInterval(() => { if ((cur === 2 || cur === 3) && !moving) picture(...IMG[cur]); }, 1500);
const fit = () => { const k = Math.min(innerWidth / 800, (innerHeight - 46) / 480); S.style.transform = `scale(${k}) translateX(-50%)`; }; addEventListener('resize', fit); fit();
