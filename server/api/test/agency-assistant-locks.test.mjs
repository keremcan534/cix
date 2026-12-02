// Ajans asistanı and lock order (gifts.mjs, send-locks.mjs, agency-lib.mjs settleAssistant) against a real Postgres: a
// gift to a streamer an assistant brought pays the assistant's share into their wallet in the gift's own transaction,
// so the gift locks the assistant with its sender and recipient, in id order, before anything else. Locked late, after
// the sender and the recipient, it deadlocked with the assistant's own gift to the sender (locked in id order: the
// assistant first): Postgres aborted one of them after a second.
import { describe, test } from 'node:test';
import assert from 'node:assert/strict';

import { rnd, startApi } from './harness.mjs';

const h = startApi({ AGENCY_JOBS: '0' });
const { call, signUp } = h;
const ok = ([st, j], msg = '') => {
  assert.equal(st, 200, `${msg} ${j?.error ?? ''}`);
  return j;
};
const q = async (sql, vals = []) => (await h.sql.query(sql, vals)).rows;

async function account(name, gender = 'Kadın') {
  const s = await signUp(name);
  await q('UPDATE users SET gender = $2 WHERE id = $1', [s.user.id, gender]);
  return { id: s.user.id, name, session: s.session, get: (p) => call('GET', p, null, s.session), post: (p, b) => call('POST', p, b, s.session) };
}
const codeOf = async (agencyId) => (await q('SELECT code FROM agencies WHERE id = $1', [agencyId]))[0].code;

describe('Ajans asistanı: kilit sırası', () => {
  let admin, owner, helper, streamer, sender;

  test('kurulum: ajans, asistan ve asistanın getirdiği yayıncı', async () => {
    let pair;
    [admin, owner, streamer, ...pair] = await Promise.all(['Merkez', 'Sahip', 'Yayıncı', 'Asistan', 'Hediyeci'].map((n) => account(n)));
    // The assistant's id sorts before the sender's: the assistant's own gift to the sender locks the assistant first.
    [helper, sender] = pair.sort((a, b) => (a.id < b.id ? -1 : 1));
    await q("UPDATE users SET role = 'admin' WHERE id = $1", [admin.id]);
    const T = ok(await admin.post('/api/admin/agency/create', { name: 'Kilit Ajans', owner: owner.id })).agency;
    ok(await helper.post('/api/agency/join', { code: await codeOf(T.id), method: 'code' }), 'asistan adayı yayıncı olur');
    let H = ok(await owner.post('/api/agency/assistants/add', { id: T.id, user: helper.id, pct: 80 }), 'asistan atanır').assistant;
    H = ok(await helper.post('/api/agency/assistants/offer/answer', { assistantId: H.id, answer: 'accept' }), 'asistan onaylar').assistant;
    ok(await streamer.post('/api/agency/join', { code: H.code, method: 'code' }), 'asistanın koduyla katılır');
    await h.credit(sender.id, 10_000);
  });

  test('asistanın getirdiği yayıncıya hediye, asistanın aynı anda gönderene hediyesiyle kilitlenmez; komisyon hediyeyle yazılır', async () => {
    // The assistant's gift to the sender, held open: its accounts locked in id order (the assistant first, send-locks.mjs).
    const other = await h.sql.connect();
    let gift;
    try {
      await other.query('BEGIN');
      await other.query('SELECT 1 FROM users WHERE id = $1 FOR NO KEY UPDATE', [helper.id]);
      const ref = `t${rnd(8)}`;
      gift = sender.post('/api/gifts/send', { to: streamer.id, giftId: 'g5', count: 1, ref });
      // The sender's gift waits on a lock now.
      for (let i = 0; i < 100; i++) {
        const w = await q("SELECT count(*)::int AS n FROM pg_stat_activity WHERE datname = current_database() AND wait_event_type = 'Lock'");
        if (w[0].n > 0) break;
        await new Promise((r) => setTimeout(r, 20));
      }
      // The assistant's gift goes on to its second account: the sender's must not be held by a gift waiting for the assistant.
      await other.query("SET LOCAL lock_timeout = '5s'");
      await other.query('SELECT 1 FROM users WHERE id = $1 FOR NO KEY UPDATE', [sender.id]);
      await other.query('COMMIT');
    } catch (e) {
      await other.query('ROLLBACK').catch(() => {});
      throw e;
    } finally {
      other.release();
    }
    ok(await gift, 'hediye');
    const ev = await q("SELECT e.calc_status FROM income_events e JOIN gift_events g ON e.source_ref = 'gift:' || g.id WHERE g.sender = $1", [sender.id]);
    assert.deepEqual(ev.map((x) => x.calc_status), ['done'], 'komisyon hediyenin işleminde hesaplandı, işe kalmadı');
    const share = await q('SELECT wallet FROM agency_assistant_ledger WHERE user_id = $1', [helper.id]);
    assert.equal(share.length, 1, 'asistanın payı yazıldı');
  });
});
