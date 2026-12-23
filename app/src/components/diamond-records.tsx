// A page of diamond records that belong together (one gift: app/gelir/hediye, one line of Gelir kaynakları: app/gelir/kaynak): how much
// they add up to in the period, everyone they came from, then the records one by one.
import { useCallback, useState, type ReactNode } from 'react';
import { FlatList, Pressable, RefreshControl, View } from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';

import { DayHead, DiamondRow, RowLine, RowSheet, RowSkeletons, SenderRow } from '@/components/diamond-rows';
import { LoadError } from '@/components/load-error';
import { Text } from '@/components/text';
import { Header } from '@/components/ui';
import { useDemoRows, useTrDay } from '@/lib/diamond-hooks';
import { listItems, periodDates, periodName, periodTitle, type FirstDay, type ListItem, type Row } from '@/lib/diamond-ledger';
import { liveUsd as usd } from '@/lib/live/catalog-live';
import { useDiamondRows, type RowsQuery } from '@/lib/live/diamond-ledger';
import { makeStyles, useTheme } from '@/theme';

const fmt = (n: number) => n.toLocaleString('tr-TR');
/** Senders shown before "Tümünü gör". */
const SENDERS = 5;

/** `bySender`: the records are all one gift's, so each is headed by who sent it. `bar`: the period's control, given the server's day and the first diamond's. */
export function DiamondRecords({ title, q, art, bySender, bar }: { title: string; q: RowsQuery; art: ReactNode; bySender?: boolean; bar?: (today: string, first: FirstDay) => ReactNode }) {
  const { colors } = useTheme();
  const styles = useStyles();
  const phoneDay = useTrDay();
  const demo = useDemoRows(phoneDay);
  const s = useDiamondRows(q, demo, phoneDay);
  const [open, setOpen] = useState<Row | null>(null);
  const [everyone, setEveryone] = useState(false);
  const [pulling, setPulling] = useState(false);
  const refresh = () => {
    setPulling(true);
    void s.reload().finally(() => setPulling(false));
  };
  const today = s.page?.today ?? phoneDay;
  const openRow = useCallback((r: Row) => setOpen(r), []);
  const senders = s.page?.senders ?? [];
  const days = s.page?.days ?? [];
  const total = days.reduce((t, d) => t + d.in - d.out, 0);
  const records = days.reduce((t, d) => t + d.n, 0);
  // The pieces are counted off the senders the server names; with more of them than that, only the records are told.
  const pieces = (s.page?.senderCount ?? 0) > senders.length ? 0 : senders.reduce((t, x) => t + x.count, 0);
  const items = listItems(s.rows, days, q.period);

  return (
    <SafeAreaView style={styles.safe}>
      <Header title={title} />
      {bar?.(today, s.page ? s.page.first : undefined)}
      <FlatList
        // Another period starts from its top.
        key={`${q.period} ${q.day}`}
        data={items}
        keyExtractor={(x: ListItem) => x.key}
        renderItem={({ item }) =>
          item.type === 'day' ? (
            <DayHead day={item.day} sum={item.sum} today={today} />
          ) : (
            <>
              {item.line && <RowLine />}
              <DiamondRow row={item.row} bySender={bySender} onPress={openRow} />
            </>
          )
        }
        initialNumToRender={14}
        windowSize={9}
        contentContainerStyle={{ paddingBottom: 40 }}
        refreshControl={<RefreshControl refreshing={pulling} onRefresh={refresh} tintColor={colors.primaryText} />}
        onEndReachedThreshold={0.6}
        onEndReached={() => s.more === 'idle' && s.loadMore()}
        ListHeaderComponent={
          <View>
            {s.error && s.page && <LoadError text="Kayıtlar yenilenemedi; son okunanlar gösteriliyor." onRetry={() => void s.reload()} style={styles.note} />}
            <View style={styles.top}>
              {art}
              <View style={{ flex: 1, minWidth: 0, gap: 2 }}>
                <Text style={styles.dim} numberOfLines={1}>
                  {periodTitle(q.period, q.day, today)}
                </Text>
                {s.page && (
                  <Text style={styles.sum} numberOfLines={1} adjustsFontSizeToFit minimumFontScale={0.7}>
                    {total > 0 ? '+' : ''}
                    {fmt(total)} 💎 <Text style={styles.dim}>≈ {usd(total)}</Text>
                  </Text>
                )}
              </View>
              {s.page && (
                <View style={{ alignItems: 'flex-end', gap: 2 }}>
                  {pieces > records && <Text style={styles.pieces}>×{fmt(pieces)}</Text>}
                  <Text style={styles.dim}>{fmt(records)} kayıt</Text>
                </View>
              )}
            </View>
            {senders.length > 0 && (
              <>
                <Text style={styles.label}>Gönderenler ({fmt(s.page?.senderCount ?? senders.length)})</Text>
                {(everyone ? senders : senders.slice(0, SENDERS)).map((x, i) => (
                  <View key={x.id}>
                    {i > 0 && <RowLine />}
                    <SenderRow s={x} rank={i + 1} />
                  </View>
                ))}
                {senders.length > SENDERS && (
                  <Pressable onPress={() => setEveryone((v) => !v)} accessibilityRole="button" style={styles.more}>
                    <Text style={styles.moreText}>{everyone ? 'Daha az göster' : `Tümünü gör (${senders.length})`}</Text>
                  </Pressable>
                )}
              </>
            )}
            {items.length > 0 && <Text style={styles.label}>Kayıtlar</Text>}
          </View>
        }
        ListEmptyComponent={
          s.status === 'error' ? (
            <LoadError text="Kayıtlar sunucudan okunamadı." onRetry={() => void s.reload()} style={styles.note} />
          ) : s.status === 'loading' ? (
            <RowSkeletons />
          ) : (
            <Text style={styles.empty}>{`${periodName(q.period, q.day, today) ?? periodDates(q.period, q.day, today)}: “${title}” için kayıt yok`}</Text>
          )
        }
        ListFooterComponent={s.more === 'loading' ? <RowSkeletons count={3} /> : s.more === 'error' ? <LoadError text="Devamı okunamadı." onRetry={s.loadMore} style={styles.note} /> : undefined}
      />
      {open && <RowSheet row={open} onClose={() => setOpen(null)} />}
    </SafeAreaView>
  );
}

const useStyles = makeStyles(({ colors, semantic }) => ({
  safe: { flex: 1, backgroundColor: colors.bg },
  top: { flexDirection: 'row', alignItems: 'center', gap: 12, paddingHorizontal: 16, paddingVertical: 8 },
  sum: { color: semantic.diamondText, fontSize: 18, fontWeight: '800', fontVariant: ['tabular-nums'] },
  pieces: { color: colors.text, fontSize: 14, fontWeight: '700' },
  label: { color: colors.textDim, fontSize: 12, fontWeight: '700', paddingHorizontal: 16, paddingTop: 12, paddingBottom: 4 },
  more: { alignItems: 'center', minHeight: 36, justifyContent: 'center' },
  moreText: { color: semantic.actionText, fontSize: 13, fontWeight: '700' },
  note: { marginHorizontal: 16, marginVertical: 8 },
  empty: { color: colors.textDim, fontSize: 13, textAlign: 'center', paddingVertical: 36, paddingHorizontal: 24 },
  dim: { color: colors.textDim, fontSize: 12 },
}));
