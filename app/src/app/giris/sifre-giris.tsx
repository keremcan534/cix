// "Şifreyle giriş": the app ID or the phone number, and the account's password (POST /api/auth/password). No SMS.
// "Şifremi unuttum" goes through the SMS code to a new password (giris/telefon → kod → sifre).
import Ionicons from '@expo/vector-icons/Ionicons';
import { useRef, useState } from 'react';
import { ScrollView, View } from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';

import { KeyboardAvoid } from '@/components/keyboard-avoid';
import { PasswordField, type PasswordInput } from '@/components/password-field';
import { SignupHeader } from '@/components/signup-header';
import { Text, TextInput } from '@/components/text';
import { GradientButton, TextLink } from '@/components/ui';
import { showAlert } from '@/lib/alert';
import { ApiError } from '@/lib/api';
import { pendingDelete } from '@/lib/delete-wait';
import { errorHaptic, successHaptic } from '@/lib/haptics';
import { message } from '@/lib/live';
import { profileFromServer, signInWithPassword } from '@/lib/live/account';
import { canTryPassword } from '@/lib/password-rules';
import { useRemoteConfig } from '@/lib/remote-control';
import { router } from '@/lib/router';
import { deviceAccountText } from '@/lib/verify-code';
import { useApp } from '@/store';
import { makeStyles, useTheme } from '@/theme';

export default function PasswordSignInScreen() {
  const { updateMe, login } = useApp();
  const { signIn: flags } = useRemoteConfig();
  const { colors, semantic } = useTheme();
  const s = useStyles();
  const [who, setWho] = useState('');
  const [password, setPassword] = useState('');
  const [focused, setFocused] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const second = useRef<PasswordInput>(null);
  const valid = canTryPassword(who, password);

  const submit = async () => {
    if (!valid || busy) return;
    setBusy(true);
    setError(null);
    try {
      const r = await signInWithPassword(who.trim(), password);
      successHaptic();
      updateMe(profileFromServer(r.user));
      if (r.needsProfile) router.replace({ pathname: '/giris/profil', params: { ad: r.user.name === 'Yeni üye' ? '' : r.user.name } });
      else login();
    } catch (e) {
      if (pendingDelete()) return router.replace('/giris/geri-al');
      errorHaptic();
      if (e instanceof ApiError && e.data.code === 'device_has_account') return showAlert('Giriş yapılamadı', deviceAccountText(message(e), e.data.method));
      setError(message(e));
    } finally {
      setBusy(false);
    }
  };

  return (
    <SafeAreaView style={{ flex: 1, backgroundColor: colors.bg }}>
      <KeyboardAvoid style={{ flex: 1 }}>
        <ScrollView keyboardShouldPersistTaps="handled" contentContainerStyle={{ flexGrow: 1 }}>
          <SignupHeader step={1} total={1} title="Şifreyle giriş" subtitle="ID’ni ya da telefon numaranı ve şifreni yaz." />
          <View style={s.form}>
            <View style={{ gap: 6 }}>
              <Text style={s.label}>ID ya da telefon numarası</Text>
              <View style={[s.field, focused && { borderColor: semantic.actionText }]}>
                <Ionicons name="person-outline" size={20} color={colors.textDim} />
                <TextInput
                  value={who}
                  onChangeText={(t) => {
                    setWho(t);
                    setError(null);
                  }}
                  keyboardType="phone-pad"
                  autoCapitalize="none"
                  autoCorrect={false}
                  autoComplete="username"
                  textContentType="username"
                  maxLength={24}
                  returnKeyType="next"
                  submitBehavior="submit"
                  onSubmitEditing={() => second.current?.focus()}
                  onFocus={() => setFocused(true)}
                  onBlur={() => setFocused(false)}
                  autoFocus
                  style={s.input}
                  accessibilityLabel="ID ya da telefon numarası"
                />
              </View>
            </View>
            <PasswordField
              ref={second}
              label="Şifre"
              value={password}
              onChange={(t) => {
                setPassword(t);
                setError(null);
              }}
              last
              onSubmit={() => void submit()}
            />
            {!!error && (
              <Text style={s.error} accessibilityLiveRegion="polite">
                {error}
              </Text>
            )}
            {!!flags?.phone && <TextLink title="Şifremi unuttum" onPress={() => router.push({ pathname: '/giris/telefon', params: { kind: 'phone', yenile: '1' } })} />}
          </View>
          <View style={{ flex: 1 }} />
          <View style={s.actions}>
            <GradientButton title={busy ? 'Giriş yapılıyor…' : 'Giriş yap'} onPress={() => void submit()} style={{ opacity: valid && !busy ? 1 : 0.4 }} />
            <Text style={s.note}>Henüz şifren yoksa diğer yollardan biriyle gir; şifreni sonra Ayarlar’dan belirleyebilirsin.</Text>
          </View>
        </ScrollView>
      </KeyboardAvoid>
    </SafeAreaView>
  );
}

const useStyles = makeStyles(({ colors, semantic }) => ({
  form: { paddingHorizontal: 20, marginTop: 28, gap: 16 },
  label: { color: colors.text, fontSize: 14, fontWeight: '700', marginLeft: 4 },
  field: { flexDirection: 'row', alignItems: 'center', gap: 10, backgroundColor: colors.card, borderRadius: 18, borderWidth: 1, borderColor: colors.border, paddingHorizontal: 16, height: 56 },
  input: { flex: 1, minWidth: 0, height: '100%', color: colors.text, fontSize: 17, fontWeight: '600', paddingVertical: 0, outlineStyle: 'none' } as object,
  error: { color: semantic.danger, fontSize: 14, fontWeight: '600', lineHeight: 20, marginLeft: 4 },
  actions: { padding: 20, gap: 14 },
  note: { color: colors.textDim, fontSize: 13, lineHeight: 18, textAlign: 'center' },
}));
