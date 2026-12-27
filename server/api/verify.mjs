// Kimlik ve yüz doğrulaması (owners, 26 Nov 2026: "yüz doğrulamaya ihtiyacımız var"; docs/YUZ_DOGRULAMA.md).
// Two checks through Didit (didit.me; our processor, EU/Ireland), each opened by the person under its own explicit
// consent (verify-rules.mjs CONSENT; KVKK m.6 and UK GDPR art. 9: face matching is biometric data):
//   - 'id': ID document + liveness + the face against the document (a Didit KYC workflow, DIDIT_KYC_WORKFLOW). For
//     taking money out: it confirms 18 or over, the document's sex against the account's gender (the cash-out rule
//     depends on it, streamer-rule.mjs), the same document on another account, and keeps the name on the document
//     for the payout's account holder (withdraw.mjs holder_matches_id). Only someone who may take money out opens one.
//   - 'face': liveness + the face against the person's profile photo (a Didit Biometric Authentication workflow fed
//     the photo as portrait_image, DIDIT_FACE_WORKFLOW). Optional: the blue badge (profileOf verified) while that
//     photo stays (users.verified_avatar).
// Only the outcome is kept (identity_checks): never an image or a face template. The provider's copy is deleted
// KEEP_DAYS after the decision, at once when consent is withdrawn or the account is deleted (the sweep). A check that
// a rule flags (verify-rules.mjs idReasons) goes to staff (review), who decide in the panel; a staff decision is never
// overridden by the provider. Without the keys (.env) a kind is off and nothing requires it.
//
//   GET  /api/verify                               → { on, id, face, verified, idVerified, consent }
//   POST /api/verify/start { kind, consent }       → { url, check }   consent: the text's version the phone showed;
//                                                      another one is a 409 consent_changed { consent }
//   POST /api/verify/refresh { kind }              → { check, verified, idVerified }   (back from the browser)
//   POST /api/verify/withdraw { kind }             → { verified, idVerified }   consent withdrawn: our result goes,
//                                                      the provider's copy is deleted
//   POST /api/verify/webhook                       Didit → us, signed (verify-rules.mjs signatureOk); we then read
//                                                      the decision from Didit's API ourselves
//   GET  /api/admin/verify?status=&user=&kind=     → { checks, labels }                     (admin, panel)
//   GET  /api/admin/verify/unverified                    → { day, on, perUsd, totals, streamers }   the streamers whose earnings
//                                                      wait for the face check (earning-rule.mjs)
//   GET  /api/admin/verify/photos?id=                     → { photos: [{ label, src }] }   Didit's pictures, inline (audited)
//   POST /api/admin/verify/decide { id, approve, note }       → { check }   review/declined → approved/declined (audited)
//   POST /api/admin/verify/reset { user, kind, note }         → { reset }   the person must verify again (audited)
//   POST /api/admin/verify/manual { user, docName, docSex, adult, note } → { check }   the alternative without a face
//                                                      scan (KVKK): staff checked the ID themselves (audited)
//
// An older app reads none of this; it shows `verified` on its own profile (me-view.ts) and the cash-out refusal's
// sentence (code id_required) when Canlı ayarlar require the face check for money out (the ID check until 11 Dec 2026;
// the ID check stays for staff's manual record and older checks, the app no longer offers it).
import crypto from 'node:crypto';

import { HttpError, PLAN_PER_CALL, auth, clientIp, db, env, int, limit, readJson, readRaw, tx, userId } from './core.mjs';
import { crewRoleSql } from './crew-rule.mjs';
import { checkStateSql } from './earning-rule.mjs';
import { live } from './live-settings.mjs';
import { keyOf, readStored } from './media.mjs';
import { panelDetail } from './panel.mjs';
import { cashOutOf, idRequired } from './streamer-rule.mjs';
import { earnDay, earnRuleOn, womanDay } from './woman-rule.mjs';
import {
  ABANDON_HOURS,
  CONSENT,
  GENDER_CONSENT,
  DAILY_TRIES,
  KEEP_DAYS,
  KINDS,
  OPEN_MINUTES,
  PRICE_USD,
  REASON_LABEL,
  STATUS_LABEL,
  docHash,
  genderMode,
  idReasons,
  providerReady,
  readDecision,
  readGender,
  selfieOf,
  signatureOk,
  stateOf,
  wantedGender,
} from './verify-rules.mjs';

/** The consent texts as they stand: the face check's is the gender check's while that is on (genderMode). */
const consents = () => (genderMode(env) ? { ...CONSENT, face: GENDER_CONSENT } : CONSENT);

const API = () => String(env.DIDIT_API_URL ?? 'https://verification.didit.me').replace(/\/+$/, '');
/** Where the provider's page sends the person when done: the app's screen (expo-router), by its own scheme. */
const CALLBACK = () => env.VERIFY_CALLBACK ?? 'similarclub://kimlik-dogrulama';
/** The key of the duplicate-document mark (verify-rules.mjs docHash). */
const HASH_KEY = () => env.VERIFY_HASH_KEY || env.DIDIT_WEBHOOK_SECRET || '';
const PORTRAIT_BYTES = 2 * 1024 * 1024;
/**
 * The person as the provider knows them: a stable mark made from the account's id with our key, never the id. Stable,
 * so the provider's duplicate-face search tells two accounts apart from one person trying twice.
 */
const vendorOf = (uid) => `u-${crypto.createHmac('sha256', HASH_KEY() || 'similar-verify').update(String(uid)).digest('hex').slice(0, 32)}`;
const err = (status, message, code, extra = {}) => Object.assign(new HttpError(status, message), { extra: { code, ...extra } });
const unreachable = () => new HttpError(502, 'Doğrulama hizmetine şu an ulaşılamıyor, biraz sonra tekrar dene');
const kindOf = (v) => {
  if (!KINDS.includes(v)) throw new HttpError(400, 'Doğrulama türü id ya da face olmalı');
  return v;
};

// --- Didit ------------------------------------------------------------------------------------------------
/** One call to Didit's API with our key: its JSON answer; a 502 when it can't be reached or refuses. */
async function didit(method, path, body, headers = {}) {
  let res;
  try {
    res = await fetch(API() + path, {
      method,
      headers: { 'x-api-key': env.DIDIT_API_KEY ?? '', accept: 'application/json', ...(body ? { 'content-type': 'application/json' } : {}), ...headers },
      body: body ? JSON.stringify(body) : undefined,
      signal: AbortSignal.timeout(20_000),
    });
  } catch (e) {
    console.error('didit unreachable', e?.cause?.code ?? e?.name);
    throw unreachable();
  }
  const raw = await res.text();
  let j = null;
  try {
    j = raw ? JSON.parse(raw) : null;
  } catch {
    // Not JSON: an error page.
  }
  if (!res.ok) {
    // The path without ids; never the answer's body (it may name the person).
    console.error('didit', method, path.replace(/[0-9a-f-]{20,}/gi, ':id'), res.status);
    throw Object.assign(unreachable(), { providerStatus: res.status });
  }
  return j && typeof j === 'object' ? j : {};
}

/** The provider's copy of a session deleted (images, document data). True once it is gone (404: already gone). */
async function deleteAtProvider(sessionId) {
  try {
    await didit('DELETE', `/v3/session/${encodeURIComponent(sessionId)}/delete/`);
    return true;
  } catch (e) {
    return e.providerStatus === 404;
  }
}

/**
 * Kadın yüz doğrulaması: the AI's reading of the profile photo's gender (Didit's standalone age estimation, which
 * also says male / female). The photo is the one the live selfie was just matched with; Didit is told not to keep the
 * request. Any failure is 'none': the check then goes to staff, never passes or fails on it.
 */
async function estimateGender(avatarUrl, uid) {
  try {
    return await estimateOf(Buffer.from(await portraitOf(avatarUrl, uid), 'base64'));
  } catch (e) {
    console.error('didit age-estimation photo', e?.message);
    return 'none';
  }
}

/**
 * Cinsiyet doğrulaması (genderMode): the gender of the live selfie in Didit decision `d` (its liveness picture),
 * read the same way. No picture, or any failure: 'none' (the check then goes to staff).
 */
async function estimateSelfie(d) {
  const u = selfieOf(d);
  if (!u) return 'none';
  try {
    const res = await fetch(u, { signal: AbortSignal.timeout(15_000), redirect: 'follow' });
    const buf = Buffer.from(await res.arrayBuffer());
    if (!res.ok || buf.length === 0 || buf.length > 4 * 1024 * 1024) return 'none';
    return await estimateOf(buf);
  } catch (e) {
    console.error('didit selfie unreachable', e?.cause?.code ?? e?.name ?? e?.message);
    return 'none';
  }
}

/** Didit's age estimation on one picture: 'female', 'male' or 'none'. */
async function estimateOf(photo) {
  try {
    const form = new FormData();
    const type = photo[0] === 0x89 ? ['image/png', 'png'] : photo.subarray(8, 12).toString('latin1') === 'WEBP' ? ['image/webp', 'webp'] : ['image/jpeg', 'jpg'];
    form.append('user_image', new Blob([photo], { type: type[0] }), `photo.${type[1]}`);
    form.append('save_api_request', 'false');
    const res = await fetch(`${API()}/v3/age-estimation/`, {
      method: 'POST',
      headers: { 'x-api-key': env.DIDIT_API_KEY ?? '', accept: 'application/json' },
      body: form,
      signal: AbortSignal.timeout(15_000),
    });
    if (!res.ok) {
      console.error('didit age-estimation', res.status);
      return 'none';
    }
    return readGender(await res.json().catch(() => null));
  } catch (e) {
    console.error('didit age-estimation unreachable', e?.cause?.code ?? e?.name ?? e?.message);
    return 'none';
  }
}

/**
 * The account's woman marks from its checks (inside a transaction): woman_verified_at from the newest approved face
 * check that showed a woman (the AI said female, or staff approved it as a "Kadın" account's: a man's approval by staff
 * says nothing about a woman) or an approved ID check whose document says F;
 * woman_check_open while a face check waits for staff. Every place that changes a check calls this. A test account in the
 * role "Yayıncı" (crew.mjs) is a verified woman without one, so nothing here changes it.
 */
export async function syncWoman(c, uid) {
  await c.query(
    `UPDATE users u SET
       woman_verified_at = (SELECT max(coalesce(i.decided_at, i.created_at)) FROM identity_checks i
                             WHERE i.user_id = u.id AND i.status = 'approved' AND NOT 'withdrawn' = ANY(i.reasons)
                               AND ((i.kind = 'face' AND (i.gender_estimate = 'female' OR i.decided_gender = 'Kadın')) OR (i.kind = 'id' AND i.doc_sex = 'F'))),
       woman_check_open = NOT u.woman_staff_only AND EXISTS (SELECT 1 FROM identity_checks i WHERE i.user_id = u.id AND i.kind = 'face' AND i.status = 'review'
                                                            AND NOT 'withdrawn' = ANY(i.reasons) AND i.gender_estimate IS DISTINCT FROM 'male')
     WHERE u.id = $1 AND NOT ${crewRoleSql('u.id', 'host')}`,
    [uid],
  );
}

// --- Reading --------------------------------------------------------------------------------------------
/** A check as the person (and the app) see it. */
const checkView = (r) =>
  r && {
    id: Number(r.id),
    kind: r.kind,
    status: r.status,
    label: STATUS_LABEL[r.status] ?? r.status,
    at: r.created_at,
    decidedAt: r.decided_at,
    // The person may know why their own check waits (no staff names, no other account).
    reasons: (r.reasons ?? []).filter((x) => x !== 'duplicate_document' && x !== 'duplicate_face'),
    url: r.status === 'pending' ? r.session_url : null,
  };

/** The latest check of each kind for `uid`. */
async function latest(uid, q = db) {
  // A withdrawn check waiting for the provider's copy to go (the sweep) is no longer the person's.
  const r = await q.query("SELECT DISTINCT ON (kind) * FROM identity_checks WHERE user_id = $1 AND NOT 'withdrawn' = ANY(reasons) ORDER BY kind, id DESC", [uid]);
  return Object.fromEntries(KINDS.map((k) => [k, r.rows.find((x) => x.kind === k) ?? null]));
}

/**
 * Panel › Kullanıcılar › Kişi kartı (user-card.mjs): where `uid` stands, as staff read it. Each kind's latest check
 * (status, when, decided when; no session link), the blue badge on the current photo, an approved ID check, and the
 * gender check (genderChecked). `u`: the users row already read.
 */
export async function verifyStateOf(uid, u) {
  const l = await latest(uid);
  const view = (r) => r && { status: r.status, label: STATUS_LABEL[r.status] ?? r.status, at: r.created_at, decidedAt: r.decided_at, manual: !!r.decided_by };
  return {
    face: view(l.face),
    id: view(l.id),
    badge: !!u.verified_avatar && u.verified_avatar === u.avatar_url,
    idVerified: await idVerified(uid),
    genderVerified: await genderChecked(uid, u),
  };
}

/** Whether `uid` has an approved ID check (the cash-out requirement, streamer-rule.mjs). */
export async function idVerified(uid, q = db) {
  return (await q.query("SELECT 1 FROM identity_checks WHERE user_id = $1 AND kind = 'id' AND status = 'approved' LIMIT 1", [uid])).rowCount > 0;
}

/** The name on `uid`'s approved document, or null (withdraw.mjs compares a payout's account holder with it). */
export async function idName(uid, q = db) {
  return (await q.query("SELECT doc_name FROM identity_checks WHERE user_id = $1 AND kind = 'id' AND status = 'approved' AND doc_name IS NOT NULL ORDER BY id DESC LIMIT 1", [uid])).rows[0]?.doc_name ?? null;
}

/**
 * Whether `uid`'s gender is verified (Cinsiyet doğrulaması): a "Kadın" account by its woman check; any other by an
 * approved face check whose selfie showed the account's gender or that staff approved. Also on someone's profile
 * (social.mjs GET /api/user `genderVerified`).
 */
export async function genderChecked(uid, me, q = db) {
  if (me.gender === 'Kadın') return !!me.woman_verified_at;
  const want = wantedGender(me.gender);
  const r = await q.query(
    `SELECT 1 FROM identity_checks WHERE user_id = $1 AND kind = 'face' AND status = 'approved' AND NOT 'withdrawn' = ANY(reasons)
        AND (decided_by IS NOT NULL OR ($2::text IS NOT NULL AND gender_estimate = $2) OR $2::text IS NULL) LIMIT 1`,
    [uid, want],
  );
  return r.rowCount > 0;
}

async function state(u) {
  const l = await latest(u.id);
  const fresh = (await db.query('SELECT avatar_url, verified_avatar, woman_verified_at, gender FROM users WHERE id = $1', [u.id])).rows[0] ?? u;
  return {
    on: { id: providerReady(env, 'id') && live().verifyMonthlyUsd > 0, face: providerReady(env, 'face') && live().verifyMonthlyUsd > 0 },
    id: checkView(l.id),
    face: checkView(l.face),
    verified: !!fresh.verified_avatar && fresh.verified_avatar === fresh.avatar_url,
    idVerified: await idVerified(u.id),
    // Whether money out needs the face check now (Canlı ayarlar › Kimlik doğrulama; owners, 11 Dec 2026: the face check,
    // not the ID). payoutNeedsId stays false: older apps show their "şart" note under the ID check by it.
    payoutNeedsId: false,
    payoutNeedsFace: idRequired(),
    consent: consents(),
    // The checks the app shows: the face check only (owners, 30 Nov 2026: no ID or passport; 11 Dec 2026: money out
    // needs the face check too, not the ID).
    kinds: ['face'],
    womanVerified: !!fresh.woman_verified_at,
    // Cinsiyet doğrulaması (genderMode): whether the account's gender is verified; null while the photo match is on.
    genderCheck: genderMode(env),
    genderVerified: genderMode(env) ? await genderChecked(u.id, fresh) : null,
    // A "Kadın" account whose face check hasn't shown a woman: it may verify again even with a badge.
    womanNeeded: fresh.gender === 'Kadın' && !fresh.woman_verified_at,
    womanVerifyFrom: womanDay(),
  };
}

/**
 * Reads the provider's decision for check `row` and records what it means. A staff decision stays; the provider's
 * status is still noted. Locks the account first, then the check (the order account deletion uses).
 */
async function refresh(row) {
  if (!row?.session_id) return row;
  const d = await didit('GET', `/v3/session/${encodeURIComponent(row.session_id)}/decision/`);
  const r = readDecision(d);
  // Kadın yüz doğrulaması: a face check Didit approved, of a "Kadın" account, with no same face: the AI's reading of the
  // photo, asked once (outside the transaction: it's a call to Didit).
  let estimate = null;
  // Whose earlier session has the same face: her own (a new photo, an older badge) is no duplicate.
  const dupOwner = row.kind === 'face' && r.faceDuplicate && r.duplicateSessionId
    ? ((await db.query('SELECT user_id FROM identity_checks WHERE session_id = $1 LIMIT 1', [r.duplicateSessionId])).rows[0]?.user_id ?? null)
    : null;
  const ownFace = !!dupOwner && dupOwner === row.user_id;
  if (row.kind === 'face' && stateOf(r.status) === 'approved' && (!r.faceDuplicate || ownFace || (r.manual && !dupOwner)) && (!r.facePossibleDuplicate || r.manual) && !row.gender_estimate && !row.decided_by) {
    const g = (await db.query('SELECT gender, woman_staff_only FROM users WHERE id = $1', [row.user_id])).rows[0];
    if (genderMode(env)) {
      // Cinsiyet doğrulaması: the live selfie's gender, for an account that said Kadın or Erkek.
      if (wantedGender(g?.gender) && !g.woman_staff_only) estimate = await estimateSelfie(d);
    } else if (g?.gender === 'Kadın' && !g.woman_staff_only && row.avatar_url) estimate = await estimateGender(row.avatar_url, row.user_id);
  }
  return tx(async (c) => {
    const u = (await c.query('SELECT id, gender, avatar_url, deleted_at, erase_at, woman_staff_only FROM users WHERE id = $1 FOR NO KEY UPDATE', [row.user_id])).rows[0];
    const x = (await c.query('SELECT * FROM identity_checks WHERE id = $1 FOR UPDATE', [row.id])).rows[0];
    if (!u || !x) return x ?? row;
    // A withdrawn consent, an erased account or a provider copy already deleted: nothing of the person comes back. (An
    // account waiting to be erased keeps its answer: it may still come back, account-wait.mjs.)
    if ((u.deleted_at && !u.erase_at) || x.provider_deleted_at || (x.reasons ?? []).includes('withdrawn')) return x;
    const provider = r.status ?? x.provider_status;
    if (x.decided_by) {
      await c.query('UPDATE identity_checks SET provider_status = $2 WHERE id = $1', [x.id, provider]);
      return { ...x, provider_status: provider };
    }
    let status = stateOf(provider);
    let reasons = [];
    const set = { doc_name: x.doc_name, doc_sex: x.doc_sex, doc_adult: x.doc_adult, doc_country: x.doc_country, doc_hash: x.doc_hash };
    if (status === 'review') reasons = ['provider_review'];
    if (x.kind === 'id' && (status === 'approved' || status === 'review')) {
      const hash = docHash(HASH_KEY(), r.country, r.docNo);
      Object.assign(set, { doc_name: r.name?.slice(0, 120) ?? null, doc_sex: r.sex, doc_adult: r.adult, doc_country: r.country, doc_hash: hash });
      const dup =
        !!hash &&
        (await c.query("SELECT 1 FROM identity_checks WHERE doc_hash = $1 AND user_id <> $2 AND status IN ('approved', 'review') LIMIT 1", [hash, x.user_id])).rowCount > 0;
      if (status === 'approved') {
        reasons = idReasons(r, u.gender, dup);
        if (reasons.length) status = 'review';
      } else {
        reasons = [...reasons, ...idReasons(r, u.gender, dup).filter((y) => y !== 'no_age' && y !== 'no_name' && y !== 'no_sex')];
      }
    }
    let gender = x.gender_estimate;
    let dupUser = x.dup_user_id;
    if (x.kind === 'face' && status === 'approved') {
      if (r.faceDuplicate && dupOwner && !ownFace) {
        // One face, one account (owners, 30 Nov 2026): refused; staff see whose face it is and may still approve.
        status = 'declined';
        reasons = ['duplicate_face'];
        dupUser = dupOwner;
      } else if (((r.faceDuplicate && !ownFace) || r.facePossibleDuplicate) && !r.manual) {
        // The same face maybe, or on a session we don't know (swept, another app's): staff look.
        status = 'review';
        reasons = ['possible_duplicate_face'];
      } else if (genderMode(env) && wantedGender(u.gender)) {
        // Cinsiyet doğrulaması: the selfie's gender must be the account's; otherwise (or unsure) staff decide.
        gender = gender ?? estimate;
        if (u.woman_staff_only) {
          status = 'review';
          reasons = ['staff_only'];
        } else if (gender !== wantedGender(u.gender)) {
          gender = gender ?? 'none';
          status = 'review';
          reasons = ['gender_unsure'];
        }
      } else if (!genderMode(env) && u.gender === 'Kadın') {
        gender = gender ?? estimate;
        if (u.woman_staff_only) {
          status = 'review';
          reasons = ['staff_only'];
        } else if (gender !== 'female') {
          gender = gender ?? 'none';
          status = 'review';
          reasons = ['gender_unsure'];
        }
      }
    }
    const done = status === 'approved' || status === 'declined' || status === 'expired';
    await c.query('UPDATE identity_checks SET gender_estimate = $2, dup_user_id = $3 WHERE id = $1', [x.id, gender, dupUser]);
    await c.query(
      `UPDATE identity_checks SET status = $2, provider_status = $3, reasons = $4, doc_name = $5, doc_sex = $6, doc_adult = $7, doc_country = $8,
         doc_hash = $9, decided_at = CASE WHEN $10 THEN coalesce(decided_at, now()) ELSE NULL END, session_url = CASE WHEN $2 = 'pending' THEN session_url ELSE NULL END
        WHERE id = $1`,
      [x.id, status, provider, reasons, set.doc_name, set.doc_sex, set.doc_adult, set.doc_country, set.doc_hash, done],
    );
    // The blue badge only from the photo match; the gender check gives none.
    if (x.kind === 'face' && !genderMode(env)) await badge(c, u, x, status);
    await syncWoman(c, x.user_id);
    return (await c.query('SELECT * FROM identity_checks WHERE id = $1', [x.id])).rows[0];
  });
}

/** The blue badge after face check `x` became `status`: on for the photo it matched (if still the photo), else off. */
async function badge(c, u, x, status) {
  if (status === 'approved' && x.avatar_url && x.avatar_url === u.avatar_url) await c.query('UPDATE users SET verified_avatar = $2 WHERE id = $1', [u.id, x.avatar_url]);
  else if (status !== 'approved') await c.query('UPDATE users SET verified_avatar = NULL WHERE id = $1 AND verified_avatar = $2', [u.id, x.avatar_url]);
}

/** Spent this month on opened sessions (USD, list prices): the Canlı ayarlar budget stops new ones past it. */
async function spentThisMonth() {
  const r = await db.query(
    "SELECT kind, count(*)::int AS n, count(gender_estimate)::int AS g FROM identity_checks WHERE provider = 'didit' AND created_at >= date_trunc('month', now()) GROUP BY kind",
  );
  return r.rows.reduce((s, x) => s + (PRICE_USD[x.kind] ?? 0) * x.n + PRICE_USD.gender * x.g, 0);
}

/** The profile photo as the provider's reference portrait: base64 of a JPEG, PNG or WebP of at most 2 MB. */
async function portraitOf(avatarUrl, uid) {
  const key = keyOf(avatarUrl, uid);
  if (!key) throw err(409, 'Önce kendi çektiğin bir profil fotoğrafı yükle; rozet o fotoğrafa verilir.', 'no_photo');
  const buf = await readStored(key, PORTRAIT_BYTES).catch((e) => {
    if (e instanceof HttpError && e.code === 400) throw err(409, 'Profil fotoğrafın en çok 2 MB olmalı; daha küçük bir fotoğraf yükleyip tekrar dene.', 'photo_too_big');
    throw e;
  });
  const jpeg = buf[0] === 0xff && buf[1] === 0xd8;
  const png = buf.subarray(0, 8).equals(Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]));
  const webp = buf.subarray(0, 4).toString('latin1') === 'RIFF' && buf.subarray(8, 12).toString('latin1') === 'WEBP';
  if (!jpeg && !png && !webp) throw err(409, 'Profil fotoğrafın bu doğrulama için uygun değil; JPEG ya da PNG bir fotoğraf yükleyip tekrar dene.', 'photo_type');
  return buf.toString('base64');
}

// --- The provider copy's deletion (the sweep) ---------------------------------------------------------------
let sweepTimer = null;
let sweeping = false;
/**
 * Closes sessions never finished (ABANDON_HOURS), deletes the provider's copy of checks decided more than KEEP_DAYS
 * ago (and of every check of a deleted account or a withdrawn consent: verify.mjs and social.mjs date those back),
 * and removes the rows of deleted accounts once their copy is gone. Reports how many it handled.
 */
export async function sweepChecks() {
  if (sweeping) return { closed: 0, deleted: 0 };
  sweeping = true;
  try {
    const closed = await db.query(
      `UPDATE identity_checks SET status = 'expired', decided_at = now(), session_url = NULL
        WHERE status = 'pending' AND created_at < now() - make_interval(hours => $1) RETURNING id`,
      [ABANDON_HOURS],
    );
    let deleted = 0;
    if (env.DIDIT_API_KEY) {
      const due = await db.query(
        `SELECT id, session_id FROM identity_checks
          WHERE session_id IS NOT NULL AND provider_deleted_at IS NULL AND decided_at < now() - make_interval(days => $1)
          ORDER BY decided_at LIMIT 200`,
        [KEEP_DAYS],
      );
      for (const x of due.rows) {
        if (!(await deleteAtProvider(x.session_id))) continue;
        await db.query('UPDATE identity_checks SET provider_deleted_at = now() WHERE id = $1', [x.id]);
        deleted++;
      }
    }
    // A deleted account's rows, and a withdrawn consent's leftovers, go once the provider holds nothing more (or there
    // never was a provider session).
    await db.query(
      `DELETE FROM identity_checks i USING users u
        WHERE u.id = i.user_id AND ((u.deleted_at IS NOT NULL AND u.erase_at IS NULL) OR 'withdrawn' = ANY(i.reasons)) AND (i.session_id IS NULL OR i.provider_deleted_at IS NOT NULL)`,
    );
    return { closed: closed.rowCount, deleted };
  } finally {
    sweeping = false;
  }
}
/** The sweep soon (account deletion, a withdrawn consent): the provider's copy shouldn't wait for the next hour. */
export function sweepSoon() {
  setTimeout(() => sweepChecks().catch((e) => console.error('verify sweep', e?.message)), 1000).unref();
}
/**
 * Face checks waiting for staff only because Didit's empty same-face record was read as a match (fixed 11 Dec 2026),
 * or approved by a person in Didit's console: Didit is asked again, once after each start. A real match stays.
 */
export async function recheckReviews() {
  if (!providerReady(env, 'face')) return 0;
  const rows = (
    await db.query(
      `SELECT * FROM identity_checks WHERE kind = 'face' AND status = 'review' AND decided_by IS NULL AND session_id IS NOT NULL
          AND provider_deleted_at IS NULL AND reasons = ARRAY['possible_duplicate_face'] ORDER BY id LIMIT 200`,
    )
  ).rows;
  let n = 0;
  for (const row of rows) {
    const x = await refresh(row).catch((e) => (console.error('verify recheck', e?.message), null));
    if (x && x.status !== 'review') n++;
  }
  return n;
}

export function startVerifySweep() {
  setTimeout(() => recheckReviews().then((n) => n && console.log(`verify recheck: ${n} checks settled`), (e) => console.error('verify recheck', e?.message)), 30_000).unref();
  const every = Number(env.VERIFY_SWEEP_MS ?? 3_600_000);
  if (!(every > 0)) return;
  sweepTimer = setInterval(() => sweepChecks().catch((e) => console.error('verify sweep', e?.message)), every);
  sweepTimer.unref();
}
export function stopVerifySweep() {
  if (sweepTimer) clearInterval(sweepTimer);
  sweepTimer = null;
}

/**
 * What account deletion does to the checks, inside its transaction `c` (social.mjs eraseAccount): the document data
 * and the photo's address go at once, every check is dated back so the sweep deletes the provider's copy at once,
 * and the sweep then removes the rows.
 */
export async function eraseChecks(c, uid) {
  await c.query(
    `UPDATE identity_checks SET doc_name = NULL, doc_sex = NULL, doc_adult = NULL, doc_country = NULL, doc_hash = NULL, avatar_url = NULL,
       session_url = NULL, consent_ip = NULL, status = CASE WHEN status = 'pending' THEN 'expired' ELSE status END,
       decided_at = coalesce(decided_at, now()) - make_interval(days => $2 + 1)
      WHERE user_id = $1`,
    [uid, KEEP_DAYS],
  );
  await c.query('UPDATE users SET verified_avatar = NULL, woman_verified_at = NULL, woman_check_open = false WHERE id = $1', [uid]);
}

// --- Staff ------------------------------------------------------------------------------------------------
const PICTURE_LABEL = {
  reference_image: 'Canlılık fotoğrafı',
  source_image: 'Karşılaştırılan',
  target_image: 'Çekilen yüz',
  portrait_image: 'Belgedeki yüz',
  front_image: 'Belge ön yüz',
  back_image: 'Belge arka yüz',
  full_front_image: 'Belge ön yüz',
  full_back_image: 'Belge arka yüz',
};
/** The pictures in a Didit decision: [{ label, url }], each address once, at most 8. */
function picturesOf(d) {
  const out = [];
  const seen = new Set();
  const groups = [d?.liveness_checks, d?.face_matches, d?.id_verifications].map((g) => (Array.isArray(g) ? g : g ? [g] : []));
  for (const g of groups)
    for (const f of g)
      for (const [k, v] of Object.entries(f ?? {})) {
        if (!PICTURE_LABEL[k] || typeof v !== 'string' || !/^https?:\/\//.test(v) || seen.has(v)) continue;
        seen.add(v);
        out.push({ label: PICTURE_LABEL[k], url: v });
      }
  return out.slice(0, 8);
}
/** A picture as a data: address (an image of at most 4 MB), or null when it can't be read. */
async function inlinePicture(u) {
  try {
    const res = await fetch(u, { signal: AbortSignal.timeout(15_000), redirect: 'follow' });
    const type = (res.headers.get('content-type') ?? '').split(';')[0].trim().toLowerCase();
    if (!res.ok || !/^image\/(jpeg|png|webp|gif)$/.test(type)) return null;
    const buf = Buffer.from(await res.arrayBuffer());
    if (buf.length > 4 * 1024 * 1024) return null;
    return `data:${type};base64,${buf.toString('base64')}`;
  } catch {
    return null;
  }
}
async function admin(req) {
  const u = await auth(req);
  if (u.role !== 'admin') throw new HttpError(403, 'Yönetici hesabı gerekli');
  return u;
}
/** A check as staff see it: the document data, the reasons in words, the provider's session (for its console). */
const staffView = (r) => ({
  id: Number(r.id),
  user: { id: r.user_id, name: r.user_name ?? null, publicNo: r.public_no === null || r.public_no === undefined ? null : String(r.public_no), gender: r.gender ?? null },
  kind: r.kind,
  status: r.status,
  label: STATUS_LABEL[r.status] ?? r.status,
  reasons: r.reasons ?? [],
  reasonLabels: (r.reasons ?? []).map((x) => REASON_LABEL[x] ?? x),
  provider: r.provider,
  providerStatus: r.provider_status,
  sessionId: r.session_id,
  // Platform, app version and browser that opened it (null: an older app); an added field.
  client: r.client ?? null,
  doc: r.kind === 'id' ? { name: r.doc_name, sex: r.doc_sex, adult: r.doc_adult, country: r.doc_country } : null,
  avatarUrl: r.avatar_url,
  // The photo the person has now: the checked one is deleted when they change it, so staff see the new one beside it
  // (owners, 11 Dec 2026: "bazı fotoğraflar görünmüyor"). A badge only goes to the photo that was checked (setOutcome).
  currentAvatarUrl: r.current_avatar ?? null,
  photoChanged: r.kind === 'face' && !!r.avatar_url && r.avatar_url !== (r.current_avatar ?? null),
  consent: { version: r.consent_version, at: r.consent_at },
  at: r.created_at,
  decidedAt: r.decided_at,
  decidedBy: r.decided_by,
  note: r.note,
  providerDeletedAt: r.provider_deleted_at,
  // Kadın yüz doğrulaması: the account's woman check, whether staff must decide its face checks, the AI's reading, and
  // whose face it is when the same face is on another account (their 8-digit number; never their id).
  womanVerified: !!r.woman_verified_at,
  staffOnly: !!r.woman_staff_only,
  genderEstimate: r.gender_estimate ?? null,
  duplicateOf: r.dup_user_id ? (r.dup_deleted_at ? 'silinmiş hesap' : r.dup_public_no === null || r.dup_public_no === undefined ? null : String(r.dup_public_no)) : null,
});
const STAFF_SELECT = `SELECT i.*, u.name AS user_name, u.public_no, u.gender, u.avatar_url AS current_avatar, u.woman_verified_at, u.woman_staff_only, d.public_no AS dup_public_no, d.deleted_at AS dup_deleted_at
  FROM identity_checks i JOIN users u ON u.id = i.user_id LEFT JOIN users d ON d.id = i.dup_user_id`;
/**
 * The app's `client` on POST /api/verify/start: platform, app version and the browser the page opens in (Yüz doğrulaması
 * Android sorunu, 17 Dec 2026), e.g. "android 1.2.5 com.android.chrome". Plain words only, or none (an older app).
 */
export const clientOf = (v) => (typeof v === 'string' && /^[a-z0-9][a-z0-9 ._-]{0,79}$/i.test(v.trim()) ? v.trim() : null);
const noteOf = (v) => (typeof v === 'string' ? v.trim().slice(0, 300) || null : null);
async function staffAudit(c, a, action, target, detail, req) {
  await c.query('INSERT INTO audit_events (actor, action, target, detail, ip) VALUES ($1, $2, $3, $4, $5)', [a.id, action, target, JSON.stringify({ ...detail, ...panelDetail(a) }), clientIp(req)]);
}

export const verifyRoutes = {
  async 'GET /api/verify'(req) {
    return state(await auth(req));
  },

  /**
   * Opens a session with the provider (or gives back the open one) and answers its page's address; the app opens it
   * in the browser. Refused: the provider not set up or the month's budget spent (503), consent of another version
   * (409 consent_changed), an ID check for someone who may not take money out or already verified, no profile photo
   * for the face check, more than DAILY_TRIES a day.
   */
  async 'POST /api/verify/start'(req) {
    const u = await auth(req);
    const b = await readJson(req, 2048);
    const kind = kindOf(b.kind);
    limit(`verify-start:${u.id}`, 5);
    if (!providerReady(env, kind) || !(live().verifyMonthlyUsd > 0)) throw err(503, 'Doğrulama şu an kapalı; açılınca buradan yapabilirsin.', 'verify_off');
    if (b.consent !== consents()[kind].version) throw err(409, 'Aydınlatma metni güncellendi; yeni metni okuyup onayla.', 'consent_changed', { consent: consents() });
    if (kind === 'id') {
      const s = await cashOutOf(db, u.id, { id: false });
      if (!s.allowed) throw err(403, s.why, s.code);
      if (await idVerified(u.id)) throw err(409, 'Kimliğin zaten doğrulandı.', 'already');
    }
    const me = (await db.query('SELECT avatar_url, verified_avatar, gender, woman_verified_at FROM users WHERE id = $1', [u.id])).rows[0];
    // A "Kadın" account with a badge but no woman check (an older badge) may verify again.
    const needsWoman = me.gender === 'Kadın' && !me.woman_verified_at;
    if (kind === 'face' && genderMode(env)) {
      if (await genderChecked(u.id, me)) throw err(409, 'Cinsiyetin zaten doğrulandı.', 'already');
    } else if (kind === 'face' && me.verified_avatar && me.verified_avatar === me.avatar_url && !needsWoman) throw err(409, 'Profil fotoğrafın zaten doğrulandı.', 'already');

    // The open session, if it is recent: the same page again (a second tap, the app reopened).
    const open = (await db.query("SELECT * FROM identity_checks WHERE user_id = $1 AND kind = $2 AND status = 'pending'", [u.id, kind])).rows[0];
    if (open) {
      const age = Date.now() - new Date(open.created_at).getTime();
      // Another tap is opening it right now.
      if (!open.session_id && age < 60_000) throw err(409, 'Doğrulama zaten açılıyor, birkaç saniye bekle.', 'opening');
      const fresh = await refresh(open).catch(() => open);
      if (fresh.status === 'pending' && fresh.session_url && age < OPEN_MINUTES * 60_000 && (kind === 'id' || genderMode(env) || fresh.avatar_url === me.avatar_url)) {
        return { url: fresh.session_url, check: checkView(fresh) };
      }
      if (fresh.status === 'approved' || fresh.status === 'review') return { url: null, check: checkView(fresh) };
      // Stale (or for an older photo): closed, and the provider's unfinished session deleted, so it can't be handed
      // back for the new one.
      if (fresh.status === 'pending') {
        await db.query("UPDATE identity_checks SET status = 'expired', decided_at = now(), session_url = NULL WHERE id = $1 AND status = 'pending'", [fresh.id]);
        if (fresh.session_id && (await deleteAtProvider(fresh.session_id))) await db.query('UPDATE identity_checks SET provider_deleted_at = now() WHERE id = $1', [fresh.id]);
      }
    }
    const tries = (await db.query("SELECT count(*)::int AS n FROM identity_checks WHERE user_id = $1 AND kind = $2 AND provider = 'didit' AND created_at > now() - interval '1 day'", [u.id, kind])).rows[0].n;
    if (tries >= DAILY_TRIES) throw err(429, `Bugün ${DAILY_TRIES} kez denedin; yarın tekrar dene.`, 'tries');
    // While a woman_verify_from day is set, a "Kadın" account's face check is never stopped by the budget (owners'
    // rule: women must be able to verify); it is still counted.
    const womanFirst = kind === 'face' && me.gender === 'Kadın' && !!womanDay();
    if (!womanFirst && (await spentThisMonth()) + PRICE_USD[kind] > live().verifyMonthlyUsd) throw err(503, 'Doğrulama bu ay için doldu; birkaç gün sonra tekrar dene.', 'budget');

    const portrait = kind === 'face' && !genderMode(env) ? await portraitOf(me.avatar_url, u.id) : null;
    let row;
    try {
      row = (
        await db.query('INSERT INTO identity_checks (user_id, kind, consent_version, consent_ip, avatar_url, client) VALUES ($1, $2, $3, $4, $5, $6) RETURNING *', [
          u.id,
          kind,
          consents()[kind].version,
          clientIp(req),
          kind === 'face' && !genderMode(env) ? me.avatar_url : null,
          clientOf(b.client),
        ])
      ).rows[0];
    } catch (e) {
      // Two taps at once: the other one opened it.
      if (e?.code === '23505') throw err(409, 'Doğrulama zaten açılıyor, birkaç saniye bekle.', 'opening');
      throw e;
    }
    let s;
    try {
      s = await didit(
        'POST',
        '/v3/session/',
        {
          workflow_id: kind === 'face' ? (genderMode(env) ? env.DIDIT_LIVENESS_WORKFLOW : env.DIDIT_FACE_WORKFLOW) : env.DIDIT_KYC_WORKFLOW,
          vendor_data: vendorOf(u.id),
          callback: CALLBACK(),
          language: 'tr',
          ...(portrait ? { portrait_image: portrait } : {}),
        },
        { 'Idempotency-Key': `similar-check-${row.id}` },
      );
    } catch (e) {
      await db.query('DELETE FROM identity_checks WHERE id = $1', [row.id]);
      throw e;
    }
    const sid = typeof s.session_id === 'string' ? s.session_id.slice(0, 120) : null;
    const url = typeof s.url === 'string' && /^https:\/\//.test(s.url) ? s.url.slice(0, 1000) : null;
    if (!sid || !url) {
      await db.query('DELETE FROM identity_checks WHERE id = $1', [row.id]);
      console.error('didit session without id or url');
      throw unreachable();
    }
    try {
      const id = row.id;
      row = await tx(async (c) => {
        // Didit hands back the person's own unfinished session instead of a new one (same workflow and vendor_data). A try
        // we had closed as abandoned still held it, so every new try was refused "zaten açılıyor" for days (owners, 22 Dec
        // 2026): the session moves to this try. A decided check keeps its own.
        await c.query("UPDATE identity_checks SET session_id = NULL WHERE session_id = $1 AND user_id = $2 AND kind = $3 AND status = 'expired' AND id <> $4", [sid, u.id, kind, id]);
        return (await c.query('UPDATE identity_checks SET session_id = $2, session_url = $3, provider_status = $4 WHERE id = $1 RETURNING *', [id, sid, url, typeof s.status === 'string' ? s.status : null])).rows[0];
      });
    } catch (e) {
      // A session another check of ours holds.
      await db.query('DELETE FROM identity_checks WHERE id = $1', [row.id]);
      if (e?.code === '23505') throw err(409, 'Doğrulama zaten açılıyor, birkaç saniye bekle.', 'opening');
      throw e;
    }
    return { url, check: checkView(row) };
  },

  /** The app back from the provider's page: asks the provider now instead of waiting for the webhook. */
  async 'POST /api/verify/refresh'(req) {
    const u = await auth(req);
    const b = await readJson(req, 1024);
    const kind = kindOf(b.kind);
    limit(`verify-refresh:${u.id}`, 20);
    const row = (await db.query("SELECT * FROM identity_checks WHERE user_id = $1 AND kind = $2 AND status IN ('pending', 'review') AND decided_by IS NULL ORDER BY id DESC LIMIT 1", [u.id, kind])).rows[0];
    const done = row && providerReady(env, kind) ? await refresh(row) : null;
    const s = await state(u);
    return { check: checkView(done) ?? s[kind], verified: s.verified, idVerified: s.idVerified };
  },

  /**
   * Consent withdrawn (KVKK m.11, UK GDPR art. 7(3)): every check of that kind goes from our records (an audit row
   * says only that it happened), the badge with it, and the provider's copy is deleted at once. Money already paid
   * out keeps its own record (withdrawals).
   */
  async 'POST /api/verify/withdraw'(req) {
    const u = await auth(req);
    const b = await readJson(req, 1024);
    const kind = kindOf(b.kind);
    limit(`verify-withdraw:${u.id}`, 10);
    // The provider's copy first, outside any lock; a session it couldn't delete is retried by the sweep.
    const open = (await db.query('SELECT id, session_id FROM identity_checks WHERE user_id = $1 AND kind = $2 AND session_id IS NOT NULL AND provider_deleted_at IS NULL', [u.id, kind])).rows;
    const left = [];
    for (const x of open) {
      if (!env.DIDIT_API_KEY || !(await deleteAtProvider(x.session_id))) left.push(x.id);
    }
    await tx(async (c) => {
      await c.query('SELECT 1 FROM users WHERE id = $1 FOR NO KEY UPDATE', [u.id]);
      // What the provider still holds keeps a row with nothing of the person's in it, for the sweep to finish.
      if (left.length) {
        await c.query(
          `UPDATE identity_checks SET status = 'expired', reasons = '{withdrawn}', doc_name = NULL, doc_sex = NULL, doc_adult = NULL, doc_country = NULL,
             doc_hash = NULL, avatar_url = NULL, session_url = NULL, consent_ip = NULL, decided_at = now() - make_interval(days => $2 + 1)
            WHERE id = ANY($1::bigint[])`,
          [left, KEEP_DAYS],
        );
        console.error('verify withdraw: provider copy not deleted yet, the sweep retries');
      }
      const r = await c.query('DELETE FROM identity_checks WHERE user_id = $1 AND kind = $2 AND NOT (id = ANY($3::bigint[])) RETURNING id', [u.id, kind, left]);
      if (kind === 'face') await c.query('UPDATE users SET verified_avatar = NULL WHERE id = $1', [u.id]);
      await syncWoman(c, u.id);
      await c.query('INSERT INTO audit_events (actor, action, target, detail, ip) VALUES ($1, $2, $3, $4, $5)', [
        u.id,
        'verify.withdraw',
        u.id,
        JSON.stringify({ kind, checks: r.rowCount + left.length, providerPending: left.length }),
        clientIp(req),
      ]);
    });
    if (left.length) sweepSoon();
    const s = await state(u);
    return { verified: s.verified, idVerified: s.idVerified };
  },

  /** Didit → us when a session changes. Only a signed call is read; the decision itself is fetched from Didit. */
  async 'POST /api/verify/webhook'(req) {
    const raw = await readRaw(req, 1_000_000);
    if (!signatureOk(raw, req.headers, env.DIDIT_WEBHOOK_SECRET)) throw new HttpError(401, 'İmza geçersiz');
    let e;
    try {
      e = JSON.parse(raw);
    } catch {
      throw new HttpError(400, 'Geçersiz JSON');
    }
    const sid = typeof e?.session_id === 'string' ? e.session_id : null;
    const row = sid && (await db.query('SELECT * FROM identity_checks WHERE session_id = $1', [sid])).rows[0];
    // Not ours (another application on the account, a check already withdrawn): answered, so Didit doesn't retry.
    if (!row) return { ok: true };
    await refresh(row);
    return { ok: true };
  },

  async 'GET /api/admin/verify'(req, url) {
    await admin(req);
    const status = url.searchParams.get('status');
    const kind = url.searchParams.get('kind');
    const user = url.searchParams.get('user');
    const where = [];
    const args = [];
    if (status) {
      if (!STATUS_LABEL[status]) throw new HttpError(400, 'Geçersiz durum');
      args.push(status);
      where.push(`i.status = $${args.length}`);
    }
    if (kind) {
      args.push(kindOf(kind));
      where.push(`i.kind = $${args.length}`);
    }
    if (user) {
      args.push(userId(user, 'kişi'));
      where.push(`i.user_id = $${args.length}`);
    }
    const r = await db.query(`${status || kind ? `${PLAN_PER_CALL} ` : ''}${STAFF_SELECT} ${where.length ? `WHERE ${where.join(' AND ')}` : ''} ORDER BY i.id DESC LIMIT 200`, args);
    return { checks: r.rows.map(staffView), labels: { status: STATUS_LABEL, reason: REASON_LABEL } };
  },

  /**
   * Doğrulanmamış yayıncılar (earning-rule.mjs), the panel's tab: everyone unverified who streams for an agency now or
   * whose earnings were not written, the most first. `day`/`on`: the rule's day and whether it has begun; state as in
   * checkStateSql ('review' earns). Works while no day is set: who it would touch. Amounts in diamonds.
   */
  async 'GET /api/admin/verify/unverified'(req) {
    await admin(req);
    const r = await db.query(
      `${PLAN_PER_CALL} WITH n AS (
         SELECT user_id, sum(amount) AS total, coalesce(sum(amount) FILTER (WHERE created_at >= now() - interval '7 days'), 0) AS week, max(created_at) AS last FROM unpaid_earnings GROUP BY 1)
       SELECT * FROM (
         SELECT u.id, u.name, u.public_no::text AS public_no, u.avatar_url, ${checkStateSql('u')} AS state, a.id AS agency_id, a.name AS agency, s.joined_at, s.method,
                coalesce(n.week, 0) AS week, coalesce(n.total, 0) AS total, n.last
           FROM users u LEFT JOIN agency_streamers s ON s.streamer_id = u.id AND s.ended_at IS NULL LEFT JOIN agencies a ON a.id = s.agency_id LEFT JOIN n ON n.user_id = u.id
          WHERE u.gender = 'Kadın' AND u.woman_verified_at IS NULL AND u.deleted_at IS NULL AND (s.streamer_id IS NOT NULL OR n.user_id IS NOT NULL)) x
        WHERE x.state IS NOT NULL ORDER BY x.week DESC, x.total DESC, x.joined_at DESC NULLS LAST, x.id LIMIT 2000`,
    );
    // Everyone's, also those verified since: what was not written stays not written.
    const t = (await db.query("SELECT count(DISTINCT user_id)::int AS people, coalesce(sum(amount), 0) AS total, coalesce(sum(amount) FILTER (WHERE created_at >= now() - interval '7 days'), 0) AS week FROM unpaid_earnings")).rows[0];
    const on = earnRuleOn();
    return {
      day: earnDay(),
      on,
      perUsd: live().diamondsPerUsd,
      totals: { unverified: r.rowCount, blocked: on ? r.rows.filter((x) => x.state !== 'review').length : 0, people: t.people, week: Number(t.week), total: Number(t.total) },
      streamers: r.rows.map((x) => ({
        user: { id: x.id, name: x.name, publicNo: x.public_no, avatarUrl: x.avatar_url ?? null },
        agency: x.agency_id ? { id: x.agency_id, name: x.agency } : null,
        joinedAt: x.joined_at ?? null,
        method: x.method ?? null,
        state: x.state,
        blocked: on && x.state !== 'review',
        week: Number(x.week),
        total: Number(x.total),
        lastAt: x.last ?? null,
      })),
    };
  },

  /**
   * The pictures Didit took during check `id` (owners, 11 Dec 2026: Didit's console shows several, the panel showed
   * only the profile photo): its decision is read again and each picture fetched here, so the panel (img-src 'self')
   * gets them inline. Nothing is stored; each look is audited. After the provider copy's deletion there are none.
   */
  async 'GET /api/admin/verify/photos'(req, url) {
    const a = await admin(req);
    const id = int(Number(url.searchParams.get('id')), 1, Number.MAX_SAFE_INTEGER);
    if (!id) throw new HttpError(400, 'Geçersiz doğrulama');
    const row = (await db.query('SELECT id, user_id, session_id, provider_deleted_at FROM identity_checks WHERE id = $1', [id])).rows[0];
    if (!row) throw new HttpError(404, 'Doğrulama bulunamadı');
    if (!row.session_id || row.provider_deleted_at || !env.DIDIT_API_KEY) return { photos: [] };
    const d = await didit('GET', `/v3/session/${encodeURIComponent(row.session_id)}/decision/`);
    const photos = [];
    for (const p of picturesOf(d)) {
      const src = await inlinePicture(p.url);
      if (src) photos.push({ label: p.label, src });
    }
    await tx((c) => staffAudit(c, a, 'verify.photos_view', row.user_id, { check: id, count: photos.length }, req));
    return { photos };
  },


  async 'POST /api/admin/verify/decide'(req) {
    const a = await admin(req);
    const b = await readJson(req, 2048);
    const id = int(b.id, 1, Number.MAX_SAFE_INTEGER);
    if (!id) throw new HttpError(400, 'Geçersiz doğrulama');
    if (typeof b.approve !== 'boolean') throw new HttpError(400, 'approve true ya da false olmalı');
    // "Reddet ve cinsiyeti Erkek yap" (Kadın yüz doğrulaması): only with a refusal, only to Erkek, only on a face check.
    if (b.setGender !== undefined && (b.setGender !== 'Erkek' || b.approve)) throw new HttpError(400, 'Cinsiyet yalnız ret ile birlikte Erkek yapılabilir');
    const note = noteOf(b.note);
    let looks = false;
    const row = await tx(async (c) => {
      const owner = (await c.query('SELECT user_id FROM identity_checks WHERE id = $1', [id])).rows[0];
      if (!owner) throw new HttpError(404, 'Doğrulama bulunamadı');
      const u = (await c.query('SELECT id, avatar_url, gender, woman_staff_only FROM users WHERE id = $1 FOR NO KEY UPDATE', [owner.user_id])).rows[0];
      const x = (await c.query('SELECT * FROM identity_checks WHERE id = $1 FOR UPDATE', [id])).rows[0];
      if (!['review', 'declined', 'approved'].includes(x.status)) throw new HttpError(409, 'Bu doğrulama henüz tamamlanmadı');
      if (b.setGender && x.kind !== 'face') throw new HttpError(400, 'Cinsiyet yalnız yüz doğrulamasında değiştirilebilir');
      const status = b.approve ? 'approved' : 'declined';
      const y = (
        await c.query('UPDATE identity_checks SET status = $2, decided_by = $3, decided_at = now(), note = $4, decided_gender = $5 WHERE id = $1 RETURNING *', [id, status, a.id, note, u.gender])
      ).rows[0];
      if (x.kind === 'face') await badge(c, u, y, status);
      // Staff's word on a woman's face check (owners, 30 Nov 2026): an approval clears "ekip kararı gerekli", a refusal
      // sets it, so the account's later checks never pass on the AI alone; "Erkek yap" changes the gender too.
      let staffOnly = u.woman_staff_only;
      let gender = u.gender;
      if (x.kind === 'face' && u.gender === 'Kadın') staffOnly = !b.approve;
      if (b.setGender === 'Erkek') gender = 'Erkek';
      if (staffOnly !== u.woman_staff_only || gender !== u.gender) await c.query('UPDATE users SET woman_staff_only = $2, gender = $3 WHERE id = $1', [u.id, staffOnly, gender]);
      await syncWoman(c, x.user_id);
      looks = x.kind === 'face' && (gender !== u.gender || u.gender === 'Kadın');
      await staffAudit(
        c,
        a,
        'verify.decide',
        x.user_id,
        { check: id, kind: x.kind, note, before: { status: x.status, reasons: x.reasons, gender: u.gender, staffOnly: u.woman_staff_only }, after: { status, gender, staffOnly } },
        req,
      );
      return y;
    });
    // The seat and Balkon show the gender others see now (economy.mjs).
    if (looks) void import('./economy.mjs').then((m) => m.announceLook(row.user_id)).catch(() => {});
    const full = (await db.query(`${STAFF_SELECT} WHERE i.id = $1`, [row.id])).rows[0];
    return { check: staffView(full ?? row) };
  },

  /** The person must verify again (a stolen photo found later, a mistake): the check is declined; audited. */
  async 'POST /api/admin/verify/reset'(req) {
    const a = await admin(req);
    const b = await readJson(req, 2048);
    const uid = userId(b.user, 'kişi');
    const kind = kindOf(b.kind);
    const note = noteOf(b.note);
    const reset = await tx(async (c) => {
      await c.query('SELECT 1 FROM users WHERE id = $1 FOR NO KEY UPDATE', [uid]);
      const r = await c.query(
        `UPDATE identity_checks SET status = 'declined', reasons = array_append(reasons, 'staff_reset'), decided_by = $3, decided_at = now(), note = $4
          WHERE user_id = $1 AND kind = $2 AND status IN ('approved', 'review', 'pending') RETURNING id, status`,
        [uid, kind, a.id, note],
      );
      if (kind === 'face') await c.query('UPDATE users SET verified_avatar = NULL WHERE id = $1', [uid]);
      await syncWoman(c, uid);
      await staffAudit(c, a, 'verify.reset', uid, { kind, note, checks: r.rows.map((x) => Number(x.id)), before: { open: r.rowCount }, after: { status: 'declined' } }, req);
      return r.rowCount;
    });
    return { reset };
  },

  /**
   * The alternative to a face scan (KVKK: whoever doesn't consent must have another way, without a penalty): staff
   * checked the person's ID themselves (in a video call, at the office) and record it as an approved ID check.
   */
  async 'POST /api/admin/verify/manual'(req) {
    const a = await admin(req);
    const b = await readJson(req, 2048);
    const uid = userId(b.user, 'kişi');
    const docName = typeof b.docName === 'string' ? b.docName.trim().slice(0, 120) : '';
    if (docName.length < 3) throw new HttpError(400, 'Kimlikteki ad soyad gerekli');
    if (!['F', 'M'].includes(b.docSex)) throw new HttpError(400, 'Kimlikteki cinsiyet F ya da M olmalı');
    if (b.adult !== true) throw new HttpError(400, '18 yaşından küçük biri doğrulanamaz');
    const note = noteOf(b.note);
    if (!note) throw new HttpError(400, 'Nasıl doğrulandığını not olarak yaz');
    const row = await tx(async (c) => {
      const u = (await c.query('SELECT id FROM users WHERE id = $1 AND deleted_at IS NULL FOR NO KEY UPDATE', [uid])).rows[0];
      if (!u) throw new HttpError(404, 'Kullanıcı bulunamadı');
      await c.query("UPDATE identity_checks SET status = 'expired', decided_at = now(), session_url = NULL WHERE user_id = $1 AND kind = 'id' AND status = 'pending'", [uid]);
      const y = (
        await c.query(
          `INSERT INTO identity_checks (user_id, kind, status, provider, consent_version, doc_name, doc_sex, doc_adult, decided_at, decided_by, note)
           VALUES ($1, 'id', 'approved', 'manual', 'manual', $2, $3, true, now(), $4, $5) RETURNING *`,
          [uid, docName, b.docSex, a.id, note],
        )
      ).rows[0];
      await syncWoman(c, uid);
      await staffAudit(c, a, 'verify.manual', uid, { check: Number(y.id), note, before: null, after: { status: 'approved', docSex: b.docSex } }, req);
      return y;
    });
    return { check: staffView(row) };
  },
};
