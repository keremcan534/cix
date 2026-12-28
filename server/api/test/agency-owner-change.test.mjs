// Sahibini değiştir (owners, 14 Dec 2026) against a real Postgres: the centre links an agency to another account (its
// owner deleted theirs and opened a new one). The agency keeps its code, streamers and history; its room moves to the
// new account (opened again if it closed with the old one) and the old owner keeps no rank in it; the old owner's
// unpaid commission is zeroed when asked; the agency's own assistant may become its owner and stops being one (owners,
// 28 Dec 2026); every refusal changes nothing.
import { describe, test } from 'node:test';
import assert from 'node:assert/strict';

import { rnd, startApi } from './harness.mjs';

const h = startApi({ AGENCY_JOBS: '0' });
const { call, signUp } = h;
const q = async (sql, vals = []) => (await h.sql.query(sql, vals)).rows;
const ok = async (p, what) => {
  const [st, j] = await p;
  assert.equal(st, 200, `${what}: ${j.error}`);
  return j;
};
const noOf = async (id) => (await q('SELECT public_no::text AS no FROM users WHERE id = $1', [id]))[0].no;
const unpaid = async (agencyId) => Number((await q('SELECT coalesce(sum(amount), 0) AS s FROM agency_ledger WHERE agency_id = $1 AND payout_id IS NULL', [agencyId]))[0].s);

async function admin(name = 'Merkez') {
  const a = await signUp(name);
  await q("UPDATE users SET role = 'admin' WHERE id = $1", [a.user.id]);
  return a;
}

/** Agency B with owner A, A's room linked, one streamer; returns everything. */
async function setup(boss) {
  const ownerA = await signUp('Sahip A');
  const room = (await ok(call('POST', '/api/rooms', { title: 'Ajans Odası' }, ownerA.session), 'oda')).room;
  const agency = (await ok(call('POST', '/api/admin/agency/create', { name: `Ajans B ${rnd(4)}`, owner: ownerA.user.id, roomNo: await noOf(ownerA.user.id) }, boss.session), 'ajans')).agency;
  const streamer = await signUp('Yayıncı');
  await q("UPDATE users SET gender = 'Kadın' WHERE id = $1", [streamer.user.id]);
  await ok(call('POST', '/api/admin/agency/assign', { streamer: streamer.user.id, agencyId: agency.id, reason: 'Test bağlantısı' }, boss.session), 'yayıncı');
  return { ownerA, room, agency, streamer };
}

describe('Ajans sahibini değiştirme', () => {
  test('silinen sahibin ajansı yeni hesaba geçer: oda, rütbe, bakiye sıfırlama, denetim', async () => {
    const boss = await admin();
    const { ownerA, room, agency, streamer } = await setup(boss);
    const code = (await q('SELECT code FROM agencies WHERE id = $1', [agency.id]))[0].code;
    // A Yönetici row for A's helper stays; one for the new account goes (the owner outranks it).
    const helper = await signUp('Yardımcı');
    const ownerNew = await signUp('Yeni Sahip');
    await q('INSERT INTO room_admins (room_id, user_id) VALUES ($1, $2), ($1, $3)', [room.id, helper.user.id, ownerNew.user.id]);

    // Money: a closed period's commission (payable) and this period's (still calculating).
    await q(
      "INSERT INTO agency_ledger (agency_id, kind, amount, ref, period, note) VALUES ($1, 'adjustment', 12.5, 't:eski', '2020-01', 'eski dönem'), ($1, 'adjustment', 3.25, 't:acik', '2099-01', 'açık dönem')",
      [agency.id],
    );
    await q("INSERT INTO agency_periods (period) VALUES ('2020-01') ON CONFLICT DO NOTHING");

    // A deletes the account: the room closes with it (social.mjs eraseAccount).
    await q('UPDATE users SET deleted_at = now() WHERE id = $1', [ownerA.user.id]);
    await q('UPDATE rooms SET closed_at = now() WHERE owner = $1 AND closed_at IS NULL', [ownerA.user.id]);

    const r = await ok(
      call('POST', '/api/admin/agency/owner', { id: agency.id, ownerNo: await noOf(ownerNew.user.id), note: 'Sahip hesabını yanlışlıkla sildi' }, boss.session),
      'sahip değişir',
    );
    assert.equal(r.owner.id, ownerNew.user.id);
    assert.equal(r.room.id, room.id);
    assert.equal(r.room.reopened, true);
    assert.equal(r.zeroed, 15.75);

    const a = (await q('SELECT owner_id, code, status, room_id FROM agencies WHERE id = $1', [agency.id]))[0];
    assert.deepEqual(a, { owner_id: ownerNew.user.id, code, status: 'approved', room_id: room.id }, 'kod, durum ve oda aynı');
    assert.equal((await q('SELECT count(*)::int AS n FROM agency_streamers WHERE agency_id = $1 AND streamer_id = $2 AND ended_at IS NULL', [agency.id, streamer.user.id]))[0].n, 1, 'yayıncı yerinde');

    const rm = (await q('SELECT owner, closed_at FROM rooms WHERE id = $1', [room.id]))[0];
    assert.equal(rm.owner, ownerNew.user.id);
    assert.equal(rm.closed_at, null, 'oda yeniden açık');
    const admins = (await q('SELECT user_id FROM room_admins WHERE room_id = $1', [room.id])).map((x) => x.user_id);
    assert.deepEqual(admins, [helper.user.id], 'yeni sahip Yönetici satırında değil, yardımcı yerinde');
    // The room's ID is now the new owner's: the room opens by it, and the new owner is its owner in the app.
    const looked = await ok(call('GET', `/api/lookup?no=${await noOf(ownerNew.user.id)}`, null, streamer.session), 'oda araması');
    assert.equal(looked.room.id, room.id);

    // Zeroed bucket by bucket: nothing payable, nothing calculating, history kept.
    assert.equal(await unpaid(agency.id), 0);
    const zero = await q("SELECT amount::float AS amount, period, note FROM agency_ledger WHERE agency_id = $1 AND ref LIKE 'sahip:%' ORDER BY period", [agency.id]);
    assert.deepEqual(zero, [
      { amount: -12.5, period: '2020-01', note: 'Eski sahip hesabı silindi' },
      { amount: -3.25, period: '2099-01', note: 'Eski sahip hesabı silindi' },
    ]);

    // The new owner runs the agency; the list shows the owner's ID.
    const listed = (await ok(call('GET', '/api/admin/agency/list', null, boss.session), 'liste')).agencies.find((x) => x.id === agency.id);
    assert.equal(listed.owner.id, ownerNew.user.id);
    assert.equal(listed.owner.no, await noOf(ownerNew.user.id));
    assert.equal(listed.owner.deleted, false);

    const au = await q("SELECT actor_id, before, after, reason FROM agency_audit WHERE action = 'agency.owner' AND target_id = $1", [agency.id]);
    assert.equal(au.length, 1);
    assert.equal(au[0].before.owner.id, ownerA.user.id);
    assert.equal(au[0].before.owner.deleted, true);
    assert.equal(au[0].after.owner.id, ownerNew.user.id);
    assert.equal(au[0].after.zeroed, 15.75);
    assert.equal(au[0].reason, 'Sahip hesabını yanlışlıkla sildi');
    const ev = await q("SELECT actor, target, detail FROM audit_events WHERE action = 'agency.owner_change'");
    assert.equal(ev.length, 1);
    assert.equal(ev[0].actor, boss.user.id);
    assert.equal(ev[0].target, ownerNew.user.id);
    assert.equal((await q("SELECT count(*)::int AS n FROM agency_notices WHERE agency_id = $1 AND kind = 'owner'", [agency.id]))[0].n, 1);
  });

  test('bakiye sıfırlama kapalıyken defter değişmez; açık oda olduğu gibi devredilir', async () => {
    const boss = await admin('Merkez İki');
    const { ownerA, room, agency } = await setup(boss);
    await q("INSERT INTO agency_ledger (agency_id, kind, amount, ref, period, note) VALUES ($1, 'adjustment', 7, 't:x', '2099-01', 'açık dönem')", [agency.id]);
    const ownerNew = await signUp('Yeni Sahip İki');
    const r = await ok(
      call('POST', '/api/admin/agency/owner', { id: agency.id, ownerNo: await noOf(ownerNew.user.id), note: 'Devir', resetBalance: false }, boss.session),
      'sahip değişir',
    );
    assert.equal(r.zeroed, 0);
    assert.equal(r.room.reopened, false);
    assert.equal(await unpaid(agency.id), 7);
    assert.equal((await q('SELECT owner FROM rooms WHERE id = $1', [room.id]))[0].owner, ownerNew.user.id);
    // The old owner (a live account here) has no rank in the room and no open room left.
    assert.equal((await q('SELECT count(*)::int AS n FROM rooms WHERE owner = $1 AND closed_at IS NULL', [ownerA.user.id]))[0].n, 0);
    const [st] = await call('POST', '/api/rooms/update', { room: room.id, title: 'Eski sahip deniyor' }, ownerA.session);
    assert.notEqual(st, 200, 'eski sahip odayı yönetemez');
  });

  // Owners, 28 Dec 2026: an agency was handed to its own assistant; the change was refused and nobody saw why.
  test('ajansın kendi asistanı sahibi olur: asistanlığı biter, açık çıkarma isteği kapanır, Ben’de Ajans merkezi çıkar', async () => {
    const boss = await admin('Merkez Dört');
    const { ownerA, agency } = await setup(boss);
    const asst = await signUp('Asistan Devralan');
    const id = (await q('INSERT INTO agency_assistants (agency_id, user_id, code, accepted_at, outside) VALUES ($1, $2, $3, now(), true) RETURNING id', [agency.id, asst.user.id, `AS${rnd(3)}`]))[0].id;
    await q('INSERT INTO agency_assistant_removals (assistant_id, agency_id, user_id, asked_by) VALUES ($1, $2, $3, $4)', [id, agency.id, asst.user.id, ownerA.user.id]);
    const before = await ok(call('GET', '/api/agency/me', null, asst.session), 'asistanken');
    assert.equal(before.assistant.active, true);

    const r = await ok(call('POST', '/api/admin/agency/owner', { id: agency.id, ownerNo: await noOf(asst.user.id), note: 'Asistanına devredildi' }, boss.session), 'sahip değişir');
    assert.equal(r.owner.id, asst.user.id);
    assert.equal(r.assistantEnded, true);

    const row = (await q('SELECT ended_at IS NOT NULL AS ended, ended_by, end_reason FROM agency_assistants WHERE id = $1', [id]))[0];
    assert.deepEqual(row, { ended: true, ended_by: boss.user.id, end_reason: 'center' });
    assert.equal((await q('SELECT status FROM agency_assistant_removals WHERE assistant_id = $1', [id]))[0].status, 'closed');
    const au = await q("SELECT after FROM agency_audit WHERE action = 'agency.owner' AND target_id = $1", [agency.id]);
    assert.equal(au[0].after.assistantEnded, true);

    // What Ben reads: the agency is theirs, no open assistantship.
    const me = await ok(call('GET', '/api/agency/me', null, asst.session), 'sahipken');
    assert.ok(me.assistant?.active !== true, 'asistanlık kapalı');
    assert.ok(me.agencies.some((x) => x.id === agency.id && x.viewer === 'owner'), 'ajansın sahibi');
    // They are told once.
    assert.equal((await q("SELECT count(*)::int AS n FROM team_notices WHERE target = $1 AND ref = $2 AND removed_at IS NULL", [asst.user.id, `asistan:${id}:sahip`]))[0].n, 1);
  });

  test('yanıtlanmamış asistanlık teklifi de devirde düşer', async () => {
    const boss = await admin('Merkez Beş');
    const { agency } = await setup(boss);
    const asked = await signUp('Teklif Bekleyen');
    const id = (await q('INSERT INTO agency_assistants (agency_id, user_id, code, outside) VALUES ($1, $2, $3, true) RETURNING id', [agency.id, asked.user.id, `AS${rnd(3)}`]))[0].id;
    await ok(call('POST', '/api/admin/agency/owner', { id: agency.id, ownerNo: await noOf(asked.user.id), note: 'Devir' }, boss.session), 'sahip değişir');
    assert.equal((await q('SELECT ended_at IS NOT NULL AS ended FROM agency_assistants WHERE id = $1', [id]))[0].ended, true);
    const [st] = await call('POST', '/api/agency/assistants/offer/answer', { assistantId: Number(id), answer: 'accept' }, asked.session);
    assert.notEqual(st, 200, 'eski teklif artık kabul edilemez');
  });

  test('ret durumları: hiçbiri bir şey değiştirmez', async () => {
    const boss = await admin('Merkez Üç');
    const { ownerA, agency, streamer } = await setup(boss);
    const change = (body, s = boss.session) => call('POST', '/api/admin/agency/owner', { id: agency.id, note: 'Deneme notu', ...body }, s);
    const refuse = async (body, status, re, s) => {
      const [st, j] = await change(body, s);
      assert.equal(st, status, `${JSON.stringify(body)}: ${j.error}`);
      if (re) assert.match(j.error, re);
      assert.equal((await q('SELECT owner_id FROM agencies WHERE id = $1', [agency.id]))[0].owner_id, ownerA.user.id);
    };
    const fresh = await signUp('Temiz Hesap');
    const freshNo = await noOf(fresh.user.id);

    // Permission: agencies.manage, and agencies.ledger for the reset.
    const viewer = await signUp('İzleyen');
    await refuse({ ownerNo: freshNo }, 403, null, viewer.session);
    // Note required.
    await refuse({ ownerNo: freshNo, note: '' }, 400, /Gerekçe/);
    // Unknown, deleted, same owner.
    await refuse({ ownerNo: '99999999' }, 404, /hesap yok/);
    const gone = await signUp('Silinmiş');
    const goneNo = await noOf(gone.user.id);
    await q('UPDATE users SET deleted_at = now() WHERE id = $1', [gone.user.id]);
    await refuse({ ownerNo: goneNo }, 404, /hesap yok/);
    await refuse({ ownerNo: await noOf(ownerA.user.id) }, 400, /zaten ajansın sahibi/);
    // Owner of another open agency.
    const other = await signUp('Başka Sahip');
    await ok(call('POST', '/api/admin/agency/create', { name: `Başka ${rnd(4)}`, owner: other.user.id }, boss.session), 'başka ajans');
    await refuse({ ownerNo: await noOf(other.user.id) }, 409, /ajansının sahibi/);
    // A streamer now (here or anywhere).
    await refuse({ ownerNo: await noOf(streamer.user.id) }, 409, /yayıncı/);
    // Another agency's assistant now: stays one, there.
    const asst = await signUp('Asistan');
    const elsewhere = (await q('SELECT id FROM agencies WHERE owner_id = $1', [other.user.id]))[0].id;
    await q("INSERT INTO agency_assistants (agency_id, user_id, code, accepted_at) VALUES ($1, $2, $3, now())", [elsewhere, asst.user.id, `AS${rnd(3)}`]);
    await refuse({ ownerNo: await noOf(asst.user.id) }, 409, /Başka .* ajansında asistan/);
    assert.equal((await q('SELECT count(*)::int AS n FROM agency_assistants WHERE user_id = $1 AND ended_at IS NULL', [asst.user.id]))[0].n, 1);
    // The new account has another open room: the agency's room can't move to it.
    const roomy = await signUp('Odalı');
    await ok(call('POST', '/api/rooms', { title: 'Kendi Odası' }, roomy.session), 'kendi odası');
    await refuse({ ownerNo: await noOf(roomy.user.id) }, 409, /açık bir odası var/);
    // A payout waiting (it goes to the owner).
    await q("INSERT INTO agency_payouts (agency_id, amount, usd, currency, requested_by, ref) VALUES ($1, 1, 0.01, 'USD', $2, $3)", [agency.id, ownerA.user.id, `p-${rnd(6)}`]).catch(async (e) => {
      throw new Error(`payout test row: ${e.message}`);
    });
    await refuse({ ownerNo: freshNo }, 409, /bekleyen bir ödeme/);
    await q("UPDATE agency_payouts SET status = 'cancelled' WHERE agency_id = $1", [agency.id]);
    // Closed agency.
    await ok(call('POST', '/api/admin/agency/status', { id: agency.id, status: 'closed', reason: 'Kapanış denemesi' }, boss.session), 'kapat');
    await refuse({ ownerNo: freshNo }, 409, /Kapalı/);
    assert.equal((await q("SELECT count(*)::int AS n FROM agency_audit WHERE action = 'agency.owner' AND target_id = $1", [agency.id]))[0].n, 0);
  });
});
