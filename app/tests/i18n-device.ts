// The phone's language in the tests (lib/i18n-device reads it from the phone): Turkish, or APP_LANG.
import { isLang, type Lang } from '@/lib/i18n-core';

export const chosenLang = (): Lang | null => null;
export const keepLang = () => {};
export const startLang = (): Lang => (isLang(process.env.APP_LANG) ? process.env.APP_LANG : 'tr');
