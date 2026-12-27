// Şikâyet (social.mjs POST /api/report) can't be used to fill the moderators' queue (audit, Dec 2026): one account
// looping over made-up ids made thousands of open reports a minute, and real ones waited behind them. Now a report
// is only of something that exists (an account, a room, a message, an Anlar post or comment, a family), at most 10
// a minute and 30 new ones in 24 hours per person; a repeat of a report still open only updates it and always goes
// through.
import { describe, test } from 'node:test';
import assert from 'node:assert/strict';
import crypto from 'node:crypto';

import { rnd, startApi } from './harness.mjs';

const h = startApi({ AUTO_MUTE_REFUSALS: '0', MOMENT_CHARM: '0' });
const { call, signUp } = h;
const q = (s, p) => h.sql.query(s, p);
const ok = async (p, what) => {
  const [st, j] = await p;
  assert.equal(st, 200, `${what}: ${j.error}`);
  return j;
};
const report = (who, body) => call('POST', '/api/report', { reason: 'Spam', note: 'Odada herkese küfretti.', ...body }, who.session);
const openOf = async (who) => (await q("SELECT target_type, target_id FROM reports WHERE reporter = $1 AND status = 'open' ORDER BY id", [who.user.id])).rows;

describe('Şikâyet sınırları', () => {
  test('olmayan hedef 404 ve kuyruğa girmez; olan her tür girer', async () => {
    await h.setLive({ family_found_min_level: 0, family_found_min_days: 0 });
    // Two reporters, each under the minute's 10.
    const prober = await signUp('Uyduran');
    const reporter = await signUp('Şikâyetçi');
    const target = await signUp('Hedef Kişi');
    const room = (await ok(call('POST', '/api/rooms', { title: `Hedef Oda ${rnd(2)}` }, target.session), 'oda')).room;
    const dm = (await ok(call('POST', '/api/messages', { to: reporter.user.id, text: 'Selam', ref: rnd(10) }, target.session), 'mesaj')).message;
    const moment = (await ok(call('POST', '/api/moments', { text: 'Bir an', ref: rnd(10) }, target.session), 'an')).moment;
    const comment = (await ok(call('POST', '/api/moments/comment', { id: moment.id, text: 'Bir yorum', ref: rnd(10) }, target.session), 'yorum')).comment;
    await ok(call('POST', '/api/wallet/test-topup', { amount: 5000, ref: rnd(6) }, target.session), 'yükleme');
    const family = (await ok(call('POST', '/api/families', { name: `Hedef Aile ${rnd(2)}`, ref: rnd(6), price: 5000 }, target.session), 'aile')).family;

    const missing = [
      ['user', crypto.randomUUID()],
      ['user', 'x1'],
      ['room', crypto.randomUUID()],
      ['room', 'oda-1'],
      ['message', '999999999'],
      ['message', 'abc'],
      ['moment', '999999999'],
      ['comment', '999999999'],
      ['family', '999999999'],
    ];
    for (const [type, id] of missing) {
      const [st, j] = await report(prober, { type, id });
      assert.equal(st, 404, `${type} ${id}: ${j.error}`);
      assert.match(j.error, /bulunamadı.*tekrar dene/);
    }
    assert.deepEqual(await openOf(prober), [], 'uydurma hedef kuyruğa girmez');

    // A deleted account is gone for a report too.
    const gone = await signUp('Silinen');
    await ok(call('DELETE', '/api/me', null, gone.session), 'hesap silinir');
    assert.equal((await report(reporter, { type: 'user', id: gone.user.id }))[0], 404, 'silinmiş hesap');

    const real = [
      ['user', target.user.id],
      ['room', room.id],
      ['message', String(dm.id)],
      ['moment', String(moment.id)],
      ['comment', String(comment.id)],
      ['family', String(family.id)],
    ];
    for (const [type, id] of real) assert.equal((await ok(report(reporter, { type, id }), `${type} şikâyeti`)).updated, false);
    assert.deepEqual(
      (await openOf(reporter)).map((x) => [x.target_type, x.target_id]),
      real,
    );
  });

  test('dakikada en çok 10 şikâyet; sonra 429 ve ne yapacağını söyleyen cümle', async () => {
    const reporter = await signUp('Hızlı Şikâyetçi');
    const target = await signUp('Hızlı Hedef');
    // Windows are fixed minutes: if one ends during the loop the count starts again, so the refusal comes later.
    let sent = 0;
    let refused = null;
    for (let i = 0; i < 21 && !refused; i++) {
      const [st, j] = await report(reporter, { type: 'user', id: target.user.id });
      if (st === 429) refused = j;
      else {
        assert.equal(st, 200, j.error);
        sent++;
      }
    }
    assert.ok(refused, 'sınır var');
    assert.ok(sent >= 10 && sent <= 20, `sınırdan önce ${sent} şikâyet`);
    assert.match(refused.error, /bir dakika bekle/);
    // Someone else is not held by them.
    const other = await signUp('Başka Şikâyetçi');
    await ok(report(other, { type: 'user', id: target.user.id }), 'başkası');
  });

  test('24 saatte en çok 30 yeni şikâyet; açık şikâyetini yinelemek yine güncellenir', async () => {
    const reporter = await signUp('Günlük Şikâyetçi');
    const target = await signUp('Günlük Hedef');
    const other = await signUp('Günlük Diğer');
    await ok(report(reporter, { type: 'user', id: target.user.id, reason: 'Spam' }), 'ilk şikâyet');
    // 29 more of today's (closed ones count too) and some of yesterday's, written as the route writes them.
    await q(
      `INSERT INTO reports (reporter, target_type, target_id, reason, status, created_at)
       SELECT $1, 'room', gen_random_uuid()::text, 'Spam', CASE WHEN g % 2 = 0 THEN 'dismissed' ELSE 'open' END, now() - interval '2 hours'
         FROM generate_series(1, 29) g`,
      [reporter.user.id],
    );
    await q("INSERT INTO reports (reporter, target_type, target_id, reason, created_at) SELECT $1, 'room', gen_random_uuid()::text, 'Spam', now() - interval '25 hours' FROM generate_series(1, 5)", [
      reporter.user.id,
    ]);
    const [st, j] = await report(reporter, { type: 'user', id: other.user.id });
    assert.equal(st, 429, j.error);
    assert.match(j.error, /en fazla 30 şikâyet/);
    assert.equal(j.code, 'reports_day');
    assert.equal((await q("SELECT 1 FROM reports WHERE reporter = $1 AND target_id = $2", [reporter.user.id, other.user.id])).rowCount, 0);
    // The open report of the same person is still updated: its newer reason and note are kept.
    const again = await ok(report(reporter, { type: 'user', id: target.user.id, reason: 'Taciz veya hakaret', note: 'Yine yazdı' }), 'yineleme');
    assert.equal(again.updated, true);
    assert.deepEqual(
      (await q("SELECT reason, note FROM reports WHERE reporter = $1 AND target_id = $2 AND status = 'open'", [reporter.user.id, target.user.id])).rows,
      [{ reason: 'Taciz veya hakaret', note: 'Yine yazdı' }],
    );
    // A day later the oldest leave the count.
    await q("UPDATE reports SET created_at = created_at - interval '1 day' WHERE reporter = $1 AND target_type = 'room'", [reporter.user.id]);
    await ok(report(reporter, { type: 'user', id: other.user.id }), 'ertesi gün');
  });
});
