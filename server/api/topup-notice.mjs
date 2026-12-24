// The coin top-up notice (owners, 16 Dec 2026): whenever coins reach someone's account by a payment or a load, they get
// a SimilarClub Sistem message (Mesajlar › Similar Ekibi in older apps) with a push that rings with the cash sound
// (push.mjs COIN_SOUND; the app's "Jeton yükleme" channel, lib/push), and the open app plays the same sound
// (lib/coin-sound). Google Play and App Store purchases (purchases.mjs), the web store's card payments (web-store.mjs),
// a management load and a Coins Bank's stock (jeton.mjs) send this one; a Coins Bank's sale to a buyer has its own
// (category coins_bank, same sound). Once per top-up: its ref is the coins' own ledger ref, and a notice is written
// once per person and ref (system-notices.mjs), so a retried webhook or a replayed purchase never sends it twice.
// Written after the coins are committed, never before; a failure is only recorded.
import { systemNotice } from './system-notices.mjs';

const fmt = (n) => Number(n).toLocaleString('tr-TR');

/** What each way in says. */
const SOURCE = {
  google: (n) => `Google Play ile aldığın ${n} jeton hesabına yüklendi.`,
  apple: (n) => `App Store ile aldığın ${n} jeton hesabına yüklendi.`,
  web: (n) => `Kredi kartıyla aldığın ${n} jeton hesabına yüklendi.`,
  test: (n) => `${n} test jetonu hesabına yüklendi.`,
  admin: (n) => `SimilarClub yönetimi hesabına ${n} jeton yükledi.`,
  promo: (n) => `SimilarClub yönetimi hesabına ${n} tanıtım jetonu yükledi.`,
  stock: (n) => `Coins Bank stoğuna ${n} jeton eklendi.`,
};

/**
 * One top-up's notice. `coins`: what was bought or loaded; `gifts`: what came with it ("+1.000 ilk alım hediyesi"…);
 * `ref`: the top-up's ledger ref; `sandbox`: a test purchase (said so). Resolves true when written now.
 */
export function topupNotice({ target, ref, coins, source, gifts = [], sandbox = false, order = null }) {
  const n = fmt(coins);
  const lines = [(SOURCE[source] ?? SOURCE.admin)(n)];
  if (gifts.length) lines.push(`Hediye: ${gifts.join(', ')}.`);
  if (order) lines.push(`Sipariş: ${order}`);
  if (sandbox) lines.push('Bu bir test ödemesi: gerçek para alınmadı.');
  lines.push('İyi eğlenceler!');
  return systemNotice({
    target,
    category: 'topup',
    ref: `topup:${ref}`,
    title: '🪙 Hesabına jeton yüklendi',
    body: lines.join('\n'),
    data: { coins, source, ...(order && { order }), ...(sandbox && { sandbox: true }) },
    link: '/cuzdan',
  });
}
