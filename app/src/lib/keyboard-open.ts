// Whether the on-screen keyboard is up. iOS tells before it moves, Android only once it is shown;
// react-native-web sends neither, so on web this stays false.
import { useEffect, useState } from 'react';
import { Keyboard, Platform } from 'react-native';

export const useKeyboardOpen = () => useKeyboardTop() !== null;

/** Where the keyboard's upper edge is on the screen while it is up; null while it is down. */
export function useKeyboardTop() {
  const [top, setTop] = useState<number | null>(null);
  useEffect(() => {
    const showEvt = Platform.OS === 'ios' ? 'keyboardWillShow' : 'keyboardDidShow';
    const hideEvt = Platform.OS === 'ios' ? 'keyboardWillHide' : 'keyboardDidHide';
    const a = Keyboard.addListener(showEvt, (e) => setTop(e.endCoordinates.screenY));
    const b = Keyboard.addListener(hideEvt, () => setTop(null));
    return () => {
      a.remove();
      b.remove();
    };
  }, []);
  return top;
}
