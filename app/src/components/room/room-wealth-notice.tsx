// The small window for "Odanı aç" below the Cömertlik level the server asks (lib/live/room-open): what level opens
// a room, where I am now and one "Tamam". Shown before the form (GET /api/rooms/open-check) and, if the server still
// refuses, in place of the raw refusal text.
import { Modal, Pressable, StyleSheet, View } from 'react-native';

import { Text } from '@/components/text';
import { Button, LevelBubble } from '@/components/ui';
import { type RoomWealthNeed, wealthNeedText, wealthProgress } from '@/lib/live/room-open';
import { SCRIM, makeStyles, radius, space } from '@/theme';

export function RoomWealthNotice({ need, onClose }: { need: RoomWealthNeed | null; onClose: () => void }) {
  const s = useStyles();
  if (!need) return null;
  const t = wealthNeedText(need);
  const pct = `${Math.round(wealthProgress(need) * 100)}%` as const;
  return (
    <Modal visible transparent animationType="fade" statusBarTranslucent onRequestClose={onClose}>
      <Pressable style={s.scrim} onPress={onClose} accessibilityLabel="Kapat" />
      <View style={s.center} pointerEvents="box-none">
        <View style={s.card} accessibilityViewIsModal>
          <View style={s.badge}>
            <LevelBubble kind="wealth" level={need.need} />
          </View>
          <Text style={s.title} accessibilityRole="header">
            {t.title}
          </Text>
          <Text style={s.body}>{t.body}</Text>
          <View style={s.progress}>
            <View style={s.row}>
              <Text style={s.now}>{t.now}</Text>
              <Text style={s.goal}>Lv.{need.need}</Text>
            </View>
            <View style={s.track} accessibilityRole="progressbar" accessibilityValue={{ min: 0, max: 100, now: Math.round(wealthProgress(need) * 100) }}>
              <View style={[s.fill, { width: pct }]} />
            </View>
            {t.points ? <Text style={s.points}>{t.points}</Text> : null}
          </View>
          <Button title="Tamam" onPress={onClose} />
        </View>
      </View>
    </Modal>
  );
}

const useStyles = makeStyles(({ colors, semantic, edge }) => ({
  scrim: { ...StyleSheet.absoluteFill, backgroundColor: SCRIM },
  center: { flex: 1, alignItems: 'center', justifyContent: 'center', padding: space.xl },
  card: { width: '100%', maxWidth: 340, backgroundColor: colors.bg, borderRadius: radius.xl, padding: space.xl, gap: space.md, ...edge.card },
  badge: { alignItems: 'center' },
  title: { color: colors.text, fontSize: 18, fontWeight: '800', textAlign: 'center' },
  body: { color: colors.textDim, fontSize: 14, lineHeight: 20, textAlign: 'center' },
  progress: { gap: 6, paddingVertical: space.xs },
  row: { flexDirection: 'row', justifyContent: 'space-between' },
  now: { color: colors.text, fontSize: 13, fontWeight: '700' },
  goal: { color: semantic.moneyText, fontSize: 13, fontWeight: '700' },
  track: { height: 8, borderRadius: 4, backgroundColor: colors.cardAlt, overflow: 'hidden' },
  fill: { height: 8, borderRadius: 4, backgroundColor: semantic.money },
  points: { color: colors.textDim, fontSize: 12, textAlign: 'center' },
}));
