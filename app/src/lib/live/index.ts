// Live mode ("canlı mod"): when the app has a server address (EXPO_PUBLIC_API_URL, e.g. the test APK), what
// has to be shared between phones runs on our server (server/api): the account and profile, coin and diamond
// balances, test top-ups, gifts, Gelir locks, Çevir, rooms, direct messages and follows. Everything else keeps
// the local prototype state. Without a server address none of this runs and the app is the offline demo.
//
// Ids: on this phone the signed-in person is always 'me' (data/mock ME); everyone else from the server keeps
// their server id (a uuid), which data/mock userById / roomById resolve through putServerUser / putServerRoom.
//
// Balances: the store keeps the last balance the server sent. A new one is applied as the change since then, so
// a purchase the store already took locally (and mirrored with api.spend) is not taken twice. Local-only
// credits (task rewards, game wins) are not on the server: the next app start shows the server's balance.
import { useIsFocused } from 'expo-router';
import { useEffect, useSyncExternalStore } from 'react';

import * as api from '@/lib/api';
import type { GiftBatch } from '@/lib/gift-batch';
import { noteMeasure } from '@/lib/google-measure-core';
import { raw } from '@/lib/i18n';
import { ROOM_THEMES, roomCoverUrl } from '@/data/catalog';
import { isServerId, putServerRoom, putServerUser, type Room, type User } from '@/data/mock';
import { serverNo } from '@/lib/public-no';
import { boosts, levelsOf, putBoost, putLevels } from '@/lib/live/levels';
import { distanceOf, putDistance } from '@/lib/live/distances';
import { giftById, liveRules, noteLiveRate, rateChangedMessage, refreshLiveCatalog } from '@/lib/live/catalog-live';
import { forgetRoomPasswords } from '@/lib/live/room-password';
import { forgetRoomFollows, putRoomFollow } from '@/lib/room-follow';
import { mayHaveLanded, replyOrder, unsureRefs } from '@/lib/live/requests';
import { offFeatureOf, offMessage } from '@/lib/remote-config';
import { keepRows, sameRoom, sameRow } from '@/lib/live/same-rows';
import { everyWhileActive } from '@/lib/live/while-active';
import { noteMarksRefused, setLooksSelf } from '@/lib/live/looks';
import { applyMarkNews } from '@/lib/mark-store';
import { movingFace } from '@/lib/rank-media';
import { parseMarkNews } from '@/lib/profile-marks';

export const liveMode = api.apiEnabled;
/**
 * The simulated calls and Hemen Tanış (a demo build: simulated peer, local per-minute charge). A live build has
 * its own, run by the server (liveCalls, lib/live/one-on-one).
 */
export const callsAvailable = () => !liveMode();
/** Real calls and Eşleşme: the server and the LiveKit address (the voice and video go through LiveKit). */
export const liveCalls = () => liveMode() && !!process.env.EXPO_PUBLIC_LIVEKIT_URL;
/** Calls and Hemen Tanış can be opened in this build (the demo's or the server's). */
export const oneOnOneOpen = () => callsAvailable() || liveCalls();

let myId: string | null = null;
/** My server id once signed in. */
export const myServerId = () => myId;
const accountListeners = new Set<() => void>();
/**
 * Called when this phone's server account changes: the first sign-in of a run, a sign-in as someone else, or a
 * sign-out (myServerId() is null then). lib/live/admin drops the role it read for the one before.
 */
export const onAccountChange = (l: () => void) => {
  accountListeners.add(l);
  return () => void accountListeners.delete(l);
};
const setMyId = (id: string | null) => {
  if (id === myId) return;
  myId = id;
  setLooksSelf(id);
  accountListeners.forEach((l) => l());
};
/** A server id as this phone names it: mine is 'me'. */
export const toLocal = (id: string) => (id === myId ? 'me' : id);
/** A local id as the server names it, or null for people who only exist in the demo (u1, gx-…). */
export const toServer = (id: string): string | null => (id === 'me' ? myId : isServerId(id) ? id : null);

// --- Wallet ----------------------------------------------------------------------------------------------
/**
 * `reason` names a change this phone asked for (for the wallet history); without it the change came from
 * elsewhere. `returned`: diamonds a rejected withdrawal gave back since the last balance (not a gift).
 */
type WalletHooks = { apply: (u: api.ServerUser, reason?: string, returned?: number) => void; locks: (e: api.ServerEarnings) => void };
let wallet: WalletHooks | null = null;
/** The store hands over how a server balance and the server's Gelir locks reach the screens. */
export const bindWallet = (h: WalletHooks) => void (wallet = h);
let lastDiamonds: number | null = null;
let returning = 0;
/** A rejected withdrawal (lib/live/withdraw) gave `n` diamonds back; the next balance carries them. */
export const expectReturn = (n: number) => void (returning += n);
const order = replyOrder();
/** `readAt`: a balance read's start number (order.begin); without it the reply is a money action's answer. */
const applied = <T extends { user: api.ServerUser }>(r: T, reason?: string, readAt?: number) => {
  setMyId(r.user.id);
  // A read that started before the last money answer holds an older balance: applying it would be a fake change.
  if (readAt !== undefined && order.stale(readAt)) return r;
  const returned = returning;
  returning = 0;
  wallet?.apply(r.user, reason, returned);
  // Diamonds moved (a gift came in, or Çevir): the Gelir locks changed with them.
  if (lastDiamonds !== null && r.user.diamonds !== lastDiamonds) void refreshEarnings().catch(() => {});
  lastDiamonds = r.user.diamonds;
  if (readAt === undefined) order.moneyApplied();
  return r;
};

/** A store purchase's server answer (lib/live/billing) reaches the wallet like every other live call. */
export const applyServerUser = (r: { user: api.ServerUser }, reason?: string) => void applied(r, reason);

export const TEST_PACKS = [1_000, 5_000, 10_000];
export const message = (e: unknown) => (e instanceof Error ? e.message : String(e));

/** Signs in with this device (the server account is created the first time) and reads the balance. */
export async function liveSignIn(name: string) {
  const at = order.begin();
  const u = await api.ensureSignedIn(name);
  applied({ user: u }, undefined, at);
  // A new sign-in answers without the Cömertlik points (only GET /api/me counts them): read them now, so the
  // games the server allows don't stay hidden until the next refresh.
  if (u.wealthXp === undefined) void refreshWallet().catch(() => {});
  return u;
}

/** After the profile screen: the profile on the server, so other phones see the same name, age and city. */
export async function saveProfile(me: User, birthDate?: string) {
  await liveSignIn(me.name);
  const user = await api.updateProfile({
    name: me.name,
    ...(me.gender && { gender: me.gender }),
    // The date picked on sign-up (YYYY-AA-GG): the server keeps it once, for the 18+ check and the age shown.
    ...(birthDate && { birthDate }),
    city: me.city,
    bio: me.bio.slice(0, 160),
    interests: (me.interests ?? []).slice(0, 5),
  });
  return user;
}

export async function refreshWallet() {
  const at = order.begin();
  applied({ user: await api.me() }, undefined, at);
}
const earningsReads = new Set<(e: api.ServerEarnings) => void>();
/**
 * Every read of my Gelir numbers here (a diamond moved, LiveSync's slower read, Çevir) also reaches the screens' own
 * copy (lib/live/earnings), so an open Gelir doesn't read them a second time. Only an answer for the account still
 * signed in.
 */
export const onEarningsRead = (l: (e: api.ServerEarnings) => void) => {
  earningsReads.add(l);
  return () => void earningsReads.delete(l);
};
export async function refreshEarnings() {
  const owner = myId;
  const e = await api.earnings();
  wallet?.locks(e);
  if (owner === myId) earningsReads.forEach((l) => l(e));
}

/**
 * Money requests carry a request id (ref) the server keeps once. When the answer never arrived (no network,
 * time-out) the server may still have done it, so trying the same thing again reuses that ref: the server
 * then answers "already done" instead of doing it twice. Any answer from the server starts a fresh ref, and so
 * does a try after a few minutes (lib/live/requests).
 */
const unsure = unsureRefs();
export async function once<T>(key: string, run: (ref: string) => Promise<T>): Promise<T> {
  const ref = unsure.get(key) ?? api.newRef();
  try {
    const r = await run(ref);
    unsure.delete(key);
    return r;
  } catch (e) {
    // 0: no answer; 502–504: the proxy lost the API's answer. Both may hide a request that went through. A feature
    // switched off (503 feature_off) is refused before the route checks the ref, so an earlier try of it may still have
    // gone through: its ref is kept as well.
    if (e instanceof api.ApiError && mayHaveLanded(e.status)) unsure.set(key, ref);
    else unsure.delete(key);
    throw e;
  }
}

/**
 * Özel albüm: opens `owner`'s album for the price the screen showed (server/api/private-album.mjs). The coins leave
 * my wallet here at once; the answer is their album, now open. A moved price is a 409 price_changed (nothing taken)
 * with the server's sentence and the price now (`data.price`); a short balance a 409 insufficient.
 */
export async function liveUnlockPrivateAlbum(owner: string, price: number) {
  return applied(await once(`album:${owner}:${price}`, (ref) => api.unlockPrivateAlbum(owner, price, ref)), 'Özel albüm');
}

/** Test top-up (no payment): the server credits one of the test packs, at most 50.000 coins a day. */
export async function liveTopup(coins: number) {
  if (!TEST_PACKS.includes(coins)) throw new Error('Test sürümünde 1.000, 5.000 ve 10.000 jetonluk paketler denenebilir.');
  applied(await once(`topup:${coins}`, (ref) => api.testTopup(coins, ref)), 'Jeton yükleme (test)');
}

/**
 * Gelir > Çevir on the server; returns the coins received. The rate the screen showed goes with it (liveRules,
 * lib/live/catalog-live), so the server never gives less than the screen said. When the server's rate is lower
 * now (409 rate_changed) nothing was taken: the new rate reaches the screens and the error says the new amount.
 */
export async function liveExchange(diamonds: number) {
  const { usdTry, coinValueTl, diamondsPerUsd } = liveRules();
  let r: { user: api.ServerUser; coins: number };
  try {
    r = applied(await once(`exchange:${diamonds}`, (ref) => api.exchange(diamonds, ref, usdTry, coinValueTl, diamondsPerUsd)), 'Elmas → jeton çevirme');
  } catch (e) {
    if (!(e instanceof api.ApiError && e.status === 409 && e.data.code === 'rate_changed')) throw e;
    noteLiveRate(e.data.usdTry, e.data.coinValueTl, e.data.diamondsPerUsd);
    void refreshLiveCatalog();
    throw new api.ApiError(409, rateChangedMessage(diamonds, e.data), e.data);
  }
  await refreshEarnings().catch(() => {});
  return r.coins;
}

/**
 * A gift to a real person, at the server's price. `room` = the LiveKit room it was sent in; `place` = where outside
 * one; `price` = the unit price the screen showed (the catalog's when not given). A gift whose price moved meanwhile
 * (409 price_changed) costs nothing: the catalog is read again and the error says the new price. `batch` = the send to
 * many people it is a piece of (lib/gift-batch).
 */
export async function liveGift(to: string, giftId: string, count: number, room?: string, place?: api.GiftPlace, price = giftById(giftId)?.price, batch?: GiftBatch) {
  const id = toServer(to);
  if (!id) throw new Error('Bu kişiye şu an ulaşılamıyor');
  try {
    const r = applied(await once(`gift:${id}:${giftId}:${count}:${room ?? place ?? ''}`, (ref) => api.sendGift(id, giftId, count, room, ref, place, price, batch)), raw('Hediye gönderildi'));
    if (!r.replay) noteMeasure('gift_sent', 'paid');
    // Profil izleri: a mark left or cleaned outside a room shows on their photo here at once (in a room, the room's
    // packet does it for every phone; lib/live/room).
    const news = room ? null : parseMarkNews((r as { mark?: unknown }).mark);
    if (news) applyMarkNews(id, news);
    return r;
  } catch (e) {
    if (e instanceof api.ApiError && e.status === 409 && (e.data.code === 'price_changed' || e.data.code === 'update_required')) void refreshLiveCatalog();
    // Profil izleri: they don't take a mark from me (Gizlilik); nothing moved, and the sheet greys it for them now.
    if (e instanceof api.ApiError && e.status === 403 && (e.data.code === 'marks_off' || e.data.code === 'marks_following')) noteMarksRefused(id, e.data.code);
    if (isUnsure(e)) {
      refreshWallet().catch(() => {});
      throw new api.ApiError((e as api.ApiError).status, UNSURE_GIFT, (e as api.ApiError).data);
    }
    throw e;
  }
}
/** No answer came (or the proxy lost it): the request may still have gone through on the server. Not a switched-off feature. */
export const isUnsure = (e: unknown) => e instanceof api.ApiError && mayHaveLanded(e.status) && !offFeatureOf(e.data);
/** A gift whose answer was lost: never "not sent", the coins may be gone already. The same send again keeps its ref (once). */
export const UNSURE_GIFT =
  'Bağlantı koptu; hediye gitmiş olabilir. Jetonun birkaç saniye içinde sunucudaki hâliyle görünür. Gitmediyse aynı hediyeyi aynı adetle yeniden gönder: iki kez ücret alınmaz.';

/** A send refused because the receiver takes no mark from me (their Gizlilik): nothing moved, the others may still get theirs. */
export const isMarkRefusal = (e: unknown) => e instanceof api.ApiError && e.status === 403 && (e.data.code === 'marks_off' || e.data.code === 'marks_following');

/** A paid Hareketli in a server room, at the server's price; the server tells the room (server/api/room-fx.mjs). */
export async function liveRoomAnimation(room: string, animationId: string) {
  return applied(await once(`anim:${room}:${animationId}`, (ref) => api.roomAnimation(room, animationId, ref)), raw('Animasyon'));
}

/**
 * The room's empty-mic color (server/api/room-seat-color.mjs); a paid one the room lacks is bought with my coins at
 * the price and days the sheet showed. A moved one (409 price_changed) costs nothing: the shop's list is read again.
 */
export async function liveSetSeatColor(room: string, color: string, shown: { price: number; days: number | null; free?: boolean }) {
  try {
    const r = await once(`seatcolor:${room}:${color}`, (ref) => api.setRoomSeatColor(room, color, shown, ref));
    if (r.user) applied({ ...r, user: r.user }, 'Koltuk rengi');
    return r;
  } catch (e) {
    if (e instanceof api.ApiError && e.status === 409 && (e.data.code === 'price_changed' || e.data.code === 'update_required')) void refreshLiveCatalog();
    throw e;
  }
}

/** Signed out: the next account on this phone starts without this one's id, balance or pending request ids. */
export function forgetLiveAccount() {
  setMyId(null);
  lastDiamonds = null;
  returning = 0;
  unsure.clear();
  order.reset();
  for (const k of ['home', 'new', 'featured'] as const) {
    people[k] = null;
    peopleState[k] = 'loading';
  }
  locked.clear();
  forgetRoomPasswords();
  forgetRoomFollows();
  roomsState = 'loading';
  setRooms([]);
}

/** Mirrors wearing or taking off a shop item (the store already did it locally); others read it from the server. */
export function liveEquip(slot: string, sku: string | null) {
  if (!liveMode() || !myId) return;
  api.equipShop(slot, sku).catch((e: unknown) => {
    // Not mine on the server (its term ended, taken back): Çantam is read again, which takes it off this phone's list.
    if (e instanceof api.ApiError && e.status === 403) void import('@/lib/live/bag').then((m) => m.refreshBagFresh()).catch(() => {});
  });
}

/** A buy whose answer was lost: the store takes it back, and the server's wallet, Çantam and Rütbe put it right. */
export const UNSURE_BUY =
  'Bağlantı koptu; satın alma sunucuya ulaşmış olabilir. Jetonun ve eşyan birkaç saniye içinde sunucudaki hâliyle görünür. Görünmezse tekrar dene: iki kez ücret alınmaz.';

/**
 * Mirrors a shop buy the store already took locally, at the price (and Rütbe days) the phone showed (api.shopBuy). A
 * refusal re-reads the real balance, and a moved price or tier the catalog too; `refused` hears the server's sentence.
 * The same buy keeps its request id until the server answers (once): a retry after a lost answer (no network, a
 * time-out while the server finished it) is answered "already done", never charged twice. Such a lost answer is
 * `unsure`: the store takes the buy back as well, and Çantam and the Rütbe are read again, so one that went through
 * comes back from the server.
 */
export function liveShopBuy(sku: string, price: number, days: number | undefined, refused: (message: string, unsure: boolean) => void, done?: () => void) {
  if (!liveMode() || !myId) return;
  return once(`shop:${sku}:${days ?? 0}:${price}`, (ref) => api.shopBuy(sku, price, days, ref))
    .then((r) => {
      applied(r);
      done?.();
    })
    .catch((e: unknown) => {
      if (e instanceof api.ApiError && e.status === 409 && (e.data.code === 'price_changed' || e.data.code === 'update_required')) void refreshLiveCatalog();
      refreshWallet().catch(() => {});
      const lost = e instanceof api.ApiError && mayHaveLanded(e.status);
      // Mağaza switched off (Acil durum) since this phone last read the config: this try was refused before it ran, so
      // the calm sentence, not "it may have gone through" (an earlier try whose answer was lost is still read back).
      const off = e instanceof api.ApiError ? offFeatureOf(e.data) : null;
      const unsure = lost && !off;
      refused(unsure ? UNSURE_BUY : off ? offMessage(off) : e instanceof Error && e.message ? e.message : 'Satın alma tamamlanamadı; jetonun yerinde.', unsure);
      // Imported here: both read lib/live themselves.
      if (lost) {
        void import('@/lib/live/bag').then((m) => m.refreshBag()).catch(() => {});
        void import('@/lib/live/rank').then((m) => m.refreshRank()).catch(() => {});
      }
    });
}

/**
 * Mağaza hediyesi: `sku` for `to` (api.shopGift), my balance from the answer. The same gift keeps its request id until
 * the server answers (once), so a retry after a lost answer is never paid twice. Resolves null when it went through, else
 * the sentence to show; a moved price reads the catalog again.
 */
export async function liveShopGift(sku: string, to: string, price: number, days: number, note?: string): Promise<string | null> {
  if (!liveMode() || !myId) return 'Hediye için internete bağlı olmalısın';
  try {
    const r = await once(`shopgift:${sku}:${to}:${days}:${price}:${note ?? ''}`, (ref) => api.shopGift(sku, to, price, days, note, ref));
    applied(r);
    return null;
  } catch (e) {
    if (e instanceof api.ApiError && e.status === 409 && e.data.code === 'price_changed') void refreshLiveCatalog();
    refreshWallet().catch(() => {});
    const off = e instanceof api.ApiError ? offFeatureOf(e.data) : null;
    if (e instanceof api.ApiError && mayHaveLanded(e.status) && !off) return 'Bağlantı koptu; hediye gitmiş olabilir. Jetonun birkaç saniye içinde sunucudaki hâliyle görünür. Tekrar denersen iki kez ücret alınmaz.';
    return off ? offMessage(off) : e instanceof Error && e.message ? e.message : 'Hediye gönderilemedi; jetonun yerinde.';
  }
}

/**
 * Mirrors a purchase the store already took locally; a refusal re-reads the real balance. One request id per try (once).
 * `settled` hears the answer either way (a sticker pack or mic effect then reads Çantam, which says if it is mine).
 */
export function liveSpend(n: number, reason: string, settled?: () => void) {
  if (!liveMode() || !myId) return;
  once(`spend:${reason}:${n}`, (ref) => api.spend(n, reason, ref))
    .then((r) => applied(r))
    .catch(() => refreshWallet().catch(() => {}))
    .finally(() => settled?.());
}

// --- People ----------------------------------------------------------------------------------------------
/** Someone from a server list (room owner, message, LiveKit participant), known by name until their profile loads. */
export function rememberUser(c: { id: string; name: string; avatarUrl?: string | null; publicNo?: string | null }) {
  if (c.id === myId) return;
  // Only a real address is a face: a malformed one from a list keeps the face we knew.
  const avatar = typeof c.avatarUrl === 'string' && /^https?:\/\//.test(c.avatarUrl) ? c.avatarUrl : null;
  putServerUser({ id: c.id, name: c.name, ...(avatar ? { avatar } : {}), ...(serverNo(c.publicNo) ? { publicNo: serverNo(c.publicNo)! } : {}) });
}

/** A full profile (age, city, interests, follow state) from the server. */
export async function loadProfile(id: string) {
  return putProfile(await api.userProfile(id));
}

/**
 * The one-to-one chat's read: their profile (as loadProfile) and the room they are in now as the server lets me see it
 * ("Şu an odada", lib/chat-room-pill); null: none or not shown (an older server sends none).
 */
export async function loadProfileRoom(id: string) {
  const p = await api.userProfile(id);
  putProfile(p);
  return p.room;
}

function putProfile(p: Awaited<ReturnType<typeof api.userProfile>>) {
  putDistance(p.id, p.distance, p.near);
  return putServerUser({
    id: p.id,
    name: p.name,
    // No age on the server stays unknown (0 in data/mock, which the screens leave out), never a made-up number.
    ...(p.age ? { age: p.age } : {}),
    city: p.city ?? '',
    bio: p.bio,
    interests: p.interests,
    ...(p.gender && { gender: p.gender }),
    ...(p.username && { username: p.username }),
    ...(p.avatarUrl && { avatar: p.avatarUrl }),
  });
}

/** How a server list stands: the first answer still coming, the last answer read, or the last try failed. */
export type LoadState = 'loading' | 'ready' | 'failed';

type DiscoverList = api.DiscoverList;
const people: Record<DiscoverList, User[] | null> = { home: null, new: null, featured: null, near: null };
const peopleState: Record<DiscoverList, LoadState> = { home: 'loading', new: 'loading', featured: 'loading', near: 'loading' };
const peopleBeside: Record<DiscoverList, string> = { home: '', new: '', featured: '', near: '' };
const peopleListeners = new Set<() => void>();
const subscribePeople = (l: () => void) => {
  peopleListeners.add(l);
  return () => peopleListeners.delete(l);
};
const emitPeople = () => peopleListeners.forEach((l) => l());
/** Reads one of Keşfet's lists from the server once (the retry button calls it too). */
export async function reloadDiscoverPeople(list: DiscoverList = 'home') {
  try {
    const rows = await api.discover(list);
    const was = people[list] ?? [];
    const next = rows.map((p) => {
      // The card's Yankı badge and the list's order (lib/live/levels).
      putLevels(p.id, p.levels);
      // Whether their Yankı lifts them on Ana Sayfa (they may turn it off).
      putBoost(p.id, p.noBoost);
      // The card's "10 km içi", "50 km içi" or "350 km" (lib/live/distances).
      putDistance(p.id, p.distance, p.near);
      return putServerUser({
        id: p.id,
        name: p.name,
        ...(p.age ? { age: p.age } : {}),
        city: p.city ?? '',
        bio: p.bio,
        interests: p.interests,
        online: p.online,
        ...(p.gender && { gender: p.gender }),
        ...(p.username && { username: p.username }),
        ...(p.avatarUrl && { avatar: p.avatarUrl }),
        // No country given stays none (an older server sends no field: what was known stays).
        ...(p.country !== undefined && { country: p.country ?? undefined }),
      });
    });
    // Someone who hasn't changed keeps their object, so their card isn't drawn again; levels and distances are kept
    // beside the person, so when one moved the list is new with the same people in it.
    const kept = keepRows(was, next, sameRow);
    const beside = JSON.stringify(kept.map((u) => [levelsOf(u.id), distanceOf(u.id), boosts(u.id)]));
    people[list] = kept === was && beside !== peopleBeside[list] ? [...kept] : kept;
    peopleBeside[list] = beside;
    peopleState[list] = 'ready';
  } catch {
    peopleState[list] = 'failed';
  }
  emitPeople();
}
/** Keşfet in a live build: real people from the server, the list on screen re-read every 30 seconds while the
 *  screen is in front (once more when it comes back or the tab changes); null until the first answer. */
export function useDiscoverPeople(list: DiscoverList = 'home'): User[] | null {
  const rows = useSyncExternalStore(subscribePeople, () => people[list], () => people[list]);
  const focused = useIsFocused();
  useEffect(() => {
    if (!liveMode() || !focused) return;
    void reloadDiscoverPeople(list);
    return everyWhileActive(() => void reloadDiscoverPeople(list), 30_000);
  }, [focused, list]);
  return rows;
}
/** Whether that list's last read worked ('failed': the screen offers "Tekrar dene"). */
export const useDiscoverState = (list: DiscoverList = 'home') => useSyncExternalStore(subscribePeople, () => peopleState[list], () => peopleState[list]);

// --- Rooms -----------------------------------------------------------------------------------------------
// Rooms with a password, by id. Kept beside the Room (not as Room.password, which is the demo rooms' own
// password and would let this phone check it): the server checks the password when the voice token is asked for.
const locked = new Set<string>();
/** A server room that asks for a password before anyone but its staff gets in. */
export const isLockedRoom = (id: string) => locked.has(id);

const roomChips = new Map<string, NonNullable<Room['serverChips']>>();
/** A server room as the app's Room (its own cover or none, empty mics: who sits where comes from LiveKit). */
export function roomOf(r: api.ServerRoom): Room {
  rememberUser(r.owner);
  if (r.hasPassword) locked.add(r.id);
  else locked.delete(r.id);
  const room: Room = {
    id: r.id,
    // Its ID: the owner's own number (an older server sends none: data/catalog roomIdText makes one).
    ...(serverNo(r.code) && { code: serverNo(r.code)! }),
    title: r.title,
    category: raw('Sohbet'),
    // Oda kapağı: the uploaded card picture, else what the lists showed before it existed.
    cover: r.coverUrl || roomCoverUrl(r.coverId),
    // Dinamik oda kapağı: the animated one while the owner's Rütbe gives it (an older server sends none).
    coverAnim: movingFace(r.coverAnimUrl),
    hostId: toLocal(r.owner.id),
    listeners: r.listeners,
    seatUserIds: Array(9).fill(null),
    tags: ['Canlı'],
    level: r.level ?? 1,
    xp: r.xp ?? 0,
    // The ranking (an older server sends neither): the list comes in its order (loadRooms keeps it).
    ...(r.rankScore !== undefined && { rankScore: typeof r.rankScore === 'number' ? r.rankScore : null, pinned: r.pinned === true }),
    roomType: (['free', 'stage', 'qa', 'music', 'event', 'private'].includes(r.roomType) ? r.roomType : 'free') as Room['roomType'],
    announcement: r.announcement || undefined,
    micCount: r.micCount ?? undefined,
    layoutId: r.layoutId ?? undefined,
    lockedSeats: r.lockedSeats ?? [],
    micQueue: !!r.micQueue,
    theme: ROOM_THEMES.find((t) => t.id === r.theme)?.id ?? 'chat',
    giftEffects: r.giftEffects !== false,
    ...(r.background && { background: r.background, bgId: r.bgId ?? null, coverUrl: r.coverUrl ?? null }),
    ...(r.rules && { rules: r.rules, micPermission: r.rules.micPermission, bossSeat: r.rules.bossSeat, wordsText: r.rules.words.join('\n') }),
    bossId: r.boss ? r.boss.id : null,
    // The sitting's end on this phone's clock: the server says how many seconds were left when it answered.
    bossInfo: r.bossSeat
      ? {
          mode: r.bossSeat.mode === 'invite' ? 'invite' : 'auto',
          until: r.bossSeat.left === null || r.bossSeat.left === undefined ? null : Date.now() + r.bossSeat.left * 1000,
          spent: r.bossSeat.spent ?? 0,
          minCoins: r.bossSeat.minCoins,
          minutes: r.bossSeat.minutes,
          holdSeconds: r.bossSeat.holdSeconds ?? 5,
        }
      : null,
  };
  // The Odalar chips come with the room lists (server/api/room-social.mjs); a read of the room alone keeps the last.
  const chips: Room['serverChips'] =
    r.pk === undefined
      ? roomChips.get(r.id)
      : { pk: !!r.pk, ...(r.agency && { agency: r.agency.name }), ...(r.family && { family: r.family.name }), ...(typeof r.family?.tag === 'string' && r.family.tag && { familyTag: r.family.tag.slice(0, 8) }), ...(r.family?.membersOnly === true && { familyLocked: true }), ...(r.weekRank && { weekRank: r.weekRank }) };
  if (chips) {
    room.serverChips = chips;
    roomChips.set(r.id, chips);
  }
  if (r.boss) rememberUser(r.boss);
  // The read of one room says whether I follow it and how many do (the heart in its header, lib/room-follow).
  if (r.following !== undefined) putRoomFollow(r.id, { following: r.following, followers: r.followers ?? 0 });
  putServerRoom(room);
  return room;
}

let rooms: Room[] = [];
let roomsState: LoadState = 'loading';
const roomListeners = new Set<() => void>();
const emitRooms = () => roomListeners.forEach((l) => l());
/**
 * The room list from a read: a room that hasn't changed keeps its object (its row doesn't redraw), and a list that
 * hasn't changed at all wakes no screen. The list is read every 6 s and was redrawn in full each time.
 */
const setRooms = (next: Room[]) => {
  const merged = keepRows(rooms, next, sameRoom);
  if (merged === rooms) return;
  rooms = merged;
  emitRooms();
};
/** Open server rooms, fullest first; password rooms too (the lists show a lock, the room asks for it). */
export async function loadRooms() {
  let list: api.ServerRoom[];
  try {
    list = await api.serverRooms();
  } catch (e) {
    roomsState = 'failed';
    emitRooms();
    throw e;
  }
  const wasReady = roomsState === 'ready';
  roomsState = 'ready';
  setRooms(list.filter((r) => !r.closed).map(roomOf));
  // A list that came back after a failure is shown even when it is the same as before.
  if (!wasReady) emitRooms();
  return rooms;
}
/** Reads the room list again (the "Tekrar dene" button); a failure only shows in the state. */
export const reloadServerRooms = () => void loadRooms().catch(() => {});
const subscribeRooms = (l: () => void) => {
  roomListeners.add(l);
  return () => roomListeners.delete(l);
};
/**
 * The open server rooms, re-read every 6 seconds while the screen is in front (once more when it comes back; not in the
 * background). `on` false reads nothing (a screen that shows the list on one of its tabs only: Sıralama's Odalar); the
 * list as last read stays.
 */
export function useServerRooms(on = true): Room[] {
  const list = useSyncExternalStore(subscribeRooms, () => rooms, () => rooms);
  const focused = useIsFocused();
  useEffect(() => {
    if (!liveMode() || !focused || !on) return;
    reloadServerRooms();
    return everyWhileActive(reloadServerRooms, 6_000);
  }, [focused, on]);
  return list;
}
/** An open server room by its ID (the owner's number, a shared room's message): the list as last read, else read again. */
export async function serverRoomByCode(code: string): Promise<Room | null> {
  const hit = rooms.find((r) => r.code === code);
  if (hit) return hit;
  return (await loadRooms()).find((r) => r.code === code) ?? null;
}
/** The open server rooms as last read, without reading them again (a screen that only looks one up). */
export const useServerRoomList = (): Room[] => useSyncExternalStore(subscribeRooms, () => rooms, () => rooms);
/** The same list where nothing is drawn from it (the swipe to the next room). */
export const serverRoomsNow = () => rooms;
/** Draws again when this room's own row of the list changed; the other rooms' rows don't matter. */
export function useServerRoomRow(id: string) {
  const row = () => rooms.find((r) => r.id === id);
  useSyncExternalStore(subscribeRooms, row, row);
}
/** Whether the last read of the room list worked ('failed': the list offers "Tekrar dene"). */
export const useServerRoomsState = () => useSyncExternalStore(subscribeRooms, () => roomsState, () => roomsState);

/** What the create sheet can set besides the name and the bulletin. `password`: 4–32 characters, or none. */
export type NewRoomOptions = { roomType?: string; password?: string };

/** Opens my room on the server and returns it, ready for /oda/<id>. One open room per person: if mine is already
 *  open, that one comes back. */
export async function openServerRoom(title: string, announcement: string, opts: NewRoomOptions = {}) {
  try {
    const password = opts.password?.trim() || undefined;
    const r = roomOf(await api.createRoom(title.trim().slice(0, 40) || raw('Odam'), announcement.trim().slice(0, 200), opts.roomType ?? 'free', password));
    setRooms([r, ...rooms.filter((x) => x.id !== r.id)]);
    return r;
  } catch (e) {
    if (!(e instanceof api.ApiError && e.status === 409)) throw e;
    const mine = (await loadRooms()).find((r) => r.hostId === 'me');
    if (!mine) throw e;
    return mine;
  }
}

/** My own server room, which only I can close for everyone. */
export const isMyServerRoom = (id: string) => liveMode() && isServerId(id) && rooms.some((r) => r.id === id && r.hostId === 'me');
/** Changes a server room (name and bulletin: mine; mics and layout: mine or one I'm an admin of); the lists and
 *  the open room show it right away, and the server tells the phones in the room. */
export async function updateServerRoom(id: string, patch: api.RoomPatch) {
  const r = roomOf(await api.updateRoom(id, patch));
  setRooms(rooms.map((x) => (x.id === r.id ? r : x)));
  return r;
}
/** A room as the server just answered it (Oda süslemesi, Oda kapağı: lib/live/room-decor): the lists and the open
 *  room show it right away. */
export function putRoomAnswer(answer: api.ServerRoom) {
  const r = roomOf(answer);
  setRooms(rooms.map((x) => (x.id === r.id ? r : x)));
  return r;
}
/** Reads one server room again (after the server says it changed: a new level, mics or layout). */
export async function refreshServerRoom(id: string) {
  const r = roomOf(await api.serverRoom(id));
  // A room that isn't in the list yet (opened from a link or a search) is kept too, so its screen reads it.
  setRooms(rooms.some((x) => x.id === r.id) ? rooms.map((x) => (x.id === r.id ? r : x)) : [...rooms, r]);
  return r;
}
/** Closes my room on the server for everyone (it leaves the lists; a new one can be opened later). */
export async function closeServerRoom(id: string) {
  await api.closeRoom(id);
  setRooms(rooms.filter((r) => r.id !== id));
}

/** True for a room that lives on the server (real people, no demo bots or demo gifts). */
export const isLiveRoom = (id: string) => liveMode() && isServerId(id);
