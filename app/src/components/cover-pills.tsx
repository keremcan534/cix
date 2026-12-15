// What stands on a profile's cover (owners, 4 Dec 2026): the voice intro small in the top right corner, a play button
// alone (no seconds: "saniye görmesin"; mine also to change or record), and the room they are in now as a small oval
// with its name alone in the bottom right corner, one tap away. Both inside the cover, never past its edge.
import Ionicons from '@expo/vector-icons/Ionicons';
import { LinearGradient } from 'expo-linear-gradient';
import type { ReactNode } from 'react';
import { ActivityIndicator, Pressable, StyleSheet, View } from 'react-native';

import { Text } from '@/components/text';
import { useVoicePlayer } from '@/components/voice-intro';
import type { VoiceIntro } from '@/lib/voice-intro-core';

/** A corner of the cover: `top` (the voice intro) or `bottom` (the room). */
export const CoverPills = ({ at = 'top', children }: { at?: 'top' | 'bottom'; children: ReactNode }) => (
  <View style={[s.stack, at === 'bottom' ? s.bottom : s.top]} pointerEvents="box-none">
    {children}
  </View>
);

/** On my own profile, the cover's top left corner: change or take away my cover picture (Kapak resmi). */
export function CoverEditPill({ onPress, busy }: { onPress: () => void; busy?: boolean }) {
  return (
    <View style={[s.corner, s.top]} pointerEvents="box-none">
      <Pressable onPress={onPress} disabled={busy} hitSlop={4} accessibilityRole="button" accessibilityLabel="Kapak resmini değiştir" accessibilityState={{ busy: !!busy }} style={({ pressed }) => [s.voice, pressed && s.pressed]}>
        <View style={s.disc}>{busy ? <ActivityIndicator size="small" color="#FFFFFF" /> : <Ionicons name="image" size={14} color="#FFFFFF" />}</View>
        <Text style={s.voiceText} maxFontSizeMultiplier={1.2}>
          Kapak
        </Text>
      </Pressable>
    </View>
  );
}

/** The voice intro. Without a clip: on my own profile "Kayıt", on someone else's nothing. */
export function VoicePill({ voice, mine, onEdit }: { voice: VoiceIntro | null; mine: boolean; onEdit?: () => void }) {
  if (voice) return <PlayPill key={voice.url} voice={voice} onEdit={mine ? onEdit : undefined} />;
  if (!mine) return null;
  return (
    <Pressable onPress={onEdit} hitSlop={4} accessibilityRole="button" accessibilityLabel="Ses tanıtımı kaydet" style={({ pressed }) => [s.voice, pressed && s.pressed]}>
      <View style={s.disc}>
        <Ionicons name="mic" size={14} color="#FFFFFF" />
      </View>
      <Text style={s.voiceText} maxFontSizeMultiplier={1.2}>
        Kayıt
      </Text>
    </Pressable>
  );
}

function PlayPill({ voice, onEdit }: { voice: VoiceIntro; onEdit?: () => void }) {
  const { playing, buffering, toggle } = useVoicePlayer(voice);
  return (
    <View style={s.voice}>
      <Pressable onPress={toggle} hitSlop={4} accessibilityRole="button" accessibilityLabel={playing ? 'Ses tanıtımını durdur' : 'Ses tanıtımını dinle'} style={({ pressed }) => [s.play, pressed && s.pressed]}>
        <View style={s.disc}>
          {buffering ? <ActivityIndicator size="small" color="#FFFFFF" /> : <Ionicons name={playing ? 'pause' : 'play'} size={14} color="#FFFFFF" style={!playing && { marginLeft: 2 }} />}
        </View>
      </Pressable>
      {onEdit && (
        <Pressable onPress={onEdit} hitSlop={6} accessibilityRole="button" accessibilityLabel="Ses tanıtımını değiştir" style={s.edit}>
          <Ionicons name="pencil" size={13} color="#FFFFFF" />
        </Pressable>
      )}
    </View>
  );
}

/**
 * The room they are in, by its name alone: a tap goes there. `small`: the one-to-one chat's top bar (lib/chat-room-pill),
 * a lower oval of a fixed height and width cap, so a long or fancy room name ends in "…" and never moves the name.
 */
export function RoomPill({ title, locked, onPress, small }: { title: string; locked?: boolean; onPress: () => void; small?: boolean }) {
  return (
    <Pressable
      onPress={onPress}
      hitSlop={small ? { top: 9, bottom: 9, left: 4, right: 4 } : 4}
      accessibilityRole="button"
      accessibilityLabel={`Şu an odada: ${title}${locked ? ', şifreli' : ''}. Odaya git`}
      style={({ pressed }) => [s.room, small && s.roomSmall, pressed && s.pressed]}
    >
      <LinearGradient colors={['#5B2BE8', '#7C2FF5', '#A23BFF']} start={{ x: 0, y: 0 }} end={{ x: 1, y: 0 }} style={[s.roomFill, small && s.roomFillSmall]} />
      {locked && <Ionicons name="lock-closed" size={small ? 10 : 11} color="#FFFFFF" />}
      <Text style={[s.roomText, small && s.roomTextSmall]} numberOfLines={1} maxFontSizeMultiplier={1.1}>
        {title}
      </Text>
    </Pressable>
  );
}

const s = StyleSheet.create({
  // 8 inside the cover's edge; the room oval keeps to the right half (the framed photo rises over the left).
  stack: { position: 'absolute', right: 8, alignItems: 'flex-end', gap: 8, maxWidth: '52%' },
  corner: { position: 'absolute', left: 8 },
  top: { top: 8 },
  bottom: { bottom: 8 },
  pressed: { opacity: 0.75 },
  voice: { flexDirection: 'row', alignItems: 'center', gap: 4, height: 30, padding: 2, borderRadius: 15, backgroundColor: 'rgba(22,14,30,0.55)' },
  play: { flexDirection: 'row', alignItems: 'center' },
  disc: { width: 26, height: 26, borderRadius: 13, alignItems: 'center', justifyContent: 'center', backgroundColor: '#8B45F7' },
  voiceText: { color: '#FFFFFF', fontSize: 12, lineHeight: 16, fontWeight: '700', paddingRight: 8 },
  edit: { width: 24, height: 26, alignItems: 'center', justifyContent: 'center' },
  room: { flexDirection: 'row', alignItems: 'center', gap: 4, height: 26, maxWidth: '100%', paddingHorizontal: 12, borderRadius: 13, overflow: 'hidden', boxShadow: '0 2px 8px rgba(60,10,130,0.4)' },
  roomFill: { ...StyleSheet.absoluteFill, borderRadius: 13 },
  roomText: { flexShrink: 1, color: '#FFFFFF', fontSize: 12, lineHeight: 16, fontWeight: '700' },
  // The chat's top bar: 22 high (under the 38 photo, so the bar keeps its height), at most 112 wide.
  roomSmall: { height: 22, maxWidth: 112, flexShrink: 1, paddingHorizontal: 9, gap: 3, borderRadius: 11, boxShadow: '0 1px 4px rgba(60,10,130,0.35)' },
  roomFillSmall: { borderRadius: 11 },
  roomTextSmall: { fontSize: 11, lineHeight: 14 },
});
