// Telefon sesi on this phone: lib/live/phone-sound with the real server, the Android module and the voice engine.
import { createPhoneSound, usePhoneSoundState } from '@/lib/live/phone-sound';
import { djLiveSet, djState, onDjState } from '@/lib/live/dj-live';
import { getSession, setDjMode, setMicWant } from '@/lib/room-session';

import { onPhoneSoundEnd, setPhoneSound, startPhoneSound, stopPhoneSound } from '../../modules/similar-phone-sound';

export const phoneSound = createPhoneSound({
  ask: (room, on) => djLiveSet(room, on, true),
  phone: { start: startPhoneSound, stop: stopPhoneSound, set: setPhoneSound, onEnd: (l) => void onPhoneSoundEnd(l) },
  engine: { set: setDjMode, state: djState, onState: (l) => void onDjState(l) },
  here: () => getSession().session?.roomId ?? null,
  micOff: () => setMicWant(false),
});
export const usePhoneSound = () => usePhoneSoundState(phoneSound);
