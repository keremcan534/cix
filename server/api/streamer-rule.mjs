// Who is a streamer and who may take money out of the app (the owners' rules, 18 Nov 2026, docs/YAYINCI_KURALLARI.md).
//
// A streamer: an agency's owner and the owner of a family of at least `family_cashout_members` people, whatever their
// gender; a woman with an approved place in an agency; a woman held by the centre, who chose no agency in the first
// pick_days days after signing up or left one (agency-ops.mjs streamerState calls her "held").
// Taking money out (Para Çek, and selling diamonds to a Jeton Noktası): women, agency owners and those family owners,
// and agency assistants while their assignment runs and was accepted, in an approved agency (owners, 15 Dec 2026: men
// may be assistants, bring streamers and cash out what they earn). An assistant who is no longer one can't.
// Family owners only until Canlı ayarlar › Aile › family_owner_streamer_ends, when one is set (owners, 29 Nov 2026):
// from that day (00:00 in Istanbul) leading a family makes nobody a streamer. What was earned stays: diamonds are never
// touched, a withdrawal asked for before the day is decided as any other, and a paid message or call that started
// before it settles as it started (message-holds.mjs and calls keep their earner). family-streamer.mjs tells them.
// A man's account can't, and neither can an account that has not said its gender (a man could otherwise just not say).
// Çevir (diamonds into coins) stays open to everyone: nothing leaves the app. A Jeton Noktası account keeps selling
// coins: management gave it that role.
// Ekip test hesabı (crew-rule.mjs, docs/EKIP_TEST.md): in the role "Yayıncı" it is a streamer at once, no face check and
// no days to wait; it never takes money out, never holds a phone's streamer place and is never held by the centre.
// When Canlı ayarlar › Kimlik doğrulama require it (verify_payout_required) and the provider is set up, taking money
// out also needs an approved face check (verify.mjs: the live selfie; a woman's verification counts), and so does an
// agency's payout (its owner's). Owners, 11 Dec 2026: the face check, not the ID document (it was the ID check before).
import { HttpError, canSignIn, env } from './core.mjs';
import { live } from './live-settings.mjs';
import { CREW_ACCOUNT_CODE, CREW_CASH_WHY, crewRoleSql, crewSql, notCrew } from './crew-rule.mjs';
import { dayStartMs, dayWords } from './live-registry.mjs';
import { providerReady } from './verify-rules.mjs';
import { WOMAN_CODE, WOMAN_WHY, heldDay, womanOk, womanSql } from './woman-rule.mjs';

/**
 * Whether money out needs an approved face check now: the switch is on and the provider has its keys. (The name stays
 * from when it was the ID check; the code apps read is still 'id_required', which opens Kimlik Doğrulamam.)
 */
export const idRequired = () => live().verifyPayout === 1 && providerReady(env, 'face');
/** The sentence an account without the check hears (older apps show it as it is). */
export const ID_WHY = 'Para çekmek için önce yüz doğrulamasını yap (canlı selfie): Ben › Kimlik Doğrulamam. Bu bölümü göremiyorsan uygulamanı güncelle.';
/** An approved face check of the account, or its woman verification (a face check or staff's decision). */
const ID_OK = "(u.woman_verified_at IS NOT NULL OR EXISTS (SELECT 1 FROM identity_checks i WHERE i.user_id = u.id AND i.kind = 'face' AND i.status = 'approved'))";

/** streamer_policy.pick_days as last saved (agency-lib.mjs DEFAULTS: 3). */
const PICK_DAYS = `coalesce((SELECT (p.value->>'pick_days')::int FROM agency_settings p WHERE p.key = 'streamer_policy' ORDER BY p.created_at DESC, p.id DESC LIMIT 1), 3)`;

/**
 * One streamer per phone (owners, 26 Nov 2026): whether another account seen on a phone account `x` was used on
 * (device_accounts; a reinstall or a reset is the same device) already holds the phone's streamer place: it streams
 * for an agency, owns one, or is a woman account opened there before `x` (she holds it from the start, whether the
 * centre holds her yet or not). Such an `x` stays an ordinary user: no "Yayıncı ol", no agency, never held.
 * A test account neither holds the place nor loses it.
 */
export const deviceTakenSql = (x) =>
  `EXISTS (SELECT 1 FROM device_accounts d1 JOIN device_accounts d2 ON d2.device_id = d1.device_id AND d2.user_id <> d1.user_id
             JOIN users o ON o.id = d2.user_id AND o.deleted_at IS NULL AND ${notCrew('o.id')}
            WHERE d1.user_id = ${x} AND ${notCrew('d1.user_id')}
              AND (EXISTS (SELECT 1 FROM agency_streamers s WHERE s.streamer_id = o.id AND s.ended_at IS NULL)
                   OR EXISTS (SELECT 1 FROM agencies a WHERE a.owner_id = o.id AND a.status = 'approved')
                   OR (${womanSql('o')} AND o.created_at < (SELECT x.created_at FROM users x WHERE x.id = ${x}))))`;

/**
 * The account that holds the phone's streamer place for account `x` (deviceTakenSql's reason), as its public number,
 * or NULL: Yönetim › Kullanıcılar shows why "Yayıncı ol" is missing (owners, 12 Dec 2026: "panelde görsem").
 */
export const deviceHolderSql = (x) =>
  `(SELECT o.public_no FROM device_accounts d1 JOIN device_accounts d2 ON d2.device_id = d1.device_id AND d2.user_id <> d1.user_id
             JOIN users o ON o.id = d2.user_id AND o.deleted_at IS NULL AND ${notCrew('o.id')}
            WHERE d1.user_id = ${x} AND ${notCrew('d1.user_id')}
              AND (EXISTS (SELECT 1 FROM agency_streamers s WHERE s.streamer_id = o.id AND s.ended_at IS NULL)
                   OR EXISTS (SELECT 1 FROM agencies a WHERE a.owner_id = o.id AND a.status = 'approved')
                   OR (${womanSql('o')} AND o.created_at < (SELECT x.created_at FROM users x WHERE x.id = ${x})))
            ORDER BY o.created_at LIMIT 1)`;

/** Whether account `x` (an SQL expression) owns an approved agency. */
export const agencyOwnerSql = (x) => `EXISTS (SELECT 1 FROM agencies a WHERE a.owner_id = ${x} AND a.status = 'approved')`;

/** Whether account `x` is an agency assistant now: accepted, not ended, in an approved agency (agency-assistants.mjs). */
export const agencyAssistantSql = (x) =>
  `EXISTS (SELECT 1 FROM agency_assistants s JOIN agencies g ON g.id = s.agency_id WHERE s.user_id = ${x} AND s.accepted_at IS NOT NULL AND s.ended_at IS NULL AND g.status = 'approved')`;

/** Whether account `x` streams for an agency now (contract approved). */
export const agencyStreamerSql = (x) => `EXISTS (SELECT 1 FROM agency_streamers s WHERE s.streamer_id = ${x} AND s.ended_at IS NULL AND s.contract = 'approved')`;

/**
 * Whether account `x` is an approved streamer ("onaylı yayıncı"): a woman whose contract is approved in an approved
 * agency (or a test account in the role "Yayıncı"). From the day earnings need the check (woman_earn_from), verified
 * too. Narrower than streamerSql: not a woman the centre holds, not one who only owns an agency or leads a family.
 */
export const approvedStreamerSql = (x) =>
  `(EXISTS (SELECT 1 FROM agency_streamers s JOIN agencies g ON g.id = s.agency_id JOIN users w ON w.id = s.streamer_id
            WHERE s.streamer_id = ${x} AND s.ended_at IS NULL AND s.contract = 'approved' AND g.status = 'approved' AND ${womanSql('w', heldDay())})
    OR ${crewRoleSql(x, 'host')})`;

/** The day leading a family stops making a streamer ('YYYY-MM-DD', Canlı ayarlar family_owner_streamer_ends), or null. */
export const familyStreamerEnds = () => live().familyOwnerStreamerEnds ?? null;
/** Whether that day has begun (00:00 in Istanbul) at `now`. */
export function familyStreamerEnded(now = Date.now()) {
  const d = familyStreamerEnds();
  return !!d && now >= dayStartMs(d);
}

/** Whether account `x` leads an open family that is big enough (Canlı ayarlar family_cashout_members), whatever the end day. */
export const leadsFamilySql = (x, members = live().familyCashoutMembers) =>
  `EXISTS (SELECT 1 FROM family_members o JOIN families f ON f.id = o.family_id AND f.closed_at IS NULL
            WHERE o.user_id = ${x} AND o.role = 'owner' AND (SELECT count(*) FROM family_members m WHERE m.family_id = o.family_id) >= ${Number(members)})`;

/** Whether leading a family makes account `x` a streamer now: it leads a big enough one and the end day hasn't come. */
export const familyOwnerSql = (x, members = live().familyCashoutMembers, now = Date.now()) => (familyStreamerEnded(now) ? 'false' : leadsFamilySql(x, members));

/**
 * Whether account `x` is a woman the centre holds at instant `at` (SQL; the yönetim yayıncısı): in no agency then,
 * and either never in one and past her days to pick one after signing up, or out of one: at once when it ended for
 * any reason but inactivity; after an inactivity drop (agency-activity.mjs, 60 days offline) only once she came back
 * and her days to pick one again from her return passed without joining one (owners, 24 Nov 2026). Unverified, she stops
 * being one on the day earnings need the check (woman_earn_from) when it is set, else with woman_verify_from; `now` (ms)
 * decides whether that day has begun.
 */
export const heldWomanAtSql = (x, at, now = Date.now()) =>
  `EXISTS (SELECT 1 FROM users w WHERE w.id = ${x} AND ${womanSql('w', heldDay(), now)} AND ${canSignIn('w')} AND ${notCrew('w.id')} AND NOT ${deviceTakenSql('w.id')}
              AND NOT EXISTS (SELECT 1 FROM agency_streamers l WHERE l.streamer_id = w.id AND l.joined_at < ${at} AND (l.ended_at IS NULL OR l.ended_at >= ${at}))
              AND CASE WHEN EXISTS (SELECT 1 FROM agency_streamers l WHERE l.streamer_id = w.id AND l.joined_at < ${at})
                       THEN (SELECT l.end_reason IS DISTINCT FROM 'inactive' OR (l.returned_at IS NOT NULL AND l.returned_at <= ${at} - make_interval(days => ${PICK_DAYS}))
                               FROM agency_streamers l WHERE l.streamer_id = w.id AND l.joined_at < ${at} ORDER BY l.joined_at DESC LIMIT 1)
                       ELSE ${PICK_DAYS} > 0 AND w.created_at <= ${at} - make_interval(days => ${PICK_DAYS}) END)`;

/** heldWomanAtSql now. */
export const heldWomanSql = (x) => heldWomanAtSql(x, 'now()');

/** Whether account `x` (an SQL expression) is a streamer now. */
export const streamerSql = (x) => `(${agencyStreamerSql(x)} OR ${agencyOwnerSql(x)} OR ${familyOwnerSql(x)} OR ${heldWomanSql(x)} OR ${crewRoleSql(x, 'host')})`;

/**
 * Whether account `x` leads a big enough family and is a streamer for no other reason: the people the end day
 * touches (family-streamer.mjs), whatever the day.
 */
export const familyOnlySql = (x, members = live().familyCashoutMembers) =>
  `(${leadsFamilySql(x, members)} AND NOT ${agencyOwnerSql(x)} AND NOT ${agencyStreamerSql(x)} AND NOT ${heldWomanSql(x)})`;

/**
 * What kind of streamer account `x` is, for staff (Yönetim › Kullanıcılar): 'agency' (a woman in an agency, contract
 * approved), 'management' (a woman the centre holds: the yönetim yayıncısı), 'agency_owner', 'family_owner'; null
 * when not a streamer. An agency owner who is also held counts as an owner.
 */
export const streamerKindSql = (x) =>
  `(CASE WHEN ${agencyOwnerSql(x)} THEN 'agency_owner'
         WHEN ${agencyStreamerSql(x)} THEN 'agency'
         WHEN ${heldWomanSql(x)} OR ${crewRoleSql(x, 'host')} THEN 'management'
         WHEN ${familyOwnerSql(x)} THEN 'family_owner' END)`;

/** Whether `uid` is a streamer now. */
export const isStreamer = async (q, uid) => (await q.query(`SELECT ${streamerSql('$1::uuid')} AS yes`, [uid])).rows[0].yes;

/**
 * Whether `uid` may take money out: { allowed, code, why, endsOn } (code and why are null when allowed). `endsOn`:
 * the day the right ends ('YYYY-MM-DD') when it comes only from leading a family and an end day is set, else null.
 * `id: false` leaves the ID check out (verify.mjs asks who may open one).
 */
export async function cashOutOf(q, uid, { id = true } = {}) {
  const members = live().familyCashoutMembers;
  const ends = familyStreamerEnds();
  const ended = familyStreamerEnded();
  const r = (await q.query(`SELECT u.gender, ${womanSql('u')} AS woman, u.role, ${agencyOwnerSql('u.id')} AS agency, ${leadsFamilySql('u.id', members)} AS leads, ${agencyAssistantSql('u.id')} AS assistant, ${ID_OK} AS id_ok, ${crewSql('u.id')} AS crew FROM users u WHERE u.id = $1`, [uid])).rows[0];
  if (!r) throw new HttpError(404, 'Kullanıcı bulunamadı');
  if (r.crew) return { allowed: false, code: CREW_ACCOUNT_CODE, why: CREW_CASH_WHY, endsOn: null };
  // A Coins Bank's diamonds are the ones hosts sold it (jeton.mjs sell-diamonds): it turns them into coins with Çevir,
  // never takes them out as money or sells them to another bank (owners, 29 Nov 2026).
  if (r.role === 'coins_bank') return { allowed: false, code: 'coins_bank', why: 'Coins Bank hesabındaki elmaslar çekilmez ve bozdurulmaz; Gelir › Çevir ile jetona çevrilir.', endsOn: null };
  const family = r.leads && !ended;
  if (r.agency || family || r.woman || r.assistant) {
    if (id && !r.id_ok && idRequired()) return { allowed: false, code: 'id_required', why: ID_WHY, endsOn: null };
    return { allowed: true, code: null, why: null, endsOn: !r.agency && !r.woman && !r.assistant && ends ? ends : null };
  }
  if (r.gender === 'Erkek') {
    return {
      allowed: false,
      code: 'men_no_cashout',
      why: !ended
        ? `Erkek hesaplar para çekemez ve elmas bozduramaz; ajans sahipleri, ajans asistanları ile en az ${members} üyeli ailenin sahibi hariç. Elmaslarını Çevir ile jetona çevirebilirsin.`
        : r.leads
          ? `Erkek hesaplar para çekemez ve elmas bozduramaz: aile liderlerinin bu hakkı ${dayWords(ends)} tarihinde sona erdi. Kazandığın elmaslar hesabında kalır, Çevir ile jetona çevirebilirsin; bu tarihten önce açtığın çekim talebi olduğu gibi işlenir.`
          : 'Erkek hesaplar para çekemez ve elmas bozduramaz; ajans sahipleri ve ajans asistanları hariç. Elmaslarını Çevir ile jetona çevirebilirsin.',
      endsOn: null,
    };
  }
  // A "Kadın" account before its face check (Kadın yüz doğrulaması, woman-rule.mjs).
  if (r.gender === 'Kadın') return { allowed: false, code: WOMAN_CODE, why: WOMAN_WHY, endsOn: null };
  return { allowed: false, code: 'gender_needed', why: 'Para çekmek için önce profilinden cinsiyetini seç.', endsOn: null };
}

/** Refuses (403, with the reason's code) someone who may not take money out; nothing has moved yet. */
export async function assertCashOut(q, uid) {
  const s = await cashOutOf(q, uid);
  if (!s.allowed) throw Object.assign(new HttpError(403, s.why), { extra: { code: s.code } });
}

/** Refuses (403 id_required) an agency's payout while its owner `ownerId` has no approved face check and one is required. */
export async function assertOwnerId(q, ownerId) {
  if (!idRequired()) return;
  const ok = (await q.query(`SELECT ${ID_OK} AS ok FROM users u WHERE u.id = $1`, [ownerId])).rows[0]?.ok;
  if (!ok) throw Object.assign(new HttpError(403, 'Ajans ödemesi için önce ajans sahibi yüz doğrulamasını yapmalı (canlı selfie): Ben › Kimlik Doğrulamam. Bu bölümü göremiyorsan uygulamanı güncelle.'), { extra: { code: 'id_required' } });
}

/** Refuses (403 woman_verify_needed) a "Kadın" account that doesn't count as a woman yet (woman-rule.mjs): `u` is its row. */
export function assertWoman(u) {
  if (u?.gender === 'Kadın' && !womanOk(u)) throw Object.assign(new HttpError(403, WOMAN_WHY), { extra: { code: WOMAN_CODE } });
}
