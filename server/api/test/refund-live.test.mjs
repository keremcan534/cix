// A take-back reaches the open app at once (owners, 17 Dec 2026: "uygulamada jetonun düşmesi biraz geç oldu"): a
// store refund (jeton.mjs refundPurchase, which the web store's refund webhook and Google's voided list also use), a
// reversed load or wholesale and a revoked invite reward tell the open line 'wallet' once committed (live-line.mjs
// lineWallet), and a refund leaves each account it took coins from one SimilarClub Sistem notice (refund-notice.mjs).
import { describe, test } from 'node:test';
import assert from 'node:assert/strict';

import { rnd, startApi } from './harness.mjs';

const h = startApi({ LIVE_BEAT_MS: '200' });
const { call, signUp } = h;
const q = (s, p) => h.sql.query(s, p);
const ok = async (p, what) => {
  const [st, j] = await p;
  assert.equal(st, 200, `${what}: ${j.error}`);
  return j;
};
const coinsOf = async (u) => Number((await q('SELECT coins FROM users WHERE id = $1', [u.user.id])).rows[0].coins);
const buy = (s, productId = 'coins_1000') => ok(call('POST', '/api/wallet/purchase', { platform: 'test', productId, transactionId: rnd(8) }, s), 'satın alma');
const refundNotes = async (u) => (await q("SELECT title, body, ref, data, kind FROM team_notices WHERE target = $1 AND category = 'refund' ORDER BY id", [u.user.id])).rows;
const until = async (fn, what, ms = 3000) => {
  for (const end = Date.now() + ms; Date.now() < end; await new Promise((r) => setTimeout(r, 50))) {
    const v = await fn();
    if (v) return v;
  }
  throw new Error(`beklenmedi: ${what}`);
};

async function staff() {
  const a = await signUp('Yönetici');
  await q("UPDATE users SET role = 'admin' WHERE id = $1", [a.user.id]);
  return a;
}
async function bankOf(admin) {
  const b = await signUp('Jeton Noktası');
  await ok(call('POST', '/api/admin/jeton/bank', { user: b.user.id, enabled: true }, admin.session), 'banka');
  return b;
}

/** An open live line; `next(type)` waits for that type's next event (2 s at most), `seen(type)` counts them so far. */
async function open(session) {
  const ctl = new AbortController();
  const res = await fetch(`${h.base}/api/live`, { headers: { authorization: `Bearer ${session}` }, signal: ctl.signal });
  const events = [];
  (async () => {
    const dec = new TextDecoder();
    let raw = '';
    try {
      for await (const chunk of res.body) {
        raw += dec.decode(chunk, { stream: true });
        let i;
        while ((i = raw.indexOf('\n\n')) >= 0) {
          for (const l of raw.slice(0, i).split('\n')) if (l.startsWith('data: ')) events.push(JSON.parse(l.slice(6)));
          raw = raw.slice(i + 2);
        }
      }
    } catch {
      // closed
    }
  })();
  const next = async (type) => {
    const end = Date.now() + 2000;
    for (;;) {
      const at = events.findIndex((e) => e.type === type);
      if (at >= 0) return events.splice(at, 1)[0];
      if (Date.now() > end) throw new Error(`no ${type} event (got ${JSON.stringify(events)})`);
      await new Promise((r) => setTimeout(r, 30));
    }
  };
  // The line's ": ok" has come once the server answered; give it a moment to be listed.
  assert.equal(res.status, 200);
  await new Promise((r) => setTimeout(r, 100));
  return { events, next, seen: (type) => events.filter((e) => e.type === type).length, close: () => ctl.abort() };
}

describe('İade anında uygulamaya ulaşır', () => {
  test('mağaza iadesi: alıcının ve elması alınan yayıncının açık hattı hemen "wallet" duyar; alıcıya tek iade bildirimi', async () => {
    const admin = await staff();
    const buyer = await signUp('İadeci');
    const host = await signUp('Yayıncı');
    await buy(buyer.session, 'coins_5000');
    assert.equal((await call('POST', '/api/wallet/gift', { to: host.user.id, amount: 2000, ref: rnd(6) }, buyer.session))[0], 200);
    const p = (await q('SELECT id FROM purchases WHERE user_id = $1', [buyer.user.id])).rows[0];
    const left = await coinsOf(buyer);
    const lb = await open(buyer.session);
    const lh = await open(host.session);
    try {
      const r = await ok(call('POST', '/api/admin/purchases/refund', { purchase: Number(p.id) }, admin.session), 'iade');
      await lb.next('wallet');
      await lh.next('wallet');
      // Every coin left came from the purchase (5.000 and its first-purchase gift): all of it goes.
      assert.equal(r.coins, left);
      assert.equal(await coinsOf(buyer), 0);
      // The notice, with the buyer's own amount and no cash sound (category refund, not topup/coins_bank).
      const notes = await until(async () => {
        const n = await refundNotes(buyer);
        return n.length ? n : null;
      }, 'iade bildirimi');
      assert.equal(notes.length, 1);
      assert.equal(notes[0].ref, `refund:${p.id}`);
      assert.equal(notes[0].kind, 'notice');
      assert.match(notes[0].title, /İade: jeton geri alındı/);
      const taken = left;
      assert.equal(notes[0].data.coins, taken);
      assert.match(notes[0].body, new RegExp(`İade: ${taken.toLocaleString('tr-TR').replace('.', '\\.')} jeton hesabından geri alındı\\.`));
      assert.match(notes[0].body, /Ödemen iade edildiği için/);
      // The push rang the team line too (system-notices.mjs PUSH has 'refund').
      await lb.next('team');
      // The host lost diamonds, not coins: the balance is read again, no coin notice.
      assert.equal((await refundNotes(host)).length, 0);

      // A second refund changes nothing and tells nobody again.
      const before = lb.seen('wallet');
      assert.equal((await call('POST', '/api/admin/purchases/refund', { purchase: Number(p.id) }, admin.session))[0], 409);
      await new Promise((r) => setTimeout(r, 300));
      assert.equal(lb.seen('wallet'), before);
      assert.equal((await refundNotes(buyer)).length, 1);
    } finally {
      lb.close();
      lh.close();
    }
  });

  test('Jeton Noktası üzerinden geçen jeton: alıcı da kendi miktarıyla, "sana ulaşan jetonlar" diye duyar', async () => {
    const admin = await staff();
    const bank = await bankOf(admin);
    const buyer = await signUp('Müşteri');
    await buy(bank.session, 'coins_1000');
    await ok(call('POST', '/api/jeton/transfer', { to: buyer.user.id, coins: 1500, paymentRef: 'HAVALE-1', ref: rnd(6) }, bank.session), 'aktarım');
    const p = (await q('SELECT id FROM purchases WHERE user_id = $1', [bank.user.id])).rows[0];
    const lb = await open(buyer.session);
    try {
      await ok(call('POST', '/api/admin/purchases/refund', { purchase: Number(p.id) }, admin.session), 'iade');
      await lb.next('wallet');
      const notes = await until(async () => {
        const n = await refundNotes(buyer);
        return n.length ? n : null;
      }, 'müşterinin bildirimi');
      assert.equal(notes.length, 1);
      assert.ok(notes[0].data.coins > 0);
      assert.match(notes[0].body, /Sana ulaşan jetonların geldiği bir satın alma iade edildiği için/);
      assert.equal(await coinsOf(buyer), 1500 - notes[0].data.coins);
    } finally {
      lb.close();
    }
  });

  test('yönetim yüklemesinin geri alınması da açık hatta hemen "wallet" der', async () => {
    const admin = await staff();
    const bank = await bankOf(admin);
    await ok(call('POST', '/api/admin/jeton/wholesale', { bank: bank.user.id, coins: 50_000, paymentRef: 'URETIM-1', ref: rnd(6) }, admin.session), 'üretim');
    const buyer = await signUp('Yanlış Kişi');
    const load = (await ok(call('POST', '/api/admin/jeton/load', { bank: bank.user.id, to: buyer.user.id, coins: 3000, valueTl: 150, ref: rnd(8) }, admin.session), 'yükleme')).transfer;
    const lb = await open(buyer.session);
    const lk = await open(bank.session);
    try {
      await ok(call('POST', '/api/admin/jeton/reverse', { transfer: load.id }, admin.session), 'geri al');
      await lb.next('wallet');
      await lk.next('wallet');
      assert.equal(await coinsOf(buyer), 0);
    } finally {
      lb.close();
      lk.close();
    }
  });

  test('geri alınamayan (reddedilen) işlem hatta bir şey söylemez', async () => {
    const admin = await staff();
    const bank = await bankOf(admin);
    await ok(call('POST', '/api/admin/jeton/wholesale', { bank: bank.user.id, coins: 10_000, paymentRef: 'URETIM-2', ref: rnd(6) }, admin.session), 'üretim');
    const buyer = await signUp('Harcayan');
    const friend = await signUp('Arkadaş');
    const load = (await ok(call('POST', '/api/admin/jeton/load', { bank: bank.user.id, to: buyer.user.id, coins: 1000, valueTl: 50, ref: rnd(8) }, admin.session), 'yükleme')).transfer;
    // All of it spent: the reverse is refused, its transaction rolls back, and the line hears nothing.
    assert.equal((await call('POST', '/api/wallet/gift', { to: friend.user.id, amount: 1000, ref: rnd(6) }, buyer.session))[0], 200);
    const lb = await open(buyer.session);
    try {
      assert.equal((await call('POST', '/api/admin/jeton/reverse', { transfer: load.id }, admin.session))[0], 409);
      await new Promise((r) => setTimeout(r, 300));
      assert.equal(lb.seen('wallet'), 0);
    } finally {
      lb.close();
    }
  });
});
