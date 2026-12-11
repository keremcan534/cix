// The agency job adds back gift income a failed write left out (gifts.mjs: recordIncome runs in a savepoint, so the gift
// goes through without it) and computes its commission. A scheduled run (here every AGENCY_JOBS_MS) checks only the
// last 2 hours of gifts; the whole 35 days are checked once a day, on the first run after a start and when staff run the
// jobs (POST /api/admin/agency/jobs/run). Before, every run (six an hour) read the 35 days of both tables. A full pass
// that fails is tried again an hour later (then 2, 4, … up to a day), not on every run, and its run still checks the last
// 2 hours.
import { describe, test } from 'node:test';
import assert from 'node:assert/strict';

import { rnd, startApi } from './harness.mjs';

const h = startApi({ AGENCY_JOBS_MS: '200', ALLOW_TEST_TOPUP: '0' });
const { call, signUp } = h;
const ok = ([st, j], msg = '') => {
  assert.equal(st, 200, `${msg} ${j?.error ?? ''}`);
  return j;
};
const q = async (sql, vals = []) => (await h.sql.query(sql, vals)).rows;
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

async function until(fn, msg, ms = 10_000) {
  const end = Date.now() + ms;
  for (;;) {
    const v = await fn();
    if (v) return v;
    if (Date.now() > end) assert.fail(msg);
    await sleep(50);
  }
}

/** The income row of gift event `id` with its commission count, or null. */
const incomeOf = async (id) =>
  (
    await q(
      `SELECT e.calc_status, e.created_at > e.occurred_at AS later, e.occurred_at = g.created_at AS at_gift,
              (SELECT count(*)::int FROM agency_commissions k WHERE k.income_event_id = e.id) AS commissions
         FROM income_events e JOIN gift_events g ON e.source_ref = 'gift:' || g.id WHERE g.id = $1`,
      [id],
    )
  )[0] ?? null;

/** An admin, a payer with coins and an agency with one streamer per name; `send(to)` sends a gift and gives its event id. */
async function agencyWith(...names) {
  const admin = await signUp('Merkez');
  await q("UPDATE users SET role = 'admin' WHERE id = $1", [admin.user.id]);
  const owner = await signUp('Ajans Sahibi');
  const agency = ok(await call('POST', '/api/admin/agency/create', { name: `Gelir ${rnd(3)}`, owner: owner.user.id }, admin.session), 'ajans').agency;
  const [{ code }] = await q('SELECT code FROM agencies WHERE id = $1', [agency.id]);
  const streamers = [];
  for (const name of names) {
    const s = await signUp(name);
    await q("UPDATE users SET gender = 'Kadın' WHERE id = $1", [s.user.id]);
    ok(await call('POST', '/api/agency/join', { code, method: 'link' }, s.session), 'ajansa katıl');
    streamers.push(s);
  }
  const payer = await signUp('Ödeyen');
  await h.credit(payer.user.id, 10_000);
  const send = async (to) => {
    const ref = rnd(10);
    ok(await call('POST', '/api/gifts/send', { to: to.user.id, giftId: 'g2', count: 1, place: 'profile', ref }, payer.session), 'hediye');
    return (await q('SELECT id FROM gift_events WHERE sender = $1 AND ref = $2', [payer.user.id, ref]))[0].id;
  };
  return { admin, streamers, send };
}

describe('Ajans işi: hediye sırasında yazılamayan gelir', () => {
  test('sonraki çalışma son 2 saatin hediyesini ekler, komisyonu hesaplanır; daha eskisini tam tarama ekler', async () => {
    const { admin, streamers: [recent, old], send } = await agencyWith('Yeni Hediyeli', 'Eski Hediyeli');
    // As a failed recordIncome: the gift's own income write fails (it runs in the gift's transaction, so created_at =
    // occurred_at); the job's write, in a later transaction, goes through. For `old`, every write of an income less than a
    // day old fails too, so no run adds it before the test moves the gift 3 days back.
    await q(`CREATE FUNCTION test_income_fail() RETURNS trigger LANGUAGE plpgsql AS $$
      BEGIN
        IF NEW.streamer_id = '${recent.user.id}' AND NEW.created_at = NEW.occurred_at
           OR NEW.streamer_id = '${old.user.id}' AND NEW.occurred_at > now() - interval '1 day' THEN
          RAISE EXCEPTION 'test: income write failed';
        END IF;
        RETURN NEW;
      END $$`);
    await q('CREATE TRIGGER test_income_fail BEFORE INSERT ON income_events FOR EACH ROW EXECUTE FUNCTION test_income_fail()');

    // A gift of now: the next scheduled run adds its income, and the commission follows.
    const r1 = await send(recent);
    const i1 = await until(async () => (await incomeOf(r1))?.calc_status === 'done' && incomeOf(r1), 'yeni hediyenin geliri eklenmedi');
    assert.deepEqual(i1, { calc_status: 'done', later: true, at_gift: true, commissions: 1 }, 'işin yazdığı gelir, hediyenin anıyla');

    // A gift whose missing income is 3 days old: scheduled runs leave it to the daily full pass. The gift after it shows
    // a scheduled run went over both.
    await q("UPDATE agency_streamers SET joined_at = now() - interval '10 days' WHERE streamer_id = $1", [old.user.id]);
    const o1 = await send(old);
    await q("UPDATE gift_events SET created_at = now() - interval '3 days' WHERE id = $1", [o1]);
    const r2 = await send(recent);
    await until(async () => (await incomeOf(r2))?.calc_status === 'done', 'ikinci yeni hediyenin geliri eklenmedi');
    await sleep(500);
    assert.equal(await incomeOf(o1), null, '10 dakikalık iş 2 saatten eski hediyeye bakmaz');

    // Staff run the jobs: the whole 35 days, the old gift's income at its own time, with its commission.
    const run = ok(await call('POST', '/api/admin/agency/jobs/run', {}, admin.session), 'işler');
    assert.equal(run.failed, undefined, 'hiçbir adım düşmedi');
    assert.equal(run.backfilled, 1);
    const i2 = await until(async () => (await incomeOf(o1))?.calc_status === 'done' && incomeOf(o1), 'eski hediyenin komisyonu hesaplanmadı');
    assert.deepEqual(i2, { calc_status: 'done', later: true, at_gift: true, commissions: 1 });

    await q('DROP TRIGGER test_income_fail ON income_events');
    await q('DROP FUNCTION test_income_fail()');
  });

  test('35 günlük tarama düşerse aynı çalışma son 2 saate yine bakar; tarama her çalışmada yeniden denenmez', async () => {
    const { admin, streamers: [stuck, fresh], send } = await agencyWith('Takılı Gelir', 'Taze Hediyeli');
    // Every income write for `stuck` fails, so the full pass, which reaches its gift moved 3 days back, fails as a whole
    // (as past the statement limit). Each full pass that tries it is counted: a sequence keeps its value when the
    // statement fails. `fresh`: the gift's own income write fails, the job's goes through (as in the test above).
    await q('CREATE SEQUENCE test_full_tries');
    await q(`CREATE FUNCTION test_full_fail() RETURNS trigger LANGUAGE plpgsql AS $$
      BEGIN
        IF NEW.streamer_id = '${stuck.user.id}' THEN
          IF NEW.occurred_at < now() - interval '1 day' THEN
            PERFORM nextval('test_full_tries');
          END IF;
          RAISE EXCEPTION 'test: full backfill failed';
        ELSIF NEW.streamer_id = '${fresh.user.id}' AND NEW.created_at = NEW.occurred_at THEN
          RAISE EXCEPTION 'test: income write failed';
        END IF;
        RETURN NEW;
      END $$`);
    await q('CREATE TRIGGER test_full_fail BEFORE INSERT ON income_events FOR EACH ROW EXECUTE FUNCTION test_full_fail()');
    const tries = async () => (await q('SELECT CASE WHEN is_called THEN last_value ELSE 0 END::int AS n FROM test_full_tries'))[0].n;

    await q("UPDATE agency_streamers SET joined_at = now() - interval '10 days' WHERE streamer_id = $1", [stuck.user.id]);
    const o = await send(stuck);
    await q("UPDATE gift_events SET created_at = now() - interval '3 days' WHERE id = $1", [o]);
    const before = await tries();

    // A start: the first scheduled run reads the 35 days and fails. Later runs keep adding new gifts' income (the last 2
    // hours) and don't read the 35 days again (the retry is an hour away).
    await h.restart();
    const r1 = await send(fresh);
    await until(async () => (await incomeOf(r1))?.calc_status === 'done', 'tam tarama düşünce yeni hediyenin geliri eklenmedi');
    const r2 = await send(fresh);
    await until(async () => (await incomeOf(r2))?.calc_status === 'done', 'ikinci yeni hediyenin geliri eklenmedi');
    await sleep(600);
    assert.equal((await tries()) - before, 1, '35 günlük tarama açılışta bir kez denendi, her çalışmada değil');

    // Staff run the jobs while the full pass still fails: it is tried (once), reported as `backfill`, and the same run
    // still checks the last 2 hours (`backfilled` is its count) and computes the commissions.
    const run = ok(await call('POST', '/api/admin/agency/jobs/run', {}, admin.session), 'işler');
    assert.deepEqual(run.failed, ['backfill']);
    assert.equal(typeof run.backfilled, 'number', 'son 2 saate aynı çalışmada bakıldı');
    assert.equal(typeof run.calc?.checked, 'number', 'komisyon hesabı çalıştı');
    assert.equal((await tries()) - before, 2);
    assert.equal(await incomeOf(o), null);

    // The cause is gone: the next full pass adds the 3-day-old income, with its commission.
    await q('DROP TRIGGER test_full_fail ON income_events');
    await q('DROP FUNCTION test_full_fail()');
    await q('DROP SEQUENCE test_full_tries');
    const run2 = ok(await call('POST', '/api/admin/agency/jobs/run', {}, admin.session), 'işler');
    assert.equal(run2.failed, undefined, 'hiçbir adım düşmedi');
    assert.equal(run2.backfilled, 1);
    const io = await until(async () => (await incomeOf(o))?.calc_status === 'done' && incomeOf(o), 'eski hediyenin komisyonu hesaplanmadı');
    assert.deepEqual(io, { calc_status: 'done', later: true, at_gift: true, commissions: 1 });
  });
});
