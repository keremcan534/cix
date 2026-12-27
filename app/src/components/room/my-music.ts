// My songs in the room I am in: makes the room's feeder (lib/live/song-feeder) and tells it of the room's music. In the
// room itself (components/room/live-room), not in the music window: the list goes on with the window closed.
import AsyncStorage from '@react-native-async-storage/async-storage';
import { useEffect, useMemo, useSyncExternalStore } from 'react';

import { myServerId } from '@/lib/live';
import { myMusic, roomMusicAction, roomMusicGet, type RoomMusic } from '@/lib/live/music';
import { songStore } from '@/lib/live/my-songs';
import { sendSong } from '@/lib/live/send-song';
import { SongFeeder, type FeederView } from '@/lib/live/song-feeder';
import { serverNow } from '@/lib/sanction-time';

/** `room`: the server room's id where I may play music; null: nothing is made. */
export function useSongFeeder(room: string | null, music: RoomMusic | null): SongFeeder | null {
  const me = myServerId();
  const feeder = useMemo(() => {
    if (!room || !me) return null;
    const key = `similarclub:songCopies:v1:${me}`;
    return new SongFeeder({
      me,
      room,
      store: songStore(me),
      now: serverNow,
      read: () => roomMusicGet(room).then((r) => r.music),
      act: (body) => roomMusicAction(room, body),
      tracks: myMusic,
      send: (song, now) => sendSong(room, song, now),
      recall: () => AsyncStorage.getItem(key),
      remember: (v) => void AsyncStorage.setItem(key, v).catch(() => {}),
      after: (ms, fn) => {
        const t = setTimeout(fn, ms);
        return () => clearTimeout(t);
      },
    });
  }, [room, me]);
  useEffect(() => {
    feeder?.open();
    return () => feeder?.close();
  }, [feeder]);
  useEffect(() => feeder?.hear(music), [feeder, music]);
  return feeder;
}

const IDLE: FeederView = { preparing: null, bad: {} };
const never = () => () => {};
export const useFeederView = (f: SongFeeder | null) => useSyncExternalStore(f?.subscribe ?? never, f?.get ?? (() => IDLE), f?.get ?? (() => IDLE));
