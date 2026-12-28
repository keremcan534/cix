// Reklam şikâyeti (owners, 16 Dec 2026: "oda içerisinde biri gelip başka bir uygulamanın reklamını yaptığında …
// sistem karşı tarafı sustursun ve yöneticilere panelden uyarı düşsün"). Anyone may report a chat line (the app's
// Mesajı şikâyet et: a room's line or a direct message). After the report is written (social.mjs POST /api/report),
// the line is checked here: a word of Canlı ayarlar › Reklam şikâyeti (live().adTerms) or the contact filter's refusal
// makes it an ad. Then:
//   - a warning row (ad_alerts) that the panel shows as a red notice until each manager presses Gördüm;
//   - a direct message: the text is the server's own copy (report_messages), so one report mutes the sender;
//   - a room line: room chat never reaches the server, the text is the reporter's word, so the sender is muted only
//     once AD_ROOM_REPORTERS different people (default 2) reported an ad line of theirs inside AD_ROOM_WINDOW minutes
//     (default 10). One report alone is a warning for staff, nothing more (owners, 16 Dec 2026).
// The mute is the platform's own text mute covering DMs (mute_global_text + include_dm), reason 'advertising', made by
// the system, with the reported lines as its evidence: the person sees why and for how long and can appeal it. Its
// length is the advertising policy's step when that step is an automatic mute, else AD_MUTE_MINUTES (default 60).
// A direct message that only invites to another app ('başka bir yer kullanmak ister misin') is a warning without a
// report (adInviteAlert, hit_source 'invite'): it is sent and nobody is muted.
// Another app's name (rival-apps.mjs, Canlı ayarlar › Rakip uygulamalar; owners, 28 Dec 2026) is the same kind of
// warning wherever it is written (rivalAlert, hit_source 'rival'): the text the contact filter refused (`refused`), a
// room chat line the app stopped included, or one that went. Nobody is muted for it here.
// Staff are never muted; someone who already can't write gets no second mute (the warning still comes).
//
//   GET /api/admin/ad-alerts ?limit=50 → { alerts: [...], serverNow }   (sanction.view; the panel's Reklam notice)
import { HttpError, UUID, auth, db, env, int, refusalExcerpt } from './core.mjs';
import { adHit, adInvite, adTermsOf } from './ad-check.mjs';
import { live } from './live-settings.mjs';
import { rivalsIn } from './rival-apps.mjs';
import { applySanction, muteFor, permsOf, policyStep } from './sanctions.mjs';

const positive = (v, d) => {
  const n = Math.floor(Number(v));
  return Number.isFinite(n) && n > 0 ? n : d;
};
export const AD_MUTE_MINUTES = positive(env.AD_MUTE_MINUTES, 60);
export const AD_ROOM_REPORTERS = positive(env.AD_ROOM_REPORTERS, 2);
export const AD_ROOM_WINDOW = positive(env.AD_ROOM_WINDOW, 10);
const AD_REASON = 'advertising';
const MUTE_TYPES = ['mute_room_text', 'mute_global_text', 'mute_all'];
/** The longest mute a policy step may give here without a person (longer ones are staff's call). */
const AD_MUTE_MAX = 7 * 24 * 60;

const evidenceTime = new Intl.DateTimeFormat('tr-TR', { timeZone: 'Europe/Istanbul', day: '2-digit', month: '2-digit', year: 'numeric', hour: '2-digit', minute: '2-digit', second: '2-digit' });
const HIT_KIND = { phone: 'telefon numarası', iban: 'IBAN', payment: 'ödeme hesabı', email: 'e-posta', link: 'bağlantı', handle: 'kullanıcı adı', social: 'sosyal medya' };
const hitText = (source, hit) => (source === 'rival' ? `rakip uygulama: ${hit}` : source === 'invite' ? 'başka uygulamaya davet' : source === 'list' ? `"${hit}"` : `iletişim filtresi: ${HIT_KIND[hit] ?? hit}`);

/** The ad warnings' lines with their text, place and reporter: one query for the panel and the mute's evidence. */
const ALERT_SELECT = `
  SELECT a.id, a.report_id, a.reporter, a.place, a.hit_source, a.hit, a.refused, a.sanction_id, a.created_at, a.sender,
         coalesce(a.body, l.body, m.body) AS body, CASE WHEN a.body IS NULL THEN coalesce(l.said_at, m.sent_at) END AS said_at,
         su.name AS sender_name, su.public_no AS sender_no, su.deleted_at IS NOT NULL AS sender_deleted,
         ru.public_no AS reporter_no, a.recipient, tu.name AS recipient_name, tu.public_no AS recipient_no, tu.deleted_at IS NOT NULL AS recipient_deleted,
         rm.title AS room_title, ro.public_no AS room_owner_no,
         s.sanction_type, s.status AS sanction_status, s.expires_at AS sanction_until, s.revoked_at AS sanction_lifted
    FROM ad_alerts a
    LEFT JOIN report_lines l ON l.report_id = a.report_id
    LEFT JOIN report_messages m ON m.report_id = a.report_id
    JOIN users su ON su.id = a.sender
    LEFT JOIN users ru ON ru.id = a.reporter
    LEFT JOIN users tu ON tu.id = a.recipient
    LEFT JOIN rooms rm ON rm.id = a.room_id
    LEFT JOIN users ro ON ro.id = rm.owner
    LEFT JOIN user_sanctions s ON s.id = a.sanction_id`;

const evidenceLine = (x) => ({
  kind: 'message',
  content: [
    ['Reklam şikâyeti', evidenceTime.format(x.said_at ?? x.created_at), x.place === 'dm' ? 'Özel mesaj' : `Oda sohbeti${x.room_owner_no ? ` · Oda ${x.room_owner_no}` : ''}`, `Şikâyet eden ${x.reporter_no ?? '—'}`, hitText(x.hit_source, x.hit)].join(' · '),
    x.body ?? '(metin yok)',
  ].join('\n'),
});

/**
 * After a report of a chat line (social.mjs): checks it, writes the warning and mutes when the rule above says so.
 * `place` 'dm' (body = the server's copy) or 'room' (body = the reporter's); `picked`: one of several lines picked in
 * the report of a person (social.mjs), so the warning keeps its text itself. Answers { alert, muted } or null when
 * the line is no ad. Never throws at the report: the caller catches.
 */
export async function adReport({ reportId, reporter, sender, place, roomId = null, body, picked = false }) {
  if (!sender || sender === reporter) return null;
  const hit = adHit(body, adTermsOf(live().adTerms));
  if (!hit) return null;
  const who = (await db.query('SELECT role FROM users WHERE id = $1 AND deleted_at IS NULL', [sender])).rows[0];
  if (!who) return null;
  const alert = Number(
    (
      await db.query(
        `INSERT INTO ad_alerts (report_id, sender, reporter, place, room_id, hit_source, hit, recipient, body) VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9)
         ON CONFLICT (report_id) DO UPDATE SET place = EXCLUDED.place, room_id = EXCLUDED.room_id, hit_source = EXCLUDED.hit_source, hit = EXCLUDED.hit, recipient = EXCLUDED.recipient, body = EXCLUDED.body, created_at = now()
         RETURNING id`,
        // Only the one a direct message was sent to can report it (social.mjs): the reporter is whom it was written to.
        [reportId, sender, reporter, place, roomId, hit.source, hit.hit, place === 'dm' ? reporter : null, picked ? body.slice(0, 500) : null],
      )
    ).rows[0].id,
  );
  // Staff are never muted by the system (their warning is still worth a look).
  if (who.role === 'moderator' || who.role === 'admin') return { alert, muted: false };
  // The lines this mute is for: a direct message alone; in a room, every reporter's ad line of the window.
  const lines = (
    await db.query(
      place === 'dm'
        ? `${ALERT_SELECT} WHERE a.id = $1`
        : `${ALERT_SELECT} WHERE a.sender = $1 AND a.place = 'room' AND a.reporter IS NOT NULL AND a.sanction_id IS NULL AND a.created_at > now() - make_interval(mins => $2) ORDER BY a.id`,
      place === 'dm' ? [alert] : [sender, AD_ROOM_WINDOW],
    )
  ).rows;
  if (place === 'room' && new Set(lines.map((x) => x.reporter)).size < AD_ROOM_REPORTERS) return { alert, muted: false };
  // Already unable to write in DMs and room chat (a mute of the system's or staff's): nothing to add.
  if ((await muteFor(sender, 'dm')) && (await muteFor(sender, 'room_text', null))) return { alert, muted: false };
  const step = await policyStep(sender, AD_REASON).catch(() => null);
  const byPolicy = step && step.auto && !step.requires_approval && MUTE_TYPES.includes(step.sanction_type) && step.minutes > 0 && step.minutes <= AD_MUTE_MAX;
  const minutes = byPolicy ? step.minutes : AD_MUTE_MINUTES;
  const [s] = await applySanction(
    { id: null, role: 'system' },
    {
      user: sender,
      type: 'mute_global_text',
      includeDm: true,
      reason: AD_REASON,
      minutes,
      source: 'auto',
      reportId,
      policyStep: byPolicy ? step.step : null,
      effectLater: true,
      evidence: lines.map(evidenceLine),
      note: place === 'dm' ? 'Özel mesajda başka uygulama reklamı (şikâyet edilen mesaj sunucudaki kopyasıyla denetlendi)' : `Oda sohbetinde başka uygulama reklamı: ${AD_ROOM_WINDOW} dakikada ${new Set(lines.map((x) => x.reporter)).size} farklı kişi şikâyet etti`,
      // Two reports at the same moment make one mute.
      guard: async (c) => {
        await c.query("SELECT pg_advisory_xact_lock(hashtext('ad-auto-mute'), hashtext($1))", [sender]);
        const fresh = await c.query("SELECT 1 FROM user_sanctions WHERE user_id = $1 AND reason_code = $2 AND source = 'auto' AND created_at > now() - interval '1 minute'", [sender, AD_REASON]);
        return !fresh.rowCount;
      },
    },
  );
  if (!s) return { alert, muted: false };
  await db.query('UPDATE ad_alerts SET sanction_id = $1 WHERE id = ANY($2::bigint[]) AND sanction_id IS NULL', [s.id, lines.map((x) => x.id)]);
  return { alert, muted: true, sanction: Number(s.id) };
}

/**
 * A direct message that invites the other person to another app (ad-check.mjs adInvite; owners, 19 Dec 2026): the
 * message is sent and nobody is muted, staff get a warning with the line and whom (`to`) it was written to, and
 * decide. One per sender a day, none for staff and Coins Bank accounts. Never throws at the message: the caller catches.
 */
export async function adInviteAlert(sender, body, to) {
  if (sender.role === 'moderator' || sender.role === 'admin' || sender.role === 'coins_bank' || !adInvite(body)) return null;
  const r = await db.query(
    `INSERT INTO ad_alerts (sender, place, hit_source, hit, body, recipient)
     VALUES ($1, 'dm', 'invite', 'invite', $2, $3)
     ON CONFLICT (sender, ((created_at AT TIME ZONE 'Europe/Istanbul')::date)) WHERE hit_source = 'invite' DO NOTHING
     RETURNING id`,
    [sender.id, body.slice(0, 500), to],
  );
  return r.rows[0] ? Number(r.rows[0].id) : null;
}

/** Where a text was written, as the warning keeps it: the first part of the filter's place ('room.chat' → room). */
const RIVAL_PLACES = { dm: 'dm', room: 'room', family: 'family', agency: 'agency', moment: 'moment', profile: 'profile', signin: 'profile' };
/** Most apps one text gives a warning for (a list of names is one advert, not ten). */
const RIVAL_PER_TEXT = 3;

/**
 * Another app's name in a text (rival-apps.mjs; owners, 28 Dec 2026): staff get a warning with the text, where and to
 * whom it was written, and whether it went (`refused`: the contact filter stopped it). One per sender and app a day,
 * none for staff and Coins Bank accounts; nobody is muted here. `place`: the filter's place ('dm.rival', 'room.chat').
 * Answers the names warned about. The caller neither waits nor fails (core.mjs rivalNamed).
 */
export async function rivalAlert({ sender, text, place, room = null, to = null, refused = false }) {
  const list = live().rivalApps;
  const said = typeof text === 'string' ? text : '';
  // A song's title is no talk.
  if (!list || !said.trim() || place === 'room.music') return [];
  // 'Uygulama' … 'Zili': the lines were kept together, the last one is the name (messages.mjs assertNoRivalName).
  const names = place === 'dm.rival' ? rivalsIn(said.slice(said.lastIndexOf('\n') + 1), list, { appTalk: true }) : rivalsIn(said, list);
  if (!names.length) return [];
  const r = await db.query(
    `INSERT INTO ad_alerts (sender, place, room_id, hit_source, hit, body, recipient, refused)
     SELECT u.id, $2, (SELECT id FROM rooms WHERE id = $3::uuid), 'rival', n.name, $5, (SELECT id FROM users WHERE id = $6::uuid), $7
       FROM users u, unnest($4::text[]) n(name)
      WHERE u.id = $1 AND u.deleted_at IS NULL AND u.role NOT IN ('moderator', 'admin', 'coins_bank')
     ON CONFLICT (sender, hit, ((created_at AT TIME ZONE 'Europe/Istanbul')::date)) WHERE hit_source = 'rival' DO NOTHING
     RETURNING hit`,
    [sender, RIVAL_PLACES[String(place).split('.')[0]] ?? 'other', UUID.test(room ?? '') ? room : null, names.slice(0, RIVAL_PER_TEXT), refusalExcerpt(said), to, refused],
  );
  return r.rows.map((x) => x.hit);
}

/** A warning as the panel shows it (people by their public 8-digit number, never a UUID). */
function alertView(x, waitingFor) {
  return {
    id: Number(x.id),
    at: x.created_at,
    saidAt: x.said_at,
    place: x.place,
    text: x.body,
    hit: { source: x.hit_source, word: x.hit, label: hitText(x.hit_source, x.hit) },
    sender: { name: x.sender_name, publicNo: x.sender_no, deleted: x.sender_deleted },
    // The text never reached anyone: the contact filter stopped it (migration 340; another app's name).
    refused: x.refused,
    // Whom a direct message was written to (migration 305); null for a room line or when it can no longer be told.
    recipient: x.recipient ? { name: x.recipient_name, publicNo: x.recipient_no, deleted: x.recipient_deleted } : null,
    reporterNo: x.reporter_no,
    room: x.place === 'room' ? { title: x.room_title ?? null, ownerNo: x.room_owner_no ?? null } : null,
    sanction: x.sanction_id ? { id: Number(x.sanction_id), type: x.sanction_type, status: x.sanction_status, until: x.sanction_until, lifted: x.sanction_lifted } : null,
    // A room line still waiting for another reporter before the system mutes (0 once muted or past the window).
    waitingFor,
  };
}

export const adReportRoutes = {
  async 'GET /api/admin/ad-alerts'(req, url) {
    const u = await auth(req);
    if (!(await permsOf(u)).has('sanction.view')) throw new HttpError(403, 'Bu işlem için yaptırım yetkin yok');
    // From the address it is text (the panel asks ?limit=50): read as a number, or every call is a 400.
    const n = int(Number(url.searchParams.get('limit') ?? 50), 1, 200);
    if (n === null) throw new HttpError(400, 'Geçersiz sayı');
    const rows = (await db.query(`${ALERT_SELECT} ORDER BY a.id DESC LIMIT $1`, [n])).rows;
    // How many reporters each sender's open room window has (for "1 kişi daha şikâyet ederse susturulur").
    const open = (
      await db.query(
        `SELECT a.sender, count(DISTINCT a.reporter)::int AS n FROM ad_alerts a
          WHERE a.place = 'room' AND a.reporter IS NOT NULL AND a.sanction_id IS NULL AND a.created_at > now() - make_interval(mins => $1) GROUP BY a.sender`,
        [AD_ROOM_WINDOW],
      )
    ).rows;
    const reporters = new Map(open.map((x) => [x.sender, x.n]));
    const recent = (x) => Date.now() - new Date(x.created_at).getTime() < AD_ROOM_WINDOW * 60_000;
    return {
      alerts: rows.map((x) => alertView(x, x.place === 'room' && x.reporter && !x.sanction_id && recent(x) ? Math.max(0, AD_ROOM_REPORTERS - (reporters.get(x.sender) ?? 0)) : 0)),
      rule: { roomReporters: AD_ROOM_REPORTERS, roomWindowMinutes: AD_ROOM_WINDOW, muteMinutes: AD_MUTE_MINUTES },
      serverNow: new Date().toISOString(),
    };
  },
};
