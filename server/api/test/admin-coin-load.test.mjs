// Yönetim jeton yüklemesi (jeton.mjs): management makes its Jeton Noktası's stock (wholesale, at the price it gives),
// passes coins from it to a person from the panel, and takes a wrong load back: only the coins of that load still
// unspent, once. Admin only; the money checks run after the file (harness.mjs).
import { describe, test } from 'node:test';
import assert from 'node:assert/strict';

import { rnd, startApi } from './harness.mjs';

const h = startApi();
const { call, signUp } = h;
const q = (s, p) => h.sql.query(s, p);
const ok = async (p, what) => {
  const [st, j] = await p;
  assert.equal(st, 200, `${what}: ${j.error}`);
  return j;
};
const refused = async (p, code, re) => {
  const [st, j] = await p;
  assert.equal(st, code, `beklenen ${code}, gelen ${st}: ${j.error}`);
  if (re) assert.match(j.error, re);
  return j;
};
const coinsOf = async (u) => Number((await q('SELECT coins FROM users WHERE id = $1', [u.user.id])).rows[0].coins);

async function setup() {
  const admin = await signUp('Süper Yönetici');
  await q("UPDATE users SET role = 'admin' WHERE id = $1", [admin.user.id]);
  const bank = await signUp('Yönetim Jeton Noktası');
  await ok(call('POST', '/api/admin/jeton/bank', { user: bank.user.id, enabled: true }, admin.session), 'banka');
  return { admin, bank };
}
/** An approved agency streamer (a woman): a man's message to her is paid and waits for her answer (message-holds.mjs). */
async function streamer(name) {
  const a = await signUp(name);
  await q("UPDATE users SET gender = 'Kadın' WHERE id = $1", [a.user.id]);
  const ag = (await q("INSERT INTO agencies (code, name, level, status) VALUES ($1, $2, 1, 'approved') RETURNING id", [`Y${rnd(3).toUpperCase()}`, `Ajans ${rnd(3)}`])).rows[0].id;
  await q("INSERT INTO agency_streamers (streamer_id, agency_id, method) VALUES ($1, $2, 'admin')", [a.user.id, ag]);
  return a;
}
const notes = async (user, ref) => (await q("SELECT title, body FROM team_notices WHERE target = $1 AND category = 'bond' AND ref = $2", [user, ref])).rows;
const until = async (fn, what, ms = 5000) => {
  for (const end = Date.now() + ms; Date.now() < end; await new Promise((r) => setTimeout(r, 50))) {
    const v = await fn();
    if (v) return v;
  }
  assert.fail(`zaman aşımı: ${what}`);
};

describe('Yönetim jeton yüklemesi', () => {
  test('üretim fiyatsız (stok) yapılır; yükleme stoktan kişiye gider; liste stoku ve yüklemeyi gösterir', async () => {
    const { admin, bank } = await setup();
    await refused(call('POST', '/api/admin/jeton/wholesale', { bank: bank.user.id, coins: 100_000, paymentRef: 'URETIM-1', priceTl: 1234.5, ref: rnd(6) }, admin.session), 400, /fiyatsız/);
    const made = await ok(call('POST', '/api/admin/jeton/wholesale', { bank: bank.user.id, coins: 100_000, paymentRef: 'URETIM-1', ref: rnd(6) }, admin.session), 'üretim');
    assert.equal(made.transfer.valueTl, 0);
    const buyer = await signUp('Alıcı');
    const ref = rnd(8);
    const r = await ok(call('POST', '/api/admin/jeton/load', { bank: bank.user.id, to: buyer.user.id, coins: 5000, valueTl: 250, paymentRef: 'HAVALE-9', ref }, admin.session), 'yükleme');
    assert.equal(r.transfer.coins, 5000);
    assert.equal(r.transfer.valueTl, 250);
    assert.equal(r.transfer.unspent, 5000);
    assert.equal(await coinsOf(buyer), 5000);
    assert.equal(await coinsOf(bank), 95_000);
    // The same request again (a lost answer): once.
    const again = await ok(call('POST', '/api/admin/jeton/load', { bank: bank.user.id, to: buyer.user.id, coins: 5000, valueTl: 250, paymentRef: 'HAVALE-9', ref }, admin.session), 'tekrar');
    assert.equal(again.replay, true);
    assert.equal(await coinsOf(buyer), 5000);
    const list = await ok(call('GET', `/api/admin/jeton/loads?bank=${bank.user.id}`, null, admin.session), 'liste');
    assert.equal(list.loads.length, 1);
    assert.equal(list.banks.find((b) => b.id === bank.user.id).coins, 95_000);
    assert.ok(list.rateTl > 0);
    const [row] = (await q("SELECT kind, actor, value_tl FROM coin_transfers WHERE id = $1", [r.transfer.id])).rows;
    assert.deepEqual([row.kind, row.actor, Number(row.value_tl)], ['admin_load', admin.user.id, 250]);
    assert.equal((await q("SELECT count(*)::int AS n FROM audit_events WHERE action = 'jeton.admin_load' AND target = $1", [buyer.user.id])).rows[0].n, 1);
  });

  test('geri alma: yalnız harcanmamış kısmı bir kez döner; hepsi harcanmışsa reddedilir', async () => {
    const { admin, bank } = await setup();
    await ok(call('POST', '/api/admin/jeton/wholesale', { bank: bank.user.id, coins: 50_000, paymentRef: 'URETIM-2', ref: rnd(6) }, admin.session), 'üretim');
    const buyer = await signUp('Yanlış Kişi');
    const friend = await signUp('Arkadaş');
    const load = (await ok(call('POST', '/api/admin/jeton/load', { bank: bank.user.id, to: buyer.user.id, coins: 3000, valueTl: 150, ref: rnd(8) }, admin.session), 'yükleme')).transfer;
    // 1.999 of it already spent on a gift.
    await ok(call('POST', '/api/gifts/send', { to: friend.user.id, giftId: 'g4', count: 1, ref: rnd(6) }, buyer.session), 'hediye');
    const spentNow = 3000 - (await coinsOf(buyer));
    assert.ok(spentNow > 0);
    const back = await ok(call('POST', '/api/admin/jeton/reverse', { transfer: load.id }, admin.session), 'geri al');
    assert.equal(back.coins, 3000 - spentNow);
    assert.equal(back.spent, spentNow);
    assert.equal(await coinsOf(buyer), 0);
    assert.equal(await coinsOf(bank), 50_000 - 3000 + back.coins);
    const [audit] = (await q("SELECT detail FROM audit_events WHERE action = 'jeton.admin_reverse' AND target = $1", [buyer.user.id])).rows;
    assert.deepEqual([audit.detail.before, audit.detail.after], [{ coins: back.coins }, { coins: 0 }]);
    await refused(call('POST', '/api/admin/jeton/reverse', { transfer: load.id }, admin.session), 409, /zaten geri alındı/);
    const list = await ok(call('GET', '/api/admin/jeton/loads', null, admin.session), 'liste');
    const shown = list.loads.find((x) => x.id === load.id);
    assert.equal(shown.reversed.coins, back.coins);
    assert.equal(shown.unspent, 0);
    // Everything spent: nothing to take back.
    const other = await signUp('Hepsini Harcayan');
    const l2 = (await ok(call('POST', '/api/admin/jeton/load', { bank: bank.user.id, to: other.user.id, coins: 1999, valueTl: 100, ref: rnd(8) }, admin.session), 'yükleme 2')).transfer;
    const [, g] = await call('GET', '/api/catalog', null, other.session);
    const roket = g.gifts.find((x) => x.price === 1999);
    if (roket) {
      await ok(call('POST', '/api/gifts/send', { to: friend.user.id, giftId: roket.id, count: 1, ref: rnd(6) }, other.session), 'hepsi harcandı');
      await refused(call('POST', '/api/admin/jeton/reverse', { transfer: l2.id }, admin.session), 409, /hepsi harcanmış/);
    }
  });

  test('geri alma: bekleyen bağ isteğinin ve cevap bekleyen ücretli mesajın tuttuğu jeton da döner; sonradan kişiye geri gelmez', async () => {
    const { admin, bank } = await setup();
    await ok(call('POST', '/api/admin/jeton/wholesale', { bank: bank.user.id, coins: 20_000, paymentRef: 'URETIM-E', ref: rnd(6) }, admin.session), 'üretim');
    const man = await signUp('Yanlış Yüklenen Erkek');
    await q("UPDATE users SET gender = 'Erkek' WHERE id = $1", [man.user.id]);
    const friend = await signUp('Bağ İstenen');
    const star = await streamer('Cevap Bekleyen Yayıncı');
    // 300 coins of his own with a longer lock are spent first (wallet.mjs): the request holds them and 700 of the load.
    await h.credit(man.user.id, 300, { lockHours: 24 * 30 });
    const load = (await ok(call('POST', '/api/admin/jeton/load', { bank: bank.user.id, to: man.user.id, coins: 10_000, valueTl: 500, ref: rnd(8) }, admin.session), 'yükleme')).transfer;
    const bond = (await ok(call('POST', '/api/bonds/request', { to: friend.user.id, kind: 'kardes', price: 1000, ref: rnd(6) }, man.session), 'bağ isteği')).bond;
    const sent = await ok(call('POST', '/api/messages', { to: star.user.id, text: 'Merhaba', ref: rnd(6) }, man.session), 'ücretli mesaj');
    const fee = sent.hold?.coins ?? 0;
    assert.ok(fee > 0, 'mesajın ücreti cevabı bekliyor');
    const before = 10_300 - 1000 - fee;
    assert.equal(await coinsOf(man), before);

    const back = await ok(call('POST', '/api/admin/jeton/reverse', { transfer: load.id, reason: 'Fazla yüklendi' }, admin.session), 'geri al');
    // All of the load comes back, the part the request and the message held too; only his own 300 stay.
    assert.deepEqual([back.coins, back.spent, back.escrowCoins], [10_000, 0, 700 + fee]);
    assert.equal(await coinsOf(man), 300);
    assert.equal(await coinsOf(bank), 20_000);
    // The request and the message ended with the take-back: nothing they held can come back to him later.
    const [b] = (await q('SELECT status, end_reason FROM bonds WHERE id = $1', [bond.id])).rows;
    assert.deepEqual([b.status, b.end_reason], ['withdrawn', 'staff']);
    await refused(call('POST', '/api/bonds/withdraw', { id: bond.id }, man.session), 409);
    await refused(call('POST', '/api/bonds/respond', { id: bond.id, accept: true }, friend.session), 409);
    const [hold] = (await q('SELECT status, returned FROM message_holds WHERE message_id = $1', [sent.message.id])).rows;
    assert.deepEqual([hold.status, hold.returned], ['withdrawn', fee]);
    assert.equal((await ok(call('POST', '/api/messages', { to: man.user.id, text: 'Merhaba, nasılsın?', ref: rnd(6) }, star.session), 'cevap')).reward, undefined);
    assert.equal(await coinsOf(man), 300, 'geri çekme, cevap ve süre sonu jeton getirmez');
    const diamonds = async (u) => Number((await q('SELECT diamonds FROM users WHERE id = $1', [u.user.id])).rows[0].diamonds);
    assert.deepEqual([await diamonds(friend), await diamonds(star)], [0, 0]);
    const [audit] = (await q("SELECT detail FROM audit_events WHERE action = 'jeton.admin_reverse' AND target = $1", [man.user.id])).rows;
    assert.deepEqual(
      [audit.detail.coins, audit.detail.spent, audit.detail.escrowCoins, audit.detail.bonds, audit.detail.messages, audit.detail.before, audit.detail.after],
      [10_000, 0, 700 + fee, [bond.id], [sent.message.id], { coins: before }, { coins: 300 }],
    );
    // Both people of the request hear it ended, the requester why (bond-life.mjs).
    assert.match((await until(async () => (await notes(man.user.id, `bond:${bond.id}:staff-withdraw`))[0], 'isteyene bildirim')).body, /yanlış bir jeton yüklemesi/);
    assert.match((await until(async () => (await notes(friend.user.id, `bond:${bond.id}:withdraw`))[0], 'karşı tarafa bildirim')).body, /iptal edildi/);
    await refused(call('POST', '/api/admin/jeton/reverse', { transfer: load.id }, admin.session), 409, /zaten geri alındı/);
  });

  test('geri alma: yüklemenin jetonu yalnız bekleyen istekte duruyorsa da geri alınır; başka jetonla bekleyen istek sürer', async () => {
    const { admin, bank } = await setup();
    await ok(call('POST', '/api/admin/jeton/wholesale', { bank: bank.user.id, coins: 10_000, paymentRef: 'URETIM-F', ref: rnd(6) }, admin.session), 'üretim');
    const man = await signUp('İsteğe Koyan');
    const [x, y] = [await signUp('Bağ Bir'), await signUp('Bağ İki')];
    const load = (await ok(call('POST', '/api/admin/jeton/load', { bank: bank.user.id, to: man.user.id, coins: 1000, valueTl: 50, ref: rnd(8) }, admin.session), 'yükleme')).transfer;
    // All of the load waits in a request; a second request is paid with coins of his own, bought after.
    const held = (await ok(call('POST', '/api/bonds/request', { to: x.user.id, kind: 'kardes', price: 1000, ref: rnd(6) }, man.session), 'yükleme isteği')).bond;
    await h.credit(man.user.id, 500);
    const own = (await ok(call('POST', '/api/bonds/request', { to: y.user.id, kind: 'kanka', price: 500, ref: rnd(6) }, man.session), 'kendi isteği')).bond;
    assert.equal(await coinsOf(man), 0);
    const back = await ok(call('POST', '/api/admin/jeton/reverse', { transfer: load.id, reason: 'Yanlış kişi' }, admin.session), 'geri al');
    assert.deepEqual([back.coins, back.spent, back.escrowCoins], [1000, 0, 1000]);
    assert.equal(await coinsOf(bank), 10_000);
    const status = async (id) => (await q('SELECT status FROM bonds WHERE id = $1', [id])).rows[0].status;
    assert.deepEqual([await status(held.id), await status(own.id)], ['withdrawn', 'pending']);
    // His own request goes on as before: refused, its coins go back to him.
    await ok(call('POST', '/api/bonds/respond', { id: own.id, accept: false }, y.session), 'red');
    assert.equal(await coinsOf(man), 500);
  });

  test('geri alma yarışta: istek kabul edilirken, mesaj cevaplanırken, yeni istek ve hediye giderken kilitlenmeden biter; jeton bir kez sayılır', async () => {
    const { admin, bank } = await setup();
    for (let round = 0; round < 4; round++) {
      await ok(call('POST', '/api/admin/jeton/wholesale', { bank: bank.user.id, coins: 10_000, paymentRef: `URETIM-R${round}`, ref: rnd(6) }, admin.session), 'üretim');
      const stock = await coinsOf(bank);
      const man = await signUp(`Yarışan ${round}`);
      await q("UPDATE users SET gender = 'Erkek' WHERE id = $1", [man.user.id]);
      const [friend, other] = [await signUp(`İstenen ${round}`), await signUp(`Yeni ${round}`)];
      const star = await streamer(`Yarışan Yayıncı ${round}`);
      const load = (await ok(call('POST', '/api/admin/jeton/load', { bank: bank.user.id, to: man.user.id, coins: 10_000, valueTl: 500, ref: rnd(8) }, admin.session), 'yükleme')).transfer;
      const bond = (await ok(call('POST', '/api/bonds/request', { to: friend.user.id, kind: 'kardes', price: 1000, ref: rnd(6) }, man.session), 'bağ isteği')).bond;
      const sent = await ok(call('POST', '/api/messages', { to: star.user.id, text: 'Merhaba', ref: rnd(6) }, man.session), 'ücretli mesaj');
      const fee = sent.hold.coins;
      const [rev, accept, answer, ask, gift] = await Promise.all([
        call('POST', '/api/admin/jeton/reverse', { transfer: load.id, reason: 'Yarış' }, admin.session),
        call('POST', '/api/bonds/respond', { id: bond.id, accept: true }, friend.session),
        call('POST', '/api/messages', { to: man.user.id, text: 'Merhaba, nasılsın?', ref: rnd(6) }, star.session),
        call('POST', '/api/bonds/request', { to: other.user.id, kind: 'kanka', price: 500, ref: rnd(6) }, man.session),
        call('POST', '/api/gifts/send', { to: friend.user.id, giftId: 'g4', count: 1, ref: rnd(6) }, man.session),
      ]);
      assert.equal(rev[0], 200, rev[1].error);
      assert.ok([200, 409].includes(accept[0]), `kabul ${accept[0]} ${accept[1].error}`);
      assert.equal(answer[0], 200, answer[1].error);
      assert.ok([200, 409].includes(ask[0]), `yeni istek ${ask[0]} ${ask[1].error}`);
      assert.ok([200, 409].includes(gift[0]), `hediye ${gift[0]} ${gift[1].error}`);
      // Whatever the order: he keeps nothing of the load, and what left him went once, to whoever it says.
      const won = (await q('SELECT status FROM message_holds WHERE message_id = $1', [sent.message.id])).rows[0].status === 'won';
      const accepted = accept[0] === 200;
      const gave = gift[0] === 200 ? gift[1].total ?? 0 : 0;
      assert.equal(await coinsOf(man), 0, `kalan jeton (tur ${round})`);
      assert.equal(rev[1].coins + rev[1].spent, 10_000);
      assert.equal(rev[1].spent, (accepted ? 1000 : 0) + (won ? fee : 0) + gave, `harcanan (tur ${round}): ${JSON.stringify(rev[1])}`);
      assert.equal(await coinsOf(bank), stock - 10_000 + rev[1].coins);
      assert.equal(Boolean(answer[1].reward), won);
      const left = await q("SELECT count(*)::int AS n FROM bonds WHERE a = $1 AND status = 'pending'", [man.user.id]);
      assert.equal(left.rows[0].n, 0, 'yüklemeyle bekleyen istek kalmaz');
    }
  });

  test('VIP puanı: yönetim yüklemesi ve Jeton Noktası satışı jeton kadar puan verir; geri alınan yükleme puanını götürür; toptan vermez', async () => {
    const { admin, bank } = await setup();
    const svip = async (u) => Number((await q('SELECT svip_xp FROM users WHERE id = $1', [u.user.id])).rows[0].svip_xp);
    await ok(call('POST', '/api/admin/jeton/wholesale', { bank: bank.user.id, coins: 100_000, paymentRef: 'URETIM-V', ref: rnd(6) }, admin.session), 'üretim');
    assert.equal(await svip(bank), 0, 'toptan stok puan vermez');
    const loaded = await signUp('Yüklenen');
    const load = (await ok(call('POST', '/api/admin/jeton/load', { bank: bank.user.id, to: loaded.user.id, coins: 30_000, valueTl: 6600, ref: rnd(8) }, admin.session), 'yükleme')).transfer;
    assert.equal(await svip(loaded), 30_000, '30.000 puan: VIP 1 (25.000)');
    const [, meJ] = await call('GET', '/api/me', null, loaded.session);
    assert.equal(meJ.user.svipXp, 30_000);
    await ok(call('POST', '/api/admin/jeton/reverse', { transfer: load.id, reason: 'Yanlış kişi' }, admin.session), 'geri al');
    assert.equal(await svip(loaded), 0, 'yanlış yüklemenin puanı gider');
    const bought = await signUp('Bayiden Alan');
    await ok(call('POST', '/api/jeton/transfer', { to: bought.user.id, coins: 62_500, ref: rnd(8) }, bank.session), 'bayi satışı');
    assert.equal(await svip(bought), 62_500, 'Jeton Noktası satışı: VIP 2 (62.500)');
    assert.equal(await svip(bank), 0, 'satan bayi puan almaz');
    // The buyer reads it in Mesajlar › SimilarClub Sistem (system-notices.mjs), once per transfer.
    const msg = (await q("SELECT title, body FROM team_notices WHERE target = $1 AND category = 'coins_bank'", [bought.user.id])).rows;
    assert.equal(msg.length, 1);
    assert.match(msg[0].body, /^Hesabınıza 62\.500 jeton .+ Coins Bank tarafından yüklenmiştir\.$/);
  });

  test('yalnız yönetici; geçersiz tutar, stoğu yetmeyen banka ve banka olmayan hesap reddedilir', async () => {
    const { admin, bank } = await setup();
    const user = await signUp('Sıradan');
    const buyer = await signUp('Alıcı 3');
    const body = (x = {}) => ({ bank: bank.user.id, to: buyer.user.id, coins: 1000, valueTl: 50, ref: rnd(8), ...x });
    await refused(call('POST', '/api/admin/jeton/load', body(), user.session), 403);
    await refused(call('GET', '/api/admin/jeton/loads', null, user.session), 403);
    await refused(call('POST', '/api/admin/jeton/load', body({ valueTl: -1 }), admin.session), 400, /Ödenen tutar/);
    await refused(call('POST', '/api/admin/jeton/load', body({ valueTl: 1.234 }), admin.session), 400);
    await refused(call('POST', '/api/admin/jeton/load', body({ coins: 0 }), admin.session), 400);
    await refused(call('POST', '/api/admin/jeton/load', body(), admin.session), 409, /Yetersiz/);
    await refused(call('POST', '/api/admin/jeton/load', body({ bank: user.user.id }), admin.session), 404, /Jeton Noktası/);
    await refused(call('POST', '/api/admin/jeton/load', body({ to: bank.user.id }), admin.session), 400);
    await refused(call('POST', '/api/admin/jeton/wholesale', { bank: bank.user.id, coins: 10, paymentRef: 'X', priceTl: 'abc', ref: rnd(6) }, admin.session), 400, /Toptan fiyat/);
    assert.equal(await coinsOf(buyer), 0);
  });

  test('geri alınan yükleme mağaza jetonunun izini ve kilidini korur: satın alma iade edilince jetonlar bankadan da gider', async () => {
    const { admin, bank } = await setup();
    // The bank's stock is a store purchase (Google Play's path; test platform here): its lots carry the store lock.
    await ok(call('POST', '/api/wallet/purchase', { platform: 'test', productId: 'coins_1000', transactionId: rnd(8) }, bank.session), 'banka satın alması');
    const stock = await coinsOf(bank);
    assert.ok(stock >= 1000);
    const person = await signUp('Yüklenen Kişi');
    const load = (await ok(call('POST', '/api/admin/jeton/load', { bank: bank.user.id, to: person.user.id, coins: stock, valueTl: 100, ref: rnd(8) }, admin.session), 'yükleme')).transfer;
    const theirs = (await q('SELECT id, lock_hours FROM coin_lots WHERE user_id = $1 AND transfer_id = $2 ORDER BY id', [person.user.id, load.id])).rows;
    const back = await ok(call('POST', '/api/admin/jeton/reverse', { transfer: load.id, reason: 'Yanlış kişi' }, admin.session), 'geri al');
    assert.equal(back.coins, stock);
    assert.equal(await coinsOf(bank), stock);
    // One lot back per lot taken, pointing at it and with its lock (the store's 7 days, not the Jeton Noktası's 1).
    const returned = (await q('SELECT source_lot, source_user, lock_hours, channel FROM coin_lots WHERE user_id = $1 AND transfer_id = $2 ORDER BY id', [bank.user.id, back.transfer])).rows;
    assert.deepEqual(
      returned.map((l) => [Number(l.source_lot), l.source_user, l.lock_hours, l.channel]),
      theirs.map((l) => [Number(l.id), person.user.id, l.lock_hours, 'toptan']),
    );
    assert.ok(returned.every((l) => l.lock_hours >= 24 * 7), 'mağaza kilidi');
    // The store refunds the purchase: the trail runs purchase lot → the person's lot → the bank's returned lot.
    const p = (await q('SELECT id FROM purchases WHERE user_id = $1', [bank.user.id])).rows[0];
    const r = await ok(call('POST', '/api/admin/purchases/refund', { purchase: Number(p.id) }, admin.session), 'iade');
    assert.equal(r.coins, stock);
    assert.equal(await coinsOf(bank), 0, 'iade edilen jeton bankada kalmaz');
  });
});

describe('Toptan üretimi geri alma', () => {
  test('yalnız satılmamış kısım bir kez geri alınır; liste ve denetim kaydı gösterir', async () => {
    const { admin, bank } = await setup();
    const made = (await ok(call('POST', '/api/admin/jeton/wholesale', { bank: bank.user.id, coins: 10_000, paymentRef: 'URETIM-G', ref: rnd(6) }, admin.session), 'üretim')).transfer;
    const buyer = await signUp('Alıcı G');
    await ok(call('POST', '/api/admin/jeton/load', { bank: bank.user.id, to: buyer.user.id, coins: 4000, valueTl: 200, ref: rnd(8) }, admin.session), 'yükleme');
    const back = await ok(call('POST', '/api/admin/jeton/wholesale/reverse', { transfer: made.id, reason: 'Fazla yazıldı' }, admin.session), 'geri al');
    assert.deepEqual([back.coins, back.sold, back.priceTl], [6000, 4000, 0]);
    assert.equal(await coinsOf(bank), 0);
    assert.equal(await coinsOf(buyer), 4000, 'satılmış jeton alıcıda kalır');
    const [row] = (await q('SELECT kind, from_user, to_user, coins, value_tl, reverses FROM coin_transfers WHERE id = $1', [back.transfer])).rows;
    assert.deepEqual([row.kind, row.from_user, row.to_user, Number(row.coins), Number(row.value_tl), Number(row.reverses)], ['wholesale_reverse', bank.user.id, bank.user.id, 6000, 0, made.id]);
    const [led] = (await q("SELECT amount, detail FROM ledger WHERE user_id = $1 AND ref = $2", [bank.user.id, `jeton-toptan-geri:${made.id}`])).rows;
    assert.equal(Number(led.amount), -6000);
    // No price: finance-sync.mjs sends it as a spend of the stock, not a refund.
    assert.deepEqual([led.detail.priceTl, led.detail.wholesalePriceTl, typeof led.detail.wholesaleLedger], [0, 0, 'number']);
    const [audit] = (await q("SELECT actor, detail FROM audit_events WHERE action = 'jeton.wholesale_reverse' AND target = $1", [bank.user.id])).rows;
    assert.deepEqual([audit.actor, audit.detail.coins, audit.detail.reason], [admin.user.id, 6000, 'Fazla yazıldı']);
    assert.deepEqual([audit.detail.before, audit.detail.after], [{ coins: 6000, unsold: 6000 }, { coins: 0, unsold: 0 }]);
    await refused(call('POST', '/api/admin/jeton/wholesale/reverse', { transfer: made.id, reason: 'Tekrar' }, admin.session), 409, /zaten geri alındı/);
    const list = await ok(call('GET', `/api/admin/jeton/loads?bank=${bank.user.id}`, null, admin.session), 'liste');
    const shown = list.wholesales.find((x) => x.id === made.id);
    assert.deepEqual([shown.coins, shown.priceTl, shown.unsold, shown.reversed.coins, shown.reversed.priceTl], [10_000, 0, 0, 6000, 0]);
    // The bank's own list: the new app (?kinds=2) gets the take-back once; an older APK, which has no line for it and
    // would show "Jeton satışı" to the bank itself, doesn't get it at all (its other rows are as before).
    const [, mine] = await call('GET', '/api/jeton/transfers?kinds=2', null, bank.session);
    assert.equal(mine.rows.filter((t) => t.kind === 'wholesale_reverse').length, 1);
    const [, older] = await call('GET', '/api/jeton/transfers', null, bank.session);
    assert.equal(older.rows.some((t) => t.kind === 'wholesale_reverse'), false);
    assert.deepEqual(older.rows.map((t) => t.id), mine.rows.filter((t) => t.kind !== 'wholesale_reverse').map((t) => t.id));
    assert.equal(older.rows.some((t) => t.from?.id === bank.user.id && t.to?.id === bank.user.id), false, 'bankadan kendine satış görünmez');
  });

  test('yanlış üretim yüklenip yükleme geri alınınca bankaya dönen jeton da üretimle birlikte geri alınır', async () => {
    const { admin, bank } = await setup();
    const made = (await ok(call('POST', '/api/admin/jeton/wholesale', { bank: bank.user.id, coins: 10_000, paymentRef: 'URETIM-Z', ref: rnd(6) }, admin.session), 'üretim')).transfer;
    const person = await signUp('Yanlış Yüklenen');
    const load = (await ok(call('POST', '/api/admin/jeton/load', { bank: bank.user.id, to: person.user.id, coins: 10_000, valueTl: 0, ref: rnd(8) }, admin.session), 'yükleme')).transfer;
    const listed = async () => (await ok(call('GET', `/api/admin/jeton/loads?bank=${bank.user.id}`, null, admin.session), 'liste')).wholesales.find((x) => x.id === made.id);
    assert.equal((await listed()).unsold, 0, 'hepsi yüklendi');
    await ok(call('POST', '/api/admin/jeton/reverse', { transfer: load.id, reason: 'Yanlış kişi' }, admin.session), 'yükleme geri');
    assert.equal(await coinsOf(bank), 10_000);
    // The coins came back in a lot of their own (on the wholesale's trail): the panel counts them as unsold again.
    assert.equal((await listed()).unsold, 10_000);
    const back = await ok(call('POST', '/api/admin/jeton/wholesale/reverse', { transfer: made.id, reason: 'Fazladan sıfır' }, admin.session), 'üretim geri');
    assert.deepEqual([back.coins, back.sold, back.priceTl], [10_000, 0, 0]);
    assert.equal(await coinsOf(bank), 0);
    assert.equal(await coinsOf(person), 0);
    const [led] = (await q('SELECT detail FROM ledger WHERE user_id = $1 AND ref = $2', [bank.user.id, `jeton-toptan-geri:${made.id}`])).rows;
    assert.equal(led.detail.lots.reduce((s, x) => s + x.amount, 0), 10_000);
    assert.ok(led.detail.lots.every((x) => x.channel === 'toptan'));
    const shown = await listed();
    assert.deepEqual([shown.unsold, shown.reversed.coins, shown.reversed.priceTl], [0, 10_000, 0]);
    // Another wholesale's coins stay: only this wholesale's trail is taken.
    const other = (await ok(call('POST', '/api/admin/jeton/wholesale', { bank: bank.user.id, coins: 3000, paymentRef: 'URETIM-Z2', ref: rnd(6) }, admin.session), 'üretim 2')).transfer;
    assert.equal((await listed()).unsold, 0);
    assert.equal((await ok(call('GET', `/api/admin/jeton/loads?bank=${bank.user.id}`, null, admin.session), 'liste')).wholesales.find((x) => x.id === other.id).unsold, 3000);
  });

  test('neden zorunlu; yönetim yüklemesi ve olmayan kayıt reddedilir; hepsi satılmışsa geri alınacak yok; yalnız yönetici', async () => {
    const { admin, bank } = await setup();
    const user = await signUp('Sıradan G');
    const made = (await ok(call('POST', '/api/admin/jeton/wholesale', { bank: bank.user.id, coins: 2000, paymentRef: 'URETIM-H', ref: rnd(6) }, admin.session), 'üretim')).transfer;
    await refused(call('POST', '/api/admin/jeton/wholesale/reverse', { transfer: made.id, reason: 'x' }, user.session), 403);
    await refused(call('POST', '/api/admin/jeton/wholesale/reverse', { transfer: made.id }, admin.session), 400, /Neden/);
    await refused(call('POST', '/api/admin/jeton/wholesale/reverse', { transfer: 0, reason: 'x' }, admin.session), 400);
    const load = (await ok(call('POST', '/api/admin/jeton/load', { bank: bank.user.id, to: user.user.id, coins: 2000, valueTl: 100, ref: rnd(8) }, admin.session), 'yükleme')).transfer;
    await refused(call('POST', '/api/admin/jeton/wholesale/reverse', { transfer: load.id, reason: 'x' }, admin.session), 404, /bulunamadı/);
    await refused(call('POST', '/api/admin/jeton/wholesale/reverse', { transfer: made.id, reason: 'x' }, admin.session), 409, /hepsi satılmış/);
    assert.equal(await coinsOf(user), 2000);
    assert.equal((await q('SELECT count(*)::int AS n FROM coin_transfers WHERE reverses = $1', [made.id])).rows[0].n, 0);
  });

  test('aynı anda iki geri alma: biri olur, öteki 409; bankanın satışıyla yarışta jeton bir kez düşer', async () => {
    const { admin, bank } = await setup();
    const made = (await ok(call('POST', '/api/admin/jeton/wholesale', { bank: bank.user.id, coins: 5000, paymentRef: 'URETIM-Y', priceTl: 0, ref: rnd(6) }, admin.session), 'üretim')).transfer;
    const buyer = await signUp('Yarışan Alıcı');
    const [a, b, sale] = await Promise.all([
      call('POST', '/api/admin/jeton/wholesale/reverse', { transfer: made.id, reason: 'Yarış 1' }, admin.session),
      call('POST', '/api/admin/jeton/wholesale/reverse', { transfer: made.id, reason: 'Yarış 2' }, admin.session),
      call('POST', '/api/jeton/transfer', { to: buyer.user.id, coins: 1000, ref: rnd(8) }, bank.session),
    ]);
    assert.deepEqual([a[0], b[0]].sort(), [200, 409]);
    const won = a[0] === 200 ? a[1] : b[1];
    const sold = sale[0] === 200 ? 1000 : 0;
    assert.equal(won.coins, 5000 - sold);
    assert.equal(won.priceTl, 0);
    assert.equal(await coinsOf(bank), 0);
    assert.equal(await coinsOf(buyer), sold);
  });
});

describe('Jeton Noktası özeti', () => {
  test('dönemde banka başına satış, yükleme, geri alma, üretim ve bakiye; tarihler doğrulanır; yalnız yönetici', async () => {
    const { admin, bank } = await setup();
    await ok(call('POST', '/api/admin/jeton/wholesale', { bank: bank.user.id, coins: 20_000, paymentRef: 'URETIM-O', ref: rnd(6) }, admin.session), 'üretim');
    const w2 = (await ok(call('POST', '/api/admin/jeton/wholesale', { bank: bank.user.id, coins: 1000, paymentRef: 'URETIM-O2', priceTl: 0, ref: rnd(6) }, admin.session), 'bedava üretim')).transfer;
    const p1 = await signUp('Özet Alıcı 1');
    const p2 = await signUp('Özet Alıcı 2');
    await ok(call('POST', '/api/jeton/transfer', { to: p1.user.id, coins: 1500, ref: rnd(8) }, bank.session), 'satış 1');
    await ok(call('POST', '/api/jeton/transfer', { to: p2.user.id, coins: 500, ref: rnd(8) }, bank.session), 'satış 2');
    const l = (await ok(call('POST', '/api/admin/jeton/load', { bank: bank.user.id, to: p1.user.id, coins: 3000, valueTl: 150.5, ref: rnd(8) }, admin.session), 'yükleme')).transfer;
    const l2 = (await ok(call('POST', '/api/admin/jeton/load', { bank: bank.user.id, to: p2.user.id, coins: 2000, valueTl: 100, ref: rnd(8) }, admin.session), 'yükleme 2')).transfer;
    await ok(call('POST', '/api/admin/jeton/reverse', { transfer: l.id }, admin.session), 'yükleme geri');
    // p2 spends 1,500 (the 500 bought first, then 1,000 of the load): half of load 2 comes back, with half its TL.
    await h.debit(p2.user.id, 1500);
    assert.equal((await ok(call('POST', '/api/admin/jeton/reverse', { transfer: l2.id }, admin.session), 'yükleme 2 geri')).coins, 1000);
    await ok(call('POST', '/api/admin/jeton/wholesale/reverse', { transfer: w2.id, reason: 'Deneme' }, admin.session), 'üretim geri');

    const s = await ok(call('GET', '/api/admin/jeton/summary', null, admin.session), 'özet');
    assert.match(s.from, /^\d{4}-\d{2}-01$/);
    const mine = s.banks.find((b) => b.id === bank.user.id);
    assert.ok(mine.active);
    // TL: what the sales were booked at, 1.500 and 500 coins × 0,22 × 0,95 = 313,50 + 104,50.
    assert.deepEqual(mine.sold, { count: 2, coins: 2000, tl: 418 });
    assert.deepEqual(mine.loads, { count: 2, coins: 5000, tl: 250.5 });
    // Taken back: all of load 1 (3,000 coins, its 150.50 TL) and half of load 2 (1,000 coins, 50 TL of its 100).
    assert.deepEqual(mine.loadsBack, { count: 2, coins: 4000, tl: 200.5 });
    assert.deepEqual(mine.diamondBuys, { count: 0, diamonds: 0, tl: 0 });
    assert.deepEqual(mine.wholesale, { count: 2, coins: 21_000, tl: 0 });
    assert.equal(mine.wholesaleBack.count, 1);
    assert.equal(mine.wholesaleBack.tl, 0);
    assert.equal(mine.coins, await coinsOf(bank));
    assert.equal(mine.coins, 21_000 - 2000 - 5000 + 4000 - mine.wholesaleBack.coins);
    assert.equal(s.total.loadsBack.tl >= 200.5, true);
    // The total adds every bank's figures, and the balances of the banks open now.
    assert.ok(s.total.sold.coins >= 2000 && s.total.wholesale.coins >= 21_000);
    assert.equal(s.total.coins, s.banks.filter((b) => b.active).reduce((t, b) => t + b.coins, 0));

    // A period with nothing of theirs: zeros, the balance as it is now.
    const old = await ok(call('GET', '/api/admin/jeton/summary?from=2020-01-01&to=2020-01-31', null, admin.session), 'eski dönem');
    const then = old.banks.find((b) => b.id === bank.user.id);
    assert.deepEqual([then.sold.count, then.loads.coins, then.wholesale.tl, then.coins], [0, 0, 0, mine.coins]);
    // A bank turned back into a plain account still shows with its figures, as no longer open.
    await ok(call('POST', '/api/admin/jeton/bank', { user: bank.user.id, enabled: false }, admin.session), 'kapat');
    const after = await ok(call('GET', `/api/admin/jeton/summary?from=${s.from}&to=${s.to}`, null, admin.session), 'kapalı banka');
    const closed = after.banks.find((b) => b.id === bank.user.id);
    assert.deepEqual([closed.active, closed.sold.coins], [false, 2000]);

    await refused(call('GET', '/api/admin/jeton/summary?from=2026-13-01', null, admin.session), 400, /Başlangıç/);
    await refused(call('GET', '/api/admin/jeton/summary?from=2026-02-30&to=2026-03-01', null, admin.session), 400);
    await refused(call('GET', '/api/admin/jeton/summary?from=2026-05-02&to=2026-05-01', null, admin.session), 400, /bitişten sonra/);
    await refused(call('GET', '/api/admin/jeton/summary?from=2024-01-01&to=2026-01-01', null, admin.session), 400, /bir yıllık/);
    await refused(call('GET', '/api/admin/jeton/summary', null, p1.session), 403);
  });
});
