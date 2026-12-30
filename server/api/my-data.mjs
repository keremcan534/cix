// Verilerimin kopyası (Ayarlar › Verilerimin kopyasını iste): the UK GDPR right of access. Everything the server keeps
// about me, as one JSON document the app saves or shares as a file.
//
//   GET /api/me/export   → { format, generatedAt, notes, account, … }   (once in 24 hours: 429 with nextAt after that;
//                          429 too while the same account's copy is being made, or while AT_ONCE copies are)
//
// Every table that holds my personal data is read here, in one read-only snapshot: profile and sign-in, sessions and
// devices, follows and blocks, the direct messages I sent and received, Anlar, gifts sent and received, Çantam, the wallet
// (ledger, coin lots, diamond locks, purchases, VIP subscriptions, Jeton Noktası transfers, withdrawals, shop items, level drops, paid 1v1 minutes),
// API games (only for someone who played one), rooms, Etkinlik Merkezi (my events, places and the reminders sent to me), family, bonds, profile marks, agency, visits, reports I made, sanctions on me and my appeals, support tickets, the
// spending limit and Similar Ekibi notices written to me.
// Other people appear only as I already see them in the app: their id and name where I deal with them (a message, a
// gift, a follow). Never what is private to them or to the staff: who blocked or reported me, who visited my profile
// without the Abonelik (as GET /api/me/visitors), staff notes and which staff member acted, the room password, or the hashes,
// codes and risk flags kept to keep accounts safe. Short-lived records (sign-in codes, the match queue, who is in a
// room right now) are not included; they are deleted within hours.
// my-data-tables.mjs lists the tables read here and why the others that point at an account are not (the test holds
// every such table to one of the two lists).
// Kept for this: only when I last asked (data_exports, for the once-a-day limit); it goes with the account.
import { randomUUID } from 'node:crypto';

import { HttpError, JsonParts, PLAN_PER_CALL, SANCTION_SELECT, auth, db, filesOut, limit, longJob, profileOf, sanctionView, subActive } from './core.mjs';
import { spendLimitOf } from './spend-limit.mjs';
import { ticketsOf } from './support.mjs';
import { referralDataOf } from './referrals.mjs';
import { installSourceOf } from './install-source-rules.mjs';
import { guardsOfUser } from './guards.mjs';
import { marksDataOf } from './profile-marks.mjs';

export const EXPORT_HOURS = 24;

const num = (v) => (v === null || v === undefined ? null : Number(v));
const person = (id, name) => (id ? { id, name: name ?? null } : null);
/** People I block, or who block me: left out of the follow lists, as in the app. */
const NOT_BLOCKED = (col) => `NOT EXISTS (SELECT 1 FROM blocks b WHERE (b.blocker = $1 AND b.blocked = ${col}) OR (b.blocker = ${col} AND b.blocked = $1))`;

/** Rows read at a time from one of the copy's lists. */
const PAGE = 1000;
/** Copies being made now: one at a time per account, and a few in all (each holds a database connection). */
const making = new Set();
const AT_ONCE = 2;

/**
 * One of the copy's lists (messages, gifts, the ledger…), read only when the copy is written out (exportParts): a page
 * at a time through a cursor, so a busy account's long history never sits in memory as rows or as one string. Read
 * whole (before Dec 2026), 150.000 messages filled a 128 MB heap and the API spent minutes collecting garbage before
 * it died (test/my-data-big.test.mjs); a busy streamer's gifts and ledger rows would fill the production one.
 */
class Rows {
  constructor(name, sql, map) {
    this.name = name;
    this.sql = sql;
    this.map = map;
  }
}

/**
 * Everything about `uid`, read through `c` (one snapshot). The lists that grow with use are Rows, read when the copy
 * is written out (exportParts) in the same transaction.
 */
export async function exportOf(c, uid) {
  const all = async (sql, map = (x) => x) => (await c.query(sql, [uid])).rows.map(map);
  let lists = 0;
  const many = (sql, map = (x) => x) => new Rows(`copy_${++lists}`, sql, map);
  const u = (await c.query('SELECT * FROM users WHERE id = $1', [uid])).rows[0];

  const account = {
    id: u.id,
    name: u.name,
    ...profileOf(u),
    // Hareketli profil fotoğrafı (Rütbe, rank-media.mjs): the one kept, whether or not it shows now.
    animatedAvatarUrl: u.avatar_anim_url ?? null,
    birthDate: u.birth_date ? new Date(u.birth_date).toISOString().slice(0, 10) : null,
    phone: u.phone ?? null,
    role: u.role,
    messageRightSince: u.message_right_at ?? null,
    createdAt: u.created_at,
    balances: { coins: num(u.coins), diamonds: num(u.diamonds), ...(num(u.game_coins) ? { gameCoins: num(u.game_coins) } : {}), ...(num(u.game_cents) ? { gameCents: num(u.game_cents) } : {}) },
    svipXp: num(u.svip_xp),
    roomXp: num(u.room_xp),
    bondsHidden: u.bonds_hidden ?? false,
    equipped: u.equipped ?? {},
  };

  const signIn = many('SELECT provider, subject, email, created_at, last_used_at FROM auth_identities WHERE user_id = $1 ORDER BY created_at', (x) => ({
    provider: x.provider,
    subject: x.subject,
    email: x.email ?? null,
    createdAt: x.created_at,
    lastUsedAt: x.last_used_at,
  }));
  const sessions = many('SELECT device, scope, created_at, last_seen_at, expires_at FROM sessions WHERE user_id = $1 ORDER BY created_at', (x) => ({
    device: x.device,
    scope: x.scope,
    createdAt: x.created_at,
    lastSeenAt: x.last_seen_at,
    expiresAt: x.expires_at,
  }));
  const devices = many(
    `SELECT d.platform, d.model, d.os_version, d.app_version, a.first_seen_at, a.last_seen_at
       FROM device_accounts a JOIN device_registry d ON d.id = a.device_id WHERE a.user_id = $1 ORDER BY a.first_seen_at`,
    (x) => ({ platform: x.platform, model: x.model, osVersion: x.os_version, appVersion: x.app_version, firstSeenAt: x.first_seen_at, lastSeenAt: x.last_seen_at }),
  );
  const pushTokens = many('SELECT platform, kind, lang, updated_at FROM push_tokens WHERE user_id = $1', (x) => ({ platform: x.platform, kind: x.kind, lang: x.lang, updatedAt: x.updated_at }));

  const following = many(
    `${PLAN_PER_CALL} SELECT u.id, u.name, f.created_at FROM follows f JOIN users u ON u.id = f.followee WHERE f.follower = $1 AND u.deleted_at IS NULL AND ${NOT_BLOCKED('u.id')} ORDER BY f.created_at`,
    (x) => ({ ...person(x.id, x.name), since: x.created_at }),
  );
  const followers = many(
    `${PLAN_PER_CALL} SELECT u.id, u.name, f.created_at FROM follows f JOIN users u ON u.id = f.follower WHERE f.followee = $1 AND u.deleted_at IS NULL AND ${NOT_BLOCKED('u.id')} ORDER BY f.created_at`,
    (x) => ({ ...person(x.id, x.name), since: x.created_at }),
  );
  // Mesajlar: sohbetler I pinned or deleted from my list (dm_prefs).
  const chatPrefs = many(
    'SELECT u.id, u.name, p.pinned_at, p.cleared_upto FROM dm_prefs p JOIN users u ON u.id = p.peer WHERE p.user_id = $1 ORDER BY p.pinned_at DESC NULLS LAST',
    (x) => ({ with: person(x.id, x.name), pinnedAt: x.pinned_at ?? null, deletedUpTo: num(x.cleared_upto) || null }),
  );
  // Coins Bank ödeme bilgileri (coins-bank-pay.mjs): my WhatsApp number and IBANs, as I saved them.
  const coinsBankPay = many('SELECT whatsapp, ibans, updated_at FROM coins_bank_pay WHERE user_id = $1', (x) => ({ whatsapp: x.whatsapp ?? null, ibans: x.ibans, updatedAt: x.updated_at }));
  const blocked = many('SELECT u.id, u.name, b.created_at FROM blocks b JOIN users u ON u.id = b.blocked WHERE b.blocker = $1 ORDER BY b.created_at', (x) => ({
    ...person(x.id, x.name),
    since: x.created_at,
  }));

  const messages = many(
    `SELECT m.id, m.sender, m.recipient, m.body, m.image_url, m.event_id, m.created_at, m.read_at, m.retracted_at, m.paid_price, m.paid_opened_at, o.id AS other, o.name AS other_name
       FROM messages m JOIN users o ON o.id = CASE WHEN m.sender = $1 THEN m.recipient ELSE m.sender END
      WHERE m.sender = $1 OR m.recipient = $1 ORDER BY m.id`,
    (x) => ({
      id: num(x.id),
      direction: x.sender === uid ? 'sent' : 'received',
      with: person(x.other, x.other_name),
      // A message its writer took back, or a paid photo never paid for, is the writer's: the recipient's copy shows neither.
      text: x.sender !== uid && x.retracted_at ? 'Bu mesaj geri alındı' : x.sender !== uid && x.paid_price !== null && !x.paid_opened_at ? 'Ücretli fotoğraf (açılmadı)' : x.body,
      image: x.sender !== uid && (x.retracted_at || (x.paid_price !== null && !x.paid_opened_at)) ? null : (x.image_url ?? null),
      ...(x.retracted_at ? { takenBack: x.retracted_at } : {}),
      ...(x.paid_price !== null ? { paidPhoto: { price: Number(x.paid_price), openedAt: x.paid_opened_at } } : {}),
      // An event sent with it (Etkinlik Merkezi "Arkadaşına gönder").
      event: num(x.event_id),
      createdAt: x.created_at,
      readAt: x.read_at,
    }),
  );

  const moments = {
    posts: many('SELECT m.id, m.body, m.image_url, m.topic, m.created_at, m.deleted_at, e.title AS event_title FROM moments m LEFT JOIN events e ON e.id = m.event_id WHERE m.author = $1 ORDER BY m.id', (x) => ({
      id: num(x.id),
      text: x.body,
      image: x.image_url ?? null,
      topic: x.topic ?? null,
      event: x.event_title ?? null,
      createdAt: x.created_at,
      deletedAt: x.deleted_at,
    })),
    comments: many('SELECT id, moment, body, created_at, deleted_at FROM moment_comments WHERE author = $1 ORDER BY id', (x) => ({
      id: num(x.id),
      moment: num(x.moment),
      text: x.body,
      createdAt: x.created_at,
      deletedAt: x.deleted_at,
    })),
    likes: many('SELECT moment, created_at FROM moment_likes WHERE user_id = $1 ORDER BY created_at', (x) => ({ moment: num(x.moment), at: x.created_at })),
    commentLikes: many('SELECT comment, created_at FROM moment_comment_likes WHERE user_id = $1 ORDER BY created_at', (x) => ({ comment: num(x.comment), at: x.created_at })),
  };

  const gift = (x) => ({ id: num(x.id), giftId: x.gift_id, count: x.count, unitPrice: num(x.unit_price), total: num(x.total), place: x.place ?? null, room: x.room ?? null, at: x.created_at });
  const gifts = {
    sent: many('SELECT g.*, u.name AS other_name FROM gift_events g JOIN users u ON u.id = g.recipient WHERE g.sender = $1 ORDER BY g.id', (x) => ({
      ...gift(x),
      to: person(x.recipient, x.other_name),
    })),
    received: many(`${PLAN_PER_CALL} SELECT g.*, u.name AS other_name FROM gift_events g JOIN users u ON u.id = g.sender WHERE g.recipient = $1 ORDER BY g.id`, (x) => ({
      ...gift(x),
      from: person(x.sender, x.other_name),
    })),
  };

  // Çantam (backpack.mjs): what is in it, and each gift that came in (with its reward) or went out (its gift event).
  const backpack = {
    items: many('SELECT gift_id, count, updated_at FROM backpack_items WHERE user_id = $1 ORDER BY gift_id', (x) => ({ giftId: x.gift_id, count: x.count, at: x.updated_at })),
    moves: many('SELECT id, gift_id, delta, source, gift_event, created_at FROM backpack_moves WHERE user_id = $1 ORDER BY id', (x) => ({
      id: num(x.id),
      giftId: x.gift_id,
      change: x.delta,
      source: x.source,
      giftEvent: num(x.gift_event),
      at: x.created_at,
    })),
  };

  const wallet = {
    ledger: many('SELECT id, currency, amount, balance, reason, channel, counterparty, created_at FROM ledger WHERE user_id = $1 ORDER BY id', (x) => ({
      id: num(x.id),
      currency: x.currency,
      amount: num(x.amount),
      balance: num(x.balance),
      reason: x.reason,
      channel: x.channel ?? null,
      counterparty: x.counterparty ?? null,
      at: x.created_at,
    })),
    coinLots: many('SELECT id, channel, amount, remaining, lock_hours, source_user, created_at FROM coin_lots WHERE user_id = $1 ORDER BY id', (x) => ({
      id: num(x.id),
      channel: x.channel,
      amount: num(x.amount),
      remaining: num(x.remaining),
      lockHours: x.lock_hours,
      from: x.source_user ?? null,
      at: x.created_at,
    })),
    diamondLocks: many('SELECT id, amount, channel, unlock_at, status, sender, created_at FROM diamond_locks WHERE user_id = $1 ORDER BY id', (x) => ({
      id: num(x.id),
      amount: num(x.amount),
      channel: x.channel,
      unlockAt: x.unlock_at,
      status: x.status,
      from: x.sender ?? null,
      at: x.created_at,
    })),
    purchases: many('SELECT id, platform, product_id, transaction_id, coins, bonus, campaign_bonus, status, sandbox, created_at FROM purchases WHERE user_id = $1 ORDER BY id', (x) => ({
      id: num(x.id),
      platform: x.platform,
      productId: x.product_id,
      transactionId: x.transaction_id,
      coins: num(x.coins),
      bonus: num(x.bonus),
      campaignBonus: num(x.campaign_bonus),
      status: x.status,
      sandbox: x.sandbox,
      at: x.created_at,
    })),
    // Web mağazası (web-store.mjs): each order as it was shown and accepted, from where, and how it ended.
    storeOrders: many(
      'SELECT order_no, status, package_code, coins, bonus_coins, price_kurus, currency, provider, payment_id, sandbox, ip, user_agent, lang, consent, refund_kurus, created_at, credited_at, closed_at FROM store_orders WHERE user_id = $1 ORDER BY id',
      (x) => ({
        orderNo: x.order_no,
        status: x.status,
        package: x.package_code,
        coins: num(x.coins),
        bonusCoins: num(x.bonus_coins),
        priceKurus: num(x.price_kurus),
        currency: x.currency,
        provider: x.provider,
        paymentId: x.payment_id ?? null,
        sandbox: x.sandbox,
        ip: x.ip,
        userAgent: x.user_agent,
        lang: x.lang,
        consent: x.consent,
        refundKurus: x.refund_kurus === null ? null : num(x.refund_kurus),
        at: x.created_at,
        creditedAt: x.credited_at ?? null,
        closedAt: x.closed_at ?? null,
      }),
    ),
    // Abonelik (vip.mjs): the store's order number, not the purchase token (that one only the store and this server use).
    vipSubscriptions: many('SELECT id, platform, product_id, order_id, expires_at, auto_renewing, state, test, created_at FROM vip_subscriptions WHERE user_id = $1 ORDER BY id', (x) => ({
      id: num(x.id),
      platform: x.platform,
      productId: x.product_id,
      orderId: x.order_id ?? null,
      until: x.expires_at,
      autoRenewing: x.auto_renewing,
      state: x.state,
      test: x.test,
      at: x.created_at,
    })),
    // Jeton Noktası: the reference, note and address only on transfers I made myself.
    transfers: many(
      `${PLAN_PER_CALL} SELECT t.*, o.name AS other_name FROM coin_transfers t LEFT JOIN users o ON o.id = CASE WHEN t.from_user = $1 THEN t.to_user ELSE t.from_user END
        WHERE t.from_user = $1 OR t.to_user = $1 ORDER BY t.id`,
      (x) => ({
        id: num(x.id),
        kind: x.kind,
        direction: x.from_user === uid ? 'out' : 'in',
        with: person(x.from_user === uid ? x.to_user : x.from_user, x.other_name),
        coins: num(x.coins),
        diamonds: num(x.diamonds),
        valueTl: num(x.value_tl),
        ...(x.actor === uid ? { paymentRef: x.payment_ref ?? null, note: x.note ?? null, ip: x.ip ?? null } : {}),
        at: x.created_at,
      }),
    ),
    withdrawals: many('SELECT id, diamonds, usd, method, holder, account, status, note, ip, created_at, decided_at FROM withdrawals WHERE user_id = $1 ORDER BY id', (x) => ({
      id: num(x.id),
      diamonds: num(x.diamonds),
      usd: num(x.usd),
      method: x.method,
      holder: x.holder,
      account: x.account,
      status: x.status,
      note: x.note ?? null,
      ip: x.ip ?? null,
      at: x.created_at,
      decidedAt: x.decided_at,
    })),
    // Payoneer ile ödeme (payoneer.mjs): my Payoneer links and the transfers sent to them.
    payoneerLinks: many('SELECT env, payee_id, status, link_at, checked_at, created_at FROM payoneer_payees WHERE user_id = $1 ORDER BY created_at', (x) => ({
      sandbox: x.env === 'sandbox',
      payeeId: x.payee_id,
      status: x.status,
      linkedAt: x.link_at,
      checkedAt: x.checked_at,
      at: x.created_at,
    })),
    payoneerPayouts: many('SELECT kind, withdrawal_id, agency_payout_id, amount, currency, status, reason, sandbox, sent_at, done_at FROM payoneer_payouts WHERE user_id = $1 ORDER BY id', (x) => ({
      kind: x.kind,
      withdrawal: x.withdrawal_id === null ? null : num(x.withdrawal_id),
      agencyPayout: x.agency_payout_id === null ? null : num(x.agency_payout_id),
      amount: num(x.amount),
      currency: x.currency,
      status: x.status,
      reason: x.reason ?? null,
      sandbox: x.sandbox,
      sentAt: x.sent_at,
      doneAt: x.done_at,
    })),
    // Yayıncı görevleri (host-tasks.mjs): the rewards I got, and the minutes counted for me by day.
    hostTasks: many('SELECT task, start::text AS start, goal, done, reward, auto, created_at FROM host_task_claims WHERE user_id = $1 ORDER BY created_at, task', (x) => ({
      task: x.task,
      start: x.start,
      goal: x.goal,
      done: x.done,
      reward: num(x.reward),
      auto: x.auto,
      at: x.created_at,
    })),
    hostTaskMinutes: many('SELECT day::text AS day, mic, cam FROM host_task_minutes WHERE user_id = $1 ORDER BY day', (x) => ({ day: x.day, mic: x.mic, cam: x.cam })),
    // Yayıncı haftalık bonusu (host-bonus.mjs): the weeks I got one, and any taken back.
    hostBonuses: many('SELECT week_start::text AS week, earned, tier_from, bonus, created_at, reversed_at, reversed_amount, reverse_reason FROM host_bonuses WHERE user_id = $1 ORDER BY week_start', (x) => ({
      week: x.week,
      earned: num(x.earned),
      tier: num(x.tier_from),
      bonus: num(x.bonus),
      at: x.created_at,
      reversedAt: x.reversed_at ?? null,
      reversedDiamonds: x.reversed_amount === null ? null : num(x.reversed_amount),
      reverseReason: x.reverse_reason ?? null,
    })),
    shopItems: many('SELECT sku, kind, tier, price, starts_at, ends_at, source, origin, note, revoked_at, revoked_why, created_at FROM entitlements WHERE user_id = $1 ORDER BY id', (x) => ({
      sku: x.sku,
      kind: x.kind,
      tier: x.tier,
      price: num(x.price),
      startsAt: x.starts_at,
      endsAt: x.ends_at,
      source: x.source,
      origin: x.origin ?? null,
      // Mağaza hediyesi: the note its giver wrote (who gave it is the giver's data; `source` says it was a gift).
      ...(x.note ? { note: x.note } : {}),
      revokedAt: x.revoked_at,
      revokedWhy: x.revoked_why ?? null,
      at: x.created_at,
    })),
    // Mağaza hediyeleri I bought for someone else (economy.mjs POST /api/shop/gift): the item, what I paid, my note; who
    // got it is left out (their data).
    shopGiftsGiven: many('SELECT sku, kind, price, starts_at, ends_at, note, revoked_at, created_at FROM entitlements WHERE giver = $1 ORDER BY id', (x) => ({
      sku: x.sku,
      kind: x.kind,
      price: num(x.price),
      startsAt: x.starts_at,
      endsAt: x.ends_at,
      note: x.note ?? null,
      revokedAt: x.revoked_at,
      at: x.created_at,
    })),
    // Seviye düşmesi (levels-admin.mjs): each drop, and the Cömertlik / Yankı points the drops took off.
    // VIP aylık değerlendirme (vip-month.mjs): every point with its time, each month's decision, the protection periods bought.
    vipPoints: many('SELECT amount, source, at FROM vip_points WHERE user_id = $1 ORDER BY id', (x) => ({ amount: num(x.amount), source: x.source, at: x.at })),
    vipMonths: many('SELECT period_start, eval_at, level_start, level_end, period_points, keep_points, result, level_after, misses FROM vip_evaluations WHERE user_id = $1 ORDER BY id', (x) => ({
      from: x.period_start,
      at: x.eval_at,
      levelStart: x.level_start,
      levelReached: x.level_end,
      points: num(x.period_points),
      keep: num(x.keep_points),
      result: x.result,
      levelAfter: x.level_after,
      missesInARow: x.misses,
    })),
    vipExtensions: many('SELECT days, price, eval_before, eval_after, created_at FROM vip_extensions WHERE user_id = $1 ORDER BY id', (x) => ({ days: x.days, price: num(x.price), evalBefore: x.eval_before, evalAfter: x.eval_after, at: x.created_at })),
    levelDrops: many('SELECT system, from_level, to_level, points_before, points_after, idle_days, created_at FROM level_drops WHERE user_id = $1 ORDER BY id', (x) => ({
      system: x.system,
      fromLevel: x.from_level,
      toLevel: x.to_level,
      pointsBefore: num(x.points_before),
      pointsAfter: num(x.points_after),
      idleDays: x.idle_days,
      at: x.created_at,
    })),
    levelOffsets: many('SELECT system, points FROM level_offsets WHERE user_id = $1 ORDER BY system', (x) => ({ system: x.system, points: num(x.points) })),
    // Rütbe ayrıcalıkları (rank-privileges.mjs): their own on/off choices, what they used of a daily right, and a
    // suspension of their Rütbe rights with its reason (not who on the staff did it).
    rankPreferences: (await all('SELECT prefs, choices, updated_at FROM rank_user_preferences WHERE user_id = $1', (x) => ({ prefs: x.prefs, choices: x.choices, at: x.updated_at })))[0] ?? null,
    rankUsage: many('SELECT privilege, period, used FROM rank_privilege_usage WHERE user_id = $1 ORDER BY period, privilege', (x) => ({ privilege: x.privilege, day: x.period, used: x.used })),
    rankUsageEvents: many('SELECT privilege, period, amount, created_at, refunded_at FROM rank_privilege_usage_events WHERE user_id = $1 ORDER BY id', (x) => ({
      privilege: x.privilege,
      day: x.period,
      amount: x.amount,
      at: x.created_at,
      refundedAt: x.refunded_at,
    })),
    // Özel oda karşılama mesajları they wrote (rank-room-welcome.mjs), each by its room's owner's name.
    rankRoomWelcomes: many(
      'SELECT o.name AS room_owner, w.text, w.enabled, w.updated_at FROM rank_room_welcomes w JOIN users o ON o.id = w.owner_id WHERE w.author_id = $1 ORDER BY w.updated_at',
      (x) => ({ roomOwner: x.room_owner, text: x.text, enabled: x.enabled, at: x.updated_at }),
    ),
    // Kişiselleştirilmiş giriş efekti (rank-custom-entry.mjs): the approved one and the request.
    rankCustomEntry: many(
      'SELECT live_template, live_color, live_line, live_at, draft_template, draft_color, draft_line, draft_status, draft_at, reason FROM rank_custom_entries WHERE user_id = $1',
      (x) => ({ live: x.live_template ? { template: x.live_template, color: x.live_color, line: x.live_line, at: x.live_at } : null, request: x.draft_template ? { template: x.draft_template, color: x.draft_color, line: x.draft_line, status: x.draft_status, reason: x.reason, at: x.draft_at } : null }),
    ),
    streamerPenalties: many('SELECT type_name, diamonds, taken, reason, created_at, cancelled_at, cancel_reason, debt_dropped, returned FROM streamer_penalties WHERE user_id = $1 ORDER BY id', (x) => ({ type: x.type_name, diamonds: Number(x.diamonds), taken: Number(x.taken), reason: x.reason, at: x.created_at, cancelledAt: x.cancelled_at, cancelReason: x.cancel_reason, debtDropped: x.debt_dropped === null ? null : Number(x.debt_dropped), returned: x.returned === null ? null : Number(x.returned) })),
    rankSuspensions: many('SELECT reason, created_at, lifted_at, lift_reason FROM rank_suspensions WHERE user_id = $1 ORDER BY id', (x) => ({ reason: x.reason, at: x.created_at, liftedAt: x.lifted_at, liftReason: x.lift_reason })),
    paidOneOnOne: many(
      `SELECT p.kind, p.coins, p.payer, p.earner, p.created_at, o.id AS other, o.name AS other_name
         FROM paid_events p LEFT JOIN users o ON o.id = CASE WHEN p.payer = $1 THEN p.earner ELSE p.payer END
        WHERE p.payer = $1 OR p.earner = $1 ORDER BY p.id`,
      (x) => ({ kind: x.kind, coins: num(x.coins), role: x.payer === uid ? 'paid' : 'earned', with: person(x.other, x.other_name), at: x.created_at }),
    ),
    // Gifts and paid messages not written while the account had no gender check (earning-rule.mjs).
    unwrittenEarnings: many('SELECT amount, created_at FROM unpaid_earnings WHERE user_id = $1 ORDER BY id', (x) => ({ diamonds: num(x.amount), at: x.created_at })),
    income: many('SELECT source_type, diamonds, occurred_at FROM income_events WHERE streamer_id = $1 ORDER BY id', (x) => ({
      source: x.source_type,
      diamonds: num(x.diamonds),
      at: x.occurred_at,
    })),
    spendLimit: await spendLimitOf(c, uid),
  };

  const calls = many(
    `SELECT k.*, o.name AS other_name FROM calls k JOIN users o ON o.id = CASE WHEN k.caller = $1 THEN k.callee ELSE k.caller END
      WHERE k.caller = $1 OR k.callee = $1 ORDER BY k.id`,
    (x) => ({
      id: num(x.id),
      kind: x.kind,
      mode: x.mode,
      direction: x.caller === uid ? 'out' : 'in',
      with: person(x.caller === uid ? x.callee : x.caller, x.other_name),
      status: x.status,
      endReason: x.end_reason ?? null,
      iPaid: x.payer === uid,
      minutes: x.minutes,
      coins: num(x.coins),
      createdAt: x.created_at,
      startedAt: x.started_at,
      endedAt: x.ended_at,
    }),
  );

  const apiGames = {
    // API oyunları (game-providers.mjs): the games I opened (never the token), and every bet, win and bet given back.
    apiLaunches: many('SELECT provider, game, created_at, expires_at FROM game_sessions WHERE user_id = $1 ORDER BY created_at', (x) => ({
      provider: x.provider,
      game: x.game,
      at: x.created_at,
      until: x.expires_at,
    })),
    apiGames: many("SELECT provider, tx_id, kind, game, round_id, amount, game_leg, coin_leg, ref_tx, state, created_at FROM game_wallet_tx WHERE user_id = $1 AND state <> 'tombstone' ORDER BY created_at, tx_id", (x) => ({
      provider: x.provider,
      game: x.game,
      kind: x.kind,
      txId: x.tx_id,
      round: x.round_id ?? null,
      amount: num(x.amount),
      gameCoins: num(x.game_leg),
      coins: num(x.coin_leg),
      ...(x.ref_tx ? { of: x.ref_tx } : {}),
      state: x.state,
      at: x.created_at,
    })),
    // The number a provider knows me by (TingU), never our id.
    apiPlayerNumbers: many('SELECT provider, num, created_at FROM game_players WHERE user_id = $1 ORDER BY created_at', (x) => ({ provider: x.provider, number: String(x.num), at: x.created_at })),
  };
  // Only for someone who played one: everyone else's copy says nothing of games.
  const played = (
    await c.query("SELECT EXISTS (SELECT 1 FROM game_sessions WHERE user_id = $1) OR EXISTS (SELECT 1 FROM game_wallet_tx WHERE user_id = $1 AND state <> 'tombstone') AS played", [uid])
  ).rows[0].played;
  const games = played ? apiGames : undefined;
  // Şanslı hediye (lucky.mjs): every send of mine with its draws, only for someone who sent one.
  const sentLucky = (await c.query('SELECT EXISTS (SELECT 1 FROM lucky_sends WHERE user_id = $1) AS sent', [uid])).rows[0].sent;
  const luckyGifts = sentLucky
    ? many('SELECT gift_id, room, count, recipients, cost, shared, payout, best_mult, draws, created_at FROM lucky_sends WHERE user_id = $1 ORDER BY id', (x) => ({
        giftId: x.gift_id,
        room: x.room ?? null,
        count: x.count,
        to: x.recipients,
        cost: num(x.cost),
        shared: num(x.shared),
        payout: num(x.payout),
        best: x.best_mult,
        draws: x.draws,
        at: x.created_at,
      }))
    : undefined;

  const rooms = {
    owned: many('SELECT id, title, announcement, room_type, theme, bg_id, cover_url, cover_anim_url, created_at, closed_at FROM rooms WHERE owner = $1 ORDER BY created_at', (x) => ({
      id: x.id,
      title: x.title,
      announcement: x.announcement ?? '',
      type: x.room_type,
      theme: x.theme ?? null,
      // Oda süslemesi and Oda kapağı (room-decor.mjs): the free background and the uploaded card picture.
      background: x.bg_id ?? null,
      coverUrl: x.cover_url ?? null,
      // Dinamik oda kapağı (Rütbe): the animated card picture kept, whether or not it shows now.
      animatedCoverUrl: x.cover_anim_url ?? null,
      createdAt: x.created_at,
      closedAt: x.closed_at,
    })),
    // What my room shows over the free background, my own picture and the term I paid for (room-decor.mjs).
    decoration: many('SELECT pick, custom_url, custom_until, custom_paid_at, custom_price, custom_ref, custom_removed_at FROM room_decor WHERE owner = $1', (x) => ({
      showing: x.pick ?? null,
      customUrl: x.custom_url ?? null,
      customUntil: x.custom_until,
      customPaidAt: x.custom_paid_at,
      customPrice: num(x.custom_price),
      // Özel oda arka planı (Rütbe): the term came with my Rütbe, free (room-decor.mjs).
      customFromRank: String(x.custom_ref ?? '').startsWith('rank:'),
      customRemovedByStaffAt: x.custom_removed_at,
    })),
    admin: many('SELECT room_id, super FROM room_admins WHERE user_id = $1', (x) => ({ room: x.room_id, super: x.super })),
    dj: many('SELECT room_id, created_at FROM room_djs WHERE user_id = $1', (x) => ({ room: x.room_id, since: x.created_at })),
    member: many('SELECT room_id, status, created_at FROM room_members WHERE user_id = $1', (x) => ({ room: x.room_id, status: x.status, since: x.created_at })),
    bannedFrom: many('SELECT room_id, until, created_at FROM room_bans WHERE user_id = $1', (x) => ({ room: x.room_id, until: x.until, at: x.created_at })),
    visits: many('SELECT room, joined_at, left_at, seconds FROM presence_log WHERE user_id = $1 ORDER BY id', (x) => ({
      room: x.room,
      joinedAt: x.joined_at,
      leftAt: x.left_at,
      seconds: x.seconds,
    })),
    animations: many('SELECT room, animation_id, price, created_at FROM room_animations WHERE sender = $1 ORDER BY id', (x) => ({
      room: x.room,
      animation: x.animation_id,
      price: x.price,
      at: x.created_at,
    })),
    events: many('SELECT room_id, title, description, when_text, kind, cancelled_at, created_at FROM room_events WHERE creator = $1 ORDER BY id', (x) => ({
      room: x.room_id,
      title: x.title,
      description: x.description,
      when: x.when_text,
      kind: x.kind,
      cancelledAt: x.cancelled_at,
      at: x.created_at,
    })),
    eventsGoing: many('SELECT event_id, created_at FROM room_event_going WHERE user_id = $1', (x) => ({ event: num(x.event_id), at: x.created_at })),
    // Etkinlik Merkezi (events.mjs): the events I applied for, my places and the ones I came to.
    centreEvents: many('SELECT id, room_id, category, title, description, rules, cover_url, starts_at, ends_at, status, reject_reason, started_at, ended_at, created_at FROM events WHERE created_by = $1 ORDER BY id', (x) => ({
      id: num(x.id),
      room: x.room_id,
      category: x.category,
      title: x.title,
      description: x.description,
      rules: x.rules,
      cover: x.cover_url,
      startsAt: x.starts_at,
      endsAt: x.ends_at,
      status: x.status,
      rejectReason: x.reject_reason,
      startedAt: x.started_at,
      endedAt: x.ended_at,
      at: x.created_at,
    })),
    eventReservations: many('SELECT event_id, status, remind, created_at, updated_at FROM event_reservations WHERE user_id = $1 ORDER BY created_at', (x) => ({
      event: num(x.event_id),
      status: x.status,
      reminders: x.remind,
      at: x.created_at,
      changedAt: x.updated_at,
    })),
    eventsAttended: many('SELECT event_id, joined_at FROM event_participants WHERE user_id = $1 ORDER BY joined_at', (x) => ({ event: num(x.event_id), at: x.joined_at })),
    // The reminders sent to me, and whether I turned every event reminder off (Ayarlar › Bildirimler).
    eventReminders: many('SELECT event_id, kind, starts_at, sent_at FROM event_reminders_sent WHERE user_id = $1 ORDER BY sent_at', (x) => ({ event: num(x.event_id), kind: x.kind, eventStart: x.starts_at, at: x.sent_at })),
    eventRemindersOff: many('SELECT created_at FROM event_reminder_optout WHERE user_id = $1', (x) => ({ since: x.created_at })),
    music: many('SELECT title, artist, url, seconds, size, created_at, removed_at FROM music_tracks WHERE owner = $1 ORDER BY id', (x) => ({
      title: x.title,
      artist: x.artist,
      url: x.url,
      seconds: x.seconds,
      size: x.size,
      at: x.created_at,
      removedAt: x.removed_at,
    })),
  };

  const family = {
    membership: many('SELECT f.id, f.name, m.role, m.rank, m.joined_at FROM family_members m JOIN families f ON f.id = m.family_id WHERE m.user_id = $1', (x) => ({
      family: { id: num(x.id), name: x.name },
      role: x.role,
      rank: x.rank,
      since: x.joined_at,
    })),
    // Aile Faz 1: what the families' history says about me (joins, leaves, ranks), the leadership offers made to or by
    // me, and the invite links I made. The managers' reasons for putting someone out are theirs, not in here.
    history: many(
      "SELECT l.family_id, l.kind, l.created_at, l.detail - 'reason' AS detail FROM family_log l WHERE (l.target = $1 OR l.actor = $1) AND l.scope = 'social' ORDER BY l.id",
      (x) => ({ family: num(x.family_id), kind: x.kind, at: x.created_at, detail: x.detail }),
    ),
    transfers: many('SELECT family_id, from_user = $1 AS mine, created_at, outcome FROM family_transfers WHERE from_user = $1 OR to_user = $1 ORDER BY id', (x) => ({
      family: num(x.family_id),
      offeredByMe: x.mine,
      at: x.created_at,
      outcome: x.outcome ?? 'open',
    })),
    links: many('SELECT family_id, created_at, expires_at, uses FROM family_invite_links WHERE created_by = $1 ORDER BY created_at', (x) => ({ family: num(x.family_id), at: x.created_at, until: x.expires_at, uses: x.uses })),
    // Aile Faz 2: where I read the chat up to, my notification choices, mutes on me (the reason the manager wrote is
    // shown: it was told to me), and the rooms I linked.
    read: many('SELECT family_id, last_read, updated_at FROM family_reads WHERE user_id = $1', (x) => ({ family: num(x.family_id), upTo: num(x.last_read), at: x.updated_at })),
    prefs: many('SELECT chat, announcements, assistant, show_on_profile FROM family_prefs WHERE user_id = $1', (x) => ({ chat: x.chat, announcements: x.announcements, assistant: x.assistant, showOnProfile: x.show_on_profile })),
    mutes: many('SELECT family_id, until, reason, created_at FROM family_mutes WHERE user_id = $1 ORDER BY created_at', (x) => ({ family: num(x.family_id), until: x.until, reason: x.reason, at: x.created_at })),
    rooms: many('SELECT room_id, family_id, kind, linked_at FROM family_rooms WHERE linked_by = $1 ORDER BY linked_at', (x) => ({ room: x.room_id, family: num(x.family_id), kind: x.kind, at: x.linked_at })),
    // Aile Faz 3: my contribution points by source (and staff's corrections with their reason, which concern me), what
    // the server counted each day, the people I talked to by day, and the task rewards I took.
    points: many('SELECT family_id, metric, akp, axp, abp, day, reason, created_at, reversed_at, reverse_reason FROM family_score_events WHERE user_id = $1 ORDER BY id', (x) => ({ family: num(x.family_id), source: x.metric, akp: x.akp, axp: x.axp, abp: x.abp, day: x.day, reason: x.reason, at: x.created_at, reversed: x.reversed_at, reversedWhy: x.reverse_reason })),
    days: many('SELECT family_id, day, metric, n FROM family_day_counts WHERE user_id = $1 ORDER BY day, metric', (x) => ({ family: num(x.family_id), day: x.day, what: x.metric, n: num(x.n) })),
    talkedTo: many('SELECT day, count(*)::int AS n FROM family_day_peers WHERE user_id = $1 GROUP BY day ORDER BY day', (x) => ({ day: x.day, people: x.n })),
    tasks: many('SELECT task_id, family_id, period, akp, abp, claimed_at FROM family_task_claims WHERE user_id = $1 ORDER BY id', (x) => ({ task: x.task_id, family: num(x.family_id), period: x.period, akp: x.akp, abp: x.abp, at: x.claimed_at })),
    // Aile Faz 5: my own pieces, the chests I opened for my family and the Anıt stages I saw celebrated.
    pieces: many('SELECT item, family_id, since, until, revoked_at FROM family_member_owned WHERE user_id = $1 ORDER BY id', (x) => ({ item: x.item, family: num(x.family_id), since: x.since, until: x.until, revoked: x.revoked_at })),
    chestsOpened: many('SELECT family_id, tier, abp, item, opened_at FROM family_chest_opens WHERE opened_by = $1 ORDER BY id', (x) => ({ family: num(x.family_id), tier: x.tier, abp: x.abp, item: x.item, at: x.opened_at })),
    monumentSeen: many('SELECT season, stage, seen_at FROM family_monument_seen WHERE user_id = $1 ORDER BY seen_at', (x) => ({ month: x.season, stage: x.stage, at: x.seen_at })),
    // Aile Faz 6: what the scan noted about me, what staff decided and my appeal (staff's own note stays theirs).
    flags: many('SELECT family_id, kind, first_at, status, decided_at, appeal, appeal_at FROM family_suspicions WHERE user_id = $1 ORDER BY id', (x) => ({ family: num(x.family_id), kind: x.kind, at: x.first_at, status: x.status, decidedAt: x.decided_at, appeal: x.appeal, appealAt: x.appeal_at })),
    // Aile Faz 4: the challenges I opened, answered, disputed (with my words) or cancelled for my family.
    challenges: many(
      'SELECT id, from_family, to_family, status, days, starts_on, created_at, (created_by = $1) AS opened, (answered_by = $1) AS answered, CASE WHEN dispute_by = $1 THEN dispute_text END AS dispute, (cancelled_by = $1) AS cancelled FROM family_challenges WHERE $1 IN (created_by, answered_by, dispute_by, cancelled_by) ORDER BY id',
      (x) => ({ id: num(x.id), from: num(x.from_family), to: num(x.to_family), status: x.status, days: x.days, startsOn: x.starts_on, at: x.created_at, opened: x.opened, answered: x.answered, dispute: x.dispute, cancelled: x.cancelled }),
    ),
    led: many('SELECT id, name, tag, announcement, created_at, closed_at FROM families WHERE leader = $1 ORDER BY id', (x) => ({
      id: num(x.id),
      name: x.name,
      tag: x.tag ?? null,
      announcement: x.announcement ?? '',
      createdAt: x.created_at,
      closedAt: x.closed_at,
    })),
    requests: many('SELECT family_id, note, created_at FROM family_requests WHERE user_id = $1', (x) => ({ family: num(x.family_id), note: x.note ?? '', at: x.created_at })),
    invites: many('SELECT i.family_id, i.invited_by, u.name, i.created_at FROM family_invites i LEFT JOIN users u ON u.id = i.invited_by WHERE i.user_id = $1', (x) => ({
      family: num(x.family_id),
      by: person(x.invited_by, x.name),
      at: x.created_at,
    })),
    messages: many('SELECT family_id, body, kind, media_url, created_at, deleted_at FROM family_messages WHERE author = $1 ORDER BY id', (x) => ({ family: num(x.family_id), text: x.body, kind: x.kind, media: x.media_url ?? null, at: x.created_at, deletedAt: x.deleted_at })),
    checkins: many('SELECT family_id, day FROM family_checkins WHERE user_id = $1 ORDER BY day', (x) => ({ family: num(x.family_id), day: x.day })),
    chests: many('SELECT family_id, week, chest, coins, created_at FROM family_chest_claims WHERE user_id = $1 ORDER BY created_at', (x) => ({
      family: num(x.family_id),
      week: x.week,
      chest: x.chest,
      coins: x.coins,
      at: x.created_at,
    })),
  };

  const bonds = many(
    `SELECT b.*, b.gift_day::text AS gift_day_text, o.name AS other_name, o.id AS other FROM bonds b JOIN users o ON o.id = CASE WHEN b.a = $1 THEN b.b ELSE b.a END
      WHERE b.a = $1 OR b.b = $1 ORDER BY b.id`,
    (x) => ({
      id: num(x.id),
      kind: x.kind,
      status: x.status,
      requester: x.a === uid,
      with: person(x.other, x.other_name),
      giftCoins: num(x.gift_coins),
      talkPoints: x.talk_points,
      // What the nightly drop took, the level of the last write, the last day either sent the other a gift, and why
      // it ended when no one ended it by hand (idle, gone; a request: refund) (bond-life.mjs, migrations 099 and 104).
      // 'block' only to the one who blocked: the other is never told of a block (to them it ended, as by the other).
      pointsLost: num(x.points_lost),
      level: x.level,
      giftDay: x.gift_day_text ?? null,
      endReason: x.end_reason === 'block' && x.ended_by !== uid ? null : (x.end_reason ?? null),
      createdAt: x.created_at,
      acceptedAt: x.accepted_at,
      endedAt: x.ended_at,
    }),
  );

  const agency = {
    streamer: many(
      'SELECT a.id, a.name, s.method, s.contract, s.joined_at, s.ended_at, s.end_reason FROM agency_streamers s JOIN agencies a ON a.id = s.agency_id WHERE s.streamer_id = $1 ORDER BY s.id',
      (x) => ({ agency: { id: x.id, name: x.name }, method: x.method, contract: x.contract, joinedAt: x.joined_at, endedAt: x.ended_at, endReason: x.end_reason ?? null }),
    ),
    // What I wrote in agency groups (agency-chat.mjs).
    messages: many('SELECT a.name, m.body, m.created_at FROM agency_messages m JOIN agencies a ON a.id = m.agency_id WHERE m.author = $1 ORDER BY m.id', (x) => ({ agency: x.name, text: x.body, at: x.created_at })),
    requests: many('SELECT r.kind, r.method, r.note, r.status, r.created_at, r.decided_at, a.name FROM agency_requests r JOIN agencies a ON a.id = r.agency_id WHERE r.user_id = $1 ORDER BY r.id', (x) => ({
      agency: x.name,
      kind: x.kind,
      method: x.method,
      note: x.note ?? null,
      status: x.status,
      at: x.created_at,
      decidedAt: x.decided_at,
    })),
    transfers: many(
      `SELECT t.kind, t.status, t.reason, t.created_at, t.decided_at, f.name AS from_name, o.name AS to_name
         FROM agency_transfers t LEFT JOIN agencies f ON f.id = t.from_agency_id LEFT JOIN agencies o ON o.id = t.to_agency_id
        WHERE t.streamer_id = $1 ORDER BY t.id`,
      (x) => ({ kind: x.kind, status: x.status, from: x.from_name ?? null, to: x.to_name ?? null, reason: x.reason, at: x.created_at, decidedAt: x.decided_at }),
    ),
    owned: many(
      'SELECT id, code, name, status, country, region, contact_name, contact_phone, contact_email, description, created_at, approved_at, closed_at FROM agencies WHERE owner_id = $1 ORDER BY created_at',
      (x) => ({
        id: x.id,
        code: x.code,
        name: x.name,
        status: x.status,
        country: x.country,
        region: x.region,
        contact: { name: x.contact_name, phone: x.contact_phone, email: x.contact_email },
        description: x.description ?? '',
        createdAt: x.created_at,
        approvedAt: x.approved_at,
        closedAt: x.closed_at,
      }),
    ),
    // My agency assistant roles and the shares they gave me (agency-assistants.mjs).
    assistant: many(
      'SELECT a.name, x.code, x.assigned_at, x.ended_at, x.end_reason FROM agency_assistants x JOIN agencies a ON a.id = x.agency_id WHERE x.user_id = $1 ORDER BY x.id',
      (x) => ({ agency: x.name, code: x.code, assignedAt: x.assigned_at, endedAt: x.ended_at, endReason: x.end_reason ?? null }),
    ),
    // Requests to end my assistant role, made to me or by me as an owner (owners, 25 Nov 2026).
    assistantRemovals: many(
      'SELECT g.name, r.status, r.disputed_by, r.dispute_note, r.created_at, r.answered_at, r.resolved_at, r.user_id = $1 AS mine FROM agency_assistant_removals r JOIN agencies g ON g.id = r.agency_id WHERE r.user_id = $1 OR r.asked_by = $1 ORDER BY r.id',
      (x) => ({ agency: x.name, role: x.mine ? 'assistant' : 'owner', status: x.status, disputedBy: x.disputed_by ?? null, disputeNote: x.dispute_note ?? null, askedAt: x.created_at, answeredAt: x.answered_at ?? null, resolvedAt: x.resolved_at ?? null }),
    ),
    assistantShares: many('SELECT l.amount, l.wallet, l.pct, l.period, l.created_at FROM agency_assistant_ledger l WHERE l.user_id = $1 ORDER BY l.id', (x) => ({
      diamonds: Number(x.amount),
      toWallet: Number(x.wallet),
      pct: x.pct,
      period: x.period,
      at: x.created_at,
    })),
  };

  // Who opened my profile: as GET /api/me/visitors shows it (the count for everyone, the people with the Abonelik).
  const vip = subActive(u);
  const visitorRows = await all(
    `${PLAN_PER_CALL} SELECT v.visitor_id, u.name, v.visits, v.last_at FROM profile_visits v JOIN users u ON u.id = v.visitor_id
      WHERE v.owner_id = $1 AND v.last_at > now() - interval '7 days' AND u.deleted_at IS NULL AND ${NOT_BLOCKED('v.visitor_id')} ORDER BY v.last_at DESC`,
  );
  // Koruma (guards.mjs): whom I guard, who guards me (ended ones too) and my settings.
  const guard = await guardsOfUser(c, uid);
  const visits = {
    made: many('SELECT v.owner_id, u.name, v.visits, v.last_at FROM profile_visits v JOIN users u ON u.id = v.owner_id WHERE v.visitor_id = $1 ORDER BY v.last_at DESC', (x) => ({
      profile: person(x.owner_id, x.name),
      visits: x.visits,
      lastAt: x.last_at,
    })),
    visitorsLast7Days: visitorRows.length,
    visitors: vip ? visitorRows.map((x) => ({ ...person(x.visitor_id, x.name), visits: x.visits, lastAt: x.last_at })) : null,
  };

  const safety = {
    reportsMade: many('SELECT target_type, target_id, reason, note, status, created_at, handled_at FROM reports WHERE reporter = $1 ORDER BY id', (x) => ({
      type: x.target_type,
      target: x.target_id,
      reason: x.reason,
      note: x.note ?? '',
      status: x.status,
      at: x.created_at,
      handledAt: x.handled_at,
    })),
    // What the app shows of a sanction (core.mjs sanctionView): never the staff's notes or who they were.
    sanctions: many(`${SANCTION_SELECT} WHERE s.user_id = $1 ORDER BY s.id`, sanctionView),
    appeals: many('SELECT sanction_id, body, status, decision_note, created_at, decided_at FROM sanction_appeals WHERE user_id = $1 ORDER BY id', (x) => ({
      sanction: num(x.sanction_id),
      text: x.body,
      status: x.status,
      decision: x.status === 'open' ? null : (x.decision_note ?? null),
      at: x.created_at,
      decidedAt: x.decided_at,
    })),
    contactFilterRefusals: many('SELECT category, place, excerpt, created_at FROM contact_refusals WHERE user_id = $1 ORDER BY id', (x) => ({ category: x.category, place: x.place, text: x.excerpt, at: x.created_at })),
  };

  const notices = many('SELECT kind, title, body, link, created_at, removed_at FROM team_notices WHERE target = $1 ORDER BY id', (x) => ({
    kind: x.kind,
    title: x.title,
    text: x.body,
    link: x.link ?? null,
    at: x.created_at,
    removedAt: x.removed_at,
  }));
  const seenUpTo = (await c.query('SELECT last_id FROM team_notice_seen WHERE user_id = $1', [uid])).rows[0]?.last_id ?? null;
  const lastExport = (await c.query('SELECT last_at FROM data_exports WHERE user_id = $1', [uid])).rows[0]?.last_at ?? null;

  // Profile extras and the album (profiles.mjs), the Gizlilik choices and the call-history mark (privacy.mjs,
  // call-log.mjs), and the room invites and polls I took part in (room-social.mjs).
  const profileMore = {
    extras: (await all('SELECT height_cm, weight_kg, job, languages, zodiac, tags, relationship, education, slogan, country, updated_at FROM profile_extras WHERE user_id = $1'))[0] ?? null,
    album: many('SELECT url, created_at FROM profile_photos WHERE user_id = $1 ORDER BY id', (x) => ({ url: x.url, at: x.created_at })),
    // Özel albüm (private-album.mjs): my photos (staff's take-downs with their date and reason), and the albums I
    // opened and the people who opened mine, with what each paid.
    privateAlbum: many('SELECT url, created_at, removed_at, removed_reason FROM private_album_photos WHERE user_id = $1 ORDER BY id', (x) => ({ url: x.url, at: x.created_at, removedAt: x.removed_at, removedReason: x.removed_reason })),
    privateAlbumUnlocks: many(
      `SELECT a.coins, a.created_at, a.viewer, a.owner, o.name AS other_name FROM private_album_unlocks a
         LEFT JOIN users o ON o.id = CASE WHEN a.viewer = $1 THEN a.owner ELSE a.viewer END WHERE a.viewer = $1 OR a.owner = $1 ORDER BY a.id`,
      (x) => ({ coins: Number(x.coins), role: x.viewer === uid ? 'opened' : 'earned', with: { id: x.viewer === uid ? x.owner : x.viewer, name: x.other_name ?? null }, at: x.created_at }),
    ),
    // Ses tanıtımı (voice-intro.mjs): my profile's voice clip, or null.
    voice: (await all('SELECT voice_url, voice_ms, voice_at FROM users WHERE id = $1 AND voice_url IS NOT NULL', (x) => ({ url: x.voice_url, ms: x.voice_ms, at: x.voice_at })))[0] ?? null,
  };
  const privacy = {
    settings: (await all('SELECT profile_public, show_online, show_last_seen, show_current_room, dm_from, calls_from, invites_from, voice_calls, video_calls, message_push, push_close_only, auto_receive, auto_opener, auto_opener_seen, auto_send, profile_marks, marks_from, global_hide_name, silent_visit, vip_icon, vip_frame, discover_boost, updated_at FROM privacy_settings WHERE user_id = $1'))[0] ?? null,
    // Yakındakiler (nearby.mjs): my phone's last approximate location (the middle of a cell of about 5.5 km) and whether I hide my distance.
    nearby: (await all('SELECT lat, lon, located_at, hidden, moved_at, moves FROM user_nearby WHERE user_id = $1'))[0] ?? null,
    // Yükleme kaynağı (install-source.mjs): where Google Play said my install came from (an ad network, an invite …).
    installSource: await installSourceOf(c, uid),
    callHistoryClearedAt: (await all('SELECT cleared_at FROM call_history_cleared WHERE user_id = $1'))[0]?.cleared_at ?? null,
    // Ayarlar › Bildirimler (notify-prefs.mjs): which pushes I muted and until when I snoozed them.
    notifications: (await all('SELECT social, live, invites, agency, snooze_until, updated_at FROM notify_settings WHERE user_id = $1'))[0] ?? null,
  };
  // Otomatik mesaj (auto-chat.mjs, message-holds.mjs): my own templates, the rights I used, the automatic messages
  // sent in my name or to me, and the paid messages that waited for an answer (mine or to me).
  const autoChat = {
    templates: many('SELECT no, body, updated_at FROM auto_templates WHERE user_id = $1 ORDER BY no', (x) => ({ no: x.no, text: x.body, at: x.updated_at })),
    rightsUsed: many('SELECT day, kind, used FROM auto_quota WHERE user_id = $1 ORDER BY day, kind', (x) => ({ day: x.day, kind: x.kind, used: x.used })),
    sent: many('SELECT kind, recipient, template_no, created_at, replied_at FROM auto_sends WHERE sender = $1 ORDER BY id', (x) => ({ kind: x.kind, to: x.recipient, template: x.template_no, at: x.created_at, answeredAt: x.replied_at })),
    received: many('SELECT kind, sender, created_at, replied_at FROM auto_sends WHERE recipient = $1 ORDER BY id', (x) => ({ kind: x.kind, from: x.sender, at: x.created_at, answeredAt: x.replied_at })),
    waitedForAnswer: many(
      'SELECT payer, earner, coins, status, delivered_at, deadline_at, replied_at, returned FROM message_holds WHERE payer = $1 OR earner = $1 ORDER BY message_id',
      (x) => ({ role: x.payer === uid ? 'paid' : 'earner', with: x.payer === uid ? x.earner : x.payer, coins: num(x.coins), status: x.status, at: x.delivered_at, deadline: x.deadline_at, answeredAt: x.replied_at, returned: num(x.returned) }),
    ),
  };
  const roomSocial = {
    micInvitesSent: many('SELECT room_id, to_user, seat, status, created_at, answered_at FROM room_mic_invites WHERE from_user = $1 ORDER BY id', (x) => ({
      room: x.room_id, to: x.to_user, seat: x.seat, status: x.status, at: x.created_at, answeredAt: x.answered_at,
    })),
    micInvitesReceived: many('SELECT room_id, from_user, seat, status, created_at, answered_at FROM room_mic_invites WHERE to_user = $1 ORDER BY id', (x) => ({
      room: x.room_id, from: x.from_user, seat: x.seat, status: x.status, at: x.created_at, answeredAt: x.answered_at,
    })),
    pollsStarted: many('SELECT room_id, question, options, ends_at, closed_at, created_at FROM room_polls WHERE creator = $1 ORDER BY id', (x) => ({
      room: x.room_id, question: x.question, options: x.options, endsAt: x.ends_at, closedAt: x.closed_at, at: x.created_at,
    })),
    pollVotes: many('SELECT p.question, p.options, v.option, v.created_at FROM room_poll_votes v JOIN room_polls p ON p.id = v.poll_id WHERE v.user_id = $1 ORDER BY v.created_at', (x) => ({
      question: x.question, answer: x.options[x.option] ?? null, at: x.created_at,
    })),
    followerInvitesSent: many('SELECT room_id, recipients, created_at FROM room_follower_invites WHERE sent_by = $1 OR owner_id = $1 ORDER BY id', (x) => ({
      room: x.room_id, recipients: x.recipients, at: x.created_at,
    })),
    // Following rooms (room-follow.mjs): a follow is on the room's account, so it is named by its owner.
    roomsFollowed: many(
      `SELECT u.id, u.name, f.created_at FROM room_follows f JOIN users u ON u.id = f.owner_id WHERE f.user_id = $1 AND u.deleted_at IS NULL AND ${NOT_BLOCKED('u.id')} ORDER BY f.created_at`,
      (x) => ({ roomOf: person(x.id, x.name), since: x.created_at }),
    ),
    roomFollowers: many(
      `${PLAN_PER_CALL} SELECT u.id, u.name, f.created_at FROM room_follows f JOIN users u ON u.id = f.user_id WHERE f.owner_id = $1 AND u.deleted_at IS NULL AND ${NOT_BLOCKED('u.id')} ORDER BY f.created_at`,
      (x) => ({ ...person(x.id, x.name), since: x.created_at }),
    ),
    roomOpenNotices: many('SELECT room_id, recipients, created_at FROM room_open_notices WHERE owner_id = $1 ORDER BY id', (x) => ({
      room: x.room_id, recipients: x.recipients, at: x.created_at,
    })),
  };

  return {
    account,
    signIn,
    sessions,
    devices,
    pushTokens,
    follows: { following, followers },
    blocked,
    messages,
    chatPrefs,
    coinsBankPay,
    moments,
    gifts,
    backpack,
    wallet,
    calls,
    ...(games ? { games } : {}),
    ...(luckyGifts ? { luckyGifts } : {}),
    rooms,
    family,
    bonds,
    // İlişki (relationships.mjs, 151): which bond is my relationship, and my İlişki ayarları.
    relationship: {
      bond: num((await c.query('SELECT bond_id FROM relationship_members WHERE user_id = $1', [uid])).rows[0]?.bond_id ?? null),
      prefs: (await c.query('SELECT show_profile, show_ranking, show_level, show_days, share_memories, mic_effect, entry_effect, notify, updated_at FROM relationship_prefs WHERE user_id = $1', [uid])).rows[0] ?? null,
      // Faz 4: the memories I wrote (my words; the partner's stay theirs).
      memories: (
        await c.query(
          `SELECT m.body, m.cover, m.approved_at, m.created_at, m.deleted_at FROM relationship_memories m JOIN bonds x ON x.id = m.bond_id
            WHERE m.kind = 'text' AND ((x.a = $1 AND m.by_a) OR (x.b = $1 AND NOT m.by_a)) ORDER BY m.created_at`,
          [uid],
        )
      ).rows,
    },
    guard,
    // Profil izleri (profile-marks.mjs): the marks left on my photo (who, when, how it came off) and the ones I left.
    profileMarks: await marksDataOf(c, uid),
    // Kimlik ve yüz doğrulaması (verify.mjs): each check I opened, under which consent, its outcome and what the
    // document said (name, sex, 18 or over, country). The document's duplicate mark and the provider's session id
    // are not mine to read: the mark is a one-way code, the session is the provider's copy (deleted on schedule).
    identityChecks: many(
      `SELECT kind, status, provider, consent_version, consent_at, reasons, doc_name, doc_sex, doc_adult, doc_country, avatar_url,
              created_at, decided_at, provider_deleted_at FROM identity_checks WHERE user_id = $1 ORDER BY id`,
      (x) => ({
        kind: x.kind,
        status: x.status,
        provider: x.provider,
        consent: { version: x.consent_version, at: x.consent_at },
        reasons: x.reasons,
        document: x.kind === 'id' ? { name: x.doc_name, sex: x.doc_sex, adult: x.doc_adult, country: x.doc_country } : null,
        photo: x.avatar_url,
        at: x.created_at,
        decidedAt: x.decided_at,
        providerCopyDeletedAt: x.provider_deleted_at,
      }),
    ),
    agency,
    visits,
    profileMore,
    privacy,
    autoChat,
    roomSocial,
    safety,
    support: await ticketsOf(c, uid),
    // Arkadaşını Getir: my code, whose code I entered, and who entered mine.
    referrals: await referralDataOf(c, uid),
    notices,
    noticesSeenUpTo: num(seenUpTo),
    previousExport: lastExport,
  };
}

/** Writes one Rows list as JSON text through `put`, a page at a time. */
async function writeRows(c, uid, list, put) {
  await c.query(`DECLARE ${list.name} NO SCROLL CURSOR FOR ${list.sql}`, [uid]);
  let first = true;
  for (;;) {
    const { rows } = await c.query(`FETCH ${PAGE} FROM ${list.name}`);
    if (rows.length) put((first ? '[' : ',') + rows.map((x) => JSON.stringify(list.map(x)) ?? 'null').join(','));
    if (rows.length) first = false;
    if (rows.length < PAGE) break;
  }
  put(first ? '[]' : ']');
  await c.query(`CLOSE ${list.name}`);
}

/**
 * `doc` (exportOf's, inside its transaction) as JSON in Buffers, the same text JSON.stringify would give: each Rows
 * is left in the text as a marker no stored text can match (a NUL, which Postgres text can't hold, and a fresh id),
 * then read in its place. Buffers live outside the JavaScript heap; stored file addresses become this server's in
 * each piece (core.mjs filesOut; no address spans two pieces).
 */
export async function exportParts(c, uid, doc) {
  const mark = `\u0000${randomUUID()}:`;
  const lists = [];
  const text = JSON.stringify(doc, (k, v) => (v instanceof Rows ? `${mark}${lists.push(v) - 1}` : v));
  const open = JSON.stringify(mark).slice(0, -1);
  const parts = [];
  const put = (s) => s && parts.push(Buffer.from(filesOut(s)));
  let from = 0;
  for (let at = text.indexOf(open); at !== -1; at = text.indexOf(open, from)) {
    const end = text.indexOf('"', at + open.length);
    put(text.slice(from, at));
    await writeRows(c, uid, lists[Number(text.slice(at + open.length, end))], put);
    from = end + 1;
  }
  put(text.slice(from));
  return parts;
}

export const myDataRoutes = {
  async 'GET /api/me/export'(req) {
    const me = await auth(req);
    limit(`export:${me.id}`, 3, 'Çok sık istedin, biraz bekle');
    const last = (await db.query(`SELECT last_at, last_at + make_interval(hours => ${EXPORT_HOURS}) AS next_at, last_at > now() - make_interval(hours => ${EXPORT_HOURS}) AS recent FROM data_exports WHERE user_id = $1`, [me.id])).rows[0];
    if (last?.recent) {
      throw Object.assign(new HttpError(429, `Verilerinin kopyasını 24 saatte bir alabilirsin. Bir sonraki: ${new Date(last.next_at).toLocaleString('tr-TR', { timeZone: 'Europe/Istanbul', day: 'numeric', month: 'long', hour: '2-digit', minute: '2-digit' })}`), {
        extra: { code: 'export_wait', nextAt: last.next_at },
      });
    }
    // Not counted until it is ready (below), so a second request while one is being made would make another.
    if (making.has(me.id)) throw new HttpError(429, 'Verilerinin kopyası hazırlanıyor. Birkaç dakika sonra tekrar dene.');
    if (making.size >= AT_ONCE) throw new HttpError(429, 'Şu an çok sayıda veri kopyası hazırlanıyor. Birkaç dakika sonra tekrar dene.');
    making.add(me.id);
    let parts;
    try {
      // One consistent snapshot of every table, read only.
      const c = await db.connect();
      try {
        await c.query('BEGIN ISOLATION LEVEL REPEATABLE READ READ ONLY');
        // A long history's copy may take longer than a request's statement limit (core.mjs PG_LIMITS).
        await longJob(c);
        // Every cursor is read to its end (writeRows), so plan it as the plain query it replaced. By default Postgres
        // plans a cursor for its first tenth (cursor_tuple_fraction 0.1): a list sorted by id with no index on
        // (account, id) (gifts sent and received, direct messages, room visits, calls) then walked the whole table's
        // id index instead of reading the account's own rows through theirs and sorting them. Measured on a 6M-row
        // gift table (Dec 2026): 108,703 pages in 1.2 s instead of 24,132 pages in 0.12 s for a 24,052-gift account.
        await c.query("SELECT set_config('cursor_tuple_fraction', '1', true)");
        const data = await exportOf(c, me.id);
        parts = await exportParts(c, me.id, {
          format: 'similar-verilerim-1',
          generatedAt: new Date().toISOString(),
          notes: [
            'Bu dosya, Similar Club sunucusunda hesabınla ilgili tutulan kişisel verilerin kopyasıdır (UK GDPR, veri erişim hakkı).',
            'Diğer kişiler yalnızca uygulamada zaten gördüğün kadarıyla yer alır (kimlik ve ad).',
            'Tarihler UTC saatiyle, jeton ve elmas tutarları tam sayı olarak verilmiştir.',
          ],
          ...data,
        });
        await c.query('COMMIT');
      } catch (e) {
        await c.query('ROLLBACK').catch(() => {});
        throw e;
      } finally {
        c.release();
      }
      // Counted once the copy is ready, so a failed read doesn't use up the day.
      await db.query('INSERT INTO data_exports (user_id, last_at) VALUES ($1, now()) ON CONFLICT (user_id) DO UPDATE SET last_at = now()', [me.id]);
    } finally {
      making.delete(me.id);
    }
    return new JsonParts(parts);
  },
};
