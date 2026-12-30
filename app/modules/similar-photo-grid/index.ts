// Android's own photo picker drawn inside our sheet, with no photo permission (android/PhotoGridView.kt). iPhone and the
// web have none of it; an app build from before it says so too, and the sheet shows its tiles (lib/photo-grid).
import { requireNativeView, requireOptionalNativeModule } from 'expo';
import type { ComponentType } from 'react';
import { Platform, type NativeSyntheticEvent, type StyleProp, type ViewStyle } from 'react-native';

export type PhotoGridProps = {
  dark: boolean;
  /** The picker's accent, a color number (react-native processColor). */
  accent: number;
  /** A photo was tapped and is being copied. */
  onPicking?: () => void;
  /** The copy in the app's cache; no `uri` when it couldn't be read. */
  onPick: (e: NativeSyntheticEvent<{ uri?: string | null; mimeType?: string }>) => void;
  /** The picker couldn't open or stopped. */
  onFail: () => void;
  style?: StyleProp<ViewStyle>;
};

const native = Platform.OS === 'android' ? requireOptionalNativeModule<{ available(): boolean }>('SimilarPhotoGrid') : null;

/** Null where this phone or this build has none. */
export const PhotoGridView: ComponentType<PhotoGridProps> | null = native?.available() ? requireNativeView<PhotoGridProps>('SimilarPhotoGrid') : null;
