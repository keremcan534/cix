// Where a tapped push notification opens (lib/push), from the data the server's notify calls send
// (server/api: messages, gifts, follows, families, withdrawals, calls, room invites, bonds). Plain logic: the unit tests import it.
import type { Href } from 'expo-router';

import { SYSTEM_CHAT } from '@/lib/assistant-ask';

/** Where a tapped notification opens (its data from the server's notify calls). */
export function pushTarget(data: Record<string, unknown> | undefined): Href | null {
  const s = (k: string) => (typeof data?.[k] === 'string' ? (data[k] as string) : null);
  // Firebase carries the sender as `sender` (its data can't use `from`); Expo's pushes still say `from`.
  const from = s('sender') ?? s('from');
  switch (data?.type) {
    case 'message':
      return from ? (`/sohbet/${from}` as Href) : '/(tabs)/mesajlar';
    case 'gift':
    case 'follow':
      return from ? (`/kullanici/${from}` as Href) : '/bildirimler';
    // Someone opened my profile (server/api/social.mjs): with the Abonelik the notice names them and opens them;
    // without it, it names nobody and opens my visitors (blurred) on the Ben tab.
    case 'visit':
      return from ? (`/kullanici/${from}` as Href) : ('/(tabs)/profil?ziyaretciler=1' as Href);
    case 'family_joined':
    case 'family_request':
    case 'family_invite':
      return '/aile';
    // A family chat line that names me, an announcement, Aile Asistanı's news (server/api/family-chat.mjs): the chat.
    case 'family_chat':
      return '/kabile/sohbet';
    // A line of an agency's group chat that names me (server/api/agency-chat.mjs): that agency's chat.
    case 'agency_chat':
      return (s('agency') ? `/ajans/sohbet?id=${encodeURIComponent(s('agency')!)}` : '/ajans/sohbet') as Href;
    // A streamer asks to leave my agency (server/api/agency-leave.mjs): my office on Talepler. Her own notices name no agency.
    case 'agency_leave':
      return (s('agency') ? `/ajans/ofis?id=${encodeURIComponent(s('agency')!)}&hub=1&sekme=talepler` : '/bildirimler') as Href;
    case 'withdrawal':
      return '/cuzdan';
    // An invite reward paid (server/api/referrals.mjs): Arkadaşını Getir.
    case 'invite':
      return '/davet';
    // A room invite from an account I follow (server/api/room-social.mjs): the room. An Odalar arası PK invite to my
    // room (server/api/pk-cross.mjs): my room, where its answer card waits.
    case 'room_invite':
    case 'pk_invite':
      return s('room') ? (`/oda/${s('room')}` as Href) : '/bildirimler';
    // A staff reply on a support ticket (server/api/support.mjs): Destek › Taleplerim.
    case 'support':
      return '/destek?tab=talepler';
    // An event's review result, cancel or removal (server/api/events.mjs): Etkinlik Merkezi on that event.
    case 'event':
      return s('id') && /^\d{1,12}$/.test(s('id')!) ? (`/?etkinlik=${s('id')}` as Href) : '/';
    // Named, changed or ended as an agency assistant (server/api/agency-assistants.mjs): the agency screen, my card there.
    case 'agency_assistant':
      return '/ajans';
    // An offer to be an assistant, a request to end it, the owner's dispute: SimilarClub Sistem, where I answer (24 Dec 2026).
    case 'assistant_removal':
      return SYSTEM_CHAT as Href;
    // A bond's request, accept, refusal or end (server/api/bonds.mjs): my own Bağlar tab, where requests are answered.
    // It opened the notifications before, which never list it (Güncelleme 7, madde 3a).
    case 'bond':
      return '/kullanici/me?tab=iliski' as Href;
    // A call: the app opens and its incoming call card rings; a missed one shows in the notifications.
    case 'call':
      return data.missed ? '/bildirimler' : null;
    default:
      return '/bildirimler';
  }
}
