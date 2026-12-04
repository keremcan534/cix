// The heart (a relationship) or the emblem (any other bond, MicBond) between two people side by side on the mics (docs/ILISKI_SISTEMI_PLAN.md; the owners, 3 Dec 2026: "seviyesine
// göre etkileşimi ve çekiciliği yükselen"). Each Kalp Seviyesi adds to the one before it (TIERS): a glow, small hearts
// rising, light running along the line, sparkles circling, rings, rays. It answers the two people's voices: the heart
// swells with whoever speaks, small hearts fly from the speaker to the partner, and when both speak hearts burst out of it.
// Another bond does the same in its kind's colours, with its own small emblem flying (its stage: bondStage).
// The shared clock (lib/beat) drives everything and each layer is drawn once; the voice layers exist only while someone
// speaks. Every light is a tinted picture: a blurred shadow is blurred again on each step it moves. "Animasyonları azalt"
// and "Efektleri kapat" leave the heart alone, standing still. Nothing here takes a touch or moves the layout.
import { LinearGradient } from 'expo-linear-gradient';
import { memo, useMemo, type ReactNode } from 'react';
import { Animated, Image, StyleSheet, View, type ImageSourcePropType } from 'react-native';

import { bondSkin } from '@/components/bond-art';
import { BondMark } from '@/components/bond-mark';
import { KalpHeart, kalpArt } from '@/components/kalp-heart';
import { Text } from '@/components/text';
import { spin, useCycle, type Cycle } from '@/lib/beat';
import type { BondKind } from '@/data/bonds';
import { bondStage, heartTier } from '@/lib/bond-link';
import { useTalking, type Talkers } from '@/lib/live/talkers';
import { voiceLevel } from '@/lib/live/voice-level';
import { useSettings } from '@/store';

const GLOW = require('../../../assets/fx/glow.png');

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
/** What a mark sends around: its light and its small picture. The same object at each draw (the layers are memoed). */
type Skin = { light: readonly [string, string]; mini: ImageSourcePropType };
const HEARTS: readonly Skin[] = Array.from({ length: 10 }, (_, i) => ({ light: LIGHT[i + 1], mini: kalpArt(i + 1, true) }));

/** The clock `by` ahead, still 0 to 1, `times` as fast. */
const ahead = (t: Cycle, by: number, times = 1) => Animated.modulo(Animated.add(times === 1 ? t : Animated.multiply(t, times), by), 1) as unknown as Cycle;
/** A soft round light `size` px across its bright part, in `color` (the picture fades out to nothing at twice that). */
const light = (size: number, color: string) => ({ position: 'absolute' as const, left: -size, top: -size, width: size * 2, height: size * 2, tintColor: color });

/** A light `size` px across travelling the line between the two faces; `from` / `to`: -0.5 (left face) to 0.5. */
function Bead({ at, from, to, span, size, color }: { at: Cycle; from: number; to: number; span: number; size: number; color: string }) {
  return (
    <Animated.View
      style={[
        st.mid,
        {
          opacity: at.interpolate({ inputRange: [0, 0.15, 0.8, 1], outputRange: [0, 1, 1, 0] }),
          transform: [{ translateX: at.interpolate({ inputRange: [0, 1], outputRange: [from * span, to * span] }) }],
        },
      ]}
    >
      <Image source={GLOW} style={light(size * 3.2, color)} />
      <View style={{ position: 'absolute', left: -size, top: -size / 2, width: size * 2, height: size, borderRadius: size, backgroundColor: '#fff' }} />
    </Animated.View>
  );
}

/** A small heart thrown from the speaker's face, in an arc over the gap, into the partner's (`from` -1: the left one). */
function Sent({ at, from, reach, rise, mini, art }: { at: Cycle; from: -1 | 1; reach: number; rise: number; mini: number; art: ImageSourcePropType }) {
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
      <Image source={art} style={{ width: mini, height: mini }} resizeMode="contain" />
    </Animated.View>
  );
}

/** Voices: the hearts each speaker sends, and the burst when both speak. */
const VoiceLight = memo(function VoiceLight({ level, skin, size, span, left, right }: { level: number; skin: Skin; size: number; span: number; left: boolean; right: boolean }) {
  const tier = heartTier(level);
  const [, spark] = skin.light;
  const t = useCycle(Math.max(1100, 1900 - level * 80), true);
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
          {left && <Sent at={ahead(t, i / beads)} from={-1} reach={reach} rise={rise} mini={mini} art={skin.mini} />}
          {right && <Sent at={ahead(t, (i + 0.5) / beads)} from={1} reach={reach} rise={both ? rise * 1.35 : rise} mini={mini} art={skin.mini} />}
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
              <Image source={skin.mini} style={{ width: mini, height: mini }} resizeMode="contain" />
            </Animated.View>
          );
        })}
    </View>
  );
});

/** Where a mark stands: between the faces of `left` and `right`; `span`: the px between the two faces' edges. */
type Between = { size: number; span: number; left: string | null; right: string | null; talkers?: Talkers };

/** The heart of `level` (null: the partners hide it: a Lv1 heart, no number), `size` px. */
export function MicHeart({ level, ...at }: Between & { level: number | null }) {
  const lv = Math.min(10, Math.max(1, Math.floor(level ?? 1) || 1));
  const heart = Math.round(at.size * heartTier(lv).scale);
  return (
    <MicMark {...at} lv={lv} skin={HEARTS[lv - 1]} heart={heart} label={level === null ? null : <Text style={[st.lv, { bottom: -9 - (heart - at.size) / 2 }]}>Lv{level}</Text>}>
      <KalpHeart level={lv} size={heart} />
    </MicMark>
  );
}

/** The emblem of another bond at its level, `size` px, with its kind's light. */
export function MicBond({ kind, level, ...at }: Between & { kind: BondKind; level: number }) {
  const lv = bondStage(level);
  const skin = bondSkin(kind);
  if (!skin) return <BondMark kind={kind} level={level} size={at.size} />;
  const heart = Math.round(at.size * heartTier(lv).scale);
  return (
    <MicMark {...at} lv={lv} skin={skin} heart={heart} label={<Text style={[st.lv, { backgroundColor: '#1D0F24', bottom: -9 - (heart - at.size) / 2 }]}>Lv{level}</Text>}>
      <BondMark kind={kind} level={level} size={heart} label={false} />
    </MicMark>
  );
}

/** The mark itself (`children`, `heart` px) with its stage's effects. */
function MicMark({ lv, skin, heart, size, span, left, right, talkers, label, children }: Between & { lv: number; skin: Skin; heart: number; label: ReactNode; children: ReactNode }) {
  const settings = useSettings();
  const calm = settings.reduceMotion || settings.effectsOff;
  const leftSpeaks = useTalking(talkers, left);
  const rightSpeaks = useTalking(talkers, right);
  const speaking = !calm && (leftSpeaks || rightSpeaks);
  const t = useCycle(6000, !calm);
  // The heart swells with the two voices (more at higher levels), on the native driver like the faces' rings.
  const swell = useMemo(
    () => [
      {
        scale: Animated.add(voiceLevel(left ?? ''), voiceLevel(right ?? '')).interpolate({
          inputRange: [0, 1, 2],
          outputRange: [1, 1.1 + lv * 0.012, 1.16 + lv * 0.018],
          extrapolate: 'clamp',
        }),
      },
    ],
    [left, right, lv],
  );
  return (
    <View style={[st.box, { width: size, height: size }]}>
      {!calm && <Behind t={t} lv={lv} skin={skin} heart={heart} span={span} />}
      <Animated.View style={calm ? null : { transform: swell }}>
        {children}
      </Animated.View>
      {!calm && <Before t={t} lv={lv} skin={skin} heart={heart} />}
      {speaking && span > 0 && (
        <View style={StyleSheet.absoluteFill}>
          <VoiceLight level={lv} skin={skin} size={heart} span={span} left={leftSpeaks} right={rightSpeaks} />
        </View>
      )}
      {label}
    </View>
  );
}

/** Behind the heart: rays, the glow, rings, light running along the line. */
const Behind = memo(function Behind({ t, lv, skin, heart, span }: { t: Cycle; lv: number; skin: Skin; heart: number; span: number }) {
  const tier = heartTier(lv);
  const [glow, spark] = skin.light;
  return (
    <View style={StyleSheet.absoluteFill}>
      {tier.rays > 0 && (
        <Animated.View style={[st.mid, { transform: [{ rotate: spin(t) }] }]}>
          {Array.from({ length: tier.rays }, (_, i) => (
            <View key={i} style={[st.ray, { height: heart * 1.5, marginTop: -heart * 0.75, transform: [{ rotate: `${(i * 180) / tier.rays}deg` }] }]}>
              <LinearGradient colors={['transparent', spark, 'transparent']} style={StyleSheet.absoluteFill} />
            </View>
          ))}
        </Animated.View>
      )}
      <Animated.View style={[st.mid, { opacity: ahead(t, 0, 3).interpolate({ inputRange: [0, 0.5, 1], outputRange: [0.55, 1, 0.55] }) }]}>
        <Image source={GLOW} style={light(heart * (0.42 + tier.glow * 0.8), glow)} />
      </Animated.View>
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
  );
});

/** Before the heart: small hearts rising and sparkles circling. */
const Before = memo(function Before({ t, lv, skin, heart }: { t: Cycle; lv: number; skin: Skin; heart: number }) {
  const tier = heartTier(lv);
  const [, spark] = skin.light;
  return (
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
            <Image source={skin.mini} style={{ width: mini, height: mini }} resizeMode="contain" />
          </Animated.View>
        );
      })}
      {tier.orbit > 0 && (
        <Animated.View style={[st.mid, { transform: [{ scaleY: 0.62 }, { rotate: spin(t, 2) }] }]}>
          {Array.from({ length: tier.orbit }, (_, i) => {
            const a = (i / tier.orbit) * Math.PI * 2;
            const r = heart * 0.62;
            const d = i % 2 ? 3 : 4;
            return (
              <View key={i} style={{ position: 'absolute', left: Math.cos(a) * r, top: Math.sin(a) * r }}>
                <Image source={GLOW} style={light(8, spark)} />
                <View style={[st.spark, { width: d, height: d, left: -d / 2, top: -d / 2 }]} />
              </View>
            );
          })}
        </Animated.View>
      )}
    </View>
  );
});

const st = StyleSheet.create({
  box: { alignItems: 'center', justifyContent: 'center', overflow: 'visible' },
  mid: { position: 'absolute', left: '50%', top: '50%' },
  ring: { borderWidth: 1.5 },
  ray: { position: 'absolute', left: -1.5, width: 3, opacity: 0.8 },
  spark: { position: 'absolute', borderRadius: 3, backgroundColor: '#fff' },
  lv: { position: 'absolute', color: '#fff', fontSize: 8, fontWeight: '900', backgroundColor: '#C2185B', borderRadius: 6, paddingHorizontal: 3, overflow: 'hidden' },
});
