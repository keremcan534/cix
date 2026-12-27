// A post's comments: read, write, like, delete and report. Opened from a post's card (moment-card).
import Ionicons from '@expo/vector-icons/Ionicons';
import { useState } from 'react';
import { ActivityIndicator, Modal, Pressable, ScrollView, View } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';

import { ContactNote } from '@/components/contact-note';
import { KeyboardAvoid } from '@/components/keyboard-avoid';
import { useMomentStyles } from '@/components/moments/styles';
import { useKeyboardOpen } from '@/components/moments/use-keyboard-open';
import { Photo } from '@/components/photo';
import { ROWS_SWIPE, SwipeRow, swipeActions, type SwipeButton } from '@/components/swipe-row';
import { Text, TextInput } from '@/components/text';
import { userById, type User } from '@/data/mock';
import type { MomentComment } from '@/data/social-ui';
import { contactRefusal } from '@/lib/contact-filter';
import { router } from '@/lib/router';
import { useTheme } from '@/theme';

/** `onPost` may answer false (or a promise of it) when the post didn't go through: the draft then stays. */
export type Sent = boolean | void | Promise<boolean | void>;

export function CommentsSheet({
  visible,
  comments,
  me,
  profileOf,
  onClose,
  onSend,
  onLongPress,
  onLike,
  canDelete,
  onDelete,
  onReport,
  loading = false,
}: {
  visible: boolean;
  /** The comments are still on their way. */
  loading?: boolean;
  comments: MomentComment[];
  me: User;
  /** Opened on this person's profile (local id): their own comment doesn't open the same profile again. */
  profileOf?: string;
  onClose: () => void;
  /** May answer false (or a promise of it) when the comment didn't go through: it then stays in the input. */
  onSend: (text: string) => Sent;
  /** A comment's menu (delete, report): Android's long press. On iPhone the comment is swiped to the left instead. */
  onLongPress?: (c: MomentComment) => void;
  /** Live only: the heart on each comment, and the bin on those I may remove. */
  onLike?: (c: MomentComment) => void;
  canDelete?: (c: MomentComment) => boolean;
  onDelete?: (c: MomentComment) => void;
  onReport?: (c: MomentComment) => void;
}) {
  const [draft, setDraft] = useState('');
  const [refused, setRefused] = useState<string | null>(null);
  const edit = (next: string) => {
    setDraft(next);
    setRefused(null);
  };
  const { colors } = useTheme();
  const styles = useMomentStyles();
  const insets = useSafeAreaInsets();
  const paddingBottom = useKeyboardOpen() ? 12 : Math.max(34, insets.bottom + 8);
  const [busy, setBusy] = useState(false);
  const send = async () => {
    const text = draft.trim();
    if (!text || busy) return;
    // Contact details are refused, not masked: the comment stays in the input.
    const refusal = contactRefusal(text, 'moment.comment');
    if (refusal) return setRefused(refusal);
    setBusy(true);
    try {
      if ((await onSend(text)) === false) return;
    } finally {
      setBusy(false);
    }
    setDraft('');
  };

  return (
    <Modal visible={visible} animationType="slide" transparent onRequestClose={onClose}>
      <KeyboardAvoid style={styles.sheetWrap}>
        <Pressable style={{ flex: 1 }} onPress={onClose} />
        <View style={[styles.sheet, { maxHeight: '88%', paddingBottom }]}>
          <Text style={styles.sheetTitle}>{loading ? 'Yorumlar' : `Yorumlar (${comments.length})`}</Text>
          <ScrollView style={{ flexGrow: 0 }} contentContainerStyle={{ gap: 14, paddingVertical: 4 }} keyboardShouldPersistTaps="handled">
            {loading && <ActivityIndicator color={colors.primary} style={{ paddingVertical: 20 }} />}
            {!loading && comments.length === 0 && <Text style={{ color: colors.textDim, textAlign: 'center', paddingVertical: 20 }}>İlk yorumu sen yap 💬</Text>}
            {comments.map((c) => {
              const u = c.userId === 'me' ? me : userById(c.userId);
              const swipes: SwipeButton[] = [
                ...(onReport && c.userId !== 'me' ? [{ label: 'Şikâyet et', icon: 'flag' as const, tone: 'grey' as const, onPress: () => onReport(c) }] : []),
                ...(onDelete && canDelete?.(c) ? [{ label: 'Sil', icon: 'trash' as const, tone: 'red' as const, onPress: () => onDelete(c) }] : []),
              ];
              return (
                <SwipeRow key={c.id} trailing={swipes}>
                <Pressable
                  {...swipeActions(swipes)}
                  style={styles.comment}
                  onPress={() => {
                    if (c.userId === 'me') return;
                    onClose();
                    if (u.id === profileOf) return;
                    router.push(`/kullanici/${u.id}`);
                  }}
                  onLongPress={onLongPress && !ROWS_SWIPE ? () => onLongPress(c) : undefined}
                >
                  <Photo uri={u.avatar} kind="face" style={styles.commentAvatar} />
                  <View style={{ flex: 1, gap: 2 }}>
                    <Text style={{ color: colors.textDim, fontSize: 12, fontWeight: '700' }}>
                      {u.name} · <Text style={{ fontWeight: '400' }}>{c.time}</Text>
                    </Text>
                    <Text style={{ color: colors.text, fontSize: 14 }}>{c.text}</Text>
                    {onDelete && canDelete?.(c) && (
                      <Pressable onPress={() => onDelete(c)} hitSlop={8} style={styles.commentDelete} accessibilityRole="button" accessibilityLabel="Yorumu sil">
                        <Ionicons name="trash-outline" size={13} color={colors.textDim} />
                        <Text style={styles.commentDeleteText}>Sil</Text>
                      </Pressable>
                    )}
                  </View>
                  {onLike && (
                    <Pressable
                      onPress={() => onLike(c)}
                      hitSlop={10}
                      style={styles.commentLike}
                      accessibilityRole="button"
                      accessibilityLabel={c.liked ? 'Yorum beğenisini geri al' : 'Yorumu beğen'}
                      accessibilityState={{ selected: !!c.liked }}
                    >
                      <Ionicons name={c.liked ? 'heart' : 'heart-outline'} size={17} color={c.liked ? colors.pink : colors.textDim} />
                      {(c.likes ?? 0) > 0 && <Text style={[styles.commentLikeText, c.liked && { color: colors.pink }]}>{c.likes}</Text>}
                    </Pressable>
                  )}
                </Pressable>
                </SwipeRow>
              );
            })}
          </ScrollView>
          <ContactNote text={refused} style={styles.contactNote} />
          <View style={styles.commentInputRow}>
            <TextInput
              value={draft}
              onChangeText={edit}
              placeholder="Yorum yaz…"
              placeholderTextColor={colors.textDim}
              maxLength={300}
              style={styles.commentInput}
              onSubmitEditing={send}
              returnKeyType="send"
            />
            <Pressable onPress={send} hitSlop={8} style={styles.sendBtn} accessibilityLabel="Gönder">
              {busy ? <ActivityIndicator size="small" color="#fff" /> : <Ionicons name="send" size={16} color="#fff" />}
            </Pressable>
          </View>
        </View>
      </KeyboardAvoid>
    </Modal>
  );
}
