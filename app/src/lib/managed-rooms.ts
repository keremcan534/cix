// The rooms I'm an admin or the Süper Yönetici of (owners, 17 Dec 2026), from the server's GET /api/rooms/managed
// (server/api/rooms.mjs), listed in Odalarım › Katıl also while they rest with nobody in. One tap on a resting one
// opens it as the owner's room (title, cover, settings, level) via POST /api/rooms/open and goes in. Pure: parsed
// defensively, so a malformed or older answer lists nothing instead of crashing.

export type ManagedRoom = {
  id: string;
  title: string;
  ownerId: string;
  ownerName: string;
  ownerAvatar: string | null;
  /** My role in the room. */
  mine: 'super' | 'admin';
  /** Resting (closed for lack of staff): its staff can open it. */
  paused: boolean;
  listeners: number;
  /** I may open it now (only true while it rests). */
  canOpen: boolean;
  /** The server's sentence for why I can't open it (a resting room only). */
  why: string | null;
};

const str = (v: unknown) => (typeof v === 'string' ? v : '');
const num = (v: unknown) => (typeof v === 'number' && Number.isFinite(v) && v > 0 ? Math.floor(v) : 0);

function row(v: unknown): ManagedRoom | null {
  if (!v || typeof v !== 'object') return null;
  const r = v as Record<string, unknown>;
  const owner = (r.owner && typeof r.owner === 'object' ? r.owner : {}) as Record<string, unknown>;
  const id = str(r.id);
  if (!id || r.closed === true) return null;
  const paused = r.paused === true;
  return {
    id,
    title: str(r.title).trim() || 'Oda',
    ownerId: str(owner.id),
    ownerName: str(owner.name).trim() || 'Oda sahibi',
    ownerAvatar: typeof owner.avatarUrl === 'string' && owner.avatarUrl ? owner.avatarUrl : null,
    mine: r.mine === 'super' ? 'super' : 'admin',
    paused,
    listeners: paused ? 0 : num(r.listeners),
    canOpen: paused && r.canOpen === true,
    why: paused && typeof r.why === 'string' && r.why.trim() ? r.why.trim() : null,
  };
}

/** The server's answer as a list (anything malformed is left out; nothing usable: an empty list). */
export function parseManaged(raw: unknown): ManagedRoom[] {
  const rooms = raw && typeof raw === 'object' ? (raw as { rooms?: unknown }).rooms : null;
  if (!Array.isArray(rooms)) return [];
  const seen = new Set<string>();
  return rooms.map(row).filter((r): r is ManagedRoom => !!r && !seen.has(r.id) && !!seen.add(r.id));
}
