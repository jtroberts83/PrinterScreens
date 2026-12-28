// Several printers on one screen: a card per printer ("cards"), or only their cameras with the progress on top
// ("video"; the app joins the cameras into one picture, lib/wall.js, whose cells() gives the same places as place()).
// Fonts are taken from labels that already exist, so they are right on every screen size.
#pragma once
#include <algorithm>
#include <cstring>
#include <string>
#include "esphome/components/json/json_util.h"
#include "lvgl.h"

namespace overview {

static constexpr int MAX = 4, GAP = 4;

struct Item { std::string id, name, state, text, left, ends; int pct{0}; bool cam{false}; };
inline Item items[MAX];
inline int count = 0;           // 0: this screen shows one printer, as usual
inline std::string view;        // cards, video or both
inline int tapped = -1;         // a card or picture was tapped; the 250 ms interval takes it from here

inline void read(JsonObject m) {
  count = 0;
  if (m.isNull()) return;
  view = m["v"] | "cards";
  JsonArray list = m["p"];
  for (JsonObject o : list) {
    if (count == MAX) break;
    Item &i = items[count++];
    i.id = o["i"] | ""; i.name = o["n"] | ""; i.state = o["s"] | ""; i.text = o["x"] | ""; i.left = o["t"] | ""; i.ends = o["e"] | "";
    i.pct = o["c"] | 0; i.cam = (o["k"] | 0) != 0;
  }
}

inline uint32_t color(const std::string &s) {
  if (s == "printing") return 0x3B82F6;
  if (s == "complete") return 0x22C55E;
  if (s == "paused") return 0xF59E0B;
  if (s == "error" || s == "offline") return 0xEF4444;
  return 0x8B98A5;
}

class Grid {
 public:
  explicit Grid(bool video) : video_(video) {}

  void build(lv_obj_t *parent, const lv_font_t *small, const lv_font_t *medium, const lv_font_t *large) {
    if (this->parent_ != nullptr) return;
    this->parent_ = parent;
    for (int i = 0; i < MAX; i++) {
      Tile &t = this->tiles_[i];
      t.box = plain(parent);
      lv_obj_add_flag(t.box, LV_OBJ_FLAG_CLICKABLE);
      lv_obj_add_event_cb(t.box, [](lv_event_t *e) { tapped = (int) (intptr_t) lv_event_get_user_data(e); }, LV_EVENT_CLICKED, (void *) (intptr_t) i);
      // video: a strip along the bottom of the picture; cards: the whole card
      t.area = plain(t.box);
      lv_obj_remove_flag(t.area, LV_OBJ_FLAG_CLICKABLE);
      lv_obj_set_style_bg_color(t.area, lv_color_hex(this->video_ ? 0x000000 : 0x151B23), 0);
      lv_obj_set_style_bg_opa(t.area, this->video_ ? LV_OPA_60 : LV_OPA_COVER, 0);
      if (!this->video_) lv_obj_set_style_radius(t.area, 16, 0);
      t.name = label(t.area, this->video_ ? small : medium, 0xFFFFFF);
      t.state = label(t.area, small, 0x8B98A5);
      t.pct = label(t.area, this->video_ ? medium : large, 0xFFFFFF);
      t.left = label(t.area, this->video_ ? small : medium, 0xFFFFFF);
      t.ends = label(t.area, small, 0x9AA7B4);
      t.none = label(t.box, small, 0x8B98A5);
      lv_label_set_text(t.none, "No camera picture");
      t.bar = lv_bar_create(t.area);
      lv_bar_set_range(t.bar, 0, 100);
      lv_obj_set_style_radius(t.bar, 4, 0);
      lv_obj_set_style_radius(t.bar, 4, LV_PART_INDICATOR);
      lv_obj_set_style_bg_color(t.bar, lv_color_hex(0x1F2833), 0);
      lv_obj_set_style_bg_opa(t.bar, LV_OPA_COVER, 0);
      lv_obj_set_style_bg_opa(t.bar, LV_OPA_COVER, LV_PART_INDICATOR);
    }
  }

  void update() {
    if (this->parent_ == nullptr) return;
    if (this->placed_ != count) this->place_();
    for (int i = 0; i < count; i++) {
      Tile &t = this->tiles_[i];
      const Item &d = items[i];
      lv_color_t c = lv_color_hex(color(d.state));
      bool busy = d.state == "printing" || d.state == "paused";
      text(t.name, d.name); text(t.state, d.text); text(t.left, d.left); text(t.ends, d.ends.empty() ? "" : "Ends " + d.ends);
      text(t.pct, busy || d.state == "complete" ? std::to_string(d.pct) + "%" : "");
      lv_obj_set_style_text_color(t.state, c, 0);
      lv_obj_set_style_bg_color(t.bar, c, LV_PART_INDICATOR);
      lv_bar_set_value(t.bar, busy || d.state == "complete" ? d.pct : 0, LV_ANIM_OFF);
      lv_obj_set_flag(t.none, LV_OBJ_FLAG_HIDDEN, !this->video_ || d.cam);
    }
  }

 protected:
  struct Tile { lv_obj_t *box, *area, *name, *state, *pct, *left, *ends, *none, *bar; };

  static lv_obj_t *plain(lv_obj_t *parent) {
    lv_obj_t *o = lv_obj_create(parent);
    lv_obj_remove_style_all(o);
    lv_obj_remove_flag(o, LV_OBJ_FLAG_SCROLLABLE);
    return o;
  }
  static lv_obj_t *label(lv_obj_t *parent, const lv_font_t *font, uint32_t c) {
    lv_obj_t *l = lv_label_create(parent);
    lv_obj_set_style_text_font(l, font, 0);
    lv_obj_set_style_text_color(l, lv_color_hex(c), 0);
    lv_label_set_text(l, "");
    return l;
  }
  static void text(lv_obj_t *l, const std::string &s) { if (s != lv_label_get_text(l)) lv_label_set_text(l, s.c_str()); }
  static int line(lv_obj_t *l) { return lv_font_get_line_height(lv_obj_get_style_text_font(l, LV_PART_MAIN)); }

  void place_() {
    this->placed_ = count;
    lv_obj_update_layout(this->parent_);                 // its size, so it is right on a turned screen too
    const int W = lv_obj_get_width(this->parent_), H = lv_obj_get_height(this->parent_);
    const int cols = count > 1 ? 2 : 1, rows = count > 2 ? 2 : 1;
    const int w = (W - GAP * (cols - 1)) / cols, h = (H - GAP * (rows - 1)) / rows;
    for (int i = 0; i < MAX; i++) {
      Tile &t = this->tiles_[i];
      lv_obj_set_flag(t.box, LV_OBJ_FLAG_HIDDEN, i >= count);
      if (i >= count) continue;
      lv_obj_set_pos(t.box, (i % cols) * (w + GAP), (i / cols) * (h + GAP));
      lv_obj_set_size(t.box, w, h);
      if (this->video_) this->strip_(t, w, h); else this->card_(t, w, h);
    }
  }
  static void one_line(lv_obj_t *l, int w) { lv_label_set_long_mode(l, LV_LABEL_LONG_MODE_DOTS); lv_obj_set_size(l, w, line(l)); }

  // name            45%
  // PRINTING  1h 25m left
  // ==========----------
  void strip_(Tile &t, int w, int h) {
    const int p = 10, a = line(t.name), b = line(t.pct), bar = 10, tall = p / 2 + std::max(a * 2 + 2, b) + p / 2 + bar + p;
    lv_obj_set_size(t.area, w, tall);
    lv_obj_align(t.area, LV_ALIGN_BOTTOM_MID, 0, 0);
    const int right = b * 2 + p;
    one_line(t.name, w - right - 2 * p);
    lv_obj_align(t.name, LV_ALIGN_TOP_LEFT, p, p / 2);
    lv_obj_align(t.state, LV_ALIGN_TOP_LEFT, p, p / 2 + a + 2);
    lv_obj_align(t.left, LV_ALIGN_TOP_LEFT, p + a * 6, p / 2 + a + 2);
    lv_obj_align(t.pct, LV_ALIGN_TOP_RIGHT, -p, p / 2 + 2);
    lv_obj_add_flag(t.ends, LV_OBJ_FLAG_HIDDEN);
    lv_obj_set_size(t.bar, w - 2 * p, bar);
    lv_obj_align(t.bar, LV_ALIGN_BOTTOM_MID, 0, -p);
    lv_obj_align(t.none, LV_ALIGN_TOP_MID, 0, std::max(0, (h - tall) / 2 - a / 2));
  }

  void card_(Tile &t, int w, int h) {
    const int m = 8, p = 18, cw = w - 2 * m, ch = h - 2 * m, a = line(t.name), s = line(t.state), b = line(t.pct), bar = 14;
    lv_obj_set_size(t.area, cw, ch);
    lv_obj_center(t.area);
    one_line(t.name, cw - 2 * p);
    lv_obj_align(t.name, LV_ALIGN_TOP_LEFT, p, p);
    lv_obj_align(t.state, LV_ALIGN_TOP_LEFT, p, p + a + 2);
    // what's left between the state and the bar: percent on the left, time on the right, both in the middle of it
    const int top = p + a + 2 + s, mid = top + (ch - p - bar - top) / 2;
    lv_obj_align(t.pct, LV_ALIGN_TOP_LEFT, p, mid - b / 2);
    lv_obj_align(t.left, LV_ALIGN_TOP_RIGHT, -p, mid - (a + s) / 2);
    lv_obj_align(t.ends, LV_ALIGN_TOP_RIGHT, -p, mid - (a + s) / 2 + a);
    lv_obj_set_size(t.bar, cw - 2 * p, bar);
    lv_obj_align(t.bar, LV_ALIGN_BOTTOM_MID, 0, -p);
  }

  bool video_;
  lv_obj_t *parent_{nullptr};
  int placed_{-1};
  Tile tiles_[MAX];
};

inline Grid cards{false}, video{true};

}  // namespace overview
