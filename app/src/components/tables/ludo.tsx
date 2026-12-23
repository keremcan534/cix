// Ludo on this phone: the board as wide as the screen with my colour bottom-left, every player's face, die and waiting
// pieces inside their own base. The server's events are played one after the other: the die is thrown and comes down on its
// number, the piece hops square by square, on a rocket square it becomes a rocket and flies to where the server sent it,
// then a capture. A piece's whole way runs on one clock on the native driver (nothing waits for this screen in between);
// with "Animasyonları azalt" pieces change place at once.
import { memo, useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState, type ReactNode } from 'react';
import { Animated, Easing, Image, Pressable, StyleSheet, View, type ImageSourcePropType } from 'react-native';

import { GOLD, LUDO, TONE } from '@/components/tables/art';
import { Rim, Seat, seatView, useBreath, useTableFx } from '@/components/tables/kit';
import { LudoSounds } from '@/components/tables/ludo-sounds';
import { Text } from '@/components/text';
import { errorHaptic, pressHaptic, successHaptic, tapHaptic } from '@/lib/haptics';
import { playTable } from '@/lib/table-sound';
import { BASE, cornerOf, dieHeight, dropSize, FLIGHT, GRID, HOME, hops, hopSteps, loopPoint, ludoLine, pieceKey, piecePoint, piecesOf, restSpots, rocketFlight, ROCKETS, SAFE, seatColors, SHOW, sizeAt, turnsFor, yardAt, type Point, type Rest, type Track } from '@/lib/tables/ludo';
import { isMyTurn, type LudoEvent, type LudoTable } from '@/lib/tables/view';
import { fonts } from '@/theme';

type Move = (move: Record<string, number | string>) => Promise<boolean>;
/** 'die': thrown; 'go': the piece is on its way; 'fly': as a rocket; 'hit': it took another; 'end': it stands. */
type Playing = { t: LudoTable; stage: 'die' | 'go' | 'fly' | 'hit' | 'end' };
/** Places in squares, so a board of another size needs nothing anew. */
type Values = { x: Animated.Value; y: Animated.Value; scale: Animated.Value; rest: Rest | null };

/** Between two shows: the die is seen back in its place, or a throw that came together with the one before would be no new throw to it. */
const DOWN = 50;
const wait = (ms: number) => new Promise<void>((done) => setTimeout(done, Math.max(0, ms)));
const run = (a: Animated.CompositeAnimation) => new Promise<void>((done) => a.start(() => done()));
const to = (v: Animated.Value, toValue: number, duration: number, easing: (x: number) => number = Easing.inOut(Easing.quad)) => Animated.timing(v, { toValue, duration, easing, useNativeDriver: true });
/** How long a piece's hops take: `each` one, and all. */
const hopping = (e: LudoEvent) => {
  const n = e.from === null || e.to === null ? 0 : hopSteps(e.from, e.via ?? e.to).length;
  const each = e.from === BASE ? SHOW.out : SHOW.hop;
  return { n, each, all: n * each };
};

/** Plays what the server says happened, in order; `playing` is what is being shown now (null: all stands still). */
function usePlay(t: LudoTable, turns: number, still: boolean) {
  const [values] = useState(() => {
    const at = restSpots(piecesOf(t.pub, t.seats.length, t.pieces), t.pieces, turns);
    const map = new Map<string, Values>();
    for (let seat = 0; seat < 4; seat++) {
      for (let index = 0; index < 4; index++) {
        const r = at.get(pieceKey({ seat, index })) ?? { x: 0, y: 0, scale: 1 };
        map.set(pieceKey({ seat, index }), { x: new Animated.Value(r.x), y: new Animated.Value(r.y), scale: new Animated.Value(r.scale), rest: r });
      }
    }
    return map;
  });
  const [playing, setPlaying] = useState<Playing | null>(null);
  const [dice, setDice] = useState<(number | null)[]>(() => t.seats.map((_, i) => (t.pub?.last?.seat === i ? t.pub.last.die : null)));
  // `id`: the show going on; another number tells an old one to stop.
  const show = useRef({ n: null as number | null, turns, queue: [] as LudoTable[], busy: false, id: 0 });

  useLayoutEffect(() => {
    const s = show.current;
    const p = t.pub;
    const glide = (x: LudoTable, before: boolean, ms: number) => {
      for (const [key, r] of restSpots(piecesOf(x.pub, x.seats.length, x.pieces, before), x.pieces, turns)) {
        const v = values.get(key);
        if (!v || (v.rest && v.rest.x === r.x && v.rest.y === r.y && v.rest.scale === r.scale)) continue;
        v.rest = r;
        if (ms) Animated.parallel([to(v.x, r.x, ms), to(v.y, r.y, ms), to(v.scale, r.scale, ms)]).start();
        else {
          v.x.setValue(r.x);
          v.y.setValue(r.y);
          v.scale.setValue(r.scale);
        }
      }
    };
    /** Stops whatever is moving. */
    const calm = () => {
      s.id++;
      s.busy = false;
      for (const v of values.values()) {
        for (const x of [v.x, v.y, v.scale]) x.stopAnimation();
        v.rest = null;
      }
    };
    const play = async (x: LudoTable, gone: () => boolean) => {
      const e = x.pub?.last;
      if (!e) return;
      const began = Date.now();
      let at = 0;
      /** `ms` after the last mark; a late timer isn't added to the next one. */
      const pass = async (ms: number) => {
        at += ms;
        await wait(began + at - Date.now());
        return !gone();
      };
      const mine = e.seat === x.mySeat;
      setPlaying({ t: x, stage: e.rolled ? 'die' : 'go' });
      glide(x, true, 100);
      if (e.rolled) {
        const touch = (mine ? 0 : RISE) + FALL * 0.3;
        if (!(await pass(touch))) return;
        playTable('dice');
        if (!(await pass(SHOW.roll - touch))) return;
        setDice((d) => x.seats.map((_, i) => (i === e.seat ? e.die : (d[i] ?? null))));
      }
      const v = e.piece === null ? undefined : values.get(pieceKey({ seat: e.seat, index: e.piece }));
      if (v && e.piece !== null && e.from !== null && e.to !== null && x.pub) {
        const { n, each } = hopping(e);
        setPlaying({ t: x, stage: 'go' });
        const there = piecePoint(x.pub.colors[e.seat], e.to, e.piece, x.pieces, turns);
        for (let i = 0; i < n; i++) {
          if (!(await pass(each))) return;
          playTable('tile');
          if (i) continue;
          // The Runner is what is seen now: the piece itself waits, unseen, where it will stand.
          v.rest = null;
          v.x.setValue(there.x);
          v.y.setValue(there.y);
          v.scale.setValue(sizeAt(e.to));
        }
        if (e.via !== null) {
          setPlaying({ t: x, stage: 'fly' });
          if (!(await pass(FLIGHT.lift - 80))) return;
          playTable('launch');
          if (!(await pass(FLIGHT.hit - FLIGHT.lift + 80))) return;
          playTable('capture');
          if (mine) tapHaptic();
          if (!(await pass(FLIGHT.end - FLIGHT.hit))) return;
        }
        if (e.captured.length) {
          setPlaying({ t: x, stage: 'hit' });
          playTable('capture');
          if (mine) successHaptic();
          else if (e.captured.some((c) => c.seat === x.mySeat)) errorHaptic();
          await Promise.all(
            e.captured.map((c) => {
              const w = values.get(pieceKey({ seat: c.seat, index: c.piece }));
              const q = piecePoint(x.pub?.colors[c.seat] ?? 0, BASE, c.piece, x.pieces, turns);
              if (!w) return undefined;
              w.rest = null;
              return run(Animated.parallel([to(w.x, q.x, 460, Easing.inOut(Easing.cubic)), to(w.y, q.y, 460, Easing.inOut(Easing.cubic)), Animated.sequence([to(w.scale, 1.8, 200, Easing.out(Easing.quad)), to(w.scale, sizeAt(BASE), 260, Easing.in(Easing.quad))])]));
            }),
          );
          if (gone()) return;
        }
      }
      glide(x, false, 140);
      setPlaying({ t: x, stage: 'end' });
    };
    const pump = async (skipped: boolean) => {
      const id = ++s.id;
      s.busy = true;
      const down = () => wait(DOWN).then(() => s.id === id);
      if (skipped && !(await down())) return;
      for (let x = s.queue.shift(); x; x = s.queue.shift()) {
        await play(x, () => s.id !== id);
        if (s.id !== id) return;
        if (s.queue.length && !(await down())) return;
      }
      s.busy = false;
      setPlaying(null);
    };

    const n = p?.n ?? 0;
    if (still || s.n === null || n < s.n || s.turns !== turns || !p?.last) {
      s.queue = [];
      calm();
      glide(t, false, 0);
      setPlaying(null);
      setDice((d) => t.seats.map((_, i) => (p?.last?.seat === i ? p.last.die : n ? (d[i] ?? null) : null)));
    } else if (n > s.n) {
      s.queue.push(t);
      // Fell behind (the app was away): straight to the newest.
      const skipped = s.queue.length > 2;
      if (skipped) {
        s.queue = [t];
        calm();
        setPlaying((now) => now && { ...now, stage: 'end' });
      }
      if (!s.busy) void pump(skipped);
    }
    s.n = n;
    s.turns = turns;
  }, [t, turns, still, values]);
  useEffect(() => {
    const s = show.current;
    return () => {
      s.id++;
      s.n = null;
      s.busy = false;
    };
  }, []);
  return { values, playing, dice };
}

/**
 * Drawn again only for a new table (its callers keep `onSit` and `onMove` the same). `say`: said over the board before the
 * game starts and while it has nothing to say itself; `middle`: lies across the board's middle before the game starts.
 */
export const LudoBoard = memo(function LudoBoard({ t, onSit, onMove, width, say, middle }: { t: LudoTable; onSit: ((seat: number) => void) | null; onMove: Move; width: number; say?: string; middle?: ReactNode }) {
  const { still, fx } = useTableFx();
  const colors = t.pub?.colors ?? seatColors(t.seats.length);
  const turns = turnsFor(colors[Math.max(0, t.mySeat)] ?? 0);
  const { values, playing, dice } = usePlay(t, turns, still);
  // My throw or choice on its way to the server: the die is thrown at once, and a second tap does nothing.
  const [asking, setAsking] = useState<'roll' | 'pick' | null>(null);
  const cell = (width - 2 * EDGE) / GRID;
  const mine = isMyTurn(t) && !playing && !asking;
  const canRoll = mine && t.pub?.phase === 'roll';
  const choosing = mine && t.pub?.phase === 'move';
  const send = useCallback(
    (what: 'roll' | 'pick', m: Record<string, number | string>) => {
      pressHaptic();
      setAsking(what);
      void onMove(m).finally(() => setAsking(null));
    },
    [onMove],
  );
  const roll = useCallback(() => send('roll', { roll: 1 }), [send]);
  const pick = useCallback((piece: number) => send('pick', { piece }), [send]);

  const e = playing?.t.pub?.last ?? null;
  const away = playing?.stage === 'go' || playing?.stage === 'fly';
  // Whose turn it looks like: while a move is still being shown, it is the mover's.
  const onTurn = e ? e.seat : t.status === 'playing' ? t.turn : -1;
  const pieces = useMemo(() => piecesOf(t.pub, t.seats.length, t.pieces), [t.pub, t.seats.length, t.pieces]);
  const spots = useMemo(() => restSpots(pieces, t.pieces, turns), [pieces, t.pieces, turns]);
  const movable = choosing ? (t.pub?.movable ?? []) : [];
  const breath = useBreath(true, fx, 620, 0.3);
  /** A movable piece's tap area: 44 on the screen, cut short of the next movable one so a tap can't take the wrong piece. */
  const tapOf = (index: number) => {
    const at = spots.get(pieceKey({ seat: t.mySeat, index }));
    if (!at) return cell;
    const room = movable.reduce((r, i) => {
      const o = i === index ? undefined : spots.get(pieceKey({ seat: t.mySeat, index: i }));
      return o ? Math.min(r, Math.max(Math.abs(o.x - at.x), Math.abs(o.y - at.y)) * cell) : r;
    }, 44);
    return Math.max(cell, room) / at.scale;
  };
  const home = (seat: number) => piecesOf((playing?.t ?? t).pub, t.seats.length, t.pieces, !!playing && playing.stage !== 'end').filter((x) => x.seat === seat && x.step === HOME).length;
  const line = canRoll ? 'Zara dokun' : choosing ? 'Oynayacağın pulu seç' : playing ? (playing.stage === 'hit' || playing.stage === 'end' ? ludoLine(playing.t) : '') : ludoLine(t);
  const face = { left: EDGE, top: EDGE, width: cell * GRID, height: cell * GRID };
  return (
    <View>
      <LudoSounds>
        <Text style={l.line} numberOfLines={2} accessibilityLiveRegion="polite">
          {t.status === 'waiting' ? say : line || say}
        </Text>
      </LudoSounds>
      <View style={[l.board, { width, height: width }]}>
        <View style={[l.face, face]}>
          <Ground cell={cell} turns={turns} rockets={t.rockets} />
          {colors.map((color, seat) => {
            const corner = cornerOf(color, turns);
            const at = yardAt(corner);
            const active = seat === onTurn;
            const v = seatView(t, seat);
            return (
              <View key={seat} pointerEvents="box-none" style={{ position: 'absolute', left: at.x * cell, top: at.y * cell, width: cell * 6, height: cell * 6 }}>
                {active && <Animated.View pointerEvents="none" style={[l.lit, { borderRadius: cell * 0.35, borderColor: LIGHT[color], boxShadow: `0 0 ${Math.round(cell * 0.7)}px ${LIGHT[color]}, inset 0 0 ${Math.round(cell * 0.5)}px ${LIGHT[color]}88`, opacity: breath }]} />}
                <View pointerEvents="box-none" style={[l.who, { left: cell * 0.36, top: (dieRow(corner) - 1.85) * cell, height: cell * 3.7 }]}>
                  <Seat v={{ ...v, active, endsAt: playing ? null : v.endsAt, score: home(seat) }} bare size={Math.round(cell * 2.2)} width={Math.round(cell * 3.2)} onSit={onSit} />
                </View>
              </View>
            );
          })}
          {pieces.map((p) => {
            const key = pieceKey(p);
            const v = values.get(key);
            const can = p.seat === t.mySeat && movable.includes(p.index);
            const moving = e?.seat === p.seat && e.piece === p.index;
            return v ? <Disc key={key} v={v} color={p.color} cell={cell} hidden={moving && away} tap={can ? tapOf(p.index) : 0} z={moving ? 30 : can ? 20 : 10} breath={can ? breath : null} index={p.index} onPick={pick} /> : null;
          })}
        </View>
        <Rim corner={CORNER} />
        {/* Over the rim too: a thrown die and a rocket may leave the board. */}
        <View pointerEvents="box-none" style={[l.air, face]}>
          {colors.map((color, seat) => {
            const corner = cornerOf(color, turns);
            const at = yardAt(corner);
            const thrown = playing?.stage === 'die' && e?.seat === seat ? e.die : null;
            const can = canRoll && seat === t.mySeat;
            return (
              <Die
                key={seat}
                x={(at.x + 4.42) * cell}
                y={(at.y + dieRow(corner)) * cell}
                size={cell * 1.8}
                face={dice[seat] ?? null}
                thrown={thrown}
                held={!still && asking === 'roll' && seat === t.mySeat}
                lit={seat === onTurn}
                breath={can ? breath : null}
                fx={fx}
                onPress={can ? roll : null}
              />
            );
          })}
          {away && e && e.piece !== null && playing.t.pub && <Runner key={e.n} e={e} color={playing.t.pub.colors[e.seat]} count={t.pieces} turns={turns} cell={cell} fx={fx} />}
          {playing?.stage === 'hit' && fx && e && e.piece !== null && e.to !== null && playing.t.pub && <Blow key={`blow-${e.n}`} at={piecePoint(playing.t.pub.colors[e.seat], e.to, e.piece, t.pieces, turns)} cell={cell} />}
        </View>
        {middle && (
          <View pointerEvents="box-none" style={[l.middle, { height: cell * 3, marginTop: -cell * 1.5 }]}>
            {middle}
          </View>
        )}
      </View>
    </View>
  );
});

/** Everything that doesn't move: the board's picture turned to my side, stars and rocket squares drawn upright on it. */
const Ground = memo(function Ground({ cell, turns, rockets }: { cell: number; turns: number; rockets: LudoTable['rockets'] }) {
  const side = cell * GRID;
  return (
    <View pointerEvents="none" style={StyleSheet.absoluteFill}>
      <Image source={LUDO.board} fadeDuration={0} style={{ width: side, height: side, transform: [{ rotate: `${turns * 90}deg` }] }} />
      {SAFE.filter((_, i) => i % 2 === 1).map((q) => {
        const p = loopPoint(q, turns);
        const w = cell * 0.74;
        return <Image key={q} source={LUDO.star} fadeDuration={0} style={{ position: 'absolute', left: p.x * cell - w / 2, top: p.y * cell - w / 2, width: w, height: w }} />;
      })}
      {ROCKETS[rockets].map((q) => {
        const p = loopPoint(q, turns);
        const w = cell * 0.92;
        // The rim covers a little of the outermost squares: the rocket is drawn in the middle of what is seen of them.
        const seen = (at: number) => Math.min(GRID - 0.62, Math.max(0.62, at)) * cell - w / 2;
        return <Image key={q} source={LUDO.pad} fadeDuration={0} style={{ position: 'absolute', left: seen(p.x), top: seen(p.y), width: w, height: w }} />;
      })}
    </View>
  );
});

const Disc = memo(function Disc({ v, color, cell, hidden, tap, z, breath, index, onPick }: { v: Values; color: number; cell: number; hidden: boolean; tap: number; z: number; breath: Animated.AnimatedInterpolation<number> | null; index: number; onPick: (index: number) => void }) {
  const unit = cell * 0.96;
  const hit = Math.max(unit, tap);
  const m = useMemo(() => ({ x: Animated.multiply(v.x, cell), y: Animated.multiply(v.y, cell) }), [v, cell]);
  return (
    <Animated.View pointerEvents={tap ? 'auto' : 'none'} style={[l.disc, { width: hit, height: hit, marginLeft: -hit / 2, marginTop: -hit / 2, zIndex: z, opacity: hidden ? 0 : 1, transform: [{ translateX: m.x }, { translateY: m.y }, { scale: v.scale }] }]}>
      <View style={[l.shadow, { width: unit * 0.86, height: unit * 0.86, borderRadius: unit, transform: [{ translateY: unit * 0.1 }] }]} />
      {breath && <Animated.View style={[l.can, { width: unit * 1.24, height: unit * 1.24, borderRadius: unit, opacity: breath }]} />}
      <Image source={LUDO.disc[color]} fadeDuration={0} style={{ width: unit, height: unit }} />
      {tap > 0 && <Pressable onPress={() => onPick(index)} accessibilityRole="button" accessibilityLabel={`${index + 1}. pulu oyna`} style={StyleSheet.absoluteFill} />}
    </Animated.View>
  );
});

/** `clock` read through `k`, `late` ms on and `by` times as large. */
const read = (clock: Animated.Value, k: Track, late = 0, by = 1) => clock.interpolate({ inputRange: k.ms.map((x) => x + late), outputRange: k.v.map((x) => x * by), extrapolate: 'clamp' });
/** `clock` through a few marks. */
const marks = (clock: Animated.Value, late: number, ms: number[], v: number[]) => clock.interpolate({ inputRange: ms.map((x) => x + late), outputRange: v, extrapolate: 'clamp' });
type Mote = { x: number; y: number; dx: number; dy: number; at: number; life: number; size: number; full: number };
/** A picture that comes at `at` ms, grows, drifts and is gone after `life`: a puff of smoke, a flash of light (`cell` its unit). */
const Bloom = memo(function Bloom({ clock, source, m, cell }: { clock: Animated.Value; source: ImageSourcePropType; m: Mote; cell: number }) {
  const w = m.size * cell;
  const s = useMemo(() => {
    const inputRange = [m.at, m.at + m.life];
    return {
      opacity: clock.interpolate({ inputRange: [m.at, m.at + m.life * 0.16, m.at + m.life * 0.45, m.at + m.life], outputRange: [0, m.full, m.full * 0.72, 0], extrapolate: 'clamp' }),
      transform: [
        { translateX: clock.interpolate({ inputRange, outputRange: [m.x * cell, (m.x + m.dx) * cell], extrapolate: 'clamp' }) },
        { translateY: clock.interpolate({ inputRange, outputRange: [m.y * cell, (m.y + m.dy) * cell], extrapolate: 'clamp' }) },
        { scale: clock.interpolate({ inputRange: [m.at, m.at + m.life * 0.4, m.at + m.life], outputRange: [0.3, 0.8, 1.1], extrapolate: 'clamp' }) },
      ],
    };
  }, [clock, m, cell]);
  return <Animated.Image source={source} fadeDuration={0} style={[l.spot, { left: -w / 2, top: -w / 2, width: w, height: w }, s]} />;
});
const light = (p: Point, at: number, life: number, size: number): Mote => ({ x: p.x, y: p.y, dx: 0, dy: 0, at, life, size, full: 1 });
/** Smoke going out all round from `p`. */
const ringOf = (p: Point, at: number, n: number, far: number, life: number): Mote[] =>
  Array.from({ length: n }, (_, i) => {
    const a = (2 * Math.PI * (i + 0.5)) / n;
    return { x: p.x + Math.cos(a) * 0.25, y: p.y + Math.sin(a) * 0.2, dx: Math.cos(a) * far, dy: Math.sin(a) * far * 0.8, at, life, size: 1.15, full: 0.95 };
  });

/** A piece on its way, over everything else: hop by hop, and from a rocket square as a rocket. One clock (ms) moves all of it. */
const Runner = memo(function Runner({ e, color, count, turns, cell, fx }: { e: LudoEvent; color: number; count: number; turns: number; cell: number; fx: boolean }) {
  const [clock] = useState(() => new Animated.Value(0));
  const { each, all } = hopping(e);
  const total = all + (e.via === null ? 0 : FLIGHT.end);
  useEffect(() => {
    const a = to(clock, total, total, Easing.linear);
    a.start();
    return () => a.stop();
  }, [clock, total]);
  const unit = cell * 0.96;
  const m = useMemo(() => {
    const at = (step: number) => piecePoint(color, step, e.piece ?? 0, count, turns);
    const steps = [e.from ?? 0, ...hopSteps(e.from ?? 0, e.via ?? e.to ?? 0)];
    const h = hops(steps.map(at), steps.map(sizeAt), each);
    const lift = read(clock, h.lift);
    return {
      x: read(clock, h.x, 0, cell),
      y: read(clock, h.y, 0, cell),
      scale: read(clock, h.scale),
      rise: read(clock, h.lift, 0, -cell * (e.from === BASE ? 1.1 : 0.62)),
      swell: lift.interpolate({ inputRange: [0, 0.3, 1], outputRange: [0.94, 1.08, 1.22] }),
      shade: lift.interpolate({ inputRange: [0, 1], outputRange: [0.5, 0.22] }),
      // Before the rocket: it draws itself in, then bursts out of its own light.
      charge: marks(clock, all, [0, 110, FLIGHT.turn], [1, 0.82, 1.25]),
      seen: marks(clock, all, [FLIGHT.turn - 30, FLIGHT.turn + 40], [1, 0]),
      from: at(e.via ?? e.to ?? 0),
      end: at(e.to ?? 0),
    };
  }, [clock, e, color, count, turns, cell, each, all]);
  return (
    <View pointerEvents="none" style={StyleSheet.absoluteFill}>
      {e.via !== null && e.to !== null && <Rocket clock={clock} late={all} color={color} from={m.from} to={m.end} gain={e.to - e.via} cell={cell} fx={fx} />}
      <Animated.View style={[l.disc, { width: unit, height: unit, marginLeft: -unit / 2, marginTop: -unit / 2, opacity: e.via === null ? 1 : m.seen, transform: [{ translateX: m.x }, { translateY: m.y }, { scale: m.scale }] }]}>
        <Animated.View style={[l.shadow, { width: unit * 0.86, height: unit * 0.86, borderRadius: unit, opacity: m.shade, transform: [{ translateY: unit * 0.1 }] }]} />
        <Animated.View style={{ width: unit, height: unit, transform: [{ translateY: m.rise }, { scale: m.swell }, { scale: m.charge }] }}>
          <Image source={LUDO.disc[color]} fadeDuration={0} style={l.fill} />
        </Animated.View>
      </Animated.View>
    </View>
  );
});

/** The piece as a rocket, `late` ms into the clock: it trembles, lifts off in its smoke, flies over the board to the marked square and the piece drops out. */
function Rocket({ clock, late, color, from, to: end, gain, cell, fx }: { clock: Animated.Value; late: number; color: number; from: Point; to: Point; gain: number; cell: number; fx: boolean }) {
  const size = cell * 2.5;
  const unit = cell * 0.96;
  const mark = gain > 0 ? '#7BF09B' : '#FF7276';
  const m = useMemo(() => {
    const f = rocketFlight(from, end);
    const flicker = Array.from({ length: Math.floor((FLIGHT.hit - FLIGHT.turn) / 40) }, (_, i) => FLIGHT.turn + 120 + i * 40).filter((x) => x < FLIGHT.hit);
    const power = (ms: number) => (ms < FLIGHT.lift ? 0.25 + 0.4 * ((ms - FLIGHT.turn) / (FLIGHT.lift - FLIGHT.turn)) : 1);
    const at = (k: Track) => read(clock, k, late, cell);
    return {
      x: at(f.x),
      y: at(f.y),
      nose: clock.interpolate({ inputRange: f.nose.ms.map((x) => x + late), outputRange: f.nose.v.map((d) => `${d}deg`), extrapolate: 'clamp' }),
      size: read(clock, f.size, late),
      seen: marks(clock, late, [FLIGHT.turn - 40, FLIGHT.turn + 20, FLIGHT.hit, FLIGHT.hit + 50], [0, 1, 1, 0]),
      flame: marks(clock, late, [FLIGHT.turn + 80, ...flicker, FLIGHT.hit], [0, ...flicker.map((x, i) => power(x) * (i % 2 ? 1.08 : 0.84)), 0.9]),
      shadeX: at(f.ground.x),
      shadeY: at(f.ground.y),
      shade: marks(clock, late, [FLIGHT.turn, FLIGHT.lift, (FLIGHT.lift + FLIGHT.hit) / 2, FLIGHT.hit, FLIGHT.hit + 60], [0, 0.42, 0.16, 0.42, 0]),
      ring: marks(clock, late, [FLIGHT.turn, FLIGHT.turn + 160, FLIGHT.hit - 40, FLIGHT.hit + 80], [0, 1, 1, 0]),
      pulse: marks(clock, late, [0, 1, 2, 3, 4, 5, 6].map((i) => FLIGHT.turn + (i * (FLIGHT.hit - FLIGHT.turn)) / 6), [1.5, 0.94, 1.12, 0.94, 1.12, 0.94, 1.05]),
      tag: marks(clock, late, [FLIGHT.turn, FLIGHT.turn + 160, FLIGHT.end - 160, FLIGHT.end], [0, 1, 1, 0]),
      tagUp: marks(clock, late, [FLIGHT.turn, FLIGHT.turn + 160, FLIGHT.hit, FLIGHT.end], [cell * 0.5, 0, 0, -cell * 0.5]),
      drop: read(clock, dropSize(), late),
      down: marks(clock, late, [FLIGHT.hit, FLIGHT.hit + 40], [0, 1]),
      smoke: [
        // Out from under it, left and right, while it stands and burns.
        ...Array.from({ length: 8 }, (_, i): Mote => ({ x: from.x, y: from.y + 0.75, dx: (i % 2 ? 1 : -1) * (0.75 + (i % 3) * 0.22), dy: 0.1 - (i % 4) * 0.08, at: late + FLIGHT.turn + 170 + i * 62, life: 560, size: 1.35, full: 1 })),
        ...f.puffs.map((p, i): Mote => ({ x: p.x, y: p.y, dx: (i % 2 ? 1 : -1) * 0.16, dy: 0.12, at: late + p.ms, life: 450, size: 1.5 - i * 0.045, full: 0.95 })),
        ...ringOf(end, late + FLIGHT.hit - 10, 8, 1, 390),
      ],
      lights: [light(from, late + FLIGHT.turn - 130, 420, 3.4), light(end, late + FLIGHT.hit - 30, 400, 4)],
    };
  }, [clock, late, from, end, cell]);
  return (
    <>
      <Animated.View style={[l.spot, l.mark, { left: -unit / 2, top: -unit / 2, width: unit, height: unit, borderRadius: unit, borderColor: mark, boxShadow: `0 0 10px 3px ${mark}, inset 0 0 6px 1px ${mark}`, opacity: m.ring, transform: [{ translateX: end.x * cell }, { translateY: end.y * cell }, { scale: m.pulse }] }]} />
      <Animated.View style={[l.spot, l.shade, { left: -cell * 0.6, top: -cell * 0.3, width: cell * 1.2, height: cell * 0.6, borderRadius: cell, opacity: m.shade, transform: [{ translateX: m.shadeX }, { translateY: Animated.add(m.shadeY, cell * 0.8) }] }]} />
      <Animated.View style={[l.spot, l.tag, { left: -TAG / 2, top: -cell * 0.8 - 24, width: TAG, borderColor: mark, opacity: m.tag, transform: [{ translateX: end.x * cell }, { translateY: Animated.add(m.tagUp, end.y * cell) }] }]}>
        <Text style={[l.gain, { color: mark }]}>{gain > 0 ? `+${gain}` : `−${-gain}`}</Text>
      </Animated.View>
      {fx && m.smoke.map((p, i) => <Bloom key={i} clock={clock} source={LUDO.smoke} m={p} cell={cell} />)}
      {fx && m.lights.map((p, i) => <Bloom key={i} clock={clock} source={LUDO.light} m={p} cell={cell} />)}
      <Animated.View style={[l.spot, { left: -size / 2, top: -size / 2, width: size, height: size, opacity: m.seen, transform: [{ translateX: m.x }, { translateY: m.y }, { rotate: m.nose }, { scale: m.size }] }]}>
        <Animated.View style={{ position: 'absolute', left: size * 0.27, top: size * 0.84, width: size * 0.46, height: size * 0.72, transformOrigin: 'top', transform: [{ scaleY: m.flame }] }}>
          <Image source={LUDO.flame} resizeMode="stretch" fadeDuration={0} style={l.fill} />
        </Animated.View>
        <Image source={LUDO.rocket[color]} fadeDuration={0} style={l.fill} />
      </Animated.View>
      <Animated.View style={[l.spot, { left: -unit / 2, top: -unit / 2, width: unit, height: unit, opacity: m.down, transform: [{ translateX: end.x * cell }, { translateY: end.y * cell }, { scale: m.drop }] }]}>
        <View style={[l.shadow, { left: unit * 0.07, top: unit * 0.17, width: unit * 0.86, height: unit * 0.86, borderRadius: unit }]} />
        <Image source={LUDO.disc[color]} fadeDuration={0} style={l.fill} />
      </Animated.View>
    </>
  );
}

/** Where a piece was taken: a flash and smoke all round. */
const Blow = memo(function Blow({ at, cell }: { at: Point; cell: number }) {
  const [clock] = useState(() => new Animated.Value(0));
  const [motes] = useState(() => ringOf(at, 0, 8, 1.1, SHOW.capture - 20));
  const [flash] = useState(() => light(at, 0, 380, 3.8));
  useEffect(() => {
    const a = to(clock, SHOW.capture, SHOW.capture, Easing.linear);
    a.start();
    return () => a.stop();
  }, [clock]);
  return (
    <View pointerEvents="none" style={StyleSheet.absoluteFill}>
      {motes.map((m, i) => (
        <Bloom key={i} clock={clock} source={LUDO.smoke} m={m} cell={cell} />
      ))}
      <Bloom clock={clock} source={LUDO.light} m={flash} cell={cell} />
    </View>
  );
});

/** Pictures in a row of the rolling die, and how much of its picture a die at rest fills. */
const SHOTS = 16;
const FILL = 0.6;
/** A throw (ms): up out of its place, one turn of the endless tumble, and down onto its number; together under SHOW.roll. */
const RISE = 240;
const SPIN = 380;
const FALL = 660;
const FALLING = Array.from({ length: 34 }, (_, i) => i / 33);
/** Counts the pictures 0…15 one by one: no half of the next one is ever seen. */
const shots = (v: Animated.Value, ms: number) => to(v, SHOTS - 1, ms, (u) => Math.min(SHOTS - 1, Math.floor(u * SHOTS)) / (SHOTS - 1));

/** A player's die, a real one in three dimensions: thrown up when it is tapped, tumbling until the server's number is here, then down on it. */
const Die = memo(function Die({ x, y, size, face, thrown, held, lit, breath, fx, onPress }: { x: number; y: number; size: number; face: number | null; /** The number it is coming down on. */ thrown: number | null; /** Tapped; its number isn't known yet. */ held: boolean; lit: boolean; breath: Animated.AnimatedInterpolation<number> | null; fx: boolean; onPress: (() => void) | null }) {
  const [v] = useState(() => ({ rise: new Animated.Value(0), fall: new Animated.Value(0), shot: new Animated.Value(0) }));
  const [fall, setFall] = useState<'before' | 'now' | 'done'>('before');
  const began = useRef(0);
  const up = held || thrown !== null;
  const look = !up || fall === 'done' ? 'rest' : fall === 'now' ? 'fall' : 'spin';
  useLayoutEffect(() => {
    if (!up) return;
    began.current = Date.now();
    v.fall.setValue(0);
    const rise = to(v.rise, 1, RISE, Easing.out(Easing.cubic));
    // On a phone the loop goes round from where the value stands; the throw before left it on the last picture.
    v.shot.setValue(0);
    const spin = Animated.loop(shots(v.shot, SPIN));
    rise.start();
    spin.start();
    return () => {
      rise.stop();
      spin.stop();
      v.rise.setValue(0);
      v.fall.setValue(0);
      setFall('before');
    };
  }, [up, v]);
  useEffect(() => {
    if (thrown === null) return;
    const parts: Animated.CompositeAnimation[] = [];
    const x = setTimeout(
      () => {
        v.shot.stopAnimation();
        v.shot.setValue(0);
        setFall('now');
        parts.push(shots(v.shot, FALL), to(v.fall, 1, FALL, Easing.linear));
        parts[0].start();
        parts[1].start(({ finished }) => finished && setFall('done'));
      },
      Math.max(0, began.current + RISE - Date.now()),
    );
    return () => {
      clearTimeout(x);
      for (const p of parts) p.stop();
    };
  }, [thrown, v]);

  const w = size / FILL;
  const shown = thrown ?? face ?? 6;
  const m = useMemo(() => {
    const inputRange = FALLING;
    const high = Animated.multiply(v.rise, v.fall.interpolate({ inputRange, outputRange: FALLING.map(dieHeight) }));
    // Pressed flat for a moment at each touch.
    const flat = v.fall.interpolate({ inputRange: [0, 0.32, 0.37, 0.46, 0.63, 0.67, 0.74, 1], outputRange: [1, 1.04, 0.86, 1, 1, 0.94, 1, 1] });
    return {
      up: Animated.multiply(high, -size * 1.15),
      // Thrown from the player's hand: it comes down beside its place and rolls into it.
      side: Animated.multiply(v.rise, v.fall.interpolate({ inputRange: [0, 0.36, 0.66, 0.84, 1], outputRange: [-size * 0.62, -size * 0.34, -size * 0.1, 0, 0] })),
      scale: high.interpolate({ inputRange: [0, 1], outputRange: [1, 1.5] }),
      flat,
      wide: flat.interpolate({ inputRange: [0.86, 1, 1.04], outputRange: [1.1, 1, 0.98] }),
      shade: high.interpolate({ inputRange: [0, 1], outputRange: [0.55, 0.2] }),
      shadeSize: high.interpolate({ inputRange: [0, 1], outputRange: [1, 0.72] }),
      shot: Animated.multiply(v.shot, -w),
      dust: v.fall.interpolate({ inputRange: [0, 0.35, 0.38, 0.75, 1], outputRange: [0, 0, 0.75, 0, 0] }),
      dustSize: v.fall.interpolate({ inputRange: [0, 0.36, 0.75, 1], outputRange: [0.6, 0.6, 1.55, 1.55] }),
      six: v.fall.interpolate({ inputRange: [0, 0.5, 0.68, 1], outputRange: [0, 0, 1, 0] }),
    };
  }, [v, size, w]);
  return (
    <Pressable disabled={!onPress} onPress={onPress ?? undefined} hitSlop={12} accessibilityRole={onPress ? 'button' : undefined} accessibilityLabel={onPress ? 'Zar at' : face ? `Zar ${face}` : 'Zar'} style={[l.dieBox, { left: x - w / 2, top: y - w / 2, width: w, height: w, zIndex: up ? 5 : 1 }]}>
      {breath && <Animated.View pointerEvents="none" style={[l.dieGlow, { width: size * 1.16, height: size * 1.16, borderRadius: size * 0.3, opacity: breath }]} />}
      {fx && look === 'fall' && (
        <>
          {thrown === 6 && <Animated.Image source={LUDO.light} fadeDuration={0} style={[l.dieMid, { width: size * 3.4, height: size * 3.4, marginLeft: -size * 1.7, marginTop: -size * 1.7, opacity: m.six }]} />}
          <Animated.View style={[l.dieMid, l.dust, { width: size * 1.1, height: size * 1.1, marginLeft: -size * 0.55, marginTop: -size * 0.55, borderRadius: size, opacity: m.dust, transform: [{ scale: m.dustSize }] }]} />
        </>
      )}
      <Animated.View style={[l.dieMid, l.shade, { width: size * 0.92, height: size * 0.8, marginLeft: -size * 0.46, marginTop: -size * 0.26, borderRadius: size * 0.3, opacity: lit || up ? m.shade : 0.35, transform: [{ translateX: m.side }, { scale: m.shadeSize }] }]} />
      <Animated.View style={[l.clip, { width: w, height: w, opacity: lit || up ? 1 : 0.78, transform: [{ translateX: m.side }, { translateY: m.up }, { scale: m.scale }, { scaleX: m.wide }, { scaleY: m.flat }] }]}>
        {/* Both pictures stay mounted: neither is opened in the middle of a throw. */}
        <Animated.Image source={LUDO.roll} resizeMode="stretch" fadeDuration={0} style={{ position: 'absolute', left: 0, top: -(look === 'fall' ? shown - 1 : 6) * w, width: w * SHOTS, height: w * 7, opacity: look === 'rest' ? 0 : 1, transform: [{ translateX: m.shot }] }} />
        <Image source={LUDO.die} resizeMode="stretch" fadeDuration={0} style={{ position: 'absolute', left: -(shown - 1) * w, top: 0, width: w * 6, height: w, opacity: look === 'rest' ? 1 : 0 }} />
      </Animated.View>
    </Pressable>
  );
});

/** The rim's corner piece here, and how far the board lies inside the rim. */
const CORNER = 40;
const EDGE = 15;
const TAG = 40;
/** The height inside a base (in squares) at which its player's face and die are. */
const dieRow = (corner: number) => (corner >= 2 ? 3.85 : 2.19);
/** Each colour's light, on its base while it is that player's turn. */
const LIGHT = ['#6FA8FF', '#FF7A8C', '#FFD36B', '#7BF09B'] as const;
const l = StyleSheet.create({
  board: { borderRadius: 22, boxShadow: `0 18px 40px rgba(0,0,0,0.6), 0 0 30px ${TONE.ludo.light}33` },
  face: { position: 'absolute', zIndex: 0 },
  air: { position: 'absolute', zIndex: 2 },
  fill: { width: '100%', height: '100%' },
  lit: { position: 'absolute', left: 2, right: 2, top: 2, bottom: 2, borderWidth: 2 },
  who: { position: 'absolute', justifyContent: 'center' },
  disc: { position: 'absolute', left: 0, top: 0, alignItems: 'center', justifyContent: 'center' },
  spot: { position: 'absolute' },
  shadow: { position: 'absolute', backgroundColor: '#000000', opacity: 0.5, boxShadow: '0 1px 4px 1px rgba(0,0,0,0.6)' },
  shade: { backgroundColor: '#000000', boxShadow: '0 0 8px 3px rgba(0,0,0,0.75)' },
  can: { position: 'absolute', borderWidth: 2.5, borderColor: '#FFFFFF', boxShadow: `0 0 12px 4px ${GOLD.light}` },
  mark: { borderWidth: 2.5 },
  tag: { height: 24, alignItems: 'center', justifyContent: 'center', borderRadius: 12, borderWidth: 1.5, backgroundColor: 'rgba(12,4,8,0.9)' },
  gain: { fontFamily: fonts.display, fontSize: 15, lineHeight: 19 },
  dieBox: { position: 'absolute', alignItems: 'center', justifyContent: 'center' },
  dieMid: { position: 'absolute', left: '50%', top: '50%' },
  dieGlow: { position: 'absolute', borderWidth: 2, borderColor: GOLD.light, boxShadow: `0 0 16px 5px ${GOLD.base}` },
  dust: { borderWidth: 2, borderColor: '#FFF1CF' },
  clip: { overflow: 'hidden' },
  // Beside the settings button, the same room on both sides so it stands in the middle.
  line: { position: 'absolute', left: 44, right: 44, textAlign: 'center', color: '#FFF4DC', fontSize: 15, lineHeight: 19, fontWeight: '700', textShadowColor: 'rgba(0,0,0,0.8)', textShadowRadius: 5 },
  middle: { position: 'absolute', left: 0, right: 0, top: '50%', zIndex: 3, flexDirection: 'row', alignItems: 'center', justifyContent: 'center', gap: 10 },
});
