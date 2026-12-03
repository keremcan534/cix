// The heart between two partners side by side on the mics (docs/ILISKI_SISTEMI_PLAN.md; the owners, 3 Dec 2026: "seviyesine
// göre etkileşimi ve çekiciliği yükselen"). Each Kalp Seviyesi adds to the one before it (TIERS): a glow, small hearts
// rising, light running along the line, sparkles circling, rings, rays. It answers the two people's voices: the heart
// swells with whoever speaks, small hearts fly from the speaker to the partner, and when both speak hearts burst out of it.
// One clock on the native driver drives everything; the voice layers exist only while someone speaks. "Animasyonları
// azalt" and "Efektleri kapat" leave the heart alone, standing still. Nothing here takes a touch or moves the layout.
import { LinearGradient } from 'expo-linear-gradient';
import { useEffect, useMemo, useState } from 'react';
import { Animated, Easing, Image, Platform, StyleSheet, View } from 'react-native';

import { KalpHeart, kalpArt } from '@/components/kalp-heart';
import { Text } from '@/components/text';
import { heartTier } from '@/lib/bond-link';
import { useTalking, type Talkers } from '@/lib/live/talkers';
import { voiceLevel } from '@/lib/live/voice-level';
import { useSettings } from '@/store';

/** Each level's light (glow, line of light, sparkles). */
const LIGHT: Record<number, readonly [string, string]> = {
  1: ['#FF9CC4', '#FFD3E4'],
  2: ['#FF7FB2', '#FFC9DF'],
  3: ['#FF6FA0', '#FFE0A8'],
  4: ['#FF5FA2', '#FFC1DE'],
  5: ['#FF4F6B', '#FFB3BE'],
  6: ['#7FCBFF', '#E3F4FF'],
  7: ['#FFC24A', '#FFEFC2'],
  8: ['#9BD7FF', '#FFFFFF'],
  9: ['#FF7AB8', '#FFE08A'],
  10: ['#FF4F8B', '#FFD36B'],
};

// Off on the web: a looped native animation there plays only once.
const NATIVE = Platform.OS !== 'web';

/** A clock from 0 to 1 over `ms`, round and round; still at 0 while off. */
function useClock(ms: number, on: boolean) {
  const [t] = useState(() => new Animated.Value(0));
  useEffect(() => {
    if (!on) return;
    t.setValue(0);
    const loop = Animated.loop(Animated.timing(t, { toValue: 1, duration: ms, easing: Easing.linear, useNativeDriver: NATIVE }));
    loop.start();
    return () => loop.stop();
  }, [t, ms, on]);
  return t;
}
/** The clock `by` ahead, still 0 to 1, `times` as fast. */
const ahead = (t: Animated.Value, by: number, times = 1) => Animated.modulo(Animated.add(Animated.multiply(t, times), by), 1);

/** A light `size` px across travelling the line between the two faces; `from` / `to`: -0.5 (left face) to 0.5. */
function Bead({ at, from, to, span, size, color }: { at: ReturnType<typeof ahead>; from: number; to: number; span: number; size: number; color: string }) {
  return (
    <Animated.View
      style={[
        st.mid,
        {
          width: size * 2,
          height: size,
          marginLeft: -size,
          marginTop: -size / 2,
          borderRadius: size,
          backgroundColor: '#fff',
          boxShadow: `0 0 ${size * 2}px ${size * 0.6}px ${color}`,
          opacity: at.interpolate({ inputRange: [0, 0.15, 0.8, 1], outputRange: [0, 1, 1, 0] }),
          transform: [{ translateX: at.interpolate({ inputRange: [0, 1], outputRange: [from * span, to * span] }) }],
        },
      ]}
    />
  );
}

/** A small heart thrown from the speaker's face, in an arc over the gap, into the partner's (`from` -1: the left one). */
function Sent({ at, from, reach, rise, mini, level }: { at: ReturnType<typeof ahead>; from: -1 | 1; reach: number; rise: number; mini: number; level: number }) {
  return (
    <Animated.View
      style={[
        st.mid,
        { width: mini, height: mini, marginLeft: -mini / 2, marginTop: -mini / 2 },
        {
          opacity: at.interpolate({ inputRange: [0, 0.12, 0.85, 1], outputRange: [0, 1, 1, 0] }),
          transform: [
            { translateX: at.interpolate({ inputRange: [0, 1], outputRange: [from * reach, -from * reach] }) },
            { translateY: at.interpolate({ inputRange: [0, 0.25, 0.5, 0.75, 1], outputRange: [0, -rise * 0.75, -rise, -rise * 0.75, 0] }) },
            { scale: at.interpolate({ inputRange: [0, 0.5, 1], outputRange: [0.5, 1.15, 0.6] }) },
          ],
        },
      ]}
    >
      <Image source={kalpArt(level, true)} style={{ width: mini, height: mini }} resizeMode="contain" />
    </Animated.View>
  );
}

/** Voices: the hearts each speaker sends, and the burst when both speak. */
function VoiceLight({ level, size, span, left, right }: { level: number; size: number; span: number; left: boolean; right: boolean }) {
  const tier = heartTier(level);
  const [, spark] = LIGHT[level];
  const t = useClock(Math.max(1100, 1900 - level * 80), true);
  const both = left && right;
  // One to four hearts a side, bigger at higher levels, from just inside one face to just inside the other.
  const beads = tier.voiceBeads;
  const mini = 9 + level * 0.5;
  const reach = span / 2 + size * 0.55;
  const rise = size * (0.55 + level * 0.02);
  return (
    <View style={StyleSheet.absoluteFill}>
      {Array.from({ length: beads }, (_, i) => (
        <View key={i} style={StyleSheet.absoluteFill}>
          {left && <Sent at={ahead(t, i / beads)} from={-1} reach={reach} rise={rise} mini={mini} level={level} />}
          {right && <Sent at={ahead(t, (i + 0.5) / beads)} from={1} reach={reach} rise={both ? rise * 1.35 : rise} mini={mini} level={level} />}
        </View>
      ))}
      <Animated.View
        style={[
          st.mid,
          st.ring,
          { width: size, height: size, marginLeft: -size / 2, marginTop: -size / 2, borderRadius: size / 2, borderColor: spark },
          { opacity: t.interpolate({ inputRange: [0, 1], outputRange: [0.85, 0] }), transform: [{ scale: t.interpolate({ inputRange: [0, 1], outputRange: [0.7, 1.35 + level * 0.05] }) }] },
        ]}
      />
      {both &&
        Array.from({ length: tier.burst }, (_, i) => {
          const a = (i / tier.burst) * Math.PI * 2 - Math.PI / 2;
          const at = ahead(t, (i % 2) * 0.35);
          const far = size * (0.75 + level * 0.025);
          const mini = Math.max(7, size * 0.24);
          return (
            <Animated.View
              key={i}
              style={[
                st.mid,
                { width: mini, height: mini, marginLeft: -mini / 2, marginTop: -mini / 2 },
                {
                  opacity: at.interpolate({ inputRange: [0, 0.2, 1], outputRange: [0, 1, 0] }),
                  transform: [
                    { translateX: at.interpolate({ inputRange: [0, 1], outputRange: [0, Math.cos(a) * far] }) },
                    { translateY: at.interpolate({ inputRange: [0, 1], outputRange: [0, Math.sin(a) * far] }) },
                    { scale: at.interpolate({ inputRange: [0, 0.4, 1], outputRange: [0.3, 1, 0.6] }) },
                  ],
                },
              ]}
            >
              <Image source={kalpArt(level, true)} style={{ width: mini, height: mini }} resizeMode="contain" />
            </Animated.View>
          );
        })}
    </View>
  );
}

/**
 * The heart of `level` (null: the partners hide it: a Lv1 heart, no number), `size` px, between the faces of `left` and
 * `right`; `span`: the px between the two faces' edges.
 */
export function MicHeart({ level, size, span, left, right, talkers }: { level: number | null; size: number; span: number; left: string | null; right: string | null; talkers?: Talkers }) {
  const settings = useSettings();
  const calm = settings.reduceMotion || settings.effectsOff;
  const lv = Math.min(10, Math.max(1, Math.floor(level ?? 1) || 1));
  const tier = heartTier(lv);
  const [glow, spark] = LIGHT[lv];
  const leftSpeaks = useTalking(talkers, left);
  const rightSpeaks = useTalking(talkers, right);
  const speaking = !calm && (leftSpeaks || rightSpeaks);
  const t = useClock(6000, !calm);
  const heart = Math.round(size * tier.scale);
  // The heart swells with the two voices (more at higher levels), on the native driver like the faces' rings.
  const swell = useMemo(
    () =>
      Animated.add(voiceLevel(left ?? ''), voiceLevel(right ?? '')).interpolate({
        inputRange: [0, 1, 2],
        outputRange: [1, 1.1 + lv * 0.012, 1.16 + lv * 0.018],
        extrapolate: 'clamp',
      }),
    [left, right, lv],
  );
  const breath = useMemo(() => ahead(t, 0, 3).interpolate({ inputRange: [0, 0.5, 1], outputRange: [0.55, 1, 0.55] }), [t]);
  return (
    <View style={[st.box, { width: size, height: size }]}>
      {!calm && (
        <View style={StyleSheet.absoluteFill}>
          {tier.rays > 0 && (
            <Animated.View style={[st.mid, { transform: [{ rotate: t.interpolate({ inputRange: [0, 1], outputRange: ['0deg', '360deg'] }) }] }]}>
              {Array.from({ length: tier.rays }, (_, i) => (
                <View key={i} style={[st.ray, { height: heart * 1.5, marginTop: -heart * 0.75, transform: [{ rotate: `${(i * 180) / tier.rays}deg` }] }]}>
                  <LinearGradient colors={['transparent', spark, 'transparent']} style={StyleSheet.absoluteFill} />
                </View>
              ))}
            </Animated.View>
          )}
          <Animated.View
            style={[
              st.mid,
              {
                width: heart * 0.5,
                height: heart * 0.5,
                marginLeft: -heart * 0.25,
                marginTop: -heart * 0.25,
                borderRadius: heart,
                backgroundColor: glow,
                boxShadow: `0 0 ${Math.round(heart * tier.glow)}px ${Math.round(heart * tier.glow * 0.35)}px ${glow}`,
                opacity: breath,
              },
            ]}
          />
          {Array.from({ length: tier.rings }, (_, i) => {
            const at = ahead(t, i / tier.rings, 3);
            return (
              <Animated.View
                key={i}
                style={[
                  st.mid,
                  st.ring,
                  { width: heart, height: heart, marginLeft: -heart / 2, marginTop: -heart / 2, borderRadius: heart / 2, borderColor: i % 2 ? spark : glow },
                  { opacity: at.interpolate({ inputRange: [0, 0.2, 1], outputRange: [0, 0.7, 0] }), transform: [{ scale: at.interpolate({ inputRange: [0, 1], outputRange: [0.6, 1.4] }) }] },
                ]}
              />
            );
          })}
          {span > 0 &&
            Array.from({ length: tier.beads }, (_, i) => {
              const at = ahead(t, i / tier.beads, 2);
              return (
                <View key={i} style={StyleSheet.absoluteFill}>
                  <Bead at={at} from={-0.5} to={0} span={span} size={2.5} color={glow} />
                  <Bead at={at} from={0.5} to={0} span={span} size={2.5} color={glow} />
                </View>
              );
            })}
        </View>
      )}
      <Animated.View style={calm ? null : { transform: [{ scale: swell }] }}>
        <KalpHeart level={lv} size={heart} />
      </Animated.View>
      {!calm && (
        <View style={StyleSheet.absoluteFill}>
          {Array.from({ length: tier.floats }, (_, i) => {
            const at = ahead(t, i / tier.floats, 2);
            const side = i % 2 ? 1 : -1;
            const mini = Math.max(7, heart * (0.2 + (i % 3) * 0.04));
            const x = side * heart * (0.1 + (i % 3) * 0.1);
            return (
              <Animated.View
                key={i}
                style={[
                  st.mid,
                  { width: mini, height: mini, marginLeft: -mini / 2, marginTop: -mini / 2 },
                  {
                    opacity: at.interpolate({ inputRange: [0, 0.15, 0.6, 1], outputRange: [0, 1, 0.9, 0] }),
                    transform: [
                      { translateX: at.interpolate({ inputRange: [0, 0.33, 0.66, 1], outputRange: [x * 0.4, x + 3, x - 3, x + 2] }) },
                      { translateY: at.interpolate({ inputRange: [0, 1], outputRange: [-heart * 0.25, -heart * (0.8 + lv * 0.02)] }) },
                      { scale: at.interpolate({ inputRange: [0, 0.3, 1], outputRange: [0.3, 1, 0.7] }) },
                    ],
                  },
                ]}
              >
                <Image source={kalpArt(lv, true)} style={{ width: mini, height: mini }} resizeMode="contain" />
              </Animated.View>
            );
          })}
          {tier.orbit > 0 && (
            <Animated.View style={[st.mid, { transform: [{ scaleY: 0.62 }, { rotate: ahead(t, 0, 2).interpolate({ inputRange: [0, 1], outputRange: ['0deg', '360deg'] }) }] }]}>
              {Array.from({ length: tier.orbit }, (_, i) => {
                const a = (i / tier.orbit) * Math.PI * 2;
                const r = heart * 0.62;
                const d = i % 2 ? 3 : 4;
                return <View key={i} style={[st.spark, { width: d, height: d, left: Math.cos(a) * r - d / 2, top: Math.sin(a) * r - d / 2, boxShadow: `0 0 6px 1px ${spark}` }]} />;
              })}
            </Animated.View>
          )}
          {speaking && span > 0 && <VoiceLight level={lv} size={heart} span={span} left={leftSpeaks} right={rightSpeaks} />}
        </View>
      )}
      {level !== null && <Text style={[st.lv, { bottom: -9 - (heart - size) / 2 }]}>Lv{level}</Text>}
    </View>
  );
}

const st = StyleSheet.create({
  box: { alignItems: 'center', justifyContent: 'center', overflow: 'visible' },
  mid: { position: 'absolute', left: '50%', top: '50%' },
  ring: { borderWidth: 1.5 },
  ray: { position: 'absolute', left: -1.5, width: 3, opacity: 0.8 },
  spark: { position: 'absolute', borderRadius: 3, backgroundColor: '#fff' },
  lv: { position: 'absolute', color: '#fff', fontSize: 8, fontWeight: '900', backgroundColor: '#C2185B', borderRadius: 6, paddingHorizontal: 3, overflow: 'hidden' },
});
