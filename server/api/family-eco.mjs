// Aile ekosistemi (the owners' family spec §12, §17, §18; Aile Faz 5): Aile Hazinesi (union points, never money,
// open cosmetic chests: each tier gives the next piece of its list, no chance), the collection (the family's pieces
// and each member's, worn in slots, some for a time; a member's piece from a family stays after they leave only when
// it `keeps`), and Birlik Anıtı (a month's five stages built from what members do together, never from coins; each
// stage gives experience, union points and pieces once, and phones celebrate it once). With it on, the old weekly
// chests that paid reward coins close (owners' decision #2): an older app hears "güncelle" and gets no coins.
//
//   GET  /api/family/treasury                    → { on, abp, chests, opened, may }
//   POST /api/family/treasury/open { tier }      → { item, abp }          (Aile yetkileri: treasury)
//   GET  /api/family/collection                  → { on, family: { items, equipped }, me: { items, equipped } }
//   POST /api/family/collection/equip { item, on } → { equipped }        (the family's: Aile yetkileri: profile)
//   GET  /api/family/monument                    → { on, season, points, stage, stages, celebrate }
//   POST /api/family/monument/seen { stage }     → { ok }
//   GET  /api/admin/families/items               → { items }            (admin, panel)
//   POST /api/admin/families/items { id, … }     → { item }             (add or change a piece)
//   POST /api/admin/families/items/delete { item }  → { deleted, families, members }  (taken back everywhere)
//   POST /api/admin/families/items/grant  { id, item, reason } → { ok }
//   POST /api/admin/families/items/revoke { id, item, reason } → { ok }
//   GET  /api/admin/families/monument?id=        → { seasons }
import { HttpError, auth, clientIp, db, int, limit, readJson, tx } from './core.mjs';
import { systemSay } from './family-assistant.mjs';
import { rankStep } from './family-rules.mjs';
import { write } from './family-score.mjs';
import { familyRulesOf } from './live-registry.mjs';
import { live } from './live-settings.mjs';
import { panelDetail } from './panel.mjs';

const TZ = 'Europe/Istanbul';
const TODAY = `(now() AT TIME ZONE '${TZ}')::date`;
const MONTH = `(date_trunc('month', now() AT TIME ZONE '${TZ}'))::date`;
const rulesNow = () => familyRulesOf(live());
/** The ecosystem is on only with the new levels (the Anıt reads their day counts). */
export const ecoOn = () => {
  const r = rulesNow();
  return r.eco.on && r.growth.on;
};
const dayKey = (d) => (d instanceof Date ? `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}` : d === null || d === undefined ? null : String(d));
/** Which slot each kind of piece is worn in, and whose (a member wears titles and medals; the family the rest). */
const SLOTS = { family: ['badge', 'frame', 'chat_theme', 'medal'], member: ['title', 'medal'] };
export const KIND_NAME = { badge: 'Rozet', frame: 'Çerçeve', chat_theme: 'Sohbet teması', medal: 'Madalya', title: 'Unvan', cover: 'Kapak', room_theme: 'Oda teması', entry: 'Giriş efekti', emoji: 'Emoji' };

// --- The catalog, kept in memory (a few dozen rows), read again when staff change it and every minute -----------------
let catalog = new Map();
let readAt = 0;
async function loadCatalog() {
  const r = await db.query('SELECT * FROM family_items WHERE deleted_at IS NULL ORDER BY sort, id');
  catalog = new Map(r.rows.map((x) => [x.id, x]));
  readAt = Date.now();
}
async function items() {
  if (Date.now() - readAt > 60_000) await loadCatalog();
  return catalog;
}
const itemView = (x) => (x ? { id: x.id, kind: x.kind, kindName: KIND_NAME[x.kind] ?? x.kind, scope: x.scope, name: x.name, description: x.description, art: x.art, colors: x.colors, source: x.source, requirement: x.requirement, days: x.days, keeps: x.keeps, active: x.active, sort: x.sort } : null);
/**
 * A family's (or member's) worn pieces as phones draw them, from the catalog in memory (sync for families.mjs view):
 * { badge: {name, art, colors}, … }; a piece no longer in the catalog or switched off is left out.
 */
export function equippedView(eq) {
  const out = {};
  for (const [slot, id] of Object.entries(eq ?? {})) {
    const x = catalog.get(id);
    if (x && x.active) out[slot] = { id: x.id, name: x.name, art: x.art, colors: x.colors };
  }
  return out;
}
void loadCatalog().catch(() => undefined);

/** Gives family `fid` piece `item` (for its days, or for good) once; a piece it owned that ran out comes back. */
export async function grantFamily(c, fid, item, key = '') {
  const x = (await items()).get(item);
  if (!x || !x.active || x.scope !== 'family') return false;
  const until = x.days ? `now() + make_interval(days => ${Number(x.days)})` : 'NULL';
  const r = await c.query(
    `INSERT INTO family_owned (family_id, item, source_key, until) VALUES ($1, $2, $3, ${until})
     ON CONFLICT (family_id, item) DO UPDATE SET until = EXCLUDED.until, source_key = EXCLUDED.source_key, revoked_at = NULL, since = now()
       WHERE family_owned.revoked_at IS NOT NULL OR (family_owned.until IS NOT NULL AND (EXCLUDED.until IS NULL OR family_owned.until < EXCLUDED.until))
     RETURNING id`,
    [fid, item, key],
  );
  return r.rowCount > 0;
}
/** Gives family `fid` every active piece of `source` that `match(requirement)` says it earned. */
export async function grantBySource(c, fid, source, match, key = '') {
  for (const x of (await items()).values()) if (x.scope === 'family' && x.source === source && x.active && match(x.requirement)) await grantFamily(c, fid, x.id, key);
}

/** Is a piece someone holds wearable now (not run out, not taken back; a member's from another family only if it keeps)? */
const valid = (row, currentFamily) => !row.revoked_at && (!row.until || new Date(row.until).getTime() > Date.now()) && (row.family_id === undefined || currentFamily === null || String(row.family_id) === String(currentFamily) || catalog.get(row.item)?.keeps);

// --- The minute's count -----------------------------------------------------------------------------------------------

/** Pieces earned by level (the family's and each member's), and the month's Anıt with its stages' rewards. */
export async function ecoSweep() {
  if (!ecoOn()) return;
  await loadCatalog();
  const r = rulesNow();
  const xp = r.growth.levels.map((l) => l.xp);
  const akp = r.growth.memberLevels.map((l) => l.akp);
  await db.query(
    `INSERT INTO family_owned (family_id, item, source_key)
     SELECT f.id, i.id, 'level' FROM families f JOIN family_items i ON i.scope = 'family' AND i.source = 'level' AND i.active
      WHERE f.closed_at IS NULL AND (SELECT count(*) FROM unnest($1::bigint[]) t WHERE t <= f.xp) >= i.requirement
     ON CONFLICT DO NOTHING`,
    [xp],
  );
  await db.query(
    `INSERT INTO family_member_owned (user_id, family_id, item, source_key)
     SELECT fm.user_id, fm.family_id, i.id, 'member_level' FROM family_members fm JOIN family_items i ON i.scope = 'member' AND i.source = 'member_level' AND i.active
      WHERE (SELECT count(*) FROM unnest($1::bigint[]) t WHERE t <= fm.akp) >= i.requirement
     ON CONFLICT DO NOTHING`,
    [akp],
  );
  // Worn pieces that ran out (or were taken back) come off: the family's, and a member's (one from another family
  // only if it keeps).
  await db.query(
    `UPDATE families f SET equipped = (SELECT COALESCE(jsonb_object_agg(e.k, e.v), '{}') FROM jsonb_each_text(f.equipped) e(k, v)
                                        WHERE EXISTS (SELECT 1 FROM family_owned o WHERE o.family_id = f.id AND o.item = e.v AND o.revoked_at IS NULL AND (o.until IS NULL OR o.until > now())))
      WHERE f.equipped <> '{}' AND EXISTS (SELECT 1 FROM jsonb_each_text(f.equipped) e(k, v)
                                            WHERE NOT EXISTS (SELECT 1 FROM family_owned o WHERE o.family_id = f.id AND o.item = e.v AND o.revoked_at IS NULL AND (o.until IS NULL OR o.until > now())))`,
  );
  const wearable = `EXISTS (SELECT 1 FROM family_member_owned o JOIN family_items i ON i.id = o.item WHERE o.user_id = fm.user_id AND o.item = e.v AND o.revoked_at IS NULL
                                    AND (o.until IS NULL OR o.until > now()) AND (o.family_id = fm.family_id OR i.keeps))`;
  await db.query(
    `UPDATE family_members fm SET equipped = (SELECT COALESCE(jsonb_object_agg(e.k, e.v), '{}') FROM jsonb_each_text(fm.equipped) e(k, v) WHERE ${wearable})
      WHERE fm.equipped <> '{}' AND EXISTS (SELECT 1 FROM jsonb_each_text(fm.equipped) e(k, v) WHERE NOT ${wearable})`,
  );
  await monumentCount(r.eco.stages);
}

// A day's Anıt points per family, between `from` (inclusive) and `to` (exclusive), both SQL dates (the same rules as
// family-rules.mjs monumentPointsOf: room minutes ≤ 60, chat lines ≤ 25 × 2, people ≤ 10 × 3, a visit 5 a member a
// day; a task reward 10; each member active on a day 10). A member whose points are held there (Faz 6) is left out.
const pointsOf = (from, to) => `
  d AS (SELECT c.family_id, c.user_id, c.day, c.metric, c.n FROM family_day_counts c JOIN families f ON f.id = c.family_id AND f.closed_at IS NULL
         WHERE c.day >= ${from} AND c.day < ${to} AND c.metric IN ('room_min', 'chat', 'peers', 'visit') AND c.n > 0
           AND NOT EXISTS (SELECT 1 FROM family_suspicions s WHERE s.status = 'held' AND s.user_id = c.user_id AND s.family_id = c.family_id)),
  pts AS (SELECT family_id, sum(CASE metric WHEN 'room_min' THEN LEAST(n, 60) WHEN 'chat' THEN LEAST(n, 25) * 2 WHEN 'peers' THEN LEAST(n, 10) * 3 ELSE 5 END)::bigint AS p,
                 count(DISTINCT (user_id, day))::bigint AS a FROM d GROUP BY 1),
  tk AS (SELECT family_id, count(*)::bigint AS n FROM family_task_claims
          WHERE user_id IS NOT NULL AND claimed_at >= (${from}::timestamp AT TIME ZONE '${TZ}') AND claimed_at < (${to}::timestamp AT TIME ZONE '${TZ}') GROUP BY 1),
  tot AS (SELECT COALESCE(pts.family_id, tk.family_id) AS family_id, COALESCE(pts.p, 0) + COALESCE(tk.n, 0) * 10 + COALESCE(pts.a, 0) * 10 AS points
            FROM pts FULL JOIN tk ON tk.family_id = pts.family_id)`;

// The season's days before today are counted once a day into family_monuments.base (counts are only ever written
// for today, so a past day never changes); the minute's count reads today's rows and adds it. Faz 6 load test: the
// month's rows every minute were 1,3 s at 10.000 families on the month's third day, ten times that by its end.
let based = '';
/** The next count recounts the season's past days too (POST /api/admin/families/recount { full: true }). */
export const recountMonumentDays = () => {
  based = '';
};

/**
 * The month's Anıt points of every family, in one statement, written in one upsert; only the families whose stage
 * went up are then rewarded one by one. Faz 6: 10.000 families cost one pass, not 10.000 transactions a minute
 * (docs/AILE_FAZ6.md). The stage is written with its rewards, in that family's transaction: a reward that fails (or a
 * restart between the two) leaves the stage where it was, so the next count finds it again and nothing is lost.
 */
async function monumentCount(stages) {
  const now = (await db.query(`SELECT ${MONTH} AS m, ${TODAY} AS d`)).rows[0];
  const season = dayKey(now.m);
  const today = dayKey(now.d);
  if (based !== `${season}:${today}`) {
    await tx(async (c) => {
      await c.query('UPDATE family_monuments SET base = 0, base_day = $2 WHERE season = $1 AND base_day IS DISTINCT FROM $2', [season, today]);
      await c.query(
        `WITH ${pointsOf('$1::date', '$2::date')}
         INSERT INTO family_monuments (family_id, season, points, stage, base, base_day) SELECT family_id, $1::date, points, 0, points, $2::date FROM tot
         ON CONFLICT (family_id, season) DO UPDATE SET base = EXCLUDED.base, base_day = EXCLUDED.base_day`,
        [season, today],
      );
    });
    based = `${season}:${today}`;
  }
  const goals = stages.map((s) => s.goal);
  const up = (
    await db.query(
      `WITH ${pointsOf('$2::date', '($2::date + 1)')},
            old AS (SELECT family_id, stage, base FROM family_monuments WHERE season = $1::date),
            al AS (SELECT COALESCE(old.family_id, tot.family_id) AS family_id, COALESCE(old.base, 0) + COALESCE(tot.points, 0) AS points, COALESCE(old.stage, 0) AS was
                      FROM old FULL JOIN tot ON tot.family_id = old.family_id),
            st AS (SELECT family_id, points, was, (SELECT count(*) FROM unnest($3::bigint[]) g WHERE g <= points)::int AS stage FROM al),
            w AS (INSERT INTO family_monuments (family_id, season, points, stage, base, base_day)
                  SELECT family_id, $1::date, points, 0, 0, $2::date FROM st
                  ON CONFLICT (family_id, season) DO UPDATE SET points = EXCLUDED.points, updated_at = now()
                  WHERE family_monuments.points IS DISTINCT FROM EXCLUDED.points)
       SELECT family_id, stage FROM st WHERE stage > was`,
      [season, today, goals],
    )
  ).rows;
  // One family's failure is logged and doesn't stop the others; its stage stays, so the next count tries it again.
  for (const x of up)
    await tx(async (c) => {
      const fid = Number(x.family_id);
      // Locked and read again: the stage the rewards stopped at.
      const at = (await c.query('SELECT stage FROM family_monuments WHERE family_id = $1 AND season = $2 FOR UPDATE', [fid, season])).rows[0];
      if (!at) return;
      for (let n = at.stage + 1; n <= x.stage; n++) {
        const st = stages[n - 1];
        await c.query('UPDATE family_monuments SET stage = GREATEST(stage, $3::int), reached = reached || jsonb_build_object($4::text, now()) WHERE family_id = $1 AND season = $2', [fid, season, n, String(n)]);
        // Each stage once (its source): a count that runs twice gives nothing twice.
        if (!(await c.query("SELECT 1 FROM family_score_events WHERE family_id = $1 AND user_id IS NULL AND source = $2", [fid, `monument:${season}:${n}`])).rowCount) {
          await write(c, { fid, metric: 'monument', source: `monument:${season}:${n}`, axp: st.axp, abp: st.abp, reason: `Birlik Anıtı: ${st.name}` });
          await grantBySource(c, fid, 'monument', (req) => req === n, `${season}:${n}`);
          await systemSay(c, fid, n === 5 ? '🏛️ Birlik Anıtı tamamlandı! Bu ay hep birlikte başardık.' : `🏛️ Birlik Anıtı’nda “${st.name}” aşaması tamamlandı!`, 'monument');
        }
      }
    }).catch((e) => console.error('family monument', x.family_id, e.message));
}

// --- Routes -----------------------------------------------------------------------------------------------------------

/** My family and rank (or 403). */
async function mine(uid, q = db) {
  const m = (await q.query('SELECT family_id, rank, equipped FROM family_members WHERE user_id = $1', [uid])).rows[0];
  if (!m) throw new HttpError(403, 'Bir ailede değilsin');
  return { fid: Number(m.family_id), rank: m.rank, equipped: m.equipped ?? {} };
}
const may = (rank, perm) => rankStep(rank) <= (rulesNow().perms[perm] ?? 1);

async function treasuryOf(uid) {
  const { fid, rank } = await mine(uid);
  const r = rulesNow().eco;
  const f = (await db.query('SELECT abp FROM families WHERE id = $1', [fid])).rows[0];
  const owned = new Set((await db.query('SELECT item FROM family_owned WHERE family_id = $1 AND revoked_at IS NULL', [fid])).rows.map((x) => x.item));
  const all = [...(await items()).values()];
  const opened = (await db.query('SELECT o.tier, o.item, o.opened_at, u.name FROM family_chest_opens o JOIN users u ON u.id = o.opened_by WHERE o.family_id = $1 ORDER BY o.id DESC LIMIT 10', [fid])).rows;
  const abp = Number(f?.abp ?? 0);
  return {
    on: ecoOn(),
    abp,
    may: may(rank, 'treasury'),
    chests: r.chests.map((c) => {
      const next = all.find((x) => x.scope === 'family' && x.source === 'chest' && x.active && x.requirement === c.tier && !owned.has(x.id));
      return { tier: c.tier, name: c.name, abp: c.abp, next: itemView(next ?? null), canOpen: !!next && abp >= c.abp };
    }),
    opened: opened.map((x) => ({ tier: x.tier, item: itemView(catalog.get(x.item) ?? null), by: x.name, at: x.opened_at })),
  };
}

async function collectionOf(uid) {
  const { fid, equipped: meEq } = await mine(uid);
  await items();
  const f = (await db.query('SELECT equipped FROM families WHERE id = $1', [fid])).rows[0];
  const fam = (await db.query('SELECT item, since, until, revoked_at FROM family_owned WHERE family_id = $1', [fid])).rows;
  const me = (await db.query('SELECT item, family_id, since, until, revoked_at FROM family_member_owned WHERE user_id = $1', [uid])).rows;
  const view = (rows, scope, eq, current) =>
    [...catalog.values()]
      .filter((x) => x.scope === scope && x.active)
      .map((x) => {
        const row = rows.find((o) => o.item === x.id);
        const has = !!row && valid(row, current);
        return { ...itemView(x), owned: has, since: has ? row.since : null, until: has ? row.until : null, equipped: has && Object.values(eq ?? {}).includes(x.id) };
      });
  return { on: ecoOn(), family: { items: view(fam, 'family', f?.equipped, null), equipped: equippedView(f?.equipped) }, me: { items: view(me, 'member', meEq, fid), equipped: equippedView(meEq) } };
}

async function monumentOf(uid) {
  const { fid } = await mine(uid);
  const stages = rulesNow().eco.stages;
  const season = dayKey((await db.query(`SELECT ${MONTH} AS m`)).rows[0].m);
  const m = (await db.query('SELECT points, stage, reached FROM family_monuments WHERE family_id = $1 AND season = $2', [fid, season])).rows[0];
  const stage = m?.stage ?? 0;
  const seen = new Set((await db.query('SELECT stage FROM family_monument_seen WHERE user_id = $1 AND season = $2', [uid, season])).rows.map((x) => x.stage));
  const unseen = [...Array(stage).keys()].map((i) => i + 1).filter((n) => !seen.has(n));
  return {
    on: ecoOn(),
    season,
    points: Number(m?.points ?? 0),
    stage,
    stages: stages.map((s) => ({ n: s.n, name: s.name, goal: s.goal, axp: s.axp, abp: s.abp, reached: stage >= s.n, at: m?.reached?.[String(s.n)] ?? null })),
    celebrate: unseen.length ? Math.max(...unseen) : null,
  };
}

export const familyEcoRoutes = {
  async 'GET /api/family/treasury'(req) {
    const me = await auth(req);
    return treasuryOf(me.id);
  },

  /** Opens a chest: its union points spent, the next piece of its list given to the family. No chance. */
  async 'POST /api/family/treasury/open'(req) {
    const me = await auth(req);
    const b = await readJson(req);
    if (!ecoOn()) throw new HttpError(409, 'Aile Hazinesi şu an kapalı');
    limit(`family-treasury:${me.id}`, 10, 'Çok hızlı');
    const tier = int(Number(b.tier), 1, 4);
    const chest = rulesNow().eco.chests.find((c) => c.tier === tier);
    if (!chest) throw new HttpError(400, 'Geçersiz sandık');
    const { fid } = await mine(me.id);
    const out = await tx(async (c) => {
      const f = (await c.query('SELECT abp, status FROM families WHERE id = $1 AND closed_at IS NULL FOR UPDATE', [fid])).rows[0];
      if (!f) throw new HttpError(404, 'Bu aile artık yok');
      if (f.status === 'suspended') throw new HttpError(403, 'Bu aile yönetim tarafından askıya alındı');
      const rank = (await c.query('SELECT rank FROM family_members WHERE user_id = $1 AND family_id = $2', [me.id, fid])).rows[0]?.rank;
      if (!rank || !may(rank, 'treasury')) throw new HttpError(403, 'Hazineden sandık açmaya rütben yetmiyor (Aile Reisi ve Reis Yardımcısı)');
      const owned = new Set((await c.query('SELECT item FROM family_owned WHERE family_id = $1 AND revoked_at IS NULL', [fid])).rows.map((x) => x.item));
      const next = [...(await items()).values()].find((x) => x.scope === 'family' && x.source === 'chest' && x.active && x.requirement === tier && !owned.has(x.id));
      if (!next) throw new HttpError(409, `${chest.name}nda açılacak yeni parça kalmadı`);
      if (Number(f.abp) < chest.abp) throw new HttpError(409, `${chest.name} için ${chest.abp.toLocaleString('tr-TR')} birlik puanı gerekir; hazinede ${Number(f.abp).toLocaleString('tr-TR')} var`);
      await write(c, { fid, metric: 'chest', source: `chest:${crypto.randomUUID()}`, abp: -chest.abp, actor: me.id, reason: chest.name });
      await grantFamily(c, fid, next.id, `chest:${tier}`);
      await c.query('INSERT INTO family_chest_opens (family_id, tier, abp, item, opened_by) VALUES ($1, $2, $3, $4, $5)', [fid, tier, chest.abp, next.id, me.id]);
      await systemSay(c, fid, `🎁 Hazineden ${chest.name} açıldı: “${next.name}” ailemizin koleksiyonuna eklendi.`, 'treasury');
      return { item: itemView(next), abp: Number(f.abp) - chest.abp };
    });
    return out;
  },

  async 'GET /api/family/collection'(req) {
    const me = await auth(req);
    return collectionOf(me.id);
  },

  /** Wears a piece (or takes it off): the family's with the profile right, my own always. */
  async 'POST /api/family/collection/equip'(req) {
    const me = await auth(req);
    const b = await readJson(req);
    const { fid, rank } = await mine(me.id);
    const x = (await items()).get(typeof b.item === 'string' ? b.item : '');
    if (!x || !x.active) throw new HttpError(404, 'Bu parça yok');
    const on = b.on !== false;
    const slot = x.kind;
    if (!SLOTS[x.scope].includes(slot)) throw new HttpError(400, 'Bu parça şimdilik takılamaz');
    await tx(async (c) => {
      if (x.scope === 'family') {
        if (!may(rank, 'profile')) throw new HttpError(403, 'Ailenin parçalarını takmaya rütben yetmiyor');
        const row = (await c.query('SELECT * FROM family_owned WHERE family_id = $1 AND item = $2', [fid, x.id])).rows[0];
        if (on && (!row || !valid(row, null))) throw new HttpError(409, 'Bu parça ailenin koleksiyonunda değil');
        const eq = (await c.query('SELECT equipped FROM families WHERE id = $1 FOR UPDATE', [fid])).rows[0].equipped ?? {};
        if (on) eq[slot] = x.id;
        else if (eq[slot] === x.id) delete eq[slot];
        await c.query('UPDATE families SET equipped = $2 WHERE id = $1', [fid, JSON.stringify(eq)]);
      } else {
        const row = (await c.query('SELECT * FROM family_member_owned WHERE user_id = $1 AND item = $2', [me.id, x.id])).rows[0];
        if (on && (!row || !valid(row, fid))) throw new HttpError(409, 'Bu parça koleksiyonunda değil');
        const eq = (await c.query('SELECT equipped FROM family_members WHERE user_id = $1 FOR UPDATE', [me.id])).rows[0].equipped ?? {};
        if (on) eq[slot] = x.id;
        else if (eq[slot] === x.id) delete eq[slot];
        await c.query('UPDATE family_members SET equipped = $2 WHERE user_id = $1', [me.id, JSON.stringify(eq)]);
      }
    });
    return collectionOf(me.id);
  },

  async 'GET /api/family/monument'(req) {
    const me = await auth(req);
    return monumentOf(me.id);
  },

  /** The celebration of `stage` was shown (the app plays it once). */
  async 'POST /api/family/monument/seen'(req) {
    const me = await auth(req);
    const b = await readJson(req);
    const stage = int(Number(b.stage), 1, 5);
    if (!stage) throw new HttpError(400, 'Geçersiz aşama');
    await mine(me.id);
    await db.query(`INSERT INTO family_monument_seen (user_id, season, stage) SELECT $1, ${MONTH}, s FROM generate_series(1, $2::int) s ON CONFLICT DO NOTHING`, [me.id, stage]);
    return { ok: true };
  },

  async 'GET /api/admin/families/items'(req) {
    await admin(req);
    await loadCatalog();
    return { items: [...catalog.values()].map(itemView), kinds: KIND_NAME };
  },

  async 'POST /api/admin/families/items'(req) {
    const a = await admin(req);
    const b = await readJson(req);
    const t = itemOf(b);
    const before = (await db.query('SELECT * FROM family_items WHERE id = $1', [t.id])).rows[0] ?? null;
    if (before && before.scope !== t.scope) throw new HttpError(409, 'Bir parçanın ailenin mi kişinin mi olduğu değişmez; yeni parça ekle');
    const row = await tx(async (c) => {
      const r = await c.query(
        `INSERT INTO family_items (id, kind, scope, name, description, art, colors, source, requirement, days, keeps, active, sort, updated_by)
         VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10, $11, $12, $13, $14)
         ON CONFLICT (id) DO UPDATE SET kind = EXCLUDED.kind, name = EXCLUDED.name, description = EXCLUDED.description, art = EXCLUDED.art, colors = EXCLUDED.colors,
           source = EXCLUDED.source, requirement = EXCLUDED.requirement, days = EXCLUDED.days, keeps = EXCLUDED.keeps, active = EXCLUDED.active, sort = EXCLUDED.sort,
           updated_by = EXCLUDED.updated_by, updated_at = now(), deleted_at = NULL, deleted_by = NULL RETURNING *`,
        [t.id, t.kind, t.scope, t.name, t.description, t.art, t.colors, t.source, t.requirement, t.days, t.keeps, t.active, t.sort, a.id],
      );
      await audit(c, a, before ? 'family.item_edit' : 'family.item_add', null, { item: t.id, before: itemView(before), after: itemView(r.rows[0]) }, req);
      return r.rows[0];
    });
    await loadCatalog();
    return { item: itemView(row) };
  },

  // A piece deleted (owners, 4 Dec 2026): out of the catalog, taken back from every family and member and taken off
  // wherever it was worn, in one transaction; its row stays (deleted_at) for the history that names it. Adding a piece
  // of the same id later brings it back, owned by nobody.
  async 'POST /api/admin/families/items/delete'(req) {
    const a = await admin(req);
    const b = await readJson(req);
    if (typeof b.item !== 'string' || !b.item) throw new HttpError(400, 'Geçersiz parça');
    const out = await tx(async (c) => {
      const before = (await c.query('SELECT * FROM family_items WHERE id = $1 AND deleted_at IS NULL FOR UPDATE', [b.item])).rows[0];
      if (!before) throw new HttpError(404, 'Bu parça yok');
      const fams = await c.query('UPDATE family_owned SET revoked_at = now(), revoked_by = $2 WHERE item = $1 AND revoked_at IS NULL RETURNING family_id', [b.item, a.id]);
      const mems = await c.query('UPDATE family_member_owned SET revoked_at = now() WHERE item = $1 AND revoked_at IS NULL RETURNING user_id', [b.item]);
      const off = "(SELECT COALESCE(jsonb_object_agg(k, v), '{}') FROM jsonb_each_text(equipped) e(k, v) WHERE v <> $1)";
      await c.query(`UPDATE families SET equipped = ${off} WHERE equipped IS NOT NULL AND EXISTS (SELECT 1 FROM jsonb_each_text(equipped) e(k, v) WHERE v = $1)`, [b.item]);
      await c.query(`UPDATE family_members SET equipped = ${off} WHERE equipped IS NOT NULL AND EXISTS (SELECT 1 FROM jsonb_each_text(equipped) e(k, v) WHERE v = $1)`, [b.item]);
      await c.query('UPDATE family_items SET deleted_at = now(), deleted_by = $2, active = false, updated_by = $2, updated_at = now() WHERE id = $1', [b.item, a.id]);
      await audit(c, a, 'family.item_delete', null, { item: b.item, before: itemView(before), families: fams.rowCount, members: mems.rowCount }, req);
      return { families: fams.rowCount, members: mems.rowCount };
    });
    await loadCatalog();
    return { deleted: true, ...out };
  },

  async 'POST /api/admin/families/items/grant'(req) {
    const a = await admin(req);
    const b = await readJson(req);
    const fid = famId(b.id);
    const reason = reasonOf(b.reason);
    await loadCatalog();
    const x = catalog.get(b.item);
    if (!x) throw new HttpError(404, 'Bu parça yok');
    if (!x.active) throw new HttpError(409, 'Bu parça kapalı: önce Koleksiyon sekmesinden açın');
    await tx(async (c) => {
      if (!(await c.query('SELECT 1 FROM families WHERE id = $1 AND closed_at IS NULL FOR UPDATE', [fid])).rowCount) throw new HttpError(404, 'Aile bulunamadı');
      if (x.scope === 'family') {
        const has = (await c.query('SELECT * FROM family_owned WHERE family_id = $1 AND item = $2', [fid, x.id])).rows[0];
        if ((has && valid(has, null)) || !(await grantFamily(c, fid, x.id, 'staff'))) throw new HttpError(409, 'Bu parça ailede zaten var');
        await audit(c, a, 'family.item_grant', null, { family: String(fid), item: x.id, reason }, req);
        return;
      }
      // A member's piece: to one of this family's members, by their 12-digit ID.
      const m = await memberOf(c, fid, b.member);
      const has = (await c.query('SELECT * FROM family_member_owned WHERE user_id = $1 AND item = $2', [m.user_id, x.id])).rows[0];
      if (has && valid(has, fid)) throw new HttpError(409, 'Bu parça bu üyede zaten var');
      await c.query(
        `INSERT INTO family_member_owned (user_id, family_id, item, source_key, until) VALUES ($1, $2, $3, 'staff', ${x.days ? `now() + make_interval(days => ${Number(x.days)})` : 'NULL'})
         ON CONFLICT (user_id, item) DO UPDATE SET family_id = EXCLUDED.family_id, source_key = EXCLUDED.source_key, until = EXCLUDED.until, revoked_at = NULL, since = now()`,
        [m.user_id, fid, x.id],
      );
      await audit(c, a, 'family.item_grant', m.user_id, { family: String(fid), item: x.id, member: m.public_no, reason }, req);
    });
    return { ok: true };
  },

  async 'POST /api/admin/families/items/revoke'(req) {
    const a = await admin(req);
    const b = await readJson(req);
    const fid = famId(b.id);
    const reason = reasonOf(b.reason);
    await tx(async (c) => {
      if (b.member !== undefined && b.member !== null && b.member !== '') {
        const m = await memberOf(c, fid, b.member);
        const r = await c.query('UPDATE family_member_owned SET revoked_at = now() WHERE user_id = $1 AND item = $2 AND revoked_at IS NULL RETURNING id', [m.user_id, b.item]);
        if (!r.rowCount) throw new HttpError(404, 'Bu parça bu üyede yok');
        await c.query("UPDATE family_members SET equipped = (SELECT COALESCE(jsonb_object_agg(k, v), '{}') FROM jsonb_each_text(equipped) e(k, v) WHERE v <> $2) WHERE user_id = $1", [m.user_id, b.item]);
        await audit(c, a, 'family.item_revoke', m.user_id, { family: String(fid), item: b.item, member: m.public_no, reason }, req);
        return;
      }
      const r = await c.query('UPDATE family_owned SET revoked_at = now(), revoked_by = $3 WHERE family_id = $1 AND item = $2 AND revoked_at IS NULL RETURNING id', [fid, b.item, a.id]);
      if (!r.rowCount) throw new HttpError(404, 'Bu parça ailede yok');
      // Taken off too, wherever it was worn.
      await c.query("UPDATE families SET equipped = (SELECT COALESCE(jsonb_object_agg(k, v), '{}') FROM jsonb_each_text(equipped) e(k, v) WHERE v <> $2) WHERE id = $1", [fid, b.item]);
      await audit(c, a, 'family.item_revoke', null, { family: String(fid), item: b.item, reason }, req);
    });
    return { ok: true };
  },

  async 'GET /api/admin/families/monument'(req, url) {
    await admin(req);
    const fid = famId(url.searchParams.get('id'));
    const r = await db.query('SELECT season, points, stage, reached FROM family_monuments WHERE family_id = $1 ORDER BY season DESC LIMIT 12', [fid]);
    const owned = await db.query('SELECT item, since, until, revoked_at, source_key FROM family_owned WHERE family_id = $1 ORDER BY id DESC', [fid]);
    const members = await db.query(
      `SELECT o.item, o.since, o.until, o.revoked_at, o.source_key, o.family_id, u.name, u.public_no, fm.equipped FROM family_members fm JOIN users u ON u.id = fm.user_id
         JOIN family_member_owned o ON o.user_id = fm.user_id WHERE fm.family_id = $1 ORDER BY o.id DESC LIMIT 301`,
      [fid],
    );
    await items();
    return {
      seasons: r.rows.map((x) => ({ season: dayKey(x.season), points: Number(x.points), stage: x.stage, reached: x.reached })),
      owned: owned.rows.map((x) => ({ item: itemView(catalog.get(x.item) ?? null) ?? { id: x.item }, since: x.since, until: x.until, revoked: x.revoked_at, source: x.source_key })),
      // Pieces its members hold (their own here, or one kept from another family: here false).
      memberOwned: members.rows.slice(0, 300).map((x) => ({
        item: itemView(catalog.get(x.item) ?? null) ?? { id: x.item },
        person: { name: x.name, id: x.public_no === null ? null : String(x.public_no) },
        here: String(x.family_id) === String(fid),
        since: x.since,
        until: x.until,
        revoked: x.revoked_at,
        source: x.source_key,
        equipped: Object.values(x.equipped ?? {}).includes(x.item),
      })),
      memberOwnedMore: members.rowCount > 300,
    };
  },
};

// --- Helpers ----------------------------------------------------------------------------------------------------------
const audit = (c, a, action, target, detail, req) =>
  c.query('INSERT INTO audit_events (actor, action, target, detail, ip) VALUES ($1, $2, $3, $4, $5)', [a.id, action, target, JSON.stringify({ ...detail, ...panelDetail(a) }), clientIp(req)]);
async function admin(req) {
  const u = await auth(req);
  if (u.role !== 'admin') throw new HttpError(403, 'Yönetici hesabı gerekli');
  return u;
}
function famId(v) {
  const id = typeof v === 'string' && /^\d{1,18}$/.test(v) ? Number(v) : int(v, 1, Number.MAX_SAFE_INTEGER);
  if (!id || !Number.isSafeInteger(id)) throw new HttpError(400, 'Geçersiz aile');
  return id;
}
/** One of family `fid`'s members by their 12-digit ID (staff giving or taking back a member's piece). */
async function memberOf(c, fid, no) {
  const s = typeof no === 'string' || typeof no === 'number' ? String(no).replace(/\D/g, '') : '';
  if (s.length !== 12) throw new HttpError(400, 'Üyenin 12 haneli ID’sini yaz');
  const m = (await c.query('SELECT fm.user_id, u.public_no FROM family_members fm JOIN users u ON u.id = fm.user_id WHERE fm.family_id = $1 AND u.public_no = $2', [fid, s])).rows[0];
  if (!m) throw new HttpError(404, 'Bu ID bu ailenin üyesi değil');
  return { user_id: m.user_id, public_no: String(m.public_no) };
}
function reasonOf(v) {
  const t = typeof v === 'string' ? v.trim() : '';
  if (t.length < 3 || t.length > 300) throw new HttpError(400, 'Gerekçe 3–300 harf olmalı');
  return t;
}
const HEX = /^#[0-9A-Fa-f]{6}$/;
/** A piece from the panel, checked. */
function itemOf(b) {
  const id = typeof b.id === 'string' ? b.id.trim().toLowerCase() : '';
  if (!/^[a-z0-9_-]{2,32}$/.test(id)) throw new HttpError(400, 'Parça kodu 2–32 küçük harf, rakam, - ya da _ olmalı');
  if (!Object.hasOwn(KIND_NAME, b.kind)) throw new HttpError(400, `Tür şunlardan biri olmalı: ${Object.values(KIND_NAME).join(', ')}`);
  if (!['family', 'member'].includes(b.scope)) throw new HttpError(400, 'Parça ailenin ya da kişinin olmalı');
  const name = typeof b.name === 'string' ? b.name.trim() : '';
  if (name.length < 2 || name.length > 40) throw new HttpError(400, 'Ad 2–40 harf olmalı');
  const description = typeof b.description === 'string' ? b.description.trim() : '';
  if (description.length > 160) throw new HttpError(400, 'Açıklama en çok 160 harf olmalı');
  const art = typeof b.art === 'string' ? b.art.trim() : '';
  if (art.length < 1 || art.length > 32) throw new HttpError(400, 'Görsel: uygulamanın 3B ikonlarından birinin adı ya da bir emoji');
  const colors = Array.isArray(b.colors) ? b.colors : [];
  if (colors.length !== 2 || !colors.every((x) => typeof x === 'string' && HEX.test(x))) throw new HttpError(400, 'İki renk yaz (#RRGGBB)');
  const sources = b.scope === 'family' ? ['level', 'week', 'challenge', 'monument', 'chest', 'staff'] : ['member_level', 'staff'];
  if (!sources.includes(b.source)) throw new HttpError(400, `Kaynak şunlardan biri olmalı: ${sources.join(', ')}`);
  const requirement = int(Number(b.requirement ?? 0), 0, 100);
  if (requirement === null || requirement === undefined) throw new HttpError(400, 'Koşul 0–100 olmalı');
  if (b.source === 'chest' && (requirement < 1 || requirement > 4)) throw new HttpError(400, 'Sandık parçasının koşulu sandık türüdür (1–4)');
  if (b.source === 'monument' && (requirement < 1 || requirement > 5)) throw new HttpError(400, 'Anıt parçasının koşulu aşamadır (1–5)');
  const permanent = b.days === undefined || b.days === null || b.days === '';
  const days = permanent ? null : int(Number(b.days), 1, 365);
  if (!permanent && !days) throw new HttpError(400, 'Süre 1–365 gün olmalı (boş: kalıcı)');
  const sort = int(Number(b.sort ?? 0), 0, 10_000);
  if (sort === null || sort === undefined) throw new HttpError(400, 'Sıra 0–10.000 olmalı');
  return { id, kind: b.kind, scope: b.scope, name, description, art, colors, source: b.source, requirement, days, keeps: b.scope === 'member' && b.keeps === true, active: b.active !== false, sort };
}
