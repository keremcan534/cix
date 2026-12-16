// Rütbe Emojileri (server/api/rank-emoji.mjs): the 20 in the order they open, which of them my Rütbe opens now and the
// tier each opens at, read without trusting the answer. Pure (no React Native), so it is unit tested; the screens get it
// through lib/live/rank-emoji. The server checks every send (a room's, a message's), so a phone that shows one open by
// mistake still can't send it.
import { RANK_EMOJI } from '@/data/rank';

export type RankEmoji = { id: string; name: string; emoji: string; art: string | null; minTier: number | null; minTierName: string | null; open: boolean };
export type RankEmojiList = { tier: number; status: string; emoji: RankEmoji[] };

const IDS = new Set(RANK_EMOJI.map((e) => e.id));
const ART_URL = /^https?:\/\/[^\s"'<>\\]{1,600}$/;
const TOKEN = /⟦([a-z0-9-]+)⟧/g;

/** Whether `id` is one of the 20 (a sticker id, lib/stickers). */
export const isRankEmojiId = (id: string | null | undefined) => !!id && IDS.has(id);
/** Whether a line carries a Rütbe emoji token: a room drops one a phone sent (only the server's packet draws them). */
export const hasRankEmoji = (text: string) => text.includes('⟦') && [...text.matchAll(TOKEN)].some((m) => IDS.has(m[1]));
/** What a locked one says: the tier it opens at. */
export const lockText = (e: Pick<RankEmoji, 'minTierName'>) => (e.minTierName ? `${e.minTierName} ve üzeri rütbelerde açılır` : 'Şu an hiçbir rütbede açık değil');

/** GET /api/ranks/emoji; null when the answer can't be used (then the tab isn't shown). */
export function parseRankEmoji(raw: unknown): RankEmojiList | null {
  if (!raw || typeof raw !== 'object') return null;
  const r = raw as Record<string, unknown>;
  if (!Array.isArray(r.emoji)) return null;
  const byId = new Map<string, Record<string, unknown>>();
  for (const x of r.emoji.slice(0, 100)) if (x && typeof x === 'object' && typeof (x as { id?: unknown }).id === 'string') byId.set((x as { id: string }).id, x as Record<string, unknown>);
  // The app's order and names; the server's state. One the server didn't list is shown locked.
  const emoji = RANK_EMOJI.map((base): RankEmoji => {
    const x = byId.get(base.id);
    const tier = Number.isInteger(x?.minTier) && (x!.minTier as number) >= 1 && (x!.minTier as number) <= 5 ? (x!.minTier as number) : null;
    const tierName = typeof x?.minTierName === 'string' && x.minTierName.trim() ? x.minTierName.trim().slice(0, 20) : null;
    return {
      ...base,
      art: typeof x?.art === 'string' && ART_URL.test(x.art) ? x.art : null,
      minTier: tier,
      minTierName: tier ? tierName : null,
      open: x?.open === true,
    };
  });
  if (!emoji.some((e) => e.art)) return null;
  const tier = Number.isInteger(r.tier) && (r.tier as number) >= 0 && (r.tier as number) <= 5 ? (r.tier as number) : 0;
  return { tier, status: typeof r.status === 'string' ? r.status.slice(0, 30) : 'rank_required', emoji };
}
