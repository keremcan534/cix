// Live mode (lib/live): Coins Bank on the server (server/api/jeton.mjs) for /coins-bank. Everyone sees the banks
// (blocks either way left out) and their own transfers; a Coins Bank account also sees its stock by source
// (wallet.mjs GET /api/wallet/coins) and the people who wrote to it lately (its buyers reach it by message). Read
// again each time the screen comes to the front. A sale answers with the new balance, which reaches the wallet like
// every live call. Without a server address none of this runs.
import * as api from '@/lib/api';
import { applyServerUser, once } from '@/lib/live';
import { focusStore } from '@/lib/live/focus-store';
import { sellToBank } from '@/lib/live/withdraw';

export type JetonStock = { coins: number; channels: { channel: string; label: string; remaining: number }[] };
/** `sales`: a bank's incoming diamond sales (null: not a bank, or a server from before they could be given back). */
export type JetonView = {
  banks: api.UserCard[];
  mine: boolean;
  transfers: api.JetonTransfer[];
  stock: JetonStock | null;
  buyers: api.JetonBuyer[];
  sales: api.DiamondSaleIn[] | null;
  returnDays: number;
};

const store = focusStore(async (): Promise<JetonView> => {
  const [b, transfers] = await Promise.all([api.jetonBanks(), api.jetonTransfers()]);
  const mine = !!b.mine;
  const [stock, buyers, sales] = mine ? await Promise.all([api.walletCoins(), api.jetonBuyers(), api.jetonDiamondSales().catch(() => null)]) : [null, [], null];
  return { banks: b.banks, mine, transfers, stock: stock && { coins: stock.coins, channels: stock.channels }, buyers, sales: sales?.sales ?? null, returnDays: sales?.returnDays ?? 7 };
});

/** The banks, my transfers and (a bank's) stock; null until read. */
export const useJeton = () => store.useData();
export const refreshJeton = store.refresh;
/** What is held now (null: never read, or the last read failed with nothing before it). */
export const jetonNow = store.current;

/** A Coins Bank sells `coins` from its stock to `to`, who paid outside the app (`paymentRef`: the receipt). */
export async function sellCoins(to: string, coins: number, paymentRef: string, note: string) {
  const r = await once(`jeton:${to}:${coins}:${paymentRef.trim()}`, (ref) => api.jetonTransfer(to, coins, paymentRef.trim(), note.trim(), ref));
  applyServerUser(r, 'Coins Bank satışı');
  void refreshJeton();
  return r.transfer;
}

/** A host sells unlocked diamonds to a Coins Bank (Para çek's way, lib/live/withdraw); the list is read again. */
export async function sellDiamonds(bank: string, diamonds: number) {
  const t = await sellToBank(bank, diamonds);
  void refreshJeton();
  return t;
}

/** A Coins Bank marks a diamond sale paid (it paid the seller outside the app): once; no İade et after. */
export async function markSalePaid(sale: number, note?: string) {
  const r = await api.jetonSalePaid(sale, note?.trim() || undefined);
  void refreshJeton();
  return r;
}

/** A Coins Bank gives a diamond sale back (it hasn't paid the seller): the diamonds leave it and reach the seller again. */
export async function returnDiamondSale(sale: number, reason: string) {
  const r = await api.jetonReturnSale(sale, reason.trim());
  void refreshJeton();
  return r;
}
