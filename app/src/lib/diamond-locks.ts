// Locked diamonds (Gelir: "Çekilebilir kazanç" / "Kilitli elmas"). The diamonds a gift earns stay locked until
// the coins behind it can no longer be refunded: coins bought in the store (Google Play / App Store) lock them for
// RULES.pendingDays (7), coins bought at a Coins Bank for RULES.jetonPendingDays (1). Locked diamonds count in
// the balance but can't be withdrawn, exchanged or sold until they open. The server keeps the real locks
// (server/api/wallet.mjs, diamond_locks) and refuses the same moves with the same message; the app mirrors them so
// the Gelir screen can show both parts. Kept pure so node --test can load it (tests/diamond-locks.test.ts).
import { RULES, type Rules } from '@/data/rules';
import type { ServerLock } from '@/lib/api';
import { raw } from '@/lib/i18n';
import type { EarningGift, EarningSource } from '@/store';

/** Where the sender's coins came from: the store (refundable for a week) or a Coins Bank. */
export type LockChannel = 'store' | 'jeton';
export type DiamondLock = {
  id: string;
  amount: number;
  /** Epoch ms when these diamonds become withdrawable. */
  unlockAt: number;
  channel: LockChannel;
  source: EarningSource;
  fromId?: string;
  gift?: EarningGift;
  /** Live mode: the server's name for the coins behind it ("Google Play", "Coins Bank", "Elmastan çevrildi"…). */
  label?: string;
  /** Live mode: epoch ms when the lock started. With unlockAt it gives the real lock length, whatever the channel. */
  lockedAt?: number;
};

const HOUR = 3_600_000;
const DAY = 24 * HOUR;
const fmt = (n: number) => n.toLocaleString('tr-TR');

export const lockDays = (channel: LockChannel, r: Rules = RULES) => (channel === 'jeton' ? r.jetonPendingDays : r.pendingDays);
export const lockMs = (channel: LockChannel, r: Rules = RULES) => lockDays(channel, r) * DAY;
export const channelLabel = (channel: LockChannel) => (channel === 'jeton' ? 'Coins Bank' : 'Mağaza jetonu');

/** The server's coin channels that lock for the short (Coins Bank) period (server/api/wallet.mjs CHANNELS). */
const SERVER_JETON_CHANNELS = new Set(['jeton_noktasi', 'toptan', 'bozdurma', 'cevir']);

/**
 * A lock as the server sends it (GET /api/wallet/earnings). The label and the length come from the server row
 * (its channel label, created_at and unlock_at), never from the two local channels: a Coins Bank passing on
 * store coins keeps the 7-day lock, and Çevir coins lock for 1 day. `giftOf` names the gift from the catalog.
 */
export function fromServerLock(l: ServerLock, giftOf: (id: string) => { name: string; emoji: string } | undefined = () => undefined): DiamondLock {
  const g = l.gift ? giftOf(l.gift.id) : undefined;
  const lockedAt = Date.parse(l.createdAt);
  return {
    id: `srv-${l.id}`,
    amount: l.amount,
    unlockAt: Date.parse(l.unlockAt),
    channel: SERVER_JETON_CHANNELS.has(l.channel) ? 'jeton' : 'store',
    source: 'Hediye',
    label: l.channelLabel,
    ...(Number.isFinite(lockedAt) && { lockedAt }),
    ...(l.from && { fromId: l.from.id }),
    ...(l.gift && { gift: { id: l.gift.id, name: g?.name ?? 'Hediye', emoji: g?.emoji ?? '🎁', count: l.gift.count } }),
  };
}

/** Where the coins behind a lock came from: the server's label in live mode, else the local channel's. */
export const lockLabel = (lock: DiamondLock) => lock.label || channelLabel(lock.channel);

/** How long this lock lasts in all: from its start to its unlock when known, else the channel's period. */
export function lockTotalMs(lock: DiamondLock, r: Rules = RULES) {
  if (lock.lockedAt !== undefined && Number.isFinite(lock.lockedAt) && lock.unlockAt >= lock.lockedAt) return lock.unlockAt - lock.lockedAt;
  return lockMs(lock.channel, r);
}

/** "7 gün", "1 gün", "12 saat": the lock's whole length, as the row shows it next to the countdown. */
export function lockLength(lock: DiamondLock, r: Rules = RULES) {
  const ms = lockTotalMs(lock, r);
  const days = Math.round(ms / DAY);
  if (days >= 1 && Math.abs(ms - days * DAY) < HOUR) return `${days} gün`;
  const hours = Math.max(1, Math.round(ms / HOUR));
  return hours % 24 === 0 ? `${hours / 24} gün` : `${hours} saat`;
}

/** Earnings paid with someone's coins (a gift, a call, and the bonuses on them) can be refunded, so they lock.
 *  Platform payouts (tasks, agency and family bonuses) are settled weekly and don't. */
export const LOCKED_SOURCES: readonly EarningSource[] = raw(['Hediye', 'Arama', 'Cazibe bonusu', 'Oda sahibi bonusu', 'Arama bonusu']);
export const locksFor = (source: EarningSource) => LOCKED_SOURCES.includes(source);

export const activeLocks = (locks: readonly DiamondLock[], now: number) => locks.filter((l) => l.unlockAt > now);

/** Most lock rows kept on the device; past it the soonest ones fold into one row (lib/persist saves them all). */
export const MAX_LOCKS = 300;

/**
 * Adds a lock, newest first. The same gift from the same person within the hour joins the earlier row (a combo
 * shows as one ×N line); the joined row opens with the later of the two. Past MAX_LOCKS the rows that open
 * soonest fold into one that opens with the last of them, so nothing ever opens early.
 */
export function addLock(locks: readonly DiamondLock[], lock: DiamondLock): DiamondLock[] {
  const i = locks.findIndex(
    (l) => l.channel === lock.channel && l.source === lock.source && l.fromId === lock.fromId && l.gift?.id === lock.gift?.id && Math.abs(lock.unlockAt - l.unlockAt) < HOUR,
  );
  let next: DiamondLock[];
  if (i >= 0) {
    const m = locks[i];
    const gift = m.gift && lock.gift ? { ...m.gift, count: m.gift.count + lock.gift.count } : m.gift;
    next = [{ ...m, amount: m.amount + lock.amount, unlockAt: Math.max(m.unlockAt, lock.unlockAt), ...(gift && { gift }) }, ...locks.slice(0, i), ...locks.slice(i + 1)];
  } else next = [lock, ...locks];
  if (next.length <= MAX_LOCKS) return next;
  const byLatest = [...next].sort((a, b) => b.unlockAt - a.unlockAt);
  const keep = byLatest.slice(0, MAX_LOCKS - 1);
  const rest = byLatest.slice(MAX_LOCKS - 1);
  const last = rest[0];
  const folded: DiamondLock = { id: last.id, amount: rest.reduce((t, l) => t + l.amount, 0), unlockAt: last.unlockAt, channel: last.channel, source: last.source };
  const kept = new Set(keep);
  return [...next.filter((l) => kept.has(l)), folded];
}

/**
 * Live mode: the locked diamonds GET /api/wallet/earnings counts in its total but leaves off its list (it lists
 * only the 100 locks that open soonest). Those open after every listed lock, so they stay locked until the next read.
 */
export const unlistedLocked = (e: { locked: number; locks: readonly { amount: number }[] }) => Math.max(0, e.locked - e.locks.reduce((t, l) => t + l.amount, 0));

/** The balance in two parts. Locks never count for more than the balance itself. `unlisted`: locked diamonds that
 *  have no row here (unlistedLocked), counted as still locked. */
export function diamondSplit(diamonds: number, locks: readonly DiamondLock[], now: number, unlisted = 0) {
  const pending = locks.reduce((t, l) => (l.unlockAt > now ? t + l.amount : t), Math.max(0, unlisted));
  const locked = Math.max(0, Math.min(diamonds, pending));
  return { locked, withdrawable: Math.max(0, diamonds - locked) };
}

/** Why `amount` diamonds can't leave yet because some are locked, or null. Same wording as the server. */
export function lockedReason(amount: number, diamonds: number, locked: number): string | null {
  const withdrawable = Math.max(0, diamonds - locked);
  if (amount <= withdrawable || amount > diamonds) return null;
  return `${fmt(locked)} elmasın kilidi henüz açılmadı; çekilebilir bakiyen ${fmt(withdrawable)} elmas.`;
}

/** The earliest moment a lock opens, or null when nothing is locked. */
export function nextUnlock(locks: readonly DiamondLock[], now: number): number | null {
  let next: number | null = null;
  for (const l of locks) if (l.unlockAt > now && (next === null || l.unlockAt < next)) next = l.unlockAt;
  return next;
}

/** "2 gün 4 saat", "14 saat", "35 dk"; "Açıldı" once the time has passed. */
export function timeLeft(unlockAt: number, now: number): string {
  const ms = unlockAt - now;
  if (ms <= 0) return 'Açıldı';
  const days = Math.floor(ms / DAY);
  const hours = Math.floor((ms % DAY) / HOUR);
  if (days > 0) return hours > 0 ? `${days} gün ${hours} saat` : `${days} gün`;
  if (hours > 0) return `${hours} saat`;
  return `${Math.max(1, Math.ceil(ms / 60_000))} dk`;
}

/** How much of the lock period has passed, 0…1 (for the progress bar). */
export function lockProgress(lock: DiamondLock, now: number, r: Rules = RULES): number {
  const total = lockTotalMs(lock, r);
  if (total <= 0) return 1;
  return Math.min(1, Math.max(0, 1 - (lock.unlockAt - now) / total));
}
