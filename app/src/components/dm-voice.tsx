// Sesli mesaj in a direct chat (owners, 17 Dec 2026): the hold-to-record microphone beside the input and the voice
// bubble. The rules (slide to cancel, the shortest and longest, when audio is busy, one at a time) are in
// lib/dm-voice-core; the recorder and the player are expo-audio's, as the family chat's voice notes
// (components/family-chat-live).
import Ionicons from '@expo/vector-icons/Ionicons';
import {
  RecordingPresets,
  getRecordingPermissionsAsync,
  requestRecordingPermissionsAsync,
  useAudioRecorder,
  type RecordingOptions,
} from 'expo-audio';
import { useEffect, useMemo, useRef, useState } from 'react';
import { ActivityIndicator, Linking, PanResponder, Platform, Pressable, View } from 'react-native';

import { Text } from '@/components/text';
import { showAlert } from '@/lib/alert';
import { mixForTake, mixWithVoices } from '@/lib/audio-mode';
import { useClip } from '@/lib/clip-player';
import { VOICE_LABEL } from '@/lib/dm-thread';
import { VOICE_MIN_MS, audioBusy, barsOf, clock, maxMsOf, slidOff, takeTurn } from '@/lib/dm-voice-core';
import { tapHaptic } from '@/lib/haptics';
import { shown } from '@/lib/i18n';
import { voiceAudio } from '@/lib/ios-audio-policy';
import { useHushRoom } from '@/lib/other-sound';
import { createRoomTake, useLeaveInRoom } from '@/lib/room-take';
import { tellCut, tellLeft } from '@/lib/voice-cut';
import { takeEnd, type Take } from '@/lib/voice-take';
import { makeStyles, useTheme } from '@/theme';

/** Mono AAC at a low bit rate: a minute is about 0.5 MB (the server takes up to 3 MB, media.mjs dmvoice). */
const PRESET: RecordingOptions = { ...RecordingPresets.HIGH_QUALITY, numberOfChannels: 1, bitRate: 48_000, sampleRate: 32_000 };

/** Why audio can't be used here now (a call), already told to the person; false when it can. */
function busy(what: 'record' | 'play') {
  // A room holds the audio as well, but makes way for both (lib/other-sound, lib/room-take).
  const why = audioBusy(what, voiceAudio.has('call'));
  if (why) showAlert(why.title, why.text);
  return !!why;
}

/** What the recording strip shows while the microphone is held (null: not recording). */
export type VoiceRecording = { ms: number; maxMs: number; slid: boolean } | null;

/** The microphone's press, made once: held, slid off, the recording it made; it calls the latest handlers (`on`). */
class MicHold {
  held = false;
  slid = false;
  /** The recorder is getting ready or letting go: a second press meanwhile begins nothing of its own. */
  starting = false;
  take: Take | null = null;
  done = true;
  /** The chat was left: a recording still getting ready is dropped. */
  gone = false;
  tick: ReturnType<typeof setInterval> | null = null;
  on: { begin: () => void; finish: (send: boolean) => void } = { begin: () => {}, finish: () => {} };
  stopTick() {
    if (this.tick) clearInterval(this.tick);
    this.tick = null;
  }
  /** Changes what the press holds (the component never writes the fields itself). */
  update(p: Partial<Pick<MicHold, 'held' | 'starting' | 'take' | 'done' | 'gone' | 'tick'>>) {
    Object.assign(this, p);
  }
  setHandlers(on: MicHold['on']) {
    this.on = on;
  }
  readonly pan = PanResponder.create({
    onStartShouldSetPanResponder: () => true,
    onMoveShouldSetPanResponder: () => true,
    // The list under it must not take the finger while it is held.
    onPanResponderTerminationRequest: () => false,
    onPanResponderGrant: () => {
      this.held = true;
      this.slid = false;
      this.on.begin();
    },
    onPanResponderMove: (_e, g) => {
      const off = slidOff(g.dx, g.dy);
      if (off === this.slid) return;
      this.slid = off;
      if (off) tapHaptic();
    },
    onPanResponderRelease: () => {
      this.held = false;
      this.on.finish(true);
    },
    onPanResponderTerminate: () => {
      this.held = false;
      this.on.finish(false);
    },
  });
}

/**
 * The microphone: hold to record, let go to send, slide left or up to drop it. `onState` tells the chat what to show
 * in the input's place while recording; `onRecorded` gets the file and its length; `onTap` is a press too short to
 * record (the chat tells how it works).
 */
export function VoiceHoldMic({
  seconds,
  disabled,
  mayRecord,
  onState,
  onRecorded,
  onTap,
}: {
  seconds: unknown;
  disabled?: boolean;
  /** The chat's own checks before recording (mute, blocked, a price that can't be paid); false: it said why. */
  mayRecord: () => boolean;
  onState: (s: VoiceRecording) => void;
  onRecorded: (uri: string, ms: number) => void;
  onTap: () => void;
}) {
  const styles = useStyles();
  const { colors } = useTheme();
  const recorder = useAudioRecorder(PRESET);
  const maxMs = maxMsOf(seconds);
  const [hold] = useState(() => new MicHold());
  const [recording, setRecording] = useState(false);

  const finish = async (send: boolean) => {
    const take = hold.take;
    if (hold.done || !take) return;
    // A press right now would prepare the next recording under this one's file.
    hold.update({ done: true, take: null, starting: true });
    hold.stopTick();
    const slid = hold.slid;
    const end = await take.stop();
    hold.update({ starting: false });
    setRecording(false);
    onState(null);
    if (!send || slid) return;
    const what = takeEnd(end, VOICE_MIN_MS);
    if (what === 'short') return onTap();
    if (what === 'cut') return tellCut('dm', end);
    if (!end.uri) return showAlert('Kayıt alınamadı', 'Ses kaydı alınamadı. Tekrar dene.');
    onRecorded(end.uri, Math.min(end.ms, maxMs));
  };

  const begin = async () => {
    if (hold.starting || !hold.done) return;
    hold.update({ starting: true });
    try {
      await record();
    } finally {
      hold.update({ starting: false });
    }
  };
  const record = async () => {
    if (Platform.OS === 'web') {
      hold.update({ held: false });
      return showAlert('Telefonda kaydedilir', 'Sesli mesajı uygulamadan, telefonunla kaydet.');
    }
    if (busy('record') || !mayRecord()) {
      hold.update({ held: false });
      return;
    }
    // The first time the phone asks; the press that asked doesn't record (the finger has already left by then).
    const perm = await getRecordingPermissionsAsync().catch(() => null);
    if (!perm?.granted) {
      hold.update({ held: false });
      const asked = perm?.canAskAgain === false ? perm : await requestRecordingPermissionsAsync().catch(() => null);
      if (asked?.granted) return showAlert('Mikrofon hazır', 'Sesli mesaj için mikrofonu basılı tut, bırakınca gönderilir.');
      return showAlert('Mikrofon izni gerekli', 'Sesli mesaj göndermek için mikrofon izni ver. Ayarlar’dan Mikrofon’u aç.', [
        { text: 'Vazgeç', style: 'cancel' },
        { text: 'Ayarları aç', onPress: () => void Linking.openSettings() },
      ]);
    }
    if (!hold.held) return onTap();
    const take = createRoomTake(recorder, mixForTake);
    try {
      await take.start();
    } catch {
      hold.update({ held: false });
      return showAlert('Kayıt başlamadı', 'Mikrofon şu an kullanılamıyor. Başka bir uygulama kullanıyorsa kapatıp tekrar dene.');
    }
    if (hold.gone) return void take.stop();
    hold.update({ take, done: false });
    setRecording(true);
    tapHaptic();
    onState({ ms: 0, maxMs, slid: hold.slid });
    hold.update({ tick: setInterval(() => {
      void take.look().then(({ state, ms }) => {
        if (hold.take !== take) return;
        onState({ ms, maxMs, slid: hold.slid });
        // The longest one goes by itself; one the phone stopped for good ends here and says so.
        if (state === 'lost' || ms >= maxMs) hold.on.finish(true);
      });
    }, 150) });
    // Let go while it was getting ready.
    if (!hold.held) void finish(true);
  };

  // The gesture (made once) calls this render's handlers.
  useEffect(() => {
    hold.setHandlers({ begin: () => void begin(), finish: (send) => void finish(send) });
  });
  // Leaving the chat mid-recording drops it.
  useEffect(() => {
    hold.update({ gone: false });
    return () => {
      hold.stopTick();
      hold.update({ gone: true });
      if (!hold.done) {
        const take = hold.take;
        hold.update({ done: true, take: null });
        void take?.stop();
      }
    };
  }, [hold, recorder]);
  useLeaveInRoom(recording, () => {
    if (hold.done) return;
    void finish(false);
    tellLeft();
  });

  return (
    <View
      {...(disabled ? {} : hold.pan.panHandlers)}
      style={[styles.mic, { backgroundColor: colors.primary, opacity: disabled ? 0.45 : 1 }]}
      accessible
      accessibilityRole="button"
      accessibilityLabel="Sesli mesaj: basılı tut, kaydet; bırak, gönder"
      accessibilityState={{ disabled: !!disabled }}
    >
      <Ionicons name="mic" size={20} color="#fff" />
    </View>
  );
}

/** In the input's place while recording: the red dot, the time, the limit and how to drop it. */
export function VoiceStrip({ rec, hint }: { rec: VoiceRecording; hint: boolean }) {
  const styles = useStyles();
  const { semantic, colors } = useTheme();
  if (!rec)
    return hint ? (
      <View style={styles.strip}>
        <Ionicons name="mic-outline" size={18} color={colors.textDim} />
        <Text style={styles.dim} numberOfLines={1}>
          Kaydetmek için basılı tut, bırakınca gönderilir
        </Text>
      </View>
    ) : null;
  return (
    <View style={[styles.strip, rec.slid && { backgroundColor: 'rgba(229,72,77,0.12)' }]} accessibilityLiveRegion="polite">
      <View style={[styles.dot, { backgroundColor: semantic.danger }]} />
      <Text style={styles.time}>{clock(rec.ms)}</Text>
      <Text style={[styles.dim, { flex: 1 }]} numberOfLines={1}>
        {rec.slid ? 'Bırak: kayıt silinir' : `‹ Kaydırıp iptal et · en çok ${Math.round(rec.maxMs / 1000)} sn`}
      </Text>
      {rec.slid && <Ionicons name="trash-outline" size={18} color={semantic.danger} />}
    </View>
  );
}

/** A voice message's bubble: play / pause, its bars lighting up as it plays, the time left. One plays at a time. */
export function DmVoiceNote({ url, ms, mine, onLongPress }: { url: string; ms: number; mine: boolean; onLongPress?: () => void }) {
  const styles = useStyles();
  const { colors } = useTheme();
  const { clip, status: st } = useClip(url, ms > 0);
  useHushRoom(st.playing);
  const total = st.duration > 0 ? st.duration * 1000 : ms;
  const at = st.currentTime * 1000;
  const played = st.playing || at > 0 ? Math.min(1, total ? at / total : 0) : 0;
  const giveBack = useRef<(() => void) | null>(null);
  const [failed, setFailed] = useState(false);
  useEffect(() => {
    if (!st.didJustFinish) return;
    clip.now()?.pause();
    void clip.now()?.seekTo(0);
    giveBack.current?.();
  }, [st.didJustFinish, clip]);
  // Leaving the chat stops it.
  useEffect(() => () => giveBack.current?.(), []);
  const toggle = () => {
    tapHaptic();
    if (st.playing) {
      giveBack.current?.();
      return clip.now()?.pause();
    }
    if (busy('play')) return;
    try {
      mixWithVoices();
      const player = clip.open();
      giveBack.current = takeTurn(() => {
        try {
          player.pause();
        } catch {
          // Gone with its bubble.
        }
      });
      if (total && at >= total - 50) void player.seekTo(0);
      player.play();
      setFailed(false);
    } catch {
      setFailed(true);
    }
  };
  const bars = useMemo(() => barsOf(url), [url]);
  const ink = mine ? '#fff' : colors.primary;
  return (
    <Pressable onLongPress={onLongPress} delayLongPress={350} style={styles.voice} accessibilityLabel={`${shown(VOICE_LABEL)}, ${clock(total)}`}>
      <Pressable onPress={toggle} style={[styles.play, { backgroundColor: mine ? 'rgba(255,255,255,0.22)' : colors.cardAlt }]} hitSlop={6} accessibilityRole="button" accessibilityLabel={st.playing ? 'Sesli mesajı durdur' : 'Sesli mesajı dinle'}>
        {!st.isLoaded && st.isBuffering ? <ActivityIndicator color={ink} /> : <Ionicons name={failed ? 'alert' : st.playing ? 'pause' : 'play'} size={18} color={ink} style={!st.playing && !failed && { marginLeft: 2 }} />}
      </Pressable>
      <View style={styles.bars} accessibilityElementsHidden importantForAccessibility="no-hide-descendants">
        {bars.map((b, i) => (
          <View key={i} style={[styles.bar, { height: `${Math.round(b * 100)}%`, backgroundColor: (i + 0.5) / bars.length <= played ? ink : mine ? 'rgba(255,255,255,0.45)' : 'rgba(184,31,102,0.28)' }]} />
        ))}
      </View>
      <Text style={[styles.clock, mine && { color: 'rgba(255,255,255,0.85)' }]}>{clock(st.playing || at > 0 ? Math.max(0, total - at) : total)}</Text>
    </Pressable>
  );
}

const useStyles = makeStyles(({ colors }) => ({
  mic: { width: 40, height: 40, borderRadius: 20, alignItems: 'center', justifyContent: 'center' },
  strip: { flex: 1, minHeight: 40, flexDirection: 'row', alignItems: 'center', gap: 8, paddingHorizontal: 14, borderRadius: 20, backgroundColor: colors.cardAlt },
  dot: { width: 10, height: 10, borderRadius: 5 },
  time: { color: colors.text, fontSize: 15, fontWeight: '700', fontVariant: ['tabular-nums'] },
  dim: { color: colors.textDim, fontSize: 13 },
  voice: { flexDirection: 'row', alignItems: 'center', gap: 8, minWidth: 200, paddingVertical: 2 },
  play: { width: 34, height: 34, borderRadius: 17, alignItems: 'center', justifyContent: 'center' },
  bars: { flex: 1, height: 26, flexDirection: 'row', alignItems: 'center', gap: 2 },
  bar: { flex: 1, borderRadius: 2 },
  clock: { color: colors.textDim, fontSize: 11, fontVariant: ['tabular-nums'] },
}));
