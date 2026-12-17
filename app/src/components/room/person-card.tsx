// The person card in a room: tapping someone on a mic, on the balcony list or in the chat opens it from the bottom,
// laid out as the owners' clear design (22 Nov 2026) on the plum neon card (components/person-card-art CardPanel, with
// their VIP level's ornament on its top edge): their photo in their own shop frame, their name with their country's
// flag and under it their profile ID (tap: copied); beside them, the box the owners drew (20 Nov 2026), their room
// entrance playing round (components/room/entry-box, lib/entry-box), what everyone sees when they come in (nobody
// wearing anything, or someone I blocked: no box; a narrow phone or large text: a strip under the head). Then their
// badges in fixed rows from the left (age, Yankı, Cömertlik; VIP, Rütbe, the heart between us; agency and Aile), the three walls (İlişki Duvarı, Hediye Duvarı, Koruma: each opens that part of their
// profile), and what I can do: mention them in the chat (@bahset), follow, message, send a gift, open the full profile,
// report. Room staff get "Yönet" for their actions on them. The card no longer shows interests, followers or medals
// (all on the profile). Live mode: the follow state, the levels (a level a VIP hides stays hidden), the country and the
// heart are the server's (lib/live/profile with `card`, lib/live/one-on-one), as on the profile screen; their frame,
// VIP level and special ID are the ones the room read (lib/live/looks), else the profile answer's.
import Ionicons from '@expo/vector-icons/Ionicons';
import { router } from 'expo-router';
import { useEffect, useState } from 'react';
import { Modal, Pressable, ScrollView, View, useWindowDimensions } from 'react-native';

import { MAX_FONT_SCALE, Text } from '@/components/text';
import { Art } from '@/components/Art';
import { HeartBadge } from '@/components/heart-level';
import { heartOf, usePair } from '@/components/one-on-one-bar';
import { GenderChip } from '@/components/profile-badges';
import { CardPanel, cardTopperOf } from '@/components/person-card-art';
import { EntryBox } from '@/components/room/entry-box';
import { ActionTiles, ClubPills, ManageRow, SHOW, WallLinks, type WallKey } from '@/components/person-showcase';
import { useSheetBottom } from '@/components/room/parts';
import { FramedAvatar, LevelLink, VipBadge, VipTitle, WealthBubble, vipShown } from '@/components/ui';
import { EchoMark } from '@/components/level-marks';
import { userById } from '@/data/mock';
import { wealthCharmOf } from '@/data/profile';
import { countryArt } from '@/data/rooms-ui';
import { COUNTRIES } from '@/data/social-ui';
import { showAlert } from '@/lib/alert';
import { copyText } from '@/lib/clipboard';
import { CARD_HEAD, ENTRY_BOX, entryBoxPlace } from '@/lib/entry-box';
import { liveMode, message, toServer } from '@/lib/live';
import { lookOf } from '@/lib/live/looks';
import { followOnServer, loadPublicProfile } from '@/lib/live/profile';
import { countryCodeOf, shownPublicId, type CardLook } from '@/lib/person-card';
import { entryPlanOf } from '@/lib/room-entrance';
import { useSheetMax } from '@/lib/sheet-space';
import { useApp } from '@/store';
import { RankBadge } from '@/components/rank/rank-badge';
import { RankName } from '@/components/rank/rank-name';
import { useMyFrame, useMyRankLook } from '@/components/rank/use-rank-look';
import { rankLookOf } from '@/lib/rank-core';
import { SCRIM, tonedSheet } from '@/theme';

/** The profile tab each wall opens (the Koruma banner sits on the profile's first tab). */
const WALL_TAB: Record<WallKey, string> = { iliski: 'iliski', hediye: 'onur', koruma: 'profil' };

/** What the card read from the server for this person (GET /api/user with `card`). */
type CardRead = {
  id: string;
  followers: number;
  isFollowing: boolean;
  /** Null: not sent, or a level they hide (a VIP right). */
  wealth: number | null;
  charm: number | null;
  /** My own card: which of my levels others don't see now. */
  hidden?: { wealth: boolean; charm: boolean };
  country: string | null;
  look: CardLook | null;
};

export type PersonCardProps = {
  uid: string;
  /** One line under the name: their mic, room role, how alike we are. */
  note?: string;
  onClose: () => void;
  onGift: (uid: string) => void;
  onMention: (uid: string) => void;
  onReport: (uid: string) => void;
  /** Room staff with actions on this person: opens them (the card closes first). */
  onManage?: () => void;
};

export function PersonCard({ uid, note, onClose, onGift, onMention, onReport, onManage }: PersonCardProps) {
  const myFrame = useMyFrame();
  const { following, toggleFollow, takeServerSocial, blocked, equipped, vipLevel, nobleTier, charmLevel, wealthLevel, settings } = useApp();
  const u = userById(uid);
  const isMe = uid === 'me';
  const live = liveMode();
  const serverId = live ? toServer(uid) : null;
  // Live mode: what the server says of this person (null until read).
  const [counts, setCounts] = useState<CardRead | null>(null);
  const [busy, setBusy] = useState(false);
  // The heart between us (the demo: its sample heart), beside their name once it has a level.
  const { pair } = usePair(uid, !!serverId && !isMe);
  const heart = isMe ? null : heartOf(uid, pair);
  useEffect(() => {
    if (!serverId) return;
    let on = true;
    loadPublicProfile(serverId, isMe, false, true).then(
      (c) =>
        on &&
        setCounts({
          id: serverId,
          followers: c.followers,
          isFollowing: c.isFollowing,
          wealth: c.levels?.wealth ?? null,
          charm: c.levels?.charm ?? null,
          ...(c.levelsHidden && { hidden: c.levelsHidden }),
          country: countryCodeOf(c.extras?.country),
          look: c.look ?? null,
        }),
      () => {},
    );
    return () => {
      on = false;
    };
  }, [serverId, isMe]);
  const mine = counts && counts.id === serverId ? counts : null;
  const isFollowing = mine ? mine.isFollowing : following.has(uid);
  const isBlocked = blocked.has(uid);
  // Cömertlik and Yankı: mine from the store (a level I hide from others is hidden here too, as they see it), someone
  // else's from the server (null until read or while they hide it), the demo's sample levels.
  const demo = wealthCharmOf(uid);
  const wealth = isMe ? (mine?.hidden?.wealth ? null : wealthLevel) : serverId ? (mine?.wealth ?? null) : demo.wealth;
  const charm = isMe ? (mine?.hidden?.charm ? null : charmLevel) : serverId ? (mine?.charm ?? null) : demo.charm;
  // Their own shop look: mine from the store; someone else's as the room read it (it hears changes at once), else as
  // their profile answer had it (none until read).
  const theirs: CardLook | undefined = isMe ? undefined : ((serverId ? lookOf(serverId) : undefined) ?? mine?.look ?? undefined);
  const frameId = isMe ? myFrame : (theirs?.frame ?? undefined);
  const vip = isMe ? vipLevel : (theirs?.vipLevel ?? 0);
  // Their Rütbe (badge, name style, the tier's card) as the server says others see it; mine the same way.
  const myRank = useMyRankLook();
  const rank = isMe ? myRank : rankLookOf(theirs?.rank);
  // Their profile ID (a special ID they wear, else their own number) and country, as their profile shows them.
  const shownId = shownPublicId(live, u, serverId, isMe ? equipped.specialId : theirs?.specialId);
  const countryCode = serverId ? (mine?.country ?? null) : (u.country ?? 'TR');
  const country = countryCode ? COUNTRIES.find((c) => c.code === countryCode && c.code !== 'ALL') : undefined;
  const paddingBottom = useSheetBottom(18);
  // It stops at the room's Balkon line (lib/sheet-space): who they are scrolls, the buttons stay in sight. The card
  // floats over the navigation bar, so that padding comes off; a busy room on a short phone still leaves it 380 to
  // hold its fixed rows and a part of the list.
  const sheet = useSheetMax(0.9);
  const { width, height, fontScale } = useWindowDimensions();
  // Their entrance (lib/room-entrance): mine from the store, someone else's look as above; the demo's people wear none.
  const entryPlan = isBlocked ? null : entryPlanOf(isMe ? { entry: equipped.entry, ride: equipped.ride, noble: nobleTier, vipLevel } : theirs);
  const place = entryBoxPlace(width, fontScale, MAX_FONT_SCALE);
  const boxed = !!entryPlan && place.beside;
  const entryBox = entryPlan && <EntryBox plan={entryPlan} name={u.name} avatar={u.avatar} w={place.w} h={place.h} strip={!place.beside} />;
  const maxHeight = typeof sheet === 'number' ? Math.min(Math.round(height * 0.9) - paddingBottom, Math.max(sheet - paddingBottom, 380)) : sheet;

  const act = (fn: () => void) => () => {
    onClose();
    fn();
  };
  const follow = async () => {
    if (isBlocked) return showAlert('Şu an yapılamıyor', `${u.name} kişisini engelledin. Engeli kaldırmadan takip edemezsin.`);
    const on = !isFollowing;
    if (!serverId) return toggleFollow(uid);
    if (busy) return;
    setBusy(true);
    try {
      const now = await followOnServer(serverId, on);
      const next = new Set(following);
      if (now) next.add(uid);
      else next.delete(uid);
      takeServerSocial({ following: [...next] });
      setCounts((c) => (c && c.id === serverId && c.isFollowing !== now ? { ...c, isFollowing: now, followers: Math.max(0, c.followers + (now ? 1 : -1)) } : c));
    } catch (e) {
      showAlert('Takip edilemedi', message(e));
    } finally {
      setBusy(false);
    }
  };
  const openTab = (tab: string) => {
    onClose();
    router.push({ pathname: '/kullanici/[id]', params: { id: uid, tab } });
  };
  const openWall = (w: WallKey) => openTab(WALL_TAB[w]);
  const copyId = () => {
    if (shownId.id) void copyText(shownId.id, 'ID');
  };

  // Their badges in fixed rows of one height (owners, 3 Dec 2026: a wrapped row moved as it filled): age and levels,
  // then VIP, Rütbe and our heart; the club pills under them.
  const badgeRows = [
    [
    <GenderChip key="age" user={u} />,
    // Each opens its level screen (lib/level-link): mine on my progress, theirs on their level; the card closes first.
    charm !== null && (
      <LevelLink key="charm" kind="charm" level={charm} mine={isMe} onOpen={onClose}>
        <CharmChip level={charm} />
      </LevelLink>
    ),
    wealth !== null && (
      <LevelLink key="wealth" kind="wealth" level={wealth} mine={isMe} onOpen={onClose}>
        <WealthBubble level={wealth} />
      </LevelLink>
    ),
    ],
    [
    vip > 0 ? <VipTitle key="vip" level={vip} size={BADGE_ROW} /> : u.vip ? <VipBadge key="vip" /> : null,
    rank?.badge ? <RankBadge key="rank" tier={rank.tier} size={BADGE_ROW} /> : null,
    heart && heart.level > 0 ? <HeartBadge key="heart" level={heart.level} size="sm" style={{ alignSelf: 'center' }} /> : null,
    ],
  ]
    .map((row) => row.filter(Boolean))
    .filter((row) => row.length > 0);

  return (
    <Modal visible transparent animationType="slide" onRequestClose={onClose}>
      <Pressable style={s.backdrop} onPress={onClose} accessibilityLabel="Kapat" />
      <View style={[s.float, { paddingBottom }]}>
        <CardPanel style={[s.sheet, cardTopperOf(vip) && s.underTopper, { maxHeight }]} vip={vip} rank={rank?.card ? rank.tier : 0}>
          {/* Their photo in its frame; their name and, under it, their ID and country; their entrance beside, as the
              design lays them (the owners' clear design, 22 Nov 2026). */}
          <View style={s.head}>
            <Pressable style={s.avatar} onPress={act(() => router.push(`/kullanici/${uid}`))} accessibilityRole="button" accessibilityLabel={`${u.name}, profilini aç`}>
              <FramedAvatar uri={u.avatar} size={AVATAR} vipLevel={vip} frameId={frameId ?? undefined} artScale={FRAME_SPREAD} markUid={uid} {...vipShown(isMe ? settings : theirs)} />
            </Pressable>
            <View style={s.who}>
              <View style={s.nameRow}>
                <View style={s.nameAt}>
                  {rank?.style ? (
                    <RankName style={s.name} styleKey={rank.style} tier={rank.tier}>
                      {u.name}
                    </RankName>
                  ) : (
                    <Text style={s.name} numberOfLines={1} adjustsFontSizeToFit minimumFontScale={0.7}>
                      {u.name}
                    </Text>
                  )}
                </View>
                {country && (
                  <View style={s.flag} accessibilityLabel={country.name}>
                    <Art name={countryArt(country.code)} size={15} />
                  </View>
                )}
              </View>
              {!!shownId.id && (
                <Pressable style={s.idPill} onPress={copyId} hitSlop={8} accessibilityRole="button" accessibilityLabel={`ID ${shownId.id}, kopyala`}>
                  <Text style={[s.idText, shownId.special && s.idSpecial]} numberOfLines={1} adjustsFontSizeToFit minimumFontScale={0.75}>
                    ID {shownId.id}
                    {shownId.special ? ' ✦' : ''}
                  </Text>
                  <Ionicons name="copy-outline" size={12} color={SHOW.dim} />
                </Pressable>
              )}
            </View>
            {boxed && <View style={s.entryAt}>{entryBox}</View>}
          </View>

          <ScrollView style={{ flexShrink: 1 }} contentContainerStyle={s.middle} showsVerticalScrollIndicator={false}>
            {/* No room beside the name (a narrow phone, large text): their entrance as a strip under the head. */}
            {!place.beside && entryBox}
            <View style={s.badges}>
              {badgeRows.map((row, i) => (
                <View key={i} style={s.badgeRow}>
                  {row}
                </View>
              ))}
              <ClubPills user={u} onOpen={onClose} />
            </View>
            <WallLinks onOpen={openWall} />
          </ScrollView>

          <ActionTiles
            tiles={[
              { art: 'bahset', label: 'Bahset', onPress: act(() => onMention(uid)) },
              { art: 'takip', label: isFollowing ? 'Takipte' : 'Takip', say: isFollowing ? 'Takiptesin, bırak' : 'Takip et', on: isFollowing, disabled: busy, onPress: () => void follow() },
              { art: 'sohbet', label: 'Mesaj', onPress: act(() => router.push(`/sohbet/${uid}`)) },
              { art: 'hediye', label: 'Hediye', onPress: act(() => onGift(uid)) },
            ]}
          />
          <ManageRow
            items={[
              { art: 'kisi', label: 'Profil', onPress: act(() => router.push(`/kullanici/${uid}`)) },
              // Mağazadan hediye et: the shop opens with them picked (app/magaza ?hediye=).
              ...(uid !== 'me' ? [{ art: 'hediye' as const, label: 'Mağaza', onPress: act(() => router.push({ pathname: '/magaza', params: { hediye: uid } })) }] : []),
              ...(onManage ? [{ art: 'yonet' as const, label: 'Yönet', onPress: act(onManage) }] : []),
              { art: 'sikayet', label: 'Şikâyet', onPress: act(() => onReport(uid)) },
            ]}
          />
          <Pressable onPress={onClose} hitSlop={6} style={s.close} accessibilityRole="button" accessibilityLabel="Kapat">
            <View style={s.closeDot}>
              <Ionicons name="close" size={14} color={SHOW.text} />
            </View>
          </Pressable>
        </CardPanel>
      </View>
    </Modal>
  );
}

/**
 * Yankı in the badge row: a pink bubble with Yankı's sound-wave mark and the level (owners, 4 Dec 2026: no heart in it;
 * 17 Dec 2026: the number alone read as part of Cömertlik's "💎 N" beside it), the same 20 tall as the gender chip and
 * Cömertlik's bubble (owners, 4 Dec 2026: "O taç kalksın hizayı bozuyor, burada göstermeye gerek yok": no crown here).
 */
function CharmChip({ level }: { level: number }) {
  return (
    <View style={s.charm} accessibilityLabel={`Yankı seviyesi ${level}`}>
      <EchoMark size={10} />
      <Text style={s.charmText} numberOfLines={1}>
        {level}
      </Text>
    </View>
  );
}

/** A badge row's height, and VIP's and Rütbe's marks in it. */
const BADGE_ROW = 24;

/** Their photo and the box it sits in (the entry box's math, lib/entry-box CARD_HEAD, uses the box). */
const AVATAR = 56;
const AVATAR_BOX = CARD_HEAD.avatar;
/** A shop frame's picture may spread to 1.5 × the photo (84): a little past the box, into the card's margin. */
const FRAME_SPREAD = 1.5;

// Spacing on a 4/8 grid: 8 between the card's parts, 4 to 6 inside one (made tighter, owners 3 Dec 2026), so a busy room on a
// 360-point phone still shows every row whole.
const s = tonedSheet({
  backdrop: { flex: 1, backgroundColor: SCRIM },
  float: { position: 'absolute', left: 8, right: 8, bottom: 0 },
  sheet: { flexShrink: 1, paddingHorizontal: 12, paddingTop: 12, paddingBottom: 2, gap: 8 },
  // A VIP ornament lies over the top edge: the head keeps clear of it.
  underTopper: { paddingTop: 16 },
  head: { flexDirection: 'row', alignItems: 'center', gap: CARD_HEAD.gap, minHeight: AVATAR_BOX },
  avatar: { width: AVATAR_BOX, height: AVATAR_BOX, alignItems: 'center', justifyContent: 'center' },
  // 8 from the name, against the card's right side (owners, 4 Dec 2026: "sağa yasla").
  entryAt: { marginLeft: ENTRY_BOX.gap - CARD_HEAD.gap, marginRight: ENTRY_BOX.closeCol },
  charm: { flexDirection: 'row', alignItems: 'center', justifyContent: 'center', gap: 3, height: 20, minWidth: 28, paddingHorizontal: 8, borderRadius: 10, borderWidth: 1, borderColor: '#F5C542', backgroundColor: '#E8178A' },
  charmText: { color: '#fff', fontSize: 12, fontWeight: '800', includeFontPadding: false, textAlignVertical: 'center' },
  who: { flex: 1, minWidth: 0, gap: 4, alignItems: 'flex-start' },
  nameRow: { flexDirection: 'row', alignItems: 'center', gap: 6, alignSelf: 'stretch' },
  nameAt: { flexShrink: 1, minWidth: 0 },
  name: { color: SHOW.text, fontSize: 17, lineHeight: 22, fontWeight: '800' },
  flag: { width: 20, height: 20, borderRadius: 10, alignItems: 'center', justifyContent: 'center', backgroundColor: 'rgba(255,255,255,0.08)' },
  // One line: a long ID draws itself smaller (adjustsFontSizeToFit) rather than break.
  idPill: { flexDirection: 'row', alignItems: 'center', gap: 4, maxWidth: '100%', minHeight: 22, paddingLeft: 8, paddingRight: 6, borderRadius: 11, backgroundColor: 'rgba(120, 18, 80, 0.45)', borderWidth: 1, borderColor: 'rgba(255, 79, 211, 0.75)' },
  idText: { color: SHOW.text, fontSize: 12, lineHeight: 16, fontWeight: '700', flexShrink: 1 },
  idSpecial: { color: SHOW.gold },
  middle: { gap: 8 },
  // The Yankı crown rises above its pill, so the strip keeps a little more room on top.
  badges: { gap: 5, paddingHorizontal: 8, paddingTop: 9, paddingBottom: 6, borderRadius: 14, backgroundColor: 'rgba(255,255,255,0.05)', borderWidth: 1, borderColor: 'rgba(255,120,215,0.22)' },
  badgeRow: { flexDirection: 'row', alignItems: 'center', gap: 6, height: BADGE_ROW },
  // A small round X on the card's top right corner, over its edge (owners, 4 Dec 2026: "Çarpı küçük olsun", "Çarpının
  // yeni yeri"); 40 to touch, as before.
  close: { position: 'absolute', right: -14, top: -16, width: 40, height: 40, alignItems: 'center', justifyContent: 'center' },
  closeDot: { width: 22, height: 22, borderRadius: 11, alignItems: 'center', justifyContent: 'center', backgroundColor: '#2C0B2A', borderWidth: 1, borderColor: 'rgba(255, 79, 211, 0.75)' },
});
