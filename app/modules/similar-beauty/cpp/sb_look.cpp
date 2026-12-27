// The colour table: the Filtre look, then the colour settings of the Güzellik tab, in one 33 x 33 x 33 table.
#include <math.h>
#include "sb_core.h"

namespace {
struct Rgb { float r, g, b; };
inline float clamp01(float x) { return x < 0 ? 0 : x > 1 ? 1 : x; }
inline float mixf(float a, float b, float t) { return a + (b - a) * t; }
inline float smooth(float a, float b, float x) { float t = clamp01((x - a) / (b - a)); return t * t * (3 - 2 * t); }
inline float luma(Rgb c) { return 0.299f * c.r + 0.587f * c.g + 0.114f * c.b; }

/** Contrast around the middle that never clips: an S (up) or its flat opposite. */
float curve(float x, float k) {
  if (k == 0) return x;
  if (k > 0) {
    float s = x * x * (3 - 2 * x);
    float two = s * s * (3 - 2 * s);
    return k <= 1 ? mixf(x, mixf(s, two, k * 0.35f), k) : two;
  }
  return mixf(x, 0.47f + (x - 0.47f) * 0.45f, -k);
}

Rgb warmth(Rgb c, float warm, float tint) {
  float before = luma(c);
  Rgb o = {c.r * (1 + 0.24f * warm + 0.07f * tint), c.g * (1 + 0.02f * warm - 0.13f * tint), c.b * (1 - 0.30f * warm + 0.07f * tint)};
  float after = luma(o);
  float k = after > 1e-4f ? before / after : 1;
  return {o.r * k, o.g * k, o.b * k};
}

/** More colour for what has little (skin keeps its own), less for all alike. */
Rgb saturate(Rgb c, float s) {
  float y = luma(c);
  if (s > 0) {
    float hi = fmaxf(c.r, fmaxf(c.g, c.b)), lo = fminf(c.r, fminf(c.g, c.b));
    float sat = hi > 1e-4f ? (hi - lo) / hi : 0;
    float skin = (c.r > c.g && c.g > c.b) ? 0.35f : 0;
    s *= (1 - 0.55f * sat) * (1 - skin);
  }
  float k = 1 + s;
  return {y + (c.r - y) * k, y + (c.g - y) * k, y + (c.b - y) * k};
}

Rgb hues(Rgb c, float greens, float blues, float reds) {
  float y = luma(c);
  float g = clamp01((c.g - fmaxf(c.r, c.b)) * 5), b = clamp01((c.b - fmaxf(c.r, c.g)) * 4), r = clamp01((c.r - fmaxf(c.g, c.b)) * 2.5f);
  float k = 1 + greens * g + 0.8f * blues * b + 0.35f * reds * r;
  Rgb o = {y + (c.r - y) * k, y + (c.g - y) * k, y + (c.b - y) * k};
  // Blues lean to teal, reds to pink.
  o.g += 0.10f * blues * b * (c.b - c.r);
  o.b += 0.08f * reds * r;
  return o;
}

Rgb look(Rgb c, const float *g) {
  float gain = 1 + 0.55f * g[SBG_LIGHT];
  c = {1 - powf(1 - clamp01(c.r), gain), 1 - powf(1 - clamp01(c.g), gain), 1 - powf(1 - clamp01(c.b), gain)};
  if (g[SBG_GAMMA] != 0) {
    float e = 1 / (1 + g[SBG_GAMMA]);
    c = {powf(c.r, e), powf(c.g, e), powf(c.b, e)};
  }
  c = warmth(c, g[SBG_WARM], g[SBG_TINT]);
  c = {curve(clamp01(c.r), g[SBG_CONTRAST]), curve(clamp01(c.g), g[SBG_CONTRAST]), curve(clamp01(c.b), g[SBG_CONTRAST])};
  c = hues(c, g[SBG_GREENS], g[SBG_BLUES], g[SBG_REDS]);
  c = saturate(c, g[SBG_SATURATION]);
  float y = clamp01(luma(c));
  if (g[SBG_MONO] > 0) c = {mixf(c.r, y, g[SBG_MONO]), mixf(c.g, y, g[SBG_MONO]), mixf(c.b, y, g[SBG_MONO])};
  // Shadows and highlights take their own colour; the brightness stays.
  float sh = (1 - y) * (1 - y) * 0.42f * smooth(0.0f, 0.12f, y + 0.04f), hi = y * y * 0.40f * (1 - smooth(0.9f, 1.0f, y) * 0.7f);
  Rgb t = {sh * g[SBG_SHADOW_R] + hi * g[SBG_HIGH_R], sh * g[SBG_SHADOW_G] + hi * g[SBG_HIGH_G], sh * g[SBG_SHADOW_B] + hi * g[SBG_HIGH_B]};
  float ty = luma(t) * 0.8f;
  c = {c.r + t.r - ty, c.g + t.g - ty, c.b + t.b - ty};
  if (g[SBG_SOFT] > 0) {
    float k = g[SBG_SOFT] * 0.30f;
    c.r -= k * smooth(0.6f, 1.0f, c.r) * (c.r - 0.6f);
    c.g -= k * smooth(0.6f, 1.0f, c.g) * (c.g - 0.6f);
    c.b -= k * smooth(0.6f, 1.0f, c.b) * (c.b - 0.6f);
  }
  if (g[SBG_FADE] > 0) {
    float f = g[SBG_FADE], k = 1 - 0.30f * f, a = 0.20f * f;
    c = {c.r * k + a, c.g * k + a, c.b * k + a};
  }
  return c;
}
}  // namespace

extern "C" void sb_build_lut(const float *v, const float *grade, float strength, uint8_t *out) {
  const int n = SB_LUT;
  for (int b = 0; b < n; b++)
    for (int g = 0; g < n; g++)
      for (int r = 0; r < n; r++) {
        Rgb c = {r / float(n - 1), g / float(n - 1), b / float(n - 1)};
        if (grade && strength > 0) {
          Rgb l = look(c, grade);
          c = {mixf(c.r, l.r, strength), mixf(c.g, l.g, strength), mixf(c.b, l.b, strength)};
        }
        if (v) {
          c = warmth(c, 0.7f * v[SB_TEMPERATURE], 0.8f * v[SB_TINT]);
          // Light: the dark parts come up (or go down) the most, black and white stay where they are.
          float e = v[SB_BRIGHTNESS] > 0 ? 1 / (1 + 0.45f * v[SB_BRIGHTNESS]) : 1 - 0.7f * v[SB_BRIGHTNESS];
          if (e != 1) c = {powf(clamp01(c.r), e), powf(clamp01(c.g), e), powf(clamp01(c.b), e)};
          if (v[SB_BRIGHTNESS] > 0) {
            float u = 1 + 0.55f * v[SB_BRIGHTNESS];
            c = {1 - powf(1 - clamp01(c.r), u), 1 - powf(1 - clamp01(c.g), u), 1 - powf(1 - clamp01(c.b), u)};
          }
          float k = v[SB_CONTRAST] * (v[SB_CONTRAST] > 0 ? 0.6f : 0.5f);
          c = {curve(clamp01(c.r), k), curve(clamp01(c.g), k), curve(clamp01(c.b), k)};
          c = saturate(c, v[SB_SATURATION] * (v[SB_SATURATION] > 0 ? 0.9f : 1.0f));
        }
        *out++ = uint8_t(clamp01(c.r) * 255 + 0.5f);
        *out++ = uint8_t(clamp01(c.g) * 255 + 0.5f);
        *out++ = uint8_t(clamp01(c.b) * 255 + 0.5f);
        *out++ = 255;
      }
}
