// Changes to the page for the Docker / headless version only (ui/web-bridge.js sets window.PSWeb): what only the
// Windows app can do is hidden or explained. Nothing here runs in the Windows app.
(function () {
  'use strict';
  if (!window.PSWeb) return;
  const $ = (id) => document.getElementById(id);

  // "Start with this computer": the container's restart policy does that
  const startup = $('startup'); if (startup && startup.closest('label')) startup.closest('label').hidden = true;

  // Installing a screen over USB: the browser needs Web Serial, which it only gives secure pages
  if (!('serial' in navigator) || !window.isSecureContext) {
    const port = location.port || (location.protocol === 'https:' ? '443' : '80');
    const note = document.createElement('section');
    note.className = 'card'; note.id = 'dockerUsb'; note.style.border = '1px solid var(--amber)';
    note.innerHTML = '<h2>Installing a screen over USB</h2><p></p><p></p>';
    const [a, b] = note.querySelectorAll('p');
    a.textContent = `Installing a screen needs Chrome or Edge on the computer the screen is plugged into, with this page opened at http://localhost:${port} or over HTTPS. Browsers only allow USB (Web Serial) on secure pages, so it doesn't work from http://<server address>:${port}. localhost works on the machine running the container, or from another computer through a port forward (for example: ssh -L ${port}:localhost:${port} <server>). HTTPS works through a reverse proxy. Everything else on this page works from any browser.`;
    b.textContent = 'Or install the screen with the Printer Screens Windows app. A screen set up there connects to that app, not to this server.';
    const head = document.querySelector('#screens .ps-head');
    if (head) head.after(note);
    const setup = $('setup');
    if (setup) {
      const warn = document.createElement('p'); warn.className = 'warn';
      warn.textContent = 'This browser can\u2019t reach USB from this page (see "Installing a screen over USB" above). "Install" and "Only change Wi-Fi settings" won\u2019t work here.';
      const ol = setup.querySelector('ol'); if (ol) ol.before(warn);
    }
  }

  // Updates come as a new image, not from inside the app
  const fixUpdates = () => {
    const n = $('pmUpdNote'); if (!n || n.dataset.docker) return;
    n.dataset.docker = '1';
    const auto = $('pmAutoUpd'); if (auto && auto.closest('label')) auto.closest('label').hidden = true;
    const say = () => { const t = 'This is the Docker version. To update, pull the new image and recreate the container (see the Docker guide). Your printers and settings are kept in the data folder.'; if (n.textContent !== t) n.textContent = t; };
    say(); new MutationObserver(say).observe(n, { childList: true, characterData: true, subtree: true });
  };
  new MutationObserver(fixUpdates).observe(document.body, { childList: true, subtree: true });
  fixUpdates();
})();
