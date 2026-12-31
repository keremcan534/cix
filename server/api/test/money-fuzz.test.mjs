// Many people moving money at once, in random order (docs/PARA_DENETIMI.md): top-ups, purchases, gifts, Çevir,
// bonds (requests, answers, bond gifts again in and out of the room, ends, the nightly end, blocks), the room owner's
// polls beside the room's gifts, Özel albüm unlocks, paid messages waiting for the streamer's answer (answers, quick
// replies, time running out), paid calls (rings, answers, both phones' beats, ends and the sweep on the same minute),
// Hemen Tanış (joins, paid and free matches, cards everyone presses at once, leaves racing a pairing, a leave that charges a first minute), the shop
// and the older apps' spends, room backgrounds and seat colours, staff's own items deleted while people buy them, items
// staff give and take back, Çantam, the call task, invites, founding a family, Para Çek (asked, cancelled, refused),
// a streamer without the gender check, whose earnings are not written, and one whose check comes and goes meanwhile
// (earning-rule.mjs), the weekly bonus (paid and taken back), Jeton Noktası sales, store refunds, API oyunları (a provider's bets, wins and
// bets given back, a rollback before its bet), Rüzgâr (its turns pay coins, gifts
// and items at once; an item given on), the web store (orders, custom amounts with their gift coins, the mock
// provider's payments with their webhooks now, late and in copies, the buyer's page asking the provider, the
// provider's refunds and chargebacks, staff's actions with two people and recoveries of spent coins), with some
// requests sent twice at the same moment. Whatever the order: a request answers only as its label says (LABELS),
// every label goes through at least once, and the harness's money
// checks after this file (money-check.mjs) must find every coin and diamond where the ledger says. Paying out real
// money (Para Çek paid, agency payouts, Anında bozdur) is in money-fuzz-prod.test.mjs: a server with test coins
// refuses it.
import { before, describe, test } from 'node:test';
import assert from 'node:assert/strict';
import crypto from 'node:crypto';

import { assertFuzz, runFuzz, seeded } from './fuzz-run.mjs';
import { rnd, startApi } from './harness.mjs';
import { kindSql } from '../coin-economy-rules.mjs';
import { signatureOf } from '../game-provider-rules.mjs';
import { weekStartOf } from '../host-bonus-rules.mjs';
import { SECRET, login, order, orderBody, setStore, settle, storeCall, until } from './web-store-kit.mjs';
import { DEFAULT_SETTINGS, customQuote } from '../web-store-rules.mjs';

// Locks of 0 days: gifted diamonds can leave at once, so Çevir and diamond sales run on them too.
const h = startApi({ LIVE_POLL_MS: '100', BOND_SWEEP_MS: '200', ROOM_XP_SWEEP_MS: '200', HOLD_SWEEP_MS: '200', CALL_SWEEP_MS: '200', AUTO_CHAT_SWEEP_MS: '0', HOST_BONUS_JOBS: '0', HOST_BONUS_TEST_CLOCK: '1', HOST_BONUS_TEST_MIN: '100', ROOM_BG_PREVIEW: '1', AUTO_MUTE_REFUSALS: '0', LOCK_DAYS_STORE: '0', LOCK_DAYS_JETON: '0', TEST_TOPUP_DAILY: '100000000', AGENCY_JOBS: '0', S3_ENDPOINT: 'https://acc.r2.cloudflarestorage.com', S3_BUCKET: 'media', S3_KEY: 'testkey', S3_SECRET: 'testsecret', S3_PUBLIC_URL: 'https://cdn.example.com', STORE_MOCK_SECRET: SECRET, STORE_RECONCILE_MS: '0', STORE_SETTINGS_CACHE_MS: '0', RATE_STORE_ORDERS: '1000', RATE_STORE_LOGIN: '1000' });
const { call, signUp } = h;
const q = async (sql, args) => (await h.sql.query(sql, args)).rows;
const ok = async (p, what) => {
  const [st, j] = await p;
  assert.equal(st, 200, `${what}: ${j.error}`);
  return j;
};

const { start: startSeed, random, pick } = seeded();
const OPS = Number(process.env.MONEY_FUZZ_OPS ?? 700);

/**
 * How each request may answer besides 200 (fuzz-run.mjs): anything else fails the run, and each must go through. `after`:
 * the requests it waits for, sent before it while it hasn't gone through.
 */
const LABELS = {
  'yükleme': { refuse: [] },
  'satın alma': { refuse: [] },
  'hediye': { refuse: [403, 409] },
  'iz tercihi': { refuse: [429] },
  'takip': { refuse: [403] },
  'özel albüm': { refuse: [403, 404, 409, 429] },
  'test hediyesi': { refuse: [409] },
  'çevir': { refuse: [409] },
  'bağ isteği': { refuse: [403, 409, 429] },
  'ilişki teklifi': { refuse: [403, 409, 429] },
  'bağ cevabı': { refuse: [403, 409, 410], after: ['bağ isteği'] },
  'bağ geri alma': { refuse: [403, 409], after: ['bağ isteği'] },
  'bağ hediyesi': { refuse: [403, 409], after: ['yükleme', 'bağ isteği', 'bağ cevabı'] },
  'anket kapatma': { refuse: [409] },
  'anket': { refuse: [409, 429] },
  'engel': { refuse: [] },
  'bağ bitirme': { refuse: [409], after: ['bağ isteği', 'bağ cevabı'] },
  // 400: the same text a third time in a row.
  'mesaj': { refuse: [400, 403, 409, 429] },
  'hazır cevap': { refuse: [403, 429], after: ['mesaj'] },
  'ücretli fotoğraf': { refuse: [403, 429] },
  'fotoğraf açma': { refuse: [403, 409, 410], after: ['yükleme', 'ücretli fotoğraf'] },
  'geri alma': { refuse: [409, 429], after: ['mesaj'] },
  'mağaza': { refuse: [409, 429] },
  // Mağaza hediyesi: 403 blocked (engel races it), 409 too far ahead or not enough coins.
  'mağaza hediyesi': { refuse: [403, 409, 429] },
  'jeton noktası satışı': { refuse: [] },
  'elmas bozdurma': { refuse: [409], never: true },
  'VIP koruma dönemi': { refuse: [409] },
  'yönetim yüklemesi': { refuse: [] },
  'tanıtım jetonu': { refuse: [] },
  'yükleme geri alma': { refuse: [409], after: ['yönetim yüklemesi'] },
  'toptan üretim': { refuse: [] },
  // 409: taken back already, or all of it sold on.
  'toptan geri alma': { refuse: [409], after: ['toptan üretim'] },
  'iade': { refuse: [409], after: ['satın alma'] },
  'api bahis': { refuse: [402, 409] },
  'api kazanç': { refuse: [409], after: ['api bahis'] },
  'api geri ödeme': { refuse: [409], after: ['api bahis'] },
  'api rastgele geri ödeme': { refuse: [409] },
  'api geç bahis': { refuse: [409], never: true },
  'rüzgâr': { refuse: [402, 429] },
  // 409: today's is used already.
  'rüzgâr ücretsiz': { refuse: [409, 429] },
  // 404: the one it goes to has blocked the giver (engel races it), answered as an ID nobody has.
  'rüzgâr hediye etme': { refuse: [403, 404, 409, 429], after: ['rüzgâr'] },
  'arama': { refuse: [403, 409, 429] },
  'arama açma': { refuse: [409], after: ['arama'] },
  'arama dakikası': { refuse: [], after: ['arama', 'arama açma'] },
  'arama bitirme': { refuse: [], after: ['arama'] },
  'arama görevi': { refuse: [409, 429] },
  // 409: in a call already, or the coins for a paid match's first minute missing (before waiting, or as paired).
  'eşleşme': { refuse: [409, 429] },
  'eşleşme durumu': { refuse: [] },
  'eşleşmeden çıkış': { refuse: [], after: ['eşleşme'] },
  // Goes through only when the leave charged the first minute itself (fuzzCall below). Only three men pay: one of them must
  // be out of a call.
  'eşleşme ilk dakikası': { refuse: [], after: ['arama bitirme'] },
  // 409: another woman was first, he left or found somebody else, or his coins went meanwhile.
  'eşleşmeye katılma': { refuse: [409, 429], after: ['arama bitirme'] },
  'erkeğin karta basması': { refuse: [409, 429], after: ['arama bitirme'] },
  'Çantam': { refuse: [403, 409, 429], after: ['arama görevi'] },
  'eski uygulama harcaması': { refuse: [409] },
  'davet kodu': { refuse: [409, 429] },
  'davet geri alma': { refuse: [409], after: ['davet kodu'] },
  'aile kurma': { refuse: [409] },
  'oda arka planı': { refuse: [409, 429] },
  'arka plan silme': { refuse: [404, 429] },
  'arka plan geri': { refuse: [429] },
  'koltuk rengi': { refuse: [409, 429] },
  // 400: deleted before (the phone's list is old); 409: being deleted now, deleted while it waited, the room has it.
  'yönetici eşyası': { refuse: [400, 409, 429] },
  'yönetici koltuk rengi': { refuse: [400, 409, 429] },
  // 404: the other of two sent at once deleted it.
  'eşya silme': { refuse: [404] },
  'ürün verme': { refuse: [409] },
  'ürün geri alma': { refuse: [409], after: ['ürün verme'] },
  'çekim talebi': { refuse: [409] },
  'çekim iptali': { refuse: [409], after: ['çekim talebi'] },
  'çekim reddi': { refuse: [409], after: ['çekim talebi'] },
  'çekim ödemesi (test parası)': { refuse: [409], never: true, after: ['çekim talebi'] },
  'bonus haftası': { refuse: [429] },
  'bonus ödeme': { refuse: [409, 429] },
  'bonus geri alma': { refuse: [409, 429] },
  // Web mağazası. 409: a price the page showed before (price_changed), the cap on open orders, a day's limit; 429: the
  // orders of an hour, failed payments of a day.
  'web sipariş': { refuse: [409, 429] },
  'web büyük sipariş': { refuse: [409, 429] },
  'web ödeme': { refuse: [], after: ['web sipariş'] },
  'web sipariş durumu': { refuse: [], after: ['web sipariş'] },
  'web sağlayıcı iadesi': { refuse: [], after: ['web sipariş', 'web ödeme'] },
  // 409: another action waits on the order, or the order moved on (paid, refunded, closed) since it was read.
  'web işlem isteği': { refuse: [409], after: ['web sipariş'] },
  'web işlem onayı': { refuse: [409], after: ['web sipariş', 'web ödeme', 'web işlem isteği'] },
  // 409: the same, or the coins it asked for were taken back meanwhile.
  'web geri alma': { refuse: [409] },
};

describe('Para: aynı anda rastgele işlemler', () => {
  // Elmas bozdurma alt sınırı (Canlı ayarlar › sell_min_usd, 10 USD) off for the whole file: the sales here are of
  // 1.000 diamonds or so and test other rules (the limit itself: sell-min.test.mjs).
  before(() => h.setLive({ sell_min_usd: 0 }));
  test(`${OPS} işlem, 8'er 8'er aynı anda: her cevap beklenen, her işlem türü geçer, para yerinde kalır`, async () => {
    const admin = await signUp('Yönetici');
    await q("UPDATE users SET role = 'admin' WHERE id = $1", [admin.user.id]);
    const people = await Promise.all(Array.from({ length: 10 }, (_, i) => signUp(`Kişi ${i}`)));
    // Half of them are women whose accounts are older than the days to pick an agency, so streamers the centre holds
    // (streamer-rule.mjs), who may take money out; the others are men: a message or a call from a man to one of them is
    // paid, and the message waits for an answer.
    const women = people.slice(0, 5);
    const men = people.slice(5);
    await h.sql.query("UPDATE users SET gender = CASE WHEN id = ANY($1::uuid[]) THEN 'Kadın' ELSE 'Erkek' END WHERE id = ANY($2::uuid[])", [women.map((x) => x.user.id), people.map((x) => x.user.id)]);
    // Diamonds to ask out (Para Çek takes at least 10.000).
    for (const w of women) await h.credit(w.user.id, 40_000, { currency: 'diamond' });
    const bank = await signUp('Jeton Noktası');
    await ok(call('POST', '/api/admin/jeton/bank', { user: bank.user.id, enabled: true }, admin.session), 'banka');
    await ok(call('POST', '/api/admin/jeton/wholesale', { bank: bank.user.id, coins: 500_000, paymentRef: 'DEKONT-1', ref: rnd(6) }, admin.session), 'toptan');
    for (const p of people) await ok(call('POST', '/api/wallet/test-topup', { amount: 10000, ref: rnd(6) }, p.session), 'yükleme');
    const room = (await ok(call('POST', '/api/rooms', { title: `Para ${rnd(2)}` }, people[0].session), 'oda')).room.id;
    // Half of them let everyone mark them at first (the default lets only the people they follow), so marks land.
    for (const p of people.slice(5)) await ok(call('PATCH', '/api/me/privacy', { marksFrom: 'everyone' }, p.session), 'iz tercihi');
    // Muzip hediyeler: Terlik Geldi! leaves Kırık Cam and Konfeti Topu cleans it (the panel's rules), beside Kaka Şakası
    // and Temizlik Suyu: two kinds, so a mark of one makes the other's gift a plain gift while cleans and blocks race them.
    await ok(call('POST', '/api/admin/gifts/update', { id: 'p8', enabled: true, mark: { role: 'leave', kind: 'kirik-cam', minutes: 60 } }, admin.session), 'terlik');
    await ok(call('POST', '/api/admin/gifts/update', { id: 'p9', enabled: true, mark: { role: 'clean', kind: 'kirik-cam' } }, admin.session), 'cam tamiri');
    // The shelf's gifts anyone may send (most are paused or for VIPs): Roket 1.999, and the like.
    // The mark gifts too (marks=2): a profile mark written, ended, kept (another kind shows) or cleaned in the gift's transaction
    // (profile-marks.mjs), refused before any coin moves when the receiver's Gizlilik doesn't let the sender.
    const gifts = (await ok(call('GET', '/api/catalog?gifts=2&marks=1&marks=2'), 'katalog')).gifts.filter((g) => !g.minSvip && g.price <= 3000);
    assert.ok(gifts.length >= 1);
    assert.ok(['k1', 'k2', 'p8', 'p9'].every((id) => gifts.some((g) => g.id === id && g.mark)), 'iz hediyeleri karışımda');
    const shop = [['fr-neon', 150], ['en-sparkle', 200], ['fr-silver', 800]];
    const other = (u) => {
      for (;;) {
        const x = pick(people);
        if (x !== u) return x;
      }
    };
    // VIP yükseltme koruma dönemi (vip-month.mjs): on at 1.000 coins; half of them VIP 4 (keep 100.000 since 4 Dec 2026) two days before their
    // evaluation with the month's keep loaded and not moved up, so it is offered to them (once each).
    const live0 = await ok(call('GET', '/api/admin/live-settings', null, admin.session), 'canlı ayarlar');
    await ok(call('POST', '/api/admin/live-settings', { changes: { vip_extend_price: 1000, vip_extend_offer_days: 15, heart_voice_level: 0, heart_video_level: 0, family_found_min_level: 0, family_found_min_days: 0, games_on: 1, games_min_wealth: 0, wind_min_wealth: 0, provider_min_bet: 0, host_weekly_bonus: { on: true, tiers: [{ from: 100, bonus: 50 }, { from: 1000, bonus: 300 }, { from: 5000, bonus: 1500 }] } }, reason: 'Para testi', baseV: live0.v, confirm: true }, admin.session), 'VIP koruma açık');
    // The message and call prices a newer app shows (it sends them; an old one, or 0 before the pair is read, is a
    // 409 price_changed when it would be paid, and nothing moves).
    const prices = Object.fromEntries(live0.settings.map((s) => [s.key, s.effective]));
    const shownDm = () => (random() < 0.5 ? {} : { price: random() < 0.7 ? prices.dm_price : pick([0, prices.dm_price + 5]) });
    const shownCall = (mode) => (random() < 0.5 ? {} : { price: random() < 0.7 ? prices[`call_${mode}_price`] : pick([0, prices[`call_${mode}_price`] - 1]) });
    for (const p of people.slice(0, 5)) {
      await q("UPDATE users SET svip_xp = 200000, vip_period_start = now() - interval '20 days', vip_eval_at = now() + interval '2 days', vip_period_level = 4, vip_first = false WHERE id = $1", [p.user.id]);
      await q("INSERT INTO vip_points (user_id, amount, source, at) VALUES ($1, 120000, 'test', now() - interval '1 day')", [p.user.id]);
    }
    // İlişki proposals need adults with accounts 3 days old (relationship-core.mjs); so are the women's streamer days.
    await h.sql.query("UPDATE users SET birth_date = '1990-01-01', created_at = now() - interval '10 days' WHERE id = ANY($1::uuid[])", [people.map((x) => x.user.id)]);
    const pendingBond = async () => (await q("SELECT id, a, b FROM bonds WHERE status = 'pending' ORDER BY random() LIMIT 1"))[0];
    // Bond gifts again (bonds.mjs): an ordinary gift between two who have that bond, at the price the shelf shows.
    const bondPrice = Object.fromEntries((await ok(call('GET', '/api/catalog?gifts=2&family=1'), 'katalog')).gifts.filter((g) => g.id.startsWith('bag-')).map((g) => [g.id, g.price]));
    const activeBond = async () => (await q("SELECT id, a, b, kind FROM bonds WHERE status = 'active' ORDER BY random() LIMIT 1"))[0];
    const personOf = (id) => people.find((p) => p.user.id === id);
    // Özel albüm (private-album.mjs): three of them are approved agency streamers with a photo each; the others open
    // their albums at the price the sheet showed (sometimes an old one), each once, beside everything else.
    const [ag] = await q("INSERT INTO agencies (code, name, level, status) VALUES ($1, 'Fuzz Ajans', 1, 'approved') RETURNING id", [`F${rnd(3).toUpperCase()}`]);
    const albumOwners = people.slice(1, 4);
    for (const o of albumOwners) {
      await h.sql.query("INSERT INTO agency_streamers (streamer_id, agency_id, method) VALUES ($1, $2, 'admin')", [o.user.id, ag.id]);
      await h.sql.query('INSERT INTO private_album_photos (user_id, url) VALUES ($1, $2)', [o.user.id, `https://cdn.example.com/private/${o.user.id}/a.jpg`]);
    }

    // Paid calls open at once (heart level 0, above) and a family may be founded by anyone; a bonus is paid from 100
    // diamonds on, so everyone's first gift reaches the first tier.
    const week = weekStartOf();
    const closeWeek = (days) => ['bonus haftası', 'POST', '/api/admin/host-bonus/run', { at: new Date(Date.now() + days * 86_400_000).toISOString() }, pick(bonusAdmins).session];
    const bonusAdmins = await Promise.all(['Bonus Bir', 'Bonus İki', 'Bonus Üç'].map((n) => h.account(n, 'admin')));
    const rooms = [[people[0], room]];
    for (const p of [people[1], people[6]]) rooms.push([p, (await ok(call('POST', '/api/rooms', { title: `Para ${rnd(2)}` }, p.session), 'oda')).room.id]);
    // Staff's own chat bubbles and seat colours (Yönetim › Mağaza), the deleted ones still listed (a phone's list is
    // old): bought while staff delete one, each owner refunded (shop-items.mjs), and add another in its place.
    const shopAdmin = await h.account('Mağaza Yöneticisi', 'admin');
    const own = [];
    const addOwn = async (kind) => {
      const body =
        kind === 'seat'
          ? { kind, name: `Fuzz Renk ${rnd(3)}`, price: 700, days: 0, look: { color: pick(['#3A5F8C', '#7A4E2D', '#2D7A4E']) } }
          : { kind, name: `Fuzz Balon ${rnd(3)}`, price: 400, days: 30, look: { colors: ['#0f172a', '#1e3a8a'] } };
      own.push({ ...(await ok(call('POST', '/api/admin/shop', body, shopAdmin.session), 'yönetici eşyası')).item, kind });
    };
    for (const kind of ['bubble', 'bubble', 'seat', 'seat']) await addOwn(kind);
    // The call task needs a video call of a minute today: one each (people of the mix in pairs), no money in it. Never
    // before midnight in Turkey: a run in the day's first minutes would find yesterday's call, and the task undone.
    for (let i = 0; i < people.length; i += 2)
      await q(
        `INSERT INTO calls (kind, mode, caller, callee, price, status, ref, created_at, started_at, ended_at, minutes, coins)
         SELECT 'call', 'video', $1, $2, 0, 'ended', $3, t, t, t + interval '2 minutes', 0, 0
           FROM (SELECT greatest(now() - interval '3 minutes', date_trunc('day', now() AT TIME ZONE 'Europe/Istanbul') AT TIME ZONE 'Europe/Istanbul') AS t) d`,
        [people[i].user.id, people[i + 1].user.id, rnd(6)],
      );
    // Hemen Tanış: three of the men used their free matches of the day an hour ago (long enough for the same pairs to
    // match again), so theirs are paid at once (he pays, the streamer earns); the other two still have theirs.
    for (const m of men.slice(0, 3))
      for (let i = 0; i < 3; i++)
        await q(
          `INSERT INTO calls (kind, mode, caller, callee, payer, free, max_seconds, status, ref, created_at, started_at, ended_at)
           VALUES ('match', 'voice', $1, $2, $2, true, 58, 'ended', $3, now() - interval '1 hour', now() - interval '1 hour', now() - interval '59 minutes')`,
          [women[i].user.id, m.user.id, rnd(6)],
        );
    // New accounts for the invites, each has been in a room (the invite pays then); the codes are older people's.
    const newcomers = await Promise.all(Array.from({ length: 8 }, (_, i) => signUp(`Yeni ${i}`)));
    for (const n of newcomers) await q("INSERT INTO presence_log (user_id, room, joined_at, left_at, seconds) VALUES ($1, $2, now() - interval '5 minutes', now() - interval '1 minute', 240)", [n.user.id, `oda-${room}`]);
    const codes = [];
    for (const p of people.slice(0, 4)) codes.push((await ok(call('GET', '/api/invite', null, p.session), 'davet kodu')).code);
    const WORDS = ['Yıldız', 'Deniz', 'Güneş', 'Rüzgar', 'Bahar', 'Kartal', 'Papatya', 'Orman', 'Dağlar', 'Nehir', 'Gökyüzü', 'Lale'];
    const familyName = () => `${pick(WORDS)} ${pick(WORDS)}`;
    const gift0 = gifts.find((g) => g.price >= 100 && !g.mark);
    for (let i = 0; i < people.length; i++) await ok(call('POST', '/api/gifts/send', { to: people[(i + 1) % people.length].user.id, giftId: gift0.id, count: 1, price: gift0.price, place: 'profile', ref: rnd(6) }, people[i].session), 'ilk hediye');

    // API oyunları (game-providers.mjs): the games on (no Cömertlik level to wait for), a provider and a game on;
    // everyone opened it once, and its server bets, pays wins (normal coins) and gives bets back, signed as a
    // provider signs them, beside everything else.
    const gp = await ok(call('POST', '/api/admin/games/provider', { id: 'fuzz', name: 'Fuzz Games', launchUrl: 'https://games.example.com/?t={token}', money: true, status: 'on' }, admin.session), 'sağlayıcı');
    await ok(call('POST', '/api/admin/games/game', { id: 'fuzz-slot', provider: 'fuzz', code: 'slot', name: 'Fuzz Slot', chance: false, status: 'on' }, admin.session), 'API oyunu');
    const gameToken = new Map();
    for (const p of people) gameToken.set(p.user.id, new URL((await ok(call('POST', '/api/games/launch', { game: 'fuzz-slot' }, p.session), 'API açılış')).url).searchParams.get('t'));
    // Rüzgâr Gülü (wind.mjs): its three wheels, everyone with the page open; a turn pays coins, gifts and items at once.
    for (const [id, kind, price] of [['sf27', 'frame', 499], ['se101', 'entry', 2_000], ['se98', 'entry', 2_000], ['sf68', 'frame', 1_299], ['se8', 'entry', 3_000], ['sf105', 'frame', 2_500]])
      await q('INSERT INTO shop_items (id, kind, name, price, days, min_vip, enabled, sort) VALUES ($1, $2, $1, $3, 30, 0, true, 1) ON CONFLICT (id) DO NOTHING', [id, kind, price]);
    await q("INSERT INTO custom_gifts (id, name, price, cat, icon_url) VALUES ('a28', 'Fuzz Zipi', 249, 'hot', 'https://x.test/a.png'), ('a25', 'Fuzz Otomobil', 5999, 'hot', 'https://x.test/b.png') ON CONFLICT (id) DO NOTHING");
    await q("INSERT INTO custom_gifts (id, builtin, price) VALUES ('c13', true, 2999) ON CONFLICT (id) DO NOTHING");
    await ok(call('POST', '/api/admin/games/provider', { id: 'ruzgar', status: 'on' }, admin.session), 'Rüzgâr');
    await ok(call('POST', '/api/admin/games/game', { id: 'ruzgar', status: 'on' }, admin.session), 'Rüzgâr oyunu');
    const windToken = new Map();
    for (const p of people) windToken.set(p.user.id, new URLSearchParams(new URL((await ok(call('POST', '/api/games/launch', { game: 'ruzgar' }, p.session), 'Rüzgâr açılış')).url).hash.slice(1)).get('token'));
    await until(async () => (await new Promise((r) => setTimeout(r, 400)), Object.values((await ok(call('POST', '/api/wind/open', { token: windToken.get(people[0].user.id) }), 'Rüzgâr çarkları')).arenas).every((a) => a.open)), 15_000);
    const signed = (label, body) => {
      const raw = JSON.stringify(body);
      const ts = String(Math.floor(Date.now() / 1000));
      return [label, 'POST', '/api/games/wallet/fuzz', raw, null, { 'x-timestamp': ts, 'x-signature': signatureOf(gp.secret, ts, raw) }];
    };
    /** Paid matches a leave was sent to 11 s in: call id → who left (the other one hangs it up, never the leaver). */
    const leftPaid = new Map();
    const gameRow = async (sql, args = []) => (await q(`SELECT user_id, tx_id, round_id FROM game_wallet_tx WHERE provider = 'fuzz' AND ${sql} ORDER BY random() LIMIT 1`, args))[0];

    // Web mağazası (web-store.mjs) with the mock provider: opened by staff (limits wide, the risk score out of the way:
    // they all come from one address), six of them signed in with the code the app shows. One more bought coins, spent
    // them, and the payment came back as a chargeback: a review waits with coins to take back from the start.
    const storeAdmins = await Promise.all(['Mağaza Bir', 'Mağaza İki', 'Mağaza Üç'].map((n) => h.account(n, 'admin')));
    await setStore(h, storeAdmins[0], {
      enabled: true,
      risk: { holdScore: 900, blockScore: 1000 },
      // The single-order limit fits "Daha fazla satın al" (from 100.001 jeton, about 25.300 TL); no ID check in the way.
      limits: { orderMaxKurus: 4_000_000, dailyKurus: 100_000_000, monthlyKurus: 1_000_000_000, newAccountDays: 0, ordersPerHour: 100, openOrdersMax: 20, ipOrdersPerHour: 10_000, failedPerDay: 100, kycMonthlyKurus: 0 },
    });
    const storePkgs = (await storeCall(h, 'GET', '/api/store/catalog'))[1].packages.filter((x) => x.priceKurus <= 50_000);
    assert.ok(storePkgs.length >= 2, 'web paketleri');
    const storeBuyers = [];
    for (const p of people.slice(2, 8)) {
      const b = { ...p, no: p.user.publicNo };
      storeBuyers.push({ ...b, cookie: await login(h, b) });
    }
    const spent = await signUp('Web Harcayan');
    await q("UPDATE users SET birth_date = '1990-01-01' WHERE id = $1", [spent.user.id]);
    const sb = { ...spent, no: spent.user.publicNo };
    sb.cookie = await login(h, sb);
    const first = await order(h, sb.cookie, storePkgs.find((x) => x.code === '500'), sb);
    await settle(h, sb.cookie, first.paymentId, 'paid');
    await until(async () => (await q("SELECT 1 FROM store_orders WHERE order_no = $1 AND status = 'credited'", [first.order.no])).length);
    for (const [sku, price] of shop.slice(0, 2)) await ok(call('POST', '/api/shop/buy', { sku, price, ref: rnd(6) }, spent.session), 'web jetonuyla mağaza');
    await settle(h, sb.cookie, first.paymentId, 'chargeback');
    await until(async () => (await q("SELECT 1 FROM store_reviews r JOIN store_orders o ON o.id = r.order_id WHERE o.order_no = $1 AND r.coins_missing > 0", [first.order.no])).length);
    await ok(call('POST', '/api/wallet/test-topup', { amount: 5000, ref: rnd(6) }, spent.session), 'yükleme');
    storeBuyers.push(sb);
    const storeHeaders = (b) => ({ cookie: b.cookie, 'x-store-request': '1' });
    const buyerOf = (id) => storeBuyers.find((b) => b.user.id === id);
    const webOrder = async (where) => (await q(`SELECT id, order_no, user_id, provider_ref, price_kurus, status FROM store_orders WHERE ${where} ORDER BY random() LIMIT 1`))[0];

    const MIX = [
      [8, ['yükleme'], async (u) => ['yükleme', 'POST', '/api/wallet/test-topup', { amount: pick([1000, 5000]), ref: rnd(6) }, u.session]],
      [6, ['satın alma'], async (u) => ['satın alma', 'POST', '/api/wallet/purchase', { platform: 'test', productId: pick(['coins_1000', 'coins_5000']), transactionId: rnd(8) }, u.session]],
      [16, ['hediye'], async (u) => {
        const g = pick(gifts);
        // Half in the room: its coins are the owner's room XP, added after the gift commits (room-xp-add.mjs).
        const where = random() < 0.5 ? { room } : { place: pick(['profile', 'chat']) };
        return ['hediye', 'POST', '/api/gifts/send', { to: other(u).user.id, giftId: g.id, count: 1, price: g.price, ...where, ref: rnd(6) }, u.session];
      }],
      // Profil izleri: who may mark me (everyone, the people I follow, nobody; the older switch too), and follows that
      // decide it, racing the marks.
      [2, ['iz tercihi'], async (u) => ['iz tercihi', 'PATCH', '/api/me/privacy', random() < 0.3 ? { profileMarks: random() < 0.5 } : { marksFrom: pick(['everyone', 'following', 'nobody']) }, u.session]],
      [2, ['takip'], async (u) => ['takip', 'POST', '/api/follow', { to: other(u).user.id, follow: random() < 0.7 }, u.session]],
      [4, ['özel albüm'], async () => {
        const o = pick(albumOwners);
        return ['özel albüm', 'POST', '/api/user/private-album/unlock', { user: o.user.id, price: random() < 0.15 ? 450 : 1000, ref: rnd(6) }, other(o).session];
      }],
      [6, ['test hediyesi'], async (u) => ['test hediyesi', 'POST', '/api/wallet/gift', { to: other(u).user.id, amount: 1 + Math.floor(random() * 500), ref: rnd(6) }, u.session]],
      [8, ['çevir'], async (u) => ['çevir', 'POST', '/api/wallet/exchange', { usdTry: 50.62, coinValueTl: 220, diamonds: pick([100, 500, 1000]), ref: rnd(6) }, u.session]],
      // Half the requests go from the room: accepted, their coins count there (room-gift.mjs), the room's row after the accounts.
      [5, ['bağ isteği'], async (u) => ['bağ isteği', 'POST', '/api/bonds/request', { to: other(u).user.id, kind: pick(['kardes', 'kanka']), ...(random() < 0.5 ? { room } : {}), ref: rnd(6) }, u.session]],
      // İlişki (relationships.mjs): a proposal, free (İlk Bağ) or with Kalbim Seninle held, answered by the same
      // routes as any bond; accepting one closes the two's other proposals (coins back) while gifts and ends race it.
      [3, ['ilişki teklifi'], async (u) => {
        const free = random() < 0.4;
        return ['ilişki teklifi', 'POST', '/api/bonds/request', { to: other(u).user.id, kind: 'cift', gift: free ? 'free' : 'bag-cift', ...(free ? {} : { price: bondPrice['bag-cift'] }), ...(random() < 0.5 ? { room } : {}), ref: rnd(6) }, u.session];
      }],
      [5, ['bağ cevabı'], async (u) => {
        // Nearly always the one asked answers; now and then someone else tries.
        const x = await pendingBond();
        return x ? ['bağ cevabı', 'POST', '/api/bonds/respond', { id: Number(x.id), accept: random() < 0.6 }, (random() < 0.9 ? personOf(x.b) : u).session] : null;
      }],
      [3, ['bağ geri alma'], async (u) => {
        const x = await pendingBond();
        return x ? ['bağ geri alma', 'POST', '/api/bonds/withdraw', { id: Number(x.id) }, (random() < 0.8 ? personOf(x.a) : u).session] : null;
      }],
      // Either side of an active bond sends its bond gift again (sometimes the wrong kind, refused), half of them in
      // the room (the bond's row held FOR SHARE beside the room's); now and then one ends it, racing the gifts.
      [5, ['bağ hediyesi'], async () => {
        const x = await activeBond();
        if (!x) return null;
        const [from, to] = random() < 0.5 ? [x.a, x.b] : [x.b, x.a];
        const giftId = random() < 0.9 ? `bag-${x.kind}` : x.kind === 'kanka' ? 'bag-kardes' : 'bag-kanka';
        const where = random() < 0.5 ? { room } : {};
        return ['bağ hediyesi', 'POST', '/api/gifts/send', { to, giftId, count: pick([1, 5, 10]), price: bondPrice[giftId], ...where, ref: rnd(6) }, personOf(from).session];
      }],
      // A bond nobody gifted for 40 days: the 200 ms sweep ends it (bond-life.mjs runBondDecay) while bond gifts and
      // ends race it. Not a wallet table: the bond's own days.
      [2, [], async () => {
        await q("UPDATE bonds SET gift_day = gift_day - 40, decayed_on = NULL WHERE id = (SELECT id FROM bonds WHERE status = 'active' ORDER BY random() LIMIT 1)");
        return null;
      }],
      // The room's owner opens or closes a poll while the room's gifts go on: rows that point at the room and at the
      // owner, whose foreign-key checks must never wait for a gift (send-locks.mjs, boss-seat.mjs bossGift).
      [3, ['anket kapatma', 'anket'], async () => {
        const [open] = await q('SELECT id FROM room_polls WHERE room_id = $1 AND closed_at IS NULL AND ends_at > now()', [room]);
        return open
          ? ['anket kapatma', 'POST', '/api/rooms/poll/close', { id: Number(open.id) }, people[0].session]
          : ['anket', 'POST', '/api/rooms/poll', { room, question: pick(['Bu akşam ne dinleyelim?', 'Kim kazanır?']), options: ['Bir', 'İki'], seconds: 300, live: true }, people[0].session];
      }],
      // A block between two people (a bond between them ends, told to nobody: bonds.mjs endBondOnBlock), then lifted.
      [2, ['engel'], async (u) => ['engel', 'POST', '/api/block', { to: other(u).user.id, block: random() < 0.6 }, u.session]],
      [1, ['bağ bitirme'], async () => {
        const x = await activeBond();
        return x ? ['bağ bitirme', 'POST', '/api/bonds/end', { id: Number(x.id) }, personOf(random() < 0.5 ? x.a : x.b).session] : null;
      }],
      // A message: paid (and held) from someone who isn't a streamer to one who is; from a streamer, an answer that
      // settles what waits for her. A quick reply (only a streamer's, only to someone who wrote: else refused).
      [8, ['mesaj'], async (u) => ['mesaj', 'POST', '/api/messages', { to: other(u).user.id, text: pick(['Selam', 'Merhaba, nasılsın?', '.']), ref: rnd(6), ...shownDm() }, u.session]],
      [2, ['hazır cevap'], async () => {
        // Mostly to a man who wrote to her. A refused one counts in her messages of the minute too: sent only at random,
        // they used those up and none went through.
        const wrote = "SELECT sender, recipient FROM messages WHERE sender = ANY($1::uuid[]) AND recipient = ANY($2::uuid[]) AND source NOT IN ('follow', 'call', 'ready') ORDER BY random() LIMIT 1";
        const [m] = random() < 0.7 ? await q(wrote, [men, women].map((x) => x.map((p) => p.user.id))) : [];
        return ['hazır cevap', 'POST', '/api/messages', { to: m?.sender ?? pick(men).user.id, quick: 1, ref: rnd(6) }, (m ? personOf(m.recipient) : pick(women)).session];
      }],
      // Ücretli fotoğraf (messages.mjs): an album owner (an approved streamer) sends one to anyone (to a non-payer: refused);
      // the recipient opens a locked one at its price (the mix often sends the same one twice at once); a message taken back (one that
      // carries money: refused) beside the answers that settle holds.
      [3, ['ücretli fotoğraf'], async () => {
        const o = pick(albumOwners);
        return ['ücretli fotoğraf', 'POST', '/api/messages', { to: random() < 0.8 ? pick(men).user.id : other(o).user.id, image: `https://cdn.example.com/dm/${o.user.id}/${rnd(6)}.jpg`, paid: true, ref: rnd(6) }, o.session];
      }],
      [4, ['fotoğraf açma'], async () => {
        const [m] = await q('SELECT id, recipient, paid_price FROM messages WHERE paid_price IS NOT NULL AND paid_opened_at IS NULL AND retracted_at IS NULL AND paid_until > now() ORDER BY random() LIMIT 1');
        return m ? ['fotoğraf açma', 'POST', '/api/messages/open', { id: Number(m.id), price: Number(m.paid_price) }, personOf(m.recipient).session] : null;
      }],
      [3, ['geri alma'], async () => {
        const [m] = await q("SELECT id, sender FROM messages WHERE created_at > now() - interval '2 minutes' AND retracted_at IS NULL ORDER BY random() LIMIT 1");
        return m && personOf(m.sender) ? ['geri alma', 'POST', '/api/messages/unsend', { id: Number(m.id) }, personOf(m.sender).session] : null;
      }],
      // The streamer answers someone who waits, sometimes while the time of that very message runs out.
      [5, ['mesaj'], async () => {
        const [x] = await q("SELECT message_id, payer, earner FROM message_holds WHERE status = 'pending' ORDER BY random() LIMIT 1");
        if (!x) return null;
        if (random() < 0.2) await q("UPDATE message_holds SET deadline_at = now() + interval '50 milliseconds' WHERE message_id = $1 AND status = 'pending'", [x.message_id]);
        return ['mesaj', 'POST', '/api/messages', { to: x.payer, text: `${pick(['Merhaba, nasılsın bugün?', 'Selam, ben de iyiyim', 'Teşekkürler, güzel geçti'])} ${pick(WORDS)}`, ref: rnd(6) }, personOf(x.earner).session];
      }],
      // A held message's time runs out now: the sweep gives its coins back, or pays an answer that came in time.
      [2, [], async () => {
        await q("UPDATE message_holds SET deadline_at = now() - interval '1 minute' WHERE message_id = (SELECT message_id FROM message_holds WHERE status = 'pending' ORDER BY random() LIMIT 1)");
        return null;
      }],
      [6, ['mağaza'], async (u) => {
        const [sku, price] = pick(shop);
        return ['mağaza', 'POST', '/api/shop/buy', { sku, price, ref: rnd(6) }, u.session];
      }],
      // Mağaza hediyesi (economy.mjs): an item bought for someone else, both accounts locked in id order while gifts,
      // refunds and their own buys race it.
      [4, ['mağaza hediyesi'], async (u) => {
        const [sku, price, days] = pick([['en-sparkle', 200, 7], ['fr-silver', 800, 30]]);
        return ['mağaza hediyesi', 'POST', '/api/shop/gift', { sku, to: other(u).user.id, price, days, ref: rnd(6) }, u.session];
      }],
      [4, ['jeton noktası satışı'], async (u) => ['jeton noktası satışı', 'POST', '/api/jeton/transfer', { to: u.user.id, coins: pick([500, 1500]), paymentRef: 'HAVALE-1', ref: rnd(6) }, bank.session]],
      // Refused on this play-money server (jeton.mjs: test coins never become TL); sold for real in money-fuzz-prod.test.mjs.
      [4, ['elmas bozdurma'], async () => ['elmas bozdurma', 'POST', '/api/jeton/sell-diamonds', { bank: bank.user.id, diamonds: pick([500, 1000]), ref: rnd(6) }, pick(women).session]],
      // Yönetim jeton yüklemesi: management's bank to a person, and a load taken back while they spend it.
      [3, ['VIP koruma dönemi'], async (u) => ['VIP koruma dönemi', 'POST', '/api/vip/extend', { price: random() < 0.15 ? 900 : 1000, ref: rnd(6) }, u.session]],
      [3, ['yönetim yüklemesi'], async (u) => ['yönetim yüklemesi', 'POST', '/api/admin/jeton/load', { bank: bank.user.id, to: u.user.id, coins: pick([500, 1500]), valueTl: 25, ref: rnd(6) }, admin.session]],
      // Tanıtım jetonu: free coins straight to a person, no bank in it; taken back like a load.
      [2, ['tanıtım jetonu'], async (u) => ['tanıtım jetonu', 'POST', '/api/admin/jeton/promo', { to: u.user.id, coins: pick([300, 1000]), note: 'Fuzz', ref: rnd(6) }, admin.session]],
      // Half the time a load whose coins wait in a pending bond request or a paid message (the take-back ends those and
      // takes their part too, while their answers and the sweeps race it).
      [2, ['yükleme geri alma'], async () => {
        const held = random() < 0.5
          ? await q(`SELECT DISTINCT l.transfer_id AS id FROM coin_lots l JOIN coin_transfers t ON t.id = l.transfer_id AND t.kind IN ('admin_load', 'promo') AND t.to_user = l.user_id
                      WHERE EXISTS (SELECT 1 FROM bonds b, jsonb_array_elements(b.held_lots) p WHERE b.status = 'pending' AND b.a = l.user_id AND (p->>'lot')::bigint = l.id)
                         OR EXISTS (SELECT 1 FROM message_holds m, jsonb_array_elements(m.held_lots) p WHERE m.status = 'pending' AND m.payer = l.user_id AND (p->>'lot')::bigint = l.id)
                      ORDER BY 1`)
          : [];
        const t = pick(held.length ? held : await q("SELECT id FROM coin_transfers WHERE kind IN ('admin_load', 'promo')"));
        return t ? ['yükleme geri alma', 'POST', '/api/admin/jeton/reverse', { transfer: Number(t.id) }, admin.session] : null;
      }],
      // Small wholesales (stock, at no price since 17 Dec 2026) and one of them taken back while the bank sells and loads:
      // never the first, big stock, which the sales above count on.
      [2, ['toptan üretim'], async () => ['toptan üretim', 'POST', '/api/admin/jeton/wholesale', { bank: bank.user.id, coins: pick([1000, 3000]), paymentRef: 'DEKONT-2', priceTl: 0, ref: rnd(6) }, admin.session]],
      [2, ['toptan geri alma'], async () => {
        const t = pick(await q("SELECT id FROM coin_transfers WHERE kind = 'wholesale' AND id > (SELECT min(id) FROM coin_transfers WHERE kind = 'wholesale')"));
        return t ? ['toptan geri alma', 'POST', '/api/admin/jeton/wholesale/reverse', { transfer: Number(t.id), reason: 'Fuzz' }, admin.session] : null;
      }],
      [3, ['iade'], async () => {
        const p = pick(await q("SELECT id FROM purchases WHERE status <> 'refunded'"));
        return p ? ['iade', 'POST', '/api/admin/purchases/refund', { purchase: Number(p.id) }, admin.session] : null;
      }],
      // API oyunları: a bet in a new round or one of the person's rounds; a win (0 too) of a round with a bet; a bet given
      // back whose round has no win; any bet given back (won or given back before: nothing moves; one never seen: a
      // tombstone), now and then a late bet with such a txId (refused).
      [5, ['api bahis'], async (u) => {
        const r = random() < 0.5 ? await gameRow("kind = 'debit' AND user_id = $1", [u.user.id]) : null;
        return signed('api bahis', { action: 'debit', token: gameToken.get(u.user.id), txId: rnd(6), roundId: r?.round_id ?? rnd(4), amount: pick([1, 50, 250]) });
      }],
      [4, ['api kazanç'], async () => {
        const d = await gameRow("kind = 'debit' AND state = 'ok'");
        return d ? signed('api kazanç', { action: 'credit', token: gameToken.get(d.user_id), txId: rnd(6), roundId: d.round_id, amount: pick([0, 10, 100, 500]) }) : null;
      }],
      [2, ['api geri ödeme'], async () => {
        const d = await gameRow("kind = 'debit' AND state = 'ok' AND NOT EXISTS (SELECT 1 FROM game_wallet_tx w WHERE w.provider = game_wallet_tx.provider AND w.user_id = game_wallet_tx.user_id AND w.round_id = game_wallet_tx.round_id AND w.kind = 'credit')");
        return d ? signed('api geri ödeme', { action: 'rollback', token: gameToken.get(d.user_id), txId: rnd(6), refTxId: d.tx_id }) : null;
      }],
      [2, ['api rastgele geri ödeme'], async (u) => {
        const d = random() < 0.8 ? await gameRow("kind = 'debit'") : null;
        return signed('api rastgele geri ödeme', { action: 'rollback', token: gameToken.get(d?.user_id ?? u.user.id), txId: rnd(6), refTxId: d?.tx_id ?? rnd(6) });
      }],
      [1, ['api geç bahis'], async (u) => {
        const t = await gameRow("state = 'tombstone'");
        // None yet: a bet never seen is given back first, which leaves one.
        if (!t) return signed('api rastgele geri ödeme', { action: 'rollback', token: gameToken.get(u.user.id), txId: rnd(6), refTxId: rnd(6) });
        return signed('api geç bahis', { action: 'debit', token: gameToken.get(t.user_id), txId: t.tx_id, roundId: rnd(4), amount: 50 });
      }],
      // Rüzgâr Gülü: a turn, ten or fifty of a wheel; an item just won given to someone.
      [6, ['rüzgâr'], async (u) => {
        const [arena, price] = pick([['kiyi', 100], ['acik', 250], ['okyanus', 550]]);
        const count = pick([1, 10, 50]);
        return ['rüzgâr', 'POST', '/api/wind/spin', { token: windToken.get(u.user.id), arena, count, stake: price * count, ref: rnd(6) }];
      }],
      // The day's free turn, there or used (one a day, wind.mjs spinFree).
      [2, ['rüzgâr ücretsiz'], async (u) => ['rüzgâr ücretsiz', 'POST', '/api/wind/spin', { token: windToken.get(u.user.id), arena: 'kiyi', count: 1, stake: 0, free: true, ref: rnd(6) }]],
      [2, ['rüzgâr hediye etme'], async () => {
        // One in five is any prize (given already, or a newer one of the same item came: refused); else one still to give.
        const any = random() < 0.2;
        const [w] = await q(
          `SELECT p.id, p.user_id FROM wind_prizes p
            WHERE $1 OR (p.given IS NULL AND EXISTS (SELECT 1 FROM entitlements e WHERE e.id = p.entitlement AND e.revoked_at IS NULL
              AND NOT EXISTS (SELECT 1 FROM entitlements n WHERE n.user_id = e.user_id AND n.sku = e.sku AND n.id > e.id AND n.revoked_at IS NULL)))
            ORDER BY random() LIMIT 1`,
          [any],
        );
        if (!w) return null;
        const to = pick(people.filter((p) => p.user.id !== w.user_id));
        return ['rüzgâr hediye etme', 'POST', '/api/wind/give', { token: windToken.get(w.user_id), prize: Number(w.id), to: to.user.publicNo }];
      }],
      // Paid calls (one-on-one.mjs): a man calls a streamer (he pays); she answers; a minute or more passes (the call's
      // own clock, not a wallet table) and both phones say they are still there at the same moment, while either
      // hangs up and the 200 ms sweep looks at the same call. Now and then a phone goes quiet: the sweep ends it.
      [6, ['arama'], async () => {
        const mode = pick(['voice', 'video']);
        return ['arama', 'POST', '/api/calls', { to: pick(women).user.id, mode, ref: rnd(6), ...shownCall(mode) }, pick(men).session];
      }],
      [6, ['arama açma'], async () => {
        const [k] = await q("SELECT id, callee FROM calls WHERE status = 'ringing' ORDER BY random() LIMIT 1");
        return k ? ['arama açma', 'POST', '/api/calls/answer', { id: Number(k.id) }, personOf(k.callee).session] : null;
      }],
      [6, ['arama dakikası'], async () => {
        const [k] = await q("SELECT id, caller, callee FROM calls WHERE status = 'live' ORDER BY random() LIMIT 1");
        if (!k) return null;
        await q("UPDATE calls SET started_at = started_at - make_interval(secs => $2), caller_seen = now(), callee_seen = now() WHERE id = $1 AND status = 'live'", [k.id, pick([12, 35, 61, 125])]);
        return [k.caller, k.callee].map((id) => ['arama dakikası', 'POST', '/api/calls/beat', { id: Number(k.id) }, personOf(id).session]);
      }],
      [4, ['arama bitirme', 'arama dakikası'], async () => {
        const [k] = await q("SELECT id, caller, callee FROM calls WHERE status IN ('ringing', 'live') ORDER BY random() LIMIT 1");
        if (!k) return null;
        const left = leftPaid.get(Number(k.id));
        const [a, b] = (left ? left === k.callee : random() < 0.5) ? [k.caller, k.callee] : [k.callee, k.caller];
        return [['arama bitirme', 'POST', '/api/calls/end', { id: Number(k.id) }, personOf(a).session], ['arama dakikası', 'POST', '/api/calls/beat', { id: Number(k.id) }, personOf(b).session]];
      }],
      [2, [], async () => {
        await q("UPDATE calls SET caller_seen = now() - interval '40 seconds', started_at = started_at - interval '80 seconds' WHERE id = (SELECT id FROM calls WHERE status = 'live' ORDER BY random() LIMIT 1) AND status = 'live'");
        return null;
      }],
      // Hemen Tanış (one-on-one.mjs pairUp, POST /api/match/leave): anyone joins and waits or is paired; the pairs'
      // matches are beaten, charged, ended and swept by the call entries above. A waiting one leaves as someone joins
      // (the leave waits for a pairing under way, and ends a match it made); a just-paired one leaves while the other
      // phone beats (a match its phone never heard of: ended, free). And a paid one both phones beat past the first
      // minute's 10 s is left before 12 s: the leave charges that minute (to nobody's diamonds, under the 30 s to
      // earn), beside gifts, refunds, sales and the sweep on the same accounts.
      [8, ['eşleşme'], async (u) => ['eşleşme', 'POST', '/api/match/join', { mode: random() < 0.7 ? 'voice' : 'video' }, u.session]],
      [2, ['eşleşme durumu'], async () => {
        const [x] = await q('SELECT user_id FROM match_queue ORDER BY random() LIMIT 1');
        return ['eşleşme durumu', 'POST', '/api/match/state', null, (x ? personOf(x.user_id) : pick(people)).session];
      }],
      [3, ['eşleşmeden çıkış', 'eşleşme'], async () => {
        const [x] = await q('SELECT user_id, mode, gender FROM match_queue ORDER BY random() LIMIT 1');
        if (!x) return null;
        const out = ['eşleşmeden çıkış', 'POST', '/api/match/leave', null, personOf(x.user_id).session];
        return random() < 0.7 ? [['eşleşme', 'POST', '/api/match/join', { mode: x.mode }, pick(x.gender === 'Kadın' ? men : women).session], out] : out;
      }],
      [3, ['eşleşmeden çıkış', 'arama dakikası'], async () => {
        const [k] = await q("SELECT id, caller, callee FROM calls WHERE kind = 'match' AND status = 'live' AND started_at > now() - interval '11 seconds' ORDER BY random() LIMIT 1");
        if (!k) return null;
        const [a, b] = random() < 0.5 ? [k.caller, k.callee] : [k.callee, k.caller];
        return [['eşleşmeden çıkış', 'POST', '/api/match/leave', null, personOf(a).session], ['arama dakikası', 'POST', '/api/calls/beat', { id: Number(k.id) }, personOf(b).session]];
      }],
      [3, ['eşleşme ilk dakikası', 'arama dakikası', 'arama bitirme'], async () => {
        // 11 s in, both phones beat it just now: its first minute is owed (over 10 s), and the leave has until 12 s.
        // Each match is set back once and has one leaver; two workers setting one back at once: the first keeps it.
        const young = async () =>
          (
            await q(
              `UPDATE calls SET started_at = now() - interval '11 seconds', caller_seen = now(), callee_seen = now()
                WHERE id = (SELECT id FROM calls WHERE kind = 'match' AND status = 'live' AND price > 0 AND minutes = 0 AND id <> ALL($1::bigint[]) ORDER BY random() LIMIT 1)
                  AND status = 'live' AND minutes = 0
                RETURNING id, caller, callee`,
              [[...leftPaid.keys()]],
            )
          )[0];
        let k = await young();
        if (!k) {
          // None on now (the women are mostly in calls): a paying man and a woman free now join, as the mix's joins do.
          const [x] = await q(
            `SELECT w.id AS w, m.id AS m FROM unnest($1::uuid[]) AS w(id), unnest($2::uuid[]) AS m(id)
              WHERE NOT EXISTS (SELECT 1 FROM calls c WHERE c.status IN ('ringing', 'live') AND (w.id IN (c.caller, c.callee) OR m.id IN (c.caller, c.callee)))
                AND NOT EXISTS (SELECT 1 FROM calls c WHERE c.kind = 'match' AND c.created_at > now() - interval '10 minutes' AND w.id IN (c.caller, c.callee) AND m.id IN (c.caller, c.callee))
                AND NOT EXISTS (SELECT 1 FROM blocks b WHERE (b.blocker = w.id AND b.blocked = m.id) OR (b.blocker = m.id AND b.blocked = w.id))
              ORDER BY random() LIMIT 1`,
            [women.map((p) => p.user.id), men.slice(0, 3).map((p) => p.user.id)],
          );
          if (!x) {
            // Every pair met in the last 10 minutes (that keeps two apart): the ended ones' clock goes back, so they can again.
            await q("UPDATE calls SET created_at = created_at - interval '11 minutes' WHERE kind = 'match' AND status = 'ended' AND created_at > now() - interval '10 minutes'");
            return null;
          }
          for (const id of [x.w, x.m]) {
            const [st, j] = await call('POST', '/api/match/join', { mode: 'voice' }, personOf(id).session);
            assert.ok(LABELS['eşleşme'].refuse.concat(200).includes(st), `eşleşme: ${st} ${j.error}`);
          }
          k = await young();
          if (!k) return null;
        }
        if (leftPaid.has(Number(k.id))) return null;
        const [a, b] = random() < 0.5 ? [k.caller, k.callee] : [k.callee, k.caller];
        leftPaid.set(Number(k.id), a);
        // The other phone beats it at that moment, or hangs it up: one of the two ends charges the minute, once.
        const other = random() < 0.3 ? ['arama bitirme', 'POST', '/api/calls/end', { id: Number(k.id) }, personOf(b).session] : ['arama dakikası', 'POST', '/api/calls/beat', { id: Number(k.id) }, personOf(b).session];
        return [['eşleşme ilk dakikası', 'POST', '/api/match/leave', null, personOf(a).session, { leaving: Number(k.id) }], other];
      }],
      // Hemen Tanış's card (match-rings.mjs): every woman presses at once, now and then as he leaves or as one of them joins
      // the queue: one match at most, its minutes charged by the call entries above.
      [4, ['eşleşmeye katılma'], async () => {
        let [r] = await q("SELECT r.id, r.user_id, r.mode FROM match_rings r JOIN match_queue m ON m.user_id = r.user_id WHERE r.ended_at IS NULL AND m.gender = 'Erkek' ORDER BY random() LIMIT 1");
        if (!r) {
          // Nobody waits with a card: a man who is free starts to (the limit against raining cards looks 10 minutes back).
          const [m] = await q("SELECT m.id FROM unnest($1::uuid[]) AS m(id) WHERE NOT EXISTS (SELECT 1 FROM calls c WHERE c.status IN ('ringing', 'live') AND m.id IN (c.caller, c.callee)) ORDER BY random() LIMIT 1", [men.map((p) => p.user.id)]);
          if (!m) return null;
          await q("UPDATE match_rings SET created_at = created_at - interval '11 minutes' WHERE user_id = $1 AND ended_at IS NOT NULL", [m.id]);
          await q("UPDATE calls SET created_at = created_at - interval '11 minutes' WHERE kind = 'match' AND status = 'ended' AND created_at > now() - interval '10 minutes' AND $1 IN (caller, callee)", [m.id]);
          const [st, j] = await call('POST', '/api/match/join', { mode: random() < 0.7 ? 'voice' : 'video' }, personOf(m.id).session);
          assert.ok(LABELS['eşleşme'].refuse.concat(200).includes(st), `eşleşme: ${st} ${j.error}`);
          [r] = await q('SELECT id, user_id, mode FROM match_rings WHERE user_id = $1 AND ended_at IS NULL', [m.id]);
          if (!r) return null;
        }
        const out = women.map((w) => ['eşleşmeye katılma', 'POST', '/api/match/accept', { ring: Number(r.id) }, w.session]);
        const x = random();
        if (x < 0.2) out.push(['eşleşmeden çıkış', 'POST', '/api/match/leave', null, personOf(r.user_id).session]);
        else if (x < 0.4) out.push(['eşleşme', 'POST', '/api/match/join', { mode: r.mode }, pick(women).session]);
        return out;
      }],
      // The other way round: a streamer waits, every man's app reads its card and all press at once, now and then as she
      // leaves or as another man joins the queue.
      [4, ['erkeğin karta basması'], async () => {
        let [r] = await q("SELECT r.id, r.user_id, r.mode FROM match_rings r JOIN match_queue m ON m.user_id = r.user_id WHERE r.ended_at IS NULL AND m.gender = 'Kadın' ORDER BY random() LIMIT 1");
        if (!r) {
          const [w] = await q("SELECT w.id FROM unnest($1::uuid[]) AS w(id) WHERE NOT EXISTS (SELECT 1 FROM calls c WHERE c.status IN ('ringing', 'live') AND w.id IN (c.caller, c.callee)) ORDER BY random() LIMIT 1", [women.map((p) => p.user.id)]);
          if (!w) return null;
          await q("UPDATE match_rings SET created_at = created_at - interval '11 minutes' WHERE user_id = $1 AND ended_at IS NOT NULL", [w.id]);
          await q("UPDATE calls SET created_at = created_at - interval '11 minutes' WHERE kind = 'match' AND status = 'ended' AND created_at > now() - interval '10 minutes' AND $1 IN (caller, callee)", [w.id]);
          const [st, j] = await call('POST', '/api/match/join', { mode: random() < 0.7 ? 'voice' : 'video' }, personOf(w.id).session);
          assert.ok(LABELS['eşleşme'].refuse.concat(200).includes(st), `eşleşme: ${st} ${j.error}`);
          [r] = await q('SELECT id, user_id, mode FROM match_rings WHERE user_id = $1 AND ended_at IS NULL', [w.id]);
          if (!r) return null;
        }
        const got = await Promise.all(men.map(async (m) => [m, (await call('GET', '/api/calls/current?rings=1&meet=1', null, m.session))[1].rings?.find((x) => x.id === Number(r.id))]));
        const out = got.map(([m, card]) => ['erkeğin karta basması', 'POST', '/api/match/accept', { ring: Number(r.id), price: card?.cost.price }, m.session]);
        const x = random();
        if (x < 0.2) out.push(['eşleşmeden çıkış', 'POST', '/api/match/leave', null, personOf(r.user_id).session]);
        else if (x < 0.4) out.push(['eşleşme', 'POST', '/api/match/join', { mode: r.mode }, pick(men).session]);
        return out;
      }],
      // The call task (call-log.mjs): reward coins and a gift into Çantam, once a day each; that gift sent from the bag.
      [2, ['arama görevi'], async (u) => ['arama görevi', 'POST', '/api/me/call-task/claim', {}, u.session]],
      [4, ['Çantam'], async () => {
        const [x] = await q("SELECT user_id FROM backpack_items WHERE gift_id = 'g2' AND count > 0 ORDER BY random() LIMIT 1");
        const from = x && personOf(x.user_id);
        // Two sends of the same last gift at once: one goes, the other finds the bag empty.
        const one = () => ['Çantam', 'POST', '/api/backpack/send', { to: other(from).user.id, giftId: 'g2', count: 1, room, ref: rnd(6) }, from.session];
        return from ? (random() < 0.3 ? [one(), one()] : one()) : null;
      }],
      // What older apps send for an item: the server makes it a purchase at its own price.
      [4, ['eski uygulama harcaması'], async (u) => {
        const [reason, amount] = pick([['Mağaza: Ses Halkası', 150], ['Mağaza: Işıltı', 200], ['Mağaza: Gümüş Kristal', 800], ['Çıkartma paketi: Aşk', 80], ['Mikrofon efekti: Neon Halka', 500], ['Rütbe: Şövalye (30 gün)', 15_000]]);
        return ['eski uygulama harcaması', 'POST', '/api/wallet/spend', { amount, reason, ref: rnd(6) }, u.session];
      }],
      // Arkadaşını Getir: new accounts that have been in a room enter someone's code (both get coins); staff take a
      // fake one's coins back while they are being spent.
      [3, ['davet kodu'], async () => ['davet kodu', 'POST', '/api/invite/redeem', { code: pick(codes) }, pick(newcomers).session]],
      [2, ['davet geri alma'], async () => {
        const [r] = await q("SELECT invitee_id FROM referrals WHERE status = 'paid' ORDER BY random() LIMIT 1");
        return r ? ['davet geri alma', 'POST', '/api/admin/referrals/revoke', { invitee: r.invitee_id, reason: 'Sahte hesap' }, admin.session] : null;
      }],
      [2, ['aile kurma'], async (u) => ['aile kurma', 'POST', '/api/families', { name: familyName(), price: 5000, ref: rnd(6) }, u.session]],
      // A room's owner buys a background (30 days) or a seat colour (for good) for it, sometimes at an old price.
      [3, ['oda arka planı'], async () => {
        const [owner, id] = pick(rooms);
        const [sku, price] = pick([['rb-yildiz', 600], ['rb-neon', 900], ['rb-teras', 1200]]);
        return ['oda arka planı', 'POST', '/api/rooms/decor/buy', { room: id, sku, price: random() < 0.1 ? price - 100 : price, ref: rnd(6) }, owner.session];
      }],
      // Staff delete a background people are buying (each holder's unused part refunded) and bring it back.
      [1, ['arka plan silme', 'arka plan geri'], async () =>
        random() < 0.5 ? ['arka plan silme', 'POST', '/api/admin/room-bgs/delete', { id: 'rb-teras' }, admin.session] : ['arka plan geri', 'POST', '/api/admin/room-bgs/reset', { id: 'rb-teras' }, admin.session]],
      [3, ['koltuk rengi'], async () => {
        const [owner, id] = pick(rooms);
        return ['koltuk rengi', 'POST', '/api/rooms/seat-color', { room: id, color: pick(['lila', 'gumus', 'pembe', 'kirmizi', 'yesil', 'turkuaz']), price: random() < 0.1 ? 1500 : 2000, days: 0, ref: rnd(6) }, owner.session];
      }],
      // Staff's own: a bubble for 30 days, a seat colour for a room, and a delete racing them (a purchase under way is
      // refunded with the owners, a later one refused with nothing taken; the end checks: nobody keeps a deleted one).
      [3, ['yönetici eşyası'], async (u) => {
        const x = pick(own.filter((y) => y.kind === 'bubble'));
        return ['yönetici eşyası', 'POST', '/api/shop/buy', { sku: x.id, price: x.price, days: x.days, ref: rnd(6) }, u.session];
      }],
      [2, ['yönetici koltuk rengi'], async () => {
        const [owner, id] = pick(rooms);
        const x = pick(own.filter((y) => y.kind === 'seat'));
        return ['yönetici koltuk rengi', 'POST', '/api/rooms/seat-color', { room: id, color: x.id, price: x.price, days: 0, ref: rnd(6) }, owner.session];
      }],
      [2, ['eşya silme'], async (u) => {
        const kind = pick(['bubble', 'seat']);
        const x = pick(own.filter((y) => y.kind === kind && !y.gone));
        x.gone = true;
        await addOwn(kind);
        const del = ['eşya silme', 'POST', '/api/admin/shop/delete', { id: x.id }, shopAdmin.session];
        // Someone buys it at the same moment.
        const [owner, room] = pick(rooms);
        const buy =
          kind === 'seat'
            ? ['yönetici koltuk rengi', 'POST', '/api/rooms/seat-color', { room, color: x.id, price: x.price, days: 0, ref: rnd(6) }, owner.session]
            : ['yönetici eşyası', 'POST', '/api/shop/buy', { sku: x.id, price: x.price, days: x.days, ref: rnd(6) }, u.session];
        return pick([[del, buy], [buy, del], [del]]);
      }],
      // Staff give an item (no coins) and take one back while its owner buys the same kind.
      [2, ['ürün verme'], async (u) => ['ürün verme', 'POST', '/api/admin/economy/grant', { userId: u.user.id, sku: pick(['fr-neon', 'en-sparkle', 'fr-silver']), days: 7, reason: 'Destek telafisi', ref: rnd(6) }, admin.session]],
      [2, ['ürün geri alma'], async () => {
        const [e] = await q('SELECT id FROM entitlements WHERE revoked_at IS NULL ORDER BY random() LIMIT 1');
        return e ? ['ürün geri alma', 'POST', '/api/admin/economy/revoke', { id: Number(e.id), reason: 'Yanlış verildi' }, admin.session] : null;
      }],
      // Para Çek: the diamonds leave with the request; cancelled by the person or refused by staff (often at the same
      // moment) they come back once. Paying it is refused here, whatever the order: the server has test coins.
      [4, ['çekim talebi'], async () => {
        const w = pick(women);
        return ['çekim talebi', 'POST', '/api/wallet/withdraw', { diamonds: pick([10_000, 15_000]), method: 'other', details: { holder: 'Ada Yılmaz', account: `hesap ${w.user.publicNo}` }, ref: rnd(6) }, w.session];
      }],
      [5, ['çekim iptali', 'çekim reddi'], async () => {
        const [x] = await q("SELECT id, user_id FROM withdrawals WHERE status = 'pending' ORDER BY random() LIMIT 1");
        if (!x) return null;
        const cancel = ['çekim iptali', 'POST', '/api/wallet/withdrawals/cancel', { id: Number(x.id) }, personOf(x.user_id).session];
        const reject = ['çekim reddi', 'POST', '/api/admin/withdrawals/decide', { id: Number(x.id), approve: false, note: 'Bilgiler eksik' }, admin.session];
        return pick([[cancel, reject], [reject, cancel], [cancel], [reject]]);
      }],
      [1, ['çekim ödemesi (test parası)'], async () => {
        const [x] = await q("SELECT id FROM withdrawals WHERE status = 'pending' ORDER BY random() LIMIT 1");
        if (!x) return null;
        return [['start', { id: Number(x.id) }], ['decide', { id: Number(x.id), approve: true, note: 'Havale' }]].map(([step, body]) => ['çekim ödemesi (test parası)', 'POST', `/api/admin/withdrawals/${step}`, body, admin.session]);
      }],
      // Yayıncı haftalık bonusu: the week that is on now closes by the test clock and pays who reached a tier; a week
      // marked closed while the bonus was off is paid by staff (only who got none yet); staff take a bonus back.
      [2, ['bonus haftası'], async () => closeWeek(pick([7, 7, 14]))],
      [2, ['bonus ödeme'], async () => {
        if (!(await q('UPDATE host_bonus_runs SET is_on = false WHERE week_start = $1 AND done_at IS NOT NULL RETURNING 1', [week])).length) return closeWeek(7);
        return ['bonus ödeme', 'POST', '/api/admin/host-bonus/pay', { week, reason: 'Ayar kapalı kalmıştı' }, pick(bonusAdmins).session];
      }],
      [2, ['bonus geri alma'], async () => {
        const [x] = await q('SELECT id FROM host_bonuses WHERE reversed_at IS NULL ORDER BY random() LIMIT 1');
        return x ? ['bonus geri alma', 'POST', '/api/admin/host-bonus/reverse', { id: Number(x.id), reason: 'Hileli hediye' }, pick(bonusAdmins).session] : closeWeek(7);
      }],
      // Web mağazası: orders (some with the price a page showed before: 409, nothing opens); the mock provider's answers
      // with their webhooks (now, late, in copies, some for less than the price: held for staff); the buyer's page asking
      // the provider while its webhooks arrive; the provider's own refunds and chargebacks; staff's actions, approved by a
      // second person (sometimes two at the same moment); taking back coins a refund found spent.
      [5, ['web sipariş'], async () => {
        const b = pick(storeBuyers);
        const p = pick(storePkgs);
        return ['web sipariş', 'POST', '/api/store/orders', orderBody(p, b, random() < 0.1 ? { priceKurus: p.priceKurus - 100 } : {}), null, storeHeaders(b)];
      }],
      // Daha fazla satın al: a typed amount priced by the server, with its gift coins (some with a stale quote: 409).
      [2, ['web büyük sipariş'], async () => {
        const b = pick(storeBuyers);
        const coins = 100_001 + Math.floor(random() * 50_000);
        const x = customQuote(DEFAULT_SETTINGS.custom, 100_000_000, { coins });
        const p = { code: 'custom', coins, priceKurus: x.priceKurus - (random() < 0.1 ? 100 : 0), currency: 'TRY', bonusCoins: x.bonusCoins };
        return ['web büyük sipariş', 'POST', '/api/store/orders', orderBody(p, b), null, storeHeaders(b)];
      }],
      [5, ['web ödeme'], async () => {
        const o = await webOrder("status = 'pending' AND provider_ref IS NOT NULL");
        if (!o) return null;
        const outcome = pick(['paid', 'paid', 'paid', 'failed', 'pending']);
        const body = { id: o.provider_ref, outcome, webhook: pick(['now', 'now', 'late', 'none']), copies: pick([1, 1, 2, 5]), variants: pick([1, 2]), delayMs: pick([20, 200]) };
        if (outcome === 'paid' && random() < 0.1) body.amountKurus = Number(o.price_kurus) - 100;
        return ['web ödeme', 'POST', '/api/store/mock/settle', body, null, storeHeaders(buyerOf(o.user_id))];
      }],
      [2, ['web sipariş durumu'], async () => {
        const o = await webOrder("status IN ('pending', 'credited', 'held')");
        return o ? ['web sipariş durumu', 'GET', `/api/store/order?no=${o.order_no}`, null, null, storeHeaders(buyerOf(o.user_id))] : null;
      }],
      [2, ['web sağlayıcı iadesi'], async () => {
        const o = await webOrder("status = 'credited'");
        if (!o) return null;
        const body = { id: o.provider_ref, outcome: pick(['refund', 'chargeback']), webhook: pick(['now', 'late']), copies: pick([1, 2]), delayMs: 100 };
        return ['web sağlayıcı iadesi', 'POST', '/api/store/mock/settle', body, null, storeHeaders(buyerOf(o.user_id))];
      }],
      [3, ['web işlem isteği'], async () => {
        const o = await webOrder("status IN ('credited', 'held', 'pending', 'failed')");
        if (!o) return null;
        const kind = pick({ credited: ['refund', 'refund', 'refund_external', 'chargeback'], held: ['release', 'release', 'refund'], pending: ['close', 'credit'], failed: ['credit'] }[o.status]);
        return ['web işlem isteği', 'POST', '/api/admin/store/actions/request', { orderNo: o.order_no, kind, reason: 'Müşteri destek kaydı' }, pick(storeAdmins).session];
      }],
      [4, ['web işlem onayı'], async () => {
        const [a] = await q("SELECT id, requested_by FROM store_actions WHERE status = 'pending' AND decided_by IS NULL ORDER BY random() LIMIT 1");
        if (!a) return null;
        const others = storeAdmins.filter((x) => x.user.id !== a.requested_by);
        const decide = (x) => ['web işlem onayı', 'POST', '/api/admin/store/actions/decide', { id: Number(a.id), approve: random() < 0.85 }, x.session];
        return random() < 0.3 ? others.map(decide) : decide(pick(others));
      }],
      [2, ['web geri alma'], async () => {
        const [r] = await q(
          `SELECT r.id, o.order_no, r.coins_missing - r.coins_recovered AS left FROM store_reviews r JOIN store_orders o ON o.id = r.order_id
            WHERE r.coins_missing > r.coins_recovered AND o.status IN ('refunded', 'chargeback') ORDER BY random() LIMIT 1`,
        );
        if (!r) return null;
        const left = Number(r.left);
        return ['web geri alma', 'POST', '/api/admin/store/actions/request', { orderNo: r.order_no, kind: 'recover', reviewId: Number(r.id), amount: pick([left, Math.ceil(left / 2)]), reason: 'Harcanan jetonlar geri alınıyor' }, pick(storeAdmins).session];
      }],
    ].map(([w, labels, build]) => ({ w, labels, build }));

    // A leave sent to a match set 11 s back goes through only once it charged that first minute itself (the other
    // phone's hang-up, the beats and the sweep take some first): until one has, the run sends it again. Only the leave
    // ends such a match by its leaver 11 to 12 s in: its hang-ups come from the other phone, and an end already under
    // way when it was set back has an earlier clock (under 11 s).
    let leaveCharged = 0;
    const fuzzCall = async (method, path, body, session, { leaving, ...headers } = {}) => {
      const [st, j] = await call(method, path, body, session, headers);
      if (!leaving || st !== 200) return [st, j];
      const [k] = await q(
        `SELECT 1 FROM calls WHERE id = $1 AND status = 'ended' AND end_reason = 'hangup' AND ended_by = $2 AND minutes = 1
            AND ended_at >= started_at + interval '11 seconds' AND ended_at < started_at + interval '12 seconds'`,
        [leaving, leftPaid.get(leaving)],
      );
      if (k) leaveCharged++;
      return [st, { ...j, replay: !k }];
    };
    // Doğrulamasız yayıncının kazancı (earning-rule.mjs): its day has begun (written straight in: the panel takes only a
    // day to come). Two women never verify, two did, and the last one's check is approved and taken back all along.
    await q('INSERT INTO live_settings (batch, key, value, reason, set_by) VALUES ($1, $2, $3, $4, $5)', [crypto.randomUUID(), 'woman_earn_from', JSON.stringify('2026-12-01'), 'Para testi', admin.user.id]);
    await until(async () => (await ok(call('GET', '/api/admin/verify/unverified', null, admin.session), 'kazanç kuralı')).on);
    const verified = (ids, yes) => q('UPDATE users SET woman_verified_at = CASE WHEN $2 THEN now() END WHERE id = ANY($1::uuid[])', [ids.map((w) => w.user.id), yes]);
    await verified([women[1], women[2]], true);
    let on = false;
    let flip = Promise.resolve();
    const flips = setInterval(() => (flip = flip.then(() => verified([women[4]], (on = !on)))), 150);
    // Stopped whatever happens: left running, it would keep a failed run from ever ending.
    const result = await runFuzz({ call: fuzzCall, people, mix: MIX, labels: LABELS, ops: OPS, random, pick }).finally(() => clearInterval(flips));
    await flip;
    const { summary } = result;
    // A web store action done to its end is never left to luck either: every one of the run may have been turned down, or
    // its order moved on. The same requests as in the mix, answered by the same rules.
    const actionDone = async () => (await q("SELECT 1 FROM store_actions WHERE status = 'done' LIMIT 1")).length > 0;
    for (let i = 0; i < 60 && !(await actionDone()); i++) {
      for (const l of ['web sipariş', 'web ödeme', 'web işlem isteği', 'web işlem onayı']) {
        const made = await MIX.find((m) => m.labels.includes(l)).build(pick(people));
        for (const [label, method, path, body, session, headers] of !made ? [] : Array.isArray(made[0]) ? made : [made]) {
          const [st, j] = await fuzzCall(method, path, body, session, headers);
          assert.ok(st === 200 || LABELS[label].refuse.includes(st), `${label}: beklenmeyen ${st} ${JSON.stringify(j).slice(0, 200)}`);
        }
      }
    }
    // The web store's late webhooks land (sent at most 200 ms after their answer).
    await new Promise((r) => setTimeout(r, 1000));

    // What is still waiting ends now: bonds run out, and the sweeps settle them. Calls still on go quiet, and one more
    // after them, so the sweep's end of a paid call is never left to luck.
    const quiet = async () => {
      await q("UPDATE calls SET caller_seen = now() - interval '40 seconds' WHERE status IN ('ringing', 'live')");
      for (let i = 0; i < 50 && (await q("SELECT 1 FROM calls WHERE status IN ('ringing', 'live') LIMIT 1")).length; i++) await new Promise((r) => setTimeout(r, 100));
    };
    await quiet();
    const payer = await signUp('Son Arayan');
    await q("UPDATE users SET gender = 'Erkek' WHERE id = $1", [payer.user.id]);
    await ok(call('POST', '/api/wallet/test-topup', { amount: 5000, ref: rnd(6) }, payer.session), 'yükleme');
    // A gift to a streamer without the check (her earning isn't written), so the count below never waits for the mix.
    await ok(call('POST', '/api/gifts/send', { to: women[0].user.id, giftId: gift0.id, count: 1, price: gift0.price, place: 'profile', ref: rnd(6) }, payer.session), 'son hediye');
    // A paid message answered in time, and one nobody answers (its time is ended below). The one who answers is new too:
    // whoever was in the mix may have used up her messages of the minute.
    const answerer = await signUp('Son Yayıncı');
    await q("UPDATE users SET gender = 'Kadın', created_at = now() - interval '10 days', woman_verified_at = now() WHERE id = $1", [answerer.user.id]);
    for (const w of [answerer, women[2]]) await ok(call('POST', '/api/messages', { to: w.user.id, text: 'Merhaba, nasılsın bugün?', ref: rnd(6) }, payer.session), 'son mesaj');
    await ok(call('POST', '/api/messages', { to: payer.user.id, text: 'Selam, ben de iyiyim teşekkürler', ref: rnd(6) }, answerer.session), 'son cevap');
    const last = (await ok(call('POST', '/api/calls', { to: answerer.user.id, mode: 'voice', ref: rnd(6) }, payer.session), 'son arama')).call.id;
    await ok(call('POST', '/api/calls/answer', { id: last }, answerer.session), 'son arama açma');
    await q("UPDATE calls SET started_at = started_at - interval '90 seconds', caller_seen = caller_seen - interval '50 seconds' WHERE id = $1", [last]);
    await quiet();
    await q("UPDATE bonds SET expires_at = now() - interval '1 second' WHERE status = 'pending'");
    await q("UPDATE message_holds SET deadline_at = now() - interval '1 minute' WHERE status = 'pending'");
    for (let i = 0; i < 50; i++) {
      const [w] = await q(
        "SELECT (SELECT count(*) FROM bonds WHERE status = 'pending') + (SELECT count(*) FROM message_holds WHERE status = 'pending') AS n",
      );
      if (Number(w.n) === 0) break;
      await new Promise((r) => setTimeout(r, 100));
    }
    const [unwritten] = await q('SELECT count(*)::int AS n FROM unpaid_earnings');
    assert.ok(unwritten.n > 0, 'doğrulamasız yayıncının yazılmayan kazancı da oldu');
    assert.equal((await q('SELECT 1 FROM unpaid_earnings WHERE user_id = ANY($1::uuid[])', [[women[1], women[2], answerer, ...men].map((x) => x.user.id)])).length, 0, 'doğrulanmışın ve erkeğin kazancı hep yazılır');
    assertFuzz(result, startSeed);
    const [open] = await q("SELECT count(*) AS bonds FROM bonds WHERE status = 'pending'");
    assert.equal(Number(open.bonds), 0, 'bekleyen bağ kalmadı');
    // The paths behind the requests ran too: messages waited and were settled both ways, calls were paid by the minute
    // and some ended by the sweep. Each call's minutes are its paid_events rows, one row a minute, at the call's price.
    const [ran] = await q(
      `SELECT (SELECT count(*) FROM message_holds WHERE status = 'won')::int AS won, (SELECT count(*) FROM message_holds WHERE status = 'expired')::int AS expired,
              (SELECT count(*) FROM paid_events WHERE call_id IS NOT NULL)::int AS minutes, (SELECT count(*) FROM calls WHERE end_reason = 'lost')::int AS lost,
              (SELECT count(*) FROM host_bonuses)::int AS bonuses, (SELECT count(*) FROM store_orders WHERE credited_at IS NOT NULL)::int AS web_paid,
              (SELECT count(*) FROM store_orders WHERE status IN ('refunded', 'chargeback'))::int AS web_back, (SELECT count(*) FROM store_actions WHERE status = 'done')::int AS web_actions`,
    );
    for (const [k, n] of Object.entries(ran)) assert.ok(n > 0, `${k}: ${JSON.stringify(ran)}; ${summary}`);
    const billed = await q(
      `SELECT k.id, k.minutes, k.coins, k.price, count(p.id)::int AS events, coalesce(sum(p.coins), 0) AS paid FROM calls k LEFT JOIN paid_events p ON p.call_id = k.id
        GROUP BY k.id HAVING k.minutes <> count(p.id) OR k.coins <> coalesce(sum(p.coins), 0) OR coalesce(sum(p.coins), 0) <> k.price * k.minutes`,
    );
    assert.deepEqual(billed, [], 'aramanın dakikaları ödenen dakikalarla aynı');
    // Room XP: every coin of every gift sent in the room reached its owner, once (room-xp-add.mjs), a gift from
    // Çantam's too.
    const [xp] = await q(
      `SELECT (SELECT room_xp FROM users WHERE id = $1) AS xp,
              (SELECT coalesce(sum(total), 0) FROM gift_events g WHERE room IN ($2, 'oda-' || $2)) AS sent,
              (SELECT count(*) FROM room_xp_pending) AS waiting`,
      [people[0].user.id, room],
    );
    assert.deepEqual([Number(xp.xp), Number(xp.waiting)], [Number(xp.sent), 0], 'oda XP\'si eksiksiz ve bir kez');
    // Profil izleri: one mark at a time on everyone, and none on anyone from someone they block now (a block takes the
    // blocked person's off, and a gift of theirs racing it is refused or taken off right after: gifts.mjs, social.mjs).
    const [marks] = await q(
      `SELECT (SELECT count(*) FROM (SELECT user_id FROM profile_marks WHERE cleared_at IS NULL AND expires_at > now() GROUP BY user_id HAVING count(*) > 1) x) AS doubled,
              (SELECT count(*) FROM profile_marks m JOIN blocks b ON b.blocker = m.user_id AND b.blocked = m.from_user WHERE m.cleared_at IS NULL AND m.expires_at > now()) AS blocked,
              (SELECT count(*) FROM profile_marks) AS total`,
    );
    assert.deepEqual([Number(marks.doubled), Number(marks.blocked)], [0, 0], 'tek iz; engellenenin izi kalmaz');
    // Staff's deleted items: nobody keeps one, nor a room (each owner refunded; a purchase racing the delete refunded
    // with them or refused).
    const [kept] = await q(
      `SELECT (SELECT count(*) FROM entitlements e JOIN shop_items s ON s.id = e.sku WHERE s.deleted_at IS NOT NULL AND e.revoked_at IS NULL AND (e.ends_at IS NULL OR e.ends_at > now()))::int AS items,
              (SELECT count(*) FROM room_seat_colors r JOIN shop_items s ON s.id = r.color WHERE s.deleted_at IS NOT NULL AND (r.ends_at IS NULL OR r.ends_at > now()))::int AS seats,
              (SELECT count(*) FROM shop_items WHERE deleted_at IS NOT NULL AND id = ANY($1::text[]))::int AS deleted`,
      [own.map((x) => x.id)],
    );
    assert.ok(kept.deleted > 0, `eşya silindi: ${JSON.stringify(kept)}`);
    assert.deepEqual([kept.items, kept.seats], [0, 0], `silinen eşya kimsede kalmaz: ${JSON.stringify(kept)}`);
    // Jeton Ekonomisi knows what every coin row is (coin-economy-rules.mjs kindSql): a new kind of row must be added there,
    // and a load's row is told by its purchase or transfer.
    const strange = await q(`SELECT ${kindSql('g')} AS kind, g.reason, g.channel, g.ref, g.detail FROM ledger g WHERE g.currency = 'coin' AND ${kindSql('g')} IN ('other', 'spend:other') LIMIT 5`);
    assert.deepEqual(strange, [], 'türü bilinmeyen jeton hareketi yok');
    // Read in one statement: a message may run out of time between two.
    const [{ kinds, told }] = await q(
      `SELECT (SELECT jsonb_object_agg(kind, coins) FROM (SELECT ${kindSql('g')} AS kind, sum(abs(g.amount)) AS coins FROM ledger g WHERE g.currency = 'coin' GROUP BY 1) k) AS kinds,
              (SELECT jsonb_build_object('spend:game', coalesce(sum(coin_leg) FILTER (WHERE kind = 'debit'), 0), 'won:game', coalesce(sum(coin_leg) FILTER (WHERE kind = 'credit'), 0),
                                         'back:game', coalesce(sum(coin_leg) FILTER (WHERE kind = 'rollback'), 0)) FROM game_wallet_tx)
              || jsonb_build_object('back:talk', (SELECT coalesce(sum(returned), 0) FROM message_holds),
                                    'back:shop', (SELECT coalesce(sum(amount), 0) FROM ledger WHERE currency = 'coin' AND (ref LIKE 'itemdel:%' OR ref LIKE 'seatdel:%' OR ref LIKE 'roombg:%:iade'))) AS told`,
    );
    // The ones a request of the mix always makes. How many messages run out unanswered, or items are deleted from under an
    // owner, is a matter of luck: those are only compared with their own records, none being a right answer too.
    for (const k of ['back:bond', 'back:game', 'bank', 'converted', 'load', 'spend:bond', 'spend:family', 'spend:game', 'spend:gift', 'spend:shop', 'spend:talk', 'undo:load', 'won:game']) assert.ok(kinds[k] > 0, `${k}: tohum ${startSeed}; ${JSON.stringify(kinds)}`);
    for (const [k, coins] of Object.entries(told)) assert.equal(kinds[k] ?? 0, coins, `${k}: tohum ${startSeed}; kendi kaydıyla aynı`);
    const [idle] = await q("SELECT count(*) AS n FROM bonds WHERE end_reason = 'idle'");
    const [matches] = await q("SELECT count(*) FILTER (WHERE price > 0) AS paid, count(*) FILTER (WHERE free) AS free FROM calls WHERE kind = 'match' AND started_at > now() - interval '30 minutes'");
    // However many pressed at once: a card made one match at most, with the one who waited, and nobody ended up in two (a
    // man and a streamer who both waited each have a card of the same match).
    const [cards] = await q(
      `SELECT count(*) FILTER (WHERE r.call_id IS NOT NULL)::int AS joined, count(r.call_id)::int - count(DISTINCT (r.call_id, r.user_id)) FILTER (WHERE r.call_id IS NOT NULL)::int AS twice,
              count(*) FILTER (WHERE k.id IS NOT NULL AND r.user_id NOT IN (k.caller, k.callee))::int AS other
         FROM match_rings r LEFT JOIN calls k ON k.id = r.call_id`,
    );
    assert.ok(cards.joined > 0, 'karta basılıp görüşüldü');
    const [his] = await q('SELECT count(*)::int AS n, count(joined_at)::int AS joined, count(*) FILTER (WHERE joined_at IS NOT NULL AND r.call_id IS NULL)::int AS lost FROM match_ring_cards g JOIN match_rings r ON r.id = g.ring_id');
    assert.ok(his.joined > 0 && his.lost === 0, `erkekler de karta basıp görüştü: ${JSON.stringify(his)}`);
    const [asked] = await q('SELECT count(*)::int AS n FROM match_ring_cards g JOIN match_rings r ON r.id = g.ring_id JOIN calls k ON k.id = r.call_id AND k.payer = g.user_id WHERE g.joined_at IS NOT NULL AND (k.free OR k.price = 0)');
    assert.equal(asked.n, 0, 'yayıncının çağrısına katılan ücretsiz hakkıyla görüşmez');
    assert.deepEqual([cards.twice, cards.other], [0, 0], `kart başına tek görüşme: ${JSON.stringify(cards)}`);
    console.log(
      `para karıştırma: tohum ${startSeed}; ${summary}; kendiliğinden biten bağ: ${idle.n}; oda XP: ${xp.xp}; iz satırı: ${marks.total}; eşleşme: ${matches.paid} ücretli, ${matches.free} ücretsiz; çıkışın kestiği ilk dakika: ${leaveCharged} / ${leftPaid.size}`,
    );
  });
});
