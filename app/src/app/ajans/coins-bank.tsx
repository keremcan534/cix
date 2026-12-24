// Ajans hak edişi → Coins Bank (owners, 6 Dec 2026): the agency's owner sends the agency's payable diamonds (closed
// periods) to a Coins Bank, which pays the agency in TL outside the app (server agency.mjs POST /api/agency/payouts/bank).
// Opened from Gelir's "Ajans komisyonu" card and the agency office's Ödemeler. The amount is the server's: all that is
// payable now, whole diamonds (the fraction stays for later). One request id per visit, so a retry is answered once.
import Ionicons from '@expo/vector-icons/Ionicons';
import { useLocalSearchParams } from 'expo-router';
import { router } from '@/lib/router';
import { useEffect, useMemo, useState } from 'react';
import { Pressable, ScrollView, View } from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';

import { LoadError } from '@/components/load-error';
import { Text } from '@/components/text';
import { Button, Card, Header } from '@/components/ui';
import { showAlert } from '@/lib/alert';
import { bankSaleDiamonds, bankSaleMinShort, bankSaleMinText, bankSaleOf, bankSaleState } from '@/lib/agency-bank-sale';
import { agencyNet, type Payouts } from '@/lib/agency-net';
import { newRef } from '@/lib/api';
import { diamondValueTl } from '@/lib/coins-bank';
import { liveMode, message } from '@/lib/live';
import { liveRules } from '@/lib/live/catalog-live';
import { loadBanks, type JetonBank } from '@/lib/live/withdraw';
import { blockedFeature } from '@/lib/remote-control';
import { makeStyles, useTheme } from '@/theme';

const fmt = (n: number) => n.toLocaleString('tr-TR');
const tl = (v: number) => `${v.toLocaleString('tr-TR', { minimumFractionDigits: 2, maximumFractionDigits: 2 })} TL`;

export default function AgencyToCoinsBank() {
  const { id, name } = useLocalSearchParams<{ id: string; name?: string }>();
  const styles = useStyles();
  const { colors } = useTheme();
  const [d, setD] = useState<Payouts | null>(null);
  const [failed, setFailed] = useState<string | null>(null);
  const [banks, setBanks] = useState<JetonBank[] | null>(null);
  const [bank, setBank] = useState<JetonBank | null>(null);
  const [busy, setBusy] = useState(false);
  const ref = useMemo(() => newRef(), []);
  const [banksFailed, setBanksFailed] = useState(false);
  const [tries, setTries] = useState(0);
  const again = () => (setFailed(null), setBanksFailed(false), setTries((x) => x + 1));

  useEffect(() => {
    if (!liveMode() || !id) return;
    let on = true;
    agencyNet
      .payouts(id)
      .then((x) => on && (setD(x), setFailed(null)))
      .catch((e) => on && setFailed(message(e)));
    loadBanks()
      .then((b) => on && setBanks(b))
      .catch(() => on && setBanksFailed(true));
    return () => {
      on = false;
    };
  }, [id, tries]);

  const sale = bankSaleOf(d?.bankSale);
  const available = d?.balances.available ?? 0;
  const n = bankSaleDiamonds(available);
  const open = !!d?.payouts.some((p) => p.status === 'pending' || p.status === 'ready' || p.status === 'approved');
  const state = bankSaleState(sale, available, open);
  const value = diamondValueTl(n, liveRules());
  // Under the least that goes (Canlı ayarlar › sell_min_usd, 10 USD; owners, 18 Dec 2026): the button says so.
  const under = !!sale && n > 0 && n < sale.min;

  const send = () => {
    if (busy || !id || blockedFeature('exchange')) return;
    if (!bank) return showAlert('Coins Bank seç', 'Hak edişi aktaracağın Coins Bank’ı seç.');
    showAlert(`${bank.name} Coins Bank`, `${fmt(n)} elmas hemen ${bank.name} hesabına geçer. Karşılığı yaklaşık ${tl(value)}; ödemeyi Coins Bank uygulama dışında ajansına yapar. Onaylıyor musun?`, [
      { text: 'Vazgeç', style: 'cancel' },
      {
        text: 'Aktar',
        onPress: () => {
          setBusy(true);
          agencyNet
            .sendToBank(id, bank.id, ref)
            .then((r) => {
              const paid = r.payout.valueTl ?? value;
              // A second try after a lost answer gets the first one's back: the bank the diamonds really went to.
              const to = r.payout.bank?.name ?? bank.name;
              showAlert('Aktarıldı', `${fmt(r.payout.amount)} elmas ${to} hesabına geçti. Ajansına ödeyeceği tutar: ${tl(paid)}. Ödeme için Coins Bank ile görüş.`, [{ text: 'Tamam', onPress: () => router.back() }]);
            })
            .catch((e) => showAlert('Aktarılamadı', message(e)))
            .finally(() => setBusy(false));
        },
      },
    ]);
  };

  return (
    <SafeAreaView style={{ flex: 1 }} edges={['top']}>
      <Header title="Coins Bank'a aktar" />
      <ScrollView contentContainerStyle={styles.body}>
        {!d ? (
          failed ? <LoadError text={failed} onRetry={again} /> : <Text style={styles.dim}>Yükleniyor…</Text>
        ) : (
          <>
            <Card style={{ gap: 4 }}>
              <Text style={styles.dim} numberOfLines={1}>
                Ajans hak edişi{name ? ` · ${name}` : ''}
              </Text>
              <Text style={styles.big}>{fmt(n)} 💎</Text>
              {n > 0 && <Text style={styles.receive}>Coins Bank ajansına ödeyecek: ≈ {tl(value)}</Text>}
              <Text style={styles.dim}>Kapanmış dönemlerin ödenmemiş hak edişinin tamamı gider; cezalar düşülür. Elmasın küsuratı sonraki ödemeye kalır.{sale ? ` ${bankSaleMinText(sale)} aktarılabilir.` : ''}</Text>
            </Card>

            <Text style={styles.label}>Coins Bank</Text>
            {banks === null && banksFailed ? (
              <LoadError text="Coins Bank hesapları okunamadı" onRetry={again} />
            ) : banks === null ? (
              <Text style={styles.dim}>Coins Bank hesapları yükleniyor…</Text>
            ) : banks.length === 0 ? (
              <Text style={styles.dim}>Şu an aktif Coins Bank yok.</Text>
            ) : (
              <Card style={{ gap: 2, paddingVertical: 6 }}>
                {banks.map((b) => (
                  <Pressable key={b.id} style={styles.bankRow} onPress={() => setBank(b)} accessibilityRole="radio" accessibilityState={{ selected: bank?.id === b.id }}>
                    <View style={styles.bankIcon}>
                      <Ionicons name="storefront-outline" size={18} color={colors.primary} />
                    </View>
                    <Text style={styles.bankName} numberOfLines={1}>
                      {b.name}
                    </Text>
                    <Ionicons name={bank?.id === b.id ? 'radio-button-on' : 'radio-button-off'} size={20} color={bank?.id === b.id ? colors.primary : colors.textDim} />
                  </Pressable>
                ))}
              </Card>
            )}
            <Text style={styles.dim}>Elmaslar hemen seçtiğin Coins Bank’a geçer. Karşılığını Coins Bank uygulama dışında ajansına öder; kayıt ajansın ödemelerinde görünür.</Text>

            {state.why && <Text style={styles.warn}>{state.why}</Text>}
            <Button title={busy ? 'Gönderiliyor…' : under && sale ? bankSaleMinShort(sale) : "Coins Bank'a aktar"} icon="swap-horizontal" variant="money" onPress={send} disabled={busy || !state.ready || !bank} />
          </>
        )}
      </ScrollView>
    </SafeAreaView>
  );
}

const useStyles = makeStyles(({ colors, dark }) => ({
  body: { padding: 16, gap: 12, paddingBottom: 40 },
  dim: { color: colors.textDim, fontSize: 13, lineHeight: 18 },
  warn: { color: colors.gold, fontSize: 13, lineHeight: 18 },
  big: { color: colors.text, fontSize: 30, fontWeight: '900' },
  label: { color: colors.textDim, fontWeight: '600', marginBottom: -6 },
  receive: { color: colors.green, fontWeight: '700' },
  bankRow: { flexDirection: 'row', alignItems: 'center', gap: 12, paddingVertical: 10 },
  bankIcon: { width: 34, height: 34, borderRadius: 17, alignItems: 'center', justifyContent: 'center', backgroundColor: dark ? 'rgba(255,255,255,0.06)' : 'rgba(0,0,0,0.04)' },
  bankName: { color: colors.text, fontWeight: '600', flex: 1 },
}));
