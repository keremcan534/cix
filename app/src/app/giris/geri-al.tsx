// A sign-in to an account that waits to be erased ("Hesabı sil", lib/delete-wait): its day, "Hesabımı geri al", or
// "Çıkış yap", which leaves it waiting. No session is open here yet.
import { Redirect } from 'expo-router';
import { useState } from 'react';
import { ScrollView, View } from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';

import { SignupHeader } from '@/components/signup-header';
import { Text } from '@/components/text';
import { GradientButton, TextLink } from '@/components/ui';
import { showAlert } from '@/lib/alert';
import { ApiError } from '@/lib/api';
import { pendingDelete, waitTitle } from '@/lib/delete-wait';
import { errorHaptic, successHaptic } from '@/lib/haptics';
import { message } from '@/lib/live';
import { leavePendingDelete, profileFromServer, restoreLiveAccount } from '@/lib/live/account';
import { router } from '@/lib/router';
import { useApp } from '@/store';
import { makeStyles, useTheme } from '@/theme';

export default function RestoreAccountScreen() {
  const { updateMe, login } = useApp();
  const { colors } = useTheme();
  const s = useStyles();
  // Read once: a finished answer clears it while this screen is still closing.
  const [account] = useState(pendingDelete);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  if (!account) return <Redirect href="/giris" />;

  const restore = async () => {
    if (busy) return;
    setBusy(true);
    setError(null);
    try {
      const r = await restoreLiveAccount(account);
      successHaptic();
      updateMe(profileFromServer(r.user));
      if (r.needsProfile) router.replace({ pathname: '/giris/profil', params: { ad: r.user.name === 'Yeni üye' ? '' : r.user.name } });
      else login();
    } catch (e) {
      errorHaptic();
      // The key is spent or over, or the account's days ran out: only a new sign-in tells where it stands.
      if (e instanceof ApiError && (e.data.code === 'restore_expired' || e.data.code === 'account_gone')) {
        showAlert('Hesap geri alınamadı', message(e));
        leave();
        return;
      }
      setError(message(e));
    } finally {
      setBusy(false);
    }
  };
  const leave = () => {
    void leavePendingDelete(account);
    router.dismissTo('/giris');
  };

  return (
    <SafeAreaView style={{ flex: 1, backgroundColor: colors.bg }}>
      <ScrollView contentContainerStyle={{ flexGrow: 1 }}>
        <SignupHeader step={1} total={1} title={waitTitle(account.eraseAt, account.now)} subtitle="Bu hesabı silmek istemiştin. Geri alırsan her şey bıraktığın gibi durur." />
        <View style={{ flex: 1 }} />
        <View style={s.actions}>
          {!!error && (
            <Text style={s.error} accessibilityLiveRegion="polite">
              {error}
            </Text>
          )}
          <GradientButton title={busy ? 'Geri alınıyor…' : 'Hesabımı geri al'} onPress={() => void restore()} style={{ opacity: busy ? 0.4 : 1 }} />
          {!busy && <TextLink title="Çıkış yap" color={colors.textDim} onPress={leave} center />}
          <Text style={s.note}>Çıkış yaparsan hesap silinmeyi beklemeye devam eder.</Text>
        </View>
      </ScrollView>
    </SafeAreaView>
  );
}

const useStyles = makeStyles(({ colors, semantic }) => ({
  error: { color: semantic.danger, fontSize: 14, fontWeight: '600', lineHeight: 20, textAlign: 'center' },
  actions: { padding: 20, gap: 14 },
  note: { color: colors.textDim, fontSize: 13, lineHeight: 18, textAlign: 'center' },
}));
