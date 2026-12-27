import Ionicons from '@expo/vector-icons/Ionicons';
import { useLocalSearchParams } from 'expo-router';
import { router } from '@/lib/router';
import { useCallback, useEffect, useRef, useState, useSyncExternalStore, type ComponentRef, type ReactNode } from 'react';
import { FlatList, Image, Pressable, View } from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';

import { TabFadeScroll } from '@/components/tab-fade-scroll';
import { Text } from '@/components/text';
import { EntryEffect, type EntryFx, type EntryShow } from '@/components/fx/entry';
import { PlateName, VideoFx, entryClipOf } from '@/components/fx/video-fx';
import { GlossButton, hueAt } from '@/components/fx/float';
import { SCENES } from '@/components/fx/scenes';
import { MotionScope } from '@/lib/motion-scope';
import { gridRows, rowsInView, type GridRow, type RowsInView } from '@/lib/shelf-rows';
import { SwipeSteps } from '@/lib/swipe-steps';
import { Backdrop, PressableScale, glassChipOf } from '@/components/fx/surface';
import { CoinPill, Header } from '@/components/ui';
import { COSMETIC_KINDS, shopCosmetics, type Cosmetic, type CosmeticKind } from '@/data/catalog';
import { showAlert } from '@/lib/alert';
import { liveMode } from '@/lib/live';
import { useBag } from '@/lib/live/bag';
import { useLiveCatalog } from '@/lib/live/catalog-live';
import { bySeason } from '@/lib/season-core';
import { livePacks } from '@/lib/live/emoji-live';
import { useApp } from '@/store';
import { ItemPreview, PREVIEW_H, Shelf } from '@/components/store-item';
import { FramePreviewSheet } from '@/components/frame-preview';
import { ShopGiftSheet } from '@/components/shop-gift-sheet';
import { userById } from '@/data/mock';
import { canGift } from '@/lib/shop-gift-core';
import { wearNeed } from '@/lib/bag-core';
import { fonts, makeStyles, useTheme } from '@/theme';
import { Icon3D } from '@/components/Icon3D';
import { EMOJI_PACKS_ICON, StickerArt } from '@/components/ReactionArt';
import { STORE_TAB_ART } from '@/components/StoreArt';
import { voiceOf } from '@/components/room/voice-wave';

type Tab = CosmeticKind | 'emoji' | 'season';
/**
 * The shop's tabs, in order (no rides: owners, 23 Dec 2026, an entry effect is the one name). Sezonluk (owner, 8 Dec
 * 2026) first: the burç seasons' and special days' frames, bubbles and the rest, grouped by the event (lib/season-core);
 * Yakında while there are none.
 */
const TABS: { kind: Tab; label: string; emoji: string }[] = [{ kind: 'season', label: 'Sezonluk', emoji: '🗓️' }, ...COSMETIC_KINDS, { kind: 'emoji', label: 'Çıkartma paketleri', emoji: '' }];

/** The kinds Çarşı's preview sheet shows (components/frame-preview): a touch on the card opens it. */
const sheetKind = (k: string) => k === 'frame' || k === 'wave';

/** A row's cards move only while the row is on the screen; the rows kept ready above and below it stand still. */
function SeenRow({ id, seen, children }: { id: string; seen: RowsInView; children: ReactNode }) {
  const has = useCallback(() => seen.has(id), [seen, id]);
  return <MotionScope on={useSyncExternalStore(seen.subscribe, has, has)}>{children}</MotionScope>;
}
/** A row counts as on the screen when a quarter of it is, for a moment: one flying past in a fast scroll doesn't start. */
const VIEW = { itemVisiblePercentThreshold: 25, minimumViewTime: 150 };

type Pack = ReturnType<typeof livePacks>[number];
/** One line of the shelves: items, or sticker packs on their own tab. */
type ShelfRow = GridRow<{ c: Cosmetic; p?: undefined } | { p: Pack; c?: undefined }>;

export default function StoreScreen() {
  const { coins, inventory, equipped, buyCosmetic, equip, packUnlocked, buyEmojiPack, vipLevel, settings, me, blocked } = useApp();
  // Mağaza hediyesi: a profile's or a room card's "Mağazadan hediye et" opens the shop with that person picked
  // (`?hediye=<id>`); each card's small 🎁 opens the gift sheet (components/shop-gift-sheet).
  const { hediye } = useLocalSearchParams<{ hediye?: string }>();
  const [giftFor, setGiftFor] = useState<string | null>(typeof hediye === 'string' && hediye && hediye !== 'me' ? hediye : null);
  const giftPerson = giftFor && !blocked.has(giftFor) && userById(giftFor)?.name ? { id: giftFor, name: userById(giftFor).name, avatar: userById(giftFor).avatar } : null;
  const [giftShown, setGiftShown] = useState<string | null>(null);
  // The sticker packs as Yönetim › Emojiler has them now (name, price, VIP level, order, the admins' own).
  const stickerPacks = livePacks(useLiveCatalog());
  const [tab, setTab] = useState<Tab>('frame');
  // A sideways swipe on the shelves goes to the next or previous tab, which opens at its top.
  const [swipe] = useState(() => new SwipeSteps());
  const shelves = useRef<ComponentRef<typeof FlatList<ShelfRow>>>(null);
  const pick = (k: Tab) => {
    setTab(k);
    shelves.current?.scrollToOffset({ offset: 0, animated: false });
  };
  // Sezonluk is always there: until the calendar is open (Canlı ayarlar calendar_on) and an item is linked, it says Yakında.
  const tabs = TABS;
  useEffect(() =>
    swipe.set((d) => {
      const next = tabs[tabs.findIndex((k) => k.kind === tab) + d];
      if (next) pick(next.kind);
    }),
  );
  const [preview, setPreview] = useState<EntryShow | null>(null);
  // Çerçeveler: the frame round my own photo, large, on a room seat and on my profile, before I buy it (components/frame-preview).
  // Ses dalgaları the same (owner, 14 Dec 2026: "ön izleme mağaza ürününe tıklayınca çıksın"): my photo talking with
  // the wave, large and on a room's mic. `sheetKind`: the kinds a touch on the card's picture opens it for.
  const [frameShown, setFrameShown] = useState<string | null>(null);
  const t = useTheme();
  const styles = useStyles();
  // What I own, read again each time Çarşı comes to the front (the store takes it: `inventory`), so an item whose term
  // ended has its price again.
  useBag(liveMode());
  const playPreview = (c: Cosmetic) => {
    const fx = (c.fx as EntryFx | undefined) ?? 'vip';
    // The team's own entry effect (Yönetim › Mağaza): its clip and the plate my name is written on.
    const clip = c.kind === 'entry' && c.remote?.video ? { clip: c.id, plate: c.remote.plate ?? null } : {};
    setPreviewMedia(c.kind === 'entry' && !settings.reduceMotion ? entryClipOf({ fx, ...clip }) : null);
    setPreview({
      name: me.name,
      avatar: me.avatar,
      fx,
      ...clip,
    });
  };
  // The shop as Yönetim › Mağaza has it (names, prices, days, order, the team's own), else the app's own. An item no
  // longer sold (data/catalog `retired`) isn't shown at all, not even to someone who has it.
  // A seasonal item (linked to a calendar event) is only under Sezonluk, by its event. A given-only one (Doğum günü) never.
  const items =
    tab === 'season'
      ? bySeason(shopCosmetics().filter((c) => c.kind !== 'ride' && !c.retired && !c.gift), (c) => c.season).flatMap((x) => x.items)
      : shopCosmetics().filter((c) => c.kind === tab && !c.retired && !c.gift && !c.season);
  // Read once per preview: a clip not on the phone yet starts downloading and the drawn banner plays this time.
  const [previewMedia, setPreviewMedia] = useState<ReturnType<typeof entryClipOf>>(null);

  // The item's button: wear or take off what I own, the VIP lock, or its price (buy, with the confirmation). The same in
  // the frame preview's sheet; `onLock`: the sheet closes before the VIP page opens.
  // Süre paketleri (Güncelleme 8): an item with other durations shows them as chips; the price and the buy follow the
  // one picked (its main term until another is picked).
  const [picked, setPicked] = useState<Record<string, number>>({});
  const durationsOf = (c: Cosmetic) => (c.days && c.plans?.length ? [{ days: c.days, price: c.price }, ...c.plans].sort((a, b) => a.days - b.days) : null);
  const chosenOf = (c: Cosmetic) => durationsOf(c)?.find((o) => o.days === picked[c.id]) ?? { days: c.days, price: c.price };
  const cta = (c: Cosmetic, onLock?: () => void) => {
    const isEquipped = equipped[c.kind] === c.id;
    // Mine, but past my VIP level now (it dropped): locked, as Çantam shows it (server/api/vip-lapse.mjs).
    if (inventory.has(c.id) && !isEquipped && wearNeed(c.minVip, vipLevel))
      return (
        <PressableScale hitSlop={7} onPress={() => router.push('/vip')}>
          <GlossButton label={`VIP ${c.minVip}`} tone="locked" small icon={<Ionicons name="lock-closed" size={12} color={t.dark ? '#C7D2E5' : t.colors.textDim} />} />
        </PressableScale>
      );
    if (inventory.has(c.id))
      return (
        <PressableScale hitSlop={7} onPress={() => equip(isEquipped ? null : c.id, c.kind)}>
          <GlossButton label={isEquipped ? 'Çıkar' : 'Kullan'} tone={isEquipped ? 'locked' : 'action'} small />
        </PressableScale>
      );
    // "Yakında" (Yönetim › Mağaza): on the shelf, not sold yet.
    if (c.soon) return <GlossButton label="Yakında" tone="locked" small icon={<Ionicons name="time-outline" size={12} color={t.dark ? '#C7D2E5' : t.colors.textDim} />} />;
    if (c.minVip && vipLevel < c.minVip)
      return (
        <PressableScale
          hitSlop={7}
          onPress={() => {
            onLock?.();
            router.push('/vip');
          }}
        >
          <GlossButton label={`VIP ${c.minVip}`} tone="locked" small icon={<Ionicons name="lock-closed" size={12} color={t.dark ? '#C7D2E5' : t.colors.textDim} />} />
        </PressableScale>
      );
    // A free one (price 0, Yönetim › Mağaza) is taken the same way, with nothing paid.
    const price = chosenOf(c).price;
    return (
      <PressableScale hitSlop={7} onPress={() => buy(c)}>
        {price > 0 ? <GlossButton label={price.toLocaleString('tr-TR')} small icon={<Icon3D name="coin" size={16} />} /> : <GlossButton label="Ücretsiz" small />}
      </PressableScale>
    );
  };
  // The frame the preview sheet shows, as the shop lists it now (it may have left the shelf meanwhile).
  // A touch on an item's card: frames and voice waves open the preview sheet, entry effects and rides play as in a
  // room; the rest (bubbles, IDs) show whole on the card already.
  const previewOf = (c: Cosmetic) => (sheetKind(c.kind) ? () => setFrameShown(c.id) : c.kind === 'entry' ? () => playPreview(c) : undefined);
  const framePreview = frameShown ? (shopCosmetics().find((c) => c.id === frameShown && sheetKind(c.kind)) ?? null) : null;

  const buy = (c: Cosmetic) => {
    const o = chosenOf(c);
    showAlert(`${c.emoji} ${c.name}`, `${o.price > 0 ? `Fiyat: ${o.price.toLocaleString('tr-TR')} jeton` : 'Ücretsiz'} · Süre: ${o.days ? `${o.days} gün` : 'kalıcı'}`, [
      { text: 'Vazgeç', style: 'cancel' },
      {
        text: o.price > 0 ? 'Satın al' : 'Ücretsiz al',
        onPress: () => {
          const err = buyCosmetic(c.id, o.days ?? undefined);
          if (err) showAlert('Satın alınamadı', err);
        },
      },
    ]);
  };

  const packCard = (p: Pack, i: number) => {
    const owned = packUnlocked(p.id);
    const hue = hueAt(i + 2);
    return (
      <Shelf key={p.id} hue={hue}>
        <View style={styles.packPreview} accessibilityLabel={p.stickers.slice(0, 4).map((x) => x.name).join(', ')}>
          {p.stickers.slice(0, 4).map((x) => (
            <StickerArt key={x.id} id={x.id} size={30} />
          ))}
        </View>
        <Text style={styles.name}>{p.name}</Text>
        <Text style={styles.meta}>
          {p.stickers.length} çıkartma · {p.animated ? 'animasyonlu · kalıcı' : p.price || p.minVip ? 'kalıcı' : 'ücretsiz'}
        </Text>
        {/* Pinned to the card bottom, as on the other tabs. */}
        <View style={styles.cta}>
          {owned ? (
            <Text style={styles.owned}>✓ Açık</Text>
          ) : p.soon || (!liveMode() && (p.price > 0 || !!p.minVip)) ? (
            <GlossButton label="Yakında" tone="locked" small icon={<Ionicons name="time-outline" size={12} color={t.dark ? '#C7D2E5' : t.colors.textDim} />} />
          ) : p.minVip && !p.price ? (
            <View>
              <GlossButton label={`VIP ${p.minVip}`} tone="locked" small icon={<Ionicons name="lock-closed" size={12} color={t.dark ? '#C7D2E5' : t.colors.textDim} />} />
            </View>
          ) : (
            <PressableScale
              hitSlop={7}
              onPress={() => {
                const buyNow = () => {
                  const err = buyEmojiPack(p.id);
                  if (err) showAlert('Satın alınamadı', err);
                };
                // Coins go only after a yes, as with every other thing in the shop.
                if (p.price <= 0) return buyNow();
                showAlert(p.name, `${p.price.toLocaleString('tr-TR')} jeton karşılığında kalıcı olarak alınsın mı?`, [
                  { text: 'Vazgeç', style: 'cancel' },
                  { text: 'Satın al', onPress: buyNow },
                ]);
              }}
            >
              <GlossButton label={p.price > 0 ? p.price.toLocaleString('tr-TR') : 'Al'} small icon={<Icon3D name="coin" size={16} />} />
            </PressableScale>
          )}
        </View>
      </Shelf>
    );
  };
  const itemCard = (c: Cosmetic, i: number) => {
    const isEquipped = equipped[c.kind] === c.id;
    return (
      <Shelf
        hue={c.color?.[0] ?? hueAt(i)}
        on={isEquipped}
        onPress={previewOf(c)}
        key={c.id}
        label={previewOf(c) ? `${c.name} önizle` : undefined}
        // Mağaza hediyesi: a small 🎁 in the corner ("Kullanılıyor" has the other one); the card stays as it was.
        corner={
          canGift(c) ? (
            <Pressable onPress={() => setGiftShown(c.id)} hitSlop={8} style={styles.giftBtn} accessibilityRole="button" accessibilityLabel={`${c.name} hediye et`}>
              <Ionicons name="gift-outline" size={13} color={t.semantic.action} />
            </Pressable>
          ) : undefined
        }
      >
        {/* One height for every kind of preview, so names and durations line up across a row. */}
        <View style={styles.previewSlot}>
          <ItemPreview item={c} avatar={me.avatar} voice={voiceOf(me.gender, me.showGender !== false)} still={settings.reduceMotion} />
        </View>
        <Text style={styles.name} numberOfLines={2}>
          {c.name}
        </Text>
        {durationsOf(c) && !inventory.has(c.id) ? (
          <View style={styles.durations} accessibilityRole="radiogroup" accessibilityLabel="Süre">
            {durationsOf(c)!.map((o) => {
              const on = o.days === chosenOf(c).days;
              return (
                <Pressable key={o.days} onPress={() => setPicked((m) => ({ ...m, [c.id]: o.days }))} hitSlop={4} style={[styles.duration, on && styles.durationOn]} accessibilityRole="radio" accessibilityState={{ selected: on }} accessibilityLabel={`${o.days} gün, ${o.price > 0 ? `${o.price.toLocaleString('tr-TR')} jeton` : 'ücretsiz'}`}>
                  <Text style={[styles.durationText, on && styles.durationTextOn]}>{o.days}g</Text>
                </Pressable>
              );
            })}
          </View>
        ) : (
          <Text style={styles.meta}>
            {c.days ? `${c.days} gün` : 'Kalıcı'}
            {c.minVip ? ` · VIP ${c.minVip}+` : ''}
          </Text>
        )}
        {/* Pinned to the card bottom so prices line up when a name wraps to two lines. No Önizle button
            (owners, 14 Dec 2026): a touch on the card opens the preview. */}
        <View style={[styles.cta, styles.ctaRow]}>{cta(c)}</View>
      </Shelf>
    );
  };
  // Drawn by the row (lib/shelf-rows): the rows near the screen only, so a shelf of a hundred frames opens and scrolls
  // as one of ten does, and only the pictures someone comes to are fetched.
  const rows: ShelfRow[] =
    tab === 'emoji'
      ? gridRows(stickerPacks.filter((p) => !p.roomOnly && !p.retired && p.stickers.length > 0).map((p) => ({ p })), (x) => x.p.id)
      : gridRows(items.map((c) => ({ c })), (x) => x.c.id, (x) => (tab === 'season' ? (x.c.season ?? null) : null));
  const [seen] = useState(rowsInView);
  const [onSeen] = useState(() => ({ viewableItems }: { viewableItems: { item: ShelfRow }[] }) => seen.set(viewableItems.map((v) => v.item.key)));
  const drawRow = ({ item: row }: { item: ShelfRow }) =>
    'head' in row ? (
      // Sezonluk: the event's name over its first item (Koç Burcu, Yılbaşı …).
      <Text style={styles.seasonHead} numberOfLines={1}>
        {row.head}
      </Text>
    ) : (
      <SeenRow id={row.key} seen={seen}>
        <View style={styles.row}>{row.items.map(({ item: x, at }) => (x.p ? packCard(x.p, at) : itemCard(x.c, at)))}</View>
      </SeenRow>
    );
  const note =
    tab === 'season'
      ? items.length ? 'Burç sezonlarının ve özel günlerin ürünleri; her biri kendi döneminde satılır.' : 'Yakında: burç sezonlarının ve özel günlerin çerçeve, balon ve efektleri burada olacak.'
      : tab === 'emoji' ? 'Standart emojiler herkese ücretsiz. Buradaki paketler özel çizim çıkartmalardır.' : null;

  return (
    <SafeAreaView style={{ flex: 1, backgroundColor: t.colors.bg }}>
      <Backdrop scene={SCENES.store} />
      <Header title="Çarşı" right={<CoinPill coins={coins} onPress={() => router.push('/cuzdan')} />} />
      <View style={styles.tabTrack}>
        <TabFadeScroll at={tabs.findIndex((k) => k.kind === tab) / (tabs.length - 1)}>
          {tabs.map((k) => {
            const art = k.kind === 'emoji' ? EMOJI_PACKS_ICON : k.kind === 'season' ? null : STORE_TAB_ART[k.kind];
            return (
              <Pressable key={k.kind} onPress={() => pick(k.kind)} hitSlop={{ top: 4, bottom: 4 }} style={[styles.tab, styles.tabRow, tab === k.kind && styles.tabActive]}>
                {art ? <Image source={art} style={{ width: 18, height: 18 }} /> : <Text style={styles.tabText}>{k.emoji}</Text>}
                <Text style={[styles.tabText, tab === k.kind && { color: t.semantic.actionInk }]}>{k.label}</Text>
              </Pressable>
            );
          })}
        </TabFadeScroll>
      </View>

      {giftPerson && (
        <View style={styles.giftFor}>
          <Ionicons name="gift" size={14} color={t.semantic.action} />
          <Text style={styles.giftForText} numberOfLines={1}>
            {giftPerson.name} için hediye seç: eşyadaki 🎁 simgesine dokun
          </Text>
          <Pressable onPress={() => setGiftFor(null)} hitSlop={8} accessibilityRole="button" accessibilityLabel="Hediye seçimini bırak">
            <Ionicons name="close" size={16} color={t.colors.textDim} />
          </Pressable>
        </View>
      )}
      {settings.effectsOff && tab === 'entry' && (
        <Text style={styles.warn}>Efektler ayarlardan kapalı: satın aldığın giriş efektleri sende gösterilmez, diğerleri görür.</Text>
      )}

      <View style={{ flex: 1 }} {...swipe.pan.panHandlers}>
      <FlatList
        // Keyed by tab: each opens at its top with its own first rows.
        key={tab}
        ref={shelves}
        data={rows}
        keyExtractor={(r) => r.key}
        renderItem={drawRow}
        ListHeaderComponent={note ? <Text style={styles.freeNote}>{note}</Text> : undefined}
        contentContainerStyle={styles.grid}
        initialNumToRender={5}
        maxToRenderPerBatch={3}
        windowSize={5}
        onViewableItemsChanged={onSeen}
        viewabilityConfig={VIEW}
      />
      </View>
      <Text style={styles.footer}>Kozmetik satın alımları komisyon programına dahil değildir.</Text>
      <FramePreviewSheet item={framePreview ? { ...framePreview, ...chosenOf(framePreview) } : null} onClose={() => setFrameShown(null)} footer={framePreview ? cta(framePreview, () => setFrameShown(null)) : undefined} />
      {giftShown && <ShopGiftSheet item={shopCosmetics().find((c) => c.id === giftShown && canGift(c)) ?? null} to={giftPerson} onClose={() => setGiftShown(null)} />}
      {preview &&
        (previewMedia ? (
          // A video entry plays its clip as in a room, with the name banner over it; the clip ends the preview.
          <VideoFx key={`${preview.clip ?? preview.fx}-video`} media={previewMedia} muted={false} onDone={() => setPreview(null)}>
            {preview.plate ? <PlateName name={preview.name} plate={preview.plate} /> : <EntryEffect show={preview} still top={140} />}
          </VideoFx>
        ) : (
          <EntryEffect key={`${preview.fx}-${preview.ride}`} show={preview} still={settings.reduceMotion} top={140} onDone={() => setPreview(null)} />
        ))}
    </SafeAreaView>
  );
}

const useStyles = makeStyles((t) => ({
  // Owners, 30 Nov 2026: less room over the picture ("burası az daha daralabilir"): the slot is shorter and sits higher.
  previewSlot: { height: PREVIEW_H - 10, marginTop: -8, alignSelf: 'stretch', alignItems: 'center', justifyContent: 'center' },
  ctaRow: { flexDirection: 'row', alignItems: 'center', justifyContent: 'center', gap: 4, alignSelf: 'stretch' },
  durations: { flexDirection: 'row', flexWrap: 'wrap', justifyContent: 'center', gap: 4, marginBottom: 2 },
  duration: { paddingHorizontal: 7, paddingVertical: 3, borderRadius: 999, borderWidth: 1, borderColor: t.dark ? 'rgba(255,255,255,0.25)' : 'rgba(0,0,0,0.15)' },
  durationOn: { backgroundColor: t.colors.primaryText, borderColor: t.colors.primaryText },
  durationText: { color: t.colors.textDim, fontSize: 11, fontWeight: '700' },
  durationTextOn: { color: '#fff' },
  tabTrack: { marginHorizontal: 16, marginBottom: 12, borderRadius: 999, overflow: 'hidden', ...glassChipOf(t) },
  tab: { paddingHorizontal: 13, paddingVertical: 9, borderRadius: 999 },
  tabActive: { backgroundColor: t.semantic.action, boxShadow: '0 3px 12px rgba(255,95,162,0.4)' },
  tabText: { color: t.colors.textDim, fontFamily: fonts.displayBold, fontSize: 13, lineHeight: 18 },
  tabRow: { flexDirection: 'row', alignItems: 'center', gap: 5 },
  warn: { color: t.colors.gold, fontSize: 12, paddingHorizontal: 16, paddingBottom: 8 },
  grid: { rowGap: 10, paddingHorizontal: 16, paddingBottom: 30 },
  // Cards of one line share its height, as in a wrapping grid.
  row: { flexDirection: 'row', justifyContent: 'space-between', alignItems: 'stretch' },
  cta: { marginTop: 'auto', paddingTop: 2 },
  packPreview: { flexDirection: 'row', alignItems: 'center', justifyContent: 'center', gap: 2, height: 64 },
  freeNote: { width: '100%', color: t.colors.textDim, fontSize: 12, textAlign: 'center' },
  seasonHead: { width: '100%', color: t.colors.text, fontSize: 14, fontFamily: fonts.displayBold, paddingTop: 6 },
  name: { color: t.colors.text, fontFamily: fonts.display, fontSize: 14.5, lineHeight: 19, textAlign: 'center' },
  meta: { color: t.colors.textDim, fontSize: 12, textAlign: 'center' },
  owned: { color: t.colors.green, fontWeight: '700', paddingVertical: 7 },
  footer: { color: t.colors.textDim, fontSize: 12, textAlign: 'center', paddingBottom: 12 },
  giftBtn: {
    position: 'absolute', top: 7, left: 7, zIndex: 2, width: 24, height: 24, borderRadius: 12, alignItems: 'center', justifyContent: 'center',
    backgroundColor: t.dark ? 'rgba(16,28,48,0.85)' : 'rgba(255,255,255,0.92)', borderWidth: 1, borderColor: t.dark ? 'rgba(255,255,255,0.18)' : 'rgba(212,83,126,0.28)',
  },
  giftFor: { flexDirection: 'row', alignItems: 'center', gap: 6, marginHorizontal: 16, marginBottom: 8, paddingHorizontal: 12, paddingVertical: 7, borderRadius: 999, ...glassChipOf(t) },
  giftForText: { flex: 1, color: t.colors.text, fontSize: 12.5, fontWeight: '600' },
}));
