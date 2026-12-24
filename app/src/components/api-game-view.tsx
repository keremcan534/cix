// Android / iOS: an API game (lib/api-games-core) in a WebView (react-native-webview). It opens only the https address
// the server gave for this session and follows only https links; nothing on this phone (files, other apps, the session
// token of this app) is open to the page. TingU's bridge is put in before the page's scripts (BRIDGE_JS): the game
// asks to top up, to close, to vibrate, says the balance changed; the app tells it a top-up ended and when the app went
// to the background or came back. Its sound plays beside the room's voice: the room is never touched.
import { forwardRef, useEffect, useImperativeHandle, useRef, useState } from 'react';
import { ActivityIndicator, AppState, Image, StyleSheet, Vibration, View } from 'react-native';
import { WebView } from 'react-native-webview';

import { Text } from '@/components/text';
import { BRIDGE_JS, appEventJs, gameCallOf, isLobby, isSplashGone, leavesApp, mayNavigate, vibrateMs } from '@/lib/api-games-core';
import { refreshWallet } from '@/lib/live';

const LOGO = require('../../assets/brand/logo.png');

export type ApiGameViewHandle = { rechargeEnd: () => void };
type Props = {
  url: string;
  onFail: (why: string) => void;
  /** The game closed itself (closeGame, or its {lobby} link). */
  onExit: () => void;
  /** The game's top-up button (showRecharge): the app opens Jeton yükle, then calls rechargeEnd(). */
  onRecharge: () => void;
};

export const ApiGameView = forwardRef<ApiGameViewHandle, Props>(function ApiGameView({ url, onFail, onExit, onRecharge }, ref) {
  const web = useRef<WebView<object>>(null);
  // Our cover (logo, Oyun yükleniyor) until TingU's own opening is gone (BRIDGE_JS says so; at most 30 seconds).
  const [loading, setLoading] = useState(true);
  useEffect(() => {
    const t = setTimeout(() => setLoading(false), 32_000);
    return () => clearTimeout(t);
  }, []);
  useImperativeHandle(ref, () => ({
    rechargeEnd: () => {
      void refreshWallet().catch(() => {});
      web.current?.injectJavaScript(appEventJs('recharge_end'));
    },
  }));
  // The game hears when the app leaves the screen and comes back (TingU pauses its sound and timers).
  useEffect(() => {
    let was = AppState.currentState;
    const sub = AppState.addEventListener('change', (now) => {
      if (was === 'active' && now !== 'active') web.current?.injectJavaScript(appEventJs('application_enter_background'));
      if (was !== 'active' && now === 'active') web.current?.injectJavaScript(appEventJs('application_enter_foreground'));
      was = now;
    });
    return () => sub.remove();
  }, []);
  return (
    <View style={StyleSheet.absoluteFill}>
      <WebView
        ref={web}
        source={{ uri: url }}
        style={styles.web}
        // Everything is asked below: with a shorter list here, an address outside it went to the phone before that, which
        // opened it in the browser or another app over the game.
        originWhitelist={['*']}
        injectedJavaScriptBeforeContentLoaded={BRIDGE_JS}
        onMessage={(e) => {
          if (isSplashGone(e.nativeEvent.data)) return setLoading(false);
          const m = gameCallOf(e.nativeEvent.data);
          if (!m) return;
          if (m.call === 'closeGame') onExit();
          else if (m.call === 'showRecharge') onRecharge();
          else if (m.call === 'closeChangeGameAni') setLoading(false);
          else if (m.call === 'updateAppCoin') void refreshWallet().catch(() => {});
          else if (m.call === 'eventVibrat') {
            const ms = vibrateMs(m.arg);
            if (ms) Vibration.vibrate(ms);
          }
          // shareScreenShot: no sharing from a game.
        }}
        onShouldStartLoadWithRequest={(r) => {
          // iPhone asks this for the game's own frames too (about:blank, srcdoc): only the page itself is checked.
          if (r.isTopFrame === false) return !leavesApp(r.url);
          if (isLobby(r.url)) {
            onExit();
            return false;
          }
          return mayNavigate(r.url);
        }}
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
        // The phone took the page's memory back: a black screen with nothing to tap, else.
        onRenderProcessGone={() => onFail('Oyun kapandı. Tekrar dene.')}
        onContentProcessDidTerminate={() => onFail('Oyun kapandı. Tekrar dene.')}
        onError={() => onFail('Oyun yüklenemedi. Bağlantını kontrol edip tekrar dene.')}
        onHttpError={(e) => e.nativeEvent.statusCode >= 500 && onFail('Oyun şu an açılmıyor. Biraz sonra tekrar dene.')}
      />
      {loading && (
        <View style={styles.loading} pointerEvents="none">
          <Image source={LOGO} style={styles.logo} resizeMode="contain" accessibilityIgnoresInvertColors />
          <ActivityIndicator size="small" color="#fff" />
          <Text style={styles.loadingText}>Oyun yükleniyor…</Text>
        </View>
      )}
    </View>
  );
});

const styles = StyleSheet.create({
  web: { flex: 1, backgroundColor: '#000' },
  loading: { position: 'absolute', top: 0, left: 0, right: 0, bottom: 0, alignItems: 'center', justifyContent: 'center', gap: 14, backgroundColor: '#160E12' },
  logo: { width: 112, height: 112 },
  loadingText: { color: '#CDB3C0', fontSize: 13, fontWeight: '600' },
});
