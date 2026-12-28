// Reklamın kazandırdıkları (ad-cohort.mjs) against a real Postgres: only an ad's own audience counts, in counts alone; the
// earlier week is looked at as it stood then; money is what was really paid.
import { describe, test } from 'node:test';
import assert from 'node:assert/strict';

import { startApi } from './harness.mjs';
import { askedCohort } from '../ad-cohort-rules.mjs';
import { PANEL_ROUTES } from '../panel.mjs';

const h = startApi({ ALLOW_TEST_TOPUP: '1' }, { moneyCheck: false });
const sql = (s, v = []) => h.sql.query(s, v);
const HOUR = 3600;

describe('Reklam kitlesi: sorgu', () => {
  const ask = (x) => askedCohort(new URLSearchParams({ targets: '[{"gender":"Erkek","ages":[[25,34]],"countries":["TR"],"platform":"android"}]', windows: '0.2026-12-29.1798500000.1798510000', weeks: '1', ...x }));
  test('geçerli istek okunur, bozuk olan 400', () => {
    assert.deepEqual(ask({}).windows, [{ target: 0, day: '2026-12-29', from: 1798500000, to: 1798510000 }]);
    for (const x of [
      { targets: '' }, { targets: '[]' }, { targets: '[null]' }, { targets: '[{"gender":"x"}]' }, { targets: '[{"ages":[[34,25]]}]' }, { targets: '[{"ages":[25]}]' }, { targets: '[{"countries":["tr"]}]' }, { targets: '[{"platform":"web"}]' },
      { targets: JSON.stringify(Array(21).fill({})) }, { windows: '' }, { windows: '1.2026-12-29.1798500000.1798510000' }, { windows: '0.2026-12-29.1798510000.1798500000' }, { windows: '0.2026-12-29.1798500000.1798900000' }, { windows: '0.2026-13-49.1798500000.1798510000' },
      { windows: Array(201).fill('0.2026-12-29.1798500000.1798510000').join() }, { weeks: '0' }, { weeks: '9' }, { weeks: '1.5' },
    ])
      assert.throws(() => ask(x), (e) => e.code === 400, JSON.stringify(x));
  });
});

describe('Reklam kitlesi: sayılar', () => {
  test('yalnız hedefe uyan, davetsiz, yeni kişiler; önceki hafta o günkü haliyle; gerçek para', async () => {
    assert.ok(PANEL_ROUTES.has('GET /api/admin/ads/cohort'));
    const admin = await h.signUp('Yönetici');
    await sql("UPDATE users SET role = 'admin' WHERE id = $1", [admin.user.id]);
    const [{ now }] = (await sql('SELECT extract(epoch FROM now())::float8 AS now')).rows;
    // The ad ran for four hours, three days ago; the earlier week's same hours are ten days ago.
    const from = Math.floor(now - 3 * 24 * HOUR - 2 * HOUR);
    const to = from + 4 * HOUR;
    const day = new Date(from * 1000).toISOString().slice(0, 10);
    const base = 7 * 24 * HOUR;
    let n = 0;
    const person = async (x = {}) => {
      const { user } = await h.signUp(`K${++n}`);
      const at = x.at ?? from + HOUR;
      await sql("UPDATE users SET gender = $2, birth_date = (to_timestamp($3) - make_interval(years => $4, days => 40))::date, created_at = to_timestamp($3) WHERE id = $1", [user.id, 'gender' in x ? x.gender : 'Erkek', at, x.age ?? 30]);
      await sql("UPDATE device_registry SET platform = $2 WHERE id IN (SELECT device_id FROM device_accounts WHERE user_id = $1)", [user.id, x.platform ?? 'android']);
      return user.id;
    };
    const room = (id, at) => sql("INSERT INTO presence_log (user_id, room, joined_at, left_at, seconds) VALUES ($1, 'oda-x', to_timestamp($2), to_timestamp($2 + 60), 60)", [id, at]);
    const buy = (id, at, tl, x = {}) => sql('INSERT INTO purchases (user_id, platform, product_id, transaction_id, coins, status, sandbox, price_tl, created_at) VALUES ($1, $2, $3, $4, 100, $5, $6, $7, to_timestamp($8))', [id, x.platform ?? 'android', 'p', `ad${++n}`, x.status ?? 'credited', x.sandbox ?? false, tl, at]);

    const a = await person(); // room, back the next day, buys twice
    await room(a, from + HOUR + 60);
    await room(a, from + HOUR + 24 * HOUR);
    await buy(a, now - HOUR, 29.99);
    await buy(a, now - HOUR, 10.01);
    const b = await person({ age: 54 }); // a room only two days later: no first-day room; a Coins Bank customer
    await room(b, from + 50 * HOUR);
    const bank = await person({ gender: 'Kadın' });
    await sql("UPDATE users SET role = 'coins_bank' WHERE id = $1", [bank]);
    const [{ id: sale }] = (await sql("INSERT INTO coin_transfers (kind, from_user, to_user, coins, actor, ref) VALUES ('bank_sale', $1, $2, 50, $1, 'adr1') RETURNING id", [bank, b])).rows;
    await sql('INSERT INTO finance_outbox (key, event) VALUES ($1, $2)', [`jeton-satis-${sale}`, { type: 'purchase', amount: '12.50' }]);
    const c = await person({ platform: 'unknown' }); // not known to be another phone: in; nothing he paid counts
    await buy(c, now - HOUR, 99, { sandbox: true });
    await buy(c, now - HOUR, 99, { status: 'refunded' });
    await buy(c, now - HOUR, 99, { platform: 'test' });

    // Outside the audience, one reason each.
    await person({ gender: 'Kadın' });
    await person({ gender: null });
    await person({ age: 24 });
    await person({ age: 55 });
    await person({ platform: 'ios' });
    await person({ at: from - 60 });
    await person({ at: to + 60 });
    const abroad = await person();
    await sql("INSERT INTO profile_extras (user_id, country) VALUES ($1, 'DE') ON CONFLICT (user_id) DO UPDATE SET country = 'DE'", [abroad]);
    const invited = await person();
    await sql('INSERT INTO referrals (invitee_id, inviter_id) VALUES ($1, $2)', [invited, a]);
    const second = await person();
    const older = await person({ at: from - 40 * 24 * HOUR });
    await sql('INSERT INTO device_accounts (device_id, user_id) SELECT device_id, $2 FROM device_accounts WHERE user_id = $1', [older, second]);
    const gone = await person();
    await sql('UPDATE users SET deleted_at = now() WHERE id = $1', [gone]);

    // The earlier week: one who had bought by then, one whose purchase came only this week.
    const p = await person({ at: from - base + HOUR });
    await buy(p, now - base - HOUR, 50);
    const q = await person({ at: from - base + HOUR });
    await buy(q, now - HOUR, 500);

    const targets = JSON.stringify([{ gender: 'Erkek', ages: [[25, 34], [35, 44], [45, 54]], countries: ['TR'], platform: 'android' }, { gender: 'Erkek', ages: [[25, 34]] }]);
    const path = (t = targets, windows = `0.${day}.${from}.${to}`, weeks = 1) => `/api/admin/ads/cohort?${new URLSearchParams({ targets: t, windows, weeks })}`;
    const [st, j] = await h.call('GET', path(), null, admin.session);
    assert.equal(st, 200, j.error);
    assert.equal(j.comparable, true);
    assert.deepEqual(j.days, [
      { day, ad: { signups: 3, room: 1, ready: 3, returned: 1, buyers: 2, tl: 52.5 }, base: { signups: 2, room: 0, ready: 2, returned: 0, buyers: 1, tl: 50 } },
    ]);
    // Counts alone: no name and no id.
    assert.ok(![a, b, c, admin.user.id].some((id) => JSON.stringify(j).includes(id)));

    // Two ads with the same person in both audiences count him once; the second also takes the iPhone and the man abroad.
    const both = (await h.call('GET', path(targets, `0.${day}.${from}.${to},1.${day}.${from}.${to}`), null, admin.session))[1];
    assert.equal(both.days[0].ad.signups, 5);
    // Before the app had anybody there is nothing to compare with.
    assert.equal((await h.call('GET', path(targets, undefined, 8), null, admin.session))[1].comparable, false);

    assert.equal((await h.call('GET', path('[]'), null, admin.session))[0], 400);
    const other = await h.signUp('Üye');
    assert.equal((await h.call('GET', path(), null, other.session))[0], 403);
    assert.equal((await h.call('GET', path()))[0], 401);
  });
});
