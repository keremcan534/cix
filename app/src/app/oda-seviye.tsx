// Oda Seviyesi (owners, 29 Nov 2026: "Yankı, VIP gibi bir ekranda, sağa sola hareketle seviyeler arasında geçiş"): the
// room's own level and XP on top, then a card for each of the 15 levels in a snapping carousel (its badge, group,
// XP, people, admins, DJs and mics), and under it what the level in view opens, everything a room of that level has,
// and how a room rises. Built from the rules the server applies (lib/room-level-perks, lib/room-level-live); the
// night plum, pink and gold of the Cömertlik / Yankı screen (app/seviye). Opened from the room card and the room's
// settings with the room's level and XP: /oda-seviye?level=&xp=&title=&cover=&id=
import Ionicons from '@expo/vector-icons/Ionicons';
import { LinearGradient } from 'expo-linear-gradient';
import { useLocalSearchParams } from 'expo-router';
import { useEffect, useRef, useState, type ComponentRef, type ReactNode } from 'react';
import { Image, Platform, Pressable, ScrollView, StyleSheet, View, useWindowDimensions, type NativeScrollEvent, type NativeSyntheticEvent } from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';

import { Photo } from '@/components/photo';
import { roomLevelArt } from '@/components/RoomArt';
import { Text } from '@/components/text';
import { ROOM_XP_THRESHOLDS } from '@/data/catalog';
import { goBack } from '@/lib/nav';
import { ROOM_XP_HOWTO, roomLevelProgress, roomLevelRows, roomPerksUpTo, roomTierOf, type RoomLevelRow } from '@/lib/room-level-perks';
import { liveRoomLevelRules } from '@/lib/room-level-live';
import { useSettings } from '@/store';

const fmt = (n: number) => n.toLocaleString('tr-TR');
/** The Cömertlik / Yankı screen's colours (app/seviye LUX), in both colour schemes. */
const LUX = {
  bg: '#1D0B29',
  bg2: '#321338',
  card: '#281032',
  pink: '#E53C9A',
  gold: '#F5C878',
  goldLine: 'rgba(245,200,120,0.55)',
  muted: '#D7B9CB',
  white: '#FFF4F8',
  positive: '#42E5A3',
};
const MAX = ROOM_XP_THRESHOLDS.length;
/** The time now, for the carousel's taps (outside the screen: a render never reads it). */
const clock = () => Date.now();
const num = (v: string | undefined, d: number) => {
  const n = Number(v);
  return Number.isFinite(n) && n >= 0 ? Math.floor(n) : d;
};

export default function RoomLevelScreen() {
  const p = useLocalSearchParams<{ level?: string; xp?: string; title?: string; cover?: string; id?: string }>();
  const settings = useSettings();
  const level = Math.min(MAX, Math.max(1, num(p.level, 1)));
  // Someone else's room may not send its XP: the start of its level then.
  const xp = p.xp === undefined || p.xp === '' ? ROOM_XP_THRESHOLDS[level - 1] : num(p.xp, ROOM_XP_THRESHOLDS[level - 1]);
  const rows = roomLevelRows(liveRoomLevelRules());
  const [index, setIndex] = useState(level - 1);
  const row = rows[index];
  const prog = roomLevelProgress(xp, level);
  const tier = roomTierOf(level);
  const { width: win } = useWindowDimensions();
  const width = Math.min(win, 560);
  const cardW = Math.round(width - 64);
  const gap = 12;
  const step = cardW + gap;
  const pad = (width - cardW) / 2;
  const pager = useRef<ComponentRef<typeof ScrollView>>(null);
  const placedFor = useRef(0);
  // An arrow or dot moves the cards itself: the web's settle (below) leaves that scroll alone, so quick taps in a row
  // don't fight it.
  const driving = useRef(0);
  const clamp = (i: number) => Math.min(MAX - 1, Math.max(0, i));
  /** To a level's card (`to`), or a step from the one in view: quick taps add up from the latest. */
  const go = (to: number | ((i: number) => number)) => {
    driving.current = clock();
    setIndex((i) => clamp(typeof to === 'function' ? to(i) : to));
  };
  // The cards follow the level picked; a swipe that ended on a card lands where it already is.
  const scrolled = useRef(-1);
  useEffect(() => {
    if (scrolled.current === index) return;
    const first = scrolled.current < 0;
    scrolled.current = index;
    if (!first) pager.current?.scrollTo({ x: index * step, animated: !settings.reduceMotion });
  }, [index, step, settings.reduceMotion]);
  // The web has no momentum end: the nearest card is picked once a swipe has been still a moment (as the VIP hero).
  const settle = useRef<ReturnType<typeof setTimeout> | null>(null);
  useEffect(
    () => () => {
      if (settle.current) clearTimeout(settle.current);
    },
    [],
  );
  const nearest = (x: number) => Math.min(MAX - 1, Math.max(0, Math.round(x / step)));
  const onWebScroll = (e: NativeSyntheticEvent<NativeScrollEvent>) => {
    const x = e.nativeEvent.contentOffset.x;
    if (settle.current) clearTimeout(settle.current);
    if (clock() - driving.current < 700) return;
    settle.current = setTimeout(() => {
      settle.current = null;
      const i = nearest(x);
      setIndex(i);
      if (Math.abs(x - i * step) > 1) pager.current?.scrollTo({ x: i * step, animated: !settings.reduceMotion });
    }, 150);
  };
  const all = roomPerksUpTo(rows, row.level);

  return (
    <View style={{ flex: 1, backgroundColor: LUX.bg }}>
      <LinearGradient colors={[LUX.bg2, LUX.bg, LUX.bg]} locations={[0, 0.45, 1]} style={StyleSheet.absoluteFill} />
      <SafeAreaView style={{ flex: 1 }}>
        <View style={s.brand} accessibilityElementsHidden importantForAccessibility="no-hide-descendants">
          <View style={s.brandLine} />
          <Text style={s.brandText}>✦ SimilarClub ✦</Text>
          <View style={s.brandLine} />
        </View>
        <View style={s.top}>
          <Pressable onPress={() => goBack()} hitSlop={10} style={s.round} accessibilityRole="button" accessibilityLabel="Geri">
            <Ionicons name="chevron-back" size={24} color={LUX.white} />
          </Pressable>
          <Text style={s.title} accessibilityRole="header">
            Oda Seviyesi
          </Text>
          <View style={s.round} />
        </View>

        <ScrollView contentContainerStyle={{ paddingBottom: 48 }}>
          {/* The room itself: its cover, name, level and the way to the next one. */}
          <View style={s.me}>
            <LinearGradient colors={['#3B1747', '#231031']} start={{ x: 0, y: 0 }} end={{ x: 1, y: 1 }} style={[StyleSheet.absoluteFill, { borderRadius: 22 }]} />
            <View style={[s.coverRing, { borderColor: tier.accent }]}>
              <Photo uri={p.cover || undefined} kind="cover" seed={p.id} style={s.cover} />
            </View>
            <View style={{ flex: 1, gap: 6, minWidth: 0 }}>
              <View style={{ flexDirection: 'row', alignItems: 'center', gap: 8 }}>
                <Text style={s.name} numberOfLines={1}>
                  {p.title || 'Oda'}
                </Text>
                <View style={s.lvPill}>
                  <Image source={roomLevelArt(level)} style={{ width: 16, height: 16 }} accessibilityIgnoresInvertColors />
                  <Text style={s.lvPillText}>Lv.{level}</Text>
                </View>
              </View>
              <Text style={s.meLine}>
                Oda XP <Text style={{ fontWeight: '900', color: LUX.white }}>{fmt(xp)}</Text> · {tier.name}
              </Text>
              <View style={s.track} accessibilityRole="progressbar" accessibilityValue={{ min: 0, max: 100, now: Math.round(prog.pct * 100) }}>
                <LinearGradient colors={['#B4237A', LUX.pink, LUX.gold]} start={{ x: 0, y: 0 }} end={{ x: 1, y: 0 }} style={[s.fill, { width: `${Math.round(prog.pct * 100)}%` }]} />
              </View>
              <Text style={s.meDim}>{prog.next === null ? 'Oda en yüksek seviyede.' : `Lv.${prog.next} için ${fmt(prog.need)} XP daha (${fmt(xp)} / ${fmt(ROOM_XP_THRESHOLDS[level])})`}</Text>
            </View>
          </View>

          {/* One card per level, swiped left and right; the arrows and the dots move it too. */}
          <ScrollView
            ref={pager}
            horizontal
            snapToInterval={step}
            decelerationRate="fast"
            disableIntervalMomentum
            showsHorizontalScrollIndicator={false}
            contentOffset={{ x: index * step, y: 0 }}
            onContentSizeChange={(w) => {
              if (w === placedFor.current) return;
              placedFor.current = w;
              pager.current?.scrollTo({ x: index * step, animated: false });
            }}
            contentContainerStyle={{ paddingHorizontal: pad, gap, paddingVertical: 14 }}
            onMomentumScrollEnd={(e) => setIndex(nearest(e.nativeEvent.contentOffset.x))}
            onScroll={Platform.OS === 'web' ? onWebScroll : undefined}
            scrollEventThrottle={Platform.OS === 'web' ? 32 : undefined}
          >
            {rows.map((r, i) => (
              <LevelCard key={r.level} row={r} width={cardW} myLevel={level} xp={xp} selected={i === index} onPress={() => go(i)} />
            ))}
          </ScrollView>
          <View style={s.navRow}>
            <Pressable onPress={() => go((i) => i - 1)} disabled={index === 0} style={[s.arrow, index === 0 && { opacity: 0.3 }]} accessibilityRole="button" accessibilityLabel="Önceki seviye">
              <Ionicons name="chevron-back" size={22} color={LUX.gold} />
            </Pressable>
            <View style={s.dots} accessibilityElementsHidden importantForAccessibility="no-hide-descendants">
              {rows.map((r, i) => (
                <Pressable key={r.level} onPress={() => go(i)} hitSlop={4}>
                  <View style={[s.dot, i === index && s.dotOn, r.level <= level && i !== index && s.dotDone]} />
                </Pressable>
              ))}
            </View>
            <Pressable onPress={() => go((i) => i + 1)} disabled={index === MAX - 1} style={[s.arrow, index === MAX - 1 && { opacity: 0.3 }]} accessibilityRole="button" accessibilityLabel="Sonraki seviye">
              <Ionicons name="chevron-forward" size={22} color={LUX.gold} />
            </Pressable>
          </View>

          <View style={{ paddingHorizontal: 16, gap: 18, marginTop: 8 }}>
            <Panel title={`Lv.${row.level} ile açılanlar`}>
              {row.opens.length ? (
                row.opens.map((o) => <Perk key={o} text={o} on={row.level <= level} />)
              ) : (
                <Text style={s.panelText}>Bu seviyede yeni bir özellik yok; oda {fmt(row.people)} kişiye, {row.admins} yöneticiye ve {row.djs} DJ’e çıkar.</Text>
              )}
            </Panel>
            <Panel title={`Lv.${row.level} odanın tüm hakları`}>
              <Perk text={`Aynı anda ${fmt(row.people)} kişi ve ${fmt(row.people)} üye`} on={row.level <= level} />
              <Perk text={`${row.admins} yönetici, ${row.djs} DJ`} on={row.level <= level} />
              <Perk text={`${row.mics} mikrofon`} on={row.level <= level} />
              {all.map((x) => (
                <Perk key={`${x.level}-${x.text}`} text={x.text} at={x.level} on={x.level <= level} />
              ))}
            </Panel>
            <Panel title="Oda nasıl yükselir?">
              <Text style={s.panelText}>{ROOM_XP_HOWTO}</Text>
              <View style={s.facts}>
                <Fact icon="gift" text="1 jeton = 1 XP" />
                <Fact icon="trending-up" text="Seviye düşmez" />
                <Fact icon="person" text="XP oda sahibinin" />
              </View>
            </Panel>
          </View>
        </ScrollView>
      </SafeAreaView>
    </View>
  );
}

/** A level's card: its badge in its group's colours, what it takes and where the room stands, and its numbers. */
function LevelCard({ row, width, myLevel, xp, selected, onPress }: { row: RoomLevelRow; width: number; myLevel: number; xp: number; selected: boolean; onPress: () => void }) {
  const tier = roomTierOf(row.level);
  const here = row.level === myLevel;
  const open = row.level <= myLevel;
  const status = here ? 'Odanın seviyesi' : open ? 'Açık' : `${fmt(Math.max(0, row.xp - xp))} XP daha`;
  return (
    <Pressable onPress={onPress} accessibilityRole="button" accessibilityState={{ selected }} accessibilityLabel={`Seviye ${row.level}, ${tier.name}, ${status}`}>
      <View style={[s.card, { width, borderColor: selected ? tier.accent : 'rgba(255,255,255,0.12)' }, selected && { boxShadow: `0 8px 26px ${tier.accent}40` }]}>
        <LinearGradient colors={tier.colors} start={{ x: 0, y: 0 }} end={{ x: 1, y: 1 }} style={[StyleSheet.absoluteFill, { borderRadius: 24 }]} />
        {/* A soft light behind the badge, in the group's colour. */}
        <View style={[s.halo, { backgroundColor: `${tier.accent}26` }]} />
        <View style={s.cardTop}>
          <View style={{ flex: 1, gap: 2 }}>
            <Text style={[s.tierName, { color: tier.accent }]}>{tier.name.toLocaleUpperCase('tr')}</Text>
            <Text style={s.lvBig}>Lv.{row.level}</Text>
            <Text style={s.xpLine}>{row.level === 1 ? 'Her oda bununla başlar' : `${fmt(row.xp)} XP`}</Text>
          </View>
          <Image source={roomLevelArt(row.level)} style={{ width: 92, height: 92 }} resizeMode="contain" accessibilityIgnoresInvertColors />
        </View>
        <View style={[s.status, open ? s.statusOk : s.statusLocked]}>
          <Ionicons name={here ? 'star' : open ? 'checkmark-circle' : 'lock-closed'} size={14} color={open ? LUX.positive : LUX.gold} />
          <Text style={s.statusText}>{status}</Text>
        </View>
        <View style={s.stats}>
          <Stat icon="people" value={fmt(row.people)} label="kişi" />
          <Stat icon="shield-checkmark" value={String(row.admins)} label="yönetici" />
          <Stat icon="musical-notes" value={String(row.djs)} label="DJ" />
          <Stat icon="mic" value={String(row.mics)} label="mikrofon" />
        </View>
      </View>
    </Pressable>
  );
}

function Stat({ icon, value, label }: { icon: keyof typeof Ionicons.glyphMap; value: string; label: string }) {
  return (
    <View style={s.stat}>
      <Ionicons name={icon} size={16} color={LUX.gold} />
      <Text style={s.statValue} numberOfLines={1} adjustsFontSizeToFit minimumFontScale={0.8}>
        {value}
      </Text>
      <Text style={s.statLabel}>{label}</Text>
    </View>
  );
}

/** A panel with its title on a ribbon over its top edge (as app/seviye's). */
function Panel({ title, children }: { title: string; children: ReactNode }) {
  return (
    <View style={s.panel}>
      <View style={s.ribbon} accessibilityRole="header">
        <LinearGradient colors={['#7A1E4F', '#4B1036']} start={{ x: 0, y: 0 }} end={{ x: 0, y: 1 }} style={[StyleSheet.absoluteFill, { borderRadius: 14 }]} />
        <Text style={s.ribbonText} numberOfLines={1}>
          {title}
        </Text>
      </View>
      <View style={{ gap: 8, paddingTop: 6 }}>{children}</View>
    </View>
  );
}

function Perk({ text, on, at }: { text: string; on: boolean; at?: number }) {
  return (
    <View style={s.perk}>
      <Ionicons name={on ? 'checkmark-circle' : 'lock-closed'} size={16} color={on ? LUX.positive : LUX.muted} />
      <Text style={[s.perkText, !on && { color: LUX.muted }]}>{text}</Text>
      {at !== undefined && at > 1 && <Text style={s.perkAt}>Lv.{at}</Text>}
    </View>
  );
}

function Fact({ icon, text }: { icon: keyof typeof Ionicons.glyphMap; text: string }) {
  return (
    <View style={s.fact}>
      <Ionicons name={icon} size={16} color={LUX.gold} />
      <Text style={s.factText}>{text}</Text>
    </View>
  );
}

const s = StyleSheet.create({
  brand: { flexDirection: 'row', alignItems: 'center', justifyContent: 'center', gap: 10, paddingTop: 4 },
  brandLine: { width: 36, height: 1, backgroundColor: LUX.goldLine },
  brandText: { color: LUX.gold, fontSize: 12, fontWeight: '800', letterSpacing: 1.5 },
  top: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', paddingHorizontal: 12, paddingVertical: 8 },
  round: { width: 40, height: 40, borderRadius: 20, alignItems: 'center', justifyContent: 'center' },
  title: { color: LUX.white, fontSize: 19, fontWeight: '900' },
  me: { flexDirection: 'row', alignItems: 'center', gap: 14, marginHorizontal: 16, padding: 14, borderRadius: 22, borderWidth: 1, borderColor: LUX.goldLine, overflow: 'hidden' },
  coverRing: { borderWidth: 2, borderRadius: 18, padding: 2 },
  cover: { width: 64, height: 64, borderRadius: 14 },
  name: { color: LUX.white, fontSize: 17, fontWeight: '900', flexShrink: 1 },
  lvPill: { flexDirection: 'row', alignItems: 'center', gap: 3, backgroundColor: LUX.pink, borderRadius: 8, paddingHorizontal: 6, paddingVertical: 1 },
  lvPillText: { color: '#fff', fontSize: 11, fontWeight: '900' },
  meLine: { color: LUX.muted, fontSize: 13 },
  meDim: { color: LUX.muted, fontSize: 12 },
  track: { height: 8, borderRadius: 4, backgroundColor: 'rgba(255,255,255,0.12)', overflow: 'hidden' },
  fill: { height: 8, borderRadius: 4 },
  card: { borderRadius: 24, borderWidth: 1.5, padding: 18, gap: 14, overflow: 'hidden' },
  halo: { position: 'absolute', right: -30, top: -30, width: 180, height: 180, borderRadius: 90 },
  cardTop: { flexDirection: 'row', alignItems: 'center', gap: 10 },
  tierName: { fontSize: 12, fontWeight: '900', letterSpacing: 2 },
  lvBig: { color: LUX.white, fontSize: 40, lineHeight: 46, fontWeight: '900' },
  xpLine: { color: 'rgba(255,244,248,0.8)', fontSize: 13, fontWeight: '700' },
  status: { flexDirection: 'row', alignItems: 'center', gap: 6, alignSelf: 'flex-start', borderRadius: 999, paddingHorizontal: 10, paddingVertical: 5, borderWidth: 1 },
  statusOk: { backgroundColor: 'rgba(66,229,163,0.12)', borderColor: 'rgba(66,229,163,0.45)' },
  statusLocked: { backgroundColor: 'rgba(245,200,120,0.1)', borderColor: LUX.goldLine },
  statusText: { color: LUX.white, fontSize: 12, fontWeight: '800' },
  stats: { flexDirection: 'row', gap: 8 },
  stat: { flex: 1, alignItems: 'center', gap: 2, paddingVertical: 8, borderRadius: 14, backgroundColor: 'rgba(0,0,0,0.25)' },
  statValue: { color: LUX.white, fontSize: 16, fontWeight: '900' },
  statLabel: { color: LUX.muted, fontSize: 10.5, fontWeight: '700' },
  navRow: { flexDirection: 'row', alignItems: 'center', justifyContent: 'center', gap: 8 },
  arrow: { width: 36, height: 36, borderRadius: 18, alignItems: 'center', justifyContent: 'center', borderWidth: 1, borderColor: LUX.goldLine },
  dots: { flexDirection: 'row', alignItems: 'center', gap: 5, flexWrap: 'wrap', justifyContent: 'center', maxWidth: 240 },
  dot: { width: 6, height: 6, borderRadius: 3, backgroundColor: 'rgba(255,255,255,0.22)' },
  dotDone: { backgroundColor: 'rgba(245,200,120,0.55)' },
  dotOn: { width: 18, backgroundColor: LUX.pink },
  panel: { borderRadius: 20, borderWidth: 1, borderColor: LUX.goldLine, backgroundColor: LUX.card, padding: 14, paddingTop: 22, marginTop: 10 },
  ribbon: { position: 'absolute', top: -13, left: 14, borderRadius: 14, paddingHorizontal: 14, paddingVertical: 4, overflow: 'hidden', borderWidth: 1, borderColor: LUX.goldLine },
  ribbonText: { color: LUX.white, fontSize: 13, fontWeight: '900' },
  panelText: { color: LUX.muted, fontSize: 13, lineHeight: 19 },
  perk: { flexDirection: 'row', alignItems: 'center', gap: 8 },
  perkText: { color: LUX.white, fontSize: 14, flex: 1 },
  perkAt: { color: LUX.gold, fontSize: 11, fontWeight: '800' },
  facts: { flexDirection: 'row', flexWrap: 'wrap', gap: 8, marginTop: 4 },
  fact: { flexDirection: 'row', alignItems: 'center', gap: 6, borderRadius: 999, paddingHorizontal: 10, paddingVertical: 6, backgroundColor: 'rgba(245,200,120,0.1)', borderWidth: 1, borderColor: LUX.goldLine },
  factText: { color: LUX.white, fontSize: 12, fontWeight: '700' },
});
