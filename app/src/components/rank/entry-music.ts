// Oda giriş müziği (the owners' Rütbe şartnamesi §25; server/api/rank-catalog.mjs ENTRY_MUSICS): the five short tunes
// made for the app (scripts/make-entry-music.mjs, no licence needed), played once, soft, mixed with the room's voices
// (they never take the audio focus or duck anyone). The room decides whether it plays (live-room: sound effects on,
// the room's entry effects at "Hepsi", once in a while per person); this only plays it.
import { createAudioPlayer } from 'expo-audio';

import { mixWithVoices } from '@/lib/audio-mode';

const FILES: Record<string, number> = {
  zafer: require('../../../assets/sounds/rutbe-giris-zafer.wav'),
  kristal: require('../../../assets/sounds/rutbe-giris-kristal.wav'),
  saray: require('../../../assets/sounds/rutbe-giris-saray.wav'),
  yildiz: require('../../../assets/sounds/rutbe-giris-yildiz.wav'),
  davul: require('../../../assets/sounds/rutbe-giris-davul.wav'),
};

/** Plays tune `key` once at `volume` (0–1); an unknown key or a player that fails is silence. */
export function playEntryMusic(key: string, volume = 0.5) {
  const src = FILES[key];
  if (!src || volume <= 0) return;
  try {
    mixWithVoices();
    const p = createAudioPlayer(src);
    p.volume = Math.min(1, Math.max(0, volume));
    p.play();
    // The tunes are under 4 seconds; the player goes after them.
    setTimeout(() => {
      try {
        p.remove();
      } catch {
        // already gone
      }
    }, 6_000);
  } catch {
    // no sound on this phone now
  }
}
