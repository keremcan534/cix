// Oda Seviyesi (owners, 29 Nov 2026: "Yankı, VIP gibi bir ekranda, sağa sola hareketle seviyeler arasında geçiş", then
// the v2.0 colour and badge rules with their own 15 badges): one screen per level, the whole of it in that level's
// colour ("alt mavi üst kırmızı" olmasın). A card per level, swiped or picked on the strip of badges: its badge on its
// ribbon, its name, the XP it takes and where the room stands against it; then its people, admins, DJs and mics, what
// it opens and what the levels before gave, and how a room rises. The room's own level is where the screen opens, its
// badge is marked on the strip and every card says it, so it never reads as the level in view. Colours: one place
// (lib/room-level-theme). Numbers: the rules the server applies (lib/room-level-perks, lib/room-level-live) and the XP
// each level starts at as Seviye ayarları › Oda set it (lib/levels-live-core roomTableOf); nothing here changes one.
// Opened from the room card and the room's settings: /oda-seviye?level=&xp=&title=&cover=&id=
import Ionicons from '@expo/vector-icons/Ionicons';
import { LinearGradient } from 'expo-linear-gradient';
import { useLocalSearchParams } from 'expo-router';
import { useEffect, useRef, useState, type ComponentRef, type ReactNode } from 'react';
import { Image, Platform, Pressable, ScrollView, StyleSheet, View, useWindowDimensions, type NativeScrollEvent, type NativeSyntheticEvent } from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';

import { roomLevelArt, roomLevelRibbon } from '@/components/RoomArt';
import { SwipeSteps } from '@/lib/swipe-steps';
import { Text } from '@/components/text';
import { ROOM_XP_THRESHOLDS } from '@/data/catalog';
import { shown } from '@/lib/i18n';
import { goBack } from '@/lib/nav';
import { roomTableOf } from '@/lib/levels-live-core';
import { liveSuperCap } from '@/lib/live/catalog-live';
import { useLevels } from '@/lib/live/levels-live';
import { ROOM_XP_HOWTO, roomLevelGrows, roomLevelRows, roomLevelStanding, roomPerksBefore, type RoomLevelRow } from '@/lib/room-level-perks';
import { liveRoomLevelRules } from '@/lib/room-level-live';
import { LEVEL_TEXT, levelPalette, ribbonNameHolds, roomLevelTheme, type RoomLevelTheme } from '@/lib/room-level-theme';
import { useSettings } from '@/store';

const fmt = (n: number) => n.toLocaleString('tr-TR');
// The app has a badge and numbers for each of these levels; the server's thresholds come in as many (levels-live-core).
const MAX = ROOM_XP_THRESHOLDS.length;
/** The time now, for the carousel's taps (outside the screen: a render never reads it). */
const clock = () => Date.now();
const num = (v: string | undefined, d: number) => {
  const n = Number(v);
  return Number.isFinite(n) && n >= 0 ? Math.floor(n) : d;
};
/** The strip's cell: wide enough for a finger. */
const CELL = 48;

export default function RoomLevelScreen() {
  const p = useLocalSearchParams<{ level?: string; xp?: string; title?: string; cover?: string; id?: string }>();
  const settings = useSettings();
  const level = Math.min(MAX, Math.max(1, num(p.level, 1)));
  // Someone else's room may not send its XP (null): no amount and no progress is shown then.
  const given = num(p.xp || undefined, -1);
  const xp = given < 0 ? null : given;
  const table = roomTableOf(useLevels());
  const rows = roomLevelRows(liveRoomLevelRules(), table);
  const [index, setIndex] = useState(level - 1);
  const row = rows[index];
  const th = roomLevelTheme(row.level);
  const pal = levelPalette(th);
  const { width: win } = useWindowDimensions();
  const width = Math.min(win, 560);
  const cardW = Math.round(width - 56);
  // As wide as the side margin, so a neighbouring card's text never leaks into view (the arrows stand in the margin).
  const gap = 28;
  const step = cardW + gap;
  const pad = (width - cardW) / 2;
  const pager = useRef<ComponentRef<typeof ScrollView>>(null);
  const strip = useRef<ComponentRef<typeof ScrollView>>(null);
  const page = useRef<ComponentRef<typeof ScrollView>>(null);
  const howY = useRef(0);
  const underY = useRef(0);
  const placedFor = useRef(0);
  // An arrow, the strip or a card tap moves the cards itself: the web's settle (below) leaves that scroll alone, so
  // quick taps in a row don't fight it.
  const driving = useRef(0);
  const clamp = (i: number) => Math.min(MAX - 1, Math.max(0, i));
  /** To a level's card (`to`), or a step from the one in view: quick taps add up from the latest. */
  const go = (to: number | ((i: number) => number)) => {
    driving.current = clock();
    setIndex((i) => clamp(typeof to === 'function' ? to(i) : to));
  };
  const [swipe] = useState(() => new SwipeSteps());
  useEffect(() => swipe.set((d) => go((i) => i + d)));
  // The cards and the strip follow the level picked; a swipe that ended on a card lands where it already is.
  const scrolled = useRef(-1);
  useEffect(() => {
    const first = scrolled.current < 0;
    const moved = scrolled.current !== index;
    scrolled.current = index;
    const animated = !first && !settings.reduceMotion;
    if (moved && !first) pager.current?.scrollTo({ x: index * step, animated });
    // The strip jumps (a browser runs one smooth scroll at a time: an animated strip would stop the cards midway).
    strip.current?.scrollTo({ x: Math.max(0, index * CELL - (width - CELL) / 2 + 12), animated: false });
  }, [index, step, width, settings.reduceMotion]);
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
  const open = row.level <= level;
  const earlier = roomPerksBefore(rows, row.level);
  const mine = roomLevelTheme(level);

  return (
    <View style={{ flex: 1, backgroundColor: th.backgroundColor }}>
      <LinearGradient colors={pal.page} locations={[0, 0.45, 1]} style={StyleSheet.absoluteFill} />
      <SafeAreaView style={{ flex: 1 }}>
        <View style={s.top}>
          <Pressable onPress={() => goBack()} hitSlop={8} style={[s.round, { borderColor: pal.line }]} accessibilityRole="button" accessibilityLabel="Geri">
            <Ionicons name="chevron-back" size={22} color={LEVEL_TEXT.primary} />
          </Pressable>
          <View style={{ alignItems: 'center', flex: 1 }}>
            <Text style={[s.brand, { color: th.accent }]} accessibilityElementsHidden importantForAccessibility="no-hide-descendants">
              ✦ SimilarClub ✦
            </Text>
            <Text style={s.title} accessibilityRole="header">
              Oda Seviyesi
            </Text>
            {/* A long room name is cut; the level and the XP always show. */}
            <View style={s.roomRow}>
              <Text style={[s.room, { flexShrink: 1 }]} numberOfLines={1}>
                {p.title || 'Odan'}
              </Text>
              <Text style={[s.room, { flexShrink: 0 }]} numberOfLines={1}>
                {` · Lv.${level} ${mine.name}${xp === null ? '' : ` · ${fmt(xp)} XP`}`}
              </Text>
            </View>
          </View>
          <Pressable onPress={() => page.current?.scrollTo({ y: underY.current + howY.current, animated: !settings.reduceMotion })} hitSlop={8} style={[s.round, { borderColor: pal.line }]} accessibilityRole="button" accessibilityLabel="Oda nasıl yükselir?">
            <Ionicons name="help" size={20} color={LEVEL_TEXT.primary} />
          </Pressable>
        </View>

        <ScrollView ref={page} contentContainerStyle={{ flexGrow: 1, paddingBottom: 28, gap: 12 }}>
          {/* One card per level, swiped left and right; the arrows and the strip move it too. */}
          <View>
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
              contentContainerStyle={{ paddingHorizontal: pad, gap }}
              onMomentumScrollEnd={(e) => setIndex(nearest(e.nativeEvent.contentOffset.x))}
              onScroll={Platform.OS === 'web' ? onWebScroll : undefined}
              scrollEventThrottle={Platform.OS === 'web' ? 32 : undefined}
            >
              {rows.map((r, i) => (
                <LevelCard key={r.level} row={r} table={table} width={cardW} myLevel={level} xp={xp} selected={i === index} onPress={() => go(i)} />
              ))}
            </ScrollView>
            <Arrow side="left" disabled={index === 0} color={th.accent} line={pal.line} onPress={() => go((i) => i - 1)} />
            <Arrow side="right" disabled={index === MAX - 1} color={th.accent} line={pal.line} onPress={() => go((i) => i + 1)} />
          </View>

          <View style={s.stats} {...swipe.pan.panHandlers}>
            <Stat icon="people" value={fmt(row.people)} label="Kişi" theme={th} />
            <Stat icon="shield-checkmark" value={String(row.staff)} label="Yetkili" theme={th} />
            <Stat icon="musical-notes" value={String(row.djs)} label="DJ" theme={th} />
            <Stat icon="mic" value={String(row.mics)} label="Mikrofon" theme={th} />
            {rows[rows.length - 1].cams > 0 && <Stat icon="videocam" value={String(row.cams)} label="Kamera" theme={th} />}
          </View>
          {/* Owners, 15 Dec 2026: the owner and the Süper Yöneticiler are inside the number. */}
          <Text style={s.staffNote}>{`Yetkili: oda sahibi, ${liveSuperCap(row.level)} Süper Yönetici ve ${Math.max(0, row.staff - 1 - liveSuperCap(row.level))} Yönetici`}</Text>

          <View style={s.headRow} accessibilityRole="header">
            <View style={[s.headLine, { backgroundColor: pal.line }]} />
            <Text style={s.headText}>Tüm Seviyeler</Text>
            <View style={[s.headLine, { backgroundColor: pal.line }]} />
          </View>
          <ScrollView ref={strip} horizontal showsHorizontalScrollIndicator={false} contentContainerStyle={{ paddingHorizontal: 12 }}>
            {rows.map((r, i) => {
              const on = i === index;
              return (
                <Pressable
                  key={r.level}
                  onPress={() => go(i)}
                  style={[s.cell, on && { borderColor: th.accent, backgroundColor: pal.wash }]}
                  accessibilityRole="button"
                  accessibilityState={{ selected: on }}
                  accessibilityLabel={`Seviye ${r.level}, ${roomLevelTheme(r.level).name}${r.level === level ? ', odanın seviyesi' : ''}`}
                >
                  <Image source={roomLevelArt(r.level)} style={[s.cellArt, r.level > level && !on && { opacity: 0.55 }]} accessibilityIgnoresInvertColors />
                  <Text style={[s.cellNo, on && { color: LEVEL_TEXT.primary, fontWeight: '900' }]}>{r.level}</Text>
                  {/* The room's own level: a small house over its badge. */}
                  {r.level === level && (
                    <View style={[s.cellHere, { backgroundColor: th.accent }]}>
                      <Ionicons name="home" size={8} color={th.backgroundColor} />
                    </View>
                  )}
                </Pressable>
              );
            })}
          </ScrollView>

          <View style={s.under} onLayout={(e) => (underY.current = e.nativeEvent.layout.y)} {...swipe.pan.panHandlers}>
          <View style={s.cols}>
            <Panel title={`Lv.${row.level} ile açılanlar`} icon="gift" theme={th}>
              {[...row.opens, ...roomLevelGrows(rows, row.level)].map((o) => (
                <Perk key={o} text={o} on={open} theme={th} />
              ))}
            </Panel>
            <Panel title="Önceden açılanlar" icon="ribbon" theme={th}>
              {earlier.length ? (
                earlier.map((x) => <Perk key={`${x.level}-${x.text}`} text={x.text} at={x.level} on={x.level <= level} theme={th} />)
              ) : (
                <Text style={s.panelText}>İlk seviye: her oda bununla açılır.</Text>
              )}
            </Panel>
          </View>

          <View onLayout={(e) => (howY.current = e.nativeEvent.layout.y)}>
            <Panel title="Oda nasıl yükselir?" icon="trending-up" theme={th} wide>
              <Text style={s.panelText}>{ROOM_XP_HOWTO}</Text>
              <View style={s.facts}>
                <Fact icon="gift" text="1 jeton = 1 XP" theme={th} />
                <Fact icon="trending-up" text="Seviye düşmez" theme={th} />
                <Fact icon="person" text="XP oda sahibinin" theme={th} />
              </View>
            </Panel>
          </View>
          </View>
        </ScrollView>
      </SafeAreaView>
    </View>
  );
}

/**
 * A level's card, in its own colour: its badge on its ribbon, its name, the XP it takes, and the room against it (the
 * bar: done, to the next level, or how far to this one).
 */
function LevelCard({ row, table, width, myLevel, xp, selected, onPress }: { row: RoomLevelRow; table: readonly number[]; width: number; myLevel: number; xp: number | null; selected: boolean; onPress: () => void }) {
  const t = roomLevelTheme(row.level);
  const pal = levelPalette(t);
  const st = roomLevelStanding(row.level, myLevel, xp, table);
  const pct = st.pct === null ? null : Math.round(st.pct * 100);
  const tag = st.kind === 'here' ? 'Odanın seviyesi' : st.kind === 'open' ? 'Açık' : 'Kilitli';
  const tone = st.kind === 'open' ? LEVEL_TEXT.unlocked : LEVEL_TEXT.primary;
  return (
    <Pressable onPress={onPress} accessibilityRole="button" accessibilityState={{ selected }} accessibilityLabel={`Seviye ${row.level}, ${t.name}, ${shown(tag)}, ${st.line}`}>
      <View style={[s.card, { width, borderColor: selected ? t.accent : pal.line }]}>
        <LinearGradient colors={pal.card} start={{ x: 0, y: 0 }} end={{ x: 0.4, y: 1 }} style={[StyleSheet.absoluteFill, { borderRadius: 22 }]} />
        {/* The badge stands on its ribbon, as on the owners' sheet. */}
        <View style={s.badgeBox}>
          {ribbonNameHolds(row.level) ? (
            <Image source={roomLevelRibbon(row.level)} style={s.ribbon} resizeMode="contain" accessibilityIgnoresInvertColors />
          ) : (
            // The panel gave the level another name: the picture still says the old one.
            <View style={[s.ribbon, s.ribbonPlain, { backgroundColor: t.pill }]}>
              <Text style={[s.ribbonName, { color: t.onPrimary }]} numberOfLines={1}>{`Lv.${row.level} ${t.name}`}</Text>
            </View>
          )}
          <Image source={roomLevelArt(row.level)} style={s.badge} resizeMode="contain" accessibilityIgnoresInvertColors />
        </View>
        <View style={{ flex: 1, gap: 5, minWidth: 0 }}>
          <View style={[s.tag, { borderColor: `${tone}66` }]}>
            <Ionicons name={st.kind === 'here' ? 'home' : st.kind === 'open' ? 'checkmark-circle' : 'lock-closed'} size={12} color={tone} />
            <Text style={s.tagText}>{shown(tag)}</Text>
          </View>
          <View style={{ flexDirection: 'row', alignItems: 'center', gap: 6, flexWrap: 'wrap' }}>
            <Text style={s.lvBig}>Seviye {row.level}</Text>
            <View style={[s.namePill, { backgroundColor: t.pill }]}>
              <Text style={[s.namePillText, { color: t.onPrimary }]}>{t.name}</Text>
            </View>
          </View>
          <Text style={s.xpLine}>
            {row.level === 1 ? 'Her oda bununla başlar' : 'Gereken XP: '}
            {row.level > 1 && <Text style={{ fontWeight: '900', color: LEVEL_TEXT.primary }}>{fmt(row.xp)}</Text>}
          </Text>
          {pct !== null && (
            <View style={{ flexDirection: 'row', alignItems: 'center', gap: 6 }}>
              <View style={s.track} accessibilityRole="progressbar" accessibilityValue={{ min: 0, max: 100, now: pct }}>
                <LinearGradient colors={pal.bar} start={{ x: 0, y: 0 }} end={{ x: 1, y: 0 }} style={[s.fill, { width: `${pct}%` }]} />
              </View>
              <Text style={s.pct}>%{pct}</Text>
            </View>
          )}
          <Text style={s.cardDim} numberOfLines={2}>
            {st.line}
          </Text>
        </View>
      </View>
    </Pressable>
  );
}

function Stat({ icon, value, label, theme }: { icon: keyof typeof Ionicons.glyphMap; value: string; label: string; theme: RoomLevelTheme }) {
  const pal = levelPalette(theme);
  return (
    <View style={[s.stat, { borderColor: pal.line, backgroundColor: pal.panel }]}>
      <Ionicons name={icon} size={18} color={theme.accent} />
      <Text style={s.statValue} numberOfLines={1} adjustsFontSizeToFit minimumFontScale={0.7}>
        {value}
      </Text>
      <Text style={s.statLabel} numberOfLines={1}>
        {label}
      </Text>
    </View>
  );
}

function Arrow({ side, disabled, color, line, onPress }: { side: 'left' | 'right'; disabled: boolean; color: string; line: string; onPress: () => void }) {
  return (
    <Pressable
      onPress={onPress}
      disabled={disabled}
      hitSlop={6}
      style={[s.arrow, side === 'left' ? { left: 1 } : { right: 1 }, { borderColor: line }, disabled && { opacity: 0.25 }]}
      accessibilityRole="button"
      accessibilityLabel={side === 'left' ? 'Önceki seviye' : 'Sonraki seviye'}
    >
      <Ionicons name={side === 'left' ? 'chevron-back' : 'chevron-forward'} size={22} color={color} />
    </Pressable>
  );
}

/** A panel with its title on a ribbon over its top edge, in the colour of the level in view. */
function Panel({ title, icon, theme, wide, children }: { title: string; icon: keyof typeof Ionicons.glyphMap; theme: RoomLevelTheme; wide?: boolean; children: ReactNode }) {
  const pal = levelPalette(theme);
  return (
    <View style={[s.panel, wide && { marginHorizontal: 14 }, { borderColor: pal.line, backgroundColor: pal.panel }]}>
      <View style={[s.ribbonHead, { borderColor: pal.line, backgroundColor: theme.heading }]} accessibilityRole="header">
        <Ionicons name={icon} size={13} color={LEVEL_TEXT.primary} />
        <Text style={s.ribbonText} numberOfLines={1}>
          {title}
        </Text>
      </View>
      <View style={{ gap: 6, paddingTop: 4 }}>{children}</View>
    </View>
  );
}

function Perk({ text, on, at, theme }: { text: string; on: boolean; at?: number; theme: RoomLevelTheme }) {
  return (
    <View style={s.perk}>
      <Ionicons name={on ? 'checkmark-circle' : 'lock-closed'} size={15} color={on ? LEVEL_TEXT.unlocked : theme.locked} />
      <Text style={[s.perkText, !on && { color: theme.locked }]}>
        {text}
        {at !== undefined && at > 1 ? <Text style={[s.perkAt, { color: theme.accent }]}>{`  Lv.${at}`}</Text> : null}
      </Text>
    </View>
  );
}

function Fact({ icon, text, theme }: { icon: keyof typeof Ionicons.glyphMap; text: string; theme: RoomLevelTheme }) {
  const pal = levelPalette(theme);
  return (
    <View style={[s.fact, { borderColor: pal.line, backgroundColor: pal.wash }]}>
      <Ionicons name={icon} size={14} color={theme.accent} />
      <Text style={s.factText}>{text}</Text>
    </View>
  );
}

const s = StyleSheet.create({
  top: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', gap: 8, paddingHorizontal: 12, paddingTop: 4, paddingBottom: 8 },
  round: { width: 38, height: 38, borderRadius: 19, alignItems: 'center', justifyContent: 'center', borderWidth: 1, backgroundColor: 'rgba(0,0,0,0.18)' },
  roomRow: { flexDirection: 'row', maxWidth: '100%', marginTop: 1 },
  brand: { fontSize: 12.5, fontWeight: '800', letterSpacing: 1.5 },
  title: { color: LEVEL_TEXT.primary, fontSize: 21, fontWeight: '900' },
  room: { color: LEVEL_TEXT.secondary, fontSize: 13.5, fontWeight: '700' },
  card: { flexDirection: 'row', alignItems: 'center', gap: 10, borderRadius: 22, borderWidth: 1.5, paddingVertical: 12, paddingLeft: 14, paddingRight: 18, overflow: 'hidden' },
  badgeBox: { width: 112, height: 118, alignItems: 'center' },
  badge: { width: 106, height: 106 },
  ribbon: { position: 'absolute', bottom: 0, width: 112, height: 23 },
  ribbonPlain: { borderRadius: 12, alignItems: 'center', justifyContent: 'center', paddingHorizontal: 8 },
  ribbonName: { fontSize: 11, fontWeight: '900' },
  tag: { flexDirection: 'row', alignItems: 'center', gap: 4, alignSelf: 'flex-start', borderRadius: 999, paddingHorizontal: 8, paddingVertical: 2, borderWidth: 1, backgroundColor: 'rgba(0,0,0,0.22)' },
  tagText: { color: LEVEL_TEXT.primary, fontSize: 13, fontWeight: '800' },
  lvBig: { color: LEVEL_TEXT.primary, fontSize: 21, fontWeight: '900' },
  namePill: { borderRadius: 999, paddingHorizontal: 9, paddingVertical: 2 },
  namePillText: { fontSize: 13, fontWeight: '900' },
  xpLine: { color: LEVEL_TEXT.secondary, fontSize: 13 },
  track: { flex: 1, height: 9, borderRadius: 5, backgroundColor: 'rgba(0,0,0,0.3)', overflow: 'hidden' },
  fill: { height: 9, borderRadius: 5 },
  pct: { color: LEVEL_TEXT.primary, fontSize: 13, fontWeight: '900', minWidth: 34, textAlign: 'right' },
  cardDim: { color: LEVEL_TEXT.secondary, fontSize: 13 },
  arrow: { position: 'absolute', top: '50%', marginTop: -20, width: 40, height: 40, borderRadius: 20, alignItems: 'center', justifyContent: 'center', borderWidth: 1, backgroundColor: 'rgba(0,0,0,0.35)' },
  stats: { flexDirection: 'row', gap: 6, paddingHorizontal: 14 },
  stat: { flex: 1, alignItems: 'center', gap: 1, paddingVertical: 8, borderRadius: 14, borderWidth: 1 },
  statValue: { color: LEVEL_TEXT.primary, fontSize: 18, fontWeight: '900' },
  statLabel: { color: LEVEL_TEXT.secondary, fontSize: 13, fontWeight: '700' },
  staffNote: { color: LEVEL_TEXT.secondary, fontSize: 13, textAlign: 'center', paddingHorizontal: 14, marginTop: -4 },
  headRow: { flexDirection: 'row', alignItems: 'center', gap: 10, paddingHorizontal: 20 },
  headLine: { flex: 1, height: 1 },
  headText: { color: LEVEL_TEXT.primary, fontSize: 14, fontWeight: '900', letterSpacing: 0.5 },
  cell: { width: CELL, alignItems: 'center', paddingVertical: 4, borderRadius: 12, borderWidth: 1.5, borderColor: 'transparent' },
  cellArt: { width: 36, height: 36 },
  cellNo: { color: LEVEL_TEXT.secondary, fontSize: 13, fontWeight: '700', marginTop: 1 },
  cellHere: { position: 'absolute', top: 1, right: 3, width: 13, height: 13, borderRadius: 7, alignItems: 'center', justifyContent: 'center' },
  under: { gap: 12, flexGrow: 1 },
  cols: { gap: 20, paddingHorizontal: 14, marginTop: 8 },
  panel: { borderRadius: 18, borderWidth: 1, padding: 11, paddingTop: 20, marginTop: 6 },
  ribbonHead: { position: 'absolute', top: -12, left: 10, right: 10, flexDirection: 'row', alignItems: 'center', gap: 5, borderRadius: 12, paddingHorizontal: 10, paddingVertical: 4, overflow: 'hidden', borderWidth: 1 },
  ribbonText: { color: LEVEL_TEXT.primary, fontSize: 14, fontWeight: '900', flexShrink: 1 },
  panelText: { color: LEVEL_TEXT.secondary, fontSize: 14, lineHeight: 20 },
  perk: { flexDirection: 'row', alignItems: 'flex-start', gap: 6 },
  perkText: { color: LEVEL_TEXT.primary, fontSize: 14, lineHeight: 19, flex: 1 },
  perkAt: { fontSize: 13, fontWeight: '800' },
  facts: { flexDirection: 'row', flexWrap: 'wrap', gap: 6, marginTop: 4 },
  fact: { flexDirection: 'row', alignItems: 'center', gap: 5, borderRadius: 999, paddingHorizontal: 10, paddingVertical: 5, borderWidth: 1 },
  factText: { color: LEVEL_TEXT.primary, fontSize: 13, fontWeight: '800' },
});
