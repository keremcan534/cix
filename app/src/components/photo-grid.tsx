// The sheet every photo button opens: the person's photos at once, the camera before them (owner, 30 Dec 2026; the rules
// are lib/photo-grid). A tap on a photo picks it; where the photo must have a shape (a profile photo, a cover) it is
// framed here first. iPhone and Android up to 12 show our own grid, newer Android phones their own one under the camera.
import Ionicons from '@expo/vector-icons/Ionicons';
import { Image as ExpoImage } from 'expo-image';
import * as MediaLibrary from 'expo-media-library/legacy';
import { useCallback, useEffect, useRef, useState } from 'react';
import { ActivityIndicator, FlatList, Modal, Platform, Pressable, View, processColor, useWindowDimensions } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';

import { PhotoCut } from '@/components/photo-cut';
import type { PhotoAsset, PhotoOptions } from '@/components/photo-picker';
import { Text } from '@/components/text';
import { sheetClosed } from '@/lib/closed-sheet';
import { accessOf, gridTiles, gridWay, type GridAccess, type GridTile } from '@/lib/photo-grid';
import { useSheetMax } from '@/lib/sheet-space';
import { SCRIM, makeStyles, useTheme } from '@/theme';
import { PhotoGridView } from '../../modules/similar-photo-grid';

export const GRID_WAY = gridWay({ os: Platform.OS, version: Number(Platform.Version) || 0, embedded: !!PhotoGridView });

/** What the person did in the sheet: the camera, the phone's own gallery, a photo ready to use, or one that can't be read. */
export type GridAnswer = 'camera' | 'gallery' | 'failed' | PhotoAsset;

const PAGE = 60;
const GAP = 2;
/** What a photo's name on the phone tells: nothing to a person, so every photo reads the same. */
const PHOTO_LABEL = 'Fotoğraf';

type Found = { id: string; uri: string };

/** The photo as a JPEG of ours at `quality`, turned upright (a phone keeps the turn beside the pixels). */
async function flat(uri: string, quality: number): Promise<PhotoAsset> {
  const { ImageManipulator, SaveFormat } = await import('expo-image-manipulator');
  const out = await (await ImageManipulator.manipulate(uri).renderAsync()).saveAsync({ compress: quality, format: SaveFormat.JPEG });
  return { uri: out.uri, width: out.width, height: out.height, mimeType: 'image/jpeg', type: 'image' };
}

export function PhotoGridSheet({
  visible,
  options,
  left,
  onAnswer,
  onClose,
}: {
  visible: boolean;
  options: PhotoOptions;
  /** A photo the camera took after the phone had closed the app's window. */
  left: PhotoAsset | null;
  onAnswer: (a: GridAnswer) => void;
  onClose: () => void;
}) {
  if (sheetClosed(visible)) return null;
  return (
    <Modal visible={visible} transparent animationType="slide" onRequestClose={onClose}>
      <Pressable style={{ flex: 1, backgroundColor: SCRIM }} onPress={onClose} accessibilityLabel="Kapat" />
      {/* Its own part, so every opening starts from the grid. */}
      <Body options={options} left={left} onAnswer={onAnswer} onClose={onClose} />
    </Modal>
  );
}

function Body({ options, left, onAnswer, onClose }: { options: PhotoOptions; left: PhotoAsset | null; onAnswer: (a: GridAnswer) => void; onClose: () => void }) {
  const { colors, dark } = useTheme();
  const s = useStyles();
  const { bottom } = useSafeAreaInsets();
  const height = useSheetMax(0.78);
  const [phoneFailed, setPhoneFailed] = useState(false);
  /** No photo can be shown here: refused, or this phone gives none to an app without the permission. */
  const [bare, setBare] = useState(GRID_WAY === 'tiles');
  const [busy, setBusy] = useState(false);
  const [cutting, setCutting] = useState<PhotoAsset | null>(null);
  const on = useRef(true);
  useEffect(() => {
    on.current = true;
    return () => {
      on.current = false;
    };
  }, []);

  const take = async (uri: string | null | undefined) => {
    setBusy(true);
    try {
      if (!uri) throw new Error('unreadable');
      const cut = !!options.allowsEditing;
      // A photo that is cut is saved again after it: it loses nothing here.
      const photo = await flat(uri, cut ? 1 : (options.quality ?? 1));
      if (!on.current) return;
      if (!cut) return onAnswer(photo);
      setCutting(photo);
      setBusy(false);
    } catch {
      if (on.current) onAnswer('failed');
    }
  };

  const phoneGrid = GRID_WAY === 'phone' && !phoneFailed ? PhotoGridView : null;
  // Two tiles alone don't need a tall sheet.
  const short = (bare || phoneFailed) && !cutting && !busy;
  // The phone's own grid keeps clear of the screen's bottom by itself.
  const below = phoneGrid && !cutting ? 0 : Math.max(12, bottom);
  const camera = () => onAnswer('camera');

  return (
    <View style={[s.sheet, short ? { maxHeight: height } : { height }, { paddingBottom: below }]}>
      <View style={s.head}>
        <Text style={s.title}>{cutting ? 'Fotoğrafı ayarla' : 'Fotoğraf'}</Text>
        <Pressable onPress={onClose} hitSlop={10} style={s.close} accessibilityRole="button" accessibilityLabel="Kapat">
          <Ionicons name="close" size={20} color={colors.text} />
        </Pressable>
      </View>
      {cutting ? (
        <PhotoCut photo={cutting} aspect={options.aspect ?? [1, 1]} quality={options.quality ?? 1} onBack={() => setCutting(null)} onDone={onAnswer} onFail={() => onAnswer('failed')} />
      ) : phoneGrid ? (
        <PhoneGrid Grid={phoneGrid} dark={dark} left={left} busy={busy} onCamera={camera} onLeft={() => left && onAnswer(left)} onPicking={() => setBusy(true)} onPick={take} onFail={() => setPhoneFailed(true)} />
      ) : busy ? (
        <View style={s.wait}>
          <ActivityIndicator color={colors.primaryText} />
        </View>
      ) : (
        <OwnGrid bare={short} onBare={() => setBare(true)} left={left} onCamera={camera} onGallery={() => onAnswer('gallery')} onLeft={() => left && onAnswer(left)} onPhoto={take} />
      )}
    </View>
  );
}

/** Android's own grid. It draws over everything of ours, so it makes way while the photo is being read. */
function PhoneGrid({
  Grid,
  dark,
  left,
  busy,
  onCamera,
  onLeft,
  onPicking,
  onPick,
  onFail,
}: {
  Grid: NonNullable<typeof PhotoGridView>;
  dark: boolean;
  left: PhotoAsset | null;
  busy: boolean;
  onCamera: () => void;
  onLeft: () => void;
  onPicking: () => void;
  onPick: (uri: string | null | undefined) => void;
  onFail: () => void;
}) {
  const { colors } = useTheme();
  const s = useStyles();
  // The photo's file is ours once onPick has come; until then the grid stays, or the phone takes the right to read it back.
  const [read, setRead] = useState(false);
  return (
    <>
      <View style={s.bar}>
        <Pressable onPress={onCamera} disabled={busy} style={({ pressed }) => [s.barButton, pressed && { opacity: 0.7 }]} accessibilityRole="button">
          <Ionicons name="camera" size={20} color={colors.primaryText} />
          <Text style={s.barText}>Kamera</Text>
        </Pressable>
        {left && (
          <Pressable onPress={onLeft} disabled={busy} style={({ pressed }) => [s.barButton, pressed && { opacity: 0.7 }]} accessibilityRole="button">
            <ExpoImage source={{ uri: left.uri }} style={s.barPhoto} contentFit="cover" />
            <Text style={s.barText} numberOfLines={1}>
              Yarım kalan fotoğraf
            </Text>
          </Pressable>
        )}
      </View>
      {read ? (
        <View style={s.wait}>
          <ActivityIndicator color={colors.primaryText} />
        </View>
      ) : (
        <Grid
          style={{ flex: 1 }}
          dark={dark}
          accent={Number(processColor(colors.primary)) | 0}
          onPicking={onPicking}
          onPick={(e) => {
            setRead(true);
            onPick(e.nativeEvent.uri);
          }}
          onFail={onFail}
        />
      )}
    </>
  );
}

/** Our grid: three across, as the phone's gallery. */
function OwnGrid({ bare, onBare, left, onCamera, onGallery, onLeft, onPhoto }: { bare: boolean; onBare: () => void; left: PhotoAsset | null; onCamera: () => void; onGallery: () => void; onLeft: () => void; onPhoto: (uri: string) => void }) {
  const { colors } = useTheme();
  const s = useStyles();
  const { width } = useWindowDimensions();
  const size = Math.floor((width - GAP * 2) / 3);
  const reads = GRID_WAY === 'own';
  const [access, setAccess] = useState<GridAccess>(reads ? 'asking' : 'none');
  const [photos, setPhotos] = useState<Found[]>([]);
  const next = useRef<{ after?: string; more: boolean; loading: boolean }>({ more: true, loading: false });
  const tell = useRef(onBare);
  useEffect(() => {
    tell.current = onBare;
  });
  useEffect(() => {
    if (access === 'none') tell.current();
  }, [access]);
  /** Counts the readings: a page of an older one that comes late is dropped. */
  const turn = useRef(0);

  const page = useCallback(async () => {
    const at = next.current;
    if (at.loading || !at.more) return;
    at.loading = true;
    const mine = turn.current;
    try {
      const res = await MediaLibrary.getAssetsAsync({
        mediaType: MediaLibrary.MediaType.photo,
        first: PAGE,
        after: at.after,
        // Android has no taking date for a downloaded photo.
        sortBy: Platform.OS === 'ios' ? MediaLibrary.SortBy.creationTime : MediaLibrary.SortBy.modificationTime,
      });
      if (mine !== turn.current) return;
      next.current = { after: res.endCursor, more: res.hasNextPage && !!res.endCursor, loading: false };
      const found = res.assets.map((a) => ({ id: a.id, uri: a.uri }));
      setPhotos((p) => (at.after ? [...p, ...found] : found));
    } catch {
      if (mine !== turn.current) return;
      next.current = { more: false, loading: false };
      // Nothing could be read at all: the phone's own gallery still opens.
      if (!at.after) setAccess('none');
    }
  }, []);

  useEffect(() => {
    if (!reads) return;
    let on = true;
    const again = () => {
      turn.current += 1;
      next.current = { more: true, loading: false };
      void page();
    };
    void (async () => {
      try {
        let res = await MediaLibrary.getPermissionsAsync(false, ['photo']);
        if (!res.granted && res.canAskAgain) res = await MediaLibrary.requestPermissionsAsync(false, ['photo']);
        if (!on) return;
        const got = accessOf(res);
        setAccess(got);
        if (got !== 'none') again();
      } catch {
        if (on) setAccess('none');
      }
    })();
    // A photo taken meanwhile, or more of them allowed in "Daha fazla seç".
    const sub = MediaLibrary.addListener(() => on && again());
    return () => {
      on = false;
      turn.current += 1;
      sub.remove();
    };
  }, [reads, page]);

  const tile = ({ item }: { item: GridTile<Found> }) => {
    const box = { width: size, height: size };
    if (item.kind === 'photo')
      return (
        <Pressable onPress={() => onPhoto(item.photo.uri)} style={({ pressed }) => [box, s.photo, pressed && { opacity: 0.7 }]} accessibilityRole="imagebutton" accessibilityLabel={PHOTO_LABEL}>
          <ExpoImage source={{ uri: item.photo.uri }} style={box} contentFit="cover" recyclingKey={item.key} cachePolicy="memory" transition={0} accessibilityIgnoresInvertColors />
        </Pressable>
      );
    if (item.kind === 'left')
      return (
        <Pressable onPress={onLeft} style={[box, s.photo]} accessibilityRole="imagebutton" accessibilityLabel="Yarım kalan fotoğraf">
          <ExpoImage source={{ uri: left?.uri }} style={box} contentFit="cover" accessibilityIgnoresInvertColors />
          <View style={s.leftBand}>
            <Text style={s.leftText} numberOfLines={2}>
              Yarım kalan fotoğraf
            </Text>
          </View>
        </Pressable>
      );
    const [icon, label, press] =
      item.kind === 'camera'
        ? (['camera', 'Kamera', onCamera] as const)
        : item.kind === 'more'
          ? (['add', 'Daha fazla seç', () => void MediaLibrary.presentPermissionsPickerAsync(['photo']).catch(() => {})] as const)
          : (['images-outline', 'Galeriyi aç', onGallery] as const);
    return (
      <Pressable onPress={press} style={({ pressed }) => [box, s.tile, pressed && { opacity: 0.7 }]} accessibilityRole="button">
        <Ionicons name={icon} size={30} color={item.kind === 'camera' ? colors.primaryText : colors.text} />
        <Text style={s.tileText} numberOfLines={2}>
          {label}
        </Text>
      </Pressable>
    );
  };

  return (
    <FlatList
      data={gridTiles({ access, photos, left: !!left })}
      renderItem={tile}
      keyExtractor={(t) => t.key}
      numColumns={3}
      columnWrapperStyle={{ gap: GAP }}
      contentContainerStyle={{ gap: GAP }}
      style={bare ? { flexGrow: 0 } : { flex: 1 }}
      onEndReached={() => access !== 'none' && access !== 'asking' && void page()}
      onEndReachedThreshold={1.5}
      initialNumToRender={18}
      windowSize={7}
      getItemLayout={(_, i) => ({ length: size + GAP, offset: (size + GAP) * i, index: i })}
    />
  );
}

const useStyles = makeStyles(({ colors, edge }) => ({
  sheet: { backgroundColor: colors.card, borderTopLeftRadius: 24, borderTopRightRadius: 24, overflow: 'hidden', ...edge.sheet },
  head: { height: 48, alignItems: 'center', justifyContent: 'center' },
  title: { color: colors.text, fontSize: 15, fontWeight: '700' },
  close: { position: 'absolute', right: 12, top: 8, width: 32, height: 32, borderRadius: 16, backgroundColor: colors.cardAlt, alignItems: 'center', justifyContent: 'center' },
  wait: { flex: 1, minHeight: 120, alignItems: 'center', justifyContent: 'center' },
  photo: { backgroundColor: colors.cardAlt, overflow: 'hidden' },
  tile: { backgroundColor: colors.cardAlt, alignItems: 'center', justifyContent: 'center', gap: 4, paddingHorizontal: 6 },
  tileText: { color: colors.text, fontSize: 12, fontWeight: '600', textAlign: 'center' },
  leftBand: { position: 'absolute', left: 0, right: 0, bottom: 0, backgroundColor: 'rgba(0,0,0,0.6)', padding: 4 },
  leftText: { color: '#fff', fontSize: 11, fontWeight: '600', textAlign: 'center' },
  bar: { flexDirection: 'row', gap: 8, paddingHorizontal: 12, paddingBottom: 8 },
  barButton: { flex: 1, height: 44, borderRadius: 14, backgroundColor: colors.cardAlt, flexDirection: 'row', alignItems: 'center', justifyContent: 'center', gap: 8, paddingHorizontal: 10 },
  barText: { color: colors.text, fontSize: 14, fontWeight: '600', flexShrink: 1 },
  barPhoto: { width: 28, height: 28, borderRadius: 6 },
}));
