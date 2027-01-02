import Ionicons from '@expo/vector-icons/Ionicons';
import { useFocusEffect, useLocalSearchParams } from 'expo-router';
import { router } from '@/lib/router';
import { useCallback, useEffect, useRef } from 'react';
import { ActivityIndicator, Pressable, StyleSheet, View } from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';

import { ApiGameView, type ApiGameViewHandle } from '@/components/api-game-view';
import { useGameSession } from '@/components/api-games';
import { Text } from '@/components/text';
import { Button, Card, Header } from '@/components/ui';
import { refreshWallet } from '@/lib/live';
import { useApiGames, useGamesOn } from '@/lib/live/api-games';
import { goBack } from '@/lib/nav';
import { makeStyles, useTheme } from '@/theme';

/**
 * One game full screen (Profil › Oyun merkezi): a fresh session from the server, the game in a web view
 * (components/api-game-view). The game's own top-up button opens Jeton yükle; coming back, the game hears it
 * (recharge_end) and the balance is read again. Spending and wins go between the provider and the server.
 */
export default function GameScreen() {
  const { colors } = useTheme();
  const styles = useStyles();
  const { id } = useLocalSearchParams<{ id?: string }>();
  const on = useGamesOn();
  const games = useApiGames();
  const game = games.games.find((g) => g.id === id) ?? null;
  const s = useGameSession(on && id ? id : null);
  const view = useRef<ApiGameViewHandle>(null);
  const toppingUp = useRef(false);
  const close = useCallback(() => goBack('/oyunlar'), []);
  const topUp = useCallback(() => {
    toppingUp.current = true;
    router.push('/cuzdan');
  }, []);
  // Back from Jeton yükle: tell the game.
  useFocusEffect(
    useCallback(() => {
      if (!toppingUp.current) return;
      toppingUp.current = false;
      view.current?.rechargeEnd();
    }, []),
  );
  // Another game opened since, from the room over this one: this screen goes as soon as it is the one in front.
  useFocusEffect(
    useCallback(() => {
      if (s.taken) close();
    }, [s.taken, close]),
  );
  // Leaving the game: the balance as the server has it after the provider's calls.
  useEffect(() => () => void refreshWallet().catch(() => {}), []);

  if (s.url)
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
          <ApiGameView ref={view} url={s.url} onFail={s.fail} onExit={close} onRecharge={topUp} />
        </View>
      </SafeAreaView>
    );

  return (
    <SafeAreaView style={styles.safe}>
      <Header title={game?.name ?? 'Oyun'} />
      <View style={{ padding: 16 }}>
        {s.busy ? (
          <ActivityIndicator color={colors.textDim} />
        ) : (
          <Card style={{ gap: 10, alignItems: 'center' }}>
            <Ionicons name="game-controller-outline" size={30} color={colors.textDim} />
            <Text style={styles.body}>{!on ? 'Oyunlar şu an kapalı.' : (s.error ?? 'Oyun açılıyor…')}</Text>
            {(s.error || !on) && (
              <View style={{ flexDirection: 'row', gap: 10 }}>
                {on && <Button title="Tekrar dene" small variant="tonal" onPress={s.retry} />}
                <Button title="Geri" small variant="ghost" onPress={close} />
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
