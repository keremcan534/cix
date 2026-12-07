/// <reference types="node" />
// A profile's reads of the server (app/kullanici/[id].tsx). GET /api/user and GET /api/user/showcase each add up every
// gift the person ever received (server/api/profiles.mjs), and GET /api/rooms is the server's hot path, so: gifts sent
// from the profile one after another are read again once per PROFILE_GIFT_GAP_MS, not once per gift (lib/live/pace,
// tests/live-pace.test.ts); the room list once per opening, not after every gift or follow; the Vitrin when the profile
// opens and each time its tab opens, not when the tab closes. The screen doesn't load under Node: its wiring is read
// from the source.
import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { test } from 'node:test';
import assert from 'node:assert/strict';

const src = readFileSync(resolve(import.meta.dirname, '../src/app/kullanici/[id].tsx'), 'utf8');

/** The screen's useEffect whose body has `marker`: its body and its dependency list. */
function effectWith(marker: string) {
  const chunk = src.split('useEffect(').find((c) => c.includes(marker));
  assert.ok(chunk, `${marker} bir useEffect içinde`);
  const end = chunk.indexOf('\n  }, [');
  assert.ok(end > chunk.indexOf(marker), `${marker}: etkinin sonu`);
  const deps = chunk.slice(end).match(/^\n {2}\}, \[([^\]]*)\]\);/);
  assert.ok(deps, `${marker}: bağımlılık listesi`);
  return { body: chunk.slice(0, end), deps: deps[1].split(',').map((d) => d.trim()) };
}
/** The body of `const name = …` up to the next declaration at the component's level. */
function fnBody(name: string) {
  const at = src.indexOf(`const ${name} = `);
  assert.ok(at >= 0, name);
  const next = src.indexOf('\n  const ', at + 1);
  return src.slice(at, next < 0 ? undefined : next);
}

test('oda listesi profil açılınca bir kez okunur; hediye, takip ya da düzenleme okutmaz', () => {
  const rooms = effectWith('loadRooms()');
  assert.deepEqual(rooms.deps, ['serverId', 'isMe', 'id']);
  assert.ok(!rooms.body.includes('loadPublicProfile'), 'profilin yeniden okunmasından ayrı');
  assert.ok(!effectWith('loadPublicProfile(').body.includes('loadRooms'));
});

test('Vitrin profil ve sekmesi açılınca okunur, sekme kapanınca okunmaz', () => {
  const vitrin = effectWith('loadShowcase(');
  assert.ok(vitrin.deps.includes('vitrinOpens'), vitrin.deps.join());
  assert.ok(!vitrin.deps.includes('vitrinOpen') && !vitrin.deps.includes('tab'), 'sekmenin kapanması okutmaz');
  assert.match(fnBody('pickTab'), /if \(t === 'onur' && tab !== 'onur'\) setVitrinOpens\(\(n\) => n \+ 1\);/);
  assert.equal(src.match(/setVitrinOpens\(/g)?.length, 1, 'yalnız sekme açılınca');
});

test('profilden art arda giden hediyeler birleşik okunur', () => {
  const gift = fnBody('deliverGift');
  assert.match(gift, /if \(live\) readAfterGift\(\);/);
  assert.ok(!gift.includes('setReloads') && !gift.includes('reloadPair'), 'hediye başına okuma yok');
  assert.match(src, /const \[readAfterGift\] = useState\(\(\) => coalesce\(afterGift, PROFILE_GIFT_GAP_MS\)\);/);
  assert.match(fnBody('afterGift'), /setReloads\(\(n\) => n \+ 1\);\s+reloadPair\(\);/);
});
