// Aile sohbeti in a live build (lib/live/family → server/api/family-chat.mjs, Aile Faz 2): the family's chat with
// answers, @names, photos, voice notes, a shared room, announcements and the pinned bar; Aile Asistanı's cards and the
// system's lines; a long press to answer, pin, delete or mute (lib/family-chat-core decides what it offers, the server
// decides again); gifts to members. New lines come on the live line ('family_chat', only to a newer app that asked);
// a slower poll covers a line that is down. The demo build keeps app/kabile's sample chat.
import Ionicons from '@expo/vector-icons/Ionicons';
import { RecordingPresets, requestRecordingPermissionsAsync, useAudioRecorder, type RecordingOptions } from 'expo-audio';
import * as ImagePicker from 'expo-image-picker';
import { LinearGradient } from 'expo-linear-gradient';
import { useFocusEffect } from 'expo-router';
import { router } from '@/lib/router';
import { memo, useCallback, useEffect, useMemo, useRef, useState, type ComponentRef } from 'react';
import { ActivityIndicator, FlatList, Linking, Platform, Pressable, View } from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';

import { ActionSheet, type SheetOption } from '@/components/ActionSheet';
import { MemberPicker, useFamilyGift } from '@/components/family-center-live';
import { RankBadge } from '@/components/family-ui';
import { rankOfServer } from '@/components/rank/use-rank-look';
import { useTierName } from '@/components/rank/rank-badge';
import { KeyboardAvoid } from '@/components/keyboard-avoid';
import { FadeImage } from '@/components/photo';
import { PhotoViewer } from '@/components/photo-viewer';
import { BubbleSkin, DRESSED, rankDressOf } from '@/components/fx/dressed-bubble';
import type { BubbleDress } from '@/data/bubbles';
import { EmojiText } from '@/components/ReactionArt';
import { RoomShareChip } from '@/components/room-share-chip';
import { SwipeReply } from '@/components/swipe-reply';
import { Text, TextInput } from '@/components/text';
import { MentionPicks } from '@/components/mention-picks';
import { Avatar, GradientButton, Header } from '@/components/ui';
import { CHAT_GIFT_IDS, KABILE_ROUTES } from '@/data/kabile';
import { GIFTS } from '@/data/mock';
import { showAlert } from '@/lib/alert';
import { ApiError, translateFamilyLine } from '@/lib/api';
import { mixWithVoices } from '@/lib/audio-mode';
import { useClip } from '@/lib/clip-player';
import { tellCut } from '@/lib/voice-cut';
import { createTake, takeEnd, type Take } from '@/lib/voice-take';
import { takeTurn } from '@/lib/dm-voice-core';
// A line's time as HH:MM without Intl (about 1 ms a call on Hermes, once per line on every redraw).
import { clockOf } from '@/lib/dm-thread';
import { onWebEnter } from '@/lib/enter-sends';
import * as core from '@/lib/family-chat-core';
import { tapHaptic } from '@/lib/haptics';
import { message, myServerId } from '@/lib/live';
import * as fam from '@/lib/live/family';
import { lineOpen, onLine } from '@/lib/live/live-line';
import { useLooks } from '@/lib/live/looks';
import { refreshRank, useMyRank } from '@/lib/live/rank';
import { everyWhileActive } from '@/lib/live/while-active';
import { uploadPhoto } from '@/lib/live/profile';
import { insertMention, mentionedIds, mentionQuery } from '@/lib/room-mention';
import { useHushRoom } from '@/lib/other-sound';
import { getSession } from '@/lib/room-session';
import { makeStyles, useTheme, inMyTone } from '@/theme';
import { voiceAudio } from '@/lib/ios-audio-policy';

const CHAT_GIFTS = GIFTS.filter((g) => CHAT_GIFT_IDS.includes(g.id));
const PRESET: RecordingOptions = { ...RecordingPresets.HIGH_QUALITY, numberOfChannels: 1, bitRate: 64_000 };
/** Canlı ayarlar' default (family_voice_seconds); the server's own limit refuses a longer one with its words. */
const VOICE_MAX_MS = 60_000;
const VOICE_MIN_MS = 1_000;
const NOBODY: Pick<fam.FamilyMay, 'announce' | 'chat'> = { announce: false, chat: false };
const sameDay = (a: string, b: string) => new Date(a).toDateString() === new Date(b).toDateString();
const untilText = (iso: string) => new Date(iso).toLocaleString('tr-TR', { day: 'numeric', month: 'long', hour: '2-digit', minute: '2-digit' });
const toRankPage = () => router.push({ pathname: '/vip', params: { tab: 'noble' } });
/** A line's translation this visit: null text while it is asked; `original`: the original shown again. */
type Translation = { text: string | null; original: boolean };
const openProfile = (id: string) => (id === myServerId() ? router.push('/(tabs)/profil') : router.push(`/kullanici/${id}`));
const ACTION: Record<core.LineAction, { label: string; icon: SheetOption['icon']; destructive?: boolean }> = {
  reply: { label: 'Yanıtla', icon: 'arrow-undo-outline' },
  translate: { label: 'Çevir', icon: 'language-outline' },
  pin: { label: 'Sabitle', icon: 'pin-outline' },
  unpin: { label: 'Sabitlemeyi kaldır', icon: 'pin' },
  delete: { label: 'Sil', icon: 'trash-outline', destructive: true },
  mute: { label: 'Sohbette sustur', icon: 'volume-mute-outline', destructive: true },
  profile: { label: 'Profili gör', icon: 'person-outline' },
};

/** Aile sohbeti: the family's chat, live, with everything a line can carry. */
export function LiveFamilyChat() {
  const styles = useStyles();
  const { colors, semantic } = useTheme();
  const me = myServerId();
  const [detail, setDetail] = useState<fam.FamilyDetail | null>(null);
  const [lines, setLines] = useState<fam.ChatLine[] | null>(null);
  const [pins, setPins] = useState<fam.ChatLine[]>([]);
  const [mutedUntil, setMutedUntil] = useState<string | null>(null);
  const [closed, setClosed] = useState(false);
  const [older, setOlder] = useState<'some' | 'loading' | 'none'>('some');
  const [draft, setDraft] = useState('');
  const [picked, setPicked] = useState<{ id: string; name: string }[]>([]);
  const [replyTo, setReplyTo] = useState<fam.ChatLine | null>(null);
  const [announce, setAnnounce] = useState(false);
  const [sending, setSending] = useState(false);
  const [menuFor, setMenuFor] = useState<fam.ChatLine | null>(null);
  const [muteFor, setMuteFor] = useState<fam.ChatLine | null>(null);
  const [attach, setAttach] = useState(false);
  const [recording, setRecording] = useState(false);
  const [viewing, setViewing] = useState<string | null>(null);
  const [giftPick, setGiftPick] = useState(false);
  const [myRoom, setMyRoom] = useState<fam.MyRoom | null>(null);
  const [pinAt, setPinAt] = useState(0);
  // Aile mesaj çevirisi (Rütbe, server/api/rank-translate.mjs): "Çevir" in a line's menu while my Rütbe gives it, locked
  // ("X ve üzeri rütbelerde açılır") when it is built but not mine, absent while it is "Yakında" (no provider key yet).
  const myRankRights = useMyRank();
  const trRight = myRankRights?.privileges.find((p) => p.key === 'RANK_FAMILY_TRANSLATION');
  const translateState = core.translateRight(trRight?.status);
  const trFrom = useTierName(trRight?.requiredRank ?? 3);
  const [translations, setTranslations] = useState<Record<string, Translation>>({});
  const list = useRef<FlatList<fam.ChatLine>>(null);
  const field = useRef<ComponentRef<typeof TextInput>>(null);
  const shown = useRef<fam.ChatLine[]>([]);
  const readUpTo = useRef(0);
  const atEnd = useRef(true);

  const keep = useCallback((incoming: fam.ChatLine[]) => {
    setLines((cur) => {
      const next = core.mergeLines(cur ?? [], incoming);
      shown.current = next;
      return next;
    });
  }, []);
  const take = useCallback(
    (page: fam.ChatPage) => {
      keep(page.messages);
      // The same pins read again keep the list as it is: a read with nothing new redraws nothing.
      setPins((cur) => (core.sameLines(cur, page.pins) ? cur : page.pins));
      setMutedUntil(page.mutedUntil);
    },
    [keep],
  );
  const pullLatest = useCallback(
    () =>
      fam.chatPage().then(
        (p) => {
          take(p);
          if (shown.current.length < 100) setOlder('none');
        },
        (e) => e instanceof ApiError && e.status === 403 && setClosed(true),
      ),
    [take],
  );
  const pullAfter = useCallback(
    () =>
      fam.chatPage({ after: core.newestId(shown.current) }).then((p) => {
        // A full page after a long absence is only the newest of what was missed: the list starts again from it, and
        // the older ones come from above as usual. Added under the old ones, the lines between never showed.
        if (p.messages.length >= 100) {
          shown.current = [];
          setLines([]);
          setOlder('some');
        }
        take(p);
      }, (e) => e instanceof ApiError && e.status === 403 && setClosed(true)),
    [take],
  );
  const gift = useFamilyGift(CHAT_GIFTS, 'family', () => void pullAfter());

  useEffect(() => {
    void pullLatest();
    fam.family().then(setDetail, () => undefined);
    fam.rooms().then(
      (r) => setMyRoom(r.mine),
      () => undefined,
    );
  }, [pullLatest]);

  // Read on only while this chat is in front: under a profile or a room opened from it, it asked every 4 s for nobody
  // and its new lines counted as read. Coming back reads what was missed: new lines, then deletes and pins.
  const wasFront = useRef(false);
  useFocusEffect(useCallback(() => {
    if (wasFront.current) void pullAfter().then(pullLatest);
    wasFront.current = true;
    // A new line is read after the newest shown; a delete or a pin reads the latest page again.
    const off = onLine((e) => {
      if (e.type !== 'family_chat') return;
      void (core.readFor({ id: e.id }, core.newestId(shown.current)) === 'after' ? pullAfter() : pullLatest());
    });
    let last = Date.now();
    // Only while the app is on screen: in the background the line is closed, and with a room open (its timers go on
    // there) this read every 4 s for no one. Coming back reads once.
    const stop = everyWhileActive(() => {
      // The line brings changes at once: then a slow read now and then for one it missed; without it every 4 s.
      if (lineOpen() && Date.now() - last < 30_000) return;
      last = Date.now();
      void pullAfter();
    }, 4_000);
    return () => {
      off();
      stop();
    };
  }, [pullLatest, pullAfter]));

  // What I've seen is read: Merkez's Sohbet badge and the family's unread count go down.
  useEffect(() => {
    const newest = Number(core.newestId(lines ?? []) ?? 0);
    if (!newest || newest <= readUpTo.current) return;
    readUpTo.current = newest;
    void fam.markRead(String(newest)).catch(() => undefined);
  }, [lines]);

  // The server sends an end only while the mute runs; the next read clears it once it is over.
  const muted = !!mutedUntil;
  const members = useMemo(() => detail?.members ?? [], [detail]);
  const names = useMemo(() => members.map((m) => m.name), [members]);
  const myName = members.find((m) => m.id === me)?.name;
  const rankOf = useCallback((id: string) => members.find((m) => m.id === id)?.rank ?? null, [members]);
  const may = detail?.may ?? NOBODY;
  const others = useMemo(() => members.filter((m) => m.id !== me), [members, me]);
  // The family's page didn't come on opening (a weak network): an "@" asks for its people again.
  const asking = mentionQuery(draft) !== null;
  useEffect(() => {
    if (asking && !detail) fam.family().then(setDetail, () => undefined);
  }, [asking, detail]);
  const name = (p: { id: string; name: string }) => {
    setDraft((d) => insertMention(d, p.name));
    setPicked((xs) => [...xs, { id: p.id, name: p.name }]);
  };
  // A long press on a line opens its options when it has any. The lines get a function that never changes (`onLong`)
  // and reaches this render's check (`longPress`), so they (Row, memo) don't redraw on a keystroke.
  const lineCtx = { me, myRank: detail?.myRank ?? null, may, rankOf, muted, translate: translateState };
  const check = (m: fam.ChatLine) => void (core.lineActions(m, lineCtx).length && setMenuFor(m));
  const longPress = useRef(check);
  useEffect(() => {
    longPress.current = check;
  });
  const onLong = useCallback((m: fam.ChatLine) => longPress.current(m), []);

  // A long press on someone's photo writes "@Name " into the line (owners, 27 Dec 2026).
  const callOut = (p: { id: string; name: string }) => {
    if (muted || recording) return;
    if (detail && !rankOf(p.id)) return showAlert(p.name, 'Artık ailede değil; ondan bahsedemezsin.');
    tapHaptic();
    name(p);
    field.current?.focus();
  };
  const callOutRef = useRef(callOut);
  useEffect(() => {
    callOutRef.current = callOut;
  });
  const onName = useCallback((p: { id: string; name: string }) => callOutRef.current(p), []);

  const deliver = async (extra: fam.ChatSend) => {
    const text = draft.trim();
    const body: fam.ChatSend = { ...extra };
    if (text && !extra.voice) body.text = text;
    if (replyTo) body.replyTo = replyTo.id;
    const mentions = mentionedIds(text, picked, others);
    if (mentions.length) body.mentions = mentions;
    const loud = announce && !extra.image && !extra.voice && !extra.room;
    if (loud) body.announce = true;
    setSending(true);
    try {
      const m = await fam.send(body);
      // What was typed while it was on its way stays.
      if (!extra.voice) setDraft((d) => (d.trim() === text ? '' : d));
      setPicked([]);
      setReplyTo(null);
      setAnnounce(false);
      atEnd.current = true;
      keep([m]);
      if (loud) void pullLatest();
    } catch (e) {
      showAlert('Gönderilemedi', message(e));
      if (e instanceof ApiError && e.data?.code === 'family_muted') void pullLatest();
    } finally {
      setSending(false);
    }
  };
  const sendText = () => {
    if (!draft.trim() || sending || muted) return;
    void deliver({});
  };
  const sendPhoto = async () => {
    setAttach(false);
    const r = await ImagePicker.launchImageLibraryAsync({ mediaTypes: ['images'], quality: 0.8 });
    if (r.canceled || !r.assets?.[0]) return;
    setSending(true);
    let url: string;
    try {
      url = await uploadPhoto('familychat', r.assets[0]);
    } catch (e) {
      setSending(false);
      return showAlert('Fotoğraf gönderilemedi', message(e));
    }
    await deliver({ image: url });
  };
  const sendVoice = async (uri: string) => {
    setRecording(false);
    setSending(true);
    let url: string;
    try {
      url = await fam.uploadVoice(uri);
    } catch (e) {
      setSending(false);
      return showAlert('Sesli mesaj gönderilemedi', message(e));
    }
    await deliver({ voice: url });
  };
  const startVoice = async () => {
    setAttach(false);
    if (Platform.OS === 'web') return showAlert('Telefonda kaydedilir', 'Sesli mesajı uygulamadan, telefonunla kaydet.');
    // The room holds the microphone: recording beside it would cut voices or the room's own sound.
    const room = getSession().session;
    if (room && room.status !== 'ended') return showAlert('Odadasın', 'Odadayken sesli mesaj kaydedilemez. Önce odadan çık.');
    // A call holds it the same way (on iPhone recording beside it took the call's sound to the earpiece or failed).
    if (voiceAudio.held() > 0) return showAlert('Görüşmedesin', 'Görüşme sürerken ses kaydı yapılamaz. Görüşme bitince kaydet.');
    const perm = await requestRecordingPermissionsAsync().catch(() => null);
    if (!perm?.granted)
      return showAlert('Mikrofon izni gerekli', 'Sesli mesaj için mikrofon izni ver.', [
        { text: 'Vazgeç', style: 'cancel' },
        { text: 'Ayarları aç', onPress: () => void Linking.openSettings() },
      ]);
    setRecording(true);
  };
  const shareRoom = () => {
    setAttach(false);
    if (myRoom) void deliver({ room: myRoom.id });
  };

  /** Why Çevir is locked for me now, in words that say what to do. */
  const lockedWhy = () =>
    trRight?.status === 'expired'
      ? 'Rütbenin süresi bitti; aile mesaj çevirisi için rütbeni yenile.'
      : trRight?.status === 'suspended'
        ? 'Rütbe ayrıcalıkların geçici olarak durduruldu; destek ekibine yazabilirsin.'
        : `Aile mesaj çevirisi ${trFrom} ve üzeri rütbelerde açılır.`;
  const translate = (m: fam.ChatLine) => {
    const had = translations[m.id];
    // Translated before: a tap shows the original again (it is never replaced), another the translation.
    if (had?.text) return setTranslations((t) => ({ ...t, [m.id]: { ...had, original: !had.original } }));
    if (had) return;
    setTranslations((t) => ({ ...t, [m.id]: { text: null, original: false } }));
    translateFamilyLine(m.id)
      .then((r) => {
        setTranslations((t) => ({ ...t, [m.id]: { text: r.text, original: false } }));
        if (!r.cached) void refreshRank();
      })
      .catch((e) => {
        setTranslations((t) => {
          const n = { ...t };
          delete n[m.id];
          return n;
        });
        showAlert('Çevrilemedi', message(e));
      });
  };
  // Set after each render ; the lines get a function that never changes.
  const translateRef = useRef<(m: fam.ChatLine) => void>(() => undefined);
  useEffect(() => {
    translateRef.current = translate;
  });
  const onTranslate = useCallback((m: fam.ChatLine) => translateRef.current(m), []);
  const actionLook = (a: core.LineAction, m: fam.ChatLine): { label: string; icon: SheetOption['icon'] } => {
    if (a !== 'translate') return ACTION[a];
    if (translateState === 'locked') return { label: `Çevir · ${trRight?.status === 'rank_required' ? `${trFrom} ve üzeri` : 'kilitli'}`, icon: 'lock-closed-outline' };
    const t = translations[m.id];
    return t?.text ? { label: t.original ? 'Çeviriyi göster' : 'Orijinali göster', icon: 'language-outline' } : ACTION.translate;
  };
  const act = (a: core.LineAction, m: fam.ChatLine) => {
    setMenuFor(null);
    if (a === 'reply') return setReplyTo(m);
    if (a === 'translate')
      return translateState === 'locked'
        ? showAlert('Aile mesaj çevirisi', lockedWhy(), [{ text: 'Tamam', style: 'cancel' }, ...(trRight?.status === 'suspended' ? [] : [{ text: 'Rütbeni Yükselt', onPress: toRankPage }])])
        : translate(m);
    if (a === 'profile') return m.author && openProfile(m.author.id);
    if (a === 'mute') return setMuteFor(m);
    if (a === 'pin' || a === 'unpin')
      return void fam.pin(m.id, a === 'pin').then(
        (p) => (setPins(p), void pullLatest()),
        (e) => showAlert('Olmadı', message(e)),
      );
    showAlert('Mesaj silinsin mi?', m.author?.id === me ? 'Ailende herkes için "Bu mesaj silindi" yazar.' : 'Ailende herkes için "Bu mesaj silindi" yazar; aile geçmişine de işlenir.', [
      { text: 'Vazgeç', style: 'cancel' },
      {
        text: 'Sil',
        style: 'destructive',
        onPress: () =>
          void fam.removeLine(m.id).then(
            () => void pullLatest(),
            (e) => showAlert('Silinemedi', message(e)),
          ),
      },
    ]);
  };
  const doMute = (m: fam.ChatLine, hours: number, label: string) => {
    setMuteFor(null);
    if (!m.author) return;
    const who = m.author;
    fam.mute(who.id, hours).then(
      () => showAlert('Susturuldu', `${who.name} ${label} boyunca aile sohbetine yazamaz.`),
      (e) => showAlert('Susturulamadı', message(e)),
    );
  };

  useLooks([...new Set((lines ?? []).flatMap((m) => (m.author ? [m.author.id] : [])))], !!lines);
  const bubbleOf = (id: string | undefined) => {
    const rank = rankOfServer(id);
    return rank?.bubble ? rankDressOf(rank.tier) : null;
  };
  const pin = pins.length ? pins[pinAt % pins.length] : null;
  const theme = detail?.family?.equipped.chat_theme ?? null;
  const goToPin = () => {
    if (!pin) return;
    const i = (lines ?? []).findIndex((m) => m.id === pin.id);
    if (i >= 0) list.current?.scrollToIndex({ index: i, viewPosition: 0.4, animated: true });
    setPinAt((n) => n + 1);
  };
  const loadOlder = async () => {
    const first = shown.current[0]?.id;
    if (!first || older !== 'some') return;
    setOlder('loading');
    atEnd.current = false;
    try {
      const p = await fam.chatPage({ before: first });
      keep(p.messages);
      setOlder(p.messages.length < 100 ? 'none' : 'some');
    } catch {
      setOlder('some');
    }
  };

  const attachments: SheetOption[] = [
    { label: 'Fotoğraf', icon: 'image-outline', onPress: () => void sendPhoto() },
    { label: 'Sesli mesaj', icon: 'mic-outline', onPress: () => void startVoice() },
    ...(myRoom ? [{ label: `Odamı paylaş: ${myRoom.title || 'Odam'}`, icon: 'radio-outline' as const, onPress: shareRoom }] : []),
    { label: 'Aileden birine hediye', icon: 'gift-outline', onPress: () => (setAttach(false), setGiftPick(true)) },
  ];

  return (
    <SafeAreaView style={styles.safe} edges={['top', 'bottom']}>
      <Header
        title={detail?.family?.name || 'Aile sohbeti'}
        right={
          !closed ? (
            <Pressable onPress={() => router.push(KABILE_ROUTES.ayarlar)} hitSlop={8} accessibilityRole="button" accessibilityLabel="Sohbet bildirimleri">
              <Ionicons name="notifications-outline" size={22} color={colors.text} />
            </Pressable>
          ) : undefined
        }
      />
      {closed ? (
        <View style={{ padding: 24, gap: 12 }}>
          <Text style={styles.dim}>Aile sohbetini okumak için bir ailede olmalısın.</Text>
          <GradientButton title="Ailelere git" onPress={() => router.replace(KABILE_ROUTES.profile)} />
        </View>
      ) : (
        <KeyboardAvoid style={{ flex: 1 }}>
          {/* Faz 5: the chat theme the family wears colours the chat behind the lines. */}
          {theme && <LinearGradient colors={[`${theme.colors[0]}55`, `${theme.colors[1]}22`]} start={{ x: 0, y: 0 }} end={{ x: 1, y: 1 }} style={StyleFill} pointerEvents="none" />}
          {pin && (
            <Pressable onPress={goToPin} style={styles.pinBar} accessibilityRole="button" accessibilityLabel={`Sabit mesaj: ${pin.text}`}>
              <LinearGradient colors={['rgba(246,189,96,0.22)', inMyTone('rgba(255,95,162,0.12)')]} start={{ x: 0, y: 0 }} end={{ x: 1, y: 0 }} style={StyleFill} />
              <Ionicons name="pin" size={16} color={colors.gold} />
              <View style={{ flex: 1 }}>
                <Text style={styles.pinHead}>
                  {pin.kind === 'announcement' ? 'Duyuru' : 'Sabit mesaj'}
                  {pins.length > 1 ? ` · ${(pinAt % pins.length) + 1}/${pins.length}` : ''}
                </Text>
                <Text style={styles.pinText} numberOfLines={1}>
                  {pin.author ? `${pin.author.name}: ` : ''}
                  {pin.text}
                </Text>
              </View>
              <Ionicons name="chevron-down" size={16} color={colors.textDim} />
            </Pressable>
          )}
          <FlatList
            ref={list}
            data={lines ?? []}
            keyExtractor={(m) => m.id}
            contentContainerStyle={{ paddingHorizontal: 12, paddingVertical: 10, gap: 6, flexGrow: 1 }}
            maintainVisibleContentPosition={{ minIndexForVisible: 0 }}
            onContentSizeChange={() => atEnd.current && list.current?.scrollToEnd({ animated: false })}
            onScroll={(e) => {
              const { contentOffset, layoutMeasurement, contentSize } = e.nativeEvent;
              atEnd.current = contentOffset.y + layoutMeasurement.height >= contentSize.height - 80;
            }}
            scrollEventThrottle={100}
            onScrollToIndexFailed={() => undefined}
            keyboardShouldPersistTaps="handled"
            ListHeaderComponent={
              lines && lines.length >= 100 && older !== 'none' ? (
                <Pressable onPress={() => void loadOlder()} style={styles.older} accessibilityRole="button">
                  {older === 'loading' ? <ActivityIndicator color={colors.textDim} /> : <Text style={styles.hint}>Daha eski mesajlar</Text>}
                </Pressable>
              ) : undefined
            }
            ListEmptyComponent={
              <View style={styles.empty}>
                {lines ? (
                  <>
                    <Text style={{ fontSize: 40 }}>👋</Text>
                    <Text style={styles.title}>Henüz mesaj yok</Text>
                    <Text style={[styles.dim, { textAlign: 'center' }]}>İlk merhabayı sen yaz; @ ile birini çağırabilirsin.</Text>
                  </>
                ) : (
                  <ActivityIndicator color={colors.textDim} />
                )}
              </View>
            }
            renderItem={({ item: m, index }) => {
              const prev = index > 0 ? (lines ?? [])[index - 1] : null;
              const newDay = !prev || !sameDay(prev.createdAt, m.createdAt);
              const grouped = !newDay && !!prev && !!prev.author && !!m.author && prev.author.id === m.author.id && prev.kind !== 'announcement' && !prev.deleted;
              return (
                <Row
                  m={m}
                  newDay={newDay}
                  me={me}
                  names={names}
                  myName={myName}
                  grouped={grouped}
                  rankOf={rankOf}
                  rankBubble={bubbleOf(m.author?.id)}
                  translation={translations[m.id]}
                  onTranslate={onTranslate}
                  onLong={onLong}
                  onName={onName}
                  onReply={core.lineActions(m, lineCtx).includes('reply') ? setReplyTo : undefined}
                  onImage={setViewing}
                />
              );
            }}
          />
          {muted && mutedUntil ? (
            <View style={styles.mutedBar}>
              <Ionicons name="volume-mute" size={18} color={semantic.danger} />
              <Text style={[styles.dim, { flex: 1 }]}>Aile sohbetinde susturuldun. Bitiş: {untilText(mutedUntil)}. Okuyabilirsin, yazamazsın.</Text>
            </View>
          ) : recording ? (
            <VoiceBar onCancel={() => setRecording(false)} onDone={(uri) => void sendVoice(uri)} />
          ) : (
            <View>
              {replyTo && (
                <View style={styles.replyBar}>
                  <View style={styles.replyAccent} />
                  <View style={{ flex: 1 }}>
                    <Text style={styles.replyName}>{replyTo.author ? `${replyTo.author.name} adlı kişiye yanıt` : 'Aile Asistanı’na yanıt'}</Text>
                    <Text style={styles.dim} numberOfLines={1}>
                      {replyTo.text}
                    </Text>
                  </View>
                  <Pressable onPress={() => setReplyTo(null)} hitSlop={8} accessibilityLabel="Yanıtı bırak">
                    <Ionicons name="close" size={18} color={colors.textDim} />
                  </Pressable>
                </View>
              )}
              <MentionPicks draft={draft} people={others} badge={(p) => <RankBadge rank={p.rank} />} onPick={name} />
              {announce && (
                <View style={styles.announceNote}>
                  <Ionicons name="megaphone" size={14} color={colors.gold} />
                  <Text style={[styles.dim, { flex: 1 }]}>Duyuru olarak gider: sohbette sabitlenir, ailene bildirim gider.</Text>
                </View>
              )}
              <View style={styles.composer}>
                <Pressable onPress={() => setAttach(true)} style={[styles.round, { backgroundColor: colors.cardAlt }]} accessibilityRole="button" accessibilityLabel="Fotoğraf, ses, oda ya da hediye ekle">
                  <Ionicons name="add" size={24} color={colors.text} />
                </Pressable>
                {may.announce && (
                  <Pressable
                    onPress={() => (tapHaptic(), setAnnounce((x) => !x))}
                    style={[styles.round, { backgroundColor: announce ? 'rgba(246,189,96,0.22)' : colors.cardAlt }]}
                    accessibilityRole="switch"
                    accessibilityState={{ checked: announce }}
                    accessibilityLabel="Duyuru olarak gönder"
                  >
                    <Ionicons name={announce ? 'megaphone' : 'megaphone-outline'} size={19} color={announce ? colors.gold : colors.text} />
                  </Pressable>
                )}
                <TextInput
                  ref={field}
                  value={draft}
                  onChangeText={(t) => setDraft(t)}
                  placeholder={announce ? 'Duyurunu yaz' : 'Ailene yaz'}
                  placeholderTextColor={colors.textDim}
                  style={[styles.input, { flex: 1 }]}
                  maxLength={announce ? 200 : 500}
                  multiline
                  onKeyPress={(e) => onWebEnter(e, sendText)}
                />
                {draft.trim() ? (
                  <Pressable onPress={sendText} disabled={sending} style={[styles.round, { backgroundColor: announce ? colors.gold : colors.primary }]} accessibilityRole="button" accessibilityLabel={announce ? 'Duyuruyu gönder' : 'Gönder'}>
                    {sending ? <ActivityIndicator color="#fff" /> : <Ionicons name="send" size={18} color="#fff" />}
                  </Pressable>
                ) : (
                  <Pressable onPress={() => void startVoice()} disabled={sending} style={[styles.round, { backgroundColor: colors.primary }]} accessibilityRole="button" accessibilityLabel="Sesli mesaj kaydet">
                    {sending ? <ActivityIndicator color="#fff" /> : <Ionicons name="mic" size={20} color="#fff" />}
                  </Pressable>
                )}
              </View>
            </View>
          )}
        </KeyboardAvoid>
      )}
      <ActionSheet visible={attach} title="Ekle" options={attachments} onClose={() => setAttach(false)} />
      <ActionSheet
        visible={!!menuFor}
        title={menuFor?.author ? menuFor.author.name : 'Aile Asistanı'}
        options={
          menuFor
            ? core.lineActions(menuFor, lineCtx).map((a) => ({ ...actionLook(a, menuFor), destructive: ACTION[a].destructive, onPress: () => act(a, menuFor) }))
            : []
        }
        onClose={() => setMenuFor(null)}
      />
      <ActionSheet
        visible={!!muteFor}
        title={muteFor?.author ? `${muteFor.author.name} ne kadar yazamasın?` : ''}
        options={core.MUTE_HOURS.map((x) => ({ label: x.label, icon: 'time-outline' as const, onPress: () => muteFor && doMute(muteFor, x.hours, x.label) }))}
        onClose={() => setMuteFor(null)}
      />
      <MemberPicker visible={giftPick} title="Kime hediye göndereceksin?" members={members} onPick={(m) => (setGiftPick(false), gift.giftTo(m))} onClose={() => setGiftPick(false)} />
      {gift.sheet}
      <PhotoViewer uri={viewing} onClose={() => setViewing(null)} />
    </SafeAreaView>
  );
}

const StyleFill = { position: 'absolute', left: 0, right: 0, top: 0, bottom: 0 } as const;

type LineProps = {
  m: fam.ChatLine;
  me: string | null;
  names: string[];
  myName?: string;
  grouped: boolean;
  rankOf: (id: string) => fam.FamilyRank | null;
  /** The writer's Rütbe bubble (lib/rank-theme), null without one. */
  rankBubble: BubbleDress | null;
  /** Its translation this visit (Aile mesaj çevirisi), undefined when not asked. */
  translation?: Translation;
  /** A tap under a translated line: original / translation. */
  onTranslate: (m: fam.ChatLine) => void;
  onLong: (m: fam.ChatLine) => void;
  /** A long press on someone's photo: "@Name " into my line. */
  onName: (p: { id: string; name: string }) => void;
  /** iPhone: the line was swiped to the right (components/swipe-reply); none on a line that can't be answered. */
  onReply?: (m: fam.ChatLine) => void;
  onImage: (uri: string) => void;
};

/**
 * A line and, over the first one of a day, the day's heading. Memo: drawn again only when the line or what it shows
 * changes (mergeLines keeps an unchanged line's object), not on a keystroke or a read that brought nothing.
 */
const Row = memo(function Row({ newDay, onReply, ...line }: LineProps & { newDay: boolean }) {
  const styles = useStyles();
  return (
    <View>
      {newDay && (
        <View style={styles.dayWrap}>
          <Text style={styles.day}>{core.dayLabel(line.m.createdAt)}</Text>
        </View>
      )}
      <SwipeReply onReply={onReply && (() => onReply(line.m))}>
        <Line {...line} />
      </SwipeReply>
    </View>
  );
});

/** One line of the chat, drawn by its kind. */
function Line({ m, me, names, myName, grouped, rankOf, rankBubble, translation, onTranslate, onLong: onLongLine, onName, onImage }: Omit<LineProps, 'onReply'>) {
  const styles = useStyles();
  const { colors } = useTheme();
  const onLong = () => onLongLine(m);
  // A translated line shows the translation (or the original again) and, under it, the way back.
  const shownText = translation?.text && !translation.original ? translation.text : m.text;
  const trNote = (onColour: boolean) =>
    translation && !m.deleted ? (
      <Pressable onPress={() => onTranslate(m)} disabled={translation.text === null} hitSlop={6} accessibilityRole="button">
        <Text style={[styles.trNote, onColour && { color: 'rgba(255,255,255,0.8)' }]}>
          {translation.text === null ? 'Çevriliyor…' : translation.original ? 'Çeviriyi göster' : '🌐 Çevrildi · Orijinali göster'}
        </Text>
      </Pressable>
    ) : null;
  if (m.kind === 'system')
    return (
      <Pressable onLongPress={onLong} style={styles.center}>
        <View style={styles.sysPill}>
          <Text style={styles.sysText}>{m.deleted ? 'Bu mesaj silindi' : m.text}</Text>
        </View>
      </Pressable>
    );
  if (m.kind === 'assistant')
    return (
      <Pressable onLongPress={onLong} style={styles.assistant} accessibilityLabel={`Aile Asistanı: ${m.text}`}>
        <LinearGradient colors={['rgba(124,92,255,0.16)', inMyTone('rgba(255,95,162,0.10)')]} start={{ x: 0, y: 0 }} end={{ x: 1, y: 1 }} style={[StyleFill, { borderRadius: 16 }]} />
        <View style={styles.assistantHead}>
          <View style={styles.bot}>
            <Ionicons name="sparkles" size={13} color="#fff" />
          </View>
          <Text style={styles.assistantName}>Aile Asistanı</Text>
          {m.about && m.about in fam.ASSISTANT_NAME && <Text style={styles.assistantKind}>{fam.ASSISTANT_NAME[m.about as fam.AssistantKind]}</Text>}
          <Text style={[styles.time, { marginLeft: 'auto' }]}>{clockOf(m.createdAt)}</Text>
        </View>
        <EmojiText text={m.deleted ? 'Bu mesaj silindi' : m.text} style={[styles.msgText, m.deleted && styles.deletedText]} />
      </Pressable>
    );
  if (m.kind === 'gift' && !m.deleted)
    return (
      <Pressable onLongPress={onLong} style={styles.center}>
        <View style={styles.giftPill}>
          <Text style={{ fontSize: 15 }}>🎁</Text>
          <Text style={styles.giftText} numberOfLines={2}>
            <Text style={{ fontWeight: '800', color: colors.gold }}>{m.author?.name ?? 'Biri'}</Text> {core.giftWords(m.text)}
          </Text>
        </View>
      </Pressable>
    );
  const mine = !!m.author && m.author.id === me;
  const rank = m.author ? rankOf(m.author.id) : null;
  if (m.kind === 'announcement' && !m.deleted)
    return (
      <Pressable onLongPress={onLong} style={styles.announce} accessibilityLabel={`Duyuru, ${m.author?.name ?? ''}: ${m.text}`}>
        <LinearGradient colors={['rgba(246,189,96,0.20)', 'rgba(246,189,96,0.06)']} start={{ x: 0, y: 0 }} end={{ x: 1, y: 1 }} style={[StyleFill, { borderRadius: 18 }]} />
        <View style={styles.assistantHead}>
          <Ionicons name="megaphone" size={16} color={colors.gold} />
          <Text style={[styles.assistantName, { color: colors.gold }]}>Duyuru</Text>
          {m.pinned && <Ionicons name="pin" size={12} color={colors.gold} />}
          <Text style={[styles.time, { marginLeft: 'auto' }]}>{clockOf(m.createdAt)}</Text>
        </View>
        <EmojiText text={shownText} style={[styles.msgText, { fontWeight: '600' }]} mentions={names} me={myName} />
        {trNote(false)}
        {m.author && (
          <Pressable onPress={() => openProfile(m.author!.id)} onLongPress={mine ? undefined : () => onName(m.author!)} delayLongPress={300} style={styles.announceBy} accessibilityRole="link">
            <Avatar uri={m.author.avatarUrl ?? undefined} name={m.author.name} size={20} />
            <Text style={styles.dim}>{m.author.name}</Text>
            {rank && <RankBadge rank={rank} />}
          </Pressable>
        )}
      </Pressable>
    );
  const forMe = core.namesMe(m, me) && !mine;
  // Özel mesaj balonu (Rütbe): their lines in their tier's colour, as in Mesajlar; a line that names me keeps its mark.
  const bubble = forMe ? null : rankBubble;
  const onColour = mine || !!bubble;
  const caption = core.captionOf(m);
  return (
    <View style={[styles.msgRow, mine && { flexDirection: 'row-reverse' }, grouped && { marginTop: -2 }]}>
      {!mine &&
        (grouped || !m.author ? (
          <View style={{ width: 32 }} />
        ) : (
          <Pressable onPress={() => openProfile(m.author!.id)} onLongPress={() => onName(m.author!)} delayLongPress={300} accessibilityLabel={`${m.author.name} profili`} accessibilityHint="Basılı tutunca adı mesajına yazılır">
            <Avatar uri={m.author.avatarUrl ?? undefined} name={m.author.name} size={32} />
          </Pressable>
        ))}
      <Pressable
        onLongPress={onLong}
        delayLongPress={300}
        style={[styles.bubble, mine ? styles.bubbleMine : { backgroundColor: colors.card }, bubble && DRESSED, forMe && styles.bubbleForMe, (m.kind === 'image' || m.kind === 'room') && !m.deleted && { padding: 4 }]}
        accessibilityHint="Seçenekler için basılı tut"
      >
        {bubble && <BubbleSkin dress={bubble} style={[styles.bubble, mine && styles.bubbleMine]} />}
        {!mine && !grouped && m.author && (
          <View style={[styles.authorRow, (m.kind === 'image' || m.kind === 'room') && { paddingHorizontal: 8, paddingTop: 4 }]}>
            <Text style={[styles.author, onColour && { color: '#fff' }]}>{m.author.name}</Text>
            {rank && rank !== 'uye' && <RankBadge rank={rank} />}
          </View>
        )}
        {m.deleted ? (
          <Text style={[styles.msgText, styles.deletedText, onColour && { color: 'rgba(255,255,255,0.75)' }]}>🚫 Bu mesaj silindi</Text>
        ) : (
          <>
            {m.replyTo && (
              <View style={[styles.quote, onColour && styles.quoteMine, (m.kind === 'image' || m.kind === 'room') && { margin: 4 }]}>
                <Text style={[styles.quoteName, onColour && { color: '#fff' }]}>{m.replyTo.name}</Text>
                <Text style={[styles.quoteText, onColour && { color: 'rgba(255,255,255,0.8)' }]} numberOfLines={2}>
                  {m.replyTo.text}
                </Text>
              </View>
            )}
            {m.kind === 'image' && m.media && (
              <Pressable onPress={() => onImage(m.media!.url)} accessibilityRole="imagebutton" accessibilityLabel="Fotoğrafı büyüt">
                <FadeImage source={{ uri: m.media.url }} style={styles.photo} resizeMode="cover" />
              </Pressable>
            )}
            {m.kind === 'voice' && m.media && <VoiceNote url={m.media.url} ms={m.media.ms} mine={onColour} />}
            {m.kind === 'room' && m.room && <RoomCard room={m.room} />}
            {!!caption && (
              <View style={(m.kind === 'image' || m.kind === 'room') && { paddingHorizontal: 8, paddingBottom: 2 }}>
                <EmojiText text={m.kind === 'text' ? shownText : caption} style={[styles.msgText, onColour && { color: '#fff' }]} mentions={names} me={myName} />
                {m.kind === 'text' && trNote(onColour)}
                {m.kind === 'text' && <RoomShareChip text={caption} mine={onColour} />}
              </View>
            )}
          </>
        )}
        <View style={[styles.meta, (m.kind === 'image' || m.kind === 'room') && { paddingHorizontal: 8, paddingBottom: 2 }]}>
          {m.pinned && <Ionicons name="pin" size={10} color={onColour ? 'rgba(255,255,255,0.8)' : colors.gold} />}
          <Text style={[styles.time, onColour && { color: 'rgba(255,255,255,0.75)' }]}>{clockOf(m.createdAt)}</Text>
        </View>
      </Pressable>
    </View>
  );
}

/** A voice note: play, its bars lighting up, the time left. */
function VoiceNote({ url, ms, mine }: { url: string; ms: number | null; mine: boolean }) {
  const styles = useStyles();
  const { colors } = useTheme();
  const { clip, status: st } = useClip(url, !!ms);
  useHushRoom(st.playing);
  const total = st.duration > 0 ? st.duration * 1000 : (ms ?? 0);
  const at = st.currentTime * 1000;
  const played = st.playing || at > 0 ? Math.min(1, total ? at / total : 0) : 0;
  useEffect(() => {
    if (st.didJustFinish) {
      clip.now()?.pause();
      void clip.now()?.seekTo(0);
    }
  }, [st.didJustFinish, clip]);
  const giveBack = useRef<(() => void) | null>(null);
  useEffect(() => () => giveBack.current?.(), []);
  const toggle = () => {
    tapHaptic();
    if (st.playing) return clip.now()?.pause();
    mixWithVoices();
    const player = clip.open();
    // One note at a time, with the messages' own (lib/dm-voice-core).
    giveBack.current = takeTurn(() => {
      try {
        player.pause();
      } catch {
        // Gone with its line.
      }
    });
    if (total && at >= total - 50) void player.seekTo(0);
    player.play();
  };
  const bars = useMemo(() => {
    // The same bars for the same note on every phone (from its address), not its real loudness.
    let h = 0;
    for (const c of url) h = (h * 31 + c.charCodeAt(0)) >>> 0;
    return Array.from({ length: 22 }, (_, i) => 0.3 + (((h >>> i % 24) ^ (i * 7)) % 10) / 14);
  }, [url]);
  const ink = mine ? '#fff' : colors.primary;
  return (
    <View style={styles.voice}>
      <Pressable onPress={toggle} style={[styles.play, { backgroundColor: mine ? 'rgba(255,255,255,0.22)' : colors.cardAlt }]} hitSlop={6} accessibilityRole="button" accessibilityLabel={st.playing ? 'Sesli mesajı durdur' : 'Sesli mesajı dinle'}>
        {!st.isLoaded && st.isBuffering ? <ActivityIndicator color={ink} /> : <Ionicons name={st.playing ? 'pause' : 'play'} size={18} color={ink} style={!st.playing && { marginLeft: 2 }} />}
      </Pressable>
      <View style={styles.bars} accessibilityElementsHidden importantForAccessibility="no-hide-descendants">
        {bars.map((b, i) => (
          <View key={i} style={[styles.bar, { height: `${Math.round(Math.min(1, b) * 100)}%`, backgroundColor: (i + 0.5) / bars.length <= played ? ink : mine ? 'rgba(255,255,255,0.45)' : inMyTone('rgba(184,31,102,0.28)') }]} />
        ))}
      </View>
      <Text style={[styles.time, mine && { color: 'rgba(255,255,255,0.85)' }]}>{core.clock(st.playing || at > 0 ? Math.max(0, total - at) : total)}</Text>
    </View>
  );
}

/** A room someone shared: its name and the way in while it is open. */
function RoomCard({ room }: { room: { id: string; title: string; open: boolean } }) {
  const styles = useStyles();
  const { colors } = useTheme();
  return (
    <Pressable
      onPress={() => (room.open ? router.push(`/oda/${room.id}`) : showAlert('Oda kapandı', 'Bu oda artık açık değil.'))}
      style={styles.roomCard}
      accessibilityRole="button"
      accessibilityLabel={`${room.title || 'Oda'} odasına git`}
    >
      <LinearGradient colors={['#7C5CFF', inMyTone('#FF5FA2')]} start={{ x: 0, y: 0 }} end={{ x: 1, y: 1 }} style={styles.roomIcon}>
        <Ionicons name="radio" size={20} color="#fff" />
      </LinearGradient>
      <View style={{ flex: 1 }}>
        <Text style={styles.name} numberOfLines={1}>
          {room.title || 'Bir oda'}
        </Text>
        <Text style={[styles.dim, { fontSize: 12 }]}>{room.open ? 'Sesli oda · şimdi açık' : 'Oda kapandı'}</Text>
      </View>
      {room.open && (
        <View style={[styles.go, { backgroundColor: colors.primary }]}>
          <Text style={styles.goText}>Katıl</Text>
        </View>
      )}
    </Pressable>
  );
}

/** Recording a voice note: the clock, cancel, and send (at most a minute). */
function VoiceBar({ onCancel, onDone }: { onCancel: () => void; onDone: (uri: string) => void }) {
  const styles = useStyles();
  const { colors, semantic } = useTheme();
  const recorder = useAudioRecorder(PRESET);
  const [ms, setMs] = useState(0);
  const [ready, setReady] = useState(false);
  const take = useRef<Take | null>(null);
  const done = useRef(false);

  useEffect(() => {
    let on = true;
    (async () => {
      try {
        const t = createTake(recorder, mixWithVoices);
        await t.start();
        take.current = t;
        if (on) setReady(true);
        else void t.stop();
      } catch {
        showAlert('Kayıt başlamadı', 'Mikrofon şu an kullanılamıyor. Başka bir uygulama kullanıyorsa kapatıp tekrar dene.');
        onCancel();
      }
    })();
    return () => {
      on = false;
      if (!done.current) void take.current?.stop();
    };
    // Once, when the bar opens.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  const finish = async (send: boolean) => {
    if (done.current) return;
    done.current = true;
    const end = await take.current?.stop();
    if (!send) return onCancel();
    if (!end?.uri) return (showAlert('Kayıt alınamadı', 'Ses kaydı alınamadı. Tekrar dene.'), onCancel());
    const what = takeEnd(end, VOICE_MIN_MS);
    if (what === 'short') return (showAlert('Çok kısa', 'Sesli mesaj en az 1 saniye olmalı.'), onCancel());
    if (what === 'cut') return (tellCut('family', end), onCancel());
    onDone(end.uri);
  };

  useEffect(() => {
    if (!ready) return;
    const t = setInterval(() => {
      void take.current?.look().then(({ state, ms: now }) => {
        if (done.current) return;
        setMs(now);
        if (state === 'lost' || now >= VOICE_MAX_MS) void finish(true);
      });
    }, 150);
    return () => clearInterval(t);
    // finish reads refs only.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [ready]);

  return (
    <View style={styles.composer}>
      <Pressable onPress={() => void finish(false)} style={[styles.round, { backgroundColor: colors.cardAlt }]} accessibilityRole="button" accessibilityLabel="Kaydı sil">
        <Ionicons name="trash-outline" size={20} color={semantic.danger} />
      </Pressable>
      <View style={styles.recording}>
        <View style={styles.dot} />
        <Text style={styles.name}>{core.clock(ms)}</Text>
        <Text style={[styles.dim, { flex: 1 }]} numberOfLines={1}>
          Kaydediliyor · en çok {VOICE_MAX_MS / 1000} sn
        </Text>
      </View>
      <Pressable onPress={() => void finish(true)} disabled={!ready} style={[styles.round, { backgroundColor: colors.primary }]} accessibilityRole="button" accessibilityLabel="Sesli mesajı gönder">
        <Ionicons name="send" size={18} color="#fff" />
      </Pressable>
    </View>
  );
}

const useStyles = makeStyles(({ colors, semantic, surface }) => ({
  safe: { flex: 1, backgroundColor: colors.bg },
  title: { color: colors.text, fontWeight: '800', fontSize: 15 },
  name: { color: colors.text, fontWeight: '600', fontSize: 14 },
  dim: { color: colors.textDim, fontSize: 13, lineHeight: 18 },
  hint: { color: semantic.actionText, fontSize: 12.5, fontWeight: '700' },
  empty: { flex: 1, alignItems: 'center', justifyContent: 'center', gap: 8, padding: 24 },
  older: { alignSelf: 'center', paddingVertical: 8, paddingHorizontal: 16 },
  dayWrap: { alignItems: 'center', marginVertical: 8 },
  day: { color: colors.textDim, fontSize: 11.5, fontWeight: '700', backgroundColor: colors.card, paddingHorizontal: 10, paddingVertical: 3, borderRadius: 999, overflow: 'hidden' },
  pinBar: { flexDirection: 'row', alignItems: 'center', gap: 10, paddingHorizontal: 14, paddingVertical: 9, borderBottomWidth: 1, borderBottomColor: surface.hairline, overflow: 'hidden' },
  pinHead: { color: colors.gold, fontWeight: '800', fontSize: 11.5 },
  pinText: { color: colors.text, fontSize: 13 },
  center: { alignItems: 'center', marginVertical: 2 },
  sysPill: { backgroundColor: colors.cardAlt, borderRadius: 999, paddingHorizontal: 12, paddingVertical: 5, maxWidth: '88%' },
  sysText: { color: colors.textDim, fontSize: 12, textAlign: 'center' },
  assistant: { borderRadius: 16, padding: 12, gap: 6, borderWidth: 1, borderColor: 'rgba(124,92,255,0.35)', overflow: 'hidden', marginVertical: 2 },
  assistantHead: { flexDirection: 'row', alignItems: 'center', gap: 6 },
  bot: { width: 22, height: 22, borderRadius: 11, backgroundColor: '#7C5CFF', alignItems: 'center', justifyContent: 'center' },
  assistantName: { color: colors.text, fontWeight: '800', fontSize: 12.5 },
  assistantKind: { color: colors.textDim, fontSize: 11.5, fontWeight: '600' },
  giftPill: { flexDirection: 'row', alignItems: 'center', gap: 6, backgroundColor: 'rgba(246,189,96,0.12)', borderWidth: 1, borderColor: 'rgba(246,189,96,0.3)', borderRadius: 999, paddingHorizontal: 12, paddingVertical: 6, maxWidth: '90%' },
  giftText: { color: colors.text, fontSize: 12.5, flexShrink: 1 },
  announce: { borderRadius: 18, padding: 14, gap: 8, borderWidth: 1, borderColor: 'rgba(246,189,96,0.4)', overflow: 'hidden', marginVertical: 4 },
  announceBy: { flexDirection: 'row', alignItems: 'center', gap: 6 },
  msgRow: { flexDirection: 'row', alignItems: 'flex-end', gap: 8 },
  bubble: { maxWidth: '78%', borderRadius: 18, paddingHorizontal: 12, paddingVertical: 8, gap: 4 },
  bubbleMine: { backgroundColor: colors.primary, borderBottomRightRadius: 6 },
  bubbleForMe: { borderWidth: 1.5, borderColor: colors.gold },
  authorRow: { flexDirection: 'row', alignItems: 'center', gap: 6 },
  author: { color: colors.textDim, fontSize: 11.5, fontWeight: '800' },
  msgText: { color: colors.text, fontSize: 15, lineHeight: 20 },
  trNote: { color: colors.textDim, fontSize: 11.5, fontWeight: '600', marginTop: 3 },
  deletedText: { fontStyle: 'italic', color: colors.textDim },
  quote: { borderLeftWidth: 3, borderLeftColor: colors.primary, backgroundColor: colors.cardAlt, borderRadius: 8, paddingHorizontal: 8, paddingVertical: 4 },
  quoteMine: { borderLeftColor: '#fff', backgroundColor: 'rgba(255,255,255,0.16)' },
  quoteName: { color: colors.primary, fontWeight: '800', fontSize: 11.5 },
  quoteText: { color: colors.textDim, fontSize: 12.5 },
  photo: { width: 220, height: 220, borderRadius: 14, backgroundColor: colors.cardAlt },
  meta: { flexDirection: 'row', alignItems: 'center', gap: 4, alignSelf: 'flex-end' },
  time: { color: colors.textDim, fontSize: 10.5 },
  voice: { flexDirection: 'row', alignItems: 'center', gap: 8, minWidth: 200 },
  play: { width: 34, height: 34, borderRadius: 17, alignItems: 'center', justifyContent: 'center' },
  bars: { flex: 1, height: 26, flexDirection: 'row', alignItems: 'center', gap: 2 },
  bar: { flex: 1, borderRadius: 2 },
  roomCard: { flexDirection: 'row', alignItems: 'center', gap: 10, padding: 10, borderRadius: 14, backgroundColor: colors.cardAlt, minWidth: 230 },
  roomIcon: { width: 40, height: 40, borderRadius: 12, alignItems: 'center', justifyContent: 'center' },
  go: { borderRadius: 999, paddingHorizontal: 12, paddingVertical: 6 },
  goText: { color: '#fff', fontWeight: '800', fontSize: 12.5 },
  mutedBar: { flexDirection: 'row', alignItems: 'center', gap: 10, padding: 14, borderTopWidth: 1, borderTopColor: colors.border, backgroundColor: colors.card },
  replyBar: { flexDirection: 'row', alignItems: 'center', gap: 10, paddingHorizontal: 14, paddingVertical: 8, borderTopWidth: 1, borderTopColor: colors.border, backgroundColor: colors.card },
  replyAccent: { width: 3, alignSelf: 'stretch', borderRadius: 2, backgroundColor: colors.primary },
  replyName: { color: colors.primary, fontWeight: '800', fontSize: 12 },
  announceNote: { flexDirection: 'row', alignItems: 'center', gap: 6, paddingHorizontal: 14, paddingTop: 8 },
  composer: { flexDirection: 'row', alignItems: 'flex-end', gap: 8, padding: 10, borderTopWidth: 1, borderTopColor: colors.border },
  round: { width: 44, height: 44, borderRadius: 22, alignItems: 'center', justifyContent: 'center' },
  input: { backgroundColor: colors.cardAlt, borderRadius: 22, color: colors.text, fontSize: 16, paddingHorizontal: 16, paddingTop: 11, paddingBottom: 11, maxHeight: 120 },
  recording: { flex: 1, height: 44, flexDirection: 'row', alignItems: 'center', gap: 8, paddingHorizontal: 14, borderRadius: 22, backgroundColor: colors.cardAlt },
  dot: { width: 10, height: 10, borderRadius: 5, backgroundColor: semantic.danger },
}));
