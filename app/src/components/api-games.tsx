// API oyunları's shared parts (lib/live/api-games): the games as tiles (Profil › Oyun merkezi full screen, the room's
// half sheet), my coins with Jeton yükle beside them (the same coins as gifts: owners, 12 Dec 2026), and one game's
// session (a fresh one from the server each time it opens; the server's refusal, a level or off, shown as it says it).
import Ionicons from '@expo/vector-icons/Ionicons';
import { useCallback, useEffect, useState } from 'react';
import { Image, Pressable, View } from 'react-native';

import { Text } from '@/components/text';
import type { ApiGame } from '@/lib/api-games-core';
import { message } from '@/lib/live';
import { launchApiGame } from '@/lib/live/api-games';
import { openGame } from '@/lib/open-game';
import { useApp } from '@/store';
import { makeStyles, useTheme } from '@/theme';

const fmt = (n: number) => n.toLocaleString('tr-TR');

/** My coins and the way to top up, above the games. */
export function GamesPurse({ onTopUp, dark }: { onTopUp: () => void; dark?: boolean }) {
  const { coins } = useApp();
  const styles = useStyles();
  return (
    <View style={styles.purse}>
      <Text style={[styles.coins, dark && { color: '#fff' }]}>🪙 {fmt(coins)}</Text>
      <Pressable style={styles.topUp} onPress={onTopUp} accessibilityRole="button" accessibilityLabel="Jeton yükle">
        <Text style={styles.topUpText}>Jeton yükle</Text>
      </Pressable>
    </View>
  );
}

/** The games, three to a row; a locked one says the level in its label (opening it, the server says why). */
export function GameGrid({ games, onOpen, dark }: { games: ApiGame[]; onOpen: (g: ApiGame) => void; dark?: boolean }) {
  const { colors } = useTheme();
  const styles = useStyles();
  if (!games.length)
    return (
      <View style={styles.empty}>
        <Ionicons name="game-controller-outline" size={30} color={dark ? '#bbb' : colors.textDim} />
        <Text style={[styles.dim, dark && { color: '#bbb' }]}>Şu an oyun yok.</Text>
      </View>
    );
  return (
    <View style={styles.grid}>
      {games.map((g) => (
        <Pressable
          key={g.id}
          style={[styles.tile, dark && { backgroundColor: 'rgba(255,255,255,0.08)' }]}
          onPress={() => onOpen(g)}
          accessibilityRole="button"
          accessibilityLabel={g.locked ? `${g.name}, Cömertlik Lv.${g.needLevel} ile açılır` : g.name}
        >
          <View style={styles.icon}>
            {g.icon ? <Image source={{ uri: g.icon }} style={styles.iconImg} resizeMethod="resize" /> : <Ionicons name="game-controller" size={30} color={colors.textDim} />}
            {g.locked && (
              <View style={styles.lock}>
                <Ionicons name="lock-closed" size={13} color="#fff" />
              </View>
            )}
          </View>
          <Text style={[styles.name, dark && { color: '#fff' }]} numberOfLines={2}>
            {g.name}
          </Text>
        </Pressable>
      ))}
    </View>
  );
}

/** One game's session: asks the server when `id` is set (and again from retry); the address, or why not. An answer
 *  belongs to the open it was asked for (`key`): one for a game since left, or before a retry, is not shown. `taken`:
 *  another game has opened on this phone since (lib/open-game); this one is gone and its place closes. */
export function useGameSession(id: string | null) {
  const [attempt, setAttempt] = useState(0);
  const [got, setGot] = useState<{ key: string; url: string | null; error: string | null } | null>(null);
  const [takenKey, setTakenKey] = useState<string | null>(null);
  const key = id ? `${id}#${attempt}` : null;
  useEffect(() => {
    if (!id || !key) return;
    let alive = true;
    let leave: (() => void) | null = null;
    launchApiGame(id)
      .then((r) => {
        if (!alive) return;
        // Only now: a game the server refuses closes nothing.
        leave = openGame(() => {
          setGot(null);
          setTakenKey(key);
        });
        setGot({ key, url: r.url, error: null });
      })
      .catch((e) => alive && setGot({ key, url: null, error: message(e) }));
    return () => {
      alive = false;
      leave?.();
      setTakenKey(null);
      // Left: opened again it waits for its new session, not a moment on the old one.
      setGot((g) => (g?.key === key ? null : g));
    };
  }, [id, key]);
  const mine = got && got.key === key ? got : null;
  const retry = useCallback(() => setAttempt((n) => n + 1), []);
  const fail = useCallback((why: string) => setGot((g) => (g ? { ...g, url: null, error: why } : g)), []);
  return { url: mine?.url ?? null, error: mine?.error ?? null, busy: !!key && !mine, taken: !!key && takenKey === key, retry, fail };
}

const useStyles = makeStyles(({ colors }) => ({
  purse: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', gap: 10 },
  coins: { color: colors.text, fontSize: 16, fontWeight: '800' },
  topUp: { backgroundColor: '#F5B300', borderRadius: 999, paddingHorizontal: 14, paddingVertical: 7 },
  topUpText: { color: '#1b1200', fontSize: 13, fontWeight: '800' },
  empty: { alignItems: 'center', gap: 6, paddingVertical: 28 },
  dim: { color: colors.textDim, fontSize: 13 },
  grid: { flexDirection: 'row', flexWrap: 'wrap', gap: 10 },
  tile: { width: '31%', alignItems: 'center', gap: 4, backgroundColor: colors.card, borderRadius: 14, paddingVertical: 10, paddingHorizontal: 4 },
  icon: { width: 60, height: 60, borderRadius: 14, backgroundColor: colors.cardAlt, alignItems: 'center', justifyContent: 'center', overflow: 'hidden' },
  iconImg: { width: 60, height: 60 },
  lock: { position: 'absolute', right: 3, bottom: 3, width: 20, height: 20, borderRadius: 10, backgroundColor: 'rgba(0,0,0,0.6)', alignItems: 'center', justifyContent: 'center' },
  name: { color: colors.text, fontSize: 12, fontWeight: '700', textAlign: 'center' },
}));
