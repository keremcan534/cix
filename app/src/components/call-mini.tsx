// The call while its screen isn't open (lib/live/call-session): its voice and video join and leave here, on every
// screen, so going back makes the call small instead of ending it. The small window follows a finger, shows the other
// person's video (or photo), how long it has been and, for the earner, what it has brought; mic and hang up are on it
// and a tap opens the whole screen. When the call ends while small, it says so with what it brought, and closes.
import Ionicons from '@expo/vector-icons/Ionicons';
import { usePathname } from 'expo-router';
import { router } from '@/lib/router';
import { useEffect, useRef, useState } from 'react';
import { Animated, PanResponder, Platform, Pressable, StyleSheet, View, useWindowDimensions } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';

import { CallVideo } from '@/components/call-video';
import { mmss, useCallSeconds } from '@/components/call-stage';
import { Photo } from '@/components/photo';
import { Text } from '@/components/text';
import { callGifts } from '@/lib/call-gifts';
import { callMediaId, joinCallMedia, leaveCallMedia, setCallMic, useCallMedia, useRejoin } from '@/lib/call-media';
import { liveCalls } from '@/lib/live';
import { heldCall, releaseCall, useHeldCall } from '@/lib/live/call-session';
import { callToken, currentCall, dismissCall, endCall, endText, endTitle, hangUp, isOpen, neverBegan, otherId, outOfCoins, stillLive, useCall, useEnding, type CallView } from '@/lib/live/one-on-one';
import { colors, tonedSheet } from '@/theme';

/** How long the "görüşme bitti" card stays. */
const ENDED_MS = 8000;

/** Leaves the room of the call `joined` names, only while this phone is in that call's room (never another screen's). */
function leaveJoined(joined: { current: number | null }) {
  const was = joined.current;
  joined.current = null;
  if (was !== null && callMediaId() === was) leaveCallMedia();
}

export function CallHost() {
  const call = useCall();
  const held = useHeldCall();
  const path = usePathname();
  const on = liveCalls() && !!held && !!call && call.id === held.id;
  // Hung up here but not yet heard by the server: over for this phone already.
  const ending = useEnding();
  const status = on ? (ending === call.id && call.status === 'live' ? 'ending' : call.status) : null;
  const id = on ? call.id : null;
  const { turn, missed } = useRejoin(id, status === 'live');

  // Live: join the voice and video. Over: leave them. Wherever in the app the person is.
  const joined = useRef<number | null>(null);
  const joinedTurn = useRef(0);
  useEffect(() => {
    const k = currentCall();
    if (id === null || !k || k.id !== id) {
      // No longer held and shown (a read found no open call, its end unseen): a room joined for it isn't kept.
      leaveJoined(joined);
      return;
    }
    if (status === 'live' && (joined.current !== id || joinedTurn.current !== turn)) {
      joined.current = id;
      joinedTurn.current = turn;
      const video = k.mode === 'video';
      const peer = otherId(k);
      // Only a call still held and live when its token comes: one that ended meanwhile already ran its leave below
      // (with nothing joined yet), and nothing would leave a late join.
      void callToken(id)
        .then((token) => (heldCall()?.id === id && stillLive(id) ? joinCallMedia(id, token, video, peer) : undefined))
        .catch(missed);
    }
    if (status !== 'live' && status !== 'ringing' && joined.current === id) leaveJoined(joined);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [status, id, turn]);
  // Another call took the store's place: this one is over.
  const gone = !!held && !!call && call.id !== held.id;
  useEffect(() => {
    if (!gone || !held) return;
    if (joined.current === held.id) leaveJoined(joined);
    releaseCall(held.id);
  }, [gone, held]);
  // Signed out (this host goes): the call ends with it.
  useEffect(
    () => () => {
      const h = heldCall();
      if (!h) return;
      const k = currentCall();
      leaveCallMedia();
      if (k?.id === h.id && isOpen(k)) void hangUp(k.id).catch(() => {});
      releaseCall(h.id);
    },
    [],
  );

  if (!on || path.startsWith('/arama')) return null;
  return isOpen(call) ? <MiniCall call={call} /> : <EndedCall call={call} />;
}

const close = (call: CallView) => {
  dismissCall(call.id);
  releaseCall(call.id);
};
const openCall = (call: CallView) => router.push({ pathname: '/arama/[id]', params: { id: otherId(call), mode: call.mode === 'voice' ? 'sesli' : 'goruntulu', call: String(call.id) } });

/** The window's drag: it stays where it is let go, 8 px inside the screen. */
class Drag {
  readonly xy = new Animated.ValueXY();
  private off = { x: 0, y: 0 };
  private area = { left: 0, right: 0, top: 0, bottom: 0 };
  /** How far it may go from its first place. */
  setArea(a: { left: number; right: number; top: number; bottom: number }) {
    this.area = a;
  }
  readonly pan = PanResponder.create({
    onMoveShouldSetPanResponder: (_, g) => Math.abs(g.dx) > 6 || Math.abs(g.dy) > 6,
    onPanResponderMove: (_, g) => this.xy.setValue({ x: this.off.x + g.dx, y: this.off.y + g.dy }),
    onPanResponderRelease: (_, g) => {
      const x = Math.min(Math.max(this.off.x + g.dx, this.area.left), this.area.right);
      const y = Math.min(Math.max(this.off.y + g.dy, this.area.top), this.area.bottom);
      this.off = { x, y };
      Animated.spring(this.xy, { toValue: { x, y }, useNativeDriver: Platform.OS !== 'web', friction: 7 }).start();
    },
    onPanResponderTerminate: () => this.xy.setValue(this.off),
  });
}

const W = 112;
const H = 172;
function MiniCall({ call }: { call: CallView }) {
  const media = useCallMedia();
  const seconds = useCallSeconds(call);
  const insets = useSafeAreaInsets();
  const win = useWindowDimensions();
  const [drag] = useState(() => new Drag());
  const top = insets.top + 64;
  useEffect(() => {
    drag.setArea({ left: -(win.width - W - 20), right: 0, top: insets.top + 8 - top, bottom: win.height - insets.bottom - H - 72 - top });
  }, [drag, win.width, win.height, insets.top, insets.bottom, top]);
  const live = call.status === 'live';
  const ending = useEnding() === call.id;
  const video = call.mode === 'video' && media.remoteVideo;
  const earned = call.iEarn && call.price > 0 ? call.coins + callGifts(call).received : 0;
  return (
    <Animated.View {...drag.pan.panHandlers} style={[s.mini, { top, transform: drag.xy.getTranslateTransform() }]}>
      <Pressable style={StyleSheet.absoluteFill} onPress={() => openCall(call)} accessibilityRole="button" accessibilityLabel={`${call.other.name} ile görüşme, ${live ? mmss(seconds) : 'çalıyor'}. Büyütmek için dokun`}>
        {video ? <CallVideo track={media.remoteVideo!} style={{ flex: 1 }} onTop /> : <Photo uri={call.other.avatarUrl ?? undefined} kind="face" seed={otherId(call)} style={StyleSheet.absoluteFill} />}
      </Pressable>
      <View style={s.head} pointerEvents="none">
        <View style={[s.dot, !live && { backgroundColor: '#F6BD60' }]} />
        <Text style={s.time} numberOfLines={1}>
          {ending ? 'Bitiriliyor…' : live ? mmss(seconds) : 'Çalıyor…'}
        </Text>
      </View>
      <View style={s.foot} pointerEvents="box-none">
        <Text style={s.name} numberOfLines={1}>
          {earned > 0 ? `💎 ${earned.toLocaleString('tr-TR')}` : call.other.name}
        </Text>
        <View style={s.btns}>
          {live && !ending && (
            <Pressable onPress={() => setCallMic(!media.micOn)} hitSlop={4} style={[s.btn, !media.micOn && { backgroundColor: '#fff' }]} accessibilityRole="button" accessibilityLabel={media.micOn ? 'Mikrofonu kapat' : 'Mikrofonu aç'}>
              <Ionicons name={media.micOn ? 'mic' : 'mic-off'} size={18} color={media.micOn ? '#fff' : '#111'} />
            </Pressable>
          )}
          <Pressable onPress={() => void endCall(call.id)} hitSlop={4} style={[s.btn, { backgroundColor: colors.red }]} accessibilityRole="button" accessibilityLabel="Görüşmeyi bitir">
            <Ionicons name="call" size={18} color="#fff" style={{ transform: [{ rotate: '135deg' }] }} />
          </Pressable>
        </View>
      </View>
    </Animated.View>
  );
}

function EndedCall({ call }: { call: CallView }) {
  const insets = useSafeAreaInsets();
  useEffect(() => {
    const t = setTimeout(() => close(call), ENDED_MS);
    return () => clearTimeout(t);
  }, [call]);
  const seconds = call.startedAt && call.endedAt ? Math.max(0, Math.round((Date.parse(call.endedAt) - Date.parse(call.startedAt)) / 1000)) : 0;
  const earned = call.iEarn && call.coins > 0 ? call.coins + callGifts(call).received : 0;
  return (
    <View style={[s.ended, { top: insets.top + 8 }]} accessibilityLiveRegion="polite">
      <Photo uri={call.other.avatarUrl ?? undefined} kind="face" seed={otherId(call)} style={s.endedPhoto} />
      <View style={{ flex: 1 }}>
        <Text style={s.endedName} numberOfLines={1}>
          {endTitle(call)}
        </Text>
        <Text style={s.endedText} numberOfLines={2}>
          {[endText(call), call.startedAt && !neverBegan(call) ? mmss(seconds) : '', earned > 0 ? `+${earned.toLocaleString('tr-TR')} 💎` : ''].filter(Boolean).join(' · ')}
        </Text>
      </View>
      {call.iPay && outOfCoins(call) && (
        <Pressable
          onPress={() => {
            close(call);
            router.push('/cuzdan');
          }}
          style={s.topUp}
          accessibilityRole="button">
          <Text style={s.topUpText}>Jeton yükle</Text>
        </Pressable>
      )}
      <Pressable onPress={() => close(call)} hitSlop={8} style={s.x} accessibilityRole="button" accessibilityLabel="Kapat">
        <Ionicons name="close" size={20} color="#fff" />
      </Pressable>
    </View>
  );
}

const s = tonedSheet({
  mini: { position: 'absolute', right: 12, width: W, height: H, borderRadius: 20, overflow: 'hidden', backgroundColor: '#131C30', borderWidth: 1.5, borderColor: 'rgba(255,255,255,0.55)', elevation: 14, boxShadow: '0 10px 24px rgba(0,0,0,0.4)' },
  head: { position: 'absolute', top: 7, left: 7, flexDirection: 'row', alignItems: 'center', gap: 5, paddingHorizontal: 8, paddingVertical: 3, borderRadius: 999, backgroundColor: 'rgba(0,0,0,0.6)' },
  dot: { width: 7, height: 7, borderRadius: 4, backgroundColor: '#22C55E' },
  time: { color: '#fff', fontSize: 11, fontWeight: '800', fontVariant: ['tabular-nums'] },
  foot: { position: 'absolute', left: 0, right: 0, bottom: 0, padding: 8, gap: 7, backgroundColor: 'rgba(0,0,0,0.55)' },
  name: { color: '#fff', fontSize: 12, fontWeight: '800', textAlign: 'center' },
  btns: { flexDirection: 'row', justifyContent: 'center', gap: 12 },
  btn: { width: 38, height: 38, borderRadius: 19, alignItems: 'center', justifyContent: 'center', backgroundColor: 'rgba(255,255,255,0.24)' },
  ended: { position: 'absolute', left: 12, right: 12, flexDirection: 'row', alignItems: 'center', gap: 12, padding: 12, borderRadius: 22, backgroundColor: '#131C30', borderWidth: 1, borderColor: 'rgba(255,255,255,0.14)', elevation: 14, boxShadow: '0 10px 24px rgba(0,0,0,0.4)' },
  endedPhoto: { width: 44, height: 44, borderRadius: 22 },
  endedName: { color: '#fff', fontSize: 15, fontWeight: '800' },
  endedText: { color: 'rgba(255,255,255,0.8)', fontSize: 12, marginTop: 2 },
  topUp: { minHeight: 40, justifyContent: 'center', paddingHorizontal: 14, borderRadius: 14, backgroundColor: '#F6BD60' },
  topUpText: { color: '#2B1B00', fontSize: 13, fontWeight: '800' },
  x: { width: 40, height: 40, borderRadius: 20, alignItems: 'center', justifyContent: 'center', backgroundColor: 'rgba(255,255,255,0.14)' },
});
