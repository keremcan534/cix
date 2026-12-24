// Kadın yüz doğrulaması (owners, 30 Nov 2026; woman-rule.mjs, docs/YUZ_DOGRULAMA.md) against a real Postgres: with
// Canlı ayarlar › woman_verify_from set to a day that came, a "Kadın" account counts as a woman only after its face
// check (or while one is open). Before the day everything is as it was. Agency contracts stay; requests filed before
// stay decidable.
import { describe, test } from 'node:test';
import assert from 'node:assert/strict';

import { istanbulDay } from '../live-registry.mjs';
import { rnd, startApi } from './harness.mjs';

const DAY = 86_400_000;
// Live settings written by hand are read within 100 ms; notices go out every 200 ms.
const h = startApi({ AGENCY_JOBS: '0', LIVE_POLL_MS: '100', WOMAN_NOTICE_SWEEP_MS: '200' });
const { call, signUp } = h;
const q = async (sql, vals = []) => (await h.sql.query(sql, vals)).rows;
const ok = async (p, msg = '') => {
  const [st, j] = await p;
  assert.equal(st, 200, `${msg} ${j?.error ?? ''}`);
  return j;
};
const refused = async (p, code, errCode) => {
  const [st, j] = await p;
  assert.equal(st, code, JSON.stringify(j).slice(0, 300));
  if (errCode) assert.equal(j.code, errCode, JSON.stringify(j).slice(0, 300));
  return j;
};
async function person(name, gender, extra = '') {
  const s = await signUp(name);
  if (gender) await q(`UPDATE users SET gender = $2 ${extra} WHERE id = $1`, [s.user.id, gender]);
  return s;
}
let admin;
/** The day written by hand (the 30-day rule is the panel's), then waits until the API has read it. */
async function setDay(day) {
  await q("INSERT INTO live_settings (batch, key, value, reason, set_by) VALUES (gen_random_uuid(), 'woman_verify_from', $1, 'Test', $2)", [JSON.stringify(day ?? ''), admin.user.id]);
  const end = Date.now() + 5000;
  for (;;) {
    const me = await ok(call('GET', '/api/me', null, admin.session));
    if ((me.user ?? me).womanVerifyFrom === (day || null)) return;
    if (Date.now() > end) assert.fail('ayar okunmadı');
    await new Promise((r) => setTimeout(r, 50));
  }
}
/** Waits until `s` has been told day `day` (woman-notices.mjs; the sweep runs every 200 ms here). */
async function told(s, day) {
  const end = Date.now() + 5000;
  for (;;) {
    const n = await q('SELECT count(*)::int AS n FROM team_notices WHERE target = $1 AND ref = $2', [s.user.id, `woman-verify:${day}`]);
    if (n[0].n === 1) return;
    if (Date.now() > end) assert.fail('bildirim gitmedi');
    await new Promise((r) => setTimeout(r, 50));
  }
}
const profileGender = async (viewer, target) => (await ok(call('GET', `/api/user?id=${target.user.id}`, null, viewer.session))).user.gender;
const meOf = async (s) => {
  const j = await ok(call('GET', '/api/me', null, s.session));
  return j.user ?? j;
};

describe('kadın doğrulaması: görünüm ve kadın kuralları', () => {
  let viewer, plain, verified, open, man, agencyOwner, agency, contracted;

  test('hazırlık', async () => {
    admin = await person('Merkez');
    await q("UPDATE users SET role = 'admin' WHERE id = $1", [admin.user.id]);
    viewer = await person('Bakan', 'Erkek');
    plain = await person('Doğrulamamış', 'Kadın');
    verified = await person('Doğrulanmış', 'Kadın', ', woman_verified_at = now()');
    open = await person('İncelemede', 'Kadın', ', woman_check_open = true');
    man = await person('Erkek', 'Erkek');
    agencyOwner = await person('Ajans Sahibi');
    agency = (await ok(call('POST', '/api/admin/agency/create', { name: `Kadın Ajans ${rnd(3)}`, owner: agencyOwner.user.id }, admin.session))).agency;
    // Joined before the day: her contract stays.
    contracted = await person('Sözleşmeli', 'Kadın');
    const code = (await q('SELECT code FROM agencies WHERE id = $1', [agency.id]))[0].code;
    await ok(call('POST', '/api/agency/join', { code, method: 'link' }, contracted.session), 'katıl');
  });

  test('gün gelmeden her şey bugünkü gibi', async () => {
    const ahead = istanbulDay(Date.now() + 40 * DAY);
    await setDay(ahead);
    assert.equal(await profileGender(viewer, plain), 'Kadın');
    const me = await meOf(plain);
    assert.deepEqual([me.gender, me.womanVerified], ['Kadın', false]);
    assert.match(me.womanVerifyFrom, /^\d{4}-\d{2}-\d{2}$/);
    const c = await ok(call('GET', '/api/wallet/cash-out', null, plain.session));
    assert.equal(c.allowed, true);
    // A day ahead is told too. Waited for here: the next test moves the day, and without the wait a quick run moved
    // it before any sweep read this one (the count of two below then failed).
    await told(plain, ahead);
  });

  test('gün geldi: doğrulamamış kadın başkalarına cinsiyetsiz; kendi görünümünde seçtiği cinsiyet', async () => {
    await setDay(istanbulDay(Date.now() - DAY));
    assert.equal(await profileGender(viewer, plain), null);
    assert.equal(await profileGender(viewer, verified), 'Kadın');
    assert.equal(await profileGender(viewer, open), 'Kadın');
    assert.equal(await profileGender(viewer, man), 'Erkek');
    const me = await meOf(plain);
    assert.deepEqual([me.gender, me.womanVerified], ['Kadın', false]);
    assert.equal((await meOf(verified)).womanVerified, true);
  });

  test('gün geldi: para çekme, Hemen Tanış ve yeni ajans doğrulamamış kadına kapalı (woman_verify_needed)', async () => {
    const c = await ok(call('GET', '/api/wallet/cash-out', null, plain.session));
    assert.deepEqual([c.allowed, c.code], [false, 'woman_verify_needed']);
    assert.match(c.why, /Ben › Kimlik Doğrulamam/);
    assert.equal((await ok(call('GET', '/api/wallet/cash-out', null, verified.session))).allowed, true);
    await refused(call('POST', '/api/match/join', { mode: 'voice' }, plain.session), 403, 'woman_verify_needed');
    const code = (await q('SELECT code FROM agencies WHERE id = $1', [agency.id]))[0].code;
    await refused(call('POST', '/api/agency/join', { code, method: 'link' }, plain.session), 403, 'woman_verify_needed');
    // The contract she had stays; only money out waits for the check.
    const row = await q('SELECT ended_at FROM agency_streamers WHERE streamer_id = $1', [contracted.user.id]);
    assert.equal(row[0].ended_at, null);
    assert.equal((await ok(call('GET', '/api/wallet/cash-out', null, contracted.session))).code, 'woman_verify_needed');
  });

  test('gün geldi: doğrulamamış kadınlara her gün değeri için bir kez bildirim gider', async () => {
    const ref = `woman-verify:${istanbulDay(Date.now() - DAY)}`;
    const end = Date.now() + 5000;
    for (;;) {
      const n = await q("SELECT count(*)::int AS n FROM team_notices WHERE target = $1 AND ref = $2", [plain.user.id, ref]);
      if (n[0].n === 1) break;
      if (Date.now() > end) assert.fail('bildirim gitmedi');
      await new Promise((r) => setTimeout(r, 50));
    }
    await new Promise((r) => setTimeout(r, 500));
    assert.equal((await q("SELECT count(*)::int AS n FROM team_notices WHERE target = $1 AND ref = $2", [plain.user.id, ref]))[0].n, 1);
    // The earlier (future) day was told too: a moved day is told again.
    assert.equal((await q("SELECT count(*)::int AS n FROM team_notices WHERE target = $1 AND ref LIKE 'woman-verify:%'", [plain.user.id]))[0].n, 2);
    assert.equal((await q("SELECT count(*)::int AS n FROM team_notices WHERE target = $1 AND ref LIKE 'woman-verify:%'", [verified.user.id]))[0].n, 0);
    assert.equal((await q("SELECT count(*)::int AS n FROM team_notices WHERE target = $1 AND ref LIKE 'woman-verify:%'", [man.user.id]))[0].n, 0);
  });

  test('gün geldi: Anlar akışında da doğrulamamış kadın cinsiyetsiz', async () => {
    // Written as the route writes them (posting needs Yankı Lv.5, which new test accounts don't have).
    const post = async (s, body) => (await q('INSERT INTO moments (author, body, ref) VALUES ($1, $2, $3) RETURNING id', [s.user.id, body, rnd(10)]))[0].id;
    const mine = await post(plain, 'Merhaba');
    const theirs = await post(verified, 'Selam');
    const feed = await ok(call('GET', '/api/moments?tab=recent', null, viewer.session), 'anlar');
    const of = (id) => feed.moments.find((m) => String(m.id) === String(id));
    assert.equal(of(mine).author.gender ?? null, null);
    assert.equal(of(theirs).author.gender, 'Kadın');
  });

  test('gün kaldırılınca her şey eskisi gibi', async () => {
    await setDay('');
    assert.equal(await profileGender(viewer, plain), 'Kadın');
    assert.equal((await ok(call('GET', '/api/wallet/cash-out', null, plain.session))).allowed, true);
  });

  test('panelden erteleme: duyurulmuş gün ileri alınır, yeni gün bir kez bildirilir, eski gün gelince hiçbir şey kapanmaz', async () => {
    const [soon, later] = [istanbulDay(Date.now() + 5 * DAY), istanbulDay(Date.now() + 12 * DAY)];
    await setDay(soon);
    await told(plain, soon);
    const save = async (day) => {
      const { v } = await ok(call('GET', '/api/admin/live-settings', null, admin.session));
      return call('POST', '/api/admin/live-settings', { changes: { woman_verify_from: day }, reason: 'Gün ertelendi', baseV: v, confirm: true }, admin.session);
    };
    assert.match((await refused(save(istanbulDay(Date.now() + 3 * DAY)), 400)).error, /en az 30 gün önceden/);
    const saved = await ok(save(later), 'erteleme');
    assert.match(saved.preview[0].impact, /Önceki gün \(.+\) geçersiz olur/);
    await told(plain, later);
    assert.equal((await meOf(plain)).womanVerifyFrom, later);
    const { womanOk } = await import('../woman-rule.mjs');
    const at = Date.parse(`${soon}T12:00:00+03:00`);
    assert.equal(womanOk({ gender: 'Kadın' }, later, at), true, 'eski gün: hâlâ açık');
    assert.equal(womanOk({ gender: 'Kadın' }, later, at + 7 * DAY), false, 'yeni gün: kural başladı');
  });
});
