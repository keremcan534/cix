// What floats over the room, each in its own piece over a cell (lib/cell): the flying gifts, the effect on the stage, the
// repeat wheel, and the chat's lines. A gift tap changes several of them a few times a second; each draws only itself,
// not the room with its mics and sheets.
import { memo, useMemo, type ComponentProps } from 'react';
import { AppState, useWindowDimensions } from 'react-native';

import { AnimPlay } from '@/components/fx/anim-player';
import { GiftBursts, GiftFlights, type Burst, type Flight, type Point } from '@/components/fx/gift-flight';
import { GiftShowFx } from '@/components/fx/gift-show';
import { SeatGiftFx } from '@/components/fx/seat-video';
import { GiftVideoFx, OpeningFx, type giftVideoOf } from '@/components/fx/video-fx';
import { ChatFeed } from '@/components/room/chat-feed';
import { GiftCombo } from '@/components/room/gift-combo';
import { LuckyStrips, type LuckyStrip } from '@/components/room/lucky-banner';
import { GiftAnimation, type ChatMsg } from '@/components/room/parts';
import { RocketShow } from '@/components/room/room-rocket';
import type { Animation } from '@/data/animations';
import type { GiftShow } from '@/data/gift-shows';
import { ME, userById, type Gift } from '@/data/mock';
import { stillWhileAway, useCell, type Cell } from '@/lib/cell';
import { useFxPlaying } from '@/lib/fx-busy';
import { cueCount, cueTo, type Stage } from '@/lib/fx-queue';
import { giftById, useLiveCatalog } from '@/lib/live/catalog-live';
import { luckyGift, useLucky } from '@/lib/lucky';
import { markKeyOf } from '@/lib/live/marks-live';
import { hitMarks } from '@/lib/mark-store';
import { mentionsIn, type MentionMark } from '@/lib/mention-chip';
import type { RocketPlay } from '@/lib/rocket-stage';
import type { Box } from '@/lib/seat-fx';

/** A global gift sent in another room: its people as announced (one may be hidden); it plays without sound. */
type AwayNames = { from: string; to: string };
/**
 * What a stage cue (lib/fx-queue) draws: a gift's video, a big gift's show, the other gifts' pop, a full-screen Hareketli,
 * the Oda roketi's launch and winners (lib/rocket-stage).
 */
export type StagePlay =
  | { kind: 'video'; gift: Gift; media: NonNullable<ReturnType<typeof giftVideoOf>>; away?: AwayNames }
  | { kind: 'show'; gift: Gift; show: GiftShow; away?: AwayNames }
  | { kind: 'pop'; gift: Gift; away?: AwayNames }
  | { kind: 'anim'; anim: Animation; origin: Point | null }
  | RocketPlay;
/** The repeat wheel's send (components/room/gift-combo): this gift, this count, to each of these people. `lucky`: a
 *  Şanslı package (lib/lucky), sent again as one. */
export type ComboSpec = { giftId: string; to: string[]; each: number; lucky?: boolean };
export type Combo = ComboSpec & { count: number; key: number };

/** The show in the middle before a send's copies fly, and the copies on their way to the seats. */
export const GiftAir = memo(function GiftAir({ bursts, flights }: { bursts: Cell<Burst[]>; flights: Cell<Flight[]> }) {
  const b = useCell(bursts);
  const f = useCell(flights);
  useFxPlaying(b.length > 0 || f.length > 0);
  return (
    <>
      {b.length > 0 && <GiftBursts bursts={b} onDone={(k) => bursts.set((l) => l.filter((x) => x.key !== k))} />}
      {f.length > 0 && <GiftFlights flights={f} onDone={(k) => flights.set((l) => l.filter((x) => x.key !== k))} />}
    </>
  );
});

/** The Şanslı sends' strips: a long combo counts up on its strip several times a second. */
export const LuckyAir = memo(function LuckyAir({ strips, under, bottom }: { strips: Cell<LuckyStrip[]>; under?: boolean; bottom?: number }) {
  const list = useCell(strips);
  if (!list.length) return null;
  return <LuckyStrips strips={list} under={under} bottom={bottom} onDone={(k) => strips.set((l) => l.filter((x) => x.key !== k))} />;
});

/** Whether a stage play goes under the room's mics and chat: a gift's video marked so (Oynatma katmanı), not one over its receivers. */
export const playsBack = (p: StagePlay) => p.kind === 'video' && p.media.back === true && !p.media.seat;
/**
 * The effect on the stage (lib/fx-queue): one at a time, each to its end. Drawn twice in the room: `layer` 'back' over
 * its background, under its mics and chat (only the gifts' videos marked so), and 'front' over everything (the rest).
 * The queue is one: a back clip still waits for the effect before it, and the next waits for it.
 * `boxOf`: where a person's photo is on the screen (null: not on a mic), for a gift that plays over its receivers.
 */
export const StageFx = memo(function StageFx({ stage, muted, still, lite, onDone, boxOf, layer = 'front' }: { stage: Cell<Stage<StagePlay>>; muted: boolean; still: boolean; lite: boolean; onDone: (key: string) => void; boxOf?: (uid: string) => Promise<Box | null>; layer?: 'front' | 'back' }) {
  const now = useCell(stage, nowOf);
  const win = useWindowDimensions();
  const cue = now && playsBack(now.payload) === (layer === 'back') ? now : null;
  useFxPlaying(!!cue);
  if (!cue) return null;
  const p = cue.payload;
  const done = () => onDone(cue.key);
  if (p.kind === 'anim') return <AnimPlay key={cue.key} anim={p.anim} origin={p.origin} screen={win} lite={lite} onDone={done} />;
  if (p.kind === 'rocket') return <RocketShow key={cue.key} news={p.news} then={p.paid} still={still} muted={muted} onDone={done} />;
  const to = cueTo(cue);
  const play = {
    key: cue.key,
    gift: p.gift,
    fromName: p.away ? p.away.from : cue.from === 'me' ? ME.name : userById(cue.from).name,
    toText: p.away ? p.away.to : to.length > 1 ? `${to.length} kişi` : to[0] === 'me' ? ME.name : to[0] ? userById(to[0]).name : '',
    count: cueCount(cue),
  };
  if (p.kind === 'video') {
    // The mark this gift leaves lands as it hits (lib/mark-store holdMarks); at the latest when the video is over.
    const hit = () => hitMarks(p.gift.id, to.map(markKeyOf));
    const over = p.media.seat && !p.away ? () => (hit(), done()) : done;
    const middle = (hold: boolean) => <GiftVideoFx media={p.media} fromName={play.fromName} toText={play.toText} giftName={p.gift.name} count={play.count} muted={muted || !!p.away} hold={hold} onHit={p.away ? undefined : hit} onDone={over} />;
    return (
      <OpeningFx key={cue.key} media={p.media} muted={muted || !!p.away}>
        {(hold) => (p.media.seat && !p.away && boxOf ? <SeatGiftFx media={p.media} to={to} boxOf={boxOf} muted={muted} hold={hold} onHit={hit} onDone={over} middle={middle(hold)} /> : middle(hold))}
      </OpeningFx>
    );
  }
  if (p.kind === 'show') return <GiftShowFx key={cue.key} show={p.show} play={play} lite={lite} onDone={done} />;
  return <GiftAnimation key={cue.key} gift={p.gift} onDone={done} />;
});
const nowOf = (s: Stage<StagePlay>) => s.now;
/** Something big plays (not a standard gift's pop): Dans Pisti waits for it. */
export const bigFxOn = (s: Stage<StagePlay>) => !!s.now && s.now.payload.kind !== 'pop';

/** The repeat wheel after a send. Its price follows the live catalog. */
export const ComboWheel = memo(function ComboWheel({ combo, onPress, onExpire, under }: { combo: Cell<Combo | null>; onPress: () => void; onExpire: () => void; /** The room's games are open: under them (room-games `layer`). */ under?: boolean }) {
  const c = useCell(combo);
  useLiveCatalog();
  useLucky();
  const gift = c ? (c.lucky ? luckyGift(c.giftId) : giftById(c.giftId)) : undefined;
  if (!c || !gift) return null;
  return (
    <GiftCombo
      key={`${c.lucky ? 'lucky' : 'gift'}-${c.giftId}-${c.to.join()}-${c.each}`}
      giftId={c.giftId}
      emoji={gift.emoji}
      name={gift.name}
      price={gift.price * c.each * c.to.length}
      count={c.count}
      restartKey={c.key}
      onPress={onPress}
      onExpire={onExpire}
      under={under}
    />
  );
});

export const appAway = () => AppState.currentState === 'background';
export const onAppChange = (listener: () => void) => {
  const sub = AppState.addEventListener('change', listener);
  return () => sub.remove();
};

/**
 * The room's chat over its lines, still while the app is in the background (lib/cell stillWhileAway). `mentions`: only the unseen lines still in the feed (a line buffered offline joins it
 * later). Memoised: the room drawn again for something else (a seat, a gift's effect) doesn't draw the chat's three
 * lists and every line in them; its props are kept values (cells, kept functions).
 */
export const RoomFeed = memo(function RoomFeed({ feed, mentions, ...rest }: { feed: Cell<ChatMsg[]>; mentions: MentionMark[] } & Omit<ComponentProps<typeof ChatFeed>, 'messages' | 'mentions'>) {
  const shown = useMemo(() => stillWhileAway(feed, appAway, onAppChange), [feed]);
  const messages = useCell(shown);
  const chips = useMemo(() => (mentions.length ? mentionsIn(mentions, new Set(messages.map((m) => m.id))) : mentions), [mentions, messages]);
  return <ChatFeed {...rest} messages={messages} mentions={chips} />;
});
