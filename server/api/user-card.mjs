// Kişi kartı (owners, 17 Dec 2026: "kişiyi ara yapınca her şeyini görebilmeliyiz. rütbe vip yankı seviyesi eksiksiz
// yönetim panelinden ulaşabilmeliyiz"). Panel › Kullanıcılar opens one person's card from their row: everything the
// app knows about them in one read, each part from the code the app itself decides with, never a sum of its own:
//
//   GET /api/admin/users/card?id=   (admin) → { user, levels, room, subscription, ties, wallet, loads, sanctions, verify }
//
// - Rütbe: rank-privileges.mjs membershipOf (tier, end, status) and the tier's name as Seviye ayarları set it.
// - VIP: vip-month.mjs monthOf (level, the month's points, its keep amount, Yükseltme koruma dönemi).
// - Cömertlik and Yankı: wealth-points.mjs levelPointsBoth (the points /api/me and profiles read, level drops off)
//   and the levels, groups and next level's points of the live Seviye ayarları (levels.mjs), not the compiled tables.
// - Oda: the owner's room XP and the live room levels (levels.mjs roomLevelOf, roomPoints).
// - Money: the balance by coin channel (wallet.mjs CHANNELS), diamonds (diamondState), and the loads: store purchases
//   (Google Play, App Store, the web store's card payments) and Jeton Noktası sales and management loads.
// People appear by their own number (publicNo), never by the server's ids, apart from the card's own `user.id` the
// panel already holds from the list.
import { treatSale } from './treat-sales.mjs';
import { HttpError, LIVE_SANCTION, SANCTION_SELECT, ageOf, auth, db, publicNoOf, sanctionView, subUntil, userId } from './core.mjs';
import { docsNow, pointsAt, roomLevelOf, roomPoints } from './levels.mjs';
import { levelPointsBoth } from './wealth-points.mjs';
import { monthOf } from './vip-month.mjs';
import { membershipOf } from './rank-privileges.mjs';
import { CHANNELS, diamondState } from './wallet.mjs';
import { roomCode } from './rooms.mjs';
import { familyRulesOf } from './live-registry.mjs';
import { live } from './live-settings.mjs';
import { installSourceOf } from './install-source-rules.mjs';
import { heartView, relLevelTable } from './relationship-rules.mjs';
import { verifyStateOf } from './verify.mjs';
import { maskedEmail, maskedPhone } from './phone-login.mjs';

const no = (v) => (v === null || v === undefined ? null : String(v));
const iso = (t) => (t ? new Date(t).toISOString() : null);
const num = (v) => Number(v ?? 0);
/** A date column as 'YYYY-MM-DD': pg reads it as local midnight, so the local parts (toISOString can be a day early). */
const dayOf = (d) => (d ? `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}` : null);

/**
 * A level system's standing for `points` by the live settings: level, its group's name (Cömertlik, Yankı), and the
 * next level with the points still missing (null at the top). The same "highest level whose points are reached"
 * as levels.mjs wealthLevel / charmLevel.
 */
export function standingOf(system, points, docs = docsNow()) {
  const levels = docs[system].levels;
  const p = Math.max(0, Number(points) || 0);
  let level = 0;
  for (const l of levels) if (p >= l.points) level = l.level;
  const group = (docs[system].groups ?? []).find((g) => level >= g.from && level <= g.to)?.name ?? null;
  const top = levels.at(-1).level;
  const nextPoints = level < top ? pointsAt(system, level + 1, docs) : null;
  return { level, group, points: p, next: nextPoints === null ? null : { level: level + 1, points: nextPoints, need: Math.max(0, nextPoints - p) } };
}

/** The room level standing of an owner's room XP (Lv.1–15 by the live room levels). */
export function roomStandingOf(xp, docs = docsNow()) {
  const p = Math.max(0, Number(xp) || 0);
  const level = roomLevelOf(p, docs);
  const starts = roomPoints(docs);
  const next = level < starts.length ? { level: level + 1, points: starts[level], need: Math.max(0, starts[level] - p) } : null;
  return { level, points: p, next };
}

/** Store purchase platforms as the panel names them (purchases.platform). */
const PLATFORM = { android: 'google', ios: 'apple', web: 'web', test: 'test' };

/** `full`: the panel's Süper yönetici, who reads the sign-in address and number whole; the others see them masked. */
async function cardOf(id, full) {
  const u = (await db.query('SELECT * FROM users WHERE id = $1', [id])).rows[0];
  if (!u || u.deleted_at) throw new HttpError(404, 'Kullanıcı bulunamadı');
  const one = (sql, args = [id]) => db.query(sql, args).then((r) => r.rows[0] ?? null);
  const all = (sql, args = [id]) => db.query(sql, args).then((r) => r.rows);
  const docs = docsNow();
  const [seen, signIn, room, agency, ownAgency, family, rel, bonds, sub, lots, diamonds, purchases, points, transfers, sanctions, sanctionCount, rank, vip, verify, source, grant] = await Promise.all([
    // Sessions go when an account is banned or signs out; its devices' rows (device_accounts) keep the time too.
    one(`SELECT greatest((SELECT max(last_seen_at) FROM sessions WHERE user_id = $1), (SELECT max(last_seen_at) FROM device_accounts WHERE user_id = $1)) AS at`),
    all('SELECT provider, email FROM auth_identities WHERE user_id = $1 ORDER BY provider'),
    one('SELECT r.id, r.title, r.closed_at FROM rooms r WHERE r.owner = $1 ORDER BY (r.closed_at IS NULL) DESC, r.created_at DESC LIMIT 1'),
    one(`SELECT a.name, a.code, s.method, s.joined_at FROM agency_streamers s JOIN agencies a ON a.id = s.agency_id
          WHERE s.streamer_id = $1 AND s.ended_at IS NULL ORDER BY s.joined_at DESC LIMIT 1`),
    one("SELECT a.name, a.code, a.status FROM agencies a WHERE a.owner_id = $1 ORDER BY (a.status = 'approved') DESC, a.created_at DESC LIMIT 1"),
    one('SELECT f.id, f.name, m.rank, m.joined_at FROM family_members m JOIN families f ON f.id = m.family_id WHERE m.user_id = $1'),
    one(`SELECT b.id, b.xp, b.accepted_at, p.name AS partner_name, p.public_no AS partner_no
           FROM relationship_members m JOIN bonds b ON b.id = m.bond_id
           JOIN users p ON p.id = CASE WHEN b.a = $1 THEN b.b ELSE b.a END
          WHERE m.user_id = $1 AND b.status = 'active'`),
    one("SELECT count(*) FILTER (WHERE kind <> 'cift')::int AS n FROM bonds WHERE (a = $1 OR b = $1) AND status = 'active'"),
    one("SELECT platform, product_id, expires_at, auto_renewing FROM vip_subscriptions WHERE user_id = $1 AND state = 'active' AND NOT test ORDER BY expires_at DESC LIMIT 1"),
    all('SELECT channel, sum(amount) AS got, sum(remaining) AS remaining FROM coin_lots WHERE user_id = $1 GROUP BY channel'),
    diamondState(db, id),
    // Sandbox and test purchases are no one's money: left out.
    all(`SELECT platform, count(*) FILTER (WHERE status = 'credited')::int AS n, coalesce(sum(coins + bonus + extra) FILTER (WHERE status = 'credited'), 0) AS coins,
                coalesce(sum(price_tl) FILTER (WHERE status = 'credited'), 0) AS tl, count(*) FILTER (WHERE status = 'refunded')::int AS refunded,
                max(created_at) AS last
           FROM purchases WHERE user_id = $1 AND NOT sandbox AND platform <> 'test' GROUP BY platform`),
    levelPointsBoth(db, [id]),
    // Jeton Noktası: a bank's sales and management's loads through a bank; a load taken back (coin_transfers.reverses) apart.
    one(`SELECT count(*) FILTER (WHERE x.id IS NULL)::int AS n, coalesce(sum(t.coins) FILTER (WHERE x.id IS NULL), 0) AS coins,
                coalesce(sum(t.value_tl) FILTER (WHERE x.id IS NULL), 0) AS tl, count(*) FILTER (WHERE x.id IS NOT NULL)::int AS reversed,
                max(t.created_at) FILTER (WHERE x.id IS NULL) AS last
           FROM coin_transfers t LEFT JOIN coin_transfers x ON x.reverses = t.id
          WHERE t.to_user = $1 AND t.kind IN ('bank_sale', 'admin_load') AND NOT ${treatSale('t')}`),
    all(`${SANCTION_SELECT} WHERE ${LIVE_SANCTION} AND s.user_id = $1 ORDER BY s.is_permanent DESC, s.expires_at DESC NULLS FIRST, s.id DESC`),
    one('SELECT count(*)::int AS n FROM user_sanctions WHERE user_id = $1'),
    membershipOf(db, id),
    monthOf(db, u),
    verifyStateOf(id, u),
    installSourceOf(db, id),
    one('SELECT used_at IS NOT NULL AS on, phone, expires_at FROM phone_logins WHERE user_id = $1 AND (used_at IS NOT NULL OR expires_at > now())'),
  ]);
  const both = points.get(id) ?? { wealth: 0, charm: 0 };
  const tier = rank.tier ? docs.noble.levels.find((l) => l.level === Number(rank.tier)) : null;
  const ranks = familyRulesOf(live()).ranks;
  const subEnd = subUntil(u);
  const buy = (key) => {
    const r = purchases.find((x) => PLATFORM[x.platform] === key);
    return { count: r?.n ?? 0, coins: num(r?.coins), tl: num(r?.tl), refunded: r?.refunded ?? 0, last: iso(r?.last) };
  };
  const loads = { google: buy('google'), apple: buy('apple'), web: buy('web'), jetonNoktasi: { count: transfers.n, coins: num(transfers.coins), tl: num(transfers.tl), reversed: transfers.reversed, last: iso(transfers.last) } };
  const total = ['google', 'apple', 'web', 'jetonNoktasi'].reduce((s, k) => ({ count: s.count + loads[k].count, coins: s.coins + loads[k].coins, tl: s.tl + loads[k].tl }), { count: 0, coins: 0, tl: 0 });
  return {
    user: {
      id: u.id,
      publicNo: publicNoOf(u),
      name: u.name,
      username: u.username ?? null,
      role: u.role,
      gender: u.gender ?? null,
      // The birth date (users.birth_date is a date) and the age the app shows; the panel corrects it (admin.mjs).
      birthDate: dayOf(u.birth_date),
      age: u.birth_date ? ageOf(u.birth_date) : null,
      signIn: [...signIn.map((x) => x.provider), ...(u.phone ? ['phone'] : [])],
      // Hangi adresle girdiği (owners, 1 Jan 2027: support tells someone who reset their phone which account to pick).
      signInWays: [
        ...signIn.map((x) => ({ way: x.provider, address: full ? x.email : maskedEmail(x.email) })),
        ...(u.phone ? [{ way: 'phone', address: full ? u.phone : maskedPhone(u.phone) }] : []),
      ],
      // Telefonla giriş tanımla (phone-login.mjs): on once a code proved the number; before that the number and its last day.
      phoneLogin: { on: !!grant?.on, phone: full ? (grant?.phone ?? null) : maskedPhone(grant?.phone), until: grant && !grant.on ? iso(grant.expires_at) : null },
      createdAt: iso(u.created_at),
      // Where the install came from, as Google Play said it at the sign-up (install-source.mjs); null: not known.
      source: source && { ...source, at: iso(source.at) },
      lastSeenAt: iso(seen?.at),
      // Online as the app counts it (privacy.mjs presenceOf): seen in the last 5 minutes.
      online: !!seen?.at && Date.now() - new Date(seen.at).getTime() < 5 * 60_000,
    },
    levels: {
      noble: { tier: rank.tier, name: tier?.name ?? null, status: rank.status, until: iso(rank.until), source: rank.source, endedAt: iso(rank.endedAt), suspension: rank.suspension },
      vip: {
        level: vip.level,
        // Purchase points in all (users.svip_xp, the level's) and this month's, with the month's judgement.
        points: num(u.svip_xp),
        next: vip.next,
        month: vip.active
          ? { first: vip.first, periodLevel: vip.periodLevel, points: vip.points, keep: vip.keep, kept: vip.kept, misses: vip.misses, evalAt: vip.evalAt, protection: vip.extension }
          : null,
      },
      wealth: standingOf('wealth', both.wealth, docs),
      charm: standingOf('charm', both.charm, docs),
    },
    room: room ? { code: publicNoOf(u) ?? roomCode(room.id), title: room.title ?? null, open: !room.closed_at, ...roomStandingOf(u.room_xp, docs) } : null,
    subscription: { active: !!subEnd, until: subEnd ?? iso(u.vip_sub_until), store: sub ? { platform: PLATFORM[sub.platform] ?? sub.platform, product: sub.product_id, autoRenewing: sub.auto_renewing } : null },
    ties: {
      agency: agency ? { name: agency.name, code: agency.code, method: agency.method, joinedAt: iso(agency.joined_at) } : null,
      ownAgency: ownAgency ? { name: ownAgency.name, code: ownAgency.code, status: ownAgency.status } : null,
      family: family ? { id: Number(family.id), name: family.name, rank: family.rank, rankName: ranks.find((r) => r.id === family.rank)?.name ?? family.rank, joinedAt: iso(family.joined_at) } : null,
      relationship: rel ? { partner: { name: rel.partner_name, publicNo: no(rel.partner_no) }, since: iso(rel.accepted_at), heart: heartView(rel.xp, relLevelTable(live())) } : null,
      bonds: bonds?.n ?? 0,
    },
    wallet: {
      coins: num(u.coins),
      ...diamonds,
      // The balance by where its coins came from (coin_lots), the label the app shows; got: all that came that way.
      channels: lots
        .map((x) => ({ channel: x.channel, label: CHANNELS[x.channel]?.label ?? x.channel, remaining: num(x.remaining), got: num(x.got) }))
        .sort((a, b) => b.remaining - a.remaining || b.got - a.got),
    },
    loads: { ...loads, total },
    sanctions: { live: sanctions.map(sanctionView), count: sanctionCount?.n ?? 0 },
    verify,
  };
}

export const userCardRoutes = {
  async 'GET /api/admin/users/card'(req, url) {
    const me = await auth(req);
    if (me.role !== 'admin') throw new HttpError(403, 'Yönetici hesabı gerekli');
    return cardOf(userId(url.searchParams.get('id')), me.panel?.role === 'super_admin');
  },
};
