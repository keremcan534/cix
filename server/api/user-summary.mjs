// Ana panel › Kullanıcılar (owners, 20 Dec 2026: "toplam kayıt, toplam ajans, toplam ajanssız kadın, toplam erkek sayısı,
// toplam geri dönen kullanıcı sayısı bunların yüzdeleri gibi önemli metrikleri yazalım"): the app's people in counts.
//
//   GET /api/admin/users/summary   (admin) → { asOf, users, women, men, agencies, active, returned, week, paying }
//
// Read only, counts alone (nobody's name or ID); the panel works out the percentages. Who counts: accounts that are
// open now and are people of the app (role user). Deleted accounts, staff, the panel's own accounts, Coins Bank
// accounts, the smoke-test accounts (admin.mjs TEST_ACCOUNT), Test hesapları (Canlı ayarlar › test_ids) and the team's
// test accounts (crew-rule.mjs) don't. Nor does someone who left at the sign-up form (owners, 29 Dec 2026): those are
// `users.unfinished`, apart (signup-unfinished.mjs erases them after a day).
//
// Days are Turkey's. The app keeps when someone was last seen, not each day they came, so:
//   active    last seen today, and in the last 7 days
//   returned  last seen on a later day than the one they signed up; `of`: those who signed up before today (today's
//             couldn't have come back yet)
//   week      last seen 7 or more days after the day they signed up; `of`: those who signed up 7 or more days ago
// "Exactly on day 1 / day 7" needs each day's visits, which nothing records, so it isn't given.
import { treatSale } from './treat-sales.mjs';
import { HttpError, auth, db, unfinishedSql } from './core.mjs';
import { crewSql, notCrew } from './crew-rule.mjs';
import { TEST_ACCOUNT } from './admin.mjs';
import { testIdsOf } from './live-registry.mjs';
import { live } from './live-settings.mjs';
import { agencyAssistantSql, agencyOwnerSql, agencyStreamerSql } from './streamer-rule.mjs';

const day = (x) => `(${x} AT TIME ZONE 'Europe/Istanbul')::date`;

/** Accounts of the app's people, the unfinished sign-ups too, over alias `u`; $1: the Test hesapları's app IDs (text[]). */
export const ACCOUNT = `u.deleted_at IS NULL AND u.role = 'user' AND NOT (${TEST_ACCOUNT}) AND NOT (u.public_no::text = ANY($1::text[])) AND ${notCrew('u.id')}`;
/** People of the app: those whose sign-up is done. Same alias and $1. */
export const PERSON = `${ACCOUNT} AND NOT ${unfinishedSql('u')}`;

/**
 * When account `u` was last seen in the app: its sessions (the website's and an appeal's aside), its phones and its
 * last room. The last two stay when a sign-out deletes the session. Each is one step down an index.
 */
export const SEEN = `greatest(u.created_at,
  (SELECT max(s.last_seen_at) FROM sessions s WHERE s.user_id = u.id AND s.scope = 'full'),
  (SELECT max(d.last_seen_at) FROM device_accounts d WHERE d.user_id = u.id),
  (SELECT max(l.left_at) FROM presence_log l WHERE l.user_id = u.id))`;

const PEOPLE = `
  WITH p AS MATERIALIZED (
    SELECT u.gender, ${day('u.created_at')} AS born, ${day(SEEN)} AS seen, ${day('now()')} AS today,
           u.woman_verified_at IS NOT NULL AS verified, ${agencyStreamerSql('u.id')} AS streamer,
           (${agencyOwnerSql('u.id')} OR ${agencyAssistantSql('u.id')}) AS runs,
           EXISTS (SELECT 1 FROM purchases b WHERE b.user_id = u.id AND b.status = 'credited' AND b.platform <> 'test' AND NOT b.sandbox) AS store,
           EXISTS (SELECT 1 FROM coin_transfers t WHERE t.to_user = u.id
                     AND ((t.kind = 'bank_sale' AND NOT ${treatSale('t')}) OR (t.kind = 'admin_load' AND t.value_tl > 0 AND NOT EXISTS (SELECT 1 FROM coin_transfers r WHERE r.reverses = t.id)))) AS bank
      FROM users u WHERE ${PERSON})
  SELECT count(*) AS total,
         count(*) FILTER (WHERE born = today) AS new_today,
         count(*) FILTER (WHERE born = today - 1) AS new_yesterday,
         count(*) FILTER (WHERE born > today - 7) AS new_7,
         count(*) FILTER (WHERE born > today - 14 AND born <= today - 7) AS new_prev_7,
         count(*) FILTER (WHERE gender IS NULL) AS no_gender,
         count(*) FILTER (WHERE gender = 'Erkek') AS men,
         count(*) FILTER (WHERE gender = 'Kadın') AS women,
         count(*) FILTER (WHERE gender = 'Kadın' AND verified) AS women_verified,
         count(*) FILTER (WHERE gender = 'Kadın' AND streamer) AS women_streamers,
         count(*) FILTER (WHERE gender = 'Kadın' AND (streamer OR runs)) AS women_in_agency,
         count(*) FILTER (WHERE seen = today) AS active_today,
         count(*) FILTER (WHERE seen > today - 7) AS active_7,
         count(*) FILTER (WHERE born < today) AS returned_of,
         count(*) FILTER (WHERE born < today AND seen > born) AS returned,
         count(*) FILTER (WHERE born <= today - 7) AS week_of,
         count(*) FILTER (WHERE born <= today - 7 AND seen >= born + 7) AS week,
         count(*) FILTER (WHERE store OR bank) AS paying,
         count(*) FILTER (WHERE store) AS paying_store,
         count(*) FILTER (WHERE bank) AS paying_bank,
         (SELECT count(*) FROM users u WHERE ${ACCOUNT} AND ${unfinishedSql('u')}) AS unfinished
    FROM p`;

/** Approved agencies, those with at least one streamer, and the applications waiting; a test account's own aside. */
const AGENCIES = `
  SELECT count(*) FILTER (WHERE a.status = 'approved') AS total,
         count(*) FILTER (WHERE a.status = 'approved' AND EXISTS (SELECT 1 FROM agency_streamers s WHERE s.agency_id = a.id AND s.ended_at IS NULL AND s.contract = 'approved')) AS with_streamers,
         count(*) FILTER (WHERE a.status = 'pending') AS pending
    FROM agencies a LEFT JOIN users u ON u.id = a.owner_id
   WHERE u.id IS NULL OR NOT ((${TEST_ACCOUNT}) OR u.public_no::text = ANY($1::text[]) OR ${crewSql('u.id')})`;

export const userSummaryRoutes = {
  async 'GET /api/admin/users/summary'(req) {
    const me = await auth(req);
    if (me.role !== 'admin') throw new HttpError(403, 'Yönetici hesabı gerekli');
    const tests = [testIdsOf(live().testIds) ?? []];
    const [p, a] = (await Promise.all([db.query(PEOPLE, tests), db.query(AGENCIES, tests)])).map((r) => Object.fromEntries(Object.entries(r.rows[0]).map(([k, v]) => [k, Number(v)])));
    return {
      asOf: new Date().toISOString(),
      users: { total: p.total, today: p.new_today, yesterday: p.new_yesterday, last7: p.new_7, prev7: p.new_prev_7, noGender: p.no_gender, unfinished: p.unfinished },
      women: { total: p.women, verified: p.women_verified, inAgency: p.women_in_agency, streamers: p.women_streamers, noAgency: p.women - p.women_in_agency },
      men: { total: p.men },
      agencies: { total: a.total, withStreamers: a.with_streamers, pending: a.pending },
      active: { today: p.active_today, last7: p.active_7 },
      returned: { count: p.returned, of: p.returned_of },
      week: { count: p.week, of: p.week_of },
      paying: { total: p.paying, store: p.paying_store, coinsBank: p.paying_bank },
    };
  },
};
