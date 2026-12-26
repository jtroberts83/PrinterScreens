'use strict';
// The main window's remembered place and the zoom of each tab, kept in config.json (store.data.window, store.data.zoom).

const ZOOM_MIN = 0.5, ZOOM_MAX = 2.5, ZOOM_STEP = 0.1;
const clampZoom = (z) => Math.round(Math.min(ZOOM_MAX, Math.max(ZOOM_MIN, Number(z) || 1)) * 100) / 100;

// Which tab a window URL shows: "all", "p/<printer id>", "stats", "screens", "settings", ... (the zoom is kept per tab)
function tabKey(url) {
  const hash = String(url || '').split('#')[1] || '';
  const parts = hash.replace(/^\/+/, '').split(/[/?]/).filter(Boolean);
  if (!parts.length) return 'all';
  if (parts[0] === 'p' && parts[1]) return `p/${parts[1].slice(0, 40)}`;
  return parts[0].slice(0, 40);
}

// The saved place, if it still fits on one of the screens there are now (a monitor may have been unplugged or moved):
// at least 120 x 80 px of the window must be inside a screen's work area, and the title bar must be reachable.
function restoreBounds(saved, workAreas, min = { width: 820, height: 600 }) {
  if (!saved || ![saved.x, saved.y, saved.width, saved.height].every(Number.isFinite)) return null;
  const b = { x: Math.round(saved.x), y: Math.round(saved.y), width: Math.max(min.width, Math.round(saved.width)), height: Math.max(min.height, Math.round(saved.height)) };
  const fits = (a) => {
    const w = Math.min(b.x + b.width, a.x + a.width) - Math.max(b.x, a.x), h = Math.min(b.y + b.height, a.y + a.height) - Math.max(b.y, a.y);
    return w >= 120 && h >= 80 && b.y >= a.y - 8 && b.y < a.y + a.height - 40;
  };
  const area = (workAreas || []).find(fits);
  if (!area) return null;
  // shrink to the screen if it got smaller
  b.width = Math.min(b.width, area.width); b.height = Math.min(b.height, area.height);
  return b;
}

module.exports = { ZOOM_MIN, ZOOM_MAX, ZOOM_STEP, clampZoom, tabKey, restoreBounds };
