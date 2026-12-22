// The account's password, typed twice, right after an SMS sign-in: an account that has none yet (new members and old
// ones alike), or "Şifremi unuttum" (`yenile`). The session is already open here; then the profile, or the app.
import { useLocalSearchParams } from 'expo-router';
import { useRef, useState } from 'react';
import { ScrollView, View } from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';

import { KeyboardAvoid } from '@/components/keyboard-avoid';
import { PasswordField, type PasswordInput } from '@/components/password-field';
import { SignupHeader } from '@/components/signup-header';
import { Text } from '@/components/text';
import { GradientButton, TextLink } from '@/components/ui';
import { ApiError } from '@/lib/api';
import { errorHaptic, successHaptic } from '@/lib/haptics';
import { message } from '@/lib/live';
import { savePassword } from '@/lib/live/account';
import { newPasswordProblem } from '@/lib/password-rules';
import { router } from '@/lib/router';
import { useApp } from '@/store';
import { makeStyles, useTheme } from '@/theme';

/** `profil`: the profile screen comes next, with the name `ad` in it. */
type Params = { yenile?: string; profil?: string; ad?: string };

export default function PasswordScreen() {
  const { login } = useApp();
  const { colors } = useTheme();
  const s = useStyles();
  const { yenile, profil, ad } = useLocalSearchParams<Params>();
  const [password, setPassword] = useState('');
  const [again, setAgain] = useState('');
  const [problem, setProblem] = useState<{ field: 'password' | 'again'; text: string } | null>(null);
  const [failed, setFailed] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const second = useRef<PasswordInput>(null);

  const next = () => {
    if (profil) router.replace({ pathname: '/giris/profil', params: { ad: ad ?? '' } });
    else login();
  };
  const edit = (set: (t: string) => void) => (t: string) => {
    set(t);
    setProblem(null);
    setFailed(null);
  };

  const submit = async () => {
    if (busy) return;
    const p = newPasswordProblem(password, again);
    if (p) {
      errorHaptic();
      return setProblem(p);
    }
    setBusy(true);
    setFailed(null);
    try {
      await savePassword(password);
      successHaptic();
      next();
    } catch (e) {
      errorHaptic();
      if (e instanceof ApiError && e.data.code === 'weak_password') setProblem({ field: 'password', text: message(e) });
      else setFailed(message(e));
    } finally {
      setBusy(false);
    }
  };

  return (
    <SafeAreaView style={{ flex: 1, backgroundColor: colors.bg }}>
      <KeyboardAvoid style={{ flex: 1 }}>
        <ScrollView keyboardShouldPersistTaps="handled" contentContainerStyle={{ flexGrow: 1 }}>
          <SignupHeader
            step={1}
            total={1}
            title={yenile ? 'Yeni şifreni belirle' : 'Şifreni belirle'}
            subtitle="Bundan sonra SMS beklemeden, ID’n ya da telefon numaran ve bu şifreyle girersin."
          />
          <View style={s.form}>
            <PasswordField label="Yeni şifre" value={password} onChange={edit(setPassword)} fresh autoFocus error={problem?.field === 'password' ? problem.text : null} onSubmit={() => second.current?.focus()} />
            <PasswordField ref={second} label="Yeni şifre (tekrar)" value={again} onChange={edit(setAgain)} fresh last error={problem?.field === 'again' ? problem.text : null} onSubmit={() => void submit()} />
            <Text style={s.note}>En az 8 karakter olsun, içinde harf olsun. Adını, doğum tarihini ya da ID’ni kullanma.</Text>
            {!!failed && <Text style={s.error}>{failed}</Text>}
          </View>
          <View style={{ flex: 1 }} />
          <View style={s.actions}>
            <GradientButton title={busy ? 'Kaydediliyor…' : 'Şifreyi kaydet'} onPress={() => void submit()} style={{ opacity: busy || !password || !again ? 0.4 : 1 }} />
            {/* The person is signed in already: a server that can't save it now must not keep them out of the app. */}
            {!!failed && !busy && <TextLink title="Şimdilik geç, sonra Ayarlar’dan belirlerim" color={colors.textDim} onPress={next} center />}
          </View>
        </ScrollView>
      </KeyboardAvoid>
    </SafeAreaView>
  );
}

const useStyles = makeStyles(({ colors, semantic }) => ({
  form: { paddingHorizontal: 20, marginTop: 28, gap: 16 },
  note: { color: colors.textDim, fontSize: 13, lineHeight: 18, marginLeft: 4 },
  error: { color: semantic.danger, fontSize: 14, fontWeight: '600', lineHeight: 20, marginLeft: 4 },
  actions: { padding: 20, gap: 14 },
}));
