// The one place the live room lives. Mounted once above the navigation stack (like MatchLayer), so the room
// screen, its chat, mic and timers survive navigation: the route /oda/[id] only decides whether it is shown
// full screen. Elsewhere the same instance stays mounted but hidden, and the mini card stands in for it.
// Also connects the session to the OS: app foreground/background, the realtime connection, and the saved
// room for a restart.
import { getRecordingPermissionsAsync } from 'expo-audio';
import { usePathname } from 'expo-router';
import { useEffect, useRef } from 'react';
import { AppState, StyleSheet, View } from 'react-native';

import { FxVideoSync } from '@/components/fx/video-fx';
import { LiveRoom } from '@/components/room/live-room';
import { LeaveSheet } from '@/components/room/leave-sheet';
import { EndedDialog, MiniRoom, RecoveryCard, SessionToast, SwitchDialog, expandRoom } from '@/components/room/session-ui';
import { MotionScope } from '@/lib/motion-scope';
import { useOnline } from '@/lib/room-presence';
import { askBubbleIfNeeded, bubbleSupported, onRoomOutside, showRoomOutside, useBubblePref } from '@/lib/room-bubble';
import { bubbleCover, bubbleMic } from '@/lib/room-bubble-rules';
import { endRoom, getSession, micSending, onAppState, onNetwork, setPermission, setPersist, setRecovery, useRoomSession } from '@/lib/room-session';
import { loadSavedRoom, saveRoom } from '@/lib/room-session-persist';
import { ThemeScope, tonedSheet } from '@/theme';

export function RoomHost() {
  const { session, recovery } = useRoomSession();
  const path = usePathname();
  const full = !!session && path === `/oda/${session.roomId}`;
  const live = !!session && session.status !== 'ended';

  // Restart: the room saved by the last run (if the OS ended the app while in it) is offered, never rejoined silently.
  useEffect(() => {
    setPersist(saveRoom);
    let cancelled = false;
    loadSavedRoom().then((saved) => {
      if (!cancelled && saved && !getSession().session) setRecovery({ roomId: saved.roomId, title: saved.title });
    });
    return () => {
      cancelled = true;
      // Not left here: Android takes the whole screen tree down when it rebuilds the app's window while the app is in
      // the background (Samsung, Dec 2026), and the user came back to the home screen out of the room. The session
      // lives outside React: the next RoomHost shows it again. A sign-out leaves it (app/_layout RootStack).
    };
  }, []);

  // Foreground / background (web: page visibility). Background never ends the session.
  useEffect(() => {
    const sub = AppState.addEventListener('change', (next) => {
      if (next === 'active') {
        onAppState('active');
        // Back from the phone's settings: the mic allowed there opens by itself.
        if (getSession().session?.permission === 'denied') {
          getRecordingPermissionsAsync().then((p) => p.granted && setPermission(true), () => {});
        }
      }
      else if (next === 'background') onAppState('background');
    });
    return () => sub.remove();
  }, []);

  // The device's realtime connection drives reconnection.
  const online = useOnline();
  useEffect(() => {
    onNetwork(online);
  }, [online]);

  // The room outside the app (lib/room-bubble): the Android bubble over other apps (shown by the app's service only
  // while the app is away) or the iPhone Live Activity. What it shows follows the session; its tap opens the room full
  // screen, its × / Çık leaves the room like the mini card's.
  const bubble = useBubblePref();
  const roomId = session?.roomId ?? '';
  const title = session?.title ?? '';
  const cover = bubbleCover(session?.cover);
  const mic = session ? bubbleMic(session, micSending(session)) : 'none';
  useEffect(() => {
    if (!bubbleSupported) return;
    showRoomOutside({ on: live && bubble.on, roomId, title, cover, mic });
  }, [live, bubble.on, roomId, title, cover, mic]);
  useEffect(() => () => showRoomOutside({ on: false, roomId: '', title: '', cover: null, mic: 'none' }), []);
  const fullNow = useRef(full);
  useEffect(() => {
    fullNow.current = full;
  }, [full]);
  useEffect(() => {
    if (!bubbleSupported) return;
    return onRoomOutside((action, id) => {
      const s = getSession().session;
      if (!s || (id && id !== s.roomId)) return;
      if (action === 'leave') endRoom('left');
      else if (!fullNow.current && s.status !== 'ended') expandRoom(s.roomId);
    });
  }, []);
  // Minimized for the first time: the permission is asked here, inside the app (at most once a week).
  const minimized = live && !full;
  useEffect(() => {
    if (minimized) askBubbleIfNeeded();
  }, [minimized]);

  // The room is a photo stage: dark in both modes, mini card and session dialogs included.
  return (
    <ThemeScope scheme="dark">
      {live && (
        <View style={full ? StyleSheet.absoluteFill : styles.hidden} pointerEvents={full ? 'auto' : 'none'}>
          {/* Minimized, the room stays mounted: nothing in it moves until it is back. */}
          <MotionScope on={full}>
            <LiveRoom key={session.roomId} id={session.roomId} via={session.via} full={full} />
          </MotionScope>
        </View>
      )}
      {session && !full && <MiniRoom session={session} />}
      {session && full && session.status === 'ended' && <EndedDialog session={session} />}
      {!session && recovery && <RecoveryCard roomId={recovery.roomId} title={recovery.title} />}
      <LeaveSheet />
      <SwitchDialog />
      <SessionToast />
      {/* The gift and entry videos are fetched while signed in, so they're on the phone before the first room. */}
      <FxVideoSync />
    </ThemeScope>
  );
}

const styles = tonedSheet({
  hidden: { display: 'none' },
});
