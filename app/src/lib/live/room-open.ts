// "Odanı aç" below the Cömertlik level the server asks (owners, 5 Dec 2026: Lv.10, Canlı ayarlar › Odalar ›
// room_open_min_wealth). The server says so twice: GET /api/rooms/open-check before the form, and a 403 with code
// room_wealth from POST /api/rooms. Both carry the level asked (need), mine (have) and my Cömertlik points against
// the points that level asks; the app never writes the level itself. Someone staff let open a room (Oda açma izni),
// staff and someone who owned a room before get ok: true / no refusal, so they never see the window.

/** What the window shows: the level asked, mine, and my points toward it (null when the server didn't send them). */
export type RoomWealthNeed = { need: number; have: number; points: number | null; needPoints: number | null };

const count = (v: unknown) => (typeof v === 'number' && Number.isFinite(v) && v >= 0 ? Math.floor(v) : null);

/** The shortfall in a server answer (open-check's body or a refusal's data), else null. */
export function wealthNeedOf(data: unknown): RoomWealthNeed | null {
  if (!data || typeof data !== 'object') return null;
  const d = data as Record<string, unknown>;
  if (d.code !== 'room_wealth') return null;
  const need = count(d.need);
  if (!need) return null;
  return { need, have: count(d.have) ?? 0, points: count(d.points), needPoints: count(d.needPoints) };
}

/** The Cömertlik refusal of POST /api/rooms (an ApiError: status 403, data.code room_wealth), else null. */
export function roomWealthRefusal(e: unknown): RoomWealthNeed | null {
  if (!e || typeof e !== 'object') return null;
  const { status, data } = e as { status?: unknown; data?: unknown };
  return status === 403 ? wealthNeedOf(data) : null;
}

/** 0–1 toward the level asked: by points when both are known, else by levels. */
export function wealthProgress(n: RoomWealthNeed): number {
  const share = n.points !== null && n.needPoints ? n.points / n.needPoints : n.have / n.need;
  return Math.max(0, Math.min(1, share));
}

/** Plain Turkish for the window. */
export function wealthNeedText(n: RoomWealthNeed) {
  return {
    title: `Oda açmak için Cömertlik Lv.${n.need}`,
    body: `Cömertlik ${n.need}. seviyeye ulaştığında kendi odanı açabilirsin. Jeton harcadıkça Cömertlik puanın birikir.`,
    now: `Şu an Lv.${n.have}`,
    points: n.points !== null && n.needPoints ? `${n.points.toLocaleString('tr-TR')} / ${n.needPoints.toLocaleString('tr-TR')} puan` : null,
  };
}
