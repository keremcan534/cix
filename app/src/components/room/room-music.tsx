// Music in a server room (lib/live/music): the sheet and the player that keeps this phone on the room's clock.
// The sheet is what I put on the room's playlist ("Çalma listesi"; nobody sees the rows others added): a search, the rows (the playing one lit), and a small player
// under them: previous, play/pause, next and repeat for the owner, the room's admins and its DJs; the progress
// and this phone's volume for everyone. "Müzik ekle" opens Kütüphanem: my tracks, several of them picked at once
// and put on the list, more added from the phone, or deleted. The server keeps the list and its clock (every phone
// plays the same thing, as loud as whoever runs the music set it for the room); this only shows it, asks the server for changes and plays the file at the point the clock
// gives. What is on the list comes from people's own phones, or from Dans Pisti's ready-made songs (components/room/
// dance-sheet, opened from here): one of those goes round and round and the room's floor dances to it.
import Ionicons from '@expo/vector-icons/Ionicons';
import { createAudioPlayer, type AudioPlayer } from 'expo-audio';
import * as DocumentPicker from 'expo-document-picker';
import { useEffect, useMemo, useRef, useState } from 'react';
import { ActivityIndicator, AppState, Modal, Platform, Pressable, ScrollView, StyleSheet, View } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';

import { KeyboardAvoid } from '@/components/keyboard-avoid';
import { LoadError } from '@/components/load-error';
import { DeviceSongs } from '@/components/room/device-songs';
import { useSheetBottom } from '@/components/room/parts';
import { SwipeRow, swipeActions, type SwipeButton } from '@/components/swipe-row';
import { Text, TextInput } from '@/components/text';
import { sheetClosed } from '@/lib/closed-sheet';
import { showAlert } from '@/lib/alert';
import { mixWithVoices } from '@/lib/audio-mode';
import { dropPlayer } from '@/lib/drop-player';
import { roundOff } from '@/lib/dance-core';
import { useKeyboardOpen } from '@/lib/keyboard-open';
import { message, myServerId } from '@/lib/live';
import { addBeatSource, reportLoudness } from '@/lib/live/beat';
import {
  LIBRARY_MAX,
  REPEAT_LABEL,
  checkTrackFile,
  clockReadIn,
  matchTrack,
  mmss,
  myMusic,
  myRows,
  nextRepeat,
  playingNow,
  removeTrack,
  roomLevelOf,
  roomMusicAction,
  roomMusicGet,
  startMine,
  trackName,
  uploadTrack,
  NO_MUSIC,
  type LibraryTrack,
  type MusicAction,
  type NowPlaying,
  type QueueTrack,
  type RoomMusic,
} from '@/lib/live/music';
import { deviceSongsSupported, songAccess, songFileUris } from '@/lib/device-songs';
import { localCopy } from '@/lib/file-upload';
import { importReport, planImport, runImport, type DeviceSong } from '@/lib/live/music-import';
import { onLibraryAdded } from '@/lib/shared-song';
import { useRoomSheetSpace, useSheetMax } from '@/lib/sheet-space';
import { useApp } from '@/store';
import { SCRIM, makeStyles, radius, space, useTheme } from '@/theme';

/** A change of volume is heard as a fade, in this many steps of FADE_MS. */
const FADE_STEPS = 8;
const FADE_MS = 50;

/** This phone's volume when it comes back from silent and had none before. */
const DEFAULT_VOLUME = 0.65;

/** The file's length in seconds, read by loading it in a player (null when it can't be read in 8 s). */
function probeSeconds(uri: string) {
  return new Promise<number | null>((resolve) => {
    const p = createAudioPlayer({ uri }, { updateInterval: 250 });
    let done = false;
    let timer: ReturnType<typeof setTimeout> | undefined;
    const sub = p.addListener('playbackStatusUpdate', (s) => {
      if (s.isLoaded && s.duration > 0) finish(s.duration);
    });
    function finish(v: number | null) {
      if (done) return;
      done = true;
      clearTimeout(timer);
      sub.remove();
      dropPlayer(p);
      resolve(v);
    }
    timer = setTimeout(() => finish(p.duration > 0 ? p.duration : null), 8000);
    if (p.isLoaded && p.duration > 0) finish(p.duration);
  });
}

// The player heard on this phone now and the row it plays: Dans Pisti's dancers keep to what is heard.
let hearing: { player: AudioPlayer; key: string } | null = null;
/** How far into row `key` this phone's sound is (seconds); null when it plays something else or nothing. */
export function heardAt(key: string): number | null {
  try {
    const p = hearing?.key === key ? hearing.player : null;
    return p && p.isLoaded && p.playing && !p.isBuffering ? p.currentTime : null;
  } catch {
    // A player just let go.
    return null;
  }
}

/**
 * Plays the room's music on this phone at the point the room's clock gives (`enabled` off or volume 0: silent
 * here only, and no file is loaded). Answers what plays now. It is read again when the track ends, every 10 s (the
 * player is kept on the room's clock then) and when the music comes on here. Never each second: the whole room redraws
 * with each read, and the bar (components/room/music-float) and the music sheet count the seconds themselves.
 *
 * `background`: the music goes on while the app is in the background (the bar's headset button, lib/music-bar).
 * Without it the music is silent here from the moment the app leaves the screen and comes back at the room's point
 * when it returns. expo-audio pauses every player of ours as the app leaves the screen (its audio mode is set once
 * with shouldPlayInBackground off, lib/audio-mode, and is never set again under a room: that would take the voices out
 * of call mode), so the music's player is started again just after. The room's voices are not touched either way.
 */
export function useRoomMusicPlayer(music: RoomMusic | null, enabled: boolean, volume: number, background = false) {
  const [tick, setTick] = useState(0);
  const active = !!music && music.tracks.length > 0 && music.startedAt !== null;
  useEffect(() => {
    if (!active) return;
    const t = setTimeout(() => setTick((n) => n + 1), clockReadIn(playingNow(music)));
    return () => clearTimeout(t);
  }, [active, music, tick]);
  // On the screen ("inactive" too: a pulled-down shade or an incoming call's banner), or in the background.
  const [front, setFront] = useState(AppState.currentState !== 'background');
  useEffect(() => {
    const sub = AppState.addEventListener('change', (st) => setFront(st !== 'background'));
    return () => sub.remove();
  }, []);
  const on = enabled && volume > 0 && (front || background);
  // Music coming on here (the sheet's volume, a call ending) reads the clock at once: the player starts at the read's
  // point, and the last read can be 10 s old.
  const [wasOn, setWasOn] = useState(on);
  if (wasOn !== on) {
    setWasOn(on);
    if (on) setTick((n) => n + 1);
  }
  // `tick` reads the clock again.
  const np = useMemo(() => (tick >= 0 ? playingNow(music) : null), [music, tick]);

  const player = useRef<AudioPlayer | null>(null);
  const loaded = useRef<string | null>(null);
  const key = on && np ? np.track.key : null;
  // A track that comes round again (repeat) starts again: its round is part of what the player follows.
  const round = key && np ? `${key}:${np.lap}` : null;
  const url = np?.track.url ?? null;
  // A ready-made song (Dans Pisti) goes round inside the player, with no gap: it is off the room's point only the short
  // way round.
  const ready = np?.track.bpm !== undefined;
  const length = ready ? (np?.track.seconds ?? 0) : 0;
  const paused = np?.paused ?? true;
  const startedAt = music?.startedAt ?? null;
  const at = useRef(np);
  useEffect(() => {
    at.current = np;
  }, [np]);

  // A track starts, changes, comes round, pauses or resumes (a resume or a restart moves the room's clock).
  useEffect(() => {
    let p = player.current;
    if (!key || !url) {
      p?.pause();
      hearing = null;
      return;
    }
    if (!p) {
      // Mixes with the room's voice: no audio focus taken from it, the microphone stays on (lib/audio-mode).
      mixWithVoices();
      p = player.current = createAudioPlayer(null, { updateInterval: 1000 });
    }
    const fresh = loaded.current !== key;
    if (fresh) {
      p.replace({ uri: url });
      loaded.current = key;
    }
    p.loop = ready;
    hearing = { player: p, key };
    // To the room's point, unless the player is already there (a resume needs no jump).
    const pos = at.current?.position ?? 0;
    if (fresh || !p.isLoaded || roundOff(p.currentTime, pos, length) > 1) void p.seekTo(pos).catch(() => {});
    if (paused) p.pause();
    else p.play();
  }, [key, round, url, paused, startedAt, ready, length]);

  // Each second: back on the room's clock when this phone drifted (a slow load, a stall).
  useEffect(() => {
    const p = player.current;
    if (!p || !np || !key || np.paused || loaded.current !== np.track.key || !p.isLoaded || p.isBuffering) return;
    if (roundOff(p.currentTime, np.position, np.track.bpm !== undefined ? np.track.seconds : 0) > 2.5) void p.seekTo(np.position).catch(() => {});
  }, [np, key]);

  // Into the background with the music kept on: expo-audio has just paused it (above); started again on the room's
  // point, twice in case its pause came after the first. Never while the music is off here (Oda sesi, a call, volume 0).
  useEffect(() => {
    if (front || !background || !on) return;
    const again = () => {
      const p = player.current;
      const n = at.current;
      if (!p || !n || n.paused || loaded.current !== n.track.key || p.playing) return;
      p.play();
    };
    const ts = [setTimeout(again, 400), setTimeout(again, 1500)];
    return () => ts.forEach(clearTimeout);
  }, [front, background, on]);

  // The Sahne dancers' beat (lib/live/beat): the playlist's loudness, read while someone dances. Android reads it only
  // with the mic permission (else nothing comes and they keep their own time).
  useEffect(
    () =>
      addBeatSource(() => {
        const p = player.current;
        if (!p?.isAudioSamplingSupported || !p.playing) return () => {};
        p.setAudioSamplingEnabled(true);
        const sub = p.addListener('audioSampleUpdate', (d) => {
          const f = d.channels[0]?.frames ?? [];
          if (f.length) reportLoudness('music', Math.sqrt(f.reduce((a, x) => a + x * x, 0) / f.length));
        });
        // Off with the dance: left on, the phone went on sending a thousand numbers ten times a second.
        return () => {
          sub.remove();
          try {
            p.setAudioSamplingEnabled(false);
          } catch {
            // The player is gone.
          }
        };
      }),
    [],
  );

  // This phone's volume times the room's (whoever runs the music turns it down to talk over it). Only this player's
  // own volume: the voices, the mic and its cleaning are not touched. A new track starts at it, a change fades in.
  const roomLevel = roomLevelOf(music);
  const fadedKey = useRef<string | null>(null);
  useEffect(() => {
    const p = player.current;
    if (!p) return;
    // The ear hears loudness, not amplitude: squared, half way on the slider sounds about half as loud.
    const to = (volume * roomLevel) ** 2;
    if (fadedKey.current !== key) {
      fadedKey.current = key;
      p.volume = to;
      return;
    }
    const was = p.volume;
    let n = 0;
    const t = setInterval(() => {
      n += 1;
      if (player.current === p) p.volume = n >= FADE_STEPS ? to : was + ((to - was) * n) / FADE_STEPS;
      if (n >= FADE_STEPS) clearInterval(t);
    }, FADE_MS);
    return () => clearInterval(t);
  }, [volume, roomLevel, key]);

  useEffect(
    () => () => {
      const p = player.current;
      player.current = null;
      loaded.current = null;
      hearing = null;
      dropPlayer(p);
    },
    [],
  );
  return np;
}

type Props = {
  visible: boolean;
  onClose: () => void;
  /** The server room's id. */
  room: string;
  music: RoomMusic | null;
  /** Owner, admin or DJ (the server checks it again). */
  canPlay: boolean;
  /** Room music on this phone; the sheet turns it back on when the volume goes up. */
  enabled: boolean;
  setEnabled: (v: boolean) => void;
  /** This phone's volume, 0–1 (0: silent here). */
  volume: number;
  setVolume: (v: number) => void;
  /** Said in the room chat after an action of mine. */
  onDone?: (text: string) => void;
  /** Opens Dans Pisti's songs; missing while it is off. */
  onDance?: () => void;
};

/** What a row's second line says: its length and the performer when the file's name gave one. */
const subOf = (t: { seconds: number; artist?: string }) => [mmss(t.seconds), t.artist].filter(Boolean).join(' · ');

export function LiveMusicSheet({ visible, onClose, room, music, canPlay, enabled, setEnabled, volume, setVolume, onDone, onDance }: Props) {
  const s = useStyles();
  const t = useTheme();
  const sheetBottom = useSheetBottom();
  const { top } = useSafeAreaInsets();
  const keyboardOpen = useKeyboardOpen();
  // Over a room the sheet reaches the Balkon line at most (lib/sheet-space): the list takes what the player leaves.
  const height = useSheetMax(0.78);
  const maxHeight = useSheetMax(0.92);
  const roomSpace = useRoomSheetSpace();
  const compactPlayer = roomSpace !== null && roomSpace < 600;
  const [view, setView] = useState<'list' | 'library'>('list');
  const [query, setQuery] = useState('');
  const [busy, setBusy] = useState<string | null>(null);
  const [serverCanPlay, setServerCanPlay] = useState<boolean | null>(null);
  // The server's answer to my last change, shown until the room's metadata brings the music again (it is newer).
  const [answer, setAnswer] = useState<{ base: RoomMusic | null; music: RoomMusic } | null>(null);
  const may = serverCanPlay ?? canPlay;
  const shown = answer && answer.base === music ? answer.music : (music ?? NO_MUSIC);
  const mine = myRows(shown.list, myServerId());

  // The progress moves each second while the sheet is open and something plays.
  const [, setTick] = useState(0);
  const ticking = visible && shown.startedAt !== null && shown.pausedAt === null;
  useEffect(() => {
    if (!ticking) return;
    const id = setInterval(() => setTick((n) => n + 1), 1000);
    return () => clearInterval(id);
  }, [ticking]);
  const np = playingNow(shown);

  // Opening the sheet reads the room's music once: the server's clock, whether I may play, and the music itself
  // (shown until the metadata brings it again).
  const latest = useRef(music);
  useEffect(() => {
    latest.current = music;
  }, [music]);
  useEffect(() => {
    if (!visible) return;
    let on = true;
    const base = latest.current;
    roomMusicGet(room)
      .then((r) => {
        if (!on) return;
        setServerCanPlay(r.canPlay);
        setAnswer({ base, music: r.music });
      })
      .catch(() => {});
    return () => {
      on = false;
    };
  }, [visible, room]);

  const act = (body: MusicAction, done?: string) => {
    if (busy) return;
    setBusy('key' in body ? `${body.action}:${body.key}` : body.action);
    const base = music;
    roomMusicAction(room, body)
      .then((m) => {
        setAnswer({ base, music: m });
        if (done) onDone?.(done);
      })
      .catch((e) => showAlert('Müzik değişmedi', message(e)))
      .finally(() => setBusy(null));
  };

  // Kütüphanem's picks onto the list; back to the list once they are on it.
  const addTracks = async (ids: string[]) => {
    const base = music;
    try {
      const m = await roomMusicAction(room, { action: 'add', tracks: ids });
      setAnswer({ base, music: m });
      setView('list');
      onDone?.(`🎵 ${ids.length} parça çalma listesine eklendi`);
    } catch (e) {
      showAlert('Listeye eklenmedi', message(e));
    }
  };

  // The room's level, for who plays: shown where it was let go until the server answers.
  const [asked, setAsked] = useState<number | null>(null);
  const roomLevel = asked ?? roomLevelOf(shown);
  const setRoomLevel = (v: number) => {
    const base = music;
    setAsked(v);
    roomMusicAction(room, { action: 'volume', level: Math.round(v * 100) })
      .then((m) => setAnswer({ base, music: m }))
      .catch((e) => showAlert('Müziğin sesi değişmedi', message(e)))
      // A newer move of the slider still waits for its own answer.
      .finally(() => setAsked((now) => (now === v ? null : now)));
  };

  const close = () => {
    setView('list');
    setQuery('');
    onClose();
  };

  // This phone's volume: off here counts as 0, and turning it up turns the music back on here.
  const level = enabled ? volume : 0;
  const lastLevel = useRef(level || DEFAULT_VOLUME);
  const setLevel = (v: number) => {
    if (v > 0) lastLevel.current = v;
    if (v > 0 && !enabled) setEnabled(true);
    setVolume(v);
  };
  const toggleMute = () => setLevel(level > 0 ? 0 : lastLevel.current || DEFAULT_VOLUME);

  if (sheetClosed(visible)) return null;
  return (
    <Modal visible={visible} transparent animationType="slide" onRequestClose={close}>
      {/* It rises above the keyboard as a whole, stops under the status bar and shrinks there (the list scrolls). */}
      <KeyboardAvoid style={{ flex: 1, paddingTop: top }}>
        <Pressable style={s.scrim} onPress={close} accessibilityLabel="Kapat" />
        <View style={[s.sheet, { flexShrink: 1, height, maxHeight, paddingBottom: keyboardOpen ? 16 : sheetBottom }]}>
          <View style={s.grip} />
          {view === 'library' && may ? (
            <Library list={mine} onBack={() => setView('list')} onAdd={addTracks} />
          ) : (
            <>
              <View style={s.head}>
                <Text style={s.title} accessibilityRole="header">
                  Çalma listesi <Text style={s.count}>({mine.length})</Text>
                </Text>
                {may && onDance && (
                  <Pressable style={s.addBtn} onPress={onDance} accessibilityRole="button" hitSlop={6}>
                    <Text style={s.addBtnText}>🕺 Dans Pisti</Text>
                  </Pressable>
                )}
                {may && (
                  <Pressable style={s.addBtn} onPress={() => setView('library')} accessibilityRole="button" hitSlop={6}>
                    <Ionicons name="add-circle" size={20} color={t.semantic.actionText} />
                    <Text style={s.addBtnText}>Müzik ekle</Text>
                  </Pressable>
                )}
                <Pressable onPress={close} hitSlop={10} accessibilityLabel="Kapat" accessibilityRole="button">
                  <Ionicons name="close" size={22} color={t.colors.textDim} />
                </Pressable>
              </View>

              {mine.length > 0 && (
                <View style={s.search}>
                  <Ionicons name="search" size={16} color={t.colors.textDim} />
                  <TextInput
                    style={s.searchInput}
                    value={query}
                    onChangeText={setQuery}
                    placeholder="Parça ya da sanatçı ara"
                    placeholderTextColor={t.colors.textDim}
                    autoCorrect={false}
                    returnKeyType="search"
                    accessibilityLabel="Çalma listesinde ara"
                  />
                  {!!query && (
                    <Pressable onPress={() => setQuery('')} hitSlop={8} accessibilityLabel="Aramayı temizle" accessibilityRole="button">
                      <Ionicons name="close-circle" size={18} color={t.colors.textDim} />
                    </Pressable>
                  )}
                </View>
              )}

              <Playlist
                list={mine}
                order={shown.list}
                query={query}
                np={np}
                may={may}
                busy={busy}
                onJump={(r) => act({ action: 'jump', key: r.key }, `🎵 ${r.title} çalıyor`)}
                onTop={(r) => act({ action: 'top', key: r.key })}
                onRemove={(r) => act({ action: 'remove', key: r.key })}
                onClear={() =>
                  showAlert('Liste boşaltılsın mı?', 'Yalnızca senin eklediğin parçalar listeden çıkar. Kütüphanendekiler yerinde kalır.', [
                    { text: 'Vazgeç', style: 'cancel' },
                    { text: 'Boşalt', style: 'destructive', onPress: () => act({ action: 'clear', mine: true }, 'Çalma listesi boşaltıldı') },
                  ])
                }
              />

              <Player music={shown} mine={mine} np={np} may={may} busy={busy} act={act} level={level} setLevel={setLevel} onMute={toggleMute} roomLevel={roomLevel} setRoomLevel={setRoomLevel} compact={compactPlayer} />
            </>
          )}
        </View>
      </KeyboardAvoid>
    </Modal>
  );
}

function Playlist({
  list,
  order,
  query,
  np,
  may,
  busy,
  onJump,
  onTop,
  onRemove,
  onClear,
}: {
  /** The rows I added. */
  list: QueueTrack[];
  /** Everyone's rows in the order they play. */
  order: QueueTrack[];
  query: string;
  np: NowPlaying | null;
  may: boolean;
  busy: string | null;
  onJump: (r: QueueTrack) => void;
  onTop: (r: QueueTrack) => void;
  onRemove: (r: QueueTrack) => void;
  onClear: () => void;
}) {
  const s = useStyles();
  const t = useTheme();
  const rows = query.trim() ? list.filter((r) => matchTrack(r, query)) : list;
  const playing = np?.track.key ?? null;
  // The row after the playing one already plays next: no "öne al" on it (nor on the first when nothing plays).
  const at = order.findIndex((r) => r.key === playing);
  const nextKey = order[at + 1]?.key ?? null;

  if (!list.length)
    return (
      <View style={s.empty}>
        <Ionicons name="musical-notes-outline" size={30} color={t.colors.textDim} />
        <Text style={s.emptyTitle}>Liste boş</Text>
        <Text style={s.emptyText}>{may ? '“Müzik ekle” ile kütüphanenden parça seç; odadaki herkes aynı anda dinler.' : 'Odada müziği oda sahibi, yöneticiler ve DJ’ler açar.'}</Text>
      </View>
    );
  return (
    <ScrollView style={s.rows} contentContainerStyle={{ paddingBottom: space.sm }} keyboardShouldPersistTaps="handled" showsVerticalScrollIndicator={false}>
      {rows.map((r) => {
        const on = r.key === playing;
        const sub = subOf(r);
        return (
          <SwipeRow key={r.key} trailing={may && !busy ? [{ label: 'Listeden çıkar', tone: 'red', onPress: () => onRemove(r) }] : undefined}>
          <View style={[s.row, on && s.rowOn]}>
            {/* The row's text plays it (who may play); its buttons sit beside it, not inside. */}
            <Pressable
              style={({ pressed }) => [s.rowMain, pressed && may && !on && s.rowPressed]}
              onPress={may && !on ? () => onJump(r) : undefined}
              disabled={!may || on || !!busy}
              accessibilityRole={may && !on ? 'button' : 'text'}
              accessibilityLabel={`${r.title}${r.artist ? `, ${r.artist}` : ''}, ${mmss(r.seconds)}${on ? (np?.paused ? ', duraklatıldı' : ', çalıyor') : ''}`}
              accessibilityHint={may && !on ? 'Odada bu parça çalar' : undefined}
            >
              {on && <Ionicons name={np?.paused ? 'pause' : 'volume-high'} size={16} color={t.semantic.actionText} />}
              <View style={{ flex: 1 }}>
                <Text style={[s.rowTitle, on && s.rowTitleOn]} numberOfLines={1}>
                  {r.title}
                </Text>
                <Text style={s.rowSub} numberOfLines={1}>
                  {sub}
                </Text>
              </View>
            </Pressable>
            {may && !on && r.key !== nextKey && (
              <Pressable onPress={() => onTop(r)} disabled={!!busy} hitSlop={8} style={s.rowBtn} accessibilityRole="button" accessibilityLabel={`${r.title} sıradaki olsun`}>
                {busy === `top:${r.key}` ? <ActivityIndicator size="small" color={t.colors.textDim} /> : <Ionicons name="arrow-up-circle-outline" size={22} color={t.colors.textDim} />}
              </Pressable>
            )}
            {may && (
              <Pressable onPress={() => onRemove(r)} disabled={!!busy} hitSlop={8} style={s.rowBtn} accessibilityRole="button" accessibilityLabel={`${r.title} listeden çıksın`}>
                {busy === `remove:${r.key}` ? <ActivityIndicator size="small" color={t.colors.textDim} /> : <Ionicons name="close" size={20} color={t.colors.textDim} />}
              </Pressable>
            )}
          </View>
          </SwipeRow>
        );
      })}
      {!rows.length && <Text style={[s.emptyText, { marginTop: space.lg }]}>“{query.trim()}” listede yok.</Text>}
      {may && !query.trim() && (
        <Pressable onPress={onClear} disabled={!!busy} style={s.clear} accessibilityRole="button" hitSlop={6}>
          <Text style={s.clearText}>Listeyi boşalt</Text>
        </Pressable>
      )}
    </ScrollView>
  );
}

/** The small player under the list: progress and this phone's volume for everyone, the controls for who plays. */
function Player({
  music,
  mine,
  np,
  may,
  busy,
  act,
  level,
  setLevel,
  onMute,
  roomLevel,
  setRoomLevel,
  compact,
}: {
  music: RoomMusic;
  /** The rows I added. */
  mine: QueueTrack[];
  np: NowPlaying | null;
  may: boolean;
  busy: string | null;
  act: (body: MusicAction) => void;
  level: number;
  setLevel: (v: number) => void;
  onMute: () => void;
  /** How loud it is for everyone in the room (0–1); who plays sets it. */
  roomLevel: number;
  setRoomLevel: (v: number) => void;
  /** Over the room (the sheet stops at the Balkon line): three short rows. */
  compact?: boolean;
}) {
  const s = useStyles();
  const { settings, setSetting } = useApp();
  const t = useTheme();
  const track = np?.track ?? null;
  const pos = np?.position ?? 0;
  const by = [track?.artist, track?.byName && `${track.byName} ekledi`].filter(Boolean).join(' · ');
  const repeatOn = music.repeat !== 'off';
  const has = mine.length > 0 || !!np;
  // Nothing plays: these start my own rows.
  const start = (from: 'first' | 'last') => {
    const body = startMine(mine, from);
    if (body) act(body);
  };
  const spin = (a: string, icon: keyof typeof Ionicons.glyphMap, size: number, color: string) =>
    busy === a ? <ActivityIndicator size="small" color={color} /> : <Ionicons name={icon} size={size} color={color} />;

  const repeatBtn = (
    <Pressable
      onPress={() => act({ action: 'repeat', mode: nextRepeat(music.repeat) })}
      disabled={!!busy}
      style={s.ctrl}
      hitSlop={6}
      accessibilityRole="button"
      accessibilityLabel={`${REPEAT_LABEL[music.repeat]}. Değiştir`}
    >
      {spin('repeat', 'repeat', 22, repeatOn ? t.semantic.actionText : t.colors.textDim)}
      {music.repeat === 'one' && busy !== 'repeat' && <Text style={s.repeatOne}>1</Text>}
    </Pressable>
  );
  const prevBtn = (
    <Pressable onPress={() => (np ? act({ action: 'prev' }) : start('last'))} disabled={!!busy || !has} style={[s.ctrl, !has && s.off]} hitSlop={6} accessibilityRole="button" accessibilityLabel="Önceki parça">
      {spin('prev', 'play-skip-back', 24, t.colors.text)}
    </Pressable>
  );
  const playBtn = (
    <Pressable
      onPress={() => (np ? act({ action: np.paused ? 'resume' : 'pause' }) : start('first'))}
      disabled={!!busy || !has}
      style={[s.play, compact && s.playSmall, !has && s.off]}
      accessibilityRole="button"
      accessibilityLabel={np && !np.paused ? 'Duraklat' : 'Çal'}
    >
      {busy === 'pause' || busy === 'resume' ? (
        <ActivityIndicator color={t.semantic.actionInk} />
      ) : (
        <Ionicons name={np && !np.paused ? 'pause' : 'play'} size={compact ? 22 : 26} color={t.semantic.actionInk} style={np && !np.paused ? undefined : { marginLeft: 3 }} />
      )}
    </Pressable>
  );
  const skipBtn = (
    <Pressable onPress={() => act({ action: 'skip' })} disabled={!!busy || !np} style={[s.ctrl, !np && s.off]} hitSlop={6} accessibilityRole="button" accessibilityLabel="Sonraki parça">
      {spin('skip', 'play-skip-forward', 24, t.colors.text)}
    </Pressable>
  );
  const muteBtn = (
    <Pressable onPress={onMute} hitSlop={8} accessibilityRole="button" accessibilityLabel={level > 0 ? 'Bu telefonda sesi kapat' : 'Bu telefonda sesi aç'}>
      <Ionicons name={level === 0 ? 'volume-mute' : level < 0.4 ? 'volume-low' : level < 0.75 ? 'volume-medium' : 'volume-high'} size={20} color={level === 0 ? t.colors.textDim : t.colors.text} />
    </Pressable>
  );
  const progress = (
    <View style={[s.bar, compact && s.barInline]} accessibilityRole="progressbar" accessibilityValue={track ? { min: 0, max: track.seconds, now: Math.floor(pos) } : undefined}>
      <View style={[s.barFill, { width: track ? `${Math.min(100, (pos / track.seconds) * 100)}%` : '0%' }]} />
    </View>
  );
  // For everyone in the room: turned down, whoever talks on a mic is heard over it.
  const inRoom = (
    <>
      <Ionicons name="people" size={20} color={roomLevel === 0 ? t.colors.textDim : t.semantic.actionText} />
      <VolumeSlider value={roomLevel} onChange={setRoomLevel} label="Odadaki herkes için müziğin sesi" />
      <Text style={s.volumeNote}>Odada</Text>
    </>
  );
  const here = (
    <>
      {muteBtn}
      <VolumeSlider value={level} onChange={setLevel} />
      <Text style={s.volumeNote}>Bu telefonda</Text>
    </>
  );
  // Music someone's mic picks up comes with the voices, out of the music's own slider's reach (owners, 3 Dec 2026).
  const voices = (
    <View style={s.volume}>
      <Ionicons name={settings.voiceVolume === 0 ? 'mic-off' : 'mic'} size={20} color={settings.voiceVolume === 0 ? t.colors.textDim : t.colors.text} />
      <VolumeSlider value={settings.voiceVolume} onChange={(v) => setSetting('voiceVolume', v)} label="Bu telefonda mikrofonların sesi" />
      <Text style={s.volumeNote}>Mikrofonlar</Text>
    </View>
  );
  const title = track ? track.title : has ? 'Şu an çalan yok' : 'Müzik yok';

  // Over the room the sheet stops at the Balkon line: the player keeps to three short rows (the title with who
  // added it, the progress between its times, the controls beside this phone's volume), so the list keeps its rows.
  if (compact) {
    return (
      <View style={[s.player, s.playerCompact]}>
        <Text style={[s.npTitle, !track && s.npIdle]} numberOfLines={1}>
          {title}
          {!!by && <Text style={s.npSubInline}> · {by}</Text>}
        </Text>
        <View style={s.timesInline}>
          <Text style={s.time}>{mmss(pos)}</Text>
          {progress}
          <Text style={s.time}>{track ? mmss(track.seconds) : '0:00'}</Text>
        </View>
        <View style={s.controlsCompact}>
          {may && (
            <>
              {repeatBtn}
              {prevBtn}
              {playBtn}
              {skipBtn}
            </>
          )}
          <View style={s.volumeInline}>{may ? inRoom : here}</View>
        </View>
        {may && <View style={s.volume}>{here}</View>}
        {voices}
      </View>
    );
  }

  return (
    <View style={s.player}>
      <Text style={[s.npTitle, !track && s.npIdle]} numberOfLines={1}>
        {title}
      </Text>
      {!!by && (
        <Text style={s.npSub} numberOfLines={1}>
          {by}
        </Text>
      )}
      {progress}
      <View style={s.times}>
        <Text style={s.time}>{mmss(pos)}</Text>
        <Text style={s.time}>{track ? mmss(track.seconds) : '0:00'}</Text>
      </View>

      {may && (
        <View style={s.controls}>
          {repeatBtn}
          {prevBtn}
          {playBtn}
          {skipBtn}
          {/* Balances the repeat button, so play stays in the middle. */}
          <View style={s.ctrl} />
        </View>
      )}

      {may && <View style={s.volume}>{inRoom}</View>}
      <View style={s.volume}>{here}</View>
      {voices}
    </View>
  );
}

const clamp = (v: number) => Math.round(Math.min(1, Math.max(0, v)) * 100) / 100;

/** A horizontal slider, 0–1: drag or tap along it; the value is set when the finger lifts. */
function VolumeSlider({ value, onChange, label = 'Bu telefonda müziğin sesi' }: { value: number; onChange: (v: number) => void; label?: string }) {
  const s = useStyles();
  const [drag, setDrag] = useState<number | null>(null);
  const width = useRef(1);
  // Where the finger came down: along the slider and on the screen; a move is read from the screen.
  const start = useRef({ x: 0, page: 0 });
  const last = useRef(value);
  const to = (pageX: number) => {
    last.current = clamp((start.current.x + pageX - start.current.page) / width.current);
    setDrag(last.current);
  };
  const end = () => {
    onChange(last.current);
    setDrag(null);
  };
  const v = drag ?? value;
  return (
    <View
      style={s.slider}
      onLayout={(e) => (width.current = Math.max(1, e.nativeEvent.layout.width))}
      onStartShouldSetResponder={() => true}
      onMoveShouldSetResponder={() => true}
      onResponderTerminationRequest={() => false}
      onResponderGrant={(e) => {
        start.current = { x: e.nativeEvent.locationX, page: e.nativeEvent.pageX };
        to(e.nativeEvent.pageX);
      }}
      onResponderMove={(e) => to(e.nativeEvent.pageX)}
      onResponderRelease={end}
      onResponderTerminate={end}
      accessible
      accessibilityRole="adjustable"
      accessibilityLabel={label}
      aria-valuemin={0}
      aria-valuemax={100}
      aria-valuenow={Math.round(v * 100)}
      accessibilityActions={[{ name: 'increment' }, { name: 'decrement' }]}
      onAccessibilityAction={(e) => onChange(clamp(value + (e.nativeEvent.actionName === 'increment' ? 0.1 : -0.1)))}
    >
      <View style={s.sliderTrack} pointerEvents="none">
        <View style={[s.sliderFill, { width: `${v * 100}%` }]} />
      </View>
      <View style={[s.sliderThumb, { left: `${v * 100}%` }]} pointerEvents="none" />
    </View>
  );
}

/**
 * One file into my library: checked (type, size), copied off the main thread when it is a content:// one, its length
 * read (the phone's library gives it for a listed song; else a player reads it), then uploaded (lib/live/music
 * uploadTrack). Throws with the sentence to show.
 */
export async function importFile(f: { uri: string; name: string; size?: number | null; mimeType?: string | null }, known?: number | null) {
  let copy: Awaited<ReturnType<typeof localCopy>> | null = null;
  try {
    const picked = { uri: f.uri, name: f.name, size: f.size, mimeType: f.mimeType };
    checkTrackFile(picked);
    try {
      copy = await localCopy(f.uri, f.name);
    } catch {
      // Marked so a listed song can be tried again from its file's path (importSong).
      throw Object.assign(new Error('Dosya okunamadı. Başka bir dosya seç.'), { unreadable: true });
    }
    const seconds = known && known > 0 ? known : await probeSeconds(copy.uri);
    if (seconds === null) throw new Error('Parçanın süresi okunamadı.');
    return await uploadTrack({ ...picked, uri: copy.uri }, seconds);
  } finally {
    await copy?.release();
  }
}

/** A song of the phone's list into my library: from its content:// address, its file's path if that can't be read. */
async function importSong(song: DeviceSong) {
  const [first, ...rest] = songFileUris(song);
  try {
    return await importFile({ uri: first, name: song.filename }, song.seconds);
  } catch (e) {
    if (!rest.length || !(e as { unreadable?: boolean }).unreadable) throw e;
    return importFile({ uri: rest[0], name: song.filename }, song.seconds);
  }
}

// The phone's own "Müzik ve ses" question shows once per app run when Kütüphanem opens in a room (owners, 21 Dec 2026:
// ask with the phone's window, from the room), so "Telefondan ekle" opens the song list straight away.
let askedSongs = false;

/** Kütüphanem: my tracks, picked (several at once) and put on the room's list; more from the phone; deleted. */
function Library({ list, onBack, onAdd }: { list: QueueTrack[]; onBack: () => void; onAdd: (ids: string[]) => Promise<void> }) {
  const s = useStyles();
  const t = useTheme();
  const [lib, setLib] = useState<LibraryTrack[] | null>(null);
  // Picked ids in the order they were tapped: that is the order they go on the list.
  const [picked, setPicked] = useState<string[]>([]);
  const [busy, setBusy] = useState(false);
  const [upload, setUpload] = useState<{ done: number; total: number } | null>(null);
  // Android: the phone's song list over this view ("Telefondan ekle").
  const [device, setDevice] = useState(false);

  useEffect(() => {
    if (!deviceSongsSupported || askedSongs) return;
    askedSongs = true;
    void songAccess(false)
      .then((a) => (!a.granted && a.canAskAgain ? songAccess(true) : a))
      .catch(() => {});
  }, []);

  // The read failed: "Tekrar dene", not an empty library.
  const [unread, setUnread] = useState(false);
  const [tries, setTries] = useState(0);
  useEffect(() => {
    let on = true;
    myMusic()
      .then((x) => on && setLib(x))
      .catch(() => on && setUnread(true));
    return () => {
      on = false;
    };
  }, [tries]);

  // A song shared to the app meanwhile (iPhone, components/shared-songs): on top and ticked, ready for the list.
  useEffect(
    () =>
      onLibraryAdded((x) => {
        setLib((l) => (l && !l.some((y) => y.id === x.id) ? [x, ...l] : l));
        setPicked((p) => (p.includes(x.id) ? p : [...p, x.id]));
      }),
    [],
  );

  const tracks = lib ?? [];
  const onList = new Set(list.map((r) => r.url));
  const all = tracks.length > 0 && picked.length === tracks.length;
  const toggle = (id: string) => setPicked((p) => (p.includes(id) ? p.filter((x) => x !== id) : [...p, id]));

  const addPicked = () => {
    if (!picked.length || busy) return;
    setBusy(true);
    // On success the sheet goes back to the list (this view closes); on failure the picks stay.
    void onAdd(picked).finally(() => setBusy(false));
  };

  const deleteTracks = (ids: string[]) => {
    showAlert(
      ids.length === 1 ? 'Parça silinsin mi?' : `${ids.length} parça silinsin mi?`,
      'Kütüphanenden ve odalardaki çalma listelerinden çıkar.',
      [
        { text: 'Vazgeç', style: 'cancel' },
        {
          text: 'Sil',
          style: 'destructive',
          onPress: async () => {
            setBusy(true);
            const gone: string[] = [];
            let failed: unknown = null;
            for (const id of ids) {
              try {
                await removeTrack(id);
                gone.push(id);
              } catch (e) {
                failed = e;
              }
            }
            setLib((l) => (l ?? []).filter((x) => !gone.includes(x.id)));
            setPicked((p) => p.filter((x) => !gone.includes(x)));
            setBusy(false);
            if (failed) showAlert('Bazı parçalar silinemedi', message(failed));
          },
        },
      ],
    );
  };

  const addFromPhone = async () => {
    if (upload) return;
    const left = LIBRARY_MAX - tracks.length;
    if (left <= 0) return showAlert('Kütüphane dolu', `En fazla ${LIBRARY_MAX} parça olabilir; önce birini sil.`);
    let res: DocumentPicker.DocumentPickerResult;
    try {
      // copyToCacheDirectory off: the picker copied every chosen file on the main thread, and a big or cloud-backed
      // song froze the app until Android called it not responding (Play Console ANR, Dec 2026). Each file is
      // copied off the main thread below (lib/file-upload localCopy), one at a time, after its checks.
      res = await DocumentPicker.getDocumentAsync({ type: ['audio/*'], multiple: true, copyToCacheDirectory: false });
    } catch (e) {
      return showAlert('Dosya seçilemedi', message(e));
    }
    if (res.canceled || !res.assets?.length) return;
    // Files already in the library (by name), picked twice or over the library's room are left out and said so.
    const plan = planImport(
      res.assets.map((f) => ({ ...trackName(f.name), filename: f.name, file: f })),
      tracks,
      left,
    );
    const failed = [...plan.skipped];
    if (plan.queue.length) {
      setUpload({ done: 0, total: plan.queue.length });
      const r = await runImport(
        plan.queue,
        async ({ file: f }) => {
          const added = await importFile(f);
          setLib((l) => [added, ...(l ?? [])]);
          return added;
        },
        (x) => x.filename,
        (done, total) => setUpload({ done, total }),
      );
      setUpload(null);
      failed.unshift(...r.failed);
    }
    if (failed.length) showAlert('Bazı parçalar eklenmedi', importReport(failed));
  };

  // "Telefondan ekle": the phone's song list on Android; the file picker on iPhone (its music library gives no files).
  const fromPhone = () => {
    if (upload) return;
    if (LIBRARY_MAX - tracks.length <= 0) return showAlert('Kütüphane dolu', `En fazla ${LIBRARY_MAX} parça olabilir; önce birini sil.`);
    if (deviceSongsSupported) setDevice(true);
    else void addFromPhone();
  };

  if (device)
    return (
      <DeviceSongs
        lib={tracks}
        left={LIBRARY_MAX - tracks.length}
        importOne={importSong}
        onBack={(added) => {
          setDevice(false);
          if (!added.length) return;
          const ids = new Set(tracks.map((x) => x.id));
          setLib((l) => [...added.filter((x) => !ids.has(x.id)), ...(l ?? [])]);
          // Ticked, ready for "Çalma listesine ekle".
          setPicked((p) => [...p, ...added.map((x) => x.id).filter((id) => !p.includes(id))]);
        }}
        onFiles={() => {
          setDevice(false);
          void addFromPhone();
        }}
      />
    );

  return (
    <>
      <View style={s.head}>
        <Pressable onPress={onBack} hitSlop={10} accessibilityRole="button" accessibilityLabel="Çalma listesine dön">
          <Ionicons name="chevron-back" size={22} color={t.colors.text} />
        </Pressable>
        <Text style={[s.title, { flex: 1 }]} accessibilityRole="header">
          Kütüphanem{' '}
          <Text style={s.count}>
            {tracks.length}/{LIBRARY_MAX}
          </Text>
        </Text>
        {picked.length > 0 && (
          <Pressable onPress={() => deleteTracks([...picked])} disabled={busy} style={s.delBtn} hitSlop={6} accessibilityRole="button" accessibilityLabel={`Seçilen ${picked.length} parçayı sil`}>
            <Ionicons name="trash-outline" size={17} color={t.semantic.danger} />
            <Text style={s.delText}>Sil</Text>
          </Pressable>
        )}
      </View>

      {tracks.length > 0 && (
        <Pressable
          style={s.pickAll}
          onPress={() => setPicked(all ? [] : tracks.map((x) => x.id))}
          accessibilityRole="checkbox"
          accessibilityState={{ checked: all }}
          accessibilityLabel="Tümünü seç"
        >
          <Ionicons name={all ? 'checkmark-circle' : 'ellipse-outline'} size={22} color={all ? t.semantic.actionText : t.colors.textDim} />
          <Text style={s.pickAllText}>Tümünü seç</Text>
          {picked.length > 0 && <Text style={s.rowSub}>{picked.length} seçili</Text>}
        </Pressable>
      )}

      <ScrollView style={s.rows} contentContainerStyle={{ paddingBottom: space.sm }} showsVerticalScrollIndicator={false}>
        {lib === null && unread && <LoadError text="Kütüphanen okunamadı" onRetry={() => (setUnread(false), setTries((n) => n + 1))} />}
        {lib === null && !unread && <ActivityIndicator color={t.semantic.actionText} style={{ marginVertical: space.lg }} />}
        {lib?.length === 0 && (
          <View style={s.empty}>
            <Ionicons name="library-outline" size={30} color={t.colors.textDim} />
            <Text style={s.emptyTitle}>Kütüphanen boş</Text>
            <Text style={s.emptyText}>“Telefondan ekle” ile telefonundaki müzik dosyalarını seç; burada durur, istediğini listeye koyarsın.</Text>
          </View>
        )}
        {lib !== null && Platform.OS === 'ios' && (
          <Text style={s.note}>WhatsApp ya da Dosyalar’daki bir şarkıda Paylaş’a dokunup Similar Club’ı seçersen şarkı doğrudan buraya eklenir.</Text>
        )}
        {tracks.map((x) => {
          const on = picked.includes(x.id);
          const swipes: SwipeButton[] = busy ? [] : [{ label: 'Sil', icon: 'trash', tone: 'red', onPress: () => deleteTracks([x.id]) }];
          return (
            <SwipeRow key={x.id} trailing={swipes}>
            <Pressable
              {...swipeActions(swipes)}
              style={({ pressed }) => [s.row, on && s.rowPicked, pressed && s.rowPressed]}
              onPress={() => toggle(x.id)}
              accessibilityRole="checkbox"
              accessibilityState={{ checked: on }}
              accessibilityLabel={`${x.title}${x.artist ? `, ${x.artist}` : ''}, ${mmss(x.seconds)}`}
            >
              <Ionicons name={on ? 'checkmark-circle' : 'ellipse-outline'} size={22} color={on ? t.semantic.actionText : t.colors.textDim} />
              <View style={{ flex: 1 }}>
                <Text style={s.rowTitle} numberOfLines={1}>
                  {x.title}
                </Text>
                <Text style={s.rowSub} numberOfLines={1}>
                  {subOf(x)}
                </Text>
              </View>
              {onList.has(x.url) && <Text style={s.tag}>Listede</Text>}
            </Pressable>
            </SwipeRow>
          );
        })}
        {tracks.length > 0 && <Text style={s.note}>Yalnızca çalma hakkın olan müzikleri ekle. Parça başına en fazla 20 MB ve 20 dakika.</Text>}
      </ScrollView>

      <View style={s.libBar}>
        <Pressable style={[s.secondary, !!upload && { opacity: 0.7 }]} onPress={fromPhone} disabled={!!upload} accessibilityRole="button">
          {upload ? <ActivityIndicator size="small" color={t.semantic.actionText} /> : <Ionicons name="phone-portrait-outline" size={18} color={t.semantic.actionText} />}
          <Text style={s.secondaryText} numberOfLines={1} adjustsFontSizeToFit minimumFontScale={0.75}>
            {upload ? `Yükleniyor ${upload.done}/${upload.total}` : 'Telefondan ekle'}
          </Text>
        </Pressable>
        <Pressable style={[s.primary, (!picked.length || busy) && s.primaryOff]} onPress={addPicked} disabled={!picked.length || busy} accessibilityRole="button">
          {busy ? (
            <ActivityIndicator size="small" color={t.semantic.actionInk} />
          ) : (
            <Text style={[s.primaryText, !picked.length && s.primaryTextOff]} numberOfLines={1} adjustsFontSizeToFit minimumFontScale={0.75}>
              Çalma listesine ekle{picked.length ? ` (${picked.length})` : ''}
            </Text>
          )}
        </Pressable>
      </View>
    </>
  );
}

const THUMB = 18;
const useStyles = makeStyles(({ colors, semantic, surface, edge, ink }) => ({
  scrim: { flex: 1, backgroundColor: SCRIM },
  sheet: {
    backgroundColor: colors.card,
    borderTopLeftRadius: radius.xl,
    borderTopRightRadius: radius.xl,
    paddingHorizontal: space.lg,
    paddingTop: space.sm,
    ...edge.sheet,
  },
  grip: { alignSelf: 'center', width: 40, height: 4, borderRadius: 2, backgroundColor: ink(0.18), marginBottom: space.sm },
  head: { flexDirection: 'row', alignItems: 'center', gap: space.md, marginBottom: space.md, minHeight: 32 },
  title: { flex: 1, color: colors.text, fontSize: 17, fontWeight: '800' },
  count: { color: colors.textDim, fontSize: 15, fontWeight: '600' },
  addBtn: { flexDirection: 'row', alignItems: 'center', gap: 6, paddingHorizontal: space.md, paddingVertical: 6, borderRadius: radius.pill, backgroundColor: semantic.tonal },
  addBtnText: { color: semantic.tonalText, fontSize: 13, fontWeight: '700' },
  search: { flexDirection: 'row', alignItems: 'center', gap: space.sm, paddingHorizontal: space.md, height: 40, borderRadius: radius.pill, backgroundColor: ink(0.06), marginBottom: space.sm },
  searchInput: { flex: 1, color: colors.text, fontSize: 14, paddingVertical: 0 },
  rows: { flex: 1 },
  row: { flexDirection: 'row', alignItems: 'center', gap: space.md, paddingVertical: 10, paddingHorizontal: space.sm, borderRadius: radius.md },
  rowMain: { flex: 1, flexDirection: 'row', alignItems: 'center', gap: space.md, alignSelf: 'stretch', borderRadius: radius.sm },
  rowOn: { backgroundColor: semantic.tonal },
  rowPicked: { backgroundColor: ink(0.04) },
  rowPressed: { backgroundColor: surface.pressed },
  rowTitle: { color: colors.text, fontSize: 14, fontWeight: '600' },
  rowTitleOn: { color: semantic.actionText, fontWeight: '700' },
  rowSub: { color: colors.textDim, fontSize: 12, marginTop: 2, fontVariant: ['tabular-nums'] },
  rowBtn: { width: 28, height: 28, alignItems: 'center', justifyContent: 'center' },
  tag: { color: colors.textDim, fontSize: 11, fontWeight: '700', paddingHorizontal: space.sm, paddingVertical: 2, borderRadius: radius.pill, borderWidth: StyleSheet.hairlineWidth, borderColor: ink(0.2) },
  clear: { alignSelf: 'center', marginTop: space.md, paddingHorizontal: space.md, paddingVertical: 6 },
  clearText: { color: colors.textDim, fontSize: 12, fontWeight: '600', textDecorationLine: 'underline' },
  empty: { flex: 1, alignItems: 'center', justifyContent: 'center', gap: 6, paddingHorizontal: space.xl, paddingVertical: space.lg },
  emptyTitle: { color: colors.text, fontSize: 15, fontWeight: '700' },
  emptyText: { color: colors.textDim, fontSize: 12, textAlign: 'center', lineHeight: 17 },
  note: { color: colors.textDim, fontSize: 11, marginTop: space.md, lineHeight: 16, paddingHorizontal: space.sm },
  // Player
  player: { borderTopWidth: StyleSheet.hairlineWidth, borderColor: surface.hairline, paddingTop: space.md, marginHorizontal: -space.lg, paddingHorizontal: space.lg },
  npTitle: { color: colors.text, fontSize: 15, fontWeight: '700' },
  npIdle: { color: colors.textDim, fontWeight: '600' },
  npSub: { color: colors.textDim, fontSize: 12, marginTop: 1 },
  bar: { height: 4, borderRadius: 2, backgroundColor: ink(0.12), marginTop: space.md, overflow: 'hidden' },
  barFill: { height: 4, borderRadius: 2, backgroundColor: semantic.action },
  times: { flexDirection: 'row', justifyContent: 'space-between', marginTop: 6 },
  time: { color: colors.textDim, fontSize: 11, fontVariant: ['tabular-nums'] },
  controls: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', marginTop: space.xs, paddingHorizontal: space.sm },
  ctrl: { width: 44, height: 44, alignItems: 'center', justifyContent: 'center' },
  repeatOne: { position: 'absolute', right: 6, top: 6, color: semantic.actionText, fontSize: 10, fontWeight: '800' },
  play: { width: 56, height: 56, borderRadius: 28, alignItems: 'center', justifyContent: 'center', backgroundColor: semantic.action, boxShadow: '0 6px 18px rgba(255,95,162,0.3)' },
  off: { opacity: 0.35 },
  volume: { flexDirection: 'row', alignItems: 'center', gap: space.md, marginTop: space.sm, paddingVertical: space.xs },
  volumeNote: { color: colors.textDim, fontSize: 11 },
  // Compact player (over the room): three short rows.
  playerCompact: { paddingTop: space.sm },
  npSubInline: { color: colors.textDim, fontSize: 12, fontWeight: '400' },
  timesInline: { flexDirection: 'row', alignItems: 'center', gap: space.sm, marginTop: 6 },
  barInline: { flex: 1, marginTop: 0 },
  controlsCompact: { flexDirection: 'row', alignItems: 'center', gap: 2, marginTop: 2 },
  playSmall: { width: 44, height: 44, borderRadius: 22 },
  volumeInline: { flex: 1, flexDirection: 'row', alignItems: 'center', gap: space.sm, marginLeft: space.sm },
  slider: { flex: 1, height: 28, justifyContent: 'center' },
  sliderTrack: { height: 4, borderRadius: 2, backgroundColor: ink(0.12), overflow: 'hidden' },
  sliderFill: { height: 4, backgroundColor: colors.textDim },
  sliderThumb: { position: 'absolute', width: THUMB, height: THUMB, borderRadius: THUMB / 2, marginLeft: -THUMB / 2, backgroundColor: colors.text, boxShadow: '0 1px 4px rgba(0,0,0,0.4)' },
  // Library
  delBtn: { flexDirection: 'row', alignItems: 'center', gap: 4, paddingHorizontal: space.sm, paddingVertical: 4 },
  delText: { color: semantic.danger, fontSize: 13, fontWeight: '700' },
  pickAll: { flexDirection: 'row', alignItems: 'center', gap: space.md, paddingVertical: space.sm, paddingHorizontal: space.sm, borderBottomWidth: StyleSheet.hairlineWidth, borderColor: surface.hairline, marginBottom: space.xs },
  pickAllText: { flex: 1, color: colors.text, fontSize: 14, fontWeight: '600' },
  libBar: { flexDirection: 'row', gap: space.md, paddingTop: space.md, borderTopWidth: StyleSheet.hairlineWidth, borderColor: surface.hairline, marginHorizontal: -space.lg, paddingHorizontal: space.lg },
  secondary: { flex: 1, height: 46, borderRadius: radius.pill, flexDirection: 'row', alignItems: 'center', justifyContent: 'center', gap: 6, paddingHorizontal: space.sm, backgroundColor: semantic.tonal },
  secondaryText: { color: semantic.tonalText, fontSize: 14, fontWeight: '700', flexShrink: 1 },
  primary: { flex: 1.3, height: 46, borderRadius: radius.pill, alignItems: 'center', justifyContent: 'center', backgroundColor: semantic.action, paddingHorizontal: space.sm },
  primaryOff: { backgroundColor: ink(0.08) },
  primaryText: { color: semantic.actionInk, fontSize: 14, fontWeight: '800' },
  primaryTextOff: { color: colors.textDim },
}));
