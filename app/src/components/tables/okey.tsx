// Okey on this phone: the pile and the indicator in the middle, everyone's discards at their right hand, and my own rack
// of two rows, where tiles are moved with a finger. The rack's order is only here; what I hold the server says.
import { memo, useMemo, useRef, useState } from 'react';
import { Animated, Image, StyleSheet, View, type GestureResponderEvent, type ViewStyle } from 'react-native';

import { PressableScale } from '@/components/fx/surface';
import { ART, GOLD } from '@/components/tables/art';
import { Fly, FROM, GlassButton, GoldButton, usePieceScale } from '@/components/tables/kit';
import { Tile, TileBack, tileHeight } from '@/components/tables/pieces';
import { Glow, Stage } from '@/components/tables/stage';
import { Text } from '@/components/text';
import { tapHaptic, pressHaptic } from '@/lib/haptics';
import { playTable } from '@/lib/table-sound';
import { arrangePairs, arrangeRuns, moveOnRack, okeyFace, RACK_ROW, RACK_SLOTS, syncRack, tileName, type Rack } from '@/lib/tables/tiles';
import { isMyTurn, placeOf, seatAt, type OkeyTable, type Place } from '@/lib/tables/view';

type Move = (move: Record<string, number | string>) => Promise<boolean>;

/** Drawn again only for a new table (its callers keep `onSit` and `onMove` the same). */
export const OkeyBoard = memo(function OkeyBoard({ t, onSit, onMove, width }: { t: OkeyTable; onSit: ((seat: number) => void) | null; onMove: Move; width: number }) {
  const p = t.pub;
  const big = usePieceScale();
  const PILE_W = Math.round(58 * big);
  const CORNER_W = Math.round(44 * big);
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
                      {p.pile > 2 && <View style={[o.under, { top: 5, left: 3 }]}><TileBack w={PILE_W} /></View>}
                      {p.pile > 1 && <View style={[o.under, { top: 2.5, left: 1.5 }]}><TileBack w={PILE_W} /></View>}
                      {p.pile > 0 ? <TileBack w={PILE_W} /> : <View style={{ width: PILE_W, height: tileHeight(PILE_W) }} />}
                    </View>
                  </PressableScale>
                </Glow>
                <View style={{ transform: [{ rotate: '5deg' }] }}>
                  <Tile id={p.indicator} w={PILE_W} />
                </View>
              </View>
              <View style={o.tag}>
                <Text style={o.small}>{draw ? 'Taş çek' : `${p.pile} taş kaldı`}</Text>
              </View>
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
});

/** Two rows on a walnut rack. A tile is dragged to a place, or touched and then its new place; dragged up, it is discarded. */
function RackView({ t, okey, width, onMove }: { t: OkeyTable; okey: number; width: number; onMove: Move }) {
  // Each packet brings a new array: the same tiles count as the same hand, so the rack isn't laid out again.
  const handKey = (t.mine?.hand ?? []).join();
  // eslint-disable-next-line react-hooks/exhaustive-deps
  const hand = useMemo(() => t.mine?.hand ?? [], [handKey]);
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
    // A tile on its way ("Eli bitir" tapped twice, a second tile dragged up): not sent (one move at a time), and the
    // first stays off the rack.
    if (gone !== null) return;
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
        <View style={o.rackArt} pointerEvents="none">
          <Image source={ART.rack} resizeMode="stretch" fadeDuration={0} style={{ width: '100%', height: '100%' }} />
        </View>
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
            <View key={row} pointerEvents="none" style={[o.ledge, { top: rowH * row + h + 1, width: slot * RACK_ROW }]} />
          ))}
          {Array.from({ length: RACK_SLOTS }, (_, i) => {
            const id = rack[i] ?? null;
            if (id === null || id === gone) return null;
            return (
              <RackTile
                key={id}
                id={id}
                left={(i % RACK_ROW) * slot + 1}
                top={Math.floor(i / RACK_ROW) * rowH + 1}
                w={w}
                okey={okey}
                at={drag === id ? at : null}
                up={sel === id}
                drew={id === drew}
                glow={!may ? null : id === win ? GOLD.light : win === null && id === drew ? '#FF6FA8' : null}
              />
            );
          })}
        </View>
      </View>
      <Text style={o.hint}>{may ? 'Atmak için taşı yukarı sürükle ya da dokunup “Taşı at”a bas.' : mine ? 'Ortadan ya da solundaki oyuncunun attığından taş al.' : 'Sıranı beklerken taşlarını sürükleyip dizebilirsin.'}</Text>
    </View>
  );
}

const DREW_FROM = { x: 0, y: -120 };
/** One tile on the rack. Plain values, so moving one tile or a packet doesn't draw the other fourteen again. */
const RackTile = memo(function RackTile({ id, left, top, w, okey, at, up, drew, glow }: { id: number; left: number; top: number; w: number; okey: number; at: Animated.ValueXY | null; up: boolean; drew: boolean; glow: string | null }) {
  return (
    <Animated.View pointerEvents="none" style={[{ position: 'absolute', left, top, zIndex: at ? 5 : 1 }, at ? { transform: [...at.getTranslateTransform(), { scale: 1.16 }] } : up ? { transform: [{ translateY: -8 }] } : null]}>
      <Fly from={drew ? DREW_FROM : null} turn={0}>
        <Glow on={glow !== null} radius={5} color={glow ?? undefined}>
          <Tile id={id} w={w} okey={okey} lift={!!at || up} />
        </Glow>
      </Fly>
    </Animated.View>
  );
});

const CORNER: Record<Place, ViewStyle> = {
  bottom: { right: 44, bottom: 44 },
  right: { right: 44, top: 46 },
  top: { left: 44, top: 46 },
  left: { left: 44, bottom: 44 },
};
const o = StyleSheet.create({
  center: { ...StyleSheet.absoluteFill, alignItems: 'center', justifyContent: 'center' },
  middle: { flexDirection: 'row', alignItems: 'center', gap: 16 },
  under: { position: 'absolute' },
  tag: { marginTop: 14, paddingHorizontal: 12, paddingVertical: 4, borderRadius: 999, backgroundColor: 'rgba(20,5,12,0.66)' },
  small: { color: GOLD.light, fontSize: 13, lineHeight: 17, fontWeight: '800' },
  corner: { position: 'absolute' },
  dock: { paddingHorizontal: 4, gap: 8, marginTop: 10 },
  bar: { flexDirection: 'row', alignItems: 'center', gap: 8, minHeight: 38, paddingHorizontal: 6 },
  turn: { color: GOLD.light, fontSize: 14, lineHeight: 18, fontWeight: '800' },
  rack: { borderRadius: 18, paddingTop: 10, paddingBottom: 10, boxShadow: '0 10px 22px rgba(0,0,0,0.55)' },
  rackArt: { ...StyleSheet.absoluteFill, borderRadius: 18, overflow: 'hidden' },
  ledge: { position: 'absolute', left: 0, height: 3, borderRadius: 2, backgroundColor: 'rgba(255,226,160,0.55)' },
  hint: { textAlign: 'center', color: 'rgba(255,255,255,0.8)', fontSize: 12, lineHeight: 16 },
});
