// A shop item's card and its preview, shared by Çarşı (app/magaza) and Çantam (app/canta): the card lit in the item's
// colour, and the item as it shows on a seat, in a room or in a chat (a frame round my photo, an entry banner with its
// picture, a ride, a bubble, a voice wave, a special ID).
import Ionicons from '@expo/vector-icons/Ionicons';
import { LinearGradient } from 'expo-linear-gradient';
import type { ReactNode } from 'react';
import { Image, Pressable, View } from 'react-native';

import { Text } from '@/components/text';
import { ENTRY_LOOKS, type EntryFx } from '@/components/fx/entry';
import { Halo } from '@/components/fx/float';
import { ArtFrame, frameArtOf } from '@/components/fx/frame-art';
import { DressedBubble, shopDressOf } from '@/components/fx/dressed-bubble';
import { ShopBubble } from '@/components/fx/shop-bubble';
import { AnimatedFrame, type FrameFx } from '@/components/fx/frames';
import { EdgeLight } from '@/components/fx/surface';
import { NICKNAME_ART, SPECIAL_ID_ART, frameBadgeArtOf, storeArtOf } from '@/components/StoreArt';
import { Photo } from '@/components/photo';
import { WavePreview } from '@/components/room/voice-wave';
import type { Cosmetic } from '@/data/catalog';
import { makeStyles, useTheme } from '@/theme';

/** A store item: a card lit in the item's color, its preview standing on a pool of that light. */
// Like fx/float's BreakoutCard: the item's light over the scheme's card color.
// `onPress` (Çarşı, owners 14 Dec 2026: "Önizle tuşunu kaldırıp ürüne dokununca açılsın"): a touch anywhere on the
// card opens the item's preview; its own buttons (price, Kullan, durations) still answer for themselves.
/** `corner`: a small button over the card's top-left corner (Mağaza hediyesi's 🎁), drawn beside the card's own press so the two never nest. */
export function Shelf({ hue, on, children, onPress, label, corner }: { hue: string; on?: boolean; children: ReactNode; onPress?: () => void; label?: string; corner?: ReactNode }) {
  const { colors, dark } = useTheme();
  const styles = useItemStyles();
  const card = (
    <LinearGradient
      colors={[`${hue}38`, `${hue}0A`, dark ? '#101C30' : '#FFFFFF']}
      locations={[0, 0.5, 1]}
      style={[
        styles.item,
        // Inside its touch area or its corner holder (which take the grid slot), the card fills that slot: a card
        // with a 🎁 but no preview (Sohbet balonu) was 48.5% of 48.5%, so its bubble's words broke letter by letter.
        (!!onPress || !!corner) && { width: '100%', flexGrow: 1 },
        {
          borderColor: on ? colors.primaryText : `${hue}40`,
          boxShadow: `${dark ? '0 8px 20px rgba(0,0,0,0.35)' : '0 1px 2px rgba(64,20,40,0.05), 0 8px 20px rgba(64,20,40,0.08)'}, 0 0 16px ${hue}1F`,
        },
      ]}
    >
      <EdgeLight inset={16} strength={0.4} />
      <View style={styles.halo}>
        <Halo size={90} hue={hue} strength={0.45} />
      </View>
      {on && <Text style={styles.onTag}>Kullanılıyor</Text>}
      {children}
    </LinearGradient>
  );
  const tapped = onPress ? (
    <Pressable onPress={onPress} style={({ pressed }) => [corner ? styles.fill : styles.tap, pressed && { opacity: 0.85 }]} accessibilityRole="button" accessibilityLabel={label}>
      {card}
    </Pressable>
  ) : (
    card
  );
  if (!corner) return tapped;
  return (
    <View style={onPress ? styles.tap : styles.cornerHolder}>
      {onPress ? tapped : <View style={styles.fill}>{card}</View>}
      {corner}
    </View>
  );
}

/** Every preview's height (owners, 25 Nov 2026: compact tiles, 104 before). */
export const PREVIEW_H = 86;

/** Every preview in one slot of the tallest preview's height, so the names under neighbouring tiles line up. */
export function ItemPreview(props: { item: Cosmetic; avatar: string; voice: string; still?: boolean }) {
  return (
    <View style={{ height: PREVIEW_H, alignSelf: 'stretch', alignItems: 'center', justifyContent: 'center' }}>
      <PreviewBody {...props} />
    </View>
  );
}

function PreviewBody({ item, avatar, voice, still }: { item: Cosmetic; avatar: string; voice: string; still?: boolean }) {
  const { colors } = useTheme();
  const styles = useItemStyles();
  if (item.kind === 'wave')
    return (
      <View style={{ height: PREVIEW_H, justifyContent: 'center', alignItems: 'center' }} accessibilityLabel={`${item.name} ses dalgası`}>
        <WavePreview wave={item.id} uri={avatar} color={voice} still={still} />
      </View>
    );
  const art = item.kind === 'frame' ? frameArtOf(item.id) : undefined;
  if (art) {
    // Size the avatar so the whole illustrated frame (wings, crown) fits the card.
    const size = Math.round(PREVIEW_H * 0.96 * 2 * art.hole * 1.04);
    return (
      <View style={{ height: PREVIEW_H, justifyContent: 'center', alignItems: 'center' }}>
        <ArtFrame art={art} size={size} still={still} maxScale={3}>
          <Photo uri={avatar} kind="face" style={{ width: '100%', height: '100%' }} />
        </ArtFrame>
      </View>
    );
  }
  if (item.kind === 'frame' && item.fx) {
    const badge = frameBadgeArtOf(item.id);
    return (
      <View style={{ height: PREVIEW_H, justifyContent: 'center', alignItems: 'center' }}>
        <AnimatedFrame fx={item.fx as FrameFx} size={56} still={still}>
          <Photo uri={avatar} kind="face" style={{ width: '100%', height: '100%' }} />
        </AnimatedFrame>
        {badge && <Image source={badge} style={styles.frameBadge} accessibilityLabel={item.name} />}
      </View>
    );
  }
  // The picture the team gave the item (Yönetim › Mağaza: an entry effect's, Özel ID's or Takma isim's), else the app's own.
  const pic = item.remote?.icon ? { uri: item.remote.icon.url } : storeArtOf(item.id);
  if (item.kind === 'entry') {
    // Owners, 30 Nov 2026: no "Hoş geldin" banner on the card. Its picture alone, larger; without one, a round badge in
    // the effect's colours with its creature or mark (Önizle plays the whole effect).
    if (pic) return <Image source={pic} style={styles.entryArt} accessibilityLabel={item.name} />;
    const look = ENTRY_LOOKS[(item.fx as EntryFx | undefined) ?? 'vip'];
    return (
      <LinearGradient colors={look.colors} start={{ x: 0, y: 0 }} end={{ x: 1, y: 1 }} style={styles.entryBadge} accessibilityLabel={item.name}>
        <Text style={{ fontSize: 26 }}>{look.creature ?? look.mark ?? '✨'}</Text>
      </LinearGradient>
    );
  }
  if (item.kind === 'ride' && pic) return <Image source={pic} style={styles.rideArt} accessibilityLabel={item.name} />;
  if (item.kind === 'frame' && item.color) {
    return (
      <LinearGradient colors={item.color} style={styles.framePreview}>
        <View style={styles.frameInner}>
          <Ionicons name="person" size={26} color={colors.textDim} />
        </View>
      </LinearGradient>
    );
  }
  const shopBubble = item.kind === 'bubble' ? item.remote?.bubble : undefined;
  if (shopBubble)
    // One the team added: its colours, or its picture stretched round the message as in a room.
    return (
      <View style={styles.bubbleSlot} accessibilityLabel={`${item.name} sohbet balonu`}>
        <ShopBubble look={shopBubble} style={styles.shopBubblePreview}>
          <Text style={[styles.bubbleText, { color: shopBubble.text }]}>Merhaba! 👋</Text>
        </ShopBubble>
      </View>
    );
  const dress = item.kind === 'bubble' ? shopDressOf(item.id) : null;
  if (dress)
    return (
      <View style={styles.bubbleSlot} accessibilityLabel={`${item.name} sohbet balonu`}>
        <DressedBubble dress={dress} style={styles.shopBubblePreview}>
          <Text style={styles.bubbleText}>Merhaba! 👋</Text>
        </DressedBubble>
      </View>
    );
  if (item.kind === 'bubble' && item.color) {
    const bubble = (
      <LinearGradient colors={item.color} style={[styles.bubblePreview, !!pic && styles.bubblePreviewSmall]}>
        <Text style={{ color: '#fff', fontSize: 12 }}>Merhaba!{pic ? '' : ` ${item.emoji}`}</Text>
      </LinearGradient>
    );
    if (!pic) return bubble;
    return (
      <View style={[styles.artStack, { gap: 2 }]}>
        <Image source={pic} style={styles.bubbleArt} accessibilityLabel={item.name} />
        {bubble}
      </View>
    );
  }
  if (item.kind === 'specialId') {
    return (
      <View style={styles.artStack}>
        <Image source={pic ?? (item.id === 'nick-name' ? NICKNAME_ART : SPECIAL_ID_ART)} style={styles.idArt} accessibilityLabel={item.name} />
        {/* The number itself; Takma isim and a renamed item have only their name, which stands under it. */}
        {item.name.startsWith('ID ') && <Text style={[styles.idPreview, styles.idPreviewSmall]}>{item.name.slice(3)}</Text>}
      </View>
    );
  }
  return <Text style={{ fontSize: 44, height: 64, textAlignVertical: 'center' }}>{item.emoji}</Text>;
}

const useItemStyles = makeStyles((t) => ({
  entryPreview: { flexDirection: 'row', alignItems: 'center', gap: 6, height: 40, borderRadius: 20, paddingHorizontal: 10, marginVertical: 12, maxWidth: '100%', borderWidth: 1, borderColor: 'rgba(255,255,255,0.25)' },
  entryPreviewSmall: { height: 32, marginVertical: 0 },
  entryPreviewText: { color: '#fff', fontWeight: '800', fontSize: 12, flexShrink: 1 },
  artStack: { alignItems: 'center', gap: 4 },
  rideArt: { width: 72, height: 72 },
  entryArt: { width: 74, height: 74 },
  entryBadge: { width: 60, height: 60, borderRadius: 30, alignItems: 'center', justifyContent: 'center', borderWidth: 1, borderColor: 'rgba(255,255,255,0.25)' },
  // A touchable card: the touch area takes the card's place in the grid, the card fills it (rows stay level).
  tap: { width: '48.5%' },
  cornerHolder: { width: '48.5%' },
  fill: { width: '100%', flexGrow: 1 },
  item: { width: '48.5%', borderRadius: 18, paddingHorizontal: 7, paddingVertical: 7, alignItems: 'center', gap: 3, borderWidth: 1.5 },
  halo: { position: 'absolute', top: 14, alignSelf: 'center', width: 90, height: 90 },
  onTag: { position: 'absolute', top: 8, right: 8, color: t.semantic.actionInk, backgroundColor: t.semantic.action, fontSize: 10, fontWeight: '800', borderRadius: 999, paddingHorizontal: 6, paddingVertical: 1, overflow: 'hidden', zIndex: 1 },
  framePreview: { width: 64, height: 64, borderRadius: 32, padding: 4 },
  frameInner: { flex: 1, borderRadius: 28, backgroundColor: t.colors.cardAlt, alignItems: 'center', justifyContent: 'center' },
  bubblePreview: { height: 64, justifyContent: 'center', paddingHorizontal: 12, borderRadius: 16, marginVertical: 0 },
  // Under its picture (Şeker, Galaksi, Altın): picture + gap + pill fit the preview's height, clear of the name.
  bubblePreviewSmall: { height: 28 },
  bubbleArt: { width: 46, height: 46 },
  // A dressed or team bubble's slot: the card's whole width, so the bubble's maxWidth has a width to measure against, and
  // a little lower than centre so the card's 🎁 (top left) stays clear of the words.
  bubbleSlot: { height: PREVIEW_H, alignSelf: 'stretch', justifyContent: 'center', alignItems: 'center', paddingTop: 12 },
  // The bubble as a room draws it (components/room/parts chatBubble, chatText): its own size round the message.
  shopBubblePreview: { maxWidth: '100%', paddingHorizontal: 11, paddingVertical: 7, borderRadius: 14, borderTopLeftRadius: 4 },
  bubbleText: { color: '#fff', fontSize: 14, lineHeight: 19 },
  idPreview: { color: t.colors.gold, fontSize: 30, fontWeight: '900', height: 64, textAlignVertical: 'center', letterSpacing: 2, paddingTop: 12 },
  idPreviewSmall: { fontSize: 20, height: 26, paddingTop: 0 },
  idArt: { width: 44, height: 44 },
  frameBadge: { position: 'absolute', right: -14, bottom: 0, width: 30, height: 30 },
}));
