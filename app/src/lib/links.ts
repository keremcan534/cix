// What a person sends out of the app (WhatsApp and the rest) when they share a profile, a room or an event.
// Owners, 15 Dec 2026: a shared profile carried the account's server id (a long UUID) and the old preview site's
// github.io address; neither may ever leave the app again. A share now says only the public number people search
// the app with (the 8-digit ID, a room's owner's ID) and the official site, where the app is downloaded.
import { Share } from 'react-native';

import { shareText } from '@/lib/share-text';

export { SITE, shareText } from '@/lib/share-text';

/** Opens the system share sheet with the message, its public ID line and the site. */
export function shareLink(message: string, idLine?: string | null) {
  Share.share({ message: shareText(message, idLine) }).catch(() => {});
}
