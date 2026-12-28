// For networks where the screen can't open connections to the computer (a separate IoT or guest network): the app
// connects to the screen (port 47866) and keeps a few connections waiting. The screen's own HTTP requests go to a relay
// on 127.0.0.1:47867, which passes each one through a waiting connection and keeps that for the next request (see
// lib/screen-link.js for why). App side: lib/screen-link.js, which also
// describes the login: both sides prove they know the screen's key before a connection is used.
// Only runs when setup gave the screen the server address reverse_link::URL.
#pragma once
#include <algorithm>
#include <cstring>
#include <string>
#include "esp_heap_caps.h"
#include "esp_random.h"
#include "esp_timer.h"
#include "esphome/components/sha256/sha256.h"
#include "esphome/core/hal.h"
#include "freertos/FreeRTOS.h"
#include "freertos/task.h"
#include "lwip/sockets.h"

#define PS_REVERSE_LINK

namespace reverse_link {

static constexpr const char *URL = "http://127.0.0.1:47867";
static constexpr uint16_t LINK_PORT = 47866, LOCAL_PORT = 47867;
static constexpr int MAX_CONNS = 8, MAX_HELLO = 3, MAX_PIPES = 5;
static constexpr size_t BUF = 4096;
static constexpr uint32_t HELLO_MS = 5000;
// A request from the screen waits this long for a connection to the computer, then is closed unsent: less than the
// screen's own 4 s timeout, so a request it has given up on (a pause, say) is never delivered later
static constexpr uint32_t QUEUE_MS = 2500;
static constexpr int MAX_QUEUED = 4;

inline std::string hex(const uint8_t *d, size_t n) {
  static const char *const H = "0123456789abcdef";
  std::string s;
  for (size_t i = 0; i < n; i++) { s += H[d[i] >> 4]; s += H[d[i] & 15]; }
  return s;
}

// HMAC-SHA256 as hex (the key is 32 characters, so never longer than a block)
inline std::string sign(const std::string &key, const std::string &msg) {
  uint8_t pad[64], inner[32], outer[32];
  auto fill = [&](uint8_t x) { for (size_t i = 0; i < 64; i++) pad[i] = (i < key.size() ? (uint8_t) key[i] : 0) ^ x; };
  {
    esphome::sha256::SHA256 h;
    fill(0x36); h.init(); h.add(pad, 64); h.add((const uint8_t *) msg.data(), msg.size()); h.calculate(); h.get_bytes(inner);
  }
  {
    esphome::sha256::SHA256 h;
    fill(0x5c); h.init(); h.add(pad, 64); h.add(inner, 32); h.calculate(); h.get_bytes(outer);
  }
  return hex(outer, 32);
}

inline bool same(const std::string &a, const std::string &b) {
  if (a.size() != b.size()) return false;
  uint8_t d = 0;
  for (size_t i = 0; i < a.size(); i++) d |= a[i] ^ b[i];
  return d == 0;
}

class Relay {
 public:
  Relay(const std::string &id, const std::string &key) : id_(id), key_(key) {}

  void run() {
    for (auto &p : this->pipes_) {
      for (auto &w : p.way) {
        w.buf = (uint8_t *) heap_caps_malloc(BUF, MALLOC_CAP_SPIRAM);
        if (w.buf == nullptr) return;
      }
    }
    int link = -1, local = -1;
    while (true) {
      if (link < 0) link = listen_on(INADDR_ANY, LINK_PORT);
      if (local < 0) local = listen_on(INADDR_LOOPBACK, LOCAL_PORT);
      if (link < 0 || local < 0) { vTaskDelay(pdMS_TO_TICKS(1000)); continue; }
      this->step_(link, local);
    }
  }

 protected:
  enum State : uint8_t { FREE, HELLO, WAITING };
  struct Conn { int fd{-1}; State state{FREE}; uint32_t since{0}; std::string nonce, line; };
  struct Way { uint8_t *buf{nullptr}; size_t len{0}, off{0}; bool eof{false}; };
  // Finds the end of the computer's answer: its Content-Length after the headers
  struct Answer {
    std::string head;
    bool body{false}, known{false};
    size_t left{0};
    void feed(const uint8_t *d, size_t n) {
      if (!this->body) {
        size_t had = this->head.size();
        this->head.append((const char *) d, n);
        size_t e = this->head.find("\r\n\r\n");
        if (e == std::string::npos) { if (this->head.size() > 2048) this->body = true; return; }     // not ours: never used again
        this->body = true;
        n -= e + 4 - had; this->head.resize(e + 2);
        for (auto &c : this->head) c = (char) tolower((unsigned char) c);
        size_t at = this->head.find("\r\ncontent-length:");
        this->known = at != std::string::npos;
        if (this->known) this->left = strtoul(this->head.c_str() + at + 17, nullptr, 10);
      }
      if (n > this->left) this->known = false; else this->left -= n;
    }
    bool complete() const { return this->body && this->known && this->left == 0; }
  };
  struct Pipe { int fd[2]{-1, -1}; Way way[2]; Answer answer; };      // way[i]: from fd[i] to the other one

  static int listen_on(uint32_t addr, uint16_t port) {
    int fd = socket(AF_INET, SOCK_STREAM, 0);
    if (fd < 0) return -1;
    int on = 1;
    setsockopt(fd, SOL_SOCKET, SO_REUSEADDR, &on, sizeof(on));
    sockaddr_in a = {};
    a.sin_family = AF_INET; a.sin_port = htons(port); a.sin_addr.s_addr = htonl(addr);
    if (bind(fd, (sockaddr *) &a, sizeof(a)) != 0 || listen(fd, 4) != 0) { close(fd); return -1; }
    fcntl(fd, F_SETFL, O_NONBLOCK);
    return fd;
  }
  static int accept_on(int from) {
    int fd = accept(from, nullptr, nullptr);
    if (fd < 0) return -1;
    fcntl(fd, F_SETFL, O_NONBLOCK);
    int on = 1, idle = 15, gap = 5, count = 3;         // notice a computer that went away without a word
    setsockopt(fd, IPPROTO_TCP, TCP_NODELAY, &on, sizeof(on));
    setsockopt(fd, SOL_SOCKET, SO_KEEPALIVE, &on, sizeof(on));
    setsockopt(fd, IPPROTO_TCP, TCP_KEEPIDLE, &idle, sizeof(idle));
    setsockopt(fd, IPPROTO_TCP, TCP_KEEPINTVL, &gap, sizeof(gap));
    setsockopt(fd, IPPROTO_TCP, TCP_KEEPCNT, &count, sizeof(count));
    return fd;
  }
  static bool say(int fd, const std::string &s) { return send(fd, s.data(), s.size(), MSG_DONTWAIT) == (int) s.size(); }
  static bool later(int e) { return e == EAGAIN || e == EWOULDBLOCK || e == EINTR; }

  static void drop(Conn &c) {
    if (c.fd >= 0) close(c.fd);
    c.fd = -1; c.state = FREE; c.line.clear(); c.nonce.clear();
  }
  static void drop(Pipe &p) {
    for (int i = 0; i < 2; i++) {
      if (p.fd[i] >= 0) close(p.fd[i]);
      p.fd[i] = -1; p.way[i].len = p.way[i].off = 0; p.way[i].eof = false;
    }
    p.answer = Answer();
  }
  // The request is over. After a whole answer the computer's connection waits for the next request; else it is closed.
  void finish_(Pipe &p) {
    const Way &q = p.way[0], &a = p.way[1];
    if (p.answer.complete() && q.off == q.len && a.off == a.len && !a.eof && this->count_(WAITING) < MAX_CONNS - MAX_HELLO) {
      Conn *c = this->oldest_(FREE);
      if (c != nullptr) { c->fd = p.fd[1]; c->state = WAITING; c->since = esphome::millis(); p.fd[1] = -1; }
    }
    drop(p);
  }
  int count_(State s) { int n = 0; for (auto &c : this->conns_) n += c.state == s; return n; }
  Conn *oldest_(State s) {
    Conn *o = nullptr;
    for (auto &c : this->conns_) if (c.state == s && (o == nullptr || (int32_t) (c.since - o->since) < 0)) o = &c;
    return o;
  }
  Pipe *free_pipe_() { for (auto &p : this->pipes_) if (p.fd[0] < 0) return &p; return nullptr; }

  void greet_(int fd) {
    // Strangers can only push out other strangers, never a connection that has logged in
    if (this->count_(HELLO) >= MAX_HELLO) drop(*this->oldest_(HELLO));
    Conn *c = this->oldest_(FREE);
    if (c == nullptr) { close(fd); return; }
    uint8_t r[16];
    esp_fill_random(r, sizeof(r));
    // also mix in the time and a count, in case the random source is weak on this chip before the radio is up
    static uint32_t count = 0; uint64_t t = (uint64_t) esp_timer_get_time() ^ ((uint64_t) ++count << 40);
    for (int i = 0; i < 8; i++) r[i] ^= (uint8_t) (t >> (8 * i));
    c->fd = fd; c->state = HELLO; c->since = esphome::millis(); c->nonce = hex(r, 16); c->line.clear();
    if (!say(fd, "PSLINK1 " + c->nonce + "\n")) drop(*c);
  }

  void hear_(Conn &c) {
    char b[128];
    int n = recv(c.fd, b, sizeof(b), MSG_DONTWAIT);
    if (n < 0 && later(errno)) return;
    if (n <= 0 || c.state == WAITING) { drop(c); return; }   // the computer never speaks first on a waiting connection
    c.line.append(b, n);
    size_t e = c.line.find('\n');
    if (e == std::string::npos) { if (c.line.size() > 120) drop(c); return; }
    // <32 hex> <64 hex>
    if (e != 97 || c.line.size() != 98 || c.line[32] != ' ') { drop(c); return; }
    std::string tail = "|" + this->id_ + "|" + c.nonce + "|" + c.line.substr(0, 32);
    if (!same(c.line.substr(33, 64), sign(this->key_, "app" + tail))) { drop(c); return; }
    if (this->count_(WAITING) >= MAX_CONNS - MAX_HELLO) drop(*this->oldest_(WAITING));
    if (!say(c.fd, sign(this->key_, "screen" + tail) + "\n")) { drop(c); return; }
    c.state = WAITING; c.since = esphome::millis(); c.line.clear();
  }

  // Moves what can be moved without waiting; false when the request is over
  static bool move(Pipe &p, fd_set *rd, fd_set *wr) {
    for (int i = 0; i < 2; i++) {
      Way &w = p.way[i];
      if (w.off == w.len && !w.eof && FD_ISSET(p.fd[i], rd)) {
        int n = recv(p.fd[i], w.buf, BUF, MSG_DONTWAIT);
        if (n > 0) { w.len = n; w.off = 0; if (i == 1) p.answer.feed(w.buf, n); }
        else if (n == 0 || !later(errno)) w.eof = true;
      }
      if (w.off < w.len) {
        int n = send(p.fd[1 - i], w.buf + w.off, w.len - w.off, MSG_DONTWAIT);
        if (n > 0) w.off += n;
        else if (n < 0 && !later(errno)) return false;
      }
      if (w.eof && w.off == w.len) return false;
    }
    return !(p.answer.complete() && p.way[1].off == p.way[1].len);
  }

  void step_(int link, int local) {
    fd_set rd, wr;
    FD_ZERO(&rd); FD_ZERO(&wr);
    int top = link;
    auto watch = [&](int fd, fd_set *s) { FD_SET(fd, s); top = std::max(top, fd); };
    watch(link, &rd);
    // The screen's requests are taken at once and wait in queued_ (at most QUEUE_MS) for a connection to put them on
    watch(local, &rd);
    for (auto &c : this->conns_) if (c.state != FREE) watch(c.fd, &rd);
    for (auto &p : this->pipes_) {
      if (p.fd[0] < 0) continue;
      for (int i = 0; i < 2; i++) {
        if (p.way[i].off < p.way[i].len) watch(p.fd[1 - i], &wr);
        else if (!p.way[i].eof) watch(p.fd[i], &rd);
      }
    }
    timeval t = {1, 0};
    if (this->queued_count_()) { t.tv_sec = 0; t.tv_usec = 100000; }
    int n = select(top + 1, &rd, &wr, nullptr, &t);
    if (n < 0) { vTaskDelay(pdMS_TO_TICKS(50)); return; }
    if (n > 0) {
      for (auto &p : this->pipes_) if (p.fd[0] >= 0 && !move(p, &rd, &wr)) this->finish_(p);
      for (auto &c : this->conns_) if (c.state != FREE && FD_ISSET(c.fd, &rd)) this->hear_(c);
      if (FD_ISSET(local, &rd)) {
        int fd = accept_on(local);
        if (fd < 0) vTaskDelay(pdMS_TO_TICKS(50));     // e.g. out of sockets: don't spin on a queue that stays ready
        else {
          Queued *q = nullptr;
          for (auto &x : this->queued_) if (x.fd < 0) { q = &x; break; }
          if (q == nullptr) close(fd); else { q->fd = fd; q->since = esphome::millis(); }
        }
      }
      if (FD_ISSET(link, &rd)) { int fd = accept_on(link); if (fd >= 0) this->greet_(fd); else vTaskDelay(pdMS_TO_TICKS(50)); }
    }
    // Queued requests, oldest first: onto a waiting connection, or closed unsent once too old
    for (;;) {
      Queued *q = nullptr;
      for (auto &x : this->queued_) if (x.fd >= 0 && (q == nullptr || (int32_t) (x.since - q->since) < 0)) q = &x;
      if (q == nullptr) break;
      if (esphome::millis() - q->since > QUEUE_MS) { close(q->fd); q->fd = -1; continue; }
      Conn *c = this->oldest_(WAITING);
      Pipe *p = this->free_pipe_();
      if (c == nullptr || p == nullptr) break;
      p->fd[0] = q->fd; p->fd[1] = c->fd; q->fd = -1; c->fd = -1; drop(*c);
    }
    for (auto &c : this->conns_) if (c.state == HELLO && esphome::millis() - c.since > HELLO_MS) drop(c);
  }

  struct Queued { int fd{-1}; uint32_t since{0}; };
  int queued_count_() { int n = 0; for (auto &x : this->queued_) n += x.fd >= 0; return n; }

  std::string id_, key_;
  Queued queued_[MAX_QUEUED];
  Conn conns_[MAX_CONNS];
  Pipe pipes_[MAX_PIPES];
};

// Call once there is a network; later calls do nothing
inline void start(const std::string &id, const std::string &key) {
  static Relay *relay = nullptr;
  if (relay != nullptr || key.empty() || key.size() > 64) return;
  relay = new Relay(id, key);
  xTaskCreate([](void *r) { static_cast<Relay *>(r)->run(); vTaskDelete(nullptr); }, "ps_link", 6144, relay, 5, nullptr);
}

}  // namespace reverse_link
