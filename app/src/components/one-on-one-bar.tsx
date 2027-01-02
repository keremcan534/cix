// 1v1 in a chat with a real person (lib/live/one-on-one): what the two of them are to each other on the server
// (the message price, the heart level, which calls are open), the heart bar under the chat's header (drawn in the
// heart's look, components/heart-level), the call buttons in the header, and a gift sent from the chat. The server
// decides and charges; this only shows it.
import Ionicons from '@expo/vector-icons/Ionicons';
import { LinearGradient } from 'expo-linear-gradient';
import { router } from '@/lib/router';
import { useEffect, useRef, useState } from 'react';
import { Pressable, View } from 'react-native';

import type { GiftStage } from '@/components/fx/gift-stage';
import { CHAT_HEART, ChatHeartMark } from '@/components/heart-level';
import { ProfileGiftSheet } from '@/components/profile-gift-sheet';
import { Text } from '@/components/text';
import { intimacyOf } from '@/data/messages-ui';
import { type Gift, type User } from '@/data/mock';
import { showAlert } from '@/lib/alert';
import { myMinutePrice } from '@/lib/call-link';
import { heartShare, heartTitle, heartView, lvAt, nextLookText, type HeartView } from '@/lib/heart-tiers';
import { liveGift, liveMode, message, toServer } from '@/lib/live';
import { giftShelf, useLiveCatalog } from '@/lib/live/catalog-live';
import { markSendNote } from '@/lib/live/marks-live';
import { offeredInSmall } from '@/lib/privilege-gifts';
import { loadPair, MODE_NAME, type CallGate, type CallMode, type Pair } from '@/lib/live/one-on-one';
import { useApp } from '@/store';
import { makeStyles, radius, useTheme } from '@/theme';

const fmt = (n: number) => n.toLocaleString('tr-TR');

/** The pair with `peer` on the server, while `on` (a real person in a live build). `reload` after money moved. */
export function usePair(peer: string, on: boolean) {
  const [pair, setPair] = useState<Pair | null>(null);
  const [n, setN] = useState(0);
  // A read that failed is tried again (3, 9, 27 s): without it the chat kept no call buttons and no photo until it
  // was opened anew.
  const tries = useRef(0);
  useEffect(() => {
    const id = on ? toServer(peer) : null;
    if (!id) return;
    let alive = true;
    let retry: ReturnType<typeof setTimeout> | undefined;
    loadPair(id)
      .then((p) => {
        tries.current = 0;
        if (alive) setPair(p);
      })
      .catch(() => {
        if (!alive || tries.current >= 3) return;
        tries.current += 1;
        retry = setTimeout(() => setN((x) => x + 1), 1000 * 3 ** tries.current);
      });
    return () => {
      alive = false;
      clearTimeout(retry);
    };
  }, [peer, on, n]);
  return { pair: on ? pair : null, reload: () => setN((x) => x + 1) };
}

/** A paid pair (a streamer and someone who isn't): the heart level matters, it opens the calls. */
export const paidPair = (p: Pair | null): p is Pair => !!p && p.streamer !== p.meStreamer;

/** The heart between me and `userId`: the server's (the pair, null until read) in a live build, the demo's sample one otherwise. */
export function heartOf(userId: string, pair: Pair | null): HeartView | null {
  if (liveMode()) return pair?.heart ?? null;
  return userId === 'me' ? null : heartView(intimacyOf(userId));
}

/** The next thing the heart opens, in a few words; null once everything is open. */
export function nextUnlock(p: Pair): string | null {
  const { level, voiceAt, videoAt, photoAt } = p.heart;
  const next = [
    { at: voiceAt, what: 'Sesli arama' },
    ...(photoAt === undefined ? [] : [{ at: photoAt, what: 'Mesajda fotoğraf' }]),
    { at: videoAt, what: 'Görüntülü arama' },
  ]
    .filter((x) => level < x.at)
    .sort((a, b) => a.at - b.at)[0];
  return next ? `${next.what} ${lvAt(next.at)} açılır` : null;
}

/**
 * Under the chat's header: Sıcaklık, the chat's flame (the relationship's pink heart is another thing), its level, and what it opens next (a paid pair) or what its next look brings. A tap says
 * how it grows and that it cools when the two go quiet (server one-on-one.mjs heartPoints).
 */
export function HeartBar({ heart, pair }: { heart: HeartView; pair: Pair | null }) {
  const styles = useStyles();
  const { points, level, next } = heart;
  const paid = paidPair(pair);
  const hint = (paid && nextUnlock(pair)) || nextLookText(level) || 'Sıcaklığınız en yüksekte';
  const grows = 'Sohbet ve hediye ısıtır';
  const explain = () =>
    showAlert(heartTitle(level), `${hint}.

Sohbet ettikçe ve hediyeleştikçe aranızdaki sıcaklık yükselir. Bir süre konuşmazsanız yavaş yavaş soğur ve seviyesi düşebilir. İlişkinin Kalp Seviyesi'nden ayrıdır.`);
  return (
    <Pressable
      onPress={explain}
      style={styles.heart}
      accessibilityRole="button"
      accessibilityLabel={`${heartTitle(level)}. ${hint}. Ayrıntı için dokun`}
    >
      <ChatHeartMark level={level} />
      <View style={{ flex: 1, gap: 4 }}>
        <View style={styles.heartRow}>
          <Text style={styles.heartLevel} numberOfLines={1}>
            {heartTitle(level)}
          </Text>
          <Text style={styles.heartPoints}>{next === null ? fmt(points) : `${fmt(points)} / ${fmt(next)}`}</Text>
        </View>
        <View style={styles.track}>
          <LinearGradient colors={CHAT_HEART.scale} start={{ x: 0, y: 0 }} end={{ x: 1, y: 0 }} style={[styles.fill, { width: `${Math.round(heartShare(heart) * 100)}%` }]} />
        </View>
        <Text style={styles.heartHint} numberOfLines={2}>
          {hint} · {grows}
        </Text>
      </View>
    </Pressable>
  );
}

/** Whether I'd pay this call (an older server says it for the pair only). */
const iPayFor = (pair: Pair, gate: CallGate) => (gate.iPay ?? pair.iPay) && gate.price > 0;
/** When a used free call comes back: "bugün 14:20" or "yarın 09:05". */
function backAt(iso: string) {
  const d = new Date(iso);
  const day = d.toDateString() === new Date().toDateString() ? 'bugün' : 'yarın';
  return `${day} ${d.toLocaleTimeString('tr-TR', { hour: '2-digit', minute: '2-digit' })}`;
}

/**
 * Calls them: a locked call says why, a paid one says so once before it starts, calmly, with its price (and, past my
 * free calls, when they're back); during the call nothing shows what it costs (components/call-stage).
 */
export function callPair(userId: string, pair: Pair, mode: CallMode) {
  const gate = pair.calls[mode];
  if (!gate.open) return showAlert(`${MODE_NAME[mode]} arama kapalı`, gate.why ?? 'Bu kişiyi şu an arayamazsın.');
  // The call goes with the price asked here (0: free for me): one that moved since rings nothing (lib/call-link).
  const go = () => router.push({ pathname: '/arama/[id]', params: { id: userId, mode: mode === 'voice' ? 'sesli' : 'goruntulu', price: String(myMinutePrice(pair, mode)) } });
  if (!iPayFor(pair, gate)) return go();
  const used = gate.free ? `Bugünkü ${gate.free.total} ücretsiz araman bitti${gate.free.nextAt ? `; ilki ${backAt(gate.free.nextAt)} yenilenir` : ''}. ` : '';
  showAlert(`${MODE_NAME[mode]} arama`, `${used}Bu arama ücretlidir; dakika başına ${fmt(gate.price)} jeton ücret kesilir.`, [
    { text: 'Vazgeç', style: 'cancel' },
    { text: 'Ara', onPress: go },
  ]);
}

/** A call's line in a menu: its price or my free calls left, or that it is closed. */
export const callLabel = (pair: Pair, mode: CallMode) => {
  const gate = pair.calls[mode];
  if (!gate.open) return `${MODE_NAME[mode]} arama · kapalı`;
  if (gate.free && gate.price === 0) return `${MODE_NAME[mode]} arama · ücretsiz (${gate.free.left}/${gate.free.total} hak, ${gate.free.seconds} sn)`;
  return iPayFor(pair, gate) ? `${MODE_NAME[mode]} arama · ${fmt(gate.price)} jeton/dk` : `${MODE_NAME[mode]} arama · ücretsiz`;
};

/** The voice and video buttons in the chat's header. */
export function CallButtons({ userId, pair }: { userId: string; pair: Pair }) {
  const { colors } = useTheme();
  const call = (mode: CallMode) => callPair(userId, pair, mode);
  return (
    <>
      <Pressable onPress={() => call('voice')} hitSlop={8} style={{ opacity: pair.calls.voice.open ? 1 : 0.4 }} accessibilityRole="button" accessibilityLabel="Sesli ara">
        <Ionicons name="call-outline" size={22} color={colors.text} />
      </Pressable>
      <Pressable onPress={() => call('video')} hitSlop={8} style={{ marginLeft: 14, opacity: pair.calls.video.open ? 1 : 0.4 }} accessibilityRole="button" accessibilityLabel="Görüntülü ara">
        <Ionicons name="videocam-outline" size={24} color={colors.text} />
      </Pressable>
    </>
  );
}

/**
 * A gift from the chat (no confirmation, as every gift). Live mode: the server takes the coins at its price, pays
 * them and puts a line in the chat for both (POST /api/gifts/send, place chat); the prototype spends on this phone.
 * `stage` (components/fx/gift-stage): the gift's animation plays there once it went.
 */
export function useChatGift(user: User, onSent: () => void, stage?: GiftStage) {
  const { coins, svipLevel, nobleTier, vipDays, spendCoins, spendBlock, recordGift, bump, sendMessage, me } = useApp();
  const gifts = offeredInSmall(giftShelf(useLiveCatalog()), { svipLevel, nobleTier, sub: vipDays > 0 });
  const [open, setOpen] = useState(false);
  const toWallet = { text: 'Jeton yükle', onPress: () => router.push('/cuzdan') };
  const send = async (g: Gift): Promise<boolean> => {
    if ((g.minSvip ?? 0) > svipLevel) {
      showAlert('Üyelere özel hediye', `${g.name}, VIP ${g.minSvip} ve üstü için. Senin seviyen: VIP ${svipLevel}.`);
      return false;
    }
    if (liveMode()) {
      const limited = spendBlock(g.price);
      if (limited && limited !== 'Yetersiz bakiye.') {
        showAlert('Hediye gönderilemedi', limited);
        return false;
      }
      try {
        await liveGift(user.id, g.id, 1, undefined, 'chat', g.price);
      } catch (e) {
        showAlert('Hediye gönderilemedi', message(e), [{ text: 'Tamam', style: 'cancel' }, toWallet]);
        return false;
      }
    } else {
      if (!spendCoins(g.price, `Hediye: ${g.name} → ${user.name}`)) {
        showAlert('Yetersiz jeton', 'Hediye göndermek için jeton yükle.', [{ text: 'Vazgeç', style: 'cancel' }, toWallet]);
        return false;
      }
      sendMessage(user.id, `Hediye gönderdi: ${g.name}`, true);
    }
    recordGift(user.id, g.id, 1);
    bump('giftsSent', 1);
    onSent();
    stage?.play(g, me.name, user.name, 1);
    return true;
  };
  const sheet = open ? <ProfileGiftSheet visible name={user.name} gifts={gifts} coins={coins} svipLevel={svipLevel} onClose={() => setOpen(false)} onSend={send} noteOf={(g) => markSendNote(g, user.id, user.name)} /> : null;
  return { open: () => setOpen(true), sheet };
}

const useStyles = makeStyles(({ colors, dark }) => ({
  heart: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 10,
    marginHorizontal: 12,
    marginTop: 8,
    paddingHorizontal: 12,
    paddingVertical: 8,
    borderRadius: radius.lg,
    backgroundColor: CHAT_HEART.soft,
    borderWidth: 1,
    borderColor: CHAT_HEART.line,
  },
  heartRow: { flexDirection: 'row', alignItems: 'baseline', justifyContent: 'space-between', gap: 8 },
  heartLevel: { color: dark ? CHAT_HEART.tint : CHAT_HEART.deep, fontWeight: '800', fontSize: 13, flexShrink: 1 },
  heartPoints: { color: colors.textDim, fontSize: 11, fontWeight: '600' },
  track: { height: 5, borderRadius: 3, backgroundColor: dark ? 'rgba(255,255,255,0.1)' : 'rgba(0,0,0,0.07)', overflow: 'hidden' },
  fill: { height: 5, borderRadius: 3 },
  heartHint: { color: colors.textDim, fontSize: 11 },
}));
