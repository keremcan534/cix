// Live mode (lib/live): a server room's Katkı sıralaması (GET /api/rooms/contrib, server/api/room-contrib.mjs). Read
// when the list opens or its tab or period changes, again shortly after a gift lands in the room, and every 20
// seconds while it stays open. Each list's last answer is kept for the run, so going back to a tab shows it at once
// while it is read again; nothing is saved on the phone. The room's top bar shows today's Cömertlik top three from
// the same list (useRoomTop), read less often since every phone in the room reads it.
import { useEffect, useRef, useState } from 'react';

import * as api from '@/lib/api';
import type { ReadCell } from '@/lib/cell';
import { rememberUser, toLocal } from '@/lib/live';
import { oneSoon, roomGiftDelay } from '@/lib/live/pace';
import { everyWhileActive } from '@/lib/live/while-active';
import type { ContribPeriod, ContribRow, ContribSide, MyPlace } from '@/lib/room-contrib';

export type LiveContrib = { rows: ContribRow[]; me: MyPlace };

const EVERY_MS = 20_000;
/** After a gift: the server has written it by then. */
const AFTER_GIFT_MS = 900;
/** The room's top bar: read every minute, and after gifts at most once in this long (everyone in the room reads it). */
const TOP_EVERY_MS = 60_000;
/** A failed top-three read is tried again after this (then twice and three times as long). */
const RETRY_MS = 5_000;
const TOP_GAP_MS = 10_000;
const kept = new Map<string, LiveContrib>();
const keep = (key: string, r: api.RoomContribBody) => {
  r.rows.forEach((x) => rememberUser(x.user));
  kept.set(key, { rows: r.rows.map((x) => ({ uid: toLocal(x.user.id), score: x.score, rank: x.rank })), me: r.me });
};
/** What the room's top bar shows of an answer: the first three and how they look. */
const topLook = (r: api.RoomContribBody) => JSON.stringify(r.rows.filter((x) => x.rank <= 3).map((x) => [x.user.id, x.user.name, x.user.avatarUrl]));

/**
 * The list for `roomId` while `enabled` (the sheet is open). `board` is null until the first answer; `failed` only
 * when there is nothing to show (an older answer stays on screen when a later read fails). `gifts` changes when a
 * gift lands in the room (the room's gift log, components/room/live-room): listened to here, so a gift draws the
 * list when it is read again, not the room.
 */
export function useRoomContrib(roomId: string, side: ContribSide, period: ContribPeriod, enabled: boolean, gifts?: ReadCell<unknown>) {
  const key = `${roomId}:${side}:${period}`;
  const [, setSeen] = useState(0);
  const [failedKey, setFailedKey] = useState<string | null>(null);
  const [round, setRound] = useState(0);
  useEffect(() => {
    if (!enabled) return;
    let on = true;
    const load = () =>
      api.roomContrib(roomId, side, period).then(
        (r) => {
          if (!on) return;
          keep(key, r);
          setFailedKey(null);
          setSeen((n) => n + 1);
        },
        () => on && setFailedKey(key),
      );
    void load();
    const stop = everyWhileActive(() => void load(), EVERY_MS);
    return () => {
      on = false;
      stop();
    };
  }, [roomId, side, period, enabled, key, round]);
  // A gift landed while the list is open: read it again a moment after the last one.
  useEffect(() => {
    if (!enabled || !gifts) return;
    let t: ReturnType<typeof setTimeout> | undefined;
    const off = gifts.sub(() => {
      clearTimeout(t);
      t = setTimeout(() => setRound((n) => n + 1), AFTER_GIFT_MS);
    });
    return () => {
      off();
      clearTimeout(t);
    };
  }, [gifts, enabled]);
  const board = kept.get(key) ?? null;
  return { board, failed: !board && failedKey === key, retry: () => setRound((n) => n + 1) };
}

/**
 * The three at the top of a server room's Cömertlik today, for the room's top bar (local ids, first place first): the
 * board's own list, so every phone shows the same three whenever it came in, not only the gifts it saw. Read when
 * the room opens, every minute, and again after a gift lands (`gifts` changes), at most once in TOP_GAP_MS however
 * many land. The room is drawn again only when the three (or how they look) changed: most reads change nothing there.
 */
export function useRoomTop(roomId: string, enabled: boolean, gifts?: ReadCell<unknown>): string[] {
  const key = `${roomId}:sent:day`;
  const [, setSeen] = useState(0);
  const lastRead = useRef(0);
  const shown = useRef<string | null>(null);
  // A read after gifts, without drawing the room to start it.
  const reload = useRef(() => {});
  useEffect(() => {
    if (!enabled) return;
    let on = true;
    let again: ReturnType<typeof setTimeout> | undefined;
    const load = (tries = 0) => {
      lastRead.current = Date.now();
      api.roomContrib(roomId, 'sent', 'day').then(
        (r) => {
          if (!on) return;
          keep(key, r);
          const look = topLook(r);
          if (look === shown.current) return;
          shown.current = look;
          setSeen((n) => n + 1);
        },
        // A failed read (a phone just in, a slow start) is tried again soon, not only at the next minute (güncelleme 6:
        // "the ranking doesn't show for new accounts").
        () => {
          if (on && tries < 3) again = setTimeout(() => load(tries + 1), RETRY_MS * (tries + 1));
        },
      );
    };
    load();
    reload.current = () => {
      clearTimeout(again);
      load();
    };
    const stop = everyWhileActive(() => load(), TOP_EVERY_MS);
    return () => {
      on = false;
      stop();
      clearTimeout(again);
      reload.current = () => {};
    };
  }, [roomId, enabled, key]);
  // A new gift sets one read, at the end of the gap at the latest (lib/live/pace roomGiftDelay); more gifts join it and
  // never push it further, so a steady stream of gifts still gets read. Dropped when the room changes (read anyway).
  useEffect(() => {
    if (!enabled || !gifts) return;
    const soon = oneSoon(() => reload.current());
    const off = gifts.sub(() => soon.ask(roomGiftDelay(Date.now(), lastRead.current, AFTER_GIFT_MS, TOP_GAP_MS, Math.random())));
    return () => {
      off();
      soon.stop();
    };
  }, [roomId, gifts, enabled]);
  return enabled ? topOf(kept.get(key)) : [];
}

/** The first three places of a list (fewer while fewer gave). */
export const topOf = (board: LiveContrib | undefined, n = 3) => (board?.rows ?? []).filter((r) => r.rank <= n).map((r) => r.uid);
