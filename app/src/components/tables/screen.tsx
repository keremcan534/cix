// The open table over the room: the game, its menu and its words. Closing it only puts it away (the voices go on and the
// seat stays taken); "Masadan kalk" gets up.
import Ionicons from '@expo/vector-icons/Ionicons';
import { LinearGradient } from 'expo-linear-gradient';
import { memo, useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { ActivityIndicator, Image, Modal, Pressable, ScrollView, StyleSheet, useWindowDimensions, View } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';

import { EdgeLight } from '@/components/fx/surface';
import { ART, GOLD, TONE } from '@/components/tables/art';
import { BatakBoard } from '@/components/tables/batak';
import { GlassButton, GoldButton, useSecondsLeft, useTableFx } from '@/components/tables/kit';
import { OkeyBoard } from '@/components/tables/okey';
import { Opener, Rules } from '@/components/tables/opener';
import { PistiBoard } from '@/components/tables/pisti';
import { Result } from '@/components/tables/result';
import { Stage } from '@/components/tables/stage';
import { Text } from '@/components/text';
import { showAlert } from '@/lib/alert';
import { errorHaptic, pressHaptic, successHaptic, tapHaptic } from '@/lib/haptics';
import { tableAct, useRoomTable, useTableOpen } from '@/lib/live/tables';
import { MotionCover } from '@/lib/motion-scope';
import { playTable, setTableSound, useTableSound } from '@/lib/table-sound';
import { GAME_NAME, isMyTurn, matchText, mayHost, oneAtATime, resultKey, type GameTable } from '@/lib/tables/view';
import type * as api from '@/lib/api';
import { fonts, SCRIM } from '@/theme';

type Props = { roomId: string; me: string | null; staff: boolean; visible: boolean; onClose: () => void };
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
    return (
      <Modal visible={p.visible} animationType="slide" onRequestClose={onClose} statusBarTranslucent navigationBarTranslucent>
        {p.visible && (
          <MotionCover>
            <Body roomId={p.roomId} me={p.me} staff={p.staff} visible onClose={onClose} />
          </MotionCover>
        )}
      </Modal>
    );
  },
  (a, b) => a.roomId === b.roomId && a.me === b.me && a.staff === b.staff && a.visible === b.visible,
);

function Body({ roomId, me, staff, onClose }: Props) {
  const inset = useSafeAreaInsets();
  const { width: full } = useWindowDimensions();
  const width = Math.min(full, 560);
  const { table: t, brief } = useRoomTable(roomId);
  const { error, reload, read } = useTableOpen(roomId, true);
  const [menu, setMenu] = useState<'menu' | 'rules' | null>(null);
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
  const ticking = useTableSounds(t);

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
  const showResult = useLater(end, t?.game === 'batak' ? 1500 : t?.game === 'pisti' ? 1700 : 700);
  const turn = !!t && isMyTurn(t);

  return (
    <View style={s.root}>
      <View style={StyleSheet.absoluteFill}>
        <Image source={ART.lounge} resizeMode="cover" fadeDuration={0} style={{ width: '100%', height: '100%' }} />
      </View>
      <LinearGradient colors={['rgba(12,3,8,0.88)', 'rgba(12,3,8,0)']} style={s.shade} />
      {t && <LinearGradient colors={[`${TONE[t.game].light}2E`, 'rgba(0,0,0,0)']} style={s.light} />}
      <View style={[s.page, { paddingTop: inset.top + 6, paddingBottom: Math.max(inset.bottom, 10) }]}>
        <View style={s.bar}>
          <Round icon="chevron-down" label="Masayı küçült" onPress={onClose} />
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
          {t ? <Round icon="ellipsis-horizontal" label="Masa menüsü" onPress={() => (tapHaptic(), setMenu('menu'))} /> : <View style={s.round0} />}
        </View>

        {!t ? (
          !read || brief ? (
            <View style={s.mid}>{error ? <GlassButton icon="refresh" label="Tekrar dene" onPress={() => void reload()} /> : <ActivityIndicator color={GOLD.base} />}</View>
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
          <View style={[s.game, { width }]}>
            {t.status === 'waiting' || !t.pub ? (
              <Waiting t={t} host={host} busy={busy} onSit={onSit} onStart={() => (pressHaptic(), void act('start'))} />
            ) : t.game === 'okey' ? (
              <OkeyBoard t={t} onSit={onSit} onMove={move} width={width - 16} />
            ) : t.game === 'pisti' ? (
              <PistiBoard t={t} onSit={onSit} onMove={move} width={width - 16} />
            ) : (
              <BatakBoard t={t} onSit={onSit} onMove={move} width={width - 16} />
            )}
            {t.mySeat < 0 && t.status === 'playing' && <Text style={s.watch}>İzliyorsun. Bir botun yerine oturmak için ona dokun.</Text>}
          </View>
        )}
        {say && (
          <View style={[s.say, { bottom: Math.max(inset.bottom, 10) + 150 }]} pointerEvents="none" accessibilityLiveRegion="polite">
            <Text style={s.sayText}>{say}</Text>
          </View>
        )}
      </View>

      <Ticks endsAt={ticking} />
      {t && over && showResult && <Result t={t} top={inset.top + 6 + BAR} busy={busy} onAgain={() => (pressHaptic(), void act('again'))} onLeave={() => (t.mySeat >= 0 ? up() : onClose())} />}

      {t && menu && (
        <View style={StyleSheet.absoluteFill}>
          <Pressable style={s.scrim} onPress={() => setMenu(null)} accessibilityLabel="Kapat" />
          <View style={[s.sheet, { paddingBottom: Math.max(inset.bottom, 12) + 8 }]}>
            <LinearGradient colors={['#42142B', '#1C0A13']} style={[StyleSheet.absoluteFill, { borderTopLeftRadius: 26, borderTopRightRadius: 26 }]} />
            <EdgeLight strength={0.4} />
            {menu === 'rules' ? (
              <ScrollView style={{ maxHeight: 460 }}>
                <Rules game={t.game} />
              </ScrollView>
            ) : (
              <Menu seated={t.mySeat >= 0} host={host} onRules={() => setMenu('rules')} onUp={up} onShut={shut} />
            )}
          </View>
        </View>
      )}
    </View>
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
        {t.mySeat < 0 && free > 0 && <GoldButton icon="person-add" label="Masaya otur" disabled={busy} onPress={() => onSit?.(t.seats.findIndex((x) => !x))} />}
        {host && <GoldButton icon="play" label="Oyunu başlat" disabled={busy || t.seats.every((x) => !x)} onPress={onStart} />}
        <Text style={s.waitText}>{host ? (free ? 'Boş koltuklara bot oturur.' : 'Herkes hazır.') : t.mySeat >= 0 ? 'Masayı açan kişi oyunu başlatacak.' : 'Ücretsiz; oturmak için bir koltuğa dokun.'}</Text>
      </View>
    </View>
  );
}

function Menu({ seated, host, onRules, onUp, onShut }: { seated: boolean; host: boolean; onRules: () => void; onUp: () => void; onShut: () => void }) {
  const sound = useTableSound();
  const rows: { icon: keyof typeof Ionicons.glyphMap; label: string; onPress: () => void; red?: boolean }[] = [
    { icon: 'book-outline', label: 'Nasıl oynanır', onPress: onRules },
    { icon: sound ? 'volume-high-outline' : 'volume-mute-outline', label: sound ? 'Masa sesi açık' : 'Masa sesi kapalı', onPress: () => (tapHaptic(), setTableSound(!sound)) },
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

/** A card or tile laid, my turn, its last seconds, a hand won. Nothing for what was already there when the table opened. */
function useTableSounds(t: GameTable | null) {
  const turn = !!t && isMyTurn(t);
  const laid = !t?.pub ? '' : t.game === 'batak' ? `${t.hand}-${t.pub.last?.no ?? 0}-${t.pub.trick.length}` : t.game === 'pisti' ? `${t.hand}-${t.pub.last?.card ?? ''}` : `${t.hand}-${t.pub.pile}-${t.pub.last?.discard ?? ''}`;
  const won = !!t && t.status === 'over' && t.mySeat >= 0 && t.winners.includes(t.mySeat);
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
const s = StyleSheet.create({
  root: { flex: 1, backgroundColor: '#0A0407' },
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
  row: { flexDirection: 'row', alignItems: 'center', gap: 14, height: 52, paddingHorizontal: 12, borderRadius: 16, backgroundColor: 'rgba(255,255,255,0.05)' },
  rowText: { color: '#FFFFFF', fontSize: 15, lineHeight: 20, fontWeight: '700' },
});
