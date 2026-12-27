// Aile gücü (families.mjs statsOf and settlePower, the minute's count in family-admin.mjs) against a real Postgres:
// each member's gifts of the weeks before this one are stored once (family_members.power_settled, up to
// power_settled_to; migration 218) and only the gifts since are summed, while the family's power, this week's gifts
// and the level they give stay what the whole history gives, on the family's page and in the lists alike, also for a
// member the weekly move found busy (left behind, or never moved).
import { describe, test } from 'node:test';
import assert from 'node:assert/strict';

import { rnd, startApi } from './harness.mjs';

const h = startApi({ AUTO_MUTE_REFUSALS: '0' });
const { call, signUp } = h;
const q = (sql, args) => h.sql.query(sql, args);
const ok = async (p, what) => {
  const [st, j] = await p;
  assert.equal(st, 200, `${what}: ${j.error}`);
  return j;
};
const TZ = 'Europe/Istanbul';
const WEEK = `(date_trunc('week', now() AT TIME ZONE '${TZ}') AT TIME ZONE '${TZ}')`;
/** Where the stored part ends: the start of the week a day ago (a day for gifts still being written). */
const SETTLE_TO = `(date_trunc('week', (now() - interval '1 day') AT TIME ZONE '${TZ}') AT TIME ZONE '${TZ}')`;
/** What the whole history gives (the count before migration 218): every member's gifts since joining. */
async function truth(fid) {
  const r = (
    await q(
      `SELECT COALESCE(sum(g.total), 0)::bigint AS power, COALESCE(sum(g.total) FILTER (WHERE g.created_at >= ${WEEK}), 0)::bigint AS weekly
         FROM family_members fm JOIN gift_events g ON g.sender = fm.user_id AND g.created_at >= fm.joined_at WHERE fm.family_id = $1`,
      [fid],
    )
  ).rows[0];
  return { power: Number(r.power), weekly: Number(r.weekly) };
}
const page = async (s, id) => (await ok(call('GET', `/api/family?id=${id}`, null, s.session), 'aile')).family;
const listed = async (s, f) => (await ok(call('GET', `/api/families?q=${encodeURIComponent(f.name)}`, null, s.session), 'liste')).families.find((x) => x.id === f.id);
const stored = async (uid) =>
  (await q(`SELECT power_settled::bigint AS n, power_settled_to, power_settled_to = ${SETTLE_TO} AS at_horizon FROM family_members WHERE user_id = $1`, [uid])).rows[0];
let staff = null;
/** Staff's recount (the minute's count now, the weekly move included) until `done` holds. */
async function recount(done, what) {
  staff ??= await h.account('Güç Yöneticisi', 'admin');
  for (let i = 0; i < 40; i++) {
    await ok(call('POST', '/api/admin/families/recount', {}, staff.session), 'sayım');
    if (await done()) return;
    await new Promise((r) => setTimeout(r, 150));
  }
  assert.fail(`sayım olmadı: ${what}`);
}
/** Runs `fn` while a request of its own holds `uid`'s membership row: the weekly move leaves such a member for later. */
async function busy(uid, fn) {
  const c = await h.sql.connect();
  try {
    await c.query('BEGIN');
    await c.query('SELECT 1 FROM family_members WHERE user_id = $1 FOR UPDATE', [uid]);
    return await fn();
  } finally {
    await c.query('ROLLBACK');
    c.release();
  }
}
const both = (x) => ({ power: x.power, weekly: x.weekly });
/** A gift `out` gets from `s` (through the API, so the money checks hold), moved to `at` (SQL, a timestamptz). */
async function gift(s, out, giftId, at = null) {
  const ref = rnd(6);
  await ok(call('POST', '/api/gifts/send', { to: out.user.id, giftId, count: 1, ref }, s.session), `hediye ${giftId}`);
  if (at) assert.equal((await q(`UPDATE gift_events SET created_at = ${at} WHERE sender = $1 AND ref = $2`, [s.user.id, ref])).rowCount, 1);
}

describe('Aile gücü', () => {
  test('geçmiş haftaların hediyeleri bir kez saklanır; güç, haftalık ve seviye tüm geçmişin verdiğiyle aynı', async () => {
    await h.setLive({ family_found_min_level: 0, family_found_min_days: 0, family_rejoin_hours: 0 });
    const lead = await signUp('Güç Reisi');
    await h.credit(lead.user.id, 10_000);
    const { family: f } = await ok(call('POST', '/api/families', { name: `Güç ${rnd(3)}`, ref: rnd(6), price: 5000, access: 'open' }, lead.session), 'kur');
    const a = await signUp('Güç Üyesi');
    const out = await signUp('Güç Alıcı');
    await ok(call('POST', '/api/family/join', { id: f.id }, a.session), 'katıl');
    await h.credit(a.user.id, 5_000);
    // A member of 30 days: a gift from before joining (never counts), two from earlier weeks (stored), one at the
    // horizon itself and one now (summed); the leader's gift now.
    await q("UPDATE family_members SET joined_at = now() - interval '30 days' WHERE user_id = $1", [a.user.id]);
    await gift(a, out, 'g5', "now() - interval '40 days'");
    await gift(a, out, 'g6', "now() - interval '20 days'");
    await gift(a, out, 'g3', `${SETTLE_TO} - interval '1 second'`);
    await gift(a, out, 'g2', SETTLE_TO);
    await gift(a, out, 'g1');
    await gift(lead, out, 'g2');
    const want = await truth(f.id);
    assert.equal(want.power, 1999 + 99 + 50 + 10 + 50, 'katılmadan önceki hediye sayılmaz');
    assert.deepEqual(both(await page(lead, f.id)), want, 'saklanmadan önce');

    // A member the move finds busy is left for later, and still counted whole: the list (the minute's count) adds
    // their gifts from joining up to the horizon by sender, the page from joining on.
    // The server's own minute count may have moved them while the gifts were being made: back to never moved.
    await q('UPDATE family_members SET power_settled = 0, power_settled_to = NULL WHERE user_id = $1', [a.user.id]);
    await busy(a.user.id, async () => {
      await recount(async () => true, 'meşgul üye');
      assert.equal((await stored(a.user.id)).power_settled_to, null, 'meşgul üye taşınmadı');
      assert.deepEqual(both(await listed(out, f)), want, 'liste: taşınmayan üye');
      assert.deepEqual(both(await page(lead, f.id)), want, 'aile sayfası: taşınmayan üye');
    });

    // The weekly move (staff's recount runs it too): the member's gifts before the horizon are stored once.
    await recount(async () => (await stored(a.user.id)).at_horizon === true, 'haftalık taşıma');
    assert.equal(Number((await stored(a.user.id)).n), 1999 + 99, 'ufuktan önceki hediyeler saklanır, ufuktaki sayılır');
    const fresh = await stored(lead.user.id);
    assert.deepEqual([Number(fresh.n), fresh.power_settled_to], [0, null], 'bugün katılan: saklanacak bir şey yok');
    const shown = await page(lead, f.id);
    assert.deepEqual([shown.power, shown.weekly, shown.level], [want.power, want.weekly, 2], 'aile sayfası');
    const row = await listed(out, f);
    assert.deepEqual([row.power, row.weekly, row.level], [want.power, want.weekly, 2], 'liste (dakikalık sayım)');
    // A second move has nothing to add.
    await recount(async () => true, 'ikinci taşıma');
    assert.equal(Number((await stored(a.user.id)).n), 1999 + 99, 'ikinci taşıma bir şey eklemez');

    // A member whose stored part is a week behind (busy at the last move): the rest up to the horizon is added.
    await q(
      `UPDATE family_members fm SET power_settled_to = ${SETTLE_TO} - interval '7 days',
              power_settled = (SELECT COALESCE(sum(g.total), 0) FROM gift_events g WHERE g.sender = fm.user_id AND g.created_at >= fm.joined_at AND g.created_at < ${SETTLE_TO} - interval '7 days')
        WHERE user_id = $1`,
      [a.user.id],
    );
    assert.equal(Number((await stored(a.user.id)).n), 1999, 'bir hafta geride');
    await busy(a.user.id, async () => {
      await recount(async () => true, 'geride kalan üye');
      assert.equal((await stored(a.user.id)).at_horizon, false, 'meşgul üye taşınmadı');
      assert.deepEqual(both(await listed(out, f)), want, 'liste: geride kalan üye');
      assert.deepEqual(both(await page(lead, f.id)), want, 'aile sayfası: geride kalan üye');
    });
    await recount(async () => (await stored(a.user.id)).at_horizon === true, 'geride kalan taşınır');
    assert.equal(Number((await stored(a.user.id)).n), 1999 + 99, 'geride kalan yetişir');

    // The stored part is what is read: their whole history isn't summed again.
    await q('UPDATE family_members SET power_settled = power_settled + 1000 WHERE user_id = $1', [a.user.id]);
    assert.equal((await page(lead, f.id)).power, want.power + 1000, 'aile sayfası saklananı okur');
    await recount(async () => (await listed(out, f)).power === want.power + 1000, 'liste saklananı okur');
    await q('UPDATE family_members SET power_settled = power_settled - 1000 WHERE user_id = $1', [a.user.id]);
    await recount(async () => (await listed(out, f)).power === want.power, 'geri');

    // A gift now counts at once, in the power and this week's.
    await gift(a, out, 'g1');
    const now = await truth(f.id);
    assert.deepEqual([now.power, now.weekly], [want.power + 10, want.weekly + 10]);
    assert.deepEqual(both(await page(lead, f.id)), now);
    await recount(async () => (await listed(out, f)).power === now.power, 'yeni hediye listede');

    // Leaving takes the stored part with it: back in the family, only gifts from then on count.
    await ok(call('POST', '/api/family/leave', {}, a.session), 'ayrıl');
    await ok(call('POST', '/api/family/join', { id: f.id }, a.session), 'yeniden katıl');
    const back = await stored(a.user.id);
    assert.deepEqual([Number(back.n), back.power_settled_to], [0, null], 'yeni üyelik sıfırdan');
    const after = await truth(f.id);
    assert.deepEqual(after, { power: 50, weekly: 50 }, 'yalnız liderin hediyesi');
    const again = await page(lead, f.id);
    assert.deepEqual([again.power, again.weekly, again.level], [50, 50, 1], 'aile sayfası');
    await recount(async () => (await listed(out, f)).power === 50, 'liste');
    assert.equal((await listed(out, f)).level, 1);
  });
});
