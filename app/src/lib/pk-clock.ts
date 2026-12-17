// The PK's clocks (components/room/pk): the countdown, the time left and the invite's answer time, as text, and the
// hook that keeps them moving. The text changes once a second, so a clock draws once a second, and only the small
// component that shows it: a clock held by the Takım PK arena drew the whole arena and every seat on it twice a
// second for the whole PK (audit, Dec 2026).
import { useEffect, useState } from 'react';

import type { PkSession } from '@/lib/pk';

/** How often a clock looks at the time; it draws only when its text changed. */
export const CLOCK_TICK_MS = 500;

export const mmss = (ms: number) => {
  const s = Math.max(0, Math.ceil(ms / 1000));
  const h = Math.floor(s / 3600);
  const m = Math.floor((s % 3600) / 60);
  return `${h ? `${h}:` : ''}${String(m).padStart(h ? 2 : 1, '0')}:${String(s % 60).padStart(2, '0')}`;
};
export const PK_STATUS_LABEL: Record<PkSession['status'], string> = { invite: 'Davet bekleniyor', prep: 'Hazırlanıyor', active: 'Aktif', done: 'Tamamlandı', cancelled: 'İptal edildi' };
/** Whether the PK's clock still moves. */
export const pkTicking = (pk: Pick<PkSession, 'status'>) => pk.status !== 'done' && pk.status !== 'cancelled';
/**
 * Dec 2026 (owner): a PK's result is shown only in its room, to whoever was in it while the PK ran. `watched`: the
 * PKs this visit to the room saw before their end (live-room keeps it; leaving the room drops it), so someone who
 * left before the end, or comes in after it, gets no result screen and no "bitti" line. No SimilarClub Sistem
 * message either (server: system-notices.mjs).
 */
export const endedPkFor = <T extends Pick<PkSession, 'id' | 'status'>>(last: T | null | undefined, watched: ReadonlySet<string>): T | null =>
  last && !pkTicking(last) && watched.has(last.id) ? last : null;

/** Timer text; at 0:00 the client waits for the server's result instead of deciding anything itself. */
export function clockText(pk: Pick<PkSession, 'status' | 'inviteExpiresAt' | 'startAt' | 'endAt'>, now: number) {
  if (pk.status === 'invite') return `📨 ${mmss((pk.inviteExpiresAt ?? now) - now)}`;
  if (pk.status === 'prep') return `⏳ ${mmss((pk.startAt ?? now) - now)}`;
  if (pk.status === 'active') return (pk.endAt ?? now) - now > 0 ? `⏱ ${mmss((pk.endAt ?? now) - now)}` : 'Sonuç bekleniyor…';
  return PK_STATUS_LABEL[pk.status];
}
/** The clock without its emoji, for the stopwatch pills. */
export function plainClock(pk: Pick<PkSession, 'status' | 'inviteExpiresAt' | 'startAt' | 'endAt'>, now: number) {
  if (pk.status === 'invite') return mmss((pk.inviteExpiresAt ?? now) - now);
  if (pk.status === 'prep') return `Başlıyor ${mmss((pk.startAt ?? now) - now)}`;
  if (pk.status === 'active') return (pk.endAt ?? now) - now > 0 ? mmss((pk.endAt ?? now) - now) : 'Sonuç bekleniyor…';
  return PK_STATUS_LABEL[pk.status];
}
/** Normal PK's header pill: the countdown before it starts, the time left, then a short "result coming". */
export function pillClock(pk: Pick<PkSession, 'status' | 'startAt' | 'endAt'>, now: number) {
  if (pk.status === 'prep') return `⏳ ${mmss((pk.startAt ?? now) - now)}`;
  if (pk.status === 'active') return (pk.endAt ?? now) - now > 0 ? mmss((pk.endAt ?? now) - now) : 'Sonuç…';
  return PK_STATUS_LABEL[pk.status];
}

/**
 * The time to draw `value`'s clock at, while `live`: it moves only when `format`'s text moves (once a second), so the
 * component using it draws once a second, not at every look. `format` is a function kept outside the component.
 */
export function useClockNow<T>(format: (value: T, now: number) => string, value: T, live: boolean): number {
  const [now, setNow] = useState(Date.now);
  useEffect(() => {
    if (!live) return;
    // What this draw shows. The state is set only for another text: setting it to an equal value still runs the
    // component once more in React, every look.
    let last = format(value, now);
    const look = () => {
      const t = Date.now();
      const text = format(value, t);
      if (text === last) return;
      last = text;
      setNow(t);
    };
    // A new value is looked at at once.
    look();
    const timer = setInterval(look, CLOCK_TICK_MS);
    return () => clearInterval(timer);
    // `now` is what this draw shows and is set from here: a new one isn't a new clock.
  }, [format, value, live]); // eslint-disable-line react-hooks/exhaustive-deps
  return now;
}
