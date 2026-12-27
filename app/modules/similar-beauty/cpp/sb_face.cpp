#include "sb_face.h"
#include <algorithm>
#include <string.h>

namespace sb {
std::vector<Box> decode_faces(const float *reg, const float *score, float cx, float cy, float side) {
  std::vector<Box> all;
  int a = 0;
  // Anchors: 16 x 16 cells with 2 each, then 8 x 8 with 6 each, all of size 1 (MediaPipe's short range model).
  const int grid[2] = {16, 8}, per[2] = {2, 6};
  for (int l = 0; l < 2; l++)
    for (int y = 0; y < grid[l]; y++)
      for (int x = 0; x < grid[l]; x++)
        for (int k = 0; k < per[l]; k++, a++) {
          float s = 1 / (1 + expf(-clampf(score[a], -100, 100)));
          if (s < 0.5f) continue;
          const float *r = reg + a * 16;
          float ax = (x + 0.5f) / grid[l], ay = (y + 0.5f) / grid[l];
          auto px = [&](float v) { return cx + (v / 128 + ax - 0.5f) * side; };
          auto py = [&](float v) { return cy + (v / 128 + ay - 0.5f) * side; };
          Box b;
          b.score = s;
          b.x0 = px(r[0] - r[2] / 2); b.x1 = px(r[0] + r[2] / 2);
          b.y0 = py(r[1] - r[3] / 2); b.y1 = py(r[1] + r[3] / 2);
          b.rightEye = {px(r[4]), py(r[5])};
          b.leftEye = {px(r[6]), py(r[7])};
          all.push_back(b);
        }
  std::sort(all.begin(), all.end(), [](const Box &p, const Box &q) { return p.score > q.score; });
  // Boxes over the same face are averaged by their score.
  std::vector<Box> out;
  std::vector<char> gone(all.size(), 0);
  for (size_t i = 0; i < all.size() && out.size() < SB_MAX_FACES; i++) {
    if (gone[i]) continue;
    Box m{}; float w = 0;
    for (size_t j = i; j < all.size(); j++) {
      if (gone[j]) continue;
      const Box &p = all[i], &q = all[j];
      float iw = std::min(p.x1, q.x1) - std::max(p.x0, q.x0), ih = std::min(p.y1, q.y1) - std::max(p.y0, q.y0);
      float in = iw > 0 && ih > 0 ? iw * ih : 0;
      float un = (p.x1 - p.x0) * (p.y1 - p.y0) + (q.x1 - q.x0) * (q.y1 - q.y0) - in;
      if (j != i && in / un < 0.3f) continue;
      gone[j] = 1;
      float k = q.score;
      w += k;
      m.x0 += q.x0 * k; m.x1 += q.x1 * k; m.y0 += q.y0 * k; m.y1 += q.y1 * k;
      m.rightEye = m.rightEye + q.rightEye * k; m.leftEye = m.leftEye + q.leftEye * k;
    }
    m.score = all[i].score;
    m.x0 /= w; m.x1 /= w; m.y0 /= w; m.y1 /= w;
    m.rightEye = m.rightEye * (1 / w); m.leftEye = m.leftEye * (1 / w);
    out.push_back(m);
  }
  return out;
}

Roi roi_of(const Box &b) {
  P2 d = b.leftEye - b.rightEye;
  float s = std::max(b.x1 - b.x0, b.y1 - b.y0);
  return {(b.x0 + b.x1) / 2, (b.y0 + b.y1) / 2, s * 1.5f, atan2f(d.y, d.x)};
}

Roi roi_of(const P3 *p) {
  float a = atan2f(p[263].y - p[33].y, p[263].x - p[33].x), c = cosf(a), s = sinf(a);
  float x0 = 1e9f, x1 = -1e9f, y0 = 1e9f, y1 = -1e9f;
  for (int i = 0; i < 468; i++) {
    float x = p[i].x * c + p[i].y * s, y = -p[i].x * s + p[i].y * c;
    x0 = std::min(x0, x); x1 = std::max(x1, x); y0 = std::min(y0, y); y1 = std::max(y1, y);
  }
  float mx = (x0 + x1) / 2, my = (y0 + y1) / 2;
  return {mx * c - my * s, mx * s + my * c, std::max(x1 - x0, y1 - y0) * 1.5f, a};
}

static P2 xy(const P3 &p) { return {p.x, p.y}; }

Frame3 frame_of(const P3 *p) {
  Frame3 f;
  P2 r = (xy(p[33]) + xy(p[133])) * 0.5f, l = (xy(p[362]) + xy(p[263])) * 0.5f;
  // Upright by the eyes and by the forehead-chin line together: on a turned head the eyes' line is short.
  P2 e = l - r, d = xy(p[152]) - xy(p[10]);
  P2 x = e * 1.6f + P2{d.y, -d.x};
  float n = std::max(1e-3f, len(x));
  f.ex = x * (1 / n);
  f.ey = {-f.ex.y, f.ex.x};
  f.o = (r + l) * 0.5f;
  // A turned head is narrower on the picture, a nodding one shorter: the larger of the two sizes is the face's.
  f.w = std::max(len(xy(p[454]) - xy(p[234])), 0.74f * len(d));
  return f;
}

void Face::see(const P3 *now, double ms) {
  P2 m{0, 0};
  for (int i = 0; i < 468; i++) m = m + xy(now[i]);
  m = m * (1 / 468.f);
  if (!used || lost || ms - at > 700 || ms <= at) {
    memcpy(pts, now, sizeof(pts));
    v = {0, 0}; grow = turn = 0;
  } else {
    float w = frame_of(now).w, dt = float(ms - at);
    // The whole face's move since the last look (shift, growth, turn), from all points together: far steadier than
    // any one of them.
    P2 was{0, 0};
    for (int i = 0; i < 468; i++) was = was + xy(pts[i]);
    was = was * (1 / 468.f);
    float a = 0, b = 0, q = 0;
    for (int i = 0; i < 468; i++) {
      P2 s = xy(pts[i]) - was, t = xy(now[i]) - m;
      a += dot(s, t); b += s.x * t.y - s.y * t.x; q += dot(s, s);
    }
    a /= q; b /= q;
    P2 step = m - was;
    // A face that stands still is held still: the networks' own tremble is a thousandth or two of its width.
    float d = len(step) / w, hold = d / (d + 0.0016f);
    float g = sqrtf(a * a + b * b) - 1, r = atan2f(b, a);
    float hg = fabsf(g) / (fabsf(g) + 0.004f), hr = fabsf(r) / (fabsf(r) + 0.004f);
    g *= hg; r *= hr;
    P2 mid2 = was + step * hold;
    float c = (1 + g) * cosf(r), s = (1 + g) * sinf(r);
    // Then each point for itself: slowly while it only trembles, at once when it really moves (a blink, a word).
    for (int i = 0; i < SB_LANDMARKS; i++) {
      P2 o = xy(pts[i]) - was;
      P2 e = mid2 + P2{o.x * c - o.y * s, o.x * s + o.y * c};
      P2 off = xy(now[i]) - e;
      float k = clampf(0.16f + len(off) / w / 0.022f, 0, 1);
      pts[i] = {e.x + off.x * k, e.y + off.y * k, pts[i].z + (now[i].z - pts[i].z) * 0.4f};
    }
    float f = clampf(dt / 60, 0.25f, 0.7f);
    v = v + (step * (hold / dt) - v) * f;
    grow += (g / dt - grow) * f;
    turn += (r / dt - turn) * f;
  }
  P2 c{0, 0};
  for (int i = 0; i < 468; i++) c = c + xy(pts[i]);
  mid = c * (1 / 468.f);
  used = true;
  lost = false;
  at = ms;
  roi = roi_of(pts);
}

void Face::at_time(double ms, P3 *out) const {
  float dt = clampf(float(ms - at), 0, 120);
  // Carried on along its motion, a little less than all of it: a face that stops must not be overrun.
  float t = dt * 0.85f;
  if (t < 0.5f) { memcpy(out, pts, sizeof(pts)); return; }
  float g = 1 + grow * t, c = g * cosf(turn * t), s = g * sinf(turn * t);
  P2 m = mid + v * t;
  for (int i = 0; i < SB_LANDMARKS; i++) {
    P2 o = xy(pts[i]) - mid;
    out[i] = {m.x + o.x * c - o.y * s, m.y + o.x * s + o.y * c, pts[i].z};
  }
}

/** The skin's own colour, from the forehead, the cheeks and the nose in the cut-out (hair, glasses and light spots left out). */
void Face::sample_tone(const uint8_t *px, const Roi &, const P3 *raw) {
  static const int at_[] = {151, 108, 337, 50, 280, 101, 330, 36, 266, 205, 425, 5, 195, 187, 411};
  struct S { float y, cb, cr; } s[16];
  int n = 0;
  for (int i : at_) {
    int x = int(raw[i].x), y = int(raw[i].y);
    if (x < 3 || y < 3 || x > 252 || y > 252) continue;
    float r = 0, g = 0, b = 0;
    for (int j = -2; j <= 2; j++)
      for (int k = -2; k <= 2; k++) {
        const uint8_t *q = px + ((y + j) * 256 + x + k) * 4;
        r += q[0]; g += q[1]; b += q[2];
      }
    r /= 25 * 255; g /= 25 * 255; b /= 25 * 255;
    float l = 0.299f * r + 0.587f * g + 0.114f * b;
    s[n++] = {l, 0.564f * (b - l), 0.713f * (r - l)};
  }
  if (n < 5) return;
  std::sort(s, s + n, [](const S &p, const S &q) { return p.y < q.y; });
  Tone t{0, 0, 0};
  int from = n / 4, to = n - n / 5, c = 0;
  for (int i = from; i < to; i++, c++) { t.y += s[i].y; t.cb += s[i].cb; t.cr += s[i].cr; }
  t = {t.y / c, t.cb / c, t.cr / c};
  float k = toned ? 0.12f : 1;
  tone = {tone.y + (t.y - tone.y) * k, tone.cb + (t.cb - tone.cb) * k, tone.cr + (t.cr - tone.cr) * k};
  toned = true;
}
}  // namespace sb
