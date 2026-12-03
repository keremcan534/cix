// What stands on the right edge of a profile's cover: the voice intro (theirs to play, mine to play, change or record)
// and the room they are in now, one tap away. Flush with the edge, round on the left only.
import Ionicons from '@expo/vector-icons/Ionicons';
import { LinearGradient } from 'expo-linear-gradient';
import type { ReactNode } from 'react';
import { ActivityIndicator, Image, Pressable, StyleSheet, View } from 'react-native';

import { Avatar } from '@/components/ui';
import { Text } from '@/components/text';
import { useVoicePlayer } from '@/components/voice-intro';
import { voiceClock, type VoiceIntro } from '@/lib/voice-intro-core';

const PARTY = require('../../assets/images/profil-oda-parti.webp');

export const CoverPills = ({ children }: { children: ReactNode }) => (
  <View style={s.stack} pointerEvents="box-none">
    {children}
  </View>
);

/** The voice intro. Without a clip: on my own profile "Kayıt", on someone else's nothing. */
export function VoicePill({ voice, mine, onEdit }: { voice: VoiceIntro | null; mine: boolean; onEdit?: () => void }) {
  if (voice) return <PlayPill key={voice.url} voice={voice} onEdit={mine ? onEdit : undefined} />;
  if (!mine) return null;
  return (
    <Pressable onPress={onEdit} hitSlop={4} accessibilityRole="button" accessibilityLabel="Ses tanıtımı kaydet" style={({ pressed }) => [s.voice, pressed && s.pressed]}>
      <View style={s.disc}>
        <Ionicons name="mic" size={18} color="#FFFFFF" />
      </View>
      <Text style={s.voiceText} maxFontSizeMultiplier={1.2}>
        Kayıt
      </Text>
    </Pressable>
  );
}

function PlayPill({ voice, onEdit }: { voice: VoiceIntro; onEdit?: () => void }) {
  const { playing, buffering, left, toggle } = useVoicePlayer(voice);
  return (
    <View style={s.voice}>
      <Pressable onPress={toggle} hitSlop={4} accessibilityRole="button" accessibilityLabel={playing ? 'Ses tanıtımını durdur' : 'Ses tanıtımını dinle'} style={({ pressed }) => [s.play, pressed && s.pressed]}>
        <View style={s.disc}>
          {buffering ? <ActivityIndicator size="small" color="#FFFFFF" /> : <Ionicons name={playing ? 'pause' : 'play'} size={17} color="#FFFFFF" style={!playing && { marginLeft: 2 }} />}
        </View>
        <Text style={s.voiceText} maxFontSizeMultiplier={1.2}>
          {voiceClock(left)}
        </Text>
      </Pressable>
      {onEdit && (
        <Pressable onPress={onEdit} hitSlop={6} accessibilityRole="button" accessibilityLabel="Ses tanıtımını değiştir" style={s.edit}>
          <Ionicons name="pencil" size={15} color="#FFFFFF" />
        </Pressable>
      )}
    </View>
  );
}

/** The room they are in: a tap goes there. */
export function RoomPill({ avatar, title, locked, onPress }: { avatar?: string; title: string; locked?: boolean; onPress: () => void }) {
  return (
    <Pressable onPress={onPress} hitSlop={4} accessibilityRole="button" accessibilityLabel={`Şu an odada: ${title}${locked ? ', şifreli' : ''}. Odaya git`} style={({ pressed }) => [s.room, pressed && s.pressed]}>
      <LinearGradient colors={['#5B2BE8', '#7C2FF5', '#A23BFF']} start={{ x: 0, y: 0 }} end={{ x: 1, y: 0 }} style={s.roomFill} />
      <Avatar uri={avatar} size={32} />
      {locked && <Ionicons name="lock-closed" size={12} color="#FFFFFF" />}
      <Text style={s.roomText} numberOfLines={1} maxFontSizeMultiplier={1.2}>
        {title}
      </Text>
      <Image source={PARTY} fadeDuration={0} style={s.party} />
    </Pressable>
  );
}

const s = StyleSheet.create({
  stack: { position: 'absolute', right: 0, top: 14, alignItems: 'flex-end', gap: 12 },
  pressed: { opacity: 0.75 },
  voice: { flexDirection: 'row', alignItems: 'center', gap: 8, height: 42, paddingLeft: 4, paddingRight: 14, borderTopLeftRadius: 21, borderBottomLeftRadius: 21, backgroundColor: 'rgba(22,14,30,0.62)' },
  play: { flexDirection: 'row', alignItems: 'center', gap: 8 },
  disc: { width: 34, height: 34, borderRadius: 17, alignItems: 'center', justifyContent: 'center', backgroundColor: '#8B45F7' },
  voiceText: { color: '#FFFFFF', fontSize: 15, lineHeight: 20, fontWeight: '700', fontVariant: ['tabular-nums'] },
  edit: { width: 28, height: 32, alignItems: 'center', justifyContent: 'center' },
  room: { flexDirection: 'row', alignItems: 'center', gap: 8, height: 42, maxWidth: 210, paddingLeft: 5, paddingRight: 8, borderTopLeftRadius: 21, borderBottomLeftRadius: 21, boxShadow: '0 4px 14px rgba(60,10,130,0.45)' },
  roomFill: { ...StyleSheet.absoluteFill, borderTopLeftRadius: 21, borderBottomLeftRadius: 21 },
  roomText: { flexShrink: 1, color: '#FFFFFF', fontSize: 13, lineHeight: 18, fontWeight: '700' },
  party: { width: 36, height: 36 },
});
