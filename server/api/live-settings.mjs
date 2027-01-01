// Canlı ayarlar (live settings): the values the owner changes from the admin panel without a deploy. The keys,
// their bounds and the preview text are in live-registry.mjs; this file keeps the table's state in memory, reads
// it again when another process saves (poll), and has the admin routes. Every save is a new batch of rows in
// live_settings (015), an audit_events row and a push to every admin; nothing is ever changed or deleted.
//
//   live()                 the settings in effect now (frozen snapshot, synchronous; snapshotOf in live-registry.mjs)
//   campaignAt(c, at)      the campaign that was saved as of time `at` (a late-verified purchase), or null
//
//   GET  /api/admin/live-settings          → { v, safeMode, serverNow, env, settings: [...] }
//   POST /api/admin/live-settings          { changes: { key: value | null }, reason, baseV, dryRun?, confirm? }
//                                          → dryRun: { preview, needsConfirm, v }, else { batch, v, preview }
//   GET  /api/admin/live-settings/history  ?before=<v>&limit=30 → { batches: [...], next }
//   POST /api/admin/live-settings/rollback { batch, reason, baseV, dryRun?, confirm? } → as the save
//
// A save answers 409 { code: 'stale', v } when baseV is not the current v (someone saved in between), and 409
// { code: 'confirm_needed', preview } when a change needs a second confirmation and confirm isn't true. The
// admin routes are in no feature of features.mjs ROUTES, so no kill switch can lock the owner out.
//
// Çift onay (finance hardening, Dec 2026): while Canlı ayarlar › finance_two_person is on (the default; only a super
// admin turns it off), a save or rollback with a critical finance change (live-registry.mjs CRITICAL: a rate, a bonus,
// a pack or campaign, or a loosened limit or safeguard) is not applied: it is kept as a proposal (24 hours) and
// answers 409 { code: 'approval_needed', proposal }. It is applied when another staff member, never the proposer or an
// app account of theirs, saves the very same change (an older panel needs nothing new for that) or approves it:
//   GET  /api/admin/live-settings/proposals?status=pending|all  → { proposals }
//   POST /api/admin/live-settings/proposals/decide { id, approve, note? } → as a save, or { proposal } when rejected
// A proposal whose settings changed meanwhile is stale and never applied. Every change of a critical key, proposal and
// decision goes into the finance log (finance_log) with the values before and after, who and when.
//
//   LIVE_POLL_MS    how often other processes' saves are picked up (default 5000)
//   LIVE_SAFE_MODE  1: the table is ignored (defaults and .env only) and saving is refused; for when a bad
//                   value locks everyone out. Needs a restart.
import crypto from 'node:crypto';
import { HttpError, UUID, auth, clientIp, db, env, int, limit, readJson, text, tx } from './core.mjs';
import { CRITICAL, LiveError, REGISTRY, checkChange, checkCombination, configOf, dayStartMs, dayWords, effectiveOf, impactOf, isBig, isCritical, snapshotOf, validate } from './live-registry.mjs';
import { financeLog } from './finance-log.mjs';
import { ownAccounts, panelDetail, superAdmin } from './panel.mjs';
import { notify } from './push.mjs';
import { setEarnDay, setWomanDay } from './woman-rule.mjs';

const positive = (v, d) => {
  const n = Number(v ?? d);
  return Number.isSafeInteger(n) && n > 0 ? n : d;
};

export const LIVE_SAFE_MODE = env.LIVE_SAFE_MODE === '1';
const POLL_MS = positive(env.LIVE_POLL_MS, 5000);
const ENV = configOf(env);
if (LIVE_SAFE_MODE) console.warn('LIVE_SAFE_MODE=1: live settings are ignored and cannot be saved');

let current = snapshotOf([], env, { v: 0 });
/** The settings in effect now. Frozen; v is the newest live_settings id it was read at (0 = nothing saved). */
export const live = () => current;

const known = (key) => Object.hasOwn(REGISTRY, key);
const INVALID = Symbol('invalid');
/** A stored value as the registry cleans it today; INVALID when it no longer passes. */
function storedOf(key, value) {
  try {
    return validate(key, value, { stored: true });
  } catch {
    return INVALID;
  }
}
const same = (a, b) => a !== INVALID && b !== INVALID && JSON.stringify(a) === JSON.stringify(b);

/** The newest row per key (with its author's name) and v, in one statement so both are from the same moment. */
async function readState(q = db) {
  const r = await q.query(
    `SELECT m.v, l.id, l.key, l.value, l.reason, l.set_by, l.created_at, u.name AS set_by_name
       FROM (SELECT coalesce(max(id), 0) AS v FROM live_settings) m
       LEFT JOIN LATERAL (SELECT DISTINCT ON (key) * FROM live_settings ORDER BY key, created_at DESC, id DESC) l ON true
       LEFT JOIN users u ON u.id = l.set_by`,
  );
  return { v: Number(r.rows[0].v), rows: r.rows.filter((x) => x.key !== null) };
}

/** Reads the table and swaps the snapshot (never back to an older one). With LIVE_SAFE_MODE the table is not read. */
export async function refreshLive() {
  if (LIVE_SAFE_MODE) return current;
  const st = await readState();
  if (st.v >= current.v) {
    const next = snapshotOf(st.rows, env, { v: st.v });
    if (next.invalid.length && st.v !== current.v) console.warn(`live settings: stored value no longer valid, default used: ${next.invalid.join(', ')}`);
    current = next;
    setWomanDay(next.womanVerifyFrom);
    setEarnDay(next.womanEarnFrom);
  }
  return current;
}

/**
 * Görüntülü mikrofonlar › Kendiliğinden açılma günü (room_video_from; owners, 24 Dec 2026): once its day has begun in
 * Istanbul, room_video_on is turned on and the day cleared in one batch, in the name of whoever saved the day. The day
 * is gone afterwards, so turning the switch off later stays off. With several processes only the first one finds the day
 * (the table's lock). Returns true when this call did it.
 */
export async function openVideoOnDay(now = Date.now()) {
  const due = (s) => !!s.roomVideoFrom && now >= dayStartMs(s.roomVideoFrom);
  if (LIVE_SAFE_MODE || !due(current)) return false;
  const batch = crypto.randomUUID();
  const opened = await tx(async (c) => {
    await c.query('LOCK TABLE live_settings IN SHARE ROW EXCLUSIVE MODE');
    const st = await readState(c);
    const s = snapshotOf(st.rows, env, { v: st.v });
    if (!due(s)) return null;
    const saved = st.rows.find((r) => r.key === 'room_video_from');
    const reason = `Kaydedilen açılma günü geldi (${dayWords(s.roomVideoFrom)})`;
    const changes = [...(s.roomVideoOn ? [] : [{ key: 'room_video_on', before: 0, after: 1 }]), { key: 'room_video_from', before: s.roomVideoFrom, after: '' }];
    for (const x of changes) await c.query('INSERT INTO live_settings (batch, key, value, reason, set_by) VALUES ($1, $2, $3, $4, $5)', [batch, x.key, JSON.stringify(x.after), reason, saved.set_by]);
    await c.query("INSERT INTO audit_events (actor, action, target, detail, ip) VALUES ($1, 'live_settings.set', NULL, $2, '')", [saved.set_by, JSON.stringify({ batch, reason, auto: true, changes })]);
    return { on: !s.roomVideoOn, reason };
  });
  await refreshLive();
  if (!opened?.on) return false;
  console.log('live settings: room_video_on turned on, its day came');
  db.query("SELECT id FROM users WHERE role = 'admin' AND deleted_at IS NULL")
    .then((r) => notify(r.rows.map((x) => x.id), { title: 'Görüntülü mikrofonlar açıldı', body: `${opened.reason}. Odalarda Video düzenleri artık seçilebilir.`, data: { type: 'live_settings', batch } }))
    .catch((e) => console.error('live settings push failed', String(e?.message ?? e).slice(0, 200)));
  return true;
}

let timer = null;
/** Picks up saves from other processes (and rows written by hand) every LIVE_POLL_MS, and opens what waits for a day. A failed read keeps the last snapshot. */
export function startLiveSync() {
  if (LIVE_SAFE_MODE || timer) return;
  let busy = false;
  timer = setInterval(async () => {
    if (busy) return;
    busy = true;
    try {
      const r = await db.query('SELECT coalesce(max(id), 0) AS v FROM live_settings');
      if (Number(r.rows[0].v) !== current.v) await refreshLive();
      await openVideoOnDay();
    } catch (e) {
      console.error('live settings sync failed', String(e?.message ?? e).slice(0, 200));
    } finally {
      busy = false;
    }
  }, POLL_MS);
  timer.unref();
}
export function stopLiveSync() {
  clearInterval(timer);
  timer = null;
}

/**
 * The campaign saved as of `at` (Date, ms or ISO string): the newest 'campaign' row created at or before it, or
 * null. For a purchase verified after the campaign was changed; campaignBonus() then checks the time window.
 */
export async function campaignAt(c = db, at = new Date()) {
  if (LIVE_SAFE_MODE) return null;
  const t = new Date(typeof at === 'string' ? Date.parse(at) : at instanceof Date ? at.getTime() : Number(at));
  if (!Number.isFinite(t.getTime())) return null;
  const r = await c.query("SELECT value FROM live_settings WHERE key = 'campaign' AND created_at <= $1 ORDER BY created_at DESC, id DESC LIMIT 1", [t]);
  const v = r.rowCount ? storedOf('campaign', r.rows[0].value) : null;
  return v && v !== INVALID ? Object.freeze(v) : null;
}

// --- Admin routes ------------------------------------------------------------------------------------------
async function admin(req) {
  const u = await auth(req);
  if (u.role !== 'admin') throw new HttpError(403, 'Yönetici hesabı gerekli');
  return u;
}

/** The registry's refusals (LiveError) as a 400 with its Turkish text. */
function checked(fn) {
  try {
    return fn();
  } catch (e) {
    throw e instanceof LiveError ? new HttpError(400, e.message) : e;
  }
}
const conflict = (message, extra) => Object.assign(new HttpError(409, message), { extra });
const stale = (v) => conflict('Ayarlar bu arada değişti, tekrar bak', { code: 'stale', v });

/** What every save and rollback starts with: the rate limit, safe mode, the body, reason and baseV. */
async function writeBody(req, a) {
  limit(`live-settings:${a.id}`, 30, 'Çok fazla deneme, biraz bekle');
  if (LIVE_SAFE_MODE) throw new HttpError(503, 'Canlı ayarlar güvenli modda kapalı');
  const b = await readJson(req, 16_384);
  const reason = text(b.reason, 3, 300, 'Neden');
  if ([...reason].length < 3) throw new HttpError(400, 'Neden 3–300 karakter olmalı');
  const baseV = int(b.baseV, 0, Number.MAX_SAFE_INTEGER);
  if (baseV === null) throw new HttpError(400, 'Ayarların sürümü (baseV) eksik');
  return { ...b, reason, baseV, dryRun: b.dryRun === true, confirm: b.confirm === true };
}

/** Zorunlu sürüm: the phones seen in the last 7 days by platform and app version, so nobody forces one no phone can get. */
const phonesSeen = async () =>
  (
    await db.query(
      `SELECT platform, app_version AS version, count(*)::int AS n FROM device_registry
       WHERE registration_status = 'active' AND last_seen_at > now() - interval '7 days' GROUP BY 1, 2`,
    )
  ).rows;

// --- Çift onay -----------------------------------------------------------------------------------------------------
const PROPOSAL_HOURS = 24;
/** The changes of a save, the same however they were written: [[key, value]] in key order. */
const changeKey = (list) => JSON.stringify([...list].map((x) => [x.key, x.value ?? null]).sort((x, y) => (x[0] < y[0] ? -1 : 1)));
const proposalView = (p) => ({
  id: Number(p.id),
  status: p.status,
  reason: p.reason,
  rollbackOf: p.rollback_of,
  changes: p.changes.map((x) => ({ key: x.key, label: REGISTRY[x.key]?.label ?? x.key, value: x.value, before: x.before ?? null })),
  by: { id: p.proposed_by, name: p.proposer_name ?? null },
  createdAt: p.created_at,
  expiresAt: p.expires_at,
  decidedBy: p.decided_by ? { id: p.decided_by, name: p.decider_name ?? null } : null,
  decidedAt: p.decided_at,
  note: p.note,
  batch: p.batch,
});
/** Proposals past their 24 hours end as expired (a pending one only, as the table allows). */
const expireProposals = (q = db) => q.query("UPDATE live_settings_proposals SET status = 'expired', decided_at = now() WHERE status = 'pending' AND expires_at <= now()");
/** True when `a` is the proposer of `p` or one of their accounts (nobody approves their own). */
const ownProposal = (a, p) => ownAccounts(a).includes(p.proposed_by) || (p.proposer_accounts ?? []).includes(a.id);
/** True when a key of `p` was saved again since it was proposed: its "before" is no longer what is stored. */
const staleProposal = (p, rawOf) => p.changes.some((x) => JSON.stringify(x.before ?? null) !== JSON.stringify(rawOf(x.key) ?? null));

/**
 * The save path shared by a change and a rollback. `changes`: [{ key, value (cleaned, null = default),
 * changedSince? }]. `rollbackOf`: the batch a rollback undoes. `proposal`: the pending proposal a second staff member
 * approves (proposals/decide).
 */
async function apply(req, a, b, changes, rollbackOf = null, { proposal = null } = {}) {
  const st = await readState();
  if (b.baseV !== st.v) throw stale(st.v);
  const now = Date.now();
  const stored = new Map(st.rows.map((r) => [r.key, r]));
  const rawOf = (key) => (stored.has(key) ? stored.get(key).value : null);
  const todo = changes.filter((c) => !same(stored.has(c.key) ? storedOf(c.key, rawOf(c.key)) : null, c.value));
  if (!todo.length) throw new HttpError(400, 'Değişiklik yok');

  const before = effectiveOf(snapshotOf(st.rows, env, { v: st.v }));
  const keys = new Set(todo.map((c) => c.key));
  const next = effectiveOf(snapshotOf([...st.rows.filter((r) => !keys.has(r.key)), ...todo], env));
  const phones = keys.has('min_version') ? await phonesSeen() : undefined;
  for (const c of todo) checked(() => checkChange(c.key, before[c.key], next[c.key], { env: ENV, phones, raw: c.value, now }));
  // A safeguard only a super admin turns off (registry superOff: withdraw_two_person); a dry run is refused too.
  for (const c of todo)
    if (REGISTRY[c.key].superOff && before[c.key] && !next[c.key] && !superAdmin(a))
      throw Object.assign(new HttpError(403, `${REGISTRY[c.key].label} ayarını yalnız Süper yönetici kapatabilir. Kapatılması gerekiyorsa Süper yöneticiden iste.`), { extra: { code: 'super_only', key: c.key } });
  checked(() => checkCombination(next, keys));
  const preview = todo.map((c) => {
    const impact = impactOf(c.key, before[c.key], next[c.key], { env: ENV, next, phones, raw: c.value, now });
    return {
      key: c.key,
      label: REGISTRY[c.key].label,
      before: before[c.key],
      after: next[c.key],
      reset: c.value === null,
      impact: c.changedSince ? `Bu ayar sonradan yine değişti; geri alınca o değişiklik de gider. ${impact}` : impact,
      big: !!c.changedSince || isBig(c.key, before[c.key], c.value),
      ...(rollbackOf ? { changedSince: !!c.changedSince } : {}),
    };
  });
  const needsConfirm = preview.some((p) => p.big);
  // Çift onay: the critical changes of this save (live-registry.mjs CRITICAL), while finance_two_person is on.
  const critical = todo.filter((c) => isCritical(c.key, before[c.key], next[c.key])).map((c) => c.key);
  const second = critical.length > 0 && before.finance_two_person !== 0;
  if (b.dryRun) return { preview, needsConfirm, v: st.v, ...(second && { needsApproval: true, critical }) };
  if (needsConfirm && !b.confirm) throw conflict('Bu değişiklik için onay gerekli', { code: 'confirm_needed', preview });

  const ip = clientIp(req);
  let approving = proposal;
  if (proposal && staleProposal(proposal, rawOf)) {
    await db.query("UPDATE live_settings_proposals SET status = 'stale', decided_by = $2, decided_at = now() WHERE id = $1 AND status = 'pending'", [proposal.id, a.id]);
    throw conflict('Öneriden sonra bu ayarlardan biri yine değişti; öneri geçersiz oldu. Güncel değerlere bakıp yeniden önerin.', { code: 'stale_proposal', v: st.v });
  }
  if (second && !approving) {
    await expireProposals();
    const key = changeKey(todo);
    const open = (
      await db.query("SELECT * FROM live_settings_proposals WHERE status = 'pending' AND rollback_of IS NOT DISTINCT FROM $1 ORDER BY id", [rollbackOf])
    ).rows.filter((p) => changeKey(p.changes) === key);
    // The same change by someone else, still on top of what it was proposed on: this save approves it.
    approving = open.find((p) => !ownProposal(a, p) && !staleProposal(p, rawOf)) ?? null;
    if (!approving) {
      let mine = open.find((p) => ownProposal(a, p) && !staleProposal(p, rawOf));
      if (!mine) {
        mine = await tx(async (c) => {
          const row = (
            await c.query(
              `INSERT INTO live_settings_proposals (changes, reason, rollback_of, base_v, proposed_by, proposer_accounts, ip, expires_at)
               VALUES ($1, $2, $3, $4, $5, $6::uuid[], $7, now() + make_interval(hours => ${PROPOSAL_HOURS})) RETURNING *`,
              [JSON.stringify(todo.map((x) => ({ key: x.key, value: x.value ?? null, before: rawOf(x.key) ?? null }))), b.reason, rollbackOf, st.v, a.id, ownAccounts(a), ip],
            )
          ).rows[0];
          await financeLog(c, {
            actor: a.id,
            action: 'settings.proposed',
            target: `proposal:${row.id}`,
            before: Object.fromEntries(todo.map((x) => [x.key, before[x.key]])),
            after: Object.fromEntries(todo.map((x) => [x.key, next[x.key]])),
            detail: { reason: b.reason, critical, rollbackOf, ...panelDetail(a) },
            ip,
          });
          return row;
        });
        db.query("SELECT id FROM users WHERE role = 'admin' AND deleted_at IS NULL AND id <> $1", [a.id])
          .then((r) =>
            notify(r.rows.map((x) => x.id), {
              title: 'Onay bekleyen finans ayarı',
              body: `${a.name}: ${preview.map((p) => p.label).join(', ')} — ${b.reason}. Başka bir yönetici onaylayınca geçerli olur.`,
              data: { type: 'live_settings_proposal', id: Number(mine.id) },
            }),
          )
          .catch((e) => console.error('live settings proposal push failed', String(e?.message ?? e).slice(0, 200)));
      }
      throw conflict(
        `Bu değişiklik kritik bir finans ayarı (${critical.map((k) => REGISTRY[k].label).join(', ')}); ikinci bir yöneticinin onayıyla geçerli olur. Öneri kaydedildi: başka bir yönetici ${PROPOSAL_HOURS} saat içinde aynı değişikliği kaydedince ya da öneriyi onaylayınca uygulanır.`,
        { code: 'approval_needed', proposal: proposalView(mine), critical, preview },
      );
    }
  }

  const batch = crypto.randomUUID();
  const v = await tx(async (c) => {
    // One writer at a time, and only on top of what the admin saw.
    await c.query('LOCK TABLE live_settings IN SHARE ROW EXCLUSIVE MODE');
    const m = await c.query('SELECT coalesce(max(id), 0) AS v FROM live_settings');
    if (Number(m.rows[0].v) !== b.baseV) throw stale(Number(m.rows[0].v));
    if (approving) {
      const p = (await c.query('SELECT * FROM live_settings_proposals WHERE id = $1 FOR UPDATE', [approving.id])).rows[0];
      if (p.status !== 'pending' || new Date(p.expires_at).getTime() <= Date.now()) throw conflict('Bu öneri artık geçerli değil (onaylandı, reddedildi ya da süresi doldu)', { code: 'proposal_closed' });
      await c.query("UPDATE live_settings_proposals SET status = 'approved', decided_by = $2, decided_at = now(), batch = $3, note = $4 WHERE id = $1", [p.id, a.id, batch, String(b.note ?? '').slice(0, 300)]);
    }
    let last = 0;
    for (const x of todo) {
      const r = await c.query('INSERT INTO live_settings (batch, key, value, reason, set_by, rollback_of, ip) VALUES ($1, $2, $3, $4, $5, $6, $7) RETURNING id', [
        batch,
        x.key,
        JSON.stringify(x.value),
        b.reason,
        a.id,
        rollbackOf,
        ip,
      ]);
      last = Number(r.rows[0].id);
    }
    const detail = {
      batch,
      reason: b.reason,
      ...(rollbackOf ? { rollbackOf } : {}),
      ...(approving && { proposal: Number(approving.id), proposedBy: approving.proposed_by }),
      changes: todo.map((x) => ({ key: x.key, before: rawOf(x.key), after: x.value })),
    };
    await c.query('INSERT INTO audit_events (actor, action, target, detail, ip) VALUES ($1, $2, NULL, $3, $4)', [a.id, rollbackOf ? 'live_settings.rollback' : 'live_settings.set', JSON.stringify(detail), ip]);
    // Every change of a finance key, critical now or not (a limit tightened too), into the chained finance log.
    if (todo.some((x) => Object.hasOwn(CRITICAL, x.key) || x.key === 'finance_two_person'))
      await financeLog(c, {
        actor: a.id,
        action: approving ? 'settings.approved' : rollbackOf ? 'settings.rollback' : 'settings.set',
        target: `batch:${batch}`,
        before: Object.fromEntries(todo.map((x) => [x.key, before[x.key]])),
        after: Object.fromEntries(todo.map((x) => [x.key, next[x.key]])),
        detail: { reason: b.reason, rollbackOf, ...(approving && { proposal: Number(approving.id), proposedBy: approving.proposed_by }), ...panelDetail(a) },
        ip,
      });
    return last;
  });

  console.log(`live settings ${rollbackOf ? 'rollback' : 'set'} by ${a.id}: ${[...keys].join(', ')}`);
  await refreshLive().catch((e) => console.error('live settings refresh failed', String(e?.message ?? e).slice(0, 200)));
  const labels = preview.map((p) => p.label).join(', ');
  db.query("SELECT id FROM users WHERE role = 'admin' AND deleted_at IS NULL")
    .then((r) => notify(r.rows.map((x) => x.id), { title: 'Canlı ayar değişti', body: `${a.name}${rollbackOf ? ' geri aldı' : ''}: ${labels} — ${b.reason}`, data: { type: 'live_settings', batch } }))
    .catch((e) => console.error('live settings push failed', String(e?.message ?? e).slice(0, 200)));
  return { batch, v, preview, ...(approving && { approved: Number(approving.id) }) };
}

/**
 * Values saved by another screen in its own transaction (room-levels-admin.mjs: the rooms' numbers together with what
 * else their levels give): checked and written as a save here is, with its audit row, so Canlı ayarlar's history shows
 * them. `changes`: [{ key, value }]. Not for a critical finance setting (Çift onay): those are saved here only. The
 * caller calls refreshLive() after the commit.
 */
export async function writeLiveIn(c, a, changes, reason, ip) {
  if (LIVE_SAFE_MODE) throw new HttpError(503, 'Canlı ayarlar güvenli modda kapalı');
  await c.query('LOCK TABLE live_settings IN SHARE ROW EXCLUSIVE MODE');
  const st = await readState(c);
  const clean = changes.map((x) => ({ key: x.key, value: checked(() => validate(x.key, x.value)) }));
  const before = effectiveOf(snapshotOf(st.rows, env, { v: st.v }));
  const todo = clean.filter((x) => before[x.key] !== x.value);
  if (!todo.length) return null;
  const keys = new Set(todo.map((x) => x.key));
  const next = effectiveOf(snapshotOf([...st.rows.filter((r) => !keys.has(r.key)), ...todo], env));
  for (const x of todo) {
    if (isCritical(x.key, before[x.key], next[x.key])) throw new HttpError(403, `${REGISTRY[x.key].label} yalnız Canlı ayarlardan değişir`);
    checked(() => checkChange(x.key, before[x.key], next[x.key], { env: ENV, raw: x.value, now: Date.now() }));
  }
  checked(() => checkCombination(next, keys));
  const batch = crypto.randomUUID();
  for (const x of todo) await c.query('INSERT INTO live_settings (batch, key, value, reason, set_by, ip) VALUES ($1, $2, $3, $4, $5, $6)', [batch, x.key, JSON.stringify(x.value), reason, a.id, ip]);
  await c.query("INSERT INTO audit_events (actor, action, target, detail, ip) VALUES ($1, 'live_settings.set', NULL, $2, $3)", [
    a.id,
    JSON.stringify({ batch, reason, changes: todo.map((x) => ({ key: x.key, before: before[x.key], after: x.value })) }),
    ip,
  ]);
  return batch;
}

const nameOf = (row) => ({ id: row.set_by, name: row.set_by_name ?? null });

export const liveSettingsRoutes = {
  /** Every key with its bounds, the value saved (null = default), the value in effect and who changed it last. */
  async 'GET /api/admin/live-settings'(req) {
    await admin(req);
    const st = await readState();
    const snap = LIVE_SAFE_MODE ? current : snapshotOf(st.rows, env, { v: st.v });
    const eff = effectiveOf(snap);
    const stored = new Map(st.rows.map((r) => [r.key, r]));
    await expireProposals();
    const proposals = (
      await db.query(
        "SELECT p.*, u.name AS proposer_name FROM live_settings_proposals p LEFT JOIN users u ON u.id = p.proposed_by WHERE p.status = 'pending' ORDER BY p.id DESC LIMIT 50",
      )
    ).rows;
    return {
      v: st.v,
      safeMode: LIVE_SAFE_MODE,
      // Çift onay: the critical keys and the proposals waiting for a second staff member (new fields).
      critical: Object.keys(CRITICAL),
      proposals: proposals.map(proposalView),
      serverNow: new Date().toISOString(),
      env: { featuresOff: ENV.featuresOff, notice: ENV.notice, minVersion: ENV.minVersion },
      settings: Object.entries(REGISTRY).map(([key, r]) => {
        const row = stored.get(key);
        const value = row ? storedOf(key, row.value) : null;
        return {
          key,
          group: r.group,
          label: r.label,
          help: r.help,
          type: r.type,
          bounds: r.bounds,
          default: r.default,
          value: value === INVALID ? row.value : value,
          effective: eff[key],
          invalid: value === INVALID,
          changedAt: row?.created_at ?? null,
          changedBy: row ? nameOf(row) : null,
          reason: row?.reason ?? null,
        };
      }),
    };
  },

  async 'POST /api/admin/live-settings'(req) {
    const a = await admin(req);
    const b = await writeBody(req, a);
    if (!b.changes || typeof b.changes !== 'object' || Array.isArray(b.changes)) throw new HttpError(400, 'Değişiklikler eksik');
    const now = Date.now();
    const changes = Object.keys(b.changes).map((key) => ({ key, value: checked(() => validate(key, b.changes[key], { now })) }));
    if (!changes.length) throw new HttpError(400, 'Değişiklik yok');
    return apply(req, a, b, changes);
  },

  /** Saved batches, newest first; before/after are the stored values (null = default), worked out in id order. */
  async 'GET /api/admin/live-settings/history'(req, url) {
    await admin(req);
    const q = (name, d, min, max) => {
      const s = url.searchParams.get(name);
      const n = s === null || s === '' ? d : int(Number(s), min, max);
      if (n === null) throw new HttpError(400, `Geçersiz ${name}`);
      return n;
    };
    const before = q('before', Number.MAX_SAFE_INTEGER, 1, Number.MAX_SAFE_INTEGER);
    const n = q('limit', 30, 1, 100);
    const r = await db.query(
      `WITH b AS (SELECT batch, max(id) AS last FROM live_settings GROUP BY batch HAVING max(id) < $1 ORDER BY max(id) DESC LIMIT $2)
       SELECT l.id, l.batch, l.key, l.value, l.reason, l.set_by, l.rollback_of, l.created_at, b.last, u.name AS set_by_name,
              (SELECT p.value FROM live_settings p WHERE p.key = l.key AND p.id < l.id ORDER BY p.id DESC LIMIT 1) AS before
         FROM live_settings l JOIN b USING (batch) LEFT JOIN users u ON u.id = l.set_by
        ORDER BY b.last DESC, l.id`,
      [before, n],
    );
    const batches = [];
    for (const row of r.rows) {
      let x = batches.at(-1);
      if (x?.batch !== row.batch) {
        x = { batch: row.batch, at: row.created_at, by: nameOf(row), reason: row.reason, rollbackOf: row.rollback_of, changes: [], last: Number(row.last) };
        batches.push(x);
      }
      x.changes.push({ key: row.key, label: REGISTRY[row.key]?.label ?? row.key, before: row.before, after: row.value });
    }
    const next = batches.length === n ? batches.at(-1).last : null;
    return { batches: batches.map(({ last, ...x }) => x), next };
  },

  /** Çift onay: the proposals, waiting ones first (status pending, the default) or all of them. */
  async 'GET /api/admin/live-settings/proposals'(req, url) {
    await admin(req);
    await expireProposals();
    const all = url.searchParams.get('status') === 'all';
    const r = await db.query(
      `SELECT p.*, u.name AS proposer_name, d.name AS decider_name FROM live_settings_proposals p
         LEFT JOIN users u ON u.id = p.proposed_by LEFT JOIN users d ON d.id = p.decided_by
        ${all ? '' : "WHERE p.status = 'pending'"} ORDER BY p.id DESC LIMIT 100`,
    );
    return { proposals: r.rows.map(proposalView) };
  },

  /**
   * Çift onay: another staff member approves a proposal (applied through the same checks as a save, on the settings
   * as they are now) or rejects it. Nobody decides their own.
   */
  async 'POST /api/admin/live-settings/proposals/decide'(req) {
    const a = await admin(req);
    limit(`live-settings:${a.id}`, 30, 'Çok fazla deneme, biraz bekle');
    if (LIVE_SAFE_MODE) throw new HttpError(503, 'Canlı ayarlar güvenli modda kapalı');
    const b = await readJson(req, 4096);
    const id = int(b.id, 1, Number.MAX_SAFE_INTEGER);
    if (!id) throw new HttpError(400, 'Geçersiz öneri');
    if (typeof b.approve !== 'boolean') throw new HttpError(400, 'approve true veya false olmalı');
    const note = b.note === undefined || b.note === null || b.note === '' ? '' : text(b.note, 1, 300, 'Not');
    if (!b.approve && !note) throw new HttpError(400, 'Ret nedeni gerekli');
    await expireProposals();
    const p = (await db.query('SELECT * FROM live_settings_proposals WHERE id = $1', [id])).rows[0];
    if (!p) throw new HttpError(404, 'Öneri bulunamadı');
    if (p.status !== 'pending') throw conflict(`Bu öneri artık beklemiyor (${p.status})`, { code: 'proposal_closed', status: p.status });
    if (ownProposal(a, p)) throw Object.assign(new HttpError(403, 'Kendi önerini onaylayamaz ya da reddedemezsin; başka bir yönetici karar versin.'), { extra: { code: 'own_proposal' } });
    if (!b.approve) {
      const ip = clientIp(req);
      const done = await tx(async (c) => {
        const row = (await c.query("UPDATE live_settings_proposals SET status = 'rejected', decided_by = $2, decided_at = now(), note = $3 WHERE id = $1 AND status = 'pending' RETURNING *", [id, a.id, note])).rows[0];
        if (!row) throw conflict('Bu öneri artık beklemiyor', { code: 'proposal_closed' });
        await financeLog(c, { actor: a.id, action: 'settings.rejected', target: `proposal:${id}`, detail: { note, changes: p.changes, proposedBy: p.proposed_by, ...panelDetail(a) }, ip });
        return row;
      });
      return { proposal: proposalView(done) };
    }
    const st = await readState();
    return apply(req, a, { reason: p.reason, baseV: st.v, confirm: true, dryRun: false, note }, p.changes.map((x) => ({ key: x.key, value: x.value ?? null })), p.rollback_of, { proposal: p });
  },

  /** Puts each key of `batch` back to the value it had just before it, through the same checks as a save. */
  async 'POST /api/admin/live-settings/rollback'(req) {
    const a = await admin(req);
    const b = await writeBody(req, a);
    const batch = typeof b.batch === 'string' ? b.batch.toLowerCase() : '';
    if (!UUID.test(batch)) throw new HttpError(400, 'Geçersiz değişiklik');
    const r = await db.query(
      `SELECT l.key,
              (SELECT p.value FROM live_settings p WHERE p.key = l.key AND p.id < l.id ORDER BY p.id DESC LIMIT 1) AS target,
              EXISTS (SELECT 1 FROM live_settings n WHERE n.key = l.key AND n.id > l.id) AS changed_since
         FROM live_settings l WHERE l.batch = $1 ORDER BY l.id`,
      [batch],
    );
    if (!r.rowCount) throw new HttpError(404, 'Bu değişiklik bulunamadı');
    // A value that no longer passes the registry goes back to the default instead.
    const changes = r.rows
      .filter((x) => known(x.key))
      .map((x) => {
        const t = x.target === null ? null : storedOf(x.key, x.target);
        return { key: x.key, value: t === INVALID ? null : t, changedSince: x.changed_since };
      });
    return apply(req, a, b, changes, batch);
  },
};
