// Whether Jeton Yükle shows "Kredi kartı ile satın al" (lib/live/billing-choice): the server's switch, an Android
// phone, and Google Play allowing the link out for this person. Pure: the tests load it.

/** What Google Play says of the card option on this phone (lib/live/play-store playChoice). */
export type PlayChoice = { linkOut: boolean; image: string | null };
/** What Jeton Yükle shows: the card option or not, and Play's own picture for the Play option. */
export type CardStore = { on: boolean; playImage: string | null };

export function cardStoreOf(server: boolean, android: boolean, play: PlayChoice | null): CardStore {
  const on = server && android && !!play?.linkOut;
  return { on, playImage: on ? (play?.image ?? null) : null };
}
