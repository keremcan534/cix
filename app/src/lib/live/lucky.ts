// Şanslı hediyeler in live mode: the server (server/api/lucky.mjs) keeps the packages and odds, takes the price,
// gives each recipient their share (the panel's, 10 % by the owners' rule) as diamonds, draws and pays the rewards in
// coins. This phone reads the packages into lib/lucky (applyServerLucky; malformed ones left out, lib/lucky-art) and
// their own icons into lib/lucky-art, sends with the price and the settings' version the sheet showed (a moved one is
// refused with nothing moved, and the sheet reads the packages again), and shows what the server answered.
// Only while the server says Şanslı is on (GET /api/config `luckyGifts`, lib/remote-config); off, nothing is read.
import * as api from '@/lib/api';
import { noteMeasure } from '@/lib/google-measure-core';
import { raw } from '@/lib/i18n';
import { applyServerUser, liveMode, once, toLocal, toServer } from '@/lib/live';
import { addServerRecords, applyServerLucky, clearLucky, getLucky, luckyGift, setLuckyShare, type LuckyGift, type LuckyRecord } from '@/lib/lucky';
import { luckyShown, parseLuckyPackages, setLuckyIcons, type ServerLuckyPackage } from '@/lib/lucky-art';
import { useRemoteConfig } from '@/lib/remote-control';

const clock = (t: number) => `${new Date(t).toLocaleDateString('tr-TR')} ${new Date(t).toTimeString().slice(0, 8)}`;
const toGift = (g: ServerLuckyPackage): LuckyGift => ({ id: g.id, name: g.name, emoji: g.emoji, price: g.price, enabled: g.enabled, tiers: g.tiers });

/** One record per draw: draw k went to recipient to[floor(k / count)]. */
function records(s: api.ServerLuckySend, gifts: Map<string, ServerLuckyPackage>, ts = Date.parse(s.at)): LuckyRecord[] {
  const g = gifts.get(s.giftId);
  const draws = Array.isArray(s.draws) ? s.draws : [];
  // Once per send: a send can hold thousands of draws, and the date's words are slow to make.
  const at = clock(ts);
  return draws.map((mult, k) => ({
    txId: `${s.ref}-${k}`,
    at,
    ts,
    roomId: s.room ?? '',
    giftId: s.giftId,
    giftName: g?.name ?? 'Şanslı hediye',
    emoji: g?.emoji ?? '🍀',
    toId: toLocal(s.to[Math.floor(k / s.count)] ?? ''),
    price: s.price,
    mult,
    reward: s.price * mult,
    configVersion: s.configVersion,
  }));
}

let known = new Map<string, ServerLuckyPackage>();

/** Reads the packages from the server. Offline, or the server says it is off: nothing. My own sends in the answer
 *  aren't kept: no screen lists them (owners, 13 Dec 2026), and big ones held thousands of draws each. */
export async function refreshLucky() {
  if (!liveMode()) return;
  const r = await api.lucky();
  // Switched off on the server (or an answer without packages): nothing of it stays on this phone.
  if (r.active === false || !Array.isArray(r.gifts) || !r.gifts.length) {
    known = new Map();
    setLuckyIcons([]);
    clearLucky();
    return;
  }
  // The recipient's share the panel set.
  setLuckyShare(r.share);
  const gifts = parseLuckyPackages(r.gifts);
  known = new Map(gifts.map((g) => [g.id, g]));
  setLuckyIcons(gifts);
  applyServerLucky({
    version: r.version,
    gifts: gifts.map(toGift),
    announceFrom: r.announceFrom,
    open: Object.fromEntries(gifts.map((g) => [g.id, g.open])),
    allowed: r.allowed === true,
    // Below the Cömertlik level the panel set: the shelf says which level opens it (an older server sends none).
    needWealth: r.wealthOk === false && typeof r.minWealth === 'number' ? r.minWealth : null,
  });
}

/**
 * `count` of one package to each of `toIds` (this phone's ids). Throws the server's refusal (off, age, balance, closed
 * package, daily limit). The same send tried again after a lost answer is played once. `times`: combo taps carried by
 * this one request (count × times gifts to each).
 */
export async function liveLuckySend(giftId: string, toIds: string[], count: number, roomId: string, times = 1) {
  const to = toIds.map(toServer);
  if (to.some((x) => !x)) throw new Error('Bu kişiye Şanslı hediye gönderilemez.');
  const ids = to as string[];
  const g = known.get(giftId);
  // What the sheet showed: the package's price and the settings' version they came with (lib/lucky's copy).
  const shown = luckyShown(luckyGift(giftId), getLucky().config.version);
  const r = await once(`lucky:${giftId}:${ids.join(',')}:${count}x${times}:${roomId}`, (ref) => api.luckySend(giftId, ids, count, roomId, ref, shown, times));
  if (!r.replay) noteMeasure('gift_sent', 'paid');
  // Two rows, the price and the reward, so the whole price counts as spending (store SERVER_TAKES).
  const won = r.send.payout;
  const what = `${g?.name ?? giftId} ×${count * times * ids.length}`;
  if (won > 0) applyServerUser({ user: { ...r.user, coins: r.user.coins - won } }, raw(`Hediye gönderildi: ${what}`));
  applyServerUser(r, won > 0 ? `Kazanılan ödül: ${what}` : raw(`Hediye gönderildi: ${what}`));
  const list = records(r.send, known, Date.now());
  addServerRecords(list);
  return { records: list, replay: r.replay, send: r.send };
}

/** Whether this phone shows Şanslı at all: a live build whose server says it is on (absent: off). */
export function useLuckyOn() {
  const on = useRemoteConfig().luckyGifts;
  return liveMode() && on;
}
