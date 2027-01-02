// One-to-one chat: the message list, the notices (blocked, not allowed, coin price) and the composer
// with all sending rules. Used by the full chat screen and by the in-room messages sheet, so a reply
// sent from inside a room follows exactly the same rules as one sent from the Mesajlar tab.
// With a real person the server prices each message (1v1, components/one-on-one-bar): free on a mutual follow
// or between two people who aren't streamers; the heart bar and the gift button come from there too. The heart bar
// shows with a paid pair, and with anyone once the heart between us has a level (the demo: its sample hearts).
// Otomatik mesaj (lib/live/auto-chat): under a paid message a streamer received, the diamonds she earns by answering
// in time and the time left; under my own paid message what became of its coins; a label on automatic messages and
// quick replies; and a woman streamer's quick-reply button once the other person wrote to her.
// Each line is a DmRow (memo): typing, the store's changes and a reward's countdown don't redraw every bubble.
// Gifts (lib/dm-gift-fx): a gift's line (the server's `gift`) is drawn as the gift; its animation plays on my screen
// as soon as my gift went, and the other person's on mine once: the newest one when the chat opens, each new one
// while it is open. A tap on the line plays it again. `stage`: where they play (the room's messages sheet passes its
// Modal's own, so the video isn't cut by the sheet); otherwise over this thread's screen.
import Ionicons from '@expo/vector-icons/Ionicons';
import { LinearGradient } from 'expo-linear-gradient';
import { router } from '@/lib/router';
import { memo, useEffect, useMemo, useRef, useState, type ReactNode } from 'react';
import { ActivityIndicator, AppState, FlatList, Image, Keyboard, Platform, Pressable, View, type StyleProp, type ViewStyle } from 'react-native';
import { KeyboardAvoid } from '@/components/keyboard-avoid';
import { onWebEnter } from '@/lib/enter-sends';

import { ActionSheet, type SheetOption } from '@/components/ActionSheet';
import { usePhotoPicker } from '@/components/photo-picker';
import { PhotoViewer } from '@/components/photo-viewer';
import { useReport } from '@/components/report-sheet';
import { LineReportSheet, type LineReport } from '@/components/line-report-sheet';
import { liveReport, reportsToServer } from '@/lib/live/account';
import { SwipeReply } from '@/components/swipe-reply';
import { Text, TextInput } from '@/components/text';
import { EmojiPanel } from '@/components/EmojiPanel';
import { MessageText, messagePreview } from '@/components/ReactionArt';
import { stickerIdOf } from '@/lib/stickers';
import { Avatar } from '@/components/ui';
import { Icon3D } from '@/components/Icon3D';
import { GiftArt } from '@/components/GiftArt';
import { useGiftStage, type GiftStage } from '@/components/fx/gift-stage';
import { GIFT_FX_OPENING_MS, giftFxToPlay, giftNameOfText, type DmGift } from '@/lib/dm-gift-fx';
import { giftById } from '@/lib/live/catalog-live';
import { giftFxPlayedOf, giftFxSeen, noteGiftFxPlayed } from '@/lib/live/gift-fx-seen';
import { BOT_LINES, DM_PRICE, FOLLOWS_ME, type Conversation, type EventShareCard, type RoomInviteCard, type User } from '@/data/mock';
import { openEvents } from '@/components/events/open';
import { whenText } from '@/lib/events';
import { messageTime } from '@/data/messages-ui';
import { QUALITY_MESSAGE, checkQuality } from '@/lib/message-quality';
import { showAlert } from '@/lib/alert';
import { copyText } from '@/lib/clipboard';
import { checkInteraction } from '@/lib/interaction';
import { incomingWarning, scanMessage } from '@/lib/safety';
import { messageRefusal, noteSent } from '@/lib/contact-filter';
import { useIsCoinsBank, useSharesNumber } from '@/lib/live/admin';
import { ContactNote } from '@/components/contact-note';
import { coinsBankPay, movedPrice, newRef, openPaidPhoto, sendDm, sendPayCard, unsendDm } from '@/lib/api';
import { PayCardView } from '@/components/pay-card';
import { ShopGiftView } from '@/components/shop-gift-card';
import { parsePayInfo, sendChoices, type PayInfo } from '@/lib/pay-info';
import { HeartBar, heartOf, paidPair, useChatGift, usePair } from '@/components/one-on-one-bar';
import { coverColors } from '@/components/relationship-covers';
import { useCouple } from '@/lib/live/relationships';
import { isUnsure, liveMode, message as errorText, refreshWallet, serverRoomByCode, toServer, useServerRoomList } from '@/lib/live';
import { useLooks } from '@/lib/live/looks';
import { RankBadge } from '@/components/rank/rank-badge';
import { rankOfServer, useMyRankLook } from '@/components/rank/use-rank-look';
import { rankChatTintOf } from '@/lib/rank-theme';
import { BubbleSkin, DRESSED, DressedBubble, rankDressOf } from '@/components/fx/dressed-bubble';
import type { BubbleDress } from '@/data/bubbles';
import { sharedRoomInvite } from '@/lib/room-social';
import type { Pair } from '@/lib/live/one-on-one';
import { isLiveUser, liveDm, olderDms, reportDm, syncThread, useLiveThread, type SendResult } from '@/lib/live/messages';
import { sendQuick, serverNowMs, useAutoMe, useRewardLine, useThreadExtras } from '@/lib/live/auto-chat';
import { feeLine, sourceLabel, type MsgExtra, type MsgReward } from '@/lib/msg-reward';
import { quoteOf } from '@/lib/dm-thread';
import { raw } from '@/lib/i18n';
import { uploadPhoto } from '@/lib/live/profile';
import { uploadVoice } from '@/lib/live/family';
import { DmVoiceNote, VoiceHoldMic, VoiceStrip, type VoiceRecording } from '@/components/dm-voice';
import { useApp } from '@/store';
import { makeStyles, useTheme } from '@/theme';
import { inTone } from '@/lib/tone';
import { Photo } from '@/components/photo';
import { MuteBanner, useStopped } from '@/components/sanction-screen';
import { showSanction } from '@/lib/sanctions';

type ChatMessage = Conversation['messages'][number];
/** A chat with no messages yet: the same empty list on every render (the list's rows are memo). */
const NO_MESSAGES: ChatMessage[] = [];
/** The server's limit for one message (server/api/messages.mjs). */
const MAX_LENGTH = 1000;
/** 44 dp tall, and apart from each other across the composer's 10 dp gaps. */
/** A message is taken back within this (the server's UNSEND_SECONDS). */
const UNSEND_MS = 120_000;
const COMPOSER_ICON_SLOP = { top: 10, bottom: 10, left: 5, right: 5 };

export function ChatThread({
  user,
  header,
  compact,
  last,
  onMore,
  avoidKeyboard = true,
  stage: stageProp,
}: {
  user: User;
  /** Rendered above the thread; gets the "typing…" state and, with a real person, the 1v1 pair (null until read). */
  header: (typing: boolean, pair: Pair | null) => ReactNode;
  /** Smaller intro, for sheets. */
  compact?: boolean;
  /** Only the newest `last` messages (the room's sheet); the older ones are a tap away (`onMore`). */
  last?: number;
  onMore?: () => void;
  /** Off when the screen around it already keeps the composer above the keyboard (a bottom sheet rises as a whole). */
  avoidKeyboard?: boolean;
  /** Where gift animations play (components/fx/gift-stage), drawn by the caller; none: over this thread. */
  stage?: GiftStage;
}) {
  const { conversations, sendMessage, setMessageFailed, markMessageSent, importDms, deleteMessage, markRead, following, toggleFollow, blocked, toggleBlock, spendCoins, createTicket, logSafety, me, coins } = useApp();
  const { colors, gradientDeep } = useTheme();
  const styles = useStyles();
  const allowed = checkInteraction('message', user, { blocked, following, myAge: me.age });
  // A real person on the test server: messages are free and go through the server, no demo replies.
  const real = isLiveUser(user.id);
  // A live build only chats with real people: a sample person (a demo id in an old link or notice) isn't there,
  // and nothing is sent or charged for them.
  const missing = liveMode() && !real;
  // An open chat with a real person reads its thread every few seconds (both sides, the server's times).
  useLiveThread(user.id, { importDms });
  const [picked, setPicked] = useState<ChatMessage | null>(null);
  // Yanıtla (owners, 27 Nov 2026): the message my next one answers, quoted over the composer.
  const [replying, setReplying] = useState<ChatMessage | null>(null);
  // A photo message opened over the whole screen (tap it; a long press still opens the message's options).
  const [viewing, setViewing] = useState<string | null>(null);
  const [reporting, setReporting] = useState<ChatMessage | null>(null);
  // Muted for DMs by the server (lib/sanctions): the composer stays closed until it ends.
  const dmStopped = useStopped('dm');
  const dmMuted = real ? dmStopped : null;
  // A real person: what a message costs is the server's (0 while it is still being read). That price goes with each
  // message, and a paid one shown at another price is refused with 409 price_changed and nothing is taken.
  const { pair, reload } = usePair(user.id, real);
  const heart = missing ? null : heartOf(user.id, pair);
  // İlişki (Faz 5): with my partner, my bubbles are the relationship's (Lv2 Özel partner mesaj balonu) and the chat
  // takes our cover's colours behind it (Lv4 İlişkiye özel sohbet teması).
  const couple = useCouple(user.id);
  const coupleBubble = !!couple?.rights.includes('REL_BUBBLE');
  const coupleTheme = couple?.rights.includes('REL_CHAT_THEME') ? coverColors(couple.cover) : null;
  const price = real ? (pair?.dmPrice ?? 0) : DM_PRICE;
  const mutual = real ? price === 0 : following.has(user.id) && FOLLOWS_ME.has(user.id);
  const ownStage = useGiftStage();
  const stage = stageProp ?? ownStage;
  // My gift went: its line comes from the server, read at once (the heart moved too).
  const gift = useChatGift(
    user,
    () => {
      reload();
      if (real) void syncThread(user.id, { importDms }).catch(() => {});
    },
    stage,
  );
  const isBlocked = blocked.has(user.id);
  const report = useReport();
  const [emojiOpen, setEmojiOpen] = useState(false);
  const convo = conversations.find((c) => c.userId === user.id);
  const messages = convo?.messages ?? NO_MESSAGES;
  // The phone holds only the newest messages; the older ones come from the server as the chat is scrolled up (owners, 2 Jan
  // 2027: people thought their history was deleted). `cursor`: where the next page starts, under what was deleted here.
  const [older, setOlder] = useState<'some' | 'loading' | 'failed' | 'end'>('some');
  const cursor = useRef<number | undefined>(undefined);
  const loadOlder = async () => {
    if (!real || older === 'loading' || older === 'end') return;
    setOlder('loading');
    const oldest = messages.find((m) => m.sid !== undefined)?.sid;
    const from = oldest === undefined || cursor.current === undefined ? (oldest ?? cursor.current) : Math.min(oldest, cursor.current);
    try {
      const r = await olderDms(user.id, { importDms }, from);
      cursor.current = r.before;
      setOlder(r.end ? 'end' : 'some');
    } catch {
      setOlder('failed');
    }
  };
  const [draft, setDraft] = useState('');
  const [typing, setTyping] = useState(false);
  const replyTimer = useRef<ReturnType<typeof setTimeout> | null>(null);
  const Body = avoidKeyboard ? KeyboardAvoid : View;
  // The 5-minute rule and quick replies (server/api/message-holds.mjs, auto-chat.mjs): a live chat only.
  const extras = useThreadExtras(user.id);
  const auto = useAutoMe();
  const quick = real && auto?.tools && auto.quick?.on ? auto.quick : null;
  const wroteToMe = messages.some((m) => !m.fromMe);
  const [quickOpen, setQuickOpen] = useState(false);
  const [quickBusy, setQuickBusy] = useState(false);
  const pickQuick = async (no: number) => {
    setQuickOpen(false);
    if (quickBusy) return;
    setQuickBusy(true);
    const r = await sendQuick(user.id, no);
    setQuickBusy(false);
    if (!r.ok) return showAlert(r.quota ? 'Hazır cevap hakkın bitti' : 'Gönderilemedi', r.reason);
    void syncThread(user.id, { importDms }).catch(() => {});
    if (r.done) showAlert('Hazır cevap hakkın bitti', r.done);
  };

  // Read only while the app is on the screen: a line that came with the phone in the pocket was marked read, and its
  // sender saw it so.
  useEffect(() => {
    if (AppState.currentState !== 'background') markRead(user.id);
    const sub = AppState.addEventListener('change', (s) => s === 'active' && markRead(user.id));
    return () => sub.remove();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [user.id, messages.length]);

  // The other person's gifts play once on this phone (lib/dm-gift-fx): on opening only the newest one not played yet,
  // then each new one. Only the server's `gift` on a line counts, never its text.
  const openedAt = useRef(0);
  useEffect(() => {
    openedAt.current = Date.now();
  }, [user.id]);
  const peer = real ? toServer(user.id) : null;
  // Their Rütbe rozeti at the top of our messages (their look).
  useLooks(peer ? [peer] : [], !!peer);
  const peerRank = rankOfServer(peer);
  // Özel mesaj balonu (Rütbe şartnamesi §16): each side's messages in their own tier's bubble when their Rütbe gives it
  // (new messages and old alike: only the look changes, never the message). Özel sohbet teması (§18): my own screen
  // only, in my tier's tint.
  const myRankLook = useMyRankLook();
  const myBubble = myRankLook?.bubble ? rankDressOf(myRankLook.tier) : null;
  const theirBubble = peerRank?.bubble ? rankDressOf(peerRank.tier) : null;
  const myTint = myRankLook?.chatTheme ? rankChatTintOf(myRankLook.tier) : null;
  useEffect(() => {
    if (!peer || !messages.length) return;
    let alive = true;
    void giftFxSeen().then(() => {
      if (!alive) return;
      const now = Date.now();
      const r = giftFxToPlay(messages, giftFxPlayedOf(peer), now - openedAt.current < GIFT_FX_OPENING_MS, now);
      noteGiftFxPlayed(peer, r.played);
      for (const { gift: gl } of r.play) {
        const g = gl ? giftById(gl.id) : undefined;
        if (g && gl) stage.play(g, user.name, me.name, gl.count);
      }
    });
    return () => {
      alive = false;
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [peer, messages]);
  /** A tap on a gift's line: its animation again. */
  const replayGift = (m: ChatMessage, gl: DmGift) => {
    const g = giftById(gl.id);
    if (g) stage.play(g, m.fromMe ? me.name : user.name, m.fromMe ? user.name : me.name, gl.count);
  };

  useEffect(
    () => () => {
      if (replyTimer.current) clearTimeout(replyTimer.current);
    },
    [],
  );

  // Demo: everything I sent before the other person's latest message counts as read. A chat with a real person
  // shows the server's read receipt (two blue ticks once they read it, one tick until then).
  const lastTheirs = real ? -1 : messages.map((m) => m.fromMe).lastIndexOf(false);
  // Why the text in the input did not go out (contact details, lib/contact-filter); cleared when it is edited.
  const [refused, setRefused] = useState<string | null>(null);
  // A Coins Bank account may share a phone number here (owners, 11 Dec 2026; the server allows it too).
  const coinsBank = useIsCoinsBank();
  const sharesNumber = useSharesNumber();
  const edit = (next: string | ((d: string) => string)) => {
    setDraft(next);
    setRefused(null);
  };
  const thread = `dm:${user.id}`;
  // `price` goes with it: what a message costs here as this chat shows it now (a moved one is refused, nothing taken).
  const deliver = (text: string, ref: string, event?: number, replyTo?: number) =>
    liveDm(
      user.id,
      text,
      ref,
      (r: SendResult) => {
        if (r.ok) {
          markMessageSent(user.id, ref, r.message);
          // A paid message: the balance and the heart moved.
          if (price > 0) {
            void refreshWallet().catch(() => {});
            reload();
          }
          return;
        }
        setMessageFailed(user.id, ref, r.reason, r.retry);
        // The price moved since this chat read it: read it again, so the bubble's retry pays the price shown.
        if (r.price !== undefined) {
          reload();
          return showAlert('Mesaj ücreti değişti', r.reason);
        }
        if (r.coins) showAlert('Yetersiz jeton', `Bu sohbette mesaj başı ${price} jeton.`, [{ text: 'Vazgeç', style: 'cancel' }, { text: 'Jeton yükle', onPress: () => router.push('/cuzdan') }]);
        // The server refused contact details the app let through (an older rule on this phone): the bubble says
        // why, and the text comes back into an empty input to be changed.
        if (!r.contact) return;
        setRefused(r.reason);
        setDraft((d) => d || text);
      },
      event,
      replyTo,
      price,
    );
  const retry = (m: ChatMessage) => {
    if (!m.ref || m.noRetry) return;
    const refusal = messageRefusal(thread, m.text, 'dm', Date.now(), sharesNumber);
    if (refusal) return setRefused(refusal);
    setMessageFailed(user.id, m.ref, null);
    // A shared event goes again with its event, an answer with its quote (the same ref: one stored copy either way).
    deliver(m.text, m.ref, m.event?.id, m.replyTo?.sid);
  };

  // Long press on a bubble: copy, report (the other person's message), delete on this phone.
  const reportMessage = (m: ChatMessage) => {
    if (real && (m.sid !== undefined || reportsToServer('user', user.id))) {
      // The options sheet is still closing: one sheet at a time.
      setTimeout(() => setReporting(m), 300);
      return;
    }
    // Someone the server doesn't know (the demo, a sample person): the demo files a support ticket.
    report.start({ type: 'user', id: user.id, name: user.name, note: raw(`Mesaj: ${m.text}`), onBlock: isBlocked ? undefined : () => toggleBlock(user.id) }, () => {
      const no = createTicket('Şikâyet', `${user.name} (${user.id}) · Mesaj: "${m.text}"`);
      logSafety('Şikâyet etti', user.id, `Mesaj · #${no}`);
      showAlert('Bildirildi', `Talep #${no}. Moderasyon ekibi mesajı inceleyecek.`);
    });
  };
  // Şikâyet et on one message (owners, 16 Dec 2026): the message itself, who wrote it, quick reasons and a note
  // (components/line-report-sheet); the server keeps its own copy of the message, so only the id goes.
  // A message the server doesn't know by id (kept from an older version): the person is reported with it as the note.
  const lineReport = (m: ChatMessage): LineReport => {
    const sid = m.sid;
    const text = messagePreview(m.text);
    return {
      name: user.name,
      photo: user.avatar,
      publicNo: user.publicNo,
      text,
      photos: true,
      send: (reason, note, photos) =>
        sid !== undefined ? reportDm(sid, reason, note, photos) : liveReport('user', user.id, reason, [raw(`Mesaj: ${text}`), note?.trim()].filter(Boolean).join('\n'), undefined, { photos }),
      onSent: (reason) => logSafety('Şikâyet etti', user.id, reason),
      onBlock: isBlocked ? undefined : () => toggleBlock(user.id),
    };
  };
  // Geri al (owners, 27 Nov 2026): my message within 2 minutes of the server's time, never one that carried money (the
  // server checks; a paid message's fee says so here).
  const canUnsend = (m: ChatMessage) =>
    real && m.fromMe && m.sid !== undefined && !m.retracted && !m.gift && !extras(m.sid)?.fee && m.paidPhoto?.state !== 'open' && !!m.at && serverNowMs() - Date.parse(m.at) < UNSEND_MS;
  const canReply = (m: ChatMessage) => real && m.sid !== undefined && !m.retracted && !m.follow && !m.missed && !m.ready && !(m.paidPhoto && m.paidPhoto.state !== 'open' && !m.fromMe);
  const unsend = async (m: ChatMessage) => {
    if (m.sid === undefined) return;
    try {
      await unsendDm(m.sid);
      if (replying?.sid === m.sid) setReplying(null);
      await syncThread(user.id, { importDms });
    } catch (e) {
      showAlert('Geri alınamadı', errorText(e));
    }
  };
  const messageOptions: SheetOption[] = picked
    ? [
        ...(canReply(picked) ? [{ label: 'Yanıtla', icon: 'arrow-undo-outline' as const, onPress: () => setReplying(picked) }] : []),
        ...(canUnsend(picked) ? [{ label: 'Geri al', icon: 'refresh-outline' as const, onPress: () => void unsend(picked) }] : []),
        ...(picked.retracted || picked.voice ? [] : [{ label: 'Kopyala', icon: 'copy-outline' as const, onPress: () => void copyText(picked.text, 'Mesaj') }]),
        ...(picked.fromMe ? [] : [{ label: 'Şikâyet et', icon: 'flag-outline' as const, onPress: () => reportMessage(picked) }]),
        {
          label: 'Sil',
          icon: 'trash-outline',
          destructive: true,
          onPress: () =>
            showAlert('Mesaj silinsin mi?', real ? 'Yalnızca bu telefondan silinir; karşı taraf görmeye devam eder.' : 'Mesaj bu sohbetten silinir.', [
              { text: 'Vazgeç', style: 'cancel' },
              { text: 'Sil', style: 'destructive', onPress: () => deleteMessage(user.id, picked.id) },
            ]),
        },
      ]
    : [];

  // A photo (live, a real person): opens with the heart level or a mutual follow (the server's pair.photo). It
  // goes to the storage, then as a message; the thread then reads it back from the server (no bubble ahead of it).
  const [sendingPhoto, setSendingPhoto] = useState(false);
  // A photo or a voice whose answer got lost may have gone (and been paid): asked again with the same ref, which the
  // server answers with what it did the first time. A second pick would have been a second, paid message.
  const sendSafely = async (to: string, media: { photo?: string; voice?: string }, extra: { paid?: boolean }) => {
    const ref = newRef();
    const send = () => sendDm(to, '', ref, media.photo, undefined, { ...extra, ...(media.voice && { voice: media.voice }), replyTo: real ? replying?.sid : undefined, price });
    try {
      await send();
    } catch (e) {
      if (!isUnsure(e)) throw e;
      await send();
    }
  };
  // Ücretli fotoğraf (owners, 27 Nov 2026): an approved streamer to someone who pays her (the server's pair.paidPhoto).
  const paidPrice = pair?.paidPhoto ?? 0;
  const freeOpen = !!pair?.photo?.open;
  const photoOpen = freeOpen || paidPrice > 0;
  const [photoChoice, setPhotoChoice] = useState(false);
  const photo = usePhotoPicker();
  const photoTap = () => {
    if (paidPrice > 0 && !sendingPhoto && !isBlocked && !missing) return setPhotoChoice(true);
    void sendPhoto(false);
  };
  const sendPhoto = async (paid: boolean) => {
    if (sendingPhoto || isBlocked || missing) return;
    if (dmMuted) return showSanction(dmMuted);
    if (!allowed.ok) return showAlert('Mesaj gönderilemiyor', allowed.reason);
    if (!paid && !freeOpen) return showAlert('Fotoğraf kilitli', pair?.photo?.why ?? 'Bu sohbette fotoğraf henüz açık değil.');
    if (!mutual && coins < price) {
      return showAlert('Yetersiz jeton', `Karşılıklı takip olmadan mesaj başı ${price} jeton.`, [
        { text: 'Vazgeç', style: 'cancel' },
        { text: 'Jeton yükle', onPress: () => router.push('/cuzdan') },
      ]);
    }
    const to = toServer(user.id);
    if (!to) return;
    const picked = await photo.pick({ quality: 0.7 });
    if (!picked) return;
    setSendingPhoto(true);
    try {
      const url = await uploadPhoto('dm', picked);
      // With the price this chat showed when the photo was chosen: a moved one is refused and nothing is taken.
      await sendSafely(to, { photo: url }, { paid });
      setReplying(null);
      await syncThread(user.id, { importDms });
      reload();
      void refreshWallet().catch(() => {});
    } catch (e) {
      // The price moved: the chat reads it again and shows it before the next try.
      if (movedPrice(e) !== undefined) reload();
      showAlert('Fotoğraf gönderilemedi', errorText(e));
      void syncThread(user.id, { importDms }).catch(() => {});
    } finally {
      setSendingPhoto(false);
    }
  };

  // Sesli mesaj (owners, 17 Dec 2026): the microphone shows while the server's pair.voice is open and nothing is typed;
  // hold to record, let go to send (components/dm-voice). The recording goes to the storage, then as a message priced
  // as a typed one; the thread then reads it back from the server, as a photo.
  const voiceOpen = real && !!pair?.voice?.open && !isBlocked && !missing;
  const [recording, setRecording] = useState<VoiceRecording>(null);
  const [sendingVoice, setSendingVoice] = useState(false);
  const [micHint, setMicHint] = useState(false);
  const hintTimer = useRef<ReturnType<typeof setTimeout> | null>(null);
  useEffect(() => () => void (hintTimer.current && clearTimeout(hintTimer.current)), []);
  const showMicHint = () => {
    setMicHint(true);
    if (hintTimer.current) clearTimeout(hintTimer.current);
    hintTimer.current = setTimeout(() => setMicHint(false), 2500);
  };
  const mayRecord = () => {
    if (sendingVoice) return false;
    if (dmMuted) return (showSanction(dmMuted), false);
    if (!allowed.ok) return (showAlert('Mesaj gönderilemiyor', allowed.reason), false);
    if (!mutual && coins < price) {
      showAlert('Yetersiz jeton', `Karşılıklı takip olmadan mesaj başı ${price} jeton.`, [
        { text: 'Vazgeç', style: 'cancel' },
        { text: 'Jeton yükle', onPress: () => router.push('/cuzdan') },
      ]);
      return false;
    }
    setEmojiOpen(false);
    Keyboard.dismiss();
    return true;
  };
  const sendVoice = async (uri: string) => {
    const to = toServer(user.id);
    if (!to) return;
    setSendingVoice(true);
    try {
      const url = await uploadVoice(uri, 'dmvoice');
      await sendSafely(to, { voice: url }, {});
      setReplying(null);
      await syncThread(user.id, { importDms });
      reload();
      void refreshWallet().catch(() => {});
    } catch (e) {
      if (movedPrice(e) !== undefined) reload();
      showAlert('Sesli mesaj gönderilemedi', errorText(e));
      void syncThread(user.id, { importDms }).catch(() => {});
    } finally {
      setSendingVoice(false);
    }
  };

  // Coins Bank ödeme bilgileri (owners, 14 Dec 2026): a bank sends its WhatsApp number or an IBAN as a card with one
  // tap. Its details are read when the menu opens; none saved yet takes it to Ödeme bilgilerim.
  const [payInfo, setPayInfo] = useState<PayInfo | null>(null);
  const [payOpen, setPayOpen] = useState(false);
  const [sendingCard, setSendingCard] = useState(false);
  const openPay = () => {
    if (dmMuted) return showSanction(dmMuted);
    if (!allowed.ok) return showAlert('Mesaj gönderilemiyor', allowed.reason);
    setPayOpen(true);
    coinsBankPay()
      .then((r) => setPayInfo(parsePayInfo(r)))
      .catch((e) => {
        setPayOpen(false);
        showAlert('Ödeme bilgileri okunamadı', errorText(e));
      });
  };
  const sendPay = async (kind: 'whatsapp' | 'iban' | 'setup', iban?: string) => {
    if (kind === 'setup') return router.push('/coins-bank-odeme');
    const to = toServer(user.id);
    if (!to || sendingCard) return;
    setSendingCard(true);
    try {
      await sendPayCard(to, kind, iban);
      await syncThread(user.id, { importDms });
    } catch (e) {
      showAlert('Gönderilemedi', errorText(e));
    } finally {
      setSendingCard(false);
    }
  };

  // A locked paid photo: its price asked once, then the server takes the coins and shows it.
  const [opening, setOpening] = useState<number | null>(null);
  const openPaid = (m: ChatMessage) => {
    const p = m.paidPhoto;
    if (m.sid === undefined || !p || p.state !== 'locked' || opening) return;
    if (coins < p.price) {
      return showAlert('Yetersiz jeton', `Bu fotoğrafı açmak ${p.price} jeton.`, [
        { text: 'Vazgeç', style: 'cancel' },
        { text: 'Jeton yükle', onPress: () => router.push('/cuzdan') },
      ]);
    }
    showAlert('Ücretli fotoğraf', `${user.name} sana ücretli bir fotoğraf gönderdi. Açmak ${p.price} jeton.`, [
      { text: 'Vazgeç', style: 'cancel' },
      {
        text: `Aç · ${p.price} jeton`,
        onPress: () => {
          const sid = m.sid!;
          setOpening(sid);
          openPaidPhoto(sid, p.price)
            .then(() => {
              void refreshWallet().catch(() => {});
              return syncThread(user.id, { importDms });
            })
            .catch((e) => {
              showAlert('Fotoğraf açılamadı', errorText(e));
              void syncThread(user.id, { importDms }).catch(() => {});
            })
            .finally(() => setOpening(null));
        },
      },
    ]);
  };

  // `sticker` (a sticker token) goes out on its own and leaves the typed draft alone.
  const send = (sticker?: string) => {
    const text = sticker ?? draft.trim();
    if (!text || isBlocked) return;
    if (missing) return showAlert('Kullanıcı bulunamadı', 'Bu kişiye mesaj gönderilemiyor.');
    if (text.length > MAX_LENGTH) return showAlert('Mesaj çok uzun', `Bir mesaj en fazla ${MAX_LENGTH} karakter olabilir.`);
    if (dmMuted) return showSanction(dmMuted);
    if (!allowed.ok) return showAlert('Mesaj gönderilemiyor', allowed.reason);
    // No phone numbers, IBANs, e-mails, links or social media accounts (lib/contact-filter): refused before any
    // coin is spent or a bubble is added, and the text stays in the input. Stickers are catalogue tokens.
    const refusal = sticker ? null : messageRefusal(thread, text, 'dm', Date.now(), sharesNumber);
    if (refusal) return setRefused(refusal);
    // Spam (owners, 26 Nov 2026): one letter or digit, a run of one character (lib/message-quality, the server's rule).
    if (!sticker && !checkQuality(text).ok) return showAlert('Mesaj gönderilemedi', QUALITY_MESSAGE);
    // Mutual follow chats are free; otherwise each message costs coins (price shown before sending). A real
    // person's message is paid on the server with the message; a balance that clearly can't pay is told here.
    if (!mutual && (real ? coins < price : !spendCoins(DM_PRICE, `Mesaj: ${user.name}`))) {
      showAlert('Yetersiz jeton', `Karşılıklı takip olmadan mesaj başı ${price} jeton.`, [
        { text: 'Vazgeç', style: 'cancel' },
        { text: 'Jeton yükle', onPress: () => router.push('/cuzdan') },
      ]);
      return;
    }
    const ref = real ? newRef() : undefined;
    // The quote shows on the bubble at once and stays with it, so "tekrar dene" sends the answer with it again.
    const quote = real && replying ? quoteOf(replying) : undefined;
    sendMessage(user.id, text, true, undefined, ref, undefined, quote);
    noteSent(thread, text);
    setEmojiOpen(false);
    setReplying(null);
    if (!sticker) setDraft('');
    if (ref) return deliver(text, ref, undefined, quote?.sid);
    // Fake reply so the prototype feels real.
    setTyping(true);
    replyTimer.current = setTimeout(() => {
      setTyping(false);
      sendMessage(user.id, BOT_LINES[Math.floor(Math.random() * BOT_LINES.length)], false);
    }, 1500);
  };

  // A row's taps go through `acts`, which never changes, to this render's handlers (`latest`): the rows (DmRow, memo)
  // then redraw only when their own message, what it carries or the chat's look changes, never on a keystroke.
  const handlers: RowActs = {
    pick: setPicked,
    reply: setReplying,
    view: setViewing,
    retry,
    replay: replayGift,
    openPaid,
    // A suspicious message (lib/safety): that message itself is reported, as from its long press. The demo files a ticket.
    flag: (m) =>
      real && m.sid !== undefined ? setReporting(m) :
      report.start({ type: 'user', id: user.id, name: user.name, note: raw(`Mesaj: ${m.text}`), onBlock: isBlocked ? undefined : () => toggleBlock(user.id) }, () => {
        const no = createTicket('Şikâyet', `${user.name} (${user.id}) · Şüpheli mesaj: "${m.text}"`);
        logSafety('Şikâyet etti', user.id, `Şüpheli mesaj · #${no}`);
        showAlert('Bildirildi', `Talep #${no}. Moderasyon ekibi mesajı inceleyecek.`, [
          { text: 'Tamam', style: 'cancel' },
          { text: `${user.name} kişisini engelle`, style: 'destructive', onPress: () => !isBlocked && toggleBlock(user.id) },
        ]);
      }),
  };
  const latest = useRef(handlers);
  useEffect(() => {
    latest.current = handlers;
  });
  const acts = useMemo<RowActs>(
    () => ({
      pick: (m) => latest.current.pick(m),
      reply: (m) => latest.current.reply(m),
      view: (uri) => latest.current.view(uri),
      retry: (m) => latest.current.retry(m),
      replay: (m, g) => latest.current.replay(m, g),
      openPaid: (m) => latest.current.openPaid(m),
      flag: (m) => latest.current.flag(m),
    }),
    [],
  );
  const shown = useMemo(() => [...(last && messages.length > last ? messages.slice(-last) : messages)].reverse(), [messages, last]);
  const mineColors = coupleBubble ? COUPLE_BUBBLE : gradientDeep;
  const mineDress = coupleBubble ? null : myBubble;

  return (
    <>
      {header(typing, pair)}
      {heart && (paidPair(pair) || heart.level > 0) && <HeartBar heart={heart} pair={pair} />}
      <Body style={{ flex: 1 }}>
        {myTint && <LinearGradient colors={myTint} start={{ x: 0.5, y: 0 }} end={{ x: 0.5, y: 0.6 }} style={{ position: 'absolute', left: 0, right: 0, top: 0, bottom: 0 }} pointerEvents="none" />}
        {coupleTheme && <LinearGradient pointerEvents="none" colors={coupleTheme} start={{ x: 0, y: 0 }} end={{ x: 1, y: 1 }} style={styles.coupleTheme} />}
        <FlatList
          data={shown}
          inverted
          keyExtractor={(m) => m.id}
          // A touch on the messages closes the emoji panel (as does the back button).
          onTouchStart={emojiOpen ? () => setEmojiOpen(false) : undefined}
          contentContainerStyle={{ padding: compact ? 12 : 16, gap: 8 }}
          // Inverted: the list's end is the chat's top. After a failed read only the line below asks again. The room's sheet
          // reads only until it has more than it shows.
          onEndReached={real && (!last || messages.length <= last) && older === 'some' ? () => void loadOlder() : undefined}
          onEndReachedThreshold={0.5}
          ListFooterComponent={
            last && messages.length > last ? (
              <Pressable onPress={onMore} disabled={!onMore} style={styles.more} accessibilityRole="button" accessibilityLabel="Önceki mesajlar: sohbetin tamamını aç">
                <Text style={styles.moreText}>Önceki mesajlar</Text>
                <Ionicons name="chevron-forward" size={14} color={colors.primary} />
              </Pressable>
            ) : (
            <View style={[styles.intro, compact && { paddingVertical: 12 }]}>
              <Avatar uri={missing ? '' : user.avatar} size={compact ? 52 : 72} ring />
              <View style={{ flexDirection: 'row', alignItems: 'center', gap: 6 }}>
                <Text style={styles.introName}>{missing ? 'Kullanıcı bulunamadı' : user.age > 0 ? `${user.name}, ${user.age}` : user.name}</Text>
                {!missing && peerRank?.badge && <RankBadge tier={peerRank.tier} size={20} />}
              </View>
              {!missing && !!user.bio && <Text style={styles.status}>{user.bio}</Text>}
              {older === 'loading' && messages.length >= 15 && <ActivityIndicator color={colors.textDim} />}
              {older === 'failed' && (
                <Pressable onPress={() => void loadOlder()} style={styles.more} accessibilityRole="button">
                  <Text style={styles.moreText}>Eski mesajlar yüklenemedi. Tekrar denemek için dokun.</Text>
                </Pressable>
              )}
            </View>
            )
          }
          renderItem={({ item }) => (
            <DmRow
              item={item}
              peerId={user.id}
              peerName={user.name}
              real={real}
              demoRead={!real && messages.indexOf(item) < lastTheirs}
              extra={extras(item.sid)}
              mineColors={mineColors}
              mineDress={mineDress}
              theirBubble={theirBubble}
              opening={opening !== null && opening === item.sid}
              answerable={canReply(item)}
              acts={acts}
            />
          )}
        />
        {missing ? (
          <Text style={styles.notice}>Kullanıcı bulunamadı; bu kişiye mesaj gönderilemiyor.</Text>
        ) : isBlocked ? (
          <Text style={styles.notice}>Bu kullanıcıyı engelledin; mesaj gönderemezsin.</Text>
        ) : !allowed.ok ? (
          <Text style={[styles.notice, { color: colors.gold, textAlign: 'center' }]}>{allowed.reason}</Text>
        ) : (
          !mutual && (
            // Tapping follows; once you follow, it only explains (tapping again must not unfollow).
            <Pressable
              style={styles.paywall}
              onPress={() => {
                toggleFollow(user.id);
                // The server's follow lands first; then the price is read again (free once it is mutual).
                if (real) setTimeout(reload, 1500);
              }}
              disabled={following.has(user.id)}
              accessibilityRole="button"
              accessibilityLabel={following.has(user.id) ? undefined : `${user.name} kişisini takip et`}
            >
              <Icon3D name="coin" size={16} />
              <Text style={styles.paywallText}>
                Mesaj başı {price} jeton · {following.has(user.id) ? `${user.name} seni takip etmiyor` : 'Takip et, karşılıklıysa ücretsiz'}
              </Text>
            </Pressable>
          )
        )}
        {dmMuted && (
          <View style={{ paddingHorizontal: 12, paddingBottom: 6 }}>
            <MuteBanner s={dmMuted} text="Mesaj gönderme kısıtlı" />
          </View>
        )}
        <ContactNote text={refused} />
        {emojiOpen && <EmojiPanel onPick={(e) => (stickerIdOf(e) ? send(e) : edit((d) => d + e))} onClose={() => setEmojiOpen(false)} />}
        {replying && (
          <View style={styles.replyBar}>
            <View style={styles.replyAccent} />
            <View style={{ flex: 1, minWidth: 0 }}>
              <Text style={styles.replyWho}>{replying.fromMe ? 'Kendi mesajını yanıtlıyorsun' : `${user.name} kişisine yanıt`}</Text>
              <Text style={styles.replyText} numberOfLines={1}>
                {replying.image && replying.text === 'Fotoğraf' ? '📷 Fotoğraf' : replying.text}
              </Text>
            </View>
            <Pressable onPress={() => setReplying(null)} hitSlop={10} accessibilityLabel="Yanıtı iptal et">
              <Ionicons name="close" size={20} color={colors.textDim} />
            </Pressable>
          </View>
        )}
        {!recording && micHint && (
          <View style={{ paddingHorizontal: 10, paddingTop: 6 }}>
            <VoiceStrip rec={null} hint />
          </View>
        )}
        <View style={styles.inputRow}>
          {recording ? (
            <VoiceStrip rec={recording} hint={false} />
          ) : (
          <>
          {/* The panel and the keyboard take turns: together they leave no room for the messages on a small phone. */}
          <Pressable
            onPress={() => {
              if (!emojiOpen) Keyboard.dismiss();
              setEmojiOpen(!emojiOpen);
            }}
            accessibilityLabel="Emoji"
            hitSlop={COMPOSER_ICON_SLOP}
            style={styles.composerIcon}>
            <Ionicons name={emojiOpen ? 'close-circle' : 'happy-outline'} size={26} color={colors.textDim} />
          </Pressable>
          {!missing && !isBlocked && (
            <Pressable onPress={gift.open} accessibilityLabel="Hediye gönder" hitSlop={COMPOSER_ICON_SLOP} style={styles.composerIcon}>
              <Ionicons name="gift-outline" size={24} color={colors.pink} />
            </Pressable>
          )}
          {real && !isBlocked && (
            <Pressable
              onPress={photoTap}
              disabled={sendingPhoto}
              style={[styles.composerIcon, { opacity: photoOpen && !sendingPhoto ? 1 : 0.45 }]}
              accessibilityLabel={photoOpen ? 'Fotoğraf gönder' : 'Fotoğraf (kilitli)'}
              accessibilityState={{ disabled: !photoOpen || sendingPhoto, busy: sendingPhoto }}
              hitSlop={COMPOSER_ICON_SLOP}>
              <Ionicons name="image-outline" size={23} color={colors.textDim} />
            </Pressable>
          )}
          {real && coinsBank && !isBlocked && !missing && (
            <Pressable
              onPress={openPay}
              disabled={sendingCard}
              style={[styles.composerIcon, { opacity: sendingCard ? 0.45 : 1 }]}
              accessibilityLabel="Ödeme bilgisi gönder"
              accessibilityState={{ busy: sendingCard }}
              hitSlop={COMPOSER_ICON_SLOP}>
              <Ionicons name="wallet-outline" size={23} color={colors.gold} />
            </Pressable>
          )}
          {quick && wroteToMe && !isBlocked && !dmMuted && (
            <Pressable
              onPress={() => setQuickOpen(true)}
              disabled={quickBusy}
              style={{ opacity: quick.left > 0 && !quickBusy ? 1 : 0.45 }}
              accessibilityLabel={`Hazır cevap, bugün ${quick.left}/${quick.total} hakkın var`}
              hitSlop={6}>
              <Ionicons name="flash-outline" size={23} color={colors.gold} />
            </Pressable>
          )}
          {/* Wraps up to a few lines; the keyboard's send key sends and the keyboard stays open for the next one.
              Web: Enter sends, Shift+Enter is a new line (lib/enter-sends). */}
          <TextInput
            value={draft}
            onChangeText={edit}
            onFocus={() => setEmojiOpen(false)}
            onSubmitEditing={() => send()}
            onKeyPress={Platform.OS === 'web' ? (e) => onWebEnter(e, () => send()) : undefined}
            submitBehavior="submit"
            multiline
            maxLength={MAX_LENGTH}
            editable={!dmMuted && !missing}
            placeholder={missing ? 'Kullanıcı bulunamadı' : dmMuted ? 'Mesaj gönderemezsin' : 'Mesaj yaz...'}
            placeholderTextColor={colors.textDim}
            style={styles.input}
            returnKeyType="send"
          />
          </>
          )}
          {/* Nothing typed: the microphone (hold to record) in the send button's place, as long as it is held. */}
          {voiceOpen && (recording || (!draft.trim() && !dmMuted)) ? (
            sendingVoice ? (
              <View style={[styles.sendBtn, { backgroundColor: colors.primary }]} accessibilityLabel="Sesli mesaj gönderiliyor">
                <ActivityIndicator color="#fff" />
              </View>
            ) : (
              <VoiceHoldMic seconds={pair?.voice?.seconds} mayRecord={mayRecord} onState={setRecording} onRecorded={(uri) => void sendVoice(uri)} onTap={showMicHint} />
            )
          ) : (
            <Pressable onPress={() => send()} accessibilityLabel="Gönder" hitSlop={4}>
              <LinearGradient colors={gradientDeep} style={styles.sendBtn}>
                <Ionicons name="send" size={18} color="#fff" />
              </LinearGradient>
            </Pressable>
          )}
        </View>
      </Body>
      {report.sheet}
      {gift.sheet}
      {/* A photo taken back while it is open (its message has no photo any more) closes with it. */}
      <PhotoViewer uri={viewing && messages.some((m) => m.image === viewing) ? viewing : null} onClose={() => setViewing(null)} />
      <ActionSheet visible={!!picked} options={messageOptions} onClose={() => setPicked(null)} />
      <ActionSheet
        visible={photoChoice}
        title="Fotoğraf gönder"
        options={[
          ...(freeOpen ? [{ label: 'Ücretsiz gönder', icon: 'image-outline' as const, onPress: () => void sendPhoto(false) }] : []),
          // What she earns, not what he pays (owners, 2 Jan 2027: "Ücretli gönder" wasn't understood). 1 coin = 1 diamond.
          { label: `Özel fotoğraf gönder · ${paidPrice} elmas kazan`, icon: 'lock-closed-outline' as const, onPress: () => void sendPhoto(true) },
        ]}
        onClose={() => setPhotoChoice(false)}
      />
      {photo.sheet}
      <ActionSheet
        visible={payOpen && payInfo !== null}
        title="Ödeme bilgisi gönder"
        options={[
          ...sendChoices(payInfo).map((c) => ({
            label: c.label,
            icon: (c.kind === 'whatsapp' ? 'logo-whatsapp' : c.kind === 'iban' ? 'card-outline' : 'add-circle-outline') as 'card-outline',
            onPress: () => void sendPay(c.kind, c.iban),
          })),
          ...(payInfo && (payInfo.whatsapp || payInfo.ibans.length) ? [{ label: 'Ödeme bilgilerimi düzenle', icon: 'create-outline' as const, onPress: () => router.push('/coins-bank-odeme') }] : []),
        ]}
        onClose={() => {
          setPayOpen(false);
          setPayInfo(null);
        }}
      />
      {quick && (
        <ActionSheet
          visible={quickOpen}
          title={quick.left > 0 ? `Bugünkü hazır cevap hakkın: ${quick.left}/${quick.total}` : (quick.done ?? 'Bugünkü hazır cevap hakkın bitti')}
          options={quick.left > 0 ? quick.replies.map((r) => ({ label: r.text, icon: 'flash-outline' as const, onPress: () => void pickQuick(r.no) })) : []}
          onClose={() => setQuickOpen(false)}
        />
      )}
      <LineReportSheet report={reporting ? lineReport(reporting) : null} onClose={() => setReporting(null)} />
      {!stageProp && ownStage.node}
    </>
  );
}

/** What a tap on a row does: ChatThread's handlers, reached through an object that stays the same (`acts`). */
type RowActs = {
  pick: (m: ChatMessage) => void;
  /** iPhone: the message was swiped to the right (components/swipe-reply). */
  reply: (m: ChatMessage) => void;
  view: (uri: string) => void;
  retry: (m: ChatMessage) => void;
  replay: (m: ChatMessage, g: DmGift) => void;
  openPaid: (m: ChatMessage) => void;
  flag: (m: ChatMessage) => void;
};

/**
 * One line of the chat. Memo: it redraws when its message, what it carries (`extra`: reward, fee, label) or the chat's
 * look changes, not when the chat around it does (a keystroke, the store, another line's countdown).
 */
const DmRow = memo(function DmRow({
  item,
  peerId,
  peerName,
  real,
  demoRead,
  extra,
  mineColors,
  mineDress,
  theirBubble,
  opening,
  answerable,
  acts,
}: {
  item: ChatMessage;
  peerId: string;
  peerName: string;
  real: boolean;
  /** The demo's read mark: sent before the other person's latest message. */
  demoRead: boolean;
  extra: MsgExtra | undefined;
  mineColors: readonly [string, string, ...string[]];
  /** My bubble's dress (my Rütbe), none with my partner. */
  mineDress: BubbleDress | null;
  /** Their bubble's dress (their Rütbe). */
  theirBubble: BubbleDress | null;
  /** This line's paid photo is being opened. */
  opening: boolean;
  /** Yanıtla works on it. */
  answerable: boolean;
  acts: RowActs;
}) {
  const { colors } = useTheme();
  const styles = useStyles();
  const theirDress = item.retracted ? null : theirBubble;
  const label = sourceLabel(item.source ?? extra?.source, item.fromMe);
  // They followed me (the server's line, lib/dm-thread): a note in the middle, not a message.
  if (item.follow)
    return (
      <View style={styles.followNote} accessible accessibilityLabel={`${peerName} seni takip etti, ${messageTime(item)}`}>
        <Ionicons name="person-add" size={13} color={colors.textDim} />
        <Text style={styles.followNoteText} numberOfLines={2}>
          {peerName} seni takip etti · {messageTime(item)}
        </Text>
      </View>
    );
  // A call nobody answered (the server's line): a note; a tap calls (back).
  if (item.missed)
    return (
      <Pressable
        style={[styles.followNote, styles.missedNote]}
        onPress={() => router.push({ pathname: '/arama/[id]', params: { id: peerId, mode: item.missed === 'video' ? 'goruntulu' : 'sesli' } })}
        accessibilityRole="button"
        accessibilityLabel={`${item.fromMe ? 'Aramana cevap verilmedi' : `${peerName} aradı, cevaplamadın`}, ${messageTime(item)}. Aramak için dokun`}>
        <View style={styles.missedIcon}>
          <Ionicons name={item.missed === 'video' ? 'videocam' : 'call'} size={14} color="#fff" />
        </View>
        <View style={{ flexShrink: 1 }}>
          <Text style={[styles.followNoteText, styles.missedText]} numberOfLines={1}>
            Cevapsız {item.missed === 'video' ? 'görüntülü' : 'sesli'} arama
          </Text>
          <Text style={styles.followNoteText} numberOfLines={1}>
            {item.fromMe ? 'Cevap vermedi' : 'Seni aradı'} · {messageTime(item)}
          </Text>
        </View>
        <Text style={styles.missedGo}>{item.fromMe ? 'Tekrar ara' : 'Geri ara'}</Text>
      </Pressable>
    );
  // He has coins now and asks her to call again (the server's line): on her side a tap calls.
  if (item.ready) {
    const note = (
      <>
        <View style={[styles.missedIcon, { backgroundColor: '#22A565' }]}>
          <Ionicons name={item.ready === 'video' ? 'videocam' : 'call'} size={14} color="#fff" />
        </View>
        <View style={{ flexShrink: 1 }}>
          <Text style={[styles.followNoteText, styles.missedText]} numberOfLines={2}>
            Şimdi müsaitim, arayabilirsin
          </Text>
          <Text style={styles.followNoteText} numberOfLines={1}>
            {item.fromMe ? 'Haber verdin' : peerName} · {messageTime(item)}
          </Text>
        </View>
      </>
    );
    if (item.fromMe) return <View style={[styles.followNote, styles.missedNote]}>{note}</View>;
    return (
      <Pressable
        style={[styles.followNote, styles.missedNote]}
        onPress={() => router.push({ pathname: '/arama/[id]', params: { id: peerId, mode: item.ready === 'video' ? 'goruntulu' : 'sesli' } })}
        accessibilityRole="button"
        accessibilityLabel={`${peerName}: Şimdi müsaitim, arayabilirsin. Aramak için dokun`}>
        {note}
        <Text style={styles.missedGo}>Ara</Text>
      </Pressable>
    );
  }
  const reply = answerable ? () => acts.reply(item) : undefined;
  if (item.fromMe)
    return (
      <SwipeReply onReply={reply}>
      <Pressable onLongPress={() => acts.pick(item)} delayLongPress={350} style={styles.mine} accessibilityHint="Seçenekler için basılı tut">
        {!!label && <Text style={[styles.autoLabel, { alignSelf: 'flex-end' }]}>{label}</Text>}
        <MineBubble colors={mineColors} dress={item.retracted ? null : mineDress} style={[styles.bubble, styles.mineBubble, item.retracted && styles.retractedBubble]}>
          {item.replyTo && <Quote q={item.replyTo} who={item.replyTo.fromMe ? 'Sen' : peerName} />}
          {!!item.image && (
            <Pressable onPress={() => acts.view(item.image!)} onLongPress={() => acts.pick(item)} delayLongPress={350} accessibilityRole="imagebutton" accessibilityLabel="Fotoğraf. Büyütmek için dokun">
              <Image source={{ uri: item.image }} style={styles.photo} resizeMode="cover" resizeMethod="resize" />
            </Pressable>
          )}
          {item.voice && !item.retracted ? (
            <DmVoiceNote url={item.voice.url} ms={item.voice.ms} mine onLongPress={() => acts.pick(item)} />
          ) : item.shopGift ? (
            <ShopGiftView card={item.shopGift} from={peerName} />
          ) : item.card ? (
            <PayCardView card={item.card} />
          ) : item.gift ? (
            <GiftLine gift={item.gift} text={item.text} onPlay={() => acts.replay(item, item.gift!)} onLongPress={() => acts.pick(item)} />
          ) : (
            !(item.image && item.text === 'Fotoğraf') && <MessageText text={inviteOf(item)?.line ?? item.text} at={item.at} style={[styles.bubbleText, item.retracted && styles.retractedText]} />
          )}
          {item.paidPhoto && <PaidMark p={item.paidPhoto} />}
          {item.room ? <RoomCard room={item.room} /> : inviteOf(item) && <SharedRoomCard invite={inviteOf(item)!} />}
          {item.event && <EventCard event={item.event} />}
          <Text style={styles.time}>
            {messageTime(item)}{' '}
            {item.failed ? (
              <Text style={{ color: '#FECACA' }}>!</Text>
            ) : real ? (
              <Text style={{ color: item.read ? '#7DD3FC' : 'rgba(255,255,255,0.7)' }} accessibilityLabel={item.read ? 'Okundu' : 'Gönderildi'}>
                {item.read ? '✓✓' : '✓'}
              </Text>
            ) : (
              <Text style={{ color: demoRead ? '#7DD3FC' : 'rgba(255,255,255,0.7)' }}>✓✓</Text>
            )}
          </Text>
          {/* Why it didn't go (the server's words); "tekrar dene" only when a retry can help. */}
          {item.failed && <Text style={[styles.time, styles.failed]}>{`Gönderilemedi · ${item.failed}`}</Text>}
          {item.failed && !item.noRetry && (
            <Pressable onPress={() => acts.retry(item)} accessibilityRole="button" accessibilityLabel="Mesajı tekrar gönder" hitSlop={8}>
              <Text style={[styles.time, styles.failed, { textDecorationLine: 'underline' }]}>Tekrar dene</Text>
            </Pressable>
          )}
        </MineBubble>
        {/* My paid message: its coins only (never what the other one earns). */}
        {!!extra?.fee && <Text style={styles.feeLine}>{feeLine(extra.fee)}</Text>}
      </Pressable>
      </SwipeReply>
    );
  return (
    <SwipeReply onReply={reply}>
    <View style={{ gap: 6 }}>
      {!!label && <Text style={styles.autoLabel}>{label}</Text>}
      <Pressable onLongPress={() => acts.pick(item)} delayLongPress={350} style={[styles.bubble, styles.theirs, theirDress && [DRESSED, { boxShadow: 'none' }], item.retracted && styles.retractedBubble]} accessibilityHint="Seçenekler için basılı tut">
        {theirDress && <BubbleSkin dress={theirDress} style={[styles.bubble, styles.theirs]} />}
        {item.replyTo && <Quote q={item.replyTo} who={item.replyTo.fromMe ? 'Sen' : peerName} theirs />}
        {item.paidPhoto?.state === 'locked' && <LockedPhoto p={item.paidPhoto} busy={opening} onOpen={() => acts.openPaid(item)} />}
        {!!item.image && (
          <Pressable onPress={() => acts.view(item.image!)} onLongPress={() => acts.pick(item)} delayLongPress={350} accessibilityRole="imagebutton" accessibilityLabel="Fotoğraf. Büyütmek için dokun">
            <Image source={{ uri: item.image }} style={styles.photo} resizeMode="cover" resizeMethod="resize" />
          </Pressable>
        )}
        {item.voice && !item.retracted ? (
          <DmVoiceNote url={item.voice.url} ms={item.voice.ms} mine={!!theirDress} onLongPress={() => acts.pick(item)} />
        ) : item.shopGift ? (
          <ShopGiftView card={item.shopGift} from={peerName} theirs />
        ) : item.card ? (
          <PayCardView card={item.card} theirs />
        ) : item.gift ? (
          <GiftLine gift={item.gift} text={item.text} theirs onPlay={() => acts.replay(item, item.gift!)} onLongPress={() => acts.pick(item)} />
        ) : (
          !(item.image && item.text === 'Fotoğraf') && item.paidPhoto?.state !== 'locked' && <MessageText text={inviteOf(item)?.line ?? item.text} at={item.at} style={[styles.bubbleText, styles.theirsText, theirDress && { color: '#fff' }, item.retracted && styles.retractedText]} />
        )}
        {item.room ? <RoomCard room={item.room} theirs /> : inviteOf(item) && <SharedRoomCard invite={inviteOf(item)!} theirs />}
        {item.event && <EventCard event={item.event} theirs />}
        <Text style={[styles.time, styles.theirsTime, theirDress && { color: 'rgba(255,255,255,0.8)' }]}>{messageTime(item)}</Text>
      </Pressable>
      {!!extra?.reward && <RewardNote reward={extra.reward} />}
      {!item.card && !item.shopGift && !item.voice && <SafetyNote text={item.text} onReport={() => acts.flag(item)} />}
    </View>
    </SwipeReply>
  );
});

/** A gift's line (the server's `gift`): its picture, who sent it, its name and count; a tap plays it again. */
function GiftLine({ gift, text, theirs, onPlay, onLongPress }: { gift: DmGift; text: string; theirs?: boolean; onPlay: () => void; onLongPress: () => void }) {
  const styles = useStyles();
  const known = giftById(gift.id);
  const name = `${known?.name ?? giftNameOfText(text)}${gift.count > 1 ? ` ×${gift.count}` : ''}`;
  const kind = theirs ? 'Hediye gönderdi' : 'Hediye gönderdin';
  return (
    <Pressable
      onPress={known ? onPlay : undefined}
      onLongPress={onLongPress}
      delayLongPress={350}
      style={styles.giftLine}
      accessibilityRole="button"
      accessibilityLabel={`${kind}: ${name}`}
      accessibilityHint={known ? 'Animasyonu yeniden oynatır' : undefined}
    >
      <GiftArt giftId={gift.id} emoji={known?.emoji ?? '🎁'} size={44} textStyle={styles.giftLineEmoji} />
      <View style={{ flexShrink: 1 }}>
        <Text style={[styles.giftLineKind, theirs && styles.giftLineKindTheirs]}>🎁 {kind}</Text>
        <Text style={[styles.giftLineName, theirs && styles.theirsText]} numberOfLines={2}>
          {name}
        </Text>
      </View>
    </Pressable>
  );
}

/** A message that is a room's invite line with its number (lib/room-social): the other side's copy has no card of its own. */
const inviteOf = (m: { text: string; gift?: unknown; image?: string }) => (m.gift || m.image ? null : sharedRoomInvite(m.text));

/**
 * A room invite (owners, 26 Nov 2026): the room's cover, its name and "Katıl". Opening it goes through /oda/<id>,
 * which asks first when another room is open ("Başka bir odaya geçilsin mi?", components/room/session-ui).
 */
function InviteCard({ title, cover, seed, state, onJoin, theirs }: { title: string; cover: string; seed: string; state: 'open' | 'looking' | 'closed'; onJoin: () => void; theirs?: boolean }) {
  const styles = useStyles();
  const { tone } = useTheme();
  const closed = state === 'closed';
  return (
    <Pressable onPress={onJoin} disabled={state !== 'open'} style={[styles.inviteCard, theirs && styles.roomCardTheirs]} accessibilityRole="button" accessibilityLabel={closed ? `${title} odası şu an kapalı` : `${title} odasına katıl`}>
      <Photo uri={cover} kind="cover" seed={seed} style={[styles.inviteCover, closed && { opacity: 0.45 }]} />
      <View style={styles.inviteFoot}>
        <Text style={[styles.roomTitle, theirs && styles.theirsText, { flex: 1 }]} numberOfLines={1}>
          {title}
        </Text>
        {state === 'looking' ? (
          <ActivityIndicator size="small" color={theirs ? undefined : '#fff'} />
        ) : closed ? (
          <Text style={[styles.roomJoin, theirs && styles.roomJoinTheirs]}>Oda kapalı</Text>
        ) : (
          <LinearGradient colors={[inTone(tone, '#FF5FA2'), inTone(tone, '#C2306E')]} start={{ x: 0, y: 0 }} end={{ x: 1, y: 1 }} style={styles.joinBtn}>
            <Ionicons name="mic" size={13} color="#fff" />
            <Text style={styles.joinText}>Katıl</Text>
          </LinearGradient>
        )}
      </View>
    </Pressable>
  );
}

/** The message an answer quotes (Yanıtla): who wrote it and its first line. */
function Quote({ q, who, theirs }: { q: NonNullable<ChatMessage['replyTo']>; who: string; theirs?: boolean }) {
  const styles = useStyles();
  return (
    <View style={[styles.quote, theirs && styles.quoteTheirs]}>
      <Text style={[styles.quoteWho, theirs && styles.quoteWhoTheirs]} numberOfLines={1}>
        {who}
      </Text>
      <Text style={[styles.quoteText, theirs && styles.quoteTextTheirs]} numberOfLines={2}>
        {q.photo && q.text === 'Fotoğraf' ? '📷 Fotoğraf' : q.text}
      </Text>
    </View>
  );
}

/** Seconds left until `until` on the server's clock, ticking every second (0 when past). */
function useSecondsLeft(until: string) {
  const end = Date.parse(until);
  const left = () => (Number.isNaN(end) ? 0 : Math.max(0, Math.ceil((end - serverNowMs()) / 1000)));
  const [s, setS] = useState(left);
  useEffect(() => {
    const t = setInterval(() => setS(left()), 1000);
    return () => clearInterval(t);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [until]);
  return s;
}

/** A paid photo not opened yet: its price, the time left, and "Aç". Gone when the time runs out (the next sync drops it). */
function LockedPhoto({ p, busy, onOpen }: { p: NonNullable<ChatMessage['paidPhoto']>; busy: boolean; onOpen: () => void }) {
  const styles = useStyles();
  const { tone } = useTheme();
  const left = useSecondsLeft(p.until);
  const over = left <= 0;
  return (
    <Pressable onPress={onOpen} disabled={busy || over} style={styles.locked} accessibilityRole="button" accessibilityLabel={over ? 'Ücretli fotoğrafın süresi doldu' : `Ücretli fotoğraf, ${p.price} jeton, açmak için dokun`}>
      <Ionicons name="lock-closed" size={30} color="#fff" />
      <Text style={styles.lockedTitle}>Ücretli fotoğraf</Text>
      {over ? (
        <Text style={styles.lockedNote}>Süresi doldu</Text>
      ) : (
        <>
          <LinearGradient colors={[inTone(tone, '#FF5FA2'), inTone(tone, '#C2306E')]} start={{ x: 0, y: 0 }} end={{ x: 1, y: 1 }} style={styles.lockedBtn}>
            {busy ? <ActivityIndicator size="small" color="#fff" /> : <Icon3D name="coin" size={14} />}
            <Text style={styles.lockedBtnText}>Aç · {p.price} jeton</Text>
          </LinearGradient>
          <Text style={styles.lockedNote}>{`${Math.floor(left / 60)}:${String(left % 60).padStart(2, '0')} içinde açılmazsa silinir`}</Text>
        </>
      )}
    </Pressable>
  );
}

/** My paid photo: its price and what happened to it. */
function PaidMark({ p }: { p: NonNullable<ChatMessage['paidPhoto']> }) {
  const styles = useStyles();
  const left = useSecondsLeft(p.until);
  const text = p.state === 'open' ? `🔓 Açıldı · ${p.price} jeton` : p.state === 'expired' || left <= 0 ? '⌛ Açılmadı, silindi' : `🔒 ${p.price} jeton · açılmayı bekliyor`;
  return <Text style={styles.paidMark}>{text}</Text>;
}

/** Room invite sent from a room's "Paylaş" (my own copy carries the room). */
function RoomCard({ room, theirs }: { room: RoomInviteCard; theirs?: boolean }) {
  return <InviteCard title={room.title} cover={room.cover} seed={room.roomId} state="open" onJoin={() => router.push(`/oda/${room.roomId}`)} theirs={theirs} />;
}

/** An invite that came as its text (the server keeps only that): the room is found by its number among the open ones. */
function SharedRoomCard({ invite, theirs }: { invite: { code: string; title: string }; theirs?: boolean }) {
  const list = useServerRoomList();
  const listed = list.find((r) => r.code === invite.code) ?? null;
  const [looked, setLooked] = useState<'looking' | 'done'>(listed ? 'done' : 'looking');
  useEffect(() => {
    if (listed) return;
    let alive = true;
    serverRoomByCode(invite.code)
      .catch(() => null)
      .finally(() => alive && setLooked('done'));
    return () => {
      alive = false;
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [invite.code]);
  const room = listed;
  const state = room ? 'open' : looked === 'looking' ? 'looking' : 'closed';
  const join = async () => {
    // Read again on the tap: the room may have closed since the card was drawn.
    const now = await serverRoomByCode(invite.code).catch(() => null);
    if (now) router.push(`/oda/${now.id}`);
    else showAlert('Oda şu an açık değil', 'Bu oda kapanmış ya da içinde kimse yok. Biraz sonra tekrar dene.');
  };
  return <InviteCard title={room?.title ?? invite.title} cover={room?.cover ?? ''} seed={invite.code} state={state} onJoin={() => void join()} theirs={theirs} />;
}

/** An event sent from its detail's "Arkadaşına gönder": opens it in Etkinlik Merkezi (which shows its state now). */
function EventCard({ event, theirs }: { event: EventShareCard; theirs?: boolean }) {
  const { colors } = useTheme();
  const styles = useStyles();
  return (
    <Pressable onPress={() => openEvents({ id: event.id })} style={[styles.roomCard, theirs && styles.roomCardTheirs]} accessibilityRole="button" accessibilityLabel={`${event.title} etkinliğini aç`}>
      <View style={styles.eventIcon}>
        <Ionicons name="calendar" size={22} color="#fff" />
      </View>
      <View style={{ flex: 1, minWidth: 0 }}>
        <Text style={[styles.roomTitle, theirs && styles.theirsText]} numberOfLines={1}>
          {event.title}
        </Text>
        <Text style={[styles.roomJoin, theirs && styles.roomJoinTheirs]} numberOfLines={1}>
          {event.startsAt ? `${whenText(event.startsAt)} · Etkinliği gör` : 'Etkinliği gör'}
        </Text>
      </View>
      <Ionicons name="chevron-forward" size={18} color={theirs ? colors.text : '#fff'} />
    </Pressable>
  );
}

/**
 * Under a paid message a streamer received: the diamonds, the time left or what came of it (lib/msg-reward). The
 * countdown redraws this line alone, each second while the reward waits.
 */
function RewardNote({ reward }: { reward: MsgReward }) {
  const { colors } = useTheme();
  const styles = useStyles();
  const line = useRewardLine(reward);
  const color = line.tone === 'gold' ? colors.gold : line.tone === 'ok' ? '#34D399' : colors.textDim;
  return (
    <View style={[styles.reward, { borderColor: `${color}66` }]} accessibilityLabel={[line.title, line.sub].filter(Boolean).join('. ')}>
      <Text style={[styles.rewardTitle, { color }]}>{line.title}</Text>
      {!!line.sub && <Text style={styles.rewardSub}>{line.sub}</Text>}
    </View>
  );
}

function SafetyNote({ text, onReport }: { text: string; onReport: () => void }) {
  const { colors } = useTheme();
  const styles = useStyles();
  const warning = incomingWarning(scanMessage(text));
  if (!warning) return null;
  return (
    <View style={styles.safety} accessibilityRole="alert">
      <Ionicons name="shield-half" size={18} color={colors.gold} />
      <Text style={styles.safetyText}>{warning}</Text>
      <Pressable onPress={onReport} hitSlop={6} accessibilityLabel="Şüpheli mesajı bildir">
        <Text style={styles.safetyLink}>Bildir</Text>
      </Pressable>
    </View>
  );
}

/** My bubble: my Rütbe tier's dress, else two colours left to right. */
function MineBubble({ colors, dress, style, children }: { colors: readonly [string, string, ...string[]]; dress: BubbleDress | null; style: StyleProp<ViewStyle>; children: ReactNode }) {
  if (dress)
    return (
      <DressedBubble dress={dress} style={style}>
        {children}
      </DressedBubble>
    );
  return (
    <LinearGradient colors={colors} start={{ x: 0, y: 0 }} end={{ x: 1, y: 0 }} style={style}>
      {children}
    </LinearGradient>
  );
}

/** My bubble to my partner (İlişki Lv2): the relationship's pink, white words on it. */
const COUPLE_BUBBLE = ['#FF5FA2', '#B3186F'] as const;

const useStyles = makeStyles(({ colors, lift, ink, dark }) => ({
  autoLabel: { color: colors.textDim, fontSize: 11, fontWeight: '700', marginBottom: 2 },
  feeLine: { color: colors.textDim, fontSize: 11, alignSelf: 'flex-end', marginTop: 3, textAlign: 'right' },
  reward: { alignSelf: 'flex-start', maxWidth: '88%', borderWidth: 1, borderRadius: 12, paddingHorizontal: 10, paddingVertical: 6, backgroundColor: 'rgba(246,189,96,0.08)' },
  rewardTitle: { fontSize: 13, fontWeight: '800' },
  rewardSub: { color: colors.textDim, fontSize: 11, marginTop: 1 },
  safety: { flexDirection: 'row', alignItems: 'center', gap: 8, maxWidth: '88%', backgroundColor: 'rgba(246,189,96,0.12)', borderColor: 'rgba(246,189,96,0.4)', borderWidth: 1, borderRadius: 12, padding: 10 },
  safetyText: { color: colors.text, fontSize: 12, lineHeight: 17, flex: 1 },
  safetyLink: { color: colors.gold, fontWeight: '800', fontSize: 13 },
  status: { color: colors.textDim, fontSize: 12 },
  intro: { alignItems: 'center', gap: 6, paddingVertical: 24 },
  more: { alignSelf: 'center', flexDirection: 'row', alignItems: 'center', gap: 4, paddingHorizontal: 14, paddingVertical: 7, marginBottom: 4, borderRadius: 14, backgroundColor: `${colors.primary}17` },
  moreText: { color: colors.primary, fontSize: 12, fontWeight: '700' },
  introName: { color: colors.text, fontSize: 18, fontWeight: '700' },
  bubble: { maxWidth: '78%', borderRadius: 18, paddingHorizontal: 14, paddingVertical: 8 },
  photo: { width: 190, height: 190, borderRadius: 12, marginTop: 2, marginBottom: 4, backgroundColor: 'rgba(0,0,0,0.2)' },
  // My bubble sits in a pressable row (long press): the row aligns right and the bubble inside keeps the width limit.
  mine: { alignSelf: 'flex-end', maxWidth: '78%' },
  mineBubble: { maxWidth: '100%', borderBottomRightRadius: 4 },
  coupleTheme: { position: 'absolute', left: 0, right: 0, top: 0, bottom: 0, opacity: 0.16 },
  failed: { color: '#FECACA', fontWeight: '700' },
  // The other side's bubble is a themed card (a white card with a rim and soft shadow in the light scheme); my own
  // bubble stays on the deep turquoise gradient with white text.
  theirs: { alignSelf: 'flex-start', backgroundColor: dark ? colors.cardAlt : colors.card, borderBottomLeftRadius: 4, ...lift },
  bubbleText: { color: '#fff', fontSize: 15 },
  theirsText: { color: colors.text },
  time: { color: 'rgba(255,255,255,0.6)', fontSize: 11, alignSelf: 'flex-end', marginTop: 2 },
  refusedText: { color: '#FECACA', fontWeight: '700', alignSelf: 'stretch', textAlign: 'right', lineHeight: 15 },
  theirsTime: { color: ink(0.6) },
  roomCard: { flexDirection: 'row', alignItems: 'center', gap: 10, marginTop: 6, padding: 8, borderRadius: 12, backgroundColor: 'rgba(0,0,0,0.25)', minWidth: 190 },
  followNote: { alignSelf: 'center', flexDirection: 'row', alignItems: 'center', gap: 6, maxWidth: '86%', paddingHorizontal: 12, paddingVertical: 6, borderRadius: 999, backgroundColor: 'rgba(127,127,127,0.12)' },
  missedNote: { minHeight: 48, borderRadius: 18, paddingVertical: 8, gap: 10 },
  missedIcon: { width: 28, height: 28, borderRadius: 14, alignItems: 'center', justifyContent: 'center', backgroundColor: '#E5484D' },
  missedText: { color: colors.text, fontWeight: '700' },
  missedGo: { color: colors.text, fontSize: 12.5, fontWeight: '800', textDecorationLine: 'underline' },
  followNoteText: { color: colors.textDim, fontSize: 12.5, fontWeight: '600', flexShrink: 1 },
  giftLine: { flexDirection: 'row', alignItems: 'center', gap: 10, paddingVertical: 2, minWidth: 150 },
  giftLineEmoji: { fontSize: 34, lineHeight: 44 },
  giftLineKind: { color: 'rgba(255,255,255,0.8)', fontSize: 12, fontWeight: '700' },
  giftLineKindTheirs: { color: ink(0.7) },
  giftLineName: { color: '#fff', fontSize: 15, fontWeight: '800' },
  roomCardTheirs: { backgroundColor: dark ? 'rgba(0,0,0,0.25)' : colors.cardAlt },
  retractedBubble: { opacity: 0.7 },
  retractedText: { fontStyle: 'italic' },
  quote: { borderLeftWidth: 3, borderLeftColor: 'rgba(255,255,255,0.8)', backgroundColor: 'rgba(0,0,0,0.18)', borderRadius: 8, paddingHorizontal: 8, paddingVertical: 4, marginBottom: 4 },
  quoteTheirs: { borderLeftColor: colors.pink, backgroundColor: dark ? 'rgba(255,255,255,0.08)' : 'rgba(0,0,0,0.05)' },
  quoteWho: { color: '#fff', fontWeight: '800', fontSize: 12 },
  quoteWhoTheirs: { color: colors.pink },
  quoteText: { color: 'rgba(255,255,255,0.85)', fontSize: 13 },
  quoteTextTheirs: { color: colors.textDim },
  replyBar: { flexDirection: 'row', alignItems: 'center', gap: 8, marginHorizontal: 12, marginBottom: 4, paddingHorizontal: 10, paddingVertical: 6, borderRadius: 12, backgroundColor: colors.cardAlt },
  replyAccent: { width: 3, alignSelf: 'stretch', borderRadius: 2, backgroundColor: colors.pink },
  replyWho: { color: colors.pink, fontWeight: '800', fontSize: 12 },
  replyText: { color: colors.textDim, fontSize: 13 },
  locked: { width: 220, height: 170, borderRadius: 14, alignItems: 'center', justifyContent: 'center', gap: 6, backgroundColor: '#2A1530', marginBottom: 4 },
  lockedTitle: { color: '#fff', fontWeight: '800', fontSize: 15 },
  lockedBtn: { flexDirection: 'row', alignItems: 'center', gap: 6, borderRadius: 999, paddingHorizontal: 14, paddingVertical: 7 },
  lockedBtnText: { color: '#fff', fontWeight: '800', fontSize: 14 },
  lockedNote: { color: 'rgba(255,255,255,0.75)', fontSize: 11 },
  paidMark: { color: 'rgba(255,255,255,0.85)', fontSize: 11, fontWeight: '700', marginTop: 2 },
  inviteCard: { marginTop: 6, borderRadius: 14, overflow: 'hidden', backgroundColor: 'rgba(0,0,0,0.25)', width: 230 },
  inviteCover: { width: 230, height: 120 },
  inviteFoot: { flexDirection: 'row', alignItems: 'center', gap: 8, paddingHorizontal: 10, paddingVertical: 8 },
  joinBtn: { flexDirection: 'row', alignItems: 'center', gap: 4, borderRadius: 999, paddingHorizontal: 12, paddingVertical: 6 },
  joinText: { color: '#fff', fontWeight: '800', fontSize: 13 },
  eventIcon: { width: 44, height: 44, borderRadius: 10, alignItems: 'center', justifyContent: 'center', backgroundColor: '#7C3AED' },
  roomTitle: { color: '#fff', fontWeight: '700', fontSize: 14 },
  roomJoin: { color: 'rgba(255,255,255,0.8)', fontSize: 12, marginTop: 2 },
  roomJoinTheirs: { color: ink(0.8) },
  notice: { paddingHorizontal: 16, paddingVertical: 6, color: colors.textDim, textAlign: 'center', fontSize: 12 },
  paywall: { flexDirection: 'row', alignItems: 'center', alignSelf: 'center', gap: 6, marginHorizontal: 16, marginVertical: 6, paddingHorizontal: 12, paddingVertical: 6, borderRadius: 999, backgroundColor: 'rgba(246,189,96,0.1)', borderWidth: 1, borderColor: 'rgba(246,189,96,0.3)' },
  paywallText: { color: colors.gold, fontSize: 12, fontWeight: '600', flexShrink: 1 },
  // The buttons stay at the bottom as the message grows, level with its last line.
  inputRow: { flexDirection: 'row', alignItems: 'flex-end', gap: 10, padding: 10, borderTopWidth: 1, borderTopColor: colors.border },
  composerIcon: { marginBottom: 8 },
  input: {
    flex: 1,
    backgroundColor: colors.card,
    color: colors.text,
    borderRadius: 20,
    paddingHorizontal: 16,
    paddingTop: 10,
    paddingBottom: 10,
    maxHeight: 120,
    fontSize: 15,
    // Light: a white pill on the paper needs a rim to read as a field.
    ...(dark ? null : { borderWidth: 1, borderColor: colors.border }),
  },
  sendBtn: { width: 40, height: 40, borderRadius: 20, alignItems: 'center', justifyContent: 'center' },
}));
