// Seviye düşüşü notices for the Bildirimler list, from my own drops (server/api/levels-admin.mjs GET /api/levels/drops:
// VIP, Cömertlik, Yankı going down after days without activity). Pure, so the node tests check it; lib/live/level-drops
// reads them.

export type LevelDrop = { system: 'vip' | 'wealth' | 'charm'; from: number; to: number; idleDays: number; at: number };
export type LevelDropNotice = { kind: 'system'; icon: 'trending-down'; title: string; body: string; href: string };

/** How far back the first read on a phone looks (a reinstall doesn't bring back months of drops). */
export const FIRST_LOOK_MS = 7 * 86_400_000;

const SYSTEMS = ['vip', 'wealth', 'charm'] as const;
const int = (v: unknown) => (typeof v === 'number' && Number.isInteger(v) && v >= 0 ? v : null);

/** The server's list as drops; anything malformed is left out. */
export function parseDrops(raw: unknown): LevelDrop[] {
  if (!Array.isArray(raw)) return [];
  const out: LevelDrop[] = [];
  for (const x of raw) {
    if (!x || typeof x !== 'object') continue;
    const r = x as Record<string, unknown>;
    const system = SYSTEMS.find((s) => s === r.system);
    const from = int(r.from);
    const to = int(r.to);
    const at = typeof r.at === 'string' ? Date.parse(r.at) : NaN;
    if (!system || from === null || to === null || !Number.isFinite(at)) continue;
    out.push({ system, from, to, idleDays: int(r.idleDays) ?? 0, at });
  }
  return out;
}

/** The notice of one drop, in the words of the server's push (levels-admin.mjs DROP_TEXT). */
export function dropNotice(d: LevelDrop): LevelDropNotice {
  const idle = d.idleDays > 0 ? `${d.idleDays} gündür ` : '';
  if (d.system === 'vip')
    return { kind: 'system', icon: 'trending-down', title: 'VIP seviyen düştü', body: `VIP ${d.from} → VIP ${d.to}: ${idle}jeton yüklemedin. Yükleme yaptıkça puanın yeniden artar.`, href: '/vip' };
  if (d.system === 'wealth')
    return { kind: 'system', icon: 'trending-down', title: 'Cömertlik seviyen düştü', body: `Lv.${d.from} → Lv.${d.to}: ${idle}harcama yapmadın. Harcadıkça puanın yeniden artar.`, href: '/seviye' };
  return { kind: 'system', icon: 'trending-down', title: 'Yankı seviyen düştü', body: `Lv.${d.from} → Lv.${d.to}: ${idle}hediye almadın. Hediye aldıkça puanın yeniden artar.`, href: '/seviye?tab=charm' };
}

/**
 * The drops not told yet, oldest first (the newest ends on top of the list), and the new mark. `seen` is the newest
 * drop time already told (ms), or null on the first read on this phone: then only the last FIRST_LOOK_MS.
 */
export function dropNotices(drops: LevelDrop[], seen: number | null, now = Date.now()): { notices: LevelDropNotice[]; mark: number } {
  const after = seen ?? now - FIRST_LOOK_MS;
  const fresh = drops.filter((d) => d.at > after).sort((a, b) => a.at - b.at);
  const mark = Math.max(seen ?? 0, ...drops.map((d) => d.at), seen === null ? now - FIRST_LOOK_MS : 0);
  return { notices: fresh.map(dropNotice), mark };
}
