// İlişki in the voice rooms (the owners' relationship spec §21, §22; docs/ILISKI_SISTEMI_PLAN.md, Faz 5).
//
// Çift giriş animasyonu (Lv5): when the second partner comes into a room within Canlı ayarlar' window (30 s) after the
// first, and both want it (İlişki ayarları › Çift giriş animasyonunu oynat), every phone in the room plays it once:
// a server packet `{ type: 'couple', a, b, level }` (live.mjs roomPacket, so no phone can fake it). The same couple in
// the same room waits the cooldown (5 min) before another, so coming and going can't spam it.
// Çift mikrofon bağlantısı (Lv4): which seated people are couples that show the link (both chose "Mikrofon bağlantı
// efektini göster"); the app draws it only when the two sit side by side on one mic row (lib/bond-link). Told only to
// someone in a voice room with both of them, and, as GET /api/relationships/of, to no one either partner blocks or is
// blocked by, nor while either one hides their bonds (the two themselves always see their own).
import { db } from './core.mjs';
import { live } from './live-settings.mjs';
import { participantOf, presenceTracked } from './live.mjs';
import { voiceWhere } from './presence-room.mjs';
import { relHasPrivilege, relRulesOf, sharedPrefs } from './relationship-rules.mjs';

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const shown = new Map(); // `${room}:${bond}` → when it last played

/**
 * A person joined a voice room (live.mjs, LiveKit's participant_joined): their partner came in within the window, so
 * the room plays the couple's entrance (`send`: live.mjs roomPacket). Never fails the webhook. → whether it played.
 */
export async function coupleEntered(room, uid, send) {
  try {
    const r = relRulesOf(live());
    if (r.relEntryOn !== 1 || !UUID.test(uid)) return false;
    const x = (
      await db.query(
        `SELECT x.id, x.a, x.b, x.heart_level, row_to_json(pa) AS a_prefs, row_to_json(pb) AS b_prefs
           FROM relationship_members m JOIN bonds x ON x.id = m.bond_id AND x.status = 'active'
           LEFT JOIN relationship_prefs pa ON pa.user_id = x.a LEFT JOIN relationship_prefs pb ON pb.user_id = x.b
          WHERE m.user_id = $1`,
        [uid],
      )
    ).rows[0];
    if (!x || !relHasPrivilege(x.heart_level, 'REL_ENTRY') || !sharedPrefs(x.a_prefs, x.b_prefs).entryEffect) return false;
    const partner = x.a === uid ? x.b : x.a;
    const here = await db.query('SELECT 1 FROM room_presence WHERE room = $1 AND identity = $2 AND joined_at > now() - make_interval(secs => $3)', [room, partner, r.relEntryWindowSec]);
    if (!here.rowCount) return false;
    const key = `${room}:${x.id}`;
    const last = shown.get(key) ?? 0;
    if (Date.now() - last < r.relEntryCooldownMin * 60_000) return false;
    shown.set(key, Date.now());
    if (shown.size > 5000) for (const [k, t] of shown) if (Date.now() - t > 3_600_000) shown.delete(k);
    await send(room, { type: 'couple', a: x.a, b: x.b, level: x.heart_level });
    return true;
  } catch (e) {
    console.error('couple entry', String(e).slice(0, 200));
    return false;
  }
}

/**
 * The server voice rooms (`oda-…`) each of `ids` is in now: room_presence, and, while no LiveKit webhook has reached
 * this process (live.mjs presenceTracked), LiveKit's own list (presence-room.mjs voiceWhere).
 */
async function roomsNow(ids) {
  const where = new Map(ids.map((id) => [id, new Set()]));
  const r = await db.query("SELECT room, identity FROM room_presence WHERE identity = ANY($1::text[]) AND room LIKE 'oda-%'", [ids]);
  for (const x of r.rows) where.get(x.identity)?.add(x.room);
  if (!presenceTracked()) {
    const map = await voiceWhere();
    for (const id of ids) if (map?.get(id)?.startsWith('oda-')) where.get(id).add(map.get(id));
  }
  return where;
}
/** LiveKit is asked about at most this many rooms per question (the asker just came in, before their webhook). */
const ASK_ROOMS = 3;

/**
 * The couples among `ids` (server ids, at most 30) that show the mic link to `viewer` now: both chose it, Lv4 or more,
 * both in a voice room `viewer` is in too; unless `viewer` is one of the two, neither hides their bonds and there is no
 * block either way between `viewer` and either of them.
 */
export async function micCouples(ids, viewer) {
  const r = relRulesOf(live());
  const list = [...new Set(ids.filter((id) => UUID.test(id)))].slice(0, 30);
  if (r.relMicLinkOn !== 1 || list.length < 2 || !UUID.test(viewer ?? '')) return [];
  const q = await db.query(
    `SELECT x.a, x.b, x.heart_level, row_to_json(pa) AS a_prefs, row_to_json(pb) AS b_prefs
       FROM bonds x JOIN relationship_members m ON m.bond_id = x.id AND m.user_id = x.a
       JOIN users ua ON ua.id = x.a JOIN users ub ON ub.id = x.b
       LEFT JOIN relationship_prefs pa ON pa.user_id = x.a LEFT JOIN relationship_prefs pb ON pb.user_id = x.b
      WHERE x.status = 'active' AND x.a = ANY($1::uuid[]) AND x.b = ANY($1::uuid[])
        AND ($2::uuid IN (x.a, x.b) OR (NOT ua.bonds_hidden AND NOT ub.bonds_hidden
          AND NOT EXISTS (SELECT 1 FROM blocks k WHERE (k.blocker = $2::uuid AND k.blocked IN (x.a, x.b)) OR (k.blocked = $2::uuid AND k.blocker IN (x.a, x.b)))))`,
    [list, viewer],
  );
  const shown = q.rows.filter((x) => relHasPrivilege(x.heart_level, 'REL_MIC_LINK') && sharedPrefs(x.a_prefs, x.b_prefs).micEffect);
  if (!shown.length) return [];
  // Only for someone in the room with the two of them: room_presence, or LiveKit itself when the viewer's own webhook
  // hasn't come yet (their phone asks as soon as it sees the seats).
  const where = await roomsNow([...new Set([viewer, ...shown.flatMap((x) => [x.a, x.b])])]);
  const asked = new Map();
  const viewerIn = (room) => {
    if (where.get(viewer).has(room)) return true;
    if (!asked.has(room)) asked.set(room, asked.size < ASK_ROOMS ? participantOf(room, viewer).then(Boolean, () => false) : false);
    return asked.get(room);
  };
  const out = [];
  for (const x of shown) {
    for (const room of where.get(x.a)) {
      if (where.get(x.b).has(room) && (await viewerIn(room))) {
        out.push({ a: x.a, b: x.b, level: x.heart_level });
        break;
      }
    }
  }
  return out;
}
