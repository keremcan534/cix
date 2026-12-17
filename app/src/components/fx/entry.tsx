// Code-drawn room entry effects. One timeline per entry (~3.2 s):
//   0.00 s  banner springs in from the left, particle burst from the avatar
//   0.50 s  light sweep runs across the banner
//   0.00–2.6 s  the ride or creature crosses the band behind the banner (when there is one)
//   2.80 s  banner slides out to the right and fades
// Everything animates transform/opacity on the native driver. With "reduce motion" the banner just
// fades in and out, without travel, flashes or particles.
import { LinearGradient } from 'expo-linear-gradient';
import { memo, useEffect, useRef, useState } from 'react';
import { Animated, Easing, StyleSheet, View, useWindowDimensions } from 'react-native';

import { Text } from '@/components/text';
import { Photo } from '@/components/photo';
import { useFxPlaying } from '@/lib/fx-busy';
import type { Plate } from '@/lib/shop-live-core';

// The video entries (Çarşı › Giriş efekti) play their clip full screen (components/fx/video-fx, server/api/fx.mjs
// FX_VIDEOS.entry); this banner and its look are what shows over it, and alone where the clip can't play.
export type EntryFx = 'sparkle' | 'thunder' | 'dragon' | 'comet' | 'vip' | 'bond' | 'roket' | 'ayicik' | 'panda' | 'tac' | 'tekboynuz' | 'anka' | 'gemi' | 'saray' | 'otomobil' | 'aslan' | RankEntryFx;
/**
 * Rütbe giriş efektleri (owners, 16 Dec 2026: the tier's entrance needs no linked item any more): each tier's own
 * banner in its colours (data/status NOBLE_TIERS), its emblem at the end, richer toward Dük (a creature crossing, Dük's
 * flash). A Mağaza effect staff link to the tier (server RANK_ENTRY_EFFECT) or the person's own still comes first.
 */
export type RankEntryFx = 'rutbe1' | 'rutbe2' | 'rutbe3' | 'rutbe4' | 'rutbe5';
/** `ride` is the ride's emoji (also used in the text); `rideArt` its picture, drawn instead when there is one. */
export type EntryShow = {
  name: string;
  avatar: string;
  fx: EntryFx;
  /** The team's own entry effect (Yönetim › Mağaza): its clip (fx entry <id>) and the plate the name is written on. */
  clip?: string;
  plate?: Plate | null;
  ride?: string;
  rideArt?: number;
  colors?: readonly [string, string];
  badge?: string;
  /** Kişiselleştirilmiş giriş efekti: their own line in place of "odaya girdi" (approved by staff). */
  line?: string;
  /** Lv8 bond: the two come in together ("Ada & Deniz", both photos); `badge` then names the bond. */
  partner?: { name: string; avatar: string };
};

/** `mark` is the emoji at the banner's end; empty for none. */
type Look = { colors: readonly [string, string, string]; particle: string[]; mark: string; creature?: string; flash?: boolean };
export const ENTRY_LOOKS: Record<EntryFx, Look> = {
  sparkle: { colors: ['#0B3B4A', '#087A80', '#0FB8BE'], particle: ['#A5F3F5', '#FFFFFF', '#F6BD60'], mark: '✨' },
  thunder: { colors: ['#172554', '#1D4ED8', '#38BDF8'], particle: ['#E0F2FE', '#FDE047', '#FFFFFF'], mark: '⚡', flash: true },
  dragon: { colors: ['#450A0A', '#B91C1C', '#EA580C'], particle: ['#FDE047', '#F97316', '#FECACA'], mark: '🔥', creature: '🐉' },
  comet: { colors: ['#080F1E', '#12304A', '#0A8F95'], particle: ['#CFFAFE', '#FFFFFF', '#13D9DF'], mark: '🌠', creature: '☄️' },
  vip: { colors: ['#3B2A12', '#8A5A1C', '#C98A2E'], particle: ['#FDE68A', '#FFFFFF', '#F6BD60'], mark: '' },
  bond: { colors: ['#3A0A22', '#A3134A', '#FF6F91'], particle: ['#FFC1D3', '#FFFFFF', '#F6BD60'], mark: '' },
  roket: { colors: ['#0B1E3A', '#1D4ED8', '#38BDF8'], particle: ['#FDE68A', '#FFFFFF', '#38BDF8'], mark: '🚀', creature: '🚀' },
  ayicik: { colors: ['#4A2414', '#A0522D', '#FF6F91'], particle: ['#FFC1D3', '#FFFFFF', '#F6BD60'], mark: '💗', creature: '🧸' },
  panda: { colors: ['#111827', '#374151', '#9CA3AF'], particle: ['#FFFFFF', '#BBF7D0', '#F6BD60'], mark: '🎋', creature: '🐼' },
  tac: { colors: ['#3B2A12', '#8A5A1C', '#F6BD60'], particle: ['#FDE68A', '#FFFFFF', '#F6BD60'], mark: '💎', creature: '👑' },
  tekboynuz: { colors: ['#2E1065', '#7C3AED', '#F0ABFC'], particle: ['#F5D0FE', '#FFFFFF', '#A5F3FC'], mark: '🌈', creature: '🦄' },
  anka: { colors: ['#450A0A', '#C2410C', '#F59E0B'], particle: ['#FDE047', '#F97316', '#FFFFFF'], mark: '🔥', creature: '🦅' },
  gemi: { colors: ['#0C2340', '#1E3A5F', '#F6BD60'], particle: ['#FDE68A', '#FFFFFF', '#93C5FD'], mark: '⚓', creature: '⛵' },
  saray: { colors: ['#1E1B4B', '#4C1D95', '#C4B5FD'], particle: ['#E0E7FF', '#FFFFFF', '#A5F3FC'], mark: '💎', creature: '🏰' },
  otomobil: { colors: ['#1C1408', '#8A5A1C', '#F6BD60'], particle: ['#FDE68A', '#FFFFFF', '#F6BD60'], mark: '✨', creature: '🏎️' },
  aslan: { colors: ['#3B2A12', '#B45309', '#F6BD60'], particle: ['#FDE68A', '#FFFFFF', '#FB923C'], mark: '👑', creature: '🦁' },
  rutbe1: { colors: ['#1E293B', '#475569', '#94A3B8'], particle: ['#E2E8F0', '#FFFFFF', '#FF6576'], mark: '🛡️', creature: '🐎' },
  rutbe2: { colors: ['#042F2E', '#0F766E', '#2DD4BF'], particle: ['#CCFBF1', '#FFFFFF', '#E8A08C'], mark: '🗡️' },
  rutbe3: { colors: ['#0B1437', '#1D4ED8', '#60A5FA'], particle: ['#DBEAFE', '#FFFFFF', '#F6BD60'], mark: '⚔️', creature: '🦅' },
  rutbe4: { colors: ['#3A0A22', '#BE123C', '#F472B6'], particle: ['#FFC1D3', '#FFFFFF', '#F6BD60'], mark: '🏹', creature: '🕊️' },
  rutbe5: { colors: ['#1C0F05', '#B45309', '#FCD34D'], particle: ['#FDE68A', '#FFFFFF', '#FFF4DE'], mark: '🦁', creature: '👑', flash: true },
};
const TOTAL_MS = 3200;
const BURST = 12;

/** Drawn again only when its own props change, not with every draw of the room. */
export const EntryEffect = memo(EntryEffectView);
function EntryEffectView({ show, still, onDone, top = 104 }: { show: EntryShow; still?: boolean; onDone?: () => void; top?: number }) {
  const { width } = useWindowDimensions();
  const look = ENTRY_LOOKS[show.fx];
  const colors = show.colors ? ([show.colors[0], show.colors[1], look.colors[2]] as const) : look.colors;
  const traveller = show.ride ?? look.creature;
  const [enter] = useState(() => new Animated.Value(still ? 1 : 0));
  const [exit] = useState(() => new Animated.Value(0));
  const [shine] = useState(() => new Animated.Value(0));
  const [burst] = useState(() => new Animated.Value(0));
  const [travel] = useState(() => new Animated.Value(0));
  const [flash] = useState(() => new Animated.Value(0));
  const done = useRef(onDone);
  useEffect(() => {
    done.current = onDone;
  });
  useFxPlaying();

  useEffect(() => {
    if (still) {
      const a = Animated.sequence([
        Animated.timing(exit, { toValue: 0, duration: 0, useNativeDriver: true }),
        Animated.delay(TOTAL_MS - 400),
        Animated.timing(exit, { toValue: 1, duration: 300, useNativeDriver: true }),
      ]);
      a.start(() => done.current?.());
      return () => a.stop();
    }
    const a = Animated.parallel([
      Animated.spring(enter, { toValue: 1, friction: 7, tension: 70, useNativeDriver: true }),
      Animated.timing(burst, { toValue: 1, duration: 900, easing: Easing.out(Easing.cubic), useNativeDriver: true }),
      Animated.sequence([Animated.delay(450), Animated.timing(shine, { toValue: 1, duration: 850, easing: Easing.inOut(Easing.quad), useNativeDriver: true })]),
      Animated.timing(travel, { toValue: 1, duration: 2600, easing: Easing.inOut(Easing.sin), useNativeDriver: true }),
      look.flash
        ? Animated.sequence([
            Animated.delay(120),
            Animated.timing(flash, { toValue: 1, duration: 60, useNativeDriver: true }),
            Animated.timing(flash, { toValue: 0, duration: 120, useNativeDriver: true }),
            Animated.timing(flash, { toValue: 0.7, duration: 50, useNativeDriver: true }),
            Animated.timing(flash, { toValue: 0, duration: 260, useNativeDriver: true }),
          ])
        : Animated.delay(0),
      Animated.sequence([Animated.delay(TOTAL_MS - 400), Animated.timing(exit, { toValue: 1, duration: 380, easing: Easing.in(Easing.cubic), useNativeDriver: true })]),
    ]);
    a.start(() => done.current?.());
    return () => a.stop();
  }, [still, enter, exit, shine, burst, travel, flash, look.flash]);

  const bannerW = Math.min(width - 24, 420);
  // A status badge (e.g. "VIP 3") leads the line: "VIP 3 · Ada odaya girdi".
  const who = show.partner ? `${show.name} & ${show.partner.name}` : show.badge ? `${show.badge} · ${show.name}` : show.name;
  const sub = show.line ?? `${show.partner ? `${show.badge ? `${show.badge} · ` : ''}birlikte ` : show.ride ? `${show.ride} ile ` : ''}odaya girdi`;
  const opacity = exit.interpolate({ inputRange: [0, 1], outputRange: [1, 0] });

  return (
    <View pointerEvents="none" style={[s.band, { top }]} accessibilityLiveRegion="polite" accessibilityLabel={`${who} ${sub}`}>
      {/* Ride / creature crossing behind the banner */}
      {traveller && !still && (() => {
        const motion = {
          transform: [
            { translateX: travel.interpolate({ inputRange: [0, 1], outputRange: [-90, width + 40] }) },
            { translateY: travel.interpolate({ inputRange: [0, 0.25, 0.5, 0.75, 1], outputRange: [6, -6, 4, -8, 0] }) },
            // Ride pictures face left; flip them to face the way they travel.
            { scaleX: show.rideArt || show.fx === 'dragon' ? -1 : 1 },
          ],
          opacity: travel.interpolate({ inputRange: [0, 0.08, 0.9, 1], outputRange: [0, 1, 1, 0] }),
        };
        return show.rideArt ? (
          <Animated.Image source={show.rideArt} style={[s.travellerArt, motion]} resizeMode="contain" />
        ) : (
          <Animated.Text style={[s.traveller, motion]}>{traveller}</Animated.Text>
        );
      })()}

      <Animated.View
        style={{
          width: bannerW,
          opacity,
          transform: [
            { translateX: still ? 0 : Animated.add(enter.interpolate({ inputRange: [0, 1], outputRange: [-bannerW - 40, 0] }), exit.interpolate({ inputRange: [0, 1], outputRange: [0, bannerW] })) },
            { scale: still ? 1 : enter.interpolate({ inputRange: [0, 0.7, 1], outputRange: [0.92, 1.03, 1] }) },
          ],
        }}
      >
        <LinearGradient colors={colors} start={{ x: 0, y: 0.5 }} end={{ x: 1, y: 0.5 }} style={s.banner}>
          {/* Light sweep */}
          {!still && (
            <Animated.View style={[s.shine, { transform: [{ translateX: shine.interpolate({ inputRange: [0, 1], outputRange: [-120, bannerW + 40] }) }, { rotate: '18deg' }] }]}>
              <LinearGradient colors={['rgba(255,255,255,0)', 'rgba(255,255,255,0.55)', 'rgba(255,255,255,0)']} start={{ x: 0, y: 0.5 }} end={{ x: 1, y: 0.5 }} style={{ flex: 1 }} />
            </Animated.View>
          )}
          <View style={s.avatarRing}>
            <Photo uri={show.avatar} kind="face" style={s.avatar} />
          </View>
          {show.partner && (
            <View style={[s.avatarRing, s.partnerRing]}>
              <Photo uri={show.partner.avatar} kind="face" style={s.avatar} />
            </View>
          )}
          <View style={{ flex: 1, minWidth: 0 }}>
            <Text style={s.name} numberOfLines={1}>
              {who}
            </Text>
            <Text style={s.sub} numberOfLines={1}>
              {sub}
            </Text>
          </View>
          {!!look.mark && <Text style={s.mark}>{look.mark}</Text>}
          {/* Lightning flash, clipped to the banner */}
          {look.flash && !still && <Animated.View style={[StyleSheet.absoluteFill, s.flash, { opacity: flash }]} />}
        </LinearGradient>

        {/* Particle burst from the avatar */}
        {!still &&
          Array.from({ length: BURST }, (_, i) => {
            const a = (i / BURST) * Math.PI * 2;
            const d = 46 + (i % 3) * 14;
            return (
              <Animated.View
                key={i}
                style={[
                  s.particle,
                  {
                    backgroundColor: look.particle[i % look.particle.length],
                    opacity: burst.interpolate({ inputRange: [0, 0.15, 1], outputRange: [0, 1, 0] }),
                    transform: [
                      { translateX: burst.interpolate({ inputRange: [0, 1], outputRange: [0, Math.cos(a) * d] }) },
                      { translateY: burst.interpolate({ inputRange: [0, 1], outputRange: [0, Math.sin(a) * d * 0.7] }) },
                      { scale: burst.interpolate({ inputRange: [0, 1], outputRange: [1.2, 0.3] }) },
                    ],
                  },
                ]}
              />
            );
          })}
      </Animated.View>

    </View>
  );
}

const s = StyleSheet.create({
  band: { position: 'absolute', left: 0, right: 0, height: 96, alignItems: 'center', justifyContent: 'center', zIndex: 20 },
  traveller: { position: 'absolute', left: 0, top: -6, fontSize: 46 },
  travellerArt: { position: 'absolute', left: 0, top: -12, width: 72, height: 72 },
  banner: { flexDirection: 'row', alignItems: 'center', gap: 10, height: 60, borderRadius: 30, paddingLeft: 5, paddingRight: 16, overflow: 'hidden', borderWidth: 1, borderColor: 'rgba(255,255,255,0.28)' },
  shine: { position: 'absolute', top: -30, bottom: -30, width: 70 },
  avatarRing: { width: 50, height: 50, borderRadius: 25, padding: 2, backgroundColor: 'rgba(255,255,255,0.85)' },
  avatar: { flex: 1, borderRadius: 23 },
  partnerRing: { marginLeft: -26 },
  name: { color: '#fff', fontWeight: '900', fontSize: 15 },
  sub: { color: 'rgba(255,255,255,0.85)', fontSize: 12, fontWeight: '600' },
  mark: { fontSize: 24 },
  particle: { position: 'absolute', left: 28, top: 27, width: 6, height: 6, borderRadius: 3 },
  flash: { backgroundColor: '#E0F2FE' },
});
