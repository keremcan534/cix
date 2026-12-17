// Aile (families.mjs) against a real Postgres: founding fee once, one family per person, open and approved joins,
// roles, kicking, handing over, the chat, power from gifts, profiles and account deletion. Faz 1's ranks, conditions,
// handover, disband, link and staff: family-core.test.mjs.
import { describe, test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';

import { rnd, startApi } from './harness.mjs';

const h = startApi({ AUTO_MUTE_REFUSALS: '0' });
const { call, signUp } = h;
const me = async (s) => (await call('GET', '/api/me', null, s))[1].user;
const ok = async (p, what) => {
  const [st, j] = await p;
  assert.equal(st, 200, `${what}: ${j.error}`);
  return j;
};
const topUp = (s) => ok(call('POST', '/api/wallet/test-topup', { amount: 10000, ref: rnd(6) }, s), 'yükleme');
/** Founding as a newer app does: with the fee it showed (Canlı ayarlar › Aile kurma ücreti, 5000 by default). */
const PRICE = 5000;
const found = (s, name, ref = rnd(6), price = PRICE) => call('POST', '/api/families', { name, ref, ...(price !== null && { price }) }, s);

describe('Aile', () => {
  test('ücret ve seviye tablosu uygulamadakiyle aynı', () => {
    const app = (f) => fs.readFileSync(path.join(import.meta.dirname, '..', '..', '..', 'app', 'src', 'data', f), 'utf8');
    const server = fs.readFileSync(path.join(import.meta.dirname, '..', 'families.mjs'), 'utf8');
    const registry = fs.readFileSync(path.join(import.meta.dirname, '..', 'live-registry.mjs'), 'utf8');
    // The demo's fee is the panel's default (older apps show FAMILY_COST, 500).
    assert.equal(/KABILE_CREATE_COST = (\d+)/.exec(app('kabile.ts'))[1], /family_found_price: \{[^}]*default: (\d+)/.exec(registry)[1]);
    assert.equal(/FAMILY_COST = (\d+)/.exec(server)[1], '500', 'eski uygulamaların yazdığı ücret');
    const xp = (s) => /FAMILY_XP = \[([^\]]+)\]/.exec(s)[1].replace(/\s/g, '');
    assert.equal(xp(app('rules.ts')), xp(server));
  });

  test('kurma: ücret bir kez, tek aile, aynı isim yok', async () => {
    // New test accounts are level 0 and a minute old: the founding conditions are family-core.test.mjs's.
    await h.easyFamilies();
    const a = await signUp('Lider');
    assert.equal((await found(a.session, 'Kartallar'))[0], 409, 'jetonsuz kurulamaz');
    await topUp(a.session);
    const ref = rnd(6);
    const both = await Promise.all([1, 2].map(() => found(a.session, 'Kartallar', ref)));
    assert.deepEqual(both.map((x) => x[0]), [200, 200], JSON.stringify(both.map((x) => x[1].error)));
    assert.equal((await me(a.session)).coins, 10000 - PRICE, 'ücret bir kez');
    const f = both[0][1].family;
    assert.equal(f.name, 'Kartallar');
    assert.equal(f.members, 1);
    assert.equal(f.level, 1);
    assert.equal(f.capacity, 50);
    assert.equal((await found(a.session, 'İkinci'))[0], 409, 'bir kişi tek aile');

    const b = await signUp('Öteki');
    await topUp(b.session);
    assert.equal((await found(b.session, 'kartallar'))[0], 409, 'aynı isim');
    assert.notEqual((await found(b.session, 'ara 0532 123 45 67'))[0], 200, 'iletişim bilgisi yok');
    assert.equal((await me(b.session)).coins, 10000, 'reddedilen kurulum jeton almaz');
    // The fee as an older app showed it (500, none sent) and a fee that moved: refused, nothing taken.
    const [old, oj] = await found(b.session, 'Eski Uygulama', rnd(6), null);
    assert.deepEqual([old, oj.code], [409, 'update_required']);
    const [moved, mj] = await found(b.session, 'Eski Fiyat', rnd(6), 500);
    assert.deepEqual([moved, mj.code, mj.price], [409, 'price_changed', PRICE]);
    assert.equal((await me(b.session)).coins, 10000);
    assert.equal((await ok(call('GET', '/api/families', null, b.session), 'liste')).foundPrice, PRICE, 'uygulama ücreti sunucudan okur');
  });

  test('ücretsiz kurma: cevabı kaybolan kurmanın tekrarı aynı aileyi alır, ikinci aile yok', async () => {
    await h.setLive({ family_found_price: 0 });
    try {
      const a = await signUp('Bedava Kurucu');
      const ref = rnd(6);
      const first = await ok(found(a.session, 'Bedavacılar', ref, 0), 'kur');
      // The answer was lost: the app sends the same request (same ref) again.
      const again = await ok(found(a.session, 'Bedavacılar', ref, 0), 'tekrar');
      assert.deepEqual([again.family.id, again.replay], [first.family.id, true]);
      // A double tap: both at once, one family, both answered with it.
      const b = await signUp('Çift Dokunuş');
      const ref2 = rnd(6);
      const both = await Promise.all([1, 2].map(() => found(b.session, 'Aynı Anda', ref2, 0)));
      assert.deepEqual(both.map((x) => x[0]), [200, 200], JSON.stringify(both.map((x) => x[1].error)));
      assert.equal(both[0][1].family.id, both[1][1].family.id);
      assert.equal((await h.sql.query("SELECT count(*)::int AS n FROM families WHERE name = 'Aynı Anda'")).rows[0].n, 1);
      // Another founding (a new ref) is still refused: one family a person. Nothing was taken (no 0-coin rows).
      assert.equal((await found(a.session, 'İkinci Bedava', rnd(6), 0))[0], 409, 'bir kişi tek aile');
      assert.equal((await h.sql.query('SELECT count(*)::int AS n FROM ledger WHERE user_id = ANY($1::uuid[])', [[a.user.id, b.user.id]])).rows[0].n, 0);
      // The founder's request id is not shown in the members' history.
      const log = await ok(call('GET', '/api/family/log', null, a.session), 'geçmiş');
      assert.deepEqual(log.entries.find((e) => e.kind === 'created').detail, { name: 'Bedavacılar', price: 0 });
    } finally {
      await h.setLive({ family_found_price: null });
    }
  });

  test('ayrıl iki kez birden: biri ayrılır, öbürü "Bir ailede değilsin" alır, sunucu hatası yok', async () => {
    const lead = await signUp('Kalan Reis');
    await topUp(lead.session);
    const { family } = await ok(found(lead.session, `Çift Ayrılık ${rnd(2)}`), 'kur');
    await ok(call('POST', '/api/family/settings', { joinMode: 'open' }, lead.session), 'açık');
    const m = await signUp('Çift Dokunan');
    await ok(call('POST', '/api/family/join', { id: family.id }, m.session), 'katıl');
    // Both requests read the membership, then wait for the family's lock (held here), as a double tap does.
    const c = await h.sql.connect();
    let both;
    try {
      await c.query('BEGIN');
      await c.query('SELECT 1 FROM families WHERE id = $1 FOR UPDATE', [family.id]);
      const reqs = [1, 2].map(() => call('POST', '/api/family/leave', {}, m.session));
      for (let i = 0; ; i++) {
        const r = await h.sql.query("SELECT count(*)::int AS n FROM pg_stat_activity WHERE datname = current_database() AND wait_event_type = 'Lock' AND strpos(query, 'FROM families WHERE id = $1 AND closed_at IS NULL FOR UPDATE') > 0");
        if (r.rows[0].n >= 2) break;
        assert.ok(i < 400, 'iki istek de aile kilidini beklemeli');
        await new Promise((res) => setTimeout(res, 25));
      }
      await c.query('COMMIT');
      both = await Promise.all(reqs);
    } finally {
      c.release();
    }
    assert.deepEqual(both.map((x) => x[0]).sort(), [200, 409], JSON.stringify(both.map((x) => x[1])));
    assert.equal(both.find((x) => x[0] === 409)[1].error, 'Bir ailede değilsin');
    const left = both.find((x) => x[0] === 200)[1];
    assert.ok(new Date(left.rejoinAt) > new Date(), 'bekleme yazıldı');
    assert.equal((await ok(call('GET', '/api/family', null, m.session), 'aile')).family, null);
  });

  test('katılma: onaylı ve açık, roller, çıkarma, devir', async () => {
    const lead = await signUp('Başkan');
    await topUp(lead.session);
    const { family } = await ok(found(lead.session, 'Martılar'), 'kur');
    const x = await signUp('Üye1');
    const y = await signUp('Üye2');

    const r = await ok(call('POST', '/api/family/join', { id: family.id }, x.session), 'istek');
    assert.deepEqual(r, { requested: true });
    const seen = await ok(call('GET', `/api/family?id=${family.id}`, null, x.session), 'göz at');
    assert.equal(seen.requested, true);
    assert.equal(seen.myRole, null);
    assert.deepEqual(seen.requests, [], 'istekleri yalnız yönetenler görür');
    // Someone outside the family sees its card (name, level, member count), not who its members are.
    assert.deepEqual(seen.members, [], 'dışarıdan üye listesi yok');
    assert.equal(seen.family.members, 1);
    assert.equal(typeof seen.family.level, 'number');
    const staff = await signUp('Yetkili');
    await h.sql.query("UPDATE users SET role = 'moderator' WHERE id = $1", [staff.user.id]);
    assert.deepEqual((await ok(call('GET', `/api/family?id=${family.id}`, null, staff.session), 'yetkili')).members.map((m) => m.name), ['Başkan'], 'uygulama yetkilisi görür');

    const mine = await ok(call('GET', '/api/family', null, lead.session), 'ailem');
    assert.equal(mine.myRole, 'owner');
    assert.deepEqual(mine.requests.map((q) => q.id), [x.user.id]);
    assert.equal((await call('POST', '/api/family/request', { userId: x.user.id, accept: true }, x.session))[0], 403, 'istek sahibi kendini kabul edemez');
    const acc = await ok(call('POST', '/api/family/request', { userId: x.user.id, accept: true }, lead.session), 'kabul');
    assert.deepEqual(acc.members.map((m) => [m.name, m.role]), [['Başkan', 'owner'], ['Üye1', 'member']]);
    assert.deepEqual((await ok(call('GET', `/api/family?id=${family.id}`, null, x.session), 'üye olunca')).members.map((m) => m.name), ['Başkan', 'Üye1'], 'üye kendi ailesinin üyelerini görür');

    await ok(call('POST', '/api/family/settings', { joinMode: 'open' }, lead.session), 'açık katılım');
    assert.equal((await call('POST', '/api/family/settings', { joinMode: 'approve' }, x.session))[0], 403, 'üye ayar değiştiremez');
    assert.deepEqual(await ok(call('POST', '/api/family/join', { id: family.id }, y.session), 'katıl'), { joined: true });

    await ok(call('POST', '/api/family/role', { userId: x.user.id, role: 'helper' }, lead.session), 'yardımcı');
    assert.equal((await call('POST', '/api/family/role', { userId: y.user.id, role: 'helper' }, x.session))[0], 403, 'yardımcı rol veremez');
    assert.equal((await call('POST', '/api/family/kick', { userId: lead.user.id }, x.session))[0], 403, 'lider çıkarılamaz');
    const kicked = await ok(call('POST', '/api/family/kick', { userId: y.user.id }, x.session), 'yardımcı üyeyi çıkarır');
    assert.equal(kicked.members.length, 2);
    assert.equal((await ok(call('GET', '/api/family', null, y.session), 'çıkan')).family, null);

    // The leader can't leave others behind; an older app's "Liderliği devret" becomes an offer the helper accepts.
    const [lst, lj] = await call('POST', '/api/family/leave', {}, lead.session);
    assert.deepEqual([lst, lj.code], [409, 'leader_must_hand_over']);
    const [rst, rj] = await call('POST', '/api/family/role', { userId: x.user.id, role: 'owner' }, lead.session);
    assert.deepEqual([rst, rj.code], [409, 'transfer_offered'], rj.error);
    assert.equal((await ok(call('GET', '/api/family', null, x.session), 'teklif')).offer.from.id, lead.user.id);
    await ok(call('POST', '/api/family/transfer/answer', { accept: true }, x.session), 'kabul');
    const after = await ok(call('GET', '/api/family', null, x.session), 'yeni lider');
    assert.equal(after.myRole, 'owner');
    assert.equal(after.family.leader.id, x.user.id);
    assert.deepEqual(after.members.map((m) => [m.name, m.role, m.rank]), [['Üye1', 'owner', 'reis'], ['Başkan', 'helper', 'yardimci']]);
    await ok(call('POST', '/api/family/leave', {}, lead.session), 'eski lider ayrılır');
    await ok(call('POST', '/api/family/leave', {}, x.session), 'son kişi');
    assert.equal((await call('GET', `/api/family?id=${family.id}`, null, x.session))[0], 404, 'aile kapandı');
    assert.equal((await call('POST', '/api/family/leave', {}, x.session))[0], 409);
  });

  test('sohbet, hediye gücü, profil ve hesap silme', async () => {
    const a = await signUp('Yazar');
    await topUp(a.session);
    const { family } = await ok(found(a.session, 'Yıldızlar'), 'kur');
    const out = await signUp('Dışarıdan');
    assert.equal((await call('GET', '/api/family/chat', null, out.session))[0], 403, 'üye olmayan okuyamaz');
    assert.equal((await call('POST', '/api/family/chat', { text: 'selam' }, out.session))[0], 403);
    const m = await ok(call('POST', '/api/family/chat', { text: 'Herkese selam' }, a.session), 'yaz');
    assert.notEqual((await call('POST', '/api/family/chat', { text: 'mail: a@b.com' }, a.session))[0], 200, 'iletişim bilgisi yok');
    const chat = await ok(call('GET', '/api/family/chat', null, a.session), 'oku');
    assert.deepEqual(chat.messages.map((x) => x.text), ['Herkese selam']);
    assert.deepEqual((await ok(call('GET', `/api/family/chat?after=${m.message.id}`, null, a.session), 'yeni')).messages, []);

    // A gift sent after joining counts towards the family's power: the lists read the minute's count (every second here).
    await ok(call('POST', '/api/gifts/send', { to: out.user.id, giftId: 'g4', count: 1, ref: rnd(6) }, a.session), 'hediye');
    let list;
    let f;
    for (let i = 0; i < 50 && !(f?.power > 0); i++) {
      if (i) await new Promise((r) => setTimeout(r, 200));
      list = await ok(call('GET', '/api/families?q=Yıldız', null, out.session), 'liste');
      f = list.families.find((x) => x.id === family.id);
    }
    assert.ok(f.power > 0 && f.weekly === f.power, JSON.stringify(f));
    assert.equal(list.mine, null);

    const prof = await ok(call('GET', `/api/user?id=${a.user.id}`, null, out.session), 'profil');
    assert.deepEqual(prof.family, { id: family.id, name: 'Yıldızlar', role: 'owner', rank: 'reis', tag: '', emblem: 'cadir', color: 'turkuaz', level: 1, since: prof.family.since });
    assert.ok(Date.parse(prof.family.since) > 0, 'katılma tarihi');
    assert.equal(prof.agency, null);

    await ok(call('DELETE', '/api/me', null, a.session), 'hesap silme');
    assert.equal((await h.sql.query('SELECT closed_at FROM families WHERE id = $1', [family.id])).rows[0].closed_at !== null, true, 'tek üyeli aile kapanır');
  });
});
