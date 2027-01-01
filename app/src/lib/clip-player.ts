import { createAudioPlayer } from 'expo-audio';
import { useEffect, useMemo, useSyncExternalStore } from 'react';

import { newClip } from '@/lib/clip-core';
import { dropPlayer } from '@/lib/drop-player';

/**
 * A clip's player and its status, the player made at the first `clip.open()` (lib/clip-core) and let go with the line.
 * `known`: how long it is, is known without its file; otherwise the file is loaded at once to show it.
 */
export function useClip(url: string, known: boolean) {
  const clip = useMemo(() => newClip(() => createAudioPlayer({ uri: url }), dropPlayer), [url]);
  const status = useSyncExternalStore(clip.subscribe, clip.status, clip.status);
  useEffect(() => {
    if (!known) clip.open();
    return () => clip.close();
  }, [clip, known]);
  return { clip, status };
}
