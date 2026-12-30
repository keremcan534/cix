// Kazanç Detayları (diamond-ledger.mjs): the periods (Türkiye's day, week from Monday, month), the kind of every row the
// server writes in diamonds, the whole period's totals, the pages, the gifts by gift and that nobody reads another
// person's rows. Names here are made up.
import { before, describe, test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';

import { DIAMOND_KINDS, periodOf, trDay } from '../diamond-ledger-rules.mjs';
import { weekBounds, weekStartOf } from '../host-bonus-rules.mjs';
import { rnd, startApi } from './harness.mjs';

const h = startApi({}, { moneyCheck: 'rows of every kind and day are written by hand, without what they were paid for' });
const { call, signUp } = h;

/** Diamond rows written straight into the ledger, oldest first: { amount, reason, at, ref, from, channel, detail }. */
async function book(userId, rows) {
  const ids = [];
  for (const r of rows) {
    const b = (await h.sql.query('UPDATE users SET diamonds = diamonds + $2 WHERE id = $1 RETURNING diamonds', [userId, r.amount])).rows[0].diamonds;
    const x = await h.sql.query(
      "INSERT INTO ledger (user_id, currency, amount, balance, reason, ref, counterparty, channel, detail, created_at) VALUES ($1, 'diamond', $2, $3, $4, $5, $6, $7, $8, coalesce($9::timestamptz, now())) RETURNING id",
      [userId, r.amount, b, r.reason, r.ref ?? `test-${rnd(10)}`, r.from ?? null, r.channel ?? null, JSON.stringify(r.detail ?? {}), r.at ?? null],
    );
    ids.push(Number(x.rows[0].id));
  }
  return ids;
}
const get = async (session, params = {}, p = 'diamonds') => {
  const [st, j] = await call('GET', `/api/ledger/${p}?${new URLSearchParams(params)}`, null, session);
  assert.equal(st, 200, j.error);
  return j;
};
const status = async (session, params, p = 'diamonds') => (await call('GET', `/api/ledger/${p}?${new URLSearchParams(params)}`, null, session))[0];
const kindOf = (j, key) => j.kinds.find((k) => k.key === key);
const GIFT = (name, count, lucky) => `Hediye alındı: ${name}${count > 1 ? ` ×${count}` : ''}${lucky ? ' (Şanslı)' : ''}`;

/** Every wording a diamond row is written with: [reason, amount, kind, { ref, channel, title }]. */
const WORDINGS = [
  ['Hediye alındı: Gül ×25', 25, 'gift', { title: 'Gül', count: 25 }],
  ['Hediye alındı: Ay Işığı', 25, 'gift', { title: 'Ay Işığı', count: 1 }],
  ['Hediye alındı', 25, 'gift', { title: 'Hediye', count: 1 }],
  ['Çanta hediyesi alındı: Pasta ×2', 25, 'gift', { title: 'Pasta', count: 2 }],
  ['Hediye alındı: Yüzük (ilişki teklifi)', 25, 'gift', { title: 'Yüzük (ilişki teklifi)', count: 1, ref: 'bond:7-in' }],
  ['Hediye alındı: Şans Yıldızı ×99 (Şanslı)', 25, 'lucky', { title: 'Şans Yıldızı', count: 99, ref: 'lucky:abc:1-in' }],
  ['Hediye alındı: Balon (Şanslı)', 25, 'lucky', { title: 'Balon', count: 1, ref: 'lucky:abc:2-in' }],
  ['Mesaj ücreti', 25, 'message', {}],
  ['Ücretli fotoğraf', 25, 'photo', {}],
  ['Özel albüm açıldı: Uydurma Kişi', 25, 'album', { title: 'Özel albüm açıldı' }],
  ['Sesli arama · 3. dakika', 25, 'call', { title: 'Sesli arama', minute: 3 }],
  ['Görüntülü arama · 1. dakika', 25, 'call', { title: 'Görüntülü arama', minute: 1 }],
  ['Sesli eşleşme · 1. dakika', 25, 'call', { title: 'Sesli eşleşme', minute: 1 }],
  ['Görüntülü eşleşme · 12. dakika', 25, 'call', { title: 'Görüntülü eşleşme', minute: 12 }],
  ['Haftalık yayıncı bonusu', 25, 'bonus', { channel: 'yayinci_bonus' }],
  ['Yayıncı görevi: Günlük · Mikrofon açık · en az 120 dakika', 50, 'bonus', { channel: 'yayinci_gorev' }],
  ['Haftalık yayıncı bonusu geri alındı', -5, 'taken', { channel: 'yayinci_bonus' }],
  ['Haftalık yayıncı bonusu geri alındı: hediye iade edildi', -5, 'taken', { channel: 'yayinci_bonus' }],
  ['Ajans asistanı payı', 25, 'agency', { channel: 'asistan' }],
  ['Ajans asistanı payı geri alındı', -5, 'taken', { channel: 'asistan' }],
  ['Ajans hak edişi: Uydurma Ajans', 25, 'agency', {}],
  // An agency may be called anything, this too: only a Coins Bank account's row has the channel.
  ['Ajans hak edişi: alınan elmas', 25, 'agency', {}],
  ['Ajans hak edişi: alınan elmas', 25, 'stock', { channel: 'bozdurma' }],
  ['Elmas bozdurma: Uydurma Kişi (ID 100200300400)', 25, 'stock', { channel: 'bozdurma' }],
  ['Elmas bozdurma iade edildi', -5, 'stock', { channel: 'bozdurma' }],
  ['Ajans hak edişi reddedildi', -5, 'stock', { channel: 'bozdurma' }],
  ['Para çekme talebi', -5, 'withdraw', { channel: 'cekim' }],
  ['Para çekme talebi iptal edildi', 5, 'withdraw', { channel: 'cekim' }],
  ['Para çekme talebi reddedildi', 5, 'withdraw', { channel: 'cekim' }],
  ['Jetona çevrildi', -5, 'convert', { channel: 'cevir' }],
  ["Jeton Noktası'na bozduruldu", -5, 'bank', { channel: 'bozdurma', title: "Coins Bank'a aktarıldı" }],
  ['Elmas bozdurma iadesi', 5, 'bank', { channel: 'bozdurma' }],
  ['Elmas bozdurma iadesi: çift kayıt', 5, 'bank', {}],
  ['İade: hediye elması geri alındı', -5, 'taken', {}],
  ['Ceza: Uygunsuz yayın', -5, 'fine', { channel: 'ceza' }],
  ['Ceza borcu ödendi', -5, 'fine', { channel: 'ceza' }],
  ['Ceza iptal: Uygunsuz yayın', 5, 'fine', { channel: 'ceza' }],
  ['Ajanstan ayrılma ücreti', -5, 'fee', {}],
  ['Ajans transfer ücreti', -5, 'fee', {}],
  // What nobody has a kind for is still shown.
  ['Yeni bir şey', 25, 'other', {}],
  ['Yeni bir kesinti', -5, 'other_out', {}],
];

/** The places in server/api that write diamonds (a call each): a new one belongs in WORDINGS and, if need be, in KIND_SQL. */
const WRITERS = {
  'agency-leave.mjs': 1,
  'agency-lib.mjs': 2,
  'agency-ops.mjs': 1,
  'agency.mjs': 2,
  'backpack.mjs': 1,
  'bonds.mjs': 1,
  'host-bonus.mjs': 3, 'host-tasks.mjs': 1,
  'index.mjs': 1,
  'jeton.mjs': 5,
  'message-holds.mjs': 1,
  'one-on-one.mjs': 1,
  'private-album.mjs': 1,
  'streamer-penalty.mjs': 2,
  'wallet.mjs': 4,
  'withdraw.mjs': 2,
};

describe('Dönemler (Türkiye saati)', () => {
  const iso = (p) => [p.from.toISOString(), p.to.toISOString(), p.start, p.end];
  test('gün 00:00’da, hafta pazartesi, ay ayın birinde başlar', () => {
    assert.deepEqual(iso(periodOf('day', '2026-12-23')), ['2026-12-22T21:00:00.000Z', '2026-12-23T21:00:00.000Z', '2026-12-23', '2026-12-23']);
    // 21 Dec 2026 is a Monday.
    for (const d of ['2026-12-21', '2026-12-23', '2026-12-27']) assert.deepEqual(iso(periodOf('week', d)), ['2026-12-20T21:00:00.000Z', '2026-12-27T21:00:00.000Z', '2026-12-21', '2026-12-27'], d);
    assert.equal(periodOf('week', '2026-12-28').start, '2026-12-28');
    assert.deepEqual(iso(periodOf('month', '2026-12-31')), ['2026-11-30T21:00:00.000Z', '2026-12-31T21:00:00.000Z', '2026-12-01', '2026-12-31']);
    assert.deepEqual(iso(periodOf('month', '2028-02-10')).slice(2), ['2028-02-01', '2028-02-29']);
  });
  test('hafta yayıncı bonusunun haftasıyla aynı', () => {
    for (let i = 0; i < 400; i++) {
      const at = Date.UTC(2026, 0, 1, 20, 59) + i * 86_400_000 + (i % 3) * 60_000;
      const p = periodOf('week', trDay(at));
      const w = weekBounds(weekStartOf(at));
      assert.equal(p.start, weekStartOf(at));
      assert.deepEqual([+p.from, +p.to], [+w.from, +w.to]);
    }
  });
});

describe('Kayıtların türü', () => {
  test('elmas yazan her yer bilinen bir türe düşer; yeni bir yer eklenirse bu test söyler', () => {
    const dir = path.join(import.meta.dirname, '..');
    const found = {};
    for (const f of fs.readdirSync(dir).filter((x) => x.endsWith('.mjs'))) {
      const n = fs.readFileSync(path.join(dir, f), 'utf8').match(/(?<!function )(?:\bmove\([^,()]+, [^,]+, 'diamond'|\b(?:giftDiamonds|spendDiamonds)\()/g)?.length;
      if (n) found[f] = n;
    }
    assert.deepEqual(found, WRITERS, 'elmas yazan yerler değişti: sözünü WORDINGS’e, türünü diamond-ledger-rules.mjs KIND_SQL’e ekle');
  });

  test('her sözün türü, adı ve adedi', async () => {
    const u = await signUp('Kayıtlı Kişi');
    const rows = WORDINGS.map(([reason, amount, , x]) => ({ reason, amount, ref: x.ref, channel: x.channel }));
    const ids = await book(u.user.id, rows);
    const j = await get(u.session, { period: 'day', limit: 60 });
    assert.equal(j.rows.length, WORDINGS.length);
    WORDINGS.forEach(([reason, amount, kind, x], i) => {
      const r = j.rows.find((q) => q.id === ids[i]);
      assert.equal(r.kind, kind, reason);
      assert.equal(r.title, x.title ?? reason);
      assert.equal(r.amount, amount);
      assert.equal(r.minute, x.minute, reason);
      if (x.count) assert.deepEqual([r.gift.name, r.gift.count], [x.title, x.count], reason);
      else assert.equal(r.gift, undefined, reason);
    });
    // Every kind there is was seen, and the breakdown adds up to every row.
    assert.deepEqual(new Set(WORDINGS.map((w) => w[2])), new Set(DIAMOND_KINDS.map((k) => k.key)));
    assert.deepEqual(new Set(j.kinds.map((k) => k.key)), new Set(DIAMOND_KINDS.map((k) => k.key)));
    assert.equal(j.kinds.reduce((n, k) => n + k.n, 0), WORDINGS.length);
    const sum = (list, f) => list.reduce((n, k) => n + f(k), 0);
    assert.equal(sum(j.kinds, (k) => k.in - k.out), sum(WORDINGS, (w) => w[1]));
    // Each filter gives its own rows; the two groups together, all of them.
    for (const k of j.kinds) assert.equal((await get(u.session, { period: 'day', kind: k.key, limit: 60 })).rows.length, k.n, k.key);
    const [a, b] = [await get(u.session, { period: 'day', kind: 'in', limit: 60 }), await get(u.session, { period: 'day', kind: 'out', limit: 60 })];
    assert.equal(a.rows.length + b.rows.length, WORDINGS.length);
    assert.ok(b.rows.every((r) => kindOf(j, r.kind).group === 'out') && a.rows.every((r) => kindOf(j, r.kind).group !== 'out'));
  });

  test('kaydın kodu, bir hesabın kimliğini taşıyorsa gelmez', async () => {
    const u = await signUp('Bonuslu Kişi');
    await book(u.user.id, [
      { amount: 5, reason: 'Haftalık yayıncı bonusu', ref: `hbonus:2026-12-14:${u.user.id}` },
      { amount: 5, reason: 'Hediye alındı: Gül', ref: 'aBcD1234-in' },
    ]);
    const j = await get(u.session, { period: 'day' });
    assert.deepEqual(j.rows.map((r) => r.code), ['aBcD1234-in', null]);
    assert.equal(JSON.stringify(j).includes(u.user.id), false);
  });

  test('gerçek hediye, jetona çevirme: sunucunun kendi yazdığı kayıtlar', async () => {
    const [from, to] = [await signUp('Gönderen'), await signUp('Alan')];
    assert.equal((await call('POST', '/api/wallet/test-topup', { amount: 10000, ref: rnd(8) }, from.session))[0], 200);
    const [st, sent] = await call('POST', '/api/gifts/send', { to: to.user.id, giftId: 'g5', count: 5, ref: rnd(8) }, from.session);
    assert.equal(st, 200, sent.error);
    const j = await get(to.session, { period: 'day' });
    assert.equal(j.rows.length, 1);
    const r = j.rows[0];
    assert.deepEqual([r.kind, r.gift.id, r.gift.count, r.from], ['gift', 'g5', 5, from.user.id]);
    assert.deepEqual(j.people, [{ id: from.user.id, name: 'Gönderen', avatarUrl: null }]);
    const g = await get(to.session, { period: 'day' }, 'gifts');
    assert.deepEqual(g.gifts.map((x) => [x.gift.id, x.gift.count, x.n, x.total, x.senders.map((s) => s.id)]), [['g5', 5, 1, r.amount, [from.user.id]]]);
    // The old list the apps in the stores read is as it was.
    const [, old] = await call('GET', '/api/ledger', null, to.session);
    assert.equal(old.rows.length, 1);
    assert.equal(old.rows[0].reason, `Hediye alındı: ${r.gift.name} ×5`);
  });
});

describe('Dönem sınırı ve toplamlar', () => {
  let u;
  before(async () => {
    u = await signUp('Dönemli Kişi');
    // Week of Monday 7 Dec 2026, and what is just outside it, by the second.
    await book(u.user.id, [
      { amount: 1, reason: 'Mesaj ücreti', at: '2026-11-30T23:59:59+03:00' },
      { amount: 2, reason: 'Mesaj ücreti', at: '2026-12-01T00:00:00+03:00' },
      { amount: 4, reason: 'Mesaj ücreti', at: '2026-12-06T23:59:59.999+03:00' },
      { amount: 8, reason: 'Mesaj ücreti', at: '2026-12-07T00:00:00+03:00' },
      { amount: 16, reason: 'Hediye alındı: Gül', at: '2026-12-08T23:59:59.999+03:00' },
      { amount: 32, reason: 'Hediye alındı: Gül ×2', at: '2026-12-09T00:00:00+03:00' },
      { amount: -20, reason: 'Jetona çevrildi', at: '2026-12-09T12:00:00+03:00' },
      { amount: 64, reason: 'Haftalık yayıncı bonusu', at: '2026-12-13T23:59:59+03:00' },
      { amount: 128, reason: 'Mesaj ücreti', at: '2026-12-14T00:00:00+03:00' },
    ]);
  });
  const amounts = (j) => j.rows.map((r) => r.amount);

  test('gün: gece yarısından önceki dünde, sonraki bugünde', async () => {
    assert.deepEqual(amounts(await get(u.session, { period: 'day', date: '2026-12-08' })), [16]);
    assert.deepEqual(amounts(await get(u.session, { period: 'day', date: '2026-12-09' })), [-20, 32]);
    assert.deepEqual(amounts(await get(u.session, { period: 'day', date: '2026-12-10' })), []);
  });
  test('hafta: pazartesi 00:00’dan pazar gece yarısına', async () => {
    const j = await get(u.session, { period: 'week', date: '2026-12-10' });
    assert.deepEqual([j.start, j.end], ['2026-12-07', '2026-12-13']);
    assert.deepEqual(amounts(j), [64, -20, 32, 16, 8]);
    assert.deepEqual(amounts(await get(u.session, { period: 'week', date: '2026-12-06' })), [4, 2, 1]);
    assert.deepEqual(amounts(await get(u.session, { period: 'week', date: '2026-12-14' })), [128]);
  });
  test('ay: ayın birinden sonuna', async () => {
    assert.deepEqual(amounts(await get(u.session, { period: 'month', date: '2026-11-15' })), [1]);
    const j = await get(u.session, { period: 'month', date: '2026-12-31' });
    assert.deepEqual([j.start, j.end], ['2026-12-01', '2026-12-31']);
    assert.equal(j.rows.length, 8);
    assert.equal(j.first, '2026-11-30', 'ilk elmas günü: daha geriye gidilmez');
  });
  test('toplamlar dönemin tamamından, yüklenen satırlardan değil', async () => {
    const j = await get(u.session, { period: 'week', date: '2026-12-10', limit: 1 });
    assert.deepEqual(amounts(j), [64]);
    const by = Object.fromEntries(j.kinds.filter((k) => k.n).map((k) => [k.key, [k.in, k.out, k.n]]));
    assert.deepEqual(by, { message: [8, 0, 1], gift: [48, 0, 2], bonus: [64, 0, 1], convert: [0, 20, 1] });
    assert.deepEqual(j.days, [
      { day: '2026-12-13', in: 64, out: 0, n: 1 },
      { day: '2026-12-09', in: 32, out: 20, n: 2 },
      { day: '2026-12-08', in: 16, out: 0, n: 1 },
      { day: '2026-12-07', in: 8, out: 0, n: 1 },
    ]);
    // A filter narrows the days, never the breakdown the filters are chosen from.
    const g = await get(u.session, { period: 'week', date: '2026-12-10', kind: 'gift' });
    assert.deepEqual(g.days.map((d) => [d.day, d.in]), [['2026-12-09', 32], ['2026-12-08', 16]]);
    assert.deepEqual(g.kinds, j.kinds);
  });
  test('boş dönem: satır yok, süzgeçler yerinde', async () => {
    const j = await get(u.session, { period: 'day', date: '2026-12-10' });
    assert.deepEqual([j.rows, j.next, j.days], [[], null, []]);
    assert.deepEqual(j.kinds.map((k) => k.key), ['gift', 'message', 'photo', 'call', 'bonus', 'agency']);
  });
  test('gelecek bir gün bugündür; bozuk istek reddedilir', async () => {
    const j = await get(u.session, { period: 'day', date: '2999-01-01' });
    assert.deepEqual([j.start, j.today], [trDay(), trDay()]);
    assert.equal((await get(u.session, { period: 'week' })).start, weekStartOf(Date.now()));
    for (const bad of [{ period: 'year' }, { period: '' }, { period: 'day', date: '2026-02-30' }, { period: 'day', date: '1' }, { period: 'day', kind: 'x' }, { period: 'day', kind: 'constructor' }, { period: 'day', before: 'x' }, { period: 'day', gift: 'Gül' }, { period: 'day', kind: 'message', gift: 'Gül' }, { kind: 'gift', gift: 'Gül' }]) assert.equal(await status(u.session, bad), 400, JSON.stringify(bad));
    for (const bad of [{}, { period: 'day', kind: 'message' }, { period: 'day', kind: 'out' }]) assert.equal(await status(u.session, bad, 'gifts'), 400, JSON.stringify(bad));
    for (const p of ['diamonds', 'gifts']) assert.equal(await status(undefined, { period: 'day' }, p), 401);
  });
  test('dönemsiz: yalnız en yeni satırlar, toplam yok (Gelir’in önizlemesi)', async () => {
    const j = await get(u.session, { kind: 'in', limit: 3 });
    assert.deepEqual(amounts(j), [128, 64, 32]);
    assert.deepEqual(Object.keys(j).sort(), ['next', 'people', 'rows']);
  });
});

describe('Sayfalama', () => {
  let u;
  let ids;
  before(async () => {
    u = await signUp('Çok Kayıtlı');
    // 95 rows, ten at the same instant: the order is still one, and no row is skipped or shown twice.
    ids = await book(u.user.id, Array.from({ length: 95 }, (_, i) => ({ amount: i + 1, reason: i % 5 ? GIFT('Gül', i + 1) : 'Mesaj ücreti', at: new Date(Date.UTC(2026, 11, 9, 6, Math.floor(i / 10))).toISOString() })));
  });
  const all = async (params) => {
    const out = [];
    let j = await get(u.session, params);
    for (;;) {
      out.push(...j.rows);
      if (!j.next) return out;
      j = await get(u.session, { ...params, before: j.next });
      assert.deepEqual(Object.keys(j).sort(), ['next', 'people', 'rows'], 'sonraki sayfalar yalnız satır');
    }
  };
  test('sayfalar bütün satırları bir kez verir, en yeniden eskiye', async () => {
    assert.deepEqual((await all({ period: 'month', date: '2026-12-09', limit: 20 })).map((r) => r.id), [...ids].reverse());
    assert.equal((await all({ period: 'month', date: '2026-12-09', limit: 7, kind: 'message' })).length, 19);
    // Exactly one page long: no empty page after it.
    assert.equal((await get(u.session, { period: 'month', date: '2026-12-09', kind: 'message', limit: 19 })).next, null);
  });
  test('arada yeni kayıt gelirse sonraki sayfa kaymaz', async () => {
    const first = await get(u.session, { period: 'month', date: '2026-12-09', limit: 10 });
    const [fresh] = await book(u.user.id, [{ amount: 1000, reason: 'Mesaj ücreti', at: '2026-12-09T12:00:00Z' }]);
    const next = await get(u.session, { period: 'month', date: '2026-12-09', limit: 10, before: first.next });
    assert.deepEqual(next.rows.map((r) => r.id), [...ids].reverse().slice(10, 20));
    assert.equal(next.rows.some((r) => r.id === fresh), false);
  });
});

describe('Hediye hediye', () => {
  test('aynı hediye tek satır; şanslısı ayrı; en çok gönderen önce', async () => {
    const [u, a, b, c, d] = [await signUp('Alan Kişi'), await signUp('Bir'), await signUp('İki'), await signUp('Üç'), await signUp('Dört')];
    const ev = (await h.sql.query("INSERT INTO gift_events (sender, recipient, gift_id, count, unit_price, total, ref, room) VALUES ($1, $2, 'g5', 2, 1, 2, $3, 'oda-1') RETURNING id", [a.user.id, u.user.id, rnd(10)])).rows[0].id;
    const at = '2026-12-09T10:00:00+03:00';
    await book(u.user.id, [
      { amount: 20, reason: GIFT('Gül', 2), from: a.user.id, at, detail: { gift: Number(ev) } },
      { amount: 50, reason: 'Çanta hediyesi alındı: Gül ×5', from: b.user.id, at },
      { amount: 10, reason: GIFT('Gül', 1), from: a.user.id, at },
      { amount: 5, reason: GIFT('Gül', 1), from: c.user.id, at },
      { amount: 1, reason: GIFT('Gül', 1), from: d.user.id, at },
      { amount: 7, reason: GIFT('Gül', 10, true), ref: 'lucky:x:1-in', from: a.user.id, at },
      { amount: 900, reason: GIFT('Pasta', 1), from: a.user.id, at: '2026-12-08T10:00:00+03:00' },
      { amount: 3, reason: 'Mesaj ücreti', from: a.user.id, at },
    ]);
    const day = { period: 'day', date: '2026-12-09' };
    const j = await get(u.session, day, 'gifts');
    assert.deepEqual(j.gifts.map((g) => [g.title, g.kind, g.gift.count, g.n, g.total, g.senderCount]), [['Gül', 'gift', 10, 5, 86, 4], ['Gül', 'lucky', 10, 1, 7, 1]]);
    assert.equal(j.gifts[0].gift.id, 'g5', 'resmi gönderim kaydından');
    assert.deepEqual(j.gifts[0].senders.map((s) => [s.id, s.count, s.total]), [[b.user.id, 5, 50], [a.user.id, 3, 30], [c.user.id, 1, 5]]);
    assert.deepEqual(new Set(j.people.map((p) => p.name)), new Set(['Bir', 'İki', 'Üç']));
    assert.deepEqual((await get(u.session, { ...day, kind: 'lucky' }, 'gifts')).gifts.map((g) => g.total), [7]);
    assert.deepEqual((await get(u.session, { period: 'week', date: '2026-12-09' }, 'gifts')).gifts.map((g) => g.title), ['Pasta', 'Gül', 'Gül']);

    // One gift's own page: its rows, and everyone who sent it.
    const g = await get(u.session, { ...day, kind: 'gift', gift: 'Gül', limit: 2 });
    assert.deepEqual(g.rows.map((r) => r.amount), [1, 5]);
    assert.deepEqual([g.senderCount, g.senders.map((s) => [s.id, s.count, s.total, s.n])], [4, [[b.user.id, 5, 50, 1], [a.user.id, 3, 30, 2], [c.user.id, 1, 5, 1], [d.user.id, 1, 1, 1]]]);
    assert.deepEqual(g.kinds.filter((k) => k.n).map((k) => [k.key, k.in, k.n]), [['gift', 86, 5]]);
    // A gift whose name begins with another's is not it, and one nobody sent is empty.
    assert.deepEqual([(await get(u.session, { ...day, kind: 'gift', gift: 'Gü' })).rows, (await get(u.session, { ...day, kind: 'lucky', gift: 'Pasta' })).senders], [[], []]);
    const rest = await get(u.session, { ...day, kind: 'gift', gift: 'Gül', before: g.next });
    assert.deepEqual(rest.rows.map((r) => [r.amount, r.place, r.gift.id]), [[10, null, null], [50, null, null], [20, 'room', 'g5']]);
  });
});

describe('Gelir kaynakları', () => {
  test('her satır, topladığı kayıtlara açılır: tutarlar ve dönemler Gelir ile aynı', async () => {
    const [u, a, b] = [await signUp('Kaynak Kişi'), await signUp('Veren Bir'), await signUp('Veren İki')];
    const other = await signUp('Başka Alan');
    const now = Date.now();
    const day = trDay(now);
    // Today, a second before today, before this week and before this month began: every period of Gelir has its own sum.
    const times = [now, +new Date(`${day}T00:00:00+03:00`) - 1000, +periodOf('week', day).from - 60_000, +periodOf('month', day).from - 60_000];
    const gift = async (to, from, place, count, total, at, words) => {
      const ev = (await h.sql.query("INSERT INTO gift_events (sender, recipient, gift_id, count, unit_price, total, room, place, ref, created_at) VALUES ($1,$2,'g1',$3,1,$4,$5,$6,$7,$8) RETURNING id", [from.user.id, to.user.id, count, total, place === 'room' ? 'oda-1' : null, ['room', 'other'].includes(place) ? null : place, rnd(12), new Date(at)])).rows[0].id;
      await book(to.user.id, [{ amount: total, reason: words, from: from.user.id, at: new Date(at), ref: words.endsWith('(Şanslı)') ? `lucky:${rnd(8)}:1-in` : undefined, detail: { gift: Number(ev) } }]);
    };
    const paid = async (kind, reason, coins, at) => {
      await h.sql.query('INSERT INTO paid_events (kind, payer, earner, coins, ref, created_at) VALUES ($1,$2,$3,$4,$5,$6)', [kind, a.user.id, u.user.id, coins, rnd(12), new Date(at)]);
      await book(u.user.id, [{ amount: coins, reason, from: a.user.id, at: new Date(at) }]);
    };
    for (const [i, at] of times.entries()) {
      for (const [j, place] of ['room', 'chat', 'moment', 'profile', 'family', 'other'].entries()) await gift(u, i % 2 ? a : b, place, j + 1, 10 * (i + 1) + j, at, GIFT('Gül', j + 1));
      await gift(u, a, 'room', 10, 3, at, GIFT('Balon', 10, true));
      await gift(u, b, 'room', 2, 40, at, 'Çanta hediyesi alındı: Pasta ×2');
      await paid('message', 'Mesaj ücreti', 12, at);
      await paid('message', 'Ücretli fotoğraf', 120, at);
      await paid('voice_call', 'Sesli arama · 1. dakika', 100, at);
      await paid('match_voice', 'Sesli eşleşme · 2. dakika', 90, at);
      await paid('video_call', 'Görüntülü arama · 1. dakika', 190, at);
      await paid('match_video', 'Görüntülü eşleşme · 1. dakika', 170, at);
    }
    // None of these is a line of Gelir kaynakları, and another person's gifts are theirs.
    await book(u.user.id, [{ amount: 500, reason: 'Haftalık yayıncı bonusu' }, { amount: -7, reason: 'Jetona çevrildi', channel: 'cevir' }]);
    await gift(other, a, 'room', 1, 9999, now, GIFT('Gül', 1));

    for (const period of ['day', 'week', 'month', 'all']) {
      const [st, income] = await call('GET', `/api/wallet/income?period=${period}`, null, u.session);
      assert.equal(st, 200);
      const live = income.sources.filter((s) => s.key !== 'assistant');
      assert.equal(live.length, 9);
      for (const s of live) {
        const j = await get(u.session, { period, source: s.key, limit: 60 });
        const sum = (k) => j.kinds.reduce((t, x) => t + x[k], 0);
        assert.deepEqual([sum('in'), sum('n'), j.rows.length, j.rows.reduce((t, r) => t + r.amount, 0)], [s.diamonds, s.count, s.count, s.diamonds], `${period} ${s.key}`);
        assert.deepEqual([j.senders.reduce((t, x) => t + x.total, 0), j.senders.reduce((t, x) => t + x.n, 0)], [s.diamonds, s.count], `${period} ${s.key} gönderenler`);
      }
    }
    const room = await get(u.session, { period: 'all', source: 'room', limit: 5 });
    assert.deepEqual([...new Set(room.rows.map((r) => r.place))], ['room']);
    assert.deepEqual(room.senders.map((x) => x.count).reduce((t, x) => t + x, 0), 4 * (1 + 10 + 2), 'adetler');
    const next = await get(u.session, { period: 'all', source: 'room', before: room.next });
    assert.equal(next.rows.length, 7);
    assert.equal(new Set([...room.rows, ...next.rows].map((r) => r.id)).size, 12);
  });

  test('ajans asistanı payı, geri alınanı ile', async () => {
    const u = await signUp('Asistan Kişi');
    await book(u.user.id, [{ amount: 30, reason: 'Ajans asistanı payı', channel: 'asistan' }, { amount: -10, reason: 'Ajans asistanı payı geri alındı', channel: 'asistan' }, { amount: 5, reason: 'Ajans hak edişi: Uydurma Ajans' }]);
    const j = await get(u.session, { period: 'day', source: 'assistant' });
    assert.deepEqual([j.rows.map((r) => r.amount), j.senders], [[-10, 30], []]);
  });

  test('bilinmeyen kaynak, başka süzgeçle birlikte ya da dönemsiz: 400; "all" yalnız kaynakla', async () => {
    const u = await signUp('Yanlış Soran');
    for (const q of [{ period: 'day', source: 'constructor' }, { period: 'day', source: '' }, { source: 'room' }, { period: 'day', source: 'room', kind: 'gift' }, { period: 'day', source: 'room', kind: 'gift', gift: 'Gül' }, { period: 'all' }, { period: 'all', kind: 'gift' }]) assert.equal(await status(u.session, q), 400, JSON.stringify(q));
    assert.equal(await status(u.session, { period: 'all' }, 'gifts'), 400);
    assert.equal(await status(u.session, { period: 'all', source: 'room' }), 200);
  });
});

describe('Yalnız kendi kayıtları', () => {
  test('başkasının kaydı ne listede, ne toplamda, ne de sayfa işaretiyle görülür', async () => {
    const [a, b] = [await signUp('Birinci'), await signUp('İkinci')];
    const at = '2026-12-09T10:00:00+03:00';
    const [mine] = await book(a.user.id, [{ amount: 11, reason: GIFT('Gül', 1), from: b.user.id, at }]);
    const theirs = await book(b.user.id, [
      { amount: 500, reason: GIFT('Pasta', 1), from: a.user.id, at },
      { amount: 600, reason: GIFT('Pasta', 1), from: a.user.id, at },
    ]);
    const q = { period: 'day', date: '2026-12-09' };
    const j = await get(a.session, { ...q, user: b.user.id, user_id: b.user.id, uid: b.user.id });
    assert.deepEqual(j.rows.map((r) => r.id), [mine]);
    assert.deepEqual(j.days, [{ day: '2026-12-09', in: 11, out: 0, n: 1 }]);
    assert.deepEqual((await get(a.session, q, 'gifts')).gifts.map((g) => g.total), [11]);
    // Someone else's row as the page mark: refused the same as one that isn't there.
    const [st1, r1] = await call('GET', `/api/ledger/diamonds?${new URLSearchParams({ ...q, before: theirs[1] })}`, null, a.session);
    const [st2, r2] = await call('GET', `/api/ledger/diamonds?${new URLSearchParams({ ...q, before: 999999999 })}`, null, a.session);
    assert.deepEqual([st1, r1], [st2, r2]);
    assert.equal(st1, 400);
  });

  test('yalnız elmas: jeton kaydı karışmaz', async () => {
    const u = await signUp('Jetonlu');
    await h.credit(u.user.id, 500, { reason: 'Hediye alındı: Gül' });
    const j = await get(u.session, { period: 'day' });
    assert.deepEqual([j.rows, j.first], [[], null]);
  });
});

describe('Dil', () => {
  test('başlıklar ve tür adları telefonun dilinde, süzgecin adı değişmeden', async () => {
    const u = await signUp('Dilli Kişi');
    await book(u.user.id, [
      { amount: 5, reason: 'Görüntülü arama · 3. dakika' },
      { amount: 5, reason: 'Hediye alındı: Pasta ×2' },
      { amount: -5, reason: "Jeton Noktası'na bozduruldu" },
    ]);
    for (const lang of ['en', 'az']) {
      const [st, j] = await call('GET', '/api/ledger/diamonds?period=day', null, u.session, { 'x-app-lang': lang });
      assert.equal(st, 200);
      const text = JSON.stringify([j.rows.map((r) => r.title), j.kinds.map((k) => k.label)]);
      for (const tr of ['Görüntülü arama', 'Hediyeler', 'Aramalar', "Coins Bank'a aktarıldı", 'Coins Bank aktarımı', ...(lang === 'en' ? ['Pasta', 'Mesajlar', 'Bonuslar'] : [])]) assert.equal(text.includes(tr), false, `${lang}: ${tr} (${text})`);
      assert.equal(j.rows.find((r) => r.gift).gift.name, 'Pasta');
      const [, income] = await call('GET', '/api/wallet/income?period=day', null, u.session, { 'x-app-lang': lang });
      const turkish = [...fs.readFileSync(new URL('../wallet.mjs', import.meta.url), 'utf8').matchAll(/row\(\{ key: '\w+', label: '([^']+)' \}\)/g)].map((m) => m[1]);
      assert.equal(turkish.length, 10);
      assert.deepEqual(income.sources.filter((x) => turkish.includes(x.label)), [], `${lang}: kaynak adları`);
    }
  });
});
