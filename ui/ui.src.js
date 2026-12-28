import { ESPLoader, Transport } from 'esptool-js';
import { sendSettings } from './serial.mjs';
const $ = (id) => document.getElementById(id);
const say = (el, text, kind = '') => { el.textContent = text; el.className = 'msg ' + kind; };
const ask = async (p) => { const r = await p; if (!r.ok) throw new Error(r.error); return r.value; };
const wait = (ms) => new Promise((r) => setTimeout(r, ms));
let target = null, busy = false;
// install steps go to the app's log (lib/log.js: only with verbose logging on; errors always)
const trace = (t, level = 'debug') => { try { if (window.app.logClient) window.app.logClient(level, 'screen setup: ' + t); } catch { /* an older app */ } };

const el = (tag, text, props = {}) => Object.assign(document.createElement(tag), { textContent: text }, props);
let drawn = '', last = null;
let boards = [];
function showBoards(list) {
  if (!list || JSON.stringify(list) === JSON.stringify(boards)) return; boards = list; const sel = $('board'), was = sel.value || localStorage.getItem('board') || '';
  sel.replaceChildren(...boards.map((b) => { const o = document.createElement('option'); o.value = b.id; o.textContent = b.name + (b.tested ? '' : ' (untested)'); return o; }));
  if (boards.some((b) => b.id === was)) sel.value = was; boardNote();
}
function boardNote() {
  const b = boards.find((x) => x.id === $('board').value); if (!b) return; localStorage.setItem('board', b.id);
  $('modelWarn').textContent = `Installing replaces everything on the screen.${b.port ? ` Plug the USB cable into ${b.port}.` : ''}${b.tested ? '' : " This screen type hasn't been tried on a real screen yet: if the picture or touch is wrong, please use Feedback → Report a problem (top right)."}`;
}
async function refresh() {
  let s; try { s = await ask(window.app.state()); } catch { return; }
  showBoards(s.boards);
  $('unit').value = s.unit; $('startup').checked = s.startup; $('accept').checked = s.acceptScreens; last = s;
  showAlert(s);
  $('ver').textContent = s.version;
  $('status').textContent = !s.acceptScreens ? 'No port is open for screens: this computer connects to them. Keep this app open so your screens stay up to date.' : s.serverError ? 'Screens can\'t connect right now.' : `Running at ${s.addresses[0] || 'no network'}:${s.port}. Keep this app open so your screens stay up to date.`;
  const rows = s.printers.map((p) => {
    const l = p.live || {}, on = s.now - p.screenSeen < 15000;
    return { id: p.id, name: p.name, host: p.host, port: p.port, line: `${l.state_text}${l.state === 'printing' ? ` ${l.pct}%` : ''} · ${p.host}${p.error ? ' · ' + p.error : ''}`, screen: on ? (p.screenVersion ? `Screen connected (version ${p.screenVersion})` : 'Screen connected, but it only has the home page. Plug it in, click "Set up a screen" and choose Install to get the rest.') : p.screenLink && !p.screenHost ? 'Enter the address the screen shows: click "Set up a screen"' : p.linkError ? `Connecting to the screen at ${p.screenHost}: ${p.linkError}` : p.screenSeen ? 'Screen not answering' : 'No screen set up yet', cls: on ? 'good' : p.screenSeen ? 'warn' : '', old: on && p.screenVersion && p.screenVersion !== s.fwVersion, updating: p.updating };
  });
  drawPages(s.pages);
  if (JSON.stringify(rows) === drawn) return;
  drawn = JSON.stringify(rows);
  $('list').replaceChildren(...(rows.length ? rows.map((r) => {
    const d = el('div', '', { className: 'p' }), t = document.createElement('div'), a = el('div', '', { className: 'acts' });
    t.append(el('button', r.name, { className: 'link', title: 'Open the virtual screen', onclick: () => window.app.openVirtual(r.id) }), el('div', r.line), el('div', r.screen, { className: r.cls }));
    if (r.old || r.updating) a.append(el('button', r.updating ? 'Update waiting...' : 'Update screen', { className: 'go', disabled: r.updating, onclick: async () => { await window.app.updateScreen(r.id); refresh(); } }));
    a.append(el('button', 'View screen', { onclick: () => window.app.openVirtual(r.id) }), el('button', 'Set up a screen', { onclick: () => openSetup(r) }), el('button', 'Printers on it', { title: 'Show several printers on this screen', onclick: () => openGroup(r) }), el('button', 'Edit', { onclick: () => startEdit(r) }), el('button', 'Remove', { className: 'bad', onclick: async () => { if (busy) return; if (confirm(`Remove ${r.name}? Its screen will stop working until you set it up again.`)) { await window.app.removePrinter(r.id); if (target === r.id) $('setup').hidden = true; refresh(); } } }));
    d.append(t, a); return d;
  }) : [el('p', 'No printers yet. Add your first one below.')]));
}

function showAlert(s) {
  const kind = s.serverError ? 'port' : s.firewallOk === false ? 'firewall' : ''; const box = $('alert');
  if (box.dataset.kind === kind) return; box.dataset.kind = kind; box.hidden = !kind; say($('alertMsg'), '');
  if (kind === 'port') { $('alertTitle').textContent = "Screens can't connect"; $('alertText').textContent = `${s.serverError} Close that program and restart Printer Screens, or use a different port. If you change the port, set up each screen again with "Only change Wi-Fi settings".`; $('alertBtn').textContent = 'Use a different port'; }
  if (kind === 'firewall') { $('alertTitle').textContent = 'Windows is blocking your screens'; $('alertText').textContent = 'Printer Screens needs permission to receive connections from screens on your home network. Windows will ask you to confirm.'; $('alertBtn').textContent = 'Allow screens to connect'; }
}
$('alertBtn').onclick = async () => {
  const kind = $('alert').dataset.kind; $('alertBtn').disabled = true; say($('alertMsg'), 'Working...');
  try { await ask(kind === 'port' ? window.app.movePort() : window.app.allowFirewall()); } catch (x) { say($('alertMsg'), x.message, 'err'); }
  $('alertBtn').disabled = false; refresh();
};

let editing = null;
function startEdit(r) { if (busy) return; editing = r.id; $('formTitle').textContent = `Edit ${r.name}`; $('name').value = r.name; $('host').value = r.host; $('port').value = r.port; $('saveBtn').textContent = 'Test and save'; $('cancelEdit').hidden = false; say($('formMsg'), ''); $('form').scrollIntoView({ behavior: 'smooth' }); $('host').focus(); }
function endEdit() { editing = null; $('form').reset(); $('formTitle').textContent = 'Add a printer'; $('saveBtn').textContent = 'Test and add'; $('cancelEdit').hidden = true; }
$('cancelEdit').onclick = () => { endEdit(); say($('formMsg'), ''); };

const PAGE_NAMES = { home: 'Home', layers: 'Layers', cam1: 'Camera 1', cam2: 'Camera 2', tools: 'Toolheads', stats: 'Stats' };
function drawPages(pages) {
  if ($('pages').children.length) return;
  $('pages').append(...Object.entries(PAGE_NAMES).map(([k, name]) => {
    const w = document.createElement('div'), c = el('label', '', { className: 'check' }), on = el('input', '', { type: 'checkbox', checked: pages[k] > 0, disabled: k === 'home', id: 'on_' + k }), l = el('label', 'Seconds'), n = el('input', '', { type: 'number', min: 5, max: 600, value: pages[k] || 10, id: 'sec_' + k, disabled: !pages[k] });
    w.style.flex = '0 1 130px'; c.append(on, name); l.append(n); w.append(c, l); on.onchange = () => { n.disabled = !on.checked; savePages(); }; n.onchange = savePages; return w;
  }));
}
async function savePages() {
  const out = {}; for (const k of Object.keys(PAGE_NAMES)) { const n = $('sec_' + k); n.value = Math.min(600, Math.max(5, Number(n.value) || 10)); out[k] = $('on_' + k).checked ? Number(n.value) : 0; }
  try { await ask(window.app.setPages(out)); say($('pagesMsg'), 'Saved. Screens pick this up within a few seconds.', 'good'); } catch (x) { say($('pagesMsg'), x.message, 'err'); }
}

$('unit').onchange = async () => { await window.app.setUnit($('unit').value); refresh(); };
$('accept').onchange = async () => { const b = $('accept'), on = b.checked; b.disabled = true; try { if (!on && last && last.printers.some((p) => p.screenSeen && !p.screenLink) && !confirm('Screens that connect to this computer will stop working. Turn this off?')) return; await ask(window.app.setAcceptScreens(on)); } catch (x) { alert(x.message); } finally { b.disabled = false; refresh(); } };
$('linkOn').onchange = () => { $('linkBox').hidden = !$('linkOn').checked; };
const saveLink = (id) => ask(window.app.setScreenLink(id, $('linkOn').checked, $('linkHost').value));
$('linkSave').onclick = async () => { if (busy) return; try { await saveLink(target); say($('setupMsg'), $('linkHost').value.trim() ? 'Saved. Connecting to the screen...' : 'Saved.', 'good'); refresh(); } catch (x) { say($('setupMsg'), x.message, 'err'); } };
$('startup').onchange = () => window.app.setStartup($('startup').checked);
$('form').onsubmit = async (e) => {
  e.preventDefault(); const m = $('formMsg'), b = e.submitter; b.disabled = true; say(m, 'Contacting the printer...');
  try {
    const { id } = await ask(window.app.savePrinter({ id: editing || undefined, name: $('name').value, host: $('host').value, port: $('port').value, apiKey: $('apiKey').value }));
    const name = $('name').value, was = editing; endEdit(); await refresh();
    if (was) say(m, 'Saved. Its screen switches over by itself.', 'good'); else { say(m, 'Connected and added.', 'good'); openSetup({ id, name }); }
  } catch (x) { say(m, x.message, 'err'); } finally { b.disabled = false; }
};

// Several printers on one screen
let groupFor = null;
function openGroup(r) {
  const s = last, p = s && s.printers.find((x) => x.id === r.id); if (!p) return; groupFor = r.id; const g = p.group || { ids: [p.id, ...s.printers.filter((x) => x.id !== p.id).map((x) => x.id)].slice(0, 4), view: '' };
  $('groupTitle').textContent = `Printers on the screen of ${p.name}`; $('groupView').value = g.view; say($('groupMsg'), '');
  $('groupList').replaceChildren(...s.printers.map((x) => { const l = el('label', '', { className: 'check' }); l.append(el('input', '', { type: 'checkbox', value: x.id, checked: g.ids.includes(x.id) }), x.name); return l; }));
  $('groupView').onchange(); $('group').hidden = false; $('group').scrollIntoView({ behavior: 'smooth' });
}
$('groupView').onchange = () => { $('groupList').hidden = !$('groupView').value; };
$('groupClose').onclick = () => { $('group').hidden = true; };
$('groupSave').onclick = async () => {
  try { await ask(window.app.setScreenGroup(groupFor, [...$('groupList').querySelectorAll('input:checked')].map((x) => x.value), $('groupView').value)); say($('groupMsg'), 'Saved. The screen changes within a few seconds. If it doesn\'t, its firmware is older: install it again with "Set up a screen".', 'good'); refresh(); } catch (x) { say($('groupMsg'), x.message, 'err'); }
};

function openSetup(p) { if (busy) return; showPass(false); target = p.id; $('setupTitle').textContent = `Set up the screen for ${p.name}`; $('setup').hidden = false; $('ports').hidden = $('bar').hidden = true; say($('setupMsg'), ''); const q = (last && last.printers.find((x) => x.id === p.id)) || {}; $('linkOn').checked = !!q.screenLink || !!(last && !last.acceptScreens); $('linkHost').value = q.screenHost || ''; $('linkBox').hidden = !$('linkOn').checked; $('setup').scrollIntoView({ behavior: 'smooth' }); loadWifi(); }
window.addEventListener('ps-open-setup', (e) => { const d = e.detail || {}; if (d.id) openSetup({ id: d.id, name: d.name || 'this printer' }); });
$('closeSetup').onclick = () => { if (!busy) { $('pass').value = ''; $('setup').hidden = true; } };

window.app.onPorts((list) => {
  const box = $('ports'); box.hidden = false;
  const done = (id) => { box.hidden = true; window.app.pickPort(id); };
  box.replaceChildren(el('p', list.length ? 'Which one is the screen? If you are not sure, unplug it and see which one disappears.' : 'No USB ports found. Plug in the screen. If it is already plugged in, try another cable (some only charge) or install the CH340 USB driver.'),
    ...list.map((p) => el('button', p.name && p.name !== p.port ? `${p.name} (${p.port})` : p.port, { type: 'button', onclick: () => done(p.id) })), el('button', 'Cancel', { type: 'button', onclick: () => done('') }));
});

// Networks this computer can see; typing the name always stays possible
const OTHER = '\u0000other';
async function loadWifi() {
  const pick = $('ssidPick'), keep = $('ssid').value; $('rescan').disabled = true; $('wifiNote').textContent = 'Looking for Wi-Fi networks...';
  let list = []; try { list = await ask(window.app.wifiNetworks()); } catch { /* type it instead */ }
  const strength = (n) => (n >= 70 ? 'strong' : n >= 40 ? 'medium' : 'weak');
  pick.replaceChildren(new Option('Choose a network', ''), ...list.map((n) => new Option(`${n.ssid} (${strength(n.signal)})`, n.ssid)), new Option('Other network (type the name)', OTHER));
  $('pickBox').hidden = !list.length;
  $('wifiNote').textContent = list.length ? "Only 2.4 GHz networks are listed, because that's all the screen can use." : "This computer can't list Wi-Fi networks (it may not have Wi-Fi). Type the name exactly as it appears on your phone.";
  pick.value = !list.length || (keep && !list.some((n) => n.ssid === keep)) ? OTHER : keep; pickWifi(false); $('rescan').disabled = false;
}
function pickWifi(focus) {
  const v = $('ssidPick').value, other = v === OTHER; $('ssidBox').hidden = !other; $('ssid').required = other; $('ssidPick').required = !other;
  if (!other) $('ssid').value = v; else if (focus) $('ssid').value = '';
  if (focus) (other ? $('ssid') : $('pass')).focus();
}
function showPass(on) { $('pass').type = on ? 'text' : 'password'; $('showPass').textContent = on ? 'Hide' : 'Show'; $('showPass').setAttribute('aria-pressed', String(on)); }
$('showPass').onclick = () => { showPass($('pass').type === 'password'); $('pass').focus(); };
$('board').onchange = boardNote; $('ssidPick').onchange = () => pickWifi(true); $('rescan').onclick = loadWifi;

async function run(flash) {
  if (busy) return; const m = $('setupMsg'), bar = $('bar'), id = target;
  const enc = new TextEncoder(), ssid = $('ssid').value, pass = $('pass').value;
  if (!ssid || enc.encode(ssid).length > 32) return say(m, 'Choose or enter the Wi-Fi network name.', 'err');
  if (pass && pass.length < 8) return say(m, 'Wi-Fi passwords have at least 8 characters.', 'err');
  busy = true; for (const b of ['install', 'wifiOnly', 'closeSetup', 'rescan']) $(b).disabled = true;
  try {
    // the link setting is checked now but only saved once the screen has its settings (cancelling changes nothing)
    const link = $('linkOn').checked, linkHost = $('linkHost').value.trim();
    if (link && !(boards.find((x) => x.id === $('board').value) || {}).link) throw new Error('Connecting to the screen from this computer only works with the Guition ESP32-P4 screens for now. Choose the screen type above, or untick "This computer connects to the screen".');
    if (link && linkHost && !/^[a-z0-9]([a-z0-9.-]{0,251}[a-z0-9])?$/i.test(linkHost)) throw new Error('Enter the screen’s address as it shows it, for example 192.168.40.20.');
    const setup = await ask(window.app.screenSetup(id, link));
    say(m, "Choose the screen's USB port.");
    let port; try { port = await navigator.serial.requestPort(); } catch { throw new Error('No port chosen. Nothing was changed.'); }
    if (flash) {
      const board = boards.find((x) => x.id === $('board').value); if (!board) throw new Error('Choose the screen type first.');
      const data = await ask(window.app.firmware(board.id)); const transport = new Transport(port, false);
      try {
        say(m, 'Connecting to the screen...');
        const loader = new ESPLoader({ transport, baudrate: 460800, terminal: { clean() {}, writeLine() {}, write() {} } });
        let chip; try { chip = await loader.main(); } catch { throw new Error('Could not start the installer on that port. Hold the BOOT button on the screen while you click Install, and close any other program using the port.'); }
        if (!String(chip).toUpperCase().includes(board.chip)) throw new Error(`That device is a ${chip}, but the ${board.name} has an ${board.chip}. Check the screen type. Nothing was changed.`);
        bar.hidden = false; bar.value = 0; say(m, "Installing. Don't unplug the screen.");
        await loader.writeFlash({ fileArray: [{ data, address: 0 }], flashSize: 'keep', flashMode: 'keep', flashFreq: 'keep', eraseAll: false, compress: true, reportProgress: (_i, w, t) => { bar.value = (w / t) * 100; } });
        // restart into the new firmware: an ESP32-P4 from the inside (its watchdog), which works whatever the board's reset
        // wiring; other chips with the reset line (sendSettings tries more ways if the screen still doesn't answer)
        let restarted = false;
        if (loader.chip && typeof loader.chip.watchdogReset === 'function' && /P4/i.test(board.chip)) {
          try { await loader.chip.watchdogReset(loader); restarted = true; trace('restarted with the watchdog'); } catch (e) { trace('watchdog restart failed: ' + e.message); }
        }
        if (!restarted) await loader.after('hard_reset');
      } finally { await transport.disconnect().catch(() => {}); }
      await wait(1500);
    }
    say(m, 'Sending the settings...');
    await sendSettings(port, { ssid, pass, ...setup }, { log: trace, onStep: (s) => { if (s === 'manual') say(m, "Almost done: press the screen's RESET (RST) button once, or unplug it and plug it back in. Setup carries on by itself.", 'warn'); } });
    await saveLink(id);
    say(m, 'Settings saved. Waiting for the screen to connect over Wi-Fi...');
    const since = Date.now(), linked = $('linkOn').checked;
    if (linked && !$('linkHost').value.trim()) { $('pass').value = ''; say(m, 'Settings saved. When the screen shows its address, type it above and click "Save address".', 'good'); return; }
    while (Date.now() - since < 60000) {
      await wait(2000); const s = await ask(window.app.state()); const p = s.printers.find((x) => x.id === id);
      if (p && p.screenSeen > since) { $('pass').value = ''; say(m, 'Done. The screen is connected. You can unplug it and power it from any USB charger.', 'good'); return; }
    }
    if (linked) throw new Error("The screen is set up, but this computer can't reach it yet. Check that the screen shows the address above, and that your router lets this computer connect to it on TCP port 47866.");
    throw new Error("The screen is set up but hasn't connected yet. Read what it says: if it says \"Connecting to Wi-Fi\", check the name and password. If it says \"Waiting for computer\", allow Printer Screens through your firewall on private networks.");
  } catch (x) { say(m, x.message, 'err'); trace(x.message, 'error'); } finally { bar.hidden = true; $('ports').hidden = true; busy = false; for (const b of ['install', 'wifiOnly', 'closeSetup', 'rescan']) $(b).disabled = false; refresh(); }
}
$('wifi').onsubmit = (e) => { e.preventDefault(); run(true); };
$('wifiOnly').onclick = () => { if ($('wifi').reportValidity()) run(false); };
refresh(); setInterval(refresh, 2000);
