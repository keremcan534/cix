// Finance Control (the finance panel at panel.<domain>, repo similarclup-finance-control) acting on this API: its
// Uygulama pages (Hediyeler, …) call the admin routes listed in PANEL_ROUTES from its own server, never from a
// browser. Three locks, all here:
//   - the key: X-Panel-Key must equal PANEL_API_KEY (.env, made on the server by the deploy, server.yml; the panel
//     gets it through compose.yaml as FC_APP_API_KEY). No key set: the header opens nothing.
//   - the way in: only a call made on this machine straight to the API. Caddy adds X-Forwarded-For to everything it
//     forwards (and strips X-Panel-Key and X-Panel-User from outside requests), so a forwarded request with the
//     header is refused.
//   - the list: a route not in PANEL_ROUTES is refused with the key, whatever it is.
// Finance Control decides which of its users may use which page (its own roles); X-Panel-User names that person
// (base64url JSON { id, email, name, role, perms?, appUsers?, stepUpAt? }: appUsers, their own app accounts, so nobody decides a
// payout of their own (ownAccounts); perms, their app.* permissions there, set what a page whose
// rules go finer than the page does (sanctions.mjs permsOf: a moderator's sanctions or an admin's)). On this side each panel user acts as an account of their own
// (panelActorId: role admin, never a person in any list, push or ranking, can't sign in, made the first time they
// act), so every route checks and records as for an admin, and the rules that need two different people (a
// proposed sanction's approver, a payout's second person, nobody deciding their own) tell panel users apart. Every
// panel request that changes something (and every refusal) is an audit_events row 'panel.request' naming them.
import { HttpError, UUID, db, env, same } from './core.mjs';

/**
 * The Finance Control account (067_panel_actor.sql): role admin, never a person, can't sign in. Panel requests made
 * before each panel user had an account of their own name it; it still answers for a panel user whose account
 * couldn't be made.
 */
export const PANEL_ACTOR = 'fc000000-0000-4000-8000-000000000001';
/** The account panel user `id` acts as here: fixed by their id, beside PANEL_ACTOR's. */
export const panelActorId = (id) => `fc000000-0000-4000-8001-${String(id).padStart(12, '0')}`;
/** True for the panel's own account or a panel user's (their role here is always admin, whatever their panel role). */
export const isPanelActor = (id) => typeof id === 'string' && (id === PANEL_ACTOR || id.startsWith('fc000000-0000-4000-8001-'));
const KEY = String(env.PANEL_API_KEY ?? '').trim();
/** A key shorter than this is treated as none (a typo must not open the admin routes). */
const KEY_MIN = 32;
export const panelOn = () => KEY.length >= KEY_MIN;

/** What Finance Control may call: `METHOD path`. */
export const PANEL_ROUTES = new Set([
  // Otomatik mesaj ve SimilarClub Sistem (auto-chat.mjs, system-notices.mjs): the report, a day's summaries and
  // warnings run again, and the notices sent and failed per category. The numbers and texts are Canlı ayarlar.
  'GET /api/admin/auto-chat/report',
  'POST /api/admin/auto-chat/daily',
  'POST /api/admin/auto-chat/round',
  'GET /api/admin/system-notices',
  // Ekip cihazı ve Ekip test hesabı (crew.mjs; Süper yönetici only): the card's phones and test, a phone's mark, the
  // account's role and its end; all of them in one list (Ekip ve test).
  'GET /api/admin/crew',
  'GET /api/admin/crew/user',
  'POST /api/admin/crew/device',
  'POST /api/admin/crew/account',
  'POST /api/admin/crew/account/end',
  // Mesaj izni (dm-right.mjs; Süper yönetici only): an account that writes free and may share its phone number.
  'GET /api/admin/users/message-right',
  'POST /api/admin/users/message-right',
  // Doğum günü (birthday.mjs): who was celebrated on a day and how many are still due today. Its switch and texts are Canlı ayarlar.
  'GET /api/admin/birthdays',
  // Hediyeler (custom-gifts.mjs: the admins' and the app's own) and its uploads (media.mjs kinds gifticon, giftvideo,
  // giftsource).
  'GET /api/admin/gifts',
  'POST /api/admin/gifts',
  'POST /api/admin/gifts/update',
  'POST /api/admin/gifts/opening',
  'POST /api/admin/gifts/reset',
  'POST /api/admin/gifts/delete',
  'POST /api/admin/gifts/order',
  // Hediye kategorileri (330): a new one, its name and whether the app shows it, the order, taking one away, moving gifts.
  'POST /api/admin/gifts/categories',
  'POST /api/admin/gifts/categories/update',
  'POST /api/admin/gifts/categories/order',
  'POST /api/admin/gifts/categories/delete',
  'POST /api/admin/gifts/move',
  'POST /api/admin/gifts/fetch',
  'POST /api/media/upload-url',
  // Emojiler (emoji.mjs): the emoji panel's packs and stickers, the app's and the admins' own (upload kind stickerart).
  'GET /api/admin/emoji',
  'POST /api/admin/emoji/packs',
  'POST /api/admin/emoji/packs/update',
  'POST /api/admin/emoji/packs/reset',
  'POST /api/admin/emoji/packs/delete',
  'POST /api/admin/emoji/packs/order',
  'POST /api/admin/emoji/stickers',
  'POST /api/admin/emoji/stickers/update',
  'POST /api/admin/emoji/stickers/reset',
  'POST /api/admin/emoji/stickers/delete',
  'POST /api/admin/emoji/stickers/order',
  'POST /api/admin/emoji/fetch',
  // Seviyeler (levels-admin.mjs): VIP, Rütbe, Cömertlik, Yankı and Abonelik settings, the change preview, level drops.
  'GET /api/admin/levels',
  'POST /api/admin/levels/preview',
  'POST /api/admin/levels/save',
  'POST /api/admin/levels/reset',
  'GET /api/admin/levels/drops',
  // Oda seviyeleri (room-levels-admin.mjs): everything each room level gives on one screen, its preview, history and undo.
  'GET /api/admin/room-levels',
  'POST /api/admin/room-levels/preview',
  'POST /api/admin/room-levels/save',
  'GET /api/admin/room-levels/history',
  'POST /api/admin/room-levels/undo',
  // Rütbe ayrıcalıkları (rank-privileges-admin.mjs): the matrix, its versions, one person's Rütbe and a suspension.
  'GET /api/admin/ranks/privileges',
  'POST /api/admin/ranks/privileges/save',
  'POST /api/admin/ranks/privileges/reset',
  'GET /api/admin/ranks/privileges/versions',
  'GET /api/admin/ranks/user',
  'POST /api/admin/ranks/suspend',
  'POST /api/admin/ranks/unsuspend',
  'POST /api/admin/ranks/welcome/remove',
  'GET /api/admin/ranks/items',
  'POST /api/admin/ranks/items/save',
  // Kişiselleştirilmiş giriş efekti (rank-custom-entry.mjs): requests to approve, approved ones to take down.
  'GET /api/admin/ranks/custom-entries',
  'POST /api/admin/ranks/custom-entries/review',
  'POST /api/admin/ranks/custom-entries/remove',
  // Seviye ve görev ödülleri (level-rewards.mjs, task-rewards.mjs): an item for a level of VIP, Cömertlik or Yankı, or
  // for a task.
  'GET /api/admin/level-rewards',
  'POST /api/admin/level-rewards',
  'POST /api/admin/level-rewards/update',
  'POST /api/admin/level-rewards/delete',
  'GET /api/admin/task-rewards',
  'POST /api/admin/task-rewards',
  'POST /api/admin/task-rewards/delete',
  // Ajans rol hediyeleri (role-gifts.mjs): items for good in the bags of agency owners, teams and assistants.
  'GET /api/admin/role-gifts',
  'POST /api/admin/role-gifts',
  'POST /api/admin/role-gifts/delete',
  // Mağaza (shop-items.mjs): frames and entry effects, the app's own and the admins' (uploads shopframe, giftvideo,
  // giftsource).
  'GET /api/admin/shop',
  // Mağaza satış raporu: Kendine / Hediye (economy.mjs).
  'GET /api/admin/shop/sales',
  'POST /api/admin/shop',
  'POST /api/admin/shop/update',
  'POST /api/admin/shop/reset',
  'POST /api/admin/shop/delete',
  'POST /api/admin/shop/order',
  'POST /api/admin/shop/move',
  'POST /api/admin/shop/frame-svga',
  // Mağaza › Oda arka planı (room-bgs.mjs): the rooms' backgrounds, the app's own and the admins' (upload roombgart).
  'GET /api/admin/room-bgs',
  'POST /api/admin/room-bgs',
  'POST /api/admin/room-bgs/update',
  'POST /api/admin/room-bgs/reset',
  'POST /api/admin/room-bgs/delete',
  'POST /api/admin/room-bgs/order',
  // Para çekme (withdraw.mjs): Ödemeye başla (the lock before the bank transfer), then Ödendi or Reddet.
  'GET /api/admin/withdrawals',
  'POST /api/admin/withdrawals/start',
  'POST /api/admin/withdrawals/decide',
  // The numbers (counts, diamonds, USD, TL by status; Turkey days), Para çekme's cards.
  'GET /api/admin/withdrawals/summary',
  // Payoneer ile ödeme (payoneer.mjs): the link and recent transfers; a started request or an approved agency payout
  // sent to the person's Payoneer, its status asked, a transfer Payoneer hasn't paid cancelled.
  'GET /api/admin/payoneer',
  'POST /api/admin/withdrawals/payoneer',
  'POST /api/admin/agency/payouts/payoneer',
  // Ödeme güvenliği (finance-guard.mjs): the breaker, account limits, reviews, the finance log and the history audit.
  'GET /api/admin/finance/guard',
  'POST /api/admin/finance/breaker',
  'GET /api/admin/finance/limits',
  'POST /api/admin/finance/limits',
  'POST /api/admin/withdrawals/release',
  'POST /api/admin/agency/payouts/release',
  'GET /api/admin/finance/log',
  'POST /api/admin/finance/audit',
  'GET /api/admin/finance/audits',
  // Yayıncı haftalık bonusu (host-bonus.mjs): the weeks, one week's bonuses, a skipped week paid, a bonus taken back.
  'GET /api/admin/host-bonus',
  'POST /api/admin/host-bonus/pay',
  'POST /api/admin/host-bonus/reverse',
  // Ajans ödemeleri (agency-admin.mjs) and the payout policy they follow.
  'GET /api/admin/agency/payouts',
  'POST /api/admin/agency/payouts/decide',
  'GET /api/admin/agency/settings',
  // Ajans seviyeleri (agency-levels.mjs): every agency's week, and closing the last week now.
  'GET /api/admin/agency/levels',
  'GET /api/admin/agency/balances',
  'POST /api/admin/agency/levels/run',
  // İadeler and the wallet audit (refunds.mjs, jeton.mjs).
  'GET /api/admin/purchases',
  'POST /api/admin/purchases/refund',
  'POST /api/admin/purchases/voided-sync',
  'GET /api/admin/purchases/refunds',
  'POST /api/admin/purchases/refund-contact',
  'GET /api/admin/wallet/audit',
  // Şanslı hediye (lucky.mjs): the packages (a new one too: up to 20, each with its odds), the recipient's share, the
  // daily payout limit; each package's own icon and video (lucky-art.mjs; uploads as a gift's: gifticon, giftvideo,
  // giftsource) and a link fetched for them. The on/off switch is a Canlı ayar (lucky_gifts_on).
  'GET /api/admin/lucky',
  'POST /api/admin/lucky/config',
  'POST /api/admin/lucky/art',
  'POST /api/admin/lucky/art/remove',
  'POST /api/admin/lucky/fetch',
  // Its report (lucky-report.mjs): the summary, the sends, one person's days. Read only.
  'GET /api/admin/lucky/summary',
  'GET /api/admin/lucky/sends',
  'GET /api/admin/lucky/person',
  // Oda roketi (room-rocket.mjs): the levels' goals and prizes.
  'GET /api/admin/rocket',
  'POST /api/admin/rocket/config',
  'POST /api/admin/rocket/video',
  // Dans Pisti (dance.mjs): the ready-made songs (upload kind dancemusic).
  'GET /api/admin/dance',
  'POST /api/admin/dance/track',
  'POST /api/admin/dance/track/remove',
  // Canlı ayarlar (live-settings.mjs).
  'GET /api/admin/live-settings',
  'POST /api/admin/live-settings',
  'GET /api/admin/live-settings/history',
  'POST /api/admin/live-settings/rollback',
  // Çift onay (live-settings.mjs): a critical finance change waits for a second staff member.
  'GET /api/admin/live-settings/proposals',
  'POST /api/admin/live-settings/proposals/decide',
  // API oyunları (game-providers.mjs): providers (a secret answered only when made or renewed), their games, the report.
  'GET /api/admin/games',
  'POST /api/admin/games/provider',
  'POST /api/admin/games/provider/secret',
  'POST /api/admin/games/game',
  'GET /api/admin/games/report',
  'GET /api/admin/games/summary',
  // Rüzgâr Gülü (wind.mjs): what the wheels took and gave in a period, their JACKPOT and prizes now.
  'GET /api/admin/wind/summary',
  // The server's state: the warnings (alerts.mjs), the sending to this panel.
  'GET /api/admin/alerts',
  'GET /api/admin/money-check',
  // Sunucu kapasitesi (server-load.mjs): the machine's load measured on it, for the panel's capacity simulation.
  'GET /api/admin/capacity',
  // Ana sayfa › Canlı: who is on, rooms, voice, calls and the machine right now (server-load.mjs).
  'GET /api/admin/live-now',
  'GET /api/admin/finance-sync',
  // Kullanıcılar (admin.mjs, referrals.mjs): search, ban and lifting it, room level, deleting, an invite's coins back.
  'GET /api/admin/users',
  // Kişi kartı (user-card.mjs): one person's levels, ties, money, loads, sanctions and checks in one read.
  'GET /api/admin/users/card',
  // Ana panel › Kullanıcılar (user-summary.mjs): sign-ups, women, men, agencies, who came back, in counts.
  'GET /api/admin/users/summary',
  // Muhasebe › Reklam ödemeleri (ad-cohort.mjs): an ad's audience in counts, beside an earlier week.
  'GET /api/admin/ads/cohort',
  // The same page (install-source.mjs): what those who came from an ad, an invite or Google Play itself spent, in sums.
  'GET /api/admin/ads/sources',
  // The same page (ad-buyers.mjs): the first payments of each source's people in their first 24 hours and 7 days, in sums.
  'GET /api/admin/ads/first-buyers',
  // The same page and Ana panel's Google Ads box (google-ads.mjs): the ad account's cost and results, read only.
  'GET /api/admin/ads/google',
  // Ana panel › Ücretsiz verilen coin (free-coins.mjs): the coins given without a payment, by source, and their worth.
  'GET /api/admin/economy/free-coins',
  // Ana panel › Çarşı kazancı (shop-earnings.mjs): the coins Çarşı took since the opening, by item and kind.
  'GET /api/admin/shop/earnings',
  // Jeton Ekonomisi ve Satış Tahmini (coin-economy.mjs): coins day by day, who buys when, and the sales expected next.
  'GET /api/admin/economy/analysis',
  // Ana panel › Didit maliyeti (didit-cost.mjs): the verification sessions' cost to date, by month and by account.
  'GET /api/admin/economy/didit',
  // Ana panel › SMS (Twilio) maliyeti (sms-cost.mjs): the sign-in codes' cost and the balance left, as Twilio reports them.
  'GET /api/admin/economy/sms',
  // An account by the person's own number, for every field of the panel that takes an account (public-no.mjs).
  'GET /api/admin/lookup',
  // The names behind the account ids in the panel's own books (public-no.mjs): Ana panel's source records.
  'GET /api/admin/people/names',
  'POST /api/admin/users/delete',
  // Silinmeyi bekleyen hesaplar (account-delete.mjs): who asked to delete their account and is within the 7 days.
  'GET /api/admin/users/deleting',
  'POST /api/admin/users/room-level',
  // Doğum tarihini düzelt (admin.mjs): the app takes it once; the panel corrects it with a reason, audited.
  'POST /api/admin/users/birth-date',
  // Cinsiyeti ve adı değiştir (admin.mjs): what a gender change does, and both corrections, with a reason, audited.
  'GET /api/admin/users/gender',
  'POST /api/admin/users/gender',
  'POST /api/admin/users/name',
  // Telefonla giriş tanımla (admin.mjs, phone-login.mjs): a number that signs in to the account; Süper yönetici only.
  'POST /api/admin/users/phone-login',
  // Profil izleri (profile-marks.mjs): a person's marks, and taking the ones showing off (an offensive one, a complaint).
  'GET /api/admin/marks',
  'POST /api/admin/marks/clear',
  // Ses tanıtımı (voice-intro.mjs): a person's profile voice clip, and taking an offensive one off.
  'GET /api/admin/voice',
  'POST /api/admin/voice/clear',
  // Profil fotoğrafı ve kapak resmi (profile-photos.mjs): a person's two pictures, and taking an offensive one off.
  'GET /api/admin/photos',
  'POST /api/admin/photos/clear',
  // Kimlik ve yüz doğrulaması (verify.mjs): the checks staff decide (review), a reset, and the manual check without a
  // face scan (the KVKK alternative).
  'GET /api/admin/verify',
  'GET /api/admin/verify/photos',
  // Doğrulanmamış yayıncılar: whose earnings wait for the face check (earning-rule.mjs).
  'GET /api/admin/verify/unverified',
  'POST /api/admin/verify/decide',
  'POST /api/admin/verify/reset',
  'POST /api/admin/verify/manual',
  // Özel albüm (private-album.mjs): a streamer's paid photos, and taking an offensive one down.
  // Coins Bank ödeme bilgileri (coins-bank-pay.mjs): a bank's WhatsApp number and IBANs, read only.
  'GET /api/admin/coins-bank/pay',
  'GET /api/admin/private-album',
  'POST /api/admin/private-album/remove',
  // Muzip hediyeler's İz türleri (mark-kinds.mjs): the kinds of mark, their overlay (upload kind markart), minutes, on/off.
  'GET /api/admin/mark-kinds',
  'POST /api/admin/mark-kinds',
  'POST /api/admin/mark-kinds/update',
  'POST /api/admin/mark-kinds/delete',
  // Bağ işaretleri (bond-looks.mjs): each bond kind's mark level by level (uploads shopframe, giftsource for an SVGA).
  'GET /api/admin/bond-looks',
  'POST /api/admin/bond-looks/save',
  'POST /api/admin/bond-looks/clear',
  'POST /api/admin/bond-looks/svga',
  'POST /api/admin/ban',
  'POST /api/admin/referrals/revoke',
  // Şikâyetler (admin.mjs) and a reported room's own pictures (room-decor.mjs).
  'GET /api/admin/reports',
  'POST /api/admin/reports/handle',
  'GET /api/admin/rooms/background',
  'POST /api/admin/rooms/background/remove',
  'POST /api/admin/rooms/cover/remove',
  // Destek (support.mjs, support-ai.mjs).
  'GET /api/admin/support',
  'GET /api/admin/support/ai',
  // Sesli mesaj taraması (dm-voice-scan.mjs): read only, the key never answered.
  'GET /api/admin/dm-voice-scan',
  'GET /api/admin/support/ticket',
  'POST /api/admin/support/reply',
  'POST /api/admin/support/status',
  // Duyurular (team.mjs; a notice's picture is a 'notice' upload).
  'GET /api/admin/team',
  'POST /api/admin/team',
  'POST /api/admin/team/remove',
  // Aileler (family-admin.mjs) and an agency's own room (agency-admin.mjs).
  'GET /api/admin/families',
  'POST /api/admin/families/create',
  'GET /api/admin/families/overview',
  'GET /api/admin/families/detail',
  'POST /api/admin/families/status',
  'POST /api/admin/families/edit',
  'POST /api/admin/families/leader',
  'POST /api/admin/families/recount',
  'GET /api/admin/families/chat',
  'POST /api/admin/families/chat/delete',
  // A person's wait after leaving a family lifted (a wrong join), with a reason; Kullanıcılar shows it (familyWait).
  'POST /api/admin/families/cooldown/reset',
  'GET /api/admin/families/score',
  'POST /api/admin/families/score',
  'POST /api/admin/families/score/reverse',
  'GET /api/admin/families/tasks',
  'POST /api/admin/families/tasks',
  'GET /api/admin/families/challenges',
  'POST /api/admin/families/challenges/resolve',
  'POST /api/admin/families/challenges/cancel',
  'GET /api/admin/families/items',
  'POST /api/admin/families/items',
  'POST /api/admin/families/items/delete',
  'POST /api/admin/families/items/grant',
  'POST /api/admin/families/items/revoke',
  'GET /api/admin/families/monument',
  'GET /api/admin/families/suspicions',
  'POST /api/admin/families/suspicions/decide',
  'POST /api/admin/families/suspicions/scan',
  'POST /api/admin/agency/room',
  'POST /api/admin/agency/room/create',
  'GET /api/admin/agency/assistant-removals',
  'POST /api/admin/agency/assistant-removals/resolve',
  // Asistanlar (agency-assistants-admin.mjs): every agency's assistants; staff name, end one and correct a share.
  'GET /api/admin/agency/assistants',
  'GET /api/admin/agency/assistants/detail',
  'GET /api/admin/agency/assistants/check',
  'POST /api/admin/agency/assistants/add',
  'POST /api/admin/agency/assistants/remove',
  'POST /api/admin/agency/assistants/share',
  'GET /api/admin/banners',
  'POST /api/admin/banners',
  'POST /api/admin/banners/toggle',
  'POST /api/admin/banners/order',
  'POST /api/admin/banners/remove',
  'GET /api/admin/banners/stats',
  // Takvim ve Özel Günler (calendar.mjs): burç sezonları and special days, their items, yearly dates.
  'GET /api/admin/calendar',
  'POST /api/admin/calendar',
  'POST /api/admin/calendar/status',
  'POST /api/admin/calendar/items',
  'POST /api/admin/calendar/items/add',
  'POST /api/admin/calendar/items/remove',
  'POST /api/admin/calendar/items/move',
  'POST /api/admin/calendar/items/order',
  'POST /api/admin/calendar/dates',
  'POST /api/admin/calendar/dates/remove',
  // Açılış ekranı (intro-screens.mjs): the full-screen event poster at the app's start, the same team.
  'GET /api/admin/intro-screens',
  'POST /api/admin/intro-screens',
  'POST /api/admin/intro-screens/toggle',
  'POST /api/admin/intro-screens/remove',
  'GET /api/admin/intro-screens/stats',
  // Bağlar (bond-admin.mjs): the other bonds, their numbers, a points correction and ending one.
  'GET /api/admin/bonds',
  'GET /api/admin/bonds/stats',
  'POST /api/admin/bonds/score',
  'POST /api/admin/bonds/end',
  // İlişki (relationships.mjs): the relationships to look into (by the 8-digit number) and the numbers.
  'GET /api/admin/relationships',
  'GET /api/admin/relationships/stats',
  'POST /api/admin/relationships/xp',
  'GET /api/admin/relationships/rankings',
  'POST /api/admin/relationships/rankings/close',
  'GET /api/admin/relationships/memories',
  'GET /api/admin/relationships/suspicious',
  'POST /api/admin/relationships/memories/delete',
  // Dinamik oda sıralaması (room-rank.mjs): the scores, recompute, pins.
  'GET /api/admin/room-rank',
  'POST /api/admin/room-rank/recompute',
  'POST /api/admin/room-rank/pin',
  'POST /api/admin/room-rank/unpin',
  'POST /api/admin/room-rank/allow',
  'POST /api/admin/room-rank/disallow',
  // Etkinlikler (events.mjs).
  'GET /api/admin/events',
  'POST /api/admin/events/review',
  'POST /api/admin/events/remove',
  'POST /api/admin/events/reward',
  'GET /api/admin/events/categories',
  'POST /api/admin/events/categories',
  'POST /api/admin/events/categories/remove',
  'GET /api/admin/events/report',
  // Ajans merkezi (agency-admin.mjs): the network's tree and list, applications, status, rate, tier, parent, a
  // streamer's agency, transfers, performance runs, reports, the commission simulator.
  'GET /api/admin/agency/tree',
  // The finance panel's Ajans / BD / Yayıncı lists come from here (read only).
  'GET /api/admin/agency/finance-roster',
  'GET /api/admin/agency/overview',
  'GET /api/admin/agency/list',
  'GET /api/admin/agency/members',
  'POST /api/admin/agency/create',
  'POST /api/admin/agency/decide',
  'POST /api/admin/agency/status',
  // Adı değiştir (14 Dec 2026).
  'POST /api/admin/agency/rename',
  'POST /api/admin/agency/owner',
  'POST /api/admin/agency/rate',
  'POST /api/admin/agency/tier',
  'POST /api/admin/agency/parent',
  'POST /api/admin/agency/assign',
  'GET /api/admin/agency/performance',
  'POST /api/admin/agency/performance/run',
  'GET /api/admin/agency/transfers',
  'GET /api/admin/agency/moves',
  'POST /api/admin/agency/transfers/decide',
  'GET /api/admin/agency/leaves',
  'POST /api/admin/agency/leaves/act',
  'GET /api/admin/agency/audit',
  'POST /api/admin/agency/simulate',
  'GET /api/admin/agency/report',
  // Ajans / Yayıncı performans analizi (agency-analysis.mjs).
  'GET /api/admin/agency/analysis',
  'GET /api/admin/agency/analysis/agencies',
  'GET /api/admin/agency/streamer-analysis',
  // Haftalık ödeme kontrolü (payday.mjs).
  'GET /api/admin/agency/payday',
  'GET /api/admin/agency/bd-report',
  // The commission ledger and the network's rules: a recalculation, a manual income, a reversal, an adjustment,
  // closing a period, a setting.
  'POST /api/admin/agency/commissions/run',
  'POST /api/admin/agency/income',
  'POST /api/admin/agency/commissions/reverse',
  'POST /api/admin/agency/reclaim',
  'GET /api/admin/agency/reclaims',
  'POST /api/admin/agency/penalty',
  'POST /api/admin/agency/penalty/cancel',
  'GET /api/admin/agency/penalties',
  'GET /api/admin/agency/penalty-types',
  'POST /api/admin/agency/penalty-types',
  // Yayıncı cezaları (streamer-penalty.mjs).
  'POST /api/admin/agency/streamer-penalty',
  'POST /api/admin/agency/streamer-penalty/cancel',
  'GET /api/admin/agency/streamer-penalties',
  'GET /api/admin/agency/streamer-penalty-types',
  'POST /api/admin/agency/streamer-penalty-types',
  'POST /api/admin/agency/adjust',
  'POST /api/admin/agency/periods/close',
  'POST /api/admin/agency/settings',
  // The agency centre's staff (roles and who holds them), BD assignment, operations score, violations and their
  // appeals, and the network's background jobs run now.
  'GET /api/admin/agency/roles',
  'POST /api/admin/agency/roles',
  'GET /api/admin/agency/staff',
  'POST /api/admin/agency/staff/set',
  'POST /api/admin/agency/staff/remove',
  'POST /api/admin/agency/bd',
  'POST /api/admin/agency/ops-score',
  'POST /api/admin/agency/violation',
  'GET /api/admin/agency/appeals',
  'POST /api/admin/agency/appeals/decide',
  'POST /api/admin/agency/jobs/run',
  // Yaptırımlar (sanctions.mjs): the sanctions screen's meta, search, a person's record, the proposals waiting for a
  // second person, applying, lifting, approving, evidence; appeals; the automatic policies, who may do what, a
  // device's risk.
  'GET /api/admin/sanctions/meta',
  'GET /api/admin/sanctions/search',
  'GET /api/admin/sanctions/user',
  'GET /api/admin/sanctions/pending',
  // Kayıtlar: every staff member's sanction work, for the Süper yönetici.
  'GET /api/admin/sanctions/log',
  // Kaçak şüphesi: an account on a sanctioned account's phone (only a warning), and marking one seen.
  'GET /api/admin/sanctions/evasion',
  'POST /api/admin/sanctions/evasion/seen',
  // Reddedilen ikinci hesap denemeleri: the last refused new accounts on phones that already had one.
  'GET /api/admin/sanctions/signup-refusals',
  // Emülatör engeli: refused emulator and Play Integrity sign-ins, with counts.
  'GET /api/admin/sanctions/env-refusals',
  'POST /api/admin/sanctions',
  'POST /api/admin/sanctions/lift',
  'POST /api/admin/sanctions/approve',
  'POST /api/admin/sanctions/evidence',
  'GET /api/admin/appeals',
  // One appeal with the sanction's trigger, policy and the person's history (the panel's Karar ver).
  'GET /api/admin/appeals/detail',
  'GET /api/admin/ad-alerts',
  'POST /api/admin/appeals/decide',
  'POST /api/admin/sanction-policies',
  'GET /api/admin/sanction-permissions',
  'POST /api/admin/sanction-permissions',
  'POST /api/admin/devices/risk',
  // A person's shop items (economy.mjs): what they own, giving an item, taking one back, the items a refund left to
  // review.
  'GET /api/admin/economy/user',
  'POST /api/admin/economy/grant',
  'POST /api/admin/economy/revoke',
  'GET /api/admin/economy/reviews',
  // Jeton Noktası (jeton.mjs): turning an account into a bank or back, selling a bank its stock.
  'POST /api/admin/jeton/bank',
  'POST /api/admin/jeton/wholesale',
  // A wrong wholesale taken back (its unsold part), and the banks' figures for a period (read-only).
  'POST /api/admin/jeton/wholesale/reverse',
  'GET /api/admin/jeton/summary',
  // Coins Bank sales one by one with the TL each was booked at (the finance panel's Coins Bank card).
  'GET /api/admin/jeton/sales',
  // Yönetim jeton yüklemesi: management's loads to people and taking a wrong one back (the panel's Süper yönetici).
  'GET /api/admin/jeton/loads',
  'POST /api/admin/jeton/load',
  'POST /api/admin/jeton/promo',
  'POST /api/admin/jeton/reverse',
  // Elmas bozdurmaları: who sold diamonds to which bank, and giving a mistaken one back (jeton.mjs reverseDiamondSale).
  'GET /api/admin/jeton/diamond-sales',
  'POST /api/admin/jeton/diamond-sales/return',
  // Ödendi: the bank paid a diamond sale outside the app (jeton.mjs markSalePaid, migration 297).
  'POST /api/admin/jeton/diamond-sales/paid',
  // Coins Bank (Web mağaza), web-store-admin.mjs: figures, orders, packages, settings, the emergency stop, money actions
  // (two people) and reviews. Each checks the panel user's app.store* permission and, to change something, step-up.
  'GET /api/admin/store/summary',
  'GET /api/admin/store/orders',
  'GET /api/admin/store/order',
  'GET /api/admin/store/orders-csv',
  'GET /api/admin/store/user',
  'GET /api/admin/store/packages',
  'POST /api/admin/store/packages',
  'GET /api/admin/store/settings',
  'POST /api/admin/store/settings',
  'GET /api/admin/store/settings-history',
  'POST /api/admin/store/emergency',
  'GET /api/admin/store/providers',
  'GET /api/admin/store/actions',
  'POST /api/admin/store/actions/request',
  'POST /api/admin/store/actions/decide',
  'POST /api/admin/store/actions/withdraw',
  'GET /api/admin/store/reviews',
  'POST /api/admin/store/reviews/resolve',
  'POST /api/admin/store/reconcile',
  'GET /api/admin/store/webhooks',
  'GET /api/admin/store/audit',
  'GET /api/admin/store/links',
  'GET /api/admin/store/stripe-balance',
  'GET /api/admin/store/stripe-money',
]);

const clean = (v, max) => (typeof v === 'string' ? v.replace(/[\u0000-\u001f\u007f]/g, '').trim().slice(0, max) : '');

/**
 * The panel user a request acts for: null without X-Panel-Key; a 401 for a wrong key (or none configured), a 403
 * for a forwarded request or a route not on the list, a 400 without a readable X-Panel-User.
 */
export function panelOf(req, method, path) {
  const key = req.headers['x-panel-key'];
  if (key === undefined) return null;
  if (!panelOn() || typeof key !== 'string' || !same(key, KEY)) throw new HttpError(401, 'Panel anahtarı geçersiz');
  if (req.headers['x-forwarded-for'] !== undefined) throw new HttpError(403, 'Panel anahtarı yalnız sunucunun kendi içinden kullanılır');
  if (!PANEL_ROUTES.has(`${method} ${path}`)) throw new HttpError(403, 'Bu işlem finans panelinden yapılamaz');
  let who = null;
  try {
    const raw = req.headers['x-panel-user'];
    who = typeof raw === 'string' ? JSON.parse(Buffer.from(raw, 'base64url').toString('utf8')) : null;
  } catch {}
  const id = Number(who?.id);
  if (!Number.isSafeInteger(id) || id < 1 || id > 999_999_999_999 || !clean(who?.email, 200)) throw new HttpError(400, 'Panel kullanıcısı eksik');
  const perms = Array.isArray(who.perms) ? [...new Set(who.perms.filter((p) => typeof p === 'string' && /^app\.[a-z_]{1,40}$/.test(p)))].slice(0, 64) : undefined;
  const appUsers = appUsersOf(who.appUsers);
  // When the panel user last proved who they are (password and code, ms): the store's money routes need it recent.
  const stepUpAt = Number(who.stepUpAt);
  return {
    id,
    email: clean(who.email, 200),
    name: clean(who.name, 80) || clean(who.email, 200),
    role: clean(who.role, 40),
    ...(perms && { perms }),
    ...(appUsers.length && { appUsers }),
    ...(Number.isSafeInteger(stepUpAt) && stepUpAt > 0 && { stepUpAt }),
  };
}

/**
 * The panel user's own app accounts (panel#7: Panel kullanıcıları › Uygulama hesapları), sent as appUsers: account ids,
 * read defensively (missing, not a list or a malformed entry: left out), at most 20.
 */
function appUsersOf(v) {
  if (!Array.isArray(v)) return [];
  return [...new Set(v.filter((x) => typeof x === 'string').map((x) => x.trim().toLowerCase()).filter((x) => UUID.test(x)))].slice(0, 20);
}

/**
 * The accounts that are this person (nobody decides money of their own): their own and, for a panel user, the app
 * accounts the panel says are theirs.
 */
export const ownAccounts = (u) => [u.id, ...(u.panel?.appUsers ?? [])];

const actors = new Map();
/**
 * The panel user's own account as auth() hands it to a route. Made (or renamed) only when it isn't known yet or
 * their name changed in the panel: like PANEL_ACTOR, deleted_at keeps it out of every list, ranking and push.
 */
export async function panelUser(panel) {
  const id = panelActorId(panel.id);
  // Names show in pushes and lists (live settings: "… değişti: <name>"): who in the panel did it.
  const name = `Finance Control · ${panel.name}`.slice(0, 80);
  let row = actors.get(id);
  if (!row || row.name !== name) {
    row = (
      await db.query(
        `INSERT INTO users (id, name, role, deleted_at) VALUES ($1, $2, 'admin', now())
         ON CONFLICT (id) DO UPDATE SET name = EXCLUDED.name, role = 'admin', deleted_at = coalesce(users.deleted_at, now()) RETURNING *`,
        [id, name],
      )
    ).rows[0];
    actors.set(id, row);
  }
  return { ...row, role: 'admin', name, session_scope: 'full', panel };
}

/**
 * A super admin: a panel user whose panel role is Süper yönetici (X-Panel-User role 'super_admin'), or an admin acting
 * in the app itself (not through the panel; the owners' own accounts). For the safeguards only they switch off.
 */
export const superAdmin = (u) => u?.role === 'admin' && (!u.panel || u.panel.role === 'super_admin');

/** What an audit row says about a panel action (custom-gifts.mjs adds it to its own rows). */
export const panelDetail = (u) => (u?.panel ? { panelUser: u.panel } : {});

/**
 * Every panel request that changes something, and every refusal: one audit_events row with the panel user, written
 * before the answer goes out (so the panel's next read finds it). Never fails the request.
 */
export async function auditPanel(panel, method, path, status) {
  if (!panel || (method === 'GET' && status < 400)) return;
  try {
    // The panel user's own account once it exists (a request refused before it was made names the shared one).
    await db.query("INSERT INTO audit_events (actor, action, target, detail, ip) VALUES ($1, 'panel.request', NULL, $2, 'finance-control')", [
      actors.has(panelActorId(panel.id)) ? panelActorId(panel.id) : PANEL_ACTOR,
      JSON.stringify({ method, path, status, panelUser: panel }),
    ]);
  } catch (e) {
    console.error('panel audit failed', String(e?.message ?? e).slice(0, 200));
  }
}
