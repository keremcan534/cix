// Rütbe Emojileri (RANK_PREMIUM_EMOJI; the owners' Rütbe şartnamesi §14): 20 animated emoji the team drew
// (tools/rank-art.py, kept in ./art/rank-emoji and sent by this server, art.mjs), a Rütbe's own tab in the emoji panel.
// They open in order: a tier opens the first N of the 20, N its quota in the matrix (3 / 6 / 10 / 15 / all; staff change
// it in the panel), so a higher tier always has what the lower one has and more.
//
// Every send is checked here, never on the phone:
//   - a room (phone-to-phone chat never reaches this server): the phone asks POST /api/rooms/rank-emoji, which checks
//     and tells the room itself (LiveKit SendData with no sending participant, as a paid gift); a newer app draws a rank
//     emoji only from that packet and drops one a phone sent;
//   - a private message, the family's and the agency's chat: the line's text carries the sticker token (⟦id⟧, app
//     lib/stickers) and is refused (403 rank_required, …) before it is stored when the sender may not send that emoji.
// The right ends with the Rütbe (rank-privileges.mjs reads it against now() on every send).
//
// Older apps: they have no Rütbe tab. GET /api/catalog?emoji=1 lists the 20 as a taken-off pack (`off`, an admin's
// pack as they read it), so an app with the server's emoji list (Yönetim › Emojiler) draws one that reaches it in a
// message from its picture's address, and offers it nowhere; an app older than that shows the token's text.
//
//   GET  /api/ranks/emoji                         → { tier, status, quota, emoji: [{ id, name, emoji, art, minTier, minTierName, open }] }
//   POST /api/rooms/rank-emoji { room, id, seat? } → { ok: true }   (seat: over the sender's mic, else a chat line)
import { FX_PATH } from './fx.mjs';
import { RANK_EMOJI } from './rank-catalog.mjs';
import { HttpError, auth, db, limit, ownUrl, readJson } from './core.mjs';
import { ROOM, liveKitRoom, roomBanned } from './gifts.mjs';
import { roomPacket } from './live.mjs';
import { privilegeOf, rankTierOf, ruleFor, tierName } from './rank-privileges.mjs';
import { PRIVILEGE, TIERS } from './rank-privilege-rules.mjs';
import { assertMay } from './sanctions.mjs';

/** The 20, in the order they open (rank-catalog.mjs, plain data the app's test compares with its copy). */
export { RANK_EMOJI };
const INDEX = new Map(RANK_EMOJI.map((e, i) => [e.id, i]));
export const isRankEmoji = (id) => typeof id === 'string' && INDEX.has(id);
/** The pack's id in the emoji catalog (never one of Yönetim › Emojiler's: theirs are the app's ids and ep<n>). */
export const RANK_PACK = 'rutbe';
const KEY = 'RANK_PREMIUM_EMOJI';

/** Where phones load the picture of `id`: this server's own address (core.mjs ownUrl), else the path. */
export const rankEmojiArt = (id) => `${ownUrl()}${FX_PATH}art/rank-emoji/${id}.webp`;

/** The lowest tier whose quota (the matrix now) reaches the emoji at `index` (0-based); null: no tier opens it. */
function minTierAt(rule, index) {
  if (!rule.enabled) return null;
  for (let t = 1; t <= TIERS; t++) {
    const x = rule.tiers[t - 1];
    if (x?.on && (x.quota === null || x.quota > index)) return t;
  }
  return null;
}

/** The ids of the rank emoji in a line's text (its ⟦id⟧ tokens), each once. */
export function rankEmojiIn(text) {
  if (typeof text !== 'string' || !text.includes('⟦')) return [];
  return [...new Set([...text.matchAll(/⟦([a-z0-9-]+)⟧/g)].map((m) => m[1]).filter(isRankEmoji))];
}

/**
 * Whether `uid` may send each of `ids` now: their Rütbe right is active and every one is within the first `quota` of
 * the 20. A refusal says what to do (the tier it opens at, or renew, or the right's state).
 */
export async function checkRankEmoji(q, uid, ids) {
  if (!ids.length) return;
  const v = await privilegeOf(q, uid, KEY);
  const worst = ids.reduce((m, id) => Math.max(m, INDEX.get(id)), 0);
  const e = RANK_EMOJI[worst];
  const need = minTierAt(ruleFor(PRIVILEGE.get(KEY)), worst);
  const lockedForThem = v.active && v.quota !== null && worst >= v.quota;
  if (v.status === 'soon') throw Object.assign(new HttpError(403, 'Rütbe Emojileri henüz açılmadı'), { extra: { code: 'privilege_soon' } });
  if (v.status === 'disabled') throw Object.assign(new HttpError(403, 'Rütbe Emojileri geçici olarak kullanılamıyor'), { extra: { code: 'privilege_disabled' } });
  if (v.status === 'suspended') throw Object.assign(new HttpError(403, 'Rütbe ayrıcalıkların geçici olarak durduruldu; destek ekibine yazabilirsin'), { extra: { code: 'rank_suspended' } });
  if (v.status === 'expired' && !lockedForThem)
    throw Object.assign(new HttpError(403, `Rütbenin süresi bitti; ${e.name} emojisi için rütbeni yenile`), { extra: { code: 'rank_expired', requiredRank: need } });
  if (!v.active || lockedForThem) {
    const msg = need ? `${e.name} emojisi ${tierName(need)} ve üzeri rütbelerde açılır` : `${e.name} emojisi şu an hiçbir rütbede açık değil`;
    throw Object.assign(new HttpError(403, msg), { extra: { code: 'rank_required', requiredRank: need, emoji: e.id } });
  }
}

/** The check for a chat line that may carry rank emoji (messages, family and agency chat). */
export const assertRankEmojiText = (q, uid, text) => checkRankEmoji(q, uid, rankEmojiIn(text));

/**
 * GET /api/catalog?emoji=1's extra pack: the 20 as an admin's taken-off pack, so an older app with the server's emoji
 * list draws one it is sent (emoji.mjs emojiCatalog) and offers it nowhere. Only with an address phones can load.
 */
export function rankEmojiPack() {
  if (!ownUrl()) return null;
  return {
    id: RANK_PACK,
    name: 'Rütbe Emojileri',
    price: 0,
    minVip: 0,
    off: true,
    custom: true,
    stickers: RANK_EMOJI.map((e) => ({ id: e.id, name: e.name, emoji: e.emoji, art: { url: rankEmojiArt(e.id), kind: 'image' }, custom: true })),
  };
}

export const rankEmojiRoutes = {
  async 'GET /api/ranks/emoji'(req) {
    const u = await auth(req);
    const v = await privilegeOf(db, u.id, KEY);
    const rule = ruleFor(PRIVILEGE.get(KEY));
    const tier = v.active ? await rankTierOf(db, u.id) : 0;
    return {
      tier,
      status: v.status,
      quota: v.quota,
      emoji: RANK_EMOJI.map((e, i) => {
        const minTier = minTierAt(rule, i);
        return { ...e, art: rankEmojiArt(e.id), minTier, minTierName: tierName(minTier), open: v.active && (v.quota === null || i < v.quota) };
      }),
    };
  },

  async 'POST /api/rooms/rank-emoji'(req) {
    const u = await auth(req);
    const b = await readJson(req);
    const raw = b.room === undefined || b.room === null ? '' : String(b.room);
    const room = ROOM.test(raw) ? liveKitRoom(raw) : null;
    if (!room) throw new HttpError(400, 'Rütbe emojisi yalnızca bir odada gönderilir');
    if (!isRankEmoji(b.id)) throw new HttpError(400, 'Bu emoji bulunamadı');
    if (b.seat !== undefined && typeof b.seat !== 'boolean') throw new HttpError(400, 'Geçersiz istek');
    limit(`rank-emoji:${u.id}`, 20, 'Çok sık emoji gönderiyorsun, biraz bekle');
    const id = room.slice(4);
    const open = await db.query('SELECT 1 FROM rooms WHERE id = $1 AND closed_at IS NULL', [id]);
    if (!open.rowCount) throw new HttpError(404, 'Oda kapalı');
    if (await roomBanned(db, id, u.id)) throw new HttpError(403, 'Bu odadan çıkarıldığın için buraya emoji gönderemezsin');
    // A mute on the room's chat stops a chat line; over one's own mic it is a reaction, as a free emoji is.
    if (!b.seat) await assertMay(u, 'room_text', id);
    await checkRankEmoji(db, u.id, [b.id]);
    roomPacket(room, { type: 'rankEmoji', id: b.id, from: u.id, seat: b.seat === true });
    return { ok: true };
  },
};
