// Updates in the window: a green "Update" button in the top bar when a new version is out, and a dialog with what's
// new, "Install and restart", "Later" and "Skip this version". The work is done by main.js / lib/updater.js.
(function () {
  'use strict';
  const api = window.advisor;
  if (!api || !api.onUpdateAvailable) return;
  const esc = (s) => String(s == null ? '' : s).replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
  // the CHANGELOG's Markdown, enough of it: bullets (with wrapped lines), bold, code, links
  function mdHtml(md) {
    const inline = (t) => esc(t).replace(/\*\*(.+?)\*\*/g, '<b>$1</b>').replace(/`([^`]+)`/g, '<code>$1</code>')
      .replace(/\[([^\]]+)\]\((https:\/\/[^)\s]+)\)/g, '<a href="$2" target="_blank" rel="noopener">$1</a>');
    const items = [], para = [];
    for (const line of String(md).split('\n')) {
      if (/^\s*[-*]\s+/.test(line)) items.push(line.replace(/^\s*[-*]\s+/, ''));
      else if (/^\s+\S/.test(line) && items.length) items[items.length - 1] += ' ' + line.trim();
      else if (line.trim() && !/^#/.test(line)) para.push(line.trim());
    }
    return (para.length ? `<p>${inline(para.join(' '))}</p>` : '') + (items.length ? `<ul>${items.map((i) => `<li>${inline(i)}</li>`).join('')}</ul>` : '');
  }

  const css = document.createElement('style');
  css.textContent = `
    .updbtn { margin-left: auto; margin-right: 12px; background: #15803d; border: 1px solid #22c55e; color: #fff; border-radius: 999px; padding: 6px 14px; font: inherit; font-size: 13px; font-weight: 600; cursor: pointer; }
    .updbtn:hover { background: #16a34a; }
    .upd .notes { max-height: 46vh; overflow: auto; margin: 12px 0; padding: 4px 14px; background: #0f141d; border: 1px solid var(--line2, #2a3443); border-radius: 12px; }
    .upd .notes h4 { margin: 12px 0 4px; font-size: 14px; color: #93c5fd; }
    .upd .notes ul { margin: 4px 0 10px; padding-left: 20px; } .upd .notes li { margin: 3px 0; }
    .upd .prog { margin-top: 12px; } .upd .prog .bar { height: 8px; border-radius: 8px; background: #1f2937; overflow: hidden; }
    .upd .prog .bar span { display: block; height: 100%; width: 0; background: linear-gradient(90deg, #2563eb, #22c55e); transition: width .3s; }
    .upd .prog .label { margin-top: 6px; font-size: 13px; color: var(--muted, #8b98a5); }
    .upd .note { font-size: 13px; color: var(--muted, #8b98a5); }`;
  document.head.appendChild(css);

  const btn = document.createElement('button');
  btn.type = 'button'; btn.className = 'updbtn'; btn.hidden = true; btn.textContent = 'Update available';
  const conn = document.getElementById('conn'); if (conn) conn.parentNode.insertBefore(btn, conn);
  const dlg = document.createElement('dialog');
  dlg.className = 'dlg upd';
  dlg.innerHTML = `<div class="db"><h3 data-k="title"></h3><div class="note" data-k="sub"></div><div class="notes" data-k="notes"></div>
    <div class="note" data-k="note"></div><div class="prog" data-k="prog" hidden><div class="bar"><span></span></div><div class="label"></div></div></div>
    <div class="da"><button type="button" class="btn ghost" data-k="skip">Skip this version</button><button type="button" class="btn" data-k="later">Later</button><button type="button" class="btn primary" data-k="install">Install and restart</button></div>`;
  document.body.appendChild(dlg);
  const $ = (k) => dlg.querySelector(`[data-k="${k}"]`);
  let info = null;

  function show(i) {
    info = i; btn.hidden = !i.available;
    if (!i.available) return;
    $('title').textContent = `Version ${i.latest} is available`;
    $('sub').textContent = `You have ${i.current}. What\u2019s new since then${i.notes.length > 1 ? ` (${i.notes.length} versions)` : ''}:`;
    $('notes').innerHTML = i.notes.map((n) => `<h4>${esc(n.version)}</h4>${mdHtml(n.text)}`).join('') || '<p>See the release page for details.</p>';
    $('note').innerHTML = i.canInstall
      ? 'It downloads from GitHub, checks the file against the release\u2019s virus-scanned checksum, installs into this same folder and restarts the app. Your printers, settings and photos are kept, and the screens reconnect by themselves.'
      : `This copy is in an older-style folder, so it can\u2019t update itself this time. <a href="${esc(i.page)}" target="_blank" rel="noopener">Download it from the release page</a>, extract it and run it; after that, updates install themselves.`;
    $('install').textContent = i.canInstall ? 'Install and restart' : 'Open the release page';
    ['install', 'later', 'skip'].forEach((k) => { $(k).disabled = false; });
    $('prog').hidden = true;
    if (!dlg.open) dlg.showModal();
  }
  window.PSUpdate = { show };

  // found by the automatic check: show it now unless another window is open (then just the green button)
  api.onUpdateAvailable((i) => { info = i; btn.hidden = false; if (!document.querySelector('dialog[open]')) show(i); });
  api.onUpdateProgress(({ stage, pct, version }) => {
    if (version) $('title').textContent = `Installing version ${version}`;
    $('prog').hidden = false;
    $('prog').querySelector('.bar span').style.width = `${stage === 'download' ? pct : 100}%`;
    $('prog').querySelector('.label').textContent = stage === 'download' ? `Downloading\u2026 ${pct}%` : stage === 'unpack' ? 'Unpacking\u2026' : 'Restarting with the new version\u2026';
  });
  btn.onclick = () => info && show(info);
  $('later').onclick = () => dlg.close();
  $('skip').onclick = async () => { await api.updateSkip(info && info.latest).catch(() => {}); dlg.close(); btn.hidden = true; };
  $('install').onclick = async () => {
    if (!info) return;
    if (!info.canInstall) { window.open(info.page, '_blank'); return; }
    ['install', 'later', 'skip'].forEach((k) => { $(k).disabled = true; });
    try { await api.updateInstall(); }
    catch (e) {
      $('prog').hidden = true;
      $('note').textContent = `The update didn\u2019t install: ${e.message}`;
      ['install', 'later', 'skip'].forEach((k) => { $(k).disabled = false; });
    }
  };
  // a check made before this page loaded (e.g. the window opened from the tray later)
  api.updateSettings().then((u) => { if (u.info && u.info.available && !u.info.skipped) { info = u.info; btn.hidden = false; } }).catch(() => {});
})();
