// The room camera while the app is away (owners, 1 Jan 2027: it stays on in the background, as in the rival apps; "WhatsApp
// sesli aramasında kamera açık kalsın, normal aramada da açık kalsın").
//
// THE CONTRACT, the same on Android and iPhone:
//  - `wanted`: my camera is on by my own press, on a camera seat of the room on screen in the app, and no 1v1 call holds it.
//    Not wanted = off, always. Nothing here ever turns on a camera that is off.
//  - App in front: on.
//  - App away: on, when this phone can (`supported`); else off, back on with the app, as before 1 Jan 2027.
//  - Phone locked with no outside call: off; on again once unlocked, also while another app is in front.
//  - Outside call (lib/outside-call): it stays as it was. The screen going dark at the ear, or locked during the call,
//    doesn't turn it off; a call answered on the lock screen doesn't turn on one the lock had turned off.
//  - The mic and the room's sound have their own rule (lib/room-session phoneCall); nothing here touches them.
// Another app taking the camera is not decided here: the camera stays wanted, lib/livekit-engine hides the picture and
// opens it again when the phone says it is free.
//
// WHO GIVES THE INPUTS: lib/cam-away-phone (useCamAway), from the phone's own module. `supported` needs both the platform
// (camAwayOn) and the phone's word that it will let the camera run in the background NOW (`held`), so an older build, a
// refused permission or a refused service behaves as before.
//
// iPHONE: only with the small floating window iOS asks for; closed there, the camera is off until the return
// (lib/cam-away-ios). IOS_CAM_AWAY = false makes every iPhone behave as before.
export const IOS_CAM_AWAY: boolean = true;

export type CamAway = {
  /** This phone keeps a camera running in the background. */
  supported: boolean;
  wanted: boolean;
  /** The app is in the background. */
  away: boolean;
  /** The phone is locked or its screen was turned off (not dark at the ear). */
  locked: boolean;
  /** A phone call or another app's call goes on. */
  outsideCall: boolean;
  /** What this gave last: on now. */
  live: boolean;
};

/** Whether my camera is on now. Asked again with its own answer as `live`, it says the same. */
export function camStays(c: CamAway): boolean {
  if (!c.wanted) return false;
  if (!c.away) return true;
  if (!c.supported) return false;
  if (!c.locked) return true;
  return c.outsideCall && c.live;
}

/** The platforms whose builds have the native part. */
export const camAwayOn = (os: string) => os === 'android' || (os === 'ios' && IOS_CAM_AWAY);
