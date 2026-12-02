import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { test } from 'node:test';

import { STICKER_PACKS } from '@/data/catalog';
import { isStage, STAGE_MS, stageStay } from '@/lib/stage-emoji';

const at = (f: string) => resolve(import.meta.dirname, '..', f);
const pack = STICKER_PACKS.find((p) => p.id === 'sahne')!;

test('Sahne: ücretsiz, yalnız odada; her animasyonun dosyası, süresi ve durağan resmi var', () => {
  assert.ok(pack.roomOnly && !pack.price && !pack.minVip);
  assert.deepEqual(pack.stickers.map((s) => s.id).sort(), Object.keys(STAGE_MS).sort());
  const art = readFileSync(at('src/components/ReactionArt.tsx'), 'utf8');
  for (const { id } of pack.stickers) {
    assert.ok(art.includes(`'${id}': () => require('../../assets/reactions/sahne/${id}.json'),`), id);
    assert.ok(art.includes(`'${id}': require('../../assets/reactions/sahne/${id}.webp'),`), id);
    const a = JSON.parse(readFileSync(at(`assets/reactions/sahne/${id}.json`), 'utf8'));
    assert.equal(Math.round(((a.op - a.ip) / a.fr) * 1000), STAGE_MS[id], id);
    for (const x of a.assets) assert.match(x.p, /^data:image\/(png|webp);base64,/, id);
  }
});

test('Sahne: sonuna kadar kalır; başka çıkartmanın süresi değişmez', () => {
  for (const id of Object.keys(STAGE_MS)) assert.ok(stageStay(id)! > STAGE_MS[id]);
  assert.equal(stageStay('duygu-kahkaha'), undefined);
  assert.equal(stageStay(null), undefined);
  assert.ok(!isStage('constructor'));
});

test('Sahne: odada yalnız mikrofondan gönderilir', () => {
  const room = readFileSync(at('src/components/room/live-room.tsx'), 'utf8');
  assert.match(room, /if \(isStage\(stickerIdOf\(e\)\)\) \{\s+if \(!amSeated\) return showAlert\('Önce mikrofona otur'/);
});
