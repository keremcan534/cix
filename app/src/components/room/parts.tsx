import Ionicons from '@expo/vector-icons/Ionicons';
import { LinearGradient } from 'expo-linear-gradient';
import { memo, useCallback, useEffect, useMemo, useRef, useState, type ReactElement } from 'react';
import { Animated, Dimensions, Easing, Image, Keyboard, Pressable, StyleSheet, View, type HostInstance } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';

import { Text } from '@/components/text';
import { Avatar, FramedAvatar, VerifiedBadge } from '@/components/ui';
import { MarkLayer } from '@/components/profile-mark';
import { GiftArt, giftArtOf, giftSource } from '@/components/GiftArt';
import { EmojiText, ReactionArt, StickerArt, isAnimatedSticker, messagePreview, stickersOf } from '@/components/ReactionArt';
import { cosmeticById } from '@/data/catalog';
import { userById, type Gift } from '@/data/mock';
import { useCell, type Cell } from '@/lib/cell';
import type { FeedMsg } from '@/lib/chat-feed';
import { reportableLine } from '@/lib/line-report';
import { isStageSticker } from '@/lib/live/emoji-live';
import { isBigArt } from '@/lib/stage-emoji';
import { stickerIdOf } from '@/lib/stickers';
import { micHaptic, pressHaptic, tapHaptic } from '@/lib/haptics';
import { SCRIM, colors, edge, fonts, semantic, tonedSheet, inMyTone, useTheme } from '@/theme';
import { Icon3D } from '@/components/Icon3D';
import { Art } from '@/components/Art';
import { HOST_FRAME_SCALE, SEAT_ART } from '@/components/RoomArt';
import { isPlainSeat, seatColorOf, type SeatColorId } from '@/data/seat-colors';
import { SeatPouf } from '@/components/room/seat-pouf';
import { Gloss, Shine, useSpringPress } from '@/components/fx/surface';
import { Photo } from '@/components/photo';
import { RoleIcon, type StaffMark } from '@/components/room/role-mark';
import { VOICE_RING, VoiceWave } from '@/components/room/voice-wave';
import { frameArtOf } from '@/components/fx/frame-art';
import { BondBubble, BondChip, BondKnot, BondLine } from '@/components/room/room-bonds';
import type { RoomBond } from '@/data/bonds';
import { PK_LINE, nameLine, nameRow, nameSize } from '@/lib/seat-fit';
import { glowReach, ringReach, seatRoom } from '@/lib/seat-cell';
import { PILL_GAP, pkPillBox, pkPillFill, pkPointsText } from '@/lib/pk';
import { compact } from '@/lib/compact';
import { useLiveCatalog } from '@/lib/live/catalog-live';
import { useTalking, type Talkers } from '@/lib/live/talkers';
import { levelsLive, voiceLevel } from '@/lib/live/voice-level';
import { RollingNumber } from '@/components/fx/rolling-number';
import { BounceBadge } from '@/components/fx/bounce-badge';
import { AssetView } from '@/components/fx/anim-player';
import { eventBubbleOf } from '@/components/events/event-dress-art';
import { DressedBubble, shopDressOf } from '@/components/fx/dressed-bubble';
import { ShopBubble } from '@/components/fx/shop-bubble';
import type { Asset } from '@/data/animations';
import { GlyphIcon, MIC_RING, UiIcon } from '@/components/UiIcon';
import { RankBadge } from '@/components/rank/rank-badge';
import { RankName } from '@/components/rank/rank-name';
import type { RankLook } from '@/lib/rank-core';

export type ChatMsg = FeedMsg;
export type RoomRole = 'owner' | 'admin' | 'member';
export const ROLE_RANK: Record<RoomRole, number> = { owner: 3, admin: 2, member: 1 };

export { VOICE_RING } from '@/components/room/voice-wave';

function SeatView({
  index,
  userId,
  gender,
  wave,
  host,
  crown = host,
  vipLevel,
  noVipIcon,
  noVipFrame,
  frameId,
  talkers,
  muted,
  staff,
  seatColor,
  locked,
  compact,
  reactions,
  still,
  anchorRef,
  camera,
  teamColor,
  pkPoints,
  cilve,
  cilveTop,
  avatarSize,
  slotWidth,
  roomTop,
  layer,
  modMuted,
  invitee,
  similarity,
  bondLink,
  bondKnot,
  mini,
  enterDelay,
  onPress,
  rank,
}: {
  /** The seated person's Rütbe (badge after the name), as the server says others see it. */
  rank?: RankLook | null;
  /** What the seat shows of its person (`seatFace`), so a new name or photo draws it again. */
  face?: string;
  index: number;
  userId: string | null;
  /** The seated person's gender, for the speaking ring's color (VOICE_RING). */
  gender?: 'Kadın' | 'Erkek' | null;
  /** Their worn voice wave (shop 'wave' slot, components/room/voice-wave); none: the plain ring. */
  wave?: string | null;
  host: boolean;
  /**
   * The host seat's crown and gold frame: while it is empty or its owner sits there. Someone else on it (mic 1 is
   * anyone's since 14 Dec 2026) sits in the big seat without them, so nobody reads them as the room's owner.
   */
  crown?: boolean;
  vipLevel: number;
  /** Their VIP icon / ring turned off (components/ui vipShown): plain values, so the seat compares them cheaply. */
  noVipIcon?: boolean;
  noVipFrame?: boolean;
  frameId?: string;
  /** Who talks in the room now (lib/live/talkers): the seat follows its own person; none: never talking. */
  talkers?: Talkers;
  muted: boolean;
  /** The staff mark, before the name (components/room/role-mark RoleIcon), never on the photo. */
  staff?: StaffMark | null;
  /** The room's color for its empty mics (data/seat-colors); none or unknown: the default (silver). */
  seatColor?: SeatColorId | null;
  locked?: boolean;
  /** Host seat sharing the top row (e.g. with the boss seat). */
  compact?: boolean;
  /** The room's seat emoji; this seat draws its own person's (undefined: none are shown). */
  reactions?: SeatReactions;
  /** Reduce motion: show the reaction without bouncing. */
  still?: boolean;
  /** Receives the avatar view so the room can measure where gifts should land. */
  anchorRef?: (v: HostInstance | null) => void;
  /** Sharing camera in the room (live badge on the seat). */
  camera?: boolean;
  /** Team PK: ring in the team colour around the avatar. */
  teamColor?: string;
  /** PK running: points this person received since the PK started (server value). */
  pkPoints?: number;
  /** Cilveli Mod on (lib/live/cilve): the gift coins this person got in the room today, on the PK pill's line (a PK's own pill wins). */
  cilve?: number;
  /** Cilveli Mod: the room's first in cilve now (owners, 30 Nov 2026: a crown on #1 all the while, as the PK's first). */
  cilveTop?: boolean;
  /** Layout overrides (team PK arena). */
  avatarSize?: number;
  slotWidth?: number;
  /**
   * The px free above the face, where its frame's crown may go (lib/seat-cell seatRoom); none: a row of seats'
   * (SEAT_TOP). A container with less room above (a team PK's halves, a video tile) says how much.
   */
  roomTop?: number;
  /**
   * The seat's place in its container's stacking (zIndex): a row higher on the screen is drawn over the rows under it,
   * so its name and points pill cover a lower row's crown tip, never the reverse. Seats of one row share it.
   */
  layer?: number;
  /** The mic was switched off by the room's management (red badge), not by its owner (grey badge). */
  modMuted?: boolean;
  /** Empty seat held for a pending mic invite (name of the invited person). */
  invitee?: string;
  /** How much this person has in common with you (lib/similarity), read out with the seat; not on your own seat. */
  similarity?: number;
  /**
   * Lv4 bond with the person on the next seat of the row: a line to their avatar (`gap`: the row's gap), drawn behind
   * this seat's face and frame (lib/bond-link).
   */
  /** `couple`: a relationship's mic link (lib/bond-link), drawn in its Kalp Seviyesi's look. */
  bondLink?: { bond: RoomBond; gap: number; couple?: number } | null;
  /** Lv4 bond with the person on the seat before this one: the line's knot, drawn over both faces' frames. */
  bondKnot?: { bond: RoomBond; gap: number } | null;
  /** Küçült: a small avatar (no frame) over the mic's number, in the room's mic strip; nothing else under it. */
  mini?: boolean;
  /** Entering the room the mics come in one after another, like a wave: this seat's wait (ms). */
  enterDelay?: number;
  /** Told which seat, so the room passes the same function to every seat on every draw (Seat below). */
  onPress: (index: number) => void;
}) {
  // The name's frame, badge and crown pictures may come from the team's catalog.
  useLiveCatalog();
  const speaking = useTalking(talkers, userId);
  // The ring around a speaker grows and glows with their voice (lib/live/voice-level). The demo's rooms have no
  // voices: while someone "talks" there, the level flickers the way speech does.
  const level = userId ? voiceLevel(userId) : voiceLevel('');
  useEffect(() => {
    if (!speaking || still || levelsLive()) return;
    const steps = [0.55, 0.2, 0.85, 0.35, 0.7, 0.15, 0.95, 0.4];
    const talk = Animated.loop(Animated.sequence(steps.map((toValue, i) => Animated.timing(level, { toValue, duration: 110 + (i % 3) * 45, useNativeDriver: true }))));
    talk.start();
    return () => {
      talk.stop();
      level.setValue(0);
    };
  }, [speaking, still, level]);
  // The wave on entering, and the face sinking a little under the finger.
  const [appear] = useState(() => new Animated.Value(enterDelay === undefined || still ? 1 : 0));
  useEffect(() => {
    if (enterDelay === undefined || still) return;
    Animated.timing(appear, { toValue: 1, delay: enterDelay, duration: 420, easing: Easing.out(Easing.back(1.4)), useNativeDriver: true }).start();
  }, [appear, enterDelay, still]);
  const press = useSpringPress(0.9);

  const user = userId ? userById(userId) : null;
  // The room's word wins (its looks, null: hidden); else what this phone knows of them.
  const g = gender !== undefined ? gender : user?.showGender === false ? null : user?.gender;
  const voice = g ? VOICE_RING[g] : VOICE_RING.none;
  const size = avatarSize ?? (host ? 60 : 48);
  // The frame's picture and the speaking ring keep to this seat's cell (lib/seat-cell): off the next seats and the row
  // above, a frame's hanging gems behind its own name (drawn over them, in a dark capsule), the speaking ring off the
  // name's letters; the same for every frame and wave. One object per size, so the framed photo isn't redrawn.
  const room = useMemo(() => seatRoom(size, slotWidth, roomTop), [size, slotWidth, roomTop]);
  // Small faces: a smaller icon and no badge by the name. The name grows a little with the face (lib/seat-fit, which
  // sizes the stage by the same numbers) and may be as wide as the seat's slot.
  const small = size < 46;
  // The host's crown and the staff mark sit before the name, the blue tick after it (only where the slot has room for
  // it: five to a row it would leave the name three letters); the name gives them its room, so the line stays inside
  // the seat's slot.
  const mark = nameSize(size) + 2;
  const tick = !!user?.verified && !small && (!slotWidth || slotWidth >= 84);
  // A shop frame's picture (its gems hang behind the name): the name line sits in a soft dark capsule, so the gems read
  // as behind a label, not on its letters. The line keeps its height (lib/seat-fit nameLine); its width the slot's.
  const capsule = !!user && !mini && !!frameArtOf(frameId);
  const pictured = capsule;
  // A picture frame covers the ring round the face, so its wearer's wave goes inside the frame's hole, on the photo's
  // rim under the picture (owners, 28 Nov 2026: "çerçeveler ses dalgalarını kapamasın ama dikkat et": the frame
  // never covers the wave, the wave never covers the frame, nothing leaves the seat). Every other face: round it.
  const rim = useMemo(
    () => (speaking && pictured ? (disc: number) => <VoiceWave wave={wave} size={disc} color={voice} level={level} still={still} inside /> : undefined),
    [speaking, pictured, wave, voice, level, still],
  );
  // A capsule may use the slot's edge air (1 px each side instead of 3), so a framed name is cut only 2 px sooner than a plain one.
  const line = nameRow({ slot: slotWidth, pad: capsule ? 2 + 2 * CAPSULE_PAD : 6, mark: mark + 3, host: !!crown, staff: !!user && !!staff, rank: !!user && !!rank?.badge, tick });
  const name = {
    fontSize: nameSize(size),
    lineHeight: nameLine(size),
    maxWidth: line.width,
  };
  // An empty or locked seat is the pouf in the room's seat color (a pending invite keeps the gold bubble); the host's
  // own photo sits in the gold host frame unless they wear a VIP or shop frame.
  // Standart is the plain glass seat (no cushion), as before the colors.
  const pouf = !user && (locked || !invitee) && !isPlainSeat(seatColor);
  const hostFrame = crown && !mini ? SEAT_ART.hostFrame : undefined;
  const frameSize = Math.round(size * HOST_FRAME_SCALE);
  const muteText = modMuted ? ', yönetim tarafından susturuldu' : muted ? ', mikrofonu kapalı' : '';
  const label = user
    ? `${index + 1}. mikrofon, ${user.name}${similarity !== undefined ? `, sana yüzde ${similarity} benzer` : ''}${muteText}${pkPoints !== undefined ? `, ${pkPoints} PK puanı` : ''}${cilveTop ? ', cilvede birinci' : ''}`
    : `${index + 1}. mikrofon, ${locked ? 'kilitli' : invitee ? `${invitee} için davet bekliyor` : 'boş'}`;

  return (
    <Pressable
      onPress={() => onPress(index)}
      onPressIn={press.onPressIn}
      onPressOut={press.onPressOut}
      accessibilityRole="button"
      accessibilityLabel={label}
      style={[styles.seat, slotWidth ? { width: slotWidth } : host ? (compact ? { width: 96 } : styles.hostSeat) : { width: '20%' }, layer !== undefined && { zIndex: layer }]}
    >
      {/* First, so this face's frame and the next seat (drawn after this one) cover its two ends (lib/bond-link). */}
      {user && bondLink && !mini && <BondLine bond={bondLink.bond} size={size} gap={bondLink.gap} couple={bondLink.couple} />}
      <Animated.View
        style={[
          styles.seatBody,
          { opacity: appear, transform: [{ translateY: appear.interpolate({ inputRange: [0, 1], outputRange: [10, 0] }) }, { scale: appear.interpolate({ inputRange: [0, 1], outputRange: [0.6, 1] }) }] },
        ]}
      >
        <Animated.View ref={anchorRef} collapsable={false} style={{ width: size, height: size, borderRadius: size / 2, alignItems: 'center', justifyContent: 'center', transform: [{ scale: press.scale }] }}>
          {/* Behind the photo and its frame, round the face: the same ring for every speaker (components/room/voice-wave).
              The owners' call (güncelleme 5, "dalgalar çerçeveyi kesiyor"): the ring never covers a frame. A picture
              frame's wearer has it inside the frame's hole instead (`rim`). */}
          {speaking && !pictured && <VoiceWave wave={wave} size={size} color={voice} level={level} still={still} reach={ringReach(size, room)} glow={glowReach(size, room)} />}
          {user && !mini && (vipLevel > 0 || frameId) ? (
            <FramedAvatar uri={user.avatar} size={size} vipLevel={vipLevel} frameId={frameId} room={room} markUid={userId ?? undefined} noVipIcon={noVipIcon} noVipFrame={noVipFrame} rim={rim} />
          ) : user ? (
            <>
              <Photo uri={user.avatar} kind="face" style={{ width: size, height: size, borderRadius: size / 2 }} />
              {/* Profil izleri: on the photo, under the host's gold frame (components/profile-mark). */}
              {!mini && <MarkLayer uid={userId} size={size} />}
              {hostFrame !== undefined && (
                <Image
                  source={hostFrame}
                  style={{ position: 'absolute', width: frameSize, height: frameSize, left: (size - frameSize) / 2, top: (size - frameSize) / 2 }}
                  accessibilityIgnoresInvertColors
                />
              )}
            </>
          ) : pouf ? (
            <View style={{ width: size, height: size }}>
              <SeatPouf color={seatColorOf(seatColor).color} locked={locked} size={size} />
              {!locked && (
                // The "+" on the seat's shaded front, under its gold band; its shadow keeps it seen on a light color.
                <View pointerEvents="none" style={[StyleSheet.absoluteFill, { top: size * 0.36, alignItems: 'center', justifyContent: 'center' }]}>
                  <Ionicons name="add" size={mini ? 12 : Math.round(Math.max(13, Math.min(24, size * 0.28)))} color="rgba(255,255,255,0.9)" style={styles.seatPlus} />
                </View>
              )}
            </View>
          ) : (
            // A glass bubble lit from above instead of a dashed outline; gold while a mic invite is pending.
            <LinearGradient
              colors={['rgba(255,255,255,0.09)', 'rgba(255,255,255,0.02)']}
              style={[styles.emptySeat, { width: size, height: size, borderRadius: size / 2 }, invitee && !locked ? styles.invitedSeat : null]}
            >
              <Ionicons name={locked ? 'lock-closed' : invitee ? 'hourglass-outline' : 'add'} size={mini ? 13 : Math.round(Math.max(15, Math.min(28, size * 0.32)))} color={invitee && !locked ? colors.gold : 'rgba(255,255,255,0.42)'} />
            </LinearGradient>
          )}
          {teamColor && user && <View pointerEvents="none" style={[styles.teamRing, { width: size + 8, height: size + 8, borderRadius: (size + 8) / 2, borderColor: teamColor }]} />}
          {/* Cilvede birinci: a crown on the face's top left, tilted, clear of a frame's own ornament at the top. */}
          {cilveTop && user && !mini && (
            <Icon3D
              name="crown"
              size={Math.round(Math.max(14, size * 0.4))}
              style={{ position: 'absolute', top: -Math.round(size * 0.22), left: -Math.round(size * 0.1), transform: [{ rotate: '-24deg' }], zIndex: 3 }}
            />
          )}
          {camera && user && (
            <View style={styles.camBadge} accessibilityLabel="Kamerası açık">
              <Ionicons name="videocam" size={10} color={semantic.liveInk} />
            </View>
          )}
          {(muted || modMuted) && (
            <View style={[styles.mutedBadge, !modMuted && styles.selfMutedBadge]}>
              <Ionicons name={modMuted ? 'mic-off' : 'mic-off-outline'} size={10} color="#fff" />
            </View>
          )}
          {reactions && user && userId && <SeatReactionOf reactions={reactions} userId={userId} size={size} room={slotWidth} still={still} />}
        </Animated.View>
        {mini ? (
          // Küçült: only the mic's number (the host's crown, a staff member's mark), so the strip stays one short line per row.
          <View style={styles.miniLabel}>{crown ? <Icon3D name="crown" size={11} /> : user && staff ? <RoleIcon mark={staff} size={11} /> : <Text style={styles.miniNum}>{index + 1}</Text>}</View>
        ) : (
          <View style={[{ flexDirection: 'row', alignItems: 'center', gap: 3 }, capsule && styles.nameCapsule]}>
            {crown && <Icon3D name="crown" size={mark} />}
            {user && line.staff && <RoleIcon mark={staff} size={mark} />}
            {/* Not scaled with the phone's text size: the stage is fitted to this line's height (lib/seat-fit nameLine). */}
            <Text style={[styles.seatName, name, !user && { color: colors.textDim, fontWeight: '500' }]} numberOfLines={1} maxFontSizeMultiplier={1}>
              {user ? user.name : invitee && !locked ? 'Davet' : `${index + 1}`}
            </Text>
            {line.rank && rank && <RankBadge tier={rank.tier} size={mark} />}
            {tick && <VerifiedBadge size={11} />}
          </View>
        )}
        {/* The points line is kept under every name, PK or not (lib/seat-fit PK_LINE): a PK starting moves nothing. */}
        {!mini && (
          <View style={styles.pkLine}>
            {user && pkPoints !== undefined ? <PkPoints value={pkPoints} still={still} width={slotWidth} /> : user && cilve !== undefined ? <PkPoints value={cilve} still={still} width={slotWidth} cilve /> : null}
          </View>
        )}
      </Animated.View>
      {/* Last, so the knot of the line from the seat before is over both frames (lib/bond-link). */}
      {user && bondKnot && !mini && <BondKnot bond={bondKnot.bond} size={size} gap={bondKnot.gap} right={userId} talkers={talkers} />}
    </Pressable>
  );
}

/** The same values, small objects included (a bond's link, a Rütbe look): a new object with the same words is the same. */
const same = (a: unknown, b: unknown, depth = 2): boolean => {
  if (Object.is(a, b)) return true;
  if (!depth || typeof a !== 'object' || typeof b !== 'object' || !a || !b) return false;
  const x = a as Record<string, unknown>;
  const y = b as Record<string, unknown>;
  const keys = Object.keys(x);
  return keys.length === Object.keys(y).length && keys.every((k) => same(x[k], y[k], depth - 1));
};
const SEAT_OBJECTS = new Set(['rank', 'staff', 'bondLink', 'bondKnot']);

/**
 * A mic of the room. The room draws itself again on every message, gift and opened sheet; a seat whose own values are
 * the same isn't drawn again with it (25 framed faces each time was most of a busy room's work). What a seat shows of
 * its person comes from the app's people list, not from its props: `seatFace` puts it in the props (`face`).
 */
export const Seat = memo(SeatView, (a, b) => {
  const x = a as Record<string, unknown>;
  const y = b as Record<string, unknown>;
  const keys = new Set([...Object.keys(x), ...Object.keys(y)]);
  for (const k of keys) if (!(SEAT_OBJECTS.has(k) ? same(x[k], y[k], 3) : Object.is(x[k], y[k]))) return false;
  return true;
});
/** What a seat shows of its person (name, photo, tick, ring colour) in one value: the seat is drawn again when it changes. */
export const seatFace = (userId: string | null): string => {
  if (!userId) return '';
  const u = userById(userId);
  return [u.name, u.avatar, u.verified, u.gender, u.showGender].join('|');
};

/** Big gifts get a stronger (still short) bump. */
const BIG_PK_GIFT = 1_000;
/** The side padding of the dark capsule a framed face's name sits in (Seat). */
const CAPSULE_PAD = 3;
/**
 * PK points under a seat (lib/pk pkPillBox): a pill of one fixed width for the seat, with the score always in its short
 * form (61.9k, 1.25m; fewer decimals where the seat is narrow), the gift icon where there is room for it. However big
 * the score gets the pill keeps its size and the seats stay where they are. The number is one fixed, readable size
 * (lib/pk PK_TEXT) on every phone: not grown by the phone's text size, never shrunk to fit (Android shrank it to a few
 * px on some phones: Güncelleme 7, madde 13). When the value grows, the pill bumps once and a small "+N" rises and
 * fades (≈0.5 s, native driver only). Several gifts in a row just restart it, so a burst stays cheap.
 */
/** `cilve`: the same pill for Cilveli Mod, in its pink with a heart. */
export function PkPoints({ value, still, width = 64, cilve }: { value: number; still?: boolean; width?: number; cilve?: boolean }) {
  const [shown, setShown] = useState(value);
  const [delta, setDelta] = useState<{ n: number; key: number } | null>(null);
  const [v] = useState(() => new Animated.Value(1));
  const box = pkPillBox(width);
  if (value !== shown) {
    // Derived transition: remember the increase for the "+N" bubble.
    setShown(value);
    setDelta(value > shown ? { n: value - shown, key: (delta?.key ?? 0) + 1 } : null);
  }
  const big = (delta?.n ?? 0) >= BIG_PK_GIFT;
  useEffect(() => {
    if (!delta || still) return;
    v.setValue(0);
    Animated.timing(v, { toValue: 1, duration: big ? 750 : 500, useNativeDriver: true }).start();
  }, [delta, still, big, v]);
  return (
    <View style={styles.pkWrap}>
      <Animated.View
        style={[
          styles.pkPill,
          { width: box.width, height: box.height, paddingHorizontal: box.pad },
          big && styles.pkPillBig,
          cilve && styles.cilvePill,
          { transform: [{ scale: v.interpolate({ inputRange: [0, 0.3, 1], outputRange: [1, big ? 1.25 : 1.12, 1] }) }] },
        ]}
      >
        {box.icon && <Icon3D name={cilve ? 'heart' : 'gift'} size={box.size} />}
        {/* The short form already fits the pill at this size: one line, never shrunk, not scaled by the phone's text
            size; its line as tall as the pill's inside, so nothing pushes it smaller. */}
        <RollingNumber value={value} duration={500} format={(n) => pkPointsText(n, box.chars)} numberOfLines={1} maxFontSizeMultiplier={1} style={[styles.pkText, cilve && styles.cilveText, { fontSize: box.size, lineHeight: box.height - 2 }]} />
      </Animated.View>
      {delta && !still && (
        <Animated.Text
          key={delta.key}
          pointerEvents="none"
          style={[styles.pkDelta, big && { color: colors.gold, fontSize: 14 }, { opacity: v.interpolate({ inputRange: [0, 0.15, 0.8, 1], outputRange: [0, 1, 1, 0] }), transform: [{ translateY: v.interpolate({ inputRange: [0, 1], outputRange: [0, -18] }) }] }]}
        >
          +{compact(delta.n)}
        </Animated.Text>
      )}
    </View>
  );
}

/**
 * `pre`: pictures that flash by before `emoji` settles (the die tumbling, Taş Kağıt Makas shuffling its hands). `badge`:
 * a short result under the picture (the dice's number, the hand's name), shown `badgeAt` ms in. `ms`: how long it all
 * stays. `loop`: a Sahne one repeats meanwhile (a duet waiting for its answer). `art`: a Hareketli item's picture (lib/animations), drawn instead of `emoji` (then its name).
 */
export type SeatReactionData = { emoji: string; key: number; art?: Asset; pre?: string[]; badge?: string; badgeAt?: number; ms?: number; loop?: boolean };
/** The emoji playing over the mics now, by user id; a new `key` restarts the animation. */
export type SeatReactions = Cell<Record<string, SeatReactionData>>;
/** One person's emoji, drawn alone as it comes and goes (not their whole mic). */
export function SeatReactionOf({ reactions, userId, ...at }: { reactions: SeatReactions; userId: string; size: number; room?: number; still?: boolean }) {
  const r = useCell(
    reactions,
    useCallback((all: Record<string, SeatReactionData>) => all[userId], [userId]),
  );
  return r ? <SeatReaction key={r.key} emoji={r.emoji} art={r.art} pre={r.pre} badge={r.badge} badgeAt={r.badgeAt} ms={r.ms} loop={r.loop} {...at} /> : null;
}
/** The pop-in and three beats of a seat reaction; anything longer is held on the avatar before it fades. */
const BEAT_MS = 2600;
/** How long a seat reaction stays: the beats plus two seconds held on the avatar (the owner asked for 2 s more). */
export const REACTION_MS = BEAT_MS + 2000;
/** A Hamle with a result (lib/room-moves) stays long enough to be read. */
export const RESULT_MS = 6400;
const SHUFFLE_STEP_MS = 170;

/**
 * An emoji over a seated person's avatar (seat reaction): it pops in, beats a few times, then fades. A sticker or a
 * Hareketli picture covers the photo and stays on it; an animated sticker (the Emoji tab) plays over and over instead
 * of beating; a Sahne one plays once. Sahne and Penguen are the largest. A plain emoji is smaller and rises as it goes.
 */
export function SeatReaction({ emoji, art, size, still, pre, badge, badgeAt = 0, ms = REACTION_MS, loop, room }: { emoji: string; size: number; still?: boolean; room?: number } & Pick<SeatReactionData, 'art' | 'pre' | 'badge' | 'badgeAt' | 'ms' | 'loop'>) {
  // The shuffle before the result: one picture after another, then `emoji` (reduced motion shows the result at once).
  const shuffle = still ? 0 : (pre?.length ?? 0);
  const [step, setStep] = useState(0);
  useEffect(() => {
    if (step >= shuffle) return;
    const t = setTimeout(() => setStep((n) => n + 1), SHUFFLE_STEP_MS);
    return () => clearTimeout(t);
  }, [step, shuffle]);
  const shown = step < shuffle ? pre![step] : emoji;
  const [badgeOn, setBadgeOn] = useState(false);
  useEffect(() => {
    if (!badge) return;
    const t = setTimeout(() => setBadgeOn(true), still ? 0 : Math.max(badgeAt, shuffle * SHUFFLE_STEP_MS));
    return () => clearTimeout(t);
  }, [badge, badgeAt, shuffle, still]);
  // The result decides how it moves (a shuffle's pictures only flash by).
  const id = art ? null : stickerIdOf(emoji);
  const cover = !!art || !!id;
  const moving = !!id && isAnimatedSticker(id);
  // Sahne and Penguen stand on the mic, larger than the photo, but inside its own slot: two neighbours never overlap (owners, 2 Dec 2026).
  const stage = isBigArt(id);
  const stageSize = Math.round(Math.min(size * 1.4, room ?? size * 1.3));
  const [v] = useState(() => new Animated.Value(still ? 1 : 0));
  useEffect(() => {
    if (still) {
      Animated.sequence([Animated.delay(ms - 400), Animated.timing(v, { toValue: 2, duration: 300, useNativeDriver: true })]).start();
      return;
    }
    Animated.sequence([
      Animated.spring(v, { toValue: 1, friction: 4, tension: 120, useNativeDriver: true }),
      // An animation moves by itself: it just stays; a picture or a plain emoji beats three times.
      moving
        ? Animated.delay(ms - 900)
        : Animated.sequence([
            Animated.loop(
              Animated.sequence([
                Animated.timing(v, { toValue: 1.15, duration: 220, useNativeDriver: true }),
                Animated.timing(v, { toValue: 1, duration: 220, useNativeDriver: true }),
              ]),
              { iterations: 3 },
            ),
            Animated.delay(Math.max(0, ms - BEAT_MS)),
          ]),
      Animated.delay(250),
      Animated.timing(v, { toValue: 2, duration: 320, useNativeDriver: true }),
    ]).start();
  }, [v, still, moving, ms]);
  return (
    <Animated.View
      pointerEvents="none"
      accessibilityLabel={`Emoji: ${emoji}`}
      style={{
        position: 'absolute',
        width: stage ? stageSize : size * 1.2,
        height: stage ? stageSize : size * 1.2,
        ...(stage ? { bottom: -2 } : null),
        alignItems: 'center',
        justifyContent: 'center',
        opacity: v.interpolate({ inputRange: [0, 0.2, 1, 1.15, 1.7, 2], outputRange: [0, 1, 1, 1, 1, 0] }),
        transform: [
          { scale: v.interpolate({ inputRange: [0, 1, 1.15, 2], outputRange: [0.2, 1, 1.12, cover ? 1.06 : 1.3] }) },
          { rotate: v.interpolate({ inputRange: [0, 1, 1.15, 2], outputRange: [stage ? '0deg' : '-20deg', '0deg', '8deg', '0deg'] }) },
          { translateY: v.interpolate({ inputRange: [0, 1, 1.15, 2], outputRange: [size * 0.3, 0, -2, cover ? 0 : -size * 0.35] }) },
        ],
      }}
    >
      {art ? (
        <AssetView asset={art} size={size * 1.12} />
      ) : (
        // A new picture is a new player (each step of a shuffle, then the result), so the result always draws and plays.
        <ReactionArt key={shown} emoji={shown} size={stage ? stageSize : size * (cover ? 1.12 : 0.95)} play={still ? 'still' : loop ? 'loop' : isStageSticker(id) ? 'once' : 'loop'} />
      )}
      {badge && badgeOn && (
        <View style={[styles.resultBadge, { bottom: -size * 0.06 }]} accessibilityLabel={`Sonuç: ${badge}`}>
          <Text style={[styles.resultText, { fontSize: Math.round(Math.max(11, Math.min(18, size * 0.26))) }]} numberOfLines={1}>
            {badge}
          </Text>
        </View>
      )}
    </Animated.View>
  );
}

/**
 * Who a chat line shows, as this phone knows them now. They go to ChatLine as its own values, so a line is drawn again
 * when a name or photo changes, and only then.
 */
type LinePeople = { name?: string; photo?: string; vip?: boolean; to?: string };
export function linePeople(msg: ChatMsg): LinePeople {
  const g = msg.gift;
  if (g) {
    const from = userById(g.fromId);
    return { name: from.name, photo: from.avatar, to: g.toIds.length > 1 ? `${g.toIds.length} kişiye` : userById(g.toIds[0]).name };
  }
  if (msg.bot || msg.system || msg.kind === 'gift') return {};
  const u = userById(msg.userId!);
  return { name: u.name, photo: u.avatar, vip: u.vip };
}

/**
 * A chat line while typing in the room (components/room/chat-feed): the writer and the text on one short line, so a
 * few of the last ones fit between the Balkon bar and the field over the keyboard. A tap on someone's line closes the
 * keyboard and opens their person card (owners, 11 Dec 2026: while answering, no one could reach the writer's profile).
 */
function CompactLine({ msg, name, to, onPerson }: { msg: ChatMsg; onPerson?: (uid: string) => void } & LinePeople) {
  const g = msg.gift;
  const [who, text, tone] = msg.bot
    ? ['BOT', msg.text, colors.textDim]
    : g
      ? [name, `→ ${to} ${g.name}${g.count > 1 ? ` ×${g.count}` : ''}`, colors.gold]
      : msg.system
        ? [msg.notice ? 'SimilarClub' : null, msg.text, colors.gold]
        : [name, messagePreview(msg.text), msg.userId === 'me' ? colors.gold : inMyTone('#FFC2DC')];
  const line = (
    <Text style={[styles.compactLine, msg.system && !msg.notice && { color: '#B9C7DE' }]} numberOfLines={1}>
      {who ? <Text style={[styles.compactWho, { color: tone }]}>{who}: </Text> : null}
      {text}
    </Text>
  );
  const uid = msg.system ? msg.about : msg.userId;
  if (!onPerson || !uid || uid === 'me' || msg.bot || (msg.system && msg.notice)) return line;
  return (
    <Pressable
      onPress={() => {
        Keyboard.dismiss();
        onPerson(uid);
      }}
      hitSlop={{ top: 4, bottom: 4 }}
      accessibilityRole="button"
      accessibilityLabel={msg.system ? `${msg.text}. Kişi kartını aç` : `${name} kişi kartını aç`}
    >
      {line}
    </Pressable>
  );
}

/** One line of the chat. A new line shifts the others in the list: each is drawn again only when its own values change. */
export const ChatLine = memo(function ChatLine({
  msg,
  name = '',
  photo,
  vip,
  to,
  bubbleId,
  bond,
  onRetry,
  mentionsMe,
  mentionNames,
  myName,
  onPerson,
  compact,
  rank,
  translation,
  onTranslate,
  onLine,
}: {
  msg: ChatMsg;
  /**
   * The writer's bubble: mine as I wear it, someone else's as their shop look has it (a server room). A value, not a
   * lookup: a look that arrives draws only that writer's lines again.
   */
  bubbleId?: string;
  /** Lv10 bond: the special bubble (a bubble I equipped wins). */
  bond?: RoomBond | null;
  onRetry?: (msg: ChatMsg) => void;
  /** The line names me (@bahset): its bubble gets a gold ring and the line a "senden bahsetti" tag. */
  mentionsMe?: boolean;
  /** The room's names: each "@Name" of one of them is drawn in color, mine (`myName`) in gold. */
  mentionNames?: readonly string[];
  myName?: string;
  /** A tap on the writer's photo or name (their person card). */
  onPerson?: (uid: string) => void;
  /** While typing: one short line (CompactLine). */
  compact?: boolean;
  /** The writer's Rütbe (badge, name style) as the server says others see it; mine too. The same object while unchanged. */
  rank?: RankLook | null;
  /** Oda mesaj çevirisi: this line's translation (null text while it comes) and whether the original shows instead. */
  translation?: { text: string | null; original: boolean };
  /** "Çevir" under someone else's line (my Rütbe gives the right); a second tap switches original / translation. */
  onTranslate?: (msg: ChatMsg) => void;
  /**
   * A tap on someone else's words (owners, 16 Dec 2026: anyone can report a line that advertises another app): the
   * room's options for that line. Only their own chat lines (lib/line-report reportableLine). A stable callback, so
   * the memo holds.
   */
  onLine?: (msg: ChatMsg) => void;
} & LinePeople) {
  // Bubbles, stickers and gift pictures come from the live catalog.
  useLiveCatalog();
  if (compact) return <CompactLine msg={msg} name={name} to={to} onPerson={onPerson} />;
  if (msg.bot) {
    return (
      <View style={styles.botMsg}>
        <Art name="oda-oda-botu" size={18} />
        <Text style={styles.botTag}>BOT</Text>
        <Text style={styles.botText}>{msg.text}</Text>
      </View>
    );
  }
  if (msg.kind === 'gift' || msg.gift) {
    const g = msg.gift;
    return (
      <View style={styles.giftMsg} accessibilityLabel={g ? `Hediye: ${name}, ${to} ${g.name} ${g.count} adet` : msg.text}>
        {g ? (
          <>
            <Avatar uri={photo} size={22} />
            <Text style={styles.giftText}>
              <Text style={styles.giftName}>{name}</Text>
              <Text style={{ color: colors.textDim }}> → </Text>
              <Text style={styles.giftName}>{to}</Text>
              {giftArtOf(g.giftId) ? `  ${g.name}` : `  ${g.emoji} ${g.name}`}
              {`${g.count > 1 ? ` ×${g.count}` : ''}`}
            </Text>
            {giftArtOf(g.giftId) && <GiftArt giftId={g.giftId} emoji={g.emoji} size={24} />}
          </>
        ) : (
          <Text style={styles.giftText}>{msg.text}</Text>
        )}
      </View>
    );
  }
  if (msg.system && msg.notice) {
    return (
      <View style={styles.noticeMsg} accessibilityRole="text" accessibilityLabel={`Sistem bildirimi: ${msg.text}`}>
        <View style={styles.noticeHead}>
          <Ionicons name="shield-checkmark" size={14} color={colors.gold} />
          <Text style={styles.noticeTag}>SimilarClub</Text>
        </View>
        <Text style={styles.noticeText}>{msg.text}</Text>
      </View>
    );
  }
  // A line about someone ("X odaya girdi"): a tap opens their person card (owners, 11 Dec 2026).
  const about = msg.system && msg.about && msg.about !== 'me' && onPerson ? msg.about : null;
  const tapAbout = (node: ReactElement) =>
    about ? (
      <Pressable onPress={() => onPerson!(about)} accessibilityRole="button" accessibilityLabel={`${msg.text}. Kişi kartını aç`}>
        {node}
      </Pressable>
    ) : (
      node
    );
  if (msg.system && msg.tone === 'birthday') {
    // Doğum günü: someone came in on their birthday; pink to gold, so the room notices and celebrates.
    return tapAbout(
      <LinearGradient colors={['#E2458F', '#B04BD6', '#E0A43A']} start={{ x: 0, y: 0 }} end={{ x: 1, y: 0 }} style={styles.birthdayMsg}>
        <Text style={styles.birthdayText}>{msg.text}</Text>
      </LinearGradient>,
    );
  }
  if (msg.system && msg.tone === 'pk') {
    const [head, ...rest] = msg.text.split('\n');
    return (
      <View style={styles.pkChat}>
        <Text style={styles.pkChatHead}>{head}</Text>
        {rest.length > 0 && <Text style={styles.pkChatText}>{rest.join('\n')}</Text>}
      </View>
    );
  }
  if (msg.system) {
    // A line about a gift (Profil izleri) leads with the gift's picture as it is now, never an emoji it once had.
    return tapAbout(
      <View style={[styles.systemMsg, msg.icon && styles.systemRow]}>
        {msg.icon && <GiftArt giftId={msg.icon.giftId} emoji={msg.icon.emoji} size={18} />}
        <Text style={[styles.systemText, msg.icon && { flexShrink: 1 }]}>{msg.text}</Text>
      </View>,
    );
  }
  const bubble = msg.userId ? cosmeticById(bubbleId) : undefined;
  // One the team added (Yönetim › Mağaza): its colours or picture, and its text colour.
  // While the room's event runs: its theme's bubble (data/event-dress).
  const shopLook = eventBubbleOf(bubbleId) ?? bubble?.remote?.bubble;
  const dress = shopDressOf(bubble?.id);
  const nameColor = msg.userId === 'me' ? colors.gold : inMyTone('#FFC2DC');
  const stickers = stickersOf(msg.text);
  // Avatar, name above, text in its own bubble: who said what reads at a glance, like a group chat.
  const body = stickers ? (
    <View style={{ flexDirection: 'row', alignItems: 'center', gap: 2 }}>
      {stickers.map((id, i) => (
        <StickerArt key={i} id={id} size={34} play="once" at={msg.at} />
      ))}
    </View>
  ) : (
    <EmojiText
      text={translation?.text && !translation.original ? translation.text : messagePreview(msg.text)}
      style={shopLook ? [styles.chatText, { color: shopLook.text }] : styles.chatText}
      mentions={mentionNames}
      me={myName}
    />
  );
  // Translate: under someone else's words (not stickers), "Çevir", then "Orijinali göster" / "Çeviriyi göster".
  const canTranslate = !!onTranslate && msg.userId !== 'me' && !stickers && !!msg.text.trim();
  const translateLabel = !translation ? 'Çevir' : translation.text === null ? 'Çevriliyor…' : translation.original ? 'Çeviriyi göster' : 'Orijinali göster';
  const bubbleView = stickers ? (
    body
  ) : shopLook ? (
    <ShopBubble look={shopLook} style={styles.chatBubble}>
      {body}
    </ShopBubble>
  ) : dress ? (
    <DressedBubble dress={dress} style={styles.chatBubble}>
      {body}
    </DressedBubble>
  ) : bubble?.color ? (
    <LinearGradient colors={bubble.color} start={{ x: 0, y: 0 }} end={{ x: 1, y: 0 }} style={styles.chatBubble}>
      {body}
    </LinearGradient>
  ) : bond ? (
    <BondBubble bond={bond}>{body}</BondBubble>
  ) : (
    <View style={[styles.chatBubble, styles.chatGlass]}>{body}</View>
  );
  const who = msg.userId !== 'me' && onPerson ? () => onPerson(msg.userId!) : undefined;
  const lineTap = onLine && reportableLine(msg) ? () => onLine(msg) : undefined;
  const shownBubble = mentionsMe ? <View style={styles.chatMention}>{bubbleView}</View> : bubbleView;
  const line = (
    <View style={styles.chatLine} accessibilityLabel={`${name}${mentionsMe ? ', senden bahsetti' : ''}: ${messagePreview(msg.text)}`}>
      <Pressable onPress={who} disabled={!who} hitSlop={4} accessibilityRole={who ? 'button' : undefined} accessibilityLabel={who ? `${name} kişi kartı` : undefined}>
        <Avatar uri={photo} size={28} />
      </Pressable>
      <View style={{ flexShrink: 1, gap: 2 }}>
        <Pressable style={{ flexDirection: 'row', alignItems: 'center', gap: 4 }} onPress={who} disabled={!who}>
          {rank?.style ? (
            <RankName style={[styles.chatName, { color: nameColor }]} styleKey={rank.style} tier={rank.tier}>
              {name}
            </RankName>
          ) : (
            <Text style={[styles.chatName, { color: nameColor }]} numberOfLines={1}>
              {name}
            </Text>
          )}
          {vip && <Text style={styles.chatVip}>VIP</Text>}
          {rank?.badge && <RankBadge tier={rank.tier} size={14} />}
          {bond && <BondChip bond={bond} />}
          {mentionsMe && <Text style={styles.chatMentionTag}>senden bahsetti</Text>}
        </Pressable>
        {lineTap ? (
          <Pressable
            onPress={lineTap}
            style={({ pressed }) => [{ alignSelf: 'flex-start' }, pressed && { opacity: 0.7 }]}
            accessibilityRole="button"
            accessibilityLabel={`${name} mesajı: ${messagePreview(msg.text)}`}
            accessibilityHint="Mesaj seçeneklerini açar, şikâyet edebilirsin"
          >
            {shownBubble}
          </Pressable>
        ) : (
          shownBubble
        )}
        {canTranslate && (
          <Pressable onPress={() => onTranslate!(msg)} disabled={translation?.text === null} hitSlop={6} accessibilityRole="button" accessibilityLabel={translateLabel}>
            <Text style={styles.translate}>
              {translation?.text && !translation.original ? '🌐 Çevrildi · ' : ''}
              {translateLabel}
            </Text>
          </Pressable>
        )}
      </View>
    </View>
  );
  if (msg.status !== 'failed') return line;
  return (
    <View style={{ alignSelf: 'flex-start', gap: 3, maxWidth: '85%' }}>
      <View style={{ opacity: 0.6 }}>{line}</View>
      <Pressable onPress={() => onRetry?.(msg)} accessibilityRole="button" accessibilityLabel="Mesaj gönderilemedi, tekrar dene" hitSlop={6} style={{ flexDirection: 'row', alignItems: 'center', gap: 4, marginLeft: 36 }}>
        <Ionicons name="alert-circle" size={13} color="#FF9AA1" />
        <Text style={styles.failed}>Gönderilemedi · tekrar dene</Text>
      </Pressable>
    </View>
  );
});

/**
 * Every round button in the room's bottom bar (menu, messages, mic, room sound, gift) is this big; a little smaller on
 * the narrowest phones. Owners, 12 Dec 2026: a size smaller (was 44 / 40); BAR_SLOP keeps the touch area at 44.
 */
export const BAR_BTN = Dimensions.get('window').width < 360 ? 34 : 38;
const BAR_SLOP = Math.ceil((44 - BAR_BTN) / 2);
/** The glyph inside a bar button, in step with its size. */
const BAR_GLYPH = BAR_BTN < 38 ? 17 : 19;
/** The neon mic picture's size: its ring as wide as the bar's buttons (UiIcon MIC_RING), its glow past them. */
const NEON_MIC = Math.round(BAR_BTN / MIC_RING);

export function RoundBtn({
  icon,
  onPress,
  gift,
  label,
  badge,
}: {
  icon: keyof typeof Ionicons.glyphMap;
  onPress: () => void;
  /** Gold "money" button: gold is reserved for spending coins. */
  gift?: boolean;
  label: string;
  badge?: number;
}) {
  const press = useSpringPress(0.88);
  return (
    <Pressable
      onPress={() => {
        if (gift) pressHaptic();
        else tapHaptic();
        onPress();
      }}
      onPressIn={press.onPressIn}
      onPressOut={press.onPressOut}
      hitSlop={BAR_SLOP}
      accessibilityLabel={label}
      accessibilityRole="button"
    >
      <Animated.View style={{ transform: [{ scale: press.scale }] }}>
        {gift ? (
          <View style={[styles.round, styles.giftRound]}>
            <Icon3D name="gift" size={BAR_BTN - 12} />
            <Shine radius={BAR_BTN / 2} every={3600} />
          </View>
        ) : (
          <View style={[styles.round, styles.glassRound]}>
            <GlyphIcon name={icon} size={BAR_GLYPH} color="#fff" scale={1.2} />
          </View>
        )}
      </Animated.View>
      <BounceBadge count={badge ?? 0} style={styles.badge} textStyle={styles.badgeText} />
    </Pressable>
  );
}

/** `held`: the user turned the mic on but no audio goes out right now (permission, call, connection…). */
export type MicState = 'on' | 'off' | 'hand' | 'queued' | 'held';
const MIC_LOOK: Record<MicState, { icon: keyof typeof Ionicons.glyphMap; caption: string; bg: string; edge: string; fg: string; a11y: string }> = {
  on: { icon: 'mic', caption: 'AÇIK', bg: semantic.live, edge: semantic.liveEdge, fg: semantic.liveInk, a11y: 'Mikrofon açık, kapatmak için dokun' },
  off: { icon: 'mic-off', caption: 'KAPALI', bg: colors.cardAlt, edge: '#18112E', fg: '#FCA5A5', a11y: 'Mikrofon kapalı, açmak için dokun' },
  hand: { icon: 'hand-left', caption: 'EL KALDIR', bg: colors.primary, edge: semantic.actionEdge, fg: '#fff', a11y: 'El kaldır, konuşmak iste' },
  queued: { icon: 'hourglass', caption: 'SIRADA', bg: semantic.tonal, edge: 'transparent', fg: semantic.tonalText, a11y: 'Konuşmacı sırasındasın' },
  held: { icon: 'mic-outline', caption: 'DURAKLADI', bg: 'rgba(246,189,96,0.2)', edge: semantic.moneyEdge, fg: colors.gold, a11y: 'Mikrofonun açık ama şu an ses gitmiyor; kapatmak için dokun' },
};

/**
 * The mic, as big as the bar's other buttons. Its state shows by color and icon; the states that need words (the
 * queue, a held mic and why) also carry a short tag on the circle's lower edge, so the bar keeps one height.
 */
export function MicBtn({ state, queuePos, caption: captionOverride, hint, onPress }: { state: MicState; queuePos?: number; caption?: string; hint?: string; onPress: () => void }) {
  const look = inMyTone(MIC_LOOK[state]);
  const neon = state === 'on' || state === 'off' || state === 'held';
  const press = useSpringPress(0.88);
  const caption = captionOverride ?? (state === 'queued' && queuePos !== undefined ? `SIRA ${queuePos + 1}` : state === 'queued' || state === 'held' ? look.caption : null);
  return (
    <Pressable
      onPress={() => {
        micHaptic();
        onPress();
      }}
      onPressIn={press.onPressIn}
      onPressOut={press.onPressOut}
      hitSlop={BAR_SLOP}
      accessibilityRole="button"
      accessibilityLabel={hint ?? look.a11y}
      accessibilityState={{ checked: state === 'on' || state === 'held' }}
      aria-checked={state === 'on' || state === 'held'}
    >
      <Animated.View style={{ transform: [{ scale: press.scale }] }}>
        {neon ? (
          // The owners' neon mic (24 Nov 2026): the picture is the whole button, its ring as wide as the bar's buttons
          // and its glow around it. A held mic (on, but no sound going out) is the lit one, dimmed, with its tag.
          <View style={styles.neonBox}>
            <UiIcon name={state === 'off' ? 'micOff' : 'micOn'} size={NEON_MIC} style={[styles.neonArt, state === 'held' && { opacity: 0.55 }]} />
          </View>
        ) : (
          <View style={[styles.round, { backgroundColor: look.bg, borderWidth: 1, borderColor: look.edge === 'transparent' ? 'rgba(255,255,255,0.12)' : look.edge }, state === 'hand' && styles.micGlowHand]}>
            <Gloss strength={0.32} />
            <GlyphIcon name={look.icon} size={BAR_GLYPH} color={look.fg} scale={1.2} />
          </View>
        )}
        {caption && (
          <View style={styles.tagWrap} pointerEvents="none">
            <Text style={[styles.tag, state === 'on' && { color: semantic.live }, state === 'held' && { color: colors.gold }]} numberOfLines={1}>
              {caption}
            </Text>
          </View>
        )}
      </Animated.View>
    </Pressable>
  );
}

/** The muted speaker's glyph in a man's own app: the logo's blue, as light as the soft red it replaces. */
const SOUND_OFF_BLUE = '#8BE9EC';

/** "Oda sesi", next to the mic: the room goes quiet on this phone only; my own mic keeps going out. */
export function RoomSoundBtn({ muted, onPress }: { muted: boolean; onPress: () => void }) {
  // A man's own app (lib/tone): the quiet room in the logo's blue, not the soft red.
  const blue = useTheme().tone === 'blue';
  return (
    <Pressable
      onPress={() => {
        tapHaptic();
        onPress();
      }}
      accessibilityRole="switch"
      accessibilityLabel={muted ? 'Oda sesi kapalı, açmak için dokun' : 'Oda sesi açık, kapatmak için dokun'}
      accessibilityState={{ checked: !muted }}
      aria-checked={!muted}
      hitSlop={BAR_SLOP}
      style={({ pressed }) => ({ transform: [{ scale: pressed ? 0.9 : 1 }] })}
    >
      <View style={[styles.round, styles.glassRound, muted && (blue ? styles.soundRoundOffBlue : styles.soundRoundOff)]}>
        <Ionicons name={muted ? 'volume-mute' : 'volume-high'} size={BAR_GLYPH} color={muted ? (blue ? SOUND_OFF_BLUE : '#FCA5A5') : '#fff'} />
      </View>
    </Pressable>
  );
}

export function GiftAnimation({ gift, onDone }: { gift: Gift; onDone: () => void }) {
  const [v] = useState(() => new Animated.Value(0));
  const done = useRef(onDone);
  useEffect(() => {
    done.current = onDone;
  });
  useEffect(() => {
    Animated.sequence([
      Animated.spring(v, { toValue: 1, useNativeDriver: true, friction: 4 }),
      Animated.delay(900),
      Animated.timing(v, { toValue: 2, duration: 400, useNativeDriver: true }),
    ]).start(() => done.current());
  }, [v]);

  const motion = {
    opacity: v.interpolate({ inputRange: [0, 1, 2], outputRange: [0, 1, 0] }),
    transform: [
      { scale: v.interpolate({ inputRange: [0, 1, 2], outputRange: [0.2, 1, 1.6] }) },
      { translateY: v.interpolate({ inputRange: [0, 1, 2], outputRange: [120, 0, -80] }) },
    ],
  };
  const art = giftArtOf(gift.id);
  return (
    <View pointerEvents="none" style={[StyleSheet.absoluteFill, { alignItems: 'center', justifyContent: 'center' }]}>
      {art ? (
        <Animated.Image source={giftSource(art, 200)} style={[{ width: 200, height: 200 }, motion]} resizeMode="contain" />
      ) : (
        <Animated.Text style={[{ fontSize: 140 }, motion]}>{gift.emoji}</Animated.Text>
      )}
    </View>
  );
}

/** Bottom padding for a bottom sheet in a Modal. Android modals draw edge to edge, so a fixed padding leaves the
 *  last button under the navigation bar; this keeps it above the bar and never below `min`. */
export function useSheetBottom(min = 34) {
  const { bottom } = useSafeAreaInsets();
  return Math.max(min, bottom + 8);
}

/** A room sheet over the stage: `scrim` is the clear tap-outside-to-close area above it (no grey veil: SCRIM), the
 *  sheet itself stands out by its lit top edge and shadow (edge.sheet). */
export const roomStyles = tonedSheet({
  scrim: { flex: 1, backgroundColor: SCRIM },
  sheet: { backgroundColor: colors.card, borderTopLeftRadius: 24, borderTopRightRadius: 24, padding: 16, paddingBottom: 34, ...edge.sheet },
  sheetTitle: { color: '#fff', fontWeight: '700', fontSize: 15, marginBottom: 10 },
});

const styles = tonedSheet({
  seat: { alignItems: 'center', gap: 4 },
  seatBody: { alignSelf: 'stretch', alignItems: 'center', gap: 4 },
  hostSeat: { width: '100%' },
  emptySeat: {
    borderWidth: 1,
    borderColor: 'rgba(255,255,255,0.08)',
    borderTopColor: 'rgba(255,255,255,0.2)',
    alignItems: 'center',
    justifyContent: 'center',
    boxShadow: 'inset 0 -6px 12px rgba(0,0,0,0.25), 0 4px 10px rgba(0,0,0,0.25)',
  },
  teamRing: { position: 'absolute', borderWidth: 3 },
  camBadge: { position: 'absolute', left: -2, bottom: -2, backgroundColor: semantic.live, borderRadius: 8, paddingHorizontal: 4, paddingVertical: 2, borderWidth: 1.5, borderColor: colors.bg },
  // A Hamle's result under its picture: the dice's number, the hand's name.
  resultBadge: { position: 'absolute', alignSelf: 'center', minWidth: 26, paddingHorizontal: 8, paddingVertical: 2, borderRadius: 999, backgroundColor: colors.gold, borderWidth: 2, borderColor: '#1B1405', alignItems: 'center' },
  resultText: { color: '#1B1405', fontFamily: fonts.displayBold },
  mutedBadge: { position: 'absolute', right: 0, bottom: 0, backgroundColor: colors.red, borderRadius: 10, padding: 3 },
  selfMutedBadge: { backgroundColor: '#475569' },
  invitedSeat: { borderColor: colors.gold, backgroundColor: 'rgba(246,189,96,0.12)' },
  seatPlus: { textShadowColor: 'rgba(0,0,0,0.45)', textShadowOffset: { width: 0, height: 1 }, textShadowRadius: 3 },
  // The line under the name the PK pill goes on: the same height in every room, PK or not (lib/seat-fit PK_LINE).
  pkLine: { height: PK_LINE, marginTop: -4, alignSelf: 'stretch', alignItems: 'center', justifyContent: 'flex-start' },
  pkWrap: { alignItems: 'center' },
  // Opaque (lib/pk pkPillFill: the gold tint over a dark base, as one solid colour): a lower row's crown tip that rises
  // under the pill (lib/seat-cell SEAT_TOP) is really covered and the score reads.
  pkPill: { flexDirection: 'row', alignItems: 'center', justifyContent: 'center', gap: PILL_GAP, backgroundColor: pkPillFill(), borderColor: 'rgba(246,189,96,0.55)', borderWidth: 1, borderRadius: 999 },
  pkPillBig: { backgroundColor: pkPillFill(true) },
  // Cilveli Mod's pill: opaque too (a crown tip under it stays covered), pink instead of gold.
  cilvePill: { backgroundColor: '#3A1733', borderColor: 'rgba(255,106,170,0.6)' },
  cilveText: { color: '#FF9CCB' },
  pkText: { color: colors.gold, fontSize: 12, fontWeight: '800', fontVariant: ['tabular-nums'] },
  pkDelta: { position: 'absolute', top: -14, color: '#FDE7C2', fontWeight: '900', fontSize: 12 },
  giftMsg: { alignSelf: 'flex-start', flexDirection: 'row', alignItems: 'center', gap: 6, backgroundColor: 'rgba(246,189,96,0.16)', borderColor: 'rgba(246,189,96,0.35)', borderWidth: 1, borderRadius: 12, paddingHorizontal: 8, paddingVertical: 5, maxWidth: '90%' },
  giftText: { color: '#FDE7C2', fontSize: 13, flexShrink: 1 },
  giftName: { color: '#fff', fontWeight: '800' },
  failed: { color: '#FF9AA1', fontSize: 12, fontWeight: '700' },
  translate: { color: 'rgba(255,255,255,0.6)', fontSize: 11, fontWeight: '700', marginLeft: 4 },
  // A soft dark shadow, so the name reads over a frame's hanging gems drawn behind it.
  seatName: { color: '#fff', fontSize: 12, fontWeight: '600', maxWidth: 64, textShadowColor: 'rgba(0,0,0,0.75)', textShadowRadius: 3 },
  // The name line of a face in a shop frame's picture: a label the hanging gems go behind (no vertical padding: the
  // line keeps its height).
  nameCapsule: { backgroundColor: 'rgba(10,6,20,0.55)', borderRadius: 8, paddingHorizontal: CAPSULE_PAD },
  miniLabel: { height: 14, alignItems: 'center', justifyContent: 'center' },
  miniNum: { color: 'rgba(255,255,255,0.72)', fontSize: 11, fontWeight: '700' },
  // Room events stay in the background of the conversation: no box shouting over people's messages.
  systemMsg: { alignSelf: 'flex-start', backgroundColor: 'rgba(255,255,255,0.06)', borderRadius: 999, paddingHorizontal: 10, paddingVertical: 4, maxWidth: '92%' },
  systemText: { color: '#B9C7DE', fontSize: 12 },
  systemRow: { flexDirection: 'row', alignItems: 'center', gap: 6 },
  birthdayMsg: { alignSelf: 'flex-start', borderRadius: 999, paddingHorizontal: 12, paddingVertical: 5, maxWidth: '92%', borderWidth: 1, borderColor: 'rgba(255,236,170,0.75)' },
  pkChat: { alignSelf: 'flex-start', backgroundColor: 'rgba(36,16,58,0.82)', borderRadius: 12, paddingHorizontal: 10, paddingVertical: 6, maxWidth: '92%', borderWidth: 1, borderColor: 'rgba(246,189,96,0.55)', gap: 2 },
  pkChatHead: { color: colors.gold, fontSize: 12.5, fontWeight: '800' },
  pkChatText: { color: '#E9DDF5', fontSize: 12, lineHeight: 17 },
  birthdayText: { color: '#FFFFFF', fontSize: 12.5, fontWeight: '800', textShadowColor: 'rgba(0,0,0,0.35)', textShadowRadius: 3, textShadowOffset: { width: 0, height: 1 } },
  // The community rules on entering a room: SimilarClub's own notice, set apart from people's lines and room notes.
  noticeMsg: { alignSelf: 'stretch', gap: 4, paddingHorizontal: 12, paddingVertical: 9, borderRadius: 14, backgroundColor: 'rgba(246,189,96,0.08)', borderWidth: 1, borderColor: 'rgba(246,189,96,0.35)' },
  noticeHead: { flexDirection: 'row', alignItems: 'center', gap: 5 },
  noticeTag: { color: colors.gold, fontSize: 11, fontWeight: '800', letterSpacing: 0.4 },
  noticeText: { color: '#DCE4F2', fontSize: 12, lineHeight: 17 },
  botMsg: { alignSelf: 'flex-start', flexDirection: 'row', gap: 6, alignItems: 'center', backgroundColor: 'rgba(34,197,94,0.1)', borderRadius: 12, paddingHorizontal: 10, paddingVertical: 5, maxWidth: '90%' },
  botTag: { color: colors.green, fontSize: 11, fontWeight: '900' },
  botText: { color: '#BBF7D0', fontSize: 12, flexShrink: 1 },
  chatLine: { alignSelf: 'flex-start', flexDirection: 'row', alignItems: 'flex-start', gap: 8, maxWidth: '88%' },
  chatName: { fontSize: 12, fontWeight: '800', maxWidth: 160, flexShrink: 1, minWidth: 0 },
  chatVip: { flexShrink: 0, color: colors.bg, backgroundColor: colors.gold, fontSize: 9, fontWeight: '900', borderRadius: 4, paddingHorizontal: 4, overflow: 'hidden' },
  chatBubble: { alignSelf: 'flex-start', borderRadius: 14, borderTopLeftRadius: 4, paddingHorizontal: 11, paddingVertical: 7 },
  chatMention: { alignSelf: 'flex-start', borderRadius: 16, borderTopLeftRadius: 6, borderWidth: 1.5, borderColor: colors.gold, padding: 1, boxShadow: `0 0 12px ${colors.gold}55` },
  chatMentionTag: { flexShrink: 0, color: '#1B1405', backgroundColor: colors.gold, fontFamily: fonts.displayBold, fontSize: 10, lineHeight: 14, paddingHorizontal: 6, borderRadius: 7, overflow: 'hidden' },
  chatText: { color: '#fff', fontSize: 14, lineHeight: 19 },
  compactLine: { color: '#fff', fontSize: 13, lineHeight: 17 },
  compactWho: { fontWeight: '800' },
  // Dark glass: keeps white text readable over the stage, with a lit top edge.
  chatGlass: { backgroundColor: 'rgba(12,22,40,0.62)', borderWidth: 1, borderColor: 'rgba(255,255,255,0.07)', borderTopColor: 'rgba(255,255,255,0.16)' },
  round: { width: BAR_BTN, height: BAR_BTN, borderRadius: BAR_BTN / 2, alignItems: 'center', justifyContent: 'center', overflow: 'hidden' },
  neonBox: { width: BAR_BTN, height: BAR_BTN },
  neonArt: { position: 'absolute', left: (BAR_BTN - NEON_MIC) / 2, top: (BAR_BTN - NEON_MIC) / 2 },
  giftRound: { backgroundColor: 'rgba(246,189,96,0.16)', borderWidth: 2, borderColor: semantic.money, overflow: 'hidden', boxShadow: '0 0 16px rgba(246,189,96,0.45)' },
  glassRound: { backgroundColor: 'rgba(255,255,255,0.08)', borderWidth: 1, borderColor: 'rgba(255,255,255,0.12)', borderTopColor: 'rgba(255,255,255,0.28)' },
  soundRoundOff: { backgroundColor: 'rgba(252,165,165,0.14)', borderColor: 'rgba(252,165,165,0.45)' },
  soundRoundOffBlue: { backgroundColor: 'rgba(19,217,223,0.14)', borderColor: 'rgba(19,217,223,0.45)' },
  micGlowHand: { boxShadow: '0 4px 16px rgba(8,122,128,0.7)' },
  tagWrap: { position: 'absolute', left: -18, right: -18, bottom: -7, alignItems: 'center' },
  tag: { color: '#fff', fontSize: 8, lineHeight: 12, fontWeight: '800', letterSpacing: 0.3, paddingHorizontal: 5, borderRadius: 6, overflow: 'hidden', backgroundColor: 'rgba(12,8,20,0.92)' },
  badge: { position: 'absolute', top: -4, right: -4, backgroundColor: colors.red, borderRadius: 9, minWidth: 18, height: 18, alignItems: 'center', justifyContent: 'center', paddingHorizontal: 4 },
  badgeText: { color: '#fff', fontSize: 11, fontWeight: '800' },
  pk: { marginHorizontal: 12, marginTop: 4, gap: 6 },
  pkTop: { flexDirection: 'row', alignItems: 'center', gap: 8 },
  pkName: { flex: 1, color: '#fff', fontSize: 12, fontWeight: '600' },
  pkTimer: { color: colors.gold, fontWeight: '900', fontSize: 13 },
  pkTrack: { flexDirection: 'row', height: 22, borderRadius: 11, overflow: 'hidden' },
  pkScore: { color: '#fff', fontWeight: '800', fontSize: 12 },
  pkMvp: { color: colors.gold, fontSize: 12, fontWeight: '700', textAlign: 'center' },
  sheet: roomStyles.sheet,
  sheetTitle: roomStyles.sheetTitle,
});
