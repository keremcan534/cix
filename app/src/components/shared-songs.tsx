// "Paylaş › Similar Club" on iPhone: a song shared from WhatsApp, Dosyalar or Safari goes into Kütüphanem at once, wherever
// the person is in the app, and a room they are in goes on (lib/shared-song-core has the why). Mounted while signed in,
// live mode only. The checks and the limits are those of a file picked in Kütüphanem (room-music songOfFile);
// the answer is the phone's own alert, which also comes over an open sheet of the room.
import * as FileSystem from 'expo-file-system/legacy';
import { useEffect, useState } from 'react';
import { ActivityIndicator, View } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';

import { songOfFile } from '@/components/room/room-music';
import { Text } from '@/components/text';
import { showAlert } from '@/lib/alert';
import { message, myServerId } from '@/lib/live';
import { trackName } from '@/lib/live/music';
import { SONGS_MAX, songStore, withAdded } from '@/lib/live/my-songs';
import { planImport, runImport } from '@/lib/live/music-import';
import { libraryAdded, onSharedSongs, songDone, takeSharedSongs } from '@/lib/shared-song';
import { isInboxCopy, sharedReport, type SharedSong } from '@/lib/shared-song-core';
import { makeStyles, radius, space, useTheme } from '@/theme';

type Progress = { done: number; total: number };

async function addSongs(songs: SharedSong[], progress: (p: Progress) => void) {
  progress({ done: 0, total: songs.length });
  try {
    const store = songStore(myServerId() ?? '');
    await store.load();
    const lib = store.get().library;
    const plan = planImport(
      songs.map((f) => ({ ...trackName(f.name), filename: f.name, file: f })),
      lib,
      SONGS_MAX - lib.length,
    );
    const added: string[] = [];
    const r = await runImport(
      plan.queue,
      async ({ file }) => {
        const song = await songOfFile(file);
        await store.change((s) => withAdded(s, [song]));
        added.push(file.name);
        libraryAdded(song);
      },
      (x) => x.filename,
      (done, total) => progress({ done, total }),
    );
    const { title, text } = sharedReport(added, [...r.failed, ...plan.skipped]);
    showAlert(title, text);
  } catch (e) {
    showAlert('Şarkı eklenmedi', message(e));
  } finally {
    for (const f of songs) {
      if (isInboxCopy(f.uri)) await FileSystem.deleteAsync(f.uri, { idempotent: true }).catch(() => {});
      songDone(f);
    }
  }
}

export function SharedSongs() {
  const s = useStyles();
  const t = useTheme();
  const insets = useSafeAreaInsets();
  const [now, setNow] = useState<Progress | null>(null);

  useEffect(() => {
    let alive = true;
    let busy = false;
    const run = async () => {
      if (busy) return;
      busy = true;
      // Songs that come in meanwhile are taken after these.
      for (let songs = takeSharedSongs(); songs.length; songs = alive ? takeSharedSongs() : []) await addSongs(songs, (p) => alive && setNow(p));
      busy = false;
      if (alive) setNow(null);
    };
    const off = onSharedSongs(() => void run());
    void run();
    return () => {
      alive = false;
      off();
    };
  }, []);

  if (!now) return null;
  return (
    <View pointerEvents="none" style={[s.wrap, { top: insets.top + space.sm }]} accessibilityLiveRegion="polite">
      <View style={s.pill}>
        <ActivityIndicator size="small" color={t.semantic.actionText} />
        <Text style={s.text} numberOfLines={1}>
          {now.total > 1 ? `Şarkılar kütüphanene ekleniyor ${now.done}/${now.total}` : 'Şarkı kütüphanene ekleniyor'}
        </Text>
      </View>
    </View>
  );
}

const useStyles = makeStyles(({ colors }) => ({
  wrap: { position: 'absolute', left: space.lg, right: space.lg, alignItems: 'center', zIndex: 70 },
  pill: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: space.sm,
    paddingHorizontal: space.lg,
    paddingVertical: 10,
    borderRadius: radius.pill,
    backgroundColor: colors.cardAlt,
    borderWidth: 1,
    borderColor: colors.border,
  },
  text: { flexShrink: 1, color: colors.text, fontSize: 14, fontWeight: '700' },
}));
