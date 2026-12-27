// Ayarlar › Bildirimler, kept on the account: which kinds of push reach my phones, and "Bildirimleri ertele".
//
//   GET   /api/me/notify                                              → { notify }
//   PATCH /api/me/notify { social?, live?, invites?, agency?, snoozeHours? } → { notify }
//
// notify: { social, live, invites, agency (true or false, all on at first), snoozeUntil (ISO time or null) }.
// snoozeHours: 1 to 168 snoozes from now (the server's clock), 0 ends the snooze.
//
// push.mjs asks pushMuteSql before it sends: a category switched off, or any category but 'required' while snoozed,
// sends no push to that person. The open app still hears it on its live line (push.mjs notify), so a message or a
// gift still shows in the app; only the phone's notification is muted. Every push kind is in PUSH_CATEGORY below.
// Never muted ('required'): payments and withdrawals, security, the account (levels, family status), calls, support
// answers and staff notices. Etkinlik hatırlatmaları keep their own switch (events.mjs); here they are only snoozed.
// Mesajlar's own message choices (privacy.mjs messagePush, pushCloseOnly) still apply on top of 'social'.
import { HttpError, auth, db, limit, readJson } from './core.mjs';

/**
 * The category of each push kind (push.mjs notify: `kind`, else data.type). A kind missing here is never muted
 * (notify-prefs.test.mjs checks that every kind the server sends is listed).
 */
export const PUSH_CATEGORY = Object.freeze({
  // Sosyal: messages, followers, profile visits, gifts, Anlar comments, bonds, guards, the family's chat and joins.
  message: 'social',
  follow: 'social',
  visit: 'social',
  gift: 'social',
  moment: 'social',
  guard: 'social',
  bond: 'social',
  relationship: 'social',
  family_chat: 'social', // the chat's messages; a mute notice is sent as kind 'family_status' (family-chat.mjs)
  family_request: 'social',
  family_joined: 'social',
  // Takip ettiğin odalar açılınca (room-follow.mjs).
  room_open: 'live',
  // Oda, PK ve aile davetleri.
  room_invite: 'invite',
  pk_invite: 'invite',
  family_invite: 'invite',
  // Ajans: a line of its chat that names me, assistant offers and share changes.
  agency_chat: 'agency',
  agency_leave: 'agency', // Ajanstan ayrılma: request, decision, reminder, done
  agency_assistant: 'agency', // the offer too (its data.type is 'assistant_removal' for older apps)
  // Etkinlikler: their own switch in events.mjs; snoozed here like the rest.
  event: 'event',
  // Never muted nor snoozed.
  call: 'required',
  withdrawal: 'required',
  invite: 'required', // a referral reward credited (money)
  rocket: 'required', // a room rocket prize credited (money)
  support: 'required',
  team: 'required',
  live_settings: 'required',
  live_settings_proposal: 'required', // a critical finance setting waiting for a second admin (staff only)
  finance_guard: 'required', // Ödeme güvenliği: payouts stopped, a payout held or an account stopped (staff only)
  room_password: 'required', // security
  level_drop: 'required', // account
  assistant_removal: 'required', // asks for an answer about my share
  family_removed: 'required',
  family_closed: 'required',
  family_status: 'required',
  family_disband: 'required',
  family_transfer: 'required',
  family_rank: 'required',
});

/** The switch (and its column) of each category that has one. */
const SWITCH = Object.freeze({ social: 'social', live: 'live', invite: 'invites', agency: 'agency' });
const KEYS = ['social', 'live', 'invites', 'agency'];
export const NOTIFY_DEFAULTS = Object.freeze({ social: true, live: true, invites: true, agency: true, snoozeUntil: null });
export const SNOOZE_MAX_HOURS = 168;

/** The category of a push kind ('required' for a kind not in the table). */
export const categoryOf = (kind) => (Object.hasOwn(PUSH_CATEGORY, kind) ? PUSH_CATEGORY[kind] : 'required');

/**
 * SQL that is true when the user in column `userCol` gets no push of `kind` now (null when nothing mutes the kind).
 * Only fixed column names go into it.
 */
export function pushMuteSql(kind, userCol) {
  const cat = categoryOf(kind);
  if (cat === 'required') return null;
  const col = SWITCH[cat];
  return `EXISTS (SELECT 1 FROM notify_settings ns WHERE ns.user_id = ${userCol} AND (ns.snooze_until > now()${col ? ` OR NOT ns.${col}` : ''}))`;
}

const view = (r) => ({
  social: r?.social ?? true,
  live: r?.live ?? true,
  invites: r?.invites ?? true,
  agency: r?.agency ?? true,
  snoozeUntil: r?.snooze_until && new Date(r.snooze_until).getTime() > Date.now() ? new Date(r.snooze_until).toISOString() : null,
});

export async function notifyPrefsOf(q, uid) {
  return view((await q.query('SELECT * FROM notify_settings WHERE user_id = $1', [uid])).rows[0]);
}

export const notifyPrefsRoutes = {
  async 'GET /api/me/notify'(req) {
    const me = await auth(req);
    return { notify: await notifyPrefsOf(db, me.id) };
  },

  /** Changes some of my choices; the answer is all of them as they are now. */
  async 'PATCH /api/me/notify'(req) {
    const me = await auth(req);
    limit(`notify-prefs:${me.id}`, 30, 'Çok sık değiştiriyorsun, biraz bekle');
    const b = await readJson(req);
    if (!b || typeof b !== 'object' || Array.isArray(b)) throw new HttpError(400, 'Geçersiz ayar');
    const set = {};
    let snooze;
    for (const [k, v] of Object.entries(b)) {
      if (k === 'snoozeHours') {
        if (!Number.isInteger(v) || v < 0 || v > SNOOZE_MAX_HOURS) throw new HttpError(400, `Erteleme 0 ile ${SNOOZE_MAX_HOURS} saat arasında olmalı`);
        snooze = v;
      } else if (KEYS.includes(k)) {
        if (typeof v !== 'boolean') throw new HttpError(400, 'Geçersiz ayar değeri');
        set[k] = v;
      } else throw new HttpError(400, 'Geçersiz ayar');
    }
    const cols = Object.keys(set);
    if (!cols.length && snooze === undefined) throw new HttpError(400, 'Değişecek ayar yok');
    const vals = cols.map((c) => set[c]);
    const ins = [...cols];
    const upd = cols.map((c) => `${c} = EXCLUDED.${c}`);
    const params = [me.id, ...vals];
    if (snooze !== undefined) {
      ins.push('snooze_until');
      params.push(snooze);
      upd.push('snooze_until = EXCLUDED.snooze_until');
    }
    const place = ins.map((c, i) => (c === 'snooze_until' ? `CASE WHEN $${i + 2}::int > 0 THEN now() + make_interval(hours => $${i + 2}::int) END` : `$${i + 2}`));
    await db.query(
      `INSERT INTO notify_settings (user_id, ${ins.join(', ')}) VALUES ($1, ${place.join(', ')})
       ON CONFLICT (user_id) DO UPDATE SET ${upd.join(', ')}, updated_at = now()`,
      params,
    );
    return { notify: await notifyPrefsOf(db, me.id) };
  },
};
