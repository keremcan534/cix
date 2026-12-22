import Ionicons from '@expo/vector-icons/Ionicons';
import * as ImagePicker from 'expo-image-picker';
import { useLocalSearchParams } from 'expo-router';
import { useState } from 'react';
import { ActivityIndicator, Linking, Platform, Pressable, ScrollView, View } from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';

import { Text } from '@/components/text';
import { VerifyWeb } from '@/components/verify-web';
import { Button, Card, Header, VerifiedBadge } from '@/components/ui';
import { showAlert } from '@/lib/alert';
import { liveMode, message } from '@/lib/live';
import { afterSheet } from '@/lib/sheet-gap';
import { openVerifyPage, startVerify, useVerifyState, verifyBrowser, verifyClient, withdrawVerify } from '@/lib/live/verify';
import { ANDROID_START_HINT, IOS_START_HINT, VERIFY_WEB_TEXT, verifyInApp } from '@/lib/verify-browser';
import { WOMAN_WHY_TEXT, canStart, canWithdraw, kindDone, kindText, statusText, type VerifyKind } from '@/lib/verify-core';
import { useApp } from '@/store';
import { makeStyles, useTheme } from '@/theme';

/**
 * Kimlik Doğrulamam (server/api/verify.mjs, docs/YUZ_DOGRULAMA.md): the ID check for money out and the optional face
 * check for the blue badge. Each opens only after its own consent (the server's text, box unticked); the provider's
 * page opens in the app's window and sends the person back here (similarclub://kimlik-dogrulama), and the screen asks the
 * server again whenever it comes back to the front.
 */
export default function VerifyScreen() {
  const live = liveMode();
  const { me, updateMe } = useApp();
  const { colors, semantic } = useTheme();
  const styles = useStyles();
  const params = useLocalSearchParams<{ status?: string }>();
  // Read once per opening (lib/live/verify); my own badge on the Ben tab and my profile follows the server's answer.
  const { state, loaded, error, load, show, pageOpened, pageClosed } = useVerifyState(live, params.status, me.verified, (verified) => updateMe({ verified }));
  const [busy, setBusy] = useState<VerifyKind | null>(null);
  const [asking, setAsking] = useState<VerifyKind | null>(null);
  const [ticked, setTicked] = useState(false);
  // The provider's page in the app's own window (components/verify-web).
  const [web, setWeb] = useState<{ kind: VerifyKind; url: string; title: string } | null>(null);
  const closeWeb = () => {
    if (!web) return;
    setWeb(null);
    pageClosed(web.kind);
  };
  // The window couldn't load the page: a browser instead (Chrome first; lib/live/verify verifyBrowser).
  const webToBrowser = async (url: string) => {
    const kind = web?.kind;
    setWeb(null);
    // iPhone opens Safari's window only once this one has gone.
    await new Promise<void>((done) => afterSheet(done));
    await openVerifyPage(url, await verifyBrowser());
    if (kind) pageClosed(kind);
  };

  const begin = async (kind: VerifyKind, version: string) => {
    setBusy(kind);
    try {
      // The page opens in the app's own window (components/verify-web), which needs the camera permission first: without
      // it the session isn't even opened, and the person hears why in Turkish. iPhone too: in Safari's window the app
      // never asked for the camera, and the check couldn't be done (owners, 22 Dec 2026).
      const inApp = verifyInApp(Platform.OS);
      if (inApp && !(await cameraAllowed())) return;
      const r = await startVerify(kind, version, await verifyClient(inApp ? 'webview' : undefined));
      if (r.consentChanged) {
        await load();
        setTicked(false);
        showAlert('Metin güncellendi', 'Aydınlatma metni değişti. Yeni metni okuyup onaylaman gerekiyor.');
        return;
      }
      setAsking(null);
      setTicked(false);
      if (!r.url) {
        await load();
        return;
      }
      pageOpened(kind);
      if (inApp) {
        // Closed by the page's way back or the X: onClose below asks the server then.
        setWeb({ kind, url: r.url, title: kindText(kind, state ?? { genderCheck: false }).title });
        return;
      }
      // The web build: the browser's own window.
      await openVerifyPage(r.url);
      pageClosed(kind);
    } catch (e) {
      showAlert('Doğrulama açılamadı', message(e));
    } finally {
      setBusy(null);
    }
  };

  const withdraw = (kind: VerifyKind) =>
    showAlert(
      'Rızanı geri al',
      kind === 'id'
        ? 'Kimlik doğrulaman ve sağlayıcıdaki kopyası silinir. Para çekmek için kimlik şartı varsa yeniden doğrulaman gerekir.'
        : state?.genderCheck
          ? 'Cinsiyet doğrulaman ve sağlayıcıdaki kopyası silinir. Kadın hesaplarda profilindeki kadın simgesi kalkar.'
          : 'Yüz doğrulaman ve sağlayıcıdaki kopyası silinir; mavi rozetin kalkar.',
      [
        { text: 'Vazgeç', style: 'cancel' },
        {
          text: 'Geri al ve sil',
          style: 'destructive',
          onPress: () => {
            setBusy(kind);
            withdrawVerify(kind)
              .then((s) => {
                show(s);
                showAlert('Silindi', 'Doğrulama kaydın ve sağlayıcıdaki kopyası silindi.');
              })
              .catch((e) => showAlert('Silinemedi', message(e)))
              .finally(() => setBusy(null));
          },
        },
      ],
    );

  if (!live)
    return (
      <SafeAreaView style={styles.safe}>
        <Header title="Kimlik Doğrulamam" />
        <View style={{ padding: 16 }}>
          <Card style={{ gap: 8 }}>
            <Ionicons name="shield-checkmark-outline" size={26} color={colors.textDim} />
            <Text style={styles.dim}>Bu demo sürümünde doğrulama yok. Yayındaki uygulamada kimliğini ve profil fotoğrafını buradan doğrularsın.</Text>
          </Card>
        </View>
      </SafeAreaView>
    );

  return (
    <SafeAreaView style={styles.safe}>
      <Header title="Kimlik Doğrulamam" />
      <ScrollView contentContainerStyle={{ padding: 16, gap: 14 }}>
        {!loaded && <ActivityIndicator color={colors.primaryText} style={{ marginTop: 30 }} />}
        {loaded && error && (
          <Card style={{ gap: 10 }}>
            <Text style={styles.dim}>{error}</Text>
            <Button small variant="tonal" title="Tekrar dene" icon="refresh" onPress={load} />
          </Card>
        )}
        {loaded && !error && !state && (
          <Card>
            <Text style={styles.dim}>Doğrulama bu sunucuda henüz açılmadı.</Text>
          </Card>
        )}
        {state &&
          state.kinds.map((kind) => {
            const done = kindDone(kind, state);
            const consent = state.consent[kind];
            const text = statusText(kind, state[kind], done, state.genderCheck);
            const words = kindText(kind, state);
            return (
              <Card key={kind} style={{ gap: 10 }}>
                <View style={styles.row}>
                  {kind === 'face' && done && !state.genderCheck ? (
                    <VerifiedBadge size={22} />
                  ) : (
                    <Ionicons name={done ? 'checkmark-circle' : kind === 'id' ? 'card-outline' : 'happy-outline'} size={22} color={done ? colors.green : semantic.tonalText} />
                  )}
                  <Text style={styles.title}>{words.title}</Text>
                </View>
                <Text style={styles.dim}>{words.why}</Text>
                {kind === 'face' && (state.womanNeeded || state.womanVerified) && (
                  <Text style={state.womanVerified ? styles.dim : styles.note}>{state.womanVerified ? 'Kadın hesabın doğrulandı.' : WOMAN_WHY_TEXT}</Text>
                )}
                {((kind === 'id' && state.payoutNeedsId) || (kind === 'face' && state.payoutNeedsFace)) && !done && <Text style={styles.note}>Para çekmek için bu doğrulama şart.</Text>}
                {!!text && <Text style={styles.body}>{text}</Text>}
                {verifyInApp(Platform.OS) && !done && (state[kind]?.status === 'pending' || state[kind]?.status === 'expired') && <Text style={styles.dim}>{Platform.OS === 'ios' ? IOS_START_HINT : ANDROID_START_HINT}</Text>}
                {!state.on[kind] && !done && <Text style={styles.dim}>Doğrulama şu an kapalı; açılınca buradan yapabilirsin.</Text>}

                {asking === kind && consent ? (
                  <View style={styles.consent}>
                    <Text style={styles.consentTitle}>{consent.title}</Text>
                    {consent.lines.map((l) => (
                      <View key={l} style={styles.bullet}>
                        <Text style={styles.dim}>•</Text>
                        <Text style={[styles.dim, { flex: 1 }]}>{l}</Text>
                      </View>
                    ))}
                    <Pressable
                      style={styles.tick}
                      onPress={() => setTicked((t) => !t)}
                      accessibilityRole="checkbox"
                      accessibilityState={{ checked: ticked }}
                      accessibilityLabel={consent.accept}
                    >
                      <Ionicons name={ticked ? 'checkbox' : 'square-outline'} size={22} color={ticked ? colors.green : colors.textDim} />
                      <Text style={[styles.body, { flex: 1 }]}>{consent.accept}</Text>
                    </Pressable>
                    <View style={{ flexDirection: 'row', gap: 10 }}>
                      <Button small variant="ghost" title="Vazgeç" onPress={() => (setAsking(null), setTicked(false))} style={{ flex: 1 }} />
                      <Button small title={busy === kind ? 'Açılıyor…' : 'Devam et'} icon="camera" disabled={!ticked || busy !== null} onPress={() => begin(kind, consent.version)} style={{ flex: 2 }} />
                    </View>
                  </View>
                ) : (
                  canStart(kind, state) &&
                  !!consent && (
                    <Button
                      small
                      title={state[kind]?.status === 'pending' ? 'Doğrulamaya devam et' : 'Doğrula'}
                      icon="shield-checkmark"
                      disabled={busy !== null}
                      onPress={() => (setAsking(kind), setTicked(false))}
                    />
                  )
                )}
                {canWithdraw(kind, state) && asking !== kind && (
                  <Pressable onPress={() => withdraw(kind)} disabled={busy !== null} style={{ alignSelf: 'flex-start', paddingVertical: 4 }}>
                    <Text style={styles.link}>Rızamı geri al ve sil</Text>
                  </Pressable>
                )}
              </Card>
            );
          })}
        <VerifyWeb url={web?.url ?? null} title={web?.title} onClose={closeWeb} onBrowser={(u) => void webToBrowser(u)} />
        {state && <Text style={styles.small}>Doğrulamayı bizim adımıza Didit yapar. Fotoğrafların ve yüz verin bizde tutulmaz; ayrıntı Gizlilik Politikası’nda.</Text>}
      </ScrollView>
    </SafeAreaView>
  );
}

/**
 * Whether the app may use the camera, asked now if it hasn't been; a refusal is told in Turkish with the way to
 * the phone's settings (the provider's page would otherwise show its own message, which owners saw in English).
 */
async function cameraAllowed(): Promise<boolean> {
  try {
    const p = await ImagePicker.requestCameraPermissionsAsync();
    if (p.granted) return true;
  } catch {
    // No answer from the phone: the page's own request still gets a chance.
    return true;
  }
  showAlert(VERIFY_WEB_TEXT.cameraTitle, VERIFY_WEB_TEXT.camera, [
    { text: 'Vazgeç', style: 'cancel' },
    { text: VERIFY_WEB_TEXT.settings, onPress: () => void Linking.openSettings() },
  ]);
  return false;
}

const useStyles = makeStyles(({ colors }) => ({
  safe: { flex: 1, backgroundColor: colors.bg },
  row: { flexDirection: 'row', alignItems: 'center', gap: 8 },
  title: { color: colors.text, fontSize: 16, fontWeight: '700' },
  body: { color: colors.text, fontSize: 14, lineHeight: 20 },
  dim: { color: colors.textDim, fontSize: 13, lineHeight: 19 },
  note: { color: colors.primaryText, fontSize: 13, fontWeight: '600' },
  small: { color: colors.textDim, fontSize: 12, lineHeight: 17, textAlign: 'center', paddingHorizontal: 8 },
  link: { color: colors.textDim, fontSize: 13, textDecorationLine: 'underline' },
  consent: { gap: 8, borderTopWidth: 1, borderTopColor: colors.border, paddingTop: 10 },
  consentTitle: { color: colors.text, fontSize: 14, fontWeight: '700' },
  bullet: { flexDirection: 'row', gap: 6 },
  tick: { flexDirection: 'row', alignItems: 'flex-start', gap: 8, paddingVertical: 6 },
}));
