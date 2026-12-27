// Help & feedback: links to the GitHub issue forms (.github/ISSUE_TEMPLATE), with the app version and Windows version
// filled in (and, from an error message, the error). Nothing is sent: the person sees the form in their browser and
// decides what to post. Shown in many places on purpose (top bar on every tab, Screens tab, Settings, tray menu, and
// next to every error), so problems, missing screens and ideas get reported.
(function () {
  'use strict';
  const REPO = 'https://github.com/jtroberts83/PrinterScreens';
  const FORMS = { bug: 'bug_report.yml', screen: 'screen_request.yml', feature: 'feature_request.yml', question: 'question.yml' };
  const ITEMS = [['bug', 'Report a problem', 'Something not working, or an error'], ['screen', 'Request a screen', 'Your touchscreen isn\u2019t in the list'],
    ['feature', 'Suggest a feature', 'An idea to make it better'], ['question', 'Ask a question', 'How do I\u2026?']];
  let facts = {};
  if (window.advisor && window.advisor.updateSettings) window.advisor.updateSettings().then((u) => { facts = { version: u.version, windows: u.os || '' }; }).catch(() => {});

  // what goes into a public GitHub issue never carries keys, passwords, user names or full addresses (as lib/log.js clean)
  const clean = (t) => String(t)
    .replace(/\b((?:api[_-]?key|token|password|pass|key|k)\s*[=:]\s*)([^\s&,;]+)/gi, '$1[hidden]')
    .replace(/\b[A-Fa-f0-9]{32,}\b/g, '[hidden]')
    .replace(/([A-Za-z]:[\\/]+Users[\\/]+)[^\\/\s]+/gi, '$1<user>')
    .replace(/[A-Za-z0-9._%+-]+@[A-Za-z0-9.-]+\.[A-Za-z]{2,}/g, '<email>')
    .replace(/\b(\d{1,3})\.(\d{1,3})\.\d{1,3}\.(\d{1,3})\b/g, (m, a, b, d) => ((+a === 192 && +b === 168) || +a === 10 || (+a === 172 && +b >= 16 && +b <= 31) ? `${a}.${b}.x.${d}` : '<ip>'));
  function url(kind, extra = {}) {
    const q = new URLSearchParams({ template: FORMS[kind] || FORMS.bug });
    if (facts.version) q.set('version', facts.version);
    if (kind === 'bug' && facts.windows) q.set('windows', facts.windows);
    for (const [k, v] of Object.entries(extra)) if (v) q.set(k, clean(v).slice(0, 1500));
    return `${REPO}/issues/new?${q}`;
  }
  const open = (kind, extra) => window.open(url(kind, extra), '_blank');

  const css = document.createElement('style');
  css.textContent = `
    .fbwrap { position: relative; margin-left: auto; margin-right: 12px; }
    .topbar .updbtn { margin-left: 0 !important; }
    .fbbtn { background: transparent; border: 1px solid var(--line2, #2a3443); color: var(--text, #e5e7eb); border-radius: 999px; padding: 6px 14px; font: inherit; font-size: 13px; font-weight: 600; cursor: pointer; display: inline-flex; gap: 6px; align-items: center; }
    .fbbtn:hover, .fbbtn[aria-expanded="true"] { background: #1e293b; border-color: #3b82f6; }
    .fbmenu { position: absolute; right: 0; top: calc(100% + 8px); z-index: 50; min-width: 270px; background: #151b27; border: 1px solid var(--line2, #2a3443); border-radius: 14px; padding: 6px; box-shadow: 0 16px 40px rgba(0,0,0,.5); }
    .fbmenu a { display: block; padding: 9px 12px; border-radius: 10px; color: var(--text, #e5e7eb); text-decoration: none; }
    .fbmenu a:hover, .fbmenu a:focus-visible { background: #1e293b; outline: none; }
    .fbmenu b { display: block; font-size: 14px; } .fbmenu span { display: block; font-size: 12px; color: var(--muted, #8b98a5); }
    .fbmenu .fbnote { padding: 8px 12px 4px; font-size: 11.5px; color: var(--muted, #8b98a5); border-top: 1px solid var(--line2, #2a3443); margin-top: 4px; }
    .fbrep { display: inline-block; margin-left: 10px; font-size: 13px; font-weight: 600; color: #93c5fd; }
    .fbrow { display: flex; flex-wrap: wrap; gap: 8px 16px; align-items: center; margin: 4px 0 18px; font-size: 14px; color: var(--muted, #8b98a5); }
    .fbrow a { color: #93c5fd; font-weight: 600; }`;
  document.head.appendChild(css);

  // the top bar: a Feedback button with the four forms, on every tab
  const conn = document.getElementById('conn');
  if (conn) {
    const wrap = document.createElement('div'); wrap.className = 'fbwrap';
    wrap.innerHTML = `<button type="button" class="fbbtn" aria-haspopup="menu" aria-expanded="false" title="Report a problem, request a screen or suggest a feature">\u{1F4AC} Feedback</button>
      <div class="fbmenu" role="menu" hidden>${ITEMS.map(([k, t, s]) => `<a href="#" role="menuitem" data-help="${k}"><b>${t}</b><span>${s}</span></a>`).join('')}
      <div class="fbnote">Opens a short form on GitHub with your app version filled in.</div></div>`;
    conn.parentNode.insertBefore(wrap, document.querySelector('.topbar .updbtn') || conn);
    const btn = wrap.querySelector('.fbbtn'), menu = wrap.querySelector('.fbmenu');
    const set = (on) => { menu.hidden = !on; btn.setAttribute('aria-expanded', String(on)); if (on) menu.querySelector('a').focus(); };
    btn.addEventListener('click', () => set(menu.hidden));
    document.addEventListener('click', (e) => { if (!wrap.contains(e.target)) set(false); });
    wrap.addEventListener('keydown', (e) => { if (e.key === 'Escape') { set(false); btn.focus(); } });
    menu.addEventListener('click', () => set(false));
  }

  // the Screens tab: a row under its heading
  const head = document.querySelector('#screens .ps-head');
  if (head) {
    const row = document.createElement('div'); row.className = 'fbrow';
    row.innerHTML = 'Something wrong, or your screen isn\u2019t listed? <a href="#" data-help="bug">Report a problem</a> <a href="#" data-help="screen">Request a screen</a> <a href="#" data-help="feature">Suggest a feature</a>';
    head.after(row);
  }

  // any link with data-help="bug|screen|feature|question" opens that form; data-error / data-where prefill the bug form
  document.addEventListener('click', (e) => {
    const a = e.target.closest('[data-help]');
    if (!a) return;
    e.preventDefault();
    open(a.dataset.help, a.dataset.help === 'bug' ? { what: a.dataset.error ? `I got this error:\n\n${a.dataset.error}\n\n` : '' } : {});
  });

  // next to every error message: "Report this problem", with the error text in the form
  const ERR = '#screens .msg.err, .pmstatus.bad, .upd [data-k="note"]';
  function tag() {
    for (const el of document.querySelectorAll(ERR)) {
      const text = (el.textContent || '').trim();
      const isErr = !!text && (!el.matches('.upd [data-k="note"]') || /didn\u2019t install|didn't install/.test(text));
      let rep = el.nextElementSibling && el.nextElementSibling.classList.contains('fbrep') ? el.nextElementSibling : null;
      if (!isErr) { if (rep) rep.remove(); continue; }
      if (!rep) { rep = document.createElement('a'); rep.href = '#'; rep.className = 'fbrep'; rep.dataset.help = 'bug'; rep.textContent = 'Report this problem'; el.after(rep); }
      rep.dataset.error = text.replace(/\s*Report this problem\s*$/, '');
    }
    // error messages that stopped being errors (class changed) lose their link
    for (const rep of document.querySelectorAll('.fbrep')) { const p = rep.previousElementSibling; if (!p || !p.matches(ERR) || !(p.textContent || '').trim()) rep.remove(); }
  }
  let pending = false;
  new MutationObserver(() => { if (!pending) { pending = true; requestAnimationFrame(() => { pending = false; tag(); }); } })
    .observe(document.body, { subtree: true, childList: true, characterData: true, attributes: true, attributeFilter: ['class'] });

  window.PSHelp = { url, open, REPO };
})();
