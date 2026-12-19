// Coins Bank in a live build (app/src/app/coins-bank.tsx), on the server's routes (server/api/jeton.mjs, through
// lib/live/jeton). Everyone sees the Coins Bank hesapları and reaches them by message, the way to buy coins outside the
// store; a host sells unlocked diamonds to one of them, who pays their value outside the app; a Coins Bank
// account sees its stock and sells coins to someone who paid it, with the payment's receipt number. The server
// decides and checks every amount, the stock, the lock and blocks either way; the checks here only say early what it
// will refuse. The demo's tabs (bonus credits, agency and BD books) are sample data and stay in the demo.
import Ionicons from '@expo/vector-icons/Ionicons';
import { LinearGradient } from 'expo-linear-gradient';
import { router } from '@/lib/router';
import { useEffect, useState } from 'react';
import { Pressable, ScrollView, View } from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';

import { Icon3D } from '@/components/Icon3D';
import { KeyboardAvoid } from '@/components/keyboard-avoid';
import { LoadError } from '@/components/load-error';
import { Text, TextInput } from '@/components/text';
import { Avatar, Button, Card, Header } from '@/components/ui';
import { RULES } from '@/data/rules';
import { showAlert } from '@/lib/alert';
import { lookup as lookupNo, type DiamondSaleIn, type JetonBuyer, type JetonTransfer, type UserCard } from '@/lib/api';
import { bankSaleError, diamondSaleError, diamondValueTl, filterBuyers, personLabel, saleMinShort, saleMinText, spacedNo, transferLine, wroteAgo } from '@/lib/coins-bank';
import { raw, shown as inLang } from '@/lib/i18n';
import { liveRules, liveSellMin, liveUsd as usd } from '@/lib/live/catalog-live';
import { message, myServerId, rememberUser } from '@/lib/live';
import { useLiveEarnings } from '@/lib/live/earnings';
import { jetonNow, markSalePaid, refreshJeton, returnDiamondSale, sellCoins, sellDiamonds, useJeton, type JetonStock } from '@/lib/live/jeton';
import { useServerWithdrawals } from '@/lib/live/withdraw';
import { offersCashOut } from '@/lib/withdraw-rules';
import { blockedFeature } from '@/lib/remote-control';
import { useApp } from '@/store';
import { makeStyles, useTheme } from '@/theme';

const fmt = (n: number) => n.toLocaleString('tr-TR');
const tl = (v: number) => `${v.toLocaleString('tr-TR', { minimumFractionDigits: 2, maximumFractionDigits: 2 })} TL`;
const dateOf = (iso: string) => new Date(iso).toLocaleDateString('tr-TR', { day: 'numeric', month: 'short', hour: '2-digit', minute: '2-digit' });
const digits = (t: string) => t.replace(/\D/g, '').slice(0, 10);
const COIN_PRESETS = [1_000, 5_000, 10_000, 50_000, 100_000];
const DIAMOND_PRESETS = [1_000, 10_000, 100_000];

export function LiveCoinsBank() {
  const { coins, blocked } = useApp();
  const data = useJeton();
  // Selling diamonds to a Coins Bank is taking money out (server streamer-rule.mjs).
  const cashOut = offersCashOut(true, useServerWithdrawals());
  // The store keeps the last good answer; nothing at all after a read means it failed.
  const [failed, setFailed] = useState(false);
  const styles = useStyles();
  const retry = () => {
    setFailed(false);
    void refreshJeton().then(() => setFailed(jetonNow() === null));
  };
  useEffect(() => {
    void refreshJeton().then(() => setFailed(jetonNow() === null));
  }, []);
  return (
    <SafeAreaView style={styles.safe}>
      <Header title="Coins Bank" />
      {/* The sale fields sit low in the scroll: the keyboard must not cover them (Android). */}
      <KeyboardAvoid style={{ flex: 1 }}>
        <ScrollView contentContainerStyle={styles.body} keyboardShouldPersistTaps="handled">
          <Balance coins={coins} stock={data?.mine ? data.stock : null} />
          {data === null ? (
            failed ? <LoadError text="Coins Bank bilgileri okunamadı." onRetry={retry} /> : <Text style={styles.dim}>Yükleniyor…</Text>
          ) : (
            <>
              {data.mine && <PayInfoCard />}
              {data.mine && <BankSale stock={data.stock?.coins ?? coins} buyers={data.buyers.filter((b) => !blocked.has(b.id))} />}
              {data.mine && data.sales && <IncomingSales sales={data.sales} returnDays={data.returnDays} />}
              {!data.mine && cashOut && <DiamondSale banks={data.banks} />}
              <Banks banks={data.banks} />
              <History rows={data.transfers} />
            </>
          )}
          <Rules />
        </ScrollView>
      </KeyboardAvoid>
    </SafeAreaView>
  );
}

function Balance({ coins, stock }: { coins: number; stock: JetonStock | null }) {
  const { colors, semantic, dark } = useTheme();
  const styles = useStyles();
  return (
    <LinearGradient colors={[colors.cardAlt, colors.card]} start={{ x: 0, y: 0 }} end={{ x: 1, y: 1 }} style={styles.hero}>
      <Text style={styles.heroLabel}>{stock ? 'Jeton stoğun' : 'Jeton bakiyesi'}</Text>
      <View style={{ flexDirection: 'row', alignItems: 'center', gap: 8 }}>
        <Icon3D name="coin" size={40} />
        <Text style={styles.heroN} numberOfLines={1} adjustsFontSizeToFit minimumFontScale={0.6}>
          {fmt(stock?.coins ?? coins)}
        </Text>
      </View>
      {stock ? (
        stock.channels.map((c) => (
          <Text key={c.channel} style={styles.heroSub}>
            {c.label}: {fmt(c.remaining)} jeton
          </Text>
        ))
      ) : (
        <>
          <Text style={styles.heroSub}>Jetonu mağazadan ya da bir Coins Bank&apos;tan alabilirsin. Nakde çevrilmez.</Text>
          <Pressable style={styles.heroBtn} onPress={() => router.push('/cuzdan')} accessibilityRole="button" accessibilityLabel="Jeton yükle">
            <Ionicons name="add-circle" size={18} color={dark ? colors.text : semantic.tonalText} />
            <Text style={styles.heroBtnText}>Jeton yükle</Text>
          </Pressable>
        </>
      )}
    </LinearGradient>
  );
}

/**
 * Whom the coins go to (owners, 29 Nov 2026: with many messages a row of names got confusing): anyone by their 8-digit
 * number (GET /api/lookup), or one of the people who wrote, in a list with their photo, number and when they wrote,
 * filtered by name or number. The one picked stays in a card of its own with their number until it is changed.
 */
function Recipient({ buyers, to, onPick }: { buyers: JetonBuyer[]; to: UserCard | null; onPick: (u: UserCard | null) => void }) {
  const { colors } = useTheme();
  const styles = useStyles();
  const [q, setQ] = useState('');
  const [all, setAll] = useState(false);
  const [found, setFound] = useState<UserCard | null>(null);
  const [looking, setLooking] = useState(false);
  const digitsOnly = q.replace(/[\s-]/g, '');
  const byNo = /^\d{8}$/.test(digitsOnly);
  const list = filterBuyers(buyers, q);
  const shown = all ? list : list.slice(0, 6);
  const findByNo = () => {
    if (looking) return;
    setLooking(true);
    setFound(null);
    lookupNo(digitsOnly)
      .then((r) => {
        if (!r) return showAlert('Bulunamadı', 'Bu numarada kimse yok: numarayı kontrol et.');
        if (r.user.id === myServerId()) return showAlert('Kendin', 'Kendine jeton gönderemezsin.');
        setFound({ id: r.user.id, name: r.user.name, avatarUrl: r.user.avatarUrl, publicNo: r.user.publicNo });
      })
      .catch((e) => showAlert('Bulunamadı', message(e)))
      .finally(() => setLooking(false));
  };
  const pick = (u: UserCard) => {
    onPick(u);
    setQ('');
    setFound(null);
    setAll(false);
  };
  if (to)
    return (
      <View style={styles.picked}>
        <Avatar uri={to.avatarUrl ?? undefined} size={44} />
        <View style={{ flex: 1 }}>
          <Text style={styles.rowTitle} numberOfLines={1}>
            {to.name}
          </Text>
          <Text style={styles.dim}>{to.publicNo ? `ID ${spacedNo(to.publicNo)}` : 'ID bilinmiyor'}</Text>
        </View>
        <Pressable onPress={() => onPick(null)} hitSlop={8} accessibilityRole="button" accessibilityLabel="Alıcıyı değiştir">
          <Text style={styles.link}>Değiştir</Text>
        </Pressable>
      </View>
    );
  return (
    <View style={{ gap: 8 }}>
      <View style={{ flexDirection: 'row', gap: 8 }}>
        <TextInput
          value={q}
          onChangeText={(t) => (setQ(t), setFound(null))}
          placeholder="Ad ya da 8 haneli ID"
          placeholderTextColor={colors.textDim}
          autoCorrect={false}
          style={[styles.input, { flex: 1 }]}
          accessibilityLabel="Alıcıyı ada ya da ID'ye göre ara"
        />
        {byNo && <Button title={looking ? 'Aranıyor…' : 'ID ile bul'} small onPress={findByNo} disabled={looking} />}
      </View>
      {found && (
        <Pressable style={styles.buyer} onPress={() => pick(found)} accessibilityRole="button" accessibilityLabel={`${found.name} seç`}>
          <Avatar uri={found.avatarUrl ?? undefined} size={36} />
          <View style={{ flex: 1 }}>
            <Text style={styles.rowTitle} numberOfLines={1}>
              {found.name}
            </Text>
            <Text style={styles.dim}>ID {spacedNo(found.publicNo)}</Text>
          </View>
          <Text style={styles.link}>Seç</Text>
        </Pressable>
      )}
      {buyers.length === 0 ? (
        <Text style={[styles.dim, { color: colors.gold }]}>Henüz sana yazan kimse yok. Alıcıyı ID’siyle bulabilirsin.</Text>
      ) : (
        <>
          <Text style={styles.dim}>{q.trim() ? `${list.length} kişi bulundu` : 'Sana son yazanlar'}</Text>
          {shown.map((b) => (
            <Pressable key={b.id} style={styles.buyer} onPress={() => pick(b)} accessibilityRole="button" accessibilityLabel={`${b.name} seç`}>
              <Avatar uri={b.avatarUrl ?? undefined} size={36} />
              <View style={{ flex: 1 }}>
                <Text style={styles.rowTitle} numberOfLines={1}>
                  {b.name}
                </Text>
                <Text style={styles.dim} numberOfLines={1}>
                  {[b.publicNo ? `ID ${spacedNo(b.publicNo)}` : null, wroteAgo(b.lastAt)].filter(Boolean).join(' · ')}
                </Text>
              </View>
              <Ionicons name="chevron-forward" size={16} color={colors.textDim} />
            </Pressable>
          ))}
          {list.length > shown.length && (
            <Pressable onPress={() => setAll(true)} accessibilityRole="button">
              <Text style={styles.link}>Tümünü göster ({list.length})</Text>
            </Pressable>
          )}
        </>
      )}
    </View>
  );
}

/** A Coins Bank's sale: whom (by ID, or someone who wrote to it), how many coins, the receipt of their payment. */
function BankSale({ stock, buyers }: { stock: number; buyers: JetonBuyer[] }) {
  const { colors } = useTheme();
  const styles = useStyles();
  const [to, setTo] = useState<UserCard | null>(null);
  const [amount, setAmount] = useState('');
  const [receipt, setReceipt] = useState('');
  const [note, setNote] = useState('');
  const [busy, setBusy] = useState(false);
  const n = Number(amount) || 0;
  const error = bankSaleError({ to: to?.id ?? null, coins: n, stock, paymentRef: receipt });
  const send = () => {
    if (busy || blockedFeature('jeton')) return;
    if (error) return showAlert('Gönderilemez', error);
    if (!to) return;
    showAlert('Jeton gönderilsin mi?', `${fmt(n)} jeton stoğundan ${to.name}${to.publicNo ? ` (ID ${spacedNo(to.publicNo)})` : ''} hesabına geçer.${receipt.trim() ? ` Dekont: ${receipt.trim()}.` : ''} Bu işlem geri alınamaz.`, [
      { text: 'Vazgeç', style: 'cancel' },
      {
        text: 'Gönder',
        onPress: () => {
          setBusy(true);
          sellCoins(to.id, n, receipt, note)
            .then((t) => {
              showAlert('Gönderildi', `${fmt(t?.coins ?? n)} jeton ${to.name} hesabına geçti. Kayıt iki tarafta da görünür.`);
              setAmount('');
              setReceipt('');
              setNote('');
              // The next sale picks its person again: never the last one's by mistake.
              setTo(null);
            })
            .catch((e) => showAlert('Gönderilemedi', message(e)))
            .finally(() => setBusy(false));
        },
      },
    ]);
  };
  return (
    <Card style={{ gap: 8 }}>
      <SectionTitle icon="swap-horizontal" title="Jeton sat" />
      <Text style={styles.dim}>Ödemeyi uygulama dışında aldıktan sonra jetonu buradan gönder. Alıcıyı 8 haneli ID’siyle bul ya da sana yazanlardan seç.</Text>
      {/* Since 29 Nov 2026 a host's diamonds reach the bank as diamonds (server/api/jeton.mjs sell-diamonds). */}
      <Text style={styles.dim}>Yayıncıların bozdurduğu elmaslar sana elmas olarak gelir; istediğinde Gelir › Çevir ile jetona çevirirsin. Bu elmaslar çekilmez ve başka Coins Bank’a bozdurulmaz.</Text>
      <Recipient buyers={buyers} to={to} onPick={setTo} />
      <View style={styles.chips}>
        {COIN_PRESETS.filter((p) => p <= stock).map((p) => (
          <Chip key={p} label={fmt(p)} on={n === p} onPress={() => setAmount(String(p))} />
        ))}
      </View>
      <TextInput value={amount} onChangeText={(t) => setAmount(digits(t))} keyboardType="number-pad" placeholder="Jeton miktarı" placeholderTextColor={colors.textDim} style={styles.input} />
      <TextInput value={receipt} onChangeText={setReceipt} maxLength={100} autoCapitalize="characters" autoCorrect={false} placeholder="Dekont veya havale numarası (isteğe bağlı)" placeholderTextColor={colors.textDim} style={styles.input} />
      <TextInput value={note} onChangeText={setNote} maxLength={200} placeholder="Alıcıya not (isteğe bağlı)" placeholderTextColor={colors.textDim} style={styles.input} />
      {n > 0 && !!error && <Text style={[styles.dim, { color: colors.red }]}>{error}</Text>}
      <Button title={busy ? 'Gönderiliyor…' : 'Jeton gönder'} icon="send" onPress={send} disabled={busy || !!error} />
    </Card>
  );
}

/** A host sells unlocked diamonds to a Coins Bank, which pays their value outside the app at once. */
function DiamondSale({ banks }: { banks: UserCard[] }) {
  const app = useApp();
  const server = useLiveEarnings();
  const { colors } = useTheme();
  const styles = useStyles();
  const [bank, setBank] = useState<UserCard | null>(null);
  const [amount, setAmount] = useState('');
  const [busy, setBusy] = useState(false);
  const ready = server.status === 'ready';
  const free = ready ? server.withdrawable : app.withdrawableDiamonds;
  const locked = ready ? server.locked : app.lockedDiamonds;
  // Someone without diamonds has nothing to sell: the card stays out of the way.
  if (free <= 0 && locked <= 0 && !app.isHost) return null;
  const n = Number(amount) || 0;
  // The server's minimum (Canlı ayarlar › sell_min_usd; owners, 18 Dec 2026: 10 USD); an older server's 100 diamonds.
  const min = liveSellMin();
  const error = diamondSaleError(n, free, liveRules(), min);
  const under = n > 0 && n < min.diamonds;
  const sell = () => {
    if (busy || blockedFeature('jeton')) return;
    if (!bank) return showAlert('Coins Bank seç', 'Elmaslarını bozduracağın Coins Bank’ı seç.');
    if (error) return showAlert('Bozdurulamaz', error);
    showAlert(`${bank.name} Coins Bank`, `${fmt(n)} elmas hemen ${bank.name} hesabına geçer. Karşılığı yaklaşık ${tl(diamondValueTl(n, liveRules()))}; ödemeyi Coins Bank uygulama dışında yapar. Onaylıyor musun?`, [
      { text: 'Vazgeç', style: 'cancel' },
      {
        text: 'Bozdur',
        onPress: () => {
          setBusy(true);
          sellDiamonds(bank.id, n)
            .then((t) => {
              showAlert('Bozduruldu', `${fmt(t.diamonds ?? n)} elmas ${bank.name} hesabına geçti. Sana ödeyeceği tutar: ${tl(t.valueTl ?? diamondValueTl(n, liveRules()))}. Ödeme için Coins Bank ile mesajlaş.`);
              setAmount('');
              server.reload();
            })
            .catch((e) => showAlert('Bozdurulamadı', message(e)))
            .finally(() => setBusy(false));
        },
      },
    ]);
  };
  return (
    <Card style={{ gap: 8 }}>
      <SectionTitle icon="flash" title="Anında bozdur" />
      <Text style={styles.dim}>
        Çekilebilir: {fmt(free)} 💎 (≈ {usd(free)}){locked > 0 ? ` · ${fmt(locked)} elmasın kilidi henüz açılmadı` : ''}. Coins Bank elmasının resmi değerini hemen öder; senden ücret kesilmez. {saleMinText(min)} bozdurulabilir.
      </Text>
      {banks.length === 0 ? (
        <Text style={[styles.dim, { color: colors.gold }]}>Şu an aktif Coins Bank yok.</Text>
      ) : (
        <View style={styles.chips}>
          {banks.map((b) => (
            <Chip key={b.id} label={b.name} on={bank?.id === b.id} onPress={() => setBank(bank?.id === b.id ? null : b)} />
          ))}
        </View>
      )}
      <View style={styles.chips}>
        {DIAMOND_PRESETS.filter((p) => p >= min.diamonds && p <= free).map((p) => (
          <Chip key={p} label={fmt(p)} on={n === p} onPress={() => setAmount(String(p))} />
        ))}
        {free >= min.diamonds && <Chip label="Tümü" on={n === free} onPress={() => setAmount(String(free))} />}
      </View>
      <TextInput value={amount} onChangeText={(t) => setAmount(digits(t))} keyboardType="number-pad" placeholder={saleMinText(min)} placeholderTextColor={colors.textDim} style={styles.input} />
      {n > 0 && <Text style={[styles.dim, { color: error ? colors.red : colors.green }]}>{error ?? `Coins Bank sana ödeyecek: ≈ ${tl(diamondValueTl(n, liveRules()))}`}</Text>}
      <Button title={busy ? 'Gönderiliyor…' : under ? saleMinShort(min) : "Coins Bank'a bozdur"} icon="flash-outline" onPress={sell} disabled={busy || !bank || !!error || banks.length === 0} />
    </Card>
  );
}

/** Reasons a bank picks with one tap (any other can be typed). */
const RETURN_REASONS = raw(['Yanlışlıkla bozduruldu', 'Ödeme yapılmadı', 'Satıcı vazgeçti']);
/** For an agency's earnings sent to me. */
const AGENCY_REASONS = raw(['Ödeme bilgisi yanlış', 'Ödeme yapılmadı', 'Ajans vazgeçti']);

/**
 * A Coins Bank's incoming diamond sales (Dec 2026): who sold (name and ID), the diamonds, their TL and the time, and
 * Kabul et / Reddet (owners, 18 Dec 2026: "kabul ettiyse ödendiğini anlarız"). Kabul et: the bank paid (jeton.mjs
 * markSalePaid; no Reddet after). Reddet: in full, once, within `returnDays` days, while the bank still holds the
 * diamonds (reverseDiamondSale): a host's go back to them, an agency's earnings to the agency's unpaid earnings.
 * Neither yet: Bekliyor.
 */
function IncomingSales({ sales, returnDays }: { sales: DiamondSaleIn[]; returnDays: number }) {
  const { colors } = useTheme();
  const styles = useStyles();
  const [open, setOpen] = useState<number | null>(null);
  const [reason, setReason] = useState('');
  const [busy, setBusy] = useState(false);
  const [all, setAll] = useState(false);
  const shown = all ? sales : sales.slice(0, 10);
  const give = (s: DiamondSaleIn) => {
    if (busy) return;
    const why = reason.trim();
    if (!why) return showAlert('Neden yaz', 'Reddetme nedenini seç ya da yaz; karşı tarafa da gider.');
    const owe = s.valueTl !== null ? ` (${tl(s.valueTl)} ödemen kalkar)` : '';
    showAlert(
      s.agency ? 'Ajans hak edişi reddedilsin mi?' : 'Bozdurma reddedilsin mi?',
      s.agency
        ? `${personLabel(s.from, 'Ajans sahibi')} ajansının ${fmt(s.diamonds)} elmaslık hak edişini reddet? Elmaslar hemen hesabından çıkar ve ajansın ödenmemiş kazancına döner${owe}. Ödeme yaptıysan reddetme. Bu işlem geri alınamaz.`
        : `${personLabel(s.from, 'Satıcı')} kişisinin ${fmt(s.diamonds)} elmasını reddet? Elmaslar hemen hesabından çıkar ve ona geri yüklenir${owe}. Ona ödeme yaptıysan reddetme. Bu işlem geri alınamaz.`,
      [
        { text: 'Vazgeç', style: 'cancel' },
        {
          text: 'Reddet',
          style: 'destructive',
          onPress: () => {
            setBusy(true);
            returnDiamondSale(s.id, why)
              .then(() => {
                showAlert(
                  'Reddedildi',
                  s.agency
                    ? `${fmt(s.diamonds)} elmas ajansın ödenmemiş kazancına döndü; ajans sahibine bildirim gitti.`
                    : `${fmt(s.diamonds)} elmas ${s.from?.name ?? 'satıcının'} hesabına geri yüklendi; kendisine bildirim gitti.`,
                );
                setOpen(null);
                setReason('');
              })
              .catch((e) => showAlert('Reddedilemedi', message(e)))
              .finally(() => setBusy(false));
          },
        },
      ],
    );
  };
  const pay = (s: DiamondSaleIn) => {
    if (busy) return;
    showAlert(
      'Kabul edilsin mi?',
      `${personLabel(s.from, s.agency ? 'Ajans sahibi' : 'Satıcı')} kişisine ${fmt(s.diamonds)} elmasın karşılığını${s.valueTl !== null ? ` (${tl(s.valueTl)})` : ''} ödedin mi? Kabul edilen bozdurma ödendi sayılır ve artık reddedilemez. Bu işlem geri alınamaz.`,
      [
        { text: 'Vazgeç', style: 'cancel' },
        {
          text: 'Kabul et',
          onPress: () => {
            setBusy(true);
            markSalePaid(s.id)
              .then(() => showAlert('Kabul edildi', 'Bozdurma kabul edildi, ödendi sayılıyor.'))
              .catch((e) => showAlert('Kabul edilemedi', message(e)))
              .finally(() => setBusy(false));
          },
        },
      ],
    );
  };
  return (
    <Card style={{ gap: 4 }}>
      <SectionTitle icon="diamond" title="Gelen bozdurmalar" />
      <Text style={styles.dim}>{`Sana elmas bozduranlar ve ajans hak edişleri. Ödemeyi yapınca Kabul et; yanlış geleni, ödeme yapmadıysan ${returnDays} gün içinde Reddet. Reddetmek için elmaslar hesabında durmalı.`}</Text>
      {sales.length === 0 ? (
        <Text style={[styles.dim, { paddingVertical: 8 }]}>Henüz sana elmas bozduran olmadı.</Text>
      ) : (
        shown.map((s) => (
          <View key={s.id} style={{ paddingVertical: 6, gap: 6 }}>
            <View style={styles.row}>
              <View style={{ flex: 1 }}>
                <Text style={styles.rowTitle} numberOfLines={1}>
                  {personLabel(s.from, 'Silinmiş hesap')}
                </Text>
                <Text style={styles.dim} numberOfLines={2}>
                  {[s.valueTl !== null ? tl(s.valueTl) : null, dateOf(s.createdAt), s.agency ? 'Ajans hak edişi' : null, s.returned ? `Reddedildi${s.returned.byBank ? '' : ' (yönetim)'}` : null].filter(Boolean).join(' · ')}
                </Text>
                {!!s.paidAt && (
                  <Text style={[styles.dim, { color: colors.green }]} numberOfLines={1}>
                    {`✓ Kabul edildi · Ödendi · ${dateOf(s.paidAt)}${s.paidBy && !s.paidBy.byBank ? ' (yönetim)' : ''}`}
                  </Text>
                )}
                {!s.paidAt && !s.returned && s.payable !== undefined && (
                  <Text style={[styles.dim, { color: colors.gold }]} numberOfLines={1}>
                    Bekliyor
                  </Text>
                )}
              </View>
              <Text style={[styles.amount, { color: s.returned ? colors.textDim : colors.green }]}>{`${s.returned ? '' : '+'}${fmt(s.diamonds)} 💎`}</Text>
            </View>
            {open !== s.id && (s.payable || (!s.returned && !s.paidAt && s.returnable)) && (
              <View style={{ flexDirection: 'row', gap: 16 }}>
                {s.payable && (
                  <Pressable onPress={() => pay(s)} disabled={busy} accessibilityRole="button" accessibilityLabel={`${s.from?.name ?? 'Satıcı'} bozdurmasını kabul et`}>
                    <Text style={styles.link}>Kabul et</Text>
                  </Pressable>
                )}
                {!s.returned && !s.paidAt && s.returnable && (
                  <Pressable onPress={() => (setOpen(s.id), setReason(''))} accessibilityRole="button" accessibilityLabel={`${s.from?.name ?? 'Satıcı'} bozdurmasını reddet`}>
                    <Text style={[styles.link, { color: colors.red }]}>Reddet</Text>
                  </Pressable>
                )}
              </View>
            )}
            {!s.returned && !s.paidAt && !s.returnable && !!s.why && <Text style={styles.dim}>{s.why}</Text>}
            {open === s.id && (
              <View style={{ gap: 8 }}>
                <View style={styles.chips}>
                  {(s.agency ? AGENCY_REASONS : RETURN_REASONS).map((r) => (
                    <Chip key={r} label={inLang(r)} on={reason === r} onPress={() => setReason(r)} />
                  ))}
                </View>
                <TextInput value={reason} onChangeText={setReason} maxLength={150} placeholder="Reddetme nedeni" placeholderTextColor={colors.textDim} style={styles.input} />
                <View style={{ flexDirection: 'row', gap: 8 }}>
                  <View style={{ flex: 1 }}>
                    <Button title="Vazgeç" small variant="tonal" onPress={() => setOpen(null)} disabled={busy} />
                  </View>
                  <View style={{ flex: 1 }}>
                    <Button title={busy ? 'Reddediliyor…' : 'Reddet'} icon="arrow-undo" small variant="danger" onPress={() => give(s)} disabled={busy || !reason.trim()} />
                  </View>
                </View>
              </View>
            )}
          </View>
        ))
      )}
      {sales.length > shown.length && (
        <Pressable onPress={() => setAll(true)} accessibilityRole="button">
          <Text style={styles.link}>Tümünü göster ({sales.length})</Text>
        </Pressable>
      )}
    </Card>
  );
}

/** The Coins Bank hesapları and how to reach them: their profile and a message. */
function Banks({ banks }: { banks: UserCard[] }) {
  const { colors } = useTheme();
  const styles = useStyles();
  const open = (b: UserCard, to: 'profile' | 'chat') => {
    rememberUser(b);
    router.push(to === 'chat' ? `/sohbet/${b.id}` : `/kullanici/${b.id}`);
  };
  return (
    <Card style={{ gap: 4 }}>
      <SectionTitle icon="storefront" title="Coins Bank hesapları" />
      <Text style={styles.dim}>Jeton almak ya da elmasını bozdurmak için bir Coins Bank ile mesajlaş. Ödeme uygulama dışında yapılır; jeton veya elmas aktarımının kaydı iki tarafta da görünür.</Text>
      {banks.length === 0 ? (
        <Text style={[styles.dim, { paddingVertical: 8 }]}>Şu an aktif Coins Bank yok.</Text>
      ) : (
        banks.map((b) => (
          <View key={b.id} style={styles.row}>
            <Pressable onPress={() => open(b, 'profile')} accessibilityRole="button" accessibilityLabel={`${b.name} profili`}>
              <Avatar uri={b.avatarUrl ?? undefined} size={40} name={b.name} />
            </Pressable>
            <Text style={[styles.rowTitle, { flex: 1 }]} numberOfLines={1}>
              {b.name}
            </Text>
            <Pressable onPress={() => open(b, 'chat')} style={styles.msgBtn} accessibilityRole="button" accessibilityLabel={`${b.name} kişisine mesaj gönder`}>
              <Ionicons name="chatbubble-ellipses-outline" size={16} color={colors.primaryText} />
              <Text style={styles.link}>Mesaj</Text>
            </Pressable>
          </View>
        ))
      )}
    </Card>
  );
}

function History({ rows }: { rows: JetonTransfer[] }) {
  const { colors } = useTheme();
  const styles = useStyles();
  const me = myServerId();
  return (
    <Card style={{ gap: 4 }}>
      <SectionTitle icon="receipt" title="İşlemlerim" />
      {rows.length === 0 ? (
        <Text style={[styles.dim, { paddingVertical: 8 }]}>Henüz Coins Bank işlemin yok.</Text>
      ) : (
        rows.slice(0, 50).map((t) => {
          const x = transferLine(t, me);
          return (
            <View key={t.id} style={styles.row}>
              <View style={{ flex: 1 }}>
                <Text style={styles.rowTitle}>{x.title}</Text>
                <Text style={styles.dim} numberOfLines={2}>
                  {x.detail} · {dateOf(t.createdAt)}
                </Text>
              </View>
              <Text style={[styles.amount, { color: x.incoming ? colors.green : colors.text }]}>{x.amount}</Text>
            </View>
          );
        })
      )}
    </Card>
  );
}

function Rules() {
  const { semantic } = useTheme();
  const styles = useStyles();
  return (
    <View style={styles.note}>
      <Ionicons name="information-circle" size={16} color={semantic.diamondText} />
      <Text style={[styles.dim, { flex: 1 }]}>
        {`Coins Bank jetonuyla gönderilen hediyelerin elması ${RULES.jetonPendingDays} gün, mağaza jetonundan gelenlerinki ${RULES.pendingDays} gün kilitli kalır. Yalnız kilidi açılmış elmas bozdurulabilir. Coins Bank'a bozdurulan elmas karşılığını o hesap öder; uygulama aracılık etmez.`}
      </Text>
    </View>
  );
}

/**
 * A Coins Bank's own WhatsApp number and IBANs (owners, 14 Dec 2026): saved once in Ödeme bilgilerim
 * (app/coins-bank-odeme.tsx), sent into a chat with the wallet button next to the message box.
 */
function PayInfoCard() {
  const styles = useStyles();
  return (
    <Card style={{ gap: 8 }}>
      <SectionTitle icon="card" title="Ödeme bilgilerim" />
      <Text style={styles.dim}>WhatsApp numaranı ve IBAN’larını bir kez kaydet; sohbette cüzdan düğmesiyle tek dokunuşla gönder. Alıcı WhatsApp’a tek dokunuşla geçer, IBAN’ı tek dokunuşla kopyalar.</Text>
      <Button title="Ödeme bilgilerimi düzenle" icon="create-outline" small variant="tonal" onPress={() => router.push('/coins-bank-odeme')} />
    </Card>
  );
}

function SectionTitle({ icon, title }: { icon: keyof typeof Ionicons.glyphMap; title: string }) {
  const { colors } = useTheme();
  const styles = useStyles();
  return (
    <View style={styles.sectionTitle}>
      <Ionicons name={icon} size={16} color={colors.primaryText} />
      <Text style={styles.sectionText}>{title}</Text>
    </View>
  );
}

function Chip({ label, on, onPress }: { label: string; on: boolean; onPress: () => void }) {
  const styles = useStyles();
  return (
    <Pressable onPress={onPress} style={[styles.chip, on && styles.chipOn]} accessibilityRole="button" accessibilityState={{ selected: on }}>
      <Text style={[styles.chipText, on && { color: '#fff' }]} numberOfLines={1}>
        {label}
      </Text>
    </Pressable>
  );
}

// Light scheme only: the soft card shadow (dark cards stand out by color), as the demo screen draws it.
const LIGHT_SHADOW = '0 1px 2px rgba(64,20,40,0.05), 0 6px 16px rgba(64,20,40,0.06)';

const useStyles = makeStyles(({ colors, semantic, ink, dark }) => ({
  safe: { flex: 1, backgroundColor: colors.bg },
  body: { padding: 16, gap: 12, paddingBottom: 48 },
  hero: { borderRadius: 24, padding: 20, gap: 4, borderWidth: 1, borderColor: colors.border, ...(dark ? {} : { boxShadow: LIGHT_SHADOW }) },
  heroLabel: { color: ink(0.9), fontSize: 14 },
  heroN: { color: colors.text, fontSize: 36, fontWeight: '900', flexShrink: 1 },
  heroSub: { color: ink(0.8), fontSize: 12 },
  heroBtn: { flexDirection: 'row', alignItems: 'center', justifyContent: 'center', gap: 6, marginTop: 12, borderWidth: 1.5, borderColor: dark ? ink(0.85) : 'rgba(184,31,102,0.45)', borderRadius: 999, paddingVertical: 10, backgroundColor: dark ? ink(0.12) : semantic.tonal },
  heroBtnText: { color: dark ? colors.text : semantic.tonalText, fontWeight: '800', fontSize: 15 },
  sectionTitle: { flexDirection: 'row', alignItems: 'center', gap: 6, flexShrink: 1 },
  sectionText: { color: colors.text, fontSize: 15, fontWeight: '800', flexShrink: 1 },
  row: { flexDirection: 'row', alignItems: 'center', gap: 10, paddingVertical: 6 },
  rowTitle: { color: colors.text, fontSize: 14, fontWeight: '600' },
  amount: { color: colors.text, fontWeight: '800', fontSize: 14 },
  dim: { color: colors.textDim, fontSize: 12, lineHeight: 17 },
  chips: { flexDirection: 'row', flexWrap: 'wrap', gap: 8 },
  buyer: { flexDirection: 'row', alignItems: 'center', gap: 10, paddingVertical: 8, paddingHorizontal: 10, borderRadius: 12, backgroundColor: colors.cardAlt },
  picked: { flexDirection: 'row', alignItems: 'center', gap: 12, padding: 12, borderRadius: 14, borderWidth: 1.5, borderColor: colors.primary, backgroundColor: colors.cardAlt },
  chip: { paddingHorizontal: 12, paddingVertical: 7, borderRadius: 999, backgroundColor: colors.cardAlt, borderWidth: 1, borderColor: colors.border, maxWidth: 180 },
  chipOn: { backgroundColor: colors.primary, borderColor: colors.primary },
  chipText: { color: colors.textDim, fontWeight: '700', fontSize: 12 },
  input: { backgroundColor: colors.cardAlt, borderRadius: 12, paddingHorizontal: 12, paddingVertical: 11, color: colors.text, fontSize: 14, borderWidth: 1, borderColor: colors.border },
  link: { color: colors.primaryText, fontWeight: '700' },
  msgBtn: { flexDirection: 'row', alignItems: 'center', gap: 4, paddingHorizontal: 12, paddingVertical: 8, borderRadius: 999, backgroundColor: colors.cardAlt },
  note: { flexDirection: 'row', gap: 6, alignItems: 'flex-start', backgroundColor: 'rgba(56,189,248,0.08)', borderRadius: 12, padding: 10 },
}));
