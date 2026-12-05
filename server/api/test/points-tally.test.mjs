// Cömertlik and Yankı as running totals (wealth-points.mjs levelPointsOf, migration 192): GET /api/me reads the kept
// total plus the account's newer ledger rows instead of summing the whole history on every call (phones ask every
// few seconds and after every gift they receive). The totals always equal a sum from scratch: after new rows, after
// a store refund (which takes back points of spends kept long ago) and after a rule change.
import { describe, test } from 'node:test';
import assert from 'node:assert/strict';

import { rnd, startApi } from './harness.mjs';
import { PAID_CHANNELS, TALLY_RULE } from '../wealth-points.mjs';

const h = startApi();
const { call, signUp } = h;
const q = async (sql, args) => (await h.sql.query(sql, args)).rows;
const ok = async (p) => {
  const [st, j] = await p;
  assert.equal(st, 200, j.error);
  return j;
};
const me = async (s) => (await ok(call('GET', '/api/me', null, s))).user;

/**
 * The sums as they were counted before migration 192: the account's whole ledger, every time. Cömertlik: counted
 * spends less the coins that came back (TALLY_RULE 3: a withdrawn bond request, before 15 Nov 2026 under bond-<id>-iade,
 * an unanswered paid message, a deleted item's refund), never below 0.
 */
async function fromScratch(id) {
  const [w] = await q(
    `SELECT coalesce(sum(CASE WHEN l.amount < 0 THEN -l.amount - coalesce(x.skip, 0) ELSE -(l.amount - coalesce(x.skip, 0)) END), 0)::bigint AS n FROM ledger l
       LEFT JOIN LATERAL (SELECT sum((p->>'amount')::bigint) AS skip FROM jsonb_array_elements(coalesce(l.detail->'lots', '[]'::jsonb)) p
                            LEFT JOIN coin_lots k ON k.id = (p->>'lot')::bigint
                           WHERE NOT (p->>'channel' = ANY($2::text[])) OR k.refunded_by IS NOT NULL) x ON true
      WHERE l.user_id = $1 AND l.currency = 'coin'
        AND ((l.amount < 0 AND l.ref NOT LIKE 'gp:%' AND NOT coalesce(l.detail ? 'uncounted', false)
              AND l.ref NOT LIKE 'jeton-geri:%' AND l.ref NOT LIKE 'jeton-toptan-geri:%'
              AND l.reason !~* '(transfer|jeton gönder)' AND l.reason !~ '^(Jeton Noktası satışı|Yönetim jeton yüklemesi|İade:)')
          OR (l.amount > 0 AND l.ref ~ '^(bond:.*:iade|msg:.*:iade|itemdel:|seatdel:|roombg:.*:iade|bond-[0-9]+-iade$)'))`,
    [id, PAID_CHANNELS],
  );
  const [c] = await q(
    `SELECT coalesce(sum(amount), 0)::bigint AS n FROM ledger
      WHERE user_id = $1 AND currency = 'diamond' AND counterparty IS NOT NULL AND counterparty <> user_id AND (amount > 0 OR reason ~ '^İade:')`,
    [id],
  );
  return { wealthXp: Math.max(0, Number(w.n)), charmXp: Math.max(0, Number(c.n)) };
}
const tally = async (id) => (await q('SELECT upto, wealth, charm, refunded, rule FROM points_tally WHERE user_id = $1', [id]))[0];
const lastRow = async (id) => Number((await q('SELECT max(id) AS m FROM ledger WHERE user_id = $1', [id]))[0].m);

describe('Cömertlik ve Yankı: biriken toplam', () => {
  let a;
  let b;
  let admin;

  test('çok satırlı hesap: toplam saklanır, sonraki okuma yalnız yeni satırları ekler', async () => {
    admin = await h.account('Yönetici', 'admin');
    a = await signUp('Çok Harcayan');
    b = await signUp('Yayıncı');
    // A store purchase (refunded below), then 60 spends from it: more than one read adds without keeping.
    await ok(call('POST', '/api/wallet/purchase', { platform: 'test', productId: 'coins_1000', transactionId: rnd(8) }, a.session));
    for (let i = 0; i < 60; i++) await h.debit(a.user.id, 5);
    await h.credit(a.user.id, 5000);
    for (let i = 0; i < 3; i++) await ok(call('POST', '/api/wallet/gift', { to: b.user.id, amount: 100, ref: rnd(8) }, a.session));

    const first = await me(a.session);
    assert.deepEqual({ wealthXp: first.wealthXp, charmXp: first.charmXp }, await fromScratch(a.user.id));
    const w = first.wealthXp;
    assert.ok(w >= 300, '60 × 5 harcama sayılır');
    const kept = await tally(a.user.id);
    assert.ok(kept, 'toplam saklandı');
    assert.equal(Number(kept.upto), await lastRow(a.user.id));
    assert.equal(Number(kept.wealth), w);

    // The read uses the kept total, not the history: a total moved by hand shows as it is...
    await h.sql.query('UPDATE points_tally SET wealth = wealth + 1000 WHERE user_id = $1', [a.user.id]);
    assert.equal((await me(a.session)).wealthXp, w + 1000, 'saklanan toplam okunur, geçmiş baştan toplanmaz');
    // ...and a new spend is added on top of it.
    await h.debit(a.user.id, 7);
    assert.equal((await me(a.session)).wealthXp, w + 1007);

    // A total kept under another rule is counted again from the start, and saved again.
    await h.sql.query('UPDATE points_tally SET rule = 0 WHERE user_id = $1', [a.user.id]);
    const again = await me(a.session);
    assert.deepEqual({ wealthXp: again.wealthXp, charmXp: again.charmXp }, await fromScratch(a.user.id));
    assert.equal(again.wealthXp, w + 7);
    assert.equal(Number((await tally(a.user.id)).wealth), w + 7);
    assert.equal((await tally(a.user.id)).rule, TALLY_RULE);
  });

  test('az satırlı hesap: toplam saklanmadan doğru okunur (Yankı)', async () => {
    const got = await me(b.session);
    assert.deepEqual({ wealthXp: got.wealthXp, charmXp: got.charmXp }, await fromScratch(b.user.id));
    assert.equal(got.charmXp, 300);
    assert.equal(await tally(b.user.id), undefined, '50 satırdan az: her okuma ekler, saklamaz');
  });

  test('mağaza iadesi eski harcamaların puanını da geri alır', async () => {
    const [p] = await q('SELECT id FROM purchases WHERE user_id = $1', [a.user.id]);
    await ok(call('POST', '/api/admin/purchases/refund', { purchase: Number(p.id) }, admin.session));
    const before = Number((await tally(a.user.id)).wealth);
    const after = await me(a.session);
    assert.deepEqual({ wealthXp: after.wealthXp, charmXp: after.charmXp }, await fromScratch(a.user.id));
    assert.ok(after.wealthXp <= before - 300, 'iade edilen alımdan harcanan 300 jeton artık sayılmaz');
    assert.ok((await tally(a.user.id)).refunded >= 1, 'saklanan toplam iadeyi gördü');
    assert.equal(Number((await tally(a.user.id)).wealth), after.wealthXp);
  });
});
