// Similar Club API on our server, behind Caddy next to Postgres and LiveKit (docs/SUNUCU.md). One dependency: pg.
//
//   GET  /api/health                                            → { ok, db, version, uptime, warnings }   (public)
//   GET  /api/me                                                → { user }
//   GET  /api/ledger                                            → { rows }
//   GET  /api/ledger/diamonds, /api/ledger/gifts                 Kazanç Detayları (diamond-ledger.mjs)
//   POST /api/wallet/test-topup { amount, ref }   (test only)   → { user, replay }
//   POST /api/wallet/gift       { to, amount, ref } (test only) → { user, replay }
//   POST /api/wallet/exchange   { diamonds, ref, usdTry? }    → { user, replay, coins }
//   POST /api/wallet/spend      { amount, reason, ref }       → { user, replay }   (old apps' shop buys: economy.mjs)
// Coin sources and diamond locks (Gelir: çekilebilir / kilitli): wallet.mjs. Jeton Noktası, refunds and the
// audit view for disputes: jeton.mjs.
// Withdrawals (para çekme): withdraw.mjs. Kimlik ve yüz doğrulaması (Didit): verify.mjs. Store refunds read from Google Play: refunds.mjs.
// Sign-in and sessions: auth.mjs (e-mail codes: mail.mjs; WhatsApp phone check: whatsapp.mjs). Push: push.mjs.
// Gifts, catalog, rankings: gifts.mjs. The admins' own gifts (Yönetim › Hediyeler): custom-gifts.mjs. Store purchases: purchases.mjs; the VIP subscription (Abonelik): vip.mjs. Uploads: media.mjs. Voice token and presence: live.mjs. Profiles, follows, blocks, reports
// and account deletion: social.mjs (levels, extras, album and Vitrin of a profile: profiles.mjs). Direct messages:
// messages.mjs. Rooms: rooms.mjs (mic invites, polls, follower invites: room-social.mjs). Staff: admin.mjs.
// Gizlilik, who may reach me and Arkadaşlarım: privacy.mjs. Call history, heart levels and the call task: call-log.mjs.
// Support tickets: support.mjs, the AI's answers on them: support-ai.mjs. The data copy (UK GDPR access): my-data.mjs. The daily spending limit: spend-limit.mjs.
// Arkadaşını Getir, the welcome coins and which packs still carry the first-purchase gift: referrals.mjs.
// Çantam (free gifts from rewards, sent without coins): backpack.mjs.
// Sıralama's Oda XP board: room-xp.mjs.
// Oyun masası, a room's free game table (Okey, Pişti, Batak, Ludo, Fiske): tables.mjs.
// A room's Katkı sıralaması (Cömertlik and Yankı by hour, day, week): room-contrib.mjs.
// API oyunları, third-party games paid from our wallet by the provider's server (seamless wallet): game-providers.mjs.
// Patron koltuğu: boss-seat.mjs. A room left without its owner and admins rests: room-autoclose.mjs.
// Agency network (top/sub agencies, commission, performance tiers, payouts, transfers): agency.mjs for
// agencies and streamers, agency-admin.mjs for the centre (docs/AJANS_HIYERARSI.md).
// Every call except sign-in, health and the catalog needs "Authorization: Bearer <session>". Finance Control's server
// calls the admin routes it may with its own key instead (panel.mjs).
// Error reporting, the app's remote config and kill switches, and the health warnings: reporting.mjs,
// features.mjs, alerts.mjs.
import fs from 'node:fs';
import http from 'node:http';

// First, so its console.error hook is in place before anything else runs.
import { failed } from './reporting.mjs';
import { accountDeleteRoutes, startEraseSweep, stopEraseSweep } from './account-delete.mjs';
import { startUnfinishedSweep, stopUnfinishedSweep } from './signup-unfinished.mjs';
import { adminRoutes, startReportEvidenceSweep, stopReportEvidenceSweep } from './admin.mjs';
import { userCardRoutes } from './user-card.mjs';
import { userSummaryRoutes } from './user-summary.mjs';
import { coinEconomyRoutes } from './coin-economy.mjs';
import { freeCoinRoutes } from './free-coins.mjs';
import { shopEarningRoutes } from './shop-earnings.mjs';
import { diditCostRoutes } from './didit-cost.mjs';
import { smsCostRoutes } from './sms-cost.mjs';
import { lookupRoutes } from './public-no.mjs';
import { alertRoutes, warningCodes } from './alerts.mjs';
import { serverLoadRoutes, startServerLoad, stopServerLoad } from './server-load.mjs';
import { CONFIG_CACHE, configRoutes, gate } from './features.mjs';
import { agencyRoutes } from './agency.mjs';
import { agencyAdminRoutes, startAgencyJobs } from './agency-admin.mjs';
import { agencyLevelRoutes } from './agency-levels.mjs';
import { agencyAnalysisRoutes } from './agency-analysis.mjs';
import { paydayRoutes } from './payday.mjs';
import { adCohortRoutes } from './ad-cohort.mjs';
import { googleAdsRoutes } from './google-ads.mjs';
import { agencyChatRoutes } from './agency-chat.mjs';
import { agencyAssistantRoutes } from './agency-assistants.mjs';
import { agencyAssistantAdminRoutes } from './agency-assistants-admin.mjs';
import { agencyLeaveRoutes } from './agency-leave.mjs';
import { recordIncome } from './agency-lib.mjs';
import { authRoutes, startOtpSweep, stopOtpSweep, withSignIn } from './auth.mjs';
import { backpackRoutes } from './backpack.mjs';
import { bondRoutes, startBondSweep, stopBondSweep } from './bonds.mjs';
import { relationshipRoutes } from './relationships.mjs';
import { startRelationshipXp } from './relationship-xp.mjs';
import { startRelationshipDecay } from './relationship-decay.mjs';
import { startRelationshipRanks } from './relationship-ranks.mjs';
import { myLevelPoints } from './wealth-points.mjs';
import { addVipPoints } from './vip-month.mjs';
import { GAME_WALLET_PATH, gameProviderRoutes, gameWallet } from './game-providers.mjs';
import { roomXpRoutes } from './room-xp.mjs';
import { EXCHANGE, SHOP, exchangeCoins } from './catalog.mjs';
import { financeSyncRoutes, startFinanceSync, stopFinanceSync } from './finance-sync.mjs';
import { STORE_WEBHOOK_PATH, storeRoutes, storeWebhook } from './web-store-routes.mjs';
import { storeAdminRoutes } from './web-store-admin.mjs';
import { storeAppRoutes } from './web-store-app.mjs';
import { noteStoreProxy, startStoreJobs, stopStoreJobs, storeApiAlias, storeRootOf } from './web-store.mjs';
import { sendStorePage } from './web-store-pages.mjs';
import { answer, langOf } from './i18n.mjs';
import { FILE_PATH, HttpError, JsonParts, RawText, allow, auth, claimRef, clientIp, db, dbBusy, env, filesOut, int, migrate, once, readJson, sha, tx, userId } from './core.mjs';
import { crewRoutes } from './crew.mjs';
import { dmRightRoutes } from './dm-right.mjs';
import { crewErrorOf } from './crew-rule.mjs';
import { giftRoutes } from './gifts.mjs';
import { auditPanel, panelOf, panelUser } from './panel.mjs';
import { sendArt } from './art.mjs';
import { refreshAutoWords, startAutoWords, stopAutoWords } from './auto-words.mjs';
import { startFxOrder, stopFxOrder } from './fx-order.mjs';
import { allGifts, customGiftRoutes, refreshCustomGifts, sendCustomFx, sendOpeningFx, startCustomGifts, stopCustomGifts, hasRankGifts } from './custom-gifts.mjs';
import { luckyRoutes } from './lucky.mjs';
import { refreshLuckyArt, sendLuckyFx, startLuckyArt, stopLuckyArt } from './lucky-art.mjs';
import { addCatalogPack, emojiRoutes, refreshEmoji, startEmoji, stopEmoji } from './emoji.mjs';
import { refreshLevels, roomPoints, startLevels, stopLevels, topPoints } from './levels.mjs';
import { levelRoutes, startLevelDecay, stopLevelDecay } from './levels-admin.mjs';
import { rankPrivilegeRoutes, refreshRankPrivileges, startRankPrivileges, stopRankPrivileges } from './rank-privileges.mjs';
import { rankPrivilegeAdminRoutes } from './rank-privileges-admin.mjs';
import { rankWelcomeRoutes } from './rank-room-welcome.mjs';
import { rankCustomEntryRoutes } from './rank-custom-entry.mjs';
import { birthdayRoutes, startBirthdays, stopBirthdays } from './birthday.mjs';
import { rankTranslateRoutes } from './rank-translate.mjs';
import { startRankNotices, stopRankNotices } from './rank-lifecycle.mjs';
import { startFineDebts, stopFineDebts, streamerPenaltyRoutes } from './streamer-penalty.mjs';
import { registerReadiness } from './rank-privileges.mjs';
import { allShopItems, ownerShopMoves, ownerShopWaves, refreshShopItems, sendShopFx, shopRoutes, startShopItems, stopShopItems } from './shop-items.mjs';
import { refreshRoomBgs, roomBgRoutes, startRoomBgs, stopRoomBgs } from './room-bgs.mjs';
import { addVipSet } from './vip-set.mjs';
import { addAnimWaves } from './anim-waves.mjs';
import { addRankWaves } from './rank-waves.mjs';
import { addRankGifts } from './rank-gift-seed.mjs';
import { guardRoutes, startGuardSweep, stopGuardSweep } from './guards.mjs';
import { FX_PATH, sendFx } from './fx.mjs';
import { jetonRoutes } from './jeton.mjs';
import { coinsBankPayRoutes } from './coins-bank-pay.mjs';
import { liveRoutes } from './live.mjs';
import { economyRoutes, grantInTx } from './economy.mjs';
import { levelRewardRoutes } from './level-rewards.mjs';
import { taskRewardRoutes } from './task-rewards.mjs';
import { roleGiftRoutes, startRoleGifts, stopRoleGifts } from './role-gifts.mjs';
import { familyRoutes } from './families.mjs';
import { familyMoreRoutes } from './family-more.mjs';
import { familyManageRoutes } from './family-manage.mjs';
import { familyChatRoutes } from './family-chat.mjs';
import { familyRankEmblemRoutes } from './family-rank-emblem.mjs';
import { familyRoomRoutes } from './family-rooms.mjs';
import { familyScoreRoutes } from './family-score.mjs';
import { familyCompeteRoutes } from './family-compete.mjs';
import { familyEcoRoutes } from './family-eco.mjs';
import { familyGuardRoutes } from './family-guard.mjs';
import { familyAdminRoutes, startFamilySweep, stopFamilySweep } from './family-admin.mjs';
import { exchangeOk } from './live-registry.mjs';
import { live, liveSettingsRoutes, refreshLive, startLiveSync, stopLiveSync } from './live-settings.mjs';
import { mediaRoutes, sendFile } from './media.mjs';
import { sendThumb, startThumbWarm, stopThumbWarm, wantsThumb } from './thumbs.mjs';
import { messageRoutes, photoTakenBack } from './messages.mjs';
import { autoChatRoutes, startAutoChat, stopAutoChat } from './auto-chat.mjs';
import { startHoldSweep, stopHoldSweep } from './message-holds.mjs';
import { startVoiceScanSweep, stopVoiceScanSweep, voiceScanRoutes } from './dm-voice-scan.mjs';
import { startCallNoticeSweep, stopCallNoticeSweep, systemNoticeRoutes } from './system-notices.mjs';
import { startFamilyStreamerSweep, stopFamilyStreamerSweep } from './family-streamer.mjs';
import { startWomanNoticeSweep, stopWomanNoticeSweep } from './woman-notices.mjs';
import { momentRoutes } from './moments.mjs';
import { oneOnOneRoutes, startCallSweep, stopCallSweep } from './one-on-one.mjs';
import { callLogRoutes } from './call-log.mjs';
import { privacyRoutes, startPrivacyPerks, stopPrivacyPerks } from './privacy.mjs';
import { nearbyRoutes, startNearby, stopNearby } from './nearby.mjs';
import { installSourceRoutes } from './install-source.mjs';
import { adBuyersRoutes } from './ad-buyers.mjs';
import { firstTopupRoutes } from './first-topup.mjs';
import { notifyPrefsRoutes } from './notify-prefs.mjs';
import { purchaseRoutes } from './purchases.mjs';
import { pkRoutes } from './pk.mjs';
import { crossPkRoutes } from './pk-cross.mjs';
import { profileRoutes } from './profiles.mjs';
import { voiceIntroRoutes } from './voice-intro.mjs';
import { profilePhotoRoutes } from './profile-photos.mjs';
import { privateAlbumRoutes } from './private-album.mjs';
import { pushRoutes } from './push.mjs';
import { roomRoutes } from './rooms.mjs';
import { sanctionRoutes, startSanctionSweep, stopSanctionSweep } from './sanctions.mjs';
import { adReportRoutes } from './ad-reports.mjs';
import { socialRoutes } from './social.mjs';
import { supportAiRoutes } from './support-ai.mjs';
import { supportRoutes } from './support.mjs';
import { myDataRoutes } from './my-data.mjs';
import { spendLimitRoutes } from './spend-limit.mjs';
import { teamRoutes } from './team.mjs';
import { bannerRoutes } from './banners.mjs';
import { calendarRoutes, startCalendar, stopCalendar } from './calendar.mjs';
import { introRoutes } from './intro-screens.mjs';
import { TEST_ADMIN } from './test-admin.mjs';
import { djLiveRoutes } from './dj-live.mjs';
import { musicRoutes, startMusicSweep, stopMusicSweep } from './music.mjs';
import { danceRoutes, sendDanceFile, startDance, stopDance } from './dance.mjs';
import { roomVideoRoutes } from './room-video.mjs';
import { roomLevelsAdminRoutes } from './room-levels-admin.mjs';
import { roomSeatColorRoutes, startSeatColorSweep } from './room-seat-color.mjs';
import { roomRankRoutes, startRoomRank } from './room-rank.mjs';
import { cilveRoutes } from './cilve.mjs';
import { roomFxRoutes } from './room-fx.mjs';
import { rankEmojiPack, rankEmojiRoutes } from './rank-emoji.mjs';
import { roomEventRoutes } from './room-events.mjs';
import { eventRoutes, startEventSweep, stopEventSweep } from './events.mjs';
import { roomSocialRoutes } from './room-social.mjs';
import { startTables, stopTables, tableRoutes } from './tables.mjs';
import { roomFollowRoutes } from './room-follow.mjs';
import { roomModlogRoutes } from './room-modlog.mjs';
import { roomMemberRoutes } from './room-members.mjs';
import { roomOwnerRoutes } from './room-owner.mjs';
import { roomContribRoutes } from './room-contrib.mjs';
import { roomRocketRoutes, sendRocketFx, startRocketSweep, stopRocketSweep } from './room-rocket.mjs';
import { roomDecorRoutes, startDecorSweep, stopDecorSweep } from './room-decor.mjs';
import { rankMediaRoutes, startRankMedia, stopRankMedia } from './rank-media.mjs';
import { bossSeatRoutes, startBossSweep, stopBossSweep } from './boss-seat.mjs';
import { startRoomXpSweep, stopRoomXpSweep } from './room-xp-add.mjs';
import { startStaffSweep, stopStaffSweep } from './room-autoclose.mjs';
import { startSeatSettle, stopSeatSettle } from './seat-settle.mjs';
import { TEST_DAILY, creditCoins, giftCoins, playCoinsToday, spendDiamonds, walletRoutes as walletInfoRoutes } from './wallet.mjs';
import { whatsappRoutes } from './whatsapp.mjs';
import { closeLines, lineRoutes, openLine } from './live-line.mjs';
import { ORBIT_FACE, ORBIT_LINE, ORBIT_PATH, openOrbitLine, orbitRoutes, recoverOrbit, startOrbit, stopOrbit } from './orbit.mjs';
import { sendFace } from './own-games.mjs';
import { WIND_PATH, recoverWind, startWind, stopWind, windRoutes } from './wind.mjs';
import { withdrawRoutes } from './withdraw.mjs';
import { RETURN_HTML as PAYONEER_RETURN_HTML, RETURN_PATH as PAYONEER_RETURN, payoneerRoutes, startPayoneerJobs } from './payoneer.mjs';
import { financeGuardRoutes, startFinanceSweep } from './finance-guard.mjs';
import { startVerifySweep, stopVerifySweep, verifyRoutes } from './verify.mjs';
import { hostBonusRoutes, startHostBonus, stopHostBonus } from './host-bonus.mjs';
import { diamondLedgerRoutes } from './diamond-ledger.mjs';
import { startVipMonth, stopVipMonth, vipMonthRoutes } from './vip-month.mjs';
import { startVipLapse, stopVipLapse, vipLapseRoutes } from './vip-lapse.mjs';
import { refundSyncRoutes, startRefundSync, stopRefundSync } from './refunds.mjs';
import { refreshOwnSubscription, startVipRecheck, stopVipRecheck, vipRoutes } from './vip.mjs';
import { referralRoutes } from './referrals.mjs';
import { markRoutes } from './profile-marks.mjs';
import { markKindRoutes, refreshMarkKinds, startMarkKinds, stopMarkKinds } from './mark-kinds.mjs';
import { bondAdminRoutes } from './bond-admin.mjs';
import { bondLookRoutes, refreshBondLooks, startBondLooks, stopBondLooks } from './bond-looks.mjs';

const PORT = Number(env.API_PORT ?? 7890);
const TEST_TOPUP = env.ALLOW_TEST_TOPUP === '1';
/** The deployed commit: the deploy writes it to version.txt (server.yml); "dev" in the repo. */
const VERSION = (() => {
  try {
    return fs.readFileSync(new URL('./version.txt', import.meta.url), 'utf8').trim() || 'dev';
  } catch {
    return 'dev';
  }
})();
const STARTED = Date.now();
/** Test top-ups: the coin pack sizes; at most TEST_DAILY play coins per user per day (wallet.mjs). */
const TOPUP_PACKS = [1000, 5000, 10000, 50000, 100000];
const GIFT_MAX = 1_000_000;
/** Largest single diamond → coin exchange (the users table holds bigint, this keeps one request sane). */
const EXCHANGE_MAX = 1_000_000_000;
/**
 * Web origins allowed to call this: the dev server, the GitHub Pages preview, and the exact origins in
 * ALLOWED_ORIGINS (comma separated, e.g. the product's own domain). Native apps send no Origin.
 */
const ORIGIN = /^(https?:\/\/(localhost|127\.0\.0\.1)(:\d+)?|https:\/\/[a-z0-9-]+\.github\.io)$/;
const EXTRA_ORIGINS = new Set((env.ALLOWED_ORIGINS ?? '').split(',').map((s) => s.trim()).filter(Boolean));
/** The website, for its game pages' own routes only (Yörünge, orbit.mjs; Rüzgâr, wind.mjs). */
const SITE_ORIGIN = /^https:\/\/(www\.)?similarclub\.online$/;
/**
 * Requests per minute. Sign-in is counted per IP. Everything else per session, plus a wider per-IP ceiling:
 * Turkish mobile carriers put many phones behind one address (CGNAT), so a per-IP limit alone would block
 * real people at busy hours. Env overrides for load tests and CI.
 * A session's was 120 until 23 Dec 2026. Going in and out of a room is about 30 requests and opening a chat about 10,
 * so people looking round a few rooms were refused (819 times in three hours, at most 115 in a minute).
 */
const RATE_AUTH = Number(env.RATE_AUTH ?? 20);
const RATE_ALL = Number(env.RATE_ALL ?? 300);
const RATE_IP = Number(env.RATE_IP ?? Math.max(RATE_ALL * 5, 600));
// Stored files opened from one address in a minute (many phones can share one, and a feed is many photos).
const RATE_FILES = Number(env.RATE_FILES ?? 3000);
const LOG = env.LOG_REQUESTS !== '0';
/** Paths without the limit: LiveKit's signed webhooks and the uptime check. */
const UNLIMITED = new Set(['/api/livekit/webhook', '/api/health']);
/**
 * Gift sends have their own, wider budget (owners, 21 Nov 2026: a fast combo in a busy room ran into "Çok fazla
 * istek"). They don't use up the session's budget for the room's reads, and the room's reads don't stop a send. Each
 * route still has its own per-person limit (gifts.mjs, lucky.mjs), and a newer app sends a burst of Şanslı combo taps as
 * one request (lucky.mjs `times`).
 */
const SEND_PATHS = new Set(['/api/gifts/send', '/api/lucky/send']);
const RATE_SEND = Number(env.RATE_SEND ?? 600);
const RATE_SEND_IP = Number(env.RATE_SEND_IP ?? Math.max(RATE_SEND * 5, 3000));
/**
 * A game provider's server (game-providers.mjs) calls for every bet of every player from a few addresses: a budget of
 * its own per address, never a person's or the phones' one.
 */
const RATE_GAME_WALLET = Number(env.RATE_GAME_WALLET ?? 6000);
const RATE_STORE_WEBHOOK = Number(env.RATE_STORE_WEBHOOK ?? 1200);
/** Web store pages per address a minute (web-store-pages.mjs): a page and its few assets. */
const RATE_STORE_PAGES = Number(env.RATE_STORE_PAGES ?? 600);

// --- Test server: admins at the top of everything (test-admin.mjs) ------------------------------------------------
const ADMIN_COINS_MIN = 5_000_000;
const ADMIN_COINS = 10_000_000;
const ADMIN_RANK = [...SHOP.values()].filter((x) => x.kind === 'noble').sort((a, b) => b.tier - a.tier)[0];
/** An unrevoked row of the top rank that lasts past tomorrow (a new term then starts where it ends). */
const RANKED = `SELECT 1 FROM entitlements WHERE user_id = $1 AND sku = $2 AND revoked_at IS NULL AND (ends_at IS NULL OR ends_at > now() + interval '1 day')`;

/**
 * On the test server, tops up an admin account on GET /api/me: coins back to 10 million once under 5 million (play
 * money on the 'test' channel, past TEST_DAILY: it is the owner's own testing), SVIP 10, the top room level and the
 * top noble rank (a staff grant at price 0, ADMIN_RANK.days long, renewed a day before it ends). The account row is
 * locked and everything read again under the lock, so two /me calls at once fill once. Returns whether it ran.
 */
async function fillTestAdmin(u) {
  if (!TEST_ADMIN || u.role !== 'admin') return false;
  // The top VIP level as Seviye ayarları have it.
  const svipTop = topPoints('vip');
  const roomTop = roomPoints().at(-1);
  const full = (x) => Number(x.coins) >= ADMIN_COINS_MIN && Number(x.svip_xp) >= svipTop && Number(x.room_xp) >= roomTop;
  if (full(u) && (await db.query(RANKED, [u.id, ADMIN_RANK.sku])).rowCount) return false;
  await tx(async (c) => {
    const me = (await c.query('SELECT coins, svip_xp, room_xp FROM users WHERE id = $1 FOR UPDATE', [u.id])).rows[0];
    const stamp = Date.now().toString(36);
    const coins = Number(me.coins);
    if (coins < ADMIN_COINS_MIN) await creditCoins(c, u.id, [{ channel: 'test', amount: ADMIN_COINS - coins }], 'Test yüklemesi', `test-admin-${stamp}`);
    await c.query('UPDATE users SET svip_xp = greatest(svip_xp, $2), room_xp = greatest(room_xp, $3) WHERE id = $1', [u.id, svipTop, roomTop]);
    if (!(await c.query(RANKED, [u.id, ADMIN_RANK.sku])).rowCount) {
      await grantInTx(c, u.id, ADMIN_RANK, { ref: `admin:test-${stamp}`, source: 'admin', price: 0, mode: 'admin', actor: u.id });
    }
  });
  return true;
}

// --- Routes ----------------------------------------------------------------------------------------------
const walletRoutes = {
  async 'GET /api/health'() {
    let ok = true;
    try {
      await db.query('SELECT 1');
    } catch {
      ok = false;
    }
    if (!ok) throw new HttpError(503, 'Veritabanına ulaşılamıyor');
    return { ok, db: ok, version: VERSION, uptime: Math.round((Date.now() - STARTED) / 1000), warnings: await warningCodes() };
  },

  /**
   * wealthXp: the Cömertlik points the server counts (wealth-points.mjs), so the app shows the same level; charmXp:
   * the Yankı points (wallet.mjs charmPoints), which open posting in Anlar. On the test server an admin account is topped up first (fillTestAdmin). vipSubUntil: the Abonelik's end (vip.mjs), after
   * reading my own Google subscription again when it is about to end or has ended. Phones ask this every few
   * seconds and after each gift they receive: both points come from one read of the running totals
   * (wealth-points.mjs myLevelPoints), which costs the ledger rows since the last kept total, not the whole history.
   */
  async 'GET /api/me'(req) {
    const u = await auth(req);
    const filled = await fillTestAdmin(u);
    if ((await refreshOwnSubscription(u)) || filled) Object.assign(u, (await db.query('SELECT * FROM users WHERE id = $1', [u.id])).rows[0]);
    return { user: { ...(await withSignIn(u)), ...(await myLevelPoints(db, u.id)) } };
  },

  // Coins and diamonds only: game coins (API games, game-providers.mjs) are not shown in the app's history.
  async 'GET /api/ledger'(req) {
    const u = await auth(req);
    const r = await db.query("SELECT id, currency, amount, balance, reason, ref, counterparty, channel, detail, created_at FROM ledger WHERE user_id = $1 AND currency <> 'game' ORDER BY id DESC LIMIT 50", [u.id]);
    return { rows: r.rows.map((x) => ({ ...x, id: Number(x.id), amount: Number(x.amount), balance: Number(x.balance) })) };
  },

  async 'POST /api/wallet/test-topup'(req) {
    if (!TEST_TOPUP) throw new HttpError(403, 'Test yüklemesi kapalı');
    const u = await auth(req);
    const { amount, ref } = await readJson(req);
    if (!TOPUP_PACKS.includes(amount)) throw new HttpError(400, `Paket ${TOPUP_PACKS.join(', ')} olmalı`);
    return once(u.id, 'coin', ref, async (c) => {
      await c.query('SELECT 1 FROM users WHERE id = $1 FOR UPDATE', [u.id]);
      // One daily cap for all play coins: test top-ups and test purchases together (wallet.mjs).
      if ((await playCoinsToday(c, u.id)) + amount > TEST_DAILY) throw new HttpError(429, `Günlük test yükleme sınırı: ${TEST_DAILY.toLocaleString('tr-TR')} jeton`);
      await creditCoins(c, u.id, [{ channel: 'test', amount }], 'Test yüklemesi', ref);
    });
  },

  /**
   * Test transfer of any amount (the server-account test screen). Real gifts go through /api/gifts/send,
   * where the server sets the price; this one is off unless test top-ups are on.
   */
  async 'POST /api/wallet/gift'(req) {
    if (!TEST_TOPUP) throw new HttpError(403, 'Hediyeler /api/gifts/send ile gönderilir');
    const u = await auth(req);
    const { to, amount, ref } = await readJson(req);
    const n = int(amount, 1, GIFT_MAX);
    if (!n) throw new HttpError(400, 'Geçersiz miktar');
    userId(to, 'alıcı');
    if (to === u.id) throw new HttpError(400, 'Kendine hediye gönderemezsin');
    return once(u.id, 'coin', ref, async (c) => {
      // Lock both rows in id order so two people gifting each other at once can't deadlock.
      const locked = await c.query('SELECT id FROM users WHERE id = ANY($1::uuid[]) AND deleted_at IS NULL ORDER BY id FOR UPDATE', [[u.id, to]]);
      if (locked.rowCount < 2) throw new HttpError(404, 'Alıcı bulunamadı');
      await claimRef(c, u.id, 'coin', ref);
      await giftCoins(c, { sender: u.id, recipient: to, total: n, label: null, ref, income: `test-gift:${u.id}:${ref}` });
      await recordIncome(c, to, 'gift', `test-gift:${u.id}:${ref}`, n);
    });
  },

  /**
   * Gelir > Çevir: the user's own unlocked diamonds become coins at the server's rate (catalog.mjs
   * exchangeCoins), the live one from Canlı ayarlar (live-settings.mjs). The client sends the diamond amount
   * and what its screen worked with: the rate (usdTry) and the coin value (coinValueTl, TL per 1.000 coins). The
   * coins are worked out here. A live rate below the shown one, or a coin value above it, is a 409: rate_changed
   * with the new values and coins. An app that sends no coin value (every app before 24 Nov 2026, when 1.000 coins
   * became 220 TL) priced coins like the old best pack and would show about nine times the coins: update_required. Both moves share one transaction and the ref, so a retry is
   * applied once and a short balance (409) changes nothing. Locked diamonds (wallet.mjs) can't be exchanged.
   */
  async 'POST /api/wallet/exchange'(req) {
    const u = await auth(req);
    // Read once: a request that read the old rate completes at it, the rate the user saw.
    const s = live();
    const { diamonds, ref, usdTry, coinValueTl, diamondsPerUsd } = await readJson(req);
    const n = int(diamonds, EXCHANGE.minDiamonds, EXCHANGE_MAX);
    if (!n) throw new HttpError(400, `En az ${EXCHANGE.minDiamonds} elmas çevrilebilir`);
    // The rate the screen showed: new apps send it, old ones send nothing and showed the compiled rate.
    const newApp = usdTry !== undefined && usdTry !== null;
    const shown = newApp ? (typeof usdTry === 'number' ? usdTry : NaN) : EXCHANGE.usdTry;
    // The coin value the screen showed: only apps from 24 Nov 2026 on send it.
    const current = coinValueTl !== undefined && coinValueTl !== null;
    const shownValue = current && typeof coinValueTl === 'number' ? coinValueTl : NaN;
    const coins = exchangeCoins(n, s.usdTry, s.coinValueTl, s.diamondsPerUsd);
    const r = await once(u.id, 'diamond', ref, async (c) => {
      // A second copy of the same request waits on the row, then finds the ref (a replay) before the
      // balance check (a false "not enough").
      await c.query('SELECT 1 FROM users WHERE id = $1 FOR UPDATE', [u.id]);
      await claimRef(c, u.id, 'diamond', ref);
      // After the ref check, so a retry of one that went through gets its replay. Never fewer coins than the
      // screen showed: a lower live rate is refused, nothing moves; a higher one simply gives more.
      if (!current || !newApp) throw Object.assign(new HttpError(409, 'Çevirme kuru değişti. Güncel tutar için uygulamayı güncelle'), { extra: { code: 'update_required' } });
      // The diamond's value (1 USD = ? 💎, Canlı ayarlar › diamonds_per_usd): more diamonds per USD give fewer coins.
      // An app that sends none worked with the compiled one.
      const shownPer = diamondsPerUsd === undefined || diamondsPerUsd === null ? EXCHANGE.diamondsPerUsd : diamondsPerUsd;
      if (!exchangeOk(s.usdTry, shown) || !(Math.round(s.coinValueTl * 100) <= Math.round(shownValue * 100)) || !(typeof shownPer === 'number' && s.diamondsPerUsd <= shownPer)) {
        throw Object.assign(new HttpError(409, 'Kur değişti, yeni tutarı kontrol et'), { extra: { code: 'rate_changed', usdTry: s.usdTry, coinValueTl: s.coinValueTl, diamondsPerUsd: s.diamondsPerUsd, coins } });
      }
      await spendDiamonds(c, u.id, n, 'Jetona çevrildi', ref, null, { channel: 'cevir', detail: { coins, usdTry: s.usdTry, coinValueTl: s.coinValueTl, diamondsPerUsd: s.diamondsPerUsd } });
      await creditCoins(c, u.id, [{ channel: 'cevir', amount: coins }], 'Elmastan çevrildi', ref, null, { detail: { diamonds: n } });
      // VIP points (owner, 29 Dec 2026): a coin exchanged from diamonds is one point, as a loaded one is.
      await addVipPoints(c, u.id, coins, 'exchange', ref);
    });
    if (!r.replay) return { ...r, coins };
    // A replay reports what that ref gave (its diamond row), not this body's amount at today's rate.
    const row = (await db.query("SELECT detail FROM ledger WHERE user_id = $1 AND currency = 'diamond' AND ref = $2", [u.id, ref])).rows[0];
    return { ...r, coins: Number(row?.detail?.coins ?? 0) };
  },
};

// The live line (live-line.mjs) streams instead of answering once: the handler below opens it itself; this entry
// only lets the path through the router, the limiter and FEATURES_OFF.
const LIVE_LINE = '/api/live';
const routes = {
  [`GET ${LIVE_LINE}`]: () => null,
  ...lineRoutes,
  ...walletRoutes,
  ...walletInfoRoutes,
  ...diamondLedgerRoutes,
  ...economyRoutes,
  ...levelRewardRoutes,
  ...taskRewardRoutes,
  ...roleGiftRoutes,
  ...withdrawRoutes,
  ...payoneerRoutes,
  ...financeGuardRoutes,
  ...streamerPenaltyRoutes,
  ...verifyRoutes,
  ...hostBonusRoutes,
  ...vipMonthRoutes,
  ...vipLapseRoutes,
  ...jetonRoutes,
  ...coinsBankPayRoutes,
  ...refundSyncRoutes,
  ...authRoutes,
  ...whatsappRoutes,
  ...pushRoutes,
  ...giftRoutes,
  ...customGiftRoutes,
  // Şanslı hediye (lucky.mjs; off until Canlı ayarlar › Şanslı hediye is on).
  ...luckyRoutes,
  ...emojiRoutes,
  ...levelRoutes,
  ...roomLevelsAdminRoutes,
  ...rankPrivilegeRoutes,
  ...rankPrivilegeAdminRoutes,
  ...rankWelcomeRoutes,
  ...rankCustomEntryRoutes,
  ...birthdayRoutes,
  ...accountDeleteRoutes,
  ...rankTranslateRoutes,
  ...shopRoutes,
  ...roomBgRoutes,
  ...guardRoutes,
  ...markRoutes,
  ...markKindRoutes,
  ...bondLookRoutes,
  ...backpackRoutes,
  ...pkRoutes,
  ...crossPkRoutes,
  ...bondRoutes,
  ...bondAdminRoutes,
  ...relationshipRoutes,
  ...gameProviderRoutes,
  ...orbitRoutes,
  ...windRoutes,
  ...roomXpRoutes,
  ...familyRoutes,
  ...familyMoreRoutes,
  ...familyManageRoutes,
  ...familyChatRoutes,
  ...familyRankEmblemRoutes,
  ...familyRoomRoutes,
  ...familyScoreRoutes,
  ...familyCompeteRoutes,
  ...familyEcoRoutes,
  ...familyGuardRoutes,
  ...familyAdminRoutes,
  ...purchaseRoutes,
  ...vipRoutes,
  ...crewRoutes,
  ...dmRightRoutes,
  ...mediaRoutes,
  ...liveRoutes,
  ...socialRoutes,
  ...profileRoutes,
  ...voiceIntroRoutes,
  ...profilePhotoRoutes,
  ...privateAlbumRoutes,
  ...supportRoutes,
  ...supportAiRoutes,
  ...voiceScanRoutes,
  ...myDataRoutes,
  ...spendLimitRoutes,
  ...referralRoutes,
  ...messageRoutes,
  ...autoChatRoutes,
  ...systemNoticeRoutes,
  ...oneOnOneRoutes,
  ...privacyRoutes,
  ...nearbyRoutes,
  ...installSourceRoutes,
  ...adBuyersRoutes,
  ...firstTopupRoutes,
  ...notifyPrefsRoutes,
  ...callLogRoutes,
  ...eventRoutes,
  ...momentRoutes,
  ...teamRoutes,
  ...bannerRoutes,
  ...calendarRoutes,
  ...introRoutes,
  ...musicRoutes,
  ...danceRoutes,
  ...djLiveRoutes,
  ...roomVideoRoutes,
  ...roomSeatColorRoutes,
  ...roomRankRoutes,
  ...cilveRoutes,
  ...roomFxRoutes,
  ...rankEmojiRoutes,
  ...roomEventRoutes,
  ...roomSocialRoutes,
  ...tableRoutes,
  ...roomFollowRoutes,
  ...roomModlogRoutes,
  ...roomMemberRoutes,
  ...roomOwnerRoutes,
  ...roomContribRoutes,
  ...roomRocketRoutes,
  ...roomDecorRoutes,
  ...rankMediaRoutes,
  ...bossSeatRoutes,
  ...roomRoutes,
  ...adminRoutes,
  ...userCardRoutes,
  ...userSummaryRoutes,
  ...freeCoinRoutes,
  ...shopEarningRoutes,
  ...coinEconomyRoutes,
  ...diditCostRoutes,
  ...smsCostRoutes,
  ...lookupRoutes,
  ...financeSyncRoutes,
  ...agencyRoutes,
  ...agencyAdminRoutes,
  ...agencyLevelRoutes,
  ...agencyAnalysisRoutes,
  ...paydayRoutes,
  ...adCohortRoutes,
  ...googleAdsRoutes,
  ...agencyChatRoutes,
  ...agencyAssistantRoutes,
  ...agencyAssistantAdminRoutes,
  ...agencyLeaveRoutes,
  ...configRoutes,
  ...alertRoutes,
  ...serverLoadRoutes,
  ...sanctionRoutes,
  ...adReportRoutes,
  ...liveSettingsRoutes,
  ...storeRoutes,
  ...storeAdminRoutes,
  ...storeAppRoutes,
};

// --- Server: CORS, security headers, rate limits, JSON errors, one log line per request ---------------------
function limited(req, path, ip) {
  if (UNLIMITED.has(path)) return false;
  if (path.startsWith('/api/auth/')) return !allow(`ip-auth:${ip}`, RATE_AUTH);
  if (path.startsWith(GAME_WALLET_PATH)) return !allow(`ip-games:${ip}`, RATE_GAME_WALLET);
  // A payment provider's webhooks come from a few addresses, in bursts: their own budget (web-store-routes.mjs).
  if (path.startsWith(STORE_WEBHOOK_PATH)) return !allow(`ip-storehook:${ip}`, RATE_STORE_WEBHOOK);
  const send = SEND_PATHS.has(path);
  if (!allow(send ? `ip-send:${ip}` : `ip:${ip}`, send ? RATE_SEND_IP : RATE_IP)) return true;
  const bearer = /^Bearer (\S{20,200})$/.exec(req.headers.authorization ?? '');
  return !!bearer && !allow(`${send ? 'send' : 's'}:${sha(bearer[1]).slice(0, 24)}`, send ? RATE_SEND : RATE_ALL);
}

let inFlight = 0;
const server = http.createServer(async (req, res) => {
  const t0 = performance.now();
  inFlight++;
  const url = new URL(req.url ?? '/', 'http://x');
  // The web store at its public address's path (https://similarclub.online/magaza, web-store.mjs): the website's proxy
  // passes /magaza/… on as it is, and its buttons' calls, /magaza/api/X, are the store's own /api/store/X.
  const storeAlias = storeApiAlias(url.pathname);
  if (storeAlias) {
    req.storeRoot = storeAlias.root;
    url.pathname = storeAlias.pathname;
    noteStoreProxy(req);
  }
  const send = (code, data) => {
    if (!res.headersSent && data instanceof RawText) res.writeHead(code, { 'Content-Type': 'text/plain; charset=utf-8' }).end(data.text);
    // Already JSON, in pieces (core.mjs JsonParts: the data copy).
    else if (!res.headersSent && data instanceof JsonParts) {
      res.writeHead(code, { 'Content-Length': data.length });
      for (const b of data.parts) res.write(b);
      res.end();
    }
    // Stored files are named at this server's address on the way out (core.mjs filesOut).
    else if (!res.headersSent) res.writeHead(code).end(filesOut(answer(data, req.panel ? 'tr' : langOf(req), url.pathname)));
    // Path only: query strings can hold a room password.
    if (LOG && url.pathname !== '/api/health') console.log(JSON.stringify({ t: new Date().toISOString(), m: req.method, p: url.pathname, s: code, ms: Math.round(performance.now() - t0) }));
  };
  res.on('close', () => inFlight--);

  const origin = req.headers.origin;
  if (origin && (ORIGIN.test(origin) || EXTRA_ORIGINS.has(origin) || ((url.pathname.startsWith(ORBIT_PATH) || url.pathname.startsWith(WIND_PATH)) && SITE_ORIGIN.test(origin)))) {
    res.setHeader('Access-Control-Allow-Origin', origin);
    res.setHeader('Access-Control-Allow-Headers', 'Authorization, Content-Type, X-App-Lang');
    res.setHeader('Access-Control-Allow-Methods', 'GET, POST, PATCH, DELETE');
    res.setHeader('Access-Control-Max-Age', '600');
    res.setHeader('Vary', 'Origin');
  }
  res.setHeader('Content-Type', 'application/json; charset=utf-8');
  res.setHeader('Cache-Control', 'no-store');
  res.setHeader('X-Content-Type-Options', 'nosniff');
  res.setHeader('Referrer-Policy', 'no-referrer');
  if (req.method === 'OPTIONS') return send(204, {});

  // A stored file (a photo, a track) goes out as itself, not as JSON (media.mjs sendFile). Its own limit: a screen
  // of photos is many requests at once, and they mustn't use up the phone's API calls. Nothing here is logged with
  // its path: whoever has a file's address can open it.
  if ((req.method === 'GET' || req.method === 'HEAD') && url.pathname.startsWith(FILE_PATH)) {
    if (!allow(`ip-file:${clientIp(req)}`, RATE_FILES)) return void res.writeHead(429).end(JSON.stringify({ error: 'Çok fazla istek, biraz bekle' }));
    let key = '';
    try {
      key = decodeURIComponent(url.pathname.slice(FILE_PATH.length));
    } catch {
      // Not a key: answered 404 by sendFile.
    }
    try {
      // A chat photo or voice message taken back (messages.mjs photoTakenBack): gone for everyone, as its message says.
      if ((key.startsWith('dm/') || key.startsWith('dmvoice/')) && (await photoTakenBack(key))) return void res.writeHead(404, { 'Content-Type': 'text/plain; charset=utf-8', 'Cache-Control': 'no-store' }).end('Bulunamadı');
      if (wantsThumb(key, url.searchParams.get('w'))) await sendThumb(req, res, key);
      else await sendFile(req, res, key);
    } catch (e) {
      console.error('file', e?.code ?? e?.name);
      if (res.headersSent) res.destroy();
      else res.writeHead(500).end(JSON.stringify({ error: 'Sunucu hatası' }));
    }
    return;
  }

  // The photo of someone in one of our web games (own-games.mjs faceName), as a stored file.
  if ((req.method === 'GET' || req.method === 'HEAD') && url.pathname.startsWith(ORBIT_FACE)) {
    if (!allow(`ip-file:${clientIp(req)}`, RATE_FILES)) return void res.writeHead(429).end(JSON.stringify({ error: 'Çok fazla istek, biraz bekle' }));
    try {
      await sendFace(req, res, url.pathname.slice(ORBIT_FACE.length));
    } catch (e) {
      console.error('orbit face', e?.code ?? e?.name);
      if (res.headersSent) res.destroy();
      else res.writeHead(500).end(JSON.stringify({ error: 'Sunucu hatası' }));
    }
    return;
  }

  // A gift or entry video (fx.mjs; an admin's gift's, g/<id>.mp4, from the storage: custom-gifts.mjs) or the panel's
  // copy of an app picture (art/…, art.mjs): the same per-address limit as stored files; a phone fetches each clip once.
  if ((req.method === 'GET' || req.method === 'HEAD') && url.pathname.startsWith(FX_PATH)) {
    if (!allow(`ip-file:${clientIp(req)}`, RATE_FILES)) return void res.writeHead(429).end(JSON.stringify({ error: 'Çok fazla istek, biraz bekle' }));
    const name = url.pathname.slice(FX_PATH.length);
    try {
      if (name.startsWith('g/')) await sendCustomFx(req, res, name.slice(2));
      else if (name.startsWith('s/')) await sendShopFx(req, res, name.slice(2));
      else if (name.startsWith('r/')) await sendRocketFx(req, res, name.slice(2));
      // A Şanslı package's video (lucky-art.mjs).
      else if (name.startsWith('l/')) await sendLuckyFx(req, res, name.slice(2));
      else if (name.startsWith('o/')) await sendOpeningFx(req, res, name.slice(2));
      else if (name.startsWith('d/')) sendDanceFile(req, res, name.slice(2));
      else if (name.startsWith('art/')) sendArt(req, res, name.slice(4));
      else sendFx(req, res, name);
    } catch (e) {
      console.error('fx', e?.code ?? e?.name);
      if (res.headersSent) res.destroy();
      else res.writeHead(500).end(JSON.stringify({ error: 'Sunucu hatası' }));
    }
    return;
  }

  // The web store's pages (web-store-pages.mjs): HTML, its assets and its preview images, not JSON.
  if ((req.method === 'GET' || req.method === 'HEAD') && storeRootOf(url.pathname)) {
    noteStoreProxy(req);
    if (!allow(`ip-store-page:${clientIp(req)}`, RATE_STORE_PAGES)) return void res.writeHead(429).end(JSON.stringify({ error: 'Çok fazla istek, biraz bekle' }));
    try {
      await sendStorePage(req, res, url);
    } catch (e) {
      console.error('store page', e?.message ?? e);
      if (res.headersSent) res.destroy();
      else res.writeHead(500, { 'Content-Type': 'text/plain; charset=utf-8' }).end('Sunucu hatası');
    }
    return;
  }

  // The page Payoneer sends a person back to after registering (payoneer.mjs): HTML, nothing in it read.
  if ((req.method === 'GET' || req.method === 'HEAD') && url.pathname === PAYONEER_RETURN) {
    if (!allow(`ip-store-page:${clientIp(req)}`, RATE_STORE_PAGES)) return void res.writeHead(429).end(JSON.stringify({ error: 'Çok fazla istek, biraz bekle' }));
    res.writeHead(200, { 'Content-Type': 'text/html; charset=utf-8', 'Cache-Control': 'no-store' }).end(req.method === 'HEAD' ? undefined : PAYONEER_RETURN_HTML);
    return;
  }

  // A game provider's wallet calls name the provider in the path (game-providers.mjs); a payment provider's
  // webhooks, theirs (web-store-routes.mjs).
  const route =
    routes[`${req.method} ${url.pathname}`] ??
    (req.method === 'POST' && url.pathname.startsWith(GAME_WALLET_PATH) ? gameWallet : req.method === 'POST' && url.pathname.startsWith(STORE_WEBHOOK_PATH) ? storeWebhook : null);
  if (!route) return send(404, { error: 'Bulunamadı' });

  const ip = clientIp(req);
  if (limited(req, url.pathname, ip)) return send(429, { error: 'Çok fazla istek, biraz bekle' });

  if (url.pathname === '/api/config') res.setHeader('Cache-Control', CONFIG_CACHE);
  try {
    // A feature switched off in .env (FEATURES_OFF) is refused before its route runs.
    gate(req.method, url.pathname);
    // Finance Control's server (panel.mjs): its key, the way in and the route are checked before the route runs,
    // which then sees the panel's account as the signed-in admin (core.mjs auth).
    const panel = panelOf(req, req.method, url.pathname);
    if (panel) {
      req.panel = panel;
      req.panelActor = await panelUser(panel);
    }
    if (url.pathname === LIVE_LINE) return await openLine(req, res);
    if (url.pathname === ORBIT_LINE) return await openOrbitLine(req, res, url);
    // The store's routes set their session cookie on the answer (web-store-routes.mjs).
    if (url.pathname.startsWith('/api/store/')) req.storeRes = res;
    const out = await route(req, url);
    await auditPanel(req.panel, req.method, url.pathname, 200);
    send(200, out);
  } catch (err) {
    // A malformed value that only Postgres caught is the request's fault: 400, not a server error. An id that
    // isn't a uuid, a number or date out of range; text Postgres can't store, such as a NUL byte (22021). A
    // missing row (23503) stays a 5xx: each route checks its own ids, so one that gets that far is a server bug.
    const bad = err instanceof HttpError ? null : err?.code === '22021' ? 'Geçersiz metin' : ['22P02', '22003', '22007', '22008'].includes(err?.code) ? 'Geçersiz istek' : null;
    // The database's limits (core.mjs PG_LIMITS) or a lost connection: the transaction rolled back (or, lost at
    // COMMIT, a retry with the same ref gets its replay), so the phone may simply try again.
    const busy = !bad && dbBusy(err);
    if (busy) console.error('db limit or connection lost', req.method, url.pathname, err.code ?? '', err.message);
    // The wall around the team's test accounts (crew-rule.mjs, migration 315): its two codes, as a sentence.
    const e = crewErrorOf(err) ?? (bad ? new HttpError(400, bad) : busy ? new HttpError(503, 'Sunucu şu an çok yoğun. Birkaç saniye sonra tekrar dene.') : err);
    // 5xx: counted for the health warnings and reported (SENTRY_DSN).
    failed(e, req.method, url.pathname);
    await auditPanel(req.panel, req.method, url.pathname, e instanceof HttpError ? e.code : 500);
    // extra: structured detail for the app (a ban or mute for its screen, sanctions.mjs).
    if (e instanceof HttpError) return send(e.code, { error: e.message, ...(e.extra ?? {}) });
    console.error(e);
    send(500, { error: 'Sunucu hatası' });
  }
});
// Behind Caddy: keep connections longer than Caddy does, and drop requests that never finish.
server.keepAliveTimeout = 65_000;
server.headersTimeout = 66_000;
server.requestTimeout = 30_000;

// A bug in background work (push, cleanup) is logged; it must not take every request down with it.
process.on('unhandledRejection', (e) => console.error('unhandled rejection', e));

/** docker compose stop / deploy: finish the requests in flight (up to 10 s), then close the pool. */
function shutdown(signal) {
  console.log(`${signal}: shutting down`);
  // Open live lines would hold the shutdown up; the phones reconnect to the next process.
  closeLines();
  stopOrbit();
  stopWind();
  stopFinanceSync();
  stopRefundSync();
  stopVipRecheck();
  stopBondSweep();
  stopSanctionSweep();
  stopReportEvidenceSweep();
  stopFamilySweep();
  stopLiveSync();
  stopOtpSweep();
  stopVerifySweep();
  stopCallSweep();
  stopHoldSweep();
  stopVoiceScanSweep();
  stopAutoChat();
  stopCallNoticeSweep();
  stopFamilyStreamerSweep();
  stopBirthdays();
  stopEraseSweep();
  stopUnfinishedSweep();
  stopWomanNoticeSweep();
  stopRocketSweep();
  stopDance();
  stopMusicSweep();
  stopTables();
  stopDecorSweep();
  stopRankMedia();
  stopEventSweep();
  stopBossSweep();
  stopRoomXpSweep();
  stopStaffSweep();
  stopSeatSettle();
  stopCustomGifts();
  stopFxOrder();
  stopThumbWarm();
  stopAutoWords();
  stopLuckyArt();
  stopEmoji();
  stopLevels();
  stopRankPrivileges();
  stopRankNotices();
  stopFineDebts();
  stopPrivacyPerks();
  stopNearby();
  stopLevelDecay();
  stopRoleGifts();
  stopGuardSweep();
  stopServerLoad();
  stopShopItems();
  stopCalendar();
  stopRoomBgs();
  stopMarkKinds();
  stopBondLooks();
  stopHostBonus();
  stopVipMonth();
  stopVipLapse();
  stopStoreJobs();
  server.close();
  const started = Date.now();
  const wait = setInterval(async () => {
    if (inFlight > 0 && Date.now() - started < 10_000) return;
    clearInterval(wait);
    await db.end().catch(() => {});
    process.exit(0);
  }, 100);
}
process.on('SIGTERM', () => shutdown('SIGTERM'));
process.on('SIGINT', () => shutdown('SIGINT'));

await migrate();
await refreshLive();
await refreshCustomGifts();
await refreshAutoWords();
await refreshLuckyArt();
await refreshEmoji();
await refreshLevels();
await refreshRankPrivileges();
await refreshShopItems();
await refreshRoomBgs();
await refreshMarkKinds();
await refreshBondLooks();
await recoverOrbit();
await recoverWind();
server.listen(PORT, '127.0.0.1', () => console.log(`api on 127.0.0.1:${PORT} version ${VERSION}${TEST_TOPUP ? ' (test top-up on)' : ''}`));
startOrbit();
startWind();
startFinanceSync();
startRefundSync();
startVipRecheck();
startBondSweep();
startRelationshipXp();
startRelationshipDecay();
startRelationshipRanks();
startSanctionSweep();
startReportEvidenceSweep();
startFamilySweep();
startLiveSync();
startFinanceSweep();
startOtpSweep();
startVerifySweep();
startCallSweep();
startHoldSweep();
startVoiceScanSweep();
startAutoChat();
startCallNoticeSweep();
startFamilyStreamerSweep();
startBirthdays();
startEraseSweep();
startUnfinishedSweep();
startWomanNoticeSweep();
startRocketSweep();
startDance().catch((e) => console.error('dance start', e.message));
// Telefondaki şarkıların geçici kopyaları: gone once no room needs them (music.mjs).
startMusicSweep();
startTables();
startDecorSweep();
startEventSweep();
startBossSweep();
startRoomXpSweep();
// Ajans işi (agency-admin.mjs runJobs): commissions, periods, levels, transfers; after the migrations.
startAgencyJobs();
// Payoneer ile ödeme (payoneer.mjs): open transfers and links not active yet, asked again every few minutes.
startPayoneerJobs();
startStaffSweep();
// Bir mikrofonda tek kişi: older apps write their own mic (seat-settle.mjs).
startSeatSettle();
startCustomGifts();
// The gift videos' download order, and the gift icons' and shop frames' small copies made ahead.
startFxOrder();
startThumbWarm(() => [...allGifts().map((g) => g.icon), ...allShopItems().flatMap((x) => [x.art?.url, x.icon?.url])]);
startAutoWords();
startLuckyArt();
startEmoji();
startLevels();
// Rütbe ayrıcalıkları: the matrix the panel saved, read again when another process saves (rank-privileges.mjs).
startRankPrivileges();
// Rütbe süresi bildirimleri (rank-lifecycle.mjs): 7 gün, 3 gün, 24 saat kala ve bitince.
startRankNotices();
// Rütbe görselleri (rank-media.mjs): an animated photo, a room's animated cover and a Rütbe background last only while the right does.
startRankMedia();
startFineDebts();
// Rütbe Hediyeleri count as built only while the team has a gift on the Rütbe shelf (custom-gifts.mjs).
registerReadiness('RANK_EXCLUSIVE_GIFT', () => hasRankGifts(), { gate: true });
registerReadiness('RANK_EXCLUSIVE_GIFT_CATALOG', () => hasRankGifts(true), { gate: true });
// Rütbe Emojileri: an older app with the server's emoji list draws one it is sent (rank-emoji.mjs).
addCatalogPack(rankEmojiPack);
// Gizlilik as a VIP / Rütbe right: a lapsed right puts its setting back (privacy.mjs).
startPrivacyPerks();
startNearby();
startLevelDecay();
// Ajans rol hediyeleri: agency owners', teams' and assistants' items squared with their roles (role-gifts.mjs).
startRoleGifts();
// Yayıncı haftalık bonusu: closes the week that ended every Monday 00:00 (host-bonus.mjs).
startHostBonus();
// VIP aylık değerlendirme: every account's month judged on the 1st 00:00 (vip-month.mjs).
startVipMonth();
// VIP düşüşü: a lapsed VIP level takes off its worn VIP items and its rooms' passwords (vip-lapse.mjs).
startVipLapse();
startStoreJobs();
startGuardSweep();
startServerLoad();
startShopItems();
// Takvim ve Özel Günler: burç sezonları and special days, their items sold only in season (calendar.mjs).
startCalendar();
startRoomBgs();
// Çarşı: the owners' moves (Çerçeveler › Ses Halkası to Ses halkası), once (shop-items.mjs).
ownerShopMoves().catch((e) => console.error('shop owner moves', String(e?.message ?? e).slice(0, 200)));
ownerShopWaves().catch((e) => console.error('shop owner waves', String(e?.message ?? e).slice(0, 200)));
// VIP seti: the client's VIP 1–10 frames, bubbles and entry effects as bag rewards, added once (vip-set.mjs).
addVipSet().catch((e) => console.error('vip set', String(e?.message ?? e).slice(0, 200)));
// Hareketli halkalar: the owners' 30 moving voice waves, added once at 2000 coins (anim-waves.mjs).
addAnimWaves().catch((e) => console.error('anim waves', String(e?.message ?? e).slice(0, 200)));
// Rütbe mikrofon efektleri: the five tiers' own moving waves, added and linked to their tiers once (rank-waves.mjs).
addRankWaves().catch((e) => console.error('rank waves', String(e?.message ?? e).slice(0, 200)));
// Rütbe Hediyeleri: the team's ten, added once and off until staff put them on the shelf (rank-gift-seed.mjs).
addRankGifts().catch((e) => console.error('rank gifts', String(e?.message ?? e).slice(0, 200)));
startMarkKinds();
startBondLooks();
startSeatColorSweep();
startRoomRank();
