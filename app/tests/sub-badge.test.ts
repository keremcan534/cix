// The Abonelik's badge (components/vip/sub-badge): who has it is the server's word for someone else (their look's
// `sub`), the running Abonelik for me; it stands beside the levels and is cut from the level stones' own plate.
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { test } from 'node:test';

import { hasPerkLive, parseLiveLevels } from '@/lib/levels-live-core';
import { parseServerLook } from '@/lib/live/room-bus';
import { cardLookOf } from '@/lib/person-card';

const read = (p: string) => readFileSync(new URL(`../${p}`, import.meta.url), 'utf8');

test('başkasında: yalnız sunucu "abone" derse; bozuk ya da eski cevapta rozet yok', () => {
  const user = '11111111-1111-4111-8111-111111111111';
  const room = (look: object) => parseServerLook({ type: 'look', user, look })?.look.sub;
  assert.equal(room({ sub: true }), true);
  assert.equal(room({}), undefined);
  assert.equal(room({ sub: 'evet' }), undefined);
  assert.equal(cardLookOf({ sub: true })?.sub, true);
  assert.equal(cardLookOf({ sub: 1 })?.sub, undefined);
});

test('bende: abonelik sürerken; panel kapatırsa yok; VIP ve Rütbe vermez', () => {
  assert.equal(hasPerkLive(null, 'sub_badge', { sub: true }), true);
  assert.equal(hasPerkLive(null, 'sub_badge', { svipLevel: 9, nobleTier: 5 }), false);
  const off = parseLiveLevels({ sub: { plans: [{ productId: 'vip_30d', days: 30, label: '1 Ay', tl: 285, was: 1199 }], perks: [{ key: 'visitors', from: 1 }] } });
  assert.equal(hasPerkLive(off, 'sub_badge', { sub: true }), false);
});

test('seviyelerin yanında: profil, Ben ve odadaki kişi kartı; kalıbı seviye taşlarının yüksekliğinde', () => {
  assert.match(read('src/app/kullanici/[id].tsx'), /<LevelChips[\s\S]*?sub=\{subBadge\}/);
  assert.match(read('src/app/(tabs)/profil.tsx'), /<LevelChips[^>]*sub=\{hasPerkLive\(levels, 'sub_badge'/);
  assert.match(read('src/components/room/person-card.tsx'), /kind="charm"[\s\S]{0,120}subBadge && <SubBadge/);
  assert.match(read('src/components/vip/sub-badge.tsx'), /height \+ 2 \* STONE_BLEED/);
});
