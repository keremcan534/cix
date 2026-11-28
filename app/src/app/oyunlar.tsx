import Ionicons from '@expo/vector-icons/Ionicons';
import { router } from 'expo-router';
import { useCallback, useState } from 'react';
import { ActivityIndicator, Image, Pressable, RefreshControl, ScrollView, View } from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';

import { Text } from '@/components/text';
import { Card, Header } from '@/components/ui';
import type { ApiGame } from '@/lib/api-games-core';
import { liveMode } from '@/lib/live';
import { useApiGames } from '@/lib/live/api-games';
import { useApp } from '@/store';
import { makeStyles, useTheme } from '@/theme';

const fmt = (n: number) => n.toLocaleString('tr-TR');

/**
 * Oyunlar (docs/API_OYUNLARI.md): the games providers play by API, as the server lists them (lib/live/api-games). The
 * app's own games (Oyun Salonu, Rüzgâr Gülü, the room tables, Şanslı hediye) left the app in Kasım 2026; this screen
 * keeps their old address (/oyunlar) for notices and links. A game opens on its own screen (app/oyun). The demo and a
 * server with no game show a calm "nothing here yet".
 */
export default function GamesScreen() {
  const { colors } = useTheme();
  const styles = useStyles();
  const { gameCoins } = useApp();
  const games = useApiGames();
  const [pulling, setPulling] = useState(false);
  const pull = useCallback(async () => {
    setPulling(true);
    await games.refresh(true);
    setPulling(false);
  }, [games]);
  const live = liveMode();
  const chance = games.games.some((g) => g.chance && g.money);

  return (
    <SafeAreaView style={styles.safe}>
      <Header title="Oyunlar" />
      <ScrollView contentContainerStyle={styles.body} refreshControl={live ? <RefreshControl refreshing={pulling} onRefresh={() => void pull()} /> : undefined}>
        {games.games.length === 0 ? (
          <Card style={styles.empty}>
            <Ionicons name="game-controller-outline" size={30} color={colors.textDim} />
            <Text style={styles.title}>Şu an oyun yok</Text>
            <Text style={styles.dim}>Yeni oyunlar eklendiğinde burada görünecek.</Text>
          </Card>
        ) : (
          <>
            {(games.gameCoins ?? gameCoins) > 0 && (
              <Text style={styles.dim}>
                Oyun bakiyen: {fmt(games.gameCoins ?? gameCoins)} · yalnız oyunlarda kullanılır, hediye edilemez ve paraya çevrilemez.
              </Text>
            )}
            <View style={styles.grid}>
              {games.games.map((g) => (
                <GameTile key={g.id} game={g} />
              ))}
            </View>
            {chance && <Text style={styles.small}>Jetonla oynanan oyunlar 18 yaş ve üzeri içindir. Kazançlar oyun bakiyesine yazılır.</Text>}
          </>
        )}
        {pulling && <ActivityIndicator color={colors.textDim} />}
      </ScrollView>
    </SafeAreaView>
  );
}

function GameTile({ game: g }: { game: ApiGame }) {
  const { colors } = useTheme();
  const styles = useStyles();
  return (
    <Pressable
      style={styles.tile}
      onPress={() => router.push({ pathname: '/oyun', params: { id: g.id } })}
      accessibilityRole="button"
      accessibilityLabel={g.locked ? `${g.name}, Cömertlik Lv.${g.needLevel} ile açılır` : g.name}
    >
      <View style={styles.icon}>
        {g.icon ? <Image source={{ uri: g.icon }} style={styles.iconImg} resizeMethod="resize" /> : <Ionicons name="game-controller" size={34} color={colors.textDim} />}
        {g.locked && (
          <View style={styles.lock}>
            <Ionicons name="lock-closed" size={14} color="#fff" />
          </View>
        )}
      </View>
      <Text style={styles.name} numberOfLines={2}>
        {g.name}
      </Text>
      {!!g.category && (
        <Text style={styles.cat} numberOfLines={1}>
          {g.category}
        </Text>
      )}
    </Pressable>
  );
}

const useStyles = makeStyles(({ colors }) => ({
  safe: { flex: 1, backgroundColor: colors.bg },
  body: { padding: 16, gap: 12 },
  empty: { alignItems: 'center', gap: 6, paddingVertical: 28 },
  title: { color: colors.text, fontSize: 16, fontWeight: '700' },
  dim: { color: colors.textDim, fontSize: 13, lineHeight: 19 },
  small: { color: colors.textDim, fontSize: 12, lineHeight: 17, textAlign: 'center', paddingHorizontal: 8 },
  grid: { flexDirection: 'row', flexWrap: 'wrap', gap: 12 },
  tile: { width: '30%', flexGrow: 1, maxWidth: '32%', alignItems: 'center', gap: 4, backgroundColor: colors.card, borderRadius: 16, paddingVertical: 12, paddingHorizontal: 6 },
  icon: { width: 64, height: 64, borderRadius: 16, backgroundColor: colors.cardAlt, alignItems: 'center', justifyContent: 'center', overflow: 'hidden' },
  iconImg: { width: 64, height: 64 },
  lock: { position: 'absolute', right: 4, bottom: 4, width: 22, height: 22, borderRadius: 11, backgroundColor: 'rgba(0,0,0,0.6)', alignItems: 'center', justifyContent: 'center' },
  name: { color: colors.text, fontSize: 13, fontWeight: '700', textAlign: 'center' },
  cat: { color: colors.textDim, fontSize: 11 },
}));
