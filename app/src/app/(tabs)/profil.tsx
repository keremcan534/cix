import Ionicons from '@expo/vector-icons/Ionicons';
import { LinearGradient } from 'expo-linear-gradient';
import { useFocusEffect, useLocalSearchParams } from 'expo-router';
import { router } from '@/lib/router';
import { Fragment, useCallback, useEffect, useState, type ReactNode } from 'react';
import { Image, Pressable, ScrollView, StyleSheet, View, type ImageSourcePropType } from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';

import { useMyFrame } from '@/components/rank/use-rank-look';
import { Text } from '@/components/text';
import { AffiliationPills, GenderChip } from '@/components/profile-badges';
import { FramedAvatar, LevelChips, VerifiedBadge, vipShown } from '@/components/ui';
import { cosmeticById, roomCode, roomIdText, roomLevel } from '@/data/catalog';
import { VisitorsSheet, useProfileVisitors } from '@/components/visitors-sheet';
import { FollowListSheet, MY_LISTS } from '@/components/follow-list-sheet';
import { FOLLOWS_ME, userById } from '@/data/mock';
import { publicIdOf } from '@/data/profile';
import { NOBLE_TIERS, nobleInfo } from '@/data/status';
import { levelArtFor, vipCardColors } from '@/lib/vip-screen';
import { HERO_IMAGES } from '@/components/vip/assets';
import { VIP_LEVEL_ART } from '@/components/vip/level-art';
import { Art, type ArtName } from '@/components/Art';
import { confirmLogout, showAlert } from '@/lib/alert';
import { copyText } from '@/lib/clipboard';
import { useApp } from '@/store';
import { makeStyles, useTheme } from '@/theme';
import { inTone } from '@/lib/tone';
import { Icon3D, type Icon3DName } from '@/components/Icon3D';
import { openEvents } from '@/components/events/open';
import { IS_DEMO } from '@/lib/build';
import { liveMode, reloadServerRooms, useServerRoomList } from '@/lib/live';
import { useApiGames } from '@/lib/live/api-games';
import { everyWhileActive } from '@/lib/live/while-active';
import { verifyDot, womanStrip } from '@/lib/verify-core';
import { useAutoMe, watchAutoMe } from '@/lib/live/auto-chat';
import { liveSignOut } from '@/lib/live/account';
import { loadMyList } from '@/lib/live/follows';
import { refreshMeStats, useMeStats } from '@/lib/live/me-stats';
import { AssistantOfferCard, AssistantRemovalCard } from '@/components/assistant-removal';
import { splitTies, tiesOf, type TieSide } from '@/lib/follow-ties';
import { agencyScreensHidden, benTiles, myCompletion, rowVisible, twoLines, type BenTile, type MenuFlags } from '@/lib/me-view';
import { OwnMarkNote } from '@/components/profile-mark';
import { useMyMarks } from '@/lib/live/marks-live';
import { useBagUnseen } from '@/lib/bag-seen';
import { useVisitorsUnseen } from '@/lib/visitors-seen';
import { useDemoVoice } from '@/lib/voice-intro-store';
import { GlyphIcon } from '@/components/UiIcon';

const BEN_BG = require('../../../assets/bg/sahne-ben.jpg');
/** The same picture in the logo's blue, for a man's own profile (lib/tone). */
const BEN_BG_BLUE = require('../../../assets/bg/sahne-ben-mavi.jpg');
/** How often the "Odam" line reads the room list while Ben stays in front (its "kişi içeride" count goes up and down). */
const OWN_ROOM_EVERY_MS = 5 * 60_000;

type IconName = keyof typeof Ionicons.glyphMap;
type OneWay = Exclude<TieSide, 'friends'>;
type Item = MenuFlags & { icon: IconName; img?: Icon3DName; art?: ArtName; label: string; onPress: () => void; dot?: boolean };

// Demo screens only: with a server this group is empty and isn't drawn.
const GROWTH: Item[] = [
  { icon: 'git-network-outline', label: 'Üye ağım ve komisyonlar', onPress: () => router.push('/ajans/ag'), agencyOnly: true, localOnly: true },
  // Sıralama and Hemen Tanış are not in Ben (owners, 25 Nov 2026): Sıralama is on Odalar and Keşfet.
  { icon: 'sparkles-outline', label: 'Animasyon kataloğu yönetimi (demo)', onPress: () => router.push('/animasyon-yonetimi'), demoOnly: true, localOnly: true },
  { icon: 'flash-outline', label: 'PK yönetimi (demo)', onPress: () => router.push('/pk-yonetimi'), demoOnly: true, localOnly: true },
  { icon: 'key-outline', label: 'Rol ve Yetki Merkezi (demo)', onPress: () => router.push('/yetki'), demoOnly: true, localOnly: true },
  { icon: 'briefcase-outline', label: 'Ajans başvuru yönetimi (demo)', onPress: () => router.push('/ajans/yonetim'), demoOnly: true, localOnly: true },
];
const SUPPORT: Item[] = [
  { icon: 'headset-outline', label: 'Müşteri hizmetleri', onPress: () => router.push('/destek') },
  { icon: 'settings-outline', label: 'Ayarlar', onPress: () => router.push('/ayarlar') },
];

export default function ProfileScreen() {
  const myFrame = useMyFrame();
  const { coins, isHost, following, blocked, me, logout, vipLevel, equipped, wealthLevel, charmLevel, agencyId, agencyRole, myRoom, svipLevel, nobleTier, inventory, vipDays, settings } = useApp();
  const { colors, semantic, dark, tone } = useTheme();
  const styles = useStyles();
  const specialId = cosmeticById(equipped.specialId);
  const noble = nobleInfo(nobleTier);
  const live = liveMode();
  // Live: my counts, id and agency from the server (null / undefined until read); my open room from /api/rooms.
  const server = useMeStats();
  // The room list is read only while the "Odam" line shows (it was read every 6 s while Ben was open, useServerRooms):
  // when Ben comes to the front, when the app comes back from the background with Ben in front (that is no navigation
  // focus), and every OWN_ROOM_EVERY_MS while Ben stays open. Opening, changing or closing my room on this phone updates
  // it at once.
  const serverRooms = useServerRoomList();
  const showsRoom = live && myRoom.profileVisible;
  useFocusEffect(
    useCallback(() => {
      if (!showsRoom) return;
      reloadServerRooms();
      return everyWhileActive(reloadServerRooms, OWN_ROOM_EVERY_MS);
    }, [showsRoom]),
  );
  const ownRoom = live ? serverRooms.find((r) => r.hostId === 'me') : undefined;
  // My follows as three separate lists, each number its list (lib/follow-ties): Takipçiler and Takip one-way only,
  // people who follow each other only under Arkadaşlar (Mesajlar › Arkadaşlarım, same definition). Live: counted by
  // the server (none until read); demo: the sample people. Visitors come from the server (who they are only with VIP).
  const demoTies = splitTies(tiesOf(following, FOLLOWS_ME, blocked));
  const followers = live ? (server.stats?.followers ?? null) : demoTies.followers.length;
  const followingCount = live ? (server.stats?.following ?? null) : demoTies.following.length;
  const friendCount = live ? (server.stats?.friends ?? null) : demoTies.friends.length;
  // Takipçiler / Takip open their list (live: read from the server; demo: the sample people).
  const [list, setList] = useState<OneWay | null>(null);
  const loadList = (side: OneWay) => {
    if (live) return loadMyList(side);
    return demoTies[side].map(({ id }) => { const u = userById(id); return { id: u.id, name: u.name, avatarUrl: u.avatar || null }; });
  };
  const visitors = useProfileVisitors();
  // The dot is lit until the visitors are looked at, and again when someone new comes (lib/visitors-seen).
  const unseenVisits = useVisitorsUnseen(visitors.newest);
  // Çantam's dot: only while something new is in it (lib/bag-seen).
  const bagUnseen = useBagUnseen(inventory);
  // A visit notice (lib/push-target, lib/live/sync) opens the visitors here; the mark is taken off so the next one does too.
  const { ziyaretciler } = useLocalSearchParams<{ ziyaretciler?: string }>();
  const [visitorsOpen, setVisitorsOpen] = useState(!!ziyaretciler);
  const [askedVisitors, setAskedVisitors] = useState(ziyaretciler);
  if (ziyaretciler !== askedVisitors) {
    setAskedVisitors(ziyaretciler);
    if (ziyaretciler) setVisitorsOpen(true);
  }
  useEffect(() => {
    if (ziyaretciler) router.setParams({ ziyaretciler: undefined });
  }, [ziyaretciler]);
  // The same count as my profile's card (null, live: not read yet, "–" as the counts above).
  const demoVoice = useDemoVoice();
  const completion = myCompletion(me, live, live ? server.filled : { voice: !!demoVoice });
  useMyMarks(live);
  // My public id: the one others see on my profile, my own number from the server (kept with my saved state, so it
  // shows at once on the next start); none until known, never a made-up one (data/profile publicIdOf).
  const publicId = specialId ? specialId.name.replace('ID ', '') : live ? publicIdOf(me) : '10284731';

  // Oyun merkezi: the card under Odam, only while the server has the games on and lists some for me (none below the
  // Cömertlik level); its tiles are the first four I can open, in the panel's order.
  const apiGames = useApiGames().games;
  const gameTiles = apiGames.filter((g) => !g.locked).slice(0, 4);
  const main: Item[] = [
    // Asistan merkezi (owners, 26 Nov 2026): an agency assistant's streamers and share; above Gelir (owners, 12 Dec 2026:
    // low in the list, people couldn't find it). The agency's and the streamer's own places are in the box above.
    { icon: 'ribbon-outline', label: 'Asistan merkezi', onPress: () => router.push('/asistan'), assistantOnly: true },
    { icon: 'diamond-outline', img: 'diamond', label: 'Gelir', onPress: () => router.push('/gelir') },
    { icon: 'business-outline', img: 'coin', label: 'Coins Bank', onPress: () => router.push('/coins-bank') },
    { icon: 'storefront-outline', img: 'bag', label: 'Çarşı', onPress: () => router.push('/magaza') },
    {
      icon: 'checkmark-circle-outline',
      label: 'Kimlik Doğrulamam',
      dot: verifyDot({ verified: me.verified === true, womanVerified: me.womanVerified, genderVerified: live ? server.genderVerified : null }),
      // Live: the ID check (money out) and the face check (the badge), server/api/verify.mjs.
      onPress: live
        ? () => router.push('/kimlik-dogrulama')
        : () => showAlert(me.verified ? 'Gerçek kişi doğrulandı' : 'Doğrulama gerekli', me.verified ? 'Selfie doğrulaman tamam.' : 'Para çekmek ve davet ödülü için selfie doğrulaması yap.'),
    },
    { icon: 'bag-handle-outline', img: 'gift', label: 'Çantam', dot: bagUnseen, onPress: () => router.push('/canta') },
    // Etkinlik Merkezi on Odamın Etkinlikleri: my places, the ones that passed, my rooms' events.
    { icon: 'calendar-outline', label: 'Etkinliklerim', onPress: () => openEvents({ tab: 'mine' }) },
    { icon: 'ribbon-outline', img: 'crown', label: 'Cömertlik ve Yankı', onPress: () => router.push('/seviye') },
    // Koruma is the server's (lib/live/guard): who guards me, whom I guard, my threshold.
    ...(live ? [{ icon: 'shield-half-outline', img: 'heart', art: 'iliski-koruma', label: 'Benim Koruma', onPress: () => router.push('/koruma') } satisfies Item] : []),
  ];
  // Live: agency rows follow my membership on the server (none shows until it is read).
  const hasAgency = live ? (server.agency === undefined ? null : !!server.agency) : !!agencyId;
  // Whether I'm a streamer (live: the server's answer, lib/live/auto-chat, null until read; demo: my own switch).
  const auto = useAutoMe();
  // Read again each time Ben comes to the front: she may have become a streamer since the app started.
  useFocusEffect(useCallback(() => (live ? watchAutoMe() : undefined), [live]));
  const streamer = live ? (auto ? auto.tools === true : null) : isHost;
  const myAgencyRole = live ? server.agency?.role : agencyId ? (agencyRole === 'owner' ? 'owner' : agencyRole === 'assistant' ? 'staff' : 'member') : null;
  const visible = (m: Item) => rowVisible(m, { demo: IS_DEMO, live, hasAgency, agencyHidden: agencyScreensHidden(me.gender, myAgencyRole), assistant: live && server.assistant });
  const tiles = benTiles({ gender: me.gender, hasAgency, role: myAgencyRole, streamer, deviceTaken: server.deviceTaken });

  return (
    <View style={{ flex: 1, backgroundColor: colors.bg }}>
      {/* The light theme's paper: a soft pink wash with a little light at the top (dark keeps its plain surface). */}
      {!dark && <Image source={tone === 'blue' ? BEN_BG_BLUE : BEN_BG} style={StyleSheet.absoluteFill} resizeMode="cover" accessibilityIgnoresInvertColors />}
    <SafeAreaView style={{ flex: 1 }} edges={['top']}>
      <ScrollView contentContainerStyle={{ paddingBottom: 32, gap: 12 }}>
        {/* Kadın yüz doğrulaması: a woman's account that hasn't verified, once the owners set the day. */}
        {live && !!womanStrip(me.gender, me.womanVerified, me.womanVerifyFrom) && (
          <Pressable
            onPress={() => router.push('/kimlik-dogrulama')}
            accessibilityRole="button"
            style={{ marginHorizontal: 16, marginTop: 8, padding: 12, borderRadius: 14, backgroundColor: colors.card, flexDirection: 'row', alignItems: 'center', gap: 10 }}
          >
            <Ionicons name="shield-checkmark" size={20} color={colors.primaryText} />
            <Text style={{ flex: 1, color: colors.text, fontWeight: '700' }}>{womanStrip(me.gender, me.womanVerified, me.womanVerifyFrom)}</Text>
            <Ionicons name="chevron-forward" size={18} color={colors.textDim} />
          </Pressable>
        )}
        <View style={styles.top}>
          <Pressable onPress={() => router.push('/kullanici/me')} accessibilityLabel="Profilim">
            <FramedAvatar uri={me.avatar} size={78} vipLevel={vipLevel} frameId={myFrame} artScale={1.4} markUid="me" {...vipShown(settings)} />
          </Pressable>
          <View style={{ flex: 1, gap: 5 }}>
            <View style={styles.nameRow}>
              {/* One word stays on one line and shrinks: with two lines Android would break it mid-word instead. */}
              <Text style={styles.name} numberOfLines={/\s/.test(me.name.trim()) ? 2 : 1} adjustsFontSizeToFit minimumFontScale={0.45}>
                {me.name}
              </Text>
              {me.verified && <VerifiedBadge size={16} />}
            </View>
            <View style={{ flexDirection: 'row', alignItems: 'center', gap: 6, flexWrap: 'wrap' }}>
              {/* A size up here: under the big name the small chips' pictures were too small to read. */}
              <GenderChip user={me} owner size="md" />
              <LevelChips wealth={wealthLevel} charm={charmLevel} link="mine" />
            </View>
            <AffiliationPills user={me} />
            {publicId !== null && (
              <Pressable onPress={() => copyText(publicId, 'ID')} hitSlop={{ top: 4, bottom: 12 }} style={{ flexDirection: 'row', alignItems: 'center', gap: 4 }}>
                <Text style={[styles.id, specialId && { color: colors.gold, fontWeight: '800' }]}>ID:{specialId ? `${publicId} ✦` : publicId}</Text>
                <Ionicons name="copy-outline" size={13} color={colors.textDim} />
              </Pressable>
            )}
          </View>
          <Pressable style={styles.completion} onPress={() => router.push('/kullanici/me')} hitSlop={{ top: 9, bottom: 9 }} accessibilityLabel="Profil tamamlama">
            <Ionicons name="person-outline" size={14} color={colors.text} />
            <Text style={{ color: colors.text, fontWeight: '700', fontSize: 12 }}>{completion === null ? '–' : `%${completion}`}</Text>
            <Ionicons name="chevron-forward" size={14} color={colors.text} />
          </Pressable>
        </View>

        {/* Profil izleri: a mark on my photo, who left it and how it goes (my marks read when the tab opens). */}
        <OwnMarkNote style={{ marginHorizontal: 16 }} />

        <View style={styles.stats}>
          <Stat n={followers} label="Takipçiler" onPress={() => setList('followers')} />
          <Stat n={followingCount} label="Takip" onPress={() => setList('following')} />
          <Stat n={friendCount} label="Arkadaşlar" onPress={() => router.push({ pathname: '/(tabs)/mesajlar', params: { tab: 'friends' } })} />
          {/* Open to everyone: without the Abonelik the visits show blurred (components/visitors-sheet). */}
          <Stat n={visitors.count} label="Ziyaretçiler" dot={unseenVisits} onPress={() => setVisitorsOpen(true)} />
        </View>

        <View style={styles.card}>
          <Pressable style={styles.rechargeRow} onPress={() => router.push('/cuzdan')} accessibilityLabel="Yükleme">
            <Text style={styles.h2} maxFontSizeMultiplier={1}>
              Yükleme
            </Text>
            <View style={styles.rewardTag}>
              <Ionicons name="gift" size={11} color={semantic.moneyText} />
              <Text style={styles.rewardText} maxFontSizeMultiplier={1}>
                Ödül
              </Text>
            </View>
            <Icon3D name="coin" size={20} />
            {/* The whole balance always shows: it shrinks to fit, it is never cut. */}
            <Text style={styles.coinN} numberOfLines={1} adjustsFontSizeToFit minimumFontScale={0.45}>
              {coins.toLocaleString('tr-TR')}
            </Text>
            <Ionicons name="chevron-forward" size={18} color={colors.textDim} />
          </Pressable>
          <View style={{ flexDirection: 'row', gap: 8 }}>
            {/* Each tile has its own picture: the VIP level's badge, the subscription's crown, the rank's crest (the
                first level's badge and crest, dimmed, until there is one). The VIP tile is the VIP tab's card of that
                level (its picture behind, its badge; owners, 22 Nov 2026); without VIP its own pink. */}
            <StatusCard
              title="VIP"
              sub={svipLevel ? `VIP ${svipLevel}` : 'Yok'}
              colors={vipCardColors(svipLevel) ?? [inTone(tone, '#D02E78'), inTone(tone, '#4A1630')]}
              bg={svipLevel ? HERO_IMAGES[levelArtFor(svipLevel) ?? 1] : undefined}
              icon={<Image source={VIP_LEVEL_ART[levelArtFor(svipLevel) ?? 1].badge.source} style={[{ width: 36, height: 36 }, !svipLevel && { opacity: 0.6 }]} resizeMode="contain" accessibilityIgnoresInvertColors />}
              onPress={() => router.push({ pathname: '/vip', params: { tab: 'svip' } })}
            />
            <StatusCard
              title="Abonelik"
              sub={vipDays > 0 ? `${vipDays} gün` : 'Yok'}
              colors={['#B7832E', '#4A3410']}
              icon={<Icon3D name="crown" size={30} style={{ opacity: vipDays > 0 ? 1 : 0.9 }} />}
              onPress={() => router.push({ pathname: '/vip', params: { tab: 'vip' } })}
            />
            <StatusCard
              title="Rütbe"
              sub={noble ? `${noble.emoji} ${noble.name}` : 'Henüz yok'}
              colors={['#7A2E4A', '#3A1A2E']}
              icon={<Art name={noble?.art ?? NOBLE_TIERS[0].art} size={30} style={!noble && { opacity: 0.6 }} />}
              onPress={() => router.push({ pathname: '/vip', params: { tab: 'noble' } })}
            />
          </View>
        </View>

        {/* The owners' design (25 Nov 2026): a pale pink glass card with a rose rim, three picture tiles split by fine
            lines, a short bar under each label, soft waves along the bottom and a heart in the middle. */}
        <GlassCard>
          <View style={{ flexDirection: 'row', alignItems: 'stretch' }}>
            <Shortcut art={BEN_ART.jeton} label="Jeton Kazan" onPress={() => router.push('/gorevler')} />
            <View style={styles.benSep} />
            <Shortcut art={BEN_ART.aile} label="Ailem" onPress={() => router.push('/aile')} />
            <View style={styles.benSep} />
            {/* Invite rewards: the demo's, or the server's in a live build (server/api/referrals.mjs). */}
            <Shortcut art={BEN_ART.davet} label="Arkadaşını Getir" onPress={() => router.push('/davet')} />
          </View>
        </GlassCard>

        {myRoom.profileVisible && live && (
          // Live: my open room as the server has it (its id and who is in it now), or the way to open one.
          <Pressable onPress={() => router.push(ownRoom ? `/oda/${ownRoom.id}` : '/oda/yeni')} style={styles.roomCta} accessibilityLabel={ownRoom ? 'Odam' : 'Odanı aç'}>
            <Icon3D name="mic" size={28} />
            <View style={{ flex: 1 }}>
              <Text style={{ color: colors.text, fontWeight: '700' }} numberOfLines={1}>
                {ownRoom ? ownRoom.title || 'Odam' : 'Odanı aç'}
              </Text>
              <Text style={{ color: colors.textDim, fontSize: 12 }} numberOfLines={1}>
                {ownRoom ? `Odam · ID ${roomIdText(ownRoom)} · ${ownRoom.listeners.toLocaleString('tr-TR')} kişi içeride` : 'Hemen aç, arkadaşlarını çağır.'}
              </Text>
            </View>
            <Ionicons name="chevron-forward" size={18} color={colors.textDim} />
          </Pressable>
        )}
        {myRoom.profileVisible && !live && (
          <Pressable onPress={() => router.push('/oda/yeni')} style={styles.roomCta} accessibilityLabel="Odam">
            <Icon3D name="mic" size={28} />
            <View style={{ flex: 1 }}>
              <Text style={{ color: colors.text, fontWeight: '700' }}>{myRoom.title}</Text>
              <Text style={{ color: colors.textDim, fontSize: 12 }}>
                Odam · Lv.{roomLevel(myRoom.xp)} · ID {roomCode('yeni')} · {myRoom.memberIds.length + 1} üye
              </Text>
            </View>
            <Ionicons name="chevron-forward" size={18} color={colors.textDim} />
          </Pressable>
        )}

        {/* Oyun merkezi (owners, 13 Dec 2026: the old games card back, with the API games): the games full screen;
            a tile opens that game. */}
        {apiGames.length > 0 && (
          <View style={styles.gameCard}>
            <Pressable style={styles.gameHead} onPress={() => router.push('/oyunlar')} accessibilityLabel="Oyun merkezi">
              <Icon3D name="trophy" size={30} />
              <View style={{ flex: 1 }}>
                <Text style={{ color: colors.text, fontWeight: '800', fontSize: 15 }}>Oyun merkezi</Text>
                <Text style={{ color: colors.textDim, fontSize: 12 }}>Odaya girmeden oyna</Text>
              </View>
              <Ionicons name="chevron-forward" size={18} color={colors.textDim} />
            </Pressable>
            {gameTiles.length > 0 && (
              <View style={styles.gameRow}>
                {gameTiles.map((g) => (
                  <Pressable key={g.id} style={styles.gameTile} onPress={() => router.push({ pathname: '/oyun', params: { id: g.id } })} accessibilityLabel={g.name}>
                    {g.icon ? (
                      <Image source={{ uri: g.icon }} style={styles.gameIcon} resizeMode="cover" accessibilityIgnoresInvertColors />
                    ) : (
                      <View style={[styles.gameIcon, { alignItems: 'center', justifyContent: 'center' }]}>
                        <Text style={{ fontSize: 22 }}>🎮</Text>
                      </View>
                    )}
                    <Text style={{ color: colors.text, fontSize: 11, fontWeight: '700', textAlign: 'center' }} numberOfLines={2} adjustsFontSizeToFit minimumFontScale={0.8}>
                      {g.name}
                    </Text>
                  </Pressable>
                ))}
              </View>
            )}
          </View>
        )}

        <AgencyBox tiles={tiles} waiting={server.joinWaiting} />

        {/* A request to end my assistant role: answered here (she may not see the agency screen). */}
        {server.offer && <AssistantOfferCard a={server.offer} light onDone={() => void refreshMeStats().catch(() => {})} />}
        {server.removal && <AssistantRemovalCard r={server.removal} light onDone={() => void refreshMeStats().catch(() => {})} />}
        <Group items={main.filter(visible)} />
        <Group items={GROWTH.filter(visible)} />
        <Group items={SUPPORT} />

        <Pressable style={styles.logout} onPress={() =>
            confirmLogout(() => {
              logout();
              // Live mode: as in Ayarlar, a Google account's session ends too.
              if (liveMode()) void liveSignOut().catch(() => {});
            })
          } accessibilityRole="button">
          <Ionicons name="log-out-outline" size={18} color={colors.red} />
          <Text style={{ color: colors.red, fontWeight: '600' }}>Çıkış yap</Text>
        </Pressable>
      </ScrollView>
      <FollowListSheet visible={list !== null} {...MY_LISTS[list ?? 'followers']} load={() => loadList(list ?? 'followers')} onClose={() => setList(null)} />
      <VisitorsSheet visible={visitorsOpen} rows={visitors.rows} count={visitors.count} unlocked={visitors.unlocked} days={visitors.days} newest={visitors.newest} onClose={() => setVisitorsOpen(false)} />
    </SafeAreaView>
    </View>
  );
}

function Group({ items }: { items: Item[] }) {
  const { colors } = useTheme();
  const styles = useStyles();
  if (!items.length) return null;
  return (
    <View style={[styles.card, { paddingVertical: 2, gap: 0 }]}>
      {items.map((m, i) => (
        <Pressable key={m.label} style={[styles.menuRow, i > 0 && styles.sep]} onPress={m.onPress} accessibilityLabel={m.label}>
          {m.art ? <Art name={m.art} size={26} /> : m.img ? <Icon3D name={m.img} size={24} /> : <GlyphIcon name={m.icon} size={21} color={colors.text} scale={1.17} />}
          <Text style={styles.menuLabel}>{m.label}</Text>
          {m.dot && <View style={styles.redDot} />}
          <Ionicons name="chevron-forward" size={16} color={colors.textDim} />
        </Pressable>
      ))}
    </View>
  );
}

/** The owners' pale glass card (25 Nov 2026): what stands in it, over soft waves, with a heart at the bottom. */
function GlassCard({ children }: { children: ReactNode }) {
  const { dark, tone } = useTheme();
  const styles = useStyles();
  return (
    <View style={styles.benCard}>
      {/* Dark theme: the same card in the night's plum (owners, 12 Dec 2026: no light cards in the dark theme). */}
      <LinearGradient colors={(dark ? ['#34202B', '#2A1A22', '#241520'] : ['#FFF7FA', '#FDEEF4', '#FBE6EF']).map((c) => inTone(tone, c)) as [string, string, string]} start={{ x: 0, y: 0 }} end={{ x: 0, y: 1 }} style={StyleSheet.absoluteFill} />
      <View style={[styles.benWave, { left: -70, bottom: -74 }]} pointerEvents="none" />
      <View style={[styles.benWave, { right: -70, bottom: -78, opacity: 0.8 }]} pointerEvents="none" />
      {children}
      <View style={styles.benHeartRow} pointerEvents="none">
        <View style={styles.benHeartLine} />
        <Ionicons name="heart-outline" size={10} color={inTone(tone, dark ? '#E58AB3' : '#B5497A')} />
        <View style={styles.benHeartLine} />
      </View>
    </View>
  );
}

const TILES: Record<BenTile, { art: ImageSourcePropType; label: string; onPress: () => void }> = {
  agency: { art: require('../../../assets/home/kisayol/ben-ajans.webp'), label: 'Ajans Merkezi', onPress: () => router.push('/ajans') },
  center: { art: require('../../../assets/home/kisayol/ben-yayinci.webp'), label: 'Yayıncı Merkezi', onPress: () => router.push('/yayinci') },
  chat: { art: require('../../../assets/home/kisayol/ben-ajans-sohbet.webp'), label: 'Ajans Sohbet Grubu', onPress: () => router.push('/ajans/sohbet') },
  move: { art: require('../../../assets/home/kisayol/ben-ajans.webp'), label: 'Ajansa Geç', onPress: () => router.push('/ajans') },
  start: { art: require('../../../assets/home/kisayol/ben-yayinci-ol.webp'), label: 'Yayıncı Ol', onPress: () => router.push('/ajans') },
};
/**
 * The agency's and the streamer's own places (owners, 23 Dec 2026; who sees what: lib/me-view benTiles). Two or three
 * stand side by side as in the box above; one alone lies along the card, so its sides aren't left empty.
 * `waiting`: my request to join an agency has no answer yet.
 */
function AgencyBox({ tiles, waiting }: { tiles: BenTile[]; waiting: boolean }) {
  const { colors, semantic, gradient } = useTheme();
  const styles = useStyles();
  if (!tiles.length) return null;
  if (tiles.length > 1)
    return (
      <GlassCard>
        <View style={{ flexDirection: 'row', alignItems: 'stretch' }}>
          {tiles.map((t, i) => (
            <Fragment key={t}>
              {i > 0 && <View style={styles.benSep} />}
              <Shortcut {...TILES[t]} lines={tiles.length > 2 ? 2 : 1} />
            </Fragment>
          ))}
        </View>
      </GlassCard>
    );
  const { art, label, onPress } = TILES[tiles[0]];
  const start = tiles[0] === 'start';
  return (
    <GlassCard>
      <Pressable style={({ pressed }) => [styles.benOne, pressed && { opacity: 0.85 }]} onPress={onPress} accessibilityRole="button">
        <View style={styles.shortIcon}>
          <Image source={art} style={styles.shortArt} resizeMode="contain" />
        </View>
        <View style={{ flex: 1, gap: 1 }}>
          <Text style={styles.benOneTitle}>{label}</Text>
          {start && <Text style={styles.benOneSub}>{waiting ? 'Başvurun ajansa iletildi, onay bekliyor.' : 'Oda aç, sohbet et, hediyelerden elmas kazan.'}</Text>}
        </View>
        {!start ? (
          <Ionicons name="chevron-forward" size={18} color={colors.textDim} />
        ) : waiting ? (
          <View style={styles.benWait}>
            <Ionicons name="time-outline" size={13} color={semantic.moneyText} />
            <Text style={{ color: semantic.moneyText, fontWeight: '800', fontSize: 12 }}>Bekliyor</Text>
          </View>
        ) : (
          <LinearGradient colors={gradient} start={{ x: 0, y: 0 }} end={{ x: 1, y: 0 }} style={styles.benGo}>
            <Text style={{ color: '#fff', fontWeight: '800', fontSize: 13 }}>Başla</Text>
          </LinearGradient>
        )}
      </Pressable>
    </GlassCard>
  );
}

/** Status tile; `sub` stays short (its own picture sits in the bottom-right corner). */
function StatusCard({ title, sub, colors: c, dot, icon, bg, onPress }: { title: string; sub: string; colors: [string, string]; dot?: boolean; icon: ReactNode; bg?: ImageSourcePropType; onPress: () => void }) {
  const styles = useStyles();
  return (
    <Pressable style={{ flex: 1 }} onPress={onPress} accessibilityLabel={title}>
      <LinearGradient colors={c} start={{ x: 0, y: 0 }} end={{ x: 1, y: 1 }} style={styles.status}>
        {/* A picture behind (the VIP tab's card): its middle, a little larger so its frame stays out of the tile. */}
        {bg && <Image source={bg} style={[StyleSheet.absoluteFill, { transform: [{ scale: 1.15 }] }]} resizeMode="cover" accessibilityIgnoresInvertColors />}
        {dot && <View style={[styles.redDot, { position: 'absolute', top: 8, right: 8 }]} />}
        {/* One line in every tile, so the three stay the same height ("Abonelik" broke in two on narrow phones). */}
        <Text style={styles.statusTitle} numberOfLines={1} adjustsFontSizeToFit minimumFontScale={0.6}>
          {title}
        </Text>
        <Text style={styles.statusSub} numberOfLines={1} adjustsFontSizeToFit minimumFontScale={0.8}>
          {sub}
        </Text>
        <View style={{ position: 'absolute', right: 6, bottom: 6 }} pointerEvents="none">
          {icon}
        </View>
      </LinearGradient>
    </Pressable>
  );
}

/** Ben's three shortcuts' pictures (the owners' design, 25 Nov 2026). */
const BEN_ART = {
  jeton: require('../../../assets/home/kisayol/ben-jeton.webp'),
  aile: require('../../../assets/home/kisayol/ben-aile.webp'),
  davet: require('../../../assets/home/kisayol/ben-davet.webp'),
};
/** `lines` 2: its label broken in two, so tiles beside each other keep their bars level. */
function Shortcut({ art, label, lines = 1, onPress }: { art: ImageSourcePropType; label: string; lines?: 1 | 2; onPress: () => void }) {
  const styles = useStyles();
  return (
    <Pressable style={({ pressed }) => [{ flex: 1, alignItems: 'center', gap: 4 }, pressed && { opacity: 0.85 }]} onPress={onPress} accessibilityRole="button" accessibilityLabel={label}>
      <View style={styles.shortIcon}>
        <Image source={art} style={styles.shortArt} resizeMode="contain" />
      </View>
      <Text style={[styles.benLabel, lines > 1 && { lineHeight: 15 }]} numberOfLines={lines} adjustsFontSizeToFit minimumFontScale={0.75}>
        {lines > 1 ? twoLines(label) : label}
      </Text>
      <View style={styles.benBar} />
    </Pressable>
  );
}

/** `n` null: not read from the server yet. */
function Stat({ n, label, onPress, dot }: { n: number | null; label: string; onPress?: () => void; dot?: boolean }) {
  const styles = useStyles();
  return (
    <Pressable style={{ flex: 1, alignItems: 'center', gap: 4 }} onPress={onPress} disabled={!onPress}>
      <View style={{ flexDirection: 'row' }}>
        <Text style={styles.statN} numberOfLines={1} adjustsFontSizeToFit minimumFontScale={0.6}>
          {n === null ? '–' : n.toLocaleString('tr-TR')}
        </Text>
        {/* Beside the number without taking width, so it stays centred over its label. */}
        {dot && <View style={[styles.redDot, { position: 'absolute', right: -9, top: 2 }]} />}
      </View>
      <Text style={styles.statL} numberOfLines={1} adjustsFontSizeToFit minimumFontScale={0.6}>
        {label}
      </Text>
    </Pressable>
  );
}

// Cards that carry their own colored rim keep it and take only the lift's shadow on paper.
const useStyles = makeStyles(({ colors, semantic, lift, dark }) => ({
  top: { flexDirection: 'row', alignItems: 'center', gap: 12, paddingHorizontal: 16, paddingTop: 16 },
  name: { color: colors.text, fontSize: 22, fontWeight: '800', flexShrink: 1 },
  id: { color: colors.textDim, fontSize: 13 },
  // In the top-right corner beside the name line only (which keeps room for it), so the chips, the agency and
  // Aile pills and the ID below use the whole width.
  completion: { position: 'absolute', top: 16, right: 16, flexDirection: 'row', alignItems: 'center', gap: 4, backgroundColor: colors.card, borderRadius: 999, paddingHorizontal: 10, paddingVertical: 6, ...lift },
  nameRow: { flexDirection: 'row', alignItems: 'center', gap: 6, paddingRight: 104 },
  redDot: { width: 7, height: 7, borderRadius: 4, backgroundColor: colors.red },
  stats: { flexDirection: 'row', paddingHorizontal: 8 },
  statN: { color: colors.text, fontSize: 20, fontWeight: '800' },
  statL: { color: colors.textDim, fontSize: 13 },
  card: { backgroundColor: colors.card, borderRadius: 18, marginHorizontal: 16, padding: 14, gap: 12, ...lift },
  rechargeRow: { flexDirection: 'row', alignItems: 'center', gap: 8 },
  h2: { color: colors.text, fontSize: 18, fontWeight: '800' },
  rewardTag: { flexDirection: 'row', alignItems: 'center', gap: 3, backgroundColor: dark ? 'rgba(246,189,96,0.14)' : 'rgba(246,189,96,0.22)', borderRadius: 8, paddingHorizontal: 6, paddingVertical: 2 },
  rewardText: { color: semantic.moneyText, fontWeight: '700', fontSize: 12 },
  coinN: { color: colors.gold, fontWeight: '800', fontSize: 18, marginLeft: 'auto', flexShrink: 1 },
  status: { borderRadius: 14, padding: 12, paddingRight: 10, height: 96, justifyContent: 'flex-start', gap: 4, overflow: 'hidden' },
  statusTitle: { color: '#fff', fontSize: 18, fontWeight: '900' },
  // The corner picture sits below this line, so "Henüz yok" has the tile's whole width.
  statusSub: { color: 'rgba(255,255,255,0.85)', fontSize: 12 },
  // As big as Oyun merkezi's icons (gameIcon), no bigger (owners, 24 Dec 2026).
  shortIcon: {
    width: 40,
    height: 40,
    borderRadius: 12,
    backgroundColor: dark ? 'rgba(255,255,255,0.06)' : '#FBE9F0',
    borderWidth: 1,
    borderColor: dark ? 'rgba(237,179,203,0.22)' : 'rgba(255,255,255,0.9)',
    alignItems: 'center',
    justifyContent: 'center',
    ...(dark ? {} : { boxShadow: '0 2px 5px rgba(214,128,166,0.2)' }),
  },
  shortArt: { width: 32, height: 32 },
  benCard: {
    marginHorizontal: 16,
    borderRadius: 18,
    borderWidth: 1.5,
    borderColor: dark ? 'rgba(237,179,203,0.35)' : '#EDB3CB',
    paddingTop: 10,
    paddingBottom: 5,
    paddingHorizontal: 6,
    overflow: 'hidden',
    ...(dark ? {} : { boxShadow: '0 6px 16px rgba(214,128,166,0.22)' }),
  },
  // Soft pink waves along the card's bottom (two wide ellipses under its edge).
  benWave: { position: 'absolute', width: 280, height: 90, borderRadius: 140, backgroundColor: dark ? 'rgba(244,176,204,0.07)' : 'rgba(244,176,204,0.26)' },
  benSep: { width: 1, marginVertical: 8, backgroundColor: dark ? 'rgba(237,179,203,0.18)' : 'rgba(181,73,122,0.22)' },
  benLabel: { color: dark ? '#F6E7EE' : '#4A1F35', fontSize: 12, fontWeight: '700', textAlign: 'center', paddingHorizontal: 2 },
  benBar: { width: 16, height: 2, borderRadius: 1, backgroundColor: '#DB7AA5' },
  benHeartRow: { flexDirection: 'row', alignItems: 'center', justifyContent: 'center', gap: 5, marginTop: 3 },
  benHeartLine: { width: 26, height: 1, backgroundColor: dark ? 'rgba(237,179,203,0.3)' : 'rgba(181,73,122,0.35)' },
  // One place alone in the card, along it: its picture, its words, then the way in.
  benOne: { flexDirection: 'row', alignItems: 'center', gap: 10, minHeight: 44, paddingHorizontal: 8 },
  benOneTitle: { color: dark ? '#F6E7EE' : '#4A1F35', fontSize: 15, fontWeight: '800' },
  benOneSub: { color: colors.textDim, fontSize: 12, lineHeight: 15 },
  benGo: { borderRadius: 999, paddingHorizontal: 14, paddingVertical: 7 },
  benWait: { flexDirection: 'row', alignItems: 'center', gap: 4, borderRadius: 999, paddingHorizontal: 10, paddingVertical: 6, backgroundColor: dark ? 'rgba(246,189,96,0.16)' : 'rgba(246,189,96,0.28)' },
  gameCard: { marginHorizontal: 16, backgroundColor: colors.card, borderRadius: 16, padding: 12, gap: 10, borderWidth: 1, borderColor: 'rgba(246,189,96,0.35)', ...(dark ? {} : { boxShadow: lift.boxShadow }) },
  gameHead: { flexDirection: 'row', alignItems: 'center', gap: 10 },
  gameRow: { flexDirection: 'row', gap: 8 },
  gameTile: { flex: 1, alignItems: 'center', gap: 4, backgroundColor: colors.cardAlt, borderRadius: 12, paddingVertical: 8, paddingHorizontal: 2 },
  gameIcon: { width: 40, height: 40, borderRadius: 10 },
  roomCta: { flexDirection: 'row', alignItems: 'center', gap: 10, marginHorizontal: 16, backgroundColor: colors.card, borderRadius: 16, padding: 14, borderWidth: 1, borderColor: 'rgba(56,189,248,0.4)', ...(dark ? {} : { boxShadow: lift.boxShadow }) },
  // Compact rows (owners, 25 Nov 2026: "daha derli toplu olsun"): about 46 high.
  menuRow: { flexDirection: 'row', alignItems: 'center', gap: 12, paddingVertical: 10 },
  sep: { borderTopWidth: StyleSheet.hairlineWidth, borderTopColor: colors.border },
  menuLabel: { flex: 1, color: colors.text, fontSize: 15 },
  logout: { flexDirection: 'row', alignItems: 'center', justifyContent: 'center', gap: 6, padding: 14 },
}));
