'use strict';
// For screens that can't open connections to this computer (a separate IoT or guest network): the app connects to the
// screen instead and keeps a few connections open there. The screen sends its usual requests back through them, one after
// another, and they are answered by the normal screen server (lib/server.js). Firmware side: firmware-source/reverse_link.h.
//
// Each connection starts with both sides proving they know the screen's key, without sending it:
//   screen: PSLINK1 <nonce s>
//   app:    <nonce a> <HMAC-SHA256(key, "app|id|s|a")>
//   screen: <HMAC-SHA256(key, "screen|id|s|a")>
// After that the connection carries HTTP requests from the screen until either side goes away. (Plain HTTP, as without the
// link.) Connections are used again on purpose: with a new one per request, a router that still remembered the old one from
// the same port number dropped the new one, and the screen stalled for seconds at a time.
const net = require('node:net'); const crypto = require('node:crypto');

const LINK_PORT = 47866;                       // the screen listens here
const LINK_URL = 'http://127.0.0.1:47867';     // the server address a linked screen is given: its own relay
const HELLO_MS = 3000;
const MAX_OPENING = 2;                         // logins at once; the screen takes 3 (MAX_HELLO) and drops the oldest beyond that

const sign = (key, who, id, s, a) => crypto.createHmac('sha256', key).update(`${who}|${id}|${s}|${a}`).digest('hex');
const same = (x, y) => { const a = Buffer.from(String(x)), b = Buffer.from(String(y)); return a.length === b.length && crypto.timingSafeEqual(a, b); };

class ScreenLink {
  // serve(socket): answers the HTTP requests that arrive on it (ScreenServer.serve). No local port is involved.
  constructor({ host, id, key, serve, port = LINK_PORT, idle = 4, retryMs = 1000, helloMs = HELLO_MS, log }) {
    Object.assign(this, { host, id, key, serve, port, idle, retryMs, helloMs, log: log || { debug() {}, info() {}, error() {} } });
    this.sockets = new Set(); this.waiting = new Set(); this.opening = 0; this.quick = 0; this.fails = 0; this.error = ''; this.stopped = true; this.timer = null;
  }
  get connected() { return this.waiting.size > 0; }
  start() { this.stopped = false; this.fill(); }
  stop() { this.stopped = true; clearTimeout(this.timer); this.timer = null; for (const s of this.sockets) s.destroy(); }

  // Keep enough connections waiting; while the screen can't be reached, one try at a time and less often
  fill() {
    if (this.stopped || this.timer) return;
    const want = this.error ? 1 : this.idle;
    while (this.opening < MAX_OPENING && this.waiting.size + this.opening < want) this.open();
  }
  failed(why) {
    if (this.stopped) return;
    // one lost connection while others work: just open another
    if (this.waiting.size && !this.error) { this.log.debug(`screen link ${this.host}: one connection: ${why}`); if (!this.timer) { this.timer = setTimeout(() => { this.timer = null; this.fill(); }, 50); this.timer.unref?.(); } return; }
    if (why !== this.error) this.log.info(`screen link ${this.host}: ${why}`);
    this.error = why; this.fails++;
    if (!this.timer) { this.timer = setTimeout(() => { this.timer = null; this.fill(); }, Math.min(10000, this.retryMs * 2 ** Math.min(5, this.fails - 1))); this.timer.unref?.(); }
  }

  open() {
    this.opening++;
    const s = net.connect({ host: this.host, port: this.port }); this.sockets.add(s);
    let buf = Buffer.alloc(0), step = 0, want = '', settled = false, loggedIn = 0, readAtLogin = 0;
    const settle = (why) => { if (settled) return; settled = true; clearTimeout(hello); this.opening--; if (why) { s.destroy(); this.failed(why); } };
    const hello = setTimeout(() => settle('the screen didn’t answer'), this.helloMs); hello.unref?.();
    s.setNoDelay(true); s.setKeepAlive(true, 15000);
    s.on('error', (e) => settle(`can’t reach the screen (${e.code || e.message})`));
    s.on('close', () => {
      this.sockets.delete(s); settle('the screen closed the connection');
      if (!this.waiting.delete(s)) return;
      // closed unused soon after logging in (the screen keeps only a few, e.g. two apps linked to one screen): back off, don't loop
      if (Date.now() - loggedIn < 3000 && s.bytesRead === readAtLogin) { this.quick++; if (!this.stopped && !this.timer) { this.timer = setTimeout(() => { this.timer = null; this.fill(); }, Math.min(10000, 250 * 2 ** Math.min(6, this.quick))); this.timer.unref?.(); } return; }
      this.quick = 0; this.fill();
    });
    const onData = (d) => {
      buf = Buffer.concat([buf, d]);
      for (;;) {
        const n = buf.indexOf(10);
        if (n < 0) { if (buf.length > 200) settle('that address isn’t a screen'); return; }
        const line = buf.subarray(0, n).toString('latin1').trim(); buf = buf.subarray(n + 1);
        if (step === 0) {
          const m = /^PSLINK1 ([0-9a-f]{32})$/.exec(line); if (!m) return settle('that address isn’t a screen');
          const a = crypto.randomBytes(16).toString('hex'); want = sign(this.key, 'screen', this.id, m[1], a);
          s.write(`${a} ${sign(this.key, 'app', this.id, m[1], a)}\n`); step = 1;
        } else {
          if (!same(line, want)) return settle('the screen has a different key: set it up again');
          step = 2; settle(); this.waiting.add(s); loggedIn = Date.now(); readAtLogin = s.bytesRead;
          if (this.error || !this.fails) this.log.info(`screen link ${this.host}: connected`);
          this.error = ''; this.fails = 1;
          s.pause(); s.off('data', onData); if (buf.length) s.unshift(buf);
          this.serve(s); this.fill(); return;
        }
      }
    };
    s.on('data', onData);
  }
}

module.exports = { ScreenLink, sign, LINK_PORT, LINK_URL };
