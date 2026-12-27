// Ekip cihazı ve Ekip test hesabı (docs/EKIP_TEST.md; owners, 22 Dec 2026). Panel › Kullanıcılar › the person's card ›
// Hesap ve güvenlik, for a Süper yönetici only (checked here too). All of them in one list: panel › Kullanıcılar › Ekip ve test.
//
//   GET  /api/admin/crew                               → { devices, accounts, max }
//        devices: every phone marked now, with its live accounts (people); accounts: every test account not deleted, the
//        running ones first. Read only: a change is made on the person's card.
//   GET  /api/admin/crew/user?id=                      → { devices, account, may, max, roles }
//        devices: the phones the person used, each with its live accounts and, on an Ekip cihazı, since when, who and why;
//        account: their test (role, since, who, why, ended) or null; may: { ok, why } whether they can be a test account.
//   POST /api/admin/crew/device  { user, device, on, reason }  → { on }   makes the phone an Ekip cihazı, or ends it
//   POST /api/admin/crew/account { user, role, reason }        → { role } makes the account a test account, or changes its role
//   POST /api/admin/crew/account/end { user, reason }          → { ended } the role goes; the wall stays (crew-rule.mjs)
//
// Ekip cihazı: auth.mjs refuseSecondAccount lets CREW_DEVICE_MAX live accounts be opened on it. The mark sits on the
// server's own record of the phone (device_registry), found again by the ids the phone's system keeps, so a reinstall of
// the app keeps it; a factory reset, or an app signed with another key, is a new record without it. Ending it deletes
// nothing: the accounts opened there stay and can sign in, only no new one can be opened.
//
// Ekip test hesabı: an account opened on an Ekip cihazı that has no real money, agency or exchange with a real person.
// Its role is set on the account itself, so the app shows it as anyone's: a host is a verified woman and a streamer at
// once, an agency owner gets an approved agency, a VIP the top VIP level. Another role puts the account's own values back
// first. Who made it, when and why goes to the person's log (sanction_audit_logs) like the other corrections.
import { HttpError, LIVE_SANCTION, auth, db, env, publicNoOf, readJson, tx, userId } from './core.mjs';
import { CREW_DEVICE_MAX, crewSql, notCrew } from './crew-rule.mjs';
import { audit } from './sanctions.mjs';
import { isPanelActor, panelDetail, superAdmin } from './panel.mjs';
import { approveAgency, setStatus, unlinkStreamer } from './agency-ops.mjs';
import { insertAgency } from './agency.mjs';
import { topPoints } from './levels.mjs';
import { endRings } from './match-rings.mjs';
import { nextMonthStart } from './vip-month.mjs';

/** The roles a test account may try, as the panel names them. */
const CREW_ROLES = { member: 'Normal üye', host: 'Yayıncı', agency: 'Ajans sahibi', vip: 'VIP' };

const refuse = (status, code, why) => Object.assign(new HttpError(status, why), { extra: { code } });

async function owner(req) {
  const u = await auth(req);
  if (!superAdmin(u)) throw refuse(403, 'super_admin_required', 'Ekip cihazı ve test hesabını yalnız Süper yönetici yönetir');
  return u;
}
function reasonOf(v) {
  const reason = typeof v === 'string' ? v.trim().replace(/\s+/g, ' ') : '';
  if (reason.length < 5 || reason.length > 300) throw new HttpError(400, 'Gerekçe 5–300 karakter olmalı');
  return reason;
}
/** The account, locked: a gift, a join or a payment in flight ends first, and the next one sees what is decided here. */
async function lockPerson(c, id) {
  const u = (await c.query('SELECT * FROM users WHERE id = $1 AND deleted_at IS NULL FOR UPDATE', [id])).rows[0];
  if (!u || isPanelActor(id)) throw new HttpError(404, 'Kullanıcı bulunamadı');
  return u;
}

/** Accounts that count on a phone, as auth.mjs refuseSecondAccount counts them: live, with a way to sign in. */
const LIVE_ACCOUNT = `u.deleted_at IS NULL AND (EXISTS (SELECT 1 FROM auth_identities i WHERE i.user_id = u.id AND i.provider IN ('google', 'apple', 'email'))${env.PHONE_SIGN_IN === '1' ? ' OR u.phone IS NOT NULL' : ''})`;

const DEVICES = `SELECT d.id, d.platform, d.model, d.os_version, a.first_seen_at, a.last_seen_at,
         (SELECT count(*)::int FROM device_accounts x JOIN users u ON u.id = x.user_id WHERE x.device_id = d.id AND ${LIVE_ACCOUNT}) AS accounts,
         EXISTS (SELECT 1 FROM device_bans b JOIN user_sanctions s ON s.id = b.sanction_id WHERE b.device_registry_id = d.id AND ${LIVE_SANCTION}) AS banned,
         k.given_at, k.note, g.name AS given_name
    FROM device_accounts a JOIN device_registry d ON d.id = a.device_id
    LEFT JOIN crew_devices k ON k.device_id = d.id AND k.ended_at IS NULL LEFT JOIN users g ON g.id = k.given_by
   WHERE a.user_id = $1`;

/** The phones marked now, each with the accounts LIVE_ACCOUNT counts on it, the last one used first. */
const MARKED = `SELECT d.id, d.platform, d.model, d.os_version, d.last_seen_at, k.given_at, k.note, g.name AS given_name,
         EXISTS (SELECT 1 FROM device_bans b JOIN user_sanctions s ON s.id = b.sanction_id WHERE b.device_registry_id = d.id AND ${LIVE_SANCTION}) AS banned,
         (SELECT coalesce(json_agg(json_build_object('id', u.id, 'name', u.name, 'publicNo', u.public_no::text, 'lastSeenAt', x.last_seen_at) ORDER BY x.last_seen_at DESC, u.id), '[]')
            FROM device_accounts x JOIN users u ON u.id = x.user_id WHERE x.device_id = d.id AND ${LIVE_ACCOUNT}) AS people
    FROM crew_devices k JOIN device_registry d ON d.id = k.device_id LEFT JOIN users g ON g.id = k.given_by
   WHERE k.ended_at IS NULL ORDER BY k.given_at DESC, k.id DESC`;

/** The test accounts with who made and ended each; `where` picks which. */
const testsSql = (where) => `SELECT ca.*, u.name, u.public_no, m.name AS made_name, e.name AS ended_name
    FROM crew_accounts ca JOIN users u ON u.id = ca.user_id LEFT JOIN users m ON m.id = ca.made_by LEFT JOIN users e ON e.id = ca.ended_by WHERE ${where}`;

/** A panel user's own name (panel.mjs panelUser writes "Finance Control · <name>"). */
const nameOf = (v) => (v ? String(v).replace(/^Finance Control · /, '') : null);

const testOf = (a) => ({ role: a.role, roleName: CREW_ROLES[a.role], since: a.made_at, roleAt: a.role_at, by: nameOf(a.made_name), note: a.note, endedAt: a.ended_at, endedBy: nameOf(a.ended_name) });
const markOf = (d) => ({ since: d.given_at, by: nameOf(d.given_name), note: d.note });

// --- Who may be a test account -------------------------------------------------------------------------------------
/**
 * Why account `u` can't be a test account (sentences for the panel; none: it can). An account that was one before has
 * stayed behind the wall since, so only the phone is asked again.
 */
export async function crewBlocks(q, u) {
  const why = [];
  const r = (
    await q.query(
      `SELECT ${crewSql('$1::uuid')} AS before,
              (SELECT EXISTS (SELECT 1 FROM crew_devices k WHERE k.device_id = f.device_id AND k.ended_at IS NULL)
                 FROM (SELECT device_id FROM device_accounts WHERE user_id = $1 ORDER BY first_seen_at, device_id LIMIT 1) f) AS on_crew,
              EXISTS (SELECT 1 FROM purchases p WHERE p.user_id = $1 AND NOT p.sandbox AND p.platform <> 'test')
                OR EXISTS (SELECT 1 FROM vip_subscriptions v WHERE v.user_id = $1 AND NOT v.test)
                OR EXISTS (SELECT 1 FROM coin_transfers t WHERE t.to_user = $1 OR t.from_user = $1)
                OR EXISTS (SELECT 1 FROM store_orders o WHERE o.user_id = $1 AND o.status NOT IN ('failed', 'expired')) AS paid,
              EXISTS (SELECT 1 FROM withdrawals w WHERE w.user_id = $1) AS withdrew,
              EXISTS (SELECT 1 FROM agency_streamers s WHERE s.streamer_id = $1)
                OR EXISTS (SELECT 1 FROM agencies a WHERE a.owner_id = $1 AND a.status <> 'rejected')
                OR EXISTS (SELECT 1 FROM agency_assistants s WHERE s.user_id = $1 AND (s.ended_at IS NULL OR s.accepted_at IS NOT NULL))
                OR EXISTS (SELECT 1 FROM agency_requests x WHERE x.user_id = $1 AND x.status = 'pending')
                OR EXISTS (SELECT 1 FROM bd_assignments b WHERE b.bd_id = $1)
                OR EXISTS (SELECT 1 FROM staff_assignments s WHERE s.user_id = $1 AND s.revoked_at IS NULL) AS agency,
              EXISTS (SELECT 1 FROM ledger l WHERE l.user_id = $1 AND l.counterparty IS NOT NULL AND ${notCrew('l.counterparty')})
                OR EXISTS (SELECT 1 FROM gift_events g WHERE g.sender = $1 AND ${notCrew('g.recipient')})
                OR EXISTS (SELECT 1 FROM gift_events g WHERE g.recipient = $1 AND ${notCrew('g.sender')})
                OR EXISTS (SELECT 1 FROM entitlements e WHERE e.user_id = $1 AND e.giver IS NOT NULL AND e.giver <> $1 AND ${notCrew('e.giver')})
                OR EXISTS (SELECT 1 FROM entitlements e WHERE e.giver = $1 AND e.user_id <> $1 AND ${notCrew('e.user_id')})
                OR EXISTS (SELECT 1 FROM referrals f WHERE f.status = 'paid' AND $1 IN (f.invitee_id, f.inviter_id)) AS exchanged,
              EXISTS (SELECT 1 FROM bonds b WHERE $1 IN (b.a, b.b) AND b.status IN ('pending', 'active') AND ${notCrew('CASE WHEN b.a = $1 THEN b.b ELSE b.a END')}) AS bond,
              EXISTS (SELECT 1 FROM family_members m JOIN families f ON f.id = m.family_id
                       WHERE m.user_id = $1 AND (${notCrew('f.leader')} AND f.leader <> $1 OR EXISTS (SELECT 1 FROM family_members o WHERE o.family_id = m.family_id AND o.user_id <> $1 AND ${notCrew('o.user_id')}))) AS family,
              EXISTS (SELECT 1 FROM calls k WHERE $1 IN (k.caller, k.callee) AND k.status IN ('ringing', 'live')) AS calling`,
      [u.id],
    )
  ).rows[0];
  if (!r.on_crew) why.push('Hesap bir Ekip cihazında açılmamış: önce telefonu Ekip cihazı yap, hesabı o telefonda aç.');
  if (r.before) return why;
  if (u.role === 'coins_bank') why.push('Coins Bank hesabı test hesabı olamaz.');
  else if (u.role !== 'user') why.push('Yönetici ya da moderatör hesabı test hesabı olamaz.');
  if (r.paid) why.push('Bu hesapla gerçek ödeme yapılmış ya da Coins Bank işlemi var.');
  if (r.withdrew) why.push('Bu hesabın para çekme kaydı var.');
  if (r.agency) why.push('Bu hesabın gerçek bir ajansla bağı var (yayıncı, sahip, asistan, başvuru ya da ekip görevi).');
  if (r.exchanged) why.push('Bu hesapla gerçek kişiler arasında hediye, jeton ya da davet ödülü geçmiş.');
  if (r.bond) why.push('Bu hesabın gerçek bir kişiyle bağı ya da ilişkisi var; önce bitmeli.');
  if (r.family) why.push('Bu hesap gerçek bir ailede; önce ayrılmalı.');
  if (r.calling) why.push('Bu hesap şu an bir görüşmede; bitince yeniden dene.');
  return why;
}

// --- Roles ---------------------------------------------------------------------------------------------------------
/** What each role does to the account, and how it is undone from `saved` (what the account had before). */
const ROLES = {
  member: { on: async () => ({}), off: async () => {} },
  host: {
    // A verified woman, a streamer at once (streamer-rule.mjs streamerSql): no face check, no days to pick an agency.
    async on(c, u) {
      await c.query("UPDATE users SET gender = 'Kadın', woman_verified_at = now(), woman_check_open = false WHERE id = $1", [u.id]);
      return { gender: u.gender ?? null, womanVerifiedAt: u.woman_verified_at ?? null };
    },
    async off(c, u, saved) {
      await unlinkStreamer(c, u.id, 'crew_role');
      await c.query('UPDATE users SET gender = $2, woman_verified_at = $3 WHERE id = $1', [u.id, saved.gender ?? null, saved.womanVerifiedAt ?? null]);
    },
  },
  agency: {
    // An approved agency of their own; the one from an earlier try is opened again, with its streamers.
    async on(c, u, actor) {
      const had = (await c.query("SELECT * FROM agencies WHERE owner_id = $1 AND status = 'suspended' FOR UPDATE", [u.id])).rows[0];
      if (had) {
        await setStatus(c, had, 'approved', actor, 'Ekip test hesabı: ajans sahibi rolü');
        return {};
      }
      const a = await insertAgency(c, { name: `Test Ajansı ${publicNoOf(u) ?? ''}`.trim(), description: 'Ekip test ajansı' }, { parent: null, owner: u.id, actor, status: 'pending', pendingWith: 'center' });
      await approveAgency(c, a, actor, 'Ekip test hesabı: ajans sahibi rolü');
      return {};
    },
    async off(c, u, saved, actor) {
      const a = (await c.query("SELECT * FROM agencies WHERE owner_id = $1 AND status = 'approved' FOR UPDATE", [u.id])).rows[0];
      if (a) await setStatus(c, a, 'suspended', actor, 'Ekip test hesabı: rol değişti');
    },
  },
  vip: {
    // The top VIP level of Seviye ayarları. vip-month.mjs carries a test account's month on without judging it.
    async on(c, u) {
      await c.query(
        `UPDATE users SET svip_xp = greatest(svip_xp, $2), vip_period_start = coalesce(vip_period_start, now()), vip_eval_at = coalesce(vip_eval_at, $3),
                vip_period_level = 0, vip_first = true, vip_misses = 0 WHERE id = $1`,
        [u.id, topPoints('vip'), nextMonthStart(Date.now())],
      );
      return { svipXp: Number(u.svip_xp), start: u.vip_period_start, evalAt: u.vip_eval_at, level: u.vip_period_level, first: u.vip_first, misses: u.vip_misses };
    },
    async off(c, u, saved) {
      await c.query('UPDATE users SET svip_xp = $2, vip_period_start = $3, vip_eval_at = $4, vip_period_level = $5, vip_first = $6, vip_misses = $7 WHERE id = $1', [
        u.id,
        saved.svipXp ?? 0,
        saved.start ?? null,
        saved.evalAt ?? null,
        saved.level ?? 0,
        saved.first ?? true,
        saved.misses ?? 0,
      ]);
    },
  },
};

/** What is left waiting between a new test account and real people, none of it money: gone quietly. */
async function clearWaiting(c, id) {
  await c.query("UPDATE referrals SET status = 'refused', reason = 'staff', settled_at = now() WHERE status = 'pending' AND $1 IN (invitee_id, inviter_id)", [id]);
  await c.query('DELETE FROM family_invites WHERE $1 IN (user_id, invited_by)', [id]);
  await c.query('DELETE FROM match_queue WHERE user_id = $1', [id]);
  await endRings(c, [id]);
}

/** Their rooms, seats and profile show the account as it is now (economy.mjs, as after a gender correction). */
const announce = (id) => void import('./economy.mjs').then((m) => m.announceLook(id)).catch(() => {});

export const crewRoutes = {
  async 'GET /api/admin/crew'(req) {
    await owner(req);
    const [devices, accounts] = await Promise.all([db.query(MARKED), db.query(`${testsSql('u.deleted_at IS NULL')} ORDER BY ca.ended_at IS NOT NULL, ca.role_at DESC, ca.user_id`)]);
    return {
      devices: devices.rows.map((d) => ({
        id: Number(d.id),
        platform: d.platform,
        model: d.model,
        os: d.os_version,
        lastSeenAt: d.last_seen_at,
        banned: d.banned,
        accounts: d.people.length,
        people: d.people,
        crew: markOf(d),
      })),
      accounts: accounts.rows.map((a) => ({ id: a.user_id, name: a.name, publicNo: publicNoOf(a), ...testOf(a) })),
      max: CREW_DEVICE_MAX,
    };
  },

  async 'GET /api/admin/crew/user'(req, url) {
    await owner(req);
    const id = userId(url.searchParams.get('id'));
    const u = (await db.query('SELECT * FROM users WHERE id = $1 AND deleted_at IS NULL', [id])).rows[0];
    if (!u || isPanelActor(id)) throw new HttpError(404, 'Kullanıcı bulunamadı');
    const [devices, account, why] = await Promise.all([
      db.query(`${DEVICES} ORDER BY a.last_seen_at DESC, d.id DESC LIMIT 50`, [id]),
      db.query(testsSql('ca.user_id = $1'), [id]),
      crewBlocks(db, u),
    ]);
    const a = account.rows[0];
    return {
      devices: devices.rows.map((d) => ({
        id: Number(d.id),
        platform: d.platform,
        model: d.model,
        os: d.os_version,
        firstSeenAt: d.first_seen_at,
        lastSeenAt: d.last_seen_at,
        accounts: d.accounts,
        banned: d.banned,
        crew: d.given_at ? markOf(d) : null,
      })),
      account: a ? testOf(a) : null,
      may: { ok: !why.length, why },
      max: CREW_DEVICE_MAX,
      roles: Object.entries(CREW_ROLES).map(([key, name]) => ({ key, name })),
    };
  },

  async 'POST /api/admin/crew/device'(req) {
    const me = await owner(req);
    const b = await readJson(req);
    const id = userId(b.user);
    const device = Number(b.device);
    if (!Number.isSafeInteger(device) || device < 1) throw new HttpError(400, 'Telefon seçilmedi');
    if (typeof b.on !== 'boolean') throw new HttpError(400, 'Açık ya da kapalı seç');
    const reason = reasonOf(b.reason);
    await tx(async (c) => {
      // The sign-ups on this phone wait for the same lock (auth.mjs refuseSecondAccount).
      await c.query('SELECT pg_advisory_xact_lock(hashtext($1))', [`device_account:${device}`]);
      const d = (await c.query(`${DEVICES} AND d.id = $2`, [id, device])).rows[0];
      if (!d) throw new HttpError(404, 'Bu kişinin böyle bir telefonu yok');
      if (b.on === !!d.given_at) throw new HttpError(409, b.on ? 'Bu telefon zaten Ekip cihazı' : 'Bu telefon Ekip cihazı değil');
      if (b.on) {
        if (d.platform !== 'android' && d.platform !== 'ios') throw new HttpError(409, 'Yalnız telefonlar Ekip cihazı olabilir');
        if (d.banned) throw new HttpError(409, 'Bu telefon yasaklı; önce yasak kalkmalı');
        await c.query('INSERT INTO crew_devices (device_id, note, given_by) VALUES ($1, $2, $3)', [device, reason, me.id]);
      } else {
        await c.query('UPDATE crew_devices SET ended_at = now(), ended_by = $2, end_note = $3 WHERE device_id = $1 AND ended_at IS NULL', [device, me.id, reason]);
      }
      await audit(c, { actor: me.id, role: me.role, action: b.on ? 'crew_device_on' : 'crew_device_off', target: id, device, detail: { reason, model: d.model, accounts: d.accounts, ...panelDetail(me) } });
    });
    return { on: b.on };
  },

  async 'POST /api/admin/crew/account'(req) {
    const me = await owner(req);
    const b = await readJson(req);
    const id = userId(b.user);
    if (!Object.hasOwn(CREW_ROLES, b.role)) throw new HttpError(400, 'Rol seç: normal üye, yayıncı, ajans sahibi ya da VIP');
    const reason = reasonOf(b.reason);
    await tx(async (c) => {
      const u = await lockPerson(c, id);
      const had = (await c.query('SELECT * FROM crew_accounts WHERE user_id = $1 FOR UPDATE', [id])).rows[0];
      const running = had && !had.ended_at ? had : null;
      if (running?.role === b.role) throw new HttpError(409, `Bu hesap zaten ${CREW_ROLES[b.role]} rolünde`);
      // A role change asks nothing again: the account is behind the wall already.
      if (!running) {
        const why = await crewBlocks(c, u);
        if (why.length) throw refuse(409, 'crew_not_allowed', why.join(' '));
      }
      if (!had) {
        await c.query('INSERT INTO crew_accounts (user_id, role, note, made_by) VALUES ($1, $2, $3, $4)', [id, b.role, reason, me.id]);
        await clearWaiting(c, id);
      }
      if (running) await ROLES[running.role].off(c, u, running.saved ?? {}, me.id);
      const now = (await c.query('SELECT * FROM users WHERE id = $1', [id])).rows[0];
      const saved = await ROLES[b.role].on(c, now, me.id);
      await c.query('UPDATE crew_accounts SET role = $2, note = $3, role_at = now(), ended_at = NULL, ended_by = NULL, saved = $4 WHERE user_id = $1', [id, b.role, reason, JSON.stringify(saved)]);
      await audit(c, { actor: me.id, role: me.role, action: running ? 'crew_role' : 'crew_account', target: id, detail: { before: running?.role ?? null, after: b.role, reason, ...panelDetail(me) } });
    });
    announce(id);
    return { role: b.role };
  },

  async 'POST /api/admin/crew/account/end'(req) {
    const me = await owner(req);
    const b = await readJson(req);
    const id = userId(b.user);
    const reason = reasonOf(b.reason);
    await tx(async (c) => {
      const u = await lockPerson(c, id);
      const had = (await c.query('SELECT * FROM crew_accounts WHERE user_id = $1 AND ended_at IS NULL FOR UPDATE', [id])).rows[0];
      if (!had) throw new HttpError(409, 'Bu hesapta süren bir test yok');
      await ROLES[had.role].off(c, u, had.saved ?? {}, me.id);
      await c.query("UPDATE crew_accounts SET ended_at = now(), ended_by = $2, saved = '{}' WHERE user_id = $1", [id, me.id]);
      await audit(c, { actor: me.id, role: me.role, action: 'crew_end', target: id, detail: { before: had.role, reason, ...panelDetail(me) } });
    });
    announce(id);
    return { ended: true };
  },
};
