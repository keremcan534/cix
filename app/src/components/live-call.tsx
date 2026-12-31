// A 1v1 voice or video call in a live build (/arama/[id]): the server rings, charges and ends it
// (lib/live/one-on-one); this screen shows it. Opened by the caller from a chat or a profile (it starts the call),
// or by the person called from the incoming call card (`call` is the call's id, `answer=1` answers it at once).
// Opened by a link from outside the app (`dis=1`, lib/call-link): it shows the person first and calls on "Ara".
// The call goes with the price per minute the caller was shown (`price`, from the question before a paid call; the
// "Ara" screen's own), so a price that moved since rings nothing: the screen says the new one and offers it.
// Going back makes the call small and it goes on (components/call-mini, lib/live/call-session, which also join and leave
// its voice and video); only the red button ends it.
import Ionicons from '@expo/vector-icons/Ionicons';
import { LinearGradient } from 'expo-linear-gradient';
import { useLocalSearchParams } from 'expo-router';
import { router } from '@/lib/router';
import { useEffect, useRef, useState } from 'react';
import { Animated, Pressable, StyleSheet, View } from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';

import { CallEnd } from '@/components/call-end';
import { CallStage, callStyles, mmss, priceLine, useSafetyMenu } from '@/components/call-stage';
import { modePill } from '@/components/match-lobby';
import { Photo } from '@/components/photo';
import { Text } from '@/components/text';
import { Button } from '@/components/ui';
import { userById } from '@/data/mock';
import { askFirstLine, myMinutePrice, priceParam } from '@/lib/call-link';
import { callGifts } from '@/lib/call-gifts';
import { toServer } from '@/lib/live';
import { answerCall, currentCall, dismissCall, endCall, endText, endTitle, isOpen, loadPair, matchState, MODE_NAME, neverBegan, offersMatch, otherId, outOfCoins, refreshCall, refusal, startCall, useCall, useEnding, type CallMode, type CallView, type MatchRights, type Pair } from '@/lib/live/one-on-one';
import { holdCall, releaseCall } from '@/lib/live/call-session';
import { askMatch } from '@/lib/live/match-ring';
import { goBack } from '@/lib/nav';
import { useApp } from '@/store';
import { colors, tonedSheet } from '@/theme';

/** A new "Tekrar ara" is a new call: the screen starts over. */
export function LiveCall() {
  const { again } = useLocalSearchParams<{ again?: string }>();
  return <CallOf key={again ?? ''} />;
}

function CallOf() {
  const { id, mode, call: callArg, answer, dis, price: priceArg } = useLocalSearchParams<{ id: string; mode?: 'sesli' | 'goruntulu'; call?: string; answer?: string; dis?: string; price?: string }>();
  const peer = userById(id);
  // A link from outside the app never picks up or answers a call, and calls only once "Ara" is tapped (voice unless
  // it says video).
  const outside = dis === '1';
  const callParam = outside ? undefined : callArg;
  const callMode: CallMode = mode === 'sesli' ? 'voice' : mode === 'goruntulu' || !outside ? 'video' : 'voice';
  const [asked, setAsked] = useState(!outside);
  // The price per minute the caller was shown: the question's (in-app), the "Ara" screen's (a link). None: none sent.
  const [shown, setShown] = useState<number | undefined>(() => (outside ? undefined : priceParam(priceArg)));
  const current = useCall();
  const [mine, setMine] = useState<number | null>(callParam ? Number(callParam) : null);
  const [refused, setRefused] = useState<{ text: string; coins: boolean; price?: number; busy?: boolean } | null>(null);
  // The last state of my call, kept when the store moves on (another call rings after this one ended).
  const [kept, setKept] = useState<CallView | null>(null);
  if (current && current.id === mine && current !== kept) setKept(current);
  const call = mine && kept?.id === mine ? kept : null;
  // "İptal" pressed while the call was still being placed (no answer yet): it is cancelled once it exists, instead of
  // ringing on, small. Going back without İptal still makes it small, as with any call of mine.
  const cancelled = useRef(false);

  // Start the call, or pick up the one this screen was opened for.
  useEffect(() => {
    if (!asked) return;
    let off = false;
    void (async () => {
      try {
        if (callParam) {
          const want = Number(callParam);
          const c = currentCall()?.id === want ? currentCall() : await refreshCall();
          if (off || !c || c.id !== want) return;
          if (c.status === 'live') holdCall({ id: c.id, peer: id });
          if (answer === '1' && c.incoming && c.status === 'ringing') {
            holdCall({ id: c.id, peer: id });
            await answerCall(c.id);
          }
          return;
        }
        // Already in a call with them (made small, or ringing here): back to it, not a second one.
        const open = currentCall();
        if (open && open.kind === 'call' && isOpen(open) && otherId(open) === id) {
          if (open.status === 'live' || !open.incoming) holdCall({ id: open.id, peer: id });
          return setMine(open.id);
        }
        const to = toServer(id);
        if (!to) throw new Error('Bu kişi aranamaz');
        const c = await startCall(to, callMode, shown, () => cancelled.current);
        if (!c) return;
        holdCall({ id: c.id, peer: id });
        if (!off) setMine(c.id);
      } catch (e) {
        if (!off) setRefused(refusal(e));
      }
    })();
    return () => void (off = true);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [asked]);

  // Leaving the screen: an open call goes on small; an ended one is done with.
  const mineRef = useRef(mine);
  useEffect(() => {
    mineRef.current = mine;
  }, [mine]);
  useEffect(
    () => () => {
      const id = mineRef.current;
      const c = currentCall();
      if (id === null || (c?.id === id && isOpen(c))) return;
      dismissCall(id);
      releaseCall(id);
    },
    [],
  );

  const end = () => {
    if (call && isOpen(call)) return void endCall(call.id);
    if (!mine) cancelled.current = true;
    close();
  };
  const close = () => {
    if (mine) {
      dismissCall(mine);
      releaseCall(mine);
    }
    goBack();
  };

  // "Tekrar ara": the same screen, a new call, at the price the last one had for me.
  const again = () => {
    if (mine) {
      dismissCall(mine);
      releaseCall(mine);
    }
    const last = call ? { price: String(call.iPay && call.price > 0 ? call.price : 0) } : {};
    router.replace({ pathname: '/arama/[id]', params: { id, mode: (call?.mode ?? callMode) === 'voice' ? 'sesli' : 'goruntulu', again: String(Date.now()), ...last } });
  };
  // The price moved since it was shown (nothing rang): a call at the price now, which the refusal just said.
  const atPrice = (price: number) =>
    router.replace({ pathname: '/arama/[id]', params: { id, mode: callMode === 'voice' ? 'sesli' : 'goruntulu', again: String(Date.now()), price: String(price) } });

  // Nobody picked up: Hemen Tanış with the same kind, at once ("Başka biriyle tanış").
  const other = useOtherMatch(!!refused?.busy || (!!call && offersMatch(call, { can: true } as MatchRights)), call?.mode ?? callMode, () => {
    if (!mine) return;
    dismissCall(mine);
    releaseCall(mine);
  });

  if (!asked)
    return (
      <AskFirst
        id={id}
        name={peer.name}
        avatar={peer.avatar}
        mode={callMode}
        onCall={(price) => {
          setShown(price);
          setAsked(true);
        }}
      />
    );

  if (refused) {
    const moved = refused.price;
    return (
      <CallEnd
        name={peer.name}
        avatar={peer.avatar}
        seed={peer.id}
        reason={refused.text}
        unanswered
        video={callMode === 'video'}
        onClose={() => goBack()}
        onMessage={() => router.replace({ pathname: '/sohbet/[id]', params: { id } })}
        action={
          refused.coins
            ? { label: 'Jeton yükle', lead: true, onPress: () => router.replace('/cuzdan') }
            : moved !== undefined
              ? { label: `Ara · dakikası ${moved.toLocaleString('tr-TR')} jeton`, onPress: () => atPrice(moved) }
              : other
        }
      />
    );
  }

  if (call?.status === 'live') return <CallStage call={call} onEnd={end} onMinimize={() => goBack()} />;

  if (call && !isOpen(call)) {
    const seconds = call.startedAt && call.endedAt ? Math.max(0, Math.round((Date.parse(call.endedAt) - Date.parse(call.startedAt)) / 1000)) : 0;
    // The earner sees what the call brought (minutes and gifts); the payer only how long it was (the coins are in
    // the wallet's history).
    const earned = call.iEarn && call.coins > 0 ? call.coins + callGifts(call).received : 0;
    // My coins ended it (or I had none when I answered): the way on is a top-up. Calling again could only be refused.
    // After it the wallet offers to tell her (lib/live/call-ready).
    const broke = call.iPay && outOfCoins(call);
    return (
      <CallEnd
        name={endTitle(call)}
        avatar={call.other.avatarUrl ?? peer.avatar}
        seed={peer.id}
        reason={endText(call)}
        unanswered={!call.startedAt}
        video={call.mode === 'video'}
        duration={call.startedAt && !neverBegan(call) ? mmss(seconds) : null}
        earned={earned}
        onClose={close}
        onAgain={call.kind === 'call' && !broke ? again : undefined}
        onMessage={() => router.replace({ pathname: '/sohbet/[id]', params: { id } })}
        action={
          broke
            ? {
                label: 'Jeton yükle',
                lead: true,
                onPress: () => {
                  dismissCall(call.id);
                  releaseCall(call.id);
                  router.replace('/cuzdan');
                },
              }
            : other
        }
      />
    );
  }

  return <Ringing call={call} name={peer.name} avatar={peer.avatar} peer={peer.id} mode={call?.mode ?? callMode} onEnd={end} />;
}

/** "Başka biriyle tanış" with what it costs me now, once it is known that Hemen Tanış is open to me; until then none. */
function useOtherMatch(on: boolean, mode: CallMode, leave: () => void) {
  const { me } = useApp();
  const [rights, setRights] = useState<MatchRights | null>(null);
  useEffect(() => {
    if (!on) return;
    let alive = true;
    matchState()
      .then((r) => alive && setRights(r.rights))
      .catch(() => {});
    return () => void (alive = false);
  }, [on]);
  if (!on || !rights?.can || (me.age > 0 && me.age < 18)) return undefined;
  return {
    label: 'Başka biriyle tanış',
    note: `${MODE_NAME[mode]} · ${modePill(rights, mode)}`,
    onPress: () => {
      leave();
      askMatch(mode);
      router.replace('/eslesme');
    },
  };
}

/** A call a link from outside asked for: the person, what the call costs, and "Ara" (nothing rings before it). */
function AskFirst({ id, name, avatar, mode, onCall }: { id: string; name: string; avatar: string; mode: CallMode; onCall: (price: number) => void }) {
  const [pair, setPair] = useState<Pair | null>(null);
  useEffect(() => {
    const to = toServer(id);
    if (!to) return;
    let alive = true;
    loadPair(to)
      .then((p) => alive && setPair(p))
      .catch(() => {});
    return () => {
      alive = false;
    };
  }, [id]);
  const line = askFirstLine(pair, mode);
  return (
    <Shell avatar={avatar} seed={id}>
      <View style={styles.center}>
        <Photo uri={avatar} kind="face" seed={id} style={callStyles.bigAvatar} />
        <Text style={callStyles.name}>{name}</Text>
        <Text style={callStyles.sub}>{MODE_NAME[mode]} arama</Text>
        <Text style={callStyles.note}>{line.text}</Text>
        <View style={styles.row}>
          {/* With the price this line shows (0 before the pair is read: a paid call is refused with its price). */}
          {line.open && <Button title="Ara" onPress={() => onCall(myMinutePrice(pair, mode))} />}
          <Button title="Vazgeç" variant="tonal" onPress={() => goBack()} />
        </View>
      </View>
    </Shell>
  );
}

/** Calling, or being called. */
function Ringing({ call, name, avatar, peer, mode, onEnd }: { call: CallView | null; name: string; avatar: string; peer: string; mode: CallMode; onEnd: () => void }) {
  const pulse = useState(() => new Animated.Value(0))[0];
  const [answering, setAnswering] = useState(false);
  const safety = useSafetyMenu(peer, call?.other.name ?? name, onEnd);
  useEffect(() => {
    const loop = Animated.loop(Animated.timing(pulse, { toValue: 1, duration: 1200, useNativeDriver: true }));
    loop.start();
    return () => loop.stop();
  }, [pulse]);
  const incoming = !!call?.incoming;
  const ending = useEnding() === (call?.id ?? 0);
  const pickUp = () => {
    if (!call || answering) return;
    setAnswering(true);
    holdCall({ id: call.id, peer });
    void answerCall(call.id)
      .catch(() => {})
      .finally(() => setAnswering(false));
  };

  return (
    <Shell avatar={call?.other.avatarUrl ?? avatar} seed={peer}>
      <View style={styles.top}>
        {/* A call I made rings on, small; one ringing for me goes back to its card. */}
        {!!call && (
          <Pressable onPress={() => goBack()} hitSlop={8} style={styles.small} accessibilityRole="button" accessibilityLabel="Aramayı küçült">
            <Ionicons name="chevron-down" size={22} color="#fff" />
          </Pressable>
        )}
        <View style={{ flex: 1 }}>
          <Text style={callStyles.name}>{call?.other.name ?? name}</Text>
          <Text style={callStyles.sub}>
            {MODE_NAME[mode]} arama · {ending ? 'Bitiriliyor…' : incoming ? 'Seni arıyor' : call ? 'Çalıyor…' : 'Aranıyor…'}
          </Text>
        </View>
        {safety.button}
      </View>
      <View style={styles.center}>
        <Animated.View style={[callStyles.ripple, { opacity: pulse.interpolate({ inputRange: [0, 1], outputRange: [0.6, 0] }), transform: [{ scale: pulse.interpolate({ inputRange: [0, 1], outputRange: [1, 1.8] }) }] }]} />
        <Photo uri={call?.other.avatarUrl ?? avatar} kind="face" seed={peer} style={callStyles.bigAvatar} />
        {call && <Text style={callStyles.note}>{priceLine(call)}</Text>}
      </View>
      <View style={{ flex: 1 }} />
      <View style={styles.actions}>
        <Round color={colors.red} icon="call" rotate label={incoming ? 'Reddet' : 'İptal'} onPress={onEnd} />
        {incoming && <Round color="#22C55E" icon={mode === 'video' ? 'videocam' : 'call'} label={answering ? 'Açılıyor…' : 'Cevapla'} onPress={pickUp} />}
      </View>
      {safety.sheet}
    </Shell>
  );
}

function Round({ color, icon, label, onPress, rotate }: { color: string; icon: keyof typeof Ionicons.glyphMap; label: string; onPress: () => void; rotate?: boolean }) {
  return (
    <View style={{ alignItems: 'center', gap: 8 }}>
      <Pressable onPress={onPress} style={[styles.round, { backgroundColor: color }]} accessibilityLabel={label}>
        <Ionicons name={icon} size={30} color="#fff" style={rotate ? { transform: [{ rotate: '135deg' }] } : undefined} />
      </Pressable>
      <Text style={styles.roundLabel}>{label}</Text>
    </View>
  );
}

function Shell({ avatar, seed, children }: { avatar: string; seed: string; children: React.ReactNode }) {
  return (
    <View style={callStyles.root}>
      <Photo uri={avatar} kind="face" seed={seed} style={StyleSheet.absoluteFill} blurRadius={30} />
      <LinearGradient colors={['rgba(0,0,0,0.55)', 'rgba(0,0,0,0.25)', 'rgba(0,0,0,0.8)']} style={StyleSheet.absoluteFill} pointerEvents="none" />
      <SafeAreaView style={{ flex: 1 }}>{children}</SafeAreaView>
    </View>
  );
}

const styles = tonedSheet({
  top: { flexDirection: 'row', alignItems: 'center', padding: 16, gap: 10 },
  center: { alignItems: 'center', marginTop: 80, gap: 18 },
  row: { flexDirection: 'row', gap: 10, marginTop: 8 },
  small: { width: 40, height: 40, borderRadius: 20, alignItems: 'center', justifyContent: 'center', backgroundColor: 'rgba(255,255,255,0.18)' },
  actions: { flexDirection: 'row', justifyContent: 'space-evenly', paddingBottom: 40 },
  round: { width: 68, height: 68, borderRadius: 34, alignItems: 'center', justifyContent: 'center' },
  roundLabel: { color: '#fff', fontSize: 13, fontWeight: '600' },
});
