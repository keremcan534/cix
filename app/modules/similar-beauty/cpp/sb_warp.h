// The face's new shape: a smooth field of small moves over the picture, made of soft bumps around the face's points.
#pragma once
#include "sb_face.h"

namespace sb {
struct Bump {
  P2 c;          // its middle, upright pixels
  P2 ax;         // its long axis (unit)
  float rx, ry;  // where it ends
  P2 d;          // what it moves by at the middle
  float sx, sy;  // or how much it grows (0.1: a tenth) along its axes
};
/** The bumps the settings ask for on this face, `k` its presence. */
void bumps_of(const P3 *pts, const float *v, float k, std::vector<Bump> &out);
/** Where the picture at `x` moves to. Nothing moves outside every bump. */
P2 move_at(const std::vector<Bump> &b, P2 x);
/**
 * Triangles (u, v, seen u, seen v) over every face's bumps, added to `out`. The field is eased where it would fold the
 * picture over itself, so nothing ever tears, whatever the settings add up to. Returns the weakest stretch left (1: none).
 */
float warp_mesh(const std::vector<std::vector<Bump>> &faces, float w, float h, const float to_uv[6], int cells, std::vector<float> &out);
}  // namespace sb
