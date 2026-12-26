// The zoom badge: shows the zoom for a moment when it changes (Ctrl + / Ctrl - / Ctrl 0 or Ctrl + mouse wheel), with
// - and + buttons and the percentage to reset it. Each tab keeps its own zoom (main.js: zoomPerTab).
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
    @media (prefers-reduced-motion: reduce) { .zoomb { transition: none; } }`;
  document.head.appendChild(css);
  const b = document.createElement('div');
  b.className = 'zoomb'; b.setAttribute('role', 'status');
  b.innerHTML = '<button type="button" data-z="out" aria-label="Zoom out">\u2212</button><button type="button" class="pct" data-z="1" title="Reset to 100%"></button><button type="button" data-z="in" aria-label="Zoom in">+</button><span class="hint">this tab</span>';
  document.body.appendChild(b);
  let timer = null;
  const hideSoon = () => { clearTimeout(timer); timer = setTimeout(() => { if (!b.matches(':hover')) b.classList.remove('on'); else hideSoon(); }, 2500); };
  api.onZoom(({ factor }) => { b.querySelector('.pct').textContent = `${Math.round(factor * 100)}%`; b.classList.add('on'); hideSoon(); });
  b.addEventListener('click', (e) => { const z = e.target.closest('[data-z]'); if (z) api.zoom(z.dataset.z === '1' ? 1 : z.dataset.z).catch(() => {}); });
  b.addEventListener('mouseleave', hideSoon);
})();
