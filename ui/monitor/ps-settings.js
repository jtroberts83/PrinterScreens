// Printer Screens' Settings tab (#/settings) for the Print Monitor: each printer's camera, the final photo, temperatures
// Windows alerts and updates. Printers themselves are added, renamed and removed on the Screens tab. Saved by the app
// (main.js: mon-save) in its config.json under "monitor".
(function () {
  'use strict';
  const esc = (s) => String(s == null ? '' : s).replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
  const EVENTS = [['start', 'Print started'], ['paused', 'Paused'], ['error', 'Printer error'], ['cancelled', 'Cancelled'], ['snapshot', 'Final photo taken'],
    ['complete', 'Finished (bed still hot)'], ['ready', 'Done and cooled: ready to remove'], ['toolhead', 'Toolhead health warning']];
  const CAMS = [['u1', 'Snapmaker U1’s built-in camera'], ['snapshot', 'A picture address (webcam snapshot)'], ['mjpeg', 'A video stream address (MJPEG)'], ['off', 'No camera']];

  window.PMSettings = function mount(el, { toast }) {
    const api = window.advisor;
    let S = null, dirty = false;
    const $ = (q) => el.querySelector(q), $$ = (q) => [...el.querySelectorAll(q)];
    el.innerHTML = '<div class="empty">Loading settings…</div>';

    function row(p) {
      const c = p.camera || {};
      return `<div class="card pmrow" data-row="${esc(p.id)}">
        <div class="pmrow-top"><b style="font-size:16px">${esc(p.name)}</b><span class="muted small">${esc(p.host)}${p.hasKey ? ' · API key saved' : ''}</span></div>
        <div class="pmrow-cam">
          <label class="pmf"><span>Camera</span><select data-f="mode">${CAMS.map(([v, l]) => `<option value="${v}" ${(c.mode || 'u1') === v ? 'selected' : ''}>${l}</option>`).join('')}</select></label>
          <label class="pmf grow" data-urlwrap><span>Camera address</span><input type="url" data-f="url" value="${esc(c.url || '')}" placeholder="http://192.168.1.50/webcam/?action=snapshot"></label>
          <label class="pmf"><span>Refresh (s)</span><input type="number" data-f="iv" min="0.25" max="10" step="0.25" value="${(c.intervalMs || 1000) / 1000}" style="width:80px"></label>
        </div>
        <div class="pmrow-act">
          <button type="button" class="btn" data-detect>Find the camera</button>
          <button type="button" class="btn ghost" data-ka>Test the U1 camera wake-up</button>
          <span class="small pmstatus" data-status></span>
        </div></div>`;
    }
    function sync(r) {
      const m = r.querySelector('[data-f="mode"]').value;
      r.querySelector('[data-urlwrap]').hidden = !(m === 'snapshot' || m === 'mjpeg');
      r.querySelector('[data-ka]').hidden = m !== 'u1';
    }
    function render() {
      const a = S.alerts;
      el.innerHTML = `<div class="pmset">
        <h2>Settings</h2>
        <section>
          <h3>Cameras</h3>
          <p class="muted small">Printers are added, renamed and removed on the <a href="#/screens">Screens</a> tab. Each one's camera is found when it's added: a Snapmaker U1 uses its built-in camera, another Klipper printer the camera set up in Mainsail or Fluidd. Change it here if it picked the wrong one.</p>
          ${S.printers.length ? S.printers.map(row).join('') : '<div class="card pmcard muted">No printers yet. Add one on the <a href="#/screens">Screens</a> tab.</div>'}
        </section>
        <section class="card pmcard">
          <h3>General</h3>
          <div class="pmgrid">
            <label class="pmf"><span>Temperatures in</span><select id="pmUnits"><option value="F" ${S.units === 'F' ? 'selected' : ''}>°F</option><option value="C" ${S.units !== 'F' ? 'selected' : ''}>°C</option></select></label>
            <label class="pmf"><span>Final photo at progress (%)</span><input type="number" id="pmSnap" min="50" max="100" step="0.5" value="${S.snapshot_progress}"></label>
            <label class="pmf"><span>Safe-to-remove bed temperature (°C)</span><input type="number" id="pmSafe" min="20" max="80" step="1" value="${S.safe_bed_c}"></label>
          </div>
          <p class="muted small" style="margin:0">The final photo is taken while the print is still on the bed and kept on this computer (Final photos tab). Temperatures are also what the screens show.</p>
        </section>
        <section class="card pmcard">
          <h3>Alerts</h3>
          <label class="check"><input type="checkbox" id="pmAlerts" ${a.enabled ? 'checked' : ''}> Show Windows notifications for my printers</label>
          <div id="pmEvents" ${a.enabled ? '' : 'hidden'}>
            <table class="pmalerts"><tbody>${EVENTS.map(([k, l]) => `<tr><td>${esc(l)}</td><td><input type="checkbox" data-ev="${k}" ${a.events[k] ? 'checked' : ''} aria-label="${esc(l)}"></td></tr>`).join('')}</tbody></table>
            <div class="pmact" style="margin-top:10px"><button type="button" class="btn" id="pmTest">Send a test notification</button><span class="small pmstatus" id="pmTestMsg"></span></div>
          </div>
          <p class="muted small" style="margin:0">Alerts need Printer Screens running. Closing the window keeps it in the tray (by the clock), so it keeps watching.</p>
        </section>
        <section class="card pmcard">
          <h3>Updates</h3>
          <div class="pmact"><button type="button" class="btn" id="pmUpdCheck">Check for updates</button><span class="small pmstatus" id="pmUpdMsg"></span></div>
          <label class="check" style="margin-top:10px"><input type="checkbox" id="pmAutoUpd"> Check automatically when the app starts and once a day</label>
          <p class="muted small" style="margin:0" id="pmUpdNote"></p>
        </section>
        <section class="card pmcard">
          <h3>Help &amp; feedback</h3>
          <div class="pmact" style="flex-wrap:wrap;gap:10px">
            <a class="btn" href="#" data-help="bug">Report a problem</a>
            <a class="btn" href="#" data-help="screen">Request a screen</a>
            <a class="btn" href="#" data-help="feature">Suggest a feature</a>
            <a class="btn ghost" href="#" data-help="question">Ask a question</a>
          </div>
          <p class="muted small" style="margin:0">Each one opens a short form on GitHub in your browser (a free GitHub account is needed to post). The app version is filled in for you; nothing is sent until you post it.</p>
        </section>
        <div class="pmsave"><span class="grow small pmstatus" id="pmSaveMsg"></span><button type="button" class="btn primary" id="pmSave">Save settings</button></div>
      </div>`;
      $$('[data-row]').forEach(sync);
      updates();
    }
    // the Updates section saves on its own (not with the Save button)
    async function updates() {
      try {
        const u = await api.updateSettings();
        $('#pmAutoUpd').checked = u.autoUpdate;
        $('#pmUpdNote').textContent = `You have version ${u.version}. ` + (!u.supported ? 'Updates are only installed by the released app.'
          : u.canInstall ? 'Updates download from GitHub, are checked against the release\u2019s virus-scan checksums, install into this same folder and restart the app. Your printers and settings are kept.'
          : 'This copy is in an older-style folder, so it can\u2019t update itself: download the new version once from the release page; after that, updates install themselves.')
          + (u.lastCheck ? ` Last checked ${new Date(u.lastCheck).toLocaleString()}.` : '');
      } catch { /* an older main process */ }
    }
    function collect() {
      const cameras = {};
      for (const r of $$('[data-row]')) {
        cameras[r.dataset.row] = { mode: r.querySelector('[data-f="mode"]').value, url: r.querySelector('[data-f="url"]').value.trim(),
          intervalMs: Math.round(Math.min(10, Math.max(0.25, Number(r.querySelector('[data-f="iv"]').value) || 1)) * 1000), keepalive: true };
      }
      const events = {}; for (const c of $$('[data-ev]')) events[c.dataset.ev] = c.checked;
      return { cameras, units: $('#pmUnits').value, snapshot_progress: Number($('#pmSnap').value), safe_bed_c: Number($('#pmSafe').value), alerts: { enabled: $('#pmAlerts').checked, events } };
    }
    const status = (q, text, kind = '') => { const s = typeof q === 'string' ? $(q) : q; if (s) { s.textContent = text; s.className = 'small pmstatus ' + kind; } };

    el.addEventListener('input', (e) => { if (e.target.id === 'pmAutoUpd') return; dirty = true; status('#pmSaveMsg', 'Not saved yet.', 'warn'); });
    el.addEventListener('change', (e) => {
      if (e.target.id === 'pmAutoUpd') { api.setAutoUpdate(e.target.checked).then(() => status('#pmUpdMsg', e.target.checked ? 'Automatic checks on.' : 'Automatic checks off.', 'good')).catch(() => {}); return; }
      dirty = true; status('#pmSaveMsg', 'Not saved yet.', 'warn');
      const r = e.target.closest('[data-row]'); if (r) sync(r);
      if (e.target.id === 'pmAlerts') $('#pmEvents').hidden = !e.target.checked;
    });
    el.addEventListener('click', async (e) => {
      if (!e.isTrusted) return;
      const r = e.target.closest('[data-row]');
      if (e.target.closest('[data-detect]') && r) {
        const st = r.querySelector('[data-status]'); status(st, 'Asking the printer…');
        try { S = await api.detectCamera(r.dataset.row); const keep = collect(); render(); restore(keep, r.dataset.row); status($(`[data-row="${CSS.escape(r.dataset.row)}"] [data-status]`), 'Camera found and saved.', 'good'); }
        catch (err) { status(st, err.message, 'bad'); }
        return;
      }
      if (e.target.closest('[data-ka]') && r) {
        const st = r.querySelector('[data-status]'); status(st, 'Waking the camera…');
        try { const k = await api.keepalive(r.dataset.row); status(st, k.ok ? 'The camera accepted the wake-up.' : `It didn't work: ${k.status || 'no answer'}. Save first if you just changed the camera.`, k.ok ? 'good' : 'bad'); }
        catch (err) { status(st, err.message, 'bad'); }
        return;
      }
      if (e.target.id === 'pmTest') {
        status('#pmTestMsg', 'Sending…');
        try { if (dirty) await save(); const it = await api.testAlert(); const res = Object.values(it.results || {}); status('#pmTestMsg', res.length ? (res.every((v) => v === 'ok') ? 'Sent. Look by the clock.' : res.join(' ')) : 'Turn on notifications and save first.', res.every((v) => v === 'ok') ? 'good' : 'bad'); }
        catch (err) { status('#pmTestMsg', err.message, 'bad'); }
        return;
      }
      if (e.target.id === 'pmUpdCheck') {
        status('#pmUpdMsg', 'Checking\u2026');
        try {
          const info = await api.updateCheck();
          status('#pmUpdMsg', info.available ? `Version ${info.latest} is available.` : `You have the newest version (${info.current}).`, info.available ? 'warn' : 'good');
          if (info.available && window.PSUpdate) window.PSUpdate.show(info);
          updates();
        } catch (err) { status('#pmUpdMsg', `Couldn\u2019t check: ${err.message}`, 'bad'); }
        return;
      }
      if (e.target.id === 'pmSave') await save();
    });
    // after "Find the camera" redraws the page, the other rows keep what was typed
    function restore(keep, except) {
      for (const r of $$('[data-row]')) {
        const c = keep.cameras[r.dataset.row]; if (!c || r.dataset.row === except) continue;
        r.querySelector('[data-f="mode"]').value = c.mode; r.querySelector('[data-f="url"]').value = c.url; r.querySelector('[data-f="iv"]').value = c.intervalMs / 1000; sync(r);
      }
    }
    async function save() {
      status('#pmSaveMsg', 'Saving…');
      try { S = await api.saveSettings(collect()); dirty = false; render(); status('#pmSaveMsg', 'Saved.', 'good'); toast('Settings saved', '', 'good'); }
      catch (err) { status('#pmSaveMsg', err.message, 'bad'); }
    }
    api.settings().then((v) => { S = v; render(); }).catch((e) => { el.innerHTML = `<div class="empty bad">Couldn’t load the settings: ${esc(e.message)}</div>`; });
    return { unmount() {}, keep: true };
  };
})();
