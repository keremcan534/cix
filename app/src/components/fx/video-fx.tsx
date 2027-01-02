// Full-screen transparent videos for some gifts and entry effects (modules/similar-alpha-video): each MP4 is stacked,
// the picture in its top half and its alpha in the bottom half (scripts/alpha-stack.sh), cut out of the black-ground
// videos the designer delivered, with their sound. The clips come from the server and are kept on the phone
// (lib/fx-videos; server/api/fx.mjs says which gift plays which), so a new gift video doesn't make the app bigger.
// Never takes touches; it ends itself when the clip ends, or after a safety timeout when the player can't start.
// Phones with the module only: the web build and an older APK keep the code-drawn effects (giftVideoOf /
// entryVideoOf say null there), and so does a phone that hasn't downloaded that clip yet.
import { useEffect, useRef, useState, type ReactNode } from 'react';
import { Animated, AppState, Easing, Image, Platform, StyleSheet, View, type LayoutChangeEvent, type TextStyle } from 'react-native';

import { Text } from '@/components/text';
import type { EntryFx } from '@/components/fx/entry';
import { useFxPlaying } from '@/lib/fx-busy';
import { fetchIcons, iconOrder } from '@/lib/gift-icons';
import { fxMedia, fxMediaKept, resumeFx, setFxVideos, warmFx, type FxMedia } from '@/lib/fx-videos';
import { fxSafetyMs } from '@/lib/fx-videos-core';
import { hitAt } from '@/lib/seat-fx';
import { plateLayout, plateText, type Plate } from '@/lib/shop-live-core';
import { remoteIconOf, roomGiftShelf, useLiveCatalog } from '@/lib/live/catalog-live';
import { useSettings } from '@/store';

import { AlphaVideoView, alphaVideoAvailable } from '../../../modules/similar-alpha-video';

export type { FxMedia };

/**
 * Whether this phone's player has shown it can play the clips. The iPhone's player (modules/similar-alpha-video/ios)
 * had never run on a phone when iPhones got it: a gift whose clip didn't play showed nothing at all. After
 * VIDEO_FAILS clips in a row that failed (an error, or never ready), this run draws the gifts' and entries' own
 * effects instead; a clip that plays clears the count.
 */
const VIDEO_FAILS = 2;
let videoFails = 0;
const videosWork = () => alphaVideoAvailable && videoFails < VIDEO_FAILS;

/** Another player of the clips (components/fx/seat-video) had one ready, or none of its own played. */
export const videoPlayed = () => void (videoFails = 0);
export const videoFailed = () => void (videoFails += 1);

/** A gift picked in a gift box: its clip comes now if it isn't on the phone yet (lib/fx-videos warmFx). */
export const warmGiftVideo = (giftId: string) => {
  if (videosWork()) warmFx('gift', giftId);
};
/** The video a gift plays instead of its show or animation (by gift id, data/mock GIFTS), when it's on the phone. */
export const giftVideoOf = (giftId?: string): FxMedia | null => (videosWork() && giftId ? fxMedia('gift', giftId) : null);
/** The video an entry effect plays under the name banner (by COSMETICS `fx`), when it's on the phone. */
export const entryVideoOf = (fx?: EntryFx): FxMedia | null => (videosWork() && fx ? fxMedia('entry', fx) : null);
/** An entry show's clip: the team's own (Yönetim › Mağaza, fx entry <id>) or the app's entry effect's. */
export const entryClipOf = (show: { fx?: EntryFx; clip?: string }): FxMedia | null =>
  videosWork() ? (show.clip ? fxMedia('entry', show.clip) : show.fx ? fxMedia('entry', show.fx) : null) : null;
/** The same clip only when it is already on the phone: never starts a download (the person card's entry box). */
export const entryClipKept = (show: { fx?: EntryFx; clip?: string }): FxMedia | null =>
  videosWork() ? (show.clip ? fxMediaKept('entry', show.clip) : show.fx ? fxMediaKept('entry', show.fx) : null) : null;

/** How long the name takes to come in and to go (a plate's `anim`; `none`: at once). */
const PLATE_IN_MS = 350;
const PLATE_OUT_MS = 300;
/** Eight ways round a letter: the outline is the name drawn in its colour this far each way, under the name. */
const AROUND = [[1, 0], [-1, 0], [0, 1], [0, -1], [0.71, 0.71], [-0.71, 0.71], [0.71, -0.71], [-0.71, -0.71]] as const;
/** `#RRGGBB` and an opacity as `#RRGGBBAA`. */
const withAlpha = (hex: string, a: number) => `${hex}${Math.round(a * 255).toString(16).padStart(2, '0')}`;

/**
 * The entering person's name on an entry effect's plate (Yönetim › Mağaza): over the clip, which the player draws
 * aspect-fit in the same box, at the plate's place, one line, smaller for a long name so it stays inside the plate.
 * Drawn in layers laid out alike, so each fits the name the same way: its shadow or glow (the name in that colour
 * with a shadow, padded so Android doesn't cut the shadow off), its outline (eight copies a little off each way), the
 * name; the band behind them hugs the name's measured width. The clip starts as this mounts: the name comes in at the
 * plate's `from` and goes at its `to`; with "hareketi azalt" growing and rising become fading. A plate whose name
 * isn't written draws nothing.
 */
export function PlateName({ name, plate }: { name: string; plate: Plate }) {
  const [box, setBox] = useState<{ w: number; h: number } | null>(null);
  const [line, setLine] = useState<number | null>(null);
  const { reduceMotion } = useSettings();
  const { show, from, to, anim } = plate;
  const [shown] = useState(() => new Animated.Value(from === 0 && anim === 'none' ? 1 : 0));
  useEffect(() => {
    if (!show) return;
    const k = anim === 'none' ? 0 : 1;
    const a = Animated.sequence([
      Animated.delay(from * 1000),
      Animated.timing(shown, { toValue: 1, duration: k * PLATE_IN_MS, easing: Easing.out(Easing.cubic), useNativeDriver: true }),
      ...(to > from ? [Animated.delay(Math.max(0, (to - from) * 1000 - k * PLATE_IN_MS)), Animated.timing(shown, { toValue: 0, duration: k * PLATE_OUT_MS, useNativeDriver: true })] : []),
    ]);
    a.start();
    return () => a.stop();
  }, [shown, show, from, to, anim]);
  const measured = (e: LayoutChangeEvent) => setBox({ w: e.nativeEvent.layout.width, h: e.nativeEvent.layout.height });
  const text = plateText(plate, name);
  const l = box && show ? plateLayout(plate, text, box.w, box.h) : null;
  if (!l) return <View style={StyleSheet.absoluteFill} pointerEvents="none" onLayout={measured} />;

  const fs = l.fontSize;
  const motion = reduceMotion && anim !== 'none' ? 'fade' : anim;
  const base: TextStyle = { color: plate.color, fontSize: fs, fontWeight: plate.bold ? '800' : '500', letterSpacing: plate.spacing * fs, textAlign: 'center' };
  const glow = plate.shadow ? plate.shadow.size * fs : 0;
  const edge = plate.outline ? Math.max(1, plate.outline.size * fs) : 0;
  const band = fs * 1.5;
  const copy = (key: string, style: TextStyle, { pad = 0, dx = 0, dy = 0 } = {}) => (
    <View
      key={key}
      style={[s.layer, pad ? { left: -pad, right: -pad, top: -pad, bottom: -pad } : null, dx || dy ? { transform: [{ translateX: dx }, { translateY: dy }] } : null]}
      accessibilityElementsHidden
      importantForAccessibility="no-hide-descendants">
      <Text numberOfLines={1} adjustsFontSizeToFit minimumFontScale={0.4} style={[base, style, pad ? { padding: pad } : null]}>
        {text}
      </Text>
    </View>
  );
  return (
    <View style={StyleSheet.absoluteFill} pointerEvents="none" onLayout={measured}>
      <Animated.View
        style={{
          position: 'absolute',
          left: l.cx - l.width / 2,
          top: l.cy - fs,
          width: l.width,
          height: fs * 2,
          opacity: shown,
          transform:
            motion === 'zoom'
              ? [{ scale: shown.interpolate({ inputRange: [0, 1], outputRange: [0.5, 1] }) }]
              : motion === 'rise'
                ? [{ translateY: shown.interpolate({ inputRange: [0, 1], outputRange: [fs, 0] }) }]
                : [],
        }}>
        {plate.back && line !== null && (
          <View style={[StyleSheet.absoluteFill, s.center]}>
            <View style={{ width: line + fs, height: band, borderRadius: band / 2, backgroundColor: withAlpha(plate.back.color, plate.back.alpha) }} />
          </View>
        )}
        {plate.shadow && copy('glow', { color: plate.shadow.color, textShadowColor: plate.shadow.color, textShadowRadius: glow, textShadowOffset: { width: 0, height: 0 } }, { pad: Math.ceil(glow) })}
        {plate.outline && AROUND.map(([x, y], i) => copy(`edge${i}`, { color: plate.outline!.color }, { dx: x * edge, dy: y * edge }))}
        <View style={s.layer}>
          <Text
            numberOfLines={1}
            adjustsFontSizeToFit
            minimumFontScale={0.4}
            accessibilityLabel={`${name} odaya girdi`}
            onTextLayout={(e) => setLine(e.nativeEvent.lines[0]?.width ?? null)}
            style={base}>
            {text}
          </Text>
        </View>
      </Animated.View>
    </View>
  );
}

/** Keeps the phone's clips in step with the server's list; fetches ahead unless Düşük veri modu is on. Draws nothing. */
const ICONS_AFTER_MS = 4000;
export function FxVideoSync() {
  const catalog = useLiveCatalog();
  const fx = catalog?.fx ?? null;
  const { lowData } = useSettings();
  useEffect(() => {
    if (alphaVideoAvailable) setFxVideos(fx, { prefetch: !lowData });
  }, [fx, lowData]);
  // The gift box's icons, after the first screen has had its own pictures.
  useEffect(() => {
    if (!catalog || lowData || Platform.OS === 'web') return;
    const t = setTimeout(() => void fetchIcons(iconOrder(roomGiftShelf(catalog), (id) => remoteIconOf(id, catalog)), (u) => Image.prefetch(u)), ICONS_AFTER_MS);
    return () => clearTimeout(t);
  }, [catalog, lowData]);
  useEffect(() => {
    const sub = AppState.addEventListener('change', (s) => {
      if (s === 'active') resumeFx();
    });
    return () => sub.remove();
  }, []);
  return null;
}

/** A clip whose player hasn't got ready by then is given up on (the next effect comes). */
const START_TIMEOUT_MS = 6000;

/** How long before an opening's end the gift's own video is made ready behind it, so it starts as the opening goes. */
const READY_AHEAD_MS = 700;
/**
 * A gift's opening video (media.open: over the whole screen, once), then the gift's own: `children(hold)` comes a moment
 * before the opening ends, held on its first frame, and is let go as it ends. No opening: the gift's own at once. Never two
 * playing together, and two players only for that moment.
 */
export function OpeningFx({ media, muted, children }: { media: FxMedia; muted?: boolean; children: (hold: boolean) => ReactNode }) {
  const [at, setAt] = useState<'open' | 'near' | 'over'>(media.open ? 'open' : 'over');
  return (
    <>
      {at !== 'open' && children(at === 'near')}
      {at !== 'over' && media.open && (
        <VideoFx media={media.open} muted={muted} hitMs={Math.max(0, media.open.ms - READY_AHEAD_MS)} onHit={() => setAt((x) => (x === 'open' ? 'near' : x))} onDone={() => setAt('over')} />
      )}
    </>
  );
}

/**
 * `onHit`: `hitMs` into the clip; for a gift of its receivers' (media.seat) played here in the middle that is when it hits
 * (lib/seat-fx hitAt). `hold`: ready on its first frame, not started (OpeningFx).
 */
export function VideoFx({ media, muted = true, hold = false, hitMs = media.seat ? hitAt(media.ms, media.seat.hit) : null, onHit, onDone, children }: { media: FxMedia; muted?: boolean; hold?: boolean; hitMs?: number | null; onHit?: () => void; onDone: () => void; children?: ReactNode }) {
  const done = useRef(onDone);
  const hit = useRef(onHit);
  useEffect(() => {
    done.current = onDone;
    hit.current = onHit;
  });
  useFxPlaying();
  // The clip waits, paused on its first frame, until its player is ready and the screen has drawn two more frames,
  // then plays from the start with its banner. Started as soon as it was ready, a clip opening on a busy screen (a
  // room coming up) ran on unseen while the phone was stuck and showed up halfway through.
  const [set, setSet] = useState(false);
  const playing = set && !hold;
  const live = useRef(true);
  useEffect(
    () => () => {
      live.current = false;
    },
    [],
  );
  useEffect(() => {
    if (!playing || hitMs === null) return;
    const t = setTimeout(() => hit.current?.(), hitMs);
    return () => clearTimeout(t);
  }, [playing, hitMs]);
  const ready = () => {
    videoFails = 0;
    requestAnimationFrame(() => requestAnimationFrame(() => live.current && setSet(true)));
  };
  const failed = () => {
    // Behind another app the player never gets ready: that says nothing about whether it can.
    if (AppState.currentState === 'active') videoFails += 1;
    done.current();
  };
  // A player that never gets ready, or never ends, still lets the next effect come.
  const safety = playing ? fxSafetyMs(media.ms) : START_TIMEOUT_MS;
  useEffect(() => {
    // Never ready in time counts as a clip that didn't play.
    const t = setTimeout(() => (playing ? done.current() : failed()), safety);
    return () => clearTimeout(t);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [safety]);
  return (
    <View style={StyleSheet.absoluteFill} pointerEvents="none">
      <AlphaVideoView
        source={media.uri}
        paused={!playing}
        muted={muted}
        style={StyleSheet.absoluteFill}
        pointerEvents="none"
        onReady={ready}
        onEnd={() => done.current()}
        onError={failed}
      />
      {playing && children}
    </View>
  );
}

/** A gift's video with a line naming who sent it to whom. */
export function GiftVideoFx({ media, fromName, toText, giftName, count, muted, hold, onHit, onDone }: { media: FxMedia; fromName: string; toText: string; giftName: string; count: number; muted?: boolean; hold?: boolean; onHit?: () => void; onDone: () => void }) {
  return (
    <VideoFx media={media} muted={muted} hold={hold} onHit={onHit} onDone={onDone}>
      <View style={s.banner}>
        <Text style={s.bannerText} numberOfLines={1}>
          {fromName} → {toText} · {giftName}
          {count > 1 ? ` ×${count}` : ''}
        </Text>
      </View>
    </VideoFx>
  );
}

const s = StyleSheet.create({
  layer: { position: 'absolute', left: 0, right: 0, top: 0, bottom: 0, justifyContent: 'center' },
  center: { alignItems: 'center', justifyContent: 'center' },
  banner: { position: 'absolute', top: 120, alignSelf: 'center', maxWidth: '86%', backgroundColor: 'rgba(22,14,18,0.72)', borderRadius: 999, paddingHorizontal: 14, paddingVertical: 6 },
  bannerText: { color: '#FFE7A3', fontWeight: '800', fontSize: 14 },
});
