// My own camera before it goes anywhere: the studio's preview when no call or room has the camera on. It is opened with
// the same effects a call's camera gets, seen on this phone only, and let go when the studio closes.
import { mediaDevices, RTCView, type MediaStream } from '@livekit/react-native-webrtc';
import * as ImagePicker from 'expo-image-picker';
import { useEffect, useState } from 'react';
import { AppState, StyleSheet } from 'react-native';

import { effectsOnNewCameras } from '@/lib/camera-effects';
import { ensureWebRtc } from '@/lib/webrtc-globals';

export type SelfCameraState = 'opening' | 'on' | 'denied' | 'failed';

export function SelfCamera({ front, onState }: { front: boolean; onState: (s: SelfCameraState) => void }) {
  const [stream, setStream] = useState<MediaStream | null>(null);
  const [away, setAway] = useState(AppState.currentState === 'background');
  useEffect(() => {
    const sub = AppState.addEventListener('change', (st) => setAway(st === 'background'));
    return () => sub.remove();
  }, []);
  useEffect(() => {
    if (away) return;
    let live = true;
    let mine: MediaStream | null = null;
    const close = (m: MediaStream | null) => {
      m?.getTracks().forEach((t) => t.stop());
      m?.release();
    };
    onState('opening');
    void (async () => {
      const allowed = await ImagePicker.requestCameraPermissionsAsync().catch(() => null);
      if (!live) return;
      if (!allowed?.granted) return onState('denied');
      ensureWebRtc();
      effectsOnNewCameras();
      const m = (await mediaDevices.getUserMedia({ audio: false, video: { facingMode: front ? 'user' : 'environment', width: 1280, height: 720, frameRate: 30 } })) as MediaStream;
      if (!live) return close(m);
      mine = m;
      setStream(m);
      onState('on');
    })().catch(() => live && onState('failed'));
    return () => {
      live = false;
      setStream(null);
      close(mine);
    };
  }, [front, away, onState]);
  return stream ? <RTCView streamURL={stream.toURL()} style={StyleSheet.absoluteFill} objectFit="cover" mirror={front} /> : null;
}
