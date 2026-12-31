// A call that rings for me, on every screen (live build, lib/live/one-on-one): who calls, voice or video, what it
// earns or costs, answer or decline. Answering opens the call screen. Also starts reading the open call.
// Hemen Tanış's card is the same one (owners, 27 Dec 2026: "farklı bir tasarım olmasın"): a man who waits rings every
// fitting streamer in the app (server/api/match-rings.mjs); the first to press "Katıl" talks to him, and it opens as an
// answered call does, so a mic in a room goes to the Balkon the same way (lib/call-media).
// A streamer who waits rings the men the same way (owners, 31 Dec 2026), only while they are in no room; that card says
// what a minute costs him, and without the coins for it "Katıl" says so and offers "Jeton yükle".
import Ionicons from '@expo/vector-icons/Ionicons';
import { useGlobalSearchParams, usePathname } from 'expo-router';
import { router } from '@/lib/router';
import { useEffect, useState, type ReactNode } from 'react';
import { AppState, Platform, Pressable, Vibration, View } from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';

import { priceLine } from '@/components/call-stage';
import { Photo } from '@/components/photo';
import { Text } from '@/components/text';
import { showAlert } from '@/lib/alert';
import { heldCall } from '@/lib/live/call-session';
import type { MatchRing } from '@/lib/live/match-ring';
import { coinsShort, ringLine } from '@/lib/live/match-words';
import { acceptRing, currentCall, dropRing, endCall, isOpen, liveCalls, MODE_NAME, otherId, pressedRing, refusal, ringOpened, useCall, useEnding, useRing, watchCalls, type CallView } from '@/lib/live/one-on-one';
import { adultSaid, sayAdult } from '@/lib/match-adult';
import { useRoomSession } from '@/lib/room-session';
import { colors, semantic, tonedSheet } from '@/theme';

/** The buzz of a ringing call: wait, buzz, pause, buzz, then again from the start. */
const RING_BUZZ = [0, 600, 400, 600, 1200];
/** The server ends an unanswered call after 40 s (one-on-one.mjs RING_S): without a connection the phone never hears it. */
const RING_MAX_MS = 45_000;

/** iPhone ignores a pattern (one short buzz each call): it buzzes again this often instead. */
const IOS_BUZZ_MS = 1600;

/** Buzzes while the call rings on screen, and never past RING_MAX_MS even if the end of the call doesn't arrive. */
function useRingBuzz(ringing: boolean) {
  useEffect(() => {
    if (!ringing || Platform.OS !== 'ios') return;
    // iPhone: Vibration takes no pattern or repeat; a ringing call on screen used to make no buzz at all there.
    const until = Date.now() + RING_MAX_MS;
    const buzz = () => {
      if (AppState.currentState === 'active' && Date.now() < until) Vibration.vibrate();
    };
    buzz();
    const t = setInterval(buzz, IOS_BUZZ_MS);
    return () => clearInterval(t);
  }, [ringing]);
  useEffect(() => {
    if (!ringing || Platform.OS !== 'android') return;
    const until = Date.now() + RING_MAX_MS;
    const ring = () => {
      if (AppState.currentState === 'active' && Date.now() < until) Vibration.vibrate(RING_BUZZ, true);
      else Vibration.cancel();
    };
    ring();
    const sub = AppState.addEventListener('change', ring);
    const stop = setTimeout(() => Vibration.cancel(), RING_MAX_MS);
    return () => {
      clearTimeout(stop);
      sub.remove();
      Vibration.cancel();
    };
  }, [ringing]);
}

export function IncomingCall() {
  useEffect(() => (liveCalls() ? watchCalls() : undefined), []);
  const call = useCall();
  const path = usePathname();
  const { call: opened } = useGlobalSearchParams<{ call?: string }>();
  const ring = useRing();
  const inRoom = !!useRoomSession().session;
  // Declined with no connection: the card goes at once, the server hears it when it can (endCall).
  const ending = useEnding();
  if (!liveCalls()) return null;
  if (call && call.id !== ending && call.incoming && call.status === 'ringing') {
    // The call screen shows this one itself; the end of an earlier call left open there doesn't (it hid the card, so
    // somebody who called again right after rang unseen).
    if (path.startsWith('/arama') && opened === String(call.id)) return null;
    return <CallCard key={`call-${call.id}`} call={call} path={path} />;
  }
  // A call for me goes first; in a call of mine no card comes.
  return <RingCard ring={isOpen(call) || (ring?.cost && inRoom) ? null : ring} call={call} path={path} />;
}

function CallCard({ call, path }: { call: CallView; path: string }) {
  const [busy, setBusy] = useState(false);
  useRingBuzz(true);
  const peer = otherId(call);
  const answer = () => {
    const params = { id: peer, mode: call.mode === 'voice' ? 'sesli' : 'goruntulu', call: String(call.id), answer: '1' };
    // Over an ended call's screen, or the note that asked for this call: in its place (`again` starts the screen over).
    if (path.startsWith('/arama') || path === '/jeton-hazir') router.replace({ pathname: '/arama/[id]', params: { ...params, again: String(call.id) } });
    else router.push({ pathname: '/arama/[id]', params });
  };
  const decline = () => {
    if (busy) return;
    setBusy(true);
    void endCall(call.id).finally(() => setBusy(false));
  };
  return (
    <Card
      photo={<Photo uri={call.other.avatarUrl ?? undefined} kind="face" seed={peer} style={s.photo} />}
      title={call.other.name}
      line={`${MODE_NAME[call.mode]} arıyor · ${priceLine(call)}`}
      onDecline={decline}
      declineLabel="Aramayı reddet"
      accept={
        <Pressable onPress={answer} style={[s.btn, { backgroundColor: semantic.success }]} accessibilityLabel="Aramayı cevapla">
          <Ionicons name={call.mode === 'video' ? 'videocam' : 'call'} size={20} color="#fff" />
        </Pressable>
      }
    />
  );
}

/** How long a late press's sentence stays on the card. */
const NOTE_MS = 3500;

const TITLE = 'Biri tanışmak istiyor';
const TITLE_MAN = 'Biri seninle tanışmak istiyor';
/** Hemen Tanış's 18+ question, once on a phone: a man who never opened its screen answers it here before he is connected. */
async function adultFirst(): Promise<boolean> {
  if (await adultSaid()) return true;
  return new Promise((done) =>
    showAlert('Başlamadan önce', 'Hemen Tanış seni tanımadığın biriyle görüştürür; yalnız 18 yaş ve üzeri içindir. Çıplaklık, cinsel içerik ve taciz yasaktır.', [
      { text: 'Vazgeç', style: 'cancel', onPress: () => done(false) },
      { text: '18 yaşından büyüğüm, kabul ediyorum', onPress: () => (sayAdult(), done(true)) },
    ]),
  );
}

/** Opens the match I joined: the call screen, as for an answered call. */
function openMatch(call: CallView, path: string) {
  const to = { pathname: '/arama/[id]' as const, params: { id: otherId(call), mode: call.mode === 'voice' ? 'sesli' : 'goruntulu', call: String(call.id) } };
  // Over an ended call's screen: in its place.
  if (path.startsWith('/arama')) router.replace(to);
  else router.push(to);
}

function RingCard({ ring, call, path }: { ring: MatchRing | null; call: CallView | null; path: string }) {
  const [busy, setBusy] = useState(false);
  const [note, setNote] = useState<{ text: string; title: string } | null>(null);
  useEffect(() => {
    if (!note) return;
    const t = setTimeout(() => setNote(null), NOTE_MS);
    return () => clearTimeout(t);
  }, [note]);
  useRingBuzz(!!ring && !busy && !note);
  // Hemen Tanış itself shows the match (components/live-match).
  const onMatch = path.startsWith('/eslesme');
  // My press went through but its answer was lost: the match that was read since opens now.
  const lost = call?.kind === 'match' && call.status === 'live' && !busy && pressedRing() ? call.id : null;
  useEffect(() => {
    const c = currentCall();
    if (lost === null || c?.id !== lost || heldCall()?.id === lost) return;
    ringOpened();
    if (onMatch) return;
    openMatch(c, path);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [lost]);

  if (note) return <Card photo={<Face />} title={note.title} line={note.text} />;
  if (!ring) return null;
  const join = async () => {
    if (busy) return;
    setBusy(true);
    try {
      if (ring.cost && !(await adultFirst())) return dropRing(ring.id);
      const c = await acceptRing(ring.id, !onMatch, ring.cost?.price);
      if (!onMatch) openMatch(c, path);
    } catch (e) {
      const { text, coins } = refusal(e);
      if (coins && ring.cost) {
        const short = coinsShort(ring.cost.price);
        showAlert(short.title, short.text, [
          { text: 'Vazgeç', style: 'cancel' },
          { text: 'Jeton yükle', onPress: () => router.push('/cuzdan') },
        ]);
      } else setNote({ text, title: ring.cost ? TITLE_MAN : TITLE });
    } finally {
      setBusy(false);
    }
  };
  return (
    <Card
      photo={<Face />}
      title={ring.cost ? TITLE_MAN : TITLE}
      titleLines={2}
      line={ringLine(ring)}
      onDecline={() => !busy && dropRing(ring.id)}
      declineLabel="Reddet"
      accept={
        <Pressable onPress={() => void join()} disabled={busy} style={[s.btn, s.join, { backgroundColor: semantic.success }, busy && { opacity: 0.6 }]} accessibilityRole="button" accessibilityLabel="Katıl">
          <Text style={s.joinText}>Katıl</Text>
        </Pressable>
      }
    />
  );
}

/** Nobody's face: who it is shows after joining. */
function Face() {
  return (
    <View style={[s.photo, s.face]}>
      <Ionicons name="person" size={24} color="#9FB2D3" />
    </View>
  );
}

function Card({ photo, title, titleLines = 1, line, onDecline, declineLabel, accept }: { photo: ReactNode; title: string; /** A sentence, not a name: it wraps on a narrow phone instead of shrinking. */ titleLines?: number; line: string; onDecline?: () => void; declineLabel?: string; accept?: ReactNode }) {
  return (
    <SafeAreaView edges={['top']} style={s.wrap} pointerEvents="box-none">
      <View style={s.card} accessibilityLiveRegion="assertive">
        {photo}
        <View style={{ flex: 1 }}>
          <Text style={s.name} numberOfLines={accept ? titleLines : 2} adjustsFontSizeToFit minimumFontScale={0.8}>
            {title}
          </Text>
          {/* Wraps instead of cutting: what the call earns or costs comes last and is read before answering. */}
          <Text style={s.dim} numberOfLines={4}>
            {line}
          </Text>
        </View>
        {onDecline && (
          <Pressable onPress={onDecline} style={[s.btn, { backgroundColor: colors.red }]} accessibilityLabel={declineLabel}>
            <Ionicons name="call" size={20} color="#fff" style={{ transform: [{ rotate: '135deg' }] }} />
          </Pressable>
        )}
        {accept}
      </View>
    </SafeAreaView>
  );
}

const s = tonedSheet({
  wrap: { position: 'absolute', top: 0, left: 0, right: 0, paddingHorizontal: 12, paddingTop: 6 },
  card: { flexDirection: 'row', alignItems: 'center', gap: 10, backgroundColor: '#101B2E', borderRadius: 22, padding: 12, borderWidth: 1, borderColor: 'rgba(255,255,255,0.12)', shadowColor: '#000', shadowOpacity: 0.35, shadowRadius: 16, shadowOffset: { width: 0, height: 8 }, elevation: 12 },
  photo: { width: 46, height: 46, borderRadius: 23 },
  face: { alignItems: 'center', justifyContent: 'center', backgroundColor: '#2B3A57' },
  name: { color: '#fff', fontSize: 16, fontWeight: '800' },
  dim: { color: 'rgba(255,255,255,0.75)', fontSize: 12, marginTop: 2 },
  btn: { width: 44, height: 44, borderRadius: 22, alignItems: 'center', justifyContent: 'center' },
  join: { width: 'auto', minWidth: 60, paddingHorizontal: 14 },
  joinText: { color: '#fff', fontSize: 15, fontWeight: '800' },
});
