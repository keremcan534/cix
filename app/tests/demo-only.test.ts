/// <reference types="node" />
// Demo data never shown as real in a live build (lib/demo-only): the fan club card and its phone-only points, my own
// bonds before sign-in (no sample Elif, Mert, Defne), a sample person's profile link, and purchases taken on the phone
// before sign-in has read the server's balance. The screens and the store use these helpers (checked by their source).
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { test } from 'node:test';

import { PURCHASE_WAIT, bondsSource, fanClubOn, profileMissing, purchaseWait } from '@/lib/demo-only';

const read = (f: string) => readFileSync(resolve(import.meta.dirname, '../src', f), 'utf8');
const REAL = '0b7f3fe2-827c-4865-aa58-d6160d65f42d';

test('hayran kulübü yalnız demoda', () => {
  assert.equal(fanClubOn(true), false);
  assert.equal(fanClubOn(false), true);
});

test('canlıda kendi bağlarım giriş bitene kadar boş; örnek bağlar asla', () => {
  assert.equal(bondsSource(true, 'me', null, false), 'waiting', 'çevrimdışı, sunucu kimliği yok');
  assert.equal(bondsSource(true, 'me', REAL, false), 'server');
  assert.equal(bondsSource(true, REAL, null, true), 'server', 'gerçek kişi');
  assert.equal(bondsSource(true, 'u1', REAL, false), 'demo', 'örnek kişi örnek kalır');
  assert.equal(bondsSource(false, 'me', null, false), 'demo');
  assert.equal(bondsSource(false, 'me', REAL, false), 'demo');
});

test('canlıda sunucuda olmayan profil: bulunamadı', () => {
  assert.equal(profileMissing(true, 'u1', false), true);
  assert.equal(profileMissing(true, 'bozuk', false), true);
  assert.equal(profileMissing(true, REAL, true), false);
  assert.equal(profileMissing(true, 'me', false), false, 'kendi profilim her zaman açılır');
  assert.equal(profileMissing(false, 'u1', false), false, 'demo örnek kişiyi gösterir');
});

test('canlıda bakiye okunmadan telefonda satın alma yok', () => {
  assert.equal(purchaseWait(true, false), PURCHASE_WAIT);
  assert.equal(purchaseWait(true, true), null);
  assert.equal(purchaseWait(false, false), null, 'demo bekletmez');
  assert.match(PURCHASE_WAIT, /yeniden dene/);
});

test('ekranlar ve mağaza bu kararları kullanır', () => {
  const profile = read('app/kullanici/[id].tsx');
  assert.match(profile, /\{fanClubOn\(live\) && <FanClubCard /);
  assert.match(profile, /if \(profileMissing\(liveMode\(\), id, isServerId\(id\)\)\) return <ProfileMissing \/>;/);
  assert.match(profile, /giftsSent=\{live \? null : stats\.giftsSent\}/);
  const bonds = read('components/bonds.tsx');
  assert.match(bonds, /bondsSource\(liveMode\(\), userId, toServer\('me'\), isServerId\(userId\)\)/);
  assert.ok(bonds.indexOf("source === 'waiting'") < bonds.indexOf('demoBondsOf(userId, now)'), 'bekleme örnek bağlardan önce döner');
  const store = read('store.tsx');
  const fan = store.indexOf('addFanPoints: (hostId, pts, text) => {');
  assert.match(store.slice(fan, fan + 120), /if \(!fanClubOn\(liveMode\(\)\)\) return;/);
  assert.match(store, /if \(coinsRef\.current < n \|\| purchaseBlock\(\)\) return false;/);
  for (const fn of ['buyCosmetic: (id, days) => {', 'buyEmojiPack: (id) => {', 'buyNoble: (tier, days, taken) => {', 'buyMicFx: (animationId) => {']) {
    const at = store.indexOf(fn);
    assert.ok(at > 0, fn);
    const body = store.slice(at, store.indexOf('spend(', at));
    assert.match(body, /purchaseBlock\(\)/, `${fn} satın almadan önce bekler`);
    // Mağaza switched off: the server refuses the buy (features.mjs 'shop'), so nothing is taken here first.
    assert.match(body, /shopBlock\(\) \?\? purchaseBlock\(\)/, `${fn} Mağaza kapalıyken başlamaz`);
  }
  assert.match(store, /const shopBlock = \(\) => \(liveMode\(\) && featureOff\('shop'\) \? offMessage\('shop'\) : null\);/);
  assert.match(read('app/ajans/basvuru.tsx'), /if \(liveMode\(\)\) return <Redirect href="\/ajans\?basvuru=1" \/>;/);
});
