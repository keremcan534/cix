// Payoneer Mass Payout, the provider's side only: its token, the payee registration link and status, sending one
// payout, its status and cancelling it, the program's balance (docs/PAYONEER.md). It never touches our tables:
// payoneer.mjs decides, keeps the records and moves the requests.
//
// Keys (.env, from the GitHub secrets; never logged, never sent to a phone or the panel):
//   PAYONEER_ENV            sandbox (Payoneer's test environment, the default) or live (real money)
//   PAYONEER_PROGRAM_ID     the Mass Payout program Payoneer gave the company
//   PAYONEER_CLIENT_ID      the program's API client id
//   PAYONEER_CLIENT_SECRET  the program's API client secret
//   PAYONEER_API_URL        optional: another API address (tests: a fake Payoneer); default by PAYONEER_ENV
//   PAYONEER_AUTH_URL       optional: another token address; default by PAYONEER_ENV
//
// Payoneer's answers are read loosely (a field may move between its API versions): a status is found by its words,
// never by a position, and anything not understood is "still pending", never "paid". Only Payoneer's own transfer
// status ever turns a request paid (payoneer.mjs).
import { env } from './core.mjs';

const HOSTS = {
  sandbox: { api: 'https://api.sandbox.payoneer.com', auth: 'https://login.sandbox.payoneer.com/api/v2/oauth2/token' },
  live: { api: 'https://api.payoneer.com', auth: 'https://login.payoneer.com/api/v2/oauth2/token' },
};
/** The currency payouts go in: a request's USD (withdrawals.usd, agency_payouts.usd). */
export const PAYOUT_CURRENCY = 'USD';
// Short: the finance panel waits 30 seconds for the whole call (a token, the call, one retry after a refused token).
const TIMEOUT_MS = Number(env.PAYONEER_TIMEOUT_MS) >= 100 ? Number(env.PAYONEER_TIMEOUT_MS) : 8_000;

const clean = (v) => String(v ?? '').trim();
const noSlash = (v) => clean(v).replace(/\/+$/, '');

/**
 * The link to Payoneer from the environment, or null while any key is missing. env: 'sandbox' unless PAYONEER_ENV is
 * exactly 'live' (a typo never means real money).
 */
export function payoneerConfig(e = env) {
  const programId = clean(e.PAYONEER_PROGRAM_ID);
  const clientId = clean(e.PAYONEER_CLIENT_ID);
  const clientSecret = clean(e.PAYONEER_CLIENT_SECRET);
  if (!programId || !clientId || !clientSecret) return null;
  const mode = clean(e.PAYONEER_ENV).toLowerCase() === 'live' ? 'live' : 'sandbox';
  return {
    env: mode,
    sandbox: mode === 'sandbox',
    programId,
    clientId,
    clientSecret,
    apiUrl: noSlash(e.PAYONEER_API_URL) || HOSTS[mode].api,
    authUrl: clean(e.PAYONEER_AUTH_URL) || HOSTS[mode].auth,
  };
}

/** A failed call. `sure`: Payoneer answered and refused (nothing was done); false: no answer, it may have been done. */
export class PayoneerError extends Error {
  constructor(message, { status = 0, code = null, sure = false, notFound = false } = {}) {
    super(message);
    this.status = status;
    this.code = code;
    this.sure = sure;
    this.notFound = notFound;
  }
}

/** Payoneer's own words for an error answer: error_description / description / message / error. */
export function errorText(json) {
  const j = json && typeof json === 'object' ? json : {};
  const s = [j.error_description, j.description, j.message, j.error, j.result?.description, j.errors?.[0]?.description, j.errors?.[0]?.message].find((x) => typeof x === 'string' && x.trim());
  return s ? s.trim().slice(0, 200) : null;
}
const errorCode = (json) => {
  const c = json?.error_details?.code ?? json?.code ?? json?.errors?.[0]?.code ?? null;
  return c === null || c === undefined ? null : String(c).slice(0, 20);
};
/** Payoneer's "not found" answers: 404, or its codes for an unknown payout (2306) or payee. */
const NOT_FOUND_CODES = new Set(['2306', '10005', '10007', '404']);

const tokens = new Map();
/** The program's access token (client credentials), kept until a minute before it ends. */
async function token(cfg) {
  const key = `${cfg.authUrl}|${cfg.clientId}`;
  const held = tokens.get(key);
  if (held && held.until > Date.now()) return held.token;
  let r;
  try {
    r = await fetch(cfg.authUrl, {
      method: 'POST',
      headers: {
        authorization: `Basic ${Buffer.from(`${cfg.clientId}:${cfg.clientSecret}`).toString('base64')}`,
        'content-type': 'application/x-www-form-urlencoded',
        accept: 'application/json',
      },
      body: new URLSearchParams({ grant_type: 'client_credentials', scope: 'read write' }).toString(),
      signal: AbortSignal.timeout(TIMEOUT_MS),
    });
  } catch (e) {
    throw new PayoneerError(`Payoneer'e ulaşılamadı (${String(e?.cause?.code ?? e?.name ?? 'ağ').slice(0, 40)})`, { sure: true });
  }
  const json = await r.json().catch(() => null);
  const t = json?.access_token;
  if (!r.ok || typeof t !== 'string' || !t) {
    const why = r.status === 401 || r.status === 400 ? 'Payoneer anahtarları kabul etmedi (PAYONEER_CLIENT_ID / PAYONEER_CLIENT_SECRET ya da PAYONEER_ENV yanlış)' : `Payoneer giriş yanıt vermedi (HTTP ${r.status})`;
    // No token, no call: nothing was sent, so this refusal is sure.
    throw new PayoneerError(why, { status: r.status, sure: true });
  }
  const life = Number(json.expires_in);
  tokens.set(key, { token: t, until: Date.now() + (Number.isFinite(life) && life > 120 ? life - 60 : 300) * 1000 });
  return t;
}
/** Forgets the tokens (tests; a key changed). */
export const forgetTokens = () => tokens.clear();

/**
 * One call to the program's API. A 2xx: its JSON. Otherwise a PayoneerError: `sure` when Payoneer answered with a
 * refusal (4xx), not sure on a network error, a timeout or a 5xx (it may have done it).
 */
async function call(cfg, method, path, body, { retried = false } = {}) {
  const t = await token(cfg);
  let r;
  try {
    r = await fetch(`${cfg.apiUrl}${path}`, {
      method,
      headers: { authorization: `Bearer ${t}`, accept: 'application/json', ...(body !== undefined && { 'content-type': 'application/json' }) },
      body: body === undefined ? undefined : JSON.stringify(body),
      signal: AbortSignal.timeout(TIMEOUT_MS),
    });
  } catch (e) {
    throw new PayoneerError(`Payoneer yanıt vermedi (${String(e?.cause?.code ?? e?.name ?? 'ağ').slice(0, 40)})`);
  }
  const raw = await r.text();
  let json = null;
  try {
    json = raw ? JSON.parse(raw) : {};
  } catch {
    json = null;
  }
  // An expired token Payoneer still refused: once more with a new one.
  if (r.status === 401 && !retried) {
    tokens.clear();
    return call(cfg, method, path, body, { retried: true });
  }
  if (r.ok) return json ?? {};
  const code = errorCode(json);
  const said = errorText(json);
  const notFound = r.status === 404 || (code !== null && NOT_FOUND_CODES.has(code));
  if (r.status >= 500 || r.status === 429) throw new PayoneerError(`Payoneer şu an yanıt vermiyor (HTTP ${r.status})${said ? `: ${said}` : ''}`, { status: r.status, code });
  throw new PayoneerError(said ? `Payoneer: ${said}` : `Payoneer isteği reddetti (HTTP ${r.status})`, { status: r.status, code, sure: true, notFound });
}

const program = (cfg) => `/v4/programs/${encodeURIComponent(cfg.programId)}`;

/** Every string in an answer (depth-limited), to find a status or a link by its words. */
function strings(v, out = [], depth = 0) {
  if (depth > 5 || v === null || v === undefined) return out;
  if (typeof v === 'string') out.push(v);
  else if (Array.isArray(v)) v.slice(0, 20).forEach((x) => strings(x, out, depth + 1));
  else if (typeof v === 'object') Object.values(v).forEach((x) => strings(x, out, depth + 1));
  return out;
}

/** The registration URL in Payoneer's answer: the first https address on a payoneer.com host. */
export function linkOf(json) {
  for (const s of strings(json)) {
    try {
      const u = new URL(s.trim());
      if (u.protocol === 'https:' && /(^|\.)payoneer\.com$/i.test(u.hostname)) return u.toString();
    } catch {
      /* not an address */
    }
  }
  return null;
}

/**
 * Payoneer's registration (or "connect my existing account") page for this payee. The payee's id is ours; the person
 * comes back to `redirectUrl`.
 */
export async function registrationLink(cfg, { payeeId, redirectUrl, existing = false }) {
  const json = await call(cfg, 'POST', `${program(cfg)}/payees/registration-link`, {
    payee_id: payeeId,
    ...(redirectUrl && { redirect_url: redirectUrl }),
    ...(existing && { already_have_an_account: true }),
  });
  const url = linkOf(json);
  if (!url) throw new PayoneerError('Payoneer kayıt bağlantısı göndermedi', { sure: true });
  return url;
}

/** The status word in an answer: `status` (or `status.description` / `status_description` / `status.type` words). */
export function statusWords(json) {
  const r = json?.result ?? json ?? {};
  const s = r.status;
  const words = [typeof s === 'string' ? s : null, s?.description, s?.name, s?.type, r.status_description, r.status_category, r.payout_status, r.payee_status, json?.status];
  return words.filter((x) => typeof x === 'string' && x.trim()).join(' ').slice(0, 200) || null;
}

/** A payee's status, ours: active, inactive, declined, pending (anything else, or not registered yet). */
export function payeeState(words) {
  const w = String(words ?? '').toLowerCase();
  if (/\binactive\b|\bsuspend|\bblock|\bclosed\b/.test(w)) return 'inactive';
  if (/declin|reject|denied/.test(w)) return 'declined';
  if (/\bactive\b|\bapproved\b/.test(w)) return 'active';
  return 'pending';
}

/** A payee's status at Payoneer; one Payoneer doesn't know yet (registration not finished) is pending. */
export async function payeeStatus(cfg, payeeId) {
  try {
    const json = await call(cfg, 'GET', `${program(cfg)}/payees/${encodeURIComponent(payeeId)}/status`);
    const words = statusWords(json);
    return { state: payeeState(words), text: words };
  } catch (e) {
    if (e instanceof PayoneerError && e.notFound) return { state: 'pending', text: 'not registered' };
    throw e;
  }
}

/**
 * A payout's status, ours: paid (transferred), cancelled, failed, pending (in progress or not understood),
 * missing (Payoneer has no payout with this reference: it was never made).
 */
export function payoutState(words) {
  const w = String(words ?? '').toLowerCase();
  if (!w) return 'pending';
  if (/cancel/.test(w)) return 'cancelled';
  if (/fail|declin|reject|return|error|refus/.test(w)) return 'failed';
  if (/transferred|completed|\bpaid\b|delivered|funded|success/.test(w)) return 'paid';
  return 'pending';
}
/** The reasons Payoneer gives for a failed or held payout, if any. */
function reasonOf(json) {
  const r = json?.result ?? json ?? {};
  const list = [r.reasons, r.reason, r.status_reason, r.failure_reason].flatMap((x) => (Array.isArray(x) ? x : [x]));
  const s = list.map((x) => (typeof x === 'string' ? x : (x?.description ?? x?.reason ?? null))).filter((x) => typeof x === 'string' && x.trim());
  return s.length ? s.join(' · ').slice(0, 300) : null;
}

export async function payoutStatus(cfg, clientRef) {
  try {
    const json = await call(cfg, 'GET', `${program(cfg)}/payouts/${encodeURIComponent(clientRef)}/status`);
    const words = statusWords(json);
    return { state: payoutState(words), text: words, reason: reasonOf(json) };
  } catch (e) {
    if (e instanceof PayoneerError && e.notFound) return { state: 'missing', text: 'not found', reason: null };
    throw e;
  }
}

/** Amount as Payoneer's examples write it: a string with two decimals. */
export const amountText = (usd) => (Math.round(Number(usd) * 100) / 100).toFixed(2);

/**
 * Sends one payout. Resolves when Payoneer took it; throws PayoneerError: `sure` = refused (nothing sent; the reason is
 * Payoneer's), otherwise unknown (check its status before anything else). Payoneer refuses a second payout with the
 * same client_reference_id, so sending the same attempt again can never pay twice.
 */
export async function submitPayout(cfg, { clientRef, payeeId, amount, description }) {
  const json = await call(cfg, 'POST', `${program(cfg)}/masspayouts`, {
    Payments: [{ client_reference_id: clientRef, payee_id: payeeId, amount: amountText(amount), currency: PAYOUT_CURRENCY, description: String(description).slice(0, 100) }],
  });
  // A per-payment refusal inside a 2xx answer (some versions answer 200 with the failed items listed).
  const failed = [json?.result?.failed, json?.failed, json?.result?.errors, json?.errors].find((x) => Array.isArray(x) && x.length);
  if (failed) throw new PayoneerError(`Payoneer: ${errorText(failed[0]) ?? errorText({ description: failed[0]?.reason }) ?? 'ödeme kabul edilmedi'}`, { sure: true });
  return json;
}

/** Cancels a payout Payoneer hasn't delivered yet. Payoneer's API takes POST; an answer of 405 is tried once with PUT. */
export async function cancelPayout(cfg, clientRef) {
  const path = `${program(cfg)}/payouts/${encodeURIComponent(clientRef)}/cancel`;
  try {
    return await call(cfg, 'POST', path, {});
  } catch (e) {
    if (e instanceof PayoneerError && e.status === 405) return call(cfg, 'PUT', path, {});
    throw e;
  }
}

/** The program's balance (what payouts are paid from), or null when the answer has no amount. */
export async function programBalance(cfg) {
  const json = await call(cfg, 'GET', `${program(cfg)}/balance`);
  const r = json?.result ?? json ?? {};
  const b = Array.isArray(r.balances) ? r.balances[0] : Array.isArray(r.items) ? r.items[0] : r;
  const amount = Number(b?.balance ?? b?.available_balance ?? b?.amount ?? b?.available);
  const currency = String(b?.currency ?? r.currency ?? PAYOUT_CURRENCY).toUpperCase();
  return Number.isFinite(amount) && /^[A-Z]{3}$/.test(currency) ? { amount, currency } : null;
}
