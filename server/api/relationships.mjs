// İlişki (the owners' "SimilarClub — Master Relationship System v1.0", docs/ILISKI_SISTEMI_PLAN.md), Faz 1: the
// relationship as the app and the panel read it. A relationship is an active Çift bond (bonds.mjs) with its two
// relationship_members rows (151); proposals, answers and ends go through POST /api/bonds/request|respond|withdraw|end,
// which every APK already calls (a newer one sends `gift` and `note` with a Çift request).
//
//   GET   /api/relationships/me                 → { relationship, incoming, outgoing, prefs, rules, proposalGifts }
//   GET   /api/relationships/of?user=           → { relationship }        (someone's, as others may see it; null: none
//                                                                             or hidden by either partner)
//   GET   /api/relationships/end-preview?id=    → { preview }              (what ending it ends and what stays)
//   GET   /api/relationships/prefs              → { prefs, shared }
//   PATCH /api/relationships/prefs  { showProfile?, … } → { prefs, shared }
//   GET   /api/relationships/levels             → { levels }               (Kalp Seviyeleri: İDP, unvan, açtığı haklar)
//   POST  /api/relationships/visit              → { today }                (I opened İlişki Merkezi today: the visit's İDP)
//   POST  /api/relationships/celebrated { id, level } → { seen }           (this phone played the level-up)
//   GET   /api/relationships/xp?offset=         → { events, next }          (İDP history, the two of us only)
//   GET   /api/relationships/rankings?board=&offset= → { board, period, rows, next, mine, weights, last }  (Faz 3)
//   GET   /api/relationships/memories?offset=&user= → { memories, next }   (Faz 4: ours, or someone's shared ones)
//   POST  /api/relationships/memories { text, cover, ref } → { memory }       (Lv3: waits for the partner's yes)
//   POST  /api/relationships/memories/approve { id } → { memory }
//   POST  /api/relationships/memories/delete { id } → { deleted }
//   POST  /api/relationships/profile { cover?, motto? } → { profile }       (asks the partner)
//   POST  /api/relationships/profile/answer { yes } → { profile }
//   GET   /api/relationships/collection          → { rings, awards, anniversaries }
//   GET   /api/admin/relationships?q=&status=&offset= → { relationships, total, next }   (panel: Kayıt inceleme)
//   GET   /api/admin/relationships/stats        → { stats }                                (panel: Özet)
//   POST  /api/admin/relationships/xp { id, amount, reason } → { event }                (panel: a correction, audited)
//   GET   /api/admin/relationships/rankings?board=&period= → { board, period, rows, closings }  (panel: Sıralama izleme)
//   POST  /api/admin/relationships/rankings/close { board, period } → { closed }       (panel: close a period, audited)
//   GET   /api/admin/relationships/memories?offset= → { memories, next }                 (panel: written memories)
//   GET   /api/admin/relationships/suspicious   → { couples }                                 (panel: Şüpheli hareketler)
//   POST  /api/admin/relationships/memories/delete { id, reason } → { deleted }         (panel: audited)
// Faz 2 (relationship-xp.mjs): my relationship carries its heart (Kalp Seviyesi, İDP, progress), today's İDP by
// source, the latest points, the rights it has and the next level's, and a level-up this phone hasn't played.
//
// People leave the server by their 8-digit number (publicNo) in the panel's lists; the app gets the ids it uses.
import { HttpError, auth, blockedBetween, clientIp, db, int, limit, publicNoOf, readJson, text, tx, userId } from './core.mjs';
import { line } from './live-line.mjs';
import { giftNameOf, proposalGifts } from './custom-gifts.mjs';
import { live } from './live-settings.mjs';
import { relRules, relationshipOf } from './relationship-core.mjs';
import { FREE_PROPOSAL, FREE_PROPOSAL_NAME, PREF_FIELDS, PREF_KEYS, REL_LOSSES, REL_PRIVILEGES, XP_SOURCES, lossesOf, heartView, prefsOf, relLevelTable, relPrivilegesAt, relPrivilegesOf, relRulesOf, relationshipDays, sharedPrefs } from './relationship-rules.mjs';
import { queueXp, visitXp } from './relationship-xp.mjs';
import { panelDetail } from './panel.mjs';
import { RANK_BOARDS, RANK_PAGE, awardOf, board as rankBoard, closePeriod } from './relationship-ranks.mjs';
import { micCouples } from './relationship-room.mjs';
import { suspiciousCouples } from './relationship-guard.mjs';
import { anniversaryView, answerProfile, approveMemory, askProfile, checkTasks, collectionOf, deleteMemory, memoriesOf, profileOf, sharedMemoriesOf, storyOf, tasksOf, writeMemory } from './relationship-life.mjs';
import { catalogLooks } from './bond-looks.mjs';
import { notCrew } from './crew-rule.mjs';

const person = (id, name, avatar, no) => ({ id, name, avatarUrl: avatar ?? null, ...(no !== undefined ? { publicNo: publicNoOf({ public_no: no }) } : {}) });
const giftView = (stored) => (stored === FREE_PROPOSAL ? { id: FREE_PROPOSAL, name: FREE_PROPOSAL_NAME } : { id: stored ?? 'bag-cift', name: giftNameOf(stored ?? 'bag-cift') ?? 'Teklif hediyesi' });

/** The relationship's row with both people and both partners' preferences, or null. */
async function relationshipRow(q, bondId) {
  const r = await q.query(
    `SELECT x.*, ua.name AS a_name, ua.avatar_url AS a_avatar, ua.public_no AS a_no, ub.name AS b_name, ub.avatar_url AS b_avatar, ub.public_no AS b_no,
            row_to_json(pa) AS a_prefs, row_to_json(pb) AS b_prefs
       FROM bonds x JOIN users ua ON ua.id = x.a JOIN users ub ON ub.id = x.b
       LEFT JOIN relationship_prefs pa ON pa.user_id = x.a LEFT JOIN relationship_prefs pb ON pb.user_id = x.b
      WHERE x.id = $1`,
    [bondId],
  );
  return r.rows[0] ?? null;
}

/**
 * Whether others may see this relationship at all: neither partner hides their bonds (Bağlar › göz) and both accounts
 * are still there (a deleted one's bond ends at the next sweep, minutes later). The profile card and the shared
 * memories ask the same.
 */
async function shownToOthers(x) {
  const u = await db.query('SELECT bool_or(bonds_hidden) AS hidden, count(*) FILTER (WHERE deleted_at IS NULL) AS alive FROM users WHERE id = ANY($1::uuid[])', [[x.a, x.b]]);
  return !u.rows[0].hidden && Number(u.rows[0].alive) === 2;
}

/** A relationship as one of its two partners sees it. */
function mine(x, me) {
  const iAmA = x.a === me;
  const shared = sharedPrefs(x.a_prefs, x.b_prefs);
  return {
    id: Number(x.id),
    since: x.accepted_at,
    days: relationshipDays(x.accepted_at),
    partner: iAmA ? person(x.b, x.b_name, x.b_avatar) : person(x.a, x.a_name, x.a_avatar),
    // Who proposed, with which gift (İlk Bağ: free).
    proposedByMe: iAmA,
    proposalGift: giftView(x.proposal_gift),
    note: x.proposal_note ?? null,
    score: Math.max(0, Math.floor(Number(x.gift_coins) / 100) + Number(x.talk_points) - Number(x.points_lost ?? 0)),
    shared,
    ...heartParts(x, iAmA),
  };
}

const priv = (p) => ({ key: p.key, label: p.label, level: p.level, ready: p.ready });
/** The heart (relationship-rules.mjs heartView), its rights, and the level-up `iAmA`'s phone hasn't played yet. */
function heartParts(x, iAmA) {
  const table = relLevelTable(live());
  const heart = heartView(x.xp, table);
  const seen = Math.min(iAmA ? x.heart_seen_a : x.heart_seen_b, heart.level);
  return {
    heart,
    privileges: relPrivilegesOf(heart.level).map(priv),
    nextPrivileges: heart.next ? relPrivilegesAt(heart.next.level).map(priv) : [],
    // Several levels at once: one celebration, the last level and every right they opened (spec §10).
    celebrate:
      heart.level > seen
        ? { from: seen, to: heart.level, title: heart.title, opened: REL_PRIVILEGES.filter((p) => p.level > seen && p.level <= heart.level).map(priv) }
        : null,
  };
}

/** Today's İDP of a relationship, by source with its cap, its goal and what missing it loses tonight, and what each did. */
async function todayOf(x, me) {
  const rules = relRulesOf(live());
  const d = (await db.query(`SELECT * FROM relationship_days WHERE bond_id = $1 AND day = (now() AT TIME ZONE 'Europe/Istanbul')::date`, [x.id])).rows[0] ?? {};
  const mineA = x.a === me;
  const n = (v) => Number(v ?? 0);
  // What tonight takes if the day ended now (relationship-decay.mjs): each goal, with its loss.
  const losing = new Map(lossesOf(d, rules).map((l) => [l.key, l]));
  const goals = new Map(REL_LOSSES.map((l) => [l.src, l]));
  return {
    xp: n(d.xp),
    cap: rules.relXpDailyMax,
    sources: Object.entries(XP_SOURCES).map(([key, s]) => {
      const l = goals.get(key);
      const goal = l ? rules[l.goal ?? s.cap] : rules[s.cap];
      return { key, label: s.label, xp: n(d[`xp_${key}`]), cap: rules[s.cap], goal, loss: l && rules.relDecayOn ? rules[l.loss] : 0, losing: losing.has(key) };
    }),
    visit: { me: !!(mineA ? d.visit_a : d.visit_b), partner: !!(mineA ? d.visit_b : d.visit_a) },
    messages: { me: n(mineA ? d.msg_a : d.msg_b), partner: n(mineA ? d.msg_b : d.msg_a), need: rules.relChatMin },
    roomMinutes: Math.floor(n(d.room_sec) / 60),
    voiceMinutes: Math.floor(n(d.voice_sec) / 60),
    callMinutes: rules.relXpCall > 0 ? Math.floor(n(d.xp_call) / rules.relXpCall) : 0,
    unitMinutes: rules.relRoomUnitMin,
    // Tonight's losses if nothing more is done today, in all.
    atRisk: [...losing.values()].reduce((t, l) => t + l.amount, 0),
    help: relHelp(rules),
  };
}

/** İlişki Merkezi's "?" (owners, 6 Dec 2026): the rules as they are now (Canlı ayarlar), in plain Turkish. */
export function relHelp(rules) {
  const f = (v) => Number(v).toLocaleString('tr-TR');
  const earn = [
    rules.relXpDay > 0 && rules.relCapDay > 0 ? `Gün içi aktiflik: ikiniz de gün içinde bir şey yaparsanız +${f(rules.relXpDay)} İDP.` : null,
    rules.relXpVisit > 0 && rules.relCapVisit > 0 ? `İlişki Merkezi: ikiniz de gün içinde açarsanız +${f(rules.relXpVisit)} İDP.` : null,
    rules.relXpChat > 0 && rules.relCapChat > 0 ? `Mesajlaşma: karşılıklı her mesaj +${f(rules.relXpChat)} İDP, günde en çok ${f(rules.relCapChat)} İDP.` : null,
    rules.relXpCall > 0 && rules.relCapCall > 0 ? `Sesli/görüntülü görüşme: birbirinizle görüştüğünüz her dakika +${f(rules.relXpCall)} İDP, günde en çok ${f(rules.relCapCall)} İDP (${f(Math.ceil(rules.relCapCall / rules.relXpCall))} dakika).` : null,
    rules.relXpRoom > 0 && rules.relCapRoom > 0 ? `Aynı odada zaman: aynı sesli odada birlikte geçen her ${f(rules.relRoomUnitMin)} dakika +${f(rules.relXpRoom)} İDP, günde en çok ${f(rules.relCapRoom)} İDP.` : null,
    rules.relXpVoice > 0 && rules.relCapVoice > 0 ? `Odada birlikte konuşmak: her ${f(rules.relRoomUnitMin)} dakika +${f(rules.relXpVoice)} İDP, günde en çok ${f(rules.relCapVoice)} İDP.` : null,
    rules.relTasksOn && rules.relXpTask > 0 && rules.relCapTask > 0 ? `Ortak görevler: birlikte tamamladığınız görevler, günde en çok ${f(rules.relCapTask)} İDP.` : null,
    rules.relXpMemory > 0 && rules.relCapMemory > 0 ? `An paylaşımı: birinizin yazdığı anıyı diğeri onaylarsa +${f(rules.relXpMemory)} İDP (tek taraflı paylaşım sayılmaz).` : null,
    rules.relCapGift > 0 ? `Hediye: birbirinize gönderdiğiniz her ${f(rules.relGiftCoins)} jetonluk hediye +1 İDP, günde en çok ${f(rules.relCapGift)} İDP.` : null,
  ].filter(Boolean);
  const lose = rules.relDecayOn
    ? REL_LOSSES.filter((l) => rules[l.loss] > 0).map((l) =>
        l.key === 'gift'
          ? `Hediyeden günde en az ${f(rules.relGiftGuard)} İDP (${f(rules.relGiftGuard * rules.relGiftCoins)} jeton) gelmezse −${f(rules.relLossGift)} İDP.`
          : `${XP_SOURCES[l.src].label} hedefi tamamlanmazsa −${f(rules[l.loss])} İDP.`,
      )
    : [];
  const notes = [
    `Bir günde en çok ${f(rules.relXpDailyMax)} İDP kazanılabilir.`,
    rules.relDecayOn ? "Kayıplar her gece 00.00'da (Türkiye saati) bir önceki günün hedeflerine göre düşülür. Puan düşerse kalp seviyesi de düşer; yeniden kazanarak yükselirsiniz." : null,
    rules.relDecayOn ? "Puan 0'a düşerse ilişki sona erer." : null,
    rules.relIdleEndDays > 0 ? `${f(rules.relIdleEndDays)} gün üst üste ikiniz de hiçbir şey yapmazsanız ilişki sona erer; bir gün önce uyarı gelir.` : null,
    "Kazandığınız ve kaybettiğiniz her puanı Puan geçmişi'nde nedeniyle görebilirsiniz.",
  ].filter(Boolean);
  return {
    title: 'İlişki puanı nasıl işler?',
    sections: [
      { title: 'Kazanımlar', lines: earn },
      ...(lose.length ? [{ title: 'Kayıplar (her gece)', lines: lose }] : []),
      { title: 'Bilmeniz gerekenler', lines: notes },
    ],
  };
}

/**
 * The points of a relationship, newest first, a row each: a day's messages, room minutes and room talk as one row each
 * (they come a message or a minute at a time), a night's losses each with its reason.
 */
async function recentOf(id, offset = 0, limit = 15) {
  const r = await db.query(
    `SELECT max(id) AS id, source, sum(granted)::bigint AS granted, sum(amount)::bigint AS amount, count(*)::int AS n,
            day::text AS day, min(note) AS note, max(applied_at) AS applied_at
       FROM relationship_xp_events
      WHERE bond_id = $1 AND granted IS NOT NULL AND granted <> 0
      GROUP BY CASE WHEN source IN ('chat', 'room', 'voice') THEN source || ':' || day::text ELSE id::text END, source, day
      ORDER BY max(id) DESC LIMIT $2 OFFSET $3`,
    [id, limit + 1, offset],
  );
  const LABEL = { ...Object.fromEntries(Object.entries(XP_SOURCES).map(([k, s]) => [k, s.label])), admin: 'Yönetim düzeltmesi', migration: 'Çift bağından taşınan puan' };
  const labelOf = (e) => {
    if (e.source === 'gift' && Number(e.amount) < 0) return 'Hediye iadesi';
    if (e.source === 'loss') return e.note ?? 'Günlük hedef tamamlanmadı';
    if (e.source === 'chat') return `${LABEL.chat} (${e.n} mesaj)`;
    if (e.source === 'call' && e.note) return `${LABEL.call} (${e.note})`;
    return LABEL[e.source] ?? e.source;
  };
  const rows = r.rows.slice(0, limit).map((e) => ({
    id: Number(e.id),
    source: e.source,
    label: labelOf(e),
    xp: Number(e.granted),
    ...(e.source === 'gift' ? { coins: Number(e.amount) } : {}),
    day: e.day,
    at: e.applied_at,
  }));
  return { events: rows, next: r.rows.length > limit ? offset + limit : null };
}

/** The rights the profile's relationship card draws (spec §16, Lv3): its special card and the moving link. */
const CARD_PERKS = ['REL_CARD', 'REL_LINK_MOTION', 'REL_CRYSTAL_FRAME', 'REL_DIAMOND_PROFILE', 'REL_INFINITY_LINK', 'REL_LEGEND_PROFILE'];
const cardPerks = (xp) => relPrivilegesOf(heartView(xp, relLevelTable(live())).level).filter((p) => p.ready && CARD_PERKS.includes(p.key)).map((p) => p.key);

/** A relationship as someone else sees it on a profile (shared.showProfile already checked). */
function seen(x) {
  const shared = sharedPrefs(x.a_prefs, x.b_prefs);
  return {
    id: Number(x.id),
    a: person(x.a, x.a_name, x.a_avatar),
    b: person(x.b, x.b_name, x.b_avatar),
    // "Gün sayısını göster": the stricter partner's choice (spec §27).
    since: shared.showDays ? x.accepted_at : null,
    days: shared.showDays ? relationshipDays(x.accepted_at) : null,
    shared: { showLevel: shared.showLevel, showDays: shared.showDays, showRanking: shared.showRanking },
    // "Kalp seviyemi göster": the stricter partner's choice (the two of them always see it).
    heart: shared.showLevel ? heartView(x.xp, relLevelTable(live())) : null,
    // The card's level rights (a newer app draws them): hidden with the level, so the card never tells it.
    perks: shared.showLevel ? cardPerks(x.xp) : [],
    // The couple's cover and motto (both agreed to them), and whether they share their memories (Faz 4).
    cover: x.rel_cover ?? null,
    motto: x.rel_motto ?? null,
    memories: shared.shareMemories,
  };
}

/** My pending proposals both ways (a relationship's only; Bağlar has the rest). */
async function proposals(me) {
  const r = await db.query(
    `SELECT x.id, x.a, x.b, x.held_coins, x.proposal_gift, x.proposal_note, x.created_at, x.expires_at,
            ua.name AS a_name, ua.avatar_url AS a_avatar, ub.name AS b_name, ub.avatar_url AS b_avatar
       FROM bonds x JOIN users ua ON ua.id = x.a JOIN users ub ON ub.id = x.b
      WHERE x.kind = 'cift' AND x.status = 'pending' AND x.expires_at > now() AND (x.a = $1 OR x.b = $1)
        AND ua.deleted_at IS NULL AND ub.deleted_at IS NULL
      ORDER BY x.id DESC LIMIT 50`,
    [me],
  );
  const view = (x) => ({
    id: Number(x.id),
    from: person(x.a, x.a_name, x.a_avatar),
    to: person(x.b, x.b_name, x.b_avatar),
    gift: giftView(x.proposal_gift),
    price: Number(x.held_coins),
    note: x.proposal_note ?? null,
    createdAt: x.created_at,
    expiresAt: x.expires_at,
  });
  return { incoming: r.rows.filter((x) => x.b === me).map(view), outgoing: r.rows.filter((x) => x.a === me).map(view) };
}

async function myPrefs(me) {
  const r = await db.query('SELECT * FROM relationship_prefs WHERE user_id = $1', [me]);
  return r.rows[0] ?? null;
}

/** What the app shows before a proposal: the numbers (Canlı ayarlar › İlişki) and the proposal gifts. */
export function relationshipCatalog() {
  const r = relRules();
  return {
    answerHours: r.relAnswerHours,
    refuseCooldownDays: r.relRefuseCooldownDays,
    minAge: r.relMinAge,
    minAccountDays: r.relMinAccountDays,
    noteMax: r.relNoteMax,
    free: r.relFreeProposal === 1,
    freeName: FREE_PROPOSAL_NAME,
    // Kalp Seviyeleri (Canlı ayarlar rel_levels, rel_level_titles): the app draws its ladder from these, and the
    // hearts staff designed (bond-looks.mjs kind 'kalp': level → { art?, motion?, size }); others the app draws.
    levels: relLevelTable(live()),
    looks: catalogLooks().kalp ?? {},
    proposalGifts: proposalGifts().map((g) => ({ id: g.id, name: g.name, price: g.price, emoji: g.emoji, ...(g.icon ? { icon: g.icon } : {}) })),
  };
}

async function admin(req) {
  const u = await auth(req);
  if (u.role !== 'admin') throw new HttpError(403, 'Yönetici hesabı gerekli');
  return u;
}

const ADMIN_PAGE = 50;
/** A 8-digit number (or a part of a name) a staff member searches by; '' for all. */
const searchOf = (v) => (typeof v === 'string' ? v.trim().slice(0, 40) : '');

// --- Çift Sıralaması (Faz 3; relationship-ranks.mjs) ---------------------------------------------------------------
const WEIGHT_KEYS = { days: 'relRankWDays', room: 'relRankWRoom', chat: 'relRankWChat', task: 'relRankWTask', event: 'relRankWEvent', gift: 'relRankWGift' };
const weightsNow = () => {
  const r = relRulesOf(live());
  return Object.fromEntries(Object.entries(WEIGHT_KEYS).map(([k, f]) => [k, r[f]]));
};
/** Places moved since today began (+ up); null: not ranked at the day's start. */
const changeOf = (b, c) => (c.rank && b.marks?.has(c.id) ? b.marks.get(c.id) - c.rank : null);
const rankRow = (b, c) => ({
  rank: c.rank,
  id: c.id,
  a: person(c.a.id, c.a.name, c.a.avatarUrl),
  b: person(c.b.id, c.b.name, c.b.avatarUrl),
  level: c.showLevel ? c.level : null,
  score: c.score,
  change: changeOf(b, c),
});
/** A couple's own place on a board (shown to the two of them even when the ranking hides them). */
async function myPlace(name, bondId) {
  const b = await rankBoard(name);
  const c = b.mine.get(bondId);
  if (!c) return { id: bondId, rank: null, score: 0, change: null, hidden: false, parts: null };
  return { id: bondId, rank: c.rank, score: c.score, change: changeOf(b, c), hidden: !c.visible, parts: c.parts ?? null };
}
/** The last closed week or month: its first three and their awards. */
async function lastPeriod(name) {
  if (name !== 'week' && name !== 'month') return null;
  const cl = (await db.query(`SELECT period_start::text AS start FROM relationship_rank_closings WHERE board = $1 AND couples >= 0 ORDER BY period_start DESC LIMIT 1`, [name])).rows[0];
  if (!cl) return null;
  const r = await db.query(
    `SELECT r.rank, r.bond_id, r.score, ua.id AS a, ua.name AS a_name, ua.avatar_url AS a_avatar, ub.id AS b, ub.name AS b_name, ub.avatar_url AS b_avatar, w.title
       FROM relationship_rank_results r JOIN bonds x ON x.id = r.bond_id JOIN users ua ON ua.id = x.a JOIN users ub ON ub.id = x.b
       LEFT JOIN relationship_awards w ON w.bond_id = r.bond_id AND w.board = r.board AND w.period_start = r.period_start
      WHERE r.board = $1 AND r.period_start = $2::date AND r.rank <= 3 ORDER BY r.rank`,
    [name, cl.start],
  );
  return {
    start: cl.start,
    rows: r.rows.map((x) => ({ rank: x.rank, id: Number(x.bond_id), a: person(x.a, x.a_name, x.a_avatar), b: person(x.b, x.b_name, x.b_avatar), level: null, score: Number(x.score), change: null, title: x.title ?? null })),
  };
}
const boardOf = (v) => (RANK_BOARDS.includes(v) ? v : null);

// --- İlişki Merkezi's contents (Faz 4; relationship-life.mjs) -----------------------------------------------------
/** The anniversaries reached, the next one and one reached in the last 3 days (the Merkez celebrates it). */
async function anniversaryOf(x) {
  const r = await db.query("SELECT days, reached_at > now() - interval '3 days' AS fresh FROM relationship_anniversaries WHERE bond_id = $1 ORDER BY days", [x.id]);
  const view = anniversaryView(relationshipDays(x.accepted_at), r.rows.map((a) => a.days));
  return { ...view, recent: r.rows.filter((a) => a.fresh).at(-1)?.days ?? null };
}
/** My active relationship's row (or a 404 in the user's words). */
async function myRel(me) {
  const bondId = await relationshipOf(db, me.id);
  const x = bondId ? await relationshipRow(db, bondId) : null;
  if (!x || x.status !== 'active') throw new HttpError(404, 'Aktif bir ilişkin yok');
  return x;
}
const ringIds = () => ['bag-cift', ...proposalGifts().map((g) => g.id)];
const DAY = /^\d{4}-\d{2}-\d{2}$/;

export const relationshipRoutes = {
  // Çift mikrofon bağlantısı (Faz 5): which of these seated people are couples showing the link (server ids), as the
  // asker may see them (in the room with them; relationship-room.mjs micCouples).
  async 'GET /api/relationships/pairs'(req, url) {
    const me = await auth(req);
    limit(`relpairs:${me.id}`, 240);
    const ids = (url.searchParams.get('users') ?? '').split(',').map((x) => x.trim()).filter(Boolean);
    return { pairs: await micCouples(ids, me.id) };
  },

  async 'GET /api/relationships/memories'(req, url) {
    const me = await auth(req);
    limit(`relmem:${me.id}`, 120);
    const offset = int(Number(url.searchParams.get('offset') ?? 0), 0, 100_000) ?? 0;
    const user = url.searchParams.get('user');
    if (user) {
      // Someone's shared memories: both partners share them and show the relationship (as its profile card does: no
      // hidden bonds, both accounts there), and neither blocks me.
      const who = userId(user);
      const bondId = await relationshipOf(db, who);
      const x = bondId ? await relationshipRow(db, bondId) : null;
      if (!x || x.status !== 'active') throw new HttpError(404, 'İlişki bulunamadı');
      if (me.id === x.a || me.id === x.b) return memoriesOf(Number(x.id), x.a === me.id, offset);
      const shared = sharedPrefs(x.a_prefs, x.b_prefs);
      if (!shared.showProfile || !shared.shareMemories || !(await shownToOthers(x))) throw new HttpError(403, 'Bu çift anılarını paylaşmıyor');
      if ((await blockedBetween(me.id, x.a)) || (await blockedBetween(me.id, x.b))) throw new HttpError(403, 'Bu çift anılarını paylaşmıyor');
      return sharedMemoriesOf(Number(x.id), offset);
    }
    const x = await myRel(me);
    return memoriesOf(Number(x.id), x.a === me.id, offset);
  },

  async 'POST /api/relationships/memories'(req) {
    const me = await auth(req);
    limit(`relmemw:${me.id}`, 20);
    const b = await readJson(req);
    const x = await myRel(me);
    return { memory: await writeMemory(me, x, b) };
  },

  async 'POST /api/relationships/memories/approve'(req) {
    const me = await auth(req);
    limit(`relmemw:${me.id}`, 20);
    const id = int((await readJson(req)).id, 1, Number.MAX_SAFE_INTEGER);
    if (id === null) throw new HttpError(400, 'Geçersiz anı');
    const x = await myRel(me).catch(() => {
      throw new HttpError(404, 'Anı bulunamadı');
    });
    return { memory: await approveMemory(me, x, id) };
  },

  async 'POST /api/relationships/memories/delete'(req) {
    const me = await auth(req);
    limit(`relmemw:${me.id}`, 20);
    const id = int((await readJson(req)).id, 1, Number.MAX_SAFE_INTEGER);
    if (id === null) throw new HttpError(400, 'Geçersiz anı');
    const x = await myRel(me).catch(() => {
      throw new HttpError(404, 'Anı bulunamadı');
    });
    return deleteMemory(me, x, id);
  },

  async 'POST /api/relationships/profile'(req) {
    const me = await auth(req);
    limit(`relprof:${me.id}`, 20);
    const x = await myRel(me);
    return { profile: await askProfile(me, x, await readJson(req)) };
  },

  async 'POST /api/relationships/profile/answer'(req) {
    const me = await auth(req);
    limit(`relprof:${me.id}`, 20);
    const x = await myRel(me);
    return { profile: await answerProfile(me, x, (await readJson(req)).yes === true) };
  },

  async 'GET /api/relationships/collection'(req) {
    const me = await auth(req);
    const x = await myRel(me);
    return collectionOf(x, x.a === me.id, ringIds());
  },

  async 'GET /api/admin/relationships/suspicious'(req) {
    await admin(req);
    return { couples: await suspiciousCouples() };
  },

  async 'GET /api/admin/relationships/memories'(req, url) {
    await admin(req);
    const offset = int(Number(url.searchParams.get('offset') ?? 0), 0, 1_000_000) ?? 0;
    const r = await db.query(
      `SELECT m.id, m.bond_id, m.body, m.approved_at, m.created_at, m.deleted_at, m.deleted_by,
              CASE WHEN m.by_a THEN ua.name ELSE ub.name END AS by_name, CASE WHEN m.by_a THEN ua.public_no ELSE ub.public_no END AS by_no,
              CASE WHEN m.by_a THEN ub.name ELSE ua.name END AS partner_name, CASE WHEN m.by_a THEN ub.public_no ELSE ua.public_no END AS partner_no
         FROM relationship_memories m JOIN bonds x ON x.id = m.bond_id JOIN users ua ON ua.id = x.a JOIN users ub ON ub.id = x.b
        WHERE m.kind = 'text' ORDER BY m.created_at DESC, m.id DESC LIMIT 51 OFFSET $1`,
      [offset],
    );
    const who = (no, nm) => ({ publicNo: publicNoOf({ public_no: no }), name: nm });
    return {
      memories: r.rows.slice(0, 50).map((m) => ({
        id: Number(m.id),
        relationship: Number(m.bond_id),
        body: m.body,
        by: who(m.by_no, m.by_name),
        partner: who(m.partner_no, m.partner_name),
        approved: !!m.approved_at,
        at: m.created_at,
        deleted: m.deleted_at ? { at: m.deleted_at, by: m.deleted_by } : null,
      })),
      next: r.rows.length > 50 ? offset + 50 : null,
    };
  },

  async 'POST /api/admin/relationships/memories/delete'(req) {
    const a = await admin(req);
    limit(`reladmin:${a.id}`, 60);
    const b = await readJson(req);
    const id = int(b.id, 1, Number.MAX_SAFE_INTEGER);
    if (id === null) throw new HttpError(400, 'Geçersiz anı');
    const reason = text(b.reason, 5, 300, 'Gerekçe');
    const r = await db.query(`UPDATE relationship_memories SET deleted_at = now(), deleted_by = 'staff' WHERE id = $1 AND deleted_at IS NULL RETURNING bond_id, body`, [id]);
    if (!r.rowCount) throw new HttpError(404, 'Anı bulunamadı');
    await db.query('INSERT INTO audit_events (actor, action, target, detail, ip) VALUES ($1, $2, NULL, $3, $4)', [
      a.id,
      'relationship.memory_delete',
      JSON.stringify({ memory: id, relationship: Number(r.rows[0].bond_id), before: { body: r.rows[0].body }, reason, ...panelDetail(a) }),
      clientIp(req),
    ]);
    return { deleted: true };
  },

  async 'GET /api/relationships/rankings'(req, url) {
    const me = await auth(req);
    limit(`relrank:${me.id}`, 120);
    const name = boardOf(url.searchParams.get('board') ?? 'week');
    if (!name) throw new HttpError(400, 'Geçersiz sıralama');
    const offset = int(Number(url.searchParams.get('offset') ?? 0), 0, 10_000) ?? 0;
    const b = await rankBoard(name);
    // Couples with someone I block or who blocks me are left out of my list (their places stay as they are).
    const bl = await db.query('SELECT blocked AS id FROM blocks WHERE blocker = $1 UNION SELECT blocker FROM blocks WHERE blocked = $1', [me.id]);
    const away = new Set(bl.rows.map((x) => x.id));
    const rows = away.size ? b.rows.filter((c) => !away.has(c.a.id) && !away.has(c.b.id)) : b.rows;
    const page = rows.slice(offset, offset + RANK_PAGE);
    const mineId = await relationshipOf(db, me.id);
    return {
      board: name,
      period: b.span,
      updatedAt: b.at,
      rows: page.map((c) => rankRow(b, c)),
      next: offset + page.length < rows.length ? offset + page.length : null,
      mine: mineId ? await myPlace(name, mineId) : null,
      weights: name === 'week' || name === 'month' ? weightsNow() : null,
      last: offset === 0 ? await lastPeriod(name) : null,
    };
  },

  async 'GET /api/relationships/me'(req) {
    const me = await auth(req);
    const bondId = await relationshipOf(db, me.id);
    const x = bondId ? await relationshipRow(db, bondId) : null;
    const prefs = prefsOf(await myPrefs(me.id));
    if (x) await checkTasks(Number(x.id)).catch(() => null);
    const rel = x
      ? {
          ...mine(x, me.id),
          today: await todayOf(x, me.id),
          recent: (await recentOf(Number(x.id))).events,
          weekRank: await myPlace('week', Number(x.id)),
          award: await awardOf(Number(x.id)),
          tasks: await tasksOf(x, x.a === me.id),
          anniversary: await anniversaryOf(x),
          profile: profileOf(x, x.a === me.id),
          story: await storyOf(x),
        }
      : null;
    return { relationship: rel, ...(await proposals(me.id)), prefs, rules: relationshipCatalog() };
  },

  async 'GET /api/relationships/levels'(req) {
    await auth(req);
    return { levels: relLevelTable(live()).map((t) => ({ ...t, privileges: relPrivilegesAt(t.level).map(priv) })) };
  },

  async 'POST /api/relationships/visit'(req) {
    const me = await auth(req);
    limit(`relvisit:${me.id}`, 30);
    const d = await visitXp(me.id);
    return { visited: !!d };
  },

  async 'POST /api/relationships/celebrated'(req) {
    const me = await auth(req);
    const b = await readJson(req);
    const id = int(b.id, 1, Number.MAX_SAFE_INTEGER);
    const level = int(b.level, 1, 100);
    if (id === null || level === null) throw new HttpError(400, 'Geçersiz seviye');
    const r = await db.query(
      `UPDATE bonds SET heart_seen_a = CASE WHEN a = $2 THEN greatest(heart_seen_a, least($3, heart_level)) ELSE heart_seen_a END,
                        heart_seen_b = CASE WHEN b = $2 THEN greatest(heart_seen_b, least($3, heart_level)) ELSE heart_seen_b END
        WHERE id = $1 AND $2 IN (a, b) RETURNING CASE WHEN a = $2 THEN heart_seen_a ELSE heart_seen_b END AS seen`,
      [id, me.id, level],
    );
    if (!r.rowCount) throw new HttpError(404, 'İlişki bulunamadı');
    return { seen: r.rows[0].seen };
  },

  async 'GET /api/relationships/xp'(req, url) {
    const me = await auth(req);
    const bondId = await relationshipOf(db, me.id);
    if (!bondId) return { events: [], next: null };
    const offset = int(Number(url.searchParams.get('offset') ?? 0), 0, 100_000) ?? 0;
    return recentOf(bondId, offset, 30);
  },

  async 'GET /api/relationships/of'(req, url) {
    const me = await auth(req);
    const who = userId(url.searchParams.get('user'));
    const bondId = await relationshipOf(db, who);
    if (!bondId) return { relationship: null };
    const x = await relationshipRow(db, bondId);
    if (!x || x.status !== 'active') return { relationship: null };
    // One of the two: always theirs. Anyone else: only if both partners show it and neither blocks the viewer.
    if (me.id === x.a || me.id === x.b) return { relationship: { ...seen(x), heart: heartView(x.xp, relLevelTable(live())), perks: cardPerks(x.xp), award: await awardOf(Number(x.id)), mine: true } };
    if (!sharedPrefs(x.a_prefs, x.b_prefs).showProfile || !(await shownToOthers(x))) return { relationship: null };
    if ((await blockedBetween(me.id, x.a)) || (await blockedBetween(me.id, x.b))) return { relationship: null };
    return { relationship: { ...seen(x), award: sharedPrefs(x.a_prefs, x.b_prefs).showRanking ? await awardOf(Number(x.id)) : null } };
  },

  async 'GET /api/relationships/end-preview'(req, url) {
    const me = await auth(req);
    const id = int(Number(url.searchParams.get('id')), 1, Number.MAX_SAFE_INTEGER);
    if (id === null) throw new HttpError(400, 'Geçersiz ilişki');
    const x = await relationshipRow(db, id);
    if (!x || x.kind !== 'cift' || (x.a !== me.id && x.b !== me.id)) throw new HttpError(404, 'İlişki bulunamadı');
    if (x.status !== 'active') throw new HttpError(409, 'Bu ilişki zaten bitmiş');
    const m = mine(x, me.id);
    return {
      preview: {
        id: m.id,
        partner: m.partner,
        days: m.days,
        score: m.score,
        cooldownDays: live().bondCooldownDays,
        // What ends (spec §26), in the order the app lists them; what stays.
        ends: ['level', 'card', 'privileges', 'days', 'effects', 'ranking'],
        keeps: ['purchases', 'history', 'block_report'],
        free: true,
      },
    };
  },

  async 'GET /api/relationships/prefs'(req) {
    const me = await auth(req);
    const bondId = await relationshipOf(db, me.id);
    const x = bondId ? await relationshipRow(db, bondId) : null;
    const prefs = prefsOf(await myPrefs(me.id));
    return { prefs, shared: x ? sharedPrefs(x.a_prefs, x.b_prefs) : prefs };
  },

  async 'PATCH /api/relationships/prefs'(req) {
    const me = await auth(req);
    limit(`relprefs:${me.id}`, 30);
    const b = await readJson(req);
    const cols = [];
    const vals = [me.id];
    for (const k of PREF_KEYS) {
      const v = b[PREF_FIELDS[k]];
      if (v === undefined) continue;
      if (typeof v !== 'boolean') throw new HttpError(400, 'Geçersiz ayar');
      vals.push(v);
      cols.push([k, `$${vals.length}`]);
    }
    if (!cols.length) throw new HttpError(400, 'Değişiklik yok');
    await db.query(
      `INSERT INTO relationship_prefs (user_id, ${cols.map(([k]) => k).join(', ')}) VALUES ($1, ${cols.map(([, p]) => p).join(', ')})
       ON CONFLICT (user_id) DO UPDATE SET ${cols.map(([k, p]) => `${k} = ${p}`).join(', ')}, updated_at = now()`,
      vals,
    );
    const bondId = await relationshipOf(db, me.id);
    const x = bondId ? await relationshipRow(db, bondId) : null;
    const prefs = prefsOf(await myPrefs(me.id));
    // The partner's open screens show the stricter choice at once.
    if (x) line([x.a === me.id ? x.b : x.a], 'relationship', { event: 'prefs', id: Number(x.id) });
    return { prefs, shared: x ? sharedPrefs(x.a_prefs, x.b_prefs) : prefs };
  },

  async 'GET /api/admin/relationships'(req, url) {
    await admin(req);
    const q = searchOf(url.searchParams.get('q'));
    const status = ['active', 'pending', 'ended', 'all'].includes(url.searchParams.get('status')) ? url.searchParams.get('status') : 'active';
    const offset = int(Number(url.searchParams.get('offset') ?? 0), 0, 1_000_000) ?? 0;
    const where = [`x.kind = 'cift'`];
    const vals = [];
    if (status === 'active') where.push(`x.status = 'active' AND EXISTS (SELECT 1 FROM relationship_members m WHERE m.bond_id = x.id)`);
    else if (status === 'pending') where.push(`x.status = 'pending'`);
    else if (status === 'ended') where.push(`x.status = 'ended'`);
    if (q) {
      vals.push(q);
      where.push(/^\d{4,8}$/.test(q) ? `($1 IN (ua.public_no::text, ub.public_no::text))` : `(ua.name ILIKE '%' || $1 || '%' OR ub.name ILIKE '%' || $1 || '%')`);
    }
    vals.push(offset);
    const r = await db.query(
      `SELECT x.id, x.status, x.created_at, x.accepted_at, x.ended_at, x.end_reason, x.ended_by, x.held_coins, x.proposal_gift,
              x.gift_coins, x.talk_points, x.points_lost, x.a, x.b, x.xp, x.heart_level,
              ua.name AS a_name, ua.public_no AS a_no, ub.name AS b_name, ub.public_no AS b_no,
              EXISTS (SELECT 1 FROM relationship_members m WHERE m.bond_id = x.id) AS rel, count(*) OVER () AS total
         FROM bonds x JOIN users ua ON ua.id = x.a JOIN users ub ON ub.id = x.b
        WHERE ${where.join(' AND ')}
        ORDER BY coalesce(x.accepted_at, x.created_at) DESC, x.id DESC LIMIT ${ADMIN_PAGE} OFFSET $${vals.length}`,
      vals,
    );
    const total = Number(r.rows[0]?.total ?? 0);
    return {
      relationships: r.rows.map((x) => ({
        id: Number(x.id),
        status: x.status,
        relationship: x.rel,
        a: { publicNo: publicNoOf({ public_no: x.a_no }), name: x.a_name },
        b: { publicNo: publicNoOf({ public_no: x.b_no }), name: x.b_name },
        proposedAt: x.created_at,
        since: x.accepted_at,
        days: x.status === 'active' ? relationshipDays(x.accepted_at) : null,
        endedAt: x.ended_at,
        endReason: x.end_reason ?? (x.ended_by ? 'person' : null),
        endedBy: x.ended_by ? (x.ended_by === x.a ? 'a' : 'b') : null,
        proposalGift: giftView(x.proposal_gift),
        price: Number(x.held_coins),
        score: Math.max(0, Math.floor(Number(x.gift_coins) / 100) + Number(x.talk_points) - Number(x.points_lost ?? 0)),
        ...(x.rel ? { xp: Number(x.xp), level: x.heart_level } : {}),
      })),
      total,
      next: offset + r.rowCount < total ? offset + r.rowCount : null,
    };
  },

  /** Without the test accounts' own (a couple is on one side of the wall, crew-rule.mjs). */
  async 'GET /api/admin/relationships/stats'(req) {
    await admin(req);
    const real = notCrew('x.a');
    const r = await db.query(
      `SELECT (SELECT count(*) FROM relationship_members m WHERE ${notCrew('m.user_id')}) / 2 AS active,
              (SELECT count(*) FROM bonds x WHERE kind = 'cift' AND status = 'active' AND accepted_at > now() - interval '7 days' AND ${real}) AS new_week,
              (SELECT count(*) FROM bonds x WHERE kind = 'cift' AND status = 'ended' AND ended_at > now() - interval '7 days' AND ${real}) AS ended_week,
              (SELECT count(*) FROM bonds x WHERE kind = 'cift' AND status = 'pending' AND expires_at > now() AND ${real}) AS pending,
              (SELECT count(*) FROM bonds x WHERE kind = 'cift' AND status = 'active' AND ${real} AND NOT EXISTS (SELECT 1 FROM relationship_members m WHERE m.bond_id = x.id)) AS legacy,
              (SELECT round(avg(extract(epoch FROM now() - accepted_at) / 86400)) FROM bonds x
                WHERE kind = 'cift' AND status = 'active' AND ${real} AND EXISTS (SELECT 1 FROM relationship_members m WHERE m.bond_id = x.id)) AS avg_days,
              (SELECT round(avg(extract(epoch FROM ended_at - accepted_at) / 86400)) FROM bonds x WHERE kind = 'cift' AND status = 'ended' AND accepted_at IS NOT NULL AND ${real}
                  AND ended_at > now() - interval '90 days') AS avg_ended_days`,
    );
    const x = r.rows[0];
    const n = (v) => (v === null || v === undefined ? null : Number(v));
    // Seviye dağılımı (spec §28) and today's İDP.
    const dist = await db.query(`SELECT x.heart_level AS level, count(*)::int AS n FROM bonds x WHERE x.status = 'active' AND ${real} AND EXISTS (SELECT 1 FROM relationship_members m WHERE m.bond_id = x.id) GROUP BY 1 ORDER BY 1`);
    const today = (await db.query(`SELECT coalesce(sum(d.xp), 0)::int AS xp, count(*)::int AS couples FROM relationship_days d JOIN bonds x ON x.id = d.bond_id WHERE d.day = (now() AT TIME ZONE 'Europe/Istanbul')::date AND d.xp > 0 AND ${real}`)).rows[0];
    // Faz 4: the shared tasks done today (and by how many couples) and this week (spec §28: görev tamamlama).
    const tasks = (
      await db.query(
        `SELECT count(*) FILTER (WHERE done_at >= (now() AT TIME ZONE 'Europe/Istanbul')::date::timestamp AT TIME ZONE 'Europe/Istanbul')::int AS today,
                count(DISTINCT bond_id) FILTER (WHERE done_at >= (now() AT TIME ZONE 'Europe/Istanbul')::date::timestamp AT TIME ZONE 'Europe/Istanbul')::int AS couples,
                count(*)::int AS week
           FROM relationship_task_done t JOIN bonds x ON x.id = t.bond_id WHERE t.done_at >= date_trunc('week', now() AT TIME ZONE 'Europe/Istanbul')::timestamp AT TIME ZONE 'Europe/Istanbul' AND ${real}`,
      )
    ).rows[0];
    const table = relLevelTable(live());
    return {
      stats: { active: n(x.active), newWeek: n(x.new_week), endedWeek: n(x.ended_week), pending: n(x.pending), legacy: n(x.legacy), avgDays: n(x.avg_days), avgEndedDays: n(x.avg_ended_days), todayXp: today.xp, todayCouples: today.couples, tasksToday: tasks.today, taskCouples: tasks.couples, tasksWeek: tasks.week },
      levels: table.map((t) => ({ level: t.level, title: t.title, xp: t.xp, count: dist.rows.find((d) => d.level === t.level)?.n ?? 0 })),
    };
  },

  async 'POST /api/admin/relationships/xp'(req) {
    const a = await admin(req);
    limit(`reladmin:${a.id}`, 60);
    const b = await readJson(req);
    const id = int(b.id, 1, Number.MAX_SAFE_INTEGER);
    const amount = int(b.amount, -10_000_000, 10_000_000);
    if (id === null || amount === null || amount === 0) throw new HttpError(400, 'Geçersiz düzeltme: ilişki ve sıfırdan farklı bir İDP gerekli');
    const reason = text(b.reason, 5, 300, 'Gerekçe');
    const event = await tx(async (c) => {
      const x = (await c.query(`SELECT x.id, x.xp, x.heart_level FROM bonds x WHERE x.id = $1 AND x.status = 'active' AND EXISTS (SELECT 1 FROM relationship_members m WHERE m.bond_id = x.id)`, [id])).rows[0];
      if (!x) throw new HttpError(404, 'Aktif ilişki bulunamadı');
      const key = `admin:${Date.now()}:${Math.random().toString(36).slice(2, 8)}`;
      await queueXp(c, { bondId: id, source: 'admin', key, amount, note: reason });
      await c.query('INSERT INTO audit_events (actor, action, target, detail, ip) VALUES ($1, $2, NULL, $3, $4)', [
        a.id,
        'relationship.xp',
        JSON.stringify({ relationship: id, before: { xp: Number(x.xp), level: x.heart_level }, amount, reason, ...panelDetail(a) }),
        clientIp(req),
      ]);
      return { key, amount };
    });
    return { event };
  },

  async 'GET /api/admin/relationships/rankings'(req, url) {
    await admin(req);
    const name = boardOf(url.searchParams.get('board') ?? 'week');
    if (!name) throw new HttpError(400, 'Geçersiz sıralama');
    const period = url.searchParams.get('period');
    const closings = (
      await db.query(
        `SELECT board, period_start::text AS start, closed_at, couples, awards, closed_by IS NOT NULL AS by_hand FROM relationship_rank_closings
          WHERE couples >= 0 ORDER BY period_start DESC LIMIT 20`,
      )
    ).rows.map((x) => ({ board: x.board, start: x.start, closedAt: x.closed_at, couples: x.couples, awards: x.awards, byHand: x.by_hand }));
    const who = (no, nm) => ({ publicNo: publicNoOf({ public_no: no }), name: nm });
    if (period && (name === 'week' || name === 'month')) {
      if (!DAY.test(period)) throw new HttpError(400, 'Geçersiz dönem');
      const r = await db.query(
        `SELECT r.rank, r.bond_id, r.score, r.parts, ua.name AS a_name, ua.public_no AS a_no, ub.name AS b_name, ub.public_no AS b_no, w.title
           FROM relationship_rank_results r JOIN bonds x ON x.id = r.bond_id JOIN users ua ON ua.id = x.a JOIN users ub ON ub.id = x.b
           LEFT JOIN relationship_awards w ON w.bond_id = r.bond_id AND w.board = r.board AND w.period_start = r.period_start
          WHERE r.board = $1 AND r.period_start = $2::date ORDER BY r.rank`,
        [name, period],
      );
      return {
        board: name,
        period: { start: period },
        rows: r.rows.map((x) => ({ rank: x.rank, id: Number(x.bond_id), a: who(x.a_no, x.a_name), b: who(x.b_no, x.b_name), score: Number(x.score), parts: x.parts, award: x.title ?? null })),
        closings,
      };
    }
    const b = await rankBoard(name);
    return {
      board: name,
      period: b.span,
      updatedAt: b.at,
      rows: b.rows.slice(0, 100).map((c) => ({ rank: c.rank, id: c.id, a: who(c.a.no, c.a.name), b: who(c.b.no, c.b.name), level: c.level, score: c.score, parts: c.parts ?? null, totals: c.totals ?? null, change: changeOf(b, c) })),
      hidden: [...b.mine.values()].filter((c) => !c.visible).length,
      closings,
    };
  },

  async 'POST /api/admin/relationships/rankings/close'(req) {
    const a = await admin(req);
    limit(`reladmin:${a.id}`, 60);
    const b = await readJson(req);
    const name = b.board === 'week' || b.board === 'month' ? b.board : null;
    const start = typeof b.period === 'string' && DAY.test(b.period) ? b.period : null;
    if (!name || !start) throw new HttpError(400, 'Hafta ya da ay ve dönemin ilk günü gerekli');
    const ok = await db.query(
      `SELECT CASE WHEN $1 = 'week' THEN extract(isodow FROM $2::date) = 1 ELSE extract(day FROM $2::date) = 1 END AS first,
              ($2::date + CASE WHEN $1 = 'week' THEN interval '7 days' ELSE interval '1 month' END) <= (now() AT TIME ZONE 'Europe/Istanbul')::date AS ended`,
      [name, start],
    );
    if (!ok.rows[0].first) throw new HttpError(400, name === 'week' ? 'Hafta pazartesi başlar' : 'Ay 1’inde başlar');
    if (!ok.rows[0].ended) throw new HttpError(409, 'Dönem henüz bitmedi');
    const closed = await closePeriod(name, start, { by: a.id });
    await db.query('INSERT INTO audit_events (actor, action, target, detail, ip) VALUES ($1, $2, NULL, $3, $4)', [
      a.id,
      'relationship.rank_close',
      JSON.stringify({ board: name, period: start, closed: !!closed, couples: closed?.couples ?? null, awards: closed?.awards ?? null, ...panelDetail(a) }),
      clientIp(req),
    ]);
    return { closed: closed ?? null };
  },
};
