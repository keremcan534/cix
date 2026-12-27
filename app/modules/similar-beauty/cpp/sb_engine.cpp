// The engine: one frame after another (sb_core.h). It asks for the networks' cut-outs, runs the networks off the
// camera's thread, keeps the faces steady (sb_face), and turns the settings into what is drawn (sb_warp, sb_look, here).
#include <atomic>
#include <algorithm>
#include <chrono>
#include <condition_variable>
#include <functional>
#include <mutex>
#include <string.h>
#include <thread>
#include "sb_warp.h"

namespace sb {
static double now_ms() {
  using namespace std::chrono;
  return duration<double, std::milli>(steady_clock::now().time_since_epoch()).count();
}

/** One job at a time on its own thread; `inline_` (the tests) runs it on the spot. */
class Worker {
 public:
  explicit Worker(bool inline_) : inline_(inline_) {
    if (!inline_) t_ = std::thread([this] { loop(); });
  }
  ~Worker() {
    if (inline_) return;
    { std::lock_guard<std::mutex> l(m_); quit_ = true; }
    cv_.notify_all();
    t_.join();
  }
  bool busy() { std::lock_guard<std::mutex> l(m_); return busy_; }
  void run(std::function<void()> job) {
    if (inline_) return job();
    { std::lock_guard<std::mutex> l(m_); job_ = std::move(job); busy_ = true; }
    cv_.notify_all();
  }
  /** Waits at most `ms` for the job to end. */
  bool wait(double ms) {
    if (inline_) return true;
    std::unique_lock<std::mutex> l(m_);
    return done_.wait_for(l, std::chrono::duration<double, std::milli>(ms), [this] { return !busy_; });
  }

 private:
  void loop() {
    std::unique_lock<std::mutex> l(m_);
    for (;;) {
      cv_.wait(l, [this] { return quit_ || job_; });
      if (quit_) return;
      auto job = std::move(job_);
      job_ = nullptr;
      l.unlock();
      job();
      l.lock();
      busy_ = false;
      done_.notify_all();
    }
  }
  bool inline_, busy_ = false, quit_ = false;
  std::mutex m_;
  std::condition_variable cv_, done_;
  std::function<void()> job_;
  std::thread t_;
};

enum { FRAME = 256, DETECT = 128 };

/** A face's cut-out on its way through the mesh network, and what came of it. */
struct MeshJob {
  int slot = -1;
  Roi roi{};
  double at = 0;
  std::vector<uint8_t> px;
  bool ok = false, ready = false;
  float score = 0;
  P3 raw[SB_LANDMARKS];   // in the cut-out's own pixels
  P3 up[SB_LANDMARKS];    // in upright pixels
};
}  // namespace sb

using namespace sb;

struct SbEngine {
  SbRun run;
  void *ctx;
  bool inline_;
  std::vector<float> mesh_in, other_in;
  // --- settings (any thread)
  std::mutex set_m;
  float set_v[SB_PARAMS]{}, set_g[SB_GRADES]{}, set_k = 0;
  int set_n = 0;
  // --- the frame's own copy
  float v[SB_PARAMS]{}, g[SB_GRADES]{}, k = 0;
  int seen_n = -1;
  bool lut_on = false, faces_on = false, warp_on = false, mask_on = false, seg_on = false;
  std::vector<uint8_t> lut;
  int lut_v = 0;
  // --- this frame
  int w = 0, h = 0, rot = 0, uw = 0, uh = 0;
  double t = 0, last_t = 0;
  long frames = 0;
  std::vector<SbCrop> crops;
  std::vector<int> crop_slot;
  // --- faces
  Face face[SB_MAX_FACES];
  double looked = -1e9;     // when the detector last looked
  std::vector<MeshJob> jobs;
  bool mesh_out = false;
  std::vector<uint8_t> det_px, seg_px;
  double det_at = 0;
  std::vector<Box> found;
  bool det_out = false, det_ready = false, seg_out = false, seg_ready = false;
  std::vector<float> seg_f;
  std::vector<uint8_t> seg_now, seg_new;
  int seg_v = 0;
  double seg_at = -1e9;
  // --- the networks' time
  float mesh_ms = 12;
  // --- the governor
  int step = 0;
  float mean = 8;
  int warm = 0;
  double slow_since = 0, fast_since = 0, rest_until = 0, climbed = -1e9;
  int climbs = 0;
  // --- drawing
  std::vector<float> mask_v, warp_v;
  Worker mesh, other;  // last: their threads go first
  SbEngine(SbRun r, void *c, bool i) : run(r), ctx(c), inline_(i), mesh(i), other(i) {}

  // Upright pixels <-> the frame's own uv.
  void to_uv(float m[6]) const {
    float a = 1.f / uw, b = 1.f / uh;
    switch (rot) {
      case 90: { float r[6] = {0, b, 0, -a, 0, 1}; memcpy(m, r, sizeof r); break; }
      case 180: { float r[6] = {-a, 0, 1, 0, -b, 1}; memcpy(m, r, sizeof r); break; }
      case 270: { float r[6] = {0, -b, 1, a, 0, 0}; memcpy(m, r, sizeof r); break; }
      default: { float r[6] = {a, 0, 0, 0, b, 0}; memcpy(m, r, sizeof r); }
    }
  }
  static P2 map(const float m[6], P2 p) { return {m[0] * p.x + m[1] * p.y + m[2], m[3] * p.x + m[4] * p.y + m[5]}; }

  /** The cut-out standing with `r`, as a crop of the frame. */
  SbCrop crop_of(int model, int size, const Roi &r) const {
    float u[6]; to_uv(u);
    float c = cosf(r.angle) * r.size, s = sinf(r.angle) * r.size;
    float x0 = r.cx - 0.5f * c + 0.5f * s, y0 = r.cy - 0.5f * s - 0.5f * c;
    // x = x0 + c*a - s*b, y = y0 + s*a + c*b
    SbCrop o{model, size, size, {u[0] * c + u[1] * s, -u[0] * s + u[1] * c, u[0] * x0 + u[1] * y0 + u[2],
                                  u[3] * c + u[4] * s, -u[3] * s + u[4] * c, u[3] * x0 + u[4] * y0 + u[5]}};
    return o;
  }

  void read_settings() {
    std::lock_guard<std::mutex> l(set_m);
    if (seen_n == set_n) return;
    seen_n = set_n;
    memcpy(v, set_v, sizeof v); memcpy(g, set_g, sizeof g); k = set_k;
    bool look = false;
    for (float x : g) look |= x != 0;
    lut_on = (look && k > 0) || v[SB_BRIGHTNESS] || v[SB_CONTRAST] || v[SB_SATURATION] || v[SB_TINT] || v[SB_TEMPERATURE];
    if (lut_on) {
      lut.resize(SB_LUT * SB_LUT * SB_LUT * 4);
      sb_build_lut(v, look ? g : nullptr, k, lut.data());
      // Counted across the engines: a drawing side that outlives one never takes a new table for the old.
      static std::atomic<int> tables{0};
      lut_v = ++tables;
    }
    warp_on = false;
    for (int i = SB_SLIM_FACE; i <= SB_SMILE; i++)
      if (i != SB_BRIGHT_EYES && v[i] != 0) warp_on = true;
    mask_on = v[SB_SMOOTH] || v[SB_WHITEN] || v[SB_GLOW] || v[SB_DARK_CIRCLES] || v[SB_SMILE_LINES] || v[SB_BRIGHT_EYES] || v[SB_TEETH];
    seg_on = v[SB_BG_BLUR] > 0;
    faces_on = warp_on || mask_on;
  }
  bool anything() const { return lut_on || faces_on || seg_on || v[SB_SHARPNESS] || v[SB_CLARITY] || v[SB_DENOISE]; }

  void run_mesh();
  void take_mesh();
  void take_other();
  void govern(float spent, int heat);
  void masks(const std::vector<std::vector<P3>> &pts, const std::vector<float> &fade);
};

static void to_float(const uint8_t *px, int n, std::vector<float> &out, float k, float b) {
  out.resize(n * 3);
  for (int i = 0; i < n; i++)
    for (int c = 0; c < 3; c++) out[i * 3 + c] = px[i * 4 + c] * k + b;
}

/** Every waiting face through the mesh network (the mesh thread). */
void SbEngine::run_mesh() {
  double t0 = now_ms();
  int n = 0;
  for (MeshJob &j : jobs) {
    if (j.ready) continue;
    to_float(j.px.data(), FRAME * FRAME, mesh_in, 1 / 255.f, 0);
    const float *a = nullptr, *b = nullptr;
    j.ok = run(ctx, SB_MESH, mesh_in.data(), &a, &b) == 0 && a;
    if (j.ok) {
      j.score = b ? 1 / (1 + expf(-b[0])) : 1;
      float c = cosf(j.roi.angle), s = sinf(j.roi.angle), q = j.roi.size / FRAME;
      for (int i = 0; i < SB_LANDMARKS; i++) {
        P3 p = {a[i * 3], a[i * 3 + 1], a[i * 3 + 2]};
        j.raw[i] = p;
        float x = (p.x - FRAME / 2.f) * q, y = (p.y - FRAME / 2.f) * q;
        j.up[i] = {j.roi.cx + x * c - y * s, j.roi.cy + x * s + y * c, p.z * q};
      }
    }
    j.ready = true;
    n++;
  }
  if (n) mesh_ms += (float(now_ms() - t0) - mesh_ms) * 0.15f;
}

/** What the mesh thread left, into the faces (the camera's thread; only when it isn't at work). */
void SbEngine::take_mesh() {
  if (!mesh_out || mesh.busy()) return;
  mesh_out = false;
  for (MeshJob &j : jobs) {
    if (!j.ready) continue;
    Face &f = face[j.slot];
    if (!j.ok || j.score < 0.5f) { f.lost = true; continue; }
    // Two places that turned out to be the same face: the first keeps it.
    bool same = false;
    Roi r = roi_of(j.up);
    for (int i = 0; i < j.slot; i++)
      if (face[i].used && !face[i].lost && len(P2{r.cx - face[i].roi.cx, r.cy - face[i].roi.cy}) < 0.25f * r.size) same = true;
    if (same) { f = Face(); continue; }
    f.see(j.up, j.at);
    f.sample_tone(j.px.data(), j.roi, j.raw);
  }
  jobs.clear();
}

void SbEngine::take_other() {
  if ((!det_out && !seg_out) || other.busy()) return;
  if (det_out && det_ready) {
    for (const Box &b : found) {
      Roi r = roi_of(b);
      bool known = false;
      int free_ = -1;
      for (int i = SB_MAX_FACES - 1; i >= 0; i--) {
        Face &f = face[i];
        if (!f.used) { free_ = i; continue; }
        if (len(P2{f.roi.cx - r.cx, f.roi.cy - r.cy}) < 0.3f * std::max(r.size, f.roi.size)) {
          // A face the mesh lost is found again where it is now.
          if (f.lost) f.roi = r;
          known = true;
        }
      }
      if (known || free_ < 0) continue;
      if (b.x1 - b.x0 < 0.05f * std::min(uw, uh)) continue;  // too far away for anything to show
      Face &f = face[free_];
      f = Face();
      f.used = true;
      f.lost = true;  // until the mesh sees it
      f.at = det_at;
      f.roi = r;
    }
  }
  if (seg_out && seg_ready) { seg_now.swap(seg_new); seg_v++; }
  det_out = seg_out = det_ready = seg_ready = false;
}

/** Slower than the frame allows or a hot phone: a step down, less work each; quick and cool for long: a step up. */
void SbEngine::govern(float spent, int heat) {
  mean += (spent - mean) * 0.08f;
  if (frames < 20) { slow_since = fast_since = t; return; }
  bool slow = mean > 21 || heat >= 2 || (heat == 1 && mean > 14), fast = mean < 11 && heat == 0;
  if (!slow) slow_since = t;
  if (!fast) fast_since = t;
  double wait = heat >= 3 ? 400 : 1200;
  // Warm alone asks for the lighter steps; only a slow or a very hot phone gives the effect a rest.
  int last = mean > 21 || heat >= 3 ? 4 : 2;
  if (t - slow_since > wait && step < last) {
    // Had climbed a moment ago: that step is too much for this phone; the next climb waits longer.
    if (t - climbed < 8000) climbs++;
    step++;
    slow_since = fast_since = t;
    mean = std::min(mean, 18.f);
    if (step == 4) rest_until = t + 10000;
  } else if (step > 0 && step < 4 && t - fast_since > 8000.0 * (1 + 2 * std::min(climbs, 4))) {
    step--;
    climbed = t;
    fast_since = slow_since = t;
  }
}

// ---------------------------------------------------------------------------------------------- the skin's mask
static const int OVAL[] = {10, 338, 297, 332, 284, 251, 389, 356, 454, 323, 361, 288, 397, 365, 379, 378, 400, 377, 152, 148, 176, 149, 150, 136, 172, 58, 132, 93, 234, 127, 162, 21, 54, 103, 67, 109};
static const int EYE_R[] = {33, 7, 163, 144, 145, 153, 154, 155, 133, 173, 157, 158, 159, 160, 161, 246};
static const int EYE_L[] = {263, 249, 390, 373, 374, 380, 381, 382, 362, 398, 384, 385, 386, 387, 388, 466};
static const int LIPS_OUT[] = {61, 146, 91, 181, 84, 17, 314, 405, 321, 375, 291, 409, 270, 269, 267, 0, 37, 39, 40, 185};
static const int LIPS_IN[] = {78, 95, 88, 178, 87, 14, 317, 402, 318, 324, 308, 415, 310, 311, 312, 13, 82, 81, 80, 191};
static const int BROW_R[] = {70, 63, 105, 66, 107, 55, 65, 52, 53, 46};
static const int BROW_L[] = {300, 293, 334, 296, 336, 285, 295, 282, 283, 276};
static const int UNDER_R[] = {111, 117, 118, 119, 120, 121, 128};
static const int UNDER_L[] = {340, 346, 347, 348, 349, 350, 357};
static const int SMILE_R[] = {129, 203, 206, 216, 212};
static const int SMILE_L[] = {358, 423, 426, 436, 432};

struct Paint {
  std::vector<float> &o;
  float m[6];
  void v(P2 p, const float c[4]) {
    o.push_back(m[0] * p.x + m[1] * p.y + m[2]);
    o.push_back(m[3] * p.x + m[4] * p.y + m[5]);
    o.insert(o.end(), c, c + 4);
  }
  void tri(P2 a, P2 b, P2 c, const float ca[4], const float cb[4], const float cc[4]) { v(a, ca); v(b, cb); v(c, cc); }
  /** A filled ring, `grow` times its own size around its middle. */
  template <int N> void ring(const std::vector<P3> &p, const int (&i)[N], const float c[4], float gx = 1, float gy = 1, P2 ex = {1, 0}) {
    P2 mid{0, 0};
    for (int k : i) mid = mid + P2{p[k].x, p[k].y};
    mid = mid * (1.f / N);
    auto at = [&](int k) {
      P2 d = P2{p[i[k % N]].x, p[i[k % N]].y} - mid, ey = {-ex.y, ex.x};
      return mid + ex * (dot(d, ex) * gx) + ey * (dot(d, ey) * gy);
    };
    for (int k = 0; k < N; k++) tri(mid, at(k), at(k + 1), c, c, c);
  }
  /** A soft line through points: full in the middle, nothing `r` away from it. */
  template <int N> void line(const std::vector<P3> &p, const int (&i)[N], float up, float down, P2 ey, const float base[4], const float c[4]) {
    for (int k = 0; k + 1 < N; k++) {
      P2 a = {p[i[k]].x, p[i[k]].y}, b = {p[i[k + 1]].x, p[i[k + 1]].y};
      P2 a0 = a - ey * up, b0 = b - ey * up, a1 = a + ey * down, b1 = b + ey * down;
      const float *ea = k == 0 ? base : c, *eb = k + 2 == N ? base : c;
      tri(a, b, a0, ea, eb, base); tri(a0, b, b0, base, eb, base);
      tri(a, b, a1, ea, eb, base); tri(a1, b, b1, base, eb, base);
    }
  }
};

/** R: skin, G: eyes and the open mouth, B: under the eyes, A: the smile lines. Painted over each other in order. */
void SbEngine::masks(const std::vector<std::vector<P3>> &pts, const std::vector<float> &fade) {
  mask_v.clear();
  Paint d{mask_v, {}};
  to_uv(d.m);
  for (size_t f = 0; f < pts.size(); f++) {
    const auto &p = pts[f];
    const float k = fade[f];
    Frame3 fr = frame_of(p.data());
    const P2 ex = fr.ex, ey = fr.ey;
    const float w = fr.w;
    const float no[4] = {0, 0, 0, 0}, skin[4] = {k, 0, 0, 0};
    // The face's oval, soft towards its edge, and up over the forehead (the mesh ends well below the hair).
    const int N = sizeof OVAL / sizeof *OVAL;
    P2 mid{0, 0}, in[N], out[N];
    for (int i : OVAL) mid = mid + P2{p[i].x, p[i].y};
    mid = mid * (1.f / N);
    for (int i = 0; i < N; i++) {
      P2 q = {p[OVAL[i]].x, p[OVAL[i]].y}, r = q - mid;
      float n = std::max(1e-3f, len(r)), up = clampf(-dot(r, ey) / n, 0, 1);
      in[i] = q - r * (0.05f * w / n) + r * (up * up * 0.07f * w / n);
      out[i] = q + r * (0.03f * w / n) + r * (up * up * 0.13f * w / n);
    }
    for (int i = 0; i < N; i++) {
      int j = (i + 1) % N;
      d.tri(mid, in[i], in[j], skin, skin, skin);
      d.tri(in[i], in[j], out[i], skin, skin, no);
      d.tri(out[i], in[j], out[j], no, skin, no);
    }
    const float under[4] = {k, 0, k, 0}, lines[4] = {k, 0, 0, k};
    if (v[SB_DARK_CIRCLES] > 0) {
      d.line(p, UNDER_R, 0.045f * w, 0.05f * w, ey, skin, under);
      d.line(p, UNDER_L, 0.045f * w, 0.05f * w, ey, skin, under);
    }
    if (v[SB_SMILE_LINES] > 0) {
      // Across the fold, which runs from the nose's wing down and outwards.
      d.line(p, SMILE_R, 0.035f * w, 0.035f * w, ex, skin, lines);
      d.line(p, SMILE_L, 0.035f * w, 0.035f * w, ex, skin, lines);
    }
    // Kept sharp: brows (partly), eyes with their lashes, lips. The eyes' white and the teeth get their own mark.
    const float brow[4] = {0.15f * k, 0, 0, 0}, eye[4] = {0, k, 0, 0}, lips[4] = {0.12f * k, 0, 0, 0}, mouth[4] = {0, k, 0, 0};
    d.ring(p, BROW_R, brow, 1.05f, 1.25f, ex); d.ring(p, BROW_L, brow, 1.05f, 1.25f, ex);
    d.ring(p, EYE_R, no, 1.25f, 1.75f, ex); d.ring(p, EYE_L, no, 1.25f, 1.75f, ex);
    d.ring(p, EYE_R, eye, 0.96f, 1.0f, ex); d.ring(p, EYE_L, eye, 0.96f, 1.0f, ex);
    d.ring(p, LIPS_OUT, lips, 1.03f, 1.05f, ex);
    P2 a = {p[13].x, p[13].y}, b = {p[14].x, p[14].y};
    if (dot(b - a, ey) > 0.012f * w) d.ring(p, LIPS_IN, mouth, 0.97f, 0.95f, ex);
  }
}

// ---------------------------------------------------------------------------------------------- the outside
extern "C" {
SbEngine *sb_create(SbRun run, void *ctx, int inline_jobs) { return new SbEngine(run, ctx, inline_jobs != 0); }
void sb_destroy(SbEngine *e) { delete e; }

void sb_set(SbEngine *e, const float *values, const float *grade, float strength) {
  std::lock_guard<std::mutex> l(e->set_m);
  for (int i = 0; i < SB_PARAMS; i++) {
    float x = values ? values[i] : 0;
    e->set_v[i] = x == x ? clampf(x, -1, 1) : 0;
  }
  for (int i = 0; i < SB_GRADES; i++) {
    float x = grade ? grade[i] : 0;
    e->set_g[i] = x == x ? clampf(x, -1, 1) : 0;
  }
  e->set_k = strength == strength ? clampf(strength, 0, 1) : 0;
  e->set_n++;
}

int sb_on(SbEngine *e) {
  e->read_settings();
  return e->anything();
}

int sb_begin(SbEngine *e, int width, int height, int rotation, double ms) {
  e->read_settings();
  e->crops.clear();
  e->crop_slot.clear();
  if (!e->anything()) return -1;
  // The camera turned, changed its size or paused: what was followed is no longer there.
  if (e->w != width || e->h != height || e->rot != rotation || ms < e->last_t || ms - e->last_t > 1500) {
    if (e->w) sb_reset(e);
    e->w = width; e->h = height; e->rot = rotation;
    bool side = rotation % 180 != 0;
    e->uw = side ? height : width;
    e->uh = side ? width : height;
  }
  e->t = e->last_t = ms;
  e->frames++;
  if (e->step == 4) {
    if (ms < e->rest_until) return -1;
    e->step = 3;
    e->climbs++;
    e->slow_since = e->fast_since = ms;
    e->mean = 12;
  }
  e->take_mesh();
  e->take_other();
  if (e->faces_on && e->step < 3) {
    // A lost face is given up for good once it has faded.
    for (Face &f : e->face)
      if (f.used && f.lost && ms - f.at > 900) f = Face();
    if (!e->mesh_out && !e->mesh.busy()) {
      int most = e->step == 0 ? SB_MAX_FACES : 1, every = e->step == 0 ? 1 : e->step == 1 ? 2 : 3;
      if (e->frames % every == 0) {
        for (int i = 0; i < SB_MAX_FACES && most > 0; i++) {
          Face &f = e->face[i];
          if (!f.used) continue;
          // With more than one face the others take turns: each is seen every second or third frame.
          if (i > 0 && e->face[0].used && !f.lost && (e->frames + i) % 2) continue;
          Roi r = f.roi;
          if (!f.lost) {
            float dt = clampf(float(ms - f.at), 0, 120);
            r.cx += f.v.x * dt; r.cy += f.v.y * dt;
          }
          MeshJob j;
          j.slot = i; j.roi = r; j.at = ms;
          e->jobs.push_back(std::move(j));
          e->crops.push_back(e->crop_of(SB_MESH, FRAME, r));
          e->crop_slot.push_back(int(e->jobs.size()) - 1);
          most--;
        }
      }
    }
    bool any = false, full = true;
    for (Face &f : e->face) { any |= f.used && !f.lost; full &= f.used && !f.lost; }
    if (!full && !e->det_out && !e->other.busy() && ms - e->looked > (any ? 900 : 90)) {
      e->looked = e->det_at = ms;
      e->det_out = true;
      float side = float(std::max(e->uw, e->uh));
      e->crops.push_back(e->crop_of(SB_DETECTOR, DETECT, {e->uw / 2.f, e->uh / 2.f, side, 0}));
      e->crop_slot.push_back(-1);
    }
  }
  if (e->seg_on && e->step < 3 && !e->other.busy() && !e->seg_out && ms - e->seg_at > (e->step == 0 ? 30 : 90)) {
    e->seg_at = ms;
    e->seg_out = true;
    float u[6]; e->to_uv(u);
    SbCrop c{SB_SEGMENT, FRAME, FRAME, {u[0] * e->uw, u[1] * e->uh, u[2], u[3] * e->uw, u[4] * e->uh, u[5]}};
    e->crops.push_back(c);
    e->crop_slot.push_back(-1);
  }
  return int(e->crops.size());
}

void sb_crop(SbEngine *e, int i, SbCrop *out) { *out = e->crops[i]; }

void sb_crop_done(SbEngine *e, int i, const uint8_t *rgba, int stride) {
  const SbCrop &c = e->crops[i];
  std::vector<uint8_t> &to = c.model == SB_MESH ? e->jobs[e->crop_slot[i]].px : c.model == SB_DETECTOR ? e->det_px : e->seg_px;
  to.resize(c.width * c.height * 4);
  for (int y = 0; y < c.height; y++) memcpy(&to[y * c.width * 4], rgba + y * stride, c.width * 4);
  if (i + 1 < int(e->crops.size())) return;
  // The last one is in: the networks start.
  if (!e->jobs.empty() && !e->mesh_out) {
    e->mesh_out = true;
    e->mesh.run([e] { e->run_mesh(); });
  }
  if (e->det_out || e->seg_out) {
    e->other.run([e] {
      const float *a = nullptr, *b = nullptr;
      if (e->det_out) {
        to_float(e->det_px.data(), DETECT * DETECT, e->other_in, 1 / 127.5f, -1);
        e->found.clear();
        if (e->run(e->ctx, SB_DETECTOR, e->other_in.data(), &a, &b) == 0 && a && b)
          e->found = decode_faces(a, b, e->uw / 2.f, e->uh / 2.f, float(std::max(e->uw, e->uh)));
        e->det_ready = true;
      }
      if (e->seg_out) {
        to_float(e->seg_px.data(), FRAME * FRAME, e->other_in, 1 / 255.f, 0);
        if (e->run(e->ctx, SB_SEGMENT, e->other_in.data(), &a, &b) == 0 && a) {
          const int n = FRAME * FRAME;
          bool first = e->seg_f.size() != size_t(n);
          if (first) e->seg_f.assign(a, a + n);
          e->seg_new.resize(n);
          for (int q = 0; q < n; q++) {
            // Steady where it wavers, quick where it is sure of a change.
            float d = a[q] - e->seg_f[q];
            e->seg_f[q] += d * clampf(0.35f + fabsf(d) * 1.1f, 0, 1);
            e->seg_new[q] = uint8_t(clampf(e->seg_f[q], 0, 1) * 255 + 0.5f);
          }
          e->seg_ready = true;
        }
      }
    });
  }
}

void sb_finish(SbEngine *e, SbDraw *o) {
  memset(o, 0, sizeof *o);
  // A phone whose mesh is quick waits for it, so the shape sits on this very frame; else the faces are carried on.
  if (e->mesh_out && (e->mesh_ms < 14 || e->inline_)) e->mesh.wait(16);
  e->take_mesh();
  if (e->inline_) e->take_other();
  const float *v = e->v;
  float u[6];
  e->to_uv(u);
  std::vector<std::vector<P3>> pts;
  std::vector<float> fade;
  std::vector<const Face *> who;
  if (e->faces_on)
    for (Face &f : e->face) {
      if (!f.used) continue;
      double dt = f.drawn ? clampf(float(e->t - f.drawn), 0, 100) : 33;
      f.drawn = e->t;
      bool there = !f.lost && e->t - f.at < 400;
      f.presence = clampf(f.presence + float(dt) / (there ? 160.f : -220.f), 0, 1);
      if (e->inline_ && there) f.presence = 1;
      if (f.presence <= 0 || f.tone.y != f.tone.y) continue;
      std::vector<P3> p(SB_LANDMARKS);
      f.at_time(e->t, p.data());
      pts.push_back(std::move(p));
      fade.push_back(smoothf(0, 1, f.presence));
      who.push_back(&f);
    }
  const bool light = e->step >= 2;
  float *p = o->p;
  // --- the shape
  e->warp_v.clear();
  if (e->warp_on && !pts.empty()) {
    std::vector<std::vector<Bump>> b(pts.size());
    for (size_t i = 0; i < pts.size(); i++) bumps_of(pts[i].data(), v, fade[i], b[i]);
    warp_mesh(b, float(e->uw), float(e->uh), u, e->step == 0 ? 56 : 40, e->warp_v);
  }
  o->warp_v = e->warp_v.data();
  o->warp_n = int(e->warp_v.size() / 4);
  // --- the skin
  const bool rest3 = e->step >= 3;
  o->mask = e->mask_on && !pts.empty();
  if (o->mask) {
    e->masks(pts, fade);
    o->mask_v = e->mask_v.data();
    o->mask_n = int(e->mask_v.size() / 6);
  }
  float big = 0;  // the largest face's width, in upright pixels
  for (auto &q : pts) big = std::max(big, frame_of(q.data()).w);
  const bool soft = o->mask && (v[SB_SMOOTH] || v[SB_DARK_CIRCLES] || v[SB_SMILE_LINES] || v[SB_GLOW]);
  o->blur = soft || (v[SB_CLARITY] > 0 && !light);
  // The soft copy: small enough to be quick, a face in it about 150 pixels wide.
  float ls = float(std::max(e->w, e->h));
  float want = big > 0 ? 170 / big * ls : 480;
  float small_ = clampf(want, 320, std::min(ls, light ? 480.f : 640.f));
  auto even = [](float x) { return std::max(16, int(x / 8 + 0.5f) * 8); };
  o->small_w = even(e->w * small_ / ls); o->small_h = even(e->h * small_ / ls);
  float face_small = big > 0 ? big * small_ / ls : 150;
  o->blur_step = clampf(face_small / 95, 0.8f, 2.6f);
  o->blur_rounds = light ? 1 : 2;
  o->mask_w = even(e->w * 384 / ls); o->mask_h = even(e->h * 384 / ls);
  o->mask_step = clampf((big > 0 ? big * 384 / ls : 100) / 120, 0.5f, 1.6f);
  // --- the background
  o->segment = e->seg_on && !e->seg_now.empty() && !rest3;
  o->seg = e->seg_now.data();
  o->seg_version = e->seg_v;
  o->bg_step = 0.8f + 2.4f * v[SB_BG_BLUR];  // of the widest of four rounds, each twice the one before
  // --- the colours
  o->lut = e->lut_on;
  o->lut_rgba = e->lut.data();
  o->lut_version = e->lut_v;
  // --- the shader's numbers (sb_shaders.h)
  p[0] = v[SB_SMOOTH]; p[1] = v[SB_WHITEN]; p[2] = v[SB_GLOW]; p[3] = v[SB_BRIGHT_EYES];
  p[4] = v[SB_DARK_CIRCLES]; p[5] = v[SB_SMILE_LINES]; p[6] = v[SB_TEETH]; p[7] = o->lut ? 1.f : 0.f;
  p[8] = light ? 0 : v[SB_SHARPNESS]; p[9] = light ? 0 : v[SB_CLARITY]; p[10] = light ? 0 : v[SB_DENOISE]; p[11] = o->segment ? smoothf(0, 0.12f, v[SB_BG_BLUR]) : 0;
  p[12] = 1.f / e->w; p[13] = 1.f / e->h; p[14] = 1.f / o->small_w; p[15] = 1.f / o->small_h;
  p[16] = o->mask ? float(pts.size()) : 0; p[17] = float(e->frames % 64) * 0.37f; p[18] = clampf(big / 260, 0.75f, 2.4f); p[19] = o->blur ? 1.f : 0.f;
  // Where the faces are, in the frame's own pixels, and their skin's colour.
  for (size_t i = 0; i < pts.size() && i < SB_MAX_FACES; i++) {
    Frame3 f = frame_of(pts[i].data());
    P2 c = {pts[i][1].x * 0.5f + pts[i][168].x * 0.5f, pts[i][1].y * 0.5f + pts[i][168].y * 0.5f};
    P2 q = SbEngine::map(u, c), d = SbEngine::map(u, c + f.ey * 10.f) - q;
    d = {d.x * e->w, d.y * e->h};
    float n = std::max(1e-3f, len(d));
    float *r = p + 24 + i * 12;
    r[0] = q.x * e->w; r[1] = q.y * e->h; r[2] = 1 / f.w; r[3] = fade[i];
    r[4] = who[i]->tone.y; r[5] = who[i]->tone.cb; r[6] = who[i]->tone.cr;
    r[7] = dot(P2{(pts[i][13].x + pts[i][14].x) / 2, (pts[i][13].y + pts[i][14].y) / 2} - c, f.ey) * 0.45f;  // between eyes and mouth
    r[8] = d.x / n; r[9] = d.y / n;
  }
  // The frame's uv -> the segment picture's (upright) uv.
  float *m = p + 60;
  switch (e->rot) {
    case 90: m[0] = 0; m[1] = -1; m[2] = 1; m[4] = 1; m[5] = 0; m[6] = 0; break;
    case 180: m[0] = -1; m[1] = 0; m[2] = 1; m[4] = 0; m[5] = -1; m[6] = 1; break;
    case 270: m[0] = 0; m[1] = 1; m[2] = 0; m[4] = -1; m[5] = 0; m[6] = 1; break;
    default: m[0] = 1; m[4] = 0; m[5] = 1;
  }
}

void sb_done(SbEngine *e, float spent, int heat) { e->govern(spent, heat); }

void sb_reset(SbEngine *e) {
  e->mesh.wait(500);
  e->other.wait(500);
  e->jobs.clear();
  e->found.clear();
  e->mesh_out = e->det_out = e->seg_out = e->det_ready = e->seg_ready = false;
  for (Face &f : e->face) f = Face();
  e->seg_now.clear();
  e->seg_f.clear();
  e->looked = e->seg_at = -1e9;
}

void sb_stats(SbEngine *e, float o[8]) {
  int n = 0;
  for (Face &f : e->face) n += f.used && !f.lost;
  float r[8] = {float(e->step), e->mean, float(n), e->mesh_ms, float(e->frames), 0, 0, 0};
  memcpy(o, r, sizeof r);
}

int sb_face(SbEngine *e, int i, float *out) {
  if (i < 0 || i >= SB_MAX_FACES || !e->face[i].used || e->face[i].lost) return 0;
  memcpy(out, e->face[i].pts, sizeof(P3) * SB_LANDMARKS);
  return 1;
}
}
