// Music in a server room (lib/live/music): the sheet and the player that keeps this phone on the room's clock.
// The sheet is my own list ("Çalma listesi": up to 200 shortcuts to songs on this phone, lib/live/my-songs; nobody sees
// another's): a search, the rows (the playing one lit), and a small player under them: previous, play/pause, next and
// repeat for the owner, the room's admins and its DJs; the progress and this phone's volume for everyone. For those who
// play, the list has the room (owners, 31 Dec 2026): the head, the rows and the player are tight, and the three volumes
// (Odada, Bu telefonda, Mikrofonlar) come out with the player's speaker button, closed each time the sheet opens. "Müzik ekle"
// opens Kütüphanem: my songs, several of them picked at once and put on the list, more added from the phone, or taken
// out. Songs stay on both until the person takes them out, whatever has played. lib/live/song-feeder plays the list in
// the room: it sends a song's file for its turn, and every phone plays the same thing at the point the server's clock
// gives, as loud as whoever runs the music set it for the room. Besides people's songs a room plays Dans Pisti's
// ready-made ones (components/room/dance-sheet, opened from here): one of those goes round and round and the room's floor
// dances to it. Telefon sesi (components/room/phone-sound), what another app plays on this phone, is a page of this sheet
// too.
import Ionicons from '@expo/vector-icons/Ionicons';
import { createAudioPlayer, type AudioPlayer } from 'expo-audio';
import * as DocumentPicker from 'expo-document-picker';
import { useEffect, useMemo, useRef, useState, useSyncExternalStore } from 'react';
import { ActivityIndicator, AppState, FlatList, Modal, Platform, Pressable, StyleSheet, View } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';

import { KeyboardAvoid } from '@/components/keyboard-avoid';
import { LoadError } from '@/components/load-error';
import { DeviceSongs } from '@/components/room/device-songs';
import { useFeederView } from '@/components/room/my-music';
import { useSheetBottom } from '@/components/room/parts';
import { HEAD_SLOP, PhoneSoundButton, PhoneSoundLine, PhoneSoundView } from '@/components/room/phone-sound';
import { VolumeSlider } from '@/components/room/volume-slider';
import { SwipeRow, swipeActions, type SwipeButton } from '@/components/swipe-row';
import { Text, TextInput } from '@/components/text';
import { sheetClosed } from '@/lib/closed-sheet';
import { showAlert } from '@/lib/alert';
import { mixWithVoices } from '@/lib/audio-mode';
import { dropPlayer } from '@/lib/drop-player';
import { roundOff } from '@/lib/dance-core';
import { useKeyboardOpen } from '@/lib/keyboard-open';
import { message } from '@/lib/live';
import { addBeatSource, reportLoudness } from '@/lib/live/beat';
import {
  REPEAT_LABEL,
  TRACK_MAX_BYTES,
  checkTrackFile,
  clockReadIn,
  matchTrack,
  mmss,
  nextRepeat,
  playingNow,
  removeTrack,
  playerVolume,
  roomLevelOf,
  roomMusicAction,
  roomMusicGet,
  trackName,
  NO_MUSIC,
  type MusicAction,
  type NowPlaying,
  type RoomMusic,
} from '@/lib/live/music';
import { NO_SONGS, SONGS_MAX, withAdded, type MySong, type SongStore } from '@/lib/live/my-songs';
import { deviceSongsSupported, songAccess, songFileUris } from '@/lib/device-songs';
import { localCopy, sizeOf } from '@/lib/file-upload';
import { dropSong, keepSong, keptUri } from '@/lib/kept-songs';
import { TRACK_MAX_SECONDS, TRACK_MIN_SECONDS, importReport, planImport, runImport, type DeviceSong } from '@/lib/live/music-import';
import type { SongFeeder } from '@/lib/live/song-feeder';
import { onLibraryAdded } from '@/lib/shared-song';
import { useRoomSheetSpace, useSheetMax } from '@/lib/sheet-space';
import { useApp } from '@/store';
import { SCRIM, makeStyles, radius, space, useTheme } from '@/theme';
import { tellOwnMusic } from '../../../modules/similar-room-service';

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
 * player is kept on the room's clock then; not while the app is away and silent) and when the music comes on here. Never each second: the whole room redraws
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
  // On the screen ("inactive" too: a pulled-down shade or an incoming call's banner), or in the background.
  const [front, setFront] = useState(AppState.currentState !== 'background');
  useEffect(() => {
    const sub = AppState.addEventListener('change', (st) => {
      setFront(st !== 'background');
      // The last read can be a whole song old.
      if (st === 'active') setTick((n) => n + 1);
    });
    return () => sub.remove();
  }, []);
  const on = enabled && volume > 0 && (front || background);
  useEffect(() => {
    if (!active) return;
    const wait = clockReadIn(playingNow(music), !front && !on);
    if (wait === null) return;
    const t = setTimeout(() => setTick((n) => n + 1), wait);
    return () => clearTimeout(t);
  }, [active, music, tick, front, on]);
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

  // Told before the player starts: beside another app's mic a sound that isn't ours means a game, not a call.
  const sounding = !!key && !!url && !paused;
  useEffect(() => {
    tellOwnMusic(sounding);
    return () => tellOwnMusic(false);
  }, [sounding]);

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
    const to = playerVolume(volume, roomLevel, Platform.OS);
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
  /** Plays my list here (components/room/my-music); null for those who may not. */
  feeder: SongFeeder | null;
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
  /** My mic, for Telefon sesi: whether I am on one, whether it is open, and how to open it. */
  mic: { seated: boolean; on: boolean; open: () => void };
  /** Opens on Telefon sesi's page (the room's bar) instead of the list. */
  onPhone?: boolean;
};

/** What a row's second line says: its length and the performer when the file's name gave one. */
const subOf = (t: { seconds: number; artist?: string }) => [mmss(t.seconds), t.artist].filter(Boolean).join(' · ');

export function LiveMusicSheet({ visible, onClose, room, music, canPlay, feeder, enabled, setEnabled, volume, setVolume, onDone, onDance, mic, onPhone = false }: Props) {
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
  const [view, setView] = useState<'list' | 'library' | 'phone'>('list');
  // The volumes under the player, for who plays: closed each time the sheet opens, so the list has their room.
  const [volumes, setVolumes] = useState(false);
  const [was, setWas] = useState(false);
  if (was !== visible) {
    setWas(visible);
    setVolumes(false);
    if (visible) setView(onPhone ? 'phone' : 'list');
  }
  const [query, setQuery] = useState('');
  const [busy, setBusy] = useState<string | null>(null);
  const [serverCanPlay, setServerCanPlay] = useState<boolean | null>(null);
  // The server's answer to my last change, shown until the room's metadata brings the music again (it is newer).
  const [answer, setAnswer] = useState<{ base: RoomMusic | null; music: RoomMusic } | null>(null);
  const may = !!feeder && (serverCanPlay ?? canPlay);
  const shown = answer && answer.base === music ? answer.music : (music ?? NO_MUSIC);
  const songs = useSongs(feeder?.store);
  const mine = useMemo(() => {
    const byId = new Map(songs.library.map((x) => [x.id, x]));
    return songs.list.map((id) => byId.get(id)).filter((x): x is MySong => !!x);
  }, [songs]);
  const { preparing, bad } = useFeederView(feeder);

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

  const act = (body: MusicAction) => {
    if (busy) return;
    setBusy(body.action);
    const base = music;
    (feeder ? feeder.act(body) : roomMusicAction(room, body))
      .then((m) => setAnswer({ base, music: m }))
      .catch((e) => showAlert('Müzik değişmedi', message(e)))
      .finally(() => setBusy(null));
  };
  // A song of my list: its file may have to go first (its row says so), and another tap meanwhile takes its place.
  const go = (job: Promise<RoomMusic | null> | undefined, done?: string) => {
    const base = music;
    job
      ?.then((m) => {
        if (!m) return;
        setAnswer({ base, music: m });
        if (done) onDone?.(done);
      })
      .catch((e) => showAlert('Müzik değişmedi', message(e)));
  };

  // Kütüphanem's picks onto the list, and back to it: the first of them plays when nothing does.
  const addSongs = (ids: string[]) => {
    setView('list');
    onDone?.(`🎵 ${ids.length} parça çalma listesine eklendi`);
    go(feeder?.add(ids));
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
            <Library feeder={feeder} onBack={() => setView('list')} onAdd={addSongs} />
          ) : view === 'phone' && may ? (
            <PhoneSoundView room={room} mic={mic} onBack={() => setView('list')} onClose={close} onDone={onDone} />
          ) : (
            <>
              {may ? (
                <View style={[s.headTight, onDance && s.headFull]}>
                  <View style={s.titleTight}>
                    <Text style={s.titleTightText} numberOfLines={1} accessibilityRole="header">
                      Çalma listesi
                    </Text>
                    <Text style={s.countTight}>({mine.length})</Text>
                  </View>
                  {onDance && (
                    <Pressable style={s.roundBtn} onPress={onDance} hitSlop={HEAD_SLOP} accessibilityRole="button" accessibilityLabel="Dans Pisti">
                      <Text style={s.roundBtnText}>🕺</Text>
                    </Pressable>
                  )}
                  <PhoneSoundButton room={room} onOpen={() => setView('phone')} />
                  <Pressable style={s.addTight} onPress={() => setView('library')} hitSlop={HEAD_SLOP} accessibilityRole="button" accessibilityLabel="Müzik ekle">
                    <Ionicons name="add-circle" size={18} color={t.semantic.actionText} />
                    {/* A short word beside Dans Pisti's button, so the title keeps its place. */}
                    <Text style={s.addBtnText} numberOfLines={1}>
                      {onDance ? 'Ekle' : 'Müzik ekle'}
                    </Text>
                  </Pressable>
                  <Pressable onPress={close} hitSlop={{ top: 11, bottom: 11, left: 4, right: 18 }} accessibilityLabel="Kapat" accessibilityRole="button">
                    <Ionicons name="close" size={22} color={t.colors.textDim} />
                  </Pressable>
                </View>
              ) : (
                <View style={s.head}>
                  <Text style={s.title} accessibilityRole="header">
                    Çalma listesi <Text style={s.count}>({mine.length})</Text>
                  </Text>
                  <Pressable onPress={close} hitSlop={10} accessibilityLabel="Kapat" accessibilityRole="button">
                    <Ionicons name="close" size={22} color={t.colors.textDim} />
                  </Pressable>
                </View>
              )}

              {may && <PhoneSoundLine onOpen={() => setView('phone')} />}

              {mine.length > 0 && (
                <View style={s.search}>
                  <Ionicons name="search" size={16} color={t.colors.textDim} />
                  <TextInput
                    style={s.searchInput}
                    hitSlop={{ top: 5, bottom: 5 }}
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
                playing={feeder?.songAt(np?.track) ?? null}
                nextId={feeder?.nextId() ?? null}
                preparing={preparing}
                bad={bad}
                query={query}
                paused={!!np?.paused}
                may={may}
                onPlay={(r) => go(feeder?.play(r.id), `🎵 ${r.title} çalıyor`)}
                onTop={(r) => go(feeder?.top(r.id).then(() => null))}
                onRemove={(r) => go(feeder?.remove(r.id))}
                onClear={() =>
                  showAlert('Liste boşaltılsın mı?', 'Yalnızca senin eklediğin parçalar listeden çıkar. Kütüphanendekiler yerinde kalır.', [
                    { text: 'Vazgeç', style: 'cancel' },
                    { text: 'Boşalt', style: 'destructive', onPress: () => go(feeder?.clear().then((m) => (onDone?.('Çalma listesi boşaltıldı'), m))) },
                  ])
                }
              />

              <Player music={shown} has={mine.length > 0 || !!np} np={np} may={may} busy={busy} waiting={!!preparing} act={act} go={(to) => go(to === 'next' ? feeder?.skip() : to === 'prev' ? feeder?.prev() : feeder?.start(to))} level={level} setLevel={setLevel} onMute={toggleMute} roomLevel={roomLevel} setRoomLevel={setRoomLevel} compact={compactPlayer} volumes={volumes} onVolumes={() => setVolumes((v) => !v)} />
            </>
          )}
        </View>
      </KeyboardAvoid>
    </Modal>
  );
}

/** The store's lists; empty where there is none (I may not play here). */
const none = () => () => {};
const useSongs = (store: SongStore | undefined) => useSyncExternalStore(store?.on ?? none, store?.get ?? (() => NO_SONGS), store?.get ?? (() => NO_SONGS));

function Playlist({
  list,
  playing,
  nextId,
  preparing,
  bad,
  query,
  paused,
  may,
  onPlay,
  onTop,
  onRemove,
  onClear,
}: {
  /** My songs in the order they play. */
  list: MySong[];
  /** The one that plays in the room now. */
  playing: string | null;
  /** The one after it: no "öne al" on it. */
  nextId: string | null;
  /** The one I asked for, while its file goes. */
  preparing: string | null;
  /** Songs that couldn't be played, and why. */
  bad: Readonly<Record<string, string>>;
  query: string;
  paused: boolean;
  may: boolean;
  onPlay: (r: MySong) => void;
  onTop: (r: MySong) => void;
  onRemove: (r: MySong) => void;
  onClear: () => void;
}) {
  const s = useStyles();
  const t = useTheme();
  const rows = query.trim() ? list.filter((r) => matchTrack(r, query)) : list;
  const first = playing ?? list[0]?.id;

  if (!list.length)
    return (
      <View style={s.empty}>
        <Ionicons name="musical-notes-outline" size={30} color={t.colors.textDim} />
        <Text style={s.emptyTitle}>Liste boş</Text>
        <Text style={s.emptyText}>{may ? '“Müzik ekle” ile kütüphanenden parça seç; odadaki herkes aynı anda dinler.' : 'Odada müziği oda sahibi, yöneticiler ve DJ’ler açar.'}</Text>
      </View>
    );
  return (
    <FlatList
      style={s.rows}
      contentContainerStyle={{ paddingBottom: space.sm }}
      keyboardShouldPersistTaps="handled"
      showsVerticalScrollIndicator={false}
      data={rows}
      keyExtractor={(r) => r.id}
      initialNumToRender={12}
      windowSize={7}
      renderItem={({ item: r }) => {
        const on = r.id === playing;
        const why = r.refused ?? bad[r.id];
        return (
          <SwipeRow trailing={may ? [{ label: 'Listeden çıkar', tone: 'red', onPress: () => onRemove(r) }] : undefined}>
          <View style={[s.song, on && s.rowOn]}>
            {/* The row's text plays it (who may play); its buttons sit beside it, not inside. */}
            <Pressable
              style={({ pressed }) => [s.songMain, pressed && may && !on && s.rowPressed]}
              onPress={may && !on ? () => onPlay(r) : undefined}
              disabled={!may || on}
              accessibilityRole={may && !on ? 'button' : 'text'}
              accessibilityLabel={`${r.title}${r.artist ? `, ${r.artist}` : ''}, ${mmss(r.seconds)}${on ? (paused ? ', duraklatıldı' : ', çalıyor') : ''}`}
              accessibilityHint={may && !on ? 'Odada bu parça çalar' : undefined}
            >
              {r.id === preparing ? <ActivityIndicator size="small" color={t.semantic.actionText} /> : on && <Ionicons name={paused ? 'pause' : 'volume-high'} size={16} color={t.semantic.actionText} />}
              <View style={{ flex: 1 }}>
                <Text style={[s.rowTitle, s.songTitle, on && s.rowTitleOn]} numberOfLines={1}>
                  {r.title}
                </Text>
                <Text style={[s.rowSub, s.songSub]} numberOfLines={why ? 2 : 1}>
                  {why ?? subOf(r)}
                </Text>
              </View>
            </Pressable>
            {may && !on && r.id !== nextId && r.id !== first && (
              <Pressable onPress={() => onTop(r)} hitSlop={8} style={s.rowBtn} accessibilityRole="button" accessibilityLabel={`${r.title} sıradaki olsun`}>
                <Ionicons name="arrow-up-circle-outline" size={22} color={t.colors.textDim} />
              </Pressable>
            )}
            {may && (
              <Pressable onPress={() => onRemove(r)} hitSlop={8} style={s.rowBtn} accessibilityRole="button" accessibilityLabel={`${r.title} listeden çıksın`}>
                <Ionicons name="close" size={20} color={t.colors.textDim} />
              </Pressable>
            )}
          </View>
          </SwipeRow>
        );
      }}
      ListEmptyComponent={<Text style={[s.emptyText, { marginTop: space.lg }]}>“{query.trim()}” listede yok.</Text>}
      ListFooterComponent={
        may && !query.trim() ? (
          <Pressable onPress={onClear} style={s.clear} accessibilityRole="button" hitSlop={6}>
            <Text style={s.clearText}>Listeyi boşalt</Text>
          </Pressable>
        ) : undefined
      }
    />
  );
}

/**
 * The small player under the list. Who plays: the title with its times, the progress, the controls, and the volumes
 * behind the speaker button. Everyone else: the progress and this phone's volumes, always there.
 */
function Player({
  music,
  has,
  np,
  may,
  busy,
  waiting,
  act,
  go,
  level,
  setLevel,
  onMute,
  roomLevel,
  setRoomLevel,
  compact,
  volumes,
  onVolumes,
}: {
  music: RoomMusic;
  /** Something plays, or my list has a song to start. */
  has: boolean;
  np: NowPlaying | null;
  may: boolean;
  busy: string | null;
  /** A song I asked for is on its way. */
  waiting: boolean;
  act: (body: MusicAction) => void;
  /** Another song: the next, the one before; nothing plays: my first or last one. */
  go: (to: 'next' | 'prev' | 'first' | 'last') => void;
  level: number;
  setLevel: (v: number) => void;
  onMute: () => void;
  /** How loud it is for everyone in the room (0–1); who plays sets it. */
  roomLevel: number;
  setRoomLevel: (v: number) => void;
  /** Over the room (the sheet stops at the Balkon line): three short rows. */
  compact?: boolean;
  /** Who plays: the three volumes are open under the controls. */
  volumes: boolean;
  onVolumes: () => void;
}) {
  const s = useStyles();
  const { settings, setSetting } = useApp();
  const t = useTheme();
  const track = np?.track ?? null;
  const pos = np?.position ?? 0;
  const by = [track?.artist, track?.byName && `${track.byName} ekledi`].filter(Boolean).join(' · ');
  const repeatOn = music.repeat !== 'off';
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
    <Pressable onPress={() => go(np ? 'prev' : 'last')} disabled={!!busy || !has} style={[s.ctrl, !has && s.off]} hitSlop={6} accessibilityRole="button" accessibilityLabel="Önceki parça">
      <Ionicons name="play-skip-back" size={24} color={t.colors.text} />
    </Pressable>
  );
  const playBtn = (
    <Pressable
      onPress={() => (np ? act({ action: np.paused ? 'resume' : 'pause' }) : go('first'))}
      disabled={!!busy || !has}
      style={[s.play, !has && s.off]}
      accessibilityRole="button"
      accessibilityLabel={np && !np.paused ? 'Duraklat' : 'Çal'}
    >
      {busy === 'pause' || busy === 'resume' || (waiting && !np) ? (
        <ActivityIndicator color={t.semantic.actionInk} />
      ) : (
        <Ionicons name={np && !np.paused ? 'pause' : 'play'} size={22} color={t.semantic.actionInk} style={np && !np.paused ? undefined : { marginLeft: 3 }} />
      )}
    </Pressable>
  );
  const skipBtn = (
    <Pressable onPress={() => go('next')} disabled={!!busy || !np} style={[s.ctrl, !np && s.off]} hitSlop={6} accessibilityRole="button" accessibilityLabel="Sonraki parça">
      {waiting && np ? <ActivityIndicator size="small" color={t.colors.text} /> : <Ionicons name="play-skip-forward" size={24} color={t.colors.text} />}
    </Pressable>
  );
  const muteBtn = (
    <Pressable onPress={onMute} hitSlop={8} accessibilityRole="button" accessibilityLabel={level > 0 ? 'Bu telefonda sesi kapat' : 'Bu telefonda sesi aç'}>
      <Ionicons name={level === 0 ? 'volume-mute' : level < 0.4 ? 'volume-low' : level < 0.75 ? 'volume-medium' : 'volume-high'} size={20} color={level === 0 ? t.colors.textDim : t.colors.text} />
    </Pressable>
  );
  const progress = (
    <View style={[s.bar, may ? s.barTight : compact && s.barInline]} accessibilityRole="progressbar" accessibilityValue={track ? { min: 0, max: track.seconds, now: Math.floor(pos) } : undefined}>
      <View style={[s.barFill, { width: track ? `${Math.min(100, (pos / track.seconds) * 100)}%` : '0%' }]} />
    </View>
  );
  // For everyone in the room: turned down, whoever talks on a mic is heard over it.
  const inRoom = (
    <>
      <Ionicons name="people" size={20} color={roomLevel === 0 ? t.colors.textDim : t.semantic.actionText} />
      <VolumeSlider value={roomLevel} onChange={setRoomLevel} label="Odadaki herkes için müziğin sesi" />
      <Text style={[s.volumeNote, s.volumeNoteTight]}>Odada</Text>
    </>
  );
  const here = (
    <>
      {muteBtn}
      <VolumeSlider value={level} onChange={setLevel} />
      <Text style={[s.volumeNote, may && s.volumeNoteTight]}>Bu telefonda</Text>
    </>
  );
  // Music someone's mic picks up comes with the voices, out of the music's own slider's reach (owners, 3 Dec 2026).
  const voices = (
    <>
      <Ionicons name={settings.voiceVolume === 0 ? 'mic-off' : 'mic'} size={20} color={settings.voiceVolume === 0 ? t.colors.textDim : t.colors.text} />
      <VolumeSlider value={settings.voiceVolume} onChange={(v) => setSetting('voiceVolume', v)} label="Bu telefonda mikrofonların sesi" />
      <Text style={[s.volumeNote, may && s.volumeNoteTight]}>Mikrofonlar</Text>
    </>
  );
  // The button that opens the volumes says what is silent, so nobody forgets it with the sliders closed: the music on
  // this phone (crossed out, red), or the room's music or the mics (a red dot).
  const silent = level === 0;
  const otherSilent = roomLevel === 0 || settings.voiceVolume === 0;
  const volumesBtn = (
    <Pressable
      onPress={onVolumes}
      style={s.ctrl}
      accessibilityRole="button"
      accessibilityState={{ expanded: volumes }}
      accessibilityLabel={silent ? 'Ses çubukları. Bu telefonda müzik kapalı' : otherSilent ? 'Ses çubukları. Kapalı ses var' : 'Ses çubukları'}
    >
      <View style={[s.volumesIcon, volumes && s.volumesOpen]}>
        <Ionicons name={silent ? 'volume-mute' : 'volume-high'} size={22} color={silent ? t.semantic.danger : volumes ? t.semantic.actionText : t.colors.text} />
        {otherSilent && !silent && <View style={s.silentDot} />}
      </View>
    </Pressable>
  );
  const title = track ? track.title : has ? 'Şu an çalan yok' : 'Müzik yok';

  if (may) {
    return (
      <View style={[s.player, s.playerTight]}>
        <View style={s.npLine}>
          {/* Apart, so a long title gives way and whoever added it stays in sight. */}
          <View style={s.npNames}>
            <Text style={[s.npTitle, s.npTitleTight, !track && s.npIdle]} numberOfLines={1}>
              {title}
              {!!track?.artist && <Text style={s.npSubInline}> · {track.artist}</Text>}
            </Text>
            {!!track?.byName && (
              <Text style={[s.npSubInline, s.npBy]} numberOfLines={1}>
                {' · '}
                {`${track.byName} ekledi`}
              </Text>
            )}
          </View>
          <Text style={s.time}>{track ? `${mmss(pos)} / ${mmss(track.seconds)}` : '0:00'}</Text>
        </View>
        {progress}
        <View style={s.controlsTight}>
          {repeatBtn}
          {prevBtn}
          {playBtn}
          {skipBtn}
          {volumesBtn}
        </View>
        {volumes && (
          <>
            <View style={s.volumeTight}>{inRoom}</View>
            <View style={s.volumeTight}>{here}</View>
            <View style={s.volumeTight}>{voices}</View>
          </>
        )}
      </View>
    );
  }

  // Who only listens. Over the room the sheet stops at the Balkon line: short rows there.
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
          <View style={s.volumeInline}>{here}</View>
        </View>
        <View style={s.volume}>{voices}</View>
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

      <View style={s.volume}>{here}</View>
      <View style={s.volume}>{voices}</View>
    </View>
  );
}

const lengthOf = (seconds: number | null) => {
  if (seconds === null) throw new Error('Parçanın süresi okunamadı.');
  const secs = Math.round(seconds);
  if (!(secs >= TRACK_MIN_SECONDS && secs <= TRACK_MAX_SECONDS)) throw new Error('Parça 5 saniye ile 20 dakika arası olmalı.');
  return secs;
};
const tooBig = (size: number) => {
  if (size > TRACK_MAX_BYTES) throw new Error('Dosya en fazla 20 MB olabilir.');
};

/**
 * A file picked in Dosyalar or shared to the app as a song of mine: checked, kept in the app's own folder (the phone lets
 * the app read it only now) and its length read. Nothing is sent. Throws with the sentence to show.
 */
export async function songOfFile(f: { uri: string; name: string; size?: number | null; mimeType?: string | null }): Promise<MySong> {
  const type = checkTrackFile(f);
  let name: string;
  try {
    name = await keepSong(f.uri, f.name);
  } catch {
    throw new Error('Dosya okunamadı. Başka bir dosya seç.');
  }
  try {
    tooBig(await sizeOf(keptUri(name)));
    const seconds = lengthOf(await probeSeconds(keptUri(name)));
    return { id: `f:${name}`, ...trackName(f.name), seconds, type, src: { kind: 'file', name } };
  } catch (e) {
    await dropSong(name);
    throw e;
  }
}

/** A song of the phone's list as one of mine: a shortcut to it where it is. Nothing is copied or sent. */
async function songOfPhone(song: DeviceSong): Promise<MySong> {
  const type = checkTrackFile({ uri: song.uri, name: song.filename });
  let read: string | null = null;
  for (const uri of songFileUris(song)) {
    const size = await sizeOf(uri).catch(() => null);
    if (size === null) continue;
    tooBig(size);
    read = uri;
    break;
  }
  if (!read) throw new Error('Dosya okunamadı. Başka bir dosya seç.');
  let seconds = song.seconds;
  if (!seconds) {
    // The phone's library doesn't know its length: a player reads it from a copy.
    const copy = await localCopy(read, song.filename);
    try {
      seconds = lengthOf(await probeSeconds(copy.uri));
    } finally {
      await copy.release();
    }
  }
  return { id: `m:${song.id}`, title: song.title, artist: song.artist, seconds, type, src: { kind: 'media', id: song.id, uri: song.uri } };
}

// The phone's own "Müzik ve ses" question shows once per app run when Kütüphanem opens in a room (owners, 21 Dec 2026:
// ask with the phone's window, from the room), so "Telefondan ekle" opens the song list straight away.
let askedSongs = false;

/** Kütüphanem: my songs, picked (several at once) and put on my list; more from the phone; taken out. */
function Library({ feeder, onBack, onAdd }: { feeder: SongFeeder; onBack: () => void; onAdd: (ids: string[]) => void }) {
  const s = useStyles();
  const t = useTheme();
  const { store } = feeder;
  const { library: tracks, list } = useSongs(store);
  // Picked ids in the order they were tapped: that is the order they go on the list.
  const [picked, setPicked] = useState<string[]>([]);
  const [busy, setBusy] = useState(false);
  const [adding, setAdding] = useState<{ done: number; total: number } | null>(null);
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
    store.load().catch(() => on && setUnread(true));
    return () => {
      on = false;
    };
  }, [store, tries]);

  // A song shared to the app meanwhile (iPhone, components/shared-songs): ticked, ready for the list.
  useEffect(() => onLibraryAdded((x) => setPicked((p) => (p.includes(x.id) ? p : [...p, x.id]))), []);

  const onList = new Set(list);
  const all = tracks.length > 0 && picked.length === tracks.length;
  const toggle = (id: string) => setPicked((p) => (p.includes(id) ? p.filter((x) => x !== id) : [...p, id]));
  /** Into the library; answers the song, or throws when it is full. */
  const save = async (song: MySong) => {
    const now = await store.change((x) => withAdded(x, [song]));
    if (!now.library.some((x) => x.id === song.id)) throw new Error('Kütüphanede yer kalmadı');
    return song;
  };

  const addPicked = () => {
    if (picked.length && !busy) onAdd(picked);
  };

  const deleteTracks = (ids: string[]) => {
    showAlert(
      ids.length === 1 ? 'Parça silinsin mi?' : `${ids.length} parça silinsin mi?`,
      'Kütüphanenden ve çalma listenden çıkar. Telefonundaki şarkı silinmez.',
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
              const src = store.song(id)?.src;
              try {
                // An older app's upload leaves the server too.
                if (src?.kind === 'track') await removeTrack(src.id);
                gone.push(id);
              } catch (e) {
                failed = e;
              }
            }
            const files = gone.map((id) => store.song(id)?.src);
            await feeder.forget(gone).catch((e) => (failed ??= e));
            for (const src of files) if (src?.kind === 'file') await dropSong(src.name);
            setPicked((p) => p.filter((x) => !gone.includes(x)));
            setBusy(false);
            if (failed) showAlert('Bazı parçalar silinemedi', message(failed));
          },
        },
      ],
    );
  };

  const addFromPhone = async () => {
    if (adding) return;
    const left = SONGS_MAX - tracks.length;
    if (left <= 0) return showAlert('Kütüphane dolu', `En fazla ${SONGS_MAX} parça olabilir; önce birini sil.`);
    let res: DocumentPicker.DocumentPickerResult;
    try {
      // copyToCacheDirectory off: the picker copied every chosen file on the main thread, and a big or cloud-backed
      // song froze the app until Android called it not responding (Play Console ANR, Dec 2026). Each file is
      // copied off the main thread below (lib/kept-songs), one at a time, after its checks.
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
      setAdding({ done: 0, total: plan.queue.length });
      const r = await runImport(
        plan.queue,
        async ({ file: f }) => {
          const song = await save(await songOfFile(f));
          // Ticked, ready for "Çalma listesine ekle".
          setPicked((p) => [...p, song.id]);
          return song;
        },
        (x) => x.filename,
        (done, total) => setAdding({ done, total }),
      );
      setAdding(null);
      failed.unshift(...r.failed);
    }
    if (failed.length) showAlert('Bazı parçalar eklenmedi', importReport(failed));
  };

  // "Telefondan ekle": the phone's song list on Android; the file picker on iPhone (its music library gives no files).
  const fromPhone = () => {
    if (adding) return;
    if (tracks.length >= SONGS_MAX) return showAlert('Kütüphane dolu', `En fazla ${SONGS_MAX} parça olabilir; önce birini sil.`);
    if (deviceSongsSupported) setDevice(true);
    else void addFromPhone();
  };

  if (device)
    return (
      <DeviceSongs
        lib={tracks}
        room={SONGS_MAX}
        importOne={(x) => songOfPhone(x).then(save)}
        onBack={(added) => {
          setDevice(false);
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
            {tracks.length}/{SONGS_MAX}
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

      <FlatList
        style={s.rows}
        contentContainerStyle={{ paddingBottom: space.sm }}
        showsVerticalScrollIndicator={false}
        data={tracks}
        keyExtractor={(x) => x.id}
        initialNumToRender={12}
        windowSize={7}
        ListHeaderComponent={
          <>
            {!store.loaded && unread && <LoadError text="Kütüphanen okunamadı" onRetry={() => (setUnread(false), setTries((n) => n + 1))} />}
            {!store.loaded && !unread && <ActivityIndicator color={t.semantic.actionText} style={{ marginVertical: space.lg }} />}
            {store.loaded && !tracks.length && (
              <View style={s.empty}>
                <Ionicons name="library-outline" size={30} color={t.colors.textDim} />
                <Text style={s.emptyTitle}>Kütüphanen boş</Text>
                <Text style={s.emptyText}>“Telefondan ekle” ile telefonundaki müzik dosyalarını seç; burada durur, istediğini listeye koyarsın.</Text>
              </View>
            )}
            {store.loaded && Platform.OS === 'ios' && (
              <Text style={s.note}>WhatsApp ya da Dosyalar’daki bir şarkıda Paylaş’a dokunup Similar Club’ı seçersen şarkı doğrudan buraya eklenir.</Text>
            )}
          </>
        }
        renderItem={({ item: x }) => {
          const on = picked.includes(x.id);
          const swipes: SwipeButton[] = busy ? [] : [{ label: 'Sil', icon: 'trash', tone: 'red', onPress: () => deleteTracks([x.id]) }];
          return (
            <SwipeRow trailing={swipes}>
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
              {onList.has(x.id) && <Text style={s.tag}>Listede</Text>}
            </Pressable>
            </SwipeRow>
          );
        }}
        ListFooterComponent={tracks.length > 0 ? <Text style={s.note}>Yalnızca çalma hakkın olan müzikleri ekle. Parça başına en fazla 20 MB ve 20 dakika.</Text> : undefined}
      />

      <View style={s.libBar}>
        <Pressable style={[s.secondary, !!adding && { opacity: 0.7 }]} onPress={fromPhone} disabled={!!adding} accessibilityRole="button">
          {adding ? <ActivityIndicator size="small" color={t.semantic.actionText} /> : <Ionicons name="phone-portrait-outline" size={18} color={t.semantic.actionText} />}
          <Text style={s.secondaryText} numberOfLines={1} adjustsFontSizeToFit minimumFontScale={0.75}>
            {adding ? `Ekleniyor ${adding.done}/${adding.total}` : 'Telefondan ekle'}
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
  // Tight head (who plays): the buttons are 34 high and pressed over 44 (HEAD_SLOP).
  headTight: { flexDirection: 'row', alignItems: 'center', gap: space.sm, marginBottom: 6, minHeight: 34 },
  headFull: { gap: 6 },
  titleTight: { flex: 1, flexDirection: 'row', alignItems: 'baseline', gap: 4 },
  titleTightText: { flexShrink: 1, color: colors.text, fontSize: 15, fontWeight: '800' },
  countTight: { color: colors.textDim, fontSize: 13, fontWeight: '600' },
  addTight: { flexDirection: 'row', alignItems: 'center', gap: 4, height: 34, paddingHorizontal: 10, borderRadius: radius.pill, backgroundColor: semantic.tonal },
  roundBtn: { width: 36, height: 34, borderRadius: radius.pill, alignItems: 'center', justifyContent: 'center', backgroundColor: semantic.tonal },
  roundBtnText: { fontSize: 15 },
  addBtnText: { color: semantic.tonalText, fontSize: 13, fontWeight: '700' },
  search: { flexDirection: 'row', alignItems: 'center', gap: space.sm, paddingHorizontal: space.md, height: 34, borderRadius: radius.pill, backgroundColor: ink(0.06), marginBottom: 6 },
  searchInput: { flex: 1, color: colors.text, fontSize: 14, paddingVertical: 0 },
  rows: { flex: 1 },
  row: { flexDirection: 'row', alignItems: 'center', gap: space.md, paddingVertical: 10, paddingHorizontal: space.sm, borderRadius: radius.md },
  // A song of Çalma listesi: two lines in 44, the whole height pressed.
  song: { flexDirection: 'row', alignItems: 'center', gap: space.md, paddingHorizontal: space.sm, borderRadius: radius.md },
  songMain: { flex: 1, flexDirection: 'row', alignItems: 'center', gap: space.md, minHeight: 44, paddingVertical: 4, borderRadius: radius.sm },
  songTitle: { lineHeight: 19 },
  songSub: { marginTop: 0, lineHeight: 16 },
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
  ctrl: { width: 44, height: 44, alignItems: 'center', justifyContent: 'center' },
  repeatOne: { position: 'absolute', right: 6, top: 6, color: semantic.actionText, fontSize: 10, fontWeight: '800' },
  play: { width: 44, height: 44, borderRadius: 22, alignItems: 'center', justifyContent: 'center', backgroundColor: semantic.action, boxShadow: '0 6px 18px rgba(255,95,162,0.3)' },
  off: { opacity: 0.35 },
  volume: { flexDirection: 'row', alignItems: 'center', gap: space.md, marginTop: space.sm, paddingVertical: space.xs },
  volumeNote: { color: colors.textDim, fontSize: 11 },
  // Compact player (over the room): three short rows.
  playerCompact: { paddingTop: space.sm },
  npSubInline: { color: colors.textDim, fontSize: 12, fontWeight: '400' },
  timesInline: { flexDirection: 'row', alignItems: 'center', gap: space.sm, marginTop: 6 },
  barInline: { flex: 1, marginTop: 0 },
  controlsCompact: { flexDirection: 'row', alignItems: 'center', gap: 2, marginTop: 2 },
  volumeInline: { flex: 1, flexDirection: 'row', alignItems: 'center', gap: space.sm, marginLeft: space.sm },
  // Tight player (who plays): the title with its times, the progress, the controls; the volumes open under them.
  playerTight: { paddingTop: 6 },
  npLine: { flexDirection: 'row', alignItems: 'center', gap: space.sm },
  npNames: { flex: 1, flexDirection: 'row', alignItems: 'baseline' },
  npTitleTight: { flexShrink: 1, fontSize: 14 },
  npBy: { flexShrink: 0, maxWidth: '60%' },
  barTight: { marginTop: 4 },
  controlsTight: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', marginTop: 4 },
  volumesIcon: { width: 36, height: 36, borderRadius: 18, alignItems: 'center', justifyContent: 'center' },
  volumesOpen: { backgroundColor: semantic.tonal },
  silentDot: { position: 'absolute', right: 5, top: 5, width: 8, height: 8, borderRadius: 4, backgroundColor: semantic.danger },
  // The slider is pressed over the whole 44 (volume-slider's hitSlop); the words share a width, so the sliders line up.
  volumeTight: { flexDirection: 'row', alignItems: 'center', gap: space.md, height: 44 },
  volumeNoteTight: { minWidth: 72, marginLeft: 4 },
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
