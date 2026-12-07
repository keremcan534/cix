// Verilerimin kopyası for an account with a long history (my-data.mjs): the long lists are read a page at a time
// and the file is put together outside the JavaScript heap, so one busy account's copy can't take the API down for
// everyone. The API runs here with a small heap; the account has far more messages than would fit in it as rows.
import { describe, test } from 'node:test';
import assert from 'node:assert/strict';

import { startApi } from './harness.mjs';

const ROWS = 150_000;
const h = startApi({ NODE_OPTIONS: '--max-old-space-size=128' });
const { call, signUp } = h;

describe('Verilerimin kopyası: uzun geçmiş', () => {
  test('150.000 mesajlı hesabın kopyası API’yi düşürmez; liste eksiksiz ve sırasında gelir', async () => {
    const me = await signUp('Çok Yazan');
    const friend = await signUp('Arkadaş');
    // Written straight into the table: sending them one by one would take minutes, and so would the chat-days
    // trigger (081) on each row, which the copy doesn't read. Turkish letters and a long text, so each row is as
    // heavy as a real one.
    const c = await h.sql.connect();
    try {
      await c.query('BEGIN');
      await c.query('SET LOCAL session_replication_role = replica');
      await c.query(
        `INSERT INTO messages (sender, recipient, body, ref, created_at)
         SELECT CASE WHEN g % 2 = 0 THEN $1::uuid ELSE $2::uuid END, CASE WHEN g % 2 = 0 THEN $2::uuid ELSE $1::uuid END,
                'Günaydın, bugün ne yapıyorsun? Şöyle bir çay içip sohbet edelim mi? ' || g, 'big' || g, now() - make_interval(secs => $3 - g)
           FROM generate_series(1, $3::int) g`,
        [me.user.id, friend.user.id, ROWS],
      );
      await c.query('COMMIT');
    } finally {
      c.release();
    }
    // A second tap while the copy is being made doesn't make another one.
    const [[st, x], [st2, busy]] = await Promise.all([
      call('GET', '/api/me/export', null, me.session),
      new Promise((r) => setTimeout(r, 300)).then(() => call('GET', '/api/me/export', null, me.session)),
    ]);
    assert.equal(st, 200, `kopya: ${x?.error ?? ''}`);
    assert.deepEqual([st2, busy.error], [429, 'Verilerinin kopyası hazırlanıyor. Birkaç dakika sonra tekrar dene.']);
    assert.equal(x.format, 'similar-verilerim-1');
    const mine = x.messages.filter((m) => m.text.startsWith('Günaydın'));
    assert.equal(mine.length, ROWS);
    assert.ok(x.messages.every((m, i) => i === 0 || m.id > x.messages[i - 1].id), 'sırasıyla');
    assert.deepEqual([mine[0].direction, mine[0].with.name, mine[0].text], ['received', 'Arkadaş', 'Günaydın, bugün ne yapıyorsun? Şöyle bir çay içip sohbet edelim mi? 1']);
    assert.deepEqual([mine.at(-1).direction, mine.at(-1).text.endsWith(` ${ROWS}`)], ['sent', true]);
    assert.deepEqual([x.wallet.ledger, x.gifts.received, x.follows.following], [[], [], []], 'diğer listeler de yerinde');
    const [hs] = await call('GET', '/api/health');
    assert.equal(hs, 200, 'API ayakta');
    // Counted once the copy was made.
    assert.equal((await call('GET', '/api/me/export', null, me.session))[0], 429);
  });

  test('kalabalık hediye tablosunda kopya yalnız kişinin hediyelerini okur, tablonun tamamını gezmez', async () => {
    // 100.000 gifts between two other people, every hundredth to the streamer: her 1.000 gifts are spread over the
    // whole table. Free gifts (total 0) move nothing, so the money checks hold without ledger rows.
    const GIFTS = 100_000;
    const [star, fan, a, b] = [await signUp('Yayıncı'), await signUp('Hayran'), await signUp('Bir'), await signUp('İki')];
    const c = await h.sql.connect();
    try {
      await c.query('BEGIN');
      await c.query('SET LOCAL session_replication_role = replica');
      await c.query(
        `INSERT INTO gift_events (sender, recipient, gift_id, count, unit_price, total, ref, created_at)
         SELECT CASE WHEN g % 100 = 0 THEN $1::uuid WHEN g % 2 = 0 THEN $3::uuid ELSE $4::uuid END,
                CASE WHEN g % 100 = 0 THEN $2::uuid WHEN g % 2 = 0 THEN $4::uuid ELSE $3::uuid END,
                'g01', 1, 0, 0, 'big:' || g, now() - make_interval(days => 400, secs => $5 - g)
           FROM generate_series(1, $5::int) g`,
        [fan.user.id, star.user.id, a.user.id, b.user.id, GIFTS],
      );
      await c.query('COMMIT');
      await c.query('ANALYZE gift_events');
      // The data does what a busy streamer's does: planned for its first tenth, as a cursor is by default, her list
      // sorted by id walks the table's id index instead of reading her own gifts through hers.
      await c.query('BEGIN');
      const plan = async () => (await c.query(`EXPLAIN DECLARE probe NO SCROLL CURSOR FOR SELECT g.id FROM gift_events g WHERE g.recipient = '${star.user.id}' ORDER BY g.id`)).rows.map((x) => x['QUERY PLAN']).join('\n');
      assert.match(await plan(), /Index Scan using gift_events_pkey/, 'bu veride varsayılan imleç planı tabloyu gezer');
      await c.query('SET LOCAL cursor_tuple_fraction = 1');
      assert.doesNotMatch(await plan(), /gift_events_pkey/);
      await c.query('ROLLBACK');
    } finally {
      c.release();
    }
    // What the copy's reads did, from Postgres's own counters (sent from the API's connection once it is idle).
    const counts = async () => {
      const { rows } = await h.sql.query(
        "SELECT indexrelname AS name, idx_scan AS scans, idx_tup_read AS rows FROM pg_stat_user_indexes WHERE indexrelname IN ('gift_events_pkey', 'gift_events_recipient')",
      );
      return Object.fromEntries(rows.map((x) => [x.name, { scans: Number(x.scans), rows: Number(x.rows) }]));
    };
    const before = await counts();
    const [st, x] = await call('GET', '/api/me/export', null, star.session);
    assert.equal(st, 200, `kopya: ${x?.error ?? ''}`);
    assert.equal(x.gifts.received.length, GIFTS / 100);
    assert.ok(x.gifts.received.every((g, i) => g.from.name === 'Hayran' && (i === 0 || g.id > x.gifts.received[i - 1].id)), 'hepsi, sırasıyla');
    assert.deepEqual(x.gifts.sent, []);
    let now = before;
    for (let i = 0; i < 100; i++) {
      now = await counts();
      const walked = now.gift_events_pkey.rows - before.gift_events_pkey.rows;
      if (walked >= GIFTS / 2 || now.gift_events_recipient.scans > before.gift_events_recipient.scans) break;
      await new Promise((r) => setTimeout(r, 200));
    }
    assert.ok(now.gift_events_pkey.rows - before.gift_events_pkey.rows < GIFTS / 10, `kopya hediye tablosunu gezdi: ${now.gift_events_pkey.rows - before.gift_events_pkey.rows} satır`);
    assert.ok(now.gift_events_recipient.scans > before.gift_events_recipient.scans, 'kopya hediyeleri alıcının dizininden okur');
  });
});
