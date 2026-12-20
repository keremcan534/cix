// The ban check every signed-in request makes (core.mjs liveBan, through auth()): the same answer as the single query
// it replaced, and a cost that doesn't grow with the sanction history. user_sanctions only grows (nothing is deleted,
// an ended mute keeps status 'active') and almost every session carries its device, so one OR across the account and
// the device join read every sanction row on every call (audit, Dec 2026).
import { before, describe, test } from 'node:test';
import assert from 'node:assert/strict';

import { LIVE_SANCTION, SANCTION_SELECT, liveBan } from '../core.mjs';
import { startApi } from './harness.mjs';

const h = startApi();

/** The query liveBan ran until Dec 2026: the answer the new one must give. */
const OLD = `${SANCTION_SELECT}
  WHERE ${LIVE_SANCTION} AND ((s.sanction_type = 'account_ban' AND s.user_id = $1) OR (s.sanction_type = 'device_ban' AND d.device_registry_id = ANY($2::bigint[])))
  ORDER BY s.is_permanent DESC, s.expires_at DESC NULLS FIRST, s.id DESC LIMIT 1`;
const oldBan = async (uid, devices) => (await h.sql.query(OLD, [uid, devices])).rows[0] ?? null;

const one = async (text, values) => (await h.sql.query(text, values)).rows[0];
const user = async (name) => (await one('INSERT INTO users (name) VALUES ($1) RETURNING id', [name])).id;
const device = async () => Number((await one("INSERT INTO device_registry (platform) VALUES ('android') RETURNING id")).id);
const SCOPE = { account_ban: 'account', device_ban: 'device', mute_global_text: 'global' };

/**
 * A sanction on `uid` that started `ago` minutes ago and lasts `minutes` (null: lifetime). `device`: the device a
 * device ban is on. `status` lifted / pending / rejected for one that is not on.
 */
async function sanction(uid, type, { minutes = 60, ago = 1, status = 'active', device: dev = null } = {}) {
  const s = await one(
    `INSERT INTO user_sanctions (user_id, sanction_type, scope, reason_code, reason_description, start_at, expires_at, is_permanent, status, created_role, revoked_at)
     VALUES ($1, $2, $3, 'other', 'Deneme', now() - make_interval(mins => $4::int),
             now() - make_interval(mins => $4::int) + make_interval(mins => $5::int), $5::int IS NULL, $6, 'admin', CASE WHEN $6 = 'lifted' THEN now() END)
     RETURNING id`,
    [uid, type, SCOPE[type], ago, minutes, status],
  );
  if (type === 'account_ban') await h.sql.query('INSERT INTO account_bans (sanction_id) VALUES ($1)', [s.id]);
  if (type === 'device_ban') await h.sql.query('INSERT INTO device_bans (sanction_id, device_registry_id, related_user_id) VALUES ($1, $2, $3)', [s.id, dev, uid]);
  return Number(s.id);
}

/** liveBan's answer and the text it sent (to read its plan). */
async function check(uid, devices) {
  let text;
  const spy = { query: (t, v) => ((text = t), h.sql.query(t, v)) };
  return { row: await liveBan(spy, uid, devices), text };
}

/**
 * Pages of the database (8 kB blocks) one run of `text` touches for `uid` on `devices`, planned as Postgres plans it
 * for a fresh call (custom) and once it keeps one plan for every call (generic: the API prepares its statements).
 */
async function pagesTouched(text, uid, devices, mode) {
  const c = await h.sql.connect();
  try {
    await c.query(`SET plan_cache_mode = ${mode}`);
    await c.query(`PREPARE ban_check (uuid, bigint[]) AS ${text}`);
    const args = `${uid ? `'${uid}'::uuid` : 'NULL'}, '{${devices.join(',')}}'::bigint[]`;
    const [plan] = (await c.query(`EXPLAIN (ANALYZE, BUFFERS, FORMAT JSON) EXECUTE ban_check(${args})`)).rows[0]['QUERY PLAN'];
    return plan.Plan['Shared Hit Blocks'] + plan.Plan['Shared Read Blocks'];
  } finally {
    await c.query('DEALLOCATE ALL').catch(() => {});
    await c.query('RESET plan_cache_mode').catch(() => {});
    c.release();
  }
}

describe('Ban denetimi (her istekte)', () => {
  let ali;
  let veli;
  let phone;
  let shared;
  let spare;
  before(async () => {
    ali = await user('Ali');
    veli = await user('Veli');
    phone = await device();
    shared = await device();
    spare = await device();
  });

  test('eski sorguyla aynı cevap: hesap banı, cihaz banı, sıra, bitmiş / kaldırılmış / bekleyen', async () => {
    const cases = [];
    const compare = async (label, uid, devices) => {
      const { row } = await check(uid, devices);
      const old = await oldBan(uid, devices);
      assert.deepEqual(row, old, label);
      cases.push([label, row ? Number(row.id) : null]);
    };
    await compare('temiz hesap, temiz cihaz', ali, [phone]);
    await compare('cihazsız', ali, []);
    // Not on: ended, lifted, waiting for approval, not started yet, a mute.
    await sanction(ali, 'account_ban', { minutes: 30, ago: 60 });
    await sanction(ali, 'account_ban', { status: 'lifted' });
    await sanction(ali, 'account_ban', { status: 'pending' });
    await sanction(ali, 'account_ban', { ago: -30 });
    await sanction(ali, 'device_ban', { minutes: 30, ago: 60, device: phone });
    await sanction(ali, 'mute_global_text', { minutes: null });
    await compare('sürmeyen yaptırımlar sayılmaz', ali, [phone]);
    assert.equal((await check(ali, [phone])).row, null);

    const day = await sanction(ali, 'account_ban', { minutes: 1440 });
    await compare('hesap banı', ali, [phone]);
    await compare('hesap banı, cihazsız', ali, []);
    assert.equal(Number((await check(ali, [])).row.id), day);
    const week = await sanction(ali, 'account_ban', { minutes: 7 * 1440 });
    await compare('daha geç biten önce', ali, [phone]);
    assert.equal(Number((await check(ali, [phone])).row.id), week);
    await compare('başkasının hesap banı sayılmaz', veli, [spare]);

    // A device ban given over Veli on a phone Ali shares: it keeps Ali out on that phone too.
    const dban = await sanction(veli, 'device_ban', { minutes: 2 * 1440, device: shared });
    await compare('ortak cihazdaki cihaz banı', null, [shared]);
    await compare('birkaç cihazdan biri banlı', ali, [spare, shared]);
    const row = (await check(null, [spare, shared])).row;
    assert.equal(Number(row.id), dban);
    assert.equal(Number(row.device_registry_id), shared);
    assert.equal(row.reason_title, 'Diğer');
    const life = await sanction(veli, 'account_ban', { minutes: null });
    await compare('ömür boyu olan önce', veli, [shared]);
    assert.equal(Number((await check(veli, [shared])).row.id), life);
    const lifeDevice = await sanction(veli, 'device_ban', { minutes: null, device: spare });
    await compare('iki ömür boyu: yenisi önce', veli, [spare]);
    assert.equal(Number((await check(veli, [spare])).row.id), lifeDevice);
    await compare('kimliksiz cihazsız', null, []);
    assert.ok(cases.length >= 12);
  });

  test('geçmiş büyüdükçe denetim ağırlaşmaz: 60 bin bitmiş yaptırımda birkaç sayfa okunur', async () => {
    const people = (await h.sql.query("INSERT INTO users (name) SELECT 'Geçmiş ' || g FROM generate_series(1, 300) g RETURNING id")).rows.map((r) => r.id);
    // A year of ended mutes and ended bans, as months of moderation leave them (status stays 'active').
    await h.sql.query(
      `INSERT INTO user_sanctions (user_id, sanction_type, scope, reason_code, reason_description, start_at, expires_at, is_permanent, created_role)
       SELECT ($1::uuid[])[g % 300 + 1], 'mute_global_text', 'global', 'other', 'Deneme', now() - make_interval(days => g % 365 + 1),
              now() - make_interval(days => g % 365 + 1) + interval '30 minutes', false, 'room_admin'
         FROM generate_series(1, 60000) g`,
      [people],
    );
    for (let i = 0; i < 300; i++) await sanction(people[i], i % 2 ? 'account_ban' : 'device_ban', { minutes: 60, ago: 600, device: i % 2 ? null : await device() });
    await h.sql.query('ANALYZE user_sanctions');
    await h.sql.query('ANALYZE device_bans');

    const clean = await user('Temiz');
    const own = await device();
    const { text, row } = await check(clean, [own]);
    assert.equal(row, null);
    // About 5 pages (two index lookups), up to 26 seen on GitHub; the single OR query read about 90 here, more with every sanction given.
    for (const mode of ['force_custom_plan', 'force_generic_plan']) {
      const pages = await pagesTouched(text, clean, [own], mode);
      assert.ok(pages < 45, `${mode}: ${pages} sayfa`);
    }
    // A live ban is still found, as cheaply.
    const banned = await sanction(clean, 'device_ban', { minutes: 60, device: own });
    assert.equal(Number((await check(clean, [own])).row.id), banned);
    for (const mode of ['force_custom_plan', 'force_generic_plan']) {
      const pages = await pagesTouched(text, clean, [own], mode);
      assert.ok(pages < 45, `banlı, ${mode}: ${pages} sayfa`);
    }
  });
});
