'use strict';
// Printer Screens without the Windows app around it: for Docker (Unraid, Proxmox, any Linux box). Plain Node 22.
// The screens connect to the screen server (lib/server.js, port 47865 by default) exactly as they do to the Windows app;
// the Print Monitor and the Screens tab are served as a web page (ui/, with ui/web-bridge.js standing in for preload.js).
//
// Environment:
//   PS_DATA            data folder (settings, log, monitor pictures); default /data
//   PS_WEB_PORT        the web page's port; default 8080
//   PS_WEB_HOST        the address the web page listens on; default all
//   PS_WEB_PASSWORD    if set, the web page asks for it (HTTP Basic auth; any user name, or PS_WEB_USER). Never asked on
//                      the screens' port.
//   PS_WEB_USER        the user name to go with PS_WEB_PASSWORD (optional)
//   PS_SCREEN_PORT     the screens' port, if it must differ from the saved one (47865 unless changed)
//   PS_ADVERTISE_HOST  the address screens should use to reach this server (needed with Docker bridge networking)
const http = require('node:http'); const fs = require('node:fs'); const path = require('node:path'); const crypto = require('node:crypto');
const { Readable } = require('node:stream');
const { createCore } = require('../lib/core');
const { lanAddresses, bestAddress } = require('../lib/store');
const { shrinkPool } = require('./shrink');

const ROOT = path.join(__dirname, '..');
const UI = path.join(ROOT, 'ui');
const VERSION = JSON.parse(fs.readFileSync(path.join(ROOT, 'package.json'), 'utf8')).version;
// the same types main.js serves from app://ps/
const MIME = { '.html': 'text/html; charset=utf-8', '.js': 'text/javascript; charset=utf-8', '.mjs': 'text/javascript; charset=utf-8', '.css': 'text/css; charset=utf-8', '.json': 'application/json', '.png': 'image/png', '.ico': 'image/x-icon', '.svg': 'image/svg+xml', '.woff2': 'font/woff2' };
const DOCKER_UPDATE = 'This is the Docker version: update by pulling the new image and recreating the container (see the Docker guide).';

// Values for the page: binary data (firmware, screen pictures) as { $b64 }, decoded again by ui/web-bridge.js
function encode(v) {
  if (v instanceof Uint8Array) return { $b64: Buffer.from(v.buffer, v.byteOffset, v.byteLength).toString('base64') };
  if (v instanceof ArrayBuffer) return { $b64: Buffer.from(v).toString('base64') };
  if (Array.isArray(v)) return v.map(encode);
  if (v && typeof v === 'object' && Object.getPrototypeOf(v) === Object.prototype) { const o = {}; for (const [k, x] of Object.entries(v)) o[k] = encode(x); return o; }
  return v;
}

async function readBody(req, max) {
  const chunks = []; let n = 0;
  for await (const c of req) { n += c.length; if (n > max) throw Object.assign(new Error('Too much data.'), { status: 413 }); chunks.push(c); }
  return Buffer.concat(chunks);
}

function send(res, status, body, headers = {}) {
  const b = Buffer.isBuffer(body) ? body : Buffer.from(typeof body === 'string' ? body : JSON.stringify(body));
  res.writeHead(status, { 'content-type': typeof body === 'string' ? 'text/plain; charset=utf-8' : 'application/json', 'content-length': b.length, 'cache-control': 'no-store', ...headers });
  res.end(b);
}

// a Node request as a web Request (for monitor/hub.js handle()), and a web Response back, both streamed
function toRequest(req, base) {
  const headers = new Headers();
  for (const [k, v] of Object.entries(req.headers)) if (v != null && !k.startsWith(':')) headers.set(k, Array.isArray(v) ? v.join(', ') : v);
  const body = req.method === 'GET' || req.method === 'HEAD' ? undefined : Readable.toWeb(req);
  return new Request(new URL(req.url, base), { method: req.method, headers, body, duplex: body ? 'half' : undefined });
}
async function sendResponse(res, r, head) {
  const headers = {};
  r.headers.forEach((v, k) => { headers[k] = v; });
  res.writeHead(r.status, headers);
  if (!r.body || head) { if (r.body) r.body.cancel().catch(() => {}); res.end(); return; }
  const stream = Readable.fromWeb(r.body);
  res.on('close', () => stream.destroy());
  stream.on('error', () => res.destroy());
  stream.pipe(res);
}

// options (all optional, else from the environment): { dataDir, webPort, webHost, password, user, screenPort, advertiseHost, console }
async function start(o = {}) {
  const env = process.env;
  const dataDir = o.dataDir || env.PS_DATA || '/data';
  const webPort = o.webPort != null ? Number(o.webPort) : Number(env.PS_WEB_PORT || 8080);
  const webHost = o.webHost || env.PS_WEB_HOST || undefined;
  const password = o.password != null ? o.password : env.PS_WEB_PASSWORD || '';
  const user = o.user != null ? o.user : env.PS_WEB_USER || '';
  const advertiseHost = (o.advertiseHost != null ? o.advertiseHost : env.PS_ADVERTISE_HOST || '').trim();
  const screenPort = o.screenPort != null ? Number(o.screenPort) : env.PS_SCREEN_PORT ? Number(env.PS_SCREEN_PORT) : null;

  // the data folder must be writable (a Docker volume created by root, for a container running as another user, isn't)
  try { fs.mkdirSync(dataDir, { recursive: true }); const t = path.join(dataDir, `.write-test-${process.pid}`); fs.writeFileSync(t, ''); fs.unlinkSync(t); }
  catch (e) { throw new Error(`the data folder ${dataDir} can't be written to (${e.code || e.message}). Give it to the user the container runs as (uid ${process.getuid ? process.getuid() : '?'}), for example: chown -R ${process.getuid ? process.getuid() : 1000}:${process.getgid ? process.getgid() : 1000} <folder on the host>`); }

  // with Docker's bridge networking the container only sees its own network; the address given is the LAN one
  const scanAddresses = () => {
    const lan = lanAddresses();
    if (!advertiseHost || !/^\d+\.\d+\.\d+\.\d+$/.test(advertiseHost) || lan.some((a) => a.address === advertiseHost)) return lan;
    return [{ address: advertiseHost, name: 'PS_ADVERTISE_HOST', netmask: '255.255.255.0', rank: 0 }, ...lan];
  };
  const shrink = shrinkPool();
  const core = createCore({
    dataDir, version: VERSION, platform: 'docker', fetchFn: fetch, shrink, console: o.console !== false,
    advertise: (p) => advertiseHost || bestAddress(p.ip || p.host),
    addresses: () => { const l = lanAddresses().map((a) => a.address); return advertiseHost ? [advertiseHost, ...l.filter((a) => a !== advertiseHost)] : l; },
    scanAddresses,
  });
  const { store, log } = core;
  if (screenPort != null && Number.isInteger(screenPort) && screenPort >= 0 && screenPort < 65536 && screenPort !== store.data.port) { store.data.port = screenPort; store.save(); }

  // what the Windows app offers on top of core.handlers, as the Docker version answers it
  const handlers = {
    ...core.handlers,
    'wifi-networks': () => [],
    'set-startup': () => {},
    'allow-firewall': () => {},
    'move-port': () => { throw new Error('In the Docker version the screens’ port is set with PS_SCREEN_PORT (and the container’s port mapping). Change it and restart the container.'); },
    'log-open': () => { throw new Error(`The log is printer-screens.log in the data folder (${dataDir}), and in the container’s log.`); },
    'update-check': () => { throw new Error(DOCKER_UPDATE); },
    'update-install': () => { throw new Error(DOCKER_UPDATE); },
    'update-skip': () => true,
    'update-auto': () => false,
    'update-settings': () => ({ version: VERSION, os: `Docker (${process.platform} ${require('node:os').release()}, ${process.arch})`, autoUpdate: false, lastCheck: 0, canInstall: false, supported: false, info: null, installing: false, docker: true }),
  };

  const expect = password ? crypto.createHash('sha256').update(`${user}\0${password}`).digest() : null;
  const authorized = (req) => {
    if (!expect) return true;
    const m = /^Basic\s+([A-Za-z0-9+/=]+)$/i.exec(req.headers.authorization || ''); if (!m) return false;
    const s = Buffer.from(m[1], 'base64').toString('utf8'), i = s.indexOf(':'); if (i < 0) return false;
    const got = crypto.createHash('sha256').update(`${user ? s.slice(0, i) : ''}\0${s.slice(i + 1)}`).digest();
    return crypto.timingSafeEqual(got, expect);
  };

  const live = new Set();
  const off = core.on((m) => { const line = `event: monitor\ndata: ${JSON.stringify(m)}\n\n`; for (const res of live) res.write(line); });
  const beat = setInterval(() => { for (const res of live) res.write(': ping\n\n'); }, 20000); beat.unref();

  const web = http.createServer(async (req, res) => {
    const head = req.method === 'HEAD';
    let u; try { u = new URL(req.url, 'http://ps'); } catch { return send(res, 400, 'Bad request'); }
    if (u.pathname === '/healthz') return send(res, 200, 'ok');
    if (!authorized(req)) return send(res, 401, 'Printer Screens needs its password.', { 'www-authenticate': 'Basic realm="Printer Screens", charset="UTF-8"' });
    // changes only from this page: a page on another site can't post here (it would send its own Origin)
    if (!['GET', 'HEAD'].includes(req.method)) {
      const origin = req.headers.origin;
      if (origin && origin !== 'null') { let host = ''; try { host = new URL(origin).host; } catch { /* bad */ } if (host !== req.headers.host) return send(res, 403, 'Not from this page.'); }
      else if (origin === 'null') return send(res, 403, 'Not from this page.');
    }
    try {
      if (u.pathname === '/' || u.pathname === '/index.html') { res.writeHead(302, { location: '/ui/index.html' }); return res.end(); }
      if (u.pathname.startsWith('/api/monitor/')) {
        const r = await core.monitor.hub.handle(toRequest(req, `http://${req.headers.host || 'ps'}`));
        return sendResponse(res, r, head);
      }
      if (u.pathname.startsWith('/api/ipc/')) {
        if (req.method !== 'POST') return send(res, 405, { ok: false, error: 'Use POST.' }, { allow: 'POST' });
        if (!/^application\/json\b/i.test(req.headers['content-type'] || '')) return send(res, 415, { ok: false, error: 'Send JSON.' });
        const name = decodeURIComponent(u.pathname.slice('/api/ipc/'.length));
        const fn = Object.prototype.hasOwnProperty.call(handlers, name) ? handlers[name] : null;
        if (!fn) return send(res, 404, { ok: false, error: `Unknown request: ${name}` });
        let args;
        try { const b = await readBody(req, 4e6); args = b.length ? JSON.parse(b.toString('utf8')) : []; } catch (e) { return send(res, e.status || 400, { ok: false, error: e.status ? e.message : 'That wasn’t JSON.' }); }
        if (!Array.isArray(args)) args = [args];
        try { return send(res, 200, { ok: true, value: encode(await fn(...args)) }); }
        catch (e) { return send(res, 200, { ok: false, error: String((e && e.message) || e) }); }
      }
      if (u.pathname === '/api/live') {
        res.writeHead(200, { 'content-type': 'text/event-stream; charset=utf-8', 'cache-control': 'no-store', 'x-accel-buffering': 'no', connection: 'keep-alive' });
        res.write('retry: 3000\n\n: hello\n\n');
        live.add(res); req.on('close', () => live.delete(res));
        return;
      }
      if (req.method !== 'GET' && !head) return send(res, 405, 'Not allowed', { allow: 'GET, HEAD' });
      // the page itself: only files under ui/, like main.js's app://ps/ handler
      let rel; try { rel = decodeURIComponent(u.pathname); } catch { return send(res, 404, 'Not found'); }
      const file = path.normalize(path.join(ROOT, rel));
      if (rel.includes('\0') || !file.startsWith(UI + path.sep)) return send(res, 404, 'Not found');
      let st; try { st = await fs.promises.stat(file); } catch { return send(res, 404, 'Not found'); }
      if (!st.isFile()) return send(res, 404, 'Not found');
      const type = MIME[path.extname(file).toLowerCase()] || 'application/octet-stream';
      res.writeHead(200, { 'content-type': type, 'content-length': st.size, 'cache-control': 'no-cache', 'x-content-type-options': 'nosniff', ...(type.startsWith('text/html') ? { 'content-security-policy': "frame-ancestors 'none'", 'x-frame-options': 'DENY' } : {}) });
      if (head) return res.end();
      fs.createReadStream(file).on('error', () => res.destroy()).pipe(res);
    } catch (e) {
      log.error('web:', e.message);
      if (!res.headersSent) send(res, 500, 'Something went wrong.'); else res.destroy();
    }
  });

  log.info(`Printer Screens ${VERSION} started (Docker / headless, Node ${process.version})`);
  core.start().catch((e) => log.error('start:', e.message));
  await core.listen(false);
  if (core.serverError) log.error(core.serverError);
  await new Promise((ok, bad) => { web.once('error', bad); web.listen(webPort, webHost, () => { web.off('error', bad); ok(); }); });
  const port = web.address().port;
  log.info(`web page on port ${port}${password ? ' (password set)' : ''}; screens on port ${store.data.port}${advertiseHost ? `, at ${advertiseHost}` : ''}`);

  let closed = false;
  const close = async () => {
    if (closed) return; closed = true;
    off(); clearInterval(beat);
    for (const res of live) res.end();
    live.clear();
    core.stop();
    await shrink.close();
    await new Promise((ok) => { web.close(() => ok()); web.closeAllConnections(); });
  };
  return { core, web, port, screenPort: core.server.http ? core.server.http.address().port : null, close, handlers, shrink };
}

module.exports = { start, encode };

if (require.main === module) {
  start().then((s) => {
    const stop = (sig) => { s.core.log.info(`${sig}: stopping`); s.close().finally(() => process.exit(0)); setTimeout(() => process.exit(0), 5000).unref(); };
    process.once('SIGTERM', () => stop('SIGTERM')); process.once('SIGINT', () => stop('SIGINT'));
  }).catch((e) => { console.error(`Printer Screens couldn't start: ${e.message}`); process.exit(1); });
}
