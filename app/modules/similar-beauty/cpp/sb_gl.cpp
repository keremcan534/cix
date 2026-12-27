#include "sb_gl.h"
#include <stddef.h>
#include <stdio.h>
#include <string>
#include <string.h>
#include <vector>
#include "sb_shaders.h"

#ifdef __ANDROID__
#include <GLES3/gl3.h>
#include <android/log.h>
#define LOG(...) __android_log_print(ANDROID_LOG_WARN, "SimilarBeauty", __VA_ARGS__)
#define SB_GL_LOAD(l) true
#else
#include "sb_gl_pc.h"
#define LOG(...) (fprintf(stderr, __VA_ARGS__), fputc('\n', stderr))
#endif
#ifndef GL_TEXTURE_EXTERNAL_OES
#define GL_TEXTURE_EXTERNAL_OES 0x8D65
#endif

namespace {
struct Program { GLuint id = 0; GLint p = -1, q = -1, m = -1; };
struct Target { GLuint tex = 0, fbo = 0; int w = 0, h = 0; };

const float QUAD[] = {0, 0, 0, 0, 1, 0, 1, 0, 0, 1, 0, 1, 1, 1, 1, 1};

// The camera's own picture: its matrix speaks of a picture whose v goes up.
const char *IN_VERTEX =
    "#version 300 es\n"
    "layout(location = 0) in vec4 a; uniform mat4 m; uniform vec3 q[2]; out vec2 vUv;\n"
    "void main() { vec2 f = vec2(dot(q[0], vec3(a.zw, 1.0)), dot(q[1], vec3(a.zw, 1.0)));\n"
    "  vUv = (m * vec4(f.x, 1.0 - f.y, 0.0, 1.0)).xy; gl_Position = vec4(a.xy * 2.0 - 1.0, 0.0, 1.0); }\n";
const char *IN_OES =
    "#version 300 es\n#extension GL_OES_EGL_image_external_essl3 : require\n"
    "precision highp float; uniform samplerExternalOES tA; in vec2 vUv; out vec4 oCol; void main() { oCol = vec4(texture(tA, vUv).rgb, 1.0); }\n";
const char *IN_2D =
    "#version 300 es\n"
    "precision highp float; uniform sampler2D tA; in vec2 vUv; out vec4 oCol; void main() { oCol = vec4(texture(tA, vUv).rgb, 1.0); }\n";
const char *IN_YUV =
    "#version 300 es\n"
    "precision highp float; uniform sampler2D tA, tB, tC; in vec2 vUv; out vec4 oCol;\n"
    "void main() { float y = 1.1644 * (texture(tA, vUv).r - 0.0627), u = texture(tB, vUv).r - 0.502, v = texture(tC, vUv).r - 0.502;\n"
    "  oCol = vec4(clamp(vec3(y + 1.596 * v, y - 0.3918 * u - 0.813 * v, y + 2.0172 * u), 0.0, 1.0), 1.0); }\n";
// A cut-out of the frame, up to three texels of it averaged each way when it shrinks.
const char *CROP =
    "#version 300 es\n"
    "precision highp float; uniform sampler2D tA; uniform vec3 q[2]; uniform vec4 s; in vec2 vAt; out vec4 oCol;\n"
    "vec3 g(vec2 u) { vec2 e = step(vec2(0.0), u) * step(u, vec2(1.0)); return texture(tA, u).rgb * e.x * e.y; }\n"
    "void main() { vec2 u = vec2(dot(q[0], vec3(vAt, 1.0)), dot(q[1], vec3(vAt, 1.0)));\n"
    "  oCol = vec4((g(u) * 2.0 + g(u + s.xy) + g(u - s.xy) + g(u + s.zw) + g(u - s.zw)) / 6.0, 1.0); }\n";
}  // namespace

struct SbGl {
  bool bad = false;
  Program in_oes, in_2d, in_yuv, crop, copy, soft, paint, blur, back, spread, final_;
  GLuint quad = 0, dyn = 0, vao = 0, out_fbo = 0, lut = 0, seg = 0;
  GLuint plane[3] = {};
  Target rgb, full, small_[2], mask[2], back_[2], cut[SB_MAX_FACES + 2];
  int lut_v = -1, seg_v = -1;
  int w = 0, h = 0;
  bool have = false;
  std::vector<uint8_t> px;

  GLuint shader(GLenum kind, const char *src) {
    GLuint s = glCreateShader(kind);
    glShaderSource(s, 1, &src, nullptr);
    glCompileShader(s);
    GLint ok = 0;
    glGetShaderiv(s, GL_COMPILE_STATUS, &ok);
    if (!ok) {
      char log[1024] = "";
      glGetShaderInfoLog(s, sizeof log, nullptr, log);
      LOG("shader: %s", log);
      bad = true;
    }
    return s;
  }
  Program program(const char *vs, const char *fs) {
    Program p;
    p.id = glCreateProgram();
    GLuint v = shader(GL_VERTEX_SHADER, vs), f = shader(GL_FRAGMENT_SHADER, fs);
    glAttachShader(p.id, v);
    glAttachShader(p.id, f);
    glLinkProgram(p.id);
    glDeleteShader(v);
    glDeleteShader(f);
    GLint ok = 0;
    glGetProgramiv(p.id, GL_LINK_STATUS, &ok);
    if (!ok) { bad = true; LOG("a program didn't link"); return p; }
    glUseProgram(p.id);
    p.p = glGetUniformLocation(p.id, "p");
    p.q = glGetUniformLocation(p.id, "q");
    p.m = glGetUniformLocation(p.id, "m");
    const char *t[] = {"tA", "tB", "tC", "tD", "tE", "tL"};
    for (int i = 0; i < 6; i++) {
      GLint at = glGetUniformLocation(p.id, t[i]);
      if (at >= 0) glUniform1i(at, i);
    }
    return p;
  }
  Program pass(const char *name) {
    std::string fs = std::string(SB_GLSL_HEAD) + SB_BODY + "void main() { oCol = f_" + name + "(vUv, vAt, vCol); }\n";
    return program(SB_GLSL_VERTEX, fs.c_str());
  }
  void params(GLenum target, GLenum filter) {
    glTexParameteri(target, GL_TEXTURE_MIN_FILTER, filter);
    glTexParameteri(target, GL_TEXTURE_MAG_FILTER, filter);
    glTexParameteri(target, GL_TEXTURE_WRAP_S, GL_CLAMP_TO_EDGE);
    glTexParameteri(target, GL_TEXTURE_WRAP_T, GL_CLAMP_TO_EDGE);
    if (target == GL_TEXTURE_3D) glTexParameteri(target, GL_TEXTURE_WRAP_R, GL_CLAMP_TO_EDGE);
  }
  void size(Target &t, int w_, int h_) {
    if (t.w == w_ && t.h == h_) return;
    drop(t);
    glGenTextures(1, &t.tex);
    glBindTexture(GL_TEXTURE_2D, t.tex);
    glTexImage2D(GL_TEXTURE_2D, 0, GL_RGBA8, w_, h_, 0, GL_RGBA, GL_UNSIGNED_BYTE, nullptr);
    params(GL_TEXTURE_2D, GL_LINEAR);
    glGenFramebuffers(1, &t.fbo);
    glBindFramebuffer(GL_FRAMEBUFFER, t.fbo);
    glFramebufferTexture2D(GL_FRAMEBUFFER, GL_COLOR_ATTACHMENT0, GL_TEXTURE_2D, t.tex, 0);
    if (glCheckFramebufferStatus(GL_FRAMEBUFFER) != GL_FRAMEBUFFER_COMPLETE) bad = true;
    t.w = w_;
    t.h = h_;
  }
  void drop(Target &t) {
    if (t.fbo) glDeleteFramebuffers(1, &t.fbo);
    if (t.tex) glDeleteTextures(1, &t.tex);
    t = Target();
  }
  void bind(int unit, GLuint tex, GLenum target = GL_TEXTURE_2D) {
    glActiveTexture(GL_TEXTURE0 + unit);
    glBindTexture(target, tex);
  }
  void to(GLuint fbo, int w_, int h_) {
    glBindFramebuffer(GL_FRAMEBUFFER, fbo);
    glViewport(0, 0, w_, h_);
    // The tile's old picture isn't needed: phones' GPUs would load it back first.
    GLenum a = GL_COLOR_ATTACHMENT0;
    glInvalidateFramebuffer(GL_FRAMEBUFFER, 1, &a);
  }
  void draw_quad() {
    glBindBuffer(GL_ARRAY_BUFFER, quad);
    glEnableVertexAttribArray(0);
    glDisableVertexAttribArray(1);
    glVertexAttribPointer(0, 4, GL_FLOAT, GL_FALSE, 0, nullptr);
    glDrawArrays(GL_TRIANGLE_STRIP, 0, 4);
  }
  void draw_list(const float *v, int n, bool colour) {
    const int per = colour ? 6 : 4;
    glBindBuffer(GL_ARRAY_BUFFER, dyn);
    glBufferData(GL_ARRAY_BUFFER, GLsizeiptr(n) * per * 4, v, GL_STREAM_DRAW);
    glEnableVertexAttribArray(0);
    if (colour) {
      glEnableVertexAttribArray(1);
      glVertexAttribPointer(0, 2, GL_FLOAT, GL_FALSE, 24, nullptr);
      glVertexAttribPointer(1, 4, GL_FLOAT, GL_FALSE, 24, reinterpret_cast<const void *>(8));
    } else {
      glDisableVertexAttribArray(1);
      glVertexAttribPointer(0, 4, GL_FLOAT, GL_FALSE, 16, nullptr);
    }
    glDrawArrays(GL_TRIANGLES, 0, n);
  }
  void use(const Program &p, const float *all, float x = 0, float y = 0) {
    glUseProgram(p.id);
    if (p.p >= 0 && all) glUniform4fv(p.p, SB_VECS, all);
    if (p.q >= 0) glUniform4f(p.q, x, y, 0, 0);
  }
  /** `t[0]` through a two-way pass and back, `rounds` times; each round `grow` times as wide as the last. */
  void both(const Program &p, Target t[2], const float *all, float step, int rounds, float grow = 1) {
    for (int i = 1; i < rounds; i++) step /= grow;
    for (int i = 0; i < rounds * 2; i++) {
      Target &a = t[i % 2], &b = t[1 - i % 2];
      to(b.fbo, b.w, b.h);
      use(p, all, i % 2 ? 0 : step / a.w, i % 2 ? step / a.h : 0);
      bind(0, a.tex);
      draw_quad();
      if (i % 2) step *= grow;
    }
  }
};

extern "C" SbGl *sbgl_create(void *(*loader)(const char *)) {
  if (!SB_GL_LOAD(loader)) return nullptr;
  SbGl *g = new SbGl();
  while (glGetError() != GL_NO_ERROR) {}
#ifdef __ANDROID__
  g->in_oes = g->program(IN_VERTEX, IN_OES);
#endif
  g->in_2d = g->program(IN_VERTEX, IN_2D);
  g->crop = g->program(SB_GLSL_VERTEX, CROP);
  if (g->crop.id) g->crop.m = glGetUniformLocation(g->crop.id, "s");
  g->copy = g->pass("copy");
  g->soft = g->pass("soft");
  g->paint = g->pass("paint");
  g->blur = g->pass("blur");
  g->back = g->pass("back");
  g->spread = g->pass("spread");
  g->final_ = g->pass("final");
  glGenVertexArrays(1, &g->vao);
  glBindVertexArray(g->vao);
  glGenBuffers(1, &g->quad);
  glGenBuffers(1, &g->dyn);
  glBindBuffer(GL_ARRAY_BUFFER, g->quad);
  glBufferData(GL_ARRAY_BUFFER, sizeof QUAD, QUAD, GL_STATIC_DRAW);
  glGenFramebuffers(1, &g->out_fbo);
  glGenTextures(1, &g->lut);
  glBindTexture(GL_TEXTURE_3D, g->lut);
  g->params(GL_TEXTURE_3D, GL_LINEAR);
  glGenTextures(1, &g->seg);
  glBindTexture(GL_TEXTURE_2D, g->seg);
  g->params(GL_TEXTURE_2D, GL_LINEAR);
  glDisable(GL_BLEND); glDisable(GL_DEPTH_TEST); glDisable(GL_CULL_FACE); glDisable(GL_SCISSOR_TEST); glDisable(GL_DITHER);
  if (g->bad || glGetError() != GL_NO_ERROR) {
    sbgl_destroy(g);
    return nullptr;
  }
  return g;
}

extern "C" void sbgl_destroy(SbGl *g) {
  if (!g) return;
  for (Program *p : {&g->in_oes, &g->in_2d, &g->in_yuv, &g->crop, &g->copy, &g->soft, &g->paint, &g->blur, &g->back, &g->spread, &g->final_})
    if (p->id) glDeleteProgram(p->id);
  for (Target *t : {&g->rgb, &g->full, &g->small_[0], &g->small_[1], &g->mask[0], &g->mask[1], &g->back_[0], &g->back_[1], &g->cut[0], &g->cut[1], &g->cut[2], &g->cut[3], &g->cut[4]}) g->drop(*t);
  glDeleteFramebuffers(1, &g->out_fbo);
  if (g->plane[0]) glDeleteTextures(3, g->plane);
  glDeleteTextures(1, &g->lut);
  glDeleteTextures(1, &g->seg);
  glDeleteBuffers(1, &g->quad);
  glDeleteBuffers(1, &g->dyn);
  glDeleteVertexArrays(1, &g->vao);
  delete g;
}

static void take_in(SbGl *g, unsigned tex, int external, const float m[16]) {
  const Program &p = external ? g->in_oes : g->in_2d;
  glUseProgram(p.id);
  glUniformMatrix4fv(p.m, 1, GL_FALSE, m);
  const float same[6] = {1, 0, 0, 0, 1, 0};
  glUniform3fv(p.q, 2, same);
  g->bind(0, tex, external ? GL_TEXTURE_EXTERNAL_OES : GL_TEXTURE_2D);
  g->draw_quad();
}

extern "C" int sbgl_frame(SbGl *g, SbEngine *e, unsigned tex, int external, const float m[16], int w, int h, int rotation, double ms, unsigned target) {
  int crops = sb_begin(e, w, h, rotation, ms);
  if (crops < 0) return 0;
  glBindVertexArray(g->vao);
  g->w = w;
  g->h = h;
  g->size(g->full, w, h);
  g->to(g->full.fbo, w, h);
  take_in(g, tex, external, m);
  g->have = true;

  // The networks' cut-outs, small ones, read back on the spot: all drawn first, so the phone waits once.
  Target *cut[SB_MAX_FACES + 2] = {};
  int faces = 0;
  for (int i = 0; i < crops; i++) {
    SbCrop c;
    sb_crop(e, i, &c);
    cut[i] = &g->cut[c.model == SB_MESH ? faces++ : c.model == SB_DETECTOR ? SB_MAX_FACES : SB_MAX_FACES + 1];
    g->size(*cut[i], c.width, c.height);
    g->to(cut[i]->fbo, c.width, c.height);
    glUseProgram(g->crop.id);
    glUniform3fv(g->crop.q, 2, c.m);
    // How far apart the texels of the cut-out are on the frame: a third of it each way.
    float k = 0.34f / c.width;
    glUniform4f(g->crop.m, c.m[0] * k, c.m[3] * k, c.m[1] * k, c.m[4] * k);
    g->bind(0, g->full.tex);
    g->draw_quad();
  }
  glPixelStorei(GL_PACK_ALIGNMENT, 4);
  for (int i = 0; i < crops; i++) {
    glBindFramebuffer(GL_FRAMEBUFFER, cut[i]->fbo);
    g->px.resize(cut[i]->w * cut[i]->h * 4);
    glReadPixels(0, 0, cut[i]->w, cut[i]->h, GL_RGBA, GL_UNSIGNED_BYTE, g->px.data());
    sb_crop_done(e, i, g->px.data(), cut[i]->w * 4);
  }

  SbDraw d;
  sb_finish(e, &d);
  if (d.blur) {
    for (Target &t : g->small_) g->size(t, d.small_w, d.small_h);
    g->to(g->small_[0].fbo, d.small_w, d.small_h);
    g->use(g->copy, nullptr);
    g->bind(0, g->full.tex);
    g->draw_quad();
    g->both(g->soft, g->small_, d.p, d.blur_step, d.blur_rounds);
  }
  if (d.mask) {
    for (Target &t : g->mask) g->size(t, d.mask_w, d.mask_h);
    g->to(g->mask[0].fbo, d.mask_w, d.mask_h);
    glClearColor(0, 0, 0, 0);
    glClear(GL_COLOR_BUFFER_BIT);
    g->use(g->paint, nullptr);
    g->draw_list(d.mask_v, d.mask_n, true);
    g->both(g->blur, g->mask, nullptr, d.mask_step, 1);
  }
  if (d.segment) {
    g->bind(3, g->seg);
    if (g->seg_v != d.seg_version) {
      glPixelStorei(GL_UNPACK_ALIGNMENT, 1);
      glTexImage2D(GL_TEXTURE_2D, 0, GL_R8, 256, 256, 0, GL_RED, GL_UNSIGNED_BYTE, d.seg);
      g->seg_v = d.seg_version;
    }
    int bw = d.small_w / 2, bh = d.small_h / 2;
    for (Target &t : g->back_) g->size(t, bw, bh);
    g->to(g->back_[0].fbo, bw, bh);
    g->use(g->back, d.p);
    g->bind(0, g->full.tex);
    g->draw_quad();
    g->both(g->spread, g->back_, nullptr, d.bg_step, 4, 2);
  }
  if (d.lut) {
    g->bind(5, g->lut, GL_TEXTURE_3D);
    if (g->lut_v != d.lut_version) {
      glPixelStorei(GL_UNPACK_ALIGNMENT, 4);
      glTexImage3D(GL_TEXTURE_3D, 0, GL_RGBA8, SB_LUT, SB_LUT, SB_LUT, 0, GL_RGBA, GL_UNSIGNED_BYTE, d.lut_rgba);
      g->lut_v = d.lut_version;
    }
  }
  glBindFramebuffer(GL_FRAMEBUFFER, g->out_fbo);
  glFramebufferTexture2D(GL_FRAMEBUFFER, GL_COLOR_ATTACHMENT0, GL_TEXTURE_2D, target, 0);
  g->to(g->out_fbo, w, h);
  g->use(g->final_, d.p);
  g->bind(0, g->full.tex);
  g->bind(1, g->small_[0].tex);
  g->bind(2, g->mask[0].tex);
  g->bind(4, g->back_[0].tex);
  g->draw_quad();
  if (d.warp_n) g->draw_list(d.warp_v, d.warp_n, false);
  glFramebufferTexture2D(GL_FRAMEBUFFER, GL_COLOR_ATTACHMENT0, GL_TEXTURE_2D, 0, 0);
  glBindFramebuffer(GL_FRAMEBUFFER, 0);
  glActiveTexture(GL_TEXTURE0);
  if (g->bad || glGetError() != GL_NO_ERROR) return -1;
  return 1;
}

extern "C" unsigned sbgl_planes(SbGl *g, const uint8_t *y, int ys, const uint8_t *u, int us, const uint8_t *v, int vs, int w, int h) {
  if (!g->in_yuv.id) g->in_yuv = g->program(IN_VERTEX, IN_YUV);
  if (!g->plane[0]) {
    glGenTextures(3, g->plane);
    for (GLuint t : g->plane) {
      glBindTexture(GL_TEXTURE_2D, t);
      g->params(GL_TEXTURE_2D, GL_LINEAR);
    }
  }
  glBindVertexArray(g->vao);
  const uint8_t *data[3] = {y, u, v};
  const int stride[3] = {ys, us, vs};
  glPixelStorei(GL_UNPACK_ALIGNMENT, 1);
  for (int i = 0; i < 3; i++) {
    g->bind(i, g->plane[i]);
    glPixelStorei(GL_UNPACK_ROW_LENGTH, stride[i]);
    glTexImage2D(GL_TEXTURE_2D, 0, GL_R8, i ? (w + 1) / 2 : w, i ? (h + 1) / 2 : h, 0, GL_RED, GL_UNSIGNED_BYTE, data[i]);
  }
  glPixelStorei(GL_UNPACK_ROW_LENGTH, 0);
  g->size(g->rgb, w, h);
  for (int i = 0; i < 3; i++) g->bind(i, g->plane[i]);
  g->to(g->rgb.fbo, w, h);
  glUseProgram(g->in_yuv.id);
  // Turned over as it is drawn and again by the caller's matrix: the two undo each other, whatever comes after is alike.
  const float same[16] = {1, 0, 0, 0, 0, 1, 0, 0, 0, 0, 1, 0, 0, 0, 0, 1}, id[6] = {1, 0, 0, 0, 1, 0};
  glUniformMatrix4fv(g->in_yuv.m, 1, GL_FALSE, same);
  glUniform3fv(g->in_yuv.q, 2, id);
  g->draw_quad();
  return g->bad || glGetError() != GL_NO_ERROR ? 0 : g->rgb.tex;
}

extern "C" int sbgl_original(SbGl *g, int w, int h, int rotation, uint8_t *out) {
  if (!g->have || !g->full.tex) return 0;
  glBindVertexArray(g->vao);
  Target t;
  g->size(t, w, h);
  g->to(t.fbo, w, h);
  glUseProgram(g->crop.id);
  const float up[4][6] = {{1, 0, 0, 0, 1, 0}, {0, 1, 0, -1, 0, 1}, {-1, 0, 1, 0, -1, 1}, {0, -1, 1, 1, 0, 0}};
  const float *m = up[((rotation / 90) % 4 + 4) % 4];
  glUniform3fv(g->crop.q, 2, m);
  float a = 0.34f / w, b = 0.34f / h;
  glUniform4f(g->crop.m, m[0] * a, m[3] * a, m[1] * b, m[4] * b);
  g->bind(0, g->full.tex);
  g->draw_quad();
  glPixelStorei(GL_PACK_ALIGNMENT, 4);
  glReadPixels(0, 0, w, h, GL_RGBA, GL_UNSIGNED_BYTE, out);
  glBindFramebuffer(GL_FRAMEBUFFER, 0);
  g->drop(t);
  return glGetError() == GL_NO_ERROR;
}
