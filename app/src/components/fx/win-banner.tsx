// Kazanç duyurusu's banners (lib/live/win-news, server/api/win-news.mjs), in the banner line of the room I am in
// (lib/broadcast, components/fx/news-banner), one at a time under the room's bar. The owners chose them from Codex's
// sketches (14 Dec 2026): a win is "Gece madalyonu" (night purple, a double gold frame with four sparkles, a gold
// medallion with the multiple in the middle), a rocket launch "Gece ışığı" (night blue, that level's own rocket from
// the room's rocket and its level), both made small afterwards (one slim pill, see the styles). A win is only shown (no tap: it never covers controls for long); a
// launch can be tapped and goes to its room (the room screen asks before leaving this one). Reduce motion: no sweep,
// pulse or sparkle, a plain fade.
import Ionicons from '@expo/vector-icons/Ionicons';
import { LinearGradient } from 'expo-linear-gradient';
import { router } from 'expo-router';
import { useEffect, useRef, useState } from 'react';
import { Animated, Easing, Image, Pressable, StyleSheet, View } from 'react-native';

import { GiftArt } from '@/components/GiftArt';
import { Icon3D } from '@/components/Icon3D';
import { Photo } from '@/components/photo';
import { Text } from '@/components/text';
import { ROCKET_HUES, rocketArtOf } from '@/components/room/room-rocket';
import { NEWS_TTL_MS, shiftWinNews, type WinNews } from '@/lib/broadcast';
import { getSession } from '@/lib/room-session';
import { winText, type WinItem } from '@/lib/win-news-core';

const WIN_HOLD_MS = 3400;
/** Longer: it can be tapped. */
const ROCKET_HOLD_MS = 4200;
const GOLD = '#F6D27A';
const GOLD_DEEP = '#C8892B';
const fmt = (n: number) => n.toLocaleString('tr-TR');

/** In, held, out; gone from the line when done. Too old when its turn came (I was outside a room): skipped. */
function useShow(news: WinNews, hold: number, still?: boolean) {
  const [enter] = useState(() => new Animated.Value(0));
  const [loop] = useState(() => new Animated.Value(0));
  const id = useRef(news.id);
  useEffect(() => {
    if (Date.now() - news.at > NEWS_TTL_MS) {
      shiftWinNews(id.current);
      return;
    }
    const show = Animated.sequence([
      still ? Animated.timing(enter, { toValue: 1, duration: 180, useNativeDriver: true }) : Animated.spring(enter, { toValue: 1, friction: 7, tension: 60, useNativeDriver: true }),
      Animated.delay(hold),
      Animated.timing(enter, { toValue: 0, duration: 260, easing: Easing.in(Easing.quad), useNativeDriver: true }),
    ]);
    const shine = Animated.loop(Animated.timing(loop, { toValue: 1, duration: 1700, easing: Easing.inOut(Easing.quad), useNativeDriver: true }));
    show.start(({ finished }) => finished && shiftWinNews(id.current));
    if (!still) shine.start();
    return () => {
      show.stop();
      shine.stop();
    };
  }, [enter, loop, hold, still, news.at]);
  const style = {
    opacity: enter,
    transform: still ? [] : [{ translateY: enter.interpolate({ inputRange: [0, 1], outputRange: [-70, 0] }) }, { scale: enter.interpolate({ inputRange: [0, 1], outputRange: [0.9, 1] }) }],
  };
  return { style, loop };
}

/** The four corner sparkles of the frame; they twinkle unless still. */
function Sparkles({ loop, still, color = '#FFF3C4', many = false }: { loop: Animated.Value; still?: boolean; color?: string; many?: boolean }) {
  const spots = many
    ? [s.spTL, s.spTR, s.spBL, s.spBR, s.spTM, s.spBM]
    : [s.spTL, s.spTR, s.spBL, s.spBR];
  return (
    <>
      {spots.map((spot, i) => (
        <Animated.Text
          key={i}
          style={[s.sparkle, spot, { color, opacity: still ? 0.85 : loop.interpolate({ inputRange: [0, 0.5, 1], outputRange: i % 2 ? [1, 0.35, 1] : [0.35, 1, 0.35] }) }]}
        >
          ✦
        </Animated.Text>
      ))}
    </>
  );
}

export function WinBanner({ news, win: w, top, still }: { news: WinNews; win: WinItem; top: number; still?: boolean }) {
  const { style, loop } = useShow(news, WIN_HOLD_MS, still);
  const [width, setWidth] = useState(340);
  const sweepX = loop.interpolate({ inputRange: [0, 1], outputRange: [-80, width + 80] });
  const pulse = still ? 1 : loop.interpolate({ inputRange: [0, 0.5, 1], outputRange: [1, 1.07, 1] });
  return (
    <View pointerEvents="none" style={[s.wrap, { top }]} accessibilityLiveRegion="polite" accessibilityLabel={winText(w)}>
      <Animated.View style={[s.winGlow, style]} onLayout={(e) => setWidth(e.nativeEvent.layout.width)}>
        <LinearGradient colors={[GOLD, GOLD_DEEP, '#FBE3A0']} start={{ x: 0, y: 0 }} end={{ x: 1, y: 1 }} style={s.frame}>
          <LinearGradient colors={['#1A0B3D', '#3B1270', '#24104F']} start={{ x: 0, y: 0 }} end={{ x: 1, y: 1 }} style={s.winCard}>
            <View style={s.innerLine} />
            {!still && <Animated.View style={[s.sweep, { transform: [{ translateX: sweepX }, { rotate: '18deg' }] }]} />}
            <Sparkles loop={loop} still={still} />
            {w.from?.avatar ? <Photo uri={w.from.avatar} kind="face" style={s.avatar} /> : <View style={[s.avatar, s.noFace]}><Ionicons name="person" size={13} color="#E9E4FF" /></View>}
            <View style={s.who}>
              <Text style={s.name} numberOfLines={1}>
                {w.from?.name} kazandı!
              </Text>
              <Text style={s.what} numberOfLines={1}>
                {w.gift?.name ?? w.game?.name}
                {w.wins > 1 ? ` · ${w.wins} kez` : ''}
              </Text>
            </View>
            {!!w.mult && (
              <Animated.View style={[s.medal, { transform: [{ scale: pulse }] }]}>
                <LinearGradient colors={['#FFF0B8', GOLD, GOLD_DEEP]} start={{ x: 0.2, y: 0 }} end={{ x: 0.8, y: 1 }} style={s.medalFace}>
                  <Text style={[s.medalText, w.mult >= 1000 && s.medalSmall]} numberOfLines={1}>
                    ×{fmt(w.mult)}
                  </Text>
                </LinearGradient>
              </Animated.View>
            )}
            <View style={s.right}>
              <View style={s.amountRow}>
                <Icon3D name="coin" size={12} />
                <Text style={s.amount} numberOfLines={1}>
                  +{fmt(w.coins)}
                </Text>
              </View>
            </View>
            {w.gift?.icon ? (
              // The package's own icon from the panel (its package page) wins over the app's built-in picture.
              <Image source={{ uri: w.gift.icon }} style={s.giftIcon} resizeMode="contain" />
            ) : w.gift ? (
              <GiftArt giftId={w.gift.id} emoji={w.gift.emoji} size={24} textStyle={s.art} />
            ) : (
              // The game's own icon (the panel's, as the games list shows it) in a small gold-ringed tile.
              <LinearGradient colors={[GOLD, GOLD_DEEP]} start={{ x: 0, y: 0 }} end={{ x: 1, y: 1 }} style={s.gameRing}>
                {w.game?.icon ? <Image source={{ uri: w.game.icon }} style={s.gameIcon} resizeMode="cover" /> : <View style={[s.gameIcon, s.gameNone]}><Ionicons name="game-controller" size={13} color={GOLD} /></View>}
              </LinearGradient>
            )}
          </LinearGradient>
        </LinearGradient>
      </Animated.View>
    </View>
  );
}

export function RocketBanner({ news, win: w, top, still }: { news: WinNews; win: WinItem; top: number; still?: boolean }) {
  const { style, loop } = useShow(news, ROCKET_HOLD_MS, still);
  const level = w.level ?? 1;
  const hue = ROCKET_HUES[level - 1] ?? ROCKET_HUES[0];
  const here = !!w.room && getSession().session?.roomId === w.room.id;
  const lift = still ? 0 : loop.interpolate({ inputRange: [0, 0.5, 1], outputRange: [0, -3, 0] });
  const tap = () => {
    shiftWinNews(news.id);
    if (w.room && !here) router.push({ pathname: '/oda/[id]', params: { id: w.room.id } });
  };
  return (
    <View pointerEvents="box-none" style={[s.wrap, { top }]}>
      <Animated.View style={[s.rocketGlow, { shadowColor: hue }, style]}>
        <Pressable onPress={tap} accessibilityRole="button" accessibilityLabel={`${winText(w)}${here ? '' : '. Odaya gitmek için dokun'}`} accessibilityLiveRegion="polite">
          <LinearGradient colors={['#120A33', '#231453', '#3A1450']} start={{ x: 0, y: 0 }} end={{ x: 1, y: 1 }} style={[s.rocketCard, { borderColor: `${hue}99` }]}>
            <Sparkles loop={loop} still={still} color={level >= 4 ? GOLD : '#FFD6EC'} many={level >= 5} />
            <Animated.Image source={rocketArtOf(level)} style={[s.rocket, level >= 5 && s.rocketBig, { transform: [{ translateY: lift }] }]} resizeMode="contain" />
            <View style={s.who}>
              <Text style={s.rocketRoom} numberOfLines={1}>
                <Text style={s.rocketTitle}>{w.room?.title}</Text> odasında
              </Text>
              <Text style={s.rocketLine} numberOfLines={1}>
                {level}. seviye roket patladı 🚀
              </Text>
            </View>
            <View style={s.lv}>
              <Text style={s.lvText}>Lv.{level}</Text>
            </View>
            {!here && <Ionicons name="chevron-forward" size={13} color="rgba(240,230,255,0.85)" />}
            <View style={[s.underline, { backgroundColor: hue }]} />
          </LinearGradient>
        </Pressable>
      </Animated.View>
    </View>
  );
}

// Small and light (owners, 14 Dec 2026, on the sketches: "çok büyük ve kalın … daha şirin olsun, bütün odayı
// kapatmış"): one slim pill of about 40 pt, at most 300 wide, so the seats under it stay in sight.
const s = StyleSheet.create({
  wrap: { position: 'absolute', left: 0, right: 0, alignItems: 'center', zIndex: 91, paddingHorizontal: 24 },
  winGlow: { maxWidth: 300, borderRadius: 999, shadowColor: GOLD, shadowOpacity: 0.55, shadowRadius: 7, shadowOffset: { width: 0, height: 0 }, elevation: 6 },
  frame: { borderRadius: 999, padding: 1.2 },
  winCard: { flexDirection: 'row', alignItems: 'center', gap: 6, height: 38, paddingLeft: 4, paddingRight: 8, borderRadius: 999, overflow: 'hidden' },
  innerLine: { position: 'absolute', top: 2, left: 2, right: 2, bottom: 2, borderRadius: 999, borderWidth: 0.6, borderColor: 'rgba(246,210,122,0.4)' },
  sweep: { position: 'absolute', top: -20, bottom: -20, width: 22, backgroundColor: 'rgba(255,240,200,0.14)' },
  sparkle: { position: 'absolute', fontSize: 6.5, lineHeight: 8 },
  spTL: { top: 2, left: '30%' },
  spTR: { top: 2, right: '24%' },
  spBL: { bottom: 1, left: '44%' },
  spBR: { bottom: 1, right: '12%' },
  spTM: { top: 1, left: '62%' },
  spBM: { bottom: 1, left: '20%' },
  avatar: { width: 28, height: 28, borderRadius: 14, borderWidth: 1, borderColor: GOLD },
  noFace: { alignItems: 'center', justifyContent: 'center', backgroundColor: 'rgba(255,255,255,0.12)' },
  who: { flexShrink: 1, minWidth: 0 },
  name: { color: '#FFFFFF', fontSize: 11.5, lineHeight: 14, fontWeight: '800' },
  what: { color: 'rgba(240,230,255,0.8)', fontSize: 10, lineHeight: 12, fontWeight: '600' },
  medal: { width: 30, height: 30, borderRadius: 15, padding: 1, backgroundColor: '#7A4A12', shadowColor: GOLD, shadowOpacity: 0.8, shadowRadius: 4, shadowOffset: { width: 0, height: 0 }, elevation: 3 },
  medalFace: { flex: 1, borderRadius: 14, alignItems: 'center', justifyContent: 'center', borderWidth: 0.6, borderColor: '#FFF6D6' },
  medalText: { color: '#3A1A06', fontSize: 9.5, fontWeight: '900', letterSpacing: -0.4, fontVariant: ['tabular-nums'] },
  medalSmall: { fontSize: 8 },
  right: { alignItems: 'flex-end' },
  amountRow: { flexDirection: 'row', alignItems: 'center', gap: 2 },
  amount: { color: '#FDE68A', fontSize: 12, fontWeight: '800', fontVariant: ['tabular-nums'] },
  art: { fontSize: 17, lineHeight: 22 },
  giftIcon: { width: 26, height: 26 },
  gameRing: { width: 28, height: 28, borderRadius: 8, padding: 1.2 },
  gameIcon: { flex: 1, borderRadius: 7 },
  gameNone: { alignItems: 'center', justifyContent: 'center', backgroundColor: '#2A1458' },
  rocketGlow: { maxWidth: 300, borderRadius: 999, shadowOpacity: 0.5, shadowRadius: 7, shadowOffset: { width: 0, height: 0 }, elevation: 6 },
  rocketCard: { flexDirection: 'row', alignItems: 'center', gap: 6, height: 38, paddingLeft: 4, paddingRight: 8, borderRadius: 999, borderWidth: 1, overflow: 'hidden' },
  rocket: { width: 28, height: 32 },
  rocketBig: { width: 31, height: 34 },
  rocketRoom: { color: 'rgba(235,225,255,0.8)', fontSize: 10, lineHeight: 12, fontWeight: '600' },
  rocketTitle: { color: '#FFFFFF', fontSize: 10.5, fontWeight: '800' },
  rocketLine: { color: '#FFFFFF', fontSize: 11.5, lineHeight: 14, fontWeight: '800' },
  lv: { paddingHorizontal: 6, height: 16, borderRadius: 6, justifyContent: 'center', backgroundColor: 'rgba(90,50,30,0.85)', borderWidth: 0.8, borderColor: 'rgba(246,210,122,0.7)' },
  lvText: { color: GOLD, fontSize: 9.5, fontWeight: '900' },
  underline: { position: 'absolute', left: '25%', right: '25%', bottom: 0, height: 1.5, borderRadius: 1, opacity: 0.75 },
});
