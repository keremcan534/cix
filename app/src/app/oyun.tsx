import Ionicons from '@expo/vector-icons/Ionicons';
import { useLocalSearchParams } from 'expo-router';
import { useCallback, useEffect, useRef, useState } from 'react';
import { ActivityIndicator, Pressable, StyleSheet, View } from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';

import { ApiGameView } from '@/components/api-game-view';
import { Text } from '@/components/text';
import { Button, Card, Header } from '@/components/ui';
import { goBack } from '@/lib/nav';
import { liveMode, message, refreshWallet } from '@/lib/live';
import { launchApiGame, useApiGames } from '@/lib/live/api-games';
import { makeStyles, useTheme } from '@/theme';

/**
 * One API game (docs/API_OYUNLARI.md): the server opens a session for it (POST /api/games/launch) and gives the address
 * this screen shows in a web view (components/api-game-view). Bets and wins go between the provider and the server
 * (the wallet calls); this phone only reads the balance again when the game is closed. A room I'm in keeps going
 * behind it (mic and seat included). The server's refusal (closed, locked, under 18) is shown as it says it.
 */
export default function GameScreen() {
  const { colors } = useTheme();
  const styles = useStyles();
  const { id } = useLocalSearchParams<{ id?: string }>();
  const games = useApiGames();
  const game = games.games.find((g) => g.id === id) ?? null;
  // The demo (no server) has no API games.
  const offline = !id || !liveMode() ? 'Oyunlar yalnız canlı sürümde açılır.' : null;
  const [url, setUrl] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(!offline);
  const opened = useRef(false);

  // A fresh session each time: on open, and again from "Tekrar dene" (`attempt`). State changes only once the
  // server answered; a screen left meanwhile ignores the answer.
  const [attempt, setAttempt] = useState(0);
  useEffect(() => {
    if (!id || offline) return;
    let alive = true;
    launchApiGame(id)
      .then((r) => {
        if (!alive) return;
        opened.current = true;
        setUrl(r.url);
        setError(null);
      })
      .catch((e) => alive && setError(message(e)))
      .finally(() => alive && setBusy(false));
    return () => {
      alive = false;
    };
  }, [id, offline, attempt]);
  const retry = () => {
    setBusy(true);
    setError(null);
    setAttempt((n) => n + 1);
  };
  // Leaving the game: the balance as the server has it after the provider's bets and wins.
  useEffect(
    () => () => {
      if (opened.current) void refreshWallet().catch(() => {});
    },
    [],
  );
  const fail = useCallback((why: string) => {
    setUrl(null);
    setError(why);
  }, []);
  const close = () => goBack('/oyunlar');

  if (url)
    return (
      <SafeAreaView style={styles.full} edges={['top', 'bottom']}>
        <View style={styles.bar}>
          <Pressable onPress={close} hitSlop={10} accessibilityRole="button" accessibilityLabel="Oyunu kapat" style={styles.close}>
            <Ionicons name="close" size={24} color="#fff" />
          </Pressable>
          <Text style={styles.barTitle} numberOfLines={1}>
            {game?.name ?? 'Oyun'}
          </Text>
          <View style={styles.close} />
        </View>
        <View style={{ flex: 1 }}>
          <ApiGameView url={url} onFail={fail} onExit={close} />
        </View>
      </SafeAreaView>
    );

  return (
    <SafeAreaView style={styles.safe}>
      <Header title={game?.name ?? 'Oyun'} />
      <View style={{ padding: 16 }}>
        {busy ? (
          <ActivityIndicator color={colors.textDim} />
        ) : (
          <Card style={{ gap: 10, alignItems: 'center' }}>
            <Ionicons name="game-controller-outline" size={30} color={colors.textDim} />
            <Text style={styles.body}>{offline ?? error ?? 'Oyun açılıyor…'}</Text>
            {(error || offline) && (
              <View style={{ flexDirection: 'row', gap: 10 }}>
                {!offline && <Button title="Tekrar dene" small variant="tonal" onPress={retry} />}
                <Button title="Geri" small variant="ghost" onPress={() => goBack('/oyunlar')} />
              </View>
            )}
          </Card>
        )}
      </View>
    </SafeAreaView>
  );
}

const useStyles = makeStyles(({ colors }) => ({
  safe: { flex: 1, backgroundColor: colors.bg },
  full: { flex: 1, backgroundColor: '#000' },
  bar: { height: 44, flexDirection: 'row', alignItems: 'center', paddingHorizontal: 8, backgroundColor: '#000', borderBottomWidth: StyleSheet.hairlineWidth, borderBottomColor: 'rgba(255,255,255,0.15)' },
  barTitle: { flex: 1, color: '#fff', fontSize: 15, fontWeight: '700', textAlign: 'center' },
  close: { width: 40, height: 40, alignItems: 'center', justifyContent: 'center' },
  body: { color: colors.text, fontSize: 14, lineHeight: 20, textAlign: 'center' },
}));
