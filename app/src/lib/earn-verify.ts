// Doğrulamasız yayıncının kazancı (server/api/earning-rule.mjs; owners, 24 Dec 2026): from the day staff set, what an
// unverified streamer earns is not written. The server says where she stands ({ state, blocked, day }, with today's and
// the total unwritten diamonds in GET /api/wallet/earnings); this file turns it into the words of the card on Yayıncı
// Merkezi and Gelir, of the note after joining an agency, and of the agency owner's list. Pure: the node tests read it.
// Nothing (an older server, a verified account, no day set) reads as null and nothing is drawn.
import { untilDay } from '@/lib/tr';

/** review: staff look at it, she earns; waiting: staff look, she doesn't earn meanwhile; refused; expired; needed. */
export type EarnState = 'review' | 'waiting' | 'refused' | 'expired' | 'needed';
export type EarnVerify = { state: EarnState; blocked: boolean; day: string; today: number; total: number };

const STATES: readonly unknown[] = ['review', 'waiting', 'refused', 'expired', 'needed'];
const whole = (v: unknown) => (typeof v === 'number' && Number.isSafeInteger(v) && v > 0 ? v : 0);

/** The server's `verify`, or null for anything it isn't. An unknown state (a newer server) reads as 'needed'. */
export function parseEarnVerify(v: unknown): EarnVerify | null {
  if (!v || typeof v !== 'object') return null;
  const o = v as Record<string, unknown>;
  if (typeof o.day !== 'string' || !/^\d{4}-\d{2}-\d{2}$/.test(o.day) || typeof o.state !== 'string') return null;
  return { state: STATES.includes(o.state) ? (o.state as EarnState) : 'needed', blocked: o.blocked === true, day: o.day, today: whole(o.today), total: whole(o.total) };
}

export type EarnCard = {
  tone: 'danger' | 'gold' | 'calm';
  icon: 'alert-circle' | 'time' | 'hourglass' | 'close-circle';
  title: string;
  text: string;
  /** The button to Kimlik Doğrulamam; null while staff decide. */
  action: string | null;
  /** Whether today's and the total unwritten diamonds are shown. */
  figures: boolean;
};

/** The streamer's own card, on Yayıncı Merkezi and Gelir. */
export function earnCard(v: EarnVerify): EarnCard {
  const figures = v.blocked || v.total > 0;
  if (v.state === 'review') return { tone: 'calm', icon: 'hourglass', title: 'Doğrulaman inceleniyor', text: 'Ekibimiz selfie’ne bakıyor. Bu sırada kazancın yazılmaya devam eder.', action: null, figures: false };
  if (v.state === 'waiting')
    return {
      tone: 'calm',
      icon: 'hourglass',
      title: 'Doğrulaman inceleniyor',
      text: v.blocked ? 'Ekibimiz selfie’ne bakıyor. Karar verilene kadar kazancın yazılmaz.' : `Ekibimiz selfie’ne bakıyor. Karar ${untilDay(v.day)} kadar çıkmazsa kazancın o günden sonra yazılmaz.`,
      action: null,
      figures,
    };
  if (v.state === 'refused')
    return {
      tone: 'danger',
      icon: 'close-circle',
      title: 'Doğrulaman onaylanmadı',
      text: v.blocked ? 'Kazancın yazılmıyor. Yüzün net görünecek şekilde yeniden dene ya da Destek’e yaz.' : `Doğrulanmazsan kazancın ${untilDay(v.day)} kadar yazılır, sonra yazılmaz. Yüzün net görünecek şekilde yeniden dene ya da Destek’e yaz.`,
      action: 'Yeniden dene',
      figures,
    };
  if (v.blocked)
    return { tone: 'danger', icon: 'alert-circle', title: 'Kazancın yazılmıyor', text: 'Cinsiyet doğrulamanı yapana kadar hediye ve mesaj kazancın bakiyene eklenmez, sonradan da verilmez.', action: 'Şimdi doğrula', figures };
  return {
    tone: 'gold',
    icon: 'time',
    title: `${untilDay(v.day)} kadar doğrulan`,
    text: 'O günden sonra cinsiyet doğrulaman yoksa hediye ve mesaj kazancın yazılmaz. Bugüne kadar kazandıkların sende kalır.',
    action: 'Şimdi doğrula',
    figures,
  };
}

/** What someone who has just joined an agency reads about her earnings; null when her check is done or with staff. */
export function joinedNote(v: EarnVerify | null): string | null {
  if (!v || v.state === 'review' || v.state === 'waiting') return null;
  return v.blocked
    ? 'Kazancının yazılması için cinsiyet doğrulamanı yap. Doğrulanmadan aldığın hediyeler bakiyene eklenmez, sonradan da verilmez.'
    : `Cinsiyet doğrulamanı ${untilDay(v.day)} kadar yap. O günden sonra doğrulanmadan aldığın hediyeler bakiyene eklenmez, sonradan da verilmez.`;
}

/** The agency owner's card over the streamers' list: how many haven't verified; null when none. Staff's review is no lack. */
export function agencyEarnCard(list: (EarnVerify | null)[]): EarnCard | null {
  const open = list.filter((v): v is EarnVerify => !!v && v.state !== 'review');
  if (!open.length) return null;
  const blocked = open.some((v) => v.blocked);
  return {
    tone: blocked ? 'danger' : 'gold',
    icon: blocked ? 'alert-circle' : 'time',
    title: `${open.length} yayıncın doğrulanmadı`,
    text: blocked
      ? 'Cinsiyet doğrulaması yapana kadar onların kazancı ve senin komisyonun yazılmaz. Kendilerine hatırlat.'
      : `${untilDay(open[0].day)} kadar cinsiyet doğrulaması yapmazlarsa o günden sonra onların kazancı ve senin komisyonun yazılmaz. Kendilerine hatırlat.`,
    action: null,
    figures: false,
  };
}
/** Whether a streamer in that list gets the "Doğrulanmadı" tag. */
export const tagged = (v: EarnVerify | null) => !!v && v.state !== 'review';
