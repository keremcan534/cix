// Dans Pisti's lights, drawn on the GPU (Skia, on the UI thread with Reanimated) and kept to the song's beat: a lit
// dance floor in perspective whose tiles change with every beat, beams swinging over it, a glow behind the dancers and
// sparkles rising. Each level brings its colours, one more beam and more sparkles; a level gained bursts in a ring of
// light with confetti. Decoration only, never catching a tap. A phone that drops frames first keeps the floor alone
// (`lite`), then none of it (onSlow: the gradient under it stays). The web build draws nothing (dance-lights.tsx).
import { Canvas, Fill, Path, Shader, Skia } from '@shopify/react-native-skia';
import { memo, useEffect, useMemo } from 'react';
import { StyleSheet } from 'react-native';
import { Easing, runOnJS, useDerivedValue, useFrameCallback, useSharedValue, withTiming } from 'react-native-reanimated';

import { makeRising, seeded } from '@/components/fx/rising';
import { useStepPath } from '@/components/fx/step-path.native';
import { danceLook, type DanceLightsProps } from '@/components/room/dance-look';
import { useInSight } from '@/lib/motion-scope';
import { useStepClock } from '@/lib/step-clock';

const LIGHTS = Skia.RuntimeEffect.Make(`
uniform float2 res;
uniform float beat;
uniform float beams;
uniform float burst;
uniform float3 c1;
uniform float3 c2;
uniform float3 c3;
float hash(float2 p) { return fract(sin(dot(p, float2(12.9898, 78.233))) * 43758.5453); }
float3 pick(float k) { return k < 0.34 ? c1 : (k < 0.67 ? c2 : c3); }
half4 main(float2 p) {
  float2 uv = p / res;
  float wide = res.x / res.y;
  float whole = floor(beat);
  float hit = exp(-(beat - whole) * 3.4);
  float3 col = float3(0.0);
  float d = uv.y - 0.58;
  if (d > 0.0) {
    float z = 0.17 / (d + 0.035);
    float2 g = float2((uv.x - 0.5) * wide * z * 8.2 + 0.5, z * 6.0);
    float2 cell = floor(g);
    float2 e = abs(fract(g) - 0.5);
    float tile = mix(0.72, smoothstep(0.5, 0.42, max(e.x, e.y)), smoothstep(0.02, 0.16, d));
    float turn = mod(whole, 8.0);
    float lit = 0.16 + step(0.55, hash(cell + float2(turn * 1.3, turn * 2.1))) * (0.36 + 0.48 * hit);
    float3 c = pick(fract(hash(cell) + turn * 0.34));
    float sides = smoothstep(0.0, 0.14, uv.x) * smoothstep(1.0, 0.86, uv.x);
    col += c * tile * lit * smoothstep(0.0, 0.22, d) * sides;
  }
  col += c2 * exp(-abs(d) * 26.0) * 0.2 * smoothstep(0.0, 0.3, uv.x) * smoothstep(1.0, 0.7, uv.x);
  float2 mid = float2((uv.x - 0.5) * wide, (uv.y - 0.6) * 1.25);
  col += mix(c1, c2, 0.5 + 0.5 * sin(beat * 0.7854)) * exp(-dot(mid, mid) * 2.6) * (0.15 + 0.15 * hit);
  for (int i = 0; i < 6; i++) {
    float n = float(i);
    if (n >= beams) { break; }
    float2 q = float2((uv.x - (n + 0.5) / beams) * wide, uv.y + 0.12);
    float a = atan(q.x, q.y) - sin(beat * 0.3927 + n * 1.9) * 0.55;
    col += pick(fract(n * 0.34 + 0.05)) * exp(-a * a * 120.0) * smoothstep(1.1, 0.0, uv.y) * (0.2 + 0.28 * hit);
  }
  if (burst > 0.001) {
    float r = length(mid);
    float k = (r - (1.0 - burst) * 2.2) * 4.5;
    col += (float3(1.0, 0.86, 0.5) * exp(-k * k) + c2 * 0.25) * burst;
  }
  col *= smoothstep(0.0, 0.08, uv.y) * smoothstep(1.0, 0.96, uv.y);
  col = min(col, float3(1.0));
  return half4(half3(col), half(max(col.r, max(col.g, col.b))));
}
`)!;

const SPARKS = [12, 20, 30, 42, 56];
const MOST = SPARKS[SPARKS.length - 1];
const RISING = makeRising(MOST, 47);
/** A burst's confetti: the way each piece flies and how big it is. */
const CONFETTI = (() => {
  const r = seeded(83);
  return Array.from({ length: 42 }, () => ({ a: -Math.PI * (0.08 + 0.84 * r()), v: 0.5 + 0.9 * r(), size: 1.4 + 2.2 * r(), color: Math.floor(r() * 3) }));
})();
/** The confetti by colour (one path each). */
const PIECES = [0, 1, 2].map((color) => CONFETTI.filter((c) => c.color === color));
const rgb = (hex: string) => {
  const n = parseInt(hex.slice(1), 16);
  return [((n >> 16) & 255) / 255, ((n >> 8) & 255) / 255, (n & 255) / 255];
};
const BURST_MS = 1900;

// Drawn again only when its own values change, not with the room (every gift, arrival or seat change): each draw makes
// new path functions, and Reanimated stops and starts the four paths' UI-thread mappers again for them.
export const DanceLights = memo(function DanceLights({ w, h, level, beat, burst, onBurst, onSlow }: DanceLightsProps) {
  const clock = useStepClock(useInSight());
  const look = danceLook(level);
  const colors = useMemo(() => look.lights.map(rgb), [look]);
  const sparks = SPARKS[Math.min(Math.max(level, 1), SPARKS.length) - 1];
  const beams = Math.min(6, level + 1);

  // Frames measured from the second after it appears (a video and a picture open with it).
  const lite = useSharedValue(0);
  const frames = useSharedValue(0);
  const slow = useSharedValue(0);
  useFrameCallback((f) => {
    'worklet';
    if (frames.value > 600) return;
    frames.value += 1;
    if (frames.value < 60) return;
    if ((f.timeSincePreviousFrame ?? 16) > 27) slow.value += 1;
    if (frames.value === 200) {
      if (slow.value > 55) lite.value = 1;
      slow.value = 0;
    }
    if (frames.value === 400 && lite.value > 0 && slow.value > 80) runOnJS(onSlow)();
  });

  const bang = useSharedValue(0);
  // A rise bursts once: said back to the floor, which gives 0 from then on (these lights are put up again after a video).
  useEffect(() => {
    if (!burst) return;
    bang.set(1);
    bang.set(withTiming(0, { duration: BURST_MS, easing: Easing.out(Easing.quad) }));
    onBurst(burst);
  }, [burst, bang, onBurst]);

  const uniforms = useDerivedValue(() => ({ res: [w, h], beat: beat.value, beams: lite.value > 0 ? 0 : beams, burst: bang.value, c1: colors[0], c2: colors[1], c3: colors[2] }));
  const motes = useStepPath(clock, (b) => {
    'worklet';
    const t = clock.value;
    const n = lite.value > 0 ? Math.min(12, sparks) : sparks;
    for (let i = 0; i < n; i += 1) {
      const e = RISING[i];
      const u = (t / (e.period * 1.4) + e.phase) % 1;
      const r = e.size * Math.sin(u * Math.PI) * (0.9 + 0.5 * Math.exp(-(beat.value - Math.floor(beat.value)) * 3));
      if (r > 0.2) b.addCircle(e.x * w + Math.sin(t / 800 + e.phase * 6.28) * e.sway * 0.6, h * (1.02 - u * 1.04), r);
    }
  });
  const flown = (list: (typeof CONFETTI)[number][]) => (b: { addCircle: (x: number, y: number, r: number) => unknown }) => {
    'worklet';
    const left = bang.value;
    if (left <= 0.001) return;
    const u = 1 - left;
    for (let i = 0; i < list.length; i += 1) {
      const c = list[i];
      b.addCircle(w / 2 + Math.cos(c.a) * c.v * u * w * 0.62, h * 0.72 + Math.sin(c.a) * c.v * u * h * 1.1 + u * u * h * 0.75, c.size * Math.min(1, left * 2.4));
    }
  };
  const p0 = useStepPath(clock, flown(PIECES[0]));
  const p1 = useStepPath(clock, flown(PIECES[1]));
  const p2 = useStepPath(clock, flown(PIECES[2]));
  return (
    <Canvas style={[StyleSheet.absoluteFill, { pointerEvents: 'none' }]}>
      <Fill>
        <Shader source={LIGHTS} uniforms={uniforms} />
      </Fill>
      <Path path={motes} style="stroke" strokeWidth={5} color={look.lights[2]} opacity={0.2} />
      <Path path={motes} color={look.lights[2]} opacity={0.85} />
      <Path path={p0} color={look.lights[0]} />
      <Path path={p1} color={look.lights[1]} />
      <Path path={p2} color={look.lights[2]} />
    </Canvas>
  );
});
