// Batak on this phone: the trick in the middle, everyone's bid and tricks under their name, my thirteen cards as a fan
// (those I may not play stay dark), and the bid and the trump asked when they are mine to say.
import { memo, useCallback, useMemo, useRef, useState } from 'react';
import { Image, Pressable, StyleSheet, View, type ViewStyle } from 'react-native';

import { PressableScale } from '@/components/fx/surface';
import { ART, GOLD, RED } from '@/components/tables/art';
import { Fly, FROM, useMoment, usePieceScale } from '@/components/tables/kit';
import { Card, cardHeight } from '@/components/tables/pieces';
import { Gather, Glow, Stage } from '@/components/tables/stage';
import { Text } from '@/components/text';
import { pressHaptic, tapHaptic } from '@/lib/haptics';
import { cardName, isRedSuit, sortHand, SUITS } from '@/lib/tables/cards';
import { isMyTurn, placeOf, type BatakTable, type Place } from '@/lib/tables/view';
import { fonts } from '@/theme';

type Move = (move: Record<string, number | string>) => Promise<boolean>;

/** Drawn again only for a new table (its callers keep `onSit` and `onMove` the same). */
export const BatakBoard = memo(function BatakBoard({ t, onSit, onMove, width }: { t: BatakTable; onSit: ((seat: number) => void) | null; onMove: Move; width: number }) {
  const p = t.pub;
  const TRICK_W = Math.round(82 * usePieceScale());
  const across = Math.round(TRICK_W * 1.74);
  const down = Math.round(TRICK_W * 1.48);
  const SPOT: Record<Place, ViewStyle> = {
    bottom: { left: across / 2, top: down },
    right: { left: across, top: down / 2 },
    top: { left: across / 2, top: 0 },
    left: { left: 0, top: down / 2 },
  };
  const mine = isMyTurn(t);
  const lastKey = p?.last ? `${t.hand}-${p.last.no}` : null;
  const show = useMoment(lastKey, 1350);
  const taken = !!p && !p.trick.length && show && p.last ? p.last : null;
  const cards = p ? (taken ? taken.trick : p.trick) : [];
  const notes = t.seats.map((_, i) => {
    if (!p || t.status === 'waiting') return null;
    if (p.phase === 'bid') return p.bids[i] === null ? null : p.bids[i] ? `${p.bids[i]} dedi` : 'Pas';
    return i === p.bidder ? `${p.tricks[i]} / ${p.bid} el` : `${p.tricks[i]} el`;
  });
  // The same picture from packet to packet, so the bidder's place isn't drawn again for it.
  const bidder = p && p.phase !== 'bid' && p.trump >= 0 ? p.bidder : -1;
  const trump = p?.trump ?? -1;
  const n = t.seats.length;
  const badges = useMemo(() => Array.from({ length: n }, (_, i) => (i === bidder ? <Trump key="k" suit={trump} size={22} /> : null)), [n, bidder, trump]);
  return (
    <View style={{ flex: 1 }}>
      <Stage t={t} onSit={onSit} lit={mine} notes={notes} badges={badges}>
        {p && (
          <>
            <Gather to={taken ? placeOf(taken.winner, t.mySeat, 4) : null} style={b.center}>
              <View style={{ width: across + TRICK_W, height: down + cardHeight(TRICK_W) }}>
                {cards.map((x) => {
                  const place = placeOf(x.seat, t.mySeat, 4);
                  return (
                    <View key={`${t.hand}-${x.card}`} style={[b.played, SPOT[place]]}>
                      <Fly from={FROM[place]}>
                        <Glow on={!!taken && taken.winner === x.seat} radius={7}>
                          <Card id={x.card} w={TRICK_W} />
                        </Glow>
                      </Fly>
                    </View>
                  );
                })}
              </View>
            </Gather>
            {p.trump >= 0 && (
              <View style={b.trump} pointerEvents="none">
                <Trump suit={p.trump} size={40} />
                <Text style={b.trumpText}>Koz</Text>
              </View>
            )}
            {!cards.length && t.status === 'playing' && p.phase !== 'play' && (
              <View style={b.center} pointerEvents="none">
                <Text style={b.say}>{p.phase === 'bid' ? (p.bid ? `En yüksek söz: ${p.bid}` : 'Söz sırası') : 'Koz seçiliyor'}</Text>
              </View>
            )}
          </>
        )}
      </Stage>
      {/* While the bids go round the place for them stays, so the table doesn't grow and shrink at each turn. */}
      {p && t.mine && t.status === 'playing' && (p.phase === 'bid' || p.phase === 'trump') && (
        <View style={b.askBox}>
          {mine && p.phase === 'bid' ? (
            <Bids bid={p.bid} onMove={onMove} />
          ) : mine && p.phase === 'trump' ? (
            <Trumps onMove={onMove} />
          ) : (
            <Text style={b.wait}>{p.phase === 'bid' ? 'Söz sırası bekleniyor…' : 'Koz seçiliyor…'}</Text>
          )}
        </View>
      )}
      {t.mine && t.status === 'playing' && <Hand t={t} width={width} onMove={onMove} />}
    </View>
  );
});

function Trump({ suit, size }: { suit: number; size: number }) {
  return (
    <View style={[b.suit, { width: size, height: size, borderRadius: size / 2 }]}>
      <Image source={ART.suits[suit]} style={{ width: size * 0.6, height: size * 0.6, tintColor: isRedSuit(suit) ? RED : '#17151E' }} accessibilityLabel={`Koz ${SUITS[suit]}`} />
    </View>
  );
}

function Bids({ bid, onMove }: { bid: number; onMove: Move }) {
  const [busy, setBusy] = useState(false);
  const say = (n: number) => {
    setBusy(true);
    pressHaptic();
    void onMove({ bid: n }).finally(() => setBusy(false));
  };
  const from = Math.max(5, bid + 1);
  return (
    <View style={b.ask}>
      <Text style={b.askText}>Kaç el alırsın?</Text>
      <View style={b.chips}>
        <PressableScale disabled={busy} onPress={() => say(0)} accessibilityRole="button" accessibilityLabel="Pas geç" style={[b.chip, { minWidth: 62 }]}>
          <Text style={b.chipText}>Pas</Text>
        </PressableScale>
        {Array.from({ length: 14 - from }, (_, i) => from + i).map((n) => (
          <PressableScale key={n} disabled={busy} onPress={() => say(n)} accessibilityRole="button" accessibilityLabel={`${n} el`} style={[b.chip, b.chipGold]}>
            <Text style={[b.chipText, { color: GOLD.ink }]}>{n}</Text>
          </PressableScale>
        ))}
      </View>
    </View>
  );
}

function Trumps({ onMove }: { onMove: Move }) {
  const [busy, setBusy] = useState(false);
  return (
    <View style={b.ask}>
      <Text style={b.askText}>Kozu seç</Text>
      <View style={b.chips}>
        {SUITS.map((name, s) => (
          <PressableScale
            key={name}
            disabled={busy}
            onPress={() => {
              setBusy(true);
              pressHaptic();
              void onMove({ trump: s }).finally(() => setBusy(false));
            }}
            accessibilityRole="button"
            accessibilityLabel={`Koz ${name}`}
            style={b.trumpPick}
          >
            <Image source={ART.suits[s]} style={{ width: 28, height: 28, tintColor: isRedSuit(s) ? RED : '#17151E' }} />
            <Text style={b.trumpName}>{name}</Text>
          </PressableScale>
        ))}
      </View>
    </View>
  );
}

function Hand({ t, width, onMove }: { t: BatakTable; width: number; onMove: Move }) {
  const p = t.pub!;
  const mine = isMyTurn(t) && p.phase === 'play';
  const legal = t.mine?.legal ?? [];
  const handKey = (t.mine?.hand ?? []).join();
  // Sorted once for a hand and a trump, not on every packet.
  // eslint-disable-next-line react-hooks/exhaustive-deps
  const hand = useMemo(() => sortHand(t.mine?.hand ?? [], p.trump), [handKey, p.trump]);
  const [up, setUp] = useState<number | null>(null);
  const [gone, setGone] = useState<number | null>(null);
  // A card on its way: another before its answer is not sent (one move at a time) and must not bring it back into the
  // fan. A ref, as `play` stays the same for the cards.
  const going = useRef(false);
  const shown = hand.filter((c) => c !== gone);
  const n = shown.length;
  const w = Math.min(84, Math.round(width * 0.205));
  const step = n > 1 ? Math.min(w * 0.72, (width - 20 - w) / (n - 1)) : 0;
  const total = w + step * Math.max(0, n - 1);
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
    <View style={b.dock}>
      <View style={{ width: total, height: cardHeight(w) + 34 }}>
        {shown.map((c, i) => {
          const ok = mine && legal.includes(c);
          return <HandCard key={`${t.hand}-${c}`} c={c} i={i} off={n > 1 ? i / (n - 1) - 0.5 : 0} step={step} w={w} ok={ok} dim={mine && !ok} lifted={up === c && ok} onUp={setUp} onPlay={play} />;
        })}
      </View>
      <Text style={b.hint}>{mine ? (up !== null && legal.includes(up) ? 'Oynamak için karta bir daha dokun.' : 'Sıra sende: parlak kartlardan birini seç.') : p.phase === 'play' ? 'Sıranı bekle…' : 'Kartlarına bak, sözünü düşün.'}</Text>
    </View>
  );
}

/** One card of my fan: drawn again only when it moves, is lifted or may be played. */
const HandCard = memo(function HandCard({ c, i, off, step, w, ok, dim, lifted, onUp, onPlay }: { c: number; i: number; off: number; step: number; w: number; ok: boolean; dim: boolean; lifted: boolean; onUp: (c: number) => void; onPlay: (c: number) => void }) {
  return (
    <Pressable
      disabled={!ok}
      onPress={() => (lifted ? onPlay(c) : (tapHaptic(), onUp(c)))}
      accessibilityRole="button"
      accessibilityLabel={lifted ? `${cardName(c)}, oyna` : cardName(c)}
      style={{ position: 'absolute', left: i * step, top: 24 + off * off * 28 - (lifted ? 22 : ok ? 6 : 0), transform: [{ rotate: `${off * 10}deg` }] }}
    >
      <Fly from={{ x: -off * 200, y: -220 }} delay={i * 35} turn={-24}>
        <Glow on={lifted} radius={w * 0.12}>
          <Card id={c} w={w} dim={dim} />
        </Glow>
      </Fly>
    </Pressable>
  );
});

/** The bids' place: two rows of chips and their question. */
const ASK_H = 20 + 8 + 46 * 2 + 8 + 10;
const b = StyleSheet.create({
  center: { ...StyleSheet.absoluteFill, alignItems: 'center', justifyContent: 'center' },
  played: { position: 'absolute' },
  trump: { position: 'absolute', left: 40, top: 46, alignItems: 'center', gap: 2 },
  trumpText: { color: GOLD.light, fontSize: 12, lineHeight: 16, fontWeight: '800', textShadowColor: 'rgba(0,0,0,0.8)', textShadowRadius: 4 },
  suit: { alignItems: 'center', justifyContent: 'center', backgroundColor: '#FFF6E2', borderWidth: 1.5, borderColor: GOLD.mid, boxShadow: '0 2px 6px rgba(0,0,0,0.5)' },
  say: { overflow: 'hidden', paddingHorizontal: 18, paddingVertical: 8, borderRadius: 20, backgroundColor: 'rgba(5,12,30,0.66)', color: GOLD.light, fontSize: 18, lineHeight: 24, fontFamily: fonts.display, textShadowColor: 'rgba(0,0,0,0.8)', textShadowRadius: 6 },
  ask: { alignItems: 'center', gap: 8, marginTop: 10 },
  askBox: { minHeight: ASK_H, justifyContent: 'center' },
  wait: { textAlign: 'center', color: 'rgba(255,255,255,0.75)', fontSize: 14, lineHeight: 20, fontWeight: '700' },
  askText: { color: '#FFFFFF', fontSize: 15, lineHeight: 20, fontFamily: fonts.display },
  chips: { flexDirection: 'row', flexWrap: 'wrap', justifyContent: 'center', gap: 8, paddingHorizontal: 8 },
  chip: { minWidth: 46, height: 46, paddingHorizontal: 10, borderRadius: 23, alignItems: 'center', justifyContent: 'center', backgroundColor: 'rgba(255,255,255,0.12)', borderWidth: 1, borderColor: 'rgba(255,255,255,0.22)' },
  chipGold: { backgroundColor: GOLD.base, borderColor: GOLD.light, boxShadow: '0 4px 12px rgba(242,199,110,0.3)' },
  chipText: { color: '#FFFFFF', fontSize: 16, lineHeight: 20, fontFamily: fonts.display },
  trumpPick: { width: 68, height: 68, borderRadius: 18, alignItems: 'center', justifyContent: 'center', gap: 3, backgroundColor: '#FFF8E8', borderWidth: 2, borderColor: GOLD.mid, boxShadow: '0 6px 16px rgba(0,0,0,0.5)' },
  trumpName: { color: '#2A2028', fontSize: 11, lineHeight: 14, fontWeight: '800' },
  dock: { alignItems: 'center', marginTop: 2, gap: 4 },
  hint: { color: 'rgba(255,255,255,0.75)', fontSize: 12, lineHeight: 16, fontWeight: '600' },
});
