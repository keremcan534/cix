// Çift Sıralaması (spec §12–§15; docs/ILISKI_SISTEMI_PLAN.md, Faz 3): Haftalık, Aylık, Tüm Zamanlar, Yükselen and En
// Uzun, all from the server's records (server/api/relationship-ranks.mjs). The first three on a podium (gold, silver,
// bronze: two photos, the heart and its level, the score), then each couple with its place, the heart, the score and
// its move since today began; our own place stays at the bottom (or why it isn't shown). The weekly and monthly score
// is explained with our own parts. The place is not the Kalp Seviyesi: the level stands beside the heart, the place in
// its own number. Hearts stand still in the list (spec §14). Live mode only. Design (owners, 3 Dec 2026): one dark rose
// stage top to bottom in both schemes; each board has its own light (BOARD_LOOK), the first three stand on a lit podium.
import Ionicons from '@expo/vector-icons/Ionicons';
import { LinearGradient } from 'expo-linear-gradient';
import { useIsFocused } from 'expo-router';
import { router } from '@/lib/router';
import { StatusBar } from 'expo-status-bar';
import { useCallback, useEffect, useState } from 'react';
import { ActivityIndicator, FlatList, Image, Pressable, RefreshControl, ScrollView, StyleSheet, View } from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';

import { KalpHeart } from '@/components/kalp-heart';
import { Sheet } from '@/components/relationship';
import { LoadError } from '@/components/load-error';
import { Text } from '@/components/text';
import { Avatar, Header } from '@/components/ui';
import { message } from '@/lib/live';
import { liveRelationshipFor, loadRankings } from '@/lib/live/relationships';
import { RANK_PARTS, RANK_TABS, rankChangeText, rankScoreText, type RankBoard, type RankPage, type RankRow } from '@/lib/relationship-view';
import { useApp } from '@/store';
import { ThemeScope, makeStyles, useTheme } from '@/theme';

type Icon = keyof typeof Ionicons.glyphMap;
/** Each board's light: the stage's glow, its accent and the sign beside its name. No purple (the palette's rule). */
const BOARD_LOOK: Record<RankBoard, { accent: string; ink: string; stage: readonly [string, string, string]; icon: Icon }> = {
  week: { accent: '#FF7AB5', ink: '#2A0A18', stage: ['#8A0F55', '#4A0D36', '#1C0A18'], icon: 'calendar' },
  month: { accent: '#F6BD60', ink: '#2B1A00', stage: ['#8A4A12', '#4D1F2A', '#1C0A18'], icon: 'moon' },
  all: { accent: '#8FD3FF', ink: '#06223A', stage: ['#1B4E7A', '#3A1740', '#1C0A18'], icon: 'infinite' },
  rising: { accent: '#FF9A52', ink: '#2E1200', stage: ['#A6361C', '#581432', '#1C0A18'], icon: 'trending-up' },
  long: { accent: '#6FE0CF', ink: '#04261F', stage: ['#12615E', '#3A1436', '#1C0A18'], icon: 'hourglass' },
};
/** The three places: ring, pedestal (lit top to dark foot), the crown over the couple. */
const PLACE: Record<number, { ring: string; glow: string; ped: readonly [string, string, string]; label: string; crown: number; ratio: number }> = {
  1: { ring: '#FFD36B', glow: 'rgba(255,200,90,0.55)', ped: ['#FFD97A', '#B9750C', '#3A2204'], label: 'Birinci', crown: require('../../../assets/banners/podyum/tac-altin.webp'), ratio: 100 / 44 },
  2: { ring: '#D8DEE6', glow: 'rgba(200,215,235,0.35)', ped: ['#D5DDE8', '#6B7A90', '#222B38'], label: 'İkinci', crown: require('../../../assets/banners/podyum/tac-gumus.webp'), ratio: 77 / 32 },
  3: { ring: '#E9A27A', glow: 'rgba(230,150,110,0.35)', ped: ['#E9A97F', '#8F4A22', '#33170A'], label: 'Üçüncü', crown: require('../../../assets/banners/podyum/tac-bronz.webp'), ratio: 67 / 31 },
};
const LAUREL = require('../../../assets/banners/podyum/defne-sol.webp');
const monthTr = (d: string) => new Date(`${d}T12:00:00Z`).toLocaleDateString('tr-TR', { month: 'long', year: 'numeric' });
const dayTr = (d: string) => new Date(`${d}T12:00:00Z`).toLocaleDateString('tr-TR', { day: 'numeric', month: 'long' });
/** "23 Kasım – 29 Kasım" or "Kasım 2026". */
function periodText(p: RankPage) {
  if (!p.period) return null;
  if (p.board === 'month') return monthTr(p.period.start);
  const last = new Date(Date.parse(`${p.period.end}T12:00:00Z`) - 86_400_000).toISOString().slice(0, 10);
  return `${dayTr(p.period.start)} – ${dayTr(last)}`;
}

/** "3 gün 4 sa kaldı": until this week or month closes (its end is a Turkish day's start); null for the other boards. */
function leftText(p: RankPage, now = Date.now()) {
  if (!p.period) return null;
  const ms = Date.parse(`${p.period.end}T00:00:00+03:00`) - now;
  if (!Number.isFinite(ms) || ms <= 0) return null;
  const h = Math.floor(ms / 3_600_000);
  return h >= 24 ? `${Math.floor(h / 24)} gün ${h % 24} sa kaldı` : h > 0 ? `${h} sa kaldı` : 'son 1 saat';
}

export default function CoupleRankings() {
  const focused = useIsFocused();
  return (
    <ThemeScope scheme="dark">
      {focused && <StatusBar style="light" />}
      <Board />
    </ThemeScope>
  );
}

function Board() {
  const styles = useStyles();
  const { colors } = useTheme();
  // Read again once the account is known (a cold start opens here before the session has loaded).
  const { me } = useApp();
  const on = liveRelationshipFor('me');
  const [board, setBoard] = useState<RankBoard>('week');
  const [page, setPage] = useState<RankPage | null>(null);
  // The board that couldn't be read, and why: another tab starts without it.
  const [error, setError] = useState<{ board: RankBoard; text: string } | null>(null);
  const [more, setMore] = useState(false);
  const [how, setHow] = useState(false);
  const [tick, setTick] = useState(0);
  const reload = useCallback(() => setTick((n) => n + 1), []);

  useEffect(() => {
    if (!on) return;
    let alive = true;
    loadRankings(board)
      .then((p) => alive && (setPage(p), setError(null)))
      .catch((e) => alive && setError({ board, text: message(e) })); // a board already shown stays
    return () => {
      alive = false;
    };
  }, [on, board, tick, me.id]);

  const shown = page?.board === board ? page : null;
  const loadMore = async () => {
    if (!shown || shown.next === null || more) return;
    setMore(true);
    try {
      const p = await loadRankings(board, shown.next);
      setPage((cur) => (cur && cur.board === board ? { ...cur, rows: [...cur.rows, ...p.rows.filter((r) => !cur.rows.some((x) => x.id === r.id))], next: p.next } : cur));
    } catch {
      // The next page waits for another scroll.
    } finally {
      setMore(false);
    }
  };
  const tab = RANK_TABS.find((t) => t.key === board)!;
  const top = shown?.rows.filter((r) => r.rank <= 3) ?? [];
  const rest = shown?.rows.filter((r) => r.rank > 3) ?? [];
  const mine = shown?.mine ?? null;

  const look = BOARD_LOOK[board];
  const best = shown?.rows[0]?.score ?? 0;
  const left = shown ? leftText(shown) : null;

  return (
    <View style={styles.screen}>
      <LinearGradient colors={look.stage} locations={[0, 0.42, 0.8]} style={StyleSheet.absoluteFill} />
      <SafeAreaView style={{ flex: 1 }} edges={['top', 'bottom']}>
        <Header
          title="Çiftler Sıralaması"
          right={
            <Pressable onPress={() => setHow(true)} hitSlop={10} accessibilityRole="button" accessibilityLabel="Puan nasıl hesaplanır">
              <Ionicons name="information-circle-outline" size={24} color={colors.text} />
            </Pressable>
          }
        />
        <ScrollView horizontal showsHorizontalScrollIndicator={false} style={{ flexGrow: 0 }} contentContainerStyle={styles.tabs}>
          {RANK_TABS.map((t) => {
            const sel = t.key === board;
            const l = BOARD_LOOK[t.key];
            return (
              <Pressable key={t.key} onPress={() => setBoard(t.key)} hitSlop={{ top: 4, bottom: 4 }} style={[styles.tab, sel && { backgroundColor: l.accent, borderColor: l.accent }]} accessibilityRole="tab" accessibilityState={{ selected: sel }}>
                <Ionicons name={l.icon} size={15} color={sel ? l.ink : l.accent} />
                <Text style={[styles.tabText, sel && { color: l.ink }]}>{t.label}</Text>
              </Pressable>
            );
          })}
        </ScrollView>
        {!on ? (
          <View style={styles.empty}>
            <Text style={styles.dim}>Sıralama için hesabınla giriş yapmalısın.</Text>
          </View>
        ) : !shown ? (
          <View style={styles.empty}>{error?.board === board ? <LoadError text={error.text} onRetry={() => (setError(null), reload())} /> : <ActivityIndicator color={look.accent} />}</View>
        ) : (
          <FlatList
            data={rest}
            keyExtractor={(r) => String(r.id)}
            contentContainerStyle={styles.body}
            onEndReached={() => void loadMore()}
            onEndReachedThreshold={0.4}
            refreshControl={<RefreshControl refreshing={false} onRefresh={reload} tintColor={colors.textDim} />}
            ListHeaderComponent={
              <View style={{ gap: 12 }}>
                {(periodText(shown) || left) && (
                  <View style={styles.periodRow}>
                    {periodText(shown) && <Text style={styles.period}>{periodText(shown)}</Text>}
                    {left && (
                      <View style={[styles.left, { borderColor: `${look.accent}66` }]}>
                        <Ionicons name="time-outline" size={14} color={look.accent} />
                        <Text style={[styles.leftText, { color: look.accent }]}>{left}</Text>
                      </View>
                    )}
                  </View>
                )}
                {top.length > 0 ? <Podium rows={top} board={board} mineId={mine?.id ?? null} /> : <EmptyBoard board={board} />}
                <Text style={styles.how}>{tab.how}</Text>
                {shown.last && shown.last.rows.length > 0 && (
                  <View style={styles.last}>
                    <Text style={styles.lastTitle}>
                      {board === 'week'
                        ? `Son kapanan hafta · ${dayTr(shown.last.start)} – ${dayTr(new Date(Date.parse(`${shown.last.start}T12:00:00Z`) + 6 * 86_400_000).toISOString().slice(0, 10))}`
                        : `Son kapanan ay · ${monthTr(shown.last.start)}`}
                    </Text>
                    {shown.last.rows.slice(0, 3).map((r) => (
                      <View key={r.id} style={styles.lastRow}>
                        <View style={[styles.lastDot, { backgroundColor: PLACE[r.rank]?.ring ?? look.accent }]} />
                        <Text style={[styles.small, { flex: 1 }]} numberOfLines={1}>
                          {r.a.name} & {r.b.name}
                          {r.title ? ` · ${r.title}` : ''}
                        </Text>
                      </View>
                    ))}
                  </View>
                )}
                {rest.length > 0 && <View style={{ height: 2 }} />}
              </View>
            }
            renderItem={({ item }) => <Row r={item} board={board} best={best} mine={item.id === mine?.id} />}
            ListFooterComponent={more ? <ActivityIndicator color={look.accent} style={{ marginVertical: 12 }} /> : undefined}
          />
        )}
        {shown && mine && <MineBar page={shown} onHow={() => setHow(true)} />}
        <HowSheet visible={how} onClose={() => setHow(false)} page={shown} />
      </SafeAreaView>
    </View>
  );
}

const openCouple = (r: RankRow, mine: boolean) => (mine ? router.push('/iliski') : router.push(`/kullanici/${r.a.id}`));

function Pair({ r, size, ring }: { r: RankRow; size: number; ring: string }) {
  const face = (p: RankRow['a'], over: boolean) => (
    <View style={[styles0.face, { borderColor: ring, borderRadius: size, marginLeft: over ? -size * 0.26 : 0 }]}>
      <Avatar uri={p.avatarUrl ?? undefined} size={size} name={p.name} />
    </View>
  );
  return (
    <View style={styles0.pair}>
      {face(r.a, false)}
      {face(r.b, true)}
    </View>
  );
}

function HeartLv({ level, size }: { level: number | null; size: number }) {
  const styles = useStyles();
  return (
    <View style={styles.heartLv}>
      <KalpHeart level={level ?? 1} size={size} small still />
      {level !== null && <Text style={styles.lvText}>Lv.{level}</Text>}
    </View>
  );
}

/** Second, first, third: each couple over its pedestal, the first higher, under a golden light. An empty place stays open. */
function Podium({ rows, board, mineId }: { rows: RankRow[]; board: RankBoard; mineId: number | null }) {
  const styles = useStyles();
  return (
    <View style={styles.podium}>
      {[2, 1, 3].map((n) => {
        const r = rows.find((x) => x.rank === n) ?? null;
        const p = PLACE[n];
        const first = n === 1;
        const ped = first ? 92 : n === 2 ? 70 : 56;
        const size = first ? 50 : 38;
        const crownW = first ? 44 : 30;
        return (
          <Pressable
            key={n}
            disabled={!r}
            onPress={() => r && openCouple(r, r.id === mineId)}
            style={({ pressed }) => [styles.place, first && { flex: 1.25 }, pressed && { opacity: 0.85 }]}
            accessibilityRole="button"
            accessibilityLabel={r ? `${p.label}: ${r.a.name} ve ${r.b.name}, ${rankScoreText(board, r.score)}` : `${p.label} sıra boş`}
          >
            {r ? (
              <>
                <Image source={p.crown} style={{ width: crownW, height: crownW / p.ratio, marginBottom: -4, zIndex: 2 }} resizeMode="contain" />
                <View style={styles.stand}>
                  {first && <Image source={LAUREL} style={[styles.laurel, { left: -20 }]} resizeMode="contain" />}
                  {first && <Image source={LAUREL} style={[styles.laurel, { right: -20, transform: [{ scaleX: -1 }] }]} resizeMode="contain" />}
                  <View style={{ borderRadius: 99, boxShadow: `0 0 ${first ? 26 : 14}px ${p.glow}` }}>
                    <Pair r={r} size={size} ring={p.ring} />
                  </View>
                  <View style={styles.standHeart}>
                    <HeartLv level={r.level} size={first ? 30 : 24} />
                  </View>
                </View>
                <Text style={[styles.podName, r.id === mineId && { color: p.ring }]} numberOfLines={2}>
                  {r.a.name} & {r.b.name}
                </Text>
              </>
            ) : (
              <View style={[styles.open, { borderColor: `${p.ring}66` }]}>
                <Ionicons name="heart-outline" size={20} color={p.ring} />
              </View>
            )}
            <LinearGradient colors={p.ped} locations={[0, 0.35, 1]} style={[styles.ped, { height: ped }]}>
              <View style={[styles.pedLip, { backgroundColor: p.ring }]} />
              <Text style={styles.pedRank}>{n}</Text>
              {r && (
                <Text style={styles.podScore} numberOfLines={1} adjustsFontSizeToFit minimumFontScale={0.75}>
                  {rankScoreText(board, r.score)}
                </Text>
              )}
            </LinearGradient>
          </Pressable>
        );
      })}
    </View>
  );
}

/** A couple under the podium; the thin line is its score beside the first couple's. */
function Row({ r, board, best, mine }: { r: RankRow; board: RankBoard; best: number; mine: boolean }) {
  const styles = useStyles();
  const { colors } = useTheme();
  const look = BOARD_LOOK[board];
  const ch = rankChangeText(r.change);
  const tone = r.change === null ? look.accent : r.change > 0 ? colors.green : r.change < 0 ? '#FF8A8F' : colors.textDim;
  const share = best > 0 ? Math.max(3, Math.min(100, Math.round((r.score * 100) / best))) : 0;
  return (
    <Pressable onPress={() => openCouple(r, mine)} style={({ pressed }) => [styles.row, mine && { borderColor: look.accent }, pressed && { opacity: 0.85 }]} accessibilityRole="button" accessibilityLabel={`${r.rank}. ${r.a.name} ve ${r.b.name}, ${rankScoreText(board, r.score)}`}>
      <Text style={styles.rank}>{r.rank}</Text>
      <Pair r={r} size={34} ring="rgba(255,255,255,0.35)" />
      <View style={{ flex: 1, gap: 2 }}>
        <Text style={styles.rowName} numberOfLines={1}>
          {r.a.name} & {r.b.name}
        </Text>
        <Text style={styles.small}>{rankScoreText(board, r.score)}</Text>
        <View style={styles.bar}>
          <View style={[styles.barFill, { width: `${share}%`, backgroundColor: look.accent }]} />
        </View>
      </View>
      <HeartLv level={r.level} size={22} />
      <View style={[styles.change, { backgroundColor: `${tone}26` }]}>
        <Text style={[styles.changeText, { color: tone }]}>{ch}</Text>
      </View>
    </Pressable>
  );
}

function EmptyBoard({ board }: { board: RankBoard }) {
  const styles = useStyles();
  return (
    <View style={styles.emptyCard}>
      <KalpHeart level={1} size={56} small still />
      <Text style={styles.cardTitle}>{board === 'week' ? 'Bu hafta henüz kimse yok' : board === 'month' ? 'Bu ay henüz kimse yok' : 'Henüz kimse yok'}</Text>
      <Text style={[styles.small, { textAlign: 'center' }]}>Birlikte vakit geçirin, ilk sıraya siz yerleşin. Sıralama para harcamadan da yükselir.</Text>
    </View>
  );
}

function MineBar({ page, onHow }: { page: RankPage; onHow: () => void }) {
  const styles = useStyles();
  const m = page.mine!;
  const look = BOARD_LOOK[page.board];
  const text = m.hidden
    ? 'İlişkiniz sıralamada görünmüyor (İlişki ayarları › Sıralamada görün).'
    : m.rank === null
      ? page.board === 'week' || page.board === 'month'
        ? 'Bu dönemde henüz puanınız yok.'
        : 'Henüz sıralamada değilsiniz.'
      : `Sıranız: ${m.rank}. · ${rankScoreText(page.board, m.score)}`;
  return (
    <Pressable onPress={m.hidden ? () => router.push('/iliski/ayarlar') : onHow} style={({ pressed }) => [styles.mineBar, { borderColor: look.accent }, pressed && { opacity: 0.9 }]} accessibilityRole="button">
      <Ionicons name="heart" size={18} color={look.accent} />
      <Text style={styles.mineText} numberOfLines={2}>
        {text}
      </Text>
      {!m.hidden && m.rank !== null && <Text style={styles.mineChange}>{rankChangeText(m.change)}</Text>}
      <Ionicons name="chevron-forward" size={16} color="#FFD3E8" />
    </Pressable>
  );
}

/** How the score is made: the weekly parts with their top, our own parts for this period. */
function HowSheet({ visible, onClose, page }: { visible: boolean; onClose: () => void; page: RankPage | null }) {
  const styles = useStyles();
  const periodic = page && (page.board === 'week' || page.board === 'month');
  return (
    <Sheet visible={visible} onClose={onClose}>
      <ScrollView contentContainerStyle={{ gap: 8, paddingBottom: 12 }}>
        <Text style={styles.cardTitle}>Puan nasıl hesaplanır?</Text>
        <Text style={styles.small}>
          Sıralama yalnız hediyeye dayanmaz. Haftalık ve aylık puan 100 üzerindendir; hediye en çok 15 puan getirir (haftada 30.000 jeton, fazlası puan getirmez). Kalp Seviyesi ile sıra ayrı şeylerdir.
        </Text>
        {RANK_PARTS.map((p) => (
          <View key={p.key} style={styles.partRow}>
            <Text style={styles.partLabel}>{p.label}</Text>
            {periodic && page?.mine?.parts ? <Text style={styles.partMine}>{(page.mine.parts[p.key] ?? 0).toLocaleString('tr-TR', { maximumFractionDigits: 1 })}</Text> : null}
            <Text style={styles.partMax}>/ {page?.weights?.[p.key] ?? '–'}</Text>
          </View>
        ))}
        <Text style={styles.small}>
          Eşitlikte: hediye dışındaki puanı yüksek olan, sonra daha çok karşılıklı aktif günü olan, sonra daha çok ortak görevi olan önde. Sıralamada yalnız iki partnerin de “Sıralamada görün” dediği ilişkiler görünür; biten ilişki çıkar. Haftalık ilk 10 ve aylık ilk 3 çift rozet kazanır (yalnız görünüş; jeton ya da elmas değil).
        </Text>
      </ScrollView>
    </Sheet>
  );
}

const styles0 = StyleSheet.create({
  pair: { flexDirection: 'row', justifyContent: 'center' },
  face: { borderWidth: 2, backgroundColor: '#1C0A18' },
});
// The whole screen is the dark rose stage in both schemes (ThemeScope dark): light words, glass rows.
const useStyles = makeStyles(({ colors, ink }) => ({
  screen: { flex: 1, backgroundColor: '#1C0A18' },
  tabs: { gap: 8, paddingHorizontal: 16, paddingVertical: 8 },
  tab: { flexDirection: 'row', alignItems: 'center', gap: 6, borderRadius: 999, paddingHorizontal: 14, paddingVertical: 8, borderWidth: 1, borderColor: 'rgba(255,255,255,0.14)', backgroundColor: 'rgba(0,0,0,0.25)' },
  tabText: { color: '#FFFFFF', fontWeight: '700', fontSize: 13.5 },
  body: { padding: 16, paddingTop: 4, gap: 8, paddingBottom: 90 },
  empty: { flex: 1, alignItems: 'center', justifyContent: 'center', padding: 32 },
  dim: { color: colors.textDim, fontSize: 13, textAlign: 'center' },
  periodRow: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', gap: 8 },
  period: { color: '#FFFFFF', fontSize: 13.5, fontWeight: '800', flexShrink: 1 },
  left: { flexDirection: 'row', alignItems: 'center', gap: 5, borderRadius: 999, borderWidth: 1, paddingHorizontal: 10, paddingVertical: 4, backgroundColor: 'rgba(0,0,0,0.25)' },
  leftText: { fontSize: 12.5, fontWeight: '800' },
  how: { color: 'rgba(255,255,255,0.72)', fontSize: 12.5, lineHeight: 17 },
  podium: { flexDirection: 'row', alignItems: 'flex-end', marginTop: 6 },
  place: { flex: 1, alignItems: 'center', justifyContent: 'flex-end' },
  stand: { alignItems: 'center' },
  standHeart: { marginTop: -8 },
  laurel: { position: 'absolute', top: -2, width: 21, height: 21 / (50 / 138) },
  open: { width: 46, height: 46, borderRadius: 23, borderWidth: 1.5, borderStyle: 'dashed', alignItems: 'center', justifyContent: 'center', marginBottom: 12, backgroundColor: 'rgba(0,0,0,0.2)' },
  ped: { alignSelf: 'stretch', marginHorizontal: 2, alignItems: 'center', justifyContent: 'center', borderTopLeftRadius: 12, borderTopRightRadius: 12, overflow: 'hidden', paddingHorizontal: 6 },
  pedLip: { position: 'absolute', left: 0, right: 0, top: 0, height: 4, opacity: 0.95 },
  pedRank: { color: '#FFFFFF', fontWeight: '900', fontSize: 22, textShadowColor: 'rgba(0,0,0,0.6)', textShadowOffset: { width: 0, height: 1 }, textShadowRadius: 4 },
  heartLv: { alignItems: 'center' },
  lvText: { color: '#FFD3E8', fontWeight: '800', fontSize: 11, marginTop: -2 },
  podName: { color: '#FFFFFF', fontWeight: '800', fontSize: 12.5, textAlign: 'center', marginVertical: 6, paddingHorizontal: 4 },
  podScore: { color: '#FFFFFF', fontWeight: '900', fontSize: 13, textShadowColor: 'rgba(0,0,0,0.7)', textShadowOffset: { width: 0, height: 1 }, textShadowRadius: 3 },
  last: { backgroundColor: 'rgba(255,255,255,0.07)', borderRadius: 16, padding: 12, gap: 4 },
  lastTitle: { color: '#FFFFFF', fontWeight: '800', fontSize: 13.5, marginBottom: 2 },
  lastRow: { flexDirection: 'row', alignItems: 'center', gap: 8 },
  lastDot: { width: 8, height: 8, borderRadius: 4 },
  row: { flexDirection: 'row', alignItems: 'center', gap: 10, backgroundColor: 'rgba(255,255,255,0.08)', borderRadius: 18, borderWidth: 1, borderColor: 'rgba(255,255,255,0.08)', paddingVertical: 10, paddingHorizontal: 12 },
  rank: { color: '#FFFFFF', fontWeight: '900', fontSize: 15, width: 26, textAlign: 'center' },
  rowName: { color: '#FFFFFF', fontWeight: '700', fontSize: 14 },
  bar: { height: 3, borderRadius: 2, marginTop: 3, backgroundColor: 'rgba(255,255,255,0.12)', overflow: 'hidden' },
  barFill: { height: 3, borderRadius: 2 },
  change: { minWidth: 38, borderRadius: 999, paddingHorizontal: 6, paddingVertical: 3, alignItems: 'center' },
  changeText: { fontWeight: '800', fontSize: 12 },
  small: { color: 'rgba(255,255,255,0.74)', fontSize: 12.5, lineHeight: 17 },
  emptyCard: { backgroundColor: 'rgba(255,255,255,0.07)', borderRadius: 18, padding: 18, alignItems: 'center', gap: 6 },
  cardTitle: { color: colors.text, fontWeight: '800', fontSize: 15.5 },
  mineBar: { position: 'absolute', left: 12, right: 12, bottom: 12, flexDirection: 'row', alignItems: 'center', gap: 10, backgroundColor: '#3A0F2C', borderRadius: 16, paddingHorizontal: 14, paddingVertical: 12, borderWidth: 1 },
  mineText: { flex: 1, color: '#FFFFFF', fontWeight: '700', fontSize: 13.5 },
  mineChange: { color: '#B9E8FF', fontWeight: '800', fontSize: 12.5 },
  partRow: { flexDirection: 'row', alignItems: 'center', gap: 8, paddingVertical: 6, borderTopWidth: 1, borderTopColor: ink(0.07) },
  partLabel: { flex: 1, color: colors.text, fontSize: 13.5, fontWeight: '600' },
  partMine: { color: colors.primaryText, fontWeight: '800', fontSize: 13.5 },
  partMax: { color: colors.textDim, fontSize: 13, fontWeight: '700', width: 36, textAlign: 'right' },
}));
