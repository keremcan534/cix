// Every photo button opens the photos at once, the camera before them (components/photo-grid; owner, 30 Dec 2026). A
// screen calls `photo.pick(options)` and draws `photo.sheet`: inside its own <Modal> when it has one, since iPhone shows a sheet only
// from the window it belongs to (lib/sheet-gap).
import * as ImagePicker from 'expo-image-picker';
import { useCallback, useState, type ReactNode } from 'react';
import { Linking, Platform } from 'react-native';

import { GRID_WAY, PhotoGridSheet, type GridAnswer } from '@/components/photo-grid';
import { showAlert } from '@/lib/alert';
import { callCameraOn } from '@/lib/call-media';
import { roomCameraOn } from '@/lib/live/room-cams';
import { leftPhoto, photoAsk, takePhoto } from '@/lib/photo-ask';
import { SHEET_GAP_MS, afterSheet } from '@/lib/sheet-gap';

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
  unreadable: () => showAlert('Fotoğraf açılamadı', 'Başka bir fotoğraf seç.'),
  failed: () => showAlert('Kamera açılamadı', 'Tekrar dene ya da galeriden seç.'),
};

/** Opens the camera or the phone's own gallery (which cuts to a shape by itself). */
async function photoFrom(source: 'camera' | 'gallery', options: PhotoOptions): Promise<PhotoAsset | null> {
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
  const [ask] = useState(() => photoAsk<GridAnswer>(SHEET_GAP_MS + 150));
  const [open, setOpen] = useState(false);
  const [wanted, setWanted] = useState<PhotoOptions>({});
  const [left, setLeft] = useState<PhotoAsset | null>(null);
  const pick = useCallback<PickPhoto>(
    async (options) => {
      if (GRID_WAY === 'direct') return photoFrom('gallery', options);
      setLeft(null);
      // Not where the photo is cut to a shape: the one left over was never on that screen.
      if (!options.allowsEditing) void photoLeft().then(setLeft);
      setWanted(options);
      setOpen(true);
      const got = await ask.open();
      if (got === 'camera' || got === 'gallery') return photoFrom(got, options);
      if (got === 'failed') return (SAY.unreadable(), null);
      return got;
    },
    [ask],
  );
  const sheet = (
    <PhotoGridSheet
      visible={open}
      options={wanted}
      left={left}
      // iPhone opens the camera, or shows what the screen says next, only once this sheet has gone (lib/sheet-gap).
      onAnswer={(a) => {
        setOpen(false);
        afterSheet(() => ask.choose(a));
      }}
      onClose={() => {
        setOpen(false);
        ask.closed();
      }}
    />
  );
  return { pick, sheet };
}
