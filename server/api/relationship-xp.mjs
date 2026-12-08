// İlişki Deneyim Puanı (İDP) and the Kalp Seviyesi (the owners' relationship spec §5–§10; docs/ILISKI_SISTEMI_PLAN.md,
// Faz 2; migration 152). Every point starts as an event with a key of its own (relationship_xp_events), so the same
// gift, day or ten minutes never count twice; the applier gives each event what the couple's day still allows (its
// source's cap and the day's total, Canlı ayarlar › İlişki) and adds it to the relationship (bonds.xp, heart_level).
//
// The feeds (each never fails what it hangs on):
//   gift    a gift between the two partners (bonds.mjs addBondCoins, in the gift's transaction): its coins; the day's
//           coins / rel_gift_coins is the gift İDP, capped. A store refund (jeton.mjs) is the same, negative.
//   chat    each partner sent the other rel_chat_min messages today (messages.mjs; quick replies and automatic ones
//           don't count): once a day.
//   visit   both opened İlişki Merkezi today (POST /api/relationships/visit): once a day.
//   room    both in the same voice room (room-rank.mjs's minute count, LiveKit's list): each rel_room_unit_min minutes.
//   voice   both on a mic with the microphone on, and each phone reported rel_voice_min_sec of talk (the room ranking's
//           reports): each rel_room_unit_min minutes of it.
//   day     both did something that counts today: once a day.
//   call    a one-on-one call between the two (one-on-one.mjs endCall): each whole minute.
//   loss    the night's losses (relationship-decay.mjs): negative, never below 0.
//   admin   staff's correction (with its reason, audited); migration: the points of a Çift bond of before.
// A level reached is told once (heart_said): a live event to both phones, a SimilarClub Sistem notice, a push to whoever
// wants relationship notifications. Each phone celebrates it once (heart_seen_a / _b, POST /api/relationships/celebrated).
// The nightly losses (relationship-decay.mjs, source 'loss') take points back: the level follows them down, and a loss
// that leaves 0 ends the relationship (end_reason 'zero'); a level lost is told once too.
//
// Locks: the applier takes an event (FOR UPDATE SKIP LOCKED), then its bond (FOR NO KEY UPDATE, which a gift's insert
// of an event row doesn't wait for), then the day; the feeds write a day in one statement and queue events, holding
// nothing else. A gift's transaction writes its bond row and queues its event; it never touches a day.
import { db, env, tx } from './core.mjs';
import { line } from './live-line.mjs';
import { live } from './live-settings.mjs';
import { notify } from './push.mjs';
import { systemNotice } from './system-notices.mjs';
import { checkTasks, systemCard } from './relationship-life.mjs';
import { XP_SOURCES, heartLevelOf, relLevelTable, relPrivilegesAt, relRulesOf } from './relationship-rules.mjs';

const TODAY = "(now() AT TIME ZONE 'Europe/Istanbul')::date";
const LINK = '/kullanici/me?tab=iliski';
const rulesNow = () => {
  const s = live();
  return { ...relRulesOf(s), table: relLevelTable(s) };
};

/** The relationship two people share (their bond's id, and whether `a` is its a), or null. */
async function pairOf(q, a, b) {
  const r = await q.query(
    `SELECT x.id, x.a FROM relationship_members m1 JOIN relationship_members m2 ON m2.bond_id = m1.bond_id AND m2.user_id = $2
       JOIN bonds x ON x.id = m1.bond_id WHERE m1.user_id = $1 AND x.status = 'active'`,
    [a, b],
  );
  return r.rows[0] ? { id: Number(r.rows[0].id), aIsA: r.rows[0].a === a } : null;
}

/** Queues an event (once per key); the applier runs a moment later. `day` null: today. → whether it was new. */
export async function queueXp(q, { bondId, source, key, amount, byA = null, day = null, note = null }) {
  const r = await q.query(
    `INSERT INTO relationship_xp_events (bond_id, source, source_key, amount, by_a, day, note)
     VALUES ($1, $2, $3, $4, $5, coalesce($6::date, ${TODAY}), $7) ON CONFLICT (bond_id, source_key) DO NOTHING RETURNING id`,
    [bondId, source, key, amount, byA, day, note],
  );
  if (r.rowCount) xpSoon();
  return r.rowCount > 0;
}

/** A valid day (spec §6): both did something that counts. Queued once a day. */
const dayEvent = (q, bondId, day, rules) => (rules.relXpDay > 0 ? queueXp(q, { bondId, source: 'day', key: `day:${day}`, amount: rules.relXpDay, day }) : null);

/**
 * Inside a gift's transaction (bonds.mjs addBondCoins): coins between the two partners count. `giftEvent`: the
 * gift_events row (its key). The proposal's own gift counts when the two accept (`key`: proposal).
 */
export async function giftXp(c, sender, recipient, coins, giftEvent, key = null) {
  if (!(coins > 0) || (!giftEvent && !key)) return;
  const p = await pairOf(c, sender, recipient);
  if (!p) return;
  await queueXp(c, { bondId: p.id, source: 'gift', key: key ?? `gift:${giftEvent}`, amount: coins, byA: p.aIsA });
}

/**
 * Inside a store refund (jeton.mjs refundPurchase), for the diamond locks it reverses: a gift between partners that
 * counted gives back its coins (`refund`: the purchase, so a second refund of other lots counts again).
 */
export async function reverseGiftXp(c, locks, refund) {
  const gifts = locks.filter((k) => k.gift_event && Number(k.amount) > 0);
  if (!gifts.length) return;
  // One read for all of them, by key (relationship_xp_events_gift, migration 220): every account on the purchase's
  // trail is locked meanwhile, and most of a purchase's gifts were not between partners.
  const r = await c.query(
    `SELECT DISTINCT ON (source_key) source_key, bond_id, by_a, day::text AS day FROM relationship_xp_events
      WHERE source = 'gift' AND source_key = ANY($1::text[]) ORDER BY source_key, id`,
    [[...new Set(gifts.map((k) => `gift:${k.gift_event}`))]],
  );
  const counted = new Map(r.rows.map((e) => [e.source_key, e]));
  for (const k of gifts) {
    const e = counted.get(`gift:${k.gift_event}`);
    if (!e) continue;
    await queueXp(c, { bondId: Number(e.bond_id), source: 'gift', key: `gift-rev:${k.gift_event}:${refund}:${k.id}`, amount: -Number(k.amount), byA: e.by_a, day: e.day, note: 'Satın alma iadesi' });
  }
}

/** Writes today's row of a couple (one statement) and returns it. `set`: SQL assignments for an existing row. */
async function bumpDay(bondId, insertCols, insertVals, set) {
  const cols = ['bond_id', 'day', ...insertCols];
  const vals = [bondId, ...insertVals];
  const r = await db.query(
    `INSERT INTO relationship_days (${cols.join(', ')}) VALUES ($1, ${TODAY}${insertVals.map((_, i) => `, $${i + 2}`).join('')})
     ON CONFLICT (bond_id, day) DO UPDATE SET ${set}
     RETURNING day::text AS day, visit_a, visit_b, msg_a, msg_b, room_sec, voice_sec, act_a, act_b, xp_day`,
    vals,
  );
  return r.rows[0];
}

/** POST /api/relationships/visit: I opened İlişki Merkezi today; both did → the visit's İDP. */
export async function visitXp(uid) {
  const r = await db.query(`SELECT x.id, x.a = $1 AS mine_a FROM relationship_members m JOIN bonds x ON x.id = m.bond_id WHERE m.user_id = $1 AND x.status = 'active'`, [uid]);
  const p = r.rows[0];
  if (!p) return null;
  const side = p.mine_a ? 'a' : 'b';
  const d = await bumpDay(Number(p.id), [`visit_${side}`, `act_${side}`], [true, true], `visit_${side} = true, act_${side} = true`);
  const rules = rulesNow();
  if (d.visit_a && d.visit_b && rules.relXpVisit > 0) await queueXp(db, { bondId: Number(p.id), source: 'visit', key: `visit:${d.day}`, amount: rules.relXpVisit, day: d.day });
  if (d.act_a && d.act_b) await dayEvent(db, Number(p.id), d.day, rules);
  return d;
}

/**
 * After a direct message (messages.mjs): written ones only. Each side's count today; once both wrote rel_chat_min, every
 * message between them is rel_xp_chat İDP (the ones before it too), up to the day's cap (owners' table, 6 Dec 2026).
 */
export async function messageXp(sender, recipient, source) {
  if (source !== 'manual') return;
  const p = await pairOf(db, sender, recipient);
  if (!p) return;
  const side = p.aIsA ? 'a' : 'b';
  const d = await bumpDay(p.id, [`msg_${side}`, `act_${side}`], [1, true], `msg_${side} = relationship_days.msg_${side} + 1, act_${side} = true`);
  const rules = rulesNow();
  const min = rules.relChatMin;
  if (rules.relXpChat > 0 && rules.relCapChat > 0 && d.msg_a >= min && d.msg_b >= min) {
    const before = { a: d.msg_a - (side === 'a' ? 1 : 0), b: d.msg_b - (side === 'b' ? 1 : 0) };
    const total = d.msg_a + d.msg_b;
    const last = Math.min(total, Math.ceil(rules.relCapChat / rules.relXpChat));
    for (let k = before.a >= min && before.b >= min ? total : 1; k <= last; k++) await queueXp(db, { bondId: p.id, source: 'chat', key: `chat:${d.day}:${k}`, amount: rules.relXpChat, day: d.day });
  }
  if (d.act_a && d.act_b) await dayEvent(db, p.id, d.day, rules);
}

/**
 * Inside a one-on-one call's end (one-on-one.mjs endCall, its transaction): partners who talked get rel_xp_call İDP a
 * whole minute, once per call (capped by the day).
 */
export async function callXp(c, k, seconds) {
  const minutes = Math.floor(Number(seconds) / 60);
  if (!(minutes > 0)) return;
  const rules = rulesNow();
  if (!(rules.relXpCall > 0) || !(rules.relCapCall > 0)) return;
  const p = await pairOf(c, k.caller, k.callee);
  if (!p) return;
  await queueXp(c, { bondId: p.id, source: 'call', key: `call:${k.id}`, amount: minutes * rules.relXpCall, byA: p.aIsA, note: `${minutes} dk` });
}

let lastTick = 0;
/**
 * room-rank.mjs's count of every open room (each minute, Canlı ayarlar rank_every_sec): `rooms` is
 * [{ people: [{ identity, seat, micOn, talkSec }] }] with LiveKit's list. Two partners in the same room add the seconds
 * since the last count to their room time, and to their voice time when both sit on a mic with it on and each talked
 * rel_voice_min_sec; every rel_room_unit_min minutes of each is one event. A count run by hand adds only the time
 * since the last one.
 */
export async function roomTick(rooms, everySec, now = Date.now()) {
  const secs = lastTick ? Math.max(0, Math.min(2 * everySec, Math.round((now - lastTick) / 1000))) : everySec;
  lastTick = now;
  if (!secs) return 0;
  const rules = rulesNow();
  const who = new Map();
  rooms.forEach((r, i) => r.people.forEach((p) => who.set(p.identity, { room: i, ...p })));
  if (who.size < 2) return 0;
  const pairs = await db.query(
    `SELECT DISTINCT x.id, x.a, x.b FROM relationship_members m JOIN bonds x ON x.id = m.bond_id
      WHERE m.user_id = ANY($1::uuid[]) AND x.status = 'active' AND x.a = ANY($1::uuid[]) AND x.b = ANY($1::uuid[])`,
    [[...who.keys()]],
  );
  const unit = rules.relRoomUnitMin * 60;
  let n = 0;
  for (const x of pairs.rows) {
    const pa = who.get(x.a);
    const pb = who.get(x.b);
    if (!pa || !pb || pa.room !== pb.room) continue;
    const talks = (p) => p.seat !== null && p.seat !== undefined && p.micOn !== false && (p.talkSec ?? 0) >= rules.relVoiceMinSec;
    const voice = talks(pa) && talks(pb) ? secs : 0;
    const d = await bumpDay(Number(x.id), ['room_sec', 'voice_sec', 'act_a', 'act_b'], [secs, voice, true, true], `room_sec = relationship_days.room_sec + ${secs}, voice_sec = relationship_days.voice_sec + ${voice}, act_a = true, act_b = true`);
    n++;
    for (const [src, total, add, amount] of [
      ['room', d.room_sec, secs, rules.relXpRoom],
      ['voice', d.voice_sec, voice, rules.relCapVoice > 0 ? rules.relXpVoice : 0],
    ]) {
      if (!(amount > 0) || !add) continue;
      for (let k = Math.floor((total - add) / unit) + 1; k <= Math.floor(total / unit); k++) await queueXp(db, { bondId: Number(x.id), source: src, key: `${src}:${d.day}:${k}`, amount, day: d.day });
    }
    await dayEvent(db, Number(x.id), d.day, rules);
  }
  return n;
}

// --- The applier ------------------------------------------------------------------------------------------------
let applying = false;
let soonTimer = null;
/** Runs the applier a moment after a feed queued something (after its transaction, if any). */
export function xpSoon() {
  if (soonTimer) return;
  soonTimer = setTimeout(() => {
    soonTimer = null;
    void applyXp().catch((e) => console.error('relationship xp', e.message));
  }, 300);
  soonTimer.unref?.();
}

/** One event: what its source and the day still allow, onto the day, the event and the relationship. */
async function applyOne(c, e, rules, changed) {
  const b = (
    await c.query(
      `SELECT x.id, x.a, x.b, x.status, x.xp, x.heart_level, EXISTS (SELECT 1 FROM relationship_members m WHERE m.bond_id = x.id) AS rel
         FROM bonds x WHERE x.id = $1 FOR NO KEY UPDATE`,
      [e.bond_id],
    )
  ).rows[0];
  const done = (granted) => c.query('UPDATE relationship_xp_events SET granted = $2, applied_at = now() WHERE id = $1', [e.id, granted]);
  // An ended relationship takes no more points (its İDP stays as it was; a new one starts from 0).
  if (!b || b.status !== 'active' || !b.rel) return done(0);
  // The day as text (a pg date would come as a local midnight Date).
  const day = e.day_s;
  await c.query('INSERT INTO relationship_days (bond_id, day) VALUES ($1, $2) ON CONFLICT DO NOTHING', [b.id, day]);
  const d = (await c.query('SELECT * FROM relationship_days WHERE bond_id = $1 AND day = $2 FOR UPDATE', [b.id, day])).rows[0];
  const amount = Number(e.amount);
  const room = Math.max(0, rules.relXpDailyMax - d.xp);
  const sets = {};
  let delta;
  if (e.source === 'gift') {
    // The day's coins make the gift İDP (capped); a refund lowers the coins and takes back what they no longer make.
    const coins = Number(d.gift_coins) + amount;
    const natural = Math.min(rules.relCapGift, Math.floor(Math.max(0, coins) / rules.relGiftCoins));
    delta = natural - d.xp_gift;
    if (delta > 0) delta = Math.min(delta, room);
    sets.gift_coins = coins;
    sets.xp_gift = d.xp_gift + delta;
    if (amount > 0 && e.by_a !== null) sets[e.by_a ? 'act_a' : 'act_b'] = true;
  } else if (XP_SOURCES[e.source]) {
    const col = `xp_${e.source}`;
    const cap = rules[XP_SOURCES[e.source].cap];
    delta = amount >= 0 ? Math.max(0, Math.min(amount, cap - d[col], room)) : Math.max(amount, -d[col]);
    sets[col] = d[col] + delta;
  } else {
    // Staff's correction and a bond of before's points: as they are (never below 0 in all).
    delta = Math.max(amount, -Number(b.xp));
  }
  if (XP_SOURCES[e.source]) sets.xp = d.xp + delta;
  const keys = Object.keys(sets);
  if (keys.length) await c.query(`UPDATE relationship_days SET ${keys.map((k, i) => `${k} = $${i + 3}`).join(', ')} WHERE bond_id = $1 AND day = $2`, [b.id, day, ...keys.map((k) => sets[k])]);
  await done(delta);
  if (delta !== 0) {
    const xp = Math.max(0, Number(b.xp) + delta);
    const level = heartLevelOf(xp, rules.table.map((t) => t.xp));
    // A night's loss that takes the points to 0 ends the relationship (owners, 6 Dec 2026); one write of the row.
    const ends = e.source === 'loss' && xp === 0 && Number(b.xp) > 0;
    await c.query(
      `UPDATE bonds SET xp = $2, heart_level = $3${ends ? ", status = 'ended', ended_at = now(), end_reason = 'zero'" : ''} WHERE id = $1`,
      [b.id, xp, level],
    );
    changed.add(Number(b.id));
  }
  // A gift that made both active today makes it a valid day.
  if (e.source === 'gift' && (sets.act_a ?? d.act_a) && (sets.act_b ?? d.act_b) && d.xp_day === 0) await dayEvent(c, Number(b.id), day, rules);
}

/** Applies every queued event, up to 100 a transaction; then tells the levels reached. → how many were applied. */
export async function applyXp() {
  if (applying) return 0;
  applying = true;
  let total = 0;
  try {
    const rules = rulesNow();
    for (;;) {
      const changed = new Set();
      const touched = new Set();
      const [n, more] = await tx(async (c) => {
        const r = await c.query('SELECT *, day::text AS day_s FROM relationship_xp_events WHERE granted IS NULL ORDER BY id LIMIT 100 FOR UPDATE SKIP LOCKED');
        let applied = 0;
        for (const e of r.rows) {
          // A bond is written once a transaction, its later events wait for the next one: Postgres checks a row's keys
          // again when this transaction wrote it before, which waits for the two people's accounts, while a gift or an
          // end between them holds those and waits for the bond (a deadlock).
          if (changed.has(Number(e.bond_id))) continue;
          await applyOne(c, e, rules, changed);
          applied++;
          if (e.source !== 'task') touched.add(Number(e.bond_id));
        }
        return [applied, r.rowCount === 100 || applied < r.rowCount];
      });
      total += n;
      if (changed.size) await tellHearts([...changed], rules);
      // The shared tasks these points may have finished (relationship-life.mjs; a task's own points finish none).
      for (const id of touched) await checkTasks(id).catch((e) => console.error('relationship tasks', e.message));
      if (!more) break;
    }
    return total;
  } finally {
    applying = false;
  }
}

/**
 * After points moved: both phones hear it (a live event: the heart and the bar change at once), and a level reached
 * above the one told is told once (SimilarClub Sistem to both, a push to whoever wants relationship notifications).
 */
export async function tellHearts(ids, rules = rulesNow()) {
  const r = await db.query(
    `SELECT x.id, x.a, x.b, x.status, x.heart_level, x.heart_said, ua.name AS a_name, ub.name AS b_name,
            coalesce(pa.notify, true) AS a_notify, coalesce(pb.notify, true) AS b_notify
       FROM bonds x JOIN users ua ON ua.id = x.a JOIN users ub ON ub.id = x.b
       LEFT JOIN relationship_prefs pa ON pa.user_id = x.a LEFT JOIN relationship_prefs pb ON pb.user_id = x.b
      WHERE x.id = ANY($1::bigint[])`,
    [ids],
  );
  for (const x of r.rows) {
    const id = Number(x.id);
    if (x.heart_level > x.heart_said) {
      const t = rules.table[x.heart_level - 1] ?? { title: `Lv.${x.heart_level}` };
      // Anılarımız keeps a card of each level reached (once each).
      for (let lv = x.heart_said + 1; lv <= x.heart_level; lv++) await systemCard(id, 'level', { level: lv, title: rules.table[lv - 1]?.title ?? `Lv.${lv}` }, `level:${lv}`);
      const opened = relPrivilegesAt(x.heart_level).map((p) => p.label);
      for (const [target, partner] of [[x.a, { id: x.b, name: x.b_name }], [x.b, { id: x.a, name: x.a_name }]]) {
        await systemNotice({
          target,
          category: 'bond',
          ref: `bond:${id}:heart:${x.heart_level}`,
          push: false,
          title: `💗 Kalp Seviyesi ${x.heart_level}: ${t.title}`,
          body: [`Tebrikler! ${partner.name} ile birlikte ${t.title} seviyesine ulaştınız.`, opened.length ? `Açılanlar: ${opened.join(', ')}.` : null].filter(Boolean).join('\n'),
          data: { bond: id, kind: 'cift', relationship: true, event: 'heart_level', level: x.heart_level, partner, status: 'done' },
          link: LINK,
        });
      }
      const wants = [x.a_notify ? x.a : null, x.b_notify ? x.b : null].filter(Boolean);
      if (wants.length) notify(wants, { title: `💗 ${t.title}`, body: `Tebrikler! Birlikte ${t.title} seviyesine ulaştınız.`, data: { type: 'relationship', event: 'level', id, level: x.heart_level } });
    }
    // A level lost to the night's losses (an ended relationship hears of its end instead): told once a day and level.
    if (x.heart_level < x.heart_said && x.status === 'active') {
      const t = rules.table[x.heart_level - 1] ?? { title: `Lv.${x.heart_level}` };
      for (const [target, partner] of [[x.a, { id: x.b, name: x.b_name }], [x.b, { id: x.a, name: x.a_name }]]) {
        await systemNotice({
          target,
          category: 'bond',
          ref: `bond:${id}:heart-down:${x.heart_level}:${new Date().toISOString().slice(0, 10)}`,
          push: false,
          title: `💔 Kalp seviyeniz düştü: Lv.${x.heart_level} ${t.title}`,
          body: `${partner.name} ile ilişkinizin puanı, tamamlanmayan günlük hedefler yüzünden düştü. Nedenlerini İlişki Merkezi › Puan geçmişi'nde görebilirsiniz. Hedefleri tamamlayarak yeniden yükselebilirsiniz.`,
          data: { bond: id, kind: 'cift', relationship: true, event: 'heart_down', level: x.heart_level, partner, status: 'done' },
          link: LINK,
        });
      }
    }
    if (x.heart_level !== x.heart_said) await db.query('UPDATE bonds SET heart_said = $2 WHERE id = $1 AND heart_said = $3', [id, x.heart_level, x.heart_said]);
    line([x.a, x.b], 'relationship', { event: x.heart_level > x.heart_said ? 'level' : 'xp', id, level: x.heart_level });
  }
}

let timer = null;
/** The applier also runs on its own (a feed's kick may be lost to a restart): every REL_XP_MS (5 s). */
export function startRelationshipXp() {
  if (timer) return;
  const every = Number(env.REL_XP_MS);
  timer = setInterval(() => void applyXp().catch((e) => console.error('relationship xp', e.message)), Number.isFinite(every) && every >= 100 ? every : 5000);
  timer.unref();
}
export function stopRelationshipXp() {
  clearInterval(timer);
  timer = null;
}
