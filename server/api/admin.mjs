// Moderation for staff (users.role = moderator or admin): the report queue and platform bans. Apple 1.2 and
// Play's UGC policy expect reports to be acted on; this is the server half, the app's Yönetim panel (components/admin) uses it.
//
//   GET  /api/admin/reports?status=open                 → { reports }  (each target with its name and ban state)
//   POST /api/admin/reports/handle { id, status, banDays?, permanent?, reason?, remove? } → { report, bannedUntil, permanent }
//   POST /api/admin/ban    { user, days, permanent?, reason? }  (days null = lift)  → { bannedUntil, permanent }
// Bans are sanctions (sanctions.mjs): days become an account ban of that length (more than 90 days needs the
// lifetime-ban permission), permanent: true a lifetime one (is_permanent, the same permission), null lifts the
// running account bans (each by the lifting rules, sanctions.mjs mayLift). `reason` is a sanction_reasons code;
// without it a report's ban takes the report's category, otherwise 'other'. Every step is audited there.
// A direct message its recipient reported carries the copy taken then (target.message: text, photo, sender) and its
// ban is its sender's. The copy stays after the message goes (an account deletion) while the report is open or a
// sanction came from it, otherwise REPORT_EVIDENCE_DAYS (default 180) after the report was closed (sweepReportEvidence).
//
// Kullanıcılar (admins only): every account, newest first, and deleting one the way DELETE /api/me does.
//   GET  /api/admin/users?q=&offset=   → { users, total, tests }  (50 a page; tests: the smoke-test accounts;
//        each user's `streamer`: agency | management | agency_owner | family_owner | null)
//   POST /api/admin/users/delete { id } | { tests: true } → { deleted }
//   POST /api/admin/users/room-level { id, level }  (1–15)  → { level, xp }   sets the owner's room level
//   POST /api/admin/users/birth-date { id, birthDate, reason }  → { birthDate, age, before }   corrects a birth date
//     (the app takes it once, PATCH /api/me; owners, 18 Dec 2026: streamers who entered it wrong ask support). The
//     app's checks (social.mjs checkBirthDate), a reason of 5–300 characters, the old and new date audited
//     ('birth_date_fix'). Not one of your own accounts; a staff account's only from higher up (sanctions.mjs staffRank).
//     The finance panel's Süper yönetici corrects anyone's, another one's and their own too (owner, 31 Dec 2026); an app
//     admin outside the panel doesn't: an Operasyon yöneticisi's app account can be one.
//   GET  /api/admin/users/gender?id=  → { gender, to, blocks, notes }   what changing the gender would do (the panel's
//     confirm shows it): blocks refuse it, notes are what the person loses or keeps.
//   POST /api/admin/users/gender { id, gender, reason }  → { gender, before }   corrects the gender (Erkek / Kadın; the
//     app takes it once, social.mjs PATCH /api/me; owners, 21 Dec 2026: an account opened as Kadın by mistake). Refused
//     while blocks stand: to Erkek, an agency place (a man can't be an agency streamer: the agency ends it first) or a
//     withdrawal waiting. The women's marks are read again from the checks (verify.mjs syncWoman), so to Kadın the
//     women's face rule (woman-rule.mjs) holds as for anyone. Audited 'gender_fix'.
//   POST /api/admin/users/name { id, name, reason }  → { name, before }   changes the profile name (owners, 21 Dec 2026:
//     an offensive or nonsense one), 1–40 characters; audited 'name_fix'. The person may change it again in the app.
//   POST /api/admin/users/phone-login { id, phone, reason }  → { phone, until }   Telefonla giriş tanımla (owners, 1 Jan
//     2027: a reset phone, an account opened with Google): who proves the number with an SMS code within 7 days signs in
//     to the account (phone-login.mjs). It hands the account over, so only the finance panel's Süper yönetici, on
//     anyone's; audited 'phone_login_grant' with the masked number, and the account gets a security notice.
//   Both as the birth date: admins only, a reason of 5–300 characters, not your own account, staff's only from higher
//   up; the finance panel's Süper yönetici anyone's.
// The search also takes a number (public-no.mjs whoIs): someone's own (their profile's ID and their room's), a special
// ID, or an older app's 8-digit room ID, of a room closed since too: that person is listed.
// A staff account and your own can't be deleted here. `tests: true` deletes the accounts smoke-test.mjs makes:
// named "Test A" or "Test B", development sign-in only (no Google or e-mail), role user.
import { HttpError, LIVE_SANCTION, SANCTION_SELECT, auth, db, env, int, publicNoOf, readJson, text, tx, unfinishedSql, userId } from './core.mjs';
import { whoIs } from './public-no.mjs';
import { colorLetters } from './display-name.mjs';
import { deviceHolderSql, streamerKindSql } from './streamer-rule.mjs';
import { womanSql } from './woman-rule.mjs';
import { STAFF_RANK, applySanction, audit, liftSanction, mayLift, permsOf, staffActor, staffRank } from './sanctions.mjs';
import { checkBirthDate, eraseAccount } from './social.mjs';
import { isReviewPhone, normalizePhone, phoneCountryOk } from './auth.mjs';
import { grantPhoneLogin, maskedPhone } from './phone-login.mjs';
import { systemNotice } from './system-notices.mjs';
import { syncWoman } from './verify.mjs';
import { isPanelActor, ownAccounts, panelDetail } from './panel.mjs';
import { removeFiles, removeUserFiles } from './media.mjs';
import { announceRoom } from './live.mjs';
import { ROOM_MAX_LEVEL, liveKitName, roomCode, roomLevel } from './rooms.mjs';
import { roomPoints } from './levels.mjs';

async function owner(req) {
  const u = await auth(req);
  if (u.role !== 'admin') throw new HttpError(403, 'Yönetici hesabı gerekli');
  return u;
}

/** A correction's reason: 5–300 characters, spaces folded (birth date, gender, name). */
function reasonOf(v) {
  const reason = typeof v === 'string' ? v.trim().replace(/\s+/g, ' ') : '';
  if (reason.length < 5 || reason.length > 300) throw new HttpError(400, 'Gerekçe 5–300 karakter olmalı');
  return reason;
}

/**
 * The finance panel's Süper yönetici: nobody stands above them, so a correction (birth date, gender, name) isn't held to
 * "not your own, not your rank or above" (owner, 31 Dec 2026). An app admin's account ranks as one whatever its owner's
 * panel role (an Operasyon yöneticisi's too), so signing in with it outside the panel isn't enough.
 */
const panelSuper = (me) => me.panel?.role === 'super_admin';

/** The account a correction touches (inside a transaction, locked): not a panel actor, a staff account only from higher up (panelSuper: any). */
async function correctable(c, me, id, what) {
  const top = panelSuper(me);
  if (!top && ownAccounts(me).includes(id)) throw new HttpError(409, `Kendi hesabının ${what} değiştiremezsin; başka bir yetkili değiştirsin`);
  const t = (await c.query('SELECT id, role, name, gender FROM users WHERE id = $1 AND deleted_at IS NULL FOR UPDATE', [id])).rows[0];
  if (!t || isPanelActor(id)) throw new HttpError(404, 'Kullanıcı bulunamadı');
  const rank = t.role === 'admin' ? STAFF_RANK.super_admin : t.role === 'moderator' ? STAFF_RANK.moderator : 0;
  if (!top && rank && staffRank(me) <= rank) throw new HttpError(403, `Kendi yetki seviyende veya üstündeki birinin ${what} değiştiremezsin`);
  return t;
}

const GENDERS = ['Erkek', 'Kadın'];
/**
 * What changing account `id`'s gender to `to` does: blocks (it is refused while one stands) and notes (the panel warns).
 * To Erkek: an agency place ends first (only women are agency streamers, streamer-rule.mjs), a waiting withdrawal is
 * decided first; diamonds stay (Çevir stays open, taking money out closes), auto messages stop (auto-chat.mjs sends
 * women's), the weekly streamer bonus stops. To Kadın: she shows as a woman once her face check passes (woman-rule.mjs).
 */
async function genderEffects(q, id, to) {
  const r = (
    await q.query(
      `SELECT u.diamonds,
              (SELECT a.name FROM agency_streamers s JOIN agencies a ON a.id = s.agency_id WHERE s.streamer_id = u.id AND s.ended_at IS NULL LIMIT 1) AS agency,
              EXISTS (SELECT 1 FROM agencies a WHERE a.owner_id = u.id AND a.status = 'approved') AS agency_owner,
              (SELECT count(*)::int FROM withdrawals w WHERE w.user_id = u.id AND w.status = 'pending') AS pending,
              (SELECT count(*)::int FROM host_bonuses h WHERE h.user_id = u.id) AS bonuses,
              (SELECT count(*)::int FROM auto_templates t WHERE t.user_id = u.id) AS templates,
              u.woman_verified_at IS NOT NULL AS woman_verified
         FROM users u WHERE u.id = $1`,
      [id],
    )
  ).rows[0];
  const blocks = [];
  const notes = [];
  if (!r) return { blocks, notes };
  const diamonds = Number(r.diamonds ?? 0);
  if (to === 'Erkek') {
    if (r.agency) blocks.push(`"${r.agency}" ajansında yayıncı. Erkek hesap ajans yayıncısı olamaz: önce Ajanslar'dan yayıncılığını bitirin.`);
    if (r.pending > 0) blocks.push(`Bekleyen ${r.pending} para çekme isteği var: önce sonuçlandırın.`);
    if (diamonds > 0) notes.push(`${diamonds.toLocaleString('tr-TR')} elması kalır; erkek hesap para çekemez, elmasını jetona çevirebilir.`);
    if (r.bonuses > 0) notes.push(`Daha önce ${r.bonuses} kez yayıncı bonusu almış; bundan sonra almaz (aldıkları kalır).`);
    if (r.templates > 0) notes.push(`${r.templates} otomatik mesaj şablonu var; artık gönderilmez (silinmez).`);
    if (r.agency_owner) notes.push('Ajans sahibi: ajansı ve sahipliği değişmez.');
    notes.push('Kadınlara özel özellikler (otomatik mesaj, yayıncılık, kadın yüz doğrulaması) bu hesapta kapanır.');
  } else {
    notes.push(r.woman_verified ? 'Yüz doğrulaması kadın olarak geçmiş: hemen kadın görünür.' : 'Kadın görünmesi ve kadınlara özel özellikler için uygulamadan yüz doğrulaması yapması gerekir (kural açıksa).');
  }
  return { blocks, notes };
}

export const TEST_ACCOUNT = `u.role = 'user' AND u.deleted_at IS NULL AND u.name IN ('Test A', 'Test B')
  AND NOT EXISTS (SELECT 1 FROM auth_identities i WHERE i.user_id = u.id)`;
const PAGE = 50;
/** A users row's family wait (wait_* columns), the parts still running, or null (GET /api/admin/users). */
function waitOf(x, now = Date.now()) {
  const on = (d) => (d && new Date(d).getTime() > now ? new Date(d).toISOString() : null);
  const until = on(x.wait_until);
  const anyUntil = on(x.wait_any);
  if (!until && !anyUntil) return null;
  return { family: x.wait_family === null || x.wait_family === undefined ? null : { id: String(x.wait_family), name: x.wait_family_name ?? null }, until, anyUntil };
}

/** Deletes account `id` for admin `me`; refused for staff, yourself and an account already deleted. */
async function deleteAccount(me, id) {
  await tx(async (c) => {
    const t = (await c.query('SELECT id, role, phone, deleted_at FROM users WHERE id = $1 FOR UPDATE', [id])).rows[0];
    if (!t || t.deleted_at) throw new HttpError(404, 'Kullanıcı bulunamadı');
    if (t.id === me.id) throw new HttpError(400, 'Kendi hesabını buradan silemezsin');
    if (RANK[t.role] >= 1) throw new HttpError(403, 'Yetkili hesabı silinemez; önce yetkisini al');
    await eraseAccount(c, t.id, t.phone);
    await audit(c, { actor: me.id, role: me.role, action: 'account_delete', target: t.id });
  });
  removeUserFiles(id);
}

/** Days a reported message's copy is kept after its report was closed (an owners' and legal choice; 180 by default). */
const EVIDENCE_DAYS = Math.max(1, Math.floor(Number(env.REPORT_EVIDENCE_DAYS)) || 180);

/**
 * Drops the reported messages' copies past their keeping: the report closed more than EVIDENCE_DAYS ago and no
 * sanction made from it (a sanction's evidence is kept with it). A photo goes with its copy once no message of its
 * sender shows it (media.mjs deleteKeys kept it for the copy when the account was erased); reported room lines, a
 * report's screenshots and its copied chat (migration 296) too.
 * Returns how many went.
 */
export async function sweepReportEvidence() {
  const gone = await db.query(
    `DELETE FROM report_messages x USING reports r
      WHERE r.id = x.report_id AND r.status <> 'open' AND r.handled_at < now() - make_interval(days => $1)
        AND NOT EXISTS (SELECT 1 FROM user_sanctions s WHERE s.report_id = r.id)
      RETURNING x.sender, x.image_url, x.voice_url`,
    [EVIDENCE_DAYS],
  );
  // A reported room line (report_lines, Reklam şikâyeti) goes by the same rule.
  const lines = await db.query(
    `DELETE FROM report_lines x USING reports r
      WHERE r.id = x.report_id AND r.status <> 'open' AND r.handled_at < now() - make_interval(days => $1)
        AND NOT EXISTS (SELECT 1 FROM user_sanctions s WHERE s.report_id = r.id)`,
    [EVIDENCE_DAYS],
  );
  // Şikâyet kanıtları (migration 296): the room lines, screenshots and copied chats by the same rule.
  const keep = `USING reports r WHERE r.id = x.report_id AND r.status <> 'open' AND r.handled_at < now() - make_interval(days => $1)
                  AND NOT EXISTS (SELECT 1 FROM user_sanctions s WHERE s.report_id = r.id)`;
  const roomLines = await db.query(`DELETE FROM report_room_lines x ${keep}`, [EVIDENCE_DAYS]);
  const shots = await db.query(`DELETE FROM report_photos x ${keep} RETURNING x.url`, [EVIDENCE_DAYS]);
  if (shots.rowCount) removeFiles(shots.rows.map((x) => x.url));
  const chats = await db.query(`DELETE FROM report_chats x ${keep} RETURNING x.sender, x.image_url, x.voice_url`, [EVIDENCE_DAYS]);
  gone.rows.push(...chats.rows);
  // A warning about a picked line keeps that line itself: its text goes by the same rule.
  await db.query(`UPDATE ad_alerts x SET body = NULL ${keep.replace('USING', 'FROM')} AND x.body IS NOT NULL`, [EVIDENCE_DAYS]);
  // A warning made without a report (adInviteAlert, rivalAlert) keeps the line itself.
  await db.query("DELETE FROM ad_alerts WHERE hit_source IN ('invite', 'rival') AND created_at < now() - make_interval(days => $1)", [EVIDENCE_DAYS]);
  const photos = gone.rows.filter((x) => x.image_url);
  if (photos.length) {
    const free = await db.query(
      'SELECT p.url FROM unnest($1::text[], $2::uuid[]) p(url, sender) WHERE NOT EXISTS (SELECT 1 FROM messages m WHERE m.sender = p.sender AND m.image_url = p.url)',
      [photos.map((x) => x.image_url), photos.map((x) => x.sender)],
    );
    removeFiles(free.rows.map((x) => x.url));
  }
  // A reported voice message's recording (Sesli mesaj): the same, by voice_url.
  const voices = gone.rows.filter((x) => x.voice_url);
  if (voices.length) {
    const free = await db.query(
      'SELECT p.url FROM unnest($1::text[], $2::uuid[]) p(url, sender) WHERE NOT EXISTS (SELECT 1 FROM messages m WHERE m.sender = p.sender AND m.voice_url = p.url)',
      [voices.map((x) => x.voice_url), voices.map((x) => x.sender)],
    );
    removeFiles(free.rows.map((x) => x.url));
  }
  return gone.rowCount + lines.rowCount + roomLines.rowCount + shots.rowCount + chats.rowCount;
}

let evidenceTimer = null;
export function startReportEvidenceSweep() {
  const every = Number(env.REPORT_EVIDENCE_SWEEP_MS);
  evidenceTimer ??= setInterval(() => void sweepReportEvidence().catch((e) => console.error('report evidence sweep', e.message)), Number.isFinite(every) && every >= 100 ? every : 3_600_000);
}
export function stopReportEvidenceSweep() {
  clearInterval(evidenceTimer);
  evidenceTimer = null;
}

async function staff(req) {
  const u = await auth(req);
  if (u.role !== 'moderator' && u.role !== 'admin') throw new HttpError(403, 'Yetkili hesabı gerekli');
  return u;
}

const RANK = { user: 0, coins_bank: 0, moderator: 1, admin: 2 };

/** A report's category (the app's report sheets) as a sanction reason; the rest is 'other'. */
const REPORT_REASON = {
  'Taciz veya hakaret': 'harassment',
  'Taciz / hakaret': 'harassment',
  'Uygunsuz içerik': 'inappropriate',
  'Uygunsuz görüntü': 'inappropriate',
  Dolandırıcılık: 'fraud',
  'Sahte profil': 'fake_account',
  Spam: 'spam',
  'Spam veya reklam': 'spam',
  // Mesajı şikâyet et (owners, 16 Dec 2026).
  'Başka uygulama reklamı': 'advertising',
  'Nefret söylemi': 'hate',
};
/** The reason a ban is given for: a code from the request, else the report's category, else 'other'. */
const banReason = (code, reportReason) => (typeof code === 'string' && code ? code : (REPORT_REASON[reportReason] ?? 'other'));

/**
 * An account ban by `me`: `days` long, for life with `permanent`, or (days null, not permanent) lifting the
 * running ones. Returns when it ends (null when none runs or it is for life).
 */
async function ban(me, target, days, { permanent = false, reason = 'other', reportId = null } = {}) {
  const t = (await db.query('SELECT id, role FROM users WHERE id = $1 AND deleted_at IS NULL', [target])).rows[0];
  if (!t || RANK[t.role] >= 1) throw new HttpError(404, 'Kullanıcı bulunamadı veya yetkili hesabı');
  const perms = await permsOf(me);
  const actor = staffActor(me);
  if (days === null && !permanent) {
    const live = await db.query(`${SANCTION_SELECT} WHERE s.user_id = $1 AND s.sanction_type = 'account_ban' AND ${LIVE_SANCTION}`, [target]);
    const need = live.rows.some((s) => s.is_permanent) ? 'sanction.ban_permanent' : 'sanction.lift';
    if (!perms.has('sanction.lift') || !perms.has(need)) {
      await audit(db, { actor: me.id, role: me.role, panelRole: me.panel?.role, action: 'lift', target, result: 'denied' });
      throw new HttpError(403, 'Bu işlem için yaptırım yetkin yok');
    }
    // All or none: a ban a higher rank gave stays, and so do the others.
    for (const s of live.rows) await mayLift(me, s);
    for (const s of live.rows) await liftSanction(actor, s, 'Yönetim panelinden kaldırıldı');
    return null;
  }
  const need = permanent || days > 90 ? 'sanction.ban_permanent' : 'sanction.ban';
  if (!perms.has(need)) {
    await audit(db, { actor: me.id, role: me.role, panelRole: me.panel?.role, action: 'apply', target, result: 'denied', detail: { type: 'account_ban', days, permanent } });
    throw new HttpError(403, permanent ? 'Süresiz askıya alma için yaptırım yetkin yok' : 'Bu süre için yaptırım yetkin yok');
  }
  const [s] = await applySanction(actor, {
    user: target,
    type: 'account_ban',
    reason,
    minutes: permanent ? null : days * 1440,
    source: reportId ? 'report' : 'manual',
    reportId,
    note: 'Yönetim panelinden askıya alma',
  });
  return s.expires_at;
}

export const adminRoutes = {
  async 'GET /api/admin/users'(req, url) {
    await owner(req);
    const q = (url.searchParams.get('q') ?? '').trim().slice(0, 80);
    const offset = Math.max(0, Math.min(100000, Number(url.searchParams.get('offset')) || 0));
    const like = `%${q.replace(/[%_\\]/g, (m) => `\\${m}`)}%`;
    // A number: someone's own (their profile's ID, their room's), a special ID, or an older app's room ID (public-no.mjs).
    const found = /^[\d\s-]{1,20}$/.test(q) ? await whoIs(q, db, { anyRoom: true }) : null;
    const owners = found ? [found.id] : [];
    const where = `u.deleted_at IS NULL AND ($1 = '' OR u.name ILIKE $2 OR u.username ILIKE $2 OR u.id::text = $1 OR u.id = ANY($3::uuid[])
      OR EXISTS (SELECT 1 FROM auth_identities i WHERE i.user_id = u.id AND i.email ILIKE $2))`;
    const [rows, count] = await Promise.all([
      db.query(
        `SELECT u.id, u.name, u.username, u.role, u.created_at, u.room_xp, u.public_no,
                -- Phone sign-in (auth.mjs otp) keeps no auth_identities row, only users.phone: it counts too (owners, 11 Dec 2026:
                -- phone accounts showed as "Cihaz (deneme girişi)" in the panel).
                coalesce((SELECT array_agg(i.provider ORDER BY i.provider) FROM auth_identities i WHERE i.user_id = u.id), '{}')
                  || CASE WHEN u.phone IS NOT NULL THEN ARRAY['phone'] ELSE '{}' END AS sign_in,
                (SELECT r.id FROM rooms r WHERE r.owner = u.id ORDER BY (r.closed_at IS NULL) DESC, r.created_at DESC LIMIT 1) AS room_id,
                (${TEST_ACCOUNT}) AS test, ${unfinishedSql('u')} AS unfinished, (SELECT ca.role FROM crew_accounts ca WHERE ca.user_id = u.id AND ca.ended_at IS NULL) AS crew, ${streamerKindSql('u.id')} AS streamer, ${womanSql('u')} AS woman,
                CASE WHEN ${womanSql('u')} THEN ${deviceHolderSql('u.id')} END AS phone_holder,
                ag.agency_name, ag.agency_code, ag.agency_method, ag.agency_joined,
                fw.family_id AS wait_family, (SELECT f.name FROM families f WHERE f.id = fw.family_id) AS wait_family_name, fw.until AS wait_until, fw.any_until AS wait_any
           FROM users u
           LEFT JOIN family_cooldowns fw ON fw.user_id = u.id
           LEFT JOIN LATERAL (SELECT a.name AS agency_name, a.code AS agency_code, s.method AS agency_method, s.joined_at AS agency_joined
                                FROM agency_streamers s JOIN agencies a ON a.id = s.agency_id
                               WHERE s.streamer_id = u.id AND s.ended_at IS NULL ORDER BY s.joined_at DESC LIMIT 1) ag ON true
          WHERE ${where} ORDER BY u.created_at DESC LIMIT ${PAGE} OFFSET $4`,
        [q, like, owners, offset],
      ),
      db.query(`SELECT count(*) AS n, count(*) FILTER (WHERE ${TEST_ACCOUNT}) AS tests FROM users u WHERE ${where}`, [q, like, owners]),
    ]);
    return {
      users: rows.rows.map((x) => ({
        id: x.id,
        publicNo: publicNoOf(x),
        name: x.name,
        username: x.username,
        role: x.role,
        createdAt: x.created_at,
        signIn: x.sign_in,
        test: x.test,
        // Left at the sign-up form (gender and birth date): no member yet, erased after a day (signup-unfinished.mjs).
        unfinished: x.unfinished,
        // Ekip test hesabı (crew.mjs): the role it tries now, or null.
        crew: x.crew ?? null,
        // Streamer kind (streamer-rule.mjs): 'management' is the yönetim yayıncısı, held by the centre (no agency
        // picked in the first days, or left one); she moves into an agency only by a transfer the centre approves.
        streamer: x.streamer,
        // Their room (the open one, else the latest), its ID (the owner's own number) and its level, the owner's.
        room: x.room_id ? { id: x.room_id, code: publicNoOf(x) ?? roomCode(x.room_id) } : null,
        roomLevel: roomLevel(x.room_xp),
        // The agency they are in now (owners, 11 Dec 2026: the panel must show it): name, code, how they joined
        // (code, link, invite, application, admin) and when; null when in none.
        agency: x.agency_code ? { name: x.agency_name, code: x.agency_code, method: x.agency_method, joinedAt: x.agency_joined } : null,
        // A woman account: whether the app can offer her "Yayıncı ol". phoneHolder: the account on the same phone that
        // holds its streamer place (one streamer per phone, streamer-rule.mjs), so she can't; null when free.
        woman: !!x.woman,
        phoneHolder: x.phone_holder === null || x.phone_holder === undefined ? null : String(x.phone_holder),
        // Their wait after leaving a family (families.mjs leave), only the parts still running: until, no other family
        // (a streamer's); anyUntil, no family at all. null when none holds. Panel › Kullanıcılar lifts it (owners,
        // 15 Dec 2026: a streamer who joined the wrong family couldn't go back to theirs).
        familyWait: waitOf(x),
      })),
      total: Number(count.rows[0].n),
      tests: Number(count.rows[0].tests),
      next: offset + PAGE < Number(count.rows[0].n) ? offset + PAGE : null,
    };
  },

  async 'POST /api/admin/users/delete'(req) {
    const me = await owner(req);
    const b = await readJson(req);
    if (b.tests === true) {
      const ids = (await db.query(`SELECT u.id FROM users u WHERE ${TEST_ACCOUNT}`)).rows.map((r) => r.id);
      for (const id of ids) await deleteAccount(me, id);
      return { deleted: ids.length };
    }
    await deleteAccount(me, userId(b.id));
    return { deleted: 1 };
  },

  /** Sets an owner's room level (their room XP to that level's start); their open rooms' phones read it again. */
  async 'POST /api/admin/users/room-level'(req) {
    const me = await owner(req);
    const b = await readJson(req);
    const id = userId(b.id);
    const level = int(b.level, 1, ROOM_MAX_LEVEL);
    if (level === null) throw new HttpError(400, `Seviye 1 ile ${ROOM_MAX_LEVEL} arasında olmalı`);
    const xp = roomPoints()[level - 1];
    const before = await tx(async (c) => {
      const r = await c.query('SELECT room_xp FROM users WHERE id = $1 AND deleted_at IS NULL FOR UPDATE', [id]);
      if (!r.rowCount) throw new HttpError(404, 'Kullanıcı bulunamadı');
      await c.query('UPDATE users SET room_xp = $2 WHERE id = $1', [id, xp]);
      await audit(c, { actor: me.id, role: me.role, action: 'room_level', target: id, detail: { level, before: roomLevel(r.rows[0].room_xp) } });
      return r.rows[0].room_xp;
    });
    if (Number(before) !== xp) for (const r of (await db.query('SELECT id FROM rooms WHERE owner = $1 AND closed_at IS NULL', [id])).rows) announceRoom(liveKitName(r.id));
    return { level, xp };
  },

  async 'POST /api/admin/users/birth-date'(req) {
    const me = await owner(req);
    const b = await readJson(req);
    const id = userId(b.id);
    const birthDate = typeof b.birthDate === 'string' ? b.birthDate.trim() : b.birthDate;
    const age = checkBirthDate(birthDate);
    const reason = typeof b.reason === 'string' ? b.reason.trim().replace(/\s+/g, ' ') : '';
    if (reason.length < 5 || reason.length > 300) throw new HttpError(400, 'Gerekçe 5–300 karakter olmalı');
    const top = panelSuper(me);
    if (!top && ownAccounts(me).includes(id)) throw new HttpError(409, 'Kendi hesabının doğum tarihini düzeltemezsin; başka bir yetkili düzeltsin');
    const before = await tx(async (c) => {
      // As text: pg reads a date as local midnight, which toISOString can put on the day before.
      const t = (await c.query("SELECT role, to_char(birth_date, 'YYYY-MM-DD') AS birth FROM users WHERE id = $1 AND deleted_at IS NULL FOR UPDATE", [id])).rows[0];
      if (!t || isPanelActor(id)) throw new HttpError(404, 'Kullanıcı bulunamadı');
      // A staff account: only from higher up (an app admin's from the panel's Süper yönetici).
      const rank = t.role === 'admin' ? STAFF_RANK.super_admin : t.role === 'moderator' ? STAFF_RANK.moderator : 0;
      if (!top && rank && staffRank(me) <= rank) throw new HttpError(403, 'Kendi yetki seviyende veya üstündeki birinin doğum tarihini düzeltemezsin');
      const old = t.birth ?? null;
      if (old === birthDate) throw new HttpError(400, 'Doğum tarihi zaten bu');
      await c.query('UPDATE users SET birth_date = $2 WHERE id = $1', [id, birthDate]);
      await audit(c, { actor: me.id, role: me.role, action: 'birth_date_fix', target: id, detail: { before: old, after: birthDate, reason, ...panelDetail(me) } });
      return old;
    });
    // Nothing keeps a birth date: the person's next /api/me (and their profile) reads the new age.
    return { birthDate, age, before };
  },

  async 'GET /api/admin/users/gender'(req, url) {
    await owner(req);
    const id = userId(url.searchParams.get('id'));
    const u = (await db.query('SELECT gender FROM users WHERE id = $1 AND deleted_at IS NULL', [id])).rows[0];
    if (!u || isPanelActor(id)) throw new HttpError(404, 'Kullanıcı bulunamadı');
    const to = u.gender === 'Erkek' ? 'Kadın' : 'Erkek';
    return { gender: u.gender ?? null, to, ...(await genderEffects(db, id, to)) };
  },

  async 'POST /api/admin/users/gender'(req) {
    const me = await owner(req);
    const b = await readJson(req);
    const id = userId(b.id);
    if (!GENDERS.includes(b.gender)) throw new HttpError(400, 'Cinsiyet Erkek ya da Kadın olmalı');
    const reason = reasonOf(b.reason);
    const before = await tx(async (c) => {
      const t = await correctable(c, me, id, 'cinsiyetini');
      if (t.gender === b.gender) throw new HttpError(400, `Cinsiyet zaten ${b.gender}`);
      const { blocks, notes } = await genderEffects(c, id, b.gender);
      if (blocks.length) throw new HttpError(409, blocks.join(' '));
      await c.query('UPDATE users SET gender = $2 WHERE id = $1', [id, b.gender]);
      await syncWoman(c, id);
      await audit(c, { actor: me.id, role: me.role, action: 'gender_fix', target: id, detail: { before: t.gender ?? null, after: b.gender, reason, notes, ...panelDetail(me) } });
      return t.gender ?? null;
    });
    // The seat and Balkon show the gender others see now (economy.mjs), as a face check's "Erkek yap" does.
    void import('./economy.mjs').then((m) => m.announceLook(id)).catch(() => {});
    return { gender: b.gender, before };
  },

  async 'POST /api/admin/users/name'(req) {
    const me = await owner(req);
    const b = await readJson(req);
    const id = userId(b.id);
    const name = colorLetters(text(typeof b.name === 'string' ? b.name.replace(/\s+/g, ' ') : b.name, 1, 40, 'Ad'));
    const reason = reasonOf(b.reason);
    const before = await tx(async (c) => {
      const t = await correctable(c, me, id, 'adını');
      if (t.name === name) throw new HttpError(400, 'Ad zaten bu');
      await c.query('UPDATE users SET name = $2 WHERE id = $1', [id, name]);
      await audit(c, { actor: me.id, role: me.role, action: 'name_fix', target: id, detail: { before: t.name, after: name, reason, ...panelDetail(me) } });
      return t.name;
    });
    // The rooms they are in show the new name on their mic now (economy.mjs announceLook renames them in LiveKit).
    void import('./economy.mjs').then((m) => m.announceLook(id, name)).catch(() => {});
    return { name, before };
  },

  async 'POST /api/admin/users/phone-login'(req) {
    const me = await owner(req);
    if (!panelSuper(me)) throw new HttpError(403, 'Telefonla girişi yalnız Süper yönetici, yönetim panelinden tanımlar');
    const b = await readJson(req);
    const id = userId(b.id);
    const phone = normalizePhone(b.phone);
    if (!phone || isReviewPhone(phone)) throw new HttpError(400, 'Geçerli bir telefon numarası yaz');
    if (!phoneCountryOk(phone)) throw new HttpError(400, 'Bu ülkenin numaralarına giriş kodu gönderilmiyor');
    const reason = reasonOf(b.reason);
    const until = await tx(async (c) => {
      await correctable(c, me, id, 'giriş yolunu');
      const end = await grantPhoneLogin(c, id, phone);
      await audit(c, { actor: me.id, role: me.role, action: 'phone_login_grant', target: id, detail: { phone: maskedPhone(phone), reason, ...panelDetail(me) } });
      return end;
    });
    await systemNotice({
      target: id,
      category: 'security',
      ref: `phone-login:${until.getTime()}`,
      title: 'Hesabına telefonla giriş tanımlandı',
      body: [`Destek ekibi, sonu ${phone.slice(-2)} olan telefon numarasıyla hesabına girilebilmesini sağladı.`, 'Bunu sen istemediysen hemen Destek’e yaz.'].join('\n'),
      link: '/destek',
    });
    return { phone, until: until.toISOString() };
  },

  async 'GET /api/admin/reports'(req, url) {
    await staff(req);
    const status = url.searchParams.get('status') ?? 'open';
    if (!['open', 'actioned', 'dismissed'].includes(status)) throw new HttpError(400, 'Geçersiz durum');
    // Each target is found by its table's key: k holds the target id in the key's type (null when the text isn't
    // exactly how that key prints: a reporter can send any id, and a bad cast would fail the whole queue). Comparing
    // as text instead read every user, room, Anlar post and comment for each row (perf audit, Dec 2026). The count
    // of reports on the same target reads reports_target (migration 221).
    const r = await db.query(
      `SELECT r.*, u.name AS reporter_name, t.name AS target_name, fa.name AS family_name, t.role AS target_role, (SELECT max(s.expires_at) FROM user_sanctions s WHERE s.user_id = t.id AND s.sanction_type = 'account_ban' AND ${LIVE_SANCTION}) AS target_banned_until,
              EXISTS (SELECT 1 FROM user_sanctions s WHERE s.user_id = t.id AND s.sanction_type = 'account_ban' AND s.is_permanent AND ${LIVE_SANCTION}) AS target_banned_forever, ro.title AS room_title,
              (SELECT count(*) FROM reports x WHERE x.target_type = r.target_type AND x.target_id = r.target_id) AS reports_on_target,
              CASE WHEN mo.id IS NOT NULL THEN concat_ws(E'\\n', nullif(mo.body, ''), '📅 Etkinlik: ' || (SELECT ev.title FROM events ev WHERE ev.id = mo.event_id)) ELSE mc.body END AS content_text, mo.image_url AS content_image, coalesce(mo.deleted_at, mc.deleted_at) AS content_removed_at,
              cw.id AS content_author, cw.name AS content_author_name,
              rm.sender AS msg_author, rm.body AS msg_text, rm.image_url AS msg_image, rm.voice_url AS msg_voice, rm.voice_ms AS msg_voice_ms, rm.sent_at AS msg_sent_at, rm.source AS msg_source,
              NOT EXISTS (SELECT 1 FROM messages m WHERE m.id = rm.message_id AND m.retracted_at IS NULL) AS msg_gone,
              rl.body AS line_text, rl.said_at AS line_said_at, lr.title AS line_room_title, lo.public_no AS line_room_owner_no,
              ad.hit_source AS ad_source, ad.hit AS ad_hit, ad.sanction_id AS ad_sanction,
              er.title AS in_room_title, eo.public_no AS in_room_owner_no,
              (SELECT json_agg(p.url ORDER BY p.n) FROM report_photos p WHERE p.report_id = r.id) AS ev_photos,
              (SELECT json_agg(json_build_object('text', l.body, 'saidAt', l.said_at, 'picked', l.picked) ORDER BY l.n) FROM report_room_lines l WHERE l.report_id = r.id) AS ev_lines,
              (SELECT json_agg(json_build_object('id', c.message_id, 'fromReporter', c.sender = r.reporter, 'text', c.body, 'imageUrl', c.image_url, 'voiceUrl', c.voice_url,
                                                 'voiceMs', c.voice_ms, 'sentAt', c.sent_at, 'takenBack', c.retracted_at IS NOT NULL, 'picked', c.picked, 'auto', coalesce(c.source IN ('auto_streamer', 'auto_opener'), false)) ORDER BY c.sent_at, c.message_id)
                 FROM report_chats c WHERE c.report_id = r.id) AS ev_chat
         FROM reports r JOIN users u ON u.id = r.reporter
         CROSS JOIN LATERAL (SELECT CASE WHEN r.target_id ~ '^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$' THEN r.target_id::uuid END AS uuid,
                                    CASE WHEN r.target_id ~ '^[1-9][0-9]{0,17}$' THEN r.target_id::bigint END AS num) k
         LEFT JOIN report_messages rm ON r.target_type = 'message' AND rm.report_id = r.id
         LEFT JOIN users t ON t.id = coalesce(rm.sender, CASE WHEN r.target_type = 'user' THEN k.uuid END)
         LEFT JOIN rooms ro ON r.target_type = 'room' AND ro.id = k.uuid
         LEFT JOIN moments mo ON r.target_type = 'moment' AND mo.id = k.num
         LEFT JOIN moment_comments mc ON r.target_type = 'comment' AND mc.id = k.num
         LEFT JOIN families fa ON r.target_type = 'family' AND fa.id = k.num
         LEFT JOIN users cw ON cw.id = coalesce(mo.author, mc.author)
         LEFT JOIN report_lines rl ON rl.report_id = r.id
         LEFT JOIN rooms lr ON lr.id = rl.room_id
         LEFT JOIN users lo ON lo.id = lr.owner
         LEFT JOIN ad_alerts ad ON ad.report_id = r.id
         LEFT JOIN rooms er ON er.id = r.room_id
         LEFT JOIN users eo ON eo.id = er.owner
        WHERE r.status = $1 ORDER BY r.created_at ${status === 'open' ? 'ASC' : 'DESC'} LIMIT 200`,
      [status],
    );
    return {
      reports: r.rows.map((x) => ({
        id: Number(x.id),
        reporter: { id: x.reporter, name: x.reporter_name },
        // name: the reported person's name (a message's: its sender's) or the room's title (null when it no longer
        // exists, or for a message reported by someone it wasn't sent to); staff: a moderator or admin (can't be
        // banned); bannedUntil: a ban still running.
        target: {
          type: x.target_type,
          id: x.target_id,
          name: x.target_name ?? x.room_title ?? x.family_name ?? null,
          staff: x.target_role === 'moderator' || x.target_role === 'admin',
          bannedUntil: x.target_banned_until ?? null,
          bannedForever: !!x.target_banned_forever,
          // An Anlar post or comment: what it says, who wrote it, whether it is already removed (null otherwise).
          content: x.content_author
            ? { text: x.content_text, imageUrl: x.content_image ?? null, removed: !!x.content_removed_at, author: { id: x.content_author, name: x.content_author_name } }
            : null,
          // A direct message its recipient reported: the copy taken then (report_messages), which outlives the
          // message; gone: no longer in the chat (taken back, or erased with an account). Not in `content`, which
          // offers taking an Anlar post down. Null otherwise.
          message: x.msg_author
            ? {
                text: x.msg_text,
                imageUrl: x.msg_image ?? null,
                // A voice message (Sesli mesaj): its recording, for staff to listen to; null otherwise.
                voice: x.msg_voice ? { url: x.msg_voice, ms: Number(x.msg_voice_ms) || 0 } : null,
                sentAt: x.msg_sent_at,
                gone: !!x.msg_gone,
                // The system sent it in their name (auto-chat.mjs), they didn't write it.
                auto: ['auto_streamer', 'auto_opener'].includes(x.msg_source),
                author: { id: x.msg_author, name: x.target_name },
              }
            : null,
          // A room chat line reported with the person (Mesajı şikâyet et): the reporter's phone's copy (room chat
          // isn't stored on the server). Null otherwise.
          line: x.line_text !== null && x.line_text !== undefined
            ? { text: x.line_text, saidAt: x.line_said_at ?? null, room: x.line_room_title || x.line_room_owner_no ? { title: x.line_room_title ?? null, ownerNo: x.line_room_owner_no ?? null } : null }
            : null,
        },
        // The reported line is another app's ad (ad-reports.mjs): the word or filter category, and the mute it brought.
        ad: x.ad_source ? { source: x.ad_source, word: x.ad_hit, sanctionId: x.ad_sanction ? Number(x.ad_sanction) : null } : null,
        // Şikâyet kanıtları (owners, 17 Dec 2026; migration 296), for the panel's Kanıtlar: the room it was made in,
        // the reporter's screenshots, the person's last room lines as the reporter's phone had them (oldest first) and
        // the last direct messages between the two (fromReporter: the reporter wrote it; takenBack: its writer took it
        // back, Geri al; auto: the system sent it in their name). picked: the lines the reporter chose (migration 331). Empty lists when there are none (an older app, a report made elsewhere).
        evidence: {
          room: x.in_room_title || x.in_room_owner_no ? { title: x.in_room_title ?? null, ownerNo: x.in_room_owner_no ?? null } : null,
          photos: x.ev_photos ?? [],
          lines: x.ev_lines ?? [],
          chat: (x.ev_chat ?? []).map((c) => ({
            id: Number(c.id),
            fromReporter: !!c.fromReporter,
            text: c.text,
            imageUrl: c.imageUrl ?? null,
            voice: c.voiceUrl ? { url: c.voiceUrl, ms: Number(c.voiceMs) || 0 } : null,
            sentAt: c.sentAt,
            takenBack: !!c.takenBack,
            picked: !!c.picked,
            auto: !!c.auto,
          })),
        },
        reason: x.reason,
        note: x.note,
        status: x.status,
        reportsOnTarget: Number(x.reports_on_target),
        createdAt: x.created_at,
        handledAt: x.handled_at,
      })),
    };
  },

  async 'POST /api/admin/reports/handle'(req) {
    const me = await staff(req);
    const b = await readJson(req);
    const id = int(b.id, 1, Number.MAX_SAFE_INTEGER);
    if (!id) throw new HttpError(400, 'Geçersiz şikâyet');
    if (!['actioned', 'dismissed'].includes(b.status)) throw new HttpError(400, 'Durum actioned veya dismissed olmalı');
    const found = await db.query('SELECT * FROM reports WHERE id = $1', [id]);
    if (!found.rowCount) throw new HttpError(404, 'Şikâyet bulunamadı');
    // Validate the ban before writing anything, so a bad request leaves the report open.
    let days = null;
    let target = null;
    // 'Süresiz': a lifetime ban (is_permanent), whatever banDays says.
    const permanent = b.status === 'actioned' && b.permanent === true;
    if (b.status === 'actioned' && (b.banDays !== undefined || permanent)) {
      // A person, or the sender of a message its recipient reported (the copy names them).
      const kind = found.rows[0].target_type;
      target = kind === 'user' ? userId(found.rows[0].target_id) : kind === 'message' ? ((await db.query('SELECT sender FROM report_messages WHERE report_id = $1', [id])).rows[0]?.sender ?? null) : null;
      if (!target) throw new HttpError(400, 'Askıya alma yalnızca kişi şikâyetinde ve göndereni bilinen mesaj şikâyetinde olur; kişiyi Kullanıcılar sayfasından askıya al');
      if (b.banDays !== undefined) {
        days = int(b.banDays, 1, 3650);
        if (!days) throw new HttpError(400, 'Gün 1–3650 olmalı');
      }
    }
    // remove: take the reported Anlar post or comment down (moments.mjs keeps the row for the record).
    const remove = b.status === 'actioned' && b.remove === true;
    const kind = found.rows[0].target_type;
    if (remove && kind !== 'moment' && kind !== 'comment') throw new HttpError(400, 'Kaldırma yalnızca an ve yorum şikâyetinde');
    if (remove)
      await db.query(`UPDATE ${kind === 'moment' ? 'moments' : 'moment_comments'} SET deleted_at = now(), removed_by = $2 WHERE id::text = $1 AND deleted_at IS NULL`, [
        found.rows[0].target_id,
        me.id,
      ]);
    const bannedUntil = days || permanent ? await ban(me, target, days, { permanent, reason: banReason(b.reason, found.rows[0].reason), reportId: id }) : null;
    const r = await db.query('UPDATE reports SET status = $2, handled_by = $3, handled_at = now() WHERE id = $1 RETURNING *', [id, b.status, me.id]);
    const rep = r.rows[0];
    return { report: { id: Number(rep.id), status: rep.status, handledAt: rep.handled_at }, bannedUntil, permanent };
  },

  async 'POST /api/admin/ban'(req) {
    const me = await staff(req);
    const b = await readJson(req);
    const permanent = b.permanent === true;
    const lift = b.days === null && !permanent;
    const days = lift || (permanent && b.days === undefined) ? null : int(b.days, 1, 3650);
    if (!lift && !(permanent && b.days === undefined) && !days) throw new HttpError(400, 'Gün 1–3650 olmalı');
    return { bannedUntil: await ban(me, userId(b.user), days, { permanent, reason: banReason(b.reason) }), permanent };
  },
};
