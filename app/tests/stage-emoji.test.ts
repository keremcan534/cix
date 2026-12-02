import assert from 'node:assert/strict';
import { existsSync, readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { test } from 'node:test';

import { STICKER_PACKS } from '@/data/catalog';
import { parseLiveEmoji } from '@/lib/emoji-live-core';
import { DUETS, STORY_IDS, isStage, parseDuet, STAGE_MS, stageStay } from '@/lib/stage-emoji';

const at = (f: string) => resolve(import.meta.dirname, '..', f);
const pack = STICKER_PACKS.find((p) => p.id === 'sahne')!;

test('Sahne: ücretsiz, yalnız odada; her animasyonun dosyası, süresi ve durağan resmi var', () => {
  assert.ok(pack.roomOnly && !pack.price && !pack.minVip);
  assert.deepEqual(pack.stickers.map((s) => s.id).sort(), Object.keys(STAGE_MS).sort());
  const art = readFileSync(at('src/components/ReactionArt.tsx'), 'utf8');
  for (const { id } of pack.stickers) {
    assert.ok(art.includes(`'${id}': require('../../assets/reactions/sahne/${id}.webp'),`), id);
    if (STORY_IDS.has(id)) continue;
    if (art.includes(`'${id}': { sheet: require('../../assets/reactions/sahne/${id}-pozlar.webp') },`)) {
      assert.equal(STAGE_MS[id], 8_000, id);
      assert.ok(!existsSync(at(`assets/reactions/sahne/${id}.json`)), `${id}: eski dosyası kalmadı`);
      continue;
    }
    assert.ok(art.includes(`'${id}': () => require('../../assets/reactions/sahne/${id}.json'),`), id);
    const a = JSON.parse(readFileSync(at(`assets/reactions/sahne/${id}.json`), 'utf8'));
    assert.equal(Math.round(((a.op - a.ip) / a.fr) * 1000), STAGE_MS[id], id);
    for (const x of a.assets) assert.match(x.p, /^data:image\/(png|webp);base64,/, id);
  }
});

test('Sahne: sonuna kadar kalır; başka çıkartmanın süresi değişmez', () => {
  for (const id of Object.keys(STAGE_MS)) assert.ok(stageStay(id)! > STAGE_MS[id]);
  assert.ok(stageStay('es7', 2_000) > 2_000 && stageStay('es7', 2_000) < 4_000, 'panelden eklenen kendi süresi kadar');
  assert.ok(!isStage('constructor'));
});

test('Sahne: odada yalnız mikrofondan gönderilir', () => {
  const room = readFileSync(at('src/components/room/live-room.tsx'), 'utf8');
  assert.match(room, /if \(isStageSticker\(stickerIdOf\(e\)\)\) \{\s+if \(!amSeated\) return showAlert\('Önce mikrofona otur'/);
});

test('Sahne dueti: evrelerin dosyaları ve süreleri; bozuk sinyal alınmaz', () => {
  for (const d of DUETS) {
    assert.ok(isStage(d.id) && d.ask);
    if (STORY_IDS.has(d.id)) continue;
    for (const [id, ms] of [[d.reply, d.replyMs], [d.success, d.successMs], [d.success2, d.successMs], [d.alone, d.aloneMs]] as const) {
      const a = JSON.parse(readFileSync(at(`assets/reactions/sahne/${id}.json`), 'utf8'));
      assert.equal(Math.round(((a.op - a.ip) / a.fr) * 1000), ms, id);
    }
  }
  assert.deepEqual(parseDuet({ s: 'start', n: 'abcd1', d: 'sahne-cak-beslik' }), { s: 'start', n: 'abcd1', d: 'sahne-cak-beslik' });
  assert.deepEqual(parseDuet({ s: 'done', n: 'abcd1', w: 'u-1' }), { s: 'done', n: 'abcd1', w: 'u-1' });
  for (const bad of [{}, { s: 'start', n: 'abcd1', d: 'yok' }, { s: 'start', n: '', d: 'sahne-cak-beslik' }, { s: 'done', n: 'abcd1' }, { s: 'x', n: 'abcd1' }, { s: 'reply', n: 5 }]) assert.equal(parseDuet(bad), null);
});

test('Sahne: dönüş kareleri dizi (tek sayı bazı oynatıcılarda yan yatırıyor)', () => {
  for (const id of Object.keys(STAGE_MS)) {
    if (!existsSync(at(`assets/reactions/sahne/${id}.json`))) continue;
    const a = JSON.parse(readFileSync(at(`assets/reactions/sahne/${id}.json`), 'utf8'));
    for (const l of a.layers) if (l.ks.r?.a) for (const k of l.ks.r.k) assert.ok(Array.isArray(k.s), id);
  }
});

test('Sahne: kaldırılan animasyon yeni uygulamada yok, sunucu saysa da gösterilmez', () => {
  const gone = { id: 'sahne-patron-aura', name: 'Patron Aura', emoji: '👑', off: true };
  assert.ok(!pack.stickers.some((s) => s.id === gone.id) && !isStage(gone.id));
  const read = parseLiveEmoji({ packs: [{ id: 'sahne', name: 'Sahne', price: 0, stickers: [...pack.stickers, gone] }], gone: [] });
  assert.deepEqual(read!.packs.find((p) => p.id === 'sahne')!.stickers.map((s) => s.id), pack.stickers.map((s) => s.id));
});
