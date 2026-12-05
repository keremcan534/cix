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
});
