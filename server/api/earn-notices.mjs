// Doğrulamasız yayıncının kazancı (earning-rule.mjs): who hears of it from SimilarClub Sistem. These notices are how an
// app without the new cards learns it too. Every one links to Kimlik Doğrulamam. Nothing here moves money.
//   earn-soon:<day>     once, to every unverified streamer while the day set hasn't come: verify by then
//   earn-on:<day>       once, to every unverified streamer from that day on (also one who joins an agency later)
//   join-<one of those two>:<link>  the same news at once to one who has just joined an agency, instead of it
//   earn-blocked:<day>  at most once a day, on a day something of hers was not written: how much, and the total
// Swept with the woman check's own notices (woman-notices.mjs, every 5 minutes).
import { db } from './core.mjs';
import { checkStateSql, verifyOf } from './earning-rule.mjs';
import { dayWords, istanbulDay } from './live-registry.mjs';
import { LIVE_SAFE_MODE } from './live-settings.mjs';
import { heldWomanSql } from './streamer-rule.mjs';
import { systemNotice } from './system-notices.mjs';
import { earnDay, earnRuleOn } from './woman-rule.mjs';

/** People told per sweep and notice: the rest at the next one. */
const BATCH = 500;
const fmt = (n) => Number(n).toLocaleString('tr-TR');
const HOW = 'Doğrulama kısa bir canlı selfie: Ben › Kimlik Doğrulamam › Doğrula.';

/** What an unverified streamer reads: before the day, from it on, and on a day something was not written. */
export const earnTexts = {
  soon: (day) => ({
    title: `⏳ Kazancın için ${dayWords(day)} tarihine kadar doğrulan`,
    body: [`${dayWords(day)} tarihinden itibaren cinsiyet doğrulaması olmayan yayıncıların hediye, mesaj ve arama kazancı yazılmayacak, sonradan da verilmeyecek.`, HOW, 'Bugüne kadar kazandıkların sende kalır.'].join('\n'),
  }),
  on: () => ({
    title: '⚠️ Kazancın yazılmıyor',
    body: ['Cinsiyet doğrulamanı yapana kadar hediye, mesaj ve arama kazancın bakiyene eklenmez, sonradan da verilmez.', HOW, 'Önceden kazandıkların sende kalır.'].join('\n'),
  }),
  joined: (agency, day, blocked) => ({
    title: '🎉 Ajansa katıldın',
    body: [
      `${agency} ajansına yayıncı olarak katıldın.`,
      blocked
        ? 'Kazancının yazılması için cinsiyet doğrulamanı yap. Doğrulanmadan aldığın hediyeler bakiyene eklenmez, sonradan da verilmez.'
        : `Kazancının ${dayWords(day)} tarihinden sonra da yazılması için cinsiyet doğrulamanı yap. O günden sonra doğrulanmadan aldığın hediyeler bakiyene eklenmez, sonradan da verilmez.`,
      HOW,
    ].join('\n'),
  }),
  blocked: (today, total) => ({
    title: `⚠️ Bugün ${fmt(today)} elmas kazancın yazılmadı`,
    body: [`Cinsiyet doğrulaman olmadığı için bugün şu ana kadar ${fmt(today)} elmas bakiyene eklenmedi (toplam ${fmt(total)}).`, 'Doğrulandığın andan sonraki kazancın yazılır.', HOW].join('\n'),
  }),
};

const tell = (target, ref, text, data) =>
  systemNotice({ target, category: 'streamer_rights', ref, ...text, data: { kind: 'woman_earn', status: 'info', ...data }, link: '/kimlik-dogrulama' });

/** The ref of what is told once about day `day`: before it, and from it on. */
const refOf = (day, now) => `${earnRuleOn(now) ? 'earn-on' : 'earn-soon'}:${day}`;

/** Right after `uid` joined agency `name` (agency-ops.mjs linkStreamer; `link`: its row): nothing when her check is done or waits. */
export async function joinedNotice(uid, link, name) {
  const v = LIVE_SAFE_MODE ? null : await verifyOf(db, uid);
  if (!v || v.state === 'review' || v.state === 'waiting') return false;
  return tell(uid, `join-${refOf(v.day, Date.now())}:${link}`, earnTexts.joined(name, v.day, v.blocked), { from: v.day });
}

/** One sweep; returns how many notices were written. */
export async function sweepEarnNotices(now = Date.now()) {
  const day = earnDay();
  if (LIVE_SAFE_MODE || !day) return 0;
  const on = earnRuleOn(now);
  const ref = refOf(day, now);
  // Streamers only: in an agency, or held by the centre (from the day on an unverified one isn't held any more, but she
  // heard before it). One whose check waits for staff did her part.
  const r = await db.query(
    `SELECT u.id FROM users u
      WHERE u.gender = 'Kadın' AND u.woman_verified_at IS NULL AND u.deleted_at IS NULL
        AND NOT EXISTS (SELECT 1 FROM team_notices t WHERE t.target = u.id AND (t.ref = $1 OR starts_with(t.ref, 'join-' || $1 || ':')))
        AND ${checkStateSql('u')} NOT IN ('review', 'waiting')
        AND (EXISTS (SELECT 1 FROM agency_streamers s WHERE s.streamer_id = u.id AND s.ended_at IS NULL) OR ${heldWomanSql('u.id')})
      ORDER BY u.id LIMIT ${BATCH}`,
    [ref],
  );
  let sent = 0;
  for (const x of r.rows) if (await tell(x.id, ref, on ? earnTexts.on() : earnTexts.soon(day), { from: day })) sent++;
  if (!on) return sent;
  const today = `earn-blocked:${istanbulDay(now)}`;
  const b = await db.query(
    `SELECT n.user_id, sum(n.amount) AS today, (SELECT sum(x.amount) FROM unpaid_earnings x WHERE x.user_id = n.user_id) AS total
       FROM unpaid_earnings n JOIN users u ON u.id = n.user_id
      WHERE n.created_at >= date_trunc('day', now() AT TIME ZONE 'Europe/Istanbul') AT TIME ZONE 'Europe/Istanbul'
        AND u.deleted_at IS NULL AND ${checkStateSql('u')} NOT IN ('review', 'waiting')
        AND NOT EXISTS (SELECT 1 FROM team_notices t WHERE t.target = u.id AND t.ref = $1)
      GROUP BY n.user_id ORDER BY n.user_id LIMIT ${BATCH}`,
    [today],
  );
  for (const x of b.rows) if (await tell(x.user_id, today, earnTexts.blocked(x.today, x.total), { today: Number(x.today), total: Number(x.total) })) sent++;
  return sent;
}
