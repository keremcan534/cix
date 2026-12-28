// Ana panel › Kullanıcılar (user-summary.mjs): each count by its rule, and who never counts.
import { describe, test } from 'node:test';
import assert from 'node:assert/strict';

import { startApi } from './harness.mjs';
import { PANEL_ROUTES } from '../panel.mjs';

const h = startApi();
const { call } = h;
const sql = (q, p) => h.sql.query(q, p);
/** Noon in Turkey, `n` days ago (never in the future of the day the test runs). */
const ago = (n) => `(((now() AT TIME ZONE 'Europe/Istanbul')::date - ${n}) + time '12:00') AT TIME ZONE 'Europe/Istanbul'`;

/** Someone who signed up `born` days ago and was last seen `seen` days ago; seen 0: now. */
async function person(name, gender, born, seen) {
  const { user } = await h.member(name);
  await sql(`UPDATE users SET gender = $2, created_at = ${born ? ago(born) : 'now()'} WHERE id = $1`, [user.id, gender]);
  const at = seen ? ago(seen) : 'now()';
  await sql(`UPDATE sessions SET last_seen_at = ${at} WHERE user_id = $1`, [user.id]);
  await sql(`UPDATE device_accounts SET last_seen_at = ${at} WHERE user_id = $1`, [user.id]);
  return user.id;
}

describe('Kullanıcı özeti', () => {
  test('sayılar kuralına göre; silinen, yetkili, panel, Coins Bank ve test hesapları sayılmaz', async () => {
    assert.ok(PANEL_ROUTES.has('GET /api/admin/users/summary'));
    const admin = await h.signUp('Yönetici');
    await sql("UPDATE users SET role = 'admin' WHERE id = $1", [admin.user.id]);

    const owner = await person('Ajans Sahibi', 'Erkek', 10, 0); // came back, and after a week; active
    const streamer = await person('Yayıncı', 'Kadın', 10, 2); // came back, and after a week
    const free = await person('Ajanssız', 'Kadın', 8, 7); // came back the next day, not after a week
    const left = await person('Ayrılan', 'Kadın', 3, 3); // never came back
    const fresh = await person('Yeni', null, 0, 0); // today's: in no return rate
    const gone = await person('Silinen', 'Kadın', 5, 1);
    await sql('UPDATE users SET deleted_at = now() WHERE id = $1', [gone]);
    const bank = await person('Banka', 'Erkek', 5, 0);
    await sql("UPDATE users SET role = 'coins_bank' WHERE id = $1", [bank]);
    await person('Test A', 'Kadın', 5, 0);

    // Signed out: the session is gone, the last room visit still shows she came back.
    await sql('DELETE FROM sessions WHERE user_id = $1', [free]);
    await sql(`UPDATE device_accounts SET last_seen_at = ${ago(8)} WHERE user_id = $1`, [free]);
    await sql(`INSERT INTO presence_log (user_id, room, joined_at, left_at, seconds) VALUES ($1, 'oda-x', ${ago(7)}, ${ago(7)}, 60)`, [free]);
    // The website's session is not the app.
    await sql("UPDATE sessions SET scope = 'store', last_seen_at = now() WHERE user_id = $1", [left]);

    const agency = async (code, status, who) => (await sql('INSERT INTO agencies (code, name, level, owner_id, status) VALUES ($1, $2, 1, $3, $4) RETURNING id', [code, `Ajans ${code}`, who, status])).rows[0].id;
    const a = await agency('AAAA', 'approved', owner);
    await agency('BBBB', 'pending', fresh);
    await agency('CCCC', 'closed', null);
    await sql("INSERT INTO agency_streamers (streamer_id, agency_id, method) VALUES ($1, $2, 'code')", [streamer, a]);
    await sql("INSERT INTO agency_streamers (streamer_id, agency_id, method, ended_at, end_reason) VALUES ($1, $2, 'code', now(), 'left')", [left, a]);

    const buy = (who, n, x = {}) => sql('INSERT INTO purchases (user_id, platform, product_id, transaction_id, coins, status, sandbox) VALUES ($1, $2, $3, $4, 100, $5, $6)', [who, x.platform ?? 'android', 'p', `t${n}`, x.status ?? 'credited', x.sandbox ?? false]);
    await buy(owner, 1);
    await buy(owner, 2);
    await buy(free, 3, { sandbox: true });
    await buy(left, 4, { status: 'refunded' });
    await buy(fresh, 5, { platform: 'test' });
    await sql("INSERT INTO coin_transfers (kind, from_user, to_user, coins, actor, ref) VALUES ('bank_sale', $1, $2, 50, $1, 'r1')", [bank, streamer]);

    const [st, j] = await call('GET', '/api/admin/users/summary', null, admin.session);
    assert.equal(st, 200, JSON.stringify(j));
    const { asOf, ...d } = j;
    assert.ok(Date.parse(asOf));
    assert.deepEqual(d, {
      users: { total: 5, today: 1, yesterday: 0, last7: 2, prev7: 3, noGender: 1, unfinished: 0 },
      women: { total: 3, verified: 0, inAgency: 1, streamers: 1, noAgency: 2 },
      men: { total: 1 },
      agencies: { total: 1, withStreamers: 1, pending: 1 },
      active: { today: 2, last7: 4 },
      returned: { count: 3, of: 4 },
      week: { count: 2, of: 3 },
      paying: { total: 2, store: 1, coinsBank: 1 },
    });

    // A Test hesabı (Canlı ayarlar) leaves every count, with the agency it owns.
    const no = (await sql('SELECT public_no FROM users WHERE id = $1', [owner])).rows[0].public_no;
    const [, view] = await call('GET', '/api/admin/live-settings', null, admin.session);
    const [set, why] = await call('POST', '/api/admin/live-settings', { changes: { test_ids: String(no) }, reason: 'Test', baseV: view.v, confirm: true }, admin.session);
    assert.equal(set, 200, JSON.stringify(why));
    const [, k] = await call('GET', '/api/admin/users/summary', null, admin.session);
    assert.deepEqual([k.users.total, k.men.total, k.agencies.total, k.paying.store], [4, 0, 0, 0]);
  });

  test('yalnız yönetici okur', async () => {
    const u = await h.signUp('Biri');
    assert.equal((await call('GET', '/api/admin/users/summary', null, u.session))[0], 403);
    assert.equal((await call('GET', '/api/admin/users/summary'))[0], 401);
  });
});
