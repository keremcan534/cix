import Ionicons from '@expo/vector-icons/Ionicons';
import { LinearGradient } from 'expo-linear-gradient';
import { router } from '@/lib/router';
import { useCallback, useEffect, useRef, useState, type ComponentRef } from 'react';
import { AppState, FlatList, Pressable, ScrollView, StyleSheet, View, type LayoutChangeEvent } from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';

import { LoadError } from '@/components/load-error';
import { Text } from '@/components/text';
import { RECHARGE_PACKS } from '@/data/status';
import { noteShopStep } from '@/lib/api';
import { noteMeasure } from '@/lib/google-measure-core';
import { goBack } from '@/lib/nav';
import { showAlert } from '@/lib/alert';
import { useApp } from '@/store';
import { makeStyles, useTheme } from '@/theme';
import { SCENES } from '@/components/fx/scenes';
import { Backdrop } from '@/components/fx/surface';

import { Coins } from '@/components/fx/coins';
import { CardPayWindow, type PayPage } from '@/components/card-pay-window';
import { AccountStrip, Balance, Band, CustomRow, CustomSheet, MoreRow, NIGHT, PackCard, PackGrid, PaidWith, PayButton, PayTabs, Sums, VipRow } from '@/components/coin-shop';
import { cosmeticById } from '@/data/catalog';
import { publicIdOf } from '@/data/profile';
import { customPick, giftPctOfPacks, tl, type CardPick } from '@/lib/card-pay';
import { bestValue, packLayout, shelved, shownPrice } from '@/lib/coin-shop-look';
import { vipLevelsOf } from '@/lib/levels-live-core';
import { useLevels } from '@/lib/live/levels-live';
import { vipNext } from '@/lib/vip-next';
import { successHaptic } from '@/lib/haptics';
import { IS_DEMO } from '@/lib/build';
import { raw, shown } from '@/lib/i18n';
import { liveMode, liveTopup, message, refreshWallet, TEST_PACKS } from '@/lib/live';
import { LEDGER_PAGE, useLiveLedger } from '@/lib/live/earnings';
import { useReadyOffer } from '@/lib/live/call-ready';
import { useServerSpendLimit } from '@/lib/live/spend-limit';
import { coinsAddedOn, ledgerTime } from '@/lib/ledger-view';
import { buyCoins, openShop, STORE, useShop } from '@/lib/live/billing';
import { activeCampaign, campaignCoins, useLiveCatalog } from '@/lib/live/catalog-live';
import { fmtIstanbul } from '@/lib/live-settings-format';
import { outcomeAlert, shopNotice } from '@/lib/live/billing-core';
import { openLegal } from '@/lib/legal';
import { firstBonusOf } from '@/lib/invite-view';
import { refreshRewards, useRewards } from '@/lib/live/rewards';
import { blockedFeature } from '@/lib/remote-control';
import { today } from '@/lib/persist';
import { stampLabel } from '@/lib/tr';
import { RowSkeleton, Skeletons } from '@/components/fx/skeleton';
import { CARD_WAY, finishCardPayment, refreshCardStore, startCardPayment, useCardStore, type CardPayment } from '@/lib/live/billing-choice';

/** A pack as its card shows it, whichever way it is paid. */
type ShownPack = { id: string; coins: number; gift?: number; price: string; tag?: string; popular?: boolean };

export default function WalletScreen() {
  const { coins, buyPack, firstBuys, ledger, spentToday, settings, svipXp, addCoins, me, equipped } = useApp();
  const specialId = cosmeticById(equipped.specialId);
  const [tab, setTab] = useState<'buy' | 'history'>('buy');
  const [filter, setFilter] = useState<'coin' | 'diamond'>('coin');
  const [processing, setProcessing] = useState<string | null>(null);
  // Live mode: the real packs through Google Play (lib/live/billing), and the server's free test packs only
  // while the server allows them (ALLOW_TEST_TOPUP=1, at most 50.000 coins a day).
  const live = liveMode();
  const shop = useShop();
  // Live mode: the campaign the owner runs from Canlı ayarlar (extra coins on every store pack, credited by the
  // server at the store's purchase time; test packs never get it). Shown only while it runs.
  const liveCat = useLiveCatalog();
  const [now, setNow] = useState(() => Date.now());
  useEffect(() => {
    if (!live) return;
    // A minute is enough: the badge goes away soon after the campaign ends (the server decides either way).
    const t = setInterval(() => setNow(Date.now()), 60_000);
    return () => clearInterval(t);
  }, [live]);
  const campaign = live ? activeCampaign(now, liveCat) : null;
  // Live mode: which packs still carry my first-purchase gift (server/api/referrals.mjs; the server pays it).
  const rewards = useRewards();
  useEffect(() => {
    if (live) void openShop();
  }, [live]);
  // Live mode: the history is the server's ledger (its refs), read when the tab opens; the balance is re-read here
  // so a failed read says so instead of showing the last number as if it were current.
  const history = useLiveLedger(live && tab === 'history');
  const [walletError, setWalletError] = useState(false);
  const readWallet = () => void refreshWallet().then(() => setWalletError(false), () => setWalletError(true));
  useEffect(() => {
    if (live) readWallet();
  }, [live]);
  // The "Kredi kartı" tab (lib/live/billing-choice): only while the server and Google Play allow it; without it the
  // screen is Google Play's (or the App Store's) alone. On the iPhone build we sign ourselves the App Store can't sell, so
  // while the card is on it has the screen to itself, without tabs. Back in the app, the balance is read again.
  const card = useCardStore();
  useEffect(() => {
    if (!live) return;
    void refreshCardStore();
    const sub = AppState.addEventListener('change', (s) => {
      if (s === 'active') readWallet();
    });
    return () => sub.remove();
  }, [live]);
  const [way, setWay] = useState<'play' | 'card'>('play');
  const cardOnly = CARD_WAY === 'direct';
  const cardShop = card.on && (cardOnly || way === 'card') ? card.shop : null;

  const { colors, dark } = useTheme();
  // The amounts of Hareketler stand straight on the daylight photo in the light theme: a deeper green and red read there.
  const sums = dark ? { plus: colors.green, minus: colors.red } : { plus: '#166534', minus: '#A61E2A' };
  const styles = useStyles();
  // Jeton Yükle has its own night look in every colour scheme; the coin shower rests with motion reduced or effects off.
  const lux = tab === 'buy';
  const calm = settings.reduceMotion || settings.effectsOff;
  const [box, setBox] = useState({ w: 0, h: 0 });
  const onLayout = (e: LayoutChangeEvent) => setBox({ w: Math.round(e.nativeEvent.layout.width), h: Math.round(e.nativeEvent.layout.height) });
  // Coins arrived (a purchase, a top-up): the balance counts up (Balance) and gold bursts over the screen.
  const [burst, setBurst] = useState(0);
  const onArrive = useCallback(() => {
    successHaptic();
    setBurst((b) => b + 1);
  }, []);

  // --- What is on sale ---------------------------------------------------------------------------------------------
  const storePacks: ShownPack[] = !live
    ? RECHARGE_PACKS.map((p) => {
        const first = !!p.firstBonus && !firstBuys.has(p.id);
        return { id: p.id, coins: p.coins, gift: first ? p.firstBonus : undefined, price: p.price, tag: first ? 'Hoş geldin' : undefined };
      })
    : shop.status === 'ready'
      ? shop.packs.map((p) => {
          // The server's first-purchase gift for this pack while I haven't bought it (GET /api/rewards).
          const first = firstBonusOf(rewards, p.productId);
          const more = campaign ? campaignCoins(p.coins, campaign.percent) : 0;
          return { id: p.productId, coins: p.coins, gift: first + (p.extra ?? 0) + more || undefined, price: p.price, tag: first > 0 ? 'Hoş geldin' : campaign ? `+%${campaign.percent} kampanya` : p.extra ? 'Ek jetonlu' : undefined, popular: p.popular };
        })
      : [];
  const best = bestValue(storePacks.map((p) => ({ key: p.id, coins: p.coins + (live ? (shop.packs.find((x) => x.productId === p.id)?.extra ?? 0) : 0), price: p.price })));
  const packs: ShownPack[] = (cardShop ? cardShop.packs.map((p): ShownPack => ({ id: p.code, coins: p.coins, gift: p.bonusCoins || undefined, price: tl(p.priceKurus), popular: p.popular })) : storePacks).map((p) => ({
    ...p,
    price: shownPrice(p.price),
    tag: p.tag ?? (p.popular ? 'Popüler' : !cardShop && p.id === best ? 'En avantajlı' : undefined),
  }));
  // İlk alıcılar (server/api/ad-buyers.mjs): the packs were on the screen, once for each opening of this page.
  const noted = useRef(false);
  const onShow = live && tab === 'buy' && packs.length > 0;
  useEffect(() => {
    if (!onShow || noted.current) return;
    noted.current = true;
    noteShopStep('view');
    noteMeasure('coin_store_view');
  }, [onShow]);
  // By card there are more packs than three rows take: the last ones wait behind "Diğer 3 paketi göster".
  const [more, setMore] = useState(false);
  const shelf = cardShop ? shelved(packs) : { shown: packs, hidden: [] };
  const testPacks: ShownPack[] = live && shop.testTopup && !cardShop ? RECHARGE_PACKS.filter((p) => TEST_PACKS.includes(p.coins)).map((p) => ({ id: p.id, coins: p.coins, price: 'Ücretsiz' })) : [];
  const giftPct = cardShop ? giftPctOfPacks(cardShop.packs) : null;

  // --- The chosen pack ---------------------------------------------------------------------------------------------
  const [picked, setPicked] = useState<{ play: string | null; card: string | null }>({ play: null, card: null });
  const [amount, setAmount] = useState<number | null>(null);
  const [writing, setWriting] = useState(false);
  const side = cardShop ? 'card' : 'play';
  const onPick = useCallback((id: string) => setPicked((p) => ({ ...p, [side]: id })), [side]);
  const custom = cardShop?.custom && amount ? customPick(cardShop.custom, amount) : null;
  const customOn = picked.card === 'custom' && !!cardShop && !!custom?.ok;
  // The second pack until one is chosen, as the owners drew it; a pack taken off sale gives its place back to it.
  const chosen = customOn ? null : ([...packs, ...testPacks].find((p) => p.id === picked[side]) ?? packs[1] ?? packs[0] ?? null);
  const cardPick: CardPick | null = !cardShop ? null : customOn && custom?.ok ? custom.pick : (cardShop.packs.find((p) => p.code === chosen?.id) ?? null);

  // What the choice adds, and what it does for my VIP level: only paid coins are points, not their gift.
  const free = !!chosen && testPacks.some((p) => p.id === chosen.id);
  const total = cardPick ? cardPick.coins + cardPick.bonusCoins : chosen ? chosen.coins + (chosen.gift ?? 0) : 0;
  const vip = vipNext(vipLevelsOf(useLevels()), svipXp, free ? 0 : (cardPick?.coins ?? chosen?.coins ?? 0));

  // --- Buying ------------------------------------------------------------------------------------------------------
  // Live mode: Google Play takes the payment; the coins arrive only with the server's answer.
  const buyLive = (productId: string) => {
    if (processing || blockedFeature('purchases')) return;
    setProcessing(productId);
    buyCoins(productId)
      .then((o) => {
        const a = outcomeAlert(o, STORE);
        if (a) showAlert(a.title, a.body);
      })
      .finally(() => {
        setProcessing(null);
        // A bought pack loses its "Hoş geldin" tag.
        void refreshRewards();
      });
  };
  // The demo's packs, and the test server's free ones.
  const buyDemo = (id: string) => {
    const pack = RECHARGE_PACKS.find((x) => x.id === id);
    // A second tap while the store payment is pending must not charge twice.
    if (!pack || processing || blockedFeature('topup')) return;
    setProcessing(pack.id);
    // Live mode, test packs: the server credits a free test pack, so every phone sees the same balance.
    if (liveMode()) {
      liveTopup(pack.coins)
        .then(() => showAlert('Jeton yüklendi', `${pack.coins.toLocaleString('tr-TR')} test jetonu hesabına eklendi. Gerçek ödeme alınmadı.`))
        .catch((e) => showAlert('Yüklenemedi', message(e)))
        .finally(() => setProcessing(null));
      return;
    }
    // Prototype: no real payment; simulate the store confirmation delay, then credit.
    setTimeout(() => {
      const total = buyPack(pack.id);
      setProcessing(null);
      showAlert('Başarılı 🎉', `${total.toLocaleString('tr-TR')} jeton hesabına eklendi. +${pack.coins.toLocaleString('tr-TR')} VIP puanı. (Demo – gerçek ödeme alınmadı)`);
    }, 1200);
  };
  // By card: Google's information screen, then the payment page in the app's own window (components/card-pay-window).
  const [page, setPage] = useState<PayPage | null>(null);
  const paying = useRef<CardPayment | null>(null);
  const buyCard = (pick: CardPick) => {
    if (processing || blockedFeature('purchases')) return;
    setProcessing('card');
    startCardPayment(pick)
      .then((o) => {
        if (o.kind === 'failed') showAlert('Ödeme açılamadı', o.message);
        if (o.kind !== 'pay') return setProcessing(null);
        paying.current = o.payment;
        setPage({ title: 'Kartla ödeme', url: o.payment.checkoutUrl, returnPath: o.payment.returnPath });
      })
      .catch(() => setProcessing(null));
  };
  const onPageClosed = (returned: boolean) => {
    const p = paying.current;
    paying.current = null;
    setPage(null);
    if (!p) return;
    // Closed by the person: the button is theirs again at once, the order is still asked about quietly.
    if (!returned) setProcessing(null);
    finishCardPayment(p, returned)
      .then((o) => {
        if (o.title && o.body) showAlert(o.title, o.body);
      })
      .finally(() => returned && setProcessing(null));
  };
  const onPay = () => {
    if (cardPick) buyCard(cardPick);
    else if (chosen && live && !free) buyLive(chosen.id);
    else if (chosen) buyDemo(chosen.id);
  };
  // A streamer's call was cut because I had no coins: with coins in, and no payment or window open, "Jetonun hazır" comes
  // in this screen's place (app/jeton-hazir).
  useReadyOffer(live && !processing && !page && !writing, coins, () => router.replace('/jeton-hazir'));
  // The sale's terms, in the same window. The hosts and paths are the server's.
  const openSale = (title: string, url: string) => setPage({ title, url, returnPath: null });

  // --- The room there is: every pack on the screen at once ---------------------------------------------------------
  const [view, setView] = useState(0);
  const tight = view > 0 && view < 470;
  // A short phone with its own bars: the card's packs come without their heading.
  const tiny = view > 0 && view < 400;
  // Opening the rest keeps the cards' size: the list scrolls instead.
  const rows = Math.ceil(shelf.shown.length / 3);
  const moreH = shelf.hidden.length ? (tight ? 24 : 32) : 0;
  const vipH = tiny ? 24 : tight ? 28 : 34;
  // Google Play's terms stand whole above the summary where there is room; on a short phone they are scrolled to.
  const legalH = cardShop ? 0 : view >= 540 ? 58 : 0;
  const gifts = packs.some((p) => p.gift);
  const customH = cardShop?.custom ? (tiny ? 28 : tight ? 32 : 40) : 0;
  const bandH = cardShop ? (giftPct ? (tiny ? 36 : tight ? 50 : view < 690 ? 84 : 104) : 0) : tight ? 72 : 116;
  const headH = tiny && cardShop ? 0 : tight ? 24 : 32;
  const look = packLayout(view - bandH - headH - (cardShop ? 46 : 0) - (customH ? customH + 8 : 0) - (moreH ? moreH + 6 : 0) - (tiny && cardShop ? 0 : vipH + 8) - legalH - 8, rows, gifts ? 3 : 2);

  const list = useRef<ComponentRef<typeof ScrollView>>(null);
  // The packs just opened are brought onto the screen once they are laid out.
  const opened = useRef(false);
  const onMore = () => {
    opened.current = !more;
    // Closing over a chosen pack would hide what the button buys: the choice goes back to the first ones.
    if (more && shelf.hidden.some((p) => p.id === picked.card)) setPicked((p) => ({ ...p, card: null }));
    setMore(!more);
  };

  const listed = ledger.filter((r) => r.currency === filter);
  const day = today();
  // Live mode: today's spending and the limit as the server counts them (server/api/spend-limit.mjs).
  const serverLimit = useServerSpendLimit();
  const spent = live && serverLimit ? serverLimit.spentToday : spentToday;
  const limitShown = live ? (serverLimit?.limit ?? 0) : 0;
  const loadedToday = live ? coinsAddedOn(history.rows) : ledger.filter((r) => r.currency === 'coin' && r.amount > 0 && r.day === day).reduce((x, r) => x + r.amount, 0);
  const serverRows = history.rows.filter((r) => r.currency === filter);

  return (
    <SafeAreaView style={{ flex: 1, backgroundColor: lux ? NIGHT.bg[2] : colors.bg }} onLayout={onLayout}>
      {lux ? <LinearGradient colors={NIGHT.bg} locations={[0, 0.4, 1]} style={StyleSheet.absoluteFill} /> : <Backdrop scene={SCENES.wallet} />}
      <View style={styles.header}>
        <Pressable onPress={() => goBack()} hitSlop={10} accessibilityLabel="Geri">
          <Ionicons name="arrow-back" size={25} color={lux ? NIGHT.text : colors.text} />
        </Pressable>
        <Text style={[styles.title, { flex: 1, marginLeft: 14 }, lux && { color: NIGHT.text }]}>{tab === 'buy' ? 'Jeton Yükle' : 'Hareketler'}</Text>
        <Pressable onPress={() => setTab(tab === 'buy' ? 'history' : 'buy')} hitSlop={8} accessibilityLabel={tab === 'buy' ? 'Hareketler' : 'Jeton Yükle'} style={{ marginRight: 18 }}>
          <Ionicons name={tab === 'buy' ? 'time-outline' : 'wallet-outline'} size={24} color={lux ? NIGHT.text : colors.text} />
        </Pressable>
        <Pressable onPress={() => router.push({ pathname: '/destek', params: { kategori: raw('Ödeme') } })} hitSlop={8} accessibilityLabel="Destek">
          <Ionicons name="headset-outline" size={24} color={lux ? NIGHT.text : colors.text} />
        </Pressable>
      </View>

      {tab === 'history' ? (
        <>
          <Text style={[styles.note, { marginBottom: 8 }]}>
            Bugün: 🪙 {spent.toLocaleString('tr-TR')} harcandı · 🪙 {loadedToday.toLocaleString('tr-TR')} eklendi
            {limitShown ? ` · Limit ${limitShown.toLocaleString('tr-TR')}` : ''}
          </Text>
          <View style={{ flexDirection: 'row', gap: 8, paddingHorizontal: 16, marginBottom: 8 }}>
            {(
              [
                ['coin', '🪙 Jeton'],
                ['diamond', '💎 Elmas'],
              ] as const
            ).map(([k, l]) => (
              <Pressable key={k} onPress={() => setFilter(k)} hitSlop={{ top: 7, bottom: 7 }} style={[styles.chip, filter === k && { backgroundColor: colors.primary }]}>
                <Text style={{ color: filter === k ? '#fff' : colors.text, fontWeight: '700', fontSize: 12 }}>{l}</Text>
              </Pressable>
            ))}
          </View>
          {live ? (
            history.status === 'error' ? (
              <LoadError text="Hareketler sunucudan okunamadı." onRetry={history.reload} style={{ marginHorizontal: 16 }} />
            ) : (
              <FlatList
                data={serverRows}
                keyExtractor={(r) => String(r.id)}
                contentContainerStyle={{ paddingHorizontal: 16, paddingBottom: 30 }}
                ListEmptyComponent={
                  history.status === 'ready' ? (
                    <Text style={[styles.note, { marginTop: 30 }]}>Henüz hareket yok.</Text>
                  ) : (
                    <Skeletons count={5} gap={4} style={{ paddingTop: 12 }}>
                      <RowSkeleton face={36} />
                    </Skeletons>
                  )
                }
                ListFooterComponent={history.rows.length >= LEDGER_PAGE ? <Text style={[styles.note, { marginTop: 12 }]}>Son {LEDGER_PAGE} hareket gösteriliyor.</Text> : undefined}
                renderItem={({ item }) => (
                  <View style={styles.row}>
                    <View style={{ flex: 1 }}>
                      <Text style={{ color: colors.text }}>{item.shown}</Text>
                      <Text style={{ color: colors.textDim, fontSize: 12 }}>
                        {ledgerTime(item.createdAt)} · {item.ref}
                      </Text>
                    </View>
                    <Text style={{ color: item.amount < 0 ? sums.minus : sums.plus, fontWeight: '800' }}>
                      {item.amount > 0 ? '+' : ''}
                      {item.amount.toLocaleString('tr-TR')}
                    </Text>
                  </View>
                )}
              />
            )
          ) : (
          <FlatList
            data={listed}
            keyExtractor={(r) => r.id}
            contentContainerStyle={{ paddingHorizontal: 16, paddingBottom: 30 }}
            ListEmptyComponent={<Text style={[styles.note, { marginTop: 30 }]}>Henüz hareket yok.</Text>}
            renderItem={({ item }) => (
              <View style={styles.row}>
                <View style={{ flex: 1 }}>
                  <Text style={{ color: colors.text }}>{shown(item.reason)}</Text>
                  <Text style={{ color: colors.textDim, fontSize: 12 }}>
                    {stampLabel(item.day, item.time)} · {shown(item.status)} · {item.ref}
                  </Text>
                </View>
                <Text style={{ color: item.amount < 0 ? sums.minus : sums.plus, fontWeight: '800' }}>
                  {item.amount > 0 ? '+' : ''}
                  {item.amount.toLocaleString('tr-TR')}
                </Text>
              </View>
            )}
          />
          )}
        </>
      ) : (
        <>
          {card.on && !cardOnly && <PayTabs tab={way} onTab={setWay} playImage={card.playImage} />}
          <ScrollView ref={list} style={{ flex: 1 }} contentContainerStyle={{ paddingBottom: 16 }} onLayout={(e) => setView(Math.round(e.nativeEvent.layout.height))} onContentSizeChange={() => opened.current && ((opened.current = false), list.current?.scrollToEnd({ animated: !calm }))}>
            {cardShop ? (
              <>
                <View style={{ height: 6 }} />
                <AccountStrip avatar={me.avatar} name={me.name} id={specialId ? specialId.name.replace('ID ', '') : publicIdOf(me)}>
                  <Balance coins={coins} calm={calm} onArrive={onArrive} size={15} />
                </AccountStrip>
                {giftPct !== null && (
                  <Band art="gift" height={bandH}>
                    <Text style={[styles.bandTop, tight && { fontSize: 14, lineHeight: tiny ? 15 : 17 }]}>Kartla ödemede</Text>
                    <Text style={[styles.bandGift, tight && { fontSize: tiny ? 16 : 18, lineHeight: tiny ? 19 : 22 }]} numberOfLines={1} adjustsFontSizeToFit minimumFontScale={0.7}>
                      %{giftPct.toLocaleString('tr-TR')} hediye jeton
                    </Text>
                  </Band>
                )}
              </>
            ) : (
              <Band art="coin" height={bandH}>
                <Text style={styles.balanceLabel}>Mevcut bakiye</Text>
                <Balance coins={coins} calm={calm} onArrive={onArrive} size={tight ? 27 : 32} />
              </Band>
            )}
            {live && walletError && <LoadError text="Bakiyen sunucudan güncellenemedi; son bilinen bakiye gösteriliyor." onRetry={readWallet} style={{ marginHorizontal: 12, marginBottom: 6 }} />}
            {headH > 0 && (
              <View style={[styles.packHead, { height: headH }]}>
                <Text style={[styles.packTitle, tight && { fontSize: 16 }]}>{cardShop ? 'Jeton paketleri' : 'Paket seç'}</Text>
                {campaign && !cardShop && (
                  <Text style={styles.campaignShort} numberOfLines={1}>
                    {campaign.label} · +%{campaign.percent}
                  </Text>
                )}
              </View>
            )}
            {packs.length > 0 ? (
              view > 0 && (
                <PackGrid look={look}>
                  {(more ? packs : shelf.shown).map(({ popular: _, ...p }) => (
                    <PackCard key={p.id} {...p} chosen={chosen?.id === p.id} onPick={onPick} look={look} calm={calm} />
                  ))}
                </PackGrid>
              )
            ) : shop.status === 'offline' ? (
              <LoadError text={shopNotice(STORE).offline} onRetry={() => (void openShop(), void refreshCardStore())} style={{ marginHorizontal: 16, marginTop: 4 }} />
            ) : shop.status !== 'ready' ? (
              <Text style={styles.shopNotice}>{shopNotice(STORE)[shop.status]}</Text>
            ) : null}
            {moreH > 0 && view > 0 && <MoreRow count={shelf.hidden.length} open={more} onPress={onMore} height={moreH} />}
            {cardShop?.custom && <CustomRow custom={cardShop.custom} coins={custom?.ok ? amount : null} chosen={customOn} onPress={() => setWriting(true)} height={customH} />}
            {view > 0 && <VipRow next={vip} onPress={() => router.push('/vip')} height={vipH} />}
            {/* Below the packs: reached by scrolling where the screen is short. */}
            {campaign && !cardShop && (
              <View style={styles.campaign} accessibilityRole="summary">
                <Ionicons name="gift" size={22} color={NIGHT.gold} />
                <View style={{ flex: 1, gap: 2 }}>
                  <Text style={styles.campaignTitle}>
                    {campaign.label} · +%{campaign.percent} ek jeton
                  </Text>
                  {STORE === 'apple' ? (
                    <Text style={styles.campaignText}>
                      App Store ile aldığın her pakete %{campaign.percent} fazla jeton eklenir. Bitiş: {fmtIstanbul(campaign.endsAt)} (İstanbul)
                    </Text>
                  ) : (
                    <Text style={styles.campaignText}>
                      Google Play ile aldığın her pakete %{campaign.percent} fazla jeton eklenir. Bitiş: {fmtIstanbul(campaign.endsAt)} (İstanbul)
                    </Text>
                  )}
                </View>
              </View>
            )}
            {testPacks.length > 0 && (
              <>
                <View style={[styles.packHead, { marginTop: 14, height: 32 }]}>
                  <Text style={[styles.packTitle, { fontSize: 16 }]}>Test yüklemesi</Text>
                  <Text style={styles.small}>Test sürümü · ücretsiz</Text>
                </View>
                <PackGrid look={TEST_LOOK}>
                  {testPacks.map((p) => (
                    <PackCard key={p.id} {...p} chosen={chosen?.id === p.id} onPick={onPick} look={TEST_LOOK} calm={calm} />
                  ))}
                </PackGrid>
              </>
            )}
            {IS_DEMO && !live && (
              <Pressable
                onPress={() => {
                  addCoins(1_000_000, 'Demo test bakiyesi');
                  showAlert('Test jetonu eklendi', '1.000.000 jeton eklendi. (Demo – gerçek ödeme yok, VIP puanı vermez)');
                }}
                style={styles.testBtn}
                accessibilityRole="button"
                accessibilityLabel="Demo: 1.000.000 test jetonu ekle"
              >
                <Ionicons name="flask-outline" size={14} color={NIGHT.green} />
                <Text style={styles.testText}>Demo: +1.000.000 test jetonu</Text>
              </Pressable>
            )}
            {!cardShop && (
              <Text style={[styles.legal, view < 540 && { marginTop: 24 }]}>
            Yüklemeye devam ederek{' '}
            <Text style={styles.legalLink} onPress={() => openLegal('terms')} accessibilityRole="link">
              Kullanım Koşulları
            </Text>{' '}
            ve{' '}
            <Text style={styles.legalLink} onPress={() => openLegal('payment')} accessibilityRole="link">
              Ödeme Sözleşmesi
            </Text>
            &apos;ni okuduğunu ve kabul ettiğini onaylarsın. {IS_DEMO && !live ? 'Prototip: ödeme simüle edilir; ' : ''}İade ve itiraz için Destek&apos;e yazabilirsin.
              </Text>
            )}
          </ScrollView>
          {cardShop && cardPick ? (
            <View style={styles.cardFoot}>
              <Sums add={total} after={box.h >= 700 ? coins + total : null} />
              <PayButton icon="card-outline" title={processing ? 'İşleniyor…' : `Kartla öde · ${tl(cardPick.priceKurus)}`} disabled={!!processing} onPress={onPay} />
              <Text style={styles.consent}>
                <Ionicons name="lock-closed-outline" size={11} color={NIGHT.dim} /> Uygulamadan çıkmadan ödersin. Kartla ödeyerek{' '}
                <Text style={styles.legalLink} onPress={() => openSale('Kullanım koşulları', cardShop.legal.termsUrl)} accessibilityRole="link">
                  koşulları
                </Text>
                ,{' '}
                <Text style={styles.legalLink} onPress={() => openSale('Satış sözleşmesi', cardShop.legal.saleUrl)} accessibilityRole="link">
                  satış sözleşmesini
                </Text>{' '}
                ve jetonların hemen yüklenmesini kabul edersin.
              </Text>
            </View>
          ) : chosen ? (
            <View style={styles.cardFoot}>
              <Sums add={total} after={coins + total} />
              <PayButton title={processing ? 'İşleniyor…' : `${chosen.coins.toLocaleString('tr-TR')} jeton al · ${chosen.price}`} disabled={!!processing} onPress={onPay} />
              {live ? <PaidWith store={STORE === 'apple' ? 'apple' : 'play'} /> : <Text style={[styles.small, { textAlign: 'center', height: 22, lineHeight: 20 }]}>Demo: gerçek ödeme alınmaz</Text>}
            </View>
          ) : null}
        </>
      )}
      {writing && cardShop?.custom && (
        <CustomSheet
          custom={cardShop.custom}
          start={amount}
          onClose={() => setWriting(false)}
          onDone={(n) => {
            setAmount(n);
            onPick('custom');
            setWriting(false);
          }}
        />
      )}
      <CardPayWindow page={page} onClose={onPageClosed} />
      {/* A purchase that landed: gold bursts up over the screen while the balance counts up. */}
      {burst > 0 && box.w > 0 && (
        <View style={StyleSheet.absoluteFill} pointerEvents="none">
          <Coins key={burst} kind="fountain" count={24} width={box.w} height={box.h} ms={1800} from={0.3} />
        </View>
      )}
    </SafeAreaView>
  );
}

const TEST_LOOK = packLayout(96, 1, 2);

const useStyles = makeStyles(({ colors, lift }) => ({
  chip: { backgroundColor: colors.card, borderRadius: 999, paddingHorizontal: 14, paddingVertical: 7, ...lift },
  row: { flexDirection: 'row', alignItems: 'center', gap: 12, paddingVertical: 10, borderBottomWidth: 1, borderBottomColor: colors.border },
  header: { flexDirection: 'row', alignItems: 'center', paddingHorizontal: 16, height: 46 },
  title: { color: colors.text, fontSize: 18, fontWeight: '700' },
  note: { color: colors.textDim, fontSize: 12, lineHeight: 17, textAlign: 'center', marginTop: 8, paddingHorizontal: 20 },
  balanceLabel: { color: NIGHT.dim, fontSize: 14, fontWeight: '600' },
  bandTop: { color: NIGHT.text, fontSize: 18, lineHeight: 22, fontWeight: '800' },
  bandGift: { color: NIGHT.green, fontSize: 23, lineHeight: 28, fontWeight: '800' },
  packHead: { flexDirection: 'row', alignItems: 'center', paddingHorizontal: 16, gap: 8 },
  packTitle: { color: NIGHT.text, fontSize: 18, fontWeight: '800', flex: 1 },
  campaignShort: { color: NIGHT.gold, fontSize: 12.5, fontWeight: '800', maxWidth: '60%' },
  // On the screen's own night ground (NIGHT), not the page's ink.
  shopNotice: { color: NIGHT.dim, fontSize: 14, lineHeight: 20, paddingHorizontal: 20, paddingVertical: 18 },
  small: { color: NIGHT.dim, fontSize: 12, fontWeight: '600' },
  testBtn: { flexDirection: 'row', alignItems: 'center', gap: 6, alignSelf: 'center', marginTop: 12, height: 34, paddingHorizontal: 12, borderRadius: 999, backgroundColor: 'rgba(69,245,181,0.12)' },
  testText: { color: NIGHT.green, fontWeight: '700', fontSize: 13 },
  campaign: { flexDirection: 'row', alignItems: 'center', gap: 12, marginHorizontal: 12, marginTop: 12, padding: 12, borderRadius: 14, borderWidth: 1, borderColor: NIGHT.gold, backgroundColor: '#0B1430' },
  campaignTitle: { color: NIGHT.text, fontSize: 15, fontWeight: '800' },
  campaignText: { color: NIGHT.dim, fontSize: 13, lineHeight: 18 },
  legal: { color: NIGHT.dim, fontSize: 12, lineHeight: 17, textAlign: 'center', marginTop: 6, paddingHorizontal: 20 },
  legalLink: { color: NIGHT.text, fontWeight: '700', textDecorationLine: 'underline' },
  cardFoot: { marginHorizontal: 6, paddingHorizontal: 10, paddingTop: 5, paddingBottom: 5, gap: 5, borderTopLeftRadius: 16, borderTopRightRadius: 16, borderWidth: 1, borderBottomWidth: 0, borderColor: NIGHT.line, backgroundColor: '#070F2A' },
  consent: { color: NIGHT.dim, fontSize: 10.5, lineHeight: 14, textAlign: 'center' },
}));
