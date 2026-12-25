// Illustrated avatar frames (one generated sheet, cut and cleaned; see docs). Their measurements (data/frame-art):
// `hole` is the radius of the empty centre as a share of the image width, measured when cutting, so any avatar size
// sits exactly inside the ring; `reach` how far the picture goes from its centre. The art is drawn larger than the
// avatar box and overflows it on purpose; on a seat it stays inside the seat's cell (lib/seat-cell).
import { useCallback, useEffect, useMemo, useState, useSyncExternalStore, type ReactNode } from 'react';
import { Animated, View, type ImageSourcePropType, type ViewStyle } from 'react-native';

import { eventFrameOf } from '@/components/events/event-dress-art';
import { cosmeticById } from '@/data/catalog';
import { FRAME_ART_SIZES, type FrameArtSize } from '@/data/frame-art';
import { ART_BREATHE, artFit, seatArt, seatPhotoDisc, type SeatRoom } from '@/lib/seat-cell';
import { swing, useCycleOn, useSlowCycle, type Cycle } from '@/lib/beat';
import { useInSight } from '@/lib/motion-scope';
import { MOVES_WITH_EXPO_IMAGE, MovingImage } from '@/components/moving-image';
import { useSettings } from '@/store';

/**
 * `sheet`: the app's own moving frame, its frames in one picture (SheetFrame); any number of them play.
 * `motion`: the team's moving frame (an animated WebP, Yönetim › Mağaza) played instead of the still `src`; `at`: where
 * the hole's centre is in the picture when it isn't the middle (a ring under a crown is higher), so the picture is
 * moved to put the hole on the photo.
 */
type Art = FrameArtSize & { src: ImageSourcePropType; glow: string; motion?: { uri: string }; sheet?: ImageSourcePropType; at?: { x: number; y: number } };
/** The smallest photo a moving frame plays round: in a list's small rows the still one is drawn. */
const MOVING_MIN = 48;
/**
 * How many of the team's moving frames (animated files) play at once: every one of them is unpacked a dozen times a second on its own, and a full room of
 * them kept the phone busy with nothing else going on. The others stand by breathing, and take the place of one that goes.
 */
const MOVING_MAX = 6;
const players: object[] = [];
const watchers = new Set<() => void>();
const changed = () => watchers.forEach((w) => w());
const watch = (w: () => void) => {
  watchers.add(w);
  return () => void watchers.delete(w);
};
/** Whether this frame, which wants to play, is among those that do. */
function useMovingPlace(want: boolean) {
  const [me] = useState(() => ({}));
  useEffect(() => {
    if (!want) return;
    players.push(me);
    changed();
    return () => {
      players.splice(players.indexOf(me), 1);
      changed();
    };
  }, [want, me]);
  const among = useCallback(() => {
    const i = players.indexOf(me);
    return i >= 0 && i < MOVING_MAX;
  }, [me]);
  return useSyncExternalStore(watch, among, among) && want;
}
/** A moving frame's sheet (the app's own): its frames in a grid, each 288 px with a clear 2 px round it, 85 ms each. */
const SHEET = { px: 288, gutter: 2, cols: 6, frames: 26, ms: 85 } as const;
/** The latest a sheet counts as on screen, whether iOS said so or not. */
const SHOWN_LATEST_MS = 1_500;
const SHEET_CELL = SHEET.px + 2 * SHEET.gutter;
/** The sheet's steps over one cycle at 1 px a frame side, scaled to the drawn size by the picture's own box. */
const sheetShift = (t: Cycle, frame: number) => {
  const k = frame / SHEET.px;
  const at = Array.from({ length: SHEET.frames }, (_, i) => i);
  const inputRange = at.flatMap((i) => [i / SHEET.frames, (i + 0.999) / SHEET.frames]);
  const out = (f: (i: number) => number) => at.flatMap((i) => [f(i), f(i)]);
  return {
    x: t.interpolate({ inputRange, outputRange: out((i) => -((i % SHEET.cols) * SHEET_CELL + SHEET.gutter) * k), extrapolate: 'clamp' }),
    y: t.interpolate({ inputRange, outputRange: out((i) => -(Math.floor(i / SHEET.cols) * SHEET_CELL + SHEET.gutter) * k), extrapolate: 'clamp' }),
    w: SHEET.cols * SHEET_CELL * k,
    h: Math.ceil(SHEET.frames / SHEET.cols) * SHEET_CELL * k,
  };
};
/**
 * A frame played from its sheet: one picture unpacked once and moved under a window the size of the frame. An animated
 * file is unpacked again for every step, the phone's busiest work in a room of them. All of them step together on the
 * slow clock (lib/beat), one picture a step: on a loop of their own the phone worked on every refresh of the screen, 60 or
 * 120 a second, for a picture that changes 12 times.
 */
function SheetFrame({ sheet, frame, style, onShown }: { sheet: ImageSourcePropType; frame: number; style: ViewStyle; onShown?: () => void }) {
  const t = useSlowCycle(SHEET.frames * SHEET.ms, true);
  const shift = useMemo(() => sheetShift(t, frame), [t, frame]);
  // iPhone sometimes never says a picture has loaded (components/photo): it counts as shown then.
  useEffect(() => {
    if (!onShown) return;
    const late = setTimeout(onShown, SHOWN_LATEST_MS);
    return () => clearTimeout(late);
  }, [onShown]);
  return (
    <View pointerEvents="none" style={[style, { overflow: 'hidden' }]}>
      <Animated.Image source={sheet} fadeDuration={0} onLoad={onShown} style={{ position: 'absolute', left: 0, top: 0, width: shift.w, height: shift.h, transform: [{ translateX: shift.x }, { translateY: shift.y }] }} />
    </View>
  );
}
const made = (id: string, src: ImageSourcePropType, glow: string, sheet?: ImageSourcePropType): Art => ({ ...FRAME_ART_SIZES[id], src, glow, ...(sheet ? { sheet } : {}) });
// Every frame of the app's own moves (cerceveler v4, tools/frames): its sheet plays light running round the ring and over
// its pattern, the gems lighting up in turn; the Rütbe tiers' and the birthday's keep their own motion under it. The
// code-drawn frames (Ses halkası, Yörünge, Aurora, Ateş, Altın Taç) are pictures too now: an older app draws them in
// code (components/fx/frames).
const ART: Record<string, Art> = {
  'fr-silver': made('fr-silver', require('../../../assets/frames/fr-silver.webp'), '#CBD5E1', require('../../../assets/frames/fr-silver-kareler.webp')),
  'fr-frost': made('fr-frost', require('../../../assets/frames/fr-frost.webp'), '#7DD3FC', require('../../../assets/frames/fr-frost-kareler.webp')),
  'fr-rose': made('fr-rose', require('../../../assets/frames/fr-rose.webp'), '#FF6576', require('../../../assets/frames/fr-rose-kareler.webp')),
  'fr-laurel': made('fr-laurel', require('../../../assets/frames/fr-laurel.webp'), '#F6BD60', require('../../../assets/frames/fr-laurel-kareler.webp')),
  'fr-crown-silver': made('fr-crown-silver', require('../../../assets/frames/fr-crown-silver.webp'), '#13D9DF', require('../../../assets/frames/fr-crown-silver-kareler.webp')),
  'fr-crown-gold': made('fr-crown-gold', require('../../../assets/frames/fr-crown-gold.webp'), '#F6BD60', require('../../../assets/frames/fr-crown-gold-kareler.webp')),
  'fr-wing-rose': made('fr-wing-rose', require('../../../assets/frames/fr-wing-rose.webp'), '#FF5FA2', require('../../../assets/frames/fr-wing-rose-kareler.webp')),
  'fr-wing-coral': made('fr-wing-coral', require('../../../assets/frames/fr-wing-coral.webp'), '#FF6576', require('../../../assets/frames/fr-wing-coral-kareler.webp')),
  'fr-wing-sky': made('fr-wing-sky', require('../../../assets/frames/fr-wing-sky.webp'), '#13D9DF', require('../../../assets/frames/fr-wing-sky-kareler.webp')),
  'fr-dogum-kadin': made('fr-dogum-kadin', require('../../../assets/frames/fr-dogum-kadin.webp'), '#FF8FC0', require('../../../assets/frames/fr-dogum-kadin-kareler.webp')),
  'fr-dogum-erkek': made('fr-dogum-erkek', require('../../../assets/frames/fr-dogum-erkek.webp'), '#F6BD60', require('../../../assets/frames/fr-dogum-erkek-kareler.webp')),
  'fr-rutbe-1': made('fr-rutbe-1', require('../../../assets/frames/fr-rutbe-1.webp'), '#FF6576', require('../../../assets/frames/fr-rutbe-1-kareler.webp')),
  'fr-rutbe-2': made('fr-rutbe-2', require('../../../assets/frames/fr-rutbe-2.webp'), '#E8A08C', require('../../../assets/frames/fr-rutbe-2-kareler.webp')),
  'fr-rutbe-3': made('fr-rutbe-3', require('../../../assets/frames/fr-rutbe-3.webp'), '#3B82F6', require('../../../assets/frames/fr-rutbe-3-kareler.webp')),
  'fr-rutbe-4': made('fr-rutbe-4', require('../../../assets/frames/fr-rutbe-4.webp'), '#FF5FA2', require('../../../assets/frames/fr-rutbe-4-kareler.webp')),
  'fr-rutbe-5': made('fr-rutbe-5', require('../../../assets/frames/fr-rutbe-5.webp'), '#F6BD60', require('../../../assets/frames/fr-rutbe-5-kareler.webp')),
  'fr-neon': made('fr-neon', require('../../../assets/frames/fr-neon.webp'), '#13D9DF', require('../../../assets/frames/fr-neon-kareler.webp')),
  'fr-ocean': made('fr-ocean', require('../../../assets/frames/fr-ocean.webp'), '#38BDF8', require('../../../assets/frames/fr-ocean-kareler.webp')),
  'fr-aurora': made('fr-aurora', require('../../../assets/frames/fr-aurora.webp'), '#13D9DF', require('../../../assets/frames/fr-aurora-kareler.webp')),
  'fr-fire': made('fr-fire', require('../../../assets/frames/fr-fire.webp'), '#F97316', require('../../../assets/frames/fr-fire-kareler.webp')),
  'fr-gold': made('fr-gold', require('../../../assets/frames/fr-gold.webp'), '#F6BD60', require('../../../assets/frames/fr-gold-kareler.webp')),
};
/**
 * The team's own frames (Yönetim › Mağaza, data/catalog `remote.art`), made once per picture: reach is the drawn part the
 * server measured (`art.reach`), else the whole picture, from the hole's centre; a moving one has its animated WebP too.
 */
const remote = new Map<string, Art>();
export const frameArtOf = (id?: string): Art | undefined => {
  if (!id) return undefined;
  // A picture the panel gave one of the app's own frames (Yönetim › Mağaza) is drawn in place of the app's.
  if (ART[id] && !cosmeticById(id)?.remote?.art) return ART[id];
  // The room's running event dresses everyone on a mic in its theme's frame (data/event-dress).
  const event = eventFrameOf(id);
  if (event) return event;
  const r = cosmeticById(id)?.remote?.art;
  if (!r) return undefined;
  const at = r.at ?? { x: 0.5, y: 0.5 };
  // How far the picture is really drawn (measured by the server, lib/shop-live-core parseFrameReach); a frame measured
  // before it, or that couldn't be measured, counts as the whole square, as before.
  const reach = r.reach ?? { x: Math.max(at.x, 1 - at.x), top: at.y, bottom: 1 - at.y };
  const key = `${r.url}|${r.hole}|${at.x},${at.y}|${r.motion?.url ?? ''}|${reach.x},${reach.top},${reach.bottom}`;
  let art = remote.get(key);
  if (!art) {
    art = {
      hole: r.hole,
      reach,
      src: { uri: r.url },
      glow: '#F6BD60',
      ...(r.at ? { at: r.at } : {}),
      ...(r.motion ? { motion: { uri: r.motion.url } } : {}),
    };
    remote.set(key, art);
  }
  return art;
};

/** Avatar inside an illustrated frame: soft glow pulse behind, the frame breathes slightly. */
/**
 * `maxScale` caps how far the art may spread beyond the avatar box (1.8 = 40% each side). When a large
 * crown or wings would exceed it, the avatar shrinks inside the box instead, so tight layouts (seats,
 * list rows) don't get covered. `room`: a seat's cell around the box (lib/seat-cell); the art stays inside it
 * whatever its shape, so wide wings or a crown never run over the next seat or the row above, and hanging gems stay
 * behind the seat's own name.
 */
/**
 * `rim`: drawn over the photo inside the hole, under the picture, given the hole's diameter (components/room/parts:
 * the speaking wave of a face wearing a picture frame, so the frame never covers it; components/room/voice-wave).
 */
export function ArtFrame({ art, size, still, maxScale = 1.8, room, rim, children }: { art: Art; size: number; still?: boolean; maxScale?: number; room?: SeatRoom; rim?: (disc: number) => ReactNode; children: ReactNode }) {
  // On a seat the picture keeps to the seat's cell (lib/seat-cell seatArt, its header has the rule): the photo fills
  // the face, or the picture is drawn smaller with its ring over the photo's edge, or the photo shrinks a little under
  // it (`avatar`, centred in the face's box); only as a last resort is the picture cut at the cell's edge. Elsewhere:
  // avatar radius = hole radius (+4% tucked under the ring).
  const seat = room ? seatArt(art, size, room) : null;
  const { frame, avatar } = seat ?? artFit(art, size, maxScale);
  // On a seat the photo shows only inside the picture's hole (lib/seat-cell seatPhotoDisc): a thin ring drawn over a
  // bigger photo would let it show round the ring. Elsewhere the photo is the hole's size already.
  const disc = seat ? seatPhotoDisc(art, frame, avatar) : avatar;
  // A picture that fits only standing still, or is cut, stands still: breathing (or a moving frame's sparkles) would
  // pass the seat's cell or slide the cut edge.
  const calm = !!still || !!seat?.still || !!seat?.clip;
  // A moving frame plays its own animation instead of breathing; "hareketi azalt", "Düşük veri modu" (its file isn't
  // fetched) and a small photo draw the still picture, as an older app does.
  const { lowData } = useSettings();
  // Out of sight (another screen or a full-screen window over it) it rests: the still picture, no breathing.
  const inSight = useInSight();
  const plays = !calm && !lowData && inSight && size >= MOVING_MIN;
  const among = useMovingPlace(!!art.motion && plays);
  const moving = art.sheet ? plays : among;
  // Behind a frame that plays from its sheet only the glow breathes: in the sheet's own steps, so the phone doesn't draw
  // the room again between two pictures for it.
  const t = useCycleOn(!!art.sheet && moving, 3200, !calm);
  const breath = useMemo(() => ({ glow: swing(t, 0.12, 0.4), scale: [{ scale: swing(t, 1, ART_BREATHE) }] }), [t]);
  const inset = (size - avatar) / 2;
  const place = {
    position: 'absolute' as const,
    width: frame,
    height: frame,
    // The hole's centre on the photo's centre (the picture's middle unless `at` says otherwise).
    left: size / 2 - (art.at?.x ?? 0.5) * frame - (seat?.clip ? seat.box.left : 0),
    top: size / 2 - (art.at?.y ?? 0.5) * frame - (seat?.clip ? seat.box.top : 0),
  };
  // iPhone: a moving picture takes a moment to be on screen (up to 1–2 s for several at once), and its place was empty
  // meanwhile: coming back to a room, everyone's photo stood small inside a frame that wasn't there (owners, 24 Dec
  // 2026). The still picture stays until the moving one is drawn. Android draws as before.
  const [shownArt, setShownArt] = useState<Art | null>(null);
  if (!moving && shownArt) setShownArt(null);
  const waits = MOVES_WITH_EXPO_IMAGE && moving && shownArt !== art;
  const onShown = useCallback(() => setShownArt(art), [art]);
  const picture = (
    <>
      {(!moving || waits) && (
        <Animated.Image
          key="still"
          source={art.src}
          resizeMode="contain"
          pointerEvents="none"
          style={{ ...place, transform: calm ? [{ scale: 1 }] : breath.scale }}
        />
      )}
      {moving && art.sheet ? (
        <SheetFrame key="moving" sheet={art.sheet} frame={frame} style={place} onShown={MOVES_WITH_EXPO_IMAGE ? onShown : undefined} />
      ) : moving ? (
        // The moving picture (an animated WebP): iOS plays it only through expo-image (components/moving-image).
        <MovingImage source={art.motion!} key="moving" resizeMode="contain" pointerEvents="none" style={place} onDisplay={onShown} />
      ) : null}
    </>
  );
  const glow = disc * 1.16;
  const shown = (size - disc) / 2;
  return (
    <View style={{ width: size, height: size }}>
      <Animated.View
        pointerEvents="none"
        style={{
          position: 'absolute',
          left: (size - glow) / 2,
          top: (size - glow) / 2,
          width: glow,
          height: glow,
          borderRadius: size,
          backgroundColor: art.glow,
          opacity: calm ? 0.25 : breath.glow,
        }}
      />
      {seat ? (
        // The photo at its size, only its middle (the hole's) showing.
        <View style={{ position: 'absolute', left: shown, top: shown, width: disc, height: disc, borderRadius: disc / 2, overflow: 'hidden' }}>
          <View style={{ position: 'absolute', left: -(avatar - disc) / 2, top: -(avatar - disc) / 2, width: avatar, height: avatar }}>{children}</View>
          {rim?.(disc)}
        </View>
      ) : (
        <View style={{ position: 'absolute', left: inset, top: inset, width: avatar, height: avatar, borderRadius: avatar / 2, overflow: 'hidden' }}>
          {children}
          {rim?.(avatar)}
        </View>
      )}
      {seat?.clip ? (
        <View pointerEvents="none" style={{ position: 'absolute', ...seat.box, overflow: 'hidden' }}>
          {picture}
        </View>
      ) : (
        picture
      )}
    </View>
  );
}
