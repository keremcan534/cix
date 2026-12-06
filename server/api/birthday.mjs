// Doğum günü (owners, 6 Dec 2026; docs/DOGUM_GUNU.md, birthday-rules.mjs): every few minutes, while Canlı ayarlar
// birthday_on is 1, everyone whose birthday is today on Türkiye's calendar (a 29 February on the 28th in other years)
// and who wasn't celebrated this year gets, in one transaction with their birthday_gifts row:
//   - a birthday frame and chat bubble in Çantam (entitlements, source 'event', origin "Doğum günü hediyesi"), the women's
//     design or the men's (a gender not given: the men's), from now until the next 00:00 in Türkiye, never sold;
//   - after the commit, SimilarClub Sistem's celebration (category 'birthday', the panel's title and text, {ad} their
//     name), which also rings the phone; an older APK shows it as a Similar Ekibi reward card.
// The rooms then show their arrival with "bugün doğum günü" (GET /api/looks and the look packet: `birthday: true`,
// from birthday_gifts.day). Once a year per person (the table's key), so a retry, a second server or a birth date
// support corrected later gives nothing twice. Nothing here moves money.
//
//   GET /api/admin/birthdays?day=YYYY-MM-DD  (admin) → { day, on, given: [{ publicNo, name, gender, at }], due }
import { HttpError, auth, db, env, tx } from './core.mjs';
import { BIRTHDAY_ORIGIN, birthdaysOn, fillName, itemsFor, trDay } from './birthday-rules.mjs';
import { live } from './live-settings.mjs';
import { systemNotice } from './system-notices.mjs';

const BATCH = 200;

/** Who of `ids` is celebrated today (while the feature is on): GET /api/looks and the room's look packet. */
export async function birthdaysOf(ids, q = db) {
  if (!ids.length || !live().birthdayOn) return new Set();
  const d = trDay();
  const r = await q.query('SELECT user_id FROM birthday_gifts WHERE user_id = ANY($1::uuid[]) AND year = $2 AND day = $3', [ids, d.year, d.iso]);
  return new Set(r.rows.map((x) => x.user_id));
}

/** One person's celebration: the row and the two items in one transaction. True when given now. */
async function giveOne(u, d) {
  const items = itemsFor(u.gender);
  const given = await tx(async (c) => {
    await c.query('SELECT 1 FROM users WHERE id = $1 FOR UPDATE', [u.id]);
    const mine = await c.query(
      `INSERT INTO birthday_gifts (user_id, year, day, gender) VALUES ($1, $2, $3, $4) ON CONFLICT DO NOTHING RETURNING 1`,
      [u.id, d.year, d.iso, u.gender === 'Kadın' || u.gender === 'Erkek' ? u.gender : null],
    );
    if (!mine.rowCount) return false;
    for (const [kind, sku] of [['frame', items.frame], ['bubble', items.bubble]]) {
      // Until the next 00:00 in Türkiye: "ertesi gün çantasından kaybolur". A server-made ref (':'), once.
      await c.query(
        `INSERT INTO entitlements (user_id, sku, kind, tier, price, starts_at, ends_at, source, ref, origin)
         VALUES ($1, $2, $3, NULL, 0, now(), $4, 'event', $5, $6) ON CONFLICT DO NOTHING`,
        [u.id, sku, kind, d.end, `birthday:${d.year}:${kind}`, BIRTHDAY_ORIGIN],
      );
    }
    return true;
  });
  if (!given) return false;
  const s = live();
  const name = String(u.name ?? '').trim() || 'dostum';
  await systemNotice({
    target: u.id,
    category: 'birthday',
    ref: `birthday:${d.year}`,
    title: fillName(s.birthdayTitle, name),
    body: fillName(s.birthdayBody, name),
    data: { kind: 'birthday', year: d.year, frame: items.frame, bubble: items.bubble, until: d.end.toISOString(), design: items === itemsFor('Kadın') ? 'kadin' : 'erkek' },
    link: '/canta',
  });
  return true;
}

/** Celebrates everyone due today and not yet celebrated this year. The number given. */
export async function giveBirthdays(now = new Date()) {
  if (!live().birthdayOn) return 0;
  const d = trDay(now);
  // The day must still be on when the transaction runs: an item that ends before it starts is refused by the table.
  if (d.end <= new Date()) return 0;
  const pairs = birthdaysOn(d);
  let given = 0;
  for (;;) {
    const r = await db.query(
      `SELECT u.id, u.name, u.gender FROM users u
        WHERE u.birth_date IS NOT NULL AND u.deleted_at IS NULL
          AND (${pairs.map((_, i) => `(extract(month FROM u.birth_date)::int = $${2 * i + 1} AND extract(day FROM u.birth_date)::int = $${2 * i + 2})`).join(' OR ')})
          AND NOT EXISTS (SELECT 1 FROM birthday_gifts b WHERE b.user_id = u.id AND b.year = $${2 * pairs.length + 1})
        ORDER BY u.id LIMIT ${BATCH}`,
      [...pairs.flat(), d.year],
    );
    let round = 0;
    for (const u of r.rows) {
      try {
        if (await giveOne(u, d)) round += 1;
      } catch (e) {
        console.error('birthday', String(e?.message ?? e).slice(0, 200));
      }
    }
    given += round;
    // Fewer than a batch: everyone is done; nobody given in a full batch: the rest failed, try again next round.
    if (r.rows.length < BATCH || round === 0) break;
  }
  return given;
}

let timer = null;
export function startBirthdays() {
  if (timer) return;
  let busy = false;
  const run = async () => {
    if (busy) return;
    busy = true;
    try {
      await giveBirthdays();
    } catch (e) {
      console.error('birthday sweep', e.message);
    } finally {
      busy = false;
    }
  };
  const every = Number(env.BIRTHDAY_SWEEP_MS);
  timer = setInterval(run, Number.isFinite(every) && every >= 100 ? every : 5 * 60_000);
  timer.unref();
  // Soon after a start too: a deploy right after midnight shouldn't wait a whole round.
  setTimeout(run, 5_000).unref();
}
export function stopBirthdays() {
  clearInterval(timer);
  timer = null;
}

export const birthdayRoutes = {
  /** Who was celebrated on a day (today by default), and how many are due today and not celebrated yet (panel). */
  async 'GET /api/admin/birthdays'(req, url) {
    const me = await auth(req);
    if (me.role !== 'admin') throw new HttpError(403, 'Yalnız yönetici');
    const now = trDay();
    const asked = url.searchParams.get('day');
    if (asked !== null && !/^\d{4}-\d{2}-\d{2}$/.test(asked)) throw new HttpError(400, 'Gün YYYY-AA-GG olmalı');
    const day = asked ?? now.iso;
    const r = await db.query(
      `SELECT u.public_no, u.name, b.gender, b.at FROM birthday_gifts b JOIN users u ON u.id = b.user_id
        WHERE b.day = $1 ORDER BY b.at DESC LIMIT 500`,
      [day],
    );
    const pairs = birthdaysOn(now);
    const due = await db.query(
      `SELECT count(*)::int AS n FROM users u
        WHERE u.birth_date IS NOT NULL AND u.deleted_at IS NULL
          AND (${pairs.map((_, i) => `(extract(month FROM u.birth_date)::int = $${2 * i + 1} AND extract(day FROM u.birth_date)::int = $${2 * i + 2})`).join(' OR ')})
          AND NOT EXISTS (SELECT 1 FROM birthday_gifts b WHERE b.user_id = u.id AND b.year = $${2 * pairs.length + 1})`,
      [...pairs.flat(), now.year],
    );
    return {
      day,
      on: !!live().birthdayOn,
      given: r.rows.map((x) => ({ publicNo: x.public_no === null ? null : String(x.public_no), name: x.name, gender: x.gender, at: x.at })),
      due: due.rows[0].n,
    };
  },
};
