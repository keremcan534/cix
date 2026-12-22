// The panel's bonds (Aile ve ilişki › Bağlar, docs/BAGLAR.md): the bonds that are not a relationship (Kardeş … Kanka; a
// Çift bond is İlişkiler', relationships.mjs), looked up by the 8-digit number or a name, their numbers, a points
// correction and ending one, both with a reason in audit_events. People go out by their public number only.
import { HttpError, auth, clientIp, db, int, limit, publicNoOf, readJson, text, tx } from './core.mjs';
import { bondNumbers, levelSql, levelsSoon, scoreSql, tellStatus } from './bond-life.mjs';
import { KINDS, levelOf, scoreOf } from './bond-rules.mjs';
import { panelDetail } from './panel.mjs';
import { notCrew } from './crew-rule.mjs';

const PAGE = 50;
const STATUSES = ['active', 'pending', 'ended', 'all'];
/** The kinds this page is about, in the app's order. */
export const ADMIN_KINDS = Object.keys(KINDS).filter((k) => k !== 'cift');
/** A correction's largest step, in points (Lv20 needs 45.000 by default). */
const SCORE_MAX = 100_000;
const TODAY = "(now() AT TIME ZONE 'Europe/Istanbul')::date";

async function admin(req) {
  const u = await auth(req);
  if (u.role !== 'admin') throw new HttpError(403, 'Yönetici hesabı gerekli');
  return u;
}
const audit = (c, a, req, action, detail) =>
  c.query('INSERT INTO audit_events (actor, action, target, detail, ip) VALUES ($1, $2, NULL, $3, $4)', [a.id, action, JSON.stringify({ ...detail, ...panelDetail(a) }), clientIp(req)]);

/** The active bond `id` (not Çift), its two accounts locked first as every route locks them (bonds.mjs lockPair). */
async function lockActive(c, id) {
  const peek = (await c.query('SELECT a, b FROM bonds WHERE id = $1', [id])).rows[0];
  if (!peek) throw new HttpError(404, 'Bağ bulunamadı');
  await c.query('SELECT id FROM users WHERE id = ANY($1::uuid[]) ORDER BY id FOR UPDATE', [[peek.a, peek.b]]);
  const b = (await c.query('SELECT * FROM bonds WHERE id = $1 FOR UPDATE', [id])).rows[0];
  if (b.kind === 'cift') throw new HttpError(409, 'Çift bağları İlişkiler sayfasından yönetilir');
  if (b.status !== 'active') throw new HttpError(409, 'Bu bağ aktif değil');
  return b;
}
async function body(req) {
  const b = await readJson(req);
  const id = int(b.id, 1, Number.MAX_SAFE_INTEGER);
  if (id === null) throw new HttpError(400, 'Geçersiz bağ');
  return { ...b, id, reason: text(b.reason, 5, 300, 'Gerekçe') };
}

export const bondAdminRoutes = {
  async 'GET /api/admin/bonds'(req, url) {
    await admin(req);
    const p = url.searchParams;
    const q = (p.get('q') ?? '').trim().slice(0, 40);
    const status = STATUSES.includes(p.get('status')) ? p.get('status') : 'active';
    const kind = ADMIN_KINDS.includes(p.get('kind')) ? p.get('kind') : null;
    const offset = int(Number(p.get('offset') ?? 0), 0, 1_000_000) ?? 0;
    const vals = [kind ? [kind] : ADMIN_KINDS];
    const where = ['x.kind = ANY($1::text[])'];
    if (status !== 'all') where.push(`x.status = '${status}'`);
    if (q) {
      vals.push(q);
      where.push(/^\d{4,8}$/.test(q) ? '$2 IN (ua.public_no::text, ub.public_no::text)' : "(strpos(lower(ua.name), lower($2)) > 0 OR strpos(lower(ub.name), lower($2)) > 0)");
    }
    vals.push(offset);
    const r = await db.query(
      `SELECT x.*, ${TODAY} - x.gift_day AS quiet, ua.name AS a_name, ua.public_no AS a_no, ub.name AS b_name, ub.public_no AS b_no, count(*) OVER () AS total
         FROM bonds x JOIN users ua ON ua.id = x.a JOIN users ub ON ub.id = x.b
        WHERE ${where.join(' AND ')}
        ORDER BY ${status === 'active' ? `${scoreSql('x.')} DESC,` : ''} coalesce(x.ended_at, x.accepted_at, x.created_at) DESC, x.id DESC LIMIT ${PAGE} OFFSET $${vals.length}`,
      vals,
    );
    const n = bondNumbers();
    const total = Number(r.rows[0]?.total ?? 0);
    return {
      bonds: r.rows.map((x) => {
        const quiet = x.status === 'active' && x.quiet !== null ? Number(x.quiet) : null;
        return {
          id: Number(x.id),
          kind: x.kind,
          label: KINDS[x.kind].label,
          status: x.status,
          a: { publicNo: publicNoOf({ public_no: x.a_no }), name: x.a_name },
          b: { publicNo: publicNoOf({ public_no: x.b_no }), name: x.b_name },
          price: Number(x.held_coins),
          score: scoreOf(x),
          level: levelOf(scoreOf(x), n.levels),
          giftPoints: Math.floor(Number(x.gift_coins) / 100),
          talkPoints: Number(x.talk_points),
          lostPoints: Number(x.points_lost),
          askedAt: x.created_at,
          since: x.accepted_at,
          quietDays: quiet,
          endsInDays: quiet !== null && n.idleEndDays > 0 ? Math.max(0, n.idleEndDays + 1 - quiet) : null,
          endedAt: x.ended_at,
          endReason: x.end_reason ?? (x.ended_by ? 'person' : null),
          endedBy: x.ended_by ? (x.ended_by === x.a ? 'a' : 'b') : null,
        };
      }),
      total,
      next: offset + r.rowCount < total ? offset + r.rowCount : null,
    };
  },

  /** Without the test accounts' own (crew-rule.mjs). */
  async 'GET /api/admin/bonds/stats'(req) {
    await admin(req);
    const real = notCrew('b.a');
    const n = bondNumbers();
    const r = await db.query(
      `SELECT kind, count(*) FILTER (WHERE status = 'active')::int AS active,
              count(*) FILTER (WHERE status = 'pending' AND expires_at > now())::int AS pending,
              count(*) FILTER (WHERE status = 'active' AND accepted_at > now() - interval '7 days')::int AS new_week,
              count(*) FILTER (WHERE status = 'ended' AND ended_at > now() - interval '7 days')::int AS ended_week,
              coalesce(max(level) FILTER (WHERE status = 'active'), 0)::int AS top,
              round(avg(level) FILTER (WHERE status = 'active'), 1)::float AS avg
         FROM bonds b WHERE kind <> 'cift' AND ${real} GROUP BY kind`,
    );
    const by = new Map(r.rows.map((x) => [x.kind, x]));
    const kinds = ADMIN_KINDS.map((id) => {
      const x = by.get(id);
      return { id, label: KINDS[id].label, active: x?.active ?? 0, pending: x?.pending ?? 0, newWeek: x?.new_week ?? 0, endedWeek: x?.ended_week ?? 0, topLevel: x?.top ?? 0, avgLevel: x?.avg ?? null };
    });
    const dist = await db.query(`SELECT level, count(*)::int AS n FROM bonds b WHERE status = 'active' AND kind <> 'cift' AND ${real} GROUP BY level`);
    const soon = n.idleEndDays > 0 ? (await db.query(`SELECT count(*)::int AS n FROM bonds b WHERE status = 'active' AND kind <> 'cift' AND ${real} AND ${TODAY} - gift_day >= $1`, [Math.max(1, n.idleEndDays - 2)])).rows[0].n : 0;
    const sum = (k) => kinds.reduce((t, x) => t + x[k], 0);
    return {
      stats: { active: sum('active'), pending: sum('pending'), newWeek: sum('newWeek'), endedWeek: sum('endedWeek'), endingSoon: soon },
      kinds,
      levels: n.levels.map((points, i) => ({ level: i + 1, points, count: dist.rows.find((x) => x.level === i + 1)?.n ?? 0 })),
    };
  },

  async 'POST /api/admin/bonds/score'(req) {
    const a = await admin(req);
    limit(`bondadmin:${a.id}`, 60);
    const b = await body(req);
    const amount = int(b.amount, -SCORE_MAX, SCORE_MAX);
    if (!amount) throw new HttpError(400, `Puan sıfırdan farklı, en çok ${SCORE_MAX.toLocaleString('tr-TR')} olmalı`);
    const out = await tx(async (c) => {
      const x = await lockActive(c, b.id);
      const before = scoreOf(x);
      if (before + amount < 0) throw new HttpError(409, `Bu bağın ${before.toLocaleString('tr-TR')} puanı var, daha fazlası düşülemez`);
      // What is given first pays back what the nights took; what is taken goes where the nights' drop goes. A bond below 0 (lost more than it has) starts from 0.
      const raw = Math.floor(Number(x.gift_coins) / 100) + x.talk_points;
      const lost = Math.min(Number(x.points_lost), raw);
      const back = amount > 0 ? Math.min(lost, amount) : 0;
      const talk = x.talk_points + Math.max(0, amount - back);
      const nowLost = amount > 0 ? lost - back : lost - amount;
      const r = await c.query(
        `UPDATE bonds SET talk_points = $2::int, points_lost = $3::bigint, level = ${levelSql('greatest(0, gift_coins / 100 + $2::int - $3::bigint)', '$4')} WHERE id = $1 RETURNING *`,
        [b.id, talk, nowLost, bondNumbers().levels],
      );
      const after = r.rows[0];
      await audit(c, a, req, 'bond.score', { bond: b.id, kind: x.kind, amount, before: { score: before, level: x.level }, after: { score: scoreOf(after), level: after.level }, reason: b.reason });
      return { score: scoreOf(after), level: after.level, news: after.level !== after.level_said };
    });
    if (out.news) levelsSoon(b.id);
    return { id: b.id, score: out.score, level: out.level };
  },

  async 'POST /api/admin/bonds/end'(req) {
    const a = await admin(req);
    limit(`bondadmin:${a.id}`, 60);
    const b = await body(req);
    await tx(async (c) => {
      const x = await lockActive(c, b.id);
      await c.query(`UPDATE bonds SET status = 'ended', ended_at = now(), end_reason = 'staff' WHERE id = $1`, [b.id]);
      await audit(c, a, req, 'bond.end', { bond: b.id, kind: x.kind, before: { status: 'active', score: scoreOf(x), level: x.level }, after: { status: 'ended' }, reason: b.reason });
    });
    await tellStatus(b.id);
    return { id: b.id, ended: true };
  },
};
