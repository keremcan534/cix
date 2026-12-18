// Diamonds → coins (server stand-in).
//   - Çevir (everyone, Gelir screen): your own diamonds become coins at their official value, priced like the
//     best coin pack in the store, with no fee. Coins are rounded down, so a diamond never buys more than the
//     coins its cash value would buy (server/api/catalog.mjs exchangeCoins does the same sum).
// Coins Bank rules: the main Coins Bank account also trades with hosts and management.
//   - Exchange: it pays a host or agency the official value of their diamonds at once and receives coins worth
//     that value plus its fee (3 %) at its selling price. The rate is derived from value, never a fixed number,
//     so a diamond can't be sold for more than it is worth when the exchange rate or pack prices change.
//   - Wholesale: it buys coins from management at the wholesale price the panel sets (TL per 1.000 coins).
// Every other account is refused, whatever the client sends. Pure functions: the server and the tests run them.
//
// Every sum takes the rules as its last argument (RULES when left out). Çevir screens pass liveRules()
// (lib/live/catalog-live): the server's live rate (Canlı ayarlar exchange_usd_try), the same one the request
// sends back. The Coins Bank sums keep the compiled rate, as the server does for them.
import { RULES, type Rules } from '@/data/rules';

export type AccountKind = 'standard' | 'coins_bank_main';
export type Quote<T extends object> = ({ ok: true } & T) | { ok: false; reason: string };

/** What diamonds are paid in TL: 5.000 💎 = 1 USD at the payout rate (Ödeme kuru; e.g. 1.000.000 💎 = 200 USD = 9.800 TL). */
export const diamondValueTl = (diamonds: number, r: Rules = RULES) => (diamonds / r.diamondsPerUsd) * r.payoutUsdTry;
/** Coins per diamond for the Coins Bank: what it pays (at the payout rate) × its selling price × (1 + fee). */
export const exchangeRate = (r: Rules = RULES) => (1 / r.diamondsPerUsd) * r.payoutUsdTry * r.coinsBankRetailCoinsPerTl * (1 + r.coinsBankExchangeFee);

/** Coins per diamond for Çevir: value × the best pack's coins per TL (no fee). Pass liveRules() for the live rate. */
export const selfExchangeRate = (r: Rules = RULES) => (1 / r.diamondsPerUsd) * r.usdTry * r.coinsBankRetailCoinsPerTl;

/** Çevir: whole diamonds from your own balance, at least the rule's minimum; coins rounded down. */
export function exchangeOwnDiamonds(diamonds: number, balance: number, r: Rules = RULES): Quote<{ coins: number; valueTl: number }> {
  if (!Number.isInteger(diamonds) || diamonds <= 0) return { ok: false, reason: 'Geçerli bir elmas miktarı gir.' };
  if (diamonds < r.exchangeMinDiamonds) return { ok: false, reason: `En az ${r.exchangeMinDiamonds.toLocaleString('tr-TR')} elmas çevirebilirsin.` };
  if (diamonds > balance) return { ok: false, reason: 'Yetersiz elmas bakiyesi.' };
  return { ok: true, coins: Math.floor(diamonds * selfExchangeRate(r)), valueTl: (diamonds / r.diamondsPerUsd) * r.usdTry };
}

/**
 * Coins Bank exchange: the bank buys a host's diamonds at value and takes coins plus its fee. Only the main
 * Coins Bank account; whole diamonds and coins only (coins are rounded down, so the bank never gets more than
 * its fee).
 */
export function convertDiamonds(kind: AccountKind, diamonds: number, r: Rules = RULES): Quote<{ coins: number; paidTl: number; feeTl: number }> {
  if (kind !== 'coins_bank_main') return { ok: false, reason: 'Bu kur yalnızca ana Coins Bank hesabına açıktır. Kendi elmasını Gelir > Çevir ile jetona çevirebilirsin.' };
  if (!Number.isInteger(diamonds) || diamonds <= 0) return { ok: false, reason: 'Geçerli bir elmas miktarı gir.' };
  const coins = Math.floor(diamonds * exchangeRate(r));
  const paidTl = diamondValueTl(diamonds, r);
  return { ok: true, coins, paidTl, feeTl: coins / r.coinsBankRetailCoinsPerTl - paidTl };
}

/** Price the Coins Bank pays management for coins: the wholesale price (TL per 1.000 coins); `feeTl` is its margin at the coin value. */
export function wholesaleQuote(kind: AccountKind, coins: number, r: Rules = RULES): Quote<{ priceTl: number; retailTl: number; feeTl: number }> {
  if (kind !== 'coins_bank_main') return { ok: false, reason: 'Toptan jeton alımı yalnızca ana Coins Bank hesabına açıktır.' };
  if (!Number.isInteger(coins) || coins <= 0) return { ok: false, reason: 'Geçerli bir jeton miktarı gir.' };
  const retailTl = coins / r.coinsBankRetailCoinsPerTl;
  const priceTl = (coins * r.coinsBankWholesaleTlPer1000) / 1000;
  return { ok: true, priceTl, retailTl, feeTl: retailTl - priceTl };
}

// --- Coins Bank on the server (components/coins-bank-live.tsx) ---------------------------------------------
/** Most coins one sale may move (server/api/jeton.mjs TRANSFER_MAX). */
export const BANK_SALE_MAX = 100_000_000;
const tr = (n: number) => n.toLocaleString('tr-TR');

/**
 * A Coins Bank selling coins from its stock: whole coins, at most its stock, and the receipt of the payment it
 * took outside the app (the server keeps it with the transfer). Null when the server would take it.
 */
/** An 8-digit number as people read it: 1010 0042. */
export const spacedNo = (no: string | null | undefined) => (no && /^\d{8}$/.test(no) ? no.replace(/(\d{4})(?=\d)/g, '$1 ') : '');

/**
 * The bank's buyers filtered by what it typed: digits match a person's number (spaces ignored), anything else their
 * name (Turkish case). Empty: everyone, newest first as the server sends them.
 */
export function filterBuyers<T extends { name: string; publicNo?: string | null }>(list: readonly T[], query: string): T[] {
  const q = query.trim();
  if (!q) return [...list];
  const digits = q.replace(/[\s-]/g, '');
  if (/^\d+$/.test(digits)) return list.filter((b) => (b.publicNo ?? '').includes(digits));
  const n = q.toLocaleLowerCase('tr');
  return list.filter((b) => b.name.toLocaleLowerCase('tr').includes(n));
}

/** When someone last wrote, short: az önce, 5 dk önce, 3 sa önce, 2 gün önce; nothing when not known. */
export function wroteAgo(iso: string | null | undefined, now = Date.now()): string {
  const t = iso ? Date.parse(iso) : NaN;
  if (!Number.isFinite(t)) return '';
  const m = Math.max(0, Math.floor((now - t) / 60_000));
  if (m < 1) return 'az önce yazdı';
  if (m < 60) return `${m} dk önce yazdı`;
  if (m < 24 * 60) return `${Math.floor(m / 60)} sa önce yazdı`;
  return `${Math.floor(m / (24 * 60))} gün önce yazdı`;
}

export function bankSaleError({ to, coins, stock, paymentRef }: { to: string | null; coins: number; stock: number; paymentRef: string }): string | null {
  if (!to) return 'Jeton göndereceğin kişiyi seç.';
  if (!Number.isSafeInteger(coins) || coins <= 0) return 'Geçerli bir jeton miktarı gir.';
  if (coins > BANK_SALE_MAX) return `Tek aktarımda en çok ${tr(BANK_SALE_MAX)} jeton gönderilebilir.`;
  if (coins > stock) return `Stokta ${tr(stock)} jeton var.`;
  // The receipt number is optional (owners, 12 Dec 2026: "dekont numarasını zorunlu yapmayalım"); the server never asked for it.
  const ref = paymentRef.trim();
  if (ref.length > 100) return 'Dekont numarası en çok 100 karakter olabilir.';
  return null;
}

/** A Coins Bank sale's minimum: `diamonds` at least, `usd` of them in USD (0: none; Canlı ayarlar › sell_min_usd). */
export type SaleMin = { diamonds: number; usd: number };
/** "En az 10 USD (10.000 elmas)", or "En az 100 elmas" with no USD minimum. */
export const saleMinText = (m: SaleMin) => (m.usd > 0 ? `En az ${tr(m.usd)} USD (${tr(m.diamonds)} elmas)` : `En az ${tr(m.diamonds)} elmas`);
/** "En az 10 USD" for a button, or "En az 100 elmas". */
export const saleMinShort = (m: SaleMin) => (m.usd > 0 ? `En az ${tr(m.usd)} USD` : `En az ${tr(m.diamonds)} elmas`);

/**
 * A host selling unlocked diamonds to a Coins Bank: at least the sale minimum (`min`, the server's: lib/live/catalog-live
 * liveSellMin; owners, 18 Dec 2026: 10 USD), at most what is withdrawable.
 */
export function diamondSaleError(diamonds: number, withdrawable: number, r: Rules = RULES, min: SaleMin = { diamonds: r.exchangeMinDiamonds, usd: 0 }): string | null {
  if (!Number.isSafeInteger(diamonds) || diamonds <= 0) return 'Geçerli bir elmas miktarı gir.';
  if (diamonds < min.diamonds) return `${saleMinText(min)} bozdurabilirsin.`;
  if (diamonds > withdrawable) return 'Çekilebilir elmasın yetmiyor. Kilitli elmaslar süresi dolunca eklenir.';
  return null;
}

/** A transfer as the server lists it (GET /api/jeton/transfers). */
export type TransferLike = {
  kind: 'bank_sale' | 'diamond_sale' | 'diamond_sale_reverse' | 'wholesale' | 'wholesale_reverse' | 'admin_load' | 'admin_reverse';
  from: { id: string; name: string | null; publicNo?: string | null } | null;
  to: { id: string; name: string | null; publicNo?: string | null };
  coins: number;
  diamonds: number | null;
  valueTl: number | null;
  paymentRef: string | null;
  /** The row that gave it back (a diamond sale returned, Dec 2026), if any. */
  returnedBy?: number | null;
};

/** A person as a bank's lines name them: their name and, when known, the number on their profile. */
export function personLabel(p: { name: string | null; publicNo?: string | null } | null | undefined, fallback: string): string {
  const name = p?.name ?? fallback;
  return p?.publicNo ? `${name} (ID ${spacedNo(p.publicNo) || p.publicNo})` : name;
}

/** How a transfer reads for me (`me`: my server id): what it was, with whom, and what moved on my side. */
export function transferLine(t: TransferLike, me: string | null): { title: string; detail: string; amount: string; incoming: boolean } {
  const mine = (id: string | undefined) => !!me && id === me;
  const tl = (v: number | null) => (v === null ? '' : ` · ${v.toLocaleString('tr-TR', { minimumFractionDigits: 2, maximumFractionDigits: 2 })} TL`);
  const ref = t.paymentRef ? ` · Dekont ${t.paymentRef}` : '';
  if (t.kind === 'wholesale') return { title: 'Toptan jeton alımı', detail: `Yönetimden${ref}`, amount: `+${tr(t.coins)} jeton`, incoming: true };
  // A wrong wholesale taken back by management: its unsold part left the account (the bank is on both sides).
  if (t.kind === 'wholesale_reverse') return { title: 'Toptan alım geri alındı', detail: 'Yönetim', amount: `-${tr(t.coins)} jeton`, incoming: false };
  if (t.kind === 'diamond_sale') {
    // The host sold diamonds; the bank owes the host their value outside the app. Since 29 Nov 2026 the bank gets the
    // diamonds themselves (coins 0) and turns them into coins with Çevir; before, coins. Given back since: said so.
    const back = t.returnedBy ? ' · İade edildi' : '';
    if (mine(t.from?.id)) return { title: 'Elmas bozdurdun', detail: `${t.to.name ?? 'Coins Bank'}${tl(t.valueTl)}${back}`, amount: `-${tr(t.diamonds ?? 0)} elmas`, incoming: false };
    if (!t.coins) return { title: 'Elmas bozdurma', detail: `${personLabel(t.from, 'Yayıncı')}${tl(t.valueTl)}${back || ' · Gelir › Çevir ile jetona çevir'}`, amount: `+${tr(t.diamonds ?? 0)} elmas`, incoming: true };
    return { title: 'Elmas bozdurma', detail: `${personLabel(t.from, 'Yayıncı')} · ${tr(t.diamonds ?? 0)} elmas${tl(t.valueTl)}`, amount: `+${tr(t.coins)} jeton`, incoming: true };
  }
  // A diamond sale given back (Dec 2026): the bank → the seller, the same diamonds.
  if (t.kind === 'diamond_sale_reverse') {
    if (mine(t.from?.id)) return { title: 'Bozdurma iade edildi', detail: `${personLabel(t.to, 'Yayıncı')}${tl(t.valueTl)}`, amount: `-${tr(t.diamonds ?? 0)} elmas`, incoming: false };
    return { title: 'Bozdurma iadesi', detail: `${t.from?.name ?? 'Coins Bank'} elmaslarını geri yükledi`, amount: `+${tr(t.diamonds ?? 0)} elmas`, incoming: true };
  }
  if (mine(t.from?.id)) return { title: 'Jeton satışı', detail: `${t.to.name ?? 'Alıcı'}${ref}`, amount: `-${tr(t.coins)} jeton`, incoming: false };
  return { title: 'Coins Bank yüklemesi', detail: t.from?.name ?? 'Coins Bank', amount: `+${tr(t.coins)} jeton`, incoming: true };
}
