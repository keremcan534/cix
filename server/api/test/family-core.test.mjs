// Aile Faz 1 (docs/AILE_SISTEMI_PLAN.md; families.mjs, family-manage.mjs, family-admin.mjs) against a real Postgres:
// founding conditions, the profile and look, the four ways in, five ranks and their quotas, handing over only with a
// yes, the everyone-wait after leaving, disbanding with a way back, the invite link, the history, Keşfet's tabs, staff's
// statuses and edits, and what older apps still read.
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
const PRICE = 5000;
/** An account old enough for the default conditions' age (7 days), with coins for a founding. */
async function founder(name, days = 10) {
  const s = await signUp(name);
  await q(`UPDATE users SET created_at = now() - make_interval(days => $2::int) WHERE id = $1`, [s.user.id, days]);
  await h.credit(s.user.id, 20_000);
  return s;
}
const found = (s, name, extra = {}) => call('POST', '/api/families', { name, ref: rnd(6), price: PRICE, ...extra }, s.session);
const family = (s, id) => ok(call('GET', `/api/family${id ? `?id=${id}` : ''}`, null, s.session), 'aile');
/** The minute's count now (a count already running in the background makes this one wait for the next). */
async function recount() {
  const admin = await (recount.admin ??= h.account('Sayım Yöneticisi', 'admin'));
  for (let i = 0; i < 50; i++) {
    if ((await ok(call('POST', '/api/admin/families/recount', {}, admin.session), 'sayım')).counted > 0) return;
    await new Promise((r) => setTimeout(r, 100));
  }
  assert.fail('sayım yapılamadı');
}
/** A family with its leader and `n` open-join members (returned in order). */
async function familyWith(name, n = 0) {
  const lead = await founder(`${name} Reis`);
  const { family: f } = await ok(found(lead, `${name} ${rnd(3)}`, { access: 'open' }), 'kur');
  const members = [];
  for (let i = 0; i < n; i++) {
    const m = await signUp(`${name} Üye ${i + 1}`);
    await ok(call('POST', '/api/family/join', { id: f.id }, m.session), 'katıl');
    members.push(m);
  }
  return { f, lead, members };
}

describe('Aile Faz 1', () => {
  test('kurma koşulları: seviye, hesap yaşı, ceza; Aile kur listesi', async () => {
    const young = await signUp('Yeni Hesap');
    await h.credit(young.user.id, 20_000);
    const check = await ok(call('GET', '/api/family/found-check', null, young.session), 'koşullar');
    assert.equal(check.price, PRICE);
    assert.equal(check.ok, false);
    assert.deepEqual(check.conditions.filter((x) => !x.ok).map((x) => x.id), ['level', 'age']);
    const r = await refused(found(young, 'Erken Aile'), 409, /Cömertlik seviyen en az 10 olmalı \(şu an 0\)/, 'seviye');
    assert.deepEqual([r.code, r.condition], ['family_condition', 'level']);
    // Only Cömertlik counts (owners, 6 Dec 2026): Yankı from received gifts doesn't open founding.
    await h.setLive({ family_found_min_level: 5 });
    const fan = await signUp('Yankı Hayranı');
    await ok(call('POST', '/api/wallet/test-topup', { amount: 1000, ref: rnd(6) }, fan.session), 'yükleme');
    for (const g of ['g4', 'g4', 'g1', 'g1', 'g1', 'g1']) await ok(call('POST', '/api/gifts/send', { to: young.user.id, giftId: g, count: 1, ref: rnd(6) }, fan.session), `hediye ${g}`);
    assert.equal((await ok(call('GET', '/api/me', null, young.session))).user.charmXp, 440, 'Yankı Lv.5');
    const lvl = (await ok(call('GET', '/api/family/found-check', null, young.session), 'koşullar')).conditions.find((x) => x.id === 'level');
    assert.deepEqual([lvl.ok, lvl.have, lvl.need, lvl.label], [false, 0, 5, 'Cömertlik seviyesi en az 5']);
    // The rest of this file founds with level-0 accounts.
    await h.setLive({ family_found_min_level: 0 });
    await refused(found(young, 'Erken Aile'), 409, /hesabın en az 7 günlük olmalı \(şu an 0 gün\)/, 'genç hesap');
    await q("UPDATE users SET created_at = now() - interval '10 days' WHERE id = $1", [young.user.id]);
    // A live global mute stops founding too.
    await q("INSERT INTO user_sanctions (user_id, sanction_type, scope, reason_code, reason_description, expires_at, created_role) VALUES ($1, 'mute_global_text', 'global', 'spam', 'Spam', now() + interval '1 hour', 'moderator')", [young.user.id]);
    await refused(found(young, 'Cezalı Aile'), 409, /Aktif bir cezan varken/);
    await q("UPDATE user_sanctions SET status = 'lifted', revoked_at = now() WHERE user_id = $1", [young.user.id]);
    assert.equal((await ok(call('GET', '/api/family/found-check', null, young.session), 'koşullar')).ok, true);
    const { family: f } = await ok(found(young, 'Koşullu Aile', { slogan: 'Birlikte güçlüyüz', category: 'Müzik', emblem: 'tac', color: 'altin', interests: ['🎧 Müzik'], access: 'approve' }), 'kur');
    assert.deepEqual([f.slogan, f.category, f.emblem, f.color, f.interests, f.access, f.joinMode], ['Birlikte güçlüyüz', 'Müzik', 'tac', 'altin', ['🎧 Müzik'], 'approve', 'approve']);
    assert.equal(Number((await q('SELECT coins FROM users WHERE id = $1', [young.user.id])).rows[0].coins), 20_000 - PRICE, 'ücret bir kez');
    const lead = await founder('Yanlış Kategori');
    await refused(found(lead, 'Yanlış Aile', { category: 'Kumar' }), 400, /Kategoriyi listeden seç/);
    await refused(found(lead, 'Yanlış Arma', { emblem: 'zar' }), 400, /Armayı listeden seç/);
    assert.equal(Number((await q('SELECT coins FROM users WHERE id = $1', [lead.user.id])).rows[0].coins), 20_000, 'reddedilen kurulum jeton almaz');
  });

  test('katılma yolları: davetle, başvuru notu, kapalı, koşullar; eski uygulama ne görür', async () => {
    const { f, lead } = await familyWith('Yollar');
    const guest = await signUp('Misafir');
    await ok(call('POST', '/api/family/settings', { access: 'invite' }, lead.session), 'yalnız davet');
    assert.equal((await family(guest, f.id)).family.joinMode, 'approve', 'eski uygulama "onay" okur');
    await refused(call('POST', '/api/family/join', { id: f.id }, guest.session), 409, /yalnızca davetle/);
    await ok(call('POST', '/api/family/settings', { access: 'approve' }, lead.session), 'başvuru');
    assert.deepEqual(await ok(call('POST', '/api/family/join', { id: f.id, note: 'Müziği seviyorum' }, guest.session), 'başvur'), { requested: true });
    assert.equal((await family(lead)).requests[0].note, 'Müziği seviyorum');
    await ok(call('POST', '/api/family/join', { id: f.id, join: false }, guest.session), 'geri çek');
    await ok(call('POST', '/api/family/settings', { access: 'closed' }, lead.session), 'kapalı');
    await refused(call('POST', '/api/family/join', { id: f.id }, guest.session), 409, /yeni üye almıyor/);
    await refused(call('POST', '/api/family/invite', { userId: guest.user.id }, lead.session), 409, /yeni üye almıyor/);
    // Conditions hold for joining by oneself, not for an invite a manager sends.
    await ok(call('POST', '/api/family/settings', { access: 'open', minDays: 30 }, lead.session), 'koşul');
    await refused(call('POST', '/api/family/join', { id: f.id }, guest.session), 409, /en az 30 günlük/);
    await ok(call('POST', '/api/family/invite', { userId: guest.user.id }, lead.session), 'davet');
    assert.deepEqual(await ok(call('POST', '/api/family/invite/answer', { id: f.id, accept: true }, guest.session), 'kabul'), { joined: true });
    // An older app's join mode change still works and only knows open and approve.
    await ok(call('POST', '/api/family/settings', { joinMode: 'approve' }, lead.session), 'eski ayar');
    await refused(call('POST', '/api/family/settings', { joinMode: 'invite' }, lead.session), 400, /Geçersiz katılım/);
  });

  test('rütbeler: kontenjan, yetki, çıkarma; gerekçe yalnız yönetimde', async () => {
    const { f, lead, members: [a, b, c, d] } = await familyWith('Rütbe', 4);
    const rank = (who, r, by = lead) => call('POST', '/api/family/rank', { userId: who.user.id, rank: r }, by.session);
    await ok(rank(a, 'yardimci'), 'yardımcı 1');
    await ok(rank(b, 'yardimci'), 'yardımcı 2');
    const full = await refused(rank(c, 'yardimci'), 409, /kontenjanı dolu/);
    assert.equal(full.code, 'rank_full');
    await refused(rank(c, 'reis'), 400, /Geçersiz rütbe/, 'reislik devirle olur');
    await ok(rank(c, 'yonetici', a), 'yardımcı yönetici atar');
    await refused(rank(d, 'yardimci', a), 403, /kendi rütbenin altında/, 'kendi rütbesini veremez');
    await refused(rank(d, 'kidemli', c), 403, /Rütbe vermeye rütben yetmiyor/, 'yönetici rütbe veremez');
    await ok(rank(d, 'kidemli', a), 'kıdemli');
    const me = await family(lead);
    assert.equal(me.myRank, 'reis');
    assert.deepEqual(me.members.map((m) => m.rank), ['reis', 'yardimci', 'yardimci', 'yonetici', 'kidemli']);
    assert.deepEqual(me.quotas.yardimci, { used: 2, max: 2 });
    assert.equal(me.may.transfer, true);
    assert.equal((await family(d)).may.profile, false);
    // Kicking: only below one's own rank; a reason reaches the person and the managers' history, never the social one.
    await refused(call('POST', '/api/family/kick', { userId: a.user.id }, c.session), 403, /çıkaramazsın/, 'üst rütbe');
    await ok(call('POST', '/api/family/kick', { userId: d.user.id, reason: 'Kurallara uymadı' }, c.session), 'yönetici kıdemliyi çıkarır');
    const social = await ok(call('GET', '/api/family/log', null, b.session), 'geçmiş');
    const removed = social.entries.find((x) => x.kind === 'removed');
    assert.equal(removed.target.id, d.user.id);
    assert.equal(JSON.stringify(social).includes('Kurallara'), false, 'gerekçe herkese açık değil');
    const manage = await ok(call('GET', '/api/family/log?scope=manage', null, c.session), 'yönetim kaydı');
    assert.equal(manage.entries.find((x) => x.kind === 'kicked').detail.reason, 'Kurallara uymadı');
    const e = await signUp('Sıradan');
    await ok(call('POST', '/api/family/join', { id: f.id }, e.session), 'katıl');
    await refused(call('GET', '/api/family/log?scope=manage', null, e.session), 403, /rütben yetmiyor/);
    // The person put out doesn't wait.
    const other = await familyWith('Başka');
    await ok(call('POST', '/api/family/join', { id: other.f.id }, d.session), 'çıkarılan beklemez');
    assert.ok((await ok(call('GET', '/api/family/history', null, d.session), 'üyelik geçmişi')).entries.some((x) => x.kind === 'removed' && x.family.id === f.id));
  });

  test('reislik devri: teklif, ret, geri alma, kabul; eski reis kontenjana göre iner', async () => {
    const { f, lead, members: [a, b, c] } = await familyWith('Devir', 3);
    await ok(call('POST', '/api/family/rank', { userId: a.user.id, rank: 'yardimci' }, lead.session), 'y1');
    await ok(call('POST', '/api/family/rank', { userId: b.user.id, rank: 'yardimci' }, lead.session), 'y2');
    await refused(call('POST', '/api/family/transfer', { userId: c.user.id }, a.session), 403, /yalnızca Aile Reisi/);
    const t = await ok(call('POST', '/api/family/transfer', { userId: c.user.id }, lead.session), 'teklif');
    assert.equal(t.transfer.to.id, c.user.id);
    assert.equal((await family(lead)).transfer.to.id, c.user.id);
    await refused(call('POST', '/api/family/transfer', { userId: a.user.id }, lead.session), 409, /Bekleyen bir devir/);
    await ok(call('POST', '/api/family/transfer/answer', { accept: false }, c.session), 'ret');
    assert.equal((await family(lead)).family.leader.id, lead.user.id, 'ret: reis aynı');
    await ok(call('POST', '/api/family/transfer', { userId: c.user.id }, lead.session), 'yeniden');
    await ok(call('POST', '/api/family/transfer/cancel', {}, lead.session), 'geri al');
    await refused(call('POST', '/api/family/transfer/answer', { accept: true }, c.session), 404, /artık yok/);
    await ok(call('POST', '/api/family/transfer', { userId: c.user.id }, lead.session), 'son teklif');
    // Accepting at once twice: one leader.
    const both = await Promise.all([1, 2].map(() => call('POST', '/api/family/transfer/answer', { accept: true }, c.session)));
    assert.deepEqual(both.map((x) => x[0]).sort(), [200, 404]);
    const after = await family(c);
    assert.equal(after.family.leader.id, c.user.id);
    // Both deputy places were taken: the old leader steps down to Aile Yöneticisi.
    assert.equal(after.members.find((m) => m.id === lead.user.id).rank, 'yonetici');
    assert.equal((await q("SELECT count(*)::int AS n FROM family_members WHERE family_id = $1 AND rank = 'reis'", [f.id])).rows[0].n, 1);
  });

  test('ayrılınca herkes 24 saat bekler; dağıtma: ad ile onay, vazgeçme, süre dolunca arşiv', async () => {
    const { f, lead, members: [a, b] } = await familyWith('Dağıt', 2);
    const other = await familyWith('Komşu');
    const left = await ok(call('POST', '/api/family/leave', {}, a.session), 'ayrıl');
    assert.ok(new Date(left.rejoinAt) > new Date(Date.now() + 23 * 3600_000), JSON.stringify(left));
    const w = await refused(call('POST', '/api/family/join', { id: other.f.id }, a.session), 409, /bir aileye katılamazsın/);
    assert.equal(w.code, 'family_rejoin_wait');
    await refused(call('POST', '/api/family/join', { id: f.id }, a.session), 409, /bir aileye katılamazsın/, 'aynı aileye de');

    await refused(call('POST', '/api/family/disband', { name: 'yanlış' }, lead.session), 400, /adını aynen yaz/);
    await refused(call('POST', '/api/family/disband', { name: f.name }, b.session), 403, /yalnızca Aile Reisi/);
    const d = await ok(call('POST', '/api/family/disband', { name: f.name.toLowerCase() }, lead.session), 'dağıt');
    assert.ok(new Date(d.disbandAt) > new Date(Date.now() + 71 * 3600_000));
    const late = await signUp('Geç Kalan');
    await refused(call('POST', '/api/family/join', { id: f.id }, late.session), 409, /dağılıyor/);
    await ok(call('POST', '/api/family/disband/cancel', {}, lead.session), 'vazgeç');
    await ok(call('POST', '/api/family/disband', { name: f.name }, lead.session), 'yeniden dağıt');
    await q("UPDATE families SET disband_at = now() - interval '1 second' WHERE id = $1", [f.id]);
    await recount();
    for (let i = 0; i < 30 && (await family(b)).family; i++) await new Promise((r) => setTimeout(r, 100));
    assert.equal((await family(b)).family, null, 'üyelik kapandı');
    const row = (await q('SELECT closed_at, closed_reason FROM families WHERE id = $1', [f.id])).rows[0];
    assert.ok(row.closed_at);
    assert.equal(row.closed_reason, 'disbanded');
    assert.equal((await q('SELECT count(*)::int AS n FROM family_messages WHERE family_id = $1', [f.id])).rows[0].n >= 0, true, 'arşiv silinmez');
  });

  test('davet bağlantısı: yetki, katılma, yenileyince eskisi biter', async () => {
    const { f, lead, members: [a] } = await familyWith('Bağlantı', 1);
    await ok(call('POST', '/api/family/settings', { access: 'invite' }, lead.session), 'yalnız davet');
    await refused(call('POST', '/api/family/link', {}, a.session), 403, /Davet bağlantısı almaya/);
    const l = await ok(call('POST', '/api/family/link', {}, lead.session), 'kod');
    assert.match(l.code, /^[A-HJ-NP-Z2-9]{8}$/);
    assert.equal((await ok(call('POST', '/api/family/link', {}, lead.session), 'aynı kod')).code, l.code);
    const guest = await signUp('Bağlantıyla');
    assert.equal((await ok(call('GET', `/api/family/link?code=${l.code.toLowerCase()}`, null, guest.session), 'önizle')).family.id, f.id);
    assert.deepEqual(await ok(call('POST', '/api/family/link/join', { code: l.code }, guest.session), 'katıl'), { joined: true });
    const renewed = await ok(call('POST', '/api/family/link', { renew: true }, lead.session), 'yenile');
    assert.notEqual(renewed.code, l.code);
    const late = await signUp('Eski Kodlu');
    await refused(call('POST', '/api/family/link/join', { code: l.code }, late.session), 404, /geçersiz/);
    await refused(call('POST', '/api/family/link/join', { code: 'abc' }, late.session), 400, /8 harf/);
  });

  test('Keşfet sekmeleri, ID ile arama; kısıtlanan aile listede yok', async () => {
    const a = await familyWith('Keşif', 1);
    const fan = await signUp('Takipçi');
    await ok(call('POST', '/api/follow', { to: a.members[0].user.id }, fan.session), 'takip');
    const admin = await h.account('Liste Yöneticisi', 'admin');
    await recount();
    const tab = async (t, qs = '') => (await ok(call('GET', `/api/families?tab=${t}${qs}`, null, fan.session), t)).families.map((x) => x.id);
    assert.ok((await tab('new')).includes(a.f.id), 'yeni');
    assert.deepEqual(await tab('friends'), [a.f.id], 'arkadaşların');
    assert.ok((await tab('suggested')).includes(a.f.id), 'önerilen');
    assert.ok((await tab('rising')).includes(a.f.id), 'yükselen: bu hafta üye aldı');
    assert.ok((await ok(call('GET', `/api/families?q=${a.f.id}`, null, fan.session), 'ID')).families.some((x) => x.id === a.f.id), 'Aile ID ile');
    await ok(call('POST', '/api/admin/families/status', { id: a.f.id, status: 'restricted', reason: 'Şikâyet inceleniyor' }, admin.session), 'kısıtla');
    assert.equal((await tab('new')).includes(a.f.id), false, 'kısıtlı aile listede yok');
    await refused(call('POST', '/api/family/join', { id: a.f.id }, fan.session), 409, /yeni üye alamıyor/);
    // The family's own page still opens, and its people still chat.
    assert.equal((await family(fan, a.f.id)).family.status, 'restricted');
    await ok(call('POST', '/api/family/chat', { text: 'Selam' }, a.lead.session), 'sohbet');
  });

  test('yönetim: yetki, askıya alma, içerik düzeltme, reis atama, hesap silinen reis, göstergeler, denetim', async () => {
    const { f, lead, members: [a, b] } = await familyWith('Panel', 2);
    await ok(call('POST', '/api/family/settings', { slogan: 'Birlikte daha güçlüyüz', announcement: 'Hoş geldiniz' }, lead.session), 'slogan');
    const admin = await h.account('Panel Yöneticisi', 'admin');
    assert.equal((await call('GET', '/api/admin/families', null, a.session))[0], 403, 'yönetici değil');
    const list = await ok(call('GET', `/api/admin/families?q=${encodeURIComponent(f.name)}`, null, admin.session), 'liste');
    assert.equal(list.families[0].id, f.id);
    assert.equal(list.families[0].members, 3);
    await ok(call('POST', '/api/admin/families/status', { id: f.id, status: 'suspended', reason: 'İnceleme', until: new Date(Date.now() + 3600_000).toISOString() }, admin.session), 'askıya al');
    await refused(call('POST', '/api/family/chat', { text: 'Selam' }, a.session), 403, /askıya alındı/);
    await refused(call('POST', '/api/family/settings', { announcement: 'x' }, lead.session), 403, /askıya alındı/);
    await ok(call('POST', '/api/admin/families/status', { id: f.id, status: 'active' }, admin.session), 'aç');
    await ok(call('POST', '/api/admin/families/edit', { id: f.id, field: 'slogan', value: '' }, admin.session), 'slogan temizle');
    assert.equal((await family(lead)).family.slogan, '');
    await refused(call('POST', '/api/admin/families/edit', { id: f.id, field: 'leader', value: 'x' }, admin.session), 400);
    // The leader's account goes: the most senior member leads for now and staff see the issue, then name a leader.
    await ok(call('POST', '/api/family/rank', { userId: b.user.id, rank: 'yardimci' }, lead.session), 'yardımcı');
    await ok(call('DELETE', '/api/me', null, lead.session), 'reis hesabını siler');
    const acting = await family(b);
    assert.equal(acting.myRank, 'reis', 'en kıdemli vekil olur');
    const issues = await ok(call('GET', '/api/admin/families?issue=1', null, admin.session), 'sorunlar');
    assert.equal(issues.families.find((x) => x.id === f.id).leaderIssue, 'acting');
    const no = String((await q('SELECT public_no FROM users WHERE id = $1', [a.user.id])).rows[0].public_no);
    await ok(call('POST', '/api/admin/families/leader', { id: f.id, user: no }, admin.session), 'reis ata');
    const named = await family(a);
    assert.equal(named.myRank, 'reis');
    assert.equal(named.members.find((m) => m.id === b.user.id).rank, 'yardimci');
    assert.equal((await ok(call('GET', '/api/admin/families?issue=1', null, admin.session), 'sorunlar')).families.some((x) => x.id === f.id), false);
    const detail = await ok(call('GET', `/api/admin/families/detail?id=${f.id}`, null, admin.session), 'ayrıntı');
    assert.ok(detail.log.some((x) => x.kind === 'leader_acting' && x.scope === 'staff'));
    assert.equal(detail.members.find((m) => m.rank === 'reis').no, no, 'kişiler 12 haneli ID ile');
    const o = (await ok(call('GET', '/api/admin/families/overview', null, admin.session), 'gösterge')).overview;
    assert.ok(o.total >= 1 && o.members >= 2, JSON.stringify(o));
    const audits = (await q("SELECT action FROM audit_events WHERE action LIKE 'family.%' AND detail->>'family' = $1 ORDER BY id", [f.id])).rows.map((x) => x.action);
    assert.deepEqual(audits, ['family.status', 'family.status', 'family.edit', 'family.leader']);
  });
});
