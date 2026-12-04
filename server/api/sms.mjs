// Sending the sign-in code by SMS. The provider is chosen with SMS_PROVIDER in the server's .env:
//
//   netgsm  NETGSM_USER, NETGSM_PASS, NETGSM_HEADER (approved sender name)   Netgsm REST v2
//   twilio  TWILIO_SID, TWILIO_TOKEN, TWILIO_FROM (number or MG… service id)  Twilio Messages API
//   twilio-verify  TWILIO_SID, TWILIO_TOKEN, TWILIO_VERIFY_SID (VA…), TWILIO_VERIFY_CHANNELS  Twilio Verify: Twilio makes
//           and checks the code itself (checkByProvider), on the channels in order (default sms; "whatsapp,sms"
//           once the WhatsApp sender is approved: a channel that fails falls back to the next)
//   log     writes "otp <phone> <code>" to the API log; for tests and a private staging server only
//
// Without SMS_PROVIDER, phone sign-in answers 503 and the app keeps the development sign-in.
import { HttpError, env } from './core.mjs';

export const smsProvider = env.SMS_PROVIDER ?? '';
/** The providers that send codes; with twilio-verify the provider also checks them (checkByProvider). */
export const SMS_PROVIDERS = ['netgsm', 'twilio', 'twilio-verify', 'log'];
/** True when the code is the provider's own: ours is not sent, and the provider says whether a code is right. */
export const codeByProvider = smsProvider === 'twilio-verify';

const text = (code) => `Similar Club giriş kodun: ${code}. Kodu kimseyle paylaşma.`;

async function netgsm(phone, code) {
  const auth = Buffer.from(`${env.NETGSM_USER}:${env.NETGSM_PASS}`).toString('base64');
  const r = await fetch('https://api.netgsm.com.tr/sms/rest/v2/send', {
    method: 'POST',
    headers: { authorization: `Basic ${auth}`, 'content-type': 'application/json' },
    // Netgsm wants the number without "+".
    body: JSON.stringify({ msgheader: env.NETGSM_HEADER, encoding: 'TR', messages: [{ msg: text(code), no: phone.replace(/^\+/, '') }] }),
    signal: AbortSignal.timeout(10_000),
  });
  const j = await r.json().catch(() => ({}));
  if (!r.ok || j.code !== '00') throw new Error(`netgsm ${r.status} ${j.code ?? ''} ${j.description ?? ''}`);
}

async function twilio(phone, code) {
  const from = env.TWILIO_FROM ?? '';
  const body = new URLSearchParams({ To: phone, Body: text(code), ...(from.startsWith('MG') ? { MessagingServiceSid: from } : { From: from }) });
  const r = await fetch(`https://api.twilio.com/2010-04-01/Accounts/${env.TWILIO_SID}/Messages.json`, {
    method: 'POST',
    headers: { authorization: `Basic ${Buffer.from(`${env.TWILIO_SID}:${env.TWILIO_TOKEN}`).toString('base64')}`, 'content-type': 'application/x-www-form-urlencoded' },
    body,
    signal: AbortSignal.timeout(10_000),
  });
  if (!r.ok) throw new Error(`twilio ${r.status} ${(await r.text()).slice(0, 200)}`);
}

const twilioAuth = () => `Basic ${Buffer.from(`${env.TWILIO_SID}:${env.TWILIO_TOKEN}`).toString('base64')}`;
// TWILIO_VERIFY_URL: a test stand-in for Twilio (test/twilio-verify.test.mjs); never set on a real server.
const verifyUrl = (p) => `${env.TWILIO_VERIFY_URL || 'https://verify.twilio.com'}/v2/Services/${env.TWILIO_VERIFY_SID}/${p}`;
const verifyChannels = () =>
  (env.TWILIO_VERIFY_CHANNELS || 'sms')
    .split(',')
    .map((c) => c.trim())
    .filter((c) => c === 'sms' || c === 'whatsapp');

async function verifyPost(p, form) {
  return fetch(verifyUrl(p), {
    method: 'POST',
    headers: { authorization: twilioAuth(), 'content-type': 'application/x-www-form-urlencoded' },
    body: new URLSearchParams(form),
    signal: AbortSignal.timeout(10_000),
  });
}

/** Twilio Verify sends its own code: on each channel in order until one takes it. */
async function twilioVerify(phone) {
  let last = null;
  for (const channel of verifyChannels()) {
    const r = await verifyPost('Verifications', { To: phone, Channel: channel, Locale: 'tr' });
    if (r.ok) return;
    last = new Error(`twilio verify ${channel} ${r.status} ${(await r.text()).slice(0, 200)}`);
    console.error(String(last));
  }
  throw last ?? new Error('twilio verify: no channel (TWILIO_VERIFY_CHANNELS)');
}

/**
 * With twilio-verify: is `code` the one Twilio sent to `phone`? A wrong, used or expired code is false (Twilio
 * answers pending or 404); Twilio being down is a 502, so it doesn't count as a wrong code.
 */
export async function checkByProvider(phone, code) {
  let r;
  try {
    r = await verifyPost('VerificationCheck', { To: phone, Code: code });
  } catch (e) {
    console.error('sms check failed', String(e).slice(0, 300));
    throw new HttpError(502, 'Kod şu an kontrol edilemedi, biraz sonra tekrar dene');
  }
  if (r.status === 404) return false;
  if (!r.ok) {
    console.error('sms check failed', r.status, (await r.text()).slice(0, 200));
    throw new HttpError(502, 'Kod şu an kontrol edilemedi, biraz sonra tekrar dene');
  }
  const j = await r.json().catch(() => ({}));
  return j.status === 'approved';
}

/** Sends the code; a provider failure becomes a 502 the app can show, the details go to the log. */
export async function sendCode(phone, code) {
  try {
    if (smsProvider === 'netgsm') return await netgsm(phone, code);
    if (smsProvider === 'twilio') return await twilio(phone, code);
    if (smsProvider === 'twilio-verify') return await twilioVerify(phone);
    if (smsProvider === 'log') return void console.log(`otp ${phone} ${code}`);
  } catch (e) {
    console.error('sms failed', String(e).slice(0, 300));
    throw new HttpError(502, 'SMS gönderilemedi, biraz sonra tekrar dene');
  }
  throw new HttpError(503, 'Telefonla giriş henüz açık değil');
}
