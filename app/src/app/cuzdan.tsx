import Ionicons from '@expo/vector-icons/Ionicons';
import { LinearGradient } from 'expo-linear-gradient';
import { router } from '@/lib/router';
import { memo, useCallback, useEffect, useLayoutEffect, useRef, useState } from 'react';
import { AppState, FlatList, Image, Pressable, ScrollView, StyleSheet, View, type LayoutChangeEvent } from 'react-native';
import Animated, { Easing, useAnimatedStyle, useSharedValue, withTiming } from 'react-native-reanimated';
import { SafeAreaView } from 'react-native-safe-area-context';

import { useIsFocused } from 'expo-router';
import { StatusBar } from 'expo-status-bar';

import { LoadError } from '@/components/load-error';
import { Text } from '@/components/text';
import { RECHARGE_PACKS, type RechargePack } from '@/data/status';
import { goBack } from '@/lib/nav';
import { showAlert } from '@/lib/alert';
import { useApp } from '@/store';
import { makeStyles, useTheme } from '@/theme';
import { SCENES } from '@/components/fx/scenes';
import { Backdrop } from '@/components/fx/surface';
import { Art } from '@/components/Art';
import { AmbientGold } from '@/components/fx/ambient-gold';
import { GlintIcon } from '@/components/fx/glint-icon';

import { Coins } from '@/components/fx/coins';
import { icon3dSource } from '@/components/Icon3D';
import { bestValue, bonusPct, packRim, type PackRim } from '@/lib/coin-shop-look';
import { successHaptic } from '@/lib/haptics';
import { coinPackArtOf } from '@/components/StoreArt';
import { IS_DEMO } from '@/lib/build';
import { raw, shown } from '@/lib/i18n';
import { liveMode, liveTopup, message, refreshWallet, TEST_PACKS } from '@/lib/live';
import { LEDGER_PAGE, useLiveLedger } from '@/lib/live/earnings';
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
import { openCardStore, refreshCardStore, useCardStore } from '@/lib/live/billing-choice';
import { useInSight } from '@/lib/motion-scope';

export default function WalletScreen() {
  const { coins, buyPack, firstBuys, ledger, spentToday, settings, svipLevel, svipXp, addCoins } = useApp();
  const [tab, setTab] = useState<'buy' | 'history'>('buy');
  const [filter, setFilter] = useState<'coin' | 'diamond'>('coin');
  const [processing, setProcessing] = useState<string | null>(null);
  // Live mode: the real packs through Google Play (lib/live/billing), and the server's free test packs only
  // while the server allows them (ALLOW_TEST_TOPUP=1, at most 50.000 coins a day).
  const live = liveMode();
  const shop = useShop();
  const testPacks = RECHARGE_PACKS.filter((p) => TEST_PACKS.includes(p.coins));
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
  // Kredi kartı ile satın al (lib/live/billing-choice): only while the server and Google Play allow it. Back from the
  // browser (or anywhere), the balance is read again: card coins arrive on the server meanwhile.
  const card = useCardStore();
  const [cardOpening, setCardOpening] = useState(false);
  useEffect(() => {
    if (!live) return;
    void refreshCardStore();
    const sub = AppState.addEventListener('change', (s) => {
      if (s === 'active') readWallet();
    });
    return () => sub.remove();
  }, [live]);
  const onCard = () => {
    if (cardOpening || blockedFeature('purchases')) return;
    setCardOpening(true);
    openCardStore()
      .then((o) => {
        if (o.kind === 'failed') showAlert('Ödeme sayfası açılamadı', o.message);
      })
      .finally(() => setCardOpening(false));
  };
  const { colors, semantic, dark } = useTheme();
  const styles = useStyles();
  // Jeton Yükle wears the treasury (LUX); its light and coins move unless motion is reduced or effects are off.
  const lux = tab === 'buy';
  const focused = useIsFocused();
  const calm = settings.reduceMotion || settings.effectsOff;
  const [box, setBox] = useState({ w: 0, h: 0 });
  const onLayout = (e: LayoutChangeEvent) => setBox({ w: Math.round(e.nativeEvent.layout.width), h: Math.round(e.nativeEvent.layout.height) });
  // Coins arrived (a purchase, a top-up): the balance counts up (Balance) and gold bursts over the screen.
  const [burst, setBurst] = useState(0);
  const onArrive = useCallback(() => {
    successHaptic();
    setBurst((b) => b + 1);
  }, []);
  // The rim each pack wears by its size among its list, and the one pack that really gives the most per lira.
  const rimOf = (n: number, list: { coins: number }[]) => {
    const sizes = [...new Set(list.map((x) => x.coins))].sort((a, b) => a - b);
    return packRim(Math.max(0, sizes.indexOf(n)), sizes.length);
  };
  const bestLive = live && shop.status === 'ready' ? bestValue(shop.packs.map((p) => ({ key: p.productId, coins: p.coins + (p.extra ?? 0), price: p.price }))) : null;
  const bestDemo = live ? null : bestValue(RECHARGE_PACKS.map((p) => ({ key: p.id, coins: p.coins, price: p.price })));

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
        // A bought pack loses its "Hoş geldin paketi" tag.
        void refreshRewards();
      });
  };

  const buy = (pack: RechargePack) => {
    // A second tap while the store payment is pending must not charge twice.
    if (processing || blockedFeature('topup')) return;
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
  // The packs' taps through one stable function each (a tile is drawn again only when its own look changes).
  const latest = useRef({ buyLive, buy });
  useLayoutEffect(() => {
    latest.current = { buyLive, buy };
  });
  const onLivePack = useCallback((id: string) => latest.current.buyLive(id), []);
  const onDemoPack = useCallback((id: string) => {
    const p = RECHARGE_PACKS.find((x) => x.id === id);
    if (p) latest.current.buy(p);
  }, []);
  const rows = ledger.filter((r) => r.currency === filter);
  const day = today();
  // Live mode: today's spending and the limit as the server counts them (server/api/spend-limit.mjs).
  const serverLimit = useServerSpendLimit();
  const spent = live && serverLimit ? serverLimit.spentToday : spentToday;
  const limitShown = live ? (serverLimit?.limit ?? 0) : 0;
  const loadedToday = live ? coinsAddedOn(history.rows) : ledger.filter((r) => r.currency === 'coin' && r.amount > 0 && r.day === day).reduce((x, r) => x + r.amount, 0);
  const serverRows = history.rows.filter((r) => r.currency === filter);

  return (
    <SafeAreaView style={{ flex: 1, backgroundColor: lux ? LUX.bg[2] : colors.bg }} onLayout={onLayout}>
      {/* Jeton Yükle: a night treasury in every colour scheme, light falling from above and gold rising
          (fx/ambient-gold); Hareketler keeps the wallet's photo. */}
      {lux ? (
        <>
          <LinearGradient colors={LUX.bg} locations={[0, 0.45, 1]} style={StyleSheet.absoluteFill} />
          {/* The clock and the battery in white on the night ground, in the light app too (as app/vip). */}
          {!dark && focused && <StatusBar style="light" />}
          {!calm && <AmbientGold />}
        </>
      ) : (
        <Backdrop scene={SCENES.wallet} />
      )}
      <View style={styles.header}>
        <Pressable onPress={() => goBack()} hitSlop={10} accessibilityLabel="Geri">
          <Ionicons name="chevron-back" size={26} color={lux ? LUX.text : colors.text} />
        </Pressable>
        <Text style={[styles.title, { flex: 1, marginLeft: 12 }, lux && { color: LUX.text }]}>{tab === 'buy' ? 'Jeton Yükle' : 'Hareketler'}</Text>
        <Pressable onPress={() => setTab(tab === 'buy' ? 'history' : 'buy')} hitSlop={8} accessibilityLabel="Hareketler" style={{ marginRight: 16 }}>
          <Ionicons name={tab === 'buy' ? 'document-text-outline' : 'wallet-outline'} size={24} color={lux ? LUX.text : colors.text} />
        </Pressable>
        <Pressable onPress={() => router.push({ pathname: '/destek', params: { kategori: raw('Ödeme') } })} hitSlop={8} accessibilityLabel="Destek">
          <Ionicons name="headset-outline" size={24} color={lux ? LUX.text : colors.text} />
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
                    <Text style={{ color: item.amount < 0 ? colors.red : colors.green, fontWeight: '800' }}>
                      {item.amount > 0 ? '+' : ''}
                      {item.amount.toLocaleString('tr-TR')}
                    </Text>
                  </View>
                )}
              />
            )
          ) : (
          <FlatList
            data={rows}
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
                <Text style={{ color: item.amount < 0 ? colors.red : colors.green, fontWeight: '800' }}>
                  {item.amount > 0 ? '+' : ''}
                  {item.amount.toLocaleString('tr-TR')}
                </Text>
              </View>
            )}
          />
          )}
        </>
      ) : (
        <ScrollView contentContainerStyle={{ paddingBottom: 30 }}>
          <View style={{ paddingHorizontal: 20, paddingVertical: 8 }}>
            <View style={{ flexDirection: 'row', alignItems: 'center', gap: 5 }}>
              <Text style={{ color: LUX.dim, fontSize: 15, fontWeight: '600' }}>Jeton bakiyem</Text>
              <Ionicons name="information-circle-outline" size={16} color={LUX.dim} />
            </View>
            <Balance coins={coins} calm={calm} onArrive={onArrive} />
            {live && walletError && <LoadError text="Bakiyen sunucudan güncellenemedi; son bilinen bakiye gösteriliyor." onRetry={readWallet} style={{ marginTop: 8 }} />}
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
                <Ionicons name="flask-outline" size={14} color={colors.primaryText} />
                <Text style={styles.testText}>Demo: +1.000.000 test jetonu</Text>
              </Pressable>
            )}
          </View>
          {live && card.on && <PayChoice playImage={card.playImage} opening={cardOpening} onCard={onCard} calm={calm} />}
          <View style={styles.packHead}>
            <Text style={[styles.title, { flex: 1, fontSize: 20, color: LUX.text }]}>Paket seç</Text>
            <Text style={[styles.currency, { color: LUX.dim }]}>{!live ? 'Fiyatlar TL' : shop.status === 'ready' && !card.on ? (STORE === 'apple' ? 'App Store ile' : 'Google Play ile') : ''}</Text>
          </View>
          {campaign && (
            <View style={styles.campaign} accessibilityRole="summary">
              <Ionicons name="gift" size={22} color={semantic.moneyText} />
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
          {live ? (
            shop.status === 'ready' ? (
              <View style={styles.grid}>
                {shop.packs.map((p, i) => {
                  // The server's first-purchase gift for this pack while I haven't bought it (GET /api/rewards).
                  const first = firstBonusOf(rewards, p.productId);
                  return (
                    <PackTile
                      key={p.productId}
                      id={p.productId}
                      index={i}
                      rim={rimOf(p.coins, shop.packs)}
                      best={bestLive === p.productId}
                      coins={p.coins}
                      bonus={first || undefined}
                      extra={p.extra || undefined}
                      first={first > 0}
                      price={p.price}
                      busy={processing === p.productId}
                      onBuy={onLivePack}
                      calm={calm}
                      campaignPercent={campaign?.percent}
                      campaignExtra={campaign ? campaignCoins(p.coins, campaign.percent) : undefined}
                    />
                  );
                })}
              </View>
            ) : shop.status === 'offline' ? (
              <LoadError text={shopNotice(STORE).offline} onRetry={() => void openShop()} style={{ marginHorizontal: 16, marginTop: 4 }} />
            ) : (
              <Text style={styles.shopNotice}>{shopNotice(STORE)[shop.status]}</Text>
            )
          ) : (
            <View style={styles.grid}>
              {RECHARGE_PACKS.map((p: RechargePack) => {
                const first = !!p.firstBonus && !firstBuys.has(p.id);
                return <PackTile key={p.id} id={p.id} index={RECHARGE_PACKS.indexOf(p)} rim={rimOf(p.coins, RECHARGE_PACKS)} best={bestDemo === p.id} coins={p.coins} bonus={first ? p.firstBonus : p.bonus} first={first} price={p.price} busy={processing === p.id} onBuy={onDemoPack} calm={calm} />;
              })}
            </View>
          )}
          {live && shop.testTopup && (
            <>
              <View style={styles.packHead}>
                <Text style={[styles.title, { flex: 1, fontSize: 17 }]}>Test yüklemesi</Text>
                <Text style={styles.currency}>Test sürümü · ücretsiz</Text>
              </View>
              <View style={styles.grid}>
                {testPacks.map((p) => (
                  <PackTile key={p.id} id={p.id} index={testPacks.indexOf(p)} rim={rimOf(p.coins, testPacks)} coins={p.coins} price="Ücretsiz" busy={processing === p.id} onBuy={onDemoPack} calm={calm} />
                ))}
              </View>
            </>
          )}
          <Pressable onPress={() => router.push('/vip')} style={styles.svipLink} accessibilityRole="link" accessibilityLabel="VIP seviyelerine bak">
            <Art name="finans-vip-elmas-paketi" size={36} />
            <Text style={styles.svipLinkText}>VIP seviyelerine bak →</Text>
            <Text style={[styles.svipLinkSub, { color: LUX.dim }]}>{svipLevel ? `VIP ${svipLevel} · ${svipXp.toLocaleString('tr-TR')} puan` : 'Yüklediğin her jeton 1 puan'}</Text>
          </Pressable>
          <Text style={[styles.note, { color: LUX.dim }]}>
            Yüklemeye devam ederek{' '}
            <Text style={[styles.legalLink, { color: LUX.text }]} onPress={() => openLegal('terms')} accessibilityRole="link">
              Kullanım Koşulları
            </Text>{' '}
            ve{' '}
            <Text style={[styles.legalLink, { color: LUX.text }]} onPress={() => openLegal('payment')} accessibilityRole="link">
              Ödeme Sözleşmesi
            </Text>
            &apos;ni okuduğunu ve kabul ettiğini onaylarsın. {IS_DEMO && !live ? 'Prototip: ödeme simüle edilir; ' : ''}İade ve itiraz için Destek&apos;e yazabilirsin.
          </Text>
        </ScrollView>
      )}
      {/* A purchase that landed: gold bursts up over the screen while the balance counts up. */}
      {burst > 0 && box.w > 0 && (
        <View style={StyleSheet.absoluteFill} pointerEvents="none">
          <Coins key={burst} kind="fountain" count={24} width={box.w} height={box.h} ms={1800} from={0.3} />
        </View>
      )}
    </SafeAreaView>
  );
}

/** The treasury's colours (Jeton Yükle in every colour scheme): night plum to black, gold writing. */
const LUX = {
  bg: ['#2B0E40', '#150822', '#08040F'] as const,
  text: '#FFF7EC',
  dim: 'rgba(255,226,170,0.78)',
  gold: '#FFE08A',
};
/** Each rim's metal, outside in, and the light behind its coins. */
const RIM: Record<PackRim, { rim: readonly [string, string, string]; halo: string }> = {
  bronze: { rim: ['#FFD6A0', '#A0582A', '#F3B06A'], halo: 'rgba(255,170,80,0.45)' },
  gold: { rim: ['#FFF4C2', '#D99A1E', '#FFE08A'], halo: 'rgba(255,214,90,0.55)' },
  royal: { rim: ['#F7D9FF', '#A855F7', '#FFD475'], halo: 'rgba(220,140,255,0.55)' },
};

/** UI motion's curve: a strong ease-out (lib's animation rules: press, small state changes). */
const EASE_OUT = Easing.bezier(0.23, 1, 0.32, 1);
/** How long the balance counts up when coins arrive. */
const COUNT_MS = 1000;

/** The balance's shining coin: one element, so the count's steps never draw its canvas again. */
const BALANCE_COIN = <GlintIcon source={icon3dSource('coin')} size={46} every={4200} />;

/**
 * The balance with its shining coin. When coins arrive it counts up, here in its own small part: only this number is
 * drawn again on each step (the whole screen with its packs used to be, some 80 times in a second and a half).
 * `onArrive`: coins came in (the screen's coin shower and haptic); never with "Hareketi azalt" or effects off.
 */
const Balance = memo(function Balance({ coins, calm, onArrive }: { coins: number; calm: boolean; onArrive: () => void }) {
  const styles = useStyles();
  const [shown, setShown] = useState(coins);
  const was = useRef(coins);
  useEffect(() => {
    const from = was.current;
    was.current = coins;
    if (coins <= from || calm) return setShown(coins);
    onArrive();
    const start = Date.now();
    let frame = 0;
    const step = () => {
      const t = Math.min(1, (Date.now() - start) / COUNT_MS);
      setShown(Math.round(from + (coins - from) * (1 - (1 - t) ** 3)));
      if (t < 1) frame = requestAnimationFrame(step);
    };
    frame = requestAnimationFrame(step);
    return () => cancelAnimationFrame(frame);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [coins]);
  return (
    <View style={{ flexDirection: 'row', alignItems: 'center', gap: 6, marginTop: 2 }}>
      {BALANCE_COIN}
      <Text style={styles.balanceLux} accessibilityLabel={`${coins.toLocaleString('tr-TR')} jeton`}>
        {shown.toLocaleString('tr-TR')}
      </Text>
    </View>
  );
});

/**
 * A press that sinks under the finger at once and comes back when it lifts (UI thread, no drawing of the screen); with
 * "Hareketi azalt" or effects off it only dims a little.
 */
function usePress(calm: boolean) {
  const s = useSharedValue(1);
  const style = useAnimatedStyle(() => (calm ? { opacity: 1 - (1 - s.get()) * 5 } : { transform: [{ scale: s.get() }] }));
  return {
    style,
    onPressIn: () => s.set(withTiming(0.97, { duration: 110, easing: EASE_OUT })),
    onPressOut: () => s.set(withTiming(1, { duration: 160, easing: EASE_OUT })),
  };
}

/** The two ways to pay wear the same card: Google Play's choice is never shown as the lesser one. */
const PAY_CARD = ['#2E1245', '#1A0B2A'] as const;

/**
 * How to pay, side by side (Google Play's billing choice, lib/live/billing-choice): the card on the left as the owners
 * asked, opening the web store's payment in the browser through Play; Google Play on the right, the packs below it,
 * with Play's own picture when Play gives one. Both alike, as the program asks. Only while the server and Play allow it.
 */
function PayChoice({ playImage, opening, onCard, calm }: { playImage: string | null; opening: boolean; onCard: () => void; calm: boolean }) {
  const styles = useStyles();
  const press = usePress(calm);
  return (
    <View style={styles.payWrap}>
      <Text style={styles.payHead}>Nasıl ödemek istersin?</Text>
      <View style={styles.payRow}>
        <Pressable onPress={onCard} onPressIn={press.onPressIn} onPressOut={press.onPressOut} disabled={opening} accessibilityRole="button" accessibilityLabel="Kredi kartı ile satın al. Ödeme sayfası tarayıcıda açılır." style={{ flex: 1 }}>
          <Animated.View style={[press.style, { flex: 1 }]}>
            <View style={styles.payRim}>
              <LinearGradient colors={PAY_CARD} style={styles.payCard}>
                <View style={styles.payIcon}>
                  <Ionicons name="card" size={19} color={LUX.gold} />
                </View>
                <Text style={styles.payTitle} numberOfLines={2}>
                  Kredi kartı ile satın al
                </Text>
                <Text style={styles.paySub} numberOfLines={1}>
                  {opening ? 'Açılıyor…' : 'Tarayıcıda açılır'}
                </Text>
              </LinearGradient>
            </View>
          </Animated.View>
        </Pressable>
        <View style={{ flex: 1 }} accessible accessibilityLabel="Google Play ile satın al: paketler aşağıda">
          <View style={styles.payRim}>
            <LinearGradient colors={PAY_CARD} style={styles.payCard}>
              {playImage ? (
                <Image source={{ uri: playImage }} style={styles.playImage} resizeMode="contain" accessibilityIgnoresInvertColors />
              ) : (
                <View style={styles.payIcon}>
                  <Ionicons name="logo-google-playstore" size={19} color={LUX.gold} />
                </View>
              )}
              <Text style={styles.payTitle} numberOfLines={2}>
                Google Play ile
              </Text>
              <Text style={styles.paySub} numberOfLines={1}>
                Paketler aşağıda
              </Text>
            </LinearGradient>
          </View>
        </View>
      </View>
    </View>
  );
}

/** A light passing over the packs worth a look (best value, welcome, campaign) every SHEEN_EVERY_MS, each pass SHEEN_MS. */
const SHEEN_EVERY_MS = 7000;
const SHEEN_MS = 1100;
const SHEEN_KEYS = {
  from: { transform: [{ translateX: '-25%' }] },
  to: { transform: [{ translateX: '105%' }] },
} as const;

/**
 * The light over one tile, on the UI thread (a Reanimated CSS animation). It is there only while it passes: a CSS
 * animation that loops costs the UI thread every frame even while it stands still, so each pass is a new short one
 * and between two passes nothing runs. Rests while the screen is out of sight.
 */
function Sheen({ index }: { index: number }) {
  const styles = useStyles();
  const inSight = useInSight();
  const [pass, setPass] = useState(0);
  useEffect(() => {
    if (!inSight) return;
    let t = setTimeout(function next() {
      setPass((p) => p + 1);
      t = setTimeout(next, SHEEN_EVERY_MS);
    }, 700 + index * 140);
    return () => clearTimeout(t);
  }, [inSight, index]);
  useEffect(() => {
    if (!pass) return;
    const t = setTimeout(() => setPass(0), SHEEN_MS + 100);
    return () => clearTimeout(t);
  }, [pass]);
  if (!pass) return null;
  return (
    <Animated.View
      key={pass}
      pointerEvents="none"
      style={[
        StyleSheet.absoluteFill,
        { animationName: SHEEN_KEYS, animationDuration: SHEEN_MS, animationTimingFunction: 'ease-in-out', animationFillMode: 'forwards' },
      ]}
    >
      <LinearGradient colors={['rgba(255,244,214,0)', 'rgba(255,244,214,0.18)', 'rgba(255,244,214,0)']} start={{ x: 0, y: 0.5 }} end={{ x: 1, y: 0.5 }} style={styles.sheenBand} />
    </Animated.View>
  );
}

/**
 * One pack in the grid: its picture over a soft light, the coins in gold, a bonus as coins and as a percentage, and
 * its price on a gold button; the rim grows with the pack (lib/coin-shop-look). `first`: the "Hoş geldin paketi" tag
 * with its first-purchase `bonus`; `campaignPercent`/`campaignExtra`: the running campaign's tag and this pack's extra
 * coins (live store packs only); `best`: the pack that truly gives the most per lira. A press sinks it a little; over
 * these three (best, welcome, campaign) a light passes now and then (Sheen), the others stand still. Drawn again only
 * when its own look changes (memo; `onBuy(id)` is stable).
 *
 * Until 16 Dec 2026 each tile had its own Skia canvas (a shining picture), a floating picture and a light on the JS
 * clock: with nine of them every canvas fell to 15 steps a second and the screen was drawn without a pause.
 */
const PackTile = memo(function PackTile({
  id,
  index,
  rim,
  best,
  coins,
  bonus,
  first,
  price,
  busy,
  onBuy,
  calm,
  campaignPercent,
  campaignExtra,
  extra,
}: {
  id: string;
  index: number;
  rim: PackRim;
  best?: boolean;
  coins: number;
  bonus?: number;
  /** The pack's extra coins on every purchase (the panel's Jeton paketleri). */
  extra?: number;
  first?: boolean;
  price: string;
  busy: boolean;
  onBuy: (id: string) => void;
  /** "Hareketi azalt" or effects off: no light, a press only dims. */
  calm: boolean;
  campaignPercent?: number;
  campaignExtra?: number;
}) {
  const styles = useStyles();
  const look = RIM[rim];
  const plus = (bonus ?? 0) + (extra ?? 0) + (campaignExtra ?? 0);
  const pct = bonusPct(coins, plus);
  const press = usePress(calm);
  return (
    <Pressable
      onPress={() => onBuy(id)}
      onPressIn={press.onPressIn}
      onPressOut={press.onPressOut}
      accessibilityRole="button"
      accessibilityLabel={`${coins.toLocaleString('tr-TR')} jeton${first && bonus ? `, artı ${bonus.toLocaleString('tr-TR')} ilk alım hediyesi` : ''}${extra ? `, artı ${extra.toLocaleString('tr-TR')} ek jeton` : ''}${campaignExtra ? `, artı ${campaignExtra.toLocaleString('tr-TR')} kampanya jetonu` : ''}, ${price}${best ? ', en avantajlı paket' : ''}`}
      style={{ width: '31.3%', margin: '1%', marginTop: 12 }}
    >
      <Animated.View style={[press.style, { opacity: busy ? 0.55 : 1 }]}>
        <LinearGradient colors={look.rim} start={{ x: 0, y: 0 }} end={{ x: 1, y: 1 }} style={[styles.rim, best && styles.rimBest]}>
          <LinearGradient colors={['#34144D', '#1A0B2A', '#120720']} style={styles.packLux}>
            {/* The same slot on every tile, tag or not, so the coins of a row line up. */}
            <View style={styles.tagSlot}>
              {first ? (
                <View style={[styles.firstTag, { flexDirection: 'row', alignItems: 'center', gap: 2 }]}>
                  <Art name="finans-ilk-alim-firsati" size={14} />
                  <Text style={styles.firstTagText} numberOfLines={1} adjustsFontSizeToFit minimumFontScale={0.75}>
                    Hoş geldin paketi
                  </Text>
                </View>
              ) : campaignExtra ? (
                <View style={styles.firstTag}>
                  <Text style={styles.firstTagText} numberOfLines={1} adjustsFontSizeToFit minimumFontScale={0.75}>
                    +%{campaignPercent} kampanya
                  </Text>
                </View>
              ) : extra ? (
                <View style={styles.firstTag}>
                  <Text style={styles.firstTagText} numberOfLines={1} adjustsFontSizeToFit minimumFontScale={0.75}>
                    Ek jetonlu
                  </Text>
                </View>
              ) : null}
            </View>
            <View style={styles.artBox}>
              <View style={[styles.halo, { backgroundColor: look.halo, boxShadow: `0 0 22px 8px ${look.halo}` }]} />
              <Image source={coinPackArtOf(coins)} style={{ width: 60, height: 60 }} resizeMode="contain" accessibilityIgnoresInvertColors />
            </View>
            <Text style={styles.packCoinsLux} numberOfLines={1} adjustsFontSizeToFit minimumFontScale={0.7}>
              {coins.toLocaleString('tr-TR')}
            </Text>
            {plus > 0 ? (
              <View style={styles.bonusRow}>
                <Text style={styles.packBonusLux} numberOfLines={1} adjustsFontSizeToFit minimumFontScale={0.75}>
                  +{plus.toLocaleString('tr-TR')}
                </Text>
                {pct > 0 && (
                  <View style={styles.pctChip}>
                    <Text style={styles.pctText}>+%{pct}</Text>
                  </View>
                )}
              </View>
            ) : (
              <View style={{ height: 19 }} />
            )}
            <LinearGradient colors={['#FFF1B8', '#F2C14E', '#C98A14']} start={{ x: 0, y: 0 }} end={{ x: 0, y: 1 }} style={styles.priceBtn}>
              <Text style={styles.priceText} numberOfLines={1} adjustsFontSizeToFit minimumFontScale={0.7}>
                {busy ? 'Bekleniyor…' : price}
              </Text>
            </LinearGradient>
            {!calm && (best || first || !!campaignExtra) && <Sheen index={index} />}
          </LinearGradient>
        </LinearGradient>
        {best && (
          <LinearGradient colors={['#FF5FB2', '#C2187A']} start={{ x: 0, y: 0 }} end={{ x: 1, y: 0 }} style={styles.bestRibbon}>
            <Text style={styles.bestText} numberOfLines={1}>
              EN AVANTAJLI
            </Text>
          </LinearGradient>
        )}
      </Animated.View>
    </Pressable>
  );
});

const useStyles = makeStyles(({ colors, semantic, surface, lift, ink, dark }) => ({
  testBtn: { flexDirection: 'row', alignItems: 'center', gap: 6, alignSelf: 'flex-start', marginTop: 8, height: 34, paddingHorizontal: 12, borderRadius: 999, backgroundColor: dark ? 'rgba(255,95,162,0.18)' : 'rgba(208,46,120,0.11)' },
  testText: { color: colors.primaryText, fontWeight: '700', fontSize: 13 },
  segment: { flexDirection: 'row', alignSelf: 'center', backgroundColor: colors.card, borderRadius: 999, padding: 4, marginBottom: 12 },
  segBtn: { paddingHorizontal: 18, paddingVertical: 8, borderRadius: 999 },
  segActive: { backgroundColor: colors.primary },
  segText: { color: colors.text, fontWeight: '700' },
  chip: { backgroundColor: colors.card, borderRadius: 999, paddingHorizontal: 14, paddingVertical: 7, ...lift },
  row: { flexDirection: 'row', alignItems: 'center', gap: 12, paddingVertical: 10, borderBottomWidth: 1, borderBottomColor: colors.border },
  header: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', paddingHorizontal: 16, paddingVertical: 10 },
  title: { color: colors.text, fontSize: 18, fontWeight: '700' },
  balance: { margin: 16, borderRadius: 20, padding: 20, gap: 6 },
  balanceLabel: { color: ink(0.85) },
  balanceN: { color: colors.text, fontSize: 32, fontWeight: '800' },
  // Room round the number for its glow: Android cuts a text's shadow at the text's own box (it showed as a dim box).
  balanceLux: { color: LUX.gold, fontSize: 36, fontWeight: '900', fontVariant: ['tabular-nums'], textShadowColor: 'rgba(255,196,80,0.7)', textShadowOffset: { width: 0, height: 0 }, textShadowRadius: 10, paddingHorizontal: 6, paddingVertical: 2 },
  rim: { borderRadius: 18, padding: 1.6, boxShadow: '0 6px 18px rgba(0,0,0,0.45)' },
  rimBest: { boxShadow: '0 0 18px rgba(255,95,178,0.75)' },
  packLux: { alignItems: 'center', gap: 4, paddingTop: 8, paddingBottom: 10, paddingHorizontal: 6, borderRadius: 16.5, minHeight: 168, overflow: 'hidden' },
  artBox: { width: 72, height: 66, alignItems: 'center', justifyContent: 'center' },
  halo: { position: 'absolute', width: 40, height: 40, borderRadius: 20 },
  sheenBand: { position: 'absolute', top: -24, bottom: -24, left: 0, width: 44, transform: [{ rotate: '16deg' }] },
  payWrap: { paddingHorizontal: 16, marginTop: 14 },
  payHead: { color: LUX.dim, fontSize: 13, fontWeight: '700', marginBottom: 8, marginLeft: 4 },
  payRow: { flexDirection: 'row', gap: 10 },
  payRim: { flex: 1, borderRadius: 16, padding: 1.2, backgroundColor: 'rgba(255,214,120,0.45)' },
  payCard: { flex: 1, borderRadius: 14.8, paddingHorizontal: 12, paddingVertical: 12, gap: 4, minHeight: 104 },
  payIcon: { width: 32, height: 32, borderRadius: 10, alignItems: 'center', justifyContent: 'center', backgroundColor: 'rgba(255,214,120,0.14)', marginBottom: 2 },
  playImage: { width: '100%', aspectRatio: 3, marginBottom: 2 },
  payTitle: { color: LUX.text, fontSize: 14, fontWeight: '800', lineHeight: 18 },
  paySub: { color: LUX.dim, fontSize: 12, fontWeight: '600' },
  packCoinsLux: { color: LUX.gold, fontSize: 19, fontWeight: '900', fontVariant: ['tabular-nums'], textShadowColor: 'rgba(255,190,60,0.7)', textShadowOffset: { width: 0, height: 0 }, textShadowRadius: 8 },
  bonusRow: { flexDirection: 'row', alignItems: 'center', gap: 4, height: 19, maxWidth: '100%' },
  packBonusLux: { color: '#FFC94A', fontWeight: '900', fontSize: 13, flexShrink: 1 },
  pctChip: { backgroundColor: '#FF3FA4', borderRadius: 6, paddingHorizontal: 4, paddingVertical: 1 },
  pctText: { color: '#fff', fontSize: 10, fontWeight: '900' },
  priceBtn: { alignSelf: 'stretch', marginTop: 4, height: 28, borderRadius: 14, alignItems: 'center', justifyContent: 'center', paddingHorizontal: 6, borderWidth: 1, borderColor: 'rgba(255,255,255,0.55)' },
  priceText: { color: '#3A1A00', fontSize: 13, fontWeight: '900' },
  bestRibbon: { position: 'absolute', top: -9, alignSelf: 'center', paddingHorizontal: 8, paddingVertical: 2, borderRadius: 8, borderWidth: 1, borderColor: 'rgba(255,255,255,0.7)' },
  bestText: { color: '#fff', fontSize: 9.5, fontWeight: '900', letterSpacing: 0.6 },
  section: { color: colors.text, fontWeight: '700', fontSize: 16, paddingHorizontal: 16, marginBottom: 10 },
  grid: { flexDirection: 'row', flexWrap: 'wrap', paddingHorizontal: 10 },
  packHead: { flexDirection: 'row', alignItems: 'center', paddingHorizontal: 20, marginTop: 18, marginBottom: 8 },
  // On the wallet's night background (LUX), not the page's ink.
  shopNotice: { color: LUX.dim, fontSize: 14, lineHeight: 20, paddingHorizontal: 20, paddingVertical: 18 },
  pack: { flex: 1, alignItems: 'center', gap: 6, paddingTop: 12, paddingBottom: 16, paddingHorizontal: 3, borderRadius: 16, minHeight: 130, borderWidth: 1, borderColor: surface.rim, ...(dark ? {} : { boxShadow: '0 1px 2px rgba(64,20,40,0.05), 0 6px 16px rgba(64,20,40,0.06)' }) },
  packFirst: { borderColor: 'rgba(246,189,96,0.75)' },
  tagSlot: { height: 20, alignSelf: 'stretch', alignItems: 'center', justifyContent: 'center' },
  svipLink: { alignItems: 'center', gap: 2, marginTop: 14, paddingVertical: 8 },
  svipLinkText: { color: colors.gold, fontWeight: '700', fontSize: 14 },
  svipLinkSub: { color: colors.textDim, fontSize: 12 },
  currency: { color: colors.textDim, fontSize: 12, fontWeight: '600' },
  firstTag: { alignSelf: 'center', backgroundColor: semantic.money, borderRadius: 8, paddingHorizontal: 4, paddingVertical: 2 },
  firstTagText: { color: semantic.moneyInk, fontSize: 10, fontWeight: '800', letterSpacing: 0.2 },
  packBonus: { color: colors.gold, fontWeight: '800', fontSize: 14 },
  campaign: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 12,
    marginHorizontal: 16,
    marginTop: 12,
    padding: 14,
    borderRadius: 16,
    borderWidth: 1,
    borderColor: semantic.money,
    // Solid: a see-through tint lets the sea photo behind wash the text out in the dark scheme.
    backgroundColor: colors.card,
  },
  campaignTitle: { color: colors.text, fontSize: 15, fontWeight: '800' },
  campaignText: { color: colors.textDim, fontSize: 13, lineHeight: 18 },
  packSelected: { borderColor: colors.primaryText },
  bonus: {
    position: 'absolute',
    top: 0,
    right: 0,
    backgroundColor: colors.primary,
    borderTopRightRadius: 14,
    borderBottomLeftRadius: 10,
    paddingHorizontal: 8,
    paddingVertical: 2,
  },
  bonusText: { color: '#fff', fontSize: 12, fontWeight: '700' },
  packCoins: { color: colors.text, fontSize: 18, fontWeight: '800' },
  packPrice: { color: colors.textDim },
  note: { color: colors.textDim, fontSize: 12, lineHeight: 17, textAlign: 'center', marginTop: 8, paddingHorizontal: 20 },
  legalLink: { color: colors.text, fontWeight: '700', textDecorationLine: 'underline' },
}));
