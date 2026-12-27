// Ana panel › SMS (Twilio) maliyeti (owners, 27 Dec 2026: "bunun masraflarını gösteren bir yer var mı"): what the
// sign-in codes cost, as Twilio itself bills them, and the balance left there.
//
//   GET /api/admin/economy/sms   (admin)
//     → { on, asOf, currency, balance, first, total, month, today, months, days }
//       a group: { cost, sms, verified, perSms }; months: + month 'YYYY-MM'; days (30): { day, cost, sms }
//
// `on` is false when the codes don't go through Twilio (sms.mjs SMS_PROVIDER). `cost` is all Twilio charged the
// account (the SMS and Verify's fee for each approved code), in the account's own currency; `perSms` is that over the
// SMS sent. Days and months are Twilio's (UTC). Read with the key that sends the codes, kept 5 minutes; Twilio not
// answering is a 502, never zeros (the balance alone missing is null). The account's id never leaves here. Read only.
import { HttpError, auth, env } from './core.mjs';
import { smsProvider } from './sms.mjs';

const KEEP_MS = Number(env.SMS_COST_CACHE_MS) || 5 * 60_000;
/** Days in the list. */
const DAYS = 30;

const n = (v) => (Number.isFinite(Number(v)) ? Number(v) : 0);
const money = (v) => Math.round(v * 100_000) / 100_000;

/** Twilio's usage records as the panel shows them; `day` is today in UTC. */
export function usageOf({ monthly, daily }, day) {
  const by = (rows, len, field) => {
    const m = new Map();
    for (const r of rows) {
      const k = String(r.start_date).slice(0, len);
      m.set(k, (m.get(k) ?? 0) + n(r[field]));
    }
    return m;
  };
  const group = (cost = 0, sms = 0, verified = 0) => ({ cost: money(cost), sms, verified, perSms: sms ? money(cost / sms) : null });
  const mc = by(monthly.cost, 7, 'price');
  const ms = by(monthly.sms, 7, 'count');
  const mv = by(monthly.verified, 7, 'count');
  const dc = by(daily.cost, 10, 'price');
  const ds = by(daily.sms, 10, 'count');
  const newest = (...maps) => [...new Set(maps.flatMap((m) => [...m.keys()]))].sort().reverse();
  const sum = (m) => [...m.values()].reduce((a, b) => a + b, 0);
  const months = newest(mc, ms, mv).map((month) => ({ month, ...group(mc.get(month), ms.get(month), mv.get(month)) }));
  return {
    first: [...monthly.cost, ...monthly.sms].map((r) => String(r.start_date)).sort()[0] ?? null,
    total: group(sum(mc), sum(ms), sum(mv)),
    month: group(mc.get(day.slice(0, 7)), ms.get(day.slice(0, 7)), mv.get(day.slice(0, 7))),
    today: { cost: money(dc.get(day) ?? 0), sms: ds.get(day) ?? 0 },
    months,
    days: newest(dc, ds).slice(0, DAYS).map((d) => ({ day: d, cost: money(dc.get(d) ?? 0), sms: ds.get(d) ?? 0 })),
  };
}

// TWILIO_API_URL: a test stand-in for Twilio (test/sms-cost.test.mjs); never set on a real server.
async function twilioGet(path) {
  const r = await fetch(`${env.TWILIO_API_URL || 'https://api.twilio.com'}/2010-04-01/Accounts/${env.TWILIO_SID}/${path}`, {
    headers: { authorization: `Basic ${Buffer.from(`${env.TWILIO_SID}:${env.TWILIO_TOKEN}`).toString('base64')}` },
    signal: AbortSignal.timeout(10_000),
  });
  if (!r.ok) throw new Error(`twilio usage ${path.split('?')[0]} ${r.status}`);
  return r.json();
}
const records = async (span, category) => (await twilioGet(`Usage/Records/${span}.json?Category=${category}&PageSize=${span === 'Daily' ? DAYS : 1000}`)).usage_records ?? [];

async function read() {
  const [balance, cost, sms, verified, dayCost, daySms] = await Promise.all([
    twilioGet('Balance.json').catch((e) => (console.error('twilio balance', e?.message), null)),
    records('Monthly', 'totalprice'),
    records('Monthly', 'sms'),
    records('Monthly', 'authy-phone-verifications'),
    records('Daily', 'totalprice'),
    records('Daily', 'sms'),
  ]);
  const now = new Date();
  const left = Number(balance?.balance);
  return {
    on: true,
    asOf: now.toISOString(),
    currency: String(balance?.currency ?? cost[0]?.price_unit ?? 'usd').toUpperCase(),
    balance: balance && Number.isFinite(left) ? Math.round(left * 100) / 100 : null,
    ...usageOf({ monthly: { cost, sms, verified }, daily: { cost: dayCost, sms: daySms } }, now.toISOString().slice(0, 10)),
  };
}

let kept = { at: 0, value: null };
export const smsCostRoutes = {
  async 'GET /api/admin/economy/sms'(req) {
    const me = await auth(req);
    if (me.role !== 'admin') throw new HttpError(403, 'Yönetici hesabı gerekli');
    if (!smsProvider.startsWith('twilio') || !env.TWILIO_SID || !env.TWILIO_TOKEN) return { on: false };
    // The promise is kept, so windows opened together ask Twilio once; a failure is kept as long too.
    if (!kept.value || Date.now() - kept.at >= KEEP_MS) kept = { at: Date.now(), value: read() };
    try {
      return await kept.value;
    } catch (e) {
      console.error('sms cost', String(e?.message ?? e).slice(0, 200));
      throw new HttpError(502, 'Twilio şu an yanıt vermiyor, birkaç dakika sonra tekrar dene');
    }
  },
};
