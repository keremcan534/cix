// Google Ads for the finance panel (owners, 29 Dec 2026: "google ads reklamlarının maliyetini ve performansını gösterecek
// küçük kutucuk"; docs/REKLAM_ODEMELERI.md): each campaign's cost, views, clicks and app installs by day, as Google counts
// them.
//
//   GET /api/admin/ads/google?from=YYYY-MM-DD   (admin; the panel), from that day to the ad account's today
//   → { state: 'ok', account, currency, zone, today, rows: [{ day, campaign_id, campaign, cost_micros, views, clicks, installs }] }
//   → { state: 'no_key' } | { state: 'api_off' | 'not_approved' | 'no_access' | 'account' | 'busy' | 'down', email, project }
//
// Read only: the one address asked is googleAds:search, which can only report; no ad, budget or payment is touched.
// There is no key of its own: the server's Google service account (GOOGLE_SERVICE_ACCOUNT, Google Play) asks with a token
// for the ads scope, and the owner gives its address read access to the ad account. `email` and `project` are what the
// owner needs for that; the key itself never leaves this server.
//
// Official docs read 29 Dec 2026 (developers.google.com/google-ads/api): v26, live until November 2027; access belongs to
// the Google Cloud project (no developer token since September 2026), Explorer level is enough for reports. Google gives no
// balance or payments of an account that pays by card, so there are none here.
import { HttpError, auth, env } from './core.mjs';
import { googleAccessToken } from './purchases.mjs';

const SCOPE = 'https://www.googleapis.com/auth/adwords';
/** An override is for the tests only and honoured just for a local stand-in (like purchases.mjs). */
const API = (/^http:\/\/(127\.0\.0\.1|localhost)(:\d+)?(\/|$)/.test(env.GOOGLE_ADS_API_URL ?? '') ? env.GOOGLE_ADS_API_URL : 'https://googleads.googleapis.com').replace(/\/$/, '');
const CUSTOMER = (env.GOOGLE_ADS_CUSTOMER_ID ?? '').replace(/\D/g, '') || '6131122362';
const MAX_DAYS = 4000;

class AdsState extends Error {
  constructor(state) {
    super(state);
    this.state = state;
  }
}

/** What a refusal means for the owner, from Google's error body. */
export function stateOf(status, body) {
  const details = body?.error?.details ?? [];
  const codes = details.flatMap((d) => [d?.reason, ...(d?.errors ?? []).flatMap((e) => Object.values(e?.errorCode ?? {}))]).filter(Boolean);
  const has = (...x) => x.some((c) => codes.includes(c));
  if (has('SERVICE_DISABLED')) return 'api_off';
  if (has('CLOUD_PROJECT_NOT_APPROVED_FOR_PRODUCTION', 'DEVELOPER_TOKEN_NOT_APPROVED', 'ACTION_NOT_PERMITTED')) return 'not_approved';
  if (has('USER_PERMISSION_DENIED', 'NOT_ADS_USER')) return 'no_access';
  if (has('CUSTOMER_NOT_ENABLED', 'CUSTOMER_NOT_FOUND')) return 'account';
  if (status === 429 || codes.some((c) => /^EXCESSIVE_|^RESOURCE_(TEMPORARILY_)?EXHAUSTED$/.test(c))) return 'busy';
  // Google's words can name the account, so only the codes go to the log.
  console.error('google ads', status, codes.join(' ').slice(0, 200));
  return 'down';
}

/** Every row of a report; one too long to finish is an error, never a short sum shown as the whole. */
async function report(query) {
  const token = await googleAccessToken(SCOPE);
  const rows = [];
  let pageToken;
  for (let page = 0; page < 20; page++) {
    const r = await fetch(`${API}/v26/customers/${CUSTOMER}/googleAds:search`, {
      method: 'POST',
      headers: { authorization: `Bearer ${token}`, 'content-type': 'application/json' },
      body: JSON.stringify({ query, ...(pageToken && { pageToken }) }),
      redirect: 'error',
      signal: AbortSignal.timeout(12_000),
    });
    const body = await r.json().catch(() => null);
    if (!r.ok || !body) throw new AdsState(stateOf(r.status, body));
    rows.push(...(body.results ?? []));
    pageToken = body.nextPageToken;
    if (!pageToken) return rows;
  }
  throw new Error('google ads: too many pages');
}

const dayIn = (zone) => new Intl.DateTimeFormat('en-CA', { timeZone: zone, year: 'numeric', month: '2-digit', day: '2-digit' }).format(new Date());

async function readAds(from) {
  const c = (await report('SELECT customer.descriptive_name, customer.currency_code, customer.time_zone FROM customer'))[0]?.customer;
  if (!/^[A-Z]{3}$/.test(c?.currencyCode ?? '') || !c.timeZone) throw new Error('google ads: no account');
  const today = dayIn(c.timeZone);
  const rows = from > today ? [] : await report(
    `SELECT campaign.id, campaign.name, segments.date, metrics.cost_micros, metrics.impressions, metrics.clicks, metrics.biddable_app_install_conversions FROM campaign WHERE segments.date BETWEEN '${from}' AND '${today}'`,
  );
  return {
    state: 'ok',
    account: c.descriptiveName ?? '',
    currency: c.currencyCode,
    zone: c.timeZone,
    today,
    // A figure that is 0 may be left out of Google's answer.
    rows: rows.map(({ campaign, segments, metrics: m = {} }) => ({
      day: segments.date,
      campaign_id: String(campaign.id),
      campaign: campaign.name ?? String(campaign.id),
      cost_micros: String(m.costMicros ?? 0),
      views: Number(m.impressions ?? 0),
      clicks: Number(m.clicks ?? 0),
      installs: Number(m.biddableAppInstallConversions ?? 0),
    })),
  };
}

export const googleAdsRoutes = {
  async 'GET /api/admin/ads/google'(req, url) {
    const me = await auth(req);
    if (me.role !== 'admin') throw new HttpError(403, 'Yönetici hesabı gerekli');
    const from = url.searchParams.get('from') ?? '';
    const at = /^\d{4}-\d\d-\d\d$/.test(from) ? Date.parse(`${from}T00:00:00Z`) : NaN;
    // The day goes into the report's query: only a real one, written as it was read.
    if (Number.isNaN(at) || new Date(at).toISOString().slice(0, 10) !== from || Date.now() - at > MAX_DAYS * 864e5) throw new HttpError(400, 'Geçersiz tarih');
    if (!env.GOOGLE_SERVICE_ACCOUNT) return { state: 'no_key' };
    try {
      return await readAds(from);
    } catch (e) {
      if (!(e instanceof AdsState)) console.error('google ads', String(e?.message ?? e).slice(0, 200));
      const email = String(JSON.parse(env.GOOGLE_SERVICE_ACCOUNT).client_email ?? '');
      return { state: e instanceof AdsState ? e.state : 'down', email, project: /@([^.]+)\.iam\./.exec(email)?.[1] ?? '' };
    }
  },
};
