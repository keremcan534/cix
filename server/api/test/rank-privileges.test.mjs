// Rütbe ayrıcalıkları, the engine (rank-privileges.mjs, rank-privileges-admin.mjs; docs/RUTBE_MOTORU.md): one place
// says which Rütbe right someone has now. Bought or given by staff, ended, suspended; the matrix staff save as
// versions; the person's own on/off; a daily quota used once per operation, never past its limit, given back when the
// operation failed. The quota paths run in this test's own process against the API's database (no feature uses them
// yet: the translation they are for waits for a provider), the rest over HTTP.
import { after, describe, test } from 'node:test';
import assert from 'node:assert/strict';

import { rnd, startApi } from './harness.mjs';

const h = startApi();
const { call, signUp } = h;
const ok = async (p, what) => {
  const [st, j] = await p;
  assert.equal(st, 200, `${what}: ${j.error}`);
  return j;
};
const ADMIN_ROUTES = [
  ['GET', '/api/admin/ranks/privileges'],
  ['POST', '/api/admin/ranks/privileges/save'],
  ['POST', '/api/admin/ranks/privileges/reset'],
  ['GET', '/api/admin/ranks/privileges/versions'],
  ['GET', '/api/admin/ranks/user'],
  ['POST', '/api/admin/ranks/suspend'],
  ['POST', '/api/admin/ranks/unsuspend'],
];
const TIER_NAMES = ['Şövalye', 'Vikont', 'Kont', 'Markiz', 'Dük'];
const PRICE = [15_000, 60_000, 150_000, 400_000, 1_000_000];

let admin;
const freshAdmin = async () => (admin = await h.account(`Rütbe Yöneticisi ${rnd(3)}`, 'admin'));
/** Someone with `tier` bought (0: none). */
async function member(name, tier) {
  const u = await signUp(name);
  if (tier) {
    await h.credit(u.user.id, PRICE[tier - 1]);
    await ok(call('POST', '/api/shop/buy', { sku: `noble-${tier}`, price: PRICE[tier - 1], ref: rnd(8) }, u.session), 'rütbe al');
  }
  return u;
}
const grant = (u, tier, days = 30) => ok(call('POST', '/api/admin/economy/grant', { userId: u.user.id, sku: `noble-${tier}`, days, reason: 'Tanıtım rütbesi', ref: rnd(8) }, admin.session), 'rütbe ver');
const mine = (u) => ok(call('GET', '/api/ranks/me/privileges', null, u.session), 'ayrıcalıklarım');
const right = async (u, key) => (await mine(u)).privileges.find((p) => p.key === key);
const settings = () => ok(call('GET', '/api/admin/ranks/privileges', null, admin.session), 'matris');
const save = (doc, rev, extra = {}) => call('POST', '/api/admin/ranks/privileges/save', { doc, rev, ...extra }, admin.session);
const daysUntil = (t) => Math.round((Date.parse(t) - Date.now()) / 86_400_000);

// The server's modules in this process, on the API's database: loaded once the test database exists (core.mjs makes
// its pool at load), so nothing imports them statically here.
let eng;
let core;
let PANEL_ROUTES;
let DEFAULT_DOC;
let loading;
const load = () =>
  (loading ??= (async () => {
    for (const k of ['PGHOST', 'PGPORT', 'POSTGRES_USER', 'POSTGRES_PASSWORD', 'POSTGRES_DB', 'LIVEKIT_KEYS']) if (h.env[k] !== undefined) process.env[k] = h.env[k];
    core = await import('../core.mjs');
    eng = await import('../rank-privileges.mjs');
    ({ PANEL_ROUTES } = await import('../panel.mjs'));
    ({ DEFAULT_DOC } = await import('../rank-privilege-rules.mjs'));
  })());
after(async () => {
  await core?.db.end().catch(() => {});
});

describe('Rütbe ayrıcalıkları: okuma ve yetki', () => {
  test('yalnız yönetici; başlangıçta şartnamenin matrisi; panelin listesinde', async () => {
    await load();
    await freshAdmin();
    const u = await signUp('Sıradan');
    for (const [m, p] of ADMIN_ROUTES) {
      assert.equal((await call(m, p, m === 'POST' ? {} : null, u.session))[0], 403, `${m} ${p}`);
      assert.ok(PANEL_ROUTES.has(`${m} ${p}`), `${m} ${p} panelin listesinde`);
    }
    const v = await settings();
    assert.deepEqual([v.rev, v.edited, v.definitions.length], [0, false, 25]);
    assert.deepEqual(v.doc, DEFAULT_DOC);
    assert.deepEqual(v.tiers.map((t) => t.name), TIER_NAMES, 'mevcut rütbe adları korunur');
    const badge = v.definitions.find((d) => d.key === 'RANK_BADGE');
    assert.deepEqual([badge.linked.perk, badge.linked.rule.tiers.map((t) => t.on)], ['badge', [true, true, true, true, true]], 'Seviye ayarlarından okunur');
    assert.equal(v.definitions.find((d) => d.key === 'RANK_ROOM_TRANSLATION').statusName, 'Harici servis bekliyor');
    assert.equal((await call('GET', '/api/ranks/privilege-matrix'))[0], 401);
  });

  test('herkesin gördüğü matris: kademe, kota, en düşük rütbe, yapılmamış olan "yakında"', async () => {
    const u = await signUp('Merakli');
    const m = await ok(call('GET', '/api/ranks/privilege-matrix', null, u.session), 'matris');
    assert.deepEqual(m.tiers.map((t) => t.name), TIER_NAMES);
    const tr = m.privileges.find((p) => p.key === 'RANK_ROOM_TRANSLATION');
    assert.deepEqual(tr.tiers.map((t) => (t.on ? t.quota : 0)), [0, 0, 50, 150, 500]);
    assert.deepEqual([tr.requiredRank, tr.requiredRankName, tr.soon, tr.routeKey], [3, 'Kont', true, 'rank.translation']);
    const badge = m.privileges.find((p) => p.key === 'RANK_BADGE');
    assert.deepEqual([badge.requiredRank, badge.soon], [1, false]);
    assert.deepEqual(m.privileges.filter((p) => !p.soon).map((p) => p.key).sort(), [
      'RANK_ANIMATED_AVATAR',
      'RANK_AVATAR_FRAME',
      'RANK_BADGE',
      'RANK_CHAT_BUBBLE',
      'RANK_CHAT_THEME',
      'RANK_CUSTOM_ENTRY_EFFECT',
      'RANK_CUSTOM_ROOM_BACKGROUND',
      'RANK_DYNAMIC_ROOM_COVER',
      'RANK_ENTRY_EFFECT',
      'RANK_FAMILY_EMBLEM',
      'RANK_MEMBER_LIST',
      'RANK_MIC_EFFECT',
      // Rütbe Emojileri (rank-emoji.mjs); the Rütbe gifts stay "Yakında" while none is on the shelf (rank-gifts.test.mjs).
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
  });
});

describe('Rütbe ayrıcalıkları: üyelik', () => {
  test('normal kullanıcı: rütbe yok; her ayrıcalık kilitli ya da yakında', async () => {
    const u = await member('Rütbesiz', 0);
    assert.deepEqual(await ok(call('GET', '/api/ranks/me', null, u.session), 'ben'), { currentRank: null, membershipStatus: 'none', expiresAt: null, source: null });
    const v = await mine(u);
    assert.equal(v.privileges.length, 25);
    assert.ok(v.privileges.every((p) => !p.active && ['rank_required', 'soon'].includes(p.status)));
    assert.equal(v.privileges.find((p) => p.key === 'RANK_BADGE').status, 'rank_required');
    assert.match(v.day, /^\d{4}-\d{2}-\d{2}$/);
  });

  test('satın alınca açılır: kademe, bitiş, kaynak; yapılmamış olan açılmaz', async () => {
    const u = await member('Kont Adayı', 3);
    const me = await ok(call('GET', '/api/ranks/me', null, u.session), 'ben');
    assert.deepEqual([me.currentRank, me.membershipStatus, me.source], [{ level: 3, name: 'Kont' }, 'active', 'buy']);
    assert.equal(daysUntil(me.expiresAt), 30);
    const v = await mine(u);
    const badge = v.privileges.find((p) => p.key === 'RANK_BADGE');
    assert.deepEqual([badge.status, badge.available, badge.active, badge.requiredRank], ['available', true, true, 1]);
    const tr = v.privileges.find((p) => p.key === 'RANK_ROOM_TRANSLATION');
    assert.deepEqual([tr.status, tr.active, tr.quota], ['soon', false, null], 'sağlayıcı yokken çeviri açık görünmez');
  });

  test('yöneticinin verdiği rütbe "admin"; süresi biten rütbe "Rütbeni Yenile"', async () => {
    await freshAdmin();
    const promo = await member('Tanıtım', 0);
    await grant(promo, 2, 10);
    const me = await ok(call('GET', '/api/ranks/me', null, promo.session), 'ben');
    assert.deepEqual([me.currentRank.level, me.source, daysUntil(me.expiresAt)], [2, 'admin', 10]);

    const old = await member('Eski Rütbeli', 0);
    await h.sql.query(
      `INSERT INTO entitlements (user_id, sku, kind, tier, price, starts_at, ends_at, source, ref, actor)
       VALUES ($1, 'noble-2', 'noble', 2, 0, now() - interval '40 days', now() - interval '10 days', 'admin', $2, $3)`,
      [old.user.id, `admin:${rnd(8)}`, admin.user.id],
    );
    const v = await mine(old);
    assert.deepEqual([v.currentRank, v.membershipStatus, v.expiresAt], [null, 'expired', null]);
    assert.equal(v.privileges.find((p) => p.key === 'RANK_BADGE').status, 'expired');
    assert.ok(v.privileges.every((p) => !p.active), 'süre bitince geçici haklar kapanır');
  });

  test('tercihler: yalnız kapatılabilenler, sunucuda saklanır; kapatmak üyeliği etkilemez', async () => {
    const u = await member('Tercihli', 1);
    const patch = (prefs) => call('PATCH', '/api/ranks/me/preferences', { prefs }, u.session);
    assert.deepEqual((await ok(patch({ RANK_BADGE: false }), 'rozeti gizle')).prefs, { RANK_BADGE: false });
    const badge = await right(u, 'RANK_BADGE');
    assert.deepEqual([badge.status, badge.available, badge.active, badge.enabled], ['off', true, false, false]);
    assert.equal((await ok(call('GET', '/api/ranks/me', null, u.session), 'ben')).membershipStatus, 'active');
    for (const [bad, why] of [[{ RANK_ROOM_TRANSLATION: false }, 'kapatılamaz'], [{ RANK_BADGE: 'evet' }, 'geçersiz'], [{ RANK_UCAN_HALI: true }, 'kapatılamaz'], [{}, 'gerekli']]) {
      const [st, j] = await patch(bad);
      assert.equal(st, 400, JSON.stringify(bad));
      assert.match(j.error, new RegExp(why));
    }
    assert.deepEqual((await ok(patch({ RANK_BADGE: true, RANK_CHAT_BUBBLE: false }), 'geri aç')).prefs, { RANK_BADGE: true, RANK_CHAT_BUBBLE: false });
    const got = await ok(call('GET', '/api/ranks/me/preferences', null, u.session), 'tercihler');
    assert.deepEqual(got.prefs, { RANK_BADGE: true, RANK_CHAT_BUBBLE: false });
    assert.ok(got.toggles.includes('RANK_BADGE') && !got.toggles.includes('RANK_ROOM_TRANSLATION'));
  });
});

describe('Rütbe ayrıcalıkları: yöneticinin matrisi', () => {
  test('kaydet: sürüm, denetim kaydı, eski sürümle kaydetme reddi; sıfırla', async () => {
    await freshAdmin();
    const v = await settings();
    const doc = structuredClone(v.doc);
    doc.privileges.RANK_CHAT_BUBBLE.enabled = false;
    doc.privileges.RANK_ROOM_TRANSLATION.tiers[2].quota = 10;
    const saved = await ok(save(doc, v.rev, { note: 'Deneme' }), 'kaydet');
    assert.equal(saved.rev, v.rev + 1);
    assert.equal(saved.edited, true);
    assert.equal(saved.savedBy.name, admin.user.name);
    assert.deepEqual((await save(doc, v.rev))[1].code, 'stale');

    const u = await signUp('Gözlemci');
    const m = await ok(call('GET', '/api/ranks/privilege-matrix', null, u.session), 'matris');
    assert.equal(m.privileges.find((p) => p.key === 'RANK_ROOM_TRANSLATION').tiers[2].quota, 10);
    assert.deepEqual([m.privileges.find((p) => p.key === 'RANK_CHAT_BUBBLE').enabled, m.rev], [false, saved.rev]);

    const versions = (await ok(call('GET', '/api/admin/ranks/privileges/versions', null, admin.session), 'sürümler')).versions;
    assert.deepEqual([versions[0].rev, versions[0].action, versions[0].note, versions[0].by.name], [saved.rev, 'save', 'Deneme', admin.user.name]);
    assert.deepEqual(versions[0].changed, ['RANK_CHAT_BUBBLE', 'RANK_ROOM_TRANSLATION']);
    const a = (await h.sql.query("SELECT actor, detail FROM audit_events WHERE action = 'ranks.privileges.save' ORDER BY id DESC LIMIT 1")).rows[0];
    assert.equal(a.actor, admin.user.id);
    assert.deepEqual([a.detail.changed, a.detail.before.privileges.RANK_CHAT_BUBBLE.enabled, a.detail.after.privileges.RANK_CHAT_BUBBLE.enabled], [['RANK_CHAT_BUBBLE', 'RANK_ROOM_TRANSLATION'], true, false]);

    const back = await ok(call('POST', '/api/admin/ranks/privileges/reset', { rev: saved.rev }, admin.session), 'sıfırla');
    assert.deepEqual([back.rev, back.edited], [saved.rev + 1, false]);
    assert.deepEqual(back.doc, DEFAULT_DOC);
    assert.equal((await h.sql.query("SELECT count(*)::int AS n FROM audit_events WHERE action = 'ranks.privileges.reset'")).rows[0].n, 1);
    // Versions are never changed or deleted.
    await assert.rejects(h.sql.query('DELETE FROM rank_privilege_versions'), /değiştirilemez/);
  });

  test('geçersiz matris söylenerek reddedilir: bilinmeyen ad, bağlı ayrıcalık, kota, ek ücret', async () => {
    await freshAdmin();
    const { rev, doc } = await settings();
    const bad = async (change, why) => {
      const d = structuredClone(doc);
      change(d);
      const [st, j] = await save(d, rev);
      assert.equal(st, 400, why);
      assert.match(j.error, why);
    };
    await bad((d) => (d.privileges.RANK_UCAN_HALI = { enabled: true }), /Yeni bir ad eklemek/);
    await bad((d) => (d.privileges.RANK_BADGE = { enabled: false }), /Seviye ayarlarından/);
    await bad((d) => (d.privileges.RANK_ROOM_TRANSLATION.tiers[3].quota = 0), /kotası 0 olamaz/);
    await bad((d) => (d.privileges.RANK_CUSTOM_ROOM_BACKGROUND.params.feeCoins = 250), /sahiplerin kararıyla/);
    await bad((d) => (d.privileges.RANK_ANIMATED_AVATAR.params.maxSeconds = 60), /1–5/);
    assert.equal((await settings()).rev, rev, 'hiçbiri kaydedilmedi');
  });
});

describe('Rütbe ayrıcalıkları: askıya alma', () => {
  test('haklar durur, üyelik sürer; rozet başkasına görünmez; bugünkü haklar da durur; askıdayken rütbe satılmaz', async () => {
    await freshAdmin();
    const u = await member('Askıdaki Kont', 3);
    const other = await signUp('Bakan');
    const looks = async () => (await ok(call('GET', `/api/looks?ids=${u.user.id}`, null, other.session), 'görünüm')).looks[u.user.id];
    assert.equal((await looks()).noble, 3);
    const hide = () => call('PATCH', '/api/me/extras', { hideWealth: true }, u.session);

    const s = await ok(call('POST', '/api/admin/ranks/suspend', { userId: u.user.id, reason: 'Şikâyet inceleniyor' }, admin.session), 'askıya al');
    assert.deepEqual([s.membership.status, s.membership.tier], ['suspended', 3]);
    const v = await mine(u);
    assert.deepEqual([v.membershipStatus, v.currentRank.level], ['suspended', 3]);
    assert.equal(v.privileges.find((p) => p.key === 'RANK_BADGE').status, 'suspended');
    assert.equal((await looks()).noble, null, 'rozeti başkalarına görünmez');
    const [hst] = await hide();
    assert.equal(hst, 403, 'Seviyeleri gizle (Seviye ayarlarının Rütbe hakkı) da durur');
    const e = await ok(call('GET', '/api/economy', null, u.session), 'ekonomi');
    assert.deepEqual([e.noble.tier, e.rankSuspended], [3, true], 'üyelik sürer');

    await h.credit(u.user.id, PRICE[2]);
    const [bst, bj] = await call('POST', '/api/shop/buy', { sku: 'noble-3', price: PRICE[2], ref: rnd(8) }, u.session);
    assert.deepEqual([bst, bj.code], [409, 'rank_suspended']);
    assert.equal((await ok(call('GET', '/api/me', null, u.session), 'ben')).user.coins, PRICE[2], 'jeton gitmedi');

    assert.equal((await call('POST', '/api/admin/ranks/suspend', { userId: u.user.id, reason: 'Yine' }, admin.session))[1].code, 'already_suspended');
    assert.equal((await call('POST', '/api/admin/ranks/suspend', { userId: u.user.id, reason: '' }, admin.session))[0], 400, 'gerekçe gerekli');
    const lifted = await ok(call('POST', '/api/admin/ranks/unsuspend', { userId: u.user.id, reason: 'İnceleme bitti' }, admin.session), 'kaldır');
    assert.equal(lifted.membership.status, 'active');
    assert.equal((await call('POST', '/api/admin/ranks/unsuspend', { userId: u.user.id, reason: 'Yine' }, admin.session))[1].code, 'not_suspended');
    assert.equal((await looks()).noble, 3);
    assert.equal((await hide())[0], 200);

    const audit = (await h.sql.query("SELECT action, target, actor FROM audit_events WHERE action IN ('ranks.suspend', 'ranks.unsuspend') ORDER BY id")).rows;
    assert.deepEqual(audit, [
      { action: 'ranks.suspend', target: u.user.id, actor: admin.user.id },
      { action: 'ranks.unsuspend', target: u.user.id, actor: admin.user.id },
    ]);
  });

  test('bir kişinin rütbe sayfası: kimlik numarası, dönemler, askı geçmişi, ayrıcalıklar', async () => {
    await freshAdmin();
    const u = await member('Dosyalı', 2);
    await ok(call('POST', '/api/admin/ranks/suspend', { userId: u.user.id, reason: 'Deneme askısı' }, admin.session), 'askıya al');
    await ok(call('POST', '/api/admin/ranks/unsuspend', { userId: u.user.id, reason: 'Deneme bitti' }, admin.session), 'kaldır');
    const x = await ok(call('GET', `/api/admin/ranks/user?id=${u.user.id}`, null, admin.session), 'kişi');
    assert.match(x.user.publicNo, /^\d{8}$/);
    assert.deepEqual([x.membership.status, x.membership.tier, x.membership.name], ['active', 2, 'Vikont']);
    assert.deepEqual(x.terms.map((t) => [t.tier, t.source, t.price]), [[2, 'buy', PRICE[1]]]);
    assert.deepEqual(x.suspensions.map((s) => [s.reason, s.liftReason, s.actor]), [['Deneme askısı', 'Deneme bitti', admin.user.name]]);
    assert.equal(x.privileges.length, 25);
    assert.equal((await call('GET', '/api/admin/ranks/user?id=x', null, admin.session))[0], 400);
    assert.equal((await call('GET', '/api/admin/ranks/user?id=00000000-0000-4000-8000-000000000000', null, admin.session))[0], 404);
  });
});

describe('Rütbe ayrıcalıkları: günlük kota (motorun kendisi)', () => {
  const KEY = 'RANK_ROOM_TRANSLATION';
  const use = (u, op, key = KEY, amount = 1) => core.tx((c) => eng.consumePrivilegeQuota(c, u.user.id, key, op, amount));
  const codeOf = async (p) => {
    try {
      await p;
      return 'ok';
    } catch (e) {
      return e?.extra?.code ?? e?.message;
    }
  };
  const state = (u, key = KEY) => eng.privilegeOf(core.db, u.user.id, key);

  test('yapılmamış ayrıcalık kullanılamaz', async () => {
    await load();
    eng.buildForTest([]);
    const u = await member('Erken Kont', 3);
    assert.equal(await codeOf(use(u, `op-${rnd(8)}`)), 'privilege_soon');
  });

  test('işlem kimliğiyle bir kez; aynı anda 60 istek 50 kotayı aşmaz; başarısız işlem kota yemez', async () => {
    eng.buildForTest([KEY, 'RANK_FAMILY_TRANSLATION', 'RANK_DYNAMIC_ROOM_COVER']);
    await eng.refreshRankPrivileges();
    const u = await member('Çevirmen Kont', 3);
    const ops = Array.from({ length: 60 }, (_, i) => `op-${i}-${rnd(8)}`);
    const results = await Promise.all(ops.map((op) => codeOf(use(u, op))));
    assert.equal(results.filter((x) => x === 'ok').length, 50);
    assert.deepEqual([...new Set(results.filter((x) => x !== 'ok'))], ['quota_exhausted']);
    let s = await state(u);
    assert.deepEqual([s.status, s.quota, s.usedQuota, s.remainingQuota], ['quota_exhausted', 50, 50, 0]);
    const day = (await h.sql.query("SELECT DISTINCT period, to_char(now() AT TIME ZONE 'Europe/Istanbul', 'YYYY-MM-DD') AS today FROM rank_privilege_usage_events WHERE user_id = $1", [u.user.id])).rows;
    assert.deepEqual(day.map((x) => x.period), [day[0].today], 'gün İstanbul saatiyle');

    const done = ops[results.indexOf('ok')];
    assert.deepEqual(await use(u, done), { replay: true, refunded: false, used: 50 }, 'tekrar deneme bir hak daha yemez');
    assert.equal(await codeOf(use(u, done, 'RANK_FAMILY_TRANSLATION')), 'op_conflict');

    assert.equal(await core.tx((c) => eng.refundPrivilegeQuota(c, u.user.id, done)), true);
    assert.equal(await core.tx((c) => eng.refundPrivilegeQuota(c, u.user.id, done)), false, 'bir kez geri verilir');
    assert.equal(await core.tx((c) => eng.refundPrivilegeQuota(c, u.user.id, 'op-hic-olmadi')), false);
    s = await state(u);
    assert.deepEqual([s.status, s.usedQuota, s.remainingQuota], ['available', 49, 1]);

    // An operation that fails after using its quota leaves nothing behind (its transaction rolls back), and may run again.
    const failing = `op-fail-${rnd(8)}`;
    await assert.rejects(
      core.tx(async (c) => {
        await eng.consumePrivilegeQuota(c, u.user.id, KEY, failing);
        throw new Error('çeviri sağlayıcısı yanıt vermedi');
      }),
      /yanıt vermedi/,
    );
    assert.equal((await state(u)).usedQuota, 49);
    assert.deepEqual(await use(u, failing), { replay: false, used: 50, remaining: 0 });
    assert.equal(await codeOf(use(u, `op-${rnd(8)}`, KEY, 0)), 'Geçersiz kullanım miktarı');
    assert.equal(await codeOf(use(u, 'kısa')), 'Geçersiz işlem kimliği');
    assert.match(await codeOf(use(u, `op-${rnd(8)}`, 'RANK_BADGE')), /nothing to use up/);
  });

  test('kademe, süre, askı ve yönetici ayarı uygulanır; üst kademenin kotası büyük', async () => {
    eng.buildForTest([KEY, 'RANK_DYNAMIC_ROOM_COVER']);
    await freshAdmin();
    const none = await member('Kotasız', 0);
    const low = await member('Vikont Kota', 2);
    const high = await member('Dük Kota', 5);
    assert.equal(await codeOf(use(none, `op-${rnd(8)}`)), 'rank_required');
    // A refusal the caller catches leaves no claim on its id: the same operation is judged again, not answered "replay".
    const kept = `op-kept-${rnd(8)}`;
    await core.tx(async (c) => {
      await assert.rejects(eng.consumePrivilegeQuota(c, none.user.id, KEY, kept), (e) => e.extra?.code === 'rank_required');
    });
    assert.equal((await h.sql.query('SELECT count(*)::int AS n FROM rank_privilege_usage_events WHERE op_id = $1', [kept])).rows[0].n, 0);
    assert.equal(await codeOf(use(none, kept)), 'rank_required');
    assert.equal(await codeOf(use(low, `op-${rnd(8)}`)), 'rank_required');
    assert.deepEqual(await use(high, `op-${rnd(8)}`, KEY, 100), { replay: false, used: 100, remaining: 400 });

    await ok(call('POST', '/api/admin/ranks/suspend', { userId: high.user.id, reason: 'Kota denemesi' }, admin.session), 'askıya al');
    assert.equal(await codeOf(use(high, `op-${rnd(8)}`)), 'rank_suspended');
    await ok(call('POST', '/api/admin/ranks/unsuspend', { userId: high.user.id, reason: 'Kota denemesi bitti' }, admin.session), 'kaldır');

    const v = await settings();
    const doc = structuredClone(v.doc);
    doc.privileges[KEY].tiers[4].quota = 80;
    await ok(save(doc, v.rev), 'kotayı düşür');
    await eng.refreshRankPrivileges();
    const s = await state(high);
    assert.deepEqual([s.status, s.quota, s.remainingQuota], ['quota_exhausted', 80, 0], 'kullanılan, düşen kotanın üstündeyse hak biter');
    doc.privileges[KEY].enabled = false;
    await ok(save(doc, v.rev + 1), 'kapat');
    await eng.refreshRankPrivileges();
    assert.equal(await codeOf(use(high, `op-${rnd(8)}`)), 'privilege_disabled');

    // A right used on a room asks whether the room is theirs; Rütbe never lets anyone change someone else's.
    await assert.rejects(eng.validatePrivilegeAccess(core.db, high.user.id, 'RANK_DYNAMIC_ROOM_COVER', { owns: false }), (e) => e.extra?.code === 'not_owner');
    assert.equal((await eng.validatePrivilegeAccess(core.db, high.user.id, 'RANK_DYNAMIC_ROOM_COVER', { owns: true })).quota, 5);
    await assert.rejects(eng.validatePrivilegeAccess(core.db, low.user.id, 'RANK_DYNAMIC_ROOM_COVER', { owns: true }), (e) => e.extra?.code === 'rank_required' && /Kont ve üzeri/.test(e.message));

    await ok(call('POST', '/api/admin/ranks/privileges/reset', { rev: v.rev + 2 }, admin.session), 'sıfırla');
    await eng.refreshRankPrivileges();
    eng.buildForTest([]);
    const usage = await ok(call('GET', '/api/ranks/me/usage', null, high.session), 'kullanım');
    assert.deepEqual(usage.usage.find((x) => x.key === KEY), { key: KEY, quotaType: 'daily', quota: null, usedQuota: 100, remainingQuota: null, status: 'soon' }, 'API kendi sürecinde: çeviri yapılmadı');
  });
});

describe('Rütbe görünümü (Faz 2): rozet, kullanıcı adı stili, Rütbeliler listesi, profil kartı', () => {
  const lookOf = async (viewer, u) => (await ok(call('GET', `/api/looks?ids=${u.user.id}`, null, viewer.session), 'görünüm')).looks[u.user.id];
  const prefs = (u, body) => call('PATCH', '/api/ranks/me/preferences', body, u.session);

  test('başkasının gördüğü rütbe: kademe, rozet, listede görünme, kart; eski uygulamaların noble alanı aynı', async () => {
    const u = await member('Görünen Kont', 3);
    const v = await signUp('Bakan Kişi');
    const l = await lookOf(v, u);
    assert.equal(l.noble, 3);
    assert.deepEqual(l.rank, { tier: 3, badge: true, style: null, listed: true, card: true, entry: true, entryWait: 60, bubble: true, chatTheme: true, profileBg: true, profileAnim: true, music: null, musicWait: 300 });
    const none = await lookOf(v, await member('Rütbesiz Görünüm', 0));
    assert.deepEqual([none.noble, none.rank], [null, null]);
  });

  test('kullanıcı adı stili: kademe açınca seçilir, üstü kilitli; kaldırmak her zaman olur', async () => {
    const u = await member('Stilli Kont', 3);
    const v = await signUp('Stil Bakan');
    const got = await ok(call('GET', '/api/ranks/me/preferences', null, u.session), 'tercihler');
    assert.deepEqual(got.nameStyles.filter((s) => s.unlocked).map((s) => s.key), ['rose', 'sky', 'emblem', 'gold', 'sunset']);
    assert.deepEqual(got.choices, { nameStyle: null, entryMusic: null });
    assert.deepEqual((await ok(prefs(u, { choices: { nameStyle: 'gold' } }), 'altın')).choices, { nameStyle: 'gold', entryMusic: null });
    assert.equal((await lookOf(v, u)).rank.style, 'gold');
    const [st, j] = await prefs(u, { choices: { nameStyle: 'glow' } });
    assert.deepEqual([st, j.code, j.requiredRank], [403, 'rank_required', 5]);
    assert.match(j.error, /Dük ve üzeri/);
    assert.equal((await prefs(u, { choices: { nameStyle: 'neon-kirmizi' } }))[0], 400);
    assert.equal((await prefs(u, { choices: { renk: 'x' } }))[0], 400);
    assert.deepEqual((await ok(prefs(u, { choices: { nameStyle: null } }), 'kaldır')).choices, { nameStyle: null, entryMusic: null });
    assert.equal((await lookOf(v, u)).rank.style, null);

    const low = await member('Stilli Şövalye', 1);
    assert.equal((await prefs(low, { choices: { nameStyle: 'gold' } }))[1].code, 'rank_required');
    assert.equal((await ok(prefs(low, { choices: { nameStyle: 'emblem' } }), 'simgeli')).choices.nameStyle, 'emblem');
    const none = await member('Stilsiz', 0);
    assert.equal((await prefs(none, { choices: { nameStyle: 'rose' } }))[1].code, 'rank_required');
    assert.ok((await ok(call('GET', '/api/ranks/me/preferences', null, none.session), 'tercihler')).nameStyles.every((s) => !s.unlocked));
  });

  test('kişinin tercihleri: listede görünmemek, kartı sade tutmak; rozeti gizleyen kişinin rütbesi hiç görünmez', async () => {
    const u = await member('Gizlenen Kont', 3);
    const v = await signUp('Gizli Bakan');
    await ok(prefs(u, { prefs: { RANK_MEMBER_LIST: false, RANK_PROFILE_CARD: false } }), 'tercih');
    assert.deepEqual((await lookOf(v, u)).rank, { tier: 3, badge: true, style: null, listed: false, card: false, entry: true, entryWait: 60, bubble: true, chatTheme: true, profileBg: true, profileAnim: true, music: null, musicWait: 300 });
    await ok(prefs(u, { prefs: { RANK_BADGE: false } }), 'rozeti gizle');
    const hidden = await lookOf(v, u);
    assert.deepEqual([hidden.noble, hidden.rank], [null, null], 'eski uygulamalarda da görünmez');
    assert.equal((await ok(call('GET', '/api/ranks/me', null, u.session), 'ben')).membershipStatus, 'active', 'gizlemek ayrıcalıkları iptal etmez');
    await ok(prefs(u, { prefs: { RANK_BADGE: true, RANK_MEMBER_LIST: true, RANK_PROFILE_CARD: true } }), 'geri aç');
    assert.equal((await lookOf(v, u)).rank.listed, true);
  });

  test('yönetici bir ayrıcalığı kapatınca görünümden de kalkar; süresi biten rütbe görünmez', async () => {
    await freshAdmin();
    const u = await member('Ayarlı Kont', 3);
    const v = await signUp('Ayar Bakan');
    await ok(prefs(u, { choices: { nameStyle: 'sunset' } }), 'gün batımı');
    const { rev, doc } = await settings();
    const d = structuredClone(doc);
    d.privileges.RANK_USERNAME_STYLE.enabled = false;
    d.privileges.RANK_MEMBER_LIST.tiers[2].on = false;
    await ok(save(d, rev), 'kapat');
    assert.deepEqual((await lookOf(v, u)).rank, { tier: 3, badge: true, style: null, listed: false, card: true, entry: true, entryWait: 60, bubble: true, chatTheme: true, profileBg: true, profileAnim: true, music: null, musicWait: 300 });
    await ok(call('POST', '/api/admin/ranks/privileges/reset', { rev: rev + 1 }, admin.session), 'sıfırla');
    assert.equal((await lookOf(v, u)).rank.style, 'sunset', 'seçim saklanır, açılınca geri gelir');

    const old = await member('Eski Görünüm', 0);
    await h.sql.query(
      `INSERT INTO entitlements (user_id, sku, kind, tier, price, starts_at, ends_at, source, ref, actor)
       VALUES ($1, 'noble-4', 'noble', 4, 0, now() - interval '40 days', now() - interval '10 days', 'admin', $2, $3)`,
      [old.user.id, `admin:${rnd(8)}`, admin.user.id],
    );
    assert.deepEqual([(await lookOf(v, old)).noble, (await lookOf(v, old)).rank], [null, null]);
  });
});

describe('Rütbe giriş animasyonu (Faz 3): kural sunucuda, oda sahibi sınırlar', () => {
  const lookOf = async (viewer, u) => (await ok(call('GET', `/api/looks?ids=${u.user.id}`, null, viewer.session), 'görünüm')).looks[u.user.id];

  test('görünüm giriş hakkını ve bekleme süresini söyler; kişi kapatınca kalkar', async () => {
    const u = await member('Girişli Kont', 3);
    const v = await signUp('Giriş Bakan');
    assert.deepEqual([(await lookOf(v, u)).rank.entry, (await lookOf(v, u)).rank.entryWait], [true, 60]);
    await ok(call('PATCH', '/api/ranks/me/preferences', { prefs: { RANK_ENTRY_EFFECT: false } }, u.session), 'kapat');
    const l = await lookOf(v, u);
    assert.deepEqual([l.rank.entry, l.rank.badge, l.noble], [false, true, 3], 'giriş kapalı, rozet ve rütbe görünür');
  });

  test('Seviye ayarlarındaki "Giriş karşılaması" kademesi artık uygulanıyor', async () => {
    await freshAdmin();
    const low = await member('Girişsiz Şövalye', 1);
    const high = await member('Girişli Vikont', 2);
    const v = await signUp('Kademe Bakan');
    const view = (await ok(call('GET', '/api/admin/levels', null, admin.session), 'seviyeler')).systems.find((x) => x.system === 'noble');
    const doc = structuredClone(view.doc);
    doc.perks.find((p) => p.key === 'entry_greeting').from = 2;
    await ok(call('POST', '/api/admin/levels/save', { system: 'noble', doc, rev: view.rev, confirm: true }, admin.session), 'kaydet');
    assert.equal((await lookOf(v, low)).rank.entry, false);
    assert.equal((await lookOf(v, high)).rank.entry, true);
    const again = (await ok(call('GET', '/api/admin/levels', null, admin.session), 'seviyeler')).systems.find((x) => x.system === 'noble');
    await ok(call('POST', '/api/admin/levels/reset', { system: 'noble', rev: again.rev, confirm: true }, admin.session), 'sıfırla');
    assert.equal((await lookOf(v, low)).rank.entry, true);
  });

  test('oda sahibi giriş efektlerini sınırlar: hepsi, hafif, kapalı; yönetici değiştiremez', async () => {
    const owner = await signUp('Efekt Sahibi');
    const staff = await signUp('Efekt Yöneticisi');
    const room = (await ok(call('POST', '/api/rooms', { title: `Efekt ${rnd(2)}` }, owner.session), 'oda')).room;
    assert.equal(room.rules.entryEffects, 'all', 'varsayılan: hepsi');
    await ok(call('POST', '/api/rooms/admin', { room: room.id, user: staff.user.id }, owner.session), 'yönetici');
    const update = (s, v) => call('POST', '/api/rooms/update', { id: room.id, rules: { entryEffects: v } }, s);
    assert.equal((await ok(update(owner.session, 'light'), 'hafif')).room.rules.entryEffects, 'light');
    assert.equal((await ok(update(owner.session, 'off'), 'kapalı')).room.rules.entryEffects, 'off');
    assert.equal((await update(staff.session, 'all'))[0], 403);
    assert.equal((await update(owner.session, 'çok'))[0], 400);
    assert.equal((await ok(update(owner.session, 'all'), 'hepsi')).room.rules.entryEffects, 'all');
  });
});

describe('Rütbe sohbet ve profil görünümü (Faz 4): balon, tema, profil bandı ve ışığı, ziyaretçi geçmişi', () => {
  const lookOf = async (viewer, u) => (await ok(call('GET', `/api/looks?ids=${u.user.id}`, null, viewer.session), 'görünüm')).looks[u.user.id];
  const flags = (l) => [l.rank.bubble, l.rank.chatTheme, l.rank.profileBg, l.rank.profileAnim];

  test('görünüm kademeye göre balonu, temayı, profil bandını ve ışığını söyler; kişi kapatınca kalkar', async () => {
    const v = await signUp('Balon Bakan');
    assert.deepEqual(flags(await lookOf(v, await member('Balonsuz Şövalye', 1))), [false, false, false, false]);
    assert.deepEqual(flags(await lookOf(v, await member('Balonlu Vikont', 2))), [true, true, true, false]);
    const kont = await member('Işıklı Kont', 3);
    assert.deepEqual(flags(await lookOf(v, kont)), [true, true, true, true]);
    await ok(call('PATCH', '/api/ranks/me/preferences', { prefs: { RANK_CHAT_BUBBLE: false, RANK_PROFILE_ANIMATION: false } }, kont.session), 'kapat');
    assert.deepEqual(flags(await lookOf(v, kont)), [false, true, true, false]);
  });

  test('ziyaretçi geçmişi: Vikont son 3 günü, Kont ve üstü haftayı görür, eskisi bulanık; Şövalye görmez; askıda kapanır', async () => {
    await freshAdmin();
    const fresh = await signUp('Yeni Ziyaretçi');
    const older = await signUp('Eski Ziyaretçi');
    const visit = (who, owner) => ok(call('GET', `/api/user?id=${owner.user.id}&visit=1`, null, who.session), 'profil');
    const seen = (u) => ok(call('GET', '/api/me/visitors', null, u.session), 'ziyaretçiler');
    const [s, v, k, d] = [await member('Ziyaretli Şövalye', 1), await member('Ziyaretli Vikont', 2), await member('Ziyaretli Kont', 3), await member('Ziyaretli Dük', 5)];
    for (const o of [s, v, k, d]) {
      await visit(fresh, o);
      await visit(older, o);
      await h.sql.query("UPDATE profile_visits SET last_at = now() - interval '5 days' WHERE owner_id = $1 AND visitor_id = $2", [o.user.id, older.user.id]);
    }
    const ids = (x) => x.visitors?.map((y) => y.id) ?? null;
    const sv = await seen(s);
    assert.deepEqual([sv.count, ids(sv), sv.hidden.length, sv.days], [2, null, 2, 0], 'Şövalye: kim olduğu yok');
    const vv = await seen(v);
    assert.deepEqual([vv.count, ids(vv), vv.hidden.length, vv.days], [2, [fresh.user.id], 1, 3], 'Vikont: son 3 gün, eskisi bulanık');
    assert.deepEqual(Object.keys(vv.hidden[0]).sort(), ['lastAt', 'visits'], 'bulanık satırda kimlik yok');
    const kv = await seen(k);
    assert.deepEqual([ids(kv), kv.hidden.length, kv.days], [[fresh.user.id, older.user.id], 0, 7], 'Kont: hafta');
    // Kept 30 days (owners, 29 Nov 2026): the Dük sees a visit of 20 days ago by name; the Kont not even its count.
    await h.sql.query("UPDATE profile_visits SET last_at = now() - interval '20 days' WHERE owner_id = ANY($1) AND visitor_id = $2", [[k.user.id, d.user.id], older.user.id]);
    const dv = await seen(d);
    assert.deepEqual([dv.days, ids(dv), dv.count], [30, [fresh.user.id, older.user.id], 2], 'Dük: 30 gün');
    const kv2 = await seen(k);
    assert.deepEqual([kv2.days, ids(kv2), kv2.count], [7, [fresh.user.id], 1], 'Kont: hafta');
    await ok(call('POST', '/api/admin/ranks/suspend', { userId: k.user.id, reason: 'Şikâyet inceleniyor' }, admin.session), 'askıya al');
    assert.deepEqual([ids(await seen(k)), (await seen(k)).days], [null, 0], 'askıda bulanık');
  });
});

describe('Oda giriş müziği (Faz 8): Markiz ve üstü seçer; görünüm söyler', () => {
  const lookOf = async (viewer, u) => (await ok(call('GET', `/api/looks?ids=${u.user.id}`, null, viewer.session), 'görünüm')).looks[u.user.id];
  const prefs = (u, body) => call('PATCH', '/api/ranks/me/preferences', body, u.session);

  test('seçilmeden çalmaz; seçilince görünümde, bekleme süresiyle; alt kademe seçemez; kapatınca ve kaldırınca yok', async () => {
    const v = await signUp('Müzik Bakan');
    const markiz = await member('Müzikli Markiz', 4);
    const got = await ok(call('GET', '/api/ranks/me/preferences', null, markiz.session), 'tercihler');
    assert.deepEqual([got.entryMusics.map((x) => x.key), got.entryMusics.every((x) => x.unlocked), got.entryMusicFrom], [['zafer', 'kristal', 'saray', 'yildiz', 'davul'], true, 4]);
    assert.deepEqual([(await lookOf(v, markiz)).rank.music, (await lookOf(v, markiz)).rank.musicWait], [null, 300], 'seçilmeden yok');
    assert.equal((await ok(prefs(markiz, { choices: { entryMusic: 'kristal' } }), 'seç')).choices.entryMusic, 'kristal');
    assert.equal((await lookOf(v, markiz)).rank.music, 'kristal');
    assert.equal((await prefs(markiz, { choices: { entryMusic: 'rock' } }))[0], 400);
    await ok(prefs(markiz, { prefs: { RANK_ROOM_ENTRY_MUSIC: false } }), 'kapat');
    assert.equal((await lookOf(v, markiz)).rank.music, null);
    await ok(prefs(markiz, { prefs: { RANK_ROOM_ENTRY_MUSIC: true }, choices: { entryMusic: null } }), 'kaldır');
    assert.equal((await lookOf(v, markiz)).rank.music, null);

    const kont = await member('Müziksiz Kont', 3);
    const [st, j] = await prefs(kont, { choices: { entryMusic: 'zafer' } });
    assert.deepEqual([st, j.code, j.requiredRank], [403, 'rank_required', 4]);
    assert.ok((await ok(call('GET', '/api/ranks/me/preferences', null, kont.session), 'tercihler')).entryMusics.every((x) => !x.unlocked));
  });
});
