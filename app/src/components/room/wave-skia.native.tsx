// The voice waves drawn on the GPU (Skia, each frame on the UI thread with Reanimated), owners 28 Nov 2026: "aşırı
// havalı ses dalgası". Neon lines with a glow and a white-hot core, colours flowing round the ring (sweep gradients), a
// sound wave's line rippling round the face, an equaliser's bars, star dust, a comet with its tail, a heartbeat's
// shockwaves, orbits, fire, an aurora and crackling electricity, all following the speaker's voice. Every shape keeps to
// its band (lib/wave-motion): past the face no further than the seat's reach, or inside a picture frame's hole on the
// photo's rim. The web build has no Skia (components/room/wave-skia.tsx): it draws the plain styles of voice-wave.
import { Canvas, Fill, Group, Path, Shader, Skia, SweepGradient, vec, type SkPath, type SkPathBuilder } from '@shopify/react-native-skia';
import { useEffect, useMemo, type ReactNode } from 'react';
import { View, type Animated } from 'react-native';
import { Easing, useAnimatedReaction, useDerivedValue, useSharedValue, withTiming, type SharedValue } from 'react-native-reanimated';

import { useStepPath } from '@/components/fx/step-path.native';
import { LEVEL_MS, levelsLive, watchLevel } from '@/lib/live/voice-level';
import { useInSight } from '@/lib/motion-scope';
import type { WaveLook, WaveStyle } from '@/lib/shop-live-core';
import { useStepClock } from '@/lib/step-clock';
import { along, bar, beat, flow, hash, jag, motes, talkLevel, thump, type Band } from '@/lib/wave-motion';

export const SKIA_WAVES = true;

export type SkiaWaveProps = {
  look: WaveLook;
  /** The canvas's side (px) and the band the wave keeps to in it. */
  side: number;
  band: Band;
  /** The speaker's voice (0..1); none: the shop's sample talks by itself. */
  level?: Animated.Value;
  /** "Hareketi azalt": one still frame. */
  still?: boolean;
};

type P = { b: Band; cols: readonly string[]; time: SharedValue<number>; amp: SharedValue<number> };
const TAU = Math.PI * 2;

/** A '#RRGGBB' colour as numbers (anything else: white). */
const num = (hex: string) => (/^#[0-9a-f]{6}$/i.test(hex) ? parseInt(hex.slice(1), 16) : 0xffffff);
const rgba = (hex: string, a: number) => {
  const n = num(hex);
  return `rgba(${(n >> 16) & 255}, ${(n >> 8) & 255}, ${n & 255}, ${a})`;
};
const rgb01 = (hex: string) => {
  const n = num(hex);
  return [((n >> 16) & 255) / 255, ((n >> 8) & 255) / 255, (n & 255) / 255];
};
/** The colours `n` times round, from the look's (a style that takes fewer repeats them). */
const cycle = (cols: readonly string[], n: number) => Array.from({ length: n }, (_, i) => cols[i % cols.length]);
const glowOf = (b: Band) => Math.max(1.5, Math.min(3.5, b.w * 0.9));

/**
 * The soft light round a shape: the line drawn twice more under it, wider and thinner each time. A blur (BlurMask) looks
 * much the same at these sizes, but costs the phone two extra drawing passes a line, on every step of every speaker.
 */
function Halo({ path, color, width, blur, opacity = 1, shade }: { path: SharedValue<SkPath>; color: string; width: number; blur: number; opacity?: number; shade?: () => ReactNode }) {
  return (
    <>
      <Path path={path} style="stroke" strokeWidth={width + blur * 2.6} strokeCap="round" strokeJoin="round" color={color} opacity={opacity * 0.16}>
        {shade?.()}
      </Path>
      <Path path={path} style="stroke" strokeWidth={width + blur * 1.2} strokeCap="round" strokeJoin="round" color={color} opacity={opacity * 0.3}>
        {shade?.()}
      </Path>
    </>
  );
}
/** A filled shape with its light. */
function Lit({ path, color, blur }: { path: SharedValue<SkPath>; color: string; blur: number }) {
  return (
    <>
      <Halo path={path} color={color} width={0} blur={blur} />
      <Path path={path} color={color} />
    </>
  );
}

/** A neon line: a soft glow under it, the colour, and a thin white-hot core. `shade`: a gradient for every layer. */
function Neon({ path, color, width, blur, shade, core = 0.5 }: { path: SharedValue<SkPath>; color: string; width: number; blur: number; shade?: () => ReactNode; core?: number }) {
  return (
    <>
      <Halo path={path} color={color} width={width} blur={blur} shade={shade} />
      <Path path={path} style="stroke" strokeWidth={width} strokeCap="round" strokeJoin="round" color={color}>
        {shade?.()}
      </Path>
      {core > 0 && <Path path={path} style="stroke" strokeWidth={Math.max(0.6, width * 0.32)} strokeCap="round" strokeJoin="round" color="#FFFFFF" opacity={core} />}
    </>
  );
}

function circleAt(p: SkPathBuilder, b: Band, u: number) {
  'worklet';
  p.addCircle(b.c, b.c, along(b, u));
}
/** A four-pointed star of arm `s` at (x, y). */
function star(p: SkPathBuilder, x: number, y: number, s: number) {
  'worklet';
  const k = s * 0.2;
  p.moveTo(x, y - s);
  p.quadTo(x + k, y - k, x + s, y);
  p.quadTo(x + k, y + k, x, y + s);
  p.quadTo(x - k, y + k, x - s, y);
  p.quadTo(x - k, y - k, x, y - s);
  p.close();
}

// --- The five first styles, now in neon --------------------------------------------------------------------------
function RingS({ b, cols, amp, time }: P) {
  const path = useStepPath(time, (p) => {
    'worklet';
    circleAt(p, b, amp.value * 0.55);
  });
  return <Neon path={path} color={cols[0]} width={b.w} blur={glowOf(b)} />;
}

function DoubleS({ b, cols, amp, time }: P) {
  const inner = useStepPath(time, (p) => {
    'worklet';
    circleAt(p, b, amp.value * 0.25);
  });
  const outer = useStepPath(time, (p) => {
    'worklet';
    circleAt(p, b, 0.35 + 0.65 * amp.value);
  });
  const fade = useDerivedValue(() => 0.3 + 0.7 * amp.value);
  return (
    <>
      <Group opacity={fade}>
        <Neon path={outer} color={cols[1] ?? cols[0]} width={Math.max(1.2, b.w * 0.6)} blur={glowOf(b)} core={0.35} />
      </Group>
      <Neon path={inner} color={cols[0]} width={b.w} blur={glowOf(b)} />
    </>
  );
}

function SpinS({ b, cols, amp, time }: P) {
  const path = useStepPath(time, (p) => {
    'worklet';
    circleAt(p, b, amp.value * 0.5);
  });
  const turn = useDerivedValue(() => [{ rotate: (time.value / 3200) * TAU }]);
  const ring = [...cycle(cols, Math.max(cols.length, 2)), cols[0]];
  return (
    <Group transform={turn} origin={vec(b.c, b.c)}>
      <Neon path={path} color={cols[0]} width={b.w * 1.1} blur={glowOf(b)} shade={() => <SweepGradient c={vec(b.c, b.c)} colors={ring} />} />
    </Group>
  );
}

function Ripple({ b, color, time, k, ms }: { b: Band; color: string; time: SharedValue<number>; k: number; ms: number }) {
  const path = useStepPath(time, (p) => {
    'worklet';
    circleAt(p, b, (time.value / ms + k) % 1);
  });
  const fade = useDerivedValue(() => 0.9 * (1 - ((time.value / ms + k) % 1)));
  return (
    <Group opacity={fade}>
      <Neon path={path} color={color} width={Math.max(1.2, b.w * 0.5)} blur={glowOf(b)} core={0.3} />
    </Group>
  );
}

function RippleS(props: P) {
  const { b, cols, amp, time } = props;
  const base = useStepPath(time, (p) => {
    'worklet';
    circleAt(p, b, amp.value * 0.2);
  });
  return (
    <>
      <Ripple b={b} color={cols[0]} time={time} k={0} ms={1300} />
      <Ripple b={b} color={cols[0]} time={time} k={0.5} ms={1300} />
      <Neon path={base} color={cols[0]} width={b.w} blur={glowOf(b)} />
    </>
  );
}

function SparkleS({ b, cols, amp, time }: P) {
  const ring = useStepPath(time, (p) => {
    'worklet';
    circleAt(p, b, amp.value * 0.3);
  });
  const stars = useStepPath(time, (p) => {
    'worklet';
    const t = time.value;
    const u = amp.value * 0.3;
    const r = along(b, u);
    const room = b.travel * (1 - u) + b.w / 2 + 0.5;
    for (let i = 0; i < 4; i += 1) {
      const a = t * 0.0024 + (i * TAU) / 4;
      const s = Math.min(b.w * (0.9 + 0.7 * amp.value) * (0.75 + 0.25 * Math.sin(t * 0.01 + i * 1.7)), room);
      star(p, b.c + r * Math.cos(a), b.c + r * Math.sin(a), s);
    }
  });
  const spark = cols[1] ?? '#FFFFFF';
  return (
    <>
      <Neon path={ring} color={cols[0]} width={b.w * 0.8} blur={glowOf(b)} core={0.3} />
      <Lit path={stars} color={spark} blur={glowOf(b)} />
    </>
  );
}

// --- The new APK's styles ------------------------------------------------------------------------------------------
/** Ses dalgası: the line of a sound wave rippling round the face, two of them, in colours flowing round. */
function FlowS({ b, cols, amp, time }: P) {
  const line = (k: number, scale: number) => (p: SkPathBuilder) => {
    'worklet';
    const t = time.value;
    const N = 96;
    for (let i = 0; i <= N; i += 1) {
      const a = (i / N) * TAU;
      const r = along(b, flow(a, t, amp.value, k) * scale);
      if (i === 0) p.moveTo(b.c + r * Math.cos(a), b.c + r * Math.sin(a));
      else p.lineTo(b.c + r * Math.cos(a), b.c + r * Math.sin(a));
    }
    p.close();
  };
  const main = useStepPath(time, line(0, 1));
  const echo = useStepPath(time, line(2.1, 0.75));
  const turn = useDerivedValue(() => [{ rotate: (time.value / 5200) * TAU }]);
  const ring = [...cycle(cols, Math.max(cols.length, 2)), cols[0]];
  const back = [...ring].reverse();
  return (
    <Group transform={turn} origin={vec(b.c, b.c)}>
      <Group opacity={0.55}>
        <Neon path={echo} color={cols[cols.length - 1]} width={Math.max(1, b.w * 0.4)} blur={glowOf(b)} core={0} shade={() => <SweepGradient c={vec(b.c, b.c)} colors={back} />} />
      </Group>
      <Neon path={main} color={cols[0]} width={Math.max(1.3, b.w * 0.85)} blur={glowOf(b) * 1.2} shade={() => <SweepGradient c={vec(b.c, b.c)} colors={ring} />} />
    </Group>
  );
}

/** Ekolayzır: bars round the face rising with the voice, neighbours together like a spectrum's, colours flowing. */
function BarsS({ b, cols, amp, time }: P) {
  const n = Math.max(18, Math.min(44, Math.round((TAU * b.rb) / 4.2)));
  const bw = Math.max(1.6, b.w * 0.55);
  const bars = useStepPath(time, (p) => {
    'worklet';
    const t = time.value;
    // From the band's edge by the face; at full height the bar's cap is at the band's far edge.
    const r0 = b.rb - (b.dir * b.w) / 2 + (b.dir * bw) / 2;
    const room = b.travel + b.w - bw;
    for (let i = 0; i < n; i += 1) {
      const a = (i / n) * TAU;
      const r1 = r0 + b.dir * (bw * 0.2 + bar(i, n, t, amp.value) * (room - bw * 0.2));
      p.moveTo(b.c + r0 * Math.cos(a), b.c + r0 * Math.sin(a));
      p.lineTo(b.c + r1 * Math.cos(a), b.c + r1 * Math.sin(a));
    }
  });
  const thread = useStepPath(time, (p) => {
    'worklet';
    p.addCircle(b.c, b.c, b.rb - (b.dir * b.w) / 2 + b.dir * 0.5);
  });
  const turn = useDerivedValue(() => [{ rotate: (time.value / 6000) * TAU }]);
  const ring = [...cycle(cols, Math.max(cols.length, 2)), cols[0]];
  const shade = () => <SweepGradient c={vec(b.c, b.c)} colors={ring} />;
  return (
    <Group transform={turn} origin={vec(b.c, b.c)}>
      <Path path={thread} style="stroke" strokeWidth={1} color={cols[0]} opacity={0.55}>
        {shade()}
      </Path>
      <Neon path={bars} color={cols[0]} width={bw} blur={glowOf(b)} core={0.45} shade={shade} />
    </Group>
  );
}

/** Yıldız tozu: glowing motes drifting round the face, spreading out and brightening with the voice. */
function DotsS({ b, cols, amp, time }: P) {
  const all = useMemo(() => motes(42, 3), []);
  // Every seventh mote twinkles as a four-pointed star; the rest are round, the two colours in turn.
  const dust = (odd: 0 | 1, stars: boolean) => (p: SkPathBuilder) => {
    'worklet';
    const t = time.value;
    for (let i = odd; i < all.length; i += 2) {
      if ((i % 7 === 0) !== stars) continue;
      const m = all[i];
      const a = m.ph + t * m.speed;
      const twinkle = 0.5 + 0.5 * Math.sin(t * 0.006 + m.tw);
      const s = Math.max(0.8, (b.w * 0.55 + b.w * 0.45 * amp.value) * m.size * (stars ? 1.5 : 1) * (0.45 + 0.55 * twinkle));
      // Never past the band's far edge, its own size included.
      const u = m.out * (0.2 + 0.8 * amp.value) * Math.max(0, (b.travel + b.w / 2 - s) / b.travel);
      const r = along(b, u);
      if (stars) star(p, b.c + r * Math.cos(a), b.c + r * Math.sin(a), s);
      else p.addCircle(b.c + r * Math.cos(a), b.c + r * Math.sin(a), s * 0.8);
    }
  };
  const even = useStepPath(time, dust(0, false));
  const odd = useStepPath(time, dust(1, false));
  const sparks = useStepPath(time, dust(0, true));
  const sparks2 = useStepPath(time, dust(1, true));
  const thread = useStepPath(time, (p) => {
    'worklet';
    circleAt(p, b, 0);
  });
  const two = cols[1] ?? cols[0];
  return (
    <>
      <Halo path={thread} color={cols[0]} width={b.w * 1.4} blur={glowOf(b) * 1.6} opacity={0.5} />
      <Lit path={even} color={cols[0]} blur={glowOf(b)} />
      <Lit path={odd} color={two} blur={glowOf(b)} />
      <Lit path={sparks} color="#FFFFFF" blur={glowOf(b) * 0.7} />
      <Lit path={sparks2} color={two} blur={glowOf(b) * 0.7} />
    </>
  );
}

/** One comet: its tail fading behind it (a sweep gradient on an arc), its head glowing. `at`: where it starts (0..1). */
function OneComet({ b, cols, amp, time, at, bright }: P & { at: number; bright: number }) {
  const SPAN = 150;
  const tail = useStepPath(time, (p) => {
    'worklet';
    const r = along(b, amp.value * 0.3);
    p.addArc({ x: b.c - r, y: b.c - r, width: 2 * r, height: 2 * r }, 0, SPAN);
  });
  const head = useStepPath(time, (p) => {
    'worklet';
    const u = amp.value * 0.3;
    const r = along(b, u);
    const a = (SPAN / 360) * TAU;
    const s = Math.min(b.w * (0.9 + 0.5 * amp.value), b.travel * (1 - u) + b.w / 2 + 0.5);
    p.addCircle(b.c + r * Math.cos(a), b.c + r * Math.sin(a), s);
  });
  const turn = useDerivedValue(() => [{ rotate: (time.value * 0.0037) % TAU + at * TAU }]);
  const tip = cols[1] ?? '#FFFFFF';
  const fade = [rgba(cols[0], 0), rgba(cols[0], 0), rgba(cols[0], 0.9), tip, rgba(cols[0], 0)];
  const stops = [0, 0.02, (SPAN / 360) * 0.85, SPAN / 360, Math.min(1, SPAN / 360 + 0.01)];
  return (
    <Group transform={turn} origin={vec(b.c, b.c)} opacity={bright}>
      <Halo path={tail} color={cols[0]} width={b.w * 1.2} blur={glowOf(b) * 1.3} shade={() => <SweepGradient c={vec(b.c, b.c)} colors={fade} positions={stops} />} />
      <Path path={tail} style="stroke" strokeWidth={b.w * 0.95} strokeCap="round" color={cols[0]}>
        <SweepGradient c={vec(b.c, b.c)} colors={fade} positions={stops} />
      </Path>
      <Lit path={head} color={tip} blur={glowOf(b)} />
    </Group>
  );
}

/** Kuyruklu yıldız: two comets racing round a faint ring, the second fainter, opposite. */
function CometS(props: P) {
  const { b, cols, time } = props;
  const ring = useStepPath(time, (p) => {
    'worklet';
    circleAt(p, b, 0);
  });
  return (
    <>
      <Path path={ring} style="stroke" strokeWidth={Math.max(1, b.w * 0.45) + 1} color={cols[0]} opacity={0.28} />
      <OneComet {...props} at={0} bright={1} />
      <OneComet {...props} at={0.5} bright={0.55} />
    </>
  );
}

/** Kalp atışı: the ring thumps twice and rests; on each beat a shockwave of its colour leaves it. */
function PulseS({ b, cols, amp, time }: P) {
  const PERIOD = 1500;
  const wave = (k: 0 | 1) => (p: SkPathBuilder) => {
    'worklet';
    const q = beat(time.value, PERIOD, k);
    if (q >= 0) circleAt(p, b, q);
  };
  const a = useStepPath(time, wave(0));
  const c = useStepPath(time, wave(1));
  const fadeA = useDerivedValue(() => {
    const q = beat(time.value, PERIOD, 0);
    return q < 0 ? 0 : (1 - q) * (0.55 + 0.45 * amp.value);
  });
  const fadeC = useDerivedValue(() => {
    const q = beat(time.value, PERIOD, 1);
    return q < 0 ? 0 : (1 - q) * (0.55 + 0.45 * amp.value);
  });
  const base = useStepPath(time, (p) => {
    'worklet';
    circleAt(p, b, 0.3 * thump(time.value, PERIOD) + 0.2 * amp.value);
  });
  return (
    <>
      <Group opacity={fadeA}>
        <Neon path={a} color={cols[0]} width={Math.max(1.2, b.w * 0.6)} blur={glowOf(b) * 1.2} core={0.3} />
      </Group>
      <Group opacity={fadeC}>
        <Neon path={c} color={cols[1] ?? cols[0]} width={Math.max(1.2, b.w * 0.6)} blur={glowOf(b) * 1.2} core={0.3} />
      </Group>
      <Neon path={base} color={cols[0]} width={b.w * 1.05} blur={glowOf(b)} />
    </>
  );
}

/** Two arcs of a colour turning one way (`back`: the other), bright at their leading ends, at `u` along the band. */
function Arcs({ b, color, time, amp, ms, back, near, far, width }: { b: Band; color: string; time: SharedValue<number>; amp: SharedValue<number>; ms: number; back: boolean; near: number; far: number; width: number }) {
  const SPAN = 85;
  const arcs = useStepPath(time, (p) => {
    'worklet';
    const r = along(b, near + (far - near) * amp.value);
    const box = { x: b.c - r, y: b.c - r, width: 2 * r, height: 2 * r };
    p.addArc(box, 0, SPAN);
    p.addArc(box, 180, SPAN);
  });
  const ends = useStepPath(time, (p) => {
    'worklet';
    const r = along(b, near + (far - near) * amp.value);
    for (const at of [SPAN, 180 + SPAN]) {
      const a = (at / 360) * TAU;
      p.addCircle(b.c + r * Math.cos(a), b.c + r * Math.sin(a), width * 0.75);
    }
  });
  const turn = useDerivedValue(() => [{ rotate: ((back ? -1 : 1) * (time.value / ms) * TAU) % TAU }]);
  const s = SPAN / 360;
  const fade = [rgba(color, 0), rgba(color, 0.95), rgba(color, 0), rgba(color, 0), rgba(color, 0.95), rgba(color, 0)];
  const stops = [0, s, s + 0.005, 0.5, 0.5 + s, 0.5 + s + 0.005];
  // Turning back, the leading ends are the other ones: the gradient and the bright dots are mirrored.
  return (
    <Group transform={turn} origin={vec(b.c, b.c)}>
      <Group transform={back ? [{ scaleX: -1 }] : []} origin={vec(b.c, b.c)}>
        <Halo path={arcs} color={color} width={width} blur={glowOf(b)} shade={() => <SweepGradient c={vec(b.c, b.c)} colors={fade} positions={stops} />} />
        <Path path={arcs} style="stroke" strokeWidth={width} strokeCap="round" color={color}>
          <SweepGradient c={vec(b.c, b.c)} colors={fade} positions={stops} />
        </Path>
        <Lit path={ends} color="#FFFFFF" blur={glowOf(b) * 0.8} />
      </Group>
    </Group>
  );
}

/** Çift yörünge: two arcs of the first colour turning on the face, two of the second further out the other way. */
function OrbitS({ b, cols, amp, time }: P) {
  const width = Math.max(1.2, b.w * 0.7);
  return (
    <>
      <Arcs b={b} color={cols[1] ?? cols[0]} time={time} amp={amp} ms={2300} back near={0.45} far={1 - width / 2 / b.travel} width={width * 0.8} />
      <Arcs b={b} color={cols[0]} time={time} amp={amp} ms={2800} back={false} near={0} far={0.25} width={width} />
    </>
  );
}

/** Elektrik: two crackling lines round the face, a new shape every few frames, the voice making them wilder. */
function ElectricS({ b, cols, amp, time }: P) {
  const bolt = (seed: number) => (p: SkPathBuilder) => {
    'worklet';
    const step = Math.floor(time.value / 70);
    const N = 40;
    for (let i = 0; i <= N; i += 1) {
      const a = ((i % N) / N) * TAU;
      const r = along(b, jag(i % N, step, seed, amp.value) * Math.max(0, 1 - b.w / 4 / b.travel));
      if (i === 0) p.moveTo(b.c + r * Math.cos(a), b.c + r * Math.sin(a));
      else p.lineTo(b.c + r * Math.cos(a), b.c + r * Math.sin(a));
    }
    p.close();
  };
  const one = useStepPath(time, bolt(1));
  const two = useStepPath(time, bolt(2));
  const flicker = useDerivedValue(() => 0.65 + 0.35 * hash(Math.floor(time.value / 70)));
  const halo = cols[1] ?? cols[0];
  return (
    <Group opacity={flicker}>
      <Halo path={one} color={halo} width={b.w} blur={glowOf(b) * 1.2} opacity={0.9} />
      <Path path={two} style="stroke" strokeWidth={Math.max(0.7, b.w * 0.3)} strokeJoin="round" color={halo} opacity={0.8} />
      <Path path={one} style="stroke" strokeWidth={Math.max(0.9, b.w * 0.4)} strokeJoin="round" color={cols[0]} />
      <Path path={one} style="stroke" strokeWidth={Math.max(0.5, b.w * 0.15)} strokeJoin="round" color="#FFFFFF" opacity={0.8} />
    </Group>
  );
}

// Fire and the aurora are drawn per pixel. `u`: how far along the band a pixel is (0 at rest, 1 as far as the voice
// may take it; below 0 towards the face's edge); the angle runs round the ring with whole periods, so nothing seams.
const HEAD = `
uniform float2 c;
uniform float rb;
uniform float travel;
uniform float dir;
uniform float w;
uniform float time;
uniform float amp;
float hash(float2 p) { return fract(sin(dot(p, float2(127.1, 311.7))) * 43758.5453); }
float pnoise(float2 p, float period) {
  float2 i = floor(p);
  float2 f = fract(p);
  float2 s = f * f * (3.0 - 2.0 * f);
  float x0 = mod(i.x, period);
  float x1 = mod(i.x + 1.0, period);
  float a = hash(float2(x0, i.y));
  float b = hash(float2(x1, i.y));
  float e = hash(float2(x0, i.y + 1.0));
  float g = hash(float2(x1, i.y + 1.0));
  return mix(mix(a, b, s.x), mix(e, g, s.x), s.y);
}
`;

/** A shader compiled the first time it is drawn (and then kept), not when the app starts. */
function onFirstUse(sksl: string) {
  let effect: ReturnType<typeof Skia.RuntimeEffect.Make> = null;
  return () => (effect ??= Skia.RuntimeEffect.Make(sksl))!;
}

const FIRE = onFirstUse(`${HEAD}
uniform float3 core;
uniform float3 tip;
half4 main(float2 p) {
  float2 d = p - c;
  float r = length(d);
  float u = dir * (r - rb) / travel;
  // The fire stands on the ring: from its inner edge out, never past the band's far edge.
  float limit = 1.0 + (w * 0.5) / travel;
  if (u < -1.5 || u > limit) return half4(0.0);
  float x = (atan(d.y, d.x) / 6.2831853 + 0.5) * 22.0;
  float n = 0.65 * pnoise(float2(x, u * 2.5 - time * 3.0), 22.0) + 0.35 * pnoise(float2(x * 2.0 + 7.0, u * 5.0 - time * 5.2), 44.0);
  float height = 0.45 + 0.85 * amp;
  float tongue = max(0.05, height * (0.25 + 1.05 * n));
  float f = clamp(1.0 - max(u, 0.0) / tongue, 0.0, 1.0);
  float foot = smoothstep(-(w / travel) - 0.4, -(w / travel) * 0.4, u);
  float edge = 1.0 - smoothstep(limit - 0.25, limit, u);
  float3 col = f > 0.66 ? mix(core, float3(1.0, 0.98, 0.86), (f - 0.66) / 0.34) : mix(tip, core, f / 0.66);
  float alpha = smoothstep(0.0, 0.3, f) * foot * edge;
  return half4(half3(col * alpha), half(alpha));
}
`);

const AURORA = onFirstUse(`${HEAD}
uniform float3 c0;
uniform float3 c1;
uniform float3 c2;
uniform float3 c3;
float near(float s, float j) { float d = abs(s - j); d = min(d, 4.0 - d); return clamp(1.0 - d, 0.0, 1.0); }
half4 main(float2 p) {
  float2 d = p - c;
  float r = length(d);
  float u = dir * (r - rb) / travel;
  float limit = 1.0 + (w * 0.5) / travel;
  if (u < -1.5 || u > limit) return half4(0.0);
  float x = atan(d.y, d.x) / 6.2831853 + 0.5;
  float sway = sin(x * 6.2831853 * 3.0 + time * 0.9 + sin(x * 6.2831853 * 5.0 - time * 1.3) * 0.9);
  float curtain = 0.5 + 0.5 * sway;
  float top = (0.35 + 0.65 * amp) * (0.55 + 0.45 * curtain) * limit;
  float body = smoothstep(-(w / travel) - 0.3, -(w / travel) * 0.3, u) * (1.0 - smoothstep(top - 0.45, top, u));
  float rays = 0.86 + 0.14 * sin(x * 6.2831853 * 17.0 + time * 2.0);
  float s = fract(x + time * 0.04) * 4.0;
  float3 col = c0 * near(s, 0.0) + c1 * near(s, 1.0) + c2 * near(s, 2.0) + c3 * near(s, 3.0);
  float alpha = clamp(body * rays * (0.55 + 0.45 * curtain), 0.0, 1.0) * 0.95;
  return half4(half3(col * alpha), half(alpha));
}
`);

function shaderUniforms(b: Band, time: SharedValue<number>, amp: SharedValue<number>, extra: Record<string, number[]>) {
  'worklet';
  return { c: [b.c, b.c], rb: b.rb, travel: b.travel, dir: b.dir, w: b.w, time: time.value / 1000, amp: amp.value, ...extra };
}

/** Alev çemberi: fire licking out of the ring, higher with the voice (its core colour, its tips'). */
function FlameS({ b, cols, amp, time }: P) {
  const core = rgb01(cols[0]);
  const tip = rgb01(cols[1] ?? cols[0]);
  const uniforms = useDerivedValue(() => shaderUniforms(b, time, amp, { core, tip }));
  return (
    <Fill>
      <Shader source={FIRE()} uniforms={uniforms} />
    </Fill>
  );
}

/** Kuzey ışıkları: curtains of light swaying round the face in colours flowing round, taller with the voice. */
function AuroraS({ b, cols, amp, time }: P) {
  const [c0, c1, c2, c3] = cycle(cols, 4).map(rgb01);
  const uniforms = useDerivedValue(() => shaderUniforms(b, time, amp, { c0, c1, c2, c3 }));
  return (
    <Fill>
      <Shader source={AURORA()} uniforms={uniforms} />
    </Fill>
  );
}

const STYLES: Record<WaveStyle, (p: P) => ReactNode> = {
  ring: RingS,
  double: DoubleS,
  spin: SpinS,
  ripple: RippleS,
  sparkle: SparkleS,
  bars: BarsS,
  dots: DotsS,
  comet: CometS,
  pulse: PulseS,
  orbit: OrbitS,
  flow: FlowS,
  flame: FlameS,
  aurora: AuroraS,
  electric: ElectricS,
  // Hareketli halka is a picture (components/room/voice-wave AnimWave); here only its plain ring, should one come.
  anim: RingS,
};

/** A wave in its canvas: `look`'s style and colours, following `level` (or talking by itself), within `band`. */
export function SkiaWave({ look, side, band, level, still }: SkiaWaveProps) {
  const voice = useSharedValue(0);
  useEffect(() => {
    if (!level || still) return;
    // A server room: told where the voice is going, the wave goes there on the UI thread by itself.
    if (levelsLive()) return watchLevel(level, (to) => (voice.value = withTiming(to, { duration: LEVEL_MS, easing: Easing.out(Easing.quad) })));
    const id = level.addListener(({ value }) => {
      voice.value = value;
    });
    return () => level.removeListener(id);
  }, [level, still, voice]);
  const inSight = useInSight();
  const clock = useStepClock(!still && inSight);
  const frozen = useSharedValue(1500);
  const time = still ? frozen : clock;
  const talk = useDerivedValue(() => talkLevel(time.value));
  // The voice as it is at each step of the clock: following it on every frame drew the canvas on every frame.
  const heard = useSharedValue(0);
  useAnimatedReaction(
    () => time.value,
    () => {
      heard.value = voice.value;
    },
  );
  const calm = useSharedValue(0.4);
  const amp = still ? calm : level ? heard : talk;
  const Style = STYLES[look.style] ?? RingS;
  return (
    <View pointerEvents="none" style={{ width: side, height: side }}>
      <Canvas style={{ width: side, height: side }}>
        <Style b={band} cols={look.colors} time={time} amp={amp} />
      </Canvas>
    </View>
  );
}
