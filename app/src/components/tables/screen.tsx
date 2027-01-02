// The open table over the room: the game, its menu and its words. Closing it only puts it away (the voices go on and the
// seat stays taken); "Masadan kalk" gets up. Okey, Pişti and Batak take the whole screen; Ludo and Fiske end where their boards end
// (owners, 22 Dec 2026), so the room's chat, mic, sound, emoji and gifts stay in use under it.
import Ionicons from '@expo/vector-icons/Ionicons';
import { LinearGradient } from 'expo-linear-gradient';
import { useCell, type ReadCell } from '@/lib/cell';
import { memo, useCallback, useEffect, useMemo, useRef, useState, type ReactNode } from 'react';
import { ActivityIndicator, Animated, BackHandler, Easing, Image, Modal, Pressable, ScrollView, StyleSheet, useWindowDimensions, View } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';

import { NewsBanner, newsTop } from '@/components/fx/news-banner';
import { EdgeLight } from '@/components/fx/surface';
import type { SeatReactions } from '@/components/room/parts';
import { ART, GOLD, TONE } from '@/components/tables/art';
import { BatakBoard } from '@/components/tables/batak';
import { FiskeBoard, ROW } from '@/components/tables/fiske';
import { GlassButton, GoldButton, TableReactions, useSecondsLeft, useTableFx } from '@/components/tables/kit';
import { LudoBoard } from '@/components/tables/ludo';
import { OkeyBoard } from '@/components/tables/okey';
import { Opener, Rules } from '@/components/tables/opener';
import { PistiBoard } from '@/components/tables/pisti';
import { Result } from '@/components/tables/result';
import { Stage } from '@/components/tables/stage';
import { Text } from '@/components/text';
import { showAlert } from '@/lib/alert';
import { errorHaptic, pressHaptic, successHaptic, tapHaptic } from '@/lib/haptics';
import { useKeyboardTop } from '@/lib/keyboard-open';
import { tableAct, useRoomTable, useTableOpen } from '@/lib/live/tables';
import { showMs as fiskeMs } from '@/lib/tables/fiske';
import { showMs as ludoMs } from '@/lib/tables/ludo';
import { MotionCover } from '@/lib/motion-scope';
import { playTable, setTableSound, useTableMusic, useTableSound } from '@/lib/table-sound';
import { chatUnder } from '@/lib/tables/room-row';
import { GAME_NAME, isMyTurn, liesInRoom, matchText, mayHost, oneAtATime, resultKey, type GameTable } from '@/lib/tables/view';
import type * as api from '@/lib/api';
import { fonts, SCRIM } from '@/theme';

type Props = {
  roomId: string;
  me: string | null;
  staff: boolean;
  visible: boolean;
  /** The room's music plays, or "Oda sesi" is off: no game music over it. */
  hush?: boolean;
  /** The room's own message field is being written in. */
  typing?: boolean;
  /** The emoji playing over people in the room: over their photo at the table too. */
  reactions?: SeatReactions;
  /** That row for a table with a window of its own (the room is behind it), drawn by the room. */
  row?: ReadCell<ReactNode>;
  /** The room's emoji panel for such a table while it is open, and what opens it (false: puts it away); it says why it can't. */
  emoji?: ReadCell<ReactNode>;
  onEmoji?: (open: boolean) => string | null;
  /** Where a table lying in the room starts, from the screen's top: under the room's header and its first row of mics. */
  from?: number;
  /** How far down the screen a table lying in the room reaches; 0: none does. */
  onEnd?: (y: number) => void;
  onClose: () => void;
};
/**
 * The room draws this on each of its own changes (a gift, a voice, a chat line) and hands a new `onClose` each time:
 * the table is drawn again only when what it shows changed.
 */
export const TableScreen = memo(
  function TableScreen(p: Props) {
    const close = useRef(p.onClose);
    useEffect(() => {
      close.current = p.onClose;
    });
    const onClose = useCallback(() => close.current(), []);
    const { brief } = useRoomTable(p.roomId);
    // A table in the room stays there while it is being closed: it is put away then, no window takes its place.
    const [there, setThere] = useState(false);
    const inRoom = p.visible && (brief ? liesInRoom(brief.game) : there);
    if (inRoom !== there) setThere(inRoom);
    const gone = inRoom && !brief;
    useEffect(() => {
      if (gone) onClose();
    }, [gone, onClose]);
    const body = (panel: boolean) => (
      <MotionCover window={!panel}>
        <TableReactions.Provider value={p.reactions ?? null}>
          <Body roomId={p.roomId} me={p.me} staff={p.staff} hush={p.hush} from={panel ? (p.from ?? 0) : undefined} row={panel ? undefined : p.row} emoji={panel ? undefined : p.emoji} onEmoji={panel ? undefined : p.onEmoji} onClose={onClose} />
        </TableReactions.Provider>
      </MotionCover>
    );
    return (
      <>
        <Modal visible={p.visible && !inRoom} animationType="slide" onRequestClose={() => void (p.emoji?.get() ? p.onEmoji?.(false) : onClose())} statusBarTranslucent navigationBarTranslucent>
          {p.visible && !inRoom && body(false)}
          {p.visible && !inRoom && <TopNews onClose={onClose} />}
        </Modal>
        <Panel on={inRoom && !gone} from={p.from ?? 0} typing={!!p.typing} onEnd={p.onEnd} onClose={onClose}>
          {!!brief && body(true)}
        </Panel>
      </>
    );
  },
  (a, b) => a.roomId === b.roomId && a.me === b.me && a.staff === b.staff && a.visible === b.visible && a.hush === b.hush && a.typing === b.typing && a.from === b.from && a.reactions === b.reactions && a.onEnd === b.onEnd,
);

/** The room's first mics inside the table's window; only this is drawn again when one of them changes. */
function MicRow({ row }: { row: ReadCell<ReactNode> }) {
  return <>{useCell(row)}</>;
}

/** The room's emoji panel over the table; a press beside it puts it away. */
function EmojiSheet({ emoji, bottom, height, onClose }: { emoji: ReadCell<ReactNode>; bottom: number; height: number; onClose: () => void }) {
  const panel = useCell(emoji);
  if (!panel) return null;
  return (
    <View style={StyleSheet.absoluteFill}>
      <Pressable style={{ flex: 1 }} onPress={onClose} accessibilityLabel="Emoji ekranını kapat" />
      <View style={[s.emoji, { height: height + bottom, paddingBottom: bottom }]}>{panel}</View>
    </View>
  );
}

/** The wins, rocket launches and global gifts over a table with a window of its own: the room's line is behind it. */
function TopNews({ onClose }: { onClose: () => void }) {
  const inset = useSafeAreaInsets();
  const { still } = useTableFx();
  return <NewsBanner top={newsTop(inset.top)} still={still} onGo={onClose} />;
}

const OUT = Easing.bezier(0.23, 1, 0.32, 1);
/** What the room keeps over the keyboard while something is written: its field and the chat's last lines. */
const WRITING = 122;
/** A table in the room's upper part, as tall as what it holds. While someone writes it gives way up to the chat's last lines. */
function Panel({ on, from, typing, onEnd, onClose, children }: { on: boolean; from: number; typing: boolean; onEnd?: (y: number) => void; onClose: () => void; children: ReactNode }) {
  const { still } = useTableFx();
  const [v] = useState(() => ({ in: new Animated.Value(0), up: new Animated.Value(0) }));
  const [there, setThere] = useState(on);
  const [height, setHeight] = useState(0);
  if (on && !there) setThere(true);
  useEffect(() => {
    const a = Animated.timing(v.in, { toValue: on ? 1 : 0, duration: still ? 0 : on ? 240 : 150, easing: OUT, useNativeDriver: true });
    a.start(({ finished }) => finished && !on && setThere(false));
    return () => a.stop();
  }, [on, still, v]);
  const keys = useKeyboardTop();
  const up = typing && keys ? Math.max(0, from + height - (keys - WRITING)) : 0;
  useEffect(() => {
    const a = Animated.timing(v.up, { toValue: -up, duration: still ? 0 : 180, easing: OUT, useNativeDriver: true });
    a.start();
    return () => a.stop();
  }, [up, still, v]);
  const end = on && height ? from + height - up : 0;
  useEffect(() => onEnd?.(end), [end, onEnd]);
  useEffect(() => () => onEnd?.(0), [onEnd]);
  // The phone's back button puts the table away, not the room.
  useEffect(() => {
    if (!on) return;
    const sub = BackHandler.addEventListener('hardwareBackPress', () => (onClose(), true));
    return () => sub.remove();
  }, [on, onClose]);
  if (!there) return null;
  return (
    <Animated.View
      pointerEvents={on ? 'auto' : 'none'}
      onLayout={(e) => setHeight(Math.round(e.nativeEvent.layout.height))}
      style={[s.panel, { top: from, opacity: v.in, transform: [{ translateY: Animated.add(v.up, v.in.interpolate({ inputRange: [0, 1], outputRange: [-24, 0] })) }] }]}
    >
      {children}
    </Animated.View>
  );
}

/** `from`: in the room, starting there, only as tall as the board needs; none: a window of its own. */
function Body({ roomId, me, staff, hush, from, row, emoji, onEmoji, onClose }: Pick<Props, 'roomId' | 'me' | 'staff' | 'hush' | 'from' | 'row' | 'emoji' | 'onEmoji' | 'onClose'>) {
  const panel = from !== undefined;
  const inset = useSafeAreaInsets();
  // Over the table: the room's header and first mics, or only the phone's own bar inside the window.
  const above = from ?? inset.top;
  const pad = panel ? 0 : inset.top;
  const { width: full, height: tall } = useWindowDimensions();
  const width = Math.min(full, 560);
  const { table: t, brief } = useRoomTable(roomId);
  // Fiske's players all stand over its board, in a taller row than Ludo's; its board goes from edge to edge of the screen.
  const fiske = (t ?? brief)?.game === 'fiske';
  const more = fiske ? ROW - 40 : 0;
  // A short phone: the board gets smaller before the chat under it has no line left.
  const board = Math.max(240, Math.min(width - (fiske ? 4 : 16), tall - above - inset.bottom - ABOVE - more - chatUnder(tall)));
  const top = pad + 6 + BAR;
  const { error, reload, read } = useTableOpen(roomId, true);
  const [menu, setMenu] = useState<'menu' | 'rules' | null>(null);
  const rules = useCallback(() => setMenu('rules'), []);
  const [busy, setBusy] = useState(false);
  const [say, setSay] = useState<string | null>(null);

  useEffect(() => {
    if (!say) return;
    const x = setTimeout(() => setSay(null), 3_200);
    return () => clearTimeout(x);
  }, [say]);

  // Kept the same from draw to draw, so the board and its places are drawn again only for a new table.
  const act = useCallback(
    async (action: api.TableAction, extra?: api.TableExtra) => {
      setBusy(true);
      const bad = await tableAct(roomId, action, extra);
      setBusy(false);
      if (bad) {
        errorHaptic();
        setSay(bad);
      }
      return !bad;
    },
    [roomId],
  );
  // One move at a time (a second tap before the answer is not sent): the server would refuse it as out of turn.
  const move = useMemo(() => oneAtATime((m: Record<string, number | string>) => act('move', { move: m })), [act]);
  const sit = useCallback((seat: number) => (pressHaptic(), void act('join', { seat })), [act]);
  const onSit = t && t.mySeat < 0 && t.status !== 'over' ? sit : null;
  const host = !!t && mayHost(t, me, staff);

  const start = () => (pressHaptic(), void act('start'));
  const up = () => {
    setMenu(null);
    void act('leave').then((ok) => ok && onClose());
  };
  const shut = () => {
    setMenu(null);
    showAlert('Masa kapatılsın mı?', 'Oyun herkes için biter, puanlar silinir.', [
      { text: 'Vazgeç', style: 'cancel' },
      { text: 'Kapat', style: 'destructive', onPress: () => void act('close') },
    ]);
  };

  const over = t?.status === 'over';
  // Kept while the hand stays over: someone getting up then doesn't put the result away and bring it back.
  const [ended, setEnded] = useState<string | null>(null);
  const end = resultKey(ended, t);
  if (end !== ended) setEnded(end);
  const boardGame = t?.pub && (t.game === 'ludo' || t.game === 'fiske') ? t.game : null;
  useTableMusic(hush ? null : boardGame);
  const showResult = useLater(end, t && boardGame ? movedMs(t) + 900 : t?.game === 'batak' ? 1500 : t?.game === 'pisti' ? 1700 : 700);
  const turn = useMyTurn(t);
  const ticking = useTableSounds(t, turn);

  return (
    <View style={panel ? s.inRoom : s.root}>
      <View style={StyleSheet.absoluteFill}>
        <Image source={ART.lounge} resizeMode="cover" fadeDuration={0} style={{ width: '100%', height: '100%' }} />
      </View>
      <LinearGradient colors={['rgba(12,3,8,0.88)', 'rgba(12,3,8,0)']} style={s.shade} />
      {t && <LinearGradient colors={[`${TONE[t.game].light}2E`, 'rgba(0,0,0,0)']} style={s.light} />}
      <View style={[s.page, { paddingTop: pad + 6, paddingBottom: Math.max(inset.bottom, 10) }, panel && s.pageInRoom]}>
        <View style={[s.bar, onEmoji && { gap: 6 }]}>
          <Round icon="chevron-down" label="Masayı küçült" onPress={onClose} />
          {/* As wide as the emoji button, so the name stays in the middle. */}
          {t && onEmoji && <View style={s.round0} />}
          <View style={{ flex: 1, alignItems: 'center' }}>
            <Text style={s.name} numberOfLines={1}>
              {t ? GAME_NAME[t.game] : 'Oyun masası'}
            </Text>
            {t && (
              <View style={[s.pill, turn && { backgroundColor: GOLD.base }]}>
                <Text style={[s.match, turn && { color: GOLD.ink }]}>{t.status === 'waiting' ? 'Oyuncu bekleniyor' : turn ? 'Sıra sende' : matchText(t)}</Text>
              </View>
            )}
          </View>
          {t && onEmoji && <Round icon="happy-outline" label="Emoji gönder" onPress={() => (tapHaptic(), setSay(onEmoji(true)))} />}
          {t ? <Round icon="ellipsis-horizontal" label="Masa menüsü" onPress={() => (tapHaptic(), setMenu('menu'))} /> : <View style={s.round0} />}
        </View>

        {t && row && <MicRow row={row} />}
        {!t ? (
          !read || brief ? (
            <View style={[s.mid, panel && { flex: undefined, height: board + more + 48 }]}>{error ? <GlassButton icon="refresh" label="Tekrar dene" onPress={() => void reload()} /> : <ActivityIndicator color={GOLD.base} />}</View>
          ) : error ? (
            <View style={s.mid}>
              <Text style={s.none}>{error}</Text>
              <GlassButton icon="refresh" label="Tekrar dene" onPress={() => void reload()} />
            </View>
          ) : staff ? (
            <Opener busy={busy} onOpen={(game, options) => (pressHaptic(), void act('open', { game, options }))} />
          ) : (
            <View style={s.mid}>
              <Text style={s.none}>Şu an açık masa yok. Masayı oda sahibi ya da yöneticiler açar.</Text>
              <GlassButton label="Odaya dön" onPress={onClose} />
            </View>
          )
        ) : (
          <View style={[s.game, { width }, panel && s.gameInRoom]}>
            {t.game === 'ludo' ? (
              <LudoBoard
                t={t}
                onSit={onSit}
                onMove={move}
                width={board}
                say={t.status === 'waiting' ? waitText(t, host) : t.mySeat < 0 && t.status === 'playing' ? 'İzliyorsun. Bir botun yerine oturmak için ona dokun.' : undefined}
                middle={t.status === 'waiting' ? <Begin small t={t} host={host} busy={busy} onSit={onSit} onStart={start} /> : null}
              />
            ) : t.game === 'fiske' ? (
              <FiskeBoard t={t} room={roomId} onSit={onSit} onMove={move} onRules={rules} width={board} say={waitText(t, host)} middle={t.status === 'waiting' ? <Begin small t={t} host={host} busy={busy} onSit={onSit} onStart={start} /> : null} />
            ) : t.status === 'waiting' || !t.pub ? (
              <Waiting t={t} host={host} busy={busy} onSit={onSit} onStart={start} />
            ) : t.game === 'okey' ? (
              <OkeyBoard t={t} onSit={onSit} onMove={move} width={width - 16} />
            ) : t.game === 'pisti' ? (
              <PistiBoard t={t} onSit={onSit} onMove={move} width={width - 16} />
            ) : (
              <BatakBoard t={t} onSit={onSit} onMove={move} width={width - 16} />
            )}
            {t.mySeat < 0 && t.status === 'playing' && !liesInRoom(t.game) && <Text style={s.watch}>İzliyorsun. Bir botun yerine oturmak için ona dokun.</Text>}
          </View>
        )}
        {say && (
          <View style={[s.say, { bottom: panel ? 24 : Math.max(inset.bottom, 10) + 150 }]} pointerEvents="none" accessibilityLiveRegion="polite">
            <Text style={s.sayText}>{say}</Text>
          </View>
        )}
      </View>

      <Ticks endsAt={ticking} />
      {t && over && showResult && <Result t={t} top={top} room={panel ? board + more + ABOVE - 6 - BAR : undefined} busy={busy} onAgain={() => (pressHaptic(), void act('again'))} onLeave={() => (t.mySeat >= 0 ? up() : onClose())} />}

      {t && emoji && <EmojiSheet emoji={emoji} bottom={inset.bottom} height={Math.min(330, tall * 0.46)} onClose={() => onEmoji?.(false)} />}

      {t && menu && (
        <View style={StyleSheet.absoluteFill}>
          <Pressable style={s.scrim} onPress={() => setMenu(null)} accessibilityLabel="Kapat" />
          <View style={[s.sheet, { paddingBottom: panel ? 14 : Math.max(inset.bottom, 12) + 8 }]}>
            <LinearGradient colors={['#42142B', '#1C0A13']} style={[StyleSheet.absoluteFill, { borderTopLeftRadius: 26, borderTopRightRadius: 26 }]} />
            <EdgeLight strength={0.4} />
            {menu === 'rules' ? (
              <ScrollView style={{ maxHeight: panel ? board : 460 }}>
                <Rules game={t.game} />
              </ScrollView>
            ) : (
              <Menu sounds={!liesInRoom(t.game)} seated={t.mySeat >= 0} host={host} onRules={() => setMenu('rules')} onUp={up} onShut={shut} />
            )}
          </View>
        </View>
      )}
    </View>
  );
}

/** What the people round a table that hasn't started are told. */
const waitText = (t: GameTable, host: boolean) =>
  host ? (t.seats.some((x) => !x) ? 'Boş koltuklara bot oturur.' : 'Herkes hazır.') : t.mySeat >= 0 ? 'Masayı açan kişi oyunu başlatacak.' : 'Ücretsiz; oturmak için bir koltuğa dokun.';
/** Sitting down and starting, for whoever may. */
function Begin({ t, host, busy, small, onSit, onStart }: { t: GameTable; host: boolean; busy: boolean; small?: boolean; onSit: ((seat: number) => void) | null; onStart: () => void }) {
  return (
    <>
      {t.mySeat < 0 && t.seats.some((x) => !x) && <GoldButton small={small} icon="person-add" label="Masaya otur" disabled={busy} onPress={() => onSit?.(t.seats.findIndex((x) => !x))} />}
      {host && <GoldButton small={small} icon="play" label="Oyunu başlat" disabled={busy || t.seats.every((x) => !x)} onPress={onStart} />}
    </>
  );
}

function Waiting({ t, host, busy, onSit, onStart }: { t: GameTable; host: boolean; busy: boolean; onSit: ((seat: number) => void) | null; onStart: () => void }) {
  const free = t.seats.filter((x) => !x).length;
  return (
    <View style={{ flex: 1 }}>
      <Stage t={t} onSit={onSit} lit>
        <View style={s.waitBox} pointerEvents="none">
          <Image source={ART.chair} fadeDuration={0} style={s.chair} />
          <View style={s.waitTag}>
            <Text style={s.waitName}>{free ? `${free} koltuk boş` : 'Masa dolu'}</Text>
            <Text style={s.waitText}>{matchText(t)}</Text>
          </View>
        </View>
      </Stage>
      <View style={s.waitDock}>
        <Begin t={t} host={host} busy={busy} onSit={onSit} onStart={onStart} />
        <Text style={s.waitText}>{waitText(t, host)}</Text>
      </View>
    </View>
  );
}

/** `sounds`: Ludo and Fiske have them at the board's own corner instead. */
function Menu({ sounds, seated, host, onRules, onUp, onShut }: { sounds: boolean; seated: boolean; host: boolean; onRules: () => void; onUp: () => void; onShut: () => void }) {
  const sound = useTableSound();
  const rows: { icon: keyof typeof Ionicons.glyphMap; label: string; onPress: () => void; red?: boolean }[] = [
    { icon: 'book-outline', label: 'Nasıl oynanır', onPress: onRules },
    ...(sounds ? [{ icon: sound ? ('volume-high-outline' as const) : ('volume-mute-outline' as const), label: sound ? 'Masa sesi açık' : 'Masa sesi kapalı', onPress: () => (tapHaptic(), setTableSound(!sound)) }] : []),
    ...(seated ? [{ icon: 'exit-outline' as const, label: 'Masadan kalk', onPress: onUp }] : []),
    ...(host ? [{ icon: 'close-circle-outline' as const, label: 'Masayı kapat', onPress: onShut, red: true }] : []),
  ];
  return (
    <View style={{ gap: 6 }}>
      {rows.map((r) => (
        <Pressable key={r.label} onPress={r.onPress} accessibilityRole="button" style={s.row}>
          <Ionicons name={r.icon} size={21} color={r.red ? '#FF8A94' : GOLD.base} />
          <Text style={[s.rowText, r.red && { color: '#FF8A94' }]}>{r.label}</Text>
        </Pressable>
      ))}
    </View>
  );
}

function Round({ icon, label, onPress }: { icon: keyof typeof Ionicons.glyphMap; label: string; onPress: () => void }) {
  return (
    <Pressable onPress={onPress} hitSlop={8} accessibilityRole="button" accessibilityLabel={label} style={s.round}>
      <EdgeLight inset={8} strength={0.4} />
      <Ionicons name={icon} size={22} color={GOLD.light} />
    </Pressable>
  );
}

/** False for `ms` after `key` is set, then true: the last move is seen before the result covers it. */
function useLater(key: string | null, ms: number) {
  const { still } = useTableFx();
  const [done, setDone] = useState<string | null>(null);
  useEffect(() => {
    if (!key) return;
    const x = setTimeout(() => setDone(key), still ? 300 : ms);
    return () => clearTimeout(x);
  }, [key, ms, still]);
  return key !== null && done === key;
}

/** How long the last move of a game with a board is shown (ms). */
const movedMs = (t: GameTable) => (t.game === 'ludo' ? ludoMs(t.pub?.last ?? null) : t.game === 'fiske' ? fiskeMs(t.pub?.last ?? null) : 0);
/** My turn, once the move that brought it has been shown (in Ludo and Fiske that can take a few seconds). */
function useMyTurn(t: GameTable | null) {
  const mine = !!t && isMyTurn(t);
  const e = t?.game === 'ludo' || t?.game === 'fiske' ? t.pub?.last : null;
  const shown = useLater(mine && e ? `${t?.hand}-${e.n}` : null, t ? movedMs(t) : 0);
  return mine && (!e || shown);
}

/** A card or tile laid, my turn, its last seconds, a hand won. Nothing for what was already there when the table opened. */
function useTableSounds(t: GameTable | null, turn: boolean) {
  // Ludo's and Fiske's boards make their own sounds, in step with what they show.
  const laid = !t?.pub || t.game === 'ludo' || t.game === 'fiske' ? '' : t.game === 'batak' ? `${t.hand}-${t.pub.last?.no ?? 0}-${t.pub.trick.length}` : t.game === 'pisti' ? `${t.hand}-${t.pub.last?.card ?? ''}` : `${t.hand}-${t.pub.pile}-${t.pub.last?.discard ?? ''}`;
  // Fiske's board also says when the match is won: after the last shot has been seen.
  const won = !!t && t.game !== 'fiske' && t.status === 'over' && t.mySeat >= 0 && t.winners.includes(t.mySeat);
  const before = useRef<{ laid: string; turn: boolean; won: boolean } | null>(null);
  const tile = t?.game === 'okey';
  const here = !!t;
  useEffect(() => {
    if (!here) {
      before.current = null;
      return;
    }
    const b = before.current;
    before.current = { laid, turn, won };
    if (!b) return;
    if (laid !== b.laid) playTable(tile ? 'tile' : 'card');
    if (turn && !b.turn) {
      playTable('turn');
      tapHaptic();
    }
    if (won && !b.won) {
      playTable('win');
      successHaptic();
    }
  }, [here, laid, turn, won, tile]);
  return turn && t ? t.endsAt : null;
}

/** The last seconds of my turn, heard. Its own piece: the seconds draw it and not the table. */
function Ticks({ endsAt }: { endsAt: number | null }) {
  const left = useSecondsLeft(endsAt);
  useEffect(() => {
    if (left !== null && left > 0 && left <= 5) playTable('tick');
  }, [left]);
  return null;
}

/** The top bar's height: the result stays under it, so the table can still be put away, read or closed. */
const BAR = 58;
/** Round the board of a table in the room, under the status bar: the bar, the line over the board, the rim under it. */
const ABOVE = 6 + BAR + 40 + 12;
const s = StyleSheet.create({
  root: { flex: 1, backgroundColor: '#0A0407' },
  // As the room's games (room-games `layer`): over every effect of the room, under a question to answer.
  panel: { zIndex: 25, position: 'absolute', left: 0, right: 0, borderRadius: 24, boxShadow: '0 10px 28px rgba(0,0,0,0.6)' },
  inRoom: { backgroundColor: '#0A0407', overflow: 'hidden', borderRadius: 24, borderTopWidth: 1, borderBottomWidth: 1.5, borderColor: 'rgba(242,199,110,0.55)' },
  pageInRoom: { flex: undefined, paddingBottom: 12 },
  gameInRoom: { flex: undefined, paddingTop: 0, alignItems: 'center' },
  shade: { position: 'absolute', left: 0, right: 0, top: 0, height: 170 },
  light: { position: 'absolute', left: 0, right: 0, top: 0, height: 320 },
  page: { flex: 1, alignItems: 'center' },
  bar: { flexDirection: 'row', alignItems: 'center', gap: 10, paddingHorizontal: 12, height: BAR, width: '100%', maxWidth: 560 },
  round: { width: 42, height: 42, borderRadius: 21, alignItems: 'center', justifyContent: 'center', backgroundColor: 'rgba(0,0,0,0.5)', borderWidth: 1, borderColor: 'rgba(242,199,110,0.45)' },
  round0: { width: 42 },
  name: { color: GOLD.light, fontSize: 20, lineHeight: 26, fontFamily: fonts.display, letterSpacing: 0.4 },
  pill: { paddingHorizontal: 12, paddingVertical: 2, borderRadius: 999, backgroundColor: 'rgba(0,0,0,0.5)' },
  match: { color: '#FFFFFF', fontSize: 12, lineHeight: 16, fontWeight: '700' },
  game: { flex: 1, paddingHorizontal: 8, paddingTop: 4 },
  mid: { flex: 1, alignItems: 'center', justifyContent: 'center', gap: 18, paddingHorizontal: 36 },
  none: { textAlign: 'center', color: 'rgba(255,255,255,0.85)', fontSize: 15, lineHeight: 22 },
  watch: { textAlign: 'center', color: 'rgba(255,255,255,0.75)', fontSize: 13, lineHeight: 18, paddingVertical: 14 },
  waitBox: { ...StyleSheet.absoluteFill, alignItems: 'center', justifyContent: 'center', gap: 2 },
  chair: { width: 150, height: 150 },
  waitTag: { alignItems: 'center', marginTop: -6, paddingHorizontal: 20, paddingVertical: 8, borderRadius: 20, backgroundColor: 'rgba(15,4,10,0.66)' },
  waitName: { color: GOLD.light, fontSize: 22, lineHeight: 28, fontFamily: fonts.display },
  waitDock: { gap: 12, paddingHorizontal: 16, paddingTop: 20, paddingBottom: 12 },
  waitText: { textAlign: 'center', color: 'rgba(255,255,255,0.82)', fontSize: 14, lineHeight: 19, fontWeight: '600' },
  say: { position: 'absolute', alignSelf: 'center', maxWidth: '86%', borderRadius: 18, paddingHorizontal: 16, paddingVertical: 10, backgroundColor: 'rgba(20,6,13,0.95)', borderWidth: 1, borderColor: GOLD.mid, zIndex: 25 },
  sayText: { textAlign: 'center', color: '#FFFFFF', fontSize: 13, lineHeight: 18, fontWeight: '700' },
  scrim: { flex: 1, backgroundColor: SCRIM },
  sheet: { borderTopLeftRadius: 26, borderTopRightRadius: 26, borderTopWidth: 1.5, borderColor: GOLD.mid, boxShadow: '0 -14px 40px rgba(0,0,0,0.75)', padding: 18, position: 'absolute', left: 0, right: 0, bottom: 0, width: '100%', maxWidth: 560, alignSelf: 'center' },
  emoji: { backgroundColor: '#1C0A13', borderTopLeftRadius: 17, borderTopRightRadius: 17, borderTopWidth: 1.5, borderColor: GOLD.mid, boxShadow: '0 -14px 40px rgba(0,0,0,0.75)' },
  row: { flexDirection: 'row', alignItems: 'center', gap: 14, height: 52, paddingHorizontal: 12, borderRadius: 16, backgroundColor: 'rgba(255,255,255,0.05)' },
  rowText: { color: '#FFFFFF', fontSize: 15, lineHeight: 20, fontWeight: '700' },
});
