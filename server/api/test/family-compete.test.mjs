// Aile Faz 4 (family-compete.mjs) against a real Postgres: off, no lists and no challenges; on, each family's weekly
// prestige from what its members did, the lists, the week closed once with its first three rewarded (experience,
// prestige, a badge), and Aile Mücadelesi: who may invite and answer, one open challenge a family, a live table, the
// end with a winner rewarded once, a dispute within its hours and staff voiding the result (its rewards taken back).
import { describe, test } from 'node:test';
import assert from 'node:assert/strict';

import { rnd, startApi } from './harness.mjs';

const h = startApi({ AUTO_MUTE_REFUSALS: '0' });
const { call, signUp } = h;
const q = (sql, args) => h.sql.query(sql, args);
const ok = async (p, what) => {
  const [st, j] = await p;
  assert.equal(st, 200, `${what}: ${j.error}`);
  return j;
};
const refused = async (p, status, re, what = '') => {
  const [st, j] = await p;
  assert.equal(st, status, `${what}: ${st} ${j.error}`);
  if (re) assert.match(j.error, re, what);
  return j;
};
const say = (s, text) => call('POST', '/api/family/chat', { text }, s.session);
let easy = null;
async function familyWith(name, n = 0) {
  await (easy ??= h.setLive({ family_found_min_level: 0, family_found_min_days: 0 }));
  const lead = await signUp(`${name} Reis`);
  await h.credit(lead.user.id, 10_000);
  const { family: f } = await ok(call('POST', '/api/families', { name: `${name} ${rnd(3)}`, ref: rnd(6), price: 5000, access: 'open' }, lead.session), 'kur');
  const members = [];
  for (let i = 0; i < n; i++) {
    const m = await signUp(`${name} Üye ${i + 1}`);
    await ok(call('POST', '/api/family/join', { id: f.id }, m.session), 'katıl');
    members.push(m);
  }
  return { f, lead, members };
}
let staff = null;
const admin = async () => (staff ??= await h.account('Rekabet Yönetimi', 'admin'));
async function counted(done, what) {
  const a = await admin();
  for (let i = 0; i < 60; i++) {
    await call('POST', '/api/admin/families/recount', {}, a.session);
    if (await done()) return;
    await new Promise((r) => setTimeout(r, 150));
  }
  assert.fail(`sayım olmadı: ${what}`);
}
const app = async (id) => Number((await q('SELECT app FROM family_stats WHERE family_id = $1', [id])).rows[0]?.app ?? 0);
let on = false;
const openAll = async () => {
  if (!on) await h.setLive({ family_growth_on: 1, family_compete_on: 1 });
  on = true;
};

describe('Aile Faz 4', () => {
  test('kapalıyken liste ve mücadele yok', async () => {
    const { lead } = await familyWith('Kapalı', 0);
    const r = await ok(call('GET', '/api/family/rankings', null, lead.session), 'liste');
    assert.deepEqual([r.on, r.rows], [false, []]);
    await refused(call('POST', '/api/family/challenges', { to: 1, days: 3 }, lead.session), 409, /kapalı/);
  });

  test('haftalık prestij yedi parçadan; listeler; hafta bir kez kapanır, ilk üçe ödül', async () => {
    await openAll();
    const { f, lead, members: [a, b] } = await familyWith('Prestij', 2);
    for (const [s, t] of [
      [a, 'Merhaba ailem nasılsınız'],
      [b, 'İyiyiz sen nasılsın'],
      [lead, 'Akşam odada buluşalım'],
    ])
      await ok(say(s, t), 'yaz');
    await counted(async () => (await app(f.id)) > 0, 'prestij');
    const p = await ok(call('GET', '/api/family/prestige', null, a.session), 'prestij');
    assert.equal(p.on, true);
    assert.deepEqual(p.parts.map((x) => x.id), ['active', 'ratio', 'tasks', 'social', 'room', 'returning', 'gifts']);
    assert.equal(p.parts.reduce((s, x) => s + x.max, 0), 100);
    assert.ok(p.parts.find((x) => x.id === 'active').value > 0 && p.app <= 100);
    const week = await ok(call('GET', '/api/family/rankings?board=week', null, a.session), 'haftanın');
    assert.equal(week.mine.id, f.id);
    assert.equal(week.rows[0].rank, 1);
    assert.ok(Object.keys(week.boards).includes('rising'));
    const general = await ok(call('GET', '/api/family/rankings?board=general', null, a.session), 'genel');
    assert.ok(general.rows.some((x) => x.id === f.id));
    const country = await ok(call('GET', '/api/family/rankings?board=country', null, a.session), 'ülke');
    assert.equal(country.country, 'TR');
    // A country from the list is read as asked (any case); anything else is the family's own (the lists are cached by
    // country, so a made-up value must not become a list of its own).
    await q("UPDATE families SET country = 'DE' WHERE id = $1", [f.id]);
    for (const [ask, want] of [
      ['AZ', 'AZ'],
      ['az', 'AZ'],
      ['ZZ', 'DE'],
      ['x'.repeat(2000), 'DE'],
      ['', 'DE'],
    ]) {
      const r = await ok(call('GET', `/api/family/rankings?board=country&country=${encodeURIComponent(ask)}`, null, a.session), `ülke ${ask.slice(0, 8)}`);
      assert.equal(r.country, want, `ülke ${ask.slice(0, 8)}`);
      if (want === 'DE') assert.equal(r.mine?.id, f.id, 'ailenin ülkesinin listesi');
    }
    await q("UPDATE families SET country = 'TR' WHERE id = $1", [f.id]);

    // The week closes: three families' last week, as the minute's count left it.
    const { f: g } = await familyWith('İkinci', 0);
    const { f: k } = await familyWith('Üçüncü', 0);
    await counted(async () => (await q('SELECT count(*)::int AS n FROM family_stats WHERE family_id = ANY($1::bigint[])', [[g.id, k.id]])).rows[0].n === 2, 'satırlar');
    await q('UPDATE family_stats SET app_week = NULL');
    const last = (await q("SELECT ((date_trunc('week', now() AT TIME ZONE 'Europe/Istanbul'))::date - 7) AS w")).rows[0].w;
    await q('UPDATE family_stats SET app_week = $1, app = CASE family_id WHEN $2 THEN 80 WHEN $3 THEN 60 WHEN $4 THEN 40 END WHERE family_id = ANY($5::bigint[])', [last, f.id, g.id, k.id, [f.id, g.id, k.id]]);
    const xp0 = Number((await q('SELECT xp FROM families WHERE id = $1', [f.id])).rows[0].xp);
    await counted(async () => (await q('SELECT count(*)::int AS n FROM family_weeks WHERE family_id = ANY($1::bigint[])', [[f.id, g.id, k.id]])).rows[0].n === 3, 'kapanış');
    const ranks = (await q('SELECT family_id, rank FROM family_weeks WHERE family_id = ANY($1::bigint[]) ORDER BY rank', [[f.id, g.id, k.id]])).rows;
    assert.deepEqual(ranks.map((x) => [String(x.family_id), x.rank]), [[f.id, 1], [g.id, 2], [k.id, 3]]);
    assert.equal(Number((await q('SELECT prestige FROM families WHERE id = $1', [f.id])).rows[0].prestige), 300);
    assert.equal(Number((await q('SELECT xp FROM families WHERE id = $1', [f.id])).rows[0].xp) - xp0 >= 3000, true);
    await counted(async () => true, 'ikinci sayım');
    assert.equal((await q("SELECT count(*)::int AS n FROM family_badges WHERE family_id = $1 AND kind = 'week_top'", [f.id])).rows[0].n, 1, 'bir kez');
    assert.equal((await q("SELECT count(*)::int AS n FROM family_score_events WHERE family_id = $1 AND metric = 'week'", [f.id])).rows[0].n, 1);
    const after = await ok(call('GET', '/api/family/prestige', null, a.session), 'prestij');
    assert.deepEqual([after.history[0].rank, after.badges[0].kind, after.prestige], [1, 'week_top', 300]);
    assert.ok((await q("SELECT 1 FROM family_messages WHERE family_id = $1 AND kind = 'system' AND about = 'week'", [f.id])).rowCount);
  });

  test('mücadele: yetki, tek açık mücadele, kabul, canlı tablo, bitiş ve ödül bir kez', async () => {
    await openAll();
    const A = await familyWith('Kartal', 1);
    const B = await familyWith('Şahin', 1);
    await refused(call('POST', '/api/family/challenges', { to: B.f.id, days: 3 }, A.members[0].session), 403, /Mücadelesi için rütben/);
    await refused(call('POST', '/api/family/challenges', { to: B.f.id, days: 2 }, A.lead.session), 400, /1, 3 ya da 7/);
    await refused(call('POST', '/api/family/challenges', { to: A.f.id, days: 3 }, A.lead.session), 400, /Kendi ailene/);
    const { challenge: ch } = await ok(call('POST', '/api/family/challenges', { to: B.f.id, days: 3 }, A.lead.session), 'davet');
    assert.deepEqual([ch.status, ch.mine], ['pending', 'from']);
    await refused(call('POST', '/api/family/challenges', { to: B.f.id, days: 1 }, A.lead.session), 409, /bekleyen ya da süren/);
    const inbox = await ok(call('GET', '/api/family/challenges', null, B.lead.session), 'gelen');
    assert.equal(inbox.incoming[0].id, ch.id);
    await refused(call('POST', '/api/family/challenges/answer', { id: ch.id, accept: true }, B.members[0].session), 403);
    const acc = await ok(call('POST', '/api/family/challenges/answer', { id: ch.id, accept: true }, B.lead.session), 'kabul');
    assert.equal(acc.challenge.status, 'scheduled', 'yarın başlar');
    // It started yesterday (the test moves it): what members did since counts.
    await q("UPDATE family_challenges SET starts_on = (now() AT TIME ZONE 'Europe/Istanbul')::date - 1, ends_on = (now() AT TIME ZONE 'Europe/Istanbul')::date + 2 WHERE id = $1", [ch.id]);
    for (const t of ['Bugün kazanıyoruz', 'Hadi Kartallar', 'Odaya gelin']) await ok(say(A.members[0], t), 'yaz');
    const liveA = (await ok(call('GET', '/api/family/challenges', null, A.lead.session), 'canlı')).current;
    assert.equal(liveA.status, 'live');
    assert.ok(liveA.from.score > liveA.to.score, JSON.stringify(liveA));
    await refused(call('POST', '/api/family/challenges/cancel', { id: ch.id }, A.lead.session), 409, /Başlamış/);
    // Its last day passes: yesterday's and today's work is in the window, the end is today.
    await q("UPDATE family_day_counts SET day = day - 1 WHERE family_id = ANY($1::bigint[]) AND day = (now() AT TIME ZONE 'Europe/Istanbul')::date", [[A.f.id, B.f.id]]);
    await q("UPDATE family_challenges SET ends_on = (now() AT TIME ZONE 'Europe/Istanbul')::date WHERE id = $1", [ch.id]);
    await counted(async () => (await q('SELECT status FROM family_challenges WHERE id = $1', [ch.id])).rows[0].status === 'done', 'bitiş');
    const done = (await q('SELECT * FROM family_challenges WHERE id = $1', [ch.id])).rows[0];
    assert.equal(String(done.winner), A.f.id);
    assert.ok(done.from_score > done.to_score);
    await counted(async () => true, 'ikinci sayım');
    const ev = (await q("SELECT family_id, axp FROM family_score_events WHERE source = $1 ORDER BY axp DESC", [`challenge:${ch.id}`])).rows;
    assert.deepEqual(ev.map((x) => [String(x.family_id), x.axp]), [[A.f.id, 2000], [B.f.id, 300]], 'kazanana ve katılana bir kez');
    assert.equal(Number((await q('SELECT prestige FROM families WHERE id = $1', [A.f.id])).rows[0].prestige), 100);
    // The winner's collection piece (Mücadele Galibi, for good), worn.
    assert.ok((await q("SELECT 1 FROM family_owned WHERE family_id = $1 AND item = 'mucadele-galibi' AND revoked_at IS NULL", [A.f.id])).rowCount, 'galibiyet madalyası');
    await ok(call('POST', '/api/family/collection/equip', { item: 'mucadele-galibi' }, A.lead.session), 'madalyayı tak');
    const hist = await ok(call('GET', '/api/family/challenges', null, B.lead.session), 'geçmiş');
    assert.equal(hist.history[0].winner, A.f.id);
    assert.ok(hist.history[0].disputeUntil);

    // B disputes; staff void it: the rewards go back.
    await refused(call('POST', '/api/family/challenges/dispute', { id: ch.id, text: 'kısa' }, B.lead.session), 400);
    await ok(call('POST', '/api/family/challenges/dispute', { id: ch.id, text: 'Karşı aile sahte hesaplarla mesaj yazdı, incelensin' }, B.lead.session), 'itiraz');
    await refused(call('POST', '/api/family/challenges/dispute', { id: ch.id, text: 'Bir daha itiraz ediyoruz lütfen' }, B.lead.session), 409, /inceliyor/);
    const a0 = await admin();
    const listed = await ok(call('GET', '/api/admin/families/challenges?status=disputed', null, a0.session), 'yönetim');
    assert.equal(listed.challenges[0].id, ch.id);
    assert.equal(listed.challenges[0].disputeBy.name, B.lead.user.name);
    const xpA = Number((await q('SELECT xp FROM families WHERE id = $1', [A.f.id])).rows[0].xp);
    await ok(call('POST', '/api/admin/families/challenges/resolve', { id: ch.id, outcome: 'void', reason: 'Sahte hesaplar doğrulandı' }, a0.session), 'geçersiz');
    assert.equal(Number((await q('SELECT xp FROM families WHERE id = $1', [A.f.id])).rows[0].xp), xpA - 2000);
    assert.equal(Number((await q('SELECT prestige FROM families WHERE id = $1', [A.f.id])).rows[0].prestige), 0);
    assert.equal((await q('SELECT status FROM family_challenges WHERE id = $1', [ch.id])).rows[0].status, 'void');
    assert.ok((await q("SELECT revoked_at FROM family_owned WHERE family_id = $1 AND item = 'mucadele-galibi'", [A.f.id])).rows[0].revoked_at, 'madalya geri alındı');
    assert.deepEqual((await q('SELECT equipped FROM families WHERE id = $1', [A.f.id])).rows[0].equipped, {}, 'takılıysa çıktı');
    assert.ok((await q("SELECT 1 FROM audit_events WHERE action = 'family.challenge_resolve'")).rowCount);
    await refused(call('GET', '/api/admin/families/challenges', null, A.lead.session), 403);
  });

  test('iki galibiyetten biri geçersiz sayılınca madalya diğeriyle kalır; ikisi de geçersizse geri alınır', async () => {
    await openAll();
    const A = await familyWith('Çift Galip', 1);
    const B = await familyWith('Birinci Rakip', 0);
    const C = await familyWith('İkinci Rakip', 0);
    // Two challenges A wins (written as the routes leave them; one family's two at once only here), ending today.
    await ok(say(A.members[0], 'İki mücadelede de buradayız'), 'yaz');
    await q("UPDATE family_day_counts SET day = day - 1 WHERE family_id = $1 AND day = (now() AT TIME ZONE 'Europe/Istanbul')::date", [A.f.id]);
    const ids = [];
    for (const rival of [B, C])
      ids.push(
        String(
          (
            await q(
              `INSERT INTO family_challenges (from_family, to_family, status, days, starts_on, ends_on, created_by)
               VALUES ($1, $2, 'accepted', 1, (now() AT TIME ZONE 'Europe/Istanbul')::date - 1, (now() AT TIME ZONE 'Europe/Istanbul')::date, $3) RETURNING id`,
              [A.f.id, rival.f.id, A.lead.user.id],
            )
          ).rows[0].id,
        ),
      );
    await counted(async () => (await q("SELECT count(*)::int AS n FROM family_challenges WHERE id = ANY($1::bigint[]) AND status = 'done' AND winner = $2", [ids, A.f.id])).rows[0].n === 2, 'iki bitiş');
    const piece = async () => (await q("SELECT source_key, revoked_at FROM family_owned WHERE family_id = $1 AND item = 'mucadele-galibi'", [A.f.id])).rows[0];
    await ok(call('POST', '/api/family/collection/equip', { item: 'mucadele-galibi' }, A.lead.session), 'madalyayı tak');
    // The piece names the win that gave it; that one voided, the other still stands for it.
    const first = (await piece()).source_key.replace('challenge:', '');
    const second = ids.find((x) => x !== first);
    const a0 = await admin();
    await ok(call('POST', '/api/admin/families/challenges/resolve', { id: first, outcome: 'void', reason: 'Sahte hesaplar doğrulandı' }, a0.session), 'birincisi geçersiz');
    assert.deepEqual(await piece(), { source_key: `challenge:${second}`, revoked_at: null }, 'diğer galibiyetle kalır');
    assert.equal((await q('SELECT equipped FROM families WHERE id = $1', [A.f.id])).rows[0].equipped.medal, 'mucadele-galibi', 'takılı kalır');
    await ok(call('POST', '/api/admin/families/challenges/resolve', { id: second, outcome: 'void', reason: 'Bu da doğrulandı' }, a0.session), 'ikincisi geçersiz');
    assert.ok((await piece()).revoked_at, 'geri alındı');
    assert.deepEqual((await q('SELECT equipped FROM families WHERE id = $1', [A.f.id])).rows[0].equipped, {}, 'çıktı');
    const audit = (await q("SELECT detail FROM audit_events WHERE action = 'family.challenge_resolve' AND detail->>'challenge' = $1", [second])).rows[0].detail;
    assert.deepEqual(audit.pieces, ['mucadele-galibi'], 'denetim kaydında geri alınan parça');
  });

  test('bekleyen davet geri alınır; yönetim başlamış mücadeleyi durdurur', async () => {
    await openAll();
    const A = await familyWith('Doğan', 0);
    const B = await familyWith('Atmaca', 0);
    const { challenge: ch } = await ok(call('POST', '/api/family/challenges', { to: B.f.id, days: 1 }, A.lead.session), 'davet');
    await ok(call('POST', '/api/family/challenges/cancel', { id: ch.id }, A.lead.session), 'geri al');
    const { challenge: ch2 } = await ok(call('POST', '/api/family/challenges', { to: B.f.id, days: 7 }, A.lead.session), 'yeni davet');
    await ok(call('POST', '/api/family/challenges/answer', { id: ch2.id, accept: false }, B.lead.session), 'ret');
    assert.equal((await q('SELECT status FROM family_challenges WHERE id = $1', [ch2.id])).rows[0].status, 'declined');
    const { challenge: ch3 } = await ok(call('POST', '/api/family/challenges', { to: B.f.id, days: 1 }, A.lead.session), 'üçüncü');
    await ok(call('POST', '/api/family/challenges/answer', { id: ch3.id, accept: true }, B.lead.session), 'kabul');
    const a0 = await admin();
    await refused(call('POST', '/api/admin/families/challenges/cancel', { id: ch3.id, reason: 'x' }, a0.session), 400);
    await ok(call('POST', '/api/admin/families/challenges/cancel', { id: ch3.id, reason: 'Kural ihlali şüphesi' }, a0.session), 'durdur');
    assert.equal((await q('SELECT status FROM family_challenges WHERE id = $1', [ch3.id])).rows[0].status, 'cancelled');
    assert.equal((await q("SELECT count(*)::int AS n FROM family_score_events WHERE source = $1", [`challenge:${ch3.id}`])).rows[0].n, 0, 'ödül yok');
  });
});
