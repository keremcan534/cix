// The drawing on OpenGL ES 3 (Android), and on a computer for the drawing test. One per camera, used on one thread with
// its context current.
#pragma once
#include "sb_core.h"
#ifdef __cplusplus
extern "C" {
#endif
typedef struct SbGl SbGl;
/** Null when the phone's GL can't (the camera then goes on as it is). `loader`: how to find a GL function (null on Android). */
SB_API SbGl *sbgl_create(void *(*loader)(const char *));
SB_API void sbgl_destroy(SbGl *g);
/**
 * Draws one frame into `target`, a w x h RGBA texture. `tex`: the camera's picture, `external` when it is an OES texture,
 * `m`: its 4x4 matrix as WebRTC gives it (from a picture whose v goes up). 1 when drawn, 0 when there was nothing to do,
 * below 0 when it failed: the camera's own frame goes on then.
 */
SB_API int sbgl_frame(SbGl *g, SbEngine *e, unsigned tex, int external, const float m[16], int w, int h, int rotation, double ms, unsigned target);
/**
 * A frame that comes as planes in memory (an old phone's camera), put into an RGBA texture of our own: its name, for
 * sbgl_frame with external 0 and a plain matrix; 0 when it failed.
 */
SB_API unsigned sbgl_planes(SbGl *g, const uint8_t *y, int ys, const uint8_t *u, int us, const uint8_t *v, int vs, int w, int h);
/** The frame as it came, w x h RGBA from its first row, upright by `rotation`: what "Karşılaştır" shows. */
SB_API int sbgl_original(SbGl *g, int w, int h, int rotation, uint8_t *out);
#ifdef __cplusplus
}
#endif
