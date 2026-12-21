// Aile sıralaması (owners, 21 Dec 2026): with Aile rekabeti off the Aileler list goes by the week's points, counted
// each minute (family-admin.mjs, family_stats.points, migration 312), not by the coins: a member active this week
// (a gift or a family chat message) brings family_rank_active_pts, a point per family_rank_gift_coins coins up to
// family_rank_gift_cap, a point per family_rank_chat_per messages up to family_rank_chat_cap. One big sender no
// longer carries a family past one whose members are all there.
import { describe, test } from 'node:test';
import assert from 'node:assert/strict';

import { rnd, startApi } from './harness.mjs';

const h = startApi({ AUTO_MUTE_REFUSALS: '0' });
const { call, signUp } = h;
const ok = async (p, what) => {
  const [st, j] = await p;
  assert.equal(st, 200, `${what}: ${j.error}`);
  return j;
};
let staff = null;
async function recount(done, what) {
  staff ??= await h.account('Sıralama Yöneticisi', 'admin');
  for (let i = 0; i < 40; i++) {
    await ok(call('POST', '/api/admin/families/recount', {}, staff.session), 'sayım');
    if (await done()) return;
    await new Promise((r) => setTimeout(r, 150));
  }
  assert.fail(`sayım olmadı: ${what}`);
}
const TAG = `Puan${rnd(3)}`;
async function family(name, lead) {
  await h.credit(lead.user.id, 10_000);
  return (await ok(call('POST', '/api/families', { name: `${TAG} ${name}`, ref: rnd(6), price: 5000, access: 'open' }, lead.session), 'kur')).family;
}
const gift = (s, to, giftId) => ok(call('POST', '/api/gifts/send', { to: to.user.id, giftId, count: 1, ref: rnd(6) }, s.session), `hediye ${giftId}`);
const say = (s, text) => ok(call('POST', '/api/family/chat', { text }, s.session), 'mesaj');
const list = async (s) => (await ok(call('GET', `/api/families?q=${encodeURIComponent(TAG)}&tab=weekly`, null, s.session), 'liste')).families;

describe('Aile sıralaması: haftanın puanı', () => {
  test('tek büyük gönderen aileyi taşımaz; aktif üyeler, hediye ve sohbet üye başı sınırla sayılır; ayarlar panelden', async () => {
    await h.setLive({ family_found_min_level: 0, family_found_min_days: 0, family_rejoin_hours: 0 });
    const out = await signUp('Puan Alıcı');
    // One big sender: a 19.999-coin gift is 79 points of gifts, capped at 20, and 10 for being active: 30.
    const big = await signUp('Büyük Atıcı');
    const solo = await family('Tek Atıcı', big);
    await h.credit(big.user.id, 20_000);
    await gift(big, out, 'h19');
    // Four members there all week: each a 200-coin gift (no gift point yet) and six messages (one chat point), 11
    // each: 44. A too short message and a deleted one don't count.
    const lead = await signUp('Canlı Reis');
    const alive = await family('Canlı Aile', lead);
    const members = [lead];
    for (const n of [1, 2, 3]) {
      const m = await signUp(`Canlı Üye ${n}`);
      await ok(call('POST', '/api/family/join', { id: alive.id }, m.session), 'katıl');
      members.push(m);
    }
    for (const m of members) {
      await h.credit(m.user.id, 1_000);
      await gift(m, out, 'g4');
      for (let i = 0; i < 6; i++) await say(m, `merhaba ${i}`);
    }
    await say(lead, 'ok');
    const gone = (await say(lead, 'silinecek mesaj')).message.id;
    await ok(call('POST', '/api/family/chat/delete', { id: gone }, lead.session), 'sil');

    const points = async () => Object.fromEntries((await list(lead)).map((f) => [f.id, [f.points, f.weekly]]));
    await recount(async () => (await points())[alive.id]?.[0] === 44, 'canlı aile 44');
    assert.deepEqual(await points(), { [alive.id]: [44, 800], [solo.id]: [30, 19_999] });
    assert.deepEqual((await list(lead)).map((f) => f.id), [alive.id, solo.id], 'puanı çok olan önde, jetonu çok olan değil');
    // The family's own page says its place by points too.
    assert.equal((await ok(call('GET', '/api/family/overview', null, lead.session), 'özet')).rank, 1);

    // The panel raises the gift cap: the big sender's 79 gift points count, the solo family leads.
    await h.setLive({ family_rank_gift_cap: 100 });
    await recount(async () => (await points())[solo.id]?.[0] === 89, 'tek atıcı 89');
    assert.deepEqual((await list(lead)).map((f) => f.id), [solo.id, alive.id]);
    await h.setLive({ family_rank_gift_cap: 20 });
  });
});
