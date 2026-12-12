import { router } from 'expo-router';
import { useCallback, useState } from 'react';
import { RefreshControl, ScrollView, View } from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';

import { GameGrid, GamesPurse } from '@/components/api-games';
import { Text } from '@/components/text';
import { Header } from '@/components/ui';
import { useApiGames, useGamesOn } from '@/lib/live/api-games';
import { makeStyles } from '@/theme';

/**
 * Profil › Oyun merkezi (owners, 12 Dec 2026): the games, each opening full screen (app/oyun). Only while the server
 * has the games on (Canlı ayarlar › Oyunlar); off, this address says so and nothing else (an old link lands here).
 */
export default function GameCenterScreen() {
  const styles = useStyles();
  const on = useGamesOn();
  const games = useApiGames();
  const [pulling, setPulling] = useState(false);
  const pull = useCallback(async () => {
    setPulling(true);
    await games.refresh(true);
    setPulling(false);
  }, [games]);
  return (
    <SafeAreaView style={styles.safe}>
      <Header title="Oyun merkezi" />
      <ScrollView contentContainerStyle={styles.body} refreshControl={on ? <RefreshControl refreshing={pulling} onRefresh={() => void pull()} /> : undefined}>
        {on ? (
          <>
            <GamesPurse onTopUp={() => router.push('/cuzdan')} />
            <GameGrid games={games.games} onOpen={(g) => router.push({ pathname: '/oyun', params: { id: g.id } })} />
          </>
        ) : (
          <View style={{ paddingVertical: 28 }}>
            <Text style={styles.dim}>Oyunlar şu an kapalı.</Text>
          </View>
        )}
      </ScrollView>
    </SafeAreaView>
  );
}

const useStyles = makeStyles(({ colors }) => ({
  safe: { flex: 1, backgroundColor: colors.bg },
  body: { padding: 16, gap: 14 },
  dim: { color: colors.textDim, fontSize: 14, textAlign: 'center' },
}));
