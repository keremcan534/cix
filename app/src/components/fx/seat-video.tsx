// A gift's video over its receivers (lib/seat-fx: small, on each one's photo, at once; else once in the middle, which the
// stage draws as it draws every gift's: `middle`). The videos start together, once every player is ready or the slow one
// has had its moment; only the first has sound, so four of them aren't four times as loud. `onHit` comes as the gift hits,
// when a mark it leaves lands on the photo (lib/mark-store hitMarks). Never takes touches.
import { useEffect, useRef, useState, type ReactNode } from 'react';
import { AppState, StyleSheet, View } from 'react-native';

import { videoFailed, videoPlayed } from '@/components/fx/video-fx';
import { fxSafetyMs } from '@/lib/fx-videos-core';
import type { FxMedia } from '@/lib/fx-videos';
import { SEAT_FX_MAX, hitAt, seatClip, seatFaces, type Box } from '@/lib/seat-fx';

import { AlphaVideoView } from '../../../modules/similar-alpha-video';

/** A seat that doesn't say where it is by then counts as not on the screen. */
const MEASURE_MS = 250;
/** How long the first ready player waits for the others. */
const TOGETHER_MS = 900;
/** A player that isn't ready by then is given up on. */
const START_TIMEOUT_MS = 6000;

type Props = { media: FxMedia; to: string[]; boxOf: (uid: string) => Promise<Box | null>; muted?: boolean; /** Ready, not started: its opening video still plays (video-fx OpeningFx). */ hold?: boolean; onHit: () => void; onDone: () => void; middle: ReactNode };

export function SeatGiftFx({ media, to, boxOf, muted, hold = false, onHit, onDone, middle }: Props) {
  const [faces, setFaces] = useState<{ uid: string; face: Box }[] | 'middle' | null>(to.length > SEAT_FX_MAX ? 'middle' : null);
  useEffect(() => {
    if (faces) return;
    let live = true;
    const late = new Promise<null>((r) => setTimeout(() => r(null), MEASURE_MS));
    void Promise.all(to.map((uid) => Promise.race([boxOf(uid), late]))).then((boxes) => live && setFaces(seatFaces(to, boxes) ?? 'middle'));
    return () => {
      live = false;
    };
    // Where they sit as it starts: once per play.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);
  if (!faces) return null;
  if (faces === 'middle') return middle;
  return <Clips media={media} faces={faces} muted={muted} hold={hold} onHit={onHit} onDone={onDone} />;
}

function Clips({ media, faces, muted, hold, onHit, onDone }: { media: FxMedia; faces: { uid: string; face: Box }[]; muted?: boolean; hold: boolean; onHit: () => void; onDone: () => void }) {
  const calls = useRef({ onHit, onDone });
  useEffect(() => {
    calls.current = { onHit, onDone };
  });
  const [set, setSet] = useState(false);
  const go = set && !hold;
  const [gone, setGone] = useState<ReadonlySet<string>>(new Set());
  const [aspect, setAspect] = useState<number | undefined>(undefined);
  // Who is ready and who is over (played to the end, or failed).
  const at = useRef({ ready: new Set<string>(), over: new Set<string>(), played: false, live: true });
  const wait = useRef<ReturnType<typeof setTimeout> | null>(null);
  useEffect(() => {
    const a = at.current;
    a.live = true;
    return () => {
      a.live = false;
      if (wait.current) clearTimeout(wait.current);
    };
  }, []);
  // Two frames after they are ready, as the middle's video (components/fx/video-fx).
  const start = () => requestAnimationFrame(() => requestAnimationFrame(() => at.current.live && setSet(true)));
  const check = () => {
    const a = at.current;
    if (a.over.size >= faces.length) return calls.current.onDone();
    if (a.ready.size && a.ready.size + a.over.size >= faces.length) start();
  };
  const ready = (uid: string, e: { width: number; height: number }) => {
    at.current.ready.add(uid);
    at.current.played = true;
    videoPlayed();
    if (e.width > 0 && e.height > 0) setAspect(e.height / e.width);
    if (!wait.current) wait.current = setTimeout(start, TOGETHER_MS);
    check();
  };
  const over = (uid: string, failed: boolean) => {
    const a = at.current;
    if (!a.live || a.over.has(uid)) return;
    a.over.add(uid);
    a.ready.delete(uid);
    setGone(new Set(a.over));
    // One player too many for this phone says nothing about its player; none playing does.
    if (failed && !a.played && a.over.size >= faces.length && AppState.currentState === 'active') videoFailed();
    check();
  };
  useEffect(() => {
    if (!go) {
      const t = setTimeout(() => {
        if (AppState.currentState === 'active') videoFailed();
        calls.current.onDone();
      }, START_TIMEOUT_MS);
      return () => clearTimeout(t);
    }
    const hit = setTimeout(() => calls.current.onHit(), hitAt(media.ms, media.seat?.hit));
    const safety = setTimeout(() => calls.current.onDone(), fxSafetyMs(media.ms));
    return () => {
      clearTimeout(hit);
      clearTimeout(safety);
    };
  }, [go, media]);
  return (
    <View style={StyleSheet.absoluteFill} pointerEvents="none">
      {faces.map(({ uid, face }, i) =>
        gone.has(uid) ? null : (
          <AlphaVideoView
            key={uid}
            source={media.uri}
            paused={!go}
            muted={muted || i > 0}
            soft
            style={[st.clip, seatClip(face, aspect)]}
            pointerEvents="none"
            onReady={(e) => ready(uid, e)}
            onEnd={() => over(uid, false)}
            onError={() => over(uid, true)}
          />
        ),
      )}
    </View>
  );
}

const st = StyleSheet.create({ clip: { position: 'absolute' } });
