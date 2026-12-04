// The room's game table inside the room: a strip over the mics while there is one ("Sıra sende" pulses). The table itself
// opens over the room (components/tables/screen).
import { LinearGradient } from 'expo-linear-gradient';
import { memo, useEffect } from 'react';
import { Animated, Image, StyleSheet, View } from 'react-native';

import { EdgeLight, PressableScale } from '@/components/fx/surface';
import { ART, COVER, GOLD, RIM, TONE } from '@/components/tables/art';
import { useBreath, useTableFx } from '@/components/tables/kit';
import { Text } from '@/components/text';
import { leaveTableOf, useRoomTable, useRoomTableNews } from '@/lib/live/tables';
import { GAME_NAME, isMyTurn } from '@/lib/tables/view';

/** In the room's screen (it lives on while the room is minimized): hears of the table, and gets up from it at the end. */
export function useTableOfRoom(roomId: string, real: boolean) {
  useRoomTableNews(roomId, real);
  useEffect(() => (real ? () => leaveTableOf(roomId) : undefined), [roomId, real]);
}

export const TableStrip = memo(function TableStrip({ roomId, onOpen }: { roomId: string; onOpen: () => void }) {
  const { brief, table } = useRoomTable(roomId);
  const { fx } = useTableFx();
  const turn = !!table && isMyTurn(table);
  const glow = useBreath(turn, fx);
  if (!brief) return null;
  const seated = !!table && table.mySeat >= 0;
  const free = brief.seats - brief.people;
  const text = turn ? 'Sıra sende!' : brief.status === 'waiting' ? (free > 0 ? `${brief.people}/${brief.seats} kişi oturdu` : 'Başlamak üzere') : brief.status === 'over' ? 'El bitti' : 'Oyun sürüyor';
  const button = turn ? 'Oyna' : seated ? 'Masaya dön' : brief.status === 'waiting' && free > 0 ? 'Otur' : 'İzle';
  return (
    <PressableScale onPress={onOpen} accessibilityRole="button" accessibilityLabel={`${GAME_NAME[brief.game]} masası, ${text}, ${button}`} style={{ marginHorizontal: 12, marginTop: 8 }}>
      {turn && <Animated.View pointerEvents="none" style={[c.glow, { opacity: glow, boxShadow: `0 0 18px 4px ${TONE[brief.game].light}` }]} />}
      <LinearGradient colors={RIM} locations={[0, 0.3, 0.75, 1]} start={{ x: 0, y: 0 }} end={{ x: 1, y: 1 }} style={c.rim}>
        <View style={c.strip}>
          <View style={StyleSheet.absoluteFill}>
            {/* A 900-pixel picture in a 58-high strip that stays in the room: decoded at the strip's size (Android). */}
            <Image source={COVER[brief.game]} resizeMode="cover" resizeMethod="resize" fadeDuration={0} style={{ width: '100%', height: '100%' }} />
          </View>
          <LinearGradient colors={[TONE[brief.game].felt[2], `${TONE[brief.game].felt[2]}CC`, `${TONE[brief.game].felt[2]}33`]} start={{ x: 0, y: 0 }} end={{ x: 1, y: 0 }} style={StyleSheet.absoluteFill} />
          <EdgeLight strength={0.45} />
          <View style={c.mark}>
            <Image source={ART.icon} fadeDuration={0} style={{ width: 44, height: 44 }} />
          </View>
          <View style={{ flex: 1 }}>
            <Text style={c.name} numberOfLines={1}>
              {GAME_NAME[brief.game]} masası
            </Text>
            <Text style={[c.text, turn && { color: GOLD.light }]} numberOfLines={1}>
              {text}
            </Text>
          </View>
          <View style={c.button}>
            <LinearGradient colors={[GOLD.light, GOLD.base, GOLD.mid]} style={[StyleSheet.absoluteFill, { borderRadius: 16 }]} />
            <Text style={c.buttonText}>{button}</Text>
          </View>
        </View>
      </LinearGradient>
    </PressableScale>
  );
});

const c = StyleSheet.create({
  glow: { position: 'absolute', left: 0, right: 0, top: 0, bottom: 0, borderRadius: 20 },
  rim: { borderRadius: 20, padding: 1.5 },
  strip: { borderRadius: 18.5, overflow: 'hidden', flexDirection: 'row', alignItems: 'center', gap: 10, height: 58, paddingLeft: 8, paddingRight: 12 },
  mark: { width: 44, height: 44, alignItems: 'center', justifyContent: 'center' },
  name: { color: '#FFFFFF', fontSize: 14, lineHeight: 18, fontWeight: '800' },
  text: { color: 'rgba(255,255,255,0.8)', fontSize: 12, lineHeight: 16, fontWeight: '600' },
  button: { height: 34, paddingHorizontal: 14, borderRadius: 17, alignItems: 'center', justifyContent: 'center', overflow: 'hidden' },
  buttonText: { color: GOLD.ink, fontSize: 13, lineHeight: 17, fontWeight: '800' },
});
