// @bahset in a group chat (Aile sohbeti, Ajans sohbet grubu): while the draft ends in "@…", the people it could name,
// over the field. The rules are lib/room-mention's, as in the room's chat.
import { useEffect, useRef, type ReactNode } from 'react';
import { Pressable, ScrollView, type ScrollViewInstance } from 'react-native';

import { Text } from '@/components/text';
import { Avatar } from '@/components/ui';
import { mentionPicks, mentionQuery } from '@/lib/room-mention';
import { makeStyles } from '@/theme';

/** The most people the row offers; the rest come up as the name is typed. */
const MAX = 30;

type Person = { id: string; name: string; avatarUrl: string | null };

/** `people`: who may be named (not me); `badge`: their place in the family or agency, after the name. */
export function MentionPicks<T extends Person>({ draft, people, badge, onPick }: { draft: string; people: readonly T[]; badge?: (p: T) => ReactNode; onPick: (p: T) => void }) {
  const styles = useStyles();
  const q = mentionQuery(draft);
  const row = useRef<ScrollViewInstance>(null);
  // Each letter brings other people: the best match is at the start, so a row that was scrolled goes back there.
  useEffect(() => row.current?.scrollTo({ x: 0, animated: false }), [q]);
  const picks = q === null ? [] : mentionPicks(people.filter((p) => !!p.name), q, MAX);
  if (!picks.length) return null;
  return (
    <ScrollView ref={row} horizontal showsHorizontalScrollIndicator={false} keyboardShouldPersistTaps="always" contentContainerStyle={styles.row} style={{ flexGrow: 0 }}>
      {picks.map((p) => (
        <Pressable key={p.id} style={styles.chip} onPress={() => onPick(p)} accessibilityRole="button" accessibilityLabel={`${p.name} adlı kişiyi etiketle`}>
          <Avatar uri={p.avatarUrl ?? undefined} name={p.name} size={22} />
          <Text style={styles.name} numberOfLines={1}>
            {p.name}
          </Text>
          {badge?.(p)}
        </Pressable>
      ))}
    </ScrollView>
  );
}

const useStyles = makeStyles(({ colors, surface }) => ({
  row: { flexDirection: 'row', gap: 8, paddingHorizontal: 12, paddingVertical: 8 },
  chip: { flexDirection: 'row', alignItems: 'center', gap: 6, maxWidth: 220, backgroundColor: colors.card, borderRadius: 999, paddingLeft: 4, paddingRight: 10, paddingVertical: 4, borderWidth: 1, borderColor: surface.rim },
  name: { color: colors.text, fontWeight: '600', fontSize: 14, flexShrink: 1 },
}));
