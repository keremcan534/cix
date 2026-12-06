// Ajans hak edişi → Coins Bank (owners, 6 Dec 2026; server agency.mjs POST /api/agency/payouts/bank): the agency's owner
// sends the payable diamonds to a Coins Bank (Jeton Noktası), which pays the agency in TL outside the app. The server's
// GET /api/agency/payouts says whether this person may (`bankSale`); an older server sends nothing, and then the button
// isn't shown. Pure: read by the Gelir card, the agency office and their tests.

export type BankSale = {
  /** The centre has it on (Ajans ayarları › payout_policy.bank_sale). */
  on: boolean;
  /** I am the agency's owner: only the owner sends (owners' choice). */
  owner: boolean;
  /** The least whole diamonds that go (a closed agency: 1). */
  min: number;
};

const num = (v: unknown) => (typeof v === 'number' && Number.isFinite(v) ? v : null);

/** The server's `bankSale`, or null when it is missing or malformed (an older server): no button then. */
export function bankSaleOf(raw: unknown): BankSale | null {
  if (!raw || typeof raw !== 'object') return null;
  const r = raw as Record<string, unknown>;
  const min = num(r.min);
  if (typeof r.on !== 'boolean' || typeof r.owner !== 'boolean' || min === null || min < 1) return null;
  return { on: r.on, owner: r.owner, min: Math.ceil(min) };
}

/** The whole diamonds that would go now: the payable balance without its fraction (the server keeps that for later). */
export const bankSaleDiamonds = (available: number) => (Number.isFinite(available) && available > 0 ? Math.floor(available) : 0);

/** Whether to show the button at all, and whether it can be pressed now. */
export function bankSaleState(sale: BankSale | null, available: number, openPayout: boolean): { show: boolean; ready: boolean; why: string | null } {
  if (!sale || !sale.on || !sale.owner) return { show: false, ready: false, why: null };
  const n = bankSaleDiamonds(available);
  if (openPayout) return { show: true, ready: false, why: 'Bekleyen ödeme talebin sonuçlanınca ya da iptal edilince aktarabilirsin.' };
  if (n < sale.min) return { show: true, ready: false, why: `En az ${sale.min.toLocaleString('tr-TR')} elmas aktarılabilir. Dönem kapanınca kazanç eklenir.` };
  return { show: true, ready: true, why: null };
}
