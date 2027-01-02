// iPhone's part of lib/cam-away (docs/KAMERA_ARKA_PLAN_IPHONE.md). iOS lets the room camera go on behind the app only while a small
// floating window shows it; the phone's own module (modules/similar-beauty CameraAway.swift) readies the window while the
// camera is on and opens it as the app goes away.
import { setRoomCameraTaken } from '@/lib/room-session';
import { cameraAwaySupported, watchCameraAway, type CameraAway } from '../../modules/similar-beauty';

/** Closed by the person, or never opened by iOS: the camera is off until the return. Not opened yet counts as open. */
const windowHolds = (s: CameraAway) => s.window !== 'closed' && s.window !== 'refused';

/** From now until the returned stop my camera is on. An iPhone that can't tells nothing: it goes off behind the app. */
export function watchIosCamera(tell: (now: { held: boolean; locked: boolean }) => void): () => void {
  if (!cameraAwaySupported()) return () => {};
  tell({ held: true, locked: false });
  const stop = watchCameraAway((s) => {
    setRoomCameraTaken(s.taken);
    tell({ held: windowHolds(s), locked: s.locked });
  });
  return () => {
    stop();
    setRoomCameraTaken(false);
  };
}
