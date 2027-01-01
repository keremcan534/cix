// The card payment's page in the app's own window (Jeton Yükle › Kredi kartı, lib/live/billing-choice): the payment
// provider's page and the bank's approval load here, nobody is sent out to a browser (owners, 30 Dec 2026). The card is
// typed on the provider's page; the app never sees it. The provider's way back (the order's own page) closes the window
// (lib/card-pay payNav); only https pages load and no other app is opened from it. Also shows the sale's terms
// (`returnPath` null), so reading them doesn't leave the app either.
import Ionicons from '@expo/vector-icons/Ionicons';
import { useRef, useState } from 'react';
import { ActivityIndicator, Modal, Pressable, StyleSheet, View } from 'react-native';
import { WebView } from 'react-native-webview';

import { ModalSafeArea } from '@/components/modal-safe-area';
import { Text } from '@/components/text';
import { Button } from '@/components/ui';
import { payNav } from '@/lib/card-pay';

export type PayPage = { title: string; url: string; returnPath: string | null };

/** `onClose(returned)`: true when the provider brought the person back, false when they closed the window. */
export function CardPayWindow({ page, onClose }: { page: PayPage | null; onClose: (returned: boolean) => void }) {
  return (
    <Modal visible={!!page} animationType="slide" onRequestClose={() => onClose(false)} statusBarTranslucent>
      {/* A new page starts from nothing: no state of the last payment stays. */}
      {page && <PageView key={page.url} page={page} onClose={onClose} />}
    </Modal>
  );
}

function PageView({ page, onClose }: { page: PayPage; onClose: (returned: boolean) => void }) {
  const [loading, setLoading] = useState(true);
  const [failed, setFailed] = useState(false);
  const [attempt, setAttempt] = useState(0);
  // The way back can be told twice (the request and the page's change): the window closes once.
  const over = useRef(false);
  const end = (returned: boolean) => {
    if (over.current) return;
    over.current = true;
    onClose(returned);
  };
  return (
    <ModalSafeArea style={styles.safe}>
      <View style={styles.bar}>
        <Ionicons name="lock-closed" size={16} color="#45F5B5" />
        <Text style={styles.title} numberOfLines={1}>
          {page.title}
        </Text>
        <Pressable onPress={() => end(false)} hitSlop={12} accessibilityRole="button" accessibilityLabel="Kapat">
          <Ionicons name="close" size={26} color="#fff" />
        </Pressable>
      </View>
      <View style={styles.body}>
        {!failed && (
          <WebView
            key={attempt}
            source={{ uri: page.url }}
            style={styles.web}
            // Every address comes to payNav below; one outside this list would be handed to the phone unasked.
            originWhitelist={['*']}
            javaScriptEnabled
            domStorageEnabled
            // The bank's approval runs in a frame of the provider's page.
            thirdPartyCookiesEnabled
            setSupportMultipleWindows={false}
            mixedContentMode="never"
            allowFileAccess={false}
            allowFileAccessFromFileURLs={false}
            allowUniversalAccessFromFileURLs={false}
            geolocationEnabled={false}
            onLoadEnd={() => setLoading(false)}
            onShouldStartLoadWithRequest={(r) => {
              const nav = payNav(r.url, page.returnPath);
              if (nav === 'done' && r.isTopFrame !== false) {
                end(true);
                return false;
              }
              return nav !== 'block';
            }}
            // A redirect Android doesn't ask about first.
            onNavigationStateChange={(s) => payNav(s.url, page.returnPath) === 'done' && end(true)}
            onError={() => setFailed(true)}
            onContentProcessDidTerminate={() => setFailed(true)}
            // Android closed the page's process (memory): a blank window otherwise.
            onRenderProcessGone={() => setFailed(true)}
          />
        )}
        {!failed && loading && (
          <View style={styles.cover} pointerEvents="none">
            <ActivityIndicator color="#fff" />
            <Text style={styles.dim}>Güvenli sayfa açılıyor…</Text>
          </View>
        )}
        {failed && (
          <View style={styles.cover}>
            <Ionicons name="cloud-offline-outline" size={34} color="#B9B4F0" />
            <Text style={styles.words}>Sayfa açılamadı. Bağlantını kontrol edip tekrar dene.</Text>
            <Button title="Tekrar dene" icon="refresh" onPress={() => (setFailed(false), setLoading(true), setAttempt((n) => n + 1))} />
          </View>
        )}
      </View>
    </ModalSafeArea>
  );
}

const styles = StyleSheet.create({
  safe: { flex: 1, backgroundColor: '#050B24' },
  bar: { flexDirection: 'row', alignItems: 'center', paddingHorizontal: 16, paddingVertical: 10, gap: 8 },
  title: { color: '#fff', fontSize: 16, fontWeight: '700', flex: 1 },
  body: { flex: 1 },
  web: { flex: 1, backgroundColor: '#fff' },
  cover: { ...StyleSheet.absoluteFill, alignItems: 'center', justifyContent: 'center', gap: 14, padding: 24, backgroundColor: '#050B24' },
  words: { color: '#fff', fontSize: 15, lineHeight: 21, textAlign: 'center' },
  dim: { color: '#B9B4F0', fontSize: 13 },
});
