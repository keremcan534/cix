import Ionicons from '@expo/vector-icons/Ionicons';
import { useState } from 'react';
import { Pressable, RefreshControl, ScrollView, View } from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';

import { Text } from '@/components/text';
import { EarningRow, ServerIncomeRow } from '@/app/gelir/index';
import { LoadError } from '@/components/load-error';
import { Art } from '@/components/Art';
import { Card, Header } from '@/components/ui';
import { Icon3D } from '@/components/Icon3D';
import { userById } from '@/data/mock';
import { usdText } from '@/data/rules';
import { liveUsd as usd } from '@/lib/live/catalog-live';
import { rowsUsd } from '@/lib/withdraw-form';
import { showAlert } from '@/lib/alert';
import { raw, shown } from '@/lib/i18n';
import { liveMode } from '@/lib/live';
import { LEDGER_PAGE, loadLedger, useLiveLedger } from '@/lib/live/earnings';
import { loadWithdrawals, useServerWithdrawals } from '@/lib/live/withdraw';
import { groupGifts, incomeKind, ledgerTime, type LedgerEntry } from '@/lib/ledger-view';
import { useApp, type Earning, type EarningSource, type LedgerRow } from '@/store';
import { makeStyles, useTheme } from '@/theme';

type Main = 'diamonds' | 'gifts';
type Sub = 'system' | 'spend' | 'social';

const SYSTEM_SOURCES: EarningSource[] = raw(['Görev', 'Ajans bonusu', 'Oda sahibi bonusu', 'Aile bonusu', 'Arama bonusu']);
const SOCIAL_SOURCES: EarningSource[] = ['Hediye', 'Arama'];
const SUBS: [Sub, string][] = [
  ['system', 'Sistem Ödülleri'],
  ['spend', 'Elmas Giderleri'],
  ['social', 'Sosyal'],
];
const fmt = (n: number) => n.toLocaleString('tr-TR');

export default function EarningsDetail() {
  const { totalDiamonds, withdrawals, earnings, ledger } = useApp();
  const { colors } = useTheme();
  const styles = useStyles();
  const [main, setMain] = useState<Main>('diamonds');
  const [sub, setSub] = useState<Sub>('system');
  const [refreshing, setRefreshing] = useState(false);
  const live = liveMode();
  const server = useServerWithdrawals();
  // Live mode: the history is the server's ledger (its refs and times), not this phone's record of balance changes.
  const history = useLiveLedger();

  // Live mode re-reads the server's withdrawals and ledger; otherwise the data is local and "refresh" only shows the spinner.
  const refresh = () => {
    setRefreshing(true);
    if (live) void Promise.all([loadWithdrawals().catch(() => {}), loadLedger()]).finally(() => setRefreshing(false));
    else setTimeout(() => setRefreshing(false), 700);
  };

  // Paid and pending requests (live: the server's list; a rejected or cancelled one gave its diamonds back).
  const taken = server.list.filter((w) => w.status === 'paid' || w.status === 'pending');
  const withdrawn = live ? taken.reduce((s, w) => s + w.diamonds, 0) : withdrawals.reduce((s, w) => s + w.diamonds, 0);
  // Live: each request's own USD as the server wrote it (its rate then); the diamonds' value only without it.
  const takenUsd = live ? rowsUsd(taken) : null;
  const withdrawnUsd = takenUsd === null ? usd(withdrawn) : usdText(takenUsd);
  const pendingWithdraw = live
    ? server.list.filter((w) => w.status === 'pending').reduce((s, w) => s + w.diamonds, 0)
    : withdrawals.filter((w) => w.status === 'Beklemede').reduce((s, w) => s + w.diamonds, 0);
  // The store has no "uncollected income" concept yet (e.g. weekly bonuses awaiting settlement) → always 0.
  const uncollected = 0;

  const system = earnings.filter((e) => SYSTEM_SOURCES.includes(e.source));
  const social = earnings.filter((e) => SOCIAL_SOURCES.includes(e.source));
  const spends = ledger.filter((l) => l.currency === 'diamond' && l.amount < 0);
  const serverRows = (k: Sub) => history.rows.filter((e) => incomeKind(e) === k);
  // Live: an empty list only once the server has answered; until then "loading", and a failed read says so.
  const liveList = (k: Sub) => {
    if (history.status === 'error') return <LoadError text="Kayıtlar sunucudan okunamadı." onRetry={history.reload} />;
    if (history.status !== 'ready') return <Text style={[styles.dim, { textAlign: 'center', paddingVertical: 30 }]}>Yükleniyor…</Text>;
    const rows = serverRows(k);
    if (!rows.length) return <Empty onRetry={refresh} />;
    return (
      <>
        {rows.map((e) => (k === 'spend' ? <ServerSpendRow key={e.id} e={e} /> : <ServerIncomeRow key={e.id} e={e} />))}
        {history.rows.length >= LEDGER_PAGE && <Text style={[styles.dim, { textAlign: 'center' }]}>Son {LEDGER_PAGE} cüzdan hareketin içinden gösteriliyor.</Text>}
      </>
    );
  };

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
          <Pressable key={k} onPress={() => setMain(k)} style={[styles.tab, main === k && styles.tabActive]}>
            <Text style={[styles.tabText, main === k && { color: colors.text }]} numberOfLines={1} adjustsFontSizeToFit minimumFontScale={0.8}>
              {l}
            </Text>
          </Pressable>
        ))}
      </View>

      <ScrollView
        contentContainerStyle={{ paddingBottom: 40 }}
        refreshControl={<RefreshControl refreshing={refreshing} onRefresh={refresh} tintColor={colors.primaryText} />}
      >
        {main === 'diamonds' ? (
          <>
            {/* Live: the server keeps no lifetime income or uncollected-income total yet, so only the withdrawals
                (the server's own list) are summed; the two local counters would show a made-up 0. */}
            <View style={styles.summary}>
              {!live && <SummaryRow label="Birikmiş gelir" value={`+${fmt(totalDiamonds)}`} hint={usd(totalDiamonds)} />}
              <SummaryRow label="Birikmiş çekilme" value={fmt(withdrawn)} hint={pendingWithdraw ? `${fmt(pendingWithdraw)} beklemede` : withdrawnUsd} />
              {!live && (
                <SummaryRow
                  label="Toplanmamış Gelir"
                  value={fmt(uncollected)}
                  onInfo={() =>
                    showAlert(
                      'Toplanmamış Gelir',
                      'Kazanılmış ancak henüz elmas bakiyene aktarılmamış gelirdir (ör. haftalık hesaplanan aile ve ajans bonusları, incelemedeki işlemler). Hesaplama tamamlanınca otomatik olarak bakiyene eklenir.',
                    )
                  }
                />
              )}
            </View>

            <ScrollView horizontal showsHorizontalScrollIndicator={false} style={{ flexGrow: 0 }} contentContainerStyle={styles.subTabs}>
              {SUBS.map(([k, l]) => (
                <Pressable key={k} onPress={() => setSub(k)} style={styles.subTab}>
                  <Text style={[styles.subText, sub === k && styles.subActive]}>{l}</Text>
                  <View style={[styles.subBar, sub === k && { backgroundColor: colors.primary }]} />
                </Pressable>
              ))}
            </ScrollView>

            <View style={styles.list}>
              {live && liveList(sub)}
              {!live && sub === 'system' && (system.length ? system.map((e) => <EarningRow key={e.id} e={e} />) : <Empty onRetry={refresh} />)}
              {!live && sub === 'social' && (social.length ? social.map((e) => <EarningRow key={e.id} e={e} />) : <Empty onRetry={refresh} />)}
              {!live && sub === 'spend' && (spends.length ? spends.map((l) => <SpendRow key={l.id} l={l} />) : <Empty onRetry={refresh} />)}
            </View>
          </>
        ) : live ? (
          <ServerGiftReceipts rows={history.rows} status={history.status} onRetry={refresh} onReload={history.reload} />
        ) : (
          <GiftReceipts earnings={earnings} onRetry={refresh} />
        )}
      </ScrollView>
    </SafeAreaView>
  );
}

function SummaryRow({ label, value, hint, onInfo }: { label: string; value: string; hint?: string; onInfo?: () => void }) {
  const { colors } = useTheme();
  const styles = useStyles();
  return (
    <View style={styles.sumRow}>
      <Icon3D name="diamond" size={18} />
      <Text style={styles.sumLabel}>{label}</Text>
      {onInfo && (
        <Pressable onPress={onInfo} hitSlop={8}>
          <Ionicons name="help-circle-outline" size={18} color={colors.textDim} />
        </Pressable>
      )}
      <View style={{ flex: 1, alignItems: 'flex-end' }}>
        <Text style={styles.sumValue}>{value}</Text>
        {hint && <Text style={styles.hint}>{hint}</Text>}
      </View>
    </View>
  );
}

function SpendRow({ l }: { l: LedgerRow }) {
  const { colors } = useTheme();
  const styles = useStyles();
  return (
    <Card style={styles.row}>
      <View style={{ flex: 1, gap: 4 }}>
        <Text style={styles.rowTitle}>{shown(l.reason)}</Text>
        <Text style={styles.dim}>
          {l.ref} · Bugün {l.time}
        </Text>
      </View>
      <View style={{ alignItems: 'flex-end', gap: 4 }}>
        <Text style={[styles.rowTitle, { color: colors.red }]}>{fmt(l.amount)} 💎</Text>
        <Text style={[styles.dim, { color: l.status === 'Beklemede' ? colors.gold : colors.textDim }]}>{shown(l.status)}</Text>
      </View>
    </Card>
  );
}

/** A server row of diamonds that left (Çevir, a withdrawal, a refund) or came back from a withdrawal. */
function ServerSpendRow({ e }: { e: LedgerEntry }) {
  const { colors } = useTheme();
  const styles = useStyles();
  return (
    <Card style={styles.row}>
      <View style={{ flex: 1, gap: 4 }}>
        <Text style={styles.rowTitle}>{e.shown}</Text>
        <Text style={styles.dim} numberOfLines={1}>
          {ledgerTime(e.createdAt)} · {e.ref}
        </Text>
      </View>
      <Text style={[styles.rowTitle, { color: e.amount < 0 ? colors.red : colors.green }]}>
        {e.amount > 0 ? '+' : ''}
        {fmt(e.amount)} 💎
      </Text>
    </Card>
  );
}

/** Live: gifts received, grouped by gift, from the server's ledger rows. */
function ServerGiftReceipts({ rows, status, onRetry, onReload }: { rows: LedgerEntry[]; status: string; onRetry: () => void; onReload: () => void }) {
  const styles = useStyles();
  if (status === 'error')
    return (
      <View style={styles.list}>
        <LoadError text="Hediye kayıtların sunucudan okunamadı." onRetry={onReload} />
      </View>
    );
  if (status !== 'ready')
    return (
      <View style={styles.list}>
        <Text style={[styles.dim, { textAlign: 'center', paddingVertical: 30 }]}>Yükleniyor…</Text>
      </View>
    );
  const groups = groupGifts(rows);
  if (!groups.length)
    return (
      <View style={styles.list}>
        <Empty onRetry={onRetry} />
      </View>
    );
  return (
    <View style={[styles.list, { paddingTop: 14 }]}>
      <Text style={styles.dim}>
        Son {fmt(rows.length)} cüzdan hareketinden · +{fmt(groups.reduce((s, g) => s + g.total, 0))} 💎
      </Text>
      {groups.map((g) => (
        <Card key={g.name} style={styles.row}>
          <View style={{ flex: 1, gap: 4 }}>
            <Text style={styles.rowTitle}>
              🎁 {g.name} x{fmt(g.count)}
            </Text>
            <Text style={styles.senders} numberOfLines={1}>
              {g.senders.map(([id, n]) => `${userById(id).name} (${n})`).join(', ') || '—'}
            </Text>
          </View>
          <Text style={[styles.rowTitle, styles.diamondAmount]}>+{fmt(g.total)} 💎</Text>
        </Card>
      ))}
    </View>
  );
}

function GiftReceipts({ earnings, onRetry }: { earnings: Earning[]; onRetry: () => void }) {
  const styles = useStyles();
  const gifts = earnings.filter((e) => e.source === 'Hediye');
  if (!gifts.length)
    return (
      <View style={styles.list}>
        <Empty onRetry={onRetry} />
      </View>
    );
  // Group by the gift stored with each earning and list the top senders for each.
  const groups = new Map<string, { label: string; count: number; total: number; senders: Map<string, number> }>();
  gifts.forEach((e) => {
    const g = e.gift;
    const key = g ? g.id : 'unknown';
    const cur = groups.get(key) ?? { label: g ? `${g.emoji} ${g.name}` : '🎁 Hediye (eski kayıt)', count: 0, total: 0, senders: new Map<string, number>() };
    cur.count += g?.count ?? 1;
    cur.total += e.amount;
    if (e.fromId) cur.senders.set(e.fromId, (cur.senders.get(e.fromId) ?? 0) + 1);
    groups.set(key, cur);
  });
  const rows = [...groups.entries()].sort((a, b) => b[1].total - a[1].total);
  return (
    <View style={[styles.list, { paddingTop: 14 }]}>
      <Text style={styles.dim}>
        Toplam {fmt(gifts.length)} hediye · +{fmt(gifts.reduce((s, e) => s + e.amount, 0))} 💎
      </Text>
      {rows.map(([key, g]) => {
        const top = [...g.senders.entries()].sort((a, b) => b[1] - a[1]).slice(0, 3);
        return (
          <Card key={key} style={styles.row}>
            <View style={{ flex: 1, gap: 4 }}>
              <Text style={styles.rowTitle}>
                {g.label} x{g.count}
              </Text>
              <Text style={styles.senders} numberOfLines={1}>
                {top.map(([id, n]) => `${userById(id).name} (${n})`).join(', ') || '—'}
              </Text>
            </View>
            <Text style={[styles.rowTitle, styles.diamondAmount]}>+{fmt(g.total)} 💎</Text>
          </Card>
        );
      })}
    </View>
  );
}

function Empty({ onRetry }: { onRetry: () => void }) {
  const styles = useStyles();
  return (
    <View style={styles.empty}>
      <Art name="maskot-bos-durum-maskotu" size={72} />
      <Text style={[styles.dim, { fontSize: 15 }]}>Henüz kayıt yok</Text>
      <Text style={[styles.dim, { textAlign: 'center' }]}>Yeni kazançlar geldikçe burada listelenir.</Text>
      <Pressable onPress={onRetry} style={styles.retry}>
        <Text style={styles.retryText}>Yenile</Text>
      </Pressable>
    </View>
  );
}

const useStyles = makeStyles(({ colors, semantic, dark }) => ({
  safe: { flex: 1, backgroundColor: colors.bg },
  tabs: { flexDirection: 'row', paddingHorizontal: 16, borderBottomWidth: 1, borderBottomColor: colors.border },
  tab: { flex: 1, alignItems: 'center', paddingVertical: 12, borderBottomWidth: 3, borderBottomColor: 'transparent' },
  tabActive: { borderBottomColor: colors.primary },
  tabText: { color: colors.textDim, fontSize: 16, fontWeight: '700' },
  summary: { paddingHorizontal: 16, paddingTop: 10, gap: 4, borderBottomWidth: 1, borderBottomColor: colors.border, paddingBottom: 10 },
  sumRow: { flexDirection: 'row', alignItems: 'center', gap: 8, paddingVertical: 6 },
  sumLabel: { color: colors.text, fontSize: 16 },
  sumValue: { color: colors.text, fontWeight: '700' },
  hint: { color: colors.textDim, fontSize: 12 },
  subTabs: { flexDirection: 'row', paddingHorizontal: 16, gap: 22, paddingTop: 12 },
  subTab: { alignItems: 'center', gap: 6 },
  subText: { color: colors.textDim, fontSize: 16, fontWeight: '600' },
  subActive: { color: colors.text, fontWeight: '800' },
  subBar: { width: 18, height: 3, borderRadius: 2, backgroundColor: 'transparent' },
  list: { padding: 16, gap: 10 },
  row: { flexDirection: 'row', alignItems: 'center', gap: 10 },
  rowTitle: { color: colors.text, fontSize: 15, fontWeight: '700' },
  // Diamond amount: white in the dark scheme (as before), the diamond's blue on the light one.
  diamondAmount: { color: dark ? colors.text : semantic.diamondText },
  senders: { color: dark ? '#FF94C2' : semantic.actionText, fontWeight: '600' },
  dim: { color: colors.textDim, fontSize: 13, lineHeight: 19 },
  empty: { alignItems: 'center', gap: 8, paddingVertical: 60 },
  retry: { marginTop: 10, backgroundColor: colors.cardAlt, borderRadius: 999, paddingHorizontal: 30, paddingVertical: 12 },
  retryText: { color: dark ? '#FF94C2' : semantic.actionText, fontWeight: '800', fontSize: 16 },
}));
