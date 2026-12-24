// İlişki Merkezi › Puan geçmişi (docs/ILISKI_PUAN_KURALLARI.md): every gain and loss of İlişki Deneyimi (İDP) of the two of us with its reason, newest
// first, 30 at a time from GET /api/relationships/xp?offset= (the Merkez shows only the last few). "Daha fazla" (or
// reaching the end) reads the next page; a failed page keeps what is shown and can be tried again. Live mode only.
import { useEffect, useState } from 'react';
import { ActivityIndicator, FlatList, Pressable, View } from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';

import { LoadError } from '@/components/load-error';
import { Text } from '@/components/text';
import { Header, Screen } from '@/components/ui';
import { wholeTr } from '@/lib/fast-tr-core';
import { message } from '@/lib/live';
import { loadXpHistory, useRelationshipMe } from '@/lib/live/relationships';
import { appendXpPage, xpDayText, type XpEvent } from '@/lib/relationship-view';
import { makeStyles, useTheme } from '@/theme';

// The plain Turkish writing (lib/fast-tr-core), not toLocaleString (about 1 ms a call on Hermes).
const fmt = (n: number) => wholeTr(n) ?? n.toLocaleString('tr-TR');

export default function XpHistory() {
  const styles = useStyles();
  const { colors } = useTheme();
  const { data, error: meError, reload } = useRelationshipMe();
  const [list, setList] = useState<XpEvent[] | null>(null);
  const [next, setNext] = useState<number | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [loading, setLoading] = useState(false);
  const [tick, setTick] = useState(0);

  // Read once the account is known (useRelationshipMe has the same wait).
  const ready = !!data;
  useEffect(() => {
    if (!ready) return;
    let alive = true;
    loadXpHistory(0)
      .then((p) => alive && (setList(p.events), setNext(p.next), setError(null)))
      .catch((e) => alive && setError(message(e)));
    return () => {
      alive = false;
    };
  }, [ready, tick]);

  const more = async () => {
    if (next === null || loading) return;
    setLoading(true);
    try {
      const p = await loadXpHistory(next);
      setList((l) => appendXpPage(l ?? [], p.events));
      setNext(p.next);
      setError(null);
    } catch (e) {
      setError(message(e));
    } finally {
      setLoading(false);
    }
  };

  return (
    <Screen>
      <SafeAreaView style={{ flex: 1 }} edges={['top']}>
        <Header title="Puan geçmişi" />
        {!list ? (
          <View style={styles.empty}>
            {/* My relationship itself unread counts too: the history waits for it, and nothing asked again (F8). */}
            {error || (!data && meError) ? (
              <LoadError text={error ?? meError ?? ''} onRetry={() => (setError(null), data ? setTick((n) => n + 1) : reload())} />
            ) : (
              <ActivityIndicator color={colors.textDim} />
            )}
          </View>
        ) : (
          <FlatList
            data={list}
            keyExtractor={(e) => String(e.id)}
            contentContainerStyle={styles.body}
            onEndReached={() => void more()}
            onEndReachedThreshold={0.4}
            ListHeaderComponent={<Text style={styles.intro}>Kazandığınız (+) ve kaybettiğiniz (−) her puan, nedeniyle birlikte; en yenisi üstte. Kayıplar her gece önceki günün tamamlanmayan hedefleri için düşer.</Text>}
            ListEmptyComponent={<Text style={[styles.dim, { marginTop: 24 }]}>Henüz puan hareketi yok.</Text>}
            renderItem={({ item: e }) => {
              const day = xpDayText(e);
              return (
                <View style={styles.row}>
                  <View style={[styles.dot, e.xp < 0 && { backgroundColor: '#FF7A82' }]} />
                  <View style={{ flex: 1, gap: 2 }}>
                    <Text style={styles.label} numberOfLines={2}>
                      {e.label}
                      {e.coins && e.coins > 0 ? ` (${fmt(e.coins)} jeton)` : ''}
                    </Text>
                    {!!day && <Text style={styles.day}>{day}</Text>}
                  </View>
                  <Text style={[styles.value, e.xp < 0 && { color: '#FF7A82' }]}>
                    {e.xp > 0 ? '+' : ''}
                    {fmt(e.xp)}
                  </Text>
                </View>
              );
            }}
            ListFooterComponent={
              loading ? (
                <ActivityIndicator color={colors.textDim} style={{ marginVertical: 12 }} />
              ) : next !== null ? (
                <View style={{ alignItems: 'center', gap: 6, marginTop: 6 }}>
                  {error && <Text style={styles.dim}>{error}</Text>}
                  <Pressable onPress={() => void more()} style={styles.moreBtn} accessibilityRole="button">
                    <Text style={styles.moreText}>Daha fazla</Text>
                  </Pressable>
                </View>
              ) : undefined
            }
          />
        )}
      </SafeAreaView>
    </Screen>
  );
}

const useStyles = makeStyles(({ colors }) => ({
  body: { padding: 16, gap: 6, paddingBottom: 40 },
  empty: { flex: 1, alignItems: 'center', justifyContent: 'center', padding: 32, gap: 12 },
  intro: { color: colors.textDim, fontSize: 13, lineHeight: 19, marginBottom: 6 },
  dim: { color: colors.textDim, fontSize: 13, textAlign: 'center' },
  row: { flexDirection: 'row', alignItems: 'center', gap: 10, backgroundColor: colors.card, borderRadius: 14, paddingHorizontal: 12, paddingVertical: 10 },
  dot: { width: 7, height: 7, borderRadius: 4, backgroundColor: '#FF8FC0' },
  label: { color: colors.text, fontSize: 13.5 },
  day: { color: colors.textDim, fontSize: 11.5 },
  value: { color: colors.gold, fontWeight: '800', fontSize: 13.5 },
  moreBtn: { backgroundColor: '#FF5FA2', borderRadius: 999, paddingHorizontal: 18, paddingVertical: 8 },
  moreText: { color: '#2A0A18', fontWeight: '900', fontSize: 13.5 },
}));
