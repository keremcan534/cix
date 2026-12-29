// One post of Anlar with its actions: the Anlar tab and a profile's Anlar draw the same card.
import Ionicons from '@expo/vector-icons/Ionicons';
import { LinearGradient } from 'expo-linear-gradient';
import { useState } from 'react';
import { Image, Pressable, View } from 'react-native';

import { Art } from '@/components/Art';
import { MomentEvent } from '@/components/moments/moment-event';
import { AVATAR_COL, useMomentStyles } from '@/components/moments/styles';
import { PhotoViewer } from '@/components/photo-viewer';
import { Text } from '@/components/text';
import { FramedAvatar, VerifiedBadge, vipShown } from '@/components/ui';
import type { Moment, User } from '@/data/mock';
import { NAME_COLORS, distanceLabel } from '@/data/social-ui';
import type { EventItem } from '@/lib/api';
import { router } from '@/lib/router';
import { useTheme } from '@/theme';

// Privileged name colors are drawn for the night background; on light paper each takes a deeper shade of its hue.
const LIGHT_NAME_COLOR: Record<string, string> = { '#FBBF24': '#9A6408', '#FF8A97': '#C8304A', '#FB923C': '#C2410C', '#A5F3F5': '#00757B' };

export function MomentCard({
  moment,
  event,
  author,
  isMe,
  svip,
  vipLook,
  frameId,
  showDistance,
  distanceText,
  liked,
  likeCount,
  timeLabel,
  commentCount,
  greeted,
  onLike,
  onComment,
  onShare,
  onGreet,
  onGift,
  onMore,
  inProfile = false,
}: {
  moment: Moment;
  /** The room event the post carries, drawn as its card. */
  event?: EventItem | null;
  author: User;
  isMe: boolean;
  svip: number;
  /** Whether their VIP icon and ring show (their look, or my settings): components/ui vipShown. */
  vipLook?: { vipIcon?: boolean; vipFrame?: boolean };
  frameId?: string;
  showDistance: boolean;
  /** A live build's distance by city ("Aynı şehir", "350 km"; null: none to show); the demo's sample one without it. */
  distanceText?: string | null;
  liked: boolean;
  likeCount: number;
  timeLabel: string;
  commentCount: number;
  greeted: boolean;
  onLike: () => void;
  onComment: () => void;
  onShare: () => void;
  onGreet: () => void;
  /** A gift to the writer (not on my own posts). */
  onGift?: () => void;
  /** The post's menu (delete my own, report someone else's). */
  onMore?: () => void;
  /** On the writer's own profile: it doesn't open itself, and greeting and gifts stay with the profile's buttons. */
  inProfile?: boolean;
}) {
  const { colors, dark, semantic } = useTheme();
  const styles = useMomentStyles();
  const female = author.gender === 'Kadın';
  const nameColor = NAME_COLORS[author.id] ? (dark ? NAME_COLORS[author.id] : (LIGHT_NAME_COLOR[NAME_COLORS[author.id]] ?? NAME_COLORS[author.id])) : null;
  const meta = [timeLabel, !isMe && showDistance ? (distanceText !== undefined ? distanceText : distanceLabel(author.distanceKm)) : null].filter(Boolean).join('  |  ');
  const openProfile = () => (isMe ? router.push('/(tabs)/profil') : router.push(`/kullanici/${author.id}`));
  const [viewing, setViewing] = useState(false);

  return (
    <View style={[styles.card, inProfile && styles.cardInProfile]}>
      <View style={styles.row}>
        {/* Every post's photo sits in the same column, and an illustrated frame stays inside it: it never reaches the
            screen's edge or the name, and the names of framed and plain posts line up. */}
        <Pressable onPress={openProfile} disabled={inProfile} style={styles.avatarCol}>
          <FramedAvatar uri={author.avatar} size={50} vipLevel={svip} frameId={frameId} online={!svip && author.online} artScale={AVATAR_COL / 50} {...vipShown(vipLook)} />
          {svip > 0 && (
            <LinearGradient colors={['#F0468E', '#FF6576']} style={styles.svipTag}>
              <Text style={styles.svipText}>VIP {svip}</Text>
            </LinearGradient>
          )}
        </Pressable>
        <Pressable style={{ flex: 1, gap: 3 }} onPress={openProfile} disabled={inProfile}>
          <View style={styles.nameRow}>
            <Text style={[styles.name, nameColor ? { color: nameColor } : null]} numberOfLines={1}>
              {author.name}
            </Text>
            {author.gender && (
              <View style={[styles.genderChip, { backgroundColor: female ? 'rgba(255,101,118,0.18)' : 'rgba(56,189,248,0.18)' }]}>
                <Art name={female ? 'cinsiyet-kadin' : 'cinsiyet-erkek'} size={14} />
                <Text style={{ color: female ? colors.pink : dark ? '#38BDF8' : '#0369A1', fontSize: 12, fontWeight: '700' }}>{author.age}</Text>
              </View>
            )}
            {author.verified && <VerifiedBadge size={15} />}
          </View>
          <Text style={styles.meta}>{meta}</Text>
        </Pressable>
        {!isMe && !inProfile && (
          <Pressable
            onPress={onGreet}
            hitSlop={6}
            style={[styles.hiBtn, greeted && styles.hiBtnDone]}
            accessibilityRole="button"
            accessibilityLabel={greeted ? `${author.name} ile sohbet` : `${author.name} kişisine selam ver`}
          >
            <Ionicons name={greeted ? 'chatbubble-ellipses' : 'hand-left'} size={13} color={greeted ? colors.text : colors.pink} />
            <Text style={[styles.hiText, greeted && { color: colors.text }]}>{greeted ? 'Sohbet' : 'Selam'}</Text>
          </Pressable>
        )}
      </View>

      <View style={styles.body}>
        {!!moment.text && <Text style={styles.text}>{moment.text}</Text>}
        {event && <MomentEvent e={event} />}
        {/* Decoded at about the size it is drawn: Android decoded the whole 1280 px photo of every card that scrolled in. */}
        {/* A tap opens the stored photo whole over the whole screen; the card's copy is cropped to the column. */}
        {moment.image && (
          <Pressable onPress={() => setViewing(true)} style={styles.imageBtn} accessibilityRole="imagebutton" accessibilityLabel="Fotoğrafı tam ekran aç">
            <Image source={{ uri: moment.image }} style={styles.image} resizeMethod="resize" />
          </Pressable>
        )}
        {viewing && moment.image && <PhotoViewer uri={moment.image} onClose={() => setViewing(false)} />}
        <View style={styles.actions}>
          <Pressable onPress={onShare} hitSlop={8} accessibilityLabel="Paylaş">
            <Ionicons name="arrow-redo-outline" size={22} color={colors.textDim} />
          </Pressable>
          {onMore && (
            <Pressable onPress={onMore} hitSlop={8} accessibilityLabel="Diğer seçenekler">
              <Ionicons name="ellipsis-horizontal" size={20} color={colors.textDim} />
            </Pressable>
          )}
          <View style={{ flex: 1 }} />
          {!isMe && !inProfile && onGift && (
            <Pressable style={styles.action} onPress={onGift} hitSlop={8} accessibilityRole="button" accessibilityLabel={`${author.name} kişisine hediye gönder`}>
              <Ionicons name="gift-outline" size={20} color={semantic.moneyText} />
              <Text style={[styles.actionText, { color: semantic.moneyText }]}>Hediye</Text>
            </Pressable>
          )}
          <Pressable style={styles.action} onPress={onLike} hitSlop={8} accessibilityRole="button" accessibilityState={{ selected: liked }} accessibilityLabel={`Beğen, ${likeCount} beğeni`}>
            <Ionicons name={liked ? 'thumbs-up' : 'thumbs-up-outline'} size={21} color={liked ? colors.pink : colors.textDim} />
            <Text style={[styles.actionText, liked && { color: colors.pink }]}>{likeCount}</Text>
          </Pressable>
          <Pressable style={styles.action} onPress={onComment} hitSlop={8} accessibilityRole="button" accessibilityLabel={`Yorumlar, ${commentCount} yorum`}>
            <Ionicons name="chatbubble-outline" size={20} color={colors.textDim} />
            <Text style={styles.actionText}>{commentCount}</Text>
          </Pressable>
        </View>
      </View>
    </View>
  );
}
