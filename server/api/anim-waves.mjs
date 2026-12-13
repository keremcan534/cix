// Hareketli halkalar (owners, 13 Dec 2026: "bunlar gibi istiyorum … 30 tasarım … 2000 jetondan mağazaya güzel isimler
// vererek ekle"): 30 voice waves in the style Hareketli halka (shop-items.mjs WAVE_STYLES anim), each an animated WebP
// of a glowing ring (Codex's key art, moved with WebGL: the work folder's motor/, not in this repo) that the app turns
// and grows with the voice.
//
// The files are in anim-waves/ with manifest.json (each one's file, name, plain ring colour and turns a minute, in the
// shelf's order). At start (addAnimWaves) every one not added yet is stored like an upload (the storage, under a fixed
// owner that is no account) and added as the team's own wave (as if in Yönetim › Mağaza: the panel changes or deletes
// it), on the shelf, 2000 coins, for good, no VIP level, at the top of the wave shelf in the manifest's order, with its
// `shop.create` in audit_events. shop_seeds (141) records each one (anim-wave:<file>), so it is added once even after
// staff delete or rename it; a name already taken is skipped. Without the storage (a test server without S3) nothing is
// added and the next start tries again; ANIM_WAVES=0 turns it off (the tests, but test/anim-waves.test.mjs).
//
// Older APKs read no such style: they leave these out of their shop and draw the plain ring on whoever wears one.
import crypto from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';

import { db, env, tx } from './core.mjs';
import { storageOn, writeStored } from './media.mjs';
import { firstSortOf, refreshShopItems, waveLook } from './shop-items.mjs';

export const ANIM_WAVES_DIR = path.join(import.meta.dirname, 'anim-waves');
export const ANIM_WAVE_PRICE = 2000;
/** The storage folder's owner part (kind/<owner>/<name>): no account's id. */
const OWNER = '00000000-0000-4000-8000-0000000000a2';
const WHY = 'Sahiplerin isteği (13 Aralık 2026): 30 hareketli ses dalgası, 2000 jeton';

/** The manifest: [{ file, name, color, spin }] in the shelf's order. */
export const animWaves = () => JSON.parse(fs.readFileSync(path.join(ANIM_WAVES_DIR, 'manifest.json'), 'utf8'));
const seedKey = (file) => `anim-wave:${path.basename(file, '.webp')}`;
const sha = (buf) => crypto.createHash('sha256').update(buf).digest('hex').slice(0, 8);
const lower = (s) => s.toLocaleLowerCase('tr');

/** Adds one wave (its item and its shop_seeds row together); false when it was added before or its name is taken. */
async function addOne(w, sort) {
  const buf = fs.readFileSync(path.join(ANIM_WAVES_DIR, w.file));
  // Its content's hash in its name: a rerun writes the same key.
  const url = await writeStored(`shopframe/${OWNER}/wave-${path.basename(w.file, '.webp')}-${sha(buf)}.webp`, buf, 'image/webp');
  const look = waveLook({ style: 'anim', colors: [w.color], spin: w.spin });
  return tx(async (c) => {
    const mine = await c.query('INSERT INTO shop_seeds (key) VALUES ($1) ON CONFLICT DO NOTHING RETURNING key', [seedKey(w.file)]);
    if (!mine.rowCount) return false;
    const id = `sw${(await c.query("SELECT nextval('shop_item_no') AS n")).rows[0].n}`;
    const r = await c.query(
      `INSERT INTO shop_items (id, kind, name, price, days, min_vip, enabled, sort, look, art_url, art_px)
       VALUES ($1, 'wave', $2, $3, 0, 0, true, $4, $5, $6, $7)
       ON CONFLICT (kind, lower(name)) WHERE NOT builtin AND deleted_at IS NULL DO NOTHING RETURNING *`,
      [id, w.name, ANIM_WAVE_PRICE, sort, JSON.stringify(look), url, webpWidth(buf)],
    );
    if (!r.rowCount) {
      console.error('anim waves', `${w.name}: bu adda bir dalga var, eklenmedi`);
      return false;
    }
    await c.query('UPDATE shop_seeds SET items = $2 WHERE key = $1', [seedKey(w.file), [id]]);
    await c.query("INSERT INTO audit_events (actor, action, target, detail) VALUES (NULL, 'shop.create', NULL, $1)", [
      JSON.stringify({ item: id, why: WHY, before: null, after: { id, kind: 'wave', name: w.name, price: ANIM_WAVE_PRICE, look, art_url: url } }),
    ]);
    return true;
  });
}

/** An animated WebP's width (its VP8X header: canvas width - 1, 24 bits at byte 24). */
export function webpWidth(buf) {
  if (buf.toString('latin1', 12, 16) !== 'VP8X') return null;
  return (buf[24] | (buf[25] << 8) | (buf[26] << 16)) + 1;
}

let running = null;
/**
 * Adds every wave not added yet. Answers { added, skipped }: `skipped` when there is no storage or it is turned off. One
 * that fails (the storage down) is logged and tried again at the next start.
 */
export function addAnimWaves() {
  running ??= (async () => {
    if (env.ANIM_WAVES === '0' || !storageOn()) return { added: 0, skipped: true };
    const done = new Set((await db.query("SELECT key FROM shop_seeds WHERE key LIKE 'anim-wave:%'")).rows.map((r) => r.key));
    const todo = animWaves().filter((w) => !done.has(seedKey(w.file)));
    if (!todo.length) return { added: 0, skipped: false };
    await refreshShopItems();
    // At the top of the wave shelf, in the manifest's order.
    const top = firstSortOf('wave') + 1 - todo.length;
    const taken = new Set();
    let added = 0;
    for (const [i, w] of todo.entries()) {
      if (taken.has(lower(w.name))) continue;
      try {
        if (await addOne(w, top + i)) added++;
        taken.add(lower(w.name));
      } catch (e) {
        console.error('anim waves', w.file, String(e?.message ?? e).slice(0, 200));
      }
    }
    if (added) {
      await refreshShopItems();
      console.log(`anim waves: ${added} added`);
    }
    return { added, skipped: false };
  })().finally(() => {
    running = null;
  });
  return running;
}
