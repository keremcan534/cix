// İlişki, Faz 1 (relationships.mjs, relationship-core.mjs, 151; docs/ILISKI_SISTEMI_PLAN.md) against a real Postgres:
// free and paid proposals, who may propose, one relationship per person (also when two accepts race), the other
// proposals closing with their coins back, the Kanka bond a relationship replaces, no nightly drop, the partners'
// privacy, the relationships made of the Çift bonds of before, and the panel's list.
import { describe, test } from 'node:test';
import assert from 'node:assert/strict';

import { rnd, startApi } from './harness.mjs';

const h = startApi({ BOND_SWEEP_MS: '300' });
const { call } = h;
const q = async (sql, args) => (await h.sql.query(sql, args)).rows;
/** An account that may be in a relationship: over 18 with a birth date, opened 10 days ago. */
const adult = async (name) => {
  const u = await h.signUp(name);
  await h.sql.query("UPDATE users SET birth_date = '1996-03-03', created_at = now() - interval '10 days' WHERE id = $1", [u.user.id]);
  return u;
};
const me = async (s) => (await call('GET', '/api/me', null, s))[1].user;
const topUp = async (s, amount) => {
  for (const pack of [10000, 5000, 1000]) {
    for (; amount >= pack; amount -= pack) {
      const [st, j] = await call('POST', '/api/wallet/test-topup', { amount: pack, ref: rnd(6) }, s);
      assert.equal(st, 200, j.error);
    }
  }
  assert.equal(amount, 0);
};
const propose = (s, to, extra = {}) => call('POST', '/api/bonds/request', { to, kind: 'cift', ref: rnd(6), ...extra }, s);
const answer = (s, id, accept = true) => call('POST', '/api/bonds/respond', { id, accept }, s);
const wait = (ms) => new Promise((r) => setTimeout(r, ms));
async function until(fn, what, ms = 8000) {
  for (const end = Date.now() + ms; Date.now() < end; await wait(100)) {
    const v = await fn();
    if (v) return v;
  }
  assert.fail(`beklenen olmadı: ${what}`);
}
const members = async (bond) => (await q('SELECT user_id FROM relationship_members WHERE bond_id = $1 ORDER BY user_id', [bond])).map((r) => r.user_id);
const notes = async (user) => q("SELECT ref, title, body FROM team_notices WHERE target = $1 AND category = 'bond' ORDER BY id", [user]);
let admin = null;
async function adminSession() {
  if (!admin) {
    admin = await h.signUp('Yönetici');
    await h.sql.query("UPDATE users SET role = 'admin' WHERE id = $1", [admin.user.id]);
  }
  return admin.session;
}
async function setLive(changes) {
  const s = await adminSession();
  const [, view] = await call('GET', '/api/admin/live-settings', null, s);
  const [st, j] = await call('POST', '/api/admin/live-settings', { changes, reason: 'İlişki testi', baseV: view.v, confirm: true }, s);
  assert.equal(st, 200, j.error);
}
/** A and B in a relationship (a free proposal). */
async function couple() {
  const [a, b] = await Promise.all([adult('A'), adult('B')]);
  const [st, r] = await propose(a.session, b.user.id, { gift: 'free' });
  assert.equal(st, 200, r.error);
  const [st2, j] = await answer(b.session, r.bond.id);
  assert.equal(st2, 200, j.error);
  return { a, b, id: r.bond.id };
}

describe('İlişki', () => {
  test('ücretsiz teklif (İlk Bağ): jeton yok, kabulde ilişki ikisinin de; profilde ve Merkez verisinde görünür', async () => {
    const [a, b, c] = await Promise.all([adult('Elif'), adult('Can'), adult('Üçüncü')]);
    const [, cat] = await call('GET', '/api/catalog?gifts=2&family=1');
    assert.equal(cat.relationship.free, true);
    assert.equal(cat.relationship.answerHours, 24);
    assert.ok(cat.relationship.proposalGifts.some((g) => g.id === 'bag-cift'), 'Çift bağının hediyesi teklif hediyesi');
    const [st, r] = await propose(a.session, b.user.id, { gift: 'free', note: 'Seninle her gün konuşmak istiyorum' });
    assert.equal(st, 200, r.error);
    assert.equal(r.bond.price, 0);
    assert.deepEqual(r.bond.proposalGift, { id: 'free', name: 'İlk Bağ' });
    assert.equal(r.bond.note, 'Seninle her gün konuşmak istiyorum');
    const hours = (new Date(r.bond.expiresAt).getTime() - Date.now()) / 3_600_000;
    assert.ok(hours > 23.5 && hours <= 24, `teklif 24 saat geçerli (${hours})`);
    assert.equal((await me(a.session)).coins, 0, 'jeton düşmedi');
    const [, mine] = await call('GET', '/api/relationships/me', null, b.session);
    assert.equal(mine.relationship, null);
    assert.equal(mine.incoming.length, 1);
    assert.equal(mine.incoming[0].note, 'Seninle her gün konuşmak istiyorum');
    const [st2, done] = await answer(b.session, r.bond.id);
    assert.equal(st2, 200, done.error);
    assert.equal(done.bond.relationship, true);
    assert.deepEqual(await members(r.bond.id), [a.user.id, b.user.id].sort());
    assert.equal((await q('SELECT count(*)::int AS n FROM gift_events WHERE recipient = $1', [b.user.id]))[0].n, 0, 'ücretsiz teklif hediye değildir');
    assert.equal((await me(b.session)).diamonds, 0);
    const [, now] = await call('GET', '/api/relationships/me', null, a.session);
    assert.equal(now.relationship.partner.id, b.user.id);
    assert.equal(now.relationship.days, 1, 'ilk gün 1. gün');
    assert.equal(now.relationship.proposedByMe, true);
    const [, card] = await call('GET', `/api/relationships/of?user=${b.user.id}`, null, c.session);
    assert.equal(card.relationship.id, r.bond.id);
    assert.deepEqual([card.relationship.a.id, card.relationship.b.id], [a.user.id, b.user.id]);
    assert.equal(card.relationship.days, 1);
    for (const u of [a, b]) await until(async () => (await notes(u.user.id)).some((n) => n.title.includes('İlişkiniz başladı')), 'kabul bildirimi');
    const req = (await notes(b.user.id)).find((n) => n.ref === `bond:${r.bond.id}:request`);
    assert.match(req.body, /Ücretsiz teklif \(İlk Bağ\)/);
    assert.match(req.body, /Mesajı: “Seninle her gün konuşmak istiyorum”/);
  });

  test('ücretli teklif: panelin işaretlediği Çift rafı hediyesi; ret jetonu iade eder, kabul elmas olur', async () => {
    const s = await adminSession();
    // Evlilik Teklifi is off the shelves in the app (catalog.mjs GIFTS_PAUSED); the owners put it back, as on the live server.
    const [st0, j0] = await call('POST', '/api/admin/gifts/update', { id: 'c7', proposal: true, enabled: true }, s);
    assert.equal(st0, 200, j0.error);
    assert.equal((await call('POST', '/api/admin/gifts/update', { id: 'g4', proposal: true }, s))[0], 400, 'yalnız Çift rafındaki hediye');
    const [, cat] = await call('GET', '/api/catalog?gifts=2&family=1');
    const ring = cat.relationship.proposalGifts.find((g) => g.id === 'c7');
    assert.ok(ring, 'Evlilik Teklifi listede');
    const [a, b] = await Promise.all([adult('A'), adult('B')]);
    await topUp(a.session, ring.price + 1);
    assert.equal((await propose(a.session, b.user.id, { gift: 'c7', price: ring.price + 1 }))[1].code, 'price_changed', 'gösterilen fiyat değişmişse jeton düşmez');
    const [st, r] = await propose(a.session, b.user.id, { gift: 'c7', price: ring.price });
    assert.equal(st, 200, r.error);
    assert.equal((await me(a.session)).coins, 1);
    assert.equal((await answer(b.session, r.bond.id, false))[1].bond.status, 'refused');
    assert.equal((await me(a.session)).coins, ring.price + 1, 'ret: jeton geri');
    // Refused: not again for 3 days (Canlı ayarlar).
    const [st2, j2] = await propose(a.session, b.user.id, { gift: 'c7', price: ring.price });
    assert.equal(st2, 409);
    assert.equal(j2.code, 'refused_recently');
    await h.sql.query("UPDATE bonds SET ended_at = now() - interval '4 days' WHERE id = $1", [r.bond.id]);
    const [st3, r3] = await propose(a.session, b.user.id, { gift: 'c7', price: ring.price });
    assert.equal(st3, 200, r3.error);
    const [st4] = await answer(b.session, r3.bond.id);
    assert.equal(st4, 200);
    assert.equal((await me(b.session)).diamonds, ring.price, 'kabul: hediye elmas olur');
    assert.deepEqual((await q('SELECT gift_id, total::int FROM gift_events WHERE recipient = $1', [b.user.id])).map((x) => [x.gift_id, x.total]), [['c7', ring.price]]);
    // Unmarked: it is no proposal gift any more.
    await call('POST', '/api/admin/gifts/update', { id: 'c7', proposal: false }, s);
    const [c, d] = await Promise.all([adult('C'), adult('D')]);
    assert.equal((await propose(c.session, d.user.id, { gift: 'c7', price: ring.price }))[1].code, 'proposal_gift');
    assert.equal((await propose(c.session, d.user.id, { gift: 'g4', price: 1 }))[1].code, 'proposal_gift');
  });

  test('kim teklif edebilir: doğum tarihi, yaş, hesap yaşı; karşı tarafın uygunluğu', async () => {
    const [a, b] = await Promise.all([h.signUp('Yeni'), adult('B')]);
    let [st, j] = await propose(a.session, b.user.id, { gift: 'free' });
    assert.deepEqual([st, j.code], [409, 'age_needed']);
    await h.sql.query("UPDATE users SET birth_date = (now() - interval '17 years')::date WHERE id = $1", [a.user.id]);
    [st, j] = await propose(a.session, b.user.id, { gift: 'free' });
    assert.deepEqual([st, j.code], [403, 'too_young']);
    await h.sql.query("UPDATE users SET birth_date = '1990-01-01' WHERE id = $1", [a.user.id]);
    [st, j] = await propose(a.session, b.user.id, { gift: 'free' });
    assert.deepEqual([st, j.code], [409, 'account_new']);
    assert.equal(j.days, 3);
    await h.sql.query("UPDATE users SET created_at = now() - interval '3 days 1 hour' WHERE id = $1", [a.user.id]);
    const young = await h.signUp('Genç hesap');
    [st, j] = await propose(a.session, young.user.id, { gift: 'free' });
    assert.deepEqual([st, j.code], [409, 'partner_not_eligible']);
    [st, j] = await propose(a.session, b.user.id, { gift: 'free' });
    assert.equal(st, 200, j.error);
    // A contact detail in the note is refused before anything happens.
    const c = await adult('C');
    [st, j] = await propose(c.session, b.user.id, { gift: 'free', note: 'beni ara 0532 123 45 67' });
    assert.deepEqual([st, j.code], [400, 'contact_blocked']);
    // Free proposals off: a gift is needed.
    await setLive({ rel_free_proposal: 0 });
    try {
      [st, j] = await propose(c.session, b.user.id, { gift: 'free' });
      assert.deepEqual([st, j.code], [409, 'free_off']);
    } finally {
      await setLive({ rel_free_proposal: null });
    }
  });

  test('herkesin tek ilişkisi: ikinci teklif yok, aynı anda iki kabulden biri geçer', async () => {
    const { a, b } = await couple();
    const c = await adult('C');
    assert.equal((await propose(a.session, c.user.id, { gift: 'free' }))[1].code, 'in_relationship');
    assert.equal((await propose(c.session, a.user.id, { gift: 'free' }))[1].code, 'partner_taken');
    assert.equal((await propose(c.session, b.user.id, { gift: 'free' }))[1].code, 'partner_taken');
    // X has a proposal from Y and has sent one to Z: Y's and Z's accepts race; X ends with one relationship.
    for (let i = 0; i < 4; i++) {
      const [x, y, z] = await Promise.all([adult('X'), adult('Y'), adult('Z')]);
      const [, fromY] = await propose(y.session, x.user.id, { gift: 'free' });
      const [, toZ] = await propose(x.session, z.user.id, { gift: 'free' });
      assert.ok(fromY.bond && toZ.bond);
      const res = await Promise.all([answer(x.session, fromY.bond.id), answer(z.session, toZ.bond.id)]);
      assert.equal(res.filter(([st]) => st === 200).length, 1, `tam bir kabul geçer (${res.map(([st]) => st)})`);
      assert.equal((await q('SELECT count(*)::int AS n FROM relationship_members WHERE user_id = $1', [x.user.id]))[0].n, 1);
    }
    // One proposal out at a time.
    const [p, r1, r2] = await Promise.all([adult('P'), adult('R1'), adult('R2')]);
    assert.equal((await propose(p.session, r1.user.id, { gift: 'free' }))[0], 200);
    assert.equal((await propose(p.session, r2.user.id, { gift: 'free' }))[1].code, 'proposal_out');
  });

  test('ilişki başlayınca diğer teklifler iade edilerek kapanır; gönderen yalnız "kapandı" duyar', async () => {
    const [a, b, c, d] = await Promise.all([adult('A'), adult('B'), adult('C'), adult('D')]);
    await topUp(c.session, 5000);
    const [, cat] = await call('GET', '/api/catalog?gifts=2&family=1');
    const ring = cat.relationship.proposalGifts.find((g) => g.id === 'bag-cift');
    const [, fromC] = await propose(c.session, b.user.id, { gift: 'bag-cift', price: ring.price });
    const [, fromD] = await propose(d.session, a.user.id, { gift: 'free' });
    const [, fromA] = await propose(a.session, b.user.id, { gift: 'free' });
    assert.equal((await me(c.session)).coins, 5000 - ring.price);
    const [st] = await answer(b.session, fromA.bond.id);
    assert.equal(st, 200);
    await until(async () => (await q("SELECT count(*)::int AS n FROM bonds WHERE id = ANY($1::bigint[]) AND status = 'withdrawn' AND end_reason = 'taken'", [[fromC.bond.id, fromD.bond.id]]))[0].n === 2, 'iki teklif kapandı');
    assert.equal((await me(c.session)).coins, 5000, 'C\'nin jetonu döndü');
    const told = await until(async () => (await notes(c.user.id)).find((n) => n.ref === `bond:${fromC.bond.id}:closed`), 'C bilgilendirildi');
    assert.match(told.body, /artık kabul edilemiyor/);
    assert.doesNotMatch(told.body, /ilişki başlattı/, 'kimin başlattığı söylenmez');
  });

  test('aralarında Kanka bağı olan ikili: teklif gider, kabulde Kanka sessizce kapanır', async () => {
    const [a, b] = await Promise.all([adult('A'), adult('B')]);
    await topUp(a.session, 1000);
    const [, k] = await call('POST', '/api/bonds/request', { to: b.user.id, kind: 'kanka', ref: rnd(6) }, a.session);
    await answer(b.session, k.bond.id);
    const [st, r] = await propose(b.session, a.user.id, { gift: 'free' });
    assert.equal(st, 200, r.error);
    assert.equal((await answer(a.session, r.bond.id))[0], 200);
    const [kanka] = await q('SELECT status, end_reason, told_status FROM bonds WHERE id = $1', [k.bond.id]);
    assert.deepEqual([kanka.status, kanka.end_reason, kanka.told_status], ['ended', 'upgrade', 'ended']);
    const [, list] = await call('GET', '/api/bonds', null, a.session);
    assert.deepEqual(list.bonds.map((x) => x.kind), ['cift']);
  });

  test('ilişkide puan düşmez, ilişki kendiliğinden bitmez; bitirince ikisi de serbest', async () => {
    const { a, b, id } = await couple();
    await h.sql.query("UPDATE bonds SET gift_coins = 5000, gift_day = (now() AT TIME ZONE 'Europe/Istanbul')::date - 40, decayed_on = NULL WHERE id = $1", [id]);
    await wait(1200);
    const [x] = await q('SELECT status, points_lost, decayed_on FROM bonds WHERE id = $1', [id]);
    assert.deepEqual([x.status, Number(x.points_lost), x.decayed_on], ['active', 0, null], 'gece işi ilişkiye dokunmaz');
    const [, list] = await call('GET', '/api/bonds', null, a.session);
    assert.deepEqual([list.bonds[0].quietDays, list.bonds[0].endsInDays], [null, null], 'eski APK bitiş uyarısı göstermez');
    const [, pv] = await call('GET', `/api/relationships/end-preview?id=${id}`, null, b.session);
    assert.equal(pv.preview.free, true);
    assert.equal(pv.preview.partner.id, a.user.id);
    assert.equal((await call('GET', `/api/relationships/end-preview?id=${id}`, null, (await adult('Z')).session))[0], 404);
    assert.equal((await call('POST', '/api/bonds/end', { id }, b.session))[0], 200);
    assert.deepEqual(await members(id), []);
    const c = await adult('C');
    assert.equal((await propose(a.session, c.user.id, { gift: 'free' }))[0], 200, 'yeni ilişki teklif edilebilir');
    await until(async () => (await notes(a.user.id)).some((n) => n.title === 'İlişki bitti'), 'bitiş bildirimi');
  });

  test('engel ilişkiyi bitirir; silinen hesabın ilişkisi biter', async () => {
    const { a, b, id } = await couple();
    assert.equal((await call('POST', '/api/block', { to: b.user.id }, a.session))[0], 200);
    assert.deepEqual(await members(id), []);
    const other = await couple();
    assert.equal((await call('DELETE', '/api/me', null, other.b.session))[0], 200);
    await until(async () => (await members(other.id)).length === 0, 'silinen hesapla ilişki bitti');
  });

  test('gizlilik: bir partner gizlerse ikisinin profilinde de görünmez; gün sayısı ayrı', async () => {
    const { a, b, id } = await couple();
    const c = await adult('C');
    const [, before] = await call('GET', `/api/bonds?user=${a.user.id}`, null, c.session);
    assert.equal(before.bonds.length, 1);
    const [st, p] = await call('PATCH', '/api/relationships/prefs', { showDays: false }, b.session);
    assert.equal(st, 200, p.error);
    assert.equal(p.prefs.showDays, false);
    assert.equal(p.shared.showDays, false);
    const [, card] = await call('GET', `/api/relationships/of?user=${a.user.id}`, null, c.session);
    assert.deepEqual([card.relationship.id, card.relationship.days], [id, null], 'B gün sayısını kapattı: A\'nın profilinde de yok');
    await call('PATCH', '/api/relationships/prefs', { showProfile: false }, b.session);
    assert.equal((await call('GET', `/api/relationships/of?user=${a.user.id}`, null, c.session))[1].relationship, null, 'A\'nın profilinde de görünmez');
    assert.equal((await call('GET', `/api/bonds?user=${a.user.id}`, null, c.session))[1].bonds.length, 0, 'Bağlar listesinde de');
    assert.equal((await call('GET', `/api/relationships/of?user=${a.user.id}`, null, a.session))[1].relationship.id, id, 'kendileri görür');
    assert.equal((await call('GET', '/api/bonds', null, a.session))[1].bonds.length, 1);
    assert.equal((await call('PATCH', '/api/relationships/prefs', { showProfile: 'evet' }, b.session))[0], 400);
    const [st2, copy] = await call('GET', '/api/me/export', null, b.session);
    assert.equal(st2, 200, copy.error);
    const data = copy.data ?? copy;
    assert.equal(data.relationship.bond, id, 'veri kopyasında ilişkim');
    assert.equal(data.relationship.prefs.show_profile, false);
  });

  test('eski Çift bağları: en güçlüsü ilişki olur, diğerleri Çift olarak kalır; ikisine bir kez anlatılır', async () => {
    const [a, b, c, d, e] = await Promise.all(['A', 'B', 'C', 'D', 'E'].map((n) => adult(n)));
    // Each old bond stands for its money as an accepted request does (money-check.mjs bonds): the requester's 5.000
    // coins taken at the request (its ref) and the partner's diamonds once accepted (bond:<id>-in).
    const seed = async (x, y, coins) => {
      const ref = `tohum-${rnd(4)}`;
      const id = Number(
        (
          await q(
            `INSERT INTO bonds (a, b, pair_lo, pair_hi, kind, status, held_coins, ref, accepted_at, gift_coins, gift_day, told_status, level, level_said)
             VALUES ($1, $2, LEAST($1::uuid, $2::uuid), GREATEST($1::uuid, $2::uuid), 'cift', 'active', 5000, $3, now() - interval '20 days', $4, now()::date, 'active', 1, 1) RETURNING id`,
            [x.user.id, y.user.id, ref, coins],
          )
        )[0].id,
      );
      await h.credit(x.user.id, 5000);
      await h.debit(x.user.id, 5000, { ref });
      await h.credit(y.user.id, 5000, { currency: 'diamond', ref: `bond:${id}-in` });
      return id;
    };
    const ab = await seed(a, b, 10_000);
    const ac = await seed(a, c, 20_000);
    const de = await seed(d, e, 5_000);
    const [{ n }] = await q('SELECT relationship_assign() AS n');
    assert.equal(n, 2);
    assert.deepEqual(await members(ac), [a.user.id, c.user.id].sort(), 'A için en yüksek puanlı Çift');
    assert.deepEqual(await members(ab), [], 'A-B Çift olarak kalır');
    assert.deepEqual(await members(de), [d.user.id, e.user.id].sort());
    assert.equal((await q('SELECT status FROM bonds WHERE id = $1', [ab]))[0].status, 'active', 'silinmez');
    for (const u of [a, c]) await until(async () => (await notes(u.user.id)).some((x) => x.ref === `bond:${ac}:relationship`), 'tanıtım bildirimi');
    await wait(700);
    assert.equal((await notes(a.user.id)).filter((x) => x.ref.endsWith(':relationship')).length, 1, 'bir kez');
    assert.equal((await notes(b.user.id)).filter((x) => x.ref.endsWith(':relationship')).length, 0, 'ilişki olmayan bağa yok');
    // B (no relationship, an old Çift bond with A) may propose to someone new.
    const f = await adult('F');
    assert.equal((await propose(b.session, f.user.id, { gift: 'free' }))[0], 200);
  });

  test('panel: ilişkiler 12 haneli numarayla aranır, sayılar; yönetici olmayan giremez', async () => {
    const { a } = await couple();
    const s = await adminSession();
    const [{ public_no }] = await q('SELECT public_no FROM users WHERE id = $1', [a.user.id]);
    const [st, j] = await call('GET', `/api/admin/relationships?q=${public_no}`, null, s);
    assert.equal(st, 200, j.error);
    assert.equal(j.relationships.length, 1);
    const row = j.relationships[0];
    assert.equal(row.a.publicNo, String(public_no));
    assert.ok(!('id' in row.a) && !JSON.stringify(row).includes(a.user.id), 'sunucu kimliği panele gitmez');
    assert.equal(row.proposalGift.name, 'İlk Bağ');
    const [, stats] = await call('GET', '/api/admin/relationships/stats', null, s);
    assert.ok(stats.stats.active >= 1);
    assert.equal((await call('GET', '/api/admin/relationships', null, a.session))[0], 403);
  });
});
