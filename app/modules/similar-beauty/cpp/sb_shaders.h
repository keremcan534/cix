// What both phones draw, written once: the same text is compiled as GLSL ES 3.00 on Android (sb_gl.cpp) and as Metal on
// iPhone (../ios/SBMetal.mm). The words that differ (vec3, texture reads) are macros, and in Metal the functions are
// members of a struct that holds the textures. Keep to what both languages read the same: no arrays, no matrices,
// vectors in min/max/clamp of the same size.
//
// Every texture is in frame uv, (0,0) the picture's first pixel. `uv` is what is seen here, `at` where it is drawn (they
// differ where the face is reshaped). The passes, in order:
//   f_copy      the frame as it came -> full
//   f_copy      full -> small
//   f_soft      small, along q.xy, twice each round: the skin without its spots, its edges kept
//   f_paint     the mask's triangles
//   f_blur      the mask, along q.xy
//   f_back      full and the person's picture -> the background alone (its share in alpha)
//   f_spread    the background, along q.xy, a few rounds: the person's place fills up from the sides
//   f_final     all of it together -> the picture that goes out
#pragma once

#define SB_GLSL_HEAD \
  "#version 300 es\n" \
  "precision highp float; precision highp sampler2D; precision highp sampler3D;\n" \
  "uniform vec4 p[18]; uniform vec4 q;\n" \
  "uniform sampler2D tA; uniform sampler2D tB; uniform sampler2D tC; uniform sampler2D tD; uniform sampler2D tE; uniform sampler3D tL;\n" \
  "in vec2 vUv; in vec2 vAt; in vec4 vCol; out vec4 oCol;\n" \
  "#define TEX(t, c) texture(t, c)\n" \
  "#define FN\n"

/** Where (xy) and what is seen there (zw); the mask gives its colour as well. */
#define SB_GLSL_VERTEX \
  "#version 300 es\n" \
  "layout(location = 0) in vec4 a; layout(location = 1) in vec4 c;\n" \
  "out vec2 vUv; out vec2 vAt; out vec4 vCol;\n" \
  "void main() { gl_Position = vec4(a.xy * 2.0 - 1.0, 0.0, 1.0); vAt = a.xy; vUv = a.zw; vCol = c; }\n"

#define SB_MSL_HEAD \
  "#include <metal_stdlib>\n" \
  "using namespace metal;\n" \
  "#define vec2 float2\n#define vec3 float3\n#define vec4 float4\n" \
  "#define TEX(t, c) t.sample(s, c)\n" \
  "#define FN const\n" \
  "struct V { float4 pos [[position]]; float2 uv; float2 at; float4 col; };\n" \
  "vertex V v_quad(uint i [[vertex_id]], const device float4 *a [[buffer(0)]]) {\n" \
  "  V o; float4 x = a[i]; o.pos = float4(x.x * 2.0 - 1.0, 1.0 - x.y * 2.0, 0.0, 1.0); o.at = x.xy; o.uv = x.zw; o.col = float4(0.0); return o; }\n" \
  "vertex V v_paint(uint i [[vertex_id]], const device float *a [[buffer(0)]]) {\n" \
  "  V o; const device float *x = a + i * 6; o.pos = float4(x[0] * 2.0 - 1.0, 1.0 - x[1] * 2.0, 0.0, 1.0); o.at = o.uv = float2(x[0], x[1]); o.col = float4(x[2], x[3], x[4], x[5]); return o; }\n" \
  "struct Ctx {\n" \
  "  constant float4 *p; float4 q; sampler s;\n" \
  "  texture2d<float> tA; texture2d<float> tB; texture2d<float> tC; texture2d<float> tD; texture2d<float> tE; texture3d<float> tL;\n"

/** After the body: the struct ends and each pass gets its entry. */
#define SB_MSL_ENTRY(name) \
  "fragment float4 e_" name "(V i [[stage_in]], constant float4 *p [[buffer(0)]], constant float4 &q [[buffer(1)]], sampler s [[sampler(0)]],\n" \
  "  texture2d<float> a [[texture(0)]], texture2d<float> b [[texture(1)]], texture2d<float> c [[texture(2)]], texture2d<float> d [[texture(3)]], texture2d<float> e [[texture(4)]], texture3d<float> l [[texture(5)]]) {\n" \
  "  Ctx x{p, q, s, a, b, c, d, e, l}; return x.f_" name "(i.uv, i.at, i.col); }\n"

static const char *SB_BODY = R"SB(
float luma(vec3 c) FN { return dot(c, vec3(0.299, 0.587, 0.114)); }
vec3 sat3(vec3 c) FN { return clamp(c, vec3(0.0), vec3(1.0)); }

vec4 f_copy(vec2 uv, vec2 at, vec4 col) FN { return vec4(TEX(tA, uv).rgb, 1.0); }
vec4 f_paint(vec2 uv, vec2 at, vec4 col) FN { return col; }

vec4 f_blur(vec2 uv, vec2 at, vec4 col) FN {
  vec4 c = TEX(tA, uv) * 0.204;
  c += (TEX(tA, uv + q.xy * 1.41) + TEX(tA, uv - q.xy * 1.41)) * 0.304;
  c += (TEX(tA, uv + q.xy * 3.29) + TEX(tA, uv - q.xy * 3.29)) * 0.094;
  return c;
}

// One neighbour of the soft copy: near in place and near in colour. A dark spot is told from an edge by its size: the
// range is wide enough for a spot, not for a nostril or a hair line.
vec4 near(vec3 me, vec2 uv, float g) FN {
  vec3 c = TEX(tA, uv).rgb;
  vec3 d = c - me;
  float w = g * exp(-dot(d, d) * 52.0);
  return vec4(c * w, w);
}
vec4 f_soft(vec2 uv, vec2 at, vec4 col) FN {
  vec3 me = TEX(tA, uv).rgb;
  vec4 a = vec4(me, 1.0);
  a += near(me, uv + q.xy, 0.94) + near(me, uv - q.xy, 0.94);
  a += near(me, uv + q.xy * 2.0, 0.78) + near(me, uv - q.xy * 2.0, 0.78);
  a += near(me, uv + q.xy * 3.0, 0.57) + near(me, uv - q.xy * 3.0, 0.57);
  a += near(me, uv + q.xy * 4.2, 0.34) + near(me, uv - q.xy * 4.2, 0.34);
  a += near(me, uv + q.xy * 5.6, 0.15) + near(me, uv - q.xy * 5.6, 0.15);
  return vec4(a.rgb / a.a, 1.0);
}

float person(vec2 uv) FN {
  vec2 u = vec2(dot(p[15].xyz, vec3(uv, 1.0)), dot(p[16].xyz, vec3(uv, 1.0)));
  return TEX(tD, u).r;
}
vec4 f_back(vec2 uv, vec2 at, vec4 col) FN {
  // Lights out of focus grow into bright discs: bright spots weigh more.
  float k = 1.0 - smoothstep(0.08, 0.55, person(uv));
  vec3 c = TEX(tA, uv).rgb;
  return vec4(c, k * (0.35 + 0.65 * smoothstep(0.25, 0.8, luma(c))));
}
// Colours stay whole and the share rides in alpha: multiplied together, a dark wall would be left with a few steps.
vec4 share(vec2 uv, float g) FN {
  vec4 c = TEX(tA, uv);
  return vec4(c.rgb, 1.0) * ((c.a + 0.0005) * g);
}
vec4 f_spread(vec2 uv, vec2 at, vec4 col) FN {
  vec4 s = share(uv, 0.204);
  s += share(uv + q.xy * 1.41, 0.304) + share(uv - q.xy * 1.41, 0.304);
  s += share(uv + q.xy * 3.29, 0.094) + share(uv - q.xy * 3.29, 0.094);
  return vec4(s.rgb / s.a, s.a);
}

vec3 look(vec3 c) FN { return TEX(tL, sat3(c) * (32.0 / 33.0) + vec3(0.5 / 33.0)).rgb; }

// tA the frame, tB its soft copy, tC the mask, tD the person, tE the background, tL the colours.
vec4 f_final(vec2 uv, vec2 at, vec4 col) FN {
  vec2 px = p[3].xy;
  vec3 c = TEX(tA, uv).rgb;
  float r = p[4].z;
  vec2 d = px * r;
  vec3 n0 = TEX(tA, uv + vec2(d.x, 0.0)).rgb;
  vec3 n1 = TEX(tA, uv - vec2(d.x, 0.0)).rgb;
  vec3 n2 = TEX(tA, uv + vec2(0.0, d.y)).rgb;
  vec3 n3 = TEX(tA, uv - vec2(0.0, d.y)).rgb;
  vec3 mean = (n0 + n1 + n2 + n3) * 0.25;
  vec3 raw = c;
  float fine = luma(c) - luma(mean);

  if (p[2].z > 0.0) {
    // Grain: alike neighbours are averaged, more so in the dark where a camera is at its noisiest.
    vec2 e = px * 1.5;
    vec4 a = vec4(c, 1.0);
    float tight = mix(900.0, 130.0, p[2].z) * mix(0.6, 1.5, luma(c));
    vec3 x; float w;
    x = n0; w = exp(-dot(x - c, x - c) * tight); a += vec4(x * w, w);
    x = n1; w = exp(-dot(x - c, x - c) * tight); a += vec4(x * w, w);
    x = n2; w = exp(-dot(x - c, x - c) * tight); a += vec4(x * w, w);
    x = n3; w = exp(-dot(x - c, x - c) * tight); a += vec4(x * w, w);
    x = TEX(tA, uv + e).rgb; w = exp(-dot(x - c, x - c) * tight); a += vec4(x * w, w);
    x = TEX(tA, uv - e).rgb; w = exp(-dot(x - c, x - c) * tight); a += vec4(x * w, w);
    x = TEX(tA, uv + vec2(e.x, -e.y)).rgb; w = exp(-dot(x - c, x - c) * tight); a += vec4(x * w, w);
    x = TEX(tA, uv - vec2(e.x, -e.y)).rgb; w = exp(-dot(x - c, x - c) * tight); a += vec4(x * w, w);
    x = TEX(tA, uv + vec2(2.6 * px.x, 0.0)).rgb; w = 0.7 * exp(-dot(x - c, x - c) * tight); a += vec4(x * w, w);
    x = TEX(tA, uv - vec2(2.6 * px.x, 0.0)).rgb; w = 0.7 * exp(-dot(x - c, x - c) * tight); a += vec4(x * w, w);
    x = TEX(tA, uv + vec2(0.0, 2.6 * px.y)).rgb; w = 0.7 * exp(-dot(x - c, x - c) * tight); a += vec4(x * w, w);
    x = TEX(tA, uv - vec2(0.0, 2.6 * px.y)).rgb; w = 0.7 * exp(-dot(x - c, x - c) * tight); a += vec4(x * w, w);
    c = mix(c, a.rgb / a.a, smoothstep(0.0, 0.25, p[2].z));
  }
  vec3 soft = p[4].w > 0.5 ? TEX(tB, uv).rgb : c;
  float skin = 0.0;

  if (p[4].x > 0.5) {
    vec4 m = TEX(tC, uv);
    // Thin marks lose their middle when the mask is softened: they get it back.
    m.gba = clamp(m.gba * vec3(1.35, 1.7, 1.8), vec3(0.0), vec3(1.0));
    // The nearest face: its middle and size, its skin's own colour.
    vec2 here = uv / px;
    vec4 fa = p[6]; vec4 fb = p[7]; vec4 fd = p[8];
    float best = length(here - fa.xy) * fa.z;
    if (p[4].x > 1.5) { float o = length(here - p[9].xy) * p[9].z; if (o < best) { best = o; fa = p[9]; fb = p[10]; fd = p[11]; } }
    if (p[4].x > 2.5) { float o = length(here - p[12].xy) * p[12].z; if (o < best) { best = o; fa = p[12]; fb = p[13]; fd = p[14]; } }
    float y = luma(soft);
    vec2 ch = vec2(0.564 * (soft.b - y), 0.713 * (soft.r - y));
    // Darker skin and shade carry less colour: the skin's colour is looked for at this brightness.
    float shade = clamp(y / max(fb.x, 0.05), 0.35, 1.35);
    vec2 off = ch - fb.yz * shade;
    float like = 1.0 - smoothstep(0.045, 0.11, length(off));
    // On the face the mask leads and only what is plainly not skin (hair, glasses, a microphone) drops out.
    float dark = smoothstep(0.30, 0.55, y / max(fb.x, 0.05));
    skin = m.r * mix(0.25, 1.0, like) * dark;
    // The neck and shoulders take the skin's light too, or the face would look like a mask.
    float around = like * dark * smoothstep(1.7, 0.75, best) * fa.w * (1.0 - m.g);
    float body = max(skin, 0.9 * around * (1.0 - m.r));

    if (p[0].x > 0.0) {
      vec3 diff = c - soft;
      // Spots and pores go; a real edge (a lash, a hair, a nostril) stays.
      float edge = smoothstep(0.10, 0.26, abs(luma(diff)));
      float much = skin * (1.0 - edge) * p[0].x;
      vec3 out1 = soft + vec3(fine) * mix(0.55, 0.22, p[0].x) + diff * 0.10;
      c = mix(c, out1, clamp(much * 1.08, 0.0, 0.96));
      // Uneven redness evens out a little.
      float cy = luma(c);
      vec3 even = vec3(cy + 1.403 * fb.z * shade, cy - 0.344 * fb.y * shade - 0.714 * fb.z * shade, cy + 1.773 * fb.y * shade);
      c = mix(c, even, 0.20 * much);
    }
    if (p[1].x > 0.0) {
      // Under the eyes: up to the cheek's own light, and the blue-grey turned to skin.
      float k = m.b * p[1].x * dark;
      float lift = clamp(fb.x * 0.99 - y, 0.0, 0.18) * 0.95 + 0.050;
      vec3 t = mix(c, soft + vec3(fine) * 0.5, 0.65);
      float ty = luma(t) + lift;
      vec3 warm = vec3(ty + 1.403 * fb.z, ty - 0.344 * fb.y - 0.714 * fb.z, ty + 1.773 * fb.y);
      c = mix(c, mix(t + vec3(lift), warm, 0.55), k * 0.95);
    }
    if (p[1].y > 0.0) {
      float k = m.a * p[1].y * dark;
      float cy = luma(c);
      float up = clamp(max(y, fb.x * 0.96) - cy, 0.0, 0.20);
      c = mix(c, mix(c, soft, 0.92) + vec3(up * 0.95), k);
    }
    if (p[0].y > 0.0) {
      // Whitening: a logarithmic lift that keeps the lights from burning out, and a little less yellow and red.
      float b = 1.0 + 2.8 * p[0].y;
      vec3 up = log(c * (b - 1.0) + vec3(1.0)) / log(b);
      // Most of the skin's own colour stays with it, a touch rosier: lifted alone it turns to chalk.
      float uy = luma(up);
      vec3 own = c * (uy / max(luma(c), 0.02));
      up = mix(up, own, 0.42) * vec3(1.008, 0.998, 1.012);
      c = mix(c, up, body * 0.92);
    }
    if (p[0].z > 0.0) {
      // A healthy shine: the soft light of the skin over itself, strongest where the light already falls.
      float hi = smoothstep(fb.x * 0.84, fb.x * 1.26, y);
      vec3 g = (soft * (0.22 + 0.58 * hi) + vec3(0.25 * hi * hi)) * p[0].z;
      c = mix(c, vec3(1.0) - (vec3(1.0) - c) * (vec3(1.0) - g), body);
    }
    if (m.g > 0.004 && (p[0].w > 0.0 || p[1].z > 0.0)) {
      float down = dot(here - fa.xy, fd.xy);
      float cy = luma(c);
      float mx = max(c.r, max(c.g, c.b));
      float grey = 1.0 - (mx - min(c.r, min(c.g, c.b))) / max(mx, 0.02);
      if (down < fb.w) {
        // Eyes: the white whiter, the iris deeper and brighter; the pupil and the lashes stay dark.
        float k = m.g * p[0].w;
        float white = smoothstep(0.20, 0.42, cy / max(fb.x, 0.2)) * smoothstep(0.35, 0.7, grey);
        vec3 w = mix(c, vec3(cy), 0.6) * 1.08 + vec3(0.20) * (1.0 - cy);
        vec3 i = vec3(cy) + (c - vec3(cy)) * 1.55 + (c - soft) * 0.7 + vec3(0.27 * smoothstep(0.05, 0.28, cy));
        c = mix(c, mix(i, w * 1.10, white), k);
      } else {
        // Teeth: bright and not red; the tongue and the lips are neither.
        float t = smoothstep(0.42, 0.68, cy / max(fb.x, 0.2)) * smoothstep(0.42, 0.62, grey) * m.g * p[1].z;
        vec3 w = mix(c, vec3(cy * 1.0, cy * 0.995, cy * 0.985), 0.72);
        c = mix(c, w + (vec3(1.0) - w) * 0.36, t * 0.95);
      }
    }
  }

  if (p[2].y > 0.0) {
    // Netlik: the larger shapes stand out, the middle tones most; on the skin half as much.
    float y = luma(raw);
    float k = p[2].y * 0.75 * (1.0 - abs(2.0 * y - 1.0) * 0.7) * (1.0 - 0.6 * skin);
    c += vec3((y - luma(soft)) * k + (y - 0.5) * 0.06 * p[2].y);
  }
  if (p[2].x > 0.0) {
    float k = p[2].x * (1.0 - 0.65 * skin * step(0.001, p[0].x));
    c += vec3(clamp(fine * 1.7, -0.14, 0.14) * k);
  }
  if (p[2].w > 0.0) {
    float who = smoothstep(0.35, 0.78, person(uv));
    c = mix(mix(c, TEX(tE, uv).rgb, p[2].w), c, who);
  }
  if (p[1].w > 0.5) c = look(c);
  // A breath of noise, so smooth skin doesn't fall into steps when the video is packed.
  float g = fract(sin(dot(at * vec2(913.0, 1277.0) + vec2(p[4].y), vec2(12.9898, 78.233))) * 43758.5453);
  return vec4(sat3(c + vec3((g - 0.5) / 255.0)), 1.0);
}
)SB";
