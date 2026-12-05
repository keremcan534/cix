// Pişti on this phone: the pile in the middle, what each side took, and my four cards. A card is lifted by the first
// touch and played by the second.
import { memo, useCallback, useRef, useState } from 'react';
import { Pressable, StyleSheet, View, type ViewStyle } from 'react-native';

import { GOLD } from '@/components/tables/art';
import { Burst, Fly, FROM, useMoment, usePieceScale } from '@/components/tables/kit';
import { Card, CardBack, cardHeight } from '@/components/tables/pieces';
import { Gather, Glow, Stage } from '@/components/tables/stage';
import { Text } from '@/components/text';
import { pressHaptic, tapHaptic } from '@/lib/haptics';
import { cardName, tiltOf } from '@/lib/tables/cards';
import { isMyTurn, placeOf, type PistiTable, type Place } from '@/lib/tables/view';

type Move = (move: Record<string, number | string>) => Promise<boolean>;

/** Drawn again only for a new table (its callers keep `onSit` and `onMove` the same). */
export const PistiBoard = memo(function PistiBoard({ t, onSit, onMove, width }: { t: PistiTable; onSit: ((seat: number) => void) | null; onMove: Move; width: number }) {
  const p = t.pub;
  const PILE_W = Math.round(104 * usePieceScale());
  const n = t.seats.length;
  const mine = isMyTurn(t);
  const last = p?.last ?? null;
  const key = last ? `${t.hand}-${last.card}` : null;
  const show = useMoment(key, last?.pisti ? 1700 : 1150);
  // The pile that was just taken: the server already shows an empty middle.
  const [seen, setSeen] = useState<number[]>([]);
  if (p && p.pile.length && p.pile.join() !== seen.join()) setSeen(p.pile);
  const taking = !!last?.took && show;
  const pile = taking ? [...seen.filter((c) => c !== last.card), last.card] : (p?.pile ?? []);
  const hidden = taking ? 0 : (p?.hidden ?? 0);
  const buried = taking ? 0 : Math.max(0, (p?.pileCount ?? 0) - pile.length - hidden);
  return (
    <View style={{ flex: 1 }}>
      <Stage t={t} onSit={onSit} lit={mine} notes={t.status === 'playing' ? t.seats.map((_, i) => `${p?.counts[i] ?? 0} kart`) : undefined}>
        {p && (
          <>
            <Gather to={taking ? placeOf(last.seat, t.mySeat, n) : null} after={last?.pisti ? 1050 : 550} style={q.center}>
              <View style={{ width: PILE_W, height: cardHeight(PILE_W) }}>
                {Array.from({ length: Math.min(3, hidden) }, (_, i) => (
                  <View key={`h${i}`} style={[StyleSheet.absoluteFill, { transform: [{ rotate: `${-16 + i * 11}deg` }, { translateX: -6 + i * 4 }] }]}>
                    <CardBack w={PILE_W} />
                  </View>
                ))}
                {pile.slice(-4).map((c) => (
                  <View key={`${t.hand}-${c}`} style={[StyleSheet.absoluteFill, { transform: [{ rotate: `${tiltOf(c)}deg` }, { translateX: tiltOf(c + 5) * 0.6 }] }]}>
                    <Fly from={last?.card === c ? FROM[placeOf(last.seat, t.mySeat, n)] : { x: 0, y: -60 }}>
                      <Card id={c} w={PILE_W} />
                    </Fly>
                  </View>
                ))}
              </View>
            </Gather>
            {!pile.length && !taking && t.status === 'playing' && (
              <View style={q.center} pointerEvents="none">
                <View style={[q.empty, { width: PILE_W, height: cardHeight(PILE_W) }]}>
                  <Text style={q.emptyText}>Yer boş</Text>
                </View>
              </View>
            )}
            <View style={q.deck} pointerEvents="none">
              {p.deck > 0 && (
                <View>
                  <View style={{ transform: [{ rotate: '-6deg' }] }}>
                    <CardBack w={46} />
                  </View>
                  <Text style={q.count}>{p.deck}</Text>
                </View>
              )}
            </View>
            {buried + hidden > 0 && (
              <View style={q.buried} pointerEvents="none">
                <Text style={q.buriedText}>{`Yerde ${p.pileCount} kart`}</Text>
              </View>
            )}
            {[0, 1].map((side) => {
              const place = placeOf(side, t.mySeat, n);
              // Two sides: mine (or the bottom one) and theirs, each pile beside the hand it belongs to.
              const at: Place = n === 4 ? (place === 'bottom' || place === 'top' ? 'bottom' : 'right') : place;
              return (
                <View key={side} style={[q.taken, TAKEN[at]]} pointerEvents="none">
                  {p.taken[side] > 0 && (
                    <View style={{ transform: [{ rotate: '82deg' }] }}>
                      <CardBack w={32} />
                    </View>
                  )}
                  <Text style={q.takenText}>{`${p.taken[side]} kart${p.pisti[side] ? ` · pişti ${p.pisti[side]}` : ''}`}</Text>
                </View>
              );
            })}
            {taking && last.pisti > 0 && <Burst text="PİŞTİ!" sub={`+${last.pisti}`} />}
          </>
        )}
      </Stage>
      {t.mine && t.status === 'playing' && <Hand t={t} width={width} onMove={onMove} />}
    </View>
  );
});

function Hand({ t, width, onMove }: { t: PistiTable; width: number; onMove: Move }) {
  const mine = isMyTurn(t);
  const hand = t.mine?.hand ?? [];
  const [up, setUp] = useState<number | null>(null);
  const [gone, setGone] = useState<number | null>(null);
  // A card on its way: another before its answer is not sent (one move at a time) and must not bring it back into the
  // hand. A ref, as `play` stays the same for the cards.
  const going = useRef(false);
  const w = Math.min(92, Math.floor((width - 40) / 4));
  const shown = hand.filter((c) => c !== gone);
  const play = useCallback(
    (c: number) => {
      if (going.current) return;
      going.current = true;
      setUp(null);
      setGone(c);
      pressHaptic();
      void onMove({ card: c }).finally(() => {
        going.current = false;
        setGone(null);
      });
    },
    [onMove],
  );
  return (
    <View style={q.dock}>
      <View style={[q.hand, { height: cardHeight(w) + 26 }]}>
        {shown.map((c, i) => {
          const off = i - (shown.length - 1) / 2;
          return <HandCard key={`${t.hand}-${c}`} c={c} i={i} off={off} w={w} mine={mine} lifted={up === c} onUp={setUp} onPlay={play} />;
        })}
      </View>
      <Text style={q.hint}>{mine ? (up !== null && hand.includes(up) ? 'Oynamak için karta bir daha dokun.' : 'Sıra sende: bir kart seç.') : 'Rakibin oynuyor…'}</Text>
    </View>
  );
}

/** One card of my hand: drawn again only when it moves or is lifted. */
const HandCard = memo(function HandCard({ c, i, off, w, mine, lifted, onUp, onPlay }: { c: number; i: number; off: number; w: number; mine: boolean; lifted: boolean; onUp: (c: number) => void; onPlay: (c: number) => void }) {
  return (
    <Pressable
      disabled={!mine}
      onPress={() => (lifted ? onPlay(c) : (tapHaptic(), onUp(c)))}
      accessibilityRole="button"
      accessibilityLabel={lifted ? `${cardName(c)}, oyna` : cardName(c)}
      style={{ marginHorizontal: 3, transform: [{ rotate: `${off * 4}deg` }, { translateY: Math.abs(off) * 5 - (lifted ? 18 : 0) }, { scale: lifted ? 1.06 : 1 }] }}
    >
      <Fly from={{ x: -off * 60, y: -190 }} delay={i * 80} turn={-20}>
        <Glow on={mine && lifted} radius={w * 0.12}>
          <Card id={c} w={w} />
        </Glow>
      </Fly>
    </Pressable>
  );
});

const TAKEN: Partial<Record<Place, ViewStyle>> = {
  bottom: { right: 38, bottom: 44, alignItems: 'flex-end' },
  top: { right: 38, top: 46, alignItems: 'flex-end' },
  right: { right: 38, top: 46, alignItems: 'flex-end' },
};
const q = StyleSheet.create({
  center: { ...StyleSheet.absoluteFill, alignItems: 'center', justifyContent: 'center' },
  empty: { borderRadius: 10, backgroundColor: 'rgba(0,0,0,0.22)', borderWidth: 1.5, borderStyle: 'dashed', borderColor: 'rgba(255,233,176,0.45)', alignItems: 'center', justifyContent: 'center' },
  emptyText: { color: GOLD.light, fontSize: 13, lineHeight: 17, fontWeight: '700' },
  deck: { position: 'absolute', left: 40, top: 46 },
  count: { position: 'absolute', right: -10, bottom: -4, minWidth: 20, textAlign: 'center', overflow: 'hidden', borderRadius: 10, backgroundColor: 'rgba(0,0,0,0.75)', color: GOLD.light, fontSize: 11, lineHeight: 18, fontWeight: '800' },
  buried: { position: 'absolute', left: 36, bottom: 44, paddingHorizontal: 10, paddingVertical: 3, borderRadius: 999, backgroundColor: 'rgba(4,20,14,0.62)' },
  buriedText: { color: 'rgba(255,240,214,0.9)', fontSize: 12, lineHeight: 16, fontWeight: '700', textShadowColor: 'rgba(0,0,0,0.7)', textShadowRadius: 4 },
  taken: { position: 'absolute', gap: 2 },
  takenText: { color: GOLD.light, fontSize: 12, lineHeight: 16, fontWeight: '800', textShadowColor: 'rgba(0,0,0,0.8)', textShadowRadius: 4 },
  dock: { marginTop: 12, gap: 16, alignItems: 'center' },
  hand: { flexDirection: 'row', alignItems: 'flex-end', justifyContent: 'center' },
  hint: { color: 'rgba(255,255,255,0.75)', fontSize: 12, lineHeight: 16, fontWeight: '600' },
});
