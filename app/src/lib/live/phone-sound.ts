// Telefon sesi (owners, 26 Dec 2026: "telefonda çalıyorsam odaya gitsin"; docs/TELEFON_SESI.md): what other apps play on
// the phone (YouTube…) goes to the room in my mic's track. This is the order of it: the server allows it and
// takes the room's place for it (server/api/dj-live.mjs), the phone asks the user, the voice engine moves the mic's track
// to music quality (lib/livekit-engine), and whichever of them ends it ends the rest. The phone's own parts are given
// from outside (lib/phone-sound), so Node tests can run it.
//
// Duraklat (owners, 1 Jan 2027: the phone's question each time confuses people, and no app can keep its answer): pausing
// keeps only the phone's permission. Nothing of the phone goes to the room, the room's place is given back (another may
// play music meanwhile), and going on asks the server again but not the phone. Leaving the mic or the room ends it all.
import { useSyncExternalStore } from 'react';

import type { DjMode } from '@/lib/audio-engine';
import type { DjState, DjStop } from '@/lib/live/dj-live';

import type { PhoneSoundEnd, PhoneSoundStart, PhoneSoundTexts } from '../../../modules/similar-phone-sound';

export type PhoneSoundDeps = {
  /** The server's yes and the quality to send at; throws its refusal. Off: gives the place back. */
  ask(room: string, on: boolean): Promise<{ kbps: number }>;
  phone: {
    start(texts: PhoneSoundTexts): Promise<PhoneSoundStart>;
    stop(): void;
    set(volume: number, voice: boolean): void;
    /** The words of its notification, changed while it runs. */
    say(title: string, text: string): void;
    onEnd(listener: (why: PhoneSoundEnd) => void): void;
  };
  engine: { set(mode: DjMode | null): void; state(): DjState; onState(listener: () => void): void };
  /** The room I am in now (null: none): I may have left it while Android asked. */
  here(): string | null;
  /** I am on a mic there. */
  seated(): boolean;
  /** Either of the two may have changed: looked at while paused, when the engine has nothing of it to end. */
  onPlace(listener: () => void): void;
  /** My mic off: "Sesim de gitsin" was off, so nobody expects to hear me when the sound ends. */
  micOff(): void;
};

/** How it went: "seat" when I am on no mic any more, "mixer" while DJ modu is on, "busy" while one is starting. */
export type PhoneSoundResult = PhoneSoundStart | 'seat' | 'mixer' | 'busy';
/**
 * `paused`: Android's permission is held, nothing is sent (never together with `on`);
 * `volume`: the slider, 0–1; `voice`: my voice goes along; `ended`: why it ended by itself last time (null: I stopped
 * it); `micOff`: my mic was turned off with it.
 */
export type PhoneSoundState = { on: boolean; paused: boolean; starting: boolean; volume: number; voice: boolean; ended: PhoneSoundEnd | DjStop | null; micOff: boolean };

/** Loud enough to be heard, low enough to talk over. */
const FIRST_VOLUME = 0.8;
/** After my mic was turned off for me: the voice stays held back until the track has really stopped. */
export const VOICE_BACK_MS = 1500;
/** The ear hears loudness, not amplitude: half way on the slider sounds about half as loud (as the room's music). */
export const gainOf = (volume: number) => volume ** 2;

export function createPhoneSound(d: PhoneSoundDeps) {
  let state: PhoneSoundState = { on: false, paused: false, starting: false, volume: FIRST_VOLUME, voice: true, ended: null, micOff: false };
  let room: string | null = null;
  let words: PhoneSoundTexts | null = null;
  /** The place given back last: going on waits for it, or the two would reach the server the wrong way round. */
  let given: Promise<unknown> = Promise.resolve();
  let voiceBack: ReturnType<typeof setTimeout> | undefined;
  const listeners = new Set<() => void>();
  const put = (next: Partial<PhoneSoundState>) => {
    state = { ...state, ...next };
    listeners.forEach((l) => l());
  };
  const giveBack = (from: string) => void (given = d.ask(from, false).catch(() => {}));
  const tell = () => d.phone.set(state.paused ? 0 : gainOf(state.volume), state.voice);
  /** Android's part ends, and with it the permission. */
  const close = (ended: PhoneSoundState['ended']) => {
    const silent = !state.voice;
    room = null;
    if (silent) d.micOff();
    d.phone.stop();
    put({ on: false, paused: false, voice: true, micOff: silent, ended });
    if (!silent) return;
    clearTimeout(voiceBack);
    voiceBack = setTimeout(tell, VOICE_BACK_MS);
  };

  // The engine left it (I left the mic or the room, the server, my own stop): the phone's part ends with it.
  d.engine.onState(() => {
    const e = d.engine.state();
    if (state.paused && e.on && !e.phone) {
      // DJ modu on over the pause: the mixer is heard at once, even where "Sesim de gitsin" was off.
      room = null;
      put({ paused: false, voice: true, ended: null });
      tell();
      d.phone.stop();
    } else if (state.on && !(e.on && e.phone)) close(state.ended ?? e.stopped);
  });
  d.onPlace(() => {
    if (!state.paused) return;
    if (d.here() !== room) close('room');
    else if (!d.seated()) close('seat');
  });
  // Android or the notification's button ended it: the engine and the room hear of it.
  d.phone.onEnd((why) => {
    if (state.paused) return close(why);
    if (!state.on) return;
    const from = room;
    put({ ended: why });
    d.engine.set(null);
    if (from) giveBack(from);
  });

  /** On again after a pause, without Android's question. Throws the server's refusal; it stays paused then. */
  const resume = async (): Promise<PhoneSoundResult> => {
    if (state.starting) return 'busy';
    const to = room;
    if (!state.paused || !to) return 'refused';
    put({ starting: true });
    try {
      await given;
      const { kbps } = await d.ask(to, true);
      // Ended while the server was asked.
      if (!state.paused || room !== to) {
        giveBack(to);
        return 'refused';
      }
      d.engine.set({ kbps, phone: true });
      const e = d.engine.state();
      if (!e.on || !e.phone) {
        giveBack(to);
        return 'seat';
      }
      put({ on: true, paused: false });
      tell();
      if (words) d.phone.say(words.title, words.text);
      return 'on';
    } finally {
      put({ starting: false });
    }
  };

  return {
    state: () => state,
    subscribe(l: () => void) {
      listeners.add(l);
      return () => void listeners.delete(l);
    },
    /** Throws the server's refusal (its text is for the user). */
    async start(inRoom: string, texts: PhoneSoundTexts): Promise<PhoneSoundResult> {
      if (state.starting) return 'busy';
      if (state.paused) return resume();
      const now = d.engine.state();
      if (now.on) return now.phone ? 'on' : 'mixer';
      put({ starting: true, ended: null, voice: true, micOff: false });
      clearTimeout(voiceBack);
      try {
        const { kbps } = await d.ask(inRoom, true);
        tell();
        const r = await d.phone.start(texts);
        if (r !== 'on') {
          giveBack(inRoom);
          return r;
        }
        if (d.here() === inRoom) d.engine.set({ kbps, phone: true });
        // The engine starts it only while I am on a mic in the room (I may have left it while Android asked).
        const e = d.engine.state();
        if (!e.on || !e.phone) {
          d.phone.stop();
          giveBack(inRoom);
          return 'seat';
        }
        room = inRoom;
        words = texts;
        put({ on: true });
        return 'on';
      } finally {
        put({ starting: false });
      }
    },
    /** Android's permission stays; nothing goes to the room and its place is free. */
    pause() {
      if (!state.on || !room) return;
      put({ on: false, paused: true, ended: null });
      tell();
      d.engine.set(null);
      giveBack(room);
      if (words) d.phone.say(words.pausedTitle, words.pausedText);
    },
    resume,
    stop() {
      if (state.paused) return close(null);
      const from = room;
      if (!state.on) return;
      d.engine.set(null);
      if (from) giveBack(from);
    },
    setVolume(volume: number) {
      put({ volume: Math.min(1, Math.max(0, volume)) });
      if (state.on || state.paused) tell();
    },
    /** "Sesim de gitsin": off, only the phone's sound goes; the mic's track stays open for it. */
    setVoice(voice: boolean) {
      if (!state.on && !state.paused) return;
      put({ voice });
      tell();
    },
  };
}
export type PhoneSound = ReturnType<typeof createPhoneSound>;
export const usePhoneSoundState = (p: PhoneSound) => useSyncExternalStore(p.subscribe, p.state, p.state);

/** What to say when it didn't start; null when there is nothing to say (the user said no, or it is on). */
export const START_TEXT: Record<PhoneSoundResult, string | null> = {
  on: null,
  busy: null,
  refused: null,
  mic: 'Mikrofon izni kapalı. Telefonun ayarlarından Similar Club’a mikrofon izni ver, sonra yeniden dene.',
  seat: 'Mikrofondan inmişsin ya da ses bağlantısı kopmuş. Mikrofona çıkıp yeniden dene.',
  mixer: 'DJ modu açık. Önce onu kapat.',
  error: 'Telefon buna izin vermedi. Yeniden dene.',
};
const SYSTEM_IPHONE = 'Telefon sesi kapandı: iPhone durdurdu. Yeniden açabilirsin.';
const END_TEXT: Record<PhoneSoundEnd | DjStop, string> = {
  user: 'Telefon sesi kapandı.',
  system: 'Telefon sesi kapandı: telefon kilitlendi ya da Android durdurdu. Yeniden açabilirsin.',
  error: 'Telefon sesi kesildi. Yeniden açabilirsin.',
  seat: 'Mikrofondan indiğin için telefon sesi kapandı.',
  server: 'Telefon sesi kapandı: üst yetkili biri müzik başlattı ya da yetkin değişti.',
  room: 'Odadan çıktığın için telefon sesi kapandı.',
};
/** What the room says to me when it has ended, by itself or by me. */
export const endText = (s: PhoneSoundState, iphone = false) => {
  const why = iphone && s.ended === 'system' ? SYSTEM_IPHONE : END_TEXT[s.ended ?? 'user'];
  return s.micOff ? [why, 'Mikrofonun da kapandı.'] : [why];
};

/** The page's words: the same page on both phones, only what the phone itself asks and shows differs. */
export const STEPS = {
  android: [
    'Başlat’a bas, Android’in sorusunu onayla.',
    'YouTube gibi bir uygulamada müziği aç. Oda arkada açık kalır.',
    'Ara verirken Duraklat’a bas: devam edince Android yeniden sormaz. Bitince Durdur.',
  ],
  ios: [
    'Başlat’a bas, iPhone’un sorusunu onayla.',
    'YouTube gibi bir uygulamada müziği aç. Oda arkada açık kalır.',
    'Ara verirken Duraklat’a bas: devam edince iPhone yeniden sormaz. Bitince Durdur.',
  ],
};
export const NOTES = {
  android: [
    'Telefonda çalan başka videolar ve sesler de odaya gider.',
    'Mikrofonunu kapatırsan müzik de durur.',
    'Chrome gibi bazı uygulamalar sesini vermez; onlarda odaya ses gitmez.',
    'Kulaklık takarsan ses odaya daha temiz gider.',
  ],
  ios: [
    'Telefonda çalan başka videolar ve sesler de odaya gider.',
    'Mikrofonunu kapatırsan müzik de durur.',
    'Bazı uygulamalar sesini vermez; onlarda odaya ses gitmez.',
    'Kulaklık takarsan ses odaya daha temiz gider.',
  ],
};

/** Above Başlat: what the phone is about to ask, told before it asks. */
export const ASK = {
  android: 'Şimdi Android bir izin soracak. Şifre ve mesajlardan söz eder; bu Android’in hazır yazısıdır. Biz yalnızca telefonunda çalan sesi alırız, ekranını görmeyiz ve kaydetmeyiz.',
  ios: 'Şimdi iPhone ekran paylaşma izni soracak. Biz yalnızca telefonunda çalan sesi alırız, ekranını görmeyiz ve kaydetmeyiz.',
};

/** Below this nothing is heard: no app plays, or it doesn't give its sound. */
const SILENT = 0.001;
/** Quiet moments between two songs aren't "no sound" yet. */
export const QUIET_MS = 5_000;
/** Follows the level read each second: true once the phone has been silent for QUIET_MS. */
export function quietWatch(start: number) {
  let heard = start;
  return (level: number, now: number) => {
    if (level > SILENT) heard = now;
    return now - heard >= QUIET_MS;
  };
}
