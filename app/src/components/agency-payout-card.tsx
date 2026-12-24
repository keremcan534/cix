// Gelir's "Ajans komisyonu" (owners, 26 Nov 2026): an agency's owner (or a team member allowed to ask for payouts)
// sees the agency's withdrawable commission here, as a streamer sees her own diamonds, and asks for the payout here;
// the agency office no longer has a Kazanç tab. The server is the same (GET /api/agency/payouts, POST …/request).
// Payoneer (16 Dec 2026): the owner's card shows whether their Payoneer is linked, or offers to link it; an approved
// payout can then be sent to it by staff (server payoneer.mjs).
// Ödeme bilgisi (21 Dec 2026): the request carries the IBAN or account and its holder (components/payout-account-fields).
import Ionicons from '@expo/vector-icons/Ionicons';
import { router } from '@/lib/router';
import { useFocusEffect } from 'expo-router';
import { useCallback, useState } from 'react';
import { Pressable, View } from 'react-native';

import { LoadError } from '@/components/load-error';
import { Text } from '@/components/text';
import { PayoutAccountFields, payToLine, usePayToForm } from '@/components/payout-account-fields';
import { Button, Card } from '@/components/ui';
import { bankSaleDiamonds, bankSaleOf, bankSaleState, selfTransferOf } from '@/lib/agency-bank-sale';
import { showAlert } from '@/lib/alert';
import { agencyNet, fmtD, fmtDate, fmtUsd, runAction, usdOf, type Me } from '@/lib/agency-net';
import { canAskPayout, ownedPayoutPick, pickPayoutAgency, pickPayoutAgencies, type PayoutPick } from '@/lib/agency-payout-pick';
import { liveMode, message, refreshWallet } from '@/lib/live';
import { linkPayoneer, usePayoneer } from '@/lib/live/payoneer';
import { payeeStatusText, payoneerReady } from '@/lib/payoneer-rules';
import { makeStyles, useTheme } from '@/theme';

type Payouts = Awaited<ReturnType<typeof agencyNet.payouts>>;

/** The agency whose payouts I may ask for: one I own, else one whose team gave me the right (approved or suspended),
 *  else a closed agency of mine with money left (its last payout). lib/agency-payout-pick. */
export function payoutAgencyOf(me: Me | null) {
  return pickPayoutAgency(me);
}

/** One card per agency: the open one, and each closed agency of mine with money left (its last payout). */
export function AgencyPayoutCard() {
  const [picks, setPicks] = useState<PayoutPick[]>([]);
  // The first card of an agency I own carries the Payoneer row (one link per person).
  const [ownerCard, setOwnerCard] = useState<string | null>(null);
  // Read again on every return: a transfer to a Coins Bank on the next screen empties what this one shows.
  useFocusEffect(useCallback(() => {
    if (!liveMode()) return;
    let alive = true;
    agencyNet
      .me()
      .then((m) => {
        if (!alive) return;
        const list = pickPayoutAgencies(m);
        setPicks(list);
        setOwnerCard(ownedPayoutPick(m, list)?.id ?? null);
      })
      .catch(() => {});
    return () => {
      alive = false;
    };
  }, []));
  return (
    <>
      {picks.map((p) => (
        <OnePayoutCard key={p.id} agency={p} payoneer={p.id === ownerCard} />
      ))}
    </>
  );
}

/**
 * The owner's Payoneer, while Payoneer is offered: "Bağlı ✓" once Payoneer approved the link, else a button that
 * opens Payoneer's page (a new account, or one the owner already has) and the link's state in words.
 */
function PayoneerRow() {
  const s = useStyles();
  const { colors } = useTheme();
  const pay = usePayoneer();
  const [busy, setBusy] = useState(false);
  if (!pay.on) return null;
  const ready = payoneerReady(pay);
  const status = ready ? null : payeeStatusText(pay.payee);
  const link = (existing: boolean) => {
    setBusy(true);
    linkPayoneer(existing)
      .catch((e) => showAlert('Payoneer bağlanamadı', message(e)))
      .finally(() => setBusy(false));
  };
  const ask = () =>
    showAlert("Payoneer'i bağla", 'Payoneer hesabın var mı? Yoksa yeni bir hesap açıp bağlayabilirsin.', [
      { text: 'Vazgeç', style: 'cancel' },
      { text: 'Yeni hesap aç', onPress: () => link(false) },
      { text: 'Hesabım var', onPress: () => link(true) },
    ]);
  return (
    <View style={{ gap: 4 }}>
      {ready ? (
        <Text style={[s.dim, { color: colors.green, fontWeight: '700' }]}>Payoneer: Bağlı ✓</Text>
      ) : (
        <Button title="Payoneer'i bağla" variant="tonal" small icon="link-outline" disabled={busy} onPress={ask} style={{ alignSelf: 'flex-start' }} />
      )}
      {status && <Text style={s.dim}>{status}</Text>}
      <Text style={s.dim}>Ajans ödemen onaylanınca Payoneer’e gönderilebilir.</Text>
    </View>
  );
}

function OnePayoutCard({ agency, payoneer }: { agency: PayoutPick; payoneer: boolean }) {
  const s = useStyles();
  const { colors } = useTheme();
  const [d, setD] = useState<Payouts | null>(null);
  const [currency, setCurrency] = useState('');
  const form = usePayToForm(d?.lastPayTo);
  const [failed, setFailed] = useState(false);
  // One action at a time: a second tap while the first was on its way asked twice.
  const [busy, setBusy] = useState(false);
  const load = useCallback(
    (id: string) =>
      agencyNet
        .payouts(id)
        .then((x) => (setD(x), setFailed(false)))
        .catch(() => setFailed(true)),
    [],
  );
  useFocusEffect(useCallback(() => void load(agency.id), [load, agency.id]));
  if (!d) return failed ? <LoadError text={`${agency.name} komisyonu okunamadı`} onRetry={() => (setFailed(false), void load(agency.id))} /> : null;
  const act = async (fn: () => Promise<unknown>, done: string, after?: () => void) => {
    if (busy) return;
    setBusy(true);
    await runAction(false, fn, done, after);
    // Also after a refusal or a lost answer: what is really there now decides which buttons show.
    await load(agency.id);
    setBusy(false);
  };
  const cur = currency || d.policy.currencies[0] || 'USD';
  const enough = canAskPayout(agency, d.balances.available, d.policy.min_diamonds);
  const open = d.payouts.filter((p) => p.status === 'pending' || p.status === 'ready' || p.status === 'approved').slice(0, 3);
  // Coins Bank (owner only, Dec 2026): the same earnings, paid in TL by a Coins Bank.
  const waiting = d.payouts.some((p) => p.status === 'pending' || p.status === 'ready' || p.status === 'approved');
  const bank = bankSaleState(bankSaleOf(d.bankSale), d.balances.available, waiting);
  const ask = () => {
    const c = form.check();
    if (!c.payTo) return showAlert('Ödeme bilgileri', c.error);
    void act(() => agencyNet.requestPayout(agency.id, cur, c.payTo), 'Ödeme talebin alındı. Merkez onayından sonra ödenir.');
  };
  // Until the centre approves it (server payouts/cancel): a wrong IBAN is asked again with the right one.
  const cancel = (payoutId: number) =>
    showAlert('Talep iptal edilsin mi?', 'Elmaslar ajans komisyonunda kalır; istediğin zaman yeniden talep edebilirsin.', [
      { text: 'Vazgeç', style: 'cancel' },
      { text: 'Talebi iptal et', style: 'destructive', onPress: () => void act(() => agencyNet.cancelPayout(agency.id, payoutId), 'Talep iptal edildi.') },
    ]);
  // Hesabıma aktar (owner only, 11 Dec 2026): into my own diamonds, to withdraw with the rest in one go.
  const mine = bankSaleState(selfTransferOf(d.selfTransfer), d.balances.available, waiting);
  const toMine = () => {
    const n = bankSaleDiamonds(d.balances.available);
    showAlert('Hesabıma aktar', `${fmtD(n)} elmas ajans komisyonu kendi elmas hesabına geçecek. Sonra Gelir'den diğer elmaslarınla birlikte tek seferde çekebilir ya da jetona çevirebilirsin. Bu işlem geri alınmaz.`, [
      { text: 'Vazgeç', style: 'cancel' },
      {
        text: 'Aktar',
        onPress: () => void act(() => agencyNet.toMyAccount(agency.id), `${fmtD(n)} elmas hesabına geçti.`, () => void refreshWallet().catch(() => {})),
      },
    ]);
  };
  return (
    <Card style={{ gap: 10 }}>
      <View style={s.head}>
        <Ionicons name="business" size={18} color={colors.primaryText} />
        <Text style={s.title} numberOfLines={1}>
          Ajans komisyonu · {agency.name}
        </Text>
      </View>
      <View>
        <Text style={s.big}>{fmtD(d.balances.available)} 💎</Text>
        <Text style={s.dim}>çekilebilir · {fmtUsd(usdOf(d.balances.available))}{d.balances.calculating > 0 ? ` · hesaplanıyor ${fmtD(d.balances.calculating)}` : ''}</Text>
      </View>
      {d.policy.currencies.length > 1 && (
        <View style={s.chips}>
          {d.policy.currencies.map((x) => (
            <Pressable key={x} onPress={() => setCurrency(x)} style={[s.chip, cur === x && s.chipOn]} accessibilityRole="button" accessibilityState={{ selected: cur === x }}>
              <Text style={[s.chipText, cur === x && s.chipTextOn]}>{x}</Text>
            </Pressable>
          ))}
        </View>
      )}
      {/* Where to send it, while a request can be made (one open request at a time). */}
      {enough && !waiting && <PayoutAccountFields form={form} />}
      <Button title="Ödeme talep et" variant="money" icon="cash-outline" disabled={!enough || waiting || busy} onPress={ask} />
      {mine.show && <Button title="Hesabıma aktar" variant="tonal" icon="wallet-outline" disabled={!mine.ready || busy} onPress={toMine} />}
      {bank.show && (
        <Button
          title="Coins Bank'a aktar"
          variant="tonal"
          icon="swap-horizontal"
          disabled={!bank.ready || busy}
          onPress={() => router.push({ pathname: '/ajans/coins-bank', params: { id: agency.id, name: agency.name } })}
        />
      )}
      {/* One reason under the buttons: why Hesabıma aktar waits, else (when it can go) nothing about the bank's minimum. */}
      {(mine.show ? mine.why : bank.show ? bank.why : null) && <Text style={s.dim}>{mine.show ? mine.why : bank.why}</Text>}
      {payoneer && <PayoneerRow />}
      {agency.closed ? (
        <Text style={s.dim}>Ajansın kapatıldı. Kapanmadan önce kazandığın komisyonun son ödemesini isteyebilirsin; alt limit yok. Hesaplanan kısım dönem kapanınca eklenir.</Text>
      ) : (
        <Text style={s.dim}>En az {fmtD(d.policy.min_diamonds)} elmas ({fmtUsd(usdOf(d.policy.min_diamonds))}). Haftalık kazanılmış, henüz ödenmemiş komisyonun tamamı istenir.</Text>
      )}
      {open.map((p) => (
        <View key={p.id}>
          <Text style={s.dim}>
            {fmtDate(p.requestedAt)} · {fmtD(p.amount)} elmas · {p.statusLabel}
          </Text>
          {p.payTo && <Text style={s.dim}>{payToLine(p.payTo)}</Text>}
          {p.status === 'pending' && <Button title="Talebi iptal et" variant="ghost" small disabled={busy} onPress={() => cancel(p.id)} style={{ alignSelf: 'flex-start' }} />}
        </View>
      ))}
    </Card>
  );
}

const useStyles = makeStyles(({ colors }) => ({
  head: { flexDirection: 'row', alignItems: 'center', gap: 8 },
  title: { color: colors.text, fontWeight: '800', fontSize: 15, flex: 1 },
  big: { color: colors.text, fontWeight: '900', fontSize: 24 },
  dim: { color: colors.textDim, fontSize: 12.5, lineHeight: 17 },
  chips: { flexDirection: 'row', gap: 6 },
  chip: { paddingHorizontal: 14, paddingVertical: 6, borderRadius: 999, backgroundColor: colors.cardAlt },
  chipOn: { backgroundColor: colors.primary },
  chipText: { color: colors.text, fontWeight: '700', fontSize: 13 },
  chipTextOn: { color: '#fff' },
}));
