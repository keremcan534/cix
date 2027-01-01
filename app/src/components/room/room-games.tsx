// The room's Oyunlar (owners, 12 Dec 2026: bottom-left ⋯ menu, half screen): the games over the lower half of the
// room, the room going on above them (its voice, its chat). A game opens in the same half; ✕ goes back to the games,
// then closes; a tap on the room above closes the games, a game being played too. The game's top-up opens Jeton yükle; back in the room, the game opens again with a fresh session
// (the balance as the server has it). Only while the server has the games on (lib/live/api-games). `only`: opened from
// the rooms' game icon (room-shortcuts), that game alone, with no list behind it.
import Ionicons from '@expo/vector-icons/Ionicons';
import { router } from '@/lib/router';
import { useCallback, useEffect, useState } from 'react';
import { ActivityIndicator, Pressable, ScrollView, StyleSheet, useWindowDimensions, View } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';

import { ApiGameView } from '@/components/api-game-view';
import { GameGrid, GamesPurse, useGameSession } from '@/components/api-games';
import { KeyboardAvoid } from '@/components/keyboard-avoid';
import { Text } from '@/components/text';
import type { RoomGame } from '@/lib/api-games-core';
import { refreshWallet } from '@/lib/live';
import { useApiGames } from '@/lib/live/api-games';
import { tonedSheet } from '@/theme';

export function RoomGames({ visible, only, onClose }: { visible: boolean; only: RoomGame | null; onClose: () => void }) {
  const { height } = useWindowDimensions();
  const { bottom } = useSafeAreaInsets();
  const games = useApiGames();
  const [picked, setPlaying] = useState<string | null>(null);
  const playing = only?.id ?? picked;
  const s = useGameSession(visible ? playing : null);
  const game = only ?? games.games.find((g) => g.id === playing) ?? null;
  useEffect(() => {
    if (visible) void games.refresh();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [visible]);
  const back = useCallback(() => {
    if (playing) void refreshWallet().catch(() => {});
    setPlaying(null);
    if (only) onClose();
  }, [playing, only, onClose]);
  // Another game opened since, on a screen over this room: back to the games.
  useEffect(() => {
    if (!s.taken) return;
    const t = setTimeout(back, 0);
    return () => clearTimeout(t);
  }, [s.taken, back]);
  const topUp = useCallback(() => router.push('/cuzdan'), []);
  // A tap on the room above closes the games, a game being played too (owners, 14 Dec 2026).
  const closeAll = useCallback(() => {
    back();
    onClose();
  }, [back, onClose]);
  if (!visible) return null;
  return (
    // Over the keyboard: a game may have a field of its own to write in.
    <KeyboardAvoid style={[StyleSheet.absoluteFill, styles.layer]} pointerEvents="box-none">
      <Pressable style={styles.scrim} onPress={closeAll} accessibilityLabel="Oyunları kapat" />
      <View style={[styles.sheet, { height: Math.round(height * 0.6) + bottom, paddingBottom: bottom }]}>
        <View style={styles.head}>
          <Text style={styles.title} numberOfLines={1}>
            {game?.name ?? 'Oyunlar'}
          </Text>
          <Pressable onPress={playing ? back : onClose} hitSlop={10} accessibilityRole="button" accessibilityLabel={playing ? 'Oyunu kapat' : 'Kapat'}>
            <Ionicons name="close" size={22} color="#fff" />
          </Pressable>
        </View>
        {playing ? (
          <View style={{ flex: 1 }}>
            {s.url ? (
              <ApiGameView url={s.url} onFail={s.fail} onExit={back} onRecharge={topUp} />
            ) : s.busy ? (
              <ActivityIndicator style={{ marginTop: 30 }} color="#fff" />
            ) : (
              <View style={styles.why}>
                <Text style={styles.whyText}>{s.error ?? 'Oyun açılıyor…'}</Text>
                {s.error && (
                  <Pressable onPress={s.retry} style={styles.retry} accessibilityRole="button">
                    <Text style={styles.retryText}>Tekrar dene</Text>
                  </Pressable>
                )}
              </View>
            )}
          </View>
        ) : (
          <ScrollView contentContainerStyle={{ gap: 12, padding: 14 }}>
            <GamesPurse onTopUp={topUp} dark />
            <GameGrid games={games.games} onOpen={(g) => setPlaying(g.id)} dark />
          </ScrollView>
        )}
      </View>
    </KeyboardAvoid>
  );
}

const styles = tonedSheet({
  // Nothing plays over a game (owners, 22 Dec 2026): over the room's effects (gifts, entries, the rocket, Hareketli: 20 at
  // most; the win strips on the left and the repeat wheel go `under` while the games are open), under the music bar (30) and a
  // question to answer (35, 40).
  layer: { zIndex: 25 },
  scrim: { flex: 1, backgroundColor: 'rgba(0,0,0,0.25)' },
  sheet: { flexShrink: 1, backgroundColor: '#14101f', borderTopLeftRadius: 18, borderTopRightRadius: 18, overflow: 'hidden' },
  head: { height: 44, flexDirection: 'row', alignItems: 'center', paddingHorizontal: 14, borderBottomWidth: StyleSheet.hairlineWidth, borderBottomColor: 'rgba(255,255,255,0.15)' },
  title: { flex: 1, color: '#fff', fontSize: 15, fontWeight: '800' },
  why: { alignItems: 'center', gap: 10, padding: 20 },
  whyText: { color: '#ddd', fontSize: 14, lineHeight: 20, textAlign: 'center' },
  retry: { borderRadius: 999, borderWidth: 1, borderColor: 'rgba(255,255,255,0.4)', paddingHorizontal: 14, paddingVertical: 6 },
  retryText: { color: '#fff', fontSize: 13, fontWeight: '700' },
});
