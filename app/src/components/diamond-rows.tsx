// The parts of Kazanç Detayları (app/gelir/detay, app/gelir/hediye) and of Gelir's "Elmas Detayları": thin rows on one surface, a
// line between them, instead of a card each (owners, 23 Dec 2026: "kocaman kocaman kullanmak yerine daha ince yazılarla daha fazla
// detay"). What a row, a period and a total are: lib/diamond-ledger.
import Ionicons from '@expo/vector-icons/Ionicons';
import { memo, useEffect, useRef, useState, type ComponentRef } from 'react';
import { Modal, Pressable, ScrollView, StyleSheet, View } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';

import { GiftArt } from '@/components/GiftArt';
import { ListSheet } from '@/components/list-picker';
import { Skeleton } from '@/components/fx/skeleton';
import { Text } from '@/components/text';
import { Avatar } from '@/components/ui';
import { userById } from '@/data/mock';
import { PERIODS, PERIODS_ALL, breakdownOf, canStep, periodChoices, periodDates, periodName, periodTitle, placeName, rowStamp, rowTitle, stepPeriod, totalsOf, type DaySum, type Filter, type FilterChip, type FirstDay, type GiftLine, type KindSum, type Period, type Row, type SenderSum } from '@/lib/diamond-ledger';
import { liveUsd as usd } from '@/lib/live/catalog-live';
import { router } from '@/lib/router';
import { SCRIM, makeStyles, useTheme } from '@/theme';

type Glyph = keyof typeof Ionicons.glyphMap;
/** A kind the app has no picture for shows a diamond. */
const ICON: Record<string, Glyph> = {
  gift: 'gift-outline',
  message: 'chatbubble-ellipses-outline',
  photo: 'image-outline',
  album: 'images-outline',
  call: 'call-outline',
  bonus: 'trophy-outline',
  agency: 'briefcase-outline',
  stock: 'business-outline',
  withdraw: 'cash-outline',
  convert: 'swap-horizontal',
  bank: 'business-outline',
  taken: 'arrow-undo-outline',
  fine: 'alert-circle-outline',
  fee: 'receipt-outline',
  other_out: 'remove-circle-outline',
};
const fmt = (n: number) => n.toLocaleString('tr-TR');
const signed = (n: number) => `${n > 0 ? '+' : n < 0 ? '−' : ''}${fmt(Math.abs(n))}`;

/** The gift's picture, or the kind's icon in a small tinted disc. */
function RowIcon({ row, size = 28 }: { row: Pick<Row, 'kind' | 'gift'>; size?: number }) {
  const styles = useStyles();
  const { colors } = useTheme();
  if (row.gift) return <View style={[styles.icon, { width: size, height: size }]}><GiftArt giftId={row.gift.id ?? undefined} emoji={row.gift.emoji ?? '🎁'} size={size} /></View>;
  return (
    <View style={[styles.icon, styles.disc, { width: size, height: size, borderRadius: size / 2 }]}>
      <Ionicons name={ICON[row.kind] ?? 'diamond-outline'} size={Math.round(size * 0.54)} color={colors.primaryText} />
    </View>
  );
}

/**
 * One diamond row: what it was and how many, who sent it and where (or what was left after it), how much, and when. `today` is given
 * where no day heads the rows: the time then says its day. `bySender`: the rows are all one gift's, so each is headed by who sent it.
 */
export const DiamondRow = memo(function DiamondRow({ row, today, bySender, onPress }: { row: Row; today?: string; bySender?: boolean; onPress: (row: Row) => void }) {
  const styles = useStyles();
  const who = row.from ? userById(row.from) : null;
  const from = who?.name ?? null;
  const place = placeName(row.place);
  const headed = bySender && who;
  const under = headed ? (place ?? rowTitle(row)) : from ? (place ? `${from} · ${place}` : from) : row.amount < 0 && row.balance !== null ? `Kalan ${fmt(row.balance)}` : 'Similar Club';
  const when = today ? rowStamp(row, today) : row.clock;
  const title = headed ? who.name : rowTitle(row);
  return (
    <Pressable
      onPress={() => onPress(row)}
      accessibilityRole="button"
      accessibilityLabel={`${title}${row.gift ? ` ${fmt(row.gift.count)} adet` : ''}, ${under}, ${signed(row.amount)} elmas, ${when}`}
      style={({ pressed }) => [styles.row, pressed && styles.pressed]}
    >
      {headed ? <Avatar uri={who.avatar} size={28} /> : <RowIcon row={row} />}
      <View style={styles.main}>
        <Text style={styles.title} numberOfLines={1}>
          {title}
          {row.gift && row.gift.count > 1 && <Text style={styles.count}>{`  ×${fmt(row.gift.count)}`}</Text>}
        </Text>
        <Text style={styles.under} numberOfLines={1}>
          {under}
        </Text>
      </View>
      <View style={styles.right}>
        <Text style={[styles.amount, row.amount < 0 ? styles.loss : styles.gain]} numberOfLines={1}>
          {signed(row.amount)}
        </Text>
        <Text style={styles.under}>{when}</Text>
      </View>
    </Pressable>
  );
});

/** A day of a week or a month over its rows, with what came and went that day. */
export const DayHead = memo(function DayHead({ day, sum, today }: { day: string; sum: DaySum | null; today: string }) {
  const styles = useStyles();
  return (
    <View style={styles.day} accessibilityRole="header">
      <Text style={styles.dayText} numberOfLines={1}>
        {periodTitle('day', day, today)}
      </Text>
      {sum && sum.in > 0 && <Text style={[styles.daySum, styles.gain]}>+{fmt(sum.in)}</Text>}
      {sum && sum.out > 0 && <Text style={[styles.daySum, styles.loss]}>−{fmt(sum.out)}</Text>}
    </View>
  );
});

/** A gift of the period on one line: its picture, how many, who sent it most. */
export const GiftRow = memo(function GiftRow({ line, onPress }: { line: GiftLine; onPress: (line: GiftLine) => void }) {
  const styles = useStyles();
  const { colors } = useTheme();
  const names = line.senders.map((s) => userById(s.id).name).join(', ');
  const rest = line.senderCount - line.senders.length;
  return (
    <Pressable
      onPress={() => onPress(line)}
      accessibilityRole="button"
      accessibilityLabel={`${line.title}, ${fmt(line.gift.count)} adet, ${fmt(line.total)} elmas, ${fmt(line.senderCount)} kişi. Kayıtları gör`}
      style={({ pressed }) => [styles.row, pressed && styles.pressed]}
    >
      <RowIcon row={line} />
      <View style={styles.main}>
        <Text style={styles.title} numberOfLines={1}>
          {line.title}
          <Text style={styles.count}>{`  ×${fmt(line.gift.count)}`}</Text>
        </Text>
        <Text style={styles.under} numberOfLines={1}>
          {names ? (rest > 0 ? `${names} +${rest}` : names) : '—'}
        </Text>
      </View>
      <View style={styles.right}>
        <Text style={[styles.amount, styles.gain]} numberOfLines={1}>
          +{fmt(line.total)}
        </Text>
        <Text style={styles.under}>{fmt(line.n)} kayıt</Text>
      </View>
      <Ionicons name="chevron-forward" size={14} color={colors.textDim} />
    </Pressable>
  );
});

/** Someone who sent a gift in the period, on that gift's page. */
export function SenderRow({ s, rank }: { s: SenderSum; rank: number }) {
  const styles = useStyles();
  const { semantic } = useTheme();
  const u = userById(s.id);
  return (
    <Pressable onPress={() => router.push(`/kullanici/${s.id}`)} accessibilityRole="button" accessibilityLabel={`${u.name}, ${fmt(s.count)} adet, ${fmt(s.total)} elmas. Profili aç`} style={({ pressed }) => [styles.row, pressed && styles.pressed]}>
      <Text style={[styles.rank, { color: rank === 1 ? semantic.moneyText : styles.under.color }]}>{rank}</Text>
      <Avatar uri={u.avatar} size={28} />
      <Text style={[styles.title, { flex: 1 }]} numberOfLines={1}>
        {u.name}
      </Text>
      <Text style={styles.under}>×{fmt(s.count)}</Text>
      <Text style={[styles.amount, styles.gain]}>+{fmt(s.total)}</Text>
    </Pressable>
  );
}

/**
 * Günlük, Haftalık, Aylık (with `all`, Tümü too), and the period itself between two arrows; a tap on its name lists the ones to go to.
 */
export function PeriodBar({ period, start, today, first, all, onPeriod, onStart }: { period: Period; start: string; today: string; first: FirstDay; all?: boolean; onPeriod: (p: Period) => void; onStart: (start: string) => void }) {
  const styles = useStyles();
  const { colors } = useTheme();
  const [picking, setPicking] = useState(false);
  const can = canStep(period, start, today, first);
  const name = periodName(period, start, today);
  const dates = periodDates(period, start, today);
  const arrow = (to: -1 | 1, on: boolean) => (
    <Pressable onPress={() => onStart(stepPeriod(period, start, to))} disabled={!on} hitSlop={{ top: 6, bottom: 6, left: 8, right: 4 }} accessibilityRole="button" accessibilityLabel={to < 0 ? 'Önceki dönem' : 'Sonraki dönem'} accessibilityState={{ disabled: !on }} style={[styles.arrow, !on && { opacity: 0.3 }]}>
      <Ionicons name={to < 0 ? 'chevron-back' : 'chevron-forward'} size={18} color={colors.text} />
    </Pressable>
  );
  return (
    <View style={styles.bar}>
      <View style={styles.segments} accessibilityRole="tablist">
        {(all ? PERIODS_ALL : PERIODS).map(([p, label]) => (
          <Pressable key={p} onPress={() => p !== period && onPeriod(p)} hitSlop={{ top: 5, bottom: 5 }} accessibilityRole="tab" accessibilityState={{ selected: p === period }} style={[styles.segment, p === period && styles.segmentOn]}>
            <Text style={[styles.segmentText, p === period && styles.segmentTextOn]} numberOfLines={1}>
              {label}
            </Text>
          </Pressable>
        ))}
      </View>
      {period !== 'all' && (
        <View style={styles.nav}>
          {arrow(-1, can.back)}
          <Pressable onPress={() => setPicking(true)} accessibilityRole="button" accessibilityLabel={`${name ? `${name}, ` : ''}${dates}. Dönem seç`} style={styles.navName}>
            <Text style={styles.navText} numberOfLines={1} adjustsFontSizeToFit minimumFontScale={0.8}>
              {name}
              <Text style={name ? styles.navDates : null}>{name ? `  ${dates}` : dates}</Text>
            </Text>
            <Ionicons name="chevron-down" size={13} color={colors.textDim} />
          </Pressable>
          {arrow(1, can.next)}
        </View>
      )}
      {picking && (
        <ListSheet
          title="Dönem seç"
          items={periodChoices(period, start, today, first)}
          selected={start}
          onPick={(s) => {
            setPicking(false);
            onStart(s);
          }}
          onClose={() => setPicking(false)}
        />
      )}
    </View>
  );
}

/** The kinds of row to show, on one line that scrolls: Tümü, each kind of earning, Giderler and its kinds. */
export function FilterBar({ filters, value, onChange }: { filters: FilterChip[]; value: Filter; onChange: (f: FilterChip) => void }) {
  const styles = useStyles();
  const bar = useRef<ComponentRef<typeof ScrollView>>(null);
  const places = useRef<Record<string, number>>({});
  // One chosen from the totals may be off the side of the bar.
  useEffect(() => {
    bar.current?.scrollTo({ x: Math.max(0, (places.current[value] ?? 0) - 60), animated: true });
  }, [value]);
  return (
    <ScrollView ref={bar} horizontal showsHorizontalScrollIndicator={false} style={styles.filters} contentContainerStyle={styles.filtersIn} keyboardShouldPersistTaps="handled">
      {filters.map((f) => {
        const on = f.key === value;
        return (
          <Pressable key={f.key} onLayout={(e) => void (places.current[f.key] = e.nativeEvent.layout.x)} onPress={() => onChange(f)} hitSlop={{ top: 6, bottom: 6 }} accessibilityRole="radio" accessibilityState={{ selected: on }} style={[styles.filter, on && styles.filterOn]}>
            <Text style={[styles.filterText, on && styles.filterTextOn, !on && f.n === 0 && styles.filterNone]}>{f.label}</Text>
          </Pressable>
        );
      })}
    </ScrollView>
  );
}

/** The period's totals for the filter, and with no filter what they are made of; a tap on a part shows only it. */
export function PeriodSummary({ kinds, filter, onFilter }: { kinds: KindSum[]; filter: Filter; onFilter: (f: FilterChip) => void }) {
  const styles = useStyles();
  const { colors } = useTheme();
  const t = totalsOf(kinds, filter);
  const parts = filter === 'all' || filter === 'in' || filter === 'out' ? breakdownOf(kinds).filter((k) => filter === 'all' || (filter === 'out') === (k.group === 'out')) : [];
  const out = kinds.find((k) => k.key === filter)?.group === 'out' || filter === 'out';
  return (
    <View style={styles.summary}>
      <View style={styles.totals}>
        {!out && (
          <View style={styles.total}>
            <Text style={styles.under}>Gelen</Text>
            <Text style={[styles.totalN, styles.gain]} numberOfLines={1} adjustsFontSizeToFit minimumFontScale={0.7}>
              {signed(t.in)}
            </Text>
            <Text style={styles.under} numberOfLines={1}>≈ {usd(t.in)}</Text>
          </View>
        )}
        {(out || t.out > 0 || filter === 'all') && (
          <View style={styles.total}>
            <Text style={styles.under}>Giden</Text>
            <Text style={[styles.totalN, t.out ? styles.loss : { color: colors.textDim }]} numberOfLines={1} adjustsFontSizeToFit minimumFontScale={0.7}>
              {signed(-t.out)}
            </Text>
            <Text style={styles.under} numberOfLines={1}>≈ {usd(t.out)}</Text>
          </View>
        )}
        {t.back > 0 && (
          <View style={styles.total}>
            <Text style={styles.under}>Geri gelen</Text>
            <Text style={[styles.totalN, styles.gain]} numberOfLines={1} adjustsFontSizeToFit minimumFontScale={0.7}>
              {signed(t.back)}
            </Text>
            <Text style={styles.under} numberOfLines={1}>≈ {usd(t.back)}</Text>
          </View>
        )}
        <View style={[styles.total, { flexGrow: 0, flexBasis: 'auto', alignItems: 'flex-end' }]}>
          <Text style={styles.under}>Kayıtlar</Text>
          <Text style={[styles.totalN, { color: colors.text }]}>{fmt(t.n)}</Text>
        </View>
      </View>
      {parts.length > 1 && (
        <View style={styles.parts}>
          {parts.map((k) => (
            <Pressable key={k.key} onPress={() => onFilter({ key: k.key, label: k.label })} hitSlop={{ top: 4, bottom: 4 }} accessibilityRole="button" accessibilityLabel={`${k.label}: ${[k.in && signed(k.in), k.out && signed(-k.out)].filter(Boolean).join(' ')} elmas. Yalnız bunları göster`} style={styles.part}>
              <Text style={styles.partText}>{k.label}</Text>
              {k.in > 0 && <Text style={[styles.partN, styles.gain]}>{signed(k.in)}</Text>}
              {k.out > 0 && <Text style={[styles.partN, styles.loss]}>{signed(-k.out)}</Text>}
            </Pressable>
          ))}
        </View>
      )}
    </View>
  );
}

/** A thin line of the header: a name, what it stands for, and what is behind it. */
export function FactLine({ label, value, hint, onPress }: { label: string; value: string; hint?: string; onPress?: () => void }) {
  const styles = useStyles();
  const { colors } = useTheme();
  return (
    <Pressable onPress={onPress} disabled={!onPress} style={styles.fact} accessibilityRole={onPress ? 'button' : undefined} accessibilityLabel={`${label}: ${value} elmas${hint ? `, ${hint}` : ''}`}>
      <Text style={[styles.under, { flexShrink: 1 }]} numberOfLines={1}>{label}</Text>
      {onPress && <Ionicons name="help-circle-outline" size={14} color={colors.textDim} />}
      <View style={{ flex: 1 }} />
      <Text style={styles.factN} numberOfLines={1}>{value}</Text>
      {hint && <Text style={styles.under} numberOfLines={1}>{hint}</Text>}
    </Pressable>
  );
}

/** Everything about one row, from the bottom: when, who, where, what was left, and the code support finds it by. */
export function RowSheet({ row, onClose }: { row: Row; onClose: () => void }) {
  const styles = useStyles();
  const { colors } = useTheme();
  const insets = useSafeAreaInsets();
  const who = row.from ? userById(row.from) : null;
  const place = placeName(row.place);
  const line = (label: string, value: string, selectable = false) => (
    <View style={styles.sheetLine}>
      <Text style={styles.under}>{label}</Text>
      <Text style={styles.sheetValue} selectable={selectable}>{value}</Text>
    </View>
  );
  return (
    <Modal visible transparent animationType="slide" onRequestClose={onClose}>
      <Pressable style={styles.backdrop} onPress={onClose} accessibilityLabel="Kapat" />
      <View style={[styles.sheet, { paddingBottom: Math.max(16, insets.bottom + 8) }]}>
        <View style={styles.sheetHead}>
          <RowIcon row={row} size={40} />
          <View style={{ flex: 1, minWidth: 0 }}>
            <Text style={styles.sheetTitle} numberOfLines={2}>
              {rowTitle(row)}
              {row.gift && <Text style={styles.count}>{`  ×${fmt(row.gift.count)}`}</Text>}
            </Text>
            <Text style={[styles.sheetAmount, row.amount < 0 ? styles.loss : styles.gain]}>
              {signed(row.amount)} 💎 <Text style={styles.under}>≈ {usd(Math.abs(row.amount))}</Text>
            </Text>
          </View>
          <Pressable onPress={onClose} hitSlop={10} accessibilityRole="button" accessibilityLabel="Kapat">
            <Ionicons name="close" size={22} color={colors.textDim} />
          </Pressable>
        </View>
        {who && (
          <Pressable
            onPress={() => {
              onClose();
              router.push(`/kullanici/${who.id}`);
            }}
            accessibilityRole="button"
            accessibilityLabel={`${who.name}. Profili aç`}
            style={({ pressed }) => [styles.sheetLine, pressed && styles.pressed]}
          >
            <Text style={styles.under}>Gönderen</Text>
            <View style={styles.sheetWho}>
              <Avatar uri={who.avatar} size={22} />
              <Text style={[styles.sheetValue, { flexShrink: 1 }]} numberOfLines={1}>{who.name}</Text>
              <Ionicons name="chevron-forward" size={14} color={colors.textDim} />
            </View>
          </Pressable>
        )}
        {place && line('Nerede', place)}
        {line('Tarih', row.day ? `${periodDates('day', row.day, '')} ${row.clock}` : '—')}
        {row.balance !== null && line('Sonraki bakiye', `${fmt(row.balance)} 💎`)}
        {line('Kayıt no', String(row.id), true)}
        {row.code && line('İşlem kodu', row.code, true)}
      </View>
    </Modal>
  );
}

/** Rows while the first answer is on its way. */
export function RowSkeletons({ count = 9 }: { count?: number }) {
  const styles = useStyles();
  return (
    <View accessibilityRole="progressbar" accessibilityLabel="Yükleniyor">
      {Array.from({ length: count }, (_, i) => (
        <View key={i} style={[styles.row, i > 0 && styles.line]}>
          <Skeleton width={28} height={28} radius={14} />
          <View style={{ flex: 1, gap: 6 }}>
            <Skeleton width={`${46 + ((i * 17) % 30)}%`} height={11} />
            <Skeleton width={`${26 + ((i * 11) % 24)}%`} height={9} />
          </View>
          <Skeleton width={44} height={11} />
        </View>
      ))}
    </View>
  );
}

/** The hairline between two rows, from the words on. */
export function RowLine() {
  const styles = useStyles();
  return <View style={styles.lineInset} />;
}

const useStyles = makeStyles(({ colors, semantic, surface, edge, dark }) => ({
  row: { flexDirection: 'row', alignItems: 'center', gap: 10, minHeight: 46, paddingHorizontal: 16, paddingVertical: 6 },
  pressed: { backgroundColor: surface.pressed },
  line: { borderTopWidth: StyleSheet.hairlineWidth, borderTopColor: surface.hairline },
  lineInset: { height: StyleSheet.hairlineWidth, backgroundColor: surface.hairline, marginLeft: 54 },
  icon: { alignItems: 'center', justifyContent: 'center' },
  disc: { backgroundColor: colors.cardAlt },
  main: { flex: 1, minWidth: 0, gap: 1 },
  right: { alignItems: 'flex-end', gap: 1, flexShrink: 0 },
  title: { color: colors.text, fontSize: 14, fontWeight: '600' },
  count: { color: colors.textDim, fontSize: 13, fontWeight: '500' },
  under: { color: colors.textDim, fontSize: 12 },
  amount: { fontSize: 14, fontWeight: '700', fontVariant: ['tabular-nums'] },
  // What came in: the diamond's own blue, as Gelir's amounts.
  gain: { color: semantic.diamondText },
  loss: { color: semantic.danger },
  rank: { width: 18, fontSize: 12, fontWeight: '700', textAlign: 'center', fontVariant: ['tabular-nums'] },
  day: { flexDirection: 'row', alignItems: 'center', gap: 8, paddingHorizontal: 16, paddingTop: 10, paddingBottom: 5, backgroundColor: colors.bg, borderBottomWidth: StyleSheet.hairlineWidth, borderBottomColor: surface.hairline },
  dayText: { flex: 1, color: colors.textDim, fontSize: 12, fontWeight: '700' },
  daySum: { fontSize: 12, fontWeight: '700', fontVariant: ['tabular-nums'] },
  bar: { paddingHorizontal: 16, paddingTop: 10, gap: 6 },
  segments: { flexDirection: 'row', backgroundColor: colors.cardAlt, borderRadius: 10, padding: 3 },
  segment: { flex: 1, minHeight: 30, alignItems: 'center', justifyContent: 'center', borderRadius: 8, paddingHorizontal: 6 },
  segmentOn: { backgroundColor: dark ? 'rgba(255,255,255,0.14)' : colors.card, ...(dark ? null : { boxShadow: '0 1px 3px rgba(64,20,40,0.14)' }) },
  segmentText: { color: colors.textDim, fontSize: 13, fontWeight: '600' },
  segmentTextOn: { color: colors.text, fontWeight: '700' },
  nav: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between' },
  arrow: { width: 32, height: 32, alignItems: 'center', justifyContent: 'center' },
  navName: { flex: 1, flexDirection: 'row', alignItems: 'center', justifyContent: 'center', gap: 5, minHeight: 32 },
  navText: { color: colors.text, fontSize: 14, fontWeight: '700', flexShrink: 1 },
  navDates: { color: colors.textDim, fontWeight: '500' },
  filters: { flexGrow: 0, flexShrink: 0 },
  filtersIn: { paddingHorizontal: 16, paddingTop: 4, paddingBottom: 8, gap: 6 },
  filter: { minHeight: 30, justifyContent: 'center', borderRadius: 999, paddingHorizontal: 11, borderWidth: 1, borderColor: surface.hairline },
  filterOn: { backgroundColor: dark ? 'rgba(255,95,162,0.16)' : 'rgba(208,46,120,0.10)', borderColor: dark ? 'rgba(255,95,162,0.55)' : 'rgba(184,31,102,0.45)' },
  filterText: { color: colors.text, fontSize: 13, fontWeight: '500' },
  filterTextOn: { color: semantic.actionText, fontWeight: '700' },
  filterNone: { color: colors.textDim },
  summary: { marginHorizontal: 16, marginTop: 2, borderRadius: 14, borderWidth: 1, borderColor: colors.border, backgroundColor: colors.card, paddingHorizontal: 12, paddingVertical: 9, gap: 8 },
  totals: { flexDirection: 'row', gap: 12 },
  total: { flexGrow: 1, flexBasis: 0, minWidth: 0, gap: 1 },
  totalN: { fontSize: 17, fontWeight: '800', fontVariant: ['tabular-nums'] },
  parts: { flexDirection: 'row', flexWrap: 'wrap', columnGap: 14, rowGap: 5, borderTopWidth: StyleSheet.hairlineWidth, borderTopColor: surface.hairline, paddingTop: 7 },
  part: { flexDirection: 'row', alignItems: 'center', gap: 5 },
  partText: { color: colors.textDim, fontSize: 12 },
  partN: { fontSize: 12, fontWeight: '700', fontVariant: ['tabular-nums'] },
  fact: { flexDirection: 'row', alignItems: 'center', gap: 6, paddingHorizontal: 16, minHeight: 28 },
  factN: { color: colors.text, fontSize: 13, fontWeight: '700', fontVariant: ['tabular-nums'] },
  backdrop: { flex: 1, backgroundColor: SCRIM },
  sheet: { backgroundColor: colors.card, borderTopLeftRadius: 22, borderTopRightRadius: 22, paddingHorizontal: 16, paddingTop: 14, ...edge.sheet },
  sheetHead: { flexDirection: 'row', alignItems: 'center', gap: 12, paddingBottom: 10 },
  sheetTitle: { color: colors.text, fontSize: 16, fontWeight: '700' },
  sheetAmount: { fontSize: 16, fontWeight: '800', marginTop: 2 },
  sheetLine: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', gap: 16, minHeight: 40, borderTopWidth: StyleSheet.hairlineWidth, borderTopColor: surface.hairline },
  sheetWho: { flexDirection: 'row', alignItems: 'center', gap: 6, flexShrink: 1 },
  sheetValue: { color: colors.text, fontSize: 13, fontWeight: '600', textAlign: 'right', flexShrink: 1 },
}));
