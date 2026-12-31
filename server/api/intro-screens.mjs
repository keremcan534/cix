// Açılış ekranı (owners, 30 Nov 2026; docs/ACILIS_EKRANI.md): a full-screen event poster the app shows once it has
// opened, as an announcement of an important event: the picture, optionally the event's title, days and a big
// countdown over it, and a "5 Atla" button counting down to its close. It sits beside Banner Yönetimi (banners.mjs):
// the same team runs it in the panel (Duyuru ve etkinlik › Açılış Ekranı, permission app.notices), with the same
// states (stateOf) and the same once-a-day counting. A new one starts off.
//
//   GET  /api/admin/intro-screens                 → { screens, now }   every one not removed, newest first, with its
//                                                                      state and the last 7 days' numbers
//   POST /api/admin/intro-screens  { id?, title, eventFrom?, eventTo?, countdownTo?, countdownLabel?,
//                                    countdownSpot?: {x, y}|null, countdownSize?: big|small, link?, imageUrl?, art?, showText?, seconds?, skipAfter?, perDay?, startsAt?, endsAt?, enabled? }
//                                                → { screen }          new (no id) or changed
//   POST /api/admin/intro-screens/toggle { id, enabled }  → { screen }
//   POST /api/admin/intro-screens/remove { id }           → { removed }
//   GET  /api/admin/intro-screens/stats?days=7|30|90      → { days, rows: [{ id, day, views, clicks, skips }] }
//   GET  /api/intro                                       → { intro }   the one a phone shows now, or null
//   POST /api/intro/seen  { id, kind: view|click|skip }   → { ok }      once a day per person, screen and kind
//
// Only a newer app asks for /api/intro: an older APK never sees one. When several are live, the one that went live
// last wins (its start, else when it was first switched on). The app shows it only when its picture has loaded and
// never makes the opening wait for it (app/src/lib/intro-screen.ts).
import { HttpError, auth, db, env, int, readJson, text } from './core.mjs';
import { stateOf } from './banners.mjs';
import { imageInfo } from './custom-gifts.mjs';
import { READY_ART, jpegSize, posterError } from './intro-rules.mjs';
import { readStored, verifyUpload } from './media.mjs';

const LINK = /^\/(?!\/)[A-Za-z0-9/_?=&.%-]{0,119}$/;
const DAY_TEXT = /^\d{4}-\d{2}-\d{2}$/;
const MAX_BYTES = 5 * 1024 * 1024;
const SIZES = ['big', 'small'];

async function admin(req) {
  const u = await auth(req);
  if (u.role !== 'admin') throw new HttpError(403, 'Yönetici hesabı gerekli');
  return u;
}
const idOf = (v) => (typeof v === 'string' && /^\d{1,18}$/.test(v) ? v : typeof v === 'number' && Number.isSafeInteger(v) && v > 0 ? String(v) : null);
const timeOf = (v, what) => {
  if (v === undefined || v === null || v === '') return null;
  const t = typeof v === 'string' ? Date.parse(v) : NaN;
  if (!Number.isFinite(t)) throw new HttpError(400, `${what} geçerli bir tarih olmalı`);
  return new Date(t);
};
const dayOf = (v, what) => {
  if (v === undefined || v === null || v === '') return null;
  if (typeof v !== 'string' || !DAY_TEXT.test(v) || !Number.isFinite(Date.parse(`${v}T00:00:00Z`)) || new Date(`${v}T00:00:00Z`).toISOString().slice(0, 10) !== v) {
    throw new HttpError(400, `${what} geçerli bir gün olmalı (YYYY-AA-GG)`);
  }
  return v;
};
/** A date column as YYYY-MM-DD (pg gives a Date at the server's midnight, or a string with a type parser). */
const dayText = (d) => {
  if (!d) return null;
  if (typeof d === 'string') return d.slice(0, 10);
  const p = (n) => String(n).padStart(2, '0');
  return `${d.getFullYear()}-${p(d.getMonth() + 1)}-${p(d.getDate())}`;
};

/** An uploaded poster's address (media kind intro), else a 400. */
function pictureOf(v) {
  if (v === undefined || v === null || v === '') return null;
  const base = (env.S3_PUBLIC_URL ?? '').replace(/\/$/, '');
  const dir = `${base}/intro/`;
  if (!base || typeof v !== 'string' || v.length > 500 || !v.startsWith(dir) || !/^[0-9a-f-]{36}\/[A-Za-z0-9._-]+$/.test(v.slice(dir.length))) throw new HttpError(400, 'Geçersiz görsel');
  return v;
}

/** An uploaded poster checked where it is saved: type and size (verifyUpload), then its shape. */
async function checkPoster(url) {
  await verifyUpload(url, 'intro');
  // A stand-in storage (most tests) has nothing to read.
  if (env.UPLOAD_VERIFY === '0') return;
  const key = url.slice(url.indexOf('/intro/') + 1);
  const buf = await readStored(key, MAX_BYTES);
  const info = imageInfo(buf) ?? jpegSize(buf);
  const err = posterError(info);
  if (err) throw new HttpError(400, err);
}

/** Where the countdown was dragged to (thousandths of the screen's height, 350_intro_countdown_spot.sql), or null: the old place. */
const spotOf = (s) => (s.countdown_y === null ? null : { x: s.countdown_x, y: s.countdown_y });

const view = (s, now) => ({
  id: String(s.id),
  title: s.title,
  eventFrom: dayText(s.event_from),
  eventTo: dayText(s.event_to),
  countdownTo: s.countdown_to?.toISOString() ?? null,
  countdownLabel: s.countdown_label,
  countdownSpot: spotOf(s),
  countdownSize: s.countdown_size,
  link: s.link ?? null,
  imageUrl: s.image_url ?? null,
  art: s.art ?? null,
  showText: s.show_text,
  seconds: s.seconds,
  skipAfter: s.skip_after,
  perDay: s.per_day,
  startsAt: s.starts_at?.toISOString() ?? null,
  endsAt: s.ends_at?.toISOString() ?? null,
  enabled: s.enabled,
  state: stateOf(s, now),
  updatedAt: s.updated_at.toISOString(),
});
/**
 * What a phone draws. `rev` changes with every save, so a phone counts a changed one afresh. An app up to 1.2.12 knows
 * only the big countdown in the middle: with any other choice it gets no countdownTo, so it draws none rather than one
 * over the picture's own words. A newer app reads countdownAt.
 */
export const phoneView = (s) => ({
  id: String(s.id),
  rev: String(+s.updated_at),
  title: s.title,
  eventFrom: dayText(s.event_from),
  eventTo: dayText(s.event_to),
  countdownTo: s.countdown_y === null && s.countdown_size === 'big' ? (s.countdown_to?.toISOString() ?? null) : null,
  countdownAt: s.countdown_to?.toISOString() ?? null,
  countdownLabel: s.countdown_label,
  countdownSpot: spotOf(s),
  countdownSize: s.countdown_size,
  link: s.link ?? null,
  imageUrl: s.image_url ?? null,
  art: s.art ?? null,
  showText: s.show_text,
  seconds: s.seconds,
  skipAfter: s.skip_after,
  perDay: s.per_day,
  endsAt: s.ends_at?.toISOString() ?? null,
});

/** The one the phones show now: of the live ones, the one that went live last. */
export async function liveIntro(q = db) {
  const r = await q.query(
    `SELECT * FROM intro_screens WHERE removed_at IS NULL AND enabled AND (starts_at IS NULL OR starts_at <= now()) AND (ends_at IS NULL OR ends_at > now())
      ORDER BY coalesce(starts_at, first_on_at, created_at) DESC, id DESC LIMIT 1`,
  );
  return r.rows[0] ?? null;
}
/** The phones' answer, kept INTRO_CACHE_MS (every app start asks; tests read fresh). */
let cached = null;
async function cachedIntro() {
  const ms = Number(env.INTRO_CACHE_MS ?? 30_000);
  if (cached && Date.now() - cached.at < ms) return cached.intro;
  const row = await liveIntro();
  cached = { at: Date.now(), intro: row ? phoneView(row) : null };
  return cached.intro;
}
const forget = () => {
  cached = null;
};

const audit = (c, actor, action, detail) => c.query("INSERT INTO audit_events (actor, action, target, detail) VALUES ($1, $2, NULL, $3)", [actor, action, JSON.stringify(detail)]);
const plain = (s) => s && Object.fromEntries(Object.entries(s).filter(([k]) => !['created_at', 'updated_at', 'created_by', 'updated_by'].includes(k)));

/** The fields of a save, checked; `prev` is the one being changed (its values stay where a field isn't sent). */
async function fieldsOf(b, prev) {
  const has = (k) => b[k] !== undefined;
  const title = has('title') || !prev ? text(b.title, 2, 60, 'Başlık') : prev.title;
  const eventFrom = has('eventFrom') ? dayOf(b.eventFrom, 'Etkinlik başlangıcı') : dayText(prev?.event_from);
  const eventTo = has('eventTo') ? dayOf(b.eventTo, 'Etkinlik bitişi') : dayText(prev?.event_to);
  if (eventFrom && eventTo && eventTo < eventFrom) throw new HttpError(400, 'Etkinliğin bitiş günü başlangıcından önce olamaz');
  const countdownTo = has('countdownTo') ? timeOf(b.countdownTo, 'Geri sayım') : (prev?.countdown_to ?? null);
  const countdownLabel = has('countdownLabel') ? text(b.countdownLabel ?? '', 0, 40, 'Geri sayım yazısı') : (prev?.countdown_label ?? '');
  let countdownX = prev?.countdown_x ?? null;
  let countdownY = prev?.countdown_y ?? null;
  if (has('countdownSpot')) {
    countdownX = b.countdownSpot === null ? null : int(b.countdownSpot?.x, -500, 500);
    countdownY = b.countdownSpot === null ? null : int(b.countdownSpot?.y, 0, 1000);
    if (b.countdownSpot !== null && (countdownX === null || countdownY === null)) throw new HttpError(400, 'Geri sayımın yeri ekranın içinde olmalı');
  }
  const countdownSize = has('countdownSize') ? b.countdownSize : (prev?.countdown_size ?? 'big');
  if (!SIZES.includes(countdownSize)) throw new HttpError(400, 'Geri sayım büyük ya da küçük olabilir');
  let link = prev?.link ?? null;
  if (has('link')) {
    link = b.link === null || b.link === '' ? null : typeof b.link === 'string' && LINK.test(b.link.trim()) ? b.link.trim() : undefined;
    if (link === undefined) throw new HttpError(400, 'Bağlantı uygulamada bir yol olmalı (ör. /?etkinlik=12, /siralama, /vip)');
  }
  let imageUrl = prev?.image_url ?? null;
  if (has('imageUrl')) {
    imageUrl = pictureOf(b.imageUrl);
    if (imageUrl && imageUrl !== prev?.image_url) await checkPoster(imageUrl);
  }
  let art = prev?.art ?? null;
  if (has('art')) {
    art = b.art === null || b.art === '' ? null : READY_ART.includes(b.art) ? b.art : undefined;
    if (art === undefined) throw new HttpError(400, 'Geçersiz hazır görsel');
  }
  if (has('imageUrl') && imageUrl) art = null;
  if (!imageUrl && !art) throw new HttpError(400, 'Açılış ekranı için bir görsel yükleyin ya da hazır görsellerden birini seçin');
  const showText = has('showText') ? b.showText !== false : (prev?.show_text ?? true);
  const seconds = has('seconds') ? int(b.seconds, 3, 15) : (prev?.seconds ?? 5);
  if (seconds === null) throw new HttpError(400, 'Süre 3 ile 15 saniye arasında olmalı');
  const skipAfter = has('skipAfter') ? int(b.skipAfter, 0, 15) : Math.min(prev?.skip_after ?? 0, seconds);
  if (skipAfter === null || skipAfter > seconds) throw new HttpError(400, 'Atla en geç ekranın süresi dolunca açılır: 0 ile süre arasında bir saniye seçin');
  const perDay = has('perDay') ? int(b.perDay, 0, 10) : (prev?.per_day ?? 0);
  if (perDay === null) throw new HttpError(400, 'Günde kaç kez: 0 (her açılışta) ile 10 arası');
  const startsAt = has('startsAt') ? timeOf(b.startsAt, 'Başlangıç') : (prev?.starts_at ?? null);
  const endsAt = has('endsAt') ? timeOf(b.endsAt, 'Bitiş') : (prev?.ends_at ?? null);
  if (startsAt && endsAt && endsAt <= startsAt) throw new HttpError(400, 'Bitiş başlangıçtan sonra olmalı');
  if (has('endsAt') && endsAt && endsAt <= new Date() && (!prev || +endsAt !== +(prev.ends_at ?? 0))) throw new HttpError(400, 'Bitiş geçmişte olamaz');
  const enabled = has('enabled') ? b.enabled === true : (prev?.enabled ?? false);
  return { title, eventFrom, eventTo, countdownTo, countdownLabel, link, imageUrl, art, showText, seconds, skipAfter, perDay, startsAt, endsAt, enabled, countdownX, countdownY, countdownSize };
}

/** One person's view, tap or skip counts once a day (in memory: a restart may count one twice). */
const counted = new Map();
let countedDay = '';
function firstToday(kind, user, id) {
  const day = new Date(Date.now() + 3 * 3_600_000).toISOString().slice(0, 10);
  if (day !== countedDay) {
    counted.clear();
    countedDay = day;
  }
  const key = `${kind}:${user}:${id}`;
  if (counted.has(key) || counted.size > 500_000) return false;
  counted.set(key, true);
  return true;
}
const TODAY = "(now() AT TIME ZONE 'Europe/Istanbul')::date";
const COLUMN = { view: 'views', click: 'clicks', skip: 'skips' };

export const introRoutes = {
  async 'GET /api/admin/intro-screens'(req) {
    await admin(req);
    const now = new Date();
    const r = await db.query(
      `SELECT s.*, coalesce(t.views, 0) AS views7, coalesce(t.clicks, 0) AS clicks7, coalesce(t.skips, 0) AS skips7 FROM intro_screens s
         LEFT JOIN LATERAL (SELECT sum(views)::int AS views, sum(clicks)::int AS clicks, sum(skips)::int AS skips FROM intro_stats WHERE intro_id = s.id AND day > ${TODAY} - 7) t ON true
        WHERE s.removed_at IS NULL ORDER BY s.id DESC`,
    );
    const live = await liveIntro();
    return {
      screens: r.rows.map((s) => ({ ...view(s, now), views7: s.views7, clicks7: s.clicks7, skips7: s.skips7, showing: live ? String(live.id) === String(s.id) : false })),
      now: now.toISOString(),
    };
  },

  async 'POST /api/admin/intro-screens'(req) {
    const me = await admin(req);
    const b = await readJson(req);
    const id = b.id === undefined || b.id === null ? null : idOf(b.id);
    if (b.id !== undefined && b.id !== null && !id) throw new HttpError(400, 'Geçersiz açılış ekranı');
    const prev = id ? (await db.query('SELECT * FROM intro_screens WHERE id = $1 AND removed_at IS NULL', [id])).rows[0] : null;
    if (id && !prev) throw new HttpError(404, 'Açılış ekranı bulunamadı');
    const f = await fieldsOf(b, prev);
    const vals = [f.title, f.eventFrom, f.eventTo, f.countdownTo, f.countdownLabel, f.link, f.imageUrl, f.art, f.showText, f.seconds, f.skipAfter, f.perDay, f.startsAt, f.endsAt, f.enabled, me.id, f.countdownX, f.countdownY, f.countdownSize];
    const row = (
      prev
        ? await db.query(
            `UPDATE intro_screens SET title = $1, event_from = $2, event_to = $3, countdown_to = $4, countdown_label = $5, link = $6, image_url = $7, art = $8,
               show_text = $9, seconds = $10, skip_after = $11, per_day = $12, starts_at = $13, ends_at = $14, enabled = $15,
               first_on_at = coalesce(first_on_at, CASE WHEN $15 THEN now() END), updated_by = $16, countdown_x = $17, countdown_y = $18, countdown_size = $19,
               updated_at = now() WHERE id = $20 RETURNING *`,
            [...vals, id],
          )
        : await db.query(
            `INSERT INTO intro_screens (title, event_from, event_to, countdown_to, countdown_label, link, image_url, art, show_text, seconds, skip_after, per_day,
               starts_at, ends_at, enabled, first_on_at, created_by, updated_by, countdown_x, countdown_y, countdown_size)
             VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,$12,$13,$14,$15, CASE WHEN $15 THEN now() END, $16, $16, $17, $18, $19) RETURNING *`,
            vals,
          )
    ).rows[0];
    await audit(db, me.id, prev ? 'intro.update' : 'intro.create', { intro: String(row.id), before: plain(prev), after: plain(row) });
    forget();
    return { screen: view(row, new Date()) };
  },

  async 'POST /api/admin/intro-screens/toggle'(req) {
    const me = await admin(req);
    const b = await readJson(req);
    const id = idOf(b.id);
    if (!id || typeof b.enabled !== 'boolean') throw new HttpError(400, 'Geçersiz istek');
    const r = await db.query(
      `UPDATE intro_screens SET enabled = $2, first_on_at = coalesce(first_on_at, CASE WHEN $2 THEN now() END), updated_by = $3, updated_at = now()
        WHERE id = $1 AND removed_at IS NULL RETURNING *`,
      [id, b.enabled, me.id],
    );
    if (!r.rowCount) throw new HttpError(404, 'Açılış ekranı bulunamadı');
    await audit(db, me.id, 'intro.toggle', { intro: id, enabled: b.enabled });
    forget();
    return { screen: view(r.rows[0], new Date()) };
  },

  async 'POST /api/admin/intro-screens/remove'(req) {
    const me = await admin(req);
    const id = idOf((await readJson(req)).id);
    if (!id) throw new HttpError(400, 'Geçersiz açılış ekranı');
    const r = await db.query('UPDATE intro_screens SET removed_at = now(), removed_by = $2, enabled = false WHERE id = $1 AND removed_at IS NULL RETURNING *', [id, me.id]);
    if (!r.rowCount) throw new HttpError(404, 'Açılış ekranı bulunamadı');
    await audit(db, me.id, 'intro.remove', { intro: id, before: plain(r.rows[0]) });
    forget();
    return { removed: true };
  },

  async 'GET /api/admin/intro-screens/stats'(req, url) {
    await admin(req);
    const days = int(Number(url.searchParams.get('days') ?? 30), 1, 90) ?? 30;
    const r = await db.query(
      `SELECT intro_id::text AS id, day::text AS day, views, clicks, skips FROM intro_stats WHERE day > ${TODAY} - $1::int ORDER BY day, intro_id`,
      [days],
    );
    return { days, rows: r.rows };
  },

  async 'GET /api/intro'(req) {
    await auth(req);
    return { intro: await cachedIntro() };
  },

  async 'POST /api/intro/seen'(req) {
    const me = await auth(req);
    const b = await readJson(req);
    const id = idOf(b.id);
    const column = Object.hasOwn(COLUMN, b.kind) ? COLUMN[b.kind] : null;
    if (!id || !column) throw new HttpError(400, 'Geçersiz istek');
    if (firstToday(b.kind, me.id, id)) {
      await db.query(
        `INSERT INTO intro_stats (intro_id, day, ${column}) SELECT s.id, ${TODAY}, 1 FROM intro_screens s WHERE s.id = $1 AND s.removed_at IS NULL
         ON CONFLICT (intro_id, day) DO UPDATE SET ${column} = intro_stats.${column} + 1`,
        [id],
      );
    }
    return { ok: true };
  },
};
