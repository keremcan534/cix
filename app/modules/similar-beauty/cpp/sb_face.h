// Finding a face and its 478 points from the networks' raw numbers, and keeping them steady.
#pragma once
#include <math.h>
#include <vector>
#include "sb_core.h"

namespace sb {
struct P2 { float x, y; };
struct P3 { float x, y, z; };
inline P2 operator+(P2 a, P2 b) { return {a.x + b.x, a.y + b.y}; }
inline P2 operator-(P2 a, P2 b) { return {a.x - b.x, a.y - b.y}; }
inline P2 operator*(P2 a, float k) { return {a.x * k, a.y * k}; }
inline float dot(P2 a, P2 b) { return a.x * b.x + a.y * b.y; }
inline float len(P2 a) { return sqrtf(a.x * a.x + a.y * a.y); }
inline float clampf(float x, float a, float b) { return x < a ? a : x > b ? b : x; }
inline float smoothf(float a, float b, float x) { float t = clampf((x - a) / (b - a), 0, 1); return t * t * (3 - 2 * t); }

/** A square cut-out standing with the face, in upright pixels. */
struct Roi { float cx, cy, size, angle; };
struct Box { float score; float x0, y0, x1, y1; P2 rightEye, leftEye; };

/** The detector's answer (128 x 128 letterboxed over a square of `side` pixels centred on cx, cy) as boxes. */
std::vector<Box> decode_faces(const float *reg, const float *score, float cx, float cy, float side);
Roi roi_of(const Box &b);
Roi roi_of(const P3 *pts);

/** A face's own axes and size: `o` between the eyes, `ex` to its left ear (picture's right), `ey` to the chin. */
struct Frame3 { P2 o, ex, ey; float w; };
Frame3 frame_of(const P3 *p);

struct Tone { float y, cb, cr; };

struct Face {
  bool used = false;
  float presence = 0;        // 0..1, fades in and out
  double at = 0;             // when its points were seen (ms)
  double drawn = 0;          // when it was last drawn
  bool lost = false;
  P3 pts[SB_LANDMARKS];
  Roi roi{};
  // How it moves between two looks (per ms): the shift of its middle, its growth and turn.
  P2 mid{}; P2 v{}; float grow = 0, turn = 0;
  Tone tone{0.6f, -0.08f, 0.12f};
  bool toned = false;
  void see(const P3 *now, double ms);          // new points, made steady
  void at_time(double ms, P3 *out) const;      // the points carried on to `ms`
  void sample_tone(const uint8_t *rgba, const Roi &r, const P3 *raw);
};
}  // namespace sb
