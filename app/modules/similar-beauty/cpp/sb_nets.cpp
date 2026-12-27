#include "sb_nets.h"
#include <stdlib.h>
#include <string.h>

#if defined(__APPLE__)
#include <TensorFlowLiteC/TensorFlowLiteC.h>
#define TF(name) name
static bool tf_ready() { return true; }
#else
#include <android/log.h>
#include <dlfcn.h>
#define SB_TF(X) \
  X(void *, ModelCreate, (const void *, size_t)) \
  X(void, ModelDelete, (void *)) \
  X(void *, InterpreterOptionsCreate, ()) \
  X(void, InterpreterOptionsDelete, (void *)) \
  X(void, InterpreterOptionsSetNumThreads, (void *, int32_t)) \
  X(void *, InterpreterCreate, (const void *, const void *)) \
  X(void, InterpreterDelete, (void *)) \
  X(int, InterpreterAllocateTensors, (void *)) \
  X(void *, InterpreterGetInputTensor, (const void *, int32_t)) \
  X(int, InterpreterInvoke, (void *)) \
  X(int32_t, InterpreterGetOutputTensorCount, (const void *)) \
  X(const void *, InterpreterGetOutputTensor, (const void *, int32_t)) \
  X(void *, TensorData, (const void *)) \
  X(size_t, TensorByteSize, (const void *)) \
  X(const char *, TensorName, (const void *))
namespace tf {
#define X(r, n, a) static r(*n) a;
SB_TF(X)
#undef X
}
static bool tf_load() {
  void *lib = dlopen("libtensorflowlite_jni.so", RTLD_NOW | RTLD_LOCAL);
  bool ok = lib != nullptr;
#define X(r, n, a) if (ok) { tf::n = (r(*) a)dlsym(lib, "TfLite" #n); ok = tf::n != nullptr; }
  SB_TF(X)
#undef X
  if (!ok) __android_log_print(ANDROID_LOG_ERROR, "SimilarBeauty", "TensorFlow Lite isn't there: %s", dlerror());
  return ok;
}
static bool tf_ready() {
  static bool ok = tf_load();
  return ok;
}
#define TfLiteModelCreate tf::ModelCreate
#define TfLiteModelDelete tf::ModelDelete
#define TfLiteInterpreterOptionsCreate tf::InterpreterOptionsCreate
#define TfLiteInterpreterOptionsDelete tf::InterpreterOptionsDelete
#define TfLiteInterpreterOptionsSetNumThreads tf::InterpreterOptionsSetNumThreads
#define TfLiteInterpreterCreate tf::InterpreterCreate
#define TfLiteInterpreterDelete tf::InterpreterDelete
#define TfLiteInterpreterAllocateTensors tf::InterpreterAllocateTensors
#define TfLiteInterpreterGetInputTensor tf::InterpreterGetInputTensor
#define TfLiteInterpreterInvoke tf::InterpreterInvoke
#define TfLiteInterpreterGetOutputTensorCount tf::InterpreterGetOutputTensorCount
#define TfLiteInterpreterGetOutputTensor tf::InterpreterGetOutputTensor
#define TfLiteTensorData tf::TensorData
#define TfLiteTensorByteSize tf::TensorByteSize
#define TfLiteTensorName tf::TensorName
typedef void TfLiteModel;
typedef void TfLiteInterpreter;
typedef void TfLiteTensor;
#endif

namespace {
struct Spec {
  const char *file;
  size_t in, out0, out1;  // floats
  int threads;
};
const Spec SPECS[SB_MODELS] = {
    {"face_detector.tflite", 128 * 128 * 3, 896 * 16, 896, 1},
    {"face_landmarks_detector.tflite", 256 * 256 * 3, SB_LANDMARKS * 3, 1, 2},
    {"selfie_segmenter.tflite", 256 * 256 * 3, 256 * 256, 0, 2},
};
struct Net {
  bool tried = false;
  void *bytes = nullptr;
  TfLiteModel *model = nullptr;
  TfLiteInterpreter *run = nullptr;
  TfLiteTensor *in = nullptr;
  int out0 = -1, out1 = -1;
};
}  // namespace

struct SbNets {
  SbRead read;
  void *ctx;
  Net net[SB_MODELS];  // each is only ever used by one of the engine's threads

  void drop(Net &n) {
    if (n.run) TfLiteInterpreterDelete(n.run);
    if (n.model) TfLiteModelDelete(n.model);
    free(n.bytes);
    n = Net();
  }
  bool load(int which) {
    Net &n = net[which];
    if (n.tried) return n.run != nullptr;
    const Spec &s = SPECS[which];
    size_t size = 0;
    bool ok = tf_ready() && (n.bytes = read(ctx, s.file, &size)) && (n.model = TfLiteModelCreate(n.bytes, size));
    if (ok) {
      auto *o = TfLiteInterpreterOptionsCreate();
      TfLiteInterpreterOptionsSetNumThreads(o, s.threads);
      n.run = TfLiteInterpreterCreate(n.model, o);
      TfLiteInterpreterOptionsDelete(o);
      ok = n.run && int(TfLiteInterpreterAllocateTensors(n.run)) == 0;
    }
    if (ok) {
      n.in = TfLiteInterpreterGetInputTensor(n.run, 0);
      ok = n.in && TfLiteTensorByteSize(n.in) == s.in * sizeof(float);
    }
    for (int i = 0; ok && i < TfLiteInterpreterGetOutputTensorCount(n.run); i++) {
      const TfLiteTensor *t = TfLiteInterpreterGetOutputTensor(n.run, i);
      size_t k = TfLiteTensorByteSize(t) / sizeof(float);
      const char *name = TfLiteTensorName(t);
      if (k == s.out0 && n.out0 < 0) n.out0 = i;
      // The mesh has two single numbers: whether a face is there comes first ("Identity_1").
      else if (s.out1 && k == s.out1 && (which != SB_MESH || (name && strstr(name, "Identity_1")))) n.out1 = i;
    }
    ok = ok && n.out0 >= 0 && (!s.out1 || n.out1 >= 0);
    if (!ok) drop(n);
    n.tried = true;
    return ok;
  }
};

extern "C" SbNets *sb_nets_create(SbRead read, void *ctx) { return new SbNets{read, ctx, {}}; }
extern "C" void sb_nets_destroy(SbNets *n) {
  if (!n) return;
  for (Net &x : n->net) n->drop(x);
  delete n;
}
extern "C" int sb_nets_run(void *ctx, int model, const float *input, const float **out0, const float **out1) {
  SbNets *s = static_cast<SbNets *>(ctx);
  if (!s->load(model)) return -1;
  Net &n = s->net[model];
  memcpy(TfLiteTensorData(n.in), input, SPECS[model].in * sizeof(float));
  if (int(TfLiteInterpreterInvoke(n.run)) != 0) return -2;
  *out0 = static_cast<const float *>(TfLiteTensorData(TfLiteInterpreterGetOutputTensor(n.run, n.out0)));
  if (n.out1 >= 0) *out1 = static_cast<const float *>(TfLiteTensorData(TfLiteInterpreterGetOutputTensor(n.run, n.out1)));
  return 0;
}
