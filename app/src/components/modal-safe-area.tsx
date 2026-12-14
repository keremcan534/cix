// The safe area inside a full-screen <Modal>. react-native-safe-area-context's SafeAreaView measures natively, and
// inside an iOS modal it measured no top inset: the header slid under the status bar and notch, its back button could
// not be tapped and the only way out was closing the app (owners, iPhone, 14 Dec 2026: SimilarClub Sistem). The
// insets from the app's provider (React context reaches into the modal) are right there, as the Etkinlik screens use.
import type { ReactNode } from 'react';
import { View, type StyleProp, type ViewStyle } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';

export function ModalSafeArea({ style, children }: { style?: StyleProp<ViewStyle>; children?: ReactNode }) {
  const i = useSafeAreaInsets();
  return <View style={[{ flex: 1 }, style, { paddingTop: i.top, paddingBottom: i.bottom, paddingLeft: i.left, paddingRight: i.right }]}>{children}</View>;
}
