import Ionicons from '@expo/vector-icons/Ionicons';
import { Image } from 'expo-image';
import { useFonts } from 'expo-font';
import { LinearGradient } from 'expo-linear-gradient';
import { router } from '@/lib/router';
import { useCallback, useEffect, useMemo, useState } from 'react';
import { Animated, Easing, Pressable, RefreshControl, ScrollView, StyleSheet, View, useWindowDimensions, type ImageSourcePropType } from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';

import { useIsFocused } from 'expo-router';

import { Text } from '@/components/text';
import { stageOf, type ApiGame, type ApiWin } from '@/lib/api-games-core';
import { goBack } from '@/lib/nav';
import { useApiGames, useGameWins, useGamesOn } from '@/lib/live/api-games';
import { useApp, useSettings } from '@/store';
import { fonts } from '@/theme';

/**
 * Profil › Oyun merkezi as a night hall (owners, 15 Dec 2026: the look they approved after two drafts): a dark velvet
 * room behind (Codex's art, assets/salon), an arched marquee sign with chasing bulbs, the winners line, the coins on
 * green felt, the categories as round chips, tonight's games under a spotlight and the shelves in gold-cornered velvet
 * frames. Only the look changed: who sees the games is still the server's list and switch alone (lib/live/api-games;
 * owners, 15 Dec 2026: "görüntülenme kurallarına dokunma"), and with none for me this address leaves at once. Each
 * game opens full screen (app/oyun). The store-words rules hold here too (tests/store-words).
 */

const VELVET = '#2A0710';
const GOLD = '#E6B54A';
const GOLD_HI = '#FFE6A1';
const GOLD_LO = '#9C6B1E';
const IVORY = '#F6EAD2';
const IVORY_DIM = 'rgba(246,234,210,0.66)';
const INK = '#3A1A00';

const ART = {
  salon: require('../../assets/salon/salon.jpg'),
  spot: require('../../assets/salon/spot.png'),
  felt: require('../../assets/salon/cuha.jpg'),
  pile: require('../../assets/salon/jeton-yigini.png'),
  chips: {
    all: require('../../assets/salon/fis-tumu.png'),
    reel: require('../../assets/salon/fis-makara.png'),
    table: require('../../assets/salon/fis-masa.png'),
    action: require('../../assets/salon/fis-aksiyon.png'),
  },
};

/** Shelves in the order shown, by the server's categories (server/api/game-provider-rules.mjs CATEGORIES), each with its chip. */
const SHELVES: { id: string; title: string; tab: string; chip: ImageSourcePropType }[] = [
  { id: 'slot', title: 'Makaralı oyunlar', tab: 'Makara', chip: ART.chips.reel },
  { id: 'masa', title: 'Masa oyunları', tab: 'Masa', chip: ART.chips.table },
  { id: 'kart', title: 'Kart oyunları', tab: 'Kart', chip: ART.chips.table },
  { id: 'crash', title: 'Crash', tab: 'Crash', chip: ART.chips.action },
  { id: 'arcade', title: 'Aksiyon', tab: 'Aksiyon', chip: ART.chips.action },
  { id: 'bulmaca', title: 'Bulmaca', tab: 'Bulmaca', chip: ART.chips.all },
  { id: 'spor', title: 'Spor', tab: 'Spor', chip: ART.chips.action },
  { id: 'diger', title: 'Diğer oyunlar', tab: 'Diğer', chip: ART.chips.all },
];
const shelfOf = (g: ApiGame) => SHELVES.find((s) => s.id === g.category) ?? SHELVES[SHELVES.length - 1];
const fmt = (n: number) => n.toLocaleString('tr-TR');
const GOLD_FILL = ['#FFF0B8', GOLD, '#C98F2B'] as const;

export default function GameCenterScreen() {
  const { width } = useWindowDimensions();
  const { coins } = useApp();
  const { reduceMotion, effectsOff } = useSettings();
  // Behind a game or another screen the lights and the ticker stop: they ran on unseen.
  const focused = useIsFocused();
  const calm = reduceMotion || effectsOff || !focused;
  const [fontReady] = useFonts({ Limelight: require('../../assets/fonts/Limelight-Regular.ttf') });
  const deco = fontReady ? 'Limelight' : fonts.display;
  const games = useApiGames();
  const wins = useGameWins();
  // Shown only to someone the server lists games for (Cömertlik or Yankı level, admins, Coins Bank, approved agency
  // owners); an old link lands nowhere: it reads the list once and, with none for me (or the games off), leaves.
  const gamesOn = useGamesOn();
  const on = gamesOn && games.games.length > 0;
  const [checked, setChecked] = useState(false);
  const refresh = games.refresh;
  useEffect(() => {
    let alive = true;
    void (gamesOn ? refresh(true) : Promise.resolve()).then(() => alive && setChecked(true));
    return () => {
      alive = false;
    };
  }, [gamesOn, refresh]);
  useEffect(() => {
    if (!checked || on) return;
    if (router.canGoBack()) router.back();
    else router.replace('/');
  }, [checked, on]);
  const [tab, setTab] = useState<string>('all');
  const [pulling, setPulling] = useState(false);
  const pull = useCallback(async () => {
    setPulling(true);
    await games.refresh(true);
    setPulling(false);
  }, [games]);

  const shelves = SHELVES.map((shelf) => ({ shelf, games: games.games.filter((g) => shelfOf(g).id === shelf.id) })).filter((x) => x.games.length > 0);
  // A chip for each shelf with games, after Tümü; a chip whose games went away falls back to Tümü.
  const current = tab === 'all' || shelves.some((x) => x.shelf.id === tab) ? tab : 'all';
  const shown = current === 'all' ? shelves : shelves.filter((x) => x.shelf.id === current);
  // The stage: the night's game (the server's pick, new every midnight) and the first of each shown shelf, at most 3.
  const stage = stageOf(shown.map((x) => x.games), games.night);
  const open = (g: ApiGame) => router.push({ pathname: '/oyun', params: { id: g.id } });

  return (
    <View style={s.root}>
      {/* The hall: Codex's night room behind, darkening into velvet where the shelves are. */}
      <Image source={ART.salon} style={[s.salon, { height: width * (1560 / 720) }]} contentFit="cover" />
      <LinearGradient colors={['rgba(42,7,16,0.05)', 'rgba(42,7,16,0.4)', 'rgba(42,7,16,0.93)', VELVET]} locations={[0, 0.28, 0.55, 0.72]} style={StyleSheet.absoluteFill} />
      <Image source={ART.spot} style={[s.spot, { height: width * (450 / 540) }]} contentFit="fill" />
      {!calm && <GoldDust width={width} />}
      <SafeAreaView style={{ flex: 1 }} edges={['top']}>
        <ScrollView
          contentContainerStyle={{ paddingBottom: 60 }}
          refreshControl={on ? <RefreshControl refreshing={pulling} onRefresh={() => void pull()} tintColor={GOLD} colors={[GOLD]} /> : undefined}
        >
          <View style={s.top}>
            <Pressable onPress={() => goBack()} hitSlop={8} style={s.back} accessibilityRole="button" accessibilityLabel="Geri">
              <Ionicons name="chevron-back" size={22} color={GOLD_HI} />
            </Pressable>
            <Marquee font={deco} calm={calm} />
          </View>
          {!on ? null : (
            <>
              {wins.length > 0 && <Winners wins={wins} calm={calm} />}
              <Cashier coins={coins} />
              {shelves.length > 1 && (
                <View style={s.chips} accessibilityRole="tablist">
                  {[{ id: 'all', label: 'Tümü', chip: ART.chips.all }, ...shelves.map((x) => ({ id: x.shelf.id, label: x.shelf.tab, chip: x.shelf.chip }))].map((k) => {
                    const sel = current === k.id;
                    return (
                      <Pressable key={k.id} onPress={() => setTab(k.id)} style={s.chipCol} accessibilityRole="tab" accessibilityState={{ selected: sel }} accessibilityLabel={k.label}>
                        <Image source={k.chip} style={[s.chip, sel && s.chipOn]} contentFit="contain" />
                        <Text style={[s.chipLabel, sel && { color: GOLD_HI }]} numberOfLines={1}>
                          {k.label}
                        </Text>
                      </Pressable>
                    );
                  })}
                </View>
              )}
              <View style={s.hall}>
                {stage.length > 0 && <Stage games={stage} night={games.night} font={deco} width={width - 28} onOpen={open} />}
                {shown.map(({ shelf, games: list }) => (
                  <View key={shelf.id}>
                    <View style={s.shelfHead}>
                      <LinearGradient colors={['transparent', 'rgba(230,181,74,0.8)']} start={{ x: 0, y: 0 }} end={{ x: 1, y: 0 }} style={s.rule} />
                      <Text style={[s.shelfTitle, { fontFamily: deco }]}>{shelf.title}</Text>
                      <LinearGradient colors={['rgba(230,181,74,0.8)', 'transparent']} start={{ x: 0, y: 0 }} end={{ x: 1, y: 0 }} style={s.rule} />
                    </View>
                    <View style={s.grid}>
                      {list.map((g, i) => {
                        const wide = i === list.length - 1 && list.length % 2 === 1;
                        return <GameCard key={g.id} game={g} sub={shelf.tab} wide={wide} onOpen={open} />;
                      })}
                    </View>
                  </View>
                ))}
              </View>
            </>
          )}
        </ScrollView>
      </SafeAreaView>
    </View>
  );
}

/** A gold button face (the press is its parent's). */
function GoldButton({ label, height = 34, size = 13.5, icon }: { label: string; height?: number; size?: number; icon?: React.ReactNode }) {
  return (
    <LinearGradient colors={GOLD_FILL} locations={[0, 0.45, 1]} style={[s.gold, { height, paddingHorizontal: height * 0.62 }]}>
      {icon}
      <Text style={[s.goldText, { fontSize: size }]} numberOfLines={1}>
        {label}
      </Text>
    </LinearGradient>
  );
}

const SIGN_W = 262;
const SIGN_H = 124;
const ARCH = 70;
/** Where the sign's bulbs sit: along its arched top (quarter circles at the corners), down its sides and along its foot. */
function bulbSpots(): { x: number; y: number }[] {
  const out: { x: number; y: number }[] = [];
  const pad = 8;
  const r = ARCH - pad;
  for (let k = 0; k <= 6; k++) {
    const a = Math.PI + (k / 6) * (Math.PI / 2);
    out.push({ x: ARCH + r * Math.cos(a), y: ARCH + r * Math.sin(a) });
  }
  for (let x = ARCH + 14; x < SIGN_W - ARCH - 6; x += 14) out.push({ x, y: pad });
  for (let k = 0; k <= 6; k++) {
    const a = 1.5 * Math.PI + (k / 6) * (Math.PI / 2);
    out.push({ x: SIGN_W - ARCH + r * Math.cos(a), y: ARCH + r * Math.sin(a) });
  }
  for (let y = ARCH + 13; y < SIGN_H - 12; y += 13) out.push({ x: SIGN_W - pad, y });
  for (let x = SIGN_W - 22; x > 18; x -= 14) out.push({ x, y: SIGN_H - pad });
  for (let y = SIGN_H - 21; y > ARCH; y -= 13) out.push({ x: pad, y });
  return out;
}
const BULBS = bulbSpots();

/** The marquee: the hall's name in gold on an arched sign whose bulbs chase each other (still when motion is reduced). */
function Marquee({ font, calm }: { font: string; calm: boolean }) {
  const [blink] = useState(() => new Animated.Value(0));
  useEffect(() => {
    if (calm) return;
    const loop = Animated.loop(
      Animated.sequence([
        Animated.timing(blink, { toValue: 1, duration: 0, delay: 550, useNativeDriver: true }),
        Animated.timing(blink, { toValue: 0, duration: 0, delay: 550, useNativeDriver: true }),
      ]),
    );
    loop.start();
    return () => loop.stop();
  }, [blink, calm]);
  const odd = blink.interpolate({ inputRange: [0, 1], outputRange: [1, 0.25] });
  const even = blink.interpolate({ inputRange: [0, 1], outputRange: [0.25, 1] });
  return (
    <View style={s.signWrap} accessibilityRole="header" accessibilityLabel="Oyun Merkezi">
      <LinearGradient colors={['#5C1224', '#23050C']} style={s.sign}>
        <View style={s.signInner} />
        {BULBS.map((b, i) => (
          <Animated.View key={i} style={[s.bulb, { left: b.x - 3.5, top: b.y - 3.5, opacity: calm ? 1 : i % 2 ? even : odd }]} />
        ))}
        <Text style={[s.signTitle, { fontFamily: font }]}>Oyun</Text>
        <Text style={[s.signTitle, { fontFamily: font }]}>Merkezi</Text>
        <Text style={s.suits}>♠ ♥ ♦ ♣</Text>
      </LinearGradient>
      <LinearGradient colors={[GOLD, GOLD_LO]} style={s.signFoot} />
    </View>
  );
}

/** The winners line: the day's announced game wins running by on felt (a still list when motion is reduced). */
function Winners({ wins, calm }: { wins: ApiWin[]; calm: boolean }) {
  const [x] = useState(() => new Animated.Value(0));
  const [w, setW] = useState(0);
  const [room, setRoom] = useState(0);
  useEffect(() => {
    if (calm || !w) return;
    x.setValue(0);
    const loop = Animated.loop(Animated.timing(x, { toValue: -w, duration: w * 28, easing: Easing.linear, useNativeDriver: true }));
    loop.start();
    return () => loop.stop();
  }, [calm, w, x]);
  const line = (key: string) => (
    <View key={key} style={[s.tickRun, { minWidth: room }]} onLayout={key === 'a' ? (e) => setW(e.nativeEvent.layout.width) : undefined}>
      {wins.map((v, i) => (
        <Text key={i} style={s.tickText}>
          <Text style={s.tickGold}>{v.name ?? 'Bir kullanıcı'}</Text> {v.game} oyununda <Text style={s.tickGold}>{fmt(v.coins)}</Text> jeton kazandı
          {'      '}
        </Text>
      ))}
    </View>
  );
  const first = wins[0];
  return (
    <View style={s.ticker} accessibilityLabel={`Son kazanan: ${first.name ?? 'Bir kullanıcı'}, ${first.game}, ${fmt(first.coins)} jeton`}>
      <LinearGradient colors={GOLD_FILL} style={s.cup}>
        <Ionicons name="trophy" size={16} color={INK} />
      </LinearGradient>
      {/* In a ScrollView the run takes its full width: in a plain View it is held to the band's, and the second copy
          began on top of the first one's names. */}
      <ScrollView horizontal scrollEnabled={false} showsHorizontalScrollIndicator={false} style={s.tickWindow} onLayout={(e) => setRoom(e.nativeEvent.layout.width)}>
        <Animated.View style={{ flexDirection: 'row', transform: [{ translateX: x }] }}>
          {line('a')}
          {!calm && line('b')}
        </Animated.View>
      </ScrollView>
    </View>
  );
}

/** The cashier: my coins on the felt beside a pile of chips, and the way to the shop. */
function Cashier({ coins }: { coins: number }) {
  return (
    <View style={s.cashier}>
      <Image source={ART.felt} style={StyleSheet.absoluteFill} contentFit="cover" />
      <Image source={ART.pile} style={s.pile} contentFit="contain" />
      <View style={{ flex: 1 }}>
        <Text style={s.cashLabel}>Jetonun</Text>
        <Text style={s.cashAmount} numberOfLines={1} adjustsFontSizeToFit minimumFontScale={0.7}>
          {fmt(coins)}
        </Text>
      </View>
      <Pressable onPress={() => router.push('/cuzdan')} accessibilityRole="button" accessibilityLabel="Jeton yükle">
        <GoldButton label="Jeton yükle" height={38} size={13.5} />
      </Pressable>
    </View>
  );
}

/** The stage's games under the spotlight, one page each; the night's game wears the ribbon. */
function Stage({ games, night, font, width, onOpen }: { games: ApiGame[]; night: string | null; font: string; width: number; onOpen: (g: ApiGame) => void }) {
  const [page, setPage] = useState(0);
  return (
    <View style={[s.stage, { width }]}>
      <ScrollView
        horizontal
        pagingEnabled
        showsHorizontalScrollIndicator={false}
        onMomentumScrollEnd={(e) => setPage(Math.round(e.nativeEvent.contentOffset.x / width))}
        scrollEnabled={games.length > 1}
      >
        {games.map((g) => (
          <Pressable key={g.id} onPress={() => onOpen(g)} style={[s.stagePage, { width }]} accessibilityRole="button" accessibilityLabel={g.locked ? `${g.name}, kilitli` : `${g.name} oyna`}>
            <LinearGradient colors={['#3A0A15', '#1C0409']} style={s.stageFloor} />
            <View style={s.stageArt}>{g.icon ? <Image source={{ uri: g.icon }} style={s.stageIcon} contentFit="cover" /> : <Ionicons name="game-controller" size={70} color={GOLD_HI} />}</View>
            <View style={s.stageInfo}>
              <Text style={[s.stageName, { fontFamily: font }]} numberOfLines={2} adjustsFontSizeToFit minimumFontScale={0.7}>
                {g.name}
              </Text>
              <Text style={s.dim} numberOfLines={1}>
                {shelfOf(g).title}
              </Text>
              <View style={{ alignSelf: 'flex-start', marginTop: 12 }}>
                <GoldButton label={g.locked ? `Lv.${g.needLevel}` : 'Oyna'} height={42} size={15} icon={g.locked ? <Ionicons name="lock-closed" size={13} color={INK} /> : undefined} />
              </View>
            </View>
            {g.id === night && (
              <View style={s.ribbon} pointerEvents="none">
                <Text style={s.ribbonText}>Gecenin oyunu</Text>
              </View>
            )}
          </Pressable>
        ))}
      </ScrollView>
      {games.length > 1 && (
        <View style={s.dots} pointerEvents="none">
          {games.map((g, i) => (
            <View key={g.id} style={[s.dot, i === page && s.dotOn]} />
          ))}
        </View>
      )}
    </View>
  );
}

/** A game in its velvet frame with gold corners; the last one of an odd shelf lies across the row. */
function GameCard({ game: g, sub, wide, onOpen }: { game: ApiGame; sub: string; wide: boolean; onOpen: (g: ApiGame) => void }) {
  const art = g.icon ? <Image source={{ uri: g.icon }} style={wide ? s.cardIconWide : s.cardIcon} contentFit="cover" /> : <Ionicons name="game-controller" size={48} color={GOLD_HI} />;
  return (
    <Pressable onPress={() => onOpen(g)} style={wide ? s.full : s.half} accessibilityRole="button" accessibilityLabel={g.locked ? `${g.name}, kilitli` : `${g.name} oyna`}>
      {({ pressed }) => (
        <LinearGradient colors={['#520F20', VELVET]} style={[s.card, wide && s.cardWide, pressed && s.cardPressed]}>
          <View style={s.cardInner} pointerEvents="none" />
          {(['tl', 'tr', 'bl', 'br'] as const).map((c) => (
            <View key={c} style={[s.corner, s[c]]} pointerEvents="none" />
          ))}
          {art}
          <View style={wide ? { flex: 1, alignItems: 'flex-start' } : { alignItems: 'center' }}>
            <Text style={[s.cardName, wide && { fontSize: 18 }]} numberOfLines={1} adjustsFontSizeToFit minimumFontScale={0.75}>
              {g.name}
            </Text>
            <Text style={[s.dim, { marginBottom: 10 }]} numberOfLines={1}>
              {sub}
              {g.orientation === 'landscape' ? ' · yatay ekran' : ''}
            </Text>
            <GoldButton label={g.locked ? `Lv.${g.needLevel}` : 'Oyna'} height={32} size={13} icon={g.locked ? <Ionicons name="lock-closed" size={12} color={INK} /> : undefined} />
          </View>
        </LinearGradient>
      )}
    </Pressable>
  );
}

/** Gold dust rising slowly through the spotlight (not drawn when motion is reduced). */
function GoldDust({ width }: { width: number }) {
  const motes = useMemo(() => Array.from({ length: 14 }, (_, i) => ({ x: width * 0.15 + ((i * 53) % (width * 0.7)), y: 140 + ((i * 97) % 300), d: 5200 + ((i * 731) % 3000), delay: (i * 613) % 5000 })), [width]);
  return (
    <View style={StyleSheet.absoluteFill} pointerEvents="none">
      {motes.map((m, i) => (
        <Mote key={i} {...m} />
      ))}
    </View>
  );
}
function Mote({ x, y, d, delay }: { x: number; y: number; d: number; delay: number }) {
  const [t] = useState(() => new Animated.Value(0));
  useEffect(() => {
    const loop = Animated.loop(Animated.sequence([Animated.delay(delay), Animated.timing(t, { toValue: 1, duration: d, easing: Easing.linear, useNativeDriver: true })]));
    loop.start();
    return () => loop.stop();
  }, [d, delay, t]);
  return (
    <Animated.View
      style={[
        s.mote,
        { left: x, top: y, opacity: t.interpolate({ inputRange: [0, 0.15, 1], outputRange: [0, 0.8, 0] }), transform: [{ translateY: t.interpolate({ inputRange: [0, 1], outputRange: [0, -160] }) }] },
      ]}
    />
  );
}

const s = StyleSheet.create({
  root: { flex: 1, backgroundColor: VELVET },
  salon: { position: 'absolute', top: 0, left: 0, right: 0 },
  spot: { position: 'absolute', top: 0, left: 0, right: 0, opacity: 0.85 },
  mote: { position: 'absolute', width: 3, height: 3, borderRadius: 2, backgroundColor: GOLD_HI, boxShadow: '0 0 6px #FFD27A' },
  top: { alignItems: 'center', paddingTop: 6 },
  back: { position: 'absolute', left: 14, top: 12, width: 36, height: 36, borderRadius: 18, alignItems: 'center', justifyContent: 'center', backgroundColor: 'rgba(0,0,0,0.4)', borderWidth: 1, borderColor: 'rgba(230,181,74,0.5)', zIndex: 2 },
  signWrap: { alignItems: 'center', paddingBottom: 12 },
  sign: {
    width: SIGN_W,
    height: SIGN_H,
    borderTopLeftRadius: ARCH,
    borderTopRightRadius: ARCH,
    borderBottomLeftRadius: 18,
    borderBottomRightRadius: 18,
    borderWidth: 3,
    borderColor: GOLD,
    alignItems: 'center',
    justifyContent: 'center',
    paddingTop: 8,
    boxShadow: '0 16px 40px rgba(0,0,0,0.6), 0 0 60px rgba(230,181,74,0.35)',
  },
  signInner: { position: 'absolute', top: 0, left: 0, right: 0, bottom: 0, margin: 4, borderTopLeftRadius: ARCH - 6, borderTopRightRadius: ARCH - 6, borderBottomLeftRadius: 14, borderBottomRightRadius: 14, borderWidth: 1.5, borderColor: GOLD_LO },
  bulb: { position: 'absolute', width: 7, height: 7, borderRadius: 4, backgroundColor: '#FFF3C9', boxShadow: '0 0 8px 2px rgba(255,210,110,0.9)' },
  signTitle: { color: GOLD_HI, fontSize: 38, lineHeight: 40, textShadowColor: 'rgba(255,200,90,0.55)', textShadowOffset: { width: 0, height: 0 }, textShadowRadius: 12 },
  suits: { color: GOLD, fontSize: 11, letterSpacing: 2, marginTop: 4 },
  signFoot: { width: 120, height: 12, borderBottomLeftRadius: 10, borderBottomRightRadius: 10, boxShadow: '0 6px 14px rgba(0,0,0,0.5)' },
  ticker: { marginHorizontal: 14, marginTop: 14, height: 34, borderRadius: 17, overflow: 'hidden', flexDirection: 'row', alignItems: 'center', backgroundColor: 'rgba(12,60,48,0.95)', borderWidth: 1, borderColor: 'rgba(230,181,74,0.55)' },
  cup: { width: 34, height: 34, borderRadius: 17, alignItems: 'center', justifyContent: 'center', zIndex: 1 },
  tickWindow: { flex: 1, overflow: 'hidden' },
  tickRun: { flexDirection: 'row', paddingLeft: 12 },
  tickText: { color: IVORY, fontSize: 12.5, fontFamily: 'JakartaSemiBold' },
  tickGold: { color: GOLD_HI, fontFamily: 'JakartaExtraBold' },
  cashier: { marginHorizontal: 14, marginTop: 12, height: 96, borderRadius: 20, overflow: 'hidden', flexDirection: 'row', alignItems: 'center', paddingLeft: 100, paddingRight: 12, borderWidth: 1.5, borderColor: 'rgba(230,181,74,0.8)', backgroundColor: '#0F4A3B' },
  pile: { position: 'absolute', left: 4, top: 6, width: 90, height: 84 },
  cashLabel: { color: 'rgba(246,234,210,0.78)', fontSize: 12, fontFamily: 'JakartaSemiBold' },
  cashAmount: { color: GOLD_HI, fontSize: 25, lineHeight: 31, fontFamily: 'JakartaExtraBold', fontVariant: ['tabular-nums'], textShadowColor: 'rgba(0,0,0,0.45)', textShadowOffset: { width: 0, height: 2 }, textShadowRadius: 0 },
  gold: { borderRadius: 999, flexDirection: 'row', alignItems: 'center', justifyContent: 'center', gap: 6, boxShadow: '0 3px 0 #7A4D10, 0 6px 14px rgba(0,0,0,0.4)' },
  goldText: { color: INK, fontFamily: 'JakartaExtraBold' },
  chips: { flexDirection: 'row', justifyContent: 'space-around', paddingHorizontal: 10, paddingTop: 18, paddingBottom: 4 },
  chipCol: { alignItems: 'center', gap: 6, minWidth: 68 },
  chip: { width: 62, height: 62, boxShadow: '0 6px 8px rgba(0,0,0,0.5)', borderRadius: 31 },
  chipOn: { transform: [{ translateY: -4 }, { scale: 1.06 }], boxShadow: '0 8px 10px rgba(0,0,0,0.5), 0 0 16px rgba(255,214,120,0.8)' },
  chipLabel: { color: IVORY_DIM, fontSize: 12.5, fontFamily: 'JakartaBold' },
  hall: { paddingHorizontal: 14, paddingTop: 12, gap: 18 },
  stage: { height: 210, borderRadius: 24, overflow: 'hidden', borderWidth: 1.5, borderColor: GOLD, backgroundColor: '#4A0D1C', boxShadow: '0 16px 36px rgba(0,0,0,0.55)' },
  stagePage: { height: 210, flexDirection: 'row', alignItems: 'center', paddingLeft: 20 },
  stageFloor: { position: 'absolute', left: 0, right: 0, bottom: 0, height: 56 },
  stageArt: { width: 142, height: 142, borderRadius: 26, transform: [{ rotate: '-6deg' }], borderWidth: 3, borderColor: GOLD, overflow: 'hidden', alignItems: 'center', justifyContent: 'center', backgroundColor: VELVET, boxShadow: '0 18px 30px rgba(0,0,0,0.6), 0 0 40px rgba(255,200,90,0.45)' },
  stageIcon: { width: '100%', height: '100%' },
  stageInfo: { flex: 1, paddingLeft: 20, paddingRight: 16 },
  stageName: { color: GOLD_HI, fontSize: 25, lineHeight: 28 },
  ribbon: { position: 'absolute', top: 22, right: -42, width: 170, paddingVertical: 5, alignItems: 'center', backgroundColor: '#FF5FA2', transform: [{ rotate: '35deg' }], boxShadow: '0 3px 10px rgba(0,0,0,0.4)' },
  ribbonText: { color: '#fff', fontSize: 11, fontFamily: 'JakartaExtraBold' },
  dots: { position: 'absolute', bottom: 12, left: 0, right: 0, flexDirection: 'row', justifyContent: 'center', gap: 6 },
  dot: { width: 6, height: 6, borderRadius: 3, backgroundColor: 'rgba(246,234,210,0.35)' },
  dotOn: { width: 18, backgroundColor: GOLD },
  shelfHead: { flexDirection: 'row', alignItems: 'center', gap: 10, marginBottom: 12 },
  rule: { flex: 1, height: 1 },
  shelfTitle: { color: GOLD_HI, fontSize: 20, lineHeight: 26 },
  grid: { flexDirection: 'row', flexWrap: 'wrap', justifyContent: 'space-between', rowGap: 12 },
  half: { width: '48.5%' },
  full: { width: '100%' },
  card: { borderRadius: 18, padding: 10, paddingBottom: 12, alignItems: 'center', borderWidth: 1, borderColor: 'rgba(230,181,74,0.8)', boxShadow: '0 10px 22px rgba(0,0,0,0.45)' },
  cardWide: { flexDirection: 'row', gap: 14, padding: 12 },
  cardPressed: { transform: [{ scale: 0.97 }], boxShadow: '0 0 22px rgba(255,214,120,0.55)' },
  cardInner: { position: 'absolute', top: 0, left: 0, right: 0, bottom: 0, margin: 3, borderRadius: 15, borderWidth: 1, borderColor: 'rgba(230,181,74,0.25)' },
  corner: { position: 'absolute', width: 16, height: 16, borderColor: GOLD_HI },
  tl: { top: 6, left: 6, borderTopWidth: 2, borderLeftWidth: 2, borderTopLeftRadius: 8 },
  tr: { top: 6, right: 6, borderTopWidth: 2, borderRightWidth: 2, borderTopRightRadius: 8 },
  bl: { bottom: 6, left: 6, borderBottomWidth: 2, borderLeftWidth: 2, borderBottomLeftRadius: 8 },
  br: { bottom: 6, right: 6, borderBottomWidth: 2, borderRightWidth: 2, borderBottomRightRadius: 8 },
  cardIcon: { width: '100%', aspectRatio: 1, borderRadius: 14 },
  cardIconWide: { width: 112, height: 112, borderRadius: 14 },
  cardName: { color: IVORY, fontSize: 15, lineHeight: 20, fontFamily: 'JakartaExtraBold', marginTop: 10 },
  dim: { color: IVORY_DIM, fontSize: 11.5, lineHeight: 16, marginTop: 2 },
});
