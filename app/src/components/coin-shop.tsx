// The parts of Jeton Yükle (app/cuzdan.tsx), as the owners drew them (30 Dec 2026): the balance over the wave with its
// coin, the two ways to pay as tabs, the pack cards with the chosen one in green, and the pay button at the bottom. One
// night look in every colour scheme. Sizes come from the room there is (lib/coin-shop-look packLayout), so every pack
// is on the screen at once, small phones too.
import Ionicons from '@expo/vector-icons/Ionicons';
import { LinearGradient } from 'expo-linear-gradient';
import { memo, useEffect, useRef, useState, type ReactNode } from 'react';
import { Image, Modal, Pressable, StyleSheet, View } from 'react-native';
import Animated, { Easing, useAnimatedStyle, useSharedValue, withTiming } from 'react-native-reanimated';

import { Art } from '@/components/Art';
import { KeyboardAvoid } from '@/components/keyboard-avoid';
import { coinPackArtOf } from '@/components/StoreArt';
import { Text, TextInput } from '@/components/text';
import { Avatar } from '@/components/ui';
import { customPick, tl, type CardCustom } from '@/lib/card-pay';
import type { PackLayout } from '@/lib/coin-shop-look';
import { toVip, type VipNext } from '@/lib/vip-next';

export const NIGHT = {
  bg: ['#0A0B33', '#030A22', '#020817'] as const,
  text: '#FFFFFF',
  /** Prices and small lines: the drawing's lilac. */
  dim: '#BDB6F2',
  green: '#45F5B5',
  greenInk: '#04131F',
  gold: '#FFD65C',
  line: 'rgba(122,128,220,0.5)',
  /** A pack card's own edge: clearer than the other lines. */
  edge: '#6F78D8',
  card: ['#0B1636', '#060F29'] as const,
  chosen: ['#0A3138', '#07222C'] as const,
};

/** UI motion's curve: a strong ease-out (lib's animation rules: press, small state changes). */
const EASE_OUT = Easing.bezier(0.23, 1, 0.32, 1);
/** A press that sinks under the finger; with "Hareketi azalt" or effects off it only dims a little. */
function usePress(calm: boolean) {
  const s = useSharedValue(1);
  const style = useAnimatedStyle(() => (calm ? { opacity: 1 - (1 - s.get()) * 5 } : { transform: [{ scale: s.get() }] }));
  return {
    style,
    onPressIn: () => s.set(withTiming(0.97, { duration: 110, easing: EASE_OUT })),
    onPressOut: () => s.set(withTiming(1, { duration: 160, easing: EASE_OUT })),
  };
}

/** How long the balance counts up when coins arrive. */
const COUNT_MS = 1000;
/**
 * The balance. When coins arrive it counts up, here in its own small part: only this number is drawn again on each
 * step. `onArrive`: coins came in (the screen's coin shower and haptic); never with "Hareketi azalt" or effects off.
 */
export const Balance = memo(function Balance({ coins, calm, onArrive, size }: { coins: number; calm: boolean; onArrive: () => void; size: number }) {
  const [now, setNow] = useState(coins);
  const was = useRef(coins);
  useEffect(() => {
    const from = was.current;
    was.current = coins;
    if (coins <= from || calm) return setNow(coins);
    onArrive();
    const start = Date.now();
    let frame = 0;
    const step = () => {
      const t = Math.min(1, (Date.now() - start) / COUNT_MS);
      setNow(Math.round(from + (coins - from) * (1 - (1 - t) ** 3)));
      if (t < 1) frame = requestAnimationFrame(step);
    };
    frame = requestAnimationFrame(step);
    return () => cancelAnimationFrame(frame);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [coins]);
  return (
    <Text style={{ color: NIGHT.text, fontSize: size, fontWeight: '800', fontVariant: ['tabular-nums'] }} numberOfLines={1} adjustsFontSizeToFit minimumFontScale={0.6} accessibilityLabel={`${coins.toLocaleString('tr-TR')} jeton`}>
      {now.toLocaleString('tr-TR')} jeton
    </Text>
  );
});

/** The wave and its picture behind the words: the coin (Google Play) or the gift box (card). */
export function Band({ art, height, children }: { art: 'coin' | 'gift'; height: number; children: ReactNode }) {
  return (
    <View style={{ height, justifyContent: 'center', paddingHorizontal: 20, overflow: 'hidden' }}>
      <Image
        source={art === 'coin' ? require('../../assets/store/jeton-yukle-bant.webp') : require('../../assets/store/jeton-yukle-bant-kart.webp')}
        // By its height, from the right edge: a narrow phone loses the wave's faint start, never the picture.
        style={{ position: 'absolute', right: 0, top: 0, height, width: Math.round((height * 1200) / 330) }}
        resizeMode="contain"
        accessibilityIgnoresInvertColors
      />
      <View style={{ width: '64%', gap: 1 }}>{children}</View>
    </View>
  );
}

/**
 * How to pay: two tabs of the same size, letters and mark (Google Play's billing choice asks for neither to look the
 * lesser one), each with its own mark and who takes the payment. `playImage`: Play's own picture, when it gives one.
 */
export function PayTabs({ tab, onTab, playImage }: { tab: 'play' | 'card'; onTab: (t: 'play' | 'card') => void; playImage: string | null }) {
  const one = (k: 'play' | 'card', title: string, sub: string, mark: ReactNode) => (
    <Pressable key={k} onPress={() => onTab(k)} accessibilityRole="tab" accessibilityState={{ selected: tab === k }} accessibilityLabel={title} style={[s.payTab, tab === k && s.payTabOn]}>
      {mark}
      <View style={{ flexShrink: 1 }}>
        <Text style={s.payTitle} numberOfLines={1} adjustsFontSizeToFit minimumFontScale={0.8}>
          {title}
        </Text>
        <Text style={s.paySub} numberOfLines={1}>
          {sub}
        </Text>
      </View>
    </Pressable>
  );
  return (
    <View style={s.payTabs} accessibilityRole="tablist">
      {one('play', 'Google Play', 'Google', playImage ? <Image source={{ uri: playImage }} style={{ width: 66, height: 22 }} resizeMode="contain" accessibilityIgnoresInvertColors /> : PLAY_MARK)}
      {one('card', 'Kredi kartı', 'Similar Club', CLUB_MARK)}
    </View>
  );
}
const PLAY_MARK = <Image source={require('../../assets/store/google-play.webp')} style={{ width: 22, height: 22 }} resizeMode="contain" accessibilityIgnoresInvertColors />;
const CLUB_MARK = <Image source={require('../../assets/store/similar-club.webp')} style={{ width: 22, height: 22, borderRadius: 5 }} accessibilityIgnoresInvertColors />;

/** The account the coins go to, over the card's packs. */
export function AccountStrip({ avatar, name, id, children }: { avatar?: string; name: string; id: string | null; children: ReactNode }) {
  return (
    <View style={s.strip}>
      <Avatar uri={avatar} size={28} />
      <View style={{ flex: 1 }}>
        <Text style={s.stripName} numberOfLines={1}>
          {name}
        </Text>
        {id !== null && <Text style={s.stripId}>ID {id}</Text>}
      </View>
      <View style={s.stripBar} />
      <Image source={coinPackArtOf(0)} style={{ width: 20, height: 20 }} resizeMode="contain" accessibilityIgnoresInvertColors />
      <View style={{ maxWidth: '45%' }}>{children}</View>
    </View>
  );
}

/**
 * One pack: its picture, coins, gift and price; the chosen one is green with a tick. A tap chooses it, the button at the
 * bottom buys. `tag`: a short true word on its corner (welcome gift, campaign, popular, best value). Drawn again only when its own
 * look changes (memo; `onPick(id)` is stable).
 */
export const PackCard = memo(function PackCard({ id, coins, gift, price, tag, chosen, onPick, look, calm }: { id: string; coins: number; gift?: number; price: string; tag?: string; chosen: boolean; onPick: (id: string) => void; look: PackLayout; calm: boolean }) {
  const press = usePress(calm);
  const words = (
    <View style={look.side ? { flex: 1 } : { alignItems: 'center', alignSelf: 'stretch' }}>
      <Text style={[s.coins, look.side && { fontSize: 14.5, lineHeight: 17 }]} numberOfLines={1} adjustsFontSizeToFit minimumFontScale={0.7}>
        {coins.toLocaleString('tr-TR')}
      </Text>
      {!!gift &&
        (look.side ? (
          // No room for the word beside the picture: the gift's sign says it.
          <View style={{ flexDirection: 'row', alignItems: 'center', gap: 3 }}>
            <Text style={[s.gift, { fontSize: 11, lineHeight: 13 }]}>+{gift.toLocaleString('tr-TR')}</Text>
            <Ionicons name="gift" size={10} color={NIGHT.green} />
          </View>
        ) : (
          <Text style={s.gift} numberOfLines={1} adjustsFontSizeToFit minimumFontScale={0.7}>
            +{gift.toLocaleString('tr-TR')} hediye
          </Text>
        ))}
      <Text style={[s.price, look.side && { fontSize: 11, lineHeight: 14 }]} numberOfLines={1} adjustsFontSizeToFit minimumFontScale={0.7}>
        {price}
      </Text>
    </View>
  );
  return (
    <Pressable
      onPress={() => onPick(id)}
      onPressIn={press.onPressIn}
      onPressOut={press.onPressOut}
      accessibilityRole="radio"
      accessibilityState={{ checked: chosen }}
      accessibilityLabel={`${coins.toLocaleString('tr-TR')} jeton${gift ? `, artı ${gift.toLocaleString('tr-TR')} hediye` : ''}, ${price}${tag ? `, ${tag}` : ''}`}
      style={{ flex: 1, height: look.tile }}
    >
      <Animated.View style={[press.style, { flex: 1 }]}>
        <LinearGradient colors={chosen ? NIGHT.chosen : NIGHT.card} style={[s.card, look.side && s.cardSide, chosen && s.cardOn]}>
          {look.side ? (
            <Image source={coinPackArtOf(coins)} style={{ width: look.art, height: look.art }} resizeMode="contain" accessibilityIgnoresInvertColors />
          ) : (
            // Takes what the words leave: larger letters on the phone shrink the picture, never cut a word.
            <View style={{ flex: 1, minHeight: 0, alignSelf: 'stretch', alignItems: 'center', justifyContent: 'center' }}>
              <Image source={coinPackArtOf(coins)} style={{ width: look.art, height: '100%', maxHeight: look.art }} resizeMode="contain" accessibilityIgnoresInvertColors />
            </View>
          )}
          {words}
        </LinearGradient>
        {chosen && <View style={[s.glow, look.side && { borderRadius: 12 }]} pointerEvents="none" />}
        {chosen && (
          <View style={[s.tick, look.side && { top: 3, right: 3, width: 14, height: 14 }]}>
            <Ionicons name="checkmark" size={look.side ? 10 : 12} color={NIGHT.greenInk} />
          </View>
        )}
        {!!tag && (
          <View style={[s.tag, look.side && { borderTopLeftRadius: 11, paddingVertical: 0 }]} pointerEvents="none">
            <Text style={[s.tagText, look.side && { fontSize: 8.5, lineHeight: 11 }]} numberOfLines={1} adjustsFontSizeToFit minimumFontScale={0.75}>
              {tag}
            </Text>
          </View>
        )}
      </Animated.View>
    </Pressable>
  );
});

/** The cards in rows of three; an unfinished row keeps the columns. */
export function PackGrid({ look, children }: { look: PackLayout; children: ReactNode[] }) {
  const rows: ReactNode[][] = [];
  children.forEach((c, i) => (i % 3 ? rows[rows.length - 1].push(c) : rows.push([c])));
  return (
    <View style={{ gap: look.gap, paddingHorizontal: 12 }} accessibilityRole="radiogroup">
      {rows.map((r, i) => (
        <View key={i} style={{ flexDirection: 'row', gap: 8 }}>
          {r}
          {Array.from({ length: 3 - r.length }, (_, k) => (
            <View key={`bos${k}`} style={{ flex: 1 }} />
          ))}
        </View>
      ))}
    </View>
  );
}

/** Above the buy button: the coins that will be added and the balance after them. */
export function Sums({ add, after }: { add: number; after: number | null }) {
  return (
    <View style={{ paddingHorizontal: 2 }}>
      <View style={s.sum}>
        <Text style={s.sumLabel}>Hesabına eklenecek</Text>
        <Text style={s.sumAdd}>{add.toLocaleString('tr-TR')} jeton</Text>
      </View>
      {after !== null && (
        <View style={s.sum}>
          <Text style={[s.sumLabel, { color: NIGHT.dim, fontWeight: '600' }]}>Yükleme sonrası bakiyen</Text>
          <Text style={s.sumAfter}>{after.toLocaleString('tr-TR')} jeton</Text>
        </View>
      )}
    </View>
  );
}

/** My way to the next VIP level, under the packs; opens the VIP page. */
export function VipRow({ next, onPress, height }: { next: VipNext; onPress: () => void; height: number }) {
  const text =
    next.kind === 'reach' ? `Bu yüklemeyle VIP ${next.level} olacaksın!` : next.kind === 'left' ? `${toVip(next.level)} ulaşmana ${next.points.toLocaleString('tr-TR')} puan kaldı!` : 'VIP seviyelerine bak';
  return (
    <Pressable onPress={onPress} hitSlop={4} accessibilityRole="link" accessibilityLabel={text} style={[s.vip, { height }, next.kind === 'reach' && s.vipOn]}>
      <Art name="finans-vip-elmas-paketi" size={Math.min(26, height - 4)} />
      <Text style={s.vipText} numberOfLines={1} adjustsFontSizeToFit minimumFontScale={0.8}>
        {text}
      </Text>
      <Ionicons name="chevron-forward" size={15} color={NIGHT.gold} />
    </Pressable>
  );
}

/** "Diğer 3 paketi göster": the packs waiting under the grid, and back. */
export function MoreRow({ count, open, onPress, height }: { count: number; open: boolean; onPress: () => void; height: number }) {
  return (
    <Pressable onPress={onPress} hitSlop={6} accessibilityRole="button" accessibilityState={{ expanded: open }} style={[s.more, { height }]}>
      <Text style={s.moreText}>{open ? 'Daha az göster' : `Diğer ${count} paketi göster`}</Text>
      <Ionicons name={open ? 'chevron-up' : 'chevron-down'} size={16} color={NIGHT.dim} />
    </Pressable>
  );
}

/** The row under the card's packs: any amount from the server's least one on, with its own gift. */
export function CustomRow({ custom, coins, chosen, onPress, height }: { custom: CardCustom; coins: number | null; chosen: boolean; onPress: () => void; height: number }) {
  return (
    <Pressable onPress={onPress} accessibilityRole="button" style={[s.custom, { height }, chosen && s.cardOn]}>
      <Image source={coinPackArtOf(custom.minCoins)} style={{ width: height - 8, height: height - 8 }} resizeMode="contain" accessibilityIgnoresInvertColors />
      <Text style={s.customText} numberOfLines={1} adjustsFontSizeToFit minimumFontScale={0.75}>
        {coins ? `${coins.toLocaleString('tr-TR')} jeton` : `${custom.minCoins.toLocaleString('tr-TR')} jeton ve üzeri`}
      </Text>
      {custom.bonusPercent > 0 && <Text style={s.customGift}>%{custom.bonusPercent.toLocaleString('tr-TR')} hediye</Text>}
      <Ionicons name={coins ? 'create-outline' : 'chevron-forward'} size={17} color={NIGHT.text} />
    </Pressable>
  );
}

/** The amount's own small window: what is written, its gift and price as the server counts them. */
export function CustomSheet({ custom, start, onClose, onDone }: { custom: CardCustom; start: number | null; onClose: () => void; onDone: (coins: number) => void }) {
  const [typed, setTyped] = useState(start ? String(start) : '');
  const amount = Number(typed) || 0;
  const q = customPick(custom, amount);
  return (
    <Modal transparent animationType="fade" onRequestClose={onClose} statusBarTranslucent>
      <KeyboardAvoid style={{ flex: 1, justifyContent: 'flex-end' }}>
        <Pressable style={[StyleSheet.absoluteFill, { backgroundColor: 'rgba(2,6,20,0.6)' }]} onPress={onClose} accessibilityLabel="Kapat" />
        <View style={s.sheet}>
          <View style={{ flexDirection: 'row', alignItems: 'center' }}>
            <Text style={s.sheetTitle}>Kaç jeton almak istersin?</Text>
            <Pressable onPress={onClose} hitSlop={12} accessibilityRole="button" accessibilityLabel="Kapat">
              <Ionicons name="close" size={22} color={NIGHT.text} />
            </Pressable>
          </View>
          <TextInput
            value={typed ? amount.toLocaleString('tr-TR') : ''}
            onChangeText={(t) => setTyped(t.replace(/\D/g, '').replace(/^0+/, '').slice(0, 9))}
            keyboardType="number-pad"
            autoFocus
            placeholder={custom.minCoins.toLocaleString('tr-TR')}
            placeholderTextColor="rgba(189,182,242,0.5)"
            style={s.input}
            accessibilityLabel="Jeton miktarı"
          />
          <Text style={s.sheetNote}>
            {q.ok
              ? q.pick.bonusCoins
                ? `+${q.pick.bonusCoins.toLocaleString('tr-TR')} hediye · ${tl(q.pick.priceKurus)}`
                : tl(q.pick.priceKurus)
              : q.reason}
          </Text>
          <PayButton title="Tamam" disabled={!q.ok} onPress={() => q.ok && onDone(q.pick.coins)} />
        </View>
      </KeyboardAvoid>
    </Modal>
  );
}

/** The one green button at the bottom. */
export function PayButton({ title, icon, disabled, onPress }: { title: string; icon?: keyof typeof Ionicons.glyphMap; disabled?: boolean; onPress: () => void }) {
  return (
    <Pressable onPress={onPress} disabled={disabled} accessibilityRole="button" accessibilityState={{ disabled: !!disabled }} style={({ pressed }) => [s.pay, (pressed || disabled) && { opacity: disabled ? 0.55 : 0.85 }]}>
      {icon && <Ionicons name={icon} size={22} color={NIGHT.greenInk} />}
      <Text style={s.payText} numberOfLines={1} adjustsFontSizeToFit minimumFontScale={0.7}>
        {title}
      </Text>
    </Pressable>
  );
}

/** Who takes the payment, under the button. */
export function PaidWith({ store }: { store: 'play' | 'apple' }) {
  return (
    <View style={s.with}>
      {store === 'apple' ? <Ionicons name="logo-apple" size={16} color={NIGHT.text} /> : <Image source={require('../../assets/store/google-play.webp')} style={{ width: 15, height: 16 }} resizeMode="contain" accessibilityIgnoresInvertColors />}
      <Text style={s.withText}>{store === 'apple' ? 'App Store ile ödeme' : 'Google Play ile ödeme'}</Text>
    </View>
  );
}

const s = StyleSheet.create({
  payTabs: { flexDirection: 'row', gap: 4, marginHorizontal: 12, padding: 3, borderRadius: 14, borderWidth: 1, borderColor: NIGHT.line, backgroundColor: '#071029' },
  payTab: { flex: 1, height: 38, borderRadius: 11, borderWidth: 1.4, borderColor: 'transparent', flexDirection: 'row', alignItems: 'center', justifyContent: 'center', gap: 8, paddingHorizontal: 8 },
  payTabOn: { backgroundColor: '#0A2A33', borderColor: NIGHT.green },
  payTitle: { color: NIGHT.text, fontSize: 14, lineHeight: 17, fontWeight: '800' },
  paySub: { color: NIGHT.dim, fontSize: 10.5, lineHeight: 13, fontWeight: '600' },
  strip: { flexDirection: 'row', alignItems: 'center', gap: 8, height: 40, marginHorizontal: 12, paddingHorizontal: 10, borderRadius: 12, borderWidth: 1, borderColor: NIGHT.line, backgroundColor: '#080F2C' },
  stripName: { color: NIGHT.text, fontSize: 13, lineHeight: 16, fontWeight: '800' },
  stripId: { color: NIGHT.dim, fontSize: 11, lineHeight: 14 },
  stripBar: { width: 1, height: 24, backgroundColor: NIGHT.line },
  card: { flex: 1, borderRadius: 14, borderWidth: 1.5, borderColor: NIGHT.edge, alignItems: 'center', paddingVertical: 4, paddingHorizontal: 5 },
  cardSide: { flexDirection: 'row', gap: 5, borderRadius: 12, paddingVertical: 2, paddingHorizontal: 4 },
  cardOn: { borderColor: NIGHT.green, borderWidth: 1.8 },
  glow: { position: 'absolute', top: 0, left: 0, right: 0, bottom: 0, borderRadius: 14, boxShadow: '0 0 14px 1px rgba(64,224,240,0.55), inset 0 0 18px rgba(64,224,240,0.28)' },
  sum: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between' },
  sumLabel: { color: NIGHT.text, fontSize: 14, fontWeight: '700' },
  sumAdd: { color: NIGHT.green, fontSize: 18, lineHeight: 22, fontWeight: '800' },
  sumAfter: { color: NIGHT.text, fontSize: 14, lineHeight: 19, fontWeight: '700' },
  vip: { flexDirection: 'row', alignItems: 'center', justifyContent: 'center', gap: 7, marginTop: 8, marginHorizontal: 12, borderRadius: 12, paddingHorizontal: 8 },
  vipOn: { backgroundColor: 'rgba(255,214,92,0.14)' },
  vipText: { color: NIGHT.gold, fontSize: 14, fontWeight: '700', flexShrink: 1 },
  more: { flexDirection: 'row', alignItems: 'center', justifyContent: 'center', gap: 6, marginTop: 6 },
  moreText: { color: NIGHT.dim, fontSize: 14, fontWeight: '700' },
  tick: { position: 'absolute', top: 6, right: 6, width: 18, height: 18, borderRadius: 9, alignItems: 'center', justifyContent: 'center', backgroundColor: NIGHT.green },
  // A ribbon in the card's own corner, clear of the tick.
  tag: { position: 'absolute', top: 0, left: 0, maxWidth: '78%', borderTopLeftRadius: 13, borderBottomRightRadius: 10, paddingLeft: 8, paddingRight: 8, paddingVertical: 1.5, backgroundColor: NIGHT.gold },
  tagText: { color: '#2A1600', fontSize: 9.5, lineHeight: 12, fontWeight: '800' },
  coins: { color: NIGHT.text, fontSize: 18, lineHeight: 21, fontWeight: '800', fontVariant: ['tabular-nums'] },
  gift: { color: NIGHT.green, fontSize: 11.5, lineHeight: 14, fontWeight: '700' },
  price: { color: NIGHT.dim, fontSize: 13, lineHeight: 16, fontWeight: '600' },
  custom: { flexDirection: 'row', alignItems: 'center', gap: 8, marginHorizontal: 12, marginTop: 8, paddingHorizontal: 10, borderRadius: 12, borderWidth: 1.5, borderColor: NIGHT.edge, backgroundColor: '#0B0F33' },
  customText: { flex: 1, color: NIGHT.text, fontSize: 13.5, fontWeight: '700' },
  customGift: { color: NIGHT.gold, fontSize: 14, fontWeight: '800' },
  sheet: { backgroundColor: '#0B1430', borderTopLeftRadius: 20, borderTopRightRadius: 20, borderWidth: 1, borderColor: NIGHT.line, padding: 18, paddingBottom: 26, gap: 12 },
  sheetTitle: { flex: 1, color: NIGHT.text, fontSize: 17, fontWeight: '800' },
  sheetNote: { color: NIGHT.dim, fontSize: 13.5, fontWeight: '600', textAlign: 'center' },
  input: { height: 52, borderRadius: 14, borderWidth: 1.2, borderColor: NIGHT.line, color: NIGHT.text, fontSize: 24, fontWeight: '800', textAlign: 'center', backgroundColor: '#060E27' },
  pay: { height: 48, borderRadius: 14, backgroundColor: NIGHT.green, flexDirection: 'row', alignItems: 'center', justifyContent: 'center', gap: 10, paddingHorizontal: 14 },
  payText: { color: NIGHT.greenInk, fontSize: 17.5, fontWeight: '800', flexShrink: 1 },
  with: { flexDirection: 'row', alignItems: 'center', justifyContent: 'center', gap: 7, height: 22 },
  withText: { color: NIGHT.text, fontSize: 12.5, fontWeight: '600' },
});
