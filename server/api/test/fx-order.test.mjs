// The clips' download order (fx-order.mjs): what people see first, from real counts; and GET /api/catalog's `have`:
// a phone that has the list gets two lines instead of the whole.
import { describe, test } from 'node:test';
import assert from 'node:assert/strict';

import { ENTRY_CLIPS } from '../fx.mjs';
import { orderFx, refreshFxOrder } from '../fx-order.mjs';
import { startApi } from './harness.mjs';

const h = startApi({ LIVE_POLL_MS: '200' }, { moneyCheck: { skip: ['gifts', 'ledger', 'wallets'], why: 'gift_events rows written by hand, only to be counted' } });
const { call, signUp } = h;
const ok = async (p) => {
  const [st, j] = await p;
  assert.equal(st, 200, j.error);
  return j;
};
const clip = (kind, id) => ({ kind, id, url: `/api/fx/${id}.mp4`, bytes: 1, ms: 1 });
const ids = (l) => l.map((x) => x.id);

describe('hediye videolarının iniş sırası', () => {
  test('en çok oynananlar başta, sonra roket, dans ve yeniler, sonra ötekiler; sayım yoksa liste aynı', () => {
    const list = [clip('gift', 'a'), clip('gift', 'b'), clip('gift', 'c'), clip('gift', 'yeni'), clip('gift', 'rocket-2'), clip('dance', 'd1'), clip('entry', 'a'), clip('entry', 'e2')];
    assert.equal(orderFx(list, { plays: new Map(), fresh: new Set() }), list);
    const s = { plays: new Map([['gift:c', 9], ['entry:a', 28], ['gift:silinmis', 99]]), fresh: new Set(['gift:yeni']) };
    const out = orderFx(list, s);
    assert.deepEqual(out.map((x) => `${x.kind}:${x.id}`), ['entry:a', 'gift:c', 'gift:yeni', 'gift:rocket-2', 'dance:d1', 'gift:a', 'gift:b', 'entry:e2']);
    assert.equal(out.length, list.length);
  });

  test('on kat büyük listede de en çok görülenler ilk 200 içinde (1.2.11 ve öncesi yalnız onları okur)', () => {
    const list = Array.from({ length: 1750 }, (_, i) => clip(i < 1300 ? 'gift' : 'entry', `x${i}`));
    const plays = new Map([['entry:x1749', 500], ...Array.from({ length: 180 }, (_, i) => [`gift:x${1299 - i}`, 180 - i])]);
    const out = orderFx(list, { plays, fresh: new Set(['gift:x700']) });
    const first = new Set(out.slice(0, 200));
    assert.equal(out[0].id, 'x1749');
    assert.ok(list.filter((x) => plays.has(`${x.kind}:${x.id}`) || x.id === 'x700').every((x) => first.has(x)));
    assert.equal(new Set(out).size, 1750);
  });

  test('gerçek tablolardan sayılır', async () => {
    const a = await signUp('Gönderen');
    const b = await signUp('Alan');
    const { fx } = await ok(call('GET', '/api/catalog'));
    const gifts = fx.filter((x) => x.kind === 'gift' && !x.id.startsWith('rocket-'));
    const last = gifts.at(-1).id;
    const send = (id, n, days = 0) => h.sql.query("INSERT INTO gift_events (sender, recipient, gift_id, count, unit_price, total, place, ref, created_at) SELECT $1, $2, $3, 1, 1, 1, 'chat', $3 || $5 || i, now() - make_interval(days => $5::int) FROM generate_series(1, $4::int) i", [a.user.id, b.user.id, id, n, days]);
    await send(last, 3);
    // Older than what is counted.
    await send(gifts[0].id, 50, 30);
    const sku = Object.keys(ENTRY_CLIPS)[0];
    await h.sql.query(`UPDATE users SET equipped = jsonb_build_object('entry', $2::text) WHERE id = $1`, [b.user.id, sku]);
    await refreshFxOrder(h.sql);
    const out = orderFx(fx);
    // Worn by one person seen lately (14 plays), then sent three times; the month-old ones don't count.
    assert.deepEqual(ids(out.slice(0, 2)), [ENTRY_CLIPS[sku], last]);
    assert.equal(out.length, fx.length);
  });
});

describe('katalog: değişmediyse yalnız "aynı"', () => {
  const Q = '/api/catalog?gifts=2&family=1&emoji=1&levels=1&shop=1&marks=2';
  test('have yoksa cevap eskisi gibi; varsa etiketi; aynı etikete kısa cevap; değişince bütünü', async () => {
    const plain = await ok(call('GET', Q));
    assert.equal(plain.tag, undefined);
    assert.ok(plain.gifts.length > 0);
    const first = await ok(call('GET', `${Q}&have=`));
    assert.match(first.tag, /^[\w-]{16}$/);
    const { tag, ...body } = first;
    assert.deepEqual(Object.keys(body), Object.keys(plain));
    const again = await ok(call('GET', `${Q}&have=${tag}`));
    assert.deepEqual({ ...again, serverNow: '' }, { same: true, tag, v: first.v, serverNow: '' });
    assert.ok(Math.abs(Date.parse(again.serverNow) - Date.now()) < 60_000);
    // Another app's question is another answer: its tag isn't this one's.
    const other = await ok(call('GET', `/api/catalog?gifts=2&have=${tag}`));
    assert.notEqual(other.tag, tag);
    assert.ok(other.gifts);
    assert.ok((await ok(call('GET', `${Q}&have=eski`))).gifts, 'eski etikete bütünü');
  });
});
