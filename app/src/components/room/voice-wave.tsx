// Ses dalgası: the ring around a speaker's seat, which grows and glows with their voice (lib/live/voice-level). With no
// wave worn it is the plain ring in the speaker's gender color (parts VOICE_RING). The paid ones (the shop's 'wave'
// slot, server/api/catalog.mjs; data/catalog.ts COSMETICS) are drawn here in code and follow the same voice level: the
// app's own four, and the ones the team adds in Yönetim › Mağaza (data/catalog remote.wave: one of the same styles in
// its own colours, the sparkle style's sparks maybe a picture). Each app's wave is one of those styles too (OWN_LOOKS).
// The styles (lib/shop-live-core WAVE_STYLES): a ring, two rings, turning colours, a ripple, sparks; and since the 18 new
// waves (owners, 28 Nov 2026) an equaliser's bars, star dust, comets, a heartbeat, two orbits, a sound wave's line, fire,
// an aurora and electricity. On a phone those are drawn with Skia (components/room/wave-skia, "aşırı havalı": neon with a
// glow, colours flowing, fire per pixel). Each Skia wave is a window of its own to the phone, drawn anew on the UI thread
// at every step, so the first five (VIEW_STYLES) are drawn here with pictures and plain views, the same neon: the phone
// only moves them. The plain views of the others are the web build's and "Efektleri kapat"'s. A face
// wearing a picture frame has its wave inside the frame's hole (`inside`, components/fx/frame-art `rim`).
// Every wave is drawn the same way and the same size (lib/seat-cell ringOf): behind the face and its frame for every
// face, framed or not (components/room/parts Seat; the owners' call in güncelleme 5, "dalgalar çerçeveyi kesiyor": the
// ring never covers a frame), just outside the face (never on the photo), and the voice takes it at most `reach` px
// further out. So a speaker's ring looks the same on their own phone and on everyone else's whatever frame they wear,
// and never runs over the next seat.
// Hareketli halka (`anim`, owners 13 Dec 2026: "örneklerdeki gibi … bozulmasın"): a ring drawn as a moving picture, an
// animated WebP of glowing light (AnimWave), turned here on the native driver (smooth whatever the file's frame rate),
// grown and brightened with the voice: its main line just outside the face, its light spreading past it like the
// examples (owners: "örnek videolardan daha basit görünüyor"), out to the seat's glow reach (lib/seat-cell glowReach:
// about a quarter of the face, inside the seat's cell, over the top of the name's line at most). A few play at once (ANIM_MAX); the others, "Efektleri kapat", "Düşük
// veri modu" and reduced motion draw its plain ring in its colour.
import { useCallback, useEffect, useMemo, useState, useSyncExternalStore } from 'react';
import { Animated, Image, Platform, StyleSheet, View, type ViewStyle } from 'react-native';

import { Photo } from '@/components/photo';
import { eventWaveOf } from '@/components/events/event-dress-art';
import { SKIA_WAVES, SkiaWave } from '@/components/room/wave-skia';
import { cosmeticById } from '@/data/catalog';
import { spin as turn, useCycle, type Cycle } from '@/lib/beat';
import { useInSight } from '@/lib/motion-scope';
import { RING_GAP, ringOf } from '@/lib/seat-cell';
import type { WaveLook, WaveStyle } from '@/lib/shop-live-core';
import { MovingImage } from '@/components/moving-image';
import { ANIM_FACE, animScale, insideBand, outsideBand } from '@/lib/wave-motion';
import { useSettings } from '@/store';
import { semantic } from '@/theme';

/** The speaking ring's color: pink for women, blue for men, white when the gender isn't known or is hidden. */
export const VOICE_RING = { Kadın: semantic.live, Erkek: '#3D9BFF', none: '#FFFFFF' } as const;
/** My own ring's color, from my profile (a hidden gender: white). */
export const voiceOf = (gender: string | null | undefined, shown = true) => (shown && (gender === 'Kadın' || gender === 'Erkek') ? VOICE_RING[gender] : VOICE_RING.none);

export const WAVE_IDS = ['wv-sparkle', 'wv-flame', 'wv-rainbow', 'wv-gold'] as const;
export type WaveId = (typeof WAVE_IDS)[number];
export const isWave = (id: unknown): id is WaveId => typeof id === 'string' && (WAVE_IDS as readonly string[]).includes(id);

/**
 * A mic effect (the shop's 'micfx', lib/animations) as the speaking ring draws it (güncelleme 6). They used to play in a
 * layer over the whole room at a fixed size, so on big faces they ran over the photo and on small ones over the next
 * seat and the name, and each phone sized them its own way. Now the seat draws them, with the same rule as every wave:
 * outside the photo, behind the frame, within the seat. Neon Halka: the turning colour ring; Ses Halkası: the ripple;
 * Dönen Yıldızlar and the others: sparks turning on the ring.
 */
export function micFxWave(motion: string | null | undefined): WaveId | null {
  if (!motion) return null;
  return motion === 'ring' ? 'wv-rainbow' : motion === 'wave' ? 'wv-gold' : 'wv-sparkle';
}

const FLAME = ['#FF8A3D', '#FF3B30'] as const;
const GOLD = '#F6BD60';
// No purple: red, yellow, turquoise and blue round the ring.
const RAINBOW = ['#FF3B30', '#FFD60A', '#13D9DF', '#3D9BFF'] as const;
/** The app's own waves as styles: Parıltı is the speaker's own ring with white sparks. */
const OWN_LOOKS: Record<WaveId, (voice: string) => WaveLook> = {
  'wv-sparkle': (voice) => ({ style: 'sparkle', colors: [voice, '#FFFFFF'] }),
  'wv-flame': () => ({ style: 'double', colors: FLAME }),
  'wv-rainbow': () => ({ style: 'spin', colors: RAINBOW }),
  'wv-gold': () => ({ style: 'ripple', colors: [GOLD] }),
};
/**
 * Rütbe mikrofon efektleri (server/api/rank-privileges.mjs RANK_MIC_EFFECTS, mf-rutbe-N): each tier's own speaking
 * ring, worn by the server for a Rütbe that has no Mağaza effect linked to its tier. Richer toward Dük, in the tiers'
 * frame colours (components/fx/frame-art fr-rutbe-N): a rose ripple, a copper double ring, a night-blue orbit, a rose
 * comet, a gold aurora. Drawn like every wave: within the seat, behind the frame, off with "Efektleri kapat".
 */
export const RANK_WAVES: Record<string, WaveLook> = {
  'mf-rutbe-1': { style: 'ripple', colors: ['#FF6576'] },
  'mf-rutbe-2': { style: 'double', colors: ['#E8A08C', '#FFD9C9'] },
  'mf-rutbe-3': { style: 'orbit', colors: ['#3B82F6', '#BFD9FF'] },
  'mf-rutbe-4': { style: 'comet', colors: ['#FF5FA2', '#FFD1E6'] },
  'mf-rutbe-5': { style: 'aurora', colors: ['#F6BD60', '#FFE7A8', '#FFF4DE', '#E0AE64'] },
};
export const isRankMicFx = (id: unknown): id is string => typeof id === 'string' && Object.prototype.hasOwnProperty.call(RANK_WAVES, id);

/** How the worn wave is drawn: the app's own, or the team's (taken off the shelf too); null is the plain ring. */
export function waveLookOf(wave: string | null | undefined, voice: string): WaveLook | null {
  // An app's own wave drawn anew in the panel (shoplooks=1) wears that look, in the shop and in every room.
  if (isWave(wave)) return cosmeticById(wave)?.remote?.wave ?? OWN_LOOKS[wave](voice);
  if (isRankMicFx(wave)) return RANK_WAVES[wave];
  // A running event's theme, worn by everyone on a mic (data/event-dress).
  return eventWaveOf(wave) ?? (wave ? cosmeticById(wave)?.remote?.wave : undefined) ?? null;
}

/**
 * The web build's glow. A phone draws these plain rings for "Efektleri kapat" or with no wave worn, and there a blurred
 * shadow is blurred again on every frame the voice moves the ring: none, or the soft ring picture (RingLight).
 */
const glow = (c: string, r: number) => (Platform.OS === 'web' ? `0 0 ${r}px ${c}CC` : undefined);
/** A soft ring of light: its middle line is three quarters of the way out, the rest fades to nothing. */
const RING_GLOW = require('../../../assets/fx/ring-glow.png');
/** A quarter of a neon ring, fading into the next one: four of them, tinted and turned, are a ring of four colours. */
const RING_WEDGE = require('../../../assets/fx/ring-wedge.png');
const STAR = require('../../../assets/fx/yildiz-parilti.png');
/** Those pictures' place in a ring's box `side` px wide with a ring of width `w` (their ring on its middle line). */
const ringPic = (side: number, w: number) => {
  const box = ((side - w) * 4) / 3;
  return { position: 'absolute' as const, left: (side - box) / 2, top: (side - box) / 2, width: box, height: box };
};
function RingLight({ side, w, color, strength = 0.75 }: { side: number; w: number; color: string; strength?: number }) {
  if (Platform.OS === 'web') return null;
  return <Image source={RING_GLOW} style={[ringPic(side, w), { tintColor: color, opacity: strength }]} />;
}
/** A line of width `width` round a box, `d` px in from its edge. */
const lineIn = (side: number, d: number, width: number, c: string): ViewStyle => ({ position: 'absolute', left: d, top: d, right: d, bottom: d, borderRadius: side, borderWidth: width, borderColor: c });
/** A neon ring's layers in its box: the light, the colour, a thin white-hot core. */
function NeonRing({ side, w, color, core = 0.5 }: { side: number; w: number; color: string; core?: number }) {
  const thin = Math.max(0.6, w * 0.32);
  return (
    <>
      <RingLight side={side} w={w} color={color} />
      <View style={[lineIn(side, 0, w, color), { boxShadow: glow(color, w * 2) }]} />
      <View style={lineIn(side, (w - thin) / 2, thin, `rgba(255,255,255,${core})`)} />
    </>
  );
}
/** The native driver where there is one (the web build has none: asked for it, its turning clocks stood still). */
const NATIVE = Platform.OS !== 'web';

/** The styles that move on their own, and how long one turn of their clock takes (ms). */
const CLOCK_MS: Partial<Record<WaveStyle, number>> = {
  sparkle: 2_600,
  spin: 3_200,
  ripple: 1_300,
  bars: 1_100,
  dots: 7_000,
  comet: 1_700,
  pulse: 1_500,
  orbit: 2_800,
};

type Num = number | Animated.AnimatedInterpolation<number> | Animated.AnimatedMultiplication | Animated.AnimatedAddition;
/** What every style is drawn with: the ring's box and width, how far the voice takes it, and the clocks. */
type Draw = {
  c: readonly string[];
  /** The ring's box round the face, its side, its width, and the scale at which it reaches the edge of the reach. */
  box: ViewStyle;
  side: number;
  w: number;
  max: number;
  blur: number;
  level: Animated.Value;
  clock: Cycle;
  still?: boolean;
  /** The ring's scale and opacity with the voice; `at` any other range with it. */
  grow: Num;
  fade: Num;
  at: (lo: number, hi: number) => Animated.AnimatedInterpolation<number>;
  /** The clock as one turn, clockwise. */
  spin: Animated.AnimatedInterpolation<string>;
};
/** A ring of colour `c` and width `width` round `box`, glowing. */
const ringIn = (box: ViewStyle, c: string, width: number, blur: number): ViewStyle => ({ ...box, borderWidth: width, borderColor: c, boxShadow: glow(c, blur) });
/** `box` made smaller by `d` px each way (a thinner ring on the face's side of the band). */
function inset(box: ViewStyle, d: number): ViewStyle {
  const side = Number(box.width) - 2 * d;
  return { ...box, left: Number(box.left) + d, top: Number(box.top) + d, width: side, height: side, borderRadius: side / 2 };
}
/** One of `n` spots round the box: a full-size layer turned to its place, the spot at its top (on the ring's band). */
const spot = (i: number, n: number, offset = 0): ViewStyle => ({ ...StyleSheet.absoluteFill, alignItems: 'center', transform: [{ rotate: `${(360 / n) * i + offset}deg` }] });
/** A bar's height at the clock's quarter `k` (the fifth is the first again, so the loop has no seam): 0.3 to 1. */
function wiggle(i: number, k: number) {
  const x = Math.sin(i * 12.9898 + (k % 4) * 78.233) * 43_758.5453;
  return 0.3 + 0.7 * (x - Math.floor(x));
}

/**
 * Ekolayzır: short bars standing round the face like an equaliser's, each rising with the voice to its own height
 * (and changing with the clock), at most to the edge of the reach; a thin ring under them. Colours go round in turn.
 */
function Bars({ c, box, side, w, max, blur, level, clock, still, fade }: Draw) {
  const n = Math.max(12, Math.min(24, Math.round((side * Math.PI) / 11)));
  const bw = Math.max(2, Math.round(w * 0.7));
  // From just outside the face (the band's inner edge) to the edge of the reach, as a share of the bar at rest.
  const extra = Math.max(0, ((side * max) / 2 - (side / 2 - w)) / w - 1);
  const bars = useMemo(
    () =>
      Array.from({ length: n }, (_, i) => {
        if (still) {
          const k = extra * 0.45 * wiggle(i, 0);
          return { s: 1 + k, ty: (-k * w) / 2 } as { s: Num; ty: Num };
        }
        const lw = Animated.multiply(level, clock.interpolate({ inputRange: [0, 0.25, 0.5, 0.75, 1], outputRange: [0, 1, 2, 3, 4].map((k) => wiggle(i, k)) }));
        // Grown from its foot: scaled about its middle, then moved out by half of what it grew.
        return { s: Animated.add(1, Animated.multiply(lw, extra)), ty: Animated.multiply(lw, (-extra * w) / 2) };
      }),
    [n, extra, w, still, level, clock],
  );
  return (
    <>
      <Animated.View pointerEvents="none" style={[ringIn(inset(box, Math.max(0, w - 1.5)), c[0], 1.5, blur), { opacity: fade }]} />
      {bars.map((b, i) => (
        <View key={i} pointerEvents="none" style={[box, spot(i, n)]}>
          <Animated.View style={{ width: bw, height: w, borderRadius: bw / 2, backgroundColor: c[i % c.length], opacity: fade, transform: [{ translateY: b.ty }, { scaleY: b.s }] }} />
        </View>
      ))}
    </>
  );
}

/**
 * Yıldız tozu in plain views (the web build): twelve pearls on a faint thread round the face, big and small in turn
 * (two colours: the big ones', the small ones'), slowly turning.
 */
function Dots({ c, box, w, blur, still, grow, fade, at, spin }: Draw) {
  const big = Math.max(3, Math.round(w * 1.3));
  const small = Math.max(2, Math.round(big * 0.7));
  return (
    <>
      <Animated.View pointerEvents="none" style={[ringIn(inset(box, Math.max(0, (w - 1) / 2)), c[0], 1, blur), { opacity: still ? 0.35 : at(0.2, 0.45), transform: [{ scale: grow }] }]} />
      <Animated.View pointerEvents="none" style={[box, { opacity: fade, transform: [{ scale: grow }, ...(still ? [] : [{ rotate: spin }])] }]}>
        {Array.from({ length: 12 }, (_, i) => {
          const d = i % 2 ? small : big;
          const tint = c[i % 2] ?? c[0];
          return (
            <View key={i} style={spot(i, 12)}>
              <View style={{ width: d, height: d, borderRadius: d / 2, marginTop: w / 2 - d / 2, backgroundColor: tint, boxShadow: i % 2 ? undefined : glow(tint, 4) }} />
            </View>
          );
        })}
      </Animated.View>
    </>
  );
}

/** Kuyruklu yıldız: a bright head (the second colour) racing round a faint ring with its tail behind it (the first). */
function Comet({ c, box, w, blur, still, grow, fade, at, spin }: Draw) {
  const head = Math.max(4, Math.round(Math.min(w * 1.6, w + 2)));
  const tail = [0.85, 0.72, 0.6, 0.5, 0.4, 0.32];
  return (
    <>
      <Animated.View pointerEvents="none" style={[ringIn(box, c[0], Math.max(1.5, w - 1), blur), { opacity: still ? 0.45 : at(0.25, 0.55), transform: [{ scale: grow }] }]} />
      <Animated.View pointerEvents="none" style={[box, { opacity: fade, transform: [{ scale: grow }, ...(still ? [] : [{ rotate: spin }])] }]}>
        {tail.map((k, i) => {
          const d = Math.max(2, Math.round(head * k));
          // Behind the head: it turns clockwise.
          return (
            <View key={i} style={spot(0, 1, -(i + 1) * 11)}>
              <View style={{ width: d, height: d, borderRadius: d / 2, marginTop: w / 2 - d / 2, backgroundColor: c[0], opacity: 0.85 - i * 0.12 }} />
            </View>
          );
        })}
        <View style={spot(0, 1)}>
          <View style={{ width: head, height: head, borderRadius: head / 2, marginTop: w / 2 - head / 2, backgroundColor: c[1] ?? c[0], boxShadow: glow(c[1] ?? c[0], 6) }} />
        </View>
      </Animated.View>
    </>
  );
}

/** Kalp atışı: the ring beats twice and pauses, a ripple of each colour leaving it on each beat. */
function Pulse({ c, box, w, max, blur, clock, still, fade, at }: Draw) {
  const thump = 1.05;
  const beat = clock.interpolate({ inputRange: [0, 0.08, 0.16, 0.26, 0.36, 1], outputRange: [1, thump, 1, 1.035, 1, 1] });
  // The beat on top of the voice stays inside the reach.
  const base = still ? 1 : Animated.multiply(at(1, Math.max(1, max / thump)), beat);
  const wave = (color: string, from: number) => (
    <Animated.View
      pointerEvents="none"
      style={[
        ringIn(box, color, 1.5, blur),
        {
          opacity: clock.interpolate({ inputRange: [0, from, from + 0.5, 1], outputRange: [from ? 0 : 0.9, 0.9, 0, 0] }),
          transform: [{ scale: clock.interpolate({ inputRange: [0, from, from + 0.5, 1], outputRange: [1, 1, max, max] }) }],
        },
      ]}
    />
  );
  return (
    <>
      {!still && wave(c[0], 0)}
      {!still && wave(c[1] ?? c[0], 0.16)}
      <Animated.View pointerEvents="none" style={[ringIn(box, c[0], w + 0.5, blur), { opacity: fade, transform: [{ scale: base }] }]} />
    </>
  );
}

/** Çift yörünge: two arcs of the first colour turning one way on the face, two of the second further out the other way. */
function Orbit({ c, box, w, max, clock, still, fade, at, spin }: Draw) {
  const half = 1 + (max - 1) / 2;
  const back = clock.interpolate({ inputRange: [0, 1], outputRange: ['360deg', '0deg'] });
  return (
    <>
      <Animated.View
        pointerEvents="none"
        style={[
          box,
          { borderWidth: Math.max(1.5, w - 1), borderColor: 'transparent', borderLeftColor: c[1] ?? c[0], borderRightColor: c[1] ?? c[0] },
          { opacity: still ? 0.7 : at(0.35, 0.95), transform: [{ scale: still ? half : at(1 + (max - 1) * 0.45, max) }, ...(still ? [] : [{ rotate: back }])] },
        ]}
      />
      <Animated.View
        pointerEvents="none"
        style={[
          box,
          { borderWidth: w, borderColor: 'transparent', borderTopColor: c[0], borderBottomColor: c[0] },
          { opacity: fade, transform: [{ scale: still ? 1 : at(1, half) }, ...(still ? [] : [{ rotate: spin }])] },
        ]}
      />
    </>
  );
}

const NEW_STYLES = { bars: Bars, dots: Dots, comet: Comet, pulse: Pulse, orbit: Orbit } as const;
const isNewStyle = (s: WaveStyle | null): s is keyof typeof NEW_STYLES => !!s && s in NEW_STYLES;

type Props = {
  /** The worn wave's id; anything else: the plain ring. */
  wave?: string | null;
  /** The face's size: the ring goes round it (`inside`: the frame's hole's). */
  size: number;
  /** The speaker's gender color. */
  color: string;
  /** Their voice, 0..1. */
  level: Animated.Value;
  /** Reduce motion: a still ring. */
  still?: boolean;
  /** How far (px) past the face the ring may go at full voice (a seat: lib/seat-cell ringReach); default a seventh of it. */
  reach?: number;
  /** How far (px) past the face a moving ring's light may spread (a seat: lib/seat-cell glowReach); default `reach`. */
  glow?: number;
  /**
   * Inside a picture frame's hole (components/fx/frame-art `rim`, owners 28 Nov 2026: "çerçeveler ses dalgalarını
   * kapamasın"): the wave on the photo's rim, under the frame's picture, the voice taking it a little further in. The
   * frame never covers it and it never covers the frame.
   */
  inside?: boolean;
  /** The shop's sample: a Skia wave talks by itself (lib/wave-motion talkLevel) instead of following `level`. */
  sample?: boolean;
};

/**
 * The worn wave: drawn with Skia where the phone has it (wave-skia: neon, glow, fire…), else in plain views (the web
 * build, "Efektleri kapat" on a slow phone, a sparkle with the team's picture, the plain ring of no wave).
 */
export function VoiceWave(props: Props) {
  const { wave, size, color, level, still, reach = Math.round(size / 7), inside, sample } = props;
  const { effectsOff, lowData } = useSettings();
  const look = waveLookOf(wave, color);
  if (look?.style === 'anim') return look.art && !effectsOff && !lowData && !still ? <AnimWave {...props} look={look} source={look.art.src ?? { uri: look.art.url }} /> : <PlainWave {...props} />;
  if (!SKIA_WAVES || effectsOff || !look || look.art || VIEW_STYLES.has(look.style)) return <PlainWave {...props} />;
  const w = ringOf(size, reach).width;
  const { side, band } = inside ? insideBand(size, w) : outsideBand(size, reach, w, RING_GAP);
  return (
    <View pointerEvents="none" style={{ position: 'absolute', left: (size - side) / 2, top: (size - side) / 2, width: side, height: side }}>
      <SkiaWave look={look} side={side} band={band} level={sample ? undefined : level} still={still} />
    </View>
  );
}

/** The styles drawn with views on phones too (the header says why). */
const VIEW_STYLES: ReadonlySet<WaveStyle> = new Set<WaveStyle>(['ring', 'double', 'spin', 'ripple', 'sparkle']);
/** The styles a phone without Skia (the web build) draws for the new APK's, in plain views. */
const PLAIN_AS: Partial<Record<WaveStyle, WaveStyle>> = { flow: 'spin', flame: 'double', aurora: 'spin', electric: 'ripple', anim: 'ring' };

/** How many moving rings play at once (each is unpacked a dozen times a second); the others draw their plain ring. */
const ANIM_MAX = 6;
const animPlayers: object[] = [];
const animWatchers = new Set<() => void>();
const animWatch = (f: () => void) => (animWatchers.add(f), () => void animWatchers.delete(f));
function useAnimPlace(want: boolean) {
  const [me] = useState(() => ({}));
  useEffect(() => {
    if (!want) return;
    animPlayers.push(me);
    animWatchers.forEach((f) => f());
    return () => {
      animPlayers.splice(animPlayers.indexOf(me), 1);
      animWatchers.forEach((f) => f());
    };
  }, [want, me]);
  const among = useCallback(() => {
    const i = animPlayers.indexOf(me);
    return i >= 0 && i < ANIM_MAX;
  }, [me]);
  return useSyncExternalStore(animWatch, among, among) && want;
}

function AnimWave(props: Props & { look: WaveLook; source: number | { uri: string } }) {
  const { size, level, reach = Math.round(size / 7), glow = reach, inside, look, source } = props;
  const inSight = useInSight();
  const plays = useAnimPlace(inSight);
  const spins = look.spin ?? 0;
  const clock = useCycle(spins ? Math.round(60_000 / Math.abs(spins)) : 1000, plays && spins !== 0);
  const { rest, full } = animScale(size, glow, inside);
  const side = size / ANIM_FACE;
  if (!plays) return <PlainWave {...props} />;
  const at = (lo: number, hi: number) => level.interpolate({ inputRange: [0, 1], outputRange: [lo, hi], extrapolate: 'clamp' });
  return (
    <Animated.View
      pointerEvents="none"
      style={{
        position: 'absolute',
        left: (size - side) / 2,
        top: (size - side) / 2,
        width: side,
        height: side,
        opacity: at(0.8, 1),
        transform: [{ scale: at(rest, full) }, ...(spins ? [{ rotate: turn(clock, spins > 0 ? 1 : -1) }] : [])],
      }}
    >
      {/* Hareketli halka's animated WebP: iOS plays it only through expo-image (components/moving-image). */}
      <MovingImage source={source} style={{ width: side, height: side }} resizeMode="contain" />
    </Animated.View>
  );
}

function PlainWave({ wave, size, color, level, still, reach = Math.round(size / 7), inside }: Props) {
  const look = waveLookOf(wave, color);
  const kind = look ? (PLAIN_AS[look.style] ?? look.style) : null;
  const c = look?.colors ?? [color];
  // One clock for the styles that move on their own (the sparks' orbit, the turning colours, the ripple).
  const ms = !still && kind ? CLOCK_MS[kind] : undefined;
  const clock = useCycle(ms ?? 1000, ms !== undefined);

  const ring0 = ringOf(size, reach);
  const w = ring0.width;
  // Inside a frame's hole the ring lies on the photo's rim and the voice takes it a little further in (the frame is past
  // it); the plain ring of no wave only brightens there.
  const side = inside ? size - 1 : ring0.side;
  const inward = kind && VIEW_STYLES.has(kind) ? Math.max(1.5, size * 0.05) : 0;
  const max = inside ? 1 - (2 * inward) / side : ring0.max;
  // The ring's box, centred on the face: at rest its inner edge is just outside the face.
  const box: ViewStyle = { position: 'absolute', left: (size - side) / 2, top: (size - side) / 2, width: side, height: side, borderRadius: side / 2 };
  const blur = Math.max(3, Math.round(reach * 0.8));
  const at = (lo: number, hi: number) => level.interpolate({ inputRange: [0, 1], outputRange: [lo, hi], extrapolate: 'clamp' });
  const grow = still ? 1 : at(1, max);
  const fade = still ? 0.9 : at(0.55, 1);
  const spin = clock.interpolate({ inputRange: [0, 1], outputRange: ['0deg', '360deg'] });

  if (isNewStyle(kind)) {
    const Style = NEW_STYLES[kind];
    return <Style c={c} box={box} side={side} w={w} max={max} blur={blur} level={level} clock={clock} still={still} grow={grow} fade={fade} at={at} spin={spin} />;
  }

  const neon = (c: string, opts: { width?: number; core?: number; opacity: Num; scale: Num }) => (
    <Animated.View pointerEvents="none" style={[box, { opacity: opts.opacity, transform: [{ scale: opts.scale }] }]}>
      <NeonRing side={side} w={opts.width ?? w} color={c} core={opts.core} />
    </Animated.View>
  );

  if (kind === 'spin') {
    // A ring turning in its colours (Gökkuşağı: four), each fading into the next: a ring, not a disc, so none of it shows
    // on the photo or inside a frame. The web has its four sides.
    const of = (i: number) => c[i % c.length];
    if (Platform.OS === 'web')
      return (
        <Animated.View
          pointerEvents="none"
          style={[
            box,
            { borderWidth: w, borderTopColor: of(0), borderRightColor: of(1), borderBottomColor: of(2), borderLeftColor: of(3), boxShadow: glow(of(1), blur) },
            { opacity: fade, transform: [{ scale: grow }, { rotate: spin }] },
          ]}
        />
      );
    const thin = Math.max(0.6, w * 0.3);
    return (
      <Animated.View pointerEvents="none" style={[box, { opacity: fade, transform: [{ scale: grow }, { rotate: spin }] }]}>
        <RingLight side={side} w={w} color={of(0)} strength={0.45} />
        {[0, 1, 2, 3].map((i) => (
          <Image key={i} source={RING_WEDGE} style={[ringPic(side, w), { tintColor: of(i), transform: [{ rotate: `${90 * i}deg` }] }]} />
        ))}
        <View style={lineIn(side, (w - thin) / 2, thin, 'rgba(255,255,255,0.4)')} />
      </Animated.View>
    );
  }

  if (kind === 'double') {
    // The first colour's ring on the face and the second's that the voice takes further out (Alev: orange and red); both
    // stay inside the reach.
    const half = 1 + (max - 1) / 2;
    return (
      <>
        {neon(c[1] ?? c[0], { width: Math.max(1.5, w - 1), core: 0.35, opacity: still ? 0.6 : at(0.25, 0.9), scale: still ? half : at(1 + (max - 1) * 0.35, max) })}
        {neon(c[0], { opacity: fade, scale: still ? 1 : at(1, half) })}
      </>
    );
  }

  if (kind === 'ripple') {
    // Two ripples that leave the ring in turn and fade out by the edge of the reach (Altın Halka).
    const later = Animated.modulo(Animated.add(clock, 0.5), 1) as unknown as Cycle;
    const wave = (t: Cycle) =>
      neon(c[0], { width: 1.5, core: 0.3, opacity: t.interpolate({ inputRange: [0, 1], outputRange: [0.85, 0] }), scale: t.interpolate({ inputRange: [0, 1], outputRange: [1, max] }) });
    return (
      <>
        {!still && wave(clock)}
        {!still && wave(later)}
        {neon(c[0], { width: w + 1, opacity: fade, scale: grow })}
      </>
    );
  }

  // The plain ring: the speaker's colour with no wave, the wave's own colour for the ring style and the sparkle's ring.
  const plain = kind ? (
    neon(c[0], { opacity: fade, scale: grow })
  ) : (
    <Animated.View pointerEvents="none" style={[box, { opacity: fade, transform: [{ scale: grow }] }]}>
      <RingLight side={side} w={w} color={c[0]} />
      <View style={[lineIn(side, 0, w, c[0]), { boxShadow: glow(c[0], blur) }]} />
    </Animated.View>
  );
  if (kind !== 'sparkle') return plain;
  // Parıltı: the ring with four sparks turning on it, in the second colour (the app's: white) or the team's picture.
  const tint = c[1] ?? '#FFFFFF';
  const pic = look?.art?.url;
  const shape = pic ? Math.max(8, Math.round(size / 6)) : Math.max(10, Math.round(w * 4.2));
  const onLine = inside ? 0 : (w - shape) / 2;
  const twinkle = (i: number) => {
    const t = Animated.modulo(Animated.add(Animated.multiply(clock, 3), i / 4), 1) as unknown as Cycle;
    return t.interpolate({ inputRange: [0, 0.5, 1], outputRange: [0.55, 1.1, 0.55] });
  };
  return (
    <>
      {plain}
      <Animated.View pointerEvents="none" style={[box, { transform: [{ scale: grow }, { rotate: spin }] }]}>
        {[0, 90, 180, 270].map((deg, i) => (
          <View key={deg} style={[StyleSheet.absoluteFill, { alignItems: 'center', transform: [{ rotate: `${deg}deg` }] }]}>
            {/* On the ring, centred on its line; inside a frame's hole, within the ring (the hole would cut it in half). */}
            {pic ? (
              <MovingImage source={{ uri: pic }} resizeMode="contain" style={{ width: shape, height: shape, marginTop: onLine }} />
            ) : (
              <Animated.Image source={STAR} resizeMode="contain" style={{ width: shape, height: shape, marginTop: onLine, tintColor: tint, transform: [{ scale: still ? 1 : twinkle(i) }] }} />
            )}
          </View>
        ))}
      </Animated.View>
    </>
  );
}

/** A voice level that flickers the way speech does (the shop's samples: a face talking, with no one talking). */
export function useTalkLevel(still?: boolean) {
  const [level] = useState(() => new Animated.Value(0));
  const inSight = useInSight();
  useEffect(() => {
    if (still || !inSight) return;
    const steps = [0.55, 0.2, 0.85, 0.35, 0.7, 0.15, 0.95, 0.4];
    const talk = Animated.loop(Animated.sequence(steps.map((toValue, i) => Animated.timing(level, { toValue, duration: 120 + (i % 3) * 50, useNativeDriver: NATIVE }))));
    talk.start();
    return () => talk.stop();
  }, [still, inSight, level]);
  return level;
}

/** The shop's sample: a face talking with this wave (the level flickers the way speech does), drawn as on a seat. */
export function WavePreview({ wave, uri, color, size = 64, still }: { wave: string; uri: string; color: string; size?: number; still?: boolean }) {
  const level = useTalkLevel(still);
  return (
    <View style={{ width: size, height: size, alignItems: 'center', justifyContent: 'center' }}>
      <VoiceWave wave={wave} size={size} color={color} level={level} still={still} sample />
      <Photo uri={uri} kind="face" style={{ width: size, height: size, borderRadius: size / 2 }} />
    </View>
  );
}
