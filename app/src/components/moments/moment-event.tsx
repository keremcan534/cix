// The room event a post of Anlar carries: a small card of the event as it is now (cover, state, name, time, room). A tap
// opens it in Etkinlik Merkezi.
import Ionicons from '@expo/vector-icons/Ionicons';
import { Pressable, View } from 'react-native';

import { EventCover, StatePill } from '@/components/events/event-card';
import { openEvents } from '@/components/events/open';
import { Text } from '@/components/text';
import type { EventItem } from '@/lib/api';
import { timeLine } from '@/lib/events';
import { makeStyles, useTheme } from '@/theme';

export function MomentEvent({ e }: { e: EventItem }) {
  const { colors } = useTheme();
  const styles = useStyles();
  return (
    <Pressable onPress={() => openEvents({ id: e.id })} style={styles.card} accessibilityRole="button" accessibilityLabel={`${e.title} etkinliğini aç`}>
      <EventCover e={e} height={92} radius={0} />
      <View style={styles.pill}>
        <StatePill e={e} small />
      </View>
      <View style={styles.row}>
        <View style={{ flex: 1, minWidth: 0, gap: 2 }}>
          <Text style={styles.title} numberOfLines={1}>
            {e.title}
          </Text>
          <Text style={[styles.line, e.state === 'live' && { color: colors.primaryText }]} numberOfLines={1}>
            {timeLine(e)}
          </Text>
          <Text style={styles.line} numberOfLines={1}>
            {e.room.title}
          </Text>
        </View>
        <Ionicons name="chevron-forward" size={18} color={colors.textDim} />
      </View>
    </Pressable>
  );
}

const useStyles = makeStyles(({ colors }) => ({
  card: { borderRadius: 14, overflow: 'hidden', backgroundColor: colors.card, borderWidth: 1, borderColor: colors.border },
  // Solid behind the pill: the cancelled one's own red is see-through and was lost on a bright cover.
  pill: { position: 'absolute', top: 8, right: 8, borderRadius: 999, backgroundColor: colors.card },
  row: { flexDirection: 'row', alignItems: 'center', gap: 8, paddingHorizontal: 12, paddingVertical: 9 },
  title: { color: colors.text, fontSize: 14.5, fontWeight: '800' },
  line: { color: colors.textDim, fontSize: 12.5 },
}));
