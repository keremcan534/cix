#include "sb_warp.h"
#include <algorithm>

namespace sb {
static P2 xy(const P3 &p) { return {p.x, p.y}; }

void bumps_of(const P3 *p, const float *v, float k, std::vector<Bump> &out) {
  Frame3 f = frame_of(p);
  const float w = f.w;
  const P2 ex = f.ex, ey = f.ey;
  // How far each side of the face reaches from its middle line on the picture: on a turned head the far side is short,
  // and what is done to it gets small with it.
  P2 axis = (xy(p[168]) + xy(p[6]) + xy(p[197])) * (1 / 3.f);
  auto side = [&](int i) { return clampf(fabsf(dot(xy(p[i]) - axis, ex)) / (0.42f * w), 0, 1.1f); };
  const float left = side(234), right = side(454);
  const float front = clampf(std::min(left, right) * 1.6f, 0, 1);  // 1 facing me, 0 in profile
  auto add = [&](P2 c, float rx, float ry, P2 d, float sx = 0, float sy = 0) {
    out.push_back({c, ex, rx * w, ry * w, d * k, sx * k, sy * k});
  };
  auto mid = [&](int a, int b) { return (xy(p[a]) + xy(p[b])) * 0.5f; };
  /** The same move on both cheeks, inwards by `in` and down by `down` (face widths). */
  auto both = [&](P2 l, P2 r, float rx, float ry, float in, float down = 0) {
    add(l, rx, ry, ex * (in * w * left) + ey * (down * w));
    add(r, rx, ry, ex * (-in * w * right) + ey * (down * w));
  };

  // --- Face
  const float slim = v[SB_SLIM_FACE] + 0.35f * v[SB_GRACEFUL], grace = v[SB_GRACEFUL];
  if (slim > 0) {
    both(mid(132, 58), mid(361, 288), 0.34f, 0.40f, 0.096f * slim);
    both(mid(172, 136), mid(397, 365), 0.33f, 0.33f, 0.088f * slim);
  }
  if (grace > 0) {
    both(mid(150, 149), mid(379, 378), 0.29f, 0.27f, 0.074f * grace, -0.010f * grace);
    add(xy(p[152]), 0.26f, 0.26f, ey * (0.026f * w * grace));
  }
  if (v[SB_JAW] > 0) both(mid(58, 172), mid(288, 397), 0.31f, 0.30f, 0.088f * v[SB_JAW], -0.012f * v[SB_JAW]);
  if (v[SB_CHEEKBONES] > 0) both(mid(123, 116), mid(352, 345), 0.28f, 0.23f, 0.074f * v[SB_CHEEKBONES]);
  if (v[SB_CHEEKS] > 0) both(mid(213, 192), mid(433, 416), 0.31f, 0.29f, 0.084f * v[SB_CHEEKS]);
  if (v[SB_SMALL_FACE] > 0) add(xy(p[5]), 1.00f, 1.20f, {0, 0}, -0.19f * v[SB_SMALL_FACE], -0.19f * v[SB_SMALL_FACE]);
  if (v[SB_NARROW_FACE] > 0) add(xy(p[5]), 0.95f, 1.35f, {0, 0}, -0.22f * v[SB_NARROW_FACE], 0);
  if (v[SB_SMALL_HEAD] > 0) add(xy(p[168]), 1.75f, 1.95f, {0, 0}, -0.23f * v[SB_SMALL_HEAD], -0.23f * v[SB_SMALL_HEAD]);
  if (v[SB_CHIN] != 0) add(xy(p[152]) + ey * (0.02f * w), 0.40f, 0.34f, ey * (0.100f * w * v[SB_CHIN]));
  if (v[SB_FOREHEAD] != 0) add(mid(151, 10), 0.62f, 0.31f, ey * (-0.090f * w * v[SB_FOREHEAD]));
  if (v[SB_HAIRLINE] != 0) add(xy(p[10]) - ey * (0.10f * w), 0.66f, 0.34f, ey * (0.110f * w * v[SB_HAIRLINE]));
  if (v[SB_MIDFACE] != 0) {
    add(xy(p[2]) + ey * (0.12f * w), 0.62f, 0.52f, ey * (-0.078f * w * v[SB_MIDFACE]));
  }

  // --- Eyes: right (picture's left) then left
  static const int ring[2][4] = {{33, 133, 159, 145}, {263, 362, 386, 374}};
  for (int s = 0; s < 2; s++) {
    P2 o = xy(p[ring[s][0]]), i = xy(p[ring[s][1]]);
    P2 c = (o + i + xy(p[ring[s][2]]) + xy(p[ring[s][3]])) * 0.25f;
    float out_ = s ? 1.f : -1.f, sd = std::min(1.f, s ? right : left);
    float big = v[SB_BIG_EYES] + 0.25f * grace;
    if (big > 0) add(c, 0.25f, 0.21f, {0, 0}, 0.35f * big, 0.39f * big);
    if (v[SB_ROUND_EYES] > 0) add(c, 0.22f, 0.17f, {0, 0}, 0.10f * v[SB_ROUND_EYES], 0.50f * v[SB_ROUND_EYES]);
    if (v[SB_EYE_DISTANCE] != 0) add(c, 0.27f, 0.24f, ex * (out_ * 0.062f * w * v[SB_EYE_DISTANCE] * sd));
    if (v[SB_EYE_LIFT] != 0) add(c, 0.27f, 0.24f, ey * (-0.060f * w * v[SB_EYE_LIFT]));
    if (v[SB_EYE_TILT] != 0) {
      add(o, 0.17f, 0.16f, ey * (-0.038f * w * v[SB_EYE_TILT]));
      add(i, 0.11f, 0.11f, ey * (0.018f * w * v[SB_EYE_TILT]));
    }
    if (v[SB_INNER_CORNER] > 0) add(i, 0.11f, 0.10f, ex * (-out_ * 0.046f * w * v[SB_INNER_CORNER] * sd));
    if (v[SB_OUTER_CORNER] > 0) add(o, 0.14f, 0.12f, ex * (out_ * 0.050f * w * v[SB_OUTER_CORNER] * sd));
  }

  // --- Nose
  if (v[SB_NOSE_SLIM] > 0) {
    float n = v[SB_NOSE_SLIM] * (0.35f + 0.65f * front);
    add(mid(4, 2), 0.25f, 0.24f, {0, 0}, -0.50f * n, 0);
    add(xy(p[197]), 0.19f, 0.26f, {0, 0}, -0.28f * n, 0);
  }
  if (v[SB_NOSE_LENGTH] != 0) add(xy(p[4]), 0.22f, 0.24f, ey * (0.068f * w * v[SB_NOSE_LENGTH]));
  if (v[SB_NOSE_LIFT] > 0) {
    add(mid(1, 2), 0.17f, 0.145f, ey * (-0.042f * w * v[SB_NOSE_LIFT]), -0.18f * v[SB_NOSE_LIFT], 0);
  }

  // --- Mouth
  if (v[SB_LIPS] != 0) add(mid(13, 14), 0.30f, 0.19f, {0, 0}, 0.12f * v[SB_LIPS], (v[SB_LIPS] > 0 ? 0.52f : 0.36f) * v[SB_LIPS]);
  if (v[SB_SMILE] > 0) {
    float m = v[SB_SMILE];
    add(xy(p[61]), 0.16f, 0.15f, ex * (-0.030f * w * m * std::min(1.f, left)) + ey * (-0.060f * w * m));
    add(xy(p[291]), 0.16f, 0.15f, ex * (0.030f * w * m * std::min(1.f, right)) + ey * (-0.060f * w * m));
  }
}

P2 move_at(const std::vector<Bump> &bs, P2 x) {
  P2 m{0, 0};
  for (const Bump &b : bs) {
    P2 o = x - b.c;
    float a = dot(o, b.ax), c = -o.x * b.ax.y + o.y * b.ax.x;
    float q = (a * a) / (b.rx * b.rx) + (c * c) / (b.ry * b.ry);
    if (q >= 1) continue;
    float k = (1 - q) * (1 - q);
    float gx = a * b.sx * k, gy = c * b.sy * k;
    m.x += b.d.x * k + gx * b.ax.x - gy * b.ax.y;
    m.y += b.d.y * k + gx * b.ax.y + gy * b.ax.x;
  }
  return m;
}

float warp_mesh(const std::vector<std::vector<Bump>> &faces, float w, float h, const float t[6], int cells, std::vector<float> &out) {
  float worst = 1;
  std::vector<Bump> all;
  for (auto &f : faces) all.insert(all.end(), f.begin(), f.end());
  std::vector<P2> at, seen;
  for (auto &f : faces) {
    if (f.empty()) continue;
    float x0 = 1e9f, x1 = -1e9f, y0 = 1e9f, y1 = -1e9f;
    for (const Bump &b : f) {
      float hx = sqrtf(b.rx * b.rx * b.ax.x * b.ax.x + b.ry * b.ry * b.ax.y * b.ax.y);
      float hy = sqrtf(b.rx * b.rx * b.ax.y * b.ax.y + b.ry * b.ry * b.ax.x * b.ax.x);
      x0 = std::min(x0, b.c.x - hx); x1 = std::max(x1, b.c.x + hx);
      y0 = std::min(y0, b.c.y - hy); y1 = std::max(y1, b.c.y + hy);
    }
    x0 = std::max(0.f, x0); y0 = std::max(0.f, y0); x1 = std::min(w, x1); y1 = std::min(h, y1);
    if (x1 - x0 < 2 || y1 - y0 < 2) continue;
    const int nx = cells, ny = cells;
    at.resize((nx + 1) * (ny + 1)); seen.resize(at.size());
    const float ease = 0.04f * std::min(w, h);
    for (int j = 0; j <= ny; j++)
      for (int i = 0; i <= nx; i++) {
        P2 x{x0 + (x1 - x0) * i / nx, y0 + (y1 - y0) * j / ny};
        // Towards the picture's own edge the moves die out: there is nothing beyond it to pull in.
        float e = std::min(std::min(x.x, w - x.x), std::min(x.y, h - x.y));
        at[j * (nx + 1) + i] = x;
        seen[j * (nx + 1) + i] = move_at(all, x) * clampf(e / ease, 0, 1);
      }
    // How much the tightest cell is squeezed; past the limit the whole face's moves are eased together.
    float cx = (x1 - x0) / nx, cy = (y1 - y0) / ny, k = 1;
    for (int tries = 0; tries < 6; tries++) {
      float low = 9;
      for (int j = 0; j < ny; j++)
        for (int i = 0; i < nx; i++) {
          P2 a = seen[j * (nx + 1) + i], b = seen[j * (nx + 1) + i + 1], c = seen[(j + 1) * (nx + 1) + i];
          float xx = 1 - k * (b.x - a.x) / cx, xy_ = -k * (b.y - a.y) / cx, yx = -k * (c.x - a.x) / cy, yy = 1 - k * (c.y - a.y) / cy;
          low = std::min(low, xx * yy - xy_ * yx);
        }
      worst = std::min(worst, low);
      if (low >= 0.3f) break;
      k *= 0.85f;
      if (tries < 5) worst = 1;
    }
    auto put = [&](int j, int i) {
      P2 x = at[j * (nx + 1) + i], s = x - seen[j * (nx + 1) + i] * k;
      s = {clampf(s.x, 0, w), clampf(s.y, 0, h)};
      out.push_back(t[0] * x.x + t[1] * x.y + t[2]); out.push_back(t[3] * x.x + t[4] * x.y + t[5]);
      out.push_back(t[0] * s.x + t[1] * s.y + t[2]); out.push_back(t[3] * s.x + t[4] * s.y + t[5]);
    };
    for (int j = 0; j < ny; j++)
      for (int i = 0; i < nx; i++) {
        put(j, i); put(j, i + 1); put(j + 1, i);
        put(j + 1, i); put(j, i + 1); put(j + 1, i + 1);
      }
  }
  return worst;
}
}  // namespace sb
