// Every address that opens the app from outside (a similarclub:// link, an app link) passes here before Expo Router
// opens it: a call screen's waits for the person to tap "Ara" (lib/call-link); a davet bağlantısı (similarclub://k/KOD,
// the older similarclub://ajans/katil?kod=KOD) keeps its code and opens the app's start (lib/invite-pending); a tap on
// the room's Live Activity (similarclub://oda-balon/<id>, iPhone) opens the open room full screen where the user was;
// a song shared to the app (a file:// address, iPhone) goes to Kütüphanem and opens no screen (lib/shared-song).
import { guardExternalLink } from '@/lib/call-link';
import { inviteOfPath } from '@/lib/invite-link';
import { savePendingInvite } from '@/lib/invite-pending';
import { activityOpened } from '@/lib/room-bubble';
import { activityRoomOfPath } from '@/lib/room-bubble-rules';
import { songOpened } from '@/lib/shared-song';

export function redirectSystemPath({ path, initial }: { path: string; initial: boolean }) {
  const room = activityRoomOfPath(path);
  if (room) {
    // Running: no navigation (an empty address opens nothing), the room comes up over the screen the user left.
    // Started by the tap (an activity left by an earlier run): the app's start.
    if (initial) return '/';
    activityOpened(room);
    return '';
  }
  // The room the person is in stays as it is; started by the song: the app's start.
  if (songOpened(path, initial)) return initial ? '/' : '';
  const invite = inviteOfPath(path);
  if (invite) {
    savePendingInvite(invite);
    return '/';
  }
  return guardExternalLink(path);
}
