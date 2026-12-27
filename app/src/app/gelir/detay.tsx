// Gelir › Kazanç Detayları (owners, 23 Dec 2026): a person's diamonds by day, week or month, in thin rows. "Elmas Detayları": every
// row of the period, filtered by what it came from or went to, over the whole period's totals. "Hediye Alım Detayı": the period's
// gifts, one line per gift; a tap opens its records and who sent it (app/gelir/hediye).
import { useCallback, useMemo, useState } from 'react';
import { FlatList, Pressable, RefreshControl, View } from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';

import { Art } from '@/components/Art';
import { DayHead, DiamondRow, FactLine, FilterBar, GiftRow, PeriodBar, PeriodSummary, RowLine, RowSheet, RowSkeletons } from '@/components/diamond-rows';
import { LoadError } from '@/components/load-error';
import { Text } from '@/components/text';
import { Header } from '@/components/ui';
import { usdText } from '@/data/rules';
import { showAlert } from '@/lib/alert';
import { useDemoRows, useTrDay } from '@/lib/diamond-hooks';
import { FIRST_KINDS, dayFor, filtersOf, listItems, periodDates, periodName, periodStart, stepPeriod, type FilterChip, type GiftLine, type ListItem, type Period, type Row } from '@/lib/diamond-ledger';
import { liveMode } from '@/lib/live';
import { liveUsd as usd } from '@/lib/live/catalog-live';
import { useDiamondGifts, useDiamondRows } from '@/lib/live/diamond-ledger';
import { loadWithdrawals, useServerWithdrawals } from '@/lib/live/withdraw';
import { router } from '@/lib/router';
import { rowsUsd } from '@/lib/withdraw-form';
import { useApp } from '@/store';
import { makeStyles, useTheme } from '@/theme';

type Main = 'diamonds' | 'gifts';
const ALL: FilterChip = { key: 'all', label: 'Tümü' };
const fmt = (n: number) => n.toLocaleString('tr-TR');

export default function EarningsDetail() {
  const { colors } = useTheme();
  const styles = useStyles();
  const [main, setMain] = useState<Main>('diamonds');
  const [period, setPeriod] = useState<Period>('day');
  // Null: the current day, week or month, so the screen goes on to the new one at midnight.
  const [picked, setPicked] = useState<string | null>(null);
  const [filter, setFilter] = useState<FilterChip>(ALL);
  const [giftKind, setGiftKind] = useState<FilterChip>(ALL);
  const [open, setOpen] = useState<Row | null>(null);
  const [pulling, setPulling] = useState(false);

  const phoneDay = useTrDay();
  const demo = useDemoRows(phoneDay);
  const asked = picked ?? periodStart(period, phoneDay);
  const rows = useDiamondRows({ period, day: asked, kind: filter.key }, demo, phoneDay);
  const gifts = useDiamondGifts({ period, day: asked, kind: giftKind.key }, main === 'gifts', demo, phoneDay);
  // The server's days where it has answered: what is "Bugün" is not up to the phone's clock.
  const start = rows.page?.start ?? asked;
  const today = rows.frame?.today ?? phoneDay;
  const known = rows.frame ?? rows.last;
  const first = known ? known.first : undefined;

  const goTo = (s: string) => setPicked(s === periodStart(period, phoneDay) ? null : s);
  const changePeriod = (p: Period) => {
    const next = periodStart(p, dayFor(period, start, today));
    setPeriod(p);
    setPicked(next === periodStart(p, phoneDay) ? null : next);
  };
  const refresh = () => {
    setPulling(true);
    const reads: Promise<unknown>[] = [main === 'gifts' ? gifts.reload() : rows.reload()];
    if (liveMode()) reads.push(loadWithdrawals().catch(() => {}));
    void Promise.all(reads).finally(() => setPulling(false));
  };
  const openGift = useCallback(
    (g: GiftLine) => router.push({ pathname: '/gelir/hediye', params: { ad: g.gift.name, baslik: g.title, tur: g.kind, no: g.gift.id ?? '', donem: period, gun: start } }),
    [period, start],
  );
  const openRow = useCallback((r: Row) => setOpen(r), []);

  const when = periodName(period, start, today) ?? periodDates(period, start, today);
  // An empty day leads to its week, an empty week to its month.
  const wider = period === 'day' ? (['week', 'Haftaya bak'] as const) : period === 'week' ? (['month', 'Aya bak'] as const) : null;
  const empty = (what: string, filtered: boolean, clear: () => void) => (
    <View style={styles.empty}>
      <Art name="maskot-bos-durum-maskotu" size={60} />
      <Text style={styles.emptyTitle}>{what}</Text>
      {first === null ? <Text style={styles.dim}>Elmas geldikçe burada listelenir.</Text> : null}
      <View style={styles.emptyActions}>
        {filtered && <SmallButton label="Tümünü göster" onPress={clear} />}
        {wider && first && <SmallButton label={wider[1]} onPress={() => changePeriod(wider[0])} />}
        {!wider && first && first < start && <SmallButton label="Önceki ay" onPress={() => goTo(stepPeriod(period, start, -1))} />}
      </View>
    </View>
  );

  const refreshControl = <RefreshControl refreshing={pulling} onRefresh={refresh} tintColor={colors.primaryText} />;
  const items = useMemo(() => listItems(rows.rows, rows.page?.days ?? [], period), [rows.rows, rows.page, period]);
  const sticky = useMemo(() => items.flatMap((x, i) => (x.type === 'day' ? [i + 1] : [])), [items]);
  const renderItem = useCallback(
    ({ item }: { item: ListItem }) =>
      item.type === 'day' ? (
        <DayHead day={item.day} sum={item.sum} today={today} />
      ) : (
        <>
          {item.line && <RowLine />}
          <DiamondRow row={item.row} onPress={openRow} />
        </>
      ),
    [today, openRow],
  );
  const giftKinds: FilterChip[] = [ALL, ...(gifts.page?.kinds ?? [])];
  const giftList = gifts.page?.gifts ?? [];

  return (
    <SafeAreaView style={styles.safe}>
      <Header title="Kazanç Detayları" />
      <View style={styles.tabs}>
        {(
          [
            ['diamonds', 'Elmas Detayları'],
            ['gifts', 'Hediye Alım Detayı'],
          ] as const
        ).map(([k, l]) => (
          <Pressable key={k} onPress={() => setMain(k)} accessibilityRole="tab" accessibilityState={{ selected: main === k }} style={[styles.tab, main === k && styles.tabOn]}>
            <Text style={[styles.tabText, main === k && styles.tabTextOn]} numberOfLines={1} adjustsFontSizeToFit minimumFontScale={0.8}>
              {l}
            </Text>
          </Pressable>
        ))}
      </View>
      <PeriodBar period={period} start={start} today={today} first={first} onPeriod={changePeriod} onStart={goTo} />

      {main === 'diamonds' ? (
        <>
          <FilterBar filters={filtersOf(known?.kinds ?? FIRST_KINDS, filter)} value={filter.key} onChange={setFilter} />
          <FlatList
            // A new period or filter starts from its top.
            key={`${period} ${start} ${filter.key}`}
            data={items}
            keyExtractor={(x) => x.key}
            renderItem={renderItem}
            stickyHeaderIndices={sticky}
            // Android: the first day heading comes with the rows, and clipping switched off then blanks the app (tests/sticky-lists).
            removeClippedSubviews={false}
            initialNumToRender={14}
            windowSize={9}
            contentContainerStyle={styles.list}
            refreshControl={refreshControl}
            onEndReachedThreshold={0.6}
            onEndReached={() => rows.more === 'idle' && rows.loadMore()}
            ListHeaderComponent={
              <View style={styles.head}>
                {rows.error && rows.page && <LoadError text="Kayıtlar yenilenemedi; son okunanlar gösteriliyor." onRetry={() => void rows.reload()} style={styles.note} />}
                {rows.frame && rows.frame.kinds.some((k) => k.n > 0) && <PeriodSummary kinds={rows.frame.kinds} filter={filter.key} onFilter={setFilter} />}
                <Taken />
              </View>
            }
            ListEmptyComponent={
              rows.status === 'error' ? (
                <LoadError text="Kayıtlar sunucudan okunamadı." onRetry={() => void rows.reload()} style={styles.note} />
              ) : rows.status === 'loading' ? (
                <RowSkeletons />
              ) : (
                empty(filter.key === 'all' ? `${when}: elmas kaydı yok` : `${when}: “${filter.label}” için kayıt yok`, filter.key !== 'all' && !!rows.frame?.kinds.some((k) => k.n > 0), () => setFilter(ALL))
              )
            }
            ListFooterComponent={rows.more === 'loading' ? <RowSkeletons count={3} /> : rows.more === 'error' ? <LoadError text="Devamı okunamadı." onRetry={rows.loadMore} style={styles.note} /> : undefined}
          />
        </>
      ) : (
        <>
          {giftKinds.length > 2 && <FilterBar filters={giftKinds} value={giftKind.key} onChange={setGiftKind} />}
          <FlatList
            key={`${period} ${start} ${giftKind.key}`}
            data={giftList}
            keyExtractor={(g) => `${g.kind} ${g.gift.name}`}
            renderItem={({ item, index }) => (
              <>
                {index > 0 && <RowLine />}
                <GiftRow line={item} onPress={openGift} />
              </>
            )}
            initialNumToRender={14}
            windowSize={9}
            contentContainerStyle={styles.list}
            refreshControl={refreshControl}
            ListHeaderComponent={
              <View style={styles.head}>
                {gifts.error && gifts.page && <LoadError text="Kayıtlar yenilenemedi; son okunanlar gösteriliyor." onRetry={() => void gifts.reload()} style={styles.note} />}
                {giftList.length > 0 && <GiftTotals gifts={giftList} />}
              </View>
            }
            ListEmptyComponent={
              gifts.status === 'error' ? (
                <LoadError text="Hediye kayıtların sunucudan okunamadı." onRetry={() => void gifts.reload()} style={styles.note} />
              ) : gifts.status === 'loading' ? (
                <RowSkeletons />
              ) : (
                empty(giftKind.key === 'all' ? `${when}: hediye kaydı yok` : `${when}: “${giftKind.label}” için kayıt yok`, giftKind.key !== 'all', () => setGiftKind(ALL))
              )
            }
          />
        </>
      )}
      {open && <RowSheet row={open} onClose={() => setOpen(null)} />}
    </SafeAreaView>
  );
}

/** What has been taken out so far, over every period; the demo also has its lifetime income. */
function Taken() {
  const { totalDiamonds, withdrawals } = useApp();
  const live = liveMode();
  const server = useServerWithdrawals();
  // Paid and pending requests (live: the server's list; a rejected or cancelled one gave its diamonds back).
  const taken = server.list.filter((w) => w.status === 'paid' || w.status === 'pending');
  const withdrawn = live ? taken.reduce((s, w) => s + w.diamonds, 0) : withdrawals.reduce((s, w) => s + w.diamonds, 0);
  // Live: each request's own USD as the server wrote it (its rate then); the diamonds' value only without it.
  const takenUsd = live ? rowsUsd(taken) : null;
  const pending = live ? server.list.filter((w) => w.status === 'pending').reduce((s, w) => s + w.diamonds, 0) : withdrawals.filter((w) => w.status === 'Beklemede').reduce((s, w) => s + w.diamonds, 0);
  // The server's list hasn't come yet: no 0 that looks real.
  const value = live && !server.loaded ? '—' : fmt(withdrawn);
  return (
    <View>
      {!live && <FactLine label="Birikmiş gelir" value={`+${fmt(totalDiamonds)}`} hint={usd(totalDiamonds)} />}
      <FactLine label="Birikmiş çekilme" value={value} hint={pending ? `${fmt(pending)} beklemede` : live && !server.loaded ? undefined : takenUsd === null ? usd(withdrawn) : usdText(takenUsd)} />
      {/* The store has no income waiting to be collected (weekly bonuses still being counted): always 0. */}
      {!live && (
        <FactLine
          label="Toplanmamış Gelir"
          value={fmt(0)}
          onPress={() =>
            showAlert(
              'Toplanmamış Gelir',
              'Kazanılmış ancak henüz elmas bakiyene aktarılmamış gelirdir (ör. haftalık hesaplanan aile ve ajans bonusları, incelemedeki işlemler). Hesaplama tamamlanınca otomatik olarak bakiyene eklenir.',
            )
          }
        />
      )}
    </View>
  );
}

/** The period's gifts together: how many kinds, how many pieces, how much. */
function GiftTotals({ gifts }: { gifts: GiftLine[] }) {
  const styles = useStyles();
  const total = gifts.reduce((t, g) => t + g.total, 0);
  const pieces = gifts.reduce((t, g) => t + g.gift.count, 0);
  return (
    <View style={styles.giftTotals}>
      <Text style={[styles.dim, { flex: 1 }]} numberOfLines={1}>
        {fmt(gifts.length)} çeşit · {fmt(pieces)} adet
      </Text>
      <Text style={styles.giftSum}>+{fmt(total)} 💎</Text>
      <Text style={styles.dim}>≈ {usd(total)}</Text>
    </View>
  );
}

function SmallButton({ label, onPress }: { label: string; onPress: () => void }) {
  const styles = useStyles();
  return (
    <Pressable onPress={onPress} accessibilityRole="button" style={({ pressed }) => [styles.button, pressed && { opacity: 0.8 }]}>
      <Text style={styles.buttonText}>{label}</Text>
    </Pressable>
  );
}

const useStyles = makeStyles(({ colors, semantic }) => ({
  safe: { flex: 1, backgroundColor: colors.bg },
  tabs: { flexDirection: 'row', paddingHorizontal: 16, borderBottomWidth: 1, borderBottomColor: colors.border },
  tab: { flex: 1, alignItems: 'center', justifyContent: 'center', minHeight: 40, borderBottomWidth: 2, borderBottomColor: 'transparent' },
  tabOn: { borderBottomColor: colors.primary },
  tabText: { color: colors.textDim, fontSize: 14, fontWeight: '600' },
  tabTextOn: { color: colors.text, fontWeight: '700' },
  list: { paddingBottom: 40 },
  head: { gap: 4, paddingBottom: 2 },
  note: { marginHorizontal: 16, marginVertical: 8 },
  dim: { color: colors.textDim, fontSize: 12 },
  giftTotals: { flexDirection: 'row', alignItems: 'center', gap: 8, paddingHorizontal: 16, minHeight: 30 },
  giftSum: { color: semantic.diamondText, fontSize: 14, fontWeight: '700', fontVariant: ['tabular-nums'] },
  empty: { alignItems: 'center', gap: 6, paddingTop: 36, paddingHorizontal: 24 },
  emptyTitle: { color: colors.text, fontSize: 14, fontWeight: '600', textAlign: 'center' },
  emptyActions: { flexDirection: 'row', flexWrap: 'wrap', justifyContent: 'center', gap: 8, marginTop: 8 },
  button: { minHeight: 36, justifyContent: 'center', borderRadius: 999, paddingHorizontal: 16, backgroundColor: colors.cardAlt },
  buttonText: { color: semantic.actionText, fontSize: 13, fontWeight: '700' },
}));
