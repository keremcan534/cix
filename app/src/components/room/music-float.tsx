// The room's music bar, floating over the room (owners, 15 Dec 2026): in the room's flow it pushed the mics a row down
// when the music came on, so it lies over the room instead and nothing under it moves. A finger drags it anywhere
// between the room's header and its controls; the corner button makes it a small pill (play/pause and × for the
// people who run the music, a note for everyone else) and back. The headset button keeps the music playing on this
// phone while the app is in the background (off by default: then it is silent here until the app is back, as before).
// Where it was left, its size and the background choice stay on this phone for every room (lib/music-bar).
import Ionicons from '@expo/vector-icons/Ionicons';
import { useEffect, useMemo, useState } from 'react';
import { Animated, PanResponder, Platform, Pressable, StyleSheet, View, useWindowDimensions } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';

import type { MusicState } from '@/components/room/panels';
import { Text } from '@/components/text';
import { mmss } from '@/lib/live/music';
import { barArea, clampBar, setMusicBar, useMusicBar, type BarArea } from '@/lib/music-bar';
import { everyWhileShown } from '@/lib/while-shown';
import { colors, tonedSheet } from '@/theme';

/** The finger's drag: kept inside `area` as it moves; where it is let go is stored. */
class Drag {
  readonly xy: Animated.ValueXY;
  now: { x: number; y: number };
  private area: BarArea = { left: 0, right: 0, top: 0, bottom: 0 };
  private moving = false;
  constructor(at: { x: number; y: number }) {
    this.now = at;
    this.xy = new Animated.ValueXY(at);
  }
  /** The area it may be in, and where it is when no finger holds it. */
  place(area: BarArea, at: { x: number; y: number }) {
    this.area = area;
    if (this.moving) return;
    this.now = at;
    this.xy.setValue(at);
  }
  private to = (g: { dx: number; dy: number }) => clampBar({ x: this.now.x + g.dx, y: this.now.y + g.dy }, this.area);
  readonly pan = PanResponder.create({
    // A tap goes to the buttons; a move of a few px is a drag.
    onMoveShouldSetPanResponder: (_, g) => Math.abs(g.dx) > 6 || Math.abs(g.dy) > 6,
    onMoveShouldSetPanResponderCapture: (_, g) => Math.abs(g.dx) > 6 || Math.abs(g.dy) > 6,
    onPanResponderGrant: () => {
      this.moving = true;
    },
    onPanResponderMove: (_, g) => this.xy.setValue(this.to(g)),
    onPanResponderRelease: (_, g) => {
      const p = this.to(g);
      this.moving = false;
      this.now = p;
      this.xy.setValue(p);
      setMusicBar({ at: { x: Math.round(p.x), y: Math.round(p.y) } });
    },
    onPanResponderTerminate: () => {
      this.moving = false;
      this.xy.setValue(this.now);
    },
  });
}

/** The whole bar's height and the pill's size. */
const BAR_H = 44;
const BAR_MAX_W = 380;
const PILL_H = 40;

type Props = {
  music: MusicState;
  canControl: boolean;
  /** Where it first sits (room px from the top): just under the room's header. */
  firstTop: number;
  /** The y where the room's controls start: it never goes over them. */
  floor: number;
  onOpen: () => void;
  onToggle: () => void;
  onClose: () => void;
  /** The people who run the music turn it down for the whole room to talk, and back up; missing: no button. */
  onLower?: () => void;
  /** It is turned down now. */
  lowered?: boolean;
};

export function FloatingMusicBar({ music, canControl, firstTop, floor, onOpen, onToggle, onClose, onLower, lowered = false }: Props) {
  const prefs = useMusicBar();
  const insets = useSafeAreaInsets();
  const win = useWindowDimensions();
  const track = music.queue[0];
  // The pill holds the corner button, then kıs, play/pause and × (or the note).
  const pillW = !canControl ? 84 : onLower ? 158 : 120;
  const w = prefs.mini ? pillW : Math.min(win.width - 16, BAR_MAX_W);
  const h = prefs.mini ? PILL_H : BAR_H;
  const area = useMemo(() => barArea(win.width, insets.top, floor, w, h), [win.width, insets.top, floor, w, h]);
  // Its place: where it was left, else under the header (the whole bar in the middle, the pill on the right).
  const home = { x: prefs.mini ? win.width - 8 - w : (win.width - w) / 2, y: firstTop };
  const at = clampBar(prefs.at ?? home, area);

  const [drag] = useState(() => new Drag(at));
  // Moved by something else (a new size, the controls' height, the stored place read): there at once.
  useEffect(() => {
    drag.place(area, at);
  }, [drag, area, at.x, at.y]); // eslint-disable-line react-hooks/exhaustive-deps

  // The background choice, said for a moment under the bar when it changes.
  const [said, setSaid] = useState<string | null>(null);
  useEffect(() => {
    if (!said) return;
    const t = setTimeout(() => setSaid(null), 2200);
    return () => clearTimeout(t);
  }, [said]);
  const toggleBackground = () => {
    const on = !prefs.background;
    setMusicBar({ background: on });
    setSaid(on ? 'Uygulama arka plandayken de çalar' : 'Arka plana geçince bu telefonda susar');
  };
  // Small ↔ whole: the pill keeps the bar's right edge, the bar the pill's (so it stays under the finger's side).
  const resize = (mini: boolean) => {
    const right = drag.now.x + w;
    const nw = mini ? pillW : Math.min(win.width - 16, BAR_MAX_W);
    const nh = mini ? PILL_H : BAR_H;
    const p = clampBar({ x: right - nw, y: drag.now.y }, barArea(win.width, insets.top, floor, nw, nh));
    setMusicBar({ mini, at: { x: Math.round(p.x), y: Math.round(p.y) } });
  };

  const lowerBtn = canControl && onLower && (
    <Pressable
      onPress={onLower}
      hitSlop={6}
      style={[s.round, lowered && s.roundOn]}
      accessibilityRole="button"
      accessibilityLabel={lowered ? 'Odadaki müziğin sesini geri aç' : 'Konuşmak için odadaki müziği kıs'}
    >
      <Ionicons name={lowered ? 'volume-low' : 'volume-high'} size={17} color="#fff" />
    </Pressable>
  );

  if (!track) return null;
  const style = [s.float, { width: w, transform: drag.xy.getTranslateTransform() }];
  if (prefs.mini)
    return (
      <Animated.View {...drag.pan.panHandlers} style={style} testID="music-pill">
        <View style={[s.pill, { height: PILL_H }]}>
          <Pressable onPress={() => resize(false)} hitSlop={6} style={s.corner} accessibilityRole="button" accessibilityLabel={`Müzik çubuğunu büyüt. Çalan parça: ${track.title}`}>
            <Ionicons name="expand" size={15} color="#fff" />
          </Pressable>
          {canControl ? (
            <>
              {lowerBtn}
              <Pressable onPress={onToggle} hitSlop={6} style={[s.round, music.playing && s.roundOn]} accessibilityRole="button" accessibilityLabel={music.playing ? 'Müziği durdur' : 'Müziğe devam et'}>
                <Ionicons name={music.playing ? 'pause' : 'play'} size={17} color="#fff" />
              </Pressable>
              <Pressable onPress={onClose} hitSlop={6} style={s.round} accessibilityRole="button" accessibilityLabel="Müziği kapat">
                <Ionicons name="close" size={18} color="#fff" />
              </Pressable>
            </>
          ) : (
            <Pressable onPress={onOpen} hitSlop={6} style={[s.round, music.playing && s.roundOn]} accessibilityRole="button" accessibilityLabel={`Çalan parça: ${track.title}. Müziği aç`}>
              <Ionicons name={music.playing ? 'musical-notes' : 'pause'} size={16} color="#fff" />
            </Pressable>
          )}
        </View>
      </Animated.View>
    );
  return (
    <Animated.View {...drag.pan.panHandlers} style={style} testID="music-bar">
      <View style={[s.bar, { height: BAR_H }]}>
        <Pressable onPress={() => resize(true)} hitSlop={6} style={s.corner} accessibilityRole="button" accessibilityLabel="Müzik çubuğunu küçült">
          <Ionicons name="contract" size={15} color="#fff" />
        </Pressable>
        {/* Everyone opens the music: the list and their own volume; only the room's staff and DJs change what plays. */}
        <Pressable style={s.middle} onPress={onOpen} accessibilityRole="button" accessibilityLabel={`Çalan parça: ${track.title}. Müziği aç`}>
          <Clock music={music} seconds={track.seconds} title={track.title} by={track.artist} />
        </Pressable>
        <Pressable
          onPress={toggleBackground}
          hitSlop={6}
          style={[s.round, prefs.background && s.roundOn]}
          accessibilityRole="switch"
          accessibilityState={{ checked: prefs.background }}
          accessibilityLabel="Arka planda da çalsın"
        >
          <Ionicons name={prefs.background ? 'headset' : 'headset-outline'} size={16} color="#fff" />
        </Pressable>
        {canControl && (
          <>
            {lowerBtn}
            <Pressable onPress={onToggle} hitSlop={6} style={s.round} accessibilityRole="button" accessibilityLabel={music.playing ? 'Müziği durdur' : 'Müziğe devam et'}>
              <Ionicons name={music.playing ? 'pause' : 'play'} size={17} color="#fff" />
            </Pressable>
            <Pressable onPress={onClose} hitSlop={6} style={s.round} accessibilityRole="button" accessibilityLabel="Müziği kapat">
              <Ionicons name="close" size={18} color="#fff" />
            </Pressable>
          </>
        )}
      </View>
      {said && (
        // Under the bar, or over it when the bar is low (it never lies on the room's controls).
        <View style={[s.said, at.y > floor / 2 ? { bottom: BAR_H + 4 } : { top: BAR_H + 4 }]} pointerEvents="none" accessibilityLiveRegion="polite">
          <Text style={s.saidText}>{said}</Text>
        </View>
      )}
    </Animated.View>
  );
}

/**
 * The title and who plays it, the progress line and the time. When both don't fit, the song's name is cut and the
 * person's stays (owners, 27 Dec 2026). The clock counts here, on its own: the room doesn't redraw each second.
 */
function Clock({ music, seconds, title, by }: { music: MusicState; seconds: number; title: string; by?: string }) {
  const [shown, setShown] = useState({ from: music.position, pos: music.position });
  useEffect(() => {
    const start = Date.now();
    const base = music.position;
    const step = () => setShown({ from: base, pos: music.playing ? base + (Date.now() - start) / 1000 : base });
    const first = setTimeout(step, 0);
    const stop = music.playing ? everyWhileShown(step, 1000) : null;
    return () => {
      clearTimeout(first);
      stop?.();
    };
  }, [music.position, music.playing]);
  const position = Math.min(seconds, shown.from === music.position ? shown.pos : music.position);
  return (
    <View style={{ flexDirection: 'row', alignItems: 'center', gap: 6 }}>
      <View style={{ flex: 1 }}>
        <View style={s.names}>
          <Text style={[s.title, s.song]} numberOfLines={1}>
            🎵 {title}
          </Text>
          {!!by && (
            <Text style={[s.title, s.by]} numberOfLines={1}>
              {` · ${by}`}
            </Text>
          )}
        </View>
        <View style={s.line}>
          <View style={{ height: 3, backgroundColor: colors.primary, width: `${(position / seconds) * 100}%` }} />
        </View>
      </View>
      <Text style={s.time}>
        {mmss(position)}/{mmss(seconds)}
      </Text>
    </View>
  );
}

// The dark surface follows my tone (theme tonedSheet), like the rest of the room's chrome.
const s = tonedSheet({
  float: { position: 'absolute', left: 0, top: 0, zIndex: 30, elevation: 30 },
  bar: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 6,
    paddingLeft: 6,
    paddingRight: 8,
    borderRadius: 14,
    backgroundColor: 'rgba(10,12,30,0.82)',
    borderWidth: StyleSheet.hairlineWidth,
    borderColor: 'rgba(255,255,255,0.18)',
    ...(Platform.OS === 'web' ? { boxShadow: '0 4px 14px rgba(0,0,0,0.35)' } : { shadowColor: '#000', shadowOpacity: 0.35, shadowRadius: 8, shadowOffset: { width: 0, height: 3 } }),
  },
  pill: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    paddingHorizontal: 5,
    borderRadius: 999,
    backgroundColor: 'rgba(10,12,30,0.82)',
    borderWidth: StyleSheet.hairlineWidth,
    borderColor: 'rgba(255,255,255,0.18)',
  },
  corner: { width: 26, height: 26, borderRadius: 8, alignItems: 'center', justifyContent: 'center', backgroundColor: 'rgba(255,255,255,0.12)' },
  middle: { flex: 1, minWidth: 0 },
  round: { width: 30, height: 30, borderRadius: 15, alignItems: 'center', justifyContent: 'center' },
  roundOn: { backgroundColor: colors.primary },
  names: { flexDirection: 'row' },
  title: { color: '#fff', fontSize: 12, fontWeight: '700' },
  song: { flexShrink: 1 },
  // A very long name leaves some room for the song's.
  by: { flexShrink: 0, maxWidth: '70%' },
  line: { height: 3, backgroundColor: 'rgba(255,255,255,0.15)', borderRadius: 2, marginTop: 4, overflow: 'hidden' },
  time: { color: 'rgba(255,255,255,0.7)', fontSize: 11 },
  said: { position: 'absolute', alignSelf: 'center', paddingHorizontal: 10, paddingVertical: 4, borderRadius: 999, backgroundColor: 'rgba(0,0,0,0.7)' },
  saidText: { color: '#fff', fontSize: 11 },
});
