// "Telefondaki müzikler": every song on an Android phone in one list, opened from Kütüphanem's "Telefondan ekle"
// (components/room/room-music). Search, tick one or many ("Tümünü seç"), and "Ekle" puts them all in Kütüphanem one
// after another ("3/12 yükleniyor"); a song that fails doesn't stop the rest, and songs already in the library or over
// the server's limits are shown and left out. The phone's file picker stays as "Dosyalardan seç". Asks for the
// "Müzik ve ses" permission first, saying why; refused, the picker is still there. Only adds files to the library:
// nothing here plays or touches the room's sound.
import Ionicons from '@expo/vector-icons/Ionicons';
import { useEffect, useMemo, useState } from 'react';
import { ActivityIndicator, FlatList, Linking, Pressable, StyleSheet, View } from 'react-native';

import { Text, TextInput } from '@/components/text';
import { showAlert } from '@/lib/alert';
import { loadDeviceSongs, songAccess, type SongAccess } from '@/lib/device-songs';
import { message } from '@/lib/live';
import { mmss, type LibraryTrack } from '@/lib/live/music';
import { filterSongs, importReport, libraryIndex, planImport, runImport, songProblem, type DeviceSong } from '@/lib/live/music-import';
import { makeStyles, radius, space, useTheme } from '@/theme';

type Props = {
  lib: LibraryTrack[];
  /** Places left in the library. */
  left: number;
  /** One song into my library (copied, checked, uploaded): the track saved, or throws with the reason. */
  importOne: (song: DeviceSong) => Promise<LibraryTrack>;
  /** Back to Kütüphanem; `added` are the tracks this view put there (Kütüphanem ticks them, ready for the list). */
  onBack: (added: LibraryTrack[]) => void;
  /** The phone's file picker (the old way). */
  onFiles: () => void;
};

const songName = (s: DeviceSong) => (s.artist ? `${s.artist} - ${s.title}` : s.title);

export function DeviceSongs({ lib, left, importOne, onBack, onFiles }: Props) {
  const s = useStyles();
  const t = useTheme();
  const [access, setAccess] = useState<SongAccess | null>(null);
  const [songs, setSongs] = useState<DeviceSong[] | null>(null);
  const [query, setQuery] = useState('');
  // Ticked ids in the order they were tapped: that is the order they are uploaded.
  const [picked, setPicked] = useState<string[]>([]);
  const [upload, setUpload] = useState<{ done: number; total: number } | null>(null);
  const [added, setAdded] = useState<LibraryTrack[]>([]);

  // The phone's own permission window (when it may still ask), then the songs; a refusal shows why below.
  const read = (live: () => boolean) =>
    songAccess(true)
      .then(async (a) => {
        if (!live()) return;
        setAccess(a);
        if (!a.granted) return;
        const list = await loadDeviceSongs();
        if (live()) setSongs(list);
      })
      .catch((e) => {
        if (!live()) return;
        setSongs([]);
        showAlert('Şarkılar okunamadı', message(e));
      });

  useEffect(() => {
    // Asks right away ("Telefondan ekle" was the tap that wanted the list).
    let on = true;
    void read(() => on);
    return () => {
      on = false;
    };
  }, []);

  const have = useMemo(() => [...lib, ...added], [lib, added]);
  // A song in the library or one the server would refuse can't be ticked; it says why on its row.
  // Worked out once for the list, not again for every row at each letter of the search.
  const whys = useMemo(() => {
    const inIt = libraryIndex(have);
    return new Map((songs ?? []).map((x) => [x.id, inIt(x) ? 'Kütüphanende' : songProblem(x)]));
  }, [songs, have]);
  const why = (x: DeviceSong) => whys.get(x.id) ?? null;
  const shown = useMemo(() => filterSongs(songs ?? [], query), [songs, query]);
  const open = useMemo(() => shown.filter((x) => !whys.get(x.id)), [shown, whys]);
  const ticked = useMemo(() => new Set(picked), [picked]);
  const all = open.length > 0 && open.every((x) => ticked.has(x.id));
  const toggle = (id: string) => setPicked((p) => (p.includes(id) ? p.filter((x) => x !== id) : [...p, id]));
  const pickAll = () =>
    setPicked((p) => {
      const ids = new Set(open.map((x) => x.id));
      const had = new Set(p);
      return all ? p.filter((x) => !ids.has(x)) : [...p, ...open.map((x) => x.id).filter((x) => !had.has(x))];
    });

  const add = async () => {
    if (upload || !picked.length) return;
    const byId = new Map((songs ?? []).map((x) => [x.id, x]));
    const chosen = picked.map((id) => byId.get(id)).filter((x): x is DeviceSong => !!x);
    const plan = planImport(chosen, have, left - added.length);
    if (!plan.queue.length) return showAlert('Eklenecek parça yok', importReport(plan.skipped));
    setUpload({ done: 0, total: plan.queue.length });
    const res = await runImport(plan.queue, importOne, songName, (done, total) => setUpload({ done, total }));
    setUpload(null);
    setAdded((a) => [...res.added, ...a]);
    setPicked([]);
    const left2 = [...res.failed, ...plan.skipped];
    if (left2.length) {
      showAlert(
        res.added.length ? `${res.added.length} parça eklendi, ${left2.length} parça eklenmedi` : 'Parçalar eklenmedi',
        importReport(left2),
        [{ text: 'Tamam', onPress: () => res.added.length && onBack([...res.added, ...added]) }],
      );
    } else onBack([...res.added, ...added]);
  };

  const denied = access && !access.granted;
  return (
    <>
      <View style={s.head}>
        <Pressable onPress={() => onBack(added)} disabled={!!upload} hitSlop={10} accessibilityRole="button" accessibilityLabel="Kütüphaneme dön">
          <Ionicons name="chevron-back" size={22} color={t.colors.text} />
        </Pressable>
        <Text style={s.title} accessibilityRole="header">
          Telefondaki müzikler{songs?.length ? <Text style={s.count}> {songs.length}</Text> : null}
        </Text>
      </View>

      {denied ? (
        <View style={s.ask}>
          <Ionicons name="musical-notes-outline" size={32} color={t.semantic.actionText} />
          <Text style={s.askTitle}>Şarkılarını tek listede gör</Text>
          <Text style={s.askText}>
            Telefonundaki şarkıları listeleyebilmemiz için “Müzik ve ses” iznine ihtiyacımız var. Yalnızca müzik dosyalarına bakılır; fotoğraf ve videolarına erişilmez. Bir şarkı, sen seçip eklemedikçe hiçbir yere gönderilmez.
          </Text>
          {access.canAskAgain ? (
            <Pressable style={s.askBtn} onPress={() => void read(() => true)} accessibilityRole="button">
              <Text style={s.askBtnText}>İzin ver</Text>
            </Pressable>
          ) : (
            <>
              <Text style={s.askText}>İzin kapalı. Telefonun ayarlarında Similar Club › İzinler › Müzik ve ses’i aç ya da şarkılarını “Dosyalardan seç” ile ekle.</Text>
              <Pressable style={s.askBtn} onPress={() => void Linking.openSettings()} accessibilityRole="button">
                <Text style={s.askBtnText}>Ayarları aç</Text>
              </Pressable>
            </>
          )}
        </View>
      ) : (
        <>
          <View style={s.search}>
            <Ionicons name="search" size={16} color={t.colors.textDim} />
            <TextInput
              style={s.searchInput}
              value={query}
              onChangeText={setQuery}
              placeholder="Parça ya da sanatçı ara"
              placeholderTextColor={t.colors.textDim}
              autoCorrect={false}
              returnKeyType="search"
              accessibilityLabel="Telefondaki müziklerde ara"
            />
            {!!query && (
              <Pressable onPress={() => setQuery('')} hitSlop={8} accessibilityLabel="Aramayı temizle" accessibilityRole="button">
                <Ionicons name="close-circle" size={18} color={t.colors.textDim} />
              </Pressable>
            )}
          </View>

          {open.length > 0 && (
            <Pressable style={s.pickAll} onPress={pickAll} disabled={!!upload} accessibilityRole="checkbox" accessibilityState={{ checked: all }} accessibilityLabel="Tümünü seç">
              <Ionicons name={all ? 'checkmark-circle' : 'ellipse-outline'} size={22} color={all ? t.semantic.actionText : t.colors.textDim} />
              <Text style={s.pickAllText}>Tümünü seç</Text>
              {picked.length > 0 && <Text style={s.rowSub}>{picked.length} seçili</Text>}
            </Pressable>
          )}

          <FlatList
            style={s.rows}
            data={shown}
            keyExtractor={(x) => x.id}
            initialNumToRender={20}
            windowSize={9}
            keyboardShouldPersistTaps="handled"
            contentContainerStyle={{ paddingBottom: space.sm }}
            showsVerticalScrollIndicator={false}
            ListEmptyComponent={
              songs === null ? (
                <ActivityIndicator color={t.semantic.actionText} style={{ marginVertical: space.lg }} />
              ) : (
                <View style={s.empty}>
                  <Ionicons name="musical-notes-outline" size={30} color={t.colors.textDim} />
                  <Text style={s.emptyTitle}>{query ? 'Bu aramada şarkı yok' : 'Telefonunda şarkı bulunamadı'}</Text>
                  {!query && <Text style={s.emptyText}>Şarkıların bir bulut klasöründe ya da uygulamanın içindeyse “Dosyalardan seç” ile ekleyebilirsin.</Text>}
                </View>
              )
            }
            renderItem={({ item: x }) => {
              const off = why(x);
              const on = ticked.has(x.id);
              return (
                <Pressable
                  style={({ pressed }) => [s.row, on && s.rowPicked, pressed && !off && s.rowPressed]}
                  onPress={() => !off && !upload && toggle(x.id)}
                  disabled={!!off}
                  accessibilityRole="checkbox"
                  accessibilityState={{ checked: on, disabled: !!off }}
                  accessibilityLabel={`${x.title}${x.artist ? `, ${x.artist}` : ''}${x.seconds ? `, ${mmss(x.seconds)}` : ''}`}
                >
                  <Ionicons name={off ? 'remove-circle-outline' : on ? 'checkmark-circle' : 'ellipse-outline'} size={22} color={on ? t.semantic.actionText : t.colors.textDim} style={off ? s.dim : undefined} />
                  <View style={[{ flex: 1 }, off ? s.dim : undefined]}>
                    <Text style={s.rowTitle} numberOfLines={1}>
                      {x.title}
                    </Text>
                    <Text style={s.rowSub} numberOfLines={1}>
                      {[x.seconds ? mmss(x.seconds) : '', x.artist].filter(Boolean).join(' · ')}
                    </Text>
                  </View>
                  {!!off && <Text style={s.tag}>{off}</Text>}
                </Pressable>
              );
            }}
            ListFooterComponent={songs?.length ? <Text style={s.note}>Yalnızca çalma hakkın olan müzikleri ekle. Parça başına en fazla 20 MB ve 20 dakika.</Text> : undefined}
          />
        </>
      )}

      <View style={s.bar}>
        <Pressable style={[s.secondary, !!upload && s.off]} onPress={onFiles} disabled={!!upload} accessibilityRole="button">
          <Ionicons name="folder-open-outline" size={18} color={t.semantic.actionText} />
          <Text style={s.secondaryText} numberOfLines={1} adjustsFontSizeToFit minimumFontScale={0.75}>
            Dosyalardan seç
          </Text>
        </Pressable>
        <Pressable style={[s.primary, (!picked.length || !!upload) && !upload && s.primaryOff]} onPress={add} disabled={!picked.length || !!upload} accessibilityRole="button">
          {upload ? (
            <View style={s.progress}>
              <ActivityIndicator size="small" color={t.semantic.actionInk} />
              <Text style={s.primaryText} numberOfLines={1}>
                {upload.done}/{upload.total} yükleniyor
              </Text>
            </View>
          ) : (
            <Text style={[s.primaryText, !picked.length && s.primaryTextOff]} numberOfLines={1} adjustsFontSizeToFit minimumFontScale={0.75}>
              Ekle{picked.length ? ` (${picked.length})` : ''}
            </Text>
          )}
        </Pressable>
      </View>
    </>
  );
}

const useStyles = makeStyles(({ colors, semantic, surface, ink }) => ({
  head: { flexDirection: 'row', alignItems: 'center', gap: space.md, marginBottom: space.md, minHeight: 32 },
  title: { flex: 1, color: colors.text, fontSize: 17, fontWeight: '800' },
  count: { color: colors.textDim, fontSize: 15, fontWeight: '600' },
  search: { flexDirection: 'row', alignItems: 'center', gap: space.sm, paddingHorizontal: space.md, height: 40, borderRadius: radius.pill, backgroundColor: ink(0.06), marginBottom: space.sm },
  searchInput: { flex: 1, color: colors.text, fontSize: 14, paddingVertical: 0 },
  pickAll: { flexDirection: 'row', alignItems: 'center', gap: space.md, paddingVertical: space.sm, paddingHorizontal: space.sm, borderBottomWidth: StyleSheet.hairlineWidth, borderColor: surface.hairline, marginBottom: space.xs },
  pickAllText: { flex: 1, color: colors.text, fontSize: 14, fontWeight: '600' },
  rows: { flex: 1 },
  row: { flexDirection: 'row', alignItems: 'center', gap: space.md, paddingVertical: 10, paddingHorizontal: space.sm, borderRadius: radius.md },
  rowPicked: { backgroundColor: ink(0.04) },
  rowPressed: { backgroundColor: surface.pressed },
  rowTitle: { color: colors.text, fontSize: 14, fontWeight: '600' },
  rowSub: { color: colors.textDim, fontSize: 12, marginTop: 2, fontVariant: ['tabular-nums'] },
  dim: { opacity: 0.45 },
  tag: { color: colors.textDim, fontSize: 11, fontWeight: '700', paddingHorizontal: space.sm, paddingVertical: 2, borderRadius: radius.pill, borderWidth: StyleSheet.hairlineWidth, borderColor: ink(0.2) },
  empty: { alignItems: 'center', justifyContent: 'center', gap: 6, paddingHorizontal: space.xl, paddingVertical: space.lg },
  emptyTitle: { color: colors.text, fontSize: 15, fontWeight: '700' },
  emptyText: { color: colors.textDim, fontSize: 12, textAlign: 'center', lineHeight: 17 },
  note: { color: colors.textDim, fontSize: 11, marginTop: space.md, lineHeight: 16, paddingHorizontal: space.sm },
  ask: { flex: 1, alignItems: 'center', justifyContent: 'center', gap: space.sm, paddingHorizontal: space.lg, paddingVertical: space.lg },
  askTitle: { color: colors.text, fontSize: 16, fontWeight: '800', textAlign: 'center' },
  askText: { color: colors.textDim, fontSize: 13, textAlign: 'center', lineHeight: 19 },
  askBtn: { marginTop: space.sm, height: 44, paddingHorizontal: space.xl, borderRadius: radius.pill, alignItems: 'center', justifyContent: 'center', backgroundColor: semantic.action },
  askBtnText: { color: semantic.actionInk, fontSize: 14, fontWeight: '800' },
  bar: { flexDirection: 'row', gap: space.md, paddingTop: space.md, borderTopWidth: StyleSheet.hairlineWidth, borderColor: surface.hairline, marginHorizontal: -space.lg, paddingHorizontal: space.lg },
  secondary: { flex: 1, height: 46, borderRadius: radius.pill, flexDirection: 'row', alignItems: 'center', justifyContent: 'center', gap: 6, paddingHorizontal: space.sm, backgroundColor: semantic.tonal },
  secondaryText: { color: semantic.tonalText, fontSize: 14, fontWeight: '700', flexShrink: 1 },
  off: { opacity: 0.5 },
  primary: { flex: 1.3, height: 46, borderRadius: radius.pill, alignItems: 'center', justifyContent: 'center', backgroundColor: semantic.action, paddingHorizontal: space.sm },
  primaryOff: { backgroundColor: ink(0.08) },
  primaryText: { color: semantic.actionInk, fontSize: 14, fontWeight: '800' },
  primaryTextOff: { color: colors.textDim },
  progress: { flexDirection: 'row', alignItems: 'center', gap: space.sm },
}));
