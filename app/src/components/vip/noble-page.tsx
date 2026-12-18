// VIP › Rütbe (the owners' design screens, gorseller/rutbe, 30 Nov 2026; pictures cut by scripts/cut-rutbe-art.py): five tiers (Şövalye … Dük) bought with coins for 7, 30 or
// 90 days (Seviye ve VIP ayarları set the prices; the longer package costs less a day). A tab per tier, its emblem, its
// rights in a grid ("Özel Haklar n/m": lit when the tier has it, faded when a higher tier opens it, "Yakında" for one not
// built yet, which isn't counted), and at the bottom the tier's cheapest package with "Al", which opens the packages.
// "Rütbe kuralları" explains the rules. Rütbe is a system of its own: it adds nothing to the VIP level.
import Ionicons from '@expo/vector-icons/Ionicons';
import { LinearGradient } from 'expo-linear-gradient';
import { router } from '@/lib/router';
import { useEffect, useRef, useState, type ComponentRef } from 'react';
import { Image, Modal, Platform, Pressable, ScrollView, StyleSheet, View, useWindowDimensions, type NativeScrollEvent, type NativeSyntheticEvent } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';

import { Art } from '@/components/Art';
import { Text } from '@/components/text';
import { NOBLE_CELL_ASPECT, NOBLE_COLOURS, NOBLE_HERO, NOBLE_HERO_ASPECT, NOBLE_HERO_TEXT, NOBLE_RIGHT_ART } from '@/components/vip/noble-art';
import { showAlert } from '@/lib/alert';
import { nobleRightsCount, nobleRightsOf, nobleTiersOf, type NoblePlan } from '@/lib/levels-live-core';
import { useLevels } from '@/lib/live/levels-live';
import { liveMode } from '@/lib/live';
import { useMyRank, useRankMatrix } from '@/lib/live/rank';
import { withEngine } from '@/lib/rank-core';
import { rankOffer, rightsOpened } from '@/lib/rank-offer';
import { USE_BUTTON, rightUseOf } from '@/lib/noble-use';
import { activeFirst } from '@/lib/vip-screen';
import { useApp, useSettings } from '@/store';
import { SCRIM } from '@/theme';

const GOLD = '#F5D7A1';
/** The design's cream text, its gold lines and the coin in the price bar. */
const CREAM = '#F1E2BC';
const GOLD_LINE = '#E9C37E';
const COIN = require('../../../assets/icons/coin.png');
const fmt = (n: number) => n.toLocaleString('tr-TR');
const daysText = (d: number) => `${d} gün`;

/** The rules ("?"), in the owners' words for this app: no coins come back, the same tier adds days, at most 365. */
export const NOBLE_RULES = [
  'Rütbe jetonla alınır; her kademe kendi haklarını açar, üst kademe alttakilerin haklarının hepsini de verir.',
  'Her kademenin 7, 30 ve 90 günlük paketleri vardır; uzun pakette gün başına daha az ödersin.',
  'Haklar paketin süresi boyunca geçerlidir; süre bitince rütbe ve hakları hemen kalkar.',
  'Aynı kademeyi yeniden alırsan süresi uzar; bir rütbe en fazla 365 gün ileriye alınabilir.',
  'Daha yüksek bir kademe alırsan hemen başlar; alttaki rütben süresi bitene kadar arkada bekler. Yüksek bir rütben varken daha düşüğü alınmaz.',
  '"Yakında" yazan haklar henüz açılmadı; açıldıkça kademene göre kendiliğinden gelir.',
  'Rütbe VIP değildir: VIP seviyen yalnız yüklediğin jetonla artar.',
];

/** The card's line under the emblem when the shown tier isn't mine (the design's taglines). */
const TAGLINE: Record<number, string> = {
  1: 'Asil yolculuğun ilk adımı: Şövalye',
  2: 'Zarafetin rütbesi: Vikont',
  3: 'Asil ayrıcalıkların zirvesi: Kont rütbesi',
  4: 'Gücün ve ihtişamın rütbesi: Markiz',
  5: 'En yüksek ve en seçkin rütbe: Dük',
};

/**
 * `onTier`: the tier shown, for the screen's ground (app/vip draws the tier's page colour behind the top bar too).
 */
export function NoblePage({ onTier }: { onTier?: (tier: number) => void } = {}) {
  const { nobleTier, nobleDays, buyNoble, coins } = useApp();
  const levels = useLevels();
  const tiers = nobleTiersOf(levels);
  // The rights the Rütbe engine runs follow the server (their tier, and "Yakında" only while not built).
  const rights = withEngine(nobleRightsOf(levels), useRankMatrix(liveMode()));
  const myRank = useMyRank(liveMode());
  const [sel, setSel] = useState(Math.max(1, nobleTier));
  const [buying, setBuying] = useState(false);
  const [rules, setRules] = useState(false);
  const { width } = useWindowDimensions();
  const { reduceMotion } = useSettings();
  useEffect(() => onTier?.(sel), [sel, onTier]);
  // A page per tier, swiped sideways anywhere on it; a tab slides there. `target`: the page a tab is sliding to, so the
  // ones it passes on the way aren't picked.
  const pager = useRef<ComponentRef<typeof ScrollView>>(null);
  const target = useRef<number | null>(null);
  const placedFor = useRef(0);
  const [start] = useState({ x: (sel - 1) * width, y: 0 });
  const settle = useRef<ReturnType<typeof setTimeout> | null>(null);
  useEffect(
    () => () => {
      if (settle.current) clearTimeout(settle.current);
    },
    [],
  );
  const pageAt = (x: number) => Math.min(tiers.length - 1, Math.max(0, Math.round(x / Math.max(1, width))));
  const pick = (tier: number) => {
    target.current = reduceMotion ? null : tier - 1;
    setSel(tier);
    pager.current?.scrollTo({ x: (tier - 1) * width, animated: !reduceMotion });
  };
  const onSwipe = (e: NativeSyntheticEvent<NativeScrollEvent>) => {
    const x = e.nativeEvent.contentOffset.x;
    const i = pageAt(x);
    // The web has no drag or momentum events: a swipe that has been still for a moment has ended.
    if (Platform.OS === 'web') {
      if (settle.current) clearTimeout(settle.current);
      settle.current = setTimeout(() => {
        target.current = null;
        setSel(pageAt(x) + 1);
      }, 150);
    }
    if (target.current !== null) {
      if (Math.abs(x - target.current * width) < 2) target.current = null;
      return;
    }
    if (i + 1 !== sel) setSel(i + 1);
  };
  const t = tiers[sel - 1];
  const count = nobleRightsCount(rights, t.tier);
  const cheapest = t.plans[0];
  const mine = nobleTier === t.tier;
  const lower = nobleTier > t.tier;
  const colours = NOBLE_COLOURS[t.tier] ?? NOBLE_COLOURS[1];
  const pageW = Math.min(width, 520);
  const heroH = pageW / NOBLE_HERO_ASPECT;
  const lineOf = (t: (typeof tiers)[number]) => {
    const mine = nobleTier === t.tier;
    const lower = nobleTier > t.tier;
    return myRank?.status === 'suspended'
      ? 'Rütbe ayrıcalıkların geçici olarak durduruldu'
      : mine
        ? `${t.name} rütben · ${daysText(nobleDays)} kaldı`
        : lower
          ? 'Daha yüksek bir rütben var'
          : (TAGLINE[t.tier] ?? t.name);
  };

  /** A right's card: what it does, and the way to its switch for someone who has it now. */
  const about = (r: (typeof rights)[number], on: boolean, tierName: string) => {
    if (r.soon) return showAlert(r.name, 'Bu hak yakında açılacak.');
    const use = rightUseOf(r);
    const who = on ? `${tierName} ile kullanabilirsin.` : `${tiers.find((x) => x.tier === r.level)?.name ?? 'Üst kademe'} rütbesiyle açılır.`;
    const to = nobleTier >= r.level ? use?.to : undefined;
    const go = { privileges: '/rutbe-ayricaliklarim', settings: '/ayarlar', levels: { pathname: '/vip', params: { tab: 'vip' } } } as const;
    showAlert(r.name, [who, use?.how].filter(Boolean).join('\n\n'), to && [{ text: 'Tamam', style: 'cancel' }, { text: USE_BUTTON[to], onPress: () => router.push(go[to]) }]);
  };

  return (
    <View style={{ flex: 1 }}>
        <View style={[s.tabs, { width: pageW, alignSelf: 'center' }]} accessibilityRole="tablist">
          {tiers.map((x) => {
            const on = sel === x.tier;
            return (
              <Pressable key={x.tier} onPress={() => pick(x.tier)} accessibilityRole="tab" accessibilityState={{ selected: on }} hitSlop={6} style={s.tabBtn}>
                <Text style={[s.tab, on && s.tabOn]} numberOfLines={1} maxFontSizeMultiplier={1.1}>
                  {x.name}
                </Text>
                {on && <LinearGradient colors={['rgba(255,214,140,0)', '#FFE2A3', 'rgba(255,214,140,0)']} start={{ x: 0, y: 0 }} end={{ x: 1, y: 0 }} style={s.tabLine} />}
              </Pressable>
            );
          })}
        </View>

      <ScrollView
        ref={pager}
        horizontal
        pagingEnabled
        showsHorizontalScrollIndicator={false}
        contentOffset={start}
        onContentSizeChange={(w) => {
          if (w === placedFor.current) return;
          placedFor.current = w;
          pager.current?.scrollTo({ x: (sel - 1) * width, animated: false });
        }}
        onScrollBeginDrag={() => {
          target.current = null;
        }}
        onMomentumScrollEnd={(e) => {
          target.current = null;
          setSel(pageAt(e.nativeEvent.contentOffset.x) + 1);
        }}
        onScroll={onSwipe}
        scrollEventThrottle={32}
        style={{ flex: 1 }}>
        {tiers.map((t) => {
          // Only the page in view and its neighbours are drawn; the others keep their place.
          if (Math.abs(t.tier - sel) > 1) return <View key={t.tier} style={{ width }} />;
          const count = nobleRightsCount(rights, t.tier);
          return (
            <View key={t.tier} style={{ width }} accessibilityElementsHidden={t.tier !== sel} importantForAccessibility={t.tier === sel ? 'auto' : 'no-hide-descendants'}>
              <ScrollView contentContainerStyle={{ paddingBottom: 130, alignItems: 'center' }}>
                {/* The tier's card, cut from the design (its scene, emblem, frame and ribbons); the line and links are ours. */}
                <View style={{ width: pageW, height: heroH, marginTop: -8 }}>
                  <Image source={NOBLE_HERO[t.tier]} style={{ width: pageW, height: heroH }} resizeMode="stretch" accessibilityIgnoresInvertColors />
                  {/* Where the design writes them: the line at 77 % of the card's height, the links at 87 %. */}
                  <View style={[s.heroText, { left: pageW * NOBLE_HERO_TEXT.left, right: pageW * NOBLE_HERO_TEXT.right, top: heroH * 0.769 - 9 }]}>
                    <Text style={s.tagline} numberOfLines={1} adjustsFontSizeToFit minimumFontScale={0.8}>
                      {lineOf(t)}
                    </Text>
                  </View>
                  <View style={[s.heroText, { left: pageW * NOBLE_HERO_TEXT.left, right: pageW * NOBLE_HERO_TEXT.right, top: heroH * 0.872 - 10 }]}>
                    <View style={s.links}>
                      <Pressable onPress={() => setRules(true)} accessibilityRole="button" hitSlop={8} style={s.link}>
                        <Ionicons name="help-circle-outline" size={17} color={CREAM} />
                        <Text style={s.linkText}>Rütbe kuralları</Text>
                      </Pressable>
                      <View style={s.linkBar} />
                      <Pressable onPress={() => router.push('/rutbe-ayricaliklarim')} accessibilityRole="button" hitSlop={8} style={s.link}>
                        <Ionicons name="options-outline" size={17} color={CREAM} />
                        <Text style={s.linkText}>Ayrıcalıklarım</Text>
                      </Pressable>
                    </View>
                  </View>
                </View>

                <View style={[s.ribbon, { width: pageW }]}>
                  <LinearGradient colors={['rgba(232,190,120,0)', '#E8C07C']} start={{ x: 0, y: 0 }} end={{ x: 1, y: 0 }} style={s.ribbonLine} />
                  <View style={s.diamond} />
                  <Text style={s.ribbonText} maxFontSizeMultiplier={1.15}>
                    Özel Haklar {count.have}/{count.all}
                  </Text>
                  <View style={s.diamond} />
                  <LinearGradient colors={['#E8C07C', 'rgba(232,190,120,0)']} start={{ x: 0, y: 0 }} end={{ x: 1, y: 0 }} style={s.ribbonLine} />
                </View>

                <View style={[s.grid, { width: pageW }]}>
                  {/* The tier's open rights first, then a higher tier's, the "Yakında" ones last (owners, 18 Dec 2026). */}
                  {activeFirst(rights, (r) => (r.soon ? 2 : r.level <= t.tier ? 0 : 1)).map((r) => {
                    const on = !r.soon && r.level <= t.tier;
                    const need = tiers.find((x) => x.tier === r.level);
                    // The design's own picture for this tier; one cut with its "Yakında" label only while the right is still
                    // "Yakında" (once it opens: the plain picture on a tile).
                    const cut = NOBLE_RIGHT_ART[t.tier]?.[r.name];
                    const useCut = !!cut && (r.soon || !cut.soon);
                    const cellW = pageW / 3;
                    const artW = cellW * 0.74;
                    return (
                      <Pressable
                        key={r.name}
                        style={[s.cell, { width: cellW }]}
                        accessibilityRole="button"
                        accessibilityLabel={`${r.name}${r.soon ? ', yakında' : on ? '' : `, ${need?.name ?? ''} ile açılır`}`}
                        onPress={() => about(r, on, t.name)}>
                        <View style={{ width: artW, height: artW / NOBLE_CELL_ASPECT }}>
                          {useCut ? (
                            <Image source={cut.art} style={{ width: artW, height: artW / NOBLE_CELL_ASPECT }} resizeMode="contain" accessibilityIgnoresInvertColors />
                          ) : (
                            <View style={[s.tile, { width: artW * 0.48, height: artW * 0.35, marginTop: artW * 0.078 }]}>
                              {r.art ? <Art name={r.art} size={artW * 0.36} /> : <Text style={{ fontSize: artW * 0.24 }}>{r.emoji}</Text>}
                            </View>
                          )}
                          {/* "Yakında" drawn by us where the picture doesn't carry the design's own. */}
                          {r.soon && !(useCut && cut.soon) && (
                            <View style={[s.soon, { left: artW * 0.62, top: artW * 0.03 }]}>
                              <Text style={s.soonText} maxFontSizeMultiplier={1.2}>
                                Yakında
                              </Text>
                            </View>
                          )}
                        </View>
                        <Text style={[s.name, on ? s.nameOn : s.nameOff]} numberOfLines={2} maxFontSizeMultiplier={1.2}>
                          {r.name}
                        </Text>
                      </Pressable>
                    );
                  })}
                </View>
              </ScrollView>
            </View>
          );
        })}
      </ScrollView>

      <View style={[s.bar, { borderColor: GOLD_LINE }]}>
        <LinearGradient colors={colours.bar as [string, string, ...string[]]} style={[StyleSheet.absoluteFill, s.barFill]} />
        <View style={{ flex: 1 }}>
          <View style={s.barPriceRow}>
            <Image source={COIN} style={s.coin} />
            <Text style={s.barPrice} numberOfLines={1} adjustsFontSizeToFit>
              {fmt(cheapest.price)}
              <Text style={s.barDays}> / {daysText(cheapest.days)}</Text>
            </Text>
          </View>
          <Text style={s.barSub} numberOfLines={1}>
            {mine ? 'Yeniden alırsan süren uzar' : lower ? 'Yüksek rütben bitince alınabilir' : `${count.have} hak açılır`}
          </Text>
        </View>
        <Pressable onPress={() => (lower ? showAlert('Daha yüksek bir rütben var', 'Yüksek rütben varken daha düşüğü alınmaz.') : setBuying(true))} style={s.al} accessibilityRole="button" accessibilityLabel={`${t.name} al`}>
          <LinearGradient colors={['#FFF6D8', '#F7D99C', '#EDBE76', '#E4A95E']} locations={[0, 0.35, 0.75, 1]} style={[StyleSheet.absoluteFill, { borderRadius: 999 }]} />
          <Text style={s.alText}>Al</Text>
        </Pressable>
      </View>

      {buying && (
        <BuySheet
          name={t.name}
          art={t.art}
          emoji={t.emoji}
          plans={t.plans}
          extend={mine}
          coins={coins}
          onClose={() => setBuying(false)}
          onBuy={(p) => {
            // The sheet closes first: the question is drawn over the page, never under the sheet.
            setBuying(false);
            if (coins < p.price) {
              return showAlert('Jetonun yetmiyor', `${t.name} ${daysText(p.days)} için 🪙 ${fmt(p.price)} gerekir.`, [
                { text: 'Vazgeç', style: 'cancel' },
                { text: 'Yükle', onPress: () => router.push('/cuzdan') },
              ]);
            }
            // What it will do before it does it (lib/rank-offer): now, the target, the cost, the term, what opens.
            const offer = rankOffer({
              current: { tier: nobleTier, name: tiers[nobleTier - 1]?.name ?? null, daysLeft: nobleDays },
              target: { tier: t.tier, name: t.name },
              plan: p,
              opens: rightsOpened(rights, nobleTier, t.tier),
            });
            showAlert(`${t.name} · ${daysText(p.days)}`, `${offer.lines.join('\n')}\n\nOnaylıyor musun?`, [
              { text: 'Vazgeç', style: 'cancel' },
              {
                text: 'Al',
                onPress: () => {
                  if (!buyNoble(t.tier, p.days)) return;
                  showAlert(`${t.emoji} ${t.name} oldun!`, `${daysText(p.days)} boyunca ${count.have} hak senin.`);
                },
              },
            ]);
          }}
        />
      )}
      {rules && <RulesSheet onClose={() => setRules(false)} />}
    </View>
  );
}

/** The screen's ground behind the top bar and the page: the shown tier's colours from its design (app/vip). */
export function NobleBackdrop({ tier }: { tier: number }) {
  const c = NOBLE_COLOURS[tier] ?? NOBLE_COLOURS[1];
  return <LinearGradient colors={c.page as [string, string, ...string[]]} style={[StyleSheet.absoluteFill, { pointerEvents: 'none' }]} />;
}

/** The tier's packages: three cards (days, price, the saving and the week's-rate price struck through), then "Al". */
function BuySheet({ name, art, emoji, plans, extend, coins, onClose, onBuy }: { name: string; art?: Parameters<typeof Art>[0]['name']; emoji: string; plans: NoblePlan[]; extend: boolean; coins: number; onClose: () => void; onBuy: (p: NoblePlan) => void }) {
  const { bottom } = useSafeAreaInsets();
  // The middle one is picked first, as in the sample (the month); the only one when there is one.
  const [pick, setPick] = useState(plans[Math.min(1, plans.length - 1)].days);
  const chosen = plans.find((p) => p.days === pick) ?? plans[0];
  return (
    <Modal visible transparent animationType="slide" onRequestClose={onClose}>
      <Pressable style={s.backdrop} onPress={onClose} accessibilityLabel="Kapat" />
      <View style={[s.sheet, { paddingBottom: Math.max(24, bottom + 12) }]}>
        <View style={s.sheetArt}>{art ? <Art name={art} size={120} /> : <Text style={{ fontSize: 90 }}>{emoji}</Text>}</View>
        <Text style={s.sheetTitle}>{extend ? `${name} süreni uzat` : `${name} ol`}</Text>
        <View style={s.plans}>
          {plans.map((p) => {
            const on = p.days === chosen.days;
            return (
              <Pressable key={p.days} onPress={() => setPick(p.days)} style={[s.plan, on && s.planOn]} accessibilityRole="radio" accessibilityState={{ selected: on }} accessibilityLabel={`${p.days} gün, ${fmt(p.price)} jeton${p.save ? `, yüzde ${p.save} indirim` : ''}`}>
                <View style={[s.save, !p.save && { backgroundColor: '#5B4A3A' }]}>
                  <Text style={s.saveText}>{p.save ? `%${p.save} indirim` : 'Haftalık'}</Text>
                </View>
                <Text style={s.planDays}>{daysText(p.days)}</Text>
                <Text style={s.planPrice}>🪙 {fmt(p.price)}</Text>
                <Text style={[s.planWas, !p.save && { opacity: 0 }]}>🪙 {fmt(p.was)}</Text>
                <View style={s.planFoot}>
                  <Text style={s.planFootText}>Günü 🪙 {fmt(Math.round(p.price / p.days))}</Text>
                </View>
              </Pressable>
            );
          })}
        </View>
        <Text style={s.balance}>Jetonun: 🪙 {fmt(coins)}</Text>
        <Pressable onPress={() => onBuy(chosen)} style={s.sheetAl} accessibilityRole="button" accessibilityLabel={`${name} ${chosen.days} gün al`}>
          <Text style={s.alText}>Al · 🪙 {fmt(chosen.price)}</Text>
        </Pressable>
      </View>
    </Modal>
  );
}

function RulesSheet({ onClose }: { onClose: () => void }) {
  const { bottom } = useSafeAreaInsets();
  return (
    <Modal visible transparent animationType="slide" onRequestClose={onClose}>
      <Pressable style={s.backdrop} onPress={onClose} accessibilityLabel="Kapat" />
      <View style={[s.sheet, { paddingTop: 22, paddingBottom: Math.max(24, bottom + 12), alignItems: 'stretch' }]}>
        <Text style={[s.sheetTitle, { marginTop: 0, textAlign: 'left' }]}>Rütbe nasıl alınır</Text>
        <ScrollView style={{ maxHeight: 420 }}>
          {NOBLE_RULES.map((r, i) => (
            <Text key={i} style={s.rule}>
              {i + 1}. {r}
            </Text>
          ))}
        </ScrollView>
        <Pressable onPress={onClose} style={[s.sheetAl, { marginTop: 16 }]} accessibilityRole="button">
          <Text style={s.alText}>Tamam</Text>
        </Pressable>
      </View>
    </Modal>
  );
}

const s = StyleSheet.create({
  tabs: { flexDirection: 'row', alignItems: 'flex-start', justifyContent: 'space-between', paddingTop: 6, paddingHorizontal: 18, height: 40 },
  tabBtn: { alignItems: 'center', minWidth: 52 },
  tab: { color: 'rgba(232,226,214,0.62)', fontSize: 14.5, fontWeight: '600', paddingVertical: 2 },
  tabOn: { color: '#FFF1D2', fontSize: 15.5, fontWeight: '900' },
  tabLine: { width: 50, height: 2.5, borderRadius: 2, marginTop: 4 },
  heroText: { position: 'absolute', alignItems: 'center' },
  tagline: { color: '#F3DCA4', fontSize: 12.5, fontStyle: 'italic', fontWeight: '500', textShadowColor: 'rgba(0,0,0,0.55)', textShadowRadius: 4, textShadowOffset: { width: 0, height: 1 } },
  links: { flexDirection: 'row', alignItems: 'center', gap: 14 },
  link: { flexDirection: 'row', alignItems: 'center', gap: 5 },
  linkText: { color: CREAM, fontSize: 12.5, fontWeight: '600', textDecorationLine: 'underline' },
  linkBar: { width: 1, height: 14, backgroundColor: 'rgba(241,226,188,0.45)' },
  ribbon: { flexDirection: 'row', alignItems: 'center', gap: 6, paddingHorizontal: 22, marginTop: 14, marginBottom: 14 },
  ribbonLine: { flex: 1, height: 1.2 },
  diamond: { width: 5, height: 5, backgroundColor: '#F0CB86', transform: [{ rotate: '45deg' }] },
  ribbonText: { color: '#F9E2B4', fontSize: 18, fontWeight: '900', marginHorizontal: 6, textShadowColor: 'rgba(0,0,0,0.4)', textShadowRadius: 3 },
  grid: { flexDirection: 'row', flexWrap: 'wrap', rowGap: 8 },
  cell: { alignItems: 'center', gap: 3 },
  tile: { alignSelf: 'center', borderRadius: 12, backgroundColor: 'rgba(255,255,255,0.07)', borderWidth: 1, borderColor: 'rgba(255,255,255,0.13)', alignItems: 'center', justifyContent: 'center', overflow: 'visible' },
  soon: { position: 'absolute', backgroundColor: '#E5484D', borderRadius: 7, paddingHorizontal: 5, paddingVertical: 1 },
  soonText: { color: '#fff', fontSize: 8.5, fontWeight: '800' },
  name: { fontSize: 11.5, textAlign: 'center', lineHeight: 15, paddingHorizontal: 2 },
  nameOn: { color: '#F6D58F', fontWeight: '700' },
  nameOff: { color: 'rgba(214,218,222,0.78)', fontWeight: '500' },
  bar: { position: 'absolute', left: 0, right: 0, bottom: 0, flexDirection: 'row', alignItems: 'center', gap: 12, paddingLeft: 22, paddingRight: 18, paddingTop: 14, paddingBottom: 20, borderTopLeftRadius: 22, borderTopRightRadius: 22, borderTopWidth: 1.5, borderLeftWidth: 1, borderRightWidth: 1, overflow: 'hidden' },
  barFill: { borderTopLeftRadius: 22, borderTopRightRadius: 22 },
  barPriceRow: { flexDirection: 'row', alignItems: 'center', gap: 6 },
  coin: { width: 22, height: 22 },
  barPrice: { color: '#F8D7A0', fontSize: 21, fontWeight: '900', flexShrink: 1 },
  barDays: { color: '#EEDCB8', fontSize: 14, fontWeight: '700' },
  barSub: { color: 'rgba(241,226,188,0.82)', fontSize: 12.5, marginTop: 3 },
  al: { borderRadius: 999, width: 96, paddingVertical: 12, alignItems: 'center', overflow: 'hidden' },
  alText: { color: '#3B2A12', fontWeight: '900', fontSize: 18, textAlign: 'center' },
  backdrop: { flex: 1, backgroundColor: SCRIM },
  sheet: { backgroundColor: '#123844', borderTopLeftRadius: 24, borderTopRightRadius: 24, borderTopWidth: 2, borderColor: '#B8955A', paddingHorizontal: 16, alignItems: 'center' },
  sheetArt: { marginTop: -60 },
  sheetTitle: { color: GOLD, fontSize: 19, fontWeight: '900', marginTop: 6, marginBottom: 14 },
  plans: { flexDirection: 'row', gap: 10, alignSelf: 'stretch' },
  plan: { flex: 1, borderRadius: 14, backgroundColor: '#1F2A2E', overflow: 'hidden', alignItems: 'center', paddingTop: 30, borderWidth: 2, borderColor: 'transparent' },
  planOn: { borderColor: GOLD, backgroundColor: '#183740' },
  save: { position: 'absolute', top: 0, left: 0, backgroundColor: '#E5484D', borderBottomRightRadius: 10, paddingHorizontal: 7, paddingVertical: 3 },
  saveText: { color: '#fff', fontSize: 11, fontWeight: '800' },
  planDays: { color: GOLD, fontSize: 19, fontWeight: '900' },
  planPrice: { color: '#FFF4DE', fontSize: 15, fontWeight: '700', marginTop: 6 },
  planWas: { color: 'rgba(245,215,161,0.6)', fontSize: 12, textDecorationLine: 'line-through', marginTop: 2 },
  planFoot: { alignSelf: 'stretch', backgroundColor: GOLD, marginTop: 10, paddingVertical: 6 },
  planFootText: { color: '#3B2A12', fontSize: 12, fontWeight: '800', textAlign: 'center' },
  balance: { color: 'rgba(245,215,161,0.75)', fontSize: 13, marginTop: 14 },
  sheetAl: { alignSelf: 'stretch', backgroundColor: GOLD, borderRadius: 999, paddingVertical: 14, marginTop: 12 },
  rule: { color: '#EAF2F2', fontSize: 14.5, lineHeight: 21, marginBottom: 10 },
});
