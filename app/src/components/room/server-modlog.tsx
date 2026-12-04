// A server room's Moderasyon geçmişi as the server keeps it (lib/room-modlog, GET /api/room/modlog): every staff
// member's actions, not only this phone's, newest first, 50 at a time with "Daha fazla". Shown in the Moderasyon sheet
// and the owner's Oda günlüğü while they are open.
import { useCallback, useEffect, useRef, useState } from 'react';
import { ActivityIndicator, Pressable, StyleSheet, View } from 'react-native';

import { Text } from '@/components/text';
import { roomModlog } from '@/lib/api';
import { addModlogPage, modlogLine, parseModlogPage, type ModlogRow } from '@/lib/room-modlog';
import { colors } from '@/theme';

type State = {
  rows: ModlogRow[];
  next: string | null;
  loading: boolean;
  failed: boolean;
  /** When the last page came (each row's time reads against it: "14:05" today, else with its date). */
  now: number;
};
const START: State = { rows: [], next: null, loading: true, failed: false, now: 0 };

/** The room's log, read once when the list opens (it is mounted with its sheet), then a page at a time. */
function useServerModlog(roomId: string) {
  const [s, setS] = useState<State>(START);
  // Each first page starts a new read: an older answer still on its way is dropped.
  const read = useRef(0);
  const fetchPage = useCallback(
    (before: string | null, mine: number) => {
      roomModlog(roomId, before).then(
        (raw) => {
          if (mine !== read.current) return;
          const page = parseModlogPage(raw);
          setS((was) => ({ rows: before ? addModlogPage(was.rows, page.rows) : page.rows, next: page.next, loading: false, failed: false, now: Date.now() }));
        },
        () => mine === read.current && setS((was) => ({ ...was, loading: false, failed: true })),
      );
    },
    [roomId],
  );
  useEffect(() => {
    fetchPage(null, ++read.current);
  }, [fetchPage]);
  /** A tap: the next page, or the first again. */
  const load = (before: string | null) => {
    setS((was) => (before ? { ...was, loading: true, failed: false } : START));
    fetchPage(before, before ? read.current : ++read.current);
  };
  return {
    ...s,
    more: () => {
      if (s.next && !s.loading) load(s.next);
    },
    retry: () => load(s.rows.length ? s.next : null),
  };
}

/** Mount it with its sheet (it reads the log when it mounts); keyed by the room. */
export function ServerModLog({ roomId }: { roomId: string }) {
  const log = useServerModlog(roomId);
  const now = log.now;
  return (
    <View style={{ gap: 4 }}>
      {log.rows.length === 0 && !log.loading && !log.failed && <Text style={styles.dim}>Bu odada henüz moderasyon kaydı yok.</Text>}
      {log.rows.map((r) => (
        <Text key={r.id} style={styles.dim}>
          {modlogLine(r, now)}
        </Text>
      ))}
      {log.loading && <ActivityIndicator color={colors.textDim} style={{ marginVertical: 6 }} />}
      {log.failed && (
        <Pressable onPress={log.retry} hitSlop={8} accessibilityRole="button" accessibilityLabel="Kayıtları yeniden yükle">
          <Text style={styles.link}>Kayıtlar yüklenemedi. Tekrar dene</Text>
        </Pressable>
      )}
      {!log.loading && !log.failed && log.next && (
        <Pressable onPress={log.more} hitSlop={8} accessibilityRole="button" accessibilityLabel="Daha fazla kayıt göster">
          <Text style={styles.link}>Daha fazla</Text>
        </Pressable>
      )}
    </View>
  );
}

const styles = StyleSheet.create({
  dim: { color: colors.textDim, fontSize: 13, lineHeight: 18 },
  link: { color: colors.primary, fontWeight: '700', paddingVertical: 6 },
});
