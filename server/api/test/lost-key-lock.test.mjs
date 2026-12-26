// The accounts a request locks stay locked until it ends (send-locks.mjs). Postgres loses a FOR KEY SHARE lock taken
// while another transaction's UPDATE moves the row to a new page or stores a large value of it: the new copy of the row
// is written without it. A follow then checked its foreign keys on a row a gift, a block or a bond had locked meanwhile,
// waited for it, and the two waited for each other (500, 40P01: money-fuzz seed 12491, 26 Dec 2026). So these routes
// lock people FOR NO KEY UPDATE, which an UPDATE waits for.
//
// Each case here stops an UPDATE of the first account (in id order) at that very moment: it writes a value kept out of
// the row, and the table such values go to is held. The request comes then, and is itself held at its own table, after
// its account locks; a block of the two (both accounts FOR UPDATE, in id order) comes next. It must wait for the
// request, and both must go through.
import { before, describe, test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';

import { rnd, startApi } from './harness.mjs';

const h = startApi({ AUTO_CHAT_SWEEP_MS: '0' });
const { call, signUp } = h;
const q = async (sql, args) => (await h.sql.query(sql, args)).rows;
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const until = async (fn, what, ms = 15_000) => {
  for (const end = Date.now() + ms; Date.now() < end; await sleep(2)) if (await fn()) return;
  assert.fail(what);
};
/** True once a query matching `re` waits for a lock. */
const waits = async (re) => (await q("SELECT query FROM pg_stat_activity WHERE wait_event_type = 'Lock' AND datname = current_database()")).some((x) => re.test(x.query));

/** Two people, the one whose id comes first first: their row is the one the lock is lost on. */
async function pair(a, b) {
  const two = await Promise.all([signUp(a), signUp(b)]);
  return two.sort((x, y) => (x.user.id < y.user.id ? -1 : 1));
}

/** `send` (a request that writes a row in `table`, naming both accounts) against an UPDATE of `first` and a block. */
async function race({ first, second, table, send }) {
  const [gate, toast, update, block] = await Promise.all([1, 2, 3, 4].map(() => h.sql.connect()));
  try {
    // The request stops at its insert, after its account locks and before its foreign keys are checked.
    await gate.query('BEGIN');
    await gate.query(`LOCK TABLE ${table} IN SHARE ROW EXCLUSIVE MODE`);
    // A REINDEX in a transaction keeps writers off the users table's out-of-row values until it ends.
    const [{ t }] = await q("SELECT reltoastrelid::regclass::text AS t FROM pg_class WHERE oid = 'users'::regclass");
    await toast.query('BEGIN');
    await toast.query(`REINDEX TABLE ${t}`);
    const updating = update.query("UPDATE users SET test_pad = repeat('x', 10000) WHERE id = $1", [first.user.id]);
    updating.catch(() => {});
    await until(() => waits(/SET test_pad/), 'güncelleme satırı taşırken durmadı');
    const sent = send();
    await until(() => waits(new RegExp(`INTO ${table}|FROM users WHERE id = ANY`)), 'istek kilitlere varmadı');
    await toast.query('COMMIT');
    await updating;
    await until(() => waits(new RegExp(`INTO ${table}`)), 'istek kendi tablosuna varmadı');
    // Both accounts are the request's until it ends, though the row moved under it.
    for (const p of [first, second]) {
      await assert.rejects(block.query('SELECT 1 FROM users WHERE id = $1 FOR UPDATE NOWAIT', [p.user.id]), { code: '55P03' }, `${p === first ? 'ilk' : 'ikinci'} kişinin kilidi kayboldu`);
    }
    // And the whole of it: a block's locks beside the request.
    const blocking = block.query('SELECT id FROM users WHERE id = ANY($1::uuid[]) ORDER BY id FOR UPDATE', [[first.user.id, second.user.id]]);
    await until(() => waits(/ORDER BY id FOR UPDATE/), 'engelleme beklemeye geçmedi');
    await gate.query('COMMIT');
    const [st, j] = await sent;
    assert.equal(st, 200, j.error);
    await blocking;
  } finally {
    for (const c of [gate, toast]) await c.query('ROLLBACK').catch(() => {});
    for (const c of [gate, toast, update, block]) c.release();
  }
}

describe('İki kişinin kilidi istek bitene kadar durur', () => {
  // A column of the test's own, stored out of the row as it is.
  before(async () => {
    await q('ALTER TABLE users ADD COLUMN test_pad text');
    await q('ALTER TABLE users ALTER COLUMN test_pad SET STORAGE EXTERNAL');
  });

  test('takip', async () => {
    const [first, second] = await pair('Takip Bir', 'Takip İki');
    await race({ first, second, table: 'follows', send: () => call('POST', '/api/follow', { to: first.user.id, follow: true }, second.session) });
    assert.equal((await q('SELECT 1 FROM follows WHERE follower = $1 AND followee = $2', [second.user.id, first.user.id])).length, 1);
  });

  test('mesaj', async () => {
    const [first, second] = await pair('Mesaj Bir', 'Mesaj İki');
    await race({ first, second, table: 'messages', send: () => call('POST', '/api/messages', { to: first.user.id, text: 'Merhaba, nasılsın?', ref: rnd(6) }, second.session) });
  });

  test('oda takibi', async () => {
    const [first, second] = await pair('Oda Bir', 'Oda İki');
    const [st, j] = await call('POST', '/api/rooms', { title: `Kilit ${rnd(2)}` }, first.session);
    assert.equal(st, 200, j.error);
    await race({ first, second, table: 'room_follows', send: () => call('POST', '/api/rooms/follow', { room: j.room.id }, second.session) });
  });

  test('kişi kilidi hiçbir yolda FOR KEY SHARE ile alınmaz', () => {
    const dir = path.join(import.meta.dirname, '..');
    const found = fs
      .readdirSync(dir)
      .filter((f) => f.endsWith('.mjs'))
      .filter((f) => /FROM users\b[^;\n]*FOR KEY SHARE/.test(fs.readFileSync(path.join(dir, f), 'utf8')));
    // family-score.mjs countDays: thousands of people in one batch (its comment says why).
    assert.deepEqual(found, ['family-score.mjs']);
  });
});
