// A treasury's air, drawn on the GPU (Skia): soft rays of light falling from the top with a warm glow under them, and
// a few gold embers rising slowly, now and then one glowing brighter. Behind the Jeton Yükle screen's packs
// (app/cuzdan). Decoration only, never catching a tap; a phone that drops frames in the first second draws fewer
// embers. The web build draws nothing (fx/ambient-gold.tsx).
//
// The rays are drawn once and stand still: they used to turn, which ran their shader over every pixel of the screen
// on every step, the screen's dearest part on a slow phone (Jeton Yükle drew all the time and dropped a frame in four,
// 16 Dec 2026). Only the embers move, a short path drawn again on each step (lib/step-clock): small gold sparks, no
// blur and no outline (the old lit outline, a wide stroke round each, looked like a grey ring; a blur costs a phone
// without a strong GPU more than all the rest).
import { Canvas, Fill, Path, Shader, Skia } from '@shopify/react-native-skia';
import { memo, useEffect, useMemo, useState } from 'react';
import { StyleSheet, View, type LayoutChangeEvent } from 'react-native';
import { useFrameCallback, useSharedValue } from 'react-native-reanimated';

import { makeRising } from '@/components/fx/rising';
import { useStepPath } from '@/components/fx/step-path.native';
import { useInSight } from '@/lib/motion-scope';
import { useStepClock } from '@/lib/step-clock';

const RAYS = Skia.RuntimeEffect.Make(`
uniform float2 res;
uniform float time;
half4 main(float2 p) {
  float2 o = float2(res.x * 0.5, -res.y * 0.08);
  float2 d = p - o;
  float a = atan(d.y, d.x);
  float r = length(d) / res.y;
  float s1 = pow(0.5 + 0.5 * sin(a * 18.0 + time * 0.25), 6.0);
  float s2 = pow(0.5 + 0.5 * sin(a * 11.0 - time * 0.18 + 1.3), 9.0);
  float fall = smoothstep(0.95, 0.05, r);
  float ray = (s1 * 0.55 + s2 * 0.45) * fall * 0.32;
  float glow = exp(-r * r * 9.0) * 0.38;
  float3 c = float3(1.0, 0.78, 0.36) * ray + float3(1.0, 0.86, 0.55) * glow;
  float alpha = clamp(ray + glow, 0.0, 1.0);
  return half4(half3(c), half(alpha));
}
`)!;

const HIGH = 30;
const LOW = 14;
/** Where the rays stand (the shader's time): a fan that leaves the middle bright and the corners dark. */
const RAYS_AT = 3.2;
const EMBERS = makeRising(HIGH, 31);

export function AmbientGold() {
  const [box, setBox] = useState({ w: 0, h: 0 });
  const onLayout = (e: LayoutChangeEvent) => setBox({ w: Math.round(e.nativeEvent.layout.width), h: Math.round(e.nativeEvent.layout.height) });
  return (
    <View style={StyleSheet.absoluteFill} pointerEvents="none" onLayout={onLayout}>
      {box.w > 0 && (
        <>
          <Rays w={box.w} h={box.h} />
          <Embers w={box.w} h={box.h} />
        </>
      )}
    </View>
  );
}

/** The rays and the glow: no moving value, so the canvas is drawn once. */
const Rays = memo(function Rays({ w, h }: { w: number; h: number }) {
  const uniforms = useMemo(() => ({ res: [w, h], time: RAYS_AT }), [w, h]);
  return (
    <Canvas style={StyleSheet.absoluteFill}>
      <Fill>
        <Shader source={RAYS} uniforms={uniforms} />
      </Fill>
    </Canvas>
  );
});

function Embers({ w, h }: { w: number; h: number }) {
  const inSight = useInSight();
  const clock = useStepClock(inSight);
  const count = useSharedValue(HIGH);
  const frames = useSharedValue(0);
  const slow = useSharedValue(0);
  const probe = useFrameCallback((f) => {
    'worklet';
    if (frames.value > 70) return;
    frames.value += 1;
    if ((f.timeSincePreviousFrame ?? 16) > 26) slow.value += 1;
    if (slow.value > 18) count.value = LOW;
  }, false);
  // Behind another screen it rests with the clock: a frame callback, even an idle one, wakes the UI thread on every refresh.
  useEffect(() => {
    probe.setActive(inSight);
  }, [probe, inSight]);
  const embers = useMemo(() => EMBERS, []);
  // Each ember where it is at time t, its size swelling and fading as it rises.
  const small = useStepPath(clock, (b) => {
    'worklet';
    const t = clock.value;
    for (let i = 0; i < count.value; i++) {
      const e = embers[i];
      const u = (t / (e.period * 2.2) + e.phase) % 1;
      const r = e.size * Math.sin(u * Math.PI);
      if (r > 0.25) b.addCircle(e.x * w + Math.sin(t / 1400 + e.phase * 6.28) * e.sway, h * (1.03 - u * 1.08), r);
    }
  });
  // One in six glows brighter now and then: a bigger, paler spark.
  const bright = useStepPath(clock, (b) => {
    'worklet';
    const t = clock.value;
    for (let i = 0; i < count.value; i += 6) {
      const e = embers[i];
      const u = (t / (e.period * 2.2) + e.phase) % 1;
      const tw = Math.max(0, Math.sin(t / 700 + i)) ** 4;
      const r = (0.8 + 2.2 * tw) * Math.sin(u * Math.PI);
      if (r > 0.5) b.addCircle(e.x * w + Math.sin(t / 1400 + e.phase * 6.28) * e.sway, h * (1.03 - u * 1.08), r);
    }
  });
  return (
    <Canvas style={StyleSheet.absoluteFill}>
      <Path path={small} color="#FFD36B" opacity={0.7} />
      <Path path={bright} color="#FFF1CC" opacity={0.45} />
    </Canvas>
  );
}
