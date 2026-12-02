// What the Sahne dancers hear from the mics: the loudness of the room's voice tracks, read natively by
// @livekit/react-native (its multiband processor, 25 times a second) only while someone dances (lib/live/beat). The
// sound itself never leaves the voice connection. The web build has no such reader: the dancers keep their own time.
import { NativeEventEmitter, NativeModules, Platform } from 'react-native';

import { addBeatSource, reportLoudness } from '@/lib/live/beat';

export type BeatTrack = { id: string; pc: number };
type Reader = {
  createMultibandVolumeProcessor(o: { bands: number; minFrequency: number; maxFrequency: number; updateInterval: number }, pc: number, track: string): string;
  deleteMultibandVolumeProcessor(tag: string, pc: number, track: string): unknown;
};
/** At most this many mics are listened to at once. */
const MAX_TRACKS = 4;

/** `tracks`: the live voice tracks now (read when a dance starts). Returns its removal. */
export function listenToVoices(tracks: () => BeatTrack[]): () => void {
  const reader = NativeModules.LivekitReactNativeModule as Reader | undefined;
  if (Platform.OS === 'web' || !reader?.createMultibandVolumeProcessor) return () => {};
  return addBeatSource(() => {
    const open = new Map<string, BeatTrack>();
    const sub = new NativeEventEmitter(NativeModules.LivekitReactNativeModule).addListener('LK_MULTIBAND_PROCESSED', (e: { id?: string; magnitudes?: number[] }) => {
      if (!e?.id || !open.has(e.id) || !Array.isArray(e.magnitudes) || !e.magnitudes.length) return;
      reportLoudness(e.id, e.magnitudes.reduce((a, b) => a + b, 0) / e.magnitudes.length);
    });
    for (const t of tracks().slice(0, MAX_TRACKS)) {
      try {
        open.set(reader.createMultibandVolumeProcessor({ bands: 4, minFrequency: 60, maxFrequency: 3_000, updateInterval: 40 }, t.pc, t.id), t);
      } catch {
        // That track just ended.
      }
    }
    return () => {
      sub.remove();
      for (const [tag, t] of open) {
        try {
          reader.deleteMultibandVolumeProcessor(tag, t.pc, t.id);
        } catch {
          // It ended with its track.
        }
      }
    };
  });
}
