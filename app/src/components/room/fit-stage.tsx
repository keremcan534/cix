// The room's stage (boards, the shared screen, the mics) over its Balkon bar and chat: the room's top part
// (lib/room-split). The stage doesn't scroll: its mics are sized (lib/seat-fit) for the height the chat leaves them
// in the room as it is with no keyboard up (`box`, from the room's steady height), and the stage is exactly as tall
// as they are, so the chat takes the rest and no empty band opens between them. When even the smallest faces don't
// fit, the chat gives way, down to its least height; only past that (a small phone with many boards on) does the
// stage scroll. A drag of the chat's handle redraws only this part, not the room.
// A board or banner that comes over the mics (music, a poll, a PK's board and the points under the names) adds to the
// stage and the mics keep their sizes: the chat gives way for it. Only when the chat is down to two whole messages
// (lib/room-split CHAT_ROOM) do the faces get smaller.
// The stage's height is a number worked out from the room, never what is left over: a keyboard (the room's own or a
// sheet's), the emoji panel, a note over the controls or the chat itself can't shrink it, cut it or move it. The
// emoji panel (`overlay`) lies over the chat, under the Balkon bar, never over it.
import { useCallback, useEffect, useMemo, useState, type Dispatch, type ReactNode, type SetStateAction } from 'react';
import { LayoutAnimation, PanResponder, ScrollView, View, type LayoutChangeEvent, type StyleProp, type ViewStyle } from 'react-native';

import { STAGE_PAD, fitMics, stageHeight } from '@/lib/room-split';
import { BOARD_GAP, STAGE_HEADROOM as HEADROOM, easedChange, type Fitted } from '@/lib/seat-fit';
import { useSettings } from '@/store';

/** A real change of the mics' sizes (a banner came or went, another layout) glides into place. */
const GLIDE = { duration: 260, update: { type: LayoutAnimation.Types.easeInEaseOut } };
/** A swipe on the stage: points moved before it is one (more up or down than sideways), and to count on release (or
 *  a quick flick). */
const SWIPE_START = 18;
const SWIPE_GO = 70;
const SWIPE_FLING = 0.6;

// The stage reaches HEADROOM up into the header's lower padding (lib/seat-fit STAGE_HEADROOM): with no board over the
// mics, the first row's frames have it above them (their crowns rise above the seat and would be cut by the scroll
// view's edge). A board covers it, so BOARD_GAP is left under the boards instead: the first row has the same room
// either way (lib/stage-rows firstRowRoom).

/** The stage's swipe: made once; it calls the latest handler, and only while the stage doesn't scroll. */
class StageSwipe {
  private on?: (dir: 1 | -1) => void;
  private free = true;
  set(on: ((dir: 1 | -1) => void) | undefined, free: boolean) {
    this.on = on;
    this.free = free;
  }
  readonly pan = PanResponder.create({
    onMoveShouldSetPanResponderCapture: (_, g) => !!this.on && this.free && Math.abs(g.dy) > SWIPE_START && Math.abs(g.dy) > Math.abs(g.dx) * 2,
    onPanResponderRelease: (_, g) => {
      if (Math.abs(g.dy) > SWIPE_GO || Math.abs(g.vy) > SWIPE_FLING) this.on?.(g.dy < 0 ? 1 : -1);
    },
  });
}

const chatInFlow: ViewStyle = { flex: 1, minHeight: 0 };
/** Three of the chat's short typing lines (17 px each) over the lower mics. */
const chatOverMics: ViewStyle = { position: 'absolute', left: 0, right: 0, bottom: 0, height: 64, backgroundColor: 'rgba(12,8,20,0.88)', zIndex: 5 };

const same = (a: Fitted | null, b: Fitted) => !!a && a.face === b.face && a.cols === b.cols && a.height === b.height && a.slot === b.slot && a.host === b.host && a.tile === b.tile;

export function FitStage({
  fit,
  calm,
  pkTop,
  box: steadyBox,
  floor = 0,
  guess,
  top,
  seats,
  balcony,
  chat,
  overlay,
  typing = false,
  onLine,
  under = 0,
  hidden = false,
  onTouchStart,
  onSwipe,
}: {
  /**
   * Sizes the mics for a height; with `like`, in its columns and with faces at most its size;
   * `spare`: what the chat can still give (lib/room-split fitMics). Null: they aren't
   * fitted (the mic strip, a team PK) and the stage is as tall as what it holds.
   */
  fit: ((height: number, like?: Fitted, spare?: number) => Fitted) | null;
  /** While a PK is on: the sizes the mics have without it (no board, no points under the names). They keep them. */
  calm?: ((height: number) => Fitted) | null;
  /** The PK's board, under the other boards. Its height, like every board's, is the chat's to give, not the mics'. */
  pkTop?: ReactNode;
  /**
   * The height the stage, the Balkon bar and the chat share with no keyboard up (lib/room-split steadyBox). 0 until
   * the room is measured: then this part's own height stands in for the first frames.
   */
  box: number;
  /**
   * A stage that isn't fitted (the strip, a team PK's arena) leaves the chat its chosen height and is never made
   * shorter than this while it holds that much.
   */
  floor?: number;
  /** The mics' height before anything is measured (the first frame). */
  guess: number;
  /** Boards and banners above the mics. */
  top: ReactNode;
  /** The mics, with their sizes and whether a board or banner is over them (the first row's room, lib/stage-rows). */
  seats: (fit: Fitted | null, boards: boolean) => ReactNode;
  /** The Balkon bar under the stage: the line the bottom part starts at. */
  balcony: ReactNode;
  /** The chat; it says how tall the person chose it (its basis): the stage leaves it at least that. */
  chat: (onBasis: (px: number) => void) => ReactNode;
  /** A panel opened from the bottom (the emoji panel): it lies over the chat, from the Balkon line down. */
  overlay?: ReactNode;
  /** The room's own keyboard is up: on a short phone the last lines of the chat then lie over the lower mics. */
  typing?: boolean;
  /** The Balkon line: the stage and the Balkon bar's height, from this part's top. */
  onLine?: (px: number) => void;
  /**
   * A game table lies over the room down to here, from this part's top (components/tables/screen): the chat and the
   * emoji panel start under it. The stage keeps its sizes behind it.
   */
  under?: number;
  /** That table is open: the stage stays as it is, unseen (the room draws its first row over the table). */
  hidden?: boolean;
  onTouchStart?: () => void;
  /**
   * A clear up or down swipe on the stage (1: up, -1: down): another room (owners, 21 Nov 2026). Only while the stage
   * doesn't scroll (its mics fit); a tap on a mic is still a tap, and the chat scrolls as before.
   */
  onSwipe?: (dir: 1 | -1) => void;
}) {
  // This part as laid out (for the first frames), the stage as drawn, the Balkon bar, the boards, the mics as drawn,
  // the chat's basis.
  const [own, setOwn] = useState(0);
  const [stageH, setStageH] = useState(0);
  const [bar, setBar] = useState(0);
  const [topH, setTopH] = useState(0);
  const [drawn, setDrawn] = useState(0);
  const [basis, setBasis] = useState(-1);
  // A change of a point or less is kept out: on a phone whose scale isn't a whole number (Xiaomi Redmi Note 13: 2.75)
  // the stage's height, worked out from these, lands between two pixels, and each measure moved it back and forth,
  // so the mics, the Balkon bar and the tabs shook without end. The first measure (from 0) always counts.
  const measure = (set: Dispatch<SetStateAction<number>>) => (e: LayoutChangeEvent) => {
    const n = Math.round(e.nativeEvent.layout.height);
    set((was) => (was > 0 && n > 0 && Math.abs(n - was) <= 1 ? was : n));
  };

  const box = steadyBox > 0 ? steadyBox : own;
  const known = box > 0 && basis >= 0;
  // Boards over the mics (measured: several of them draw nothing at times), and the gap left under them.
  const boards = topH > 0;
  const boardsH = boards ? topH + BOARD_GAP : 0;
  // The mics keep the sizes they have in the room with no boards and no PK; the boards take from the chat.
  const next = !fit ? null : !known ? fit(guess) : fitMics(fit, calm, box, bar, basis, boardsH);
  // The sizes the mics are drawn with, replaced only when they change, so a drag of the chat's handle doesn't draw
  // every mic again for every pixel.
  const { reduceMotion } = useSettings();
  const [shown, setShown] = useState(next);
  if (next && !same(shown, next)) {
    if (shown && !reduceMotion && easedChange(shown, next)) LayoutAnimation.configureNext(GLIDE);
    setShown(next);
  }
  const fitted = fit ? (shown ?? next) : null;
  // Redrawn with the boards' coming or going in the same pass as the sizes they change (fitMics measures them too).
  const seatsNode = useMemo(() => seats(fitted, boards), [seats, fitted, boards]);
  // The same function each time, so the chat (memoised, components/room/room-air RoomFeed) isn't drawn again for it.
  const onBasis = useCallback((px: number) => setBasis(Math.round(px)), []);
  const chatNode = useMemo(() => chat(onBasis), [chat, onBasis]);

  // What the stage holds: the boards and the mics (as fitted, or as drawn when they are taller or not fitted).
  const holds = boardsH + Math.max(fitted?.height ?? 0, drawn) + STAGE_PAD;
  const height = known && (fitted || drawn > 0) ? (fitted ? stageHeight(holds, box, bar) : stageHeight(holds, box, bar, basis, floor)) : null;
  const style: StyleProp<ViewStyle> = height !== null ? { height: height + HEADROOM, marginTop: -HEADROOM, flexGrow: 0, flexShrink: 0 } : { marginTop: -HEADROOM, flexGrow: 0, flexShrink: 1 };
  const line = stageH > 0 ? stageH - HEADROOM + bar : 0;
  // Mics hidden under the Balkon bar: the scroll bar stays in sight, so people can tell the stage scrolls.
  const scrolls = height !== null && holds > height;
  // Typing on a short phone: the keyboard leaves the chat no line under the Balkon bar. The mics don't move, so the
  // chat's last lines lie over their lower part, and nothing of the stage shows through the field's buttons.
  // Under an open game table they lie over nothing but start at its lower edge.
  const from = Math.max(line, under);
  const squeezed = typing && own > 0 && own - from < 60;
  // The swipe: read through a ref, so the responder made once always calls the latest handler.
  const [swipe] = useState(() => new StageSwipe());
  useEffect(() => swipe.set(onSwipe, !scrolls));
  useEffect(() => {
    if (line > 0) onLine?.(line);
  }, [line, onLine]);
  return (
    <View style={[{ flex: 1 }, squeezed && { overflow: 'hidden' }]} onLayout={measure(setOwn)}>
      <ScrollView style={hidden ? [style, { opacity: 0 }] : style} accessibilityElementsHidden={hidden} importantForAccessibility={hidden ? 'no-hide-descendants' : 'auto'} onLayout={measure(setStageH)} onTouchStart={onTouchStart} scrollEnabled={scrolls || !onSwipe} contentContainerStyle={{ paddingTop: HEADROOM, paddingBottom: STAGE_PAD, flexGrow: 1 }} showsVerticalScrollIndicator={scrolls} persistentScrollbar={scrolls} alwaysBounceVertical={false}>
        <View style={{ flexGrow: 1 }} {...swipe.pan.panHandlers}>
        <View onLayout={measure(setTopH)}>
          {top}
          {pkTop}
        </View>
        {boards && <View style={{ height: BOARD_GAP }} />}
        {/* Centred when the stage is taller than they are; measured as they are, not as the room around them. */}
        <View style={{ flexGrow: 1, justifyContent: 'center' }}>
          <View onLayout={measure(setDrawn)}>{seatsNode}</View>
        </View>
        </View>
      </ScrollView>
      <View onLayout={measure(setBar)}>{balcony}</View>
      {/* Always this wrapper, so the chat keeps its lists and reading position when it moves over the mics. */}
      <View style={squeezed ? chatOverMics : [chatInFlow, from > line && line > 0 && { marginTop: from - line }]}>{chatNode}</View>
      {overlay ? <View style={{ position: 'absolute', left: 0, right: 0, bottom: 0, top: from }}>{overlay}</View> : null}
    </View>
  );
}
