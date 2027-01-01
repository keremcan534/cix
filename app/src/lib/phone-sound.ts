// Telefon sesi on this phone: lib/live/phone-sound with the real server, the Android module and the voice engine.
import { createPhoneSound, usePhoneSoundState } from '@/lib/live/phone-sound';
import { djLiveSet, djState, onDjState } from '@/lib/live/dj-live';
import { getSession, setDjMode, setMicWant, watchSession } from '@/lib/room-session';

import { onPhoneSoundEnd, sayPhoneSound, setPhoneSound, startPhoneSound, stopPhoneSound } from '../../modules/similar-phone-sound';

export const phoneSound = createPhoneSound({
  ask: (room, on) => djLiveSet(room, on, true),
  phone: { start: startPhoneSound, stop: stopPhoneSound, set: setPhoneSound, say: sayPhoneSound, onEnd: (l) => void onPhoneSoundEnd(l) },
  engine: { set: setDjMode, state: djState, onState: (l) => void onDjState(l) },
  here: () => getSession().session?.roomId ?? null,
  seated: () => getSession().session?.seated === true,
  onPlace: (l) => void watchSession(l),
  micOff: () => setMicWant(false),
});
export const usePhoneSound = () => usePhoneSoundState(phoneSound);
