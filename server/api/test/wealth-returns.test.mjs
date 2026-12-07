// Cömertlik (wealth-points.mjs) counts the purchased coins a person really spent. Coins that came back were not spent:
// a bond request withdrawn, refused or run out, a paid message nobody answered in time, the unused part of an item, a
// seat color or a room background the panel deleted, and a wrong management load taken back. Each of these used to
// leave its price as points, so proposing and withdrawing the same coins again and again climbed the levels (and with
// them the room, family and API game gates) without spending anything.
import { describe, test } from 'node:test';
import assert from 'node:assert/strict';

import { rnd, startApi } from './harness.mjs';
import { TALLY_RULE } from '../wealth-points.mjs';

const h = startApi({ AUTO_MUTE_REFUSALS: '0', HOLD_SWEEP_MS: '200', AUTO_CHAT_SWEEP_MS: '0', SHOP_ITEMS_POLL_MS: '200', ROOM_BGS_POLL_MS: '200' });
const { call } = h;
const q = async (s, p) => (await h.sql.query(s, p)).rows;
const ok = async (p, what = 'istek') => {
  const [st, j] = await p;
  assert.equal(st, 200, `${what}: ${j.error}`);
  return j;
};
const me = async (u) => (await ok(call('GET', '/api/me', null, u.session), 'ben')).user;
const wealth = async (u) => (await me(u)).wealthXp;
const coins = async (u) => (await me(u)).coins;
async function until(fn, what, ms = 8000) {
  for (const end = Date.now() + ms; Date.now() < end; await new Promise((r) => setTimeout(r, 100))) {
    const v = await fn();
    if (v) return v;
  }
  assert.fail(`beklenen olmadı: ${what}`);
}
/** An adult account a few days old (a relationship proposal asks it of both). */
async function person(name, gender = null) {
  const u = await h.signUp(name);
  await h.sql.query("UPDATE users SET birth_date = '1995-05-05', created_at = now() - interval '10 days', gender = coalesce($2, gender) WHERE id = $1", [u.user.id, gender]);
  return u;
}
/** An approved agency streamer: a paid message to her waits for her answer (message-holds.mjs). */
async function streamer(name) {
  const u = await person(name, 'Kadın');
  const [ag] = await q("INSERT INTO agencies (code, name, level, status) VALUES ($1, $2, 1, 'approved') RETURNING id", [`C${rnd(3)}`, `Cömert ${rnd(3)}`]);
  await q("INSERT INTO agency_streamers (streamer_id, agency_id, method) VALUES ($1, $2, 'admin')", [u.user.id, ag.id]);
  return u;
}
const propose = (u, to, kind) => ok(call('POST', '/api/bonds/request', { to: to.user.id, kind, ref: rnd(6) }, u.session), `${kind} isteği`);
let staff = null;
const admin = async () => (staff ??= await h.account('Cömertlik Yöneticisi', 'admin'));

describe('Cömertlik: geri dönen jeton harcama sayılmaz', () => {
  test('bağ isteği: geri alınan, reddedilen ve süresi dolan puan bırakmaz; kabul edilen hediye olarak sayılır', async () => {
    const a = await person('Teklif Eden');
    const [b, c, d] = await Promise.all(['Teklif Alan', 'Reddeden', 'Cevapsız'].map((n) => person(n)));
    await h.credit(a.user.id, 5000);
    // The same 5.000 coins proposed and taken back, again and again: nothing is spent, so nothing counts.
    for (let i = 1; i <= 3; i++) {
      const r = await propose(a, b, 'cift');
      assert.equal(await wealth(a), 5000, 'bekleyen teklifin jetonu harcanmış sayılır');
      await ok(call('POST', '/api/bonds/withdraw', { id: r.bond.id }, a.session), 'geri al');
      assert.equal(await wealth(a), 0, `geri alınan teklif puan bırakmaz (${i})`);
    }
    assert.equal(await coins(a), 5000);

    const refused = await propose(a, c, 'kanka');
    await ok(call('POST', '/api/bonds/respond', { id: refused.bond.id, accept: false }, c.session), 'ret');
    assert.equal(await wealth(a), 0, 'reddedilen istek puan bırakmaz');

    const late = await propose(a, d, 'kanka');
    await h.sql.query("UPDATE bonds SET expires_at = now() - interval '1 minute' WHERE id = $1", [late.bond.id]);
    assert.equal((await call('POST', '/api/bonds/respond', { id: late.bond.id, accept: true }, d.session))[0], 410);
    assert.equal(await wealth(a), 0, 'süresi dolan istek puan bırakmaz');
    assert.equal(await coins(a), 5000);

    // Accepted: the proposal's gift went to her as diamonds, a real spend.
    const r = await propose(a, b, 'cift');
    await ok(call('POST', '/api/bonds/respond', { id: r.bond.id, accept: true }, b.session), 'kabul');
    assert.equal(await coins(a), 0);
    assert.equal(await wealth(a), 5000, 'kabul edilen teklif sayılır');
  });

  test('15 Kasım 2026 öncesi bağ iadesi (bond-<id>-iade) de puandan düşer; yalnız bu biçim', async () => {
    const a = await person('Eski Teklif');
    await h.credit(a.user.id, 6000);
    // A request from before the ref change, as the ledger keeps it: the spend under the request's own ref, the coins
    // back under the old server ref (bonds.mjs refund; money-check.mjs bonds reads both forms).
    await h.debit(a.user.id, 5000, { reason: 'Bağ isteği: Çift (Bağ Yüzüğü)', ref: rnd(8) });
    assert.equal(await wealth(a), 5000);
    await h.credit(a.user.id, 5000, { reason: 'Bağ isteği iadesi: Çift (geri alındı)', ref: `bond-9${rnd(3)}-iade` });
    assert.equal(await wealth(a), 0, 'eski biçimdeki bağ iadesi puan bırakmaz');
    // A request's ref that only looks like it (not digits) is no return: it takes nothing off.
    await h.credit(a.user.id, 100, { ref: `bond-x${rnd(3)}-iade` });
    await h.debit(a.user.id, 300);
    assert.equal(await wealth(a), 300);
  });

  test('ücretli mesaj: cevapsız kalıp dönen jeton puan bırakmaz; zamanında cevaplanan sayılır', async () => {
    const man = await person('Mesaj Atan', 'Erkek');
    const star = await streamer('Mesaj Alan');
    await h.credit(man.user.id, 1000);
    const sent = await ok(call('POST', '/api/messages', { to: star.user.id, text: 'Merhaba', ref: rnd(6) }, man.session), 'ücretli mesaj');
    assert.ok(sent.price > 0 && sent.hold, 'mesaj ücreti cevabı bekler');
    assert.equal(await wealth(man), sent.price);
    await q("UPDATE message_holds SET deadline_at = now() - interval '1 minute', delivered_at = now() - interval '6 minutes' WHERE message_id = $1", [sent.message.id]);
    await until(async () => (await q('SELECT status FROM message_holds WHERE message_id = $1', [sent.message.id]))[0].status === 'expired', 'iade');
    assert.equal(await coins(man), 1000);
    assert.equal(await wealth(man), 0, 'iade edilen mesaj ücreti puan bırakmaz');

    const paid = await ok(call('POST', '/api/messages', { to: star.user.id, text: 'Orada mısın?', ref: rnd(6) }, man.session), 'ikinci mesaj');
    const answer = await ok(call('POST', '/api/messages', { to: man.user.id, text: 'Buradayım, nasılsın?', ref: rnd(6) }, star.session), 'cevap');
    assert.equal(answer.reward?.count, 1);
    assert.equal(await wealth(man), paid.price, 'cevaplanan mesaj ücreti sayılır');
  });

  test('panelin sildiği eşya, koltuk rengi ve oda arka planı: iade edilen kısım puandan düşer', async () => {
    const a = await admin();
    const u = await person('Eşya Alan');
    await h.credit(u.user.id, 3000);
    // An item of the shop (economy.mjs refundOwners, itemdel:…).
    const item = (await ok(call('POST', '/api/admin/shop', { kind: 'bubble', name: `Puan Balonu ${rnd(2)}`, price: 300, days: 30, look: { colors: ['#0f172a', '#1e3a8a'] } }, a.session), 'balon')).item;
    await until(async () => (await ok(call('GET', '/api/catalog?shop=1', null, u.session), 'katalog')).shop.items.some((x) => x.sku === item.id), 'balon satışta');
    await ok(call('POST', '/api/shop/buy', { sku: item.id, price: 300, days: 30, ref: rnd(6) }, u.session), 'balon al');
    assert.equal(await wealth(u), 300);
    const gone = await ok(call('POST', '/api/admin/shop/delete', { id: item.id }, a.session), 'balon sil');
    assert.ok(gone.refunded.coins >= 299, `iade ${gone.refunded.coins}`);
    assert.equal(await wealth(u), 300 - gone.refunded.coins, 'eşyanın iade edilen kısmı sayılmaz');

    // A seat color the room has for good (seatdel:…): all of it comes back.
    const room = (await ok(call('POST', '/api/rooms', { title: `Puan ${rnd(2)}` }, u.session), 'oda')).room.id;
    const seat = (await ok(call('POST', '/api/admin/shop', { kind: 'seat', name: `Puan Rengi ${rnd(2)}`, price: 900, days: 0, look: { color: '#b9a7e0' } }, a.session), 'renk')).item;
    await until(async () => (await ok(call('GET', '/api/catalog?shop=1'), 'katalog')).shop.items.some((x) => x.sku === seat.id), 'renk satışta');
    const before = await wealth(u);
    await ok(call('POST', '/api/rooms/seat-color', { room, color: seat.id, price: 900, days: 0, ref: rnd(6) }, u.session), 'renk al');
    assert.equal(await wealth(u), before + 900);
    assert.equal((await ok(call('POST', '/api/admin/shop/delete', { id: seat.id }, a.session), 'renk sil')).refunded.coins, 900);
    assert.equal(await wealth(u), before, 'iade edilen koltuk rengi sayılmaz');

    // A room background (room-bgs.mjs takeBack, roombg:…:iade): the unused part of a term just begun.
    await ok(call('POST', '/api/admin/room-bgs/update', { id: 'rb-yildiz', price: 700, sale: true }, a.session), 'arka plan satışta');
    const shelf = async () => (await ok(call('GET', '/api/catalog?gifts=2&roombg=1'), 'katalog')).roomBgs.items.find((x) => x.id === 'rb-yildiz');
    await until(async () => (await shelf())?.price === 700, 'arka plan 700');
    await ok(call('POST', '/api/rooms/decor/buy', { room, sku: 'rb-yildiz', price: 700, days: 30, bgs: 2, ref: rnd(8) }, u.session), 'arka plan al');
    assert.equal(await wealth(u), before + 700);
    const left = await coins(u);
    await ok(call('POST', '/api/admin/room-bgs/delete', { id: 'rb-yildiz' }, a.session), 'arka plan sil');
    const back = (await coins(u)) - left;
    assert.ok(back >= 699, `iade ${back}`);
    assert.equal(await wealth(u), before + 700 - back, 'arka planın iade edilen kısmı sayılmaz');
  });

  /** Management's own Jeton Noktası with `coins` made for it (wholesale). */
  async function bankWith(coins) {
    const a = await admin();
    const bank = await person('Yönetim Bankası');
    await ok(call('POST', '/api/admin/jeton/bank', { user: bank.user.id, enabled: true }, a.session), 'banka');
    const made = (await ok(call('POST', '/api/admin/jeton/wholesale', { bank: bank.user.id, coins, paymentRef: 'URETIM-P', ref: rnd(6) }, a.session), 'üretim')).transfer;
    return { a, bank, made };
  }

  test('yanlış yönetim yüklemesi geri alınınca geri alınan jeton kişiye puan bırakmaz; harcadığı kısım sayılır', async () => {
    const { a, bank } = await bankWith(100_000);
    const x = await person('Yanlış Yüklenen');
    const friend = await person('Hediye Alan');
    const load = (await ok(call('POST', '/api/admin/jeton/load', { bank: bank.user.id, to: x.user.id, coins: 50_000, valueTl: 0, ref: rnd(8) }, a.session), 'yükleme')).transfer;
    assert.equal(await wealth(x), 0);
    // 1.000 of it spent on a gift before staff see the mistake: that part was spent, and stays counted.
    await ok(call('POST', '/api/wallet/gift', { to: friend.user.id, amount: 1000, ref: rnd(6) }, x.session), 'hediye');
    assert.equal(await wealth(x), 1000);
    const back = await ok(call('POST', '/api/admin/jeton/reverse', { transfer: load.id, reason: 'Yanlış tutar' }, a.session), 'geri al');
    assert.deepEqual([back.coins, back.spent], [49_000, 1000]);
    assert.equal(await coins(x), 0);
    assert.equal(await wealth(x), 1000, 'geri alınan 49.000 jeton harcama değil');
  });

  test('yönetim bankası: kişiye yüklemek ve üretimi geri almak bankanın harcaması değil', async () => {
    const { a, bank, made } = await bankWith(100_000);
    const x = await person('Yüklenen');
    await ok(call('POST', '/api/admin/jeton/load', { bank: bank.user.id, to: x.user.id, coins: 30_000, valueTl: 6600, ref: rnd(8) }, a.session), 'yükleme');
    assert.equal(await wealth(bank), 0, 'yönetim yüklemesi, Jeton Noktası satışı gibi, bankanın harcaması değil');
    await ok(call('POST', '/api/admin/jeton/wholesale/reverse', { transfer: made.id, reason: 'Fazla üretim' }, a.session), 'üretim geri');
    assert.equal(await coins(bank), 0);
    assert.equal(await wealth(bank), 0, 'üretimi geri almak harcama değil');
  });

  test('mağaza iadesi: geri alınmış ya da bekleyen teklifle puan eksiye düşmez, sıfır olur', async () => {
    const a = await person('Alıp İade Eden');
    const b = await person('Teklif Gelen');
    await ok(call('POST', '/api/wallet/purchase', { platform: 'test', productId: 'coins_1000', transactionId: rnd(8) }, a.session), 'satın alma');
    const r = await propose(a, b, 'kanka');
    await ok(call('POST', '/api/bonds/withdraw', { id: r.bond.id }, a.session), 'geri al');
    await propose(a, b, 'kanka');
    assert.equal(await wealth(a), 500, 'yalnız bekleyen teklif sayılır');
    const [p] = await q('SELECT id FROM purchases WHERE user_id = $1', [a.user.id]);
    await ok(call('POST', '/api/admin/purchases/refund', { purchase: Number(p.id) }, (await admin()).session), 'iade');
    assert.equal(await wealth(a), 0);
  });

  test('biriken toplam: dönüşler saklanan toplamın üstüne doğru eklenir; eski kuralla saklanan toplam baştan sayılır', async () => {
    const a = await person('Çok Satırlı');
    const b = await person('Karşı Taraf');
    await h.credit(a.user.id, 10_000);
    for (let i = 0; i < 55; i++) await h.debit(a.user.id, 10);
    assert.equal(await wealth(a), 550);
    const tally = async () => (await q('SELECT upto, wealth, rule FROM points_tally WHERE user_id = $1', [a.user.id]))[0];
    assert.equal(Number((await tally()).wealth), 550, '50 satırdan çok: toplam saklandı');
    const r = await propose(a, b, 'kanka');
    assert.equal(await wealth(a), 1050);
    await ok(call('POST', '/api/bonds/withdraw', { id: r.bond.id }, a.session), 'geri al');
    assert.equal(await wealth(a), 550);
    // A total kept under the rule before this one (TALLY_RULE 2, which kept withdrawn requests' points) is counted
    // again from the start on its next read.
    assert.ok(TALLY_RULE > 2);
    await q('UPDATE points_tally SET wealth = wealth + 500, rule = 2 WHERE user_id = $1', [a.user.id]);
    assert.equal(await wealth(a), 550, 'eski kuralın saklanan toplamı kullanılmaz');
    assert.equal((await tally()).rule, TALLY_RULE);
    assert.equal(Number((await tally()).wealth), 550);
  });
});
