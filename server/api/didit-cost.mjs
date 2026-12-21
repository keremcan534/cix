// Ana panel › Didit (yüz doğrulama) maliyeti (owners, 21 Dec 2026: "didit için ana ekranda bir maliyet yeri yapalım
// ayrıca kullanıcı başına ödediğimiz bütün miktarı da yazalım bugüne dek"): what the verification sessions opened with
// the provider cost, to date, by month and by account.
//
//   GET /api/admin/economy/didit   (admin)
//     → { asOf, first, price, usdTry, total, month, statuses, months, top }
//
// What counts: every identity_checks row of provider 'didit' (a session we opened), at the provider's list price
// (verify-rules.mjs PRICE_USD): a face check, an ID check, and the extra gender read when one was made (gender_estimate
// set). The same count the monthly budget (Canlı ayarlar › Aylık doğrulama bütçesi) stops new sessions at
// (verify.mjs spentThisMonth), so `month.usd` is what that budget sees. Test hesapları count too: their sessions are
// paid like anyone's. Rows the sweep deleted (a deleted account, a withdrawn consent) are gone, so the figures are at
// least what was spent, never more. Months are the database's, as the budget's. People by their app ID, never the
// server's id. Read only.
import { HttpError, auth, db } from './core.mjs';
import { live } from './live-settings.mjs';
import { PRICE_USD } from './verify-rules.mjs';

/** The accounts with the most checks the window lists. */
export const DIDIT_TOP = 20;

const n = (v) => Number(v ?? 0);
/** USD to four decimals (a check is 0,10–0,33 USD, so sums stay exact enough). */
const usd = (v) => Math.round(n(v) * 10_000) / 10_000;
/** A group's cost at the list prices: its face and ID checks and gender reads. */
export const costUsd = ({ face = 0, id = 0, gender = 0 }) => usd(n(face) * PRICE_USD.face + n(id) * PRICE_USD.id + n(gender) * PRICE_USD.gender);

/** The counts of a group of checks, over alias `i`. */
const COUNTS = `count(*)::int AS checks, count(*) FILTER (WHERE i.kind = 'face')::int AS face, count(*) FILTER (WHERE i.kind = 'id')::int AS id,
  count(i.gender_estimate)::int AS gender, count(DISTINCT i.user_id)::int AS people`;
const FROM = "FROM identity_checks i WHERE i.provider = 'didit'";

/** One group's figures: the counts, its cost and the cost per person. */
function group(r) {
  const x = { checks: n(r?.checks), face: n(r?.face), id: n(r?.id), gender: n(r?.gender), people: n(r?.people) };
  const cost = costUsd(x);
  return { ...x, usd: cost, perPersonUsd: x.people ? usd(cost / x.people) : 0 };
}

export const diditCostRoutes = {
  async 'GET /api/admin/economy/didit'(req) {
    const me = await auth(req);
    if (me.role !== 'admin') throw new HttpError(403, 'Yönetici hesabı gerekli');
    const s = live();
    const [total, month, statuses, months, top] = await Promise.all([
      db.query(`SELECT ${COUNTS}, min(i.created_at) AS first, now() AS as_of ${FROM}`),
      db.query(`SELECT ${COUNTS}, date_trunc('month', now()) AS from_at ${FROM} AND i.created_at >= date_trunc('month', now())`),
      db.query(`SELECT i.status, count(*)::int AS n ${FROM} GROUP BY 1`),
      db.query(`SELECT to_char(date_trunc('month', i.created_at), 'YYYY-MM') AS month, ${COUNTS} ${FROM} GROUP BY 1 ORDER BY 1 DESC`),
      db.query(
        `SELECT u.public_no::text AS public_no, u.name, u.deleted_at IS NOT NULL AS deleted, ${COUNTS},
                count(*) FILTER (WHERE i.status = 'approved')::int AS approved, max(i.created_at) AS last_at
           FROM identity_checks i JOIN users u ON u.id = i.user_id
          WHERE i.provider = 'didit'
          GROUP BY u.id ORDER BY count(*) DESC, max(i.created_at) DESC LIMIT ${DIDIT_TOP}`,
      ),
    ]);
    const t = total.rows[0];
    const m = month.rows[0];
    const budgetUsd = n(s.verifyMonthlyUsd);
    const thisMonth = group(m);
    return {
      asOf: t.as_of,
      first: t.first,
      price: { ...PRICE_USD },
      usdTry: n(s.usdTry),
      total: group(t),
      month: {
        ...thisMonth,
        from: m.from_at,
        budgetUsd,
        leftUsd: usd(Math.max(0, budgetUsd - thisMonth.usd)),
        share: budgetUsd > 0 ? Math.round((thisMonth.usd * 1000) / budgetUsd) / 10 : null,
      },
      statuses: Object.fromEntries(statuses.rows.map((r) => [r.status, r.n])),
      months: months.rows.map((r) => ({ month: r.month, ...group(r) })),
      top: top.rows.map((r) => {
        const g = group(r);
        return { publicNo: r.public_no, name: r.deleted ? null : r.name, deleted: r.deleted, checks: g.checks, face: g.face, id: g.id, gender: g.gender, approved: n(r.approved), usd: g.usd, lastAt: r.last_at };
      }),
    };
  },
};
