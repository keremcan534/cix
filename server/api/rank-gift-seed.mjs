// Rütbe Hediyeleri (the owners' Rütbe şartnamesi §15; docs/HEDIYE_YONETIMI.md › Rütbe rafı): the team's ten gifts, two
// per tier, the Dük's two its own catalog (RANK_EXCLUSIVE_GIFT_CATALOG). Their pictures are kept with this server
// (art/rank-gifts, drawn by tools/rank-art.py; art.mjs sends them at /api/fx/art/…), so nothing is uploaded to the
// storage.
//
// At start (addRankGifts) they are added once as an admin's gifts ('a' + custom_gift_ids, as if in Yönetim › Hediyeler:
// the panel changes, prices or deletes them), each with its `gift.create` in audit_events. They come OFF the shelves
// (enabled = false): the prices below are only a proposal until the owners approve them, and staff put each one on the
// shelf. While none is on the shelf the Rütbe page keeps the right "Yakında" (custom-gifts.mjs hasRankGifts).
// shop_seeds (141) records it (rank-gifts:1), so they are added once even after staff delete or rename them; a name
// staff already gave a gift of their own is skipped (names are unique; that gift can be added by hand). RANK_GIFTS=0
// turns it off (the tests, but test/rank-gift-seed.test.mjs).
//
// Older APKs never list a Rütbe gift (their catalog parser has no 'rank' shelf), on or off.
import { env, tx } from './core.mjs';
import { refreshCustomGifts } from './custom-gifts.mjs';

/** [name, emoji, proposed price (coins), tier, picture]: the owners approve the prices. */
export const RANK_GIFT_SEED = Object.freeze([
  ['Altın Gül', '🌹', 99, 1, 'altin-gul'],
  ['Şövalye Kalkanı', '🛡️', 499, 1, 'sovalye-kalkani'],
  ['Gümüş Kılıç', '🗡️', 999, 2, 'gumus-kilic'],
  ['Vikont Mührü', '📜', 1999, 2, 'vikont-muhuru'],
  ['Yıldız Asası', '🪄', 4999, 3, 'yildiz-asasi'],
  ['Saray Feneri', '🏮', 9999, 3, 'saray-feneri'],
  ['Markiz Yelpazesi', '🪭', 19999, 4, 'markiz-yelpazesi'],
  ['Kristal Kale', '🏰', 49999, 4, 'kristal-kale'],
  ['Dük Tacı', '👑', 99999, 5, 'duk-taci'],
  ['Similar Hanedanı', '⚜️', 299999, 5, 'similar-hanedani'],
]);
const KEY = 'rank-gifts:1';
const WHY = 'Rütbe hediyeleri (ekip, 16 Aralık 2026): kapalı, önerilen fiyatla; sahipler onaylayınca panelden açılır';

let running = null;
/** Adds them unless done before (or turned off). Answers { added, skipped }. */
export function addRankGifts() {
  running ??= (async () => {
    if (env.RANK_GIFTS === '0') return { added: 0, skipped: true };
    const ids = await tx(async (c) => {
      const mine = await c.query('INSERT INTO shop_seeds (key) VALUES ($1) ON CONFLICT DO NOTHING RETURNING key', [KEY]);
      if (!mine.rowCount) return null;
      const out = [];
      for (const [i, [name, emoji, price, tier, art]] of RANK_GIFT_SEED.entries()) {
        const taken = await c.query('SELECT 1 FROM custom_gifts WHERE lower(name) = lower($1) AND deleted_at IS NULL', [name]);
        if (taken.rowCount) {
          console.error('rank gifts', `${name}: bu adda bir hediye var, eklenmedi`);
          continue;
        }
        const id = `a${(await c.query("SELECT nextval('custom_gift_ids') AS n")).rows[0].n}`;
        const icon = `/api/fx/art/rank-gifts/${art}.webp`;
        await c.query(
          `INSERT INTO custom_gifts (id, name, emoji, price, cat, min_svip, min_rank, sort, enabled, icon_url)
           VALUES ($1, $2, $3, $4, 'rank', 0, $5, $6, false, $7)`,
          [id, name, emoji, price, tier, i + 1, icon],
        );
        await c.query("INSERT INTO audit_events (actor, action, target, detail) VALUES (NULL, 'gift.create', NULL, $1)", [
          JSON.stringify({ gift: id, why: WHY, before: null, after: { id, name, emoji, price, cat: 'rank', minRank: tier, enabled: false, icon } }),
        ]);
        out.push(id);
      }
      await c.query('UPDATE shop_seeds SET items = $2 WHERE key = $1', [KEY, out]);
      return out;
    });
    if (!ids) return { added: 0, skipped: false };
    await refreshCustomGifts();
    console.log(`rank gifts: ${ids.length} added (off)`);
    return { added: ids.length, skipped: false };
  })().finally(() => {
    running = null;
  });
  return running;
}
