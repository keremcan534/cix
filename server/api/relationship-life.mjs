// İlişki Merkezi's contents (the owners' relationship spec §17–§20, §24, §25; docs/ILISKI_SISTEMI_PLAN.md, Faz 4;
// migration 154): shared tasks, Anılarımız, anniversaries, the couple's own cover and motto, and the collection.
//
// Tasks (spec §18) are worked out from what the server already records (relationship_days, the approved memories):
// nothing a phone says makes one done, and each needs both partners (both visit, both write, time in a room together,
// a memory one writes and the other approves). A task done is written once (relationship_task_done) and gives its İDP
// once (relationship-xp.mjs, source 'task', within the day's caps); it counts for Çift Sıralaması (relationship_days.tasks).
// Anniversaries (§25): 7, 30, 100, 180, 365, 500 and 1.000 days (Canlı ayarlar), each once per relationship: a card in
// Anılarımız, a notice to both, a moment in the Merkez. Memories (§24, owners' decision 10): text written by one and
// approved by the other, and the system's own cards (the start, each level, each anniversary, each ranking award);
// private to the two, shown to others only when both share them (İlişki ayarları › Ortak anıları paylaş). Writing them
// is Lv3's Anı defteri. The cover and motto (§17) change only when the partner says yes.
import { HttpError, PLAN_PER_CALL, assertClean, db, text } from './core.mjs';
import { line } from './live-line.mjs';
import { live } from './live-settings.mjs';
import { REL_COVERS, REL_STORY, REL_STORY_STEPS, REL_TASKS, relAnniversariesOf, relHasPrivilege, relRulesOf, relStoryStepsOf } from './relationship-rules.mjs';
import { queueXp } from './relationship-xp.mjs';
import { systemNotice } from './system-notices.mjs';

const TODAY = "(now() AT TIME ZONE 'Europe/Istanbul')::date";
const WEEK = "date_trunc('week', now() AT TIME ZONE 'Europe/Istanbul')::date";
const LINK = '/iliski';

export { REL_COVERS, REL_TASKS };
export const MEMORY_KINDS = ['text', 'start', 'level', 'anniversary', 'award', 'story'];

const rules = () => relRulesOf(live());
const n = (v) => Number(v ?? 0);

/** The active relationship of a bond with its two partners (or null). */
async function activeRel(q, bondId) {
  const r = await q.query(
    `SELECT x.id, x.a, x.b, x.heart_level, x.accepted_at, x.rel_cover, x.rel_motto, x.rel_pending FROM bonds x
      WHERE x.id = $1 AND x.status = 'active' AND EXISTS (SELECT 1 FROM relationship_members m WHERE m.bond_id = x.id)`,
    [bondId],
  );
  return r.rows[0] ?? null;
}

// --- Tasks ------------------------------------------------------------------------------------------------------
/**
 * Each task with its target, each partner's part and whether it is done (spec §18: start, end, target, reward, A's
 * part, B's part, state). `mineA`: the asker is a (their part first as `me`).
 */
export async function tasksOf(x, mineA, q = db) {
  const r = rules();
  const p = (await q.query(`SELECT ${TODAY}::text AS today, ${WEEK}::text AS week`)).rows[0];
  const days = (await q.query(`SELECT *, day::text AS day_s FROM relationship_days WHERE bond_id = $1 AND day >= $2::date AND day < $2::date + 7`, [x.id, p.week])).rows;
  const today = days.find((d) => d.day_s === p.today) ?? {};
  const mem = (
    await q.query(
      `SELECT count(*) FILTER (WHERE approved_at >= ${TODAY}::timestamp AT TIME ZONE 'Europe/Istanbul')::int AS today,
              count(*)::int AS week,
              count(*) FILTER (WHERE by_a)::int AS week_a, count(*) FILTER (WHERE NOT by_a)::int AS week_b,
              count(*) FILTER (WHERE by_a AND approved_at >= ${TODAY}::timestamp AT TIME ZONE 'Europe/Istanbul')::int AS today_a,
              count(*) FILTER (WHERE NOT by_a AND approved_at >= ${TODAY}::timestamp AT TIME ZONE 'Europe/Istanbul')::int AS today_b
         FROM relationship_memories WHERE bond_id = $1 AND kind = 'text' AND deleted_at IS NULL AND approved_at >= $2::timestamp AT TIME ZONE 'Europe/Istanbul'`,
      [x.id, p.week],
    )
  ).rows[0];
  const sum = (f) => days.reduce((s, d) => s + n(f(d)), 0);
  const both = days.filter((d) => d.act_a && d.act_b).length;
  const roomToday = Math.floor(n(today.room_sec) / 60);
  const roomWeek = Math.floor(sum((d) => d.room_sec) / 60);
  // A day task counts as done only for today and a week task only for this week: a day task done on Monday (the
  // week's first day) must not show as done for the rest of the week.
  const periodOf = Object.fromEntries(REL_TASKS.map((t) => [t.key, t.period === 'day' ? p.today : p.week]));
  const done = new Set(
    (await q.query('SELECT task, period::text AS period FROM relationship_task_done WHERE bond_id = $1 AND ((period = $2::date) OR (period = $3::date))', [x.id, p.today, p.week])).rows
      .filter((t) => periodOf[t.task] === t.period)
      .map((t) => t.task),
  );
  const memoriesOn = relHasPrivilege(x.heart_level, 'REL_MEMORIES');
  // [target, A's part, B's part, shared progress, done now]
  const pairs = {
    visit: [1, today.visit_a ? 1 : 0, today.visit_b ? 1 : 0, (today.visit_a ? 1 : 0) + (today.visit_b ? 1 : 0) === 2 ? 1 : 0],
    chat: [r.relChatMin, Math.min(n(today.msg_a), r.relChatMin), Math.min(n(today.msg_b), r.relChatMin), n(today.msg_a) >= r.relChatMin && n(today.msg_b) >= r.relChatMin ? r.relChatMin : 0],
    room: [r.relTaskRoomMin, null, null, Math.min(roomToday, r.relTaskRoomMin)],
    memory: [1, n(mem.today_a), n(mem.today_b), Math.min(n(mem.today), 1)],
    week_days: [7, days.filter((d) => d.act_a).length, days.filter((d) => d.act_b).length, both],
    week_room: [r.relTaskWeekRoomMin, null, null, Math.min(roomWeek, r.relTaskWeekRoomMin)],
    week_fun: [3, 0, 0, 0],
    week_story: [r.relTaskWeekMemories, n(mem.week_a), n(mem.week_b), Math.min(n(mem.week), r.relTaskWeekMemories)],
    week_xp: [r.relTaskWeekXp, null, null, Math.min(sum((d) => d.xp), r.relTaskWeekXp)],
  };
  return {
    today: p.today,
    week: p.week,
    reward: r.relXpTask,
    on: r.relTasksOn === 1,
    tasks: REL_TASKS.map((t) => {
      const [target, a, b, progress] = pairs[t.key];
      const locked = (t.key === 'memory' || t.key === 'week_story') && !memoriesOn;
      const ready = t.ready !== false && r.relTasksOn === 1;
      return {
        key: t.key,
        period: t.period,
        title: t.title,
        text: taskText(t.key, r),
        target,
        progress,
        me: a === null ? null : mineA ? a : b,
        partner: a === null ? null : mineA ? b : a,
        done: done.has(t.key),
        ready,
        locked,
      };
    }),
  };
}

function taskText(key, r) {
  return {
    visit: 'İkiniz de bugün İlişki Merkezi’ni açın.',
    chat: `İkiniz de birbirinize en az ${r.relChatMin} mesaj yazın.`,
    room: `Aynı sesli odada ${r.relTaskRoomMin} dakika birlikte kalın.`,
    memory: 'Biriniz bir anı yazsın, öteki onaylasın.',
    week_days: 'Bu hafta 7 gün ikiniz de aktif olun.',
    week_room: `Bu hafta ${r.relTaskWeekRoomMin} dakika birlikte sesli odada kalın.`,
    week_fun: 'Üç ücretsiz ortak etkinlik (etkinlikler gelince açılır).',
    week_story: `Bu hafta ${r.relTaskWeekMemories} ortak anı yazın.`,
    week_xp: `Bu hafta ${r.relTaskWeekXp.toLocaleString('tr-TR')} İDP kazanın.`,
  }[key];
}

/**
 * Writes the tasks a relationship has just finished (once each), gives their İDP and counts them for the ranking;
 * both phones hear it. Called after points moved (relationship-xp.mjs), after a memory's approval and on /me.
 */
export async function checkTasks(bondId) {
  const x = await activeRel(db, bondId);
  if (!x) return [];
  const t = await tasksOf(x, true);
  if (!t.on) return [];
  const fresh = [];
  for (const k of t.tasks) {
    if (k.done || !k.ready || k.locked || k.progress < k.target) continue;
    const period = k.period === 'day' ? t.today : t.week;
    const ins = await db.query('INSERT INTO relationship_task_done (bond_id, task, period) VALUES ($1, $2, $3::date) ON CONFLICT DO NOTHING RETURNING task', [bondId, k.key, period]);
    if (!ins.rowCount) continue;
    fresh.push(k.key);
    await db.query(
      `INSERT INTO relationship_days (bond_id, day, tasks) VALUES ($1, ${TODAY}, 1) ON CONFLICT (bond_id, day) DO UPDATE SET tasks = relationship_days.tasks + 1`,
      [bondId],
    );
    if (t.reward > 0) await queueXp(db, { bondId, source: 'task', key: `task:${k.key}:${period}`, amount: t.reward, note: k.title });
  }
  if (fresh.length) {
    line([x.a, x.b], 'relationship', { event: 'task', id: Number(x.id), tasks: fresh.join(',') });
    await checkStory(x);
  }
  return fresh;
}

// --- Bizim Hikâyemiz (spec §19) -----------------------------------------------------------------------------------
/** The five chapters with the tasks each needs, the tasks done so far and the chapters opened. */
export async function storyOf(x, q = db) {
  const steps = relStoryStepsOf(live().relStorySteps) ?? REL_STORY_STEPS;
  const done = (await q.query('SELECT count(*)::int AS n FROM relationship_task_done WHERE bond_id = $1', [x.id])).rows[0].n;
  const open = new Set(
    (await q.query("SELECT (data->>'chapter')::int AS c FROM relationship_memories WHERE bond_id = $1 AND kind = 'story'", [x.id])).rows.map((r) => r.c),
  );
  return { done, chapters: REL_STORY.map((title, i) => ({ chapter: i + 1, title, need: steps[i], open: open.has(i + 1) })) };
}

/**
 * Opens the chapters the couple's tasks have reached (once each): a card in Anılarımız (the chapter's badge in the
 * collection) and a notice to both. No money, no penalty, nothing that ends (spec §19).
 */
export async function checkStory(x) {
  const s = await storyOf(x);
  for (const c of s.chapters) {
    if (c.open || s.done < c.need) continue;
    const r = await db.query(
      `INSERT INTO relationship_memories (bond_id, kind, data, approved_at, ref) VALUES ($1, 'story', $2, now(), $3) ON CONFLICT (bond_id, ref) DO NOTHING RETURNING id`,
      [x.id, JSON.stringify({ chapter: c.chapter, title: c.title }), `sys:story:${c.chapter}`],
    );
    if (!r.rowCount) continue;
    for (const target of [x.a, x.b]) {
      await systemNotice({
        target,
        category: 'bond',
        ref: `rel-story:${x.id}:${c.chapter}`,
        push: false,
        title: `📖 Bizim Hikâyemiz: ${c.title}`,
        body: `Ortak görevlerinizle hikâyenizin ${c.chapter}. bölümü açıldı. Anılarınıza bir kart eklendi.`,
        data: { relationship: true, event: 'story', chapter: c.chapter },
        link: LINK,
      });
    }
    line([x.a, x.b], 'relationship', { event: 'story', id: Number(x.id), chapter: c.chapter });
  }
}

// --- Anniversaries ----------------------------------------------------------------------------------------------
/** The milestones and the next one of a relationship that began `since` (its day count as relationshipDays). */
export function anniversaryView(days, reached) {
  const all = relAnniversariesOf(live().relAnniversaries);
  const next = all.find((d) => d > days) ?? null;
  return {
    days: all,
    reached: all.filter((d) => reached.includes(d)),
    next: next ? { days: next, left: next - days } : null,
  };
}

/** Each relationship that has reached a milestone it hasn't been told: its card, a notice to both, a live event. */
export async function anniversaryTick() {
  const marks = relAnniversariesOf(live().relAnniversaries);
  if (!marks.length) return 0;
  const r = await db.query(
    `SELECT x.id, x.a, x.b, m.d, ua.name AS a_name, ub.name AS b_name FROM bonds x
       JOIN relationship_members rm ON rm.bond_id = x.id AND rm.user_id = x.a
       JOIN users ua ON ua.id = x.a JOIN users ub ON ub.id = x.b
       CROSS JOIN unnest($1::int[]) AS m(d)
      WHERE x.status = 'active' AND x.accepted_at IS NOT NULL
        AND ${TODAY} - (x.accepted_at AT TIME ZONE 'Europe/Istanbul')::date + 1 >= m.d
        AND NOT EXISTS (SELECT 1 FROM relationship_anniversaries v WHERE v.bond_id = x.id AND v.days = m.d)
      ORDER BY x.id, m.d LIMIT 500`,
    [marks],
  );
  let told = 0;
  for (const x of r.rows) {
    const ins = await db.query('INSERT INTO relationship_anniversaries (bond_id, days) VALUES ($1, $2) ON CONFLICT DO NOTHING RETURNING days', [x.id, x.d]);
    if (!ins.rowCount) continue;
    told++;
    await systemCard(Number(x.id), 'anniversary', { days: x.d }, `anniversary:${x.d}`);
    for (const [target, partner] of [[x.a, x.b_name], [x.b, x.a_name]]) {
      await systemNotice({
        target,
        category: 'bond',
        ref: `rel-anniv:${x.id}:${x.d}`,
        push: true,
        title: `💗 ${x.d}. gününüz kutlu olsun`,
        body: `${partner} ile ilişkinizin ${x.d}. günü. Anılarınıza bir kart eklendi.`,
        data: { relationship: true, event: 'anniversary', days: x.d },
        link: LINK,
      });
    }
    line([x.a, x.b], 'relationship', { event: 'anniversary', id: Number(x.id), days: x.d });
  }
  return told;
}

// --- Memories ---------------------------------------------------------------------------------------------------
/** The system's own card (approved at once), once per `key` (the start, a level, an anniversary, an award). */
export async function systemCard(bondId, kind, data, key, q = db) {
  await q.query(
    `INSERT INTO relationship_memories (bond_id, kind, data, approved_at, ref) VALUES ($1, $2, $3, now(), $4) ON CONFLICT (bond_id, ref) DO NOTHING`,
    [bondId, kind, JSON.stringify(data ?? {}), `sys:${key}`],
  );
}

const memoryView = (m, mineA) => ({
  id: Number(m.id),
  kind: m.kind,
  by: m.by_a === null ? null : m.by_a === mineA ? 'me' : 'partner',
  body: m.body ?? null,
  cover: m.cover,
  data: m.data ?? {},
  approved: !!m.approved_at,
  at: m.created_at,
});

/** The two partners' memories, newest first (the waiting ones too), 30 a page. */
export async function memoriesOf(bondId, mineA, offset = 0) {
  const r = await db.query(
    `SELECT * FROM relationship_memories WHERE bond_id = $1 AND deleted_at IS NULL ORDER BY created_at DESC, id DESC LIMIT 31 OFFSET $2`,
    [bondId, offset],
  );
  return { memories: r.rows.slice(0, 30).map((m) => memoryView(m, mineA)), next: r.rows.length > 30 ? offset + 30 : null };
}
/** Someone else's view: approved ones only, no author. */
export async function sharedMemoriesOf(bondId, offset = 0) {
  const r = await db.query(
    `SELECT * FROM relationship_memories WHERE bond_id = $1 AND deleted_at IS NULL AND approved_at IS NOT NULL ORDER BY created_at DESC, id DESC LIMIT 31 OFFSET $2`,
    [bondId, offset],
  );
  return { memories: r.rows.slice(0, 30).map((m) => ({ ...memoryView(m, null), by: null })), next: r.rows.length > 30 ? offset + 30 : null };
}

/** A text memory by one partner (Lv3's Anı defteri), waiting for the other's yes. Idempotent on `ref`. */
export async function writeMemory(me, x, body) {
  const r = rules();
  if (!relHasPrivilege(x.heart_level, 'REL_MEMORIES')) throw new HttpError(403, 'Anı defteri Kalp Seviyesi 3’te açılır');
  if (r.relMemoryMax === 0) throw new HttpError(403, 'Anı yazma şu an kapalı');
  const ref = typeof body.ref === 'string' && /^[A-Za-z0-9_-]{6,64}$/.test(body.ref) ? body.ref : null;
  if (!ref) throw new HttpError(400, 'Geçersiz istek kimliği');
  const txt = await assertClean(text(body.text, 1, r.relMemoryMax, 'Anı'), me, 'relationship.memory', 'text');
  const cover = REL_COVERS.includes(body.cover) ? body.cover : REL_COVERS[0];
  const mineA = x.a === me.id;
  const old = (await db.query('SELECT * FROM relationship_memories WHERE bond_id = $1 AND ref = $2', [x.id, ref])).rows[0];
  if (old) return memoryView(old, mineA);
  const today = (await db.query(`SELECT count(*)::int AS n FROM relationship_memories WHERE bond_id = $1 AND kind = 'text' AND by_a = $2 AND created_at >= ${TODAY}::timestamp AT TIME ZONE 'Europe/Istanbul'`, [x.id, mineA])).rows[0].n;
  if (today >= r.relMemoryDayMax) throw new HttpError(429, `Bugün en çok ${r.relMemoryDayMax} anı yazabilirsiniz`);
  const ins = await db.query(
    `INSERT INTO relationship_memories (bond_id, kind, by_a, body, cover, ref) VALUES ($1, 'text', $2, $3, $4, $5)
     ON CONFLICT (bond_id, ref) DO NOTHING RETURNING *`,
    [x.id, mineA, txt, cover, ref],
  );
  const m = ins.rows[0] ?? (await db.query('SELECT * FROM relationship_memories WHERE bond_id = $1 AND ref = $2', [x.id, ref])).rows[0];
  line([mineA ? x.b : x.a], 'relationship', { event: 'memory', id: Number(x.id), memory: Number(m.id) });
  return memoryView(m, mineA);
}

/** The partner's yes to a memory the other wrote: it becomes theirs; its İDP (once) and the tasks. */
export async function approveMemory(me, x, id) {
  const mineA = x.a === me.id;
  const r = await db.query(
    `UPDATE relationship_memories SET approved_at = now() WHERE id = $1 AND bond_id = $2 AND kind = 'text' AND by_a = $3 AND approved_at IS NULL AND deleted_at IS NULL RETURNING *`,
    [id, x.id, !mineA],
  );
  if (!r.rowCount) {
    const m = (await db.query('SELECT * FROM relationship_memories WHERE id = $1 AND bond_id = $2 AND deleted_at IS NULL', [id, x.id])).rows[0];
    if (!m) throw new HttpError(404, 'Anı bulunamadı');
    if (m.by_a === mineA) throw new HttpError(409, 'Kendi yazdığınız anıyı partneriniz onaylar');
    return memoryView(m, mineA);
  }
  const rr = rules();
  if (rr.relXpMemory > 0) await queueXp(db, { bondId: Number(x.id), source: 'memory', key: `memory:${id}`, amount: rr.relXpMemory, byA: !mineA });
  await checkTasks(Number(x.id));
  line([x.a, x.b], 'relationship', { event: 'memory', id: Number(x.id), memory: Number(id) });
  return memoryView(r.rows[0], mineA);
}

/** Either partner removes a memory (it is hidden for both; its İDP, if any, stays earned). */
export async function deleteMemory(me, x, id) {
  const mineA = x.a === me.id;
  const r = await db.query(`UPDATE relationship_memories SET deleted_at = now(), deleted_by = $3 WHERE id = $1 AND bond_id = $2 AND deleted_at IS NULL RETURNING id`, [id, x.id, mineA ? 'a' : 'b']);
  if (!r.rowCount) throw new HttpError(404, 'Anı bulunamadı');
  line([x.a, x.b], 'relationship', { event: 'memory', id: Number(x.id), memory: Number(id) });
  return { deleted: true };
}

// --- The couple's cover and motto (asked, then the partner's yes) ----------------------------------------------
export function profileOf(x, mineA) {
  const p = x.rel_pending;
  return {
    cover: x.rel_cover ?? null,
    motto: x.rel_motto ?? null,
    pending: p ? { cover: p.cover ?? null, motto: p.motto ?? null, mine: p.byA === mineA, at: p.at ?? null } : null,
  };
}

/** Asks the partner for a new cover and/or motto (one waiting change at a time; asking again replaces mine). */
export async function askProfile(me, x, body) {
  const r = rules();
  const mineA = x.a === me.id;
  if (x.rel_pending && x.rel_pending.byA !== mineA) throw new HttpError(409, 'Partnerinizin önerdiği değişiklik yanıtınızı bekliyor');
  const change = {};
  if (body.cover !== undefined) {
    if (!REL_COVERS.includes(body.cover)) throw new HttpError(400, 'Geçersiz kapak');
    change.cover = body.cover;
  }
  if (body.motto !== undefined) {
    change.motto = body.motto === '' || body.motto === null ? '' : await assertClean(text(body.motto, 1, r.relMottoMax, 'Ortak söz'), me, 'relationship.motto', 'motto');
  }
  if (!Object.keys(change).length) throw new HttpError(400, 'Kapak ya da söz gerekli');
  const pending = { ...change, byA: mineA, at: new Date().toISOString() };
  await db.query('UPDATE bonds SET rel_pending = $2 WHERE id = $1', [x.id, JSON.stringify(pending)]);
  line([mineA ? x.b : x.a], 'relationship', { event: 'profile', id: Number(x.id) });
  return profileOf({ ...x, rel_pending: pending }, mineA);
}

/** The partner's answer (yes: applied; no: dropped); the asker's own "no" withdraws it. */
export async function answerProfile(me, x, yes) {
  const mineA = x.a === me.id;
  const p = x.rel_pending;
  if (!p) throw new HttpError(404, 'Bekleyen değişiklik yok');
  const asker = p.byA === mineA;
  if (yes && asker) throw new HttpError(409, 'Değişikliği partneriniz onaylar');
  const cover = yes && p.cover !== undefined ? p.cover : x.rel_cover;
  const motto = yes && p.motto !== undefined ? p.motto || null : x.rel_motto;
  const r = await db.query('UPDATE bonds SET rel_cover = $2, rel_motto = $3, rel_pending = NULL WHERE id = $1 AND rel_pending IS NOT NULL RETURNING rel_cover, rel_motto', [x.id, cover, motto]);
  if (!r.rowCount) throw new HttpError(409, 'Değişiklik zaten yanıtlandı');
  line([x.a, x.b], 'relationship', { event: 'profile', id: Number(x.id) });
  return profileOf({ ...x, rel_cover: r.rows[0].rel_cover, rel_motto: r.rows[0].rel_motto, rel_pending: null }, mineA);
}

// --- The collection ---------------------------------------------------------------------------------------------
/**
 * Yüzüklerimiz and Koleksiyonumuz: the rings (the proposal's gift and the ring gifts the two sent each other while
 * together), the hearts reached, the ranking awards and the anniversaries.
 */
export async function collectionOf(x, mineA, ringIds) {
  const g = await db.query(
    `${PLAN_PER_CALL} SELECT gift_id, sender, count, unit_price, created_at FROM gift_events
      WHERE ((sender = $1 AND recipient = $2) OR (sender = $2 AND recipient = $1)) AND created_at >= $3 AND gift_id = ANY($4::text[])
      ORDER BY created_at DESC LIMIT 100`,
    [x.a, x.b, x.accepted_at ?? new Date(0), ringIds],
  );
  const aw = await db.query(`SELECT board, rank, kind, title, period_start::text AS period, ends_at FROM relationship_awards WHERE bond_id = $1 ORDER BY period_start DESC LIMIT 50`, [x.id]);
  const an = await db.query('SELECT days, reached_at FROM relationship_anniversaries WHERE bond_id = $1 ORDER BY days', [x.id]);
  const st = await db.query("SELECT (data->>'chapter')::int AS chapter, data->>'title' AS title, created_at FROM relationship_memories WHERE bond_id = $1 AND kind = 'story' ORDER BY 1", [x.id]);
  return {
    story: st.rows.map((c) => ({ chapter: c.chapter, title: c.title, at: c.created_at })),
    rings: g.rows.map((e) => ({ gift: e.gift_id, count: e.count, price: Number(e.unit_price), from: (e.sender === x.a) === mineA ? 'me' : 'partner', at: e.created_at })),
    awards: aw.rows.map((a) => ({ board: a.board, rank: a.rank, kind: a.kind, title: a.title, period: a.period, endsAt: a.ends_at })),
    anniversaries: an.rows.map((a) => ({ days: a.days, at: a.reached_at })),
  };
}
