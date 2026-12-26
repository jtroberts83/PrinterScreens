// Zoom of the tab's content (not the tab bar): main.js (zoomPerTab) keeps a zoom per tab and sends it here; this page
// applies it with CSS zoom to the content (#app, and #screens for the Screens tab), catches Ctrl + mouse wheel, and
// shows a badge for a moment when the zoom changes, with - and + buttons and the percentage to reset it.
(function () {
  'use strict';
  const api = window.advisor;
  if (!api || !api.onZoom) return;
  const css = document.createElement('style');
  css.textContent = `
    .zoomb { position: fixed; right: 18px; bottom: 18px; z-index: 60; display: flex; align-items: center; gap: 4px; padding: 6px;
      background: #151b27; border: 1px solid var(--line2, #2a3443); border-radius: 999px; box-shadow: 0 10px 30px rgba(0,0,0,.45);
      opacity: 0; transform: translateY(8px); transition: opacity .2s, transform .2s; pointer-events: none; font-size: 14px; }
    .zoomb.on { opacity: 1; transform: none; pointer-events: auto; }
    .zoomb button { background: transparent; border: 0; color: var(--text, #e5e7eb); font: inherit; cursor: pointer; border-radius: 999px; min-width: 34px; height: 34px; padding: 0 10px; }
    .zoomb button:hover { background: #1e293b; }
    .zoomb .pct { font-weight: 700; min-width: 64px; }
    .zoomb .hint { color: var(--muted, #8b98a5); font-size: 12px; padding: 0 8px 0 4px; }
    @media (prefers-reduced-motion: reduce) { .zoomb { transition: none; } }
    .nav.compact { gap: 2px; } .nav.compact a { padding: 6px 8px; gap: 5px; font-size: 13px; }
    .nav.wrap { flex-wrap: wrap; overflow: visible; row-gap: 4px; }`;
  document.head.appendChild(css);
  const b = document.createElement('div');
  b.className = 'zoomb'; b.setAttribute('role', 'status');
  b.innerHTML = '<button type="button" data-z="out" aria-label="Zoom out">\u2212</button><button type="button" class="pct" data-z="1" title="Reset to 100%"></button><button type="button" data-z="in" aria-label="Zoom in">+</button><span class="hint">this tab</span>';
  document.body.appendChild(b);
  let timer = null;
  const hideSoon = () => { clearTimeout(timer); timer = setTimeout(() => { if (!b.matches(':hover')) b.classList.remove('on'); else hideSoon(); }, 2500); };
  const apply = (factor) => { for (const id of ['app', 'screens']) { const el = document.getElementById(id); if (el) el.style.zoom = factor === 1 ? '' : String(factor); } };
  api.onZoom(({ factor }) => { apply(factor); b.querySelector('.pct').textContent = `${Math.round(factor * 100)}%`; b.classList.add('on'); hideSoon(); });
  if (api.onZoomApply) api.onZoomApply(({ factor }) => apply(factor));
  // The tab bar always fits: with many printers (or a narrow window) the tabs first get compact, then wrap onto a
  // second row, instead of running off the side of the window.
  const nav = document.getElementById('nav');
  if (nav) {
    const over = () => nav.scrollWidth > nav.clientWidth + 1;
    let busy = false;
    const fit = () => {
      if (busy) return; busy = true;
      nav.classList.remove('compact', 'wrap');
      if (over()) { nav.classList.add('compact'); if (over()) nav.classList.add('wrap'); }
      requestAnimationFrame(() => { busy = false; });
    };
    new ResizeObserver(fit).observe(nav.parentElement);
    new MutationObserver(fit).observe(nav, { childList: true, subtree: true, characterData: true });
    fit();
  }
  // Ctrl + mouse wheel zooms the content (and not the whole window)
  let last = 0;
  window.addEventListener('wheel', (e) => {
    if (!e.ctrlKey) return;
    e.preventDefault();
    const now = Date.now(); if (now - last < 90 || !e.deltaY) return; last = now;
    api.zoom(e.deltaY < 0 ? 'in' : 'out').catch(() => {});
  }, { passive: false });
  b.addEventListener('click', (e) => { const z = e.target.closest('[data-z]'); if (z) api.zoom(z.dataset.z === '1' ? 1 : z.dataset.z).catch(() => {}); });
  b.addEventListener('mouseleave', hideSoon);
})();
