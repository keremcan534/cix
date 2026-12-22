// Rütbe süresi bildirimleri (the owners' Rütbe şartnamesi §32; rank-lifecycle.mjs): SimilarClub Sistem tells each
// person 7 days, 3 days and 24 hours before their whole Rütbe ends, once it ended, and when a purchase renewed or
// upgraded it; each once, the most pressing one only when a step was missed, never for a Rütbe that still runs on a
// lower tier or ended long ago. The API's own sweep runs every 200 ms here.
import { describe, test } from 'node:test';
import assert from 'node:assert/strict';

import { rnd, startApi } from './harness.mjs';

const h = startApi({ RANK_NOTICE_SWEEP_MS: '200' });
const { call, signUp } = h;
const q = (s, p) => h.sql.query(s, p);
const ok = async (p, what) => {
  const [st, j] = await p;
  assert.equal(st, 200, `${what}: ${j.error}`);
  return j;
};
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const PRICE = [15_000, 60_000, 150_000, 400_000, 1_000_000];
const buy = async (u, tier) => {
  await h.credit(u.user.id, PRICE[tier - 1]);
  await ok(call('POST', '/api/shop/buy', { sku: `noble-${tier}`, price: PRICE[tier - 1], ref: rnd(8) }, u.session), 'rütbe al');
};
const notices = async (u) =>
  (await q("SELECT ref, title, body, data FROM team_notices WHERE target = $1 AND category = 'rank' ORDER BY id", [u.user.id])).rows.map((x) => ({ kind: x.data.kind, title: x.title, body: x.body, ref: x.ref }));
const kinds = async (u) => (await notices(u)).map((x) => x.kind);
/** Waits until `u` has `n` Rütbe notices (or a second passes), then a few more sweeps: none comes twice. */
async function settle(u, n) {
  for (let i = 0; i < 40 && (await notices(u)).length < n; i++) await sleep(50);
  await sleep(700);
  return kinds(u);
}
/**
 * Their Rütbe of `tier` ends in `interval` from now: a staff-given term (no coins), the earlier one of that tier revoked
 * (a term is never changed, only revoked: entitlements_guard).
 */
async function endIn(u, interval, tier) {
  // The new term first: the sweep runs all the time, and must not see the person between the two without it.
  const ref = `admin:${rnd(8)}`;
  await q(
    `INSERT INTO entitlements (user_id, sku, kind, tier, price, starts_at, ends_at, source, ref)
     VALUES ($1, $3, 'noble', $2, 0, now() - interval '40 days', now() + interval '${interval}', 'admin', $4)`,
    [u.user.id, tier, `noble-${tier}`, ref],
  );
  await q("UPDATE entitlements SET revoked_at = now(), revoked_why = 'destek' WHERE user_id = $1 AND kind = 'noble' AND tier = $2 AND revoked_at IS NULL AND ref <> $3", [u.user.id, tier, ref]);
}

describe('Rütbe süresi bildirimleri', () => {
  test('bitişe 7 gün, 3 gün ve 24 saat kala, bitince: her biri bir kez, SimilarClub Sistem sohbetinde', async () => {
    const u = await signUp('Bildirimli Kont');
    await endIn(u, '30 days', 3);
    await sleep(500);
    assert.deepEqual(await kinds(u), [], '30 gün varken bildirim yok');
    await endIn(u, '6 days', 3);
    assert.deepEqual(await settle(u, 1), ['d7']);
    const first = (await notices(u))[0];
    assert.equal(first.title, 'Rütbenin süresi bitiyor');
    assert.match(first.body, /^Kont rütbenin sona ermesine 7 gün kaldı\. Ayrıcalıklarını kullanmaya devam etmek için rütbeni yenileyebilirsin\. Bitiş: /);
    await endIn(u, '2 days 12 hours', 3);
    assert.deepEqual(await settle(u, 2), ['d7', 'd3']);
    await endIn(u, '20 hours', 3);
    assert.deepEqual(await settle(u, 3), ['d7', 'd3', 'h24']);
    await endIn(u, '-1 hour', 3);
    assert.deepEqual(await settle(u, 4), ['d7', 'd3', 'h24', 'ended']);
    assert.match((await notices(u))[3].body, /^Kont rütbenin süresi bitti; rütbe ayrıcalıkların kapandı\./);
    // The Similar Ekibi row an older APK shows, and the link to the Rütbe page.
    const row = (await q("SELECT kind, link FROM team_notices WHERE target = $1 AND category = 'rank' LIMIT 1", [u.user.id])).rows[0];
    assert.deepEqual([row.kind, row.link], ['notice', '/vip?tab=noble']);
  });

  test('kaçırılan adım: yalnız en acili gider; alttaki kademe sürerken ve çoktan bitmiş rütbeye bildirim yok', async () => {
    const late = await signUp('Geç Kalan');
    await endIn(late, '20 hours', 2);
    assert.deepEqual(await settle(late, 1), ['h24']);

    const both = await signUp('İki Kademeli');
    await endIn(both, '20 days', 2);
    await endIn(both, '2 days', 3);
    await sleep(800);
    assert.deepEqual(await kinds(both), [], 'Kont bitince Vikont sürüyor: rütbe bitmiyor');
    await endIn(both, '5 days', 2);
    assert.deepEqual(await settle(both, 1), ['d7'], 'şimdi hepsi 5 gün içinde bitiyor');
    assert.match((await notices(both))[0].body, /^Vikont rütbenin/, 'en son biten kademenin adıyla');

    const old = await signUp('Çoktan Biten');
    await endIn(old, '-5 days', 1);
    await sleep(800);
    assert.deepEqual(await kinds(old), []);
  });

  test('üst kademe biterken alttaki sürüyorsa kısa bildirim gider (bir kez)', async () => {
    const u = await signUp('Kademesi Düşen');
    await endIn(u, '20 days', 3);
    await endIn(u, '-1 hour', 4);
    assert.deepEqual(await settle(u, 1), ['down']);
    const n = (await notices(u))[0];
    assert.deepEqual([n.title, n.body], ['Rütben değişti', 'Markiz süren bitti, Kont rütben sürüyor.']);
  });

  test('Rütbe bitince oda şifresi kalkar (bildirimle); kilitleme hakkı başka yoldan olanınki kalır', async () => {
    const lockOf = async (id) => (await q('SELECT password_hash FROM rooms WHERE id = $1', [id])).rows[0].password_hash;
    const open = async (u) => (await ok(call('POST', '/api/rooms', { title: `Rütbe Odası ${rnd(3)}`, password: '1234' }, u.session), 'şifreli oda')).room.id;
    const u = await signUp('Kilitli Kont');
    await endIn(u, '20 days', 3);
    const room = await open(u);
    const lv4 = await signUp('Lv4 Kont');
    await endIn(lv4, '20 days', 3);
    await q('UPDATE users SET room_xp = 25000 WHERE id = $1', [lv4.user.id]);
    const room4 = await open(lv4);
    await endIn(u, '-1 hour', 3);
    await endIn(lv4, '-1 hour', 3);
    await settle(u, 1);
    await settle(lv4, 1);
    assert.equal(await lockOf(room), null, 'şifre kalktı');
    assert.notEqual(await lockOf(room4), null, 'Lv.4 oda kilidi kalır');
    const lockNotes = async () => (await q("SELECT body FROM team_notices WHERE target = $1 AND ref LIKE 'viplock:%'", [u.user.id])).rows;
    for (let i = 0; i < 100 && !(await lockNotes()).length; i++) await sleep(50); // written just after the lock goes
    const note = await lockNotes();
    assert.equal(note.length, 1);
    assert.match(note[0].body, /^Rütben sona erdiği için odanın şifresi kaldırıldı\./);
    assert.match((await notices(u)).at(-1).body, /gizlilik ayarları varsayılana döner/);
  });

  test('yenileme ve yükseltme bildirilir; ilk rütbe ve başarısız alım bildirilmez', async () => {
    const u = await signUp('Yenileyen Vikont');
    await buy(u, 2);
    await sleep(300);
    assert.deepEqual(await kinds(u), [], 'ilk alım kendi ekranında');
    await buy(u, 2);
    await settle(u, 1);
    const renewed = (await notices(u)).at(-1);
    assert.deepEqual([renewed.kind, renewed.title], ['renewed', 'Rütben yenilendi']);
    assert.match(renewed.body, /^Vikont rütben 30 gün uzadı\. Yeni bitiş: /);
    await buy(u, 3);
    await settle(u, 2);
    const up = (await notices(u)).at(-1);
    assert.deepEqual([up.kind, up.title], ['upgraded', 'Rütben yükseltildi']);
    assert.match(up.body, /^Yeni rütben: Kont! .*Vikont rütbenin süresi aynı anda işlemeye devam ediyor\.$/);
    const before = (await notices(u)).length;
    const [st] = await call('POST', '/api/shop/buy', { sku: 'noble-2', price: PRICE[1], ref: rnd(8) }, u.session);
    assert.equal(st, 409, 'Kont varken Vikont alınmaz');
    assert.equal((await notices(u)).length, before);
  });

  test('Canlı ayarlardan kapatılınca gitmez', async () => {
    const admin = await h.account(`Bildirim Yöneticisi ${rnd(3)}`, 'admin');
    const set = async (v) => {
      const view = await ok(call('GET', '/api/admin/live-settings', null, admin.session), 'ayarlar');
      return ok(call('POST', '/api/admin/live-settings', { changes: { system_notices_off: v }, reason: 'Rütbe bildirimi testi', baseV: view.v, confirm: true }, admin.session), 'ayar kaydı');
    };
    await set(['rank']);
    try {
      const u = await signUp('Sessiz Bitiş');
      await endIn(u, '2 days', 1);
      await sleep(900);
      assert.deepEqual(await kinds(u), []);
    } finally {
      await set(null);
    }
  });
});
