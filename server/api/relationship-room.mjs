// İlişki in the voice rooms (the owners' relationship spec §21, §22; docs/ILISKI_SISTEMI_PLAN.md, Faz 5).
//
// Çift giriş animasyonu (Lv5): when the second partner comes into a room within Canlı ayarlar' window (30 s) after the
// first, and both want it (İlişki ayarları › Çift giriş animasyonunu oynat), every phone in the room plays it once:
// a server packet `{ type: 'couple', a, b, level }` (live.mjs roomPacket, so no phone can fake it). The same couple in
// the same room waits the cooldown (5 min) before another, so coming and going can't spam it.
// Çift mikrofon bağlantısı (Lv4): which seated people are couples that show the link (both chose "Mikrofon bağlantı
// efektini göster"); the app draws it only when the two sit side by side on one mic row (lib/bond-link).
import { db } from './core.mjs';
import { live } from './live-settings.mjs';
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

/** The couples among `ids` (server ids, at most 30) that show the mic link now: both chose it, Lv4 or more. */
export async function micCouples(ids) {
  const r = relRulesOf(live());
  const list = [...new Set(ids.filter((id) => UUID.test(id)))].slice(0, 30);
  if (r.relMicLinkOn !== 1 || list.length < 2) return [];
  const q = await db.query(
    `SELECT x.a, x.b, x.heart_level, row_to_json(pa) AS a_prefs, row_to_json(pb) AS b_prefs
       FROM bonds x JOIN relationship_members m ON m.bond_id = x.id AND m.user_id = x.a
       LEFT JOIN relationship_prefs pa ON pa.user_id = x.a LEFT JOIN relationship_prefs pb ON pb.user_id = x.b
      WHERE x.status = 'active' AND x.a = ANY($1::uuid[]) AND x.b = ANY($1::uuid[])`,
    [list],
  );
  return q.rows.filter((x) => relHasPrivilege(x.heart_level, 'REL_MIC_LINK') && sharedPrefs(x.a_prefs, x.b_prefs).micEffect).map((x) => ({ a: x.a, b: x.b, level: x.heart_level }));
}
