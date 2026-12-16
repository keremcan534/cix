// What a store refund tells the people it took coins from (owners, 17 Dec 2026: "uygulamada jetonun düşmesi biraz geç
// oldu"). refundPurchase (jeton.mjs) queues it for after its transaction commits: every account it took coins or
// diamonds from reads its balance again at once (live-line.mjs lineWallet), and each one it took coins from gets a
// SimilarClub Sistem message (Mesajlar › Similar Ekibi in older apps) with its own amount, once per refund (its ref
// is the purchase's, one per person: system-notices.mjs). The push rings with the phone's usual sound: the cash
// sound is only for coins coming in (topup, coins_bank; push.mjs). A failure is only recorded, never undoes the refund.
import { systemNotice } from './system-notices.mjs';

const fmt = (n) => Number(n).toLocaleString('tr-TR');

/** How the buyer's message names the payment the store gave back. */
const PAID_WITH = { web: 'Kart ödemen', android: 'Google Play ödemen', ios: 'App Store ödemen' };

/** The message one account gets: the buyer's names their payment, anyone else's the coins that reached them. */
export function refundNoticeText({ coins, buyer, platform, kind }) {
  const head = `İade: ${fmt(coins)} jeton hesabından geri alındı.`;
  const why = buyer
    ? `${PAID_WITH[platform] ?? 'Ödemen'} ${kind === 'chargeback' ? 'itiraz edildiği' : 'iade edildiği'} için satın aldığın jetonlardan harcanmamış olanlar geri alındı.`
    : 'Sana ulaşan jetonların geldiği bir satın alma iade edildiği için harcanmamış olanlar geri alındı.';
  return { title: '↩️ İade: jeton geri alındı', body: `${head}\n${why}` };
}

/**
 * The notices of one refund: `taken` maps each account to the coins taken from it. Resolves to how many were written
 * now (a second call writes none).
 */
export async function refundNotices({ purchase, buyer, platform, kind, taken }) {
  let sent = 0;
  for (const [user, coins] of taken) {
    if (!(coins > 0)) continue;
    const { title, body } = refundNoticeText({ coins, buyer: user === buyer, platform, kind });
    if (await systemNotice({ target: user, category: 'refund', ref: `refund:${purchase}`, title, body, data: { coins, purchase: Number(purchase) }, link: '/cuzdan' })) sent++;
  }
  return sent;
}
