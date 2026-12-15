// Mağaza hediyesi (server/api/economy.mjs POST /api/shop/gift, docs/CANTA.md): a shop item bought for someone else,
// into their Çantam. The recipient earns nothing from it (no diamonds, no Yankı). Pure (no React, no API client), so the
// node tests run it: which items may be given, the recipient lists of the gift sheet, the app ID typed in "ID ile",
// and the chat card the server writes, read without trusting it.
import type { Cosmetic } from '@/data/catalog';

/** The kinds one person may buy for another (server GIFT_KINDS): not a Rütbe, a special ID, a seat color or a sticker pack. */
export const GIFT_KINDS = ['frame', 'entry', 'ride', 'bubble', 'wave'] as const;
/** A gift's note, at most this long (server GIFT_NOTE_MAX). */
export const GIFT_NOTE_MAX = 60;

/** Whether `c` can be given at all now: its kind, on sale, not "Yakında", not free, the panel's Hediye edilebilir. */
export function canGift(c: Pick<Cosmetic, 'kind' | 'price' | 'retired' | 'soon' | 'gift' | 'noGift'>): boolean {
  return (GIFT_KINDS as readonly string[]).includes(c.kind) && !c.retired && !c.soon && !c.gift && !c.noGift && c.price > 0;
}

/**
 * Why I can't give `c` now, or null: an item VIP level N opens in the shop is given by someone at VIP N (the recipient
 * needs none; the server checks it again).
 */
export function giftBlock(c: Pick<Cosmetic, 'minVip'>, myVip: number): string | null {
  return c.minVip && myVip < c.minVip ? `Bu ürünü VIP ${c.minVip} ve üzeri hediye edebilir` : null;
}

/** "30 günlük Parıltı" / "kalıcı Parıltı". */
export const giftWhat = (name: string, days: number | null | undefined) => (days ? `${days} günlük ${name}` : `kalıcı ${name}`);

/** A note as it is sent: one line, trimmed, at most GIFT_NOTE_MAX characters; nothing but spaces is none. */
export function noteOf(text: string): string | undefined {
  const t = text.replace(/\s+/g, ' ').trim().slice(0, GIFT_NOTE_MAX);
  return t || undefined;
}

/** "ID ile": an app ID as typed (spaces and dashes allowed): its 8 or 12 digits, or null. */
export function giftIdOf(typed: string): string | null {
  const d = typed.replace(/[\s-]/g, '');
  return /^(\d{8}|\d{12})$/.test(d) ? d : null;
}

/** One person the sheet offers. */
export type GiftPerson = { id: string; name: string; avatar?: string };

/**
 * "Son sohbetler": the people I wrote with, the newest chat first (its last message's time; a chat with none last),
 * without me, anyone blocked, or anyone the store can't name.
 */
export function recentPeople(
  convs: readonly { userId: string; messages: readonly { at?: string }[] }[],
  { me, blocked, person, max = 30 }: { me: string; blocked: ReadonlySet<string>; person: (id: string) => GiftPerson | null; max?: number },
): GiftPerson[] {
  const at = (c: (typeof convs)[number]) => {
    const t = Date.parse(c.messages[c.messages.length - 1]?.at ?? '');
    return Number.isFinite(t) ? t : 0;
  };
  const out: GiftPerson[] = [];
  const seen = new Set<string>();
  for (const c of [...convs].sort((a, b) => at(b) - at(a))) {
    if (c.userId === me || blocked.has(c.userId) || seen.has(c.userId)) continue;
    const p = person(c.userId);
    if (!p) continue;
    seen.add(c.userId);
    out.push(p);
    if (out.length >= max) break;
  }
  return out;
}

/** "Odadakiler": the room's people now, without me and anyone blocked, each once. */
export function roomPeople(ids: readonly string[], { me, blocked, person }: { me: string; blocked: ReadonlySet<string>; person: (id: string) => GiftPerson | null }): GiftPerson[] {
  const out: GiftPerson[] = [];
  for (const id of new Set(ids)) {
    if (id === me || blocked.has(id)) continue;
    const p = person(id);
    if (p) out.push(p);
  }
  return out;
}

/** The card a shop gift leaves in the chat (server messages.card kind 'shopGift'). */
export type ShopGiftCard = { sku: string; kind: string; name: string; days: number | null; note?: string };
/** The chat card read defensively: null when it isn't a shop gift's (the bubble then shows the text). */
export function parseShopGiftCard(v: unknown): ShopGiftCard | null {
  if (!v || typeof v !== 'object' || Array.isArray(v)) return null;
  const c = v as Record<string, unknown>;
  if (c.kind !== 'shopGift' || typeof c.sku !== 'string' || typeof c.name !== 'string' || !c.name.trim()) return null;
  const days = c.days === null || c.days === undefined ? null : Number.isSafeInteger(c.days) && (c.days as number) > 0 ? (c.days as number) : undefined;
  if (days === undefined) return null;
  const note = typeof c.note === 'string' && c.note.trim() ? c.note.trim().slice(0, GIFT_NOTE_MAX) : undefined;
  return { sku: c.sku, kind: typeof c.itemKind === 'string' ? c.itemKind : '', name: c.name.trim().slice(0, 40), days, ...(note ? { note } : {}) };
}

/** The card's line: "Deniz sana 30 günlük Parıltı hediye etti 🎁" (`from` the giver's name; mine: "… hediye ettin"). */
export function giftLine(card: ShopGiftCard, from: string, mine: boolean, to?: string): string {
  const what = giftWhat(card.name, card.days);
  return mine ? `${to ? `${to} kişisine ` : ''}${what} hediye ettin 🎁` : `${from} sana ${what} hediye etti 🎁`;
}
