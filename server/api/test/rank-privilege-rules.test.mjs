// Rütbe ayrıcalıkları, the rules alone (rank-privilege-rules.mjs; docs/RUTBE_MOTORU.md): the owners' starting matrix
// (§4), what the panel may save, how someone's state reads (§6, §36) and the merge rules with VIP (§37). No database.
import { describe, test } from 'node:test';
import assert from 'node:assert/strict';

import {
  BUILT, CATEGORIES, DEFAULT_DOC, MERGES, PRIVILEGE, PRIVILEGES, QUOTA_TYPES, STATUSES, TIERS, linkedRule, mergeQuota, minTierOf, privilegeState, validateDoc,
} from '../rank-privilege-rules.mjs';

const KEYS = [
  'RANK_BADGE', 'RANK_AVATAR_FRAME', 'RANK_ENTRY_EFFECT', 'RANK_USERNAME_STYLE', 'RANK_MEMBER_LIST', 'RANK_PROFILE_CARD', 'RANK_MIC_EFFECT',
  'RANK_PREMIUM_EMOJI', 'RANK_EXCLUSIVE_GIFT', 'RANK_CHAT_BUBBLE', 'RANK_ANIMATED_AVATAR', 'RANK_CHAT_THEME', 'RANK_PROFILE_BACKGROUND',
  'RANK_VISITOR_HISTORY', 'RANK_PROFILE_ANIMATION', 'RANK_DYNAMIC_ROOM_COVER', 'RANK_ROOM_WELCOME_MESSAGE', 'RANK_ROOM_TRANSLATION',
  'RANK_FAMILY_TRANSLATION', 'RANK_CUSTOM_ROOM_BACKGROUND', 'RANK_ROOM_ENTRY_MUSIC', 'RANK_FAMILY_EMBLEM', 'RANK_CUSTOM_ENTRY_EFFECT',
  'RANK_EXCLUSIVE_GIFT_CATALOG', 'RANK_PRIVILEGE_SETTINGS',
];
const rule = (key) => DEFAULT_DOC.privileges[key];
const quotas = (key) => rule(key).tiers.map((t) => (t.on ? t.quota : 0));
const opens = (key) => (PRIVILEGE.get(key).linked ? linkedRule(PRIVILEGE.get(key), 1) : rule(key)).tiers.map((t) => t.on);
const active = (tier) => ({ tier, status: 'active' });
const built = (key) => ({ ...PRIVILEGE.get(key), status: 'ready' });

describe('Rütbe ayrıcalıkları: başlangıç matrisi (şartname §4)', () => {
  test('şartnamenin 25 ayrıcalığı, her biri bir grupta, bilinen kota ve birleştirme türüyle', () => {
    assert.deepEqual(PRIVILEGES.map((p) => p.key).sort(), [...KEYS].sort());
    assert.equal(TIERS, 5);
    const cats = new Set(CATEGORIES.map((c) => c.key));
    for (const p of PRIVILEGES) {
      assert.ok(cats.has(p.category), p.key);
      assert.ok(Object.hasOwn(QUOTA_TYPES, p.quotaType), p.key);
      assert.ok(Object.hasOwn(MERGES, p.merge), p.key);
      assert.ok(Object.hasOwn(STATUSES, p.status), p.key);
      assert.match(p.route, /^rank\.[a-z_]+$/, `${p.key}: uygulamadaki sabit ekran anahtarı, adres değil`);
      assert.equal(p.defaults.length, TIERS, p.key);
    }
  });

  test('kademe başına açılanlar şartnamedeki gibi', () => {
    const from = (n) => [1, 2, 3, 4, 5].map((t) => t >= n);
    for (const k of ['RANK_BADGE', 'RANK_AVATAR_FRAME', 'RANK_ENTRY_EFFECT', 'RANK_USERNAME_STYLE', 'RANK_MEMBER_LIST', 'RANK_PROFILE_CARD', 'RANK_MIC_EFFECT', 'RANK_EXCLUSIVE_GIFT', 'RANK_PRIVILEGE_SETTINGS']) assert.deepEqual(opens(k), from(1), k);
    for (const k of ['RANK_CHAT_BUBBLE', 'RANK_ANIMATED_AVATAR', 'RANK_CHAT_THEME', 'RANK_PROFILE_BACKGROUND', 'RANK_VISITOR_HISTORY']) assert.deepEqual(opens(k), from(2), k);
    for (const k of ['RANK_PROFILE_ANIMATION', 'RANK_ROOM_WELCOME_MESSAGE', 'RANK_DYNAMIC_ROOM_COVER', 'RANK_ROOM_TRANSLATION', 'RANK_FAMILY_TRANSLATION']) assert.deepEqual(opens(k), from(3), k);
    for (const k of ['RANK_CUSTOM_ROOM_BACKGROUND', 'RANK_ROOM_ENTRY_MUSIC', 'RANK_FAMILY_EMBLEM']) assert.deepEqual(opens(k), from(4), k);
    for (const k of ['RANK_CUSTOM_ENTRY_EFFECT', 'RANK_EXCLUSIVE_GIFT_CATALOG']) assert.deepEqual(opens(k), from(5), k);
  });

  test('kotalar: emoji 3/6/10/15/tümü, ziyaretçi 3/7/15/30 gün, kapak 1/3/5, arka plan 1/3, çeviri 50/150/500', () => {
    assert.deepEqual(rule('RANK_PREMIUM_EMOJI').tiers.map((t) => t.quota), [3, 6, 10, 15, null]);
    assert.deepEqual(quotas('RANK_VISITOR_HISTORY'), [0, 3, 7, 15, 30]);
    assert.deepEqual(quotas('RANK_DYNAMIC_ROOM_COVER'), [0, 0, 1, 3, 5]);
    assert.deepEqual(quotas('RANK_CUSTOM_ROOM_BACKGROUND'), [0, 0, 0, 1, 3]);
    assert.deepEqual(quotas('RANK_ROOM_TRANSLATION'), [0, 0, 50, 150, 500]);
    assert.deepEqual(quotas('RANK_FAMILY_TRANSLATION'), [0, 0, 50, 150, 500]);
    assert.equal(rule('RANK_ENTRY_EFFECT'), undefined, 'giriş animasyonu Seviye ayarlarına bağlı (belgede yok)');
    assert.equal(PRIVILEGE.get('RANK_ENTRY_EFFECT').params.find((x) => x.key === 'cooldownSec').value, 60);
    assert.deepEqual(rule('RANK_ANIMATED_AVATAR').params, { maxSeconds: 5, maxKb: 3072, maxPx: 512 });
    assert.equal(rule('RANK_CUSTOM_ROOM_BACKGROUND').params.feeCoins, 0, 'ek ücret varsayılan kapalı');
  });

  test('bağımlılığı eksik olanlar bitmiş sayılmaz; kademe görünümleri hazır', () => {
    const builtNow = PRIVILEGES.filter((p) => BUILT.includes(p.status)).map((p) => p.key);
    assert.deepEqual(builtNow.sort(), [
      'RANK_ANIMATED_AVATAR',
      'RANK_AVATAR_FRAME',
      'RANK_BADGE',
      'RANK_CHAT_BUBBLE',
      'RANK_CHAT_THEME',
      'RANK_CUSTOM_ENTRY_EFFECT',
      'RANK_CUSTOM_ROOM_BACKGROUND',
      'RANK_DYNAMIC_ROOM_COVER',
      'RANK_ENTRY_EFFECT',
      'RANK_EXCLUSIVE_GIFT',
      'RANK_EXCLUSIVE_GIFT_CATALOG',
      'RANK_FAMILY_EMBLEM',
      'RANK_MEMBER_LIST',
      'RANK_MIC_EFFECT',
      'RANK_PREMIUM_EMOJI',
      'RANK_PRIVILEGE_SETTINGS',
      'RANK_PROFILE_ANIMATION',
      'RANK_PROFILE_BACKGROUND',
      'RANK_PROFILE_CARD',
      'RANK_ROOM_ENTRY_MUSIC',
      'RANK_ROOM_WELCOME_MESSAGE',
      'RANK_USERNAME_STYLE',
      'RANK_VISITOR_HISTORY',
    ]);
    assert.equal(PRIVILEGE.get('RANK_ENTRY_EFFECT').status, 'ready', 'kademenin kendi giriş bandı (16 Aralık)');
    assert.equal(PRIVILEGE.get('RANK_MIC_EFFECT').status, 'ready', 'kademenin kendi halkası (16 Aralık)');
    assert.equal(PRIVILEGE.get('RANK_ROOM_TRANSLATION').status, 'needs_provider');
    assert.equal(PRIVILEGE.get('RANK_ROOM_ENTRY_MUSIC').status, 'ready', 'sesleri ekip üretti (29 Kasım)');
    assert.equal(PRIVILEGE.get('RANK_PREMIUM_EMOJI').status, 'ready');
    assert.equal(PRIVILEGE.get('RANK_FAMILY_EMBLEM').status, 'ready', 'Aile sistemi geldi: rütbe armaları');
    assert.equal(PRIVILEGE.get('RANK_FAMILY_TRANSLATION').status, 'needs_provider', 'anahtar girilince kendiliğinden açılır');
    for (const p of PRIVILEGES.filter((x) => x.status.startsWith('needs_'))) assert.ok(p.needs, `${p.key}: neyin eksik olduğu yazılı`);
  });
});

describe('Rütbe ayrıcalıkları: panelin kaydettiği matris', () => {
  test('bugünkü değerler geçerli; eksik bırakılan ayrıcalık bugünkü haliyle kalır', () => {
    assert.deepEqual(validateDoc(DEFAULT_DOC), DEFAULT_DOC);
    assert.deepEqual(validateDoc({ privileges: {} }), DEFAULT_DOC);
    const doc = validateDoc({ privileges: { RANK_ROOM_TRANSLATION: { enabled: false } } });
    assert.equal(doc.privileges.RANK_ROOM_TRANSLATION.enabled, false);
    assert.deepEqual(doc.privileges.RANK_ROOM_TRANSLATION.tiers, rule('RANK_ROOM_TRANSLATION').tiers);
  });

  test('yeni bir ad ya da Seviye ayarlarına bağlı bir ayrıcalık reddedilir', () => {
    assert.throws(() => validateDoc({ privileges: { RANK_FLYING_CARPET: { enabled: true } } }), /Yeni bir ad eklemek o özelliği çalıştırmaz/);
    assert.throws(() => validateDoc({ privileges: { RANK_BADGE: { enabled: false } } }), /Seviye ayarlarından/);
    assert.throws(() => validateDoc(null), /gerekli/);
    assert.throws(() => validateDoc({ privileges: [] }), /gerekli/);
  });

  test('kademe ve kota sınırları; açık kademede kota 0 olamaz; katalogda boş "tümü"', () => {
    const tiers = (list) => ({ privileges: { RANK_ROOM_TRANSLATION: { tiers: list } } });
    const t = (on, quota) => ({ on, quota });
    assert.throws(() => validateDoc(tiers([t(false, 0)])), /5 kademenin/);
    assert.throws(() => validateDoc(tiers([t(false, 0), t(false, 0), t(true, 0), t(true, 5), t(true, 9)])), /kotası 0 olamaz/);
    assert.throws(() => validateDoc(tiers([t(false, 0), t(false, 0), t(true, 1.5), t(true, 5), t(true, 9)])), /tam sayı/);
    assert.throws(() => validateDoc(tiers([t(false, 0), t(false, 0), t(true, 200_000), t(true, 5), t(true, 9)])), /tam sayı/);
    assert.throws(() => validateDoc(tiers([t(false, 0), t(false, 0), t('evet', 5), t(true, 5), t(true, 9)])), /açık \/ kapalı/);
    assert.throws(() => validateDoc(tiers([t(false, 0), t(false, 0), t(true, null), t(true, 5), t(true, 9)])), /tam sayı/, 'günlük kotada "tümü" yok');
    const ok = validateDoc(tiers([t(true, 5), t(false, 0), t(true, 10), t(true, 20), t(true, 40)]));
    assert.deepEqual(ok.privileges.RANK_ROOM_TRANSLATION.tiers.map((x) => x.quota), [5, 0, 10, 20, 40], 'alt kademeye üstünde olmayan bir hak verilebilir');
    const emoji = validateDoc({ privileges: { RANK_PREMIUM_EMOJI: { tiers: [t(true, 1), t(true, 2), t(true, null), t(true, null), t(true, null)] } } });
    assert.deepEqual(emoji.privileges.RANK_PREMIUM_EMOJI.tiers.map((x) => x.quota), [1, 2, null, null, null]);
    const flag = validateDoc({ privileges: { RANK_CHAT_BUBBLE: { tiers: [t(true, 99), t(true, null), t(false, 0), t(true, 0), t(true, 0)] } } });
    assert.deepEqual(flag.privileges.RANK_CHAT_BUBBLE.tiers, [t(true, null), t(true, null), t(false, null), t(true, null), t(true, null)], 'aç/kapa ayrıcalıkta kota tutulmaz');
  });

  test('ayarlar sınırlarında; ek jeton ücreti sahipler karar verene kadar 0', () => {
    const p = (key, params) => validateDoc({ privileges: { [key]: { params } } }).privileges[key].params;
    assert.deepEqual(p('RANK_ROOM_WELCOME_MESSAGE', { maxChars: 200 }), { maxChars: 200, repeatHours: 24 });
    assert.throws(() => p('RANK_ROOM_WELCOME_MESSAGE', { maxChars: 5000 }), /20–300/);
    assert.throws(() => p('RANK_ROOM_WELCOME_MESSAGE', { colour: 'red' }), /bilinmeyen ayar/);
    assert.throws(() => p('RANK_ANIMATED_AVATAR', { maxSeconds: 30 }), /1–5/, 'şartnamenin 5 saniyesi üst sınır');
    assert.throws(() => p('RANK_CUSTOM_ROOM_BACKGROUND', { feeCoins: 500 }), /sahiplerin kararıyla/);
    assert.deepEqual(p('RANK_CUSTOM_ROOM_BACKGROUND', { feeCoins: 0 }), { feeCoins: 0 });
  });

  test('en düşük kademe: ilk açık kademe; kapalı ayrıcalıkta yok', () => {
    assert.equal(minTierOf(rule('RANK_ROOM_TRANSLATION')), 3);
    assert.equal(minTierOf({ ...rule('RANK_ROOM_TRANSLATION'), enabled: false }), null);
    assert.equal(minTierOf(linkedRule(PRIVILEGE.get('RANK_BADGE'), 2)), 2);
    assert.equal(minTierOf(linkedRule(PRIVILEGE.get('RANK_BADGE'), null)), null);
  });
});

describe('Rütbe ayrıcalıkları: bir kişinin durumu (§6, §36)', () => {
  const tr = built('RANK_ROOM_TRANSLATION');
  const trRule = rule('RANK_ROOM_TRANSLATION');

  test('her durum sırasıyla', () => {
    const s = (p, r, m, o) => privilegeState(p, r, m, o).status;
    assert.equal(s(PRIVILEGE.get('RANK_ROOM_TRANSLATION'), trRule, active(5)), 'soon', 'yapılmamış ayrıcalık en üst rütbede bile yakında');
    assert.equal(s(tr, { ...trRule, enabled: false }, active(5)), 'disabled');
    assert.equal(s(tr, trRule, { tier: 5, status: 'suspended' }), 'suspended');
    assert.equal(s(tr, trRule, { tier: 0, status: 'expired' }), 'expired');
    assert.equal(s(tr, trRule, { tier: 0, status: 'none' }), 'rank_required', 'normal kullanıcı');
    assert.equal(s(tr, trRule, active(2)), 'rank_required', 'alt rütbe');
    assert.equal(s(tr, trRule, active(3)), 'available', 'tam en düşük rütbe');
    assert.equal(s(tr, trRule, active(5)), 'available', 'üst rütbe');
    assert.equal(s(tr, trRule, active(3), { used: 50 }), 'quota_exhausted');
    assert.equal(s(tr, trRule, active(4), { used: 50 }), 'available', 'üst kademenin kotası daha büyük');
    const bubble = built('RANK_CHAT_BUBBLE');
    assert.equal(s(bubble, rule('RANK_CHAT_BUBBLE'), active(2), { pref: false }), 'off');
    assert.equal(s(bubble, rule('RANK_CHAT_BUBBLE'), active(1), { pref: false }), 'rank_required', 'kilitli olan kapalı diye açık görünmez');
    assert.equal(s(tr, trRule, active(3), { pref: false }), 'available', 'kullanıcının kapatamadığı ayrıcalıkta tercih yok');
  });

  test('kota, kullanılan ve kalan; kapalı ya da kullanılamayan haklar etkin değil', () => {
    assert.deepEqual(privilegeState(tr, trRule, active(3), { used: 20 }), { status: 'available', available: true, active: true, quota: 50, usedQuota: 20, remainingQuota: 30 });
    assert.deepEqual(privilegeState(tr, trRule, active(3), { used: 70 }), { status: 'quota_exhausted', available: true, active: false, quota: 50, usedQuota: 70, remainingQuota: 0 });
    assert.deepEqual(privilegeState(tr, trRule, active(1)), { status: 'rank_required', available: false, active: false, quota: 0, usedQuota: 0, remainingQuota: 0 });
    const emoji = privilegeState(built('RANK_PREMIUM_EMOJI'), rule('RANK_PREMIUM_EMOJI'), active(5));
    assert.deepEqual([emoji.quota, emoji.usedQuota, emoji.remainingQuota], [null, null, null], 'katalog: tümü, kullanılıp biten bir şey yok');
    const off = privilegeState(built('RANK_CHAT_BUBBLE'), rule('RANK_CHAT_BUBBLE'), active(3), { pref: false });
    assert.deepEqual([off.available, off.active], [true, false]);
    // Every right is built now (16 Dec 2026): one not built yet is a copy marked so.
    const soon = privilegeState({ ...PRIVILEGE.get('RANK_MIC_EFFECT'), status: 'soon' }, rule('RANK_MIC_EFFECT'), active(5));
    assert.deepEqual([soon.status, soon.available, soon.quota], ['soon', false, null]);
  });
});

describe('Rütbe ayrıcalıkları: VIP ve Abonelikle birlikte (§37)', () => {
  test('MAX, SUM, OVERRIDE, UNION, EXCLUSIVE', () => {
    assert.equal(mergeQuota('SUM', [50, 10]), 60, 'VIP 10 çeviri + R3 50 = 60');
    assert.equal(mergeQuota('MAX', [7, 30]), 30);
    assert.equal(mergeQuota('MAX', [null, 3]), 3);
    assert.equal(mergeQuota('OVERRIDE', [5, 99]), 5);
    assert.deepEqual(mergeQuota('UNION', [['a', 'b'], ['b', 'c']]), ['a', 'b', 'c']);
    assert.equal(mergeQuota('UNION', [false, true]), true);
    assert.equal(mergeQuota('EXCLUSIVE', ['fr-rank-3', 'fr-vip-5']), 'fr-rank-3', 'aynı anda tek ana çerçeve');
    assert.equal(mergeQuota('SUM', [null, undefined]), null);
    assert.throws(() => mergeQuota('AVERAGE', [1, 2]), /unknown policy/);
  });
});
