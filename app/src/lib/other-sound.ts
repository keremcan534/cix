// Something I listen to beside the room: a voice message, here or in WhatsApp. The room goes quiet on this phone and my mic
// stops for as long as it plays, then both are back as they were (owners, 30 Dec 2026: "play'e bassak odayı sessize alsa,
// dinleme bitince odanın sesini açsa"; until then a message couldn't be played in a room at all). Nobody leaves the room or
// their mic for it, and a mic or a room sound I had turned off stays off (lib/room-session audioFocus).
//  - Our own voice messages and voice intros: useHushRoom, on both phones.
//  - Another app's, on Android: modules/similar-room-service OtherSounds. An iPhone says nothing about them.
import { useEffect } from 'react';

import { audioFocus } from '@/lib/room-session';
import { watchOtherSounds } from '../../modules/similar-room-service';

let seq = 0;

/** While `playing`, the room is quiet. Also over when the player leaves the screen. */
export function useHushRoom(playing: boolean) {
  useEffect(() => {
    if (!playing) return;
    const who = String(++seq);
    audioFocus(true, who);
    return () => audioFocus(false, who);
  }, [playing]);
}

/** Another app's short sounds, watched only while a room is open (lib/voice-setup). */
export function watchSounds() {
  let stopWatch: (() => void) | undefined;
  return {
    start() {
      stopWatch ??= watchOtherSounds((on) => audioFocus(on));
    },
    stop() {
      stopWatch?.();
      stopWatch = undefined;
      audioFocus(false);
    },
  };
}
