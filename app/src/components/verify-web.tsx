// The provider's verification page in the app's own window (Android 17 Dec 2026, iPhone 22 Dec 2026).
// A WebView, as the provider advises for apps: the page's camera request is granted once the app holds the camera
// permission (the screen asks for it first), its media plays inline, and it is told it runs in a plain mobile Chrome
// (iPhone: Safari). Phones whose own browser couldn't start the camera (and showed an English message) never see a browser now.
// The page's way back (similarclub://kimlik-dogrulama) closes the window; only https pages load. On Android the page is
// emptied before the window goes (lib/verify-browser WindowPhase): destroying it with the camera on stopped the app on
// some phones. Every word around it is Turkish (lib/verify-browser VERIFY_WEB_TEXT); the page itself is in Turkish by the
// server (language 'tr').
import Ionicons from '@expo/vector-icons/Ionicons';
import { useEffect, useState } from 'react';
import { ActivityIndicator, Modal, Platform, Pressable, StyleSheet, View } from 'react-native';
import { WebView } from 'react-native-webview';

import { ModalSafeArea } from '@/components/modal-safe-area';
import { Text } from '@/components/text';
import { Button } from '@/components/ui';
import { useSteady } from '@/lib/use-steady';
import { VERIFY_WEB_TEXT, afterLoad, closeWait, emptiesFirst, pageFor, pageNav, verifyUa, type WindowPhase } from '@/lib/verify-browser';

type Props = {
  /** The provider's page; null: the window is closed. */
  url: string | null;
  title?: string;
  /** Closed: by the page's way back, by the X, or by the back button. */
  onClose: () => void;
  /** The page wouldn't load and the person chose a browser instead. */
  onBrowser: (url: string) => void;
};

export function VerifyWeb({ url, title, onClose, onBrowser }: Props) {
  const [loading, setLoading] = useState(true);
  const [failed, setFailed] = useState(false);
  const [attempt, setAttempt] = useState(0);
  const [phase, setPhase] = useState<WindowPhase>('open');
  const gone = useSteady(() => {
    setPhase('open');
    setLoading(true);
    setFailed(false);
    onClose();
  });
  const close = () => {
    if (phase !== 'open') return;
    if (emptiesFirst(Platform.OS, failed)) setPhase('emptying');
    else gone();
  };
  useEffect(() => {
    const wait = closeWait(phase);
    if (wait === null) return;
    const timer = setTimeout(gone, wait);
    return () => clearTimeout(timer);
  }, [phase, gone]);
  return (
    <Modal visible={!!url} animationType="slide" onRequestClose={close} statusBarTranslucent>
      <ModalSafeArea style={styles.safe}>
        <View style={styles.bar}>
          <Text style={styles.title} numberOfLines={1}>
            {title ?? VERIFY_WEB_TEXT.title}
          </Text>
          <Pressable onPress={close} hitSlop={12} accessibilityRole="button" accessibilityLabel={VERIFY_WEB_TEXT.close}>
            <Ionicons name="close" size={26} color="#fff" />
          </Pressable>
        </View>
        {!!url && !failed && (
          <WebView
            key={attempt}
            source={{ uri: pageFor(url, phase) }}
            style={styles.web}
            userAgent={verifyUa(Platform.OS, Platform.Version)}
            // Every address comes to pageNav below: one outside this list goes to the phone unasked, and the way back
            // (similarclub://) never closed the window.
            originWhitelist={['*']}
            javaScriptEnabled
            domStorageEnabled
            allowsInlineMediaPlayback
            mediaPlaybackRequiresUserAction={false}
            mediaCapturePermissionGrantType="grant"
            setSupportMultipleWindows={false}
            mixedContentMode="never"
            allowFileAccess={false}
            allowFileAccessFromFileURLs={false}
            allowUniversalAccessFromFileURLs={false}
            geolocationEnabled={false}
            onLoadEnd={(e) => {
              const { url: loaded } = e.nativeEvent;
              setLoading(false);
              setPhase((p) => afterLoad(p, loaded));
            }}
            onShouldStartLoadWithRequest={(r) => {
              const nav = pageNav(r.url, r.isTopFrame !== false);
              if (nav === 'back') {
                close();
                return false;
              }
              return nav === 'load';
            }}
            onError={() => phase === 'open' && setFailed(true)}
            // iPhone closed the page's process (memory): a blank window otherwise.
            onContentProcessDidTerminate={() => setFailed(true)}
            onHttpError={(e) => phase === 'open' && e.nativeEvent.statusCode >= 500 && setFailed(true)}
          />
        )}
        {/* Closing: the emptied page would show as a white flash. */}
        {!!url && !failed && phase !== 'open' && (
          <View style={styles.cover}>
            <ActivityIndicator color="#fff" />
          </View>
        )}
        {!!url && !failed && phase === 'open' && loading && (
          <View style={styles.cover} pointerEvents="none">
            <ActivityIndicator color="#fff" />
            <Text style={styles.dim}>{VERIFY_WEB_TEXT.loading}</Text>
          </View>
        )}
        {!!url && failed && (
          <View style={styles.cover}>
            <Ionicons name="cloud-offline-outline" size={34} color="#CDB3C0" />
            <Text style={styles.body}>{VERIFY_WEB_TEXT.failed}</Text>
            <Button title={VERIFY_WEB_TEXT.retry} icon="refresh" onPress={() => (setFailed(false), setLoading(true), setAttempt((n) => n + 1))} />
            <Button small variant="ghost" title={VERIFY_WEB_TEXT.browser} onPress={() => onBrowser(url)} />
          </View>
        )}
      </ModalSafeArea>
    </Modal>
  );
}

const styles = StyleSheet.create({
  safe: { flex: 1, backgroundColor: '#160E12' },
  bar: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', paddingHorizontal: 16, paddingVertical: 10, gap: 12 },
  title: { color: '#fff', fontSize: 16, fontWeight: '700', flex: 1 },
  web: { flex: 1, backgroundColor: '#fff' },
  cover: { position: 'absolute', top: 56, left: 0, right: 0, bottom: 0, alignItems: 'center', justifyContent: 'center', gap: 14, padding: 24, backgroundColor: '#160E12' },
  body: { color: '#fff', fontSize: 15, lineHeight: 21, textAlign: 'center' },
  dim: { color: '#CDB3C0', fontSize: 13 },
});
