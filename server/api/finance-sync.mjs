// Finance Control (the separate finance panel, github.com/keremcan534/similarclup-finance-control) gets every
// money movement from here. The ledger is append-only and every balance change goes through it (core.mjs
// move), so this reads it in id order behind a cursor (finance_sync.last_id) and posts each movement to the
// panel's POST /api/ingest/events as one of its event types. No endpoint has to remember to report anything.
//
//  - Each event's idempotency key comes from the ledger (`ledger-<id>`, or `purchase-<id>` for a store
//    purchase), so sending one twice is harmless: the panel answers "duplicate" (only for the very same event: the
//    panel refuses a key it has seen with other content, so an event is always built the same way).
//  - Ids are handed out before commit, so a transaction still open can commit a lower id after higher ones were
//    read and the cursor moved past it. The ids below the cursor a round couldn't see go to finance_sync_gaps and are
//    read again each round until they turn up, or until no transaction that was open when they were noted is still
//    open (pg_stat_activity: the API's own connections, one database role): then that id was rolled back.
//  - A store refund also goes from the purchase (purchases.refunded_at), since a refund that took nothing back
//    (coins spent, gift diamonds unlocked) writes no ledger row; same key and time as one sent from a refund row.
//    What the refund took back and whether it was a chargeback are written on the purchase in the refund's
//    transaction (migration 197), so the purchase and each refund row build the very same event.
//  - Money events that are no ledger row (a withdrawal or an agency payout marked paid, a store subscription's paid
//    period or its refund) are queued in finance_outbox in the decision's own transaction (queueEvent) and sent by
//    the rounds; no cursor, so one committed late is simply read by the next round.
//  - A round reads batch after batch until a batch is not full (rows, not events: a gift is two rows and one event),
//    so it never stops halfway through a backlog. How far behind the feed is (the oldest row or queued event not
//    sent) is on the admin route and in the finance_sync_stale alert (alerts.mjs).
//  - The panel unreachable → nothing moves and the next round tries again. An event the panel refuses (say a
//    payment channel or a currency not defined there yet) goes to finance_sync_failed and is retried with a growing
//    wait.
//  - FINANCE_API_KEY empty → off. One API process per server, so a flag is enough to keep rounds apart.
//
//   GET /api/admin/finance-sync (admin) → { enabled, lastId, behind, behindSince, queued, lastOkAt, lastError, failed, failures, usageDay, usageError, gameDay, gameError }
//
// Voice and video minutes (media-minutes.mjs): once a (Turkey) day is over, its person-minutes go to the panel as
// four usage events (USAGE_SERVICES: room speakers, room listeners, voice calls, video calls) of the provider
// FINANCE_USAGE_PROVIDER (default `oracle`, which must be defined in the panel), keyed by service and day, so a day
// sent twice is harmless; the panel's Tarifeler page prices them per person-minute. finance_sync.usage_day is the last
// day sent, and a day counts as sent once all four are in. The panel's refusal (say the provider isn't defined yet)
// stays in usage_error and the day is tried again the next round, without touching the money feed's health
// (last_ok_at, which the stale alert watches).
//
// API games (game-providers.mjs, owners 15 Dec 2026: TingU's 12 % "bu depozitodan düşecek"): once a day is over (an
// hour past midnight, so a bet given back just after it is in), each game provider's net that day (stakes − wins, in
// coins, below zero when the players won; gameDayNets) goes as a usage event `usage-oyun-<provider>-<day>` with
// game_provider (the provider's id here) and coins. The panel finds its cost provider by that id (or by name, once),
// books the coins at its coin value and prices the month's sum with the provider's tariff (12 % → 0.12 per TL); its
// Depozitolar card takes that out of what was paid to the provider ahead. finance_sync.game_day is the last day sent
// (none yet: from the first day any game was played), game_error the panel's refusal; apart from the minutes above.
//
// Ledger → panel:
//   store purchase (Google/Apple)  → purchase (pack list price, TRY; what the store charged and its currency when the
//                                    store's answer says, the App Store's, with the list price as list_amount
//                                    in TRY) [+ bonus_grant for the first-buy gift]
//                                    [+ bonus_grant `purchase-<id>-ek` for the pack's extra coins, campaign paket_ek_jeton]
//                                    [+ bonus_grant `purchase-<id>-kampanya` for the campaign's coins, with the
//                                    campaign's ref kampanya_YYYYMMDD_<percent>; its 'kampanya' lot is in the
//                                    same ledger row, so it is not sent again]
//   gift received (diamonds)       → gift (sender, recipient as publisher, coins); the sender's coin row is in it.
//                                    Every gift and call minute carries agency_ref (the streamer's agency at that
//                                    moment, as agency-lib.mjs calcEvent finds it; null: none) and, when play money
//                                    paid for it (test coins, a test or sandbox purchase's gifts), play_money: true
//   Çantam gift (backpack.mjs)     → bonus_grant `ledger-<id>-canta` (canta_hediyesi) to the sender + gift with
//                                    commission: false: nobody paid coins for it, the bag gave them, and the app pays
//                                    no agency commission on it
//   in-app spend (VIP, store…)     → coin_spend (VIP yükseltme koruma dönemi: vip_uzatma)
//   store refund                   → refund of that purchase (chargeback when Google said so), coins_recovered: what it
//                                    took back; each gift diamond row it took back → gift_reversal of that gift or
//                                    paid minute (not of play money: the panel booked no earning for it); the part of
//                                    a gift it could not take back (its diamonds had unlocked, or were spent) while the
//                                    app took the agency's commission on it back → commission_reversal
//                                    `refund-<purchase>-k<lock>` (only the agency and BD shares go back), from the purchase
//   test or sandbox purchase taken back → coin_spend test_satin_alma_iadesi (it came as a promotion)
//   API game bet given back (gp:…) → bonus_grant oyun_bahis_iadesi with original_key: the stake's coin_spend (its
//                                    detail.stake), which the panel nets out of the game's revenue
//   weekly host bonus (host-bonus.mjs) → publisher_bonus host_bonus (agency_ref: its host_bonuses row's agency); taken
//                                    back by staff or by a store refund of the week's gifts → the same, reversal: true
//   agency assistant's share (agency-lib.mjs settleAssistant) → publisher_bonus assistant_share (agency_ref: the
//                                    agency whose commission it came out of); taken back → reversal: true
//   wholesale to a Jeton Noktası   → promotion toptan_ucretsiz (stock, no sale: each coin of it becomes one when the bank
//                                    sells it, from the outbox below; since 17 Dec 2026 every üretim is made at 0 TL).
//                                    One made with a price before that → purchase on channel "jeton_noktasi" (the
//                                    price), refunded by migration 295 (jeton-uretim-stok-<id>)
//   wholesale taken back           → coin_spend toptan_geri_alindi; of a priced one, a refund of that sale (its share of
//                                    the price, coins_recovered)
//   diamonds → coins (Çevir/bozdurma) → bonus_grant (campaign elmas_cevirme / elmas_bozdurma)
//   test top-up / test purchase    → promotion (campaign test_yukleme / test_satin_alma); store sandbox the same
//   reward coins ('odul')          → bonus_grant (hos_geldin, davet_odulu, gorev_odulu, aile_sandigi); taken back → coin_spend
//   Tanıtım jetonu ('tanitim')     → bonus_grant tanitim_jetonu (no sale, no Coins Bank); taken back → coin_spend
//                                    tanitim_geri_alindi
//   prize coins ('ugurlu')         → bonus_grant (ugurlu_odul: Şanslı hediye; oda_roketi: Oda roketi; ruzgar_ucretsiz: the wheel's free turn)
//   paid message (one-on-one.mjs)  → gift (gift_ref mesaj_ucreti) from the payer's row, which names the earner; one
//                                    held for the streamer's answer (message-holds.mjs) only once she wins it, from
//                                    her diamond row but as that payer's row's gift (its key and time); its coins
//                                    going back send nothing
//   paid call or match minute      → call (minutes 1, voice/video); a minute nobody earns → coin_spend
//   Aile kurma, oda animasyonu, koltuk rengi, oda özel görseli → coin_spend (the shop's own buys carry their sku)
//   Jeton Noktası → user (its sale, a management load) and a wrong load taken back → coin_transfer from the giver
//                                    (counterparty) to the receiving row's user: no money, each one's balance follows
//   not sent: the giver's row of such a transfer, bond requests
//   and their refunds (held coins; an accepted bond is a gift), diamond debits other than refunds and the two
//   take-backs above (withdrawals go as payouts once paid, from the outbox), game coins.
// Outbox → panel (queueEvent):
//   coins paid to an unverified streamer (earning-rule.mjs) → coin_spend `unpaid-<id>` (dogrulamasiz_kazanc): she and her
//                                    agency earned nothing, so no gift goes
//   withdrawal marked paid         → payout `withdrawal-<id>` (publisher, the TL sent, its diamonds)
//   agency payout marked paid      → payout `agency-payout-<id>` (agency, the TL sent, its diamonds)
//   streamer brought back to her earlier agency (agency-admin.mjs reclaim) → agency_move `agency-reclaim-<id>`
//   Jeton Noktası sale to a person (jeton.mjs queueSale) → purchase `jeton-satis-<transfer>` on channel jeton_noktasi
//                                    from the bank, no coins: every coin at the Coins Bank sale value less the fire
//                                    (Canlı ayarlar › Jeton Noktası); a management load `jeton-yukleme-<transfer>`: what
//                                    the person paid; that load taken back → refund `jeton-yukleme-geri-<transfer>`.
//                                    Migration 295 brought the ones before 17 Dec 2026 to that (`…-ek`, `…-fark`),
//                                    300 the ones before 19 Dec to the 2 % fire (`…-fire`; treats back `…-ikram`)
//   store subscription period      → purchase `vip-<google|apple>-<order>` (no coins; Seviye ayarları' price, or the
//                                    App Store's charged one); its Google refund → refund or chargeback of that sale
import { HttpError, auth, db, env } from './core.mjs';
import { PACK_BY_PRODUCT, PACK_TL_BEFORE } from './catalog.mjs';
import { dayMinutes } from './media-minutes.mjs';
import { OWN_PROVIDERS } from './game-providers.mjs';
import { WIND_FREE_REASON } from './wind-rules.mjs';

const KEY = env.FINANCE_API_KEY ?? '';
const URL_ = env.FINANCE_INGEST_URL || 'http://127.0.0.1:4300/api/ingest/events';
const EVERY_MS = Number(env.FINANCE_SYNC_MS ?? 30_000);
/** Ledger rows one batch reads (FINANCE_SYNC_BATCH; tests use a small one). */
const BATCH = Number(env.FINANCE_SYNC_BATCH) > 0 ? Math.floor(Number(env.FINANCE_SYNC_BATCH)) : 500;
/** Queued events (finance_outbox) and purchase refunds one batch sends. */
const SIDE_BATCH = 200;
// web: the web store's card sales (web-store.mjs); the panel's payment channel 'web' (its fees and settlement days).
export const STORE = Object.freeze({ android: 'google', ios: 'apple', web: 'web' });

const money = (n) => Number(n).toFixed(2);

/** The panel events one ledger row stands for (often none). */
export function eventsOf(r) {
  const at = new Date(r.created_at).toISOString();
  const base = { idempotency_key: `ledger-${r.id}`, occurred_at: at };
  const amount = Number(r.amount);
  const d = r.detail ?? {};
  // A store sandbox purchase (Play test or promo, App Store sandbox) paid nothing: play money like a test one.
  const store = r.p_sandbox ? undefined : STORE[r.platform];
  // On every gift and call minute: the streamer's agency then (null: none), and the mark of play money.
  const earning = { agency_ref: r.agency_ref ?? null, ...(r.play === true && { play_money: true }) };

  if (r.currency === 'diamond') {
    // Diamonds credited outside a gift (the weekly host bonus, an agency assistant's share) and their take-backs: the
    // publisher's own earning, with no agency or BD commission. bonus_agency: the agency it came through (ROWS).
    const kind = BONUS_KINDS[r.channel];
    if (kind && amount !== 0)
      return [{ ...base, type: 'publisher_bonus', publisher_ref: r.user_id, agency_ref: r.bonus_agency ?? null, diamonds: Math.abs(amount), kind, ...(amount < 0 && { reversal: true }) }];
    // A refund whose coins were already spent takes back only gift diamonds: it is still the purchase's refund. The
    // diamonds are taken back from the gift (or paid minute) they came from, whose earning and commissions go back.
    if (amount < 0 && r.reason.startsWith('İade') && d.purchase) {
      if (!store) return [];
      const out = [refundOf(d.purchase, at, r.p_refund_kind, r.p_refund_coins)];
      const original = originalOf(r);
      if (original && r.o_play !== true) out.push({ ...base, type: 'gift_reversal', original_key: original, coins: -amount, reason: 'refund' });
      return out;
    }
    // A held paid message won (message-holds.mjs): the payer's row (s_*, joined in syncOnce) sent nothing then.
    if (amount > 0 && r.s_id && r.s_detail?.held === true)
      return [messageGift(r.s_id, new Date(r.s_created_at).toISOString(), r.counterparty, r.user_id, -Number(r.s_amount), earning)];
    if (amount > 0 && r.counterparty && r.ref.endsWith('-in')) {
      const gift = { ...base, type: 'gift', sender_ref: r.counterparty, publisher_ref: r.user_id, coins: amount, gift_ref: r.gift_id ?? 'aktarim', room_ref: r.gift_room ?? null, ...earning };
      if (r.reason.startsWith('Hediye alındı')) return [gift];
      // A gift from Çantam (backpack.mjs): no coins paid for it. To the panel the bag gave the sender its value first.
      // The app pays no agency commission on it (agency-lib.mjs income type 'bonus', off by default): commission: false
      // tells the panel to book the streamer's earning without agency or BD shares.
      if (r.reason.startsWith('Çanta hediyesi alındı'))
        return [{ type: 'bonus_grant', idempotency_key: `ledger-${r.id}-canta`, occurred_at: at, user_ref: r.counterparty, coins: amount, campaign_ref: 'canta_hediyesi' }, { ...gift, commission: false }];
    }
    return [];
  }
  if (r.currency !== 'coin') return [];

  if (amount > 0) {
    if (d.purchase && store) {
      // A web store order carries its own price (store_packages, priced by staff): no app pack behind it.
      const pack = r.platform === 'web' ? { tl: Number(r.p_price_tl) } : PACK_BY_PRODUCT.get(r.product_id);
      const out = [];
      // The price written on the purchase (migration 119); one without it, at its pack's price before 24 Nov 2026.
      const priceTl = r.p_price_tl !== null && r.p_price_tl !== undefined ? Number(r.p_price_tl) : (PACK_TL_BEFORE[r.product_id] ?? pack?.tl);
      // What the store charged, when its answer said (migration 197: the App Store's price and currency): the sale's
      // amount, with the app's list price next to it.
      const charged = r.p_store_price !== null && r.p_store_price !== undefined && r.p_store_currency;
      if (pack)
        out.push({
          type: 'purchase',
          idempotency_key: `purchase-${d.purchase}`,
          occurred_at: at,
          user_ref: r.user_id,
          channel: store,
          amount: money(charged ? r.p_store_price : priceTl),
          currency: charged ? r.p_store_currency : 'TRY',
          coins: Number(r.p_coins),
          product_ref: r.product_id,
          ...(charged && { list_amount: money(priceTl), list_currency: 'TRY' }),
        });
      if (Number(r.p_bonus) > 0) out.push({ type: 'bonus_grant', idempotency_key: `purchase-${d.purchase}-bonus`, occurred_at: at, user_ref: r.user_id, coins: Number(r.p_bonus), campaign_ref: 'ilk_alim_hediyesi' });
      // A pack's extra coins (Canlı ayarlar › Jeton paketleri), a gift like the first-purchase one.
      if (Number(r.p_extra) > 0) out.push({ type: 'bonus_grant', idempotency_key: `purchase-${d.purchase}-ek`, occurred_at: at, user_ref: r.user_id, coins: Number(r.p_extra), campaign_ref: 'paket_ek_jeton' });
      if (Number(r.p_campaign_bonus) > 0)
        out.push({ type: 'bonus_grant', idempotency_key: `purchase-${d.purchase}-kampanya`, occurred_at: at, user_ref: r.user_id, coins: Number(r.p_campaign_bonus), campaign_ref: r.p_campaign_ref ?? 'kampanya' });
      return out;
    }
    // Coins a Jeton Noktası loaded (jeton.mjs: its sale, a management load, a wrong load taken back to the bank): the
    // receiving row (`…-in`, the coin_transfers row in detail.transfer, the giver as counterparty). No money and no new
    // coins: a coin_transfer, so each one's coin balance in the panel follows (the giver's row sends nothing).
    if (r.counterparty && r.ref.endsWith('-in') && Number.isInteger(d.transfer))
      return [{ ...base, type: 'coin_transfer', from_ref: r.counterparty, user_ref: r.user_id, coins: amount, channel_ref: 'jeton_noktasi' }];
    if (d.purchase) return [{ ...base, type: 'promotion', user_ref: r.user_id, coins: amount, campaign_ref: 'test_satin_alma' }];
    if (r.channel === 'test') return [{ ...base, type: 'promotion', user_ref: r.user_id, coins: amount, campaign_ref: 'test_yukleme' }];
    if (r.channel === 'cevir') return [{ ...base, type: 'bonus_grant', user_ref: r.user_id, coins: amount, campaign_ref: 'elmas_cevirme' }];
    if (r.channel === 'bozdurma') return [{ ...base, type: 'bonus_grant', user_ref: r.user_id, coins: amount, campaign_ref: 'elmas_bozdurma' }];
    // Şanslı hediye's and Oda roketi's prizes share the channel; the rocket's reason says which (room-rocket.mjs).
    if (r.channel === 'ugurlu') return [{ ...base, type: 'bonus_grant', user_ref: r.user_id, coins: amount, campaign_ref: r.reason?.startsWith('Oda roketi') ? 'oda_roketi' : r.reason === WIND_FREE_REASON ? 'ruzgar_ucretsiz' : 'ugurlu_odul' }];
    // Wholesale to a Jeton Noktası (jeton.mjs): a sale at the price booked. Made at 0 TL (management's own free coins, a
    // promotion) it is no sale (the panel refuses a purchase of 0): the coins go as a promotion, toptan_ucretsiz.
    if (r.channel === 'toptan' && d.priceTl !== undefined)
      return Number(d.priceTl) > 0
        ? [{ ...base, type: 'purchase', user_ref: r.user_id, channel: 'jeton_noktasi', amount: money(d.priceTl), currency: 'TRY', coins: amount, product_ref: 'toptan' }]
        : [{ ...base, type: 'promotion', user_ref: r.user_id, coins: amount, campaign_ref: FREE_WHOLESALE }];
    // Hoş geldin jetonu, a normal coin since 11 Dec 2026 (referrals.mjs): the same grant as when it was a reward coin.
    if (r.channel === 'hosgeldin') return [{ ...base, type: 'bonus_grant', user_ref: r.user_id, coins: amount, campaign_ref: 'hos_geldin' }];
    // Davet ödülü, a normal coin since 12 Dec 2026 (referrals.mjs): the same grant as when it was a reward coin.
    if (r.channel === 'davet') return [{ ...base, type: 'bonus_grant', user_ref: r.user_id, coins: amount, campaign_ref: 'davet_odulu' }];
    // Tanıtım jetonu (jeton.mjs): management's free coins straight to a person, no Coins Bank in it.
    if (r.channel === 'tanitim') return [{ ...base, type: 'bonus_grant', user_ref: r.user_id, coins: amount, campaign_ref: 'tanitim_jetonu' }];
    if (r.channel === 'odul') return [{ ...base, type: 'bonus_grant', user_ref: r.user_id, coins: amount, campaign_ref: rewardOf(r.reason) }];
    // An API game's win, a normal coin since 12 Dec 2026 (game-providers.mjs credit, channel 'oyun'): coins the game
    // paid out, a grant like the other coins nobody bought.
    if (r.channel === 'oyun') return [{ ...base, type: 'bonus_grant', user_ref: r.user_id, coins: amount, campaign_ref: 'oyun_kazanci' }];
    // An API game's bet given back by its provider (game-providers.mjs rollback; a gp:… ref, and a win is channel
    // 'oyun', above, so no other coin credit has one): the coins come back. original_key: the stake's coin_spend (its row,
    // detail.stake, joined in ROWS as stake_id), so the panel nets it out of the game's revenue. A rollback written
    // before detail.stake goes as it always did.
    if (r.ref.startsWith('gp:'))
      return [{ ...base, type: 'bonus_grant', user_ref: r.user_id, coins: amount, campaign_ref: 'oyun_bahis_iadesi', ...(r.stake_id && { original_key: `ledger-${r.stake_id}` }) }];
    return [];
  }

  // Paid to an unverified streamer whose earning was not written (earning-rule.mjs): its own coin_spend is queued.
  if (r.unpaid && (typeof d.privateAlbum === 'string' || typeof d.oneOnOne === 'string')) return [];
  // An Özel albüm opened (private-album.mjs), from the payer's row: a gift to the streamer named 'ozel_album'.
  if (typeof d.privateAlbum === 'string' && r.counterparty) return [{ ...base, type: 'gift', sender_ref: r.user_id, publisher_ref: r.counterparty, coins: -amount, gift_ref: 'ozel_album', ...earning }];
  // A paid message or call minute (one-on-one.mjs payOneOnOne), from the payer's row: it names the earner (counterparty).
  if (typeof d.oneOnOne === 'string') {
    // Held for the streamer's answer: the coins may still go back. Sent from her diamond row once she wins it.
    if (d.held === true) return [];
    if (!r.counterparty) return [{ ...base, type: 'coin_spend', user_ref: r.user_id, coins: -amount, item_ref: d.oneOnOne }];
    if (d.oneOnOne === 'message') return [messageGift(r.id, at, r.user_id, r.counterparty, -amount, earning)];
    return [{ ...base, type: 'call', user_ref: r.user_id, publisher_ref: r.counterparty, coins: -amount, minutes: '1', kind: d.oneOnOne.includes('video') ? 'video' : 'voice', ...earning }];
  }

  // A wrong wholesale taken back (jeton.mjs, the part the bank still held): a refund of the sale sent for it, at its share
  // of the price; a free one's (promotion) coins, or a share too small to be a kuruş, leave as a spend.
  if (r.reason.startsWith('Toptan üretim geri alındı') && d.wholesaleLedger) {
    if (Number(d.priceTl) > 0 && Number(d.wholesalePriceTl) > 0)
      return [{ ...base, type: 'refund', original_key: `ledger-${d.wholesaleLedger}`, amount: money(d.priceTl), coins_recovered: -amount, reason: 'Toptan üretim geri alındı' }];
    return [{ ...base, type: 'coin_spend', user_ref: r.user_id, coins: -amount, item_ref: 'toptan_geri_alindi' }];
  }
  // A shop buy (economy.mjs): the item is the catalog sku.
  if (typeof d.sku === 'string') return [{ ...base, type: 'coin_spend', user_ref: r.user_id, coins: -amount, item_ref: d.sku }];
  // An API game's stake: the game's id (the panel's catalog counts a game's uses by it); older rows, the text.
  if (r.reason.startsWith('Uygulama içi:')) return [{ ...base, type: 'coin_spend', user_ref: r.user_id, coins: -amount, item_ref: typeof d.game === 'string' ? d.game.slice(0, 100) : r.reason.slice(13).trim().slice(0, 100) }];
  if (r.reason.startsWith('İade') && d.purchase) {
    if (store) return [refundOf(d.purchase, at, r.p_refund_kind, r.p_refund_coins)];
    // A test or sandbox purchase's coins taken back: it came as a promotion (test_satin_alma), so they leave as a spend.
    if (r.platform === 'test' || r.p_sandbox) return [{ ...base, type: 'coin_spend', user_ref: r.user_id, coins: -amount, item_ref: 'test_satin_alma_iadesi' }];
    return [];
  }
  const sink = sinkOf(r.reason, d);
  if (sink) return [{ ...base, type: 'coin_spend', user_ref: r.user_id, coins: -amount, item_ref: sink }];
  return [];
}

/** The panel campaign of coins made at 0 TL (a free wholesale); migration 208 rebuilds refused ones with it. */
export const FREE_WHOLESALE = 'toptan_ucretsiz';

/** The panel's publisher_bonus kind of a diamond row's channel: diamonds credited (or taken back) outside a gift. */
const BONUS_KINDS = Object.freeze({ yayinci_bonus: 'host_bonus', asistan: 'assistant_share', yayinci_gorev: 'host_task' });

/** The campaign of a reward coin grant ('odul'), from its ledger reason. */
const rewardOf = (reason) =>
  reason.startsWith('Hoş geldin') ? 'hos_geldin' : reason.startsWith('Davet ödülü') ? 'davet_odulu' : reason.startsWith('Görev ödülü') ? 'gorev_odulu' : reason.startsWith('Aile sandığı') ? 'aile_sandigi' : 'odul';

/** Coins spent outside the shop on something of the app's (no sku on the row): the panel's item for it, or null. */
function sinkOf(reason, d) {
  if (reason.startsWith('Aile kurma:')) return 'aile_kurma';
  if (reason.startsWith('Animasyon:')) return `oda_animasyonu:${d.animation ?? ''}`.slice(0, 100);
  if (reason.startsWith('Koltuk rengi:')) return `koltuk_rengi:${d.seatColor ?? ''}`.slice(0, 100);
  if (reason.startsWith('Oda süslemesi: özel görsel')) return 'oda_ozel_gorsel';
  if (reason.startsWith('Davet ödülü geri alındı')) return 'davet_odulu_geri_alindi';
  if (reason.startsWith('Tanıtım jetonu geri alındı')) return 'tanitim_geri_alindi';
  // VIP's protection period before its next evaluation (vip-month.mjs, detail.vipExtend).
  if (reason.startsWith('VIP yükseltme koruma dönemi')) return 'vip_uzatma';
  // A web store refund's spent coins taken back later from the buyer's balance (web-store.mjs recover).
  if (reason.startsWith('Satın alma düzeltmesi')) return 'web_iade_duzeltmesi';
  return null;
}

/**
 * A store purchase's refund: a chargeback when the store said so, with the coins it took back (both written on the
 * purchase by jeton.mjs refundPurchase, migration 197). A refund made before has neither and is built as it always
 * was (field order too: the panel compares a key's content), so one already sent stays a duplicate.
 */
const refundOf = (purchase, at, kind = null, recovered = null) => ({
  type: kind === 'chargeback' ? 'chargeback' : 'refund',
  idempotency_key: `refund-${purchase}`,
  occurred_at: at,
  original_key: `purchase-${purchase}`,
  reason: kind === 'chargeback' ? 'Ters ibraz' : 'Mağaza iadesi',
  ...(recovered !== null && recovered !== undefined && { coins_recovered: Number(recovered) }),
});
/** A paid message's gift, keyed by the payer's ledger row (field order as it always was: the panel hashes the event). */
const messageGift = (ledgerId, at, payer, earner, coins, earning = { agency_ref: null }) => ({
  idempotency_key: `ledger-${ledgerId}`,
  occurred_at: at,
  type: 'gift',
  sender_ref: payer,
  publisher_ref: earner,
  coins,
  gift_ref: 'mesaj_ucreti',
  ...earning,
});

/**
 * The key of the event that store-refunded gift diamonds (their row r, with its lock's gift diamond row o_* and its
 * payer's coin row op_*, joined in ROWS) came from: a gift is keyed by its diamond row, a paid minute, message or
 * Özel albüm by its payer's row. Null when it was never sent as an earning.
 */
function originalOf(r) {
  if (r.o_id && String(r.o_reason ?? '').startsWith('Hediye alındı')) return `ledger-${r.o_id}`;
  const od = r.op_detail ?? {};
  if (r.op_id && (typeof od.oneOnOne === 'string' || typeof od.privateAlbum === 'string')) return `ledger-${r.op_id}`;
  return null;
}

/**
 * The part of each refunded gift (lock k) a store refund could not take back, while the app still took the agency's
 * commission on it back (jeton.mjs refundPurchase: a 'refund' income event `refund:<purchase>:<lock>` for every lock,
 * diamonds taken back or not): the panel's agency and BD shares of that gift go back too, the streamer's earning stays
 * (she keeps those diamonds). Null when nothing is left to send (all taken back: that went as gift_reversal; play money;
 * a gift never sent as an earning).
 */
export function commissionReversalOf(k, purchase, at) {
  const left = Number(k.amount) - Number(k.taken ?? 0);
  const original = originalOf(k);
  if (left <= 0 || !original || k.o_play === true) return null;
  return { type: 'commission_reversal', idempotency_key: `refund-${purchase}-k${k.id}`, occurred_at: at, original_key: original, coins: left, reason: 'refund' };
}

/** The commission_reversal events of refunded purchase `purchase` (commissionReversalOf), read when its refund is sent. */
async function commissionReversals(purchase, at) {
  const r = await db.query(
    `WITH RECURSIVE t AS (SELECT id FROM coin_lots WHERE purchase_id = $1::bigint
                          UNION ALL SELECT l.id FROM coin_lots l JOIN t ON l.source_lot = t.id)
     SELECT k.id, k.amount, coalesce(-tk.amount, 0) AS taken, o.id AS o_id, o.reason AS o_reason, op.id AS op_id, op.detail AS op_detail,
            (o.id IS NOT NULL AND ${playOf('o.detail')}) OR (op.id IS NOT NULL AND ${playOf('op.detail')}) AS o_play
       FROM diamond_locks k
       -- Only where the app's agency side took something back (or will: pending); none for a streamer with no agency.
       JOIN income_events ie ON ie.source_ref = 'refund:' || $1::text || ':' || k.id AND ie.source_type = 'refund' AND ie.calc_status IN ('pending', 'done')
       LEFT JOIN ledger tk ON tk.user_id = k.user_id AND tk.currency = 'diamond' AND tk.ref = 'refund:' || $1::text || ':d' || k.id
       LEFT JOIN ledger o ON o.user_id = k.user_id AND o.currency = 'diamond' AND o.ref = k.ref || '-in'
       LEFT JOIN ledger op ON op.user_id = k.sender AND op.currency = 'coin' AND op.ref = k.ref
      WHERE k.coin_lot IN (SELECT id FROM t)
      ORDER BY k.id`,
    [String(purchase)],
  );
  return r.rows.map((k) => commissionReversalOf(k, purchase, at)).filter(Boolean);
}

/** Posts events; returns the panel's per-event results. Throws when the panel can't be reached or says no. */
async function post(events) {
  const r = await fetch(URL_, {
    method: 'POST',
    headers: { 'content-type': 'application/json', 'x-api-key': KEY },
    body: JSON.stringify({ events }),
    signal: AbortSignal.timeout(15_000),
  });
  const body = await r.json().catch(() => ({}));
  if (!r.ok) throw new Error(`panel ${r.status}: ${body.error ?? ''}`.trim());
  if (!Array.isArray(body.results) || body.results.length !== events.length) throw new Error('panel: beklenmeyen yanıt');
  return body.results;
}

const failLater = (key, ledgerId, event, error) =>
  db.query(
    `INSERT INTO finance_sync_failed (key, ledger_id, event, error, next_try) VALUES ($1, $2, $3, $4, now() + interval '5 minutes')
     ON CONFLICT (key) DO UPDATE SET error = EXCLUDED.error`,
    [key, ledgerId, JSON.stringify(event), String(error).slice(0, 500)],
  );

/**
 * An id in a ledger row's detail as SQL: the bigint, or NULL for anything else. Never a plain cast: one row whose
 * value isn't a number (an İlişki proposal's detail.gift is the catalog gift's id, 'bag-cift') would fail the whole
 * query, every round, and stop the feed for good. A CASE is evaluated in order; an AND is not.
 */
const idOf = (expr) => `CASE WHEN (${expr}) ~ '^[0-9]{1,18}$' THEN (${expr})::bigint END`;

/**
 * Whether play money paid for a row (SQL, a boolean): one of its parts (detail.lots of a coin row, detail.locks of
 * a gift's diamond row) was test coins, or the first-purchase or campaign gift of a test or sandbox purchase (as
 * wallet.mjs playCoinsToday counts them). The panel books such a gift or paid minute as nobody's earning.
 */
const playOf = (d) => `(SELECT coalesce(bool_or(x->>'channel' = 'test' OR (x->>'channel' IN ('bonus', 'kampanya') AND EXISTS (
            SELECT 1 FROM coin_lots pl JOIN purchases pp ON pp.id = pl.purchase_id
             WHERE (pp.platform = 'test' OR pp.sandbox)
               AND pl.id = coalesce(${idOf("x->>'lot'")}, (SELECT pk.coin_lot FROM diamond_locks pk WHERE pk.id = ${idOf("x->>'lock'")}))))), false)
        FROM jsonb_array_elements(CASE WHEN jsonb_typeof(${d}->'lots') = 'array' THEN ${d}->'lots' ELSE '[]'::jsonb END
                               || CASE WHEN jsonb_typeof(${d}->'locks') = 'array' THEN ${d}->'locks' ELSE '[]'::jsonb END) x)`;

/** The ledger rows syncOnce reads, with what eventsOf needs; a WHERE clause follows. */
const ROWS = `SELECT l.id, l.user_id, l.currency, l.amount, l.reason, l.ref, l.counterparty, l.channel, l.detail, l.created_at,
              p.platform, p.product_id, p.coins AS p_coins, p.bonus AS p_bonus, p.sandbox AS p_sandbox, p.price_tl AS p_price_tl,
              p.campaign_bonus AS p_campaign_bonus, p.campaign_ref AS p_campaign_ref, p.extra AS p_extra,
              p.refund_coins AS p_refund_coins, p.refund_kind AS p_refund_kind, p.store_price AS p_store_price, p.store_currency AS p_store_currency,
              g.gift_id, g.room AS gift_room,
              s.id AS s_id, s.amount AS s_amount, s.detail AS s_detail, s.created_at AS s_created_at,
              ag.agency_id AS agency_ref,
              CASE WHEN l.counterparty IS NOT NULL THEN ${playOf('l.detail')} OR (s.id IS NOT NULL AND ${playOf('s.detail')}) END AS play,
              o.id AS o_id, o.reason AS o_reason, op.id AS op_id, op.detail AS op_detail,
              CASE WHEN k.id IS NOT NULL THEN (o.id IS NOT NULL AND ${playOf('o.detail')}) OR (op.id IS NOT NULL AND ${playOf('op.detail')}) END AS o_play,
              -- The agency a weekly host bonus (its host_bonuses row), a streamer's task (detail.agency) or an assistant's
              -- share (detail.agency; a reversal names only the commission) came through.
              CASE WHEN l.currency = 'diamond' AND l.channel = 'yayinci_bonus'
                     THEN (SELECT hb.agency_id::text FROM host_bonuses hb WHERE hb.id = ${idOf("l.detail->>'hostBonus'")})
                   WHEN l.currency = 'diamond' AND l.channel = 'yayinci_gorev' THEN l.detail->>'agency'
                   WHEN l.currency = 'diamond' AND l.channel = 'asistan'
                     THEN coalesce(l.detail->>'agency', (SELECT kc.agency_id::text FROM agency_commissions kc WHERE kc.id = ${idOf("l.detail->>'commission'")})) END AS bonus_agency,
              gs.id AS stake_id,
              l.currency = 'coin' AND l.counterparty IS NOT NULL AND EXISTS (SELECT 1 FROM unpaid_earnings n WHERE n.user_id = l.counterparty AND n.ref = l.ref) AS unpaid,
              -- A test account's row (crew-rule.mjs): read like any other, so its id is no gap, and never sent.
              EXISTS (SELECT 1 FROM crew_accounts ca WHERE ca.user_id IN (l.user_id, l.counterparty)) AS crew
         FROM ledger l
         LEFT JOIN purchases p ON p.id = ${idOf("l.detail->>'purchase'")}
         LEFT JOIN gift_events g ON g.id = ${idOf("l.detail->>'gift'")}
         -- A paid message's diamonds (ref msg:{id}-in): the payer's coin row (msg:{id}).
         LEFT JOIN ledger s ON l.currency = 'diamond' AND l.ref LIKE 'msg:%-in' AND s.user_id = l.counterparty AND s.currency = 'coin' AND s.ref = left(l.ref, -3)
         -- The agency the streamer of a gift or paid minute was in at that moment: the one agency-lib.mjs calcEvent pays.
         LEFT JOIN LATERAL (SELECT m.agency_id FROM agency_streamers m
                             WHERE l.counterparty IS NOT NULL AND m.streamer_id = CASE WHEN l.currency = 'diamond' THEN l.user_id ELSE l.counterparty END
                               AND m.joined_at <= l.created_at AND (m.ended_at IS NULL OR m.ended_at > l.created_at)
                             ORDER BY m.joined_at DESC LIMIT 1) ag ON true
         -- Gift diamonds a store refund took back (jeton.mjs refundPurchase, detail.lock): the gift's diamond row (ref
         -- <lock ref>-in) and its payer's coin row (ref <lock ref>), whichever the gift's event was keyed by.
         LEFT JOIN diamond_locks k ON l.currency = 'diamond' AND l.amount < 0 AND l.reason = 'İade: hediye elması geri alındı' AND k.id = ${idOf("l.detail->>'lock'")}
         LEFT JOIN ledger o ON o.user_id = k.user_id AND o.currency = 'diamond' AND o.ref = k.ref || '-in'
         LEFT JOIN ledger op ON op.user_id = k.sender AND op.currency = 'coin' AND op.ref = k.ref
         -- An API game's bet given back (game-providers.mjs coinsBack, detail.stake): the stake's coin row, a coin_spend.
         LEFT JOIN LATERAL (SELECT x.id FROM ledger x
                             WHERE l.currency = 'coin' AND l.amount > 0 AND l.ref LIKE 'gp:%'
                               AND x.user_id = l.user_id AND x.currency = 'coin' AND x.ref = l.detail->>'stake' AND x.amount < 0
                               AND x.reason LIKE 'Uygulama içi:%'
                             LIMIT 1) gs ON true`;

/**
 * The oldest start of a transaction open now on this database, other than this query's (now when none): every
 * transaction open when a gap was noted (seen_at) and still open now started before seen_at.
 */
const OLDEST_OPEN = `SELECT coalesce(min(xact_start), clock_timestamp()) AS t FROM pg_stat_activity
                      WHERE datname = current_database() AND pid <> pg_backend_pid() AND xact_start IS NOT NULL`;

/**
 * One batch: new ledger rows, earlier gaps, refunds, queued events, then refused events whose wait is over. Returns
 * how many events went out and whether more waits (a full batch of rows, queued events or refunds), so a round goes
 * on until it has read everything: a batch of 500 rows may hold far fewer events (a gift is two rows, one event).
 */
export async function syncOnce() {
  const cur = Number((await db.query('SELECT last_id FROM finance_sync WHERE id = 1')).rows[0].last_id);
  // Gaps: the horizon is read before the rows, so a gap whose transaction ended before it is read below if it committed.
  const gaps = (await db.query('SELECT ledger_id FROM finance_sync_gaps ORDER BY ledger_id LIMIT 1000')).rows.map((g) => g.ledger_id);
  const horizon = gaps.length ? (await db.query(OLDEST_OPEN)).rows[0].t : null;
  const late = gaps.length ? (await db.query(`${ROWS} WHERE l.id = ANY($1::bigint[]) ORDER BY l.id`, [gaps])).rows : [];
  // Refunds before the new rows: a refunded purchase committed before its refund, so it is among them or sent before.
  const refunds = (
    await db.query('SELECT id, platform, sandbox, refunded_at, refund_coins, refund_kind FROM purchases WHERE refunded_at IS NOT NULL AND refund_synced_at IS NULL ORDER BY id LIMIT $1', [SIDE_BATCH])
  ).rows;
  const rows = (await db.query(`${ROWS} WHERE l.id > $1 ORDER BY l.id LIMIT $2`, [cur, BATCH])).rows;
  // Behind (a full batch): the refunds wait for the rows, so a purchase reaches the panel before its refund.
  const refundsDue = rows.length < BATCH ? refunds : [];
  // Payouts and subscription sales (queueEvent): committed ones not sent yet, whenever they committed.
  const queued = (await db.query('SELECT id, event FROM finance_outbox WHERE sent_at IS NULL ORDER BY id LIMIT $1', [SIDE_BATCH])).rows;
  let sent = 0;
  const seen = new Set();
  const batch = [];
  for (const r of [...late, ...rows].filter((x) => !x.crew))
    for (const e of eventsOf(r)) if (!seen.has(e.idempotency_key)) (seen.add(e.idempotency_key), batch.push({ e, ledgerId: r.id }));
  for (const p of refundsDue) {
    if (p.sandbox || !STORE[p.platform]) continue;
    const at = new Date(p.refunded_at).toISOString();
    for (const e of [refundOf(p.id, at, p.refund_kind, p.refund_coins), ...(await commissionReversals(p.id, at))])
      if (!seen.has(e.idempotency_key)) (seen.add(e.idempotency_key), batch.push({ e, ledgerId: null }));
  }
  for (const q of queued) if (!seen.has(q.event.idempotency_key)) (seen.add(q.event.idempotency_key), batch.push({ e: q.event, ledgerId: null }));
  if (batch.length) {
    const results = await post(batch.map((b) => b.e));
    for (const [i, res] of results.entries()) if (res.status === 'error') await failLater(batch[i].e.idempotency_key, batch[i].ledgerId, batch[i].e, res.error);
    sent += batch.length;
  }
  // The ids below the new cursor not read now wait as gaps (noted before the cursor moves, so none is lost).
  const missing = [];
  let prev = cur;
  for (const r of rows) {
    for (let id = prev + 1; id < Number(r.id); id++) missing.push(id);
    prev = Number(r.id);
  }
  if (missing.length) await db.query('INSERT INTO finance_sync_gaps (ledger_id, seen_at) SELECT unnest($1::bigint[]), clock_timestamp() ON CONFLICT DO NOTHING', [missing]);
  if (gaps.length)
    await db.query('DELETE FROM finance_sync_gaps WHERE ledger_id = ANY($1::bigint[]) AND (ledger_id = ANY($2::bigint[]) OR seen_at <= $3)', [gaps, late.map((r) => r.id), horizon]);
  if (rows.length) await db.query('UPDATE finance_sync SET last_id = $1 WHERE id = 1', [rows.at(-1).id]);
  if (refundsDue.length) await db.query('UPDATE purchases SET refund_synced_at = now() WHERE id = ANY($1::bigint[])', [refundsDue.map((p) => p.id)]);
  // A refused one is in finance_sync_failed now, retried from there.
  if (queued.length) await db.query('UPDATE finance_outbox SET sent_at = now() WHERE id = ANY($1::bigint[])', [queued.map((q) => q.id)]);
  const more = rows.length >= BATCH || queued.length >= SIDE_BATCH || refundsDue.length >= SIDE_BATCH;

  const due = (await db.query('SELECT key, event, attempts FROM finance_sync_failed WHERE next_try <= now() ORDER BY next_try LIMIT 200')).rows;
  if (due.length) {
    const results = await post(due.map((f) => f.event));
    for (const [i, res] of results.entries()) {
      if (res.status === 'error')
        await db.query(`UPDATE finance_sync_failed SET attempts = attempts + 1, error = $2, next_try = now() + make_interval(mins => LEAST(360, 5 * power(2, attempts)::int)) WHERE key = $1`, [
          due[i].key,
          String(res.error).slice(0, 500),
        ]);
      else await db.query('DELETE FROM finance_sync_failed WHERE key = $1', [due[i].key]);
    }
    sent += due.length;
  }
  await db.query('UPDATE finance_sync SET last_ok_at = now(), last_error = NULL WHERE id = 1');
  return { sent, more };
}

/**
 * How far behind the feed is: ledger rows not read yet (behind), events queued and not sent (queued), and since
 * when the oldest of either waits (behindSince, null when nothing does). The admin route and alerts.mjs show it.
 */
export async function feedLag() {
  const r = (
    await db.query(
      `SELECT (SELECT count(*) FROM ledger WHERE id > s.last_id) AS behind,
              (SELECT created_at FROM ledger WHERE id > s.last_id ORDER BY id LIMIT 1) AS rows_since,
              (SELECT count(*) FROM finance_outbox WHERE sent_at IS NULL) AS queued,
              (SELECT min(created_at) FROM finance_outbox WHERE sent_at IS NULL) AS queued_since
         FROM finance_sync s WHERE s.id = 1`,
    )
  ).rows[0];
  const since = [r.rows_since, r.queued_since].filter(Boolean).map((t) => new Date(t));
  return { behind: Number(r.behind), queued: Number(r.queued), behindSince: since.length ? new Date(Math.min(...since)) : null };
}

/**
 * Queues a panel event no ledger row stands for (a payout, a store subscription's sale or refund) inside the
 * decision's transaction `c`, so it exists exactly when the decision committed; the rounds send it. A key queued
 * before stays as it was (the panel compares a key's content).
 */
export async function queueEvent(c, event) {
  await c.query('INSERT INTO finance_outbox (key, event) VALUES ($1, $2) ON CONFLICT (key) DO NOTHING', [event.idempotency_key, JSON.stringify(event)]);
}

/** Whether an event with this key was queued (a subscription's refund goes only for a sale the panel got). */
export const wasQueued = async (c, key) => (await c.query('SELECT 1 FROM finance_outbox WHERE key = $1', [key])).rowCount > 0;

/** A withdrawal marked paid (withdraw.mjs), from its row as updated: the TL sent at the payout rate then. */
export const withdrawalPayout = (w) => ({
  type: 'payout',
  idempotency_key: `withdrawal-${w.id}`,
  occurred_at: new Date(w.decided_at).toISOString(),
  beneficiary_type: 'publisher',
  party_ref: w.user_id,
  amount: money(w.pay_tl),
  currency: 'TRY',
  diamonds: Number(w.diamonds),
});

/** An agency payout marked paid (agency-admin.mjs). Its diamonds can have decimals (commission shares): whole ones go. */
export const agencyPayout = (p) => ({
  type: 'payout',
  idempotency_key: `agency-payout-${p.id}`,
  occurred_at: new Date(p.paid_at).toISOString(),
  beneficiary_type: 'agency',
  party_ref: p.agency_id,
  amount: money(p.pay_tl),
  currency: 'TRY',
  diamonds: Math.round(Number(p.amount)),
});

/**
 * A diamond sale to the company's own Coins Bank (Canlı ayarlar › kasa_bank_ids) marked paid (jeton.mjs markSalePaid):
 * the bank paid the seller its TL outside the app, from the company's cash. An agency's earnings sent there are the
 * agency's payout; a person's sale is that person's. via tells the panel's Kasa it was paid by the Coins Bank.
 */
export const diamondSalePayout = (s, paidAt) => ({
  type: 'payout',
  idempotency_key: `diamond-sale-${s.id}`,
  occurred_at: new Date(paidAt).toISOString(),
  beneficiary_type: s.agency_id ? 'agency' : 'publisher',
  party_ref: s.agency_id ?? s.from_user,
  amount: money(s.value_tl),
  currency: 'TRY',
  diamonds: Number(s.diamonds),
  via: 'coins_bank',
});

/** The key of a store subscription period's sale: one per store order (each renewal is a new order). */
/**
 * A streamer brought back to her earlier agency (agency-admin.mjs POST reclaim): the panel moves the agency and BD
 * shares of her gifts and paid minutes since `since` from agency `fromId` to agency `toId`; her earning stays.
 */
export const agencyMove = ({ id, streamerId, fromId, toId, since, at }) => ({
  type: 'agency_move',
  idempotency_key: `agency-reclaim-${id}`,
  occurred_at: new Date(at).toISOString(),
  publisher_ref: streamerId,
  from_agency_ref: fromId,
  agency_ref: toId,
  since: new Date(since).toISOString(),
});

export const subscriptionKey = (platform, orderId) => `vip-${STORE[platform]}-${orderId}`;

/**
 * A store subscription's paid period (vip.mjs) as a sale with no coins: the plan's price in Seviye ayarları (`listTl`,
 * TRY), or what the store charged when its answer says (the App Store's price and currency), with the list price.
 */
export const subscriptionSale = ({ platform, orderId, userId, productId, at, listTl, price = null, currency = null }) => ({
  type: 'purchase',
  idempotency_key: subscriptionKey(platform, orderId),
  occurred_at: new Date(at).toISOString(),
  user_ref: userId,
  channel: STORE[platform],
  amount: money(price !== null && currency ? price : listTl),
  currency: price !== null && currency ? currency : 'TRY',
  product_ref: productId,
  ...(price !== null && currency && { list_amount: money(listTl), list_currency: 'TRY' }),
});

/** A refunded or charged-back subscription sale (refunds.mjs, Google's voided purchases). */
export const subscriptionRefund = ({ saleKey, at, kind = 'refund' }) => ({
  type: kind === 'chargeback' ? 'chargeback' : 'refund',
  idempotency_key: `refund-${saleKey}`,
  occurred_at: new Date(at).toISOString(),
  original_key: saleKey,
  reason: kind === 'chargeback' ? 'Ters ibraz' : 'Mağaza iadesi',
});

const USAGE_PROVIDER = env.FINANCE_USAGE_PROVIDER || 'oracle';
/** The panel's service key for each kind of a day's person-minutes (media-minutes.mjs dayMinutes). */
export const USAGE_SERVICES = Object.freeze({ speaker: 'oda_konusan_dk', listener: 'oda_dinleyen_dk', call_voice: 'sesli_gorusme_dk', call_video: 'goruntulu_gorusme_dk' });
/** A finished day's minutes as the panel's usage events, every kind even at 0 (measured, none), at the day's end in Turkey. */
export const usageEventsOf = (day, minutes) =>
  Object.entries(USAGE_SERVICES).map(([kind, service]) => ({
    type: 'usage',
    idempotency_key: `usage-${service}-${day}`,
    occurred_at: `${day}T20:59:59Z`,
    provider_code: USAGE_PROVIDER,
    service,
    period: day.slice(0, 7),
    quantity: (minutes[kind] ?? 0).toFixed(2),
    note: 'Similar Club ölçümü: kişi-dakika',
  }));

/** The finished days after the last one sent, oldest first, a month at most a round: each day's four events. */
export async function syncUsage() {
  const days = (
    await db.query(
      `SELECT to_char(d, 'YYYY-MM-DD') AS day
         FROM finance_sync s,
              generate_series((s.usage_day + 1)::timestamp, ((now() AT TIME ZONE 'Europe/Istanbul')::date - 1)::timestamp, interval '1 day') AS d
        WHERE s.id = 1 ORDER BY d LIMIT 31`,
    )
  ).rows.map((r) => r.day);
  for (const day of days) {
    const results = await post(usageEventsOf(day, await dayMinutes(day)));
    const refused = results.find((r) => r.status === 'error');
    if (refused) throw new Error(`${day}: ${refused.error}`);
    await db.query('UPDATE finance_sync SET usage_day = $1, usage_error = NULL WHERE id = 1', [day]);
  }
  return days.length;
}

/**
 * One finished Istanbul day's net (stakes − wins, in hundredths of a coin; below zero when the players won) of every game
 * provider that is not off or was played that day, everyone's calls (the Test hesapları too: the provider counts them),
 * summed as the games summary does (game-providers.mjs SUMS: bets that stood, every win). The finance panel books it as the provider's
 * usage (finance-sync.mjs gameNetEventsOf) and prices it with the provider's share (TingU 12 %). Our own games (Yörünge,
 * Rüzgâr) are left out: nobody takes a share of them, so they are no provider's cost.
 */
async function gameDayNets(day) {
  const { rows } = await db.query(
    `SELECT p.id AS provider, p.name, coalesce(s.stakes, 0) - coalesce(s.payouts, 0) AS cents
       FROM game_providers p
       LEFT JOIN (SELECT t.provider,
                         sum(coalesce(t.cents, t.amount * 100)) FILTER (WHERE t.kind = 'debit' AND t.state = 'ok') AS stakes,
                         sum(coalesce(t.cents, t.amount * 100)) FILTER (WHERE t.kind = 'credit') AS payouts
                    FROM game_wallet_tx t
                   WHERE t.created_at >= ($1::date::timestamp AT TIME ZONE 'Europe/Istanbul') AND t.created_at < (($1::date + 1)::timestamp AT TIME ZONE 'Europe/Istanbul')
                   GROUP BY t.provider) s ON s.provider = p.id
      WHERE (p.status <> 'off' OR s.provider IS NOT NULL) AND p.id <> ALL($2::text[])
      ORDER BY p.id`,
    [day, [...OWN_PROVIDERS]],
  );
  return rows.map((r) => ({ provider: r.provider, name: r.name, cents: Math.round(Number(r.cents)) }));
}

/** Hundredths of a coin as the panel's decimal text: -1234 → "-12.34". */
export const coinsText = (cents) => `${cents < 0 ? '-' : ''}${Math.floor(Math.abs(cents) / 100)}.${String(Math.abs(cents) % 100).padStart(2, '0')}`;

/** A finished day's games' net of each game provider as the panel's usage events, at the day's end in Turkey. */
export const gameNetEventsOf = (day, nets) =>
  nets.map(({ provider, name, cents }) => ({
    type: 'usage',
    idempotency_key: `usage-oyun-${provider}-${day}`,
    occurred_at: `${day}T20:59:59Z`,
    game_provider: provider,
    game_provider_name: name,
    service: 'oyun_net_kalan',
    period: day.slice(0, 7),
    coins: coinsText(cents),
    note: 'Similar Club: oyunların net kalanı (bahis − kazanç), jeton',
  }));

/** The finished days (an hour past midnight) after the last one sent, oldest first, a month at most a round. */
export async function syncGameNets() {
  const days = (
    await db.query(
      `SELECT to_char(d, 'YYYY-MM-DD') AS day
         FROM finance_sync s,
              generate_series(coalesce(s.game_day + 1, (SELECT (min(created_at) AT TIME ZONE 'Europe/Istanbul')::date FROM game_wallet_tx))::timestamp,
                              (((now() AT TIME ZONE 'Europe/Istanbul') - interval '1 hour')::date - 1)::timestamp, interval '1 day') AS d
        WHERE s.id = 1 ORDER BY d LIMIT 31`,
    )
  ).rows.map((r) => r.day);
  for (const day of days) {
    const events = gameNetEventsOf(day, await gameDayNets(day));
    const results = events.length ? await post(events) : [];
    const refused = results.find((r) => r.status === 'error');
    if (refused) throw new Error(`${day}: ${refused.error}`);
    await db.query('UPDATE finance_sync SET game_day = $1, game_error = NULL WHERE id = 1', [day]);
  }
  return days.length;
}

let timer = null;
let running = false;
async function round() {
  if (running) return;
  running = true;
  try {
    // A full batch (of rows, not of events) means more is waiting: keep going until caught up.
    while ((await syncOnce()).more);
  } catch (e) {
    console.error('finance sync', e.message);
    await db.query('UPDATE finance_sync SET last_error = $1 WHERE id = 1', [String(e.message).slice(0, 500)]).catch(() => {});
  }
  // The minutes apart from the money: their trouble never makes the money feed look stale.
  try {
    await syncUsage();
  } catch (e) {
    console.error('finance sync usage', e.message);
    await db.query('UPDATE finance_sync SET usage_error = $1 WHERE id = 1', [String(e.message).slice(0, 500)]).catch(() => {});
  }
  try {
    await syncGameNets();
  } catch (e) {
    console.error('finance sync games', e.message);
    await db.query('UPDATE finance_sync SET game_error = $1 WHERE id = 1', [String(e.message).slice(0, 500)]).catch(() => {});
  } finally {
    running = false;
  }
}

/** Starts the rounds when a key is set. */
export function startFinanceSync() {
  if (!KEY || timer) return;
  timer = setInterval(round, EVERY_MS);
  timer.unref();
  setTimeout(round, 2_000).unref();
  console.log(`finance sync on → ${URL_}`);
}
export const stopFinanceSync = () => timer && (clearInterval(timer), (timer = null));

export const financeSyncRoutes = {
  async 'GET /api/admin/finance-sync'(req) {
    const u = await auth(req);
    if (u.role !== 'admin') throw new HttpError(403, 'Yönetici hesabı gerekli');
    const s = (await db.query("SELECT last_id, last_ok_at, last_error, to_char(usage_day, 'YYYY-MM-DD') AS usage_day, usage_error, to_char(game_day, 'YYYY-MM-DD') AS game_day, game_error FROM finance_sync WHERE id = 1")).rows[0];
    const { behind, behindSince, queued } = await feedLag();
    const failures = (await db.query('SELECT key, error, attempts, next_try FROM finance_sync_failed ORDER BY created_at LIMIT 20')).rows;
    const failed = Number((await db.query('SELECT count(*) AS n FROM finance_sync_failed')).rows[0].n);
    return { enabled: !!KEY, lastId: Number(s.last_id), behind, behindSince, queued, lastOkAt: s.last_ok_at, lastError: s.last_error, failed, failures, usageDay: s.usage_day, usageError: s.usage_error, gameDay: s.game_day, gameError: s.game_error };
  },
};
