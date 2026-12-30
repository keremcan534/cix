// Jeton Yükle's "Kredi kartı" tab, the parts without a screen: the packs the server sells by card (the web store's own,
// server/api/web-store-app.mjs), the custom amount counted as the server counts it (web-store-rules.mjs customQuote: a
// different figure is refused as price_changed), which page of the payment window ends it, and what the person is told
// afterwards. Every price and gift comes from the server. Pure: tests/card-pay.test.ts.

/** What is bought: a pack of the shop, or an amount the person wrote (code 'custom'). */
export type CardPick = { code: string; coins: number; bonusCoins: number; priceKurus: number; currency: string };
/** A pack on the shelf. `popular`: people really buy it, by the server's count (server/api/pack-popular.mjs). */
export type CardPack = CardPick & { popular?: boolean };
export type CardCustom = { per1000Kurus: number; minCoins: number; maxCoins: number; bonusOverCoins: number; bonusPercent: number };
export type CardShop = { packs: CardPack[]; custom: CardCustom | null; legal: { version: string; termsUrl: string; saleUrl: string } };
export type CardOrder = { no: string; status: string; coins: number; bonusCoins: number };

const obj = (v: unknown) => (v && typeof v === 'object' ? v : {}) as Record<string, unknown>;
const whole = (v: unknown): v is number => Number.isSafeInteger(v) && (v as number) >= 0;
const text = (v: unknown): v is string => typeof v === 'string' && v !== '';

/** GET /api/wallet/card-store as the tab needs it; null when it is off or the answer isn't whole. */
export function cardShopOf(answer: unknown): CardShop | null {
  const a = obj(answer);
  const l = obj(a.legal);
  if (a.on !== true || !text(l.version) || !text(l.termsUrl) || !text(l.saleUrl)) return null;
  const packs = (Array.isArray(a.packages) ? a.packages : []).flatMap((x): CardPack[] => {
    const p = obj(x);
    return text(p.code) && whole(p.coins) && p.coins > 0 && whole(p.bonusCoins) && whole(p.priceKurus) && p.priceKurus > 0 && text(p.currency)
      ? [{ code: p.code, coins: p.coins, bonusCoins: p.bonusCoins, priceKurus: p.priceKurus, currency: p.currency, ...(p.popular === true ? { popular: true } : {}) }]
      : [];
  });
  if (!packs.length) return null;
  const c = obj(a.custom);
  const custom =
    whole(c.per1000Kurus) && c.per1000Kurus > 0 && whole(c.minCoins) && whole(c.maxCoins) && whole(c.bonusOverCoins) && typeof c.bonusPercent === 'number' && c.bonusPercent >= 0
      ? { per1000Kurus: c.per1000Kurus, minCoins: c.minCoins, maxCoins: c.maxCoins, bonusOverCoins: c.bonusOverCoins, bonusPercent: c.bonusPercent }
      : null;
  return { packs, custom, legal: { version: l.version, termsUrl: l.termsUrl, saleUrl: l.saleUrl } };
}

/** The one gift percentage every pack gives ("%5 hediye jeton"); null when they differ or give none. */
export function giftPctOfPacks(packs: { coins: number; bonusCoins: number }[]): number | null {
  const pct = new Set(packs.map((p) => Math.round((p.bonusCoins * 1000) / p.coins) / 10));
  const [one] = pct;
  return pct.size === 1 && one > 0 ? one : null;
}

/** An amount the person wrote, priced as the server will: up to the next kuruş, the gift rounded down. */
export function customPick(c: CardCustom, coins: number): { ok: true; pick: CardPick } | { ok: false; reason: string } {
  const n = (x: number) => x.toLocaleString('tr-TR');
  if (!(coins >= c.minCoins)) return { ok: false, reason: `En az ${n(c.minCoins)} jeton yazabilirsin.` };
  if (coins > c.maxCoins) return { ok: false, reason: `Tek seferde en çok ${n(c.maxCoins)} jeton alabilirsin.` };
  const bonusCoins = coins > c.bonusOverCoins ? Math.floor((coins * c.bonusPercent) / 100) : 0;
  return { ok: true, pick: { code: 'custom', coins, bonusCoins, priceKurus: Math.ceil((coins * c.per1000Kurus) / 1000), currency: 'TRY' } };
}

/** "253 TL", "632,50 TL": whole liras without kuruş. */
export function tl(kurus: number): string {
  const lira = Math.floor(kurus / 100).toLocaleString('tr-TR');
  const rest = kurus % 100;
  return `${lira}${rest ? `,${String(rest).padStart(2, '0')}` : ''} TL`;
}

/**
 * What the payment window does with an address: 'done' when it is the order's own page (the payment provider sends the
 * person there when it is over or given up; `returnPath` comes with the order), 'load' for https pages (the provider,
 * the bank's approval), 'block' for everything else: no other app or browser is opened from it.
 */
export function payNav(url: string, returnPath: string | null): 'load' | 'done' | 'block' {
  if (url === 'about:blank' || url === 'about:srcdoc') return 'load';
  const m = /^https:\/\/[^/?#]+([^?#]*)/i.exec(url);
  if (!m) return 'block';
  return returnPath && m[1].endsWith(returnPath) ? 'done' : 'load';
}

/** 'waiting': the server hasn't heard of the payment yet; 'closed': the person gave up, nothing to say. */
export type PayOutcome = { kind: 'done' | 'held' | 'waiting' | 'failed' | 'closed'; title?: string; body?: string };

/**
 * What to say after the window closes. `order`: as the server knows it now, null when it couldn't be asked.
 * `returned`: the provider brought the person back (else they closed the window themselves).
 */
export function payOutcome(order: CardOrder | null, returned: boolean): PayOutcome {
  if (order?.status === 'credited') return { kind: 'done', title: 'Jetonlar yüklendi', body: `${(order.coins + order.bonusCoins).toLocaleString('tr-TR')} jeton hesabına eklendi.` };
  if (order?.status === 'held') return { kind: 'held', title: 'Ödemen alındı', body: 'Ödemen kontrol ediliyor. Onaylanınca jetonların hesabına kendiliğinden eklenir.' };
  if (!returned) return { kind: 'closed' };
  if (!order || order.status === 'pending' || order.status === 'created') return { kind: 'waiting', title: 'Ödemen işleniyor', body: 'Ödemen tamamlandıysa jetonların birazdan hesabına kendiliğinden eklenir.' };
  return { kind: 'failed', title: 'Ödeme tamamlanmadı', body: 'Jeton yüklenmedi. Kartını kontrol edip tekrar deneyebilirsin.' };
}
