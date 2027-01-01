import Ionicons from '@expo/vector-icons/Ionicons';
import { LinearGradient } from 'expo-linear-gradient';
import { useLocalSearchParams, useNavigation } from 'expo-router';
import { router } from '@/lib/router';
import { memo, useEffect, useState } from 'react';
import { Image, Pressable, ScrollView, StyleSheet, View, useWindowDimensions } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';

import { Text } from '@/components/text';
import { TopSearch } from '@/components/top-search';
import { ActionSheet } from '@/components/ActionSheet';
import { Art, type ArtName } from '@/components/Art';
import { FloatIcon } from '@/components/fx/float';
import { SCENES } from '@/components/fx/scenes';
import { Backdrop, DepthCard, EdgeLight, Glass, Gloss, PressableScale, Shine, StillRow, glow } from '@/components/fx/surface';
import { LuxeFace, luxeMinWidth, useLuxeRound } from '@/components/luxe-face';
import { icon3dSource } from '@/components/Icon3D';
import { SimilarityChip } from '@/components/similarity';
import { Avatar, Button } from '@/components/ui';
import { roomIdText } from '@/data/catalog';
import { coverFrameAt, rowFrameAt } from '@/data/room-level-values';
import { lookup } from '@/lib/api';
import type { Lookup } from '@/lib/public-no';
import { ROOMS, USERS, userById, type Room, type User } from '@/data/mock';
import {
  COUNTRIES,
  ROOM_BANNER,
  ROOM_TABS,
  countryArt,
  isMemberRoom,
  matchesTab,
  popularScore,
  roomAnnouncement,
  roomBadge,
  roomCountry,
  roomTagLabel,
  rowExtra,
  type CountryId,
  type RoomTab,
} from '@/data/rooms-ui';
import { RoomBanners } from '@/components/room-banners';
import { showAlert } from '@/lib/alert';
import { closestRooms, type RoomMatch } from '@/lib/closest';
import { similarity } from '@/lib/similarity';
import { useApp } from '@/store';
import { isLockedRoom, liveMode, message as errorText, oneOnOneOpen, reloadServerRooms, rememberUser, toLocal, useServerRooms, useServerRoomsState } from '@/lib/live';
import { useLiveCatalog } from '@/lib/live/catalog-live';
import { setRoomFollow, useFollowedRooms } from '@/lib/live/room-follow';
import { openStaffRoom, useJoinedRooms, useManagedRooms } from '@/lib/live/room-social';
import { openEvents } from '@/components/events/open';
import { myRoomMark, myRoomRows, type MyRoomRow } from '@/lib/room-follow';
import { tasksDot } from '@/lib/task-center';
import { TAB_BAR_HEIGHT, ThemeScope, fonts, makeStyles, useTheme } from '@/theme';
import { inTone } from '@/lib/tone';
import { SteadyList } from '@/components/steady-list';
import { Photo } from '@/components/photo';
import { RoomCoverPhoto } from '@/components/room-cover';
import { CoverFrameArt, FRAME_GLOW, RowFrameArt } from '@/components/room-frames';
import { RoomCardSkeleton, Skeletons } from '@/components/fx/skeleton';
import { shown } from '@/lib/i18n';

type MainTab = 'mine' | 'rec';
type MineTab = 'recent' | 'joined' | 'following';
const roomKey = (r: Room) => r.id;
const MINE_TABS: { key: MineTab; label: string }[] = [
  { key: 'recent', label: 'Son Ziyaretler' },
  { key: 'joined', label: 'Katıl' },
  { key: 'following', label: 'Takip Et' },
];

export default function RoomsScreen() {
  const { coins, checkedInToday, notifications, following, recentRooms, blocked, me, myRoom, agencyId, familyId } = useApp();
  const [main, setMain] = useState<MainTab>('rec');
  const [mineTab, setMineTab] = useState<MineTab>('recent');
  const [cat, setCat] = useState<RoomTab>('Popüler');
  const [country, setCountry] = useState<CountryId>('ALL');
  const [sheet, setSheet] = useState<'country' | null>(null);
  // A notice's link (an event's review result or reminder: '/?etkinlik=12') or a shared one (similarclub://?etkinlik=12,
  // lib/events eventPath) opens that event in Etkinlik Merkezi, which shows its state now (removed, ended…). The mark is
  // taken off once used: this tab stays mounted, so the same link again (a second notice about the same event) would
  // find it unchanged and open nothing. Taken off through this screen's own navigation, which also works for a link
  // that starts the app (router.setParams needs the navigators' first effects to have run).
  const { etkinlik } = useLocalSearchParams<{ etkinlik?: string }>();
  const navigation = useNavigation<{ setParams: (params: { etkinlik?: string }) => void }>();
  useEffect(() => {
    if (!etkinlik) return;
    if (/^\d{1,12}$/.test(etkinlik)) openEvents({ id: Number(etkinlik), tab: 'mine' });
    navigation.setParams({ etkinlik: undefined });
  }, [etkinlik, navigation]);
  const [searchOpen, setSearchOpen] = useState(false);
  const [headerH, setHeaderH] = useState(64);
  const insets = useSafeAreaInsets();
  const { colors, tone } = useTheme();
  const luxeRound = useLuxeRound();
  const styles = useStyles();

  // Live mode (test APK): only the rooms real people opened on our server; the demo rooms and people stay out.
  const live = liveMode();
  const serverRooms = useServerRooms();
  const roomsState = useServerRoomsState();
  // Live: Odalarım › Katıl and the calendar from the server (server/api/room-social.mjs); null until read.
  const joinedLive = useJoinedRooms();
  // Live: the rooms I'm staff of, also while they rest with nobody in (owners, 17 Dec 2026); one tap opens one.
  const staffLive = useManagedRooms();
  // The rooms I follow (live: the server's, open or closed; the demo: the sample rooms I followed).
  const followedRooms = useFollowedRooms();
  const visible = (live ? serverRooms : ROOMS).filter((r) => !blocked.has(r.hostId));
  // The home screen leads with the open room whose host has the most in common with you (lib/closest); a
  // password room is never offered there.
  const closest = closestRooms(me, visible.filter((r) => !isLockedRoom(r.id)), userById, { following, recent: recentRooms, blocked })[0];
  // Live: my own open room on the server ("Odam").
  const myLive = live ? serverRooms.find((r) => r.hostId === 'me') : undefined;

  const ranked = live && visible.some((r) => r.rankScore !== undefined);
  const recRooms = visible
    .filter((r) => matchesTab(r, cat) && (country === 'ALL' || roomCountry(r.id) === country))
    // Popüler: the server's Dinamik oda sıralaması (pinned rooms, then the score) when it sends one, as it comes;
    // otherwise the week's TOP and the people. The other tabs: the people.
    .sort((a, b) => (cat === 'Popüler' ? (ranked ? 0 : popularScore(b) - popularScore(a)) : b.listeners - a.listeners));

  // Odalarım › Katıl: the rooms I'm a member of and the rooms I follow as one list (lib/room-follow): open ones
  // first with their people count, a followed room that is closed after them, marked as closed.
  const myRows = myRoomRows(live ? (joinedLive ?? []) : visible.filter((r) => isMemberRoom(r.id, agencyId, familyId)), followedRooms ?? [], live ? (staffLive ?? []) : []).filter((x) => !blocked.has(x.room.hostId));
  const myRowOf = new Map(myRows.map((x) => [x.room.id, x]));
  const mineRooms =
    mineTab === 'recent'
      ? recentRooms.map((id) => visible.find((r) => r.id === id)).filter((r): r is Room => !!r)
      : mineTab === 'joined'
        ? myRows.map((x) => x.room)
        : visible.filter((r) => following.has(r.hostId));

  // "Benzerlerin": people online right now, the closest matches first.
  const similarPeople = (live ? [] : USERS).filter((u) => u.online && !blocked.has(u.id) && u.id !== 'me')
    .map((u) => ({ u, score: similarity(me, u).score }))
    .sort((a, b) => b.score - a.score)
    .slice(0, 10);
  const unreadNotices = notifications.filter((n) => !n.read).length;

  const emptyText =
    main === 'rec'
      ? live
        ? roomsState === 'loading'
          ? 'Odalar yükleniyor…'
          : visible.length
            ? 'Bu kategoride şu an açık oda yok.'
            : 'Şu an açık oda yok. Sağ alttaki + ile ilk odayı sen aç.'
        : 'Bu kategoride şu an açık oda yok.'
      : mineTab === 'recent'
        ? 'Henüz bir odaya girmedin.'
        : mineTab === 'joined'
          ? 'Üye olduğun ya da takip ettiğin oda yok.'
          : 'Takip ettiğin kimse şu an oda açmamış.';

  // Only the narrowest phones need the header's icons this close; the others keep a wider target for each finger.
  const tightHeader = useWindowDimensions().width < 360;
  const iconSlop = tightHeader ? HEADER_ICON_SLOP_TIGHT : HEADER_ICON_SLOP;
  const header = (
    <Glass style={[styles.headerBar, { paddingTop: insets.top }]}>
      <View style={styles.header} onLayout={(e) => setHeaderH(e.nativeEvent.layout.height + insets.top)}>
        {/* A compact segment instead of two oversized tab titles; the screen's identity is the match card below. */}
        <View style={styles.segment} accessibilityRole="tablist">
          {(
            [
              ['rec', 'Sana yakın'],
              ['mine', 'Odalarım'],
            ] as const
          ).map(([key, label]) => (
            <Pressable key={key} onPress={() => setMain(key)} hitSlop={4} style={[styles.segItem, main === key && styles.segItemOn]} accessibilityRole="tab" aria-selected={main === key}>
              <Text style={[styles.segText, main === key && styles.segTextOn]} numberOfLines={1} adjustsFontSizeToFit minimumFontScale={0.85}>
                {label}
              </Text>
            </Pressable>
          ))}
        </View>
        <View style={[styles.headerIcons, tightHeader && { gap: 8 }]}>
          <Pressable onPress={() => router.push('/siralama')} hitSlop={iconSlop} accessibilityLabel="Sıralama">
            <Ionicons name="trophy-outline" size={21} color={colors.gold} />
          </Pressable>
          {/* Etkinlik Merkezi (components/events): every approved event, my room's and my places. */}
          <Pressable onPress={() => openEvents()} hitSlop={iconSlop} accessibilityLabel="Etkinlikler">
            <Ionicons name="calendar-outline" size={21} color={colors.text} />
          </Pressable>
          <Pressable onPress={() => setSearchOpen(true)} hitSlop={iconSlop} accessibilityLabel="Oda ara">
            <Ionicons name="search" size={22} color={colors.text} />
          </Pressable>
          <Pressable onPress={() => router.push('/bildirimler')} hitSlop={iconSlop} accessibilityLabel="Bildirimler">
            <Ionicons name="notifications" size={22} color={colors.text} />
            {unreadNotices > 0 && <View style={styles.dot} />}
          </Pressable>
        </View>
      </View>
    </Glass>
  );

  return (
    <View style={{ flex: 1, backgroundColor: colors.bg }}>
      <Backdrop scene={SCENES.home} />
      <SteadyList
        data={main === 'rec' ? recRooms : mineRooms}
        // Two screens ahead and behind are plenty; the default keeps ten each way drawn.
        windowSize={7}
        keyExtractor={roomKey}
        rowGuess={110}
        rowGap={8}
        contentContainerStyle={{ gap: 8, paddingTop: headerH + 8, paddingBottom: TAB_BAR_HEIGHT + insets.bottom + 96 }}
        scrollIndicatorInsets={{ top: headerH }}
        ListHeaderComponent={
          main === 'rec' ? (
            <View style={{ gap: 14, paddingBottom: 4 }}>
              <RoomBanners />
              {closest && <ClosestRoomCard match={closest} />}
              <QuickStrip coins={coins} checkedInToday={checkedInToday} />
              {similarPeople.length > 0 && <SimilarPeople people={similarPeople} rooms={visible} />}
              <CategoryBar cat={cat} onCat={setCat} countryArt={country === 'ALL' ? null : countryArt(country)} onCountry={() => setSheet('country')} />
            </View>
          ) : (
            <View style={{ gap: 14, paddingBottom: 4 }}>
              {live ? (
                // Live: my room as the server has it, or the way to open one (the create sheet at /oda/yeni).
                <MyRoomCard
                  title={myLive?.title ?? 'Odanı aç'}
                  announcement={myLive ? (myLive.announcement ?? '') : 'Hemen aç, arkadaşlarını çağır.'}
                  cover=""
                  locked={!!myLive && isLockedRoom(myLive.id)}
                  avatar={me.avatar}
                  listeners={myLive?.listeners ?? 0}
                  level={myLive ? (myLive.level ?? 1) : undefined}
                />
              ) : (
                <MyRoomCard title={myRoom.title} announcement={myRoom.announcement} cover={myRoom.cover} locked={myRoom.locked} avatar={me.avatar} />
              )}
              <View style={styles.subTabs}>
                {MINE_TABS.map((t) => (
                  <Pressable key={t.key} onPress={() => setMineTab(t.key)} hitSlop={6} style={{ alignItems: 'center' }}>
                    <Text style={[styles.subTab, mineTab === t.key && styles.subTabActive]}>{t.label}</Text>
                    <View style={[styles.underlineSm, mineTab !== t.key && { opacity: 0 }]} />
                  </Pressable>
                ))}
              </View>
            </View>
          )
        }
        ListEmptyComponent={
          live && roomsState === 'loading' && main === 'rec' ? (
            <Skeletons count={4}>
              <RoomCardSkeleton />
            </Skeletons>
          ) : live && roomsState === 'failed' ? (
            <View style={styles.errorBox}>
              <Text style={styles.errorTitle}>Bağlantı kurulamadı</Text>
              <Text style={styles.errorText}>Odalar şu an yüklenemedi. İnternetini kontrol edip tekrar dene.</Text>
              <Button title="Tekrar dene" icon="refresh" small variant="tonal" onPress={reloadServerRooms} />
            </View>
          ) : main === 'mine' && recRooms.length > 0 ? (
            // Nothing of mine yet: a short line, then a few open rooms, so the page isn't left empty.
            <View style={{ gap: 12 }}>
              <Text style={[styles.empty, { paddingVertical: 12 }]}>{emptyText}</Text>
              <Text style={styles.section}>Şu an popüler</Text>
              {recRooms.slice(0, 4).map((r) => (
                <RoomRow key={r.id} room={r} match={similarity(me, userById(r.hostId)).score} />
              ))}
            </View>
          ) : (
            <Text style={styles.empty}>{emptyText}</Text>
          )
        }
        ListFooterComponent={main === 'mine' ? <PromoBanner /> : undefined}
        renderItem={({ item }) => <RoomRow room={item} match={similarity(me, userById(item.hostId)).score} mine={main === 'mine' && mineTab === 'joined' ? myRowOf.get(item.id) : undefined} />}
      />

      {/* Glass blurs what is already drawn beneath it, so the header comes after the list. */}
      {header}

      <View style={[styles.fab, { bottom: TAB_BAR_HEIGHT + insets.bottom + 18 }]}>
        <PressableScale to={0.9} onPress={() => router.push('/oda/yeni')} accessibilityLabel="Oda oluştur">
          <View style={[styles.fabInner, glow(inTone(tone, 'rgba(255,95,162,0.5)'), 14, 4)]}>
            <Image source={luxeRound} style={[StyleSheet.absoluteFill, { width: '100%', height: '100%' }]} resizeMode="contain" accessibilityIgnoresInvertColors />
            <Ionicons name="add" size={30} color="#fff" />
          </View>
        </PressableScale>
      </View>

      <ActionSheet
        visible={sheet === 'country'}
        title="Ülke seç"
        options={COUNTRIES.map((c) => ({ label: `${c.flag} ${shown(c.name)}${c.id === country ? '  ✓' : ''}`, onPress: () => setCountry(c.id) }))}
        onClose={() => setSheet(null)}
      />
      <RoomSearch visible={searchOpen} rooms={visible} onClose={() => setSearchOpen(false)} />
    </View>
  );
}

/** A demo room with its own password, or a live room that asks for one on the server. */
const locked = (r: Room) => !!r.password || isLockedRoom(r.id);

const WHY_ICON: Record<RoomMatch['why'], keyof typeof Ionicons.glyphMap> = { person: 'person', time: 'time', sparkles: 'sparkles', location: 'location', flame: 'flame' };

/** The screen's lead: the open room whose host has the most in common with you, and why (lib/closest). */
function ClosestRoomCard({ match }: { match: RoomMatch }) {
  const { room, host, score, reason, why } = match;
  const { colors, semantic } = useTheme();
  const styles = useStyles();
  return (
    <PressableScale style={{ marginHorizontal: 16 }} to={0.98} onPress={() => router.push(`/oda/${room.id}`)} accessibilityRole="button" accessibilityLabel={`Sana en yakın oda: ${room.title}, yüzde ${score} benzer. ${reason}. Katıl`}>
      <DepthCard style={[styles.hero, glow('rgba(255,95,162,0.22)', 24, 8)]}>
        <View style={styles.heroCover}>
          <RoomCoverPhoto room={room} style={styles.heroImg} />
          <LinearGradient colors={['rgba(22,14,18,0.1)', 'rgba(22,14,18,0.25)', 'rgba(22,14,18,0.92)']} style={StyleSheet.absoluteFill} />
          <View style={styles.heroKicker}>
            <Ionicons name="compass" size={12} color={semantic.action} />
            <Text style={styles.heroKickerText}>SANA EN YAKIN ODA</Text>
          </View>
          <View style={styles.heroScore}>
            <Text style={styles.heroPct}>%{score}</Text>
            <Text style={styles.heroPctCap}>benzer</Text>
          </View>
          <View style={[styles.liveBadge, { left: 12, bottom: 12 }]}>
            <View style={styles.liveDot} />
            <Text style={styles.liveText}>{room.listeners.toLocaleString('tr-TR')}</Text>
          </View>
        </View>
        <View style={styles.heroBody}>
          <View style={styles.heroHost}>
            <Avatar uri={host.avatar} name={host.name} size={44} />
          </View>
          <View style={{ flex: 1, gap: 3 }}>
            <Text style={styles.heroTitle} numberOfLines={2}>
              {room.title}
            </Text>
            <View style={{ flexDirection: 'row', alignItems: 'center', gap: 4 }}>
              <Ionicons name={WHY_ICON[why]} size={12} color={why === 'person' ? colors.pink : why === 'flame' ? colors.gold : colors.primaryText} />
              <Text style={[styles.suggestWhy, { flexShrink: 1 }]} numberOfLines={1}>
                {host.name} · {reason}
              </Text>
            </View>
          </View>
          <View style={styles.heroJoin}>
            <LuxeFace name="hero" h={JOIN_HEIGHT} />
            <Text style={styles.heroJoinText}>Katıl</Text>
          </View>
        </View>
        <Shine radius={18} every={8000} />
      </DepthCard>
    </PressableScale>
  );
}

// Shortcuts as pastel tiles that fill the row edge to edge (the owners' design, 25 Nov 2026): each its own soft colour,
// the picture, the label and a short bar of the tile's colour under it.
const SHELF_ART = {
  coins: require('../../../assets/home/kisayol/odalar-jeton.webp'),
  match: require('../../../assets/home/kisayol/odalar-tanis.webp'),
  tasks: require('../../../assets/home/kisayol/odalar-gorev.webp'),
};
/** Each tile's two background tones, edge and bar (the design's cream, pink, coral and lilac). */
const SHELF_TONE: Record<keyof typeof SHELF_ART, { bg: [string, string]; edge: string; bar: string; ink: string }> = {
  coins: { bg: ['#FBF2E3', '#F4DDC2'], edge: '#EED3AC', bar: '#DDB57F', ink: '#4A2F10' },
  match: { bg: ['#FBD9E6', '#F3B6CE'], edge: '#EFB0C8', bar: '#E5517E', ink: '#33182A' },
  tasks: { bg: ['#ECE6F9', '#DACFF3'], edge: '#CDBFEF', bar: '#9A7BDD', ink: '#1F2340' },
};
function QuickStrip({ coins, checkedInToday }: { coins: number; checkedInToday: boolean }) {
  const styles = useStyles();
  const items: { key: keyof typeof SHELF_ART; label: string; a11y?: string; onPress: () => void; dot?: boolean }[] = [
    { key: 'coins', label: coins.toLocaleString('tr-TR'), a11y: 'Cüzdan', onPress: () => router.push('/cuzdan') },
    ...(oneOnOneOpen() ? [{ key: 'match' as const, label: 'Hemen Tanış', onPress: () => router.push('/eslesme') }] : []),
    // Live: no check-in to claim yet (no server reward), so no dot calling for one (lib/task-center).
    { key: 'tasks', label: 'Görevler', onPress: () => router.push('/gorevler'), dot: tasksDot(liveMode(), checkedInToday) },
  ];
  return (
    <View style={styles.shelf}>
      {items.map((it, i) => {
        const t = SHELF_TONE[it.key];
        return (
          <View key={it.key} style={{ flex: 1 }}>
            <PressableScale style={[styles.shelfItem, { borderColor: t.edge }]} onPress={it.onPress} accessibilityLabel={it.a11y ?? it.label}>
              <LinearGradient colors={t.bg} start={{ x: 0, y: 0 }} end={{ x: 1, y: 1 }} style={StyleSheet.absoluteFill} />
              <View>
                <FloatIcon source={SHELF_ART[it.key]} size={46} hue={t.bar} bob delay={i * 280} />
                {it.dot && <View style={[styles.dot, { top: 0, right: 0 }]} />}
              </View>
              <Text style={[styles.shelfText, { color: t.ink }]} numberOfLines={1} adjustsFontSizeToFit minimumFontScale={0.72}>
                {it.label}
              </Text>
              <View style={[styles.shelfBar, { backgroundColor: t.bar }]} />
            </PressableScale>
          </View>
        );
      })}
    </View>
  );
}

function CategoryBar({ cat, onCat, countryArt: flag, onCountry }: { cat: RoomTab; onCat: (c: RoomTab) => void; countryArt: ArtName | null; onCountry: () => void }) {
  const { colors, gradientDeep, dark } = useTheme();
  const styles = useStyles();
  return (
    <View style={styles.catBar}>
      {/* The strip ends cleanly at its own edge: no shade over it, which on a bright photo read as a dark box. */}
      <View style={{ flex: 1, overflow: 'hidden' }}>
        <ScrollView horizontal showsHorizontalScrollIndicator={false} contentContainerStyle={{ gap: 20, paddingLeft: 16, paddingRight: 16, alignItems: 'flex-end' }}>
          {ROOM_TABS.map((c) => (
            <Pressable key={c} onPress={() => onCat(c)} style={{ alignItems: 'center' }}>
              <Text style={[styles.catText, c === cat && styles.catTextActive]}>{shown(c)}</Text>
              <View style={[styles.underlineSm, c !== cat && { opacity: 0 }]} />
            </Pressable>
          ))}
        </ScrollView>
      </View>
      <Pressable onPress={() => router.push('/aile')} hitSlop={6} accessibilityLabel="Aile kur / katıl">
        <LinearGradient colors={gradientDeep} style={styles.catIcon}>
          <Ionicons name="people" size={18} color="#fff" />
          <View style={styles.plusBadge}>
            <Ionicons name="add" size={10} color={colors.primaryText} />
          </View>
        </LinearGradient>
      </Pressable>
      <Pressable onPress={onCountry} hitSlop={6} accessibilityLabel="Ülke seç" style={{ marginRight: 16 }}>
        <View style={[styles.catIcon, { backgroundColor: colors.cardAlt }]}>
          {flag ? <Art name={flag} size={22} /> : <Ionicons name="globe" size={20} color={dark ? '#38BDF8' : '#0284C7'} />}
        </View>
      </Pressable>
    </View>
  );
}

/** "Benzerlerin": people online now, closest match first, each with how close they are (%). */
function SimilarPeople({ people, rooms }: { people: { u: User; score: number }[]; rooms: Room[] }) {
  const { semantic } = useTheme();
  const styles = useStyles();
  if (people.length === 0) return null;
  return (
    <View style={{ gap: 10 }}>
      <View style={styles.sectionRow}>
        <Text style={[styles.section, { paddingHorizontal: 0 }]}>Benzerlerin</Text>
        <Text style={styles.sectionHint}>şu an çevrimiçi</Text>
      </View>
      <ScrollView horizontal showsHorizontalScrollIndicator={false} style={styles.glowRoom} contentContainerStyle={[{ gap: 14, paddingHorizontal: 16 }, styles.glowRoomInner]}>
        {people.map(({ u, score }) => {
          const hosted = rooms.find((r) => r.hostId === u.id);
          return (
            <PressableScale
              key={u.id}
              style={styles.person}
              onPress={() => router.push(hosted ? `/oda/${hosted.id}` : `/kullanici/${u.id}`)}
              accessibilityLabel={`${u.name}, yüzde ${score} benzer${hosted ? ', odasına git' : ', profili aç'}`}
            >
              <View style={styles.personAvatar}>
                <Avatar uri={u.avatar} name={u.name} size={54} />
                {hosted && (
                  <View style={styles.personLive}>
                    <Ionicons name="mic" size={9} color={semantic.liveInk} />
                  </View>
                )}
              </View>
              <Text style={styles.hostName} numberOfLines={1}>
                {u.name}
              </Text>
              <Text style={[styles.personPct, score >= 70 && { color: semantic.actionText }]}>%{score}</Text>
            </PressableScale>
          );
        })}
      </ScrollView>
    </View>
  );
}

/** A room's level on its card (owners, 29 Nov 2026: "oda listesinde oda lvl görünsün"), like the room's own header. */
function LevelPill({ level }: { level: number }) {
  const styles = useStyles();
  return (
    <View style={styles.lvPill} accessibilityLabel={`Oda seviyesi ${level}`}>
      <Text style={styles.lvText} numberOfLines={1} maxFontSizeMultiplier={1}>
        Lv.{level}
      </Text>
    </View>
  );
}

function MyRoomCard({ title, announcement, cover, locked, avatar, listeners = 0, level }: { title: string; announcement: string; cover: string; locked: boolean; avatar: string; listeners?: number; /** My open room's level (none: no room yet). */ level?: number }) {
  const { colors, semantic, dark } = useTheme();
  const styles = useStyles();
  return (
    <Pressable style={{ marginHorizontal: 16 }} onPress={() => router.push('/oda/yeni')}>
      <LinearGradient colors={[dark ? '#3D1428' : '#FCE4EE', colors.card]} start={{ x: 0, y: 0 }} end={{ x: 1, y: 1 }} style={styles.myRoom}>
        <Photo uri={cover || avatar} kind="cover" style={styles.myCover} />
        <View style={{ flex: 1, gap: 6 }}>
          <View style={styles.titleRow}>
            <Art name="ulke-turkiye" size={18} />
            {level !== undefined && <LevelPill level={level} />}
            {locked && <Ionicons name="lock-closed" size={13} color={colors.gold} />}
            <Text style={[styles.roomTitle, { fontSize: 17 }]} numberOfLines={1}>
              {title || 'Odam'}
            </Text>
          </View>
          <View style={styles.titleRow}>
            <View style={styles.odamChip}>
              <Text style={styles.odamText}>Odam</Text>
            </View>
            <Text style={[styles.announce, { flex: 1 }]} numberOfLines={1}>
              {announcement || 'Similar yolculuğuna başla!'}
            </Text>
          </View>
          <View style={[styles.listeners, { alignSelf: 'flex-end', marginTop: 8 }]}>
            <Ionicons name="stats-chart" size={13} color={semantic.actionText} />
            <Text style={styles.listenerText}>{listeners.toLocaleString('tr-TR')}</Text>
          </View>
        </View>
      </LinearGradient>
    </Pressable>
  );
}

function PromoBanner() {
  const styles = useStyles();
  return (
    <Pressable style={{ marginHorizontal: 16, marginTop: 4 }} onPress={() => router.push('/seviye')}>
      <LinearGradient colors={ROOM_BANNER.colors} start={{ x: 0, y: 0 }} end={{ x: 1, y: 1 }} style={styles.banner}>
        <View style={{ flex: 1, gap: 4 }}>
          <Text style={styles.bannerTitle}>{ROOM_BANNER.title}</Text>
          <Text style={styles.bannerSub}>{ROOM_BANNER.sub}</Text>
        </View>
        <FloatIcon source={icon3dSource('mic')} size={64} hue="#7DD3FC" bob />
      </LinearGradient>
    </Pressable>
  );
}

/** The week's top three rooms (owners, 11 Dec 2026): night gold, silver and bronze cards; the rest stay plain. */
const TOP_LOOK = {
  1: { bg: ['#4A3510', '#241A3D'], edge: 'rgba(246,189,96,0.35)', glow: 'rgba(246,189,96,0.18)', hint: 'Haftanın 1. odası', medal: '🥇' },
  2: { bg: ['#323A48', '#1B2030'], edge: 'rgba(203,213,225,0.35)', glow: 'rgba(203,213,225,0.16)', hint: 'Haftanın 2. odası', medal: '🥈' },
  3: { bg: ['#4A2A16', '#2A1A24'], edge: 'rgba(217,140,86,0.35)', glow: 'rgba(217,140,86,0.16)', hint: 'Haftanın 3. odası', medal: '🥉' },
} as const;
/** The light theme's top three (owners, 12 Dec 2026: the dark ones read alike and heavy on pink): soft cream gold,
 *  pearl lilac silver and peach bronze, each with its own rim; what sits on them stays in the light scheme. */
const TOP_LOOK_LIGHT = {
  1: { bg: ['#FFF6E0', '#FFE6B0'], edge: '#E9B95A', glow: 'rgba(233,185,90,0.30)' },
  2: { bg: ['#F6F5FC', '#E2E1F1'], edge: '#B9B6D3', glow: 'rgba(160,156,200,0.28)' },
  3: { bg: ['#FFF0E8', '#FBD3C1'], edge: '#D99A7A', glow: 'rgba(217,154,122,0.30)' },
} as const;

const RoomRow = memo(function RoomRow({
  room,
  match,
  mine,
}: {
  room: Room;
  /** How close the host is to you (lib/similarity). */
  match: number;
  /** Odalarım › Katıl: why the room is listed (member, followed) and whether it is closed now. */
  mine?: MyRoomRow;
}) {
  const styles = useStyles();
  const { dark } = useTheme();
  const x = rowExtra(room);
  const closed = !!mine?.closed;
  // The levels' frames come with the live catalog: drawn again when it changes.
  useLiveCatalog();
  const frame = closed ? null : rowFrameAt(room.level ?? 1);
  // The week's first three keep a lit card each (gold, silver, bronze); no rank badges on the other rows.
  const rank = !closed && (x.top === 1 || x.top === 2 || x.top === 3) ? x.top : null;
  const top = rank ? { ...TOP_LOOK[rank], ...(dark ? {} : TOP_LOOK_LIGHT[rank]) } : null;
  const content = <RoomRowBody room={room} match={match} pk={x.pk && !closed} mark={mine ? myRoomMark(mine) : undefined} closed={closed} medal={top?.medal} />;
  // A resting room I'm staff of opens with this one tap (as its owner's room) and I go in; a closed room I'm not
  // staff of can't be entered: the row says so, and is where its follow can be taken back.
  const staffOpen = closed && !!mine?.staff;
  const open = () =>
    staffOpen
      ? mine?.canOpen
        ? void openStaffRoom(room.id).then(
            (went) => went && router.push(`/oda/${room.id}`),
            (e) => showAlert('Oda açılamadı', errorText(e)),
          )
        : showAlert('Oda şu an açılamaz', mine?.why ?? 'Bu oda şu an açılamaz.')
      : closed
      ? showAlert('Oda şu an kapalı', `"${room.title}" odası açıldığında sana haber veririz.`, [
          { text: 'Takibi bırak', style: 'destructive', onPress: () => void setRoomFollow(room.id, false).catch((e) => showAlert('Takip bırakılamadı', errorText(e))) },
          { text: 'Tamam', style: 'cancel' },
        ])
      : router.push(`/oda/${room.id}`);
  return (
    <PressableScale
      style={[{ marginHorizontal: 16 }, closed && { opacity: staffOpen && mine?.canOpen ? 0.85 : 0.6 }]}
      to={0.98}
      onPress={open}
      accessibilityHint={staffOpen && mine?.canOpen ? 'Oda kapalı; dokununca açılır ve girersin' : closed ? 'Oda kapalı' : top ? top.hint : undefined}>
      {top ? (
        <DepthCard tint={top.bg} style={[styles.roomCard, { borderColor: top.edge }, glow(top.glow, 22, 6)]}>
          {/* Dark theme: night cards, read in the dark scheme. Light theme: soft tints, the light scheme as is. */}
          {dark ? <ThemeScope scheme="dark">{content}</ThemeScope> : content}
          <Shine delay={900} every={6400} />
        </DepthCard>
      ) : (
        <StillRow>
          <DepthCard style={styles.roomCard}>{content}</DepthCard>
        </StillRow>
      )}
      {frame && <RowFrameArt frame={frame} />}
    </PressableScale>
  );
});

function RoomRowBody({
  room,
  match,
  pk,
  mark,
  closed,
  medal,
}: {
  room: Room;
  match: number;
  pk?: boolean;
  /** Odalarım › Katıl: "Üye" or "Takipte". */
  mark?: string;
  closed?: boolean;
  /** The week's top three: its medal on the cover's corner. */
  medal?: string;
}) {
  const { colors } = useTheme();
  const styles = useStyles();
  const badge = roomBadge(room);
  const frame = closed ? null : coverFrameAt(room.level ?? 1);
  return (
    <>
      <View style={[styles.coverFrame, frame && { boxShadow: `0 0 10px ${FRAME_GLOW[frame]}` }]}>
        <RoomCoverPhoto room={room} style={styles.cover}>
          <Photo uri={room.cover} kind="cover" seed={room.id} style={styles.cover} />
        </RoomCoverPhoto>
        <EdgeLight inset={8} strength={0.4} />
        {frame && <CoverFrameArt frame={frame} size={ROW_COVER} />}
        {medal && (
          <Text style={styles.medal} accessibilityElementsHidden>
            {medal}
          </Text>
        )}
        {/* The live count rides on the cover like the hero and suggestion cards, so the chip row never overflows. */}
        {closed ? (
          <View style={styles.liveBadge} accessibilityLabel="Oda kapalı">
            <Ionicons name="moon" size={10} color="#fff" />
            <Text style={styles.liveText}>Kapalı</Text>
          </View>
        ) : (
          <View style={styles.liveBadge} accessibilityLabel={`${room.listeners} kişi dinliyor`}>
            <View style={styles.liveDot} />
            <Text style={styles.liveText}>{room.listeners.toLocaleString('tr-TR')}</Text>
          </View>
        )}
      </View>
      <View style={{ flex: 1, gap: 5, justifyContent: 'center' }}>
        <View style={styles.titleRow}>
          <Art name={countryArt(roomCountry(room.id))} size={18} />
          <LevelPill level={room.level ?? 1} />
          {locked(room) && <Ionicons name="lock-closed" size={13} color={colors.gold} accessibilityLabel="Şifreli oda" />}
          <Text style={styles.roomTitle} numberOfLines={1}>
            {room.title}
          </Text>
        </View>
        <Text style={styles.announce} numberOfLines={1}>
          {roomAnnouncement(room)}
        </Text>
        <View style={styles.chipRow}>
          {/* Odalarım › Katıl: why the room is listed takes the badge's place, so the row never overflows. */}
          {mark && (
            <View style={styles.tagChip}>
              <Text style={styles.tagText}>{mark}</Text>
            </View>
          )}
          {badge && !mark && (
            <LinearGradient colors={badge.colors} start={{ x: 0, y: 0 }} end={{ x: 1, y: 0 }} style={styles.badgeChip}>
              <Gloss strength={0.3} />
              {badge.icon ? <Ionicons name={badge.icon} size={11} color="#fff" /> : <Text style={{ fontSize: 11 }}>{badge.emoji}</Text>}
              <Text style={styles.badgeText} numberOfLines={1}>
                {badge.label}
              </Text>
            </LinearGradient>
          )}
          <SimilarityChip score={match} />
          {!badge && !mark && (
            <View style={styles.tagChip}>
              <Text style={styles.tagText}>{roomTagLabel(room)}</Text>
            </View>
          )}
          {pk && (
            <LinearGradient colors={['#FF6576', '#C2306E']} start={{ x: 0, y: 0 }} end={{ x: 1, y: 0 }} style={styles.pkPill}>
              <Gloss strength={0.35} />
              <Text style={styles.pkText}>PK</Text>
            </LinearGradient>
          )}
        </View>
      </View>
    </>
  );
}

function RoomSearch({ visible, rooms, onClose }: { visible: boolean; rooms: Room[]; onClose: () => void }) {
  const { colors, semantic } = useTheme();
  const styles = useStyles();
  const [q, setQ] = useState('');
  const close = () => {
    setQ('');
    onClose();
  };
  const needle = q.trim().toLocaleLowerCase('tr-TR');
  // A room's ID is its owner's 8-digit number: typed with spaces ("1234 5678…") it still matches.
  const digits = needle.replace(/[\s-]/g, '');
  const results = (
    needle
      ? rooms.filter((r) => r.title.toLocaleLowerCase('tr-TR').includes(needle) || (/^\d+$/.test(digits) && roomIdText(r).includes(digits)) || r.id === needle)
      : rooms
  )
    .slice()
    .sort((a, b) => b.listeners - a.listeners);
  // A number the list here doesn't have: the server knows everyone's (a room's ID is its owner's own number; an older
  // app's room ID and a special ID too, server/api/public-no.mjs): who it is, and their room if it is open.
  const askServer = liveMode() && /^\d{3,8}$/.test(digits) && results.length === 0;
  const [found, setFound] = useState<{ no: string; hit: Lookup | null } | null>(null);
  useEffect(() => {
    if (!askServer) return;
    let alive = true;
    const t = setTimeout(() => {
      lookup(digits).then(
        (hit) => alive && setFound({ no: digits, hit }),
        () => alive && setFound({ no: digits, hit: null }),
      );
    }, 350);
    return () => {
      alive = false;
      clearTimeout(t);
    };
  }, [askServer, digits]);
  const hit = askServer && found?.no === digits ? found.hit : undefined;
  const openHit = (h: Lookup) => {
    close();
    if (h.room) return router.push(`/oda/${h.room.id}`);
    rememberUser(h.user);
    router.push(`/kullanici/${toLocal(h.user.id)}`);
  };
  return (
    <TopSearch visible={visible} value={q} onChangeText={setQ} onClose={close} placeholder="Oda adı veya oda ID" hint={needle ? `${results.length + (hit ? 1 : 0)} sonuç` : 'Popüler odalar'}>
        {results.map((r) => (
          <Pressable
            key={r.id}
            style={({ pressed }) => [styles.searchRow, pressed && { backgroundColor: colors.cardAlt }]}
            onPress={() => {
              close();
              router.push(`/oda/${r.id}`);
            }}
          >
            <Photo uri={r.cover} kind="cover" seed={r.id} style={styles.searchCover} />
            <View style={{ flex: 1, gap: 2 }}>
              <View style={styles.titleRow}>
                {locked(r) && <Ionicons name="lock-closed" size={12} color={colors.gold} accessibilityLabel="Şifreli oda" />}
                <Text style={styles.roomTitle} numberOfLines={1}>
                  {r.title}
                </Text>
              </View>
              <Text style={styles.announce}>ID: {roomIdText(r)}</Text>
            </View>
            <View style={styles.listeners}>
              <Ionicons name="stats-chart" size={12} color={semantic.actionText} />
              <Text style={styles.listenerText}>{r.listeners}</Text>
            </View>
          </Pressable>
        ))}
        {hit && (
          <Pressable style={({ pressed }) => [styles.searchRow, pressed && { backgroundColor: colors.cardAlt }]} onPress={() => openHit(hit)}>
            <Photo uri={hit.user.avatarUrl ?? undefined} kind="face" seed={hit.user.id} style={styles.searchCover} />
            <View style={{ flex: 1, gap: 2 }}>
              <Text style={styles.roomTitle} numberOfLines={1}>
                {hit.room ? hit.room.title : hit.user.name}
              </Text>
              <Text style={styles.announce} numberOfLines={1}>
                {hit.room ? `ID: ${hit.room.code ?? hit.user.publicNo ?? digits} · ${hit.user.name}` : `ID: ${hit.user.publicNo ?? digits} · odası şu an kapalı, profiline git`}
              </Text>
            </View>
            <Ionicons name="chevron-forward" size={16} color={colors.textDim} />
          </Pressable>
        )}
        {results.length === 0 && !hit && <Text style={styles.empty}>{askServer && hit === undefined ? 'ID aranıyor…' : askServer ? 'Bu ID ile kimse bulunamadı.' : 'Eşleşen oda bulunamadı.'}</Text>}
    </TopSearch>
  );
}

const JOIN_HEIGHT = 32;
/** A room row's cover, a square this many dp wide. */
const ROW_COVER = 74;
/** 44 dp tall inside the header's clipped glass, and apart from each other across the 16 dp gaps (8 dp on the narrowest phones). */
const HEADER_ICON_SLOP = { top: 11, bottom: 11, left: 8, right: 8 };
const HEADER_ICON_SLOP_TIGHT = { top: 11, bottom: 11, left: 4, right: 4 };

// Shadow under cards and photo frames: deep and black at night, a soft navy lift on paper.
const SOFT_SHADOW = '0 1px 2px rgba(64,20,40,0.05), 0 6px 16px rgba(64,20,40,0.06)';

const useStyles = makeStyles(({ colors, semantic, surface, lift, ink, dark }) => ({
  headerBar: { position: 'absolute', top: 0, left: 0, right: 0, borderBottomWidth: 1, borderBottomColor: ink(0.06) },
  header: { flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center', paddingHorizontal: 16, paddingTop: 6, paddingBottom: 8 },
  // header segment: gives way on a narrow phone, so the icons beside it stay on screen.
  segment: { flexDirection: 'row', flexShrink: 1, backgroundColor: ink(0.06), borderRadius: 999, padding: 3, borderWidth: 1, borderColor: surface.hairline },
  segItem: { flexShrink: 1, paddingHorizontal: 10, paddingVertical: 7, borderRadius: 999 },
  segItemOn: { backgroundColor: semantic.action, boxShadow: '0 0 12px rgba(255,95,162,0.45)' },
  segText: { color: colors.textDim, fontFamily: fonts.displayBold, fontSize: 13, lineHeight: 18 },
  segTextOn: { color: semantic.actionInk },
  // Active tab marker: bright turquoise with a soft glow, like a lit LED.
  underlineSm: { width: 14, height: 3, borderRadius: 2, backgroundColor: semantic.action, marginTop: 3, boxShadow: '0 0 6px rgba(255,95,162,0.9)' },
  headerIcons: { flexDirection: 'row', alignItems: 'center', gap: 16, marginLeft: 6, flexShrink: 0 },
  dot: { position: 'absolute', top: -2, right: -2, width: 8, height: 8, borderRadius: 4, backgroundColor: colors.red },
  section: { color: colors.text, fontSize: 18, lineHeight: 24, fontFamily: fonts.display, paddingHorizontal: 16 },
  sectionHint: { color: colors.textDim, fontSize: 12, marginLeft: 'auto' },
  // closest room hero
  hero: { padding: 0, overflow: 'hidden', borderRadius: 18 },
  heroCover: { height: 150, overflow: 'hidden' },
  heroImg: { width: '100%', height: '100%' },
  heroKicker: { position: 'absolute', left: 12, top: 12, flexDirection: 'row', alignItems: 'center', gap: 5, backgroundColor: 'rgba(22,14,18,0.62)', borderRadius: 999, paddingHorizontal: 9, paddingVertical: 4, borderWidth: 1, borderColor: 'rgba(255,95,162,0.35)' },
  heroKickerText: { color: '#fff', fontSize: 10, fontWeight: '900', letterSpacing: 1.1 },
  heroScore: { position: 'absolute', right: 14, bottom: 8, alignItems: 'flex-end' },
  heroPct: { color: '#fff', fontFamily: fonts.display, fontSize: 30, lineHeight: 34, letterSpacing: -0.6, textShadowColor: 'rgba(255,95,162,0.55)', textShadowRadius: 14 },
  // On the cover's dark fade: the night palette's dim text in both schemes.
  heroPctCap: { color: '#CDB3C0', fontSize: 11, fontWeight: '700', marginTop: -3 },
  heroBody: { flexDirection: 'row', alignItems: 'center', gap: 10, padding: 12 },
  heroHost: { width: 44, height: 44 },
  heroTitle: { color: colors.text, fontFamily: fonts.display, fontSize: 17, lineHeight: 22 },
  heroJoin: { minHeight: JOIN_HEIGHT, minWidth: luxeMinWidth(JOIN_HEIGHT), paddingHorizontal: 16, alignItems: 'center', justifyContent: 'center' },
  heroJoinText: { color: '#fff', fontWeight: '900', fontSize: 14 },
  // similar people
  person: { alignItems: 'center', width: 66, gap: 1 },
  personAvatar: { width: 54, height: 54, margin: 5 },
  personLive: { position: 'absolute', right: -3, bottom: -3, width: 18, height: 18, borderRadius: 9, backgroundColor: semantic.live, alignItems: 'center', justifyContent: 'center', borderWidth: 2, borderColor: colors.bg },
  personPct: { color: colors.textDim, fontSize: 11, fontWeight: '800' },
  // quick strip
  shelf: { flexDirection: 'row', gap: 6, paddingHorizontal: 16 },
  shelfItem: { alignItems: 'center', gap: 4, paddingTop: 9, paddingBottom: 8, borderRadius: 18, borderWidth: 1, overflow: 'hidden', ...glow('#C9879F3D', 8, 3) },
  shelfText: { color: colors.text, fontSize: 11, fontWeight: '800', paddingHorizontal: 2 },
  shelfBar: { width: 18, height: 3, borderRadius: 2, opacity: 0.85 },
  // category bar
  catBar: { flexDirection: 'row', alignItems: 'center', gap: 10 },
  catText: { color: colors.textDim, fontSize: 17, lineHeight: 24, fontFamily: fonts.displayBold },
  catTextActive: { color: colors.text, fontSize: 19, lineHeight: 26, fontFamily: fonts.display },
  catIcon: { width: 34, height: 34, borderRadius: 17, alignItems: 'center', justifyContent: 'center' },
  plusBadge: { position: 'absolute', right: -2, bottom: -2, width: 14, height: 14, borderRadius: 7, backgroundColor: '#fff', alignItems: 'center', justifyContent: 'center' },
  hostName: { color: colors.text, fontSize: 12, marginTop: 4 },
  liveBadge: { position: 'absolute', left: 6, bottom: 6, flexDirection: 'row', alignItems: 'center', gap: 4, backgroundColor: 'rgba(22,14,18,0.6)', borderRadius: 999, paddingHorizontal: 6, paddingVertical: 2 },
  liveDot: { width: 6, height: 6, borderRadius: 3, backgroundColor: semantic.live, boxShadow: `0 0 6px ${semantic.live}` },
  liveText: { color: '#fff', fontSize: 11, fontWeight: '800' },
  suggestTitle: { color: colors.text, fontWeight: '700', fontSize: 13 },
  suggestWhy: { color: colors.textDim, fontSize: 12 },
  sectionRow: { flexDirection: 'row', alignItems: 'center', gap: 6, paddingHorizontal: 16 },
  // room rows
  roomCard: { flexDirection: 'row', gap: 12, paddingHorizontal: 10, paddingVertical: 6, overflow: 'hidden' },
  medal: { position: 'absolute', top: 3, left: 4, fontSize: 20, textShadowColor: 'rgba(0,0,0,0.35)', textShadowRadius: 3 },
  coverFrame: { width: ROW_COVER, height: ROW_COVER, borderRadius: 12, overflow: 'hidden', backgroundColor: colors.cardAlt, boxShadow: dark ? '0 4px 10px rgba(0,0,0,0.35)' : SOFT_SHADOW },
  // The frame's size in numbers, not '100%': components/photo asks for the server's 320 px copy only for a box it knows.
  cover: { width: ROW_COVER, height: ROW_COVER },
  titleRow: { flexDirection: 'row', alignItems: 'center', gap: 5 },
  lvPill: { backgroundColor: colors.primary, borderRadius: 6, paddingHorizontal: 5, borderWidth: 1, borderColor: 'rgba(165,243,245,0.35)', flexShrink: 0 },
  lvText: { color: '#fff', fontSize: 10, lineHeight: 14, fontWeight: '800' },
  // A fixed line: fancy Unicode names (𝓛İON…) bring a taller fallback font that would otherwise stretch the whole card.
  roomTitle: { color: colors.text, fontWeight: '800', fontSize: 15, lineHeight: 20, flexShrink: 1, includeFontPadding: false },
  announce: { color: colors.textDim, fontSize: 12 },
  // One line: the agency badge takes whatever room the other chips leave and only then cuts its name short.
  chipRow: { flexDirection: 'row', alignItems: 'center', gap: 5 },
  badgeChip: { flexDirection: 'row', alignItems: 'center', gap: 3, borderRadius: 999, paddingHorizontal: 7, paddingVertical: 2, flexShrink: 1, minWidth: 0, overflow: 'hidden' },
  badgeText: { color: '#fff', fontSize: 11, fontWeight: '800', flexShrink: 1 },
  tagChip: { backgroundColor: dark ? 'rgba(255,95,162,0.2)' : 'rgba(208,46,120,0.12)', borderRadius: 999, paddingHorizontal: 7, paddingVertical: 2 },
  tagText: { color: semantic.tonalText, fontSize: 11, fontWeight: '600' },
  pkPill: { borderRadius: 999, paddingHorizontal: 8, paddingVertical: 2, overflow: 'hidden' },
  pkText: { color: '#fff', fontSize: 11, fontWeight: '900', fontStyle: 'italic' },
  listeners: { flexDirection: 'row', alignItems: 'center', gap: 3 },
  listenerText: { color: colors.text, fontSize: 13, fontWeight: '700' },
  empty: { color: colors.textDim, textAlign: 'center', paddingVertical: 28, paddingHorizontal: 16 },
  errorBox: { alignItems: 'center', gap: 8, paddingVertical: 28, paddingHorizontal: 24 },
  errorTitle: { color: colors.text, fontSize: 16, fontWeight: '800' },
  errorText: { color: colors.textDim, fontSize: 13, lineHeight: 19, textAlign: 'center' },
  // Benim tab
  myRoom: { flexDirection: 'row', gap: 12, padding: 12, borderRadius: 18, borderWidth: 1, borderColor: colors.border, ...(dark ? {} : { boxShadow: lift.boxShadow }) },
  myCover: { width: 92, height: 92, borderRadius: 12, backgroundColor: colors.cardAlt },
  odamChip: { backgroundColor: semantic.successFill, borderRadius: 999, paddingHorizontal: 7, paddingVertical: 1 },
  odamText: { color: '#fff', fontSize: 12, fontWeight: '800' },
  subTabs: { flexDirection: 'row', gap: 22, paddingHorizontal: 16 },
  subTab: { color: colors.textDim, fontSize: 15, fontWeight: '600' },
  subTabActive: { color: colors.text, fontSize: 16, fontWeight: '800' },
  banner: { flexDirection: 'row', alignItems: 'center', gap: 10, borderRadius: 16, paddingHorizontal: 16, paddingVertical: 18 },
  bannerTitle: { color: '#fff', fontSize: 18, lineHeight: 23, fontFamily: fonts.display },
  bannerSub: { color: 'rgba(255,255,255,0.85)', fontSize: 12 },
  // search results (components/top-search)
  searchRow: { flexDirection: 'row', alignItems: 'center', gap: 10, padding: 8, borderRadius: 12 },
  searchCover: { width: 44, height: 44, borderRadius: 10, backgroundColor: colors.cardAlt },
  fab: { position: 'absolute', right: 20 },
  // Horizontal lists clip whatever spills past their bounds; this padding gives glows and shadows room
  // to fade out, and the negative margin keeps the list's place in the layout.
  glowRoom: { marginVertical: -16 },
  glowRoomInner: { paddingVertical: 16 },
  fabInner: { width: 58, height: 58, borderRadius: 29, alignItems: 'center', justifyContent: 'center' },
}));
