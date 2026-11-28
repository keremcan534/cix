// Android / iOS: an API game (lib/api-games-core) in a WebView (react-native-webview). It opens only the https address
// the server gave for this session and follows only https links; nothing on this phone (files, other apps, the
// session token of this app) is open to the page. Its sound plays beside the room's voice: the room is never touched.
import { useState } from 'react';
import { ActivityIndicator, StyleSheet, View } from 'react-native';
import { WebView } from 'react-native-webview';

import { mayNavigate } from '@/lib/api-games-core';

export function ApiGameView({ url, onFail }: { url: string; onFail: (why: string) => void }) {
  const [loading, setLoading] = useState(true);
  return (
    <View style={StyleSheet.absoluteFill}>
      <WebView
        source={{ uri: url }}
        style={styles.web}
        originWhitelist={['https://*']}
        onShouldStartLoadWithRequest={(r) => mayNavigate(r.url)}
        setSupportMultipleWindows={false}
        javaScriptEnabled
        domStorageEnabled
        allowsInlineMediaPlayback
        mediaPlaybackRequiresUserAction={false}
        mixedContentMode="never"
        allowFileAccess={false}
        allowFileAccessFromFileURLs={false}
        allowUniversalAccessFromFileURLs={false}
        geolocationEnabled={false}
        onLoadEnd={() => setLoading(false)}
        onError={() => onFail('Oyun yüklenemedi. Bağlantını kontrol edip tekrar dene.')}
        onHttpError={(e) => e.nativeEvent.statusCode >= 500 && onFail('Oyun şu an açılmıyor. Biraz sonra tekrar dene.')}
      />
      {loading && (
        <View style={styles.loading} pointerEvents="none">
          <ActivityIndicator size="large" color="#fff" />
        </View>
      )}
    </View>
  );
}

const styles = StyleSheet.create({
  web: { flex: 1, backgroundColor: '#000' },
  loading: { position: 'absolute', top: 0, left: 0, right: 0, bottom: 0, alignItems: 'center', justifyContent: 'center' },
});
