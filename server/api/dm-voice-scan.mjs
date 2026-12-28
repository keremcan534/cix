// Sesli mesaj taraması (owners, 18 Dec 2026: sesli mesajla numara paylaşılıyor). A voice message is turned into text
// by OpenAI's speech-to-text (POST /v1/audio/transcriptions, the cheapest model, Turkish) and the text goes through the
// same contact filter as a typed message (contact-filter.mjs checkText). Only the recording goes, never a name or id.
//
//   - On send (messages.mjs): a hit is refused as a typed message is (400 contact_blocked, the same words, so older
//     apps show it too), counted in contact_refusals (place 'dm.voice', the words heard as its excerpt; sanctions.mjs
//     reads them for the automatic mute), and nothing is stored; the recording leaves the storage.
//   - The service down, slow (SCAN_TIMEOUT_MS) or refusing: the message goes through anyway and waits for a later
//     scan (messages.voice_scan_due, migration 298), retried by sweepVoiceScans with a growing wait, at most MAX_TRIES
//     times. A later hit takes the message back for both sides as Geri al does ("Bu mesaj geri alındı"; the file stays
//     for moderation and is no longer served, messages.mjs photoTakenBack) and counts the refusal. Chat never waits
//     for the service beyond the timeout.
//   - The family chat's voice notes (family-chat.mjs) are scanned on send too (place 'family.voice'); when the
//     service fails they go through without a later scan.
//
// It works when Canlı ayarlar dm_voice_scan_on is 1 (Birebir ve eşleşme › "Sesli mesaj taraması") and the server has
// OPENAI_API_KEY (a GitHub secret the owners add, written to .env by the deploy). The key is never logged or answered;
// GET /api/admin/dm-voice-scan says only whether it is set.
import { HttpError, auth, contactError, countRefusal, db, env } from './core.mjs';
import { checkText } from './contact-filter.mjs';
import { live } from './live-settings.mjs';
import { line } from './live-line.mjs';
import { keyOf, readStored } from './media.mjs';

/** OpenAI's cheapest file model on 18 Dec 2026 ($0.003 a minute); DM_VOICE_SCAN_MODEL may name another. */
export const DEFAULT_MODEL = 'gpt-4o-mini-transcribe';
const keyOfApi = () => String(env.OPENAI_API_KEY ?? '').trim();
const modelOf = () => String(env.DM_VOICE_SCAN_MODEL ?? '').trim() || DEFAULT_MODEL;
const urlOf = () => env.OPENAI_TRANSCRIBE_URL || 'https://api.openai.com/v1/audio/transcriptions';
const SCAN_TIMEOUT_MS = Math.max(100, Number(env.DM_VOICE_SCAN_TIMEOUT_MS) || 8_000);
/** The later scans: at most this many tries, waiting 1, 2, 4 … up to 60 minutes between them. */
export const MAX_TRIES = 10;
const VOICE_BYTES = 3 * 1024 * 1024;

/** Whether voice messages are scanned now: the switch on and the key there. */
export const voiceScanOn = () => live().dmVoiceScanOn === 1 && !!keyOfApi();

// What it did since the server started, for the panel (no words heard, no ids).
const stats = { scanned: 0, refused: 0, failed: 0, takenBack: 0 };
let lastProblem = null;
let lastOkAt = null;

/** The words OpenAI hears in an m4a recording; throws when it can't answer in time (no key: never called). */
export async function transcribe(buf) {
  const model = modelOf();
  const form = new FormData();
  form.append('file', new Blob([buf], { type: 'audio/mp4' }), 'voice.m4a');
  form.append('model', model);
  // The newer gpt-transcribe takes a list of languages; the older models a single hint.
  form.append(model.startsWith('gpt-transcribe') ? 'languages[]' : 'language', 'tr');
  form.append('response_format', 'json');
  const r = await fetch(urlOf(), { method: 'POST', headers: { authorization: `Bearer ${keyOfApi()}` }, body: form, signal: AbortSignal.timeout(SCAN_TIMEOUT_MS) });
  if (!r.ok) throw new Error(`status ${r.status}`);
  const j = await r.json().catch(() => null);
  if (typeof j?.text !== 'string') throw new Error('no text');
  return j.text;
}

/**
 * Scans one recording: { state: 'clean' }, { state: 'hit', category, text } (the words heard), or { state: 'failed' }
 * when the service could not answer. `allowPhone`: a Coins Bank account may share its phone number (as typed);
 * `noAsk`: asking for one is a hit too (contact-filter.mjs).
 */
export async function scanVoice(buf, { allowPhone = false, noAsk = false } = {}) {
  let said;
  try {
    said = await transcribe(buf);
  } catch (e) {
    stats.failed++;
    lastProblem = { at: new Date().toISOString(), detail: e?.name === 'TimeoutError' ? 'timeout' : String(e?.message ?? e).slice(0, 80) };
    return { state: 'failed' };
  }
  stats.scanned++;
  lastOkAt = new Date().toISOString();
  const r = checkText(said, undefined, { allowPhone, noAsk });
  if (r.ok) return { state: 'clean' };
  stats.refused++;
  return { state: 'hit', category: r.category, text: said };
}

/** The refusal for a hit on send, counted for `uid` at `place` (the same 400 a typed message gets). */
export async function voiceRefusal(uid, hit, place, to) {
  return contactError(hit.category, 'voice', await countRefusal(uid, hit.category, place, { text: hit.text, to }));
}

/**
 * The later scans: messages sent while the service failed (voice_scan_due), a few at a time, each claimed before it is
 * read so two sweeps never take the same one. Off (switch or key): they wait.
 */
export async function sweepVoiceScans(max = 10) {
  if (!voiceScanOn()) return 0;
  const due = (
    await db.query(
      `UPDATE messages m SET voice_scan_due = now() + interval '10 minutes'
         WHERE m.id IN (SELECT id FROM messages WHERE voice_scan_due <= now() ORDER BY voice_scan_due LIMIT $1 FOR UPDATE SKIP LOCKED)
       RETURNING m.id, m.sender, m.recipient, m.voice_url, m.voice_scan_tries, m.retracted_at, 
         (SELECT role = 'coins_bank' OR message_right_at IS NOT NULL FROM users WHERE id = m.sender) AS shares, (SELECT role = 'coins_bank' OR message_right_at IS NOT NULL FROM users WHERE id = m.recipient) AS to_shares`,
      [max],
    )
  ).rows;
  for (const m of due) {
    const done = () => db.query('UPDATE messages SET voice_scan_due = NULL WHERE id = $1', [m.id]);
    if (m.retracted_at || !m.voice_url) {
      await done();
      continue;
    }
    let s;
    try {
      const key = keyOf(m.voice_url, m.sender);
      s = key ? await scanVoice(await readStored(key, VOICE_BYTES), { allowPhone: m.shares === true, noAsk: !m.shares && !m.to_shares }) : { state: 'clean' };
    } catch {
      s = { state: 'failed' };
    }
    if (s.state === 'clean') await done();
    else if (s.state === 'failed') {
      const tries = Number(m.voice_scan_tries) + 1;
      await db.query(
        `UPDATE messages SET voice_scan_tries = $2::int, voice_scan_due = CASE WHEN $2::int >= $3::int THEN NULL ELSE now() + make_interval(mins => LEAST(60, power(2, $2::int - 1)::int)) END WHERE id = $1`,
        [m.id, tries, MAX_TRIES],
      );
    } else {
      // Taken back as Geri al does: it stays stored for moderation and reads "Bu mesaj geri alındı" for both.
      const r = await db.query('UPDATE messages SET retracted_at = coalesce(retracted_at, now()), voice_scan_due = NULL WHERE id = $1 RETURNING id', [m.id]);
      if (!r.rowCount) continue;
      stats.takenBack++;
      line([m.recipient], 'message_unsent', { from: m.sender, id: Number(m.id) });
      line([m.sender], 'message_unsent', { from: m.recipient, id: Number(m.id) });
      await countRefusal(m.sender, s.category, 'dm.voice', { text: s.text, to: m.recipient });
    }
  }
  return due.length;
}

let timer = null;
export function startVoiceScanSweep() {
  if (timer) return;
  const every = Number(env.VOICE_SCAN_SWEEP_MS);
  timer = setInterval(() => void sweepVoiceScans().catch((e) => console.error('voice scan sweep', e.message)), Number.isFinite(every) && every >= 100 ? every : 60_000);
  timer.unref();
}
export function stopVoiceScanSweep() {
  clearInterval(timer);
  timer = null;
}

/** What the panel shows: the switch, whether the key is set (never the key), the model, what waits and what it did. */
export async function voiceScanState(q = db) {
  const waiting = Number((await q.query('SELECT count(*)::int AS n FROM messages WHERE voice_scan_due IS NOT NULL')).rows[0].n);
  return { on: live().dmVoiceScanOn === 1, key: !!keyOfApi(), ready: voiceScanOn(), model: modelOf(), waiting, sinceStart: { ...stats }, lastOkAt, lastProblem };
}

export const voiceScanRoutes = {
  /** Staff: whether voice messages are scanned and what the scan did since the server started. */
  async 'GET /api/admin/dm-voice-scan'(req) {
    const u = await auth(req);
    if (u.role !== 'moderator' && u.role !== 'admin') throw new HttpError(403, 'Yetkili hesabı gerekli');
    return voiceScanState();
  },
};
