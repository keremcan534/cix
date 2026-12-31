// The end of a 1v1 call, or a call that couldn't start: who it was with, why it ended, how long it was and (the earner
// only) what it brought, then what to do next. A close button at the top right and "Kapat" at the bottom. The payer
// sees no coins here, as in the call itself.
import Ionicons from '@expo/vector-icons/Ionicons';
import { LinearGradient } from 'expo-linear-gradient';
import type { ReactNode } from 'react';
import { Pressable, StyleSheet, View } from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';

import { Photo } from '@/components/photo';
import { Text } from '@/components/text';

export type CallEndProps = {
  name: string;
  avatar?: string | null;
  seed: string;
  /** Why it ended ("Cevap yok", "Görüşme bitti"). */
  reason: string;
  /** Nobody talked (missed, declined, refused): the calm, reddish look. */
  unanswered?: boolean;
  video?: boolean;
  /** "04:12", when they talked. */
  duration?: string | null;
  /** The earner's diamonds. */
  earned?: number;
  onClose: () => void;
  onAgain?: () => void;
  onMessage?: () => void;
  /** Another way on (Jeton yükle, Başka biriyle tanış); `note`: small under it. `lead`: the main one, above the others. */
  action?: { label: string; note?: string; lead?: boolean; busy?: boolean; onPress: () => void };
};

export function CallEnd({ name, avatar, seed, reason, unanswered, video, duration, earned = 0, onClose, onAgain, onMessage, action }: CallEndProps) {
  const main = action && (
    <Pressable onPress={action.onPress} disabled={action.busy} accessibilityRole="button" style={({ pressed }) => [s.main, (pressed || action.busy) && { opacity: 0.7 }]}>
      <Text style={s.mainText}>{action.label}</Text>
      {!!action.note && <Text style={s.mainNote}>{action.note}</Text>}
    </Pressable>
  );
  return (
    <View style={s.root}>
      <LinearGradient colors={unanswered ? ['#3A1424', '#150B1C', '#0A0712'] : ['#1B2C5E', '#151233', '#0A0716']} style={StyleSheet.absoluteFill} pointerEvents="none" />
      <SafeAreaView style={{ flex: 1 }}>
        <View style={s.top}>
          <Pressable onPress={onClose} hitSlop={8} style={s.close} accessibilityRole="button" accessibilityLabel="Kapat">
            <Ionicons name="close" size={24} color="#fff" />
          </Pressable>
        </View>

        <View style={s.middle}>
          <View>
            <LinearGradient colors={unanswered ? ['#FF8FA3', '#E5484D'] : ['#7DD3FC', '#7C6BFF', '#FF7BC0']} start={{ x: 0, y: 0 }} end={{ x: 1, y: 1 }} style={s.ring}>
              <View style={s.ringIn}>
                <Photo uri={avatar ?? undefined} kind="face" seed={seed} style={s.photo} />
              </View>
            </LinearGradient>
            <View style={[s.badge, { backgroundColor: unanswered ? '#E5484D' : '#22A565' }]}>
              <Ionicons name={video ? 'videocam' : 'call'} size={18} color="#fff" style={unanswered && !video ? { transform: [{ rotate: '135deg' }] } : undefined} />
            </View>
          </View>
          <Text style={s.name} numberOfLines={2}>
            {name}
          </Text>
          <Text style={s.reason} accessibilityLiveRegion="polite">
            {reason}
          </Text>

          {(!!duration || earned > 0) && (
            <View style={s.facts}>
              {!!duration && <Fact label="Süre" value={duration} />}
              {!!duration && earned > 0 && <View style={s.rule} />}
              {earned > 0 && <Fact label="Kazandığın" value={`${earned.toLocaleString('tr-TR')} 💎`} />}
            </View>
          )}
        </View>

        <View style={s.bottom}>
          {action?.lead && main}
          {(onAgain || onMessage) && (
            <View style={s.row}>
              {onAgain && (
                <Big icon={video ? 'videocam' : 'call'} label="Tekrar ara" onPress={onAgain} />
              )}
              {onMessage && <Big icon="chatbubble-ellipses" label="Mesaj gönder" onPress={onMessage} />}
            </View>
          )}
          {!action?.lead && main}
          <Pressable onPress={onClose} accessibilityRole="button" style={({ pressed }) => [s.shut, pressed && { opacity: 0.8 }]}>
            <Text style={s.shutText}>Kapat</Text>
          </Pressable>
        </View>
      </SafeAreaView>
    </View>
  );
}

function Fact({ label, value }: { label: string; value: ReactNode }) {
  return (
    <View style={s.fact}>
      <Text style={s.factLabel}>{label}</Text>
      <Text style={s.factValue} numberOfLines={1} adjustsFontSizeToFit minimumFontScale={0.7}>
        {value}
      </Text>
    </View>
  );
}

function Big({ icon, label, onPress }: { icon: keyof typeof Ionicons.glyphMap; label: string; onPress: () => void }) {
  return (
    <Pressable onPress={onPress} accessibilityRole="button" accessibilityLabel={label} style={({ pressed }) => [s.big, pressed && { opacity: 0.8 }]}>
      <Ionicons name={icon} size={20} color="#fff" />
      <Text style={s.bigText} numberOfLines={1} adjustsFontSizeToFit minimumFontScale={0.8}>
        {label}
      </Text>
    </Pressable>
  );
}

const s = StyleSheet.create({
  root: { flex: 1, backgroundColor: '#0A0712' },
  top: { flexDirection: 'row', justifyContent: 'flex-end', paddingHorizontal: 16, paddingTop: 8 },
  close: { width: 44, height: 44, borderRadius: 22, alignItems: 'center', justifyContent: 'center', backgroundColor: 'rgba(255,255,255,0.14)' },
  middle: { flex: 1, alignItems: 'center', justifyContent: 'center', paddingHorizontal: 24, gap: 6 },
  ring: { width: 136, height: 136, borderRadius: 68, padding: 4, marginBottom: 14 },
  ringIn: { flex: 1, borderRadius: 64, padding: 4, backgroundColor: '#120C22' },
  photo: { flex: 1, width: '100%', borderRadius: 60 },
  badge: { position: 'absolute', right: 2, bottom: 14, width: 38, height: 38, borderRadius: 19, alignItems: 'center', justifyContent: 'center', borderWidth: 3, borderColor: '#120C22' },
  name: { color: '#fff', fontSize: 24, fontWeight: '800', textAlign: 'center' },
  reason: { color: 'rgba(255,255,255,0.78)', fontSize: 15, textAlign: 'center', lineHeight: 21 },
  facts: { flexDirection: 'row', alignItems: 'center', marginTop: 22, paddingVertical: 14, paddingHorizontal: 8, borderRadius: 20, backgroundColor: 'rgba(255,255,255,0.08)', borderWidth: 1, borderColor: 'rgba(255,255,255,0.12)' },
  fact: { minWidth: 120, alignItems: 'center', paddingHorizontal: 12, gap: 3 },
  factLabel: { color: 'rgba(255,255,255,0.66)', fontSize: 12, fontWeight: '600' },
  factValue: { color: '#fff', fontSize: 20, fontWeight: '800', fontVariant: ['tabular-nums'] },
  rule: { width: 1, height: 34, backgroundColor: 'rgba(255,255,255,0.16)' },
  bottom: { paddingHorizontal: 20, paddingBottom: 18, gap: 10 },
  row: { flexDirection: 'row', gap: 10 },
  big: { flex: 1, minHeight: 54, flexDirection: 'row', alignItems: 'center', justifyContent: 'center', gap: 8, paddingHorizontal: 10, borderRadius: 18, backgroundColor: 'rgba(255,255,255,0.12)' },
  bigText: { color: '#fff', fontSize: 15, fontWeight: '700', flexShrink: 1 },
  main: { minHeight: 54, alignItems: 'center', justifyContent: 'center', borderRadius: 18, backgroundColor: '#F6BD60' },
  mainText: { color: '#2B1B00', fontSize: 16, fontWeight: '800' },
  mainNote: { color: 'rgba(43,27,0,0.78)', fontSize: 12, fontWeight: '600' },
  shut: { minHeight: 54, alignItems: 'center', justifyContent: 'center', borderRadius: 18, backgroundColor: '#fff' },
  shutText: { color: '#14101F', fontSize: 16, fontWeight: '800' },
});
