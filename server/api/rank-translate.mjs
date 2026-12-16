// Oda ve aile mesaj çevirisi (the owners' Rütbe şartnamesi §24, §30; decision 6, 29 Nov 2026: Google Cloud
// Translation with a daily ceiling; docs/RUTBE_MOTORU.md "Faz 8"): a Kont and above taps "Çevir" under a room message,
// or on a family chat line, and reads it in Turkish; the original stays. Each place is its own Rütbe right with its own
// daily quota (RANK_ROOM_TRANSLATION, RANK_FAMILY_TRANSLATION: Kont 50, Markiz 150, Dük 500, panel-set; it turns at
// 00:00 Istanbul); each translation uses one, once per operation id; one that fails or comes from the cache uses none.
// The use is taken before the provider is asked (so two at once never pass the quota) and given back when it fails;
// an operation id is one translation: sent again with a text the cache doesn't have, it is refused (op_conflict).
// All translations of a day together (room and family) stop at the room right's `dailyChars` (panel), so the
// provider's bill has one ceiling.
// Room chat goes phone to phone, so its text comes from the phone that shows it; a family line is on the server, so the
// phone sends only its id and the server reads it (a line of my own family, not deleted, words: text or announcement).
// What is sent to the provider is only that text (no name, no id), and the cache keeps it 30 days. Without
// GOOGLE_TRANSLATE_KEY both rights stay "Yakında" (rank-privileges.mjs readiness) and the app shows no "Çevir"; once
// the owners add the key, the next deploy opens both by itself.
//   POST /api/translate { text, place: 'room', opId }          → { text, from, cached, remaining }
//   POST /api/translate { messageId, place: 'family', opId }   → { text, from, cached, remaining }
import crypto from 'node:crypto';

import { HttpError, auth, db, env, limit, readJson, tx } from './core.mjs';
import { OP_ID, PRIVILEGE } from './rank-privilege-rules.mjs';
import { TODAY, consumePrivilegeQuota, refundPrivilegeQuota, registerReadiness, ruleFor, validatePrivilegeAccess } from './rank-privileges.mjs';

const KEY = 'RANK_ROOM_TRANSLATION';
const FAMILY_KEY = 'RANK_FAMILY_TRANSLATION';
const MAX_CHARS = 500;
const TARGET = 'tr';
const URL_ = () => env.GOOGLE_TRANSLATE_URL || 'https://translation.googleapis.com/language/translate/v2';
const TIMEOUT_MS = 8_000;
const err = (status, message, code) => Object.assign(new HttpError(status, message), { extra: { code } });

/** Built only while the provider's key is set. */
export const translationReady = () => !!env.GOOGLE_TRANSLATE_KEY;
registerReadiness(KEY, translationReady);
registerReadiness(FAMILY_KEY, translationReady);

const hashOf = (text) => crypto.createHash('sha256').update(`${TARGET}\n${text}`).digest('hex');
// One ceiling for both places: the room right's (the family right has none of its own).
const dailyChars = () => Number(ruleFor(PRIVILEGE.get(KEY)).params?.dailyChars ?? 200_000);

/** A family chat line's words for `uid`: a line of their own family, not deleted, with words; else a 4xx. */
async function familyText(uid, raw) {
  if (typeof raw !== 'string' || !/^\d{1,18}$/.test(raw)) throw new HttpError(400, 'Geçersiz mesaj');
  const m = (
    await db.query(
      `SELECT m.body, m.kind, m.deleted_at FROM family_messages m JOIN family_members fm ON fm.family_id = m.family_id AND fm.user_id = $2 WHERE m.id = $1`,
      [raw, uid],
    )
  ).rows[0];
  if (!m) throw new HttpError(404, 'Bu mesaj ailende yok');
  if (m.deleted_at || !['text', 'announcement'].includes(m.kind) || !String(m.body ?? '').trim()) throw new HttpError(400, 'Bu mesaj çevrilemez');
  return String(m.body).trim();
}

/** The provider's answer for `text`, or a 502 that uses nothing. */
async function provider(text) {
  const ac = new AbortController();
  const t = setTimeout(() => ac.abort(), TIMEOUT_MS);
  try {
    const r = await fetch(`${URL_()}?key=${encodeURIComponent(env.GOOGLE_TRANSLATE_KEY)}`, {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({ q: text, target: TARGET, format: 'text' }),
      signal: ac.signal,
    });
    if (!r.ok) throw new Error(`status ${r.status}`);
    const j = await r.json();
    const x = j?.data?.translations?.[0];
    if (typeof x?.translatedText !== 'string' || !x.translatedText.trim()) throw new Error('empty answer');
    return { text: x.translatedText.slice(0, 2_000), from: typeof x.detectedSourceLanguage === 'string' ? x.detectedSourceLanguage.slice(0, 12) : null };
  } catch (e) {
    console.error('translate', String(e?.message ?? e).slice(0, 200));
    throw err(502, 'Çeviri şu an yapılamadı; hakkın kullanılmadı, biraz sonra yeniden dene', 'translate_failed');
  } finally {
    clearTimeout(t);
  }
}

let prunedAt = 0;
function prune() {
  if (Date.now() - prunedAt < 3_600_000) return;
  prunedAt = Date.now();
  db.query("DELETE FROM translation_cache WHERE created_at < now() - interval '30 days'").catch((e) => console.error('translate prune', e.message));
  db.query("DELETE FROM translation_daily WHERE day < to_char(now() - interval '40 days', 'YYYY-MM-DD')").catch(() => {});
}

export const rankTranslateRoutes = {
  async 'POST /api/translate'(req) {
    const me = await auth(req);
    limit(`translate:${me.id}`, 30, 'Çok hızlı çeviri istedin, biraz bekle');
    const b = await readJson(req);
    if (b.place !== 'room' && b.place !== 'family') throw new HttpError(400, 'Bu mesaj çevrilemez');
    if (typeof b.opId !== 'string' || !OP_ID.test(b.opId)) throw new HttpError(400, 'Geçersiz işlem kimliği');
    const key = b.place === 'family' ? FAMILY_KEY : KEY;
    // Their right now (built, their tier, not suspended, quota left), before anything is read or paid for; for a family
    // line first of all, so someone without it learns that, not whether a line exists.
    let v = b.place === 'family' ? await validatePrivilegeAccess(db, me.id, key) : null;
    const text = b.place === 'family' ? await familyText(me.id, b.messageId) : typeof b.text === 'string' ? b.text.trim() : '';
    if (!text || text.length > MAX_CHARS) throw new HttpError(400, `Çevrilecek metin 1–${MAX_CHARS} karakter olmalı`);
    v ??= await validatePrivilegeAccess(db, me.id, key);
    prune();
    const hash = hashOf(text);
    const hit = (await db.query('SELECT translated, source FROM translation_cache WHERE hash = $1', [hash])).rows[0];
    // A cached translation uses no quota (§24).
    if (hit) return { text: hit.translated, from: hit.source, cached: true, remaining: v.remainingQuota };
    // The use first, before anything is paid for: requests at once can't all pass the quota they each saw. An id used
    // before is one translation already made (its text would be in the cache) or given back: never a free provider call.
    const used = await tx((c) => consumePrivilegeQuota(c, me.id, key, b.opId));
    if (used.replay) throw err(409, "Bu çeviri isteği zaten kullanıldı; Çevir'e yeniden dokun", 'op_conflict');
    // Only a translation that came back keeps its use.
    const refund = () => tx((c) => refundPrivilegeQuota(c, me.id, b.opId)).catch((e) => console.error('translate refund', String(e?.message ?? e).slice(0, 200)));
    let out;
    try {
      // The day's ceiling for everyone together, claimed before the provider is asked (given back if it fails).
      const claimed = await db.query(
        `INSERT INTO translation_daily (day, chars) VALUES (${TODAY}, $1)
         ON CONFLICT (day) DO UPDATE SET chars = translation_daily.chars + $1 WHERE translation_daily.chars + $1 <= $2
         RETURNING chars`,
        [text.length, dailyChars()],
      );
      if (!claimed.rowCount || Number(claimed.rows[0].chars) > dailyChars()) throw err(503, 'Bugünkü çeviri sınırı doldu; yarın yeniden açılır', 'translate_daily_limit');
      try {
        out = await provider(text);
      } catch (e) {
        await db.query(`UPDATE translation_daily SET chars = greatest(0, chars - $1) WHERE day = ${TODAY}`, [text.length]).catch(() => {});
        throw e;
      }
    } catch (e) {
      await refund();
      throw e;
    }
    await db.query('INSERT INTO translation_cache (hash, source, translated) VALUES ($1, $2, $3) ON CONFLICT (hash) DO NOTHING', [hash, out.from, out.text]);
    return { text: out.text, from: out.from, cached: false, remaining: used.remaining ?? null };
  },
};
