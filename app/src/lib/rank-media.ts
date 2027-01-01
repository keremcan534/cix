// Rütbe görselleri as the server answers them (server/api/rank-media.mjs, room-decor.mjs): the animated profile photo,
// a room's animated cover and the Rütbe's own room background. Pure: read defensively (a malformed answer is "none",
// never a crash), so tests run without a phone. lib/live/rank-media talks to the server.

import type { RankStatus } from '@/lib/rank-core';

const STATUSES: RankStatus[] = ['available', 'off', 'rank_required', 'expired', 'quota_exhausted', 'suspended', 'disabled', 'soon'];
const obj = (v: unknown): Record<string, unknown> | null => (v && typeof v === 'object' && !Array.isArray(v) ? (v as Record<string, unknown>) : null);
const int = (v: unknown, d: number) => (typeof v === 'number' && Number.isSafeInteger(v) && v > 0 ? v : d);

/** A moving picture's address the server sent, or null (none, or not an address). */
export const movingFace = (v: unknown): string | null => (typeof v === 'string' && /^https?:\/\/\S+$/.test(v) ? v : null);

/** A right as these screens need it: its state and from which tier it opens. */
export type MediaRight = { status: RankStatus; available: boolean; active: boolean; requiredRank: number | null; requiredRankName: string | null; /** It comes with the room's level, not the Rütbe. */ byLevel?: boolean };
export function parseMediaRight(v: unknown): MediaRight {
  const x = obj(v) ?? {};
  const status = STATUSES.includes(x.status as RankStatus) ? (x.status as RankStatus) : 'soon';
  return {
    status,
    available: x.available === true,
    active: x.active === true,
    requiredRank: typeof x.requiredRank === 'number' && x.requiredRank >= 1 && x.requiredRank <= 5 ? x.requiredRank : null,
    requiredRankName: typeof x.requiredRankName === 'string' ? x.requiredRankName : null,
    ...(x.byLevel === true && { byLevel: true }),
  };
}

/** The limits of what is made from a video (seconds, kilobytes, pixels): what the settings tell the person. */
export type MediaLimits = { maxSeconds: number; maxKb: number; maxPx: number };
export const parseLimits = (v: unknown): MediaLimits => {
  const x = obj(v) ?? {};
  return { maxSeconds: int(x.maxSeconds, 5), maxKb: int(x.maxKb, 3072), maxPx: int(x.maxPx, 512) };
};

/** My animated photo: the right, the picture kept (null: none) and whether others see it now. */
export type AnimatedAvatar = { right: MediaRight; url: string | null; shown: boolean; limits: MediaLimits };
export function parseAnimatedAvatar(v: unknown): AnimatedAvatar | null {
  const x = obj(v);
  if (!x || !obj(x.right)) return null;
  const url = movingFace(x.url);
  return { right: parseMediaRight(x.right), url, shown: !!url && x.shown === true, limits: parseLimits(x.limits) };
}

/**
 * What a locked right says (§6): from which tier it opens, that the Rütbe ended or is suspended, or that it isn't open
 * yet. `tierName`: the tier's name as the app knows it (null: the server's).
 */
export function lockText(r: MediaRight, tierName: string | null): string {
  const name = tierName ?? r.requiredRankName;
  switch (r.status) {
    case 'expired':
      return 'Rütbenin süresi bitti; yenileyince yine açılır.';
    case 'suspended':
      return 'Rütbe ayrıcalıkların geçici olarak durduruldu.';
    case 'disabled':
      return 'Şu an geçici olarak kullanılamıyor.';
    case 'soon':
      return 'Yakında.';
    case 'off':
      return 'Kapalı; Rütbe Ayrıcalıklarım’dan açabilirsin.';
    case 'quota_exhausted':
      return 'Rütbenin hakkı dolu.';
    default:
      return name ? `${name} ve üzeri rütbelerde açılır.` : 'Şu an hiçbir rütbede açık değil.';
  }
}

/** A short video or GIF the phone may send: its type from what the picker said or the file's ending. */
export function sourceType(uri: string, mimeType?: string | null): 'video/mp4' | 'video/quicktime' | 'video/webm' | 'image/gif' | null {
  const m = (mimeType ?? '').toLowerCase();
  if (m === 'video/mp4' || m === 'video/quicktime' || m === 'video/webm' || m === 'image/gif') return m;
  const ext = uri.split('?')[0].split('.').pop()?.toLowerCase() ?? '';
  return ({ mp4: 'video/mp4', m4v: 'video/mp4', mov: 'video/quicktime', qt: 'video/quicktime', webm: 'video/webm', gif: 'image/gif' } as const)[ext] ?? null;
}
