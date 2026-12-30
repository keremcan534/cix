import Ionicons from '@expo/vector-icons/Ionicons';
import * as ImagePicker from 'expo-image-picker';
import { LinearGradient } from 'expo-linear-gradient';
import { router } from '@/lib/router';
import { useEffect, useRef, useState, type ComponentRef } from 'react';
import { ActivityIndicator, FlatList, Image, Modal, Pressable, RefreshControl, ScrollView, View, type NativeScrollEvent, type NativeSyntheticEvent } from 'react-native';
import { KeyboardAvoid } from '@/components/keyboard-avoid';
import { SafeAreaView, useSafeAreaInsets } from 'react-native-safe-area-context';

import { Text, TextInput } from '@/components/text';
import { Art } from '@/components/Art';
import { ContactNote } from '@/components/contact-note';
import type { Sent } from '@/components/moments/comments-sheet';
import { addDemoMoment, useDemoMomentCards, useDemoMoments } from '@/components/moments/demo-moments';
import { useLiveMomentCards, useMomentChanges, useMyNewMoments } from '@/components/moments/live-moments';
import { useMomentStyles } from '@/components/moments/styles';
import { useKeyboardOpen } from '@/components/moments/use-keyboard-open';
import { FramedAvatar, GradientButton, StateIcon } from '@/components/ui';
import { ShareFab, useFabCollapse } from '@/components/share-fab';
import type { User } from '@/data/mock';
import { MOMENT_TOPICS, agoMinutes } from '@/data/social-ui';
import { showAlert } from '@/lib/alert';
import { newRef } from '@/lib/api';
import { newCell } from '@/lib/cell';
import { contactRefusal } from '@/lib/contact-filter';
import { liveMode, message, toLocal } from '@/lib/live';
import * as live from '@/lib/live/moments';
import type { PickedImage } from '@/lib/live/profile';
import { nearEnd } from '@/lib/near-end';
import { useApp } from '@/store';
import { useTheme } from '@/theme';
import { EndLoader } from '@/components/fx/end-loader';
import { PostSkeleton, Skeletons } from '@/components/fx/skeleton';
import { shown as inLang } from '@/lib/i18n';

const TABS = ['Önerilen', 'Arkadaşlar', 'Son'] as const;
type Tab = (typeof TABS)[number];

// A live build shows the server's Anlar (lib/live/moments): real posts, likes, comments and reports. The prototype
// keeps its sample feed, which never leaves this phone.
export default function MomentsScreen() {
  return liveMode() ? <LiveMoments /> : <DemoMoments />;
}

function DemoMoments() {
  const { bump, blocked, following, me } = useApp();
  const [tab, setTab] = useState<Tab>('Önerilen');
  const [topic, setTopic] = useState<string | null>(null);
  const moments = useDemoMoments();
  const { card, sheets } = useDemoMomentCards();
  const [composing, setComposing] = useState(false);
  const fab = useFabCollapse();
  const { colors } = useTheme();
  const styles = useMomentStyles();

  let feed = moments.filter((m) => !blocked.has(m.userId));
  if (tab === 'Arkadaşlar') feed = feed.filter((m) => m.userId === 'me' || following.has(m.userId));
  if (topic) feed = feed.filter((m) => m.topicId === topic);
  if (tab === 'Son') feed = [...feed].sort((a, b) => agoMinutes(a.time) - agoMinutes(b.time));

  const post = (text: string, image: PickedImage | undefined, topicId: string | undefined) => {
    addDemoMoment({ text, image: image?.uri, topicId });
    setComposing(false);
    bump('moments');
  };

  return (
    <SafeAreaView style={{ flex: 1, backgroundColor: colors.bg }} edges={['top']}>
      <FeedHeader tab={tab} onTab={setTab} />

      <FlatList
        data={feed}
        // Three screens each way are plenty, as on Odalar; the default keeps ten each way drawn.
        windowSize={7}
        keyExtractor={(m) => m.id}
        contentContainerStyle={{ paddingBottom: 100 }}
        onScroll={fab.onScroll}
        scrollEventThrottle={32}
        ListHeaderComponent={
          <>
            <ComposeBar me={me} onPress={() => setComposing(true)} />
            <TopicStrip topic={topic} onTopic={setTopic} />
          </>
        }
        ListEmptyComponent={
          <View style={styles.empty}>
            <StateIcon name={tab === 'Arkadaşlar' ? 'people-outline' : 'moon-outline'} />
            <Text style={{ color: colors.textDim, textAlign: 'center' }}>
              {tab === 'Arkadaşlar' ? 'Takip ettiklerinin anları burada görünür.' : 'Bu konuda henüz an yok. İlk paylaşan sen ol!'}
            </Text>
            {tab === 'Arkadaşlar' && (
              <GradientButton title="Yeni insanlar keşfet" onPress={() => router.push('/(tabs)/kesfet')} />
            )}
          </View>
        }
        ItemSeparatorComponent={Separator}
        renderItem={({ item }) => <>{card(item)}</>}
      />

      <ShareFab collapsed={fab.collapsed} onPress={() => setComposing(true)} />

      <Composer visible={composing} onClose={() => setComposing(false)} onPost={post} />
      {sheets}
    </SafeAreaView>
  );
}

const FEED_TAB: Record<Tab, live.FeedTab> = { Arkadaşlar: 'friends', Önerilen: 'popular', Son: 'recent' };
/** The server's page size (moments.mjs): a full page means older posts may follow. */
const PAGE = 50;

/** Why the Paylaş button doesn't open the composer below Yankı Lv.5 (the server counts the points). */
function charmGate(p: live.Posting) {
  showAlert(
    `Yankı Lv.${p.needLevel} gerekli`,
    `Paylaşım Yankı Lv.${p.needLevel} ile açılır. Yankı puanın: ${p.points.toLocaleString('tr-TR')} / ${p.need.toLocaleString('tr-TR')}.`,
    [
      { text: 'Tamam', style: 'cancel' },
      { text: 'Yankı seviyem', onPress: () => router.push('/seviye?tab=charm') },
    ],
  );
}

// The server's Anlar. A post or comment shows once the server has taken it (and stays in the composer if it
// didn't); a like shows at once and goes back if the server refuses it.
function LiveMoments() {
  const { bump, blocked, me } = useApp();
  const [tab, setTab] = useState<Tab>('Önerilen');
  const [topic, setTopic] = useState<string | null>(null);
  const [items, setItems] = useState<live.LiveMoment[] | null>(null);
  const [failed, setFailed] = useState<string | null>(null);
  const [refreshing, setRefreshing] = useState(false);
  const [hasMore, setHasMore] = useState(false);
  const [composing, setComposing] = useState(false);
  // Whether I may post (Yankı Lv.5 or staff), from the latest feed; null until the server says.
  const [posting, setPosting] = useState<live.Posting | null>(null);
  const { card, sheets } = useLiveMomentCards(items);
  useMomentChanges(setItems);
  useMyNewMoments(setItems, !topic);
  const fab = useFabCollapse();
  const [near] = useState(() => newCell(false));
  const onScroll = (e: NativeSyntheticEvent<NativeScrollEvent>) => {
    fab.onScroll(e);
    near.set(nearEnd(e.nativeEvent));
  };
  const { colors } = useTheme();
  const styles = useMomentStyles();
  // Only the newest load fills the list (a tab tapped while a slower one is still on its way).
  const loadId = useRef(0);
  const paging = useRef(false);
  // A post sent again after a failure keeps its request id, so the server stores it once.
  const postRef = useRef<string | null>(null);

  // `nonce` loads the same tab again (pull to refresh, Tekrar dene); `pulled` makes a failed refresh say so,
  // since the list keeps what it had.
  const [nonce, setNonce] = useState(0);
  const pulled = useRef(false);
  useEffect(() => {
    const id = ++loadId.current;
    live
      .feedPage({ tab: FEED_TAB[tab], topic })
      .then(
        ({ moments: page, posting: may }) => {
          if (id !== loadId.current) return;
          setItems(page);
          if (may) setPosting(may);
          setFailed(null);
          setHasMore(tab !== 'Önerilen' && page.length >= PAGE);
        },
        (e) => {
          if (id !== loadId.current) return;
          setFailed(message(e));
          if (pulled.current) showAlert('Yenilenemedi', 'Bağlantını kontrol edip tekrar dene.');
        },
      )
      .finally(() => {
        if (id !== loadId.current) return;
        pulled.current = false;
        setRefreshing(false);
      });
  }, [tab, topic, nonce]);

  const pickTab = (t: Tab) => {
    if (t === tab) return;
    setTab(t);
    setItems(null);
    setFailed(null);
  };
  const pickTopic = (t: string | null) => {
    setTopic(t);
    setItems(null);
    setFailed(null);
  };
  const refresh = () => {
    pulled.current = true;
    setRefreshing(true);
    setNonce((n) => n + 1);
  };
  const retry = () => {
    setFailed(null);
    setNonce((n) => n + 1);
  };

  const loadMore = async () => {
    const last = items?.[items.length - 1];
    if (!hasMore || !last || paging.current) return;
    paging.current = true;
    const id = loadId.current;
    try {
      const page = await live.feed({ tab: FEED_TAB[tab], topic, before: last.id });
      if (id !== loadId.current) return;
      setItems((cur) => [...(cur ?? []), ...page.filter((m) => !cur?.some((c) => c.id === m.id))]);
      setHasMore(page.length >= PAGE);
    } catch {
      // The next scroll to the end tries again.
    } finally {
      paging.current = false;
    }
  };

  const post = async (text: string, image: PickedImage | undefined, topicId: string | undefined) => {
    postRef.current ??= newRef();
    try {
      const m = await live.post(text, image ?? null, topicId ?? null, postRef.current);
      postRef.current = null;
      setComposing(false);
      bump('moments');
      if (!topic || m.topic === topic) setItems((cur) => [m, ...(cur ?? []).filter((x) => x.id !== m.id)]);
      return true;
    } catch (e) {
      const gate = live.postingRefusal(e);
      if (gate) {
        setPosting(gate);
        setComposing(false);
        charmGate(gate);
      } else showAlert(image ? 'An paylaşılamadı' : 'Paylaşılamadı', message(e));
      return false;
    }
  };
  const startPost = () => (posting && !posting.allowed ? charmGate(posting) : setComposing(true));

  const shown = (items ?? []).filter((m) => !blocked.has(toLocal(m.author.id)));

  return (
    <SafeAreaView style={{ flex: 1, backgroundColor: colors.bg }} edges={['top']}>
      <FeedHeader tab={tab} onTab={pickTab} />

      <FlatList
        data={shown}
        // Three screens each way are plenty, as on Odalar: the default kept ten each way of cards and their photos
        // drawn, each drawn again at every like.
        windowSize={7}
        keyExtractor={(m) => m.id}
        contentContainerStyle={{ paddingBottom: 100 }}
        onScroll={onScroll}
        scrollEventThrottle={32}
        ListHeaderComponent={
          <>
            <ComposeBar me={me} onPress={startPost} lockedBelow={posting && !posting.allowed ? posting.needLevel : undefined} />
            <TopicStrip topic={topic} onTopic={pickTopic} showViews={false} />
          </>
        }
        refreshControl={<RefreshControl refreshing={refreshing} onRefresh={refresh} tintColor={colors.primary} colors={[colors.primary]} />}
        onEndReached={loadMore}
        onEndReachedThreshold={0.5}
        ListFooterComponent={hasMore && shown.length > 0 ? <EndLoader near={near} /> : undefined}
        ListEmptyComponent={
          items === null && !failed ? (
            <Skeletons count={2} gap={24} style={{ paddingTop: 8 }}>
              <PostSkeleton />
            </Skeletons>
          ) : failed ? (
            <View style={styles.empty}>
              <StateIcon name="cloud-offline-outline" />
              <Text style={{ color: colors.textDim, textAlign: 'center' }}>Anlar yüklenemedi. {failed}</Text>
              <GradientButton title="Tekrar dene" onPress={retry} />
            </View>
          ) : (
            <View style={styles.empty}>
              <StateIcon name={tab === 'Arkadaşlar' ? 'people-outline' : 'moon-outline'} />
              <Text style={{ color: colors.textDim, textAlign: 'center' }}>
                {tab === 'Arkadaşlar' ? 'Takip ettiklerinin anları burada görünür.' : topic ? 'Bu konuda henüz an yok. İlk paylaşan sen ol!' : 'Henüz an yok. İlk paylaşan sen ol!'}
              </Text>
              {tab === 'Arkadaşlar' && (
                <GradientButton title="Yeni insanlar keşfet" onPress={() => router.push('/(tabs)/kesfet')} />
              )}
            </View>
          )
        }
        ItemSeparatorComponent={Separator}
        renderItem={({ item }) => <>{card(item)}</>}
      />

      <ShareFab collapsed={fab.collapsed} locked={!!posting && !posting.allowed} onPress={startPost} />

      <Composer visible={composing} onClose={() => setComposing(false)} onPost={post} />
      {sheets}
    </SafeAreaView>
  );
}

/** Arkadaşlar · Önerilen · Son, and the bell. */
function FeedHeader({ tab, onTab }: { tab: Tab; onTab: (t: Tab) => void }) {
  const { notifications } = useApp();
  const { colors } = useTheme();
  const styles = useMomentStyles();
  const unread = notifications.filter((n) => !n.read).length;
  const strip = useRef<ComponentRef<typeof ScrollView>>(null);
  return (
    <View style={styles.header}>
      {/* The tabs scroll on a narrow phone, so the bell stays on screen. Every tab keeps its underline's room: the words share a baseline. */}
      <ScrollView
        ref={strip}
        horizontal
        showsHorizontalScrollIndicator={false}
        style={{ flex: 1 }}
        contentContainerStyle={{ gap: 20, alignItems: 'flex-end' }}
        // The chosen tab's word grows: where the strip is too short, it is brought fully into view.
        onContentSizeChange={() => (tab === TABS[0] ? strip.current?.scrollTo({ x: 0 }) : strip.current?.scrollToEnd())}
      >
        {TABS.map((t) => (
          <Pressable key={t} onPress={() => onTab(t)} style={styles.tabBtn}>
            <Text style={[styles.tab, t === tab && styles.tabActive]}>{inLang(t)}</Text>
            <View style={[styles.underline, t !== tab && { opacity: 0 }]} />
          </Pressable>
        ))}
      </ScrollView>
      <Pressable onPress={() => router.push('/bildirimler')} hitSlop={10} style={{ marginTop: 10 }} accessibilityRole="button" accessibilityLabel={unread > 0 ? `Bildirimler, ${unread} yeni` : 'Bildirimler'}>
        <Ionicons name="notifications-outline" size={25} color={colors.text} />
        {unread > 0 && (
          <View style={styles.badge}>
            <Text style={styles.badgeText}>{unread > 99 ? '99+' : unread}</Text>
          </View>
        )}
      </Pressable>
    </View>
  );
}

/** The row above the feed that says where a post starts (the Paylaş button does the same). */
/** `lockedBelow`: posting opens at this Yankı level (the server said I'm below it). */
function ComposeBar({ me, onPress, lockedBelow }: { me: User; onPress: () => void; lockedBelow?: number }) {
  const { colors } = useTheme();
  const styles = useMomentStyles();
  return (
    <Pressable style={styles.composeBar} onPress={onPress} accessibilityRole="button" accessibilityLabel={lockedBelow ? `Paylaşım Yankı Lv.${lockedBelow} ile açılır` : 'Yeni an paylaş'}>
      <FramedAvatar uri={me.avatar} size={38} />
      <Text style={styles.composeHint} numberOfLines={1}>
        {lockedBelow ? `Paylaşım Yankı Lv.${lockedBelow} ile açılır` : 'Bugün neler oluyor? Bir an paylaş…'}
      </Text>
      <Ionicons name={lockedBelow ? 'lock-closed-outline' : 'image-outline'} size={22} color={colors.primaryText} />
    </Pressable>
  );
}

function Separator() {
  const { colors } = useTheme();
  return <View style={{ height: 1, backgroundColor: colors.border, marginHorizontal: 16 }} />;
}

/** The topic cards above the feed; tapping one filters by it, tapping it again shows all. The view counts are the
 * prototype's sample figures, so a live build leaves them out. */
function TopicStrip({ topic, onTopic, showViews = true }: { topic: string | null; onTopic: (t: string | null) => void; showViews?: boolean }) {
  const { colors } = useTheme();
  const styles = useMomentStyles();
  return (
    <View>
      <ScrollView horizontal showsHorizontalScrollIndicator={false} contentContainerStyle={styles.topics}>
        {MOMENT_TOPICS.map((t) => (
          <Pressable key={t.id} onPress={() => onTopic(topic === t.id ? null : t.id)}>
            <LinearGradient
              colors={t.colors}
              start={{ x: 0, y: 0 }}
              end={{ x: 1, y: 1 }}
              style={[styles.topic, topic === t.id && styles.topicActive, topic && topic !== t.id && { opacity: 0.55 }]}
            >
              {/* Title on the left, the topic's picture big on the right: neither runs into the other. */}
              <View style={styles.topicText}>
                <Text style={styles.topicTitle} numberOfLines={2}>
                  # {t.title}
                </Text>
                {showViews && (
                  <View style={{ flexDirection: 'row', alignItems: 'center', gap: 4 }}>
                    <Ionicons name="eye-outline" size={12} color="rgba(255,255,255,0.8)" />
                    <Text style={styles.topicViews}>{t.views}</Text>
                  </View>
                )}
              </View>
              {t.art ? <Art name={t.art} size={52} /> : <Text style={styles.topicEmoji}>{t.emoji}</Text>}
            </LinearGradient>
          </Pressable>
        ))}
      </ScrollView>
      {topic && (
        <View style={styles.topicFilter}>
          <Text style={{ color: colors.text, fontWeight: '700', flex: 1 }}># {MOMENT_TOPICS.find((t) => t.id === topic)?.title}</Text>
          <Pressable onPress={() => onTopic(null)} hitSlop={8}>
            <Text style={{ color: colors.primaryText, fontWeight: '700', fontSize: 12 }}>Tümünü göster</Text>
          </Pressable>
        </View>
      )}
    </View>
  );
}

function Composer({ visible, onClose, onPost }: { visible: boolean; onClose: () => void; onPost: (text: string, image: PickedImage | undefined, topicId: string | undefined) => Sent }) {
  const [draft, setDraft] = useState('');
  // Why the text was not shared (contact details, lib/contact-filter); cleared as soon as it changes.
  const [refused, setRefused] = useState<string | null>(null);
  const edit = (next: string) => {
    setDraft(next);
    setRefused(null);
  };
  const [image, setImage] = useState<PickedImage | undefined>();
  const [topicId, setTopicId] = useState<string | undefined>();
  const [busy, setBusy] = useState(false);
  const { colors } = useTheme();
  const styles = useMomentStyles();
  // Android modals draw edge to edge: keep the last row above the navigation bar.
  const insets = useSafeAreaInsets();
  const paddingBottom = useKeyboardOpen() ? 12 : Math.max(34, insets.bottom + 8);

  const pickImage = async () => {
    const res = await ImagePicker.launchImageLibraryAsync({ mediaTypes: ['images'], quality: 0.7 });
    const a = !res.canceled ? res.assets[0] : undefined;
    if (a) setImage({ uri: a.uri, mimeType: a.mimeType });
  };

  const submit = async () => {
    if (busy) return;
    if (!draft.trim() && !image) return showAlert('Boş an paylaşılamaz', 'Bir şeyler yaz ya da fotoğraf ekle.');
    const refusal = contactRefusal(draft.trim(), 'moment.post');
    if (refusal) return setRefused(refusal);
    setBusy(true);
    try {
      if ((await onPost(draft.trim(), image, topicId)) === false) return;
    } finally {
      setBusy(false);
    }
    setDraft('');
    setImage(undefined);
    setTopicId(undefined);
  };

  return (
    <Modal visible={visible} animationType="slide" transparent onRequestClose={onClose}>
      <KeyboardAvoid style={[styles.sheetWrap, { paddingTop: insets.top }]}>
        <Pressable style={{ flex: 1 }} onPress={onClose} />
        <View style={[styles.sheet, { paddingBottom }]}>
          <Text style={styles.sheetTitle}>Yeni an paylaş</Text>
          {/* Only the writing area gives way above the keyboard: the topics and Paylaş stay in view. */}
          <ScrollView style={{ flexGrow: 0, flexShrink: 1 }} contentContainerStyle={{ gap: 12 }} keyboardShouldPersistTaps="handled">
            <TextInput
              value={draft}
              onChangeText={edit}
              placeholder="Neler oluyor?"
              placeholderTextColor={colors.textDim}
              multiline
              maxLength={1000}
              style={styles.composeInput}
              autoFocus
            />
            <ContactNote text={refused} style={styles.contactNote} />
            {image && (
              <View style={{ alignSelf: 'flex-start' }}>
                <Image source={{ uri: image.uri }} style={styles.preview} />
                <Pressable style={styles.removeImage} onPress={() => setImage(undefined)} hitSlop={12} accessibilityRole="button" accessibilityLabel="Fotoğrafı kaldır">
                  <Ionicons name="close" size={14} color="#fff" />
                </Pressable>
              </View>
            )}
          </ScrollView>
          {/* The keyboard is up here: the first tap on a topic picks it instead of only closing the keyboard. */}
          <ScrollView horizontal showsHorizontalScrollIndicator={false} keyboardShouldPersistTaps="handled" style={{ flexGrow: 0, flexShrink: 0 }} contentContainerStyle={{ gap: 8 }}>
            {MOMENT_TOPICS.map((t) => (
              <Pressable key={t.id} onPress={() => setTopicId((cur) => (cur === t.id ? undefined : t.id))} style={[styles.topicChip, topicId === t.id && styles.topicChipActive]}>
                <Text style={[styles.topicChipText, topicId === t.id && { color: colors.text }]}># {t.title}</Text>
              </Pressable>
            ))}
          </ScrollView>
          <View style={{ flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center' }}>
            <Pressable onPress={pickImage} hitSlop={8} style={{ flexDirection: 'row', alignItems: 'center', gap: 6 }}>
              <Ionicons name="image-outline" size={24} color={colors.textDim} />
              <Text style={{ color: colors.textDim, fontSize: 13 }}>Fotoğraf</Text>
            </Pressable>
            <View style={{ flexDirection: 'row', gap: 10, alignItems: 'center' }}>
              <Pressable onPress={onClose} hitSlop={{ top: 13, bottom: 13, left: 8, right: 5 }}>
                <Text style={{ color: colors.textDim }}>Vazgeç</Text>
              </Pressable>
              {busy ? <ActivityIndicator color={colors.primary} style={{ paddingHorizontal: 22 }} /> : <GradientButton small title="Paylaş" onPress={submit} />}
            </View>
          </View>
        </View>
      </KeyboardAvoid>
    </Modal>
  );
}
