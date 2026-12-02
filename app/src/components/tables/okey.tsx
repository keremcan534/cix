// Okey on this phone: the pile and the indicator in the middle, everyone's discards at their right hand, and my own rack
// of two rows, where tiles are moved with a finger. The rack's order is only here; what I hold the server says.
import { LinearGradient } from 'expo-linear-gradient';
import { useMemo, useRef, useState } from 'react';
import { Animated, StyleSheet, View, type GestureResponderEvent, type ViewStyle } from 'react-native';

import { PressableScale } from '@/components/fx/surface';
import { GOLD, WOOD } from '@/components/tables/art';
import { Fly, FROM, GlassButton, GoldButton } from '@/components/tables/kit';
import { Tile, TileBack, tileHeight } from '@/components/tables/pieces';
import { Glow, Stage } from '@/components/tables/stage';
import { Text } from '@/components/text';
import { tapHaptic, pressHaptic } from '@/lib/haptics';
import { playTable } from '@/lib/table-sound';
import { arrangePairs, arrangeRuns, moveOnRack, okeyFace, RACK_ROW, RACK_SLOTS, syncRack, tileName, type Rack } from '@/lib/tables/tiles';
import { isMyTurn, placeOf, seatAt, type OkeyTable, type Place } from '@/lib/tables/view';

type Move = (move: Record<string, number | string>) => Promise<boolean>;
const CORNER_W = 34;

export function OkeyBoard({ t, onSit, onMove, width }: { t: OkeyTable; onSit: ((seat: number) => void) | null; onMove: Move; width: number }) {
  const p = t.pub;
  const okey = p ? okeyFace(p.indicator) : 0;
  const mine = isMyTurn(t);
  const draw = mine && p?.phase === 'draw';
  const left = seatAt('left', t.mySeat, 4);
  const side = p && t.mySeat >= 0 ? p.discards[left]?.at(-1) : undefined;
  return (
    <View style={{ flex: 1 }}>
      <Stage t={t} onSit={onSit} lit={mine}>
        {p && (
          <>
            <View style={o.center} pointerEvents="box-none">
              <View style={o.middle}>
                <Glow on={draw} radius={8}>
                  <PressableScale
                    disabled={!draw}
                    onPress={() => (tapHaptic(), void onMove({ draw: 'pile' }))}
                    accessibilityRole="button"
                    accessibilityLabel={`Ortadan taş çek, ${p.pile} taş kaldı`}
                  >
                    <View>
                      {p.pile > 2 && <View style={[o.under, { top: 5, left: 3 }]}><TileBack w={44} /></View>}
                      {p.pile > 1 && <View style={[o.under, { top: 2.5, left: 1.5 }]}><TileBack w={44} /></View>}
                      {p.pile > 0 ? <TileBack w={44} /> : <View style={{ width: 44, height: tileHeight(44) }} />}
                    </View>
                  </PressableScale>
                </Glow>
                <View style={{ transform: [{ rotate: '5deg' }] }}>
                  <Tile id={p.indicator} w={44} />
                </View>
              </View>
              <Text style={o.small}>{draw ? 'Taş çek' : `${p.pile} taş · gösterge`}</Text>
            </View>
            {p.discards.map((d, seat) => {
              const place = placeOf(seat, t.mySeat, 4);
              const take = draw && seat === left && side !== undefined;
              const shown = d.slice(-2);
              if (!shown.length) return null;
              return (
                <View key={seat} style={[o.corner, CORNER[place]]}>
                  <Glow on={take} radius={6}>
                    <PressableScale
                      disabled={!take}
                      onPress={() => (tapHaptic(), void onMove({ draw: 'side' }))}
                      accessibilityRole="button"
                      accessibilityLabel={take ? `Yerden al: ${tileName(shown[shown.length - 1], okey)}` : 'Atılan taşlar'}
                      style={{ width: CORNER_W, height: tileHeight(CORNER_W) }}
                    >
                      {shown.map((id, i) =>
                        i === shown.length - 1 ? (
                          <Fly key={`${t.hand}-${id}`} from={FROM[place]} style={StyleSheet.absoluteFill}>
                            <Tile id={id} w={CORNER_W} okey={okey} />
                          </Fly>
                        ) : (
                          <View key={`${t.hand}-${id}`} style={[StyleSheet.absoluteFill, { opacity: 0.7, transform: [{ translateX: -5 }, { translateY: -4 }, { rotate: '-9deg' }] }]}>
                            <Tile id={id} w={CORNER_W} okey={okey} />
                          </View>
                        ),
                      )}
                    </PressableScale>
                  </Glow>
                </View>
              );
            })}
          </>
        )}
      </Stage>
      {p && t.mine && t.status === 'playing' && <RackView key={t.hand} t={t} okey={okey} width={width} onMove={onMove} />}
    </View>
  );
}

/** Two rows on a walnut rack. A tile is dragged to a place, or touched and then its new place; dragged up, it is discarded. */
function RackView({ t, okey, width, onMove }: { t: OkeyTable; okey: number; width: number; onMove: Move }) {
  const hand = useMemo(() => t.mine?.hand ?? [], [t.mine]);
  const mine = isMyTurn(t);
  const may = mine && t.pub?.phase === 'discard';
  const drew = t.mine?.drew ?? null;
  const win = t.mine?.win ?? null;

  const [rack, setRack] = useState<Rack>(() => arrangeRuns(hand, okey));
  const [held, setHeld] = useState(hand);
  if (held !== hand) {
    // The hand moved on: what left goes, what came finds a place; the rest stays where it was put.
    setHeld(hand);
    setRack(syncRack(rack, hand));
  }
  const [picked, setPicked] = useState<number | null>(null);
  const [gone, setGone] = useState<number | null>(null);
  const [drag, setDrag] = useState<number | null>(null);
  const [at] = useState(() => new Animated.ValueXY());

  const slot = Math.floor((width - 28) / RACK_ROW);
  const w = slot - 2;
  const h = tileHeight(w);
  const rowH = h + 8;
  const sel = picked !== null && rack.includes(picked) ? picked : null;

  const discard = (tile: number) => {
    setPicked(null);
    setGone(tile);
    pressHaptic();
    void onMove({ discard: tile }).finally(() => setGone(null));
  };
  const slotAt = (x: number, y: number) => {
    const col = Math.floor(x / slot);
    const row = Math.floor(y / rowH);
    return col < 0 || col >= RACK_ROW || row < 0 || row > 1 ? -1 : row * RACK_ROW + col;
  };

  const touch = useRef({ slot: -1, x: 0, y: 0, px: 0, py: 0, moved: false });
  const began = (e: GestureResponderEvent) => {
    const { locationX: x, locationY: y, pageX: px, pageY: py } = e.nativeEvent;
    touch.current = { slot: slotAt(x, y), x, y, px, py, moved: false };
  };
  const moved = (e: GestureResponderEvent) => {
    const st = touch.current;
    const tile = st.slot >= 0 ? rack[st.slot] : null;
    if (tile === null) return;
    const dx = e.nativeEvent.pageX - st.px;
    const dy = e.nativeEvent.pageY - st.py;
    if (!st.moved) {
      if (Math.hypot(dx, dy) < 7) return;
      st.moved = true;
      setDrag(tile);
      tapHaptic();
    }
    at.setValue({ x: dx, y: dy });
  };
  const dropped = () => {
    setDrag(null);
    at.setValue({ x: 0, y: 0 });
  };
  const ended = (e: GestureResponderEvent) => {
    const st = touch.current;
    dropped();
    if (st.slot < 0) return;
    const tile = rack[st.slot];
    if (st.moved) {
      if (tile === null) return;
      const x = st.x + e.nativeEvent.pageX - st.px;
      const y = st.y + e.nativeEvent.pageY - st.py;
      const to = slotAt(x, y);
      if (to >= 0) {
        playTable('tile');
        setRack(moveOnRack(rack, st.slot, to));
      } else if (may && y < -24) discard(tile);
      return;
    }
    // A touch: pick a tile; with one picked, an empty place takes it.
    if (tile !== null) {
      tapHaptic();
      setPicked(sel === tile ? null : tile);
    } else if (sel !== null) {
      playTable('tile');
      setRack(moveOnRack(rack, rack.indexOf(sel), st.slot));
      setPicked(null);
    }
  };

  const out = may ? (win !== null && (sel === null || sel === win) ? win : sel) : null;
  return (
    <View style={o.dock}>
      <View style={o.bar}>
        <GlassButton label="Seri diz" icon="reorder-three" onPress={() => (tapHaptic(), playTable('tile'), setRack(arrangeRuns(hand, okey)))} />
        <GlassButton label="Çift diz" icon="copy-outline" onPress={() => (tapHaptic(), playTable('tile'), setRack(arrangePairs(hand, okey)))} />
        <View style={{ flex: 1 }} />
        {may && win !== null && out === win ? (
          <GoldButton small icon="sparkles" label="Eli bitir" onPress={() => discard(win)} />
        ) : may ? (
          <GoldButton small icon="arrow-up" label="Taşı at" disabled={out === null} onPress={() => out !== null && discard(out)} />
        ) : mine ? (
          <Text style={o.turn}>Taş çek</Text>
        ) : null}
      </View>
      <View style={[o.rack, { paddingHorizontal: (width - 8 - slot * RACK_ROW) / 2 - 2 }]}>
        <LinearGradient colors={WOOD} style={[StyleSheet.absoluteFill, { borderRadius: 18 }]} />
        <View style={[StyleSheet.absoluteFill, o.rackRim]} pointerEvents="none" />
        <LinearGradient pointerEvents="none" colors={['rgba(255,215,160,0.4)', 'rgba(255,215,160,0)']} style={o.rackLight} />
        {/* The tiles take no touches: one place (this view) hears the finger, so its coordinates are always its own. */}
        <View
          onStartShouldSetResponder={() => true}
          onMoveShouldSetResponder={() => true}
          onResponderTerminationRequest={() => false}
          onResponderGrant={began}
          onResponderMove={moved}
          onResponderRelease={ended}
          onResponderTerminate={dropped}
          style={{ width: slot * RACK_ROW, height: rowH * 2 }}
        >
          {[0, 1].map((row) => (
            <View key={row} pointerEvents="none" style={[o.ledge, { top: rowH * row + h + 1, width: slot * RACK_ROW }]}>
              <LinearGradient colors={[GOLD.light, GOLD.mid, GOLD.deep]} style={StyleSheet.absoluteFill} />
            </View>
          ))}
          {Array.from({ length: RACK_SLOTS }, (_, i) => {
            const id = rack[i] ?? null;
            if (id === null || id === gone) return null;
            const box: ViewStyle = { position: 'absolute', left: (i % RACK_ROW) * slot + 1, top: Math.floor(i / RACK_ROW) * rowH + 1, zIndex: drag === id ? 5 : 1 };
            const lift = drag === id || sel === id;
            return (
              <Animated.View key={id} pointerEvents="none" style={[box, drag === id ? { transform: [...at.getTranslateTransform(), { scale: 1.16 }] } : sel === id ? { transform: [{ translateY: -8 }] } : null]}>
                <Fly from={id === drew ? { x: 0, y: -120 } : null} turn={0}>
                  <Glow on={may && (id === win || (win === null && id === drew))} radius={5} color={id === win ? GOLD.light : '#FF6FA8'}>
                    <Tile id={id} w={w} okey={okey} lift={lift} />
                  </Glow>
                </Fly>
              </Animated.View>
            );
          })}
        </View>
      </View>
      <Text style={o.hint}>{may ? 'Atmak için taşı yukarı sürükle ya da dokunup “Taşı at”a bas.' : mine ? 'Ortadan ya da solundaki oyuncunun attığından taş al.' : 'Sıranı beklerken taşlarını sürükleyip dizebilirsin.'}</Text>
    </View>
  );
}

const CORNER: Record<Place, ViewStyle> = {
  bottom: { right: 38, bottom: 34 },
  right: { right: 38, top: 40 },
  top: { left: 38, top: 40 },
  left: { left: 38, bottom: 34 },
};
const o = StyleSheet.create({
  center: { ...StyleSheet.absoluteFill, alignItems: 'center', justifyContent: 'center' },
  middle: { flexDirection: 'row', alignItems: 'center', gap: 16 },
  under: { position: 'absolute' },
  small: { marginTop: 10, color: 'rgba(255,240,214,0.9)', fontSize: 12, lineHeight: 16, fontWeight: '700', textShadowColor: 'rgba(0,0,0,0.7)', textShadowRadius: 4 },
  corner: { position: 'absolute' },
  dock: { paddingHorizontal: 4, gap: 8, marginTop: 10 },
  bar: { flexDirection: 'row', alignItems: 'center', gap: 8, minHeight: 38, paddingHorizontal: 6 },
  turn: { color: GOLD.light, fontSize: 14, lineHeight: 18, fontWeight: '800' },
  rack: { borderRadius: 18, paddingTop: 10, paddingBottom: 10, boxShadow: '0 10px 22px rgba(0,0,0,0.55)' },
  rackRim: { borderRadius: 18, borderWidth: 1.5, borderColor: 'rgba(226,176,78,0.75)', boxShadow: 'inset 0 4px 12px rgba(0,0,0,0.55)' },
  rackLight: { position: 'absolute', left: 10, right: 10, top: 2, height: 8, borderTopLeftRadius: 16, borderTopRightRadius: 16 },
  ledge: { position: 'absolute', left: 0, height: 3, borderRadius: 2, overflow: 'hidden', opacity: 0.9 },
  hint: { textAlign: 'center', color: 'rgba(255,255,255,0.66)', fontSize: 11, lineHeight: 15 },
});
