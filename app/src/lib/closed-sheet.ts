// A closed sheet draws nothing on Android: there React Native's Modal shows nothing and keeps nothing while it isn't
// visible, so a sheet stops after its hooks (its own state stays) instead of building rows nobody sees on every redraw
// of the room. iOS keeps the content until the sheet has slid away, so there it is always built.
import { Platform } from 'react-native';

export const sheetClosed = (visible: boolean) => Platform.OS === 'android' && !visible;
