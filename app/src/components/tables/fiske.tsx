// Fiske on this phone: the board as wide as the screen with my side at the bottom, the players in a row over it. The striker
// is slid along its line, and flicked by pulling it back and letting go; the server works the shot out and this plays what
// it says: one clock on the native driver moves every disc along its marks, so nothing waits for this screen in between. Whoever is on turn is seen aiming by everyone (room-bus `aim`); a bot's aim is shown
// before its shot. With "Animasyonları azalt" the discs change place at once.
import { memo, useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState, type ReactNode } from 'react';
import { Animated, Easing, Image, StyleSheet, View, type GestureResponderEvent } from 'react-native';

import { FISKE, GOLD, LUDO, TONE } from '@/components/tables/art';
import { Rim, Seat, seatView, useBreath, useTableFx } from '@/components/tables/kit';
import { LudoSounds } from '@/components/tables/ludo-sounds';
import { Text } from '@/components/text';
import { errorHaptic, pressHaptic, successHaptic, tapHaptic } from '@/lib/haptics';
import { newPeerBudget } from '@/lib/live/peer-budget';
import { onAim, sendSignal, type Aim } from '@/lib/live/room-bus';
import { playTable } from '@/lib/table-sound';
import { before, DISK, EACH, fiskeLine, freeOn, headOf, HOLES, kindOf, LINE, LINE_FROM, LINE_TO, nearestFree, PIECE, pullOf, RACK, RED, redBefore, seen, SHOW, SIDE, sideSeen, sightOf, STRIKER, teamOf, turned, turnsFor, waysOf, type Point, type Way } from '@/lib/tables/fiske';
import { isMyTurn, type FiskeEvent, type FiskeTable } from '@/lib/tables/view';
import { fonts } from '@/theme';

type Move = (move: Record<string, number | string>) => Promise<boolean>;
/** 'aim': a bot takes aim; 'go': the discs are on their way, `down` of them in a pocket so far; 'back': pieces come back to the middle. */
type Playing = { t: FiskeTable; stage: 'aim' | 'go' | 'back'; down: number };

const wait = (ms: number) => new Promise<void>((done) => setTimeout(done, Math.max(0, ms)));
const OUT = Easing.bezier(0.23, 1, 0.32, 1);

/** Plays what the server says happened, in order; `playing` is what is being shown now (null: all stands still). `word`: what is said about it. */
function usePlay(t: FiskeTable, still: boolean) {
  const [playing, setPlaying] = useState<Playing | null>(null);
  const [word, setWord] = useState<{ key: string; text: string } | null>(null);
  // `id`: the show going on; another number tells an old one to stop.
  const show = useRef({ n: null as number | null, queue: [] as FiskeTable[], busy: false, id: 0 });
  useLayoutEffect(() => {
    const s = show.current;
    const say = (x: FiskeTable) => {
      const text = fiskeLine(x);
      if (text) setWord({ key: `${x.hand}-${x.pub?.n}`, text });
      if (x.pub?.last?.note === 'cover' && x.pub.last.seat === x.mySeat) successHaptic();
      // Its last shot has been seen: only now is the win heard.
      if (x.status === 'over' && x.winners.includes(x.mySeat)) {
        playTable('win');
        successHaptic();
      }
    };
    const play = async (x: FiskeTable, gone: () => boolean) => {
      const e = x.pub?.last;
      if (!e) return;
      const mine = e.seat === x.mySeat;
      if (e.auto) {
        setPlaying({ t: x, stage: 'aim', down: 0 });
        await wait(SHOW.aim);
        if (gone()) return;
      }
      setPlaying({ t: x, stage: 'go', down: 0 });
      playTable('flick');
      const began = Date.now();
      const until = async (ms: number) => {
        await wait(began + ms - Date.now());
        return !gone();
      };
      const cues = [...e.hits.map(([ms, kind, loud]) => ({ ms, loud, kind, disc: -1 })), ...e.sunk.map(([disc, ms]) => ({ ms: ms + 40, loud: 9, kind: 2, disc }))].sort((a, b) => a.ms - b.ms);
      let down = 0;
      for (const c of cues) {
        if (!(await until(c.ms))) return;
        if (c.kind < 2) playTable(c.kind ? 'edge' : 'clack', c.loud / 9);
        else {
          playTable('pocket');
          setPlaying({ t: x, stage: 'go', down: ++down });
          if (mine) (c.disc === DISK ? errorHaptic : tapHaptic)();
        }
      }
      if (!(await until(e.ms + (e.sunk.length ? SHOW.drop : 0)))) return;
      say(x);
      if (e.back.length) {
        setPlaying({ t: x, stage: 'back', down });
        playTable('tile');
        await wait(SHOW.back);
      }
    };
    const pump = async () => {
      const id = ++s.id;
      s.busy = true;
      for (let x = s.queue.shift(); x; x = s.queue.shift()) {
        await play(x, () => s.id !== id);
        if (s.id !== id) return;
      }
      s.busy = false;
      setPlaying(null);
    };
    const n = t.pub?.n ?? 0;
    if (still || s.n === null || n < s.n || !t.pub?.last) {
      s.queue = [];
      s.id++;
      s.busy = false;
      setPlaying(null);
      if (still && s.n !== null && n > s.n) say(t);
      // A new game: which pieces are mine.
      if (t.status === 'playing' && s.n === null && t.mySeat < 0) setWord({ key: 'watch', text: 'İzliyorsun. Bir botun yerine oturmak için ona dokun.' });
      else if (t.status === 'playing' && !n && s.n !== n && t.pub && t.mySeat >= 0) setWord({ key: `${t.hand}-0`, text: kindOf(teamOf(t.mySeat), t.pub) ? 'Koyu pullar senin' : 'Açık pullar senin' });
    } else if (n > s.n) {
      s.queue.push(t);
      // Fell behind (the app was away): straight to the newest.
      if (s.queue.length > 2) {
        s.queue = [t];
        s.id++;
        s.busy = false;
      }
      if (!s.busy) void pump();
    }
    s.n = t.pub ? n : null;
  }, [t, still]);
  useEffect(() => {
    const s = show.current;
    return () => {
      s.id++;
      s.n = null;
      s.busy = false;
    };
  }, []);
  return { playing, word };
}

/** Whether I have flicked once since the app opened: until then the board says how. */
let knows = false;

/**
 * Drawn again only for a new table (its callers keep `onSit`, `onMove` and `onRules` the same). `say`: said on the board before the
 * game starts; `middle`: lies across the board's middle then.
 */
export const FiskeBoard = memo(function FiskeBoard({ t, room, onSit, onMove, onRules, width, say, middle }: { t: FiskeTable; room: string; onSit: ((seat: number) => void) | null; onMove: Move; onRules: () => void; width: number; say?: string; middle?: ReactNode }) {
  const { still, fx } = useTableFx();
  const { playing, word } = usePlay(t, still);
  const [asking, setAsking] = useState(false);
  const seats = t.seats.length;
  const turns = turnsFor(t.mySeat, seats);
  const k = (width - 2 * RIM_IN) / SIDE;
  const mine = isMyTurn(t) && !playing && !asking;

  const shown = playing?.t.pub ?? t.pub;
  const e = playing?.t.pub?.last ?? null;
  const at = useMemo((): (Point | null)[] => {
    if (!shown) return RACK.map((p) => ({ ...p }));
    if (!playing || !e) return seen(shown, turns);
    if (playing.stage !== 'back') return before(shown, turns);
    const now = seen(shown, turns);
    for (const [i] of e.back) now[i] = null;
    return now;
  }, [shown, playing, e, turns]);
  const ways = useMemo(() => (e ? waysOf(e, turns) : []), [e, turns]);
  const going = playing?.stage === 'go' ? ways : [];
  const away = new Set(going.map((w) => w.i));
  // Whose turn it looks like: while a shot is still being shown, it is the shooter's.
  const onTurn = e ? e.seat : t.status === 'playing' ? t.turn : -1;
  // Who holds the striker now: nobody while the discs are on their way.
  const hand = t.status === 'playing' && !playing ? t.turn : playing?.stage === 'aim' ? onTurn : -1;
  const lost = playing && e ? (playing.stage === 'go' ? e.sunk.slice(0, playing.down).map((x) => x[0]) : []) : [];
  const left = [0, 1].map((kind) => at.filter((p, i) => p && !lost.includes(i) && i < RED && Math.floor(i / EACH) === kind).length);
  const red = shown && playing && playing.stage !== 'back' ? redBefore(shown) : (shown?.red ?? null);

  const shoot = useCallback(
    (m: Aim) => {
      knows = true;
      pressHaptic();
      setAsking(true);
      void onMove(m).finally(() => setAsking(false));
    },
    [onMove],
  );
  const face = { left: RIM_IN, top: RIM_IN, width: k * SIDE, height: k * SIDE };
  return (
    <View>
      <LudoSounds height={ROW} sound="clack" onRules={onRules}>
        <Players t={playing?.t ?? t} onTurn={onTurn} busy={!!playing} left={left} red={red} width={width - 44} onSit={onSit} />
      </LudoSounds>
      <View style={[f.board, { width, height: width }]}>
        {/* A little under the rim all round, so no gap shows beside it. */}
        <View style={[f.under, { left: RIM_IN - 3, top: RIM_IN - 3, width: k * SIDE + 6, height: k * SIDE + 6 }]} />
        <Image source={FISKE.board} fadeDuration={0} style={[f.at, f.field, face]} />
        <View pointerEvents="none" style={[f.at, face]}>
          {at.map((p, i) => p && <Piece key={i} i={i} x={p.x * k} y={p.y * k} k={k} hidden={away.has(i)} />)}
          {going.length > 0 && e && <Shot key={e.n} e={e} ways={going} turns={turns} k={k} fx={fx} />}
          {playing?.stage === 'back' && e?.back.map(([i, x, y]) => <Return key={i} i={i} at={turned({ x, y }, turns)} k={k} />)}
        </View>
        <Rim corner={CORNER} />
        {hand >= 0 && (
          <Hand
            key={`${t.hand}-${hand}-${playing ? 'bot' : (t.pub?.n ?? 0)}`}
            side={sideSeen(hand, seats, turns)}
            at={at}
            k={k}
            mine={mine && hand === t.mySeat}
            held={asking}
            who={t.seats[hand]?.id ?? null}
            room={room}
            show={playing?.stage === 'aim' ? e : null}
            fx={fx}
            onShoot={shoot}
          />
        )}
        {word && !middle && <Word key={word.key} text={word.text} y={RIM_IN + k * 200} />}
        {mine && !knows && !word && <Text style={[f.hint, { top: RIM_IN + k * 660 }]}>Diski yana kaydır, sonra geri çekip bırak</Text>}
        {middle && (
          <View pointerEvents="box-none" style={[f.middle, { height: width }]}>
            <View pointerEvents="box-none" style={f.buttons}>
              {middle}
            </View>
            {say && (
              <Text style={f.say} accessibilityLiveRegion="polite">
                {say}
              </Text>
            )}
          </View>
        )}
      </View>
    </View>
  );
});

/** The two sides over the board: mine on the left with my pieces' colour, how many each has left, who holds the red one. */
const Players = memo(function Players({ t, onTurn, busy, left, red, width, onSit }: { t: FiskeTable; onTurn: number; busy: boolean; left: number[]; red: { team: number | null; wait: boolean } | null; width: number; onSit: ((seat: number) => void) | null }) {
  const me = Math.max(0, t.mySeat);
  const four = t.seats.length === 4;
  const place = four ? 54 : 82;
  const side = (team: number) => {
    const seats = t.seats.map((_, i) => i).filter((i) => teamOf(i) === team);
    // Mine stands outermost, on both sides the same way round.
    if (seats[0] !== me && seats.includes(me)) seats.reverse();
    const kind = t.pub ? kindOf(team, t.pub) : team === teamOf(me) ? 0 : 1;
    const has = red?.team === team || (!!red?.wait && onTurn >= 0 && teamOf(onTurn) === team);
    const mineSide = team === teamOf(me);
    return (
      <View style={[f.side, !mineSide && f.other]}>
        <View style={[f.seats, !mineSide && f.other]}>
          {seats.map((seat) => {
            const v = seatView(t, seat);
            const active = seat === onTurn;
            return <Seat key={seat} v={{ ...v, active, won: v.won && !busy, endsAt: busy || !active ? null : v.endsAt }} bare size={FACE} width={place} onSit={onSit} />;
          })}
        </View>
        <View style={[f.tally, !mineSide && f.other]} accessible accessibilityLabel={`${kind ? `Kalan koyu pul: ${left[kind]}` : `Kalan açık pul: ${left[kind]}`}${has ? `, ${red?.wait ? 'kırmızı bekliyor' : 'kırmızı onlarda'}` : ''}`}>
          <View>
            <Image source={FISKE.piece[kind]} fadeDuration={0} style={f.small} />
            {/* Four at the table: no room beside the number, so the red one hangs on their piece. */}
            {has && four && <Image source={FISKE.piece[2]} fadeDuration={0} style={[f.hung, red?.wait && { opacity: 0.6 }]} />}
          </View>
          <Text style={f.count}>{left[kind]}</Text>
          {has && !four && <Image source={FISKE.piece[2]} fadeDuration={0} style={[f.small, red?.wait && { opacity: 0.5 }]} />}
        </View>
      </View>
    );
  };
  return (
    <View pointerEvents="box-none" style={[f.players, { width }]}>
      {side(teamOf(me))}
      {side(1 - teamOf(me))}
    </View>
  );
});

const kindAt = (i: number) => (i === RED ? 2 : i < EACH ? 0 : 1);
/** A piece's picture with its shadow, its middle at the top-left corner of the box it is put in. */
const Face = memo(function Face({ i, k }: { i: number; k: number }) {
  const r = (i === DISK ? STRIKER : PIECE) * k;
  return (
    <>
      <View style={[f.shadow, { left: -r * 0.94, top: -r * 0.78, width: r * 1.88, height: r * 1.88, borderRadius: r }]} />
      <Image source={i === DISK ? FISKE.disk : FISKE.piece[kindAt(i)]} fadeDuration={0} style={[f.at, { left: -r, top: -r, width: 2 * r, height: 2 * r }]} />
    </>
  );
});
const Piece = memo(function Piece({ i, x, y, k, hidden }: { i: number; x: number; y: number; k: number; hidden: boolean }) {
  return (
    <View style={[f.spot, { opacity: hidden ? 0 : 1, transform: [{ translateX: x }, { translateY: y }] }]}>
      <Face i={i} k={k} />
    </View>
  );
});

/** Every disc this shot moves, on one clock (ms). */
const Shot = memo(function Shot({ e, ways, turns, k, fx }: { e: FiskeEvent; ways: Way[]; turns: number; k: number; fx: boolean }) {
  const [clock] = useState(() => new Animated.Value(0));
  const total = e.ms + SHOW.drop;
  useLayoutEffect(() => {
    const a = Animated.timing(clock, { toValue: total, duration: total, easing: Easing.linear, useNativeDriver: true });
    a.start();
    return () => a.stop();
  }, [clock, total]);
  return (
    <>
      {e.sunk.map(([i, ms, hole]) => fx && <Sink key={`s${i}`} clock={clock} ms={ms} at={turned(HOLES[hole], turns)} bad={i === DISK} k={k} />)}
      {ways.map((w) => {
        const fall = e.sunk.find((s) => s[0] === w.i);
        return <Mover key={w.i} w={w} clock={clock} hole={fall ? turned(HOLES[fall[2]], turns) : null} k={k} />;
      })}
    </>
  );
});
const Mover = memo(function Mover({ w, clock, hole, k }: { w: Way; clock: Animated.Value; hole: Point | null; k: number }) {
  const m = useMemo(() => {
    const end = w.ms[w.ms.length - 1];
    const ms = hole ? [...w.ms, end + 130] : w.ms;
    const track = (v: number[], last: number | undefined) => {
      const out = (last === undefined ? v : [...v, last]).map((q) => q * k);
      // One mark is a disc that only stands there.
      return ms.length > 1 ? clock.interpolate({ inputRange: ms, outputRange: out, extrapolate: 'clamp' }) : out[0];
    };
    return {
      x: track(w.x, hole?.x),
      y: track(w.y, hole?.y),
      // Over the pocket's lip and down into the dark.
      scale: hole ? clock.interpolate({ inputRange: [end, end + 200], outputRange: [1, 0.55], extrapolate: 'clamp' }) : 1,
      seen: hole ? clock.interpolate({ inputRange: [end + 50, end + 210], outputRange: [1, 0], extrapolate: 'clamp' }) : 1,
    };
  }, [w, clock, hole, k]);
  return (
    <Animated.View style={[f.spot, { zIndex: w.i === DISK ? 3 : 2, opacity: m.seen, transform: [{ translateX: m.x }, { translateY: m.y }, { scale: m.scale }] }]}>
      <Face i={w.i} k={k} />
    </Animated.View>
  );
});
/** A pocket lights up as something falls in: gold, red for the striker. */
function Sink({ clock, ms, at, bad, k }: { clock: Animated.Value; ms: number; at: Point; bad: boolean; k: number }) {
  const r = 66 * k;
  const v = (outputRange: number[]) => clock.interpolate({ inputRange: [ms, ms + 70, ms + SHOW.drop], outputRange, extrapolate: 'clamp' });
  return (
    <>
      <Animated.Image source={LUDO.light} fadeDuration={0} style={[f.at, f.warm, { left: at.x * k - r * 1.7, top: at.y * k - r * 1.7, width: r * 3.4, height: r * 3.4, opacity: v([0, 0.7, 0]) }]} />
      <Animated.View style={[f.at, f.ring, { left: at.x * k - r, top: at.y * k - r, width: 2 * r, height: 2 * r, borderRadius: r, borderColor: bad ? '#FF5A5F' : GOLD.light, opacity: v([0, 1, 0]), transform: [{ scale: v([0.6, 0.9, 1.25]) }] }]} />
    </>
  );
}
/** A piece put back into the middle: set down from above. */
function Return({ i, at, k }: { i: number; at: Point; k: number }) {
  const [v] = useState(() => new Animated.Value(0));
  useEffect(() => {
    const a = Animated.timing(v, { toValue: 1, duration: SHOW.back - 60, easing: Easing.out(Easing.cubic), useNativeDriver: true });
    a.start();
    return () => a.stop();
  }, [v]);
  return (
    <Animated.View style={[f.spot, { zIndex: 4, opacity: v.interpolate({ inputRange: [0, 0.3, 1], outputRange: [0, 1, 1] }), transform: [{ translateX: at.x * k }, { translateY: at.y * k }, { scale: v.interpolate({ inputRange: [0, 1], outputRange: [2.1, 1] }) }] }]}>
      <Face i={i} k={k} />
    </Animated.View>
  );
}

/** What everyone sees of an aim goes out this often (ms). */
const TELL = 100;
/** An aim from elsewhere (another phone's, a bot's) glides to its new place, drawn this often (ms). */
const FRAME = 33;
/**
 * The striker on the line of whoever is on turn, its arrow and what it would hit. All of it is drawn as from side 0 and
 * turned as a whole to the shooter's side. Mine follows my finger; another's comes from their phone; `show`: a bot's shot,
 * aimed before it goes.
 */
const Hand = memo(function Hand({ side, at, k, mine, held, who, room, show, fx, onShoot }: { side: number; at: (Point | null)[]; k: number; mine: boolean; held: boolean; who: string | null; room: string; show: FiskeEvent | null; fx: boolean; onShoot: (m: Aim) => void }) {
  const pieces = useMemo(() => at.map((p) => (p ? turned(p, -side) : null)), [at, side]);
  const free = useMemo(() => freeOn(pieces), [pieces]);
  const [aim, setAim] = useState<Aim>(() => ({ x: nearestFree(free, SIDE / 2), a: 0, p: 0 }));
  const breath = useBreath(true, fx, 700, 0.3);
  const now = useRef(aim);
  const put = useCallback((m: Aim) => {
    now.current = m;
    setAim(m);
  }, []);

  // --- Another's aim -------------------------------------------------------------------------------------------------
  const gliding = useRef<ReturnType<typeof setInterval> | null>(null);
  const glide = useCallback(
    (to: Aim, ms: number) => {
      if (gliding.current) clearInterval(gliding.current);
      const from = now.current;
      // From no arrow to one: it starts in the new direction, and turns the short way round.
      const a0 = from.p ? from.a : to.a;
      const by = to.p ? ((((to.a - a0 + 180) % 360) + 360) % 360) - 180 : 0;
      const began = Date.now();
      gliding.current = setInterval(() => {
        const go = Math.min(1, (Date.now() - began) / ms);
        const soft = 1 - (1 - go) * (1 - go);
        put({ x: from.x + (to.x - from.x) * soft, a: a0 + by * soft, p: from.p + (to.p - from.p) * soft });
        if (go === 1 && gliding.current) clearInterval(gliding.current);
      }, FRAME);
    },
    [put],
  );
  useEffect(
    () => () => {
      if (gliding.current) clearInterval(gliding.current);
    },
    [],
  );
  useEffect(() => {
    if (mine || !who) return;
    // A modified app may send more than a hand does: past the budget its aim just isn't drawn.
    const take = newPeerBudget();
    return onAim(room, (from, m) => {
      if (from === who && m.x >= LINE_FROM && m.x <= LINE_TO && take(from, 'aim', Date.now())) glide(m, TELL + 20);
    });
  }, [mine, who, room, glide]);
  useEffect(() => {
    if (!show) return;
    glide({ x: show.x, a: show.a, p: 0 }, SHOW.aim * 0.36);
    const x = setTimeout(() => glide({ x: show.x, a: show.a, p: show.p }, SHOW.aim * 0.42), SHOW.aim * 0.4);
    return () => clearTimeout(x);
  }, [show, glide]);

  // --- Mine -----------------------------------------------------------------------------------------------------------
  // 'touch': on the striker, not yet known whether it is slid or pulled.
  const drag = useRef<{ what: 'touch' | 'slide' | 'pull'; x: number; y: number; page: Point; full: boolean } | null>(null);
  const told = useRef({ at: 0, timer: null as ReturnType<typeof setTimeout> | null });
  const tell = useCallback(() => {
    const s = told.current;
    if (s.timer) return;
    s.timer = setTimeout(
      () => {
        s.timer = null;
        s.at = Date.now();
        sendSignal({ t: 'aim', ...now.current });
      },
      Math.max(0, s.at + TELL - Date.now()),
    );
  }, []);
  useEffect(() => {
    const s = told.current;
    return () => {
      if (s.timer) clearTimeout(s.timer);
    };
  }, []);
  // The turn went (time ran out) with the finger still down.
  useEffect(() => {
    if (!mine) drag.current = null;
  }, [mine]);
  const slide = (px: number) => put({ ...now.current, x: nearestFree(free, (px - RIM_IN) / k), p: 0 });
  const down = (ev: GestureResponderEvent) => {
    const { locationX: x, locationY: y, pageX, pageY } = ev.nativeEvent;
    const page = { x: pageX, y: pageY };
    tapHaptic();
    const [sx, sy] = [RIM_IN + now.current.x * k, RIM_IN + LINE * k];
    // On the striker the arrow runs from the finger through its middle; elsewhere only how far it is pulled counts.
    if (Math.hypot(x - sx, y - sy) < 42) drag.current = { what: 'touch', x: x - sx, y: y - sy, page, full: false };
    else if (Math.abs(y - sy) < 26) {
      // On its line: it comes to the finger.
      drag.current = { what: 'slide', x, y, page, full: false };
      slide(x);
    } else drag.current = { what: 'pull', x: 0, y: 0, page, full: false };
    tell();
  };
  const go = (ev: GestureResponderEvent) => {
    const d = drag.current;
    if (!d) return;
    const [dx, dy] = [ev.nativeEvent.pageX - d.page.x, ev.nativeEvent.pageY - d.page.y];
    if (d.what === 'touch') {
      if (Math.hypot(dx, dy) < 7) return;
      // Sideways it is slid along its line; any other way it is pulled, and may then be swung round to every side.
      if (Math.abs(dx) > Math.abs(dy) * 1.2) [d.what, d.x] = ['slide', RIM_IN + now.current.x * k];
      else d.what = 'pull';
    }
    if (d.what === 'slide') slide(d.x + dx);
    else {
      const { a, p } = pullOf(d.x + dx, d.y + dy, PULL);
      const full = p >= 100;
      if (full && !d.full) tapHaptic();
      d.full = full;
      put({ x: now.current.x, a: p ? a : now.current.a, p });
    }
    tell();
  };
  const up = () => {
    const d = drag.current;
    drag.current = null;
    if (d?.what === 'pull' && now.current.p > 0) onShoot(now.current);
  };
  const off = () => {
    drag.current = null;
    put({ ...now.current, p: 0 });
    tell();
  };

  const size = k * SIDE;
  const { x, a, p } = aim;
  const sight = p > 0 && !held ? sightOf(pieces, { x, y: LINE }, a) : null;
  const r = STRIKER * k;
  return (
    <>
      <View pointerEvents="none" style={[f.at, { left: RIM_IN, top: RIM_IN, width: size, height: size, transform: [{ rotate: `${-90 * side}deg` }] }]}>
        <Animated.View style={[f.lane, { left: (LINE_FROM - 26) * k, top: (LINE - 26) * k, width: (LINE_TO - LINE_FROM + 52) * k, height: 52 * k, borderRadius: 26 * k, opacity: breath }]} />
        {sight && <Line from={{ x, y: LINE }} a={a} skip={STRIKER} far={sight.far} k={k} />}
        {sight && (
          <>
            <View style={[f.at, f.ghost, { left: (sight.at.x - STRIKER) * k, top: (sight.at.y - STRIKER) * k, width: 2 * r, height: 2 * r, borderRadius: r }]} />
            {sight.go && sight.piece !== null && pieces[sight.piece] && <Line from={pieces[sight.piece] as Point} a={(Math.atan2(sight.go.x, -sight.go.y) * 180) / Math.PI} skip={PIECE} far={PIECE + 36 + 120 * sight.full} k={k} bright />}
            {sight.back && <Line from={sight.at} a={(Math.atan2(sight.back.x, -sight.back.y) * 180) / Math.PI} skip={STRIKER} far={STRIKER + 110} k={k} />}
          </>
        )}
        {sight && <Image source={FISKE.arrow} resizeMode="stretch" fadeDuration={0} style={[f.at, f.arrow, { left: x * k, top: LINE * k - 30 * k, width: (70 + p * 2) * k, height: 60 * k, transform: [{ rotate: `${a - 90}deg` }] }]} />}
        <View style={[f.spot, { transform: [{ translateX: x * k }, { translateY: LINE * k }, { rotate: `${90 * side}deg` }, { scale: held ? 0.9 : 1 }] }]}>
          <Animated.View style={[f.at, f.glow, { left: -r * 1.16, top: -r * 1.16, width: r * 2.32, height: r * 2.32, borderRadius: r * 1.2, opacity: breath }]} />
          <Face i={DISK} k={k} />
        </View>
      </View>
      {mine && (
        <>
          <View
            style={StyleSheet.absoluteFill}
            onStartShouldSetResponder={() => true}
            onMoveShouldSetResponder={() => true}
            onResponderTerminationRequest={() => false}
            onResponderGrant={down}
            onResponderMove={go}
            onResponderRelease={up}
            onResponderTerminate={off}
            accessible
            accessibilityRole="adjustable"
            accessibilityLabel="Disk: yana kaydır, geri çekip bırak"
          />
        </>
      )}
    </>
  );
});

/** A dotted line from `skip` to `far` units out of `from`, heading `a`. */
function Line({ from, a, skip, far, k, bright }: { from: Point; a: number; skip: number; far: number; k: number; bright?: boolean }) {
  const d = headOf(a);
  const dots = Math.min(60, Math.floor((far - skip - 8) / 22));
  return Array.from({ length: Math.max(0, dots) }, (_, i) => {
    const at = skip + 18 + i * 22;
    return <View key={i} style={[f.dot, bright && f.bright, { transform: [{ translateX: (from.x + d.x * at) * k }, { translateY: (from.y + d.y * at) * k }] }]} />;
  });
}

/** Said over the board for a moment, then gone. */
function Word({ text, y }: { text: string; y: number }) {
  const [v] = useState(() => new Animated.Value(0));
  useEffect(() => {
    const a = Animated.sequence([Animated.timing(v, { toValue: 1, duration: 200, easing: OUT, useNativeDriver: true }), Animated.delay(1_900), Animated.timing(v, { toValue: 2, duration: 180, easing: OUT, useNativeDriver: true })]);
    a.start();
    return () => a.stop();
  }, [v]);
  return (
    <Animated.View pointerEvents="none" accessibilityLiveRegion="polite" style={[f.word, { top: y, opacity: v.interpolate({ inputRange: [0, 1, 2], outputRange: [0, 1, 0] }), transform: [{ translateY: v.interpolate({ inputRange: [0, 1, 2], outputRange: [8, 0, -6] }) }, { scale: v.interpolate({ inputRange: [0, 1, 2], outputRange: [0.94, 1, 1] }) }] }]}>
      <Text style={f.wordText}>{text}</Text>
    </Animated.View>
  );
}

/** The rim's corner piece here, and how wide the rim is: the field begins where it ends, so a disc at the edge isn't under it. */
const CORNER = 40;
const RIM_IN = 19;
/** The row of players over the board. */
export const ROW = 54;
const FACE = 34;
/** The strongest pull (px of the finger). */
const PULL = 118;
const f = StyleSheet.create({
  board: { borderRadius: 22, boxShadow: `0 18px 40px rgba(0,0,0,0.6), 0 0 30px ${TONE.fiske.light}33` },
  at: { position: 'absolute' },
  field: { borderRadius: 9 },
  under: { position: 'absolute', borderRadius: 12, backgroundColor: '#2A0F05' },
  spot: { position: 'absolute', left: 0, top: 0, width: 0, height: 0 },
  shadow: { position: 'absolute', backgroundColor: 'rgba(20,6,0,0.42)', boxShadow: '0 1px 3px 1px rgba(20,6,0,0.45)' },
  warm: { tintColor: '#FFC24D' },
  ring: { borderWidth: 2.5 },
  lane: { position: 'absolute', backgroundColor: 'rgba(255,233,176,0.22)', boxShadow: '0 0 10px 2px rgba(255,233,176,0.35)' },
  glow: { borderWidth: 2, borderColor: GOLD.light, boxShadow: `0 0 12px 4px ${GOLD.base}` },
  ghost: { borderWidth: 1.5, borderColor: 'rgba(255,255,255,0.85)', backgroundColor: 'rgba(255,255,255,0.12)' },
  arrow: { transformOrigin: 'left center' },
  dot: { position: 'absolute', left: -1.5, top: -1.5, width: 3, height: 3, borderRadius: 1.5, backgroundColor: 'rgba(255,255,255,0.9)', boxShadow: '0 0 2px rgba(0,0,0,0.7)' },
  bright: { backgroundColor: '#FFE27A' },
  players: { position: 'absolute', left: 0, top: 0, height: ROW, flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center' },
  side: { flexDirection: 'row', alignItems: 'center', gap: 2 },
  other: { flexDirection: 'row-reverse' },
  seats: { flexDirection: 'row' },
  tally: { flexDirection: 'row', alignItems: 'center', gap: 4 },
  small: { width: 20, height: 20 },
  hung: { position: 'absolute', right: -5, top: -7, width: 15, height: 15 },
  count: { minWidth: 13, textAlign: 'center', color: GOLD.light, fontSize: 20, lineHeight: 25, fontFamily: fonts.display },
  middle: { position: 'absolute', left: 0, right: 0, top: 0, zIndex: 5, alignItems: 'center', justifyContent: 'center', gap: 12 },
  buttons: { flexDirection: 'row', alignItems: 'center', gap: 10 },
  say: { maxWidth: '78%', textAlign: 'center', color: '#FFF4DC', fontSize: 14, lineHeight: 19, fontWeight: '700', paddingHorizontal: 14, paddingVertical: 7, borderRadius: 16, overflow: 'hidden', backgroundColor: 'rgba(20,6,13,0.82)' },
  hint: { position: 'absolute', alignSelf: 'center', color: '#FFF4DC', fontSize: 13, lineHeight: 18, fontWeight: '700', paddingHorizontal: 14, paddingVertical: 6, borderRadius: 15, overflow: 'hidden', backgroundColor: 'rgba(20,6,13,0.78)' },
  word: { position: 'absolute', alignSelf: 'center', maxWidth: '84%', zIndex: 6, paddingHorizontal: 18, paddingVertical: 8, borderRadius: 18, backgroundColor: 'rgba(20,6,13,0.9)', borderWidth: 1, borderColor: 'rgba(242,199,110,0.65)' },
  wordText: { textAlign: 'center', color: GOLD.light, fontSize: 16, lineHeight: 21, fontFamily: fonts.display },
});
