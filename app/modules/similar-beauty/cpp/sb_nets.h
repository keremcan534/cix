// The engine's three networks (../models) on TensorFlow Lite's C functions, on the phone's own processor. Android finds
// the functions in LiteRT's library (dlsym); the iPhone links them (TensorFlowLiteC).
#pragma once
#include <stddef.h>
#include "sb_core.h"
#ifdef __cplusplus
extern "C" {
#endif
typedef struct SbNets SbNets;
/** `read`: gives a model file's bytes (malloc'd, the nets free them), null when it can't. Loaded on first use. */
typedef void *(*SbRead)(void *ctx, const char *name, size_t *size);
SbNets *sb_nets_create(SbRead read, void *ctx);
void sb_nets_destroy(SbNets *n);
/** The engine's SbRun, `ctx` being the SbNets. */
int sb_nets_run(void *ctx, int model, const float *input, const float **out0, const float **out1);
#ifdef __cplusplus
}
#endif
