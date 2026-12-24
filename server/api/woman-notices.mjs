// Kadın yüz doğrulaması (owners, 30 Nov 2026; woman-rule.mjs): once Canlı ayarlar › woman_verify_from has a day, each
// "Kadın" account that hasn't verified hears it once from SimilarClub Sistem: from which day "Kadın" shows only after the
// face check, and where to do it. A day moved again is told again (the ref carries the day). Accounts that pick "Kadın"
// later hear it at the next sweep. Nothing here moves money. Runs every WOMAN_NOTICE_SWEEP_MS (default 5 minutes).
import { db, env } from './core.mjs';
import { sweepEarnNotices } from './earn-notices.mjs';
import { dayStartMs, dayWords } from './live-registry.mjs';
import { LIVE_SAFE_MODE, live } from './live-settings.mjs';
import { systemNotice } from './system-notices.mjs';

const CATEGORY = 'streamer_rights';
const TITLE = '📢 Kadın hesaplar için yüz doğrulaması';
/** People told per sweep: the rest at the next one. */
const BATCH = 500;
const refOf = (day) => `woman-verify:${day}`;

/** What one unverified woman reads for day `day` at `now`. */
export function womanNoticeBody(day, now = Date.now()) {
  const words = dayWords(day);
  return [
    dayStartMs(day) > now
      ? `${words} tarihinden itibaren (İstanbul saatiyle 00.00) profilde “Kadın” yalnız yüz doğrulaması yapmış hesaplarda görünecek.`
      : `${words} tarihinden beri profilde “Kadın” yalnız yüz doğrulaması yapmış hesaplarda görünüyor.`,
    'Doğrulama kısa bir canlı selfie: yüzün profil fotoğrafınla karşılaştırılır. Ben › Kimlik Doğrulamam › Doğrula.',
    'Doğrulamayan kadın hesaplar başkalarına cinsiyetsiz görünür; yayıncılık, para çekme ve Hemen Tanış doğrulayana kadar kapanır. Kazandığın elmaslar ve ajans sözleşmen olduğu gibi kalır.',
  ].join('\n');
}

/** One sweep: tells the unverified "Kadın" accounts the current day hasn't reached yet. Returns how many were written. */
export async function sweepWomanNotices(now = Date.now()) {
  if (LIVE_SAFE_MODE) return 0;
  const day = live().womanVerifyFrom;
  if (!day) return 0;
  const r = await db.query(
    `SELECT u.id FROM users u
      WHERE u.gender = 'Kadın' AND u.deleted_at IS NULL AND u.woman_verified_at IS NULL
        AND NOT EXISTS (SELECT 1 FROM team_notices t WHERE t.target = u.id AND t.ref = $1)
      ORDER BY u.id LIMIT ${BATCH}`,
    [refOf(day)],
  );
  let sent = 0;
  for (const x of r.rows) {
    const ok = await systemNotice({
      target: x.id,
      category: CATEGORY,
      ref: refOf(day),
      title: TITLE,
      body: womanNoticeBody(day, now),
      data: { kind: 'woman_verify', from: day, status: 'info' },
      link: '/kimlik-dogrulama',
    });
    if (ok) sent++;
  }
  return sent;
}

let timer = null;
export function startWomanNoticeSweep() {
  if (timer) return;
  let busy = false;
  const run = async () => {
    if (busy) return;
    busy = true;
    try {
      await sweepWomanNotices();
      await sweepEarnNotices();
    } catch (e) {
      console.error('woman notice sweep', e.message);
    } finally {
      busy = false;
    }
  };
  const every = Number(env.WOMAN_NOTICE_SWEEP_MS);
  timer = setInterval(run, Number.isFinite(every) && every >= 100 ? every : 5 * 60_000);
  timer.unref();
}
export function stopWomanNoticeSweep() {
  clearInterval(timer);
  timer = null;
}
