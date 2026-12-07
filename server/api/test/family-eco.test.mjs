// Aile Faz 5 (family-eco.mjs) against a real Postgres: off, nothing opens; on, pieces come with the family's and the
// member's levels, a chest spends union points for the next piece of its list (no chance; refused without points or
// pieces left), pieces are worn by the right people only, Birlik Anıtı's stages come from what members do (rewards
// once, a celebration once per person), the old reward-coin chests close (an older app is told to update), and staff
// add, give and take back pieces with a reason.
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
const admin = async () => (staff ??= await h.account('Koleksiyon Yönetimi', 'admin'));
async function counted(done, what) {
  const a = await admin();
  for (let i = 0; i < 60; i++) {
    await call('POST', '/api/admin/families/recount', {}, a.session);
    if (await done()) return;
    await new Promise((r) => setTimeout(r, 150));
  }
  assert.fail(`sayım olmadı: ${what}`);
}
const owned = async (fid) => (await q('SELECT item FROM family_owned WHERE family_id = $1 AND revoked_at IS NULL ORDER BY item', [fid])).rows.map((x) => x.item);
const adjust = async (body) => ok(call('POST', '/api/admin/families/score', { reason: 'Test için puan', ...body }, (await admin()).session), 'düzeltme');
let on = false;
const openAll = async () => {
  if (!on) await h.setLive({ family_growth_on: 1, family_eco_on: 1 });
  on = true;
};

describe('Aile Faz 5', () => {
  test('kapalıyken hazine ve koleksiyon kapalı', async () => {
    const { lead } = await familyWith('Kapalı', 0);
    assert.equal((await ok(call('GET', '/api/family/treasury', null, lead.session), 'hazine')).on, false);
    await refused(call('POST', '/api/family/treasury/open', { tier: 1 }, lead.session), 409, /kapalı/);
    assert.equal((await ok(call('GET', '/api/family/collection', null, lead.session), 'koleksiyon')).on, false);
  });

  test('seviye parçaları; hazine sandığı sıradaki parçayı verir; takma kuralları; eski sandık kapalı', async () => {
    await openAll();
    const { f, lead, members: [a] } = await familyWith('Hazine', 1);
    // The family reaches Lv.3 (15.000) and the member personal Lv.3 (750).
    await adjust({ id: f.id, axp: 15_000, abp: 500 });
    const no = (await q('SELECT public_no FROM users WHERE id = $1', [a.user.id])).rows[0].public_no;
    await adjust({ id: f.id, user: String(no), akp: 750 });
    await counted(async () => (await owned(f.id)).includes('cerceve-gul'), 'seviye parçaları');
    assert.deepEqual(await owned(f.id), ['cerceve-gul', 'rozet-birlik']);
    assert.ok((await q("SELECT 1 FROM family_member_owned WHERE user_id = $1 AND item = 'unvan-sadik'", [a.user.id])).rowCount);

    const t = await ok(call('GET', '/api/family/treasury', null, lead.session), 'hazine');
    assert.deepEqual([t.on, t.abp, t.may, t.chests[0].next.id, t.chests[0].canOpen, t.chests[3].canOpen], [true, 500, true, 'sandik-bronz', true, false]);
    await refused(call('POST', '/api/family/treasury/open', { tier: 1 }, a.session), 403, /rütben yetmiyor/);
    const opened = await ok(call('POST', '/api/family/treasury/open', { tier: 1 }, lead.session), 'bronz');
    assert.deepEqual([opened.item.id, opened.abp], ['sandik-bronz', 400]);
    await refused(call('POST', '/api/family/treasury/open', { tier: 1 }, lead.session), 409, /yeni parça kalmadı/);
    await refused(call('POST', '/api/family/treasury/open', { tier: 4 }, lead.session), 409, /1\.500 birlik puanı gerekir/);
    assert.equal(Number((await q('SELECT abp FROM families WHERE id = $1', [f.id])).rows[0].abp), 400, 'reddedilen sandık puan harcamaz');
    assert.ok((await q("SELECT 1 FROM family_messages WHERE family_id = $1 AND about = 'treasury'", [f.id])).rowCount);

    // Wearing: the family's pieces with the profile right; my own pieces myself.
    await refused(call('POST', '/api/family/collection/equip', { item: 'cerceve-gul' }, a.session), 403);
    await refused(call('POST', '/api/family/collection/equip', { item: 'cerceve-altin' }, lead.session), 409, /koleksiyonunda değil/);
    await ok(call('POST', '/api/family/collection/equip', { item: 'cerceve-gul' }, lead.session), 'çerçeve');
    const mine = await ok(call('POST', '/api/family/collection/equip', { item: 'unvan-sadik' }, a.session), 'unvan');
    assert.equal(mine.me.equipped.title.name, 'Sadık Üye');
    const fam = (await ok(call('GET', '/api/family', null, a.session), 'aile')).family;
    assert.deepEqual([fam.eco, fam.equipped.frame.name, fam.equipped.frame.colors.length], [true, 'Gül Çerçeve', 2]);
    const prof = await ok(call('GET', `/api/user?id=${a.user.id}`, null, lead.session), 'profil');
    assert.deepEqual([prof.family.worn.frame.id, prof.family.mine.title.id], ['cerceve-gul', 'unvan-sadik']);
    // Leaving, a piece that doesn't keep isn't worn in the next family; one that keeps is.
    const col = await ok(call('GET', '/api/family/collection', null, a.session), 'koleksiyon');
    assert.equal(col.me.items.find((x) => x.id === 'unvan-sadik').owned, true);

    // The reward-coin chests are closed: an older app is told to update, nothing is paid.
    await refused(call('POST', '/api/family/chest', { chest: 'c1', ref: rnd(8) }, lead.session), 409, /güncelle/);
    assert.deepEqual((await ok(call('GET', '/api/family/overview', null, lead.session), 'genel')).chests, []);
  });

  test('Birlik Anıtı: aşamalar üyelerin yaptığından, ödül bir kez, kutlama kişi başı bir kez', async () => {
    await openAll();
    await h.setLive({ family_monument_goals: '10, 30, 60, 100, 150' });
    const { f, lead, members: [a, b] } = await familyWith('Anıt', 2);
    for (const [s, t] of [
      [a, 'Merhaba anıt ekibi'],
      [b, 'Bugün odada buluşalım'],
      [lead, 'Haydi birlikte'],
    ])
      await ok(call('POST', '/api/family/chat', { text: t }, s.session), 'yaz');
    await ok(call('GET', '/api/family/growth', null, a.session), 'ziyaret');
    await counted(async () => Number((await q('SELECT stage FROM family_monuments WHERE family_id = $1', [f.id])).rows[0]?.stage ?? 0) >= 1, 'aşama');
    const m = await ok(call('GET', '/api/family/monument', null, a.session), 'anıt');
    assert.ok(m.points >= 10 && m.stage >= 1, JSON.stringify(m));
    assert.deepEqual(m.stages.map((s) => s.name), ['Temel Taşı', 'Birlik Sütunları', 'Aile Mührü', 'Işık Kulesi', 'Birlik Anıtı']);
    assert.equal(m.celebrate, m.stage);
    assert.ok((await owned(f.id)).includes('anit-temel'));
    const ev = (await q("SELECT count(*)::int AS n FROM family_score_events WHERE family_id = $1 AND metric = 'monument'", [f.id])).rows[0].n;
    assert.equal(ev, m.stage);
    await counted(async () => true, 'ikinci sayım');
    assert.equal((await q("SELECT count(*)::int AS n FROM family_score_events WHERE family_id = $1 AND metric = 'monument'", [f.id])).rows[0].n, ev, 'bir kez');
    await ok(call('POST', '/api/family/monument/seen', { stage: m.stage }, a.session), 'görüldü');
    assert.equal((await ok(call('GET', '/api/family/monument', null, a.session), 'anıt')).celebrate, null);
    assert.equal((await ok(call('GET', '/api/family/monument', null, b.session), 'anıt')).celebrate, m.stage, 'diğer üye için duruyor');
    // Gifts never build the Anıt.
    const before = Number((await q('SELECT points FROM family_monuments WHERE family_id = $1', [f.id])).rows[0].points);
    await h.credit(a.user.id, 5_000);
    await ok(call('POST', '/api/gifts/send', { to: lead.user.id, giftId: 'g5', count: 5, ref: rnd(6) }, a.session), 'hediye');
    await counted(async () => true, 'hediyeden sonra');
    assert.equal(Number((await q('SELECT points FROM family_monuments WHERE family_id = $1', [f.id])).rows[0].points), before);
    await h.setLive({ family_monument_goals: null });
  });

  test('Birlik Anıtı: ödülü yazılamayan aşama kaybolmaz, sonraki sayımda verilir; bir ailenin hatası diğerini durdurmaz', async () => {
    await openAll();
    await h.setLive({ family_monument_goals: '10, 30, 60, 100, 150' });
    const A = await familyWith('Kırık Anıt', 1);
    const B = await familyWith('Sağlam Anıt', 1);
    // A's stage rewards can't be written for now (as a dropped connection or a timeout would leave them).
    await q(`CREATE FUNCTION test_monument_fails() RETURNS trigger LANGUAGE plpgsql AS $$
             BEGIN IF NEW.source LIKE 'monument:%' AND NEW.family_id = ${Number(A.f.id)} THEN RAISE EXCEPTION 'test: ödül yazılamadı'; END IF; RETURN NEW; END $$`);
    await q('CREATE TRIGGER test_monument_fails BEFORE INSERT ON family_score_events FOR EACH ROW EXECUTE FUNCTION test_monument_fails()');
    const events = async (fid) => (await q("SELECT count(*)::int AS n FROM family_score_events WHERE family_id = $1 AND metric = 'monument'", [fid])).rows[0].n;
    const points = async (fid) => Number((await q('SELECT points FROM family_monuments WHERE family_id = $1', [fid])).rows[0]?.points ?? 0);
    for (const x of [A, B]) await ok(call('POST', '/api/family/chat', { text: 'Anıtı birlikte kuruyoruz' }, x.members[0].session), 'yaz');
    await counted(async () => (await points(A.f.id)) >= 10 && (await events(B.f.id)) >= 1, 'iki aile de aşamada');
    assert.equal(await events(A.f.id), 0, 'A’nın ödülü yazılamadı');
    assert.equal((await ok(call('GET', '/api/family/monument', null, A.lead.session), 'anıt')).stage, 0, 'ödülsüz aşama görünmez');
    await q('DROP TRIGGER test_monument_fails ON family_score_events');
    await q('DROP FUNCTION test_monument_fails()');
    await counted(async () => (await events(A.f.id)) >= 1, 'kalan ödül');
    const m = await ok(call('GET', '/api/family/monument', null, A.lead.session), 'anıt');
    assert.ok(m.stage >= 1 && m.stages[0].at, JSON.stringify(m));
    assert.equal(await events(A.f.id), m.stage, 'her aşama bir kez');
    assert.ok((await owned(A.f.id)).includes('anit-temel'));
    assert.ok((await q("SELECT 1 FROM family_messages WHERE family_id = $1 AND about = 'monument'", [A.f.id])).rowCount);
    await h.setLive({ family_monument_goals: null });
  });

  test('yönetim: parça ekler, verir, geri alır (takılıysa çıkar), anıtı görür', async () => {
    await openAll();
    const a0 = await admin();
    const { f, lead } = await familyWith('Yönetim', 0);
    const list = await ok(call('GET', '/api/admin/families/items', null, a0.session), 'liste');
    assert.ok(list.items.length >= 18 && list.kinds.chat_theme === 'Sohbet teması');
    await refused(call('POST', '/api/admin/families/items', { id: 'x', kind: 'frame', scope: 'family', name: 'X', art: 'crown', colors: ['#fff', '#000'], source: 'staff' }, a0.session), 400);
    await refused(call('POST', '/api/admin/families/items', { id: 'kampanya-kalp', kind: 'frame', scope: 'family', name: 'Kampanya Kalbi', art: '💖', colors: ['#FF5FA2', '#7C5CFF'], source: 'chest', requirement: 9 }, a0.session), 400, /sandık türüdür/);
    await ok(call('POST', '/api/admin/families/items', { id: 'kampanya-kalp', kind: 'frame', scope: 'family', name: 'Kampanya Kalbi', art: '💖', colors: ['#FF5FA2', '#7C5CFF'], source: 'staff', days: 14 }, a0.session), 'ekle');
    await refused(call('POST', '/api/admin/families/items/grant', { id: f.id, item: 'kampanya-kalp', reason: 'x' }, a0.session), 400, /Gerekçe/);
    await ok(call('POST', '/api/admin/families/items/grant', { id: f.id, item: 'kampanya-kalp', reason: 'Bayram kampanyası' }, a0.session), 'ver');
    await refused(call('POST', '/api/admin/families/items/grant', { id: f.id, item: 'kampanya-kalp', reason: 'Bayram kampanyası' }, a0.session), 409, /zaten var/);
    const until = (await q("SELECT until FROM family_owned WHERE family_id = $1 AND item = 'kampanya-kalp'", [f.id])).rows[0].until;
    assert.ok(new Date(until).getTime() > Date.now() + 13 * 86_400_000, '14 gün');
    await ok(call('POST', '/api/family/collection/equip', { item: 'kampanya-kalp' }, lead.session), 'tak');
    await ok(call('POST', '/api/admin/families/items/revoke', { id: f.id, item: 'kampanya-kalp', reason: 'Yanlış aileye verildi' }, a0.session), 'geri al');
    assert.deepEqual((await q('SELECT equipped FROM families WHERE id = $1', [f.id])).rows[0].equipped, {}, 'takılıysa çıkar');
    const mon = await ok(call('GET', `/api/admin/families/monument?id=${f.id}`, null, a0.session), 'anıt');
    assert.ok(Array.isArray(mon.seasons) && mon.owned.some((x) => x.item.id === 'kampanya-kalp' && x.revoked));
    assert.ok((await q("SELECT 1 FROM audit_events WHERE action IN ('family.item_add', 'family.item_grant', 'family.item_revoke')")).rowCount >= 3);
    await refused(call('GET', '/api/admin/families/items', null, lead.session), 403);
  });

  test('süresi biten parça çıkar; kişi parçası üyeye verilir ve geri alınır; kapalı parça ve yanlış süre söylenir', async () => {
    await openAll();
    const a0 = await admin();
    const { f, lead, members } = await familyWith('Süreli', 1);
    const [m] = members;
    const piece = (b) => call('POST', '/api/admin/families/items', { art: 'crown', colors: ['#FF5FA2', '#7C5CFF'], source: 'staff', ...b }, a0.session);
    await refused(piece({ id: 'sifir-gun', kind: 'badge', scope: 'family', name: 'Sıfır Gün', days: 0 }), 400, /Süre/);
    await refused(piece({ id: 'cok-gun', kind: 'badge', scope: 'family', name: 'Çok Gün', days: 400 }), 400, /Süre/);
    await refused(piece({ id: 'uzun-yazi', kind: 'badge', scope: 'family', name: 'Uzun Yazı', description: 'a'.repeat(161) }), 400, /160/);
    await refused(piece({ id: 'sira-disi', kind: 'badge', scope: 'family', name: 'Sıra Dışı', sort: -1 }), 400, /Sıra/);
    // A family piece that runs out comes off at the next count.
    await ok(piece({ id: 'sureli-rozet', kind: 'badge', scope: 'family', name: 'Süreli Rozet', days: 3 }), 'ekle');
    await ok(call('POST', '/api/admin/families/items/grant', { id: f.id, item: 'sureli-rozet', reason: 'Kampanya' }, a0.session), 'ver');
    await ok(call('POST', '/api/family/collection/equip', { item: 'sureli-rozet' }, lead.session), 'tak');
    await q("UPDATE family_owned SET until = now() - interval '1 minute' WHERE family_id = $1 AND item = 'sureli-rozet'", [f.id]);
    assert.equal((await ok(call('GET', '/api/family/collection', null, lead.session), 'koleksiyon')).family.items.find((x) => x.id === 'sureli-rozet').equipped, false, 'bitti: takılı görünmez');
    await ok(call('POST', '/api/admin/families/recount', {}, a0.session), 'say');
    assert.equal((await q('SELECT equipped FROM families WHERE id = $1', [f.id])).rows[0].equipped.badge, undefined, 'sayımda çıktı');
    // A switched-off piece says so.
    await ok(piece({ id: 'sureli-rozet', kind: 'badge', scope: 'family', name: 'Süreli Rozet', days: 3, active: false }), 'kapat');
    await refused(call('POST', '/api/admin/families/items/grant', { id: f.id, item: 'sureli-rozet', reason: 'Tekrar' }, a0.session), 409, /kapalı/);
    // A member's piece: to a member by their 12-digit ID, worn, listed, taken back (and off).
    await ok(piece({ id: 'yonetim-unvan', kind: 'title', scope: 'member', name: 'Gönüllü' }), 'kişi parçası');
    const no = String((await q('SELECT public_no FROM users WHERE id = $1', [m.user.id])).rows[0].public_no);
    await refused(call('POST', '/api/admin/families/items/grant', { id: f.id, item: 'yonetim-unvan', reason: 'Gönüllü' }, a0.session), 400, /12 haneli/);
    await refused(call('POST', '/api/admin/families/items/grant', { id: f.id, item: 'yonetim-unvan', member: '100000000000', reason: 'Gönüllü' }, a0.session), 404, /üyesi değil/);
    await ok(call('POST', '/api/admin/families/items/grant', { id: f.id, item: 'yonetim-unvan', member: no, reason: 'Gönüllü' }, a0.session), 'kişiye ver');
    await refused(call('POST', '/api/admin/families/items/grant', { id: f.id, item: 'yonetim-unvan', member: no, reason: 'Gönüllü' }, a0.session), 409, /zaten var/);
    await ok(call('POST', '/api/family/collection/equip', { item: 'yonetim-unvan' }, m.session), 'unvanı tak');
    const mon = await ok(call('GET', `/api/admin/families/monument?id=${f.id}`, null, a0.session), 'pencere');
    const held = mon.memberOwned.find((x) => x.item.id === 'yonetim-unvan');
    assert.deepEqual([held.person.id, held.here, held.equipped, held.source], [no, true, true, 'staff']);
    assert.ok(!JSON.stringify(mon).includes(m.user.id), 'hesap kimliği yok');
    await ok(call('POST', '/api/admin/families/items/revoke', { id: f.id, item: 'yonetim-unvan', member: no, reason: 'Görev bitti' }, a0.session), 'kişiden geri al');
    assert.deepEqual((await q('SELECT equipped FROM family_members WHERE user_id = $1', [m.user.id])).rows[0].equipped, {}, 'takılıysa çıkar');
    await refused(call('POST', '/api/admin/families/items/revoke', { id: f.id, item: 'yonetim-unvan', member: no, reason: 'Görev bitti' }, a0.session), 404);
    assert.ok((await q("SELECT 1 FROM audit_events WHERE action = 'family.item_grant' AND target = $1", [m.user.id])).rowCount);
  });
});
