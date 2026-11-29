// Aile liderliğinin yayıncılık hakkı biter (owners, 29 Nov 2026; Canlı ayarlar › Aile › family_owner_streamer_ends,
// streamer-rule.mjs, docs/YAYINCI_KURALLARI.md): SimilarClub Sistem tells the people the end day touches.
//
//   - A day is saved and hasn't come: everyone who leads a big enough family and is a streamer for no other reason
//     (streamer-rule.mjs familyOnlySql) hears from which day leading it stops making a streamer and that what they
//     earned stays theirs; a man also hears that Para Çek and selling diamonds to a Jeton Noktası end with it, a woman
//     that her own right to take money out stays. Whoever comes to lead such a family later hears it at the next
//     sweep, and a day moved again is told again with the new day.
//   - The day is taken away (back to the default, or saved empty): everyone whose last such notice told of an end day
//     hears that it was called off, or, when the day had already come, that leading a family counts again.
//
// One notice per person per save: its ref is `family-streamer:<live_settings id>`, so a second process or a retry
// never writes it twice. Nothing here moves money. Runs every FAMILY_STREAMER_SWEEP_MS (default 5 minutes).
import { db, env } from './core.mjs';
import { dayStartMs, dayWords, validate } from './live-registry.mjs';
import { LIVE_SAFE_MODE, live } from './live-settings.mjs';
import { familyOnlySql } from './streamer-rule.mjs';
import { systemNotice } from './system-notices.mjs';

const KEY = 'family_owner_streamer_ends';
const CATEGORY = 'streamer_rights';
const TITLE = '📢 Aile liderliği ve yayıncılık hakkı';
/** People told per sweep and kind: the rest are told at the next one. */
const BATCH = 500;

/** The newest save of the end day: { id, day ('YYYY-MM-DD' or null), at }, or null when it was never saved. */
async function lastSave() {
  const r = await db.query('SELECT id, value, created_at FROM live_settings WHERE key = $1 ORDER BY created_at DESC, id DESC LIMIT 1', [KEY]);
  if (!r.rowCount) return null;
  let day;
  try {
    day = validate(KEY, r.rows[0].value, { stored: true }) || null;
  } catch {
    // A value the registry no longer takes is not in effect (live-settings.mjs uses the default): no end day.
    day = null;
  }
  return { id: Number(r.rows[0].id), day, at: Date.parse(r.rows[0].created_at) };
}

/** The end day's notice to one person, for save `s` ('previous': the day an earlier notice told them, if another). */
function endsNotice(s, { id, gender, previous }) {
  const woman = gender === 'Kadın';
  const day = dayWords(s.day);
  return systemNotice({
    target: id,
    category: CATEGORY,
    ref: `family-streamer:${s.id}`,
    title: TITLE,
    body: [
      previous ? `Daha önce ${dayWords(previous)} olarak bildirilen tarih değişti.` : null,
      `${day} tarihinden itibaren (İstanbul saatiyle 00.00) aile liderliği yayıncılık hakkı vermeyecek.`,
      woman
        ? 'Bu tarihten sonra ücretli mesaj ve arama kazancın aile liderliğine bağlı olarak sürmez. Kadın hesap olarak para çekme hakkın devam eder.'
        : 'Bu tarihten sonra Para Çek, Jeton Noktası’na elmas bozdurma ve ücretli mesaj ile arama kazancı aile liderliğine bağlı olarak sürmez.',
      'Şimdiye kadar kazandığın elmaslar senin; hiçbiri silinmez.',
      woman ? null : `${day} tarihinden önce açtığın çekim talebi her zamanki gibi işlenir. Elmaslarını istediğin zaman Gelir › Çevir ile jetona da çevirebilirsin.`,
      'Ailen ve aile liderliğin olduğu gibi devam eder.',
    ]
      .filter(Boolean)
      .join('\n'),
    data: { kind: 'ends', endsOn: s.day, previous: previous ?? null, cashOut: woman ? 'stays' : 'ends', setting: s.id, status: 'info' },
    link: '/gelir',
  });
}

/** The notice that the end day `endsOn` an earlier notice told of was taken away by save `s`. */
function cancelNotice(s, { id, endsOn }) {
  const came = dayStartMs(endsOn) <= s.at;
  const members = live().familyCashoutMembers;
  return systemNotice({
    target: id,
    category: CATEGORY,
    ref: `family-streamer:${s.id}`,
    title: TITLE,
    body: (came
      ? [`${dayWords(endsOn)} tarihinde biten aile liderliği yayıncılık hakkı geri geldi.`, `En az ${members} üyeli ailenin lideri yeniden yayıncı sayılır.`]
      : [`${dayWords(endsOn)} için duyurulan değişiklik iptal edildi.`, 'Aile liderliği, kurallar sağlandığı sürece yayıncılık hakkı vermeye devam ediyor.']
    ).join('\n'),
    data: { kind: came ? 'restored' : 'cancelled', endsOn, setting: s.id, status: 'info' },
    link: '/gelir',
  });
}

/** The last notice of this kind each person got: a LATERAL over team_notices (target, category, created_at). */
const LAST = (who) =>
  `LEFT JOIN LATERAL (SELECT t.data FROM team_notices t WHERE t.target = ${who} AND t.category = '${CATEGORY}' AND t.ref LIKE 'family-streamer:%' ORDER BY t.id DESC LIMIT 1) last ON true`;

/** One sweep: tells whoever the newest save of the end day has not reached yet. Returns how many were written. */
export async function sweepFamilyStreamerNotices(now = Date.now()) {
  if (LIVE_SAFE_MODE) return 0;
  const s = await lastSave();
  if (!s) return 0;
  let sent = 0;
  if (s.day) {
    if (dayStartMs(s.day) <= now) return 0;
    const r = await db.query(
      // Aliases no subquery of familyOnlySql uses (o, f, m, a, s, w, l, x, d1, d2), so its own stay its own.
      `SELECT lead.user_id AS id, who.gender, last.data->>'kind' AS last_kind, last.data->>'endsOn' AS last_ends
         FROM family_members lead
         JOIN users who ON who.id = lead.user_id AND who.deleted_at IS NULL
         ${LAST('lead.user_id')}
        WHERE lead.role = 'owner' AND ${familyOnlySql('lead.user_id')}
          AND NOT coalesce(last.data->>'kind' = 'ends' AND last.data->>'endsOn' = $1, false)
        ORDER BY lead.user_id LIMIT ${BATCH}`,
      [s.day],
    );
    for (const x of r.rows) if (await endsNotice(s, { id: x.id, gender: x.gender, previous: x.last_kind === 'ends' ? x.last_ends : null })) sent++;
    return sent;
  }
  // Taken away: everyone whose last notice told of an end day hears it no longer holds.
  const r = await db.query(
    `SELECT l.target AS id, l.data->>'endsOn' AS ends_on
       FROM (SELECT DISTINCT ON (t.target) t.target, t.data FROM team_notices t
              WHERE t.category = '${CATEGORY}' AND t.ref LIKE 'family-streamer:%' ORDER BY t.target, t.id DESC) l
      WHERE l.data->>'kind' = 'ends' AND (l.data->>'setting')::bigint < $1
      ORDER BY l.target LIMIT ${BATCH}`,
    [s.id],
  );
  for (const x of r.rows) if (await cancelNotice(s, { id: x.id, endsOn: x.ends_on })) sent++;
  return sent;
}

let timer = null;
export function startFamilyStreamerSweep() {
  if (timer) return;
  let busy = false;
  const run = async () => {
    if (busy) return;
    busy = true;
    try {
      await sweepFamilyStreamerNotices();
    } catch (e) {
      console.error('family streamer sweep', e.message);
    } finally {
      busy = false;
    }
  };
  const every = Number(env.FAMILY_STREAMER_SWEEP_MS);
  timer = setInterval(run, Number.isFinite(every) && every >= 100 ? every : 5 * 60_000);
  timer.unref();
}
export function stopFamilyStreamerSweep() {
  clearInterval(timer);
  timer = null;
}
