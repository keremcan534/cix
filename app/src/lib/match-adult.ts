// "18 yaşından büyüğüm" for Hemen Tanış, asked once and kept on this phone: by its own screen (components/live-match)
// and by the first card a man joins from anywhere else (components/incoming-call).
import AsyncStorage from '@react-native-async-storage/async-storage';

const KEY = 'similarclub:match-18';
export const adultSaid = () =>
  AsyncStorage.getItem(KEY).then(
    (v) => v === '1',
    () => false,
  );
export const sayAdult = () => void AsyncStorage.setItem(KEY, '1').catch(() => {});
