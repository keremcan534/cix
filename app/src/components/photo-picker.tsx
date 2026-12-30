// Every photo button opens this small sheet first: 1. Kamera, 2. Galeri (owners, 30 Dec 2026). A screen calls
// `photo.pick(options)` and draws `photo.sheet`: inside its own <Modal> when it has one, since iPhone shows a sheet only
// from the window it belongs to (lib/sheet-gap).
import * as ImagePicker from 'expo-image-picker';
import { useCallback, useState, type ReactNode } from 'react';
import { Linking, Platform } from 'react-native';

import { ActionSheet, type SheetOption } from '@/components/ActionSheet';
import { showAlert } from '@/lib/alert';
import { callCameraOn } from '@/lib/call-media';
import { roomCameraOn } from '@/lib/live/room-cams';
import { leftPhoto, photoAsk, takePhoto } from '@/lib/photo-ask';
import { SHEET_GAP_MS } from '@/lib/sheet-gap';

export type PhotoAsset = ImagePicker.ImagePickerAsset;
/** As expo-image-picker's: the crop screen, its shape, the JPEG quality. */
export type PhotoOptions = Pick<ImagePicker.ImagePickerOptions, 'allowsEditing' | 'aspect' | 'quality'>;
export type PickPhoto = (options: PhotoOptions) => Promise<PhotoAsset | null>;

const SAY = {
  inUse: () => showAlert('Kameran açık', 'Fotoğraf çekmek için önce görüntünü kapat ya da galeriden seç.'),
  denied: () =>
    showAlert('Kamera izni gerekli', 'Fotoğraf çekmek için telefonunun ayarlarından kamera izni ver ya da galeriden seç.', [
      { text: 'Vazgeç', style: 'cancel' },
      { text: 'Ayarları aç', onPress: () => void Linking.openSettings() },
    ]),
  failed: () => showAlert('Kamera açılamadı', 'Tekrar dene ya da galeriden seç.'),
};

/** Opens the camera or the gallery itself, for a sheet that lists both among other things (Aile sohbeti › Ekle). */
export async function photoFrom(source: 'camera' | 'gallery', options: PhotoOptions): Promise<PhotoAsset | null> {
  const wanted: ImagePicker.ImagePickerOptions = { ...options, mediaTypes: ['images'] };
  if (source === 'camera') {
    return takePhoto<PhotoAsset>({
      inUse: () => callCameraOn() || roomCameraOn(),
      // A browser asks by itself, and opens its camera only straight from the tap.
      allowed: async () => Platform.OS === 'web' || (await ImagePicker.requestCameraPermissionsAsync()).granted,
      launch: () => ImagePicker.launchCameraAsync(wanted),
      say: (what) => SAY[what](),
    });
  }
  const res = await ImagePicker.launchImageLibraryAsync(wanted);
  return res.canceled ? null : (res.assets?.[0] ?? null);
}

/**
 * Android may close the app's window while the camera is in front; the photo then comes back to nobody. It is offered
 * the next time a photo is asked for: never sent by itself, the chat it was for may not be the one open now.
 */
async function photoLeft(): Promise<PhotoAsset | null> {
  if (Platform.OS !== 'android') return null;
  return leftPhoto<PhotoAsset>(await ImagePicker.getPendingResultAsync().catch(() => null));
}

export function usePhotoPicker(): { pick: PickPhoto; sheet: ReactNode } {
  const [ask] = useState(() => photoAsk<'camera' | 'gallery' | PhotoAsset>(SHEET_GAP_MS + 150));
  const [open, setOpen] = useState(false);
  const [left, setLeft] = useState<PhotoAsset | null>(null);
  const pick = useCallback<PickPhoto>(
    async (options) => {
      setLeft(null);
      // Not where the photo is cut to a shape: the one left over was never on that screen.
      if (!options.allowsEditing) void photoLeft().then(setLeft);
      setOpen(true);
      const from = await ask.open();
      return from === 'camera' || from === 'gallery' ? photoFrom(from, options) : from;
    },
    [ask],
  );
  const options: SheetOption[] = [
    { label: 'Kamera', icon: 'camera-outline', onPress: () => ask.choose('camera') },
    { label: 'Galeri', icon: 'image-outline', onPress: () => ask.choose('gallery') },
    ...(left ? [{ label: 'Yarım kalan fotoğraf', icon: 'time-outline' as const, onPress: () => ask.choose(left) }] : []),
  ];
  const sheet = (
    <ActionSheet
      visible={open}
      title="Fotoğraf"
      options={options}
      onClose={() => {
        setOpen(false);
        ask.closed();
      }}
    />
  );
  return { pick, sheet };
}
