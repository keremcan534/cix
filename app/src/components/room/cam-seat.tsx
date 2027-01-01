// A camera seat whose picture is on (owners, 1 Jan 2027): the picture itself is the seat. It opens the person's card
// wherever it is touched, so no framed profile photo stands on it: only the name, and over it the points while a PK or
// Cilveli Mod is on. Gifts land and emoji play in the picture's middle. Also the same seat as a small picture beside
// one that was enlarged (`thumb`), and an empty camera seat.
import Ionicons from '@expo/vector-icons/Ionicons';
import { LinearGradient } from 'expo-linear-gradient';
import { memo } from 'react';
import { Animated, Pressable, StyleSheet, View, type HostInstance } from 'react-native';

import { CallVideo } from '@/components/call-video';
import { Icon3D } from '@/components/Icon3D';
import { Photo } from '@/components/photo';
import { PkPoints, SeatReactionOf, type SeatReactions } from '@/components/room/parts';
import { Text } from '@/components/text';
import { userById } from '@/data/mock';
import type { TrackRef } from '@/lib/call-media';
import { useTalking, type Talkers } from '@/lib/live/talkers';
import { voiceLevel } from '@/lib/live/voice-level';
import { colors, tonedSheet } from '@/theme';

/** How a camera seat is drawn: its size, its picture (none: empty, or off on a thumb). */
export type CamLook = {
  w: number;
  h: number;
  track: TrackRef | null;
  /** The picture is behind the whole room (room/full-camera): only the words are drawn here. */
  behind?: boolean;
  /** A small picture beside the enlarged one. */
  thumb?: boolean;
};

/** Gift flights aim at it and emoji play on it, in the picture's middle. */
const MIDDLE = 72;

/** Three bars that move with the voice, while its owner talks. */
function VoiceBars({ uid }: { uid: string }) {
  const level = voiceLevel(uid);
  return (
    <View style={st.bars} accessibilityElementsHidden importantForAccessibility="no-hide-descendants">
      {[0.7, 1, 0.55].map((most, i) => (
        <Animated.View key={i} style={[st.bar, { transform: [{ scaleY: level.interpolate({ inputRange: [0, 1], outputRange: [0.3, most] }) }] }]} />
      ))}
    </View>
  );
}

export const CamSeat = memo(function CamSeat({
  index,
  userId,
  w,
  h,
  track,
  behind,
  thumb,
  crown,
  muted,
  modMuted,
  talkers,
  teamColor,
  pkPoints,
  cilve,
  cilveTop,
  reactions,
  still,
  front,
  anchorRef,
  onPress,
}: CamLook & {
  index: number;
  userId: string | null;
  /** The room's owner. */
  crown?: boolean;
  muted: boolean;
  modMuted?: boolean;
  talkers?: Talkers;
  /** Takım PK: a thin edge in the team's colour. */
  teamColor?: string;
  /** What the name has over it (components/room/parts Seat); none: nothing. */
  pkPoints?: number;
  cilve?: number;
  cilveTop?: boolean;
  reactions?: SeatReactions;
  still?: boolean;
  /** My own camera looks at my face: seen as in a mirror. */
  front?: boolean;
  anchorRef?: (v: HostInstance | null) => void;
  /** What the person's name and photo are now (parts seatFace), so a new one draws it again. */
  face?: string;
  onPress: (index: number) => void;
}) {
  const speaking = useTalking(talkers, userId);
  const user = userId ? userById(userId) : null;
  const small = w < 110;
  const points = pkPoints ?? cilve;
  const label = user
    ? `${index + 1}. mikrofon, ${user.name}, ${track ? 'kamerası açık' : 'kamerası kapalı'}${modMuted ? ', yönetim tarafından susturuldu' : muted ? ', mikrofonu kapalı' : ''}${pkPoints !== undefined ? `, ${pkPoints} PK puanı` : ''}${cilveTop ? ', cilvede birinci' : ''}${thumb && track ? ', büyüt' : ''}`
    : `${index + 1}. mikrofon, boş görüntülü yuva`;
  return (
    <View style={[{ width: w, height: h, overflow: 'hidden' }, !behind && st.back, thumb && st.thumb]}>
      {track && !behind && <CallVideo track={track} style={StyleSheet.absoluteFill as object} mirror={userId === 'me' && front} />}
      {!track && user && <Photo uri={user.avatar} kind="face" style={StyleSheet.absoluteFill} />}
      {user && !behind && <LinearGradient pointerEvents="none" colors={['rgba(0,0,0,0)', 'rgba(0,0,0,0.55)']} style={[st.shade, { height: Math.min(70, Math.round(h * 0.45)) }]} />}
      {teamColor && user && <View pointerEvents="none" style={[StyleSheet.absoluteFill, { borderWidth: 1.5, borderColor: teamColor }]} />}
      <Pressable style={StyleSheet.absoluteFill} onPress={() => onPress(index)} accessibilityRole="button" accessibilityLabel={label} />
      <View pointerEvents="none" style={[StyleSheet.absoluteFill, st.middle]}>
        <Animated.View ref={anchorRef} collapsable={false} style={[st.middle, { width: Math.min(MIDDLE, w), height: Math.min(MIDDLE, h) }]}>
          {!user && (
            <View style={st.empty}>
              <Ionicons name="videocam-outline" size={20} color="rgba(255,255,255,0.6)" />
            </View>
          )}
          {!user && <Text style={st.number}>{index + 1}</Text>}
          {reactions && userId && <SeatReactionOf reactions={reactions} userId={userId} size={Math.min(MIDDLE, w - 8)} room={w} still={still} />}
        </Animated.View>
      </View>
      {user && (
        <View pointerEvents="none" style={[st.words, small ? st.wordsSmall : null, { maxWidth: w - (small ? 8 : 16) }]}>
          {!thumb && points !== undefined && (
            <View style={st.line}>
              <PkPoints value={points} still={still} width={small ? 60 : 72} cilve={pkPoints === undefined} />
              {cilveTop && <Icon3D name="crown" size={15} />}
            </View>
          )}
          <View style={st.line}>
            {crown && !thumb && <Icon3D name="crown" size={small ? 12 : 15} />}
            {/* Not scaled with the phone's text size, as the other mics' names: a tile is as big as the stage gives it. */}
            <Text style={[st.name, { fontSize: thumb ? 10 : small ? 11 : 13 }]} numberOfLines={1} maxFontSizeMultiplier={1}>
              {user.name}
            </Text>
            {speaking && !muted && !modMuted && <VoiceBars uid={userId!} />}
            {(muted || modMuted) && <Ionicons name={modMuted ? 'mic-off' : 'mic-off-outline'} size={small ? 11 : 13} color={modMuted ? colors.red : '#FF7A82'} />}
          </View>
        </View>
      )}
    </View>
  );
});

const st = tonedSheet({
  back: { backgroundColor: 'rgba(255,255,255,0.05)' },
  thumb: { borderRadius: 10, borderWidth: 1, borderColor: 'rgba(255,255,255,0.45)', backgroundColor: 'rgba(20,16,32,0.9)' },
  shade: { position: 'absolute', left: 0, right: 0, bottom: 0 },
  middle: { alignItems: 'center', justifyContent: 'center' },
  empty: { width: 44, height: 44, borderRadius: 22, backgroundColor: 'rgba(255,255,255,0.08)', borderWidth: 1, borderColor: 'rgba(255,255,255,0.14)', alignItems: 'center', justifyContent: 'center' },
  number: { color: colors.textDim, fontSize: 12, marginTop: 2 },
  words: { position: 'absolute', left: 8, bottom: 7, gap: 3, alignItems: 'flex-start' },
  wordsSmall: { left: 5, bottom: 4, gap: 2 },
  line: { flexDirection: 'row', alignItems: 'center', gap: 4, maxWidth: '100%' },
  name: { color: '#fff', fontWeight: '700', flexShrink: 1, textShadowColor: 'rgba(0,0,0,0.85)', textShadowRadius: 4 },
  bars: { flexDirection: 'row', alignItems: 'center', gap: 2, height: 12 },
  bar: { width: 2.5, height: 12, borderRadius: 2, backgroundColor: '#fff' },
});
