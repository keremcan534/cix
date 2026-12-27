// The Metal text SBMetal.mm compiles on the phone: the shared passes (../cpp/sb_shaders.h) and the iPhone's own. Plain
// C++, so the iPhone build can check it (tools/msl.cpp) before a phone does.
#pragma once
#include <string>
#include "../cpp/sb_shaders.h"

// The passes the iPhone alone has: the camera's two planes to colour and back, and the networks' cut-outs. `k` holds
// the picture's own kind: Kr, Kb, where black is, how far white is from it; then the same for the colour plane.
static const char *SB_MSL_OWN = R"MSL(
struct K { float4 a; float4 b; };
fragment float4 e_in(V i [[stage_in]], constant K &k [[buffer(0)]], sampler s [[sampler(0)]],
    texture2d<float> y [[texture(0)]], texture2d<float> c [[texture(1)]]) {
  float l = (y.sample(s, i.uv).r - k.a.z) / k.a.w;
  float2 u = (c.sample(s, i.uv).rg - k.b.x) / k.b.y;
  float r = l + 2.0 * (1.0 - k.a.x) * u.y, b = l + 2.0 * (1.0 - k.a.y) * u.x;
  float g = (l - k.a.x * r - k.a.y * b) / (1.0 - k.a.x - k.a.y);
  return float4(clamp(float3(r, g, b), 0.0, 1.0), 1.0);
}
fragment float4 e_y(V i [[stage_in]], constant K &k [[buffer(0)]], sampler s [[sampler(0)]], texture2d<float> t [[texture(0)]]) {
  float3 c = t.sample(s, i.uv).rgb;
  float l = dot(c, float3(k.a.x, 1.0 - k.a.x - k.a.y, k.a.y));
  return float4(k.a.z + k.a.w * l, 0.0, 0.0, 1.0);
}
fragment float4 e_c(V i [[stage_in]], constant K &k [[buffer(0)]], sampler s [[sampler(0)]], texture2d<float> t [[texture(0)]]) {
  float3 c = t.sample(s, i.uv).rgb;
  float l = dot(c, float3(k.a.x, 1.0 - k.a.x - k.a.y, k.a.y));
  float2 u = float2((c.b - l) / (2.0 * (1.0 - k.a.y)), (c.r - l) / (2.0 * (1.0 - k.a.x)));
  return float4(k.b.x + k.b.y * u, 0.0, 1.0);
}
struct Q { float4 x; float4 y; float4 s; };
static float3 inside(texture2d<float> t, sampler s, float2 u) {
  float2 e = step(float2(0.0), u) * step(u, float2(1.0));
  return t.sample(s, u).rgb * e.x * e.y;
}
fragment float4 e_crop(V i [[stage_in]], constant Q &q [[buffer(0)]], sampler s [[sampler(0)]], texture2d<float> t [[texture(0)]]) {
  float2 u = float2(dot(q.x.xyz, float3(i.at, 1.0)), dot(q.y.xyz, float3(i.at, 1.0)));
  float3 c = inside(t, s, u) * 2.0 + inside(t, s, u + q.s.xy) + inside(t, s, u - q.s.xy) + inside(t, s, u + q.s.zw) + inside(t, s, u - q.s.zw);
  return float4(c / 6.0, 1.0);
}
)MSL";

static std::string sb_metal_source() {
  std::string s = SB_MSL_HEAD;
  s += SB_BODY;
  s += "};\n";
  s += SB_MSL_ENTRY("copy") SB_MSL_ENTRY("soft") SB_MSL_ENTRY("paint") SB_MSL_ENTRY("blur");
  s += SB_MSL_ENTRY("back") SB_MSL_ENTRY("spread") SB_MSL_ENTRY("final");
  s += SB_MSL_OWN;
  return s;
}
