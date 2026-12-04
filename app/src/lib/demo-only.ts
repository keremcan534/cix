// What only the demo keeps on the phone, and what a live build shows in its place. In a live build the server decides;
// where it has no such feature yet, or hasn't answered yet, the screen hides the part or waits, and never shows the
// demo's sample people, made-up numbers or rewards as if they were real. Pure, for node --test (tests/demo-only.test.ts).

/**
 * Hayran kulübü (a profile's fan club card and its points): the demo's. Its points live on this phone only and the
 * rewards it lists (club badge, emojis, entry effect, frame) are granted nowhere, so a live build has none.
 */
export const fanClubOn = (live: boolean) => !live;

/**
 * Where a profile's bonds come from. Live: the server, for me once my sign-in has given my server id and for real
 * people; until that sign-in is done (offline, the server down) nothing yet, never the demo's sample bonds (Elif,
 * Mert, Defne); a sample person keeps the demo's. The demo always its own.
 */
export type BondsSource = 'server' | 'waiting' | 'demo';
export function bondsSource(live: boolean, userId: string, myServerId: string | null, isServerUser: boolean): BondsSource {
  if (!live) return 'demo';
  if (userId === 'me') return myServerId ? 'server' : 'waiting';
  return isServerUser ? 'server' : 'demo';
}

/**
 * A profile link in a live build to someone who isn't on the server (a sample person's id from an old link, a
 * malformed id): "not found" instead of the sample person's made-up profile.
 */
export const profileMissing = (live: boolean, id: string, isServerUser: boolean) => live && id !== 'me' && !isServerUser;

/** The sentence a purchase answers with while a live build hasn't read the server's balance yet. */
export const PURCHASE_WAIT = 'Sunucuya bağlanılıyor. Birkaç saniye sonra yeniden dene.';
/**
 * Why a purchase the phone takes first (shop items, sticker packs, mic effects, Rütbe) must wait, or null. Live, it
 * waits until sign-in has read the server's balance: before that nothing reaches the server, so the item would open
 * on this phone only and the coins come back at the next balance.
 */
export const purchaseWait = (live: boolean, serverReady: boolean) => (live && !serverReady ? PURCHASE_WAIT : null);
