// The web store's pages (docs/WEB_MAGAZA.md), rendered here so a page reads without JavaScript and a WhatsApp link
// shows its preview (Open Graph): <root>, <root>/package/<code>, <root>/custom (Daha fazla satın al), <root>/login, <root>/order/<no>, <root>/history,
// <root>/receipt/<no>, <root>/legal/<page>, <root>/mock-checkout/<id> (test servers), their files under
// <root>/assets/ (store-web/) and the preview pictures under <root>/og/. The root is /store, or the public address's
// path (/magaza, web-store.mjs storeRootOf); a page links within the root it was asked at. The buttons talk to
// /api/store/* (<root>/api/* through the website's proxy; web-store-routes.mjs) from store-web/store.js; nothing here
// moves money.
//
// Every page: a strict Content-Security-Policy (only this site's script, style, fonts; no inline script or style),
// no framing, no caching of a signed-in page. Turkish or English: ?lang= (kept in the sc_lang cookie), else the
// browser's language.
import crypto from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { allow, db } from './core.mjs';
import { PROVIDERS } from './payments/index.mjs';
import { PLAY_MONEY } from './wallet.mjs';
import { LEGAL_ORDER, legalPage } from './web-store-legal.mjs';
import { ORDER_NO, count, customPriceOf, customQuote, giftPctOf, money, packsGiftPct } from './web-store-rules.mjs';
import { accountView, cookieOf, storePublic, storeUserOrNull } from './web-store-routes.mjs';
import { STORE_ROOT, activePackages, checkOrder, customView, orderView, packageView, storeApiOf, storeBase, storeHome, storeMovedTo, storeRootOf, storeSettings } from './web-store.mjs';
import { openFromApp } from './web-store-app.mjs';

const DIR = path.join(path.dirname(fileURLToPath(import.meta.url)), 'store-web');

// --- Files ----------------------------------------------------------------------------------------------------
const TYPES = { '.css': 'text/css; charset=utf-8', '.js': 'text/javascript; charset=utf-8', '.woff2': 'font/woff2', '.webp': 'image/webp', '.png': 'image/png', '.jpg': 'image/jpeg', '.txt': 'text/plain; charset=utf-8' };
/** Every file of store-web/, read once: served path → { body, type, v }. */
const FILES = new Map();
function readDir(dir, rel = '') {
  let names = [];
  try {
    names = fs.readdirSync(dir, { withFileTypes: true });
  } catch {
    return;
  }
  for (const d of names) {
    const r = rel ? `${rel}/${d.name}` : d.name;
    if (d.isDirectory()) readDir(path.join(dir, d.name), r);
    else if (TYPES[path.extname(d.name)]) {
      const body = fs.readFileSync(path.join(dir, d.name));
      FILES.set(r, { body, type: TYPES[path.extname(d.name)], v: crypto.createHash('sha256').update(body).digest('hex').slice(0, 10) });
    }
  }
}
readDir(DIR);
/** A file's address under the page's root, with its version, so it can be cached for good. */
const asset = (ctx, rel) => `${ctx.root}/assets/${rel}?v=${FILES.get(rel)?.v ?? '0'}`;

/** The coin art of a package by its size (store-web/img/pack-1..9.webp, the app's own coin-pack pictures). */
const TIERS = [500, 1000, 2500, 5000, 10_000, 25_000, 75_000, 100_000];
export function tierOf(coins) {
  let i = 0;
  while (i < TIERS.length && coins > TIERS[i]) i++;
  return i + 1;
}
/** The preview picture a shared package link shows, under the store's root (store-web/og/, made by tools/store-og.mjs; no price on it). */
export const ogImageOf = (coins) => `/og/tier-${coins ? tierOf(coins) : 0}.jpg`;

// --- HTML -----------------------------------------------------------------------------------------------------
class Raw {
  constructor(s) {
    this.s = s;
  }
}
const esc = (v) => String(v).replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[c]);
const flat = (v) => (v === null || v === undefined || v === false ? '' : v instanceof Raw ? v.s : Array.isArray(v) ? v.map(flat).join('') : esc(v));
/** HTML with every value escaped, unless it is HTML made here. */
function html(strings, ...vals) {
  let out = strings[0];
  for (let i = 0; i < vals.length; i++) out += flat(vals[i]) + strings[i + 1];
  return new Raw(out);
}

// --- Words ----------------------------------------------------------------------------------------------------
const T = {
  tr: {
    skip: 'İçeriğe geç',
    brandSub: 'Coins Bank',
    otherLang: 'English',
    signIn: 'Giriş yap',
    myOrders: 'Siparişlerim',
    testServer: 'Bu bir test sunucusu: gerçek ödeme alınmaz, yüklenen jetonlar test jetonudur.',
    title: 'SimilarClub jeton mağazası',
    description: 'SimilarClub jetonlarını web mağazasından al. Ödeme, ödeme kuruluşunun sayfasında yapılır; jetonlar hesabına yüklenir.',
    heroTitle: 'Jetonların, doğrudan SimilarClub hesabına.',
    heroLead: 'Paketini seç, ödemeyi ödeme kuruluşunun sayfasında yap. Ödeme onaylanınca jetonlar hesabına yüklenir.',
    whichAccount: 'Hangi hesaba yüklensin?',
    signInWhy: 'SimilarClub ID’nle giriş yap. Doğrulama kodu uygulamaya gelir; şifre istenmez.',
    coinsGoHere: 'Jetonlar bu hesaba yüklenir.',
    notYou: 'Bu hesap değil mi? Çıkış yap',
    id: 'ID',
    verified: 'Doğrulanmış profil fotoğrafı',
    packs: 'Jeton paketleri',
    rate: '{coins} jeton = {price}',
    coins: 'jeton',
    gift: '+{n} hediye',
    giftCoins: '+{n} hediye jeton',
    giftLine: 'Hediye jeton',
    giftLinePct: 'Hediye jeton (%{pct})',
    giftBand: 'Kartla alımlarda %{pct} hediye jeton',
    giftBandAny: 'Kartla alımlarda hediye jeton',
    giftBandLead: 'Hediye jetonlar, paketin jetonlarıyla birlikte hesabına yüklenir.',
    packTotal: 'Toplam {n} jeton',
    packTotalLead: 'Hesabına toplam {n} jeton yüklenir.',
    totalCoins: 'Toplam jeton',
    badge_popular: 'Çok tercih edilen',
    badge_best: 'Avantajlı',
    badge_new: 'Yeni',
    noPacks: 'Şu an satışta paket yok. Daha sonra tekrar bak.',
    closed: 'Satın alma şu an kapalı. Fiyatlar bilgi içindir.',
    closedEmergency: 'Satın alma geçici olarak durduruldu. Daha sonra tekrar dene.',
    noteCard: 'Kart bilgilerin SimilarClub’a gelmez; ödeme, ödeme kuruluşunun sayfasında yapılır.',
    noteCredit: 'Jetonlar, ödeme kuruluşu ödemeyi onayladığında yüklenir. Sipariş numaran ve makbuzun Siparişlerim’de kalır.',
    noteAge: '{age} yaşından küçükler satın alma yapamaz.',
    noteUse: 'Jetonlar yalnızca SimilarClub içinde kullanılır.',
    allPacks: 'Tüm paketler',
    summary: 'Sipariş özeti',
    account: 'Hesap',
    pack: 'Paket',
    payWith: 'Ödeme',
    payDefault: 'Ödeme kuruluşunun sayfasında',
    signInToBuy: 'Satın almak için önce giriş yap. Jetonlar giriş yaptığın hesaba yüklenir.',
    consentTerms: 'Ön bilgilendirme formunu ve mesafeli satış sözleşmesini okudum, kabul ediyorum.',
    consentTermsLinks: ['Ön bilgilendirme formunu', 've', 'mesafeli satış sözleşmesini', 'okudum, kabul ediyorum.'],
    consentInstant: 'Jetonların hesabıma hemen yüklenmesini istiyorum. Yüklendikten sonra cayma hakkımın olmadığını biliyorum.',
    goPay: 'Ödeme sayfasına geç',
    nextIsProvider: 'Bir sonraki sayfa ödeme kuruluşunundur. Kart bilgilerin SimilarClub’a gelmez.',
    needBirth: 'Satın alma için uygulamada profiline doğum tarihini eklemelisin (Profil › Düzenle).',
    share: 'WhatsApp’ta paylaş',
    contact: 'WhatsApp’tan yaz',
    shareText: 'SimilarClub {coins} jeton: {url}',
    notFound: 'Sayfa bulunamadı',
    notFoundLead: 'Aradığın sayfa yok ya da kaldırıldı.',
    packGone: 'Bu paket şu an satışta değil.',
    backToStore: 'Mağazaya dön',
    loginTitle: 'Giriş yap',
    loginLead: 'Jetonların hangi hesaba yükleneceğini doğrulamak için SimilarClub ID’nle giriş yap.',
    idLabel: 'SimilarClub ID’n',
    idHint: 'Uygulamada Ben sayfasında, adının altında yazar. Özel ID’n varsa onu da yazabilirsin.',
    sendCode: 'Kod gönder',
    isThisYou: 'Bu hesap senin mi?',
    codeLabel: 'Doğrulama kodu',
    codeHint: 'Kod, uygulamada Mesajlar › Similar Ekibi’ne geldi. 10 dakika geçerli.',
    verify: 'Giriş yap',
    otherId: 'Başka bir ID gir',
    resend: 'Kodu yeniden gönder',
    noJs: 'Giriş ve ödeme için tarayıcında JavaScript açık olmalı.',
    alreadyIn: 'Zaten giriş yaptın.',
    continue: 'Devam et',
    orderTitle: 'Sipariş {no}',
    st_created: 'Ödeme sayfası hazırlanıyor',
    st_pending: 'Ödemen kontrol ediliyor',
    st_pendingLead: 'Ödeme kuruluşundan onay bekleniyor. Bu sayfa kendini yeniler; kapatırsan jetonlar yine yüklenir.',
    st_credited: '{coins} jeton hesabına yüklendi',
    st_creditedLead: 'Jetonlar SimilarClub hesabında. Makbuzun aşağıda.',
    st_held: 'Ödemen alındı, ekip kontrol ediyor',
    st_heldLead: 'Bazı ödemeler yüklenmeden önce kontrol edilir. Kontrol bitince jetonlar yüklenir; onaylanmazsa ödemen iade edilir.',
    st_failed: 'Ödeme tamamlanmadı',
    st_failedLead: 'Hesabından para çekilmediyse yeni bir siparişle tekrar deneyebilirsin. Çekildiyse sipariş numaranla destekle iletişime geç.',
    st_expired: 'Ödeme süresi doldu',
    st_expiredLead: 'Bu sipariş ödenmeden kapandı. Yeni bir siparişle tekrar deneyebilirsin.',
    st_refunded: 'Ödeme iade edildi',
    st_refundedLead: 'Bu siparişin ödemesi iade edildi ve jetonları hesaptan geri alındı.',
    st_chargeback: 'Ödemeye itiraz edildi',
    st_chargebackLead: 'Bankan bu ödemeyi geri aldı (ters ibraz) ve siparişin jetonları hesaptan geri alındı.',
    backToPay: 'Ödeme sayfasına dön',
    tryAgain: 'Tekrar dene',
    openReceipt: 'Makbuzu aç',
    orderNo: 'Sipariş no',
    txNo: 'İşlem no',
    date: 'Tarih',
    amount: 'Tutar',
    status: 'Durum',
    refunded: 'İade',
    historyTitle: 'Siparişlerim',
    historyEmpty: 'Henüz siparişin yok.',
    historyEmptyCta: 'Paketlere bak',
    older: 'Daha eski siparişler',
    receiptTitle: 'Makbuz',
    receiptOf: 'Jeton yükleme makbuzu',
    print: 'Yazdır',
    seller: 'Satıcı',
    ledger: 'Hesap hareketi',
    receiptNote: 'Bu belge SimilarClub hesabına yapılan jeton yüklemesinin dökümüdür; fatura yerine geçmez.',
    legalVersion: 'Sürüm {v}',
    legal_kosullar: 'Koşullar',
    'legal_on-bilgilendirme': 'Ön bilgilendirme',
    'legal_mesafeli-satis': 'Mesafeli satış',
    legal_iade: 'İptal ve iade',
    legal_gizlilik: 'Gizlilik',
    legal_iletisim: 'Şirket ve destek',
    footAge: '{age} yaş ve üzeri içindir.',
    footApps: 'Bu mağaza SimilarClub uygulamasından bağımsızdır; uygulama içi satın alma ayrıca Google Play ve App Store üzerinden yapılır.',
    mockTitle: 'Test ödeme sayfası',
    mockLead: 'Bu sayfa yalnızca test sunucusunda var ve gerçek ödeme almaz. Kart bilgisi istenmez.',
    mockPaid: 'Ödeme başarılı',
    mockFailed: 'Ödeme başarısız',
    mockPending: 'Beklemede bırak',
    mockMore: 'Test seçenekleri',
    mockWebhook: 'Sağlayıcının bildirimi',
    mockNow: 'Hemen',
    mockLate: '30 saniye sonra',
    mockNone: 'Hiç gönderme (sayfa sorar)',
    mockCopies: 'Bildirim kopyası',
    mockShort: 'Tutarı 1 TL eksik öde',
    mockCountry: 'Kart ülkesi',
    mockDone: 'Bu ödeme sonuçlandı.',
    mockBack: 'Siparişe dön',
    moreTitle: 'Daha fazla satın al',
    moreRow: '{min} jetondan başlayan, istediğin miktar',
    moreGift: '{over} jetonun üstündeki alımlara %{pct} hediye',
    moreGiftAll: '%{pct} hediye jeton',
    moreChip: '%{pct} hediye',
    moreQuick: 'Kaç jeton istiyorsun?',
    moreGo: 'Devam et',
    moreLead: 'İstediğin miktarı jeton ya da TL olarak yaz; diğeri hemen hesaplanır.',
    moreRange: 'En az {min} jeton, en çok {max} jeton.',
    moreCoins: 'Jeton',
    moreTl: 'Tutar (TL)',
    moreTotal: 'Hesabına yüklenecek',
    morePay: 'Ödenecek',
    moreGone: 'Daha fazla satın al şu an kapalı.',
  },
  en: {
    skip: 'Skip to content',
    brandSub: 'Coins Bank',
    otherLang: 'Türkçe',
    signIn: 'Sign in',
    myOrders: 'My orders',
    testServer: 'This is a test server: no real payment is taken and the coins added are test coins.',
    title: 'SimilarClub coin store',
    description: 'Buy SimilarClub coins on the web. You pay on the payment institution’s page; the coins go to your account.',
    heroTitle: 'Coins, straight to your SimilarClub account.',
    heroLead: 'Pick a package and pay on the payment institution’s page. Once the payment is confirmed, the coins are added to your account.',
    whichAccount: 'Which account gets the coins?',
    signInWhy: 'Sign in with your SimilarClub ID. A code is sent to the app; no password needed.',
    coinsGoHere: 'Coins go to this account.',
    notYou: 'Not your account? Sign out',
    id: 'ID',
    verified: 'Verified profile photo',
    packs: 'Coin packages',
    rate: '{coins} coins = {price}',
    coins: 'coins',
    gift: '+{n} gift',
    giftCoins: '+{n} gift coins',
    giftLine: 'Gift coins',
    giftLinePct: 'Gift coins ({pct}%)',
    giftBand: '{pct}% gift coins on card purchases',
    giftBandAny: 'Gift coins on card purchases',
    giftBandLead: 'Gift coins are added to your account together with the package’s coins.',
    packTotal: '{n} coins in total',
    packTotalLead: '{n} coins in total go to your account.',
    totalCoins: 'Total coins',
    badge_popular: 'Often chosen',
    badge_best: 'Good value',
    badge_new: 'New',
    noPacks: 'No packages on sale right now. Check back later.',
    closed: 'Buying is closed right now. Prices are for information.',
    closedEmergency: 'Buying is paused for now. Try again later.',
    noteCard: 'Your card details never reach SimilarClub; you pay on the payment institution’s page.',
    noteCredit: 'Coins are added when the payment institution confirms the payment. Your order number and receipt stay under My orders.',
    noteAge: 'You must be {age} or over to buy.',
    noteUse: 'Coins can be used only in SimilarClub.',
    allPacks: 'All packages',
    summary: 'Order summary',
    account: 'Account',
    pack: 'Package',
    payWith: 'Payment',
    payDefault: 'On the payment institution’s page',
    signInToBuy: 'Sign in first to buy. The coins go to the account you sign in with.',
    consentTerms: 'I have read and accept the pre-contract information and the distance sales contract.',
    consentTermsLinks: ['I have read and accept the', 'pre-contract information', 'and the', 'distance sales contract.'],
    consentInstant: 'I want the coins added to my account at once. I understand I have no right of withdrawal once they are added.',
    goPay: 'Go to payment',
    nextIsProvider: 'The next page belongs to the payment institution. Your card details never reach SimilarClub.',
    needBirth: 'To buy, add your birth date to your profile in the app (Profile › Edit).',
    share: 'Share on WhatsApp',
    contact: 'Message us on WhatsApp',
    shareText: 'SimilarClub {coins} coins: {url}',
    notFound: 'Page not found',
    notFoundLead: 'The page you are looking for does not exist or was removed.',
    packGone: 'This package is not on sale right now.',
    backToStore: 'Back to the store',
    loginTitle: 'Sign in',
    loginLead: 'Sign in with your SimilarClub ID to confirm which account gets the coins.',
    idLabel: 'Your SimilarClub ID',
    idHint: 'It is under your name on the Me page in the app. You can also enter a special ID you hold.',
    sendCode: 'Send code',
    isThisYou: 'Is this your account?',
    codeLabel: 'Verification code',
    codeHint: 'The code is in the app under Messages › Similar Team. It is valid for 10 minutes.',
    verify: 'Sign in',
    otherId: 'Enter another ID',
    resend: 'Send the code again',
    noJs: 'Signing in and paying need JavaScript turned on in your browser.',
    alreadyIn: 'You are already signed in.',
    continue: 'Continue',
    orderTitle: 'Order {no}',
    st_created: 'Preparing the payment page',
    st_pending: 'Checking your payment',
    st_pendingLead: 'Waiting for the payment institution to confirm. This page refreshes itself; if you close it, the coins are still added.',
    st_credited: '{coins} coins added to your account',
    st_creditedLead: 'The coins are in your SimilarClub account. Your receipt is below.',
    st_held: 'Payment received, the team is checking it',
    st_heldLead: 'Some payments are checked before the coins are added. When the check ends the coins are added; if it is not approved your payment is refunded.',
    st_failed: 'The payment did not go through',
    st_failedLead: 'If you were not charged you can try again with a new order. If you were, contact support with your order number.',
    st_expired: 'The payment time ran out',
    st_expiredLead: 'This order closed without a payment. You can try again with a new order.',
    st_refunded: 'Payment refunded',
    st_refundedLead: 'This order’s payment was refunded and its coins were taken back from the account.',
    st_chargeback: 'Payment disputed',
    st_chargebackLead: 'Your bank took this payment back (a chargeback) and the order’s coins were taken back from the account.',
    backToPay: 'Back to the payment page',
    tryAgain: 'Try again',
    openReceipt: 'Open receipt',
    orderNo: 'Order no',
    txNo: 'Transaction no',
    date: 'Date',
    amount: 'Amount',
    status: 'Status',
    refunded: 'Refund',
    historyTitle: 'My orders',
    historyEmpty: 'You have no orders yet.',
    historyEmptyCta: 'See packages',
    older: 'Older orders',
    receiptTitle: 'Receipt',
    receiptOf: 'Coin top-up receipt',
    print: 'Print',
    seller: 'Seller',
    ledger: 'Account entry',
    receiptNote: 'This document lists a coin top-up to a SimilarClub account; it is not an invoice.',
    legalVersion: 'Version {v}',
    legal_kosullar: 'Terms',
    'legal_on-bilgilendirme': 'Pre-contract information',
    'legal_mesafeli-satis': 'Distance sales',
    legal_iade: 'Refunds',
    legal_gizlilik: 'Privacy',
    legal_iletisim: 'Company and support',
    footAge: 'For people aged {age} and over.',
    footApps: 'This store is separate from the SimilarClub app; in-app purchases are made through Google Play and the App Store.',
    mockTitle: 'Test payment page',
    mockLead: 'This page exists only on the test server and takes no real payment. No card details are asked for.',
    mockPaid: 'Payment succeeds',
    mockFailed: 'Payment fails',
    mockPending: 'Leave it pending',
    mockMore: 'Test options',
    mockWebhook: 'Provider notification',
    mockNow: 'At once',
    mockLate: 'After 30 seconds',
    mockNone: 'Never (the page asks)',
    mockCopies: 'Notification copies',
    mockShort: 'Pay 1 TL less',
    mockCountry: 'Card country',
    mockDone: 'This payment is settled.',
    mockBack: 'Back to the order',
    moreTitle: 'Buy more',
    moreRow: 'Any amount from {min} coins',
    moreGift: '{pct}% gift coins on orders above {over} coins',
    moreGiftAll: '{pct}% gift coins',
    moreChip: '{pct}% gift',
    moreQuick: 'How many coins do you want?',
    moreGo: 'Continue',
    moreLead: 'Type the amount in coins or in TL; the other is worked out at once.',
    moreRange: 'At least {min} coins, at most {max} coins.',
    moreCoins: 'Coins',
    moreTl: 'Amount (TL)',
    moreTotal: 'Added to your account',
    morePay: 'To pay',
    moreGone: 'Buy more is not available right now.',
  },
};

/** Words the page's script needs (store-web/store.js), and the store's refusals in both languages by their code. */
const JS_WORDS = {
  tr: {
    working: 'Bekle…',
    preparing: 'Ödeme sayfası hazırlanıyor…',
    sending: 'Kod gönderiliyor…',
    checking: 'Kontrol ediliyor…',
    offline: 'Bağlantı kurulamadı; internetini kontrol edip tekrar dene.',
    generic: 'Bir şeyler ters gitti; biraz sonra tekrar dene.',
    triesLeft: '{n} deneme hakkın kaldı.',
    seeNewPrice: 'Yeni fiyatı gör',
    codeSent: 'Kod uygulamaya gönderildi.',
    needId: 'SimilarClub ID’ni yaz.',
    needConsent: 'Ödemeden önce iki onay kutusunu da işaretle.',
    moreTooFew: 'En az {min} jeton yazmalısın.',
    moreTooMany: 'Tek seferde en çok {max} jeton alınabilir.',
    moreNeed: 'Almak istediğin jetonu ya da tutarı yaz.',
    moreRounded: 'Yazdığın tutarla alınabilecek en çok jeton bu; ödenecek tutar {price}.',
    moreChanged: 'Fiyat ya da hediye değişti; yeni tutarı kontrol edip tekrar öde.',
  },
  en: {
    working: 'Please wait…',
    preparing: 'Preparing the payment page…',
    sending: 'Sending the code…',
    checking: 'Checking…',
    offline: 'Could not connect; check your internet and try again.',
    generic: 'Something went wrong; try again in a moment.',
    triesLeft: '{n} tries left.',
    seeNewPrice: 'See the new price',
    codeSent: 'The code was sent to the app.',
    needId: 'Enter your SimilarClub ID.',
    needConsent: 'Tick both boxes before paying.',
    moreTooFew: 'Type at least {min} coins.',
    moreTooMany: 'At most {max} coins in one order.',
    moreNeed: 'Type the coins or the amount you want.',
    moreRounded: 'This is the most coins that amount buys; you pay {price}.',
    moreChanged: 'The price or the gift changed; check the new amount and pay again.',
    'err.custom_unavailable': 'This amount cannot be bought right now; check the least and most amounts.',
    'err.no_account': 'No SimilarClub account has this ID. Check the ID under your name on the Me page in the app.',
    'err.account_banned': 'This account is restricted, so it cannot use the store.',
    'err.too_many_codes': 'Too many codes were asked for; try again later.',
    'err.slow_down': 'Too many tries; wait a minute and try again.',
    'err.wrong_code': 'Wrong code; check the message in the app.',
    'err.code_expired': 'The code expired or was tried too many times; ask for a new one.',
    'err.login_required': 'Sign in with your SimilarClub account first.',
    'err.store_closed': 'The store is not selling right now.',
    'err.account_changed': 'The signed-in account changed; refresh the page.',
    'err.consent_required': 'Accept the contracts and the instant delivery before paying.',
    'err.terms_changed': 'The contracts were updated; refresh the page and accept them again.',
    'err.package_unavailable': 'This package is not on sale right now.',
    'err.price_changed': 'The package’s price or content changed; check the new one.',
    'err.birth_date_required': 'To buy, add your birth date to your profile in the app.',
    'err.age': 'Buying is for adults only.',
    'err.limit_order': 'This package is above the per-order limit.',
    'err.limit_hourly': 'You opened too many orders in an hour; try again later.',
    'err.too_many_open': 'You have orders waiting for payment; finish them or let them expire first.',
    'err.too_many_failed': 'Too many payments failed in the last 24 hours; try again tomorrow or contact support.',
    'err.limit_daily': 'You reached the daily purchase limit.',
    'err.limit_monthly': 'You reached the monthly purchase limit.',
    'err.kyc_required': 'Purchases above this amount in 30 days need a verified ID: verify it first in the app under Me › Identity verification.',
    'err.limit_ip': 'Too many orders came from this connection; try again later.',
    'err.limit_global': 'The store reached today’s sales limit; try again tomorrow.',
    'err.risk_blocked': 'This purchase cannot be made right now. Contact our support team.',
    'err.checkout_failed': 'The payment page could not be opened; try again in a moment.',
    'err.bad_origin': 'The request did not come from this page; open the store again.',
  },
};

const word = (lang, key, vars = {}) => String(T[lang][key] ?? T.tr[key] ?? key).replace(/\{(\w+)\}/g, (_, k) => (vars[k] === undefined ? '' : String(vars[k])));
const groupId = (no) => (no && /^\d{8}$/.test(no) ? no.replace(/(\d{4})(?=\d)/g, '$1 ') : (no ?? ''));
const dateText = (d, lang) => (d ? new Date(d).toLocaleString(lang === 'en' ? 'en-GB' : 'tr-TR', { timeZone: 'Europe/Istanbul', day: 'numeric', month: 'long', year: 'numeric', hour: '2-digit', minute: '2-digit' }) : '');

// --- Request context -----------------------------------------------------------------------------------------
function langOf(req, url) {
  const q = url.searchParams.get('lang');
  if (q === 'tr' || q === 'en') return { lang: q, set: true };
  const c = cookieOf(req, 'sc_lang');
  if (c === 'tr' || c === 'en') return { lang: c, set: false };
  return { lang: /^en\b/i.test(String(req.headers['accept-language'] ?? '').trim()) ? 'en' : 'tr', set: false };
}

const CSP = [
  "default-src 'none'",
  "script-src 'self'",
  "style-src 'self'",
  "img-src 'self' data: https:",
  "font-src 'self'",
  "connect-src 'self'",
  "form-action 'self'",
  "base-uri 'none'",
  "frame-ancestors 'none'",
  "manifest-src 'self'",
].join('; ');

function headers(ctx, extra = {}) {
  const h = {
    'Content-Type': 'text/html; charset=utf-8',
    'Content-Security-Policy': CSP,
    'X-Frame-Options': 'DENY',
    'X-Content-Type-Options': 'nosniff',
    'Referrer-Policy': 'same-origin',
    'Permissions-Policy': 'camera=(), microphone=(), geolocation=(), payment=(), usb=()',
    'Cross-Origin-Opener-Policy': 'same-origin',
    'Cache-Control': 'no-store',
    Vary: 'Cookie, Accept-Language',
    ...extra,
  };
  if (ctx.setLang) h['Set-Cookie'] = `sc_lang=${ctx.lang}; Path=${ctx.root}; Max-Age=31536000; SameSite=Lax${ctx.secure ? '; Secure' : ''}`;
  return h;
}

function send(req, res, ctx, status, body, extra = {}) {
  const buf = Buffer.from(body.s ?? String(body), 'utf8');
  res.writeHead(status, headers(ctx, { 'Content-Length': buf.length, ...extra }));
  res.end(req.method === 'HEAD' ? undefined : buf);
}

function redirect(res, ctx, to) {
  res.writeHead(303, { ...headers(ctx), Location: to, 'Content-Length': 0 });
  res.end();
}

/** Where to go after signing in: a store page of this site (an old /store one under this root), never anywhere else. */
function nextOf(v, root) {
  if (typeof v !== 'string' || v.includes('//')) return root;
  for (const r of [root, STORE_ROOT]) if (v === r || (v.startsWith(`${r}/`) && /^[A-Za-z0-9/_-]*$/.test(v.slice(r.length)))) return `${root}${v.slice(r.length)}`;
  return root;
}

// --- Pieces ---------------------------------------------------------------------------------------------------
function avatar(acc, cls = 'ava') {
  if (acc.avatarUrl && /^https:\/\//.test(acc.avatarUrl)) return html`<img class="${cls}" src="${acc.avatarUrl}" alt="" width="48" height="48" referrerpolicy="no-referrer">`;
  return html`<span class="${cls} ava-ini" aria-hidden="true">${[...String(acc.name ?? '?').trim()][0] ?? '?'}</span>`;
}

const TICK = new Raw('<svg class="tick" viewBox="0 0 20 20" width="18" height="18" aria-hidden="true"><path fill="currentColor" d="M10 1.5l2.2 1.6 2.7-.2.9 2.6 2.3 1.4-.8 2.6.8 2.6-2.3 1.4-.9 2.6-2.7-.2L10 18.5l-2.2-1.6-2.7.2-.9-2.6-2.3-1.4.8-2.6-.8-2.6 2.3-1.4.9-2.6 2.7.2z"/><path fill="#140A22" d="M8.6 13.4L5.6 10.4l1.2-1.2 1.8 1.8 4.6-4.6 1.2 1.2z"/></svg>');

function accountCard(ctx, acc, { signOut = true } = {}) {
  const t = (k, v) => word(ctx.lang, k, v);
  return html`<div class="acct">
    ${avatar(acc)}
    <div class="acct-text">
      <p class="acct-name">${acc.name}${acc.verified ? html` <span class="acct-tick" title="${t('verified')}">${TICK}<span class="sr">${t('verified')}</span></span>` : ''}</p>
      <p class="acct-id">${t('id')} ${groupId(acc.publicNo)}</p>
      ${acc.username ? html`<p class="acct-user">@${acc.username}</p>` : ''}
    </div>
  </div>
  ${signOut ? html`<button class="linkish" type="button" data-act="logout">${t('notYou')}</button>` : ''}`;
}

// --- Gift coins: a package's bonus_coins and "Daha fazla satın al"'s percentage, both from the panel -------------
const GIFT = new Raw(
  '<svg class="gift-ico" viewBox="0 0 20 20" width="14" height="14" aria-hidden="true"><path fill="currentColor" d="M2 6.6h7v3H2zM11 6.6h7v3h-7zM3.4 10.6H9V18H3.4zM11 10.6h5.6V18H11zM10 6.3C8.7 3.6 5.8 2.7 5.1 4.4c-.6 1.6 2 2.2 4.9 1.9zM10 6.3c1.3-2.7 4.2-3.6 4.9-1.9.6 1.6-2 2.2-4.9 1.9z"/></svg>',
);

/** A percentage as the page's language writes it, without its sign: 5, 7,5 (tr) or 7.5 (en). */
const pctText = (p, lang) => Number(p).toLocaleString(lang === 'en' ? 'en-US' : 'tr-TR', { maximumFractionDigits: 1 });

/** The gold ribbon of gift coins: "+50 hediye" (or another key's words around the number). */
function giftChip(ctx, n, key = 'gift') {
  return html`<span class="gift">${GIFT}<span>${word(ctx.lang, key, { n: count(n, ctx.lang) })}</span></span>`;
}

/** A sentence with the coin count in bold: "Toplam <b>1.050</b> jeton". */
function withCount(ctx, key, n) {
  const [before, after = ''] = String(T[ctx.lang][key] ?? T.tr[key]).split('{n}');
  return html`${before}<b>${count(n, ctx.lang)}</b>${after}`;
}

/** The summary's gift line label: "Hediye jeton (%5)" when the bonus is a clean percentage of the coins. */
function giftLabel(ctx, coins, bonus) {
  const p = giftPctOf(coins, bonus);
  return p === null ? word(ctx.lang, 'giftLine') : word(ctx.lang, 'giftLinePct', { pct: pctText(p, ctx.lang) });
}

/** An order's or a package's coin lines: the coins, the gift coins and what reaches the account (a <dl>'s rows). */
function coinLines(ctx, coins, bonus, { packLabel = 'pack', totalLabel = 'totalCoins' } = {}) {
  const t = (k, v) => word(ctx.lang, k, v);
  return html`<div><dt>${t(packLabel)}</dt><dd>${count(coins, ctx.lang)} ${t('coins')}</dd></div>
      ${
        bonus
          ? html`<div class="line-gift"><dt>${giftLabel(ctx, coins, bonus)}</dt><dd>+${count(bonus, ctx.lang)} ${t('coins')}</dd></div>
      <div><dt>${t(totalLabel)}</dt><dd>${count(coins + bonus, ctx.lang)} ${t('coins')}</dd></div>`
          : ''
      }`;
}

function packRow(ctx, p) {
  const t = (k, v) => word(ctx.lang, k, v);
  return html`<li><a class="pack" href="${ctx.root}/package/${p.code}">
    <img class="pack-art" src="${asset(ctx, `img/pack-${tierOf(p.coins)}.webp`)}" alt="" width="64" height="64" loading="lazy" decoding="async">
    <span class="pack-main">
      <span class="pack-line">
        <span class="pack-amount"><span class="foil">${count(p.coins, ctx.lang)}</span> <span class="pack-unit">${t('coins')}</span></span>
        ${p.bonusCoins ? giftChip(ctx, p.bonusCoins) : ''}
      </span>
      ${p.bonusCoins ? html`<span class="pack-total">${withCount(ctx, 'packTotal', p.coins + p.bonusCoins)}</span>` : ''}
      ${p.title ? html`<span class="pack-title">${p.title}</span>` : ''}
      ${p.badge ? html`<span class="pack-badge">${t(`badge_${p.badge}`)}</span>` : ''}
    </span>
    <span class="pack-price">${money(p.priceKurus, p.currency, ctx.lang)}</span>
  </a></li>`;
}

/** "1.000 jeton = 253,00 TL" when every package on sale has the same price per coin (gift coins are on top of it). */
function rateLine(ctx, packs) {
  if (packs.length < 2 || packs.some((p) => p.currency !== packs[0].currency)) return null;
  const per = packs[0].priceKurus / packs[0].coins;
  if (packs.some((p) => Math.abs(p.priceKurus / p.coins - per) > 1e-9)) return null;
  const k = Math.round(per * 1000);
  return Number.isSafeInteger(k) ? word(ctx.lang, 'rate', { coins: count(1000, ctx.lang), price: money(k, packs[0].currency, ctx.lang) }) : null;
}

function closedText(ctx) {
  return word(ctx.lang, ctx.store.reason === 'emergency' ? 'closedEmergency' : 'closed');
}

function layout(ctx, { title, description, page, body, og = null, noindex = false, data = {} }) {
  const t = (k, v) => word(ctx.lang, k, v);
  const other = ctx.lang === 'tr' ? 'en' : 'tr';
  const pageData = JSON.stringify({ lang: ctx.lang, page, root: ctx.root, api: storeApiOf(ctx.root), t: { ...JS_WORDS.tr, ...JS_WORDS[ctx.lang] }, ...data }).replace(/</g, '\\u003c');
  const home = ctx.home;
  return html`<!doctype html>
<html lang="${ctx.lang}">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1, viewport-fit=cover">
<meta name="theme-color" content="#140A22">
<meta name="color-scheme" content="dark">
<meta name="format-detection" content="telephone=no">
<title>${title}</title>
<meta name="description" content="${description}">
${noindex ? html`<meta name="robots" content="noindex, nofollow">` : ''}
<link rel="icon" type="image/png" sizes="64x64" href="${asset(ctx, 'img/icon-64.png')}">
<link rel="apple-touch-icon" href="${asset(ctx, 'img/icon-180.png')}">
<link rel="preload" href="${asset(ctx, 'fonts/unbounded-latin.woff2')}" as="font" type="font/woff2" crossorigin>
<link rel="stylesheet" href="${asset(ctx, 'store.css')}">
${
  og && home
    ? html`<meta property="og:type" content="website">
<meta property="og:site_name" content="SimilarClub Coins Bank">
<meta property="og:title" content="${og.title}">
<meta property="og:description" content="${og.description}">
<meta property="og:url" content="${home}${og.path}">
<meta property="og:image" content="${home}${og.image}">
<meta property="og:image:width" content="1200">
<meta property="og:image:height" content="630">
<meta property="og:image:alt" content="${og.title}">
<meta property="og:locale" content="${ctx.lang === 'en' ? 'en_US' : 'tr_TR'}">
<meta name="twitter:card" content="summary_large_image">
<link rel="canonical" href="${home}${og.path}">`
    : ''
}
</head>
<body data-page="${page}">
<a class="skip" href="#main">${t('skip')}</a>
${ctx.testServer ? html`<p class="test-strip">${t('testServer')}</p>` : ''}
<header class="top"><div class="wrap top-in">
  <a class="brand" href="${ctx.root}"><img src="${asset(ctx, 'img/logo.webp')}" alt="" width="32" height="32"><span class="brand-name">SimilarClub</span><span class="brand-sub">${t('brandSub')}</span></a>
  <nav class="top-nav" aria-label="${ctx.lang === 'en' ? 'Store' : 'Mağaza'}">
    <a class="top-link" href="${ctx.path}?lang=${other}" hreflang="${other}" lang="${other}">${t('otherLang')}</a>
    ${ctx.u ? html`<a class="top-me" href="${ctx.root}/history">${avatar(ctx.account, 'ava ava-s')}<span class="top-me-label">${t('myOrders')}</span></a>` : html`<a class="top-link top-signin" href="${ctx.root}/login?next=${encodeURIComponent(ctx.path)}">${t('signIn')}</a>`}
  </nav>
</div></header>
<main id="main">
${body}
</main>
<footer class="foot"><div class="wrap">
  <nav class="foot-links" aria-label="${ctx.lang === 'en' ? 'Legal' : 'Yasal'}">${LEGAL_ORDER.map((k) => html`<a href="${ctx.root}/legal/${k}">${t(`legal_${k}`)}</a>`)}</nav>
  ${ctx.s.company.name ? html`<p class="foot-co">${ctx.s.company.name}${ctx.s.company.address ? html`<br>${ctx.s.company.address}` : ''}${ctx.s.company.email ? html`<br><a href="mailto:${ctx.s.company.email}">${ctx.s.company.email}</a>` : ''}</p>` : ''}
  <p class="foot-note">${t('footAge', { age: ctx.s.minAge })} ${t('footApps')}</p>
</div></footer>
<script type="application/json" id="sc-data">${new Raw(pageData)}</script>
<script src="${asset(ctx, 'store.js')}" defer></script>
</body>
</html>`;
}

// --- Pages ----------------------------------------------------------------------------------------------------
async function homePage(ctx) {
  const t = (k, v) => word(ctx.lang, k, v);
  const packs = (await activePackages()).filter((p) => Number(p.price_kurus) <= ctx.s.limits.orderMaxKurus).map((p) => packageView(p, ctx.lang));
  const rate = rateLine(ctx, packs);
  const gift = packsGiftPct(packs);
  const custom = customView(ctx.s);
  const body = html`<section class="hero wrap">
  <div class="hero-copy">
    <h1>${t('heroTitle')}</h1>
    <p class="lead">${t('heroLead')}</p>
  </div>
  <img class="hero-coin" src="${asset(ctx, 'img/coin.webp')}" alt="" width="192" height="192">
</section>
<div class="wrap split">
  <section class="panel acct-panel" aria-labelledby="acct-title">
    <h2 id="acct-title" class="panel-title">${t('whichAccount')}</h2>
    ${ctx.u ? html`${accountCard(ctx, ctx.account)}<p class="muted small">${t('coinsGoHere')}</p>` : html`<p class="muted">${t('signInWhy')}</p><a class="btn btn-gold" href="${ctx.root}/login">${t('signIn')}</a>`}
  </section>
  <section class="board" aria-labelledby="board-title">
    <div class="board-head"><h2 id="board-title">${t('packs')}</h2>${rate ? html`<p class="rate">${rate}</p>` : ''}</div>
    ${
      gift !== null && packs.length
        ? html`<div class="gift-band"><span class="gift-band-ico">${GIFT}</span><p><strong>${gift ? t('giftBand', { pct: pctText(gift, ctx.lang) }) : t('giftBandAny')}</strong> <span>${t('giftBandLead')}</span></p></div>`
        : ''
    }
    ${ctx.store.open ? '' : html`<p class="notice" role="status">${closedText(ctx)}</p>`}
    ${packs.length ? html`<ul class="packs">${packs.map((p) => packRow(ctx, p))}</ul>` : html`<p class="empty">${t('noPacks')}</p>`}
    ${moreCard(ctx, custom)}
  </section>
  <ul class="notes">
    <li>${t('noteCard')}</li>
    <li>${t('noteCredit')}</li>
    <li>${t('noteAge', { age: ctx.s.minAge })}</li>
    <li>${t('noteUse')}</li>
  </ul>
</div>`;
  return layout(ctx, {
    title: `${t('title')} | SimilarClub Coins Bank`,
    description: t('description'),
    page: 'home',
    body,
    og: { title: t('title'), description: t('description'), path: '/', image: ogImageOf(0) },
    data: custom ? { custom } : {},
  });
}

/** "%7 hediye jeton" when every custom amount gets the gift, else "100.000 jetonun üstündeki alımlara %7 hediye". */
function moreGiftText(ctx, c) {
  const pct = pctText(c.bonusPercent, ctx.lang);
  return c.minCoins > c.bonusOverCoins ? word(ctx.lang, 'moreGiftAll', { pct }) : word(ctx.lang, 'moreGift', { pct, over: count(c.bonusOverCoins, ctx.lang) });
}

/**
 * The home page's "Daha fazla satın al" card under the packages (nothing when it is off): its gift, and a coin count
 * that store.js prices as it is typed (what to pay, the gift, the total) with the rate the page gives it (data.custom).
 * The form is a plain GET to the custom page, which opens with the count filled in, with or without JavaScript.
 */
function moreCard(ctx, c) {
  if (!c) return '';
  const t = (k, v) => word(ctx.lang, k, v);
  const pct = pctText(c.bonusPercent, ctx.lang);
  return html`<section class="more-card" aria-labelledby="more-title">
    <div class="more-head">
      <img class="pack-art" src="${asset(ctx, `img/pack-${tierOf(c.minCoins)}.webp`)}" alt="" width="64" height="64" loading="lazy" decoding="async">
      <div class="more-head-text">
        <h3 id="more-title" class="more-title"><a href="${ctx.root}/custom">${t('moreTitle')}</a></h3>
        <p class="pack-title">${t('moreRow', { min: count(c.minCoins, ctx.lang) })}</p>
        ${c.bonusPercent && c.minCoins <= c.bonusOverCoins ? html`<p class="pack-title">${moreGiftText(ctx, c)}</p>` : ''}
      </div>
      ${c.bonusPercent ? html`<span class="gift gift-l">${GIFT}<span>${t('moreChip', { pct })}</span></span>` : ''}
    </div>
    <form class="more-quick" method="get" action="${ctx.root}/custom" novalidate>
      <label class="field"><span class="field-label">${t('moreQuick')}</span>
        <input name="coins" inputmode="numeric" autocomplete="off" spellcheck="false" maxlength="14" placeholder="${count(c.minCoins, ctx.lang)}" aria-describedby="more-quick-note">
      </label>
      <dl class="more-sum">
        <div><dt>${t('morePay')}</dt><dd data-more="price">—</dd></div>
        ${c.bonusPercent ? html`<div class="line-gift"><dt>${t('giftLinePct', { pct })}</dt><dd data-more="bonus">—</dd></div>` : ''}
        <div><dt>${t('moreTotal')}</dt><dd data-more="total">—</dd></div>
      </dl>
      <p class="field-hint more-note" id="more-quick-note" role="status">${t('moreRange', { min: count(c.minCoins, ctx.lang), max: count(c.maxCoins, ctx.lang) })}</p>
      <button class="btn btn-ghost btn-wide" type="submit">${t('moreGo')}</button>
    </form>
  </section>`;
}

/** The two consent boxes' first sentence, with its links. */
function consentText(ctx) {
  const L = T[ctx.lang].consentTermsLinks;
  return ctx.lang === 'en'
    ? html`${L[0]} <a href="${ctx.root}/legal/on-bilgilendirme" target="_blank" rel="noopener">${L[1]}</a> ${L[2]} <a href="${ctx.root}/legal/mesafeli-satis" target="_blank" rel="noopener">${L[3]}</a>`
    : html`<a href="${ctx.root}/legal/on-bilgilendirme" target="_blank" rel="noopener">${L[0]}</a> ${L[1]} <a href="${ctx.root}/legal/mesafeli-satis" target="_blank" rel="noopener">${L[2]}</a> ${L[3]}`;
}

/**
 * "Daha fazla satın al": the buyer types coins or TL, store.js works out the other with the rate this page gives it
 * (data.custom) and fills the form's data-coins/-price/-bonus; the order is priced again on the server
 * (web-store.mjs createOrder), which refuses any difference.
 */
function customPage(ctx, typed) {
  const t = (k, v) => word(ctx.lang, k, v);
  const c = customView(ctx.s);
  if (!c) return notFoundPage(ctx, t('moreGone'));
  const needsBirth = ctx.u && ctx.s.requireBirthDate && !ctx.u.birth_date;
  const canBuy = ctx.store.open && ctx.u && !needsBirth;
  const payNote = ctx.s.texts[ctx.lang === 'en' ? 'paymentNoteEn' : 'paymentNoteTr'];
  const rate = word(ctx.lang, 'rate', { coins: count(1000, ctx.lang), price: money(c.per1000Kurus, c.currency, ctx.lang) });
  // The count the home page's card sent (?coins=), filled in and priced here too; store.js prices it again as typed.
  const digits = String(typed ?? '').replace(/\D/g, '').slice(0, 12);
  const want = digits ? Number(digits) : 0;
  let q = null;
  if (want) {
    try {
      q = customQuote(ctx.s.custom, ctx.s.limits.orderMaxKurus, { coins: want });
    } catch {
      q = null;
    }
  }
  const coinsWord = t('coins');
  const body = html`<div class="wrap narrow">
  <a class="back" href="${ctx.root}">${t('allPacks')}</a>
  <section class="pk-hero">
    <img class="pk-art" src="${asset(ctx, `img/pack-${tierOf(c.minCoins)}.webp`)}" alt="" width="144" height="144">
    <div class="pk-text">
      <h1 class="pk-amount">${t('moreTitle')}</h1>
      <p class="pk-title">${t('moreLead')}</p>
      ${c.bonusPercent ? html`<p class="pk-gift"><span class="gift gift-l">${GIFT}<span>${moreGiftText(ctx, c)}</span></span></p>` : ''}
      <p class="rate">${rate}</p>
    </div>
  </section>
  <section class="panel summary more" aria-labelledby="sum-title">
    <h2 id="sum-title" class="panel-title">${t('summary')}</h2>
    ${ctx.u ? html`<div class="sum-acct"><p class="sum-label">${t('account')}</p>${accountCard(ctx, ctx.account)}</div>` : html`<p class="muted">${t('signInToBuy')}</p>`}
    <div class="more-calc">
      <label class="field"><span class="field-label">${t('moreCoins')}</span>
        <input name="moreCoins" inputmode="numeric" autocomplete="off" spellcheck="false" maxlength="14" placeholder="${count(c.minCoins, ctx.lang)}" aria-describedby="more-range"${want ? html` value="${count(want, ctx.lang)}"` : ''}>
      </label>
      <label class="field"><span class="field-label">${t('moreTl')}</span>
        <input name="moreTl" inputmode="decimal" autocomplete="off" spellcheck="false" maxlength="18" placeholder="${money(customPriceOf(c, c.minCoins), c.currency, ctx.lang)}" aria-describedby="more-range"${q ? html` value="${money(q.priceKurus, c.currency, ctx.lang).replace(/\s?TL$/, '').replace('₺', '')}"` : ''}>
      </label>
    </div>
    <p class="field-hint" id="more-range">${t('moreRange', { min: count(c.minCoins, ctx.lang), max: count(c.maxCoins, ctx.lang) })}</p>
    <p class="field-hint more-note" role="status" hidden></p>
    <dl class="lines">
      <div><dt>${t('moreCoins')}</dt><dd data-more="coins">${q ? count(q.coins, ctx.lang) : '—'}</dd></div>
      <div class="line-gift" data-more-row="bonus"${q && q.bonusCoins ? '' : html` hidden`}><dt>${t('giftLinePct', { pct: pctText(c.bonusPercent, ctx.lang) })}</dt><dd data-more="bonus">${q && q.bonusCoins ? `+${count(q.bonusCoins, ctx.lang)}` : '—'}</dd></div>
      <div><dt>${t('moreTotal')}</dt><dd data-more="total">${q ? `${count(q.coins + q.bonusCoins, ctx.lang)} ${coinsWord}` : '—'}</dd></div>
      <div><dt>${t('payWith')}</dt><dd>${ctx.s.texts.providerName || t('payDefault')}</dd></div>
      <div class="line-total"><dt>${t('morePay')}</dt><dd data-more="price">${q ? money(q.priceKurus, c.currency, ctx.lang) : '—'}</dd></div>
    </dl>
    ${payNote ? html`<p class="small muted">${payNote}</p>` : ''}
    ${ctx.store.open ? '' : html`<p class="notice" role="status">${closedText(ctx)}</p>`}
    ${needsBirth ? html`<p class="notice" role="status">${t('needBirth')}</p>` : ''}
    ${
      canBuy
        ? html`<form class="buy" novalidate data-package="custom" data-price="" data-currency="${c.currency}" data-coins="" data-bonus="0" data-valid="0" data-no="${ctx.account.publicNo}" data-terms="${ctx.s.legal.version}">
      <label class="check"><input type="checkbox" name="terms" required><span>${consentText(ctx)}</span></label>
      <label class="check"><input type="checkbox" name="instant" required><span>${t('consentInstant')}</span></label>
      <p class="form-error" role="alert" hidden></p>
      <button class="btn btn-gold btn-wide" type="submit">${t('goPay')}<span class="btn-sum"></span></button>
      <p class="fine">${t('nextIsProvider')}</p>
    </form>`
        : ctx.u
          ? ''
          : html`<a class="btn btn-gold btn-wide" href="${ctx.root}/login?next=${encodeURIComponent(`${ctx.root}/custom`)}">${t('signIn')}</a>`
    }
    <noscript><p class="notice">${t('noJs')}</p></noscript>
  </section>
</div>`;
  return layout(ctx, {
    title: `${t('moreTitle')} | SimilarClub Coins Bank`,
    description: `${t('moreLead')} ${rate}.`,
    page: 'custom',
    body,
    og: { title: `${t('moreTitle')} | SimilarClub Coins Bank`, description: t('moreLead'), path: '/custom', image: ogImageOf(c.minCoins) },
    data: { custom: c },
  });
}

async function packagePage(ctx, code) {
  const t = (k, v) => word(ctx.lang, k, v);
  const row = /^[a-z0-9-]{1,32}$/.test(code) ? (await db.query('SELECT * FROM store_packages WHERE code = $1 AND retired_at IS NULL', [code])).rows[0] : null;
  if (!row || !row.active || Number(row.price_kurus) > ctx.s.limits.orderMaxKurus) return notFoundPage(ctx, t('packGone'));
  const p = packageView(row, ctx.lang);
  const priceText = money(p.priceKurus, p.currency, ctx.lang);
  const coinsText = count(p.coins, ctx.lang);
  const link = ctx.home ? `${ctx.home}/package/${p.code}` : '';
  const needsBirth = ctx.u && ctx.s.requireBirthDate && !ctx.u.birth_date;
  const canBuy = ctx.store.open && ctx.u && !needsBirth;
  const consent = consentText(ctx);
  const payNote = ctx.s.texts[ctx.lang === 'en' ? 'paymentNoteEn' : 'paymentNoteTr'];
  const bankNote = ctx.s.texts[ctx.lang === 'en' ? 'bankNoteEn' : 'bankNoteTr'];
  const body = html`<div class="wrap narrow">
  <a class="back" href="${ctx.root}">${t('allPacks')}</a>
  <section class="pk-hero">
    <img class="pk-art" src="${asset(ctx, `img/pack-${tierOf(p.coins)}.webp`)}" alt="" width="144" height="144">
    <div class="pk-text">
      <h1 class="pk-amount"><span class="foil">${coinsText}</span> <span class="pk-unit">${t('coins')}</span></h1>
      ${p.bonusCoins ? html`<p class="pk-gift">${giftChip(ctx, p.bonusCoins, 'giftCoins')}</p><p class="pk-total">${withCount(ctx, 'packTotalLead', p.coins + p.bonusCoins)}</p>` : ''}
      ${p.title ? html`<p class="pk-title">${p.title}</p>` : ''}
      <p class="pk-price">${priceText}</p>
    </div>
  </section>
  <section class="panel summary" aria-labelledby="sum-title">
    <h2 id="sum-title" class="panel-title">${t('summary')}</h2>
    ${ctx.u ? html`<div class="sum-acct"><p class="sum-label">${t('account')}</p>${accountCard(ctx, ctx.account)}</div>` : html`<p class="muted">${t('signInToBuy')}</p>`}
    <dl class="lines">
      ${coinLines(ctx, p.coins, p.bonusCoins, { totalLabel: 'moreTotal' })}
      <div><dt>${t('payWith')}</dt><dd>${ctx.s.texts.providerName || t('payDefault')}</dd></div>
      <div class="line-total"><dt>${t('morePay')}</dt><dd>${priceText}</dd></div>
    </dl>
    ${payNote ? html`<p class="small muted">${payNote}</p>` : ''}
    ${bankNote ? html`<p class="small muted">${bankNote}</p>` : ''}
    ${ctx.store.open ? '' : html`<p class="notice" role="status">${closedText(ctx)}</p>`}
    ${needsBirth ? html`<p class="notice" role="status">${t('needBirth')}</p>` : ''}
    ${
      canBuy
        ? html`<form class="buy" novalidate data-package="${p.code}" data-price="${p.priceKurus}" data-currency="${p.currency}" data-coins="${p.coins}" data-bonus="${p.bonusCoins}" data-no="${ctx.account.publicNo}" data-terms="${ctx.s.legal.version}">
      <label class="check"><input type="checkbox" name="terms" required><span>${consent}</span></label>
      <label class="check"><input type="checkbox" name="instant" required><span>${t('consentInstant')}</span></label>
      <p class="form-error" role="alert" hidden></p>
      <button class="btn btn-gold btn-wide" type="submit">${t('goPay')}<span class="btn-sum">${priceText}</span></button>
      <p class="fine">${t('nextIsProvider')}</p>
      <noscript><p class="notice">${t('noJs')}</p></noscript>
    </form>`
        : ctx.u
          ? ''
          : html`<a class="btn btn-gold btn-wide" href="${ctx.root}/login?next=${encodeURIComponent(`${ctx.root}/package/${p.code}`)}">${t('signIn')}</a>`
    }
  </section>
  ${
    ctx.s.whatsapp.links && link
      ? html`<p class="share"><a class="linkish" href="https://wa.me/?text=${encodeURIComponent(word(ctx.lang, 'shareText', { coins: coinsText, url: link }))}" rel="noopener" target="_blank">${t('share')}</a>${ctx.s.whatsapp.number ? html` <a class="linkish" href="https://wa.me/${ctx.s.whatsapp.number.replace(/\D/g, '')}" rel="noopener" target="_blank">${t('contact')}</a>` : ''}</p>`
      : ''
  }
</div>`;
  const title = `${coinsText} ${t('coins')} | SimilarClub Coins Bank`;
  return layout(ctx, {
    title,
    description: `${priceText}. ${t('description')}`,
    page: 'package',
    body,
    og: { title: `${coinsText} ${t('coins')}${p.bonusCoins ? ` ${t('gift', { n: count(p.bonusCoins, ctx.lang) })}` : ''}, ${priceText}`, description: t('description'), path: `/package/${p.code}`, image: ogImageOf(p.coins) },
  });
}

function loginPage(ctx, next) {
  const t = (k, v) => word(ctx.lang, k, v);
  const body = ctx.u
    ? html`<div class="wrap narrow"><section class="panel"><h1 class="page-title">${t('alreadyIn')}</h1>${accountCard(ctx, ctx.account)}<a class="btn btn-gold" href="${next}">${t('continue')}</a></section></div>`
    : html`<div class="wrap narrow">
  <h1 class="page-title">${t('loginTitle')}</h1>
  <p class="lead">${t('loginLead')}</p>
  <noscript><p class="notice">${t('noJs')}</p></noscript>
  <section class="panel login" data-next="${next}">
    <form class="login-start" novalidate>
      <label class="field"><span class="field-label">${t('idLabel')}</span>
        <input name="publicNo" inputmode="numeric" autocomplete="off" autocapitalize="off" spellcheck="false" maxlength="20" required aria-describedby="id-hint">
      </label>
      <p class="field-hint" id="id-hint">${t('idHint')}</p>
      <p class="form-error" role="alert" hidden></p>
      <button class="btn btn-gold btn-wide" type="submit">${t('sendCode')}</button>
    </form>
    <form class="login-verify" novalidate hidden>
      <p class="sum-label">${t('isThisYou')}</p>
      <div class="acct acct-preview"><span class="ava ava-ini" aria-hidden="true"></span><div class="acct-text"><p class="acct-name"></p><p class="acct-id"></p></div></div>
      <label class="field"><span class="field-label">${t('codeLabel')}</span>
        <input name="code" inputmode="numeric" autocomplete="one-time-code" pattern="[0-9]*" maxlength="6" required aria-describedby="code-hint">
      </label>
      <p class="field-hint" id="code-hint">${t('codeHint')}</p>
      <p class="form-ok" role="status" hidden></p>
      <p class="form-error" role="alert" hidden></p>
      <button class="btn btn-gold btn-wide" type="submit">${t('verify')}</button>
      <p class="login-more"><button class="linkish" type="button" data-act="other-id">${t('otherId')}</button> <button class="linkish" type="button" data-act="resend">${t('resend')}</button></p>
    </form>
  </section>
</div>`;
  return layout(ctx, { title: `${t('loginTitle')} | SimilarClub Coins Bank`, description: t('loginLead'), page: 'login', body, noindex: true });
}

const STATUS_ICON = { credited: 'ok', refunded: 'back', chargeback: 'back', failed: 'bad', expired: 'bad', held: 'wait', pending: 'wait', created: 'wait' };

function statusPill(ctx, o) {
  const label = { credited: ctx.lang === 'en' ? 'Added' : 'Yüklendi', pending: ctx.lang === 'en' ? 'Waiting' : 'Bekliyor', created: ctx.lang === 'en' ? 'Waiting' : 'Bekliyor', held: ctx.lang === 'en' ? 'Being checked' : 'Kontrolde', failed: ctx.lang === 'en' ? 'Failed' : 'Başarısız', expired: ctx.lang === 'en' ? 'Expired' : 'Süresi doldu', refunded: ctx.lang === 'en' ? 'Refunded' : 'İade edildi', chargeback: ctx.lang === 'en' ? 'Disputed' : 'İtiraz edildi' }[o.status];
  return html`<span class="pill pill-${STATUS_ICON[o.status] ?? 'wait'}">${label ?? o.status}</span>`;
}

function orderPage(ctx, o) {
  const t = (k, v) => word(ctx.lang, k, v);
  const total = o.coins + o.bonusCoins;
  const st = o.status;
  const lead = { pending: 'st_pendingLead', created: 'st_pendingLead', credited: 'st_creditedLead', held: 'st_heldLead', failed: 'st_failedLead', expired: 'st_expiredLead', refunded: 'st_refundedLead', chargeback: 'st_chargebackLead' }[st];
  const waiting = st === 'pending' || st === 'created';
  const body = html`<div class="wrap narrow">
  <a class="back" href="${ctx.root}/history">${t('myOrders')}</a>
  <section class="panel state state-${STATUS_ICON[st] ?? 'wait'}" aria-live="polite">
    <span class="state-mark" aria-hidden="true"></span>
    <h1 class="state-title">${t(`st_${st}`, { coins: count(total, ctx.lang) })}</h1>
    <p class="muted">${lead ? t(lead) : ''}</p>
    ${waiting && o.checkoutUrl ? html`<a class="btn btn-ghost" href="${o.checkoutUrl}" rel="noreferrer">${t('backToPay')}</a>` : ''}
    ${st === 'credited' || st === 'refunded' || st === 'chargeback' ? html`<a class="btn btn-gold" href="${ctx.root}/receipt/${o.no}">${t('openReceipt')}</a>` : ''}
    ${st === 'failed' || st === 'expired' ? html`<a class="btn btn-gold" href="${o.package === 'custom' ? `${ctx.root}/custom` : `${ctx.root}/package/${o.package}`}">${t('tryAgain')}</a>` : ''}
  </section>
  <dl class="lines panel">
    <div><dt>${t('orderNo')}</dt><dd class="num">${o.no}</dd></div>
    ${coinLines(ctx, o.coins, o.bonusCoins, { packLabel: o.package === 'custom' ? 'moreCoins' : 'pack' })}
    <div><dt>${t('amount')}</dt><dd>${money(o.priceKurus, o.currency, ctx.lang)}</dd></div>
    ${o.refundKurus ? html`<div><dt>${t('refunded')}</dt><dd>${money(o.refundKurus, o.currency, ctx.lang)}</dd></div>` : ''}
    <div><dt>${t('date')}</dt><dd>${dateText(o.createdAt, ctx.lang)}</dd></div>
    <div><dt>${t('account')}</dt><dd>${ctx.account.name} (${t('id')} ${groupId(ctx.account.publicNo)})</dd></div>
    ${o.paymentId ? html`<div><dt>${t('txNo')}</dt><dd class="num">${o.paymentId}</dd></div>` : ''}
  </dl>
</div>`;
  return layout(ctx, { title: `${t('orderTitle', { no: o.no })} | SimilarClub Coins Bank`, description: t('description'), page: 'order', body, noindex: true, data: { order: { no: o.no, status: st } } });
}

async function historyPage(ctx, before) {
  const t = (k, v) => word(ctx.lang, k, v);
  const b = before && /^\d{1,18}$/.test(before) ? before : null;
  const r = await db.query(
    `SELECT * FROM store_orders WHERE user_id = $1 AND ($2::bigint IS NULL OR id < $2) AND NOT (status = 'failed' AND fail_reason = 'checkout_failed')
      ORDER BY id DESC LIMIT 21`,
    [ctx.u.id, b],
  );
  const rows = r.rows.slice(0, 20);
  const next = r.rows.length > 20 ? String(rows.at(-1).id) : null;
  const body = html`<div class="wrap narrow">
  <h1 class="page-title">${t('historyTitle')}</h1>
  <section class="panel">${accountCard(ctx, ctx.account)}</section>
  ${
    rows.length
      ? html`<ul class="orders">${rows.map((x) => {
          const o = orderView(x);
          return html`<li><a class="order-row" href="${ctx.root}/order/${o.no}">
          <span class="order-main"><span class="order-coins"><span class="foil">${count(o.coins + o.bonusCoins, ctx.lang)}</span> ${t('coins')}</span>${o.bonusCoins ? html`<span class="order-gift">${t('gift', { n: count(o.bonusCoins, ctx.lang) })}</span>` : ''}<span class="order-meta">${dateText(o.createdAt, ctx.lang)}</span><span class="order-meta">${o.no}</span></span>
          <span class="order-side"><span class="order-price">${money(o.priceKurus, o.currency, ctx.lang)}</span>${statusPill(ctx, o)}</span>
        </a></li>`;
        })}</ul>${next ? html`<p class="more"><a class="btn btn-ghost" href="${ctx.root}/history?before=${next}">${t('older')}</a></p>` : ''}`
      : html`<div class="empty"><p>${t('historyEmpty')}</p><a class="btn btn-gold" href="${ctx.root}">${t('historyEmptyCta')}</a></div>`
  }
</div>`;
  return layout(ctx, { title: `${t('historyTitle')} | SimilarClub Coins Bank`, description: t('description'), page: 'history', body, noindex: true });
}

async function receiptPage(ctx, x) {
  const t = (k, v) => word(ctx.lang, k, v);
  const o = orderView(x);
  const ledger = (await db.query("SELECT id, created_at FROM ledger WHERE user_id = $1 AND currency = 'coin' AND ref = $2", [x.user_id, `web:${x.id}`])).rows[0];
  const co = ctx.s.company;
  const body = html`<div class="wrap narrow">
  <a class="back" href="${ctx.root}/order/${o.no}">${t('orderTitle', { no: o.no })}</a>
  <article class="slip" aria-labelledby="slip-title">
    <header class="slip-head">
      <img src="${asset(ctx, 'img/logo.webp')}" alt="" width="40" height="40">
      <div><h1 id="slip-title">${t('receiptOf')}</h1><p>SimilarClub Coins Bank</p></div>
    </header>
    <p class="slip-amount"><span>${count(o.coins + o.bonusCoins, ctx.lang)} ${t('coins')}</span><span>${money(o.priceKurus, o.currency, ctx.lang)}</span></p>
    <dl class="slip-lines">
      <div><dt>${t('status')}</dt><dd>${statusPill(ctx, o)}</dd></div>
      <div><dt>${t('orderNo')}</dt><dd>${o.no}</dd></div>
      ${o.paymentId ? html`<div><dt>${t('txNo')}</dt><dd>${o.paymentId}</dd></div>` : ''}
      ${ledger ? html`<div><dt>${t('ledger')}</dt><dd>${String(ledger.id)}</dd></div>` : ''}
      <div><dt>${t('date')}</dt><dd>${dateText(o.creditedAt ?? o.createdAt, ctx.lang)}</dd></div>
      <div><dt>${t('account')}</dt><dd>${ctx.account.name}, ${t('id')} ${groupId(ctx.account.publicNo)}</dd></div>
      ${coinLines(ctx, o.coins, o.bonusCoins, { packLabel: o.package === 'custom' ? 'moreCoins' : 'pack' })}
      <div><dt>${t('payWith')}</dt><dd>${ctx.s.texts.providerName || o.provider}${o.sandbox && !/test/i.test(ctx.s.texts.providerName || o.provider) ? ' (test)' : ''}</dd></div>
      ${o.refundKurus ? html`<div><dt>${t('refunded')}</dt><dd>${money(o.refundKurus, o.currency, ctx.lang)}</dd></div>` : ''}
      <div><dt>${t('seller')}</dt><dd>${co.name || 'SimilarClub'}${co.address ? html`<br>${co.address}` : ''}${co.taxNo ? html`<br>${co.taxOffice} ${co.taxNo}` : ''}${co.mersis ? html`<br>MERSİS ${co.mersis}` : ''}</dd></div>
    </dl>
    <p class="slip-note">${t('receiptNote')}</p>
  </article>
  <p class="more"><button class="btn btn-ghost" type="button" data-act="print">${t('print')}</button></p>
</div>`;
  return layout(ctx, { title: `${t('receiptTitle')} ${o.no} | SimilarClub Coins Bank`, description: t('description'), page: 'receipt', body, noindex: true });
}

function legalView(ctx, key) {
  const t = (k, v) => word(ctx.lang, k, v);
  const doc = legalPage(key, ctx.lang, { company: ctx.s.company, minAge: ctx.s.minAge, version: ctx.s.legal.version, store: ctx.home });
  if (!doc) return notFoundPage(ctx);
  const body = html`<div class="wrap narrow">
  <a class="back" href="${ctx.root}">${t('backToStore')}</a>
  <article class="legal">
    <h1 class="page-title">${doc.title}</h1>
    <p class="muted small">${t('legalVersion', { v: ctx.s.legal.version })}</p>
    ${doc.sections.map((s) => html`<section><h2>${s.h}</h2>${s.p.map((p) => html`<p>${p}</p>`)}</section>`)}
  </article>
</div>`;
  return layout(ctx, { title: `${doc.title} | SimilarClub Coins Bank`, description: doc.title, page: 'legal', body });
}

async function mockPage(ctx, id) {
  const t = (k, v) => word(ctx.lang, k, v);
  const mock = PROVIDERS.get('mock');
  const o = mock ? (await db.query("SELECT * FROM store_orders WHERE provider = 'mock' AND provider_ref = $1 AND user_id = $2", [id, ctx.u.id])).rows[0] : null;
  if (!o) return notFoundPage(ctx);
  const p = await mock.payment(id);
  const v = orderView(o);
  const open = p && p.status === 'pending' && o.status === 'pending';
  const body = html`<div class="wrap narrow">
  <section class="panel mock" data-id="${id}" data-return="${ctx.root}/order/${v.no}">
    <p class="mock-flag">${t('mockTitle')}</p>
    <h1 class="page-title">${money(v.priceKurus, v.currency, ctx.lang)}</h1>
    <p class="muted">${t('mockLead')}</p>
    <dl class="lines"><div><dt>${t('orderNo')}</dt><dd>${v.no}</dd></div><div><dt>${t('pack')}</dt><dd>${count(v.coins, ctx.lang)} ${t('coins')}</dd></div></dl>
    ${
      open
        ? html`<div class="mock-actions">
      <button class="btn btn-gold btn-wide" type="button" data-outcome="paid">${t('mockPaid')}</button>
      <button class="btn btn-ghost btn-wide" type="button" data-outcome="failed">${t('mockFailed')}</button>
      <button class="btn btn-ghost btn-wide" type="button" data-outcome="pending">${t('mockPending')}</button>
    </div>
    <details class="mock-more"><summary>${t('mockMore')}</summary>
      <label class="field"><span class="field-label">${t('mockWebhook')}</span><select name="webhook"><option value="now">${t('mockNow')}</option><option value="late">${t('mockLate')}</option><option value="none">${t('mockNone')}</option></select></label>
      <label class="field"><span class="field-label">${t('mockCopies')}</span><select name="copies"><option>1</option><option>2</option><option>5</option><option>100</option></select></label>
      <label class="field"><span class="field-label">${t('mockCountry')}</span><select name="country"><option value="TR">TR</option><option value="DE">DE</option><option value="US">US</option></select></label>
      <label class="check"><input type="checkbox" name="short"><span>${t('mockShort')}</span></label>
    </details>
    <p class="form-error" role="alert" hidden></p>`
        : html`<p class="notice">${t('mockDone')}</p><a class="btn btn-gold" href="${ctx.root}/order/${v.no}">${t('mockBack')}</a>`
    }
  </section>
</div>`;
  return layout(ctx, { title: `${t('mockTitle')} | SimilarClub Coins Bank`, description: t('mockLead'), page: 'mock', body, noindex: true, data: { priceKurus: v.priceKurus } });
}

function notFoundPage(ctx, lead = null) {
  const t = (k, v) => word(ctx.lang, k, v);
  const body = html`<div class="wrap narrow"><section class="panel"><h1 class="page-title">${t('notFound')}</h1><p class="muted">${lead ?? t('notFoundLead')}</p><a class="btn btn-gold" href="${ctx.root}">${t('backToStore')}</a></section></div>`;
  return Object.assign(layout(ctx, { title: `${t('notFound')} | SimilarClub Coins Bank`, description: t('notFoundLead'), page: 'missing', body, noindex: true }), { status: 404 });
}

// --- Files under <root>/assets and <root>/og -------------------------------------------------------------------
function sendFile(req, res, rel, url) {
  const f = FILES.get(rel);
  if (!f) {
    res.writeHead(404, { 'Content-Type': 'text/plain; charset=utf-8', 'X-Content-Type-Options': 'nosniff' }).end('Bulunamadı');
    return;
  }
  const forever = url.searchParams.get('v') === f.v;
  const etag = `"${f.v}"`;
  const h = {
    'Content-Type': f.type,
    'Cache-Control': forever ? 'public, max-age=31536000, immutable' : 'public, max-age=3600',
    ETag: etag,
    'X-Content-Type-Options': 'nosniff',
    'Cross-Origin-Resource-Policy': rel.startsWith('og/') ? 'cross-origin' : 'same-origin',
  };
  if (req.headers['if-none-match'] === etag) {
    res.writeHead(304, h).end();
    return;
  }
  res.writeHead(200, { ...h, 'Content-Length': f.body.length });
  res.end(req.method === 'HEAD' ? undefined : f.body);
}

// --- The router -----------------------------------------------------------------------------------------------
/** GET or HEAD of an address under a store root, /store or /magaza (index.mjs, web-store.mjs storeRootOf). */
export async function sendStorePage(req, res, url) {
  const root = storeRootOf(url.pathname);
  // The page's own part of the address: '' for the home page, else /package/…, /login and so on.
  const p = url.pathname.slice(root.length).replace(/^\/$/, '');
  // The store's old address (/store) once it has a public one with its own path (/magaza): its pages open there.
  // 302, not 301: a browser keeps no memory of it, so taking STORE_PUBLIC_URL away brings the old address back at once.
  const moved = storeMovedTo(req, url);
  if (moved) return void res.writeHead(302, { Location: moved, 'Cache-Control': 'no-store', 'Content-Length': 0 }).end();
  if (p.startsWith('/assets/')) return sendFile(req, res, p.slice('/assets/'.length), url);
  // The app's one-time link (web-store-app.mjs): signs in and goes on to the store's home under the same root.
  if (p === '/app') return openFromApp(req, res, url, root);
  if (p.startsWith('/og/')) {
    const name = p.slice('/og/'.length);
    return sendFile(req, res, /^tier-\d\.jpg$/.test(name) ? `og/${name}` : 'og/tier-0.jpg', url);
  }

  const { s } = await storeSettings();
  const { lang, set } = langOf(req, url);
  const u = await storeUserOrNull(req);
  const ctx = {
    lang,
    setLang: set,
    secure: storeBase(req).startsWith('https://'),
    s,
    store: storePublic(s, req),
    u,
    account: u ? accountView(u) : null,
    // Where this page's links go (the root it was asked at), and the store's public home for links that leave it.
    root,
    home: storeHome(req),
    path: url.pathname,
    testServer: PLAY_MONEY,
  };
  const reply = (page) => send(req, res, ctx, page.status ?? 200, page);
  const mustSignIn = () => redirect(res, ctx, `${root}/login?next=${encodeURIComponent(url.pathname)}`);

  if (p === '') return reply(await homePage(ctx));
  let m = /^\/package\/([^/]+)$/.exec(p);
  if (m) return reply(await packagePage(ctx, decodeURIComponent(m[1]).toLowerCase()));
  if (p === '/custom') return reply(customPage(ctx, url.searchParams.get('coins')));
  if (p === '/login') return reply(loginPage(ctx, nextOf(url.searchParams.get('next'), root)));
  m = /^\/legal\/([a-z-]+)$/.exec(p);
  if (m) return reply(legalView(ctx, m[1]));

  if (p === '/history') return u ? reply(await historyPage(ctx, url.searchParams.get('before'))) : mustSignIn();
  m = /^\/(order|receipt)\/([^/]+)$/.exec(p);
  if (m) {
    if (!u) return mustSignIn();
    if (!ORDER_NO.test(m[2])) return reply(notFoundPage(ctx));
    let o = (await db.query('SELECT * FROM store_orders WHERE order_no = $1 AND user_id = $2', [m[2], u.id])).rows[0];
    if (!o) return reply(notFoundPage(ctx));
    if (m[1] === 'receipt') return ['credited', 'refunded', 'chargeback'].includes(o.status) ? reply(await receiptPage(ctx, o)) : redirect(res, ctx, `${root}/order/${o.order_no}`);
    // Back from the payment page: the provider is asked, server to server (the arrival itself proves nothing).
    if ((o.status === 'pending' || o.status === 'created') && o.provider_ref && (!o.checked_at || Date.now() - new Date(o.checked_at).getTime() > 5_000) && allow(`store-check:${u.id}`, 30)) {
      await checkOrder(o, 'verify');
      o = (await db.query('SELECT * FROM store_orders WHERE id = $1', [o.id])).rows[0];
    }
    return reply(orderPage(ctx, orderView(o)));
  }
  m = /^\/mock-checkout\/([A-Za-z0-9_-]{1,80})$/.exec(p);
  if (m && PROVIDERS.has('mock')) return u ? reply(await mockPage(ctx, m[1])) : mustSignIn();
  return reply(notFoundPage(ctx));
}

/** For tests: the ids of the files this server serves. */
export const storeFiles = () => [...FILES.keys()];
