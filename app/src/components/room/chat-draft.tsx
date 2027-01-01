// What follows each letter typed in the room's chat (lib/room-draft): the field, the @ names over it, the send button.
// Each draws itself; the room around them doesn't.
import Ionicons from '@expo/vector-icons/Ionicons';
import { useEffect, useRef, useState, type ComponentProps } from 'react';
import { Pressable, ScrollView, type ScrollViewInstance } from 'react-native';

import { Text, TextInput } from '@/components/text';
import { Avatar } from '@/components/ui';
import type { User } from '@/data/mock';
import { useDraft, type Draft } from '@/lib/room-draft';
import { mentionPicks, mentionQuery } from '@/lib/room-mention';
import { colors, tonedSheet } from '@/theme';

/** The field: the line is its own state, as any controlled input's, and follows what else writes it (an emoji, a mention, the send). */
export function DraftField({ draft, ...rest }: { draft: Draft } & Omit<ComponentProps<typeof TextInput>, 'value'>) {
  const [text, setText] = useState(draft.get);
  useEffect(() => draft.subscribe(() => setText(draft.get())), [draft]);
  return <TextInput {...rest} value={text} />;
}

/** @bahset: while the line ends in "@…", the people it could name (`people`: the mics' and the balcony's; none: not typing). */
export function DraftMentions({ draft, people, onPick }: { draft: Draft; people: (() => User[]) | null; onPick: (name: string) => void }) {
  const q = useDraft(draft, mentionQuery);
  const row = useRef<ScrollViewInstance>(null);
  // As components/mention-picks: a scrolled row goes back to the best match with each letter.
  useEffect(() => row.current?.scrollTo({ x: 0, animated: false }), [q]);
  const picks = q === null || !people ? [] : mentionPicks(people(), q);
  if (!picks.length) return null;
  return (
    <ScrollView ref={row} horizontal keyboardShouldPersistTaps="always" showsHorizontalScrollIndicator={false} contentContainerStyle={styles.mentionRow}>
      {picks.map((u) => (
        <Pressable key={u.id} style={styles.mentionChip} onPress={() => onPick(u.name)} accessibilityRole="button" accessibilityLabel={`${u.name} kişisinden bahset`}>
          <Avatar uri={u.avatar} name={u.name} size={22} />
          <Text style={styles.mentionName} numberOfLines={1}>
            {u.name}
          </Text>
        </Pressable>
      ))}
    </ScrollView>
  );
}

const blank = (d: string) => !d.trim();

export function DraftSend({ draft, onPress }: { draft: Draft; onPress: () => void }) {
  const empty = useDraft(draft, blank);
  return (
    <Pressable onPress={onPress} disabled={empty} accessibilityRole="button" accessibilityLabel="Gönder" style={[styles.sendBtn, empty && { opacity: 0.45 }]}>
      <Ionicons name="send" size={18} color="#fff" />
    </Pressable>
  );
}

const styles = tonedSheet({
  mentionRow: { gap: 6, paddingHorizontal: 10, paddingTop: 4 },
  mentionChip: { flexDirection: 'row', alignItems: 'center', gap: 6, maxWidth: 160, paddingLeft: 3, paddingRight: 10, paddingVertical: 3, borderRadius: 999, backgroundColor: 'rgba(15,23,42,0.85)', borderWidth: 1, borderColor: 'rgba(255,255,255,0.14)' },
  mentionName: { color: colors.text, fontSize: 13, fontWeight: '700', flexShrink: 1 },
  sendBtn: { width: 44, height: 44, borderRadius: 22, alignItems: 'center', justifyContent: 'center', backgroundColor: colors.primary },
});
