// One password box with its label over it and an eye to show what was typed (giris/sifre, giris/sifre-giris and the sheet
// in Ayarlar). Hidden on the start of every screen, never kept anywhere but in that screen's state.
import Ionicons from '@expo/vector-icons/Ionicons';
import { useState, type ComponentRef, type Ref } from 'react';
import { Pressable, View } from 'react-native';

import { Text, TextInput } from '@/components/text';
import { PASSWORD_MAX } from '@/lib/password-rules';
import { makeStyles, useTheme } from '@/theme';

/** The box itself, to move the cursor on to the next one. */
export type PasswordInput = ComponentRef<typeof TextInput>;

type Props = {
  label: string;
  value: string;
  onChange: (text: string) => void;
  /** A password being chosen: the phone's password manager offers to save it instead of filling an old one. */
  fresh?: boolean;
  error?: string | null;
  /** On a sheet (a card already) the box takes the page's colour. */
  onSheet?: boolean;
  autoFocus?: boolean;
  last?: boolean;
  onSubmit?: () => void;
  ref?: Ref<PasswordInput>;
};

export function PasswordField({ label, value, onChange, fresh, error, onSheet, autoFocus, last, onSubmit, ref }: Props) {
  const { colors, semantic } = useTheme();
  const s = useStyles();
  const [shown, setShown] = useState(false);
  const [focused, setFocused] = useState(false);
  return (
    <View style={s.wrap}>
      <Text style={s.label}>{label}</Text>
      <View style={[s.field, onSheet && s.onSheet, focused && { borderColor: semantic.actionText }, !!error && { borderColor: semantic.danger }]}>
        <TextInput
          ref={ref}
          value={value}
          onChangeText={onChange}
          secureTextEntry={!shown}
          autoCapitalize="none"
          autoCorrect={false}
          spellCheck={false}
          autoComplete={fresh ? 'new-password' : 'current-password'}
          textContentType={fresh ? 'newPassword' : 'password'}
          // Room past the longest one, so a too long password is said, not cut without a word.
          maxLength={PASSWORD_MAX * 2}
          returnKeyType={last ? 'done' : 'next'}
          submitBehavior={last ? 'blurAndSubmit' : 'submit'}
          onSubmitEditing={onSubmit}
          onFocus={() => setFocused(true)}
          onBlur={() => setFocused(false)}
          autoFocus={autoFocus}
          style={s.input}
          accessibilityLabel={label}
        />
        <Pressable onPress={() => setShown((v) => !v)} hitSlop={12} accessibilityRole="button" accessibilityLabel={shown ? 'Şifreyi gizle' : 'Şifreyi göster'}>
          <Ionicons name={shown ? 'eye-off-outline' : 'eye-outline'} size={22} color={colors.textDim} />
        </Pressable>
      </View>
      {!!error && (
        <Text style={s.error} accessibilityLiveRegion="polite">
          {error}
        </Text>
      )}
    </View>
  );
}

const useStyles = makeStyles(({ colors, semantic }) => ({
  wrap: { gap: 6 },
  label: { color: colors.text, fontSize: 14, fontWeight: '700', marginLeft: 4 },
  field: { flexDirection: 'row', alignItems: 'center', gap: 10, backgroundColor: colors.card, borderRadius: 18, borderWidth: 1, borderColor: colors.border, paddingHorizontal: 16, height: 56 },
  onSheet: { backgroundColor: colors.bg },
  input: { flex: 1, minWidth: 0, height: '100%', color: colors.text, fontSize: 17, fontWeight: '600', paddingVertical: 0, outlineStyle: 'none' } as object,
  error: { color: semantic.danger, fontSize: 13, lineHeight: 18, marginLeft: 4 },
}));
