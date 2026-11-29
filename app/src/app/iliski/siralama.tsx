// Çift Sıralaması (spec §12–§15; docs/ILISKI_SISTEMI_PLAN.md, Faz 3): Haftalık, Aylık, Tüm Zamanlar, Yükselen and En
// Uzun, all from the server's records (server/api/relationship-ranks.mjs). The first three on a podium (gold, silver,
// bronze: two photos, the heart and its level, the score), then each couple with its place, the heart, the score and
// its move since today began; our own place stays at the bottom (or why it isn't shown). The weekly and monthly score
// is explained with our own parts. The place is not the Kalp Seviyesi: the level stands beside the heart, the place in
// its own number. Hearts stand still in the list (spec §14). Live mode only.
import Ionicons from '@expo/vector-icons/Ionicons';
import { LinearGradient } from 'expo-linear-gradient';
import { router } from 'expo-router';
import { useCallback, useEffect, useState } from 'react';
import { ActivityIndicator, FlatList, Pressable, RefreshControl, ScrollView, View } from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';

import { KalpHeart } from '@/components/kalp-heart';
import { Sheet } from '@/components/relationship';
import { Text } from '@/components/text';
import { Avatar, Header, Screen } from '@/components/ui';
import { message } from '@/lib/live';
import { liveRelationshipFor, loadRankings } from '@/lib/live/relationships';
import { RANK_PARTS, RANK_TABS, rankChangeText, rankScoreText, type RankBoard, type RankPage, type RankRow } from '@/lib/relationship-view';
import { useApp } from '@/store';
import { makeStyles, useTheme } from '@/theme';

const MEDAL: Record<number, { colors: readonly [string, string]; ink: string; icon: keyof typeof Ionicons.glyphMap; label: string }> = {
  1: { colors: ['#FFE08A', '#E7A93A'], ink: '#4A2C00', icon: 'trophy', label: 'Birinci' },
  2: { colors: ['#F1F4F8', '#A9B4C2'], ink: '#26303C', icon: 'medal', label: 'İkinci' },
  3: { colors: ['#F6C8A0', '#B86B3C'], ink: '#3D1E08', icon: 'medal', label: 'Üçüncü' },
};
const monthTr = (d: string) => new Date(`${d}T12:00:00Z`).toLocaleDateString('tr-TR', { month: 'long', year: 'numeric' });
const dayTr = (d: string) => new Date(`${d}T12:00:00Z`).toLocaleDateString('tr-TR', { day: 'numeric', month: 'long' });
/** "23 Kasım – 29 Kasım" or "Kasım 2026". */
function periodText(p: RankPage) {
  if (!p.period) return null;
  if (p.board === 'month') return monthTr(p.period.start);
  const last = new Date(Date.parse(`${p.period.end}T12:00:00Z`) - 86_400_000).toISOString().slice(0, 10);
  return `${dayTr(p.period.start)} – ${dayTr(last)}`;
}

export default function CoupleRankings() {
  const styles = useStyles();
  const { colors } = useTheme();
  // Read again once the account is known (a cold start opens here before the session has loaded).
  const { me } = useApp();
  const on = liveRelationshipFor('me');
  const [board, setBoard] = useState<RankBoard>('week');
  const [page, setPage] = useState<RankPage | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [more, setMore] = useState(false);
  const [how, setHow] = useState(false);
  const [tick, setTick] = useState(0);
  const reload = useCallback(() => setTick((n) => n + 1), []);

  useEffect(() => {
    if (!on) return;
    let alive = true;
    loadRankings(board)
      .then((p) => alive && (setPage(p), setError(null)))
      .catch((e) => alive && (setPage(null), setError(message(e))));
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

  return (
    <Screen>
      <SafeAreaView style={{ flex: 1 }} edges={['top', 'bottom']}>
        <Header
          title="Çift Sıralaması"
          right={
            <Pressable onPress={() => setHow(true)} hitSlop={10} accessibilityRole="button" accessibilityLabel="Puan nasıl hesaplanır">
              <Ionicons name="information-circle-outline" size={24} color={colors.text} />
            </Pressable>
          }
        />
        <ScrollView horizontal showsHorizontalScrollIndicator={false} style={{ flexGrow: 0 }} contentContainerStyle={styles.tabs}>
          {RANK_TABS.map((t) => {
            const sel = t.key === board;
            return (
              <Pressable key={t.key} onPress={() => setBoard(t.key)} style={[styles.tab, sel && styles.tabOn]} accessibilityRole="tab" accessibilityState={{ selected: sel }}>
                <Text style={[styles.tabText, sel && styles.tabTextOn]}>{t.label}</Text>
              </Pressable>
            );
          })}
        </ScrollView>
        {!on ? (
          <View style={styles.empty}>
            <Text style={styles.dim}>Sıralama için hesabınla giriş yapmalısın.</Text>
          </View>
        ) : !shown ? (
          <View style={styles.empty}>{error ? <Text style={styles.dim}>{error}</Text> : <ActivityIndicator color={colors.textDim} />}</View>
        ) : (
          <FlatList
            data={rest}
            keyExtractor={(r) => String(r.id)}
            contentContainerStyle={styles.body}
            onEndReached={() => void loadMore()}
            onEndReachedThreshold={0.4}
            refreshControl={<RefreshControl refreshing={false} onRefresh={reload} tintColor={colors.textDim} />}
            ListHeaderComponent={
              <View style={{ gap: 10 }}>
                <Text style={styles.how}>
                  {periodText(shown) ? `${periodText(shown)} · ` : ''}
                  {tab.how}
                </Text>
                {top.length > 0 ? <Podium rows={top} board={board} mineId={mine?.id ?? null} /> : <EmptyBoard board={board} />}
                {shown.last && shown.last.rows.length > 0 && (
                  <View style={styles.last}>
                    <Text style={styles.lastTitle}>
                      {board === 'week'
                        ? `Son kapanan hafta · ${dayTr(shown.last.start)} – ${dayTr(new Date(Date.parse(`${shown.last.start}T12:00:00Z`) + 6 * 86_400_000).toISOString().slice(0, 10))}`
                        : `Son kapanan ay · ${monthTr(shown.last.start)}`}
                    </Text>
                    {shown.last.rows.slice(0, 3).map((r) => (
                      <Text key={r.id} style={styles.small} numberOfLines={1}>
                        {r.rank}. {r.a.name} & {r.b.name}
                        {r.title ? ` · ${r.title}` : ''}
                      </Text>
                    ))}
                  </View>
                )}
              </View>
            }
            renderItem={({ item }) => <Row r={item} board={board} mine={item.id === mine?.id} />}
            ListFooterComponent={more ? <ActivityIndicator color={colors.textDim} style={{ marginVertical: 12 }} /> : undefined}
          />
        )}
        {shown && mine && <MineBar page={shown} onHow={() => setHow(true)} />}
        <HowSheet visible={how} onClose={() => setHow(false)} page={shown} />
      </SafeAreaView>
    </Screen>
  );
}

const openCouple = (r: RankRow, mine: boolean) => (mine ? router.push('/iliski') : router.push(`/kullanici/${r.a.id}`));

function Pair({ r, size }: { r: RankRow; size: number }) {
  const styles = useStyles();
  return (
    <View style={[styles.pair, { width: size * 1.7 }]}>
      <Avatar uri={r.a.avatarUrl ?? undefined} size={size} name={r.a.name} />
      <View style={{ marginLeft: -size * 0.3 }}>
        <Avatar uri={r.b.avatarUrl ?? undefined} size={size} name={r.b.name} />
      </View>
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

function Podium({ rows, board, mineId }: { rows: RankRow[]; board: RankBoard; mineId: number | null }) {
  const styles = useStyles();
  const order = [2, 1, 3].map((n) => rows.find((r) => r.rank === n) ?? null);
  return (
    <View style={styles.podium}>
      {order.map((r, i) => {
        if (!r) return <View key={i} style={{ flex: 1 }} />;
        const m = MEDAL[r.rank];
        const first = r.rank === 1;
        return (
          <Pressable
            key={r.id}
            onPress={() => openCouple(r, r.id === mineId)}
            style={({ pressed }) => [{ flex: 1, marginTop: first ? 0 : 22 }, pressed && { opacity: 0.85 }]}
            accessibilityRole="button"
            accessibilityLabel={`${m.label}: ${r.a.name} ve ${r.b.name}, ${rankScoreText(board, r.score)}`}
          >
            <LinearGradient colors={m.colors} start={{ x: 0, y: 0 }} end={{ x: 0.6, y: 1 }} style={[styles.step, first && styles.stepFirst]}>
              <View style={styles.medal}>
                <Ionicons name={m.icon} size={first ? 22 : 17} color={m.ink} />
                <Text style={[styles.medalText, { color: m.ink }]}>{r.rank}</Text>
              </View>
              <Pair r={r} size={first ? 44 : 36} />
              <HeartLv level={r.level} size={first ? 30 : 24} />
              <Text style={[styles.podName, { color: m.ink }]} numberOfLines={2}>
                {r.a.name} & {r.b.name}
              </Text>
              <Text style={[styles.podScore, { color: m.ink }]}>{rankScoreText(board, r.score)}</Text>
            </LinearGradient>
          </Pressable>
        );
      })}
    </View>
  );
}

function Row({ r, board, mine }: { r: RankRow; board: RankBoard; mine: boolean }) {
  const styles = useStyles();
  const { colors } = useTheme();
  const ch = rankChangeText(r.change);
  return (
    <Pressable onPress={() => openCouple(r, mine)} style={({ pressed }) => [styles.row, mine && styles.rowMine, pressed && { opacity: 0.85 }]} accessibilityRole="button" accessibilityLabel={`${r.rank}. ${r.a.name} ve ${r.b.name}, ${rankScoreText(board, r.score)}`}>
      <Text style={styles.rank}>{r.rank}</Text>
      <Pair r={r} size={34} />
      <View style={{ flex: 1, gap: 2 }}>
        <Text style={styles.rowName} numberOfLines={1}>
          {r.a.name} & {r.b.name}
        </Text>
        <Text style={styles.small}>{rankScoreText(board, r.score)}</Text>
      </View>
      <HeartLv level={r.level} size={22} />
      <Text style={[styles.change, { color: r.change === null ? colors.primaryText : r.change > 0 ? colors.green : r.change < 0 ? '#E5484D' : colors.textDim }]}>{ch}</Text>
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
  const text = m.hidden
    ? 'İlişkiniz sıralamada görünmüyor (İlişki ayarları › Sıralamada görün).'
    : m.rank === null
      ? page.board === 'week' || page.board === 'month'
        ? 'Bu dönemde henüz puanınız yok.'
        : 'Henüz sıralamada değilsiniz.'
      : `Sıranız: ${m.rank}. · ${rankScoreText(page.board, m.score)}`;
  return (
    <Pressable onPress={m.hidden ? () => router.push('/iliski/ayarlar') : onHow} style={({ pressed }) => [styles.mineBar, pressed && { opacity: 0.9 }]} accessibilityRole="button">
      <Ionicons name="heart" size={18} color="#FF8FC0" />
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

const useStyles = makeStyles(({ colors, ink }) => ({
  tabs: { gap: 8, paddingHorizontal: 16, paddingVertical: 8 },
  tab: { borderRadius: 999, paddingHorizontal: 14, paddingVertical: 8, backgroundColor: ink(0.07) },
  tabOn: { backgroundColor: '#FF5FA2' },
  tabText: { color: colors.text, fontWeight: '700', fontSize: 13.5 },
  tabTextOn: { color: '#2A0A18' },
  body: { padding: 16, paddingTop: 4, gap: 8, paddingBottom: 90 },
  empty: { flex: 1, alignItems: 'center', justifyContent: 'center', padding: 32 },
  dim: { color: colors.textDim, fontSize: 13, textAlign: 'center' },
  how: { color: colors.textDim, fontSize: 12.5, lineHeight: 17 },
  podium: { flexDirection: 'row', gap: 8, alignItems: 'flex-start' },
  step: { borderRadius: 20, paddingVertical: 12, paddingHorizontal: 6, alignItems: 'center', gap: 6, minHeight: 186 },
  stepFirst: { minHeight: 208, borderWidth: 2, borderColor: 'rgba(255,255,255,0.7)' },
  medal: { flexDirection: 'row', alignItems: 'center', gap: 3 },
  medalText: { fontWeight: '900', fontSize: 16 },
  pair: { flexDirection: 'row', justifyContent: 'center' },
  heartLv: { alignItems: 'center' },
  lvText: { color: colors.primaryText, fontWeight: '800', fontSize: 11, marginTop: -2 },
  podName: { fontWeight: '800', fontSize: 12.5, textAlign: 'center' },
  podScore: { fontWeight: '900', fontSize: 13 },
  last: { backgroundColor: colors.card, borderRadius: 16, padding: 12, gap: 2 },
  lastTitle: { color: colors.text, fontWeight: '800', fontSize: 13.5, marginBottom: 2 },
  row: { flexDirection: 'row', alignItems: 'center', gap: 10, backgroundColor: colors.card, borderRadius: 16, paddingVertical: 10, paddingHorizontal: 12 },
  rowMine: { borderWidth: 1.5, borderColor: '#FF5FA2' },
  rank: { color: colors.text, fontWeight: '900', fontSize: 15, width: 26, textAlign: 'center' },
  rowName: { color: colors.text, fontWeight: '700', fontSize: 14 },
  change: { fontWeight: '800', fontSize: 12, width: 34, textAlign: 'right' },
  small: { color: colors.textDim, fontSize: 12.5, lineHeight: 17 },
  emptyCard: { backgroundColor: colors.card, borderRadius: 18, padding: 18, alignItems: 'center', gap: 6 },
  cardTitle: { color: colors.text, fontWeight: '800', fontSize: 15.5 },
  mineBar: { position: 'absolute', left: 12, right: 12, bottom: 12, flexDirection: 'row', alignItems: 'center', gap: 10, backgroundColor: '#5E1146', borderRadius: 16, paddingHorizontal: 14, paddingVertical: 12, borderWidth: 1, borderColor: 'rgba(255,143,192,0.4)' },
  mineText: { flex: 1, color: '#FFFFFF', fontWeight: '700', fontSize: 13.5 },
  mineChange: { color: '#B9E8FF', fontWeight: '800', fontSize: 12.5 },
  partRow: { flexDirection: 'row', alignItems: 'center', gap: 8, paddingVertical: 6, borderTopWidth: 1, borderTopColor: ink(0.07) },
  partLabel: { flex: 1, color: colors.text, fontSize: 13.5, fontWeight: '600' },
  partMine: { color: colors.primaryText, fontWeight: '800', fontSize: 13.5 },
  partMax: { color: colors.textDim, fontSize: 13, fontWeight: '700', width: 36, textAlign: 'right' },
}));
