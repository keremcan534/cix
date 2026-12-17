// Rütbe mikrofon efektleri (owners, 17 Dec 2026: "rütbe sistemimize özel 5 farklı tasarım … her seviye kendine özgü";
// then "Evet, bağla"): five moving voice waves made like the 30 Hareketli halkalar (anim-waves.mjs), one for each
// Rütbe tier in its colours and motifs (Şövalye Yemini … Dük Görkemi). They are the tiers' own: not sold.
//
// At start (addRankWaves) each one not added yet is stored like an upload and added as the team's own wave, off the
// shelf (shop-items.mjs sends a phone an item off the shelf that a tier wears), and linked to its tier of "Rütbeye özel
// mikrofon efekti" (rank_items) where staff linked nothing to that tier yet, audited as ranks.item. shop_seeds records
// each (rank-wave:<file>), so it is done once: what staff change later in Mağaza or in Kademe eşyaları stays. Without
// the storage nothing is added and the next start tries again; RANK_WAVES=0 turns it off (the tests, but
// test/rank-waves.test.mjs).
//
// A tier wears it in the wave slot (rank-privileges.mjs rankItemsOf) where the person wears no wave or mic effect of
// their own. An app without moving waves draws its plain ring.
import crypto from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';

import { db, env, tx } from './core.mjs';
import { storageOn, writeStored } from './media.mjs';
import { webpWidth } from './anim-waves.mjs';
import { refreshShopItems, waveLook } from './shop-items.mjs';

export const RANK_WAVES_DIR = path.join(import.meta.dirname, 'rank-waves');
/** Its price in Mağaza if staff ever put one on the shelf (as the 30). */
const PRICE = 2000;
const OWNER = '00000000-0000-4000-8000-0000000000a3';
const WHY = 'Sahiplerin isteği (17 Aralık 2026): rütbeye özel 5 mikrofon efekti, her kademeye kendi';
const KEY = 'RANK_MIC_EFFECT';

/** The manifest: [{ file, tier, name, color, spin }], Şövalye to Dük. */
export const rankWaves = () => JSON.parse(fs.readFileSync(path.join(RANK_WAVES_DIR, 'manifest.json'), 'utf8'));
const seedKey = (file) => `rank-wave:${path.basename(file, '.webp')}`;
const sha = (buf) => crypto.createHash('sha256').update(buf).digest('hex').slice(0, 8);

async function addOne(w) {
  const buf = fs.readFileSync(path.join(RANK_WAVES_DIR, w.file));
  const url = await writeStored(`shopframe/${OWNER}/wave-${path.basename(w.file, '.webp')}-${sha(buf)}.webp`, buf, 'image/webp');
  const look = waveLook({ style: 'anim', colors: [w.color], spin: w.spin });
  return tx(async (c) => {
    const mine = await c.query('INSERT INTO shop_seeds (key) VALUES ($1) ON CONFLICT DO NOTHING RETURNING key', [seedKey(w.file)]);
    if (!mine.rowCount) return false;
    const id = `sw${(await c.query("SELECT nextval('shop_item_no') AS n")).rows[0].n}`;
    const sort = (await c.query("SELECT coalesce(max(sort), 0) + 1 AS s FROM shop_items WHERE kind = 'wave'")).rows[0].s;
    const r = await c.query(
      `INSERT INTO shop_items (id, kind, name, price, days, min_vip, enabled, sort, look, art_url, art_px)
       VALUES ($1, 'wave', $2, $3, 0, 0, false, $4, $5, $6, $7)
       ON CONFLICT (kind, lower(name)) WHERE NOT builtin AND deleted_at IS NULL DO NOTHING RETURNING *`,
      [id, w.name, PRICE, sort, JSON.stringify(look), url, webpWidth(buf)],
    );
    if (!r.rowCount) {
      console.error('rank waves', `${w.name}: bu adda bir dalga var, eklenmedi`);
      return false;
    }
    await c.query('UPDATE shop_seeds SET items = $2 WHERE key = $1', [seedKey(w.file), [id]]);
    await c.query("INSERT INTO audit_events (actor, action, target, detail) VALUES (NULL, 'shop.create', NULL, $1)", [
      JSON.stringify({ item: id, why: WHY, before: null, after: { id, kind: 'wave', name: w.name, price: PRICE, enabled: false, look, art_url: url } }),
    ]);
    // Its tier, where staff linked nothing yet.
    const linked = await c.query('INSERT INTO rank_items (privilege, tier, sku) VALUES ($1, $2, $3) ON CONFLICT (privilege, tier) DO NOTHING RETURNING sku', [KEY, w.tier, id]);
    if (linked.rowCount)
      await c.query("INSERT INTO audit_events (actor, action, target, detail) VALUES (NULL, 'ranks.item', NULL, $1)", [
        JSON.stringify({ key: KEY, tier: w.tier, before: null, after: id, why: WHY }),
      ]);
    return true;
  });
}

let running = null;
/** Adds and links every one not added yet: { added, skipped }. */
export function addRankWaves() {
  running ??= (async () => {
    if (env.RANK_WAVES === '0' || !storageOn()) return { added: 0, skipped: true };
    const done = new Set((await db.query("SELECT key FROM shop_seeds WHERE key LIKE 'rank-wave:%'")).rows.map((r) => r.key));
    const todo = rankWaves().filter((w) => !done.has(seedKey(w.file)));
    if (!todo.length) return { added: 0, skipped: false };
    let added = 0;
    for (const w of todo) {
      try {
        if (await addOne(w)) added++;
      } catch (e) {
        console.error('rank waves', w.file, String(e?.message ?? e).slice(0, 200));
      }
    }
    if (added) {
      await refreshShopItems();
      const { refreshRankItems } = await import('./rank-privileges.mjs');
      await refreshRankItems();
      console.log(`rank waves: ${added} added`);
    }
    return { added, skipped: false };
  })().finally(() => {
    running = null;
  });
  return running;
}
