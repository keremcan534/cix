// Rütbe's family rights against a real Postgres: Gelişmiş Aile arması (family-rank-emblem.mjs: a Rütbe arması is
// picked only with the Rütbe right, from its own tier, and with the family rank that may change the family's look; the
// family keeps it when the picker's Rütbe ends) and Aile mesaj çevirisi (rank-translate.mjs place 'family': a line of
// my own family, by its id, with its own daily quota; a failed or cached one uses none). Against a stand-in for Google
// Cloud Translation (without the key: rank-translate-off.test.mjs).
import { after, describe, test } from 'node:test';
import assert from 'node:assert/strict';
import http from 'node:http';

import { rnd, startApi } from './harness.mjs';

// The provider stand-in: answers "[tr] <text>", or 500 while `down`.
const seen = [];
let down = false;
const google = http.createServer(async (req, res) => {
  let body = '';
  for await (const ch of req) body += ch;
  const j = JSON.parse(body);
  seen.push(j);
  if (down) return res.writeHead(500).end('{}');
  res.setHeader('content-type', 'application/json');
  res.end(JSON.stringify({ data: { translations: [{ translatedText: `[tr] ${j.q}`, detectedSourceLanguage: 'en' }] } }));
});
await new Promise((r) => google.listen(0, '127.0.0.1', r));
after(() => google.close());

const h = startApi({ GOOGLE_TRANSLATE_KEY: 'test-key', GOOGLE_TRANSLATE_URL: `http://127.0.0.1:${google.address().port}/v2`, AUTO_MUTE_REFUSALS: '0' });
const { call, signUp } = h;
const ok = async (p, what) => {
  const [st, j] = await p;
  assert.equal(st, 200, `${what}: ${j.error}`);
  return j;
};
const refused = async (p, status, code, re, what = '') => {
  const [st, j] = await p;
  assert.equal(st, status, `${what}: ${st} ${j.error}`);
  if (code) assert.equal(j.code, code, what);
  if (re) assert.match(j.error, re, what);
  return j;
};
const PRICE = [15_000, 60_000, 150_000, 400_000, 1_000_000];
/** Someone with Rütbe `tier` bought (0: none). */
async function person(name, tier) {
  const u = await signUp(name);
  if (tier) {
    await h.credit(u.user.id, PRICE[tier - 1]);
    await ok(call('POST', '/api/shop/buy', { sku: `noble-${tier}`, price: PRICE[tier - 1], ref: rnd(8) }, u.session), 'rütbe al');
  }
  return u;
}
let easy = null;
/** Plain names: random letters now and then read as an account or a link, and the contact filter refuses them. */
let families = 0;
const familyName = () => `Deneme Ailesi ${(families += 1)}`;
/** `lead` founds an open family (the founding conditions off), `others` join it. */
async function familyOf(lead, others = [], extra = {}) {
  await (easy ??= h.setLive({ family_found_min_level: 0, family_found_min_days: 0 }));
  await h.credit(lead.user.id, 5_000);
  const { family } = await ok(call('POST', '/api/families', { name: familyName(), ref: rnd(8), price: 5000, access: 'open', ...extra }, lead.session), 'kur');
  for (const m of others) await ok(call('POST', '/api/family/join', { id: family.id }, m.session), 'katıl');
  return family;
}
const settings = (u, body) => call('POST', '/api/family/settings', body, u.session);
const emblems = (u) => ok(call('GET', '/api/family/rank-emblems', null, u.session), 'rütbe armaları');
const emblemOf = async (u, id) => (await ok(call('GET', `/api/family?id=${id}`, null, u.session), 'aile')).family.emblem;

describe('Gelişmiş Aile arması', () => {
  test('Markiz reis kendi kademesine kadar rütbe armalarını seçer; Dük armaları kilitli; herkes armayı görür', async () => {
    const lead = await person('Arma Markiz', 4);
    const f = await familyOf(lead);
    const list = await emblems(lead);
    assert.deepEqual([list.status, list.available, list.requiredRank, list.requiredRankName], ['available', true, 4, 'Markiz']);
    assert.deepEqual(
      list.emblems.map((e) => [e.id, e.unlocked, e.fromName]),
      [
        ['rutbekalkan', true, 'Markiz'],
        ['rutbegul', true, 'Markiz'],
        ['rutbekale', true, 'Markiz'],
        ['rutbeyildiz', true, 'Markiz'],
        ['rutbetac', false, 'Dük'],
        ['rutbegunes', false, 'Dük'],
      ],
    );
    assert.equal((await ok(settings(lead, { emblem: 'rutbeyildiz' }), 'rütbe arması')).family.emblem, 'rutbeyildiz');
    await refused(settings(lead, { emblem: 'rutbetac' }), 403, 'rank_required', /Dük Tacı Dük ve üzeri rütbelerde açılır/);
    await refused(settings(lead, { emblem: 'rutbeyok' }), 400, null, /listeden/);
    // What others see: the family's emblem, everywhere the family shows (an older app draws its first emblem for it).
    const outsider = await person('Bakan', 0);
    assert.equal(await emblemOf(outsider, f.id), 'rutbeyildiz');
    const listed = await ok(call('GET', `/api/families?q=${encodeURIComponent(f.name)}`, null, outsider.session), 'liste');
    assert.equal(listed.families.find((x) => x.id === f.id)?.emblem, 'rutbeyildiz');
    // The pick is in the family's history like any change of its look.
    const log = (await h.sql.query("SELECT detail FROM family_log WHERE family_id = $1 AND kind = 'profile' ORDER BY id DESC LIMIT 1", [f.id])).rows[0];
    assert.deepEqual(log.detail.fields, ['emblem']);
  });

  test('Kont ve rütbesiz seçemez; arma yetkisi olmayan aile rütbesi seçemez; Dük yardımcı seçer', async () => {
    const kont = await person('Arma Kont', 3);
    await familyOf(kont);
    const k = await emblems(kont);
    assert.deepEqual([k.status, k.available, k.requiredRankName], ['rank_required', false, 'Markiz']);
    assert.ok(k.emblems.every((e) => !e.unlocked));
    await refused(settings(kont, { emblem: 'rutbekalkan' }), 403, 'rank_required', /Markiz ve üzeri rütbelerde açılır/);
    assert.equal((await ok(settings(kont, { emblem: 'tac' }), 'sıradan arma')).family.emblem, 'tac');

    const lead = await person('Arma Reisi', 0);
    const duk = await person('Arma Dük Üye', 5);
    const f = await familyOf(lead, [duk]);
    // An ordinary member may not change the family's look, whatever their Rütbe.
    await refused(settings(duk, { emblem: 'rutbetac' }), 403, null, /Aileyi düzenlemeye rütben yetmiyor/);
    assert.equal(await emblemOf(lead, f.id), 'cadir');
    await ok(call('POST', '/api/family/rank', { userId: duk.user.id, rank: 'yardimci' }, lead.session), 'yardımcı yap');
    assert.equal((await ok(settings(duk, { emblem: 'rutbetac' }), 'Dük yardımcı')).family.emblem, 'rutbetac');
    // The leader without a Rütbe changes the family's other settings; the emblem it wears is kept without a check.
    assert.equal((await ok(settings(lead, { slogan: 'Birlikte', emblem: 'rutbetac' }), 'aynı arma')).family.emblem, 'rutbetac');
    await refused(settings(lead, { emblem: 'rutbegunes' }), 403, 'rank_required');
  });

  test('aile kurarken rütbe arması: hakkı olmayanın kuruluşu hiçbir şey almadan reddedilir', async () => {
    await (easy ??= h.setLive({ family_found_min_level: 0, family_found_min_days: 0 }));
    const none = await person('Kurucu Rütbesiz', 0);
    await h.credit(none.user.id, 5_000);
    const before = (await ok(call('GET', '/api/me', null, none.session), 'ben')).user.coins;
    await refused(call('POST', '/api/families', { name: familyName(), ref: rnd(8), price: 5000, emblem: 'rutbekalkan' }, none.session), 403, 'rank_required');
    assert.equal((await ok(call('GET', '/api/me', null, none.session), 'ben')).user.coins, before, 'ücret alınmadı');
    const duk = await person('Kurucu Dük', 5);
    const f = await familyOf(duk, [], { emblem: 'rutbegunes' });
    assert.equal(f.emblem, 'rutbegunes');
  });

  test('rütbe bitince aile armasını korur; yeniden rütbe arması seçilemez, sıradan arma seçilir', async () => {
    const admin = await h.account(`Arma Yöneticisi ${rnd(3)}`, 'admin');
    const lead = await person('Süresi Biten Markiz', 0);
    // A Markiz term staff gave (free: no money row) that ends in a few seconds.
    await h.sql.query(
      `INSERT INTO entitlements (user_id, sku, kind, tier, price, starts_at, ends_at, source, ref, actor)
       VALUES ($1, 'noble-4', 'noble', 4, 0, now(), now() + interval '3 seconds', 'admin', $2, $3)`,
      [lead.user.id, `admin:${rnd(8)}`, admin.user.id],
    );
    const f = await familyOf(lead);
    await ok(settings(lead, { emblem: 'rutbekale' }), 'rütbe arması');
    const ends = Date.parse((await ok(call('GET', '/api/ranks/me', null, lead.session), 'rütbem')).expiresAt);
    await new Promise((r) => setTimeout(r, Math.max(0, ends - Date.now()) + 300));
    assert.equal(await emblemOf(lead, f.id), 'rutbekale', 'aile armasını korur');
    assert.equal((await emblems(lead)).status, 'expired');
    assert.equal((await ok(settings(lead, { emblem: 'rutbekale', slogan: 'Hâlâ biziz' }), 'diğer ayarlar')).family.emblem, 'rutbekale');
    await refused(settings(lead, { emblem: 'rutbegul' }), 403, 'rank_expired', /rütbeni yenile/);
    assert.equal((await ok(settings(lead, { emblem: 'kupa' }), 'sıradan arma')).family.emblem, 'kupa');
    await refused(settings(lead, { emblem: 'rutbekale' }), 403, 'rank_expired', null, 'bıraktığı rütbe armasına dönemez');
  });
});

const tr = (u, messageId, opId = `tr-${rnd(8)}`) => call('POST', '/api/translate', { messageId, place: 'family', opId }, u.session);
const right = async (u, key) => (await ok(call('GET', '/api/ranks/me/privileges', null, u.session), 'haklar')).privileges.find((p) => p.key === key);
const say = async (u, text, extra = {}) => (await ok(call('POST', '/api/family/chat', { text, ...extra }, u.session), 'yaz')).message;

describe('Aile mesaj çevirisi', () => {
  test('Kont aile mesajını çevirir, aile hakkından bir düşer (oda hakkı yerinde); önbellek ve aynı işlem hak yemez', async () => {
    const kont = await person('Çeviren Aile Kontu', 3);
    const lead = await person('Yazan Reis', 0);
    await familyOf(lead, [kont]);
    const fr = await right(kont, 'RANK_FAMILY_TRANSLATION');
    assert.deepEqual([fr.status, fr.remainingQuota], ['available', 50], 'anahtar varken açık');
    const line = await say(lead, `Good evening family ${rnd(4)}`);
    const a = await ok(tr(kont, line.id, 'op-family-aaaa'), 'çevir');
    assert.deepEqual([a.text, a.from, a.cached, a.remaining], [`[tr] ${line.text}`, 'en', false, 49]);
    assert.deepEqual(Object.keys(seen.at(-1)).sort(), ['format', 'q', 'target'], 'sağlayıcıya yalnız metin');
    assert.equal((await right(kont, 'RANK_FAMILY_TRANSLATION')).remainingQuota, 49);
    assert.equal((await right(kont, 'RANK_ROOM_TRANSLATION')).remainingQuota, 50, 'oda hakkı ayrı');
    assert.equal((await ok(tr(kont, line.id), 'önbellek')).cached, true);
    assert.equal((await ok(tr(kont, line.id, 'op-family-aaaa'), 'aynı işlem')).cached, true);
    assert.equal((await right(kont, 'RANK_FAMILY_TRANSLATION')).remainingQuota, 49);
    // An announcement is words too.
    const ann = await say(lead, `Meeting at nine ${rnd(4)}`, { announce: true });
    assert.equal((await ok(tr(kont, ann.id), 'duyuru')).text, `[tr] ${ann.text}`);
  });

  test('başka ailenin, silinmiş ya da yazısız mesaj çevrilmez; Vikont ve rütbesiz çeviremez; sağlayıcı hatası hak yemez', async () => {
    const kont = await person('Sınır Kontu', 3);
    const vikont = await person('Aile Vikontu', 2);
    const lead = await person('Sınır Reisi', 0);
    await familyOf(lead, [kont, vikont]);
    const otherLead = await person('Öbür Reis', 0);
    await familyOf(otherLead);
    const theirs = await say(otherLead, 'Not your family');
    await refused(tr(kont, theirs.id), 404, null, /ailende yok/);
    const gone = await say(lead, 'Soon deleted');
    await ok(call('POST', '/api/family/chat/delete', { id: gone.id }, lead.session), 'sil');
    await refused(tr(kont, gone.id), 400, null, /çevrilemez/);
    // Aile Asistanı's welcome lines have no words of a person.
    const welcome = (await ok(call('GET', '/api/family/chat?v=2', null, kont.session), 'sohbet')).messages.find((m) => m.kind === 'assistant');
    await refused(tr(kont, welcome.id), 400, null, /çevrilemez/);
    await refused(tr(kont, 'abc'), 400, null, /Geçersiz mesaj/);
    const line = await say(lead, `Hello there ${rnd(4)}`);
    await refused(tr(vikont, line.id), 403, 'rank_required', /Aile mesaj çevirisi Kont ve üzeri rütbelerde açılır/);
    const outsider = await person('Ailesiz Kont', 3);
    await refused(tr(outsider, line.id), 404, null, /ailende yok/);
    await refused(call('POST', '/api/translate', { messageId: line.id, place: 'dm', opId: `tr-${rnd(8)}` }, kont.session), 400);
    down = true;
    try {
      await refused(tr(kont, line.id), 502, 'translate_failed');
    } finally {
      down = false;
    }
    assert.equal((await right(kont, 'RANK_FAMILY_TRANSLATION')).remainingQuota, 50, 'başarısız çeviri hak yemez');
    // Room and family translations share the day's ceiling (the bill's).
    const chars = async () => Number((await h.sql.query("SELECT coalesce(sum(chars), 0) AS n FROM translation_daily")).rows[0].n);
    const was = await chars();
    await ok(tr(kont, line.id), 'çevir');
    assert.equal(await chars(), was + line.text.length);
  });

  test('rütbe askıya alınınca çeviri durur', async () => {
    const admin = await h.account(`Çeviri Askı ${rnd(3)}`, 'admin');
    const kont = await person('Askıdaki Kont', 3);
    const lead = await person('Askı Reisi', 0);
    await familyOf(lead, [kont]);
    const line = await say(lead, `Suspended reader ${rnd(4)}`);
    await ok(call('POST', '/api/admin/ranks/suspend', { userId: kont.user.id, reason: 'İnceleme' }, admin.session), 'askıya al');
    await refused(tr(kont, line.id), 403, 'rank_suspended');
    await ok(call('POST', '/api/admin/ranks/unsuspend', { userId: kont.user.id, reason: 'Bitti' }, admin.session), 'kaldır');
    await ok(tr(kont, line.id), 'yeniden');
  });
});
