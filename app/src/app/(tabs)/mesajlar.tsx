import Ionicons from '@expo/vector-icons/Ionicons';
import { LinearGradient } from 'expo-linear-gradient';
import { useFocusEffect, useLocalSearchParams, useNavigation } from 'expo-router';
import { router } from '@/lib/router';
import { useCallback, useEffect, useMemo, useRef, useState, type ComponentRef, type ReactNode } from 'react';
import { BackHandler, FlatList, Image, Pressable, ScrollView, StyleSheet, View, useWindowDimensions } from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';

import { Text } from '@/components/text';
import { SCENES } from '@/components/fx/scenes';
import { ActionSheet, type SheetOption } from '@/components/ActionSheet';
import { Avatar, VerifiedBadge, VipBadge } from '@/components/ui';
import { ROWS_SWIPE, SwipeRow, swipeActions, type SwipeButton } from '@/components/swipe-row';
import { HeartBadge } from '@/components/heart-level';
import { FamilyEmblem } from '@/components/family-ui';
import { CALL_HISTORY, formatDuration, formatIntimacy, intimacyOf, isTodayTime, messageTime } from '@/data/messages-ui';
import { KABILE_ROUTES, findKabile } from '@/data/kabile';
import { FOLLOWS_ME, ROOMS, USERS, userById, type Conversation, type User } from '@/data/mock';
import { showAlert } from '@/lib/alert';
import { heartView } from '@/lib/heart-tiers';
import { liveCallRows, type CallRowData } from '@/lib/call-rows';
import { friendRows, type Friend } from '@/lib/friend-rows';
import { callPair } from '@/components/one-on-one-bar';
import { useApp } from '@/store';
import { makeStyles, useTheme, type Theme } from '@/theme';
import { Icon3D } from '@/components/Icon3D';
import { Backdrop, Gloss, PressableScale } from '@/components/fx/surface';
import { TeamInbox } from '@/components/team-inbox';
import { OpenerNotice } from '@/components/opener-notice';
import { teamUnread } from '@/lib/live/team';
import { messagePreview } from '@/components/ReactionArt';
import { liveMode, message, oneOnOneOpen, toLocal, toServer, useServerRoomList } from '@/lib/live';
import { clearLiveCalls, moreLiveCalls, useLiveCallLog, useLiveHearts } from '@/lib/live/call-log';
import { useLiveFollowers } from '@/lib/live/friends';
import { useMyServerAgency } from '@/lib/live/me-stats';
import { useMyFamily } from '@/lib/live/my-family';
import { usePresenceVersion } from '@/lib/presence';
import { agencyScreensHidden } from '@/lib/me-view';
import { loadPair } from '@/lib/live/one-on-one';
import { Photo } from '@/components/photo';
import { PeopleSearch } from '@/components/people-search';
import { familyRow } from '@/lib/unread';
import { useKeepAwakeWhileFocused } from '@/lib/keep-awake-focus';
import { chatListRows, visibleChats } from '@/lib/chat-list';

type Tab = 'messages' | 'friends' | 'calls';
type Filter = 'all' | 'intimacy' | 'online' | 'today';
/** The heart between us as a Yakınlık row shows it. */
type Heart = { points: number; level: number };
const NO_HEART: Heart = { points: 0, level: 0 };
// The lists' fixed props: a new object or function on every redraw made a list redraw all its rows.
const PAD_LIST = { paddingBottom: 24 };
const PAD_PICKING = { paddingBottom: 96 };
const chatKey = (c: Conversation) => c.id;
const friendKey = (f: Friend) => f.user.id;
const callKey = (c: CallRowData) => c.id;
const renderFriend = ({ item }: { item: Friend }) => <FriendRow friend={item} />;
const moreCalls = () => void moreLiveCalls().catch(() => {});

// Aramalar: the simulated call history in the demo, the server's in a live build with calls (lib/live oneOnOneOpen).
const TABS: { key: Tab; label: string }[] = [
  { key: 'messages', label: 'Mesajlar' },
  { key: 'friends', label: 'Arkadaşlarım' },
  ...(oneOnOneOpen() ? [{ key: 'calls' as const, label: 'Aramalar' }] : []),
];

// Yakınlık sorts by the heart between us: the demo's sample hearts, or a live build's heart points (lib/live/call-log);
// each row shows the heart's level in its look (components/heart-level) and its points.
const FILTERS: { key: Filter; label: string }[] = [
  { key: 'all', label: 'Hepsi' },
  { key: 'intimacy', label: 'Sıcaklık' },
  { key: 'online', label: 'Çevrimiçi' },
  { key: 'today', label: 'Bugün' },
];
const NOBODY: ReadonlySet<string> = new Set();

// Fallback cover for the "Canlı Odalar" row when no room was visited yet: the busiest room.
const POPULAR_ROOM = [...ROOMS].sort((a, b) => b.listeners - a.listeners)[0];

export default function MessagesScreen() {
  // The screen stays on while Mesajlar is in front (owners, 14 Dec 2026).
  useKeepAwakeWhileFocused('mesajlar');
  const { conversations, blocked, following, recentRooms, markRead, myRoom, me, agencyId, agencyRole, familyId, chatPins, pinChat, deleteConversations } = useApp();
  // A woman who streams for an agency sees none of its screens (owners, 25 Nov 2026).
  const myAgency = useMyServerAgency(liveMode());
  const agencyHidden = agencyScreensHidden(me.gender, liveMode() ? myAgency?.role : agencyId && agencyRole !== 'owner' && agencyRole !== 'assistant' ? 'member' : null);
  // Ajansım only for someone in an agency: joining one is Ben › Yayıncı ol (owners, 29 Nov 2026).
  const inAgency = liveMode() ? !!myAgency : !!agencyId;
  // Profil › Arkadaşlar opens this tab on Arkadaşlarım (the tab stays mounted, so follow later visits too). The mark is
  // taken off once used (through this screen's own navigation, as on Odalar): left on, the same tap after moving to
  // another list found it unchanged.
  const params = useLocalSearchParams<{ tab?: string }>();
  const asked = params.tab === 'friends' || (params.tab === 'calls' && oneOnOneOpen()) ? params.tab : null;
  const [tab, setTab] = useState<Tab>(asked ?? 'messages');
  const [lastAsked, setLastAsked] = useState(asked);
  if (asked !== lastAsked) {
    setLastAsked(asked);
    if (asked) setTab(asked);
  }
  const navigation = useNavigation<{ setParams: (params: { tab?: string }) => void }>();
  useEffect(() => {
    if (params.tab) navigation.setParams({ tab: undefined });
  }, [params.tab, navigation]);
  const [filter, setFilter] = useState<Filter>('all');
  const [menuOpen, setMenuOpen] = useState(false);
  // Sabitle / Seç / Sil on a long press of a chat (owners, 13 Dec 2026), and the chats ticked in Seç (null: not choosing).
  const [rowMenu, setRowMenu] = useState<string | null>(null);
  const [picked, setPicked] = useState<Set<string> | null>(null);
  // Android's back button leaves Seç first, not the tab with the ticks still on.
  const picking = picked !== null;
  useFocusEffect(
    useCallback(() => {
      if (!picking) return;
      const sub = BackHandler.addEventListener('hardwareBackPress', () => (setPicked(null), true));
      return () => sub.remove();
    }, [picking]),
  );
  const [busy, setBusy] = useState(false);
  const [searchOpen, setSearchOpen] = useState(false);
  const [clearedCalls, setClearedCalls] = useState(false);
  // Similar Ekibi: what is new since I last opened it (the demo starts with two of its sample notices new).
  // A tapped assistantship notification opens it (?tab=sistem, lib/assistant-ask).
  const [teamOpen, setTeamOpen] = useState(params.tab === 'sistem');
  const [sysAsked, setSysAsked] = useState(params.tab === 'sistem');
  if ((params.tab === 'sistem') !== sysAsked) {
    setSysAsked(params.tab === 'sistem');
    if (params.tab === 'sistem') setTeamOpen(true);
  }
  const [teamNew, setTeamNew] = useState(liveMode() ? 0 : 2);
  useFocusEffect(
    useCallback(() => {
      if (!liveMode()) return;
      let alive = true;
      teamUnread()
        .then((n) => alive && setTeamNew(n))
        .catch(() => {});
      return () => {
        alive = false;
      };
    }, []),
  );
  const { colors, gradientDeep } = useTheme();
  const styles = useStyles();
  const tabStrip = useRef<ComponentRef<typeof ScrollView>>(null);

  // Conversations (blocked users hidden), then the active chip filter. Who is online comes from the server's
  // conversation list (lib/presence); a change there redraws the list.
  const presence = usePresenceVersion();
  const live = liveMode();
  // The lists below are kept as they are while nothing they show changed (same arrays, same callbacks): the app's
  // shared state changes many times a second in a room (the mini card), the screen redraws with it, and a list given
  // new rows each time redrew all of them; on Android the list then jumped while being scrolled (16 Dec 2026).
  const visibleConvs = useMemo(() => visibleChats(conversations, blocked), [conversations, blocked]);
  const hearts = useLiveHearts(live && filter === 'intimacy');
  const heartWith = useCallback((id: string) => (live ? (hearts?.get(id) ?? NO_HEART) : heartView(intimacyOf(id))), [live, hearts]);
  const convs = useMemo(
    () =>
      chatListRows(visibleConvs, filter, chatPins, {
        heartPoints: (id) => heartWith(id).points,
        online: (id) => userById(id).online,
        today: (c) => {
          const last = c.messages[c.messages.length - 1];
          return !!last && isTodayTime(last);
        },
      }),
    // `presence`: who is online changed (lib/presence), which the Çevrimiçi chip reads.
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [visibleConvs, filter, chatPins, heartWith, presence],
  );
  const totalUnread = visibleConvs.reduce((n, c) => n + c.unread, 0);

  // Friends: people I follow who follow me back (online first; one-way follows are the Ben tab's two lists). Who
  // follows me is the demo's sample list, or my followers on the server, read each time Mesajlar comes to the front.
  const liveFollowers = useLiveFollowers(live);
  const friends = useMemo(
    () => friendRows(following, live ? (liveFollowers ?? NOBODY) : FOLLOWS_ME, blocked, userById),
    // `presence`: the online-first order and the green dots.
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [following, live, liveFollowers, blocked, presence],
  );

  // Aramalar: the server's history in a live build (null while it is read), the sample one in the demo.
  const liveLog = useLiveCallLog(live && tab === 'calls');
  const calls: CallRowData[] = useMemo(
    () => (live ? liveCallRows(liveLog?.calls ?? [], toLocal) : clearedCalls ? [] : CALL_HISTORY).filter((c) => !blocked.has(c.userId)),
    [live, liveLog, clearedCalls, blocked],
  );
  const clearCalls = () => (live ? void clearLiveCalls().catch((e) => showAlert('Arama geçmişi temizlenemedi', message(e))) : setClearedCalls(true));
  // The family row: my family's chat, or "Aileni bul" without a family (owners, 24 Dec 2026). Undefined: not known yet.
  const liveFamily = useMyFamily();
  const demoFamily = useMemo(() => {
    const f = live ? undefined : findKabile(familyId);
    return f ? { name: f.name, emblem: undefined, color: undefined, unread: 0 } : null;
  }, [live, familyId]);
  const family = live ? liveFamily : demoFamily;

  // Whom the search (components/people-search) matches by ID without asking the server: the people this phone knows
  // (my chats, friends, follows, calls); everyone in the demo. Anyone else is asked of the server by their ID.
  const searchPeople = searchOpen
    ? [...new Set(live ? [...conversations.map((c) => c.userId), ...friends.map((f) => f.user.id), ...following, ...calls.map((c) => c.userId)] : USERS.map((u) => u.id))]
        .filter((id) => id !== 'me' && !blocked.has(id))
        .map(userById)
    : [];

  // Last visited room for the "Canlı Odalar" row. Live: among the open server rooms (lib/live), with its own cover;
  // a room that has closed since leads to Odalar instead.
  const liveRooms = useServerRoomList();
  const lastRoomId = recentRooms[0];
  const lastRoom = lastRoomId ? (live ? liveRooms : ROOMS).find((r) => r.id === lastRoomId) : undefined;
  const partyCover = live ? (lastRoom?.cover ?? '') : (lastRoom?.cover ?? (lastRoomId ? myRoom.cover : POPULAR_ROOM.cover));
  const lastRoomOpen = !!lastRoom;
  const openParty = useCallback(() => (lastRoomId && (!live || lastRoomOpen) ? router.push(`/oda/${lastRoomId}`) : router.push('/(tabs)')), [lastRoomId, live, lastRoomOpen]);

  const markAllRead = () => {
    const unread = visibleConvs.filter((c) => c.unread > 0);
    if (unread.length === 0) {
      showAlert('Okunmamış mesaj yok');
      return;
    }
    unread.forEach((c) => markRead(c.userId));
  };

  const togglePin = (userId: string) => {
    const on = !chatPins[userId];
    pinChat(userId, on).catch((e) => showAlert(on ? 'Sabitlenemedi' : 'Sabitleme kaldırılamadı', message(e)));
  };
  const askDelete = (ids: readonly string[]) => {
    if (!ids.length) return;
    const many = ids.length > 1;
    showAlert(many ? `${ids.length} sohbet silinsin mi?` : 'Sohbet silinsin mi?', 'Yalnızca senin listenden silinir; karşı taraf görmeye devam eder. Yeni bir mesaj gelirse sohbet yeniden açılır.', [
      { text: 'Vazgeç', style: 'cancel' },
      {
        text: 'Sil',
        style: 'destructive',
        onPress: () => {
          setBusy(true);
          deleteConversations(ids)
            .then(() => setPicked(null))
            .catch((e) => showAlert('Silinemedi', message(e)))
            .finally(() => setBusy(false));
        },
      },
    ]);
  };
  // iPhone: a swiped chat's buttons (components/swipe-row) do what its menu does. The rows get functions that never change.
  const swipeRef = useRef<ChatSwipe>({ remove: () => undefined, pin: () => undefined, read: () => undefined, more: () => undefined });
  useEffect(() => {
    swipeRef.current = { remove: (id) => askDelete([id]), pin: togglePin, read: markRead, more: (id) => setRowMenu(id) };
  });
  const chatSwipe = useMemo<ChatSwipe>(
    () => ({
      remove: (id) => swipeRef.current.remove(id),
      pin: (id) => swipeRef.current.pin(id),
      read: (id) => swipeRef.current.read(id),
      more: (id) => swipeRef.current.more(id),
    }),
    [],
  );
  const toggleTick = useCallback(
    (userId: string) =>
      setPicked((p) => {
        const next = new Set(p ?? []);
        if (next.has(userId)) next.delete(userId);
        else next.add(userId);
        return next;
      }),
    [],
  );
  const rowOptions: SheetOption[] = rowMenu
    ? [
        // iPhone's "Diğer": the person too, as its users know it from their other chats.
        ...(ROWS_SWIPE ? [{ label: 'Profili gör', icon: 'person-outline' as const, onPress: () => router.push(`/kullanici/${rowMenu}`) }] : []),
        { label: chatPins[rowMenu] ? 'Sabitlemeyi kaldır' : 'Sohbeti sabitle', icon: chatPins[rowMenu] ? 'pin-outline' : 'pin', onPress: () => togglePin(rowMenu) },
        { label: 'Seç', icon: 'checkmark-circle-outline', onPress: () => setPicked(new Set([rowMenu])) },
        { label: 'Sohbeti sil', icon: 'trash-outline', destructive: true, onPress: () => askDelete([rowMenu]) },
      ]
    : [];

  const menuOptions: SheetOption[] = [
    ...(tab === 'messages' && visibleConvs.length > 0 ? [{ label: 'Sohbetleri seç', onPress: () => setPicked(new Set<string>()) }] : []),
    { label: 'Tümünü okundu yap', onPress: markAllRead },
    ...(tab === 'calls' && calls.length > 0
      ? [
          {
            label: 'Arama geçmişini temizle',
            onPress: clearCalls,
            destructive: true,
          },
        ]
      : []),
    { label: 'Mesaj ayarları', onPress: () => router.push('/ayarlar') },
  ];

  // Live: the call goes through the server's rules for the two of us (price, heart level, their privacy choice).
  const callBack = (c: CallRowData) => {
    if (live) {
      const peer = toServer(c.userId);
      if (!peer) return;
      void loadPair(peer)
        .then((p) => callPair(c.userId, p, c.kind))
        .catch((e) => showAlert('Arama başlatılamadı', message(e)));
      return;
    }
    router.push({
      pathname: '/arama/[id]',
      params: {
        id: c.userId,
        mode: c.kind === 'video' ? 'goruntulu' : 'sesli',
      },
    });
  };

  const lastRoomTitle = lastRoom?.title;
  const lastRoomKey = lastRoom?.id;
  const messagesHeader = useMemo(
    () => (
    <View>
      <View style={styles.hubs}>
        {/* SimilarClub Sistem (server/api/system-notices.mjs): Similar Ekibi's announcements and my account's notices. */}
        <HubTile title="SimilarClub Sistem" sub="Kazanç, ödül, duyuru" art={HUB_ART.team} look={HUB_LOOK.team} badge={teamNew} onPress={() => setTeamOpen(true)} />
        <HubTile title="Çevrim içi hizmet" sub="Destek ekibine yaz" art={HUB_ART.support} look={HUB_LOOK.support} onPress={() => router.push('/destek')} />
        {!agencyHidden && inAgency && <HubTile title="Ajansım" sub="Ajans ve kazanç" art={HUB_ART.agency} look={HUB_LOOK.agency} onPress={() => router.push('/ajans')} />}
      </View>
      {live && <OpenerNotice />}
      <View style={styles.chipRow}>
        <ScrollView horizontal showsHorizontalScrollIndicator={false} style={{ flex: 1 }} contentContainerStyle={styles.chips}>
          {FILTERS.map((f) => (
            <Chip key={f.key} label={f.label} active={filter === f.key} onPress={() => setFilter(f.key)} />
          ))}
        </ScrollView>
      </View>
      {filter === 'all' && (
        <View style={styles.systemCard}>
          <SystemRow
            icon={<Ionicons name="mic" size={22} color="#fff" />}
            iconColors={gradientDeep}
            title="Canlı Odalar"
            subtitle={lastRoomTitle !== undefined ? `Son girdiğin oda · ${lastRoomTitle}` : 'Şu an açık odalara göz at'}
            onPress={openParty}
            right={live ? <Photo uri={partyCover} kind="cover" seed={lastRoomKey ?? 'odalar'} style={styles.roomCover} /> : <Image source={{ uri: partyCover }} style={styles.roomCover} />}
          />
          <View style={styles.sep} />
          {family ? (
            <SystemRow
              icon={<FamilyEmblem emblem={family.emblem} color={family.color} size={34} />}
              title="Aile sohbeti"
              subtitle={familyRow(family.name, family.unread).text}
              fresh={family.unread > 0}
              onPress={() => router.push(KABILE_ROUTES.sohbet)}
              right={
                <View style={styles.sysRight}>
                  {family.unread > 0 && <CountBadge text={familyRow(family.name, family.unread).badge!} />}
                  <Ionicons name="chevron-forward" size={18} color={colors.textDim} />
                </View>
              }
            />
          ) : (
            // Not known yet: words that are right either way, on a row of the same height.
            <SystemRow
              icon={<Icon3D name="coin" size={30} />}
              iconColors={['#F59E0B', '#FBBF24']}
              title={family === null ? 'Aileni bul' : 'Aile'}
              subtitle={family === null ? 'Birlikte konuşacak insanlar seni bekliyor' : 'Aile sayfasını aç'}
              onPress={() => router.push('/aile')}
            />
          )}
        </View>
      )}
    </View>
    ),
    [styles, colors, gradientDeep, teamNew, agencyHidden, inAgency, live, filter, lastRoomTitle, lastRoomKey, partyCover, openParty, family],
  );
  const messagesExtra = useMemo(() => [presence, picked, chatPins], [presence, picked, chatPins]);
  const pressChat = useCallback((userId: string) => (picked ? toggleTick(userId) : setRowMenu(userId)), [picked, toggleTick]);
  const renderChat = useCallback(
    ({ item }: { item: Conversation }) => (
      <ConversationRow
        conv={item}
        heart={filter === 'intimacy' ? heartWith(item.userId) : null}
        pinned={!!chatPins[item.userId]}
        ticked={picked ? picked.has(item.userId) : null}
        onTick={toggleTick}
        onLongPress={pressChat}
        swipe={chatSwipe}
      />
    ),
    [filter, heartWith, chatPins, picked, toggleTick, pressChat, chatSwipe],
  );
  const messagesEmpty = useMemo(
    () =>
      filter === 'all' ? (
        // The Ana Sayfa tab (/kesfet) lists people to greet.
        <Pressable onPress={() => router.push('/kesfet')} accessibilityRole="link" accessibilityLabel="Ana Sayfa sekmesini aç">
          <Text style={styles.empty}>
            Henüz mesaj yok. <Text style={[styles.empty, styles.emptyLink]}>Ana Sayfa</Text>&apos;dan birine selam ver!
          </Text>
        </Pressable>
      ) : (
        <Text style={styles.empty}>{filter === 'online' ? 'Şu an çevrimiçi sohbet yok.' : filter === 'today' ? 'Bugün mesajlaşmadın.' : 'Henüz sohbet yok.'}</Text>
      ),
    [filter, styles],
  );
  const onlineFriends = useMemo(() => friends.filter((f) => f.user.online).length, [friends]);
  const friendsHeader = useMemo(
    () =>
      friends.length > 0 ? (
        <Text style={styles.sectionNote}>
          {friends.length} arkadaş · {onlineFriends} çevrimiçi
        </Text>
      ) : undefined,
    [friends.length, onlineFriends, styles],
  );
  const friendsEmpty = useMemo(() => <Text style={styles.empty}>{'Karşılıklı takipleştiğin kişiler burada görünür.'}</Text>, [styles]);
  const callsEmpty = useMemo(() => <Text style={styles.empty}>{live && !liveLog ? 'Arama geçmişin yükleniyor…' : 'Arama geçmişin boş.'}</Text>, [styles, live, liveLog]);
  // A row's Ara button calls the latest callBack without the row being drawn again for a new one.
  const callBackRef = useRef(callBack);
  useEffect(() => {
    callBackRef.current = callBack;
  });
  const renderCall = useCallback(({ item }: { item: CallRowData }) => <CallRow call={item} onCallBack={() => callBackRef.current(item)} />, []);

  return (
    <SafeAreaView style={{ flex: 1, backgroundColor: colors.bg }} edges={['top']}>
      {/* Dimmer than other scenes: this list is mostly small grey text. */}
      <Backdrop scene={SCENES.messages} strength={0.5} />
      {picked && tab === 'messages' ? (
        // Seç: tick chats, then Sil deletes them from my list (owners, 13 Dec 2026).
        <View style={styles.topBar}>
          <Pressable onPress={() => setPicked(null)} hitSlop={10} accessibilityRole="button" accessibilityLabel="Seçmeyi bitir">
            <Text style={styles.pickAction}>Vazgeç</Text>
          </Pressable>
          <Text style={styles.pickCount}>{picked.size ? `${picked.size} seçili` : 'Sohbet seç'}</Text>
          <Pressable
            onPress={() => setPicked(picked.size === convs.length ? new Set() : new Set(convs.map((c) => c.userId)))}
            hitSlop={10}
            accessibilityRole="button"
          >
            <Text style={styles.pickAction}>{picked.size === convs.length && convs.length > 0 ? 'Seçimi kaldır' : 'Tümünü seç'}</Text>
          </Pressable>
        </View>
      ) : (
      <View style={styles.topBar}>
        {/* The tabs scroll when they don't fit (a narrow phone, large text): the search and the menu always stay on screen. */}
        <ScrollView
          ref={tabStrip}
          horizontal
          showsHorizontalScrollIndicator={false}
          style={{ flex: 1, marginRight: 8 }}
          contentContainerStyle={styles.tabs}
          // The chosen tab's word grows: where the strip is too short, it is brought fully into view.
          onContentSizeChange={() => (tab === 'messages' ? tabStrip.current?.scrollTo({ x: 0 }) : tabStrip.current?.scrollToEnd())}
        >
          {TABS.map((t) => (
            <TabButton key={t.key} label={t.label} active={tab === t.key} badge={t.key === 'messages' ? totalUnread : 0} onPress={() => (setTab(t.key), setPicked(null))} />
          ))}
        </ScrollView>
        <View style={styles.topIcons}>
          <Pressable onPress={() => setSearchOpen(true)} hitSlop={10} accessibilityLabel="Kişi ara">
            <Ionicons name="search" size={22} color={colors.text} />
          </Pressable>
          <Pressable onPress={() => setMenuOpen(true)} hitSlop={10} accessibilityLabel="Menü">
            <Ionicons name="ellipsis-horizontal" size={24} color={colors.text} />
          </Pressable>
        </View>
      </View>
      )}

      {tab === 'messages' && (
        <FlatList
          data={convs}
          keyExtractor={chatKey}
          extraData={messagesExtra}
          ListHeaderComponent={picked ? undefined : messagesHeader}
          contentContainerStyle={picked ? PAD_PICKING : PAD_LIST}
          ListEmptyComponent={messagesEmpty}
          renderItem={renderChat}
        />
      )}
      {picked && tab === 'messages' && (
        <View style={styles.pickBar}>
          <Pressable
            onPress={() => askDelete([...picked])}
            disabled={!picked.size || busy}
            style={[styles.pickDelete, (!picked.size || busy) && { opacity: 0.45 }]}
            accessibilityRole="button"
            accessibilityLabel={`${picked.size} sohbeti sil`}
          >
            <Ionicons name="trash-outline" size={18} color="#fff" />
            <Text style={styles.pickDeleteText}>{picked.size ? `Sil (${picked.size})` : 'Sil'}</Text>
          </Pressable>
        </View>
      )}

      {tab === 'friends' && (
        <FlatList
          data={friends}
          keyExtractor={friendKey}
          contentContainerStyle={PAD_LIST}
          ListHeaderComponent={friendsHeader}
          ListEmptyComponent={friendsEmpty}
          renderItem={renderFriend}
        />
      )}

      {tab === 'calls' && (
        <FlatList
          data={calls}
          keyExtractor={callKey}
          contentContainerStyle={PAD_LIST}
          ListEmptyComponent={callsEmpty}
          onEndReached={live ? moreCalls : undefined}
          renderItem={renderCall}
        />
      )}

      <ActionSheet visible={menuOpen} options={menuOptions} onClose={() => setMenuOpen(false)} />
      <ActionSheet visible={!!rowMenu} title={rowMenu ? userById(rowMenu).name : undefined} options={rowOptions} onClose={() => setRowMenu(null)} />
      <PeopleSearch visible={searchOpen} people={searchPeople} onClose={() => setSearchOpen(false)} />
      <TeamInbox visible={teamOpen} onClose={() => setTeamOpen(false)} onUnread={setTeamNew} />
    </SafeAreaView>
  );
}

function TabButton({ label, active, badge, onPress }: { label: string; active: boolean; badge: number; onPress: () => void }) {
  const { colors } = useTheme();
  const styles = useStyles();
  return (
    <Pressable onPress={onPress} style={styles.tabBtn} accessibilityRole="tab" accessibilityState={{ selected: active }}>
      <View style={styles.tabLabel}>
        <Text style={[styles.tabText, active && styles.tabTextActive]}>{label}</Text>
        {badge > 0 && (
          <View style={styles.tabBadge}>
            <Text style={styles.badgeText}>{badge > 99 ? '99+' : badge}</Text>
          </View>
        )}
      </View>
      <View style={[styles.tabLine, active && { backgroundColor: colors.primary }]} />
    </Pressable>
  );
}

/** A filter pill, as in the owners' Mesajlar design (23 Nov 2026): glass with a lilac neon rim; the chosen one glossy
 *  magenta with a white rim and a pink glow. */
function Chip({ label, active, onPress }: { label: string; active: boolean; onPress: () => void }) {
  const styles = useStyles();
  return (
    // The slop stays inside the strip's own padding: a horizontal list takes no touch past its bounds.
    <Pressable onPress={onPress} hitSlop={{ top: 6, bottom: 6 }} style={[styles.chip, active && styles.chipActive]} accessibilityRole="button" accessibilityState={{ selected: active }}>
      {active && <LinearGradient colors={['#FF5CC8', '#E5179A', '#B70C78']} start={{ x: 0.3, y: 0 }} end={{ x: 0.7, y: 1 }} style={[StyleSheet.absoluteFill, { borderRadius: 999 }]} />}
      <Text style={[styles.chipText, active && styles.chipTextOn]}>{label}</Text>
    </Pressable>
  );
}

/** The three doors' colours (the owners' Mesajlar design, 23 Nov 2026): a deep gradient, a neon rim and its glow. */
const HUB_LOOK = {
  team: { fill: ['#9A3BFF', '#5A1BD8', '#2E0E96'], rim: '#F0A8FF', glow: 'rgba(196,72,255,0.75)' },
  support: { fill: ['#119AA6', '#0A5F6B', '#063F4A'], rim: '#7AF6FF', glow: 'rgba(40,220,255,0.7)' },
  agency: { fill: ['#E0521A', '#A8204F', '#5E0E3E'], rim: '#FFC266', glow: 'rgba(255,150,40,0.75)' },
} as const;
type HubLook = (typeof HUB_LOOK)[keyof typeof HUB_LOOK];

/** The three doors' pictures (docs/GORSEL_URETIM_LISTESI.md § 13, app/assets/banners, 192 px). */
const HUB_ART = {
  team: require('../../../assets/banners/mesaj-similar-ekibi.png'),
  support: require('../../../assets/banners/mesaj-cevrimici-hizmet.png'),
  agency: require('../../../assets/banners/mesaj-ajansim.png'),
} as const;

/** One of the three big doors at the top of Mesajlar. */
function HubTile({ title, sub, art, look, badge = 0, onPress }: { title: string; sub: string; art: number; look: HubLook; badge?: number; onPress: () => void }) {
  const styles = useStyles();
  // A narrow phone (320 points) keeps "SimilarClub" whole on its line.
  const narrow = useWindowDimensions().width < 360;
  // The outer View takes the third of the row: PressableScale puts its style on the inner view, so a flex there
  // would leave each tile as wide as its text and push the last one off a narrow screen.
  return (
    <View style={{ flex: 1 }}>
      <PressableScale onPress={onPress} accessibilityRole="button" accessibilityLabel={badge > 0 ? `${title}, ${badge} yeni` : title}>
        <LinearGradient colors={look.fill} start={{ x: 0.1, y: 0 }} end={{ x: 0.9, y: 1 }} style={[styles.hub, narrow && { paddingHorizontal: 5 }, { borderColor: look.rim, boxShadow: `0 0 12px ${look.glow}` }]}>
          <Gloss radius={16} strength={0.18} />
          {/* The design's light sweeps: two thin arcs across the lower corner. */}
          <View style={styles.hubSweep} pointerEvents="none" />
          <View style={[styles.hubSweep, styles.hubSweep2]} pointerEvents="none" />
          {/* The picture fills the tile's top, down to its title. */}
          <Image source={art} style={{ width: 46, height: 46 }} resizeMode="contain" accessibilityIgnoresInvertColors />
          <View style={{ gap: 1 }}>
            <Text style={[styles.hubTitle, narrow && { fontSize: 12, lineHeight: 15 }]} numberOfLines={2}>
              {title}
            </Text>
            <Text style={[styles.hubSub, narrow && { fontSize: 10.5, lineHeight: 13 }]} numberOfLines={2}>
              {sub}
            </Text>
          </View>
          {badge > 0 && (
            <View style={[styles.badge, styles.hubBadge]}>
              <Text style={styles.badgeText}>{badge > 99 ? '99+' : badge}</Text>
            </View>
          )}
        </LinearGradient>
      </PressableScale>
    </View>
  );
}

function CountBadge({ text }: { text: string }) {
  const styles = useStyles();
  return (
    <View style={styles.badge}>
      <Text style={styles.badgeText}>{text}</Text>
    </View>
  );
}

function SystemRow({
  icon,
  iconColors,
  title,
  subtitle,
  fresh = false,
  right,
  onPress,
}: {
  icon: ReactNode;
  /** The circle behind the icon; none for a picture with its own shape (the family's emblem). */
  iconColors?: readonly [string, string, ...string[]];
  title: string;
  subtitle: string;
  /** Something new waits there: the line under the title reads in the full ink, as an unread chat's. */
  fresh?: boolean;
  right?: ReactNode;
  onPress: () => void;
}) {
  const { colors } = useTheme();
  const styles = useStyles();
  return (
    <Pressable style={({ pressed }) => [styles.sysRow, pressed && { opacity: 0.8 }]} onPress={onPress}>
      {iconColors ? (
        <LinearGradient colors={iconColors} style={styles.sysIcon}>
          {icon}
        </LinearGradient>
      ) : (
        <View style={styles.sysIcon}>{icon}</View>
      )}
      <View style={{ flex: 1, gap: 3 }}>
        <Text style={styles.name} numberOfLines={1}>
          {title}
        </Text>
        <Text style={[styles.last, fresh && { color: colors.text }]} numberOfLines={2}>
          {subtitle}
        </Text>
      </View>
      {right ?? <Ionicons name="chevron-forward" size={18} color={colors.textDim} />}
    </Pressable>
  );
}

function AvatarWithBadge({ user, size, unread }: { user: User; size: number; unread: number }) {
  const styles = useStyles();
  return (
    <View>
      <Avatar uri={user.avatar} size={size} online={user.online} />
      {unread > 0 && (
        <View style={[styles.badge, styles.avatarBadge]}>
          <Text style={styles.badgeText}>{unread > 99 ? '99+' : unread}</Text>
        </View>
      )}
    </View>
  );
}

/** What a swiped chat's buttons do (iPhone). */
type ChatSwipe = Record<'remove' | 'pin' | 'read' | 'more', (userId: string) => void>;

/** `heart`: the heart between us to show beside the name (the Yakınlık filter), null for none. */
function ConversationRow({
  conv,
  heart,
  pinned,
  ticked,
  onTick,
  onLongPress,
  swipe,
}: {
  conv: Conversation;
  heart: Heart | null;
  pinned: boolean;
  /** Seç: whether it is ticked (null: not choosing, a tap opens the chat). */
  ticked: boolean | null;
  /** Both get the chat's person; the list hands the same two functions to every row. */
  onTick: (userId: string) => void;
  onLongPress: (userId: string) => void;
  swipe: ChatSwipe;
}) {
  const u = userById(conv.userId);
  const last = conv.messages[conv.messages.length - 1];
  const { colors } = useTheme();
  const styles = useStyles();
  const choosing = ticked !== null;
  // iPhone: to the left Diğer and Sil, to the right Okundu (an unread chat) and Sabitle; no long press there.
  const id = conv.userId;
  const trailing: SwipeButton[] = choosing
    ? []
    : [
        { label: 'Diğer', icon: 'ellipsis-horizontal', tone: 'grey', onPress: () => swipe.more(id) },
        { label: 'Sil', icon: 'trash', tone: 'red', onPress: () => swipe.remove(id) },
      ];
  const leading: SwipeButton[] = choosing
    ? []
    : [
        ...(conv.unread > 0 ? [{ label: 'Okundu', icon: 'checkmark-done' as const, tone: 'green' as const, onPress: () => swipe.read(id) }] : []),
        { label: pinned ? 'Sabitlemeyi kaldır' : 'Sabitle', icon: pinned ? 'pin-outline' : 'pin', tone: 'grey', onPress: () => swipe.pin(id) },
      ];
  return (
    <SwipeRow trailing={trailing} leading={leading}>
    <Pressable
      {...swipeActions(leading, trailing)}
      style={({ pressed }) => [styles.row, (pressed || ticked) && { backgroundColor: colors.card }]}
      onPress={() => (choosing ? onTick(conv.userId) : router.push(`/sohbet/${u.id}`))}
      onLongPress={ROWS_SWIPE ? undefined : () => onLongPress(conv.userId)}
      delayLongPress={350}
      accessibilityRole={choosing ? 'checkbox' : 'button'}
      accessibilityState={choosing ? { checked: !!ticked } : undefined}
      accessibilityHint={choosing || ROWS_SWIPE ? undefined : 'Sabitlemek, seçmek ya da silmek için basılı tut'}
    >
      {choosing && <Ionicons name={ticked ? 'checkmark-circle' : 'ellipse-outline'} size={24} color={ticked ? colors.primary : colors.textDim} />}
      <AvatarWithBadge user={u} size={46} unread={conv.unread} />
      <View style={{ flex: 1, gap: 3 }}>
        <View style={{ flexDirection: 'row', alignItems: 'center', gap: 4 }}>
          <Text style={styles.name} numberOfLines={1}>
            {u.name}
          </Text>
          {u.verified && <VerifiedBadge />}
          {u.vip && <VipBadge />}
          {heart && (
            <View style={styles.intimacy}>
              <HeartBadge level={heart.level} size="xs" still />
              <Text style={styles.intimacyText}>{formatIntimacy(heart.points)}</Text>
            </View>
          )}
        </View>
        <Text style={[styles.last, conv.unread > 0 && { color: colors.text }]} numberOfLines={1}>
          {last ? `${last.fromMe ? 'Sen: ' : ''}${messagePreview(last.text)}` : ''}
        </Text>
      </View>
      <View style={{ alignItems: 'flex-end', gap: 4 }}>
        <Text style={styles.time}>{last ? messageTime(last) : ''}</Text>
        {pinned && <Ionicons name="pin" size={14} color={colors.textDim} accessibilityLabel="Sabitlendi" />}
      </View>
    </Pressable>
    </SwipeRow>
  );
}

function FriendRow({ friend }: { friend: Friend }) {
  // Everyone here follows me back (lib/friend-rows).
  const { user: u } = friend;
  const { colors, semantic } = useTheme();
  const styles = useStyles();
  return (
    <Pressable style={({ pressed }) => [styles.row, pressed && { backgroundColor: colors.card }]} onPress={() => router.push(`/kullanici/${u.id}`)}>
      <Avatar uri={u.avatar} size={46} online={u.online} />
      <View style={{ flex: 1, gap: 3 }}>
        <View style={{ flexDirection: 'row', alignItems: 'center', gap: 4 }}>
          <Text style={styles.name} numberOfLines={1}>
            {u.name}
          </Text>
          {u.verified && <VerifiedBadge />}
          {u.vip && <VipBadge />}
        </View>
        <Text style={styles.last} numberOfLines={1}>
          <Text style={{ color: u.online ? semantic.successText : colors.textDim }}>{u.online ? 'Çevrimiçi' : 'Çevrimdışı'}</Text>
          {' · Karşılıklı takip'}
        </Text>
      </View>
      <Pressable style={styles.roundBtn} onPress={() => router.push(`/sohbet/${u.id}`)} hitSlop={6} accessibilityLabel={`${u.name} ile mesajlaş`}>
        <Ionicons name="chatbubble-ellipses" size={18} color="#fff" />
      </Pressable>
    </Pressable>
  );
}

const callDirOf = ({ colors }: Theme): Record<CallRowData['direction'], { label: string; icon: keyof typeof Ionicons.glyphMap; color: string }> => ({
  in: { label: 'Gelen', icon: 'arrow-down', color: colors.green },
  out: { label: 'Giden', icon: 'arrow-up', color: colors.primaryText },
  missed: { label: 'Cevapsız', icon: 'close', color: colors.red },
});

function CallRow({ call, onCallBack }: { call: CallRowData; onCallBack: () => void }) {
  const u = userById(call.userId);
  const t = useTheme();
  const { colors, gradientDeep } = t;
  const styles = useStyles();
  const dir = callDirOf(t)[call.direction];
  const video = call.kind === 'video';
  return (
    <Pressable style={({ pressed }) => [styles.row, pressed && { backgroundColor: colors.card }]} onPress={() => router.push(`/kullanici/${u.id}`)}>
      <Avatar uri={u.avatar} size={46} online={u.online} />
      <View style={{ flex: 1, gap: 3 }}>
        <Text style={[styles.name, call.direction === 'missed' && { color: colors.red }]} numberOfLines={1}>
          {u.name}
        </Text>
        {/* Wraps instead of cutting: what the call cost or earned comes last. The icons stay on the first line. */}
        <View style={{ flexDirection: 'row', alignItems: 'flex-start', gap: 4 }}>
          <Ionicons name={dir.icon} size={12} color={dir.color} style={{ marginTop: 2 }} />
          <Ionicons name={video ? 'videocam' : 'call'} size={12} color={colors.textDim} style={{ marginTop: 2 }} />
          <Text style={styles.last} numberOfLines={3}>
            {`${dir.label} ${video ? 'görüntülü' : 'sesli'} arama`}
            {call.duration > 0 ? ` · ${formatDuration(call.duration)}` : ''}
            {/* Live calls only: how an unanswered call ended, and what it cost or earned. */}
            {call.note ? ` · ${call.note}` : ''}
            {call.money ? ` · ${call.money}` : ''}
          </Text>
        </View>
      </View>
      <View style={{ alignItems: 'flex-end', gap: 6 }}>
        <Text style={styles.time}>{call.time}</Text>
        <Pressable onPress={onCallBack} hitSlop={6} accessibilityLabel={`${u.name} kişisini geri ara`}>
          <LinearGradient colors={gradientDeep} style={styles.roundBtn}>
            <Ionicons name={video ? 'videocam' : 'call'} size={16} color="#fff" />
          </LinearGradient>
        </Pressable>
      </View>
    </Pressable>
  );
}

const useStyles = makeStyles(({ colors, lift, dark }) => ({
  topBar: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    paddingHorizontal: 16,
  },
  // The magnifier and the menu: they never scroll away with the tabs.
  topIcons: { flexDirection: 'row', alignItems: 'center', gap: 18 },
  // Tight enough that three tabs and the menu fit a 360-wide phone without touching.
  tabs: { flexDirection: 'row', gap: 14, alignItems: 'flex-end' },
  tabBtn: { alignItems: 'center', gap: 5, paddingVertical: 6 },
  tabText: { color: colors.textDim, fontSize: 15, fontWeight: '600' },
  tabTextActive: { color: colors.text, fontSize: 20, fontWeight: '800' },
  tabLine: {
    width: 18,
    height: 3,
    borderRadius: 2,
    backgroundColor: 'transparent',
  },
  tabLabel: { flexDirection: 'row', alignItems: 'flex-start', gap: 3 },
  // Inline beside the label so it takes its own space instead of covering the next tab.
  tabBadge: {
    backgroundColor: colors.red,
    borderRadius: 9,
    minWidth: 18,
    height: 18,
    alignItems: 'center',
    justifyContent: 'center',
    paddingHorizontal: 4,
  },
  hubs: { flexDirection: 'row', gap: 8, paddingHorizontal: 16, paddingTop: 12 },
  // Compact (owners, 25 Nov 2026): the 46 px picture over a two-line title and a two-line note, no word cut on a narrow phone.
  hub: { height: 134, borderRadius: 18, borderWidth: 2, overflow: 'hidden', paddingHorizontal: 8, paddingVertical: 10, justifyContent: 'space-between' },
  hubTitle: { color: '#fff', fontSize: 15, lineHeight: 18, fontWeight: '800', textShadowColor: 'rgba(0,0,0,0.25)', textShadowOffset: { width: 0, height: 1 }, textShadowRadius: 2 },
  hubSub: { color: 'rgba(255,255,255,0.9)', fontSize: 11.5, lineHeight: 14 },
  hubSweep: { position: 'absolute', width: 220, height: 120, borderRadius: 110, borderWidth: 1, borderColor: 'rgba(255,255,255,0.22)', left: -30, bottom: -78, transform: [{ rotate: '-14deg' }] },
  hubSweep2: { left: 10, bottom: -92, borderColor: 'rgba(255,255,255,0.14)' },
  hubBadge: { position: 'absolute', top: 8, right: 8 },
  chipRow: { flexDirection: 'row', alignItems: 'center', gap: 6, paddingRight: 12, paddingTop: 3 },
  chips: { flexDirection: 'row', alignItems: 'center', gap: 6, paddingLeft: 16, paddingRight: 4, paddingVertical: 10 },
  chip: {
    height: 34,
    justifyContent: 'center',
    paddingHorizontal: 12,
    borderRadius: 999,
    overflow: 'hidden',
    backgroundColor: dark ? 'rgba(255,255,255,0.08)' : 'rgba(255,255,255,0.78)',
    borderWidth: 1.5,
    borderColor: 'rgba(176,140,255,0.85)',
  },
  chipActive: { borderColor: 'rgba(255,255,255,0.9)', boxShadow: '0 0 6px rgba(255,40,170,0.55)' },
  chipText: { color: dark ? colors.text : '#4A1650', fontSize: 13.5, fontWeight: '700' },
  chipTextOn: { color: '#fff', textShadowColor: 'rgba(120,0,70,0.4)', textShadowOffset: { width: 0, height: 1 }, textShadowRadius: 2 },
  systemCard: {
    marginHorizontal: 12,
    marginTop: 6,
    marginBottom: 6,
    backgroundColor: colors.card,
    borderRadius: 18,
    overflow: 'hidden',
    ...lift,
  },
  sysRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 12,
    paddingHorizontal: 12,
    paddingVertical: 8,
  },
  sysRight: { flexDirection: 'row', alignItems: 'center', gap: 6 },
  sysIcon: {
    width: 40,
    height: 40,
    borderRadius: 20,
    alignItems: 'center',
    justifyContent: 'center',
  },
  sep: {
    height: StyleSheet.hairlineWidth,
    backgroundColor: colors.border,
    marginLeft: 70,
  },
  roomCover: {
    width: 46,
    height: 46,
    borderRadius: 10,
    backgroundColor: colors.cardAlt,
  },
  empty: {
    color: colors.textDim,
    textAlign: 'center',
    marginTop: 40,
    paddingHorizontal: 24,
  },
  emptyLink: { color: colors.primaryText, fontWeight: '700', marginTop: 0, paddingHorizontal: 0 },
  sectionNote: {
    color: colors.textDim,
    fontSize: 12,
    paddingHorizontal: 16,
    paddingTop: 12,
    paddingBottom: 4,
  },
  // Ten people on a screen (owners, 26 Nov 2026: 8.5 showed): a 46-point photo and 7.5 above and below.
  row: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 11,
    paddingHorizontal: 16,
    paddingVertical: 7.5,
  },
  name: { color: colors.text, fontWeight: '700', fontSize: 15, flexShrink: 1 },
  last: { color: colors.textDim, fontSize: 13, flexShrink: 1 },
  time: { color: colors.textDim, fontSize: 12 },
  pickAction: { color: colors.primary, fontWeight: '700', fontSize: 15 },
  pickCount: { flex: 1, textAlign: 'center', color: colors.text, fontWeight: '800', fontSize: 16 },
  pickBar: { position: 'absolute', left: 0, right: 0, bottom: 0, padding: 16, backgroundColor: colors.bg, borderTopWidth: StyleSheet.hairlineWidth, borderTopColor: colors.border },
  pickDelete: { height: 48, borderRadius: 24, backgroundColor: '#DC2626', flexDirection: 'row', alignItems: 'center', justifyContent: 'center', gap: 8 },
  pickDeleteText: { color: '#fff', fontWeight: '800', fontSize: 16 },
  badge: {
    backgroundColor: colors.red,
    borderRadius: 10,
    minWidth: 20,
    height: 20,
    alignItems: 'center',
    justifyContent: 'center',
    paddingHorizontal: 5,
  },
  avatarBadge: {
    position: 'absolute',
    top: -3,
    right: -4,
    borderWidth: 2,
    borderColor: colors.bg,
    minWidth: 22,
    height: 22,
    borderRadius: 11,
  },
  badgeText: { color: '#fff', fontSize: 12, fontWeight: '700' },
  intimacy: { flexDirection: 'row', alignItems: 'center', gap: 4, marginLeft: 2 },
  intimacyText: { color: colors.pink, fontSize: 12, fontWeight: '700' },
  roundBtn: {
    width: 36,
    height: 36,
    borderRadius: 18,
    alignItems: 'center',
    justifyContent: 'center',
    backgroundColor: colors.primary,
  },
}));
