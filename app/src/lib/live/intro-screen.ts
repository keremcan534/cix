// Live mode (lib/live): Açılış ekranı on the server (server/api/intro-screens.mjs). GET /api/intro is a route only this
// app asks for, so an older APK never sees a poster; the views, taps and skips count once a day per person.
import * as api from '@/lib/api';

import { introOf, type IntroScreen } from '@/lib/intro-screen';

/** The poster to show now, or null (none live, or an answer that can't be read). */
export const fetchIntro = (): Promise<IntroScreen | null> => api.apiRequest<{ intro?: unknown }>('GET', '/api/intro').then((d) => introOf(d?.intro));

export type IntroSeen = 'view' | 'click' | 'skip';
/** Tells the server the poster was shown, tapped or skipped (never fails the screen). */
export const introSeen = (id: string, kind: IntroSeen) => void api.apiRequest('POST', '/api/intro/seen', { id, kind }).catch(() => {});
