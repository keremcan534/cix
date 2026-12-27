// The beauty engine both phones share (docs/GUZELLIK.md): it finds and follows the faces, works out the warp, the masks
// and the colour table of each frame, and watches how long a frame takes. No drawing here: the Android (sb_gl.cpp) and
// iPhone (../ios/SBMetal.mm) sides run the same passes (sb_shaders.h) with what sb_finish gives. Plain C on the outside,
// so the drawing test (tools/render.py) drives the very same code on a computer.
//
// Coordinates. "Frame uv": 0..1 over the camera's own picture, (0,0) its first pixel, v downwards. The camera's picture
// lies on its side (`rotation`: degrees clockwise to stand upright); inside, faces are in upright pixels.
//
// One frame, all on the camera's thread:
//   n = sb_begin(...)            what to cut out of the frame for the networks
//   sb_crop / sb_crop_done       each cut-out drawn by the caller and handed over as RGBA
//   sb_finish(...)               what to draw
//   sb_done(...)                 how long it all took
#pragma once
#include <stdint.h>
#include "sb_params.h"

#ifdef __cplusplus
extern "C" {
#endif

#ifdef _WIN32
#define SB_API __declspec(dllexport)
#else
#define SB_API __attribute__((visibility("default")))
#endif

enum { SB_MAX_FACES = 3, SB_LANDMARKS = 478, SB_LUT = 33, SB_VECS = 18 };
enum SbModel { SB_DETECTOR, SB_MESH, SB_SEGMENT, SB_MODELS };

/** Runs a network: `input` is RGB floats; up to two outputs. 0 when it went well. Called from the engine's own threads. */
typedef int (*SbRun)(void *ctx, int model, const float *input, const float **out0, const float **out1);

typedef struct SbEngine SbEngine;

typedef struct {
  int model;        // SbModel
  int width, height;
  float m[6];       // cut-out uv (u, v, 1) -> frame uv: u' = m0 u + m1 v + m2, v' = m3 u + m4 v + m5
} SbCrop;

typedef struct {
  int blur, mask, segment, lut;  // which passes run
  int small_w, small_h;          // the soft copy's and the background's size
  int mask_w, mask_h;
  float blur_step, mask_step, bg_step;  // in pixels of their own small picture
  int blur_rounds;
  float p[SB_VECS * 4];          // the shader's numbers (sb_shaders.h)
  const float *mask_v;           // u, v, r, g, b, a: triangles, painted over each other in order
  int mask_n;
  const float *warp_v;           // u, v (where), u, v (what is seen there): triangles over the untouched picture
  int warp_n;
  const uint8_t *lut_rgba;       // SB_LUT^3, red fastest
  int lut_version;
  const uint8_t *seg;            // 256 x 256, 255 = person, upright picture stretched over it
  int seg_version;
} SbDraw;

SB_API SbEngine *sb_create(SbRun run, void *ctx, int inline_jobs);
SB_API void sb_destroy(SbEngine *e);
/** The settings (SB_PARAMS, -1..1), a look's numbers (SB_GRADES) or null, its strength 0..1. Any thread. */
SB_API void sb_set(SbEngine *e, const float *values, const float *grade, float strength);
/** Whether anything is on: when 0 the frame is left alone. */
SB_API int sb_on(SbEngine *e);
/** Starts a frame; the number of cut-outs wanted, -1 when nothing is on (or the phone is resting). */
SB_API int sb_begin(SbEngine *e, int width, int height, int rotation, double ms);
SB_API void sb_crop(SbEngine *e, int i, SbCrop *out);
SB_API void sb_crop_done(SbEngine *e, int i, const uint8_t *rgba, int stride);
SB_API void sb_finish(SbEngine *e, SbDraw *out);
/** `spent`: the frame's own time in ms; `heat`: 0 cool, 1 warm, 2 hot, 3 very hot (the phone's own word). */
SB_API void sb_done(SbEngine *e, float spent, int heat);
/** The camera stopped or another one started: the followed faces are forgotten. */
SB_API void sb_reset(SbEngine *e);
/** For the log and the tests: step (0 best .. 4 resting), mean ms, faces, the networks' ms. */
SB_API void sb_stats(SbEngine *e, float out[8]);
/** For the tests: a face's 478 points in upright pixels (x, y, z), 0 when there is none. */
SB_API int sb_face(SbEngine *e, int i, float *out);
/** A look's colour table on its own (the panel's pictures, the tests). */
SB_API void sb_build_lut(const float *values, const float *grade, float strength, uint8_t *out);

#ifdef __cplusplus
}
#endif
