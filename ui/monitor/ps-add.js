// "Add a printer" (#/add): reachable from the tab bar, the All printers page and the empty state, so nobody has to know
// that printers used to be added on the Screens tab. Finds printers on the network (lib/discover.js, read-only), or
// takes an address or a name typed in (lib/resolve.js looks names up).
(function () {
  'use strict';
  window.PSAdd = function mount(el, { toast, esc, icon, refresh }) {
    const app = window.app;
    let found = [], alive = true, scanning = false;
    el.innerHTML = `<div class="addpg">
      <h1 class="h2">${icon('plus')} Add a printer</h1>
      <p class="muted">Works with the Snapmaker U1 and any printer running Klipper with Moonraker (Voron, Creality K1 with Moonraker, Sovol, RatRig…).</p>
      <section class="card addsec">
        <div class="addhead"><h3>Printers on your network</h3><button type="button" class="btn" data-scan>${icon('search', 15)} Search again</button></div>
        <div data-found><div class="muted">Looking for printers…</div></div>
      </section>
      <section class="card addsec">
        <h3>Or type it in</h3>
        <form data-form class="addform" autocomplete="off">
          <label class="pmf"><span>Name (shown on the screen)</span><input name="name" maxlength="24" required placeholder="U1 #1"></label>
          <label class="pmf"><span>IP address or name</span><input name="host" required placeholder="192.168.1.86 or u1-garage.local" spellcheck="false"></label>
          <label class="pmf" style="max-width:120px"><span>Port</span><input name="port" type="number" min="1" max="65535" value="7125" required></label>
          <label class="pmf"><span>API key (only if it needs one)</span><input name="apiKey" type="password"></label>
          <div class="addact"><button class="btn primary" data-save>Test and add</button><span class="small pmstatus" data-msg role="status"></span></div>
        </form>
        <p class="muted small" style="margin:8px 0 0">The IP address is on the printer’s own screen (U1: Settings → Network) or in your router’s list of devices. A name only works if the printer has its own: every Snapmaker U1 is called “lava” unless renamed.</p>
      </section>
      <section class="card addsec" data-done hidden></section>
    </div>`;
    const $ = (q) => el.querySelector(q), form = $('[data-form]');
    const msg = (t, kind = '') => { const m = $('[data-msg]'); m.textContent = t; m.className = `small pmstatus ${kind}`; };

    function drawFound() {
      const box = $('[data-found]');
      if (scanning) { box.innerHTML = '<div class="muted">Looking for printers… (a few seconds)</div>'; return; }
      if (!found.length) { box.innerHTML = '<div class="muted">No printers answered. Make sure they are on and on the same network as this computer, or type the address below.</div>'; return; }
      box.innerHTML = `<div class="found">${found.map((f, i) => `<div class="fp">
          <div class="grow"><b>${esc(f.kind)}</b> <span class="muted">at</span> <b>${esc(f.ip)}</b>
            <div class="small muted">${esc([f.hostname && `name “${f.hostname}”`, f.version && `version ${f.version}`, f.needsKey && 'needs an API key'].filter(Boolean).join(' · '))}</div></div>
          ${f.added ? `<span class="small good">Added as ${esc(f.added)}</span>` : `<button type="button" class="btn primary" data-pick="${i}">Add this one</button>`}</div>`).join('')}</div>`;
    }
    async function scan() {
      if (scanning) return;
      scanning = true; drawFound(); $('[data-scan]').disabled = true;
      try { const r = await app.discover(); found = r && r.ok === false ? [] : (r && r.value) || r || []; }
      catch { found = []; }
      if (!alive) return;
      scanning = false; $('[data-scan]').disabled = false; drawFound();
    }
    $('[data-scan]').addEventListener('click', scan);
    $('[data-found]').addEventListener('click', (e) => {
      const b = e.target.closest('[data-pick]'); if (!b) return;
      const f = found[+b.dataset.pick], n = found.filter((x) => x.added).length + document.querySelectorAll('#nav a[href^="#/p/"]').length;
      form.host.value = f.ip; form.port.value = 7125;
      form.name.value = f.hostname && f.hostname !== 'lava' ? f.hostname.slice(0, 24) : `${f.kind === 'Snapmaker U1' ? 'U1' : 'Printer'} #${n + 1}`;
      form.name.focus(); form.name.select();
      msg(f.needsKey ? 'This printer needs an API key: paste it in, then click Test and add.' : 'Check the name, then click Test and add.', f.needsKey ? 'warn' : '');
    });
    form.addEventListener('submit', async (e) => {
      e.preventDefault();
      const b = $('[data-save]'); b.disabled = true; msg('Contacting the printer…');
      try {
        const r = await app.savePrinter({ name: form.name.value, host: form.host.value, port: form.port.value, apiKey: form.apiKey.value });
        if (r && r.ok === false) throw new Error(r.error);
        const v = (r && r.value) || r, name = form.name.value;
        msg(''); form.reset(); form.port.value = 7125;
        found.forEach((f) => { if (f.ip === v.ip) f.added = name; }); drawFound();
        const done = $('[data-done]'); done.hidden = false;
        done.innerHTML = `<h3 class="good">${esc(name)} is added</h3><p class="muted">${v.via && v.via !== v.ip ? `Found at ${esc(v.via)}. ` : ''}It now shows in the Print Monitor. To give it a touchscreen, plug the screen into this computer with USB.</p>
          <div class="addact"><a class="btn primary" href="#/p/${esc(v.id)}">Open its page</a><button type="button" class="btn" data-setup>Set up a screen for it</button><button type="button" class="btn ghost" data-more>Add another</button></div>`;
        done.querySelector('[data-setup]').addEventListener('click', () => { location.hash = '#/screens'; setTimeout(() => window.dispatchEvent(new CustomEvent('ps-open-setup', { detail: { id: v.id, name } })), 50); });
        done.querySelector('[data-more]').addEventListener('click', () => { done.hidden = true; form.name.focus(); });
        toast(`${name} added`, v.via || '', 'good');
        if (refresh) refresh();
      } catch (x) { msg(x.message, 'bad'); }
      finally { b.disabled = false; }
    });
    scan();
    return { unmount() { alive = false; } };
  };
})();
