// BeautyEngine.java's bridge: one Handle holds the engine, its networks and its drawing. Every call comes under
// BeautyEngine's lock, those that draw with its GL context current.
#include <GLES3/gl3.h>
#include <android/asset_manager_jni.h>
#include <jni.h>
#include <stdlib.h>
#include <time.h>
#include "sb_gl.h"
#include "sb_nets.h"

namespace {
struct Handle {
  AAssetManager *assets;
  SbNets *nets;
  SbEngine *engine;
  SbGl *gl;
};
void *read_asset(void *ctx, const char *name, size_t *size) {
  AAsset *a = AAssetManager_open(static_cast<AAssetManager *>(ctx), name, AASSET_MODE_STREAMING);
  if (!a) return nullptr;
  size_t n = size_t(AAsset_getLength64(a)), at = 0;
  char *b = static_cast<char *>(malloc(n));
  while (b && at < n) {
    int k = AAsset_read(a, b + at, n - at);
    if (k <= 0) break;
    at += size_t(k);
  }
  AAsset_close(a);
  if (b && at < n) { free(b); b = nullptr; }
  *size = n;
  return b;
}
double now_ms() {
  timespec t;
  clock_gettime(CLOCK_MONOTONIC, &t);
  return t.tv_sec * 1e3 + t.tv_nsec / 1e6;
}
Handle *of(jlong h) { return reinterpret_cast<Handle *>(h); }
}  // namespace

#define JNI(ret, name) extern "C" JNIEXPORT ret JNICALL Java_expo_modules_similarbeauty_BeautyEngine_##name

/** `assets` stays referenced by BeautyEngine for as long as the handle lives. */
JNI(jlong, nativeOpen)(JNIEnv *env, jclass, jobject assets) {
  SbGl *gl = sbgl_create(nullptr);
  if (!gl) return 0;
  Handle *h = new Handle{AAssetManager_fromJava(env, assets), nullptr, nullptr, gl};
  h->nets = sb_nets_create(read_asset, h->assets);
  h->engine = sb_create(sb_nets_run, h->nets, 0);
  return reinterpret_cast<jlong>(h);
}

JNI(void, nativeClose)(JNIEnv *, jclass, jlong p) {
  Handle *h = of(p);
  sb_destroy(h->engine);  // its threads end before the networks they use
  sb_nets_destroy(h->nets);
  sbgl_destroy(h->gl);
  delete h;
}

JNI(void, nativeSet)(JNIEnv *env, jclass, jlong p, jfloatArray values, jfloatArray look, jfloat strength) {
  float v[SB_PARAMS] = {}, g[SB_GRADES] = {};
  // A list longer or shorter than this build knows (an update of the app's other half) gives what both know.
  jsize n = env->GetArrayLength(values), k = env->GetArrayLength(look);
  env->GetFloatArrayRegion(values, 0, n < SB_PARAMS ? n : SB_PARAMS, v);
  env->GetFloatArrayRegion(look, 0, k < SB_GRADES ? k : SB_GRADES, g);
  sb_set(of(p)->engine, v, k ? g : nullptr, strength);
}

JNI(void, nativeReset)(JNIEnv *, jclass, jlong p) { sb_reset(of(p)->engine); }

JNI(jint, nativeFrame)(JNIEnv *env, jclass, jlong p, jint tex, jboolean external, jfloatArray matrix, jint w, jint h, jint rotation, jint heat, jint target) {
  Handle *s = of(p);
  float m[16];
  env->GetFloatArrayRegion(matrix, 0, 16, m);
  double t0 = now_ms();
  int r = sbgl_frame(s->gl, s->engine, unsigned(tex), external, m, w, h, rotation, t0, unsigned(target));
  if (r > 0) {
    // The next reader is on another context: the picture is finished before it goes, and the time is the true one.
    GLsync f = glFenceSync(GL_SYNC_GPU_COMMANDS_COMPLETE, 0);
    if (f) {
      GLenum w8 = glClientWaitSync(f, GL_SYNC_FLUSH_COMMANDS_BIT, 60000000);
      glDeleteSync(f);
      if (w8 == GL_WAIT_FAILED) r = -2;
    } else {
      glFinish();
    }
    sb_done(s->engine, float(now_ms() - t0), heat);
  }
  return r;
}

JNI(jint, nativePlanes)(JNIEnv *env, jclass, jlong p, jobject y, jint ys, jobject u, jint us, jobject v, jint vs, jint w, jint h) {
  auto *a = static_cast<uint8_t *>(env->GetDirectBufferAddress(y));
  auto *b = static_cast<uint8_t *>(env->GetDirectBufferAddress(u));
  auto *c = static_cast<uint8_t *>(env->GetDirectBufferAddress(v));
  return a && b && c ? jint(sbgl_planes(of(p)->gl, a, ys, b, us, c, vs, w, h)) : 0;
}

JNI(jboolean, nativeOriginal)(JNIEnv *env, jclass, jlong p, jint w, jint h, jint rotation, jobject out) {
  auto *b = static_cast<uint8_t *>(env->GetDirectBufferAddress(out));
  return b && env->GetDirectBufferCapacity(out) >= jlong(w) * h * 4 && sbgl_original(of(p)->gl, w, h, rotation, b);
}

JNI(jfloatArray, nativeStats)(JNIEnv *env, jclass, jlong p) {
  float s[8] = {};
  sb_stats(of(p)->engine, s);
  jfloatArray a = env->NewFloatArray(8);
  if (a) env->SetFloatArrayRegion(a, 0, 8, s);
  return a;
}
