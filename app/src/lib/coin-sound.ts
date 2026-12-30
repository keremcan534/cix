// The coin top-up's cash sound (owners, 16 Dec 2026: "jeton yüklenince para sesi"): assets/sounds/kasa.wav, made in
// code (scripts/make-coin-sound.mjs, docs/VARLIK_KAYNAKLARI.md). The server's top-up notice (server/api/
// topup-notice.mjs, category 'topup', and a Coins Bank's sale, 'coins_bank') rings with it: closed, the push plays it
// on the "Jeton yükleme" channel (lib/push); open, the app plays it here, once, whichever comes first of the live line's
// news (lib/live/sync) and the push shown in the app (lib/push, silent there). One top-up never rings twice: the two
// arrive within a second or two of each other, and a second within COIN_SOUND_GAP_MS (lib/coin-notice) is skipped. Mixed with the room's
// voices like the game sounds (lib/audio-mode). A nicety: a phone that can't play it never breaks anything.
import { createAudioPlayer, type AudioPlayer } from 'expo-audio';

import { UNWATCHED, mixWithVoices } from '@/lib/audio-mode';
import { coinSoundDue } from '@/lib/coin-notice';

export { isCoinNotice } from '@/lib/coin-notice';

let last = 0;
let player: AudioPlayer | null = null;
/** Plays the cash sound unless it just rang. Returns whether it rang. */
export function playCoinSound(now = Date.now()): boolean {
  if (!coinSoundDue(now, last)) return false;
  last = now;
  try {
    mixWithVoices();
    player ??= createAudioPlayer(require('../../assets/sounds/kasa.wav'), UNWATCHED);
    player.volume = 0.8;
    void player.seekTo(0).catch(() => {});
    player.play();
  } catch {
    // No sound on this phone: the notice is there all the same.
  }
  return true;
}
