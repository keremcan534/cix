// Whether this phone shows Dans Pisti shrunk (its level bar alone, the room's own backdrop), in every room. Kept on
// this phone like the chat's size (lib/room-chat-size).
import AsyncStorage from '@react-native-async-storage/async-storage';
import { useSyncExternalStore } from 'react';

const KEY = 'similarclub:danceSmall:v1';
let small = false;
const listeners = new Set<() => void>();
const tell = (v: boolean) => {
  small = v;
  listeners.forEach((l) => l());
};
AsyncStorage.getItem(KEY)
  .then((raw) => raw === '1' && tell(true))
  .catch(() => {});

export function setDanceSmall(v: boolean) {
  tell(v);
  AsyncStorage.setItem(KEY, v ? '1' : '0').catch(() => {});
}
export const useDanceSmall = () =>
  useSyncExternalStore(
    (l) => {
      listeners.add(l);
      return () => void listeners.delete(l);
    },
    () => small,
    () => false,
  );
