// The end of a hand or of the match, over the table: who won, what each got, and the wait for the next hand.
import Ionicons from '@expo/vector-icons/Ionicons';
import { LinearGradient } from 'expo-linear-gradient';
import { useEffect, useState } from 'react';
import { Animated, Image, ScrollView, StyleSheet, useWindowDimensions, View } from 'react-native';

import { EdgeLight } from '@/components/fx/surface';
import { Photo } from '@/components/photo';
import { ART, GOLD, RIM, TONE } from '@/components/tables/art';
import { BotFace, GlassButton, GoldButton, GoldRain, useSecondsLeft, useTableFx } from '@/components/tables/kit';
import { Tile } from '@/components/tables/pieces';
import { Text } from '@/components/text';
import { EACH } from '@/lib/tables/fiske';
import { okeyFace } from '@/lib/tables/tiles';
import { matchText, signed, type GameTable } from '@/lib/tables/view';
import { fonts } from '@/theme';

const nameOf = (t: GameTable, seat: number) => (seat === t.mySeat ? 'Sen' : (t.seats[seat]?.name ?? 'Boş koltuk'));
function title(t: GameTable) {
  if (!t.winners.length) return t.done ? 'Berabere bitti' : t.game === 'okey' ? 'Taş bitti, el berabere' : 'El bitti';
  const mine = t.mySeat >= 0 && t.winners.includes(t.mySeat);
  const names = t.winners.map((w) => nameOf(t, w)).join(' ve ');
  if (mine) return t.winners.length > 1 ? 'Takımın kazandı!' : t.done ? 'Kazandın!' : 'El senin!';
  return t.done ? `${names} kazandı` : `Eli ${names} aldı`;
}
/** What the hand gave each seat, where the game says so. */
function handPoints(t: GameTable, seat: number): number | null {
  if (!t.pub || t.game === 'ludo' || t.game === 'fiske') return null;
  if (t.game === 'okey') return t.pub.finish ? (t.pub.finish.seat === seat ? t.pub.finish.points : 0) : 0;
  if (t.game === 'pisti') return t.pub.result ? t.pub.result.total[seat % 2] : null;
  return t.pub.result ? t.pub.result.points[seat] : null;
}
function lines(t: GameTable): string[] {
  if (t.game === 'okey') {
    const f = t.pub?.finish;
    if (!f) return ['Ortadaki taşlar bitti; kimse puan almadı.'];
    const how = `${f.kind === 'pairs' ? 'çiftle' : 'seriyle'}${f.okey ? ', okey atarak' : ''}`;
    return [f.seat === t.mySeat ? `Eli ${how} bitirdin: +${f.points} puan` : `${nameOf(t, f.seat)} eli ${how} bitirdi: +${f.points} puan`];
  }
  if (t.game === 'batak') {
    const p = t.pub;
    if (!p?.result || p.bidder < 0) return [];
    const took = p.tricks[p.bidder];
    if (p.bidder === t.mySeat) return [`${p.bid} dedin, ${took} el aldın: ${p.result.made ? 'sözünü tuttun' : 'battın'}`];
    return [`${nameOf(t, p.bidder)} ${p.bid} dedi, ${took} el aldı: ${p.result.made ? 'sözünü tuttu' : 'battı'}`];
  }
  if (t.game === 'ludo') return t.winners.includes(t.mySeat) ? ['Bütün pullarını ilk sen eve soktun.'] : t.winners.length ? [`${nameOf(t, t.winners[0])} bütün pullarını eve soktu.`] : [];
  if (t.game === 'fiske') return [];
  const r = t.pub?.result;
  if (!r) return [];
  const side = (s: number) => `${nameOf(t, s)}${t.seats.length === 4 ? ` ve ${nameOf(t, s + 2)}` : ''}`;
  return [0, 1].map((s) => `${side(s)}: kart ${r.cards[s]} · çok kart ${r.most[s]} · pişti ${r.pisti[s]} = ${r.total[s]}`);
}

/**
 * `top`: where it starts, under the table's bar, which stays usable (put the table away, its menu). `room`: the height it
 * has there when the table lies in the room (Ludo, Fiske): a small card with only the cup, who won and the places.
 */
export function Result({ t, top = 0, room, onAgain, onLeave, busy }: { t: GameTable; top?: number; room?: number; onAgain: () => void; onLeave: () => void; busy: boolean }) {
  const { height: screen } = useWindowDimensions();
  const small = room !== undefined;
  const height = small ? top + room : screen;
  const { fx, still } = useTableFx();
  const [v] = useState(() => new Animated.Value(still ? 1 : 0));
  useEffect(() => {
    if (!still) Animated.spring(v, { toValue: 1, friction: 7, tension: 70, useNativeDriver: true }).start();
  }, [v, still]);
  // A short phone (360 × 640): a smaller cup leaves the scores room.
  const short = height - top < 640;
  const seated = t.mySeat >= 0;
  const won = seated && t.winners.includes(t.mySeat);
  const order = t.seats.map((_, i) => i).sort((a, b) => t.scores[b] - t.scores[a]);
  const finish = t.game === 'okey' ? t.pub?.finish : null;
  const okey = t.game === 'okey' && t.pub ? okeyFace(t.pub.indicator) : 0;
  return (
    <View style={[r.scrim, small && r.scrimSmall, { top }]}>
      {won && fx && <GoldRain height={height} />}
      <Animated.View style={[r.cardBox, { opacity: v.interpolate({ inputRange: [0, 0.5, 1], outputRange: [0, 1, 1], extrapolate: 'clamp' }), transform: [{ scale: v.interpolate({ inputRange: [0, 1], outputRange: [0.8, 1] }) }] }]}>
        <LinearGradient colors={RIM} locations={[0, 0.3, 0.75, 1]} style={r.rim}>
          <View style={[r.card, small && r.cardSmall]}>
            <LinearGradient colors={['#4A1430', '#200A16', '#12060C']} style={StyleSheet.absoluteFill} />
            <LinearGradient colors={[`${TONE[t.game].light}55`, 'rgba(0,0,0,0)']} style={r.top} />
            <EdgeLight strength={0.5} />
            <Image source={won || t.done ? ART.trophy : ART.rosette} fadeDuration={0} style={[r.prize, short && r.prizeShort]} />
            <Text style={r.title}>{title(t)}</Text>
            {!small && <Text style={r.sub}>{t.done ? 'Oyun bitti' : matchText(t)}</Text>}
            <ScrollView style={{ flexGrow: 0, maxHeight: small ? Math.max(92, room - AROUND) : Math.max(150, (height - top) * (short ? 0.5 : 0.42)) }} contentContainerStyle={{ gap: small ? 6 : 8 }}>
              {finish && finish.melds.length > 0 && (
                <View style={r.melds}>
                  {finish.melds.map((m, i) => (
                    <View key={i} style={r.meld}>
                      {m.map((id) => (
                        <Tile key={id} id={id} w={22} okey={okey} />
                      ))}
                    </View>
                  ))}
                </View>
              )}
              {(small ? [] : lines(t)).map((x) => (
                <Text key={x} style={r.line}>
                  {x}
                </Text>
              ))}
              {order.map((i, at) => {
                const who = t.seats[i];
                const got = handPoints(t, i);
                return (
                  <View key={i} style={[r.row, small && r.rowSmall, t.winners.includes(i) && r.rowWon]}>
                    <Text style={r.place}>{at + 1}</Text>
                    {who?.bot ? (
                      <BotFace seat={i} size={small ? 30 : 36} />
                    ) : !who ? (
                      <View style={[r.face, { alignItems: 'center', justifyContent: 'center', backgroundColor: '#3B3042' }]}>
                        <Ionicons name="person-outline" size={15} color={GOLD.light} />
                      </View>
                    ) : (
                      <Photo uri={who.avatarUrl ?? undefined} kind="face" style={r.face} />
                    )}
                    <Text style={r.name} numberOfLines={1}>
                      {nameOf(t, i)}
                    </Text>
                    {got !== null && got !== 0 && !t.done && <Text style={[r.got, got < 0 && { color: '#FF8A94' }]}>{got > 0 ? `+${got}` : signed(got)}</Text>}
                    <Text style={r.score}>{t.game === 'ludo' ? `${t.scores[i]}/${t.pieces}` : t.game === 'fiske' ? `${t.scores[i]}/${EACH}` : signed(t.scores[i])}</Text>
                  </View>
                );
              })}
            </ScrollView>
            <View style={small ? r.buttons : { gap: 10, marginTop: 4 }}>
              <Next t={t} busy={busy} onAgain={onAgain} />
              {t.done && (
                <View style={{ alignItems: 'center' }}>
                  <GlassButton label={seated ? 'Masadan kalk' : 'Kapat'} onPress={onLeave} />
                </View>
              )}
            </View>
          </View>
        </LinearGradient>
      </Animated.View>
    </View>
  );
}

/** The wait for the next hand. Its own piece: the seconds draw it, not the whole window with a win's sparks. */
function Next({ t, busy, onAgain }: { t: GameTable; busy: boolean; onAgain: () => void }) {
  const left = useSecondsLeft(t.done ? null : t.endsAt);
  if (t.mySeat >= 0) return <GoldButton icon={t.done ? 'refresh' : 'play'} label={t.done ? 'Yeniden oyna' : left !== null ? `Hemen devam (${left})` : 'Hemen devam'} onPress={onAgain} disabled={busy} />;
  return left !== null ? <Text style={r.sub}>{`Sonraki el ${left} sn sonra`}</Text> : null;
}

/** The small card without its places: its edges, the cup, the title and the buttons. */
const AROUND = 216;
const r = StyleSheet.create({
  scrim: { ...StyleSheet.absoluteFill, zIndex: 30, alignItems: 'center', justifyContent: 'center', padding: 18, backgroundColor: 'rgba(8,2,5,0.72)' },
  scrimSmall: { padding: 8 },
  cardSmall: { padding: 12, gap: 6 },
  rowSmall: { height: 38 },
  buttons: { flexDirection: 'row', alignItems: 'center', justifyContent: 'center', gap: 10, marginTop: 2 },
  cardBox: { width: '100%', maxWidth: 420 },
  rim: { borderRadius: 28, padding: 1.5, boxShadow: '0 20px 50px rgba(0,0,0,0.7), 0 0 40px rgba(242,199,110,0.25)' },
  card: { borderRadius: 26.5, overflow: 'hidden', padding: 18, gap: 8 },
  top: { position: 'absolute', left: 0, right: 0, top: 0, height: 120 },
  title: { textAlign: 'center', color: GOLD.light, fontSize: 26, lineHeight: 32, fontFamily: fonts.display },
  sub: { textAlign: 'center', color: 'rgba(255,255,255,0.72)', fontSize: 13, lineHeight: 18, fontWeight: '600', marginBottom: 4 },
  line: { textAlign: 'center', color: '#FFFFFF', fontSize: 13, lineHeight: 18, fontWeight: '600' },
  melds: { flexDirection: 'row', flexWrap: 'wrap', justifyContent: 'center', gap: 8 },
  meld: { flexDirection: 'row', gap: 1 },
  row: { flexDirection: 'row', alignItems: 'center', gap: 10, height: 50, paddingHorizontal: 10, borderRadius: 14, backgroundColor: 'rgba(255,255,255,0.06)', borderWidth: 1, borderColor: 'rgba(255,255,255,0.08)' },
  rowWon: { borderColor: GOLD.base, backgroundColor: 'rgba(242,199,110,0.14)' },
  place: { width: 18, color: GOLD.base, fontSize: 14, lineHeight: 18, fontFamily: fonts.display },
  face: { width: 36, height: 36, borderRadius: 18 },
  prize: { width: 92, height: 92, alignSelf: 'center' },
  prizeShort: { width: 60, height: 60 },
  name: { flex: 1, color: '#FFFFFF', fontSize: 14, lineHeight: 18, fontWeight: '700' },
  got: { color: '#7DEBB4', fontSize: 13, lineHeight: 17, fontWeight: '800' },
  score: { minWidth: 34, textAlign: 'right', color: GOLD.light, fontSize: 18, lineHeight: 22, fontFamily: fonts.display },
});
