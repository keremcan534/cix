// The search that opens at the top of the screen, under the status bar, from a header's magnifier (owners, 10 Dec 2026:
// "merceğe basınca arama üstten çıksın"). Odalar searches rooms with it, Mesajlar people; each screen keeps its own
// query and results and hands them in as children. The box sits where the eye already is and the keyboard opens under
// it, so nothing has to rise over the keyboard: the results list only shrinks to the room left above it.
import Ionicons from '@expo/vector-icons/Ionicons';
import type { ReactNode } from 'react';
import { Modal, Pressable, ScrollView, View, type KeyboardTypeOptions } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';

import { Text, TextInput } from '@/components/text';
import { KeyboardAvoid } from '@/components/keyboard-avoid';
import { SCRIM, makeStyles, useTheme } from '@/theme';

export function TopSearch({
  visible,
  value,
  onChangeText,
  onClose,
  placeholder,
  hint,
  keyboardType,
  children,
}: {
  visible: boolean;
  value: string;
  onChangeText: (text: string) => void;
  /** Closing clears nothing by itself: the screen empties its own query. */
  onClose: () => void;
  placeholder: string;
  /** The small line over the results ("3 sonuç", "Popüler odalar"). */
  hint?: string;
  /** "number-pad" for a search by ID only. */
  keyboardType?: KeyboardTypeOptions;
  children?: ReactNode;
}) {
  const { colors } = useTheme();
  const styles = useStyles();
  const insets = useSafeAreaInsets();
  return (
    <Modal visible={visible} transparent animationType="fade" statusBarTranslucent onRequestClose={onClose}>
      {/* An edge-to-edge dialog doesn't shrink for the keyboard: KeyboardAvoid gives the panel the room above it. */}
      <KeyboardAvoid style={styles.backdrop}>
        <View style={[styles.panel, { paddingTop: insets.top + 8 }]}>
          <View style={styles.bar}>
            <View style={styles.box}>
              <Ionicons name="search" size={18} color={colors.textDim} />
              <TextInput
                value={value}
                onChangeText={onChangeText}
                placeholder={placeholder}
                placeholderTextColor={colors.textDim}
                style={styles.input}
                autoFocus
                keyboardType={keyboardType}
                autoCorrect={false}
                returnKeyType="search"
                accessibilityLabel={placeholder}
              />
              {value.length > 0 && (
                <Pressable onPress={() => onChangeText('')} hitSlop={13} accessibilityLabel="Aramayı temizle">
                  <Ionicons name="close-circle" size={18} color={colors.textDim} />
                </Pressable>
              )}
            </View>
            <Pressable onPress={onClose} hitSlop={10} accessibilityRole="button">
              <Text style={styles.cancel}>Vazgeç</Text>
            </Pressable>
          </View>
          {hint ? <Text style={styles.hint}>{hint}</Text> : null}
          <ScrollView style={styles.results} keyboardShouldPersistTaps="handled" keyboardDismissMode="on-drag" contentContainerStyle={{ gap: 6, paddingBottom: 4 }}>
            {children}
          </ScrollView>
        </View>
        {/* The screen under it: a tap there closes the search. */}
        <Pressable style={{ flex: 1 }} onPress={onClose} accessibilityLabel="Aramayı kapat" />
      </KeyboardAvoid>
    </Modal>
  );
}

const useStyles = makeStyles(({ colors, surface, dark }) => ({
  backdrop: { flex: 1, backgroundColor: SCRIM },
  // Shrinks before the scrim does, so a long list stops above the keyboard.
  panel: {
    flexShrink: 1,
    maxHeight: '85%',
    backgroundColor: colors.card,
    borderBottomLeftRadius: 24,
    borderBottomRightRadius: 24,
    paddingHorizontal: 16,
    paddingBottom: 12,
    gap: 10,
    borderBottomWidth: 1,
    borderColor: surface.hairline,
    boxShadow: dark ? '0 10px 30px rgba(0,0,0,0.45)' : '0 8px 28px rgba(64,20,40,0.16)',
  },
  bar: { flexDirection: 'row', alignItems: 'center', gap: 12 },
  box: { flex: 1, flexDirection: 'row', alignItems: 'center', gap: 8, backgroundColor: colors.cardAlt, borderRadius: 12, paddingHorizontal: 12 },
  input: { flex: 1, color: colors.text, paddingVertical: 10, fontSize: 15 },
  cancel: { color: colors.text, fontSize: 14, fontWeight: '700' },
  hint: { color: colors.textDim, fontSize: 12, fontWeight: '600' },
  results: { flexGrow: 0, flexShrink: 1 },
}));
