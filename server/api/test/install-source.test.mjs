// Yükleme kaynağı (install-source.mjs, install-source-rules.mjs): what Google Play's referrer is read as, that only a new
// account's first answer is kept and no click ID ever is, and what each source's people really paid.
import { describe, test } from 'node:test';
import assert from 'node:assert/strict';

import { startApi } from './harness.mjs';
import { MAX_REFERRER, SOURCES, sourceOf } from '../install-source-rules.mjs';
import { PANEL_ROUTES } from '../panel.mjs';

describe('Yükleme kaynağı: Google Play’in sözü', () => {
  const is = (referrer, source, name = null, campaign = null) => assert.deepEqual(sourceOf(referrer), { source, name, campaign }, String(referrer));
  test('reklam, yalnız reklamın kendi işaretiyle', () => {
    is('gclid=EAIaIQobChMI&utm_source=google-play&utm_medium=organic', 'google');
    is('gbraid=0AAA&gad_source=1', 'google');
    is('gad_source=1&gad_campaignid=2233', 'google', null, '2233');
    is('utm_source=google&utm_medium=cpc&utm_campaign=y%C4%B1lba%C5%9F%C4%B1', 'google', null, 'yılbaşı');
    is('ttclid=E.C.P.abc&utm_campaign=video_1', 'tiktok', null, 'video_1');
    is('utm_source=tiktok&utm_medium=paid_social&utm_campaign=a+b', 'tiktok', null, 'a b');
    is('utm_source%3Dtiktok%26utm_medium%3Dcpc', 'tiktok');
    // A link in a TikTok profile is not an ad; an empty mark is none.
    is('utm_source=tiktok&utm_medium=bio', 'other', 'tiktok / bio');
    is('utm_source=tiktok', 'other', 'tiktok');
    is('gclid=&utm_source=google-play&utm_medium=organic', 'store');
  });
  test('davet, mağaza, başka ve bilinmeyen', () => {
    is('kod=AB12', 'invite');
    is('kod%3DAB12%26utm_source%3Dsite', 'invite');
    is('utm_source=google-play&utm_medium=organic', 'store');
    is('utm_source=(not%20set)&utm_medium=(not%20set)', 'unknown');
    is('utm_source=instagram&utm_campaign=story', 'other', 'instagram', 'story');
    // An unknown network: which fields it sends, never what is in them.
    is('zz_click=GIZLI123&af_ref=GIZLI456', 'other', 'af_ref, zz_click');
    for (const x of ['', '   ', null, undefined, 5, {}, 'x'.repeat(MAX_REFERRER + 1), '&&=&', '%E0%A4%A']) is(x, 'unknown');
    is(`utm_source=${'u'.repeat(300)}%00%0A`, 'other', 'u'.repeat(100));
  });
});

const h = startApi({ ALLOW_TEST_TOPUP: '1' }, { moneyCheck: false });
const sql = (s, v = []) => h.sql.query(s, v);
const send = (a, referrer) => h.call('POST', '/api/me/install-source', { referrer }, a?.session);
const rowOf = async (a) => (await sql('SELECT source, name, campaign FROM user_install_source WHERE user_id = $1', [a.user.id])).rows[0];

describe('Yükleme kaynağı: kayıt', () => {
  test('yeni hesabın ilk cevabı kalır; tıklama numarası hiçbir yere yazılmaz', async () => {
    const a = await h.signUp('Kaynak');
    assert.deepEqual(await send(a, 'gclid=GIZLINUMARA&utm_campaign=kis'), [200, { saved: true }]);
    assert.deepEqual(await rowOf(a), { source: 'google', name: null, campaign: 'kis' });
    assert.deepEqual(await send(a, 'ttclid=x'), [200, { saved: false }]);
    assert.equal((await rowOf(a)).source, 'google');
    assert.ok(!JSON.stringify((await sql('SELECT * FROM user_install_source')).rows).includes('GIZLINUMARA'));
    // Google Play said nothing: written too, so it isn't taken for an older app version's silence.
    const b = await h.signUp('Kaynaksız');
    assert.deepEqual(await send(b, ''), [200, { saved: true }]);
    assert.equal((await rowOf(b)).source, 'unknown');
  });

  test('iki günden eski hesap yazılmaz; bozuk istek 400, oturumsuz 401', async () => {
    const a = await h.signUp('Eski');
    await sql("UPDATE users SET created_at = now() - interval '49 hours' WHERE id = $1", [a.user.id]);
    assert.deepEqual(await send(a, 'gclid=x'), [200, { saved: false }]);
    assert.equal(await rowOf(a), undefined);
    const b = await h.signUp('Bozuk');
    for (const x of [undefined, null, 5, ['gclid=x'], 'x'.repeat(MAX_REFERRER + 1)]) assert.equal((await send(b, x))[0], 400);
    assert.equal((await send(null, 'gclid=x'))[0], 401);
  });

  test('veritabanı da yalnız bilinen kaynakları alır; hepsini alır', async () => {
    const a = await h.signUp('Tablo');
    for (const s of SOURCES) await sql('INSERT INTO user_install_source (user_id, source) VALUES ($1, $2) ON CONFLICT (user_id) DO UPDATE SET source = EXCLUDED.source', [a.user.id, s]);
    await assert.rejects(sql("UPDATE user_install_source SET source = 'x' WHERE user_id = $1", [a.user.id]));
  });

  test('kişi kartında görünür; hesap silinince silinir', async () => {
    const admin = await h.account('Kaynak Yöneticisi', 'admin');
    const a = await h.signUp('Kartlı');
    const card = async () => (await h.call('GET', `/api/admin/users/card?id=${a.user.id}`, null, admin.session))[1].user.source;
    assert.equal(await card(), null);
    await send(a, 'ttclid=x&utm_campaign=v1');
    const { at, ...rest } = await card();
    assert.deepEqual(rest, { source: 'tiktok', name: null, campaign: 'v1' });
    assert.ok(Date.now() - Date.parse(at) < 60_000);
    assert.equal((await h.call('DELETE', '/api/me', null, a.session))[1].deleted, true);
    assert.equal(await rowOf(a), undefined);
  });
});

describe('Yükleme kaynağı: harcama', () => {
  test('kaynağa göre üye, alan ve gerçek para; ilk 7 ve 30 gün; bilinmeyen reklama sayılmaz', async () => {
    assert.ok(PANEL_ROUTES.has('GET /api/admin/ads/sources'));
    const admin = await h.account('Rapor Yöneticisi', 'admin');
    await sql('DELETE FROM user_install_source');
    let n = 0;
    // Signed up `days` ago; everything is counted from there.
    const person = async (days, source, x = {}) => {
      const { user } = await h.signUp(`R${++n}`);
      await sql("UPDATE users SET gender = 'Erkek', birth_date = '1990-05-05', created_at = now() - make_interval(days => $2) WHERE id = $1", [user.id, days]);
      await sql('UPDATE device_registry SET platform = $2 WHERE id IN (SELECT device_id FROM device_accounts WHERE user_id = $1)', [user.id, x.platform ?? 'android']);
      if (source) await sql('INSERT INTO user_install_source (user_id, source, name, campaign) VALUES ($1, $2, $3, $4)', [user.id, source, x.name ?? null, x.campaign ?? null]);
      return user.id;
    };
    const buy = (id, daysAgo, tl, x = {}) => sql('INSERT INTO purchases (user_id, platform, product_id, transaction_id, coins, status, sandbox, price_tl, created_at) VALUES ($1, $2, $3, $4, 100, $5, $6, $7, now() - make_interval(days => $8))', [id, x.platform ?? 'android', 'p', `ys${++n}`, x.status ?? 'credited', x.sandbox ?? false, tl, daysAgo]);

    const a = await person(40, 'google', { campaign: 'kis' });
    await buy(a, 39, 29.99); // first week
    await buy(a, 20, 10.01); // first month
    await buy(a, 2, 100); // later
    await person(10, 'google', { campaign: 'kis' });
    const c = await person(3, 'google');
    for (const x of [{ sandbox: true }, { status: 'refunded' }, { platform: 'test' }]) await buy(c, 1, 999, x);
    // A Coins Bank customer, by what the bank's sale was booked at.
    const bank = (await h.signUp('Banka')).user.id;
    await sql("UPDATE users SET role = 'coins_bank' WHERE id = $1", [bank]);
    const d = await person(5, 'tiktok');
    const [{ id: sale }] = (await sql("INSERT INTO coin_transfers (kind, from_user, to_user, coins, actor, ref) VALUES ('bank_sale', $1, $2, 50, $1, 'ysr1') RETURNING id", [bank, d])).rows;
    await sql('INSERT INTO finance_outbox (key, event) VALUES ($1, $2)', [`jeton-satis-${sale}`, { type: 'purchase', amount: '12.50' }]);
    await buy(await person(5, null), 1, 50);
    await person(5, 'unknown');
    await person(5, null, { platform: 'ios' });
    await person(5, 'other', { name: 'instagram' });
    // Left out: an unfinished sign-up, a second account on a phone, a deleted one, one outside the days.
    await sql('UPDATE users SET gender = NULL, birth_date = NULL WHERE id = $1', [await person(5, 'google')]);
    const second = await person(5, 'google');
    await sql('INSERT INTO device_accounts (device_id, user_id) SELECT device_id, $2 FROM device_accounts WHERE user_id = $1', [a, second]);
    await sql('UPDATE users SET deleted_at = now() WHERE id = $1', [await person(5, 'google')]);
    await person(90, 'google');

    const day = (ago) => new Date(Date.now() + 3 * 3600e3 - ago * 864e5).toISOString().slice(0, 10);
    const ask = (from, to, session = admin.session) => h.call('GET', `/api/admin/ads/sources?${new URLSearchParams({ from, to })}`, null, session);
    const [st, j] = await ask(day(45), day(2));
    assert.equal(st, 200, j.error);
    const of = Object.fromEntries(j.sources.map(({ source, ...x }) => [source, x]));
    const sums = (signups, buyers, tl, tl7, ready7, tl30, ready30) => ({ signups, buyers, tl, tl7, ready7, tl30, ready30 });
    assert.deepEqual(of, {
      google: sums(3, 1, 140, 29.99, 2, 40, 1),
      tiktok: sums(1, 1, 12.5, 12.5, 0, 12.5, 0),
      unknown: sums(2, 1, 50, 50, 0, 50, 0),
      iphone: sums(1, 0, 0, 0, 0, 0, 0),
      other: sums(1, 0, 0, 0, 0, 0, 0),
    });
    assert.deepEqual(j.details.map((x) => [x.source, x.name, x.campaign, x.signups, x.tl]), [['google', null, 'kis', 2, 140], ['other', 'instagram', null, 1, 0]]);
    assert.equal(j.since, new Date(Date.now() + 3 * 3600e3).toISOString().slice(0, 10));
    assert.ok(![a, d, admin.user.id].some((id) => JSON.stringify(j).includes(id)), 'yalnız toplam sayı');
    assert.deepEqual((await ask(day(400), day(399)))[1].sources, []);

    for (const [f, t] of [['', ''], ['2026-02-30', '2026-03-01'], ['2026-12-02', '2026-12-01'], ['2020-01-01', '2026-01-01'], ["2026-12-01'", '2026-12-02']]) assert.equal((await ask(f, t))[0], 400, `${f} ${t}`);
    const other = await h.signUp('Üye');
    assert.equal((await ask(day(5), day(1), other.session))[0], 403);
    assert.equal((await ask(day(5), day(1), null))[0], 401);
  });
});
