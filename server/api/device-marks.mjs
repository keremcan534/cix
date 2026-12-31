// Sıfırlanan telefon (owners, 30 Dec 2026; docs/BANLI_TELEFON.md, migration 346): a device ban holds after a factory
// reset. The reset gives the phone new ids (sanctions.mjs registerDevice then makes a new row for it), so the new row is
// matched to the banned one by what a reset doesn't touch:
//
// 1. The platform's own mark (Canlı ayarlar › Cihaz güvenliği): iPhone, Apple DeviceCheck (ios_mark_on, with
//    DEVICECHECK_KEY_B64); Android, Play Integrity device recall (android_mark_on, once Google approved it). It is written
//    when a banned phone shows itself, on Android also at the moment of the ban with the phone's last token (14 days),
//    and wiped once the ban is over. A mark says only "banned once", never which phone. Which ban it was comes from our
//    rows: the marked phones of the same platform and model that have not been seen since this one appeared.
//       all of them still banned      → it is one of them: refused with the ban that ends first
//       some of them no longer banned → can't be told apart: let in, staff are warned (Kaçak şüphesi)
//       none of them still banned     → the ban is over: the mark is wiped
//       none known                    → let in, the row is flagged for staff
// 2. The DRM id (Android), for phones without a mark. Some phones share one, so it warns staff (drm_alert_on) and refuses
//    only while the owners switched that on (drm_block_on). An id two phones in use at the same time gave is ignored.
//
// Apple, Google or a token missing or failing never keeps anyone out: the phone is asked about at its next sign-in.
import crypto from 'node:crypto';

import { LIVE_SANCTION, db, env, liveBan } from './core.mjs';
import { decodedOf, freshFor, noteRefusal, writeRecall } from './device-env.mjs';
import { androidMarkOn, iosMarkOn } from './features.mjs';
import { live } from './live-settings.mjs';
// sanctions.mjs imports this module too; audit is only called at run time.
import { audit } from './sanctions.mjs';

// --- Apple DeviceCheck -----------------------------------------------------------------------------------------
/** Apple's address; an override is for the tests only and honoured just for a local stand-in. */
const APPLE = (/^http:\/\/(127\.0\.0\.1|localhost)(:\d+)?(\/|$)/.test(env.DEVICECHECK_URL ?? '') ? env.DEVICECHECK_URL : 'https://api.devicecheck.apple.com').replace(/\/$/, '');
const APPLE_KEY = (() => {
  if (!env.DEVICECHECK_KEY_B64) return null;
  try {
    return crypto.createPrivateKey(Buffer.from(env.DEVICECHECK_KEY_B64, 'base64').toString('utf8'));
  } catch {
    console.error('DEVICECHECK_KEY_B64 is not an Apple .p8 key: banned iPhones are not marked');
    return null;
  }
})();
let jwt = null;
function appleBearer() {
  const now = Math.floor(Date.now() / 1000);
  if (jwt && jwt.at > now - 15 * 60) return jwt.token;
  const part = (o) => Buffer.from(JSON.stringify(o)).toString('base64url');
  const unsigned = `${part({ alg: 'ES256', kid: String(env.DEVICECHECK_KEY_ID) })}.${part({ iss: String(env.APNS_TEAM_ID), iat: now })}`;
  jwt = { at: now, token: `${unsigned}.${crypto.sign('sha256', Buffer.from(unsigned), { key: APPLE_KEY, dsaEncoding: 'ieee-p1363' }).toString('base64url')}` };
  return jwt.token;
}
async function apple(path, token, more = {}) {
  const r = await fetch(`${APPLE}/v1/${path}`, {
    method: 'POST',
    headers: { authorization: `Bearer ${appleBearer()}`, 'content-type': 'application/json' },
    body: JSON.stringify({ device_token: token, transaction_id: crypto.randomUUID(), timestamp: Date.now(), ...more }),
    signal: AbortSignal.timeout(5_000),
  });
  const body = await r.text();
  if (!r.ok) throw new Error(`devicecheck ${path} ${r.status}`);
  return body;
}

/** How this request's phone can be asked about its mark: { read, write }, or null (switched off, no token, older app). */
function serviceFor(platform, b) {
  if (platform === 'ios') {
    const t = b?.markToken;
    if (!iosMarkOn() || !APPLE_KEY || typeof t !== 'string' || !/^[A-Za-z0-9+/=]{20,10000}$/.test(t)) return null;
    return {
      // A phone nothing was ever written for answers 200 with a sentence instead of JSON.
      read: async () => {
        const s = await apple('query_two_bits', t);
        return s.trimStart().startsWith('{') ? JSON.parse(s).bit0 === true : false;
      },
      write: (on) => apple('update_two_bits', t, { bit0: on, bit1: false }),
    };
  }
  if (platform === 'android' && androidMarkOn() && typeof b?.integrity?.token === 'string') {
    return {
      token: b.integrity.token,
      // null: Google can't tell this phone (no Play licence, an old phone, a token that isn't this sign-in's).
      read: async () => {
        const p = await decodedOf(b);
        if (!freshFor(p, b)) return null;
        const v = p?.deviceRecall?.values;
        return v && typeof v === 'object' && Object.keys(v).length ? v.bitFirst === true : null;
      },
      write: (on) => writeRecall(b.integrity.token, on),
    };
  }
  return null;
}

// --- Which ban it was ------------------------------------------------------------------------------------------
/** The live device ban on the phone of row `d` (its own, or its row's from before a reset), first to end first. */
const BAN_OF = (d) => `(SELECT s.id FROM device_bans x JOIN user_sanctions s ON s.id = x.sanction_id
   WHERE x.device_registry_id IN (${d}.id, ${d}.same_as) AND s.sanction_type = 'device_ban' AND ${LIVE_SANCTION} ORDER BY s.expires_at ASC NULLS LAST LIMIT 1)`;

/** The marked rows this phone may have been, newest first. The same DRM id beats the model. */
async function markedBefore(row, ids) {
  const r = await db.query(
    `SELECT d.id, d.same_as, d.drm_hash, ${BAN_OF('d')} AS ban FROM device_registry d
      WHERE d.mark_state = 'set' AND d.platform = $1 AND d.id <> ALL($2::bigint[]) AND d.last_seen_at <= $3
        AND ((d.model = $4 AND d.model <> '') OR (d.drm_hash IS NOT NULL AND d.drm_hash = $5)) ORDER BY d.last_seen_at DESC LIMIT 200`,
    [row.platform, ids, row.first_seen_at, row.model, row.drm_hash],
  );
  const drm = r.rows.filter((x) => row.drm_hash && x.drm_hash === row.drm_hash);
  return drm.length ? drm : r.rows;
}

/**
 * The rows with this phone's DRM id that it may have been before a reset: same model, last seen before it appeared. None
 * when two rows with the id were in use at the same time: then different phones share it and it proves nothing.
 */
async function drmBefore(row) {
  if (!row.drm_hash) return [];
  const r = await db.query(
    `SELECT id, same_as, model, first_seen_at, last_seen_at, ${BAN_OF('d')} AS ban FROM device_registry d
      WHERE d.platform = 'android' AND d.drm_hash = $1 ORDER BY d.first_seen_at, d.id LIMIT 21`,
    [row.drm_hash],
  );
  if (r.rowCount > 20) return [];
  for (let i = 1; i < r.rowCount; i++) if (r.rows.slice(0, i).some((x) => x.last_seen_at > r.rows[i].first_seen_at)) return [];
  return r.rows.filter((x) => String(x.id) !== String(row.id) && x.model === row.model && x.last_seen_at <= row.first_seen_at);
}

const endOf = async (id) => (await db.query('SELECT expires_at FROM user_sanctions WHERE id = $1', [id])).rows[0]?.expires_at ?? null;
/** Of several bans the one that ends first: if it is the wrong one, it costs the person the least. */
async function mildest(rows) {
  const all = await Promise.all(rows.map(async (x) => ({ ...x, end: await endOf(x.ban) })));
  return all.sort((a, b) => (a.end?.getTime() ?? Infinity) - (b.end?.getTime() ?? Infinity))[0];
}
/** From now on this row is the phone `was` was; the mark goes with it. */
async function comeBack(row, was, how) {
  const root = was.same_as ?? was.id;
  await db.query("UPDATE device_registry SET same_as = $2, risk_status = 'evasion_suspect', risk_note = left($3 || ' · ' || risk_note, 300) WHERE id = $1", [row.id, root, `sıfırlanmış banlı telefon (#${root})`]);
  await db.query("UPDATE device_registry SET mark_state = 'moved' WHERE id = $1 AND mark_state = 'set'", [was.id]);
  await audit(db, { action: 'device_returned', device: row.id, sanction: was.ban, result: 'blocked', detail: { was: Number(root), how } });
  row.same_as = root;
  return Number(root);
}

/**
 * Completes `dev` (registerDevice) with `banIds`: every row whose device ban holds on this phone. Reads and writes the
 * mark on the way. Never throws: a phone that can't be asked about is judged by its own ids, as before.
 */
export async function knowPhone(dev, b) {
  dev.banIds = [...dev.matched];
  let ban = null;
  try {
    const row = (await db.query('SELECT * FROM device_registry WHERE id = $1', [dev.id])).rows[0];
    const old = await db.query('SELECT DISTINCT same_as FROM device_registry WHERE id = ANY($1::bigint[]) AND same_as IS NOT NULL', [dev.matched]);
    dev.banIds.push(...old.rows.map((x) => Number(x.same_as)));
    const s = live();
    ban = await liveBan(db, null, dev.banIds);
    if (!ban && !row.same_as && Number(s.drmBlockOn) === 1) {
      const banned = (await drmBefore(row)).filter((x) => x.ban);
      if (banned.length) {
        dev.banIds.push(await comeBack(row, await mildest(banned), 'drm'));
        ban = await liveBan(db, null, dev.banIds);
      }
    }
    const svc = serviceFor(row.platform, b);
    if (svc) ban = await readMark(dev, row, svc, ban);
  } catch (e) {
    console.error('device mark', dev.id, e.message);
  }
  // The ban is on the row from before the reset (auth.mjs, sanctions.mjs: the appeal and the staff's count).
  dev.returned = !!ban && !dev.matched.includes(Number(ban.device_registry_id));
  return dev;
}

async function readMark(dev, row, svc, ban) {
  const first = !row.mark_read_at;
  const known = row.mark_state === 'set';
  // Nothing to find out or change: only Google's token is renewed, for a ban that may come later.
  if (!first && !!ban === known && !svc.token) return ban;
  const on = await svc.read();
  if (on === null) return ban;
  if (svc.token) await saveToken(row.id, svc.token);
  let wipe = known || !!row.same_as;
  if (!ban && on && !wipe) {
    const was = await markedBefore(row, dev.banIds);
    const banned = was.filter((x) => x.ban);
    if (banned.length && banned.length === was.length) {
      dev.banIds.push(await comeBack(row, await mildest(banned), 'mark'));
      ban = await liveBan(db, null, dev.banIds);
    } else if (banned.length) dev.suspect = { sanction: banned[0].ban, why: 'mark' };
    else if (was.length) {
      wipe = true;
      // One ended ban, one phone: it is this one. With more, which of them came back stays open and they keep their mark.
      if (was.length === 1) await db.query('UPDATE device_registry SET mark_state = NULL WHERE id = $1', [was[0].id]);
    } else if (first) {
      await db.query("UPDATE device_registry SET risk_status = 'evasion_suspect', risk_note = left('eski bir cihaz banının işareti var · ' || risk_note, 300) WHERE id = $1", [row.id]);
      await audit(db, { action: 'device_mark_unknown', device: row.id });
    }
  }
  if (ban && !on) await svc.write(true);
  else if (!ban && on && wipe) await svc.write(false);
  await db.query('UPDATE device_registry SET mark_state = $2, mark_read_at = coalesce(mark_read_at, now()) WHERE id = $1', [row.id, ban ? 'set' : null]);
  return ban;
}

// --- Google's token, kept for a ban that comes later -----------------------------------------------------------
const TOKEN_DAYS = 13;
async function saveToken(id, token) {
  await db.query('INSERT INTO device_mark_tokens (device_id, token) VALUES ($1, $2) ON CONFLICT (device_id) DO UPDATE SET token = excluded.token, at = now()', [id, token]);
  await db.query('DELETE FROM device_mark_tokens WHERE at < now() - make_interval(days => $1)', [TOKEN_DAYS]);
}

/**
 * A device ban started or ended: the phone's mark follows at once where Google's kept token allows it. Otherwise the
 * phone's next sign-in or start does it (knowPhone). Never fails the sanction.
 */
export async function markAfter(deviceId) {
  if (!androidMarkOn()) return;
  const r = await db.query(
    `SELECT d.id, d.mark_state, t.token, ${BAN_OF('d')} AS ban FROM device_registry d JOIN device_mark_tokens t ON t.device_id = d.id
      WHERE (d.id = $1 OR d.same_as = $1) AND d.mark_state IS DISTINCT FROM 'moved' AND t.at > now() - make_interval(days => $2)`,
    [deviceId, TOKEN_DAYS],
  );
  for (const x of r.rows) {
    if (!!x.ban === (x.mark_state === 'set')) continue;
    try {
      await writeRecall(x.token, !!x.ban);
      await db.query('UPDATE device_registry SET mark_state = $2 WHERE id = $1', [x.id, x.ban ? 'set' : null]);
    } catch (e) {
      console.error('device mark', x.id, e.message);
    }
  }
}

// --- What staff see --------------------------------------------------------------------------------------------
/** A reset phone turned away: counted with the other refused sign-ins, and the account tied to the banned phone. */
export async function noteReturned(dev, uid, route, ban) {
  if (!dev?.returned) return;
  if (uid) await db.query('INSERT INTO device_accounts (device_id, user_id) VALUES ($1, $2) ON CONFLICT (device_id, user_id) DO UPDATE SET last_seen_at = now()', [ban.device_registry_id, uid]);
  await noteRefusal(dev, uid, 'returned', '', route);
}

/** Kaçak şüphesi for an account whose phone may be a punished person's, by the mark or the DRM id. Staff decide. */
export async function warnOldPhone(dev, uid) {
  const add = (sanction, why) =>
    db.query(
      `INSERT INTO evasion_alerts (device_id, user_id, sanctioned_user, sanction_id, why)
       SELECT $1, $2, s.user_id, s.id, $4 FROM user_sanctions s WHERE s.id = $3 AND s.user_id <> $2 ON CONFLICT (user_id, sanctioned_user) DO NOTHING`,
      [dev.id, uid, sanction, why],
    );
  if (dev.suspect) await add(dev.suspect.sanction, dev.suspect.why);
  if (Number(live().drmAlertOn) !== 1) return;
  const row = (await db.query('SELECT * FROM device_registry WHERE id = $1 AND drm_hash IS NOT NULL', [dev.id])).rows[0];
  if (!row) return;
  const was = await drmBefore(row);
  if (!was.length) return;
  for (const x of was.filter((y) => y.ban)) await add(x.ban, 'drm');
  const r = await db.query(
    `SELECT DISTINCT ON (s.user_id) s.id FROM device_accounts a JOIN user_sanctions s ON s.user_id = a.user_id
      WHERE a.device_id = ANY($1::bigint[]) AND s.scope IN ('account', 'global') AND ${LIVE_SANCTION} ORDER BY s.user_id, s.id DESC`,
    [was.map((x) => x.id)],
  );
  for (const x of r.rows) await add(x.id, 'drm');
}
